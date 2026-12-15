use nsh_core::prelude::*;
use portable_pty::{Child, CommandBuilder, MasterPty, PtySize, native_pty_system};
use std::{
    collections::VecDeque, future::Future, io::{Read, Write}, path::{Path, PathBuf},
    pin::Pin, sync::{Arc, Condvar, Mutex}, task::{Context, Poll, Waker}, thread,
};

const READ_BUF_SIZE: usize = 8 * 1024;
const QUEUE_CAPACITY: usize = 128;
const COALESCE_LIMIT: usize = 64 * 1024;
const RECENT_CAPACITY: usize = 64 * 1024;
const MAX_WRITE_BYTES: usize = 256 * 1024;

#[cfg(unix)]
const ENV_ALLOWLIST: &[&str] = &[
    "HOME", "USER", "LOGNAME", "PATH", "LANG", "LC_ALL", "LC_CTYPE",
    "TMPDIR", "SSH_AUTH_SOCK", "XDG_CONFIG_HOME", "XDG_DATA_HOME", "XDG_CACHE_HOME", "XDG_RUNTIME_DIR",
];
#[cfg(windows)]
const ENV_ALLOWLIST: &[&str] = &[
    "USERPROFILE", "USERNAME", "APPDATA", "LOCALAPPDATA", "TEMP", "TMP", "SystemRoot",
    "SystemDrive", "ComSpec", "HOMEDRIVE", "HOMEPATH", "PATHEXT", "PATH", "ProgramFiles", "ProgramFiles(x86)",
];

fn clamp_size(cols: u16, rows: u16) -> PtySize {
    PtySize { cols: cols.clamp(20, 500), rows: rows.clamp(5, 200), pixel_width: 0, pixel_height: 0 }
}
fn has_ctrl(s: &str) -> bool { s.bytes().any(|b| b < 0x20 || b == 0x7f) }
fn default_home_dir() -> PathBuf {
    let key = if cfg!(windows) { "USERPROFILE" } else { "HOME" };
    std::env::var_os(key).map(PathBuf::from).filter(|p| p.is_dir())
        .or_else(|| std::env::current_dir().ok()).unwrap_or_else(|| PathBuf::from("."))
}
fn resolve_cwd(cwd: &str) -> Result<PathBuf, String> {
    if cwd.is_empty() { return Ok(default_home_dir()); }
    if has_ctrl(cwd) { return Err("Invalid working directory".into()); }
    let p = Path::new(cwd);
    if !p.is_dir() { return Err("Working directory does not exist".into()); }
    Ok(p.to_path_buf())
}
fn is_safe_ident(s: &str) -> bool {
    !s.is_empty()
        && !s.starts_with('-')
        && s.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b'-'))
}
fn validate_ipv6_host(raw: &str) -> Result<&str, String> {
    let (addr, zone) = raw.split_once('%').map_or((raw, None), |(a, z)| (a, Some(z)));
    addr.parse::<std::net::Ipv6Addr>().map_err(|_| "Invalid SSH host".to_string())?;
    if zone.is_some_and(|z| !is_safe_ident(z)) {
        return Err("Invalid SSH host".into());
    }
    Ok(raw)
}
/// Validate `target` (`host` or `user@host`) and return a normalized OpenSSH destination.
/// Bracketed IPv6 hosts like `[::1]` are validated strictly and unbracketed for direct `ssh -- <dest>`.
fn validate_ssh_target(target: &str) -> Result<String, String> {
    if target.is_empty() || target.len() > 255 || target.starts_with('-')
        || target.bytes().any(|b| b <= 0x20 || b == 0x7f)
    {
        return Err("Invalid SSH target".into());
    }
    let (user, host) = target.split_once('@').map_or((None, target), |(u, h)| (Some(u), h));
    if user.is_some_and(|u| !is_safe_ident(u)) {
        return Err("Invalid SSH user".into());
    }
    if host.is_empty() || host.starts_with('-') || host.contains('@') {
        return Err("Invalid SSH host".into());
    }
    let normalized_host = if host.starts_with('[') || host.ends_with(']') {
        let inner = host
            .strip_prefix('[')
            .and_then(|s| s.strip_suffix(']'))
            .ok_or_else(|| "Invalid SSH host".to_string())?;
        validate_ipv6_host(inner)?
    } else if host.contains(':') {
        validate_ipv6_host(host)?
    } else {
        if !is_safe_ident(host) || !host.bytes().any(|b| b.is_ascii_alphanumeric()) {
            return Err("Invalid SSH host".into());
        }
        host
    };
    Ok(match user {
        Some(u) => format!("{u}@{normalized_host}"),
        None => normalized_host.to_owned(),
    })
}

