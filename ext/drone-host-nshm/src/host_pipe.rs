use nsh_core::prelude::*;
use std::io::{BufRead, BufReader, Read, Write};
use std::process::Child;
use std::sync::mpsc::{self, Receiver, SyncSender, TryRecvError};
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
}

#[class]
impl HostPipe {
    /// Launch the installed host. All launch policy lives in Rust.
    pub fn spawn() -> Result<Self, String> {
        let spawned = crate::launcher::spawn()?;
        let guards = spawned.guards;
        let used_hot_slot = spawned.used_hot_slot;
        let (tx, writes) = mpsc::sync_channel::<String>(128);
        let (output, rx) = mpsc::sync_channel(128);
        let mut pipe = Self {
            child: Some(spawned.child),
            tx,
            rx,
        };
        let child = pipe.child.as_mut().unwrap();
        let mut stdin = child.stdin.take().ok_or("Missing host stdin")?;
        let mut reader = BufReader::new(child.stdout.take().ok_or("Missing host stdout")?);
        // Never block the JS thread on either stream. Dropping the pipe disconnects
        // both queues and reaps the child, unblocking outstanding reads and writes.
        let errors = output.clone();
        thread::Builder::new()
            .spawn(move || {
                for line in writes {
                    if stdin.write_all(line.as_bytes()).is_err() {
                        let _ = errors.send(Err("Host write failed".into()));
                        break;
                    }
                }
            })
            .map_err(|_| "Cannot start host writer")?;
        thread::Builder::new()
            .spawn(move || {
                let mut startup = Some(guards);
                let mut saw_first_line = false;
                loop {
                    let line = read_line(&mut reader);
                    drop(startup.take());
                    match &line {
                        Ok(_) => {
                            saw_first_line = true;
                        }
                        Err(_) => {
                            if used_hot_slot && !saw_first_line {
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
