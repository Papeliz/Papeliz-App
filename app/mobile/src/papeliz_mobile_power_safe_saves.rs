// Power-safe whole-file saves and non-overwriting moves and copies for Mobile App Storage.
// Every path is verified against the canonicalized `<app data>/Vaults` directory so neither relative
// traversal nor symlinks can escape the vault root.
//
// Whole-file saves write the full new contents to a unique fixed-length saving file beside the target
// (`.<name hash>-<unique>.papeliz-saving`, 37 ASCII bytes regardless of the target filename's UTF-8
// byte length), flush the file to storage, atomically rename it into place, and sync the parent
// directory on Unix. Failed saves remove their temporary saving file and leave any existing target
// file untouched.
//
// Moves and copies guard target creation against overwriting existing entries so concurrent calls
// cannot clobber a file or folder created at the destination.

use std::borrow::Cow;
use std::fs::OpenOptions;
use std::io::Write;
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Mutex, OnceLock};

use tauri::ipc::{InvokeBody, Request};
use tauri::{AppHandle, Manager, Runtime};

// Matches papelizDesktopSavingFileSuffix in the shared native folder contract so vault listings skip
// any temporary saving file left by an interrupted write.
pub(crate) const PAPELIZ_MOBILE_POWER_SAFE_SAVING_FILE_SUFFIX: &str = ".papeliz-saving";

// The header naming the file a whole-file save writes, percent-encoded as `encodeURIComponent`
// produces it. The request body carries the file bytes as raw bytes (iOS and desktop runs) or a JSON
// byte array (Android WebView IPC).
const PAPELIZ_MOBILE_VAULT_FILE_PATH_HEADER_NAME: &str = "papeliz-mobile-vault-file-path";

const PAPELIZ_MOBILE_VAULTS_FOLDER_NAME: &str = "Vaults";
const PAPELIZ_MOBILE_SAVING_FILE_CREATE_MAX_ATTEMPTS: usize = 16;

static PAPELIZ_MOBILE_SAVING_FILES_NAMED: AtomicU64 = AtomicU64::new(0);

// Serializes destination existence checks, renames, and directory creations inside App Storage so
// concurrent writes, moves, and copies in this process cannot race over the same destination path.
fn papeliz_mobile_vault_entry_mutation_lock() -> &'static Mutex<()> {
    static PAPELIZ_MOBILE_VAULT_ENTRY_MUTATION_LOCK: OnceLock<Mutex<()>> = OnceLock::new();
    PAPELIZ_MOBILE_VAULT_ENTRY_MUTATION_LOCK.get_or_init(|| Mutex::new(()))
}

fn forbidden_papeliz_mobile_vault_path_message(candidate_mobile_path: &Path) -> String {
    format!("forbidden path: {}", candidate_mobile_path.display())
}

fn papeliz_mobile_already_exists_io_error() -> std::io::Error {
    #[cfg(unix)]
    {
        std::io::Error::from_raw_os_error(17)
    }
    #[cfg(windows)]
    {
        std::io::Error::from_raw_os_error(183)
    }
    #[cfg(not(any(unix, windows)))]
    {
        std::io::Error::from(std::io::ErrorKind::AlreadyExists)
    }
}

// FNV-1a over the lowercased file name so a saving file remains identifiable while staying short.
pub(crate) fn papeliz_mobile_saving_file_name_hash(mobile_file_path: &Path) -> u32 {
    let mobile_file_name = mobile_file_path
        .file_name()
        .map(|file_name| file_name.to_string_lossy().to_lowercase())
        .unwrap_or_default();
    mobile_file_name
        .bytes()
        .fold(0x811c_9dc5_u32, |name_hash, name_byte| {
            (name_hash ^ u32::from(name_byte)).wrapping_mul(0x0100_0193)
        })
}

// `.<name hash>-<unique>.papeliz-saving` in the target file's folder: always 37 ASCII bytes so long
// UTF-8 file names near POSIX's 255-byte NAME_MAX never overflow when constructing a temporary path.
pub(crate) fn create_papeliz_mobile_power_safe_saving_file_path(
    mobile_file_path: &Path,
) -> PathBuf {
    let saving_file_number = PAPELIZ_MOBILE_SAVING_FILES_NAMED.fetch_add(1, Ordering::Relaxed);
    let since_1970_nanoseconds = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|since_1970| since_1970.as_nanos() as u64)
        .unwrap_or(0);
    let unique_saving_number = (since_1970_nanoseconds
        ^ (u64::from(std::process::id()) << 32)
        ^ saving_file_number.wrapping_mul(0x9e37_79b9_7f4a_7c15))
        & 0xffff_ffff_ffff;
    let saving_file_name_hash = papeliz_mobile_saving_file_name_hash(mobile_file_path);
    mobile_file_path.with_file_name(format!(
        ".{saving_file_name_hash:08x}-{unique_saving_number:012x}{PAPELIZ_MOBILE_POWER_SAFE_SAVING_FILE_SUFFIX}"
    ))
}

fn open_unique_papeliz_mobile_saving_file(
    mobile_file_path: &Path,
) -> std::io::Result<(PathBuf, std::fs::File)> {
    for attempt_index in 0..PAPELIZ_MOBILE_SAVING_FILE_CREATE_MAX_ATTEMPTS {
        let saving_file_path = create_papeliz_mobile_power_safe_saving_file_path(mobile_file_path);
        match OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&saving_file_path)
        {
            Ok(saving_file) => return Ok((saving_file_path, saving_file)),
            Err(open_error)
                if open_error.kind() == std::io::ErrorKind::AlreadyExists
                    && attempt_index + 1 < PAPELIZ_MOBILE_SAVING_FILE_CREATE_MAX_ATTEMPTS =>
            {
                continue;
            }
            Err(open_error) => return Err(open_error),
        }
    }
    Err(papeliz_mobile_already_exists_io_error())
}

