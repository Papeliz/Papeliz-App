// Whole-file saves forced onto the disk, so a power cut can't leave a saved file empty or full of zero
// bytes. A save writes the new bytes in the file's folder, in a saving file of its own, flushes them to the
// disk, then moves them over the file with the move written through before it returns. After a cut the file
// is the old version or the new one, whole. Two saves of one file never share a saving file, so neither can
// move the other's half-written bytes over it. The saving file's name is short and the same length for every
// file (`.<name hash>-<unique>.papeliz-saving`), so any name that fits on the disk saves. The fs plugin's own
// write and rename flush neither.
//
// Saving files a stop leaves (Papeliz or the computer stopped during a save): no later save removes one, as it
// may hold a save that never reached its file. Each stays where it was written, hidden from the vault, and
// carries a hash of its file's name, which tells the file it belongs to.
//
// The page names files by absolute path, as it does for the fs plugin, and these commands reach only
// what the plugin's scope allows: a folder the person picked, a remembered vault folder, New Vault's
// default place, or the one file chosen in the Save dialog (papeliz_desktop_vault_folders.rs,
// papeliz_desktop_save_files.rs). The saving file is named here, beside the file the scope allows, and
// cleared here when a save fails. A failure carries Windows' "(os error <code>)", which the page maps to
// the same words as before ("Disk Full", "File In Use").

use std::collections::HashSet;
use std::ffi::OsString;
use std::fs::OpenOptions;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Mutex, OnceLock};

use tauri::ipc::{InvokeBody, Request};
use tauri::{AppHandle, Manager, Runtime};
use tauri_plugin_fs::FsExt;

use crate::papeliz_desktop_device_log::{
    papeliz_desktop_now_milliseconds, PapelizDesktopDeviceLog,
};
use crate::papeliz_desktop_vault_folders::PapelizDesktopUpdaterTempFoldersDenyScope;

// The same suffix as papelizDesktopSavingFileSuffix in the web app's desktop contract
// (app/web/src/modules/desktop/papeliz-desktop-platform-contract.ts); the vault never lists a file ending in it.
pub(crate) const PAPELIZ_DESKTOP_POWER_SAFE_SAVING_FILE_SUFFIX: &str = ".papeliz-saving";

// The header that names the file a whole-file save writes, percent-encoded as `encodeURIComponent`
// writes it. The request's body is the file's bytes, sent raw.
const PAPELIZ_DESKTOP_POWER_SAFE_SAVE_FILE_PATH_HEADER_NAME: &str = "papeliz-desktop-file-path";

static PAPELIZ_DESKTOP_SAVING_FILES_NAMED: AtomicU64 = AtomicU64::new(0);

// FNV-1a over the file's name, lowercased (Windows names compare without case): which file a saving file is for.
pub(crate) fn papeliz_desktop_saving_file_name_hash(desktop_file_path: &Path) -> u32 {
    let desktop_file_name = desktop_file_path
        .file_name()
        .map(|file_name| file_name.to_string_lossy().to_lowercase())
        .unwrap_or_default();
    desktop_file_name
        .bytes()
        .fold(0x811c_9dc5_u32, |name_hash, name_byte| {
            (name_hash ^ u32::from(name_byte)).wrapping_mul(0x0100_0193)
        })
}

fn papeliz_desktop_saving_file_name_start(desktop_file_path: &Path) -> String {
    format!(
        ".{:08x}-",
        papeliz_desktop_saving_file_name_hash(desktop_file_path)
    )
}

// `.<name hash>-<unique>.papeliz-saving` in the file's folder: 37 characters whatever the file's name,
// with 48 random bits from the operating system's CSPRNG so concurrent saves never collide or guess names.
#[cfg(windows)]
fn fill_papeliz_desktop_saving_random_bytes(random_bytes_buffer: &mut [u8]) -> bool {
    use windows::Win32::Security::Cryptography::{
        BCryptGenRandom, BCRYPT_USE_SYSTEM_PREFERRED_RNG,
    };
    // SAFETY: `random_bytes_buffer` is valid for writes across its length and
    // `BCRYPT_USE_SYSTEM_PREFERRED_RNG` uses the OS CSPRNG when the algorithm handle is `None`.
    unsafe { BCryptGenRandom(None, random_bytes_buffer, BCRYPT_USE_SYSTEM_PREFERRED_RNG) }.is_ok()
}

#[cfg(not(windows))]
fn fill_papeliz_desktop_saving_random_bytes(random_bytes_buffer: &mut [u8]) -> bool {
    use std::io::Read;
    std::fs::File::open("/dev/urandom")
        .and_then(|mut urandom_file| urandom_file.read_exact(random_bytes_buffer))
        .is_ok()
}

fn generate_papeliz_desktop_saving_unique_suffix() -> String {
    let mut random_suffix_bytes = [0u8; 6];
    if !fill_papeliz_desktop_saving_random_bytes(&mut random_suffix_bytes) {
        let saving_file_number = PAPELIZ_DESKTOP_SAVING_FILES_NAMED.fetch_add(1, Ordering::Relaxed);
        let since_1970_nanoseconds = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|since_1970| since_1970.as_nanos() as u64)
            .unwrap_or(0);
        let fallback_unique_number = (since_1970_nanoseconds
            ^ (u64::from(std::process::id()) << 32)
            ^ saving_file_number.wrapping_mul(0x9e37_79b9_7f4a_7c15))
            & 0xffff_ffff_ffff;
        return format!("{fallback_unique_number:012x}");
    }
    let mut random_hex_suffix = String::with_capacity(12);
    for random_byte in random_suffix_bytes {
        use std::fmt::Write as _;
        let _ = write!(&mut random_hex_suffix, "{random_byte:02x}");
    }
    random_hex_suffix
}

pub(crate) fn create_papeliz_desktop_power_safe_saving_file_path(
    desktop_file_path: &Path,
) -> PathBuf {
    let unique_saving_suffix = generate_papeliz_desktop_saving_unique_suffix();
    desktop_file_path.with_file_name(format!(
        "{}{unique_saving_suffix}{PAPELIZ_DESKTOP_POWER_SAFE_SAVING_FILE_SUFFIX}",
        papeliz_desktop_saving_file_name_start(desktop_file_path)
    ))
}

