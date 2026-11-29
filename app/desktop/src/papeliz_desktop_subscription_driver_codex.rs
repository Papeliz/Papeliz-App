// The Codex driver: the person's own Codex program, signed in there with `codex login`, driven through
// `codex app-server` (newline-delimited JSON-RPC over stdin and stdout). Protocol only: the runner
// (papeliz_desktop_subscription_runner.rs) starts and stops the process.
//
// Every run sets its own values, because with no flags the person's own Codex settings apply, which can
// mean "never ask" with full disk access and all of their own tool servers started:
// - the sandbox read-only, approvals on request, and no environment, so the model has no shell or files;
// - Codex's shell, file, web, browser, image and plugin tools off, each by its feature flag;
// - project instruction files off (`project_doc_max_bytes=0`), and the prompt's extra sections about
//   permissions, skills, apps and the working folder off;
// - each of the person's own tool servers off by name, read from `codex mcp list --json`;
// - Papeliz's note tool server as the one tool server, with code mode on, which Codex needs to call it.
// Code mode and the sub-agent tools stay: they have no shell or files, and Codex offers no switch for
// them on most models. Codex's global instruction file and skills are the person's own, going to their
// own account, as when they use Codex directly.

use std::collections::HashSet;
use std::path::Path;

use serde_json::{json, Value};

use crate::papeliz_desktop_subscription_driver_contract::{
    PapelizSubscriptionCheckFailure, PapelizSubscriptionCheckName,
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

// Papeliz's own name, never another program's: Codex sends it upstream in its user agent and labels
// the thread with it.
const PAPELIZ_CODEX_CLIENT_NAME: &str = "papeliz";
const PAPELIZ_CODEX_CLIENT_TITLE: &str = "Papeliz";
// The tool server key for Papeliz's note tools in Codex's settings, for this run only.
const PAPELIZ_CODEX_NOTE_TOOL_SERVER_NAME: &str = "papeliz";
// A write tool waits for the person to accept or reject its proposal card, so Codex waits that long.
const PAPELIZ_CODEX_NOTE_TOOL_TIME_LIMIT_SECONDS: &str = "3600.0";

// Tested with codex-cli 0.162.1 (the running check, 2026-11-25).
const PAPELIZ_CODEX_SUPPORTED_VERSION_RANGE: PapelizSubscriptionSupportedVersionRange =
    PapelizSubscriptionSupportedVersionRange {
        lowest_supported_version: PapelizSubscriptionProgramVersionNumbers {
            major_version_number: 0,
            minor_version_number: 162,
            patch_version_number: 0,
        },
        first_unsupported_version: PapelizSubscriptionProgramVersionNumbers {
            major_version_number: 0,
            minor_version_number: 163,
            patch_version_number: 0,
        },
    };

// Codex's own tools, each turned off by its feature flag. `code_mode_host` is set apart: on only when
// Papeliz's note tools are in the run.
const PAPELIZ_CODEX_FEATURES_TURNED_OFF: [&str; 24] = [
    "shell_tool",
    "unified_exec",
    "unified_exec_tty",
    "shell_snapshot",
    "apps",
    "plugins",
    "remote_plugin",
    "multi_agent",
    "image_generation",
    "view_image",
    "browser_use",
    "browser_use_external",
    "in_app_browser",
    "computer_use",
    "goals",
    "sleep_tool",
    "skill_search",
    "tool_suggest",
    "hooks",
    "realtime_conversation",
    "memories",
    "workspace_dependencies",
    "skill_mcp_dependency_install",
    "worktrees",
];

// The run's fixed settings: no analytics, no update check, no saved history, no web search, a
// read-only sandbox, no project instruction files, and the prompt's extra sections off (the
// environment section would carry the folder's path).
const PAPELIZ_CODEX_FIXED_SETTINGS: [&str; 13] = [
    "analytics.enabled=false",
    "check_for_update_on_startup=false",
    "history.persistence=\"none\"",
    "web_search=\"disabled\"",
    "sandbox_mode=\"read-only\"",
    // "untrusted" here stops 0.162 at start; the thread asks for it instead.
    "approval_policy=\"on-request\"",
    "project_doc_max_bytes=0",
    "include_permissions_instructions=false",
    "include_collaboration_mode_instructions=false",
    "include_environment_context=false",
    "include_apps_instructions=false",
    "skills.include_instructions=false",
    "features.recommended_plugins=false",
];

// The JSON-RPC request IDs of one connection.
const CODEX_INITIALIZE_REQUEST_ID: u64 = 1;
const CODEX_ACCOUNT_READ_REQUEST_ID: u64 = 2;
const CODEX_THREAD_START_REQUEST_ID: u64 = 3;
const CODEX_TURN_START_REQUEST_ID: u64 = 4;
const CODEX_TURN_INTERRUPT_REQUEST_ID: u64 = 5;

// JSON-RPC's "method not found", for a request from Codex that Papeliz doesn't answer.
const JSON_RPC_METHOD_NOT_FOUND_CODE: i64 = -32601;

pub struct PapelizSubscriptionDriverCodex;

// A settings key Codex reads bare, without quotes: a quoted tool server name stops Codex at start.
fn is_codex_bare_settings_key(settings_key: &str) -> bool {
    !settings_key.is_empty()
        && settings_key.chars().all(|settings_key_character| {
            settings_key_character.is_ascii_alphanumeric()
                || settings_key_character == '_'
                || settings_key_character == '-'
        })
}

// A TOML basic string. JSON's string escapes are all valid TOML ones.
fn codex_settings_string_value(settings_text: &str) -> String {
    serde_json::to_string(settings_text).unwrap_or_else(|_| "\"\"".to_string())
}

// "plus" reads "Plus"; Codex's own plan names otherwise pass through.
fn describe_codex_plan_name(codex_plan_type: &str) -> String {
    let mut codex_plan_name_characters = codex_plan_type.chars();
    match codex_plan_name_characters.next() {
        Some(first_plan_name_character) => first_plan_name_character
            .to_uppercase()
            .chain(codex_plan_name_characters)
            .collect(),
        None => String::new(),
    }
}

// "codex-cli 0.162.1" → 0.162.1. A pre-release suffix ("0.163.0-alpha.2") reads as its numbers.
fn read_codex_version_numbers(
    version_command_output_text: &str,
) -> Option<PapelizSubscriptionProgramVersionNumbers> {
    let codex_version_word =
        version_command_output_text
            .split_whitespace()
            .find(|version_output_word| {
                version_output_word
                    .chars()
                    .next()
                    .is_some_and(|first_character| first_character.is_ascii_digit())
            })?;
    let codex_version_core = codex_version_word.split(['-', '+']).next()?;
    let mut codex_version_parts = codex_version_core
        .split('.')
        .map(|codex_version_part| codex_version_part.parse::<u64>());
    let major_version_number = codex_version_parts.next()?.ok()?;
    let minor_version_number = codex_version_parts.next()?.ok()?;
    let patch_version_number = codex_version_parts.next().unwrap_or(Ok(0)).ok()?;
    Some(PapelizSubscriptionProgramVersionNumbers {
        major_version_number,
        minor_version_number,
        patch_version_number,
    })
}

impl PapelizSubscriptionDriver for PapelizSubscriptionDriverCodex {
    fn subscription_program_id(&self) -> PapelizSubscriptionProgramId {
        PapelizSubscriptionProgramId::Codex
    }

    fn program_file_stem(&self) -> &'static str {
        "codex"
    }

    fn supported_version_range(&self) -> PapelizSubscriptionSupportedVersionRange {
        PAPELIZ_CODEX_SUPPORTED_VERSION_RANGE
    }

    fn version_command_arguments(&self) -> Vec<String> {
        vec!["--version".to_string()]
    }

    fn read_program_version(
        &self,
        version_command_output: &PapelizSubscriptionProgramCommandOutput,
    ) -> Option<PapelizSubscriptionProgramVersionNumbers> {
        if version_command_output.program_command_exit_code != Some(0) {
            return None;
        }
        read_codex_version_numbers(&version_command_output.program_command_standard_output_text)
    }

    fn update_command_text(&self) -> String {
        "codex update".to_string()
    }

    fn sign_in_check(&self) -> PapelizSubscriptionSignInCheck {
        PapelizSubscriptionSignInCheck::ProtocolMessages
    }

    fn read_sign_in_command_output(
        &self,
        _sign_in_command_output: &PapelizSubscriptionProgramCommandOutput,
    ) -> PapelizSubscriptionSignInState {
        // Codex's sign-in is read over the protocol (`account/read`), never from a command or a file.
        PapelizSubscriptionSignInState::Unknown
    }

    fn sign_in_command_text(&self) -> String {
        "codex login".to_string()
    }

    fn own_tool_server_names_command_arguments(&self) -> Option<Vec<String>> {
        Some(vec![
            "mcp".to_string(),
            "list".to_string(),
            "--json".to_string(),
        ])
    }

    fn read_own_tool_server_names(
        &self,
        own_tool_server_names_command_output: &PapelizSubscriptionProgramCommandOutput,
    ) -> Result<Vec<String>, String> {
        // Names only: nothing else of the list is kept.
        let own_tool_servers_json = serde_json::from_str::<Value>(own_tool_server_names_command_output.program_command_standard_output_text.trim())
            .map_err(|_| "Papeliz couldn't read the list of your own Codex tool servers, so it couldn't turn them off.".to_string())?;
        let own_tool_servers = own_tool_servers_json
            .as_array()
            .ok_or_else(|| "Papeliz couldn't read the list of your own Codex tool servers, so it couldn't turn them off.".to_string())?;
        let own_tool_server_names: Vec<String> = own_tool_servers
            .iter()
            .filter_map(|own_tool_server| {
                own_tool_server
                    .get("name")
                    .and_then(Value::as_str)
                    .map(str::to_string)
            })
            .collect();
        match codex_own_tool_server_names_problem(&own_tool_server_names) {
            Some(own_tool_server_names_problem) => Err(own_tool_server_names_problem),
            None => Ok(own_tool_server_names),
        }
    }

    fn profile_folder_environment_additions(
        &self,
        program_profile_folder_path: &Path,
    ) -> Vec<(String, String)> {
        vec![(
            "CODEX_HOME".to_string(),
            program_profile_folder_path.to_string_lossy().into_owned(),
        )]
    }

    fn program_launch(
        &self,
        launch_context: &PapelizSubscriptionLaunchContext,
    ) -> PapelizSubscriptionProgramLaunch {
        let mut codex_settings: Vec<String> = PAPELIZ_CODEX_FIXED_SETTINGS
            .iter()
            .map(|fixed_setting| fixed_setting.to_string())
            .collect();
        codex_settings.extend(
            PAPELIZ_CODEX_FEATURES_TURNED_OFF
                .iter()
                .map(|feature_name| format!("features.{feature_name}=false")),
        );
        // read_own_tool_server_names refuses any name Codex can't read bare, before Codex starts.
        codex_settings.extend(
            launch_context
                .own_tool_server_names_to_turn_off
                .iter()
                .filter(|own_tool_server_name| is_codex_bare_settings_key(own_tool_server_name))
                .map(|own_tool_server_name| {
                    format!("mcp_servers.{own_tool_server_name}.enabled=false")
                }),
        );
        let mut program_environment_additions = launch_context
            .program_profile_folder_path
            .as_deref()
            .map(|program_profile_folder_path| {
                self.profile_folder_environment_additions(program_profile_folder_path)
            })
            .unwrap_or_default();
        match &launch_context.note_tool_server_launch {
            Some(note_tool_server_launch) => {
                codex_settings.push("features.code_mode_host=true".to_string());
                let note_tool_server_key =
                    format!("mcp_servers.{PAPELIZ_CODEX_NOTE_TOOL_SERVER_NAME}");
                codex_settings.push(format!(
                    "{note_tool_server_key}.command={}",
                    codex_settings_string_value(
                        &note_tool_server_launch
                            .note_tool_server_command_path
                            .to_string_lossy()
                    )
                ));
                let note_tool_server_arguments_toml = note_tool_server_launch
                    .note_tool_server_arguments
                    .iter()
                    .map(|note_tool_server_argument| {
                        codex_settings_string_value(note_tool_server_argument)
                    })
                    .collect::<Vec<String>>()
                    .join(",");
                codex_settings.push(format!(
                    "{note_tool_server_key}.args=[{note_tool_server_arguments_toml}]"
                ));
                // Keep the pipe name and link secret in the child process environment rather than
                // command-line arguments, and tell Codex which environment variable names to
                // forward to the note tool server.
                let mut forwarded_environment_variable_names = Vec::new();
                for (environment_variable_name, environment_variable_value) in
                    &note_tool_server_launch.note_tool_server_environment
                {
                    if is_codex_bare_settings_key(environment_variable_name) {
                        forwarded_environment_variable_names
                            .push(codex_settings_string_value(environment_variable_name));
                        program_environment_additions.push((
                            environment_variable_name.clone(),
                            environment_variable_value.clone(),
                        ));
                    }
                }
                if !forwarded_environment_variable_names.is_empty() {
                    codex_settings.push(format!(
                        "{note_tool_server_key}.env_vars=[{}]",
                        forwarded_environment_variable_names.join(",")
                    ));
                }
                codex_settings.push(format!("{note_tool_server_key}.tool_timeout_sec={PAPELIZ_CODEX_NOTE_TOOL_TIME_LIMIT_SECONDS}"));
            }
            None => codex_settings.push("features.code_mode_host=false".to_string()),
        }

        let mut program_launch_arguments = vec!["app-server".to_string()];
        for codex_setting in codex_settings {
            program_launch_arguments.push("-c".to_string());
            program_launch_arguments.push(codex_setting);
        }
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
        Box::new(PapelizCodexProtocolSession::new(
            protocol_session_context,
            subscription_connection_purpose,
        ))
    }
}

