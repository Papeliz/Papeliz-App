// Papeliz for the desktop: the Papeliz web app (app/web) in a window per vault, with the system's web
// view (WebView2 on Windows). Every window's page reaches only the commands its capability file allows
// (capabilities/papeliz-desktop-main-window.json).

mod papeliz_desktop_app_distribution;
mod papeliz_desktop_device_log;
mod papeliz_desktop_leftover_saving_files;
mod papeliz_desktop_power_safe_saves;
// What only the native side keeps: this Windows account's registry (picks, remembered vault folders).
mod papeliz_desktop_registry_text_store;
mod papeliz_desktop_running_mark;
mod papeliz_desktop_save_files;
mod papeliz_desktop_single_files;
mod papeliz_desktop_snap_layouts;
// The assistant through the person's own AI program (Codex, Muse Code, Grok Build, OpenCode): the
// shared contract, shared ACP helpers, the runner and its process side, one driver per program,
// and Papeliz's note tool server over MCP.
mod papeliz_desktop_subscription_acp;
mod papeliz_desktop_subscription_driver_codex;
mod papeliz_desktop_subscription_driver_contract;
mod papeliz_desktop_subscription_driver_grok;
mod papeliz_desktop_subscription_driver_muse;
mod papeliz_desktop_subscription_driver_opencode;
// Public: main.rs starts the note tool server's own mode before the app.
pub mod papeliz_desktop_subscription_note_tool_server;
mod papeliz_desktop_subscription_note_tool_server_link;
mod papeliz_desktop_subscription_program_process;
mod papeliz_desktop_subscription_runner;
mod papeliz_desktop_sync_sign_in_return;
mod papeliz_desktop_system_stop_reason;
mod papeliz_desktop_vault_encryption_key_store;
mod papeliz_desktop_vault_folders;
mod papeliz_desktop_webview_permission_requests;
mod papeliz_desktop_window_minimum_size;
mod papeliz_desktop_windows;

use std::sync::Arc;

use papeliz_desktop_subscription_driver_codex::PapelizSubscriptionDriverCodex;
use papeliz_desktop_subscription_driver_contract::PapelizSubscriptionDriver;
use papeliz_desktop_subscription_driver_grok::PapelizSubscriptionDriverGrok;
use papeliz_desktop_subscription_driver_muse::PapelizSubscriptionDriverMuse;
use papeliz_desktop_subscription_driver_opencode::PapelizSubscriptionDriverOpencode;
use papeliz_desktop_subscription_runner::PapelizSubscriptionRunner;
use tauri::webview::NewWindowResponse;
use tauri::{
    AppHandle, Manager, Runtime, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent,
};
use tauri_plugin_opener::OpenerExt;

// Public only for the integration test tests/papeliz_desktop_page_file_scope.rs, which checks it against the
// fs plugin's real scope on Tauri's stand-in runtime. That runtime needs a manifest that build.rs gives
// test targets only, not the library's own test binary.
pub use papeliz_desktop_leftover_saving_files::find_papeliz_desktop_vault_leftover_saving_files_for_app;
pub use papeliz_desktop_power_safe_saves::check_papeliz_desktop_file_path_in_scope;
pub use papeliz_desktop_save_files::allow_papeliz_desktop_save_file_path_for_app;
pub use papeliz_desktop_single_files::{
    allow_papeliz_desktop_single_file_read_only, read_papeliz_desktop_single_file_entry_for_app,
    read_papeliz_desktop_single_file_text_for_app, PapelizDesktopReadOnlySingleFileAllowlist,
};
pub use papeliz_desktop_vault_folders::{
    forbid_papeliz_desktop_app_folders_in_page_file_scope,
    forbid_papeliz_desktop_updater_temp_folders_in_page_file_scope,
    PapelizDesktopUpdaterTempFoldersDenyScope,
};

// The window Papeliz opens at start; later ones are named in papeliz_desktop_windows.rs.
pub(crate) const PAPELIZ_DESKTOP_MAIN_WINDOW_LABEL: &str = "main";
// A window's title before its page sets one, and whenever the page's title is empty.
const PAPELIZ_DESKTOP_WINDOW_DEFAULT_TITLE: &str = "Papeliz";

