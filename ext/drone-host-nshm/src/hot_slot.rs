use base64::Engine;
use ed25519_dalek::{Signature, VerifyingKey};
use serde::Deserialize;
use std::cmp::Ordering;
use std::ffi::OsString;
use std::fs::{self, OpenOptions};
use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering as AtomicOrdering};

use crate::launcher;

// Matches Drone packages/backend/src/nsh-host/nsh-updater-crypto.ts PUBLIC_KEYS.v1
// SPKI PEM: MCowBQYDK2VwAyEAyaIpEl9N2NZ8t/enk0q8OM5Fm2BrZEyCdmqe26+VQp4=
const PUBLIC_KEY_V1: [u8; 32] = [
    0xc9, 0xa2, 0x29, 0x12, 0x5f, 0x4d, 0xd8, 0xd6,
    0x7c, 0xb7, 0xf7, 0xa7, 0x93, 0x4a, 0xbc, 0x38,
    0xce, 0x45, 0x9b, 0x60, 0x6b, 0x64, 0x4c, 0x82,
    0x76, 0x6a, 0x9e, 0xdb, 0xaf, 0x95, 0x42, 0x9e,
];

const STATE_FILE: &str = "state.json";
const SLOTS_SUBDIR: &str = "slots";
const UI_BACKUP_SUBDIR: &str = "ui-backup";
const UI_BUNDLE_FILE: &str = "bundle.nshc";
const CORE_MANIFEST_FILE: &str = "nsh-core-manifest.json";
const CORE_MANIFEST_SIG_FILE: &str = "nsh-core-manifest.sig";

const MAX_STATE_BYTES: u64 = 1024 * 1024;
const MAX_MANIFEST_BYTES: u64 = 1024 * 1024;
const MAX_SIG_BYTES: u64 = 1024;
const MAX_SLOT_ID_LEN: usize = 128;

pub(crate) struct VerifiedHotSlot {
    pub(crate) slot_id: String,
    pub(crate) host_dir: PathBuf,
    pub(crate) entry: PathBuf,
    pub(crate) entry_sha256: String,
    pub(crate) guards: Vec<fs::File>,
}

#[derive(Debug, Deserialize)]
struct HotSlotState {
    #[serde(rename = "activeSlot")]
    active_slot: Option<String>,
    #[serde(default, rename = "uiBackupDir")]
    ui_backup_dir: Option<String>,
    #[serde(default, rename = "uiTargetDir")]
    ui_target_dir: Option<String>,
}

#[derive(Debug, Default, PartialEq, Eq)]
pub(crate) struct RollbackOutcome {
    pub(crate) state_cleared: bool,
    pub(crate) ui_restored: bool,
}

#[derive(Debug, Deserialize)]
struct NshHotManifest {
    #[serde(rename = "schemaVersion")]
    schema_version: u32,
    #[serde(rename = "keyId")]
    key_id: String,
    version: String,
    #[serde(rename = "minShellVersion")]
    min_shell_version: String,
    entry: Option<String>,
    #[serde(rename = "entrySha256")]
    entry_sha256: String,
    #[serde(default)]
    channel: Option<String>,
    #[serde(default)]
    seq: Option<u64>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct Semver {
    major: u64,
    minor: u64,
    patch: u64,
    prerelease: Vec<String>,
}

fn parse_semver(raw: &str) -> Option<Semver> {
    let trimmed = raw.trim();
    let stripped = trimmed
        .strip_prefix('v')
        .or_else(|| trimmed.strip_prefix('V'))
        .unwrap_or(trimmed);
    let without_build = match stripped.split_once('+') {
        Some((before, build)) => {
            if build.is_empty() {
                return None;
            }
            before
        }
        None => stripped,
    };
    let (core, pre_opt) = match without_build.split_once('-') {
        Some((c, p)) => (c, Some(p)),
        None => (without_build, None),
    };
    let mut parts = core.split('.');
    let major = parse_numeric_part(parts.next()?)?;
    let minor = parse_numeric_part(parts.next()?)?;
    let patch = parse_numeric_part(parts.next()?)?;
    if parts.next().is_some() {
        return None;
    }

    let prerelease = match pre_opt {
        None => Vec::new(),
        Some(pre) => {
            if pre.is_empty() {
                return None;
            }
            let mut ids = Vec::new();
            for id in pre.split('.') {
                if id.is_empty()
                    || !id
                        .bytes()
                        .all(|b| b.is_ascii_alphanumeric() || b == b'-')
                {
                    return None;
                }
                ids.push(id.to_string());
            }
            ids
        }
    };

    Some(Semver {
        major,
        minor,
        patch,
        prerelease,
    })
}

fn parse_numeric_part(part: &str) -> Option<u64> {
    if part.is_empty() || !part.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    part.parse::<u64>().ok()
}

impl Ord for Semver {
    fn cmp(&self, other: &Self) -> Ordering {
        match (self.major, self.minor, self.patch).cmp(&(other.major, other.minor, other.patch)) {
            Ordering::Equal => {}
            ord => return ord,
        }
        match (self.prerelease.is_empty(), other.prerelease.is_empty()) {
            (true, true) => Ordering::Equal,
            (true, false) => Ordering::Greater,
            (false, true) => Ordering::Less,
            (false, false) => {
                for (a, b) in self.prerelease.iter().zip(other.prerelease.iter()) {
                    let a_num = parse_numeric_part(a);
                    let b_num = parse_numeric_part(b);
                    let ord = match (a_num, b_num) {
                        (Some(x), Some(y)) => x.cmp(&y),
                        (Some(_), None) => Ordering::Less,
                        (None, Some(_)) => Ordering::Greater,
                        (None, None) => a.cmp(b),
                    };
                    if ord != Ordering::Equal {
                        return ord;
                    }
                }
                self.prerelease.len().cmp(&other.prerelease.len())
            }
        }
    }
}

impl PartialOrd for Semver {
    fn partial_cmp(&self, other: &Self) -> Option<Ordering> {
        Some(self.cmp(other))
    }
}

fn is_valid_slot_id(slot_id: &str) -> bool {
    !slot_id.is_empty()
        && slot_id.len() <= MAX_SLOT_ID_LEN
        && slot_id != "."
        && slot_id != ".."
        && !slot_id.contains("..")
        && slot_id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b'-'))
}

fn skip(reason: impl std::fmt::Display) -> Option<VerifiedHotSlot> {
    eprintln!("[drone-nsh] hot-slot skipped: {reason}");
    None
}