// Why the person's own tool servers can't all be turned off, or None when they can. Codex reads a
// server's name only as a bare key, and Papeliz's own key must stay free.
fn codex_own_tool_server_names_problem(own_tool_server_names: &[String]) -> Option<String> {
    if own_tool_server_names
        .iter()
        .any(|own_tool_server_name| !is_codex_bare_settings_key(own_tool_server_name))
    {
        return Some(
            "One of your own Codex tool servers has a name with characters Papeliz can't pass to Codex, so it couldn't be turned off for this chat. Rename it in Codex to letters, digits, - and _ only."
                .to_string(),
        );
    }
    if own_tool_server_names
        .iter()
        .any(|own_tool_server_name| own_tool_server_name == PAPELIZ_CODEX_NOTE_TOOL_SERVER_NAME)
    {
        return Some("One of your own Codex tool servers is named \"papeliz\", the name Papeliz uses for its note tools. Rename it in Codex.".to_string());
    }
    None
}

struct PapelizCodexProtocolSession {
    protocol_session_context: PapelizSubscriptionProtocolSessionContext,
    subscription_turn_request: Option<Box<PapelizSubscriptionTurnRequest>>,
    // Codex's own settings folder, from `initialize`: its global instruction file lives there.
    codex_home_folder_path: Option<String>,
    codex_thread_id: Option<String>,
    codex_turn_id: Option<String>,
    answer_item_ids_with_deltas: HashSet<String>,
    last_answer_item_id: Option<String>,
    has_sent_answer_text: bool,
    last_codex_turn_error: Option<PapelizSubscriptionCheckFailure>,
    has_turn_ended: bool,
}

fn codex_request_line(codex_request_id: u64, codex_method: &str, codex_params: Value) -> String {
    json!({ "id": codex_request_id, "method": codex_method, "params": codex_params }).to_string()
}

fn codex_reply_line(codex_server_request_id: &Value, codex_reply_result: Value) -> String {
    json!({ "id": codex_server_request_id, "result": codex_reply_result }).to_string()
}

fn codex_error_reply_line(codex_server_request_id: &Value, codex_error_message: &str) -> String {
    json!({ "id": codex_server_request_id, "error": { "code": JSON_RPC_METHOD_NOT_FOUND_CODE, "message": codex_error_message } }).to_string()
}

fn codex_error_message(codex_error: &Value) -> String {
    codex_error
        .get("message")
        .and_then(Value::as_str)
        .map(str::to_string)
        .unwrap_or_else(|| "Codex gave no reason.".to_string())
}

// A plan window as the page reads it: Codex's primary window is 5 hours, the secondary 7 days.
fn read_codex_plan_window(codex_rate_limit_window: &Value) -> Option<PapelizSubscriptionTurnEvent> {
    let plan_window_used_percent = codex_rate_limit_window
        .get("usedPercent")
        .and_then(Value::as_f64)?;
    let plan_window_kind = match codex_rate_limit_window
        .get("windowDurationMins")
        .and_then(Value::as_u64)?
    {
        300 => PapelizSubscriptionPlanWindowKind::FiveHour,
        10080 => PapelizSubscriptionPlanWindowKind::SevenDay,
        _ => return None,
    };
    let plan_window_resets_at = codex_rate_limit_window
        .get("resetsAt")
        .and_then(Value::as_i64)
        .map(|codex_resets_at_seconds| codex_resets_at_seconds.saturating_mul(1000));
    Some(PapelizSubscriptionTurnEvent::PlanWindow {
        plan_window_kind,
        plan_window_used_percent,
        plan_window_resets_at,
    })
}

// A failed turn in the page's words, by Codex's own error kind where it gives one.
fn describe_codex_turn_error(codex_turn_error: &Value) -> PapelizSubscriptionCheckFailure {
    let codex_error_kind = codex_turn_error
        .get("codexErrorInfo")
        .and_then(Value::as_str)
        .unwrap_or("");
    let (subscription_check_name, subscription_check_failure_detail) = match codex_error_kind {
        "usageLimitExceeded" | "rateLimitExceeded" | "sessionBudgetExceeded" => (
            PapelizSubscriptionCheckName::Usage,
            "Your Codex plan's limit is reached. It resets as your plan says; Papeliz never switches to another account.".to_string(),
        ),
        "unauthorized" => (
            PapelizSubscriptionCheckName::SignIn,
            "Codex isn't signed in any more. Sign in with codex login, then try again.".to_string(),
        ),
        "contextWindowExceeded" => (
            PapelizSubscriptionCheckName::Turn,
            "This chat is longer than the model's context window. Start a new chat.".to_string(),
        ),
        _ => (PapelizSubscriptionCheckName::Turn, codex_error_message(codex_turn_error)),
    };
    PapelizSubscriptionCheckFailure {
        subscription_check_name,
        subscription_check_failure_detail,
    }
}

