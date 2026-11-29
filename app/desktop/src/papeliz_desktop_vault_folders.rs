// The folders the person picked for vaults. The page's file calls (Tauri's fs plugin) reach only
// these folders and what is inside them.
// - A folder picked in the system's own folder dialog, opened here in Rust, is allowed for this
//   session.
// - New Vault's default place, <Documents>\Papeliz, is allowed for this session once the page asks
//   for its path, as if it were picked. Only that folder: never the rest of Documents.
// - A vault folder the page asks to remember (the picked folder for Open Vault, or the folder New
//   Vault made inside the picked one) is allowed again at every start, so a recent vault reopens by
//   its path. Only a folder inside one picked in this session can be remembered, so a parent picked
//   for New Vault, like Documents, is never allowed again. On Windows the list is kept in this
//   account's registry, which the page can't reach.
// - The app's own folders are forbidden at every start, before any vault folder is allowed. A forbid
//   wins over every allow, so a vault folder that holds them, such as a home folder, still can't reach
//   them. A folder picked inside them is refused at the pick (Open Vault, New Vault, Choose Again), so
//   the page can say why instead of failing later.
// - The page may ask whether its recent vaults' folders are still remembered and still there, one
//   answer per path. It never receives the list itself.
// The page can't widen what it reaches.

use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};

use serde::Serialize;
use tauri::utils::config::FsScope;
use tauri::{AppHandle, Manager, Runtime, State};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_fs::FsExt;

#[cfg(windows)]
use crate::papeliz_desktop_registry_text_store::{
    read_papeliz_desktop_registry_text, write_papeliz_desktop_registry_text,
};

// On Windows: one value under this account's own registry key, beside the subscription programs' picks.
#[cfg(windows)]
const PAPELIZ_DESKTOP_VAULT_FOLDERS_REGISTRY_KEY_PATH: &str =
    r"Software\Papeliz\Desktop\Vault Folders";
#[cfg(windows)]
const PAPELIZ_DESKTOP_REMEMBERED_VAULT_FOLDERS_REGISTRY_VALUE_NAME: &str =
    "remembered-vault-folders";
// The list's file in the app's data folder: still the list on macOS and Linux, which have no
// native-only store yet. On Windows it is never read, since a copy there may have been planted.
#[cfg(any(test, not(windows)))]
const PAPELIZ_DESKTOP_VAULT_FOLDERS_FILE_NAME: &str = "papeliz-desktop-vault-folders.json";
const PAPELIZ_DESKTOP_NEW_VAULT_DEFAULT_PARENT_FOLDER_NAME: &str = "Papeliz";

// The folders picked in this session, resolved (no `..`, the disk's own letter case), so a vault folder
// is remembered only inside one of them.
#[derive(Default)]
pub struct PapelizDesktopPickedVaultFolders(Mutex<Vec<PathBuf>>);

// Serializes read-modify-write access to the persisted remembered vault folders store across windows
// and concurrent Tauri commands within this process.
fn papeliz_desktop_vault_folders_store_lock() -> &'static Mutex<()> {
    static PAPELIZ_DESKTOP_VAULT_FOLDERS_STORE_LOCK: OnceLock<Mutex<()>> = OnceLock::new();
    PAPELIZ_DESKTOP_VAULT_FOLDERS_STORE_LOCK.get_or_init(|| Mutex::new(()))
}

// Path::starts_with compares whole folder names, so "C:\Notes 2" is not inside "C:\Notes".
fn is_vault_folder_inside_an_allowed_folder(
    resolved_vault_folder_path: &Path,
    resolved_allowed_folder_paths: &[PathBuf],
) -> bool {
    resolved_allowed_folder_paths
        .iter()
        .any(|resolved_allowed_folder_path| {
            resolved_vault_folder_path.starts_with(resolved_allowed_folder_path)
        })
}

// Where the list of remembered vault folders is kept.
#[derive(Clone, Debug, PartialEq)]
enum PapelizDesktopRememberedVaultFoldersPlace {
    // On Windows: a value under this registry key, of this account's own registry.
    #[cfg(windows)]
    RegistryKey(String),
    // Elsewhere, for now: this file in the app's data folder, which the page is kept out of.
    #[cfg(any(test, not(windows)))]
    AppDataFile(PathBuf),
}

// The place on this system. On Windows the app's data folder isn't looked at, so a list left there is
// never read.
fn remembered_vault_folders_place_on_this_system(
    app_data_directory: Option<PathBuf>,
) -> Option<PapelizDesktopRememberedVaultFoldersPlace> {
    #[cfg(windows)]
    {
        let _ = app_data_directory;
        Some(PapelizDesktopRememberedVaultFoldersPlace::RegistryKey(
            PAPELIZ_DESKTOP_VAULT_FOLDERS_REGISTRY_KEY_PATH.to_string(),
        ))
    }
    #[cfg(not(windows))]
    {
        app_data_directory.map(|app_data_directory| {
            PapelizDesktopRememberedVaultFoldersPlace::AppDataFile(
                app_data_directory.join(PAPELIZ_DESKTOP_VAULT_FOLDERS_FILE_NAME),
            )
        })
    }
}

fn remembered_vault_folders_place<R: Runtime>(
    app_handle: &AppHandle<R>,
) -> Option<PapelizDesktopRememberedVaultFoldersPlace> {
    remembered_vault_folders_place_on_this_system(app_handle.path().app_data_dir().ok())
}

fn read_remembered_vault_folder_paths_at(
    remembered_vault_folders_place: &PapelizDesktopRememberedVaultFoldersPlace,
) -> Vec<PathBuf> {
    let remembered_vault_folders_json = match remembered_vault_folders_place {
        #[cfg(windows)]
        PapelizDesktopRememberedVaultFoldersPlace::RegistryKey(registry_key_path) => {
            read_papeliz_desktop_registry_text(
                registry_key_path,
                PAPELIZ_DESKTOP_REMEMBERED_VAULT_FOLDERS_REGISTRY_VALUE_NAME,
            )
        }
        #[cfg(any(test, not(windows)))]
        PapelizDesktopRememberedVaultFoldersPlace::AppDataFile(vault_folders_file_path) => {
            std::fs::read_to_string(vault_folders_file_path).ok()
        }
    };
    remembered_vault_folders_json
        // A file saved by hand in a Windows editor may start with a byte-order mark.
        .and_then(|vault_folders_json| {
            serde_json::from_str::<Vec<PathBuf>>(vault_folders_json.trim_start_matches('\u{feff}'))
                .ok()
        })
        .unwrap_or_default()
}

fn write_remembered_vault_folder_paths_at(
    remembered_vault_folders_place: &PapelizDesktopRememberedVaultFoldersPlace,
    remembered_vault_folder_paths: &[PathBuf],
) -> Result<(), String> {
    let vault_folders_json = serde_json::to_string_pretty(remembered_vault_folder_paths)
        .map_err(|error| error.to_string())?;
    match remembered_vault_folders_place {
        #[cfg(windows)]
        PapelizDesktopRememberedVaultFoldersPlace::RegistryKey(registry_key_path) => {
            write_papeliz_desktop_registry_text(
                registry_key_path,
                PAPELIZ_DESKTOP_REMEMBERED_VAULT_FOLDERS_REGISTRY_VALUE_NAME,
                &vault_folders_json,
            )
        }
        #[cfg(any(test, not(windows)))]
        PapelizDesktopRememberedVaultFoldersPlace::AppDataFile(vault_folders_file_path) => {
            if let Some(app_data_directory) = vault_folders_file_path.parent() {
                std::fs::create_dir_all(app_data_directory).map_err(|error| error.to_string())?;
            }
            // Flushed to the disk before it replaces the old list, so a power cut can't empty it and lose
            // every remembered vault.
            crate::papeliz_desktop_power_safe_saves::write_papeliz_desktop_file_whole_flushed(
                vault_folders_file_path,
                vault_folders_json.as_bytes(),
            )
            .map_err(|error| error.to_string())
        }
    }
}

fn read_remembered_vault_folder_paths<R: Runtime>(app_handle: &AppHandle<R>) -> Vec<PathBuf> {
    remembered_vault_folders_place(app_handle)
        .map(|remembered_vault_folders_place| {
            read_remembered_vault_folder_paths_at(&remembered_vault_folders_place)
        })
        .unwrap_or_default()
}

fn write_remembered_vault_folder_paths<R: Runtime>(
    app_handle: &AppHandle<R>,
    remembered_vault_folder_paths: &[PathBuf],
) -> Result<(), String> {
    let remembered_vault_folders_place = remembered_vault_folders_place(app_handle)
        .ok_or_else(|| "The app's data folder is not known.".to_string())?;
    write_remembered_vault_folder_paths_at(
        &remembered_vault_folders_place,
        remembered_vault_folder_paths,
    )
}

fn allow_vault_folder_for_file_calls<R: Runtime>(
    app_handle: &AppHandle<R>,
    vault_folder_path: &Path,
) -> Result<(), String> {
    app_handle
        .fs_scope()
        .allow_directory(vault_folder_path, true)
        .map_err(|error| error.to_string())
}

// The app's own folders: config, data, local data, cache and log, each once (on Windows the config and
// data folders are one, and the log folder is inside the local data folder).
fn papeliz_desktop_app_folder_paths<R: Runtime>(app_handle: &AppHandle<R>) -> Vec<PathBuf> {
    let app_paths = app_handle.path();
    let mut app_folder_paths: Vec<PathBuf> = Vec::new();
    for app_folder_path in [
        app_paths.app_config_dir(),
        app_paths.app_data_dir(),
        app_paths.app_local_data_dir(),
        app_paths.app_cache_dir(),
        app_paths.app_log_dir(),
    ]
    .into_iter()
    .flatten()
    {
        if !app_folder_paths.contains(&app_folder_path) {
            app_folder_paths.push(app_folder_path);
        }
    }
    app_folder_paths
}

// Each app folder, and everything inside it, is forbidden to the page's file calls. A forbid wins over
// every allow, now and later in the session. A folder that isn't there yet is forbidden too: the scope
// ignores letter case in its names, so one the page makes later, in any letter case, still matches.
pub fn forbid_papeliz_desktop_app_folders_in_page_file_scope(
    page_file_scope: &tauri::fs::Scope,
    app_folder_paths: &[PathBuf],
) -> Result<(), String> {
    for app_folder_path in app_folder_paths {
        page_file_scope
            .forbid_directory(app_folder_path, true)
            .map_err(|error| error.to_string())?;
    }
    Ok(())
}

