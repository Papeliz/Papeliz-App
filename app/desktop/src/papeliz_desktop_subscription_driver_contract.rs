// The shape every subscription driver shares, and what crosses between the page and the runner.
//
// A subscription is the person's own AI program (Codex, Muse Code, Grok Build, OpenCode), installed
// and signed in there by the person. Papeliz starts that program on this computer and talks to it
// over stdin and stdout.
// - The runner (papeliz_desktop_subscription_runner.rs) owns the process: finding the program, its
//   working folder, the stdio lines, the timing and the stopping.
// - A driver (papeliz_desktop_subscription_driver_<program>.rs) knows only its program's protocol: the
//   version and sign-in checks, the fixed launch arguments, and how its messages read as turn events.
// - Every control is a named check, so a failure names its program and its check.
//
// The web side mirrors these names in camelCase, in
// app/web/src/modules/desktop/papeliz-desktop-subscriptions-contract.ts.

use std::path::PathBuf;

use serde::{Deserialize, Serialize};

// ---------------------------------------------------------------------------------------------------
// Names shared with the page
// ---------------------------------------------------------------------------------------------------

// The known programs. The page can ask only for one of these; any other name fails to read.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum PapelizSubscriptionProgramId {
    Codex,
    Muse,
    Grok,
    Opencode,
}

impl PapelizSubscriptionProgramId {
    // The name in the page's words, in log lines and in folder names: "codex", "muse", "grok",
    // "opencode".
    pub fn subscription_program_id_text(self) -> &'static str {
        match self {
            PapelizSubscriptionProgramId::Codex => "codex",
            PapelizSubscriptionProgramId::Muse => "muse",
            PapelizSubscriptionProgramId::Grok => "grok",
            PapelizSubscriptionProgramId::Opencode => "opencode",
        }
    }
}

// Every control the runner and a driver perform, each with its own result and log line.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum PapelizSubscriptionCheckName {
    // The program is on the PATH, or at the location picked with Choose Location.
    FindProgram,
    // Its version is inside the driver's tested range.
    Version,
    // The program's own sign-in status says someone is signed in.
    SignIn,
    // The program started in the runner's folder and answered.
    Start,
    // The program's own shell, file and web tools are off for this run.
    ToolsOff,
    // The turn ran to its end.
    Turn,
    // The program reported tokens or a plan window.
    Usage,
}

impl PapelizSubscriptionCheckName {
    pub fn subscription_check_name_text(self) -> &'static str {
        match self {
            PapelizSubscriptionCheckName::FindProgram => "find-program",
            PapelizSubscriptionCheckName::Version => "version",
            PapelizSubscriptionCheckName::SignIn => "sign-in",
            PapelizSubscriptionCheckName::Start => "start",
            PapelizSubscriptionCheckName::ToolsOff => "tools-off",
            PapelizSubscriptionCheckName::Turn => "turn",
            PapelizSubscriptionCheckName::Usage => "usage",
        }
    }

    // The order the Checks view lists them in.
    pub const ALL_IN_ORDER: [PapelizSubscriptionCheckName; 7] = [
        PapelizSubscriptionCheckName::FindProgram,
        PapelizSubscriptionCheckName::Version,
        PapelizSubscriptionCheckName::SignIn,
        PapelizSubscriptionCheckName::Start,
        PapelizSubscriptionCheckName::ToolsOff,
        PapelizSubscriptionCheckName::Turn,
        PapelizSubscriptionCheckName::Usage,
    ];
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum PapelizSubscriptionCheckOutcome {
    Passed,
    Failed,
    NotRun,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PapelizSubscriptionCheckResult {
    pub subscription_check_name: PapelizSubscriptionCheckName,
    pub subscription_check_outcome: PapelizSubscriptionCheckOutcome,
    // What the page shows beside the check. Empty when there is nothing to add.
    pub subscription_check_detail: String,
}

// The person's choices behind a subscription's gear (Settings › AI Provider › Advanced). Each is null
// until the person sets it.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PapelizSubscriptionProgramSettings {
    // A location picked with Choose Location. The runner accepts only a path that its own file dialog
    // gave back for this program, so the page can't name a program by itself.
    pub chosen_program_file_path: Option<String>,
    // Optional custom settings folder (for example, a separate work profile), never a token. Passed
    // to the program the way the program reads it (Codex: CODEX_HOME, Grok Build: GROK_HOME).
    // Papeliz never switches it by itself.
    pub program_profile_folder_path: Option<String>,
    // The longest the runner waits for any message from the program during a turn.
    pub answer_time_limit_seconds: Option<u64>,
    // Replaces the context window the program reports, in each token-usage event.
    pub context_window_token_count_override: Option<u64>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum PapelizSubscriptionSignInStateKind {
    SignedIn,
    NotSignedIn,
    Unknown,
}

// What the Settings status card and its Checks view show for one program.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PapelizSubscriptionProgramStatus {
    pub subscription_program_id: PapelizSubscriptionProgramId,
    // Where the program was found (the PATH or the chosen location), or null when it wasn't.
    pub found_program_file_path: Option<String>,
    // As the program reports it, for example "0.162.1"; null when it couldn't be read.
    pub program_version: Option<String>,
    pub program_version_supported: bool,
    pub sign_in_state: PapelizSubscriptionSignInStateKind,
    // The plan's name where the program reports it.
    pub signed_in_plan_name: Option<String>,
    // The program's own sign-in command, for the person to copy, for example "codex login".
    pub sign_in_command_text: String,
    // The program's own update command, for the person to copy. Papeliz never updates a program itself.
    pub update_command_text: String,
    // Every check, in PapelizSubscriptionCheckName::ALL_IN_ORDER. The status runs the first ones; the
    // later ones carry the last turn's results in this app session, or not-run.
    pub subscription_check_results: Vec<PapelizSubscriptionCheckResult>,
}

