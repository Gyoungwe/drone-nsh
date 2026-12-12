use nsh_core::prelude::*;
use std::io::{BufRead, BufReader, Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, mpsc};
use std::thread;

/// Maximum allowed single NDJSON frame size (16 MiB), matching `S2-1B` protocol cap.
pub const MAX_FRAME_BYTES: usize = 16 * 1024 * 1024;
/// Maximum queued inbound frames buffered in memory before applying backpressure.
const MAX_BUFFERED_FRAMES: usize = 8;

/// Redacts any occurrence of `secret` from `text` so tokens never leak into errors or logs.
fn redact_secret(text: &str, secret: &str) -> String {
    if secret.is_empty() || !text.contains(secret) {
        return text.to_owned();
    }
    text.replace(secret, "[redacted]")
}

// Resolve only build-time installation locations. Never search the runtime
// working directory, the caller's PATH, or a user-supplied command line.
fn canonical_file(path: &Path, label: &str) -> Result<PathBuf, String> {
    if path.is_absolute() {
        if let Ok(file) = path.canonicalize() {
            if file.is_file() {
                return Ok(file);
            }
        }
    }
    Err(format!("Missing or invalid {label}"))
}

fn node_binary() -> Result<PathBuf, String> {
    let path = option_env!("DRONE_NSH_NODE").unwrap_or(if cfg!(target_os = "macos") {
        "/opt/homebrew/bin/node"
    } else {
        "/usr/bin/node"
    });
    canonical_file(Path::new(path), "Node executable")
}

const HOST_ENTRY: &str = "packages/backend/src/nsh-host/cli.ts";

fn host_root() -> Result<PathBuf, String> {
    let root = if let Some(installed) = option_env!("DRONE_NSH_HOST_ROOT") {
        PathBuf::from(installed)
    } else {
        let workspace = Path::new(env!("CARGO_MANIFEST_DIR"))
            .ancestors()
            .nth(3)
            .ok_or("Missing Drone workspace")?;
        let main = workspace.join("Drone");
        // During S2-1 the host exists only on the integration branch.
        if cfg!(debug_assertions) && !main.join(HOST_ENTRY).exists() {
            workspace.join("Drone-worktrees/drone-T794-integrate")
        } else {
            main
        }
    };
    if !root.is_absolute() {
        return Err("Expected absolute Drone installation path".into());
    }
    root.canonicalize()
        .map_err(|_| "Drone host installation not found".into())
}

fn configure_stdio(cmd: &mut Command, token: &str) -> Result<(), String> {
    if token.len() != 64 || !token.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err("Invalid pipe token".into());
    }
    cmd.env_clear();
    for name in ["HOME", "LANG", "TMPDIR"] {
        if let Some(value) = std::env::var_os(name) {
            cmd.env(name, value);
        }
    }
    cmd.env(
        "PATH",
        "/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin",
    )
    .env("DRONE_NSH_PIPE_TOKEN", token)
    .stdin(Stdio::piped())
    .stdout(Stdio::piped())
    .stderr(Stdio::null());
    Ok(())
}

fn validate_args(cmd: &Command, entry: &Path) -> Result<(), String> {
    if !cmd.get_args().eq([
        std::ffi::OsStr::new("--disable-sigusr1"),
        std::ffi::OsStr::new("--import"),
        std::ffi::OsStr::new("jiti/register"),
        entry.as_os_str(),
    ]) {
        return Err("Unexpected Node launch arguments".into());
    }
    Ok(())
}

fn host_command(token: &str) -> Result<Command, String> {
    let root = host_root()?;
    let entry = canonical_file(&root.join(HOST_ENTRY), "Drone host entry")?;
    if !entry.starts_with(&root) {
        return Err("Host entry outside installation".into());
    }
    canonical_file(&root.join("node_modules/jiti/package.json"), "jiti preload")?;
    let mut cmd = Command::new(node_binary()?);
    cmd.current_dir(&root)
        .args(["--disable-sigusr1", "--import", "jiti/register"])
        .arg(&entry);
    validate_args(&cmd, &entry)?;
    configure_stdio(&mut cmd, token)?;
    Ok(cmd)
}