// Temporary installer folders that `tauri-plugin-updater` makes in the system temp directory. This copy carries no
// updater, but an earlier one on the same computer (1.0.0 Preview 1's direct download) does, so its folders stay
// out of the page's reach:
// - Windows: `{app_name}-{version}-updater-*` (for "Papeliz" and "papeliz-desktop")
// - macOS/Linux: `tauri_current_app*`, `tauri_updated_app*`, `tauri_*_update*`
// Kept in step with the `$TEMP/...` deny entries in `capabilities/papeliz-desktop-main-window.json`.
pub(crate) const PAPELIZ_DESKTOP_UPDATER_TEMP_FOLDER_GLOB_PATTERNS: [&str; 5] = [
    "Papeliz-*-updater-*",
    "papeliz-desktop-*-updater-*",
    "tauri_current_app*",
    "tauri_updated_app*",
    "tauri_*_update*",
];

// Glob-based deny scope for updater temp folders, held in Tauri state so Papeliz's own file commands
// enforce the exact same deny rules as `tauri-plugin-fs` does from `capabilities/papeliz-desktop-main-window.json`.
pub struct PapelizDesktopUpdaterTempFoldersDenyScope(tauri::fs::Scope);

impl PapelizDesktopUpdaterTempFoldersDenyScope {
    pub fn is_path_forbidden(&self, candidate_path: &Path) -> bool {
        self.0.is_forbidden(candidate_path)
    }

    pub fn scope(&self) -> &tauri::fs::Scope {
        &self.0
    }
}

fn is_updater_temp_folder_entry_name(folder_entry_name: &str) -> bool {
    let lower_entry_name = folder_entry_name.to_ascii_lowercase();
    lower_entry_name
        .strip_prefix("papeliz-")
        .is_some_and(|remainder| remainder.contains("-updater-"))
        || lower_entry_name
            .strip_prefix("papeliz-desktop-")
            .is_some_and(|remainder| remainder.contains("-updater-"))
        || lower_entry_name.starts_with("tauri_current_app")
        || lower_entry_name.starts_with("tauri_updated_app")
        || lower_entry_name
            .strip_prefix("tauri_")
            .is_some_and(|remainder| remainder.contains("_update"))
}

pub(crate) fn strip_windows_verbatim_disk_prefix(path: &Path) -> PathBuf {
    #[cfg(windows)]
    {
        let path_text = path.to_string_lossy();
        if let Some(unc_remainder) = path_text.strip_prefix(r"\\?\UNC\") {
            return PathBuf::from(format!(r"\\{unc_remainder}"));
        }
        if let Some(stripped_path_text) = path_text.strip_prefix(r"\\?\") {
            return PathBuf::from(stripped_path_text);
        }
    }
    path.to_path_buf()
}

// Formats a canonicalized desktop path for storage and display: drops the `\\?\` prefix for regular
// Windows paths up to 247 characters while preserving it for long paths and UNC verbatim paths.
pub(crate) fn format_canonical_desktop_path_for_storage(canonical_desktop_path: &Path) -> PathBuf {
    #[cfg(windows)]
    {
        const PAPELIZ_DESKTOP_WINDOWS_SHORT_PATH_LONGEST_LENGTH: usize = 247;
        let path_text = canonical_desktop_path.to_string_lossy();
        if let Some(stripped_path_text) = path_text.strip_prefix(r"\\?\") {
            if !stripped_path_text.starts_with(r"UNC\")
                && stripped_path_text.len() <= PAPELIZ_DESKTOP_WINDOWS_SHORT_PATH_LONGEST_LENGTH
            {
                return PathBuf::from(stripped_path_text);
            }
        }
    }
    canonical_desktop_path.to_path_buf()
}

// Normalized comparison key for desktop paths. On Windows, strips verbatim prefixes, normalizes
// separators, trims trailing slashes, and compares case-insensitively.
pub(crate) fn comparable_papeliz_desktop_path_key(desktop_path: &Path) -> String {
    #[cfg(windows)]
    {
        let stripped_path = strip_windows_verbatim_disk_prefix(desktop_path);
        let raw_text = stripped_path.to_string_lossy().replace('/', "\\");
        let is_unc_path = raw_text.starts_with(r"\\");
        let body_start = if is_unc_path { 2 } else { 0 };
        let mut normalized_text = String::with_capacity(raw_text.len());
        if is_unc_path {
            normalized_text.push_str(r"\\");
        }
        let mut previous_was_backslash = false;
        for path_character in raw_text[body_start..].chars() {
            if path_character == '\\' {
                if !previous_was_backslash {
                    normalized_text.push('\\');
                    previous_was_backslash = true;
                }
            } else {
                normalized_text.push(path_character);
                previous_was_backslash = false;
            }
        }
        while normalized_text.ends_with('\\') && normalized_text.len() > 2 {
            normalized_text.pop();
        }
        normalized_text.to_lowercase()
    }
    #[cfg(not(windows))]
    {
        let raw_text = desktop_path.to_string_lossy();
        let mut normalized_text = String::with_capacity(raw_text.len());
        let mut previous_was_slash = false;
        for path_character in raw_text.chars() {
            if path_character == '/' {
                if !previous_was_slash {
                    normalized_text.push('/');
                    previous_was_slash = true;
                }
            } else {
                normalized_text.push(path_character);
                previous_was_slash = false;
            }
        }
        while normalized_text.ends_with('/') && normalized_text.len() > 1 {
            normalized_text.pop();
        }
        normalized_text
    }
}

pub(crate) fn is_same_papeliz_desktop_path(
    first_desktop_path: &Path,
    second_desktop_path: &Path,
) -> bool {
    comparable_papeliz_desktop_path_key(first_desktop_path)
        == comparable_papeliz_desktop_path_key(second_desktop_path)
}

fn comparable_path_components(path: &Path) -> Vec<String> {
    strip_windows_verbatim_disk_prefix(path)
        .components()
        .map(|path_component| {
            path_component
                .as_os_str()
                .to_string_lossy()
                .to_ascii_lowercase()
        })
        .collect()
}

// Whether a resolved path sits at or inside one of the updater's temporary installer folders under
// `system_temp_folder_path`. Compares case-insensitively so Windows and case-insensitive volumes
// cannot sidestep the check with mixed case.
pub(crate) fn is_path_inside_papeliz_desktop_updater_temp_folders(
    resolved_path: &Path,
    system_temp_folder_path: &Path,
) -> bool {
    let resolved_temp_folder_path = std::fs::canonicalize(system_temp_folder_path)
        .unwrap_or_else(|_| system_temp_folder_path.to_path_buf());
    let temp_components = comparable_path_components(&resolved_temp_folder_path);
    let candidate_components = comparable_path_components(resolved_path);
    if temp_components.is_empty() || candidate_components.len() <= temp_components.len() {
        return false;
    }
    if candidate_components[..temp_components.len()] != temp_components[..] {
        return false;
    }
    is_updater_temp_folder_entry_name(&candidate_components[temp_components.len()])
}

fn updater_temp_folder_deny_pattern_paths(system_temp_folder_path: &Path) -> Vec<PathBuf> {
    let mut deny_pattern_paths =
        Vec::with_capacity(PAPELIZ_DESKTOP_UPDATER_TEMP_FOLDER_GLOB_PATTERNS.len() * 2);
    for updater_folder_pattern in PAPELIZ_DESKTOP_UPDATER_TEMP_FOLDER_GLOB_PATTERNS {
        let folder_pattern_path = system_temp_folder_path.join(updater_folder_pattern);
        deny_pattern_paths.push(folder_pattern_path.clone());
        deny_pattern_paths.push(folder_pattern_path.join("**"));
    }
    deny_pattern_paths
}

// Forbids the updater's temporary installer folders under `system_temp_folder_path`:
// - Builds a real `tauri::fs::Scope` with unescaped glob deny patterns (`<temp>/<pattern>` and
//   `<temp>/<pattern>/**`), matching how `tauri-plugin-fs` evaluates the capability's `fs:scope`
//   deny list for both existing and future updater temp folders (`tauri::fs::Scope::forbid_directory`
//   escapes `*`, so glob denies require `tauri::fs::Scope::new`).
// - Also forbids any already-existing matching updater temp folders directly on `page_file_scope`.
// Returns the built glob deny scope, failing closed on any error.
pub fn forbid_papeliz_desktop_updater_temp_folders_in_page_file_scope<R: Runtime, M: Manager<R>>(
    manager: &M,
    page_file_scope: &tauri::fs::Scope,
    system_temp_folder_path: &Path,
) -> Result<PapelizDesktopUpdaterTempFoldersDenyScope, String> {
    if system_temp_folder_path.as_os_str().is_empty() || !system_temp_folder_path.is_absolute() {
        return Err("The system temp folder path must be absolute.".to_string());
    }

    let deny_pattern_paths = updater_temp_folder_deny_pattern_paths(system_temp_folder_path);
    let updater_temp_deny_scope = tauri::fs::Scope::new(
        manager,
        &FsScope::Scope {
            allow: Vec::new(),
            deny: deny_pattern_paths,
            require_literal_leading_dot: None,
        },
    )
    .map_err(|error| error.to_string())?;

    // Defense-in-depth: also forbid any already-existing updater temp folders on the runtime fs scope.
    if let Ok(temp_entries) = std::fs::read_dir(system_temp_folder_path) {
        for temp_entry in temp_entries.flatten() {
            let entry_name = temp_entry.file_name().to_string_lossy().into_owned();
            if is_updater_temp_folder_entry_name(&entry_name) {
                page_file_scope
                    .forbid_directory(temp_entry.path(), true)
                    .map_err(|error| error.to_string())?;
            }
        }
    }

    Ok(PapelizDesktopUpdaterTempFoldersDenyScope(
        updater_temp_deny_scope,
    ))
}

// At start, before the page loads: the app's own folders and the updater's temp installer folders are
// forbidden first, then every remembered vault folder still on disk is allowed again, and every file
// remembered from Open File (papeliz_desktop_single_files.rs). One that has gone stays remembered, so
// a drive that comes back later works again. If forbidding either fails, nothing remembered is allowed.
pub fn set_up_papeliz_desktop_page_file_scope<R: Runtime>(app_handle: &AppHandle<R>) {
    let page_file_scope = app_handle.fs_scope();
    if forbid_papeliz_desktop_app_folders_in_page_file_scope(
        &page_file_scope,
        &papeliz_desktop_app_folder_paths(app_handle),
    )
    .is_err()
    {
        return;
    }
    let Ok(updater_temp_deny_scope) =
        forbid_papeliz_desktop_updater_temp_folders_in_page_file_scope(
            app_handle,
            &page_file_scope,
            &std::env::temp_dir(),
        )
    else {
        return;
    };
    app_handle.manage(updater_temp_deny_scope);
    let remembered_vault_folder_paths = {
        let _store_lock_guard = papeliz_desktop_vault_folders_store_lock()
            .lock()
            .unwrap_or_else(|poisoned_lock| poisoned_lock.into_inner());
        read_remembered_vault_folder_paths(app_handle)
    };
    let resolved_app_folder_paths = resolve_papeliz_desktop_app_folder_paths(app_handle);
    let system_temp_folder_path = std::env::temp_dir();
    for remembered_vault_folder_path in remembered_vault_folder_paths {
        let Ok(resolved_vault_folder_path) = std::fs::canonicalize(&remembered_vault_folder_path)
        else {
            continue;
        };
        if !resolved_vault_folder_path.is_dir()
            || is_folder_inside_papeliz_app_folders(
                &resolved_vault_folder_path,
                &resolved_app_folder_paths,
            )
            || is_path_inside_papeliz_desktop_updater_temp_folders(
                &resolved_vault_folder_path,
                &system_temp_folder_path,
            )
        {
            continue;
        }
        let canonical_vault_folder_path =
            format_canonical_desktop_path_for_storage(&resolved_vault_folder_path);
        let _ = allow_vault_folder_for_file_calls(app_handle, &canonical_vault_folder_path);
    }
    crate::papeliz_desktop_single_files::allow_remembered_papeliz_desktop_single_files(app_handle);
}

// The app's own folders that are on disk, resolved like a picked folder, to tell whether a folder is
// inside one. One not made yet can't hold a folder.
pub(crate) fn resolve_papeliz_desktop_app_folder_paths<R: Runtime>(
    app_handle: &AppHandle<R>,
) -> Vec<PathBuf> {
    papeliz_desktop_app_folder_paths(app_handle)
        .iter()
        .filter_map(|app_folder_path| std::fs::canonicalize(app_folder_path).ok())
        .collect()
}

// A folder at or inside one of the app's own folders (its settings, data, cache or logs) can never be a
// vault: the page's file calls can't reach it.
pub(crate) fn is_folder_inside_papeliz_app_folders(
    resolved_folder_path: &Path,
    resolved_app_folder_paths: &[PathBuf],
) -> bool {
    is_vault_folder_inside_an_allowed_folder(resolved_folder_path, resolved_app_folder_paths)
}

// Where the folder dialog opens when the page asks for a folder: that folder, or, when it has gone from
// its place, the nearest folder above it that is still there.
fn find_folder_dialog_starting_folder(asked_starting_folder_path: &Path) -> Option<PathBuf> {
    asked_starting_folder_path
        .ancestors()
        .find(|starting_folder_ancestor| {
            !starting_folder_ancestor.as_os_str().is_empty() && starting_folder_ancestor.is_dir()
        })
        .map(Path::to_path_buf)
}

// What the folder dialog gave back: the folder picked, a folder refused because it is inside the app's
// own folders (never allowed), or nothing when the person cancels.
#[derive(Debug, PartialEq, Serialize)]
#[serde(tag = "desktopFolderPickAnswer", rename_all = "kebab-case")]
pub enum PapelizDesktopVaultFolderPick {
    #[serde(rename_all = "camelCase")]
    Picked {
        picked_desktop_folder_path: String,
    },
    #[serde(rename_all = "camelCase")]
    InsidePapelizAppFolders {
        refused_desktop_folder_path: String,
    },
    Cancelled,
}

// The system folder dialog, with the title the page asks for, opened at the folder it asks for (Choose
// Again opens it at the recent vault's folder). The folder picked is allowed for this session; the page
// remembers a vault folder separately. A folder inside the app's own folders is refused and never
// allowed.
#[tauri::command]
pub async fn pick_papeliz_desktop_vault_folder<R: Runtime>(
    app_handle: AppHandle<R>,
    picked_vault_folders: State<'_, PapelizDesktopPickedVaultFolders>,
    folder_picker_title: String,
    folder_picker_starting_folder_path: Option<String>,
) -> Result<PapelizDesktopVaultFolderPick, String> {
    let dialog_app_handle = app_handle.clone();
    let folder_dialog_starting_folder =
        folder_picker_starting_folder_path
            .as_deref()
            .and_then(|asked_starting_folder_path| {
                find_folder_dialog_starting_folder(Path::new(asked_starting_folder_path))
            });
    // The dialog blocks until the person answers, so it waits off the main thread.
    let picked_folder = tauri::async_runtime::spawn_blocking(move || {
        let mut folder_dialog = dialog_app_handle
            .dialog()
            .file()
            .set_title(folder_picker_title);
        if let Some(folder_dialog_starting_folder) = folder_dialog_starting_folder {
            folder_dialog = folder_dialog.set_directory(folder_dialog_starting_folder);
        }
        folder_dialog.blocking_pick_folder()
    })
    .await
    .map_err(|error| error.to_string())?;

    let Some(picked_folder) = picked_folder else {
        return Ok(PapelizDesktopVaultFolderPick::Cancelled);
    };
    let picked_folder_path = picked_folder
        .into_path()
        .map_err(|error| error.to_string())?;
    let resolved_picked_folder_path =
        std::fs::canonicalize(&picked_folder_path).map_err(|error| error.to_string())?;
    if is_folder_inside_papeliz_app_folders(
        &resolved_picked_folder_path,
        &resolve_papeliz_desktop_app_folder_paths(&app_handle),
    ) || is_path_inside_papeliz_desktop_updater_temp_folders(
        &resolved_picked_folder_path,
        &std::env::temp_dir(),
    ) {
        return Ok(PapelizDesktopVaultFolderPick::InsidePapelizAppFolders {
            refused_desktop_folder_path: picked_folder_path.to_string_lossy().into_owned(),
        });
    }

    let canonical_picked_folder_path =
        format_canonical_desktop_path_for_storage(&resolved_picked_folder_path);
    allow_vault_folder_for_file_calls(&app_handle, &canonical_picked_folder_path)?;
    picked_vault_folders
        .0
        .lock()
        .map_err(|error| error.to_string())?
        .push(resolved_picked_folder_path);
    Ok(PapelizDesktopVaultFolderPick::Picked {
        picked_desktop_folder_path: canonical_picked_folder_path.to_string_lossy().into_owned(),
    })
}

// Whether a recent vault's folder opens with one click: remembered (or picked in this session), not
// remembered (it needs choosing again in the folder dialog once), inside the app's own folders (it can
// never be a vault), or missing (no folder is at its path any more: moved, renamed or deleted).
#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum PapelizDesktopVaultFolderState {
    Remembered,
    NotRemembered,
    InsidePapelizAppFolders,
    Missing,
}

