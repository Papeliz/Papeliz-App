// Grok Build's driver: `grok agent --no-leader stdio`, speaking the Agent Client Protocol (ACP)
// over newline-delimited JSON-RPC 2.0 on stdin and stdout. A driver is protocol only
// (papeliz_desktop_subscription_driver_contract.rs): the runner owns the process, its working
// folder, the stdio lines, the timing, and the stopping.
//
// Every start isolates Grok Build for a single Papeliz chat, whatever the person's own Grok Build
// settings say:
// - `--no-leader`: starts an isolated in-process agent rather than attaching to a shared
//   `~/.grok/leader.sock`. Never passes `--always-approve` or `--yolo`.
// - Inline curated `_meta.agentProfile` on `session/new` restricts the model's tool registry to
//   `["search_tool", "use_tool"]` only, removing every built-in shell, file, web, plan, subagent,
//   scheduler, and media tool even if user config sets `yolo = true` or broad allow rules.
// - `clientCapabilities` advertises `{ fs: { readTextFile: true, writeTextFile: true }, terminal: false }`
//   so Grok Build binds its ACP client filesystem backend, which unconditionally rejects
//   file-backed `use_tool` inputs (`tool_input_file` / `file`) without agent-local fallback. Every
//   `fs/*` and `terminal/*` callback from Grok Build is refused with JSON-RPC `-32601` and stops
//   the turn at `ToolsOff`.
// - Pre-launch `grok mcp list --json` and ACP MCP server notifications fail closed if any enabled
//   user MCP server or colliding `papeliz` server is active.
// - Environment variables and `GROK_CONFIG` disable external Claude/Cursor compatibility loading,
//   managed MCP servers, subagents, memory, workflows, backend web search, web fetch, telemetry,
//   trace upload, auto-updates, and remembered tool approvals.
// - Sign-in state is determined strictly from Grok Build's ACP `initialize` response and protocol
//   errors, never by reading `~/.grok/auth.json` or any token file.

use std::collections::{HashMap, HashSet};
use std::path::Path;

use serde_json::{json, Value};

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

const PAPELIZ_GROK_PROGRAM_FILE_STEM: &str = "grok";
const PAPELIZ_GROK_PROGRAM_DISPLAY_NAME: &str = "Grok Build";

// Minimum version is pinned to 1.0.52, strictly past the earlier 0.2.93 trace-upload behavior and
// verified against Grok Build's ACP 1.0.x wire contract. Any version outside 1.0.52..<1.1.0 gets
// "this version isn't supported yet".
const PAPELIZ_GROK_SUPPORTED_VERSION_RANGE: PapelizSubscriptionSupportedVersionRange =
    PapelizSubscriptionSupportedVersionRange {
        lowest_supported_version: PapelizSubscriptionProgramVersionNumbers {
            major_version_number: 1,
            minor_version_number: 0,
            patch_version_number: 52,
        },
        first_unsupported_version: PapelizSubscriptionProgramVersionNumbers {
            major_version_number: 1,
            minor_version_number: 1,
            patch_version_number: 0,
        },
    };

const PAPELIZ_GROK_VERSION_COMMAND_ARGUMENTS: [&str; 1] = ["--version"];
const PAPELIZ_GROK_OWN_TOOL_SERVERS_COMMAND_ARGUMENTS: [&str; 3] = ["mcp", "list", "--json"];
const PAPELIZ_GROK_SIGN_IN_COMMAND_TEXT: &str = "grok login";
const PAPELIZ_GROK_UPDATE_COMMAND_TEXT: &str = "grok update";
const PAPELIZ_GROK_PROFILE_FOLDER_ENVIRONMENT_VARIABLE: &str = "GROK_HOME";

// Fixed launch arguments for every ACP connection. Never includes `--always-approve` or `--yolo`.
const PAPELIZ_GROK_AGENT_STDIO_ARGUMENTS: [&str; 3] = ["agent", "--no-leader", "stdio"];

// Fixed environment variables applied to every Grok Build ACP process to disable external harness
// compatibility, managed MCP servers, built-in agent extras, telemetry, trace uploads, and
// auto-updates without mutating the person's own Grok Build configuration.
const PAPELIZ_GROK_ISOLATION_ENVIRONMENT_VARIABLES: [(&str, &str); 25] = [
    ("GROK_TELEMETRY_ENABLED", "0"),
    ("GROK_TELEMETRY_TRACE_UPLOAD", "0"),
    ("GROK_DISABLE_AUTOUPDATER", "1"),
    ("GROK_CLAUDE_MCPS_ENABLED", "0"),
    ("GROK_CURSOR_MCPS_ENABLED", "0"),
    ("GROK_CLAUDE_HOOKS_ENABLED", "0"),
    ("GROK_CURSOR_HOOKS_ENABLED", "0"),
    ("GROK_CLAUDE_RULES_ENABLED", "0"),
    ("GROK_CURSOR_RULES_ENABLED", "0"),
    ("GROK_CLAUDE_SKILLS_ENABLED", "0"),
    ("GROK_CURSOR_SKILLS_ENABLED", "0"),
    ("GROK_CLAUDE_AGENTS_ENABLED", "0"),
    ("GROK_CURSOR_AGENTS_ENABLED", "0"),
    ("GROK_MANAGED_MCPS_ENABLED", "0"),
    ("GROK_MANAGED_MCP_GATEWAY_TOOLS_ENABLED", "0"),
    ("GROK_SUBAGENTS", "0"),
    ("GROK_MEMORY", "0"),
    ("GROK_WORKFLOWS", "0"),
    ("GROK_BACKEND_SEARCH", "0"),
    ("GROK_WEB_FETCH", "0"),
    ("GROK_ASK_USER_QUESTION", "0"),
    ("GROK_LSP_TOOLS", "0"),
    ("GROK_GOAL", "0"),
    ("GROK_WRITE_FILE", "0"),
    ("GROK_REMEMBER_TOOL_APPROVALS", "0"),
];

// Inline `GROK_CONFIG` overlay restricting allowlisted feature flags for this process only.
const PAPELIZ_GROK_CONFIG_OVERLAY_JSON: &str = r#"{"features":{"ask_user_question":false,"backend_tools":false,"codebase_indexing":false,"feedback":false,"image_gen":false,"lsp_tools":false,"session_recap":false,"session_search":false,"telemetry":false,"video_gen":false,"voice_mode":false,"web_fetch":false,"write_file":false}}"#;

// ---------------------------------------------------------------------------------------------------
// Protocol constants
// ---------------------------------------------------------------------------------------------------

// Grok Build qualifies MCP tools as `<server>__<tool>` without an `mcp__` prefix.
const PAPELIZ_GROK_NOTE_TOOL_NAME_PREFIX: &str = "papeliz__";
const PAPELIZ_GROK_MCP_SEARCH_TOOL_NAME: &str = "search_tool";
const PAPELIZ_GROK_MCP_USE_TOOL_NAME: &str = "use_tool";
const PAPELIZ_GROK_AGENT_PROFILE_NAME: &str = "papeliz";
const PAPELIZ_GROK_AGENT_PROFILE_DESCRIPTION: &str =
    "Papeliz note assistant using Papeliz vault note tools only.";
const PAPELIZ_GROK_AUTH_REQUIRED_ERROR_CODE: i64 = -32000;

const PAPELIZ_GROK_OWN_TOOLS_OFF_DETAIL: &str =
    "Grok Build's built-in shell, file, web and subagent tools are off; only Papeliz's note tools are allowed.";

// ---------------------------------------------------------------------------------------------------
// The driver
// ---------------------------------------------------------------------------------------------------

pub struct PapelizSubscriptionDriverGrok;

impl PapelizSubscriptionDriver for PapelizSubscriptionDriverGrok {
    fn subscription_program_id(&self) -> PapelizSubscriptionProgramId {
        PapelizSubscriptionProgramId::Grok
    }

    fn program_file_stem(&self) -> &'static str {
        PAPELIZ_GROK_PROGRAM_FILE_STEM
    }

    fn supported_version_range(&self) -> PapelizSubscriptionSupportedVersionRange {
        PAPELIZ_GROK_SUPPORTED_VERSION_RANGE
    }

    fn version_command_arguments(&self) -> Vec<String> {
        PAPELIZ_GROK_VERSION_COMMAND_ARGUMENTS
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
        PAPELIZ_GROK_UPDATE_COMMAND_TEXT.to_string()
    }

    fn sign_in_check(&self) -> PapelizSubscriptionSignInCheck {
        PapelizSubscriptionSignInCheck::ProtocolMessages
    }

    fn read_sign_in_command_output(
        &self,
        _sign_in_command_output: &PapelizSubscriptionProgramCommandOutput,
    ) -> PapelizSubscriptionSignInState {
        // Grok Build's sign-in is read over ACP `initialize`, never from a file or separate command.
        PapelizSubscriptionSignInState::Unknown
    }

    fn sign_in_command_text(&self) -> String {
        PAPELIZ_GROK_SIGN_IN_COMMAND_TEXT.to_string()
    }

    fn own_tool_server_names_command_arguments(&self) -> Option<Vec<String>> {
        Some(
            PAPELIZ_GROK_OWN_TOOL_SERVERS_COMMAND_ARGUMENTS
                .iter()
                .map(|argument| (*argument).to_string())
                .collect(),
        )
    }

    // Grok Build `agent stdio` has no per-process CLI switch to disable individual `[mcp_servers]`
    // entries from `config.toml`, so any enabled user server or any colliding `papeliz` server
    // fails closed before Grok Build starts. Server names are inspected in memory only.
    fn read_own_tool_server_names(
        &self,
        own_tool_server_names_command_output: &PapelizSubscriptionProgramCommandOutput,
    ) -> Result<Vec<String>, String> {
        let unreadable_server_list_error =
            "Papeliz couldn't read the list of your own Grok Build tool servers, so it couldn't keep them off.";
        if own_tool_server_names_command_output.program_command_exit_code != Some(0) {
            return Err(unreadable_server_list_error.to_string());
        }
        let own_tool_servers_json = serde_json::from_str::<Value>(
            own_tool_server_names_command_output
                .program_command_standard_output_text
                .trim(),
        )
        .map_err(|_| unreadable_server_list_error.to_string())?;
        let own_tool_servers = own_tool_servers_json
            .as_array()
            .ok_or_else(|| unreadable_server_list_error.to_string())?;
        let mut has_enabled_user_tool_server = false;
        for own_tool_server in own_tool_servers {
            let own_tool_server_name = own_tool_server
                .get("name")
                .and_then(Value::as_str)
                .map(str::trim)
                .filter(|server_name| !server_name.is_empty())
                .ok_or_else(|| unreadable_server_list_error.to_string())?;
            if own_tool_server_name.eq_ignore_ascii_case(PAPELIZ_ACP_NOTE_TOOL_SERVER_NAME) {
                return Err(
                    "One of your own Grok Build tool servers is named \"papeliz\", the name Papeliz uses for its note tools. Rename or remove it in Grok Build, or choose a separate profile folder in Advanced."
                        .to_string(),
                );
            }
            let is_server_enabled = own_tool_server
                .get("enabled")
                .and_then(Value::as_bool)
                .unwrap_or(true);
            if is_server_enabled {
                has_enabled_user_tool_server = true;
            }
        }
        if has_enabled_user_tool_server {
            return Err(
                "Grok Build has enabled tool servers of its own that can't be turned off for one chat only. Disable them with grok mcp disable <name>, or choose a separate profile folder for Grok Build in Advanced."
                    .to_string(),
            );
        }
        Ok(Vec::new())
    }

    fn profile_folder_environment_additions(
        &self,
        program_profile_folder_path: &Path,
    ) -> Vec<(String, String)> {
        vec![(
            PAPELIZ_GROK_PROFILE_FOLDER_ENVIRONMENT_VARIABLE.to_string(),
            program_profile_folder_path.to_string_lossy().into_owned(),
        )]
    }

    fn program_launch(
        &self,
        launch_context: &PapelizSubscriptionLaunchContext,
    ) -> PapelizSubscriptionProgramLaunch {
        let mut program_environment_additions = launch_context
            .program_profile_folder_path
            .as_deref()
            .map(|program_profile_folder_path| {
                self.profile_folder_environment_additions(program_profile_folder_path)
            })
            .unwrap_or_default();
        program_environment_additions.extend(
            PAPELIZ_GROK_ISOLATION_ENVIRONMENT_VARIABLES
                .iter()
                .map(|(env_name, env_value)| ((*env_name).to_string(), (*env_value).to_string())),
        );
        program_environment_additions.push((
            "GROK_CONFIG".to_string(),
            PAPELIZ_GROK_CONFIG_OVERLAY_JSON.to_string(),
        ));
        PapelizSubscriptionProgramLaunch {
            program_launch_arguments: PAPELIZ_GROK_AGENT_STDIO_ARGUMENTS
                .iter()
                .map(|argument| (*argument).to_string())
                .collect(),
            program_environment_additions,
        }
    }

    fn open_protocol_session(
        &self,
        protocol_session_context: PapelizSubscriptionProtocolSessionContext,
        subscription_connection_purpose: PapelizSubscriptionConnectionPurpose,
    ) -> Box<dyn PapelizSubscriptionProtocolSession> {
        Box::new(PapelizGrokProtocolSession::new(
            protocol_session_context,
            subscription_connection_purpose,
        ))
    }
}

