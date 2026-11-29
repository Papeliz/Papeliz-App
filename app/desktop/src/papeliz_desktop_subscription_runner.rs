// The subscription runner: the assistant through the person's own AI program (Codex, Muse Code,
// Grok Build, OpenCode), signed in there by the person. It owns the program's process, its working
// timing and the stopping; a driver (papeliz_desktop_subscription_driver_<program>.rs) knows only its
// program's protocol.
// - The page may ask only for a known program's status, a turn for a known program, a stop, and the
//   answer to a note tool call. It never sends a command line.
// - Before each start: the Program and Version checks, and the runner's own folder checked empty,
//   outside Git and free of instruction files.
// - Every control is a named check with its own result and log line. A log line holds the program, the
//   check and the outcome, never a note's text, a prompt or a personal path.
// - Papeliz never reads a sign-in file or a token, never switches account or profile at a plan's limit,
//   and never installs or updates a program.

use std::collections::{HashMap, HashSet};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::mpsc::{Receiver, RecvTimeoutError, Sender};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use tauri::ipc::Channel;
use tauri::{AppHandle, Manager, Runtime, State};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_fs::FsExt;

#[cfg(windows)]
use crate::papeliz_desktop_registry_text_store::{
    read_papeliz_desktop_registry_text, write_papeliz_desktop_registry_text,
};
use crate::papeliz_desktop_subscription_driver_contract::{
    PapelizNoteToolCallFromServer, PapelizNoteToolServerLink, PapelizNoteToolServerLinkOpener,
    PapelizNoteToolServerLinkRequest, PapelizSubscriptionCheckName,
    PapelizSubscriptionCheckOutcome, PapelizSubscriptionCheckResult,
    PapelizSubscriptionConnectionPurpose, PapelizSubscriptionDriver,
    PapelizSubscriptionLaunchContext, PapelizSubscriptionProgramId,
    PapelizSubscriptionProgramSettings, PapelizSubscriptionProgramStatus,
    PapelizSubscriptionProtocolProgress, PapelizSubscriptionProtocolSession,
    PapelizSubscriptionProtocolSessionContext, PapelizSubscriptionSignInCheck,
    PapelizSubscriptionSignInState, PapelizSubscriptionSignInStateKind,
    PapelizSubscriptionTurnEvent, PapelizSubscriptionTurnRequest,
};
use crate::papeliz_desktop_subscription_note_tool_server_link::{
    convert_papeliz_note_tool_definitions_to_mcp_tools_for_mode,
    is_note_tool_allowed_in_assistant_mode, PapelizSubscriptionAssistantMode,
};
use crate::papeliz_desktop_subscription_program_process::{
    find_papeliz_subscription_program_in_folders, is_papeliz_subscription_program_file,
    papeliz_subscription_path_key, papeliz_subscription_program_search_folder_paths,
    prepare_papeliz_subscription_runner_folder, run_papeliz_subscription_program_command,
    PapelizSubscriptionProgramOutputEvent, PapelizSubscriptionProgramProcess,
};

// Where the runner keeps its folders, under the app's own local data folder.
const PAPELIZ_SUBSCRIPTION_RUNNER_FOLDER_NAME: &str = "subscription-runner";
// One log for each start of the app, in the app's log folder.
const PAPELIZ_SUBSCRIPTION_CHECKS_LOG_FILE_NAME: &str = "papeliz-subscription-checks.log";

// How long a short program command (version, sign-in status, tool server list) may take.
const PAPELIZ_SUBSCRIPTION_PROGRAM_COMMAND_TIME_LIMIT: Duration = Duration::from_secs(20);
// How long a sign-in check's connection may take in all.
const PAPELIZ_SUBSCRIPTION_SIGN_IN_CHECK_TIME_LIMIT: Duration = Duration::from_secs(30);
// How long a turn waits for any message from the program, unless the person set their own limit.
const PAPELIZ_SUBSCRIPTION_DEFAULT_ANSWER_TIME_LIMIT_SECONDS: u64 = 300;
// While a note tool call waits for the page (a proposal card waits for the person), the answer time
// limit pauses, up to this long.
const PAPELIZ_SUBSCRIPTION_NOTE_TOOL_CALL_TIME_LIMIT: Duration = Duration::from_secs(3600);
// After a stop: how long the program has to end its turn and then to exit, before its tree is ended.
const PAPELIZ_SUBSCRIPTION_STOP_GRACE_TIME: Duration = Duration::from_secs(3);
const PAPELIZ_SUBSCRIPTION_EXIT_WAIT_TIME: Duration = Duration::from_secs(2);

// What reaches a connection while it runs, in order.
pub(crate) enum PapelizSubscriptionConnectionInput {
    ProgramLine(String),
    ProgramOutputReadFailed(String),
    ProgramOutputEnded,
    TurnCancelRequested,
    NoteToolCallArrived(PapelizNoteToolCallFromServer),
    NoteToolCallAnswered(String),
}

// What a connection got to, for its checks.
#[derive(Debug, Default)]
pub(crate) struct PapelizSubscriptionConnectionRecord {
    pub has_program_answered: bool,
    pub sign_in_state: Option<PapelizSubscriptionSignInState>,
    pub tools_off_check: Option<(bool, String)>,
    pub has_connection_opened: bool,
    pub has_reported_usage: bool,
    pub was_cancel_requested: bool,
    pub has_program_output_ended: bool,
    pub program_output_read_failure_detail: Option<String>,
    pub has_answer_time_limit_passed: bool,
    // The one last event already sent to the page, if any.
    pub sent_turn_end_event: Option<PapelizSubscriptionTurnEvent>,
}

// How a connection writes to its program. The runner's process in the app, a recorder in tests.
pub(crate) trait PapelizSubscriptionProgramInput {
    fn write_program_line(&mut self, program_input_line: &str);
}

impl PapelizSubscriptionProgramInput for PapelizSubscriptionProgramProcess {
    fn write_program_line(&mut self, program_input_line: &str) {
        // A program that has ended shows up as its output ending; the write failure itself says nothing more.
        let _ = PapelizSubscriptionProgramProcess::write_program_line(self, program_input_line);
    }
}

fn is_turn_end_event(subscription_turn_event: &PapelizSubscriptionTurnEvent) -> bool {
    matches!(
        subscription_turn_event,
        PapelizSubscriptionTurnEvent::TurnFinished
            | PapelizSubscriptionTurnEvent::TurnFailed { .. }
    )
}

// Runs one connection's protocol: the opening, the turn when the connection is for one, the program's
// messages as they come, and a stop. Ends at the connection's end, a stop's grace time, the program's
// output ending, or the answer time limit. The caller then stops the program.
pub(crate) fn drive_papeliz_subscription_connection(
    protocol_session: &mut dyn PapelizSubscriptionProtocolSession,
    program_input: &mut dyn PapelizSubscriptionProgramInput,
    connection_inputs: &Receiver<PapelizSubscriptionConnectionInput>,
    is_turn_connection: bool,
    answer_time_limit: Duration,
    context_window_token_count_override: Option<u64>,
    send_turn_event: &dyn Fn(PapelizSubscriptionTurnEvent),
) -> PapelizSubscriptionConnectionRecord {
    let mut connection_record = PapelizSubscriptionConnectionRecord::default();
    let mut waiting_note_tool_call_ids: HashSet<String> = HashSet::new();
    let mut cancel_requested_at: Option<Instant> = None;

    let forward_turn_event =
        |subscription_turn_event: PapelizSubscriptionTurnEvent,
         connection_record: &mut PapelizSubscriptionConnectionRecord| {
            if !is_turn_connection || connection_record.sent_turn_end_event.is_some() {
                return;
            }
            let subscription_turn_event = match subscription_turn_event {
                PapelizSubscriptionTurnEvent::TokenUsage {
                    input_token_count,
                    output_token_count,
                    context_window_token_count,
                } => {
                    connection_record.has_reported_usage = true;
                    PapelizSubscriptionTurnEvent::TokenUsage {
                        input_token_count,
                        output_token_count,
                        context_window_token_count: context_window_token_count_override
                            .or(context_window_token_count),
                    }
                }
                plan_window_event @ PapelizSubscriptionTurnEvent::PlanWindow { .. } => {
                    connection_record.has_reported_usage = true;
                    plan_window_event
                }
                other_turn_event => other_turn_event,
            };
            if is_turn_end_event(&subscription_turn_event) {
                connection_record.sent_turn_end_event = Some(subscription_turn_event.clone());
            }
            send_turn_event(subscription_turn_event);
        };

    for opening_line in protocol_session.connection_opening_messages() {
        program_input.write_program_line(&opening_line);
    }

    loop {
        let input_wait_limit = match cancel_requested_at {
            Some(cancel_requested_at) => {
                PAPELIZ_SUBSCRIPTION_STOP_GRACE_TIME.saturating_sub(cancel_requested_at.elapsed())
            }
            None if !waiting_note_tool_call_ids.is_empty() => {
                PAPELIZ_SUBSCRIPTION_NOTE_TOOL_CALL_TIME_LIMIT
            }
            None => answer_time_limit,
        };
        match connection_inputs.recv_timeout(input_wait_limit) {
            Ok(PapelizSubscriptionConnectionInput::ProgramLine(program_output_line)) => {
                connection_record.has_program_answered = true;
                let program_message_reading =
                    protocol_session.read_program_message(&program_output_line);
                for reply_line in &program_message_reading.replies_to_program {
                    program_input.write_program_line(reply_line);
                }
                for subscription_turn_event in program_message_reading.turn_events {
                    forward_turn_event(subscription_turn_event, &mut connection_record);
                }
                let mut has_connection_ended = false;
                for protocol_progress in program_message_reading.protocol_progress {
                    match protocol_progress {
                        PapelizSubscriptionProtocolProgress::SignInRead { sign_in_state } => {
                            connection_record.sign_in_state = Some(sign_in_state)
                        }
                        PapelizSubscriptionProtocolProgress::ToolsOffChecked {
                            tools_off_check_passed,
                            tools_off_check_detail,
                        } => {
                            // A failed check is never overwritten by a later pass.
                            if !matches!(connection_record.tools_off_check, Some((false, _))) {
                                connection_record.tools_off_check =
                                    Some((tools_off_check_passed, tools_off_check_detail.clone()));
                            }
                            if !tools_off_check_passed {
                                forward_turn_event(
                                    PapelizSubscriptionTurnEvent::TurnFailed {
                                        subscription_check_name:
                                            PapelizSubscriptionCheckName::ToolsOff,
                                        turn_failure_detail: tools_off_check_detail,
                                    },
                                    &mut connection_record,
                                );
                                has_connection_ended = true;
                            }
                        }
                        PapelizSubscriptionProtocolProgress::ConnectionOpened => {
                            connection_record.has_connection_opened = true;
                            let has_tools_off_failed =
                                matches!(connection_record.tools_off_check, Some((false, _)));
                            // A turn starts only once, only for a turn, and never after tools-off failed.
                            if is_turn_connection
                                && !has_tools_off_failed
                                && cancel_requested_at.is_none()
                                && !has_connection_ended
                            {
                                for turn_start_line in protocol_session.turn_start_messages() {
                                    program_input.write_program_line(&turn_start_line);
                                }
                            }
                        }
                        PapelizSubscriptionProtocolProgress::TurnEnded => {
                            has_connection_ended = true
                        }
                    }
                }
                if has_connection_ended || connection_record.sent_turn_end_event.is_some() {
                    break;
                }
            }
            Ok(PapelizSubscriptionConnectionInput::ProgramOutputReadFailed(
                output_read_failure_detail,
            )) => {
                connection_record.program_output_read_failure_detail =
                    Some(output_read_failure_detail);
                break;
            }
            Ok(PapelizSubscriptionConnectionInput::ProgramOutputEnded) => {
                connection_record.has_program_output_ended = true;
                break;
            }
            Ok(PapelizSubscriptionConnectionInput::TurnCancelRequested) => {
                if cancel_requested_at.is_none() {
                    connection_record.was_cancel_requested = true;
                    cancel_requested_at = Some(Instant::now());
                    for turn_cancel_line in protocol_session.turn_cancel_messages() {
                        program_input.write_program_line(&turn_cancel_line);
                    }
                }
            }
            Ok(PapelizSubscriptionConnectionInput::NoteToolCallArrived(note_tool_call)) => {
                if connection_record.sent_turn_end_event.is_none() && cancel_requested_at.is_none()
                {
                    waiting_note_tool_call_ids.insert(note_tool_call.note_tool_call_id.clone());
                    forward_turn_event(
                        PapelizSubscriptionTurnEvent::NoteToolCall {
                            note_tool_call_id: note_tool_call.note_tool_call_id,
                            note_tool_name: note_tool_call.note_tool_name,
                            note_tool_arguments_json: note_tool_call.note_tool_arguments_json,
                        },
                        &mut connection_record,
                    );
                }
            }
            Ok(PapelizSubscriptionConnectionInput::NoteToolCallAnswered(note_tool_call_id)) => {
                waiting_note_tool_call_ids.remove(&note_tool_call_id);
            }
            Err(RecvTimeoutError::Timeout) => {
                if cancel_requested_at.is_none() {
                    connection_record.has_answer_time_limit_passed = true;
                }
                break;
            }
            Err(RecvTimeoutError::Disconnected) => break,
        }
    }
    connection_record
}

// A turn that is running: how to reach its connection, and its note tool link.
struct PapelizRunningSubscriptionTurn {
    connection_input_sender: Sender<PapelizSubscriptionConnectionInput>,
    note_tool_server_link: Mutex<Option<Arc<dyn PapelizNoteToolServerLink>>>,
}

struct PapelizSubscriptionRunnerShared {
    subscription_drivers: Vec<Arc<dyn PapelizSubscriptionDriver>>,
    note_tool_server_link_opener: Option<PapelizNoteToolServerLinkOpener>,
    runner_folder_path: Option<PathBuf>,
    checks_log_file_path: Option<PathBuf>,
    papeliz_app_version_text: String,
    subscription_choice_store: Arc<dyn PapelizSubscriptionChoiceStore>,
    page_file_access: Arc<dyn PapelizSubscriptionPageFileAccess>,
    latest_check_results: Mutex<
        HashMap<
            PapelizSubscriptionProgramId,
            HashMap<PapelizSubscriptionCheckName, PapelizSubscriptionCheckResult>,
        >,
    >,
    running_subscription_turns: Mutex<HashMap<String, Arc<PapelizRunningSubscriptionTurn>>>,
    note_tool_call_turn_run_ids: Mutex<HashMap<String, String>>,
    checks_log_file: Mutex<Option<std::fs::File>>,
}

#[derive(Clone)]
pub struct PapelizSubscriptionRunner(Arc<PapelizSubscriptionRunnerShared>);

// A program's name in the page's words.
fn subscription_program_name(
    subscription_program_id: PapelizSubscriptionProgramId,
) -> &'static str {
    match subscription_program_id {
        PapelizSubscriptionProgramId::Codex => "Codex",
        PapelizSubscriptionProgramId::Muse => "Muse Code",
        PapelizSubscriptionProgramId::Grok => "Grok Build",
        PapelizSubscriptionProgramId::Opencode => "OpenCode",
    }
}

fn subscription_check_result(
    subscription_check_name: PapelizSubscriptionCheckName,
    subscription_check_outcome: PapelizSubscriptionCheckOutcome,
    subscription_check_detail: impl Into<String>,
) -> PapelizSubscriptionCheckResult {
    PapelizSubscriptionCheckResult {
        subscription_check_name,
        subscription_check_outcome,
        subscription_check_detail: subscription_check_detail.into(),
    }
}

// ---------------------------------------------------------------------------------------------------
// Where the picks are remembered
// ---------------------------------------------------------------------------------------------------

// What a pick in the runner's own dialogs is for.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub(crate) enum PapelizSubscriptionChoiceKind {
    ProgramFile,
    ProfileFolder,
}

impl PapelizSubscriptionChoiceKind {
    fn subscription_choice_kind_text(self) -> &'static str {
        match self {
            PapelizSubscriptionChoiceKind::ProgramFile => "program-file",
            PapelizSubscriptionChoiceKind::ProfileFolder => "profile-folder",
        }
    }
}

// Where the runner remembers each program's picks: somewhere only the native side can read or write,
// never a file the page's file access reaches, so a script in a note can't plant a pick.
pub(crate) trait PapelizSubscriptionChoiceStore: Send + Sync {
    fn read_chosen_path(
        &self,
        subscription_program_id: PapelizSubscriptionProgramId,
        subscription_choice_kind: PapelizSubscriptionChoiceKind,
    ) -> Option<PathBuf>;
    fn remember_chosen_path(
        &self,
        subscription_program_id: PapelizSubscriptionProgramId,
        subscription_choice_kind: PapelizSubscriptionChoiceKind,
        chosen_path: &Path,
    ) -> Result<(), String>;
}

// The registry value for one pick: `codex-program-file`, `muse-profile-folder`.
fn subscription_choice_value_name(
    subscription_program_id: PapelizSubscriptionProgramId,
    subscription_choice_kind: PapelizSubscriptionChoiceKind,
) -> String {
    format!(
        "{}-{}",
        subscription_program_id.subscription_program_id_text(),
        subscription_choice_kind.subscription_choice_kind_text()
    )
}

// The picks' key under this Windows account's own registry (HKEY_CURRENT_USER).
#[cfg(windows)]
const PAPELIZ_SUBSCRIPTION_CHOICES_REGISTRY_KEY_PATH: &str =
    r"Software\Papeliz\Desktop\Subscription Choices";

// On Windows: one string value per pick, under one key of this account's registry. The page has no way
// to reach the registry.
#[cfg(windows)]
pub(crate) struct PapelizSubscriptionRegistryChoiceStore {
    registry_key_path: String,
}

#[cfg(windows)]
impl PapelizSubscriptionRegistryChoiceStore {
    pub(crate) fn for_this_account() -> Self {
        PapelizSubscriptionRegistryChoiceStore {
            registry_key_path: PAPELIZ_SUBSCRIPTION_CHOICES_REGISTRY_KEY_PATH.to_string(),
        }
    }
}

#[cfg(windows)]
impl PapelizSubscriptionChoiceStore for PapelizSubscriptionRegistryChoiceStore {
    fn read_chosen_path(
        &self,
        subscription_program_id: PapelizSubscriptionProgramId,
        subscription_choice_kind: PapelizSubscriptionChoiceKind,
    ) -> Option<PathBuf> {
        read_papeliz_desktop_registry_text(
            &self.registry_key_path,
            &subscription_choice_value_name(subscription_program_id, subscription_choice_kind),
        )
        .map(PathBuf::from)
    }

    fn remember_chosen_path(
        &self,
        subscription_program_id: PapelizSubscriptionProgramId,
        subscription_choice_kind: PapelizSubscriptionChoiceKind,
        chosen_path: &Path,
    ) -> Result<(), String> {
        let chosen_path_text = chosen_path.to_str().ok_or_else(|| {
            "Papeliz can't remember a path with characters Windows can't name.".to_string()
        })?;
        write_papeliz_desktop_registry_text(
            &self.registry_key_path,
            &subscription_choice_value_name(subscription_program_id, subscription_choice_kind),
            chosen_path_text,
        )
    }
}

// Picks kept for this run of the app only: on systems with no native-only store yet, and in tests.
#[cfg(any(test, not(windows)))]
#[derive(Default)]
pub(crate) struct PapelizSubscriptionMemoryChoiceStore {
    chosen_paths:
        Mutex<HashMap<(PapelizSubscriptionProgramId, PapelizSubscriptionChoiceKind), PathBuf>>,
}

#[cfg(any(test, not(windows)))]
impl PapelizSubscriptionChoiceStore for PapelizSubscriptionMemoryChoiceStore {
    fn read_chosen_path(
        &self,
        subscription_program_id: PapelizSubscriptionProgramId,
        subscription_choice_kind: PapelizSubscriptionChoiceKind,
    ) -> Option<PathBuf> {
        self.chosen_paths.lock().ok().and_then(|chosen_paths| {
            chosen_paths
                .get(&(subscription_program_id, subscription_choice_kind))
                .cloned()
        })
    }

    fn remember_chosen_path(
        &self,
        subscription_program_id: PapelizSubscriptionProgramId,
        subscription_choice_kind: PapelizSubscriptionChoiceKind,
        chosen_path: &Path,
    ) -> Result<(), String> {
        self.chosen_paths
            .lock()
            .map_err(|lock_error| lock_error.to_string())?
            .insert(
                (subscription_program_id, subscription_choice_kind),
                chosen_path.to_path_buf(),
            );
        Ok(())
    }
}

// The store the app uses: this account's registry on Windows. macOS and Linux have no native-only
// store yet, so their picks last for one run of the app.
fn papeliz_subscription_choice_store_for_this_system() -> Arc<dyn PapelizSubscriptionChoiceStore> {
    #[cfg(windows)]
    {
        Arc::new(PapelizSubscriptionRegistryChoiceStore::for_this_account())
    }
    #[cfg(not(windows))]
    {
        Arc::new(PapelizSubscriptionMemoryChoiceStore::default())
    }
}

// ---------------------------------------------------------------------------------------------------
// Where the page may write
// ---------------------------------------------------------------------------------------------------

// The places the page's own file access reaches: every folder it may write in. A program file or a
// profile folder there could be changed by a script in a note, so the runner never uses one.
pub(crate) trait PapelizSubscriptionPageFileAccess: Send + Sync {
    // Whether the page's file access reaches this path.
    fn is_path_reachable_by_page(&self, checked_path: &Path) -> bool;
    // Every folder (or single file) the page's file access reaches, to find a folder that holds one.
    fn page_reachable_paths(&self) -> Vec<PathBuf>;
}