fn is_same_codex_folder(first_codex_folder_path: &Path, second_codex_folder_path: &Path) -> bool {
    let normalize_codex_folder_path = |codex_folder_path: &Path| {
        codex_folder_path
            .to_string_lossy()
            .replace('/', "\\")
            .trim_end_matches('\\')
            .to_lowercase()
    };
    if cfg!(windows) {
        normalize_codex_folder_path(first_codex_folder_path)
            == normalize_codex_folder_path(second_codex_folder_path)
    } else {
        first_codex_folder_path == second_codex_folder_path
    }
}

impl PapelizCodexProtocolSession {
    fn new(
        protocol_session_context: PapelizSubscriptionProtocolSessionContext,
        subscription_connection_purpose: PapelizSubscriptionConnectionPurpose,
    ) -> Self {
        let subscription_turn_request = match subscription_connection_purpose {
            PapelizSubscriptionConnectionPurpose::Turn(subscription_turn_request) => {
                Some(subscription_turn_request)
            }
            PapelizSubscriptionConnectionPurpose::SignInCheck => None,
        };
        PapelizCodexProtocolSession {
            protocol_session_context,
            subscription_turn_request,
            codex_home_folder_path: None,
            codex_thread_id: None,
            codex_turn_id: None,
            answer_item_ids_with_deltas: HashSet::new(),
            last_answer_item_id: None,
            has_sent_answer_text: false,
            last_codex_turn_error: None,
            has_turn_ended: false,
        }
    }

    fn is_turn_connection(&self) -> bool {
        self.subscription_turn_request.is_some()
    }

    // Ends the connection's work: a turn with its one last event, a sign-in check with none.
    fn end_connection(
        &mut self,
        codex_message_reading: &mut PapelizSubscriptionProgramMessageReading,
        turn_end_event: Option<PapelizSubscriptionTurnEvent>,
    ) {
        if self.has_turn_ended {
            return;
        }
        self.has_turn_ended = true;
        if self.is_turn_connection() {
            if let Some(turn_end_event) = turn_end_event {
                codex_message_reading.turn_events.push(turn_end_event);
            }
        }
        codex_message_reading
            .protocol_progress
            .push(PapelizSubscriptionProtocolProgress::TurnEnded);
    }

    fn turn_failed_event(
        subscription_check_name: PapelizSubscriptionCheckName,
        turn_failure_detail: String,
    ) -> PapelizSubscriptionTurnEvent {
        PapelizSubscriptionTurnEvent::TurnFailed {
            subscription_check_name,
            turn_failure_detail,
        }
    }

    fn thread_start_message(&self) -> String {
        let runner_working_folder_text = self
            .protocol_session_context
            .runner_working_folder_path
            .to_string_lossy()
            .into_owned();
        let mut thread_start_params = json!({
            "cwd": runner_working_folder_text,
            "ephemeral": true,
            "sandbox": "read-only",
            "approvalPolicy": "untrusted",
            "environments": [],
            "serviceName": PAPELIZ_CODEX_CLIENT_NAME,
            "threadSource": PAPELIZ_CODEX_CLIENT_NAME,
        });
        if let Some(subscription_turn_request) = &self.subscription_turn_request {
            if !subscription_turn_request
                .papeliz_assistant_instructions_text
                .trim()
                .is_empty()
            {
                thread_start_params["developerInstructions"] =
                    json!(subscription_turn_request.papeliz_assistant_instructions_text);
            }
            if let Some(chosen_model_name) = subscription_turn_request
                .chosen_model_name
                .as_deref()
                .filter(|chosen_model_name| !chosen_model_name.trim().is_empty())
            {
                thread_start_params["model"] = json!(chosen_model_name);
            }
        }
        codex_request_line(
            CODEX_THREAD_START_REQUEST_ID,
            "thread/start",
            thread_start_params,
        )
    }

    // The thread Codex opened, checked against what Papeliz asked for: no shell or files, approvals on
    // request, and no instruction file but Codex's own global one.
    fn check_codex_thread_tools_off(
        &self,
        codex_thread_start_result: &Value,
    ) -> Result<(), String> {
        let codex_sandbox_type = codex_thread_start_result
            .pointer("/sandbox/type")
            .and_then(Value::as_str)
            .unwrap_or("");
        if codex_sandbox_type != "readOnly" {
            return Err(
                "Codex didn't open the chat read-only, so Papeliz stopped before sending anything."
                    .to_string(),
            );
        }
        let codex_approval_policy = codex_thread_start_result
            .get("approvalPolicy")
            .and_then(Value::as_str)
            .unwrap_or("");
        if codex_approval_policy != "untrusted" {
            return Err("Codex didn't take Papeliz's approval setting, so Papeliz stopped before sending anything.".to_string());
        }
        let codex_thread_environments = codex_thread_start_result
            .pointer("/thread/environments")
            .and_then(Value::as_array);
        if !codex_thread_environments
            .is_some_and(|codex_thread_environments| codex_thread_environments.is_empty())
        {
            return Err(
                "Codex kept its shell and files on, so Papeliz stopped before sending anything."
                    .to_string(),
            );
        }
        let codex_instruction_sources = codex_thread_start_result
            .get("instructionSources")
            .and_then(Value::as_array)
            .cloned()
            .unwrap_or_default();
        let codex_home_folder_path = self.codex_home_folder_path.as_deref().map(Path::new);
        let has_unexpected_instruction_source =
            codex_instruction_sources
                .iter()
                .any(|codex_instruction_source| {
                    let Some(codex_instruction_source_path) =
                        codex_instruction_source.as_str().map(Path::new)
                    else {
                        return true;
                    };
                    match (
                        codex_home_folder_path,
                        codex_instruction_source_path.parent(),
                    ) {
                        (
                            Some(codex_home_folder_path),
                            Some(codex_instruction_source_folder_path),
                        ) => !is_same_codex_folder(
                            codex_home_folder_path,
                            codex_instruction_source_folder_path,
                        ),
                        _ => true,
                    }
                });
        if has_unexpected_instruction_source {
            return Err("Codex loaded an instruction file from a project folder, so Papeliz stopped before sending anything.".to_string());
        }
        Ok(())
    }

    fn read_codex_response(
        &mut self,
        codex_request_id: u64,
        codex_message: &Value,
        codex_message_reading: &mut PapelizSubscriptionProgramMessageReading,
    ) {
        let codex_error = codex_message.get("error");
        let codex_result = codex_message.get("result").cloned().unwrap_or(Value::Null);
        match codex_request_id {
            CODEX_INITIALIZE_REQUEST_ID => {
                if let Some(codex_error) = codex_error {
                    let turn_failure_detail = format!(
                        "Codex didn't open its connection: {}",
                        codex_error_message(codex_error)
                    );
                    self.end_connection(
                        codex_message_reading,
                        Some(Self::turn_failed_event(
                            PapelizSubscriptionCheckName::Start,
                            turn_failure_detail,
                        )),
                    );
                    return;
                }
                self.codex_home_folder_path = codex_result
                    .get("codexHome")
                    .and_then(Value::as_str)
                    .map(str::to_string);
                codex_message_reading
                    .replies_to_program
                    .push(json!({ "method": "initialized" }).to_string());
                codex_message_reading
                    .replies_to_program
                    .push(codex_request_line(
                        CODEX_ACCOUNT_READ_REQUEST_ID,
                        "account/read",
                        json!({ "refreshToken": false }),
                    ));
            }
            CODEX_ACCOUNT_READ_REQUEST_ID => {
                let sign_in_state = match (codex_error, codex_result.get("account")) {
                    (Some(_), _) => PapelizSubscriptionSignInState::Unknown,
                    (None, Some(codex_account)) if codex_account.is_object() => {
                        PapelizSubscriptionSignInState::SignedIn {
                            signed_in_plan_name: codex_account
                                .get("planType")
                                .and_then(Value::as_str)
                                .filter(|codex_plan_type| !codex_plan_type.is_empty())
                                .map(describe_codex_plan_name),
                        }
                    }
                    (None, _)
                        if codex_result
                            .get("requiresOpenaiAuth")
                            .and_then(Value::as_bool)
                            == Some(false) =>
                    {
                        PapelizSubscriptionSignInState::Unknown
                    }
                    (None, _) => PapelizSubscriptionSignInState::NotSignedIn,
                };
                codex_message_reading.protocol_progress.push(
                    PapelizSubscriptionProtocolProgress::SignInRead {
                        sign_in_state: sign_in_state.clone(),
                    },
                );
                if sign_in_state == PapelizSubscriptionSignInState::NotSignedIn {
                    let turn_failure_detail =
                        "No one is signed in to Codex. Sign in with codex login, then try again."
                            .to_string();
                    self.end_connection(
                        codex_message_reading,
                        Some(Self::turn_failed_event(
                            PapelizSubscriptionCheckName::SignIn,
                            turn_failure_detail,
                        )),
                    );
                    return;
                }
                codex_message_reading
                    .replies_to_program
                    .push(self.thread_start_message());
            }
            CODEX_THREAD_START_REQUEST_ID => {
                let tools_off_check = match codex_error {
                    Some(codex_error) => Err(format!(
                        "Codex didn't open the chat: {}",
                        codex_error_message(codex_error)
                    )),
                    None => self.check_codex_thread_tools_off(&codex_result),
                };
                match tools_off_check {
                    Ok(()) => {
                        self.codex_thread_id = codex_result
                            .pointer("/thread/id")
                            .and_then(Value::as_str)
                            .map(str::to_string);
                        codex_message_reading.protocol_progress.push(
                            PapelizSubscriptionProtocolProgress::ToolsOffChecked {
                                tools_off_check_passed: true,
                                tools_off_check_detail: "Codex's shell, files and web are off."
                                    .to_string(),
                            },
                        );
                        if self.is_turn_connection() {
                            codex_message_reading
                                .protocol_progress
                                .push(PapelizSubscriptionProtocolProgress::ConnectionOpened);
                        } else {
                            self.end_connection(codex_message_reading, None);
                        }
                    }
                    Err(tools_off_check_detail) => {
                        codex_message_reading.protocol_progress.push(
                            PapelizSubscriptionProtocolProgress::ToolsOffChecked {
                                tools_off_check_passed: false,
                                tools_off_check_detail: tools_off_check_detail.clone(),
                            },
                        );
                        self.end_connection(
                            codex_message_reading,
                            Some(Self::turn_failed_event(
                                PapelizSubscriptionCheckName::ToolsOff,
                                tools_off_check_detail,
                            )),
                        );
                    }
                }
            }
            CODEX_TURN_START_REQUEST_ID => {
                if let Some(codex_error) = codex_error {
                    let turn_failure_detail = format!(
                        "Codex didn't take the message: {}",
                        codex_error_message(codex_error)
                    );
                    self.end_connection(
                        codex_message_reading,
                        Some(Self::turn_failed_event(
                            PapelizSubscriptionCheckName::Turn,
                            turn_failure_detail,
                        )),
                    );
                    return;
                }
                if self.codex_turn_id.is_none() {
                    self.codex_turn_id = codex_result
                        .pointer("/turn/id")
                        .and_then(Value::as_str)
                        .map(str::to_string);
                }
            }
            _ => {}
        }
    }

