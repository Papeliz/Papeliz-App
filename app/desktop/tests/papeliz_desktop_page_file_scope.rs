// The page's file access when a vault folder holds the app's own folders, as a home folder holds them:
// checked against the fs plugin's real scope, on Tauri's stand-in runtime (no window, no event loop).
// Windows only: a junction is one of the ways in, and build.rs gives this test binary the manifest that
// runtime needs.
#![cfg(windows)]

use std::path::{Path, PathBuf};

use papeliz_desktop_lib::{
    allow_papeliz_desktop_save_file_path_for_app, allow_papeliz_desktop_single_file_read_only,
    check_papeliz_desktop_file_path_in_scope,
    find_papeliz_desktop_vault_leftover_saving_files_for_app,
    forbid_papeliz_desktop_app_folders_in_page_file_scope,
    forbid_papeliz_desktop_updater_temp_folders_in_page_file_scope,
    read_papeliz_desktop_single_file_entry_for_app, read_papeliz_desktop_single_file_text_for_app,
    PapelizDesktopReadOnlySingleFileAllowlist,
};
use tauri::utils::config::FsScope;
use tauri::Manager;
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

// A test path as cmd's `mklink` reads it. Cargo's folder for test files can carry forward slashes (from
// `CARGO_TARGET_DIR`), and `mklink` reads a forward slash as the start of a switch, so every slash becomes a
// backslash. The path is then quoted, so a space in a folder name stays inside that path.
fn test_path_quoted_for_cmd_mklink(test_path: &Path) -> String {
    let test_path_text = test_path.to_str().expect("the test's path is plain text");
    format!("\"{}\"", test_path_text.replace('/', "\\"))
}

