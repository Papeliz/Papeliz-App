// Muse Code's driver: `muse serve`, Meta's own session protocol (MSP), as JSON-RPC lines on the program's
// stdin and stdout. A driver is protocol only (papeliz_desktop_subscription_driver_contract.rs): the runner
// owns the process, its working folder, the lines, the timing and the stopping.
//
// Every start fixes these, whatever the person's own Muse settings say:
// - `--preset empty`: Muse offers none of its own tools. `--disable-shell` and `--disable-write` close the
//   sandbox's shell and file writes as well.
// - `--contributor-mode off`, for this process only and never saved. Muse never reports the mode back, so
//   the tools-off check can say only that Papeliz passed the switch.
// - `--trust-workspace`: Muse loads a session's own tool servers only in a trusted folder. The folder is the
//   runner's own empty one, never the vault, so trusting it loads no rules file.
// - `--provider meta`: the person's Meta plan, never another provider from their Muse settings.
//
// Papeliz's note tools reach Muse as the session's own tool server (MCP), and Papeliz's instructions as the
// session's developer prompt. Muse's judge approves tool calls by itself, so Papeliz's write tools stay
// proposals inside Papeliz's own tool server. Papeliz never swaps Muse's home folder, never switches profile
// when a plan's limit is reached, and never answers an approval with a lasting allow.

use std::collections::{HashMap, HashSet};
use std::hash::{BuildHasher, Hasher};
use std::path::Path;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

use serde_json::{json, Map, Value};

use crate::papeliz_desktop_subscription_driver_contract::{
    PapelizNoteToolServerLaunch, PapelizSubscriptionCheckFailure, PapelizSubscriptionCheckName,
    PapelizSubscriptionConnectionPurpose, PapelizSubscriptionDriver,
    PapelizSubscriptionLaunchContext, PapelizSubscriptionPlanWindowKind,
    PapelizSubscriptionProgramCommandOutput, PapelizSubscriptionProgramId,
    PapelizSubscriptionProgramLaunch, PapelizSubscriptionProgramMessageReading,
    PapelizSubscriptionProgramVersionNumbers, PapelizSubscriptionProtocolProgress,
    PapelizSubscriptionProtocolSession, PapelizSubscriptionProtocolSessionContext,
    PapelizSubscriptionSignInCheck, PapelizSubscriptionSignInState,
    PapelizSubscriptionSupportedVersionRange, PapelizSubscriptionTurnEvent,
    PapelizSubscriptionTurnRequest,
};
use crate::papeliz_desktop_subscription_note_tool_server_link::is_canonical_papeliz_note_tool_name;

// ---------------------------------------------------------------------------------------------------
// The program and its commands
// ---------------------------------------------------------------------------------------------------

const PAPELIZ_MUSE_PROGRAM_FILE_STEM: &str = "muse";

// Tested with Muse Code 1.4.25. Papeliz drives the 1.4 releases from that one on; any other version gets
// "this version isn't supported yet".
const PAPELIZ_MUSE_SUPPORTED_VERSION_RANGE: PapelizSubscriptionSupportedVersionRange =
    PapelizSubscriptionSupportedVersionRange {
        lowest_supported_version: PapelizSubscriptionProgramVersionNumbers {
            major_version_number: 1,
            minor_version_number: 4,
            patch_version_number: 25,
        },
        first_unsupported_version: PapelizSubscriptionProgramVersionNumbers {
            major_version_number: 1,
            minor_version_number: 5,
            patch_version_number: 0,
        },
    };

const PAPELIZ_MUSE_VERSION_COMMAND_ARGUMENTS: [&str; 1] = ["--version"];

// Muse's own allowance command: no model turn, and it names the plan when someone is signed in.
const PAPELIZ_MUSE_SIGN_IN_CHECK_COMMAND_ARGUMENTS: [&str; 2] = ["usage", "--json"];
// Muse's configured MCP server listing, read in memory by name only so every user server is
// disabled for this run and any conflicting `papeliz` server fails closed before Muse starts.
const PAPELIZ_MUSE_OWN_TOOL_SERVERS_COMMAND_ARGUMENTS: [&str; 3] = ["mcp", "list", "--json"];
const PAPELIZ_MUSE_SIGN_IN_COMMAND_TEXT: &str = "muse login";
const PAPELIZ_MUSE_NO_USAGE_YET_REASON: &str = "server_sent_no_usage";
// Muse Code 1.4 lists no update command of its own, so the page gets none rather than a made-up one.
const PAPELIZ_MUSE_UPDATE_COMMAND_TEXT: &str = "";

// The fixed arguments of every start. The page never adds to them.
const PAPELIZ_MUSE_SERVE_ARGUMENTS: [&str; 10] = [
    "serve",
    "--provider",
    "meta",
    "--preset",
    "empty",
    "--disable-shell",
    "--disable-write",
    "--trust-workspace",
    "--contributor-mode",
    "off",
];

// A profile folder points Muse's settings folders (the XDG folders it reads) inside it, so a second
// account keeps its own sign-in and settings there. Never the home folder.
const PAPELIZ_MUSE_PROFILE_FOLDER_ENVIRONMENT_SUBFOLDERS: [(&str, &str); 3] = [
    ("XDG_CONFIG_HOME", "xdg-config"),
    ("XDG_DATA_HOME", "xdg-data"),
    ("XDG_CACHE_HOME", "xdg-cache"),
];

// Meta can switch app access off for a Muse Code version (the SDK's switch-off). The program then exits
// with this code, and Papeliz waits rather than working around it.
const PAPELIZ_MUSE_SWITCHED_OFF_EXIT_CODE: i32 = 5;
const PAPELIZ_MUSE_SWITCHED_OFF_DETAIL: &str =
    "Muse Code answered: apps can't drive this version (exit code 5). Papeliz waits for Meta to turn it back on.";

// ---------------------------------------------------------------------------------------------------
// The protocol's fixed values
// ---------------------------------------------------------------------------------------------------

// MSP's client name allows only `[a-z0-9_]`.
const PAPELIZ_MUSE_CLIENT_NAME: &str = "papeliz";
const PAPELIZ_MUSE_CLIENT_TITLE: &str = "Papeliz";
const PAPELIZ_MUSE_SESSION_TOOL_SERVERS_CAPABILITY: &str = "sessionMcp";
const PAPELIZ_MUSE_NOTE_TOOL_SERVER_NAME: &str = "papeliz";
// Muse names a session tool server's tools `mcp__<server>__<tool>`.
const PAPELIZ_MUSE_NOTE_TOOL_NAME_PREFIX: &str = "mcp__papeliz__";
// Muse's judge decides first and hands a call to Papeliz only when it escalates.
const PAPELIZ_MUSE_SESSION_APPROVAL_MODE: &str = "onRequest";
const PAPELIZ_MUSE_FIVE_HOUR_WINDOW_DURATION_MINUTES: u64 = 300;
const PAPELIZ_MUSE_JSON_RPC_METHOD_NOT_FOUND_CODE: i64 = -32601;
// Muse's own words in a failure detail are cut to this many characters.
const PAPELIZ_MUSE_PROGRAM_WORDS_LONGEST_CHARACTER_COUNT: usize = 400;

// The chat so far goes before the new message, since every turn starts a fresh Muse session.
const PAPELIZ_MUSE_EARLIER_CONVERSATION_HEADING: &str = "The conversation so far:";
const PAPELIZ_MUSE_NEW_MESSAGE_HEADING: &str = "The new message:";

const PAPELIZ_MUSE_OWN_TOOLS_OFF_DETAIL: &str =
    "Muse's own tools are off (--preset empty, --disable-shell, --disable-write). Papeliz passed Contributor mode off; Muse Code doesn't report it back.";
const PAPELIZ_MUSE_NOTE_TOOLS_REFUSED_DETAIL: &str =
    "Muse Code didn't accept Papeliz's note tools as the session's tool server.";

// ---------------------------------------------------------------------------------------------------
// The driver
// ---------------------------------------------------------------------------------------------------

pub struct PapelizSubscriptionDriverMuse;

impl PapelizSubscriptionDriver for PapelizSubscriptionDriverMuse {
    fn subscription_program_id(&self) -> PapelizSubscriptionProgramId {
        PapelizSubscriptionProgramId::Muse
    }

    fn program_file_stem(&self) -> &'static str {
        PAPELIZ_MUSE_PROGRAM_FILE_STEM
    }

    fn supported_version_range(&self) -> PapelizSubscriptionSupportedVersionRange {
        PAPELIZ_MUSE_SUPPORTED_VERSION_RANGE
    }

    fn version_command_arguments(&self) -> Vec<String> {
        PAPELIZ_MUSE_VERSION_COMMAND_ARGUMENTS
            .iter()
            .map(|argument| argument.to_string())
            .collect()
    }

    fn read_program_version(
        &self,
        version_command_output: &PapelizSubscriptionProgramCommandOutput,
    ) -> Option<PapelizSubscriptionProgramVersionNumbers> {
        read_papeliz_muse_version_numbers(
            &version_command_output.program_command_standard_output_text,
        )
    }

    fn update_command_text(&self) -> String {
        PAPELIZ_MUSE_UPDATE_COMMAND_TEXT.to_string()
    }

    fn sign_in_check(&self) -> PapelizSubscriptionSignInCheck {
        PapelizSubscriptionSignInCheck::ProgramCommand {
            sign_in_command_arguments: PAPELIZ_MUSE_SIGN_IN_CHECK_COMMAND_ARGUMENTS
                .iter()
                .map(|argument| argument.to_string())
                .collect(),
        }
    }

    fn read_sign_in_command_output(
        &self,
        sign_in_command_output: &PapelizSubscriptionProgramCommandOutput,
    ) -> PapelizSubscriptionSignInState {
        read_papeliz_muse_sign_in_state(
            &sign_in_command_output.program_command_standard_output_text,
        )
    }

    fn sign_in_command_text(&self) -> String {
        PAPELIZ_MUSE_SIGN_IN_COMMAND_TEXT.to_string()
    }

    fn own_tool_server_names_command_arguments(&self) -> Option<Vec<String>> {
        Some(
            PAPELIZ_MUSE_OWN_TOOL_SERVERS_COMMAND_ARGUMENTS
                .iter()
                .map(|argument| argument.to_string())
                .collect(),
        )
    }

    fn read_own_tool_server_names(
        &self,
        own_tool_server_names_command_output: &PapelizSubscriptionProgramCommandOutput,
    ) -> Result<Vec<String>, String> {
        let unreadable_server_list_error =
            "Papeliz couldn't read the list of your own Muse Code tool servers, so it couldn't turn them off.";
        if own_tool_server_names_command_output.program_command_exit_code != Some(0) {
            return Err(unreadable_server_list_error.to_string());
        }
        let own_tool_servers_envelope = serde_json::from_str::<Value>(
            own_tool_server_names_command_output
                .program_command_standard_output_text
                .trim(),
        )
        .map_err(|_| unreadable_server_list_error.to_string())?;
        let own_tool_servers = own_tool_servers_envelope
            .get("servers")
            .and_then(Value::as_array)
            .ok_or_else(|| unreadable_server_list_error.to_string())?;
        let mut seen_own_tool_server_names = HashSet::new();
        let mut own_tool_server_names = Vec::with_capacity(own_tool_servers.len());
        for own_tool_server in own_tool_servers {
            let own_tool_server_name = own_tool_server
                .get("name")
                .and_then(Value::as_str)
                .ok_or_else(|| unreadable_server_list_error.to_string())?;
            if seen_own_tool_server_names.insert(own_tool_server_name.to_string()) {
                own_tool_server_names.push(own_tool_server_name.to_string());
            }
        }
        match muse_own_tool_server_names_problem(&own_tool_server_names) {
            Some(own_tool_server_names_problem) => Err(own_tool_server_names_problem),
            None => Ok(own_tool_server_names),
        }
    }

    fn profile_folder_environment_additions(
        &self,
        program_profile_folder_path: &Path,
    ) -> Vec<(String, String)> {
        PAPELIZ_MUSE_PROFILE_FOLDER_ENVIRONMENT_SUBFOLDERS
            .iter()
            .map(|(environment_variable_name, profile_subfolder_name)| {
                (
                    environment_variable_name.to_string(),
                    program_profile_folder_path
                        .join(profile_subfolder_name)
                        .to_string_lossy()
                        .into_owned(),
                )
            })
            .collect()
    }

    // The tool server and instructions travel in the protocol (session/start), not on the command
    // line. Any user-configured Muse MCP servers read before launch are explicitly disabled per
    // process with `-c mcpServers.<name>.enabled=false`.
    fn program_launch(
        &self,
        launch_context: &PapelizSubscriptionLaunchContext,
    ) -> PapelizSubscriptionProgramLaunch {
        let mut program_launch_arguments: Vec<String> = PAPELIZ_MUSE_SERVE_ARGUMENTS
            .iter()
            .map(|argument| argument.to_string())
            .collect();
        for own_tool_server_name in &launch_context.own_tool_server_names_to_turn_off {
            if is_muse_bare_settings_key(own_tool_server_name)
                && !own_tool_server_name.eq_ignore_ascii_case(PAPELIZ_MUSE_NOTE_TOOL_SERVER_NAME)
            {
                program_launch_arguments.push("-c".to_string());
                program_launch_arguments
                    .push(format!("mcpServers.{own_tool_server_name}.enabled=false"));
            }
        }
        PapelizSubscriptionProgramLaunch {
            program_launch_arguments,
            program_environment_additions: launch_context
                .program_profile_folder_path
                .as_deref()
                .map(|program_profile_folder_path| {
                    self.profile_folder_environment_additions(program_profile_folder_path)
                })
                .unwrap_or_default(),
        }
    }

    fn open_protocol_session(
        &self,
        protocol_session_context: PapelizSubscriptionProtocolSessionContext,
        subscription_connection_purpose: PapelizSubscriptionConnectionPurpose,
    ) -> Box<dyn PapelizSubscriptionProtocolSession> {
        Box::new(PapelizMuseSubscriptionProtocolSession::new(
            protocol_session_context,
            subscription_connection_purpose,
        ))
    }

    fn read_program_exit(
        &self,
        program_exit_code: Option<i32>,
    ) -> Option<PapelizSubscriptionCheckFailure> {
        (program_exit_code == Some(PAPELIZ_MUSE_SWITCHED_OFF_EXIT_CODE)).then(|| {
            PapelizSubscriptionCheckFailure {
                subscription_check_name: PapelizSubscriptionCheckName::Start,
                subscription_check_failure_detail: PAPELIZ_MUSE_SWITCHED_OFF_DETAIL.to_string(),
            }
        })
    }
}