/// Reads a single newline-delimited line up to `max_bytes` without unbounded allocation.
/// Returns `Ok(None)` on EOF, `Ok(Some(line))` on a valid line, or `Err(msg)` if oversized/IO error.
fn read_bounded_line<R: BufRead>(
    reader: &mut R,
    max_bytes: usize,
) -> Result<Option<String>, String> {
    let mut buf = Vec::new();
    loop {
        let available = match reader.fill_buf() {
            Ok(slice) => slice,
            Err(err) if err.kind() == std::io::ErrorKind::Interrupted => continue,
            Err(err) => return Err(format!("pipe read error: {err}")),
        };
        if available.is_empty() {
            if buf.is_empty() {
                return Ok(None);
            }
            return Err("Incomplete NDJSON frame at EOF".into());
        }
        if let Some(pos) = available.iter().position(|&b| b == b'\n') {
            let chunk_len = pos + 1;
            if buf.len() + pos >= max_bytes {
                reader.consume(chunk_len);
                return Err(format!("inbound frame exceeded {} bytes limit", max_bytes));
            }
            buf.extend_from_slice(&available[..pos]);
            reader.consume(chunk_len);
            break;
        } else {
            let len = available.len();
            if buf.len() + len >= max_bytes {
                reader.consume(len);
                return Err(format!("inbound frame exceeded {} bytes limit", max_bytes));
            }
            buf.extend_from_slice(available);
            reader.consume(len);
        }
    }

    if buf.last() == Some(&b'\r') {
        buf.pop();
    }
    String::from_utf8(buf)
        .map(Some)
        .map_err(|err| format!("invalid UTF-8 in NDJSON frame: {err}"))
}

// A stalled peer must not freeze QuickJS or prevent its timeout from firing.
struct Outbox {
    tx: mpsc::SyncSender<String>,
    queued_bytes: Arc<AtomicUsize>,
}

impl Outbox {
    fn start(
        mut writer: std::process::ChildStdin,
        alive: Arc<AtomicBool>,
        error: Arc<Mutex<String>>,
    ) -> Result<Self, String> {
        let (tx, rx) = mpsc::sync_channel::<String>(128);
        let queued_bytes = Arc::new(AtomicUsize::new(0));
        let bytes = queued_bytes.clone();
        thread::Builder::new()
            .name("host-pipe-writer".into())
            .spawn(move || {
                for line in rx {
                    if !alive.load(Ordering::Acquire) {
                        break;
                    }
                    let result = writer
                        .write_all(line.as_bytes())
                        .and_then(|_| writer.write_all(b"\n"))
                        .and_then(|_| writer.flush());
                    bytes.fetch_sub(line.len(), Ordering::Relaxed);
                    if result.is_err() {
                        if let Ok(mut slot) = error.lock() {
                            *slot = "HostPipe write failed".into();
                        }
                        alive.store(false, Ordering::Release);
                        break;
                    }
                }
            })
            .map_err(|e| e.to_string())?;
        Ok(Self { tx, queued_bytes })
    }

    fn enqueue(&self, line: String) -> Result<(), String> {
        let len = line.len();
        let prev = self.queued_bytes.fetch_add(len, Ordering::Relaxed);
        if prev + len > MAX_FRAME_BYTES * 2 || self.tx.try_send(line).is_err() {
            self.queued_bytes.fetch_sub(len, Ordering::Relaxed);
            return Err("HostPipe writer unavailable or queue full".into());
        }
        Ok(())
    }
}

// Own the child from the moment spawn succeeds, including all setup error paths.
struct ManagedChild(Child);

