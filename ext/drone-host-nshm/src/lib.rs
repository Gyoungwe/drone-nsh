//! Native Rust `nshm` extension for Drone NSH:
//! - [`HostPipe`]: private stdio transport to the pinned Node host.
//! - [`SystemOs`]: `0600` atomic secret file I/O, and macOS proxy resolution.
//! - [`PdfNative`]: macOS CoreGraphics/ImageIO native PDF page-to-PNG rasterizer (zero Chromium/Electron).

mod host_pipe;
mod hot_slot;
mod launcher;
mod pdf_native;
mod system_os;

pub use host_pipe::HostPipe;
pub use pdf_native::PdfNative;
pub use system_os::SystemOs;

use nsh_core::prelude::*;

#[native_module("drone-host-nshm")]
fn native(registry: &mut Registry) {
    registry
        .class::<HostPipe>()
        .module::<SystemOs>()
        .module::<PdfNative>();
}
