// Files opened on their own: one .md, .markdown or .txt file, shown read only. These files are never
// added to the writable fs plugin scope; they live in a separate Rust-managed read-only allowlist
// reached only through dedicated read-only IPC commands:
// - A file picked in the system's file dialog (Open File) is checked in Rust for extension and
//   forbidden folders, canonicalized, allowed read-only for this session, and remembered so Recent
//   Files reopens it at a later start. On Windows the list is kept in this account's registry, which
//   the page can't reach. The newest 20 are kept.
// - At every start, after the app's own folders are forbidden, each remembered file still on disk
//   with an allowed extension outside forbidden folders is added back to the read-only allowlist
//   (papeliz_desktop_vault_folders.rs calls this).
// - A file inside the app's own folders or the updater's temporary installer folders is refused.
// - A file opened from Windows (Open with, a double-click once Papeliz is the app for it) comes as an argument: at
//   the first start, for the first window; from a second launch, through the single-instance plugin. Each file
//   gets a window of its own, which takes it when its page loads; a file a window already shows brings that
//   window forward instead. It is allowed read-only and remembered as a picked file is.
// The page can't widen what it reaches or write to a read-only single file.

use std::collections::HashMap;
use std::io::Read;
use std::path::{Component, Path, PathBuf};
use std::sync::{Mutex, OnceLock};

use serde::Serialize;
use tauri::{AppHandle, Manager, Runtime, State, WebviewWindow};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_fs::FsExt;

#[cfg(windows)]
use crate::papeliz_desktop_registry_text_store::{
    read_papeliz_desktop_registry_text, write_papeliz_desktop_registry_text,
};
use crate::papeliz_desktop_vault_folders::{
    comparable_papeliz_desktop_path_key, format_canonical_desktop_path_for_storage,
    is_folder_inside_papeliz_app_folders, is_path_inside_papeliz_desktop_updater_temp_folders,
    is_same_papeliz_desktop_path, resolve_papeliz_desktop_app_folder_paths,
    system_time_to_unix_milliseconds, PapelizDesktopFolderEntryWithStat,
    PapelizDesktopUpdaterTempFoldersDenyScope,
};

#[cfg(windows)]
const PAPELIZ_DESKTOP_SINGLE_FILES_REGISTRY_KEY_PATH: &str =
    r"Software\Papeliz\Desktop\Single Files";
#[cfg(windows)]
const PAPELIZ_DESKTOP_REMEMBERED_SINGLE_FILES_REGISTRY_VALUE_NAME: &str = "remembered-single-files";
// On macOS and Linux, for now: a file in the app's data folder, which the page is kept out of.
#[cfg(not(windows))]
const PAPELIZ_DESKTOP_SINGLE_FILES_FILE_NAME: &str = "papeliz-desktop-single-files.json";

// The extensions a file may have to open on its own, lower case, without their dot.
pub(crate) const PAPELIZ_DESKTOP_SINGLE_FILE_EXTENSIONS: [&str; 3] = ["md", "markdown", "txt"];
const PAPELIZ_DESKTOP_REMEMBERED_SINGLE_FILES_MOST: usize = 20;
// Matches `papelizVaultTextFileOpenByteLimit` (5 MiB) so read-only single-file reads stay bounded.
const PAPELIZ_DESKTOP_SINGLE_FILE_MAX_BYTE_COUNT: u64 = 5 * 1024 * 1024;

// Serializes read-modify-write access to the persisted remembered single-files store across windows
// and concurrent Tauri commands within this process.
fn papeliz_desktop_single_files_store_lock() -> &'static Mutex<()> {
    static PAPELIZ_DESKTOP_SINGLE_FILES_STORE_LOCK: OnceLock<Mutex<()>> = OnceLock::new();
    PAPELIZ_DESKTOP_SINGLE_FILES_STORE_LOCK.get_or_init(|| Mutex::new(()))
}

// Read-only single files authorized for this desktop session, keyed by normalized canonical path.
// Kept strictly separate from `tauri-plugin-fs`'s `fs_scope()` so write/remove/rename capabilities
// never apply to single files opened read-only.
#[derive(Default)]
pub struct PapelizDesktopReadOnlySingleFileAllowlist(Mutex<HashMap<String, PathBuf>>);

