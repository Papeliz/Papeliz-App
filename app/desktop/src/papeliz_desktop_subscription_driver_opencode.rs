// OpenCode's driver: `opencode acp --pure --port 0 --hostname 127.0.0.1`, speaking the Agent Client
// Protocol (ACP) over newline-delimited JSON-RPC 2.0 on stdin and stdout. A driver is protocol only
// (papeliz_desktop_subscription_driver_contract.rs): the runner owns the process, its working
// folder, the stdio lines, the timing, and the stopping.
//
// Every start isolates OpenCode for a single Papeliz chat, whatever the person's own OpenCode
// settings say:
// - Loopback HTTP server lock: OpenCode 1.18 starts an internal loopback HTTP server on 127.0.0.1
//   even in ACP mode. Every launch binds strictly to 127.0.0.1 with `--port 0` (ephemeral fallback
//   when 4096 is busy) and sets a fresh 32-byte OS CSPRNG hex `OPENCODE_SERVER_PASSWORD` with
//   `OPENCODE_SERVER_USERNAME=papeliz`, so every unauthenticated local HTTP or cross-origin request
//   fails with HTTP 401.
// - `--pure` plus `OPENCODE_DISABLE_*` environment variables disable external plugins, auto-updates,
//   external skill packs, Claude Code compatibility loading, and project configuration discovery.
// - `OPENCODE_CONFIG_CONTENT` turns off auto-updates, session sharing, snapshots, and instruction
//   lists, sets `"permission": { "*": "deny" }` (allowing only Papeliz's canonical MCP note tools
//   when note tools are attached), and disables every user-configured MCP server read in memory from
//   `opencode debug config --pure`.
// - `clientCapabilities` advertises `{ fs: { readTextFile: false, writeTextFile: false }, terminal: false }`,
//   and any `session/request_permission`, `tool_call`, `fs/*`, or `terminal/*` message for anything
//   outside this turn's canonical Papeliz MCP note tools is refused and stops the turn at `ToolsOff`.
// - Sign-in state is read from `opencode providers list --pure` and runtime 401/auth protocol errors,
//   never by reading saved OpenCode credential files.

use std::collections::{HashMap, HashSet};
use std::path::Path;

use serde_json::{json, Map, Value};

use crate::papeliz_desktop_subscription_acp::{
    build_papeliz_acp_initialize_params, build_papeliz_acp_json_rpc_error_reply_line,
    build_papeliz_acp_json_rpc_request_line, build_papeliz_acp_json_rpc_result_reply_line,
    build_papeliz_acp_permission_cancelled_result, build_papeliz_acp_permission_selected_result,
    build_papeliz_acp_prompt_content_blocks, build_papeliz_acp_session_cancel_line,
    build_papeliz_acp_stdio_mcp_server_entry, find_papeliz_acp_permission_option_id_by_kind,
    format_papeliz_acp_failure_detail, is_papeliz_acp_restricted_client_method,
    parse_papeliz_subscription_semver_numbers, read_allowed_papeliz_note_tool_names_for_acp,
    read_papeliz_acp_agent_message_chunk_text, PAPELIZ_ACP_JSON_RPC_METHOD_NOT_FOUND_CODE,
    PAPELIZ_ACP_NOTE_TOOL_SERVER_NAME,
};
use crate::papeliz_desktop_subscription_driver_contract::{
    PapelizSubscriptionCheckName, PapelizSubscriptionConnectionPurpose, PapelizSubscriptionDriver,
    PapelizSubscriptionLaunchContext, PapelizSubscriptionProgramCommandOutput,
    PapelizSubscriptionProgramId, PapelizSubscriptionProgramLaunch,
    PapelizSubscriptionProgramMessageReading, PapelizSubscriptionProgramVersionNumbers,
    PapelizSubscriptionProtocolProgress, PapelizSubscriptionProtocolSession,
    PapelizSubscriptionProtocolSessionContext, PapelizSubscriptionSignInCheck,
    PapelizSubscriptionSignInState, PapelizSubscriptionSupportedVersionRange,
    PapelizSubscriptionTurnEvent, PapelizSubscriptionTurnRequest,
};
use crate::papeliz_desktop_subscription_note_tool_server_link::is_canonical_papeliz_note_tool_name;

// ---------------------------------------------------------------------------------------------------
// The program and its commands
// ---------------------------------------------------------------------------------------------------

const PAPELIZ_OPENCODE_PROGRAM_FILE_STEM: &str = "opencode";
const PAPELIZ_OPENCODE_PROGRAM_DISPLAY_NAME: &str = "OpenCode";

// Tested with OpenCode 1.18.31. Versions outside 1.18.31..<1.19.0 receive
// "this version isn't supported yet" until loopback auth and ACP behavior are re-verified.
const PAPELIZ_OPENCODE_SUPPORTED_VERSION_RANGE: PapelizSubscriptionSupportedVersionRange =
    PapelizSubscriptionSupportedVersionRange {
        lowest_supported_version: PapelizSubscriptionProgramVersionNumbers {
            major_version_number: 1,
            minor_version_number: 18,
            patch_version_number: 31,
        },
        first_unsupported_version: PapelizSubscriptionProgramVersionNumbers {
            major_version_number: 1,
            minor_version_number: 19,
            patch_version_number: 0,
        },
    };

const PAPELIZ_OPENCODE_VERSION_COMMAND_ARGUMENTS: [&str; 1] = ["--version"];
const PAPELIZ_OPENCODE_SIGN_IN_CHECK_COMMAND_ARGUMENTS: [&str; 3] = ["providers", "list", "--pure"];
const PAPELIZ_OPENCODE_OWN_TOOL_SERVERS_COMMAND_ARGUMENTS: [&str; 3] =
    ["debug", "config", "--pure"];
const PAPELIZ_OPENCODE_SIGN_IN_COMMAND_TEXT: &str = "opencode auth login";
const PAPELIZ_OPENCODE_UPDATE_COMMAND_TEXT: &str = "opencode upgrade";

// Fixed launch arguments for every ACP process. `--port 0` lets simultaneous runs fall back to an
// ephemeral loopback port when 4096 is already bound, and `--hostname 127.0.0.1` keeps the server
// strictly on IPv4 loopback.
const PAPELIZ_OPENCODE_ACP_FIXED_ARGUMENTS: [&str; 6] =
    ["acp", "--pure", "--port", "0", "--hostname", "127.0.0.1"];

const PAPELIZ_OPENCODE_SERVER_USERNAME_VARIABLE: &str = "OPENCODE_SERVER_USERNAME";
const PAPELIZ_OPENCODE_SERVER_USERNAME_VALUE: &str = "papeliz";
const PAPELIZ_OPENCODE_SERVER_PASSWORD_VARIABLE: &str = "OPENCODE_SERVER_PASSWORD";
const PAPELIZ_OPENCODE_SERVER_PASSWORD_RANDOM_BYTE_COUNT: usize = 32;
const PAPELIZ_OPENCODE_CONFIG_CONTENT_VARIABLE: &str = "OPENCODE_CONFIG_CONTENT";

// Fixed environment switches disabling updates, project config traversal, external skills, and
// external harness files without mutating the person's own OpenCode settings.
const PAPELIZ_OPENCODE_ISOLATION_ENVIRONMENT_VARIABLES: [(&str, &str); 6] = [
    ("OPENCODE_DISABLE_AUTOUPDATE", "1"),
    ("OPENCODE_DISABLE_CLAUDE_CODE", "1"),
    ("OPENCODE_DISABLE_CLAUDE_CODE_PROMPT", "1"),
    ("OPENCODE_DISABLE_CLAUDE_CODE_SKILLS", "1"),
    ("OPENCODE_DISABLE_EXTERNAL_SKILLS", "1"),
    ("OPENCODE_DISABLE_PROJECT_CONFIG", "1"),
];

// A custom profile folder redirects OpenCode's XDG folders inside it without touching HOME or
// switching accounts automatically.
const PAPELIZ_OPENCODE_PROFILE_FOLDER_ENVIRONMENT_SUBFOLDERS: [(&str, &str); 4] = [
    ("XDG_CONFIG_HOME", "xdg-config"),
    ("XDG_DATA_HOME", "xdg-data"),
    ("XDG_CACHE_HOME", "xdg-cache"),
    ("XDG_STATE_HOME", "xdg-state"),
];

// Canonical Papeliz vault note tools as OpenCode qualifies them (`<server>_<tool>`).
const PAPELIZ_OPENCODE_NOTE_TOOL_NAME_PREFIX: &str = "papeliz_";
const PAPELIZ_OPENCODE_ALLOWED_CANONICAL_NOTE_TOOL_NAMES: [&str; 7] = [
    "searchVaultNotes",
    "readVaultNote",
    "listVaultNoteLinks",
    "listVaultNotes",
    "proposeVaultNoteEdit",
    "proposeVaultNoteCreate",
    "proposeVaultEntriesTrash",
];

// ---------------------------------------------------------------------------------------------------
// Protocol constants
// ---------------------------------------------------------------------------------------------------

const PAPELIZ_OPENCODE_AUTH_REQUIRED_ERROR_CODE: i64 = -32000;
const PAPELIZ_OPENCODE_OWN_TOOLS_OFF_DETAIL: &str =
    "OpenCode's built-in shell, file and web tools are off, and its loopback port is locked with a per-turn password.";

// ---------------------------------------------------------------------------------------------------
// The driver
// ---------------------------------------------------------------------------------------------------

pub struct PapelizSubscriptionDriverOpencode;

impl PapelizSubscriptionDriver for PapelizSubscriptionDriverOpencode {
    fn subscription_program_id(&self) -> PapelizSubscriptionProgramId {
        PapelizSubscriptionProgramId::Opencode
    }

