//! Startup Safe Mode detection (Item #711 / #712 W1B):
//! Detects whether the user held Shift during launch (macOS CoreGraphics / Windows User32),
//! passed `--safe-mode`, or set `DRONE_SAFE_MODE=1`, and latches the startup decision once so
//! both the native Rust launcher and the NSH frontend receive a consistent safe-mode state.

use std::sync::OnceLock;

static STARTUP_SAFE_MODE: OnceLock<(bool, &'static str)> = OnceLock::new();

/// Cross-platform check for whether a Shift key is currently held down (zero extra Cargo crates).
pub(crate) fn is_shift_key_held() -> bool {
    #[cfg(target_os = "macos")]
    {
        #[link(name = "CoreGraphics", kind = "framework")]
        unsafe extern "C" {
            fn CGEventSourceFlagsState(state_id: i32) -> u64;
        }
        // kCGEventSourceStateCombinedSessionState = 0, kCGEventFlagMaskShift = 0x0002_0000
        const COMBINED_SESSION_STATE: i32 = 0;
        const SHIFT_FLAG_MASK: u64 = 0x0002_0000;
        let flags = unsafe { CGEventSourceFlagsState(COMBINED_SESSION_STATE) };
        (flags & SHIFT_FLAG_MASK) != 0
    }
    #[cfg(windows)]
    {
        #[link(name = "user32")]
        unsafe extern "system" {
            fn GetAsyncKeyState(vkey: i32) -> i16;
        }
        // VK_SHIFT = 0x10; high bit 0x8000 indicates key is currently depressed.
        const VK_SHIFT: i32 = 0x10;
        let state = unsafe { GetAsyncKeyState(VK_SHIFT) };
        ((state as u16) & 0x8000) != 0
    }
    #[cfg(not(any(target_os = "macos", windows)))]
    {
        false
    }
}

/// Pure resolver for startup Safe Mode precedence: `--safe-mode` > `DRONE_SAFE_MODE` > Shift key.
pub(crate) fn resolve_safe_mode_from<S: AsRef<str>>(
    args: &[S],
    env_val: Option<&str>,
    shift_held: bool,
) -> (bool, &'static str) {
    if args
        .iter()
        .skip(1)
        .take_while(|arg| arg.as_ref() != "--")
        .any(|arg| arg.as_ref() == "--safe-mode")
    {
        return (true, "cli_flag");
    }
    if let Some(raw) = env_val {
        let trimmed = raw.trim();
        if trimmed == "1"
            || trimmed.eq_ignore_ascii_case("true")
            || trimmed.eq_ignore_ascii_case("yes")
        {
            return (true, "env_var");
        }
    }
    if shift_held {
        return (true, "shift_key");
    }
    (false, "none")
}

/// Latched startup Safe Mode status shared by `launcher.rs` and `SystemOs::safe_mode_status`.
pub(crate) fn startup_safe_mode_status() -> (bool, &'static str) {
    *STARTUP_SAFE_MODE.get_or_init(|| {
        let args: Vec<String> = std::env::args().collect();
        let env_val = std::env::var("DRONE_SAFE_MODE").ok();
        resolve_safe_mode_from(&args, env_val.as_deref(), is_shift_key_held())
    })
}

pub(crate) fn is_startup_safe_mode() -> bool {
    startup_safe_mode_status().0
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn safe_mode_precedence_handles_cli_env_shift_and_normal() {
        assert_eq!(
            resolve_safe_mode_from(&["drone", "--safe-mode"], None, false),
            (true, "cli_flag")
        );
        assert_eq!(
            resolve_safe_mode_from(&["drone"], Some("1"), false),
            (true, "env_var")
        );
        assert_eq!(
            resolve_safe_mode_from(&["drone"], Some("true"), false),
            (true, "env_var")
        );
        assert_eq!(
            resolve_safe_mode_from(&["drone"], Some("0"), true),
            (true, "shift_key")
        );
        assert_eq!(
            resolve_safe_mode_from(&["drone"], None, false),
            (false, "none")
        );
        // CLI flag wins over env and Shift, and cannot be downgraded by DRONE_SAFE_MODE=0/false
        assert_eq!(
            resolve_safe_mode_from(&["drone", "--safe-mode"], Some("1"), true),
            (true, "cli_flag")
        );
        assert_eq!(
            resolve_safe_mode_from(&["drone", "--safe-mode"], Some("0"), false),
            (true, "cli_flag")
        );
        assert_eq!(
            resolve_safe_mode_from(&["drone"], Some("false"), true),
            (true, "shift_key")
        );
        assert_eq!(
            resolve_safe_mode_from(&["drone"], Some(""), true),
            (true, "shift_key")
        );
        // argv[0] and positional args after `--` do not trigger `--safe-mode`
        assert_eq!(
            resolve_safe_mode_from(&["--safe-mode"], None, false),
            (false, "none")
        );
        assert_eq!(
            resolve_safe_mode_from(&["drone", "--", "--safe-mode"], None, false),
            (false, "none")
        );
    }
}