impl PapelizDesktopReadOnlySingleFileAllowlist {
    pub(crate) fn insert_canonical_path(&self, canonical_single_file_path: PathBuf) {
        let single_file_key = comparable_papeliz_desktop_path_key(&canonical_single_file_path);
        self.0
            .lock()
            .unwrap_or_else(|poisoned_lock| poisoned_lock.into_inner())
            .insert(single_file_key, canonical_single_file_path);
    }

    pub(crate) fn contains_path(&self, candidate_single_file_path: &Path) -> bool {
        let candidate_key = comparable_papeliz_desktop_path_key(candidate_single_file_path);
        self.0
            .lock()
            .unwrap_or_else(|poisoned_lock| poisoned_lock.into_inner())
            .contains_key(&candidate_key)
    }
}

pub(crate) fn is_papeliz_desktop_single_file_path(single_file_path: &Path) -> bool {
    let has_non_empty_file_stem = single_file_path
        .file_stem()
        .is_some_and(|single_file_stem| !single_file_stem.is_empty());
    has_non_empty_file_stem
        && single_file_path
            .extension()
            .and_then(|single_file_extension| single_file_extension.to_str())
            .is_some_and(|single_file_extension| {
                PAPELIZ_DESKTOP_SINGLE_FILE_EXTENSIONS
                    .contains(&single_file_extension.to_ascii_lowercase().as_str())
            })
}

// The list after a file is opened: that file first, once, then the others, the newest 20 in all. Windows
// paths are compared without letter case or separator differences.
fn put_single_file_first_in_remembered_list(
    remembered_single_file_paths: &[PathBuf],
    opened_single_file_path: &Path,
) -> Vec<PathBuf> {
    let mut kept_single_file_paths = vec![opened_single_file_path.to_path_buf()];
    kept_single_file_paths.extend(
        remembered_single_file_paths
            .iter()
            .filter(|remembered_single_file_path| {
                !is_same_papeliz_desktop_path(remembered_single_file_path, opened_single_file_path)
            })
            .cloned(),
    );
    kept_single_file_paths.truncate(PAPELIZ_DESKTOP_REMEMBERED_SINGLE_FILES_MOST);
    kept_single_file_paths
}

fn read_remembered_single_file_paths<R: Runtime>(app_handle: &AppHandle<R>) -> Vec<PathBuf> {
    #[cfg(windows)]
    let remembered_single_files_json = {
        let _ = app_handle;
        read_papeliz_desktop_registry_text(
            PAPELIZ_DESKTOP_SINGLE_FILES_REGISTRY_KEY_PATH,
            PAPELIZ_DESKTOP_REMEMBERED_SINGLE_FILES_REGISTRY_VALUE_NAME,
        )
    };
    #[cfg(not(windows))]
    let remembered_single_files_json =
        app_handle
            .path()
            .app_data_dir()
            .ok()
            .and_then(|app_data_directory| {
                std::fs::read_to_string(
                    app_data_directory.join(PAPELIZ_DESKTOP_SINGLE_FILES_FILE_NAME),
                )
                .ok()
            });
    remembered_single_files_json
        .and_then(|single_files_json| {
            serde_json::from_str::<Vec<PathBuf>>(single_files_json.trim_start_matches('\u{feff}'))
                .ok()
        })
        .unwrap_or_default()
}

fn write_remembered_single_file_paths<R: Runtime>(
    app_handle: &AppHandle<R>,
    remembered_single_file_paths: &[PathBuf],
) -> Result<(), String> {
    let single_files_json = serde_json::to_string_pretty(remembered_single_file_paths)
        .map_err(|error| error.to_string())?;
    #[cfg(windows)]
    {
        let _ = app_handle;
        write_papeliz_desktop_registry_text(
            PAPELIZ_DESKTOP_SINGLE_FILES_REGISTRY_KEY_PATH,
            PAPELIZ_DESKTOP_REMEMBERED_SINGLE_FILES_REGISTRY_VALUE_NAME,
            &single_files_json,
        )
    }
    #[cfg(not(windows))]
    {
        let app_data_directory = app_handle
            .path()
            .app_data_dir()
            .map_err(|error| error.to_string())?;
        std::fs::create_dir_all(&app_data_directory).map_err(|error| error.to_string())?;
        crate::papeliz_desktop_power_safe_saves::write_papeliz_desktop_file_whole_flushed(
            &app_data_directory.join(PAPELIZ_DESKTOP_SINGLE_FILES_FILE_NAME),
            single_files_json.as_bytes(),
        )
        .map_err(|error| error.to_string())
    }
}