#[cfg(unix)]
fn is_executable_file(p: &Path) -> bool {
    if !p.is_absolute() {
        return false;
    }
    let Ok(meta) = std::fs::metadata(p) else {
        return false;
    };
    if !meta.is_file() {
        return false;
    }
    use std::os::unix::ffi::OsStrExt;
    let Ok(c_path) = std::ffi::CString::new(p.as_os_str().as_bytes()) else {
        return false;
    };
    unsafe { libc::access(c_path.as_ptr(), libc::X_OK) == 0 }
}

#[cfg(unix)]
fn resolve_default_shell() -> String {
    if let Some(sh) = std::env::var("SHELL")
        .ok()
        .filter(|sh| !sh.is_empty() && !has_ctrl(sh) && is_executable_file(Path::new(sh)))
    {
        return sh;
    }
    ["/bin/zsh", "/bin/bash", "/bin/sh"]
        .into_iter()
        .find(|c| is_executable_file(Path::new(c)))
        .unwrap_or("/bin/sh")
        .into()
}

#[cfg(unix)]
fn resolve_ssh_binary() -> String {
    if let Some(path_var) = std::env::var_os("PATH") {
        for dir in std::env::split_paths(&path_var) {
            if !dir.is_absolute() {
                continue;
            }
            let candidate = dir.join("ssh");
            if let Some(s) = is_executable_file(&candidate).then(|| candidate.to_str()).flatten() {
                return s.to_owned();
            }
        }
    }
    ["/usr/bin/ssh", "/bin/ssh"]
        .into_iter()
        .find(|c| is_executable_file(Path::new(c)))
        .unwrap_or("/usr/bin/ssh")
        .into()
}

#[cfg(windows)]
fn find_in_absolute_path(names: &[&str]) -> Option<String> {
    let path_var = std::env::var_os("PATH")?;
    for &name in names {
        for dir in std::env::split_paths(&path_var) {
            if !dir.is_absolute() {
                continue;
            }
            let candidate = dir.join(name);
            if candidate.is_file() {
                return Some(candidate.to_string_lossy().into_owned());
            }
        }
    }
    None
}

#[cfg(windows)]
fn resolve_default_shell() -> String {
    if let Some(found) = find_in_absolute_path(&["pwsh.exe", "powershell.exe", "cmd.exe"]) {
        return found;
    }
    if let Some(comspec) = std::env::var("ComSpec")
        .ok()
        .filter(|s| !s.is_empty() && !has_ctrl(s) && Path::new(s).is_absolute() && Path::new(s).is_file())
    {
        return comspec;
    }
    if let Ok(sysroot) = std::env::var("SystemRoot") {
        let fallback = PathBuf::from(sysroot).join("System32").join("cmd.exe");
        if fallback.is_absolute() && fallback.is_file() {
            return fallback.to_string_lossy().into_owned();
        }
    }
    "cmd.exe".into()
}

#[cfg(windows)]
fn resolve_ssh_binary() -> String {
    if let Some(found) = find_in_absolute_path(&["ssh.exe"]) {
        return found;
    }
    if let Ok(sysroot) = std::env::var("SystemRoot") {
        let fallback = PathBuf::from(sysroot).join("System32").join("OpenSSH").join("ssh.exe");
        if fallback.is_absolute() && fallback.is_file() {
            return fallback.to_string_lossy().into_owned();
        }
    }
    "ssh.exe".into()
}

fn apply_sanitized_env(cmd: &mut CommandBuilder, shell_override: Option<&str>) {
    cmd.env_clear();
    let mut has_lang = false;
    for &key in ENV_ALLOWLIST {
        if let Ok(val) = std::env::var(key) {
            if key == "LANG" && !val.is_empty() { has_lang = true; }
            cmd.env(key, val);
        }
    }
    #[cfg(unix)]
    {
        let shell = shell_override.map(str::to_owned).unwrap_or_else(resolve_default_shell);
        cmd.env("SHELL", shell);
    }
    #[cfg(not(unix))]
    let _ = shell_override;
    cmd.env("TERM", "xterm-256color");
    cmd.env("COLORTERM", "truecolor");
    if !has_lang { cmd.env("LANG", "en_US.UTF-8"); }
}

fn decode_utf8_incremental(pending: &mut Vec<u8>, chunk: &[u8]) -> String {
    let mut input = Vec::with_capacity(pending.len() + chunk.len());
    input.extend_from_slice(pending);
    input.extend_from_slice(chunk);
    pending.clear();
    let (mut out, mut pos) = (String::new(), 0);
    while pos < input.len() {
        match std::str::from_utf8(&input[pos..]) {
            Ok(valid) => { out.push_str(valid); break; }
            Err(err) => {
                let n = err.valid_up_to();
                if n > 0 {
                    if let Ok(valid) = std::str::from_utf8(&input[pos..pos + n]) {
                        out.push_str(valid);
                    }
                    pos += n;
                }
                match err.error_len() {
                    Some(bad) => { out.push('\u{FFFD}'); pos += bad; }
                    None => { pending.extend_from_slice(&input[pos..]); break; }
                }
            }
        }
    }
    out
}

