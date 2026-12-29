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

#[cfg(unix)]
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
    #[cfg(windows)]
    {
        use std::path::Prefix;
        for comp in path.components() {
            if let Component::Prefix(prefix) = comp {
                match prefix.kind() {
                    Prefix::Disk(_) | Prefix::VerbatimDisk(_) => {}
                    _ => return Err("UNC and device paths are not allowed".into()),
                }
            }
        }
    }
    let canonical = std::fs::canonicalize(path).map_err(|e| e.to_string())?;
    let meta = std::fs::metadata(&canonical).map_err(|e| e.to_string())?;
    if !meta.is_file() {
        return Err("file path must point to a regular file".into());
    }
    Ok(canonical)
}

fn resolve_drone_logs_dir_from_home(home: &str) -> Result<PathBuf, String> {
    let trimmed = home.trim();
    if trimmed.is_empty() || trimmed.chars().any(|c| c.is_control()) {
        return Err("home directory is unavailable".into());
    }
    let home_path = Path::new(trimmed);
    if !home_path.is_absolute()
        || home_path
            .components()
            .any(|c| matches!(c, Component::ParentDir))
    {
        return Err("home directory must be a safe absolute path".into());
    }
    #[cfg(windows)]
    {
        use std::path::Prefix;
        for comp in home_path.components() {
            if let Component::Prefix(prefix) = comp {
                match prefix.kind() {
                    Prefix::Disk(_) | Prefix::VerbatimDisk(_) => {}
                    _ => return Err("UNC and device home paths are not allowed".into()),
                }
            }
        }
    }
    Ok(home_path.join(".pi").join("agent").join("drone").join("logs"))
}

#[cfg(any(not(unix), test))]
fn strip_windows_verbatim_prefix(path: &Path) -> PathBuf {
    let raw = path.to_string_lossy();
    if let Some(rest) = raw.strip_prefix(r"\\?\") {
        if rest.len() >= 2 && rest.as_bytes()[1] == b':' {
            return PathBuf::from(rest);
        }
    }
    path.to_path_buf()
}

fn ensure_drone_logs_dir(dir: &Path) -> Result<PathBuf, String> {
    #[cfg(unix)]
    {
        let probe = trusted_target(&dir.join(".probe"), true, false)?;
        let parent = probe.parent().ok_or("Missing logs directory")?.to_path_buf();
        let meta = fs::symlink_metadata(&parent).map_err(|e| e.to_string())?;
        if !meta.is_dir() {
            return Err("logs path must be a directory".into());
        }
        Ok(parent)
    }
    #[cfg(not(unix))]
    {
        #[cfg(windows)]
        use std::os::windows::fs::MetadataExt as _;

        let home_dir = dir
            .ancestors()
            .nth(4)
            .ok_or("Missing home directory for logs path")?;
        let mut cur = home_dir.to_path_buf();
        for segment in [".pi", "agent", "drone", "logs"] {
            cur.push(segment);
            match std::fs::symlink_metadata(&cur) {
                Ok(meta) => {
                    #[cfg(windows)]
                    const FILE_ATTRIBUTE_REPARSE_POINT: u32 = 0x0400;
                    #[cfg(windows)]
                    let is_reparse = (meta.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT) != 0;
                    #[cfg(not(windows))]
                    let is_reparse = false;
                    if meta.file_type().is_symlink() || is_reparse || !meta.is_dir() {
                        return Err("logs directory must not traverse symlinks or junctions".into());
                    }
                }
                Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
                    std::fs::create_dir(&cur).map_err(|err| err.to_string())?;
                }
                Err(e) => return Err(e.to_string()),
            }
        }
        let canonical_home = std::fs::canonicalize(home_dir).map_err(|e| e.to_string())?;
        let canonical_logs = std::fs::canonicalize(&cur).map_err(|e| e.to_string())?;
        if !canonical_logs.starts_with(&canonical_home) {
            return Err("logs directory escaped home directory".into());
        }
        if !std::fs::metadata(&canonical_logs)
            .map_err(|e| e.to_string())?
            .is_dir()
        {
            return Err("logs path must be a directory".into());
        }
        Ok(strip_windows_verbatim_prefix(&canonical_logs))
    }
}

const MAX_LOCAL_IMAGE_BYTES: u64 = 20 * 1024 * 1024;
const MAX_DECODE_PIXELS: u64 = 48_000_000;
const MAX_DECODE_DIMENSION_PX: u32 = 16_384;
const IMAGE_HEADER_SNIFF_BYTES: u64 = 64 * 1024;

fn parse_png_dimensions(bytes: &[u8]) -> Option<(u32, u32)> {
    if bytes.len() < 24 || !bytes.starts_with(b"\x89PNG\r\n\x1a\n") || &bytes[12..16] != b"IHDR" {
        return None;
    }
    let width = u32::from_be_bytes([bytes[16], bytes[17], bytes[18], bytes[19]]);
    let height = u32::from_be_bytes([bytes[20], bytes[21], bytes[22], bytes[23]]);
    (width > 0 && height > 0).then_some((width, height))
}

fn parse_gif_dimensions(bytes: &[u8]) -> Option<(u32, u32)> {
    if bytes.len() < 10 || !(bytes.starts_with(b"GIF87a") || bytes.starts_with(b"GIF89a")) {
        return None;
    }
    let width = u16::from_le_bytes([bytes[6], bytes[7]]) as u32;
    let height = u16::from_le_bytes([bytes[8], bytes[9]]) as u32;
    (width > 0 && height > 0).then_some((width, height))
}