fn remove_papeliz_mobile_saving_file_best_effort(saving_file_path: &Path) {
    if std::fs::symlink_metadata(saving_file_path).is_err() {
        return;
    }
    if let Ok(saving_file_info) = std::fs::metadata(saving_file_path) {
        let mut saving_file_permissions = saving_file_info.permissions();
        if saving_file_permissions.readonly() {
            #[allow(clippy::permissions_set_readonly_false)]
            saving_file_permissions.set_readonly(false);
            let _ = std::fs::set_permissions(saving_file_path, saving_file_permissions);
        }
    }
    let _ = std::fs::remove_file(saving_file_path);
}

#[cfg(unix)]
fn sync_papeliz_mobile_directory(directory_path: &Path) -> std::io::Result<()> {
    std::fs::File::open(directory_path)?.sync_all()
}

#[cfg(not(unix))]
fn sync_papeliz_mobile_directory(_directory_path: &Path) -> std::io::Result<()> {
    Ok(())
}

fn sync_papeliz_mobile_parent_directory(entry_path: &Path) -> std::io::Result<()> {
    if let Some(parent_directory_path) = entry_path.parent() {
        sync_papeliz_mobile_directory(parent_directory_path)?;
    }
    Ok(())
}

#[cfg(not(unix))]
fn sync_papeliz_mobile_replaced_file_best_effort(mobile_file_path: &Path) {
    if let Ok(replaced_file) = OpenOptions::new().write(true).open(mobile_file_path) {
        let _ = replaced_file.sync_all();
    }
}

#[cfg(unix)]
fn sync_papeliz_mobile_replaced_file_best_effort(_mobile_file_path: &Path) {}

fn has_papeliz_mobile_ancestor_within_root(
    canonical_vaults_root: &Path,
    candidate_ancestor_path: &Path,
) -> bool {
    for ancestor_path in candidate_ancestor_path.ancestors() {
        if std::fs::symlink_metadata(ancestor_path).is_ok() {
            return std::fs::canonicalize(ancestor_path)
                .map(|canonical_ancestor| canonical_ancestor.starts_with(canonical_vaults_root))
                .unwrap_or(false);
        }
    }
    false
}

// Resolves `candidate_mobile_path` strictly inside canonicalized `mobile_vaults_root_path`,
// rejecting relative paths, `..` segments, the vaults root itself, paths outside the vaults root,
// dangling symlinks, and any symlink whose target escapes the vaults root.
pub(crate) fn resolve_papeliz_mobile_vault_path_within_root(
    mobile_vaults_root_path: &Path,
    candidate_mobile_path: &Path,
) -> Result<(PathBuf, PathBuf), String> {
    let forbidden_error = || forbidden_papeliz_mobile_vault_path_message(candidate_mobile_path);
    if !candidate_mobile_path.is_absolute() {
        return Err(forbidden_error());
    }
    if candidate_mobile_path
        .components()
        .any(|path_component| matches!(path_component, Component::ParentDir))
    {
        return Err(forbidden_error());
    }
    let canonical_vaults_root =
        std::fs::canonicalize(mobile_vaults_root_path).map_err(|_| forbidden_error())?;

    let (Some(candidate_parent_path), Some(candidate_entry_name)) = (
        candidate_mobile_path.parent(),
        candidate_mobile_path.file_name(),
    ) else {
        return Err(forbidden_error());
    };

    match std::fs::symlink_metadata(candidate_mobile_path) {
        Ok(candidate_metadata) => {
            let canonical_parent_path =
                std::fs::canonicalize(candidate_parent_path).map_err(|_| forbidden_error())?;
            if !canonical_parent_path.starts_with(&canonical_vaults_root) {
                return Err(forbidden_error());
            }
            let canonical_candidate_path =
                std::fs::canonicalize(candidate_mobile_path).map_err(|_| forbidden_error())?;
            if !canonical_candidate_path.starts_with(&canonical_vaults_root)
                || canonical_candidate_path == canonical_vaults_root
            {
                return Err(forbidden_error());
            }
            if candidate_metadata.file_type().is_symlink() {
                return Err(forbidden_error());
            }
            Ok((canonical_vaults_root, canonical_candidate_path))
        }
        Err(metadata_error) if metadata_error.kind() == std::io::ErrorKind::NotFound => {
            match std::fs::canonicalize(candidate_parent_path) {
                Ok(canonical_parent_path) => {
                    if !canonical_parent_path.starts_with(&canonical_vaults_root) {
                        return Err(forbidden_error());
                    }
                    let resolved_candidate_path = canonical_parent_path.join(candidate_entry_name);
                    if resolved_candidate_path == canonical_vaults_root {
                        return Err(forbidden_error());
                    }
                    Ok((canonical_vaults_root, resolved_candidate_path))
                }
                Err(parent_error) => {
                    if !has_papeliz_mobile_ancestor_within_root(
                        &canonical_vaults_root,
                        candidate_parent_path,
                    ) {
                        return Err(forbidden_error());
                    }
                    Err(parent_error.to_string())
                }
            }
        }
        Err(metadata_error) => {
            if !has_papeliz_mobile_ancestor_within_root(
                &canonical_vaults_root,
                candidate_parent_path,
            ) {
                return Err(forbidden_error());
            }
            Err(metadata_error.to_string())
        }
    }
}

fn mobile_app_storage_vaults_root_path<R: Runtime>(
    app_handle: &AppHandle<R>,
) -> Result<PathBuf, String> {
    app_handle
        .path()
        .app_data_dir()
        .map(|app_data_directory| app_data_directory.join(PAPELIZ_MOBILE_VAULTS_FOLDER_NAME))
        .map_err(|app_data_error| format!("forbidden path: {app_data_error}"))
}

// Writes the complete new contents into a unique flushed temporary file beside `mobile_file_path`
// and atomically renames it over `mobile_file_path`. On failure, the temporary file is removed and
// any existing target file stays intact.
pub(crate) fn write_papeliz_mobile_vault_file_whole_flushed(
    mobile_file_path: &Path,
    mobile_file_bytes: &[u8],
) -> std::io::Result<()> {
    write_papeliz_mobile_vault_file_whole_flushed_with_mover(
        mobile_file_path,
        mobile_file_bytes,
        |saving_file_path, destination_file_path| {
            let _mutation_guard = papeliz_mobile_vault_entry_mutation_lock()
                .lock()
                .unwrap_or_else(|poisoned_lock| poisoned_lock.into_inner());
            std::fs::rename(saving_file_path, destination_file_path)?;
            sync_papeliz_mobile_parent_directory(destination_file_path)?;
            sync_papeliz_mobile_replaced_file_best_effort(destination_file_path);
            Ok(())
        },
    )
}

