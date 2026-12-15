use nsh_core::prelude::*;
use std::collections::VecDeque;
use std::future::Future;
use std::io::{BufRead, BufReader, Read, Write};
use std::pin::Pin;
use std::process::Child;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{self, SyncSender};
use std::sync::{Arc, Condvar, Mutex};
use std::task::{Context, Poll, Waker};
use std::thread;

const MAX_LINE: u64 = 8 * 1024 * 1024;
const MAX_WRITE: usize = 1024 * 1024;
const QUEUE_CAPACITY: usize = 128;
const MAX_BATCH: usize = 32;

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

struct BatchQueue {
    items: VecDeque<Result<String, String>>,
    closed: bool,
    eof: bool,
    waker: Option<Waker>,
}

struct SharedQueue {
    state: Mutex<BatchQueue>,
    not_full: Condvar,
}

impl SharedQueue {
    fn new() -> Self {
        Self {
            state: Mutex::new(BatchQueue {
                items: VecDeque::with_capacity(MAX_BATCH),
                closed: false,
                eof: false,
                waker: None,
            }),
            not_full: Condvar::new(),
        }
    }

    fn push(&self, item: Result<String, String>) -> bool {
        let waker = {
            let mut q = self.state.lock().unwrap_or_else(|e| e.into_inner());
            while !q.closed && q.items.len() >= QUEUE_CAPACITY {
                q = self.not_full.wait(q).unwrap_or_else(|e| e.into_inner());
            }
            if q.closed {
                return false;
            }
            q.items.push_back(item);
            q.waker.take()
        };
        if let Some(waker) = waker {
            waker.wake();
        }
        true
    }

    fn mark_eof(&self) {
        let waker = {
            let mut q = self.state.lock().unwrap_or_else(|e| e.into_inner());
            q.eof = true;
            q.waker.take()
        };
        if let Some(waker) = waker {
            waker.wake();
        }
    }

    fn close(&self) {
        let waker = {
            let mut q = self.state.lock().unwrap_or_else(|e| e.into_inner());
            q.closed = true;
            self.not_full.notify_all();
            q.waker.take()
        };
        if let Some(waker) = waker {
            waker.wake();
        }
    }

    fn try_pop_one(&self) -> Result<String, String> {
        let mut q = self.state.lock().unwrap_or_else(|e| e.into_inner());
        if q.closed {
            return Err("Host pipe disconnected".into());
        }
        match q.items.pop_front() {
            Some(result) => {
                self.not_full.notify_one();
                result
            }
            None if q.eof => Err("Host pipe disconnected".into()),
            None => Ok(String::new()),
        }
    }

    fn poll_batch(&self, cx: &mut Context<'_>) -> Poll<Result<Vec<String>, String>> {
        let mut q = self.state.lock().unwrap_or_else(|e| e.into_inner());
        if q.closed {
            return Poll::Ready(Err("Host pipe closed".into()));
        }
        if !q.items.is_empty() {
            let mut batch = Vec::with_capacity(q.items.len().min(MAX_BATCH));
            while batch.len() < MAX_BATCH {
                match q.items.pop_front() {
                    Some(Ok(line)) => batch.push(line),
                    Some(Err(err)) => {
                        if batch.is_empty() {
                            self.not_full.notify_one();
                            return Poll::Ready(Err(err));
                        }
                        q.items.push_front(Err(err));
                        break;
                    }
                    None => break,
                }
            }
            self.not_full.notify_all();
            return Poll::Ready(Ok(batch));
        }
        if q.eof {
            return Poll::Ready(Err("Host pipe disconnected".into()));
        }
        q.waker = Some(cx.waker().clone());
        Poll::Pending
    }
}

struct NextBatchFuture {
    queue: Arc<SharedQueue>,
}

impl Future for NextBatchFuture {
    type Output = Result<Vec<String>, String>;