// The built web app is served at https://tauri.localhost/app/, the same /app/ path as on papeliz.com,
// so the build needs no other base path. The https scheme is fixed for good: changing it later would
// start the app with empty settings, keys and recent vaults.
const PAPELIZ_DESKTOP_APP_HOST: &str = "tauri.localhost";
const PAPELIZ_DESKTOP_APP_START_PATH: &str = "app/";

// The first window opens at 1280 × 820, and every window shrinks to 400 × 300 at the least, the narrowest
// width the title bar is laid out for (app/web). Logical pixels, so the page gets the same CSS width at
// every display scale.
const PAPELIZ_DESKTOP_WINDOW_STARTING_INNER_WIDTH: f64 = 1280.0;
const PAPELIZ_DESKTOP_WINDOW_STARTING_INNER_HEIGHT: f64 = 820.0;
const PAPELIZ_DESKTOP_WINDOW_MINIMUM_INNER_WIDTH: f64 = 400.0;
const PAPELIZ_DESKTOP_WINDOW_MINIMUM_INNER_HEIGHT: f64 = 300.0;

// Where a window opens: the first centered at the starting size, a later one down and to the right of
// the window in front, at its size (papeliz_desktop_windows.rs).
pub(crate) enum PapelizDesktopWindowPlacement {
    Centered,
    BesideWindowInFront {
        logical_left: f64,
        logical_top: f64,
        logical_inner_width: f64,
        logical_inner_height: f64,
    },
}