// No folder at the path: nothing there, or a file in its place. A folder that can't be looked at (no
// permission, a drive that doesn't answer) isn't called missing; it gets its usual state.
fn is_papeliz_desktop_vault_folder_missing(vault_folder_path: &Path) -> bool {
    match std::fs::metadata(vault_folder_path) {
        Ok(vault_folder_metadata) => !vault_folder_metadata.is_dir(),
        Err(metadata_error) => metadata_error.kind() == std::io::ErrorKind::NotFound,
    }
}

fn read_papeliz_desktop_vault_folder_state(
    vault_folder_path: &Path,
    remembered_vault_folder_paths: &[PathBuf],
    resolved_picked_folder_paths: &[PathBuf],
    resolved_app_folder_paths: &[PathBuf],
) -> PapelizDesktopVaultFolderState {
    let resolved_vault_folder_path = std::fs::canonicalize(vault_folder_path).ok();
    if resolved_vault_folder_path
        .as_deref()
        .is_some_and(|resolved_vault_folder_path| {
            is_folder_inside_papeliz_app_folders(
                resolved_vault_folder_path,
                resolved_app_folder_paths,
            ) || is_path_inside_papeliz_desktop_updater_temp_folders(
                resolved_vault_folder_path,
                &std::env::temp_dir(),
            )
        })
    {
        return PapelizDesktopVaultFolderState::InsidePapelizAppFolders;
    }
    // Gone from the disk, remembered or not: its click can only say so.
    if is_papeliz_desktop_vault_folder_missing(vault_folder_path) {
        return PapelizDesktopVaultFolderState::Missing;
    }
    let is_vault_folder_remembered =
        remembered_vault_folder_paths
            .iter()
            .any(|remembered_vault_folder_path| {
                is_same_papeliz_desktop_path(remembered_vault_folder_path, vault_folder_path)
                    || resolved_vault_folder_path.as_deref().is_some_and(
                        |resolved_vault_folder_path| {
                            std::fs::canonicalize(remembered_vault_folder_path)
                                .ok()
                                .as_deref()
                                .is_some_and(|resolved_remembered_folder_path| {
                                    is_same_papeliz_desktop_path(
                                        resolved_remembered_folder_path,
                                        resolved_vault_folder_path,
                                    )
                                })
                        },
                    )
            });
    let is_vault_folder_picked_in_this_session =
        resolved_vault_folder_path
            .as_deref()
            .is_some_and(|resolved_vault_folder_path| {
                is_vault_folder_inside_an_allowed_folder(
                    resolved_vault_folder_path,
                    resolved_picked_folder_paths,
                )
            });
    if is_vault_folder_remembered || is_vault_folder_picked_in_this_session {
        PapelizDesktopVaultFolderState::Remembered
    } else {
        PapelizDesktopVaultFolderState::NotRemembered
    }
}

// One answer for each path the page asks about, in the same order: for the page's own recent vaults. The
// list of remembered folders itself never leaves Rust.
#[tauri::command]
pub fn read_papeliz_desktop_vault_folder_states<R: Runtime>(
    app_handle: AppHandle<R>,
    picked_vault_folders: State<'_, PapelizDesktopPickedVaultFolders>,
    vault_folder_paths: Vec<String>,
) -> Result<Vec<PapelizDesktopVaultFolderState>, String> {
    let remembered_vault_folder_paths = {
        let _store_lock_guard = papeliz_desktop_vault_folders_store_lock()
            .lock()
            .unwrap_or_else(|poisoned_lock| poisoned_lock.into_inner());
        read_remembered_vault_folder_paths(&app_handle)
    };
    let resolved_picked_folder_paths = picked_vault_folders
        .0
        .lock()
        .map_err(|error| error.to_string())?
        .clone();
    let resolved_app_folder_paths = resolve_papeliz_desktop_app_folder_paths(&app_handle);
    Ok(vault_folder_paths
        .iter()
        .map(|vault_folder_path| {
            read_papeliz_desktop_vault_folder_state(
                Path::new(vault_folder_path),
                &remembered_vault_folder_paths,
                &resolved_picked_folder_paths,
                &resolved_app_folder_paths,
            )
        })
        .collect())
}

// New Vault's default place, inside a Documents folder.
// - `new_vault_default_parent_folder_path`: as the page shows it and the file calls use it.
// - `resolved_new_vault_default_parent_folder_path`: resolved like a picked folder, so a vault made
//   inside is remembered. The Papeliz folder may not exist yet, so its Documents folder is resolved and
//   the name joined.
// None when the Documents folder isn't on disk, or when Papeliz there is a link to somewhere else,
// which the app must not reach in its place.
#[derive(Debug, PartialEq)]
struct PapelizDesktopNewVaultDefaultParentFolder {
    new_vault_default_parent_folder_path: PathBuf,
    resolved_new_vault_default_parent_folder_path: PathBuf,
}

