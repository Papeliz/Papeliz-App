// The Save dialog for exports. It opens here in Rust, refuses Papeliz's own app folders and
// updater temporary installer folders, and allows only the single chosen export file in `fs_scope`.
// Power-safe writes (`papeliz_desktop_power_safe_saves.rs`) handle their own temporary saving files
// natively in Rust without granting `fs_scope` access to sibling paths.

use std::path::{Component, Path, PathBuf};

use tauri::{AppHandle, Manager, Runtime};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_fs::FsExt;

use crate::papeliz_desktop_vault_folders::{
    format_canonical_desktop_path_for_storage, is_folder_inside_papeliz_app_folders,
    is_path_inside_papeliz_desktop_updater_temp_folders, resolve_papeliz_desktop_app_folder_paths,
    PapelizDesktopUpdaterTempFoldersDenyScope,
};

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PapelizDesktopSaveFileTypeFilter {
    desktop_file_type_name: String,
    desktop_file_extensions: Vec<String>,
}

// Resolves a chosen Save-dialog path (which typically does not exist on disk yet) by canonicalizing
// the file itself when it already exists or canonicalizing its nearest existing ancestor and
// re-joining the remaining normal path segments. Refuses dangling symlinks and unresolved `..`.
fn resolve_papeliz_desktop_save_file_path(
    chosen_save_file_path: &Path,
) -> std::io::Result<PathBuf> {
    if !chosen_save_file_path.is_absolute() {
        return Err(std::io::Error::from(std::io::ErrorKind::InvalidInput));
    }
    if let Ok(resolved_existing_path) = std::fs::canonicalize(chosen_save_file_path) {
        return Ok(resolved_existing_path);
    }
    if std::fs::symlink_metadata(chosen_save_file_path)
        .is_ok_and(|entry_metadata| entry_metadata.file_type().is_symlink())
    {
        return Err(std::io::Error::from(std::io::ErrorKind::PermissionDenied));
    }
    let mut missing_tail_components = Vec::new();
    let mut current_ancestor = chosen_save_file_path;
    loop {
        let Some(last_component) = current_ancestor.components().next_back() else {
            return Err(std::io::Error::from(std::io::ErrorKind::NotFound));
        };
        match last_component {
            Component::Normal(component_name) => {
                missing_tail_components.push(component_name.to_os_string());
            }
            Component::CurDir => {}
            _ => return Err(std::io::Error::from(std::io::ErrorKind::PermissionDenied)),
        }
        let Some(parent_path) = current_ancestor.parent() else {
            return Err(std::io::Error::from(std::io::ErrorKind::NotFound));
        };
        if let Ok(resolved_ancestor_path) = std::fs::canonicalize(parent_path) {
            let mut resolved_save_file_path = resolved_ancestor_path;
            for tail_component in missing_tail_components.into_iter().rev() {
                resolved_save_file_path.push(tail_component);
            }
            return Ok(resolved_save_file_path);
        }
        current_ancestor = parent_path;
    }
}

fn is_resolved_save_file_in_forbidden_folders<R: Runtime>(
    app_handle: &AppHandle<R>,
    raw_chosen_save_file_path: &Path,
    resolved_save_file_path: &Path,
) -> bool {
    if is_folder_inside_papeliz_app_folders(
        resolved_save_file_path,
        &resolve_papeliz_desktop_app_folder_paths(app_handle),
    ) || is_path_inside_papeliz_desktop_updater_temp_folders(
        resolved_save_file_path,
        &std::env::temp_dir(),
    ) || app_handle.fs_scope().is_forbidden(resolved_save_file_path)
    {
        return true;
    }
    let Some(updater_temp_deny_scope) =
        app_handle.try_state::<PapelizDesktopUpdaterTempFoldersDenyScope>()
    else {
        // Fail closed if the updater temp deny scope was never installed.
        return true;
    };
    updater_temp_deny_scope.is_path_forbidden(raw_chosen_save_file_path)
        || updater_temp_deny_scope.is_path_forbidden(resolved_save_file_path)
}

// Validates a chosen Save-dialog path against forbidden folders and authorizes ONLY that file in
// `fs_scope`, returning the canonicalized storage path.
pub fn allow_papeliz_desktop_save_file_path_for_app<R: Runtime>(
    app_handle: &AppHandle<R>,
    chosen_save_file_path: &Path,
) -> Result<PathBuf, String> {
    let forbidden_path_message = || format!("forbidden path: {}", chosen_save_file_path.display());
    let resolved_save_file_path = resolve_papeliz_desktop_save_file_path(chosen_save_file_path)
        .map_err(|resolve_error| resolve_error.to_string())?;
    if is_resolved_save_file_in_forbidden_folders(
        app_handle,
        chosen_save_file_path,
        &resolved_save_file_path,
    ) {
        return Err(forbidden_path_message());
    }
    let stored_save_file_path = format_canonical_desktop_path_for_storage(&resolved_save_file_path);
    app_handle
        .fs_scope()
        .allow_file(&stored_save_file_path)
        .map_err(|error| error.to_string())?;
    Ok(stored_save_file_path)
}

// Gives back the chosen file's absolute path, or None when the person cancels.
#[tauri::command]
pub async fn pick_papeliz_desktop_save_file_path<R: Runtime>(
    app_handle: AppHandle<R>,
    suggested_desktop_file_name: String,
    desktop_file_type_filters: Vec<PapelizDesktopSaveFileTypeFilter>,
) -> Result<Option<String>, String> {
    let dialog_app_handle = app_handle.clone();
    // The dialog blocks until the person answers, so it waits off the main thread.
    let chosen_save_file = tauri::async_runtime::spawn_blocking(move || {
        let mut save_file_dialog = dialog_app_handle
            .dialog()
            .file()
            .set_file_name(suggested_desktop_file_name);
        for desktop_file_type_filter in &desktop_file_type_filters {
            let desktop_file_extensions: Vec<&str> = desktop_file_type_filter
                .desktop_file_extensions
                .iter()
                .map(String::as_str)
                .collect();
            save_file_dialog = save_file_dialog.add_filter(
                &desktop_file_type_filter.desktop_file_type_name,
                &desktop_file_extensions,
            );
        }
        save_file_dialog.blocking_save_file()
    })
    .await
    .map_err(|error| error.to_string())?;

    let Some(chosen_save_file) = chosen_save_file else {
        return Ok(None);
    };
    let chosen_save_file_path = chosen_save_file
        .into_path()
        .map_err(|error| error.to_string())?;

    let allowed_save_file_path =
        allow_papeliz_desktop_save_file_path_for_app(&app_handle, &chosen_save_file_path)?;
    Ok(Some(allowed_save_file_path.to_string_lossy().into_owned()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn save_file_resolution_resolves_new_files_in_existing_folders_and_rejects_relative_paths() {
        let save_test_folder = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("target")
            .join("papeliz-desktop-save-file-tests")
            .join(std::process::id().to_string());
        std::fs::create_dir_all(&save_test_folder).unwrap();
        let canonical_save_test_folder = std::fs::canonicalize(&save_test_folder).unwrap();

        let new_export_file_path = save_test_folder.join("Garden plan.pdf");
        assert_eq!(
            resolve_papeliz_desktop_save_file_path(&new_export_file_path).unwrap(),
            canonical_save_test_folder.join("Garden plan.pdf")
        );
        assert!(resolve_papeliz_desktop_save_file_path(Path::new("relative/export.pdf")).is_err());
    }
}