fn write_papeliz_mobile_vault_file_whole_flushed_with_mover(
    mobile_file_path: &Path,
    mobile_file_bytes: &[u8],
    move_saving_file_into_place: impl FnOnce(&Path, &Path) -> std::io::Result<()>,
) -> std::io::Result<()> {
    let (saving_file_path, mut saving_file) =
        open_unique_papeliz_mobile_saving_file(mobile_file_path)?;
    let write_and_move_result = (|| {
        saving_file.write_all(mobile_file_bytes)?;
        saving_file.sync_all()?;
        drop(saving_file);
        move_saving_file_into_place(&saving_file_path, mobile_file_path)
    })();
    if write_and_move_result.is_err() {
        remove_papeliz_mobile_saving_file_best_effort(&saving_file_path);
    }
    write_and_move_result
}

// Atomically places a regular file at `to_mobile_file_path` without overwriting an existing entry.
// Tries kernel-atomic `hard_link` first, falling back under the caller's held mutation guard to a
// fresh `symlink_metadata` check plus `rename` on platforms where `link(2)` is restricted.
fn place_papeliz_mobile_file_without_overwrite_locked(
    source_file_path: &Path,
    to_mobile_file_path: &Path,
    remove_source_on_hard_link_success: bool,
) -> std::io::Result<()> {
    match std::fs::symlink_metadata(to_mobile_file_path) {
        Ok(_) => return Err(papeliz_mobile_already_exists_io_error()),
        Err(metadata_error) if metadata_error.kind() == std::io::ErrorKind::NotFound => {}
        Err(metadata_error) => return Err(metadata_error),
    }

    match std::fs::hard_link(source_file_path, to_mobile_file_path) {
        Ok(()) => {
            if remove_source_on_hard_link_success {
                if let Err(remove_error) = std::fs::remove_file(source_file_path) {
                    let _ = std::fs::remove_file(to_mobile_file_path);
                    return Err(remove_error);
                }
            } else {
                let _ = std::fs::remove_file(source_file_path);
            }
            sync_papeliz_mobile_parent_directory(to_mobile_file_path)?;
            if source_file_path.parent() != to_mobile_file_path.parent() {
                let _ = sync_papeliz_mobile_parent_directory(source_file_path);
            }
            Ok(())
        }
        Err(link_error) if link_error.kind() == std::io::ErrorKind::AlreadyExists => {
            Err(papeliz_mobile_already_exists_io_error())
        }
        Err(link_error) if link_error.kind() == std::io::ErrorKind::NotFound => Err(link_error),
        Err(_) => {
            match std::fs::symlink_metadata(to_mobile_file_path) {
                Ok(_) => return Err(papeliz_mobile_already_exists_io_error()),
                Err(metadata_error) if metadata_error.kind() == std::io::ErrorKind::NotFound => {}
                Err(metadata_error) => return Err(metadata_error),
            }
            std::fs::rename(source_file_path, to_mobile_file_path)?;
            sync_papeliz_mobile_parent_directory(to_mobile_file_path)?;
            if source_file_path.parent() != to_mobile_file_path.parent() {
                let _ = sync_papeliz_mobile_parent_directory(source_file_path);
            }
            Ok(())
        }
    }
}

// Moves or renames a file or folder without overwriting an existing entry at `to_mobile_entry_path`.
pub(crate) fn rename_papeliz_mobile_vault_entry_without_overwrite(
    from_mobile_entry_path: &Path,
    to_mobile_entry_path: &Path,
) -> std::io::Result<()> {
    let _mutation_guard = papeliz_mobile_vault_entry_mutation_lock()
        .lock()
        .unwrap_or_else(|poisoned_lock| poisoned_lock.into_inner());

    let from_entry_metadata = std::fs::symlink_metadata(from_mobile_entry_path)?;
    if from_entry_metadata.is_dir() && to_mobile_entry_path.starts_with(from_mobile_entry_path) {
        return Err(std::io::Error::new(
            std::io::ErrorKind::InvalidInput,
            "A folder cannot be moved inside itself.",
        ));
    }

    if from_entry_metadata.is_file() {
        return place_papeliz_mobile_file_without_overwrite_locked(
            from_mobile_entry_path,
            to_mobile_entry_path,
            true,
        );
    }

    match std::fs::symlink_metadata(to_mobile_entry_path) {
        Ok(_) => return Err(papeliz_mobile_already_exists_io_error()),
        Err(metadata_error) if metadata_error.kind() == std::io::ErrorKind::NotFound => {}
        Err(metadata_error) => return Err(metadata_error),
    }
    std::fs::rename(from_mobile_entry_path, to_mobile_entry_path)?;
    sync_papeliz_mobile_parent_directory(to_mobile_entry_path)?;
    if from_mobile_entry_path.parent() != to_mobile_entry_path.parent() {
        let _ = sync_papeliz_mobile_parent_directory(from_mobile_entry_path);
    }
    Ok(())
}

fn copy_papeliz_mobile_single_file_without_overwrite(
    from_mobile_file_path: &Path,
    to_mobile_file_path: &Path,
) -> std::io::Result<()> {
    let (saving_file_path, mut saving_file) =
        open_unique_papeliz_mobile_saving_file(to_mobile_file_path)?;
    let copy_result = (|| {
        let mut source_file = std::fs::File::open(from_mobile_file_path)?;
        std::io::copy(&mut source_file, &mut saving_file)?;
        saving_file.sync_all()?;
        drop(saving_file);
        let _mutation_guard = papeliz_mobile_vault_entry_mutation_lock()
            .lock()
            .unwrap_or_else(|poisoned_lock| poisoned_lock.into_inner());
        place_papeliz_mobile_file_without_overwrite_locked(
            &saving_file_path,
            to_mobile_file_path,
            false,
        )
    })();
    if copy_result.is_err() {
        remove_papeliz_mobile_saving_file_best_effort(&saving_file_path);
    }
    copy_result
}