// One turn the page asks for. The page sends no command line and no program path of its own: only the
// program's ID, its settings and the turn's words.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PapelizSubscriptionTurnRequest {
    pub subscription_program_id: PapelizSubscriptionProgramId,
    pub subscription_program_settings: PapelizSubscriptionProgramSettings,
    pub papeliz_chat_session_id: String,
    // The person's new message.
    pub subscription_turn_text: String,
    // Pictures sent with the message, as `data:image/...;base64,...` URLs.
    pub subscription_turn_picture_data_urls: Vec<String>,
    // Papeliz's own instructions for the assistant, added to the program's own prompt.
    pub papeliz_assistant_instructions_text: String,
    // The chat so far, as text, since every turn starts a fresh program session. Null on a first message.
    pub earlier_conversation_text: Option<String>,
    // A model the person picked; null keeps the program's own choice.
    pub chosen_model_name: Option<String>,
    // The seven note tools' definitions (papelizAssistantVaultToolDefinitions), as JSON text: an array
    // of `{ type: "function", function: { name, description, parameters } }`.
    pub note_tool_definitions_json: String,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum PapelizSubscriptionPlanWindowKind {
    FiveHour,
    Weekly,
    SevenDay,
}

// What the runner streams to the page during a turn, in order. A turn ends with exactly one
// TurnFinished or TurnFailed.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(
    tag = "subscriptionTurnEventKind",
    rename_all = "kebab-case",
    rename_all_fields = "camelCase"
)]
pub enum PapelizSubscriptionTurnEvent {
    // More of the answer's text.
    AnswerTextDelta {
        answer_text_delta: String,
    },
    // The program called one of Papeliz's note tools. The page runs it and answers with
    // answer_papeliz_desktop_subscription_note_tool_call. IDs are unique across turns.
    NoteToolCall {
        note_tool_call_id: String,
        note_tool_name: String,
        // The tool's arguments as JSON text, for example `{"vaultNoteRelativePath":"Garden.md"}`.
        note_tool_arguments_json: String,
    },
    // One model call's tokens. A turn can hold several: add them up for the turn, and the latest input
    // count is how full the context is.
    TokenUsage {
        input_token_count: u64,
        output_token_count: u64,
        // The context window, or the person's override of it; null when neither is known.
        context_window_token_count: Option<u64>,
    },
    // One of the plan's limit windows, as the program reports it.
    PlanWindow {
        plan_window_kind: PapelizSubscriptionPlanWindowKind,
        plan_window_used_percent: f64,
        // When the window resets, in milliseconds since 1970; null when not reported.
        plan_window_resets_at: Option<i64>,
    },
    TurnFinished,
    // The check that failed, and what happened, in words the page can show.
    TurnFailed {
        subscription_check_name: PapelizSubscriptionCheckName,
        turn_failure_detail: String,
    },
}

// ---------------------------------------------------------------------------------------------------
// The note tool server (built in papeliz_desktop_subscription_note_tool_server*.rs)
// ---------------------------------------------------------------------------------------------------

// How a program starts Papeliz's note tool server over MCP (stdio): the command, its arguments and its
// environment. `build_papeliz_note_tool_server_launch(...)` in the note tool server's files makes it.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct PapelizNoteToolServerLaunch {
    pub note_tool_server_command_path: PathBuf,
    pub note_tool_server_arguments: Vec<String>,
    // Added to the server's environment, for example the local link's name and the turn's own secret.
    pub note_tool_server_environment: Vec<(String, String)>,
}

// A note tool call that reached the app from the note tool server over its local link.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct PapelizNoteToolCallFromServer {
    // Unique across turns, since the page answers by this ID alone.
    pub note_tool_call_id: String,
    pub note_tool_name: String,
    pub note_tool_arguments_json: String,
}

