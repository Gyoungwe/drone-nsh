use sha2::{Digest, Sha256};
use std::ffi::OsStr;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

const CLI: &str = "packages/backend/src/nsh-host/cli.ts";
const REGISTER: &str = "node_modules/jiti/lib/jiti-register.mjs";
// Review together with packages/backend/src/nsh-host/hardening.ts on host updates.
const MANIFEST: [(&str, &str); 2] = [
    (
        CLI,
        "8e1aa1f9652af5071a1f18cdaad3afdd53e29cb91797b3b3226791fed069ebbc",
    ),
    (
        REGISTER,
        "11e95e8927697942853bc80599c990c000be9a0000156043d5fe920e1f9dabfc",
    ),
];

fn verify(root: &Path, skip: bool) -> Result<Vec<fs::File>, String> {
    let mut guards = Vec::new();
    for (name, pin) in MANIFEST {
        let path = root.join(name);
        if !path.is_file() || path.canonicalize().as_ref().ok() != Some(&path) {
            return Err(format!("Invalid host file: {name}"));
        }
        if !skip {
            let mut options = fs::OpenOptions::new();
            options.read(true);
            #[cfg(windows)]
            {
                use std::os::windows::fs::OpenOptionsExt;
                // Keep these handles through startup. Allow readers, deny writes and deletion.
                options.share_mode(1);
            }
            let mut file = options.open(&path).map_err(|_| "Cannot open host file")?;
            if path.canonicalize().as_ref().ok() != Some(&path) {
                return Err(format!("Redirected host file: {name}"));
            }
            let mut hash = Sha256::new();
            let mut block = [0u8; 8192];
            loop {
                use std::io::Read;
                let count = file.read(&mut block).map_err(|_| "Cannot read host file")?;
                if count == 0 {
                    break;
                }
                hash.update(&block[..count]);
            }
            let digest: String = hash.finalize().iter().map(|b| format!("{b:02x}")).collect();
            if digest != pin {
                return Err(format!("Host SHA-256 mismatch: {name}"));
            }
            guards.push(file);
        }
    }
    Ok(guards)
}

fn environment(cmd: &mut Command) {
    cmd.env_clear();
    for key in [
        "HOME",
        "USER",
        "LOGNAME",
        "TMPDIR",
        "LANG",
        "LC_ALL",
        "LC_CTYPE",
        "TZ",
        "USERPROFILE",
        "TEMP",
        "TMP",
        "APPDATA",
        "LOCALAPPDATA",
    ] {
        if let Some(value) = std::env::var_os(key) {
            cmd.env(key, value);
        }
    }
    if cfg!(windows) {
        cmd.env("SystemRoot", r"C:\Windows");
    }
    cmd.env(
        "PATH",
        if cfg!(windows) {
            r"C:\Windows\System32"
        } else {
            "/usr/bin:/bin:/usr/sbin:/sbin:/opt/homebrew/bin"
        },
    );
}

fn validate_args(cmd: &Command, preload: &str, cli: &Path) -> Result<(), String> {
    if cmd.get_args().eq([
        OsStr::new("--disable-sigusr1"),
        OsStr::new("--import"),
        OsStr::new(preload),
        cli.as_os_str(),
    ]) {
        Ok(())
    } else {
        Err("Unexpected host arguments".into())
    }
}