fn verify_papeliz_mobile_copy_source_tree_within_root(
    canonical_vaults_root: &Path,
    source_entry_path: &Path,
) -> Result<(), String> {
    let source_entry_metadata = std::fs::symlink_metadata(source_entry_path)
        .map_err(|metadata_error| metadata_error.to_string())?;
    if source_entry_metadata.file_type().is_symlink() {
        return Err(forbidden_papeliz_mobile_vault_path_message(
            source_entry_path,
        ));
    }
    let canonical_source_entry_path = std::fs::canonicalize(source_entry_path)
        .map_err(|_| forbidden_papeliz_mobile_vault_path_message(source_entry_path))?;
    if !canonical_source_entry_path.starts_with(canonical_vaults_root) {
        return Err(forbidden_papeliz_mobile_vault_path_message(
            source_entry_path,
        ));
    }
    if source_entry_metadata.is_dir() {
        let folder_entries = std::fs::read_dir(&canonical_source_entry_path)
            .map_err(|read_dir_error| read_dir_error.to_string())?;
        for child_entry_result in folder_entries {
            let child_entry = child_entry_result.map_err(|entry_error| entry_error.to_string())?;
            verify_papeliz_mobile_copy_source_tree_within_root(
                canonical_vaults_root,
                &child_entry.path(),
            )?;
        }
    }
    Ok(())
}

// Copies a file or directory recursively without overwriting any existing destination entry and
// rejecting any nested symlink inside the source tree before creating destination entries.
pub(crate) fn copy_papeliz_mobile_vault_entry_without_overwrite(
    canonical_vaults_root: &Path,
    from_mobile_entry_path: &Path,
    to_mobile_entry_path: &Path,
) -> Result<(), String> {
    verify_papeliz_mobile_copy_source_tree_within_root(
        canonical_vaults_root,
        from_mobile_entry_path,
    )?;
    copy_papeliz_mobile_verified_vault_entry_without_overwrite(
        canonical_vaults_root,
        from_mobile_entry_path,
        to_mobile_entry_path,
    )
}

fn copy_papeliz_mobile_verified_vault_entry_without_overwrite(
    canonical_vaults_root: &Path,
    from_mobile_entry_path: &Path,
    to_mobile_entry_path: &Path,
) -> Result<(), String> {
    let from_entry_metadata = std::fs::symlink_metadata(from_mobile_entry_path)
        .map_err(|metadata_error| metadata_error.to_string())?;
    if from_entry_metadata.file_type().is_symlink() {
        return Err(forbidden_papeliz_mobile_vault_path_message(
            from_mobile_entry_path,
        ));
    }
    let canonical_from_entry_path = std::fs::canonicalize(from_mobile_entry_path)
        .map_err(|_| forbidden_papeliz_mobile_vault_path_message(from_mobile_entry_path))?;
    if !canonical_from_entry_path.starts_with(canonical_vaults_root) {
        return Err(forbidden_papeliz_mobile_vault_path_message(
            from_mobile_entry_path,
        ));
    }

    if !from_entry_metadata.is_dir() {
        return copy_papeliz_mobile_single_file_without_overwrite(
            &canonical_from_entry_path,
            to_mobile_entry_path,
        )
        .map_err(|copy_error| copy_error.to_string());
    }

    if to_mobile_entry_path.starts_with(&canonical_from_entry_path) {
        return Err("A folder cannot be copied inside itself.".to_string());
    }

    {
        let _mutation_guard = papeliz_mobile_vault_entry_mutation_lock()
            .lock()
            .unwrap_or_else(|poisoned_lock| poisoned_lock.into_inner());
        std::fs::create_dir(to_mobile_entry_path).map_err(|create_error| {
            if create_error.kind() == std::io::ErrorKind::AlreadyExists {
                papeliz_mobile_already_exists_io_error().to_string()
            } else {
                create_error.to_string()
            }
        })?;
        sync_papeliz_mobile_parent_directory(to_mobile_entry_path)
            .map_err(|sync_error| sync_error.to_string())?;
    }

    let folder_entries = std::fs::read_dir(&canonical_from_entry_path)
        .map_err(|read_dir_error| read_dir_error.to_string())?;
    for child_entry_result in folder_entries {
        let child_entry = child_entry_result.map_err(|entry_error| entry_error.to_string())?;
        let child_from_path = child_entry.path();
        let child_to_path = to_mobile_entry_path.join(child_entry.file_name());
        copy_papeliz_mobile_verified_vault_entry_without_overwrite(
            canonical_vaults_root,
            &child_from_path,
            &child_to_path,
        )?;
    }
    sync_papeliz_mobile_directory(to_mobile_entry_path)
        .map_err(|sync_error| sync_error.to_string())?;
    Ok(())
}

// Decodes `encodeURIComponent` percent-encoded UTF-8 bytes back to a path string.
fn decode_papeliz_mobile_percent_encoded_path(percent_encoded_path: &str) -> Option<String> {
    let percent_encoded_bytes = percent_encoded_path.as_bytes();
    let mut decoded_path_bytes = Vec::with_capacity(percent_encoded_bytes.len());
    let mut byte_index = 0;
    while byte_index < percent_encoded_bytes.len() {
        if percent_encoded_bytes[byte_index] == b'%' {
            let hex_digits = percent_encoded_bytes.get(byte_index + 1..byte_index + 3)?;
            let hex_text = std::str::from_utf8(hex_digits).ok()?;
            decoded_path_bytes.push(u8::from_str_radix(hex_text, 16).ok()?);
            byte_index += 3;
        } else {
            decoded_path_bytes.push(percent_encoded_bytes[byte_index]);
            byte_index += 1;
        }
    }
    String::from_utf8(decoded_path_bytes).ok()
}

fn read_papeliz_mobile_vault_file_path(save_request: &Request<'_>) -> Result<PathBuf, String> {
    save_request
        .headers()
        .get(PAPELIZ_MOBILE_VAULT_FILE_PATH_HEADER_NAME)
        .and_then(|file_path_header_value| file_path_header_value.to_str().ok())
        .and_then(decode_papeliz_mobile_percent_encoded_path)
        .filter(|mobile_file_path| !mobile_file_path.is_empty())
        .map(PathBuf::from)
        .ok_or_else(|| "A mobile whole-file save names its file in its header.".to_string())
}