fn read_regular_file_bounded(
    path: &Path,
    max_bytes: u64,
    label: &str,
) -> Result<(fs::File, Vec<u8>), String> {
    let meta = fs::symlink_metadata(path).map_err(|_| format!("missing {label}"))?;
    if meta.file_type().is_symlink() || !meta.file_type().is_file() {
        return Err(format!("refusing symlink or non-regular {label}"));
    }
    if meta.len() > max_bytes {
        return Err(format!(
            "{label} exceeds size limit ({} > {max_bytes})",
            meta.len()
        ));
    }
    let canonical = path
        .canonicalize()
        .map_err(|_| format!("invalid {label}"))?;
    if !launcher::same_location(path, &canonical) {
        return Err(format!("redirected {label}"));
    }

    let mut file = launcher::open_readonly_locked(path)?;

    let after_meta = fs::symlink_metadata(path).map_err(|_| format!("missing {label}"))?;
    if after_meta.file_type().is_symlink() || !after_meta.file_type().is_file() {
        return Err(format!("refusing symlink or non-regular {label}"));
    }
    let after_canonical = path
        .canonicalize()
        .map_err(|_| format!("redirected {label}"))?;
    if !launcher::same_location(path, &after_canonical) {
        return Err(format!("redirected {label}"));
    }
    let handle_meta = file
        .metadata()
        .map_err(|_| format!("cannot inspect {label}"))?;
    if !handle_meta.is_file()
        || !launcher::same_inode(&meta, &handle_meta)
        || !launcher::same_inode(&after_meta, &handle_meta)
    {
        return Err(format!("replaced or non-regular {label}"));
    }

    let mut raw = Vec::new();
    file.by_ref()
        .take(max_bytes + 1)
        .read_to_end(&mut raw)
        .map_err(|_| format!("cannot read {label}"))?;
    if raw.len() as u64 > max_bytes {
        return Err(format!("{label} exceeds size limit"));
    }
    Ok((file, raw))
}

pub(crate) fn resolve_hot_slots_dir_for_os(
    os: &str,
    lookup: impl Fn(&str) -> Option<OsString>,
) -> Option<PathBuf> {
    if os == "windows" {
        let home = lookup("USERPROFILE")
            .and_then(|v| launcher::sanitize_windows_home_path(&v))
            .or_else(|| {
                let drive = lookup("HOMEDRIVE")?;
                let path = lookup("HOMEPATH")?;
                let combined = OsString::from(format!(
                    "{}{}",
                    drive.to_str()?.trim(),
                    path.to_str()?.trim()
                ));
                launcher::sanitize_windows_home_path(&combined)
            })?;
        let base = home.to_str()?.trim_end_matches(['\\', '/']);
        Some(PathBuf::from(format!(
            r"{base}\.pi\agent\drone\nsh\hot-slots"
        )))
    } else {
        let home = lookup("HOME").and_then(|v| launcher::sanitize_unix_home_path(&v))?;
        Some(
            home.join(".pi")
                .join("agent")
                .join("drone")
                .join("nsh")
                .join("hot-slots"),
        )
    }
}

pub(crate) fn resolve_verified_hot_slot(shell_version: &str) -> Option<VerifiedHotSlot> {
    let Some(slots_dir) =
        resolve_hot_slots_dir_for_os(std::env::consts::OS, |key| std::env::var_os(key))
    else {
        return skip("unable to resolve hot-slots directory from home environment");
    };
    resolve_verified_hot_slot_in(&slots_dir, shell_version, &PUBLIC_KEY_V1)
}

pub(crate) fn resolve_verified_hot_slot_in(
    slots_dir: &Path,
    shell_version: &str,
    pubkey: &[u8; 32],
) -> Option<VerifiedHotSlot> {
    let Some(shell_ver) = parse_semver(shell_version) else {
        return skip(format!("invalid shell version '{shell_version}'"));
    };

    // 1. Validate slots_dir and state.json (non-symlink, bounded size, valid activeSlot).
    let dir_meta = match fs::symlink_metadata(slots_dir) {
        Ok(m) => m,
        Err(_) => return skip("hot-slots directory not found"),
    };
    if dir_meta.file_type().is_symlink() || !dir_meta.file_type().is_dir() {
        return skip("hot-slots directory is a symlink or non-directory");
    }
    let canonical_slots_dir = match slots_dir.canonicalize() {
        Ok(p) => {
            if cfg!(windows) {
                launcher::strip_windows_verbatim(p)
            } else {
                p
            }
        }
        Err(_) => return skip("cannot canonicalize hot-slots directory"),
    };

    let state_path = canonical_slots_dir.join(STATE_FILE);
    let (_state_file, state_raw) =
        match read_regular_file_bounded(&state_path, MAX_STATE_BYTES, STATE_FILE) {
            Ok(v) => v,
            Err(err) => return skip(err),
        };
    let state: HotSlotState = match serde_json::from_slice(&state_raw) {
        Ok(s) => s,
        Err(_) => return skip("malformed state.json"),
    };
    let active_slot = match state.active_slot.as_deref().map(str::trim) {
        Some(s) if !s.is_empty() => s.to_string(),
        _ => return skip("state.json has no activeSlot"),
    };
    if !is_valid_slot_id(&active_slot) {
        return skip(format!("invalid activeSlot '{active_slot}'"));
    }

    // 2. Validate slots/ and slots/<activeSlot> are non-symlink directories with no symlink escape.
    let slots_root = canonical_slots_dir.join(SLOTS_SUBDIR);
    let slots_root_meta = match fs::symlink_metadata(&slots_root) {
        Ok(m) => m,
        Err(_) => return skip("slots directory not found"),
    };
    if slots_root_meta.file_type().is_symlink() || !slots_root_meta.file_type().is_dir() {
        return skip("slots directory is a symlink or non-directory");
    }
    let canonical_slots_root = match slots_root.canonicalize() {
        Ok(p) => p,
        Err(_) => return skip("cannot canonicalize slots directory"),
    };

    let slot_dir_raw = slots_root.join(&active_slot);
    let slot_dir_meta = match fs::symlink_metadata(&slot_dir_raw) {
        Ok(m) => m,
        Err(_) => return skip(format!("active slot directory '{active_slot}' not found")),
    };
    if slot_dir_meta.file_type().is_symlink() || !slot_dir_meta.file_type().is_dir() {
        return skip(format!(
            "active slot '{active_slot}' is a symlink or non-directory"
        ));
    }
    let canonical_slot_dir = match slot_dir_raw.canonicalize() {
        Ok(p) => p,
        Err(_) => return skip(format!("cannot canonicalize active slot '{active_slot}'")),
    };
    if !canonical_slot_dir.starts_with(&canonical_slots_root)
        || canonical_slot_dir == canonical_slots_root
        || canonical_slot_dir.parent() != Some(canonical_slots_root.as_path())
    {
        return skip(format!(
            "active slot '{active_slot}' escapes slots directory"
        ));
    }
    let slot_dir = if cfg!(windows) {
        launcher::strip_windows_verbatim(canonical_slot_dir)
    } else {
        canonical_slot_dir
    };

    // 3. Safely read nsh-core-manifest.json and nsh-core-manifest.sig.
    let manifest_path = slot_dir.join(CORE_MANIFEST_FILE);
    let (_manifest_file, manifest_raw) =
        match read_regular_file_bounded(&manifest_path, MAX_MANIFEST_BYTES, CORE_MANIFEST_FILE) {
            Ok(v) => v,
            Err(err) => return skip(err),
        };
    let sig_path = slot_dir.join(CORE_MANIFEST_SIG_FILE);
    let (_sig_file, sig_raw) =
        match read_regular_file_bounded(&sig_path, MAX_SIG_BYTES, CORE_MANIFEST_SIG_FILE) {
            Ok(v) => v,
            Err(err) => return skip(err),
        };
    let sig_b64 = match std::str::from_utf8(&sig_raw) {
        Ok(s) => s.trim(),
        Err(_) => return skip("nsh-core-manifest.sig is not valid UTF-8"),
    };
    let sig_bytes = match base64::engine::general_purpose::STANDARD.decode(sig_b64) {
        Ok(b) => b,
        Err(_) => return skip("nsh-core-manifest.sig is not valid base64"),
    };
    let sig_array: [u8; 64] = match sig_bytes.try_into() {
        Ok(arr) => arr,
        Err(_) => return skip("nsh-core-manifest.sig must decode to exactly 64 bytes"),
    };

    // 4. Offline Ed25519 strict signature verification.
    let verifying_key = match VerifyingKey::from_bytes(pubkey) {
        Ok(k) => k,
        Err(_) => return skip("invalid Ed25519 verifying key"),
    };
    let signature = Signature::from_bytes(&sig_array);
    if verifying_key
        .verify_strict(&manifest_raw, &signature)
        .is_err()
    {
        return skip("Ed25519 signature verification failed for nsh-core-manifest.json");
    }

    // 5. Deserialize and validate manifest schema, keyId, semver bounds, and entry hash.
    let manifest: NshHotManifest = match serde_json::from_slice(&manifest_raw) {
        Ok(m) => m,
        Err(_) => return skip("malformed nsh-core-manifest.json"),
    };
    if manifest.schema_version != 1 {
        return skip(format!(
            "unsupported manifest schemaVersion {}",
            manifest.schema_version
        ));
    }
    if manifest.key_id != "v1" {
        return skip(format!("unsupported manifest keyId '{}'", manifest.key_id));
    }
    let Some(manifest_ver) = parse_semver(&manifest.version) else {
        return skip(format!("invalid manifest version '{}'", manifest.version));
    };
    let Some(min_shell_ver) = parse_semver(&manifest.min_shell_version) else {
        return skip(format!(
            "invalid manifest minShellVersion '{}'",
            manifest.min_shell_version
        ));
    };
    if min_shell_ver > shell_ver {
        return skip(format!(
            "shell version {} is older than required minShellVersion {}",
            shell_version, manifest.min_shell_version
        ));
    }
    let is_rolling_same_version = manifest_ver == shell_ver
        && manifest.channel.as_deref() == Some("rolling")
        && manifest.seq.unwrap_or(0) > 0;
    if manifest_ver < shell_ver || (manifest_ver == shell_ver && !is_rolling_same_version) {
        return skip(format!(
            "hot-slot version {} is not newer than shell version {}",
            manifest.version, shell_version
        ));
    }
    if manifest.entry.as_deref() != Some(launcher::PACKAGED_ENTRY) {
        return skip(format!(
            "unexpected manifest entry '{:?}'",
            manifest.entry
        ));
    }
    if !launcher::is_valid_sha256_hex(&manifest.entry_sha256) {
        return skip("malformed manifest entrySha256");
    }

    // 6. Verify packaged entry & host-manifest.json with locked handles and streaming SHA-256.
    // Packaged Node unconditionally requires host-manifest.json, so require both locked handles here
    // rather than spawning a broken hot slot only to crash on boot.
    let slot_entry = slot_dir.join(launcher::PACKAGED_ENTRY);
    let (guards, verified_hex) = match launcher::verify_packaged_entry(
        &slot_dir,
        &slot_entry,
        Some(&manifest.entry_sha256),
    ) {
        Ok(v) => v,
        Err(err) => return skip(err),
    };
    if guards.len() < 2 {
        return skip("missing host-manifest.json in hot slot");
    }

    Some(VerifiedHotSlot {
        slot_id: active_slot,
        host_dir: slot_dir,
        entry: slot_entry,
        entry_sha256: verified_hex,
        guards,
    })
}