fn is_resolved_single_file_in_forbidden_folders<R: Runtime>(
    app_handle: &AppHandle<R>,
    resolved_single_file_path: &Path,
) -> bool {
    if is_folder_inside_papeliz_app_folders(
        resolved_single_file_path,
        &resolve_papeliz_desktop_app_folder_paths(app_handle),
    ) || is_path_inside_papeliz_desktop_updater_temp_folders(
        resolved_single_file_path,
        &std::env::temp_dir(),
    ) || app_handle
        .fs_scope()
        .is_forbidden(resolved_single_file_path)
    {
        return true;
    }
    app_handle
        .try_state::<PapelizDesktopUpdaterTempFoldersDenyScope>()
        .is_some_and(|updater_temp_deny_scope| {
            updater_temp_deny_scope.is_path_forbidden(resolved_single_file_path)
        })
}

// Validates and adds one canonicalized single file to the read-only allowlist (never to `fs_scope`).
pub fn allow_papeliz_desktop_single_file_read_only<R: Runtime>(
    app_handle: &AppHandle<R>,
    single_file_path: &Path,
) -> Result<PathBuf, String> {
    if !is_papeliz_desktop_single_file_path(single_file_path) {
        return Err(format!("forbidden path: {}", single_file_path.display()));
    }
    let resolved_single_file_path =
        std::fs::canonicalize(single_file_path).map_err(|error| error.to_string())?;
    if !resolved_single_file_path.is_file()
        || !is_papeliz_desktop_single_file_path(&resolved_single_file_path)
        || is_resolved_single_file_in_forbidden_folders(app_handle, &resolved_single_file_path)
    {
        return Err(format!("forbidden path: {}", single_file_path.display()));
    }
    let Some(read_only_single_file_allowlist) =
        app_handle.try_state::<PapelizDesktopReadOnlySingleFileAllowlist>()
    else {
        return Err("The desktop read-only single-file allowlist is not initialized.".to_string());
    };
    read_only_single_file_allowlist.insert_canonical_path(resolved_single_file_path.clone());
    Ok(format_canonical_desktop_path_for_storage(
        &resolved_single_file_path,
    ))
}

// Allowed read-only and remembered: a file the person opened (picked in the file dialog, or opened from Windows).
pub(crate) fn allow_and_remember_papeliz_desktop_single_file<R: Runtime>(
    app_handle: &AppHandle<R>,
    single_file_path: &Path,
) -> Result<PathBuf, String> {
    let stored_single_file_path =
        allow_papeliz_desktop_single_file_read_only(app_handle, single_file_path)?;
    let _store_lock_guard = papeliz_desktop_single_files_store_lock()
        .lock()
        .unwrap_or_else(|poisoned_lock| poisoned_lock.into_inner());
    let remembered_single_file_paths = put_single_file_first_in_remembered_list(
        &read_remembered_single_file_paths(app_handle),
        &stored_single_file_path,
    );
    write_remembered_single_file_paths(app_handle, &remembered_single_file_paths)?;
    Ok(stored_single_file_path)
}

// At start, after the app's own folders are forbidden: every remembered file still on disk is added
// to the read-only single-file allowlist (never to the writable `fs_scope`).
pub(crate) fn allow_remembered_papeliz_desktop_single_files<R: Runtime>(app_handle: &AppHandle<R>) {
    if app_handle
        .try_state::<PapelizDesktopReadOnlySingleFileAllowlist>()
        .is_none()
    {
        app_handle.manage(PapelizDesktopReadOnlySingleFileAllowlist::default());
    }
    let remembered_single_file_paths = {
        let _store_lock_guard = papeliz_desktop_single_files_store_lock()
            .lock()
            .unwrap_or_else(|poisoned_lock| poisoned_lock.into_inner());
        read_remembered_single_file_paths(app_handle)
    };
    for remembered_single_file_path in remembered_single_file_paths {
        if remembered_single_file_path.is_file() {
            let _ = allow_papeliz_desktop_single_file_read_only(
                app_handle,
                &remembered_single_file_path,
            );
        }
    }
}