// A settings key segment Muse's `-c mcpServers.<name>.enabled=false` accepts without dot-splitting
// or rejecting the key.
fn is_muse_bare_settings_key(settings_key: &str) -> bool {
    !settings_key.is_empty()
        && settings_key.chars().all(|settings_key_character| {
            settings_key_character.is_ascii_alphanumeric()
                || settings_key_character == '_'
                || settings_key_character == '-'
        })
}

// Why the person's own Muse MCP servers can't all be safely turned off, or None when they can.
// Any server named "papeliz" would collide with Papeliz's session MCP server and approval prefix.
fn muse_own_tool_server_names_problem(own_tool_server_names: &[String]) -> Option<String> {
    if own_tool_server_names
        .iter()
        .any(|own_tool_server_name| !is_muse_bare_settings_key(own_tool_server_name))
    {
        return Some(
            "One of your own Muse Code tool servers has a name with characters Papeliz can't pass to Muse Code, so it couldn't be turned off for this chat. Rename it in Muse Code to letters, digits, - and _ only."
                .to_string(),
        );
    }
    if own_tool_server_names.iter().any(|own_tool_server_name| {
        own_tool_server_name.eq_ignore_ascii_case(PAPELIZ_MUSE_NOTE_TOOL_SERVER_NAME)
    }) {
        return Some(
            "One of your own Muse Code tool servers is named \"papeliz\", the name Papeliz uses for its note tools. Rename it in Muse Code."
                .to_string(),
        );
    }
    None
}

// Extracts the canonical Papeliz note tool names registered for this turn when definitions are
// provided. An empty JSON array returns None (for recorded fixtures); malformed JSON fails closed
// with an empty set.
fn read_allowed_papeliz_note_tool_names(
    note_tool_definitions_json: &str,
) -> Option<HashSet<String>> {
    let Ok(note_tool_definitions) = serde_json::from_str::<Vec<Value>>(note_tool_definitions_json)
    else {
        return Some(HashSet::new());
    };
    if note_tool_definitions.is_empty() {
        return None;
    }
    let allowed_tool_names = note_tool_definitions
        .iter()
        .filter_map(|note_tool_definition| {
            note_tool_definition
                .pointer("/function/name")
                .and_then(Value::as_str)
        })
        .filter(|note_tool_name| is_canonical_papeliz_note_tool_name(note_tool_name))
        .map(str::to_string)
        .collect();
    Some(allowed_tool_names)
}

// The first `major.minor.patch` in the version command's output, for example "1.4.25" in
// "muse 1.4.25 (1.4.25-R9361.1)".
fn read_papeliz_muse_version_numbers(
    version_command_output_text: &str,
) -> Option<PapelizSubscriptionProgramVersionNumbers> {
    version_command_output_text
        .split(|character: char| !(character.is_ascii_digit() || character == '.'))
        .find_map(|version_candidate_text| {
            let mut version_number_texts = version_candidate_text.split('.');
            Some(PapelizSubscriptionProgramVersionNumbers {
                major_version_number: version_number_texts.next()?.parse().ok()?,
                minor_version_number: version_number_texts.next()?.parse().ok()?,
                patch_version_number: version_number_texts.next()?.parse().ok()?,
            })
        })
}

// `muse usage --json` prints `{"allowance":{"tier":"<plan>",...},"reason":null,"hint":null}` when someone
// is signed in. Before the first message in a new window the server has no usage yet, and Muse says so
// with the reason `server_sent_no_usage`: still signed in, with no plan name. Without an allowance, a
// reason or hint about signing in means no one is.
fn read_papeliz_muse_sign_in_state(
    usage_command_output_text: &str,
) -> PapelizSubscriptionSignInState {
    let Ok(muse_usage_report) = serde_json::from_str::<Value>(usage_command_output_text.trim())
    else {
        return PapelizSubscriptionSignInState::Unknown;
    };
    if muse_usage_report.get("reason").and_then(Value::as_str)
        == Some(PAPELIZ_MUSE_NO_USAGE_YET_REASON)
    {
        return PapelizSubscriptionSignInState::SignedIn {
            signed_in_plan_name: None,
        };
    }
    if let Some(muse_allowance) = muse_usage_report
        .get("allowance")
        .filter(|allowance| allowance.is_object())
    {
        let signed_in_plan_name = muse_allowance
            .get("tier")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|plan_name| !plan_name.is_empty())
            .map(str::to_string);
        return PapelizSubscriptionSignInState::SignedIn {
            signed_in_plan_name,
        };
    }
    let reason_and_hint_text = ["reason", "hint"]
        .iter()
        .filter_map(|report_field_name| {
            muse_usage_report
                .get(*report_field_name)
                .and_then(Value::as_str)
        })
        .collect::<Vec<_>>()
        .join(" ")
        .to_lowercase();
    let says_no_one_is_signed_in = ["login", "log in", "logged", "sign in", "signed", "auth"]
        .iter()
        .any(|sign_in_word| reason_and_hint_text.contains(sign_in_word));
    if says_no_one_is_signed_in {
        PapelizSubscriptionSignInState::NotSignedIn
    } else {
        PapelizSubscriptionSignInState::Unknown
    }
}

// ---------------------------------------------------------------------------------------------------
// One connection: initialize, session/start, turn/start, and Muse's messages read as turn events
// ---------------------------------------------------------------------------------------------------

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum PapelizMuseJsonRpcRequestPurpose {
    Initialize,
    SessionStart,
    TurnStart,
    TurnInterrupt,
    ApprovalDecide,
    UserInputCancel,
}

// One of Muse's answer messages (`agentMessage` items in the `finalAnswer` phase), and how much of its text
// has gone to the page. Commentary items ("Reading your note now.") stay out of the answer.
struct PapelizMuseAnswerItem {
    muse_item_id: String,
    streamed_answer_text: String,
}

pub struct PapelizMuseSubscriptionProtocolSession {
    protocol_session_context: PapelizSubscriptionProtocolSessionContext,
    // None for a sign-in check connection, which opens no session.
    subscription_turn_request: Option<Box<PapelizSubscriptionTurnRequest>>,
    // When the turn provided tool definitions, only those canonical Papeliz tool names are
    // permitted under the `mcp__papeliz__` prefix.
    allowed_papeliz_note_tool_names: Option<HashSet<String>>,
    next_json_rpc_request_id: u64,
    json_rpc_request_purposes_by_id: HashMap<u64, PapelizMuseJsonRpcRequestPurpose>,
    muse_session_id: Option<String>,
    muse_turn_id: Option<String>,
    muse_answer_items: Vec<PapelizMuseAnswerItem>,
    decided_muse_approval_ids: HashSet<String>,
    // A model call's tokens wait for the context window, which Muse reports just after them.
    pending_model_call_token_counts: Option<(u64, u64)>,
    latest_context_window_token_count: Option<u64>,
    turn_cancel_requested: bool,
    turn_ended: bool,
}