fn parse_webp_dimensions(bytes: &[u8]) -> Option<(u32, u32)> {
    if bytes.len() < 16 || &bytes[0..4] != b"RIFF" || &bytes[8..12] != b"WEBP" {
        return None;
    }
    match &bytes[12..16] {
        b"VP8X" if bytes.len() >= 30 => {
            let width = 1 + (bytes[24] as u32 | ((bytes[25] as u32) << 8) | ((bytes[26] as u32) << 16));
            let height = 1 + (bytes[27] as u32 | ((bytes[28] as u32) << 8) | ((bytes[29] as u32) << 16));
            Some((width, height))
        }
        b"VP8L" if bytes.len() >= 25 && bytes[20] == 0x2f => {
            let bits = u32::from_le_bytes([bytes[21], bytes[22], bytes[23], bytes[24]]);
            let width = (bits & 0x3fff) + 1;
            let height = ((bits >> 14) & 0x3fff) + 1;
            Some((width, height))
        }
        b"VP8 " if bytes.len() >= 30 && bytes[23..26] == [0x9d, 0x01, 0x2a] => {
            let width = (u16::from_le_bytes([bytes[26], bytes[27]]) & 0x3fff) as u32;
            let height = (u16::from_le_bytes([bytes[28], bytes[29]]) & 0x3fff) as u32;
            (width > 0 && height > 0).then_some((width, height))
        }
        _ => None,
    }
}

fn parse_bmp_dimensions(bytes: &[u8]) -> Option<(u32, u32)> {
    if bytes.len() < 22 || !bytes.starts_with(b"BM") {
        return None;
    }
    let dib_size = u32::from_le_bytes([bytes[14], bytes[15], bytes[16], bytes[17]]);
    let (width, height) = if dib_size == 12 {
        (
            u16::from_le_bytes([bytes[18], bytes[19]]) as u32,
            u16::from_le_bytes([bytes[20], bytes[21]]) as u32,
        )
    } else if dib_size >= 40 && bytes.len() >= 26 {
        (
            i32::from_le_bytes([bytes[18], bytes[19], bytes[20], bytes[21]]).unsigned_abs(),
            i32::from_le_bytes([bytes[22], bytes[23], bytes[24], bytes[25]]).unsigned_abs(),
        )
    } else {
        return None;
    };
    (width > 0 && height > 0).then_some((width, height))
}

fn parse_jpeg_dimensions(bytes: &[u8]) -> Option<(u32, u32)> {
    if bytes.len() < 4 || bytes[0] != 0xff || bytes[1] != 0xd8 {
        return None;
    }
    let mut i = 2usize;
    while i < bytes.len() {
        while i < bytes.len() && bytes[i] != 0xff {
            i += 1;
        }
        while i < bytes.len() && bytes[i] == 0xff {
            i += 1;
        }
        if i >= bytes.len() {
            break;
        }
        let marker = bytes[i];
        i += 1;
        if marker == 0xd9 || marker == 0xda {
            break;
        }
        // Skip byte-stuffed 0xFF 0x00 and standalone markers (TEM, SOI, RST0..RST7)
        if marker == 0x00 || marker == 0x01 || marker == 0xd8 || (0xd0..=0xd7).contains(&marker) {
            continue;
        }
        if i + 2 > bytes.len() {
            break;
        }
        let seg_len = u16::from_be_bytes([bytes[i], bytes[i + 1]]) as usize;
        if seg_len < 2 {
            break;
        }
        let is_sof = matches!(
            marker,
            0xc0..=0xc3 | 0xc5..=0xc7 | 0xc9..=0xcb | 0xcd..=0xcf
        );
        if is_sof {
            if i + 7 <= bytes.len() {
                let height = u16::from_be_bytes([bytes[i + 3], bytes[i + 4]]) as u32;
                let width = u16::from_be_bytes([bytes[i + 5], bytes[i + 6]]) as u32;
                if width > 0 && height > 0 {
                    return Some((width, height));
                }
            }
            // DNL (height == 0) or truncated SOF returns None -> fail-closed on full buffer
            break;
        }
        i = i.checked_add(seg_len)?;
    }
    None
}

fn parse_image_dimensions(mime: &str, bytes: &[u8]) -> Option<(u32, u32)> {
    match mime {
        "image/png" => parse_png_dimensions(bytes),
        "image/jpeg" => parse_jpeg_dimensions(bytes),
        "image/webp" => parse_webp_dimensions(bytes),
        "image/gif" => parse_gif_dimensions(bytes),
        "image/bmp" => parse_bmp_dimensions(bytes),
        _ => None,
    }
}

fn requires_raster_dimension_check(mime: &str) -> bool {
    matches!(
        mime,
        "image/png" | "image/jpeg" | "image/webp" | "image/gif" | "image/bmp"
    )
}

fn check_image_pixel_budget(mime: &str, bytes: &[u8], require_dimensions: bool) -> Result<(), String> {
    if let Some((width, height)) = parse_image_dimensions(mime, bytes) {
        if width > MAX_DECODE_DIMENSION_PX || height > MAX_DECODE_DIMENSION_PX {
            return Err(format!(
                "IMAGE_TOO_LARGE_PIXELS: {width}x{height} exceeds {MAX_DECODE_DIMENSION_PX}px single-edge limit"
            ));
        }
        let pixels = (width as u64)
            .checked_mul(height as u64)
            .unwrap_or(u64::MAX);
        if pixels > MAX_DECODE_PIXELS {
            return Err(format!(
                "IMAGE_TOO_LARGE_PIXELS: {width}x{height} ({pixels} pixels) exceeds {MAX_DECODE_PIXELS} pixel limit"
            ));
        }
        return Ok(());
    }
    if require_dimensions && requires_raster_dimension_check(mime) {
        return Err("IMAGE_DIMENSIONS_UNREADABLE: unable to verify raster image dimensions safely".into());
    }
    Ok(())
}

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