fn push_recent(recent: &mut String, text: &str) {
    recent.push_str(text);
    if recent.len() > RECENT_CAPACITY {
        let mut cut = recent.len() - RECENT_CAPACITY;
        while cut < recent.len() && !recent.is_char_boundary(cut) { cut += 1; }
        recent.drain(..cut);
    }
}
fn wake_all(waiters: Vec<(u64, Waker)>) { for (_, w) in waiters { w.wake(); } }

struct PtyQueueState {
    items: VecDeque<String>,
    recent: String,
    closed: bool,
    eof: bool,
    next_waiter_id: u64,
    waiters: Vec<(u64, Waker)>,
}
struct PtyQueue { state: Mutex<PtyQueueState>, not_full: Condvar }

impl PtyQueue {
    fn new() -> Self {
        Self {
            state: Mutex::new(PtyQueueState {
                items: VecDeque::with_capacity(16), recent: String::new(),
                closed: false, eof: false, next_waiter_id: 0, waiters: Vec::new(),
            }),
            not_full: Condvar::new(),
        }
    }
    fn push(&self, chunk: String) -> bool {
        if chunk.is_empty() { return true; }
        let waiters = {
            let mut q = self.state.lock().unwrap_or_else(|e| e.into_inner());
            while !q.closed && q.items.len() >= QUEUE_CAPACITY {
                q = self.not_full.wait(q).unwrap_or_else(|e| e.into_inner());
            }
            if q.closed { return false; }
            push_recent(&mut q.recent, &chunk);
            match q.items.back_mut() {
                Some(back) if back.len() + chunk.len() <= READ_BUF_SIZE => back.push_str(&chunk),
                _ => q.items.push_back(chunk),
            }
            std::mem::take(&mut q.waiters)
        };
        wake_all(waiters);
        true
    }
    fn mark_eof(&self) {
        let waiters = {
            let mut q = self.state.lock().unwrap_or_else(|e| e.into_inner());
            q.eof = true;
            std::mem::take(&mut q.waiters)
        };
        wake_all(waiters);
    }
    fn close(&self) {
        let waiters = {
            let mut q = self.state.lock().unwrap_or_else(|e| e.into_inner());
            q.closed = true;
            q.items.clear();
            self.not_full.notify_all();
            std::mem::take(&mut q.waiters)
        };
        wake_all(waiters);
    }
    fn cancel_waiter(&self, waiter_id: u64) {
        let removed = {
            let mut q = self.state.lock().unwrap_or_else(|e| e.into_inner());
            q.waiters.iter().position(|(id, _)| *id == waiter_id).map(|i| q.waiters.swap_remove(i))
        };
        drop(removed);
    }
    fn recent_output(&self, max_bytes: u32) -> String {
        let limit = (max_bytes as usize).min(RECENT_CAPACITY);
        if limit == 0 { return String::new(); }
        let q = self.state.lock().unwrap_or_else(|e| e.into_inner());
        if q.recent.len() <= limit { return q.recent.clone(); }
        let mut start = q.recent.len() - limit;
        while start < q.recent.len() && !q.recent.is_char_boundary(start) { start += 1; }
        q.recent[start..].to_string()
    }
    fn poll_chunk(&self, waiter_id: &mut Option<u64>, cx: &mut Context<'_>) -> Poll<Result<String, String>> {
        let mut dropped_waker: Option<Waker> = None;
        let outcome = {
            let mut q = self.state.lock().unwrap_or_else(|e| e.into_inner());
            if let Some(idx) = waiter_id.and_then(|id| q.waiters.iter().position(|(wid, _)| *wid == id)) {
                dropped_waker = Some(q.waiters.swap_remove(idx).1);
            }
            if q.closed {
                *waiter_id = None;
                Poll::Ready(Err("PTY closed".into()))
            } else if let Some(mut combined) = q.items.pop_front() {
                while q.items.front().is_some_and(|front| combined.len() + front.len() <= COALESCE_LIMIT) {
                    if let Some(next) = q.items.pop_front() {
                        combined.push_str(&next);
                    }
                }
                *waiter_id = None;
                self.not_full.notify_all();
                Poll::Ready(Ok(combined))
            } else if q.eof {
                *waiter_id = None;
                Poll::Ready(Err("PTY closed".into()))
            } else {
                let id = waiter_id.unwrap_or_else(|| {
                    let next = q.next_waiter_id;
                    q.next_waiter_id = q.next_waiter_id.wrapping_add(1);
                    *waiter_id = Some(next);
                    next
                });
                q.waiters.push((id, cx.waker().clone()));
                Poll::Pending
            }
        };
        drop(dropped_waker);
        outcome
    }
}

