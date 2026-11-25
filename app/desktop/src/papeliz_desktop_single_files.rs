// Files opened on their own: one .md, .markdown or .txt file, shown read only. The page's file calls reach
// that file alone, never the folder it's in:
// - A file picked in the system's file dialog (Open File) is allowed for this session and remembered, so
//   Recent Files reopens it at a later start. On Windows the list is kept in this account's registry, which
//   the page can't reach. The newest 20 are kept.
// - At every start, after the app's own folders are forbidden, each remembered file still on disk is
//   allowed again (papeliz_desktop_vault_folders.rs calls this).
// - A file inside the app's own folders is refused, as a vault folder there is.
// - A file opened from Windows (Open with, a double-click once Papeliz is the app for it) comes as an argument: at
//   the first start, for the first window; from a second launch, through the single-instance plugin. Each file
//   gets a window of its own, which takes it when its page loads; a file a window already shows brings that
//   window forward instead. It is allowed and remembered as a picked file is.
// The page can't widen what it reaches.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::Serialize;
use tauri::{AppHandle, Manager, Runtime, State, WebviewWindow};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_fs::FsExt;

#[cfg(windows)]
use crate::papeliz_desktop_registry_text_store::{read_papeliz_desktop_registry_text, write_papeliz_desktop_registry_text};
use crate::papeliz_desktop_vault_folders::{is_folder_inside_papeliz_app_folders, resolve_papeliz_desktop_app_folder_paths};

#[cfg(windows)]
const PAPELIZ_DESKTOP_SINGLE_FILES_REGISTRY_KEY_PATH: &str = r"Software\Papeliz\Desktop\Single Files";
#[cfg(windows)]
const PAPELIZ_DESKTOP_REMEMBERED_SINGLE_FILES_REGISTRY_VALUE_NAME: &str = "remembered-single-files";
// On macOS and Linux, for now: a file in the app's data folder, which the page is kept out of.
#[cfg(not(windows))]
const PAPELIZ_DESKTOP_SINGLE_FILES_FILE_NAME: &str = "papeliz-desktop-single-files.json";

// The extensions a file may have to open on its own, lower case, without their dot.
pub(crate) const PAPELIZ_DESKTOP_SINGLE_FILE_EXTENSIONS: [&str; 3] = ["md", "markdown", "txt"];
const PAPELIZ_DESKTOP_REMEMBERED_SINGLE_FILES_MOST: usize = 20;

pub(crate) fn is_papeliz_desktop_single_file_path(single_file_path: &Path) -> bool {
    single_file_path
        .extension()
        .and_then(|single_file_extension| single_file_extension.to_str())
        .is_some_and(|single_file_extension| {
            PAPELIZ_DESKTOP_SINGLE_FILE_EXTENSIONS.contains(&single_file_extension.to_ascii_lowercase().as_str())
        })
}

// The list after a file is opened: that file first, once, then the others, the newest 20 in all. Windows
// paths are compared without letter case.
fn put_single_file_first_in_remembered_list(remembered_single_file_paths: &[PathBuf], opened_single_file_path: &Path) -> Vec<PathBuf> {
    let opened_single_file_key = opened_single_file_path.to_string_lossy().to_lowercase();
    let mut kept_single_file_paths = vec![opened_single_file_path.to_path_buf()];
    kept_single_file_paths.extend(
        remembered_single_file_paths
            .iter()
            .filter(|remembered_single_file_path| remembered_single_file_path.to_string_lossy().to_lowercase() != opened_single_file_key)
            .cloned(),
    );
    kept_single_file_paths.truncate(PAPELIZ_DESKTOP_REMEMBERED_SINGLE_FILES_MOST);
    kept_single_file_paths
}