fn extract_papeliz_mobile_write_file_bytes<'a>(
    invoke_body: &'a InvokeBody,
) -> Result<Cow<'a, [u8]>, String> {
    match invoke_body {
        InvokeBody::Raw(raw_file_bytes) => Ok(Cow::Borrowed(raw_file_bytes.as_slice())),
        InvokeBody::Json(serde_json::Value::Array(json_byte_values)) => {
            let mut decoded_file_bytes = Vec::with_capacity(json_byte_values.len());
            for json_byte_value in json_byte_values {
                let single_byte = json_byte_value
                    .as_u64()
                    .and_then(|byte_number| u8::try_from(byte_number).ok())
                    .ok_or_else(|| {
                        "A mobile whole-file save contains an invalid byte value.".to_string()
                    })?;
                decoded_file_bytes.push(single_byte);
            }
            Ok(Cow::Owned(decoded_file_bytes))
        }
        _ => Err("A mobile whole-file save sends the file's bytes as its body.".to_string()),
    }
}

#[tauri::command]
pub async fn write_papeliz_mobile_vault_file_whole<R: Runtime>(
    app_handle: AppHandle<R>,
    request: Request<'_>,
) -> Result<(), String> {
    let requested_mobile_file_path = read_papeliz_mobile_vault_file_path(&request)?;
    let mobile_file_bytes = extract_papeliz_mobile_write_file_bytes(request.body())?.into_owned();
    let mobile_vaults_root_path = mobile_app_storage_vaults_root_path(&app_handle)?;
    let (_, resolved_mobile_file_path) = resolve_papeliz_mobile_vault_path_within_root(
        &mobile_vaults_root_path,
        &requested_mobile_file_path,
    )?;
    tauri::async_runtime::spawn_blocking(move || {
        write_papeliz_mobile_vault_file_whole_flushed(
            &resolved_mobile_file_path,
            &mobile_file_bytes,
        )
        .map_err(|save_error| save_error.to_string())
    })
    .await
    .map_err(|join_error| join_error.to_string())?
}

#[tauri::command]
pub async fn rename_papeliz_mobile_vault_entry_no_overwrite<R: Runtime>(
    app_handle: AppHandle<R>,
    from_mobile_vault_entry_path: String,
    to_mobile_vault_entry_path: String,
) -> Result<(), String> {
    let mobile_vaults_root_path = mobile_app_storage_vaults_root_path(&app_handle)?;
    let (_, resolved_from_entry_path) = resolve_papeliz_mobile_vault_path_within_root(
        &mobile_vaults_root_path,
        Path::new(&from_mobile_vault_entry_path),
    )?;
    let (_, resolved_to_entry_path) = resolve_papeliz_mobile_vault_path_within_root(
        &mobile_vaults_root_path,
        Path::new(&to_mobile_vault_entry_path),
    )?;
    tauri::async_runtime::spawn_blocking(move || {
        rename_papeliz_mobile_vault_entry_without_overwrite(
            &resolved_from_entry_path,
            &resolved_to_entry_path,
        )
        .map_err(|rename_error| rename_error.to_string())
    })
    .await
    .map_err(|join_error| join_error.to_string())?
}

#[tauri::command]
pub async fn copy_papeliz_mobile_vault_entry_no_overwrite<R: Runtime>(
    app_handle: AppHandle<R>,
    from_mobile_vault_entry_path: String,
    to_mobile_vault_entry_path: String,
) -> Result<(), String> {
    let mobile_vaults_root_path = mobile_app_storage_vaults_root_path(&app_handle)?;
    let (canonical_vaults_root, resolved_from_entry_path) =
        resolve_papeliz_mobile_vault_path_within_root(
            &mobile_vaults_root_path,
            Path::new(&from_mobile_vault_entry_path),
        )?;
    let (_, resolved_to_entry_path) = resolve_papeliz_mobile_vault_path_within_root(
        &mobile_vaults_root_path,
        Path::new(&to_mobile_vault_entry_path),
    )?;
    tauri::async_runtime::spawn_blocking(move || {
        copy_papeliz_mobile_vault_entry_without_overwrite(
            &canonical_vaults_root,
            &resolved_from_entry_path,
            &resolved_to_entry_path,
        )
    })
    .await
    .map_err(|join_error| join_error.to_string())?
}

#[cfg(test)]
mod tests {
    use std::sync::{Arc, Barrier};

    use super::*;

    static MOBILE_POWER_SAFE_TEST_FOLDER_SEQUENCE: AtomicU64 = AtomicU64::new(0);

    fn create_mobile_power_safe_test_vaults_root(test_case_name: &str) -> (PathBuf, PathBuf) {
        let folder_sequence =
            MOBILE_POWER_SAFE_TEST_FOLDER_SEQUENCE.fetch_add(1, Ordering::Relaxed);
        let test_base_dir = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("target")
            .join("papeliz-mobile-power-safe-save-tests")
            .join(format!(
                "{test_case_name}-{}-{folder_sequence}",
                std::process::id()
            ));
        let vaults_root_path = test_base_dir.join(PAPELIZ_MOBILE_VAULTS_FOLDER_NAME);
        std::fs::create_dir_all(&vaults_root_path).expect("test vaults root directory creates");
        let canonical_base_dir =
            std::fs::canonicalize(&test_base_dir).expect("test base directory canonicalizes");
        let canonical_vaults_root =
            std::fs::canonicalize(&vaults_root_path).expect("test vaults root canonicalizes");
        (canonical_base_dir, canonical_vaults_root)
    }

    fn list_leftover_mobile_saving_files(folder_path: &Path) -> Vec<PathBuf> {
        std::fs::read_dir(folder_path)
            .expect("folder reads")
            .filter_map(Result::ok)
            .map(|entry| entry.path())
            .filter(|entry_path| {
                entry_path
                    .file_name()
                    .map(|name| {
                        name.to_string_lossy()
                            .ends_with(PAPELIZ_MOBILE_POWER_SAFE_SAVING_FILE_SUFFIX)
                    })
                    .unwrap_or(false)
            })
            .collect()
    }