// Resolves a requested single-file path against the read-only allowlist. Returns `Ok(None)` only
// when an already-allowed file has since been removed from disk; any non-allowed or forbidden path
// returns a `forbidden path:` error without acting as an existence oracle.
fn resolve_allowed_papeliz_desktop_single_file_path<R: Runtime>(
    app_handle: &AppHandle<R>,
    requested_single_file_path: &Path,
) -> Result<Option<PathBuf>, String> {
    let forbidden_path_message =
        || format!("forbidden path: {}", requested_single_file_path.display());
    if !requested_single_file_path.is_absolute()
        || !is_papeliz_desktop_single_file_path(requested_single_file_path)
    {
        return Err(forbidden_path_message());
    }
    let Some(read_only_single_file_allowlist) =
        app_handle.try_state::<PapelizDesktopReadOnlySingleFileAllowlist>()
    else {
        return Err(forbidden_path_message());
    };
    let has_parent_dir_component = requested_single_file_path
        .components()
        .any(|path_component| matches!(path_component, Component::ParentDir));
    match std::fs::canonicalize(requested_single_file_path) {
        Ok(resolved_single_file_path) => {
            if !is_papeliz_desktop_single_file_path(&resolved_single_file_path)
                || is_resolved_single_file_in_forbidden_folders(
                    app_handle,
                    &resolved_single_file_path,
                )
                || !read_only_single_file_allowlist.contains_path(&resolved_single_file_path)
            {
                return Err(forbidden_path_message());
            }
            Ok(Some(resolved_single_file_path))
        }
        Err(canonicalize_error) if canonicalize_error.kind() == std::io::ErrorKind::NotFound => {
            if !has_parent_dir_component
                && read_only_single_file_allowlist.contains_path(requested_single_file_path)
            {
                Ok(None)
            } else {
                Err(forbidden_path_message())
            }
        }
        Err(canonicalize_error) => {
            if !has_parent_dir_component
                && read_only_single_file_allowlist.contains_path(requested_single_file_path)
            {
                Err(canonicalize_error.to_string())
            } else {
                Err(forbidden_path_message())
            }
        }
    }
}

fn read_bounded_single_file_utf8_text(
    canonical_single_file_path: &Path,
    single_file_max_byte_count: u64,
) -> Result<String, String> {
    let single_file = std::fs::File::open(canonical_single_file_path)
        .map_err(|open_error| open_error.to_string())?;
    let single_file_metadata = single_file
        .metadata()
        .map_err(|metadata_error| metadata_error.to_string())?;
    if !single_file_metadata.is_file() {
        return Err(format!(
            "forbidden path: {}",
            canonical_single_file_path.display()
        ));
    }
    if single_file_metadata.len() > single_file_max_byte_count {
        return Err("Single file exceeds the 5 MB text limit.".to_string());
    }
    let mut single_file_bytes = Vec::with_capacity(
        usize::try_from(single_file_metadata.len().min(single_file_max_byte_count)).unwrap_or(0),
    );
    single_file
        .take(single_file_max_byte_count.saturating_add(1))
        .read_to_end(&mut single_file_bytes)
        .map_err(|read_error| read_error.to_string())?;
    if single_file_bytes.len() as u64 > single_file_max_byte_count {
        return Err("Single file exceeds the 5 MB text limit.".to_string());
    }
    let single_file_text = match String::from_utf8(single_file_bytes) {
        Ok(valid_utf8_text) => valid_utf8_text,
        Err(utf8_error) => String::from_utf8_lossy(utf8_error.as_bytes()).into_owned(),
    };
    Ok(single_file_text
        .strip_prefix('\u{feff}')
        .map(str::to_string)
        .unwrap_or(single_file_text))
}

