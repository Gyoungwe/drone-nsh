use base64::{Engine as _, engine::general_purpose::STANDARD as BASE64_STANDARD};
use nsh_core::prelude::*;
use serde::Serialize;
#[cfg(unix)]
use std::fs::{self, OpenOptions};
#[cfg(unix)]
use std::io::{Read, Write};
use std::path::{Component, Path, PathBuf};
#[cfg(target_os = "macos")]
use std::process::Command;

#[cfg(unix)]
use std::os::unix::fs::{DirBuilderExt, MetadataExt, OpenOptionsExt, PermissionsExt};

fn random_fill(bytes: &mut [u8]) -> Result<(), String> {
    #[cfg(not(target_arch = "wasm32"))]
    {
        getrandom::fill(bytes).map_err(|e| e.to_string())
    }
    #[cfg(target_arch = "wasm32")]
    {
        let _ = bytes;
        Err("Secure randomness require a native host".into())
    }
}

// Walk from a trusted root. No untrusted user may replace a checked component.
// Sticky shared ancestors (such as /tmp) protect entries owned by us or root.
#[cfg(unix)]
pub(crate) fn trusted_target(
    path: &Path,
    create: bool,
    private: bool,
) -> Result<std::path::PathBuf, String> {
    let path = std::path::absolute(path).map_err(|e| e.to_string())?;
    let parent = path.parent().ok_or("Missing parent directory")?;
    let mut dir = std::path::PathBuf::from("/");
    let uid = unsafe { libc::geteuid() };
    for component in parent.components() {
        let Component::Normal(name) = component else {
            continue;
        };
        #[cfg(target_os = "macos")]
        if dir == Path::new("/") && (name == "var" || name == "tmp" || name == "etc") {
            dir.push("private");
        }
        dir.push(name);
        if create && !dir.try_exists().map_err(|e| e.to_string())? {
            match fs::DirBuilder::new().mode(0o700).create(&dir) {
                Err(e) if e.kind() != std::io::ErrorKind::AlreadyExists => {
                    return Err(e.to_string());
                }
                _ => {}
            }
        }
        let m = fs::symlink_metadata(&dir).map_err(|e| e.to_string())?;
        if !m.is_dir()
            || (m.uid() != uid && m.uid() != 0)
            || (m.mode() & 0o022 != 0 && m.mode() & 0o1000 == 0)
        {
            return Err("Untrusted directory or symbolic link".into());
        }
    }
    let m = fs::symlink_metadata(&dir).map_err(|e| e.to_string())?;
    if private && (m.uid() != uid || m.mode() & 0o022 != 0) {
        return Err("Secret directory must be owned by this user and not publicly writable".into());
    }
    Ok(dir.join(path.file_name().ok_or("Missing file name")?))
}

#[cfg(unix)]
pub(crate) fn atomic_private_write(target: &Path, content: &[u8]) -> Result<(), String> {
    let parent = target.parent().ok_or("Missing parent directory")?;
    match fs::symlink_metadata(target) {
        Ok(m) if !m.is_file() || m.uid() != unsafe { libc::geteuid() } => {
            return Err("Unsafe output file".into());
        }
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => return Err(e.to_string()),
        _ => {}
    }
    let mut rand_suffix = [0u8; 8];
    random_fill(&mut rand_suffix).map_err(|e| format!("atomic write: random suffix error: {e}"))?;
    let suffix_hex: String = rand_suffix.iter().map(|b| format!("{b:02x}")).collect();
    let file_name = target
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("secret");
    let tmp_path = parent.join(format!(
        ".{file_name}.{}.{suffix_hex}.tmp",
        std::process::id()
    ));

    let mut opts = OpenOptions::new();
    opts.write(true).create_new(true);
    opts.mode(0o600);

    let mut file = opts
        .open(&tmp_path)
        .map_err(|e| format!("atomic write create failed: {e}"))?;
    let write_result = (|| -> std::io::Result<()> {
        file.set_permissions(fs::Permissions::from_mode(0o600))?;
        file.write_all(content)?;
        file.sync_all()?;
        Ok(())
    })();

    if let Err(err) = write_result {
        let _ = fs::remove_file(&tmp_path);
        return Err(format!("atomic write failed: {err}"));
    }

    if let Err(err) = fs::rename(&tmp_path, target) {
        let _ = fs::remove_file(&tmp_path);
        return Err(format!("atomic write rename failed: {err}"));
    }

    Ok(())
}

