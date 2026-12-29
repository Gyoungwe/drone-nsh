use serde::Deserialize;
use sha2::{Digest, Sha256};
use std::ffi::{OsStr, OsString};
use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};

const CLI: &str = "packages/backend/src/nsh-host/cli.ts";
const REGISTER: &str = "node_modules/jiti/lib/jiti-register.mjs";
pub(crate) const PACKAGED_ENTRY: &str = "nsh-host.mjs";
const HOST_MANIFEST_FILE: &str = "host-manifest.json";

static HOT_SLOT_BYPASSED: AtomicBool = AtomicBool::new(false);

pub(crate) struct SpawnedHost {
    pub child: std::process::Child,
    pub guards: Vec<fs::File>,
    pub used_hot_slot: bool,
}

pub(crate) fn mark_hot_slot_failed() {
    if !HOT_SLOT_BYPASSED.swap(true, Ordering::AcqRel) {
        eprintln!(
            "[drone-nsh] hot-slot marked failed; subsequent launches will fall back to bundled host"
        );
        #[cfg(not(test))]
        crate::hot_slot::rollback_active_hot_slot();
    }
}

pub(crate) fn is_hot_slot_bypassed() -> bool {
    HOT_SLOT_BYPASSED.load(Ordering::Acquire)
}

#[cfg(test)]
pub(crate) static HOT_SLOT_TEST_LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());

#[cfg(test)]
pub(crate) fn reset_hot_slot_bypassed_for_test() {
    HOT_SLOT_BYPASSED.store(false, Ordering::SeqCst);
}

/// Upper bound for streaming SHA-256 of the bundled host entry (64 MiB).
const MAX_HOST_ENTRY_BYTES: u64 = 64 * 1024 * 1024;
/// Upper bound for reading optional `host-manifest.json` (1 MiB).
const MAX_MANIFEST_BYTES: u64 = 1024 * 1024;

const UNIX_ENV_ALLOWLIST: &[&str] = &["HOME", "LANG", "LC_ALL", "TMPDIR"];
const WINDOWS_ENV_ALLOWLIST: &[&str] = &[
    "USERPROFILE",
    "APPDATA",
    "LOCALAPPDATA",
    "TEMP",
    "TMP",
    "SystemRoot",
    "ComSpec",
    "HOMEDRIVE",
    "HOMEPATH",
    "PATHEXT",
];

// Review together with packages/backend/src/nsh-host/hardening.ts on host updates.
const DEV_MANIFEST: [(&str, &str); 2] = [
    (
        CLI,
        "2f653e8d3a2d2537217806afca7d393eb0b58f9a9e80734d25c6c3e8663494ac",
    ),
    (
        REGISTER,
        "11e95e8927697942853bc80599c990c000be9a0000156043d5fe920e1f9dabfc",
    ),
];

#[derive(Debug, Clone, PartialEq, Eq)]
struct PortableLayout {
    node: PathBuf,
    host_dir: PathBuf,
    entry: PathBuf,
    app_exec_path: PathBuf,
    ui_dir: Option<PathBuf>,
}

#[derive(Debug, Deserialize)]
struct HostManifest {
    entry: Option<String>,
    #[serde(rename = "entrySha256")]
    entry_sha256: String,
}

pub(crate) fn is_valid_sha256_hex(value: &str) -> bool {
    value.len() == 64 && value.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'))
}

fn constant_time_eq(a: &[u8], b: &[u8]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    let mut diff = 0u8;
    for (&x, &y) in a.iter().zip(b.iter()) {
        diff |= x ^ y;
    }
    diff == 0
}

fn strip_windows_verbatim_ref(path: &Path) -> &Path {
    if let Some(s) = path.to_str() {
        if let Some(rest) = s.strip_prefix(r"\\?\") {
            if !rest.get(..4).is_some_and(|p| p.eq_ignore_ascii_case(r"UNC\")) {
                return Path::new(rest);
            }
        }
    }
    path
}

// canonicalize adds the verbatim prefix on Windows. Compare the actual
// destination as well as checking the names inside the installation.
pub(crate) fn same_location(expected: &Path, actual: &Path) -> bool {
    expected == actual
        || (cfg!(windows)
            && strip_windows_verbatim_ref(expected) == strip_windows_verbatim_ref(actual))
}

pub(crate) fn open_readonly_locked(path: &Path) -> Result<fs::File, String> {
    let mut options = fs::OpenOptions::new();
    options.read(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        // Refuse symlink races and prevent blocking forever if swapped with a FIFO.
        options.custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK);
    }
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        // Keep these handles through startup. Allow readers, deny writes and deletion.
        options.share_mode(1);
    }
    options
        .open(path)
        .map_err(|_| format!("Cannot open host file: {}", path.display()))
}

#[cfg(unix)]
pub(crate) fn same_inode(a: &fs::Metadata, b: &fs::Metadata) -> bool {
    use std::os::unix::fs::MetadataExt;
    a.dev() == b.dev() && a.ino() == b.ino()
}

#[cfg(not(unix))]
pub(crate) fn same_inode(_a: &fs::Metadata, _b: &fs::Metadata) -> bool {
    true
}

fn open_and_hash_regular_file(
    path: &Path,
    max_bytes: u64,
    label: &str,
) -> Result<(fs::File, String), String> {
    let meta = fs::symlink_metadata(path)
        .map_err(|_| format!("Missing host file: {label}"))?;
    if meta.file_type().is_symlink() || !meta.file_type().is_file() {
        return Err(format!(
            "Refusing symlink or non-regular host file: {label}"
        ));
    }
    if meta.len() > max_bytes {
        return Err(format!(
            "Host file exceeds size limit ({} > {max_bytes}): {label}",
            meta.len()
        ));
    }
    let canonical = path
        .canonicalize()
        .map_err(|_| format!("Invalid host file: {label}"))?;
    if !same_location(path, &canonical) {
        return Err(format!("Redirected host file: {label}"));
    }

    let mut file = open_readonly_locked(path)?;

    // Re-check after opening to narrow TOCTOU symlink swaps.
    let after_meta = fs::symlink_metadata(path)
        .map_err(|_| format!("Missing host file: {label}"))?;
    if after_meta.file_type().is_symlink() || !after_meta.file_type().is_file() {
        return Err(format!(
            "Refusing symlink or non-regular host file: {label}"
        ));
    }
    let after_canonical = path
        .canonicalize()
        .map_err(|_| format!("Redirected host file: {label}"))?;
    if !same_location(path, &after_canonical) {
        return Err(format!("Redirected host file: {label}"));
    }
    let handle_meta = file
        .metadata()
        .map_err(|_| format!("Cannot inspect host file: {label}"))?;
    if !handle_meta.is_file() || !same_inode(&meta, &handle_meta) || !same_inode(&after_meta, &handle_meta) {
        return Err(format!("Refusing non-regular or replaced host file: {label}"));
    }

    let mut hash = Sha256::new();
    let mut block = [0u8; 8192];
    let mut total_read = 0u64;
    loop {
        let count = file
            .read(&mut block)
            .map_err(|_| format!("Cannot read host file: {label}"))?;
        if count == 0 {
            break;
        }
        total_read = total_read
            .checked_add(count as u64)
            .ok_or_else(|| format!("Host file size overflow: {label}"))?;
        if total_read > max_bytes {
            return Err(format!(
                "Host file exceeds size limit ({total_read} > {max_bytes}): {label}"
            ));
        }
        hash.update(&block[..count]);
    }
    let digest: String = hash.finalize().iter().map(|b| format!("{b:02x}")).collect();
    Ok((file, digest))
}

