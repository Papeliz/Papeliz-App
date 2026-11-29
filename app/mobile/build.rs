// Every Tauri app command exposed to Papeliz mobile windows (`src/lib.rs` invoke_handler).
// Listing them in `AppManifest` generates `allow-<command>` / `deny-<command>` permissions and
// enforces at build and run time that every window capability allows each command explicitly.
const PAPELIZ_MOBILE_APP_COMMANDS: &[&str] = &[
    "save_papeliz_mobile_export_file",
    "write_papeliz_mobile_vault_file_whole",
    "rename_papeliz_mobile_vault_entry_no_overwrite",
    "copy_papeliz_mobile_vault_entry_no_overwrite",
];

fn main() {
    tauri_build::try_build(
        tauri_build::Attributes::new()
            .app_manifest(tauri_build::AppManifest::new().commands(PAPELIZ_MOBILE_APP_COMMANDS)),
    )
    .expect("failed to run tauri-build");
}