fn read_remembered_single_file_paths<R: Runtime>(app_handle: &AppHandle<R>) -> Vec<PathBuf> {
    #[cfg(windows)]
    let remembered_single_files_json = {
        let _ = app_handle;
        read_papeliz_desktop_registry_text(PAPELIZ_DESKTOP_SINGLE_FILES_REGISTRY_KEY_PATH, PAPELIZ_DESKTOP_REMEMBERED_SINGLE_FILES_REGISTRY_VALUE_NAME)
    };
    #[cfg(not(windows))]
    let remembered_single_files_json = app_handle
        .path()
        .app_data_dir()
        .ok()
        .and_then(|app_data_directory| std::fs::read_to_string(app_data_directory.join(PAPELIZ_DESKTOP_SINGLE_FILES_FILE_NAME)).ok());
    remembered_single_files_json
        .and_then(|single_files_json| serde_json::from_str::<Vec<PathBuf>>(single_files_json.trim_start_matches('\u{feff}')).ok())
        .unwrap_or_default()
}

fn write_remembered_single_file_paths<R: Runtime>(app_handle: &AppHandle<R>, remembered_single_file_paths: &[PathBuf]) -> Result<(), String> {
    let single_files_json = serde_json::to_string_pretty(remembered_single_file_paths).map_err(|error| error.to_string())?;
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
        let app_data_directory = app_handle.path().app_data_dir().map_err(|error| error.to_string())?;
        std::fs::create_dir_all(&app_data_directory).map_err(|error| error.to_string())?;
        crate::papeliz_desktop_power_safe_saves::write_papeliz_desktop_file_whole_flushed(
            &app_data_directory.join(PAPELIZ_DESKTOP_SINGLE_FILES_FILE_NAME),
            single_files_json.as_bytes(),
        )
        .map_err(|error| error.to_string())
    }
}

// The file alone, for this session: never its folder, never its neighbours.
fn allow_single_file_for_file_calls<R: Runtime>(app_handle: &AppHandle<R>, single_file_path: &Path) -> Result<(), String> {
    app_handle.fs_scope().allow_file(single_file_path).map_err(|error| error.to_string())
}

// Allowed and remembered: a file the person opened (picked in the file dialog, or opened from Windows).
pub(crate) fn allow_and_remember_papeliz_desktop_single_file<R: Runtime>(app_handle: &AppHandle<R>, single_file_path: &Path) -> Result<(), String> {
    allow_single_file_for_file_calls(app_handle, single_file_path)?;
    let remembered_single_file_paths = put_single_file_first_in_remembered_list(&read_remembered_single_file_paths(app_handle), single_file_path);
    write_remembered_single_file_paths(app_handle, &remembered_single_file_paths)
}

// At start, after the app's own folders are forbidden: every remembered file still on disk, allowed again.
pub(crate) fn allow_remembered_papeliz_desktop_single_files<R: Runtime>(app_handle: &AppHandle<R>) {
    for remembered_single_file_path in read_remembered_single_file_paths(app_handle) {
        if remembered_single_file_path.is_file() {
            let _ = allow_single_file_for_file_calls(app_handle, &remembered_single_file_path);
        }
    }
}

// A file inside the app's own folders, which the page's file calls can never reach.
pub(crate) fn is_single_file_inside_papeliz_app_folders<R: Runtime>(app_handle: &AppHandle<R>, single_file_path: &Path) -> bool {
    std::fs::canonicalize(single_file_path).is_ok_and(|resolved_single_file_path| {
        is_folder_inside_papeliz_app_folders(&resolved_single_file_path, &resolve_papeliz_desktop_app_folder_paths(app_handle))
    })
}

// What the file dialog gave back: the file picked, a file refused because it is inside the app's own folders,
// or nothing when the person cancels.
#[derive(Debug, PartialEq, Serialize)]
#[serde(tag = "desktopSingleFilePickAnswer", rename_all = "kebab-case")]
pub enum PapelizDesktopSingleFilePick {
    #[serde(rename_all = "camelCase")]
    Picked { picked_desktop_single_file_path: String },
    #[serde(rename_all = "camelCase")]
    InsidePapelizAppFolders { refused_desktop_single_file_path: String },
    Cancelled,
}