    fn poll(self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<Self::Output> {
        self.queue.poll_batch(cx)
    }
}

/// A private, bounded stdio connection to one installed Drone host.
#[class]
pub struct HostPipe {
    child: Option<Child>,
    tx: SyncSender<String>,
    queue: Arc<SharedQueue>,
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
        let (tx, writes) = mpsc::sync_channel::<String>(QUEUE_CAPACITY);
        let queue = Arc::new(SharedQueue::new());
        let mut pipe = Self {
            child: Some(spawned.child),
            tx,
            queue: Arc::clone(&queue),
            used_hot_slot,
            saw_first_line: Arc::clone(&saw_first_line),
        };
        let child = pipe.child.as_mut().ok_or("Missing host child")?;
        let mut stdin = child.stdin.take().ok_or("Missing host stdin")?;
        let mut reader = BufReader::new(child.stdout.take().ok_or("Missing host stdout")?);
        // Never block the JS thread on either stream. Dropping the pipe disconnects
        // both queues and reaps the child, unblocking outstanding reads and writes.
        let writer_queue = Arc::clone(&queue);
        let writer_saw_first = Arc::clone(&saw_first_line);
        thread::Builder::new()
            .spawn(move || {
                for line in writes {
                    if stdin.write_all(line.as_bytes()).is_err() {
                        if used_hot_slot && !writer_saw_first.load(Ordering::Acquire) {
                            crate::launcher::mark_hot_slot_failed();
                        }
                        let _ = writer_queue.push(Err("Host write failed".into()));
                        break;
                    }
                }
            })
            .map_err(|_| "Cannot start host writer")?;
        let reader_queue = queue;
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
                    if !reader_queue.push(line) || done {
                        break;
                    }
                }
                reader_queue.mark_eof();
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
        self.queue.try_pop_one()
    }

    /// Asynchronously wait for up to 32 ready frames without polling. Throws on EOF or close.
    pub async fn next_batch(this: Instance<Self>) -> Result<Vec<String>, String> {
        if this.is_disposed() {
            return Err("Host pipe closed".into());
        }
        let queue = this.with(|pipe| Arc::clone(&pipe.queue));
        NextBatchFuture { queue }.await
    }

    /// Stop and reap the host. Safe to call more than once.
    pub fn close(&mut self) {
        if let Some(mut child) = self.child.take() {
            if self.used_hot_slot && !self.saw_first_line.load(Ordering::Acquire) {
                crate::launcher::mark_hot_slot_failed();
            }
            self.queue.close();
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
        } else {
            self.queue.close();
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
    use std::task::Wake;
    use std::time::{Duration, Instant};

    struct ThreadWaker(thread::Thread);

    impl Wake for ThreadWaker {
        fn wake(self: Arc<Self>) {
            self.0.unpark();
        }

        fn wake_by_ref(self: &Arc<Self>) {
            self.0.unpark();
        }
    }

    fn block_on<F: Future>(fut: F) -> F::Output {
        let waker = Waker::from(Arc::new(ThreadWaker(thread::current())));
        let mut cx = Context::from_waker(&waker);
        let mut fut = std::pin::pin!(fut);
        loop {
            match fut.as_mut().poll(&mut cx) {
                Poll::Ready(out) => return out,
                Poll::Pending => thread::park(),
            }
        }
    }

    #[test]
    fn bounded_input() {
        assert_eq!(read_line(&mut &b"ok\n"[..]).unwrap(), "ok\n");
        assert!(read_line(&mut &b"partial"[..]).is_err());
        assert!(read_line(&mut &b"\xff\n"[..]).is_err());
        assert!(read_line(&mut &vec![b'a'; MAX_LINE as usize][..]).is_err());
    }

    #[test]
    fn next_batch_caps_at_32_and_preserves_trailing_error() {
        let queue = Arc::new(SharedQueue::new());
        for i in 0..35 {
            assert!(queue.push(Ok(format!("line-{i}\n"))));
        }
        assert!(queue.push(Err("Pipe closed".into())));
        queue.mark_eof();

        let first = block_on(NextBatchFuture {
            queue: Arc::clone(&queue),
        })
        .expect("first batch");
        assert_eq!(first.len(), MAX_BATCH);
        assert_eq!(first[0], "line-0\n");
        assert_eq!(first[31], "line-31\n");

        let second = block_on(NextBatchFuture {
            queue: Arc::clone(&queue),
        })
        .expect("second batch before error");
        assert_eq!(second, vec!["line-32\n", "line-33\n", "line-34\n"]);

        let err = block_on(NextBatchFuture {
            queue: Arc::clone(&queue),
        })
        .expect_err("trailing error must not be lost");
        assert_eq!(err, "Pipe closed");

        let eof = block_on(NextBatchFuture { queue })
            .expect_err("subsequent call after eof must reject");
        assert_eq!(eof, "Host pipe disconnected");
    }

    #[test]
    fn next_batch_wakes_immediately_when_frame_arrives() {
        let queue = Arc::new(SharedQueue::new());
        let producer_queue = Arc::clone(&queue);
        let (tx_pushed, rx_pushed) = mpsc::channel();

        let producer = thread::spawn(move || {
            thread::sleep(Duration::from_millis(5));
            let pushed_at = Instant::now();
            assert!(producer_queue.push(Ok("event-1\n".into())));
            let _ = tx_pushed.send(pushed_at);
        });

        let batch = block_on(NextBatchFuture { queue }).expect("woken batch");
        let woke_at = Instant::now();
        let pushed_at = rx_pushed.recv().expect("push timestamp");
        producer.join().expect("producer thread");

        assert_eq!(batch, vec!["event-1\n"]);
        let wake_latency = woke_at.saturating_duration_since(pushed_at);
        assert!(
            wake_latency < Duration::from_millis(16),
            "event-driven wakeup took {wake_latency:?}, expected < 16ms"
        );
    }

    #[test]
    fn next_batch_wakes_with_error_on_close_and_eof_without_deadlock() {
        let queue = Arc::new(SharedQueue::new());
        let closer_queue = Arc::clone(&queue);
        let closer = thread::spawn(move || {
            thread::sleep(Duration::from_millis(5));
            closer_queue.close();
        });
        let close_err = block_on(NextBatchFuture { queue }).expect_err("close must reject");
        closer.join().expect("closer thread");
        assert_eq!(close_err, "Host pipe closed");

        let eof_queue = Arc::new(SharedQueue::new());
        let producer_eof = Arc::clone(&eof_queue);
        let finisher = thread::spawn(move || {
            thread::sleep(Duration::from_millis(5));
            producer_eof.mark_eof();
        });
        let eof_err = block_on(NextBatchFuture { queue: eof_queue }).expect_err("eof must reject");
        finisher.join().expect("finisher thread");
        assert_eq!(eof_err, "Host pipe disconnected");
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
        let mut pipe = HostPipe {
            child: Some(child),
            tx,
            queue: Arc::new(SharedQueue::new()),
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
        let mut healthy_pipe = HostPipe {
            child: Some(child2),
            tx: tx2,
            queue: Arc::new(SharedQueue::new()),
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
        let batch = block_on(NextBatchFuture {
            queue: Arc::clone(&pipe.queue),
        })
        .unwrap();
        let line = &batch[0];
        let welcome: serde_json::Value = serde_json::from_str(line).unwrap();
        assert_eq!(welcome["type"], "welcome");
        assert_eq!(welcome["protocolVersion"], 1);
        assert_eq!(welcome["hostPid"], pid);
        eprintln!("Verified welcome from host pid {pid}");
        pipe.close();
    }
}
