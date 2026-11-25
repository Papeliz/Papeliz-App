// The page's file access when a vault folder holds the app's own folders, as a home folder holds them:
// checked against the fs plugin's real scope, on Tauri's stand-in runtime (no window, no event loop).
// Windows only: a junction is one of the ways in, and build.rs gives this test binary the manifest that
// runtime needs.
#![cfg(windows)]

use std::path::{Path, PathBuf};

use papeliz_desktop_lib::forbid_papeliz_desktop_app_folders_in_page_file_scope;
use tauri_plugin_fs::FsExt;

// A folder for one run of one test, under Cargo's own folder for integration tests' files. Made anew each
// run and never deleted here.
fn page_file_scope_test_run_folder(page_file_scope_test_case_name: &str) -> PathBuf {
    let test_run_nanoseconds = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|time_since_1970| time_since_1970.as_nanos())
        .unwrap_or(0);
    let test_run_folder_path = Path::new(env!("CARGO_TARGET_TMPDIR"))
        .join("papeliz-desktop-page-file-scope-tests")
        .join(format!(
            "{page_file_scope_test_case_name}-{}-{test_run_nanoseconds}",
            std::process::id()
        ));
    std::fs::create_dir_all(&test_run_folder_path).expect("the test's folder could be made");
    test_run_folder_path
}

// The fs plugin's real scope, as the app's page gets it.
fn page_file_scope_for_a_test() -> tauri::fs::Scope {
    let scope_test_app = tauri::test::mock_app();
    scope_test_app
        .handle()
        .plugin(tauri_plugin_fs::init())
        .expect("the fs plugin starts");
    scope_test_app.fs_scope()
}

// The path the system works on, as the fs plugin finds it before it checks the scope (tauri-plugin-fs
// 2.7.1, `resolve_real_path`, private to the plugin): the real path when it is there; otherwise the real
// path of its nearest folder that is there, with the rest joined, `..` and `.` applied, and a link that leads
// nowhere followed.
fn resolve_path_like_the_fs_plugin(
    page_named_path: &Path,
    links_followed: usize,
) -> std::io::Result<PathBuf> {
    use std::path::Component;

    if let Ok(real_path) = std::fs::canonicalize(page_named_path) {
        return Ok(real_path);
    }
    if std::fs::symlink_metadata(page_named_path)
        .is_ok_and(|named_entry| named_entry.file_type().is_symlink())
    {
        if links_followed >= 40 {
            return Err(std::io::Error::other("too many links"));
        }
        let link_target_path = std::fs::read_link(page_named_path)?;
        let link_target_path = match page_named_path.parent() {
            Some(link_folder_path) if link_target_path.is_relative() => {
                link_folder_path.join(link_target_path)
            }
            _ => link_target_path,
        };
        return resolve_path_like_the_fs_plugin(&link_target_path, links_followed + 1);
    }
    let mut named_path_components = page_named_path.components();
    let last_named_component = named_path_components.next_back();
    let named_parent_path = named_path_components.as_path();
    if named_parent_path.as_os_str().is_empty() {
        return Ok(page_named_path.to_path_buf());
    }
    match last_named_component {
        Some(Component::Normal(last_name)) => {
            Ok(resolve_path_like_the_fs_plugin(named_parent_path, links_followed)?.join(last_name))
        }
        Some(Component::ParentDir) => {
            let mut resolved_parent_path =
                resolve_path_like_the_fs_plugin(named_parent_path, links_followed)?;
            resolved_parent_path.pop();
            Ok(resolved_parent_path)
        }
        Some(Component::CurDir) => {
            resolve_path_like_the_fs_plugin(named_parent_path, links_followed)
        }
        _ => Ok(page_named_path.to_path_buf()),
    }
}

// Whether a page's file call on this path would go through: refused when the path can't be resolved;
// otherwise the real scope's own answer for the resolved path, where a forbid wins over every allow.
fn is_reachable_through_page_file_calls(
    page_file_scope: &tauri::fs::Scope,
    page_named_path: &Path,
) -> bool {
    resolve_path_like_the_fs_plugin(page_named_path, 0)
        .is_ok_and(|resolved_path| page_file_scope.is_allowed(resolved_path))
}