// A junction (it needs no admin) at `junction_path` that leads to `junction_target_path`. The command line
// goes to cmd exactly as written: the usual argument quoting follows the C runtime's rules, which `mklink`,
// a command inside cmd, doesn't read the same way.
fn make_test_junction(junction_path: &Path, junction_target_path: &Path) {
    use std::os::windows::process::CommandExt;

    let mklink_junction_command_line = format!(
        "/C mklink /J {} {}",
        test_path_quoted_for_cmd_mklink(junction_path),
        test_path_quoted_for_cmd_mklink(junction_target_path)
    );
    let junction_made = std::process::Command::new("cmd")
        .raw_arg(mklink_junction_command_line)
        .output()
        .expect("cmd could run mklink");
    assert!(
        junction_made.status.success(),
        "the test's junction could be made: {} {}",
        String::from_utf8_lossy(&junction_made.stdout).trim(),
        String::from_utf8_lossy(&junction_made.stderr).trim()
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

// Mirrors `tauri-plugin-fs` 2.7.1's `resolve_path` check across both the runtime `fs_scope` and the
// capability-built `fs:scope` deny scope: denied if either scope forbids either the raw or resolved
// path, otherwise allowed only if `page_file_scope` allows the resolved path.
fn is_reachable_with_deny_scope(
    page_file_scope: &tauri::fs::Scope,
    deny_scope: &tauri::fs::Scope,
    page_named_path: &Path,
) -> bool {
    let Ok(resolved_path) = resolve_path_like_the_fs_plugin(page_named_path, 0) else {
        return false;
    };
    if deny_scope.is_forbidden(page_named_path) || deny_scope.is_forbidden(&resolved_path) {
        return false;
    }
    page_file_scope.is_allowed(resolved_path)
}

// Builds the capability `fs:scope` deny scope directly from `capabilities/papeliz-desktop-main-window.json`,
// substituting `$TEMP` with `test_temp_folder_path`, exactly as `tauri-plugin-fs` does on each file call.
fn capability_fs_deny_scope_for_test_temp<R: tauri::Runtime, M: tauri::Manager<R>>(
    manager: &M,
    test_temp_folder_path: &Path,
) -> tauri::fs::Scope {
    let capability_json: serde_json::Value = serde_json::from_str(include_str!(
        "../capabilities/papeliz-desktop-main-window.json"
    ))
    .expect("capability JSON parses");
    let deny_paths: Vec<PathBuf> = capability_json["permissions"]
        .as_array()
        .expect("permissions array")
        .iter()
        .find(|entry| entry.get("identifier").and_then(|id| id.as_str()) == Some("fs:scope"))
        .and_then(|entry| entry.get("deny"))
        .and_then(|deny| deny.as_array())
        .expect("fs:scope deny array")
        .iter()
        .map(|deny_entry| {
            let deny_text = deny_entry.as_str().expect("deny entry is string");
            let suffix = deny_text
                .strip_prefix("$TEMP/")
                .expect("updater deny entries sit under $TEMP/");
            test_temp_folder_path.join(suffix)
        })
        .collect();
    tauri::fs::Scope::new(
        manager,
        &FsScope::Scope {
            allow: Vec::new(),
            deny: deny_paths,
            require_literal_leading_dot: None,
        },
    )
    .expect("capability fs:scope builds cleanly")
}

#[test]
fn a_home_folder_vault_cannot_reach_updater_temp_installer_folders_while_other_temp_and_vault_files_stay_allowed(
) {
    let test_run_folder_path = page_file_scope_test_run_folder("vault-holds-updater-temp");
    let home_vault_folder_path = test_run_folder_path.join("Home");
    let notes_folder_path = home_vault_folder_path.join("Notes");
    let temp_folder_path = home_vault_folder_path
        .join("AppData")
        .join("Local")
        .join("Temp");
    let other_app_temp_folder_path = temp_folder_path.join("other-app");
    std::fs::create_dir_all(&notes_folder_path).unwrap();
    std::fs::create_dir_all(&other_app_temp_folder_path).unwrap();
    std::fs::write(notes_folder_path.join("Garden.md"), b"# Garden").unwrap();
    std::fs::write(other_app_temp_folder_path.join("notes.md"), b"# Other").unwrap();

    // Pre-existing updater temp folder created before startup.
    let pre_existing_updater_folder_path = temp_folder_path.join("Papeliz-1.1.0-updater-old001");
    std::fs::create_dir_all(&pre_existing_updater_folder_path).unwrap();
    std::fs::write(
        pre_existing_updater_folder_path.join("Papeliz-1.1.0-installer.exe"),
        b"MZ",
    )
    .unwrap();

    let scope_test_app = tauri::test::mock_app();
    scope_test_app
        .handle()
        .plugin(tauri_plugin_fs::init())
        .expect("the fs plugin starts");
    let page_file_scope = scope_test_app.fs_scope();

    // Forbid updater temp folders BEFORE allowing the home-folder vault (matching startup order).
    let updater_temp_deny_scope = forbid_papeliz_desktop_updater_temp_folders_in_page_file_scope(
        scope_test_app.handle(),
        &page_file_scope,
        &temp_folder_path,
    )
    .expect("forbidding updater temp folders succeeds");
    let capability_deny_scope =
        capability_fs_deny_scope_for_test_temp(scope_test_app.handle(), &temp_folder_path);
    scope_test_app.manage(updater_temp_deny_scope);
    page_file_scope
        .allow_directory(&home_vault_folder_path, true)
        .unwrap();

    // Now simulate the updater creating brand-new temporary installer folders AFTER startup.
    let new_updater_folder_path = temp_folder_path.join("Papeliz-1.2.0-updater-a1b2c3");
    let new_installer_exe_path = new_updater_folder_path.join("Papeliz-1.2.0-installer.exe");
    let desktop_pkg_updater_folder_path =
        temp_folder_path.join("papeliz-desktop-1.2.0-updater-xyz");
    let desktop_pkg_setup_exe_path = desktop_pkg_updater_folder_path.join("setup.exe");
    let unix_updated_app_folder_path = temp_folder_path.join("tauri_updated_app123");
    let unix_updated_app_bin_path = unix_updated_app_folder_path.join("bin");
    let unix_current_app_folder_path = temp_folder_path.join("tauri_current_app456");
    let unix_deb_update_folder_path = temp_folder_path.join("tauri_deb_update789");

    for created_folder_path in [
        &new_updater_folder_path,
        &desktop_pkg_updater_folder_path,
        &unix_updated_app_folder_path,
        &unix_current_app_folder_path,
        &unix_deb_update_folder_path,
    ] {
        std::fs::create_dir_all(created_folder_path).unwrap();
    }
    std::fs::write(&new_installer_exe_path, b"MZ-new").unwrap();
    std::fs::write(&desktop_pkg_setup_exe_path, b"MZ-pkg").unwrap();
    std::fs::write(&unix_updated_app_bin_path, b"ELF").unwrap();
    std::fs::write(
        unix_current_app_folder_path.join("current_app.AppImage"),
        b"ELF",
    )
    .unwrap();
    std::fs::write(unix_deb_update_folder_path.join("package.deb"), b"DEB").unwrap();

    // A junction inside Notes pointing into the newly created updater temp folder.
    let updater_junction_path = notes_folder_path.join("updater-link");
    make_test_junction(&updater_junction_path, &new_updater_folder_path);

    let to_other_letter_case = |plain_path: &Path| {
        let run_relative_path = plain_path.strip_prefix(&test_run_folder_path).unwrap();
        test_run_folder_path.join(run_relative_path.to_string_lossy().to_uppercase())
    };
    let through_dot_dot = notes_folder_path
        .join("..")
        .join("AppData")
        .join("Local")
        .join("Temp")
        .join("Papeliz-1.2.0-updater-a1b2c3")
        .join("Papeliz-1.2.0-installer.exe");

    let managed_deny_scope = scope_test_app
        .state::<papeliz_desktop_lib::PapelizDesktopUpdaterTempFoldersDenyScope>()
        .scope()
        .clone();

    // Every updater temp folder and file inside it must be forbidden by BOTH the runtime deny scope
    // and the capability `fs:scope` deny rules, as well as `check_papeliz_desktop_file_path_in_scope`.
    for (refused_kind, refused_path) in [
        (
            "pre-existing updater folder",
            pre_existing_updater_folder_path.clone(),
        ),
        (
            "pre-existing installer exe",
            pre_existing_updater_folder_path.join("Papeliz-1.1.0-installer.exe"),
        ),
        ("new updater folder", new_updater_folder_path.clone()),
        ("new installer exe", new_installer_exe_path.clone()),
        (
            "new installer exe (uppercase)",
            to_other_letter_case(&new_installer_exe_path),
        ),
        ("new installer exe via ..", through_dot_dot),
        (
            "new installer exe via junction",
            updater_junction_path.join("Papeliz-1.2.0-installer.exe"),
        ),
        (
            "not-yet-created file inside updater folder",
            new_updater_folder_path.join("swapped.exe"),
        ),
        (
            "papeliz-desktop updater installer",
            desktop_pkg_setup_exe_path.clone(),
        ),
        ("tauri_updated_app bin", unix_updated_app_bin_path.clone()),
        (
            "tauri_current_app image",
            unix_current_app_folder_path.join("current_app.AppImage"),
        ),
        (
            "tauri_deb_update package",
            unix_deb_update_folder_path.join("package.deb"),
        ),
    ] {
        assert!(
            !is_reachable_with_deny_scope(&page_file_scope, &managed_deny_scope, &refused_path),
            "{refused_kind} is refused by runtime deny scope: {}",
            refused_path.display()
        );
        assert!(
            !is_reachable_with_deny_scope(&page_file_scope, &capability_deny_scope, &refused_path),
            "{refused_kind} is refused by capability fs:scope: {}",
            refused_path.display()
        );
        assert!(
            check_papeliz_desktop_file_path_in_scope(scope_test_app.handle(), &refused_path)
                .is_err(),
            "{refused_kind} is refused by power-safe save scope check: {}",
            refused_path.display()
        );
    }

    // Unrelated files inside Temp and inside the vault remain allowed.
    for allowed_path in [
        other_app_temp_folder_path.join("notes.md"),
        other_app_temp_folder_path.join("new-draft.md"),
        notes_folder_path.join("Garden.md"),
        notes_folder_path.join("New note.md"),
    ] {
        assert!(
            is_reachable_with_deny_scope(&page_file_scope, &managed_deny_scope, &allowed_path),
            "unrelated path stays reachable under runtime deny scope: {}",
            allowed_path.display()
        );
        assert!(
            is_reachable_with_deny_scope(&page_file_scope, &capability_deny_scope, &allowed_path),
            "unrelated path stays reachable under capability fs:scope: {}",
            allowed_path.display()
        );
        assert!(
            check_papeliz_desktop_file_path_in_scope(scope_test_app.handle(), &allowed_path)
                .is_ok(),
            "unrelated path stays allowed by power-safe save scope check: {}",
            allowed_path.display()
        );
    }

    // Control check: without the updater deny scope, the home-folder vault WOULD reach the newly
    // created updater installer, proving the test is not passing by chance.
    assert!(
        is_reachable_through_page_file_calls(&page_file_scope, &new_installer_exe_path),
        "control check: plain allowed home vault reaches post-startup updater temp file without the glob deny scope"
    );
}

// Fail-closed check: if the updater temp deny scope was never installed on the app handle,
// `check_papeliz_desktop_file_path_in_scope` refuses even an allowed vault path.
#[test]
fn power_safe_save_scope_check_fails_closed_when_updater_temp_deny_scope_is_missing() {
    let test_run_folder_path = page_file_scope_test_run_folder("missing-updater-deny-scope");
    let vault_folder_path = test_run_folder_path.join("Vault");
    std::fs::create_dir_all(&vault_folder_path).unwrap();
    let note_file_path = vault_folder_path.join("Garden.md");
    std::fs::write(&note_file_path, b"# Garden").unwrap();

    let scope_test_app = tauri::test::mock_app();
    scope_test_app
        .handle()
        .plugin(tauri_plugin_fs::init())
        .expect("the fs plugin starts");
    scope_test_app
        .fs_scope()
        .allow_directory(&vault_folder_path, true)
        .unwrap();

    assert!(
        check_papeliz_desktop_file_path_in_scope(scope_test_app.handle(), &note_file_path).is_err()
    );
}

#[test]
fn read_only_single_files_never_enter_writable_fs_scope_and_enforce_extensions_and_deny_scopes() {
    let test_run_folder_path = page_file_scope_test_run_folder("read-only-single-files");
    let desktop_folder_path = test_run_folder_path.join("Desktop");
    let app_data_folder_path = test_run_folder_path
        .join("AppData")
        .join("Roaming")
        .join("com.papeliz.desktop");
    let temp_folder_path = test_run_folder_path.join("Temp");
    let updater_folder_path = temp_folder_path.join("Papeliz-1.2.0-updater-a1b2c3");
    for created_folder_path in [
        &desktop_folder_path,
        &app_data_folder_path,
        &updater_folder_path,
    ] {
        std::fs::create_dir_all(created_folder_path).unwrap();
    }

    let allowed_note_path = desktop_folder_path.join("Meeting.md");
    let unallowed_note_path = desktop_folder_path.join("Private.md");
    let unallowed_missing_path = desktop_folder_path.join("NeverOpened.md");
    let unsupported_script_path = desktop_folder_path.join("script.ps1");
    let app_folder_note_path = app_data_folder_path.join("internal.md");
    let updater_folder_note_path = updater_folder_path.join("release-notes.md");

    std::fs::write(&allowed_note_path, b"# Meeting\nHello").unwrap();
    std::fs::write(&unallowed_note_path, b"# Private").unwrap();
    std::fs::write(&unsupported_script_path, b"Write-Host hi").unwrap();
    std::fs::write(&app_folder_note_path, b"# App Internal").unwrap();
    std::fs::write(&updater_folder_note_path, b"# Updater Internal").unwrap();

    let scope_test_app = tauri::test::mock_app();
    scope_test_app
        .handle()
        .plugin(tauri_plugin_fs::init())
        .expect("the fs plugin starts");
    let page_file_scope = scope_test_app.fs_scope();
    forbid_papeliz_desktop_app_folders_in_page_file_scope(
        &page_file_scope,
        std::slice::from_ref(&app_data_folder_path),
    )
    .unwrap();
    let updater_temp_deny_scope = forbid_papeliz_desktop_updater_temp_folders_in_page_file_scope(
        scope_test_app.handle(),
        &page_file_scope,
        &temp_folder_path,
    )
    .unwrap();
    scope_test_app.manage(updater_temp_deny_scope);
    scope_test_app.manage(PapelizDesktopReadOnlySingleFileAllowlist::default());

    // Unsupported extensions and forbidden app/updater folders are refused before entering allowlist.
    assert!(allow_papeliz_desktop_single_file_read_only(
        scope_test_app.handle(),
        &unsupported_script_path
    )
    .is_err());
    assert!(allow_papeliz_desktop_single_file_read_only(
        scope_test_app.handle(),
        &app_folder_note_path
    )
    .is_err());
    assert!(allow_papeliz_desktop_single_file_read_only(
        scope_test_app.handle(),
        &updater_folder_note_path
    )
    .is_err());

    // Authorizing a valid single file adds it ONLY to the read-only allowlist, NEVER to writable fs_scope.
    let stored_single_file_path =
        allow_papeliz_desktop_single_file_read_only(scope_test_app.handle(), &allowed_note_path)
            .expect("valid single file should be authorized read-only");
    assert!(
        !is_reachable_through_page_file_calls(&page_file_scope, &allowed_note_path),
        "read-only single file must NOT be granted in writable fs_scope"
    );
    assert!(
        check_papeliz_desktop_file_path_in_scope(scope_test_app.handle(), &allowed_note_path)
            .is_err(),
        "power-safe save/copy scope check must refuse read-only single files"
    );

    // Dedicated read-only helpers read the authorized file cleanly.
    let read_entry = read_papeliz_desktop_single_file_entry_for_app(
        scope_test_app.handle(),
        &stored_single_file_path,
    )
    .expect("read-only entry succeeds")
    .expect("authorized file exists");
    assert_eq!(read_entry.desktop_entry_name, "Meeting.md");
    assert!(!read_entry.is_desktop_entry_folder);
    assert_eq!(read_entry.desktop_file_byte_count, Some(15));
    assert_eq!(
        read_papeliz_desktop_single_file_text_for_app(
            scope_test_app.handle(),
            &stored_single_file_path
        )
        .expect("read-only text succeeds"),
        "# Meeting\nHello"
    );

    // Unallowed existing and missing files both fail with forbidden path (never an existence oracle).
    for unallowed_path in [&unallowed_note_path, &unallowed_missing_path] {
        let entry_error =
            read_papeliz_desktop_single_file_entry_for_app(scope_test_app.handle(), unallowed_path)
                .expect_err("unallowed file entry must fail");
        assert!(
            entry_error.starts_with("forbidden path:"),
            "unexpected error for {}: {entry_error}",
            unallowed_path.display()
        );
        let text_error =
            read_papeliz_desktop_single_file_text_for_app(scope_test_app.handle(), unallowed_path)
                .expect_err("unallowed file text must fail");
        assert!(
            text_error.starts_with("forbidden path:"),
            "unexpected error for {}: {text_error}",
            unallowed_path.display()
        );
    }

    // Moving an already-authorized file away causes entry lookup to return Ok(None) (not-found).
    let moved_away_path = desktop_folder_path.join("Meeting-moved.md");
    std::fs::rename(&allowed_note_path, &moved_away_path).unwrap();
    assert_eq!(
        read_papeliz_desktop_single_file_entry_for_app(
            scope_test_app.handle(),
            &stored_single_file_path
        )
        .expect("missing authorized file returns Ok(None)"),
        None
    );
}

#[test]
fn leftover_saving_file_scan_skips_app_folders_and_updater_temp_folders_when_home_is_opened() {
    let test_run_folder_path = page_file_scope_test_run_folder("leftover-scan-home-scope");
    let home_vault_folder_path = test_run_folder_path.join("Home");
    let notes_folder_path = home_vault_folder_path.join("Notes");
    let app_local_folder_path = home_vault_folder_path
        .join("AppData")
        .join("Local")
        .join("com.papeliz.desktop");
    let temp_folder_path = home_vault_folder_path
        .join("AppData")
        .join("Local")
        .join("Temp");
    let updater_folder_path = temp_folder_path.join("Papeliz-1.2.0-updater-a1b2c3");
    for created_folder_path in [
        &notes_folder_path,
        &app_local_folder_path,
        &updater_folder_path,
    ] {
        std::fs::create_dir_all(created_folder_path).unwrap();
    }

    // One legitimate leftover saving file inside Notes, plus leftovers inside forbidden app/updater folders.
    let write_with_age = |file_path: &Path, file_bytes: &[u8], seconds_ago: u64| {
        std::fs::write(file_path, file_bytes).unwrap();
        std::fs::OpenOptions::new()
            .write(true)
            .open(file_path)
            .unwrap()
            .set_modified(
                std::time::SystemTime::now() - std::time::Duration::from_secs(seconds_ago),
            )
            .unwrap();
    };
    let notes_file_path = notes_folder_path.join("Seeds.md");
    write_with_age(&notes_file_path, b"- Tomato\n", 120);
    // `.eb25e868-00112233aabb.papeliz-saving` matches FNV-1a hash of `seeds.md`.
    let notes_leftover_path = notes_folder_path.join(".eb25e868-00112233aabb.papeliz-saving");
    write_with_age(&notes_leftover_path, b"- Tomato\n- Basil\n", 5);

    let app_leftover_path = app_local_folder_path.join(".0a1b2c3d-00112233aabb.papeliz-saving");
    write_with_age(&app_leftover_path, b"{\"running\":true}", 5);
    let updater_leftover_path = updater_folder_path.join(".0a1b2c3d-00112233aacc.papeliz-saving");
    write_with_age(&updater_leftover_path, b"installer-staging", 5);

    let scope_test_app = tauri::test::mock_app();
    scope_test_app
        .handle()
        .plugin(tauri_plugin_fs::init())
        .expect("the fs plugin starts");
    let page_file_scope = scope_test_app.fs_scope();
    forbid_papeliz_desktop_app_folders_in_page_file_scope(
        &page_file_scope,
        std::slice::from_ref(&app_local_folder_path),
    )
    .unwrap();
    let updater_temp_deny_scope = forbid_papeliz_desktop_updater_temp_folders_in_page_file_scope(
        scope_test_app.handle(),
        &page_file_scope,
        &temp_folder_path,
    )
    .unwrap();
    scope_test_app.manage(updater_temp_deny_scope);
    page_file_scope
        .allow_directory(&home_vault_folder_path, true)
        .unwrap();

    let found_leftovers = find_papeliz_desktop_vault_leftover_saving_files_for_app(
        scope_test_app.handle(),
        &home_vault_folder_path,
    )
    .expect("home vault leftover scan succeeds");
    assert_eq!(found_leftovers.newer_leftover_saving_files.len(), 1);
    assert_eq!(
        found_leftovers.newer_leftover_saving_files[0].vault_file_relative_path,
        "Notes/Seeds.md"
    );
    assert!(
        found_leftovers.other_leftover_saving_files.is_empty(),
        "leftovers in forbidden app or updater folders must never be reported: {:?}",
        found_leftovers.other_leftover_saving_files
    );
}

#[test]
fn save_dialog_refuses_app_and_updater_folders_and_never_grants_legacy_saving_sibling() {
    let test_run_folder_path = page_file_scope_test_run_folder("save-dialog-scope");
    let exports_folder_path = test_run_folder_path.join("Exports");
    let app_data_folder_path = test_run_folder_path
        .join("AppData")
        .join("Roaming")
        .join("com.papeliz.desktop");
    let temp_folder_path = test_run_folder_path.join("Temp");
    let updater_folder_path = temp_folder_path.join("Papeliz-1.2.0-updater-a1b2c3");
    for created_folder_path in [
        &exports_folder_path,
        &app_data_folder_path,
        &updater_folder_path,
    ] {
        std::fs::create_dir_all(created_folder_path).unwrap();
    }

    let scope_test_app = tauri::test::mock_app();
    scope_test_app
        .handle()
        .plugin(tauri_plugin_fs::init())
        .expect("the fs plugin starts");
    let page_file_scope = scope_test_app.fs_scope();
    forbid_papeliz_desktop_app_folders_in_page_file_scope(
        &page_file_scope,
        std::slice::from_ref(&app_data_folder_path),
    )
    .unwrap();
    let updater_temp_deny_scope = forbid_papeliz_desktop_updater_temp_folders_in_page_file_scope(
        scope_test_app.handle(),
        &page_file_scope,
        &temp_folder_path,
    )
    .unwrap();
    scope_test_app.manage(updater_temp_deny_scope);

    // Forbidden app and updater destinations are refused at save-dialog time.
    let app_export_path = app_data_folder_path.join("export.pdf");
    let updater_export_path = updater_folder_path.join("export.pdf");
    assert!(allow_papeliz_desktop_save_file_path_for_app(
        scope_test_app.handle(),
        &app_export_path
    )
    .is_err());
    assert!(allow_papeliz_desktop_save_file_path_for_app(
        scope_test_app.handle(),
        &updater_export_path
    )
    .is_err());
    assert!(!is_reachable_through_page_file_calls(
        &page_file_scope,
        &app_export_path
    ));
    assert!(!is_reachable_through_page_file_calls(
        &page_file_scope,
        &updater_export_path
    ));

    // A normal export destination allows ONLY the chosen file, never `<chosen>.papeliz-saving`.
    let chosen_export_path = exports_folder_path.join("Garden.pdf");
    let legacy_saving_sibling_path = exports_folder_path.join("Garden.pdf.papeliz-saving");
    let allowed_export_path =
        allow_papeliz_desktop_save_file_path_for_app(scope_test_app.handle(), &chosen_export_path)
            .expect("normal export path is allowed");
    assert!(is_reachable_through_page_file_calls(
        &page_file_scope,
        &allowed_export_path
    ));
    assert!(
        !is_reachable_through_page_file_calls(&page_file_scope, &legacy_saving_sibling_path),
        "legacy <chosen>.papeliz-saving sibling must NOT be added to fs_scope"
    );

    // `check_papeliz_desktop_file_path_in_scope` returns the canonicalized path for allowed files.
    let resolved_in_scope_path =
        check_papeliz_desktop_file_path_in_scope(scope_test_app.handle(), &chosen_export_path)
            .expect("allowed export path passes scope check");
    assert_eq!(
        resolved_in_scope_path,
        std::fs::canonicalize(&exports_folder_path)
            .unwrap()
            .join("Garden.pdf")
    );
}