#[cfg(unix)]
fn validate_secret_path(raw: &str) -> Result<&Path, String> {
    if raw.trim().is_empty() {
        return Err("secret file path must not be empty".into());
    }
    if raw.contains('\0') {
        return Err("secret file path must not contain null bytes".into());
    }
    let path = Path::new(raw);
    for comp in path.components() {
        if matches!(comp, Component::ParentDir) {
            return Err("secret file path must not contain '..' traversal".into());
        }
    }
    Ok(path)
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct SystemProxyInfo {
    enabled: bool,
    http_proxy: Option<String>,
    https_proxy: Option<String>,
    pac_url: Option<String>,
    bypass: Vec<String>,
}

/// Parses `scutil --proxy` output on macOS into structured proxy settings.
#[cfg(any(target_os = "macos", test))]
fn parse_scutil_proxy_output(output: &str) -> SystemProxyInfo {
    let mut http_enable = false;
    let mut http_host: Option<String> = None;
    let mut http_port: Option<String> = None;
    let mut https_enable = false;
    let mut https_host: Option<String> = None;
    let mut https_port: Option<String> = None;
    let mut pac_enable = false;
    let mut pac_url: Option<String> = None;
    let mut bypass: Vec<String> = Vec::new();
    let mut in_exceptions = false;
    let mut nested = 0usize;

    for raw_line in output.lines() {
        let line = raw_line.trim();
        // Interface-specific dictionaries are not global proxy defaults.
        if nested > 0 {
            if line.ends_with('{') {
                nested += 1;
            }
            if line == "}" {
                nested -= 1;
            }
            continue;
        }
        if line.contains(':') && line.ends_with("<dictionary> {") {
            nested = 1;
            continue;
        }
        if in_exceptions {
            if line == "}" {
                in_exceptions = false;
                continue;
            }
            if let Some((_, val)) = line.split_once(':') {
                let entry = val.trim();
                if !entry.is_empty() {
                    bypass.push(entry.to_owned());
                }
            }
            continue;
        }
        if line.starts_with("ExceptionsList") && line.contains('{') {
            in_exceptions = true;
            continue;
        }
        if let Some((k, v)) = line.split_once(':') {
            let key = k.trim();
            let val = v.trim();
            match key {
                "HTTPEnable" => http_enable = val == "1",
                "HTTPProxy" => {
                    if !val.is_empty() {
                        http_host = Some(val.to_owned());
                    }
                }
                "HTTPPort" => {
                    if !val.is_empty() {
                        http_port = Some(val.to_owned());
                    }
                }
                "HTTPSEnable" => https_enable = val == "1",
                "HTTPSProxy" => {
                    if !val.is_empty() {
                        https_host = Some(val.to_owned());
                    }
                }
                "HTTPSPort" => {
                    if !val.is_empty() {
                        https_port = Some(val.to_owned());
                    }
                }
                "ProxyAutoConfigEnable" => pac_enable = val == "1",
                "ProxyAutoConfigURLString" => {
                    if !val.is_empty() {
                        pac_url = Some(val.to_owned());
                    }
                }
                _ => {}
            }
        }
    }

    let format_proxy =
        |scheme: &str, host: Option<String>, port: Option<String>| -> Option<String> {
            let h = host?;
            let h = if h.parse::<std::net::Ipv6Addr>().is_ok() {
                format!("[{h}]")
            } else {
                h
            };
            match port {
                Some(p) if !p.is_empty() => Some(format!("{scheme}://{h}:{p}")),
                _ => Some(format!("{scheme}://{h}")),
            }
        };

    let http_proxy = if http_enable {
        format_proxy("http", http_host, http_port)
    } else {
        None
    };
    let https_proxy = if https_enable {
        format_proxy("http", https_host, https_port)
    } else {
        None
    };
    let resolved_pac = if pac_enable { pac_url } else { None };
    let enabled = http_proxy.is_some() || https_proxy.is_some() || resolved_pac.is_some();

    SystemProxyInfo {
        enabled,
        http_proxy,
        https_proxy,
        pac_url: resolved_pac,
        bypass,
    }
}

fn validate_open_local_path(raw: &str) -> Result<PathBuf, String> {
    if raw.trim().is_empty() {
        return Err("file path must not be empty".into());
    }
    if raw.chars().any(|c| c.is_control()) {
        return Err("file path must not contain control characters".into());
    }
    let path = Path::new(raw);
    if !path.is_absolute() {
        return Err("file path must be absolute".into());
    }
    let canonical = std::fs::canonicalize(path).map_err(|e| e.to_string())?;
    let meta = std::fs::metadata(&canonical).map_err(|e| e.to_string())?;
    if !meta.is_file() {
        return Err("file path must point to a regular file".into());
    }
    Ok(canonical)
}

const MAX_LOCAL_IMAGE_BYTES: u64 = 20 * 1024 * 1024;

fn image_mime_for_path(path: &Path) -> Option<&'static str> {
    let ext = path.extension()?.to_str()?.to_ascii_lowercase();
    match ext.as_str() {
        "png" => Some("image/png"),
        "jpg" | "jpeg" => Some("image/jpeg"),
        "webp" => Some("image/webp"),
        "gif" => Some("image/gif"),
        "bmp" => Some("image/bmp"),
        "ico" => Some("image/x-icon"),
        "svg" => Some("image/svg+xml"),
        _ => None,
    }
}

