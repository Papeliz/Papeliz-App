fn main() {
    tauri_build::build();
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