// A junction (it needs no admin) at `junction_path` that leads to `junction_target_path`.
fn make_test_junction(junction_path: &Path, junction_target_path: &Path) {
    let junction_made = std::process::Command::new("cmd")
        .arg("/C")
        .arg("mklink")
        .arg("/J")
        .arg(junction_path)
        .arg(junction_target_path)
        .output()
        .expect("cmd could run mklink");
    assert!(
        junction_made.status.success(),
        "the test's junction could be made"
    );
}

#[test]
fn a_vault_that_holds_the_app_folder_reaches_its_own_files_and_nothing_in_the_app_folder() {
    let test_run_folder_path = page_file_scope_test_run_folder("vault-holds-app-folder");
    let home_vault_folder_path = test_run_folder_path.join("Home");
    let notes_folder_path = home_vault_folder_path.join("Notes");
    let app_data_folder_path = home_vault_folder_path
        .join("AppData")
        .join("Roaming")
        .join("com.papeliz.desktop");
    let app_log_folder_path = home_vault_folder_path
        .join("AppData")
        .join("Local")
        .join("com.papeliz.desktop")
        .join("logs");
    std::fs::create_dir_all(&notes_folder_path).unwrap();
    std::fs::write(notes_folder_path.join("Garden.md"), b"# Garden").unwrap();
    std::fs::create_dir_all(&app_data_folder_path).unwrap();
    std::fs::write(
        app_data_folder_path.join("papeliz-desktop-vault-folders.json"),
        b"[]",
    )
    .unwrap();
    // A junction inside the vault that leads into the app's data folder.
    let app_link_path = notes_folder_path.join("app-link");
    make_test_junction(&app_link_path, &app_data_folder_path);

    let page_file_scope = page_file_scope_for_a_test();
    // As at start: the app's folders forbidden first (the log folder isn't there yet), then the vault allowed.
    forbid_papeliz_desktop_app_folders_in_page_file_scope(
        &page_file_scope,
        &[app_data_folder_path.clone(), app_log_folder_path.clone()],
    )
    .unwrap();
    page_file_scope
        .allow_directory(&home_vault_folder_path, true)
        .unwrap();

    // The vault's own files and folders, there or not made yet, are reachable.
    for vault_own_path in [
        home_vault_folder_path.clone(),
        notes_folder_path.clone(),
        notes_folder_path.join("Garden.md"),
        notes_folder_path.join("A new note.md"),
        notes_folder_path.join("New folder").join("Deeper note.md"),
        home_vault_folder_path
            .join("AppData")
            .join("Roaming")
            .join("Another app")
            .join("its file.txt"),
    ] {
        assert!(
            is_reachable_through_page_file_calls(&page_file_scope, &vault_own_path),
            "{} is reachable",
            vault_own_path.display()
        );
    }

    // Nothing under the app's folders is, by any of these paths.
    let to_other_letter_case = |plain_path: &Path| {
        let run_relative_path = plain_path.strip_prefix(&test_run_folder_path).unwrap();
        test_run_folder_path.join(run_relative_path.to_string_lossy().to_uppercase())
    };
    let through_dot_dot = |app_relative_path: &str| {
        notes_folder_path
            .join("..")
            .join("AppData")
            .join("Roaming")
            .join("com.papeliz.desktop")
            .join(app_relative_path)
    };
    let app_list_file_path = app_data_folder_path.join("papeliz-desktop-vault-folders.json");
    let app_new_file_path = app_data_folder_path.join("new.json");
    let app_log_new_file_path = app_log_folder_path.join("new.log");
    for (refused_path_kind, refused_path) in [
        ("the folder itself", app_data_folder_path.clone()),
        ("a file there", app_list_file_path.clone()),
        ("a file not made yet", app_new_file_path.clone()),
        (
            "a folder not made yet",
            app_data_folder_path.join("New folder").join("file.txt"),
        ),
        (
            "the log folder, not there yet",
            app_log_new_file_path.clone(),
        ),
        (
            "another letter case, a file there",
            to_other_letter_case(&app_list_file_path),
        ),
        (
            "another letter case, a file not made yet",
            to_other_letter_case(&app_new_file_path),
        ),
        (
            "another letter case, in the log folder",
            to_other_letter_case(&app_log_new_file_path),
        ),
        (
            "through `..`, a file there",
            through_dot_dot("papeliz-desktop-vault-folders.json"),
        ),
        (
            "through `..`, a file not made yet",
            through_dot_dot("new.json"),
        ),
        (
            "through `..` twice",
            notes_folder_path
                .join("New folder")
                .join("..")
                .join("..")
                .join("AppData")
                .join("Roaming")
                .join("com.papeliz.desktop")
                .join("new.json"),
        ),
        ("through the junction, itself", app_link_path.clone()),
        (
            "through the junction, a file there",
            app_link_path.join("papeliz-desktop-vault-folders.json"),
        ),
        (
            "through the junction, a file not made yet",
            app_link_path.join("new.json"),
        ),
        (
            "through the junction in another letter case",
            to_other_letter_case(&app_link_path.join("new.json")),
        ),
    ] {
        assert!(
            !is_reachable_through_page_file_calls(&page_file_scope, &refused_path),
            "{refused_path_kind} is refused: {}",
            refused_path.display()
        );
    }
}