impl ManagedChild {
    #[cfg(any(target_os = "macos", target_os = "linux"))]
    fn exited(&mut self) -> bool {
        // SAFETY: waitid writes to initialized storage. Leave the leader unreaped
        // until Drop so its PID cannot be reused before group shutdown.
        unsafe {
            let mut status: libc::siginfo_t = std::mem::zeroed();
            libc::waitid(
                libc::P_PID,
                self.0.id(),
                &mut status,
                libc::WEXITED | libc::WNOHANG | libc::WNOWAIT,
            ) == 0
                && status.si_pid() != 0
        }
    }
    #[cfg(not(any(target_os = "macos", target_os = "linux")))]
    fn exited(&mut self) -> bool {
        matches!(self.0.try_wait(), Ok(Some(_)))
    }
}

impl Drop for ManagedChild {
    fn drop(&mut self) {
        #[cfg(any(target_os = "macos", target_os = "linux"))]
        {
            // SAFETY: this child was spawned in its own process group. Also
            // stop ordinary descendants retaining either end of the pipe.
            let group = self.0.id() as libc::pid_t;
            if group > 1 {
                unsafe {
                    libc::kill(-group, libc::SIGKILL);
                }
            }
        }
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}

/// Bidirectional private NDJSON pipe client for communicating with the pure-Node Drone host
/// over child stdio only.
#[class]
pub struct HostPipe {
    writer: Mutex<Option<Outbox>>,
    rx: Mutex<mpsc::Receiver<String>>,
    child: Mutex<Option<ManagedChild>>,
    alive: Arc<AtomicBool>,
    last_error: Arc<Mutex<String>>,
    host_pid: u32,
}

impl HostPipe {
    fn spawn_reader_thread<R: Read + Send + 'static>(
        reader: R,
        tx: mpsc::SyncSender<String>,
        alive: Arc<AtomicBool>,
        last_error: Arc<Mutex<String>>,
        token: String,
    ) -> Result<(), String> {
        thread::Builder::new()
            .name("host-pipe-reader".into())
            .spawn(move || {
                let mut buf_reader = BufReader::new(reader);
                loop {
                    match read_bounded_line(&mut buf_reader, MAX_FRAME_BYTES) {
                        Ok(Some(line)) => {
                            let trimmed = line.trim();
                            if trimmed.is_empty() {
                                continue;
                            }
                            // Validate on the reader thread. Preserve the wire JSON verbatim
                            // so polling never builds and re-serializes an entire JSON tree.
                            if !trimmed.starts_with('{')
                                || serde_json::from_str::<serde::de::IgnoredAny>(trimmed).is_err()
                            {
                                if let Ok(mut slot) = last_error.lock() {
                                    *slot = "Malformed inbound JSON frame".into();
                                }
                                break;
                            }
                            if tx.send(line).is_err() {
                                break;
                            }
                        }
                        Ok(None) => {
                            break;
                        }
                        Err(err) => {
                            let safe = redact_secret(&err, &token);
                            if let Ok(mut slot) = last_error.lock() {
                                *slot = safe;
                            }
                            break;
                        }
                    }
                }
                alive.store(false, Ordering::Release);
            })
            .map(|_| ())
            .map_err(|e| e.to_string())
    }