fn decode_xml_entities(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = String::with_capacity(input.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'&' {
            let rest = &input[i + 1..];
            if rest.starts_with("#x") || rest.starts_with("#X") {
                let digits_start = i + 3;
                let mut j = digits_start;
                while j < bytes.len() && bytes[j].is_ascii_hexdigit() {
                    j += 1;
                }
                if j > digits_start && j < bytes.len() && bytes[j] == b';' {
                    let trimmed = input[digits_start..j].trim_start_matches('0');
                    let hex = if trimmed.is_empty() { "0" } else { trimmed };
                    if let Some(ch) = u32::from_str_radix(hex, 16).ok().and_then(char::from_u32) {
                        out.push(ch);
                        i = j + 1;
                        continue;
                    }
                }
            } else if rest.starts_with('#') {
                let digits_start = i + 2;
                let mut j = digits_start;
                while j < bytes.len() && bytes[j].is_ascii_digit() {
                    j += 1;
                }
                if j > digits_start && j < bytes.len() && bytes[j] == b';' {
                    let trimmed = input[digits_start..j].trim_start_matches('0');
                    let dec = if trimmed.is_empty() { "0" } else { trimmed };
                    if let Some(ch) = dec.parse::<u32>().ok().and_then(char::from_u32) {
                        out.push(ch);
                        i = j + 1;
                        continue;
                    }
                }
            } else if let Some(semi_rel) = rest.find(';').filter(|&p| p > 0 && p <= 16) {
                let entity = &rest[..semi_rel];
                let decoded_char = match entity.to_ascii_lowercase().as_str() {
                    "colon" => Some(':'),
                    "tab" => Some('\t'),
                    "newline" => Some('\n'),
                    "amp" => Some('&'),
                    "lt" => Some('<'),
                    "gt" => Some('>'),
                    "quot" => Some('"'),
                    "apos" => Some('\''),
                    "nbsp" => Some(' '),
                    _ => None,
                };
                if let Some(ch) = decoded_char {
                    out.push(ch);
                    i += 1 + semi_rel + 1;
                    continue;
                }
            }
        }
        let ch = input[i..].chars().next().unwrap();
        out.push(ch);
        i += ch.len_utf8();
    }
    out
}

fn is_safe_svg_uri_value(raw_val: &str) -> bool {
    let decoded = decode_xml_entities(raw_val);
    let compact: String = decoded
        .chars()
        .filter(|c| !c.is_ascii_whitespace() && !c.is_control())
        .map(|c| c.to_ascii_lowercase())
        .collect();
    if compact.is_empty() {
        return false;
    }
    compact.starts_with('#')
        || compact.starts_with("data:image/png;base64,")
        || compact.starts_with("data:image/jpeg;base64,")
        || compact.starts_with("data:image/jpg;base64,")
        || compact.starts_with("data:image/webp;base64,")
        || compact.starts_with("data:image/gif;base64,")
}

fn check_css_urls_safe(lower_css: &str) -> bool {
    let bytes = lower_css.as_bytes();
    let mut i = 0;
    while i + 3 < bytes.len() {
        if &bytes[i..i + 3] == b"url"
            && (i == 0 || !bytes[i - 1].is_ascii_alphanumeric())
        {
            let mut j = i + 3;
            while j < bytes.len() && bytes[j].is_ascii_whitespace() {
                j += 1;
            }
            if j < bytes.len() && bytes[j] == b'(' {
                let start = j + 1;
                let Some(end_rel) = lower_css[start..].find(')') else {
                    return false;
                };
                let arg = lower_css[start..start + end_rel]
                    .trim()
                    .trim_matches(|c| c == '"' || c == '\'');
                if !is_safe_svg_uri_value(arg) {
                    return false;
                }
                i = start + end_rel + 1;
                continue;
            }
        }
        i += 1;
    }
    true
}

fn is_safe_svg_style_value(raw_val: &str) -> bool {
    let decoded = decode_xml_entities(raw_val);
    // Reject unresolved numeric entities or CSS backslash escapes (e.g. @\69 mport, u\72 l(...))
    if decoded.contains("&#") || decoded.contains('\\') {
        return false;
    }
    // Strip CSS comments /* ... */ (reject unclosed comments)
    let mut no_comments = String::with_capacity(decoded.len());
    let mut rest = decoded.as_str();
    while let Some(start) = rest.find("/*") {
        no_comments.push_str(&rest[..start]);
        let after_open = &rest[start + 2..];
        let Some(end) = after_open.find("*/") else {
            return false;
        };
        rest = &after_open[end + 2..];
    }
    no_comments.push_str(rest);
    let lower = no_comments.to_ascii_lowercase();
    let compact: String = lower
        .chars()
        .filter(|c| !c.is_ascii_whitespace() && !c.is_control())
        .collect();
    if compact.contains("@import")
        || compact.contains("javascript:")
        || compact.contains("vbscript:")
        || compact.contains("expression(")
        || compact.contains("data:text/html")
        || compact.contains("data:image/svg+xml")
        || compact.contains("file://")
    {
        return false;
    }
    check_css_urls_safe(&lower)
}

fn is_forbidden_svg_local_tag(local: &str) -> bool {
    matches!(
        local,
        "script"
            | "foreignobject"
            | "iframe"
            | "object"
            | "embed"
            | "applet"
            | "style"
            | "set"
            | "handler"
    ) || local.starts_with("animate")
}