struct NextChunkFuture { queue: Arc<PtyQueue>, waiter_id: Option<u64> }
impl NextChunkFuture {
    fn new(queue: Arc<PtyQueue>) -> Self { Self { queue, waiter_id: None } }
}
impl Future for NextChunkFuture {
    type Output = Result<String, String>;
    fn poll(self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<Self::Output> {
        let this = self.get_mut();
        this.queue.poll_chunk(&mut this.waiter_id, cx)
    }
}
impl Drop for NextChunkFuture {
    fn drop(&mut self) { if let Some(id) = self.waiter_id.take() { self.queue.cancel_waiter(id); } }
}

fn terminate_and_reap_child(
    child: &mut Box<dyn Child + Send + Sync>,
    master: Option<Box<dyn MasterPty + Send>>,
) {
    #[cfg(unix)]
    {
        let self_pid = unsafe { libc::getpid() };
        let self_pgrp = unsafe { libc::getpgrp() };
        let self_sid = unsafe { libc::getsid(0) };
        let is_safe_target = |id: libc::pid_t| {
            id > 1 && id != self_pid && id != self_pgrp && id != self_sid
        };
        let child_pid = child.process_id().map(|p| p as libc::pid_t);
        let fg_pgid = master.as_ref().and_then(|m| m.process_group_leader());

        // Only signal a distinct foreground process group if it belongs to this PTY's session.
        if let Some(fg) = fg_pgid.filter(|&fg| {
            child_pid.is_some_and(|cpid| fg != cpid && is_safe_target(fg) && unsafe { libc::getsid(fg) } == cpid)
        }) {
            unsafe {
                libc::kill(-fg, libc::SIGHUP);
                libc::kill(-fg, libc::SIGKILL);
            }
        }

        if let Some(cpid) = child_pid {
            if is_safe_target(cpid) {
                // portable-pty calls setsid() before exec, making cpid its own session/pgid leader.
                // Guard against ever signalling our own host process group.
                let cpgid = unsafe { libc::getpgid(cpid) };
                if cpgid != self_pgrp && (cpgid == cpid || cpgid == -1) {
                    unsafe {
                        libc::kill(-cpid, libc::SIGHUP);
                        libc::kill(-cpid, libc::SIGKILL);
                    }
                }
                // Direct PID fallback in case child moved itself out of process group cpid.
                unsafe {
                    libc::kill(cpid, libc::SIGKILL);
                }
            }
        } else {
            let _ = child.kill();
        }

        drop(master);
        let _ = child.wait();
    }
    #[cfg(not(unix))]
    {
        let _ = child.kill();
        drop(master);
        let _ = child.wait();
    }
}

/// Cross-platform native PTY session backed by `portable-pty` with zero-poll async reads.
#[class]
pub struct TerminalPty {
    master: Mutex<Option<Box<dyn MasterPty + Send>>>,
    writer: Mutex<Option<Box<dyn Write + Send>>>,
    child: Option<Box<dyn Child + Send + Sync>>,
    queue: Arc<PtyQueue>,
}

impl TerminalPty {
    fn spawn_command(cmd: CommandBuilder, cols: u16, rows: u16) -> Result<Self, String> {
        let pair = native_pty_system()
            .openpty(clamp_size(cols, rows))
            .map_err(|e| format!("Failed to open PTY: {e}"))?;
        let mut child = pair
            .slave
            .spawn_command(cmd)
            .map_err(|e| format!("Failed to spawn PTY command: {e}"))?;
        drop(pair.slave);
        let master = pair.master;
        let mut reader = match master.try_clone_reader() {
            Ok(r) => r,
            Err(e) => {
                terminate_and_reap_child(&mut child, Some(master));
                return Err(format!("Failed to clone PTY reader: {e}"));
            }
        };
        let writer = match master.take_writer() {
            Ok(w) => w,
            Err(e) => {
                drop(reader);
                terminate_and_reap_child(&mut child, Some(master));
                return Err(format!("Failed to take PTY writer: {e}"));
            }
        };
        let queue = Arc::new(PtyQueue::new());
        let reader_queue = Arc::clone(&queue);
        if let Err(e) = thread::Builder::new().name("drone-pty-reader".into()).spawn(move || {
            let (mut buf, mut pending) = ([0u8; READ_BUF_SIZE], Vec::new());
            loop {
                match reader.read(&mut buf) {
                    Ok(0) => break,
                    Ok(n) if !reader_queue.push(decode_utf8_incremental(&mut pending, &buf[..n])) => break,
                    Ok(_) => {}
                    Err(e) if e.kind() == std::io::ErrorKind::Interrupted => continue,
                    Err(_) => break,
                }
            }
            if !pending.is_empty() {
                let _ = reader_queue.push(String::from_utf8_lossy(&pending).into_owned());
            }
            reader_queue.mark_eof();
        }) {
            drop(writer);
            terminate_and_reap_child(&mut child, Some(master));
            return Err(format!("Failed to start PTY reader thread: {e}"));
        }
        Ok(Self {
            master: Mutex::new(Some(master)),
            writer: Mutex::new(Some(writer)),
            child: Some(child),
            queue,
        })
    }
}

#[class]
impl TerminalPty {
    /// Spawn an interactive local shell PTY in `cwd` (or user home when empty).
    pub fn spawn_shell(cwd: String, cols: u16, rows: u16) -> Result<Self, String> {
        let shell = resolve_default_shell();
        let mut cmd = CommandBuilder::new(&shell);
        cmd.cwd(resolve_cwd(&cwd)?);
        apply_sanitized_env(&mut cmd, Some(&shell));
        Self::spawn_command(cmd, cols, rows)
    }
    /// Spawn a direct argv `ssh` PTY to a validated `host` or `user@host` target.
    pub fn spawn_ssh(target: String, port: u16, cwd_hint: String, cols: u16, rows: u16) -> Result<Self, String> {
        let normalized_target = validate_ssh_target(&target)?;
        if has_ctrl(&cwd_hint) { return Err("Invalid cwd hint".into()); }
        let mut cmd = CommandBuilder::new(resolve_ssh_binary());
        if port > 0 { cmd.args(["-p", &port.to_string()]); }
        cmd.args(["--", &normalized_target]);
        cmd.cwd(if !cwd_hint.is_empty() && Path::new(&cwd_hint).is_dir() { PathBuf::from(&cwd_hint) } else { default_home_dir() });
        apply_sanitized_env(&mut cmd, None);
        Self::spawn_command(cmd, cols, rows)
    }
    /// Asynchronously wait for the next UTF-8 output chunk without polling; rejects on EOF/close.
    pub async fn next_chunk(this: Instance<Self>) -> Result<String, String> {
        if this.is_disposed() { return Err("PTY closed".into()); }
        let queue = this.with(|pty| Arc::clone(&pty.queue));
        drop(this);
        NextChunkFuture::new(queue).await
    }
    /// Write UTF-8 input bytes (up to 256 KiB) to the PTY master.
    pub fn write(&self, data: String) -> Result<(), String> {
        if data.len() > MAX_WRITE_BYTES { return Err("PTY write exceeds 256 KiB limit".into()); }
        let mut guard = self.writer.lock().unwrap_or_else(|e| e.into_inner());
        let Some(writer) = guard.as_mut() else { return Err("PTY closed".into()); };
        writer.write_all(data.as_bytes()).and_then(|_| writer.flush()).map_err(|e| format!("PTY write failed: {e}"))
    }
    /// Resize the PTY dimensions (clamped to 20..=500 cols and 5..=200 rows).
    pub fn resize(&self, cols: u16, rows: u16) -> Result<(), String> {
        let guard = self.master.lock().unwrap_or_else(|e| e.into_inner());
        let Some(master) = guard.as_ref() else { return Err("PTY closed".into()); };
        master.resize(clamp_size(cols, rows)).map_err(|e| format!("PTY resize failed: {e}"))
    }
    /// Return up to `max_bytes` (capped at 64 KiB) of recent UTF-8 terminal output.
    pub fn recent_output(&self, max_bytes: u32) -> String { self.queue.recent_output(max_bytes) }
    /// Terminate the PTY process group, reap the child, and wake all pending readers. Idempotent.
    pub fn close(&mut self) {
        self.queue.close();
        self.writer.lock().unwrap_or_else(|e| e.into_inner()).take();
        let master = self.master.lock().unwrap_or_else(|e| e.into_inner()).take();
        if let Some(mut child) = self.child.take() {
            terminate_and_reap_child(&mut child, master);
        } else {
            drop(master);
        }
    }
}
impl Drop for TerminalPty { fn drop(&mut self) { self.close(); } }

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
    use std::task::Wake;
    use std::time::Duration;