pub fn read_papeliz_desktop_single_file_entry_for_app<R: Runtime>(
    app_handle: &AppHandle<R>,
    requested_single_file_path: &Path,
) -> Result<Option<PapelizDesktopFolderEntryWithStat>, String> {
    let Some(canonical_single_file_path) =
        resolve_allowed_papeliz_desktop_single_file_path(app_handle, requested_single_file_path)?
    else {
        return Ok(None);
    };
    let single_file_metadata = match std::fs::metadata(&canonical_single_file_path) {
        Ok(file_metadata) => file_metadata,
        Err(metadata_error) if metadata_error.kind() == std::io::ErrorKind::NotFound => {
            return Ok(None);
        }
        Err(metadata_error) => return Err(metadata_error.to_string()),
    };
    let is_desktop_entry_folder = single_file_metadata.is_dir();
    let desktop_entry_name = canonical_single_file_path
        .file_name()
        .map(|file_name| file_name.to_string_lossy().into_owned())
        .unwrap_or_else(|| canonical_single_file_path.to_string_lossy().into_owned());
    Ok(Some(PapelizDesktopFolderEntryWithStat {
        desktop_entry_name,
        is_desktop_entry_folder,
        desktop_file_byte_count: if is_desktop_entry_folder {
            None
        } else {
            Some(single_file_metadata.len())
        },
        desktop_entry_modified_at: if is_desktop_entry_folder {
            None
        } else {
            single_file_metadata
                .modified()
                .ok()
                .and_then(system_time_to_unix_milliseconds)
        },
    }))
}

pub fn read_papeliz_desktop_single_file_text_for_app<R: Runtime>(
    app_handle: &AppHandle<R>,
    requested_single_file_path: &Path,
) -> Result<String, String> {
    let Some(canonical_single_file_path) =
        resolve_allowed_papeliz_desktop_single_file_path(app_handle, requested_single_file_path)?
    else {
        #[cfg(windows)]
        return Err(std::io::Error::from_raw_os_error(2).to_string());
        #[cfg(not(windows))]
        return Err(std::io::Error::from(std::io::ErrorKind::NotFound).to_string());
    };
    read_bounded_single_file_utf8_text(
        &canonical_single_file_path,
        PAPELIZ_DESKTOP_SINGLE_FILE_MAX_BYTE_COUNT,
    )
}

// Reads metadata for a single file in the read-only allowlist.
#[tauri::command]
pub async fn read_papeliz_desktop_single_file_entry<R: Runtime>(
    app_handle: AppHandle<R>,
    desktop_single_file_path: String,
) -> Result<Option<PapelizDesktopFolderEntryWithStat>, String> {
    let requested_single_file_path = PathBuf::from(desktop_single_file_path);
    tauri::async_runtime::spawn_blocking(move || {
        read_papeliz_desktop_single_file_entry_for_app(&app_handle, &requested_single_file_path)
    })
    .await
    .map_err(|join_error| join_error.to_string())?
}

// Reads UTF-8 text for a single file in the read-only allowlist.
#[tauri::command]
pub async fn read_papeliz_desktop_single_file_text<R: Runtime>(
    app_handle: AppHandle<R>,
    desktop_single_file_path: String,
) -> Result<String, String> {
    let requested_single_file_path = PathBuf::from(desktop_single_file_path);
    tauri::async_runtime::spawn_blocking(move || {
        read_papeliz_desktop_single_file_text_for_app(&app_handle, &requested_single_file_path)
    })
    .await
    .map_err(|join_error| join_error.to_string())?
}

// What the file dialog gave back: the file picked, a file refused because it is inside the app's own folders
// or has an unsupported extension, or nothing when the person cancels.
#[derive(Debug, PartialEq, Serialize)]
#[serde(tag = "desktopSingleFilePickAnswer", rename_all = "kebab-case")]
pub enum PapelizDesktopSingleFilePick {
    #[serde(rename_all = "camelCase")]
    Picked {
        picked_desktop_single_file_path: String,
    },
    #[serde(rename_all = "camelCase")]
    InsidePapelizAppFolders {
        refused_desktop_single_file_path: String,
    },
    #[serde(rename_all = "camelCase")]
    UnsupportedFileType {
        refused_desktop_single_file_path: String,
    },
    Cancelled,
}