    fn program_file_stem(&self) -> &'static str {
        PAPELIZ_OPENCODE_PROGRAM_FILE_STEM
    }

    fn supported_version_range(&self) -> PapelizSubscriptionSupportedVersionRange {
        PAPELIZ_OPENCODE_SUPPORTED_VERSION_RANGE
    }

    fn version_command_arguments(&self) -> Vec<String> {
        PAPELIZ_OPENCODE_VERSION_COMMAND_ARGUMENTS
            .iter()
            .map(|argument| (*argument).to_string())
            .collect()
    }

    fn read_program_version(
        &self,
        version_command_output: &PapelizSubscriptionProgramCommandOutput,
    ) -> Option<PapelizSubscriptionProgramVersionNumbers> {
        if version_command_output.program_command_exit_code != Some(0) {
            return None;
        }
        parse_papeliz_subscription_semver_numbers(
            &version_command_output.program_command_standard_output_text,
        )
    }

    fn update_command_text(&self) -> String {
        PAPELIZ_OPENCODE_UPDATE_COMMAND_TEXT.to_string()
    }

    fn sign_in_check(&self) -> PapelizSubscriptionSignInCheck {
        PapelizSubscriptionSignInCheck::ProgramCommand {
            sign_in_command_arguments: PAPELIZ_OPENCODE_SIGN_IN_CHECK_COMMAND_ARGUMENTS
                .iter()
                .map(|argument| (*argument).to_string())
                .collect(),
        }
    }

    fn read_sign_in_command_output(
        &self,
        sign_in_command_output: &PapelizSubscriptionProgramCommandOutput,
    ) -> PapelizSubscriptionSignInState {
        read_papeliz_opencode_providers_list_sign_in_state(sign_in_command_output)
    }

    fn sign_in_command_text(&self) -> String {
        PAPELIZ_OPENCODE_SIGN_IN_COMMAND_TEXT.to_string()
    }

    fn own_tool_server_names_command_arguments(&self) -> Option<Vec<String>> {
        Some(
            PAPELIZ_OPENCODE_OWN_TOOL_SERVERS_COMMAND_ARGUMENTS
                .iter()
                .map(|argument| (*argument).to_string())
                .collect(),
        )
    }

    // Reads configured MCP server names from `opencode debug config --pure` JSON without spawning
    // any user MCP server or reading saved credentials. Any conflicting `papeliz` server fails
    // closed so Papeliz's note tool server name cannot be shadowed.
    fn read_own_tool_server_names(
        &self,
        own_tool_server_names_command_output: &PapelizSubscriptionProgramCommandOutput,
    ) -> Result<Vec<String>, String> {
        let unreadable_server_list_error =
            "Papeliz couldn't read the list of your own OpenCode tool servers, so it couldn't turn them off.";
        if own_tool_server_names_command_output.program_command_exit_code != Some(0) {
            return Err(unreadable_server_list_error.to_string());
        }
        let resolved_config_json = serde_json::from_str::<Value>(
            own_tool_server_names_command_output
                .program_command_standard_output_text
                .trim(),
        )
        .map_err(|_| unreadable_server_list_error.to_string())?;
        let Some(resolved_config_object) = resolved_config_json.as_object() else {
            return Err(unreadable_server_list_error.to_string());
        };
        let Some(configured_mcp_value) = resolved_config_object.get("mcp") else {
            return Ok(Vec::new());
        };
        if configured_mcp_value.is_null() {
            return Ok(Vec::new());
        }
        let Some(configured_mcp_servers) = configured_mcp_value.as_object() else {
            return Err(unreadable_server_list_error.to_string());
        };
        let mut own_tool_server_names: Vec<String> = configured_mcp_servers
            .keys()
            .map(|server_name| server_name.to_string())
            .collect();
        own_tool_server_names.sort();
        if own_tool_server_names.iter().any(|own_tool_server_name| {
            own_tool_server_name.eq_ignore_ascii_case(PAPELIZ_ACP_NOTE_TOOL_SERVER_NAME)
        }) {
            return Err(
                "One of your own OpenCode tool servers is named \"papeliz\", the name Papeliz uses for its note tools. Rename or remove it in OpenCode, or choose a separate profile folder in Advanced."
                    .to_string(),
            );
        }
        Ok(own_tool_server_names)
    }

    fn profile_folder_environment_additions(
        &self,
        program_profile_folder_path: &Path,
    ) -> Vec<(String, String)> {
        PAPELIZ_OPENCODE_PROFILE_FOLDER_ENVIRONMENT_SUBFOLDERS
            .iter()
            .map(|(environment_variable_name, profile_subfolder_name)| {
                (
                    (*environment_variable_name).to_string(),
                    program_profile_folder_path
                        .join(profile_subfolder_name)
                        .to_string_lossy()
                        .into_owned(),
                )
            })
            .collect()
    }

    fn program_launch(
        &self,
        launch_context: &PapelizSubscriptionLaunchContext,
    ) -> PapelizSubscriptionProgramLaunch {
        let mut program_launch_arguments: Vec<String> = PAPELIZ_OPENCODE_ACP_FIXED_ARGUMENTS
            .iter()
            .map(|argument| (*argument).to_string())
            .collect();
        program_launch_arguments.push("--cwd".to_string());
        program_launch_arguments.push(
            launch_context
                .runner_working_folder_path
                .to_string_lossy()
                .into_owned(),
        );

        let mut program_environment_additions = launch_context
            .program_profile_folder_path
            .as_deref()
            .map(|program_profile_folder_path| {
                self.profile_folder_environment_additions(program_profile_folder_path)
            })
            .unwrap_or_default();

        // Fail closed rather than launching OpenCode without an unpredictable loopback password.
        let per_turn_server_password_hex = generate_papeliz_opencode_server_password_hex()
            .expect("OS cryptographic random bytes are required to lock OpenCode's loopback port");
        program_environment_additions.push((
            PAPELIZ_OPENCODE_SERVER_USERNAME_VARIABLE.to_string(),
            PAPELIZ_OPENCODE_SERVER_USERNAME_VALUE.to_string(),
        ));
        program_environment_additions.push((
            PAPELIZ_OPENCODE_SERVER_PASSWORD_VARIABLE.to_string(),
            per_turn_server_password_hex,
        ));
        program_environment_additions.extend(
            PAPELIZ_OPENCODE_ISOLATION_ENVIRONMENT_VARIABLES
                .iter()
                .map(|(env_name, env_value)| ((*env_name).to_string(), (*env_value).to_string())),
        );
        program_environment_additions.push((
            PAPELIZ_OPENCODE_CONFIG_CONTENT_VARIABLE.to_string(),
            build_papeliz_opencode_config_content_json(
                launch_context.note_tool_server_launch.is_some(),
                &launch_context.own_tool_server_names_to_turn_off,
            ),
        ));

        PapelizSubscriptionProgramLaunch {
            program_launch_arguments,
            program_environment_additions,
        }
    }

    fn open_protocol_session(
        &self,
        protocol_session_context: PapelizSubscriptionProtocolSessionContext,
        subscription_connection_purpose: PapelizSubscriptionConnectionPurpose,
    ) -> Box<dyn PapelizSubscriptionProtocolSession> {
        Box::new(PapelizOpencodeProtocolSession::new(
            protocol_session_context,
            subscription_connection_purpose,
        ))
    }
}

// ---------------------------------------------------------------------------------------------------
// Per-turn loopback password (OS CSPRNG) and hardened OPENCODE_CONFIG_CONTENT builder
// ---------------------------------------------------------------------------------------------------

#[cfg(target_os = "windows")]
fn fill_papeliz_opencode_random_bytes(random_bytes: &mut [u8]) -> Result<(), String> {
    use windows::Win32::Security::Cryptography::{
        BCryptGenRandom, BCRYPT_USE_SYSTEM_PREFERRED_RNG,
    };

    let random_status =
        unsafe { BCryptGenRandom(None, random_bytes, BCRYPT_USE_SYSTEM_PREFERRED_RNG) };
    if random_status.is_ok() {
        Ok(())
    } else {
        Err(
            "Windows returned no cryptographic random bytes for OpenCode's loopback password."
                .to_string(),
        )
    }
}

#[cfg(not(target_os = "windows"))]
fn fill_papeliz_opencode_random_bytes(random_bytes: &mut [u8]) -> Result<(), String> {
    use std::io::Read;

    let mut random_source_file = std::fs::File::open("/dev/urandom").map_err(|_| {
        "Papeliz couldn't open /dev/urandom for OpenCode's loopback password.".to_string()
    })?;
    random_source_file.read_exact(random_bytes).map_err(|_| {
        "Papeliz couldn't read cryptographic random bytes for OpenCode's loopback password."
            .to_string()
    })
}

fn generate_papeliz_opencode_server_password_hex() -> Result<String, String> {
    let mut random_password_bytes = [0u8; PAPELIZ_OPENCODE_SERVER_PASSWORD_RANDOM_BYTE_COUNT];
    fill_papeliz_opencode_random_bytes(&mut random_password_bytes)?;
    let mut password_hex = String::with_capacity(random_password_bytes.len() * 2);
    for random_byte in random_password_bytes {
        password_hex.push_str(&format!("{random_byte:02x}"));
    }
    Ok(password_hex)
}

// Builds `OPENCODE_CONFIG_CONTENT` JSON for one isolated process. Because OpenCode evaluates
// permission rules in last-match-wins order and `serde_json::Map` sorts keys lexicographically,
// `"*"` (ASCII 0x2A) always serializes before every `"papeliz_<tool>"` key (ASCII 0x70), denying
// all built-in and third-party tools while keeping only Papeliz's canonical MCP note tools allowed
// when note tools are attached.
fn build_papeliz_opencode_config_content_json(
    allow_papeliz_note_tools: bool,
    own_tool_server_names_to_turn_off: &[String],
) -> String {
    let mut opencode_permission_map = Map::new();
    opencode_permission_map.insert("*".to_string(), Value::String("deny".to_string()));
    if allow_papeliz_note_tools {
        for canonical_note_tool_name in PAPELIZ_OPENCODE_ALLOWED_CANONICAL_NOTE_TOOL_NAMES {
            opencode_permission_map.insert(
                format!("{PAPELIZ_OPENCODE_NOTE_TOOL_NAME_PREFIX}{canonical_note_tool_name}"),
                Value::String("allow".to_string()),
            );
        }
    }

    let mut opencode_config_map = Map::new();
    opencode_config_map.insert("autoupdate".to_string(), Value::Bool(false));
    opencode_config_map.insert("share".to_string(), Value::String("disabled".to_string()));
    opencode_config_map.insert("snapshot".to_string(), Value::Bool(false));
    opencode_config_map.insert("instructions".to_string(), Value::Array(Vec::new()));
    opencode_config_map.insert(
        "permission".to_string(),
        Value::Object(opencode_permission_map),
    );

    let mut disabled_user_mcp_servers = Map::new();
    for own_tool_server_name in own_tool_server_names_to_turn_off {
        if !own_tool_server_name.is_empty()
            && !own_tool_server_name.eq_ignore_ascii_case(PAPELIZ_ACP_NOTE_TOOL_SERVER_NAME)
        {
            disabled_user_mcp_servers
                .insert(own_tool_server_name.clone(), json!({ "enabled": false }));
        }
    }
    if !disabled_user_mcp_servers.is_empty() {
        opencode_config_map.insert("mcp".to_string(), Value::Object(disabled_user_mcp_servers));
    }

    Value::Object(opencode_config_map).to_string()
}

// ---------------------------------------------------------------------------------------------------
// ACP protocol session
// ---------------------------------------------------------------------------------------------------

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum PapelizOpencodeJsonRpcRequestPurpose {
    Initialize,
    SessionNew,
    SessionSetModel,
    SessionPrompt,
}

struct PapelizOpencodeProtocolSession {
    protocol_session_context: PapelizSubscriptionProtocolSessionContext,
    subscription_turn_request: Option<Box<PapelizSubscriptionTurnRequest>>,
    allowed_papeliz_note_tool_names: Option<HashSet<String>>,
    next_json_rpc_request_id: u64,
    json_rpc_request_purposes_by_id: HashMap<u64, PapelizOpencodeJsonRpcRequestPurpose>,
    opencode_session_id: Option<String>,
    current_model_id: Option<String>,
    supports_image_prompts: bool,
    allowed_tool_call_ids: HashSet<String>,
    latest_context_window_token_count: Option<u64>,
    latest_usage_update_used: Option<u64>,
    has_emitted_token_usage: bool,
    has_streamed_answer_text: bool,
    turn_cancel_requested: bool,
    turn_ended: bool,
}

impl PapelizOpencodeProtocolSession {
    fn new(
        protocol_session_context: PapelizSubscriptionProtocolSessionContext,
        subscription_connection_purpose: PapelizSubscriptionConnectionPurpose,
    ) -> Self {
        let subscription_turn_request = match subscription_connection_purpose {
            PapelizSubscriptionConnectionPurpose::SignInCheck => None,
            PapelizSubscriptionConnectionPurpose::Turn(subscription_turn_request) => {
                Some(subscription_turn_request)
            }
        };
        let allowed_papeliz_note_tool_names =
            subscription_turn_request.as_ref().and_then(|turn_request| {
                read_allowed_papeliz_note_tool_names_for_acp(
                    &turn_request.note_tool_definitions_json,
                )
            });
        PapelizOpencodeProtocolSession {
            protocol_session_context,
            subscription_turn_request,
            allowed_papeliz_note_tool_names,
            next_json_rpc_request_id: 1,
            json_rpc_request_purposes_by_id: HashMap::new(),
            opencode_session_id: None,
            current_model_id: None,
            supports_image_prompts: false,
            allowed_tool_call_ids: HashSet::new(),
            latest_context_window_token_count: None,
            latest_usage_update_used: None,
            has_emitted_token_usage: false,
            has_streamed_answer_text: false,
            turn_cancel_requested: false,
            turn_ended: false,
        }
    }

    fn is_turn_connection(&self) -> bool {
        self.subscription_turn_request.is_some()
    }

    fn has_papeliz_note_tools(&self) -> bool {
        self.protocol_session_context
            .note_tool_server_launch
            .is_some()
    }

    fn context_window_token_count_override(&self) -> Option<u64> {
        self.subscription_turn_request
            .as_ref()
            .and_then(|turn_request| {
                turn_request
                    .subscription_program_settings
                    .context_window_token_count_override
                    .filter(|override_count| *override_count > 0)
            })
    }

    fn build_request_line(
        &mut self,
        request_purpose: PapelizOpencodeJsonRpcRequestPurpose,
        acp_method_name: &str,
        acp_request_params: Value,
    ) -> String {
        let json_rpc_request_id = self.next_json_rpc_request_id;
        self.next_json_rpc_request_id += 1;
        self.json_rpc_request_purposes_by_id
            .insert(json_rpc_request_id, request_purpose);
        build_papeliz_acp_json_rpc_request_line(
            json_rpc_request_id,
            acp_method_name,
            acp_request_params,
        )
    }

    fn is_allowed_papeliz_qualified_note_tool_name(&self, qualified_tool_name: &str) -> bool {
        if !self.has_papeliz_note_tools() {
            return false;
        }
        let Some(unprefixed_note_tool_name) = qualified_tool_name
            .trim()
            .strip_prefix(PAPELIZ_OPENCODE_NOTE_TOOL_NAME_PREFIX)
            .filter(|note_tool_name| !note_tool_name.is_empty())
        else {
            return false;
        };
        if !is_canonical_papeliz_note_tool_name(unprefixed_note_tool_name) {
            return false;
        }
        match &self.allowed_papeliz_note_tool_names {
            Some(allowed_note_tool_names) => {
                allowed_note_tool_names.contains(unprefixed_note_tool_name)
            }
            None => true,
        }
    }

    fn is_allowed_papeliz_tool_call(&self, tool_call_payload: &Value) -> bool {
        if !self.has_papeliz_note_tools() {
            return false;
        }
        if tool_call_payload.get("kind").and_then(Value::as_str) == Some("execute") {
            return false;
        }
        let Some(candidate_tool_name) = extract_papeliz_opencode_tool_call_name(tool_call_payload)
        else {
            return false;
        };
        self.is_allowed_papeliz_qualified_note_tool_name(candidate_tool_name)
    }

    fn end_connection(
        &mut self,
        program_message_reading: &mut PapelizSubscriptionProgramMessageReading,
        turn_end_event: Option<PapelizSubscriptionTurnEvent>,
    ) {
        if self.turn_ended {
            return;
        }
        self.turn_ended = true;
        if self.is_turn_connection() {
            if let Some(turn_end_event) = turn_end_event {
                program_message_reading.turn_events.push(turn_end_event);
            }
        }
        program_message_reading
            .protocol_progress
            .push(PapelizSubscriptionProtocolProgress::TurnEnded);
    }