    #[test]
    fn mobile_power_safe_save_atomically_replaces_file_and_leaves_no_temp_files() {
        let (_, vaults_root_path) = create_mobile_power_safe_test_vaults_root("atomic-replace");
        let vault_folder = vaults_root_path.join("Garden");
        std::fs::create_dir_all(&vault_folder).unwrap();
        let note_file_path = vault_folder.join("Plan.md");

        write_papeliz_mobile_vault_file_whole_flushed(
            &note_file_path,
            b"first version, longer than the second version",
        )
        .unwrap();
        assert_eq!(
            std::fs::read(&note_file_path).unwrap(),
            b"first version, longer than the second version"
        );

        write_papeliz_mobile_vault_file_whole_flushed(&note_file_path, b"second").unwrap();
        assert_eq!(std::fs::read(&note_file_path).unwrap(), b"second");

        write_papeliz_mobile_vault_file_whole_flushed(&note_file_path, b"").unwrap();
        assert_eq!(std::fs::read(&note_file_path).unwrap(), b"");

        assert!(
            list_leftover_mobile_saving_files(&vault_folder).is_empty(),
            "completed saves must leave zero .papeliz-saving temp files"
        );
    }

    #[test]
    fn mobile_power_safe_save_handles_250_byte_utf8_filenames_without_name_max_overflow() {
        let (_, vaults_root_path) = create_mobile_power_safe_test_vaults_root("long-utf8-name");
        let vault_folder = vaults_root_path.join("LongVault");
        std::fs::create_dir_all(&vault_folder).unwrap();

        // 82 three-byte CJK characters (246 bytes) + "a.md" (4 bytes) = 250 UTF-8 bytes.
        let long_utf8_file_name = format!("{}a.md", "\u{65e5}".repeat(82));
        assert_eq!(long_utf8_file_name.len(), 250);
        let long_utf8_file_path = vault_folder.join(&long_utf8_file_name);

        let saving_file_path =
            create_papeliz_mobile_power_safe_saving_file_path(&long_utf8_file_path);
        let saving_file_name = saving_file_path
            .file_name()
            .unwrap()
            .to_string_lossy()
            .into_owned();
        assert_eq!(
            saving_file_name.len(),
            37,
            "temp saving filename must stay fixed at 37 ASCII bytes"
        );
        assert!(saving_file_name.ends_with(PAPELIZ_MOBILE_POWER_SAFE_SAVING_FILE_SUFFIX));

        write_papeliz_mobile_vault_file_whole_flushed(&long_utf8_file_path, b"first utf8 write")
            .unwrap();
        write_papeliz_mobile_vault_file_whole_flushed(&long_utf8_file_path, b"second utf8 write")
            .unwrap();
        assert_eq!(
            std::fs::read(&long_utf8_file_path).unwrap(),
            b"second utf8 write"
        );

        // Also test a 250-byte ASCII filename (247 ASCII chars + ".md").
        let long_ascii_file_name = format!("{}.md", "n".repeat(247));
        assert_eq!(long_ascii_file_name.len(), 250);
        let long_ascii_file_path = vault_folder.join(&long_ascii_file_name);
        write_papeliz_mobile_vault_file_whole_flushed(&long_ascii_file_path, b"ascii 250 bytes")
            .unwrap();
        assert_eq!(
            std::fs::read(&long_ascii_file_path).unwrap(),
            b"ascii 250 bytes"
        );
        assert!(list_leftover_mobile_saving_files(&vault_folder).is_empty());
    }

    #[test]
    fn mobile_power_safe_concurrent_writes_use_unique_temp_files_and_never_corrupt_target() {
        let (_, vaults_root_path) = create_mobile_power_safe_test_vaults_root("concurrent-writes");
        let vault_folder = vaults_root_path.join("Shared");
        std::fs::create_dir_all(&vault_folder).unwrap();
        let target_note_path = vault_folder.join("Note.md");
        write_papeliz_mobile_vault_file_whole_flushed(&target_note_path, b"initial").unwrap();

        let worker_count = 8usize;
        let start_barrier = Arc::new(Barrier::new(worker_count));
        let expected_payloads: Vec<Vec<u8>> = (0..worker_count)
            .map(|worker_index| vec![b'A' + (worker_index as u8); 65_536])
            .collect();

        let mut worker_handles = Vec::with_capacity(worker_count);
        for payload in &expected_payloads {
            let worker_barrier = Arc::clone(&start_barrier);
            let worker_target_path = target_note_path.clone();
            let worker_payload = payload.clone();
            worker_handles.push(std::thread::spawn(move || {
                worker_barrier.wait();
                write_papeliz_mobile_vault_file_whole_flushed(&worker_target_path, &worker_payload)
            }));
        }

        for worker_handle in worker_handles {
            worker_handle
                .join()
                .expect("worker thread finishes")
                .expect("concurrent whole-file write succeeds");
        }

        let final_note_bytes = std::fs::read(&target_note_path).unwrap();
        assert!(
            expected_payloads
                .iter()
                .any(|expected_payload| expected_payload == &final_note_bytes),
            "target file must match one complete payload without mixing bytes"
        );
        assert!(
            list_leftover_mobile_saving_files(&vault_folder).is_empty(),
            "concurrent writes must leave zero temp files"
        );
    }