// Open File: the system's file dialog, for one .md, .markdown or .txt file. The file picked is checked
// in Rust for extension and forbidden folders, allowed read-only, and remembered.
#[tauri::command]
pub async fn pick_papeliz_desktop_single_file<R: Runtime>(
    app_handle: AppHandle<R>,
    file_picker_title: String,
) -> Result<PapelizDesktopSingleFilePick, String> {
    let dialog_app_handle = app_handle.clone();
    // The dialog blocks until the person answers, so it waits off the main thread.
    let picked_file = tauri::async_runtime::spawn_blocking(move || {
        dialog_app_handle
            .dialog()
            .file()
            .set_title(file_picker_title)
            .add_filter("Markdown or Text", &PAPELIZ_DESKTOP_SINGLE_FILE_EXTENSIONS)
            .blocking_pick_file()
    })
    .await
    .map_err(|error| error.to_string())?;

    let Some(picked_file) = picked_file else {
        return Ok(PapelizDesktopSingleFilePick::Cancelled);
    };
    let picked_single_file_path = picked_file.into_path().map_err(|error| error.to_string())?;
    if !is_papeliz_desktop_single_file_path(&picked_single_file_path) {
        return Ok(PapelizDesktopSingleFilePick::UnsupportedFileType {
            refused_desktop_single_file_path: picked_single_file_path
                .to_string_lossy()
                .into_owned(),
        });
    }
    let resolved_single_file_path =
        std::fs::canonicalize(&picked_single_file_path).map_err(|error| error.to_string())?;
    if !resolved_single_file_path.is_file()
        || !is_papeliz_desktop_single_file_path(&resolved_single_file_path)
    {
        return Ok(PapelizDesktopSingleFilePick::UnsupportedFileType {
            refused_desktop_single_file_path: picked_single_file_path
                .to_string_lossy()
                .into_owned(),
        });
    }
    if is_resolved_single_file_in_forbidden_folders(&app_handle, &resolved_single_file_path) {
        return Ok(PapelizDesktopSingleFilePick::InsidePapelizAppFolders {
            refused_desktop_single_file_path: picked_single_file_path
                .to_string_lossy()
                .into_owned(),
        });
    }
    let stored_single_file_path =
        allow_and_remember_papeliz_desktop_single_file(&app_handle, &resolved_single_file_path)?;
    Ok(PapelizDesktopSingleFilePick::Picked {
        picked_desktop_single_file_path: stored_single_file_path.to_string_lossy().into_owned(),
    })
}

// The file each window was opened for, by the window's label, until its page takes it.
#[derive(Default)]
pub struct PapelizDesktopWindowOpenedSingleFiles(Mutex<HashMap<String, PathBuf>>);

// The claim a window makes for a file it shows on its own (papeliz-desktop-window-vault-claims.ts makes the
// same one): the path with backslashes, in lower case, since Windows ignores letter case.
pub(crate) fn papeliz_desktop_single_file_window_claim(single_file_path: &Path) -> String {
    format!(
        "single-file:{}",
        single_file_path
            .to_string_lossy()
            .replace('/', "\\")
            .to_lowercase()
    )
}

// The files among a start's arguments: after the program's own path, each that isn't a switch, taken from the
// folder it was started in when relative, and kept when it is a .md, .markdown or .txt file on disk.
pub(crate) fn find_papeliz_desktop_single_file_arguments(
    start_arguments: &[String],
    start_working_folder: &Path,
) -> Vec<PathBuf> {
    start_arguments
        .iter()
        .skip(1)
        .filter(|start_argument| !start_argument.starts_with('-'))
        .map(|start_argument| {
            let argument_path = PathBuf::from(start_argument.trim_matches('"'));
            if argument_path.is_absolute() {
                argument_path
            } else {
                start_working_folder.join(argument_path)
            }
        })
        .filter(|argument_path| {
            argument_path.is_file() && is_papeliz_desktop_single_file_path(argument_path)
        })
        .collect()
}