// The saving files this run of Papeliz is writing right now, by name (each name is unique): the finder of saving
// files a stop left (papeliz_desktop_leftover_saving_files.rs) passes over them, as their save may still finish.
fn papeliz_desktop_saving_files_being_written() -> &'static Mutex<HashSet<String>> {
    static PAPELIZ_DESKTOP_SAVING_FILES_BEING_WRITTEN: OnceLock<Mutex<HashSet<String>>> =
        OnceLock::new();
    PAPELIZ_DESKTOP_SAVING_FILES_BEING_WRITTEN.get_or_init(|| Mutex::new(HashSet::new()))
}

fn papeliz_desktop_saving_file_name_key(saving_file_path: &Path) -> String {
    saving_file_path
        .file_name()
        .map(|saving_file_name| saving_file_name.to_string_lossy().to_lowercase())
        .unwrap_or_default()
}

// Held for as long as a save or copy writes its saving file; dropped, the saving file is no longer this run's.
pub(crate) struct PapelizDesktopSavingFileBeingWritten {
    saving_file_name_key: String,
}

impl PapelizDesktopSavingFileBeingWritten {
    pub(crate) fn begin(saving_file_path: &Path) -> Self {
        let saving_file_name_key = papeliz_desktop_saving_file_name_key(saving_file_path);
        papeliz_desktop_saving_files_being_written()
            .lock()
            .unwrap_or_else(|poisoned_lock| poisoned_lock.into_inner())
            .insert(saving_file_name_key.clone());
        Self {
            saving_file_name_key,
        }
    }
}

impl Drop for PapelizDesktopSavingFileBeingWritten {
    fn drop(&mut self) {
        papeliz_desktop_saving_files_being_written()
            .lock()
            .unwrap_or_else(|poisoned_lock| poisoned_lock.into_inner())
            .remove(&self.saving_file_name_key);
    }
}

pub(crate) fn is_papeliz_desktop_saving_file_being_written(saving_file_path: &Path) -> bool {
    papeliz_desktop_saving_files_being_written()
        .lock()
        .unwrap_or_else(|poisoned_lock| poisoned_lock.into_inner())
        .contains(&papeliz_desktop_saving_file_name_key(saving_file_path))
}

// A saving file a failed save leaves is cleared: the save reports its failure, and its text is still in the app.
// One a save never finished (Papeliz or the computer stopped during it) is never removed by a later save, however
// old: it may hold a save that never reached its file. It stays hidden beside the file, where it was written.
fn clear_papeliz_desktop_saving_file<T>(
    saving_file_path: &Path,
    save_result: std::io::Result<T>,
) -> std::io::Result<T> {
    if save_result.is_err() && saving_file_path.exists() {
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
    save_result
}

// Writes the whole file and forces it onto the disk before it replaces the old one. On a failure the
// old file is as it was.
pub(crate) fn write_papeliz_desktop_file_whole_flushed(
    desktop_file_path: &Path,
    desktop_file_bytes: &[u8],
) -> std::io::Result<()> {
    let saving_file_path = create_papeliz_desktop_power_safe_saving_file_path(desktop_file_path);
    let _saving_file_being_written = PapelizDesktopSavingFileBeingWritten::begin(&saving_file_path);
    let save_result = (|| {
        let mut saving_file = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&saving_file_path)?;
        saving_file.write_all(desktop_file_bytes)?;
        saving_file.sync_all()?;
        drop(saving_file);
        replace_papeliz_desktop_file_with_saved_one(&saving_file_path, desktop_file_path)
    })();
    clear_papeliz_desktop_saving_file(&saving_file_path, save_result)?;
    Ok(())
}

// The waits before each new try while another program holds the file without letting it be replaced.
const PAPELIZ_DESKTOP_HELD_FILE_RETRY_MILLISECONDS: [u64; 4] = [25, 75, 150, 300];

fn is_papeliz_desktop_replace_refused(replace_error: &std::io::Error) -> bool {
    // ERROR_ACCESS_DENIED: the file is open in another program (OneDrive, Dropbox, an antivirus, Sync's
    // own read), so the old file can't be deleted. ERROR_SHARING_VIOLATION: it's open without sharing.
    matches!(replace_error.raw_os_error(), Some(5) | Some(32))
}

// The saved file moved over the old one, written through. When that move is refused because another
// program has the old file open, the replace goes the way Rust's own `std::fs::rename` goes: a POSIX-style
// replace (`FileRenameInfoEx` with POSIX semantics), which a file open with delete sharing allows. That
// replace isn't written through, so the file is flushed after it: on NTFS a file's flush commits the log
// with its new name. A file held without delete sharing is tried again a few times over about half a
// second, then the save fails as in use and the old file stays.
fn replace_papeliz_desktop_file_with_saved_one(
    saving_file_path: &Path,
    desktop_file_path: &Path,
) -> std::io::Result<()> {
    let mut held_file_retry_delays = PAPELIZ_DESKTOP_HELD_FILE_RETRY_MILLISECONDS.iter();
    loop {
        let move_error = match move_papeliz_desktop_file_written_through(
            saving_file_path,
            desktop_file_path,
            PapelizDesktopFileMoveTarget::ReplaceExisting,
        ) {
            Ok(()) => return Ok(()),
            Err(move_error) if is_papeliz_desktop_replace_refused(&move_error) => move_error,
            Err(move_error) => return Err(move_error),
        };
        let replace_error = match std::fs::rename(saving_file_path, desktop_file_path) {
            Ok(()) => {
                // Best effort: the contents are on the disk already; this commits the new name too.
                if let Ok(replaced_file) = OpenOptions::new().write(true).open(desktop_file_path) {
                    let _ = replaced_file.sync_all();
                }
                return Ok(());
            }
            Err(replace_error) => replace_error,
        };
        // Windows says "access denied" both for a file held without delete sharing and for one Papeliz
        // may not replace, so either is tried again; once the waits run out, a file still in use fails as
        // in use, and anything else as it was refused.
        if !is_papeliz_desktop_replace_refused(&replace_error)
            && !is_papeliz_desktop_replace_refused(&move_error)
        {
            return Err(replace_error);
        }
        match held_file_retry_delays.next() {
            Some(retry_delay_milliseconds) => {
                std::thread::sleep(std::time::Duration::from_millis(*retry_delay_milliseconds))
            }
            None if is_papeliz_desktop_file_held_by_another_program(desktop_file_path) => {
                return Err(std::io::Error::from_raw_os_error(32))
            }
            None => return Err(replace_error),
        }
    }
}

