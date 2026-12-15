use nsh_core::prelude::*;
use std::io::{BufRead, BufReader, Read, Write};
use std::process::Child;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{self, Receiver, SyncSender, TryRecvError};
use std::sync::Arc;
use std::thread;

const MAX_LINE: u64 = 8 * 1024 * 1024;
const MAX_WRITE: usize = 1024 * 1024;

fn read_line(reader: &mut impl BufRead) -> Result<String, String> {
    let mut line = String::new();
    reader
        .take(MAX_LINE)
        .read_line(&mut line)
        .map_err(|_| "Invalid host output")?;
    if !line.ends_with('\n') {
        return Err(if line.is_empty() {
            "Pipe closed"
        } else {
            "Invalid or oversized host frame"
        }
        .into());
    }
    Ok(line)
}

/// A private, bounded stdio connection to one installed Drone host.
#[class]
pub struct HostPipe {
    child: Option<Child>,
    tx: SyncSender<String>,
    rx: Receiver<Result<String, String>>,
    used_hot_slot: bool,
    saw_first_line: Arc<AtomicBool>,
}

#[class]
impl HostPipe {
    /// Launch the installed host. All launch policy lives in Rust.
    pub fn spawn() -> Result<Self, String> {
        let spawned = crate::launcher::spawn()?;
        let guards = spawned.guards;
        let used_hot_slot = spawned.used_hot_slot;
        let saw_first_line = Arc::new(AtomicBool::new(false));
        let (tx, writes) = mpsc::sync_channel::<String>(128);
        let (output, rx) = mpsc::sync_channel(128);
        let mut pipe = Self {
            child: Some(spawned.child),
            tx,
            rx,
            used_hot_slot,
            saw_first_line: Arc::clone(&saw_first_line),
        };
        let child = pipe.child.as_mut().unwrap();
        let mut stdin = child.stdin.take().ok_or("Missing host stdin")?;
        let mut reader = BufReader::new(child.stdout.take().ok_or("Missing host stdout")?);
        // Never block the JS thread on either stream. Dropping the pipe disconnects
        // both queues and reaps the child, unblocking outstanding reads and writes.
        let errors = output.clone();
        let writer_saw_first = Arc::clone(&saw_first_line);
        thread::Builder::new()
            .spawn(move || {
                for line in writes {
                    if stdin.write_all(line.as_bytes()).is_err() {
                        if used_hot_slot && !writer_saw_first.load(Ordering::Acquire) {
                            crate::launcher::mark_hot_slot_failed();
                        }
                        let _ = errors.send(Err("Host write failed".into()));
                        break;
                    }
                }
            })
            .map_err(|_| "Cannot start host writer")?;
        let reader_saw_first = Arc::clone(&saw_first_line);
        thread::Builder::new()
            .spawn(move || {
                let mut startup = Some(guards);
                loop {
                    let line = read_line(&mut reader);
                    drop(startup.take());
                    match &line {
                        Ok(_) => {
                            reader_saw_first.store(true, Ordering::Release);
                        }
                        Err(_) => {
                            if used_hot_slot && !reader_saw_first.load(Ordering::Acquire) {
                                crate::launcher::mark_hot_slot_failed();
                            }
                        }
                    }
                    let done = line.is_err();
                    if output.send(line).is_err() || done {
                        break;
                    }
                }
            })
            .map_err(|_| "Cannot start host reader")?;
        Ok(pipe)
    }

    /// Queue exactly one newline-terminated NDJSON frame, up to 1 MiB.
    pub fn write(&self, line: String) -> Result<(), String> {
        if self.child.is_none()
            || line.len() > MAX_WRITE
            || !line.ends_with('\n')
            || line[..line.len() - 1].contains(['\r', '\n'])
        {
            return Err("Invalid pipe write".into());
        }
        self.tx
            .try_send(line)
            .map_err(|_| "Host input busy or closed".into())
    }

    /// Return the next line, or an empty string when no frame is ready. Throws on EOF.
    pub fn next_line(&self) -> Result<String, String> {
        match self.rx.try_recv() {
            Ok(result) => result,
            Err(TryRecvError::Empty) => Ok(String::new()),
            Err(TryRecvError::Disconnected) => Err("Host pipe disconnected".into()),
        }
    }