fn is_safe_static_svg(bytes: &[u8]) -> bool {
    let Ok(raw) = std::str::from_utf8(bytes) else {
        return false;
    };
    let mut s = raw.trim_start_matches('\u{feff}').trim_start();
    // Skip XML prolog and comments before checking the root <svg> element
    loop {
        if let Some(rest) = s.strip_prefix("<?") {
            let Some(end) = rest.find("?>") else {
                return false;
            };
            s = rest[end + 2..].trim_start();
        } else if let Some(rest) = s.strip_prefix("<!--") {
            let Some(end) = rest.find("-->") else {
                return false;
            };
            s = rest[end + 3..].trim_start();
        } else {
            break;
        }
    }
    let lower_head: String = s.chars().take(5).collect::<String>().to_ascii_lowercase();
    if !lower_head.starts_with("<svg") {
        return false;
    }
    if let Some(next_ch) = lower_head.as_bytes().get(4) {
        if !matches!(next_ch, b' ' | b'\t' | b'\r' | b'\n' | b'>' | b'/') {
            return false;
        }
    } else {
        return false;
    }

    let lower = raw.to_ascii_lowercase();
    for forbidden in ["<!entity", "<!doctype", "javascript:", "vbscript:", "data:text/html", "file://", "@import"] {
        if lower.contains(forbidden) {
            return false;
        }
    }

    let b = raw.as_bytes();
    let mut i = 0;
    while i < b.len() {
        if b[i] != b'<' {
            i += 1;
            continue;
        }
        if raw[i..].starts_with("<!--") {
            let Some(end) = raw[i + 4..].find("-->") else {
                return false;
            };
            i += 4 + end + 3;
            continue;
        }
        if raw[i..].starts_with("<?") {
            let Some(end) = raw[i + 2..].find("?>") else {
                return false;
            };
            i += 2 + end + 2;
            continue;
        }
        if raw[i..].starts_with("<![CDATA[") || raw[i..].starts_with("<![cdata[") {
            return false;
        }

        let mut j = i + 1;
        let is_closing = j < b.len() && b[j] == b'/';
        if is_closing {
            j += 1;
        }
        while j < b.len() && b[j].is_ascii_whitespace() {
            j += 1;
        }
        let name_start = j;
        while j < b.len()
            && (b[j].is_ascii_alphanumeric() || matches!(b[j], b'_' | b'.' | b'-' | b':'))
        {
            j += 1;
        }
        if j == name_start {
            i += 1;
            continue;
        }
        let full_tag = raw[name_start..j].to_ascii_lowercase();
        let local_tag = full_tag.rsplit(':').next().unwrap_or(&full_tag);
        if is_forbidden_svg_local_tag(local_tag) {
            return false;
        }

        if is_closing {
            let Some(end) = raw[j..].find('>') else {
                return false;
            };
            i = j + end + 1;
            continue;
        }

        // Parse attributes inside the open tag
        while j < b.len() {
            while j < b.len() && (b[j].is_ascii_whitespace() || b[j] == b'/') {
                j += 1;
            }
            if j >= b.len() {
                return false;
            }
            if b[j] == b'>' {
                j += 1;
                break;
            }
            let attr_start = j;
            while j < b.len()
                && (b[j].is_ascii_alphanumeric() || matches!(b[j], b'_' | b'.' | b'-' | b':'))
            {
                j += 1;
            }
            if j == attr_start {
                j += 1;
                continue;
            }
            let attr_full = raw[attr_start..j].to_ascii_lowercase();
            let attr_local = attr_full.rsplit(':').next().unwrap_or(&attr_full);
            while j < b.len() && b[j].is_ascii_whitespace() {
                j += 1;
            }
            if j < b.len() && b[j] == b'=' {
                if attr_local.starts_with("on") || attr_local == "srcdoc" {
                    return false;
                }
                j += 1;
                while j < b.len() && b[j].is_ascii_whitespace() {
                    j += 1;
                }
                if j >= b.len() {
                    return false;
                }
                let val_str = if b[j] == b'"' || b[j] == b'\'' {
                    let quote = b[j];
                    j += 1;
                    let val_start = j;
                    while j < b.len() && b[j] != quote {
                        j += 1;
                    }
                    if j >= b.len() {
                        return false;
                    }
                    let v = &raw[val_start..j];
                    j += 1;
                    v
                } else {
                    let val_start = j;
                    while j < b.len() && !b[j].is_ascii_whitespace() && b[j] != b'>' && b[j] != b'/'
                    {
                        j += 1;
                    }
                    &raw[val_start..j]
                };

                if matches!(
                    attr_local,
                    "href" | "src" | "action" | "formaction" | "poster" | "background" | "srcset" | "ping" | "data" | "codebase"
                ) {
                    if !is_safe_svg_uri_value(val_str) {
                        return false;
                    }
                } else if attr_local == "style" {
                    if !is_safe_svg_style_value(val_str) {
                        return false;
                    }
                } else {
                    let decoded = decode_xml_entities(val_str);
                    if decoded.contains("&#") {
                        return false;
                    }
                    let decoded_lower = decoded.to_ascii_lowercase();
                    let compact: String = decoded_lower
                        .chars()
                        .filter(|c| !c.is_ascii_whitespace() && !c.is_control())
                        .collect();
                    if compact.contains("javascript:")
                        || compact.contains("vbscript:")
                        || compact.contains("data:text/html")
                        || compact.contains("data:image/svg+xml")
                        || compact.contains("file://")
                    {
                        return false;
                    }
                    if !check_css_urls_safe(&decoded_lower) {
                        return false;
                    }
                }
            }
        }
        i = j;
    }
    true
}

fn verify_image_magic(mime: &str, bytes: &[u8]) -> Result<(), String> {
    let valid = match mime {
        "image/png" => bytes.starts_with(b"\x89PNG\r\n\x1a\n"),
        "image/jpeg" => bytes.len() >= 3 && bytes[0] == 0xff && bytes[1] == 0xd8 && bytes[2] == 0xff,
        "image/webp" => bytes.len() >= 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP",
        "image/gif" => bytes.starts_with(b"GIF87a") || bytes.starts_with(b"GIF89a"),
        "image/bmp" => bytes.len() >= 14 && bytes.starts_with(b"BM") && &bytes[6..10] == b"\x00\x00\x00\x00",
        "image/x-icon" => bytes.starts_with(&[0, 0, 1, 0]) || bytes.starts_with(&[0, 0, 2, 0]),
        "image/svg+xml" => is_safe_static_svg(bytes),
        _ => false,
    };
    if !valid {
        return Err("image content does not match format or contains unsafe content".into());
    }
    Ok(())
}