// An app folder that isn't there at the forbid stays forbidden when the page makes it later, in another
// letter case: the scope ignores letter case in names.
#[test]
fn an_app_folder_forbidden_before_it_is_there_stays_forbidden_when_the_page_makes_it_in_capitals() {
    let test_run_folder_path = page_file_scope_test_run_folder("forbid-before-made");
    let home_vault_folder_path = test_run_folder_path.join("Home");
    let local_folder_path = home_vault_folder_path.join("AppData").join("Local");
    std::fs::create_dir_all(&local_folder_path).unwrap();
    let not_made_app_folder_path = local_folder_path.join("com.papeliz.desktop");

    let page_file_scope = page_file_scope_for_a_test();
    forbid_papeliz_desktop_app_folders_in_page_file_scope(
        &page_file_scope,
        std::slice::from_ref(&not_made_app_folder_path),
    )
    .unwrap();
    assert!(
        !not_made_app_folder_path.exists(),
        "the forbid makes nothing"
    );
    page_file_scope
        .allow_directory(&home_vault_folder_path, true)
        .unwrap();

    // The page makes the folder first, in capitals.
    let page_made_app_folder_path = local_folder_path.join("COM.PAPELIZ.DESKTOP");
    std::fs::create_dir_all(&page_made_app_folder_path).unwrap();
    for refused_path in [
        page_made_app_folder_path.clone(),
        page_made_app_folder_path.join("papeliz-desktop-running-mark.json"),
        not_made_app_folder_path.join("papeliz-desktop-running-mark.json"),
        local_folder_path
            .join("Com.Papeliz.Desktop")
            .join("New folder")
            .join("file.txt"),
    ] {
        assert!(
            !is_reachable_through_page_file_calls(&page_file_scope, &refused_path),
            "{} is refused",
            refused_path.display()
        );
    }
    assert!(is_reachable_through_page_file_calls(
        &page_file_scope,
        &local_folder_path
            .join("com.papeliz.desktop2")
            .join("file.txt")
    ));
}

// Without the forbid, the same vault reaches the app's folder: the test above isn't passing by chance.
#[test]
fn without_the_forbid_a_vault_that_holds_the_app_folder_would_reach_it() {
    let test_run_folder_path =
        page_file_scope_test_run_folder("vault-holds-app-folder-unforbidden");
    let home_vault_folder_path = test_run_folder_path.join("Home");
    let app_data_folder_path = home_vault_folder_path
        .join("AppData")
        .join("Roaming")
        .join("com.papeliz.desktop");
    std::fs::create_dir_all(&app_data_folder_path).unwrap();
    std::fs::write(
        app_data_folder_path.join("papeliz-desktop-vault-folders.json"),
        b"[]",
    )
    .unwrap();
    let app_link_path = home_vault_folder_path.join("app-link");
    make_test_junction(&app_link_path, &app_data_folder_path);

    let page_file_scope = page_file_scope_for_a_test();
    page_file_scope
        .allow_directory(&home_vault_folder_path, true)
        .unwrap();
    for unforbidden_path in [
        app_data_folder_path.join("papeliz-desktop-vault-folders.json"),
        app_data_folder_path.join("new.json"),
        app_link_path.join("new.json"),
    ] {
        assert!(
            is_reachable_through_page_file_calls(&page_file_scope, &unforbidden_path),
            "{} is reachable with no forbid",
            unforbidden_path.display()
        );
    }
}