fn normalize_canonical(path: PathBuf) -> PathBuf {
    if cfg!(windows) {
        launcher::strip_windows_verbatim(path)
    } else {
        path
    }
}

fn collect_safe_tree(
    root: &Path,
    rel: &Path,
    dirs: &mut Vec<PathBuf>,
    files: &mut Vec<PathBuf>,
) -> Result<(), String> {
    let current = if rel.as_os_str().is_empty() {
        root.to_path_buf()
    } else {
        root.join(rel)
    };
    let entries = fs::read_dir(&current)
        .map_err(|_| format!("cannot read directory {}", current.display()))?;
    for entry_res in entries {
        let entry = entry_res.map_err(|_| "cannot inspect directory entry".to_string())?;
        let name = entry.file_name();
        let entry_path = entry.path();
        let meta = fs::symlink_metadata(&entry_path)
            .map_err(|_| format!("cannot stat {}", entry_path.display()))?;
        if meta.file_type().is_symlink() {
            return Err(format!("refusing symlink entry {}", entry_path.display()));
        }
        let child_rel = if rel.as_os_str().is_empty() {
            PathBuf::from(&name)
        } else {
            rel.join(&name)
        };
        if meta.file_type().is_dir() {
            dirs.push(child_rel.clone());
            collect_safe_tree(root, &child_rel, dirs, files)?;
        } else if meta.file_type().is_file() {
            files.push(child_rel);
        } else {
            return Err(format!("refusing non-regular entry {}", entry_path.display()));
        }
    }
    Ok(())
}

fn verify_no_symlinks_under(dir: &Path) -> Result<(), String> {
    let entries = fs::read_dir(dir)
        .map_err(|_| format!("cannot read target UI directory {}", dir.display()))?;
    for entry_res in entries {
        let entry = entry_res.map_err(|_| "cannot inspect target UI entry".to_string())?;
        let entry_path = entry.path();
        let meta = fs::symlink_metadata(&entry_path)
            .map_err(|_| format!("cannot stat target UI entry {}", entry_path.display()))?;
        if meta.file_type().is_symlink() {
            return Err(format!("refusing symlink in target UI dir {}", entry_path.display()));
        }
        if meta.file_type().is_dir() {
            verify_no_symlinks_under(&entry_path)?;
        }
    }
    Ok(())
}