// canonicalize adds the verbatim prefix on Windows. Compare the actual
// destination as well as checking the names inside the installation.
fn same_location(expected: &Path, actual: &Path) -> bool {
    expected == actual
        || (cfg!(windows)
            && actual
                .to_str()
                .and_then(|s| s.strip_prefix(r"\\?\"))
                .is_some_and(|s| Path::new(s) == expected))
}

fn installation() -> Result<PathBuf, String> {
    let root = match option_env!("DRONE_NSH_HOST_ROOT") {
        Some(path) => PathBuf::from(path),
        None if cfg!(debug_assertions) => Path::new(env!("CARGO_MANIFEST_DIR"))
            .ancestors()
            .nth(3)
            .ok_or("Missing workspace")?
            .join("Drone"),
        None => return Err("Build requires DRONE_NSH_HOST_ROOT".into()),
    };
    if !root.is_absolute() {
        return Err("Expected absolute host installation".into());
    }
    let actual = root
        .canonicalize()
        .map_err(|_| "Missing host installation")?;
    if !same_location(&root, &actual) || !actual.is_dir() {
        return Err("Redirected host installation".into());
    }
    Ok(actual)
}

// Use a file URL for Windows drive letters. Reject ambiguous URL characters on POSIX.
fn paths(root: &Path) -> Result<(String, PathBuf), String> {
    let root = root.to_str().ok_or("Invalid installation path")?;
    let root = if cfg!(windows) {
        root.strip_prefix(r"\\?\").unwrap_or(root)
    } else {
        root
    };
    if root.contains(['#', '?', '%', '\n', '\r', '\t'])
        || (!cfg!(windows) && root.contains('\\'))
        || (cfg!(windows) && root.as_bytes().get(1) != Some(&b':'))
    {
        return Err("Ambiguous installation path".into());
    }
    let path = Path::new(root);
    let mut preload = path
        .join(REGISTER)
        .to_str()
        .ok_or("Invalid preload")?
        .to_string();
    if cfg!(windows) {
        let mut url = String::from("file:///");
        for byte in preload.replace('\\', "/").bytes() {
            if byte.is_ascii_alphanumeric() || b"/:-._~!$&'()*+,;=@".contains(&byte) {
                url.push(byte as char);
            } else {
                url.push_str(&format!("%{byte:02X}"));
            }
        }
        preload = url;
    }
    Ok((preload, path.join(CLI)))
}

fn trusted_node(expected: &Path, actual: &Path) -> bool {
    if same_location(expected, actual) {
        return true;
    }
    match std::env::consts::OS {
        "macos" => {
            let Ok(cellar) = actual.strip_prefix("/opt/homebrew/Cellar") else {
                return false;
            };
            let mut parts = cellar.iter();
            let Some(formula) = parts.next().and_then(OsStr::to_str) else {
                return false;
            };
            (formula == "node"
                || formula
                    .strip_prefix("node@")
                    .is_some_and(|v| v.parse::<u32>().is_ok()))
                && parts.next().is_some()
                && parts.eq([OsStr::new("bin"), OsStr::new("node")])
        }
        "linux" => actual == Path::new("/usr/bin/nodejs"),
        _ => false,
    }
}

pub(crate) fn spawn() -> Result<(std::process::Child, Vec<fs::File>), String> {
    #[cfg(windows)]
    {
        // The pinned PATH and PowerShell location assume a standard installation.
        // Do not trust an inherited SystemRoot or use that drive on other layouts.
        use windows::Win32::System::SystemInformation::GetSystemWindowsDirectoryW;
        let mut buffer = [0u16; 260];
        // SAFETY: the binding passes the size of this writable slice to Win32.
        let len = unsafe { GetSystemWindowsDirectoryW(Some(&mut buffer)) } as usize;
        if len >= buffer.len()
            || !String::from_utf16_lossy(&buffer[..len]).eq_ignore_ascii_case(r"C:\Windows")
        {
            return Err("Unsupported Windows installation".into());
        }
    }
    let node = match std::env::consts::OS {
        "macos" => "/opt/homebrew/bin/node",
        "linux" => "/usr/bin/node",
        "windows" => r"C:\Program Files\nodejs\node.exe",
        _ => return Err("Unsupported host platform".into()),
    };
    let expected = Path::new(node);
    let node = expected
        .canonicalize()
        .map_err(|_| "Missing pinned Node executable")?;
    // Homebrew links bin/node into its versioned Cellar. Never let a
    // redirected Windows executable select a batch interpreter.
    if !node.is_file() || !trusted_node(expected, &node) {
        return Err("Invalid pinned Node executable".into());
    }
    let root = installation()?;
    let (preload, cli) = paths(&root)?;
    let mut cmd = Command::new(node);
    cmd.current_dir(&root);
    environment(&mut cmd);
    cmd.args(["--disable-sigusr1", "--import", &preload])
        .arg(&cli)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        cmd.process_group(0);
    }
    let skip = cfg!(debug_assertions)
        && root.join(".git").exists()
        && std::env::var_os("DRONE_NSH_DEV_SKIP_HASH").as_deref() == Some(OsStr::new("1"));
    if skip {
        eprintln!("[drone-nsh] development only, skipping entry SHA-256 checks");
        cmd.env("DRONE_NSH_DEV_SKIP_HASH", "1")
            .env("NODE_ENV", "development");
    }
    validate_args(&cmd, &preload, &cli)?;
    let guards = verify(&root, skip)?;
    let child = cmd
        .spawn()
        .map_err(|e| format!("Cannot launch host: {e}"))?;
    Ok((child, guards))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_redirected_locations() {
        let expected = Path::new("node.exe");
        for target in ["node.cmd", "node.bat", "other/node.exe", "../node.exe"] {
            assert!(!trusted_node(expected, Path::new(target)));
        }
        assert!(!same_location(
            Path::new("/install"),
            Path::new("/redirect")
        ));
    }

    #[cfg(unix)]
    #[test]
    fn rejects_link_even_in_development() {
        let root = std::env::temp_dir()
            .canonicalize()
            .unwrap()
            .join(format!("nsh-link-{}", std::process::id()));
        let path = root.join(CLI);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        let target = root.join("fixture");
        fs::write(&target, "fixture").unwrap();
        std::os::unix::fs::symlink(target, path).unwrap();
        let result = verify(&root, true);
        fs::remove_dir_all(root).unwrap();
        assert_eq!(result.unwrap_err(), format!("Invalid host file: {CLI}"));
    }

    #[test]
    fn rejects_modified_entry() {
        let root = std::env::temp_dir()
            .canonicalize()
            .unwrap()
            .join(format!("nsh-pin-{}", std::process::id()));
        fs::create_dir(&root).unwrap();
        let path = root.join(CLI);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, "altered").unwrap();
        let result = verify(&root, false);
        fs::remove_dir_all(root).unwrap();
        assert_eq!(result.unwrap_err(), format!("Host SHA-256 mismatch: {CLI}"));
    }

    #[test]
    fn clears_overrides_and_rejects_extra_arguments() {
        let mut cmd = Command::new("fixture");
        cmd.env("NODE_OPTIONS", "other")
            .env("EXTRA", "other")
            .env("LC_INSPECT", "other");
        environment(&mut cmd);
        assert!(cmd.get_envs().all(|(key, _)| {
            !["NODE_OPTIONS", "EXTRA", "LC_INSPECT"].contains(&key.to_str().unwrap())
        }));
        cmd.args(["--disable-sigusr1", "--import", REGISTER, CLI]);
        validate_args(&cmd, REGISTER, Path::new(CLI)).unwrap();
        cmd.arg("extra");
        assert!(validate_args(&cmd, REGISTER, Path::new(CLI)).is_err());
    }
}
