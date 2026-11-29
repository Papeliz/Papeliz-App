// Papeliz for Android and iOS: the Papeliz web app (app/web) in one full-screen web view (Android's
// WebView, iOS's WKWebView). The page reaches only the commands its capability file allows
// (capabilities/papeliz-mobile-main-window.json).

mod papeliz_mobile_export_file_save;
mod papeliz_mobile_power_safe_saves;
mod papeliz_mobile_webview_permission_requests;

use papeliz_mobile_webview_permission_requests::PapelizMobileShownPage;
use tauri::webview::PageLoadEvent;
use tauri::{AppHandle, Runtime, Url, WebviewUrl, WebviewWindowBuilder};
use tauri_plugin_opener::OpenerExt;

const PAPELIZ_MOBILE_MAIN_WINDOW_LABEL: &str = "main";

// The built web app is served at https://tauri.localhost/app/, the same /app/ path as on papeliz.com
// and in the desktop app, so the build needs no other base path. The https scheme is fixed for good:
// changing it later would start the app with empty settings, keys and recent vaults.
const PAPELIZ_MOBILE_APP_HOST: &str = "tauri.localhost";
const PAPELIZ_MOBILE_APP_START_PATH: &str = "app/";

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run_papeliz_mobile_app() {
    tauri::Builder::default()
        // App Storage: the page reads and manages its vaults inside the app's own data folder,
        // which the capability file and mobile power-safe save commands scope strictly to Vaults.
        .plugin(tauri_plugin_fs::init())
        // The new-version check reads Papeliz's release version files on GitHub from here, since GitHub
        // sends the page no cross-site header; the capability file allows only those addresses.
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_opener::init())
        // Android's own save screen for exports and backups. The page reaches none of the plugin's
        // commands, only Papeliz's own save command below.
        .plugin(tauri_plugin_android_fs::init())
        .invoke_handler(tauri::generate_handler![
            papeliz_mobile_export_file_save::save_papeliz_mobile_export_file,
            papeliz_mobile_power_safe_saves::write_papeliz_mobile_vault_file_whole,
            papeliz_mobile_power_safe_saves::rename_papeliz_mobile_vault_entry_no_overwrite,
            papeliz_mobile_power_safe_saves::copy_papeliz_mobile_vault_entry_no_overwrite
        ])
        .setup(|app| {
            create_papeliz_mobile_main_window(app.handle())?;
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("Papeliz could not start");
}

fn create_papeliz_mobile_main_window(app_handle: &AppHandle) -> tauri::Result<()> {
    let navigation_app_handle = app_handle.clone();
    let permission_app_handle = app_handle.clone();
    let papeliz_mobile_shown_page = PapelizMobileShownPage::default();
    let page_load_shown_page = papeliz_mobile_shown_page.clone();

    WebviewWindowBuilder::new(
        app_handle,
        PAPELIZ_MOBILE_MAIN_WINDOW_LABEL,
        WebviewUrl::App(PAPELIZ_MOBILE_APP_START_PATH.into()),
    )
    .use_https_scheme(true)
    .on_page_load(move |_webview_window, page_load_payload| {
        if page_load_payload.event() == PageLoadEvent::Started {
            page_load_shown_page.remember_shown_page_url(page_load_payload.url());
        }
    })
    // The microphone for Papeliz's own page only; the camera, location and the rest stay refused.
    // The phone still asks the person once, the first time.
    .on_permission_request(move |_requesting_webview, requested_permission_kind| {
        papeliz_mobile_webview_permission_requests::answer_papeliz_mobile_webview_permission_request(
            &permission_app_handle,
            &papeliz_mobile_shown_page,
            requested_permission_kind,
        )
    })
    // Links that leave Papeliz open in the phone's own browser, never inside Papeliz.
    .on_navigation(move |navigation_url| {
        if is_papeliz_mobile_app_url(&navigation_app_handle, navigation_url) {
            return true;
        }
        open_url_in_system_browser(&navigation_app_handle, navigation_url);
        false
    })
    .build()?;

    Ok(())
}

fn is_papeliz_mobile_app_url<R: Runtime>(app_handle: &AppHandle<R>, candidate_url: &Url) -> bool {
    is_papeliz_mobile_allowed_navigation_url(
        candidate_url,
        app_handle.config().build.dev_url.as_ref(),
        tauri::is_dev(),
    )
}

// Top-level navigation stays strictly on Papeliz's own origin or exact `about:blank`. Other
// `about:*` documents and top-level `blob:` navigations are rejected.
fn is_papeliz_mobile_allowed_navigation_url(
    candidate_url: &Url,
    development_server_url: Option<&Url>,
    is_dev_build: bool,
) -> bool {
    if candidate_url.as_str() == "about:blank" {
        return true;
    }
    is_papeliz_mobile_app_origin_for_config(candidate_url, development_server_url, is_dev_build)
}

// Papeliz's own page: the built app at https://tauri.localhost, or the dev server during development.
fn is_papeliz_mobile_app_origin<R: Runtime>(
    app_handle: &AppHandle<R>,
    candidate_url: &Url,
) -> bool {
    is_papeliz_mobile_app_origin_for_config(
        candidate_url,
        app_handle.config().build.dev_url.as_ref(),
        tauri::is_dev(),
    )
}

fn is_papeliz_mobile_app_origin_for_config(
    candidate_url: &Url,
    development_server_url: Option<&Url>,
    is_dev_build: bool,
) -> bool {
    if is_papeliz_mobile_built_app_origin(candidate_url) {
        return true;
    }

    // `pnpm mobile:android:dev` serves the web app from the Vite dev server named in tauri.conf.json.
    match development_server_url {
        Some(development_server_url) if is_dev_build => {
            candidate_url.origin() == development_server_url.origin()
        }
        _ => false,
    }
}

fn is_papeliz_mobile_built_app_origin(candidate_url: &Url) -> bool {
    candidate_url.scheme() == "https" && candidate_url.host_str() == Some(PAPELIZ_MOBILE_APP_HOST)
}

fn open_url_in_system_browser<R: Runtime>(app_handle: &AppHandle<R>, external_url: &Url) {
    if matches!(external_url.scheme(), "https" | "http" | "mailto") {
        let _ = app_handle
            .opener()
            .open_url(external_url.as_str(), None::<&str>);
    }
}

#[cfg(test)]
mod tests {
    use std::collections::BTreeSet;
    use std::path::Path;

    use super::*;

    fn strip_rust_line_comments(rust_source_slice: &str) -> String {
        rust_source_slice
            .lines()
            .map(|source_line| source_line.split("//").next().unwrap_or(""))
            .collect::<Vec<&str>>()
            .join("\n")
    }

    fn parse_papeliz_mobile_invoke_handler_command_names(
        mobile_lib_source_text: &str,
    ) -> Vec<String> {
        let handler_start_marker = "tauri::generate_handler![";
        let handler_body_start = mobile_lib_source_text
            .find(handler_start_marker)
            .expect("lib.rs calls tauri::generate_handler!")
            + handler_start_marker.len();
        let handler_body_end = mobile_lib_source_text[handler_body_start..]
            .find(']')
            .expect("tauri::generate_handler! closes with ]")
            + handler_body_start;
        strip_rust_line_comments(&mobile_lib_source_text[handler_body_start..handler_body_end])
            .split(',')
            .map(str::trim)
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

    fn parse_papeliz_mobile_build_rs_manifest_command_names(
        mobile_build_rs_source_text: &str,
    ) -> Vec<String> {
        let manifest_start_marker = "const PAPELIZ_MOBILE_APP_COMMANDS: &[&str] = &[";
        let manifest_body_start = mobile_build_rs_source_text
            .find(manifest_start_marker)
            .expect("build.rs defines PAPELIZ_MOBILE_APP_COMMANDS")
            + manifest_start_marker.len();
        let manifest_body_end = mobile_build_rs_source_text[manifest_body_start..]
            .find("];")
            .expect("PAPELIZ_MOBILE_APP_COMMANDS ends with ];")
            + manifest_body_start;
        strip_rust_line_comments(
            &mobile_build_rs_source_text[manifest_body_start..manifest_body_end],
        )
        .split(',')
        .map(str::trim)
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

    fn read_papeliz_mobile_main_window_capability_permissions() -> Vec<serde_json::Value> {
        let mobile_capability_json: serde_json::Value = serde_json::from_str(include_str!(
            "../capabilities/papeliz-mobile-main-window.json"
        ))
        .expect("mobile capability JSON parses");
        mobile_capability_json["permissions"]
            .as_array()
            .expect("mobile capability has a permissions array")
            .clone()
    }

    fn extract_papeliz_mobile_capability_permission_identifier(
        permission_entry: &serde_json::Value,
    ) -> Option<&str> {
        permission_entry.as_str().or_else(|| {
            permission_entry
                .get("identifier")
                .and_then(|permission_identifier| permission_identifier.as_str())
        })
    }

    fn extract_js_string_array_literals(
        js_source_text: &str,
        variable_declaration_marker: &str,
    ) -> Vec<String> {
        let declaration_start = js_source_text
            .find(variable_declaration_marker)
            .expect("canonical CSP module declares expected array");
        let array_open_offset = js_source_text[declaration_start..]
            .find('[')
            .expect("array opens with [")
            + declaration_start
            + 1;
        let array_close_offset = js_source_text[array_open_offset..]
            .find(']')
            .expect("array closes with ]")
            + array_open_offset;
        let mut parsed_entries = Vec::new();
        let mut entry_chars = js_source_text[array_open_offset..array_close_offset]
            .chars()
            .peekable();
        while let Some(current_char) = entry_chars.next() {
            if current_char == '"' || current_char == '\'' {
                let quote_delimiter = current_char;
                let mut literal_text = String::new();
                for inner_char in entry_chars.by_ref() {
                    if inner_char == quote_delimiter {
                        break;
                    }
                    literal_text.push(inner_char);
                }
                parsed_entries.push(literal_text);
            }
        }
        parsed_entries
    }

    fn extract_xml_section<'a>(xml_text: &'a str, section_tag_name: &str) -> &'a str {
        let open_tag = format!("<{section_tag_name}>");
        let close_tag = format!("</{section_tag_name}>");
        let section_start = xml_text
            .find(&open_tag)
            .unwrap_or_else(|| panic!("XML contains {open_tag}"))
            + open_tag.len();
        let section_end = xml_text[section_start..]
            .find(&close_tag)
            .unwrap_or_else(|| panic!("XML contains {close_tag}"))
            + section_start;
        &xml_text[section_start..section_end]
    }

    #[test]
    fn every_papeliz_mobile_app_command_matches_build_manifest_and_capability_allow_list() {
        let mobile_lib_source_text = include_str!("lib.rs");
        let mobile_build_rs_source_text = include_str!("../build.rs");
        let mobile_invoke_handler_commands =
            parse_papeliz_mobile_invoke_handler_command_names(mobile_lib_source_text);
        let mobile_manifest_commands =
            parse_papeliz_mobile_build_rs_manifest_command_names(mobile_build_rs_source_text);
        let mobile_capability_permissions =
            read_papeliz_mobile_main_window_capability_permissions();

        assert!(
            mobile_build_rs_source_text.contains(".commands(PAPELIZ_MOBILE_APP_COMMANDS)"),
            "build.rs must pass PAPELIZ_MOBILE_APP_COMMANDS to AppManifest::commands"
        );
        assert!(
            !mobile_invoke_handler_commands.is_empty(),
            "lib.rs invoke_handler must register at least one mobile app command"
        );

        let mobile_capability_app_allow_permissions: Vec<String> = mobile_capability_permissions
            .iter()
            .filter_map(extract_papeliz_mobile_capability_permission_identifier)
            .filter(|permission_name| {
                permission_name.starts_with("allow-") && !permission_name.contains(':')
            })
            .map(ToString::to_string)
            .collect();

        let mobile_invoke_handler_set: BTreeSet<&str> = mobile_invoke_handler_commands
            .iter()
            .map(String::as_str)
            .collect();
        let mobile_manifest_set: BTreeSet<&str> = mobile_manifest_commands
            .iter()
            .map(String::as_str)
            .collect();
        let mobile_capability_permission_set: BTreeSet<&str> =
            mobile_capability_app_allow_permissions
                .iter()
                .map(String::as_str)
                .collect();

        assert_eq!(
            mobile_invoke_handler_commands.len(),
            mobile_invoke_handler_set.len(),
            "no duplicate commands in mobile lib.rs invoke_handler"
        );
        assert_eq!(
            mobile_manifest_commands.len(),
            mobile_manifest_set.len(),
            "no duplicate commands in mobile build.rs AppManifest"
        );
        assert_eq!(
            mobile_capability_app_allow_permissions.len(),
            mobile_capability_permission_set.len(),
            "no duplicate app allow-* permissions in mobile capability"
        );
        assert_eq!(
            mobile_invoke_handler_set, mobile_manifest_set,
            "mobile build.rs AppManifest commands must match lib.rs invoke_handler exactly"
        );

        let expected_mobile_capability_allow_permissions: BTreeSet<String> =
            mobile_invoke_handler_commands
                .iter()
                .map(|command_name| format!("allow-{}", command_name.replace('_', "-")))
                .collect();
        let actual_mobile_capability_allow_permissions: BTreeSet<String> =
            mobile_capability_app_allow_permissions
                .into_iter()
                .collect();
        assert_eq!(
            actual_mobile_capability_allow_permissions,
            expected_mobile_capability_allow_permissions,
            "mobile capability app allow-* permissions must match lib.rs invoke_handler commands exactly"
        );
    }

    #[test]
    fn papeliz_mobile_main_window_capability_restricts_fs_scope_and_http_urls() {
        let mobile_capability_permissions =
            read_papeliz_mobile_main_window_capability_permissions();

        assert!(
            mobile_capability_permissions
                .iter()
                .any(|permission_entry| permission_entry.as_str() == Some("fs:deny-default")),
            "fs:deny-default must stay enabled in capabilities/papeliz-mobile-main-window.json"
        );
        assert!(
            !mobile_capability_permissions
                .iter()
                .filter_map(extract_papeliz_mobile_capability_permission_identifier)
                .any(|permission_name| permission_name == "fs:default"),
            "fs:default must never be enabled in capabilities/papeliz-mobile-main-window.json"
        );

        let mobile_fs_scope_entries: Vec<&serde_json::Value> = mobile_capability_permissions
            .iter()
            .filter(|permission_entry| {
                extract_papeliz_mobile_capability_permission_identifier(permission_entry)
                    == Some("fs:scope")
            })
            .collect();
        assert_eq!(
            mobile_fs_scope_entries.len(),
            1,
            "capabilities/papeliz-mobile-main-window.json must have exactly one fs:scope entry"
        );

        for permission_entry in &mobile_capability_permissions {
            let Some(permission_identifier) =
                extract_papeliz_mobile_capability_permission_identifier(permission_entry)
            else {
                continue;
            };
            if permission_identifier.starts_with("fs:") && permission_identifier != "fs:scope" {
                assert!(
                    permission_entry.get("allow").is_none(),
                    "only fs:scope may declare allowed filesystem paths, found allow on {permission_identifier}"
                );
            }
        }

        let mobile_fs_scope_allowed_paths: Vec<&str> = mobile_fs_scope_entries[0]
            .get("allow")
            .and_then(|allow_value| allow_value.as_array())
            .expect("fs:scope must declare an allow array")
            .iter()
            .map(|allow_entry| {
                allow_entry
                    .as_str()
                    .or_else(|| {
                        allow_entry
                            .get("path")
                            .and_then(|path_value| path_value.as_str())
                    })
                    .expect("fs:scope allow entry must declare a path string")
            })
            .collect();
        let mobile_fs_scope_allowed_path_set: BTreeSet<&str> =
            mobile_fs_scope_allowed_paths.iter().copied().collect();
        assert_eq!(
            mobile_fs_scope_allowed_paths.len(),
            mobile_fs_scope_allowed_path_set.len(),
            "fs:scope allow list must not contain duplicate paths"
        );
        let expected_mobile_fs_scope_allowed_paths: BTreeSet<&str> =
            BTreeSet::from(["$APPDATA/Vaults", "$APPDATA/Vaults/**"]);
        assert_eq!(
            mobile_fs_scope_allowed_path_set, expected_mobile_fs_scope_allowed_paths,
            "fs:scope must allow only $APPDATA/Vaults and $APPDATA/Vaults/**"
        );

        let mobile_http_entries: Vec<&serde_json::Value> = mobile_capability_permissions
            .iter()
            .filter(|permission_entry| {
                extract_papeliz_mobile_capability_permission_identifier(permission_entry)
                    .is_some_and(|permission_name| permission_name.starts_with("http:"))
            })
            .collect();
        assert!(
            !mobile_http_entries.is_empty(),
            "capabilities/papeliz-mobile-main-window.json must declare its scoped http:default entry"
        );

        let mut mobile_http_allowed_urls: Vec<&str> = Vec::new();
        for http_permission_entry in mobile_http_entries {
            let http_allow_entries = http_permission_entry
                .get("allow")
                .and_then(|allow_value| allow_value.as_array())
                .expect("every http:* permission entry must have an explicit URL allow list");
            for http_allow_entry in http_allow_entries {
                let allowed_http_url = http_allow_entry
                    .as_str()
                    .or_else(|| {
                        http_allow_entry
                            .get("url")
                            .and_then(|url_value| url_value.as_str())
                    })
                    .expect("http allow entry must declare a url string");
                mobile_http_allowed_urls.push(allowed_http_url);
            }
        }

        let mobile_http_allowed_url_set: BTreeSet<&str> =
            mobile_http_allowed_urls.iter().copied().collect();
        assert_eq!(
            mobile_http_allowed_urls.len(),
            mobile_http_allowed_url_set.len(),
            "http allow list must not contain duplicate URLs"
        );
        let expected_mobile_github_release_http_urls: BTreeSet<&str> = BTreeSet::from([
            "https://github.com/Papeliz/Papeliz-App/releases/*",
            "https://release-assets.githubusercontent.com/*",
        ]);
        assert_eq!(
            mobile_http_allowed_url_set,
            expected_mobile_github_release_http_urls,
            "http permissions must allow only Papeliz's GitHub release endpoints with zero other wildcard URLs"
        );
    }

    #[test]
    fn papeliz_mobile_main_window_capability_scopes_opener_to_web_and_mailto_urls() {
        let mobile_capability_permissions =
            read_papeliz_mobile_main_window_capability_permissions();

        let opener_entries: Vec<&serde_json::Value> = mobile_capability_permissions
            .iter()
            .filter(|permission_entry| {
                extract_papeliz_mobile_capability_permission_identifier(permission_entry)
                    .is_some_and(|permission_name| permission_name.starts_with("opener:"))
            })
            .collect();
        assert_eq!(
            opener_entries.len(),
            1,
            "mobile capability must declare exactly one scoped opener:allow-open-url entry"
        );
        assert_eq!(
            extract_papeliz_mobile_capability_permission_identifier(opener_entries[0]),
            Some("opener:allow-open-url"),
            "mobile capability must not enable opener:default, opener:allow-default-urls, opener:allow-reveal-item-in-dir, or opener:allow-open-path"
        );

        let opener_allow_entries = opener_entries[0]
            .get("allow")
            .and_then(|allow_value| allow_value.as_array())
            .expect("opener:allow-open-url must declare an explicit allow array");
        let mut allowed_opener_urls: Vec<&str> = Vec::new();
        for opener_allow_entry in opener_allow_entries {
            assert!(
                opener_allow_entry.get("path").is_none(),
                "opener:allow-open-url must not allow filesystem paths"
            );
            assert!(
                opener_allow_entry.get("app").is_none(),
                "opener:allow-open-url must open only in the default application"
            );
            let allowed_url_pattern = opener_allow_entry
                .get("url")
                .and_then(|url_value| url_value.as_str())
                .expect("opener allow entry must declare a url glob pattern");
            allowed_opener_urls.push(allowed_url_pattern);
        }

        let allowed_opener_url_set: BTreeSet<&str> = allowed_opener_urls.iter().copied().collect();
        assert_eq!(
            allowed_opener_urls.len(),
            allowed_opener_url_set.len(),
            "opener allow list must not contain duplicate URL patterns"
        );
        let expected_opener_url_patterns: BTreeSet<&str> =
            BTreeSet::from(["https://*", "http://*", "mailto:*"]);
        assert_eq!(
            allowed_opener_url_set, expected_opener_url_patterns,
            "opener:allow-open-url must permit only https://*, http://*, and mailto:* (never tel:*)"
        );
    }

    #[test]
    fn android_manifest_disables_backup_and_excludes_all_extraction_domains() {
        let android_manifest_xml = include_str!("../gen/android/app/src/main/AndroidManifest.xml");
        let application_open_start = android_manifest_xml
            .find("<application")
            .expect("AndroidManifest.xml has an <application> element");
        let application_open_end = android_manifest_xml[application_open_start..]
            .find('>')
            .expect("<application> opening tag closes with >")
            + application_open_start;
        let application_open_tag =
            &android_manifest_xml[application_open_start..=application_open_end];

        assert!(
            application_open_tag.contains(r#"android:allowBackup="false""#),
            "AndroidManifest.xml must keep android:allowBackup=\"false\""
        );
        assert!(
            !application_open_tag.contains(r#"android:allowBackup="true""#),
            "AndroidManifest.xml must never enable android:allowBackup=\"true\""
        );
        assert!(
            application_open_tag
                .contains(r#"android:dataExtractionRules="@xml/data_extraction_rules""#),
            "AndroidManifest.xml must reference @xml/data_extraction_rules"
        );
        assert!(
            application_open_tag.contains(r#"android:fullBackupContent="@xml/backup_rules""#),
            "AndroidManifest.xml must reference @xml/backup_rules"
        );

        let data_extraction_rules_xml =
            include_str!("../gen/android/app/src/main/res/xml/data_extraction_rules.xml");
        let cloud_backup_section = extract_xml_section(data_extraction_rules_xml, "cloud-backup");
        let device_transfer_section =
            extract_xml_section(data_extraction_rules_xml, "device-transfer");
        let backup_rules_xml = include_str!("../gen/android/app/src/main/res/xml/backup_rules.xml");
        let full_backup_content_section =
            extract_xml_section(backup_rules_xml, "full-backup-content");

        for required_domain in ["root", "file", "database", "sharedpref"] {
            let expected_exclude_rule =
                format!(r#"<exclude domain="{required_domain}" path="." />"#);
            assert!(
                cloud_backup_section.contains(&expected_exclude_rule),
                "data_extraction_rules.xml <cloud-backup> must exclude domain {required_domain}"
            );
            assert!(
                device_transfer_section.contains(&expected_exclude_rule),
                "data_extraction_rules.xml <device-transfer> must exclude domain {required_domain}"
            );
            assert!(
                full_backup_content_section.contains(&expected_exclude_rule),
                "backup_rules.xml <full-backup-content> must exclude domain {required_domain}"
            );
        }
    }

    #[test]
    fn papeliz_mobile_tauri_config_embeds_production_csp_matching_canonical_policy() {
        let mobile_tauri_config_json: serde_json::Value =
            serde_json::from_str(include_str!("../tauri.conf.json"))
                .expect("app/mobile/tauri.conf.json parses as JSON");
        let configured_mobile_csp = mobile_tauri_config_json["app"]["security"]["csp"]
            .as_str()
            .expect("app/mobile/tauri.conf.json must set a non-null string app.security.csp");
        assert!(
            !configured_mobile_csp.trim().is_empty(),
            "app/mobile/tauri.conf.json app.security.csp must not be empty"
        );

        let canonical_csp_module_source =
            include_str!("../../../build_tools/webapp/papeliz-webapp-content-security-policy.mjs");
        let webapp_directives = extract_js_string_array_literals(
            canonical_csp_module_source,
            "export const papelizWebappContentSecurityPolicyDirectives",
        );
        let tauri_ipc_connect_sources = extract_js_string_array_literals(
            canonical_csp_module_source,
            "const papelizDesktopTauriIpcConnectSources",
        );
        let expected_mobile_csp = webapp_directives
            .into_iter()
            .map(|policy_directive| {
                if policy_directive.starts_with("connect-src ") {
                    format!("{policy_directive} {}", tauri_ipc_connect_sources.join(" "))
                } else {
                    policy_directive
                }
            })
            .collect::<Vec<String>>()
            .join("; ");

        assert_eq!(
            configured_mobile_csp, expected_mobile_csp,
            "app/mobile/tauri.conf.json app.security.csp must match build_tools/webapp/papeliz-webapp-content-security-policy.mjs"
        );

        let generated_mobile_config_path =
            Path::new(env!("CARGO_MANIFEST_DIR")).join("papeliz-mobile-tauri-generated.conf.json");
        if generated_mobile_config_path.exists() {
            let generated_config_text = std::fs::read_to_string(&generated_mobile_config_path)
                .expect("generated mobile Tauri config reads");
            let generated_config_json: serde_json::Value =
                serde_json::from_str(&generated_config_text)
                    .expect("generated mobile Tauri config parses as JSON");
            assert_eq!(
                generated_config_json["app"]["security"]["csp"].as_str(),
                Some(configured_mobile_csp),
                "app/mobile/tauri.conf.json app.security.csp must match papeliz-mobile-tauri-generated.conf.json"
            );
        }
    }

    #[test]
    fn mobile_navigation_guard_restricts_about_blank_and_blocks_blob_urls() {
        let dev_server_url = Url::parse("http://127.0.0.1:14208/").unwrap();

        assert!(is_papeliz_mobile_allowed_navigation_url(
            &Url::parse("about:blank").unwrap(),
            None,
            false,
        ));
        assert!(is_papeliz_mobile_allowed_navigation_url(
            &Url::parse("https://tauri.localhost/app/").unwrap(),
            None,
            false,
        ));
        assert!(is_papeliz_mobile_allowed_navigation_url(
            &Url::parse("http://127.0.0.1:14208/app/").unwrap(),
            Some(&dev_server_url),
            true,
        ));

        let rejected_navigation_urls = [
            "about:srcdoc",
            "about:settings",
            "about:blank#fragment",
            "about:blank?query=1",
            "blob:about:blank",
            "blob:blob:https://tauri.localhost/x",
            "blob:https://tauri.localhost/x",
            "blob:https://evil.example/x",
            "http://tauri.localhost/app/",
            "https://evil.example/app/",
            "http://127.0.0.1:14208/app/",
            "javascript:alert(1)",
            "file:///etc/passwd",
            "data:text/html,<h1>Papeliz</h1>",
        ];
        for rejected_url_text in rejected_navigation_urls {
            let rejected_url = Url::parse(rejected_url_text).unwrap();
            assert!(
                !is_papeliz_mobile_allowed_navigation_url(
                    &rejected_url,
                    Some(&dev_server_url),
                    false,
                ),
                "expected mobile navigation guard to reject {rejected_url_text} in release builds"
            );
        }
        assert!(!is_papeliz_mobile_allowed_navigation_url(
            &Url::parse("blob:https://tauri.localhost/x").unwrap(),
            Some(&dev_server_url),
            true,
        ));
    }

    #[test]
    fn the_built_app_is_papeliz_own_page_only_over_https() {
        let allowed_mobile_built_app_urls = [
            "https://tauri.localhost/",
            "https://tauri.localhost/app/",
            "https://tauri.localhost/app/notes/welcome.md",
        ];
        for allowed_url_text in allowed_mobile_built_app_urls {
            let allowed_url = Url::parse(allowed_url_text).unwrap();
            assert!(
                is_papeliz_mobile_built_app_origin(&allowed_url),
                "expected built app origin to accept {allowed_url_text}"
            );
        }

        let rejected_mobile_built_app_urls = [
            "http://tauri.localhost",
            "http://tauri.localhost/app/",
            "https://evil.example",
            "https://evil.example/app/",
            "https://tauri.localhost.evil.example/app/",
            "javascript:alert(1)",
            "file:///etc/passwd",
            "file://tauri.localhost/app/",
            "data:text/html,<h1>Papeliz</h1>",
        ];
        for rejected_url_text in rejected_mobile_built_app_urls {
            let rejected_url = Url::parse(rejected_url_text).unwrap();
            assert!(
                !is_papeliz_mobile_built_app_origin(&rejected_url),
                "expected built app origin to reject {rejected_url_text}"
            );
        }
    }
}