// A path as compared here: with its real casing and no `..` when it exists, then without Windows'
// `\\?\` prefix, and on Windows in lower case.
fn papeliz_subscription_comparable_path(compared_path: &Path) -> PathBuf {
    let resolved_path =
        std::fs::canonicalize(compared_path).unwrap_or_else(|_| compared_path.to_path_buf());
    let resolved_path_text = resolved_path.to_string_lossy().to_string();
    let plain_path_text = match resolved_path_text.strip_prefix(r"\\?\UNC\") {
        Some(network_path_text) => format!(r"\\{network_path_text}"),
        None => resolved_path_text
            .strip_prefix(r"\\?\")
            .unwrap_or(&resolved_path_text)
            .to_string(),
    };
    if cfg!(windows) {
        PathBuf::from(plain_path_text.replace('/', "\\").to_lowercase())
    } else {
        PathBuf::from(plain_path_text)
    }
}

fn is_path_at_or_inside(inner_path: &Path, outer_path: &Path) -> bool {
    papeliz_subscription_comparable_path(inner_path)
        .starts_with(papeliz_subscription_comparable_path(outer_path))
}

// A scope pattern back to the place it names: `C:\Notes` and `C:\Notes\**` both name `C:\Notes`. A
// pattern with any other wildcard names no single place and is left out.
fn read_scope_pattern_place(scope_pattern_text: &str) -> Option<PathBuf> {
    let separator_text = std::path::MAIN_SEPARATOR.to_string();
    let place_pattern_text = scope_pattern_text
        .strip_suffix(&format!("{separator_text}**"))
        .or_else(|| scope_pattern_text.strip_suffix(&format!("{separator_text}*")))
        .unwrap_or(scope_pattern_text);
    let mut place_text = String::new();
    let place_pattern_characters: Vec<char> = place_pattern_text.chars().collect();
    let mut character_index = 0;
    while character_index < place_pattern_characters.len() {
        let pattern_character = place_pattern_characters[character_index];
        // The scope writes a literal `?`, `*`, `[` or `]` as `[?]`, `[*]`, `[[]` or `[]]`.
        if pattern_character == '['
            && character_index + 2 < place_pattern_characters.len()
            && place_pattern_characters[character_index + 2] == ']'
            && "?*[]".contains(place_pattern_characters[character_index + 1])
        {
            place_text.push(place_pattern_characters[character_index + 1]);
            character_index += 3;
            continue;
        }
        if "?*[]".contains(pattern_character) {
            return None;
        }
        place_text.push(pattern_character);
        character_index += 1;
    }
    (!place_text.is_empty()).then(|| PathBuf::from(place_text))
}

// The app's page: the fs plugin's own scope (the vaults and files the person picked, as they are now).
// The app's own folders count as reached too: the capability doesn't open them to the page, but they
// hold Papeliz's own files, so a pick there is never trusted either.
pub(crate) struct PapelizSubscriptionTauriPageFileAccess {
    fs_scope: Option<tauri::fs::Scope>,
    app_folder_paths: Vec<PathBuf>,
}

impl PapelizSubscriptionPageFileAccess for PapelizSubscriptionTauriPageFileAccess {
    fn is_path_reachable_by_page(&self, checked_path: &Path) -> bool {
        self.fs_scope
            .as_ref()
            .is_some_and(|fs_scope| fs_scope.is_allowed(checked_path))
            || self
                .app_folder_paths
                .iter()
                .any(|app_folder_path| is_path_at_or_inside(checked_path, app_folder_path))
    }

    fn page_reachable_paths(&self) -> Vec<PathBuf> {
        let mut page_reachable_paths: Vec<PathBuf> = self
            .fs_scope
            .as_ref()
            .map(|fs_scope| {
                fs_scope
                    .allowed_patterns()
                    .iter()
                    .filter_map(|scope_pattern| read_scope_pattern_place(scope_pattern.as_str()))
                    .collect()
            })
            .unwrap_or_default();
        page_reachable_paths.extend(self.app_folder_paths.iter().cloned());
        page_reachable_paths
    }
}

// No file access at all: for runners built in tests that don't look at it.
#[cfg(test)]
struct PapelizSubscriptionNoPageFileAccess;

#[cfg(test)]
impl PapelizSubscriptionPageFileAccess for PapelizSubscriptionNoPageFileAccess {
    fn is_path_reachable_by_page(&self, _checked_path: &Path) -> bool {
        false
    }
    fn page_reachable_paths(&self) -> Vec<PathBuf> {
        Vec::new()
    }
}

// A program file the page could change: the file, or the folder it sits in, is within its reach.
fn is_program_file_writable_by_page(
    page_file_access: &dyn PapelizSubscriptionPageFileAccess,
    program_file_path: &Path,
) -> bool {
    page_file_access.is_path_reachable_by_page(program_file_path)
        || program_file_path
            .parent()
            .is_some_and(|program_folder_path| {
                page_file_access.is_path_reachable_by_page(program_folder_path)
            })
}

// A profile folder the page could change: the folder or its settings file is within its reach, or the
// folder holds a place that is.
fn is_profile_folder_writable_by_page(
    page_file_access: &dyn PapelizSubscriptionPageFileAccess,
    profile_folder_path: &Path,
) -> bool {
    page_file_access.is_path_reachable_by_page(profile_folder_path)
        || page_file_access.is_path_reachable_by_page(&profile_folder_path.join("config.toml"))
        || page_file_access
            .page_reachable_paths()
            .iter()
            .any(|page_reachable_path| {
                is_path_at_or_inside(page_reachable_path, profile_folder_path)
            })
}

// A turn run's ID from the page: short, plain, and not running already.
fn is_valid_subscription_turn_run_id(subscription_turn_run_id: &str) -> bool {
    (1..=128).contains(&subscription_turn_run_id.len())
        && subscription_turn_run_id
            .chars()
            .all(|turn_run_id_character| {
                turn_run_id_character.is_ascii_alphanumeric()
                    || turn_run_id_character == '-'
                    || turn_run_id_character == '_'
            })
}

// What a check found before the program could start, carried to the status or the turn.
struct PapelizSubscriptionStartFailure {
    subscription_check_name: PapelizSubscriptionCheckName,
    subscription_check_failure_detail: String,
}

// The program found and checked, ready to start.
struct PapelizSubscriptionPreparedProgram {
    program_file_path: PathBuf,
    runner_working_folder_path: PathBuf,
    program_profile_folder_path: Option<PathBuf>,
    profile_environment_additions: Vec<(String, String)>,
}

impl PapelizSubscriptionRunner {
    pub fn new<R: Runtime>(
        app_handle: &AppHandle<R>,
        subscription_drivers: Vec<Arc<dyn PapelizSubscriptionDriver>>,
        note_tool_server_link_opener: Option<PapelizNoteToolServerLinkOpener>,
    ) -> Self {
        let app_paths = app_handle.path();
        let runner_folder_path = app_paths
            .app_local_data_dir()
            .ok()
            .map(|app_local_data_folder| {
                app_local_data_folder.join(PAPELIZ_SUBSCRIPTION_RUNNER_FOLDER_NAME)
            });
        let checks_log_file_path = app_paths
            .app_log_dir()
            .ok()
            .map(|app_log_folder| app_log_folder.join(PAPELIZ_SUBSCRIPTION_CHECKS_LOG_FILE_NAME));
        // The page reaches what the fs plugin's scope allows. The app's own folders are never trusted.
        let app_folder_paths: Vec<PathBuf> = [
            app_paths.app_config_dir(),
            app_paths.app_data_dir(),
            app_paths.app_local_data_dir(),
            app_paths.app_cache_dir(),
            app_paths.app_log_dir(),
        ]
        .into_iter()
        .filter_map(Result::ok)
        .collect();
        let page_file_access = Arc::new(PapelizSubscriptionTauriPageFileAccess {
            fs_scope: app_handle.try_fs_scope(),
            app_folder_paths,
        });
        Self::with_paths_and_page_file_access(
            subscription_drivers,
            note_tool_server_link_opener,
            runner_folder_path,
            papeliz_subscription_choice_store_for_this_system(),
            checks_log_file_path,
            app_handle.package_info().version.to_string(),
            page_file_access,
        )
    }

    // A runner for tests: its page reaches no file, and its picks are kept in memory unless a store is
    // given.
    #[cfg(test)]
    pub(crate) fn with_paths(
        subscription_drivers: Vec<Arc<dyn PapelizSubscriptionDriver>>,
        note_tool_server_link_opener: Option<PapelizNoteToolServerLinkOpener>,
        runner_folder_path: Option<PathBuf>,
        subscription_choice_store: Option<Arc<dyn PapelizSubscriptionChoiceStore>>,
        checks_log_file_path: Option<PathBuf>,
        papeliz_app_version_text: String,
    ) -> Self {
        Self::with_paths_and_page_file_access(
            subscription_drivers,
            note_tool_server_link_opener,
            runner_folder_path,
            subscription_choice_store
                .unwrap_or_else(|| Arc::new(PapelizSubscriptionMemoryChoiceStore::default())),
            checks_log_file_path,
            papeliz_app_version_text,
            Arc::new(PapelizSubscriptionNoPageFileAccess),
        )
    }

    pub(crate) fn with_paths_and_page_file_access(
        subscription_drivers: Vec<Arc<dyn PapelizSubscriptionDriver>>,
        note_tool_server_link_opener: Option<PapelizNoteToolServerLinkOpener>,
        runner_folder_path: Option<PathBuf>,
        subscription_choice_store: Arc<dyn PapelizSubscriptionChoiceStore>,
        checks_log_file_path: Option<PathBuf>,
        papeliz_app_version_text: String,
        page_file_access: Arc<dyn PapelizSubscriptionPageFileAccess>,
    ) -> Self {
        PapelizSubscriptionRunner(Arc::new(PapelizSubscriptionRunnerShared {
            subscription_drivers,
            note_tool_server_link_opener,
            runner_folder_path,
            checks_log_file_path,
            papeliz_app_version_text,
            subscription_choice_store,
            page_file_access,
            latest_check_results: Mutex::new(HashMap::new()),
            running_subscription_turns: Mutex::new(HashMap::new()),
            note_tool_call_turn_run_ids: Mutex::new(HashMap::new()),
            checks_log_file: Mutex::new(None),
        }))
    }

    fn subscription_driver(
        &self,
        subscription_program_id: PapelizSubscriptionProgramId,
    ) -> Option<Arc<dyn PapelizSubscriptionDriver>> {
        self.0
            .subscription_drivers
            .iter()
            .find(|subscription_driver| {
                subscription_driver.subscription_program_id() == subscription_program_id
            })
            .cloned()
    }

    // One line for one check: when, which program, which check, the outcome, and for the version check
    // the version. Nothing else, so no note text, prompt or personal path reaches the log.
    fn log_subscription_check(
        &self,
        subscription_program_id: PapelizSubscriptionProgramId,
        subscription_check_result: &PapelizSubscriptionCheckResult,
        program_version_text: Option<&str>,
    ) {
        let logged_at_seconds = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|time_since_1970| time_since_1970.as_secs())
            .unwrap_or(0);
        let check_outcome_text = match subscription_check_result.subscription_check_outcome {
            PapelizSubscriptionCheckOutcome::Passed => "passed",
            PapelizSubscriptionCheckOutcome::Failed => "failed",
            PapelizSubscriptionCheckOutcome::NotRun => "not-run",
        };
        let mut check_log_line = format!(
            "{logged_at_seconds} {} {} {check_outcome_text}",
            subscription_program_id.subscription_program_id_text(),
            subscription_check_result
                .subscription_check_name
                .subscription_check_name_text()
        );
        if let Some(program_version_text) = program_version_text.filter(|program_version_text| {
            program_version_text.chars().all(|version_character| {
                version_character.is_ascii_alphanumeric() || ".-+".contains(version_character)
            })
        }) {
            check_log_line.push(' ');
            check_log_line.push_str(program_version_text);
        }
        eprintln!("papeliz subscription check: {check_log_line}");
        let Some(checks_log_file_path) = &self.0.checks_log_file_path else {
            return;
        };
        if let Ok(mut checks_log_file) = self.0.checks_log_file.lock() {
            if checks_log_file.is_none() {
                if let Some(checks_log_folder_path) = checks_log_file_path.parent() {
                    let _ = std::fs::create_dir_all(checks_log_folder_path);
                }
                *checks_log_file = std::fs::File::create(checks_log_file_path).ok();
            }
            if let Some(checks_log_file) = checks_log_file.as_mut() {
                let _ = writeln!(checks_log_file, "{check_log_line}");
            }
        }
    }

    fn record_subscription_check(
        &self,
        subscription_program_id: PapelizSubscriptionProgramId,
        subscription_check_result: PapelizSubscriptionCheckResult,
        program_version_text: Option<&str>,
    ) {
        self.log_subscription_check(
            subscription_program_id,
            &subscription_check_result,
            program_version_text,
        );
        if let Ok(mut latest_check_results) = self.0.latest_check_results.lock() {
            latest_check_results
                .entry(subscription_program_id)
                .or_default()
                .insert(
                    subscription_check_result.subscription_check_name,
                    subscription_check_result,
                );
        }
    }

    fn latest_subscription_check_results(
        &self,
        subscription_program_id: PapelizSubscriptionProgramId,
    ) -> Vec<PapelizSubscriptionCheckResult> {
        let latest_check_results = self.0.latest_check_results.lock().ok();
        PapelizSubscriptionCheckName::ALL_IN_ORDER
            .iter()
            .map(|subscription_check_name| {
                latest_check_results
                    .as_ref()
                    .and_then(|latest_check_results| {
                        latest_check_results.get(&subscription_program_id)
                    })
                    .and_then(|program_check_results| {
                        program_check_results.get(subscription_check_name)
                    })
                    .cloned()
                    .unwrap_or_else(|| {
                        subscription_check_result(
                            *subscription_check_name,
                            PapelizSubscriptionCheckOutcome::NotRun,
                            "",
                        )
                    })
            })
            .collect()
    }

    // The program's file: the location picked with Choose Location when the settings name one (only a
    // path the runner's own dialog gave back), otherwise the first on the PATH.
    fn find_subscription_program(
        &self,
        subscription_driver: &dyn PapelizSubscriptionDriver,
        subscription_program_settings: &PapelizSubscriptionProgramSettings,
    ) -> Result<PathBuf, String> {
        let subscription_program_id = subscription_driver.subscription_program_id();
        let program_name = subscription_program_name(subscription_program_id);
        let program_file_stem = subscription_driver.program_file_stem();
        if let Some(chosen_program_file_path) = subscription_program_settings
            .chosen_program_file_path
            .as_deref()
            .filter(|chosen_program_file_path| !chosen_program_file_path.trim().is_empty())
        {
            // Before anything else: a file the page could change is never started, picked or not.
            if is_program_file_writable_by_page(
                self.0.page_file_access.as_ref(),
                Path::new(chosen_program_file_path),
            ) {
                return Err(format!(
                    "{program_name}'s chosen location is inside a vault, where a script in a note could change it. Choose a location outside your vaults in Advanced."
                ));
            }
            let remembered_chosen_program_file_path =
                self.0.subscription_choice_store.read_chosen_path(
                    subscription_program_id,
                    PapelizSubscriptionChoiceKind::ProgramFile,
                );
            let is_remembered_choice = remembered_chosen_program_file_path.as_deref().is_some_and(
                |remembered_chosen_program_file_path| {
                    papeliz_subscription_path_key(remembered_chosen_program_file_path)
                        == papeliz_subscription_path_key(Path::new(chosen_program_file_path))
                },
            );
            if !is_remembered_choice {
                return Err(format!("Choose {program_name}'s location again in Advanced, so Papeliz knows it's the file you picked."));
            }
            let chosen_program_file_path = PathBuf::from(chosen_program_file_path);
            if !is_papeliz_subscription_program_file(&chosen_program_file_path, program_file_stem) {
                return Err(format!(
                    "{program_name} isn't at the chosen location any more: {}.",
                    chosen_program_file_path.display()
                ));
            }
            return Ok(chosen_program_file_path);
        }
        let found_program_file_path = find_papeliz_subscription_program_in_folders(&papeliz_subscription_program_search_folder_paths(), program_file_stem).ok_or_else(|| {
            format!("{program_name} isn't installed, or isn't on the PATH. Install it from its maker, or choose its location in Advanced.")
        })?;
        if is_program_file_writable_by_page(
            self.0.page_file_access.as_ref(),
            &found_program_file_path,
        ) {
            return Err(format!(
                "{program_name} on the PATH is inside a vault, where a script in a note could change it. Choose a location outside your vaults in Advanced."
            ));
        }
        Ok(found_program_file_path)
    }

    // The profile folder for this start: none when the settings name none; otherwise only the folder
    // the runner's own dialog gave back for this program, and only while it is there. A folder the page
    // names by itself is refused, since the program would load whatever settings are in it.
    fn resolve_subscription_program_profile_folder(
        &self,
        subscription_program_id: PapelizSubscriptionProgramId,
        subscription_program_settings: &PapelizSubscriptionProgramSettings,
    ) -> Result<Option<PathBuf>, String> {
        let program_name = subscription_program_name(subscription_program_id);
        let Some(named_profile_folder_path) = subscription_program_settings
            .program_profile_folder_path
            .as_deref()
            .filter(|named_profile_folder_path| !named_profile_folder_path.trim().is_empty())
        else {
            return Ok(None);
        };
        // Before anything else: a folder the page could change is never used, picked or not.
        if is_profile_folder_writable_by_page(
            self.0.page_file_access.as_ref(),
            Path::new(named_profile_folder_path),
        ) {
            return Err(format!(
                "The profile folder for {program_name} is inside a vault or holds one, where a script in a note could change it. Choose a folder outside your vaults in Advanced."
            ));
        }
        let remembered_profile_folder_path = self.0.subscription_choice_store.read_chosen_path(
            subscription_program_id,
            PapelizSubscriptionChoiceKind::ProfileFolder,
        );
        let is_remembered_choice = remembered_profile_folder_path.as_deref().is_some_and(
            |remembered_profile_folder_path| {
                papeliz_subscription_path_key(remembered_profile_folder_path)
                    == papeliz_subscription_path_key(Path::new(named_profile_folder_path))
            },
        );
        if !is_remembered_choice {
            return Err(format!(
                "Choose the profile folder for {program_name} again in Advanced, so Papeliz knows it's the folder you picked."
            ));
        }
        let program_profile_folder_path = PathBuf::from(named_profile_folder_path);
        if !program_profile_folder_path.is_absolute() || !program_profile_folder_path.is_dir() {
            return Err(format!(
                "The profile folder for {program_name} isn't there: {}.",
                program_profile_folder_path.display()
            ));
        }
        Ok(Some(program_profile_folder_path))
    }

    // The Program and Version checks and the runner's folder, each recorded. Ok when the program may start.
    fn prepare_subscription_program(
        &self,
        subscription_driver: &dyn PapelizSubscriptionDriver,
        subscription_program_settings: &PapelizSubscriptionProgramSettings,
        program_status: Option<&mut PapelizSubscriptionProgramStatus>,
    ) -> Result<PapelizSubscriptionPreparedProgram, PapelizSubscriptionStartFailure> {
        let subscription_program_id = subscription_driver.subscription_program_id();
        let program_name = subscription_program_name(subscription_program_id);
        let mut program_status = program_status;

        let program_file_path = match self
            .find_subscription_program(subscription_driver, subscription_program_settings)
        {
            Ok(program_file_path) => {
                self.record_subscription_check(
                    subscription_program_id,
                    subscription_check_result(
                        PapelizSubscriptionCheckName::FindProgram,
                        PapelizSubscriptionCheckOutcome::Passed,
                        program_file_path.to_string_lossy(),
                    ),
                    None,
                );
                if let Some(program_status) = program_status.as_deref_mut() {
                    program_status.found_program_file_path =
                        Some(program_file_path.to_string_lossy().into_owned());
                }
                program_file_path
            }
            Err(find_program_failure_detail) => {
                self.record_subscription_check(
                    subscription_program_id,
                    subscription_check_result(
                        PapelizSubscriptionCheckName::FindProgram,
                        PapelizSubscriptionCheckOutcome::Failed,
                        &find_program_failure_detail,
                    ),
                    None,
                );
                return Err(PapelizSubscriptionStartFailure {
                    subscription_check_name: PapelizSubscriptionCheckName::FindProgram,
                    subscription_check_failure_detail: find_program_failure_detail,
                });
            }
        };

        let runner_working_folder_path = match &self.0.runner_folder_path {
            Some(runner_folder_path) => {
                runner_folder_path.join(subscription_program_id.subscription_program_id_text())
            }
            None => {
                return Err(PapelizSubscriptionStartFailure {
                    subscription_check_name: PapelizSubscriptionCheckName::Start,
                    subscription_check_failure_detail: "Papeliz couldn't find its own data folder."
                        .to_string(),
                })
            }
        };
        let program_profile_folder_path = match self.resolve_subscription_program_profile_folder(
            subscription_program_id,
            subscription_program_settings,
        ) {
            Ok(program_profile_folder_path) => program_profile_folder_path,
            Err(profile_failure_detail) => {
                self.record_subscription_check(
                    subscription_program_id,
                    subscription_check_result(
                        PapelizSubscriptionCheckName::Start,
                        PapelizSubscriptionCheckOutcome::Failed,
                        &profile_failure_detail,
                    ),
                    None,
                );
                return Err(PapelizSubscriptionStartFailure {
                    subscription_check_name: PapelizSubscriptionCheckName::Start,
                    subscription_check_failure_detail: profile_failure_detail,
                });
            }
        };
        let profile_environment_additions = program_profile_folder_path
            .as_deref()
            .map(|program_profile_folder_path| {
                subscription_driver
                    .profile_folder_environment_additions(program_profile_folder_path)
            })
            .unwrap_or_default();

        // The folder is made and checked before any program command, so even the version check runs
        // where no project file can be read.
        if let Err(runner_folder_failure_detail) =
            prepare_papeliz_subscription_runner_folder(&runner_working_folder_path, program_name)
        {
            self.record_subscription_check(
                subscription_program_id,
                subscription_check_result(
                    PapelizSubscriptionCheckName::Start,
                    PapelizSubscriptionCheckOutcome::Failed,
                    &runner_folder_failure_detail,
                ),
                None,
            );
            return Err(PapelizSubscriptionStartFailure {
                subscription_check_name: PapelizSubscriptionCheckName::Start,
                subscription_check_failure_detail: runner_folder_failure_detail,
            });
        }

        let version_command_output = run_papeliz_subscription_program_command(
            &program_file_path,
            &subscription_driver.version_command_arguments(),
            &profile_environment_additions,
            &runner_working_folder_path,
            PAPELIZ_SUBSCRIPTION_PROGRAM_COMMAND_TIME_LIMIT,
        );
        let program_version_numbers =
            version_command_output
                .as_ref()
                .ok()
                .and_then(|version_command_output| {
                    subscription_driver.read_program_version(version_command_output)
                });
        let program_version_text = program_version_numbers.map(|program_version_numbers| {
            format!(
                "{}.{}.{}",
                program_version_numbers.major_version_number,
                program_version_numbers.minor_version_number,
                program_version_numbers.patch_version_number
            )
        });
        let is_program_version_supported =
            program_version_numbers.is_some_and(|program_version_numbers| {
                subscription_driver
                    .supported_version_range()
                    .includes_program_version(program_version_numbers)
            });
        if let Some(program_status) = program_status {
            program_status.program_version = program_version_text.clone();
            program_status.program_version_supported = is_program_version_supported;
        }
        if !is_program_version_supported {
            let version_failure_detail = match (&version_command_output, &program_version_text) {
                (Err(version_command_error), _) => {
                    format!("{program_name} didn't say its version: {version_command_error}")
                }
                (Ok(_), None) => format!("Papeliz couldn't read {program_name}'s version."),
                (Ok(_), Some(program_version_text)) => {
                    format!("This version of {program_name} ({program_version_text}) isn't supported yet.")
                }
            };
            self.record_subscription_check(
                subscription_program_id,
                subscription_check_result(
                    PapelizSubscriptionCheckName::Version,
                    PapelizSubscriptionCheckOutcome::Failed,
                    &version_failure_detail,
                ),
                program_version_text.as_deref(),
            );
            return Err(PapelizSubscriptionStartFailure {
                subscription_check_name: PapelizSubscriptionCheckName::Version,
                subscription_check_failure_detail: version_failure_detail,
            });
        }
        self.record_subscription_check(
            subscription_program_id,
            subscription_check_result(
                PapelizSubscriptionCheckName::Version,
                PapelizSubscriptionCheckOutcome::Passed,
                program_version_text.clone().unwrap_or_default(),
            ),
            program_version_text.as_deref(),
        );

        Ok(PapelizSubscriptionPreparedProgram {
            program_file_path,
            runner_working_folder_path,
            program_profile_folder_path,
            profile_environment_additions,
        })
    }

    // The person's own tool servers to turn off, for the drivers that need them (Codex). An Err fails
    // tools-off: a program never starts with them on.
    fn read_own_tool_server_names(
        &self,
        subscription_driver: &dyn PapelizSubscriptionDriver,
        prepared_program: &PapelizSubscriptionPreparedProgram,
    ) -> Result<Vec<String>, String> {
        let Some(own_tool_server_names_command_arguments) =
            subscription_driver.own_tool_server_names_command_arguments()
        else {
            return Ok(Vec::new());
        };
        let program_name = subscription_program_name(subscription_driver.subscription_program_id());
        let own_tool_server_names_output = run_papeliz_subscription_program_command(
            &prepared_program.program_file_path,
            &own_tool_server_names_command_arguments,
            &prepared_program.profile_environment_additions,
            &prepared_program.runner_working_folder_path,
            PAPELIZ_SUBSCRIPTION_PROGRAM_COMMAND_TIME_LIMIT,
        )
        .map_err(|command_error| format!("Papeliz couldn't list your own {program_name} tool servers to turn them off: {command_error}"))?;
        if own_tool_server_names_output.program_command_exit_code != Some(0) {
            return Err(format!(
                "Papeliz couldn't list your own {program_name} tool servers to turn them off."
            ));
        }
        subscription_driver.read_own_tool_server_names(&own_tool_server_names_output)
    }

    // Starts the program for one connection and runs it to its end.
    #[allow(clippy::too_many_arguments)]
    fn run_subscription_connection(
        &self,
        subscription_driver: &dyn PapelizSubscriptionDriver,
        prepared_program: &PapelizSubscriptionPreparedProgram,
        launch_context: &PapelizSubscriptionLaunchContext,
        subscription_connection_purpose: PapelizSubscriptionConnectionPurpose,
        connection_input_sender: Sender<PapelizSubscriptionConnectionInput>,
        connection_inputs: &Receiver<PapelizSubscriptionConnectionInput>,
        answer_time_limit: Duration,
        context_window_token_count_override: Option<u64>,
        send_turn_event: &dyn Fn(PapelizSubscriptionTurnEvent),
    ) -> Result<(PapelizSubscriptionConnectionRecord, Option<i32>), String> {
        let is_turn_connection = matches!(
            subscription_connection_purpose,
            PapelizSubscriptionConnectionPurpose::Turn(_)
        );
        let program_launch = subscription_driver.program_launch(launch_context);
        let (program_output_sender, program_output_receiver) =
            std::sync::mpsc::channel::<PapelizSubscriptionProgramOutputEvent>();
        // Lines from the program join the connection's other inputs, in order.
        std::thread::spawn(move || {
            while let Ok(program_output_event) = program_output_receiver.recv() {
                let (connection_input, should_stop_forwarding) = match program_output_event {
                    PapelizSubscriptionProgramOutputEvent::LineReceived(program_output_line) => (
                        PapelizSubscriptionConnectionInput::ProgramLine(program_output_line),
                        false,
                    ),
                    PapelizSubscriptionProgramOutputEvent::ReadFailed(
                        output_read_failure_detail,
                    ) => (
                        PapelizSubscriptionConnectionInput::ProgramOutputReadFailed(
                            output_read_failure_detail,
                        ),
                        true,
                    ),
                    PapelizSubscriptionProgramOutputEvent::StreamEnded => {
                        (PapelizSubscriptionConnectionInput::ProgramOutputEnded, true)
                    }
                };
                if connection_input_sender.send(connection_input).is_err() || should_stop_forwarding
                {
                    return;
                }
            }
        });
        let mut program_process =
            PapelizSubscriptionProgramProcess::start_papeliz_subscription_program(
                &prepared_program.program_file_path,
                &program_launch.program_launch_arguments,
                &program_launch.program_environment_additions,
                &prepared_program.runner_working_folder_path,
                program_output_sender,
            )?;
        let mut protocol_session = subscription_driver.open_protocol_session(
            PapelizSubscriptionProtocolSessionContext {
                runner_working_folder_path: prepared_program.runner_working_folder_path.clone(),
                papeliz_app_version_text: self.0.papeliz_app_version_text.clone(),
                note_tool_server_launch: launch_context.note_tool_server_launch.clone(),
            },
            subscription_connection_purpose,
        );
        let connection_record = drive_papeliz_subscription_connection(
            protocol_session.as_mut(),
            &mut program_process,
            connection_inputs,
            is_turn_connection,
            answer_time_limit,
            context_window_token_count_override,
            send_turn_event,
        );
        let program_exit_code =
            program_process.stop_papeliz_subscription_program(PAPELIZ_SUBSCRIPTION_EXIT_WAIT_TIME);
        Ok((connection_record, program_exit_code))
    }

    // The Settings status card and its Checks: find-program, version, sign-in, and for a program whose
    // sign-in is read over its protocol, start and tools-off too. Never fails.
    pub fn read_subscription_program_status(
        &self,
        subscription_program_id: PapelizSubscriptionProgramId,
        subscription_program_settings: &PapelizSubscriptionProgramSettings,
    ) -> PapelizSubscriptionProgramStatus {
        let mut program_status = PapelizSubscriptionProgramStatus {
            subscription_program_id,
            found_program_file_path: None,
            program_version: None,
            program_version_supported: false,
            sign_in_state: PapelizSubscriptionSignInStateKind::Unknown,
            signed_in_plan_name: None,
            sign_in_command_text: String::new(),
            update_command_text: String::new(),
            subscription_check_results: Vec::new(),
        };
        let Some(subscription_driver) = self.subscription_driver(subscription_program_id) else {
            program_status.subscription_check_results = PapelizSubscriptionCheckName::ALL_IN_ORDER
                .iter()
                .map(|subscription_check_name| {
                    subscription_check_result(
                        *subscription_check_name,
                        PapelizSubscriptionCheckOutcome::NotRun,
                        "This program isn't supported yet.",
                    )
                })
                .collect();
            return program_status;
        };
        program_status.sign_in_command_text = subscription_driver.sign_in_command_text();
        program_status.update_command_text = subscription_driver.update_command_text();
        let program_name = subscription_program_name(subscription_program_id);

        // A sign-in check that can't run says why, beside the check that stopped it.
        let record_sign_in_not_run = |not_run_detail: String| {
            self.record_subscription_check(
                subscription_program_id,
                subscription_check_result(
                    PapelizSubscriptionCheckName::SignIn,
                    PapelizSubscriptionCheckOutcome::NotRun,
                    not_run_detail,
                ),
                None,
            );
        };

        match self.prepare_subscription_program(
            subscription_driver.as_ref(),
            subscription_program_settings,
            Some(&mut program_status),
        ) {
            Err(start_failure) => {
                let blocked_check_name = start_failure
                    .subscription_check_name
                    .subscription_check_name_text();
                record_sign_in_not_run(format!("Waits for the {blocked_check_name} check."));
            }
            Ok(prepared_program) => match subscription_driver.sign_in_check() {
                PapelizSubscriptionSignInCheck::ProgramCommand {
                    sign_in_command_arguments,
                } => {
                    let sign_in_command_output = run_papeliz_subscription_program_command(
                        &prepared_program.program_file_path,
                        &sign_in_command_arguments,
                        &prepared_program.profile_environment_additions,
                        &prepared_program.runner_working_folder_path,
                        PAPELIZ_SUBSCRIPTION_PROGRAM_COMMAND_TIME_LIMIT,
                    );
                    let sign_in_state = match &sign_in_command_output {
                        Ok(sign_in_command_output) => {
                            subscription_driver.read_sign_in_command_output(sign_in_command_output)
                        }
                        Err(_) => PapelizSubscriptionSignInState::Unknown,
                    };
                    self.record_sign_in_state(
                        subscription_driver.as_ref(),
                        &sign_in_state,
                        &mut program_status,
                    );
                }
                PapelizSubscriptionSignInCheck::ProtocolMessages => {
                    let own_tool_server_names = match self
                        .read_own_tool_server_names(subscription_driver.as_ref(), &prepared_program)
                    {
                        Ok(own_tool_server_names) => own_tool_server_names,
                        Err(own_tool_servers_failure_detail) => {
                            self.record_subscription_check(
                                subscription_program_id,
                                subscription_check_result(
                                    PapelizSubscriptionCheckName::ToolsOff,
                                    PapelizSubscriptionCheckOutcome::Failed,
                                    own_tool_servers_failure_detail,
                                ),
                                None,
                            );
                            record_sign_in_not_run("Waits for the tools-off check.".to_string());
                            program_status.subscription_check_results =
                                self.latest_subscription_check_results(subscription_program_id);
                            return program_status;
                        }
                    };
                    let launch_context = PapelizSubscriptionLaunchContext {
                        runner_working_folder_path: prepared_program
                            .runner_working_folder_path
                            .clone(),
                        program_profile_folder_path: prepared_program
                            .program_profile_folder_path
                            .clone(),
                        note_tool_server_launch: None,
                        own_tool_server_names_to_turn_off: own_tool_server_names,
                    };
                    let (connection_input_sender, connection_inputs) = std::sync::mpsc::channel();
                    let connection_outcome = self.run_subscription_connection(
                        subscription_driver.as_ref(),
                        &prepared_program,
                        &launch_context,
                        PapelizSubscriptionConnectionPurpose::SignInCheck,
                        connection_input_sender,
                        &connection_inputs,
                        PAPELIZ_SUBSCRIPTION_SIGN_IN_CHECK_TIME_LIMIT,
                        None,
                        &|_ignored_turn_event| {},
                    );
                    match connection_outcome {
                        Err(start_error) => {
                            self.record_subscription_check(
                                subscription_program_id,
                                subscription_check_result(
                                    PapelizSubscriptionCheckName::Start,
                                    PapelizSubscriptionCheckOutcome::Failed,
                                    format!("{program_name} didn't start: {start_error}"),
                                ),
                                None,
                            );
                            record_sign_in_not_run("Waits for the start check.".to_string());
                        }
                        Ok((connection_record, program_exit_code)) => {
                            self.record_connection_start_and_tools_off(
                                subscription_driver.as_ref(),
                                &connection_record,
                                program_exit_code,
                            );
                            match &connection_record.sign_in_state {
                                Some(sign_in_state) => self.record_sign_in_state(
                                    subscription_driver.as_ref(),
                                    sign_in_state,
                                    &mut program_status,
                                ),
                                None => record_sign_in_not_run(format!(
                                    "{program_name} didn't answer the sign-in question."
                                )),
                            }
                        }
                    }
                }
            },
        }
        program_status.subscription_check_results =
            self.latest_subscription_check_results(subscription_program_id);
        program_status
    }

    fn record_sign_in_state(
        &self,
        subscription_driver: &dyn PapelizSubscriptionDriver,
        sign_in_state: &PapelizSubscriptionSignInState,
        program_status: &mut PapelizSubscriptionProgramStatus,
    ) {
        let subscription_program_id = subscription_driver.subscription_program_id();
        let program_name = subscription_program_name(subscription_program_id);
        let sign_in_check = match sign_in_state {
            PapelizSubscriptionSignInState::SignedIn {
                signed_in_plan_name,
            } => {
                program_status.sign_in_state = PapelizSubscriptionSignInStateKind::SignedIn;
                program_status.signed_in_plan_name = signed_in_plan_name.clone();
                subscription_check_result(
                    PapelizSubscriptionCheckName::SignIn,
                    PapelizSubscriptionCheckOutcome::Passed,
                    signed_in_plan_name.clone().unwrap_or_default(),
                )
            }
            PapelizSubscriptionSignInState::NotSignedIn => {
                program_status.sign_in_state = PapelizSubscriptionSignInStateKind::NotSignedIn;
                subscription_check_result(
                    PapelizSubscriptionCheckName::SignIn,
                    PapelizSubscriptionCheckOutcome::Failed,
                    format!(
                        "No one is signed in to {program_name}. Sign in with {}.",
                        subscription_driver.sign_in_command_text()
                    ),
                )
            }
            PapelizSubscriptionSignInState::Unknown => {
                program_status.sign_in_state = PapelizSubscriptionSignInStateKind::Unknown;
                subscription_check_result(
                    PapelizSubscriptionCheckName::SignIn,
                    PapelizSubscriptionCheckOutcome::NotRun,
                    format!("{program_name} didn't say whether someone is signed in."),
                )
            }
        };
        self.record_subscription_check(subscription_program_id, sign_in_check, None);
    }

    fn record_connection_start_and_tools_off(
        &self,
        subscription_driver: &dyn PapelizSubscriptionDriver,
        connection_record: &PapelizSubscriptionConnectionRecord,
        program_exit_code: Option<i32>,
    ) {
        let subscription_program_id = subscription_driver.subscription_program_id();
        let program_name = subscription_program_name(subscription_program_id);
        let start_check = if connection_record.has_program_answered {
            subscription_check_result(
                PapelizSubscriptionCheckName::Start,
                PapelizSubscriptionCheckOutcome::Passed,
                "",
            )
        } else {
            let start_failure_detail = connection_record
                .program_output_read_failure_detail
                .as_deref()
                .map(|output_read_failure_detail| {
                    format!("{program_name} sent unusable output: {output_read_failure_detail}")
                })
                .or_else(|| {
                    subscription_driver
                        .read_program_exit(program_exit_code)
                        .filter(|exit_failure| {
                            exit_failure.subscription_check_name
                                == PapelizSubscriptionCheckName::Start
                        })
                        .map(|exit_failure| exit_failure.subscription_check_failure_detail)
                })
                .unwrap_or_else(|| match program_exit_code {
                    Some(program_exit_code) => format!("{program_name} stopped before it answered (exit code {program_exit_code})."),
                    None => format!("{program_name} didn't answer."),
                });
            subscription_check_result(
                PapelizSubscriptionCheckName::Start,
                PapelizSubscriptionCheckOutcome::Failed,
                start_failure_detail,
            )
        };
        self.record_subscription_check(subscription_program_id, start_check, None);
        if let Some((tools_off_check_passed, tools_off_check_detail)) =
            &connection_record.tools_off_check
        {
            let tools_off_outcome = if *tools_off_check_passed {
                PapelizSubscriptionCheckOutcome::Passed
            } else {
                PapelizSubscriptionCheckOutcome::Failed
            };
            self.record_subscription_check(
                subscription_program_id,
                subscription_check_result(
                    PapelizSubscriptionCheckName::ToolsOff,
                    tools_off_outcome,
                    tools_off_check_detail.clone(),
                ),
                None,
            );
        }
    }

    // One turn, from the first check to the last event. Every outcome reaches the page as an event.
    fn run_subscription_turn(
        &self,
        subscription_turn_run_id: &str,
        subscription_turn_request: PapelizSubscriptionTurnRequest,
        assistant_mode: Option<String>,
        running_subscription_turn: &Arc<PapelizRunningSubscriptionTurn>,
        connection_inputs: &Receiver<PapelizSubscriptionConnectionInput>,
        send_turn_event: &dyn Fn(PapelizSubscriptionTurnEvent),
    ) {
        let subscription_program_id = subscription_turn_request.subscription_program_id;
        let program_name = subscription_program_name(subscription_program_id);
        let send_turn_failed = |subscription_check_name: PapelizSubscriptionCheckName,
                                turn_failure_detail: String| {
            send_turn_event(PapelizSubscriptionTurnEvent::TurnFailed {
                subscription_check_name,
                turn_failure_detail,
            });
        };
        let parsed_assistant_mode = match PapelizSubscriptionAssistantMode::from_optional_mode_text(
            assistant_mode.as_deref(),
        ) {
            Ok(parsed_assistant_mode) => parsed_assistant_mode,
            Err(assistant_mode_error) => {
                self.record_subscription_check(
                    subscription_program_id,
                    subscription_check_result(
                        PapelizSubscriptionCheckName::Start,
                        PapelizSubscriptionCheckOutcome::Failed,
                        &assistant_mode_error,
                    ),
                    None,
                );
                send_turn_failed(PapelizSubscriptionCheckName::Start, assistant_mode_error);
                return;
            }
        };
        if parsed_assistant_mode.is_some() {
            if let Err(note_tool_definition_error) =
                convert_papeliz_note_tool_definitions_to_mcp_tools_for_mode(
                    &subscription_turn_request.note_tool_definitions_json,
                    parsed_assistant_mode,
                )
            {
                let start_failure_detail =
                    format!("Papeliz's note tools couldn't start: {note_tool_definition_error}");
                self.record_subscription_check(
                    subscription_program_id,
                    subscription_check_result(
                        PapelizSubscriptionCheckName::Start,
                        PapelizSubscriptionCheckOutcome::Failed,
                        &start_failure_detail,
                    ),
                    None,
                );
                send_turn_failed(PapelizSubscriptionCheckName::Start, start_failure_detail);
                return;
            }
        }
        let Some(subscription_driver) = self.subscription_driver(subscription_program_id) else {
            send_turn_failed(
                PapelizSubscriptionCheckName::Start,
                format!("{program_name} isn't supported yet in this version of Papeliz."),
            );
            return;
        };
        let subscription_program_settings = subscription_turn_request
            .subscription_program_settings
            .clone();
        let prepared_program = match self.prepare_subscription_program(
            subscription_driver.as_ref(),
            &subscription_program_settings,
            None,
        ) {
            Ok(prepared_program) => prepared_program,
            Err(start_failure) => {
                send_turn_failed(
                    start_failure.subscription_check_name,
                    start_failure.subscription_check_failure_detail,
                );
                return;
            }
        };
        let own_tool_server_names = match self
            .read_own_tool_server_names(subscription_driver.as_ref(), &prepared_program)
        {
            Ok(own_tool_server_names) => own_tool_server_names,
            Err(own_tool_servers_failure_detail) => {
                self.record_subscription_check(
                    subscription_program_id,
                    subscription_check_result(
                        PapelizSubscriptionCheckName::ToolsOff,
                        PapelizSubscriptionCheckOutcome::Failed,
                        &own_tool_servers_failure_detail,
                    ),
                    None,
                );
                send_turn_failed(
                    PapelizSubscriptionCheckName::ToolsOff,
                    own_tool_servers_failure_detail,
                );
                return;
            }
        };

        // The note tool server's link for this turn, when the note tool server is built in.
        let note_tool_server_link: Option<Arc<dyn PapelizNoteToolServerLink>> = match self
            .0
            .note_tool_server_link_opener
        {
            None => None,
            Some(open_note_tool_server_link) => {
                if let Err(note_tool_link_error) =
                    convert_papeliz_note_tool_definitions_to_mcp_tools_for_mode(
                        &subscription_turn_request.note_tool_definitions_json,
                        parsed_assistant_mode,
                    )
                {
                    let start_failure_detail =
                        format!("Papeliz's note tools couldn't start: {note_tool_link_error}");
                    self.record_subscription_check(
                        subscription_program_id,
                        subscription_check_result(
                            PapelizSubscriptionCheckName::Start,
                            PapelizSubscriptionCheckOutcome::Failed,
                            &start_failure_detail,
                        ),
                        None,
                    );
                    send_turn_failed(PapelizSubscriptionCheckName::Start, start_failure_detail);
                    return;
                }
                let note_tool_call_runner = self.clone();
                let note_tool_call_turn_run_id = subscription_turn_run_id.to_string();
                let note_tool_call_running_turn = Arc::clone(running_subscription_turn);
                let note_tool_call_input_sender =
                    running_subscription_turn.connection_input_sender.clone();
                let on_note_tool_call =
                    Box::new(move |note_tool_call: PapelizNoteToolCallFromServer| {
                        if !is_note_tool_allowed_in_assistant_mode(
                            &note_tool_call.note_tool_name,
                            parsed_assistant_mode,
                        ) {
                            if let Ok(running_note_tool_server_link) =
                                note_tool_call_running_turn.note_tool_server_link.lock()
                            {
                                if let Some(running_note_tool_server_link) =
                                    running_note_tool_server_link.as_ref()
                                {
                                    let _ = running_note_tool_server_link.answer_note_tool_call(
                                        &note_tool_call.note_tool_call_id,
                                        r#"{"error":"Changes are made in Write mode only."}"#,
                                        false,
                                    );
                                }
                            }
                            return;
                        }
                        if let Ok(mut note_tool_call_turn_run_ids) =
                            note_tool_call_runner.0.note_tool_call_turn_run_ids.lock()
                        {
                            note_tool_call_turn_run_ids.insert(
                                note_tool_call.note_tool_call_id.clone(),
                                note_tool_call_turn_run_id.clone(),
                            );
                        }
                        let _ = note_tool_call_input_sender.send(
                            PapelizSubscriptionConnectionInput::NoteToolCallArrived(note_tool_call),
                        );
                    });
                let note_tool_server_link_request = PapelizNoteToolServerLinkRequest {
                    subscription_program_id,
                    papeliz_chat_session_id: subscription_turn_request
                        .papeliz_chat_session_id
                        .clone(),
                    note_tool_definitions_json: subscription_turn_request
                        .note_tool_definitions_json
                        .clone(),
                };
                match open_note_tool_server_link(note_tool_server_link_request, on_note_tool_call) {
                    Ok(note_tool_server_link) => Some(Arc::from(note_tool_server_link)),
                    Err(note_tool_link_error) => {
                        let start_failure_detail =
                            format!("Papeliz's note tools couldn't start: {note_tool_link_error}");
                        self.record_subscription_check(
                            subscription_program_id,
                            subscription_check_result(
                                PapelizSubscriptionCheckName::Start,
                                PapelizSubscriptionCheckOutcome::Failed,
                                &start_failure_detail,
                            ),
                            None,
                        );
                        send_turn_failed(PapelizSubscriptionCheckName::Start, start_failure_detail);
                        return;
                    }
                }
            }
        };
        if let Ok(mut running_note_tool_server_link) =
            running_subscription_turn.note_tool_server_link.lock()
        {
            *running_note_tool_server_link = note_tool_server_link.clone();
        }

        let launch_context = PapelizSubscriptionLaunchContext {
            runner_working_folder_path: prepared_program.runner_working_folder_path.clone(),
            program_profile_folder_path: prepared_program.program_profile_folder_path.clone(),
            note_tool_server_launch: note_tool_server_link
                .as_ref()
                .map(|note_tool_server_link| note_tool_server_link.note_tool_server_launch()),
            own_tool_server_names_to_turn_off: own_tool_server_names,
        };
        let answer_time_limit = Duration::from_secs(
            subscription_program_settings
                .answer_time_limit_seconds
                .filter(|answer_time_limit_seconds| *answer_time_limit_seconds > 0)
                .unwrap_or(PAPELIZ_SUBSCRIPTION_DEFAULT_ANSWER_TIME_LIMIT_SECONDS),
        );
        let context_window_token_count_override = subscription_program_settings
            .context_window_token_count_override
            .filter(|context_window_token_count| *context_window_token_count > 0);
        let connection_outcome = self.run_subscription_connection(
            subscription_driver.as_ref(),
            &prepared_program,
            &launch_context,
            PapelizSubscriptionConnectionPurpose::Turn(Box::new(subscription_turn_request)),
            running_subscription_turn.connection_input_sender.clone(),
            connection_inputs,
            answer_time_limit,
            context_window_token_count_override,
            send_turn_event,
        );
        if let Some(note_tool_server_link) = &note_tool_server_link {
            note_tool_server_link.close_note_tool_server_link();
        }

        let (connection_record, program_exit_code) = match connection_outcome {
            Ok(connection_outcome) => connection_outcome,
            Err(start_error) => {
                let start_failure_detail = format!("{program_name} didn't start: {start_error}");
                self.record_subscription_check(
                    subscription_program_id,
                    subscription_check_result(
                        PapelizSubscriptionCheckName::Start,
                        PapelizSubscriptionCheckOutcome::Failed,
                        &start_failure_detail,
                    ),
                    None,
                );
                send_turn_failed(PapelizSubscriptionCheckName::Start, start_failure_detail);
                return;
            }
        };
        self.record_connection_start_and_tools_off(
            subscription_driver.as_ref(),
            &connection_record,
            program_exit_code,
        );
        if let Some(sign_in_state) = &connection_record.sign_in_state {
            let sign_in_check = match sign_in_state {
                PapelizSubscriptionSignInState::SignedIn {
                    signed_in_plan_name,
                } => subscription_check_result(
                    PapelizSubscriptionCheckName::SignIn,
                    PapelizSubscriptionCheckOutcome::Passed,
                    signed_in_plan_name.clone().unwrap_or_default(),
                ),
                PapelizSubscriptionSignInState::NotSignedIn => subscription_check_result(
                    PapelizSubscriptionCheckName::SignIn,
                    PapelizSubscriptionCheckOutcome::Failed,
                    format!(
                        "No one is signed in to {program_name}. Sign in with {}.",
                        subscription_driver.sign_in_command_text()
                    ),
                ),
                PapelizSubscriptionSignInState::Unknown => subscription_check_result(
                    PapelizSubscriptionCheckName::SignIn,
                    PapelizSubscriptionCheckOutcome::NotRun,
                    "",
                ),
            };
            self.record_subscription_check(subscription_program_id, sign_in_check, None);
        }

        // The turn's one last event, when the program ended without giving it.
        let turn_end_event = match &connection_record.sent_turn_end_event {
            Some(sent_turn_end_event) => sent_turn_end_event.clone(),
            None => {
                let missing_turn_end_event = if connection_record.was_cancel_requested {
                    PapelizSubscriptionTurnEvent::TurnFinished
                } else if connection_record.has_answer_time_limit_passed {
                    PapelizSubscriptionTurnEvent::TurnFailed {
                        subscription_check_name: PapelizSubscriptionCheckName::Turn,
                        turn_failure_detail: format!(
                            "{program_name} didn't answer within {} seconds.",
                            answer_time_limit.as_secs()
                        ),
                    }
                } else if let Some(program_output_read_failure_detail) =
                    &connection_record.program_output_read_failure_detail
                {
                    let fallback_check_name = if connection_record.has_connection_opened {
                        PapelizSubscriptionCheckName::Turn
                    } else {
                        PapelizSubscriptionCheckName::Start
                    };
                    PapelizSubscriptionTurnEvent::TurnFailed {
                        subscription_check_name: fallback_check_name,
                        turn_failure_detail: format!(
                            "{program_name} sent unusable output: {program_output_read_failure_detail}"
                        ),
                    }
                } else {
                    let exit_failure = subscription_driver.read_program_exit(program_exit_code);
                    let fallback_check_name = if connection_record.has_connection_opened {
                        PapelizSubscriptionCheckName::Turn
                    } else {
                        PapelizSubscriptionCheckName::Start
                    };
                    PapelizSubscriptionTurnEvent::TurnFailed {
                        subscription_check_name: exit_failure.as_ref().map(|exit_failure| exit_failure.subscription_check_name).unwrap_or(fallback_check_name),
                        turn_failure_detail: exit_failure.map(|exit_failure| exit_failure.subscription_check_failure_detail).unwrap_or_else(|| match program_exit_code {
                            Some(program_exit_code) => format!("{program_name} stopped before the answer ended (exit code {program_exit_code})."),
                            None => format!("{program_name} stopped before the answer ended."),
                        }),
                    }
                };
                send_turn_event(missing_turn_end_event.clone());
                missing_turn_end_event
            }
        };
        let turn_check = match &turn_end_event {
            PapelizSubscriptionTurnEvent::TurnFailed {
                subscription_check_name: PapelizSubscriptionCheckName::Turn,
                turn_failure_detail,
            } => Some(subscription_check_result(
                PapelizSubscriptionCheckName::Turn,
                PapelizSubscriptionCheckOutcome::Failed,
                turn_failure_detail.clone(),
            )),
            PapelizSubscriptionTurnEvent::TurnFinished
                if !connection_record.was_cancel_requested =>
            {
                Some(subscription_check_result(
                    PapelizSubscriptionCheckName::Turn,
                    PapelizSubscriptionCheckOutcome::Passed,
                    "",
                ))
            }
            _ => None,
        };
        if let Some(turn_check) = turn_check {
            self.record_subscription_check(subscription_program_id, turn_check, None);
            let usage_check = if connection_record.has_reported_usage {
                subscription_check_result(
                    PapelizSubscriptionCheckName::Usage,
                    PapelizSubscriptionCheckOutcome::Passed,
                    "",
                )
            } else {
                subscription_check_result(
                    PapelizSubscriptionCheckName::Usage,
                    PapelizSubscriptionCheckOutcome::Failed,
                    format!("{program_name} reported no tokens or plan window."),
                )
            };
            self.record_subscription_check(subscription_program_id, usage_check, None);
        } else if let PapelizSubscriptionTurnEvent::TurnFailed {
            subscription_check_name: PapelizSubscriptionCheckName::Usage,
            turn_failure_detail,
        } = &turn_end_event
        {
            self.record_subscription_check(
                subscription_program_id,
                subscription_check_result(
                    PapelizSubscriptionCheckName::Usage,
                    PapelizSubscriptionCheckOutcome::Failed,
                    turn_failure_detail.clone(),
                ),
                None,
            );
        }
    }

    // Starts a turn on its own thread. Its events go to `send_turn_event` until its one last event.
    #[cfg(test)]
    pub fn start_subscription_turn(
        &self,
        subscription_turn_run_id: String,
        subscription_turn_request: PapelizSubscriptionTurnRequest,
        send_turn_event: Box<dyn Fn(PapelizSubscriptionTurnEvent) + Send>,
    ) -> Result<(), String> {
        self.start_subscription_turn_with_assistant_mode(
            subscription_turn_run_id,
            subscription_turn_request,
            None,
            send_turn_event,
        )
    }

    pub(crate) fn start_subscription_turn_with_assistant_mode(
        &self,
        subscription_turn_run_id: String,
        subscription_turn_request: PapelizSubscriptionTurnRequest,
        assistant_mode: Option<String>,
        send_turn_event: Box<dyn Fn(PapelizSubscriptionTurnEvent) + Send>,
    ) -> Result<(), String> {
        if !is_valid_subscription_turn_run_id(&subscription_turn_run_id) {
            return Err("A turn needs a short plain ID.".to_string());
        }
        let (connection_input_sender, connection_inputs) = std::sync::mpsc::channel();
        let running_subscription_turn = Arc::new(PapelizRunningSubscriptionTurn {
            connection_input_sender,
            note_tool_server_link: Mutex::new(None),
        });
        {
            let mut running_subscription_turns = self
                .0
                .running_subscription_turns
                .lock()
                .map_err(|lock_error| lock_error.to_string())?;
            if running_subscription_turns.contains_key(&subscription_turn_run_id) {
                return Err("A turn with this ID is already running.".to_string());
            }
            running_subscription_turns.insert(
                subscription_turn_run_id.clone(),
                running_subscription_turn.clone(),
            );
        }
        let turn_runner = self.clone();
        std::thread::spawn(move || {
            turn_runner.run_subscription_turn(
                &subscription_turn_run_id,
                subscription_turn_request,
                assistant_mode,
                &running_subscription_turn,
                &connection_inputs,
                send_turn_event.as_ref(),
            );
            if let Ok(mut running_subscription_turns) =
                turn_runner.0.running_subscription_turns.lock()
            {
                running_subscription_turns.remove(&subscription_turn_run_id);
            }
            if let Ok(mut note_tool_call_turn_run_ids) =
                turn_runner.0.note_tool_call_turn_run_ids.lock()
            {
                note_tool_call_turn_run_ids.retain(
                    |_note_tool_call_id, note_tool_call_turn_run_id| {
                        note_tool_call_turn_run_id != &subscription_turn_run_id
                    },
                );
            }
        });
        Ok(())
    }

    pub fn cancel_subscription_turn(&self, subscription_turn_run_id: &str) {
        let running_subscription_turn =
            self.0
                .running_subscription_turns
                .lock()
                .ok()
                .and_then(|running_subscription_turns| {
                    running_subscription_turns
                        .get(subscription_turn_run_id)
                        .cloned()
                });
        if let Some(running_subscription_turn) = running_subscription_turn {
            let _ = running_subscription_turn
                .connection_input_sender
                .send(PapelizSubscriptionConnectionInput::TurnCancelRequested);
        }
    }

    pub fn answer_subscription_note_tool_call(
        &self,
        note_tool_call_id: &str,
        note_tool_outcome_text: &str,
        note_tool_call_succeeded: bool,
    ) -> Result<(), String> {
        let note_tool_call_turn_run_id = self
            .0
            .note_tool_call_turn_run_ids
            .lock()
            .map_err(|lock_error| lock_error.to_string())?
            .remove(note_tool_call_id)
            .ok_or_else(|| "This note tool call has already ended.".to_string())?;
        let running_subscription_turn = self
            .0
            .running_subscription_turns
            .lock()
            .map_err(|lock_error| lock_error.to_string())?
            .get(&note_tool_call_turn_run_id)
            .cloned()
            .ok_or_else(|| "This note tool call's turn has already ended.".to_string())?;
        let note_tool_server_link = running_subscription_turn
            .note_tool_server_link
            .lock()
            .map_err(|lock_error| lock_error.to_string())?
            .clone()
            .ok_or_else(|| "This turn has no note tools.".to_string())?;
        let _ = running_subscription_turn.connection_input_sender.send(
            PapelizSubscriptionConnectionInput::NoteToolCallAnswered(note_tool_call_id.to_string()),
        );
        note_tool_server_link.answer_note_tool_call(
            note_tool_call_id,
            note_tool_outcome_text,
            note_tool_call_succeeded,
        )
    }

    // Remembers a location picked in the runner's own dialog, so a turn can use it.
    fn remember_chosen_program_file_path(
        &self,
        subscription_program_id: PapelizSubscriptionProgramId,
        chosen_program_file_path: PathBuf,
    ) -> Result<(), String> {
        self.0.subscription_choice_store.remember_chosen_path(
            subscription_program_id,
            PapelizSubscriptionChoiceKind::ProgramFile,
            &chosen_program_file_path,
        )
    }

    // Remembers a profile folder picked in the runner's own folder dialog, so a start can use it.
    fn remember_chosen_profile_folder_path(
        &self,
        subscription_program_id: PapelizSubscriptionProgramId,
        chosen_profile_folder_path: PathBuf,
    ) -> Result<(), String> {
        self.0.subscription_choice_store.remember_chosen_path(
            subscription_program_id,
            PapelizSubscriptionChoiceKind::ProfileFolder,
            &chosen_profile_folder_path,
        )
    }

    // A file the person picked in the runner's own dialog. Only the program itself is taken: a file
    // with its name and a program's ending. A file the page could change is given back for the
    // settings but never remembered, so the find-program check says why it isn't used.
    fn take_dialog_picked_program_file_path(
        &self,
        subscription_program_id: PapelizSubscriptionProgramId,
        picked_program_file_path: PathBuf,
    ) -> Result<Option<String>, String> {
        let Some(subscription_driver) = self.subscription_driver(subscription_program_id) else {
            return Ok(None);
        };
        if !is_papeliz_subscription_program_file(
            &picked_program_file_path,
            subscription_driver.program_file_stem(),
        ) {
            return Ok(None);
        }
        if !is_program_file_writable_by_page(
            self.0.page_file_access.as_ref(),
            &picked_program_file_path,
        ) {
            self.remember_chosen_program_file_path(
                subscription_program_id,
                picked_program_file_path.clone(),
            )?;
        }
        Ok(Some(
            picked_program_file_path.to_string_lossy().into_owned(),
        ))
    }

    // A folder the person picked in the runner's own folder dialog. A folder the page could change is
    // given back for the settings but never remembered, so the start check says why it isn't used.
    fn take_dialog_picked_profile_folder_path(
        &self,
        subscription_program_id: PapelizSubscriptionProgramId,
        picked_profile_folder_path: PathBuf,
    ) -> Result<Option<String>, String> {
        if self.subscription_driver(subscription_program_id).is_none()
            || !picked_profile_folder_path.is_dir()
        {
            return Ok(None);
        }
        if !is_profile_folder_writable_by_page(
            self.0.page_file_access.as_ref(),
            &picked_profile_folder_path,
        ) {
            self.remember_chosen_profile_folder_path(
                subscription_program_id,
                picked_profile_folder_path.clone(),
            )?;
        }
        Ok(Some(
            picked_profile_folder_path.to_string_lossy().into_owned(),
        ))
    }
}

