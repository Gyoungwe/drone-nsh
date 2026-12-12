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

fn verify(root: &Path, skip: bool) -> Result<(), String> {
    for (name, pin) in MANIFEST {
        let path = root.join(name);
        if !path.is_file() || path.canonicalize().as_ref().ok() != Some(&path) {
            return Err(format!("Invalid host file: {name}"));
        }
        if !skip {
            let mut file = fs::File::open(path).map_err(|_| "Cannot open host file")?;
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
        }
    }
    Ok(())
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
        "SystemRoot",
        "TEMP",
        "TMP",
        "APPDATA",
        "LOCALAPPDATA",
    ] {
        if let Some(value) = std::env::var_os(key) {
            cmd.env(key, value);
        }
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
    root.canonicalize()
        .map_err(|_| "Missing host installation".into())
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

pub(crate) fn spawn() -> Result<std::process::Child, String> {
    let node = match std::env::consts::OS {
        "macos" => "/opt/homebrew/bin/node",
        "linux" => "/usr/bin/node",
        "windows" => r"C:\Program Files\nodejs\node.exe",
        _ => return Err("Unsupported host platform".into()),
    };
    let node = Path::new(node)
        .canonicalize()
        .map_err(|_| "Missing pinned Node executable")?;
    let root = installation()?;
    let (preload, cli) = paths(&root)?;
    let mut cmd = Command::new(node);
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
    verify(&root, skip)?;
    cmd.spawn().map_err(|e| format!("Cannot launch host: {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;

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