impl PapelizMuseSubscriptionProtocolSession {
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
                read_allowed_papeliz_note_tool_names(&turn_request.note_tool_definitions_json)
            });
        PapelizMuseSubscriptionProtocolSession {
            protocol_session_context,
            subscription_turn_request,
            allowed_papeliz_note_tool_names,
            next_json_rpc_request_id: 1,
            json_rpc_request_purposes_by_id: HashMap::new(),
            muse_session_id: None,
            muse_turn_id: None,
            muse_answer_items: Vec::new(),
            decided_muse_approval_ids: HashSet::new(),
            pending_model_call_token_counts: None,
            latest_context_window_token_count: None,
            turn_cancel_requested: false,
            turn_ended: false,
        }
    }

    fn is_allowed_papeliz_note_tool_name(&self, muse_tool_name: &str) -> bool {
        if self
            .protocol_session_context
            .note_tool_server_launch
            .is_none()
        {
            return false;
        }
        let Some(unprefixed_tool_name) = muse_tool_name
            .strip_prefix(PAPELIZ_MUSE_NOTE_TOOL_NAME_PREFIX)
            .filter(|tool_name| !tool_name.is_empty())
        else {
            return false;
        };
        match &self.allowed_papeliz_note_tool_names {
            Some(allowed_tool_names) => allowed_tool_names.contains(unprefixed_tool_name),
            None => true,
        }
    }

    fn build_json_rpc_request_line(
        &mut self,
        json_rpc_request_purpose: PapelizMuseJsonRpcRequestPurpose,
        json_rpc_method_name: &str,
        json_rpc_request_params: Value,
    ) -> String {
        let json_rpc_request_id = self.next_json_rpc_request_id;
        self.next_json_rpc_request_id += 1;
        self.json_rpc_request_purposes_by_id
            .insert(json_rpc_request_id, json_rpc_request_purpose);
        json!({
            "jsonrpc": "2.0",
            "id": json_rpc_request_id,
            "method": json_rpc_method_name,
            "params": json_rpc_request_params,
        })
        .to_string()
    }

    fn build_session_start_line(&mut self) -> String {
        let Some(subscription_turn_request) = self.subscription_turn_request.as_ref() else {
            return String::new();
        };
        let mut muse_session_config = Map::new();
        muse_session_config.insert(
            "developerPrompt".to_string(),
            Value::String(
                subscription_turn_request
                    .papeliz_assistant_instructions_text
                    .clone(),
            ),
        );
        if let Some(note_tool_server_launch) = self
            .protocol_session_context
            .note_tool_server_launch
            .as_ref()
        {
            muse_session_config.insert(
                "mcpServers".to_string(),
                json!({ PAPELIZ_MUSE_NOTE_TOOL_SERVER_NAME: build_papeliz_muse_note_tool_server_config(note_tool_server_launch) }),
            );
        }
        let mut session_start_params = json!({
            "commandId": create_papeliz_muse_command_id(),
            "workspaceRoot": self.protocol_session_context.runner_working_folder_path.to_string_lossy(),
            "approvalMode": PAPELIZ_MUSE_SESSION_APPROVAL_MODE,
            "config": Value::Object(muse_session_config),
        });
        if let Some(chosen_model_name) = subscription_turn_request
            .chosen_model_name
            .as_deref()
            .map(str::trim)
            .filter(|chosen_model_name| !chosen_model_name.is_empty())
        {
            session_start_params["modelId"] = Value::String(chosen_model_name.to_string());
        }
        self.build_json_rpc_request_line(
            PapelizMuseJsonRpcRequestPurpose::SessionStart,
            "session/start",
            session_start_params,
        )
    }

    fn end_turn_with_failure(
        &mut self,
        subscription_check_name: PapelizSubscriptionCheckName,
        turn_failure_detail: String,
        program_message_reading: &mut PapelizSubscriptionProgramMessageReading,
    ) {
        if self.turn_ended {
            return;
        }
        self.flush_pending_token_usage(program_message_reading);
        program_message_reading
            .turn_events
            .push(PapelizSubscriptionTurnEvent::TurnFailed {
                subscription_check_name,
                turn_failure_detail,
            });
        program_message_reading
            .protocol_progress
            .push(PapelizSubscriptionProtocolProgress::TurnEnded);
        self.turn_ended = true;
    }

    fn end_turn_finished(
        &mut self,
        program_message_reading: &mut PapelizSubscriptionProgramMessageReading,
    ) {
        if self.turn_ended {
            return;
        }
        self.flush_pending_token_usage(program_message_reading);
        program_message_reading
            .turn_events
            .push(PapelizSubscriptionTurnEvent::TurnFinished);
        program_message_reading
            .protocol_progress
            .push(PapelizSubscriptionProtocolProgress::TurnEnded);
        self.turn_ended = true;
    }

    // A turn that must stop now: the interrupt goes to Muse, and the turn ends with the failure.
    fn stop_turn_with_failure(
        &mut self,
        subscription_check_name: PapelizSubscriptionCheckName,
        turn_failure_detail: String,
        program_message_reading: &mut PapelizSubscriptionProgramMessageReading,
    ) {
        if self.turn_ended {
            return;
        }
        program_message_reading
            .replies_to_program
            .extend(self.build_turn_interrupt_lines());
        self.end_turn_with_failure(
            subscription_check_name,
            turn_failure_detail,
            program_message_reading,
        );
    }

    fn build_turn_interrupt_lines(&mut self) -> Vec<String> {
        let Some(muse_session_id) = self.muse_session_id.clone() else {
            return Vec::new();
        };
        let mut turn_interrupt_params = json!({
            "commandId": create_papeliz_muse_command_id(),
            "sessionId": muse_session_id,
        });
        if let Some(muse_turn_id) = self.muse_turn_id.as_ref() {
            turn_interrupt_params["turnId"] = Value::String(muse_turn_id.clone());
        }
        vec![self.build_json_rpc_request_line(
            PapelizMuseJsonRpcRequestPurpose::TurnInterrupt,
            "turn/interrupt",
            turn_interrupt_params,
        )]
    }

    fn flush_pending_token_usage(
        &mut self,
        program_message_reading: &mut PapelizSubscriptionProgramMessageReading,
    ) {
        let Some((input_token_count, output_token_count)) =
            self.pending_model_call_token_counts.take()
        else {
            return;
        };
        let context_window_token_count_override =
            self.subscription_turn_request
                .as_ref()
                .and_then(|subscription_turn_request| {
                    subscription_turn_request
                        .subscription_program_settings
                        .context_window_token_count_override
                });
        program_message_reading
            .turn_events
            .push(PapelizSubscriptionTurnEvent::TokenUsage {
                input_token_count,
                output_token_count,
                context_window_token_count: context_window_token_count_override
                    .or(self.latest_context_window_token_count),
            });
    }

    fn is_this_muse_session(&self, muse_message_params: &Value) -> bool {
        match (
            self.muse_session_id.as_deref(),
            muse_message_params.get("sessionId").and_then(Value::as_str),
        ) {
            (Some(muse_session_id), Some(message_session_id)) => {
                muse_session_id == message_session_id
            }
            _ => false,
        }
    }

    fn read_json_rpc_response(
        &mut self,
        json_rpc_response_id: &Value,
        muse_response_message: &Value,
        program_message_reading: &mut PapelizSubscriptionProgramMessageReading,
    ) {
        let Some(json_rpc_request_purpose) =
            json_rpc_response_id
                .as_u64()
                .and_then(|json_rpc_request_id| {
                    self.json_rpc_request_purposes_by_id
                        .remove(&json_rpc_request_id)
                })
        else {
            return;
        };
        if let Some(json_rpc_error) = muse_response_message.get("error") {
            let muse_error_words = json_rpc_error
                .get("message")
                .and_then(Value::as_str)
                .unwrap_or_default();
            let (subscription_check_name, papeliz_failure_words) = match json_rpc_request_purpose {
                PapelizMuseJsonRpcRequestPurpose::Initialize => (
                    PapelizSubscriptionCheckName::Start,
                    "Muse Code refused Papeliz's connection.",
                ),
                PapelizMuseJsonRpcRequestPurpose::SessionStart => (
                    PapelizSubscriptionCheckName::Start,
                    "Muse Code didn't open a session for the message.",
                ),
                PapelizMuseJsonRpcRequestPurpose::TurnStart => (
                    PapelizSubscriptionCheckName::Turn,
                    "Muse Code didn't take the message.",
                ),
                // Stopping, approvals and declined questions: the turn's own end says what happened.
                PapelizMuseJsonRpcRequestPurpose::TurnInterrupt
                | PapelizMuseJsonRpcRequestPurpose::ApprovalDecide
                | PapelizMuseJsonRpcRequestPurpose::UserInputCancel => return,
            };
            let turn_failure_detail =
                describe_papeliz_muse_failure(papeliz_failure_words, muse_error_words);
            self.end_turn_with_failure(
                subscription_check_name,
                turn_failure_detail,
                program_message_reading,
            );
            return;
        }
        let muse_result = muse_response_message
            .get("result")
            .cloned()
            .unwrap_or(Value::Null);
        match json_rpc_request_purpose {
            PapelizMuseJsonRpcRequestPurpose::Initialize => {
                self.read_initialize_result(&muse_result, program_message_reading)
            }
            PapelizMuseJsonRpcRequestPurpose::SessionStart => {
                let Some(muse_session_id) = muse_result
                    .pointer("/session/sessionId")
                    .and_then(Value::as_str)
                else {
                    self.end_turn_with_failure(
                        PapelizSubscriptionCheckName::Start,
                        "Muse Code opened a session without an ID.".to_string(),
                        program_message_reading,
                    );
                    return;
                };
                self.muse_session_id = Some(muse_session_id.to_string());
                program_message_reading
                    .protocol_progress
                    .push(PapelizSubscriptionProtocolProgress::ConnectionOpened);
            }
            PapelizMuseJsonRpcRequestPurpose::TurnStart => {
                if let Some(muse_turn_id) = muse_result.get("turnId").and_then(Value::as_str) {
                    self.muse_turn_id = Some(muse_turn_id.to_string());
                }
            }
            PapelizMuseJsonRpcRequestPurpose::TurnInterrupt
            | PapelizMuseJsonRpcRequestPurpose::ApprovalDecide
            | PapelizMuseJsonRpcRequestPurpose::UserInputCancel => {}
        }
    }

    // Muse grants the session tool server capability here, before any session. A turn without it would
    // run without Papeliz's note tools, so it stops at the tools-off check.
    fn read_initialize_result(
        &mut self,
        muse_initialize_result: &Value,
        program_message_reading: &mut PapelizSubscriptionProgramMessageReading,
    ) {
        let session_tool_servers_granted = muse_initialize_result
            .get("grantedCapabilities")
            .and_then(Value::as_array)
            .is_some_and(|granted_capabilities| {
                granted_capabilities.iter().any(|granted_capability| {
                    granted_capability.as_str()
                        == Some(PAPELIZ_MUSE_SESSION_TOOL_SERVERS_CAPABILITY)
                })
            });
        let tools_off_check_detail = if session_tool_servers_granted {
            PAPELIZ_MUSE_OWN_TOOLS_OFF_DETAIL.to_string()
        } else {
            PAPELIZ_MUSE_NOTE_TOOLS_REFUSED_DETAIL.to_string()
        };
        program_message_reading.protocol_progress.push(
            PapelizSubscriptionProtocolProgress::ToolsOffChecked {
                tools_off_check_passed: session_tool_servers_granted,
                tools_off_check_detail: tools_off_check_detail.clone(),
            },
        );
        if self.subscription_turn_request.is_none() {
            // A sign-in check connection opens no session, so it leaves nothing in Muse's session store.
            program_message_reading
                .protocol_progress
                .push(PapelizSubscriptionProtocolProgress::TurnEnded);
            self.turn_ended = true;
            return;
        }
        if !session_tool_servers_granted {
            self.end_turn_with_failure(
                PapelizSubscriptionCheckName::ToolsOff,
                tools_off_check_detail,
                program_message_reading,
            );
            return;
        }
        program_message_reading
            .replies_to_program
            .push(json!({ "jsonrpc": "2.0", "method": "initialized", "params": {} }).to_string());
        let session_start_line = self.build_session_start_line();
        program_message_reading
            .replies_to_program
            .push(session_start_line);
    }

    fn read_server_request(
        &mut self,
        json_rpc_request_id: &Value,
        muse_request_method_name: &str,
        muse_request_params: &Value,
        program_message_reading: &mut PapelizSubscriptionProgramMessageReading,
    ) {
        match muse_request_method_name {
            // The answer to Muse's request only acknowledges it. The decision goes as its own command.
            "approval/request" => {
                program_message_reading
                    .replies_to_program
                    .push(build_papeliz_muse_receipt_line(json_rpc_request_id));
                self.decide_muse_approval(muse_request_params, program_message_reading);
            }
            // Papeliz asks Muse for no questions (userInputDialogs: false); one that comes anyway is declined.
            "userInput/request" => {
                program_message_reading
                    .replies_to_program
                    .push(build_papeliz_muse_receipt_line(json_rpc_request_id));
                let user_input_cancel_params = json!({
                    "commandId": create_papeliz_muse_command_id(),
                    "sessionId": muse_request_params.get("sessionId").cloned().unwrap_or(Value::Null),
                    "userInputId": muse_request_params.get("userInputId").cloned().unwrap_or(Value::Null),
                    "reason": "Papeliz can't show questions from Muse Code.",
                });
                let user_input_cancel_line = self.build_json_rpc_request_line(
                    PapelizMuseJsonRpcRequestPurpose::UserInputCancel,
                    "userInput/cancel",
                    user_input_cancel_params,
                );
                program_message_reading
                    .replies_to_program
                    .push(user_input_cancel_line);
            }
            _ => program_message_reading.replies_to_program.push(
                json!({
                    "jsonrpc": "2.0",
                    "id": json_rpc_request_id,
                    "error": {
                        "code": PAPELIZ_MUSE_JSON_RPC_METHOD_NOT_FOUND_CODE,
                        "message": format!("Papeliz doesn't handle {muse_request_method_name}."),
                    },
                })
                .to_string(),
            ),
        }
    }

    // An approval Muse's judge handed over. Papeliz's own note tools are allowed once: a write there is only
    // a proposal the person accepts. Anything else means one of Muse's own tools is asking to run, so it is
    // rejected once and the turn stops at the tools-off check. Never a choice that lasts beyond this call.
    fn decide_muse_approval(
        &mut self,
        muse_approval_params: &Value,
        program_message_reading: &mut PapelizSubscriptionProgramMessageReading,
    ) {
        let Some(muse_approval_id) = muse_approval_params
            .get("approvalId")
            .and_then(Value::as_str)
        else {
            return;
        };
        if !self
            .decided_muse_approval_ids
            .insert(muse_approval_id.to_string())
        {
            return;
        }
        let approval_tool_name = read_papeliz_muse_approval_tool_name(muse_approval_params);
        let is_papeliz_note_tool = muse_approval_params
            .pointer("/subject/kind")
            .and_then(Value::as_str)
            == Some("tool")
            && self.is_allowed_papeliz_note_tool_name(&approval_tool_name);
        let chosen_muse_approval_choice_id =
            choose_papeliz_muse_approval_choice_id(muse_approval_params, is_papeliz_note_tool);
        if let Some(chosen_muse_approval_choice_id) = chosen_muse_approval_choice_id {
            let approval_decide_params = json!({
                "commandId": create_papeliz_muse_command_id(),
                "sessionId": muse_approval_params.get("sessionId").cloned().unwrap_or(Value::Null),
                "approvalId": muse_approval_id,
                "choiceId": chosen_muse_approval_choice_id,
                "requirementId": muse_approval_params.get("currentRequirementId").cloned().unwrap_or(Value::Null),
            });
            let approval_decide_line = self.build_json_rpc_request_line(
                PapelizMuseJsonRpcRequestPurpose::ApprovalDecide,
                "approval/decide",
                approval_decide_params,
            );
            program_message_reading
                .replies_to_program
                .push(approval_decide_line);
            if is_papeliz_note_tool {
                return;
            }
        }
        let turn_failure_detail = if is_papeliz_note_tool {
            format!("Muse Code asked about {approval_tool_name}, and offered no one-time answer.")
        } else {
            format!(
                "Muse Code asked to run its own tool ({}), which Papeliz keeps off.",
                describe_papeliz_muse_approval_subject(muse_approval_params)
            )
        };
        self.stop_turn_with_failure(
            PapelizSubscriptionCheckName::ToolsOff,
            turn_failure_detail,
            program_message_reading,
        );
    }

    fn read_notification(
        &mut self,
        muse_notification_method_name: &str,
        muse_notification_params: &Value,
        program_message_reading: &mut PapelizSubscriptionProgramMessageReading,
    ) {
        match muse_notification_method_name {
            "approval/requested" => {
                self.decide_muse_approval(muse_notification_params, program_message_reading)
            }
            "item/started" | "item/completed"
                if self.is_this_muse_session(muse_notification_params) =>
            {
                let muse_item = muse_notification_params
                    .get("item")
                    .cloned()
                    .unwrap_or(Value::Null);
                self.read_muse_item(
                    &muse_item,
                    muse_notification_method_name == "item/completed",
                    program_message_reading,
                );
            }
            "item/delta" if self.is_this_muse_session(muse_notification_params) => {
                self.read_muse_item_delta(muse_notification_params, program_message_reading)
            }
            "session/tokenUsage" if self.is_this_muse_session(muse_notification_params) => {
                self.flush_pending_token_usage(program_message_reading);
                let input_token_count = muse_notification_params
                    .get("promptTokens")
                    .and_then(Value::as_u64)
                    .or_else(|| {
                        muse_notification_params
                            .pointer("/usage/inputTokens")
                            .and_then(Value::as_u64)
                    })
                    .unwrap_or(0);
                let output_token_count = muse_notification_params
                    .pointer("/usage/outputTokens")
                    .and_then(Value::as_u64)
                    .unwrap_or(0);
                self.pending_model_call_token_counts =
                    Some((input_token_count, output_token_count));
            }
            "session/contextUsage" if self.is_this_muse_session(muse_notification_params) => {
                if let Some(context_window_token_count) = muse_notification_params
                    .get("windowTokens")
                    .and_then(Value::as_u64)
                {
                    self.latest_context_window_token_count = Some(context_window_token_count);
                }
                self.flush_pending_token_usage(program_message_reading);
            }
            "usage/changed" => program_message_reading
                .turn_events
                .extend(read_papeliz_muse_plan_windows(muse_notification_params)),
            "turn/completed" if self.is_this_muse_session(muse_notification_params) => {
                let completed_muse_turn_id = muse_notification_params
                    .get("turnId")
                    .and_then(Value::as_str);
                let is_this_muse_turn = match (self.muse_turn_id.as_deref(), completed_muse_turn_id)
                {
                    (Some(muse_turn_id), Some(completed_muse_turn_id)) => {
                        muse_turn_id == completed_muse_turn_id
                    }
                    _ => true,
                };
                if is_this_muse_turn {
                    self.read_turn_completed(muse_notification_params, program_message_reading);
                }
            }
            "session/closed" if self.is_this_muse_session(muse_notification_params) => self
                .end_turn_with_failure(
                    PapelizSubscriptionCheckName::Turn,
                    "Muse Code closed the session before the answer finished.".to_string(),
                    program_message_reading,
                ),
            _ => {}
        }
    }

    fn read_muse_item(
        &mut self,
        muse_item: &Value,
        muse_item_completed: bool,
        program_message_reading: &mut PapelizSubscriptionProgramMessageReading,
    ) {
        let muse_item_id = muse_item
            .get("itemId")
            .and_then(Value::as_str)
            .unwrap_or_default()
            .to_string();
        match muse_item.get("kind").and_then(Value::as_str) {
            Some("agentMessage") => {
                // Items with no phase are answers too, as Muse sent them before it had phases.
                let is_final_answer_item = muse_item
                    .get("messagePhase")
                    .and_then(Value::as_str)
                    .is_none_or(|muse_message_phase| muse_message_phase == "finalAnswer");
                if !is_final_answer_item {
                    return;
                }
                if !self
                    .muse_answer_items
                    .iter()
                    .any(|muse_answer_item| muse_answer_item.muse_item_id == muse_item_id)
                {
                    self.muse_answer_items.push(PapelizMuseAnswerItem {
                        muse_item_id: muse_item_id.clone(),
                        streamed_answer_text: String::new(),
                    });
                }
                if muse_item_completed {
                    // Whatever the deltas missed, for example when Muse sent the text only on completion.
                    let completed_answer_text = muse_item
                        .get("text")
                        .and_then(Value::as_str)
                        .unwrap_or_default();
                    self.stream_answer_text(
                        &muse_item_id,
                        completed_answer_text,
                        true,
                        program_message_reading,
                    );
                }
            }
            Some("toolCall") if !muse_item_completed => {
                let muse_tool_name = muse_item
                    .get("tool")
                    .and_then(Value::as_str)
                    .unwrap_or_default();
                if !self.is_allowed_papeliz_note_tool_name(muse_tool_name) {
                    self.stop_turn_with_failure(
                        PapelizSubscriptionCheckName::ToolsOff,
                        format!("Muse Code started its own tool ({muse_tool_name}), which Papeliz keeps off."),
                        program_message_reading,
                    );
                }
            }
            _ => {}
        }
    }

    fn read_muse_item_delta(
        &mut self,
        muse_item_delta_params: &Value,
        program_message_reading: &mut PapelizSubscriptionProgramMessageReading,
    ) {
        let muse_delta_field_name = muse_item_delta_params
            .get("field")
            .and_then(Value::as_str)
            .unwrap_or("text");
        if muse_delta_field_name != "text" {
            return;
        }
        let muse_item_id = muse_item_delta_params
            .get("itemId")
            .and_then(Value::as_str)
            .unwrap_or_default()
            .to_string();
        let answer_text_delta = muse_item_delta_params
            .get("delta")
            .and_then(Value::as_str)
            .unwrap_or_default();
        self.stream_answer_text(
            &muse_item_id,
            answer_text_delta,
            false,
            program_message_reading,
        );
    }

    // Sends an answer item's new text to the page. With `is_whole_item_text`, the text is the item's whole
    // text so far, and only what the page hasn't had goes out. A later answer item starts a new paragraph.
    fn stream_answer_text(
        &mut self,
        muse_item_id: &str,
        muse_answer_text: &str,
        is_whole_item_text: bool,
        program_message_reading: &mut PapelizSubscriptionProgramMessageReading,
    ) {
        if self.turn_ended {
            return;
        }
        let Some(muse_answer_item_index) = self
            .muse_answer_items
            .iter()
            .position(|muse_answer_item| muse_answer_item.muse_item_id == muse_item_id)
        else {
            return;
        };
        let earlier_answer_items_have_text = self.muse_answer_items[..muse_answer_item_index]
            .iter()
            .any(|muse_answer_item| !muse_answer_item.streamed_answer_text.is_empty());
        let muse_answer_item = &mut self.muse_answer_items[muse_answer_item_index];
        let new_answer_text = if is_whole_item_text {
            match muse_answer_text.strip_prefix(muse_answer_item.streamed_answer_text.as_str()) {
                Some(new_answer_text) => new_answer_text.to_string(),
                None => return,
            }
        } else {
            muse_answer_text.to_string()
        };
        if new_answer_text.is_empty() {
            return;
        }
        let answer_text_delta =
            if muse_answer_item.streamed_answer_text.is_empty() && earlier_answer_items_have_text {
                format!("\n\n{new_answer_text}")
            } else {
                new_answer_text.clone()
            };
        muse_answer_item
            .streamed_answer_text
            .push_str(&new_answer_text);
        program_message_reading
            .turn_events
            .push(PapelizSubscriptionTurnEvent::AnswerTextDelta { answer_text_delta });
    }

    fn read_turn_completed(
        &mut self,
        muse_turn_completed_params: &Value,
        program_message_reading: &mut PapelizSubscriptionProgramMessageReading,
    ) {
        match muse_turn_completed_params
            .get("terminal")
            .and_then(Value::as_str)
        {
            Some("completed") => self.end_turn_finished(program_message_reading),
            Some("cancelled") if self.turn_cancel_requested => {
                self.end_turn_finished(program_message_reading)
            }
            Some("cancelled") => self.end_turn_with_failure(
                PapelizSubscriptionCheckName::Turn,
                "Muse Code stopped the answer before it finished.".to_string(),
                program_message_reading,
            ),
            _ => {
                let muse_turn_error = muse_turn_completed_params
                    .get("error")
                    .cloned()
                    .unwrap_or(Value::Null);
                let muse_error_words = muse_turn_error
                    .get("message")
                    .and_then(Value::as_str)
                    .or_else(|| {
                        muse_turn_completed_params
                            .get("reason")
                            .and_then(Value::as_str)
                    })
                    .unwrap_or_default();
                let (subscription_check_name, papeliz_failure_words) =
                    classify_papeliz_muse_turn_error(&muse_turn_error);
                let turn_failure_detail =
                    describe_papeliz_muse_failure(papeliz_failure_words, muse_error_words);
                self.end_turn_with_failure(
                    subscription_check_name,
                    turn_failure_detail,
                    program_message_reading,
                );
            }
        }
    }
}