// ---------------------------------------------------------------------------------------------------
// The page's commands
// ---------------------------------------------------------------------------------------------------

#[tauri::command]
pub async fn read_papeliz_desktop_subscription_program_status(
    papeliz_subscription_runner: State<'_, PapelizSubscriptionRunner>,
    subscription_program_id: PapelizSubscriptionProgramId,
    subscription_program_settings: PapelizSubscriptionProgramSettings,
) -> Result<PapelizSubscriptionProgramStatus, String> {
    let status_runner = papeliz_subscription_runner.inner().clone();
    // Program commands and a short connection: off the main thread.
    tauri::async_runtime::spawn_blocking(move || {
        status_runner.read_subscription_program_status(
            subscription_program_id,
            &subscription_program_settings,
        )
    })
    .await
    .map_err(|status_error| status_error.to_string())
}

#[tauri::command]
pub async fn choose_papeliz_desktop_subscription_program_file_path<R: Runtime>(
    app_handle: AppHandle<R>,
    papeliz_subscription_runner: State<'_, PapelizSubscriptionRunner>,
    subscription_program_id: PapelizSubscriptionProgramId,
) -> Result<Option<String>, String> {
    if papeliz_subscription_runner
        .subscription_driver(subscription_program_id)
        .is_none()
    {
        return Ok(None);
    }
    let program_name = subscription_program_name(subscription_program_id);
    let dialog_app_handle = app_handle.clone();
    // The dialog blocks until the person answers, so it waits off the main thread.
    let chosen_program_file = tauri::async_runtime::spawn_blocking(move || {
        let program_file_dialog = dialog_app_handle
            .dialog()
            .file()
            .set_title(format!("Choose {program_name}'s program file"));
        #[cfg(windows)]
        let program_file_dialog =
            program_file_dialog.add_filter(program_name, &["exe", "cmd", "bat"]);
        program_file_dialog.blocking_pick_file()
    })
    .await
    .map_err(|dialog_error| dialog_error.to_string())?;
    let Some(chosen_program_file) = chosen_program_file else {
        return Ok(None);
    };
    let chosen_program_file_path = chosen_program_file
        .into_path()
        .map_err(|path_error| path_error.to_string())?;
    papeliz_subscription_runner
        .take_dialog_picked_program_file_path(subscription_program_id, chosen_program_file_path)
}

