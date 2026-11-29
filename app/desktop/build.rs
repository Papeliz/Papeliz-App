// Every Tauri app command exposed to Papeliz windows (`src/lib.rs` invoke_handler).
// Listing them in `AppManifest` generates `allow-<command>` / `deny-<command>` permissions and
// enforces at build and run time that every window capability allows each command explicitly.
const PAPELIZ_DESKTOP_APP_COMMANDS: &[&str] = &[
    "get_papeliz_desktop_app_distribution",
    "save_papeliz_desktop_file_whole_flushed",
    "copy_papeliz_desktop_file_flushed_command",
    "read_papeliz_desktop_previous_run_stop",
    "append_papeliz_desktop_device_log_line",
    "read_papeliz_desktop_device_log_text",
    "find_papeliz_desktop_vault_leftover_saving_files",
    "pick_papeliz_desktop_vault_folder",
    "remember_papeliz_desktop_vault_folder",
    "forget_papeliz_desktop_vault_folder",
    "read_papeliz_desktop_new_vault_default_parent_folder_path",
    "read_papeliz_desktop_vault_folder_states",
    "list_papeliz_desktop_folder_entries_with_stats",
    "pick_papeliz_desktop_single_file",
    "read_papeliz_desktop_single_file_entry",
    "read_papeliz_desktop_single_file_text",
    "take_papeliz_desktop_window_opened_single_file",
    "pick_papeliz_desktop_save_file_path",
    "set_papeliz_desktop_maximize_button_bounds",
    "remember_papeliz_desktop_vault_encryption_key",
    "has_remembered_papeliz_desktop_vault_encryption_key",
    "read_remembered_papeliz_desktop_vault_encryption_key",
    "forget_remembered_papeliz_desktop_vault_encryption_key",
    "open_papeliz_desktop_new_window_from_page",
    "claim_papeliz_desktop_window_vault",
    "release_papeliz_desktop_window_vault",
    "bring_forward_papeliz_desktop_window_with_vault",
    "read_papeliz_desktop_subscription_program_status",
    "choose_papeliz_desktop_subscription_program_file_path",
    "choose_papeliz_desktop_subscription_profile_folder_path",
    "start_papeliz_desktop_subscription_turn",
    "cancel_papeliz_desktop_subscription_turn",
    "answer_papeliz_desktop_subscription_note_tool_call",
    "start_papeliz_desktop_sync_sign_in_return_listener",
    "stop_papeliz_desktop_sync_sign_in_return_listener",
];

fn main() {
    tauri_build::try_build(
        tauri_build::Attributes::new()
            .app_manifest(tauri_build::AppManifest::new().commands(PAPELIZ_DESKTOP_APP_COMMANDS)),
    )
    .expect("failed to run tauri-build");
    link_papeliz_desktop_common_controls_manifest_into_test_binaries();
}

// The same Common Controls v6 dependency tauri_build gives the app's own binary, for test binaries. A test
// that starts Tauri's stand-in app (`tauri::test::mock_app`) links code that needs version 6, and Windows
// won't load a binary that asks for it without this manifest. Cargo passes these flags to integration test
// targets only: the app's binary and the library are linked as before.
fn link_papeliz_desktop_common_controls_manifest_into_test_binaries() {
    let is_windows_msvc_target = std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("windows")
        && std::env::var("CARGO_CFG_TARGET_ENV").as_deref() == Ok("msvc");
    if !is_windows_msvc_target {
        return;
    }
    let build_output_folder_path = std::path::PathBuf::from(
        std::env::var("OUT_DIR").expect("Cargo sets OUT_DIR for a build script"),
    );
    let test_binaries_manifest_file_path =
        build_output_folder_path.join("papeliz-desktop-test-binaries.manifest");
    std::fs::write(
        &test_binaries_manifest_file_path,
        PAPELIZ_DESKTOP_TEST_BINARIES_MANIFEST_TEXT,
    )
    .expect("the test binaries' manifest could be written to OUT_DIR");
    println!("cargo:rustc-link-arg-tests=/MANIFEST:EMBED");
    println!(
        "cargo:rustc-link-arg-tests=/MANIFESTINPUT:{}",
        test_binaries_manifest_file_path.display()
    );
}

const PAPELIZ_DESKTOP_TEST_BINARIES_MANIFEST_TEXT: &str = r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<assembly xmlns="urn:schemas-microsoft-com:asm.v1" manifestVersion="1.0">
  <dependency>
    <dependentAssembly>
      <assemblyIdentity
        type="win32"
        name="Microsoft.Windows.Common-Controls"
        version="6.0.0.0"
        processorArchitecture="*"
        publicKeyToken="6595b64144ccf1df"
        language="*"
      />
    </dependentAssembly>
  </dependency>
</assembly>
"#;