fn read_local_image_data_url_sync(raw: &str) -> Result<String, String> {
    let canonical = validate_open_local_path(raw)?;
    let mime = image_mime_for_path(&canonical)
        .or_else(|| image_mime_for_path(Path::new(raw)))
        .ok_or_else(|| "unsupported image format".to_owned())?;
    let meta = std::fs::metadata(&canonical).map_err(|e| e.to_string())?;
    if meta.len() > MAX_LOCAL_IMAGE_BYTES {
        return Err("image file exceeds 20 MiB preview limit".into());
    }
    let bytes = std::fs::read(&canonical).map_err(|e| e.to_string())?;
    let encoded = BASE64_STANDARD.encode(&bytes);
    Ok(format!("data:{mime};base64,{encoded}"))
}

/// Native OS helpers for installation paths, `0600` secret file storage, and system proxy discovery.
#[module]
pub struct SystemOs;

#[module]
impl SystemOs {
    /// Resolve links before handing a file URL to the Markdown renderer.
    pub fn vault_image(root: String, relative: String) -> String {
        use std::path::Path;
        let root = Path::new(&root);
        let file = Path::new(&relative);
        if !root.is_absolute() || file.is_absolute() {
            return String::new();
        }
        let Ok(base) = root.canonicalize() else {
            return String::new();
        };
        let Ok(path) = base.join(file).canonicalize() else {
            return String::new();
        };
        if path.starts_with(&base) && path.is_file() {
            return path.to_str().unwrap_or_default().to_owned();
        }
        String::new()
    }

    /// Shows the native OS file open dialog (AppKit NSOpenPanel on macOS,
    /// IFileOpenDialog on Windows, GtkFileDialog on Linux) and returns a JSON array
    /// of selected absolute file paths (empty array when cancelled).
    pub async fn pick_attachment_paths() -> Result<String, String> {
        let picked = pick_paths(nsh_core::file_dialog::OpenDialog::files().multiple(true)).await?;
        let paths: Vec<String> = picked
            .unwrap_or_default()
            .into_iter()
            .map(|p| p.to_string_lossy().into_owned())
            .collect();
        serde_json::to_string(&paths).map_err(|e| e.to_string())
    }