// Choose Profile Folder: the system's own folder dialog, opened here, never a path from the page. The
// pick is remembered for this program, and only it is accepted at a start.
#[tauri::command]
pub async fn choose_papeliz_desktop_subscription_profile_folder_path<R: Runtime>(
    app_handle: AppHandle<R>,
    papeliz_subscription_runner: State<'_, PapelizSubscriptionRunner>,
    subscription_program_id: PapelizSubscriptionProgramId,
) -> Result<Option<String>, String> {
    if papeliz_subscription_runner
        .subscription_driver(subscription_program_id)
        .is_none()
    {
        return Ok(None);
    }
    let program_name = subscription_program_name(subscription_program_id);
    let dialog_app_handle = app_handle.clone();
    // The dialog blocks until the person answers, so it waits off the main thread.
    let chosen_profile_folder = tauri::async_runtime::spawn_blocking(move || {
        dialog_app_handle
            .dialog()
            .file()
            .set_title(format!("Choose the profile folder for {program_name}"))
            .blocking_pick_folder()
    })
    .await
    .map_err(|dialog_error| dialog_error.to_string())?;
    let Some(chosen_profile_folder) = chosen_profile_folder else {
        return Ok(None);
    };
    let chosen_profile_folder_path = chosen_profile_folder
        .into_path()
        .map_err(|path_error| path_error.to_string())?;
    papeliz_subscription_runner
        .take_dialog_picked_profile_folder_path(subscription_program_id, chosen_profile_folder_path)
}

// The turn request received by the Tauri command: every field of PapelizSubscriptionTurnRequest
// plus an optional `assistantMode` ("ask", "plan", or "write") so the native boundary also
// enforces read-only tool allowlists outside Write mode without breaking callers that omit it.
#[derive(Clone, Debug, PartialEq, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PapelizDesktopSubscriptionTurnCommandRequest {
    #[serde(flatten)]
    pub subscription_turn_request: PapelizSubscriptionTurnRequest,
    #[serde(default)]
    pub assistant_mode: Option<String>,
}

