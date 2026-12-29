use nsh_core::prelude::*;
use std::collections::VecDeque;
use std::future::Future;
use std::io::{BufRead, BufReader, Read, Write};
use std::pin::Pin;
use std::process::Child;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{self, Receiver, Sender, SyncSender, TryRecvError};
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
    next_waiter_id: u64,
    waiters: Vec<(u64, Waker)>,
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
                next_waiter_id: 0,
                waiters: Vec::new(),
            }),
            not_full: Condvar::new(),
        }
    }

    fn push(&self, item: Result<String, String>) -> bool {
        let waiters = {
            let mut q = self.state.lock().unwrap_or_else(|e| e.into_inner());
            while !q.closed && q.items.len() >= QUEUE_CAPACITY {
                q = self.not_full.wait(q).unwrap_or_else(|e| e.into_inner());
            }
            if q.closed {
                return false;
            }
            q.items.push_back(item);
            std::mem::take(&mut q.waiters)
        };
        for (_, waker) in waiters {
            waker.wake();
        }
        true
    }

    fn mark_eof(&self) {
        let waiters = {
            let mut q = self.state.lock().unwrap_or_else(|e| e.into_inner());
            q.eof = true;
            std::mem::take(&mut q.waiters)
        };
        for (_, waker) in waiters {
            waker.wake();
        }
    }

    fn close(&self) {
        let waiters = {
            let mut q = self.state.lock().unwrap_or_else(|e| e.into_inner());
            q.closed = true;
            q.items.clear();
            self.not_full.notify_all();
            std::mem::take(&mut q.waiters)
        };
        for (_, waker) in waiters {
            waker.wake();
        }
    }

    fn cancel_waiter(&self, waiter_id: u64) {
        let removed = {
            let mut q = self.state.lock().unwrap_or_else(|e| e.into_inner());
            q.waiters
                .iter()
                .position(|(id, _)| *id == waiter_id)
                .map(|idx| q.waiters.swap_remove(idx))
        };
        drop(removed);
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

    fn poll_batch(
        &self,
        waiter_id: &mut Option<u64>,
        cx: &mut Context<'_>,
    ) -> Poll<Result<Vec<String>, String>> {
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
                Poll::Ready(Err("Host pipe closed".into()))
            } else if !q.items.is_empty() {
                let mut batch = Vec::with_capacity(q.items.len().min(MAX_BATCH));
                let mut leading_err: Option<String> = None;
                while batch.len() < MAX_BATCH {
                    match q.items.pop_front() {
                        Some(Ok(line)) => batch.push(line),
                        Some(Err(err)) => {
                            if batch.is_empty() {
                                leading_err = Some(err);
                            } else {
                                q.items.push_front(Err(err));
                            }
                            break;
                        }
                        None => break,
                    }
                }
                *waiter_id = None;
                if let Some(err) = leading_err {
                    self.not_full.notify_one();
                    Poll::Ready(Err(err))
                } else {
                    self.not_full.notify_all();
                    Poll::Ready(Ok(batch))
                }
            } else if q.eof {
                *waiter_id = None;
                Poll::Ready(Err("Host pipe disconnected".into()))
            } else {
                let id = match *waiter_id {
                    Some(existing) => existing,
                    None => {
                        let next = q.next_waiter_id;
                        q.next_waiter_id = q.next_waiter_id.wrapping_add(1);
                        *waiter_id = Some(next);
                        next
                    }
                };
                q.waiters.push((id, cx.waker().clone()));
                Poll::Pending
            }
        };
        drop(dropped_waker);
        outcome
    }
}

struct NextBatchFuture {
    queue: Arc<SharedQueue>,
    waiter_id: Option<u64>,
}

impl NextBatchFuture {
    fn new(queue: Arc<SharedQueue>) -> Self {
        Self {
            queue,
            waiter_id: None,
        }
    }
}

impl Future for NextBatchFuture {
    type Output = Result<Vec<String>, String>;