fn verify_host_manifest_if_present(
    host_dir: &Path,
    expected_sha256: &str,
) -> Result<Option<fs::File>, String> {
    let manifest_path = host_dir.join(HOST_MANIFEST_FILE);
    let meta = match fs::symlink_metadata(&manifest_path) {
        Ok(m) => m,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(_) => return Err(format!("Cannot inspect {HOST_MANIFEST_FILE}")),
    };
    if meta.file_type().is_symlink() || !meta.file_type().is_file() {
        return Err(format!(
            "Refusing symlink or non-regular {HOST_MANIFEST_FILE}"
        ));
    }
    if meta.len() > MAX_MANIFEST_BYTES {
        return Err(format!(
            "{HOST_MANIFEST_FILE} exceeds maximum allowed size"
        ));
    }
    let canonical = manifest_path
        .canonicalize()
        .map_err(|_| format!("Invalid {HOST_MANIFEST_FILE}"))?;
    if !same_location(&manifest_path, &canonical) {
        return Err(format!("Redirected {HOST_MANIFEST_FILE}"));
    }

    let mut file = open_readonly_locked(&manifest_path)?;
    let handle_meta = file
        .metadata()
        .map_err(|_| format!("Cannot inspect {HOST_MANIFEST_FILE}"))?;
    if !handle_meta.is_file() || !same_inode(&meta, &handle_meta) {
        return Err(format!(
            "Refusing non-regular or replaced {HOST_MANIFEST_FILE}"
        ));
    }
    let mut raw = Vec::new();
    file.by_ref()
        .take(MAX_MANIFEST_BYTES + 1)
        .read_to_end(&mut raw)
        .map_err(|_| format!("Cannot read {HOST_MANIFEST_FILE}"))?;
    if raw.len() as u64 > MAX_MANIFEST_BYTES {
        return Err(format!(
            "{HOST_MANIFEST_FILE} exceeds maximum allowed size"
        ));
    }
    let manifest: HostManifest = serde_json::from_slice(&raw).map_err(|_| {
        format!("Invalid {HOST_MANIFEST_FILE}: missing or malformed entrySha256")
    })?;
    if let Some(entry_name) = manifest.entry.as_deref() {
        if entry_name != PACKAGED_ENTRY {
            return Err(format!(
                "Unexpected entry in {HOST_MANIFEST_FILE}: {entry_name}"
            ));
        }
    }
    if !is_valid_sha256_hex(&manifest.entry_sha256) {
        return Err(format!(
            "Malformed entrySha256 in {HOST_MANIFEST_FILE} (expected 64 lowercase hex chars)"
        ));
    }
    if !constant_time_eq(manifest.entry_sha256.as_bytes(), expected_sha256.as_bytes()) {
        return Err(
            "Host manifest entrySha256 mismatch (refusing to spawn / host-manifest.json 校验不一致，已拒绝启动)"
                .into(),
        );
    }
    Ok(Some(file))
}

pub(crate) fn verify_packaged_entry(
    host_dir: &Path,
    entry: &Path,
    expected_sha256: Option<&str>,
) -> Result<(Vec<fs::File>, String), String> {
    let expected = expected_sha256.map(str::trim).unwrap_or("");
    if expected.is_empty() {
        return Err(
            "Packaged host launch blocked: missing compile-time DRONE_NSH_HOST_SHA256 / 缺少编译期注入的 DRONE_NSH_HOST_SHA256，已拒绝启动"
                .into(),
        );
    }
    if !is_valid_sha256_hex(expected) {
        return Err(
            "Packaged host launch blocked: malformed DRONE_NSH_HOST_SHA256 (expected 64 lowercase hex chars) / DRONE_NSH_HOST_SHA256 格式非法，已拒绝启动"
                .into(),
        );
    }

    let dir_meta = fs::symlink_metadata(host_dir)
        .map_err(|_| "Missing packaged host directory / 便携宿主目录不存在")?;
    if dir_meta.file_type().is_symlink() || !dir_meta.file_type().is_dir() {
        return Err("Refusing symlink or non-directory packaged host directory".into());
    }

    let (entry_file, actual_digest) =
        open_and_hash_regular_file(entry, MAX_HOST_ENTRY_BYTES, PACKAGED_ENTRY)?;
    if !constant_time_eq(actual_digest.as_bytes(), expected.as_bytes()) {
        return Err(
            "Packaged host SHA-256 mismatch for nsh-host.mjs (refusing to spawn / 入口脚本 SHA-256 不匹配，已拒绝启动)"
                .into(),
        );
    }

    let mut guards = vec![entry_file];
    if let Some(manifest_file) = verify_host_manifest_if_present(host_dir, expected)? {
        guards.push(manifest_file);
    }
    Ok((guards, actual_digest))
}

fn verify_packaged_node(node: &Path, os: &str) -> Result<PathBuf, String> {
    let meta = fs::symlink_metadata(node)
        .map_err(|_| "Missing packaged Node runtime / 缺少便携 Node 运行时")?;
    if meta.file_type().is_symlink() || !meta.file_type().is_file() {
        return Err("Refusing symlink or non-regular packaged Node runtime".into());
    }
    if os == "windows" {
        let is_exe = node
            .extension()
            .and_then(OsStr::to_str)
            .is_some_and(|ext| ext.eq_ignore_ascii_case("exe"));
        if !is_exe {
            return Err("Invalid packaged Windows Node executable".into());
        }
    }
    let canonical = node
        .canonicalize()
        .map_err(|_| "Invalid packaged Node runtime")?;
    if !same_location(node, &canonical) || !canonical.is_file() {
        return Err("Redirected packaged Node runtime".into());
    }
    Ok(if os == "windows" {
        strip_windows_verbatim(canonical)
    } else {
        canonical
    })
}

pub(crate) fn resolve_packaged_ui_dir_candidate_for_os(exe_path: &Path, os: &str) -> Option<PathBuf> {
    let exe_dir = exe_path.parent()?;
    match os {
        "macos" => Some(exe_dir.parent()?.join("Resources").join("nsh")),
        "windows" | "linux" => Some(exe_dir.join("nsh")),
        _ => None,
    }
}

pub(crate) fn detect_packaged_ui_dir_for_os(exe_path: &Path, os: &str) -> Option<PathBuf> {
    let candidate = resolve_packaged_ui_dir_candidate_for_os(exe_path, os)?;
    let dir_meta = fs::symlink_metadata(&candidate).ok()?;
    if dir_meta.file_type().is_symlink() || !dir_meta.file_type().is_dir() {
        return None;
    }
    let bundle = candidate.join("bundle.nshc");
    let bundle_meta = fs::symlink_metadata(&bundle).ok()?;
    if bundle_meta.file_type().is_symlink() || !bundle_meta.file_type().is_file() {
        return None;
    }
    let canonical = candidate.canonicalize().ok()?;
    if !same_location(&candidate, &canonical) {
        return None;
    }
    let normalized = if os == "windows" || cfg!(windows) {
        strip_windows_verbatim(canonical)
    } else {
        canonical
    };
    Some(normalized)
}

pub(crate) fn normalize_exe_path(exe_path: &Path, os: &str) -> PathBuf {
    let canonical_exe = exe_path
        .canonicalize()
        .unwrap_or_else(|_| exe_path.to_path_buf());
    if os == "windows" {
        strip_windows_verbatim(canonical_exe)
    } else {
        canonical_exe
    }
}

#[cfg(not(test))]
pub(crate) fn resolve_current_packaged_ui_dir() -> Option<PathBuf> {
    let exe_path = std::env::current_exe().ok()?;
    let normalized_exe = normalize_exe_path(&exe_path, std::env::consts::OS);
    detect_packaged_ui_dir_for_os(&normalized_exe, std::env::consts::OS)
}

fn resolve_portable_layout_for_os(exe_path: &Path, os: &str) -> Option<PortableLayout> {
    let exe_dir = exe_path.parent()?;
    let resources = match os {
        "macos" => exe_dir.parent()?.join("Resources"),
        "windows" | "linux" => exe_dir.join("resources"),
        _ => return None,
    };
    let node = match os {
        "windows" => resources.join("runtime").join("node.exe"),
        _ => resources.join("runtime").join("node"),
    };
    let host_dir = resources.join("host");
    let entry = host_dir.join(PACKAGED_ENTRY);
    let ui_dir = detect_packaged_ui_dir_for_os(exe_path, os);
    Some(PortableLayout {
        node,
        host_dir,
        entry,
        app_exec_path: exe_path.to_path_buf(),
        ui_dir,
    })
}

