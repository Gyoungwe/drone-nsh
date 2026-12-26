use nsh_core::prelude::*;
use serde::Serialize;
use std::collections::VecDeque;
use std::future::Future;
use std::path::{Component, Path};
use std::pin::Pin;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Condvar, LazyLock, Mutex};
use std::task::{Context, Poll, Waker};
use std::thread;
use std::time::Duration;

const MAX_CONCURRENT_RENDERS: usize = 3;
const MAX_QUEUED_RENDERS: usize = 32;
const WORKER_IDLE_TIMEOUT: Duration = Duration::from_secs(30);

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct PdfRenderResponse {
    ok: bool,
    page_count: u32,
    bytes: usize,
    width: u32,
    height: u32,
    path: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    error: Option<String>,
}

fn err_response(page_count: u32, msg: impl Into<String>) -> String {
    let resp = PdfRenderResponse {
        ok: false,
        page_count,
        bytes: 0,
        width: 0,
        height: 0,
        path: String::new(),
        error: Some(msg.into()),
    };
    serde_json::to_string(&resp).unwrap_or_else(|_| r#"{"ok":false,"pageCount":0,"width":0,"height":0,"path":"","error":"serialization error"}"#.to_owned())
}

fn validate_path(raw: &str, label: &str) -> Result<(), String> {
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

#[cfg(target_os = "macos")]
mod macos_cg {
    use super::PdfRenderResponse;
    use crate::system_os::{atomic_private_write, trusted_target};
    use std::ffi::c_void;
    use std::fs;
    use std::io::Read;
    use std::os::unix::fs::{MetadataExt, OpenOptionsExt};

    const MAX_INPUT: u64 = 64 * 1024 * 1024;
    const MAX_PAGES: usize = 10_000;
    const MAX_PIXELS: usize = 16 * 1024 * 1024; // 64 MiB RGBA

    fn read_pdf(path: &str) -> std::io::Result<Vec<u8>> {
        let file = fs::OpenOptions::new()
            .read(true)
            .custom_flags(libc::O_NONBLOCK | libc::O_NOFOLLOW)
            .open(path)?;
        let meta = file.metadata()?;
        if !meta.is_file() || meta.len() > MAX_INPUT {
            return Err(std::io::Error::other("Expected regular PDF up to 64 MiB"));
        }
        let mut bytes = Vec::with_capacity(meta.len() as usize);
        file.take(MAX_INPUT + 1).read_to_end(&mut bytes)?;
        if bytes.len() as u64 > MAX_INPUT {
            return Err(std::io::Error::other("PDF exceeds 64 MiB"));
        }
        Ok(bytes)
    }
    use std::path::Path;
    use std::ptr;

    type CFTypeRef = *const c_void;
    type CFAllocatorRef = *const c_void;
    type CFDataRef = *const c_void;
    type CFMutableDataRef = *mut c_void;
    type CFStringRef = *const c_void;
    type CFDictionaryRef = *const c_void;
    type CFIndex = isize;
    type CGFloat = f64;
    type CGDataProviderRef = *const c_void;
    type CGPDFDocumentRef = *const c_void;
    type CGPDFPageRef = *const c_void;
    type CGColorSpaceRef = *const c_void;
    type CGContextRef = *mut c_void;
    type CGImageRef = *const c_void;
    type CGImageDestinationRef = *mut c_void;

    #[repr(C)]
    #[derive(Clone, Copy, Debug)]
    struct CGPoint {
        x: CGFloat,
        y: CGFloat,
    }

    #[repr(C)]
    #[derive(Clone, Copy, Debug)]
    struct CGSize {
        width: CGFloat,
        height: CGFloat,
    }

    #[repr(C)]
    #[derive(Clone, Copy, Debug)]
    struct CGRect {
        origin: CGPoint,
        size: CGSize,
    }

    const K_CG_PDF_MEDIA_BOX: i32 = 0;
    const K_CG_IMAGE_ALPHA_PREMULTIPLIED_LAST: u32 = 1;
    const K_CF_STRING_ENCODING_UTF8: u32 = 0x0800_0100;

    #[link(name = "CoreFoundation", kind = "framework")]
    unsafe extern "C" {
        fn CFRelease(cf: CFTypeRef);
        fn CFDataCreate(allocator: CFAllocatorRef, bytes: *const u8, length: CFIndex) -> CFDataRef;
        fn CFDataCreateMutable(allocator: CFAllocatorRef, capacity: CFIndex) -> CFMutableDataRef;
        fn CFDataGetLength(the_data: CFDataRef) -> CFIndex;
        fn CFDataGetBytePtr(the_data: CFDataRef) -> *const u8;
        fn CFStringCreateWithBytes(
            alloc: CFAllocatorRef,
            bytes: *const u8,
            num_bytes: CFIndex,
            encoding: u32,
            is_external_representation: bool,
        ) -> CFStringRef;
    }

    #[link(name = "CoreGraphics", kind = "framework")]
    unsafe extern "C" {
        fn CGDataProviderCreateWithCFData(data: CFDataRef) -> CGDataProviderRef;
        fn CGPDFDocumentCreateWithProvider(provider: CGDataProviderRef) -> CGPDFDocumentRef;
        fn CGPDFDocumentGetNumberOfPages(document: CGPDFDocumentRef) -> usize;
        fn CGPDFDocumentGetPage(document: CGPDFDocumentRef, page_number: usize) -> CGPDFPageRef;
        fn CGPDFPageGetBoxRect(page: CGPDFPageRef, box_type: i32) -> CGRect;
        fn CGColorSpaceCreateDeviceRGB() -> CGColorSpaceRef;
        fn CGBitmapContextCreate(
            data: *mut c_void,
            width: usize,
            height: usize,
            bits_per_component: usize,
            bytes_per_row: usize,
            space: CGColorSpaceRef,
            bitmap_info: u32,
        ) -> CGContextRef;
        fn CGContextSetRGBFillColor(
            c: CGContextRef,
            red: CGFloat,
            green: CGFloat,
            blue: CGFloat,
            alpha: CGFloat,
        );
        fn CGContextFillRect(c: CGContextRef, rect: CGRect);
        fn CGContextScaleCTM(c: CGContextRef, sx: CGFloat, sy: CGFloat);
        fn CGContextTranslateCTM(c: CGContextRef, tx: CGFloat, ty: CGFloat);
        fn CGContextDrawPDFPage(c: CGContextRef, page: CGPDFPageRef);
        fn CGBitmapContextCreateImage(context: CGContextRef) -> CGImageRef;
    }

    #[link(name = "ImageIO", kind = "framework")]
    unsafe extern "C" {
        fn CGImageDestinationCreateWithData(
            data: CFMutableDataRef,
            uti: CFStringRef,
            count: usize,
            options: CFDictionaryRef,
        ) -> CGImageDestinationRef;
        fn CGImageDestinationAddImage(
            idst: CGImageDestinationRef,
            image: CGImageRef,
            properties: CFDictionaryRef,
        );
        fn CGImageDestinationFinalize(idst: CGImageDestinationRef) -> bool;
    }

    /// RAII guard for CoreFoundation/CoreGraphics objects.
    struct CfGuard(CFTypeRef);

    impl CfGuard {
        fn new(ptr: CFTypeRef) -> Option<Self> {
            if ptr.is_null() { None } else { Some(Self(ptr)) }
        }
        fn as_ptr(&self) -> CFTypeRef {
            self.0
        }
    }

    impl Drop for CfGuard {
        fn drop(&mut self) {
            if !self.0.is_null() {
                unsafe { CFRelease(self.0) };
            }
        }
    }

    pub fn render_pdf_page(
        pdf_path: &str,
        page_index: u32,
        max_width_px: u32,
        out_png_path: &str,
        dpi: Option<f64>,
    ) -> Result<PdfRenderResponse, (u32, String)> {
        if page_index == 0 {
            return Err((0, "pageIndex must be >= 1 (1-based PDF page index)".into()));
        }

        let pdf_bytes =
            read_pdf(pdf_path).map_err(|e| (0, format!("failed to read PDF '{pdf_path}': {e}")))?;
        if pdf_bytes.is_empty() {
            return Err((0, "PDF file is empty".into()));
        }

        // SAFETY: all Create results are checked and released in reverse order.
        // The borrowed page lives within doc's lifetime. CFDataCreate copies its input.
        unsafe {
            let cf_data = CfGuard::new(CFDataCreate(
                ptr::null(),
                pdf_bytes.as_ptr(),
                pdf_bytes.len() as CFIndex,
            ))
            .ok_or_else(|| (0, "CFDataCreate failed".to_owned()))?;

            drop(pdf_bytes);
            let provider = CfGuard::new(CGDataProviderCreateWithCFData(cf_data.as_ptr()))
                .ok_or_else(|| (0, "CGDataProviderCreateWithCFData failed".to_owned()))?;

            let doc = CfGuard::new(CGPDFDocumentCreateWithProvider(provider.as_ptr()))
                .ok_or_else(|| (0, "invalid or unreadable PDF document".to_owned()))?;

            let count = CGPDFDocumentGetNumberOfPages(doc.as_ptr());
            if count > MAX_PAGES {
                return Err((0, "PDF exceeds 10000 pages".into()));
            }
            let page_count = count as u32;
            if page_count == 0 {
                return Err((0, "PDF document has 0 pages".into()));
            }
            if page_index > page_count {
                return Err((
                    page_count,
                    format!("pageIndex {page_index} out of range (pageCount={page_count})"),
                ));
            }

            let page = CGPDFDocumentGetPage(doc.as_ptr(), page_index as usize);
            if page.is_null() {
                return Err((page_count, format!("failed to load PDF page {page_index}")));
            }

            let media_box = CGPDFPageGetBoxRect(page, K_CG_PDF_MEDIA_BOX);
            let page_w = media_box.size.width.abs();
            let page_h = media_box.size.height.abs();
            if !page_w.is_finite() || !page_h.is_finite() || page_w <= 0.0 || page_h <= 0.0 {
                return Err((page_count, "PDF page has empty media box".into()));
            }

            let target_max_w = (max_width_px.clamp(1, 8192)) as f64;
            let scale = match dpi {
                Some(dpi) => (dpi / 72.0).min(target_max_w / page_w.max(page_h)),
                None => target_max_w / page_w,
            };
            let out_w = (page_w * scale).round().max(1.0) as usize;
            let out_h = (page_h * scale).round().max(1.0) as usize;

            if !scale.is_finite()
                || !(media_box.origin.x * scale).is_finite()
                || !(media_box.origin.y * scale).is_finite()
                || out_h > 32768
                || out_w.saturating_mul(out_h) > MAX_PIXELS
            {
                return Err((page_count, "PDF page exceeds raster size limit".to_owned()));
            }

            let color_space = CfGuard::new(CGColorSpaceCreateDeviceRGB())
                .ok_or_else(|| (page_count, "CGColorSpaceCreateDeviceRGB failed".to_owned()))?;

            let ctx_ptr = CGBitmapContextCreate(
                ptr::null_mut(),
                out_w,
                out_h,
                8,
                out_w * 4,
                color_space.as_ptr(),
                K_CG_IMAGE_ALPHA_PREMULTIPLIED_LAST,
            );
            let ctx = CfGuard::new(ctx_ptr as CFTypeRef)
                .ok_or_else(|| (page_count, "CGBitmapContextCreate failed".to_owned()))?;

            // Fill opaque white background for crisp paper rendering
            CGContextSetRGBFillColor(ctx_ptr, 1.0, 1.0, 1.0, 1.0);
            CGContextFillRect(
                ctx_ptr,
                CGRect {
                    origin: CGPoint { x: 0.0, y: 0.0 },
                    size: CGSize {
                        width: out_w as f64,
                        height: out_h as f64,
                    },
                },
            );

            CGContextScaleCTM(ctx_ptr, scale, scale);
            CGContextTranslateCTM(ctx_ptr, -media_box.origin.x, -media_box.origin.y);
            CGContextDrawPDFPage(ctx_ptr, page);

            let cg_image = CfGuard::new(CGBitmapContextCreateImage(ctx_ptr))
                .ok_or_else(|| (page_count, "CGBitmapContextCreateImage failed".to_owned()))?;

            let out_data_ptr = CFDataCreateMutable(ptr::null(), 0);
            let out_data = CfGuard::new(out_data_ptr as CFTypeRef)
                .ok_or_else(|| (page_count, "CFDataCreateMutable failed".to_owned()))?;

            let png_uti_bytes = b"public.png";
            let png_uti = CfGuard::new(CFStringCreateWithBytes(
                ptr::null(),
                png_uti_bytes.as_ptr(),
                png_uti_bytes.len() as CFIndex,
                K_CF_STRING_ENCODING_UTF8,
                false,
            ))
            .ok_or_else(|| (page_count, "CFStringCreateWithBytes failed".to_owned()))?;

            let dest_ptr =
                CGImageDestinationCreateWithData(out_data_ptr, png_uti.as_ptr(), 1, ptr::null());
            let _dest = CfGuard::new(dest_ptr as CFTypeRef).ok_or_else(|| {
                (
                    page_count,
                    "CGImageDestinationCreateWithData failed".to_owned(),
                )
            })?;

            CGImageDestinationAddImage(dest_ptr, cg_image.as_ptr(), ptr::null());
            if !CGImageDestinationFinalize(dest_ptr) {
                return Err((page_count, "CGImageDestinationFinalize failed".into()));
            }

            drop(_dest);
            let png_len = CFDataGetLength(out_data.as_ptr());
            if png_len <= 0 || png_len > 80 * 1024 * 1024 {
                return Err((page_count, "Invalid PNG length".into()));
            }
            let png_len = png_len as usize;
            let png_ptr = CFDataGetBytePtr(out_data.as_ptr());
            if png_ptr.is_null() {
                return Err((page_count, "encoded PNG buffer was empty".into()));
            }
            let png_slice = std::slice::from_raw_parts(png_ptr, png_len);

            let target = trusted_target(Path::new(out_png_path), true, false)
                .map_err(|e| (page_count, e))?;
            if let Ok(out) = fs::metadata(&target) {
                let input = fs::metadata(pdf_path).map_err(|e| (page_count, e.to_string()))?;
                if input.dev() == out.dev() && input.ino() == out.ino() {
                    return Err((page_count, "Output would overwrite input PDF".into()));
                }
            }
            atomic_private_write(&target, png_slice).map_err(|e| (page_count, e))?;
            drop(ctx);
            Ok(PdfRenderResponse {
                ok: true,
                page_count,
                bytes: png_len,
                width: out_w as u32,
                height: out_h as u32,
                path: out_png_path.to_owned(),
                error: None,
            })
        }
    }
}

#[cfg(windows)]
#[path = "pdf_native_windows.rs"]
mod win_pdf;

struct RenderSlotState {
    result: Option<Result<String, String>>,
    waker: Option<Waker>,
}

struct RenderSlot {
    state: Mutex<RenderSlotState>,
    cancelled: AtomicBool,
}

impl RenderSlot {
    fn new() -> Self {
        Self {
            state: Mutex::new(RenderSlotState {
                result: None,
                waker: None,
            }),
            cancelled: AtomicBool::new(false),
        }
    }

    fn is_cancelled(&self) -> bool {
        self.cancelled.load(Ordering::Acquire)
    }

    fn cancel(&self) {
        self.cancelled.store(true, Ordering::Release);
        let waker = {
            let mut guard = self.state.lock().unwrap_or_else(|e| e.into_inner());
            guard.waker.take()
        };
        drop(waker);
    }

    fn complete(&self, result: Result<String, String>) {
        let waker = {
            let mut guard = self.state.lock().unwrap_or_else(|e| e.into_inner());
            guard.result = Some(result);
            guard.waker.take()
        };
        if let Some(w) = waker {
            w.wake();
        }
    }

    fn poll(&self, cx: &mut Context<'_>) -> Poll<Result<String, String>> {
        let old_waker: Option<Waker>;
        let outcome = {
            let mut guard = self.state.lock().unwrap_or_else(|e| e.into_inner());
            if let Some(res) = guard.result.take() {
                old_waker = guard.waker.take();
                Poll::Ready(res)
            } else {
                old_waker = guard.waker.replace(cx.waker().clone());
                Poll::Pending
            }
        };
        drop(old_waker);
        outcome
    }
}

struct PdfRenderFuture {
    slot: Arc<RenderSlot>,
    done: bool,
}

impl Future for PdfRenderFuture {
    type Output = Result<String, String>;

    fn poll(mut self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<Self::Output> {
        match self.slot.poll(cx) {
            Poll::Ready(res) => {
                self.done = true;
                Poll::Ready(res)
            }
            Poll::Pending => Poll::Pending,
        }
    }
}

impl Drop for PdfRenderFuture {
    fn drop(&mut self) {
        if !self.done {
            self.slot.cancel();
        }
    }
}

type RenderTask = Box<dyn FnOnce() -> Result<String, String> + Send + 'static>;

struct RenderJob {
    slot: Arc<RenderSlot>,
    task: RenderTask,
}

struct PoolState {
    queue: VecDeque<RenderJob>,
    active_workers: usize,
    idle_workers: usize,
}

struct PdfRenderPool {
    max_workers: usize,
    max_queued: usize,
    idle_timeout: Duration,
    state: Mutex<PoolState>,
    available: Condvar,
}

impl PdfRenderPool {
    fn new(max_workers: usize, max_queued: usize, idle_timeout: Duration) -> Arc<Self> {
        Arc::new(Self {
            max_workers: max_workers.max(1),
            max_queued: max_queued.max(1),
            idle_timeout,
            state: Mutex::new(PoolState {
                queue: VecDeque::new(),
                active_workers: 0,
                idle_workers: 0,
            }),
            available: Condvar::new(),
        })
    }

    fn submit(self: &Arc<Self>, task: RenderTask) -> PdfRenderFuture {
        let slot = Arc::new(RenderSlot::new());
        let (rejected, need_spawn) = {
            let mut state = self.state.lock().unwrap_or_else(|e| e.into_inner());
            if state.queue.len() >= self.max_queued {
                state.queue.retain(|job| !job.slot.is_cancelled());
            }
            if state.queue.len() >= self.max_queued {
                (true, false)
            } else {
                state.queue.push_back(RenderJob {
                    slot: Arc::clone(&slot),
                    task,
                });
                let spawn =
                    state.queue.len() > state.idle_workers && state.active_workers < self.max_workers;
                if spawn {
                    state.active_workers += 1;
                }
                (false, spawn)
            }
        };

        if rejected {
            slot.complete(Err("PDF rendering busy".into()));
            return PdfRenderFuture { slot, done: false };
        }

        if need_spawn {
            let pool = Arc::clone(self);
            if thread::Builder::new()
                .name("drone-pdf-worker".into())
                .spawn(move || pool.worker_loop())
                .is_err()
            {
                let failed_slots: Vec<Arc<RenderSlot>> = {
                    let mut state = self.state.lock().unwrap_or_else(|e| e.into_inner());
                    state.active_workers = state.active_workers.saturating_sub(1);
                    if state.active_workers == 0 {
                        state
                            .queue
                            .drain(..)
                            .filter(|job| !job.slot.is_cancelled())
                            .map(|job| job.slot)
                            .collect()
                    } else {
                        Vec::new()
                    }
                };
                for failed in failed_slots {
                    failed.complete(Err("PDF rendering failed".into()));
                }
                return PdfRenderFuture { slot, done: false };
            }
        }

        self.available.notify_one();
        PdfRenderFuture { slot, done: false }
    }

    fn worker_loop(&self) {
        loop {
            let job = {
                let mut state = self.state.lock().unwrap_or_else(|e| e.into_inner());
                loop {
                    if let Some(job) = state.queue.pop_front() {
                        break Some(job);
                    }
                    state.idle_workers += 1;
                    let (next_state, timeout) = self
                        .available
                        .wait_timeout(state, self.idle_timeout)
                        .unwrap_or_else(|e| e.into_inner());
                    state = next_state;
                    state.idle_workers = state.idle_workers.saturating_sub(1);
                    if let Some(job) = state.queue.pop_front() {
                        break Some(job);
                    }
                    if timeout.timed_out() {
                        state.active_workers = state.active_workers.saturating_sub(1);
                        break None;
                    }
                }
            };

            let Some(job) = job else {
                return;
            };

            if job.slot.is_cancelled() {
                continue;
            }
            let result = match std::panic::catch_unwind(std::panic::AssertUnwindSafe(job.task)) {
                Ok(res) => res,
                Err(_) => Err("PDF rendering failed".into()),
            };
            job.slot.complete(result);
        }
    }
}

static PDF_RENDER_POOL: LazyLock<Arc<PdfRenderPool>> = LazyLock::new(|| {
    PdfRenderPool::new(
        MAX_CONCURRENT_RENDERS,
        MAX_QUEUED_RENDERS,
        WORKER_IDLE_TIMEOUT,
    )
});

fn render_staged_page_sync(
    pdf: String,
    page: u32,
    max_edge: u32,
    dpi: f64,
    output_dir: String,
) -> Result<String, String> {
    #[cfg(windows)]
    {
        validate_path(&pdf, "pdf")?;
        validate_path(&output_dir, "outputDir")?;
        let response = win_pdf::render_staged(&pdf, page, max_edge, dpi, &output_dir)
            .map_err(|_| "PDF rendering failed")?;
        serde_json::to_string(&response).map_err(|e| e.to_string())
    }
    #[cfg(not(any(target_os = "macos", windows)))]
    {
        let _ = (pdf, page, max_edge, dpi, output_dir);
        Err("Native PDF rendering requires macOS or Windows".into())
    }
    #[cfg(target_os = "macos")]
    {
        use std::os::unix::fs::MetadataExt;
        validate_path(&pdf, "pdf")?;
        validate_path(&output_dir, "outputDir")?;
        let invalid = "Invalid PDF staging request";
        let dir = Path::new(&output_dir);
        let temp = std::env::temp_dir().canonicalize().map_err(|_| invalid)?;
        let meta = dir.symlink_metadata().map_err(|_| invalid)?;
        if !Path::new(&pdf).is_absolute()
            || !dir.is_absolute()
            || !meta.is_dir()
            || meta.mode() & 0o077 != 0
            || meta.uid() != unsafe { libc::geteuid() }
            || dir.canonicalize().map_err(|_| invalid)?.parent() != Some(&temp)
            || !dir
                .file_name()
                .and_then(|v| v.to_str())
                .is_some_and(|v| v.starts_with("drone-pdf-"))
            || !(512..=2048).contains(&max_edge)
            || !(72.0..=220.0).contains(&dpi)
        {
            return Err(invalid.into());
        }
        let target = dir.join(format!("page-{page}.png"));
        if target.try_exists().map_err(|_| invalid)? {
            return Err(invalid.into());
        }
        let response = macos_cg::render_pdf_page(
            &pdf,
            page,
            max_edge,
            target.to_str().ok_or(invalid)?,
            Some(dpi),
        )
        .map_err(|_| "PDF rendering failed")?;
        serde_json::to_string(&response).map_err(|e| e.to_string())
    }
}

/// Native PDF page-to-PNG rasterizer.
#[module]
pub struct PdfNative;

#[module]
impl PdfNative {
    /// The host owns a fresh private staging directory and removes it in finally.
    pub fn render_staged_page(
        pdf: String,
        page: u32,
        max_edge: u32,
        dpi: f64,
        output_dir: String,
    ) -> Result<String, String> {
        render_staged_page_sync(pdf, page, max_edge, dpi, output_dir)
    }

    /// Non-blocking background-thread variant of `render_staged_page`.
    /// Runs PDF reading, native rasterization, PNG encoding, and atomic staging off the JS thread
    /// using a bounded worker pool (`<= 3` concurrent renders).
    pub async fn render_staged_page_async(
        pdf: String,
        page: u32,
        max_edge: u32,
        dpi: f64,
        output_dir: String,
    ) -> Result<String, String> {
        PDF_RENDER_POOL
            .submit(Box::new(move || {
                render_staged_page_sync(pdf, page, max_edge, dpi, output_dir)
            }))
            .await
    }

    /// Rasterizes a 1-based PDF page (`pageIndex >= 1`) onto a white background PNG scaled to `maxWidthPx`.
    /// Returns structured JSON `{ ok, pageCount, width, height, path, error? }`. Never panics.
    pub fn render_page_to_png(
        pdf_path: String,
        page_index: u32,
        max_width_px: u32,
        out_png_path: String,
    ) -> String {
        if let Err(msg) = validate_path(&pdf_path, "pdfPath") {
            return err_response(0, msg);
        }
        if let Err(msg) = validate_path(&out_png_path, "outPngPath") {
            return err_response(0, msg);
        }
        if !Path::new(&pdf_path).is_file() {
            return err_response(0, format!("PDF file not found: '{pdf_path}'"));
        }

        #[cfg(target_os = "macos")]
        {
            match macos_cg::render_pdf_page(
                &pdf_path,
                page_index,
                max_width_px,
                &out_png_path,
                None,
            ) {
                Ok(resp) => serde_json::to_string(&resp)
                    .unwrap_or_else(|e| err_response(resp.page_count, format!("JSON error: {e}"))),
                Err((page_count, msg)) => err_response(page_count, msg),
            }
        }

        #[cfg(not(target_os = "macos"))]
        {
            let _ = (page_index, max_width_px);
            err_response(0, "PdfNative.renderPageToPng is only supported on macOS")
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Generates a minimal valid single-page PDF (200x100 pt) with accurate xref offsets.
    pub(super) fn build_minimal_pdf() -> Vec<u8> {
        let mut pdf = Vec::new();
        pdf.extend_from_slice(b"%PDF-1.4\n");

        let obj1_off = pdf.len();
        pdf.extend_from_slice(b"1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");

        let obj2_off = pdf.len();
        pdf.extend_from_slice(b"2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n");

        let obj3_off = pdf.len();
        pdf.extend_from_slice(
            b"3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 100] /Contents 4 0 R >>\nendobj\n",
        );

        let stream_data = b"0 0 1 rg 20 20 160 60 re f\n";
        let obj4_off = pdf.len();
        pdf.extend_from_slice(
            format!("4 0 obj\n<< /Length {} >>\nstream\n", stream_data.len()).as_bytes(),
        );
        pdf.extend_from_slice(stream_data);
        pdf.extend_from_slice(b"endstream\nendobj\n");

        let xref_off = pdf.len();
        pdf.extend_from_slice(b"xref\n0 5\n0000000000 65535 f \n");
        for off in [obj1_off, obj2_off, obj3_off, obj4_off] {
            pdf.extend_from_slice(format!("{off:010} 00000 n \n").as_bytes());
        }
        pdf.extend_from_slice(
            format!("trailer\n<< /Size 5 /Root 1 0 R >>\nstartxref\n{xref_off}\n%%EOF\n")
                .as_bytes(),
        );
        pdf
    }

    #[test]
    fn pdf_native_rejects_traversal_and_missing_file() {
        let res1 =
            PdfNative::render_page_to_png("../secret.pdf".into(), 1, 400, "/tmp/out.png".into());
        let v1: serde_json::Value = serde_json::from_str(&res1).unwrap();
        assert_eq!(v1["ok"], false);
        assert!(v1["error"].as_str().unwrap().contains(".."));

        let res2 = PdfNative::render_page_to_png(
            "/tmp/does-not-exist-99999.pdf".into(),
            1,
            400,
            "/tmp/out.png".into(),
        );
        let v2: serde_json::Value = serde_json::from_str(&res2).unwrap();
        assert_eq!(v2["ok"], false);
        assert!(v2["error"].as_str().unwrap().contains("not found"));
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn pdf_native_renders_minimal_pdf_to_valid_png() {
        let dir = std::env::temp_dir().join(format!("drone-nshm-pdf-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let pdf_path = dir.join("sample.pdf");
        let png_path = dir.join("page1.png");

        std::fs::write(&pdf_path, build_minimal_pdf()).unwrap();

        let res_str = PdfNative::render_page_to_png(
            pdf_path.to_string_lossy().to_string(),
            1,
            400,
            png_path.to_string_lossy().to_string(),
        );
        let res: serde_json::Value = serde_json::from_str(&res_str).expect("valid JSON response");
        assert_eq!(res["ok"], true, "render failed: {res_str}");
        assert_eq!(res["pageCount"], 1);
        assert_eq!(res["width"], 400);
        assert_eq!(res["height"], 200);

        let png_bytes = std::fs::read(&png_path).expect("read rendered PNG");
        assert!(png_bytes.len() > 32);
        // Verify standard 8-byte PNG magic header
        assert_eq!(&png_bytes[..8], b"\x89PNG\r\n\x1a\n");

        use std::os::unix::fs::DirBuilderExt;
        let stage = dir.with_file_name(format!("drone-pdf-{}", std::process::id()));
        std::fs::DirBuilder::new()
            .mode(0o700)
            .create(&stage)
            .unwrap();
        let render = |out: &Path| {
            PdfNative::render_staged_page(
                pdf_path.display().to_string(),
                1,
                512,
                216.0,
                out.display().to_string(),
            )
        };
        assert!(render(&dir).is_err());
        let staged: serde_json::Value = serde_json::from_str(&render(&stage).unwrap()).unwrap();
        assert_eq!(staged["width"], 512);
        assert!(staged.get("data").is_none());
        assert_eq!(
            std::fs::metadata(staged["path"].as_str().unwrap())
                .unwrap()
                .len(),
            staged["bytes"]
        );
        assert!(render(&stage).is_err());
        std::fs::remove_dir_all(stage).unwrap();

        // Out-of-range page returns structured error without panic
        let oob_str = PdfNative::render_page_to_png(
            pdf_path.to_string_lossy().to_string(),
            5,
            400,
            png_path.to_string_lossy().to_string(),
        );
        let oob: serde_json::Value = serde_json::from_str(&oob_str).unwrap();
        assert_eq!(oob["ok"], false);
        assert_eq!(oob["pageCount"], 1);

        let oversized_raster = PdfNative::render_page_to_png(
            pdf_path.to_string_lossy().into(),
            1,
            8192,
            png_path.to_string_lossy().into(),
        );
        assert!(oversized_raster.contains("raster size limit"));
        let link = dir.join("alias.png");
        std::os::unix::fs::symlink(&pdf_path, &link).unwrap();
        let original = std::fs::read(&pdf_path).unwrap();
        let _ = PdfNative::render_page_to_png(
            pdf_path.to_string_lossy().into(),
            1,
            400,
            link.to_string_lossy().into(),
        );
        assert_eq!(std::fs::read(&pdf_path).unwrap(), original);
        std::fs::remove_file(link).unwrap();
        std::fs::File::create(&pdf_path)
            .unwrap()
            .set_len(64 * 1024 * 1024 + 1)
            .unwrap();
        let oversized = PdfNative::render_page_to_png(
            pdf_path.to_string_lossy().into(),
            1,
            400,
            png_path.to_string_lossy().into(),
        );
        assert!(oversized.contains("64 MiB"));
        let _ = std::fs::remove_file(&png_path);
        let _ = std::fs::remove_file(&pdf_path);
        let _ = std::fs::remove_dir(&dir);
    }

    struct ThreadWaker(thread::Thread);

    impl std::task::Wake for ThreadWaker {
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
    fn async_pool_does_not_block_caller_and_enforces_concurrency_limit() {
        use std::sync::atomic::AtomicUsize;

        let pool = PdfRenderPool::new(2, MAX_QUEUED_RENDERS, Duration::from_millis(200));
        let caller_tid = thread::current().id();
        let active = Arc::new(AtomicUsize::new(0));
        let peak = Arc::new(AtomicUsize::new(0));
        let (release_tx, release_rx) = (
            Arc::new((Mutex::new(false), Condvar::new())),
            Arc::new(AtomicUsize::new(0)),
        );

        let mut futures = Vec::new();
        for idx in 0..6 {
            let active = Arc::clone(&active);
            let peak = Arc::clone(&peak);
            let gate = Arc::clone(&release_tx);
            let started = Arc::clone(&release_rx);
            futures.push(pool.submit(Box::new(move || {
                assert_ne!(thread::current().id(), caller_tid);
                let cur = active.fetch_add(1, Ordering::AcqRel) + 1;
                peak.fetch_max(cur, Ordering::AcqRel);
                started.fetch_add(1, Ordering::AcqRel);
                let (lock, cvar) = &*gate;
                let mut open = lock.lock().unwrap();
                while !*open {
                    open = cvar.wait(open).unwrap();
                }
                drop(open);
                thread::sleep(Duration::from_millis(10));
                active.fetch_sub(1, Ordering::AcqRel);
                Ok(format!("job-{idx}"))
            })));
        }

        // First poll must return Pending immediately without blocking the caller thread.
        let waker = Waker::from(Arc::new(ThreadWaker(thread::current())));
        let mut cx = Context::from_waker(&waker);
        let mut pinned: Vec<_> = futures.into_iter().map(Box::pin).collect();
        let t0 = std::time::Instant::now();
        for fut in &mut pinned {
            assert!(matches!(fut.as_mut().poll(&mut cx), Poll::Pending));
        }
        assert!(
            t0.elapsed() < Duration::from_millis(200),
            "polling pending futures must not block caller"
        );

        // Wait briefly for workers to pick up jobs, verify at most 2 are active.
        let wait_start = std::time::Instant::now();
        while release_rx.load(Ordering::Acquire) < 2 && wait_start.elapsed() < Duration::from_secs(2)
        {
            thread::sleep(Duration::from_millis(5));
        }
        assert_eq!(active.load(Ordering::Acquire), 2);
        assert_eq!(peak.load(Ordering::Acquire), 2);

        // Release all jobs and collect results.
        {
            let (lock, cvar) = &*release_tx;
            let mut open = lock.lock().unwrap();
            *open = true;
            cvar.notify_all();
        }

        let results: Vec<String> = pinned
            .into_iter()
            .map(|fut| block_on(fut).expect("job succeeds"))
            .collect();
        assert_eq!(
            results,
            vec!["job-0", "job-1", "job-2", "job-3", "job-4", "job-5"]
        );
        assert!(peak.load(Ordering::Acquire) <= 2);
    }

    #[test]
    fn async_pool_rejects_when_queue_is_full_and_reclaims_cancelled_slots() {
        let pool = PdfRenderPool::new(1, 2, Duration::from_millis(200));
        let started = Arc::new((Mutex::new(false), Condvar::new()));
        let gate = Arc::new((Mutex::new(false), Condvar::new()));

        let started_w = Arc::clone(&started);
        let gate_w = Arc::clone(&gate);
        let first = pool.submit(Box::new(move || {
            {
                let (lock, cvar) = &*started_w;
                *lock.lock().unwrap() = true;
                cvar.notify_all();
            }
            let (lock, cvar) = &*gate_w;
            let mut open = lock.lock().unwrap();
            while !*open {
                open = cvar.wait(open).unwrap();
            }
            Ok("first".into())
        }));

        // Wait until Worker 1 has popped `first` and is actively running it.
        {
            let (lock, cvar) = &*started;
            let mut is_started = lock.lock().unwrap();
            while !*is_started {
                is_started = cvar.wait(is_started).unwrap();
            }
        }

        // Fill the 2 bounded queue slots.
        let queued1 = pool.submit(Box::new(|| Ok("q1".into())));
        let queued2 = pool.submit(Box::new(|| Ok("q2".into())));

        // 3rd queued job must be rejected immediately with backpressure error.
        let overflow = block_on(pool.submit(Box::new(|| Ok("overflow".into()))));
        assert_eq!(overflow.unwrap_err(), "PDF rendering busy");

        // Dropping a queued future cancels it; submit must reclaim its slot.
        drop(queued2);
        let replacement = pool.submit(Box::new(|| Ok("replacement".into())));

        // Release Worker 1 and verify remaining jobs succeed.
        {
            let (lock, cvar) = &*gate;
            *lock.lock().unwrap() = true;
            cvar.notify_all();
        }
        assert_eq!(block_on(first).unwrap(), "first");
        assert_eq!(block_on(queued1).unwrap(), "q1");
        assert_eq!(block_on(replacement).unwrap(), "replacement");
    }

    #[test]
    fn async_pool_scales_up_on_burst_while_idle_worker_is_waking() {
        let pool = PdfRenderPool::new(2, 8, Duration::from_secs(5));

        // Warm up 1 worker and wait until it is idle (active_workers == 1, idle_workers == 1).
        assert_eq!(block_on(pool.submit(Box::new(|| Ok("warmup".into())))).unwrap(), "warmup");
        let wait_start = std::time::Instant::now();
        loop {
            let (active, idle) = {
                let s = pool.state.lock().unwrap();
                (s.active_workers, s.idle_workers)
            };
            if active == 1 && idle == 1 {
                break;
            }
            assert!(
                wait_start.elapsed() < Duration::from_secs(2),
                "worker did not become idle"
            );
            thread::sleep(Duration::from_millis(2));
        }

        // Submit two jobs back-to-back that synchronize on a 2-party barrier.
        // Without the burst spawn fix (`queue.len() > idle_workers`), only 1 worker would run
        // and the first job would wait forever at the barrier.
        let arrived = Arc::new((Mutex::new(0usize), Condvar::new()));
        let make_barrier_job = |label: &'static str| {
            let arrived = Arc::clone(&arrived);
            Box::new(move || {
                let (lock, cvar) = &*arrived;
                let mut count = lock.lock().unwrap();
                *count += 1;
                if *count >= 2 {
                    cvar.notify_all();
                } else {
                    let deadline = std::time::Instant::now() + Duration::from_secs(2);
                    while *count < 2 {
                        let rem = deadline.saturating_duration_since(std::time::Instant::now());
                        if rem.is_zero() {
                            return Err("burst did not spawn second worker".into());
                        }
                        let (next, _) = cvar.wait_timeout(count, rem).unwrap();
                        count = next;
                    }
                }
                Ok(label.into())
            }) as RenderTask
        };

        let f1 = pool.submit(make_barrier_job("burst-1"));
        let f2 = pool.submit(make_barrier_job("burst-2"));
        assert_eq!(block_on(f1).unwrap(), "burst-1");
        assert_eq!(block_on(f2).unwrap(), "burst-2");
    }

    #[test]
    fn async_render_rejects_traversal_and_missing_file() {
        let err1 = block_on(PdfNative::render_staged_page_async(
            "../secret.pdf".into(),
            1,
            512,
            144.0,
            "/tmp/drone-pdf-invalid".into(),
        ))
        .expect_err("traversal must fail");
        assert!(err1.contains(".."));

        let err2 = block_on(PdfNative::render_staged_page_async(
            "/tmp/does-not-exist-async-99999.pdf".into(),
            1,
            512,
            144.0,
            "/tmp/does-not-exist-stage-99999".into(),
        ))
        .expect_err("missing file/stage must fail");
        assert!(!err2.is_empty());
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn async_render_staged_page_renders_valid_png_and_rejects_invalid_page() {
        use std::os::unix::fs::DirBuilderExt;

        let suffix = format!(
            "{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        );
        let stage = std::env::temp_dir().join(format!("drone-pdf-async-{suffix}"));
        std::fs::DirBuilder::new()
            .mode(0o700)
            .create(&stage)
            .unwrap();
        let pdf_path = stage.join("sample.pdf");
        std::fs::write(&pdf_path, build_minimal_pdf()).unwrap();

        let rendered_str = block_on(PdfNative::render_staged_page_async(
            pdf_path.display().to_string(),
            1,
            512,
            216.0,
            stage.display().to_string(),
        ))
        .expect("async staged render should succeed");
        let staged: serde_json::Value =
            serde_json::from_str(&rendered_str).expect("valid JSON response");
        assert_eq!(staged["ok"], true);
        assert_eq!(staged["pageCount"], 1);
        assert_eq!(staged["width"], 512);
        assert_eq!(staged["height"], 256);
        let out_path = staged["path"].as_str().unwrap();
        let png_bytes = std::fs::read(out_path).expect("read rendered PNG");
        assert_eq!(&png_bytes[..8], b"\x89PNG\r\n\x1a\n");
        assert_eq!(png_bytes.len() as u64, staged["bytes"].as_u64().unwrap());

        // Out-of-range page must reject cleanly.
        let oob = block_on(PdfNative::render_staged_page_async(
            pdf_path.display().to_string(),
            9,
            512,
            144.0,
            stage.display().to_string(),
        ));
        assert!(oob.is_err());

        // Missing file inside valid stage must reject cleanly.
        let missing = block_on(PdfNative::render_staged_page_async(
            stage.join("missing.pdf").display().to_string(),
            1,
            512,
            144.0,
            stage.display().to_string(),
        ));
        assert!(missing.is_err());

        std::fs::remove_dir_all(&stage).unwrap();
    }
}