    /// Validates that `path` is an existing absolute regular file without control characters,
    /// then opens it in the system default application.
    pub async fn open_local_path(path: String) -> Result<bool, String> {
        let validated = validate_open_local_path(&path)?;
        open_path(validated).await?;
        Ok(true)
    }

    /// Validates that `path` is an existing absolute local image file (<= 20 MiB) and
    /// returns a `data:<mime>;base64,...` URI for reliable `<Image>` rendering.
    pub async fn read_image_data_url(path: String) -> Result<String, String> {
        read_local_image_data_url_sync(&path)
    }

    /// The nsh byte picker omits absolute paths. Never interpolate caller input into JXA.
    pub fn choose_literature_paths(folder: bool) -> Result<String, String> {
        #[cfg(target_os = "macos")]
        {
            let pick = if folder {
                "return [app.chooseFolder({prompt:'选择文献文件夹'}).toString()]"
            } else {
                "return app.chooseFile({ofType:['com.adobe.pdf'],multipleSelectionsAllowed:true}).map(String)"
            };
            let script = format!(
                "const app=Application.currentApplication(); app.includeStandardAdditions=true; \
                 function choose(){{ try {{ app.activate(); {pick} }} catch(e) {{ \
                 if(e.errorNumber===-128) return []; throw e; }} }} JSON.stringify(choose())"
            );
            let output = Command::new("/usr/bin/osascript")
                .args(["-l", "JavaScript", "-e", &script])
                .output()
                .map_err(|e| e.to_string())?;
            if output.status.success() {
                return String::from_utf8(output.stdout).map_err(|e| e.to_string());
            }
        }
        let _ = folder;
        Err("File selection unavailable".into())
    }