pub(crate) fn strip_windows_verbatim(path: PathBuf) -> PathBuf {
    if let Some(s) = path.to_str() {
        if let Some(rest) = s.strip_prefix(r"\\?\") {
            if !rest.get(..4).is_some_and(|p| p.eq_ignore_ascii_case(r"UNC\")) {
                return PathBuf::from(rest);
            }
        }
    }
    path
}

fn detect_portable_layout(exe_path: &Path, os: &str) -> Result<Option<PortableLayout>, String> {
    let normalized_exe = normalize_exe_path(exe_path, os);
    let Some(layout) = resolve_portable_layout_for_os(&normalized_exe, os) else {
        return Ok(None);
    };
    let node_present = fs::symlink_metadata(&layout.node).is_ok();
    let entry_present = fs::symlink_metadata(&layout.entry).is_ok();
    match (node_present, entry_present) {
        (true, true) => Ok(Some(layout)),
        (false, false) => Ok(None),
        (true, false) => Err(format!(
            "Incomplete portable bundle: missing {} / 便携包不完整，缺少入口脚本",
            layout.entry.display()
        )),
        (false, true) => Err(format!(
            "Incomplete portable bundle: missing {} / 便携包不完整，缺少 Node 运行时",
            layout.node.display()
        )),
    }
}

fn verify_dev_manifest(root: &Path, skip: bool) -> Result<Vec<fs::File>, String> {
    let mut guards = Vec::new();
    for (name, pin) in DEV_MANIFEST {
        let path = root.join(name);
        let meta = fs::symlink_metadata(&path)
            .map_err(|_| format!("Invalid host file: {name}"))?;
        if meta.file_type().is_symlink() || !meta.file_type().is_file() {
            return Err(format!("Invalid host file: {name}"));
        }
        let canonical = path
            .canonicalize()
            .map_err(|_| format!("Invalid host file: {name}"))?;
        if !same_location(&path, &canonical) {
            return Err(format!("Invalid host file: {name}"));
        }
        if !skip {
            let (file, digest) =
                open_and_hash_regular_file(&path, MAX_HOST_ENTRY_BYTES, name)?;
            if !constant_time_eq(digest.as_bytes(), pin.as_bytes()) {
                return Err(format!("Host SHA-256 mismatch: {name}"));
            }
            guards.push(file);
        }
    }
    Ok(guards)
}

const PINNED_WINDOWS_SYSTEM_ROOT: &str = r"C:\Windows";
const PINNED_WINDOWS_COMSPEC: &str = r"C:\Windows\System32\cmd.exe";
const DEFAULT_WINDOWS_PATHEXT: &str = ".COM;.EXE;.BAT;.CMD";

fn sanitize_windows_drive_path(value: &OsStr) -> Option<String> {
    let text = value.to_str()?.trim();
    let bytes = text.as_bytes();
    if bytes.len() < 3
        || !bytes[0].is_ascii_alphabetic()
        || bytes[1] != b':'
        || bytes[2] != b'\\'
        || text.starts_with(r"\\")
        || text[2..].contains(':')
        || bytes.iter().any(|b| *b < 0x20)
        || text.contains([';', '\n', '\r', '\0', '"', '*', '?', '<', '>', '|'])
    {
        return None;
    }
    if text
        .split(['\\', '/'])
        .any(|segment| segment == "..")
    {
        return None;
    }
    Some(text.trim_end_matches('\\').to_string())
}

fn sanitize_windows_pathext(value: &OsStr) -> Option<String> {
    let text = value.to_str()?.trim();
    if text.is_empty() || text.len() > 128 {
        return None;
    }
    let parts: Vec<&str> = text.split(';').filter(|p| !p.is_empty()).collect();
    if parts.is_empty() {
        return None;
    }
    for part in &parts {
        if !part.starts_with('.')
            || part.len() < 2
            || !part[1..].bytes().all(|b| b.is_ascii_alphanumeric())
        {
            return None;
        }
    }
    Some(parts.join(";"))
}

fn build_safe_path_for_os(os: &str, lookup: &impl Fn(&str) -> Option<OsString>) -> String {
    if os == "windows" {
        // Pin system directories to C:\Windows (verified by GetSystemWindowsDirectoryW in spawn()).
        // Never trust an inherited SystemRoot in PATH construction.
        let system_root = PINNED_WINDOWS_SYSTEM_ROOT;
        let mut parts = vec![
            format!(r"{system_root}\System32"),
            system_root.to_string(),
            format!(r"{system_root}\System32\Wbem"),
            format!(r"{system_root}\System32\WindowsPowerShell\v1.0"),
        ];
        if let Some(local_app_data) =
            lookup("LOCALAPPDATA").and_then(|v| sanitize_windows_drive_path(&v))
        {
            parts.push(format!(r"{local_app_data}\Programs\Antigravity\bin"));
            parts.push(format!(r"{local_app_data}\Programs\Antigravity"));
        }
        if let Some(user_profile) =
            lookup("USERPROFILE").and_then(|v| sanitize_windows_drive_path(&v))
        {
            parts.push(format!(r"{user_profile}\.local\bin"));
        }
        parts.join(";")
    } else {
        "/usr/bin:/bin:/usr/sbin:/sbin:/opt/homebrew/bin".to_string()
    }
}

fn apply_environment_for_os(
    cmd: &mut Command,
    os: &str,
    lookup: impl Fn(&str) -> Option<OsString>,
) {
    cmd.env_clear();
    let allowlist = if os == "windows" {
        WINDOWS_ENV_ALLOWLIST
    } else {
        UNIX_ENV_ALLOWLIST
    };
    for key in allowlist {
        if os == "windows" && (*key == "SystemRoot" || *key == "ComSpec") {
            continue;
        }
        if os == "windows" && *key == "PATHEXT" {
            let safe_ext = lookup("PATHEXT")
                .and_then(|v| sanitize_windows_pathext(&v))
                .unwrap_or_else(|| DEFAULT_WINDOWS_PATHEXT.to_string());
            cmd.env("PATHEXT", safe_ext);
            continue;
        }
        if let Some(value) = lookup(key) {
            cmd.env(key, value);
        }
    }
    if os == "windows" {
        cmd.env("SystemRoot", PINNED_WINDOWS_SYSTEM_ROOT);
        cmd.env("ComSpec", PINNED_WINDOWS_COMSPEC);
    }
    cmd.env("PATH", build_safe_path_for_os(os, &lookup));
}

fn configure_stdio(cmd: &mut Command) {
    apply_environment_for_os(cmd, std::env::consts::OS, |key| std::env::var_os(key));
    cmd.stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
}

fn validate_packaged_args(cmd: &Command, entry: &Path, safe_mode: bool) -> Result<(), String> {
    let ok = if safe_mode {
        cmd.get_args().eq([
            OsStr::new("--disable-sigusr1"),
            entry.as_os_str(),
            OsStr::new("--safe-mode"),
        ])
    } else {
        cmd.get_args()
            .eq([OsStr::new("--disable-sigusr1"), entry.as_os_str()])
    };
    if ok {
        Ok(())
    } else {
        Err("Unexpected packaged host arguments".into())
    }
}

fn validate_dev_args(
    cmd: &Command,
    preload: &str,
    cli: &Path,
    safe_mode: bool,
) -> Result<(), String> {
    let ok = if safe_mode {
        cmd.get_args().eq([
            OsStr::new("--disable-sigusr1"),
            OsStr::new("--import"),
            OsStr::new(preload),
            cli.as_os_str(),
            OsStr::new("--safe-mode"),
        ])
    } else {
        cmd.get_args().eq([
            OsStr::new("--disable-sigusr1"),
            OsStr::new("--import"),
            OsStr::new(preload),
            cli.as_os_str(),
        ])
    };
    if ok {
        Ok(())
    } else {
        Err("Unexpected host arguments".into())
    }
}

fn dev_installation() -> Result<PathBuf, String> {
    let root = match option_env!("DRONE_NSH_HOST_ROOT") {
        Some(path) => PathBuf::from(path),
        None if cfg!(debug_assertions) => Path::new(env!("CARGO_MANIFEST_DIR"))
            .ancestors()
            .nth(3)
            .ok_or("Missing workspace")?
            .join("Drone"),
        None => {
            return Err(
                "Release build requires packaged portable host bundle / 发布版本禁止开发模式回退"
                    .into(),
            )
        }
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

// Use a file URL for Windows drive letters; canonical absolute path on POSIX.
// Matches Drone packages/backend/src/nsh-host/hardening.ts assertSecureNodeRuntime().
fn dev_paths(root: &Path) -> Result<(String, PathBuf), String> {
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

fn resolve_dev_node() -> Result<PathBuf, String> {
    let configured = option_env!("DRONE_NSH_NODE");
    let node_str = match configured {
        Some(path) if !path.trim().is_empty() => path,
        _ => match std::env::consts::OS {
            "macos" => "/opt/homebrew/bin/node",
            "linux" => "/usr/bin/node",
            "windows" => r"C:\Program Files\nodejs\node.exe",
            _ => return Err("Unsupported host platform".into()),
        },
    };
    let expected = Path::new(node_str);
    let actual = expected
        .canonicalize()
        .map_err(|_| "Missing pinned Node executable")?;
    // Homebrew links bin/node into its versioned Cellar. Never let a
    // redirected Windows executable select a batch interpreter.
    if !actual.is_file() || !trusted_node(expected, &actual) {
        return Err("Invalid pinned Node executable".into());
    }
    Ok(actual)
}

pub(crate) fn sanitize_windows_home_path(value: &OsStr) -> Option<PathBuf> {
    let cleaned = sanitize_windows_drive_path(value)?;
    // Reject bare drive roots like "C:" (normalized from "C:\\") so cwd never becomes a filesystem root.
    if cleaned.len() <= 3 || cleaned.as_bytes().get(2) != Some(&b'\\') {
        return None;
    }
    Some(PathBuf::from(cleaned))
}

pub(crate) fn sanitize_unix_home_path(value: &OsStr) -> Option<PathBuf> {
    let text = value.to_str()?.trim();
    if text.is_empty()
        || !text.starts_with('/')
        || text.trim_matches('/').is_empty()
        || text.contains(['\\', '\0'])
        || text.bytes().any(|b| b < 0x20 || b == 0x7f)
        || text.split('/').any(|seg| seg == "..")
    {
        return None;
    }
    Some(PathBuf::from(text))
}

fn resolve_packaged_cwd_for_os(
    os: &str,
    lookup: impl Fn(&str) -> Option<OsString>,
    is_dir: impl Fn(&Path) -> bool,
    fallback: &Path,
) -> PathBuf {
    let candidate = if os == "windows" {
        lookup("USERPROFILE")
            .and_then(|v| sanitize_windows_home_path(&v))
            .or_else(|| {
                let drive = lookup("HOMEDRIVE")?;
                let path = lookup("HOMEPATH")?;
                let combined = OsString::from(format!(
                    "{}{}",
                    drive.to_str()?.trim(),
                    path.to_str()?.trim()
                ));
                sanitize_windows_home_path(&combined)
            })
    } else {
        lookup("HOME").and_then(|v| sanitize_unix_home_path(&v))
    };
    match candidate {
        Some(dir) if is_dir(&dir) => dir,
        _ => fallback.to_path_buf(),
    }
}

#[cfg(unix)]
fn detach_controlling_terminal(cmd: &mut Command) {
    use std::os::unix::process::CommandExt;
    // SAFETY: `libc::setsid` is POSIX async-signal-safe. Creating a new session
    // both detaches any inherited controlling terminal (preventing child tools like
    // `agy`/`ssh` from stopping the entire host process group with SIGTTIN/SIGTTOU)
    // and establishes a private process group with pgid == child.id() so
    // `HostPipe::close` (`libc::kill(-group, SIGKILL)`) still reaps the entire tree.
    unsafe {
        cmd.pre_exec(|| {
            if libc::setsid() == -1 {
                return Err(std::io::Error::last_os_error());
            }
            Ok(())
        });
    }
}

#[allow(clippy::too_many_arguments)]
fn build_packaged_command(
    node: &Path,
    cwd: &Path,
    host_dir: &Path,
    entry: &Path,
    verified_hex: &str,
    shell_version: Option<&str>,
    active_hot_slot: Option<&str>,
    app_exec_path: Option<&Path>,
    ui_dir: Option<&Path>,
    os: &str,
    safe_mode: bool,
) -> Result<Command, String> {
    let mut cmd = Command::new(node);
    cmd.current_dir(cwd);
    configure_stdio(&mut cmd);
    cmd.env("DRONE_NSH_PACKAGED", "1")
        .env("DRONE_NSH_HOST_BUNDLE_DIR", host_dir)
        .env("DRONE_NSH_HOST_SHA256", verified_hex);
    if let Some(version) = shell_version {
        cmd.env("DRONE_SHELL_VERSION", version);
    }
    if let Some(slot_id) = active_hot_slot {
        cmd.env("DRONE_ACTIVE_HOT_SLOT", slot_id);
    }
    if let Some(exec_path) = app_exec_path {
        cmd.env("DRONE_APP_EXEC_PATH", exec_path);
    }
    if let Some(dir) = ui_dir {
        cmd.env("DRONE_NSH_UI_DIR", dir);
    }
    if os == "windows" {
        cmd.env("DRONE_INSTALL_METHOD", "windows-portable");
    }
    cmd.arg("--disable-sigusr1").arg(entry);
    if safe_mode {
        cmd.env("DRONE_SAFE_MODE", "1").arg("--safe-mode");
    }

    #[cfg(unix)]
    detach_controlling_terminal(&mut cmd);

    validate_packaged_args(&cmd, entry, safe_mode)?;
    Ok(cmd)
}

fn spawn_packaged(layout: PortableLayout) -> Result<SpawnedHost, String> {
    let os = std::env::consts::OS;
    let safe_mode = crate::safe_mode::is_startup_safe_mode();
    let node = verify_packaged_node(&layout.node, os)?;
    let cwd = resolve_packaged_cwd_for_os(
        os,
        |key| std::env::var_os(key),
        |path| path.is_dir(),
        &std::env::temp_dir(),
    );
    let shell_version = option_env!("DRONE_NSH_SHELL_VERSION")
        .map(str::trim)
        .filter(|s| !s.is_empty());

    if !is_hot_slot_bypassed() {
        if let Some(ver) = shell_version {
            if let Some(hot) = crate::hot_slot::resolve_verified_hot_slot(ver) {
                match build_packaged_command(
                    &node,
                    &cwd,
                    &hot.host_dir,
                    &hot.entry,
                    &hot.entry_sha256,
                    shell_version,
                    Some(&hot.slot_id),
                    Some(&layout.app_exec_path),
                    layout.ui_dir.as_deref(),
                    os,
                    safe_mode,
                )
                .and_then(|mut cmd| {
                    cmd.spawn()
                        .map_err(|e| format!("Cannot launch hot-slot host: {e}"))
                }) {
                    Ok(child) => {
                        return Ok(SpawnedHost {
                            child,
                            guards: hot.guards,
                            used_hot_slot: true,
                        });
                    }
                    Err(err) => {
                        eprintln!(
                            "[drone-nsh] hot-slot '{}' spawn failed ({err}); falling back to bundled host",
                            hot.slot_id
                        );
                        mark_hot_slot_failed();
                    }
                }
            }
        }
    }

    let (guards, verified_hex) = verify_packaged_entry(
        &layout.host_dir,
        &layout.entry,
        option_env!("DRONE_NSH_HOST_SHA256"),
    )?;
    let mut cmd = build_packaged_command(
        &node,
        &cwd,
        &layout.host_dir,
        &layout.entry,
        &verified_hex,
        shell_version,
        None,
        Some(&layout.app_exec_path),
        layout.ui_dir.as_deref(),
        os,
        safe_mode,
    )?;
    let child = cmd
        .spawn()
        .map_err(|e| format!("Cannot launch packaged host: {e}"))?;
    Ok(SpawnedHost {
        child,
        guards,
        used_hot_slot: false,
    })
}

fn spawn_development() -> Result<SpawnedHost, String> {
    if !cfg!(debug_assertions) {
        return Err(
            "Packaged runtime/host not found and release builds forbid development fallback / 发布版本未找到便携运行时或宿主入口，已拒绝回退开发模式"
                .into(),
        );
    }

    let node = resolve_dev_node()?;
    let root = dev_installation()?;
    let (preload, cli) = dev_paths(&root)?;

    let safe_mode = crate::safe_mode::is_startup_safe_mode();
    let mut cmd = Command::new(node);
    cmd.current_dir(&root);
    configure_stdio(&mut cmd);
    cmd.args(["--disable-sigusr1", "--import", &preload])
        .arg(&cli);
    if safe_mode {
        cmd.env("DRONE_SAFE_MODE", "1").arg("--safe-mode");
    }

    #[cfg(unix)]
    detach_controlling_terminal(&mut cmd);

    let skip = cfg!(debug_assertions)
        && root.join(".git").exists()
        && std::env::var_os("DRONE_NSH_DEV_SKIP_HASH").as_deref() == Some(OsStr::new("1"));
    if skip {
        eprintln!("[drone-nsh] development only, skipping entry SHA-256 checks");
        cmd.env("DRONE_NSH_DEV_SKIP_HASH", "1")
            .env("NODE_ENV", "development");
    }
    validate_dev_args(&cmd, &preload, &cli, safe_mode)?;
    let guards = verify_dev_manifest(&root, skip)?;
    let child = cmd
        .spawn()
        .map_err(|e| format!("Cannot launch host: {e}"))?;
    Ok(SpawnedHost {
        child,
        guards,
        used_hot_slot: false,
    })
}

pub(crate) fn spawn() -> Result<SpawnedHost, String> {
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

    if let Ok(exe_path) = std::env::current_exe() {
        if let Some(layout) = detect_portable_layout(&exe_path, std::env::consts::OS)? {
            return spawn_packaged(layout);
        }
    }

    spawn_development()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashMap;
    use std::sync::atomic::{AtomicU64, Ordering};

    static TEST_COUNTER: AtomicU64 = AtomicU64::new(0);

    fn make_temp_dir(prefix: &str) -> PathBuf {
        let id = TEST_COUNTER.fetch_add(1, Ordering::Relaxed);
        let dir = std::env::temp_dir()
            .canonicalize()
            .unwrap()
            .join(format!("drone-nsh-{prefix}-{}-{id}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn sha256_hex(bytes: &[u8]) -> String {
        let mut hasher = Sha256::new();
        hasher.update(bytes);
        hasher
            .finalize()
            .iter()
            .map(|b| format!("{b:02x}"))
            .collect()
    }

    #[test]
    fn packaged_sha256_exact_match_passes() {
        let host_dir = make_temp_dir("pkg-ok");
        let entry = host_dir.join(PACKAGED_ENTRY);
        let payload = b"console.log('drone-nsh-host');\n";
        fs::write(&entry, payload).unwrap();
        let expected = sha256_hex(payload);

        let (guards, verified) =
            verify_packaged_entry(&host_dir, &entry, Some(&expected)).unwrap();
        assert_eq!(verified, expected);
        assert_eq!(guards.len(), 1);
        drop(guards);
        fs::remove_dir_all(host_dir).unwrap();
    }

    #[test]
    fn packaged_sha256_one_byte_tamper_fails_closed() {
        let host_dir = make_temp_dir("pkg-tamper");
        let entry = host_dir.join(PACKAGED_ENTRY);
        let original = b"console.log('drone-nsh-host');\n";
        let expected = sha256_hex(original);
        let mut tampered = original.to_vec();
        tampered[0] ^= 0x01;
        fs::write(&entry, &tampered).unwrap();

        let err = verify_packaged_entry(&host_dir, &entry, Some(&expected)).unwrap_err();
        assert!(err.contains("SHA-256 mismatch"), "unexpected err: {err}");
        fs::remove_dir_all(host_dir).unwrap();
    }

    #[test]
    fn packaged_sha256_missing_or_malformed_fails_closed() {
        let host_dir = make_temp_dir("pkg-bad-hash");
        let entry = host_dir.join(PACKAGED_ENTRY);
        fs::write(&entry, b"export {};\n").unwrap();

        assert!(verify_packaged_entry(&host_dir, &entry, None).is_err());
        assert!(verify_packaged_entry(&host_dir, &entry, Some("")).is_err());
        assert!(verify_packaged_entry(&host_dir, &entry, Some("not-a-hex-digest")).is_err());
        // Uppercase hex must also be rejected (strict 64 lowercase hex).
        let upper = sha256_hex(b"export {};\n").to_uppercase();
        assert!(verify_packaged_entry(&host_dir, &entry, Some(&upper)).is_err());

        fs::remove_dir_all(host_dir).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn packaged_rejects_symlink_entry() {
        let host_dir = make_temp_dir("pkg-symlink");
        let target = host_dir.join("real-host.mjs");
        let entry = host_dir.join(PACKAGED_ENTRY);
        let payload = b"export const ok = true;\n";
        fs::write(&target, payload).unwrap();
        std::os::unix::fs::symlink(&target, &entry).unwrap();
        let expected = sha256_hex(payload);

        let err = verify_packaged_entry(&host_dir, &entry, Some(&expected)).unwrap_err();
        assert!(err.contains("symlink"), "unexpected err: {err}");
        fs::remove_dir_all(host_dir).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn packaged_rejects_fifo_without_blocking() {
        use std::ffi::CString;
        use std::os::unix::ffi::OsStrExt;

        let host_dir = make_temp_dir("pkg-fifo");
        let entry = host_dir.join(PACKAGED_ENTRY);
        let c_entry = CString::new(entry.as_os_str().as_bytes()).unwrap();
        // SAFETY: c_entry is a valid NUL-terminated path in our temp directory.
        assert_eq!(unsafe { libc::mkfifo(c_entry.as_ptr(), 0o600) }, 0);

        let expected = sha256_hex(b"export {};\n");
        let err = verify_packaged_entry(&host_dir, &entry, Some(&expected)).unwrap_err();
        assert!(
            err.contains("non-regular"),
            "FIFO entry should fail closed without blocking: {err}"
        );

        // Replace entry with valid regular file, then place a FIFO at host-manifest.json.
        fs::remove_file(&entry).unwrap();
        fs::write(&entry, b"export {};\n").unwrap();
        let manifest_path = host_dir.join(HOST_MANIFEST_FILE);
        let c_manifest = CString::new(manifest_path.as_os_str().as_bytes()).unwrap();
        // SAFETY: c_manifest is a valid NUL-terminated path in our temp directory.
        assert_eq!(unsafe { libc::mkfifo(c_manifest.as_ptr(), 0o600) }, 0);

        let err = verify_packaged_entry(&host_dir, &entry, Some(&expected)).unwrap_err();
        assert!(
            err.contains("non-regular"),
            "FIFO manifest should fail closed without blocking: {err}"
        );
        fs::remove_dir_all(host_dir).unwrap();
    }

    #[test]
    fn packaged_host_manifest_consistency_checked() {
        let host_dir = make_temp_dir("pkg-manifest");
        let entry = host_dir.join(PACKAGED_ENTRY);
        let payload = b"export const host = 1;\n";
        fs::write(&entry, payload).unwrap();
        let expected = sha256_hex(payload);

        // Matching host-manifest.json passes.
        let manifest_path = host_dir.join(HOST_MANIFEST_FILE);
        fs::write(
            &manifest_path,
            format!(r#"{{"entrySha256":"{expected}"}}"#),
        )
        .unwrap();
        let (guards, verified) =
            verify_packaged_entry(&host_dir, &entry, Some(&expected)).unwrap();
        assert_eq!(verified, expected);
        assert_eq!(guards.len(), 2);
        drop(guards);

        // Mismatched host-manifest.json is rejected fail-closed.
        let wrong = sha256_hex(b"other");
        fs::write(
            &manifest_path,
            format!(r#"{{"entrySha256":"{wrong}"}}"#),
        )
        .unwrap();
        let err = verify_packaged_entry(&host_dir, &entry, Some(&expected)).unwrap_err();
        assert!(
            err.contains("entrySha256 mismatch"),
            "unexpected err: {err}"
        );

        // Mismatched entry name in host-manifest.json is rejected fail-closed.
        fs::write(
            &manifest_path,
            format!(r#"{{"entry":"evil.mjs","entrySha256":"{expected}"}}"#),
        )
        .unwrap();
        let err = verify_packaged_entry(&host_dir, &entry, Some(&expected)).unwrap_err();
        assert!(
            err.contains("Unexpected entry"),
            "unexpected err: {err}"
        );

        fs::remove_dir_all(host_dir).unwrap();
    }

    #[test]
    fn resolves_macos_app_and_windows_portable_layouts() {
        let mac_exe = Path::new("/Applications/Drone.app/Contents/MacOS/Drone");
        let mac = resolve_portable_layout_for_os(mac_exe, "macos").unwrap();
        assert_eq!(
            mac.node,
            PathBuf::from("/Applications/Drone.app/Contents/Resources/runtime/node")
        );
        assert_eq!(
            mac.host_dir,
            PathBuf::from("/Applications/Drone.app/Contents/Resources/host")
        );
        assert_eq!(
            mac.entry,
            PathBuf::from("/Applications/Drone.app/Contents/Resources/host/nsh-host.mjs")
        );

        let win_exe = Path::new("C:/Program Files/Drone/Drone.exe");
        let win = resolve_portable_layout_for_os(win_exe, "windows").unwrap();
        assert_eq!(
            win.node,
            PathBuf::from("C:/Program Files/Drone/resources/runtime/node.exe")
        );
        assert_eq!(
            win.host_dir,
            PathBuf::from("C:/Program Files/Drone/resources/host")
        );
        assert_eq!(
            win.entry,
            PathBuf::from("C:/Program Files/Drone/resources/host/nsh-host.mjs")
        );
    }

    #[test]
    fn unix_and_windows_env_allowlist_strips_poison_keys() {
        let mut fake_env: HashMap<&str, OsString> = HashMap::new();
        fake_env.insert("HOME", OsString::from("/Users/researcher"));
        fake_env.insert("LANG", OsString::from("en_US.UTF-8"));
        fake_env.insert("LC_ALL", OsString::from("en_US.UTF-8"));
        fake_env.insert("TMPDIR", OsString::from("/tmp"));
        fake_env.insert("USERPROFILE", OsString::from(r"C:\Users\researcher"));
        fake_env.insert("APPDATA", OsString::from(r"C:\Users\researcher\AppData\Roaming"));
        fake_env.insert("LOCALAPPDATA", OsString::from(r"C:\Users\researcher\AppData\Local"));
        fake_env.insert("TEMP", OsString::from(r"C:\Users\researcher\AppData\Local\Temp"));
        fake_env.insert("TMP", OsString::from(r"C:\Users\researcher\AppData\Local\Temp"));
        fake_env.insert("SystemRoot", OsString::from(r"C:\Windows"));
        fake_env.insert("ComSpec", OsString::from(r"C:\Windows\System32\cmd.exe"));
        fake_env.insert("HOMEDRIVE", OsString::from("C:"));
        fake_env.insert("HOMEPATH", OsString::from(r"\Users\researcher"));
        fake_env.insert("PATHEXT", OsString::from(".COM;.EXE;.BAT;.CMD"));
        fake_env.insert("NODE_OPTIONS", OsString::from("--require /evil.js"));
        fake_env.insert("LD_PRELOAD", OsString::from("/evil.so"));
        fake_env.insert("DYLD_INSERT_LIBRARIES", OsString::from("/evil.dylib"));
        fake_env.insert("SECRET_LEAK", OsString::from("should-not-pass"));

        // Unix / macOS allowlist check
        let mut unix_cmd = Command::new("node");
        unix_cmd
            .env("NODE_OPTIONS", "--inspect")
            .env("LD_PRELOAD", "/bad.so");
        apply_environment_for_os(&mut unix_cmd, "macos", |k| fake_env.get(k).cloned());
        let unix_map: HashMap<String, String> = unix_cmd
            .get_envs()
            .filter_map(|(k, v)| {
                Some((k.to_str()?.to_string(), v?.to_str()?.to_string()))
            })
            .collect();
        for key in UNIX_ENV_ALLOWLIST {
            assert!(unix_map.contains_key(*key), "missing Unix key: {key}");
        }
        assert!(unix_map.contains_key("PATH"));
        for forbidden in [
            "NODE_OPTIONS",
            "LD_PRELOAD",
            "DYLD_INSERT_LIBRARIES",
            "SECRET_LEAK",
            "USERPROFILE",
        ] {
            assert!(
                !unix_map.contains_key(forbidden),
                "forbidden Unix key leaked: {forbidden}"
            );
        }

        // Windows allowlist check
        let mut win_cmd = Command::new("node.exe");
        win_cmd
            .env("NODE_OPTIONS", "--inspect")
            .env("LD_PRELOAD", "/bad.so");
        apply_environment_for_os(&mut win_cmd, "windows", |k| fake_env.get(k).cloned());
        let win_map: HashMap<String, String> = win_cmd
            .get_envs()
            .filter_map(|(k, v)| {
                Some((k.to_str()?.to_string(), v?.to_str()?.to_string()))
            })
            .collect();
        for key in WINDOWS_ENV_ALLOWLIST {
            assert!(win_map.contains_key(*key), "missing Windows key: {key}");
        }
        let win_path = win_map.get("PATH").expect("missing Windows PATH");
        assert!(win_path.contains(r"C:\Windows\System32"));
        assert!(win_path.contains(r"Programs\Antigravity"));
        for forbidden in [
            "NODE_OPTIONS",
            "LD_PRELOAD",
            "DYLD_INSERT_LIBRARIES",
            "SECRET_LEAK",
            "HOME",
        ] {
            assert!(
                !win_map.contains_key(forbidden),
                "forbidden Windows key leaked: {forbidden}"
            );
        }

        // Poisoned Windows SystemRoot, ComSpec, UNC LOCALAPPDATA, traversal USERPROFILE, and PATHEXT must be neutralized.
        let mut poisoned_win_env: HashMap<&str, OsString> = HashMap::new();
        poisoned_win_env.insert("SystemRoot", OsString::from(r"C:\EvilRoot"));
        poisoned_win_env.insert("ComSpec", OsString::from(r"C:\EvilRoot\evil.exe"));
        poisoned_win_env.insert("LOCALAPPDATA", OsString::from(r"\\attacker.invalid\share"));
        poisoned_win_env.insert("USERPROFILE", OsString::from(r"C:\Users\..\Evil"));
        poisoned_win_env.insert("PATHEXT", OsString::from(".EXE;C:\\evil"));
        let mut poisoned_cmd = Command::new("node.exe");
        apply_environment_for_os(&mut poisoned_cmd, "windows", |k| {
            poisoned_win_env.get(k).cloned()
        });
        let poisoned_map: HashMap<String, String> = poisoned_cmd
            .get_envs()
            .filter_map(|(k, v)| Some((k.to_str()?.to_string(), v?.to_str()?.to_string())))
            .collect();
        assert_eq!(poisoned_map.get("SystemRoot").map(String::as_str), Some(r"C:\Windows"));
        assert_eq!(
            poisoned_map.get("ComSpec").map(String::as_str),
            Some(r"C:\Windows\System32\cmd.exe")
        );
        assert_eq!(
            poisoned_map.get("PATHEXT").map(String::as_str),
            Some(DEFAULT_WINDOWS_PATHEXT)
        );
        let poisoned_path = poisoned_map.get("PATH").unwrap();
        assert!(!poisoned_path.contains("EvilRoot"));
        assert!(!poisoned_path.contains("attacker.invalid"));
        assert!(!poisoned_path.contains(".."));
        assert_eq!(
            strip_windows_verbatim(PathBuf::from(r"\\?\C:\Program Files\Drone\Drone.exe")),
            PathBuf::from(r"C:\Program Files\Drone\Drone.exe")
        );
        assert_eq!(
            strip_windows_verbatim(PathBuf::from(r"\\?\UNC\server\share\Drone.exe")),
            PathBuf::from(r"\\?\UNC\server\share\Drone.exe")
        );
        assert_eq!(
            strip_windows_verbatim(PathBuf::from(r"\\?\unc\server\share\Drone.exe")),
            PathBuf::from(r"\\?\unc\server\share\Drone.exe")
        );
        assert!(sanitize_windows_drive_path(OsStr::new(r"C:\Users\bad:ads")).is_none());
        assert!(sanitize_windows_drive_path(OsStr::new("C:\\Users\\bad\tdir")).is_none());
    }

    #[test]
    fn packaged_args_validation_forbids_jiti_and_extra_args() {
        let entry = Path::new("/Applications/Drone.app/Contents/Resources/host/nsh-host.mjs");
        let mut ok_cmd = Command::new("node");
        ok_cmd.arg("--disable-sigusr1").arg(entry);
        validate_packaged_args(&ok_cmd, entry, false).unwrap();

        let mut safe_cmd = Command::new("node");
        safe_cmd
            .arg("--disable-sigusr1")
            .arg(entry)
            .arg("--safe-mode");
        validate_packaged_args(&safe_cmd, entry, true).unwrap();
        assert!(validate_packaged_args(&safe_cmd, entry, false).is_err());

        let mut jiti_cmd = Command::new("node");
        jiti_cmd
            .args(["--disable-sigusr1", "--import", "jiti/register"])
            .arg(entry);
        assert!(validate_packaged_args(&jiti_cmd, entry, false).is_err());

        ok_cmd.arg("--extra");
        assert!(validate_packaged_args(&ok_cmd, entry, false).is_err());
    }

    #[test]
    fn detect_portable_layout_handles_complete_partial_and_absent_bundles() {
        let root = make_temp_dir("detect-bundle");
        let exe = root.join("Drone.app/Contents/MacOS/Drone");
        fs::create_dir_all(exe.parent().unwrap()).unwrap();
        fs::write(&exe, b"bin").unwrap();

        // Neither runtime nor host present -> Ok(None)
        assert!(detect_portable_layout(&exe, "macos").unwrap().is_none());

        // Partial bundle (only node present) -> fail-closed Err
        let resources = root.join("Drone.app/Contents/Resources");
        let node = resources.join("runtime/node");
        fs::create_dir_all(node.parent().unwrap()).unwrap();
        fs::write(&node, b"node").unwrap();
        assert!(detect_portable_layout(&exe, "macos").is_err());

        // Complete bundle (node + nsh-host.mjs) -> Ok(Some(layout))
        let entry = resources.join("host").join(PACKAGED_ENTRY);
        fs::create_dir_all(entry.parent().unwrap()).unwrap();
        fs::write(&entry, b"export {};\n").unwrap();
        let layout = detect_portable_layout(&exe, "macos")
            .unwrap()
            .expect("complete bundle should be detected");
        assert_eq!(layout.node, node);
        assert_eq!(layout.entry, entry);

        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn packaged_node_and_constant_time_eq_checks() {
        assert!(constant_time_eq(b"abcdef", b"abcdef"));
        assert!(!constant_time_eq(b"abcdef", b"abcdeg"));
        assert!(!constant_time_eq(b"abcdef", b"abcde"));

        let root = make_temp_dir("pkg-node");
        let good_unix = root.join("node");
        fs::write(&good_unix, b"bin").unwrap();
        assert!(verify_packaged_node(&good_unix, "macos").is_ok());

        let bad_win = root.join("node.cmd");
        fs::write(&bad_win, b"@echo off").unwrap();
        assert!(verify_packaged_node(&bad_win, "windows").is_err());

        #[cfg(unix)]
        {
            let link = root.join("node-link");
            std::os::unix::fs::symlink(&good_unix, &link).unwrap();
            assert!(verify_packaged_node(&link, "macos").is_err());
        }

        fs::remove_dir_all(root).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn dev_paths_match_hardening_expectations() {
        let (preload, cli) = dev_paths(Path::new("/opt/drone")).unwrap();
        assert_eq!(preload, "/opt/drone/node_modules/jiti/lib/jiti-register.mjs");
        assert_eq!(cli, PathBuf::from("/opt/drone/packages/backend/src/nsh-host/cli.ts"));
        assert!(dev_paths(Path::new("/opt/drone#bad")).is_err());
    }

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
        let root = make_temp_dir("dev-link");
        let path = root.join(CLI);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        let target = root.join("fixture");
        fs::write(&target, "fixture").unwrap();
        std::os::unix::fs::symlink(target, path).unwrap();
        let result = verify_dev_manifest(&root, true);
        fs::remove_dir_all(root).unwrap();
        assert_eq!(result.unwrap_err(), format!("Invalid host file: {CLI}"));
    }

    #[test]
    fn rejects_modified_entry() {
        let root = make_temp_dir("dev-pin");
        let path = root.join(CLI);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, "altered").unwrap();
        let result = verify_dev_manifest(&root, false);
        fs::remove_dir_all(root).unwrap();
        assert_eq!(result.unwrap_err(), format!("Host SHA-256 mismatch: {CLI}"));
    }

    #[test]
    fn packaged_cwd_resolves_home_on_unix_and_userprofile_on_windows() {
        let fallback = Path::new("/tmp/drone-fallback");
        let resources_host = Path::new("/Applications/Drone.app/Contents/Resources/host");

        // macOS / Unix: resolves $HOME when present and existing directory (never Resources/host).
        let mut unix_env: HashMap<&str, OsString> = HashMap::new();
        unix_env.insert("HOME", OsString::from("/Users/researcher"));
        let mac_cwd = resolve_packaged_cwd_for_os(
            "macos",
            |k| unix_env.get(k).cloned(),
            |p| p == Path::new("/Users/researcher"),
            fallback,
        );
        assert_eq!(mac_cwd, PathBuf::from("/Users/researcher"));
        assert_ne!(mac_cwd, resources_host);

        // macOS / Unix: root "/", repeated slashes, traversal, control chars, backslash, relative or missing HOME fall back safely.
        for bad_home in [
            "/",
            "///",
            "/Users/researcher/../etc",
            "/Users/bad\nline",
            "/Users\\evil",
            "relative/home",
        ] {
            unix_env.insert("HOME", OsString::from(bad_home));
            assert_eq!(
                resolve_packaged_cwd_for_os("macos", |k| unix_env.get(k).cloned(), |_| true, fallback),
                fallback
            );
        }
        assert_eq!(
            resolve_packaged_cwd_for_os("macos", |_| None, |_| true, fallback),
            fallback
        );

        // Non-existent directory falls back safely.
        unix_env.insert("HOME", OsString::from("/Users/missing"));
        assert_eq!(
            resolve_packaged_cwd_for_os("macos", |k| unix_env.get(k).cloned(), |_| false, fallback),
            fallback
        );

        // Windows: resolves USERPROFILE when valid drive path.
        let mut win_env: HashMap<&str, OsString> = HashMap::new();
        win_env.insert("USERPROFILE", OsString::from(r"C:\Users\researcher"));
        let win_cwd = resolve_packaged_cwd_for_os(
            "windows",
            |k| win_env.get(k).cloned(),
            |p| p == Path::new(r"C:\Users\researcher"),
            fallback,
        );
        assert_eq!(win_cwd, PathBuf::from(r"C:\Users\researcher"));
        assert_ne!(win_cwd, Path::new(r"C:\Program Files\Drone\resources\host"));

        // Windows: falls back to HOMEDRIVE + HOMEPATH when USERPROFILE is absent.
        win_env.remove("USERPROFILE");
        win_env.insert("HOMEDRIVE", OsString::from("C:"));
        win_env.insert("HOMEPATH", OsString::from(r"\Users\researcher"));
        assert_eq!(
            resolve_packaged_cwd_for_os("windows", |k| win_env.get(k).cloned(), |_| true, fallback),
            PathBuf::from(r"C:\Users\researcher")
        );

        // Windows: rejects bare drive root, poisoned traversal, and UNC USERPROFILE.
        let mut poisoned_win: HashMap<&str, OsString> = HashMap::new();
        for bad_win in [r"C:\", r"C:\Users\..\Evil", r"\\attacker.invalid\share"] {
            poisoned_win.insert("USERPROFILE", OsString::from(bad_win));
            assert_eq!(
                resolve_packaged_cwd_for_os("windows", |k| poisoned_win.get(k).cloned(), |_| true, fallback),
                fallback
            );
        }
        poisoned_win.remove("USERPROFILE");
        poisoned_win.insert("HOMEDRIVE", OsString::from("C:"));
        poisoned_win.insert("HOMEPATH", OsString::from(r"\"));
        assert_eq!(
            resolve_packaged_cwd_for_os("windows", |k| poisoned_win.get(k).cloned(), |_| true, fallback),
            fallback
        );

        // DEV_MANIFEST cli.ts hash matches current Drone cli.ts.
        assert_eq!(
            DEV_MANIFEST[0],
            (
                CLI,
                "2f653e8d3a2d2537217806afca7d393eb0b58f9a9e80734d25c6c3e8663494ac"
            )
        );
    }

    #[test]
    fn clears_overrides_and_rejects_extra_arguments() {
        let mut cmd = Command::new("fixture");
        cmd.env("NODE_OPTIONS", "other")
            .env("EXTRA", "other")
            .env("LC_INSPECT", "other");
        configure_stdio(&mut cmd);
        assert!(cmd.get_envs().all(|(key, _)| {
            !["NODE_OPTIONS", "EXTRA", "LC_INSPECT"].contains(&key.to_str().unwrap())
        }));
        cmd.args(["--disable-sigusr1", "--import", REGISTER, CLI]);
        validate_dev_args(&cmd, REGISTER, Path::new(CLI), false).unwrap();
        let mut safe_dev = Command::new("fixture");
        safe_dev.args(["--disable-sigusr1", "--import", REGISTER, CLI, "--safe-mode"]);
        validate_dev_args(&safe_dev, REGISTER, Path::new(CLI), true).unwrap();
        assert!(validate_dev_args(&safe_dev, REGISTER, Path::new(CLI), false).is_err());
        cmd.arg("extra");
        assert!(validate_dev_args(&cmd, REGISTER, Path::new(CLI), false).is_err());
    }

    #[cfg(unix)]
    #[test]
    fn setsid_detaches_controlling_terminal_and_sets_pgid() {
        use std::io::{BufRead, BufReader};

        let mut cmd = Command::new("/bin/sh");
        cmd.arg("-c")
            .arg("if (exec 3</dev/tty) 2>/dev/null; then exit 42; fi; printf 'ready\\n'; IFS= read -r _ || true")
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null());
        detach_controlling_terminal(&mut cmd);

        let mut child = cmd.spawn().expect("spawn detached /bin/sh");
        let stdout = child.stdout.take().expect("child stdout");
        let mut line = String::new();
        BufReader::new(stdout)
            .read_line(&mut line)
            .expect("read ready signal");
        assert_eq!(line.trim(), "ready", "child failed before ready (possibly opened /dev/tty)");

        let pid = child.id() as libc::pid_t;
        // SAFETY: `getpgid` and `getsid` are read-only queries on the live child PID and self (0).
        let (pgid, sid, parent_sid) = unsafe {
            (libc::getpgid(pid), libc::getsid(pid), libc::getsid(0))
        };
        assert_eq!(pgid, pid, "detached child must lead its own process group");
        assert_eq!(sid, pid, "detached child must lead its own session");
        assert_ne!(sid, parent_sid, "detached child must not share parent's session");

        drop(child.stdin.take());
        let status = child.wait().expect("wait detached /bin/sh");
        assert!(
            status.success(),
            "detached child should exit cleanly after /dev/tty open fails: {status}"
        );
    }

    #[test]
    fn hot_slot_bypass_flag_and_packaged_command_envs() {
        let _guard = HOT_SLOT_TEST_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        reset_hot_slot_bypassed_for_test();
        assert!(!is_hot_slot_bypassed());
        mark_hot_slot_failed();
        assert!(is_hot_slot_bypassed());
        // Reset so other tests in the process see a clean default state.
        reset_hot_slot_bypassed_for_test();

        let entry = Path::new("/tmp/slot-a/nsh-host.mjs");
        let cmd_win = build_packaged_command(
            Path::new("node.exe"),
            Path::new("/tmp"),
            Path::new("/tmp/slot-a"),
            entry,
            &"a".repeat(64),
            Some("0.40.2"),
            Some("slot-a"),
            Some(Path::new(r"C:\Program Files\Drone\Drone.exe")),
            Some(Path::new(r"C:\Program Files\Drone\nsh")),
            "windows",
            false,
        )
        .unwrap();
        let win_envs: HashMap<String, String> = cmd_win
            .get_envs()
            .filter_map(|(k, v)| Some((k.to_str()?.to_string(), v?.to_str()?.to_string())))
            .collect();
        assert_eq!(
            win_envs.get("DRONE_SHELL_VERSION").map(String::as_str),
            Some("0.40.2")
        );
        assert_eq!(
            win_envs.get("DRONE_ACTIVE_HOT_SLOT").map(String::as_str),
            Some("slot-a")
        );
        assert_eq!(
            win_envs.get("DRONE_INSTALL_METHOD").map(String::as_str),
            Some("windows-portable")
        );
        assert_eq!(
            win_envs.get("DRONE_APP_EXEC_PATH").map(String::as_str),
            Some(r"C:\Program Files\Drone\Drone.exe")
        );
        assert_eq!(
            win_envs.get("DRONE_NSH_UI_DIR").map(String::as_str),
            Some(r"C:\Program Files\Drone\nsh")
        );
        assert!(!win_envs.contains_key("DRONE_SAFE_MODE"));
        assert!(!cmd_win.get_args().any(|a| a == OsStr::new("--safe-mode")));

        let cmd_mac = build_packaged_command(
            Path::new("node"),
            Path::new("/tmp"),
            Path::new("/tmp/host"),
            entry,
            &"b".repeat(64),
            Some("0.40.2"),
            None,
            Some(Path::new("/Applications/Drone.app/Contents/MacOS/Drone")),
            None,
            "macos",
            true,
        )
        .unwrap();
        let mac_envs: HashMap<String, String> = cmd_mac
            .get_envs()
            .filter_map(|(k, v)| Some((k.to_str()?.to_string(), v?.to_str()?.to_string())))
            .collect();
        assert_eq!(
            mac_envs.get("DRONE_SAFE_MODE").map(String::as_str),
            Some("1")
        );
        assert!(cmd_mac.get_args().any(|a| a == OsStr::new("--safe-mode")));
        assert_eq!(
            mac_envs.get("DRONE_SHELL_VERSION").map(String::as_str),
            Some("0.40.2")
        );
        assert_eq!(
            mac_envs.get("DRONE_APP_EXEC_PATH").map(String::as_str),
            Some("/Applications/Drone.app/Contents/MacOS/Drone")
        );
        assert!(!mac_envs.contains_key("DRONE_NSH_UI_DIR"));
        assert!(!mac_envs.contains_key("DRONE_ACTIVE_HOT_SLOT"));
        assert!(!mac_envs.contains_key("DRONE_INSTALL_METHOD"));
    }

    #[test]
    fn detects_packaged_ui_dir_only_when_bundle_nshc_present() {
        let raw_root = make_temp_dir("ui-dir");
        let root = strip_windows_verbatim(raw_root.clone());
        let mac_exe = root.join("Drone.app/Contents/MacOS/Drone");
        fs::create_dir_all(mac_exe.parent().unwrap()).unwrap();
        fs::write(&mac_exe, b"bin").unwrap();

        let mac_ui_dir = root.join("Drone.app/Contents/Resources/nsh");
        fs::create_dir_all(&mac_ui_dir).unwrap();
        // Without bundle.nshc -> None
        assert!(detect_packaged_ui_dir_for_os(&mac_exe, "macos").is_none());
        // With bundle.nshc -> Some(mac_ui_dir)
        fs::write(mac_ui_dir.join("bundle.nshc"), b"bytecode").unwrap();
        assert_eq!(
            detect_packaged_ui_dir_for_os(&mac_exe, "macos"),
            Some(mac_ui_dir)
        );

        let win_exe = root.join("WinDrone/Drone.exe");
        fs::create_dir_all(win_exe.parent().unwrap()).unwrap();
        fs::write(&win_exe, b"exe").unwrap();
        let win_ui_dir = root.join("WinDrone/nsh");
        fs::create_dir_all(&win_ui_dir).unwrap();
        assert!(detect_packaged_ui_dir_for_os(&win_exe, "windows").is_none());
        fs::write(win_ui_dir.join("bundle.nshc"), b"bytecode").unwrap();
        assert_eq!(
            detect_packaged_ui_dir_for_os(&win_exe, "windows"),
            Some(win_ui_dir.clone())
        );

        // Also verify raw canonicalized (\\?\-prefixed on Windows) exe_path still resolves to stripped path.
        let raw_win_exe = raw_root.join("WinDrone/Drone.exe");
        assert_eq!(
            detect_packaged_ui_dir_for_os(&raw_win_exe, "windows"),
            Some(win_ui_dir)
        );

        fs::remove_dir_all(root).unwrap();
    }
}