    // Codex asks the client for something. Papeliz allows nothing that would act outside its own note
    // tools, and never handles a sign-in token.
    fn answer_codex_request(
        &self,
        codex_server_request_id: &Value,
        codex_method: &str,
        codex_params: &Value,
    ) -> String {
        match codex_method {
            "item/commandExecution/requestApproval" | "item/fileChange/requestApproval" => {
                codex_reply_line(codex_server_request_id, json!({ "decision": "decline" }))
            }
            "execCommandApproval" | "applyPatchApproval" => codex_reply_line(
                codex_server_request_id,
                json!({ "decision": { "denied": { "rejection": "Papeliz keeps Codex's commands and file changes off." } } }),
            ),
            // No extra permission, for this turn only.
            "item/permissions/requestApproval" => codex_reply_line(
                codex_server_request_id,
                json!({ "permissions": {}, "scope": "turn" }),
            ),
            "mcpServer/elicitation/request" => {
                // Papeliz's own note tools may go ahead: a write tool only proposes, and the person
                // accepts or rejects the proposal in Papeliz. Anything else is declined.
                let is_papeliz_note_tool_server =
                    codex_params.get("serverName").and_then(Value::as_str)
                        == Some(PAPELIZ_CODEX_NOTE_TOOL_SERVER_NAME);
                let is_form_with_nothing_required =
                    codex_params.get("mode").and_then(Value::as_str) == Some("form")
                        && codex_params
                            .pointer("/requestedSchema/required")
                            .and_then(Value::as_array)
                            .is_none_or(|codex_required_fields| codex_required_fields.is_empty());
                if is_papeliz_note_tool_server && is_form_with_nothing_required {
                    codex_reply_line(
                        codex_server_request_id,
                        json!({ "action": "accept", "content": {}, "_meta": null }),
                    )
                } else {
                    codex_reply_line(
                        codex_server_request_id,
                        json!({ "action": "decline", "content": null, "_meta": null }),
                    )
                }
            }
            "item/tool/call" => codex_reply_line(
                codex_server_request_id,
                json!({ "contentItems": [{ "type": "inputText", "text": "This tool isn't available in Papeliz." }], "success": false }),
            ),
            "currentTime/read" => {
                let current_time_milliseconds = std::time::SystemTime::now()
                    .duration_since(std::time::UNIX_EPOCH)
                    .map(|time_since_1970| time_since_1970.as_millis() as u64)
                    .unwrap_or(0);
                codex_reply_line(
                    codex_server_request_id,
                    json!({ "currentTimeAt": current_time_milliseconds }),
                )
            }
            _ => codex_error_reply_line(
                codex_server_request_id,
                "Papeliz doesn't answer this request.",
            ),
        }
    }

    fn is_this_codex_thread(&self, codex_params: &Value) -> bool {
        match (
            codex_params.get("threadId").and_then(Value::as_str),
            self.codex_thread_id.as_deref(),
        ) {
            (Some(codex_message_thread_id), Some(codex_thread_id)) => {
                codex_message_thread_id == codex_thread_id
            }
            // Before the thread is known, nothing of a turn can arrive.
            _ => false,
        }
    }

    fn push_answer_text(
        &mut self,
        codex_answer_item_id: &str,
        codex_answer_text: &str,
        codex_message_reading: &mut PapelizSubscriptionProgramMessageReading,
    ) {
        if codex_answer_text.is_empty() {
            return;
        }
        let is_new_answer_item = self.last_answer_item_id.as_deref() != Some(codex_answer_item_id);
        let answer_text_delta = if is_new_answer_item && self.has_sent_answer_text {
            format!("\n\n{codex_answer_text}")
        } else {
            codex_answer_text.to_string()
        };
        self.last_answer_item_id = Some(codex_answer_item_id.to_string());
        self.has_sent_answer_text = true;
        codex_message_reading
            .turn_events
            .push(PapelizSubscriptionTurnEvent::AnswerTextDelta { answer_text_delta });
    }

    fn read_codex_notification(
        &mut self,
        codex_method: &str,
        codex_params: &Value,
        codex_message_reading: &mut PapelizSubscriptionProgramMessageReading,
    ) {
        match codex_method {
            // Account-wide: the plan's windows, whichever thread used them.
            "account/rateLimits/updated" => {
                for codex_window_name in ["primary", "secondary"] {
                    if let Some(plan_window_event) = codex_params
                        .pointer(&format!("/rateLimits/{codex_window_name}"))
                        .and_then(read_codex_plan_window)
                    {
                        codex_message_reading.turn_events.push(plan_window_event);
                    }
                }
            }
            // Everything else only for Papeliz's own thread, not a sub-agent's.
            _ if !self.is_this_codex_thread(codex_params) => {}
            "turn/started" => {
                if let Some(codex_turn_id) =
                    codex_params.pointer("/turn/id").and_then(Value::as_str)
                {
                    self.codex_turn_id = Some(codex_turn_id.to_string());
                }
            }
            "item/agentMessage/delta" => {
                let codex_answer_item_id = codex_params
                    .get("itemId")
                    .and_then(Value::as_str)
                    .unwrap_or("")
                    .to_string();
                let codex_answer_text = codex_params
                    .get("delta")
                    .and_then(Value::as_str)
                    .unwrap_or("")
                    .to_string();
                self.answer_item_ids_with_deltas
                    .insert(codex_answer_item_id.clone());
                self.push_answer_text(
                    &codex_answer_item_id,
                    &codex_answer_text,
                    codex_message_reading,
                );
            }
            "item/started" | "item/completed" => {
                let codex_item = codex_params.get("item").cloned().unwrap_or(Value::Null);
                let codex_item_type = codex_item.get("type").and_then(Value::as_str).unwrap_or("");
                // Papeliz turns these off. If one ever starts, the turn stops at once.
                if matches!(codex_item_type, "commandExecution" | "fileChange") {
                    let tools_off_failure_detail = "Codex tried to run a command or change a file, which Papeliz keeps off, so Papeliz stopped the answer.".to_string();
                    codex_message_reading.protocol_progress.push(
                        PapelizSubscriptionProtocolProgress::ToolsOffChecked {
                            tools_off_check_passed: false,
                            tools_off_check_detail: tools_off_failure_detail.clone(),
                        },
                    );
                    self.end_connection(
                        codex_message_reading,
                        Some(Self::turn_failed_event(
                            PapelizSubscriptionCheckName::ToolsOff,
                            tools_off_failure_detail,
                        )),
                    );
                    return;
                }
                // An answer that came whole, with no deltas.
                if codex_method == "item/completed" && codex_item_type == "agentMessage" {
                    let codex_answer_item_id = codex_item
                        .get("id")
                        .and_then(Value::as_str)
                        .unwrap_or("")
                        .to_string();
                    if !self
                        .answer_item_ids_with_deltas
                        .contains(&codex_answer_item_id)
                    {
                        let codex_answer_text = codex_item
                            .get("text")
                            .and_then(Value::as_str)
                            .unwrap_or("")
                            .to_string();
                        self.push_answer_text(
                            &codex_answer_item_id,
                            &codex_answer_text,
                            codex_message_reading,
                        );
                    }
                }
            }
            "thread/tokenUsage/updated" => {
                let codex_last_call_usage = codex_params.pointer("/tokenUsage/last");
                let input_token_count = codex_last_call_usage
                    .and_then(|codex_usage| codex_usage.get("inputTokens"))
                    .and_then(Value::as_u64);
                let output_token_count = codex_last_call_usage
                    .and_then(|codex_usage| codex_usage.get("outputTokens"))
                    .and_then(Value::as_u64);
                if let (Some(input_token_count), Some(output_token_count)) =
                    (input_token_count, output_token_count)
                {
                    codex_message_reading.turn_events.push(
                        PapelizSubscriptionTurnEvent::TokenUsage {
                            input_token_count,
                            output_token_count,
                            context_window_token_count: codex_params
                                .pointer("/tokenUsage/modelContextWindow")
                                .and_then(Value::as_u64),
                        },
                    );
                }
            }
            "error" => {
                if codex_params.get("willRetry").and_then(Value::as_bool) != Some(true) {
                    if let Some(codex_turn_error) = codex_params.get("error") {
                        self.last_codex_turn_error =
                            Some(describe_codex_turn_error(codex_turn_error));
                    }
                }
            }
            "turn/completed" => {
                let codex_turn_status = codex_params
                    .pointer("/turn/status")
                    .and_then(Value::as_str)
                    .unwrap_or("");
                let turn_end_event = if codex_turn_status == "failed" {
                    let codex_turn_failure = codex_params
                        .pointer("/turn/error")
                        .filter(|codex_turn_error| codex_turn_error.is_object())
                        .map(describe_codex_turn_error)
                        .or_else(|| self.last_codex_turn_error.clone())
                        .unwrap_or(PapelizSubscriptionCheckFailure {
                            subscription_check_name: PapelizSubscriptionCheckName::Turn,
                            subscription_check_failure_detail: "Codex stopped without an answer."
                                .to_string(),
                        });
                    Self::turn_failed_event(
                        codex_turn_failure.subscription_check_name,
                        codex_turn_failure.subscription_check_failure_detail,
                    )
                } else {
                    // Completed, or interrupted after the page stopped it.
                    PapelizSubscriptionTurnEvent::TurnFinished
                };
                self.end_connection(codex_message_reading, Some(turn_end_event));
            }
            _ => {}
        }
    }
}