// Each file opened from Windows: allowed and remembered, then shown. A file a window already shows brings that
// window forward. The first file may go to a window just made (the first start's), the others to new windows.
pub(crate) fn open_papeliz_desktop_single_files_from_windows(
    app_handle: &AppHandle,
    single_file_paths: Vec<PathBuf>,
    mut first_window_label: Option<&str>,
) {
    let window_opened_single_files = app_handle.state::<PapelizDesktopWindowOpenedSingleFiles>();
    for single_file_path in single_file_paths {
        let Ok(stored_single_file_path) =
            allow_and_remember_papeliz_desktop_single_file(app_handle, &single_file_path)
        else {
            continue;
        };
        if crate::papeliz_desktop_windows::bring_forward_papeliz_desktop_window_showing(
            app_handle,
            &papeliz_desktop_single_file_window_claim(&stored_single_file_path),
        ) {
            continue;
        }
        let window_label = match first_window_label.take() {
            Some(first_window_label) => first_window_label.to_string(),
            None => {
                match crate::papeliz_desktop_windows::open_papeliz_desktop_new_window(app_handle) {
                    Ok(new_window_label) => new_window_label,
                    Err(_) => continue,
                }
            }
        };
        window_opened_single_files
            .0
            .lock()
            .unwrap_or_else(|poisoned_lock| poisoned_lock.into_inner())
            .insert(window_label, stored_single_file_path);
    }
}