fn find_new_vault_default_parent_folder(
    documents_folder_path: &Path,
) -> Option<PapelizDesktopNewVaultDefaultParentFolder> {
    let resolved_documents_folder_path = std::fs::canonicalize(documents_folder_path)
        .ok()
        .filter(|resolved_documents_folder_path| resolved_documents_folder_path.is_dir())?;
    let joined_new_vault_default_parent_folder_path =
        resolved_documents_folder_path.join(PAPELIZ_DESKTOP_NEW_VAULT_DEFAULT_PARENT_FOLDER_NAME);
    // An existing folder resolves to the disk's own letter case; a link resolves to where it points.
    let resolved_new_vault_default_parent_folder_path =
        match std::fs::canonicalize(&joined_new_vault_default_parent_folder_path) {
            Ok(resolved_existing_folder_path) => resolved_existing_folder_path,
            Err(_) => joined_new_vault_default_parent_folder_path,
        };
    if resolved_new_vault_default_parent_folder_path.parent()
        != Some(resolved_documents_folder_path.as_path())
    {
        return None;
    }
    Some(PapelizDesktopNewVaultDefaultParentFolder {
        new_vault_default_parent_folder_path: documents_folder_path
            .join(PAPELIZ_DESKTOP_NEW_VAULT_DEFAULT_PARENT_FOLDER_NAME),
        resolved_new_vault_default_parent_folder_path,
    })
}

// New Vault's default place: <Documents>\Papeliz, in Windows' own Documents folder (the known folder,
// wherever it was moved, OneDrive included), or None when there's no Documents folder. From here on,
// the page reaches that folder for this session, and a vault made inside it can be remembered. Nothing
// is made here: the page makes Papeliz and the vault folder when Create Vault is pressed.
#[tauri::command]
pub fn read_papeliz_desktop_new_vault_default_parent_folder_path<R: Runtime>(
    app_handle: AppHandle<R>,
    picked_vault_folders: State<'_, PapelizDesktopPickedVaultFolders>,
) -> Result<Option<String>, String> {
    let Some(new_vault_default_parent_folder) =
        app_handle
            .path()
            .document_dir()
            .ok()
            .and_then(|documents_folder_path| {
                find_new_vault_default_parent_folder(&documents_folder_path)
            })
    else {
        return Ok(None);
    };

    allow_vault_folder_for_file_calls(
        &app_handle,
        &new_vault_default_parent_folder.new_vault_default_parent_folder_path,
    )?;
    let mut resolved_picked_folder_paths = picked_vault_folders
        .0
        .lock()
        .map_err(|error| error.to_string())?;
    if !resolved_picked_folder_paths
        .contains(&new_vault_default_parent_folder.resolved_new_vault_default_parent_folder_path)
    {
        resolved_picked_folder_paths
            .push(new_vault_default_parent_folder.resolved_new_vault_default_parent_folder_path);
    }
    Ok(Some(
        new_vault_default_parent_folder
            .new_vault_default_parent_folder_path
            .to_string_lossy()
            .into_owned(),
    ))
}

// Whether a canonicalized vault folder is allowed to be remembered: never inside the app's own folders
// or the updater's temporary installer folders (even when a parent such as a home folder was picked), and
// only at or inside a folder picked in this session or already remembered.
fn is_desktop_vault_folder_path_eligible_to_remember(
    resolved_vault_folder_path: &Path,
    resolved_allowed_folder_paths: &[PathBuf],
    resolved_app_folder_paths: &[PathBuf],
    system_temp_folder_path: &Path,
) -> bool {
    if is_folder_inside_papeliz_app_folders(resolved_vault_folder_path, resolved_app_folder_paths)
        || is_path_inside_papeliz_desktop_updater_temp_folders(
            resolved_vault_folder_path,
            system_temp_folder_path,
        )
    {
        return false;
    }
    is_vault_folder_inside_an_allowed_folder(
        resolved_vault_folder_path,
        resolved_allowed_folder_paths,
    )
}

fn append_canonical_vault_folder_to_remembered_list(
    remembered_vault_folder_paths: &[PathBuf],
    canonical_vault_folder_path: &Path,
) -> (Vec<PathBuf>, bool) {
    let mut updated_vault_folder_paths =
        Vec::with_capacity(remembered_vault_folder_paths.len() + 1);
    let mut already_remembered_canonical = false;
    let mut list_changed = false;
    for remembered_vault_folder_path in remembered_vault_folder_paths {
        if is_same_papeliz_desktop_path(remembered_vault_folder_path, canonical_vault_folder_path) {
            if !already_remembered_canonical {
                if remembered_vault_folder_path != canonical_vault_folder_path {
                    list_changed = true;
                }
                updated_vault_folder_paths.push(canonical_vault_folder_path.to_path_buf());
                already_remembered_canonical = true;
            } else {
                list_changed = true;
            }
        } else {
            updated_vault_folder_paths.push(remembered_vault_folder_path.clone());
        }
    }
    if !already_remembered_canonical {
        updated_vault_folder_paths.push(canonical_vault_folder_path.to_path_buf());
        list_changed = true;
    }
    (updated_vault_folder_paths, list_changed)
}

fn remove_vault_folder_from_remembered_list(
    remembered_vault_folder_paths: &[PathBuf],
    forgotten_vault_folder_path: &Path,
) -> Vec<PathBuf> {
    let resolved_forgotten_vault_folder_path =
        std::fs::canonicalize(forgotten_vault_folder_path).ok();
    remembered_vault_folder_paths
        .iter()
        .filter(|remembered_vault_folder_path| {
            let matches_directly = is_same_papeliz_desktop_path(
                remembered_vault_folder_path,
                forgotten_vault_folder_path,
            );
            let matches_canonical = resolved_forgotten_vault_folder_path.as_deref().is_some_and(
                |resolved_forgotten_path| {
                    std::fs::canonicalize(remembered_vault_folder_path)
                        .ok()
                        .as_deref()
                        .is_some_and(|resolved_remembered_path| {
                            is_same_papeliz_desktop_path(
                                resolved_remembered_path,
                                resolved_forgotten_path,
                            )
                        })
                },
            );
            !(matches_directly || matches_canonical)
        })
        .cloned()
        .collect()
}

// Remembers a vault folder for every later start. Refused, as a forbidden path, if the folder is inside
// the app's own folders or the updater's temporary installer folders, or unless it is one picked in this
// session or inside one, or already remembered (so asking again is harmless).
#[tauri::command]
pub fn remember_papeliz_desktop_vault_folder<R: Runtime>(
    app_handle: AppHandle<R>,
    picked_vault_folders: State<'_, PapelizDesktopPickedVaultFolders>,
    vault_folder_path: String,
) -> Result<(), String> {
    let remembered_vault_folder_path = PathBuf::from(&vault_folder_path);
    let Some(resolved_vault_folder_path) = std::fs::canonicalize(&remembered_vault_folder_path)
        .ok()
        .filter(|resolved_vault_folder_path| resolved_vault_folder_path.is_dir())
    else {
        return Err(format!("forbidden path: {vault_folder_path}"));
    };
    let resolved_app_folder_paths = resolve_papeliz_desktop_app_folder_paths(&app_handle);
    let system_temp_folder_path = std::env::temp_dir();
    if is_folder_inside_papeliz_app_folders(&resolved_vault_folder_path, &resolved_app_folder_paths)
        || is_path_inside_papeliz_desktop_updater_temp_folders(
            &resolved_vault_folder_path,
            &system_temp_folder_path,
        )
    {
        return Err(format!("forbidden path: {vault_folder_path}"));
    }
    let mut resolved_allowed_folder_paths = picked_vault_folders
        .0
        .lock()
        .map_err(|error| error.to_string())?
        .clone();
    let _store_lock_guard = papeliz_desktop_vault_folders_store_lock()
        .lock()
        .unwrap_or_else(|poisoned_lock| poisoned_lock.into_inner());
    let remembered_vault_folder_paths = read_remembered_vault_folder_paths(&app_handle);
    resolved_allowed_folder_paths.extend(
        remembered_vault_folder_paths
            .iter()
            .filter_map(|remembered_folder_path| {
                std::fs::canonicalize(remembered_folder_path).ok()
            }),
    );
    if !is_desktop_vault_folder_path_eligible_to_remember(
        &resolved_vault_folder_path,
        &resolved_allowed_folder_paths,
        &resolved_app_folder_paths,
        &system_temp_folder_path,
    ) {
        return Err(format!("forbidden path: {vault_folder_path}"));
    }

    let canonical_vault_folder_path =
        format_canonical_desktop_path_for_storage(&resolved_vault_folder_path);
    allow_vault_folder_for_file_calls(&app_handle, &canonical_vault_folder_path)?;
    let (updated_vault_folder_paths, list_changed) =
        append_canonical_vault_folder_to_remembered_list(
            &remembered_vault_folder_paths,
            &canonical_vault_folder_path,
        );
    if list_changed {
        write_remembered_vault_folder_paths(&app_handle, &updated_vault_folder_paths)?;
    }
    Ok(())
}

// Removing a recent vault: the folder is no longer allowed at the next start. It stays allowed until
// then, since nothing in this session is still using a removed vault.
#[tauri::command]
pub fn forget_papeliz_desktop_vault_folder<R: Runtime>(
    app_handle: AppHandle<R>,
    vault_folder_path: String,
) -> Result<(), String> {
    let forgotten_vault_folder_path = PathBuf::from(vault_folder_path);
    let _store_lock_guard = papeliz_desktop_vault_folders_store_lock()
        .lock()
        .unwrap_or_else(|poisoned_lock| poisoned_lock.into_inner());
    let remembered_vault_folder_paths = read_remembered_vault_folder_paths(&app_handle);
    let kept_vault_folder_paths = remove_vault_folder_from_remembered_list(
        &remembered_vault_folder_paths,
        &forgotten_vault_folder_path,
    );
    write_remembered_vault_folder_paths(&app_handle, &kept_vault_folder_paths)
}

// One child entry of a desktop folder with its byte size and modification time in milliseconds,
// matching `PapelizDesktopFileSystemEntry` in the web app's desktop contract.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PapelizDesktopFolderEntryWithStat {
    pub desktop_entry_name: String,
    pub is_desktop_entry_folder: bool,
    pub desktop_file_byte_count: Option<u64>,
    pub desktop_entry_modified_at: Option<u64>,
}

pub(crate) fn system_time_to_unix_milliseconds(
    file_system_time: std::time::SystemTime,
) -> Option<u64> {
    let duration_since_unix_epoch = file_system_time
        .duration_since(std::time::UNIX_EPOCH)
        .ok()?;
    u64::try_from(duration_since_unix_epoch.as_millis()).ok()
}