impl PapelizSubscriptionProtocolSession for PapelizCodexProtocolSession {
    fn connection_opening_messages(&mut self) -> Vec<String> {
        vec![codex_request_line(
            CODEX_INITIALIZE_REQUEST_ID,
            "initialize",
            json!({
                "clientInfo": {
                    "name": PAPELIZ_CODEX_CLIENT_NAME,
                    "title": PAPELIZ_CODEX_CLIENT_TITLE,
                    "version": self.protocol_session_context.papeliz_app_version_text,
                },
                "capabilities": { "experimentalApi": true, "requestAttestation": false },
            }),
        )]
    }

    fn turn_start_messages(&mut self) -> Vec<String> {
        let (Some(subscription_turn_request), Some(codex_thread_id)) =
            (&self.subscription_turn_request, &self.codex_thread_id)
        else {
            return Vec::new();
        };
        let mut codex_turn_input: Vec<Value> = Vec::new();
        if let Some(earlier_conversation_text) = subscription_turn_request
            .earlier_conversation_text
            .as_deref()
            .filter(|earlier_conversation_text| !earlier_conversation_text.trim().is_empty())
        {
            codex_turn_input.push(json!({
                "type": "text",
                "text": format!("The conversation so far:\n\n{earlier_conversation_text}"),
                "text_elements": [],
            }));
        }
        codex_turn_input.push(json!({ "type": "text", "text": subscription_turn_request.subscription_turn_text, "text_elements": [] }));
        for subscription_turn_picture_data_url in
            &subscription_turn_request.subscription_turn_picture_data_urls
        {
            if subscription_turn_picture_data_url.starts_with("data:image/") {
                codex_turn_input
                    .push(json!({ "type": "image", "url": subscription_turn_picture_data_url }));
            }
        }
        vec![codex_request_line(
            CODEX_TURN_START_REQUEST_ID,
            "turn/start",
            json!({ "threadId": codex_thread_id, "input": codex_turn_input }),
        )]
    }

    fn turn_cancel_messages(&mut self) -> Vec<String> {
        match (&self.codex_thread_id, &self.codex_turn_id) {
            (Some(codex_thread_id), Some(codex_turn_id)) => vec![codex_request_line(
                CODEX_TURN_INTERRUPT_REQUEST_ID,
                "turn/interrupt",
                json!({ "threadId": codex_thread_id, "turnId": codex_turn_id }),
            )],
            _ => Vec::new(),
        }
    }

    fn read_program_message(
        &mut self,
        program_message_line: &str,
    ) -> PapelizSubscriptionProgramMessageReading {
        let mut codex_message_reading = PapelizSubscriptionProgramMessageReading::default();
        let Ok(codex_message) = serde_json::from_str::<Value>(program_message_line.trim()) else {
            return codex_message_reading;
        };
        let codex_method = codex_message.get("method").and_then(Value::as_str);
        let codex_message_id = codex_message.get("id");
        let codex_params = codex_message.get("params").cloned().unwrap_or(Value::Null);
        match (codex_method, codex_message_id) {
            // A request from Codex: always answered, so Codex never waits on Papeliz.
            (Some(codex_method), Some(codex_server_request_id)) => {
                codex_message_reading
                    .replies_to_program
                    .push(self.answer_codex_request(
                        codex_server_request_id,
                        codex_method,
                        &codex_params,
                    ));
            }
            (Some(codex_method), None) => {
                if !self.has_turn_ended {
                    self.read_codex_notification(
                        codex_method,
                        &codex_params,
                        &mut codex_message_reading,
                    );
                }
            }
            (None, Some(codex_message_id)) => {
                if let Some(codex_request_id) = codex_message_id.as_u64() {
                    if !self.has_turn_ended {
                        self.read_codex_response(
                            codex_request_id,
                            &codex_message,
                            &mut codex_message_reading,
                        );
                    }
                }
            }
            (None, None) => {}
        }
        codex_message_reading
    }
}

#[cfg(test)]
mod tests {
    use std::path::PathBuf;

    use super::*;
    use crate::papeliz_desktop_subscription_driver_contract::{
        PapelizNoteToolServerLaunch, PapelizSubscriptionProgramSettings,
    };

    fn codex_test_turn_request() -> PapelizSubscriptionTurnRequest {
        PapelizSubscriptionTurnRequest {
            subscription_program_id: PapelizSubscriptionProgramId::Codex,
            subscription_program_settings: PapelizSubscriptionProgramSettings::default(),
            papeliz_chat_session_id: "chat-test-1".to_string(),
            subscription_turn_text: "What does the garden note say?".to_string(),
            subscription_turn_picture_data_urls: vec![
                "data:image/png;base64,AAAA".to_string(),
                "https://example.invalid/picture.png".to_string(),
            ],
            papeliz_assistant_instructions_text: "You are Papeliz's assistant.".to_string(),
            earlier_conversation_text: Some("Person: hello\nAssistant: hi".to_string()),
            chosen_model_name: None,
            note_tool_definitions_json: "[]".to_string(),
        }
    }

    fn codex_test_session(
        subscription_connection_purpose: PapelizSubscriptionConnectionPurpose,
    ) -> PapelizCodexProtocolSession {
        PapelizCodexProtocolSession::new(
            PapelizSubscriptionProtocolSessionContext {
                runner_working_folder_path: PathBuf::from(
                    r"C:\Users\test\AppData\Local\com.papeliz.desktop\subscription-runner\codex",
                ),
                papeliz_app_version_text: "1.0.0-preview.1".to_string(),
                note_tool_server_launch: None,
            },
            subscription_connection_purpose,
        )
    }

    fn codex_test_turn_session() -> PapelizCodexProtocolSession {
        codex_test_session(PapelizSubscriptionConnectionPurpose::Turn(Box::new(
            codex_test_turn_request(),
        )))
    }

    fn json_lines(codex_lines: &[String]) -> Vec<Value> {
        codex_lines
            .iter()
            .map(|codex_line| serde_json::from_str(codex_line).expect("a JSON line"))
            .collect()
    }

    const CODEX_TEST_INITIALIZE_RESPONSE: &str = r#"{"id":1,"result":{"userAgent":"papeliz/0.162.1","codexHome":"C:\\Users\\test\\.codex","platformFamily":"windows","platformOs":"windows"}}"#;
    const CODEX_TEST_ACCOUNT_RESPONSE: &str = r#"{"id":2,"result":{"account":{"type":"chatgpt","email":"<email>","planType":"plus"},"requiresOpenaiAuth":true,"workspaceRouting":null}}"#;
    const CODEX_TEST_THREAD_START_RESPONSE: &str = r#"{"id":3,"result":{"thread":{"id":"thread-1","environments":[],"source":"appServer"},"model":"gpt-test","sandbox":{"type":"readOnly","networkAccess":false},"approvalPolicy":"untrusted","instructionSources":["C:\\Users\\test\\.codex\\AGENTS.md"]}}"#;