// Whether another program holds the file so it can't be deleted or replaced: asking to delete it fails
// with a sharing violation.
#[cfg(target_os = "windows")]
fn is_papeliz_desktop_file_held_by_another_program(desktop_file_path: &Path) -> bool {
    use std::os::windows::fs::OpenOptionsExt;
    const DELETE_ACCESS: u32 = 0x0001_0000;
    const FILE_SHARE_EVERYTHING: u32 = 0x1 | 0x2 | 0x4;
    match OpenOptions::new()
        .access_mode(DELETE_ACCESS)
        .share_mode(FILE_SHARE_EVERYTHING)
        .open(desktop_file_path)
    {
        Ok(_) => false,
        Err(open_error) => open_error.raw_os_error() == Some(32),
    }
}

#[cfg(not(target_os = "windows"))]
fn is_papeliz_desktop_file_held_by_another_program(_desktop_file_path: &Path) -> bool {
    false
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum PapelizDesktopFileCopyOutcome {
    Copied,
    // The copy is whole, but its source's read-only flag couldn't be set on it again.
    CopiedWithoutReadOnlyFlag,
}

// Copies a file to a new name the same way: whole, on the disk, and never over a file already there
// (that fails as a name taken, ERROR_ALREADY_EXISTS). A read-only file's copy is read-only too, as a plain
// copy is; it's made writable only while it's flushed.
pub(crate) fn copy_papeliz_desktop_file_flushed(
    from_desktop_file_path: &Path,
    to_desktop_file_path: &Path,
) -> std::io::Result<PapelizDesktopFileCopyOutcome> {
    copy_papeliz_desktop_file_flushed_setting_read_only(
        from_desktop_file_path,
        to_desktop_file_path,
        |copied_file_path| {
            let mut copied_file_permissions = std::fs::metadata(copied_file_path)?.permissions();
            copied_file_permissions.set_readonly(true);
            std::fs::set_permissions(copied_file_path, copied_file_permissions)
        },
    )
}

// The copy, with how its read-only flag is set again given apart, so a test can make that fail. Once the
// copy has moved into place it counts as done, even if the flag can't be set: a failure then would make a
// retry fail as a name taken.
pub(crate) fn copy_papeliz_desktop_file_flushed_setting_read_only(
    from_desktop_file_path: &Path,
    to_desktop_file_path: &Path,
    set_copy_read_only: impl Fn(&Path) -> std::io::Result<()>,
) -> std::io::Result<PapelizDesktopFileCopyOutcome> {
    let saving_file_path = create_papeliz_desktop_power_safe_saving_file_path(to_desktop_file_path);
    let _saving_file_being_written = PapelizDesktopSavingFileBeingWritten::begin(&saving_file_path);
    let copy_result = (|| {
        let mut source_file = std::fs::File::open(from_desktop_file_path)?;
        let is_copy_read_only = source_file.metadata()?.permissions().readonly();
        let mut saving_file = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&saving_file_path)?;
        std::io::copy(&mut source_file, &mut saving_file)?;
        saving_file.sync_all()?;
        drop(saving_file);
        move_papeliz_desktop_file_written_through(
            &saving_file_path,
            to_desktop_file_path,
            PapelizDesktopFileMoveTarget::MustBeFree,
        )?;
        Ok(is_copy_read_only)
    })();
    let is_copy_read_only = clear_papeliz_desktop_saving_file(&saving_file_path, copy_result)?;
    if is_copy_read_only && set_copy_read_only(to_desktop_file_path).is_err() {
        return Ok(PapelizDesktopFileCopyOutcome::CopiedWithoutReadOnlyFlag);
    }
    Ok(PapelizDesktopFileCopyOutcome::Copied)
}

#[derive(Clone, Copy, PartialEq)]
enum PapelizDesktopFileMoveTarget {
    ReplaceExisting,
    MustBeFree,
}

// MoveFileExW with MOVEFILE_WRITE_THROUGH returns only once the move is on the disk. Within one volume
// (a file and its `.papeliz-saving` always are) it is a rename, so the file is never half-moved.
#[cfg(target_os = "windows")]
fn move_papeliz_desktop_file_written_through(
    from_desktop_file_path: &Path,
    to_desktop_file_path: &Path,
    file_move_target: PapelizDesktopFileMoveTarget,
) -> std::io::Result<()> {
    use windows::core::HSTRING;
    use windows::Win32::Storage::FileSystem::{
        MoveFileExW, MOVEFILE_REPLACE_EXISTING, MOVEFILE_WRITE_THROUGH,
    };

    let file_move_flags = match file_move_target {
        PapelizDesktopFileMoveTarget::ReplaceExisting => {
            MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH
        }
        PapelizDesktopFileMoveTarget::MustBeFree => MOVEFILE_WRITE_THROUGH,
    };
    let from_wide_path =
        HSTRING::from(papeliz_desktop_windows_long_path(from_desktop_file_path).as_os_str());
    let to_wide_path =
        HSTRING::from(papeliz_desktop_windows_long_path(to_desktop_file_path).as_os_str());
    // SAFETY: both paths are null-terminated wide strings that live until the call returns.
    unsafe { MoveFileExW(&from_wide_path, &to_wide_path, file_move_flags) }
        .map_err(papeliz_desktop_io_error_from_windows_error)
}

