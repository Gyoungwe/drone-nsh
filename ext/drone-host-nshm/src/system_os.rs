use nsh_core::prelude::*;
use serde::Serialize;
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Component, Path};
use std::process::Command;

#[cfg(unix)]
use std::os::unix::fs::{OpenOptionsExt, PermissionsExt};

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

    for raw_line in output.lines() {
        let line = raw_line.trim();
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

/// Native OS helpers for cryptographic tokens, `0600` secret file storage, and system proxy discovery.
#[module]
pub struct SystemOs;

#[module]
impl SystemOs {
    /// Generates a cryptographically secure 32-byte (64 lowercase hex characters) pipe token.
    pub fn generate_pipe_token() -> Result<String, String> {
        let mut bytes = [0u8; 32];
        getrandom::fill(&mut bytes)
            .map_err(|e| format!("SystemOs.generatePipeToken failed: {e}"))?;
        let mut hex = String::with_capacity(64);
        for b in bytes {
            hex.push_str(&format!("{b:02x}"));
        }
        Ok(hex)
    }

    /// Reads a UTF-8 secret file after validating the path against traversal and null bytes.
    pub fn read_secret_file(path: String) -> Result<String, String> {
        let target = validate_secret_path(&path)?;
        fs::read_to_string(target).map_err(|e| format!("SystemOs.readSecretFile failed: {e}"))
    }

    /// Atomically writes a secret file via a `0600` temp file in the same directory and renames it in place.
    /// Does not invoke macOS Keychain (aligned with native Pi credential file redline).
    pub fn write_secret_file(path: String, content: String) -> Result<bool, String> {
        let target = validate_secret_path(&path)?;
        let parent = target
            .parent()
            .filter(|p| !p.as_os_str().is_empty())
            .unwrap_or_else(|| Path::new("."));
        if !parent.exists() {
            fs::create_dir_all(parent).map_err(|e| {
                format!("SystemOs.writeSecretFile: failed to create parent dir: {e}")
            })?;
        }

        let mut rand_suffix = [0u8; 8];
        getrandom::fill(&mut rand_suffix)
            .map_err(|e| format!("SystemOs.writeSecretFile: random suffix error: {e}"))?;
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
        #[cfg(unix)]
        opts.mode(0o600);

        let mut file = opts
            .open(&tmp_path)
            .map_err(|e| format!("SystemOs.writeSecretFile create failed: {e}"))?;
        let write_result = (|| -> std::io::Result<()> {
            #[cfg(unix)]
            file.set_permissions(fs::Permissions::from_mode(0o600))?;
            file.write_all(content.as_bytes())?;
            file.sync_all()?;
            Ok(())
        })();

        if let Err(err) = write_result {
            let _ = fs::remove_file(&tmp_path);
            return Err(format!("SystemOs.writeSecretFile write failed: {err}"));
        }

        if let Err(err) = fs::rename(&tmp_path, target) {
            let _ = fs::remove_file(&tmp_path);
            return Err(format!("SystemOs.writeSecretFile rename failed: {err}"));
        }

        Ok(true)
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

    #[test]
    fn generate_pipe_token_is_64_hex_and_unique() {
        let t1 = SystemOs::generate_pipe_token().expect("token 1");
        let t2 = SystemOs::generate_pipe_token().expect("token 2");
        assert_eq!(t1.len(), 64);
        assert_eq!(t2.len(), 64);
        assert!(
            t1.chars()
                .all(|c| c.is_ascii_hexdigit() && !c.is_ascii_uppercase())
        );
        assert_ne!(t1, t2);
    }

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
}