impl PapelizSubscriptionProtocolSession for PapelizMuseSubscriptionProtocolSession {
    fn connection_opening_messages(&mut self) -> Vec<String> {
        let initialize_params = json!({
            "clientInfo": {
                "name": PAPELIZ_MUSE_CLIENT_NAME,
                "title": PAPELIZ_MUSE_CLIENT_TITLE,
                "version": self.protocol_session_context.papeliz_app_version_text,
            },
            "capabilities": {
                "requestedCapabilities": [PAPELIZ_MUSE_SESSION_TOOL_SERVERS_CAPABILITY],
                "userInputDialogs": false,
            },
        });
        vec![self.build_json_rpc_request_line(
            PapelizMuseJsonRpcRequestPurpose::Initialize,
            "initialize",
            initialize_params,
        )]
    }

    fn turn_start_messages(&mut self) -> Vec<String> {
        let (Some(muse_session_id), Some(subscription_turn_request)) = (
            self.muse_session_id.clone(),
            self.subscription_turn_request.as_ref(),
        ) else {
            return Vec::new();
        };
        let turn_start_params = json!({
            "commandId": create_papeliz_muse_command_id(),
            "sessionId": muse_session_id,
            "input": build_papeliz_muse_turn_input_parts(subscription_turn_request),
        });
        vec![self.build_json_rpc_request_line(
            PapelizMuseJsonRpcRequestPurpose::TurnStart,
            "turn/start",
            turn_start_params,
        )]
    }

    fn turn_cancel_messages(&mut self) -> Vec<String> {
        if self.turn_ended {
            return Vec::new();
        }
        self.turn_cancel_requested = true;
        self.build_turn_interrupt_lines()
    }

    fn read_program_message(
        &mut self,
        program_message_line: &str,
    ) -> PapelizSubscriptionProgramMessageReading {
        let mut program_message_reading = PapelizSubscriptionProgramMessageReading::default();
        if self.turn_ended {
            return program_message_reading;
        }
        // Muse writes only JSON-RPC lines on stdout; anything else is skipped.
        let Ok(muse_message) = serde_json::from_str::<Value>(program_message_line.trim()) else {
            return program_message_reading;
        };
        let muse_message_params = muse_message.get("params").cloned().unwrap_or(Value::Null);
        match (
            muse_message.get("method").and_then(Value::as_str),
            muse_message.get("id"),
        ) {
            (Some(muse_method_name), Some(json_rpc_request_id)) => self.read_server_request(
                json_rpc_request_id,
                muse_method_name,
                &muse_message_params,
                &mut program_message_reading,
            ),
            (Some(muse_method_name), None) => self.read_notification(
                muse_method_name,
                &muse_message_params,
                &mut program_message_reading,
            ),
            (None, Some(json_rpc_response_id)) => self.read_json_rpc_response(
                json_rpc_response_id,
                &muse_message,
                &mut program_message_reading,
            ),
            (None, None) => {}
        }
        program_message_reading
    }
}

// ---------------------------------------------------------------------------------------------------
// Message parts
// ---------------------------------------------------------------------------------------------------

// The session's own tool server entry. Papeliz's note tool server speaks newline-delimited JSON only, so
// the framing is fixed rather than left to Muse's detection. `required`: Muse fails the session start rather
// than run a turn without Papeliz's note tools.
fn build_papeliz_muse_note_tool_server_config(
    note_tool_server_launch: &PapelizNoteToolServerLaunch,
) -> Value {
    let note_tool_server_environment: Map<String, Value> = note_tool_server_launch
        .note_tool_server_environment
        .iter()
        .map(|(environment_variable_name, environment_variable_value)| {
            (
                environment_variable_name.clone(),
                Value::String(environment_variable_value.clone()),
            )
        })
        .collect();
    json!({
        "transport": "stdio",
        "command": note_tool_server_launch.note_tool_server_command_path.to_string_lossy(),
        "args": note_tool_server_launch.note_tool_server_arguments,
        "env": note_tool_server_environment,
        "framing": "lineDelimitedJson",
        "mode": "required",
    })
}

// The turn's input: the pictures first, then the text, as the running check sent them.
fn build_papeliz_muse_turn_input_parts(
    subscription_turn_request: &PapelizSubscriptionTurnRequest,
) -> Vec<Value> {
    let mut muse_turn_input_parts: Vec<Value> = subscription_turn_request
        .subscription_turn_picture_data_urls
        .iter()
        .filter_map(|picture_data_url| read_papeliz_muse_picture_data_url(picture_data_url))
        .map(|(picture_media_type, picture_base64_data)| {
            json!({ "type": "image", "mediaType": picture_media_type, "base64Data": picture_base64_data })
        })
        .collect();
    let muse_turn_prompt_text = compose_papeliz_muse_turn_prompt_text(
        subscription_turn_request
            .earlier_conversation_text
            .as_deref(),
        &subscription_turn_request.subscription_turn_text,
    );
    if !muse_turn_prompt_text.trim().is_empty() || muse_turn_input_parts.is_empty() {
        muse_turn_input_parts.push(json!({ "type": "text", "text": muse_turn_prompt_text }));
    }
    muse_turn_input_parts
}

fn compose_papeliz_muse_turn_prompt_text(
    earlier_conversation_text: Option<&str>,
    subscription_turn_text: &str,
) -> String {
    match earlier_conversation_text.map(str::trim).filter(|earlier_conversation_text| !earlier_conversation_text.is_empty()) {
        Some(earlier_conversation_text) => format!(
            "{PAPELIZ_MUSE_EARLIER_CONVERSATION_HEADING}\n\n{earlier_conversation_text}\n\n{PAPELIZ_MUSE_NEW_MESSAGE_HEADING}\n\n{subscription_turn_text}"
        ),
        None => subscription_turn_text.to_string(),
    }
}

// `data:image/png;base64,iVBOR...` as its media type and its base64 text. Anything that isn't a base64
// picture is left out of the turn.
fn read_papeliz_muse_picture_data_url(picture_data_url: &str) -> Option<(String, String)> {
    let (picture_data_url_header, picture_base64_data) =
        picture_data_url.strip_prefix("data:")?.split_once(',')?;
    let picture_media_type = picture_data_url_header.strip_suffix(";base64")?;
    let picture_is_usable =
        picture_media_type.starts_with("image/") && !picture_base64_data.trim().is_empty();
    picture_is_usable.then(|| {
        (
            picture_media_type.to_string(),
            picture_base64_data.trim().to_string(),
        )
    })
}

// `usage/changed` (and `usage/read`): `{"window":{"usedPercent","windowDurationMins":300,"resetsAtMs"},
// "weekly":{"usedPercent","resetsAtMs"}}`. A window of any other length isn't the 5-hour one, so it's left out.
fn read_papeliz_muse_plan_windows(
    muse_subscription_usage: &Value,
) -> Vec<PapelizSubscriptionTurnEvent> {
    let mut plan_window_events = Vec::new();
    if let Some(muse_usage_window) = muse_subscription_usage.get("window") {
        let is_five_hour_window = muse_usage_window
            .get("windowDurationMins")
            .and_then(Value::as_u64)
            == Some(PAPELIZ_MUSE_FIVE_HOUR_WINDOW_DURATION_MINUTES);
        if is_five_hour_window {
            plan_window_events.extend(build_papeliz_muse_plan_window_event(
                PapelizSubscriptionPlanWindowKind::FiveHour,
                muse_usage_window,
            ));
        }
    }
    if let Some(muse_usage_weekly) = muse_subscription_usage.get("weekly") {
        plan_window_events.extend(build_papeliz_muse_plan_window_event(
            PapelizSubscriptionPlanWindowKind::Weekly,
            muse_usage_weekly,
        ));
    }
    plan_window_events
}