    // Runs a session through initialize, account/read and thread/start.
    fn open_codex_test_turn_session() -> PapelizCodexProtocolSession {
        let mut codex_session = codex_test_turn_session();
        codex_session.connection_opening_messages();
        codex_session.read_program_message(CODEX_TEST_INITIALIZE_RESPONSE);
        codex_session.read_program_message(CODEX_TEST_ACCOUNT_RESPONSE);
        let thread_start_reading =
            codex_session.read_program_message(CODEX_TEST_THREAD_START_RESPONSE);
        assert!(thread_start_reading
            .protocol_progress
            .contains(&PapelizSubscriptionProtocolProgress::ConnectionOpened));
        codex_session
    }

    #[test]
    fn the_version_reads_from_codex_cli_output_and_only_0_162_is_supported() {
        let codex_driver = PapelizSubscriptionDriverCodex;
        let codex_version_output =
            |codex_version_text: &str| PapelizSubscriptionProgramCommandOutput {
                program_command_exit_code: Some(0),
                program_command_standard_output_text: codex_version_text.to_string(),
            };
        let codex_version_numbers = codex_driver
            .read_program_version(&codex_version_output("codex-cli 0.162.1\n"))
            .expect("a version");
        assert_eq!(
            (
                codex_version_numbers.minor_version_number,
                codex_version_numbers.patch_version_number
            ),
            (162, 1)
        );
        assert!(codex_driver
            .supported_version_range()
            .includes_program_version(codex_version_numbers));
        let newer_codex_version = codex_driver
            .read_program_version(&codex_version_output("codex-cli 0.163.0-alpha.2"))
            .expect("a version");
        assert!(!codex_driver
            .supported_version_range()
            .includes_program_version(newer_codex_version));
        assert_eq!(
            codex_driver.read_program_version(&codex_version_output("not a version")),
            None
        );
        let failed_version_output = PapelizSubscriptionProgramCommandOutput {
            program_command_exit_code: Some(1),
            program_command_standard_output_text: "codex-cli 0.162.1".to_string(),
        };
        assert_eq!(
            codex_driver.read_program_version(&failed_version_output),
            None
        );
    }

    #[test]
    fn the_launch_turns_codex_tools_project_files_and_own_tool_servers_off() {
        let codex_launch =
            PapelizSubscriptionDriverCodex.program_launch(&PapelizSubscriptionLaunchContext {
                runner_working_folder_path: PathBuf::from(r"C:\runner\codex"),
                program_profile_folder_path: None,
                note_tool_server_launch: None,
                own_tool_server_names_to_turn_off: vec![
                    "playwright".to_string(),
                    "docs-search".to_string(),
                ],
            });
        let codex_launch_arguments = codex_launch.program_launch_arguments;
        assert_eq!(codex_launch_arguments[0], "app-server");
        for expected_codex_setting in [
            "project_doc_max_bytes=0",
            "sandbox_mode=\"read-only\"",
            "web_search=\"disabled\"",
            "features.shell_tool=false",
            "features.unified_exec=false",
            "features.apps=false",
            "features.plugins=false",
            "features.browser_use=false",
            "features.code_mode_host=false",
            "include_environment_context=false",
            "mcp_servers.playwright.enabled=false",
            "mcp_servers.docs-search.enabled=false",
        ] {
            assert!(
                codex_launch_arguments
                    .iter()
                    .any(|codex_launch_argument| codex_launch_argument == expected_codex_setting),
                "missing {expected_codex_setting}"
            );
        }
        // Every setting goes after its own -c.
        assert!(codex_launch_arguments[1..]
            .chunks(2)
            .all(|codex_setting_pair| codex_setting_pair[0] == "-c"));
        assert!(codex_launch.program_environment_additions.is_empty());
    }

    #[test]
    fn the_note_tool_server_is_the_one_tool_server_with_code_mode_on_and_a_profile_sets_codex_home()
    {
        let note_tool_pipe_name = r"\\.\pipe\papeliz-note-tools-0123456789abcdef0123456789abcdef";
        let note_tool_link_secret =
            "deadbeef0123456789abcdef0123456789abcdef0123456789abcdef01234567";
        let codex_launch =
            PapelizSubscriptionDriverCodex.program_launch(&PapelizSubscriptionLaunchContext {
                runner_working_folder_path: PathBuf::from(r"C:\runner\codex"),
                program_profile_folder_path: Some(PathBuf::from(r"D:\Codex Work")),
                note_tool_server_launch: Some(PapelizNoteToolServerLaunch {
                    note_tool_server_command_path: PathBuf::from(
                        r"C:\Program Files\Papeliz\papeliz.exe",
                    ),
                    note_tool_server_arguments: vec!["--papeliz-note-tool-server".to_string()],
                    note_tool_server_environment: vec![
                        (
                            "PAPELIZ_NOTE_TOOL_SERVER_LINK_PIPE_NAME".to_string(),
                            note_tool_pipe_name.to_string(),
                        ),
                        (
                            "PAPELIZ_NOTE_TOOL_SERVER_LINK_SECRET".to_string(),
                            note_tool_link_secret.to_string(),
                        ),
                    ],
                }),
                own_tool_server_names_to_turn_off: Vec::new(),
            });
        let codex_launch_arguments = codex_launch.program_launch_arguments;
        for expected_codex_setting in [
            "features.code_mode_host=true",
            r#"mcp_servers.papeliz.command="C:\\Program Files\\Papeliz\\papeliz.exe""#,
            r#"mcp_servers.papeliz.args=["--papeliz-note-tool-server"]"#,
            r#"mcp_servers.papeliz.env_vars=["PAPELIZ_NOTE_TOOL_SERVER_LINK_PIPE_NAME","PAPELIZ_NOTE_TOOL_SERVER_LINK_SECRET"]"#,
            "mcp_servers.papeliz.tool_timeout_sec=3600.0",
        ] {
            assert!(
                codex_launch_arguments
                    .iter()
                    .any(|codex_launch_argument| codex_launch_argument == expected_codex_setting),
                "missing {expected_codex_setting}"
            );
        }
        assert!(!codex_launch_arguments
            .iter()
            .any(|codex_launch_argument| codex_launch_argument == "features.code_mode_host=false"));
        assert!(codex_launch_arguments.iter().all(|codex_launch_argument| {
            !codex_launch_argument.contains("mcp_servers.papeliz.env.")
                && !codex_launch_argument.contains(note_tool_link_secret)
                && !codex_launch_argument.contains(note_tool_pipe_name)
                && !codex_launch_argument.contains("papeliz-note-tools-")
        }));
        assert_eq!(
            codex_launch.program_environment_additions,
            vec![
                ("CODEX_HOME".to_string(), r"D:\Codex Work".to_string()),
                (
                    "PAPELIZ_NOTE_TOOL_SERVER_LINK_PIPE_NAME".to_string(),
                    note_tool_pipe_name.to_string(),
                ),
                (
                    "PAPELIZ_NOTE_TOOL_SERVER_LINK_SECRET".to_string(),
                    note_tool_link_secret.to_string(),
                ),
            ]
        );
    }

    #[test]
    fn note_tool_server_secret_and_pipe_never_appear_on_codex_command_line() {
        let note_tool_pipe_name = r"\\.\pipe\papeliz-note-tools-fedcba9876543210fedcba9876543210";
        let note_tool_link_secret =
            "9f8e7d6c5b4a392817161514131211100f0e0d0c0b0a09080706050403020100";
        let codex_launch =
            PapelizSubscriptionDriverCodex.program_launch(&PapelizSubscriptionLaunchContext {
                runner_working_folder_path: PathBuf::from(r"C:\runner\codex"),
                program_profile_folder_path: None,
                note_tool_server_launch: Some(
                    crate::papeliz_desktop_subscription_note_tool_server_link::build_papeliz_note_tool_server_launch(
                        Path::new(r"C:\Program Files\Papeliz\papeliz-desktop.exe"),
                        note_tool_pipe_name,
                        note_tool_link_secret,
                    ),
                ),
                own_tool_server_names_to_turn_off: Vec::new(),
            });
        for codex_launch_argument in &codex_launch.program_launch_arguments {
            assert!(
                !codex_launch_argument.contains(note_tool_link_secret),
                "link secret leaked into Codex launch argument"
            );
            assert!(
                !codex_launch_argument.contains(note_tool_pipe_name),
                "pipe name leaked into Codex launch argument"
            );
            assert!(
                !codex_launch_argument.contains("fedcba9876543210"),
                "escaped pipe name leaked into Codex launch argument"
            );
            assert!(
                !codex_launch_argument.contains(".env."),
                "inline env setting leaked into Codex launch argument"
            );
        }
        assert!(codex_launch.program_launch_arguments.iter().any(|argument| {
            argument
                == r#"mcp_servers.papeliz.env_vars=["PAPELIZ_NOTE_TOOL_SERVER_LINK_PIPE_NAME","PAPELIZ_NOTE_TOOL_SERVER_LINK_SECRET"]"#
        }));
        assert_eq!(
            codex_launch.program_environment_additions,
            vec![
                (
                    "PAPELIZ_NOTE_TOOL_SERVER_LINK_PIPE_NAME".to_string(),
                    note_tool_pipe_name.to_string(),
                ),
                (
                    "PAPELIZ_NOTE_TOOL_SERVER_LINK_SECRET".to_string(),
                    note_tool_link_secret.to_string(),
                ),
            ]
        );
    }