    /// Stop and reap the host. Safe to call more than once.
    pub fn close(&mut self) {
        if let Some(mut child) = self.child.take() {
            if self.used_hot_slot && !self.saw_first_line.load(Ordering::Acquire) {
                crate::launcher::mark_hot_slot_failed();
            }
            #[cfg(unix)]
            {
                // The launcher created a private process group. Kill it before
                // reaping the leader so its PID cannot be recycled.
                let group = child.id() as i32;
                if group > 1 {
                    unsafe {
                        libc::kill(-group, libc::SIGKILL);
                    }
                }
            }
            let _ = child.kill();
            let _ = child.wait();
        }
    }
}

impl Drop for HostPipe {
    fn drop(&mut self) {
        self.close();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bounded_input() {
        assert_eq!(read_line(&mut &b"ok\n"[..]).unwrap(), "ok\n");
        assert!(read_line(&mut &b"partial"[..]).is_err());
        assert!(read_line(&mut &b"\xff\n"[..]).is_err());
        assert!(read_line(&mut &vec![b'a'; MAX_LINE as usize][..]).is_err());
    }

    #[cfg(unix)]
    #[test]
    fn close_before_first_line_marks_hot_slot_failed_synchronously() {
        use std::os::unix::process::CommandExt;
        use std::process::{Command, Stdio};

        let _guard = crate::launcher::HOT_SLOT_TEST_LOCK
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        crate::launcher::reset_hot_slot_bypassed_for_test();

        // Child that sleeps silently (simulating hello timeout before first frame).
        let child = Command::new("/bin/sh")
            .args(["-c", "sleep 30"])
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .process_group(0)
            .spawn()
            .expect("spawn dummy child");
        let (tx, _writes) = mpsc::sync_channel::<String>(1);
        let (_output, rx) = mpsc::sync_channel::<Result<String, String>>(1);
        let mut pipe = HostPipe {
            child: Some(child),
            tx,
            rx,
            used_hot_slot: true,
            saw_first_line: Arc::new(AtomicBool::new(false)),
        };

        assert!(!crate::launcher::is_hot_slot_bypassed());
        pipe.close();
        assert!(
            crate::launcher::is_hot_slot_bypassed(),
            "closing a hot-slot host before first frame must mark hot slot bypassed synchronously"
        );

        // Once a first line was seen, normal close must NOT mark hot slot failed.
        crate::launcher::reset_hot_slot_bypassed_for_test();
        let child2 = Command::new("/bin/sh")
            .args(["-c", "sleep 30"])
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .process_group(0)
            .spawn()
            .expect("spawn second dummy child");
        let (tx2, _writes2) = mpsc::sync_channel::<String>(1);
        let (_output2, rx2) = mpsc::sync_channel::<Result<String, String>>(1);
        let mut healthy_pipe = HostPipe {
            child: Some(child2),
            tx: tx2,
            rx: rx2,
            used_hot_slot: true,
            saw_first_line: Arc::new(AtomicBool::new(true)),
        };
        healthy_pipe.close();
        assert!(!crate::launcher::is_hot_slot_bypassed());
    }

    #[test]
    #[ignore = "requires installed Drone and Node"]
    fn installed_host_handshake() {
        let mut pipe = HostPipe::spawn().unwrap();
        let pid = pipe.child.as_ref().unwrap().id();
        pipe.write("{\"type\":\"hello\",\"protocolVersion\":1,\"lastSeq\":0,\"clientInfo\":{\"name\":\"drone-nsh\"}}\n".into()).unwrap();
        let line = pipe
            .rx
            .recv_timeout(std::time::Duration::from_secs(10))
            .unwrap()
            .unwrap();
        let welcome: serde_json::Value = serde_json::from_str(&line).unwrap();
        assert_eq!(welcome["type"], "welcome");
        assert_eq!(welcome["protocolVersion"], 1);
        assert_eq!(welcome["hostPid"], pid);
        eprintln!("Verified welcome from host pid {pid}");
        pipe.close();
    }
}