    fn end_with_tools_off_failure(
        &mut self,
        tools_off_failure_detail: String,
        send_session_cancel: bool,
        program_message_reading: &mut PapelizSubscriptionProgramMessageReading,
    ) {
        if self.turn_ended {
            return;
        }
        if send_session_cancel {
            if let Some(opencode_session_id) = self.opencode_session_id.as_deref() {
                program_message_reading
                    .replies_to_program
                    .push(build_papeliz_acp_session_cancel_line(opencode_session_id));
            }
        }
        program_message_reading.protocol_progress.push(
            PapelizSubscriptionProtocolProgress::ToolsOffChecked {
                tools_off_check_passed: false,
                tools_off_check_detail: tools_off_failure_detail.clone(),
            },
        );
        self.end_connection(
            program_message_reading,
            Some(PapelizSubscriptionTurnEvent::TurnFailed {
                subscription_check_name: PapelizSubscriptionCheckName::ToolsOff,
                turn_failure_detail: tools_off_failure_detail,
            }),
        );
    }

    fn open_session_for_turn(
        &mut self,
        program_message_reading: &mut PapelizSubscriptionProgramMessageReading,
    ) {
        program_message_reading.protocol_progress.push(
            PapelizSubscriptionProtocolProgress::ToolsOffChecked {
                tools_off_check_passed: true,
                tools_off_check_detail: PAPELIZ_OPENCODE_OWN_TOOLS_OFF_DETAIL.to_string(),
            },
        );
        program_message_reading
            .protocol_progress
            .push(PapelizSubscriptionProtocolProgress::ConnectionOpened);
    }

    fn build_session_new_line(&mut self) -> String {
        let mut acp_mcp_servers = Vec::new();
        if let Some(note_tool_server_launch) = self
            .protocol_session_context
            .note_tool_server_launch
            .as_ref()
        {
            acp_mcp_servers.push(build_papeliz_acp_stdio_mcp_server_entry(
                PAPELIZ_ACP_NOTE_TOOL_SERVER_NAME,
                note_tool_server_launch,
            ));
        }
        let session_new_params = json!({
            "cwd": self
                .protocol_session_context
                .runner_working_folder_path
                .to_string_lossy(),
            "mcpServers": acp_mcp_servers,
        });
        self.build_request_line(
            PapelizOpencodeJsonRpcRequestPurpose::SessionNew,
            "session/new",
            session_new_params,
        )
    }

    fn read_initialize_result(
        &mut self,
        opencode_initialize_result: &Value,
        program_message_reading: &mut PapelizSubscriptionProgramMessageReading,
    ) {
        self.supports_image_prompts = opencode_initialize_result
            .pointer("/agentCapabilities/promptCapabilities/image")
            .and_then(Value::as_bool)
            .unwrap_or(false);
        if !self.is_turn_connection() {
            // A non-turn check opens no OpenCode session, leaving no empty entry in opencode.db.
            program_message_reading.protocol_progress.push(
                PapelizSubscriptionProtocolProgress::ToolsOffChecked {
                    tools_off_check_passed: true,
                    tools_off_check_detail: PAPELIZ_OPENCODE_OWN_TOOLS_OFF_DETAIL.to_string(),
                },
            );
            self.end_connection(program_message_reading, None);
            return;
        }
        let session_new_line = self.build_session_new_line();
        program_message_reading
            .replies_to_program
            .push(session_new_line);
    }

    fn record_current_model_from_config_options(&mut self, config_options_value: &Value) {
        let Some(config_options) = config_options_value.as_array() else {
            return;
        };
        for config_option in config_options {
            let is_model_option = config_option.get("id").and_then(Value::as_str) == Some("model")
                || config_option.get("category").and_then(Value::as_str) == Some("model");
            if is_model_option {
                if let Some(current_model_id) = config_option
                    .get("currentValue")
                    .and_then(Value::as_str)
                    .map(str::trim)
                    .filter(|model_id| !model_id.is_empty())
                {
                    self.current_model_id = Some(current_model_id.to_string());
                }
            }
        }
    }

    fn read_session_new_result(
        &mut self,
        opencode_session_new_result: &Value,
        program_message_reading: &mut PapelizSubscriptionProgramMessageReading,
    ) {
        let Some(opencode_session_id) = opencode_session_new_result
            .get("sessionId")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|session_id| !session_id.is_empty())
        else {
            self.end_connection(
                program_message_reading,
                Some(PapelizSubscriptionTurnEvent::TurnFailed {
                    subscription_check_name: PapelizSubscriptionCheckName::Start,
                    turn_failure_detail: format!(
                        "{PAPELIZ_OPENCODE_PROGRAM_DISPLAY_NAME} opened a session without an ID."
                    ),
                }),
            );
            return;
        };
        self.opencode_session_id = Some(opencode_session_id.to_string());
        if let Some(config_options) = opencode_session_new_result.get("configOptions") {
            self.record_current_model_from_config_options(config_options);
        }
        if self.current_model_id.is_none() {
            if let Some(fallback_model_id) = opencode_session_new_result
                .pointer("/models/currentModelId")
                .and_then(Value::as_str)
                .map(str::trim)
                .filter(|model_id| !model_id.is_empty())
            {
                self.current_model_id = Some(fallback_model_id.to_string());
            }
        }