// The file this window was opened for, once: its page takes it as it loads, and opens it.
#[tauri::command]
pub fn take_papeliz_desktop_window_opened_single_file(
    window: WebviewWindow,
    window_opened_single_files: State<'_, PapelizDesktopWindowOpenedSingleFiles>,
) -> Option<String> {
    window_opened_single_files
        .0
        .lock()
        .unwrap_or_else(|poisoned_lock| poisoned_lock.into_inner())
        .remove(window.label())
        .map(|single_file_path| single_file_path.to_string_lossy().into_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_start_finds_the_markdown_and_text_files_among_its_arguments() {
        let start_working_folder = std::env::temp_dir()
            .join("papeliz-desktop-single-file-argument-tests")
            .join(std::process::id().to_string());
        std::fs::create_dir_all(&start_working_folder).expect("make the test folder");
        for test_file_name in ["notes.md", "todo.txt", "photo.png"] {
            std::fs::write(start_working_folder.join(test_file_name), "text")
                .expect("write the test file");
        }
        let start_arguments: Vec<String> = vec![
            r"C:Program FilesPapelizpapeliz-desktop.exe".to_string(),
            "--flag".to_string(),
            start_working_folder
                .join("notes.md")
                .to_string_lossy()
                .into_owned(),
            "todo.txt".to_string(),
            "photo.png".to_string(),
            "missing.md".to_string(),
        ];
        assert_eq!(
            find_papeliz_desktop_single_file_arguments(&start_arguments, &start_working_folder),
            vec![
                start_working_folder.join("notes.md"),
                start_working_folder.join("todo.txt")
            ]
        );
    }

    #[test]
    fn a_window_claims_a_file_by_its_path_in_lower_case_with_backslashes() {
        assert_eq!(
            papeliz_desktop_single_file_window_claim(Path::new("D:/Work/Launch/Meeting-Notes.md")),
            r"single-file:d:\work\launch\meeting-notes.md"
        );
    }

    #[test]
    fn only_markdown_and_text_files_open_on_their_own_in_any_letter_case() {
        for single_file_path in [
            r"D:\Work\notes.md",
            r"D:\Work\Read Me.MARKDOWN",
            r"D:\Work\todo.Txt",
        ] {
            assert!(
                is_papeliz_desktop_single_file_path(Path::new(single_file_path)),
                "{single_file_path}"
            );
        }
        for other_file_path in [
            r"D:\Work\photo.png",
            r"D:\Work\notes.md.bak",
            r"D:\Work\README",
            r"D:\Work\.md",
            r"D:\Work\tool.exe",
            r"D:\Work\script.ps1",
            r"D:\Work\settings.json",
        ] {
            assert!(
                !is_papeliz_desktop_single_file_path(Path::new(other_file_path)),
                "{other_file_path}"
            );
        }
    }

    #[test]
    fn the_remembered_list_puts_the_file_opened_first_once_and_keeps_the_newest_twenty() {
        let remembered_single_file_paths: Vec<PathBuf> = (0..25)
            .map(|file_number| PathBuf::from(format!(r"D:\Notes\note {file_number}.md")))
            .collect();
        #[cfg(windows)]
        let reopened_single_file_path = Path::new(r"d:/notes/NOTE 3.md");
        #[cfg(not(windows))]
        let reopened_single_file_path = Path::new(r"D:\Notes\note 3.md");
        let kept_single_file_paths = put_single_file_first_in_remembered_list(
            &remembered_single_file_paths,
            reopened_single_file_path,
        );
        assert_eq!(kept_single_file_paths.len(), 20);
        assert_eq!(
            kept_single_file_paths[0],
            reopened_single_file_path.to_path_buf()
        );
        assert_eq!(
            kept_single_file_paths[1],
            PathBuf::from(r"D:\Notes\note 0.md")
        );
        assert!(!kept_single_file_paths[1..].contains(&PathBuf::from(r"D:\Notes\note 3.md")));
    }

    #[test]
    fn the_file_dialog_answers_reach_the_page_in_its_own_words() {
        let picked_answer = serde_json::to_value(PapelizDesktopSingleFilePick::Picked {
            picked_desktop_single_file_path: r"D:\Work\notes.md".to_string(),
        })
        .unwrap();
        assert_eq!(
            picked_answer,
            serde_json::json!({ "desktopSingleFilePickAnswer": "picked", "pickedDesktopSingleFilePath": r"D:\Work\notes.md" })
        );
        let refused_answer =
            serde_json::to_value(PapelizDesktopSingleFilePick::InsidePapelizAppFolders {
                refused_desktop_single_file_path: r"C:\App\a.md".to_string(),
            })
            .unwrap();
        assert_eq!(
            refused_answer,
            serde_json::json!({ "desktopSingleFilePickAnswer": "inside-papeliz-app-folders", "refusedDesktopSingleFilePath": r"C:\App\a.md" })
        );
        let unsupported_answer =
            serde_json::to_value(PapelizDesktopSingleFilePick::UnsupportedFileType {
                refused_desktop_single_file_path: r"C:\Work\script.ps1".to_string(),
            })
            .unwrap();
        assert_eq!(
            unsupported_answer,
            serde_json::json!({ "desktopSingleFilePickAnswer": "unsupported-file-type", "refusedDesktopSingleFilePath": r"C:\Work\script.ps1" })
        );
        assert_eq!(
            serde_json::to_value(PapelizDesktopSingleFilePick::Cancelled).unwrap(),
            serde_json::json!({ "desktopSingleFilePickAnswer": "cancelled" })
        );
    }

    #[test]
    fn bounded_single_file_text_reader_strips_bom_and_rejects_oversized_files() {
        let single_file_test_folder = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("target")
            .join("papeliz-desktop-single-file-read-tests")
            .join(std::process::id().to_string());
        std::fs::create_dir_all(&single_file_test_folder).unwrap();
        let bom_note_path = single_file_test_folder.join("bom.md");
        std::fs::write(&bom_note_path, "\u{feff}# Hello\n").unwrap();
        assert_eq!(
            read_bounded_single_file_utf8_text(&bom_note_path, 128).unwrap(),
            "# Hello\n"
        );
        let oversized_note_path = single_file_test_folder.join("oversized.md");
        std::fs::write(&oversized_note_path, vec![b'a'; 200]).unwrap();
        assert!(read_bounded_single_file_utf8_text(&oversized_note_path, 128).is_err());
    }

    #[test]
    fn read_only_single_file_allowlist_matches_normalized_paths_and_rejects_unknown_paths() {
        let allowlist = PapelizDesktopReadOnlySingleFileAllowlist::default();
        let allowed_path = PathBuf::from(r"C:\Users\Ada\Notes\Meeting.md");
        allowlist.insert_canonical_path(allowed_path.clone());
        assert!(allowlist.contains_path(&allowed_path));
        #[cfg(windows)]
        assert!(allowlist.contains_path(Path::new(r"c:/users/ADA/notes/meeting.md")));
        assert!(!allowlist.contains_path(Path::new(r"C:\Users\Ada\Notes\Other.md")));
    }
}