    #[test]
    fn mobile_power_safe_save_cleans_up_temp_file_and_preserves_target_on_failure() {
        let (_, vaults_root_path) = create_mobile_power_safe_test_vaults_root("cleanup-on-error");
        let vault_folder = vaults_root_path.join("Vault");
        std::fs::create_dir_all(&vault_folder).unwrap();
        let target_note_path = vault_folder.join("KeepMe.md");
        write_papeliz_mobile_vault_file_whole_flushed(&target_note_path, b"original whole note")
            .unwrap();

        let simulated_rename_error = write_papeliz_mobile_vault_file_whole_flushed_with_mover(
            &target_note_path,
            b"interrupted replacement",
            |saving_file_path, _| {
                assert!(
                    saving_file_path.exists(),
                    "temp saving file must exist before rename runs"
                );
                assert_eq!(
                    std::fs::read(saving_file_path).unwrap(),
                    b"interrupted replacement"
                );
                Err(std::io::Error::other("simulated rename failure"))
            },
        )
        .unwrap_err();
        assert!(simulated_rename_error
            .to_string()
            .contains("simulated rename failure"));
        assert_eq!(
            std::fs::read(&target_note_path).unwrap(),
            b"original whole note",
            "existing target file must stay untouched when rename fails"
        );
        assert!(
            list_leftover_mobile_saving_files(&vault_folder).is_empty(),
            "failed save must clean up its temporary saving file"
        );

        let missing_folder_target = vault_folder.join("MissingSubdir").join("Note.md");
        let missing_folder_error =
            write_papeliz_mobile_vault_file_whole_flushed(&missing_folder_target, b"hello")
                .unwrap_err();
        assert_eq!(missing_folder_error.kind(), std::io::ErrorKind::NotFound);
    }

    #[test]
    fn mobile_vault_path_containment_rejects_escapes_traversals_and_outside_symlinks() {
        let (test_base_dir, vaults_root_path) =
            create_mobile_power_safe_test_vaults_root("path-containment");
        let vault_folder = vaults_root_path.join("Notes");
        std::fs::create_dir_all(&vault_folder).unwrap();
        let inside_note_path = vault_folder.join("Inside.md");
        std::fs::write(&inside_note_path, b"inside").unwrap();

        let outside_folder = test_base_dir.join("Outside");
        std::fs::create_dir_all(&outside_folder).unwrap();
        let outside_secret_path = outside_folder.join("secret.txt");
        std::fs::write(&outside_secret_path, b"secret").unwrap();
        let sibling_prefix_folder = test_base_dir.join("VaultsExtra");
        std::fs::create_dir_all(&sibling_prefix_folder).unwrap();

        // Valid existing and new paths strictly inside Vaults pass.
        assert!(resolve_papeliz_mobile_vault_path_within_root(
            &vaults_root_path,
            &inside_note_path
        )
        .is_ok());
        assert!(resolve_papeliz_mobile_vault_path_within_root(
            &vaults_root_path,
            &vault_folder.join("NewNote.md"),
        )
        .is_ok());

        // Relative path, Vaults root itself, parent traversal, sibling prefix, and outside paths fail.
        let rejected_paths = [
            PathBuf::from("Notes/Inside.md"),
            vaults_root_path.clone(),
            vaults_root_path
                .join("..")
                .join("Outside")
                .join("secret.txt"),
            vault_folder
                .join("..")
                .join("..")
                .join("Outside")
                .join("secret.txt"),
            outside_secret_path.clone(),
            outside_folder.join("nonexistent-dir").join("new.md"),
            sibling_prefix_folder.join("tricky.md"),
        ];
        for rejected_path in &rejected_paths {
            let resolve_error =
                resolve_papeliz_mobile_vault_path_within_root(&vaults_root_path, rejected_path)
                    .expect_err(&format!(
                        "expected path containment to reject {}",
                        rejected_path.display()
                    ));
            assert!(
                resolve_error.starts_with("forbidden path:"),
                "expected forbidden path error for {}, got {resolve_error}",
                rejected_path.display()
            );
        }

        // Missing subfolder strictly inside Vaults reports NotFound rather than forbidden.
        let missing_inside_error = resolve_papeliz_mobile_vault_path_within_root(
            &vaults_root_path,
            &vault_folder.join("NoSuchSubdir").join("Note.md"),
        )
        .unwrap_err();
        assert!(!missing_inside_error.starts_with("forbidden path:"));

        // Test symlink escapes when the OS allows creating symlinks in this test environment.
        let symlink_file_inside = vault_folder.join("escape-file-link.md");
        let symlink_dir_inside = vault_folder.join("escape-dir-link");
        let dangling_symlink_inside = vault_folder.join("dangling-link.md");

        #[cfg(unix)]
        let symlink_creation_supported = {
            std::os::unix::fs::symlink(&outside_secret_path, &symlink_file_inside).is_ok()
                && std::os::unix::fs::symlink(&outside_folder, &symlink_dir_inside).is_ok()
                && std::os::unix::fs::symlink(
                    outside_folder.join("does-not-exist.txt"),
                    &dangling_symlink_inside,
                )
                .is_ok()
        };
        #[cfg(windows)]
        let symlink_creation_supported = {
            std::os::windows::fs::symlink_file(&outside_secret_path, &symlink_file_inside).is_ok()
                && std::os::windows::fs::symlink_dir(&outside_folder, &symlink_dir_inside).is_ok()
                && std::os::windows::fs::symlink_file(
                    outside_folder.join("does-not-exist.txt"),
                    &dangling_symlink_inside,
                )
                .is_ok()
        };

        if symlink_creation_supported {
            for escaping_symlink_path in [
                symlink_file_inside,
                symlink_dir_inside.join("via-dir-link.md"),
                symlink_dir_inside
                    .join("missing-sub")
                    .join("via-dir-link.md"),
                dangling_symlink_inside,
            ] {
                let symlink_error = resolve_papeliz_mobile_vault_path_within_root(
                    &vaults_root_path,
                    &escaping_symlink_path,
                )
                .expect_err(&format!(
                    "expected symlink escape to be rejected: {}",
                    escaping_symlink_path.display()
                ));
                assert!(
                    symlink_error.starts_with("forbidden path:"),
                    "expected forbidden path for symlink {}, got {symlink_error}",
                    escaping_symlink_path.display()
                );
            }
        }
    }

