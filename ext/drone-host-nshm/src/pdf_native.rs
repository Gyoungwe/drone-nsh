use nsh_core::prelude::*;
use serde::Serialize;
use std::path::{Component, Path};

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
}