// What the runner gives the note tool server's files to open one turn's link.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct PapelizNoteToolServerLinkRequest {
    pub subscription_program_id: PapelizSubscriptionProgramId,
    pub papeliz_chat_session_id: String,
    pub note_tool_definitions_json: String,
}

// One turn's local link between the app and its note tool server. The runner opens one before it starts
// the program, and closes it when the turn ends.
pub trait PapelizNoteToolServerLink: Send + Sync {
    // How the program starts this turn's server: the runner hands it to the driver's launch.
    fn note_tool_server_launch(&self) -> PapelizNoteToolServerLaunch;
    // The page's answer to one call, sent back to the server and on to the program.
    fn answer_note_tool_call(
        &self,
        note_tool_call_id: &str,
        note_tool_outcome_text: &str,
        note_tool_call_succeeded: bool,
    ) -> Result<(), String>;
    // Ends the link: later calls fail, and the server's connection closes.
    fn close_note_tool_server_link(&self);
}

// Opens one turn's link. `on_note_tool_call` runs on the link's own thread, once for each call.
pub type PapelizNoteToolServerLinkOpener = fn(
    note_tool_server_link_request: PapelizNoteToolServerLinkRequest,
    on_note_tool_call: Box<dyn Fn(PapelizNoteToolCallFromServer) + Send + Sync>,
)
    -> Result<Box<dyn PapelizNoteToolServerLink>, String>;

// ---------------------------------------------------------------------------------------------------
// The driver
// ---------------------------------------------------------------------------------------------------

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct PapelizSubscriptionProgramVersionNumbers {
    pub major_version_number: u64,
    pub minor_version_number: u64,
    pub patch_version_number: u64,
}

// The versions a driver was tested with: from the lowest, up to but not including the first untested
// one. Outside it, the page says "this version isn't supported yet".
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct PapelizSubscriptionSupportedVersionRange {
    pub lowest_supported_version: PapelizSubscriptionProgramVersionNumbers,
    pub first_unsupported_version: PapelizSubscriptionProgramVersionNumbers,
}

impl PapelizSubscriptionSupportedVersionRange {
    pub fn includes_program_version(
        &self,
        program_version_numbers: PapelizSubscriptionProgramVersionNumbers,
    ) -> bool {
        program_version_numbers >= self.lowest_supported_version
            && program_version_numbers < self.first_unsupported_version
    }
}

// What a program command printed, for the drivers that read one (the version, a sign-in status).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct PapelizSubscriptionProgramCommandOutput {
    pub program_command_exit_code: Option<i32>,
    pub program_command_standard_output_text: String,
}

// How a driver learns whether someone is signed in, never from the program's files.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum PapelizSubscriptionSignInCheck {
    // A program command, read with read_sign_in_command_output (Muse: `muse usage --json`).
    ProgramCommand {
        sign_in_command_arguments: Vec<String>,
    },
    // Protocol messages inside a connection opened for SignInCheck (Codex: `account/read`). The session
    // reports the answer as PapelizSubscriptionProtocolProgress::SignInRead.
    ProtocolMessages,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum PapelizSubscriptionSignInState {
    SignedIn { signed_in_plan_name: Option<String> },
    NotSignedIn,
    Unknown,
}

// What a driver's launch is built from.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct PapelizSubscriptionLaunchContext {
    // The runner's own empty folder for this program, outside any Git repository.
    pub runner_working_folder_path: PathBuf,
    pub program_profile_folder_path: Option<PathBuf>,
    // Null when the turn has no note tools (a sign-in check), or the server isn't built in.
    pub note_tool_server_launch: Option<PapelizNoteToolServerLaunch>,
    // For Codex: the person's own tool servers, by name, each turned off for this run.
    pub own_tool_server_names_to_turn_off: Vec<String>,
}

// The fixed arguments and the environment additions a driver gives the runner. The person's own
// environment passes through unchanged apart from these.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct PapelizSubscriptionProgramLaunch {
    pub program_launch_arguments: Vec<String>,
    pub program_environment_additions: Vec<(String, String)>,
}

// What a protocol connection is opened for.
#[derive(Clone, Debug, PartialEq)]
pub enum PapelizSubscriptionConnectionPurpose {
    // Only the sign-in (and, where the protocol shows it before a turn, the tools-off check).
    SignInCheck,
    // One turn.
    Turn(Box<PapelizSubscriptionTurnRequest>),
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct PapelizSubscriptionProtocolSessionContext {
    pub runner_working_folder_path: PathBuf,
    // Papeliz's own version, for the client information a protocol asks for.
    pub papeliz_app_version_text: String,
    // The same launch as in PapelizSubscriptionLaunchContext, for a program that takes its tool servers
    // in a protocol message rather than on its command line (Muse: `session/start`'s `mcpServers`).
    pub note_tool_server_launch: Option<PapelizNoteToolServerLaunch>,
}

// Where a connection has got to, as a driver reads it from the program's messages.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum PapelizSubscriptionProtocolProgress {
    SignInRead {
        sign_in_state: PapelizSubscriptionSignInState,
    },
    // The protocol's own answer about the program's tools for this run.
    ToolsOffChecked {
        tools_off_check_passed: bool,
        tools_off_check_detail: String,
    },
    // The connection is ready: the runner sends turn_start_messages next.
    ConnectionOpened,
    // The turn's last event has been read: the runner ends the program.
    TurnEnded,
}