fn restore_ui_backup(
    canonical_slots_dir: &Path,
    ui_backup_dir_raw: &str,
    ui_target_dir_raw: &str,
    expected_ui_target_dir: &Path,
) -> Result<(), String> {
    let ui_backup_root = canonical_slots_dir.join(UI_BACKUP_SUBDIR);
    let root_meta = fs::symlink_metadata(&ui_backup_root)
        .map_err(|_| "ui-backup root directory not found".to_string())?;
    if root_meta.file_type().is_symlink() || !root_meta.file_type().is_dir() {
        return Err("ui-backup root is a symlink or non-directory".into());
    }
    let canonical_backup_root = normalize_canonical(
        ui_backup_root
            .canonicalize()
            .map_err(|_| "cannot canonicalize ui-backup root".to_string())?,
    );

    let backup_path = PathBuf::from(ui_backup_dir_raw.trim());
    let backup_meta = fs::symlink_metadata(&backup_path)
        .map_err(|_| "uiBackupDir not found".to_string())?;
    if backup_meta.file_type().is_symlink() || !backup_meta.file_type().is_dir() {
        return Err("uiBackupDir is a symlink or non-directory".into());
    }
    let canonical_backup = normalize_canonical(
        backup_path
            .canonicalize()
            .map_err(|_| "cannot canonicalize uiBackupDir".to_string())?,
    );
    if !launcher::same_location(&backup_path, &canonical_backup) {
        return Err("uiBackupDir contains a redirected or symlinked path component".into());
    }
    if !canonical_backup.starts_with(&canonical_backup_root)
        || canonical_backup == canonical_backup_root
    {
        return Err("uiBackupDir escapes hot-slots/ui-backup".into());
    }
    // Check intermediate directories between ui-backup root and backup_path.
    let rel_from_root = canonical_backup
        .strip_prefix(&canonical_backup_root)
        .map_err(|_| "uiBackupDir escapes hot-slots/ui-backup".to_string())?;
    let mut cursor = canonical_backup_root.clone();
    for comp in rel_from_root.components() {
        cursor.push(comp);
        let m = fs::symlink_metadata(&cursor)
            .map_err(|_| "cannot inspect uiBackupDir ancestor".to_string())?;
        if m.file_type().is_symlink() || !m.file_type().is_dir() {
            return Err("uiBackupDir ancestor is a symlink or non-directory".into());
        }
    }

    let backup_bundle = canonical_backup.join(UI_BUNDLE_FILE);
    let bundle_meta = fs::symlink_metadata(&backup_bundle)
        .map_err(|_| "uiBackupDir missing bundle.nshc".to_string())?;
    if bundle_meta.file_type().is_symlink() || !bundle_meta.file_type().is_file() {
        return Err("uiBackupDir bundle.nshc is a symlink or non-regular file".into());
    }

    let mut rel_dirs = Vec::new();
    let mut rel_files = Vec::new();
    collect_safe_tree(&canonical_backup, Path::new(""), &mut rel_dirs, &mut rel_files)?;

    let target_path = PathBuf::from(ui_target_dir_raw.trim());
    let target_meta = fs::symlink_metadata(&target_path)
        .map_err(|_| "uiTargetDir not found".to_string())?;
    if target_meta.file_type().is_symlink() || !target_meta.file_type().is_dir() {
        return Err("uiTargetDir is a symlink or non-directory".into());
    }
    let expected_meta = fs::symlink_metadata(expected_ui_target_dir)
        .map_err(|_| "expected DRONE_NSH_UI_DIR not found".to_string())?;
    if expected_meta.file_type().is_symlink() || !expected_meta.file_type().is_dir() {
        return Err("expected DRONE_NSH_UI_DIR is a symlink or non-directory".into());
    }
    let canonical_target = normalize_canonical(
        target_path
            .canonicalize()
            .map_err(|_| "cannot canonicalize uiTargetDir".to_string())?,
    );
    let canonical_expected = normalize_canonical(
        expected_ui_target_dir
            .canonicalize()
            .map_err(|_| "cannot canonicalize expected DRONE_NSH_UI_DIR".to_string())?,
    );
    if !launcher::same_location(&target_path, &canonical_target) {
        return Err("uiTargetDir contains a redirected or symlinked path component".into());
    }
    if canonical_target != canonical_expected {
        return Err("uiTargetDir does not match current DRONE_NSH_UI_DIR".into());
    }
    verify_no_symlinks_under(&canonical_target)?;

    for rel_dir in &rel_dirs {
        let dest_dir = canonical_target.join(rel_dir);
        fs::create_dir_all(&dest_dir)
            .map_err(|_| format!("cannot create restored UI dir {}", dest_dir.display()))?;
    }
    for rel_file in &rel_files {
        let src_file = canonical_backup.join(rel_file);
        let dest_file = canonical_target.join(rel_file);
        if let Ok(dest_meta) = fs::symlink_metadata(&dest_file) {
            if dest_meta.file_type().is_symlink() {
                return Err(format!("refusing to overwrite symlink {}", dest_file.display()));
            }
        }
        fs::copy(&src_file, &dest_file)
            .map_err(|_| format!("cannot restore UI file {}", rel_file.display()))?;
    }
    Ok(())
}

static ROLLBACK_TMP_COUNTER: AtomicU64 = AtomicU64::new(0);

fn write_temp_file_exclusive(tmp_path: &Path, bytes: &[u8]) -> Result<(), String> {
    use std::io::Write;
    let mut opts = OpenOptions::new();
    opts.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        opts.mode(0o600);
    }
    let mut file = opts
        .open(tmp_path)
        .map_err(|_| "cannot create temporary rollback state.json".to_string())?;
    let write_res = (|| -> std::io::Result<()> {
        file.write_all(bytes)?;
        file.sync_all()?;
        Ok(())
    })();
    drop(file);
    if write_res.is_err() {
        let _ = fs::remove_file(tmp_path);
        return Err("cannot write temporary rollback state.json".to_string());
    }
    Ok(())
}

pub(crate) fn rollback_active_hot_slot_in(
    slots_dir: &Path,
    expected_ui_target_dir: Option<&Path>,
) -> Result<RollbackOutcome, String> {
    let dir_meta = fs::symlink_metadata(slots_dir)
        .map_err(|_| "hot-slots directory not found".to_string())?;
    if dir_meta.file_type().is_symlink() || !dir_meta.file_type().is_dir() {
        return Err("hot-slots directory is a symlink or non-directory".into());
    }
    let canonical_slots_dir = normalize_canonical(
        slots_dir
            .canonicalize()
            .map_err(|_| "cannot canonicalize hot-slots directory".to_string())?,
    );

    let state_path = canonical_slots_dir.join(STATE_FILE);
    let (state_file, state_raw) =
        read_regular_file_bounded(&state_path, MAX_STATE_BYTES, STATE_FILE)?;
    // Release locked read-only handle before atomic rename (critical on Windows share_mode(1)).
    drop(state_file);
    let state: HotSlotState =
        serde_json::from_slice(&state_raw).map_err(|_| "malformed state.json".to_string())?;
    let mut state_json: serde_json::Value =
        serde_json::from_slice(&state_raw).map_err(|_| "malformed state.json".to_string())?;

    let mut ui_restored = false;
    if let (Some(backup_dir), Some(target_dir)) = (
        state.ui_backup_dir.as_deref().map(str::trim).filter(|s| !s.is_empty()),
        state.ui_target_dir.as_deref().map(str::trim).filter(|s| !s.is_empty()),
    ) {
        if let Some(expected_ui) = expected_ui_target_dir {
            match restore_ui_backup(&canonical_slots_dir, backup_dir, target_dir, expected_ui) {
                Ok(()) => {
                    ui_restored = true;
                    eprintln!(
                        "[drone-nsh] hot-slot rollback restored UI bundle from {backup_dir}"
                    );
                }
                Err(err) => {
                    eprintln!("[drone-nsh] hot-slot UI rollback refused: {err}");
                }
            }
        }
    }

    let obj = state_json
        .as_object_mut()
        .ok_or_else(|| "state.json root must be an object".to_string())?;
    obj.insert("activeSlot".to_string(), serde_json::Value::Null);
    obj.insert("activeVersion".to_string(), serde_json::Value::Null);
    obj.insert("activeSeq".to_string(), serde_json::Value::from(0));
    obj.insert("activeCommitSha".to_string(), serde_json::Value::Null);
    obj.insert("stagedSlot".to_string(), serde_json::Value::Null);
    obj.insert("stagedVersion".to_string(), serde_json::Value::Null);
    obj.insert("stagedSeq".to_string(), serde_json::Value::from(0));
    obj.insert("stagedCommitSha".to_string(), serde_json::Value::Null);
    obj.insert("stagedAt".to_string(), serde_json::Value::Null);
    obj.insert("stagedUiReady".to_string(), serde_json::Value::Bool(false));
    if ui_restored {
        obj.insert("uiHotApplied".to_string(), serde_json::Value::Bool(false));
        obj.insert("uiBundleSha256".to_string(), serde_json::Value::Null);
    }
    obj.remove("uiBackupDir");
    obj.remove("uiTargetDir");

    let serialized = serde_json::to_vec_pretty(&state_json)
        .map_err(|_| "cannot serialize updated state.json".to_string())?;
    let tmp_seq = ROLLBACK_TMP_COUNTER.fetch_add(1, AtomicOrdering::Relaxed);
    let tmp_path = canonical_slots_dir.join(format!(
        "{STATE_FILE}.rollback.{}.{tmp_seq}.tmp",
        std::process::id()
    ));
    write_temp_file_exclusive(&tmp_path, &serialized)?;
    let pre_rename_meta = match fs::symlink_metadata(&state_path) {
        Ok(m) => m,
        Err(_) => {
            let _ = fs::remove_file(&tmp_path);
            return Err("state.json disappeared before rollback rename".to_string());
        }
    };
    if pre_rename_meta.file_type().is_symlink() || !pre_rename_meta.file_type().is_file() {
        let _ = fs::remove_file(&tmp_path);
        return Err("refusing to overwrite symlink state.json".into());
    }
    if fs::rename(&tmp_path, &state_path).is_err() {
        let _ = fs::remove_file(&tmp_path);
        return Err("cannot replace state.json during rollback".to_string());
    }

    Ok(RollbackOutcome {
        state_cleared: true,
        ui_restored,
    })
}

