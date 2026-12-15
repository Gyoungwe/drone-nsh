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
    "HOME", "USER", "LOGNAME", "SHELL", "PATH", "LANG", "LC_ALL", "LC_CTYPE",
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
fn validate_ssh_target(target: &str) -> Result<(), String> {
    if target.is_empty() || target.len() > 255 || target.starts_with('-')
        || target.bytes().any(|b| b <= 0x20 || b == 0x7f)
    { return Err("Invalid SSH target".into()); }
    let (user, host) = target.split_once('@').map_or((None, target), |(u, h)| (Some(u), h));
    if let Some(u) = user {
        if u.is_empty() || u.starts_with('-')
            || !u.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b'-'))
        { return Err("Invalid SSH user".into()); }
    }
    if host.is_empty() || host.starts_with('-') || host.contains('@') { return Err("Invalid SSH host".into()); }
    let host_ok = if let Some(ip6) = host.strip_prefix('[').and_then(|s| s.strip_suffix(']')) {
        !ip6.is_empty() && ip6.bytes().all(|b| b.is_ascii_hexdigit() || matches!(b, b':' | b'.' | b'%'))
    } else {
        host.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'-' | b'_' | b':'))
    };
    if !host_ok { return Err("Invalid SSH host".into()); }
    Ok(())
}

#[cfg(unix)]
fn resolve_default_shell() -> String {
    use std::os::unix::fs::PermissionsExt;
    let is_exec = |p: &Path| std::fs::metadata(p).map(|m| m.is_file() && (m.permissions().mode() & 0o111) != 0).unwrap_or(false);
    if let Ok(sh) = std::env::var("SHELL") {
        if !sh.is_empty() && !has_ctrl(&sh) && is_exec(Path::new(&sh)) { return sh; }
    }
    ["/bin/zsh", "/bin/bash", "/bin/sh"].into_iter().find(|c| is_exec(Path::new(c))).unwrap_or("/bin/sh").into()
}

#[cfg(windows)]
fn resolve_default_shell() -> String {
    let path_var = std::env::var_os("PATH").unwrap_or_default();
    for name in ["pwsh.exe", "powershell.exe", "cmd.exe"] {
        if let Some(found) = std::env::split_paths(&path_var).map(|d| d.join(name)).find(|p| p.is_file()) {
            return found.to_string_lossy().into_owned();
        }
    }
    std::env::var("ComSpec").unwrap_or_else(|_| "cmd.exe".into())
}