    #[test]
    fn mobile_rename_and_copy_refuse_overwriting_existing_entries_under_contention() {
        let (_, vaults_root_path) = create_mobile_power_safe_test_vaults_root("no-overwrite-ops");
        let vault_folder = vaults_root_path.join("Vault");
        std::fs::create_dir_all(&vault_folder).unwrap();

        let source_note = vault_folder.join("Source.md");
        let existing_note = vault_folder.join("Existing.md");
        write_papeliz_mobile_vault_file_whole_flushed(&source_note, b"source bytes").unwrap();
        write_papeliz_mobile_vault_file_whole_flushed(&existing_note, b"existing bytes").unwrap();

        // Non-overwriting rename must reject taken destination and keep both files untouched.
        let rename_taken_error =
            rename_papeliz_mobile_vault_entry_without_overwrite(&source_note, &existing_note)
                .unwrap_err();
        assert_eq!(rename_taken_error.kind(), std::io::ErrorKind::AlreadyExists);
        assert_eq!(std::fs::read(&source_note).unwrap(), b"source bytes");
        assert_eq!(std::fs::read(&existing_note).unwrap(), b"existing bytes");

        // Non-overwriting copy must reject taken destination and leave no temp files.
        let copy_taken_error = copy_papeliz_mobile_vault_entry_without_overwrite(
            &vaults_root_path,
            &source_note,
            &existing_note,
        )
        .unwrap_err();
        assert!(
            copy_taken_error.contains("os error 17") || copy_taken_error.contains("os error 183"),
            "copy taken error must carry OS already-exists code, got: {copy_taken_error}"
        );
        assert_eq!(std::fs::read(&existing_note).unwrap(), b"existing bytes");
        assert!(list_leftover_mobile_saving_files(&vault_folder).is_empty());

        // Copying a file and a nested folder to free names succeeds cleanly.
        let copied_note = vault_folder.join("Copied.md");
        copy_papeliz_mobile_vault_entry_without_overwrite(
            &vaults_root_path,
            &source_note,
            &copied_note,
        )
        .unwrap();
        assert_eq!(std::fs::read(&copied_note).unwrap(), b"source bytes");

        let source_subfolder = vault_folder.join("FolderA");
        std::fs::create_dir_all(source_subfolder.join("Deep")).unwrap();
        write_papeliz_mobile_vault_file_whole_flushed(
            &source_subfolder.join("Deep").join("Leaf.md"),
            b"deep leaf",
        )
        .unwrap();
        let copied_subfolder = vault_folder.join("FolderB");
        copy_papeliz_mobile_vault_entry_without_overwrite(
            &vaults_root_path,
            &source_subfolder,
            &copied_subfolder,
        )
        .unwrap();
        assert_eq!(
            std::fs::read(copied_subfolder.join("Deep").join("Leaf.md")).unwrap(),
            b"deep leaf"
        );
        assert!(copy_papeliz_mobile_vault_entry_without_overwrite(
            &vaults_root_path,
            &source_subfolder,
            &source_subfolder.join("InsideSelf"),
        )
        .is_err());

        // Concurrent renames racing onto the same target: exactly one wins, all others fail with AlreadyExists.
        let contender_count = 6usize;
        let race_destination = vault_folder.join("RaceWinner.md");
        let contender_paths: Vec<PathBuf> = (0..contender_count)
            .map(|contender_index| {
                let contender_path = vault_folder.join(format!("Contender-{contender_index}.md"));
                write_papeliz_mobile_vault_file_whole_flushed(
                    &contender_path,
                    format!("contender-{contender_index}").as_bytes(),
                )
                .unwrap();
                contender_path
            })
            .collect();
        let race_barrier = Arc::new(Barrier::new(contender_count));
        let mut race_handles = Vec::with_capacity(contender_count);
        for contender_path in &contender_paths {
            let thread_barrier = Arc::clone(&race_barrier);
            let thread_source = contender_path.clone();
            let thread_destination = race_destination.clone();
            race_handles.push(std::thread::spawn(move || {
                thread_barrier.wait();
                rename_papeliz_mobile_vault_entry_without_overwrite(
                    &thread_source,
                    &thread_destination,
                )
            }));
        }

        let mut win_count = 0usize;
        let mut already_exists_count = 0usize;
        for race_handle in race_handles {
            match race_handle.join().expect("race thread finishes") {
                Ok(()) => win_count += 1,
                Err(race_error) if race_error.kind() == std::io::ErrorKind::AlreadyExists => {
                    already_exists_count += 1;
                }
                Err(unexpected_error) => panic!("unexpected rename race error: {unexpected_error}"),
            }
        }
        assert_eq!(win_count, 1, "exactly one concurrent rename may win");
        assert_eq!(
            already_exists_count,
            contender_count - 1,
            "all losing concurrent renames must fail with AlreadyExists"
        );
        assert!(race_destination.exists());
    }

    #[test]
    fn mobile_write_ipc_helpers_decode_paths_and_both_body_variants() {
        assert_eq!(
            decode_papeliz_mobile_percent_encoded_path(
                "%2Fdata%2FVaults%2FMy%20Notes%2F%E6%97%A5%E8%A8%98.md"
            ),
            Some("/data/Vaults/My Notes/日記.md".to_string())
        );
        assert_eq!(decode_papeliz_mobile_percent_encoded_path("%ZZ"), None);
        assert_eq!(decode_papeliz_mobile_percent_encoded_path("%2"), None);
        assert_eq!(decode_papeliz_mobile_percent_encoded_path("%FF"), None);

        let raw_body = InvokeBody::Raw(vec![1, 2, 3, 255]);
        assert_eq!(
            extract_papeliz_mobile_write_file_bytes(&raw_body)
                .unwrap()
                .as_ref(),
            &[1, 2, 3, 255]
        );

        let json_array_body = InvokeBody::Json(serde_json::json!([0, 65, 255]));
        assert_eq!(
            extract_papeliz_mobile_write_file_bytes(&json_array_body)
                .unwrap()
                .as_ref(),
            &[0, 65, 255]
        );

        assert!(
            extract_papeliz_mobile_write_file_bytes(&InvokeBody::Json(serde_json::json!([256])))
                .is_err()
        );
        assert!(
            extract_papeliz_mobile_write_file_bytes(&InvokeBody::Json(serde_json::json!([-1])))
                .is_err()
        );
        assert!(extract_papeliz_mobile_write_file_bytes(&InvokeBody::Json(
            serde_json::json!({ "not": "bytes" })
        ))
        .is_err());
    }
}