fn build_papeliz_muse_plan_window_event(
    plan_window_kind: PapelizSubscriptionPlanWindowKind,
    muse_usage_block: &Value,
) -> Option<PapelizSubscriptionTurnEvent> {
    Some(PapelizSubscriptionTurnEvent::PlanWindow {
        plan_window_kind,
        plan_window_used_percent: muse_usage_block
            .get("usedPercent")
            .and_then(Value::as_f64)?,
        plan_window_resets_at: muse_usage_block.get("resetsAtMs").and_then(Value::as_i64),
    })
}

fn build_papeliz_muse_receipt_line(json_rpc_request_id: &Value) -> String {
    json!({ "jsonrpc": "2.0", "id": json_rpc_request_id, "result": {} }).to_string()
}

fn read_papeliz_muse_approval_tool_name(muse_approval_params: &Value) -> String {
    muse_approval_params
        .get("toolName")
        .or_else(|| muse_approval_params.pointer("/subject/toolName"))
        .and_then(Value::as_str)
        .unwrap_or_default()
        .to_string()
}

fn describe_papeliz_muse_approval_subject(muse_approval_params: &Value) -> String {
    let approval_tool_name = read_papeliz_muse_approval_tool_name(muse_approval_params);
    if !approval_tool_name.is_empty() {
        return approval_tool_name;
    }
    muse_approval_params
        .pointer("/subject/kind")
        .and_then(Value::as_str)
        .unwrap_or("an unnamed action")
        .to_string()
}

// The one-time choice for the decision Papeliz makes: allow once for a note tool, otherwise reject once.
// A choice with any other scope (this session, or saved for good) is never picked.
fn choose_papeliz_muse_approval_choice_id(
    muse_approval_params: &Value,
    is_papeliz_note_tool: bool,
) -> Option<String> {
    let wanted_muse_decisions: &[&str] = if is_papeliz_note_tool {
        &["approved"]
    } else {
        &["denied", "abort"]
    };
    let muse_approval_choices = muse_approval_params
        .get("availableChoices")
        .and_then(Value::as_array)?;
    wanted_muse_decisions
        .iter()
        .find_map(|wanted_muse_decision| {
            muse_approval_choices
                .iter()
                .find_map(|muse_approval_choice| {
                    let is_wanted_choice =
                        muse_approval_choice.get("decision").and_then(Value::as_str)
                            == Some(*wanted_muse_decision)
                            && muse_approval_choice.get("scope").and_then(Value::as_str)
                                == Some("once");
                    if is_wanted_choice {
                        muse_approval_choice
                            .get("choiceId")
                            .and_then(Value::as_str)
                            .map(str::to_string)
                    } else {
                        None
                    }
                })
        })
}

// A failed turn's check, from Muse's failure class.
fn classify_papeliz_muse_turn_error(
    muse_turn_error: &Value,
) -> (PapelizSubscriptionCheckName, &'static str) {
    if muse_turn_error
        .get("quota")
        .is_some_and(|muse_quota| !muse_quota.is_null())
    {
        return (
            PapelizSubscriptionCheckName::Usage,
            "Muse Code says the plan's limit is reached.",
        );
    }
    match muse_turn_error.get("kind").and_then(Value::as_str) {
        Some("authRequired") => (
            PapelizSubscriptionCheckName::SignIn,
            "Muse Code says no one is signed in. Run muse login in a terminal, then try again.",
        ),
        Some("mcpLinkError") => (
            PapelizSubscriptionCheckName::ToolsOff,
            "Muse Code couldn't reach Papeliz's note tools.",
        ),
        Some("launchError" | "configError" | "environmentError") => (
            PapelizSubscriptionCheckName::Start,
            "Muse Code couldn't start the answer.",
        ),
        _ => (
            PapelizSubscriptionCheckName::Turn,
            "Muse Code couldn't finish the answer.",
        ),
    }
}

// Papeliz's sentence, then Muse's own words where it gave some.
fn describe_papeliz_muse_failure(papeliz_failure_words: &str, muse_error_words: &str) -> String {
    let muse_error_words = muse_error_words.trim();
    if muse_error_words.is_empty() {
        return papeliz_failure_words.to_string();
    }
    let shortened_muse_error_words: String = muse_error_words
        .chars()
        .take(PAPELIZ_MUSE_PROGRAM_WORDS_LONGEST_CHARACTER_COUNT)
        .collect();
    format!("{papeliz_failure_words} Muse Code said: {shortened_muse_error_words}")
}

// MSP's command IDs are UUIDv7: 48 bits of Unix time in milliseconds, then random bits. They only tell
// Muse's commands apart, so the standard library's per-process random keys are random enough.
fn create_papeliz_muse_command_id() -> String {
    static PAPELIZ_MUSE_COMMAND_ID_COUNT: AtomicU64 = AtomicU64::new(0);
    let time_since_unix_epoch = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default();
    let unix_time_milliseconds = (time_since_unix_epoch.as_millis() as u64) & 0xFFFF_FFFF_FFFF;
    let mut random_bits_hasher = std::collections::hash_map::RandomState::new().build_hasher();
    random_bits_hasher.write_u64(PAPELIZ_MUSE_COMMAND_ID_COUNT.fetch_add(1, Ordering::Relaxed));
    random_bits_hasher.write_u128(time_since_unix_epoch.as_nanos());
    let first_random_bits = random_bits_hasher.finish();
    random_bits_hasher.write_u64(first_random_bits);
    let second_random_bits = random_bits_hasher.finish();
    let mut command_id_bytes = [0_u8; 16];
    command_id_bytes[..6].copy_from_slice(&unix_time_milliseconds.to_be_bytes()[2..]);
    command_id_bytes[6..8].copy_from_slice(&first_random_bits.to_be_bytes()[..2]);
    command_id_bytes[8..].copy_from_slice(&second_random_bits.to_be_bytes());
    command_id_bytes[6] = 0x70 | (command_id_bytes[6] & 0x0F);
    command_id_bytes[8] = 0x80 | (command_id_bytes[8] & 0x3F);
    let command_id_hex: String = command_id_bytes
        .iter()
        .map(|command_id_byte| format!("{command_id_byte:02x}"))
        .collect();
    format!(
        "{}-{}-{}-{}-{}",
        &command_id_hex[..8],
        &command_id_hex[8..12],
        &command_id_hex[12..16],
        &command_id_hex[16..20],
        &command_id_hex[20..]
    )
}

// The recorded turns are Muse Code 1.4.25's own lines from the running check, with personal paths, the
// plan's tier ID and build hashes replaced. Their JSON-RPC IDs 1, 2 and 3 answer initialize, session/start
// and turn/start, in the order this driver sends them.
#[cfg(test)]
mod tests {
    use std::path::PathBuf;

    use super::*;
    use crate::papeliz_desktop_subscription_driver_contract::PapelizSubscriptionProgramSettings;

    const RECORDED_ANSWER_TURN_LINES: &str =
        include_str!("papeliz_desktop_subscription_driver_muse_fixtures/papeliz-muse-1.4.25-recorded-answer-turn.jsonl");
    const RECORDED_NOTE_TOOL_TURN_LINES: &str =
        include_str!("papeliz_desktop_subscription_driver_muse_fixtures/papeliz-muse-1.4.25-recorded-note-tool-turn.jsonl");
    const RECORDED_PICTURE_TURN_LINES: &str =
        include_str!("papeliz_desktop_subscription_driver_muse_fixtures/papeliz-muse-1.4.25-recorded-picture-turn.jsonl");

    const TEST_MUSE_SESSION_ID: &str = "01a20e4e-592d-7a60-bf94-cfd686649bec";
    const TEST_MUSE_TURN_ID: &str = "01a20e4e-5a00-7000-8000-000000000001";
    const TEST_TINY_RED_PICTURE_BASE64: &str =
        "iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAAEElEQVR4nGP4z8AARwzEcQCukw/x0F8jngAAAABJRU5ErkJggg==";

    fn build_test_turn_request() -> PapelizSubscriptionTurnRequest {
        PapelizSubscriptionTurnRequest {
            subscription_program_id: PapelizSubscriptionProgramId::Muse,
            subscription_program_settings: PapelizSubscriptionProgramSettings::default(),
            papeliz_chat_session_id: "test-chat-session".to_string(),
            subscription_turn_text: "Reply with the single word ok".to_string(),
            subscription_turn_picture_data_urls: Vec::new(),
            papeliz_assistant_instructions_text: "You are the assistant inside a test notes app."
                .to_string(),
            earlier_conversation_text: None,
            chosen_model_name: None,
            note_tool_definitions_json: "[]".to_string(),
        }
    }

    fn build_test_note_tool_server_launch() -> PapelizNoteToolServerLaunch {
        PapelizNoteToolServerLaunch {
            note_tool_server_command_path: PathBuf::from(
                r"C:\Program Files\Papeliz\papeliz-desktop.exe",
            ),
            note_tool_server_arguments: vec!["--test-note-tool-server".to_string()],
            note_tool_server_environment: vec![(
                "TEST_NOTE_TOOL_LINK_NAME".to_string(),
                "test-link".to_string(),
            )],
        }
    }

    fn open_test_session(
        subscription_connection_purpose: PapelizSubscriptionConnectionPurpose,
    ) -> Box<dyn PapelizSubscriptionProtocolSession> {
        PapelizSubscriptionDriverMuse.open_protocol_session(
            PapelizSubscriptionProtocolSessionContext {
                runner_working_folder_path: PathBuf::from(
                    r"C:\Users\person\AppData\Local\Papeliz\subscription-runner\muse",
                ),
                papeliz_app_version_text: "1.0.0-test".to_string(),
                note_tool_server_launch: Some(build_test_note_tool_server_launch()),
            },
            subscription_connection_purpose,
        )
    }

    // Everything one connection did: the lines Papeliz wrote, the events and the progress, in order.
    #[derive(Default)]
    struct TestConnectionRecord {
        lines_written_to_program: Vec<Value>,
        turn_events: Vec<PapelizSubscriptionTurnEvent>,
        protocol_progress: Vec<PapelizSubscriptionProtocolProgress>,
    }

    impl TestConnectionRecord {
        fn write_lines(&mut self, written_lines: Vec<String>) {
            self.lines_written_to_program
                .extend(written_lines.iter().map(|written_line| {
                    serde_json::from_str::<Value>(written_line).expect("a JSON line")
                }));
        }

        fn written_line_for_method(&self, json_rpc_method_name: &str) -> Value {
            self.lines_written_to_program
                .iter()
                .find(|written_line| written_line["method"] == json_rpc_method_name)
                .cloned()
                .unwrap_or_else(|| panic!("no {json_rpc_method_name} line was written"))
        }

        fn answer_text(&self) -> String {
            self.turn_events
                .iter()
                .filter_map(|turn_event| match turn_event {
                    PapelizSubscriptionTurnEvent::AnswerTextDelta { answer_text_delta } => {
                        Some(answer_text_delta.as_str())
                    }
                    _ => None,
                })
                .collect()
        }

        fn turn_ending_events(&self) -> Vec<&PapelizSubscriptionTurnEvent> {
            self.turn_events
                .iter()
                .filter(|turn_event| {
                    matches!(
                        turn_event,
                        PapelizSubscriptionTurnEvent::TurnFinished
                            | PapelizSubscriptionTurnEvent::TurnFailed { .. }
                    )
                })
                .collect()
        }
    }

    // Plays Muse's lines into a session the way the runner does: the opening first, the turn's start
    // once the connection opens, each reply written back.
    fn play_program_lines(
        protocol_session: &mut Box<dyn PapelizSubscriptionProtocolSession>,
        program_lines: &[String],
    ) -> TestConnectionRecord {
        let mut test_connection_record = TestConnectionRecord::default();
        let connection_opening_lines = protocol_session.connection_opening_messages();
        test_connection_record.write_lines(connection_opening_lines);
        for program_line in program_lines {
            let program_message_reading = protocol_session.read_program_message(program_line);
            test_connection_record.write_lines(program_message_reading.replies_to_program);
            test_connection_record
                .turn_events
                .extend(program_message_reading.turn_events);
            let connection_opened = program_message_reading
                .protocol_progress
                .contains(&PapelizSubscriptionProtocolProgress::ConnectionOpened);
            test_connection_record
                .protocol_progress
                .extend(program_message_reading.protocol_progress);
            if connection_opened {
                let turn_start_lines = protocol_session.turn_start_messages();
                test_connection_record.write_lines(turn_start_lines);
            }
        }
        test_connection_record
    }

    fn recorded_lines(recorded_turn_lines: &str) -> Vec<String> {
        recorded_turn_lines
            .lines()
            .filter(|recorded_line| !recorded_line.trim().is_empty())
            .map(str::to_string)
            .collect()
    }

    // The opening a made-up turn needs before its own lines: initialize's and session/start's answers.
    fn made_up_opening_lines() -> Vec<String> {
        vec![
            json!({"jsonrpc": "2.0", "id": 1, "result": {"serverInfo": {"name": "muse", "version": "1.4.25"}, "grantedCapabilities": ["sessionMcp"]}}).to_string(),
            json!({"jsonrpc": "2.0", "id": 2, "result": {"session": {"sessionId": TEST_MUSE_SESSION_ID}}}).to_string(),
            json!({"jsonrpc": "2.0", "id": 3, "result": {"turnId": TEST_MUSE_TURN_ID, "disposition": "started", "status": "accepted"}}).to_string(),
        ]
    }