    #[test]
    fn own_tool_server_names_are_read_by_name_only_and_odd_names_stop_the_start() {
        let codex_names = PapelizSubscriptionDriverCodex.read_own_tool_server_names(&PapelizSubscriptionProgramCommandOutput {
            program_command_exit_code: Some(0),
            program_command_standard_output_text: r#"[{"name":"playwright","transport":{"type":"stdio","command":"npx"}},{"name":"docs"}]"#.to_string(),
        });
        assert_eq!(
            codex_names,
            Ok(vec!["playwright".to_string(), "docs".to_string()])
        );
        assert_eq!(
            codex_own_tool_server_names_problem(&["playwright".to_string()]),
            None
        );
        assert!(codex_own_tool_server_names_problem(&["my server".to_string()]).is_some());
        assert!(codex_own_tool_server_names_problem(&["papeliz".to_string()]).is_some());
        let odd_name_list = PapelizSubscriptionDriverCodex.read_own_tool_server_names(
            &PapelizSubscriptionProgramCommandOutput {
                program_command_exit_code: Some(0),
                program_command_standard_output_text: r#"[{"name":"my server"}]"#.to_string(),
            },
        );
        assert!(odd_name_list.is_err());
        // An answer Papeliz can't read never starts Codex with the person's servers on.
        let unreadable_list = PapelizSubscriptionDriverCodex.read_own_tool_server_names(
            &PapelizSubscriptionProgramCommandOutput {
                program_command_exit_code: Some(0),
                program_command_standard_output_text: "No MCP servers configured".to_string(),
            },
        );
        assert!(unreadable_list.is_err());
        let empty_list = PapelizSubscriptionDriverCodex.read_own_tool_server_names(
            &PapelizSubscriptionProgramCommandOutput {
                program_command_exit_code: Some(0),
                program_command_standard_output_text: "[]".to_string(),
            },
        );
        assert_eq!(empty_list, Ok(Vec::new()));
    }

    #[test]
    fn a_turn_opens_with_papeliz_names_reads_the_sign_in_and_checks_the_thread_before_the_turn() {
        let mut codex_session = codex_test_turn_session();
        let opening_lines = json_lines(&codex_session.connection_opening_messages());
        assert_eq!(opening_lines[0]["method"], "initialize");
        assert_eq!(opening_lines[0]["params"]["clientInfo"]["name"], "papeliz");

        let initialize_reading = codex_session.read_program_message(CODEX_TEST_INITIALIZE_RESPONSE);
        let initialize_replies = json_lines(&initialize_reading.replies_to_program);
        assert_eq!(initialize_replies[0]["method"], "initialized");
        assert_eq!(initialize_replies[1]["method"], "account/read");

        let account_reading = codex_session.read_program_message(CODEX_TEST_ACCOUNT_RESPONSE);
        assert_eq!(
            account_reading.protocol_progress,
            vec![PapelizSubscriptionProtocolProgress::SignInRead {
                sign_in_state: PapelizSubscriptionSignInState::SignedIn {
                    signed_in_plan_name: Some("Plus".to_string())
                }
            }]
        );
        let thread_start_line = &json_lines(&account_reading.replies_to_program)[0];
        assert_eq!(thread_start_line["method"], "thread/start");
        let thread_start_params = &thread_start_line["params"];
        assert_eq!(thread_start_params["sandbox"], "read-only");
        assert_eq!(thread_start_params["approvalPolicy"], "untrusted");
        assert_eq!(thread_start_params["environments"], json!([]));
        assert_eq!(thread_start_params["ephemeral"], true);
        assert_eq!(thread_start_params["serviceName"], "papeliz");
        assert_eq!(thread_start_params["threadSource"], "papeliz");
        assert_eq!(
            thread_start_params["developerInstructions"],
            "You are Papeliz's assistant."
        );
        assert!(thread_start_params.get("model").is_none());

        let thread_start_reading =
            codex_session.read_program_message(CODEX_TEST_THREAD_START_RESPONSE);
        assert!(matches!(
            thread_start_reading.protocol_progress[0],
            PapelizSubscriptionProtocolProgress::ToolsOffChecked {
                tools_off_check_passed: true,
                ..
            }
        ));
        assert_eq!(
            thread_start_reading.protocol_progress[1],
            PapelizSubscriptionProtocolProgress::ConnectionOpened
        );

        let turn_start_line = &json_lines(&codex_session.turn_start_messages())[0];
        assert_eq!(turn_start_line["method"], "turn/start");
        assert_eq!(turn_start_line["params"]["threadId"], "thread-1");
        let turn_input = turn_start_line["params"]["input"]
            .as_array()
            .expect("an input list");
        assert_eq!(
            turn_input.len(),
            3,
            "the earlier chat, the message and the one data URL picture"
        );
        assert!(turn_input[0]["text"]
            .as_str()
            .unwrap()
            .contains("Person: hello"));
        assert_eq!(turn_input[1]["text"], "What does the garden note say?");
        assert_eq!(
            turn_input[2],
            json!({ "type": "image", "url": "data:image/png;base64,AAAA" })
        );
    }

    #[test]
    fn a_thread_with_a_project_instruction_file_or_shell_fails_tools_off_and_sends_no_turn() {
        for unsafe_thread_start_response in [
            r#"{"id":3,"result":{"thread":{"id":"thread-1","environments":[]},"sandbox":{"type":"readOnly"},"approvalPolicy":"untrusted","instructionSources":["C:\\Users\\test\\.codex\\AGENTS.md","D:\\Projects\\AGENTS.md"]}}"#,
            r#"{"id":3,"result":{"thread":{"id":"thread-1","environments":[]},"sandbox":{"type":"dangerFullAccess"},"approvalPolicy":"untrusted","instructionSources":[]}}"#,
            r#"{"id":3,"result":{"thread":{"id":"thread-1","environments":[{"id":"local"}]},"sandbox":{"type":"readOnly"},"approvalPolicy":"untrusted","instructionSources":[]}}"#,
            r#"{"id":3,"result":{"thread":{"id":"thread-1"},"sandbox":{"type":"readOnly"},"approvalPolicy":"never","instructionSources":[]}}"#,
        ] {
            let mut codex_session = codex_test_turn_session();
            codex_session.read_program_message(CODEX_TEST_INITIALIZE_RESPONSE);
            codex_session.read_program_message(CODEX_TEST_ACCOUNT_RESPONSE);
            let thread_start_reading =
                codex_session.read_program_message(unsafe_thread_start_response);
            assert!(matches!(
                thread_start_reading.protocol_progress[0],
                PapelizSubscriptionProtocolProgress::ToolsOffChecked {
                    tools_off_check_passed: false,
                    ..
                }
            ));
            assert!(!thread_start_reading
                .protocol_progress
                .contains(&PapelizSubscriptionProtocolProgress::ConnectionOpened));
            assert!(thread_start_reading
                .protocol_progress
                .contains(&PapelizSubscriptionProtocolProgress::TurnEnded));
            assert!(matches!(
                thread_start_reading.turn_events[0],
                PapelizSubscriptionTurnEvent::TurnFailed {
                    subscription_check_name: PapelizSubscriptionCheckName::ToolsOff,
                    ..
                }
            ));
        }
    }

    #[test]
    fn no_one_signed_in_fails_the_sign_in_check_with_the_login_command() {
        let mut codex_session = codex_test_turn_session();
        codex_session.read_program_message(CODEX_TEST_INITIALIZE_RESPONSE);
        let account_reading = codex_session.read_program_message(
            r#"{"id":2,"result":{"account":null,"requiresOpenaiAuth":true}}"#,
        );
        assert!(
            account_reading.replies_to_program.is_empty(),
            "no thread starts"
        );
        match &account_reading.turn_events[0] {
            PapelizSubscriptionTurnEvent::TurnFailed {
                subscription_check_name,
                turn_failure_detail,
            } => {
                assert_eq!(
                    *subscription_check_name,
                    PapelizSubscriptionCheckName::SignIn
                );
                assert!(turn_failure_detail.contains("codex login"));
            }
            other_event => panic!("expected a sign-in failure, got {other_event:?}"),
        }
    }

    #[test]
    fn a_sign_in_check_reads_the_plan_and_checks_tools_off_without_a_turn() {
        let mut codex_session =
            codex_test_session(PapelizSubscriptionConnectionPurpose::SignInCheck);
        codex_session.read_program_message(CODEX_TEST_INITIALIZE_RESPONSE);
        codex_session.read_program_message(CODEX_TEST_ACCOUNT_RESPONSE);
        let thread_start_reading =
            codex_session.read_program_message(CODEX_TEST_THREAD_START_RESPONSE);
        assert!(thread_start_reading.turn_events.is_empty());
        assert!(thread_start_reading
            .protocol_progress
            .contains(&PapelizSubscriptionProtocolProgress::TurnEnded));
        assert!(!thread_start_reading
            .protocol_progress
            .contains(&PapelizSubscriptionProtocolProgress::ConnectionOpened));
        assert!(codex_session.turn_start_messages().is_empty());
    }

