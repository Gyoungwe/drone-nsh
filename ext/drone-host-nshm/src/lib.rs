//! Native Rust `nshm` extension for Drone NSH:
//! - [`HostPipe`]: private stdio transport to the pinned Node host.
//! - [`TerminalPty`]: cross-platform native PTY session with zero-poll async reads.
//! - [`SystemOs`]: `0600` atomic secret file I/O, and macOS proxy resolution.
//! - [`PdfNative`]: macOS CoreGraphics/ImageIO native PDF page-to-PNG rasterizer (zero Chromium/Electron).

mod host_pipe;
mod hot_slot;
mod launcher;
mod pdf_native;
mod pty_terminal;
mod safe_mode;
mod system_os;

pub use host_pipe::HostPipe;
pub use pdf_native::PdfNative;
pub use pty_terminal::TerminalPty;
pub use system_os::SystemOs;

use nsh_core::prelude::*;

#[native_module("drone-host-nshm")]
fn native(registry: &mut Registry) {
    // Latch startup Shift / --safe-mode / DRONE_SAFE_MODE as early as possible on launch.
    let _ = safe_mode::startup_safe_mode_status();
    registry
        .class::<HostPipe>()
        .class::<TerminalPty>()
        .module::<SystemOs>()
        .module::<PdfNative>();
}