fn apply_sanitized_env(cmd: &mut CommandBuilder) {
    cmd.env_clear();
    let mut has_lang = false;
    for &key in ENV_ALLOWLIST {
        if let Ok(val) = std::env::var(key) {
            if key == "LANG" && !val.is_empty() { has_lang = true; }
            cmd.env(key, val);
        }
    }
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
                if n > 0 { out.push_str(std::str::from_utf8(&input[pos..pos + n]).unwrap()); pos += n; }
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
            if let Some(id) = *waiter_id {
                if let Some(idx) = q.waiters.iter().position(|(wid, _)| *wid == id) {
                    dropped_waker = Some(q.waiters.swap_remove(idx).1);
                }
            }
            if q.closed {
                *waiter_id = None;
                Poll::Ready(Err("PTY closed".into()))
            } else if let Some(mut combined) = q.items.pop_front() {
                while let Some(front) = q.items.front() {
                    if combined.len() + front.len() > COALESCE_LIMIT { break; }
                    combined.push_str(&q.items.pop_front().unwrap());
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
        let pair = native_pty_system().openpty(clamp_size(cols, rows)).map_err(|e| format!("Failed to open PTY: {e}"))?;
        let child = pair.slave.spawn_command(cmd).map_err(|e| format!("Failed to spawn PTY command: {e}"))?;
        drop(pair.slave);
        let mut reader = pair.master.try_clone_reader().map_err(|e| format!("Failed to clone PTY reader: {e}"))?;
        let writer = pair.master.take_writer().map_err(|e| format!("Failed to take PTY writer: {e}"))?;
        let queue = Arc::new(PtyQueue::new());
        let reader_queue = Arc::clone(&queue);
        thread::Builder::new().name("drone-pty-reader".into()).spawn(move || {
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
            if !pending.is_empty() { let _ = reader_queue.push(String::from_utf8_lossy(&pending).into_owned()); }
            reader_queue.mark_eof();
        }).map_err(|e| format!("Failed to start PTY reader thread: {e}"))?;
        Ok(Self { master: Mutex::new(Some(pair.master)), writer: Mutex::new(Some(writer)), child: Some(child), queue })
    }
}

#[class]
impl TerminalPty {
    /// Spawn an interactive local shell PTY in `cwd` (or user home when empty).
    pub fn spawn_shell(cwd: String, cols: u16, rows: u16) -> Result<Self, String> {
        let mut cmd = CommandBuilder::new(resolve_default_shell());
        cmd.cwd(resolve_cwd(&cwd)?);
        apply_sanitized_env(&mut cmd);
        Self::spawn_command(cmd, cols, rows)
    }
    /// Spawn a direct argv `ssh` PTY to a validated `host` or `user@host` target.
    pub fn spawn_ssh(target: String, port: u16, cwd_hint: String, cols: u16, rows: u16) -> Result<Self, String> {
        validate_ssh_target(&target)?;
        if has_ctrl(&cwd_hint) { return Err("Invalid cwd hint".into()); }
        let mut cmd = CommandBuilder::new("ssh");
        if port > 0 { cmd.args(["-p", &port.to_string()]); }
        cmd.args(["--", &target]);
        cmd.cwd(if !cwd_hint.is_empty() && Path::new(&cwd_hint).is_dir() { PathBuf::from(&cwd_hint) } else { default_home_dir() });
        apply_sanitized_env(&mut cmd);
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
        #[cfg(unix)]
        let fg_pgid = master.as_ref().and_then(|m| m.process_group_leader());
        if let Some(mut child) = self.child.take() {
            #[cfg(unix)]
            for id in [fg_pgid, child.process_id().map(|p| p as i32)].into_iter().flatten().filter(|&p| p > 1) {
                unsafe { libc::kill(-id, libc::SIGHUP); libc::kill(-id, libc::SIGKILL); }
            }
            let _ = child.kill();
            drop(master);
            let _ = child.wait();
        } else {
            drop(master);
        }
    }
}
impl Drop for TerminalPty { fn drop(&mut self) { self.close(); } }

#[cfg(test)]
mod tests {
    use super::*;
    use std::task::Wake;
    use std::time::{Duration, Instant};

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
        assert!(TerminalPty::spawn_ssh("-oProxyCommand=evil".into(), 0, "".into(), 80, 24).is_err());
        assert!(TerminalPty::spawn_ssh("host; rm -rf /".into(), 0, "".into(), 80, 24).is_err());
        assert!(TerminalPty::spawn_ssh("user@-bad".into(), 22, "".into(), 80, 24).is_err());
        assert!(TerminalPty::spawn_shell("/nonexistent/path/xyz_drone_test".into(), 80, 24).is_err());
        assert!(validate_ssh_target("ubuntu@10.0.0.5").is_ok());
        assert!(validate_ssh_target("root@[::1]").is_ok());
    }
    #[test]
    fn incremental_utf8_preserves_multibyte_chars_across_chunks() {
        let src = "你好世界🚀终端测试";
        let (mut pending, mut assembled) = (Vec::new(), String::new());
        for piece in src.as_bytes().chunks(2) { assembled.push_str(&decode_utf8_incremental(&mut pending, piece)); }
        assert!(pending.is_empty());
        assert_eq!(assembled, src);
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
    #[cfg(unix)]
    #[test]
    fn local_pty_shell_smoke_write_read_recent_resize_close() {
        let mut pty = TerminalPty::spawn_shell("/tmp".into(), 80, 24).expect("spawn shell");
        pty.write("echo DRONE_PTY_OK\n".into()).expect("write echo");
        let deadline = Instant::now() + Duration::from_secs(5);
        let mut collected = String::new();
        while Instant::now() < deadline && !collected.contains("DRONE_PTY_OK") {
            collected.push_str(&block_on(NextChunkFuture::new(Arc::clone(&pty.queue))).expect("next_chunk"));
        }
        assert!(collected.contains("DRONE_PTY_OK"), "got: {collected:?}");
        assert!(pty.recent_output(1024).contains("DRONE_PTY_OK"));
        pty.resize(100, 30).expect("resize");
        pty.close();
        pty.close();
        assert!(pty.write("after close\n".into()).is_err());
        assert_eq!(block_on(NextChunkFuture::new(Arc::clone(&pty.queue))).unwrap_err(), "PTY closed");
    }
}