    fn launch(mut proc_cmd: Command, token: String) -> Result<Self, String> {
        #[cfg(any(target_os = "macos", target_os = "linux"))]
        std::os::unix::process::CommandExt::process_group(&mut proc_cmd, 0);
        let mut child = ManagedChild(
            proc_cmd
                .spawn()
                .map_err(|e| redact_secret(&format!("HostPipe.spawn failed: {e}"), &token))?,
        );

        let host_pid = child.0.id();
        let stdin = child
            .0
            .stdin
            .take()
            .ok_or_else(|| "HostPipe.spawn: failed to capture child stdin".to_owned())?;
        let stdout = child
            .0
            .stdout
            .take()
            .ok_or_else(|| "HostPipe.spawn: failed to capture child stdout".to_owned())?;

        let alive = Arc::new(AtomicBool::new(true));
        let last_error = Arc::new(Mutex::new(String::new()));

        let (tx, rx) = mpsc::sync_channel::<String>(MAX_BUFFERED_FRAMES);
        Self::spawn_reader_thread(
            stdout,
            tx,
            Arc::clone(&alive),
            Arc::clone(&last_error),
            token,
        )?;
        let writer = Outbox::start(stdin, alive.clone(), last_error.clone())?;
        Ok(Self {
            writer: Mutex::new(Some(writer)),
            rx: Mutex::new(rx),
            child: Mutex::new(Some(child)),
            alive,
            last_error,
            host_pid,
        })
    }

    fn close_inner(&self) {
        self.alive.store(false, Ordering::Release);

        // Release a reader blocked on a full queue even if JS retains the closed handle.
        if let Ok(mut rx) = self.rx.lock() {
            *rx = mpsc::channel().1;
        }

        // Close write side first so child receives EOF immediately.
        if let Ok(mut w_guard) = self.writer.lock() {
            w_guard.take();
        }

        // Reap spawned child cleanly so no zombie or orphan process remains.
        if let Ok(mut c_guard) = self.child.lock() {
            c_guard.take();
        }
    }
}

impl Drop for HostPipe {
    fn drop(&mut self) {
        self.close_inner();
    }
}

#[class]
impl HostPipe {
    /// The only public launch parameter is the freshly generated hello token.
    pub fn spawn(token: String) -> Result<Self, String> {
        let cmd = host_command(&token)?;
        Self::launch(cmd, token)
    }

    /// Queues a single NDJSON frame (up to 16 MiB). The writer flushes after each line.
    pub fn send_frame(&mut self, line_json: String) -> Result<(), String> {
        if !self.alive.load(Ordering::Acquire) {
            return Err("HostPipe is closed".into());
        }
        let trimmed = line_json.trim_end_matches(['\r', '\n']);
        if trimmed.is_empty() {
            return Err("HostPipe.sendFrame: frame must not be empty".into());
        }
        if trimmed.contains('\n') || trimmed.contains('\r') {
            return Err("HostPipe.sendFrame: NDJSON frame must be a single line".into());
        }
        if trimmed.len() >= MAX_FRAME_BYTES {
            return Err(format!(
                "HostPipe.sendFrame: frame size {} exceeds 16 MiB limit ({})",
                trimmed.len() + 1,
                MAX_FRAME_BYTES
            ));
        }

        let len = trimmed.len();
        let mut frame = line_json;
        frame.truncate(len);
        self.writer
            .lock()
            .map_err(|_| "HostPipe writer lock poisoned".to_owned())?
            .as_ref()
            .ok_or_else(|| "HostPipe is closed".to_owned())?
            .enqueue(frame)
    }

    /// Non-blocking drain of up to `max_count` buffered inbound NDJSON frames as a JSON array string.
    pub fn poll_frames(&mut self, max_count: u32) -> String {
        let cap = (max_count as usize).min(MAX_BUFFERED_FRAMES);
        let mut batch = String::from("[");
        if let Ok(rx) = self.rx.lock() {
            for line in rx.try_iter().take(cap) {
                if batch.len() > 1 {
                    batch.push(',');
                }
                batch.push_str(&line);
                if batch.len() >= 1024 * 1024 {
                    break;
                }
            }
        }
        batch.push(']');
        batch
    }

    /// Returns `true` if the underlying child process is still active.
    pub fn is_alive(&self) -> bool {
        if !self.alive.load(Ordering::Acquire) {
            return false;
        }
        if let Ok(mut c_guard) = self.child.lock() {
            if let Some(child) = c_guard.as_mut() {
                if child.exited() {
                    self.alive.store(false, Ordering::Release);
                    return false;
                }
            }
        }
        true
    }

