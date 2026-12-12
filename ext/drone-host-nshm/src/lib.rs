//! Native Rust `nshm` extension for Drone NSH:
//! - [`SystemOs`]: `0600` atomic secret file I/O, and macOS proxy resolution.
//! - [`PdfNative`]: macOS CoreGraphics/ImageIO native PDF page-to-PNG rasterizer (zero Chromium/Electron).

mod pdf_native;
mod system_os;

pub use pdf_native::PdfNative;
pub use system_os::SystemOs;

use nsh_core::prelude::*;

/// Exports `SystemOs`, and `PdfNative` to TSX via `import { ... } from "drone-host-nshm"`.
#[native_module("drone-host-nshm")]
fn native(registry: &mut Registry) {
    registry.module::<SystemOs>().module::<PdfNative>();
}