// What one message from the program comes to.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct PapelizSubscriptionProgramMessageReading {
    pub turn_events: Vec<PapelizSubscriptionTurnEvent>,
    // Lines to write back to the program, for example a permission request answered "deny".
    pub replies_to_program: Vec<String>,
    pub protocol_progress: Vec<PapelizSubscriptionProtocolProgress>,
}

// A failure the driver can name from how the program ended, for example Muse's SDK switch-off.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct PapelizSubscriptionCheckFailure {
    pub subscription_check_name: PapelizSubscriptionCheckName,
    pub subscription_check_failure_detail: String,
}

// One program's protocol, for one connection. The runner writes each returned line to the program's
// stdin, with a newline after it, and passes each line the program prints to read_program_message.
pub trait PapelizSubscriptionProtocolSession: Send {
    // The first lines, once the program has started.
    fn connection_opening_messages(&mut self) -> Vec<String>;
    // Sent after ConnectionOpened, for a Turn connection only.
    fn turn_start_messages(&mut self) -> Vec<String>;
    // Sent when the page stops the turn. The runner then closes stdin, and ends the whole process tree
    // if the program is still running after a short wait.
    fn turn_cancel_messages(&mut self) -> Vec<String>;
    fn read_program_message(
        &mut self,
        program_message_line: &str,
    ) -> PapelizSubscriptionProgramMessageReading;
}

// One program. A driver is protocol only: it never starts, reads or stops a process itself.
pub trait PapelizSubscriptionDriver: Send + Sync {
    fn subscription_program_id(&self) -> PapelizSubscriptionProgramId;
    // The program's file name without its extension, as found on the PATH: "codex", "muse".
    fn program_file_stem(&self) -> &'static str;

    fn supported_version_range(&self) -> PapelizSubscriptionSupportedVersionRange;
    fn version_command_arguments(&self) -> Vec<String>;
    // The version from the version command's output, or None when it can't be read.
    fn read_program_version(
        &self,
        version_command_output: &PapelizSubscriptionProgramCommandOutput,
    ) -> Option<PapelizSubscriptionProgramVersionNumbers>;
    // The program's own update command, for the person to copy.
    fn update_command_text(&self) -> String;

    fn sign_in_check(&self) -> PapelizSubscriptionSignInCheck;
    // For PapelizSubscriptionSignInCheck::ProgramCommand only.
    fn read_sign_in_command_output(
        &self,
        sign_in_command_output: &PapelizSubscriptionProgramCommandOutput,
    ) -> PapelizSubscriptionSignInState;
    // The program's own sign-in command, for the person to copy: "codex login", "muse login".
    fn sign_in_command_text(&self) -> String;

    // A command that lists the person's own tool servers, so the launch can turn each one off by name
    // (Codex: `codex mcp list --json`). None when the program needs none.
    fn own_tool_server_names_command_arguments(&self) -> Option<Vec<String>> {
        None
    }
    // The names only, read in memory. Never stored or logged. An Err says why they can't all be turned
    // off, and the program doesn't start.
    fn read_own_tool_server_names(
        &self,
        _own_tool_server_names_command_output: &PapelizSubscriptionProgramCommandOutput,
    ) -> Result<Vec<String>, String> {
        Ok(Vec::new())
    }

    // The environment a profile folder sets, for every command and start of this program.
    fn profile_folder_environment_additions(
        &self,
        program_profile_folder_path: &std::path::Path,
    ) -> Vec<(String, String)>;

    // The fixed arguments and environment for one connection (`codex app-server`, `muse serve ...`).
    fn program_launch(
        &self,
        launch_context: &PapelizSubscriptionLaunchContext,
    ) -> PapelizSubscriptionProgramLaunch;

    fn open_protocol_session(
        &self,
        protocol_session_context: PapelizSubscriptionProtocolSessionContext,
        subscription_connection_purpose: PapelizSubscriptionConnectionPurpose,
    ) -> Box<dyn PapelizSubscriptionProtocolSession>;

    // A failure named from the program's exit, before the turn ended. None leaves the runner's own words.
    fn read_program_exit(
        &self,
        _program_exit_code: Option<i32>,
    ) -> Option<PapelizSubscriptionCheckFailure> {
        None
    }
}