fn read_papeliz_desktop_symlink_entry_with_stat<F>(
    desktop_entry_name: String,
    symlink_entry_path: &Path,
    entry_file_type: Option<&std::fs::FileType>,
    is_symlink_target_in_scope: &F,
) -> PapelizDesktopFolderEntryWithStat
where
    F: Fn(&Path) -> bool,
{
    if is_symlink_target_in_scope(symlink_entry_path) {
        if let Ok(target_metadata) = std::fs::metadata(symlink_entry_path) {
            let is_desktop_entry_folder = target_metadata.is_dir();
            return PapelizDesktopFolderEntryWithStat {
                desktop_entry_name,
                is_desktop_entry_folder,
                desktop_file_byte_count: if is_desktop_entry_folder {
                    None
                } else {
                    Some(target_metadata.len())
                },
                desktop_entry_modified_at: if is_desktop_entry_folder {
                    None
                } else {
                    target_metadata
                        .modified()
                        .ok()
                        .and_then(system_time_to_unix_milliseconds)
                },
            };
        }
    }
    // Out-of-scope or broken symlink: avoid following it or exposing target metadata.
    let is_desktop_entry_folder = entry_file_type.is_some_and(|file_type| file_type.is_dir());
    PapelizDesktopFolderEntryWithStat {
        desktop_entry_name,
        is_desktop_entry_folder,
        desktop_file_byte_count: None,
        desktop_entry_modified_at: None,
    }
}

fn read_papeliz_desktop_folder_entries_with_stats<F>(
    canonical_desktop_folder_path: &Path,
    is_symlink_target_in_scope: F,
) -> Result<Vec<PapelizDesktopFolderEntryWithStat>, String>
where
    F: Fn(&Path) -> bool,
{
    let folder_entries = std::fs::read_dir(canonical_desktop_folder_path)
        .map_err(|read_dir_error| read_dir_error.to_string())?;
    let mut desktop_entries_with_stats = Vec::new();
    for folder_entry_result in folder_entries {
        let folder_entry = folder_entry_result.map_err(|entry_error| entry_error.to_string())?;
        let desktop_entry_name = folder_entry.file_name().to_string_lossy().into_owned();
        let entry_file_type = folder_entry.file_type().ok();
        let is_entry_symlink = entry_file_type
            .as_ref()
            .is_some_and(|file_type| file_type.is_symlink());
        if is_entry_symlink {
            let symlink_entry_path = folder_entry.path();
            desktop_entries_with_stats.push(read_papeliz_desktop_symlink_entry_with_stat(
                desktop_entry_name,
                &symlink_entry_path,
                entry_file_type.as_ref(),
                &is_symlink_target_in_scope,
            ));
            continue;
        }
        // DirEntry::metadata returns size and modification time directly from the OS directory
        // enumeration on Windows without opening each file.
        match folder_entry.metadata() {
            Ok(entry_metadata) => {
                let is_desktop_entry_folder = entry_metadata.is_dir();
                desktop_entries_with_stats.push(PapelizDesktopFolderEntryWithStat {
                    desktop_entry_name,
                    is_desktop_entry_folder,
                    desktop_file_byte_count: if is_desktop_entry_folder {
                        None
                    } else {
                        Some(entry_metadata.len())
                    },
                    desktop_entry_modified_at: if is_desktop_entry_folder {
                        None
                    } else {
                        entry_metadata
                            .modified()
                            .ok()
                            .and_then(system_time_to_unix_milliseconds)
                    },
                });
            }
            Err(_) => {
                let is_desktop_entry_folder = entry_file_type
                    .as_ref()
                    .is_some_and(|file_type| file_type.is_dir());
                desktop_entries_with_stats.push(PapelizDesktopFolderEntryWithStat {
                    desktop_entry_name,
                    is_desktop_entry_folder,
                    desktop_file_byte_count: None,
                    desktop_entry_modified_at: None,
                });
            }
        }
    }
    Ok(desktop_entries_with_stats)
}

fn resolve_and_list_papeliz_desktop_folder_entries_with_stats<F>(
    requested_folder_path: &Path,
    check_path_in_scope: F,
) -> Result<Vec<PapelizDesktopFolderEntryWithStat>, String>
where
    F: Fn(&Path) -> Result<(), String>,
{
    check_path_in_scope(requested_folder_path)?;
    let canonical_folder_path = std::fs::canonicalize(requested_folder_path)
        .map_err(|canonicalize_error| canonicalize_error.to_string())?;
    check_path_in_scope(&canonical_folder_path)?;
    read_papeliz_desktop_folder_entries_with_stats(&canonical_folder_path, |symlink_entry_path| {
        check_path_in_scope(symlink_entry_path).is_ok()
    })
}