    fn poll(self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<Self::Output> {
        let this = self.get_mut();
        this.queue.poll_batch(&mut this.waiter_id, cx)
    }
}

impl Drop for NextBatchFuture {
    fn drop(&mut self) {
        if let Some(id) = self.waiter_id.take() {
            self.queue.cancel_waiter(id);
        }
    }
}

struct WriteSignal {
    epoch: u64,
    closed: bool,
}

fn validate_write_line(child_alive: bool, line: &str) -> Result<(), String> {
    if !child_alive
        || line.len() > MAX_WRITE
        || !line.ends_with('\n')
        || line[..line.len() - 1].contains(['\r', '\n'])
    {
        return Err("Invalid pipe write".into());
    }
    Ok(())
}

fn notify_writer(signal: &(Mutex<WriteSignal>, Condvar)) {
    let mut sig = signal.0.lock().unwrap_or_else(|e| e.into_inner());
    sig.epoch = sig.epoch.wrapping_add(1);
    signal.1.notify_one();
}

fn pop_next_write(
    priority_rx: &Receiver<String>,
    normal_rx: &Receiver<String>,
    signal: &(Mutex<WriteSignal>, Condvar),
) -> Option<String> {
    loop {
        let seen_epoch = {
            let sig = signal.0.lock().unwrap_or_else(|e| e.into_inner());
            if sig.closed {
                return None;
            }
            sig.epoch
        };

        // 1. Always drain high-priority control frames first (non-blocking).
        match priority_rx.try_recv() {
            Ok(line) => return Some(line),
            Err(TryRecvError::Empty) | Err(TryRecvError::Disconnected) => {}
        }

        // 2. Otherwise pop one frame from the normal queue (non-blocking).
        let normal_disconnected = match normal_rx.try_recv() {
            Ok(line) => return Some(line),
            Err(TryRecvError::Empty) => false,
            Err(TryRecvError::Disconnected) => true,
        };

        // Re-check priority channel in case a frame arrived concurrently or disconnected.
        let priority_disconnected = match priority_rx.try_recv() {
            Ok(line) => return Some(line),
            Err(TryRecvError::Empty) => false,
            Err(TryRecvError::Disconnected) => true,
        };

        let mut sig = signal.0.lock().unwrap_or_else(|e| e.into_inner());
        if sig.closed {
            return None;
        }
        if sig.epoch != seen_epoch {
            continue;
        }
        if priority_disconnected && normal_disconnected {
            return None;
        }
        sig = signal.1.wait(sig).unwrap_or_else(|e| e.into_inner());
        drop(sig);
    }
}

fn run_writer_loop(
    priority_rx: Receiver<String>,
    normal_rx: Receiver<String>,
    signal: Arc<(Mutex<WriteSignal>, Condvar)>,
    mut out: impl Write,
) -> Result<(), ()> {
    while let Some(line) = pop_next_write(&priority_rx, &normal_rx, &signal) {
        if out.write_all(line.as_bytes()).is_err() || out.flush().is_err() {
            return Err(());
        }
    }
    Ok(())
}

/// A private, bounded stdio connection to one installed Drone host.
#[class]
pub struct HostPipe {
    child: Option<Child>,
    priority_tx: Option<Sender<String>>,
    normal_tx: Option<SyncSender<String>>,
    write_signal: Arc<(Mutex<WriteSignal>, Condvar)>,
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
        let (priority_tx, priority_rx) = mpsc::channel::<String>();
        let (normal_tx, normal_rx) = mpsc::sync_channel::<String>(QUEUE_CAPACITY);
        let write_signal = Arc::new((
            Mutex::new(WriteSignal {
                epoch: 0,
                closed: false,
            }),
            Condvar::new(),
        ));
        let queue = Arc::new(SharedQueue::new());
        let mut pipe = Self {
            child: Some(spawned.child),
            priority_tx: Some(priority_tx),
            normal_tx: Some(normal_tx),
            write_signal: Arc::clone(&write_signal),
            queue: Arc::clone(&queue),
            used_hot_slot,
            saw_first_line: Arc::clone(&saw_first_line),
        };
        let child = pipe.child.as_mut().ok_or("Missing host child")?;
        let stdin = child.stdin.take().ok_or("Missing host stdin")?;
        let mut reader = BufReader::new(child.stdout.take().ok_or("Missing host stdout")?);
        // Never block the JS thread on either stream. Dropping the pipe disconnects
        // both queues and reaps the child, unblocking outstanding reads and writes.
        let writer_queue = Arc::clone(&queue);
        let writer_saw_first = Arc::clone(&saw_first_line);
        let writer_signal = Arc::clone(&write_signal);
        thread::Builder::new()
            .spawn(move || {
                if run_writer_loop(priority_rx, normal_rx, writer_signal, stdin).is_err() {
                    if used_hot_slot && !writer_saw_first.load(Ordering::Acquire) {
                        crate::launcher::mark_hot_slot_failed();
                    }
                    let _ = writer_queue.push(Err("Host write failed".into()));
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
        let Some(tx) = self.normal_tx.as_ref() else {
            return Err("Invalid pipe write".into());
        };
        validate_write_line(self.child.is_some(), &line)?;
        tx.try_send(line)
            .map_err(|_| "Host input busy or closed".to_string())?;
        notify_writer(&self.write_signal);
        Ok(())
    }

    /// Queue one high-priority control frame (e.g. `sessions.abort`, `ops.approveAction`)
    /// that preempts the bounded normal queue and never drops when normal input is full.
    pub fn write_priority(&self, line: String) -> Result<(), String> {
        let Some(tx) = self.priority_tx.as_ref() else {
            return Err("Invalid pipe write".into());
        };
        validate_write_line(self.child.is_some(), &line)?;
        tx.send(line)
            .map_err(|_| "Host input busy or closed".to_string())?;
        notify_writer(&self.write_signal);
        Ok(())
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
        drop(this);
        NextBatchFuture::new(queue).await
    }

    /// Stop and reap the host. Safe to call more than once.
    pub fn close(&mut self) {
        let child = self.child.take();
        if child.is_some()
            && self.used_hot_slot
            && !self.saw_first_line.load(Ordering::Acquire)
        {
            crate::launcher::mark_hot_slot_failed();
        }
        self.queue.close();
        self.priority_tx.take();
        self.normal_tx.take();
        {
            let mut sig = self
                .write_signal
                .0
                .lock()
                .unwrap_or_else(|e| e.into_inner());
            sig.closed = true;
            self.write_signal.1.notify_all();
        }
        if let Some(mut child) = child {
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

        let first = block_on(NextBatchFuture::new(Arc::clone(&queue))).expect("first batch");
        assert_eq!(first.len(), MAX_BATCH);
        assert_eq!(first[0], "line-0\n");
        assert_eq!(first[31], "line-31\n");

        let second =
            block_on(NextBatchFuture::new(Arc::clone(&queue))).expect("second batch before error");
        assert_eq!(second, vec!["line-32\n", "line-33\n", "line-34\n"]);

        let err = block_on(NextBatchFuture::new(Arc::clone(&queue)))
            .expect_err("trailing error must not be lost");
        assert_eq!(err, "Pipe closed");

        let eof = block_on(NextBatchFuture::new(queue))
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

        let batch = block_on(NextBatchFuture::new(queue)).expect("woken batch");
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
        let close_err = block_on(NextBatchFuture::new(queue)).expect_err("close must reject");
        closer.join().expect("closer thread");
        assert_eq!(close_err, "Host pipe closed");

        let eof_queue = Arc::new(SharedQueue::new());
        let producer_eof = Arc::clone(&eof_queue);
        let finisher = thread::spawn(move || {
            thread::sleep(Duration::from_millis(5));
            producer_eof.mark_eof();
        });
        let eof_err = block_on(NextBatchFuture::new(eof_queue)).expect_err("eof must reject");
        finisher.join().expect("finisher thread");
        assert_eq!(eof_err, "Host pipe disconnected");
    }

    #[test]
    fn concurrent_waiters_all_wake_and_dropped_future_cleans_up() {
        use std::sync::atomic::AtomicUsize;

        struct CountingWaker(AtomicUsize);
        impl Wake for CountingWaker {
            fn wake(self: Arc<Self>) {
                self.0.fetch_add(1, Ordering::SeqCst);
            }
            fn wake_by_ref(self: &Arc<Self>) {
                self.0.fetch_add(1, Ordering::SeqCst);
            }
        }

        let queue = Arc::new(SharedQueue::new());
        let w1_counter = Arc::new(CountingWaker(AtomicUsize::new(0)));
        let w2_counter = Arc::new(CountingWaker(AtomicUsize::new(0)));
        let w3_counter = Arc::new(CountingWaker(AtomicUsize::new(0)));
        let w1 = Waker::from(Arc::clone(&w1_counter));
        let w2 = Waker::from(Arc::clone(&w2_counter));
        let w3 = Waker::from(Arc::clone(&w3_counter));
        let mut cx1 = Context::from_waker(&w1);
        let mut cx2 = Context::from_waker(&w2);
        let mut cx3 = Context::from_waker(&w3);

        let mut fut1 = Box::pin(NextBatchFuture::new(Arc::clone(&queue)));
        let mut fut2 = Box::pin(NextBatchFuture::new(Arc::clone(&queue)));
        let mut fut3 = Box::pin(NextBatchFuture::new(Arc::clone(&queue)));

        assert!(matches!(fut1.as_mut().poll(&mut cx1), Poll::Pending));
        assert!(matches!(fut2.as_mut().poll(&mut cx2), Poll::Pending));
        assert!(matches!(fut3.as_mut().poll(&mut cx3), Poll::Pending));
        assert_eq!(queue.state.lock().unwrap().waiters.len(), 3);

        // Dropping fut2 must unregister its waiter without disturbing fut1 or fut3.
        drop(fut2);
        assert_eq!(queue.state.lock().unwrap().waiters.len(), 2);

        // Pushing a frame must wake BOTH remaining waiters (no lost wakeup even if one is dropped).
        assert!(queue.push(Ok("frame-a\n".into())));
        assert_eq!(w1_counter.0.load(Ordering::SeqCst), 1);
        assert_eq!(w2_counter.0.load(Ordering::SeqCst), 0);
        assert_eq!(w3_counter.0.load(Ordering::SeqCst), 1);

        // Even if fut1 is dropped before polling, fut3 still consumes the frame.
        drop(fut1);
        assert_eq!(
            fut3.as_mut().poll(&mut cx3),
            Poll::Ready(Ok(vec!["frame-a\n".to_string()]))
        );

        // Two concurrent waiters both wake on close() without hanging.
        let mut c1 = Box::pin(NextBatchFuture::new(Arc::clone(&queue)));
        let mut c2 = Box::pin(NextBatchFuture::new(Arc::clone(&queue)));
        assert!(matches!(c1.as_mut().poll(&mut cx1), Poll::Pending));
        assert!(matches!(c2.as_mut().poll(&mut cx3), Poll::Pending));
        queue.close();
        assert_eq!(
            c1.as_mut().poll(&mut cx1),
            Poll::Ready(Err("Host pipe closed".into()))
        );
        assert_eq!(
            c2.as_mut().poll(&mut cx3),
            Poll::Ready(Err("Host pipe closed".into()))
        );
    }

    #[test]
    fn backpressure_full_queue_unblocks_on_drain_and_close_and_waker_is_reentrant_safe() {
        struct ReentrantWaker {
            queue: Arc<SharedQueue>,
            ran: AtomicBool,
        }
        impl Wake for ReentrantWaker {
            fn wake(self: Arc<Self>) {
                // Re-acquiring the queue lock inside wake() must never deadlock.
                let _ = self.queue.try_pop_one();
                self.ran.store(true, Ordering::SeqCst);
            }
            fn wake_by_ref(self: &Arc<Self>) {
                let _ = self.queue.try_pop_one();
                self.ran.store(true, Ordering::SeqCst);
            }
        }

        // 1. Re-entrant waker safety on push / eof / close.
        let re_queue = Arc::new(SharedQueue::new());
        let rw = Arc::new(ReentrantWaker {
            queue: Arc::clone(&re_queue),
            ran: AtomicBool::new(false),
        });
        let waker = Waker::from(Arc::clone(&rw));
        let mut cx = Context::from_waker(&waker);
        let mut fut = Box::pin(NextBatchFuture::new(Arc::clone(&re_queue)));
        assert!(matches!(fut.as_mut().poll(&mut cx), Poll::Pending));
        assert!(re_queue.push(Ok("reentrant\n".into())));
        assert!(rw.ran.load(Ordering::SeqCst));
        drop(fut);

        // 2. Bounded backpressure at QUEUE_CAPACITY (128): 129th push blocks until batch drain.
        let bp_queue = Arc::new(SharedQueue::new());
        for i in 0..QUEUE_CAPACITY {
            assert!(bp_queue.push(Ok(format!("fill-{i}\n"))));
        }
        let blocked_flag = Arc::new(AtomicBool::new(false));
        let producer_done = Arc::new(AtomicBool::new(false));
        let pq = Arc::clone(&bp_queue);
        let bf = Arc::clone(&blocked_flag);
        let pd = Arc::clone(&producer_done);
        let producer = thread::spawn(move || {
            bf.store(true, Ordering::Release);
            let pushed = pq.push(Ok("overflow-128\n".into()));
            pd.store(true, Ordering::Release);
            pushed
        });
        while !blocked_flag.load(Ordering::Acquire) {
            thread::yield_now();
        }
        thread::sleep(Duration::from_millis(10));
        assert!(
            !producer_done.load(Ordering::Acquire),
            "129th push must block under backpressure while queue is at capacity"
        );
        let drained = block_on(NextBatchFuture::new(Arc::clone(&bp_queue))).expect("drain batch");
        assert_eq!(drained.len(), MAX_BATCH);
        assert!(producer.join().expect("producer join"));

        // 3. Refill to capacity, block producer, then close() must unblock producer cleanly
        // and immediately release buffered frames.
        for i in 0..(MAX_BATCH - 1) {
            assert!(bp_queue.push(Ok(format!("refill-{i}\n"))));
        }
        let pq2 = Arc::clone(&bp_queue);
        let producer2 = thread::spawn(move || pq2.push(Ok("blocked-by-close\n".into())));
        thread::sleep(Duration::from_millis(10));
        bp_queue.close();
        assert!(
            !producer2.join().expect("producer2 join"),
            "close() must unblock backpressured producer and return false"
        );
        assert!(
            bp_queue.state.lock().unwrap().items.is_empty(),
            "close() must clear buffered frames immediately"
        );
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
        let (ptx, pwrites) = mpsc::channel::<String>();
        let (tx, writes) = mpsc::sync_channel::<String>(1);
        let mut pipe = HostPipe {
            child: Some(child),
            priority_tx: Some(ptx),
            normal_tx: Some(tx),
            write_signal: Arc::new((
                Mutex::new(WriteSignal {
                    epoch: 0,
                    closed: false,
                }),
                Condvar::new(),
            )),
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
        assert!(
            writes.try_recv().is_err(),
            "close() must drop writer channel immediately without waiting for Drop"
        );
        assert!(
            pwrites.try_recv().is_err(),
            "close() must drop priority writer channel immediately without waiting for Drop"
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
        let (ptx2, _pwrites2) = mpsc::channel::<String>();
        let (tx2, _writes2) = mpsc::sync_channel::<String>(1);
        let mut healthy_pipe = HostPipe {
            child: Some(child2),
            priority_tx: Some(ptx2),
            normal_tx: Some(tx2),
            write_signal: Arc::new((
                Mutex::new(WriteSignal {
                    epoch: 0,
                    closed: false,
                }),
                Condvar::new(),
            )),
            queue: Arc::new(SharedQueue::new()),
            used_hot_slot: true,
            saw_first_line: Arc::new(AtomicBool::new(true)),
        };
        healthy_pipe.close();
        assert!(!crate::launcher::is_hot_slot_bypassed());
    }

    #[test]
    fn priority_control_frames_preempt_full_normal_queue_without_drop() {
        let (priority_tx, priority_rx) = mpsc::channel::<String>();
        let (normal_tx, normal_rx) = mpsc::sync_channel::<String>(QUEUE_CAPACITY);
        let signal = Arc::new((
            Mutex::new(WriteSignal {
                epoch: 0,
                closed: false,
            }),
            Condvar::new(),
        ));

        // Saturate the bounded normal queue (128 frames).
        for i in 0..QUEUE_CAPACITY {
            normal_tx
                .try_send(format!("normal-{i}\n"))
                .expect("normal queue accepts up to QUEUE_CAPACITY");
            notify_writer(&signal);
        }
        assert!(
            normal_tx.try_send("overflow\n".into()).is_err(),
            "normal queue must be full at QUEUE_CAPACITY"
        );

        // Enqueue high-priority control frames while normal queue is saturated.
        priority_tx
            .send("priority-abort\n".into())
            .expect("priority abort must never drop");
        notify_writer(&signal);
        priority_tx
            .send("priority-approve\n".into())
            .expect("priority approve must never drop");
        notify_writer(&signal);

        drop(priority_tx);
        drop(normal_tx);

        let mut out = Vec::<u8>::new();
        assert!(run_writer_loop(priority_rx, normal_rx, signal, &mut out).is_ok());

        let written = String::from_utf8(out).expect("utf8 output");
        let lines: Vec<&str> = written.lines().collect();
        assert_eq!(lines.len(), QUEUE_CAPACITY + 2);
        assert_eq!(lines[0], "priority-abort");
        assert_eq!(lines[1], "priority-approve");
        assert_eq!(lines[2], "normal-0");
        assert_eq!(lines[QUEUE_CAPACITY + 1], "normal-127");
    }

    #[test]
    fn priority_frame_wakes_idle_writer_immediately_and_close_exits_cleanly() {
        struct ChannelWriter(mpsc::Sender<String>);
        impl Write for ChannelWriter {
            fn write(&mut self, buf: &[u8]) -> std::io::Result<usize> {
                let s = String::from_utf8_lossy(buf).into_owned();
                let _ = self.0.send(s);
                Ok(buf.len())
            }
            fn flush(&mut self) -> std::io::Result<()> {
                Ok(())
            }
        }

        let (priority_tx, priority_rx) = mpsc::channel::<String>();
        let (_normal_tx, normal_rx) = mpsc::sync_channel::<String>(QUEUE_CAPACITY);
        let signal = Arc::new((
            Mutex::new(WriteSignal {
                epoch: 0,
                closed: false,
            }),
            Condvar::new(),
        ));
        let (out_tx, out_rx) = mpsc::channel::<String>();
        let writer_signal = Arc::clone(&signal);

        let writer = thread::spawn(move || {
            run_writer_loop(priority_rx, normal_rx, writer_signal, ChannelWriter(out_tx))
        });

        // Give writer thread time to park on Condvar::wait.
        thread::sleep(Duration::from_millis(5));
        let sent_at = Instant::now();
        priority_tx.send("sessions.abort\n".into()).unwrap();
        notify_writer(&signal);

        let received = out_rx
            .recv_timeout(Duration::from_millis(100))
            .expect("priority frame must wake idle writer immediately");
        let wake_latency = sent_at.elapsed();
        assert_eq!(received, "sessions.abort\n");
        assert!(
            wake_latency < Duration::from_millis(25),
            "priority wakeup took {wake_latency:?}"
        );

        // Close must wake and terminate writer even while normal_tx is still alive.
        {
            let mut sig = signal.0.lock().unwrap();
            sig.closed = true;
            signal.1.notify_all();
        }
        assert!(writer.join().expect("writer join").is_ok());
    }

    #[test]
    #[ignore = "requires installed Drone and Node"]
    fn installed_host_handshake() {
        let mut pipe = HostPipe::spawn().unwrap();
        let pid = pipe.child.as_ref().unwrap().id();
        pipe.write("{\"type\":\"hello\",\"protocolVersion\":1,\"lastSeq\":0,\"clientInfo\":{\"name\":\"drone-nsh\"}}\n".into()).unwrap();
        let batch = block_on(NextBatchFuture::new(Arc::clone(&pipe.queue))).unwrap();
        let line = &batch[0];
        let welcome: serde_json::Value = serde_json::from_str(line).unwrap();
        assert_eq!(welcome["type"], "welcome");
        assert_eq!(welcome["protocolVersion"], 1);
        assert_eq!(welcome["hostPid"], pid);
        eprintln!("Verified welcome from host pid {pid}");
        pipe.close();
    }
}