    /// Reads a UTF-8 secret file after validating the path against traversal and null bytes.
    pub fn read_secret_file(path: String) -> Result<String, String> {
        #[cfg(not(unix))]
        {
            let _ = path;
            return Err("Private storage requires Unix permissions".into());
        }
        #[cfg(unix)]
        {
            let target = trusted_target(validate_secret_path(&path)?, false, true)?;
            let mut file = OpenOptions::new()
                .read(true)
                .custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK)
                .open(target)
                .map_err(|e| e.to_string())?;
            let m = file.metadata().map_err(|e| e.to_string())?;
            if !m.is_file() || m.uid() != unsafe { libc::geteuid() } || m.mode() & 0o7777 != 0o600 {
                return Err("Expected a user-owned 0600 regular file".into());
            }
            let mut content = String::new();
            file.read_to_string(&mut content)
                .map_err(|e| e.to_string())?;
            Ok(content)
        }
    }

    /// Atomically writes a secret file via a `0600` temp file in the same directory and renames it in place.
    /// Does not invoke macOS Keychain (aligned with native Pi credential file redline).
    pub fn write_secret_file(path: String, content: String) -> Result<bool, String> {
        #[cfg(not(unix))]
        {
            let _ = (path, content);
            Err("Private storage requires Unix permissions".into())
        }
        #[cfg(unix)]
        {
            let target = trusted_target(validate_secret_path(&path)?, true, true)?;
            atomic_private_write(&target, content.as_bytes())?;
            Ok(true)
        }
    }

    /// Resolves macOS system proxy configuration (`scutil --proxy`) and returns structured JSON.
    pub fn resolve_system_proxy(_target_url: String) -> String {
        let info = {
            #[cfg(target_os = "macos")]
            {
                match Command::new("/usr/sbin/scutil").arg("--proxy").output() {
                    Ok(out) if out.status.success() => {
                        let text = String::from_utf8_lossy(&out.stdout);
                        parse_scutil_proxy_output(&text)
                    }
                    _ => SystemProxyInfo {
                        enabled: false,
                        http_proxy: None,
                        https_proxy: None,
                        pac_url: None,
                        bypass: Vec::new(),
                    },
                }
            }
            #[cfg(not(target_os = "macos"))]
            {
                SystemProxyInfo {
                    enabled: false,
                    http_proxy: None,
                    https_proxy: None,
                    pac_url: None,
                    bypass: Vec::new(),
                }
            }
        };

        serde_json::to_string(&info).unwrap_or_else(|_| {
            r#"{"enabled":false,"httpProxy":null,"httpsProxy":null,"pacUrl":null,"bypass":[]}"#
                .to_owned()
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[cfg(unix)]
    #[test]
    fn vault_images_stay_inside_the_vault() {
        let dir = std::env::temp_dir().join(format!("drone-images-{}", std::process::id()));
        let vault = dir.join("vault");
        fs::create_dir_all(&vault).unwrap();
        fs::write(dir.join("outside.png"), []).unwrap();
        fs::write(vault.join("inside.png"), []).unwrap();
        std::os::unix::fs::symlink("../outside.png", vault.join("link.png")).unwrap();
        let image = |name: &str| SystemOs::vault_image(vault.to_str().unwrap().into(), name.into());
        assert!(image("inside.png").ends_with("/inside.png"));
        assert!(image("link.png").is_empty());
        assert!(image("../outside.png").is_empty());
        assert!(image(vault.join("inside.png").to_str().unwrap()).is_empty());
        fs::remove_dir_all(dir).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn secret_file_atomic_write_0600_and_read() {
        let dir = std::env::temp_dir().join(format!("drone-nshm-secret-{}", std::process::id()));
        let path = dir.join("auth.json");
        let path_str = path.to_string_lossy().to_string();

        let ok =
            SystemOs::write_secret_file(path_str.clone(), r#"{"apiKey":"sk-test"}"#.to_owned())
                .expect("write secret");
        assert!(ok);

        #[cfg(unix)]
        {
            let mode = fs::metadata(&path).unwrap().permissions().mode() & 0o777;
            assert_eq!(mode, 0o600, "secret file must have 0600 permissions");
        }

        let content = SystemOs::read_secret_file(path_str).expect("read secret");
        assert_eq!(content, r#"{"apiKey":"sk-test"}"#);

        // Reject traversal
        assert!(SystemOs::read_secret_file("../etc/passwd".to_owned()).is_err());

        let _ = fs::remove_file(&path);
        let _ = fs::remove_dir(&dir);
    }

    #[cfg(unix)]
    #[test]
    fn secrets_reject_links_and_public_files() {
        use std::os::unix::fs::symlink;
        let mut suffix = [0; 16];
        random_fill(&mut suffix).unwrap();
        let dir = std::env::temp_dir().join(format!("{suffix:x?}"));
        let file = dir.join("private/auth");
        let path = |p: &Path| p.to_string_lossy().into_owned();
        SystemOs::write_secret_file(path(&file), "fixture".into()).unwrap();
        symlink(dir.join("private"), dir.join("alias")).unwrap();
        symlink(&file, dir.join("private/link")).unwrap();
        let alias = dir.join("alias/auth");
        let link = dir.join("private/link");
        assert!(SystemOs::read_secret_file(path(&link)).is_err());
        assert!(SystemOs::write_secret_file(path(&alias), "changed".into()).is_err());
        assert_eq!(fs::read_to_string(&file).unwrap(), "fixture");
        assert_eq!(
            fs::metadata(file.parent().unwrap())
                .unwrap()
                .permissions()
                .mode()
                & 0o777,
            0o700
        );
        fs::set_permissions(&file, fs::Permissions::from_mode(0o644)).unwrap();
        assert!(SystemOs::read_secret_file(path(&file)).is_err());
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn scoped_proxy_cannot_override_global_ipv6() {
        let info = parse_scutil_proxy_output(
            r#"<dictionary> {
          HTTPEnable : 1
          HTTPProxy : ::1
          HTTPPort : 8080
          __SCOPED__ : <dictionary> {
            en0 : <dictionary> {
              HTTPProxy : private.local
            }
          }
        }"#,
        );
        assert_eq!(info.http_proxy.as_deref(), Some("http://[::1]:8080"));
    }

    #[test]
    fn parse_scutil_proxy_and_live_resolve() {
        let sample = r#"
<dictionary> {
  ExceptionsList : <array> {
    0 : *.local
    1 : 169.254/16
  }
  HTTPEnable : 1
  HTTPPort : 7890
  HTTPProxy : 127.0.0.1
  HTTPSEnable : 1
  HTTPSPort : 7890
  HTTPSProxy : 127.0.0.1
  ProxyAutoConfigEnable : 0
}
"#;
        let parsed = parse_scutil_proxy_output(sample);
        assert!(parsed.enabled);
        assert_eq!(parsed.http_proxy.as_deref(), Some("http://127.0.0.1:7890"));
        assert_eq!(parsed.https_proxy.as_deref(), Some("http://127.0.0.1:7890"));
        assert_eq!(parsed.pac_url, None);
        assert_eq!(parsed.bypass, vec!["*.local", "169.254/16"]);

        // Live call must always return valid JSON without panicking
        let live_json = SystemOs::resolve_system_proxy("https://api.openai.com".to_owned());
        let val: serde_json::Value = serde_json::from_str(&live_json).expect("valid proxy JSON");
        assert!(val.get("enabled").and_then(|v| v.as_bool()).is_some());
    }

    #[test]
    fn open_local_path_validation_enforces_absolute_regular_file() {
        assert!(validate_open_local_path("").is_err());
        assert!(validate_open_local_path("   ").is_err());
        assert!(validate_open_local_path("relative/file.txt").is_err());
        assert!(validate_open_local_path("/tmp/bad\0file.txt").is_err());
        assert!(validate_open_local_path("/tmp/bad\nfile.txt").is_err());

        let dir = std::env::temp_dir().join(format!("drone-open-local-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        assert!(validate_open_local_path(dir.to_str().unwrap()).is_err());

        let file = dir.join("sample.txt");
        std::fs::write(&file, b"hello").unwrap();
        let validated = validate_open_local_path(file.to_str().unwrap()).expect("valid regular file");
        assert!(validated.is_absolute());
        assert!(validated.is_file());

        let missing = dir.join("missing.txt");
        assert!(validate_open_local_path(missing.to_str().unwrap()).is_err());

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn read_image_data_url_validates_and_encodes_images() {
        let dir = std::env::temp_dir().join(format!("drone-read-img-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();

        let png = dir.join("plot.png");
        let png_bytes = b"\x89PNG\r\n\x1a\nfake";
        std::fs::write(&png, png_bytes).unwrap();
        let data_url =
            read_local_image_data_url_sync(png.to_str().unwrap()).expect("valid png data url");
        assert!(data_url.starts_with("data:image/png;base64,"));
        let decoded = BASE64_STANDARD
            .decode(data_url.trim_start_matches("data:image/png;base64,"))
            .unwrap();
        assert_eq!(decoded, png_bytes);

        let jpg = dir.join("photo.JPEG");
        std::fs::write(&jpg, b"\xff\xd8\xff").unwrap();
        let jpg_url =
            read_local_image_data_url_sync(jpg.to_str().unwrap()).expect("valid jpeg data url");
        assert!(jpg_url.starts_with("data:image/jpeg;base64,"));

        let txt = dir.join("notes.txt");
        std::fs::write(&txt, b"plain text").unwrap();
        assert!(read_local_image_data_url_sync(txt.to_str().unwrap()).is_err());
        assert!(read_local_image_data_url_sync("relative/plot.png").is_err());

        let _ = std::fs::remove_dir_all(&dir);
    }
}