    fn made_up_turn_completed_line(muse_turn_terminal: &str, muse_turn_error: Value) -> String {
        json!({"jsonrpc": "2.0", "method": "turn/completed", "params": {
            "sessionId": TEST_MUSE_SESSION_ID, "turnId": TEST_MUSE_TURN_ID, "terminal": muse_turn_terminal, "error": muse_turn_error,
        }})
        .to_string()
    }

    fn made_up_approval_choices() -> Value {
        json!([
            {"choiceId": "allow_once", "label": "Allow once", "decision": "approved", "scope": "once"},
            {"choiceId": "allow_session", "label": "Allow for this session", "decision": "approvedForSession", "scope": "session"},
            {"choiceId": "allow_local_mcp_tool", "label": "Always allow this MCP tool", "decision": "approvedPolicyAmendment", "scope": "localPersistent"},
            {"choiceId": "abort", "label": "Reject", "decision": "abort", "scope": "once", "acceptsFeedback": true},
        ])
    }

    fn made_up_approval_request_line(muse_approval_subject: Value, muse_tool_name: &str) -> String {
        json!({"jsonrpc": "2.0", "id": 77, "method": "approval/request", "params": {
            "sessionId": TEST_MUSE_SESSION_ID, "approvalId": "test-approval-1", "turnId": TEST_MUSE_TURN_ID,
            "itemId": "test-approval-1", "taskId": "test-approval-1", "toolCallId": "call_test", "toolName": muse_tool_name,
            "rawArgs": "{}", "subject": muse_approval_subject,
            "currentRequirementId": {"approvalId": "test-approval-1", "sourceIndex": 0},
            "availableChoices": made_up_approval_choices(), "protectedWrite": false, "judgeEscalated": true,
        }})
        .to_string()
    }

    #[test]
    fn every_start_turns_muse_own_tools_and_contributor_mode_off() {
        let launch_context = PapelizSubscriptionLaunchContext {
            runner_working_folder_path: PathBuf::from(r"C:\runner\muse"),
            program_profile_folder_path: None,
            note_tool_server_launch: Some(build_test_note_tool_server_launch()),
            own_tool_server_names_to_turn_off: Vec::new(),
        };
        let program_launch = PapelizSubscriptionDriverMuse.program_launch(&launch_context);
        assert_eq!(
            program_launch.program_launch_arguments,
            [
                "serve",
                "--provider",
                "meta",
                "--preset",
                "empty",
                "--disable-shell",
                "--disable-write",
                "--trust-workspace",
                "--contributor-mode",
                "off",
            ]
        );
        let contributor_mode_position = program_launch
            .program_launch_arguments
            .iter()
            .position(|launch_argument| launch_argument == "--contributor-mode")
            .expect("--contributor-mode on every start");
        assert_eq!(
            program_launch.program_launch_arguments[contributor_mode_position + 1],
            "off"
        );
        // No home folder swap, and nothing else in the environment.
        assert!(program_launch.program_environment_additions.is_empty());

        let profile_launch_context = PapelizSubscriptionLaunchContext {
            program_profile_folder_path: Some(PathBuf::from(r"D:\Profiles\muse-work")),
            ..launch_context
        };
        let profile_program_launch =
            PapelizSubscriptionDriverMuse.program_launch(&profile_launch_context);
        assert_eq!(
            profile_program_launch.program_launch_arguments,
            program_launch.program_launch_arguments
        );
        assert_eq!(
            profile_program_launch.program_environment_additions,
            PapelizSubscriptionDriverMuse
                .profile_folder_environment_additions(Path::new(r"D:\Profiles\muse-work"))
        );
    }

    #[test]
    fn a_profile_folder_points_only_muse_settings_folders_inside_it() {
        let profile_environment_additions = PapelizSubscriptionDriverMuse
            .profile_folder_environment_additions(Path::new(r"D:\Profiles\muse-work"));
        let environment_variable_names: Vec<&str> = profile_environment_additions
            .iter()
            .map(|(environment_variable_name, _)| environment_variable_name.as_str())
            .collect();
        assert_eq!(
            environment_variable_names,
            ["XDG_CONFIG_HOME", "XDG_DATA_HOME", "XDG_CACHE_HOME"]
        );
        assert!(profile_environment_additions
            .iter()
            .all(|(_, environment_variable_value)| environment_variable_value
                .starts_with(r"D:\Profiles\muse-work")));
        assert!(!environment_variable_names
            .iter()
            .any(|environment_variable_name| {
                ["HOME", "USERPROFILE"].contains(environment_variable_name)
            }));
    }

    #[test]
    fn the_version_is_read_and_checked_against_the_tested_range() {
        let read_version = |version_command_output_text: &str| {
            PapelizSubscriptionDriverMuse.read_program_version(
                &PapelizSubscriptionProgramCommandOutput {
                    program_command_exit_code: Some(0),
                    program_command_standard_output_text: version_command_output_text.to_string(),
                },
            )
        };
        let tested_version = read_version("muse 1.4.25 (1.4.25-R9361.1)\n").expect("a version");
        assert_eq!(
            tested_version,
            PapelizSubscriptionProgramVersionNumbers {
                major_version_number: 1,
                minor_version_number: 4,
                patch_version_number: 25
            }
        );
        let supported_version_range = PapelizSubscriptionDriverMuse.supported_version_range();
        assert!(supported_version_range.includes_program_version(tested_version));
        assert!(supported_version_range.includes_program_version(read_version("1.4.31").unwrap()));
        assert!(
            !supported_version_range.includes_program_version(read_version("muse 1.4.6").unwrap())
        );
        assert!(
            !supported_version_range.includes_program_version(read_version("muse 1.5.0").unwrap())
        );
        assert_eq!(read_version("muse, no version here"), None);
        assert_eq!(
            PapelizSubscriptionDriverMuse.version_command_arguments(),
            ["--version"]
        );
    }