    #[test]
    fn the_answer_streams_with_a_break_between_messages_and_usage_and_plan_windows_are_read() {
        let mut codex_session = open_codex_test_turn_session();
        codex_session.read_program_message(
            r#"{"method":"turn/started","params":{"threadId":"thread-1","turn":{"id":"turn-1"}}}"#,
        );
        let mut streamed_events = Vec::new();
        for codex_line in [
            r#"{"method":"item/agentMessage/delta","params":{"threadId":"thread-1","turnId":"turn-1","itemId":"msg-1","delta":"Reading the note."}}"#,
            r#"{"method":"item/started","params":{"threadId":"thread-1","item":{"type":"mcpToolCall","id":"exec-1","server":"papeliz","tool":"readVaultNote"}}}"#,
            r#"{"method":"item/agentMessage/delta","params":{"threadId":"other-thread","turnId":"t","itemId":"sub-1","delta":"from a sub-agent"}}"#,
            r#"{"method":"item/agentMessage/delta","params":{"threadId":"thread-1","turnId":"turn-1","itemId":"msg-2","delta":"Water twice"}}"#,
            r#"{"method":"item/agentMessage/delta","params":{"threadId":"thread-1","turnId":"turn-1","itemId":"msg-2","delta":" a week."}}"#,
            r#"{"method":"item/completed","params":{"threadId":"thread-1","item":{"type":"agentMessage","id":"msg-2","text":"Water twice a week."}}}"#,
            r#"{"method":"thread/tokenUsage/updated","params":{"threadId":"thread-1","turnId":"turn-1","tokenUsage":{"total":{"inputTokens":24000,"outputTokens":40},"last":{"inputTokens":12372,"outputTokens":5},"modelContextWindow":475000}}}"#,
            r#"{"method":"account/rateLimits/updated","params":{"rateLimits":{"limitId":"codex","primary":{"usedPercent":2,"windowDurationMins":300,"resetsAt":1764061200},"secondary":{"usedPercent":11.5,"windowDurationMins":10080,"resetsAt":null}}}}"#,
            r#"{"method":"turn/completed","params":{"threadId":"thread-1","turn":{"id":"turn-1","status":"completed","error":null}}}"#,
        ] {
            let codex_reading = codex_session.read_program_message(codex_line);
            streamed_events.extend(codex_reading.turn_events);
            if codex_line.contains("turn/completed") {
                assert_eq!(
                    codex_reading.protocol_progress,
                    vec![PapelizSubscriptionProtocolProgress::TurnEnded]
                );
            }
        }
        assert_eq!(
            streamed_events,
            vec![
                PapelizSubscriptionTurnEvent::AnswerTextDelta {
                    answer_text_delta: "Reading the note.".to_string()
                },
                PapelizSubscriptionTurnEvent::AnswerTextDelta {
                    answer_text_delta: "\n\nWater twice".to_string()
                },
                PapelizSubscriptionTurnEvent::AnswerTextDelta {
                    answer_text_delta: " a week.".to_string()
                },
                PapelizSubscriptionTurnEvent::TokenUsage {
                    input_token_count: 12372,
                    output_token_count: 5,
                    context_window_token_count: Some(475000)
                },
                PapelizSubscriptionTurnEvent::PlanWindow {
                    plan_window_kind: PapelizSubscriptionPlanWindowKind::FiveHour,
                    plan_window_used_percent: 2.0,
                    plan_window_resets_at: Some(1_764_061_200_000)
                },
                PapelizSubscriptionTurnEvent::PlanWindow {
                    plan_window_kind: PapelizSubscriptionPlanWindowKind::SevenDay,
                    plan_window_used_percent: 11.5,
                    plan_window_resets_at: None
                },
                PapelizSubscriptionTurnEvent::TurnFinished,
            ]
        );
        // Nothing after the end.
        let late_reading = codex_session.read_program_message(r#"{"method":"item/agentMessage/delta","params":{"threadId":"thread-1","itemId":"msg-3","delta":"late"}}"#);
        assert!(late_reading.turn_events.is_empty());
    }

    #[test]
    fn a_failed_turn_names_the_usage_limit_and_a_command_item_stops_the_turn_as_tools_off() {
        let mut codex_session = open_codex_test_turn_session();
        codex_session.read_program_message(r#"{"method":"error","params":{"threadId":"thread-1","turnId":"turn-1","willRetry":false,"error":{"message":"limit","codexErrorInfo":"usageLimitExceeded"}}}"#);
        let failed_reading = codex_session.read_program_message(r#"{"method":"turn/completed","params":{"threadId":"thread-1","turn":{"id":"turn-1","status":"failed","error":null}}}"#);
        assert!(matches!(
            failed_reading.turn_events[0],
            PapelizSubscriptionTurnEvent::TurnFailed {
                subscription_check_name: PapelizSubscriptionCheckName::Usage,
                ..
            }
        ));

        let mut codex_session = open_codex_test_turn_session();
        let command_reading = codex_session.read_program_message(
            r#"{"method":"item/started","params":{"threadId":"thread-1","item":{"type":"commandExecution","id":"cmd-1","command":"dir"}}}"#,
        );
        assert!(matches!(
            command_reading.turn_events[0],
            PapelizSubscriptionTurnEvent::TurnFailed {
                subscription_check_name: PapelizSubscriptionCheckName::ToolsOff,
                ..
            }
        ));
        assert!(command_reading
            .protocol_progress
            .contains(&PapelizSubscriptionProtocolProgress::TurnEnded));
    }

    #[test]
    fn codex_requests_are_always_answered_and_only_papeliz_note_tools_may_go_ahead() {
        let mut codex_session = open_codex_test_turn_session();
        let reply_for =
            |codex_session: &mut PapelizCodexProtocolSession, codex_request_line: &str| -> Value {
                let codex_reading = codex_session.read_program_message(codex_request_line);
                assert_eq!(
                    codex_reading.replies_to_program.len(),
                    1,
                    "one reply for {codex_request_line}"
                );
                serde_json::from_str(&codex_reading.replies_to_program[0]).unwrap()
            };
        let command_reply = reply_for(
            &mut codex_session,
            r#"{"id":"r1","method":"item/commandExecution/requestApproval","params":{"threadId":"thread-1"}}"#,
        );
        assert_eq!(
            command_reply,
            json!({ "id": "r1", "result": { "decision": "decline" } })
        );
        let file_reply = reply_for(
            &mut codex_session,
            r#"{"id":7,"method":"item/fileChange/requestApproval","params":{}}"#,
        );
        assert_eq!(file_reply["result"]["decision"], "decline");
        let legacy_reply = reply_for(
            &mut codex_session,
            r#"{"id":8,"method":"execCommandApproval","params":{}}"#,
        );
        assert!(legacy_reply["result"]["decision"]["denied"].is_object());
        let note_tool_approval = reply_for(
            &mut codex_session,
            r#"{"id":9,"method":"mcpServer/elicitation/request","params":{"threadId":"thread-1","serverName":"papeliz","mode":"form","message":"Allow?","requestedSchema":{"type":"object","properties":{}}}}"#,
        );
        assert_eq!(note_tool_approval["result"]["action"], "accept");
        let other_server_approval = reply_for(
            &mut codex_session,
            r#"{"id":10,"method":"mcpServer/elicitation/request","params":{"threadId":"thread-1","serverName":"someone-else","mode":"form","message":"Allow?","requestedSchema":{"type":"object","properties":{}}}}"#,
        );
        assert_eq!(other_server_approval["result"]["action"], "decline");
        let token_refresh = reply_for(
            &mut codex_session,
            r#"{"id":11,"method":"account/chatgptAuthTokens/refresh","params":{}}"#,
        );
        assert!(
            token_refresh.get("error").is_some(),
            "Papeliz never handles a token"
        );
        let unknown_request = reply_for(
            &mut codex_session,
            r#"{"id":12,"method":"something/new","params":{}}"#,
        );
        assert_eq!(
            unknown_request["error"]["code"],
            JSON_RPC_METHOD_NOT_FOUND_CODE
        );
    }

    #[test]
    fn stopping_a_turn_interrupts_it_by_thread_and_turn() {
        let mut codex_session = open_codex_test_turn_session();
        assert!(
            codex_session.turn_cancel_messages().is_empty(),
            "no turn yet"
        );
        codex_session.read_program_message(
            r#"{"method":"turn/started","params":{"threadId":"thread-1","turn":{"id":"turn-9"}}}"#,
        );
        let interrupt_line = &json_lines(&codex_session.turn_cancel_messages())[0];
        assert_eq!(interrupt_line["method"], "turn/interrupt");
        assert_eq!(
            interrupt_line["params"],
            json!({ "threadId": "thread-1", "turnId": "turn-9" })
        );
        let interrupted_reading = codex_session.read_program_message(r#"{"method":"turn/completed","params":{"threadId":"thread-1","turn":{"id":"turn-9","status":"interrupted","error":null}}}"#);
        assert_eq!(
            interrupted_reading.turn_events,
            vec![PapelizSubscriptionTurnEvent::TurnFinished]
        );
    }
}