    /// Returns the spawned child host PID.
    pub fn host_pid(&self) -> u32 {
        self.host_pid
    }

    /// Returns the last redacted error message recorded by the pipe, or an empty string.
    pub fn last_error(&self) -> String {
        self.last_error
            .lock()
            .map(|s| s.clone())
            .unwrap_or_default()
    }

    /// Closes the pipe and cleanly terminates/reaps any spawned child process.
    pub fn close(&mut self) {
        self.close_inner();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{Duration, Instant};

    fn wait_for_frames(
        pipe: &mut HostPipe,
        min_count: usize,
        timeout_ms: u64,
    ) -> Vec<serde_json::Value> {
        let deadline = Instant::now() + Duration::from_millis(timeout_ms);
        let mut out = Vec::new();
        while out.len() < min_count && Instant::now() < deadline {
            let raw = pipe.poll_frames(64);
            let batch: Vec<serde_json::Value> = serde_json::from_str(&raw).unwrap_or_default();
            out.extend(batch);
            if out.len() < min_count {
                thread::sleep(Duration::from_millis(10));
            }
        }
        out
    }

    #[test]
    fn host_pipe_spawn_ndjson_roundtrip_and_clean_drop() {
        let token = crate::SystemOs::generate_pipe_token().unwrap();
        // Parse the actual protocol instead of matching JSON substrings in a shell.
        let script = r#"
const lines = require("node:readline").createInterface({input: process.stdin});
lines.on("line", line => {
  const frame = JSON.parse(line);
  if (frame.type === "hello") {
    if (!frame.token || frame.token !== process.env.DRONE_NSH_PIPE_TOKEN) process.exit(2);
    console.log(JSON.stringify({type:"welcome", protocolVersion:1, hostPid:process.pid, currentSeq:7}));
  } else if (frame.type === "invoke" && frame.method === "sessions.list") {
    console.log(JSON.stringify({type:"result", id:frame.id, ok:true, data:{pong:true}}));
  }
});
"#;
        let mut pipe = fixture(script, &token);

        let pid = pipe.host_pid();
        assert!(pid > 0);
        #[cfg(any(target_os = "macos", target_os = "linux"))]
        assert_eq!(unsafe { libc::getpgid(pid as _) }, pid as libc::pid_t);
        assert!(pipe.is_alive());

        let hello = format!(
            r#"{{"type":"hello","token":"{}","lastSeq":0,"clientInfo":{{"name":"drone-nsh","version":"0.1.0"}}}}"#,
            token
        );
        pipe.send_frame(hello).expect("send hello");

        let frames = wait_for_frames(&mut pipe, 1, 2000);
        assert_eq!(frames.len(), 1);
        assert_eq!(frames[0]["type"], "welcome");
        assert_eq!(frames[0]["protocolVersion"], 1);
        assert_eq!(frames[0]["currentSeq"], 7);
        assert_eq!(frames[0]["hostPid"], pid);

        pipe.send_frame(
            r#"{"type":"invoke","id":"req-1","method":"sessions.list","args":[]}"#.to_owned(),
        )
        .expect("send invoke");
        let res_frames = wait_for_frames(&mut pipe, 1, 2000);
        assert_eq!(res_frames.len(), 1);
        assert_eq!(res_frames[0]["type"], "result");
        assert_eq!(res_frames[0]["id"], "req-1");
        assert_eq!(res_frames[0]["ok"], true);
        assert_eq!(res_frames[0]["data"]["pong"], true);

        // Enforce 16 MiB frame limit
        let oversized = "x".repeat(MAX_FRAME_BYTES + 1);
        let err = pipe.send_frame(oversized).unwrap_err();
        assert!(err.contains("16 MiB"));

        // Drop must reap child process cleanly (kill(pid, 0) fails with ESRCH)
        drop(pipe);
        thread::sleep(Duration::from_millis(50));
        #[cfg(unix)]
        {
            let rc = unsafe { libc::kill(pid as libc::pid_t, 0) };
            assert_eq!(rc, -1, "child process {pid} should be reaped after Drop");
        }
    }

    #[test]
    fn stalled_child_does_not_block_send_or_close() {
        let mut pipe = fixture(
            "setTimeout(() => {}, 5000)",
            &crate::SystemOs::generate_pipe_token().unwrap(),
        );
        let frame = format!(r#"{{"data":"{}"}}"#, "x".repeat(MAX_FRAME_BYTES - 12));
        assert_eq!(frame.len() + 1, MAX_FRAME_BYTES);
        assert!(pipe.send_frame(format!("{frame} ")).is_err());
        let start = Instant::now();
        pipe.send_frame(frame).unwrap();
        assert_eq!(pipe.poll_frames(0), "[]");
        pipe.close();
        pipe.close();
        assert!(!pipe.is_alive());
        assert!(start.elapsed() < Duration::from_secs(3));
    }

    #[test]
    fn bounded_ndjson_rejects_oversized_and_invalid_utf8() {
        assert!(read_bounded_line(&mut &b"{}"[..], 4).is_err());
        assert!(read_bounded_line(&mut &b"1234\n"[..], 4).is_err());
        assert!(read_bounded_line(&mut &b"12345"[..], 4).is_err());
        assert!(read_bounded_line(&mut &b"\xff\n"[..], 4).is_err());
        assert_eq!(
            read_bounded_line(&mut &b"{}\r\n"[..], 4).unwrap().unwrap(),
            "{}"
        );
    }

    // Only tests can provide the loopback script. No production RPC accepts argv.
    fn fixture(script: &str, token: &str) -> HostPipe {
        let mut cmd = Command::new(node_binary().unwrap());
        cmd.args(["--disable-sigusr1", "-e", script]);
        configure_stdio(&mut cmd, token).unwrap();
        HostPipe::launch(cmd, token.into()).unwrap()
    }

    #[test]
    fn launch_rebuilds_environment_and_rejects_extra_flags_without_exec() {
        let token = crate::SystemOs::generate_pipe_token().unwrap();
        let entry = Path::new("/fixture/cli.ts");
        let mut cmd = Command::new("node");
        cmd.args(["--disable-sigusr1", "--import", "jiti/register"])
            .arg(entry)
            .env("NODE_OPTIONS", "--require fixture --inspect_brk")
            .env("NODE_DEBUG", "*")
            .env("NODE_PATH", "fixture")
            .env("VSCODE_INSPECTOR_OPTIONS", "fixture");
        configure_stdio(&mut cmd, &token).unwrap();
        assert!(cmd.get_envs().all(|(key, _)| matches!(
            key.to_str(),
            Some("HOME" | "LANG" | "TMPDIR" | "PATH" | "DRONE_NSH_PIPE_TOKEN")
        )));
        assert!(validate_args(&cmd, entry).is_ok());
        let mut missing_guard = Command::new("node");
        missing_guard.args(["--import", "jiti/register"]).arg(entry);
        assert!(validate_args(&missing_guard, entry).is_err());
        for flag in [
            "--env-file",
            "--env-file-if-exists",
            "--env-file=fixture",
            "--inspect",
            "--inspect_brk",
            "--require",
            "--import",
            "extra",
        ] {
            let mut invalid = Command::new("node");
            invalid.arg(flag).args(cmd.get_args());
            assert!(validate_args(&invalid, entry).is_err());
        }
        assert!(configure_stdio(&mut cmd, "short").is_err());
        assert!(configure_stdio(&mut cmd, &"g".repeat(64)).is_err());
        assert!(canonical_file(Path::new("node"), "node").is_err());
        assert!(canonical_file(Path::new("/missing-drone-fixture/cli.ts"), "entry").is_err());
    }
}