    #[test]
    fn the_sign_in_check_reads_muse_usage_json() {
        assert_eq!(
            PapelizSubscriptionDriverMuse.sign_in_check(),
            PapelizSubscriptionSignInCheck::ProgramCommand {
                sign_in_command_arguments: vec!["usage".to_string(), "--json".to_string()]
            }
        );
        let read_sign_in = |usage_command_output_text: &str| {
            PapelizSubscriptionDriverMuse.read_sign_in_command_output(
                &PapelizSubscriptionProgramCommandOutput {
                    program_command_exit_code: Some(0),
                    program_command_standard_output_text: usage_command_output_text.to_string(),
                },
            )
        };
        // Muse Code 1.4.25's own output while signed in.
        assert_eq!(
            read_sign_in(
                r#"{"schemaVersion":1,"allowance":{"tier":"Muse Code Everyday Usage","window":{"usedPercent":0,"resetsAtMs":1795539709000},"weekly":{"usedPercent":0,"resetsAtMs":1795996800000},"asOfMs":1795535738142,"source":"mint"},"reason":null,"hint":null}"#
            ),
            PapelizSubscriptionSignInState::SignedIn {
                signed_in_plan_name: Some("Muse Code Everyday Usage".to_string())
            }
        );
        // Muse Code 1.4.25's own output while signed in, before the first message in a new window.
        assert_eq!(
            read_sign_in(
                r#"{"schemaVersion":1,"allowance":null,"reason":"server_sent_no_usage","hint":"the server sent no usage data for this subscription; this can happen before your first use in a new window"}"#
            ),
            PapelizSubscriptionSignInState::SignedIn {
                signed_in_plan_name: None
            }
        );
        // Made up: the signed-out output wasn't recorded, since no one signs out for a check.
        assert_eq!(
            read_sign_in(
                r#"{"schemaVersion":1,"allowance":null,"reason":"not_logged_in","hint":"Run muse login"}"#
            ),
            PapelizSubscriptionSignInState::NotSignedIn
        );
        assert_eq!(
            read_sign_in(r#"{"schemaVersion":1,"allowance":null,"reason":"network","hint":null}"#),
            PapelizSubscriptionSignInState::Unknown
        );
        assert_eq!(
            read_sign_in("not json"),
            PapelizSubscriptionSignInState::Unknown
        );
        assert_eq!(
            PapelizSubscriptionDriverMuse.sign_in_command_text(),
            "muse login"
        );
    }

    #[test]
    fn exit_code_5_is_meta_switching_this_version_off_at_the_start_check() {
        let switched_off_failure = PapelizSubscriptionDriverMuse
            .read_program_exit(Some(5))
            .expect("a named failure");
        assert_eq!(
            switched_off_failure.subscription_check_name,
            PapelizSubscriptionCheckName::Start
        );
        assert!(switched_off_failure
            .subscription_check_failure_detail
            .contains("Meta"));
        assert_eq!(
            PapelizSubscriptionDriverMuse.read_program_exit(Some(1)),
            None
        );
        assert_eq!(PapelizSubscriptionDriverMuse.read_program_exit(None), None);
    }

    #[test]
    fn the_recorded_answer_turn_streams_its_answer_usage_and_plan_windows() {
        let mut protocol_session = open_test_session(PapelizSubscriptionConnectionPurpose::Turn(
            Box::new(build_test_turn_request()),
        ));
        let test_connection_record = play_program_lines(
            &mut protocol_session,
            &recorded_lines(RECORDED_ANSWER_TURN_LINES),
        );

        let initialize_line = test_connection_record.written_line_for_method("initialize");
        assert_eq!(initialize_line["id"], 1);
        assert_eq!(initialize_line["params"]["clientInfo"]["name"], "papeliz");
        assert_eq!(
            initialize_line["params"]["capabilities"]["requestedCapabilities"],
            json!(["sessionMcp"])
        );
        assert_eq!(
            initialize_line["params"]["capabilities"]["userInputDialogs"],
            false
        );
        test_connection_record.written_line_for_method("initialized");

        let session_start_line = test_connection_record.written_line_for_method("session/start");
        assert_eq!(session_start_line["id"], 2);
        assert_eq!(session_start_line["params"]["approvalMode"], "onRequest");
        assert_eq!(
            session_start_line["params"]["workspaceRoot"],
            r"C:\Users\person\AppData\Local\Papeliz\subscription-runner\muse"
        );
        assert_eq!(
            session_start_line["params"]["config"]["developerPrompt"],
            "You are the assistant inside a test notes app."
        );
        let note_tool_server_config =
            &session_start_line["params"]["config"]["mcpServers"]["papeliz"];
        assert_eq!(note_tool_server_config["transport"], "stdio");
        assert_eq!(note_tool_server_config["framing"], "lineDelimitedJson");
        assert_eq!(note_tool_server_config["mode"], "required");
        assert_eq!(
            note_tool_server_config["command"],
            r"C:\Program Files\Papeliz\papeliz-desktop.exe"
        );
        assert_eq!(
            note_tool_server_config["args"],
            json!(["--test-note-tool-server"])
        );
        assert_eq!(
            note_tool_server_config["env"],
            json!({"TEST_NOTE_TOOL_LINK_NAME": "test-link"})
        );
        assert!(session_start_line["params"].get("modelId").is_none());

        let turn_start_line = test_connection_record.written_line_for_method("turn/start");
        assert_eq!(turn_start_line["id"], 3);
        assert_eq!(turn_start_line["params"]["sessionId"], TEST_MUSE_SESSION_ID);
        assert_eq!(
            turn_start_line["params"]["input"],
            json!([{"type": "text", "text": "Reply with the single word ok"}])
        );

        assert_eq!(test_connection_record.answer_text(), "ok");
        assert!(test_connection_record.turn_events.contains(
            &PapelizSubscriptionTurnEvent::TokenUsage {
                input_token_count: 19910,
                output_token_count: 15,
                context_window_token_count: Some(1007997),
            }
        ));
        assert!(test_connection_record.turn_events.contains(
            &PapelizSubscriptionTurnEvent::PlanWindow {
                plan_window_kind: PapelizSubscriptionPlanWindowKind::FiveHour,
                plan_window_used_percent: 4.0,
                plan_window_resets_at: Some(1795539709000),
            }
        ));
        assert!(test_connection_record.turn_events.contains(
            &PapelizSubscriptionTurnEvent::PlanWindow {
                plan_window_kind: PapelizSubscriptionPlanWindowKind::Weekly,
                plan_window_used_percent: 1.0,
                plan_window_resets_at: Some(1795996800000),
            }
        ));
        assert_eq!(
            test_connection_record.turn_ending_events(),
            [&PapelizSubscriptionTurnEvent::TurnFinished]
        );
        assert_eq!(
            test_connection_record.turn_events.last(),
            Some(&PapelizSubscriptionTurnEvent::TurnFinished)
        );
        assert!(test_connection_record.protocol_progress.contains(
            &PapelizSubscriptionProtocolProgress::ToolsOffChecked {
                tools_off_check_passed: true,
                tools_off_check_detail: PAPELIZ_MUSE_OWN_TOOLS_OFF_DETAIL.to_string(),
            }
        ));
        assert_eq!(
            test_connection_record.protocol_progress.last(),
            Some(&PapelizSubscriptionProtocolProgress::TurnEnded)
        );
        // The judge decided nothing here, so Papeliz answered nothing beyond its own requests.
        assert!(test_connection_record
            .lines_written_to_program
            .iter()
            .all(|written_line| written_line["method"] != "approval/decide"));
    }

    #[test]
    fn the_recorded_note_tool_turn_keeps_commentary_out_of_the_answer() {
        let mut protocol_session = open_test_session(PapelizSubscriptionConnectionPurpose::Turn(
            Box::new(build_test_turn_request()),
        ));
        let test_connection_record = play_program_lines(
            &mut protocol_session,
            &recorded_lines(RECORDED_NOTE_TOOL_TURN_LINES),
        );
        assert_eq!(
            test_connection_record.answer_text(),
            "The garden note says: water twice a week."
        );
        let token_usage_events: Vec<&PapelizSubscriptionTurnEvent> = test_connection_record
            .turn_events
            .iter()
            .filter(|turn_event| {
                matches!(turn_event, PapelizSubscriptionTurnEvent::TokenUsage { .. })
            })
            .collect();
        assert_eq!(
            token_usage_events,
            [
                &PapelizSubscriptionTurnEvent::TokenUsage {
                    input_token_count: 20487,
                    output_token_count: 104,
                    context_window_token_count: Some(1007997)
                },
                &PapelizSubscriptionTurnEvent::TokenUsage {
                    input_token_count: 20638,
                    output_token_count: 25,
                    context_window_token_count: Some(1007997)
                },
            ]
        );
        assert_eq!(
            test_connection_record.turn_ending_events(),
            [&PapelizSubscriptionTurnEvent::TurnFinished]
        );
        // The judge approved Papeliz's tool by itself; the driver neither decided nor stopped anything.
        assert!(test_connection_record
            .lines_written_to_program
            .iter()
            .all(|written_line| {
                written_line["method"] != "approval/decide"
                    && written_line["method"] != "turn/interrupt"
            }));
    }

    #[test]
    fn the_recorded_picture_turn_sends_the_picture_before_the_text() {
        let mut picture_turn_request = build_test_turn_request();
        picture_turn_request.subscription_turn_text =
            "What color is this image? One word.".to_string();
        picture_turn_request.subscription_turn_picture_data_urls = vec![
            format!("data:image/png;base64,{TEST_TINY_RED_PICTURE_BASE64}"),
            "data:text/plain;base64,aGVsbG8=".to_string(),
            "not a data url".to_string(),
        ];
        let mut protocol_session = open_test_session(PapelizSubscriptionConnectionPurpose::Turn(
            Box::new(picture_turn_request),
        ));
        let test_connection_record = play_program_lines(
            &mut protocol_session,
            &recorded_lines(RECORDED_PICTURE_TURN_LINES),
        );
        let turn_start_line = test_connection_record.written_line_for_method("turn/start");
        assert_eq!(
            turn_start_line["params"]["input"],
            json!([
                {"type": "image", "mediaType": "image/png", "base64Data": TEST_TINY_RED_PICTURE_BASE64},
                {"type": "text", "text": "What color is this image? One word."},
            ])
        );
        assert_eq!(test_connection_record.answer_text(), "Red");
        assert_eq!(
            test_connection_record.turn_ending_events(),
            [&PapelizSubscriptionTurnEvent::TurnFinished]
        );
    }

    #[test]
    fn the_chat_so_far_goes_before_the_new_message_and_the_model_goes_to_the_session() {
        let mut later_turn_request = build_test_turn_request();
        later_turn_request.earlier_conversation_text =
            Some("Person: Hello\n\nAssistant: Hi there.".to_string());
        later_turn_request.subscription_turn_text = "And now?".to_string();
        later_turn_request.chosen_model_name = Some("muse-spark".to_string());
        let mut protocol_session = open_test_session(PapelizSubscriptionConnectionPurpose::Turn(
            Box::new(later_turn_request),
        ));
        let test_connection_record =
            play_program_lines(&mut protocol_session, &made_up_opening_lines());
        assert_eq!(
            test_connection_record.written_line_for_method("session/start")["params"]["modelId"],
            "muse-spark"
        );
        assert_eq!(
            test_connection_record.written_line_for_method("turn/start")["params"]["input"],
            json!([{"type": "text", "text": "The conversation so far:\n\nPerson: Hello\n\nAssistant: Hi there.\n\nThe new message:\n\nAnd now?"}])
        );
    }

    #[test]
    fn the_context_window_override_replaces_muse_window() {
        let mut overridden_turn_request = build_test_turn_request();
        overridden_turn_request
            .subscription_program_settings
            .context_window_token_count_override = Some(200000);
        let mut protocol_session = open_test_session(PapelizSubscriptionConnectionPurpose::Turn(
            Box::new(overridden_turn_request),
        ));
        let test_connection_record = play_program_lines(
            &mut protocol_session,
            &recorded_lines(RECORDED_ANSWER_TURN_LINES),
        );
        assert!(test_connection_record.turn_events.contains(
            &PapelizSubscriptionTurnEvent::TokenUsage {
                input_token_count: 19910,
                output_token_count: 15,
                context_window_token_count: Some(200000),
            }
        ));
    }

    #[test]
    fn an_escalated_papeliz_note_tool_is_allowed_once_and_never_for_good() {
        let mut protocol_session = open_test_session(PapelizSubscriptionConnectionPurpose::Turn(
            Box::new(build_test_turn_request()),
        ));
        let mut program_lines = made_up_opening_lines();
        program_lines.push(made_up_approval_request_line(
            json!({"kind": "tool", "toolName": "mcp__papeliz__papeliz_save_note"}),
            "mcp__papeliz__papeliz_save_note",
        ));
        // The same approval again, as Muse's notification: decided only once.
        program_lines.push(
            json!({"jsonrpc": "2.0", "method": "approval/requested", "params": {
                "sessionId": TEST_MUSE_SESSION_ID, "approvalId": "test-approval-1", "toolName": "mcp__papeliz__papeliz_save_note",
                "subject": {"kind": "tool", "toolName": "mcp__papeliz__papeliz_save_note"},
                "currentRequirementId": {"approvalId": "test-approval-1", "sourceIndex": 0}, "availableChoices": made_up_approval_choices(),
            }})
            .to_string(),
        );
        let test_connection_record = play_program_lines(&mut protocol_session, &program_lines);
        assert!(test_connection_record
            .lines_written_to_program
            .contains(&json!({"jsonrpc": "2.0", "id": 77, "result": {}})));
        let approval_decide_lines: Vec<&Value> = test_connection_record
            .lines_written_to_program
            .iter()
            .filter(|written_line| written_line["method"] == "approval/decide")
            .collect();
        assert_eq!(approval_decide_lines.len(), 1);
        assert_eq!(approval_decide_lines[0]["params"]["choiceId"], "allow_once");
        assert_eq!(
            approval_decide_lines[0]["params"]["approvalId"],
            "test-approval-1"
        );
        assert_eq!(
            approval_decide_lines[0]["params"]["requirementId"],
            json!({"approvalId": "test-approval-1", "sourceIndex": 0})
        );
        assert!(test_connection_record.turn_ending_events().is_empty());
    }

    #[test]
    fn muse_own_tool_asking_to_run_is_rejected_once_and_stops_the_turn() {
        let mut protocol_session = open_test_session(PapelizSubscriptionConnectionPurpose::Turn(
            Box::new(build_test_turn_request()),
        ));
        let mut program_lines = made_up_opening_lines();
        program_lines.push(made_up_approval_request_line(
            json!({"kind": "shell", "command": "dir"}),
            "",
        ));
        let test_connection_record = play_program_lines(&mut protocol_session, &program_lines);
        let approval_decide_line =
            test_connection_record.written_line_for_method("approval/decide");
        assert_eq!(approval_decide_line["params"]["choiceId"], "abort");
        let turn_interrupt_line = test_connection_record.written_line_for_method("turn/interrupt");
        assert_eq!(
            turn_interrupt_line["params"]["sessionId"],
            TEST_MUSE_SESSION_ID
        );
        assert_eq!(turn_interrupt_line["params"]["turnId"], TEST_MUSE_TURN_ID);
        match test_connection_record.turn_ending_events()[..] {
            [PapelizSubscriptionTurnEvent::TurnFailed {
                subscription_check_name,
                turn_failure_detail,
            }] => {
                assert_eq!(
                    *subscription_check_name,
                    PapelizSubscriptionCheckName::ToolsOff
                );
                assert!(turn_failure_detail.contains("shell"));
            }
            _ => panic!("one tools-off failure"),
        }
    }

    #[test]
    fn muse_own_tool_call_stops_the_turn_at_the_tools_off_check() {
        let mut protocol_session = open_test_session(PapelizSubscriptionConnectionPurpose::Turn(
            Box::new(build_test_turn_request()),
        ));
        let mut program_lines = made_up_opening_lines();
        program_lines.push(
            json!({"jsonrpc": "2.0", "method": "item/started", "params": {"sessionId": TEST_MUSE_SESSION_ID, "item": {
                "itemId": "test-tool-item", "kind": "toolCall", "tool": "read_file", "status": "inProgress",
            }}})
            .to_string(),
        );
        program_lines.push(made_up_turn_completed_line("cancelled", Value::Null));
        let test_connection_record = play_program_lines(&mut protocol_session, &program_lines);
        test_connection_record.written_line_for_method("turn/interrupt");
        match test_connection_record.turn_ending_events()[..] {
            [PapelizSubscriptionTurnEvent::TurnFailed {
                subscription_check_name,
                ..
            }] => {
                assert_eq!(
                    *subscription_check_name,
                    PapelizSubscriptionCheckName::ToolsOff
                )
            }
            _ => panic!("exactly one tools-off failure"),
        }
    }

    #[test]
    fn a_failed_turn_names_its_check() {
        let failed_turn_check = |muse_turn_error: Value| {
            let mut protocol_session = open_test_session(
                PapelizSubscriptionConnectionPurpose::Turn(Box::new(build_test_turn_request())),
            );
            let mut program_lines = made_up_opening_lines();
            program_lines.push(made_up_turn_completed_line("failed", muse_turn_error));
            let test_connection_record = play_program_lines(&mut protocol_session, &program_lines);
            match test_connection_record.turn_ending_events()[..] {
                [PapelizSubscriptionTurnEvent::TurnFailed {
                    subscription_check_name,
                    turn_failure_detail,
                }] => (*subscription_check_name, turn_failure_detail.clone()),
                _ => panic!("exactly one failure"),
            }
        };
        let (limit_check, limit_detail) = failed_turn_check(
            json!({"kind": "modelError", "message": "quota", "retryable": false,
            "quota": {"limitKind": "tierLimit", "resetsAtMs": 1795539709000_i64}}),
        );
        assert_eq!(limit_check, PapelizSubscriptionCheckName::Usage);
        assert!(limit_detail.starts_with("Muse Code says the plan's limit is reached."));
        let (sign_in_check, sign_in_detail) =
            failed_turn_check(json!({"kind": "authRequired", "message": "", "retryable": false}));
        assert_eq!(sign_in_check, PapelizSubscriptionCheckName::SignIn);
        assert!(sign_in_detail.contains("muse login"));
        assert_eq!(
            failed_turn_check(json!({"kind": "mcpLinkError", "message": "x", "retryable": false}))
                .0,
            PapelizSubscriptionCheckName::ToolsOff
        );
        assert_eq!(
            failed_turn_check(json!({"kind": "launchError", "message": "x", "retryable": false})).0,
            PapelizSubscriptionCheckName::Start
        );
        let (model_check, model_detail) = failed_turn_check(
            json!({"kind": "modelError", "message": "The model is busy.", "retryable": true}),
        );
        assert_eq!(model_check, PapelizSubscriptionCheckName::Turn);
        assert_eq!(
            model_detail,
            "Muse Code couldn't finish the answer. Muse Code said: The model is busy."
        );
    }

    #[test]
    fn stopping_the_turn_interrupts_it_and_ends_it_without_a_failure() {
        let mut protocol_session = open_test_session(PapelizSubscriptionConnectionPurpose::Turn(
            Box::new(build_test_turn_request()),
        ));
        let opening_record = play_program_lines(&mut protocol_session, &made_up_opening_lines());
        assert!(opening_record.turn_ending_events().is_empty());
        let turn_cancel_lines: Vec<Value> = protocol_session
            .turn_cancel_messages()
            .iter()
            .map(|turn_cancel_line| serde_json::from_str(turn_cancel_line).unwrap())
            .collect();
        assert_eq!(turn_cancel_lines.len(), 1);
        assert_eq!(turn_cancel_lines[0]["method"], "turn/interrupt");
        assert_eq!(turn_cancel_lines[0]["params"]["turnId"], TEST_MUSE_TURN_ID);
        let turn_end_reading = protocol_session
            .read_program_message(&made_up_turn_completed_line("cancelled", Value::Null));
        assert_eq!(
            turn_end_reading.turn_events,
            [PapelizSubscriptionTurnEvent::TurnFinished]
        );
        assert_eq!(
            turn_end_reading.protocol_progress,
            [PapelizSubscriptionProtocolProgress::TurnEnded]
        );
        assert!(protocol_session.turn_cancel_messages().is_empty());
    }

    #[test]
    fn a_session_muse_refuses_fails_the_start_check() {
        let mut protocol_session = open_test_session(PapelizSubscriptionConnectionPurpose::Turn(
            Box::new(build_test_turn_request()),
        ));
        let program_lines = vec![
            made_up_opening_lines()[0].clone(),
            json!({"jsonrpc": "2.0", "id": 2, "error": {"code": -32602, "message": "invalid params"}}).to_string(),
        ];
        let test_connection_record = play_program_lines(&mut protocol_session, &program_lines);
        assert!(test_connection_record
            .lines_written_to_program
            .iter()
            .all(|written_line| written_line["method"] != "turn/start"));
        match test_connection_record.turn_ending_events()[..] {
            [PapelizSubscriptionTurnEvent::TurnFailed {
                subscription_check_name,
                turn_failure_detail,
            }] => {
                assert_eq!(
                    *subscription_check_name,
                    PapelizSubscriptionCheckName::Start
                );
                assert!(turn_failure_detail.ends_with("Muse Code said: invalid params"));
            }
            _ => panic!("exactly one start failure"),
        }
    }

    #[test]
    fn without_session_tool_servers_the_turn_stops_at_the_tools_off_check() {
        let mut protocol_session = open_test_session(PapelizSubscriptionConnectionPurpose::Turn(
            Box::new(build_test_turn_request()),
        ));
        let program_lines =
            vec![json!({"jsonrpc": "2.0", "id": 1, "result": {"serverInfo": {"name": "muse"}, "grantedCapabilities": []}}).to_string()];
        let test_connection_record = play_program_lines(&mut protocol_session, &program_lines);
        assert!(test_connection_record
            .lines_written_to_program
            .iter()
            .all(|written_line| written_line["method"] != "session/start"));
        assert!(test_connection_record.protocol_progress.contains(
            &PapelizSubscriptionProtocolProgress::ToolsOffChecked {
                tools_off_check_passed: false,
                tools_off_check_detail: PAPELIZ_MUSE_NOTE_TOOLS_REFUSED_DETAIL.to_string(),
            }
        ));
        match test_connection_record.turn_ending_events()[..] {
            [PapelizSubscriptionTurnEvent::TurnFailed {
                subscription_check_name,
                ..
            }] => {
                assert_eq!(
                    *subscription_check_name,
                    PapelizSubscriptionCheckName::ToolsOff
                )
            }
            _ => panic!("exactly one tools-off failure"),
        }
    }

    #[test]
    fn a_sign_in_check_connection_opens_no_muse_session() {
        let mut protocol_session =
            open_test_session(PapelizSubscriptionConnectionPurpose::SignInCheck);
        let test_connection_record =
            play_program_lines(&mut protocol_session, &made_up_opening_lines()[..1]);
        assert_eq!(test_connection_record.lines_written_to_program.len(), 1);
        assert_eq!(
            test_connection_record.protocol_progress,
            [
                PapelizSubscriptionProtocolProgress::ToolsOffChecked {
                    tools_off_check_passed: true,
                    tools_off_check_detail: PAPELIZ_MUSE_OWN_TOOLS_OFF_DETAIL.to_string(),
                },
                PapelizSubscriptionProtocolProgress::TurnEnded,
            ]
        );
        assert!(test_connection_record.turn_events.is_empty());
    }

    #[test]
    fn questions_and_unknown_requests_from_muse_are_declined() {
        let mut protocol_session = open_test_session(PapelizSubscriptionConnectionPurpose::Turn(
            Box::new(build_test_turn_request()),
        ));
        let mut program_lines = made_up_opening_lines();
        program_lines.push(
            json!({"jsonrpc": "2.0", "id": 90, "method": "userInput/request", "params": {"sessionId": TEST_MUSE_SESSION_ID, "userInputId": "test-question"}})
                .to_string(),
        );
        program_lines.push(
            json!({"jsonrpc": "2.0", "id": 91, "method": "something/new", "params": {}})
                .to_string(),
        );
        let test_connection_record = play_program_lines(&mut protocol_session, &program_lines);
        let user_input_cancel_line =
            test_connection_record.written_line_for_method("userInput/cancel");
        assert_eq!(
            user_input_cancel_line["params"]["userInputId"],
            "test-question"
        );
        assert!(test_connection_record
            .lines_written_to_program
            .iter()
            .any(|written_line| {
                written_line["id"] == 91
                    && written_line["error"]["code"] == PAPELIZ_MUSE_JSON_RPC_METHOD_NOT_FOUND_CODE
            }));
    }

    #[test]
    fn answer_text_sent_only_on_completion_still_reaches_the_page() {
        let mut protocol_session = open_test_session(PapelizSubscriptionConnectionPurpose::Turn(
            Box::new(build_test_turn_request()),
        ));
        let mut program_lines = made_up_opening_lines();
        let answer_item = |muse_item_id: &str, muse_item_text: &str, muse_item_status: &str| {
            json!({"jsonrpc": "2.0", "method": if muse_item_status == "completed" { "item/completed" } else { "item/started" },
                "params": {"sessionId": TEST_MUSE_SESSION_ID, "item": {"itemId": muse_item_id, "kind": "agentMessage",
                "messagePhase": "finalAnswer", "status": muse_item_status, "text": muse_item_text}}})
            .to_string()
        };
        program_lines.push(answer_item("answer-1", "", "inProgress"));
        program_lines.push(
            json!({"jsonrpc": "2.0", "method": "item/delta", "params": {"sessionId": TEST_MUSE_SESSION_ID, "itemId": "answer-1", "field": "text", "delta": "First "}})
                .to_string(),
        );
        program_lines.push(answer_item("answer-1", "First part.", "completed"));
        program_lines.push(answer_item("answer-2", "Second part.", "completed"));
        program_lines.push(made_up_turn_completed_line("completed", Value::Null));
        let test_connection_record = play_program_lines(&mut protocol_session, &program_lines);
        assert_eq!(
            test_connection_record.answer_text(),
            "First part.\n\nSecond part."
        );
    }

    #[test]
    fn command_ids_are_distinct_uuid_version_7() {
        let first_command_id = create_papeliz_muse_command_id();
        let second_command_id = create_papeliz_muse_command_id();
        assert_ne!(first_command_id, second_command_id);
        for command_id in [&first_command_id, &second_command_id] {
            let command_id_groups: Vec<&str> = command_id.split('-').collect();
            assert_eq!(
                command_id_groups
                    .iter()
                    .map(|command_id_group| command_id_group.len())
                    .collect::<Vec<_>>(),
                [8, 4, 4, 4, 12]
            );
            assert!(command_id_groups[2].starts_with('7'));
            assert!(matches!(
                command_id_groups[3].chars().next(),
                Some('8' | '9' | 'a' | 'b')
            ));
        }
    }

    #[test]
    fn own_muse_mcp_servers_are_disabled_and_a_papeliz_collision_or_bad_name_stops_start() {
        assert_eq!(
            PapelizSubscriptionDriverMuse.own_tool_server_names_command_arguments(),
            Some(vec![
                "mcp".to_string(),
                "list".to_string(),
                "--json".to_string(),
            ])
        );
        let command_output =
            |exit_code: Option<i32>, stdout_text: &str| PapelizSubscriptionProgramCommandOutput {
                program_command_exit_code: exit_code,
                program_command_standard_output_text: stdout_text.to_string(),
            };

        // Empty server list passes with nothing to disable.
        assert_eq!(
            PapelizSubscriptionDriverMuse
                .read_own_tool_server_names(&command_output(Some(0), r#"{"servers":[]}"#)),
            Ok(Vec::new())
        );

        // User-configured servers are read by name only and deduplicated.
        let listed_servers = PapelizSubscriptionDriverMuse
            .read_own_tool_server_names(&command_output(
                Some(0),
                r#"{"servers":[{"name":"github","enabled":true},{"name":"docs-search","enabled":false},{"name":"github","enabled":true}]}"#,
            ))
            .expect("valid server list");
        assert_eq!(
            listed_servers,
            vec!["github".to_string(), "docs-search".to_string()]
        );

        // Launch disables every user-configured server with `-c mcpServers.<name>.enabled=false`.
        let launch_with_user_servers =
            PapelizSubscriptionDriverMuse.program_launch(&PapelizSubscriptionLaunchContext {
                runner_working_folder_path: PathBuf::from(r"C:\runner\muse"),
                program_profile_folder_path: None,
                note_tool_server_launch: Some(build_test_note_tool_server_launch()),
                own_tool_server_names_to_turn_off: vec![
                    "github".to_string(),
                    "docs-search".to_string(),
                    "papeliz".to_string(),
                    "bad.name".to_string(),
                ],
            });
        let launch_arguments = &launch_with_user_servers.program_launch_arguments;
        assert!(launch_arguments
            .windows(2)
            .any(|pair| pair == ["-c", "mcpServers.github.enabled=false"]));
        assert!(launch_arguments
            .windows(2)
            .any(|pair| pair == ["-c", "mcpServers.docs-search.enabled=false"]));
        assert!(!launch_arguments
            .iter()
            .any(|argument| argument.contains("mcpServers.papeliz.")));
        assert!(!launch_arguments
            .iter()
            .any(|argument| argument.contains("bad.name")));

        // An external user-configured server named `papeliz` (any case) stops the start.
        for colliding_name in ["papeliz", "Papeliz", "PAPELIZ"] {
            let collision_error = PapelizSubscriptionDriverMuse
                .read_own_tool_server_names(&command_output(
                    Some(0),
                    &json!({ "servers": [{ "name": colliding_name, "enabled": true }] })
                        .to_string(),
                ))
                .unwrap_err();
            assert!(
                collision_error.contains("papeliz"),
                "expected collision message for {colliding_name}: {collision_error}"
            );
        }

        // Names with dots/spaces, missing name fields, non-JSON output, or non-zero exit fail closed.
        for refused_output in [
            command_output(Some(0), r#"{"servers":[{"name":"my.server"}]}"#),
            command_output(Some(0), r#"{"servers":[{"name":"my server"}]}"#),
            command_output(Some(0), r#"{"servers":[{"enabled":true}]}"#),
            command_output(Some(0), r#"[]"#),
            command_output(Some(0), "not json"),
            command_output(Some(1), r#"{"servers":[]}"#),
        ] {
            assert!(
                PapelizSubscriptionDriverMuse
                    .read_own_tool_server_names(&refused_output)
                    .is_err(),
                "expected refusal for {refused_output:?}"
            );
        }
    }

    #[test]
    fn muse_approvals_and_tool_calls_reject_unregistered_or_unattached_papeliz_tools() {
        // Without a session note tool server launch, even `mcp__papeliz__readVaultNote` is refused.
        let mut session_without_note_tools = PapelizSubscriptionDriverMuse.open_protocol_session(
            PapelizSubscriptionProtocolSessionContext {
                runner_working_folder_path: PathBuf::from(r"C:\runner\muse"),
                papeliz_app_version_text: "1.0.0-test".to_string(),
                note_tool_server_launch: None,
            },
            PapelizSubscriptionConnectionPurpose::Turn(Box::new(build_test_turn_request())),
        );
        let mut lines_without_server = made_up_opening_lines();
        lines_without_server.push(made_up_approval_request_line(
            json!({"kind": "tool", "toolName": "mcp__papeliz__readVaultNote"}),
            "mcp__papeliz__readVaultNote",
        ));
        let no_server_record =
            play_program_lines(&mut session_without_note_tools, &lines_without_server);
        assert_eq!(
            no_server_record.written_line_for_method("approval/decide")["params"]["choiceId"],
            "abort"
        );
        assert!(matches!(
            no_server_record.turn_ending_events()[..],
            [PapelizSubscriptionTurnEvent::TurnFailed {
                subscription_check_name: PapelizSubscriptionCheckName::ToolsOff,
                ..
            }]
        ));

        // When a turn registers only readVaultNote, readVaultNote is allowed once while any other
        // tool under `mcp__papeliz__` (such as a write tool or bogus tool) is rejected and stops
        // the turn at ToolsOff.
        let mut read_only_turn_request = build_test_turn_request();
        read_only_turn_request.note_tool_definitions_json = json!([{
            "type": "function",
            "function": {
                "name": "readVaultNote",
                "description": "Read a note.",
                "parameters": { "type": "object", "properties": {} }
            }
        }])
        .to_string();

        let mut allowed_session = open_test_session(PapelizSubscriptionConnectionPurpose::Turn(
            Box::new(read_only_turn_request.clone()),
        ));
        let mut allowed_lines = made_up_opening_lines();
        allowed_lines.push(made_up_approval_request_line(
            json!({"kind": "tool", "toolName": "mcp__papeliz__readVaultNote"}),
            "mcp__papeliz__readVaultNote",
        ));
        let allowed_record = play_program_lines(&mut allowed_session, &allowed_lines);
        assert_eq!(
            allowed_record.written_line_for_method("approval/decide")["params"]["choiceId"],
            "allow_once"
        );
        assert!(allowed_record.turn_ending_events().is_empty());

        for disallowed_tool_name in [
            "mcp__papeliz__proposeVaultEntriesTrash",
            "mcp__papeliz__runShellCommand",
        ] {
            let mut blocked_session =
                open_test_session(PapelizSubscriptionConnectionPurpose::Turn(Box::new(
                    read_only_turn_request.clone(),
                )));
            let mut blocked_lines = made_up_opening_lines();
            blocked_lines.push(made_up_approval_request_line(
                json!({"kind": "tool", "toolName": disallowed_tool_name}),
                disallowed_tool_name,
            ));
            let blocked_record = play_program_lines(&mut blocked_session, &blocked_lines);
            assert_eq!(
                blocked_record.written_line_for_method("approval/decide")["params"]["choiceId"],
                "abort",
                "expected abort for {disallowed_tool_name}"
            );
            assert!(matches!(
                blocked_record.turn_ending_events()[..],
                [PapelizSubscriptionTurnEvent::TurnFailed {
                    subscription_check_name: PapelizSubscriptionCheckName::ToolsOff,
                    ..
                }]
            ));
        }
    }
}