        let requested_model_name = self
            .subscription_turn_request
            .as_ref()
            .and_then(|turn_request| turn_request.chosen_model_name.as_deref())
            .map(str::trim)
            .filter(|model_name| !model_name.is_empty())
            .map(str::to_string);
        if let Some(chosen_model_name) = requested_model_name {
            if self.current_model_id.as_deref() != Some(chosen_model_name.as_str()) {
                let set_model_line = self.build_request_line(
                    PapelizOpencodeJsonRpcRequestPurpose::SessionSetModel,
                    "session/set_config_option",
                    json!({
                        "sessionId": opencode_session_id,
                        "configId": "model",
                        "value": chosen_model_name,
                    }),
                );
                program_message_reading
                    .replies_to_program
                    .push(set_model_line);
                return;
            }
        }
        self.open_session_for_turn(program_message_reading);
    }

    fn read_session_set_model_result(
        &mut self,
        opencode_set_config_result: &Value,
        program_message_reading: &mut PapelizSubscriptionProgramMessageReading,
    ) {
        if let Some(config_options) = opencode_set_config_result.get("configOptions") {
            self.record_current_model_from_config_options(config_options);
        }
        self.open_session_for_turn(program_message_reading);
    }

    fn handle_usage_update(
        &mut self,
        opencode_session_update: &Value,
        program_message_reading: &mut PapelizSubscriptionProgramMessageReading,
    ) {
        if let Some(context_window_size) = opencode_session_update
            .get("size")
            .and_then(Value::as_u64)
            .filter(|window_size| *window_size > 0)
        {
            self.latest_context_window_token_count = Some(context_window_size);
        }
        let resolved_context_window = self
            .context_window_token_count_override()
            .or(self.latest_context_window_token_count);

        let explicit_input_tokens = opencode_session_update
            .get("inputTokens")
            .and_then(Value::as_u64)
            .or_else(|| {
                opencode_session_update
                    .pointer("/tokens/input")
                    .and_then(Value::as_u64)
            });
        let explicit_output_tokens = opencode_session_update
            .get("outputTokens")
            .and_then(Value::as_u64)
            .or_else(|| {
                opencode_session_update
                    .pointer("/tokens/output")
                    .and_then(Value::as_u64)
            });
        if let (Some(input_token_count), Some(output_token_count)) =
            (explicit_input_tokens, explicit_output_tokens)
        {
            self.has_emitted_token_usage = true;
            program_message_reading
                .turn_events
                .push(PapelizSubscriptionTurnEvent::TokenUsage {
                    input_token_count,
                    output_token_count,
                    context_window_token_count: resolved_context_window,
                });
            return;
        }

        if let Some(cumulative_used_tokens) =
            opencode_session_update.get("used").and_then(Value::as_u64)
        {
            self.latest_usage_update_used = Some(cumulative_used_tokens);
        }
    }

    fn emit_final_prompt_token_usage(
        &mut self,
        opencode_prompt_result: &Value,
        program_message_reading: &mut PapelizSubscriptionProgramMessageReading,
    ) {
        let usage_object = opencode_prompt_result
            .get("usage")
            .or_else(|| opencode_prompt_result.pointer("/_meta/usage"));
        let resolved_context_window = self
            .context_window_token_count_override()
            .or(self.latest_context_window_token_count);

        if let Some(usage_object) = usage_object {
            let input_token_count = usage_object
                .get("inputTokens")
                .and_then(Value::as_u64)
                .or_else(|| usage_object.get("input_tokens").and_then(Value::as_u64));
            let output_token_count = usage_object
                .get("outputTokens")
                .and_then(Value::as_u64)
                .or_else(|| usage_object.get("output_tokens").and_then(Value::as_u64));
            if let (Some(input_token_count), Some(output_token_count)) =
                (input_token_count, output_token_count)
            {
                self.has_emitted_token_usage = true;
                program_message_reading.turn_events.push(
                    PapelizSubscriptionTurnEvent::TokenUsage {
                        input_token_count,
                        output_token_count,
                        context_window_token_count: resolved_context_window,
                    },
                );
                return;
            }
        }

        if !self.has_emitted_token_usage
            && (self.latest_usage_update_used.is_some()
                || self.latest_context_window_token_count.is_some())
        {
            self.has_emitted_token_usage = true;
            program_message_reading
                .turn_events
                .push(PapelizSubscriptionTurnEvent::TokenUsage {
                    input_token_count: self.latest_usage_update_used.unwrap_or(0),
                    output_token_count: 0,
                    context_window_token_count: resolved_context_window,
                });
        }
    }

    fn read_session_prompt_result(
        &mut self,
        opencode_prompt_result: &Value,
        program_message_reading: &mut PapelizSubscriptionProgramMessageReading,
    ) {
        self.emit_final_prompt_token_usage(opencode_prompt_result, program_message_reading);
        match opencode_prompt_result
            .get("stopReason")
            .and_then(Value::as_str)
        {
            Some("end_turn" | "max_tokens" | "stop_sequence") => {
                self.end_connection(
                    program_message_reading,
                    Some(PapelizSubscriptionTurnEvent::TurnFinished),
                );
            }
            Some("cancelled") if self.turn_cancel_requested => {
                self.end_connection(
                    program_message_reading,
                    Some(PapelizSubscriptionTurnEvent::TurnFinished),
                );
            }
            Some("cancelled") => {
                self.end_connection(
                    program_message_reading,
                    Some(PapelizSubscriptionTurnEvent::TurnFailed {
                        subscription_check_name: PapelizSubscriptionCheckName::Turn,
                        turn_failure_detail: format!(
                            "{PAPELIZ_OPENCODE_PROGRAM_DISPLAY_NAME} stopped the answer before it finished."
                        ),
                    }),
                );
            }
            Some("refusal") => {
                self.end_connection(
                    program_message_reading,
                    Some(PapelizSubscriptionTurnEvent::TurnFailed {
                        subscription_check_name: PapelizSubscriptionCheckName::Turn,
                        turn_failure_detail: format!(
                            "{PAPELIZ_OPENCODE_PROGRAM_DISPLAY_NAME} refused to answer."
                        ),
                    }),
                );
            }
            _ => {
                if self.has_streamed_answer_text {
                    self.end_connection(
                        program_message_reading,
                        Some(PapelizSubscriptionTurnEvent::TurnFinished),
                    );
                } else {
                    self.end_connection(
                        program_message_reading,
                        Some(PapelizSubscriptionTurnEvent::TurnFailed {
                            subscription_check_name: PapelizSubscriptionCheckName::Turn,
                            turn_failure_detail: format!(
                                "{PAPELIZ_OPENCODE_PROGRAM_DISPLAY_NAME} ended without a recognized stop reason."
                            ),
                        }),
                    );
                }
            }
        }
    }

    fn read_json_rpc_response(
        &mut self,
        json_rpc_response_id: &Value,
        opencode_response_message: &Value,
        program_message_reading: &mut PapelizSubscriptionProgramMessageReading,
    ) {
        let Some(request_purpose) = json_rpc_response_id
            .as_u64()
            .and_then(|request_id| self.json_rpc_request_purposes_by_id.remove(&request_id))
        else {
            return;
        };
        if let Some(json_rpc_error) = opencode_response_message.get("error") {
            let (subscription_check_name, failure_detail) =
                classify_papeliz_opencode_json_rpc_error(request_purpose, json_rpc_error);
            if subscription_check_name == PapelizSubscriptionCheckName::SignIn {
                program_message_reading.protocol_progress.push(
                    PapelizSubscriptionProtocolProgress::SignInRead {
                        sign_in_state: PapelizSubscriptionSignInState::NotSignedIn,
                    },
                );
            }
            self.end_connection(
                program_message_reading,
                Some(PapelizSubscriptionTurnEvent::TurnFailed {
                    subscription_check_name,
                    turn_failure_detail: failure_detail,
                }),
            );
            return;
        }
        let opencode_result = opencode_response_message
            .get("result")
            .cloned()
            .unwrap_or(Value::Null);
        match request_purpose {
            PapelizOpencodeJsonRpcRequestPurpose::Initialize => {
                self.read_initialize_result(&opencode_result, program_message_reading);
            }
            PapelizOpencodeJsonRpcRequestPurpose::SessionNew => {
                self.read_session_new_result(&opencode_result, program_message_reading);
            }
            PapelizOpencodeJsonRpcRequestPurpose::SessionSetModel => {
                self.read_session_set_model_result(&opencode_result, program_message_reading);
            }
            PapelizOpencodeJsonRpcRequestPurpose::SessionPrompt => {
                self.read_session_prompt_result(&opencode_result, program_message_reading);
            }
        }
    }

    fn read_server_request(
        &mut self,
        json_rpc_request_id: &Value,
        opencode_method_name: &str,
        opencode_request_params: &Value,
        program_message_reading: &mut PapelizSubscriptionProgramMessageReading,
    ) {
        if opencode_method_name == "session/request_permission" {
            self.handle_permission_request(
                json_rpc_request_id,
                opencode_request_params,
                program_message_reading,
            );
            return;
        }
        if is_papeliz_acp_restricted_client_method(opencode_method_name) {
            program_message_reading.replies_to_program.push(
                build_papeliz_acp_json_rpc_error_reply_line(
                    json_rpc_request_id,
                    PAPELIZ_ACP_JSON_RPC_METHOD_NOT_FOUND_CODE,
                    "Papeliz keeps OpenCode's local filesystem and terminal off.",
                ),
            );
            self.end_with_tools_off_failure(
                format!(
                    "{PAPELIZ_OPENCODE_PROGRAM_DISPLAY_NAME} asked to run {opencode_method_name}, which Papeliz keeps off."
                ),
                true,
                program_message_reading,
            );
            return;
        }
        program_message_reading.replies_to_program.push(
            build_papeliz_acp_json_rpc_error_reply_line(
                json_rpc_request_id,
                PAPELIZ_ACP_JSON_RPC_METHOD_NOT_FOUND_CODE,
                &format!("Papeliz doesn't handle {opencode_method_name}."),
            ),
        );
    }

    fn handle_permission_request(
        &mut self,
        json_rpc_request_id: &Value,
        opencode_permission_params: &Value,
        program_message_reading: &mut PapelizSubscriptionProgramMessageReading,
    ) {
        let tool_call = opencode_permission_params
            .get("toolCall")
            .unwrap_or(&Value::Null);
        if self.is_allowed_papeliz_tool_call(tool_call) {
            if let Some(allow_once_option_id) = find_papeliz_acp_permission_option_id_by_kind(
                opencode_permission_params,
                "allow_once",
            ) {
                if let Some(tool_call_id) = tool_call
                    .get("toolCallId")
                    .and_then(Value::as_str)
                    .filter(|tool_call_id| !tool_call_id.is_empty())
                {
                    self.allowed_tool_call_ids.insert(tool_call_id.to_string());
                }
                program_message_reading.replies_to_program.push(
                    build_papeliz_acp_json_rpc_result_reply_line(
                        json_rpc_request_id,
                        build_papeliz_acp_permission_selected_result(&allow_once_option_id),
                    ),
                );
                return;
            }
            program_message_reading.replies_to_program.push(
                build_papeliz_acp_json_rpc_result_reply_line(
                    json_rpc_request_id,
                    build_papeliz_acp_permission_cancelled_result(),
                ),
            );
            self.end_with_tools_off_failure(
                format!(
                    "{PAPELIZ_OPENCODE_PROGRAM_DISPLAY_NAME} asked to run a note tool, and offered no one-time approval choice."
                ),
                true,
                program_message_reading,
            );
            return;
        }
        let refusal_result = find_papeliz_acp_permission_option_id_by_kind(
            opencode_permission_params,
            "reject_once",
        )
        .map(|reject_once_option_id| {
            build_papeliz_acp_permission_selected_result(&reject_once_option_id)
        })
        .unwrap_or_else(build_papeliz_acp_permission_cancelled_result);
        program_message_reading.replies_to_program.push(
            build_papeliz_acp_json_rpc_result_reply_line(json_rpc_request_id, refusal_result),
        );
        let described_tool_label = describe_papeliz_opencode_tool_call(tool_call);
        self.end_with_tools_off_failure(
            format!(
                "{PAPELIZ_OPENCODE_PROGRAM_DISPLAY_NAME} asked to run a tool ({described_tool_label}) that Papeliz keeps off."
            ),
            true,
            program_message_reading,
        );
    }

    fn inspect_tool_call_update(
        &mut self,
        opencode_session_update: &Value,
        is_initial_tool_call: bool,
        program_message_reading: &mut PapelizSubscriptionProgramMessageReading,
    ) {
        let tool_call_id = opencode_session_update
            .get("toolCallId")
            .and_then(Value::as_str)
            .unwrap_or("");
        if opencode_session_update.get("kind").and_then(Value::as_str) == Some("execute") {
            let described_tool_label = describe_papeliz_opencode_tool_call(opencode_session_update);
            self.end_with_tools_off_failure(
                format!(
                    "{PAPELIZ_OPENCODE_PROGRAM_DISPLAY_NAME} tried to run its own tool ({described_tool_label}), which Papeliz keeps off."
                ),
                true,
                program_message_reading,
            );
            return;
        }
        if is_initial_tool_call {
            if self.is_allowed_papeliz_tool_call(opencode_session_update) {
                if !tool_call_id.is_empty() {
                    self.allowed_tool_call_ids.insert(tool_call_id.to_string());
                }
                return;
            }
            let described_tool_label = describe_papeliz_opencode_tool_call(opencode_session_update);
            self.end_with_tools_off_failure(
                format!(
                    "{PAPELIZ_OPENCODE_PROGRAM_DISPLAY_NAME} tried to run its own tool ({described_tool_label}), which Papeliz keeps off."
                ),
                true,
                program_message_reading,
            );
            return;
        }

        if extract_papeliz_opencode_tool_call_name(opencode_session_update).is_some() {
            if !self.is_allowed_papeliz_tool_call(opencode_session_update) {
                let described_tool_label =
                    describe_papeliz_opencode_tool_call(opencode_session_update);
                self.end_with_tools_off_failure(
                    format!(
                        "{PAPELIZ_OPENCODE_PROGRAM_DISPLAY_NAME} tried to run its own tool ({described_tool_label}), which Papeliz keeps off."
                    ),
                    true,
                    program_message_reading,
                );
                return;
            }
            if !tool_call_id.is_empty() {
                self.allowed_tool_call_ids.insert(tool_call_id.to_string());
            }
            return;
        }

        if tool_call_id.is_empty() || !self.allowed_tool_call_ids.contains(tool_call_id) {
            let described_tool_label = describe_papeliz_opencode_tool_call(opencode_session_update);
            self.end_with_tools_off_failure(
                format!(
                    "{PAPELIZ_OPENCODE_PROGRAM_DISPLAY_NAME} reported an unrecognized tool ({described_tool_label}), which Papeliz keeps off."
                ),
                true,
                program_message_reading,
            );
        }
    }

    fn is_this_opencode_session(&self, notification_params: &Value) -> bool {
        match (
            self.opencode_session_id.as_deref(),
            notification_params.get("sessionId").and_then(Value::as_str),
        ) {
            (Some(opencode_session_id), Some(message_session_id)) => {
                opencode_session_id == message_session_id
            }
            (Some(_), None) => true,
            _ => false,
        }
    }

    fn read_notification(
        &mut self,
        opencode_notification_method: &str,
        opencode_notification_params: &Value,
        program_message_reading: &mut PapelizSubscriptionProgramMessageReading,
    ) {
        if opencode_notification_method != "session/update"
            || !self.is_this_opencode_session(opencode_notification_params)
        {
            return;
        }
        let Some(opencode_session_update) = opencode_notification_params.get("update") else {
            return;
        };
        if let Some(answer_text_delta) =
            read_papeliz_acp_agent_message_chunk_text(opencode_session_update)
        {
            self.has_streamed_answer_text = true;
            program_message_reading.turn_events.push(
                PapelizSubscriptionTurnEvent::AnswerTextDelta {
                    answer_text_delta: answer_text_delta.to_string(),
                },
            );
            return;
        }
        match opencode_session_update
            .get("sessionUpdate")
            .and_then(Value::as_str)
        {
            Some("usage_update") => {
                self.handle_usage_update(opencode_session_update, program_message_reading)
            }
            Some("tool_call") => self.inspect_tool_call_update(
                opencode_session_update,
                true,
                program_message_reading,
            ),
            Some("tool_call_update") => self.inspect_tool_call_update(
                opencode_session_update,
                false,
                program_message_reading,
            ),
            _ => {}
        }
    }
}

impl PapelizSubscriptionProtocolSession for PapelizOpencodeProtocolSession {
    fn connection_opening_messages(&mut self) -> Vec<String> {
        let opencode_client_capabilities = json!({
            "fs": {
                "readTextFile": false,
                "writeTextFile": false,
            },
            "terminal": false,
        });
        let initialize_params = build_papeliz_acp_initialize_params(
            &self.protocol_session_context.papeliz_app_version_text,
            opencode_client_capabilities,
        );
        vec![self.build_request_line(
            PapelizOpencodeJsonRpcRequestPurpose::Initialize,
            "initialize",
            initialize_params,
        )]
    }

    fn turn_start_messages(&mut self) -> Vec<String> {
        let (Some(opencode_session_id), Some(subscription_turn_request)) = (
            self.opencode_session_id.clone(),
            self.subscription_turn_request.as_ref(),
        ) else {
            return Vec::new();
        };
        let mut prompt_blocks = Vec::new();
        let trimmed_instructions = subscription_turn_request
            .papeliz_assistant_instructions_text
            .trim();
        if !trimmed_instructions.is_empty() {
            prompt_blocks.push(json!({
                "type": "text",
                "text": trimmed_instructions,
            }));
        }
        prompt_blocks.extend(build_papeliz_acp_prompt_content_blocks(
            subscription_turn_request,
            self.supports_image_prompts,
        ));
        vec![self.build_request_line(
            PapelizOpencodeJsonRpcRequestPurpose::SessionPrompt,
            "session/prompt",
            json!({
                "sessionId": opencode_session_id,
                "prompt": prompt_blocks,
            }),
        )]
    }

    fn turn_cancel_messages(&mut self) -> Vec<String> {
        if self.turn_ended {
            return Vec::new();
        }
        self.turn_cancel_requested = true;
        match self.opencode_session_id.as_deref() {
            Some(opencode_session_id) => {
                vec![build_papeliz_acp_session_cancel_line(opencode_session_id)]
            }
            None => Vec::new(),
        }
    }

    fn read_program_message(
        &mut self,
        program_message_line: &str,
    ) -> PapelizSubscriptionProgramMessageReading {
        let mut program_message_reading = PapelizSubscriptionProgramMessageReading::default();
        if self.turn_ended {
            return program_message_reading;
        }
        let Ok(opencode_message) = serde_json::from_str::<Value>(program_message_line.trim())
        else {
            return program_message_reading;
        };
        let opencode_message_params = opencode_message
            .get("params")
            .cloned()
            .unwrap_or(Value::Null);
        match (
            opencode_message.get("method").and_then(Value::as_str),
            opencode_message.get("id"),
        ) {
            (Some(opencode_method_name), Some(json_rpc_request_id)) => self.read_server_request(
                json_rpc_request_id,
                opencode_method_name,
                &opencode_message_params,
                &mut program_message_reading,
            ),
            (Some(opencode_method_name), None) => self.read_notification(
                opencode_method_name,
                &opencode_message_params,
                &mut program_message_reading,
            ),
            (None, Some(json_rpc_response_id)) => self.read_json_rpc_response(
                json_rpc_response_id,
                &opencode_message,
                &mut program_message_reading,
            ),
            (None, None) => {}
        }
        program_message_reading
    }
}

// ---------------------------------------------------------------------------------------------------
// Pure classification & parsing helpers
// ---------------------------------------------------------------------------------------------------

fn strip_ansi_escape_sequences(raw_terminal_text: &str) -> String {
    let mut cleaned_text = String::with_capacity(raw_terminal_text.len());
    let mut characters = raw_terminal_text.chars().peekable();
    while let Some(character) = characters.next() {
        if character == '\u{1b}' && characters.peek() == Some(&'[') {
            characters.next();
            for escape_character in characters.by_ref() {
                if escape_character.is_ascii_alphabetic() {
                    break;
                }
            }
            continue;
        }
        cleaned_text.push(character);
    }
    cleaned_text
}