fn read_local_image_data_url_sync(raw: &str) -> Result<String, String> {
    use std::io::Read as _;

    if Path::new(raw)
        .components()
        .any(|c| matches!(c, Component::ParentDir))
    {
        return Err("image path must not contain '..' traversal".into());
    }
    let canonical = validate_open_local_path(raw)?;
    let mime = image_mime_for_path(&canonical)
        .ok_or_else(|| "unsupported image format".to_owned())?;

    let mut open_opts = std::fs::OpenOptions::new();
    open_opts.read(true);
    #[cfg(unix)]
    open_opts.custom_flags(libc::O_NONBLOCK | libc::O_NOFOLLOW);

    let file = open_opts.open(&canonical).map_err(|e| e.to_string())?;
    let meta = file.metadata().map_err(|e| e.to_string())?;
    if !meta.is_file() {
        return Err("image path must point to a regular file".into());
    }
    if meta.len() == 0 {
        return Err("image file is empty".into());
    }
    if meta.len() > MAX_LOCAL_IMAGE_BYTES {
        return Err("image file exceeds 20 MiB preview limit".into());
    }

    let header_cap = (meta.len() as usize).min(IMAGE_HEADER_SNIFF_BYTES as usize);
    let mut bytes = Vec::with_capacity(header_cap);
    let mut reader = file.take(MAX_LOCAL_IMAGE_BYTES + 1);
    reader
        .by_ref()
        .take(IMAGE_HEADER_SNIFF_BYTES)
        .read_to_end(&mut bytes)
        .map_err(|e| e.to_string())?;
    if bytes.is_empty() {
        return Err("image file is empty".into());
    }
    if mime != "image/svg+xml" {
        verify_image_magic(mime, &bytes)?;
        check_image_pixel_budget(mime, &bytes, false)?;
    }

    let remaining_cap = (meta.len() as usize)
        .min(MAX_LOCAL_IMAGE_BYTES as usize)
        .saturating_sub(bytes.len());
    if remaining_cap > 0 {
        bytes.reserve(remaining_cap);
    }
    reader.read_to_end(&mut bytes).map_err(|e| e.to_string())?;
    if bytes.len() as u64 > MAX_LOCAL_IMAGE_BYTES {
        return Err("image file exceeds 20 MiB preview limit".into());
    }
    if mime == "image/svg+xml" {
        verify_image_magic(mime, &bytes)?;
    } else {
        check_image_pixel_budget(mime, &bytes, true)?;
    }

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
        let picked = nsh_core::file_dialog::FileDialog::new().open_files().await?;
        let paths: Vec<String> = picked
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

    /// Safely resolves and opens `~/.pi/agent/drone/logs` in the native file manager.
    pub async fn open_logs_dir() -> Result<bool, String> {
        #[cfg(windows)]
        let home = std::env::var("USERPROFILE").map_err(|_| "USERPROFILE is not set".to_owned())?;
        #[cfg(not(windows))]
        let home = std::env::var("HOME").map_err(|_| "HOME is not set".to_owned())?;
        let logs_dir = ensure_drone_logs_dir(&resolve_drone_logs_dir_from_home(&home)?)?;
        open_path(logs_dir).await?;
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

    /// Detects whether a Shift key is currently held (macOS CoreGraphics / Windows User32).
    pub fn is_shift_key_held() -> bool {
        crate::safe_mode::is_shift_key_held()
    }

    /// Returns the latched startup Safe Mode status JSON (`{"active":bool,"reason":...}`).
    pub fn safe_mode_status() -> String {
        let (active, reason) = crate::safe_mode::startup_safe_mode_status();
        serde_json::json!({ "active": active, "reason": reason }).to_string()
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
        let mut png_bytes = Vec::with_capacity(33);
        png_bytes.extend_from_slice(b"\x89PNG\r\n\x1a\n");
        png_bytes.extend_from_slice(&13u32.to_be_bytes());
        png_bytes.extend_from_slice(b"IHDR");
        png_bytes.extend_from_slice(&16u32.to_be_bytes());
        png_bytes.extend_from_slice(&16u32.to_be_bytes());
        png_bytes.extend_from_slice(&[8, 6, 0, 0, 0, 0, 0, 0, 0]);
        std::fs::write(&png, &png_bytes).unwrap();
        let data_url =
            read_local_image_data_url_sync(png.to_str().unwrap()).expect("valid png data url");
        assert!(data_url.starts_with("data:image/png;base64,"));
        let decoded = BASE64_STANDARD
            .decode(data_url.trim_start_matches("data:image/png;base64,"))
            .unwrap();
        assert_eq!(decoded, png_bytes);

        let jpg = dir.join("photo.JPEG");
        let jpg_bytes = [
            0xff, 0xd8, 0xff, 0xc0, 0x00, 0x0b, 0x08, 0x00, 0x10, 0x00, 0x10, 0x03, 0x01, 0x11,
            0x00,
        ];
        std::fs::write(&jpg, jpg_bytes).unwrap();
        let jpg_url =
            read_local_image_data_url_sync(jpg.to_str().unwrap()).expect("valid jpeg data url");
        assert!(jpg_url.starts_with("data:image/jpeg;base64,"));

        let txt = dir.join("notes.txt");
        std::fs::write(&txt, b"plain text").unwrap();
        assert!(read_local_image_data_url_sync(txt.to_str().unwrap()).is_err());
        assert!(read_local_image_data_url_sync("relative/plot.png").is_err());

        // Reject spoofed magic bytes (text disguised as .png)
        let spoofed = dir.join("secret.png");
        std::fs::write(&spoofed, b"{\"apiKey\":\"sk-secret\"}").unwrap();
        assert!(read_local_image_data_url_sync(spoofed.to_str().unwrap()).is_err());

        // Reject '..' traversal segments
        let traversal = format!("{}/../{}", dir.display(), "plot.png");
        assert!(read_local_image_data_url_sync(&traversal).is_err());

        // Reject symlink extension spoofing (secret.png -> notes.txt) and FIFO without hanging
        #[cfg(unix)]
        {
            let link_spoof = dir.join("leak.png");
            std::os::unix::fs::symlink(&txt, &link_spoof).unwrap();
            assert!(read_local_image_data_url_sync(link_spoof.to_str().unwrap()).is_err());

            let fifo = dir.join("pipe.png");
            let fifo_c = std::ffi::CString::new(fifo.to_str().unwrap()).unwrap();
            let rc = unsafe { libc::mkfifo(fifo_c.as_ptr(), 0o600) };
            assert_eq!(rc, 0, "mkfifo should succeed");
            assert!(read_local_image_data_url_sync(fifo.to_str().unwrap()).is_err());
        }

        // Static SVG is accepted while active/external/XXE SVGs are rejected
        let safe_svg = dir.join("chart.svg");
        std::fs::write(
            &safe_svg,
            b"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 10 10\"><circle cx=\"5\" cy=\"5\" r=\"4\"/></svg>",
        )
        .unwrap();
        assert!(
            read_local_image_data_url_sync(safe_svg.to_str().unwrap())
                .expect("safe static svg")
                .starts_with("data:image/svg+xml;base64,")
        );

        for (name, payload) in [
            ("xss_script.svg", "<svg><script>alert(1)</script></svg>"),
            ("xss_event.svg", "<svg onload=\"alert(1)\"><rect/></svg>"),
            ("xss_event_space.svg", "<svg onclick = \"alert(1)\"><rect/></svg>"),
            ("xss_foreign.svg", "<svg><foreignObject><body/></foreignObject></svg>"),
            ("xss_xxe.svg", "<!DOCTYPE svg [<!ENTITY x SYSTEM \"file:///etc/passwd\">]><svg>&x;</svg>"),
            ("xss_ext.svg", "<svg><image href=\"https://evil.test/track.png\"/></svg>"),
            ("xss_anim.svg", "<svg><animate attributeName=\"href\" values=\"javascript:alert(1)\"/></svg>"),
            ("xss_ns_script.svg", "<svg xmlns=\"http://www.w3.org/2000/svg\" xmlns:s=\"http://www.w3.org/2000/svg\"><s:script>/* active */</s:script></svg>"),
            ("xss_ns_foreign.svg", "<svg xmlns:s=\"http://www.w3.org/2000/svg\"><s:foreignObject><div/></s:foreignObject></svg>"),
            ("xss_ns_anim.svg", "<svg xmlns:s=\"http://www.w3.org/2000/svg\"><s:animate attributeName=\"x\" to=\"1\"/></svg>"),
            ("xss_ns_iframe.svg", "<svg xmlns:x=\"http://www.w3.org/1999/xhtml\"><x:iframe src=\"https://evil.test\"/></svg>"),
            ("xss_href_space.svg", "<svg xmlns=\"http://www.w3.org/2000/svg\"><image href = \"https://evil.test/track.png\"/></svg>"),
            ("xss_entity_js.svg", "<svg xmlns=\"http://www.w3.org/2000/svg\"><a xlink:href = \"&#x6a;avascript:void(0)\"><rect/></a></svg>"),
            ("xss_style_tag.svg", "<svg xmlns=\"http://www.w3.org/2000/svg\"><style>@\\69 mport \"https://evil.test/x.css\";</style><rect/></svg>"),
            ("xss_style_escape.svg", "<svg xmlns=\"http://www.w3.org/2000/svg\"><rect style=\"background: u\\72 l(https://evil.test/bg.png)\"/></svg>"),
            ("xss_fill_url.svg", "<svg xmlns=\"http://www.w3.org/2000/svg\"><rect fill=\"url (https://evil.test/a.svg#x)\"/></svg>"),
            ("xss_style_long_zero_entity.svg", "<svg xmlns=\"http://www.w3.org/2000/svg\"><rect style=\"background: &#x000000000000000075;rl(https://evil.example/bg.png)\"/></svg>"),
            ("xss_fill_long_zero_entity.svg", "<svg xmlns=\"http://www.w3.org/2000/svg\"><rect fill=\"&#x000000000000000075;rl(https://evil.example/a.svg#x)\"/></svg>"),
            ("xss_style_malformed_entity.svg", "<svg xmlns=\"http://www.w3.org/2000/svg\"><rect style=\"background: &#xD800;rl(https://evil.example/bg.png)\"/></svg>"),
            ("xss_fill_malformed_entity.svg", "<svg xmlns=\"http://www.w3.org/2000/svg\"><rect fill=\"&#x99999999999;rl(https://evil.example/a.svg#x)\"/></svg>"),
        ] {
            let bad_svg = dir.join(name);
            std::fs::write(&bad_svg, payload.as_bytes()).unwrap();
            assert!(
                read_local_image_data_url_sync(bad_svg.to_str().unwrap()).is_err(),
                "expected {name} to be rejected"
            );
        }

        // Reject 2-byte fake BMP and headerless 14-byte BMP while accepting valid BITMAPINFOHEADER BMP
        let fake_bmp = dir.join("fake.bmp");
        std::fs::write(&fake_bmp, b"BM").unwrap();
        assert!(read_local_image_data_url_sync(fake_bmp.to_str().unwrap()).is_err());

        let truncated_bmp = dir.join("trunc.bmp");
        let mut trunc_bmp_bytes = vec![0u8; 14];
        trunc_bmp_bytes[0] = b'B';
        trunc_bmp_bytes[1] = b'M';
        std::fs::write(&truncated_bmp, &trunc_bmp_bytes).unwrap();
        assert!(read_local_image_data_url_sync(truncated_bmp.to_str().unwrap()).is_err());

        let valid_bmp = dir.join("ok.bmp");
        let mut bmp_bytes = vec![0u8; 54];
        bmp_bytes[0] = b'B';
        bmp_bytes[1] = b'M';
        bmp_bytes[14..18].copy_from_slice(&40u32.to_le_bytes());
        bmp_bytes[18..22].copy_from_slice(&64i32.to_le_bytes());
        bmp_bytes[22..26].copy_from_slice(&(-64i32).to_le_bytes());
        std::fs::write(&valid_bmp, &bmp_bytes).unwrap();
        assert!(
            read_local_image_data_url_sync(valid_bmp.to_str().unwrap())
                .expect("valid bmp")
                .starts_with("data:image/bmp;base64,")
        );

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn read_image_data_url_enforces_decode_pixel_limit_before_full_decode() {
        let dir = std::env::temp_dir().join(format!("drone-img-pixels-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();

        let make_png_header = |w: u32, h: u32| -> Vec<u8> {
            let mut buf = Vec::with_capacity(33);
            buf.extend_from_slice(b"\x89PNG\r\n\x1a\n");
            buf.extend_from_slice(&13u32.to_be_bytes());
            buf.extend_from_slice(b"IHDR");
            buf.extend_from_slice(&w.to_be_bytes());
            buf.extend_from_slice(&h.to_be_bytes());
            buf.extend_from_slice(&[8, 6, 0, 0, 0, 0, 0, 0, 0]);
            buf
        };

        let make_jpeg_sof0 = |w: u16, h: u16| -> Vec<u8> {
            let mut buf = vec![0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00];
            buf.extend_from_slice(&[0xff, 0xc0, 0x00, 0x0b, 0x08]);
            buf.extend_from_slice(&h.to_be_bytes());
            buf.extend_from_slice(&w.to_be_bytes());
            buf.extend_from_slice(&[0x03, 0x01, 0x11, 0x00]);
            buf
        };

        let make_webp_vp8x = |w: u32, h: u32| -> Vec<u8> {
            let mut buf = Vec::with_capacity(30);
            buf.extend_from_slice(b"RIFF");
            buf.extend_from_slice(&22u32.to_le_bytes());
            buf.extend_from_slice(b"WEBP");
            buf.extend_from_slice(b"VP8X");
            buf.extend_from_slice(&10u32.to_le_bytes());
            buf.extend_from_slice(&[0u8; 4]);
            let wm1 = w - 1;
            let hm1 = h - 1;
            buf.extend_from_slice(&[(wm1 & 0xff) as u8, ((wm1 >> 8) & 0xff) as u8, ((wm1 >> 16) & 0xff) as u8]);
            buf.extend_from_slice(&[(hm1 & 0xff) as u8, ((hm1 >> 8) & 0xff) as u8, ((hm1 >> 16) & 0xff) as u8]);
            buf
        };

        let make_gif = |w: u16, h: u16| -> Vec<u8> {
            let mut buf = Vec::with_capacity(13);
            buf.extend_from_slice(b"GIF89a");
            buf.extend_from_slice(&w.to_le_bytes());
            buf.extend_from_slice(&h.to_le_bytes());
            buf.extend_from_slice(&[0, 0, 0]);
            buf
        };

        // 1. Normal images & exact 48MP boundary (8000x6000) pass
        let ok_png = dir.join("ok_48mp.png");
        std::fs::write(&ok_png, make_png_header(8000, 6000)).unwrap();
        assert!(
            read_local_image_data_url_sync(ok_png.to_str().unwrap())
                .expect("48MP boundary PNG should pass")
                .starts_with("data:image/png;base64,")
        );

        let ok_jpg = dir.join("ok.jpg");
        std::fs::write(&ok_jpg, make_jpeg_sof0(4032, 3024)).unwrap();
        assert!(read_local_image_data_url_sync(ok_jpg.to_str().unwrap()).is_ok());

        let ok_webp = dir.join("ok.webp");
        std::fs::write(&ok_webp, make_webp_vp8x(2400, 1600)).unwrap();
        assert!(read_local_image_data_url_sync(ok_webp.to_str().unwrap()).is_ok());

        let ok_gif = dir.join("ok.gif");
        std::fs::write(&ok_gif, make_gif(1200, 900)).unwrap();
        assert!(read_local_image_data_url_sync(ok_gif.to_str().unwrap()).is_ok());

        // 2. Forged 16000x16000 PNG pixel bomb (256MP) is rejected with IMAGE_TOO_LARGE_PIXELS
        let bomb_png = dir.join("bomb_16k.png");
        std::fs::write(&bomb_png, make_png_header(16_000, 16_000)).unwrap();
        let err = read_local_image_data_url_sync(bomb_png.to_str().unwrap())
            .expect_err("16000x16000 PNG bomb must be rejected");
        assert!(err.contains("IMAGE_TOO_LARGE_PIXELS"), "unexpected err: {err}");

        // 3. Over-limit JPEG, WebP, and GIF headers are also rejected
        let bomb_jpg = dir.join("bomb.jpg");
        std::fs::write(&bomb_jpg, make_jpeg_sof0(8001, 6000)).unwrap();
        let err = read_local_image_data_url_sync(bomb_jpg.to_str().unwrap())
            .expect_err("8001x6000 JPEG must be rejected");
        assert!(err.contains("IMAGE_TOO_LARGE_PIXELS"), "unexpected err: {err}");

        let bomb_webp = dir.join("bomb.webp");
        std::fs::write(&bomb_webp, make_webp_vp8x(10_000, 6_000)).unwrap();
        let err = read_local_image_data_url_sync(bomb_webp.to_str().unwrap())
            .expect_err("10000x6000 WebP must be rejected");
        assert!(err.contains("IMAGE_TOO_LARGE_PIXELS"), "unexpected err: {err}");

        let bomb_gif = dir.join("bomb.gif");
        std::fs::write(&bomb_gif, make_gif(10_000, 5_000)).unwrap();
        let err = read_local_image_data_url_sync(bomb_gif.to_str().unwrap())
            .expect_err("10000x5000 GIF must be rejected");
        assert!(err.contains("IMAGE_TOO_LARGE_PIXELS"), "unexpected err: {err}");

        // 4. BMP pixel bombs (BITMAPINFOHEADER positive & negative top-down height) are rejected
        let make_bmp_v3 = |w: i32, h: i32| -> Vec<u8> {
            let mut buf = vec![0u8; 54];
            buf[0] = b'B';
            buf[1] = b'M';
            buf[14..18].copy_from_slice(&40u32.to_le_bytes());
            buf[18..22].copy_from_slice(&w.to_le_bytes());
            buf[22..26].copy_from_slice(&h.to_le_bytes());
            buf
        };
        let bomb_bmp = dir.join("bomb.bmp");
        std::fs::write(&bomb_bmp, make_bmp_v3(20_000, -20_000)).unwrap();
        let err = read_local_image_data_url_sync(bomb_bmp.to_str().unwrap())
            .expect_err("20000x20000 BMP bomb must be rejected");
        assert!(err.contains("IMAGE_TOO_LARGE_PIXELS"), "unexpected err: {err}");

        // 5. JPEG with 0xFF 0x00 byte stuffing before SOF0 is parsed and rejected when > 48MP
        let stuffed_jpg = dir.join("stuffed.jpg");
        let mut stuffed = vec![0xff, 0xd8, 0xff, 0x00, 0x00, 0x10, 0xff, 0xc0, 0x00, 0x0b, 0x08];
        stuffed.extend_from_slice(&6000u16.to_be_bytes());
        stuffed.extend_from_slice(&9000u16.to_be_bytes());
        stuffed.extend_from_slice(&[0x03, 0x01, 0x11, 0x00]);
        std::fs::write(&stuffed_jpg, &stuffed).unwrap();
        let err = read_local_image_data_url_sync(stuffed_jpg.to_str().unwrap())
            .expect_err("stuffed 9000x6000 JPEG must be rejected");
        assert!(err.contains("IMAGE_TOO_LARGE_PIXELS"), "unexpected err: {err}");

        // 6. JPEG DNL (height == 0) fails closed instead of bypassing pixel budget
        let dnl_jpg = dir.join("dnl.jpg");
        std::fs::write(&dnl_jpg, make_jpeg_sof0(4000, 0)).unwrap();
        let err = read_local_image_data_url_sync(dnl_jpg.to_str().unwrap())
            .expect_err("DNL JPEG with height=0 must fail closed");
        assert!(err.contains("IMAGE_DIMENSIONS_UNREADABLE"), "unexpected err: {err}");

        // 7. Single-edge limit (16,384px) rejects ultra-wide/tall strips even when total pixels < 48MP
        let ok_edge_png = dir.join("ok_edge.png");
        std::fs::write(&ok_edge_png, make_png_header(MAX_DECODE_DIMENSION_PX, 100)).unwrap();
        assert!(read_local_image_data_url_sync(ok_edge_png.to_str().unwrap()).is_ok());

        let wide_strip_png = dir.join("wide_strip.png");
        std::fs::write(&wide_strip_png, make_png_header(MAX_DECODE_DIMENSION_PX + 1, 100)).unwrap();
        let err = read_local_image_data_url_sync(wide_strip_png.to_str().unwrap())
            .expect_err("16385x100 PNG must be rejected by single-edge limit");
        assert!(err.contains("IMAGE_TOO_LARGE_PIXELS"), "unexpected err: {err}");

        let tall_strip_png = dir.join("tall_strip.png");
        std::fs::write(&tall_strip_png, make_png_header(100, MAX_DECODE_DIMENSION_PX + 1)).unwrap();
        let err = read_local_image_data_url_sync(tall_strip_png.to_str().unwrap())
            .expect_err("100x16385 PNG must be rejected by single-edge limit");
        assert!(err.contains("IMAGE_TOO_LARGE_PIXELS"), "unexpected err: {err}");

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn resolve_drone_logs_dir_validates_home_and_creates_safe_dir() {
        assert!(resolve_drone_logs_dir_from_home("").is_err());
        assert!(resolve_drone_logs_dir_from_home("relative/home").is_err());
        assert!(resolve_drone_logs_dir_from_home("/tmp/../etc").is_err());
        assert!(resolve_drone_logs_dir_from_home("/tmp/bad\0home").is_err());
        assert_eq!(
            strip_windows_verbatim_prefix(Path::new(r"\\?\C:\Users\alice\.pi\agent\drone\logs")),
            PathBuf::from(r"C:\Users\alice\.pi\agent\drone\logs")
        );

        let dir = std::env::temp_dir().join(format!("drone-logs-home-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let resolved = resolve_drone_logs_dir_from_home(dir.to_str().unwrap()).expect("valid home");
        assert!(resolved.ends_with(Path::new(".pi").join("agent").join("drone").join("logs")));
        let ensured = ensure_drone_logs_dir(&resolved).expect("ensured logs dir");
        assert!(ensured.is_dir());

        #[cfg(unix)]
        {
            let link_home = std::env::temp_dir().join(format!("drone-logs-sym-{}", std::process::id()));
            let outside = link_home.join("outside");
            let drone_parent = link_home.join(".pi/agent/drone");
            std::fs::create_dir_all(&outside).unwrap();
            std::fs::create_dir_all(&drone_parent).unwrap();
            std::os::unix::fs::symlink(&outside, drone_parent.join("logs")).unwrap();
            let sym_logs = resolve_drone_logs_dir_from_home(link_home.to_str().unwrap()).unwrap();
            assert!(ensure_drone_logs_dir(&sym_logs).is_err());
            let _ = std::fs::remove_dir_all(&link_home);
        }

        let _ = std::fs::remove_dir_all(&dir);
    }
}