// Lists one allowed desktop folder with file byte lengths and modification times in a single IPC
// call, enforcing the same runtime and updater-temp scope checks as power-safe file commands.
#[tauri::command]
pub async fn list_papeliz_desktop_folder_entries_with_stats<R: Runtime>(
    app_handle: AppHandle<R>,
    desktop_folder_path: String,
) -> Result<Vec<PapelizDesktopFolderEntryWithStat>, String> {
    let requested_folder_path = PathBuf::from(&desktop_folder_path);
    tauri::async_runtime::spawn_blocking(move || {
        resolve_and_list_papeliz_desktop_folder_entries_with_stats(
            &requested_folder_path,
            |candidate_path| {
                crate::papeliz_desktop_power_safe_saves::check_papeliz_desktop_file_path_in_scope(
                    &app_handle,
                    candidate_path,
                )
                .map(|_| ())
            },
        )
    })
    .await
    .map_err(|join_error| join_error.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_vault_folder_is_allowed_inside_or_at_a_picked_folder_only() {
        let picked_folder_paths = vec![PathBuf::from(r"C:\Users\someone\Documents")];
        assert!(is_vault_folder_inside_an_allowed_folder(
            Path::new(r"C:\Users\someone\Documents"),
            &picked_folder_paths
        ));
        assert!(is_vault_folder_inside_an_allowed_folder(
            Path::new(r"C:\Users\someone\Documents\Garden vault"),
            &picked_folder_paths
        ));
        assert!(!is_vault_folder_inside_an_allowed_folder(
            Path::new(r"C:\Users\someone"),
            &picked_folder_paths
        ));
        assert!(!is_vault_folder_inside_an_allowed_folder(
            Path::new(r"C:\Users\someone\Documents 2"),
            &picked_folder_paths
        ));
        assert!(!is_vault_folder_inside_an_allowed_folder(
            Path::new(r"C:\Windows"),
            &[]
        ));
    }

    // Folders on disk for these tests, under the build's own target folder. They're made once and
    // reused, and never deleted here.
    fn vault_folder_test_documents_folder(vault_folder_test_case_name: &str) -> PathBuf {
        let documents_folder_path = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("target")
            .join("papeliz-desktop-vault-folder-tests")
            .join(vault_folder_test_case_name)
            .join("Documents");
        std::fs::create_dir_all(&documents_folder_path)
            .expect("the test's Documents folder could be made");
        documents_folder_path
    }

    #[test]
    fn the_new_vault_default_parent_is_papeliz_inside_documents_before_it_exists() {
        let documents_folder_path = vault_folder_test_documents_folder("papeliz-not-made-yet");
        let new_vault_default_parent_folder =
            find_new_vault_default_parent_folder(&documents_folder_path)
                .expect("a Documents folder gives a default parent");
        assert_eq!(
            new_vault_default_parent_folder.new_vault_default_parent_folder_path,
            documents_folder_path.join("Papeliz")
        );
        assert_eq!(
            new_vault_default_parent_folder.resolved_new_vault_default_parent_folder_path,
            std::fs::canonicalize(&documents_folder_path)
                .unwrap()
                .join("Papeliz")
        );
        assert!(
            !new_vault_default_parent_folder
                .new_vault_default_parent_folder_path
                .exists(),
            "nothing is made"
        );
    }

    #[test]
    fn an_existing_papeliz_folder_resolves_to_itself() {
        let documents_folder_path = vault_folder_test_documents_folder("papeliz-already-made");
        std::fs::create_dir_all(documents_folder_path.join("Papeliz")).unwrap();
        let new_vault_default_parent_folder =
            find_new_vault_default_parent_folder(&documents_folder_path).unwrap();
        assert_eq!(
            new_vault_default_parent_folder.resolved_new_vault_default_parent_folder_path,
            std::fs::canonicalize(documents_folder_path.join("Papeliz")).unwrap()
        );
    }

    #[test]
    fn no_documents_folder_gives_no_default_parent() {
        let missing_documents_folder_path = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("target")
            .join("papeliz-desktop-vault-folder-tests")
            .join("no-documents-folder-here")
            .join("Documents");
        assert_eq!(
            find_new_vault_default_parent_folder(&missing_documents_folder_path),
            None
        );
    }

    #[test]
    fn only_the_papeliz_folder_is_reachable_never_the_rest_of_documents() {
        let documents_folder_path = vault_folder_test_documents_folder("papeliz-scope");
        let new_vault_default_parent_folder =
            find_new_vault_default_parent_folder(&documents_folder_path).unwrap();
        // The one folder the file calls are allowed: Papeliz, directly inside Documents.
        assert_eq!(
            new_vault_default_parent_folder
                .new_vault_default_parent_folder_path
                .parent(),
            Some(documents_folder_path.as_path())
        );
        assert_ne!(
            new_vault_default_parent_folder.new_vault_default_parent_folder_path,
            documents_folder_path
        );

        let resolved_documents_folder_path = std::fs::canonicalize(&documents_folder_path).unwrap();
        let resolved_allowed_folder_paths =
            [new_vault_default_parent_folder.resolved_new_vault_default_parent_folder_path];
        let is_remembered_inside = |resolved_vault_folder_path: PathBuf| {
            is_vault_folder_inside_an_allowed_folder(
                &resolved_vault_folder_path,
                &resolved_allowed_folder_paths,
            )
        };
        assert!(is_remembered_inside(
            resolved_documents_folder_path
                .join("Papeliz")
                .join("Garden vault")
        ));
        assert!(!is_remembered_inside(
            resolved_documents_folder_path.clone()
        ));
        assert!(!is_remembered_inside(
            resolved_documents_folder_path.join("Taxes")
        ));
        assert!(!is_remembered_inside(
            resolved_documents_folder_path.join("Papeliz 2")
        ));
    }

    // A folder for one run of one test under the build's own target folder, made anew each run and never
    // deleted here.
    fn vault_folder_test_run_folder(vault_folder_test_case_name: &str) -> PathBuf {
        let test_run_nanoseconds = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|time_since_1970| time_since_1970.as_nanos())
            .unwrap_or(0);
        let test_run_folder_path = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("target")
            .join("papeliz-desktop-vault-folder-tests")
            .join(format!(
                "{vault_folder_test_case_name}-{}-{test_run_nanoseconds}",
                std::process::id()
            ));
        std::fs::create_dir_all(&test_run_folder_path).expect("the test's folder could be made");
        test_run_folder_path
    }

    #[cfg(windows)]
    #[test]
    fn on_windows_the_list_is_kept_in_the_registry_and_a_planted_file_is_never_read() {
        use crate::papeliz_desktop_registry_text_store::PapelizDesktopTestRegistryKey;

        let test_run_folder_path = vault_folder_test_run_folder("registry-list");
        let stand_in_app_data_folder_path = test_run_folder_path.join("com.papeliz.desktop");
        let planted_vault_folder_path = test_run_folder_path.join("planted reach");
        std::fs::create_dir_all(&stand_in_app_data_folder_path).unwrap();
        std::fs::create_dir_all(&planted_vault_folder_path).unwrap();
        // A list left in the app's data folder, as a script in a note could have planted it.
        let planted_list_file_path =
            stand_in_app_data_folder_path.join(PAPELIZ_DESKTOP_VAULT_FOLDERS_FILE_NAME);
        let planted_list_json =
            serde_json::to_string(&vec![planted_vault_folder_path.clone()]).unwrap();
        std::fs::write(&planted_list_file_path, &planted_list_json).unwrap();

        // On Windows the list's place is the registry key, whatever the app's data folder holds.
        assert_eq!(
            remembered_vault_folders_place_on_this_system(Some(
                stand_in_app_data_folder_path.clone()
            )),
            Some(PapelizDesktopRememberedVaultFoldersPlace::RegistryKey(
                r"Software\Papeliz\Desktop\Vault Folders".to_string()
            ))
        );

        // The same store over this test's own key, removed when the test ends.
        let test_registry_key = PapelizDesktopTestRegistryKey::new("Vault Folders");
        let registry_place = PapelizDesktopRememberedVaultFoldersPlace::RegistryKey(
            test_registry_key.test_registry_key_path.clone(),
        );
        assert_eq!(
            read_remembered_vault_folder_paths_at(&registry_place),
            Vec::<PathBuf>::new()
        );
        let remembered_vault_folder_paths = vec![
            test_run_folder_path.join("Garden vault"),
            PathBuf::from(r"D:\Notes, with a comma\Work [2026]"),
        ];
        write_remembered_vault_folder_paths_at(&registry_place, &remembered_vault_folder_paths)
            .unwrap();
        // A later start, with a place of its own over the same key, reads the same list.
        let restarted_registry_place = PapelizDesktopRememberedVaultFoldersPlace::RegistryKey(
            test_registry_key.test_registry_key_path.clone(),
        );
        assert_eq!(
            read_remembered_vault_folder_paths_at(&restarted_registry_place),
            remembered_vault_folder_paths
        );
        // Forgetting one keeps the rest.
        write_remembered_vault_folder_paths_at(
            &registry_place,
            &remembered_vault_folder_paths[1..],
        )
        .unwrap();
        assert_eq!(
            read_remembered_vault_folder_paths_at(&registry_place),
            remembered_vault_folder_paths[1..].to_vec()
        );
        // The planted file was neither read nor changed.
        assert_eq!(
            std::fs::read_to_string(&planted_list_file_path).unwrap(),
            planted_list_json
        );

        let removed_test_registry_key_path = test_registry_key.test_registry_key_path.clone();
        drop(test_registry_key);
        assert_eq!(
            read_remembered_vault_folder_paths_at(
                &PapelizDesktopRememberedVaultFoldersPlace::RegistryKey(
                    removed_test_registry_key_path
                )
            ),
            Vec::<PathBuf>::new()
        );
    }

    // The list's file, as macOS and Linux keep it until they have a native-only store.
    #[test]
    fn the_list_file_for_macos_and_linux_is_kept_and_read_back() {
        let test_run_folder_path = vault_folder_test_run_folder("app-data-file-list");
        let list_file_path = test_run_folder_path
            .join("app data")
            .join(PAPELIZ_DESKTOP_VAULT_FOLDERS_FILE_NAME);
        let file_place =
            PapelizDesktopRememberedVaultFoldersPlace::AppDataFile(list_file_path.clone());
        assert_eq!(
            read_remembered_vault_folder_paths_at(&file_place),
            Vec::<PathBuf>::new()
        );
        let remembered_vault_folder_paths = vec![
            PathBuf::from("/home/someone/Notes"),
            PathBuf::from("/media/drive/Work"),
        ];
        write_remembered_vault_folder_paths_at(&file_place, &remembered_vault_folder_paths)
            .unwrap();
        assert_eq!(
            read_remembered_vault_folder_paths_at(&file_place),
            remembered_vault_folder_paths
        );
        // A list saved by hand with a byte-order mark still reads.
        std::fs::write(
            &list_file_path,
            format!(
                "\u{feff}{}",
                serde_json::to_string(&remembered_vault_folder_paths).unwrap()
            ),
        )
        .unwrap();
        assert_eq!(
            read_remembered_vault_folder_paths_at(&file_place),
            remembered_vault_folder_paths
        );
    }

    // A Papeliz that is a link (here a directory junction, which needs no admin) to another folder is
    // not followed: there's no default parent, and the person picks a place with Browse.
    #[cfg(windows)]
    #[test]
    fn a_papeliz_link_to_another_folder_is_not_followed() {
        let documents_folder_path = vault_folder_test_documents_folder("papeliz-is-a-link");
        let elsewhere_folder_path = documents_folder_path.parent().unwrap().join("Elsewhere");
        std::fs::create_dir_all(&elsewhere_folder_path).unwrap();
        let papeliz_link_path = documents_folder_path.join("Papeliz");
        if std::fs::symlink_metadata(&papeliz_link_path).is_err() {
            let junction_made = std::process::Command::new("cmd")
                .arg("/C")
                .arg("mklink")
                .arg("/J")
                .arg(&papeliz_link_path)
                .arg(&elsewhere_folder_path)
                .output()
                .expect("cmd could run mklink");
            assert!(
                junction_made.status.success(),
                "the test's junction could be made"
            );
        }
        assert_eq!(
            find_new_vault_default_parent_folder(&documents_folder_path),
            None
        );
    }

    fn vault_folder_state_test_run_folder(vault_folder_state_test_case_name: &str) -> PathBuf {
        let test_run_folder = std::env::temp_dir()
            .join("papeliz-desktop-vault-folder-state-tests")
            .join(format!(
                "{vault_folder_state_test_case_name}-{}",
                std::process::id()
            ));
        std::fs::create_dir_all(&test_run_folder).expect("make the test folder");
        std::fs::canonicalize(&test_run_folder).expect("resolve the test folder")
    }

    #[test]
    fn a_folder_inside_the_app_folders_is_refused_but_a_neighbour_with_a_longer_name_is_not() {
        let test_run_folder = vault_folder_state_test_run_folder("inside-app-folders");
        let app_folder_path = test_run_folder.join("com.papeliz.desktop");
        let inner_folder_path = app_folder_path.join("Notes");
        let neighbour_folder_path = test_run_folder.join("com.papeliz.desktop 2");
        for made_folder_path in [&inner_folder_path, &neighbour_folder_path] {
            std::fs::create_dir_all(made_folder_path).expect("make the folder");
        }
        let resolved_app_folder_paths =
            vec![std::fs::canonicalize(&app_folder_path).expect("resolve")];
        assert!(is_folder_inside_papeliz_app_folders(
            &std::fs::canonicalize(&app_folder_path).unwrap(),
            &resolved_app_folder_paths
        ));
        assert!(is_folder_inside_papeliz_app_folders(
            &std::fs::canonicalize(&inner_folder_path).unwrap(),
            &resolved_app_folder_paths
        ));
        assert!(!is_folder_inside_papeliz_app_folders(
            &std::fs::canonicalize(&neighbour_folder_path).unwrap(),
            &resolved_app_folder_paths
        ));
        assert!(!is_folder_inside_papeliz_app_folders(
            &test_run_folder,
            &resolved_app_folder_paths
        ));
    }

    #[test]
    fn the_folder_dialog_opens_at_the_folder_or_the_nearest_one_still_there() {
        let test_run_folder = vault_folder_state_test_run_folder("dialog-starting-folder");
        let vault_folder_path = test_run_folder.join("Field Notes");
        std::fs::create_dir_all(&vault_folder_path).expect("make the vault folder");
        assert_eq!(
            find_folder_dialog_starting_folder(&vault_folder_path),
            Some(vault_folder_path.clone())
        );
        // Moved or deleted: the folder above it.
        let gone_folder_path = test_run_folder.join("Gone").join("Deeper");
        assert_eq!(
            find_folder_dialog_starting_folder(&gone_folder_path),
            Some(test_run_folder.clone())
        );
        assert_eq!(find_folder_dialog_starting_folder(Path::new("")), None);
    }

    #[test]
    fn a_recent_vault_folder_says_whether_it_is_remembered_picked_or_inside_the_app_folders() {
        let test_run_folder = vault_folder_state_test_run_folder("vault-folder-states");
        let remembered_folder_path = test_run_folder.join("Launch Plan");
        let forgotten_folder_path = test_run_folder.join("Field Notes");
        let picked_parent_folder_path = test_run_folder.join("Picked");
        let picked_inner_folder_path = picked_parent_folder_path.join("Reading Club");
        let app_folder_path = test_run_folder.join("App Data");
        let app_inner_folder_path = app_folder_path.join("Kept Notes");
        for made_folder_path in [
            &remembered_folder_path,
            &forgotten_folder_path,
            &picked_inner_folder_path,
            &app_inner_folder_path,
        ] {
            std::fs::create_dir_all(made_folder_path).expect("make the folder");
        }
        let remembered_vault_folder_paths = vec![
            remembered_folder_path.clone(),
            app_inner_folder_path.clone(),
        ];
        let resolved_picked_folder_paths =
            vec![std::fs::canonicalize(&picked_parent_folder_path).unwrap()];
        let resolved_app_folder_paths = vec![std::fs::canonicalize(&app_folder_path).unwrap()];
        let read_state = |vault_folder_path: &Path| {
            read_papeliz_desktop_vault_folder_state(
                vault_folder_path,
                &remembered_vault_folder_paths,
                &resolved_picked_folder_paths,
                &resolved_app_folder_paths,
            )
        };
        assert_eq!(
            read_state(&remembered_folder_path),
            PapelizDesktopVaultFolderState::Remembered
        );
        assert_eq!(
            read_state(&forgotten_folder_path),
            PapelizDesktopVaultFolderState::NotRemembered
        );
        assert_eq!(
            read_state(&picked_inner_folder_path),
            PapelizDesktopVaultFolderState::Remembered
        );
        // Inside the app's folders wins, even when remembered.
        assert_eq!(
            read_state(&app_inner_folder_path),
            PapelizDesktopVaultFolderState::InsidePapelizAppFolders
        );
        // A folder no longer on disk is missing, whether it was remembered or not, and so is a path a file
        // now takes.
        assert_eq!(
            read_state(&test_run_folder.join("Moved Away")),
            PapelizDesktopVaultFolderState::Missing
        );
        let remembered_then_deleted_folder_path = test_run_folder.join("Old Drafts");
        let file_in_place_path = test_run_folder.join("Recipes");
        std::fs::write(&file_in_place_path, "not a folder").expect("write the file");
        let remembered_vault_folder_paths_with_gone_ones = vec![
            remembered_then_deleted_folder_path.clone(),
            file_in_place_path.clone(),
        ];
        let read_state_with_gone_ones = |vault_folder_path: &Path| {
            read_papeliz_desktop_vault_folder_state(
                vault_folder_path,
                &remembered_vault_folder_paths_with_gone_ones,
                &resolved_picked_folder_paths,
                &resolved_app_folder_paths,
            )
        };
        assert_eq!(
            read_state_with_gone_ones(&remembered_then_deleted_folder_path),
            PapelizDesktopVaultFolderState::Missing
        );
        assert_eq!(
            read_state_with_gone_ones(&file_in_place_path),
            PapelizDesktopVaultFolderState::Missing
        );
    }

    #[test]
    fn the_folder_dialog_answers_reach_the_page_in_its_own_words() {
        let picked_answer = serde_json::to_value(PapelizDesktopVaultFolderPick::Picked {
            picked_desktop_folder_path: r"D:\Work\Field Notes".to_string(),
        })
        .unwrap();
        assert_eq!(
            picked_answer,
            serde_json::json!({ "desktopFolderPickAnswer": "picked", "pickedDesktopFolderPath": r"D:\Work\Field Notes" })
        );
        let refused_answer =
            serde_json::to_value(PapelizDesktopVaultFolderPick::InsidePapelizAppFolders {
                refused_desktop_folder_path: r"C:\App".to_string(),
            })
            .unwrap();
        assert_eq!(
            refused_answer,
            serde_json::json!({ "desktopFolderPickAnswer": "inside-papeliz-app-folders", "refusedDesktopFolderPath": r"C:\App" })
        );
        assert_eq!(
            serde_json::to_value(PapelizDesktopVaultFolderPick::Cancelled).unwrap(),
            serde_json::json!({ "desktopFolderPickAnswer": "cancelled" })
        );
        assert_eq!(
            serde_json::to_value(PapelizDesktopVaultFolderState::NotRemembered).unwrap(),
            serde_json::json!("not-remembered")
        );
        assert_eq!(
            serde_json::to_value(PapelizDesktopVaultFolderState::InsidePapelizAppFolders).unwrap(),
            serde_json::json!("inside-papeliz-app-folders")
        );
        assert_eq!(
            serde_json::to_value(PapelizDesktopVaultFolderState::Missing).unwrap(),
            serde_json::json!("missing")
        );
    }

    #[test]
    fn updater_temp_installer_folders_are_detected_case_insensitively_while_other_temp_folders_pass(
    ) {
        let test_run_folder = vault_folder_state_test_run_folder("updater-temp-detection");
        let fake_temp_folder = test_run_folder.join("Temp");
        std::fs::create_dir_all(&fake_temp_folder).unwrap();

        for forbidden_subpath in [
            fake_temp_folder.join("Papeliz-1.2.0-updater-a1b2c3"),
            fake_temp_folder
                .join("Papeliz-1.2.0-updater-a1b2c3")
                .join("Papeliz-1.2.0-installer.exe"),
            fake_temp_folder
                .join("Papeliz-1.2.0-updater-a1b2c3".to_uppercase())
                .join("nested")
                .join("setup.exe"),
            fake_temp_folder
                .join("papeliz-desktop-1.2.0-updater-xyz")
                .join("setup.exe"),
            fake_temp_folder
                .join("tauri_current_app123")
                .join("current_app.AppImage"),
            fake_temp_folder.join("tauri_updated_app123").join("bin"),
            fake_temp_folder
                .join("tauri_deb_update456")
                .join("package.deb"),
        ] {
            assert!(
                is_path_inside_papeliz_desktop_updater_temp_folders(
                    &forbidden_subpath,
                    &fake_temp_folder
                ),
                "expected updater temp path to be detected: {}",
                forbidden_subpath.display()
            );
        }

        for allowed_subpath in [
            fake_temp_folder.clone(),
            fake_temp_folder.join("other-app").join("notes.md"),
            fake_temp_folder.join("Papeliz-notes").join("Garden.md"),
            test_run_folder
                .join("Notes")
                .join("Papeliz-1.2.0-updater-fake")
                .join("note.md"),
        ] {
            assert!(
                !is_path_inside_papeliz_desktop_updater_temp_folders(
                    &allowed_subpath,
                    &fake_temp_folder
                ),
                "expected non-updater path not to be flagged: {}",
                allowed_subpath.display()
            );
        }
    }

    #[test]
    fn remembering_refuses_app_folders_and_updater_temp_subpaths_even_when_parent_home_folder_was_picked(
    ) {
        let test_run_folder = vault_folder_state_test_run_folder("remember-folder-eligibility");
        let home_folder_path = test_run_folder.join("Home");
        let regular_vault_folder_path = home_folder_path.join("Notes");
        let outside_vault_folder_path = test_run_folder.join("Outside").join("Notes");
        let app_data_folder_path = home_folder_path
            .join("AppData")
            .join("Roaming")
            .join("com.papeliz.desktop");
        let app_data_nested_folder_path = app_data_folder_path.join("Notes");
        let temp_folder_path = home_folder_path.join("AppData").join("Local").join("Temp");
        let updater_temp_folder_path = temp_folder_path.join("Papeliz-1.2.0-updater-abc");
        let updater_temp_nested_folder_path = updater_temp_folder_path.join("nested");
        let desktop_pkg_updater_temp_folder_path =
            temp_folder_path.join("papeliz-desktop-1.2.0-updater-xyz");
        let unix_updater_temp_folder_path = temp_folder_path.join("tauri_updated_app123");
        let other_temp_folder_path = temp_folder_path.join("OtherNotes");

        for created_folder_path in [
            &regular_vault_folder_path,
            &outside_vault_folder_path,
            &app_data_nested_folder_path,
            &updater_temp_nested_folder_path,
            &desktop_pkg_updater_temp_folder_path,
            &unix_updater_temp_folder_path,
            &other_temp_folder_path,
        ] {
            std::fs::create_dir_all(created_folder_path).unwrap();
        }

        let resolved_allowed_folder_paths = vec![std::fs::canonicalize(&home_folder_path).unwrap()];
        let resolved_app_folder_paths = vec![std::fs::canonicalize(&app_data_folder_path).unwrap()];
        let is_eligible = |candidate_folder_path: &Path| {
            let resolved_candidate_folder_path =
                std::fs::canonicalize(candidate_folder_path).unwrap();
            is_desktop_vault_folder_path_eligible_to_remember(
                &resolved_candidate_folder_path,
                &resolved_allowed_folder_paths,
                &resolved_app_folder_paths,
                &temp_folder_path,
            )
        };

        assert!(is_eligible(&regular_vault_folder_path));
        assert!(is_eligible(&other_temp_folder_path));
        assert!(!is_eligible(&outside_vault_folder_path));

        for refused_folder_path in [
            &app_data_folder_path,
            &app_data_nested_folder_path,
            &updater_temp_folder_path,
            &updater_temp_nested_folder_path,
            &desktop_pkg_updater_temp_folder_path,
            &unix_updater_temp_folder_path,
        ] {
            assert!(
                !is_eligible(refused_folder_path),
                "expected forbidden subpath to be refused before remembering: {}",
                refused_folder_path.display()
            );
        }
    }

    #[test]
    fn listing_folder_entries_with_stats_returns_file_sizes_and_modified_times_and_none_for_folders(
    ) {
        let test_run_folder = vault_folder_state_test_run_folder("list-entries-with-stats");
        let subfolder_path = test_run_folder.join("Notes");
        std::fs::create_dir_all(&subfolder_path).unwrap();
        let note_file_path = test_run_folder.join("Inbox.md");
        let empty_file_path = test_run_folder.join("Empty.md");
        std::fs::write(&note_file_path, b"# Inbox\nHello").unwrap();
        std::fs::write(&empty_file_path, b"").unwrap();

        let expected_note_modified_at = system_time_to_unix_milliseconds(
            std::fs::metadata(&note_file_path)
                .unwrap()
                .modified()
                .unwrap(),
        );
        let expected_empty_modified_at = system_time_to_unix_milliseconds(
            std::fs::metadata(&empty_file_path)
                .unwrap()
                .modified()
                .unwrap(),
        );

        let mut listed_entries =
            read_papeliz_desktop_folder_entries_with_stats(&test_run_folder, |_| true).unwrap();
        listed_entries.sort_by(|left_entry, right_entry| {
            left_entry
                .desktop_entry_name
                .cmp(&right_entry.desktop_entry_name)
        });

        assert_eq!(
            listed_entries,
            vec![
                PapelizDesktopFolderEntryWithStat {
                    desktop_entry_name: "Empty.md".to_string(),
                    is_desktop_entry_folder: false,
                    desktop_file_byte_count: Some(0),
                    desktop_entry_modified_at: expected_empty_modified_at,
                },
                PapelizDesktopFolderEntryWithStat {
                    desktop_entry_name: "Inbox.md".to_string(),
                    is_desktop_entry_folder: false,
                    desktop_file_byte_count: Some(13),
                    desktop_entry_modified_at: expected_note_modified_at,
                },
                PapelizDesktopFolderEntryWithStat {
                    desktop_entry_name: "Notes".to_string(),
                    is_desktop_entry_folder: true,
                    desktop_file_byte_count: None,
                    desktop_entry_modified_at: None,
                },
            ]
        );
    }

    #[test]
    fn listing_a_missing_folder_with_stats_fails_with_os_error() {
        let missing_folder_path =
            vault_folder_state_test_run_folder("list-missing-folder").join("does-not-exist");
        let list_error =
            read_papeliz_desktop_folder_entries_with_stats(&missing_folder_path, |_| true)
                .unwrap_err();
        assert!(
            list_error.contains("os error"),
            "expected OS error detail in: {list_error}"
        );
    }

    #[test]
    fn listing_folder_entries_with_stats_refuses_out_of_scope_and_forbidden_paths_and_lists_canonical_allowed_folders(
    ) {
        let test_run_folder = vault_folder_state_test_run_folder("list-entries-scope-enforcement");
        let allowed_vault_folder_path = test_run_folder.join("AllowedVault");
        let allowed_notes_folder_path = allowed_vault_folder_path.join("Notes");
        let forbidden_app_data_folder_path = allowed_vault_folder_path
            .join("AppData")
            .join("com.papeliz.desktop");
        let outside_folder_path = test_run_folder.join("OutsideVault");
        let simulated_temp_folder_path = test_run_folder.join("Temp");
        let updater_temp_folder_path = simulated_temp_folder_path.join("Papeliz-1.0.0-updater-abc");

        for created_folder_path in [
            &allowed_notes_folder_path,
            &forbidden_app_data_folder_path,
            &outside_folder_path,
            &updater_temp_folder_path,
        ] {
            std::fs::create_dir_all(created_folder_path).unwrap();
        }
        std::fs::write(allowed_vault_folder_path.join("Home.md"), b"# Home").unwrap();
        std::fs::write(outside_folder_path.join("Secret.txt"), b"outside").unwrap();
        std::fs::write(forbidden_app_data_folder_path.join("state.json"), b"{}").unwrap();
        std::fs::write(updater_temp_folder_path.join("installer.exe"), b"bin").unwrap();

        let canonical_allowed_vault = std::fs::canonicalize(&allowed_vault_folder_path).unwrap();
        let canonical_simulated_temp = std::fs::canonicalize(&simulated_temp_folder_path).unwrap();
        let resolved_allowed_roots =
            vec![canonical_allowed_vault.clone(), canonical_simulated_temp];
        let resolved_app_folders =
            vec![std::fs::canonicalize(&forbidden_app_data_folder_path).unwrap()];
        let checked_paths = Mutex::new(Vec::<PathBuf>::new());

        let check_test_scope = |candidate_path: &Path| -> Result<(), String> {
            checked_paths
                .lock()
                .unwrap()
                .push(candidate_path.to_path_buf());
            if !candidate_path.is_absolute() {
                return Err(format!("forbidden path: {}", candidate_path.display()));
            }
            let resolved_candidate = std::fs::canonicalize(candidate_path)
                .map_err(|resolve_error| resolve_error.to_string())?;
            if is_desktop_vault_folder_path_eligible_to_remember(
                &resolved_candidate,
                &resolved_allowed_roots,
                &resolved_app_folders,
                &simulated_temp_folder_path,
            ) {
                Ok(())
            } else {
                Err(format!("forbidden path: {}", candidate_path.display()))
            }
        };

        // Non-canonical path inside scope resolves to the canonical folder, re-checks it, and lists its entries.
        let non_canonical_allowed_path = allowed_notes_folder_path.join("..");
        let listed_allowed_entries = resolve_and_list_papeliz_desktop_folder_entries_with_stats(
            &non_canonical_allowed_path,
            check_test_scope,
        )
        .expect("allowed vault folder should list");
        let home_entry = listed_allowed_entries
            .iter()
            .find(|entry| entry.desktop_entry_name == "Home.md")
            .expect("Home.md should be listed");
        assert!(!home_entry.is_desktop_entry_folder);
        assert_eq!(home_entry.desktop_file_byte_count, Some(6));
        assert!(home_entry.desktop_entry_modified_at.is_some());
        assert!(
            checked_paths
                .lock()
                .unwrap()
                .contains(&canonical_allowed_vault),
            "expected canonicalized folder path to be checked against scope"
        );

        // Outside-scope, forbidden app-data, updater-temp, and relative paths are all refused.
        let mut refused_paths: Vec<PathBuf> = vec![
            outside_folder_path.clone(),
            forbidden_app_data_folder_path.clone(),
            updater_temp_folder_path.clone(),
            PathBuf::from("relative/folder"),
        ];

        // On Windows, a junction inside the allowed vault pointing outside scope is also refused.
        #[cfg(windows)]
        {
            let outside_junction_path = allowed_vault_folder_path.join("EscapeJunction");
            if std::fs::symlink_metadata(&outside_junction_path).is_err() {
                let junction_made = std::process::Command::new("cmd")
                    .arg("/C")
                    .arg("mklink")
                    .arg("/J")
                    .arg(&outside_junction_path)
                    .arg(&outside_folder_path)
                    .output()
                    .expect("cmd could run mklink");
                assert!(
                    junction_made.status.success(),
                    "the test's junction could be made"
                );
            }
            refused_paths.push(outside_junction_path);
        }

        for refused_path in refused_paths {
            let list_error = resolve_and_list_papeliz_desktop_folder_entries_with_stats(
                &refused_path,
                check_test_scope,
            )
            .expect_err("out-of-scope or forbidden folder must be refused");
            assert!(
                list_error.contains("forbidden path"),
                "expected forbidden path error for {}, got: {list_error}",
                refused_path.display()
            );
        }
    }

    #[test]
    fn listing_folder_entries_with_stats_suppresses_metadata_for_out_of_scope_symlinks() {
        let test_run_folder = vault_folder_state_test_run_folder("list-entries-symlink-scope");
        let in_scope_folder_path = test_run_folder.join("Vault");
        let outside_folder_path = test_run_folder.join("Outside");
        std::fs::create_dir_all(&in_scope_folder_path).unwrap();
        std::fs::create_dir_all(&outside_folder_path).unwrap();

        let in_scope_target_file = in_scope_folder_path.join("Inside.md");
        let outside_target_file = outside_folder_path.join("Secret.md");
        std::fs::write(&in_scope_target_file, b"inside note").unwrap();
        std::fs::write(&outside_target_file, b"secret outside contents").unwrap();

        // Unconditionally verify symlink scope suppression regardless of OS symlink permissions.
        let suppressed_entry = read_papeliz_desktop_symlink_entry_with_stat(
            "secret-link.md".to_string(),
            &outside_target_file,
            None,
            &|_| false,
        );
        assert_eq!(
            suppressed_entry,
            PapelizDesktopFolderEntryWithStat {
                desktop_entry_name: "secret-link.md".to_string(),
                is_desktop_entry_folder: false,
                desktop_file_byte_count: None,
                desktop_entry_modified_at: None,
            }
        );

        let allowed_entry = read_papeliz_desktop_symlink_entry_with_stat(
            "inside-link.md".to_string(),
            &in_scope_target_file,
            None,
            &|_| true,
        );
        assert!(!allowed_entry.is_desktop_entry_folder);
        assert_eq!(allowed_entry.desktop_file_byte_count, Some(11));
        assert!(allowed_entry.desktop_entry_modified_at.is_some());

        // When the OS permits creating file symlinks, verify full directory listing end-to-end.
        let outside_symlink_path = in_scope_folder_path.join("outside-link.md");
        let inside_symlink_path = in_scope_folder_path.join("inside-link.md");
        let create_file_symlink = |target_path: &Path, link_path: &Path| -> std::io::Result<()> {
            if std::fs::symlink_metadata(link_path).is_ok() {
                return Ok(());
            }
            #[cfg(windows)]
            {
                std::os::windows::fs::symlink_file(target_path, link_path)
            }
            #[cfg(unix)]
            {
                std::os::unix::fs::symlink(target_path, link_path)
            }
        };
        if create_file_symlink(&outside_target_file, &outside_symlink_path).is_ok()
            && create_file_symlink(&in_scope_target_file, &inside_symlink_path).is_ok()
        {
            let canonical_in_scope_folder = std::fs::canonicalize(&in_scope_folder_path).unwrap();
            let listed_entries = read_papeliz_desktop_folder_entries_with_stats(
                &canonical_in_scope_folder,
                |symlink_entry_path| {
                    std::fs::canonicalize(symlink_entry_path).is_ok_and(|resolved_path| {
                        resolved_path.starts_with(&canonical_in_scope_folder)
                    })
                },
            )
            .unwrap();
            let outside_link_entry = listed_entries
                .iter()
                .find(|entry| entry.desktop_entry_name == "outside-link.md")
                .expect("outside symlink entry should be listed without metadata");
            assert_eq!(outside_link_entry.desktop_file_byte_count, None);
            assert_eq!(outside_link_entry.desktop_entry_modified_at, None);

            let inside_link_entry = listed_entries
                .iter()
                .find(|entry| entry.desktop_entry_name == "inside-link.md")
                .expect("in-scope symlink entry should be listed with metadata");
            assert_eq!(inside_link_entry.desktop_file_byte_count, Some(11));
            assert!(inside_link_entry.desktop_entry_modified_at.is_some());
        }
    }

    #[test]
    fn remembering_replaces_non_canonical_duplicates_and_forgetting_matches_normalized_paths() {
        let test_run_folder = vault_folder_state_test_run_folder("remember-and-forget-normalized");
        let garden_folder_path = test_run_folder.join("Garden");
        let work_folder_path = test_run_folder.join("Work");
        std::fs::create_dir_all(&garden_folder_path).unwrap();
        std::fs::create_dir_all(&work_folder_path).unwrap();

        let canonical_garden_path = format_canonical_desktop_path_for_storage(
            &std::fs::canonicalize(&garden_folder_path).unwrap(),
        );
        let canonical_work_path = format_canonical_desktop_path_for_storage(
            &std::fs::canonicalize(&work_folder_path).unwrap(),
        );

        #[cfg(windows)]
        let garden_variant_path = PathBuf::from(format!(
            "{}/",
            canonical_garden_path
                .to_string_lossy()
                .replace('\\', "/")
                .to_lowercase()
        ));
        #[cfg(not(windows))]
        let garden_variant_path = PathBuf::from(format!("{}/", canonical_garden_path.display()));

        let initial_remembered_paths =
            vec![garden_variant_path.clone(), canonical_work_path.clone()];
        let (canonicalized_remembered_paths, did_change) =
            append_canonical_vault_folder_to_remembered_list(
                &initial_remembered_paths,
                &canonical_garden_path,
            );
        assert!(did_change);
        assert_eq!(
            canonicalized_remembered_paths,
            vec![canonical_garden_path.clone(), canonical_work_path.clone()]
        );

        let (rechecked_remembered_paths, did_change_again) =
            append_canonical_vault_folder_to_remembered_list(
                &canonicalized_remembered_paths,
                &canonical_garden_path,
            );
        assert!(!did_change_again);
        assert_eq!(rechecked_remembered_paths, canonicalized_remembered_paths);

        let after_forgetting_variant = remove_vault_folder_from_remembered_list(
            &canonicalized_remembered_paths,
            &garden_variant_path,
        );
        assert_eq!(after_forgetting_variant, vec![canonical_work_path.clone()]);

        #[cfg(windows)]
        {
            let upper_verbatim_work_path = PathBuf::from(format!(
                r"\\?\{}",
                canonical_work_path.to_string_lossy().to_uppercase()
            ));
            let after_forgetting_work = remove_vault_folder_from_remembered_list(
                &after_forgetting_variant,
                &upper_verbatim_work_path,
            );
            assert!(after_forgetting_work.is_empty());
        }
    }
}
