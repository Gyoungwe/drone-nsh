use nsh_core::prelude::*;
use std::io::{BufRead, BufReader, Read, Write};
use std::path::{Component, Path};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, mpsc};
use std::thread;

#[cfg(unix)]
use std::os::unix::fs::{FileTypeExt, MetadataExt, PermissionsExt};
#[cfg(unix)]
use std::os::unix::net::UnixStream;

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

/// Validates a filesystem path has no null bytes or `..` parent traversal segments.
fn validate_safe_path(raw: &str, label: &str) -> Result<(), String> {
    if raw.trim().is_empty() {
        return Err(format!("{label} must not be empty"));
    }
    if raw.contains('\0') {
        return Err(format!("{label} must not contain null bytes"));
    }
    for comp in Path::new(raw).components() {
        if matches!(comp, Component::ParentDir) {
            return Err(format!("{label} must not contain '..' path traversal"));
        }
    }
    Ok(())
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

enum PipeWriter {
    Stdio(std::process::ChildStdin),
    #[cfg(unix)]
    Unix(UnixStream),
}

impl PipeWriter {
    fn write_frame(&mut self, line: &str) -> std::io::Result<()> {
        match self {
            PipeWriter::Stdio(stdin) => {
                stdin.write_all(line.as_bytes())?;
                stdin.write_all(b"\n")?;
                stdin.flush()
            }
            #[cfg(unix)]
            PipeWriter::Unix(stream) => {
                stream.write_all(line.as_bytes())?;
                stream.write_all(b"\n")?;
                stream.flush()
            }
        }
    }
}

// A stalled peer must not freeze QuickJS or prevent its timeout from firing.
struct Outbox {
    tx: mpsc::SyncSender<String>,
    queued_bytes: Arc<AtomicUsize>,
    #[cfg(unix)]
    shutdown: Option<UnixStream>,
}

impl Outbox {
    fn start(
        mut writer: PipeWriter,
        alive: Arc<AtomicBool>,
        error: Arc<Mutex<String>>,
    ) -> Result<Self, String> {
        #[cfg(unix)]
        let shutdown = match &writer {
            PipeWriter::Unix(socket) => Some(socket.try_clone().map_err(|e| e.to_string())?),
            _ => None,
        };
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
                    let result = writer.write_frame(&line);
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
        Ok(Self {
            tx,
            queued_bytes,
            #[cfg(unix)]
            shutdown,
        })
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

impl Drop for Outbox {
    fn drop(&mut self) {
        #[cfg(unix)]
        if let Some(socket) = &self.shutdown {
            let _ = socket.shutdown(std::net::Shutdown::Both);
        }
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
/// over either child stdio or a `0600` Unix Domain Socket (zero TCP ports).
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

    fn close_inner(&self) {
        self.alive.store(false, Ordering::Release);

        // Release a reader blocked on a full queue even if JS retains the closed handle.
        if let Ok(mut rx) = self.rx.lock() {
            *rx = mpsc::channel().1;
        }

        // Close write side first so child/peer receives EOF immediately.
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
    /// Spawns a pure-Node Drone host child process with `DRONE_NSH_PIPE_TOKEN` injected via env
    /// (never passed on CLI args) and connects to its private `stdin`/`stdout` NDJSON pipe.
    pub fn spawn(
        command: String,
        args_json: String,
        cwd: String,
        token: String,
    ) -> Result<Self, String> {
        let cmd_trimmed = command.trim();
        if cmd_trimmed.is_empty() || cmd_trimmed.contains('\0') {
            return Err(
                "HostPipe.spawn: command must be non-empty and contain no null bytes".into(),
            );
        }
        if token.is_empty() || token.contains('\0') || token.contains('\n') || token.contains('\r')
        {
            return Err("HostPipe.spawn: token must be non-empty and single-line".into());
        }
        let args: Vec<String> = if args_json.trim().is_empty() {
            Vec::new()
        } else {
            serde_json::from_str(&args_json)
                .map_err(|_| "HostPipe.spawn: invalid argsJson".to_owned())?
        };
        if cmd_trimmed.contains(&token) || args.iter().any(|a| a.contains(&token)) {
            return Err(
                "HostPipe.spawn: pipe token must never be passed in command arguments".into(),
            );
        }

        let mut proc_cmd = Command::new(cmd_trimmed);
        proc_cmd
            .args(&args)
            .env("DRONE_NSH_PIPE_TOKEN", &token)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null());

        if !cwd.trim().is_empty() {
            validate_safe_path(&cwd, "cwd")?;
            proc_cmd.current_dir(cwd.trim());
        }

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
        let writer = Outbox::start(PipeWriter::Stdio(stdin), alive.clone(), last_error.clone())?;
        Ok(Self {
            writer: Mutex::new(Some(writer)),
            rx: Mutex::new(rx),
            child: Mutex::new(Some(child)),
            alive,
            last_error,
            host_pid,
        })
    }

    /// Connects to a `0600` private Unix Domain Socket after validating path safety and file mode.
    pub fn connect_socket(socket_path: String, token: String) -> Result<Self, String> {
        validate_safe_path(&socket_path, "socketPath")?;
        if token.is_empty() || token.contains('\0') || token.contains('\n') || token.contains('\r')
        {
            return Err("HostPipe.connectSocket: token must be non-empty and single-line".into());
        }

        #[cfg(not(unix))]
        {
            let _ = (socket_path, token);
            return Err("HostPipe.connectSocket is only supported on Unix platforms".into());
        }

        #[cfg(unix)]
        {
            if !Path::new(&socket_path).is_absolute() || socket_path.len() > 103 {
                return Err("Expected absolute Unix socket path up to 103 bytes".into());
            }
            crate::system_os::trusted_target(Path::new(&socket_path), false, false)?;
            let meta = std::fs::symlink_metadata(&socket_path).map_err(|e| {
                redact_secret(&format!("HostPipe.connectSocket: stat failed: {e}"), &token)
            })?;
            if !meta.file_type().is_socket() {
                return Err("HostPipe.connectSocket: not a Unix domain socket".into());
            }
            let mode = meta.permissions().mode() & 0o7777;
            if mode != 0o600 {
                return Err(format!(
                    "HostPipe.connectSocket: insecure socket permissions {:04o} (expected 0600)",
                    mode
                ));
            }
            let current_uid = unsafe { libc::geteuid() };
            if meta.uid() != current_uid {
                return Err(
                    "HostPipe.connectSocket: socket owner does not match current user".into(),
                );
            }

            let stream = UnixStream::connect(&socket_path).map_err(|e| {
                redact_secret(&format!("HostPipe.connectSocket failed: {e}"), &token)
            })?;
            #[cfg(target_os = "macos")]
            {
                use std::os::fd::AsRawFd;
                let (mut uid, mut gid) = (0, 0);
                // SAFETY: the connected descriptor and both output slots live through the call.
                if unsafe { libc::getpeereid(stream.as_raw_fd(), &mut uid, &mut gid) } != 0
                    || uid != current_uid
                {
                    return Err("Unexpected Unix socket peer".into());
                }
            }
            let connected = std::fs::symlink_metadata(&socket_path)
                .map_err(|_| "Socket vanished during connect".to_owned())?;
            if connected.dev() != meta.dev()
                || connected.ino() != meta.ino()
                || connected.uid() != current_uid
                || connected.mode() & 0o7777 != 0o600
            {
                return Err("Socket changed during connect".into());
            }
            let read_stream = stream.try_clone().map_err(|e| {
                redact_secret(&format!("HostPipe.connectSocket clone failed: {e}"), &token)
            })?;

            let alive = Arc::new(AtomicBool::new(true));
            let last_error = Arc::new(Mutex::new(String::new()));
            let (tx, rx) = mpsc::sync_channel::<String>(MAX_BUFFERED_FRAMES);
            Self::spawn_reader_thread(
                read_stream,
                tx,
                Arc::clone(&alive),
                Arc::clone(&last_error),
                token,
            )?;

            let writer =
                Outbox::start(PipeWriter::Unix(stream), alive.clone(), last_error.clone())?;
            Ok(Self {
                writer: Mutex::new(Some(writer)),
                rx: Mutex::new(rx),
                child: Mutex::new(None),
                alive,
                last_error,
                host_pid: 0,
            })
        }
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

    /// Returns `true` if the underlying pipe/child process is still active.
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

    /// Returns the spawned child host PID (or `0` for Unix socket connections).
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
        let args_json = serde_json::to_string(&["-e", script]).unwrap();
        let mut pipe = HostPipe::spawn("node".into(), args_json, String::new(), token.clone())
            .expect("spawn node");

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
        let args = serde_json::to_string(&["-e", "setTimeout(() => {}, 5000)"]).unwrap();
        let mut pipe = HostPipe::spawn(
            "node".into(),
            args,
            String::new(),
            crate::SystemOs::generate_pipe_token().unwrap(),
        )
        .unwrap();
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

    #[test]
    fn host_pipe_rejects_token_in_args() {
        let token = "supersecret999";
        let args_json = serde_json::to_string(&vec!["--token", token]).unwrap();
        let err = HostPipe::spawn(
            "/bin/sh".to_owned(),
            args_json,
            String::new(),
            token.to_owned(),
        )
        .err()
        .expect("should reject token in args");
        assert!(err.contains("never be passed in command arguments"));
    }

    #[cfg(unix)]
    #[test]
    fn host_pipe_unix_socket_0600_roundtrip_and_perm_check() {
        use std::os::unix::net::UnixListener;

        let dir = std::env::temp_dir().join(format!("drone-nshm-sock-test-{}", std::process::id()));
        let _ = std::fs::create_dir_all(&dir);
        let sock_path = dir.join("host.sock");
        let _ = std::fs::remove_file(&sock_path);

        let listener = UnixListener::bind(&sock_path).expect("bind unix socket");

        // Insecure 0644 permissions must be rejected
        std::fs::set_permissions(&sock_path, std::fs::Permissions::from_mode(0o644)).unwrap();
        let perm_err = HostPipe::connect_socket(
            sock_path.to_string_lossy().to_string(),
            "tok-123".to_owned(),
        )
        .err()
        .expect("should reject 0644 socket");
        assert!(perm_err.contains("insecure socket permissions"));

        // 0600 permissions succeed
        std::fs::set_permissions(&sock_path, std::fs::Permissions::from_mode(0o600)).unwrap();

        let server_thread = thread::spawn(move || {
            if let Ok((mut stream, _)) = listener.accept() {
                let mut reader = BufReader::new(stream.try_clone().unwrap());
                let mut line = String::new();
                if reader.read_line(&mut line).is_ok() {
                    let _ = stream.write_all(
                        b"{\"type\":\"welcome\",\"protocolVersion\":1,\"hostPid\":4242,\"currentSeq\":3}\n",
                    );
                    let _ = stream.flush();
                }
            }
        });

        let mut pipe = HostPipe::connect_socket(
            sock_path.to_string_lossy().to_string(),
            "tok-123".to_owned(),
        )
        .expect("connect 0600 socket");
        pipe.send_frame(r#"{"type":"hello","token":"tok-123"}"#.to_owned())
            .expect("send hello");
        let frames = wait_for_frames(&mut pipe, 1, 2000);
        assert_eq!(frames.len(), 1);
        assert_eq!(frames[0]["hostPid"], 4242);

        pipe.close();
        let _ = server_thread.join();
        let _ = std::fs::remove_file(&sock_path);
        let _ = std::fs::remove_dir(&dir);
    }
}