// Parses `opencode providers list --pure` stdout without touching saved credential files.
// Example signed-in line: `•  OpenCode Go api` with summary `—  1 credentials`.
// Example signed-out summary: `—  0 credentials`.
fn read_papeliz_opencode_providers_list_sign_in_state(
    sign_in_command_output: &PapelizSubscriptionProgramCommandOutput,
) -> PapelizSubscriptionSignInState {
    if sign_in_command_output.program_command_exit_code != Some(0) {
        return PapelizSubscriptionSignInState::Unknown;
    }
    let plain_output_text =
        strip_ansi_escape_sequences(&sign_in_command_output.program_command_standard_output_text);
    let mut reported_credential_count: Option<u64> = None;
    let mut listed_provider_names: Vec<String> = Vec::new();

    for raw_line in plain_output_text.lines() {
        let trimmed_line = raw_line.trim();
        if trimmed_line.is_empty() {
            continue;
        }
        let lower_line = trimmed_line.to_lowercase();
        if lower_line.contains("credential") {
            let line_words: Vec<&str> = lower_line.split_whitespace().collect();
            for word_pair in line_words.windows(2) {
                if word_pair[1].starts_with("credential") {
                    if let Ok(parsed_count) = word_pair[0].parse::<u64>() {
                        reported_credential_count = Some(
                            reported_credential_count
                                .unwrap_or(0)
                                .saturating_add(parsed_count),
                        );
                    }
                }
            }
        }
        if let Some(after_bullet) = trimmed_line
            .strip_prefix('•')
            .or_else(|| trimmed_line.strip_prefix('*'))
            .or_else(|| trimmed_line.strip_prefix('-'))
        {
            let provider_entry = after_bullet.trim();
            if !provider_entry.is_empty() {
                let provider_label = strip_opencode_provider_auth_kind_suffix(provider_entry);
                if !provider_label.is_empty() {
                    listed_provider_names.push(provider_label);
                }
            }
        }
    }

    match reported_credential_count {
        Some(0) if listed_provider_names.is_empty() => PapelizSubscriptionSignInState::NotSignedIn,
        Some(credential_count) if credential_count > 0 || !listed_provider_names.is_empty() => {
            let signed_in_plan_name = if listed_provider_names.len() == 1 {
                Some(listed_provider_names.remove(0))
            } else {
                None
            };
            PapelizSubscriptionSignInState::SignedIn {
                signed_in_plan_name,
            }
        }
        _ if !listed_provider_names.is_empty() => {
            let signed_in_plan_name = if listed_provider_names.len() == 1 {
                Some(listed_provider_names.remove(0))
            } else {
                None
            };
            PapelizSubscriptionSignInState::SignedIn {
                signed_in_plan_name,
            }
        }
        _ => PapelizSubscriptionSignInState::Unknown,
    }
}

fn strip_opencode_provider_auth_kind_suffix(provider_entry_text: &str) -> String {
    let entry_words: Vec<&str> = provider_entry_text.split_whitespace().collect();
    if entry_words.len() >= 2 {
        let last_word_lower = entry_words[entry_words.len() - 1].to_lowercase();
        if matches!(
            last_word_lower.as_str(),
            "api" | "oauth" | "wellknown" | "env" | "key"
        ) {
            return entry_words[..entry_words.len() - 1].join(" ");
        }
    }
    entry_words.join(" ")
}

fn extract_papeliz_opencode_tool_call_name(tool_call_payload: &Value) -> Option<&str> {
    tool_call_payload
        .pointer("/_meta/opencode/tool")
        .and_then(Value::as_str)
        .or_else(|| {
            tool_call_payload
                .pointer("/_meta/toolName")
                .and_then(Value::as_str)
        })
        .or_else(|| tool_call_payload.get("name").and_then(Value::as_str))
        .or_else(|| tool_call_payload.get("title").and_then(Value::as_str))
        .map(str::trim)
        .filter(|tool_name| !tool_name.is_empty())
}

fn describe_papeliz_opencode_tool_call(tool_call_payload: &Value) -> String {
    extract_papeliz_opencode_tool_call_name(tool_call_payload)
        .unwrap_or("an unnamed tool")
        .to_string()
}

fn classify_papeliz_opencode_json_rpc_error(
    request_purpose: PapelizOpencodeJsonRpcRequestPurpose,
    json_rpc_error: &Value,
) -> (PapelizSubscriptionCheckName, String) {
    let error_code = json_rpc_error.get("code").and_then(Value::as_i64);
    let error_message = json_rpc_error
        .get("message")
        .and_then(Value::as_str)
        .unwrap_or_default();
    let error_data = json_rpc_error
        .get("data")
        .and_then(Value::as_str)
        .unwrap_or_default();
    let combined_error_lower = format!("{error_message} {error_data}").to_lowercase();

    let is_auth_error = error_code == Some(PAPELIZ_OPENCODE_AUTH_REQUIRED_ERROR_CODE)
        || [
            "invalid credential",
            "invalid api key",
            "unauthorized",
            "authentication required",
            "not signed in",
            "not authenticated",
            "login required",
            "auth_required",
            "401",
        ]
        .iter()
        .any(|auth_marker| combined_error_lower.contains(auth_marker));
    if is_auth_error {
        return (
            PapelizSubscriptionCheckName::SignIn,
            format!(
                "{PAPELIZ_OPENCODE_PROGRAM_DISPLAY_NAME} rejected your sign-in. Sign in with {PAPELIZ_OPENCODE_SIGN_IN_COMMAND_TEXT}, then try again."
            ),
        );
    }

    let is_usage_limit_error = [
        "rate limit",
        "rate_limit",
        "usage limit",
        "plan limit",
        "quota",
        "429",
        "too many requests",
        "credit",
        "budget exceeded",
    ]
    .iter()
    .any(|usage_marker| combined_error_lower.contains(usage_marker));
    if is_usage_limit_error {
        return (
            PapelizSubscriptionCheckName::Usage,
            format_papeliz_acp_failure_detail(
                "OpenCode reached a usage limit.",
                PAPELIZ_OPENCODE_PROGRAM_DISPLAY_NAME,
                error_message,
            ),
        );
    }

    let is_tools_off_error = ["permission denied", "tool disabled", "tool not allowed"]
        .iter()
        .any(|tool_marker| combined_error_lower.contains(tool_marker));
    if is_tools_off_error {
        return (
            PapelizSubscriptionCheckName::ToolsOff,
            format_papeliz_acp_failure_detail(
                "OpenCode stopped because a tool wasn't allowed.",
                PAPELIZ_OPENCODE_PROGRAM_DISPLAY_NAME,
                error_message,
            ),
        );
    }

    let (subscription_check_name, papeliz_failure_sentence) = match request_purpose {
        PapelizOpencodeJsonRpcRequestPurpose::Initialize => (
            PapelizSubscriptionCheckName::Start,
            "OpenCode refused Papeliz's connection.",
        ),
        PapelizOpencodeJsonRpcRequestPurpose::SessionNew => (
            PapelizSubscriptionCheckName::Start,
            "OpenCode didn't open a session for the message.",
        ),
        PapelizOpencodeJsonRpcRequestPurpose::SessionSetModel => (
            PapelizSubscriptionCheckName::Start,
            "OpenCode didn't switch to the chosen model.",
        ),
        PapelizOpencodeJsonRpcRequestPurpose::SessionPrompt => (
            PapelizSubscriptionCheckName::Turn,
            "OpenCode couldn't finish the message.",
        ),
    };
    (
        subscription_check_name,
        format_papeliz_acp_failure_detail(
            papeliz_failure_sentence,
            PAPELIZ_OPENCODE_PROGRAM_DISPLAY_NAME,
            error_message,
        ),
    )
}

// ---------------------------------------------------------------------------------------------------
// Recorded-fixture unit tests
// ---------------------------------------------------------------------------------------------------

#[cfg(test)]
mod tests {
    use std::path::PathBuf;

    use super::*;
    use crate::papeliz_desktop_subscription_driver_contract::{
        PapelizNoteToolServerLaunch, PapelizSubscriptionProgramSettings,
    };

    fn sample_note_tool_server_launch() -> PapelizNoteToolServerLaunch {
        PapelizNoteToolServerLaunch {
            note_tool_server_command_path: PathBuf::from(r"C:\Program Files\Papeliz\Papeliz.exe"),
            note_tool_server_arguments: vec!["--papeliz-note-tool-server".to_string()],
            note_tool_server_environment: vec![
                (
                    "PAPELIZ_NOTE_TOOL_SERVER_LINK_PIPE_NAME".to_string(),
                    r"\\.\pipe\papeliz-note-tools-0123456789abcdef".to_string(),
                ),
                (
                    "PAPELIZ_NOTE_TOOL_SERVER_LINK_SECRET".to_string(),
                    "secret-turn-token".to_string(),
                ),
            ],
        }
    }

    fn sample_turn_request(chosen_model_name: Option<&str>) -> PapelizSubscriptionTurnRequest {
        PapelizSubscriptionTurnRequest {
            subscription_program_id: PapelizSubscriptionProgramId::Opencode,
            subscription_program_settings: PapelizSubscriptionProgramSettings::default(),
            papeliz_chat_session_id: "chat-session-opencode-1".to_string(),
            subscription_turn_text: "Summarize my garden note.".to_string(),
            subscription_turn_picture_data_urls: Vec::new(),
            papeliz_assistant_instructions_text:
                "You are Papeliz's note assistant. Use only Papeliz vault note tools.".to_string(),
            earlier_conversation_text: None,
            chosen_model_name: chosen_model_name.map(str::to_string),
            note_tool_definitions_json: json!([
                {
                    "type": "function",
                    "function": {
                        "name": "readVaultNote",
                        "description": "Read a vault note.",
                        "parameters": { "type": "object", "properties": {} }
                    }
                },
                {
                    "type": "function",
                    "function": {
                        "name": "searchVaultNotes",
                        "description": "Search vault notes.",
                        "parameters": { "type": "object", "properties": {} }
                    }
                }
            ])
            .to_string(),
        }
    }

    fn sample_protocol_session_context(
        with_note_tools: bool,
    ) -> PapelizSubscriptionProtocolSessionContext {
        PapelizSubscriptionProtocolSessionContext {
            runner_working_folder_path: PathBuf::from(r"C:\Users\example\Papeliz\opencode-work"),
            papeliz_app_version_text: "1.0.0".to_string(),
            note_tool_server_launch: with_note_tools.then(sample_note_tool_server_launch),
        }
    }

    fn recorded_opencode_initialize_response_line() -> String {
        json!({
            "jsonrpc": "2.0",
            "id": 1,
            "result": {
                "protocolVersion": 1,
                "agentCapabilities": {
                    "loadSession": true,
                    "mcpCapabilities": { "http": true, "sse": true },
                    "promptCapabilities": { "embeddedContext": true, "image": true },
                    "sessionCapabilities": { "close": {}, "fork": {}, "list": {}, "resume": {} }
                },
                "authMethods": [{
                    "id": "opencode-login",
                    "name": "Login with opencode",
                    "description": "Run `opencode auth login` in the terminal"
                }],
                "agentInfo": {
                    "name": "OpenCode",
                    "version": "1.18.31"
                }
            }
        })
        .to_string()
    }

    fn recorded_opencode_session_new_response_line() -> String {
        json!({
            "jsonrpc": "2.0",
            "id": 2,
            "result": {
                "sessionId": "ses_opencode_recorded_01",
                "configOptions": [
                    {
                        "id": "model",
                        "name": "Model",
                        "category": "model",
                        "type": "select",
                        "currentValue": "opencode/big-pickle",
                        "options": [
                            { "value": "opencode/big-pickle", "name": "OpenCode/Big Pickle" },
                            { "value": "opencode-go/glm-5", "name": "OpenCode Go/GLM 5" }
                        ]
                    },
                    {
                        "id": "mode",
                        "name": "Session Mode",
                        "category": "mode",
                        "type": "select",
                        "currentValue": "build"
                    }
                ]
            }
        })
        .to_string()
    }

    #[test]
    fn opencode_driver_pins_tested_version_range_and_parses_version_output() {
        let driver = PapelizSubscriptionDriverOpencode;
        assert_eq!(
            driver.subscription_program_id(),
            PapelizSubscriptionProgramId::Opencode
        );
        assert_eq!(driver.program_file_stem(), "opencode");
        assert_eq!(driver.sign_in_command_text(), "opencode auth login");
        assert_eq!(driver.update_command_text(), "opencode upgrade");

        let parsed_version = driver
            .read_program_version(&PapelizSubscriptionProgramCommandOutput {
                program_command_exit_code: Some(0),
                program_command_standard_output_text: "1.18.31\n".to_string(),
            })
            .expect("1.18.31 version output should parse");
        assert_eq!(
            parsed_version,
            PapelizSubscriptionProgramVersionNumbers {
                major_version_number: 1,
                minor_version_number: 18,
                patch_version_number: 31,
            }
        );

        let supported_range = driver.supported_version_range();
        assert!(supported_range.includes_program_version(parsed_version));
        assert!(supported_range.includes_program_version(
            PapelizSubscriptionProgramVersionNumbers {
                major_version_number: 1,
                minor_version_number: 18,
                patch_version_number: 99,
            }
        ));
        assert!(!supported_range.includes_program_version(
            PapelizSubscriptionProgramVersionNumbers {
                major_version_number: 1,
                minor_version_number: 18,
                patch_version_number: 30,
            }
        ));
        assert!(!supported_range.includes_program_version(
            PapelizSubscriptionProgramVersionNumbers {
                major_version_number: 1,
                minor_version_number: 19,
                patch_version_number: 0,
            }
        ));
        assert_eq!(
            driver.read_program_version(&PapelizSubscriptionProgramCommandOutput {
                program_command_exit_code: Some(1),
                program_command_standard_output_text: "1.18.31\n".to_string(),
            }),
            None
        );
    }