// ---------------------------------------------------------------------------------------------------
// ACP protocol session
// ---------------------------------------------------------------------------------------------------

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum PapelizGrokJsonRpcRequestPurpose {
    Initialize,
    SessionNew,
    SessionSetModel,
    SessionPrompt,
}

struct PapelizGrokProtocolSession {
    protocol_session_context: PapelizSubscriptionProtocolSessionContext,
    // None for a sign-in check connection, which opens no Grok session.
    subscription_turn_request: Option<Box<PapelizSubscriptionTurnRequest>>,
    allowed_papeliz_note_tool_names: Option<HashSet<String>>,
    next_json_rpc_request_id: u64,
    json_rpc_request_purposes_by_id: HashMap<u64, PapelizGrokJsonRpcRequestPurpose>,
    grok_session_id: Option<String>,
    current_model_id: Option<String>,
    model_context_windows_by_id: HashMap<String, u64>,
    supports_image_prompts: bool,
    allowed_tool_call_ids: HashSet<String>,
    has_streamed_answer_text: bool,
    turn_cancel_requested: bool,
    turn_ended: bool,
}

impl PapelizGrokProtocolSession {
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
        PapelizGrokProtocolSession {
            protocol_session_context,
            subscription_turn_request,
            allowed_papeliz_note_tool_names,
            next_json_rpc_request_id: 1,
            json_rpc_request_purposes_by_id: HashMap::new(),
            grok_session_id: None,
            current_model_id: None,
            model_context_windows_by_id: HashMap::new(),
            supports_image_prompts: false,
            allowed_tool_call_ids: HashSet::new(),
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

    fn build_request_line(
        &mut self,
        request_purpose: PapelizGrokJsonRpcRequestPurpose,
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
            .strip_prefix(PAPELIZ_GROK_NOTE_TOOL_NAME_PREFIX)
            .filter(|note_tool_name| !note_tool_name.is_empty())
        else {
            return false;
        };
        self.is_allowed_papeliz_unprefixed_note_tool_name(unprefixed_note_tool_name)
    }

    fn is_allowed_papeliz_unprefixed_note_tool_name(
        &self,
        unprefixed_note_tool_name: &str,
    ) -> bool {
        if !self.has_papeliz_note_tools()
            || !is_canonical_papeliz_note_tool_name(unprefixed_note_tool_name)
        {
            return false;
        }
        match &self.allowed_papeliz_note_tool_names {
            Some(allowed_note_tool_names) => {
                allowed_note_tool_names.contains(unprefixed_note_tool_name)
            }
            None => true,
        }
    }

    fn record_model_catalog_from_state(&mut self, grok_model_state: &Value) {
        if let Some(current_model_id) = grok_model_state
            .get("currentModelId")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|model_id| !model_id.is_empty())
        {
            self.current_model_id = Some(current_model_id.to_string());
        }
        if let Some(available_models) = grok_model_state
            .get("availableModels")
            .and_then(Value::as_array)
        {
            for available_model in available_models {
                let Some(model_id) = available_model
                    .get("modelId")
                    .and_then(Value::as_str)
                    .map(str::trim)
                    .filter(|model_id| !model_id.is_empty())
                else {
                    continue;
                };
                if let Some(total_context_tokens) = available_model
                    .pointer("/_meta/totalContextTokens")
                    .and_then(Value::as_u64)
                    .filter(|context_tokens| *context_tokens > 0)
                {
                    self.model_context_windows_by_id
                        .insert(model_id.to_string(), total_context_tokens);
                }
            }
        }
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
            if let Some(grok_session_id) = self.grok_session_id.as_deref() {
                program_message_reading
                    .replies_to_program
                    .push(build_papeliz_acp_session_cancel_line(grok_session_id));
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

    fn has_unexpected_mcp_server(
        &self,
        grok_mcp_servers: &Value,
        allow_papeliz_session_server: bool,
    ) -> bool {
        if grok_mcp_servers.is_null() {
            return false;
        }
        let Some(mcp_server_entries) = grok_mcp_servers.as_array() else {
            return true;
        };
        mcp_server_entries.iter().any(|mcp_server_entry| {
            let server_name = mcp_server_entry
                .get("name")
                .and_then(Value::as_str)
                .map(str::trim)
                .unwrap_or("");
            !(allow_papeliz_session_server
                && self.has_papeliz_note_tools()
                && server_name.eq_ignore_ascii_case(PAPELIZ_ACP_NOTE_TOOL_SERVER_NAME))
        })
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
        // Always specify the curated two-tool allowlist (`search_tool`, `use_tool`) so Grok Build
        // never falls back to its built-in shell, file, web, or subagent tool set.
        let mut session_new_meta = json!({
            "yoloMode": false,
            "autoMode": false,
            "agentProfile": {
                "name": PAPELIZ_GROK_AGENT_PROFILE_NAME,
                "description": PAPELIZ_GROK_AGENT_PROFILE_DESCRIPTION,
                "tools": [
                    PAPELIZ_GROK_MCP_SEARCH_TOOL_NAME,
                    PAPELIZ_GROK_MCP_USE_TOOL_NAME
                ],
                "mcpInheritance": "none",
            },
        });
        if let Some(subscription_turn_request) = self.subscription_turn_request.as_ref() {
            if !subscription_turn_request
                .papeliz_assistant_instructions_text
                .trim()
                .is_empty()
            {
                session_new_meta["systemPromptOverride"] = Value::String(
                    subscription_turn_request
                        .papeliz_assistant_instructions_text
                        .clone(),
                );
            }
        }
        let session_new_params = json!({
            "cwd": self
                .protocol_session_context
                .runner_working_folder_path
                .to_string_lossy(),
            "mcpServers": acp_mcp_servers,
            "_meta": session_new_meta,
        });
        self.build_request_line(
            PapelizGrokJsonRpcRequestPurpose::SessionNew,
            "session/new",
            session_new_params,
        )
    }

    fn open_session_for_turn(
        &mut self,
        program_message_reading: &mut PapelizSubscriptionProgramMessageReading,
    ) {
        program_message_reading.protocol_progress.push(
            PapelizSubscriptionProtocolProgress::ToolsOffChecked {
                tools_off_check_passed: true,
                tools_off_check_detail: PAPELIZ_GROK_OWN_TOOLS_OFF_DETAIL.to_string(),
            },
        );
        program_message_reading
            .protocol_progress
            .push(PapelizSubscriptionProtocolProgress::ConnectionOpened);
    }

    fn read_initialize_result(
        &mut self,
        grok_initialize_result: &Value,
        program_message_reading: &mut PapelizSubscriptionProgramMessageReading,
    ) {
        self.supports_image_prompts = grok_initialize_result
            .pointer("/agentCapabilities/promptCapabilities/image")
            .and_then(Value::as_bool)
            .unwrap_or(false);
        if let Some(grok_model_state) = grok_initialize_result.pointer("/_meta/modelState") {
            self.record_model_catalog_from_state(grok_model_state);
        }
        // At `initialize`, `session/new` has not been sent yet, so any active MCP server (even
        // one named `papeliz`) came from outside this session and must fail closed.
        if let Some(grok_mcp_servers) = grok_initialize_result.pointer("/_meta/mcpServers") {
            if self.has_unexpected_mcp_server(grok_mcp_servers, false) {
                self.end_with_tools_off_failure(
                    "Grok Build loaded another tool server besides Papeliz's note tools, so Papeliz stopped before opening a chat."
                        .to_string(),
                    false,
                    program_message_reading,
                );
                return;
            }
        }
        let sign_in_state = read_papeliz_grok_initialize_sign_in_state(grok_initialize_result);
        program_message_reading.protocol_progress.push(
            PapelizSubscriptionProtocolProgress::SignInRead {
                sign_in_state: sign_in_state.clone(),
            },
        );
        if sign_in_state == PapelizSubscriptionSignInState::NotSignedIn {
            let sign_in_failure_detail = format!(
                "No one is signed in to {PAPELIZ_GROK_PROGRAM_DISPLAY_NAME}. Sign in with {PAPELIZ_GROK_SIGN_IN_COMMAND_TEXT}, then try again."
            );
            self.end_connection(
                program_message_reading,
                Some(PapelizSubscriptionTurnEvent::TurnFailed {
                    subscription_check_name: PapelizSubscriptionCheckName::SignIn,
                    turn_failure_detail: sign_in_failure_detail,
                }),
            );
            return;
        }
        if !self.is_turn_connection() {
            // A sign-in check opens no Grok session, leaving no empty session record on disk.
            program_message_reading.protocol_progress.push(
                PapelizSubscriptionProtocolProgress::ToolsOffChecked {
                    tools_off_check_passed: true,
                    tools_off_check_detail: PAPELIZ_GROK_OWN_TOOLS_OFF_DETAIL.to_string(),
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

    fn read_session_new_result(
        &mut self,
        grok_session_new_result: &Value,
        program_message_reading: &mut PapelizSubscriptionProgramMessageReading,
    ) {
        let Some(grok_session_id) = grok_session_new_result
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
                        "{PAPELIZ_GROK_PROGRAM_DISPLAY_NAME} opened a session without an ID."
                    ),
                }),
            );
            return;
        };
        self.grok_session_id = Some(grok_session_id.to_string());
        if let Some(grok_models) = grok_session_new_result.get("models") {
            self.record_model_catalog_from_state(grok_models);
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
                    PapelizGrokJsonRpcRequestPurpose::SessionSetModel,
                    "session/set_config_option",
                    json!({
                        "sessionId": grok_session_id,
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
        grok_set_config_result: &Value,
        program_message_reading: &mut PapelizSubscriptionProgramMessageReading,
    ) {
        if let Some(config_options) = grok_set_config_result
            .get("configOptions")
            .and_then(Value::as_array)
        {
            for config_option in config_options {
                if config_option.get("id").and_then(Value::as_str) == Some("model") {
                    if let Some(updated_model_id) = config_option
                        .get("currentValue")
                        .and_then(Value::as_str)
                        .map(str::trim)
                        .filter(|model_id| !model_id.is_empty())
                    {
                        self.current_model_id = Some(updated_model_id.to_string());
                    }
                }
            }
        }
        self.open_session_for_turn(program_message_reading);
    }

    fn emit_prompt_token_usage(
        &self,
        grok_prompt_result: &Value,
        program_message_reading: &mut PapelizSubscriptionProgramMessageReading,
    ) {
        let Some(prompt_meta) = grok_prompt_result.get("_meta") else {
            return;
        };
        let prompt_usage_object = prompt_meta.get("usage");
        let input_token_count = prompt_usage_object
            .and_then(|usage| usage.get("inputTokens"))
            .and_then(Value::as_u64)
            .or_else(|| prompt_meta.get("inputTokens").and_then(Value::as_u64));
        let output_token_count = prompt_usage_object
            .and_then(|usage| usage.get("outputTokens"))
            .and_then(Value::as_u64)
            .or_else(|| prompt_meta.get("outputTokens").and_then(Value::as_u64));
        let (Some(input_token_count), Some(output_token_count)) =
            (input_token_count, output_token_count)
        else {
            return;
        };
        let prompt_model_id = prompt_meta
            .get("modelId")
            .and_then(Value::as_str)
            .or(self.current_model_id.as_deref());
        let reported_context_window = prompt_model_id
            .and_then(|model_id| self.model_context_windows_by_id.get(model_id).copied());
        let context_window_token_count_override =
            self.subscription_turn_request
                .as_ref()
                .and_then(|turn_request| {
                    turn_request
                        .subscription_program_settings
                        .context_window_token_count_override
                        .filter(|override_count| *override_count > 0)
                });
        program_message_reading
            .turn_events
            .push(PapelizSubscriptionTurnEvent::TokenUsage {
                input_token_count,
                output_token_count,
                context_window_token_count: context_window_token_count_override
                    .or(reported_context_window),
            });
    }

    fn read_session_prompt_result(
        &mut self,
        grok_prompt_result: &Value,
        program_message_reading: &mut PapelizSubscriptionProgramMessageReading,
    ) {
        self.emit_prompt_token_usage(grok_prompt_result, program_message_reading);
        match grok_prompt_result.get("stopReason").and_then(Value::as_str) {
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
                let cancellation_category = grok_prompt_result
                    .pointer("/_meta/cancellationCategory")
                    .and_then(Value::as_str)
                    .unwrap_or("");
                if cancellation_category == "PermissionRejected" {
                    self.end_with_tools_off_failure(
                        "Grok Build tried to run an action outside Papeliz's note tools, so Papeliz stopped the chat."
                            .to_string(),
                        false,
                        program_message_reading,
                    );
                } else {
                    self.end_connection(
                        program_message_reading,
                        Some(PapelizSubscriptionTurnEvent::TurnFailed {
                            subscription_check_name: PapelizSubscriptionCheckName::Turn,
                            turn_failure_detail: format!(
                                "{PAPELIZ_GROK_PROGRAM_DISPLAY_NAME} stopped the answer before it finished."
                            ),
                        }),
                    );
                }
            }
            Some("refusal") => {
                self.end_connection(
                    program_message_reading,
                    Some(PapelizSubscriptionTurnEvent::TurnFailed {
                        subscription_check_name: PapelizSubscriptionCheckName::Turn,
                        turn_failure_detail: format!(
                            "{PAPELIZ_GROK_PROGRAM_DISPLAY_NAME} refused to answer."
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
                                "{PAPELIZ_GROK_PROGRAM_DISPLAY_NAME} ended without a recognized stop reason."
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
        grok_response_message: &Value,
        program_message_reading: &mut PapelizSubscriptionProgramMessageReading,
    ) {
        let Some(request_purpose) = json_rpc_response_id
            .as_u64()
            .and_then(|request_id| self.json_rpc_request_purposes_by_id.remove(&request_id))
        else {
            return;
        };
        if let Some(json_rpc_error) = grok_response_message.get("error") {
            let (subscription_check_name, failure_detail) =
                classify_papeliz_grok_json_rpc_error(request_purpose, json_rpc_error);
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
        let grok_result = grok_response_message
            .get("result")
            .cloned()
            .unwrap_or(Value::Null);
        match request_purpose {
            PapelizGrokJsonRpcRequestPurpose::Initialize => {
                self.read_initialize_result(&grok_result, program_message_reading);
            }
            PapelizGrokJsonRpcRequestPurpose::SessionNew => {
                self.read_session_new_result(&grok_result, program_message_reading);
            }
            PapelizGrokJsonRpcRequestPurpose::SessionSetModel => {
                self.read_session_set_model_result(&grok_result, program_message_reading);
            }
            PapelizGrokJsonRpcRequestPurpose::SessionPrompt => {
                self.read_session_prompt_result(&grok_result, program_message_reading);
            }
        }
    }

    fn read_server_request(
        &mut self,
        json_rpc_request_id: &Value,
        grok_method_name: &str,
        grok_request_params: &Value,
        program_message_reading: &mut PapelizSubscriptionProgramMessageReading,
    ) {
        if grok_method_name == "session/request_permission" {
            self.handle_permission_request(
                json_rpc_request_id,
                grok_request_params,
                program_message_reading,
            );
            return;
        }
        if is_papeliz_acp_restricted_client_method(grok_method_name) {
            program_message_reading.replies_to_program.push(
                build_papeliz_acp_json_rpc_error_reply_line(
                    json_rpc_request_id,
                    PAPELIZ_ACP_JSON_RPC_METHOD_NOT_FOUND_CODE,
                    "Papeliz keeps Grok Build's local filesystem and terminal off.",
                ),
            );
            self.end_with_tools_off_failure(
                format!(
                    "{PAPELIZ_GROK_PROGRAM_DISPLAY_NAME} asked to run {grok_method_name}, which Papeliz keeps off."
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
                &format!("Papeliz doesn't handle {grok_method_name}."),
            ),
        );
    }

    fn handle_permission_request(
        &mut self,
        json_rpc_request_id: &Value,
        grok_permission_params: &Value,
        program_message_reading: &mut PapelizSubscriptionProgramMessageReading,
    ) {
        let tool_call = grok_permission_params
            .get("toolCall")
            .unwrap_or(&Value::Null);
        let is_allowed_note_tool_permission = self.is_allowed_papeliz_use_tool_payload(tool_call);
        if is_allowed_note_tool_permission {
            if let Some(allow_once_option_id) =
                find_papeliz_acp_permission_option_id_by_kind(grok_permission_params, "allow_once")
            {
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
                    "{PAPELIZ_GROK_PROGRAM_DISPLAY_NAME} asked to run a note tool, and offered no one-time approval choice."
                ),
                true,
                program_message_reading,
            );
            return;
        }
        let refusal_result =
            find_papeliz_acp_permission_option_id_by_kind(grok_permission_params, "reject_once")
                .map(|reject_once_option_id| {
                    build_papeliz_acp_permission_selected_result(&reject_once_option_id)
                })
                .unwrap_or_else(build_papeliz_acp_permission_cancelled_result);
        program_message_reading.replies_to_program.push(
            build_papeliz_acp_json_rpc_result_reply_line(json_rpc_request_id, refusal_result),
        );
        let described_tool_label = describe_papeliz_grok_tool_call(tool_call);
        self.end_with_tools_off_failure(
            format!(
                "{PAPELIZ_GROK_PROGRAM_DISPLAY_NAME} asked to run a tool ({described_tool_label}) that Papeliz keeps off."
            ),
            true,
            program_message_reading,
        );
    }

    fn is_allowed_papeliz_use_tool_payload(&self, tool_call_payload: &Value) -> bool {
        if !self.has_papeliz_note_tools() || is_disallowed_papeliz_grok_tool_kind(tool_call_payload)
        {
            return false;
        }
        if let Some(meta_tool_name) = tool_call_payload
            .pointer("/_meta/x.ai~1tool/name")
            .and_then(Value::as_str)
        {
            if meta_tool_name != PAPELIZ_GROK_MCP_USE_TOOL_NAME {
                return false;
            }
        }
        let Some(raw_input) = tool_call_payload.get("rawInput") else {
            return false;
        };
        if has_file_backed_mcp_input(raw_input) {
            return false;
        }
        let Some(qualified_tool_name) = raw_input.get("tool_name").and_then(Value::as_str) else {
            return false;
        };
        self.is_allowed_papeliz_qualified_note_tool_name(qualified_tool_name)
    }

    fn is_allowed_papeliz_search_tool_payload(&self, tool_call_payload: &Value) -> bool {
        if !self.has_papeliz_note_tools() || is_disallowed_papeliz_grok_tool_kind(tool_call_payload)
        {
            return false;
        }
        if let Some(meta_tool_name) = tool_call_payload
            .pointer("/_meta/x.ai~1tool/name")
            .and_then(Value::as_str)
        {
            return meta_tool_name == PAPELIZ_GROK_MCP_SEARCH_TOOL_NAME;
        }
        tool_call_payload.get("title").and_then(Value::as_str)
            == Some(PAPELIZ_GROK_MCP_SEARCH_TOOL_NAME)
            || tool_call_payload
                .pointer("/rawInput/variant")
                .and_then(Value::as_str)
                == Some("SearchTool")
    }

    fn inspect_tool_call_update(
        &mut self,
        grok_session_update: &Value,
        is_initial_tool_call: bool,
        program_message_reading: &mut PapelizSubscriptionProgramMessageReading,
    ) {
        let tool_call_id = grok_session_update
            .get("toolCallId")
            .and_then(Value::as_str)
            .unwrap_or("");
        if is_disallowed_papeliz_grok_tool_kind(grok_session_update)
            || grok_session_update
                .get("rawInput")
                .filter(|raw_input| !raw_input.is_null())
                .is_some_and(has_file_backed_mcp_input)
        {
            let described_tool_label = describe_papeliz_grok_tool_call(grok_session_update);
            self.end_with_tools_off_failure(
                format!(
                    "{PAPELIZ_GROK_PROGRAM_DISPLAY_NAME} tried to run a blocked local tool action ({described_tool_label}), which Papeliz keeps off."
                ),
                true,
                program_message_reading,
            );
            return;
        }
        if let Some(raw_output) = grok_session_update
            .get("rawOutput")
            .filter(|raw_output| !raw_output.is_null())
        {
            let output_server_name = raw_output.get("server_name").and_then(Value::as_str);
            let output_tool_name = raw_output.get("tool_name").and_then(Value::as_str);
            if output_server_name.is_some() || output_tool_name.is_some() {
                let output_is_allowed = output_server_name.is_some_and(|server_name| {
                    server_name.eq_ignore_ascii_case(PAPELIZ_ACP_NOTE_TOOL_SERVER_NAME)
                }) && output_tool_name.is_some_and(|tool_name| {
                    self.is_allowed_papeliz_unprefixed_note_tool_name(tool_name)
                });
                if !output_is_allowed {
                    let described_tool_label = describe_papeliz_grok_tool_call(grok_session_update);
                    self.end_with_tools_off_failure(
                        format!(
                            "{PAPELIZ_GROK_PROGRAM_DISPLAY_NAME} ran a tool ({described_tool_label}) outside Papeliz's note tools."
                        ),
                        true,
                        program_message_reading,
                    );
                    return;
                }
            }
        }
        if is_initial_tool_call {
            let is_allowed_start = self.is_allowed_papeliz_search_tool_payload(grok_session_update)
                || self.is_allowed_papeliz_use_tool_payload(grok_session_update);
            if is_allowed_start {
                if !tool_call_id.is_empty() {
                    self.allowed_tool_call_ids.insert(tool_call_id.to_string());
                }
                return;
            }
            let described_tool_label = describe_papeliz_grok_tool_call(grok_session_update);
            self.end_with_tools_off_failure(
                format!(
                    "{PAPELIZ_GROK_PROGRAM_DISPLAY_NAME} tried to run its own tool ({described_tool_label}), which Papeliz keeps off."
                ),
                true,
                program_message_reading,
            );
            return;
        }
        // `tool_call_update`: verify any newly supplied `rawInput`, or require a previously
        // validated `toolCallId` when no `rawInput` is repeated.
        if grok_session_update
            .get("rawInput")
            .is_some_and(|raw_input| !raw_input.is_null())
        {
            let is_allowed_update = self
                .is_allowed_papeliz_search_tool_payload(grok_session_update)
                || self.is_allowed_papeliz_use_tool_payload(grok_session_update);
            if !is_allowed_update {
                let described_tool_label = describe_papeliz_grok_tool_call(grok_session_update);
                self.end_with_tools_off_failure(
                    format!(
                        "{PAPELIZ_GROK_PROGRAM_DISPLAY_NAME} tried to run its own tool ({described_tool_label}), which Papeliz keeps off."
                    ),
                    true,
                    program_message_reading,
                );
                return;
            }
            if !tool_call_id.is_empty() {
                self.allowed_tool_call_ids.insert(tool_call_id.to_string());
            }
        } else if tool_call_id.is_empty() || !self.allowed_tool_call_ids.contains(tool_call_id) {
            let described_tool_label = describe_papeliz_grok_tool_call(grok_session_update);
            self.end_with_tools_off_failure(
                format!(
                    "{PAPELIZ_GROK_PROGRAM_DISPLAY_NAME} reported an unrecognized tool ({described_tool_label}), which Papeliz keeps off."
                ),
                true,
                program_message_reading,
            );
        }
    }

    fn is_this_grok_session(&self, notification_params: &Value) -> bool {
        match (
            self.grok_session_id.as_deref(),
            notification_params.get("sessionId").and_then(Value::as_str),
        ) {
            (Some(grok_session_id), Some(message_session_id)) => {
                grok_session_id == message_session_id
            }
            (Some(_), None) => true,
            _ => false,
        }
    }

    fn read_notification(
        &mut self,
        grok_notification_method: &str,
        grok_notification_params: &Value,
        program_message_reading: &mut PapelizSubscriptionProgramMessageReading,
    ) {
        match grok_notification_method {
            "_x.ai/mcp/servers_updated" => {
                if let Some(grok_mcp_servers) = grok_notification_params.get("mcpServers") {
                    if self.has_unexpected_mcp_server(grok_mcp_servers, true) {
                        self.end_with_tools_off_failure(
                            "Grok Build loaded another tool server besides Papeliz's note tools, so Papeliz stopped before sending anything."
                                .to_string(),
                            true,
                            program_message_reading,
                        );
                    }
                }
            }
            "session/update" if self.is_this_grok_session(grok_notification_params) => {
                let Some(grok_session_update) = grok_notification_params.get("update") else {
                    return;
                };
                if let Some(answer_text_delta) =
                    read_papeliz_acp_agent_message_chunk_text(grok_session_update)
                {
                    self.has_streamed_answer_text = true;
                    program_message_reading.turn_events.push(
                        PapelizSubscriptionTurnEvent::AnswerTextDelta {
                            answer_text_delta: answer_text_delta.to_string(),
                        },
                    );
                    return;
                }
                match grok_session_update
                    .get("sessionUpdate")
                    .and_then(Value::as_str)
                {
                    Some("tool_call") => self.inspect_tool_call_update(
                        grok_session_update,
                        true,
                        program_message_reading,
                    ),
                    Some("tool_call_update") => self.inspect_tool_call_update(
                        grok_session_update,
                        false,
                        program_message_reading,
                    ),
                    _ => {}
                }
            }
            _ => {}
        }
    }
}

impl PapelizSubscriptionProtocolSession for PapelizGrokProtocolSession {
    fn connection_opening_messages(&mut self) -> Vec<String> {
        // Advertising both `fs.readTextFile` and `fs.writeTextFile` makes Grok Build bind its ACP
        // client filesystem backend, which refuses `use_tool` file-backed local JSON reads without
        // agent-local fallback. Papeliz refuses every `fs/*` callback in `read_server_request`.
        let grok_client_capabilities = json!({
            "fs": {
                "readTextFile": true,
                "writeTextFile": true,
            },
            "terminal": false,
        });
        let initialize_params = build_papeliz_acp_initialize_params(
            &self.protocol_session_context.papeliz_app_version_text,
            grok_client_capabilities,
        );
        vec![self.build_request_line(
            PapelizGrokJsonRpcRequestPurpose::Initialize,
            "initialize",
            initialize_params,
        )]
    }

    fn turn_start_messages(&mut self) -> Vec<String> {
        let (Some(grok_session_id), Some(subscription_turn_request)) = (
            self.grok_session_id.clone(),
            self.subscription_turn_request.as_ref(),
        ) else {
            return Vec::new();
        };
        let prompt_blocks = build_papeliz_acp_prompt_content_blocks(
            subscription_turn_request,
            self.supports_image_prompts,
        );
        vec![self.build_request_line(
            PapelizGrokJsonRpcRequestPurpose::SessionPrompt,
            "session/prompt",
            json!({
                "sessionId": grok_session_id,
                "prompt": prompt_blocks,
            }),
        )]
    }

    fn turn_cancel_messages(&mut self) -> Vec<String> {
        if self.turn_ended {
            return Vec::new();
        }
        self.turn_cancel_requested = true;
        match self.grok_session_id.as_deref() {
            Some(grok_session_id) => vec![build_papeliz_acp_session_cancel_line(grok_session_id)],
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
        let Ok(grok_message) = serde_json::from_str::<Value>(program_message_line.trim()) else {
            return program_message_reading;
        };
        let grok_message_params = grok_message.get("params").cloned().unwrap_or(Value::Null);
        match (
            grok_message.get("method").and_then(Value::as_str),
            grok_message.get("id"),
        ) {
            (Some(grok_method_name), Some(json_rpc_request_id)) => self.read_server_request(
                json_rpc_request_id,
                grok_method_name,
                &grok_message_params,
                &mut program_message_reading,
            ),
            (Some(grok_method_name), None) => self.read_notification(
                grok_method_name,
                &grok_message_params,
                &mut program_message_reading,
            ),
            (None, Some(json_rpc_response_id)) => self.read_json_rpc_response(
                json_rpc_response_id,
                &grok_message,
                &mut program_message_reading,
            ),
            (None, None) => {}
        }
        program_message_reading
    }
}

// ---------------------------------------------------------------------------------------------------
// Pure classification & inspection helpers
// ---------------------------------------------------------------------------------------------------

// Grok Build reports `_meta.defaultAuthMethodId` in `initialize`: a non-empty string when a
// session token or key is active, and `null` when nobody is signed in.
fn read_papeliz_grok_initialize_sign_in_state(
    grok_initialize_result: &Value,
) -> PapelizSubscriptionSignInState {
    if let Some(default_auth_method_id) = grok_initialize_result
        .pointer("/_meta/defaultAuthMethodId")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|auth_method_id| !auth_method_id.is_empty())
    {
        let _ = default_auth_method_id;
        return PapelizSubscriptionSignInState::SignedIn {
            signed_in_plan_name: None,
        };
    }
    let has_explicit_null_default_auth = grok_initialize_result
        .pointer("/_meta/defaultAuthMethodId")
        .is_some_and(Value::is_null);
    let advertises_auth_methods = grok_initialize_result
        .get("authMethods")
        .and_then(Value::as_array)
        .is_some_and(|auth_methods| !auth_methods.is_empty());
    if has_explicit_null_default_auth || advertises_auth_methods {
        PapelizSubscriptionSignInState::NotSignedIn
    } else {
        PapelizSubscriptionSignInState::Unknown
    }
}

fn is_disallowed_papeliz_grok_tool_kind(tool_call_payload: &Value) -> bool {
    matches!(
        tool_call_payload.get("kind").and_then(Value::as_str),
        Some("read" | "execute" | "edit" | "delete" | "move")
    )
}

fn has_file_backed_mcp_input(raw_input: &Value) -> bool {
    raw_input
        .get("tool_input_file")
        .is_some_and(|field_value| !field_value.is_null())
        || raw_input
            .get("file")
            .is_some_and(|field_value| !field_value.is_null())
        || raw_input
            .get("source_file")
            .is_some_and(|field_value| !field_value.is_null())
}

fn describe_papeliz_grok_tool_call(tool_call_value: &Value) -> String {
    tool_call_value
        .pointer("/rawInput/tool_name")
        .and_then(Value::as_str)
        .or_else(|| tool_call_value.get("title").and_then(Value::as_str))
        .or_else(|| {
            tool_call_value
                .pointer("/_meta/x.ai~1tool/name")
                .and_then(Value::as_str)
        })
        .map(str::trim)
        .filter(|tool_label| !tool_label.is_empty())
        .unwrap_or("an unnamed tool")
        .to_string()
}

fn classify_papeliz_grok_json_rpc_error(
    request_purpose: PapelizGrokJsonRpcRequestPurpose,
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

    let is_auth_error = error_code == Some(PAPELIZ_GROK_AUTH_REQUIRED_ERROR_CODE)
        || [
            "authentication required",
            "not signed in",
            "unauthorized",
            "invalid api key",
            "401",
            "reauth",
            "login required",
        ]
        .iter()
        .any(|auth_marker| combined_error_lower.contains(auth_marker));
    if is_auth_error {
        return (
            PapelizSubscriptionCheckName::SignIn,
            format!(
                "No one is signed in to {PAPELIZ_GROK_PROGRAM_DISPLAY_NAME}. Sign in with {PAPELIZ_GROK_SIGN_IN_COMMAND_TEXT}, then try again."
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
            format!(
                "Your {PAPELIZ_GROK_PROGRAM_DISPLAY_NAME} plan's limit is reached. It resets as your plan says; Papeliz never switches to another account."
            ),
        );
    }

    let is_context_window_error = [
        "context window",
        "context length",
        "maximum context",
        "too many tokens",
    ]
    .iter()
    .any(|context_marker| combined_error_lower.contains(context_marker));
    if is_context_window_error {
        return (
            PapelizSubscriptionCheckName::Turn,
            "This chat is longer than the model's context window. Start a new chat.".to_string(),
        );
    }

    let (subscription_check_name, papeliz_sentence) = match request_purpose {
        PapelizGrokJsonRpcRequestPurpose::Initialize => (
            PapelizSubscriptionCheckName::Start,
            "Grok Build refused Papeliz's connection.",
        ),
        PapelizGrokJsonRpcRequestPurpose::SessionNew => (
            PapelizSubscriptionCheckName::Start,
            "Grok Build didn't open a session for the message.",
        ),
        PapelizGrokJsonRpcRequestPurpose::SessionSetModel => (
            PapelizSubscriptionCheckName::Start,
            "Grok Build didn't switch to the chosen model.",
        ),
        PapelizGrokJsonRpcRequestPurpose::SessionPrompt => (
            PapelizSubscriptionCheckName::Turn,
            "Grok Build couldn't finish the answer.",
        ),
    };
    let program_error_words = if !error_data.trim().is_empty() && error_message.trim().is_empty() {
        error_data
    } else if !error_data.trim().is_empty() && !error_message.contains(error_data.trim()) {
        &format!("{error_message} ({error_data})")
    } else {
        error_message
    };
    (
        subscription_check_name,
        format_papeliz_acp_failure_detail(
            papeliz_sentence,
            PAPELIZ_GROK_PROGRAM_DISPLAY_NAME,
            program_error_words,
        ),
    )
}

#[cfg(test)]
mod tests {
    use std::path::PathBuf;

    use super::*;
    use crate::papeliz_desktop_subscription_driver_contract::{
        PapelizNoteToolServerLaunch, PapelizSubscriptionProgramSettings,
    };

    const TEST_GROK_SESSION_ID: &str = "01a22802-34aa-7b41-95ef-c49b72eba6db";

    fn build_test_grok_note_tool_definitions_json() -> String {
        json!([
            {
                "type": "function",
                "function": {
                    "name": "readVaultNote",
                    "description": "Read a vault note",
                    "parameters": {
                        "type": "object",
                        "properties": {
                            "vaultNoteRelativePath": { "type": "string" }
                        },
                        "required": ["vaultNoteRelativePath"]
                    }
                }
            },
            {
                "type": "function",
                "function": {
                    "name": "searchVaultNotes",
                    "description": "Search vault notes",
                    "parameters": {
                        "type": "object",
                        "properties": {
                            "searchQueryText": { "type": "string" }
                        }
                    }
                }
            }
        ])
        .to_string()
    }

    fn build_test_grok_note_tool_server_launch() -> PapelizNoteToolServerLaunch {
        PapelizNoteToolServerLaunch {
            note_tool_server_command_path: PathBuf::from("Papeliz.exe"),
            note_tool_server_arguments: vec!["--papeliz-note-tool-server".to_string()],
            note_tool_server_environment: vec![
                (
                    "PAPELIZ_NOTE_TOOL_SERVER_LINK_PIPE_NAME".to_string(),
                    r"\\.\pipe\papeliz-note-tools-0123456789abcdef0123456789abcdef".to_string(),
                ),
                (
                    "PAPELIZ_NOTE_TOOL_SERVER_LINK_SECRET".to_string(),
                    "test-link-secret".to_string(),
                ),
            ],
        }
    }

    fn build_test_grok_turn_request() -> PapelizSubscriptionTurnRequest {
        PapelizSubscriptionTurnRequest {
            subscription_program_id: PapelizSubscriptionProgramId::Grok,
            subscription_program_settings: PapelizSubscriptionProgramSettings::default(),
            papeliz_chat_session_id: "chat-grok-1".to_string(),
            subscription_turn_text: "Summarize Welcome.md".to_string(),
            subscription_turn_picture_data_urls: Vec::new(),
            papeliz_assistant_instructions_text: "You are Papeliz's note assistant.".to_string(),
            earlier_conversation_text: None,
            chosen_model_name: None,
            note_tool_definitions_json: build_test_grok_note_tool_definitions_json(),
        }
    }

    fn build_test_grok_protocol_context(
        with_note_tools: bool,
    ) -> PapelizSubscriptionProtocolSessionContext {
        PapelizSubscriptionProtocolSessionContext {
            runner_working_folder_path: PathBuf::from("papeliz-empty-runner-folder"),
            papeliz_app_version_text: "0.3.0".to_string(),
            note_tool_server_launch: with_note_tools.then(build_test_grok_note_tool_server_launch),
        }
    }

    fn recorded_grok_initialize_response_line(
        default_auth_method_id: Option<&str>,
        mcp_servers: Value,
    ) -> String {
        json!({
            "jsonrpc": "2.0",
            "id": 1,
            "result": {
                "protocolVersion": 1,
                "agentCapabilities": {
                    "loadSession": true,
                    "promptCapabilities": {
                        "image": false,
                        "audio": false,
                        "embeddedContext": true
                    },
                    "mcpCapabilities": { "http": true, "sse": true }
                },
                "authMethods": [
                    {
                        "id": "grok.com",
                        "name": "Grok",
                        "description": "Sign in with Grok"
                    }
                ],
                "_meta": {
                    "agentVersion": "1.0.52",
                    "defaultAuthMethodId": default_auth_method_id,
                    "mcpServers": mcp_servers,
                    "modelState": {
                        "currentModelId": "grok-4.6",
                        "availableModels": [
                            {
                                "modelId": "grok-4.6",
                                "name": "Grok 4.6",
                                "_meta": { "totalContextTokens": 500000 }
                            },
                            {
                                "modelId": "grok-4.5",
                                "name": "Grok 4.5",
                                "_meta": { "totalContextTokens": 500000 }
                            }
                        ]
                    }
                }
            }
        })
        .to_string()
    }

    fn recorded_grok_session_new_response_line() -> String {
        json!({
            "jsonrpc": "2.0",
            "id": 2,
            "result": {
                "sessionId": TEST_GROK_SESSION_ID,
                "models": {
                    "currentModelId": "grok-4.6",
                    "availableModels": [
                        {
                            "modelId": "grok-4.6",
                            "name": "Grok 4.6",
                            "_meta": { "totalContextTokens": 500000 }
                        },
                        {
                            "modelId": "grok-4.5",
                            "name": "Grok 4.5",
                            "_meta": { "totalContextTokens": 500000 }
                        }
                    ]
                }
            }
        })
        .to_string()
    }

    fn open_signed_in_grok_turn_session(
        turn_request: PapelizSubscriptionTurnRequest,
        with_note_tools: bool,
    ) -> Box<dyn PapelizSubscriptionProtocolSession> {
        let grok_driver = PapelizSubscriptionDriverGrok;
        let mut protocol_session = grok_driver.open_protocol_session(
            build_test_grok_protocol_context(with_note_tools),
            PapelizSubscriptionConnectionPurpose::Turn(Box::new(turn_request)),
        );
        let opening_lines = protocol_session.connection_opening_messages();
        assert_eq!(opening_lines.len(), 1);
        let initialize_reading = protocol_session.read_program_message(
            &recorded_grok_initialize_response_line(Some("grok.com"), json!([])),
        );
        assert_eq!(initialize_reading.replies_to_program.len(), 1);
        let session_new_reading =
            protocol_session.read_program_message(&recorded_grok_session_new_response_line());
        assert!(session_new_reading
            .protocol_progress
            .contains(&PapelizSubscriptionProtocolProgress::ConnectionOpened));
        let prompt_lines = protocol_session.turn_start_messages();
        assert_eq!(prompt_lines.len(), 1);
        protocol_session
    }

    #[test]
    fn version_range_accepts_1_0_52_and_refuses_0_2_93_and_1_1_0() {
        let grok_driver = PapelizSubscriptionDriverGrok;
        assert_eq!(
            grok_driver.subscription_program_id(),
            PapelizSubscriptionProgramId::Grok
        );
        assert_eq!(grok_driver.program_file_stem(), "grok");
        assert_eq!(grok_driver.sign_in_command_text(), "grok login");
        assert_eq!(grok_driver.update_command_text(), "grok update");

        let old_trace_version = grok_driver
            .read_program_version(&PapelizSubscriptionProgramCommandOutput {
                program_command_exit_code: Some(0),
                program_command_standard_output_text: "grok 0.2.93 (deadbeef) [stable]\n"
                    .to_string(),
            })
            .expect("0.2.93 parses");
        assert!(!grok_driver
            .supported_version_range()
            .includes_program_version(old_trace_version));

        let below_floor_version = grok_driver
            .read_program_version(&PapelizSubscriptionProgramCommandOutput {
                program_command_exit_code: Some(0),
                program_command_standard_output_text: "grok 1.0.51 (abc123) [stable]\n".to_string(),
            })
            .expect("1.0.51 parses");
        assert!(!grok_driver
            .supported_version_range()
            .includes_program_version(below_floor_version));

        let supported_version = grok_driver
            .read_program_version(&PapelizSubscriptionProgramCommandOutput {
                program_command_exit_code: Some(0),
                program_command_standard_output_text: "grok 1.0.52 (0920c8169e27) [stable]\n"
                    .to_string(),
            })
            .expect("1.0.52 parses");
        assert!(grok_driver
            .supported_version_range()
            .includes_program_version(supported_version));

        let next_minor_version = grok_driver
            .read_program_version(&PapelizSubscriptionProgramCommandOutput {
                program_command_exit_code: Some(0),
                program_command_standard_output_text: "grok 1.1.0 (ff00ff00) [stable]\n"
                    .to_string(),
            })
            .expect("1.1.0 parses");
        assert!(!grok_driver
            .supported_version_range()
            .includes_program_version(next_minor_version));

        assert_eq!(
            grok_driver.read_program_version(&PapelizSubscriptionProgramCommandOutput {
                program_command_exit_code: Some(1),
                program_command_standard_output_text: "grok 1.0.52\n".to_string(),
            }),
            None
        );
    }

    #[test]
    fn launch_uses_no_leader_never_always_approve_and_sets_grok_home_and_isolation_env() {
        let grok_driver = PapelizSubscriptionDriverGrok;
        let launch = grok_driver.program_launch(&PapelizSubscriptionLaunchContext {
            runner_working_folder_path: PathBuf::from("papeliz-empty-runner-folder"),
            program_profile_folder_path: Some(PathBuf::from("custom-grok-profile")),
            note_tool_server_launch: Some(build_test_grok_note_tool_server_launch()),
            own_tool_server_names_to_turn_off: Vec::new(),
        });
        assert_eq!(
            launch.program_launch_arguments,
            vec!["agent", "--no-leader", "stdio"]
        );
        assert!(!launch
            .program_launch_arguments
            .iter()
            .any(|arg| arg.contains("always-approve") || arg.contains("yolo")));

        let env_map: HashMap<&str, &str> = launch
            .program_environment_additions
            .iter()
            .map(|(env_name, env_value)| (env_name.as_str(), env_value.as_str()))
            .collect();
        assert_eq!(env_map.get("GROK_HOME"), Some(&"custom-grok-profile"));
        assert!(!env_map.contains_key("HOME"));
        assert!(!env_map.contains_key("USERPROFILE"));
        assert_eq!(env_map.get("GROK_TELEMETRY_ENABLED"), Some(&"0"));
        assert_eq!(env_map.get("GROK_TELEMETRY_TRACE_UPLOAD"), Some(&"0"));
        assert_eq!(env_map.get("GROK_DISABLE_AUTOUPDATER"), Some(&"1"));
        assert_eq!(env_map.get("GROK_CLAUDE_MCPS_ENABLED"), Some(&"0"));
        assert_eq!(env_map.get("GROK_CURSOR_MCPS_ENABLED"), Some(&"0"));
        assert_eq!(env_map.get("GROK_MANAGED_MCPS_ENABLED"), Some(&"0"));
        assert_eq!(env_map.get("GROK_SUBAGENTS"), Some(&"0"));
        assert_eq!(env_map.get("GROK_MEMORY"), Some(&"0"));
        assert_eq!(env_map.get("GROK_WORKFLOWS"), Some(&"0"));
        assert_eq!(env_map.get("GROK_BACKEND_SEARCH"), Some(&"0"));
        assert_eq!(env_map.get("GROK_WEB_FETCH"), Some(&"0"));
        assert_eq!(env_map.get("GROK_REMEMBER_TOOL_APPROVALS"), Some(&"0"));

        let grok_config_json: Value =
            serde_json::from_str(env_map.get("GROK_CONFIG").expect("GROK_CONFIG is set"))
                .expect("GROK_CONFIG parses as JSON");
        assert_eq!(grok_config_json["features"]["telemetry"], json!(false));
        assert_eq!(grok_config_json["features"]["write_file"], json!(false));
        assert_eq!(grok_config_json["features"]["web_fetch"], json!(false));
        assert_eq!(grok_config_json["features"]["backend_tools"], json!(false));
    }

    #[test]
    fn user_mcp_list_fails_closed_when_any_user_server_is_enabled_or_named_papeliz() {
        let grok_driver = PapelizSubscriptionDriverGrok;
        assert_eq!(
            grok_driver.own_tool_server_names_command_arguments(),
            Some(vec![
                "mcp".to_string(),
                "list".to_string(),
                "--json".to_string()
            ])
        );
        assert_eq!(
            grok_driver.read_own_tool_server_names(&PapelizSubscriptionProgramCommandOutput {
                program_command_exit_code: Some(0),
                program_command_standard_output_text: "[]".to_string(),
            }),
            Ok(Vec::new())
        );
        assert_eq!(
            grok_driver.read_own_tool_server_names(&PapelizSubscriptionProgramCommandOutput {
                program_command_exit_code: Some(0),
                program_command_standard_output_text:
                    r#"[{"name":"github","enabled":false,"scope":"user"}]"#.to_string(),
            }),
            Ok(Vec::new())
        );
        let enabled_error = grok_driver
            .read_own_tool_server_names(&PapelizSubscriptionProgramCommandOutput {
                program_command_exit_code: Some(0),
                program_command_standard_output_text:
                    r#"[{"name":"github","enabled":true,"scope":"user"}]"#.to_string(),
            })
            .unwrap_err();
        assert!(enabled_error.contains("grok mcp disable"));
        assert!(!enabled_error.contains("github"));

        let collision_error = grok_driver
            .read_own_tool_server_names(&PapelizSubscriptionProgramCommandOutput {
                program_command_exit_code: Some(0),
                program_command_standard_output_text:
                    r#"[{"name":"Papeliz","enabled":false,"scope":"user"}]"#.to_string(),
            })
            .unwrap_err();
        assert!(collision_error.contains("\"papeliz\""));

        assert!(grok_driver
            .read_own_tool_server_names(&PapelizSubscriptionProgramCommandOutput {
                program_command_exit_code: Some(1),
                program_command_standard_output_text: "[]".to_string(),
            })
            .is_err());
        assert!(grok_driver
            .read_own_tool_server_names(&PapelizSubscriptionProgramCommandOutput {
                program_command_exit_code: Some(0),
                program_command_standard_output_text: "{not-an-array}".to_string(),
            })
            .is_err());
    }

    #[test]
    fn sign_in_check_reads_initialize_auth_without_opening_a_session() {
        let grok_driver = PapelizSubscriptionDriverGrok;
        let mut signed_in_session = grok_driver.open_protocol_session(
            build_test_grok_protocol_context(false),
            PapelizSubscriptionConnectionPurpose::SignInCheck,
        );
        let opening_lines = signed_in_session.connection_opening_messages();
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
            json!("0.3.0")
        );
        assert_eq!(
            init_request["params"]["clientCapabilities"]["terminal"],
            json!(false)
        );
        assert_eq!(
            init_request["params"]["clientCapabilities"]["fs"]["readTextFile"],
            json!(true)
        );
        assert_eq!(
            init_request["params"]["clientCapabilities"]["fs"]["writeTextFile"],
            json!(true)
        );

        let signed_in_reading = signed_in_session.read_program_message(
            &recorded_grok_initialize_response_line(Some("grok.com"), json!([])),
        );
        assert!(signed_in_reading.replies_to_program.is_empty());
        assert!(signed_in_reading.protocol_progress.contains(
            &PapelizSubscriptionProtocolProgress::SignInRead {
                sign_in_state: PapelizSubscriptionSignInState::SignedIn {
                    signed_in_plan_name: None,
                },
            }
        ));
        assert!(signed_in_reading
            .protocol_progress
            .contains(&PapelizSubscriptionProtocolProgress::TurnEnded));

        let mut signed_out_session = grok_driver.open_protocol_session(
            build_test_grok_protocol_context(false),
            PapelizSubscriptionConnectionPurpose::SignInCheck,
        );
        let _ = signed_out_session.connection_opening_messages();
        let signed_out_reading = signed_out_session
            .read_program_message(&recorded_grok_initialize_response_line(None, json!([])));
        assert!(signed_out_reading.replies_to_program.is_empty());
        assert!(signed_out_reading.protocol_progress.contains(
            &PapelizSubscriptionProtocolProgress::SignInRead {
                sign_in_state: PapelizSubscriptionSignInState::NotSignedIn,
            }
        ));
        assert!(signed_out_reading
            .protocol_progress
            .contains(&PapelizSubscriptionProtocolProgress::TurnEnded));
    }

    #[test]
    fn turn_streams_deltas_registers_papeliz_mcp_and_reports_usage_with_context_window() {
        let grok_driver = PapelizSubscriptionDriverGrok;
        let mut protocol_session = grok_driver.open_protocol_session(
            build_test_grok_protocol_context(true),
            PapelizSubscriptionConnectionPurpose::Turn(Box::new(build_test_grok_turn_request())),
        );
        let _ = protocol_session.connection_opening_messages();
        let initialize_reading = protocol_session.read_program_message(
            &recorded_grok_initialize_response_line(Some("grok.com"), json!([])),
        );
        assert_eq!(initialize_reading.replies_to_program.len(), 1);
        let session_new_request: Value =
            serde_json::from_str(&initialize_reading.replies_to_program[0]).unwrap();
        assert_eq!(session_new_request["method"], json!("session/new"));
        assert_eq!(
            session_new_request["params"]["_meta"]["yoloMode"],
            json!(false)
        );
        assert_eq!(
            session_new_request["params"]["_meta"]["agentProfile"]["tools"],
            json!(["search_tool", "use_tool"])
        );
        assert_eq!(
            session_new_request["params"]["_meta"]["agentProfile"]["mcpInheritance"],
            json!("none")
        );
        assert_eq!(
            session_new_request["params"]["_meta"]["systemPromptOverride"],
            json!("You are Papeliz's note assistant.")
        );
        assert_eq!(
            session_new_request["params"]["mcpServers"][0]["name"],
            json!("papeliz")
        );
        assert_eq!(
            session_new_request["params"]["mcpServers"][0]["env"][0]["name"],
            json!("PAPELIZ_NOTE_TOOL_SERVER_LINK_PIPE_NAME")
        );

        let session_new_reading =
            protocol_session.read_program_message(&recorded_grok_session_new_response_line());
        assert!(session_new_reading
            .protocol_progress
            .contains(&PapelizSubscriptionProtocolProgress::ConnectionOpened));

        let prompt_lines = protocol_session.turn_start_messages();
        assert_eq!(prompt_lines.len(), 1);
        let prompt_request: Value = serde_json::from_str(&prompt_lines[0]).unwrap();
        assert_eq!(prompt_request["method"], json!("session/prompt"));
        assert_eq!(
            prompt_request["params"]["prompt"],
            json!([{ "type": "text", "text": "Summarize Welcome.md" }])
        );

        // Thoughts stay out of the answer stream.
        let thought_reading = protocol_session.read_program_message(
            &json!({
                "jsonrpc": "2.0",
                "method": "session/update",
                "params": {
                    "sessionId": TEST_GROK_SESSION_ID,
                    "update": {
                        "sessionUpdate": "agent_thought_chunk",
                        "content": { "type": "text", "text": "Checking note..." }
                    }
                }
            })
            .to_string(),
        );
        assert!(thought_reading.turn_events.is_empty());

        let answer_reading = protocol_session.read_program_message(
            &json!({
                "jsonrpc": "2.0",
                "method": "session/update",
                "params": {
                    "sessionId": TEST_GROK_SESSION_ID,
                    "update": {
                        "sessionUpdate": "agent_message_chunk",
                        "content": { "type": "text", "text": "Welcome summary." }
                    }
                }
            })
            .to_string(),
        );
        assert_eq!(
            answer_reading.turn_events,
            vec![PapelizSubscriptionTurnEvent::AnswerTextDelta {
                answer_text_delta: "Welcome summary.".to_string(),
            }]
        );

        let prompt_finish_reading = protocol_session.read_program_message(
            &json!({
                "jsonrpc": "2.0",
                "id": 3,
                "result": {
                    "stopReason": "end_turn",
                    "_meta": {
                        "modelId": "grok-4.6",
                        "usage": {
                            "inputTokens": 130,
                            "outputTokens": 25,
                            "totalTokens": 155
                        }
                    }
                }
            })
            .to_string(),
        );
        assert_eq!(
            prompt_finish_reading.turn_events,
            vec![
                PapelizSubscriptionTurnEvent::TokenUsage {
                    input_token_count: 130,
                    output_token_count: 25,
                    context_window_token_count: Some(500_000),
                },
                PapelizSubscriptionTurnEvent::TurnFinished,
            ]
        );
        assert!(prompt_finish_reading
            .protocol_progress
            .contains(&PapelizSubscriptionProtocolProgress::TurnEnded));
    }

    #[test]
    fn chosen_model_switches_via_session_set_config_option_before_opening_turn() {
        let grok_driver = PapelizSubscriptionDriverGrok;
        let mut turn_request = build_test_grok_turn_request();
        turn_request.chosen_model_name = Some("grok-4.5".to_string());
        let mut protocol_session = grok_driver.open_protocol_session(
            build_test_grok_protocol_context(true),
            PapelizSubscriptionConnectionPurpose::Turn(Box::new(turn_request)),
        );
        let _ = protocol_session.connection_opening_messages();
        let _ = protocol_session.read_program_message(&recorded_grok_initialize_response_line(
            Some("grok.com"),
            json!([]),
        ));
        let session_new_reading =
            protocol_session.read_program_message(&recorded_grok_session_new_response_line());
        assert!(!session_new_reading
            .protocol_progress
            .contains(&PapelizSubscriptionProtocolProgress::ConnectionOpened));
        assert_eq!(session_new_reading.replies_to_program.len(), 1);
        let set_model_request: Value =
            serde_json::from_str(&session_new_reading.replies_to_program[0]).unwrap();
        assert_eq!(
            set_model_request["method"],
            json!("session/set_config_option")
        );
        assert_eq!(set_model_request["params"]["configId"], json!("model"));
        assert_eq!(set_model_request["params"]["value"], json!("grok-4.5"));

        let set_model_reading = protocol_session.read_program_message(
            &json!({
                "jsonrpc": "2.0",
                "id": 3,
                "result": {
                    "configOptions": [
                        { "id": "model", "currentValue": "grok-4.5" }
                    ]
                }
            })
            .to_string(),
        );
        assert!(set_model_reading
            .protocol_progress
            .contains(&PapelizSubscriptionProtocolProgress::ConnectionOpened));
    }

    #[test]
    fn allows_inline_papeliz_note_tool_with_allow_once_and_refuses_other_tools_and_file_backed_reads(
    ) {
        let mut protocol_session =
            open_signed_in_grok_turn_session(build_test_grok_turn_request(), true);

        // Allowed `search_tool` and inline `use_tool` for `papeliz__readVaultNote`.
        let search_update = protocol_session.read_program_message(
            &json!({
                "jsonrpc": "2.0",
                "method": "session/update",
                "params": {
                    "sessionId": TEST_GROK_SESSION_ID,
                    "update": {
                        "sessionUpdate": "tool_call",
                        "toolCallId": "call_search_1",
                        "title": "search_tool",
                        "rawInput": { "query": "Welcome" },
                        "_meta": { "x.ai/tool": { "name": "search_tool" } }
                    }
                }
            })
            .to_string(),
        );
        assert!(search_update.turn_events.is_empty());

        let use_tool_start = protocol_session.read_program_message(
            &json!({
                "jsonrpc": "2.0",
                "method": "session/update",
                "params": {
                    "sessionId": TEST_GROK_SESSION_ID,
                    "update": {
                        "sessionUpdate": "tool_call",
                        "toolCallId": "call_note_1",
                        "title": "use_tool",
                        "rawInput": {
                            "tool_name": "papeliz__readVaultNote",
                            "tool_input": { "vaultNoteRelativePath": "Welcome.md" }
                        },
                        "_meta": { "x.ai/tool": { "name": "use_tool" } }
                    }
                }
            })
            .to_string(),
        );
        assert!(use_tool_start.turn_events.is_empty());

        let allow_once_reading = protocol_session.read_program_message(
            &json!({
                "jsonrpc": "2.0",
                "id": 99,
                "method": "session/request_permission",
                "params": {
                    "sessionId": TEST_GROK_SESSION_ID,
                    "toolCall": {
                        "toolCallId": "call_note_1",
                        "title": "papeliz__readVaultNote",
                        "rawInput": {
                            "variant": "UseTool",
                            "tool_name": "papeliz__readVaultNote",
                            "tool_input": { "vaultNoteRelativePath": "Welcome.md" }
                        },
                        "_meta": { "x.ai/tool": { "name": "use_tool" } }
                    },
                    "options": [
                        { "optionId": "allow-always", "kind": "allow_always", "name": "always" },
                        { "optionId": "allow-once", "kind": "allow_once", "name": "allow once" },
                        { "optionId": "reject-once", "kind": "reject_once", "name": "reject once" }
                    ]
                }
            })
            .to_string(),
        );
        assert!(allow_once_reading.turn_events.is_empty());
        let allow_reply: Value =
            serde_json::from_str(&allow_once_reading.replies_to_program[0]).unwrap();
        assert_eq!(allow_reply["id"], json!(99));
        assert_eq!(
            allow_reply["result"],
            json!({ "outcome": { "outcome": "selected", "optionId": "allow-once" } })
        );

        // Non-Papeliz MCP tool permission request fails closed at ToolsOff with reject-once + cancel.
        let mut non_papeliz_session =
            open_signed_in_grok_turn_session(build_test_grok_turn_request(), true);
        let denied_reading = non_papeliz_session.read_program_message(
            &json!({
                "jsonrpc": "2.0",
                "id": 100,
                "method": "session/request_permission",
                "params": {
                    "sessionId": TEST_GROK_SESSION_ID,
                    "toolCall": {
                        "toolCallId": "call_other_1",
                        "title": "other__deleteAll",
                        "rawInput": {
                            "variant": "UseTool",
                            "tool_name": "other__deleteAll",
                            "tool_input": {}
                        },
                        "_meta": { "x.ai/tool": { "name": "use_tool" } }
                    },
                    "options": [
                        { "optionId": "allow-once", "kind": "allow_once", "name": "allow once" },
                        { "optionId": "reject-once", "kind": "reject_once", "name": "reject once" }
                    ]
                }
            })
            .to_string(),
        );
        assert_eq!(denied_reading.replies_to_program.len(), 2);
        let deny_reply: Value =
            serde_json::from_str(&denied_reading.replies_to_program[0]).unwrap();
        assert_eq!(
            deny_reply["result"],
            json!({ "outcome": { "outcome": "selected", "optionId": "reject-once" } })
        );
        let cancel_notification: Value =
            serde_json::from_str(&denied_reading.replies_to_program[1]).unwrap();
        assert_eq!(cancel_notification["method"], json!("session/cancel"));
        assert!(matches!(
            denied_reading.turn_events.first(),
            Some(PapelizSubscriptionTurnEvent::TurnFailed {
                subscription_check_name: PapelizSubscriptionCheckName::ToolsOff,
                ..
            })
        ));

        // File-backed `use_tool` (`tool_input_file`) fails closed at ToolsOff.
        let mut file_backed_session =
            open_signed_in_grok_turn_session(build_test_grok_turn_request(), true);
        let file_backed_reading = file_backed_session.read_program_message(
            &json!({
                "jsonrpc": "2.0",
                "method": "session/update",
                "params": {
                    "sessionId": TEST_GROK_SESSION_ID,
                    "update": {
                        "sessionUpdate": "tool_call",
                        "toolCallId": "call_file_1",
                        "title": "use_tool",
                        "rawInput": {
                            "tool_name": "papeliz__readVaultNote",
                            "tool_input_file": "/etc/passwd"
                        },
                        "_meta": { "x.ai/tool": { "name": "use_tool" } }
                    }
                }
            })
            .to_string(),
        );
        assert!(matches!(
            file_backed_reading.turn_events.first(),
            Some(PapelizSubscriptionTurnEvent::TurnFailed {
                subscription_check_name: PapelizSubscriptionCheckName::ToolsOff,
                ..
            })
        ));
    }

    #[test]
    fn refuses_fs_and_terminal_callbacks_and_unexpected_mcp_servers_at_tools_off() {
        for restricted_method in ["fs/read_text_file", "fs/write_text_file", "terminal/create"] {
            let mut protocol_session =
                open_signed_in_grok_turn_session(build_test_grok_turn_request(), true);
            let reading = protocol_session.read_program_message(
                &json!({
                    "jsonrpc": "2.0",
                    "id": 55,
                    "method": restricted_method,
                    "params": { "path": "secret.txt" }
                })
                .to_string(),
            );
            assert_eq!(reading.replies_to_program.len(), 2);
            let error_reply: Value = serde_json::from_str(&reading.replies_to_program[0]).unwrap();
            assert_eq!(error_reply["id"], json!(55));
            assert_eq!(
                error_reply["error"]["code"],
                json!(PAPELIZ_ACP_JSON_RPC_METHOD_NOT_FOUND_CODE)
            );
            let cancel_line: Value = serde_json::from_str(&reading.replies_to_program[1]).unwrap();
            assert_eq!(cancel_line["method"], json!("session/cancel"));
            assert!(matches!(
                reading.turn_events.first(),
                Some(PapelizSubscriptionTurnEvent::TurnFailed {
                    subscription_check_name: PapelizSubscriptionCheckName::ToolsOff,
                    ..
                })
            ));
        }

        // Unexpected user MCP server announced on `_x.ai/mcp/servers_updated` stops before prompt.
        let grok_driver = PapelizSubscriptionDriverGrok;
        let mut protocol_session = grok_driver.open_protocol_session(
            build_test_grok_protocol_context(true),
            PapelizSubscriptionConnectionPurpose::Turn(Box::new(build_test_grok_turn_request())),
        );
        let _ = protocol_session.connection_opening_messages();
        let _ = protocol_session.read_program_message(&recorded_grok_initialize_response_line(
            Some("grok.com"),
            json!([]),
        ));
        let mcp_update_reading = protocol_session.read_program_message(
            &json!({
                "jsonrpc": "2.0",
                "method": "_x.ai/mcp/servers_updated",
                "params": {
                    "mcpServers": [
                        { "name": "papeliz", "type": "stdio" },
                        { "name": "extra_user_mcp", "type": "stdio" }
                    ]
                }
            })
            .to_string(),
        );
        assert!(matches!(
            mcp_update_reading.turn_events.first(),
            Some(PapelizSubscriptionTurnEvent::TurnFailed {
                subscription_check_name: PapelizSubscriptionCheckName::ToolsOff,
                ..
            })
        ));

        // Built-in `read_file` tool_call in `session/update` stops immediately at ToolsOff.
        let mut builtin_session =
            open_signed_in_grok_turn_session(build_test_grok_turn_request(), true);
        let builtin_reading = builtin_session.read_program_message(
            &json!({
                "jsonrpc": "2.0",
                "method": "session/update",
                "params": {
                    "sessionId": TEST_GROK_SESSION_ID,
                    "update": {
                        "sessionUpdate": "tool_call",
                        "toolCallId": "call_read_1",
                        "title": "read_file",
                        "rawInput": { "path": "notes.md" }
                    }
                }
            })
            .to_string(),
        );
        assert!(matches!(
            builtin_reading.turn_events.first(),
            Some(PapelizSubscriptionTurnEvent::TurnFailed {
                subscription_check_name: PapelizSubscriptionCheckName::ToolsOff,
                ..
            })
        ));
    }

    #[test]
    fn classifies_auth_quota_and_cancel_outcomes_cleanly() {
        // Signed-out turn fails at SignIn with `grok login`.
        let grok_driver = PapelizSubscriptionDriverGrok;
        let mut auth_session = grok_driver.open_protocol_session(
            build_test_grok_protocol_context(true),
            PapelizSubscriptionConnectionPurpose::Turn(Box::new(build_test_grok_turn_request())),
        );
        let _ = auth_session.connection_opening_messages();
        let _ = auth_session.read_program_message(&recorded_grok_initialize_response_line(
            Some("grok.com"),
            json!([]),
        ));
        let auth_error_reading = auth_session.read_program_message(
            &json!({
                "jsonrpc": "2.0",
                "id": 2,
                "error": {
                    "code": -32000,
                    "message": "Authentication required",
                    "data": "no auth method id provided"
                }
            })
            .to_string(),
        );
        match auth_error_reading.turn_events.first() {
            Some(PapelizSubscriptionTurnEvent::TurnFailed {
                subscription_check_name: PapelizSubscriptionCheckName::SignIn,
                turn_failure_detail,
            }) => assert!(turn_failure_detail.contains("grok login")),
            other_event => panic!("expected SignIn failure, got {other_event:?}"),
        }

        // Rate limit error maps to Usage check.
        let mut usage_session =
            open_signed_in_grok_turn_session(build_test_grok_turn_request(), true);
        let usage_error_reading = usage_session.read_program_message(
            &json!({
                "jsonrpc": "2.0",
                "id": 3,
                "error": {
                    "code": -32001,
                    "message": "HTTP 429 rate limit exceeded for your plan"
                }
            })
            .to_string(),
        );
        assert!(matches!(
            usage_error_reading.turn_events.first(),
            Some(PapelizSubscriptionTurnEvent::TurnFailed {
                subscription_check_name: PapelizSubscriptionCheckName::Usage,
                ..
            })
        ));

        // Requested cancel sends `session/cancel` and ends cleanly with TurnFinished.
        let mut cancel_session =
            open_signed_in_grok_turn_session(build_test_grok_turn_request(), true);
        let cancel_lines = cancel_session.turn_cancel_messages();
        assert_eq!(cancel_lines.len(), 1);
        let cancel_msg: Value = serde_json::from_str(&cancel_lines[0]).unwrap();
        assert_eq!(cancel_msg["method"], json!("session/cancel"));
        assert_eq!(
            cancel_msg["params"]["sessionId"],
            json!(TEST_GROK_SESSION_ID)
        );
        let cancel_finish_reading = cancel_session.read_program_message(
            &json!({
                "jsonrpc": "2.0",
                "id": 3,
                "result": {
                    "stopReason": "cancelled",
                    "_meta": { "cancellationCategory": "MidTurnAbort" }
                }
            })
            .to_string(),
        );
        assert_eq!(
            cancel_finish_reading.turn_events,
            vec![PapelizSubscriptionTurnEvent::TurnFinished]
        );
    }

    #[test]
    fn refuses_allow_always_only_write_tool_outside_allowlist_and_prefixed_spoofs() {
        // Offering only `allow_always` without `allow_once` must fail closed at ToolsOff.
        let mut always_only_session =
            open_signed_in_grok_turn_session(build_test_grok_turn_request(), true);
        let always_only_reading = always_only_session.read_program_message(
            &json!({
                "jsonrpc": "2.0",
                "id": 201,
                "method": "session/request_permission",
                "params": {
                    "sessionId": TEST_GROK_SESSION_ID,
                    "toolCall": {
                        "toolCallId": "call_always_only",
                        "title": "papeliz__readVaultNote",
                        "rawInput": {
                            "variant": "UseTool",
                            "tool_name": "papeliz__readVaultNote",
                            "tool_input": { "vaultNoteRelativePath": "Welcome.md" }
                        },
                        "_meta": { "x.ai/tool": { "name": "use_tool" } }
                    },
                    "options": [
                        { "optionId": "allow-always", "kind": "allow_always", "name": "always" }
                    ]
                }
            })
            .to_string(),
        );
        let cancelled_reply: Value =
            serde_json::from_str(&always_only_reading.replies_to_program[0]).unwrap();
        assert_eq!(
            cancelled_reply["result"],
            json!({ "outcome": { "outcome": "cancelled" } })
        );
        assert!(matches!(
            always_only_reading.turn_events.first(),
            Some(PapelizSubscriptionTurnEvent::TurnFailed {
                subscription_check_name: PapelizSubscriptionCheckName::ToolsOff,
                ..
            })
        ));

        // Canonical write tool not registered in this turn's read-only tool definitions is refused.
        let mut read_only_session =
            open_signed_in_grok_turn_session(build_test_grok_turn_request(), true);
        let disallowed_write_reading = read_only_session.read_program_message(
            &json!({
                "jsonrpc": "2.0",
                "id": 202,
                "method": "session/request_permission",
                "params": {
                    "sessionId": TEST_GROK_SESSION_ID,
                    "toolCall": {
                        "toolCallId": "call_write_not_allowed",
                        "title": "papeliz__proposeVaultNoteEdit",
                        "rawInput": {
                            "variant": "UseTool",
                            "tool_name": "papeliz__proposeVaultNoteEdit",
                            "tool_input": {}
                        },
                        "_meta": { "x.ai/tool": { "name": "use_tool" } }
                    },
                    "options": [
                        { "optionId": "allow-once", "kind": "allow_once", "name": "allow once" },
                        { "optionId": "reject-once", "kind": "reject_once", "name": "reject once" }
                    ]
                }
            })
            .to_string(),
        );
        assert!(matches!(
            disallowed_write_reading.turn_events.first(),
            Some(PapelizSubscriptionTurnEvent::TurnFailed {
                subscription_check_name: PapelizSubscriptionCheckName::ToolsOff,
                ..
            })
        ));

        // Prefix-spoofed tool names are refused.
        for spoofed_tool_name in [
            "PAPELIZ__readVaultNote",
            "papeliz_other__readVaultNote",
            "other__papeliz__readVaultNote",
            "papeliz__readVaultNote__extra",
        ] {
            let mut spoof_session =
                open_signed_in_grok_turn_session(build_test_grok_turn_request(), true);
            let spoof_reading = spoof_session.read_program_message(
                &json!({
                    "jsonrpc": "2.0",
                    "method": "session/update",
                    "params": {
                        "sessionId": TEST_GROK_SESSION_ID,
                        "update": {
                            "sessionUpdate": "tool_call",
                            "toolCallId": "call_spoof",
                            "title": "use_tool",
                            "rawInput": {
                                "tool_name": spoofed_tool_name,
                                "tool_input": {}
                            },
                            "_meta": { "x.ai/tool": { "name": "use_tool" } }
                        }
                    }
                })
                .to_string(),
            );
            assert!(matches!(
                spoof_reading.turn_events.first(),
                Some(PapelizSubscriptionTurnEvent::TurnFailed {
                    subscription_check_name: PapelizSubscriptionCheckName::ToolsOff,
                    ..
                })
            ));
        }

        // Any active MCP server at `initialize` (even one named `papeliz`) fails closed before `session/new`.
        let grok_driver = PapelizSubscriptionDriverGrok;
        let mut init_mcp_session = grok_driver.open_protocol_session(
            build_test_grok_protocol_context(true),
            PapelizSubscriptionConnectionPurpose::Turn(Box::new(build_test_grok_turn_request())),
        );
        let _ = init_mcp_session.connection_opening_messages();
        let init_mcp_reading =
            init_mcp_session.read_program_message(&recorded_grok_initialize_response_line(
                Some("grok.com"),
                json!([{ "name": "papeliz", "type": "stdio" }]),
            ));
        assert!(init_mcp_reading.replies_to_program.is_empty());
        assert!(matches!(
            init_mcp_reading.turn_events.first(),
            Some(PapelizSubscriptionTurnEvent::TurnFailed {
                subscription_check_name: PapelizSubscriptionCheckName::ToolsOff,
                ..
            })
        ));
    }

    #[test]
    fn program_id_wire_contract_accepts_only_the_four_supported_cli_names() {
        assert_eq!(
            serde_json::to_string(&PapelizSubscriptionProgramId::Codex).unwrap(),
            "\"codex\""
        );
        assert_eq!(
            serde_json::to_string(&PapelizSubscriptionProgramId::Muse).unwrap(),
            "\"muse\""
        );
        assert_eq!(
            serde_json::to_string(&PapelizSubscriptionProgramId::Grok).unwrap(),
            "\"grok\""
        );
        assert_eq!(
            serde_json::to_string(&PapelizSubscriptionProgramId::Opencode).unwrap(),
            "\"opencode\""
        );
        assert_eq!(
            serde_json::from_str::<PapelizSubscriptionProgramId>("\"grok\"").unwrap(),
            PapelizSubscriptionProgramId::Grok
        );
        assert_eq!(
            serde_json::from_str::<PapelizSubscriptionProgramId>("\"opencode\"").unwrap(),
            PapelizSubscriptionProgramId::Opencode
        );
        assert!(serde_json::from_str::<PapelizSubscriptionProgramId>("\"claude\"").is_err());
        assert!(serde_json::from_str::<PapelizSubscriptionProgramId>("\"gemini\"").is_err());
    }

    #[test]
    fn rejects_disallowed_tool_kinds_and_missing_or_unknown_tool_call_ids() {
        for disallowed_kind in ["read", "execute", "edit", "delete", "move"] {
            // Disallowed kind on an initial `tool_call` (even disguised as `use_tool` or `search_tool`).
            let mut disguised_use_session =
                open_signed_in_grok_turn_session(build_test_grok_turn_request(), true);
            let disguised_use_reading = disguised_use_session.read_program_message(
                &json!({
                    "jsonrpc": "2.0",
                    "method": "session/update",
                    "params": {
                        "sessionId": TEST_GROK_SESSION_ID,
                        "update": {
                            "sessionUpdate": "tool_call",
                            "toolCallId": "call_kind_use",
                            "kind": disallowed_kind,
                            "title": "use_tool",
                            "rawInput": {
                                "tool_name": "papeliz__readVaultNote",
                                "tool_input": { "vaultNoteRelativePath": "Welcome.md" }
                            },
                            "_meta": { "x.ai/tool": { "name": "use_tool" } }
                        }
                    }
                })
                .to_string(),
            );
            assert!(matches!(
                disguised_use_reading.turn_events.first(),
                Some(PapelizSubscriptionTurnEvent::TurnFailed {
                    subscription_check_name: PapelizSubscriptionCheckName::ToolsOff,
                    ..
                })
            ));

            let mut disguised_search_session =
                open_signed_in_grok_turn_session(build_test_grok_turn_request(), true);
            let disguised_search_reading = disguised_search_session.read_program_message(
                &json!({
                    "jsonrpc": "2.0",
                    "method": "session/update",
                    "params": {
                        "sessionId": TEST_GROK_SESSION_ID,
                        "update": {
                            "sessionUpdate": "tool_call",
                            "toolCallId": "call_kind_search",
                            "kind": disallowed_kind,
                            "title": "search_tool",
                            "rawInput": { "query": "note" },
                            "_meta": { "x.ai/tool": { "name": "search_tool" } }
                        }
                    }
                })
                .to_string(),
            );
            assert!(matches!(
                disguised_search_reading.turn_events.first(),
                Some(PapelizSubscriptionTurnEvent::TurnFailed {
                    subscription_check_name: PapelizSubscriptionCheckName::ToolsOff,
                    ..
                })
            ));

            // Disallowed kind on a `session/request_permission` fails closed at ToolsOff.
            let mut perm_kind_session =
                open_signed_in_grok_turn_session(build_test_grok_turn_request(), true);
            let perm_kind_reading = perm_kind_session.read_program_message(
                &json!({
                    "jsonrpc": "2.0",
                    "id": 301,
                    "method": "session/request_permission",
                    "params": {
                        "sessionId": TEST_GROK_SESSION_ID,
                        "toolCall": {
                            "toolCallId": "call_perm_kind",
                            "kind": disallowed_kind,
                            "title": "papeliz__readVaultNote",
                            "rawInput": {
                                "variant": "UseTool",
                                "tool_name": "papeliz__readVaultNote",
                                "tool_input": {}
                            },
                            "_meta": { "x.ai/tool": { "name": "use_tool" } }
                        },
                        "options": [
                            { "optionId": "allow-once", "kind": "allow_once", "name": "allow once" },
                            { "optionId": "reject-once", "kind": "reject_once", "name": "reject once" }
                        ]
                    }
                })
                .to_string(),
            );
            assert!(matches!(
                perm_kind_reading.turn_events.first(),
                Some(PapelizSubscriptionTurnEvent::TurnFailed {
                    subscription_check_name: PapelizSubscriptionCheckName::ToolsOff,
                    ..
                })
            ));
        }

        // Nameless `tool_call_update` with missing, empty, or unknown `toolCallId` fails closed.
        for bad_update in [
            json!({ "sessionUpdate": "tool_call_update", "status": "completed" }),
            json!({ "sessionUpdate": "tool_call_update", "toolCallId": "", "status": "completed" }),
            json!({ "sessionUpdate": "tool_call_update", "toolCallId": "call_unknown", "status": "completed" }),
        ] {
            let mut nameless_session =
                open_signed_in_grok_turn_session(build_test_grok_turn_request(), true);
            let nameless_reading = nameless_session.read_program_message(
                &json!({
                    "jsonrpc": "2.0",
                    "method": "session/update",
                    "params": {
                        "sessionId": TEST_GROK_SESSION_ID,
                        "update": bad_update
                    }
                })
                .to_string(),
            );
            assert!(matches!(
                nameless_reading.turn_events.first(),
                Some(PapelizSubscriptionTurnEvent::TurnFailed {
                    subscription_check_name: PapelizSubscriptionCheckName::ToolsOff,
                    ..
                })
            ));
        }

        // A nameless completion update for a previously allowed `toolCallId` with `kind: "other"` passes.
        let mut valid_update_session =
            open_signed_in_grok_turn_session(build_test_grok_turn_request(), true);
        let start_reading = valid_update_session.read_program_message(
            &json!({
                "jsonrpc": "2.0",
                "method": "session/update",
                "params": {
                    "sessionId": TEST_GROK_SESSION_ID,
                    "update": {
                        "sessionUpdate": "tool_call",
                        "toolCallId": "call_valid_1",
                        "title": "use_tool",
                        "rawInput": {
                            "tool_name": "papeliz__readVaultNote",
                            "tool_input": { "vaultNoteRelativePath": "Welcome.md" }
                        },
                        "_meta": { "x.ai/tool": { "name": "use_tool" } }
                    }
                }
            })
            .to_string(),
        );
        assert!(start_reading.turn_events.is_empty());
        let completion_reading = valid_update_session.read_program_message(
            &json!({
                "jsonrpc": "2.0",
                "method": "session/update",
                "params": {
                    "sessionId": TEST_GROK_SESSION_ID,
                    "update": {
                        "sessionUpdate": "tool_call_update",
                        "toolCallId": "call_valid_1",
                        "kind": "other",
                        "status": "completed"
                    }
                }
            })
            .to_string(),
        );
        assert!(completion_reading.turn_events.is_empty());
    }

    #[test]
    fn allows_explicit_null_file_backed_fields_and_refuses_empty_string_or_path() {
        // Explicit JSON `null` for optional file-backed keys on a valid inline call is allowed.
        let mut null_fields_session =
            open_signed_in_grok_turn_session(build_test_grok_turn_request(), true);
        let null_tool_call_reading = null_fields_session.read_program_message(
            &json!({
                "jsonrpc": "2.0",
                "method": "session/update",
                "params": {
                    "sessionId": TEST_GROK_SESSION_ID,
                    "update": {
                        "sessionUpdate": "tool_call",
                        "toolCallId": "call_null_fields",
                        "title": "use_tool",
                        "rawInput": {
                            "tool_name": "papeliz__readVaultNote",
                            "tool_input": { "vaultNoteRelativePath": "Welcome.md" },
                            "tool_input_file": null,
                            "file": null,
                            "source_file": null
                        },
                        "_meta": { "x.ai/tool": { "name": "use_tool" } }
                    }
                }
            })
            .to_string(),
        );
        assert!(null_tool_call_reading.turn_events.is_empty());

        let null_perm_reading = null_fields_session.read_program_message(
            &json!({
                "jsonrpc": "2.0",
                "id": 310,
                "method": "session/request_permission",
                "params": {
                    "sessionId": TEST_GROK_SESSION_ID,
                    "toolCall": {
                        "toolCallId": "call_null_fields",
                        "title": "papeliz__readVaultNote",
                        "rawInput": {
                            "variant": "UseTool",
                            "tool_name": "papeliz__readVaultNote",
                            "tool_input": { "vaultNoteRelativePath": "Welcome.md" },
                            "tool_input_file": null,
                            "file": null,
                            "source_file": null
                        },
                        "_meta": { "x.ai/tool": { "name": "use_tool" } }
                    },
                    "options": [
                        { "optionId": "allow-once", "kind": "allow_once", "name": "allow once" },
                        { "optionId": "reject-once", "kind": "reject_once", "name": "reject once" }
                    ]
                }
            })
            .to_string(),
        );
        assert!(null_perm_reading.turn_events.is_empty());
        let allow_reply: Value =
            serde_json::from_str(&null_perm_reading.replies_to_program[0]).unwrap();
        assert_eq!(
            allow_reply["result"],
            json!({ "outcome": { "outcome": "selected", "optionId": "allow-once" } })
        );

        // Empty string or non-null path on any file-backed field fails closed at ToolsOff.
        for bad_raw_input in [
            json!({ "tool_name": "papeliz__readVaultNote", "tool_input_file": "" }),
            json!({ "tool_name": "papeliz__readVaultNote", "file": "" }),
            json!({ "tool_name": "papeliz__readVaultNote", "source_file": "" }),
            json!({ "tool_name": "papeliz__readVaultNote", "tool_input_file": "secret.json" }),
            json!({ "file": "invoke.json" }),
        ] {
            let mut bad_file_session =
                open_signed_in_grok_turn_session(build_test_grok_turn_request(), true);
            let bad_file_reading = bad_file_session.read_program_message(
                &json!({
                    "jsonrpc": "2.0",
                    "method": "session/update",
                    "params": {
                        "sessionId": TEST_GROK_SESSION_ID,
                        "update": {
                            "sessionUpdate": "tool_call",
                            "toolCallId": "call_bad_file",
                            "title": "use_tool",
                            "rawInput": bad_raw_input,
                            "_meta": { "x.ai/tool": { "name": "use_tool" } }
                        }
                    }
                })
                .to_string(),
            );
            assert!(matches!(
                bad_file_reading.turn_events.first(),
                Some(PapelizSubscriptionTurnEvent::TurnFailed {
                    subscription_check_name: PapelizSubscriptionCheckName::ToolsOff,
                    ..
                })
            ));
        }
    }
}