#[cfg(not(test))]
pub(crate) fn rollback_active_hot_slot() {
    let Some(slots_dir) =
        resolve_hot_slots_dir_for_os(std::env::consts::OS, |key| std::env::var_os(key))
    else {
        return;
    };
    let expected_ui = launcher::resolve_current_packaged_ui_dir();
    if let Err(err) = rollback_active_hot_slot_in(&slots_dir, expected_ui.as_deref()) {
        eprintln!("[drone-nsh] hot-slot rollback skipped: {err}");
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use ed25519_dalek::{Signer, SigningKey};
    use sha2::{Digest, Sha256};
    use std::collections::HashMap;
    use std::sync::atomic::{AtomicU64, Ordering};

    static TEST_COUNTER: AtomicU64 = AtomicU64::new(0);

    fn make_temp_dir(prefix: &str) -> PathBuf {
        let id = TEST_COUNTER.fetch_add(1, Ordering::Relaxed);
        let dir = launcher::strip_windows_verbatim(std::env::temp_dir().canonicalize().unwrap())
            .join(format!(
                "drone-nsh-hotslot-{prefix}-{}-{id}",
                std::process::id()
            ));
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

    fn test_signing_key(seed: u8) -> SigningKey {
        SigningKey::from_bytes(&[seed; 32])
    }

    fn create_signed_slot_with_channel(
        slots_dir: &Path,
        slot_id: &str,
        signing_key: &SigningKey,
        version: &str,
        min_shell_version: &str,
        channel: Option<&str>,
        seq: Option<u64>,
        entry_payload: &[u8],
    ) -> (PathBuf, String) {
        let slot_dir = slots_dir.join(SLOTS_SUBDIR).join(slot_id);
        fs::create_dir_all(&slot_dir).unwrap();
        fs::write(
            slots_dir.join(STATE_FILE),
            format!(r#"{{"activeSlot":"{slot_id}"}}"#),
        )
        .unwrap();

        let entry_path = slot_dir.join(launcher::PACKAGED_ENTRY);
        fs::write(&entry_path, entry_payload).unwrap();
        let entry_sha256 = sha256_hex(entry_payload);

        fs::write(
            slot_dir.join("host-manifest.json"),
            format!(
                r#"{{"entry":"{}","entrySha256":"{}"}}"#,
                launcher::PACKAGED_ENTRY,
                entry_sha256
            ),
        )
        .unwrap();

        let mut extra = String::new();
        if let Some(ch) = channel {
            extra.push_str(&format!(r#","channel":"{ch}""#));
        }
        if let Some(s) = seq {
            extra.push_str(&format!(r#","seq":{s}"#));
        }
        let manifest_json = format!(
            r#"{{"schemaVersion":1,"keyId":"v1","version":"{version}","minShellVersion":"{min_shell_version}","entry":"{}","entrySha256":"{entry_sha256}"{extra}}}"#,
            launcher::PACKAGED_ENTRY
        );
        let manifest_bytes = manifest_json.as_bytes();
        let sig = signing_key.sign(manifest_bytes);
        let sig_b64 = base64::engine::general_purpose::STANDARD.encode(sig.to_bytes());

        fs::write(slot_dir.join(CORE_MANIFEST_FILE), manifest_bytes).unwrap();
        fs::write(slot_dir.join(CORE_MANIFEST_SIG_FILE), format!("{sig_b64}\n")).unwrap();

        (slot_dir, entry_sha256)
    }

    fn create_signed_slot(
        slots_dir: &Path,
        slot_id: &str,
        signing_key: &SigningKey,
        version: &str,
        min_shell_version: &str,
        entry_payload: &[u8],
    ) -> (PathBuf, String) {
        create_signed_slot_with_channel(
            slots_dir,
            slot_id,
            signing_key,
            version,
            min_shell_version,
            None,
            None,
            entry_payload,
        )
    }

    #[test]
    fn public_key_v1_matches_spki_der_tail() {
        let spki_b64 = "MCowBQYDK2VwAyEAyaIpEl9N2NZ8t/enk0q8OM5Fm2BrZEyCdmqe26+VQp4=";
        let spki_der = base64::engine::general_purpose::STANDARD
            .decode(spki_b64)
            .expect("valid SPKI base64");
        assert_eq!(spki_der.len(), 44, "Ed25519 SPKI DER must be 44 bytes");
        assert_eq!(
            &spki_der[spki_der.len() - 32..],
            &PUBLIC_KEY_V1,
            "PUBLIC_KEY_V1 must match last 32 bytes of SPKI DER"
        );
        assert!(VerifyingKey::from_bytes(&PUBLIC_KEY_V1).is_ok());
    }

    #[test]
    fn semver_ordering_matches_rules() {
        assert!(parse_semver("0.40.3").unwrap() > parse_semver("0.40.2").unwrap());
        assert!(parse_semver("0.40.2").unwrap() > parse_semver("0.40.2-beta.1").unwrap());
        assert!(parse_semver("0.40.2-beta.2").unwrap() > parse_semver("0.40.2-beta.1").unwrap());
        assert!(parse_semver("0.40.2-beta.10").unwrap() > parse_semver("0.40.2-beta.2").unwrap());
        assert!(parse_semver("0.40.2-rc.1").unwrap() > parse_semver("0.40.2-beta.9").unwrap());
        assert_eq!(
            parse_semver("v0.40.2").unwrap(),
            parse_semver("0.40.2").unwrap()
        );
        assert!(parse_semver("0.40").is_none());
        assert!(parse_semver("not-semver").is_none());
    }

    #[test]
    fn valid_signed_hot_slot_verifies_and_returns_handles() {
        let slots_dir = make_temp_dir("valid");
        let sk = test_signing_key(7);
        let pk = sk.verifying_key().to_bytes();
        let payload = b"console.log('hot-slot-v0.40.3');\n";
        let (expected_slot_dir, expected_sha) =
            create_signed_slot(&slots_dir, "slot-a", &sk, "0.40.3", "0.40.0", payload);

        let verified = resolve_verified_hot_slot_in(&slots_dir, "0.40.2", &pk)
            .expect("valid hot slot should verify");
        assert_eq!(verified.slot_id, "slot-a");
        assert_eq!(verified.host_dir, expected_slot_dir);
        assert_eq!(
            verified.entry,
            expected_slot_dir.join(launcher::PACKAGED_ENTRY)
        );
        assert_eq!(verified.entry_sha256, expected_sha);
        assert_eq!(verified.guards.len(), 2);

        drop(verified);
        fs::remove_dir_all(slots_dir).unwrap();
    }

    #[test]
    fn single_byte_tamper_in_entry_is_rejected() {
        let slots_dir = make_temp_dir("tamper-entry");
        let sk = test_signing_key(11);
        let pk = sk.verifying_key().to_bytes();
        let payload = b"console.log('clean');\n";
        let (slot_dir, _) =
            create_signed_slot(&slots_dir, "slot-b", &sk, "0.40.3", "0.40.0", payload);

        let mut tampered = payload.to_vec();
        tampered[0] ^= 0x01;
        fs::write(slot_dir.join(launcher::PACKAGED_ENTRY), &tampered).unwrap();

        assert!(resolve_verified_hot_slot_in(&slots_dir, "0.40.2", &pk).is_none());
        fs::remove_dir_all(slots_dir).unwrap();
    }

    #[test]
    fn single_byte_tamper_in_manifest_fails_ed25519() {
        let slots_dir = make_temp_dir("tamper-manifest");
        let sk = test_signing_key(13);
        let pk = sk.verifying_key().to_bytes();
        let (slot_dir, _) = create_signed_slot(
            &slots_dir,
            "slot-c",
            &sk,
            "0.40.3",
            "0.40.0",
            b"export {};\n",
        );

        let manifest_path = slot_dir.join(CORE_MANIFEST_FILE);
        let mut raw = fs::read(&manifest_path).unwrap();
        let idx = raw.iter().position(|&b| b == b'3').unwrap();
        raw[idx] = b'4';
        fs::write(&manifest_path, &raw).unwrap();

        assert!(resolve_verified_hot_slot_in(&slots_dir, "0.40.2", &pk).is_none());
        fs::remove_dir_all(slots_dir).unwrap();
    }

    #[test]
    fn wrong_key_invalid_base64_and_wrong_length_sig_rejected() {
        let slots_dir = make_temp_dir("bad-sig");
        let sk = test_signing_key(17);
        let wrong_pk = test_signing_key(19).verifying_key().to_bytes();
        let pk = sk.verifying_key().to_bytes();
        let (slot_dir, _) = create_signed_slot(
            &slots_dir,
            "slot-d",
            &sk,
            "0.40.3",
            "0.40.0",
            b"export {};\n",
        );

        // Wrong public key
        assert!(resolve_verified_hot_slot_in(&slots_dir, "0.40.2", &wrong_pk).is_none());

        // Invalid base64
        fs::write(slot_dir.join(CORE_MANIFEST_SIG_FILE), "!!!not-base64!!!").unwrap();
        assert!(resolve_verified_hot_slot_in(&slots_dir, "0.40.2", &pk).is_none());

        // Valid base64 but wrong length (32 bytes instead of 64)
        let short_sig = base64::engine::general_purpose::STANDARD.encode([0u8; 32]);
        fs::write(slot_dir.join(CORE_MANIFEST_SIG_FILE), short_sig).unwrap();
        assert!(resolve_verified_hot_slot_in(&slots_dir, "0.40.2", &pk).is_none());

        fs::remove_dir_all(slots_dir).unwrap();
    }

    #[test]
    fn shell_version_precedence_skips_same_or_older_hot_slot() {
        let slots_dir = make_temp_dir("shell-newer");
        let sk = test_signing_key(23);
        let pk = sk.verifying_key().to_bytes();
        create_signed_slot(
            &slots_dir,
            "slot-e",
            &sk,
            "0.40.2",
            "0.40.0",
            b"export {};\n",
        );

        // Same version -> skip
        assert!(resolve_verified_hot_slot_in(&slots_dir, "0.40.2", &pk).is_none());
        // Newer shell (e.g. upgraded DMG/ZIP 0.40.3) -> skip old 0.40.2 hot slot
        assert!(resolve_verified_hot_slot_in(&slots_dir, "0.40.3", &pk).is_none());
        // Prerelease shell 0.40.2-beta.1 < 0.40.2 -> allowed
        assert!(resolve_verified_hot_slot_in(&slots_dir, "0.40.2-beta.1", &pk).is_some());

        fs::remove_dir_all(slots_dir).unwrap();
    }

    #[test]
    fn min_shell_version_gate_rejects_old_shell() {
        let slots_dir = make_temp_dir("min-shell");
        let sk = test_signing_key(29);
        let pk = sk.verifying_key().to_bytes();
        create_signed_slot(
            &slots_dir,
            "slot-f",
            &sk,
            "0.41.0",
            "0.40.5",
            b"export {};\n",
        );

        assert!(resolve_verified_hot_slot_in(&slots_dir, "0.40.4", &pk).is_none());
        assert!(resolve_verified_hot_slot_in(&slots_dir, "0.40.5", &pk).is_some());

        fs::remove_dir_all(slots_dir).unwrap();
    }

    #[test]
    fn rejects_traversal_active_slot_and_symlink_slot_dir() {
        let slots_dir = make_temp_dir("traversal");
        let sk = test_signing_key(31);
        let pk = sk.verifying_key().to_bytes();
        let (real_slot, _) = create_signed_slot(
            &slots_dir,
            "slot-real",
            &sk,
            "0.40.3",
            "0.40.0",
            b"export {};\n",
        );

        for bad_slot in ["../escape", "a/b", "..", ".", "slot..bad", "slot\\evil"] {
            fs::write(
                slots_dir.join(STATE_FILE),
                format!(r#"{{"activeSlot":"{}"}}"#, bad_slot.replace('\\', r"\\")),
            )
            .unwrap();
            assert!(
                resolve_verified_hot_slot_in(&slots_dir, "0.40.2", &pk).is_none(),
                "expected rejection for activeSlot '{bad_slot}'"
            );
        }

        #[cfg(unix)]
        {
            let link_slot = slots_dir.join(SLOTS_SUBDIR).join("slot-link");
            std::os::unix::fs::symlink(&real_slot, &link_slot).unwrap();
            fs::write(
                slots_dir.join(STATE_FILE),
                r#"{"activeSlot":"slot-link"}"#,
            )
            .unwrap();
            assert!(resolve_verified_hot_slot_in(&slots_dir, "0.40.2", &pk).is_none());
        }

        let _ = real_slot;
        fs::remove_dir_all(slots_dir).unwrap();
    }

    #[test]
    fn resolves_hot_slots_dir_on_unix_and_windows() {
        let mut unix_env: HashMap<&str, OsString> = HashMap::new();
        unix_env.insert("HOME", OsString::from("/Users/researcher"));
        assert_eq!(
            resolve_hot_slots_dir_for_os("macos", |k| unix_env.get(k).cloned()),
            Some(PathBuf::from(
                "/Users/researcher/.pi/agent/drone/nsh/hot-slots"
            ))
        );

        let mut win_env: HashMap<&str, OsString> = HashMap::new();
        win_env.insert("USERPROFILE", OsString::from(r"C:\Users\researcher"));
        assert_eq!(
            resolve_hot_slots_dir_for_os("windows", |k| win_env.get(k).cloned()),
            Some(PathBuf::from(
                r"C:\Users\researcher\.pi\agent\drone\nsh\hot-slots"
            ))
        );
        win_env.insert("USERPROFILE", OsString::from(r"C:\Users\researcher/"));
        assert_eq!(
            resolve_hot_slots_dir_for_os("windows", |k| win_env.get(k).cloned()),
            Some(PathBuf::from(
                r"C:\Users\researcher\.pi\agent\drone\nsh\hot-slots"
            ))
        );

        win_env.remove("USERPROFILE");
        win_env.insert("HOMEDRIVE", OsString::from("D:"));
        win_env.insert("HOMEPATH", OsString::from(r"\Users\lab"));
        assert_eq!(
            resolve_hot_slots_dir_for_os("windows", |k| win_env.get(k).cloned()),
            Some(PathBuf::from(
                r"D:\Users\lab\.pi\agent\drone\nsh\hot-slots"
            ))
        );

        // Poisoned Windows path rejected when no valid fallback exists
        let mut poisoned_win: HashMap<&str, OsString> = HashMap::new();
        poisoned_win.insert("USERPROFILE", OsString::from(r"\\attacker.invalid\share"));
        assert_eq!(
            resolve_hot_slots_dir_for_os("windows", |k| poisoned_win.get(k).cloned()),
            None
        );
        poisoned_win.insert("USERPROFILE", OsString::from(r"C:\Users\..\Evil"));
        assert_eq!(
            resolve_hot_slots_dir_for_os("windows", |k| poisoned_win.get(k).cloned()),
            None
        );
    }

    #[test]
    fn missing_host_manifest_in_hot_slot_is_rejected_before_spawn() {
        let slots_dir = make_temp_dir("missing-host-manifest");
        let sk = test_signing_key(37);
        let pk = sk.verifying_key().to_bytes();
        let (slot_dir, _) = create_signed_slot(
            &slots_dir,
            "slot-no-hm",
            &sk,
            "0.40.3",
            "0.40.0",
            b"export {};\n",
        );

        fs::remove_file(slot_dir.join("host-manifest.json")).unwrap();
        assert!(resolve_verified_hot_slot_in(&slots_dir, "0.40.2", &pk).is_none());

        fs::remove_dir_all(slots_dir).unwrap();
    }

    #[test]
    fn rolling_channel_allows_same_version_with_positive_seq_only() {
        let slots_dir = make_temp_dir("rolling-same-ver");
        let sk = test_signing_key(41);
        let pk = sk.verifying_key().to_bytes();

        // Same version + rolling + seq > 0 -> ALLOWED
        create_signed_slot_with_channel(
            &slots_dir,
            "slot-roll-1",
            &sk,
            "0.40.5",
            "0.40.0",
            Some("rolling"),
            Some(12),
            b"console.log('rolling-seq-12');\n",
        );
        let verified = resolve_verified_hot_slot_in(&slots_dir, "0.40.5", &pk)
            .expect("rolling same-version hot slot with seq > 0 should verify");
        assert_eq!(verified.slot_id, "slot-roll-1");
        drop(verified);

        // Newer shell (0.40.6 > 0.40.5) -> SKIP even for rolling!
        assert!(
            resolve_verified_hot_slot_in(&slots_dir, "0.40.6", &pk).is_none(),
            "newer shell must still skip older rolling hot slot"
        );

        // Same version + rolling + seq == 0 -> SKIP
        create_signed_slot_with_channel(
            &slots_dir,
            "slot-roll-zero",
            &sk,
            "0.40.5",
            "0.40.0",
            Some("rolling"),
            Some(0),
            b"console.log('rolling-seq-0');\n",
        );
        assert!(resolve_verified_hot_slot_in(&slots_dir, "0.40.5", &pk).is_none());

        // Same version + rolling + missing seq -> SKIP
        create_signed_slot_with_channel(
            &slots_dir,
            "slot-roll-noseq",
            &sk,
            "0.40.5",
            "0.40.0",
            Some("rolling"),
            None,
            b"console.log('rolling-no-seq');\n",
        );
        assert!(resolve_verified_hot_slot_in(&slots_dir, "0.40.5", &pk).is_none());

        // Same version + stable + seq > 0 -> SKIP
        create_signed_slot_with_channel(
            &slots_dir,
            "slot-stable",
            &sk,
            "0.40.5",
            "0.40.0",
            Some("stable"),
            Some(99),
            b"console.log('stable-same-ver');\n",
        );
        assert!(resolve_verified_hot_slot_in(&slots_dir, "0.40.5", &pk).is_none());

        fs::remove_dir_all(slots_dir).unwrap();
    }

    #[test]
    fn rollback_restores_ui_backup_and_clears_state_fields() {
        let root = make_temp_dir("rollback-ui-ok");
        let slots_dir = root.join("hot-slots");
        let backup_dir = slots_dir.join(UI_BACKUP_SUBDIR).join("bak-2026");
        let target_dir = root.join("Drone.app/Contents/Resources/nsh");
        fs::create_dir_all(backup_dir.join("assets")).unwrap();
        fs::create_dir_all(target_dir.join("assets")).unwrap();

        fs::write(backup_dir.join(UI_BUNDLE_FILE), b"good-ui-bundle").unwrap();
        fs::write(backup_dir.join("assets/icon.png"), b"good-icon").unwrap();
        fs::write(target_dir.join(UI_BUNDLE_FILE), b"broken-ui-bundle").unwrap();
        fs::write(target_dir.join("assets/icon.png"), b"broken-icon").unwrap();

        let state_json = serde_json::json!({
            "activeSlot": "slot-b",
            "activeVersion": "0.40.5",
            "activeSeq": 18,
            "activeCommitSha": "a8f3c19",
            "stagedSlot": "slot-c",
            "stagedVersion": "0.40.6",
            "stagedSeq": 19,
            "stagedCommitSha": "b9e4d20",
            "stagedAt": "2026-12-28T00:00:00Z",
            "stagedUiReady": true,
            "highWaterSeq": 18,
            "rollingHighWaterSeq": 18,
            "channel": "rolling",
            "skippedVersion": "0.40.4",
            "skippedSeq": 17,
            "preferences": { "autoDownloadUpdates": false, "checkInterval": "daily" },
            "uiHotApplied": true,
            "uiBundleSha256": "deadbeef",
            "uiBackupDir": backup_dir.to_string_lossy(),
            "uiTargetDir": target_dir.to_string_lossy(),
        });
        fs::write(
            slots_dir.join(STATE_FILE),
            serde_json::to_vec_pretty(&state_json).unwrap(),
        )
        .unwrap();

        let outcome = rollback_active_hot_slot_in(&slots_dir, Some(&target_dir))
            .expect("rollback should succeed");
        assert_eq!(
            outcome,
            RollbackOutcome {
                state_cleared: true,
                ui_restored: true,
            }
        );
        assert_eq!(
            fs::read(target_dir.join(UI_BUNDLE_FILE)).unwrap(),
            b"good-ui-bundle"
        );
        assert_eq!(
            fs::read(target_dir.join("assets/icon.png")).unwrap(),
            b"good-icon"
        );

        let updated: serde_json::Value =
            serde_json::from_slice(&fs::read(slots_dir.join(STATE_FILE)).unwrap()).unwrap();
        assert!(updated["activeSlot"].is_null());
        assert!(updated["activeVersion"].is_null());
        assert_eq!(updated["activeSeq"], 0);
        assert!(updated["activeCommitSha"].is_null());
        assert!(updated["stagedSlot"].is_null());
        assert!(updated["stagedVersion"].is_null());
        assert_eq!(updated["stagedSeq"], 0);
        assert!(updated["stagedCommitSha"].is_null());
        assert!(updated["stagedAt"].is_null());
        assert_eq!(updated["stagedUiReady"], false);
        assert_eq!(updated["uiHotApplied"], false);
        assert!(updated["uiBundleSha256"].is_null());
        assert!(updated.get("uiBackupDir").is_none());
        assert!(updated.get("uiTargetDir").is_none());
        assert_eq!(updated["highWaterSeq"], 18);
        assert_eq!(updated["rollingHighWaterSeq"], 18);
        assert_eq!(updated["channel"], "rolling");
        assert_eq!(updated["skippedVersion"], "0.40.4");
        assert_eq!(updated["skippedSeq"], 17);
        assert_eq!(updated["preferences"]["autoDownloadUpdates"], false);
        assert_eq!(updated["preferences"]["checkInterval"], "daily");
        // Verify zero orphan rollback temp files remain in hot-slots dir.
        let leftover_tmps: Vec<_> = fs::read_dir(&slots_dir)
            .unwrap()
            .filter_map(|e| e.ok())
            .filter(|e| e.file_name().to_string_lossy().ends_with(".tmp"))
            .collect();
        assert!(leftover_tmps.is_empty());

        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn rollback_refuses_escaped_mismatched_and_symlink_ui_paths() {
        let root = make_temp_dir("rollback-ui-sec");
        let slots_dir = root.join("hot-slots");
        let backup_root = slots_dir.join(UI_BACKUP_SUBDIR);
        let outside_backup = root.join("outside-backup");
        let target_dir = root.join("app/nsh");
        let other_dir = root.join("other/nsh");
        fs::create_dir_all(&backup_root).unwrap();
        fs::create_dir_all(&outside_backup).unwrap();
        fs::create_dir_all(&target_dir).unwrap();
        fs::create_dir_all(&other_dir).unwrap();

        fs::write(outside_backup.join(UI_BUNDLE_FILE), b"evil-bundle").unwrap();
        fs::write(target_dir.join(UI_BUNDLE_FILE), b"original-bundle").unwrap();

        // 1. Escaped uiBackupDir outside hot-slots/ui-backup -> refused
        let state_escape = serde_json::json!({
            "activeSlot": "slot-b",
            "uiBackupDir": outside_backup.to_string_lossy(),
            "uiTargetDir": target_dir.to_string_lossy(),
        });
        fs::write(
            slots_dir.join(STATE_FILE),
            serde_json::to_vec(&state_escape).unwrap(),
        )
        .unwrap();
        let out1 = rollback_active_hot_slot_in(&slots_dir, Some(&target_dir)).unwrap();
        assert!(out1.state_cleared);
        assert!(!out1.ui_restored);
        assert_eq!(
            fs::read(target_dir.join(UI_BUNDLE_FILE)).unwrap(),
            b"original-bundle"
        );

        // 2. Mismatched uiTargetDir != expected DRONE_NSH_UI_DIR -> refused
        let valid_backup = backup_root.join("bak-valid");
        fs::create_dir_all(&valid_backup).unwrap();
        fs::write(valid_backup.join(UI_BUNDLE_FILE), b"backup-bundle").unwrap();
        let state_mismatch = serde_json::json!({
            "activeSlot": "slot-b",
            "uiBackupDir": valid_backup.to_string_lossy(),
            "uiTargetDir": other_dir.to_string_lossy(),
        });
        fs::write(
            slots_dir.join(STATE_FILE),
            serde_json::to_vec(&state_mismatch).unwrap(),
        )
        .unwrap();
        let out2 = rollback_active_hot_slot_in(&slots_dir, Some(&target_dir)).unwrap();
        assert!(out2.state_cleared);
        assert!(!out2.ui_restored);
        assert_eq!(
            fs::read(target_dir.join(UI_BUNDLE_FILE)).unwrap(),
            b"original-bundle"
        );

        // 3. Symlink uiBackupDir or symlink file inside backup -> refused
        #[cfg(unix)]
        {
            let link_backup = backup_root.join("bak-link");
            std::os::unix::fs::symlink(&outside_backup, &link_backup).unwrap();
            let state_link = serde_json::json!({
                "activeSlot": "slot-b",
                "uiBackupDir": link_backup.to_string_lossy(),
                "uiTargetDir": target_dir.to_string_lossy(),
            });
            fs::write(
                slots_dir.join(STATE_FILE),
                serde_json::to_vec(&state_link).unwrap(),
            )
            .unwrap();
            let out3 = rollback_active_hot_slot_in(&slots_dir, Some(&target_dir)).unwrap();
            assert!(out3.state_cleared);
            assert!(!out3.ui_restored);
            assert_eq!(
                fs::read(target_dir.join(UI_BUNDLE_FILE)).unwrap(),
                b"original-bundle"
            );

            let poisoned_backup = backup_root.join("bak-symlink-file");
            fs::create_dir_all(&poisoned_backup).unwrap();
            fs::write(poisoned_backup.join(UI_BUNDLE_FILE), b"backup-bundle").unwrap();
            std::os::unix::fs::symlink(
                outside_backup.join(UI_BUNDLE_FILE),
                poisoned_backup.join("evil-link"),
            )
            .unwrap();
            let state_poison = serde_json::json!({
                "activeSlot": "slot-b",
                "uiBackupDir": poisoned_backup.to_string_lossy(),
                "uiTargetDir": target_dir.to_string_lossy(),
            });
            fs::write(
                slots_dir.join(STATE_FILE),
                serde_json::to_vec(&state_poison).unwrap(),
            )
            .unwrap();
            let out4 = rollback_active_hot_slot_in(&slots_dir, Some(&target_dir)).unwrap();
            assert!(out4.state_cleared);
            assert!(!out4.ui_restored);
            assert_eq!(
                fs::read(target_dir.join(UI_BUNDLE_FILE)).unwrap(),
                b"original-bundle"
            );
        }

        fs::remove_dir_all(root).unwrap();
    }
}