// Open File: the system's file dialog, for one .md, .markdown or .txt file. The file picked is allowed and
// remembered; one inside the app's own folders is refused.
#[tauri::command]
pub async fn pick_papeliz_desktop_single_file<R: Runtime>(app_handle: AppHandle<R>, file_picker_title: String) -> Result<PapelizDesktopSingleFilePick, String> {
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
    if is_single_file_inside_papeliz_app_folders(&app_handle, &picked_single_file_path) {
        return Ok(PapelizDesktopSingleFilePick::InsidePapelizAppFolders {
            refused_desktop_single_file_path: picked_single_file_path.to_string_lossy().into_owned(),
        });
    }
    allow_and_remember_papeliz_desktop_single_file(&app_handle, &picked_single_file_path)?;
    Ok(PapelizDesktopSingleFilePick::Picked {
        picked_desktop_single_file_path: picked_single_file_path.to_string_lossy().into_owned(),
    })
}

// The file each window was opened for, by the window's label, until its page takes it.
#[derive(Default)]
pub struct PapelizDesktopWindowOpenedSingleFiles(Mutex<HashMap<String, PathBuf>>);

// The claim a window makes for a file it shows on its own (papeliz-desktop-window-vault-claims.ts makes the
// same one): the path with backslashes, in lower case, since Windows ignores letter case.
pub(crate) fn papeliz_desktop_single_file_window_claim(single_file_path: &Path) -> String {
    format!("single-file:{}", single_file_path.to_string_lossy().replace('/', "\\").to_lowercase())
}

// The files among a start's arguments: after the program's own path, each that isn't a switch, taken from the
// folder it was started in when relative, and kept when it is a .md, .markdown or .txt file on disk.
pub(crate) fn find_papeliz_desktop_single_file_arguments(start_arguments: &[String], start_working_folder: &Path) -> Vec<PathBuf> {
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
        .filter(|argument_path| argument_path.is_file() && is_papeliz_desktop_single_file_path(argument_path))
        .collect()
}

// Each file opened from Windows: allowed and remembered, then shown. A file a window already shows brings that
// window forward. The first file may go to a window just made (the first start's), the others to new windows.
pub(crate) fn open_papeliz_desktop_single_files_from_windows(app_handle: &AppHandle, single_file_paths: Vec<PathBuf>, mut first_window_label: Option<&str>) {
    let window_opened_single_files = app_handle.state::<PapelizDesktopWindowOpenedSingleFiles>();
    for single_file_path in single_file_paths {
        if is_single_file_inside_papeliz_app_folders(app_handle, &single_file_path) {
            continue;
        }
        if allow_and_remember_papeliz_desktop_single_file(app_handle, &single_file_path).is_err() {
            continue;
        }
        if crate::papeliz_desktop_windows::bring_forward_papeliz_desktop_window_showing(app_handle, &papeliz_desktop_single_file_window_claim(&single_file_path)) {
            continue;
        }
        let window_label = match first_window_label.take() {
            Some(first_window_label) => first_window_label.to_string(),
            None => match crate::papeliz_desktop_windows::open_papeliz_desktop_new_window(app_handle) {
                Ok(new_window_label) => new_window_label,
                Err(_) => continue,
            },
        };
        window_opened_single_files
            .0
            .lock()
            .unwrap_or_else(|poisoned_lock| poisoned_lock.into_inner())
            .insert(window_label, single_file_path);
    }
}