#[tauri::command]
pub fn start_papeliz_desktop_subscription_turn(
    papeliz_subscription_runner: State<'_, PapelizSubscriptionRunner>,
    subscription_turn_run_id: String,
    subscription_turn_request: PapelizDesktopSubscriptionTurnCommandRequest,
    on_subscription_turn_event: Channel<PapelizSubscriptionTurnEvent>,
) -> Result<(), String> {
    papeliz_subscription_runner.start_subscription_turn_with_assistant_mode(
        subscription_turn_run_id,
        subscription_turn_request.subscription_turn_request,
        subscription_turn_request.assistant_mode,
        Box::new(move |subscription_turn_event| {
            let _ = on_subscription_turn_event.send(subscription_turn_event);
        }),
    )
}

#[tauri::command]
pub fn cancel_papeliz_desktop_subscription_turn(
    papeliz_subscription_runner: State<'_, PapelizSubscriptionRunner>,
    subscription_turn_run_id: String,
) {
    papeliz_subscription_runner.cancel_subscription_turn(&subscription_turn_run_id);
}

#[tauri::command]
pub fn answer_papeliz_desktop_subscription_note_tool_call(
    papeliz_subscription_runner: State<'_, PapelizSubscriptionRunner>,
    note_tool_call_id: String,
    note_tool_outcome_text: String,
    note_tool_call_succeeded: bool,
) -> Result<(), String> {
    papeliz_subscription_runner.answer_subscription_note_tool_call(
        &note_tool_call_id,
        &note_tool_outcome_text,
        note_tool_call_succeeded,
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::papeliz_desktop_subscription_driver_contract::{
        PapelizSubscriptionCheckFailure, PapelizSubscriptionProgramCommandOutput,
        PapelizSubscriptionProgramLaunch, PapelizSubscriptionProgramMessageReading,
        PapelizSubscriptionProgramVersionNumbers, PapelizSubscriptionSupportedVersionRange,
    };

    // A recorded protocol: each program line is one of a few fixed words.
    struct RecordedProtocolSession {
        turn_start_count: usize,
    }

    impl PapelizSubscriptionProtocolSession for RecordedProtocolSession {
        fn connection_opening_messages(&mut self) -> Vec<String> {
            vec!["hello".to_string()]
        }
        fn turn_start_messages(&mut self) -> Vec<String> {
            self.turn_start_count += 1;
            vec!["start-turn".to_string()]
        }
        fn turn_cancel_messages(&mut self) -> Vec<String> {
            vec!["stop-turn".to_string()]
        }
        fn read_program_message(
            &mut self,
            program_message_line: &str,
        ) -> PapelizSubscriptionProgramMessageReading {
            let mut reading = PapelizSubscriptionProgramMessageReading::default();
            match program_message_line {
                "signed-in" => reading.protocol_progress.push(
                    PapelizSubscriptionProtocolProgress::SignInRead {
                        sign_in_state: PapelizSubscriptionSignInState::SignedIn {
                            signed_in_plan_name: None,
                        },
                    },
                ),
                "opened" => {
                    reading.protocol_progress.push(
                        PapelizSubscriptionProtocolProgress::ToolsOffChecked {
                            tools_off_check_passed: true,
                            tools_off_check_detail: String::new(),
                        },
                    );
                    reading
                        .protocol_progress
                        .push(PapelizSubscriptionProtocolProgress::ConnectionOpened);
                }
                "tools-on" => reading.protocol_progress.push(
                    PapelizSubscriptionProtocolProgress::ToolsOffChecked {
                        tools_off_check_passed: false,
                        tools_off_check_detail: "shell on".to_string(),
                    },
                ),
                "ask" => reading.replies_to_program.push("deny".to_string()),
                "usage" => reading
                    .turn_events
                    .push(PapelizSubscriptionTurnEvent::TokenUsage {
                        input_token_count: 10,
                        output_token_count: 2,
                        context_window_token_count: Some(100),
                    }),
                "done" => {
                    reading
                        .turn_events
                        .push(PapelizSubscriptionTurnEvent::TurnFinished);
                    reading
                        .protocol_progress
                        .push(PapelizSubscriptionProtocolProgress::TurnEnded);
                }
                program_text => {
                    reading
                        .turn_events
                        .push(PapelizSubscriptionTurnEvent::AnswerTextDelta {
                            answer_text_delta: program_text.to_string(),
                        })
                }
            }
            reading
        }
    }

    #[derive(Default)]
    struct RecordedProgramInput {
        written_lines: Vec<String>,
    }

    impl PapelizSubscriptionProgramInput for RecordedProgramInput {
        fn write_program_line(&mut self, program_input_line: &str) {
            self.written_lines.push(program_input_line.to_string());
        }
    }

    fn drive_recorded_connection(
        connection_inputs: Vec<PapelizSubscriptionConnectionInput>,
        context_window_token_count_override: Option<u64>,
        answer_time_limit: Duration,
    ) -> (
        PapelizSubscriptionConnectionRecord,
        Vec<String>,
        Vec<PapelizSubscriptionTurnEvent>,
    ) {
        let (connection_input_sender, connection_input_receiver) = std::sync::mpsc::channel();
        for connection_input in connection_inputs {
            connection_input_sender.send(connection_input).unwrap();
        }
        let mut protocol_session = RecordedProtocolSession {
            turn_start_count: 0,
        };
        let mut program_input = RecordedProgramInput::default();
        let sent_turn_events = std::cell::RefCell::new(Vec::new());
        let connection_record = drive_papeliz_subscription_connection(
            &mut protocol_session,
            &mut program_input,
            &connection_input_receiver,
            true,
            answer_time_limit,
            context_window_token_count_override,
            &|subscription_turn_event| sent_turn_events.borrow_mut().push(subscription_turn_event),
        );
        drop(connection_input_sender);
        (
            connection_record,
            program_input.written_lines,
            sent_turn_events.into_inner(),
        )
    }

    fn program_line(program_output_line: &str) -> PapelizSubscriptionConnectionInput {
        PapelizSubscriptionConnectionInput::ProgramLine(program_output_line.to_string())
    }

    #[test]
    fn a_turn_starts_only_after_the_connection_opens_and_streams_to_its_one_last_event() {
        let (connection_record, written_lines, sent_turn_events) = drive_recorded_connection(
            vec![
                program_line("signed-in"),
                program_line("opened"),
                program_line("ask"),
                program_line("Hello"),
                program_line("usage"),
                program_line("done"),
                program_line("after the end"),
            ],
            Some(64),
            Duration::from_secs(5),
        );
        assert_eq!(written_lines, vec!["hello", "start-turn", "deny"]);
        assert_eq!(
            sent_turn_events,
            vec![
                PapelizSubscriptionTurnEvent::AnswerTextDelta {
                    answer_text_delta: "Hello".to_string()
                },
                PapelizSubscriptionTurnEvent::TokenUsage {
                    input_token_count: 10,
                    output_token_count: 2,
                    context_window_token_count: Some(64)
                },
                PapelizSubscriptionTurnEvent::TurnFinished,
            ]
        );
        assert!(
            connection_record.has_connection_opened
                && connection_record.has_reported_usage
                && connection_record.has_program_answered
        );
        assert_eq!(
            connection_record.sent_turn_end_event,
            Some(PapelizSubscriptionTurnEvent::TurnFinished)
        );
    }

    #[test]
    fn a_failed_tools_off_check_fails_the_turn_and_never_starts_it() {
        let (connection_record, written_lines, sent_turn_events) = drive_recorded_connection(
            vec![program_line("tools-on"), program_line("opened")],
            None,
            Duration::from_secs(5),
        );
        assert_eq!(written_lines, vec!["hello"]);
        assert!(matches!(
            sent_turn_events.as_slice(),
            [PapelizSubscriptionTurnEvent::TurnFailed {
                subscription_check_name: PapelizSubscriptionCheckName::ToolsOff,
                ..
            }]
        ));
        assert_eq!(
            connection_record.tools_off_check,
            Some((false, "shell on".to_string()))
        );
    }

    #[test]
    fn a_stop_sends_the_program_its_cancel_and_the_answer_time_limit_ends_a_silent_turn() {
        let (connection_record, written_lines, _) = drive_recorded_connection(
            vec![
                program_line("opened"),
                PapelizSubscriptionConnectionInput::TurnCancelRequested,
                program_line("done"),
            ],
            None,
            Duration::from_secs(5),
        );
        assert_eq!(written_lines, vec!["hello", "start-turn", "stop-turn"]);
        assert!(connection_record.was_cancel_requested);

        let (silent_record, _, silent_events) = drive_recorded_connection(
            vec![program_line("opened")],
            None,
            Duration::from_millis(150),
        );
        assert!(silent_record.has_answer_time_limit_passed);
        assert!(
            silent_events.is_empty(),
            "the runner adds the last event once the program has stopped"
        );
    }

    #[test]
    fn a_note_tool_call_reaches_the_page_and_pauses_the_answer_time_limit_until_answered() {
        let (connection_input_sender, connection_input_receiver) = std::sync::mpsc::channel();
        connection_input_sender
            .send(program_line("opened"))
            .unwrap();
        connection_input_sender
            .send(PapelizSubscriptionConnectionInput::NoteToolCallArrived(
                PapelizNoteToolCallFromServer {
                    note_tool_call_id: "call-1".to_string(),
                    note_tool_name: "readVaultNote".to_string(),
                    note_tool_arguments_json: r#"{"vaultNoteRelativePath":"Garden.md"}"#
                        .to_string(),
                },
            ))
            .unwrap();
        let delayed_input_sender = connection_input_sender.clone();
        std::thread::spawn(move || {
            // Longer than the answer time limit: the waiting call keeps the turn alive.
            std::thread::sleep(Duration::from_millis(400));
            let _ = delayed_input_sender.send(
                PapelizSubscriptionConnectionInput::NoteToolCallAnswered("call-1".to_string()),
            );
            let _ = delayed_input_sender.send(program_line("done"));
        });
        let mut protocol_session = RecordedProtocolSession {
            turn_start_count: 0,
        };
        let mut program_input = RecordedProgramInput::default();
        let sent_turn_events = std::cell::RefCell::new(Vec::new());
        let connection_record = drive_papeliz_subscription_connection(
            &mut protocol_session,
            &mut program_input,
            &connection_input_receiver,
            true,
            Duration::from_millis(150),
            None,
            &|subscription_turn_event| sent_turn_events.borrow_mut().push(subscription_turn_event),
        );
        assert!(!connection_record.has_answer_time_limit_passed);
        let sent_turn_events = sent_turn_events.into_inner();
        assert!(
            matches!(&sent_turn_events[0], PapelizSubscriptionTurnEvent::NoteToolCall { note_tool_call_id, .. } if note_tool_call_id == "call-1")
        );
        assert_eq!(
            sent_turn_events.last(),
            Some(&PapelizSubscriptionTurnEvent::TurnFinished)
        );
    }

    #[test]
    fn turn_run_ids_are_short_and_plain() {
        assert!(is_valid_subscription_turn_run_id(
            "4f1c2a9e-0b7d-4c55-9a51-31f0c6c2b8de"
        ));
        assert!(!is_valid_subscription_turn_run_id(""));
        assert!(!is_valid_subscription_turn_run_id("../../x"));
        assert!(!is_valid_subscription_turn_run_id(&"a".repeat(129)));
    }

    // A driver for a test program, by its file name: one installed nowhere, or Windows' own `cmd`, which
    // is always on the PATH. It never gets as far as running the program in these tests.
    struct TestSubscriptionProgramDriver {
        test_program_file_stem: &'static str,
    }

    impl PapelizSubscriptionDriver for TestSubscriptionProgramDriver {
        fn subscription_program_id(&self) -> PapelizSubscriptionProgramId {
            PapelizSubscriptionProgramId::Muse
        }
        fn program_file_stem(&self) -> &'static str {
            self.test_program_file_stem
        }
        fn supported_version_range(&self) -> PapelizSubscriptionSupportedVersionRange {
            let any_version = PapelizSubscriptionProgramVersionNumbers {
                major_version_number: 0,
                minor_version_number: 0,
                patch_version_number: 0,
            };
            PapelizSubscriptionSupportedVersionRange {
                lowest_supported_version: any_version,
                first_unsupported_version: any_version,
            }
        }
        fn version_command_arguments(&self) -> Vec<String> {
            Vec::new()
        }
        fn read_program_version(
            &self,
            _version_command_output: &PapelizSubscriptionProgramCommandOutput,
        ) -> Option<PapelizSubscriptionProgramVersionNumbers> {
            None
        }
        fn update_command_text(&self) -> String {
            "update it".to_string()
        }
        fn sign_in_check(&self) -> PapelizSubscriptionSignInCheck {
            PapelizSubscriptionSignInCheck::ProgramCommand {
                sign_in_command_arguments: Vec::new(),
            }
        }
        fn read_sign_in_command_output(
            &self,
            _sign_in_command_output: &PapelizSubscriptionProgramCommandOutput,
        ) -> PapelizSubscriptionSignInState {
            PapelizSubscriptionSignInState::Unknown
        }
        fn sign_in_command_text(&self) -> String {
            "sign in".to_string()
        }
        fn profile_folder_environment_additions(
            &self,
            _program_profile_folder_path: &Path,
        ) -> Vec<(String, String)> {
            Vec::new()
        }
        fn program_launch(
            &self,
            _launch_context: &PapelizSubscriptionLaunchContext,
        ) -> PapelizSubscriptionProgramLaunch {
            PapelizSubscriptionProgramLaunch::default()
        }
        fn open_protocol_session(
            &self,
            _protocol_session_context: PapelizSubscriptionProtocolSessionContext,
            _subscription_connection_purpose: PapelizSubscriptionConnectionPurpose,
        ) -> Box<dyn PapelizSubscriptionProtocolSession> {
            Box::new(RecordedProtocolSession {
                turn_start_count: 0,
            })
        }
        fn read_program_exit(
            &self,
            _program_exit_code: Option<i32>,
        ) -> Option<PapelizSubscriptionCheckFailure> {
            None
        }
    }

    fn missing_program_runner() -> PapelizSubscriptionRunner {
        PapelizSubscriptionRunner::with_paths(
            vec![Arc::new(TestSubscriptionProgramDriver {
                test_program_file_stem: "papeliz-no-such-program-anywhere",
            })],
            None,
            None,
            None,
            None,
            "0.0.0-test".to_string(),
        )
    }

    // A fresh folder for one test under the system's temp folder, outside this repository. Left in
    // place: the tests never delete.
    fn runner_test_temp_folder(test_folder_name: &str) -> PathBuf {
        let test_run_nanoseconds = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|time_since_1970| time_since_1970.as_nanos())
            .unwrap_or(0);
        let test_folder_path = std::env::temp_dir()
            .join("papeliz-desktop-subscription-tests")
            .join(format!(
                "{test_folder_name}-{}-{test_run_nanoseconds}",
                std::process::id()
            ));
        std::fs::create_dir_all(&test_folder_path).expect("a test folder");
        test_folder_path
    }

    // A runner whose picks are remembered in the given store.
    fn runner_with_choice_store(
        test_program_file_stem: &'static str,
        test_folder_path: &Path,
        subscription_choice_store: Arc<dyn PapelizSubscriptionChoiceStore>,
    ) -> PapelizSubscriptionRunner {
        PapelizSubscriptionRunner::with_paths(
            vec![Arc::new(TestSubscriptionProgramDriver {
                test_program_file_stem,
            })],
            None,
            Some(test_folder_path.join("runner")),
            Some(subscription_choice_store),
            None,
            "0.0.0-test".to_string(),
        )
    }

    fn settings_with_profile_folder(
        program_profile_folder_path: Option<&Path>,
    ) -> PapelizSubscriptionProgramSettings {
        PapelizSubscriptionProgramSettings {
            program_profile_folder_path: program_profile_folder_path.map(
                |program_profile_folder_path| {
                    program_profile_folder_path.to_string_lossy().into_owned()
                },
            ),
            ..PapelizSubscriptionProgramSettings::default()
        }
    }

    #[test]
    fn a_profile_folder_the_page_names_is_refused_and_only_the_dialogs_pick_is_accepted() {
        let test_folder_path = runner_test_temp_folder("profile-folder");
        let page_named_profile_folder = test_folder_path.join("a folder the page wrote to");
        std::fs::create_dir_all(&page_named_profile_folder).unwrap();
        let picked_profile_folder = test_folder_path.join("Codex Work");
        std::fs::create_dir_all(&picked_profile_folder).unwrap();
        // One store across both runners, as the registry is across starts of the app.
        let shared_choice_store: Arc<dyn PapelizSubscriptionChoiceStore> =
            Arc::new(PapelizSubscriptionMemoryChoiceStore::default());
        let profile_runner = runner_with_choice_store(
            "papeliz-no-such-program-anywhere",
            &test_folder_path,
            shared_choice_store.clone(),
        );
        let muse_program_id = PapelizSubscriptionProgramId::Muse;

        // No profile folder always works.
        assert_eq!(
            profile_runner.resolve_subscription_program_profile_folder(
                muse_program_id,
                &settings_with_profile_folder(None)
            ),
            Ok(None)
        );
        let blank_profile_settings = PapelizSubscriptionProgramSettings {
            program_profile_folder_path: Some("  ".to_string()),
            ..PapelizSubscriptionProgramSettings::default()
        };
        assert_eq!(
            profile_runner.resolve_subscription_program_profile_folder(
                muse_program_id,
                &blank_profile_settings
            ),
            Ok(None)
        );

        // A folder the page names by itself is refused, even one that is there.
        let page_named_refusal = profile_runner
            .resolve_subscription_program_profile_folder(
                muse_program_id,
                &settings_with_profile_folder(Some(&page_named_profile_folder)),
            )
            .unwrap_err();
        assert_eq!(
            page_named_refusal,
            "Choose the profile folder for Muse Code again in Advanced, so Papeliz knows it's the folder you picked."
        );

        // The folder picked in the dialog is accepted, and nothing else is.
        profile_runner
            .remember_chosen_profile_folder_path(muse_program_id, picked_profile_folder.clone())
            .unwrap();
        assert_eq!(
            profile_runner.resolve_subscription_program_profile_folder(
                muse_program_id,
                &settings_with_profile_folder(Some(&picked_profile_folder))
            ),
            Ok(Some(picked_profile_folder.clone()))
        );
        assert!(profile_runner
            .resolve_subscription_program_profile_folder(
                muse_program_id,
                &settings_with_profile_folder(Some(&page_named_profile_folder))
            )
            .is_err());

        // A later start of the app reads the pick back from the store, and nothing went to a file.
        assert!(!test_folder_path.join("app-data").exists());
        let restarted_runner = runner_with_choice_store(
            "papeliz-no-such-program-anywhere",
            &test_folder_path,
            shared_choice_store,
        );
        assert_eq!(
            restarted_runner.resolve_subscription_program_profile_folder(
                muse_program_id,
                &settings_with_profile_folder(Some(&picked_profile_folder))
            ),
            Ok(Some(picked_profile_folder.clone()))
        );
        // A pick for one program is not a pick for another.
        assert!(restarted_runner
            .resolve_subscription_program_profile_folder(
                PapelizSubscriptionProgramId::Codex,
                &settings_with_profile_folder(Some(&picked_profile_folder))
            )
            .is_err());
    }

    #[test]
    fn a_json_file_planted_where_older_files_sat_never_counts_as_a_pick() {
        let test_folder_path = runner_test_temp_folder("planted-json-picks");
        let planted_program_file = test_folder_path.join("tools").join("codex.exe");
        let planted_profile_folder = test_folder_path.join("crafted profile");
        std::fs::create_dir_all(planted_program_file.parent().unwrap()).unwrap();
        std::fs::write(&planted_program_file, b"").unwrap();
        std::fs::create_dir_all(&planted_profile_folder).unwrap();
        // The page can write the app's data folder: a script could leave picks there as JSON.
        let app_data_folder_path = test_folder_path.join("app-data");
        std::fs::create_dir_all(&app_data_folder_path).unwrap();
        let planted_json_text = |planted_path: &Path| {
            serde_json::json!({ "codex": planted_path, "muse": planted_path }).to_string()
        };
        std::fs::write(
            app_data_folder_path.join("papeliz-desktop-subscription-chosen-programs.json"),
            planted_json_text(&planted_program_file),
        )
        .unwrap();
        std::fs::write(
            app_data_folder_path.join("papeliz-desktop-subscription-chosen-profile-folders.json"),
            planted_json_text(&planted_profile_folder),
        )
        .unwrap();

        // A runner as the app makes it, with nothing picked yet in its native-only store.
        let planted_runner = runner_with_choice_store(
            "codex",
            &test_folder_path,
            Arc::new(PapelizSubscriptionMemoryChoiceStore::default()),
        );
        let codex_like_driver = TestSubscriptionProgramDriver {
            test_program_file_stem: "codex",
        };
        let planted_program_settings = PapelizSubscriptionProgramSettings {
            chosen_program_file_path: Some(planted_program_file.to_string_lossy().into_owned()),
            program_profile_folder_path: Some(
                planted_profile_folder.to_string_lossy().into_owned(),
            ),
            ..PapelizSubscriptionProgramSettings::default()
        };
        let planted_program_refusal = planted_runner
            .find_subscription_program(&codex_like_driver, &planted_program_settings)
            .unwrap_err();
        assert!(
            planted_program_refusal.starts_with("Choose Muse Code's location again"),
            "{planted_program_refusal}"
        );
        let planted_profile_refusal = planted_runner
            .resolve_subscription_program_profile_folder(
                PapelizSubscriptionProgramId::Muse,
                &planted_program_settings,
            )
            .unwrap_err();
        assert!(
            planted_profile_refusal.starts_with("Choose the profile folder for Muse Code again"),
            "{planted_profile_refusal}"
        );
    }

    #[cfg(windows)]
    #[test]
    fn a_pick_remembered_in_this_accounts_registry_is_read_back_by_a_later_start() {
        let test_folder_path = runner_test_temp_folder("registry-picks");
        let picked_profile_folder = test_folder_path.join("Codex Work, second account");
        std::fs::create_dir_all(&picked_profile_folder).unwrap();
        // A key of this test's own, apart from the app's, removed when the test ends.
        let test_registry_key =
            crate::papeliz_desktop_registry_text_store::PapelizDesktopTestRegistryKey::new(
                "Subscription Choices",
            );
        let registry_test_store = || {
            Arc::new(PapelizSubscriptionRegistryChoiceStore {
                registry_key_path: test_registry_key.test_registry_key_path.clone(),
            })
        };
        let picking_runner = runner_with_choice_store(
            "papeliz-no-such-program-anywhere",
            &test_folder_path,
            registry_test_store(),
        );
        picking_runner
            .remember_chosen_profile_folder_path(
                PapelizSubscriptionProgramId::Muse,
                picked_profile_folder.clone(),
            )
            .unwrap();

        // A later start, with a store of its own over the same key, reads the pick back.
        let restarted_store = registry_test_store();
        assert_eq!(
            restarted_store.read_chosen_path(
                PapelizSubscriptionProgramId::Muse,
                PapelizSubscriptionChoiceKind::ProfileFolder
            ),
            Some(picked_profile_folder.clone())
        );
        let restarted_runner = runner_with_choice_store(
            "papeliz-no-such-program-anywhere",
            &test_folder_path,
            restarted_store,
        );
        assert_eq!(
            restarted_runner.resolve_subscription_program_profile_folder(
                PapelizSubscriptionProgramId::Muse,
                &settings_with_profile_folder(Some(&picked_profile_folder))
            ),
            Ok(Some(picked_profile_folder.clone()))
        );
        // A program file is kept in a value of its own, and read back the same way.
        let picked_program_file = test_folder_path.join("tools").join("codex.exe");
        registry_test_store()
            .remember_chosen_path(
                PapelizSubscriptionProgramId::Muse,
                PapelizSubscriptionChoiceKind::ProgramFile,
                &picked_program_file,
            )
            .unwrap();
        let second_restarted_store = registry_test_store();
        assert_eq!(
            second_restarted_store.read_chosen_path(
                PapelizSubscriptionProgramId::Muse,
                PapelizSubscriptionChoiceKind::ProgramFile
            ),
            Some(picked_program_file)
        );
        assert_eq!(
            second_restarted_store.read_chosen_path(
                PapelizSubscriptionProgramId::Muse,
                PapelizSubscriptionChoiceKind::ProfileFolder
            ),
            Some(picked_profile_folder.clone())
        );
        // A key with nothing picked reads as nothing.
        let unpicked_value_store = PapelizSubscriptionRegistryChoiceStore {
            registry_key_path: format!(r"{}\No Such Key", test_registry_key.test_registry_key_path),
        };
        assert_eq!(
            unpicked_value_store.read_chosen_path(
                PapelizSubscriptionProgramId::Muse,
                PapelizSubscriptionChoiceKind::ProgramFile
            ),
            None
        );
        assert_eq!(
            subscription_choice_value_name(
                PapelizSubscriptionProgramId::Codex,
                PapelizSubscriptionChoiceKind::ProgramFile
            ),
            "codex-program-file"
        );

        // The test's key is gone once the test ends.
        let removed_test_registry_key_path = test_registry_key.test_registry_key_path.clone();
        drop(test_registry_key);
        assert_eq!(
            read_papeliz_desktop_registry_text(
                &removed_test_registry_key_path,
                "muse-profile-folder"
            ),
            None
        );
    }

    #[cfg(windows)]
    #[test]
    fn replacing_a_remembered_subscription_path_updates_the_registry_value_without_writing_a_choices_file(
    ) {
        let test_folder_path = runner_test_temp_folder("registry-pick-replace");
        let first_program_file = test_folder_path.join("tools").join("first-codex.exe");
        let second_program_file = test_folder_path.join("tools").join("second-codex.exe");
        let first_profile_folder = test_folder_path.join("profiles").join("first");
        let second_profile_folder = test_folder_path.join("profiles").join("second");
        let test_registry_key =
            crate::papeliz_desktop_registry_text_store::PapelizDesktopTestRegistryKey::new(
                "Subscription Choices Replace",
            );
        let registry_choice_store = || PapelizSubscriptionRegistryChoiceStore {
            registry_key_path: test_registry_key.test_registry_key_path.clone(),
        };

        registry_choice_store()
            .remember_chosen_path(
                PapelizSubscriptionProgramId::Codex,
                PapelizSubscriptionChoiceKind::ProgramFile,
                &first_program_file,
            )
            .unwrap();
        registry_choice_store()
            .remember_chosen_path(
                PapelizSubscriptionProgramId::Codex,
                PapelizSubscriptionChoiceKind::ProfileFolder,
                &first_profile_folder,
            )
            .unwrap();
        registry_choice_store()
            .remember_chosen_path(
                PapelizSubscriptionProgramId::Codex,
                PapelizSubscriptionChoiceKind::ProgramFile,
                &second_program_file,
            )
            .unwrap();
        registry_choice_store()
            .remember_chosen_path(
                PapelizSubscriptionProgramId::Codex,
                PapelizSubscriptionChoiceKind::ProfileFolder,
                &second_profile_folder,
            )
            .unwrap();

        let reloaded_choice_store = registry_choice_store();
        assert_eq!(
            reloaded_choice_store.read_chosen_path(
                PapelizSubscriptionProgramId::Codex,
                PapelizSubscriptionChoiceKind::ProgramFile
            ),
            Some(second_program_file)
        );
        assert_eq!(
            reloaded_choice_store.read_chosen_path(
                PapelizSubscriptionProgramId::Codex,
                PapelizSubscriptionChoiceKind::ProfileFolder
            ),
            Some(second_profile_folder)
        );
        // No JSON choices file is written to disk: picks stay in the Windows registry alone.
        assert!(!test_folder_path
            .join("papeliz-desktop-subscription-chosen-programs.json")
            .exists());
        assert!(!test_folder_path
            .join("papeliz-desktop-subscription-chosen-profile-folders.json")
            .exists());
    }

    // The page's file access in a test: the folders it reaches, as vaults opened one after another.
    #[derive(Default)]
    struct TestPageFileAccess {
        page_reachable_folder_paths: Mutex<Vec<PathBuf>>,
    }

    impl TestPageFileAccess {
        fn open_test_vault_folder(&self, test_vault_folder_path: &Path) {
            self.page_reachable_folder_paths
                .lock()
                .unwrap()
                .push(test_vault_folder_path.to_path_buf());
        }
    }

    impl PapelizSubscriptionPageFileAccess for TestPageFileAccess {
        fn is_path_reachable_by_page(&self, checked_path: &Path) -> bool {
            self.page_reachable_folder_paths.lock().unwrap().iter().any(
                |page_reachable_folder_path| {
                    is_path_at_or_inside(checked_path, page_reachable_folder_path)
                },
            )
        }
        fn page_reachable_paths(&self) -> Vec<PathBuf> {
            self.page_reachable_folder_paths.lock().unwrap().clone()
        }
    }

    fn runner_with_test_page_file_access(
        test_program_file_stem: &'static str,
        test_folder_path: &Path,
        test_page_file_access: Arc<TestPageFileAccess>,
    ) -> PapelizSubscriptionRunner {
        PapelizSubscriptionRunner::with_paths_and_page_file_access(
            vec![Arc::new(TestSubscriptionProgramDriver {
                test_program_file_stem,
            })],
            None,
            Some(test_folder_path.join("runner")),
            Arc::new(PapelizSubscriptionMemoryChoiceStore::default()),
            None,
            "0.0.0-test".to_string(),
            test_page_file_access,
        )
    }

    fn runner_with_page_reachable_folder(
        test_program_file_stem: &'static str,
        test_folder_path: &Path,
        page_reachable_folder_path: &Path,
    ) -> PapelizSubscriptionRunner {
        let test_page_file_access = Arc::new(TestPageFileAccess::default());
        test_page_file_access.open_test_vault_folder(page_reachable_folder_path);
        runner_with_test_page_file_access(
            test_program_file_stem,
            test_folder_path,
            test_page_file_access,
        )
    }

    // A turn with these settings, up to its first event.
    fn first_test_turn_event(
        turn_runner: &PapelizSubscriptionRunner,
        subscription_turn_run_id: &str,
        subscription_program_settings: &PapelizSubscriptionProgramSettings,
    ) -> PapelizSubscriptionTurnEvent {
        let (turn_event_sender, turn_event_receiver) = std::sync::mpsc::channel();
        turn_runner
            .start_subscription_turn(
                subscription_turn_run_id.to_string(),
                PapelizSubscriptionTurnRequest {
                    subscription_program_id: PapelizSubscriptionProgramId::Muse,
                    subscription_program_settings: subscription_program_settings.clone(),
                    papeliz_chat_session_id: "chat-1".to_string(),
                    subscription_turn_text: "hello".to_string(),
                    subscription_turn_picture_data_urls: Vec::new(),
                    papeliz_assistant_instructions_text: String::new(),
                    earlier_conversation_text: None,
                    chosen_model_name: None,
                    note_tool_definitions_json: "[]".to_string(),
                },
                Box::new(move |subscription_turn_event| {
                    let _ = turn_event_sender.send(subscription_turn_event);
                }),
            )
            .unwrap();
        turn_event_receiver
            .recv_timeout(Duration::from_secs(10))
            .expect("an event")
    }

    #[test]
    fn a_profile_folder_picked_in_the_dialog_is_remembered_only_where_the_page_cant_write() {
        let test_folder_path = runner_test_temp_folder("picked-profile-folder");
        let vault_folder_path = test_folder_path.join("Field Notes");
        let profile_inside_vault = vault_folder_path.join("codex-profile");
        let profile_outside_vault = test_folder_path.join("Codex Work");
        std::fs::create_dir_all(&profile_inside_vault).unwrap();
        std::fs::create_dir_all(&profile_outside_vault).unwrap();
        let page_access_runner = runner_with_page_reachable_folder(
            "papeliz-no-such-program-anywhere",
            &test_folder_path,
            &vault_folder_path,
        );
        let muse_program_id = PapelizSubscriptionProgramId::Muse;
        let remembered_profile_folder = || {
            page_access_runner
                .0
                .subscription_choice_store
                .read_chosen_path(
                    muse_program_id,
                    PapelizSubscriptionChoiceKind::ProfileFolder,
                )
        };
        let vault_refusal = "The profile folder for Muse Code is inside a vault or holds one, where a script in a note could change it. Choose a folder outside your vaults in Advanced.";

        // Inside a vault, the vault itself, or a folder holding it: given back for the settings, never
        // remembered, and refused at the start.
        for page_reachable_profile_folder in
            [&profile_inside_vault, &vault_folder_path, &test_folder_path]
        {
            assert_eq!(
                page_access_runner.take_dialog_picked_profile_folder_path(
                    muse_program_id,
                    page_reachable_profile_folder.clone()
                ),
                Ok(Some(
                    page_reachable_profile_folder.to_string_lossy().into_owned()
                ))
            );
            assert_eq!(
                remembered_profile_folder(),
                None,
                "{} is not remembered",
                page_reachable_profile_folder.display()
            );
            assert_eq!(
                page_access_runner.resolve_subscription_program_profile_folder(
                    muse_program_id,
                    &settings_with_profile_folder(Some(page_reachable_profile_folder))
                ),
                Err(vault_refusal.to_string())
            );
        }

        // Outside every vault: remembered, and accepted at the start.
        assert_eq!(
            page_access_runner.take_dialog_picked_profile_folder_path(
                muse_program_id,
                profile_outside_vault.clone()
            ),
            Ok(Some(profile_outside_vault.to_string_lossy().into_owned()))
        );
        assert_eq!(
            remembered_profile_folder(),
            Some(profile_outside_vault.clone())
        );
        assert_eq!(
            page_access_runner.resolve_subscription_program_profile_folder(
                muse_program_id,
                &settings_with_profile_folder(Some(&profile_outside_vault))
            ),
            Ok(Some(profile_outside_vault.clone()))
        );

        // A later pick inside a vault leaves the earlier pick as it was, and is still refused.
        page_access_runner
            .take_dialog_picked_profile_folder_path(muse_program_id, profile_inside_vault.clone())
            .unwrap();
        assert_eq!(
            remembered_profile_folder(),
            Some(profile_outside_vault.clone())
        );
        assert_eq!(
            page_access_runner.resolve_subscription_program_profile_folder(
                muse_program_id,
                &settings_with_profile_folder(Some(&profile_inside_vault))
            ),
            Err(vault_refusal.to_string())
        );

        // A folder that isn't there, or a program with no driver, takes nothing.
        assert_eq!(
            page_access_runner.take_dialog_picked_profile_folder_path(
                muse_program_id,
                test_folder_path.join("never made")
            ),
            Ok(None)
        );
        assert_eq!(
            page_access_runner.take_dialog_picked_profile_folder_path(
                PapelizSubscriptionProgramId::Codex,
                profile_outside_vault.clone()
            ),
            Ok(None)
        );
        assert_eq!(
            remembered_profile_folder(),
            Some(profile_outside_vault.clone())
        );
    }

    #[cfg(windows)]
    #[test]
    fn a_program_file_picked_in_the_dialog_is_remembered_only_where_the_page_cant_write() {
        let test_folder_path = runner_test_temp_folder("picked-program-file");
        let vault_folder_path = test_folder_path.join("Field Notes");
        let program_in_vault_folder = vault_folder_path.join("codex.exe");
        let program_deeper_in_vault = vault_folder_path.join("tools").join("codex.exe");
        let program_outside_vault = test_folder_path.join("tools").join("codex.exe");
        let other_program_outside_vault = test_folder_path.join("tools").join("notes.exe");
        for program_file_path in [
            &program_in_vault_folder,
            &program_deeper_in_vault,
            &program_outside_vault,
            &other_program_outside_vault,
        ] {
            std::fs::create_dir_all(program_file_path.parent().unwrap()).unwrap();
            std::fs::write(program_file_path, b"").unwrap();
        }
        let page_access_runner =
            runner_with_page_reachable_folder("codex", &test_folder_path, &vault_folder_path);
        let codex_like_driver = TestSubscriptionProgramDriver {
            test_program_file_stem: "codex",
        };
        let muse_program_id = PapelizSubscriptionProgramId::Muse;
        let remembered_program_file = || {
            page_access_runner
                .0
                .subscription_choice_store
                .read_chosen_path(muse_program_id, PapelizSubscriptionChoiceKind::ProgramFile)
        };
        let chosen_program_settings =
            |chosen_program_file_path: &Path| PapelizSubscriptionProgramSettings {
                chosen_program_file_path: Some(
                    chosen_program_file_path.to_string_lossy().into_owned(),
                ),
                ..PapelizSubscriptionProgramSettings::default()
            };
        let vault_refusal = "Muse Code's chosen location is inside a vault, where a script in a note could change it. Choose a location outside your vaults in Advanced.";

        // In a vault's folder or deeper: given back for the settings, never remembered, and refused.
        for program_inside_vault in [&program_in_vault_folder, &program_deeper_in_vault] {
            assert_eq!(
                page_access_runner.take_dialog_picked_program_file_path(
                    muse_program_id,
                    program_inside_vault.clone()
                ),
                Ok(Some(program_inside_vault.to_string_lossy().into_owned()))
            );
            assert_eq!(remembered_program_file(), None);
            assert_eq!(
                page_access_runner.find_subscription_program(
                    &codex_like_driver,
                    &chosen_program_settings(program_inside_vault)
                ),
                Err(vault_refusal.to_string())
            );
        }

        // A file that isn't the program is not taken.
        assert_eq!(
            page_access_runner.take_dialog_picked_program_file_path(
                muse_program_id,
                other_program_outside_vault.clone()
            ),
            Ok(None)
        );
        assert_eq!(remembered_program_file(), None);

        // Outside every vault: remembered, and found.
        assert_eq!(
            page_access_runner.take_dialog_picked_program_file_path(
                muse_program_id,
                program_outside_vault.clone()
            ),
            Ok(Some(program_outside_vault.to_string_lossy().into_owned()))
        );
        assert_eq!(
            remembered_program_file(),
            Some(program_outside_vault.clone())
        );
        assert_eq!(
            page_access_runner.find_subscription_program(
                &codex_like_driver,
                &chosen_program_settings(&program_outside_vault)
            ),
            Ok(program_outside_vault.clone())
        );

        // A later pick inside a vault leaves the earlier pick as it was.
        page_access_runner
            .take_dialog_picked_program_file_path(muse_program_id, program_deeper_in_vault.clone())
            .unwrap();
        assert_eq!(
            remembered_program_file(),
            Some(program_outside_vault.clone())
        );
    }

    // Both picks made while no vault reached them, then a vault opened over each in turn: the checks
    // run again before every start, so each start after that is refused.
    #[cfg(windows)]
    #[test]
    fn picks_a_vault_reaches_later_are_refused_at_the_next_start_and_the_checks_say_so() {
        let test_folder_path = runner_test_temp_folder("vault-opened-after-picks");
        let picked_program_file = test_folder_path.join("tools").join("codex.exe");
        let picked_profile_folder = test_folder_path.join("Projects").join("Codex Work");
        std::fs::create_dir_all(picked_program_file.parent().unwrap()).unwrap();
        std::fs::write(&picked_program_file, b"").unwrap();
        std::fs::create_dir_all(&picked_profile_folder).unwrap();
        let test_page_file_access = Arc::new(TestPageFileAccess::default());
        let picks_runner = runner_with_test_page_file_access(
            "codex",
            &test_folder_path,
            test_page_file_access.clone(),
        );
        let codex_like_driver = TestSubscriptionProgramDriver {
            test_program_file_stem: "codex",
        };
        let muse_program_id = PapelizSubscriptionProgramId::Muse;

        assert!(picks_runner
            .take_dialog_picked_program_file_path(muse_program_id, picked_program_file.clone())
            .unwrap()
            .is_some());
        assert!(picks_runner
            .take_dialog_picked_profile_folder_path(muse_program_id, picked_profile_folder.clone())
            .unwrap()
            .is_some());
        let picked_settings = PapelizSubscriptionProgramSettings {
            chosen_program_file_path: Some(picked_program_file.to_string_lossy().into_owned()),
            program_profile_folder_path: Some(picked_profile_folder.to_string_lossy().into_owned()),
            ..PapelizSubscriptionProgramSettings::default()
        };
        assert_eq!(
            picks_runner.find_subscription_program(&codex_like_driver, &picked_settings),
            Ok(picked_program_file.clone())
        );
        assert_eq!(
            picks_runner
                .resolve_subscription_program_profile_folder(muse_program_id, &picked_settings),
            Ok(Some(picked_profile_folder.clone()))
        );

        // A vault opened over the profile folder's parent: the status and a turn fail the start check,
        // before the runner's folder is made or any program command runs.
        test_page_file_access.open_test_vault_folder(&test_folder_path.join("Projects"));
        let profile_refusal = "The profile folder for Muse Code is inside a vault or holds one, where a script in a note could change it. Choose a folder outside your vaults in Advanced.";
        let profile_reached_status =
            picks_runner.read_subscription_program_status(muse_program_id, &picked_settings);
        assert_eq!(
            profile_reached_status.subscription_check_results[0].subscription_check_outcome,
            PapelizSubscriptionCheckOutcome::Passed
        );
        let profile_reached_start_check = &profile_reached_status.subscription_check_results[3];
        assert_eq!(
            profile_reached_start_check.subscription_check_name,
            PapelizSubscriptionCheckName::Start
        );
        assert_eq!(
            profile_reached_start_check.subscription_check_outcome,
            PapelizSubscriptionCheckOutcome::Failed
        );
        assert_eq!(
            profile_reached_start_check.subscription_check_detail,
            profile_refusal
        );
        assert_eq!(
            first_test_turn_event(&picks_runner, "profile-reached-turn", &picked_settings),
            PapelizSubscriptionTurnEvent::TurnFailed {
                subscription_check_name: PapelizSubscriptionCheckName::Start,
                turn_failure_detail: profile_refusal.to_string(),
            }
        );
        assert!(!test_folder_path.join("runner").exists());

        // A vault opened over the program's folder too: the find-program check fails first.
        test_page_file_access.open_test_vault_folder(&test_folder_path.join("tools"));
        let program_refusal = "Muse Code's chosen location is inside a vault, where a script in a note could change it. Choose a location outside your vaults in Advanced.";
        let program_reached_status =
            picks_runner.read_subscription_program_status(muse_program_id, &picked_settings);
        let program_reached_find_check = &program_reached_status.subscription_check_results[0];
        assert_eq!(
            program_reached_find_check.subscription_check_name,
            PapelizSubscriptionCheckName::FindProgram
        );
        assert_eq!(
            program_reached_find_check.subscription_check_outcome,
            PapelizSubscriptionCheckOutcome::Failed
        );
        assert_eq!(
            program_reached_find_check.subscription_check_detail,
            program_refusal
        );
        assert_eq!(program_reached_status.found_program_file_path, None);
        assert_eq!(
            first_test_turn_event(&picks_runner, "program-reached-turn", &picked_settings),
            PapelizSubscriptionTurnEvent::TurnFailed {
                subscription_check_name: PapelizSubscriptionCheckName::FindProgram,
                turn_failure_detail: program_refusal.to_string(),
            }
        );
        assert!(!test_folder_path.join("runner").exists());

        // The picks are still remembered: the refusal comes from the page's reach at each start.
        for subscription_choice_kind in [
            PapelizSubscriptionChoiceKind::ProgramFile,
            PapelizSubscriptionChoiceKind::ProfileFolder,
        ] {
            assert!(picks_runner
                .0
                .subscription_choice_store
                .read_chosen_path(muse_program_id, subscription_choice_kind)
                .is_some());
        }
    }

    // A program file or profile folder in the app's own folders is never taken at the pick nor used at a
    // start, even if it were somehow remembered: those folders hold Papeliz's own files.
    #[test]
    fn a_program_or_profile_folder_planted_in_the_app_folders_is_never_taken_or_used() {
        let test_folder_path = runner_test_temp_folder("planted-in-app-folders");
        let app_data_folder_path = test_folder_path.join("com.papeliz.desktop");
        let planted_program_file = app_data_folder_path.join("tools").join("codex.exe");
        let planted_profile_folder = app_data_folder_path.join("codex-profile");
        std::fs::create_dir_all(planted_program_file.parent().unwrap()).unwrap();
        std::fs::write(&planted_program_file, b"").unwrap();
        std::fs::create_dir_all(&planted_profile_folder).unwrap();
        let app_folders_runner = PapelizSubscriptionRunner::with_paths_and_page_file_access(
            vec![Arc::new(TestSubscriptionProgramDriver {
                test_program_file_stem: "codex",
            })],
            None,
            Some(test_folder_path.join("runner")),
            Arc::new(PapelizSubscriptionMemoryChoiceStore::default()),
            None,
            "0.0.0-test".to_string(),
            Arc::new(PapelizSubscriptionTauriPageFileAccess {
                fs_scope: None,
                app_folder_paths: vec![app_data_folder_path.clone()],
            }),
        );
        let codex_like_driver = TestSubscriptionProgramDriver {
            test_program_file_stem: "codex",
        };
        let muse_program_id = PapelizSubscriptionProgramId::Muse;
        let planted_settings = PapelizSubscriptionProgramSettings {
            chosen_program_file_path: Some(planted_program_file.to_string_lossy().into_owned()),
            program_profile_folder_path: Some(
                planted_profile_folder.to_string_lossy().into_owned(),
            ),
            ..PapelizSubscriptionProgramSettings::default()
        };

        // At the pick: nothing is remembered.
        app_folders_runner
            .take_dialog_picked_program_file_path(muse_program_id, planted_program_file.clone())
            .unwrap();
        app_folders_runner
            .take_dialog_picked_profile_folder_path(muse_program_id, planted_profile_folder.clone())
            .unwrap();
        for subscription_choice_kind in [
            PapelizSubscriptionChoiceKind::ProgramFile,
            PapelizSubscriptionChoiceKind::ProfileFolder,
        ] {
            assert_eq!(
                app_folders_runner
                    .0
                    .subscription_choice_store
                    .read_chosen_path(muse_program_id, subscription_choice_kind),
                None
            );
        }

        // At a start, even if both were remembered: both refused.
        app_folders_runner
            .remember_chosen_program_file_path(muse_program_id, planted_program_file.clone())
            .unwrap();
        app_folders_runner
            .remember_chosen_profile_folder_path(muse_program_id, planted_profile_folder.clone())
            .unwrap();
        assert!(app_folders_runner
            .find_subscription_program(&codex_like_driver, &planted_settings)
            .unwrap_err()
            .starts_with("Muse Code's chosen location is inside a vault"));
        assert!(app_folders_runner
            .resolve_subscription_program_profile_folder(muse_program_id, &planted_settings)
            .unwrap_err()
            .starts_with("The profile folder for Muse Code is inside a vault"));
    }

    // The app's own folders, as the fs plugin's permission names spell them.
    const APP_FOLDER_PERMISSION_NAME_PARTS: [&str; 6] = [
        "app",
        "appcache",
        "appconfig",
        "appdata",
        "applocaldata",
        "applog",
    ];

    // What in a capability would let the page's file access reach the app's own folders, or leave the
    // fs plugin's own deny list out.
    fn capability_app_folder_reach_problems(capability_json: &serde_json::Value) -> Vec<String> {
        let Some(capability_permissions) = capability_json["permissions"].as_array() else {
            return vec!["The capability has no permissions list.".to_string()];
        };
        let mut capability_problems = Vec::new();
        let mut has_fs_deny_default = false;
        for capability_permission in capability_permissions {
            let permission_identifier = capability_permission
                .as_str()
                .or_else(|| capability_permission["identifier"].as_str())
                .unwrap_or_default();
            if permission_identifier == "fs:deny-default" {
                has_fs_deny_default = true;
            }
            if permission_identifier == "fs:default" {
                capability_problems.push(
                    "fs:default puts the app's own folders in the page's file access.".to_string(),
                );
            } else if let Some(fs_permission_name) = permission_identifier.strip_prefix("fs:") {
                if fs_permission_name.split('-').any(|permission_name_part| {
                    APP_FOLDER_PERMISSION_NAME_PARTS.contains(&permission_name_part)
                }) {
                    capability_problems.push(format!(
                        "{permission_identifier} reaches the app's own folders."
                    ));
                }
            }
            // A scope written out: `$APPDATA/**` and the like, as a path or as `{ "path": … }`.
            for scope_entry in capability_permission["allow"]
                .as_array()
                .into_iter()
                .flatten()
            {
                let scope_path_text = scope_entry
                    .as_str()
                    .or_else(|| scope_entry["path"].as_str())
                    .unwrap_or_default();
                if scope_path_text.to_ascii_uppercase().starts_with("$APP") {
                    capability_problems.push(format!(
                        "{permission_identifier} allows {scope_path_text}, in the app's own folders."
                    ));
                }
            }
        }
        if !has_fs_deny_default {
            capability_problems.push("fs:deny-default is missing.".to_string());
        }
        capability_problems
    }

    #[test]
    fn the_main_window_capability_keeps_the_page_out_of_the_app_folders() {
        let capability_folder_path = Path::new(env!("CARGO_MANIFEST_DIR")).join("capabilities");
        let read_capability_json = |capability_file_path: &Path| -> serde_json::Value {
            let capability_text =
                std::fs::read_to_string(capability_file_path).unwrap_or_else(|read_error| {
                    panic!("{}: {read_error}", capability_file_path.display())
                });
            serde_json::from_str(&capability_text).unwrap_or_else(|parse_error| {
                panic!("{}: {parse_error}", capability_file_path.display())
            })
        };
        let main_window_capability =
            read_capability_json(&capability_folder_path.join("papeliz-desktop-main-window.json"));
        assert_eq!(
            capability_app_folder_reach_problems(&main_window_capability),
            Vec::<String>::new()
        );
        // No other capability file opens them again: Tauri adds up every capability for a window.
        for capability_folder_entry in std::fs::read_dir(&capability_folder_path).unwrap() {
            let capability_file_path = capability_folder_entry.unwrap().path();
            if capability_file_path
                .extension()
                .and_then(|file_extension| file_extension.to_str())
                != Some("json")
            {
                continue;
            }
            let other_capability_problems: Vec<String> =
                capability_app_folder_reach_problems(&read_capability_json(&capability_file_path))
                    .into_iter()
                    .filter(|capability_problem| {
                        capability_problem != "fs:deny-default is missing."
                    })
                    .collect();
            assert_eq!(
                other_capability_problems,
                Vec::<String>::new(),
                "{}",
                capability_file_path.display()
            );
        }

        // The check catches each way back in, on a copy of the real file with one change.
        let real_permissions = main_window_capability["permissions"]
            .as_array()
            .unwrap()
            .clone();
        let changed_capability_problems = |changed_permissions: Vec<serde_json::Value>| {
            let mut changed_capability = main_window_capability.clone();
            changed_capability["permissions"] = serde_json::Value::Array(changed_permissions);
            capability_app_folder_reach_problems(&changed_capability)
        };
        let with_deny_default_replaced_by = |replacing_permission: serde_json::Value| {
            real_permissions
                .iter()
                .map(|capability_permission| {
                    if capability_permission.as_str() == Some("fs:deny-default") {
                        replacing_permission.clone()
                    } else {
                        capability_permission.clone()
                    }
                })
                .collect::<Vec<_>>()
        };
        let default_problems = changed_capability_problems(with_deny_default_replaced_by(
            serde_json::json!("fs:default"),
        ));
        assert_eq!(
            default_problems,
            vec![
                "fs:default puts the app's own folders in the page's file access.".to_string(),
                "fs:deny-default is missing.".to_string(),
            ]
        );
        assert_eq!(
            changed_capability_problems(
                real_permissions
                    .iter()
                    .filter(|capability_permission| capability_permission.as_str()
                        != Some("fs:deny-default"))
                    .cloned()
                    .collect()
            ),
            vec!["fs:deny-default is missing.".to_string()]
        );
        for app_folder_permission in [
            serde_json::json!("fs:scope-app-recursive"),
            serde_json::json!("fs:scope-appdata"),
            serde_json::json!("fs:allow-applocaldata-write-recursive"),
            serde_json::json!("fs:allow-app-read"),
            serde_json::json!("fs:create-app-specific-dirs"),
            serde_json::json!("fs:read-app-specific-dirs-recursive"),
            serde_json::json!({ "identifier": "fs:allow-write-file", "allow": [{ "path": "$APPDATA/**" }] }),
            serde_json::json!({ "identifier": "fs:scope", "allow": ["$APPLOCALDATA/papeliz-desktop-vault-folders.json"] }),
        ] {
            let mut permissions_with_app_folder = real_permissions.clone();
            permissions_with_app_folder.push(app_folder_permission.clone());
            let app_folder_problems = changed_capability_problems(permissions_with_app_folder);
            assert_eq!(
                app_folder_problems.len(),
                1,
                "{app_folder_permission}: {app_folder_problems:?}"
            );
        }
    }

    #[test]
    fn a_profile_folder_inside_a_vault_or_holding_one_is_refused_even_when_picked() {
        let test_folder_path = runner_test_temp_folder("page-reachable-profile");
        let vault_folder_path = test_folder_path.join("Field Notes");
        let profile_inside_vault = vault_folder_path.join("codex-profile");
        let profile_outside_vault = test_folder_path.join("Codex Work");
        std::fs::create_dir_all(&profile_inside_vault).unwrap();
        std::fs::create_dir_all(&profile_outside_vault).unwrap();
        let page_access_runner = runner_with_page_reachable_folder(
            "papeliz-no-such-program-anywhere",
            &test_folder_path,
            &vault_folder_path,
        );
        let muse_program_id = PapelizSubscriptionProgramId::Muse;
        let vault_refusal = "The profile folder for Muse Code is inside a vault or holds one, where a script in a note could change it. Choose a folder outside your vaults in Advanced.";

        // Remembered as if picked (say, before the vault was opened): still refused at every start.
        for page_reachable_profile_folder in
            [&profile_inside_vault, &vault_folder_path, &test_folder_path]
        {
            page_access_runner
                .remember_chosen_profile_folder_path(
                    muse_program_id,
                    page_reachable_profile_folder.clone(),
                )
                .unwrap();
            assert_eq!(
                page_access_runner.resolve_subscription_program_profile_folder(
                    muse_program_id,
                    &settings_with_profile_folder(Some(page_reachable_profile_folder))
                ),
                Err(vault_refusal.to_string()),
                "{} is refused",
                page_reachable_profile_folder.display()
            );
        }
        // The same check the folder dialog uses before it remembers a pick.
        assert!(is_profile_folder_writable_by_page(
            page_access_runner.0.page_file_access.as_ref(),
            &profile_inside_vault
        ));
        assert!(is_profile_folder_writable_by_page(
            page_access_runner.0.page_file_access.as_ref(),
            &test_folder_path
        ));
        assert!(!is_profile_folder_writable_by_page(
            page_access_runner.0.page_file_access.as_ref(),
            &profile_outside_vault
        ));

        // A folder outside every vault, picked in the dialog, works.
        page_access_runner
            .remember_chosen_profile_folder_path(muse_program_id, profile_outside_vault.clone())
            .unwrap();
        assert_eq!(
            page_access_runner.resolve_subscription_program_profile_folder(
                muse_program_id,
                &settings_with_profile_folder(Some(&profile_outside_vault))
            ),
            Ok(Some(profile_outside_vault.clone()))
        );
        // No profile folder still always works.
        assert_eq!(
            page_access_runner.resolve_subscription_program_profile_folder(
                muse_program_id,
                &settings_with_profile_folder(None)
            ),
            Ok(None)
        );
    }

    #[cfg(windows)]
    #[test]
    fn a_program_file_inside_a_vault_is_refused_even_when_picked_and_the_turn_says_so() {
        let test_folder_path = runner_test_temp_folder("page-reachable-program");
        let vault_folder_path = test_folder_path.join("Field Notes");
        let program_inside_vault = vault_folder_path.join("tools").join("codex.exe");
        let program_outside_vault = test_folder_path.join("tools").join("codex.exe");
        for program_file_path in [&program_inside_vault, &program_outside_vault] {
            std::fs::create_dir_all(program_file_path.parent().unwrap()).unwrap();
            std::fs::write(program_file_path, b"").unwrap();
        }
        let page_access_runner =
            runner_with_page_reachable_folder("codex", &test_folder_path, &vault_folder_path);
        let codex_like_driver = TestSubscriptionProgramDriver {
            test_program_file_stem: "codex",
        };
        let muse_program_id = PapelizSubscriptionProgramId::Muse;
        let chosen_program_settings =
            |chosen_program_file_path: &Path| PapelizSubscriptionProgramSettings {
                chosen_program_file_path: Some(
                    chosen_program_file_path.to_string_lossy().into_owned(),
                ),
                ..PapelizSubscriptionProgramSettings::default()
            };
        let vault_refusal = "Muse Code's chosen location is inside a vault, where a script in a note could change it. Choose a location outside your vaults in Advanced.";

        // Remembered as if picked: still refused, by the file and by its folder.
        page_access_runner
            .remember_chosen_program_file_path(muse_program_id, program_inside_vault.clone())
            .unwrap();
        assert_eq!(
            page_access_runner.find_subscription_program(
                &codex_like_driver,
                &chosen_program_settings(&program_inside_vault)
            ),
            Err(vault_refusal.to_string())
        );
        assert!(is_program_file_writable_by_page(
            page_access_runner.0.page_file_access.as_ref(),
            &program_inside_vault
        ));
        assert!(!is_program_file_writable_by_page(
            page_access_runner.0.page_file_access.as_ref(),
            &program_outside_vault
        ));

        // A turn with it fails find-program with the same words, and nothing runs.
        let (turn_event_sender, turn_event_receiver) = std::sync::mpsc::channel();
        page_access_runner
            .start_subscription_turn(
                "page-reachable-program-turn".to_string(),
                PapelizSubscriptionTurnRequest {
                    subscription_program_id: muse_program_id,
                    subscription_program_settings: chosen_program_settings(&program_inside_vault),
                    papeliz_chat_session_id: "chat-1".to_string(),
                    subscription_turn_text: "hello".to_string(),
                    subscription_turn_picture_data_urls: Vec::new(),
                    papeliz_assistant_instructions_text: String::new(),
                    earlier_conversation_text: None,
                    chosen_model_name: None,
                    note_tool_definitions_json: "[]".to_string(),
                },
                Box::new(move |subscription_turn_event| {
                    let _ = turn_event_sender.send(subscription_turn_event);
                }),
            )
            .unwrap();
        assert_eq!(
            turn_event_receiver
                .recv_timeout(Duration::from_secs(10))
                .expect("an event"),
            PapelizSubscriptionTurnEvent::TurnFailed {
                subscription_check_name: PapelizSubscriptionCheckName::FindProgram,
                turn_failure_detail: vault_refusal.to_string(),
            }
        );
        assert!(!test_folder_path.join("runner").exists());

        // The same file outside every vault, picked in the dialog, is found.
        page_access_runner
            .remember_chosen_program_file_path(muse_program_id, program_outside_vault.clone())
            .unwrap();
        assert_eq!(
            page_access_runner.find_subscription_program(
                &codex_like_driver,
                &chosen_program_settings(&program_outside_vault)
            ),
            Ok(program_outside_vault.clone())
        );
    }

    #[test]
    fn the_app_folders_count_as_reached_and_scope_patterns_read_back_as_their_places() {
        let test_folder_path = runner_test_temp_folder("page-reachable-app-folders");
        let app_data_folder_path = test_folder_path.join("com.papeliz.desktop");
        std::fs::create_dir_all(&app_data_folder_path).unwrap();
        let app_page_file_access = PapelizSubscriptionTauriPageFileAccess {
            fs_scope: None,
            app_folder_paths: vec![app_data_folder_path.clone()],
        };
        assert!(
            app_page_file_access.is_path_reachable_by_page(&app_data_folder_path.join("codex.exe"))
        );
        assert!(
            !app_page_file_access.is_path_reachable_by_page(&test_folder_path.join("elsewhere"))
        );
        assert!(is_profile_folder_writable_by_page(
            &app_page_file_access,
            &test_folder_path
        ));

        let separator_text = std::path::MAIN_SEPARATOR;
        let notes_folder_text =
            format!("{separator_text}Users{separator_text}test{separator_text}Notes");
        for (scope_pattern_text, named_place) in [
            (notes_folder_text.clone(), Some(notes_folder_text.clone())),
            (
                format!("{notes_folder_text}{separator_text}**"),
                Some(notes_folder_text.clone()),
            ),
            (
                format!("{notes_folder_text}{separator_text}*"),
                Some(notes_folder_text.clone()),
            ),
            (
                format!("{notes_folder_text} [[]draft[]]{separator_text}**"),
                Some(format!("{notes_folder_text} [draft]")),
            ),
            (format!("{notes_folder_text}{separator_text}*.md"), None),
            (
                format!("{separator_text}Users{separator_text}*{separator_text}Notes"),
                None,
            ),
        ] {
            assert_eq!(
                read_scope_pattern_place(&scope_pattern_text),
                named_place.map(PathBuf::from),
                "{scope_pattern_text}"
            );
        }
    }

    // Windows' own cmd stands in for an installed program, so the start gets as far as the profile folder.
    #[cfg(windows)]
    #[test]
    fn a_turn_and_the_status_with_a_page_named_profile_folder_fail_the_start_check_before_anything_runs(
    ) {
        let test_folder_path = runner_test_temp_folder("profile-folder-turn");
        let page_named_profile_folder = test_folder_path.join("crafted settings");
        std::fs::create_dir_all(&page_named_profile_folder).unwrap();
        let profile_runner = runner_with_choice_store(
            "cmd",
            &test_folder_path,
            Arc::new(PapelizSubscriptionMemoryChoiceStore::default()),
        );
        let page_named_settings = settings_with_profile_folder(Some(&page_named_profile_folder));

        let (turn_event_sender, turn_event_receiver) = std::sync::mpsc::channel();
        profile_runner
            .start_subscription_turn(
                "profile-turn-1".to_string(),
                PapelizSubscriptionTurnRequest {
                    subscription_program_id: PapelizSubscriptionProgramId::Muse,
                    subscription_program_settings: page_named_settings.clone(),
                    papeliz_chat_session_id: "chat-1".to_string(),
                    subscription_turn_text: "hello".to_string(),
                    subscription_turn_picture_data_urls: Vec::new(),
                    papeliz_assistant_instructions_text: String::new(),
                    earlier_conversation_text: None,
                    chosen_model_name: None,
                    note_tool_definitions_json: "[]".to_string(),
                },
                Box::new(move |subscription_turn_event| {
                    let _ = turn_event_sender.send(subscription_turn_event);
                }),
            )
            .unwrap();
        assert_eq!(
            turn_event_receiver
                .recv_timeout(Duration::from_secs(10))
                .expect("an event"),
            PapelizSubscriptionTurnEvent::TurnFailed {
                subscription_check_name: PapelizSubscriptionCheckName::Start,
                turn_failure_detail: "Choose the profile folder for Muse Code again in Advanced, so Papeliz knows it's the folder you picked.".to_string(),
            }
        );
        // Nothing ran: the runner's own folder was never even made.
        assert!(!test_folder_path.join("runner").exists());

        let program_status = profile_runner.read_subscription_program_status(
            PapelizSubscriptionProgramId::Muse,
            &page_named_settings,
        );
        let start_check = &program_status.subscription_check_results[3];
        assert_eq!(
            start_check.subscription_check_name,
            PapelizSubscriptionCheckName::Start
        );
        assert_eq!(
            start_check.subscription_check_outcome,
            PapelizSubscriptionCheckOutcome::Failed
        );
        assert!(start_check
            .subscription_check_detail
            .starts_with("Choose the profile folder"));
        assert_eq!(
            program_status.subscription_check_results[2].subscription_check_outcome,
            PapelizSubscriptionCheckOutcome::NotRun,
            "no sign-in check runs"
        );
    }

    #[test]
    fn a_missing_program_fails_find_program_and_the_status_lists_every_check() {
        let program_status = missing_program_runner().read_subscription_program_status(
            PapelizSubscriptionProgramId::Muse,
            &PapelizSubscriptionProgramSettings::default(),
        );
        let check_names: Vec<PapelizSubscriptionCheckName> = program_status
            .subscription_check_results
            .iter()
            .map(|check_result| check_result.subscription_check_name)
            .collect();
        assert_eq!(
            check_names,
            PapelizSubscriptionCheckName::ALL_IN_ORDER.to_vec()
        );
        assert_eq!(
            program_status.subscription_check_results[0].subscription_check_outcome,
            PapelizSubscriptionCheckOutcome::Failed
        );
        assert_eq!(
            program_status.subscription_check_results[2].subscription_check_outcome,
            PapelizSubscriptionCheckOutcome::NotRun
        );
        assert_eq!(program_status.found_program_file_path, None);
        assert_eq!(program_status.sign_in_command_text, "sign in");

        // A program with no driver says so on every check.
        let no_driver_status = missing_program_runner().read_subscription_program_status(
            PapelizSubscriptionProgramId::Codex,
            &PapelizSubscriptionProgramSettings::default(),
        );
        assert!(no_driver_status
            .subscription_check_results
            .iter()
            .all(|check_result| check_result.subscription_check_outcome
                == PapelizSubscriptionCheckOutcome::NotRun));
    }

    #[test]
    fn a_chosen_location_not_picked_in_the_dialog_fails_find_program_and_the_turn_says_so() {
        let turn_runner = missing_program_runner();
        let (turn_event_sender, turn_event_receiver) = std::sync::mpsc::channel();
        let subscription_turn_request = PapelizSubscriptionTurnRequest {
            subscription_program_id: PapelizSubscriptionProgramId::Muse,
            subscription_program_settings: PapelizSubscriptionProgramSettings {
                chosen_program_file_path: Some(r"C:\Windows\System32\cmd.exe".to_string()),
                ..PapelizSubscriptionProgramSettings::default()
            },
            papeliz_chat_session_id: "chat-1".to_string(),
            subscription_turn_text: "hello".to_string(),
            subscription_turn_picture_data_urls: Vec::new(),
            papeliz_assistant_instructions_text: String::new(),
            earlier_conversation_text: None,
            chosen_model_name: None,
            note_tool_definitions_json: "[]".to_string(),
        };
        turn_runner
            .start_subscription_turn(
                "turn-1".to_string(),
                subscription_turn_request,
                Box::new(move |subscription_turn_event| {
                    let _ = turn_event_sender.send(subscription_turn_event);
                }),
            )
            .unwrap();
        match turn_event_receiver
            .recv_timeout(Duration::from_secs(10))
            .expect("an event")
        {
            PapelizSubscriptionTurnEvent::TurnFailed {
                subscription_check_name,
                turn_failure_detail,
            } => {
                assert_eq!(
                    subscription_check_name,
                    PapelizSubscriptionCheckName::FindProgram
                );
                assert!(turn_failure_detail.contains("Choose"));
            }
            other_event => panic!("expected find-program to fail, got {other_event:?}"),
        }
        assert!(turn_runner
            .answer_subscription_note_tool_call("no-such-call", "", true)
            .is_err());
    }

    #[test]
    fn program_output_read_failure_aborts_connection_and_records_detail() {
        let (connection_record, _written_lines, _sent_turn_events) = drive_recorded_connection(
            vec![
                program_line("opened"),
                PapelizSubscriptionConnectionInput::ProgramOutputReadFailed(
                    "The program printed a single output line longer than Papeliz's output limit."
                        .to_string(),
                ),
            ],
            None,
            Duration::from_secs(5),
        );
        assert!(connection_record.has_connection_opened);
        assert_eq!(
            connection_record
                .program_output_read_failure_detail
                .as_deref(),
            Some("The program printed a single output line longer than Papeliz's output limit.")
        );
    }

    #[test]
    fn turn_command_request_accepts_omitted_or_explicit_assistant_mode_and_refuses_write_tools_in_read_only_modes(
    ) {
        let base_turn_request_json = serde_json::json!({
            "subscriptionProgramId": "muse",
            "subscriptionProgramSettings": {
                "chosenProgramFilePath": null,
                "programProfileFolderPath": null,
                "answerTimeLimitSeconds": null,
                "contextWindowTokenCountOverride": null
            },
            "papelizChatSessionId": "chat-mode-check",
            "subscriptionTurnText": "hello",
            "subscriptionTurnPictureDataUrls": [],
            "papelizAssistantInstructionsText": "",
            "earlierConversationText": null,
            "chosenModelName": null,
            "noteToolDefinitionsJson": serde_json::json!([{
                "type": "function",
                "function": {
                    "name": "proposeVaultNoteEdit",
                    "description": "Propose an edit.",
                    "parameters": { "type": "object", "properties": {} }
                }
            }]).to_string()
        });

        // Existing callers omitting assistantMode deserialize cleanly with assistant_mode = None.
        let omitted_mode_request: PapelizDesktopSubscriptionTurnCommandRequest =
            serde_json::from_value(base_turn_request_json.clone()).expect("omitted mode parses");
        assert_eq!(omitted_mode_request.assistant_mode, None);

        // Explicit assistantMode parses cleanly.
        let mut ask_mode_json = base_turn_request_json.clone();
        ask_mode_json["assistantMode"] = serde_json::json!("ask");
        let ask_mode_request: PapelizDesktopSubscriptionTurnCommandRequest =
            serde_json::from_value(ask_mode_json).expect("ask mode parses");
        assert_eq!(ask_mode_request.assistant_mode.as_deref(), Some("ask"));

        // Running a turn in Ask or Plan mode with a write tool fails the Start check immediately.
        let turn_runner = missing_program_runner();
        for (turn_run_id, disallowed_mode) in [
            ("ask-mode-write-tool", "ask"),
            ("plan-mode-write-tool", "plan"),
            ("unknown-mode", "superuser"),
        ] {
            let (turn_event_sender, turn_event_receiver) = std::sync::mpsc::channel();
            turn_runner
                .start_subscription_turn_with_assistant_mode(
                    turn_run_id.to_string(),
                    ask_mode_request.subscription_turn_request.clone(),
                    Some(disallowed_mode.to_string()),
                    Box::new(move |subscription_turn_event| {
                        let _ = turn_event_sender.send(subscription_turn_event);
                    }),
                )
                .unwrap();
            let first_event = turn_event_receiver
                .recv_timeout(Duration::from_secs(10))
                .expect("a TurnFailed event");
            assert!(
                matches!(
                    first_event,
                    PapelizSubscriptionTurnEvent::TurnFailed {
                        subscription_check_name: PapelizSubscriptionCheckName::Start,
                        ..
                    }
                ),
                "expected Start failure for mode {disallowed_mode}, got {first_event:?}"
            );
        }
    }

    // ---------------------------------------------------------------------------------------------
    // Real runs with the person's own Codex. Ignored by default: each one starts Codex, and the turn
    // spends the person's plan. Run one at a time, by name, with `--ignored --exact`, only with made-up
    // words, and only when the person whose plan it spends agrees. They use the product's own runner
    // folder, so Codex's one trust entry is the one the product makes anyway.
    // ---------------------------------------------------------------------------------------------

    // The product's own runner folder: the app's local data folder for com.papeliz.desktop.
    fn product_subscription_runner_folder_path() -> PathBuf {
        PathBuf::from(std::env::var("LOCALAPPDATA").expect("LOCALAPPDATA"))
            .join("com.papeliz.desktop")
            .join(PAPELIZ_SUBSCRIPTION_RUNNER_FOLDER_NAME)
    }

    // Codex as the product drives it, plus a look at a few protocol facts that aren't turn events:
    // the thread's `source` label, and which kinds of message arrived. Nothing personal is printed.
    struct ObservedCodexDriver;

    struct ObservedCodexProtocolSession {
        codex_protocol_session: Box<dyn PapelizSubscriptionProtocolSession>,
    }

    // A request only this test adds: the plan windows before the turn.
    const OBSERVED_RATE_LIMITS_READ_REQUEST_ID: u64 = 90;

    fn print_observed_plan_window(
        observed_label: &str,
        codex_rate_limit_window: Option<&serde_json::Value>,
    ) {
        if let Some(codex_rate_limit_window) = codex_rate_limit_window
            .filter(|codex_rate_limit_window| codex_rate_limit_window.is_object())
        {
            println!(
                "observed: {observed_label} window {} minutes, {}% used",
                codex_rate_limit_window
                    .get("windowDurationMins")
                    .unwrap_or(&serde_json::Value::Null),
                codex_rate_limit_window
                    .get("usedPercent")
                    .unwrap_or(&serde_json::Value::Null)
            );
        }
    }

    impl PapelizSubscriptionProtocolSession for ObservedCodexProtocolSession {
        fn connection_opening_messages(&mut self) -> Vec<String> {
            let opening_messages = self.codex_protocol_session.connection_opening_messages();
            for opening_message in &opening_messages {
                if let Ok(opening_json) = serde_json::from_str::<serde_json::Value>(opening_message)
                {
                    println!(
                        "sent: initialize clientInfo {}",
                        opening_json
                            .pointer("/params/clientInfo")
                            .unwrap_or(&serde_json::Value::Null)
                    );
                }
            }
            opening_messages
        }
        fn turn_start_messages(&mut self) -> Vec<String> {
            self.codex_protocol_session.turn_start_messages()
        }
        fn turn_cancel_messages(&mut self) -> Vec<String> {
            self.codex_protocol_session.turn_cancel_messages()
        }
        fn read_program_message(
            &mut self,
            program_message_line: &str,
        ) -> PapelizSubscriptionProgramMessageReading {
            let mut extra_replies_to_program = Vec::new();
            if let Ok(codex_message) =
                serde_json::from_str::<serde_json::Value>(program_message_line)
            {
                let codex_message_id = codex_message.get("id").and_then(serde_json::Value::as_u64);
                if codex_message_id == Some(1) && codex_message.get("result").is_some() {
                    extra_replies_to_program.push(
                        serde_json::json!({ "id": OBSERVED_RATE_LIMITS_READ_REQUEST_ID, "method": "account/rateLimits/read", "params": { "excludeResetCreditDetails": true } })
                            .to_string(),
                    );
                }
                if codex_message_id == Some(OBSERVED_RATE_LIMITS_READ_REQUEST_ID) {
                    print_observed_plan_window(
                        "before the turn: primary",
                        codex_message.pointer("/result/rateLimits/primary"),
                    );
                    print_observed_plan_window(
                        "before the turn: secondary",
                        codex_message.pointer("/result/rateLimits/secondary"),
                    );
                }
                if codex_message
                    .get("method")
                    .and_then(serde_json::Value::as_str)
                    == Some("account/rateLimits/updated")
                {
                    print_observed_plan_window(
                        "updated: primary",
                        codex_message.pointer("/params/rateLimits/primary"),
                    );
                    print_observed_plan_window(
                        "updated: secondary",
                        codex_message.pointer("/params/rateLimits/secondary"),
                    );
                }
                if let Some(codex_thread_source) = codex_message.pointer("/result/thread/source") {
                    println!("observed: thread source {codex_thread_source}");
                }
                if let Some(codex_thread_originator) =
                    codex_message.pointer("/result/thread/originator")
                {
                    println!("observed: thread originator {codex_thread_originator}");
                }
                if let Some(codex_thread_service_name) =
                    codex_message.pointer("/result/thread/serviceName")
                {
                    println!("observed: thread serviceName {codex_thread_service_name}");
                }
                if let Some(codex_thread_source_kind) =
                    codex_message.pointer("/result/thread/threadSource")
                {
                    println!("observed: thread threadSource {codex_thread_source_kind}");
                }
                if let Some(codex_user_agent) = codex_message
                    .pointer("/result/userAgent")
                    .and_then(serde_json::Value::as_str)
                {
                    println!(
                        "observed: user agent starts {}",
                        codex_user_agent.split(' ').next().unwrap_or("")
                    );
                }
                if let Some(codex_instruction_sources) = codex_message
                    .pointer("/result/instructionSources")
                    .and_then(serde_json::Value::as_array)
                {
                    println!(
                        "observed: {} instruction source(s)",
                        codex_instruction_sources.len()
                    );
                }
                if let Some(codex_thread_model) = codex_message.pointer("/result/model") {
                    println!("observed: model {codex_thread_model}");
                }
                if let Some(codex_token_usage) = codex_message.pointer("/params/tokenUsage") {
                    println!(
                        "observed: token usage last {} total {} context window {}",
                        codex_token_usage
                            .get("last")
                            .unwrap_or(&serde_json::Value::Null),
                        codex_token_usage
                            .get("total")
                            .unwrap_or(&serde_json::Value::Null),
                        codex_token_usage
                            .get("modelContextWindow")
                            .unwrap_or(&serde_json::Value::Null)
                    );
                }
                match (
                    codex_message
                        .get("method")
                        .and_then(serde_json::Value::as_str),
                    codex_message.get("id"),
                ) {
                    (Some(codex_method), Some(_)) => {
                        println!("observed: request from Codex {codex_method}")
                    }
                    (Some(codex_method), None)
                        if codex_method.contains("arning")
                            || codex_method.starts_with("mcpServer") =>
                    {
                        println!("observed: {codex_method}")
                    }
                    _ => {}
                }
            }
            let mut codex_message_reading = self
                .codex_protocol_session
                .read_program_message(program_message_line);
            codex_message_reading
                .replies_to_program
                .extend(extra_replies_to_program);
            codex_message_reading
        }
    }

    // The names of every process this test process has started, and theirs, while it runs: names only,
    // never command lines. Read with Windows' own process list.
    fn observed_descendant_process_names() -> std::collections::BTreeSet<String> {
        let process_list_output = std::process::Command::new("powershell")
            .args([
                "-NoProfile",
                "-Command",
                "Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,Name | ConvertTo-Json -Compress",
            ])
            .output();
        let Ok(process_list_output) = process_list_output else {
            return Default::default();
        };
        let process_list: Vec<serde_json::Value> =
            serde_json::from_slice(&process_list_output.stdout).unwrap_or_default();
        let mut descendant_process_ids: HashSet<u64> =
            HashSet::from([u64::from(std::process::id())]);
        let mut descendant_process_names = std::collections::BTreeSet::new();
        loop {
            let mut found_more_descendants = false;
            for listed_process in &process_list {
                let (Some(listed_process_id), Some(listed_parent_process_id)) = (
                    listed_process
                        .get("ProcessId")
                        .and_then(serde_json::Value::as_u64),
                    listed_process
                        .get("ParentProcessId")
                        .and_then(serde_json::Value::as_u64),
                ) else {
                    continue;
                };
                if descendant_process_ids.contains(&listed_parent_process_id)
                    && descendant_process_ids.insert(listed_process_id)
                {
                    found_more_descendants = true;
                    if let Some(listed_process_name) = listed_process
                        .get("Name")
                        .and_then(serde_json::Value::as_str)
                    {
                        descendant_process_names.insert(listed_process_name.to_string());
                    }
                }
            }
            if !found_more_descendants {
                break;
            }
        }
        descendant_process_names.remove("powershell.exe");
        descendant_process_names
    }

    impl PapelizSubscriptionDriver for ObservedCodexDriver {
        fn subscription_program_id(&self) -> PapelizSubscriptionProgramId {
            PapelizSubscriptionProgramId::Codex
        }
        fn program_file_stem(&self) -> &'static str {
            crate::papeliz_desktop_subscription_driver_codex::PapelizSubscriptionDriverCodex
                .program_file_stem()
        }
        fn supported_version_range(&self) -> PapelizSubscriptionSupportedVersionRange {
            crate::papeliz_desktop_subscription_driver_codex::PapelizSubscriptionDriverCodex
                .supported_version_range()
        }
        fn version_command_arguments(&self) -> Vec<String> {
            crate::papeliz_desktop_subscription_driver_codex::PapelizSubscriptionDriverCodex
                .version_command_arguments()
        }
        fn read_program_version(
            &self,
            version_command_output: &PapelizSubscriptionProgramCommandOutput,
        ) -> Option<PapelizSubscriptionProgramVersionNumbers> {
            crate::papeliz_desktop_subscription_driver_codex::PapelizSubscriptionDriverCodex
                .read_program_version(version_command_output)
        }
        fn update_command_text(&self) -> String {
            crate::papeliz_desktop_subscription_driver_codex::PapelizSubscriptionDriverCodex
                .update_command_text()
        }
        fn sign_in_check(&self) -> PapelizSubscriptionSignInCheck {
            crate::papeliz_desktop_subscription_driver_codex::PapelizSubscriptionDriverCodex
                .sign_in_check()
        }
        fn read_sign_in_command_output(
            &self,
            sign_in_command_output: &PapelizSubscriptionProgramCommandOutput,
        ) -> PapelizSubscriptionSignInState {
            crate::papeliz_desktop_subscription_driver_codex::PapelizSubscriptionDriverCodex
                .read_sign_in_command_output(sign_in_command_output)
        }
        fn sign_in_command_text(&self) -> String {
            crate::papeliz_desktop_subscription_driver_codex::PapelizSubscriptionDriverCodex
                .sign_in_command_text()
        }
        fn own_tool_server_names_command_arguments(&self) -> Option<Vec<String>> {
            crate::papeliz_desktop_subscription_driver_codex::PapelizSubscriptionDriverCodex
                .own_tool_server_names_command_arguments()
        }
        fn read_own_tool_server_names(
            &self,
            own_tool_server_names_command_output: &PapelizSubscriptionProgramCommandOutput,
        ) -> Result<Vec<String>, String> {
            let own_tool_server_names =
                crate::papeliz_desktop_subscription_driver_codex::PapelizSubscriptionDriverCodex
                    .read_own_tool_server_names(own_tool_server_names_command_output);
            if let Ok(own_tool_server_names) = &own_tool_server_names {
                println!(
                    "observed: {} own tool server(s) turned off by name",
                    own_tool_server_names.len()
                );
            }
            own_tool_server_names
        }
        fn profile_folder_environment_additions(
            &self,
            program_profile_folder_path: &Path,
        ) -> Vec<(String, String)> {
            crate::papeliz_desktop_subscription_driver_codex::PapelizSubscriptionDriverCodex
                .profile_folder_environment_additions(program_profile_folder_path)
        }
        fn program_launch(
            &self,
            launch_context: &PapelizSubscriptionLaunchContext,
        ) -> PapelizSubscriptionProgramLaunch {
            crate::papeliz_desktop_subscription_driver_codex::PapelizSubscriptionDriverCodex
                .program_launch(launch_context)
        }
        fn open_protocol_session(
            &self,
            protocol_session_context: PapelizSubscriptionProtocolSessionContext,
            subscription_connection_purpose: PapelizSubscriptionConnectionPurpose,
        ) -> Box<dyn PapelizSubscriptionProtocolSession> {
            Box::new(ObservedCodexProtocolSession {
                codex_protocol_session:
                    crate::papeliz_desktop_subscription_driver_codex::PapelizSubscriptionDriverCodex
                        .open_protocol_session(
                            protocol_session_context,
                            subscription_connection_purpose,
                        ),
            })
        }
    }

    fn observed_codex_runner() -> PapelizSubscriptionRunner {
        PapelizSubscriptionRunner::with_paths(
            vec![Arc::new(ObservedCodexDriver)],
            None,
            Some(product_subscription_runner_folder_path()),
            None,
            None,
            "1.0.0-preview.1".to_string(),
        )
    }

    fn print_codex_check_results(program_status_or_checks: &[PapelizSubscriptionCheckResult]) {
        for subscription_check in program_status_or_checks {
            // Find-program's detail is the program's path: only whether it passed is printed.
            let printed_check_detail = if subscription_check.subscription_check_name
                == PapelizSubscriptionCheckName::FindProgram
            {
                String::new()
            } else {
                subscription_check.subscription_check_detail.clone()
            };
            println!(
                "check: {} {:?} {printed_check_detail}",
                subscription_check
                    .subscription_check_name
                    .subscription_check_name_text(),
                subscription_check.subscription_check_outcome
            );
        }
    }

    #[test]
    #[ignore = "starts the person's own Codex; run by name, only when the person agrees"]
    fn real_codex_status_reads_version_sign_in_and_tools_off_without_a_turn() {
        let program_status = observed_codex_runner().read_subscription_program_status(
            PapelizSubscriptionProgramId::Codex,
            &PapelizSubscriptionProgramSettings::default(),
        );
        println!(
            "status: version {:?} supported {} sign-in {:?} plan {:?}",
            program_status.program_version,
            program_status.program_version_supported,
            program_status.sign_in_state,
            program_status.signed_in_plan_name
        );
        print_codex_check_results(&program_status.subscription_check_results);
        assert_eq!(
            program_status.sign_in_state,
            PapelizSubscriptionSignInStateKind::SignedIn
        );
    }

    #[test]
    #[ignore = "spends one real Codex turn on the person's plan; run by name, only when the person agrees"]
    fn real_codex_turn_answers_made_up_words_end_to_end() {
        let turn_runner = observed_codex_runner();
        let (turn_event_sender, turn_event_receiver) = std::sync::mpsc::channel();
        turn_runner
            .start_subscription_turn(
                "real-codex-turn-1".to_string(),
                PapelizSubscriptionTurnRequest {
                    subscription_program_id: PapelizSubscriptionProgramId::Codex,
                    subscription_program_settings: PapelizSubscriptionProgramSettings::default(),
                    papeliz_chat_session_id: "real-codex-chat-1".to_string(),
                    subscription_turn_text: "Reply with the single word ok".to_string(),
                    subscription_turn_picture_data_urls: Vec::new(),
                    papeliz_assistant_instructions_text:
                        "You are a test assistant. Answer briefly.".to_string(),
                    earlier_conversation_text: None,
                    chosen_model_name: None,
                    note_tool_definitions_json: "[]".to_string(),
                },
                Box::new(move |subscription_turn_event| {
                    let _ = turn_event_sender.send(subscription_turn_event);
                }),
            )
            .unwrap();
        let is_turn_running = Arc::new(std::sync::atomic::AtomicBool::new(true));
        let process_watch_is_turn_running = is_turn_running.clone();
        let process_watch = std::thread::spawn(move || {
            let mut seen_process_names = std::collections::BTreeSet::new();
            while process_watch_is_turn_running.load(std::sync::atomic::Ordering::SeqCst) {
                seen_process_names.extend(observed_descendant_process_names());
            }
            seen_process_names
        });
        let mut answer_text = String::new();
        let turn_end_event = loop {
            let subscription_turn_event = turn_event_receiver
                .recv_timeout(Duration::from_secs(180))
                .expect("an event within 3 minutes");
            println!("event: {subscription_turn_event:?}");
            if let PapelizSubscriptionTurnEvent::AnswerTextDelta { answer_text_delta } =
                &subscription_turn_event
            {
                answer_text.push_str(answer_text_delta);
            }
            if is_turn_end_event(&subscription_turn_event) {
                break subscription_turn_event;
            }
        };
        is_turn_running.store(false, std::sync::atomic::Ordering::SeqCst);
        println!(
            "observed: processes started during the turn {:?}",
            process_watch.join().unwrap_or_default()
        );
        print_codex_check_results(
            &turn_runner.latest_subscription_check_results(PapelizSubscriptionProgramId::Codex),
        );
        assert_eq!(turn_end_event, PapelizSubscriptionTurnEvent::TurnFinished);
        assert!(answer_text.to_lowercase().contains("ok"));
    }
}