// Elsewhere: atomic non-overwrite hard-link+unlink for `MustBeFree` (eliminating check-then-rename
// races) or rename for `ReplaceExisting`, then flush the parent directory so the directory entry lands.
#[cfg(not(target_os = "windows"))]
fn move_papeliz_desktop_file_written_through(
    from_desktop_file_path: &Path,
    to_desktop_file_path: &Path,
    file_move_target: PapelizDesktopFileMoveTarget,
) -> std::io::Result<()> {
    match file_move_target {
        PapelizDesktopFileMoveTarget::MustBeFree => {
            std::fs::hard_link(from_desktop_file_path, to_desktop_file_path)?;
            std::fs::remove_file(from_desktop_file_path)?;
        }
        PapelizDesktopFileMoveTarget::ReplaceExisting => {
            std::fs::rename(from_desktop_file_path, to_desktop_file_path)?;
        }
    }
    if let Some(desktop_folder_path) = to_desktop_file_path.parent() {
        std::fs::File::open(desktop_folder_path)?.sync_all()?;
    }
    Ok(())
}

// A path past Windows' old 260-character limit reaches the file with the `\\?\` prefix, as Rust's own
// file calls add it. A shorter path is passed as it is.
#[cfg(target_os = "windows")]
fn papeliz_desktop_windows_long_path(desktop_file_path: &Path) -> PathBuf {
    const PAPELIZ_DESKTOP_WINDOWS_SHORT_PATH_LONGEST_LENGTH: usize = 247;
    let desktop_file_path_text = desktop_file_path.as_os_str().to_string_lossy();
    if desktop_file_path_text.len() <= PAPELIZ_DESKTOP_WINDOWS_SHORT_PATH_LONGEST_LENGTH
        || desktop_file_path_text.starts_with(r"\\?\")
    {
        return desktop_file_path.to_path_buf();
    }
    let mut long_desktop_file_path = OsString::new();
    if let Some(network_share_path) = desktop_file_path_text.strip_prefix(r"\\") {
        long_desktop_file_path.push(r"\\?\UNC\");
        long_desktop_file_path.push(network_share_path);
    } else {
        long_desktop_file_path.push(r"\\?\");
        long_desktop_file_path.push(desktop_file_path.as_os_str());
    }
    PathBuf::from(long_desktop_file_path)
}

// A Windows error from the windows crate as Rust's own, so its message ends in "(os error <code>)".
#[cfg(target_os = "windows")]
fn papeliz_desktop_io_error_from_windows_error(
    windows_error: windows::core::Error,
) -> std::io::Error {
    let windows_error_result_code = windows_error.code().0 as u32;
    // HRESULT_FROM_WIN32: facility 7 with the Win32 error code in the low 16 bits.
    if windows_error_result_code & 0xFFFF_0000 == 0x8007_0000 {
        return std::io::Error::from_raw_os_error((windows_error_result_code & 0xFFFF) as i32);
    }
    std::io::Error::other(windows_error.message())
}

// The path the system writes to, every link followed: the file itself when it exists, or its folder's
// real path with the file's name, as the fs plugin resolves a path before it checks its scope.
// Dangling symlinks are refused instead of falling back to the parent folder.
fn resolve_papeliz_desktop_real_file_path(desktop_file_path: &Path) -> std::io::Result<PathBuf> {
    if let Ok(real_desktop_file_path) = std::fs::canonicalize(desktop_file_path) {
        return Ok(real_desktop_file_path);
    }
    if std::fs::symlink_metadata(desktop_file_path)
        .is_ok_and(|entry_metadata| entry_metadata.file_type().is_symlink())
    {
        return Err(std::io::Error::from(std::io::ErrorKind::PermissionDenied));
    }
    let (Some(desktop_folder_path), Some(desktop_file_name)) =
        (desktop_file_path.parent(), desktop_file_path.file_name())
    else {
        return Err(std::io::Error::from(std::io::ErrorKind::NotFound));
    };
    Ok(std::fs::canonicalize(desktop_folder_path)?.join(desktop_file_name))
}

// Refused, as a forbidden path (which the page names "No Permission"), unless the fs plugin's scope
// allows the path and the updater temp folder deny scope does not forbid it (fail-closed if that
// deny scope was not installed at startup). Returns the resolved canonical path for subsequent I/O.
pub fn check_papeliz_desktop_file_path_in_scope<R: Runtime>(
    app_handle: &AppHandle<R>,
    desktop_file_path: &Path,
) -> Result<PathBuf, String> {
    let forbidden_path_message = || format!("forbidden path: {}", desktop_file_path.display());
    if !desktop_file_path.is_absolute() {
        return Err(forbidden_path_message());
    }
    let real_desktop_file_path = resolve_papeliz_desktop_real_file_path(desktop_file_path)
        .map_err(|resolve_error| resolve_error.to_string())?;
    let Some(updater_temp_deny_scope) =
        app_handle.try_state::<PapelizDesktopUpdaterTempFoldersDenyScope>()
    else {
        return Err(forbidden_path_message());
    };
    if updater_temp_deny_scope.is_path_forbidden(desktop_file_path)
        || updater_temp_deny_scope.is_path_forbidden(&real_desktop_file_path)
    {
        return Err(forbidden_path_message());
    }
    if app_handle.fs_scope().is_allowed(&real_desktop_file_path) {
        Ok(real_desktop_file_path)
    } else {
        Err(forbidden_path_message())
    }
}

// `encodeURIComponent`'s text back to the path: every "%XX" is a byte of its UTF-8.
fn decode_papeliz_desktop_percent_encoded_path(percent_encoded_path: &str) -> Option<String> {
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

fn read_papeliz_desktop_save_file_path(save_request: &Request<'_>) -> Result<PathBuf, String> {
    save_request
        .headers()
        .get(PAPELIZ_DESKTOP_POWER_SAFE_SAVE_FILE_PATH_HEADER_NAME)
        .and_then(|file_path_header_value| file_path_header_value.to_str().ok())
        .and_then(decode_papeliz_desktop_percent_encoded_path)
        .filter(|desktop_file_path| !desktop_file_path.is_empty())
        .map(PathBuf::from)
        .ok_or_else(|| "A whole-file save names its file in its header.".to_string())
}

fn describe_papeliz_desktop_copy_not_read_only_log_words(to_desktop_file_path: &Path) -> String {
    let copied_file_name = to_desktop_file_path
        .file_name()
        .map(|file_name| file_name.to_string_lossy().into_owned())
        .filter(|file_name| !file_name.is_empty())
        .unwrap_or_else(|| "a copied file".to_string());
    format!("{copied_file_name} was copied whole but isn't read-only, as its source is.")
}

// The page's whole-file save: every note save, every file Sync writes into a vault, and exports.
#[tauri::command]
pub async fn save_papeliz_desktop_file_whole_flushed<R: Runtime>(
    app_handle: AppHandle<R>,
    request: Request<'_>,
) -> Result<(), String> {
    let desktop_file_path = read_papeliz_desktop_save_file_path(&request)?;
    let InvokeBody::Raw(desktop_file_bytes) = request.body() else {
        return Err("A whole-file save sends the file's bytes as its body.".to_string());
    };
    let canonical_desktop_file_path =
        check_papeliz_desktop_file_path_in_scope(&app_handle, &desktop_file_path)?;
    write_papeliz_desktop_file_whole_flushed(&canonical_desktop_file_path, desktop_file_bytes)
        .map_err(|save_error| save_error.to_string())
}

// The page's copy of one file within a vault (Duplicate, Copy To), flushed the same way.
#[tauri::command]
pub async fn copy_papeliz_desktop_file_flushed_command<R: Runtime>(
    app_handle: AppHandle<R>,
    from_desktop_file_path: String,
    to_desktop_file_path: String,
) -> Result<(), String> {
    let from_desktop_file_path = PathBuf::from(from_desktop_file_path);
    let to_desktop_file_path = PathBuf::from(to_desktop_file_path);
    let canonical_from_desktop_file_path =
        check_papeliz_desktop_file_path_in_scope(&app_handle, &from_desktop_file_path)?;
    let canonical_to_desktop_file_path =
        check_papeliz_desktop_file_path_in_scope(&app_handle, &to_desktop_file_path)?;
    let copy_outcome = copy_papeliz_desktop_file_flushed(
        &canonical_from_desktop_file_path,
        &canonical_to_desktop_file_path,
    )
    .map_err(|copy_error| copy_error.to_string())?;
    if copy_outcome == PapelizDesktopFileCopyOutcome::CopiedWithoutReadOnlyFlag {
        // The copy is done; the log records only the file name (never the full filesystem path).
        if let Some(device_log) = app_handle.try_state::<PapelizDesktopDeviceLog>() {
            let _ = device_log.append_device_log_line(
                "copy-not-read-only",
                &describe_papeliz_desktop_copy_not_read_only_log_words(
                    &canonical_to_desktop_file_path,
                ),
                papeliz_desktop_now_milliseconds(),
            );
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    // Files on disk for these tests, under the build's own target folder. They're made and reused, and
    // never deleted here.
    fn power_safe_save_test_folder(power_safe_save_test_case_name: &str) -> PathBuf {
        let test_folder_path = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("target")
            .join("papeliz-desktop-power-safe-save-tests")
            .join(power_safe_save_test_case_name);
        std::fs::create_dir_all(&test_folder_path).expect("the test's folder could be made");
        test_folder_path
    }

    // Two saves of one file never share a saving file: one can't move the other's half-written bytes over it.
    // The name is short and the same length for every file, in the file's own folder.
    #[test]
    fn each_save_has_a_short_saving_file_of_its_own_in_the_files_folder() {
        let first_saving_file_path = create_papeliz_desktop_power_safe_saving_file_path(Path::new(
            r"C:\Vaults\Garden\Plan.md",
        ));
        let second_saving_file_path = create_papeliz_desktop_power_safe_saving_file_path(
            Path::new(r"C:\Vaults\Garden\Plan.md"),
        );
        let long_note_saving_file_path = create_papeliz_desktop_power_safe_saving_file_path(
            &Path::new(r"C:\Vaults\Garden").join(format!("{}.md", "n".repeat(237))),
        );
        assert_ne!(first_saving_file_path, second_saving_file_path);
        for saving_file_path in [
            &first_saving_file_path,
            &second_saving_file_path,
            &long_note_saving_file_path,
        ] {
            assert_eq!(
                saving_file_path.parent(),
                Some(Path::new(r"C:\Vaults\Garden"))
            );
            let saving_file_name = saving_file_path
                .file_name()
                .unwrap()
                .to_string_lossy()
                .into_owned();
            assert!(
                saving_file_name.ends_with(".papeliz-saving"),
                "{saving_file_name}"
            );
            assert!(saving_file_name.len() <= 40, "{saving_file_name}");
        }
    }

    // A note whose name is as long as a name can be and still saved before saves now too.
    #[test]
    fn a_note_with_a_240_character_name_saves() {
        let long_note_path =
            power_safe_save_test_folder("long-names").join(format!("{}.md", "n".repeat(237)));
        write_papeliz_desktop_file_whole_flushed(&long_note_path, b"a long name").unwrap();
        write_papeliz_desktop_file_whole_flushed(&long_note_path, b"saved again").unwrap();
        assert_eq!(std::fs::read(&long_note_path).unwrap(), b"saved again");
    }

    // A saving file a save never finished may hold a save that never reached its file, however old it is and
    // however many saves land after it: no save removes one. Here a power cut fell between a save's flush and its
    // replace, and two saves follow, a minute and more apart.
    #[test]
    fn saves_never_remove_a_saving_file_a_save_never_finished() {
        let leftover_test_folder =
            power_safe_save_test_folder(&power_safe_save_test_file_name("leftovers", ""));
        let saved_file_path = leftover_test_folder.join("Plan.md");
        let new_file_path = leftover_test_folder.join("New.md");
        let seconds_ago =
            |seconds: u64| std::time::SystemTime::now() - std::time::Duration::from_secs(seconds);
        let leave_file_changed_at =
            |file_path: &Path, file_bytes: &[u8], last_changed_at: std::time::SystemTime| {
                std::fs::write(file_path, file_bytes).unwrap();
                OpenOptions::new()
                    .write(true)
                    .open(file_path)
                    .unwrap()
                    .set_modified(last_changed_at)
                    .unwrap();
            };
        leave_file_changed_at(
            &saved_file_path,
            b"saved before the power cut",
            seconds_ago(300),
        );
        let cut_off_save = create_papeliz_desktop_power_safe_saving_file_path(&saved_file_path);
        let older_cut_off_save =
            create_papeliz_desktop_power_safe_saving_file_path(&saved_file_path);
        let new_files_cut_off_save =
            create_papeliz_desktop_power_safe_saving_file_path(&new_file_path);
        let earlier_versions_saving_file = leftover_test_folder.join("Plan.md.papeliz-saving");
        leave_file_changed_at(
            &cut_off_save,
            b"the save the power cut stopped",
            seconds_ago(240),
        );
        leave_file_changed_at(
            &older_cut_off_save,
            b"an older save a crash stopped",
            seconds_ago(600),
        );
        leave_file_changed_at(
            &new_files_cut_off_save,
            b"a new file's first save, stopped",
            seconds_ago(240),
        );
        leave_file_changed_at(
            &earlier_versions_saving_file,
            b"an earlier version's stopped save",
            seconds_ago(600),
        );
        write_papeliz_desktop_file_whole_flushed(&saved_file_path, b"the first save after it")
            .unwrap();
        // The file now last changed after every saving file, and the next save comes over a minute later.
        OpenOptions::new()
            .write(true)
            .open(&saved_file_path)
            .unwrap()
            .set_modified(seconds_ago(90))
            .unwrap();
        write_papeliz_desktop_file_whole_flushed(&saved_file_path, b"the next save").unwrap();
        write_papeliz_desktop_file_whole_flushed(&new_file_path, b"its first save to land")
            .unwrap();
        assert_eq!(std::fs::read(&saved_file_path).unwrap(), b"the next save");
        for kept_saving_file in [
            &cut_off_save,
            &older_cut_off_save,
            &new_files_cut_off_save,
            &earlier_versions_saving_file,
        ] {
            assert!(
                kept_saving_file.exists(),
                "{} is kept",
                kept_saving_file.display()
            );
        }
        assert_eq!(
            std::fs::read(&cut_off_save).unwrap(),
            b"the save the power cut stopped"
        );
    }

    // Two saves of one file at once, while another program holds it so both wait: each lands whole, and
    // the file ends up as one of them, never a mix.
    #[cfg(target_os = "windows")]
    #[test]
    fn two_saves_of_one_file_at_once_each_land_whole() {
        use std::os::windows::fs::OpenOptionsExt;
        const FILE_SHARE_READ_AND_WRITE: u32 = 0x1 | 0x2;
        let saved_file_path = power_safe_save_test_folder("two-saves-at-once").join("Plan.md");
        write_papeliz_desktop_file_whole_flushed(&saved_file_path, b"before").unwrap();
        let other_program_handle = OpenOptions::new()
            .read(true)
            .share_mode(FILE_SHARE_READ_AND_WRITE)
            .open(&saved_file_path)
            .unwrap();
        let first_bytes = vec![b'a'; 300_000];
        let second_bytes = vec![b'b'; 200_000];
        let first_save = {
            let saved_file_path = saved_file_path.clone();
            let first_bytes = first_bytes.clone();
            std::thread::spawn(move || {
                write_papeliz_desktop_file_whole_flushed(&saved_file_path, &first_bytes)
            })
        };
        let second_save = {
            let saved_file_path = saved_file_path.clone();
            let second_bytes = second_bytes.clone();
            std::thread::spawn(move || {
                write_papeliz_desktop_file_whole_flushed(&saved_file_path, &second_bytes)
            })
        };
        std::thread::sleep(std::time::Duration::from_millis(60));
        drop(other_program_handle);
        first_save.join().unwrap().unwrap();
        second_save.join().unwrap().unwrap();
        let saved_bytes = std::fs::read(&saved_file_path).unwrap();
        assert!(
            saved_bytes == first_bytes || saved_bytes == second_bytes,
            "the file mixes two saves ({} bytes)",
            saved_bytes.len()
        );
    }

    // A copy whose read-only flag can't be set again is still a copy: it counts as done, and says so.
    #[test]
    fn a_read_only_copy_that_cant_be_made_read_only_again_still_counts_as_done() {
        let copy_test_folder = power_safe_save_test_folder("read-only-copy-flag-lost");
        let original_file_path =
            copy_test_folder.join(power_safe_save_test_file_name("Signed", ".pdf"));
        std::fs::write(&original_file_path, b"a read-only file").unwrap();
        let mut original_permissions = std::fs::metadata(&original_file_path)
            .unwrap()
            .permissions();
        original_permissions.set_readonly(true);
        std::fs::set_permissions(&original_file_path, original_permissions).unwrap();
        let copied_file_path =
            copy_test_folder.join(power_safe_save_test_file_name("Signed copy", ".pdf"));
        let copy_outcome = copy_papeliz_desktop_file_flushed_setting_read_only(
            &original_file_path,
            &copied_file_path,
            |_| Err(std::io::Error::from_raw_os_error(5)),
        )
        .unwrap();
        assert_eq!(
            copy_outcome,
            PapelizDesktopFileCopyOutcome::CopiedWithoutReadOnlyFlag
        );
        assert_eq!(
            std::fs::read(&copied_file_path).unwrap(),
            b"a read-only file"
        );
    }

    #[test]
    fn a_save_replaces_the_whole_file_and_a_second_save_replaces_it_again() {
        let saved_file_path = power_safe_save_test_folder("replace-whole").join("Plan.md");
        write_papeliz_desktop_file_whole_flushed(
            &saved_file_path,
            b"first version, longer than the second",
        )
        .unwrap();
        write_papeliz_desktop_file_whole_flushed(&saved_file_path, b"second").unwrap();
        assert_eq!(std::fs::read(&saved_file_path).unwrap(), b"second");
        let saving_files_left: Vec<_> = std::fs::read_dir(saved_file_path.parent().unwrap())
            .unwrap()
            .filter_map(|folder_entry| folder_entry.ok())
            .filter(|folder_entry| {
                folder_entry
                    .file_name()
                    .to_string_lossy()
                    .ends_with(".papeliz-saving")
            })
            .collect();
        assert!(
            saving_files_left.is_empty(),
            "every saving file moved over the file"
        );
    }

    #[test]
    fn an_empty_save_leaves_an_empty_file() {
        let saved_file_path = power_safe_save_test_folder("empty-save").join("Cleared.md");
        write_papeliz_desktop_file_whole_flushed(&saved_file_path, b"text before").unwrap();
        write_papeliz_desktop_file_whole_flushed(&saved_file_path, b"").unwrap();
        assert_eq!(std::fs::read(&saved_file_path).unwrap(), b"");
    }

    #[test]
    fn a_save_into_a_missing_folder_fails_as_not_found_and_says_its_windows_code() {
        let saved_file_path = power_safe_save_test_folder("missing-folder")
            .join("not-made-here")
            .join("Plan.md");
        let save_error =
            write_papeliz_desktop_file_whole_flushed(&saved_file_path, b"text").unwrap_err();
        assert_eq!(save_error.kind(), std::io::ErrorKind::NotFound);
        #[cfg(target_os = "windows")]
        assert!(
            save_error.to_string().ends_with("(os error 3)"),
            "{save_error}"
        );
    }

    #[test]
    fn a_copy_is_whole_and_never_replaces_a_file_already_there() {
        let copy_test_folder = power_safe_save_test_folder("copy");
        let original_file_path = copy_test_folder.join("Original.png");
        write_papeliz_desktop_file_whole_flushed(&original_file_path, &[1, 2, 3, 4]).unwrap();
        let copied_file_path = copy_test_folder.join("Copy.png");
        if !copied_file_path.exists() {
            copy_papeliz_desktop_file_flushed(&original_file_path, &copied_file_path).unwrap();
        }
        assert_eq!(std::fs::read(&copied_file_path).unwrap(), vec![1, 2, 3, 4]);
        let second_copy_error =
            copy_papeliz_desktop_file_flushed(&original_file_path, &copied_file_path).unwrap_err();
        #[cfg(target_os = "windows")]
        assert!(
            second_copy_error.to_string().ends_with("(os error 183)"),
            "{second_copy_error}"
        );
        #[cfg(not(target_os = "windows"))]
        assert_eq!(second_copy_error.kind(), std::io::ErrorKind::AlreadyExists);
    }

    // A name no earlier run used, for tests whose files can't be written again (read-only ones).
    fn power_safe_save_test_file_name(file_name_start: &str, file_name_end: &str) -> String {
        let run_nanoseconds = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        format!("{file_name_start}-{run_nanoseconds}{file_name_end}")
    }

    // OneDrive, Dropbox, an antivirus or Sync's own read hold a file open with every share flag; the old
    // file can't be deleted while open, so a classic replace is refused with ERROR_ACCESS_DENIED.
    #[cfg(target_os = "windows")]
    #[test]
    fn a_save_goes_through_while_another_program_holds_the_file_open_sharing_everything() {
        use std::os::windows::fs::OpenOptionsExt;
        const FILE_SHARE_EVERYTHING: u32 = 0x1 | 0x2 | 0x4; // FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE
        let saved_file_path =
            power_safe_save_test_folder("held-open-sharing-everything").join("Plan.md");
        write_papeliz_desktop_file_whole_flushed(&saved_file_path, b"before").unwrap();
        let other_program_handle = OpenOptions::new()
            .read(true)
            .share_mode(FILE_SHARE_EVERYTHING)
            .open(&saved_file_path)
            .unwrap();
        write_papeliz_desktop_file_whole_flushed(&saved_file_path, b"after, while held open")
            .unwrap();
        drop(other_program_handle);
        assert_eq!(
            std::fs::read(&saved_file_path).unwrap(),
            b"after, while held open"
        );
    }

    // A program that holds the file without letting it be deleted blocks any replace: the save waits a
    // little, then fails as in use, and the old file stays.
    #[cfg(target_os = "windows")]
    #[test]
    fn a_save_waits_a_little_for_a_file_held_without_sharing_delete_then_fails_as_in_use() {
        use std::os::windows::fs::OpenOptionsExt;
        const FILE_SHARE_READ_AND_WRITE: u32 = 0x1 | 0x2;
        let saved_file_path =
            power_safe_save_test_folder("held-open-without-delete").join("Plan.md");
        write_papeliz_desktop_file_whole_flushed(&saved_file_path, b"before").unwrap();
        let other_program_handle = OpenOptions::new()
            .read(true)
            .share_mode(FILE_SHARE_READ_AND_WRITE)
            .open(&saved_file_path)
            .unwrap();
        let save_error =
            write_papeliz_desktop_file_whole_flushed(&saved_file_path, b"never written")
                .unwrap_err();
        assert!(
            save_error.to_string().ends_with("(os error 32)"),
            "{save_error}"
        );
        // Let go during the save's short wait: the save goes through.
        let release_thread = std::thread::spawn(move || {
            std::thread::sleep(std::time::Duration::from_millis(40));
            drop(other_program_handle);
        });
        write_papeliz_desktop_file_whole_flushed(&saved_file_path, b"after the program let go")
            .unwrap();
        release_thread.join().unwrap();
        assert_eq!(
            std::fs::read(&saved_file_path).unwrap(),
            b"after the program let go"
        );
    }

    // Duplicate and Copy To of a read-only file work, and the copy is read-only too, as a plain copy is.
    #[test]
    fn a_read_only_file_copies_and_its_copy_stays_read_only() {
        let copy_test_folder = power_safe_save_test_folder("read-only-copy");
        let original_file_path =
            copy_test_folder.join(power_safe_save_test_file_name("Signed", ".pdf"));
        std::fs::write(&original_file_path, b"a read-only file").unwrap();
        let mut original_permissions = std::fs::metadata(&original_file_path)
            .unwrap()
            .permissions();
        original_permissions.set_readonly(true);
        std::fs::set_permissions(&original_file_path, original_permissions).unwrap();
        let copied_file_path =
            copy_test_folder.join(power_safe_save_test_file_name("Signed copy", ".pdf"));
        copy_papeliz_desktop_file_flushed(&original_file_path, &copied_file_path).unwrap();
        assert_eq!(
            std::fs::read(&copied_file_path).unwrap(),
            b"a read-only file"
        );
        assert!(std::fs::metadata(&copied_file_path)
            .unwrap()
            .permissions()
            .readonly());
    }

    #[test]
    fn a_percent_encoded_path_reads_back_as_written() {
        assert_eq!(
            decode_papeliz_desktop_percent_encoded_path(
                "C%3A%5CVaults%5CGarden%20notes%5CPl%C3%A1n%20%2B%20%25.md"
            )
            .as_deref(),
            Some(r"C:\Vaults\Garden notes\Plán + %.md")
        );
        assert_eq!(
            decode_papeliz_desktop_percent_encoded_path("broken%2"),
            None
        );
        assert_eq!(
            decode_papeliz_desktop_percent_encoded_path("broken%zz"),
            None
        );
        assert_eq!(decode_papeliz_desktop_percent_encoded_path("%FF"), None);
    }

    #[cfg(target_os = "windows")]
    #[test]
    fn a_long_path_gets_the_long_path_prefix_and_a_short_one_stays() {
        let short_path = Path::new(r"C:\Vaults\Garden\Plan.md");
        assert_eq!(
            papeliz_desktop_windows_long_path(short_path),
            short_path.to_path_buf()
        );
        let long_path = PathBuf::from(format!(r"C:\Vaults\{}\Plan.md", "a".repeat(260)));
        assert!(papeliz_desktop_windows_long_path(&long_path)
            .to_string_lossy()
            .starts_with(r"\\?\C:\Vaults\"));
        let long_share_path = PathBuf::from(format!(r"\\server\share\{}.md", "b".repeat(260)));
        assert!(papeliz_desktop_windows_long_path(&long_share_path)
            .to_string_lossy()
            .starts_with(r"\\?\UNC\server\share\"));
    }

    #[test]
    fn copy_not_read_only_log_words_record_only_the_file_name_never_the_full_path() {
        let log_words = describe_papeliz_desktop_copy_not_read_only_log_words(Path::new(
            r"C:\Users\Ada\Private Vault\pzvault_12345\Signed copy.pdf",
        ));
        assert_eq!(
            log_words,
            "Signed copy.pdf was copied whole but isn't read-only, as its source is."
        );
        assert!(!log_words.contains("Ada"));
        assert!(!log_words.contains("Private Vault"));
        assert!(!log_words.contains("pzvault_12345"));
    }

    #[test]
    fn saving_unique_suffixes_are_twelve_hex_digits_from_os_randomness() {
        let first_suffix = generate_papeliz_desktop_saving_unique_suffix();
        let second_suffix = generate_papeliz_desktop_saving_unique_suffix();
        assert_eq!(first_suffix.len(), 12);
        assert_eq!(second_suffix.len(), 12);
        assert!(first_suffix
            .bytes()
            .all(|hex_byte| hex_byte.is_ascii_hexdigit() && !hex_byte.is_ascii_uppercase()));
        assert!(second_suffix
            .bytes()
            .all(|hex_byte| hex_byte.is_ascii_hexdigit() && !hex_byte.is_ascii_uppercase()));
        assert_ne!(first_suffix, second_suffix);
    }

    // One save's time on this computer, before (written, then renamed, as the fs plugin does) and after
    // (flushed, then moved written through), for a small note, 1 MB and 50 MB. Run by hand:
    // `cargo test save_times -- --ignored --nocapture`, with PAPELIZ_SAVE_TIMES_FOLDER naming a folder.
    #[test]
    #[ignore]
    fn save_times_before_and_after_flushing() {
        let save_times_folder = std::env::var_os("PAPELIZ_SAVE_TIMES_FOLDER")
            .map(PathBuf::from)
            .unwrap_or_else(|| power_safe_save_test_folder("save-times"));
        std::fs::create_dir_all(&save_times_folder).unwrap();
        let save_time_sizes: [(&str, usize); 3] = [
            ("small note (2 KB)", 2 * 1024),
            ("1 MB", 1024 * 1024),
            ("50 MB", 50 * 1024 * 1024),
        ];
        const SAVE_TIME_ROUND_COUNT: u32 = 5;
        for (save_time_size_name, save_time_byte_count) in save_time_sizes {
            let saved_bytes: Vec<u8> = (0..save_time_byte_count)
                .map(|byte_index| (byte_index % 251) as u8 + 1)
                .collect();
            let unflushed_file_path =
                save_times_folder.join(format!("unflushed-{save_time_byte_count}.bin"));
            let flushed_file_path =
                save_times_folder.join(format!("flushed-{save_time_byte_count}.bin"));
            let mut unflushed_milliseconds = Vec::new();
            let mut flushed_milliseconds = Vec::new();
            for _ in 0..SAVE_TIME_ROUND_COUNT {
                let unflushed_started_at = std::time::Instant::now();
                let unflushed_saving_file_path =
                    create_papeliz_desktop_power_safe_saving_file_path(&unflushed_file_path);
                std::fs::write(&unflushed_saving_file_path, &saved_bytes).unwrap();
                std::fs::rename(&unflushed_saving_file_path, &unflushed_file_path).unwrap();
                unflushed_milliseconds.push(unflushed_started_at.elapsed().as_secs_f64() * 1000.0);

                let flushed_started_at = std::time::Instant::now();
                write_papeliz_desktop_file_whole_flushed(&flushed_file_path, &saved_bytes).unwrap();
                flushed_milliseconds.push(flushed_started_at.elapsed().as_secs_f64() * 1000.0);
            }
            let median = |mut save_milliseconds: Vec<f64>| {
                save_milliseconds.sort_by(f64::total_cmp);
                save_milliseconds[save_milliseconds.len() / 2]
            };
            println!(
                "{save_time_size_name}: before {:.1} ms, after {:.1} ms (median of {SAVE_TIME_ROUND_COUNT}, in {})",
                median(unflushed_milliseconds),
                median(flushed_milliseconds),
                save_times_folder.display()
            );
        }
    }
}