// The file this window was opened for, once: its page takes it as it loads, and opens it.
#[tauri::command]
pub fn take_papeliz_desktop_window_opened_single_file(window: WebviewWindow, window_opened_single_files: State<'_, PapelizDesktopWindowOpenedSingleFiles>) -> Option<String> {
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
        let start_working_folder = std::env::temp_dir().join("papeliz-desktop-single-file-argument-tests").join(std::process::id().to_string());
        std::fs::create_dir_all(&start_working_folder).expect("make the test folder");
        for test_file_name in ["notes.md", "todo.txt", "photo.png"] {
            std::fs::write(start_working_folder.join(test_file_name), "text").expect("write the test file");
        }
        let start_arguments: Vec<String> = vec![
            r"C:Program FilesPapelizpapeliz-desktop.exe".to_string(),
            "--flag".to_string(),
            start_working_folder.join("notes.md").to_string_lossy().into_owned(),
            "todo.txt".to_string(),
            "photo.png".to_string(),
            "missing.md".to_string(),
        ];
        assert_eq!(
            find_papeliz_desktop_single_file_arguments(&start_arguments, &start_working_folder),
            vec![start_working_folder.join("notes.md"), start_working_folder.join("todo.txt")]
        );
    }

    #[test]
    fn a_window_claims_a_file_by_its_path_in_lower_case_with_backslashes() {
        assert_eq!(papeliz_desktop_single_file_window_claim(Path::new("D:/Work/Launch/Meeting-Notes.md")), r"single-file:d:\work\launch\meeting-notes.md");
    }

    #[test]
    fn only_markdown_and_text_files_open_on_their_own_in_any_letter_case() {
        for single_file_path in [r"D:\Work\notes.md", r"D:\Work\Read Me.MARKDOWN", r"D:\Work\todo.Txt"] {
            assert!(is_papeliz_desktop_single_file_path(Path::new(single_file_path)), "{single_file_path}");
        }
        for other_file_path in [r"D:\Work\photo.png", r"D:\Work\notes.md.bak", r"D:\Work\README", r"D:\Work\.md"] {
            assert!(!is_papeliz_desktop_single_file_path(Path::new(other_file_path)), "{other_file_path}");
        }
    }

    #[test]
    fn the_remembered_list_puts_the_file_opened_first_once_and_keeps_the_newest_twenty() {
        let remembered_single_file_paths: Vec<PathBuf> = (0..25).map(|file_number| PathBuf::from(format!(r"D:\Notes\note {file_number}.md"))).collect();
        let kept_single_file_paths = put_single_file_first_in_remembered_list(&remembered_single_file_paths, Path::new(r"d:\notes\NOTE 3.md"));
        assert_eq!(kept_single_file_paths.len(), 20);
        assert_eq!(kept_single_file_paths[0], PathBuf::from(r"d:\notes\NOTE 3.md"));
        assert_eq!(kept_single_file_paths[1], PathBuf::from(r"D:\Notes\note 0.md"));
        assert!(!kept_single_file_paths[1..].contains(&PathBuf::from(r"D:\Notes\note 3.md")));
    }

    #[test]
    fn the_file_dialog_answers_reach_the_page_in_its_own_words() {
        let picked_answer = serde_json::to_value(PapelizDesktopSingleFilePick::Picked { picked_desktop_single_file_path: r"D:\Work\notes.md".to_string() }).unwrap();
        assert_eq!(picked_answer, serde_json::json!({ "desktopSingleFilePickAnswer": "picked", "pickedDesktopSingleFilePath": r"D:\Work\notes.md" }));
        let refused_answer = serde_json::to_value(PapelizDesktopSingleFilePick::InsidePapelizAppFolders { refused_desktop_single_file_path: r"C:\App\a.md".to_string() }).unwrap();
        assert_eq!(refused_answer, serde_json::json!({ "desktopSingleFilePickAnswer": "inside-papeliz-app-folders", "refusedDesktopSingleFilePath": r"C:\App\a.md" }));
        assert_eq!(serde_json::to_value(PapelizDesktopSingleFilePick::Cancelled).unwrap(), serde_json::json!({ "desktopSingleFilePickAnswer": "cancelled" }));
    }
}