pub fn run_papeliz_desktop_app() {
    tauri::Builder::default()
        // First, so a second launch (Start, the taskbar, a shortcut) opens another window of this copy
        // on the start screen instead of starting another copy. A launch with .md, .markdown or .txt files
        // (Open with) opens each in a window of its own, or brings forward the window already showing it.
        .plugin(tauri_plugin_single_instance::init(
            |app_handle, start_arguments, start_working_folder| {
                let single_file_paths =
                    papeliz_desktop_single_files::find_papeliz_desktop_single_file_arguments(
                        &start_arguments,
                        std::path::Path::new(&start_working_folder),
                    );
                if single_file_paths.is_empty() {
                    let _ = papeliz_desktop_windows::open_papeliz_desktop_new_window(app_handle);
                    return;
                }
                papeliz_desktop_single_files::open_papeliz_desktop_single_files_from_windows(
                    app_handle,
                    single_file_paths,
                    None,
                );
            },
        ))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_opener::init())
        // The running mark that notices an unclean stop, and the log on this device; saves are flushed to
        // the disk by papeliz_desktop_power_safe_saves.rs.
        .plugin(papeliz_desktop_running_mark::build_papeliz_desktop_running_mark_plugin())
        .manage(papeliz_desktop_vault_folders::PapelizDesktopPickedVaultFolders::default())
        .manage(papeliz_desktop_windows::PapelizDesktopWindowVaults::default())
        .manage(papeliz_desktop_single_files::PapelizDesktopReadOnlySingleFileAllowlist::default())
        .manage(papeliz_desktop_single_files::PapelizDesktopWindowOpenedSingleFiles::default())
        .manage(papeliz_desktop_sync_sign_in_return::PapelizDesktopSyncSignInReturnListeners::default())
        // Closing a window closes only it, after its page saved every note; the last one quits.
        .on_window_event(|window, window_event| {
            if let WindowEvent::Destroyed = window_event {
                papeliz_desktop_windows::forget_papeliz_desktop_closed_window_vault(window);
            }
        })
        .invoke_handler(tauri::generate_handler![
            papeliz_desktop_app_distribution::get_papeliz_desktop_app_distribution,
            papeliz_desktop_power_safe_saves::save_papeliz_desktop_file_whole_flushed,
            papeliz_desktop_power_safe_saves::copy_papeliz_desktop_file_flushed_command,
            papeliz_desktop_running_mark::read_papeliz_desktop_previous_run_stop,
            papeliz_desktop_device_log::append_papeliz_desktop_device_log_line,
            papeliz_desktop_device_log::read_papeliz_desktop_device_log_text,
            papeliz_desktop_leftover_saving_files::find_papeliz_desktop_vault_leftover_saving_files,
            papeliz_desktop_vault_folders::pick_papeliz_desktop_vault_folder,
            papeliz_desktop_vault_folders::remember_papeliz_desktop_vault_folder,
            papeliz_desktop_vault_folders::forget_papeliz_desktop_vault_folder,
            papeliz_desktop_vault_folders::read_papeliz_desktop_new_vault_default_parent_folder_path,
            papeliz_desktop_vault_folders::read_papeliz_desktop_vault_folder_states,
            papeliz_desktop_vault_folders::list_papeliz_desktop_folder_entries_with_stats,
            papeliz_desktop_single_files::pick_papeliz_desktop_single_file,
            papeliz_desktop_single_files::read_papeliz_desktop_single_file_entry,
            papeliz_desktop_single_files::read_papeliz_desktop_single_file_text,
            papeliz_desktop_single_files::take_papeliz_desktop_window_opened_single_file,
            papeliz_desktop_save_files::pick_papeliz_desktop_save_file_path,
            papeliz_desktop_snap_layouts::set_papeliz_desktop_maximize_button_bounds,
            papeliz_desktop_vault_encryption_key_store::remember_papeliz_desktop_vault_encryption_key,
            papeliz_desktop_vault_encryption_key_store::has_remembered_papeliz_desktop_vault_encryption_key,
            papeliz_desktop_vault_encryption_key_store::read_remembered_papeliz_desktop_vault_encryption_key,
            papeliz_desktop_vault_encryption_key_store::forget_remembered_papeliz_desktop_vault_encryption_key,
            papeliz_desktop_windows::open_papeliz_desktop_new_window_from_page,
            papeliz_desktop_windows::claim_papeliz_desktop_window_vault,
            papeliz_desktop_windows::release_papeliz_desktop_window_vault,
            papeliz_desktop_windows::bring_forward_papeliz_desktop_window_with_vault,
            papeliz_desktop_subscription_runner::read_papeliz_desktop_subscription_program_status,
            papeliz_desktop_subscription_runner::choose_papeliz_desktop_subscription_program_file_path,
            papeliz_desktop_subscription_runner::choose_papeliz_desktop_subscription_profile_folder_path,
            papeliz_desktop_subscription_runner::start_papeliz_desktop_subscription_turn,
            papeliz_desktop_subscription_runner::cancel_papeliz_desktop_subscription_turn,
            papeliz_desktop_subscription_runner::answer_papeliz_desktop_subscription_note_tool_call,
            papeliz_desktop_sync_sign_in_return::start_papeliz_desktop_sync_sign_in_return_listener,
            papeliz_desktop_sync_sign_in_return::stop_papeliz_desktop_sync_sign_in_return_listener,
        ])
        .setup(|app| {
            // The app's own folders are closed to the page first, then the remembered vault folders open.
            papeliz_desktop_vault_folders::set_up_papeliz_desktop_page_file_scope(app.handle());
            // The known programs, one driver each. A program with no driver here is "not supported yet".
            let subscription_drivers: Vec<Arc<dyn PapelizSubscriptionDriver>> = vec![
                Arc::new(PapelizSubscriptionDriverCodex),
                Arc::new(PapelizSubscriptionDriverMuse),
                Arc::new(PapelizSubscriptionDriverGrok),
                Arc::new(PapelizSubscriptionDriverOpencode),
            ];
            app.manage(PapelizSubscriptionRunner::new(
                app.handle(),
                subscription_drivers,
                Some(papeliz_desktop_subscription_note_tool_server_link::open_papeliz_note_tool_server_link),
            ));
            // The next start opens one window on the start screen, as the first start does.
            create_papeliz_desktop_window(app.handle(), PAPELIZ_DESKTOP_MAIN_WINDOW_LABEL, PapelizDesktopWindowPlacement::Centered)?;
            // Started with files (Open with, or a double-click): the first window takes the first one, and each
            // other file gets a window of its own.
            let start_arguments: Vec<String> = std::env::args().collect();
            let start_working_folder = std::env::current_dir().unwrap_or_default();
            let single_file_paths = papeliz_desktop_single_files::find_papeliz_desktop_single_file_arguments(&start_arguments, &start_working_folder);
            papeliz_desktop_single_files::open_papeliz_desktop_single_files_from_windows(app.handle(), single_file_paths, Some(PAPELIZ_DESKTOP_MAIN_WINDOW_LABEL));
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("Papeliz could not start");
}

// Every window is made here alike: its own page on the start screen, its own title, Snap Layouts on its
// maximize button (set by its page) and its own minimum size.
pub(crate) fn create_papeliz_desktop_window(
    app_handle: &AppHandle,
    window_label: &str,
    window_placement: PapelizDesktopWindowPlacement,
) -> tauri::Result<WebviewWindow> {
    let navigation_app_handle = app_handle.clone();
    let new_window_app_handle = app_handle.clone();

    let papeliz_window_builder = WebviewWindowBuilder::new(
        app_handle,
        window_label,
        WebviewUrl::App(PAPELIZ_DESKTOP_APP_START_PATH.into()),
    )
    .title(PAPELIZ_DESKTOP_WINDOW_DEFAULT_TITLE)
    .min_inner_size(
        PAPELIZ_DESKTOP_WINDOW_MINIMUM_INNER_WIDTH,
        PAPELIZ_DESKTOP_WINDOW_MINIMUM_INNER_HEIGHT,
    );
    let papeliz_window_builder = match window_placement {
        PapelizDesktopWindowPlacement::Centered => papeliz_window_builder
            .inner_size(
                PAPELIZ_DESKTOP_WINDOW_STARTING_INNER_WIDTH,
                PAPELIZ_DESKTOP_WINDOW_STARTING_INNER_HEIGHT,
            )
            .center(),
        PapelizDesktopWindowPlacement::BesideWindowInFront {
            logical_left,
            logical_top,
            logical_inner_width,
            logical_inner_height,
        } => papeliz_window_builder
            .inner_size(logical_inner_width, logical_inner_height)
            .position(logical_left, logical_top),
    };
    let papeliz_window = papeliz_window_builder
        // No Windows title bar: Papeliz's own blue bar is the title bar, with the window buttons at its
        // right end (app/web), so the note starts right below it. The shadow keeps Windows 11's outline
        // and rounded corners on the frameless window.
        .decorations(false)
        .shadow(true)
        .use_https_scheme(true)
        // The page takes files dropped from Windows itself (the Assistant's composer).
        .disable_drag_drop_handler()
        // The microphone for Papeliz's own page only; the camera, location and the rest stay refused.
        .on_permission_request(papeliz_desktop_webview_permission_requests::answer_papeliz_desktop_webview_permission_request)
        // Links that leave Papeliz open in the person's own browser, never in a Papeliz window.
        .on_navigation(move |navigation_url| {
            if is_papeliz_desktop_app_url(&navigation_app_handle, navigation_url) {
                return true;
            }
            open_url_in_system_browser(&navigation_app_handle, navigation_url);
            false
        })
        .on_new_window(move |new_window_url, _new_window_features| {
            open_url_in_system_browser(&new_window_app_handle, &new_window_url);
            NewWindowResponse::Deny
        })
        // The page names the open vault in its title ("<vault> · Papeliz"); the window takes the same title,
        // so the taskbar, Alt+Tab and Task View name the vault too.
        .on_document_title_changed(|titled_window, page_document_title| {
            let _ = titled_window.set_title(papeliz_desktop_window_title(&page_document_title));
        })
        .build()?;
    // On Windows, the minimum holds for the page, not the frameless window's invisible borders around it.
    papeliz_desktop_window_minimum_size::hold_papeliz_desktop_window_minimum_size_to_its_page(
        &papeliz_window,
    )?;
    // The recording build opens DevTools in its own window beside each window. Once closed, WebView2's
    // own F12 and Ctrl+Shift+I open it again; the app's right-click menu has no Inspect.
    #[cfg(feature = "papeliz-recording-devtools")]
    papeliz_window.open_devtools();

    Ok(papeliz_window)
}

fn is_papeliz_desktop_app_url(app_handle: &AppHandle, candidate_url: &Url) -> bool {
    match candidate_url.scheme() {
        "about" => return true,
        // A blob made by the page itself: blob:https://tauri.localhost/<id>.
        "blob" => {
            return Url::parse(candidate_url.path())
                .map(|blob_origin_url| is_papeliz_desktop_app_url(app_handle, &blob_origin_url))
                .unwrap_or(false)
        }
        _ => {}
    }

    is_papeliz_desktop_app_origin(app_handle, candidate_url)
}

// Papeliz's own page: the built app at https://tauri.localhost, or the dev server during development.
fn is_papeliz_desktop_app_origin<R: Runtime>(
    app_handle: &AppHandle<R>,
    candidate_url: &Url,
) -> bool {
    if candidate_url.scheme() == "https"
        && candidate_url.host_str() == Some(PAPELIZ_DESKTOP_APP_HOST)
    {
        return true;
    }

    // `pnpm desktop:dev` serves the web app from the Vite dev server named in tauri.conf.json.
    match &app_handle.config().build.dev_url {
        Some(development_server_url) if tauri::is_dev() => {
            candidate_url.origin() == development_server_url.origin()
        }
        _ => false,
    }
}

fn open_url_in_system_browser(app_handle: &AppHandle, external_url: &Url) {
    if matches!(external_url.scheme(), "https" | "http" | "mailto") {
        let _ = app_handle
            .opener()
            .open_url(external_url.as_str(), None::<&str>);
    }
}

fn papeliz_desktop_window_title(page_document_title: &str) -> &str {
    let trimmed_page_document_title = page_document_title.trim();
    if trimmed_page_document_title.is_empty() {
        PAPELIZ_DESKTOP_WINDOW_DEFAULT_TITLE
    } else {
        trimmed_page_document_title
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_window_takes_its_page_title_and_says_papeliz_when_it_is_empty() {
        assert_eq!(
            papeliz_desktop_window_title("Field Notes · Papeliz"),
            "Field Notes · Papeliz"
        );
        assert_eq!(papeliz_desktop_window_title("  Papeliz \n"), "Papeliz");
        assert_eq!(papeliz_desktop_window_title(""), "Papeliz");
        assert_eq!(papeliz_desktop_window_title(" \t "), "Papeliz");
    }

    #[test]
    fn the_first_window_opens_at_1280_by_820_and_every_window_shrinks_to_400_by_300() {
        let window_minimum_inner_size = (
            PAPELIZ_DESKTOP_WINDOW_MINIMUM_INNER_WIDTH,
            PAPELIZ_DESKTOP_WINDOW_MINIMUM_INNER_HEIGHT,
        );
        let window_starting_inner_size = (
            PAPELIZ_DESKTOP_WINDOW_STARTING_INNER_WIDTH,
            PAPELIZ_DESKTOP_WINDOW_STARTING_INNER_HEIGHT,
        );
        assert_eq!(window_minimum_inner_size, (400.0, 300.0));
        assert_eq!(window_starting_inner_size, (1280.0, 820.0));
    }

    fn parse_invoke_handler_command_names(lib_source_text: &str) -> Vec<String> {
        let handler_start_marker = "tauri::generate_handler![";
        let handler_body_start = lib_source_text
            .find(handler_start_marker)
            .expect("lib.rs calls tauri::generate_handler!")
            + handler_start_marker.len();
        let handler_body_end = lib_source_text[handler_body_start..]
            .find(']')
            .expect("tauri::generate_handler! closes with ]")
            + handler_body_start;
        lib_source_text[handler_body_start..handler_body_end]
            .lines()
            .map(|handler_line| {
                handler_line
                    .split("//")
                    .next()
                    .unwrap_or("")
                    .trim()
                    .trim_end_matches(',')
                    .trim()
            })
            .filter(|handler_entry| !handler_entry.is_empty())
            .map(|handler_entry| {
                handler_entry
                    .rsplit("::")
                    .next()
                    .expect("command path has a command name")
                    .to_string()
            })
            .collect()
    }

    fn parse_build_rs_manifest_command_names(build_rs_source_text: &str) -> Vec<String> {
        let manifest_start_marker = "const PAPELIZ_DESKTOP_APP_COMMANDS: &[&str] = &[";
        let manifest_body_start = build_rs_source_text
            .find(manifest_start_marker)
            .expect("build.rs defines PAPELIZ_DESKTOP_APP_COMMANDS")
            + manifest_start_marker.len();
        let manifest_body_end = build_rs_source_text[manifest_body_start..]
            .find("];")
            .expect("PAPELIZ_DESKTOP_APP_COMMANDS ends with ];")
            + manifest_body_start;
        build_rs_source_text[manifest_body_start..manifest_body_end]
            .lines()
            .map(|manifest_line| {
                manifest_line
                    .split("//")
                    .next()
                    .unwrap_or("")
                    .trim()
                    .trim_end_matches(',')
                    .trim()
            })
            .filter(|manifest_entry| !manifest_entry.is_empty())
            .map(|manifest_entry| {
                manifest_entry
                    .strip_prefix('"')
                    .and_then(|quoted_name| quoted_name.strip_suffix('"'))
                    .expect("manifest entry is a quoted command name")
                    .to_string()
            })
            .collect()
    }

    #[test]
    fn every_app_command_matches_build_manifest_and_capability_allow_list_with_zero_drift() {
        use std::collections::BTreeSet;

        let invoke_handler_commands = parse_invoke_handler_command_names(include_str!("lib.rs"));
        let manifest_commands = parse_build_rs_manifest_command_names(include_str!("../build.rs"));
        let capability_json: serde_json::Value = serde_json::from_str(include_str!(
            "../capabilities/papeliz-desktop-main-window.json"
        ))
        .expect("capability JSON parses");
        let capability_permissions = capability_json["permissions"]
            .as_array()
            .expect("capability has a permissions array");

        let capability_app_allow_permissions: Vec<String> = capability_permissions
            .iter()
            .filter_map(|permission_entry| permission_entry.as_str())
            .filter(|permission_name| {
                permission_name.starts_with("allow-") && !permission_name.contains(':')
            })
            .map(ToString::to_string)
            .collect();

        let invoke_handler_set: BTreeSet<&str> =
            invoke_handler_commands.iter().map(String::as_str).collect();
        let manifest_set: BTreeSet<&str> = manifest_commands.iter().map(String::as_str).collect();
        let capability_permission_set: BTreeSet<&str> = capability_app_allow_permissions
            .iter()
            .map(String::as_str)
            .collect();

        assert_eq!(
            invoke_handler_commands.len(),
            invoke_handler_set.len(),
            "no duplicate commands in invoke_handler"
        );
        assert_eq!(
            manifest_commands.len(),
            manifest_set.len(),
            "no duplicate commands in build.rs AppManifest"
        );
        assert_eq!(
            capability_app_allow_permissions.len(),
            capability_permission_set.len(),
            "no duplicate app allow-* permissions in capability"
        );
        assert_eq!(
            invoke_handler_set, manifest_set,
            "build.rs AppManifest commands must match lib.rs invoke_handler exactly"
        );

        let expected_capability_allow_permissions: BTreeSet<String> = invoke_handler_commands
            .iter()
            .map(|command_name| format!("allow-{}", command_name.replace('_', "-")))
            .collect();
        let actual_capability_allow_permissions: BTreeSet<String> =
            capability_app_allow_permissions.into_iter().collect();
        assert_eq!(
            actual_capability_allow_permissions, expected_capability_allow_permissions,
            "capability app allow-* permissions must match lib.rs invoke_handler commands exactly"
        );

        assert!(
            capability_permissions
                .iter()
                .any(|permission_entry| permission_entry.as_str() == Some("fs:deny-default")),
            "fs:deny-default must stay enabled in capabilities/papeliz-desktop-main-window.json"
        );

        let fs_scope_entry = capability_permissions
            .iter()
            .find(|permission_entry| permission_entry.get("identifier").and_then(|id| id.as_str()) == Some("fs:scope"))
            .expect("fs:scope deny entry must be present in capabilities/papeliz-desktop-main-window.json");
        assert!(
            fs_scope_entry.get("allow").is_none(),
            "fs:scope in capability must never statically allow paths"
        );
        let denied_scope_patterns: BTreeSet<&str> = fs_scope_entry
            .get("deny")
            .and_then(|deny_value| deny_value.as_array())
            .expect("fs:scope has a deny array")
            .iter()
            .map(|deny_entry| deny_entry.as_str().expect("deny entry is a string"))
            .collect();
        for updater_pattern in
            papeliz_desktop_vault_folders::PAPELIZ_DESKTOP_UPDATER_TEMP_FOLDER_GLOB_PATTERNS
        {
            let folder_pattern = format!("$TEMP/{updater_pattern}");
            let recursive_pattern = format!("$TEMP/{updater_pattern}/**");
            assert!(
                denied_scope_patterns.contains(folder_pattern.as_str()),
                "missing capability fs:scope deny entry {folder_pattern}"
            );
            assert!(
                denied_scope_patterns.contains(recursive_pattern.as_str()),
                "missing capability fs:scope deny entry {recursive_pattern}"
            );
        }
    }
}