    struct ThreadWaker(thread::Thread);
    impl Wake for ThreadWaker {
        fn wake(self: Arc<Self>) { self.0.unpark(); }
        fn wake_by_ref(self: &Arc<Self>) { self.0.unpark(); }
    }
    fn block_on<F: Future>(fut: F) -> F::Output {
        let waker = Waker::from(Arc::new(ThreadWaker(thread::current())));
        let (mut cx, mut fut) = (Context::from_waker(&waker), std::pin::pin!(fut));
        loop {
            match fut.as_mut().poll(&mut cx) {
                Poll::Ready(out) => return out,
                Poll::Pending => thread::park(),
            }
        }
    }
    #[test]
    fn rejects_ssh_injection_and_invalid_cwd() {
        for bad in [
            "",
            "-oProxyCommand=evil",
            "host; rm -rf /",
            "user@-bad",
            "-user@host",
            "a@b@c",
            "host name",
            "host\n",
            "host\0",
            "host\x7f",
            "[%CAFE%]",
            "[::1",
            "::1]",
            "[not-ipv6]",
            "host:22",
            "user@",
            "@host",
            "...",
            "user@[::1%-bad]",
        ] {
            assert!(
                validate_ssh_target(bad).is_err(),
                "expected invalid SSH target to be rejected: {bad:?}"
            );
            assert!(
                TerminalPty::spawn_ssh(bad.into(), 0, "".into(), 80, 24).is_err(),
                "spawn_ssh must reject {bad:?}"
            );
        }
        assert!(TerminalPty::spawn_ssh("localhost".into(), 0, "/tmp\nid".into(), 80, 24).is_err());
        assert!(TerminalPty::spawn_ssh("localhost".into(), 0, "/tmp\0id".into(), 80, 24).is_err());
        assert!(TerminalPty::spawn_shell("/nonexistent/path/xyz_drone_test".into(), 80, 24).is_err());
        assert!(TerminalPty::spawn_shell("/tmp\nid".into(), 80, 24).is_err());
        assert_eq!(validate_ssh_target("ubuntu@10.0.0.5").unwrap(), "ubuntu@10.0.0.5");
        assert_eq!(validate_ssh_target("root@[::1]").unwrap(), "root@::1");
        assert_eq!(validate_ssh_target("[::1]").unwrap(), "::1");
        assert_eq!(validate_ssh_target("root@[fe80::1%en0]").unwrap(), "root@fe80::1%en0");
        assert_eq!(validate_ssh_target("fe80::1%eth0").unwrap(), "fe80::1%eth0");
    }
    #[test]
    fn incremental_utf8_preserves_multibyte_chars_and_handles_invalid_and_truncated_bytes() {
        let src = "你好世界🚀终端测试";
        for step in [1usize, 2, 3] {
            let (mut pending, mut assembled) = (Vec::new(), String::new());
            for piece in src.as_bytes().chunks(step) {
                assembled.push_str(&decode_utf8_incremental(&mut pending, piece));
            }
            assert!(pending.is_empty());
            assert_eq!(assembled, src);
        }

        // Invalid bytes, overlong sequence, and truncated prefix followed by ASCII must not loop or panic.
        let mut pending = Vec::new();
        let part1 = decode_utf8_incremental(&mut pending, &[0xFF, 0x80, 0xC0, 0xAF, 0xE4, 0xB8]);
        assert_eq!(part1, "\u{FFFD}\u{FFFD}\u{FFFD}\u{FFFD}");
        assert_eq!(pending, vec![0xE4, 0xB8]);

        let part2 = decode_utf8_incremental(&mut pending, b"OK");
        assert_eq!(part2, "\u{FFFD}OK");
        assert!(pending.is_empty());

        // Truncated tail byte at EOF flushed cleanly with lossy decode.
        let part3 = decode_utf8_incremental(&mut pending, &[0xF0, 0x9F]);
        assert!(part3.is_empty());
        assert_eq!(pending, vec![0xF0, 0x9F]);
        assert_eq!(String::from_utf8_lossy(&pending), "\u{FFFD}");
    }
    #[test]
    fn recent_output_and_ring_buffer_never_panic_on_multibyte_boundaries() {
        let queue = PtyQueue::new();
        let sample = "你好世界🚀终端测试";
        assert!(queue.push(sample.into()));
        for max_bytes in 0..=(sample.len() as u32 + 4) {
            let out = queue.recent_output(max_bytes);
            assert!(out.len() <= max_bytes as usize);
            assert!(sample.ends_with(&out));
        }
        assert_eq!(queue.recent_output(0), "");
        assert_eq!(queue.recent_output(1), "");
        assert_eq!(queue.recent_output(2), "");
        assert_eq!(queue.recent_output(3), "试");

        // Overflow 64 KiB ring buffer with 3-byte Chinese chars; must stay <= RECENT_CAPACITY and valid UTF-8.
        let block = "测".repeat(1024); // 3072 bytes
        for _ in 0..30 {
            assert!(queue.push(block.clone()));
        }
        let full = queue.recent_output(u32::MAX);
        assert!(full.len() <= RECENT_CAPACITY);
        assert!(full.len() >= RECENT_CAPACITY - 3);
        assert!(full.chars().all(|c| c == '测'));
    }
    #[test]
    fn close_wakes_pending_next_chunk_without_deadlock() {
        let queue = Arc::new(PtyQueue::new());
        let closer_q = Arc::clone(&queue);
        let t = thread::spawn(move || { thread::sleep(Duration::from_millis(10)); closer_q.close(); });
        let err = block_on(NextChunkFuture::new(queue)).expect_err("close must reject");
        t.join().expect("closer thread");
        assert_eq!(err, "PTY closed");
    }
    #[test]
    fn concurrent_waiters_reentrant_waker_and_backpressure_unblock_without_deadlock() {
        struct CountingWaker(AtomicUsize);
        impl Wake for CountingWaker {
            fn wake(self: Arc<Self>) { self.0.fetch_add(1, Ordering::SeqCst); }
            fn wake_by_ref(self: &Arc<Self>) { self.0.fetch_add(1, Ordering::SeqCst); }
        }
        struct ReentrantWaker { queue: Arc<PtyQueue>, ran: AtomicBool }
        impl Wake for ReentrantWaker {
            fn wake(self: Arc<Self>) {
                let _ = self.queue.recent_output(64);
                self.ran.store(true, Ordering::SeqCst);
            }
            fn wake_by_ref(self: &Arc<Self>) {
                let _ = self.queue.recent_output(64);
                self.ran.store(true, Ordering::SeqCst);
            }
        }

        // 1. Multiple waiters wake and dropped waiter cleans up.
        let q = Arc::new(PtyQueue::new());
        let c1 = Arc::new(CountingWaker(AtomicUsize::new(0)));
        let c2 = Arc::new(CountingWaker(AtomicUsize::new(0)));
        let c3 = Arc::new(CountingWaker(AtomicUsize::new(0)));
        let (w1, w2, w3) = (Waker::from(Arc::clone(&c1)), Waker::from(Arc::clone(&c2)), Waker::from(Arc::clone(&c3)));
        let (mut cx1, mut cx2, mut cx3) = (Context::from_waker(&w1), Context::from_waker(&w2), Context::from_waker(&w3));
        let mut f1 = Box::pin(NextChunkFuture::new(Arc::clone(&q)));
        let mut f2 = Box::pin(NextChunkFuture::new(Arc::clone(&q)));
        let mut f3 = Box::pin(NextChunkFuture::new(Arc::clone(&q)));
        assert!(matches!(f1.as_mut().poll(&mut cx1), Poll::Pending));
        assert!(matches!(f2.as_mut().poll(&mut cx2), Poll::Pending));
        assert!(matches!(f3.as_mut().poll(&mut cx3), Poll::Pending));
        drop(f2);
        assert_eq!(q.state.lock().unwrap().waiters.len(), 2);
        assert!(q.push("chunk-1".into()));
        assert_eq!(c1.0.load(Ordering::SeqCst), 1);
        assert_eq!(c2.0.load(Ordering::SeqCst), 0);
        assert_eq!(c3.0.load(Ordering::SeqCst), 1);
        drop(f1);
        assert_eq!(f3.as_mut().poll(&mut cx3), Poll::Ready(Ok("chunk-1".into())));

        // 2. Re-entrant waker calling back into queue inside wake() must not deadlock.
        let rq = Arc::new(PtyQueue::new());
        let rw = Arc::new(ReentrantWaker { queue: Arc::clone(&rq), ran: AtomicBool::new(false) });
        let rwaker = Waker::from(Arc::clone(&rw));
        let mut rcx = Context::from_waker(&rwaker);
        let mut rf = Box::pin(NextChunkFuture::new(Arc::clone(&rq)));
        assert!(matches!(rf.as_mut().poll(&mut rcx), Poll::Pending));
        assert!(rq.push("reentrant".into()));
        assert!(rw.ran.load(Ordering::SeqCst));
        drop(rf);

        // 3. Backpressure at QUEUE_CAPACITY (128 full-sized items): blocks then unblocks on drain and on close.
        let bp = Arc::new(PtyQueue::new());
        let full_item = "x".repeat(READ_BUF_SIZE);
        for _ in 0..QUEUE_CAPACITY {
            assert!(bp.push(full_item.clone()));
        }
        let started = Arc::new(AtomicBool::new(false));
        let done = Arc::new(AtomicBool::new(false));
        let (bp_t, s_t, d_t, item_t) = (Arc::clone(&bp), Arc::clone(&started), Arc::clone(&done), full_item.clone());
        let producer = thread::spawn(move || {
            s_t.store(true, Ordering::Release);
            let ok = bp_t.push(item_t);
            d_t.store(true, Ordering::Release);
            ok
        });
        while !started.load(Ordering::Acquire) { thread::yield_now(); }
        thread::sleep(Duration::from_millis(10));
        assert!(!done.load(Ordering::Acquire), "129th push must block under backpressure");
        let drained = block_on(NextChunkFuture::new(Arc::clone(&bp))).expect("drain coalesced");
        assert_eq!(drained.len(), COALESCE_LIMIT);
        assert!(producer.join().expect("producer join"));

        // Refill to capacity and ensure close() unblocks blocked producer cleanly.
        while bp.state.lock().unwrap().items.len() < QUEUE_CAPACITY {
            assert!(bp.push(full_item.clone()));
        }
        let bp_t2 = Arc::clone(&bp);
        let producer2 = thread::spawn(move || bp_t2.push(full_item));
        thread::sleep(Duration::from_millis(10));
        bp.close();
        assert!(!producer2.join().expect("producer2 join"));
    }
    #[cfg(unix)]
    #[test]
    fn sanitized_env_strips_host_secrets_and_rejects_relative_executables() {
        let mut cmd = CommandBuilder::new("/bin/sh");
        apply_sanitized_env(&mut cmd, Some("/bin/sh"));
        assert_eq!(cmd.get_env("SHELL").and_then(|s| s.to_str()), Some("/bin/sh"));
        assert_eq!(cmd.get_env("TERM").and_then(|s| s.to_str()), Some("xterm-256color"));
        assert_eq!(cmd.get_env("COLORTERM").and_then(|s| s.to_str()), Some("truecolor"));
        assert!(cmd.get_env("ANTHROPIC_API_KEY").is_none());
        assert!(cmd.get_env("OPENAI_API_KEY").is_none());
        assert!(cmd.get_env("LD_PRELOAD").is_none());
        assert!(cmd.get_env("DYLD_INSERT_LIBRARIES").is_none());
        assert!(!is_executable_file(Path::new("sh")));
        assert!(!is_executable_file(Path::new("./sh")));
        assert!(!is_executable_file(Path::new("/tmp")));
        assert!(is_executable_file(Path::new("/bin/sh")));
    }
    #[cfg(unix)]
    #[test]
    fn local_pty_shell_smoke_write_read_recent_resize_close_and_reaps_process_group() {
        use std::time::Instant;

        let mut pty = TerminalPty::spawn_shell("/tmp".into(), 80, 24).expect("spawn shell");
        let child_pid = pty.child.as_ref().and_then(|c| c.process_id()).expect("child pid") as libc::pid_t;
        let self_pid = unsafe { libc::getpid() };
        let self_pgrp = unsafe { libc::getpgrp() };
        assert_ne!(child_pid, self_pid);
        assert_ne!(child_pid, self_pgrp);
        assert_eq!(unsafe { libc::getpgid(child_pid) }, child_pid, "PTY child must lead its own process group");
        assert_eq!(unsafe { libc::getsid(child_pid) }, child_pid, "PTY child must lead its own session");

        // Run a foreground child process in a distinct foreground process group (via interactive job control)
        // and split the marker in input so we wait for real execution output rather than PTY input echo.
        pty.write("sh -c 'printf \"FG_PID=%s DRONE_%s\\n\" \"$$\" \"PTY_OK\"; exec sleep 30'\n".into())
            .expect("write foreground job");
        let deadline = Instant::now() + Duration::from_secs(5);
        let mut collected = String::new();
        while Instant::now() < deadline && !collected.contains("DRONE_PTY_OK") {
            collected.push_str(&block_on(NextChunkFuture::new(Arc::clone(&pty.queue))).expect("next_chunk"));
        }
        assert!(collected.contains("DRONE_PTY_OK"), "got: {collected:?}");
        let fg_pid = collected
            .split("FG_PID=")
            .filter_map(|rest| rest.split_whitespace().next())
            .find_map(|tok| tok.parse::<libc::pid_t>().ok())
            .expect("foreground grandchild pid");
        assert!(fg_pid > 1 && fg_pid != self_pid && fg_pid != child_pid);

        assert!(pty.recent_output(1024).contains("DRONE_PTY_OK"));
        pty.resize(100, 30).expect("resize");
        pty.close();
        pty.close();
        assert!(pty.write("after close\n".into()).is_err());
        assert_eq!(block_on(NextChunkFuture::new(Arc::clone(&pty.queue))).unwrap_err(), "PTY closed");

        // Verify the foreground grandchild in the PTY session was terminated (no orphan left behind).
        let kill_deadline = Instant::now() + Duration::from_secs(2);
        while Instant::now() < kill_deadline {
            if unsafe { libc::kill(fg_pid, 0) } != 0 {
                break;
            }
            thread::sleep(Duration::from_millis(20));
        }
        assert_ne!(
            unsafe { libc::kill(fg_pid, 0) },
            0,
            "foreground grandchild pid {fg_pid} must be terminated when PTY closes"
        );
    }
}