    #[test]
    fn opencode_launch_generates_unique_csprng_passwords_and_hardened_env() {
        let driver = PapelizSubscriptionDriverOpencode;
        let launch_context = PapelizSubscriptionLaunchContext {
            runner_working_folder_path: PathBuf::from(r"C:\Users\example\Papeliz\opencode-work"),
            program_profile_folder_path: Some(PathBuf::from(r"C:\Users\example\OpenCodeProfile")),
            note_tool_server_launch: Some(sample_note_tool_server_launch()),
            own_tool_server_names_to_turn_off: vec![
                "userFilesystem".to_string(),
                "userGithub".to_string(),
            ],
        };

        let first_launch = driver.program_launch(&launch_context);
        let second_launch = driver.program_launch(&launch_context);

        assert_eq!(
            first_launch.program_launch_arguments,
            vec![
                "acp",
                "--pure",
                "--port",
                "0",
                "--hostname",
                "127.0.0.1",
                "--cwd",
                r"C:\Users\example\Papeliz\opencode-work",
            ]
        );
        assert!(!first_launch
            .program_launch_arguments
            .iter()
            .any(|argument| argument == "--auto" || argument == "--mdns" || argument == "--cors"));

        let first_env: HashMap<&str, &str> = first_launch
            .program_environment_additions
            .iter()
            .map(|(key, value)| (key.as_str(), value.as_str()))
            .collect();
        let second_env: HashMap<&str, &str> = second_launch
            .program_environment_additions
            .iter()
            .map(|(key, value)| (key.as_str(), value.as_str()))
            .collect();

        assert_eq!(first_env.get("OPENCODE_SERVER_USERNAME"), Some(&"papeliz"));
        let first_password = first_env
            .get("OPENCODE_SERVER_PASSWORD")
            .expect("OPENCODE_SERVER_PASSWORD must be set");
        let second_password = second_env
            .get("OPENCODE_SERVER_PASSWORD")
            .expect("OPENCODE_SERVER_PASSWORD must be set");
        assert_eq!(first_password.len(), 64);
        assert_eq!(second_password.len(), 64);
        assert!(first_password
            .chars()
            .all(|character| character.is_ascii_hexdigit()));
        assert_ne!(
            first_password, second_password,
            "each launch must use a fresh 32-byte CSPRNG password"
        );

        for (expected_flag_name, expected_flag_value) in
            PAPELIZ_OPENCODE_ISOLATION_ENVIRONMENT_VARIABLES
        {
            assert_eq!(
                first_env.get(expected_flag_name),
                Some(&expected_flag_value)
            );
        }

        // Profile folder maps XDG variables only, never HOME.
        assert!(!first_env.contains_key("HOME"));
        assert!(!first_env.contains_key("USERPROFILE"));
        assert_eq!(
            first_env.get("XDG_CONFIG_HOME"),
            Some(&r"C:\Users\example\OpenCodeProfile\xdg-config")
        );
        assert_eq!(
            first_env.get("XDG_DATA_HOME"),
            Some(&r"C:\Users\example\OpenCodeProfile\xdg-data")
        );
        assert_eq!(
            first_env.get("XDG_CACHE_HOME"),
            Some(&r"C:\Users\example\OpenCodeProfile\xdg-cache")
        );
        assert_eq!(
            first_env.get("XDG_STATE_HOME"),
            Some(&r"C:\Users\example\OpenCodeProfile\xdg-state")
        );

        let config_content_text = first_env
            .get("OPENCODE_CONFIG_CONTENT")
            .expect("OPENCODE_CONFIG_CONTENT must be set");
        // `"*":"deny"` must appear before every `"papeliz_*"` allow rule for last-match-wins.
        let deny_star_index = config_content_text
            .find(r#""*":"deny""#)
            .expect("permission must include wildcard deny");
        let allow_read_index = config_content_text
            .find(r#""papeliz_readVaultNote":"allow""#)
            .expect("permission must include canonical Papeliz note tools");
        assert!(deny_star_index < allow_read_index);

        let parsed_config: Value =
            serde_json::from_str(config_content_text).expect("config JSON must parse");
        assert_eq!(parsed_config["autoupdate"], json!(false));
        assert_eq!(parsed_config["share"], json!("disabled"));
        assert_eq!(parsed_config["snapshot"], json!(false));
        assert_eq!(parsed_config["instructions"], json!([]));
        assert_eq!(parsed_config["permission"]["*"], json!("deny"));
        assert_eq!(
            parsed_config["permission"]["papeliz_readVaultNote"],
            json!("allow")
        );
        assert_eq!(
            parsed_config["permission"]["papeliz_proposeVaultEntriesTrash"],
            json!("allow")
        );
        assert_eq!(
            parsed_config["mcp"]["userFilesystem"]["enabled"],
            json!(false)
        );
        assert_eq!(parsed_config["mcp"]["userGithub"]["enabled"], json!(false));
    }

    #[test]
    fn opencode_config_content_denies_all_tools_when_note_tool_server_is_absent() {
        let config_json = build_papeliz_opencode_config_content_json(false, &[]);
        let parsed_config: Value =
            serde_json::from_str(&config_json).expect("config JSON must parse");
        assert_eq!(parsed_config["permission"], json!({ "*": "deny" }));
        assert!(parsed_config.get("mcp").is_none());
    }

    #[test]
    fn opencode_own_tool_server_reader_parses_config_and_rejects_papeliz_collision() {
        let driver = PapelizSubscriptionDriverOpencode;
        let listed_servers = driver
            .read_own_tool_server_names(&PapelizSubscriptionProgramCommandOutput {
                program_command_exit_code: Some(0),
                program_command_standard_output_text: json!({
                    "mcp": {
                        "zeta": { "type": "local", "command": ["node", "-v"], "enabled": true },
                        "alpha": { "type": "remote", "url": "https://example.invalid/mcp", "enabled": false }
                    },
                    "plugin": []
                })
                .to_string(),
            })
            .expect("valid debug config should list configured MCP server names");
        assert_eq!(listed_servers, vec!["alpha", "zeta"]);

        let no_mcp_servers = driver
            .read_own_tool_server_names(&PapelizSubscriptionProgramCommandOutput {
                program_command_exit_code: Some(0),
                program_command_standard_output_text: json!({ "agent": {}, "plugin": [] })
                    .to_string(),
            })
            .expect("missing mcp key means zero user MCP servers");
        assert!(no_mcp_servers.is_empty());

        let colliding_error = driver
            .read_own_tool_server_names(&PapelizSubscriptionProgramCommandOutput {
                program_command_exit_code: Some(0),
                program_command_standard_output_text: json!({
                    "mcp": {
                        "Papeliz": { "type": "local", "command": ["node", "-v"] }
                    }
                })
                .to_string(),
            })
            .expect_err("user MCP server named papeliz must fail closed");
        assert!(colliding_error.contains("papeliz"));

        assert!(driver
            .read_own_tool_server_names(&PapelizSubscriptionProgramCommandOutput {
                program_command_exit_code: Some(1),
                program_command_standard_output_text: String::new(),
            })
            .is_err());
    }

    #[test]
    fn opencode_providers_list_parser_distinguishes_signed_out_and_signed_in_output() {
        let driver = PapelizSubscriptionDriverOpencode;

        let signed_out_state =
            driver.read_sign_in_command_output(&PapelizSubscriptionProgramCommandOutput {
                program_command_exit_code: Some(0),
                program_command_standard_output_text:
                    "\u{1b}[90mT\u{1b}[39m  Credentials \u{1b}[90m~\\opencode\\auth.json\n\u{1b}[90m|\u{1b}[39m\n\u{1b}[90m—\u{1b}[39m  0 credentials\n\n"
                        .to_string(),
            });
        assert_eq!(
            signed_out_state,
            PapelizSubscriptionSignInState::NotSignedIn
        );

        let signed_in_state =
            driver.read_sign_in_command_output(&PapelizSubscriptionProgramCommandOutput {
                program_command_exit_code: Some(0),
                program_command_standard_output_text:
                    "\u{1b}[90mT\u{1b}[39m  Credentials \u{1b}[90m~\\opencode\\auth.json\n\u{1b}[90m|\u{1b}[39m\n\u{1b}[34m•\u{1b}[39m  OpenCode Go \u{1b}[90mapi\n\u{1b}[90m|\u{1b}[39m\n\u{1b}[90m—\u{1b}[39m  1 credentials\n\n"
                        .to_string(),
            });
        assert_eq!(
            signed_in_state,
            PapelizSubscriptionSignInState::SignedIn {
                signed_in_plan_name: Some("OpenCode Go".to_string()),
            }
        );

        let command_failed_state =
            driver.read_sign_in_command_output(&PapelizSubscriptionProgramCommandOutput {
                program_command_exit_code: Some(1),
                program_command_standard_output_text: String::new(),
            });
        assert_eq!(
            command_failed_state,
            PapelizSubscriptionSignInState::Unknown
        );
    }

    #[test]
    fn opencode_acp_session_runs_full_turn_with_model_switch_mcp_and_usage_update() {
        let driver = PapelizSubscriptionDriverOpencode;
        let mut session = driver.open_protocol_session(
            sample_protocol_session_context(true),
            PapelizSubscriptionConnectionPurpose::Turn(Box::new(sample_turn_request(Some(
                "opencode-go/glm-5",
            )))),
        );

        // 1. Opening message: initialize with honest clientInfo and fs/terminal disabled.
        let opening_lines = session.connection_opening_messages();
        assert_eq!(opening_lines.len(), 1);
        let init_request: Value = serde_json::from_str(&opening_lines[0]).unwrap();
        assert_eq!(init_request["method"], json!("initialize"));
        assert_eq!(
            init_request["params"]["clientInfo"]["name"],
            json!("papeliz")
        );
        assert_eq!(
            init_request["params"]["clientInfo"]["title"],
            json!("Papeliz")
        );
        assert_eq!(
            init_request["params"]["clientInfo"]["version"],
            json!("1.0.0")
        );
        assert_eq!(
            init_request["params"]["clientCapabilities"],
            json!({
                "fs": { "readTextFile": false, "writeTextFile": false },
                "terminal": false
            })
        );

        // 2. initialize response triggers session/new registering Papeliz's stdio MCP server.
        let after_init =
            session.read_program_message(&recorded_opencode_initialize_response_line());
        assert_eq!(after_init.replies_to_program.len(), 1);
        let session_new_request: Value =
            serde_json::from_str(&after_init.replies_to_program[0]).unwrap();
        assert_eq!(session_new_request["method"], json!("session/new"));
        assert_eq!(
            session_new_request["params"]["mcpServers"][0]["name"],
            json!("papeliz")
        );
        assert_eq!(
            session_new_request["params"]["mcpServers"][0]["args"],
            json!(["--papeliz-note-tool-server"])
        );

        // 3. session/new response differs from chosen model -> sends session/set_config_option.
        let after_session_new =
            session.read_program_message(&recorded_opencode_session_new_response_line());
        assert!(after_session_new.protocol_progress.is_empty());
        assert_eq!(after_session_new.replies_to_program.len(), 1);
        let set_model_request: Value =
            serde_json::from_str(&after_session_new.replies_to_program[0]).unwrap();
        assert_eq!(
            set_model_request["method"],
            json!("session/set_config_option")
        );
        assert_eq!(
            set_model_request["params"],
            json!({
                "sessionId": "ses_opencode_recorded_01",
                "configId": "model",
                "value": "opencode-go/glm-5"
            })
        );

        // 4. session/set_config_option response opens connection and passes ToolsOff check.
        let after_set_model = session.read_program_message(
            &json!({
                "jsonrpc": "2.0",
                "id": 3,
                "result": {
                    "configOptions": [{
                        "id": "model",
                        "category": "model",
                        "currentValue": "opencode-go/glm-5"
                    }]
                }
            })
            .to_string(),
        );
        assert!(after_set_model.protocol_progress.iter().any(|progress| {
            matches!(
                progress,
                PapelizSubscriptionProtocolProgress::ToolsOffChecked {
                    tools_off_check_passed: true,
                    ..
                }
            )
        }));
        assert!(after_set_model
            .protocol_progress
            .contains(&PapelizSubscriptionProtocolProgress::ConnectionOpened));

        // 5. Turn prompt includes instructions and user message.
        let turn_start_lines = session.turn_start_messages();
        assert_eq!(turn_start_lines.len(), 1);
        let prompt_request: Value = serde_json::from_str(&turn_start_lines[0]).unwrap();
        assert_eq!(prompt_request["method"], json!("session/prompt"));
        assert_eq!(
            prompt_request["params"]["sessionId"],
            json!("ses_opencode_recorded_01")
        );
        assert_eq!(
            prompt_request["params"]["prompt"].as_array().unwrap().len(),
            2
        );

        // 6. Recorded initial usage_update (used: 0, size: 1_000_000) records context window,
        //    followed by allowed Papeliz tool call + text deltas + non-zero usage_update.
        let initial_usage = session.read_program_message(
            &json!({
                "jsonrpc": "2.0",
                "method": "session/update",
                "params": {
                    "sessionId": "ses_opencode_recorded_01",
                    "update": {
                        "sessionUpdate": "usage_update",
                        "used": 0,
                        "size": 1000000,
                        "cost": { "amount": 0, "currency": "USD" }
                    }
                }
            })
            .to_string(),
        );
        assert!(initial_usage.turn_events.is_empty());

        let allowed_tool_update = session.read_program_message(
            &json!({
                "jsonrpc": "2.0",
                "method": "session/update",
                "params": {
                    "sessionId": "ses_opencode_recorded_01",
                    "update": {
                        "sessionUpdate": "tool_call",
                        "toolCallId": "tc-1",
                        "title": "papeliz_readVaultNote",
                        "kind": "other"
                    }
                }
            })
            .to_string(),
        );
        assert!(allowed_tool_update.turn_events.is_empty());

        let chunk_reading = session.read_program_message(
            &json!({
                "jsonrpc": "2.0",
                "method": "session/update",
                "params": {
                    "sessionId": "ses_opencode_recorded_01",
                    "update": {
                        "sessionUpdate": "agent_message_chunk",
                        "content": { "type": "text", "text": "Water twice a week." }
                    }
                }
            })
            .to_string(),
        );
        assert_eq!(
            chunk_reading.turn_events,
            vec![PapelizSubscriptionTurnEvent::AnswerTextDelta {
                answer_text_delta: "Water twice a week.".to_string(),
            }]
        );

        let updated_usage = session.read_program_message(
            &json!({
                "jsonrpc": "2.0",
                "method": "session/update",
                "params": {
                    "sessionId": "ses_opencode_recorded_01",
                    "update": {
                        "sessionUpdate": "usage_update",
                        "used": 2400,
                        "size": 1000000
                    }
                }
            })
            .to_string(),
        );
        assert!(updated_usage.turn_events.is_empty());

        // 7. session/prompt completion emits the full recorded usage once, then TurnFinished.
        let finished = session.read_program_message(
            &json!({
                "jsonrpc": "2.0",
                "id": 4,
                "result": { "stopReason": "end_turn" }
            })
            .to_string(),
        );
        assert_eq!(
            finished.turn_events,
            vec![
                PapelizSubscriptionTurnEvent::TokenUsage {
                    input_token_count: 2400,
                    output_token_count: 0,
                    context_window_token_count: Some(1_000_000),
                },
                PapelizSubscriptionTurnEvent::TurnFinished,
            ]
        );
        assert_eq!(
            finished.protocol_progress,
            vec![PapelizSubscriptionProtocolProgress::TurnEnded]
        );
    }

    #[test]
    fn opencode_acp_session_refuses_non_papeliz_permission_fs_and_terminal_requests_fail_closed() {
        let driver = PapelizSubscriptionDriverOpencode;

        // Case 1: session/request_permission for built-in bash is rejected and stops at ToolsOff.
        let mut permission_session = driver.open_protocol_session(
            sample_protocol_session_context(true),
            PapelizSubscriptionConnectionPurpose::Turn(Box::new(sample_turn_request(None))),
        );
        let _ = permission_session.connection_opening_messages();
        let _ =
            permission_session.read_program_message(&recorded_opencode_initialize_response_line());
        let _ =
            permission_session.read_program_message(&recorded_opencode_session_new_response_line());

        let refused_permission = permission_session.read_program_message(
            &json!({
                "jsonrpc": "2.0",
                "id": 99,
                "method": "session/request_permission",
                "params": {
                    "sessionId": "ses_opencode_recorded_01",
                    "toolCall": {
                        "toolCallId": "tc-bash",
                        "title": "bash",
                        "kind": "execute"
                    },
                    "options": [
                        { "optionId": "allow-once", "kind": "allow_once", "name": "Allow" },
                        { "optionId": "reject-once", "kind": "reject_once", "name": "Reject" }
                    ]
                }
            })
            .to_string(),
        );
        assert_eq!(refused_permission.replies_to_program.len(), 2);
        let reply_value: Value =
            serde_json::from_str(&refused_permission.replies_to_program[0]).unwrap();
        assert_eq!(reply_value["id"], json!(99));
        assert_eq!(
            reply_value["result"]["outcome"],
            json!({ "outcome": "selected", "optionId": "reject-once" })
        );
        let cancel_value: Value =
            serde_json::from_str(&refused_permission.replies_to_program[1]).unwrap();
        assert_eq!(cancel_value["method"], json!("session/cancel"));
        assert!(matches!(
            refused_permission.turn_events.as_slice(),
            [PapelizSubscriptionTurnEvent::TurnFailed {
                subscription_check_name: PapelizSubscriptionCheckName::ToolsOff,
                ..
            }]
        ));

        // Case 2: fs/read_text_file callback is refused with -32601 and stops at ToolsOff.
        let mut fs_session = driver.open_protocol_session(
            sample_protocol_session_context(true),
            PapelizSubscriptionConnectionPurpose::Turn(Box::new(sample_turn_request(None))),
        );
        let _ = fs_session.connection_opening_messages();
        let _ = fs_session.read_program_message(&recorded_opencode_initialize_response_line());
        let _ = fs_session.read_program_message(&recorded_opencode_session_new_response_line());
        let refused_fs = fs_session.read_program_message(
            &json!({
                "jsonrpc": "2.0",
                "id": 100,
                "method": "fs/read_text_file",
                "params": { "path": "C:\\secret.txt" }
            })
            .to_string(),
        );
        let fs_reply: Value = serde_json::from_str(&refused_fs.replies_to_program[0]).unwrap();
        assert_eq!(fs_reply["error"]["code"], json!(-32601));
        assert!(matches!(
            refused_fs.turn_events.as_slice(),
            [PapelizSubscriptionTurnEvent::TurnFailed {
                subscription_check_name: PapelizSubscriptionCheckName::ToolsOff,
                ..
            }]
        ));

        // Case 3: terminal/create callback is refused with -32601 and stops at ToolsOff.
        let mut terminal_session = driver.open_protocol_session(
            sample_protocol_session_context(true),
            PapelizSubscriptionConnectionPurpose::Turn(Box::new(sample_turn_request(None))),
        );
        let _ = terminal_session.connection_opening_messages();
        let _ =
            terminal_session.read_program_message(&recorded_opencode_initialize_response_line());
        let _ =
            terminal_session.read_program_message(&recorded_opencode_session_new_response_line());
        let refused_terminal = terminal_session.read_program_message(
            &json!({
                "jsonrpc": "2.0",
                "id": 101,
                "method": "terminal/create",
                "params": { "command": "whoami" }
            })
            .to_string(),
        );
        let terminal_reply: Value =
            serde_json::from_str(&refused_terminal.replies_to_program[0]).unwrap();
        assert_eq!(terminal_reply["error"]["code"], json!(-32601));
        assert!(matches!(
            refused_terminal.turn_events.as_slice(),
            [PapelizSubscriptionTurnEvent::TurnFailed {
                subscription_check_name: PapelizSubscriptionCheckName::ToolsOff,
                ..
            }]
        ));
    }

    #[test]
    fn opencode_acp_session_refuses_write_note_tool_outside_turn_allowlist() {
        let driver = PapelizSubscriptionDriverOpencode;
        // sample_turn_request only allows readVaultNote and searchVaultNotes (Ask/Plan mode).
        let mut session = driver.open_protocol_session(
            sample_protocol_session_context(true),
            PapelizSubscriptionConnectionPurpose::Turn(Box::new(sample_turn_request(None))),
        );
        let _ = session.connection_opening_messages();
        let _ = session.read_program_message(&recorded_opencode_initialize_response_line());
        let _ = session.read_program_message(&recorded_opencode_session_new_response_line());

        let disallowed_write = session.read_program_message(
            &json!({
                "jsonrpc": "2.0",
                "id": 77,
                "method": "session/request_permission",
                "params": {
                    "sessionId": "ses_opencode_recorded_01",
                    "toolCall": {
                        "toolCallId": "tc-write",
                        "title": "papeliz_proposeVaultNoteEdit",
                        "kind": "other"
                    },
                    "options": [
                        { "optionId": "allow-once", "kind": "allow_once", "name": "Allow" },
                        { "optionId": "reject-once", "kind": "reject_once", "name": "Reject" }
                    ]
                }
            })
            .to_string(),
        );
        assert!(matches!(
            disallowed_write.turn_events.as_slice(),
            [PapelizSubscriptionTurnEvent::TurnFailed {
                subscription_check_name: PapelizSubscriptionCheckName::ToolsOff,
                ..
            }]
        ));
    }

    #[test]
    fn opencode_acp_session_maps_invalid_credential_401_to_sign_in_check() {
        let driver = PapelizSubscriptionDriverOpencode;
        let mut session = driver.open_protocol_session(
            sample_protocol_session_context(true),
            PapelizSubscriptionConnectionPurpose::Turn(Box::new(sample_turn_request(None))),
        );
        let _ = session.connection_opening_messages();
        let _ = session.read_program_message(&recorded_opencode_initialize_response_line());
        let _ = session.read_program_message(&recorded_opencode_session_new_response_line());
        let _ = session.turn_start_messages();

        // Recorded error from OpenCode Go when a saved credential is rejected with HTTP 401.
        let auth_failure = session.read_program_message(
            &json!({
                "jsonrpc": "2.0",
                "id": 3,
                "error": {
                    "code": -32603,
                    "message": "Internal error: Invalid credential"
                }
            })
            .to_string(),
        );
        assert!(auth_failure.protocol_progress.contains(
            &PapelizSubscriptionProtocolProgress::SignInRead {
                sign_in_state: PapelizSubscriptionSignInState::NotSignedIn,
            }
        ));
        assert!(matches!(
            auth_failure.turn_events.as_slice(),
            [PapelizSubscriptionTurnEvent::TurnFailed {
                subscription_check_name: PapelizSubscriptionCheckName::SignIn,
                ref turn_failure_detail,
            }] if turn_failure_detail.contains("opencode auth login")
        ));
    }

    #[test]
    fn opencode_acp_session_sends_session_cancel_and_completes_cleanly_on_user_stop() {
        let driver = PapelizSubscriptionDriverOpencode;
        let mut session = driver.open_protocol_session(
            sample_protocol_session_context(true),
            PapelizSubscriptionConnectionPurpose::Turn(Box::new(sample_turn_request(None))),
        );
        let _ = session.connection_opening_messages();
        let _ = session.read_program_message(&recorded_opencode_initialize_response_line());
        let _ = session.read_program_message(&recorded_opencode_session_new_response_line());
        let _ = session.turn_start_messages();

        let cancel_lines = session.turn_cancel_messages();
        assert_eq!(cancel_lines.len(), 1);
        let cancel_json: Value = serde_json::from_str(&cancel_lines[0]).unwrap();
        assert_eq!(cancel_json["method"], json!("session/cancel"));
        assert_eq!(
            cancel_json["params"]["sessionId"],
            json!("ses_opencode_recorded_01")
        );

        let cancelled_result = session.read_program_message(
            &json!({
                "jsonrpc": "2.0",
                "id": 3,
                "result": { "stopReason": "cancelled" }
            })
            .to_string(),
        );
        assert_eq!(
            cancelled_result.turn_events,
            vec![PapelizSubscriptionTurnEvent::TurnFinished]
        );
    }

    #[test]
    fn opencode_acp_session_picks_only_allow_once_for_papeliz_note_tools_and_rejects_allow_always_only(
    ) {
        let driver = PapelizSubscriptionDriverOpencode;

        // Case 1: canonical Papeliz tool in the turn allowlist selects `allow_once`, never `allow_always`.
        let mut session = driver.open_protocol_session(
            sample_protocol_session_context(true),
            PapelizSubscriptionConnectionPurpose::Turn(Box::new(sample_turn_request(None))),
        );
        let _ = session.connection_opening_messages();
        let _ = session.read_program_message(&recorded_opencode_initialize_response_line());
        let _ = session.read_program_message(&recorded_opencode_session_new_response_line());

        let allowed_once = session.read_program_message(
            &json!({
                "jsonrpc": "2.0",
                "id": 44,
                "method": "session/request_permission",
                "params": {
                    "sessionId": "ses_opencode_recorded_01",
                    "toolCall": {
                        "toolCallId": "tc-note-1",
                        "title": "papeliz_readVaultNote",
                        "kind": "other"
                    },
                    "options": [
                        { "optionId": "always", "kind": "allow_always", "name": "Always allow" },
                        { "optionId": "once", "kind": "allow_once", "name": "Allow once" }
                    ]
                }
            })
            .to_string(),
        );
        assert!(allowed_once.turn_events.is_empty());
        assert_eq!(allowed_once.replies_to_program.len(), 1);
        let allow_reply: Value = serde_json::from_str(&allowed_once.replies_to_program[0]).unwrap();
        assert_eq!(
            allow_reply["result"]["outcome"],
            json!({ "outcome": "selected", "optionId": "once" })
        );

        // Case 2: if only `allow_always` is offered, fail closed with cancelled + ToolsOff.
        let always_only = session.read_program_message(
            &json!({
                "jsonrpc": "2.0",
                "id": 45,
                "method": "session/request_permission",
                "params": {
                    "sessionId": "ses_opencode_recorded_01",
                    "toolCall": {
                        "toolCallId": "tc-note-2",
                        "title": "papeliz_readVaultNote",
                        "kind": "other"
                    },
                    "options": [
                        { "optionId": "always", "kind": "allow_always", "name": "Always allow" }
                    ]
                }
            })
            .to_string(),
        );
        let cancel_reply: Value = serde_json::from_str(&always_only.replies_to_program[0]).unwrap();
        assert_eq!(
            cancel_reply["result"]["outcome"],
            json!({ "outcome": "cancelled" })
        );
        assert!(matches!(
            always_only.turn_events.as_slice(),
            [PapelizSubscriptionTurnEvent::TurnFailed {
                subscription_check_name: PapelizSubscriptionCheckName::ToolsOff,
                ..
            }]
        ));
    }

    #[test]
    fn opencode_acp_session_supports_images_context_window_override_and_clean_sign_in_check() {
        let driver = PapelizSubscriptionDriverOpencode;

        // SignInCheck ends after initialize without opening a session in OpenCode's database.
        let mut sign_in_session = driver.open_protocol_session(
            sample_protocol_session_context(false),
            PapelizSubscriptionConnectionPurpose::SignInCheck,
        );
        let _ = sign_in_session.connection_opening_messages();
        let after_sign_in_init =
            sign_in_session.read_program_message(&recorded_opencode_initialize_response_line());
        assert!(after_sign_in_init.replies_to_program.is_empty());
        assert!(after_sign_in_init
            .protocol_progress
            .contains(&PapelizSubscriptionProtocolProgress::TurnEnded));

        // Turn with an image attachment and a custom context window override.
        let mut turn_request = sample_turn_request(None);
        turn_request
            .subscription_turn_picture_data_urls
            .push("data:image/png;base64,iVBORw0KGgo=".to_string());
        turn_request
            .subscription_program_settings
            .context_window_token_count_override = Some(128_000);

        let mut turn_session = driver.open_protocol_session(
            sample_protocol_session_context(true),
            PapelizSubscriptionConnectionPurpose::Turn(Box::new(turn_request)),
        );
        let _ = turn_session.connection_opening_messages();
        let _ = turn_session.read_program_message(&recorded_opencode_initialize_response_line());
        let _ = turn_session.read_program_message(&recorded_opencode_session_new_response_line());
        let prompt_lines = turn_session.turn_start_messages();
        let prompt_json: Value = serde_json::from_str(&prompt_lines[0]).unwrap();
        let prompt_blocks = prompt_json["params"]["prompt"].as_array().unwrap();
        assert!(prompt_blocks.iter().any(|block| {
            block["type"] == json!("image")
                && block["mimeType"] == json!("image/png")
                && block["data"] == json!("iVBORw0KGgo=")
        }));

        let usage_event = turn_session.read_program_message(
            &json!({
                "jsonrpc": "2.0",
                "method": "session/update",
                "params": {
                    "sessionId": "ses_opencode_recorded_01",
                    "update": {
                        "sessionUpdate": "usage_update",
                        "used": 900,
                        "size": 1000000
                    }
                }
            })
            .to_string(),
        );
        assert!(usage_event.turn_events.is_empty());

        let finished_turn = turn_session.read_program_message(
            &json!({
                "jsonrpc": "2.0",
                "id": 3,
                "result": { "stopReason": "end_turn" }
            })
            .to_string(),
        );
        assert_eq!(
            finished_turn.turn_events,
            vec![
                PapelizSubscriptionTurnEvent::TokenUsage {
                    input_token_count: 900,
                    output_token_count: 0,
                    context_window_token_count: Some(128_000),
                },
                PapelizSubscriptionTurnEvent::TurnFinished,
            ]
        );
    }

    #[test]
    fn opencode_acp_session_handles_nameless_tool_call_update_for_allowed_id_and_blocks_missing_or_execute(
    ) {
        let driver = PapelizSubscriptionDriverOpencode;

        // Case 1: a legitimate nameless tool_call_update with kind="other" and status="completed"
        // for an already-allowed toolCallId passes without false-positive ToolsOff failure.
        let mut allowed_update_session = driver.open_protocol_session(
            sample_protocol_session_context(true),
            PapelizSubscriptionConnectionPurpose::Turn(Box::new(sample_turn_request(None))),
        );
        let _ = allowed_update_session.connection_opening_messages();
        let _ = allowed_update_session
            .read_program_message(&recorded_opencode_initialize_response_line());
        let _ = allowed_update_session
            .read_program_message(&recorded_opencode_session_new_response_line());
        let _ = allowed_update_session.turn_start_messages();

        let initial_note_tool = allowed_update_session.read_program_message(
            &json!({
                "jsonrpc": "2.0",
                "method": "session/update",
                "params": {
                    "sessionId": "ses_opencode_recorded_01",
                    "update": {
                        "sessionUpdate": "tool_call",
                        "toolCallId": "tc-note-allowed",
                        "title": "papeliz_readVaultNote",
                        "kind": "other"
                    }
                }
            })
            .to_string(),
        );
        assert!(initial_note_tool.turn_events.is_empty());

        let completed_note_tool = allowed_update_session.read_program_message(
            &json!({
                "jsonrpc": "2.0",
                "method": "session/update",
                "params": {
                    "sessionId": "ses_opencode_recorded_01",
                    "update": {
                        "sessionUpdate": "tool_call_update",
                        "toolCallId": "tc-note-allowed",
                        "kind": "other",
                        "status": "completed"
                    }
                }
            })
            .to_string(),
        );
        assert!(completed_note_tool.turn_events.is_empty());
        assert!(completed_note_tool.protocol_progress.is_empty());

        // Case 2: a nameless tool_call_update with kind="execute" fails closed at ToolsOff even if
        // its toolCallId was previously allowed.
        let execute_escalation = allowed_update_session.read_program_message(
            &json!({
                "jsonrpc": "2.0",
                "method": "session/update",
                "params": {
                    "sessionId": "ses_opencode_recorded_01",
                    "update": {
                        "sessionUpdate": "tool_call_update",
                        "toolCallId": "tc-note-allowed",
                        "kind": "execute",
                        "status": "in_progress"
                    }
                }
            })
            .to_string(),
        );
        assert!(matches!(
            execute_escalation.turn_events.as_slice(),
            [PapelizSubscriptionTurnEvent::TurnFailed {
                subscription_check_name: PapelizSubscriptionCheckName::ToolsOff,
                ..
            }]
        ));

        // Case 3: a nameless tool_call_update with missing or empty toolCallId fails closed at ToolsOff.
        let mut missing_id_session = driver.open_protocol_session(
            sample_protocol_session_context(true),
            PapelizSubscriptionConnectionPurpose::Turn(Box::new(sample_turn_request(None))),
        );
        let _ = missing_id_session.connection_opening_messages();
        let _ =
            missing_id_session.read_program_message(&recorded_opencode_initialize_response_line());
        let _ =
            missing_id_session.read_program_message(&recorded_opencode_session_new_response_line());
        let _ = missing_id_session.turn_start_messages();

        let missing_id_update = missing_id_session.read_program_message(
            &json!({
                "jsonrpc": "2.0",
                "method": "session/update",
                "params": {
                    "sessionId": "ses_opencode_recorded_01",
                    "update": {
                        "sessionUpdate": "tool_call_update",
                        "status": "in_progress"
                    }
                }
            })
            .to_string(),
        );
        assert!(matches!(
            missing_id_update.turn_events.as_slice(),
            [PapelizSubscriptionTurnEvent::TurnFailed {
                subscription_check_name: PapelizSubscriptionCheckName::ToolsOff,
                ..
            }]
        ));

        let mut empty_id_session = driver.open_protocol_session(
            sample_protocol_session_context(true),
            PapelizSubscriptionConnectionPurpose::Turn(Box::new(sample_turn_request(None))),
        );
        let _ = empty_id_session.connection_opening_messages();
        let _ =
            empty_id_session.read_program_message(&recorded_opencode_initialize_response_line());
        let _ =
            empty_id_session.read_program_message(&recorded_opencode_session_new_response_line());
        let _ = empty_id_session.turn_start_messages();

        let empty_id_update = empty_id_session.read_program_message(
            &json!({
                "jsonrpc": "2.0",
                "method": "session/update",
                "params": {
                    "sessionId": "ses_opencode_recorded_01",
                    "update": {
                        "sessionUpdate": "tool_call_update",
                        "toolCallId": "",
                        "kind": "other",
                        "status": "completed"
                    }
                }
            })
            .to_string(),
        );
        assert!(matches!(
            empty_id_update.turn_events.as_slice(),
            [PapelizSubscriptionTurnEvent::TurnFailed {
                subscription_check_name: PapelizSubscriptionCheckName::ToolsOff,
                ..
            }]
        ));
    }

    #[test]
    fn opencode_acp_session_reconciles_multi_step_usage_updates_and_prompt_usage_without_shrinking_context(
    ) {
        let driver = PapelizSubscriptionDriverOpencode;

        // Case 1: multi-step cumulative usage_update (1200 -> 2400) emits no mid-turn deltas and
        // reports the full final cumulative count (2400) once at session/prompt completion.
        let mut cumulative_session = driver.open_protocol_session(
            sample_protocol_session_context(true),
            PapelizSubscriptionConnectionPurpose::Turn(Box::new(sample_turn_request(None))),
        );
        let _ = cumulative_session.connection_opening_messages();
        let _ =
            cumulative_session.read_program_message(&recorded_opencode_initialize_response_line());
        let _ =
            cumulative_session.read_program_message(&recorded_opencode_session_new_response_line());
        let _ = cumulative_session.turn_start_messages();

        let step_one_usage = cumulative_session.read_program_message(
            &json!({
                "jsonrpc": "2.0",
                "method": "session/update",
                "params": {
                    "sessionId": "ses_opencode_recorded_01",
                    "update": {
                        "sessionUpdate": "usage_update",
                        "used": 1200,
                        "size": 1000000
                    }
                }
            })
            .to_string(),
        );
        assert!(step_one_usage.turn_events.is_empty());

        let step_two_usage = cumulative_session.read_program_message(
            &json!({
                "jsonrpc": "2.0",
                "method": "session/update",
                "params": {
                    "sessionId": "ses_opencode_recorded_01",
                    "update": {
                        "sessionUpdate": "usage_update",
                        "used": 2400,
                        "size": 1000000
                    }
                }
            })
            .to_string(),
        );
        assert!(step_two_usage.turn_events.is_empty());

        let cumulative_finished = cumulative_session.read_program_message(
            &json!({
                "jsonrpc": "2.0",
                "id": 3,
                "result": { "stopReason": "end_turn" }
            })
            .to_string(),
        );
        assert_eq!(
            cumulative_finished.turn_events,
            vec![
                PapelizSubscriptionTurnEvent::TokenUsage {
                    input_token_count: 2400,
                    output_token_count: 0,
                    context_window_token_count: Some(1_000_000),
                },
                PapelizSubscriptionTurnEvent::TurnFinished,
            ]
        );

        // Case 2: cumulative usage_update (4200) followed by session/prompt usage (4200, 180)
        // emits the full inputTokens and outputTokens directly without subtracting 4200.
        let mut prompt_usage_session = driver.open_protocol_session(
            sample_protocol_session_context(true),
            PapelizSubscriptionConnectionPurpose::Turn(Box::new(sample_turn_request(None))),
        );
        let _ = prompt_usage_session.connection_opening_messages();
        let _ = prompt_usage_session
            .read_program_message(&recorded_opencode_initialize_response_line());
        let _ = prompt_usage_session
            .read_program_message(&recorded_opencode_session_new_response_line());
        let _ = prompt_usage_session.turn_start_messages();

        let pre_prompt_usage = prompt_usage_session.read_program_message(
            &json!({
                "jsonrpc": "2.0",
                "method": "session/update",
                "params": {
                    "sessionId": "ses_opencode_recorded_01",
                    "update": {
                        "sessionUpdate": "usage_update",
                        "used": 4200,
                        "size": 1000000
                    }
                }
            })
            .to_string(),
        );
        assert!(pre_prompt_usage.turn_events.is_empty());

        let prompt_usage_finished = prompt_usage_session.read_program_message(
            &json!({
                "jsonrpc": "2.0",
                "id": 3,
                "result": {
                    "stopReason": "end_turn",
                    "usage": {
                        "inputTokens": 4200,
                        "outputTokens": 180
                    }
                }
            })
            .to_string(),
        );
        assert_eq!(
            prompt_usage_finished.turn_events,
            vec![
                PapelizSubscriptionTurnEvent::TokenUsage {
                    input_token_count: 4200,
                    output_token_count: 180,
                    context_window_token_count: Some(1_000_000),
                },
                PapelizSubscriptionTurnEvent::TurnFinished,
            ]
        );
    }
}
