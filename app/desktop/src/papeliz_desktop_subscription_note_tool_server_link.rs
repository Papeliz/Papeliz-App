// One turn's local link between the app and Papeliz's note tool server
// (papeliz_desktop_subscription_note_tool_server.rs). The subscription program starts the server as its
// own process over MCP, so the server reaches the app over a named pipe:
// - the runner opens one link for each turn, before the program starts, under a random pipe name;
// - only this Windows account can open the pipe, and Windows refuses a client from another computer;
// - every connection first gives the turn's own secret, or it is closed unanswered;
// - it is a local pipe, never a network port.
// Each connection then carries one note tool call at a time: the link hands the call to the runner, which
// sends it to the page as a turn event, and the page's answer goes back down the same connection.

use std::collections::{HashMap, HashSet};
use std::io::{BufRead, Read, Write};
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, AtomicUsize, Ordering};
use std::sync::mpsc;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::papeliz_desktop_subscription_driver_contract::{
    PapelizNoteToolCallFromServer, PapelizNoteToolServerLaunch, PapelizNoteToolServerLink,
    PapelizNoteToolServerLinkRequest,
};
use crate::papeliz_desktop_subscription_note_tool_server::PAPELIZ_NOTE_TOOL_SERVER_START_ARGUMENT;

// The two values the server reads from its environment. Neither is ever logged.
pub(crate) const PAPELIZ_NOTE_TOOL_SERVER_LINK_PIPE_NAME_VARIABLE: &str =
    "PAPELIZ_NOTE_TOOL_SERVER_LINK_PIPE_NAME";
pub(crate) const PAPELIZ_NOTE_TOOL_SERVER_LINK_SECRET_VARIABLE: &str =
    "PAPELIZ_NOTE_TOOL_SERVER_LINK_SECRET";

// Every link's pipe is named this, then 32 random hex digits. The server connects to no other name.
const PAPELIZ_NOTE_TOOL_SERVER_LINK_PIPE_NAME_PREFIX: &str = r"\\.\pipe\papeliz-note-tools-";
const PAPELIZ_NOTE_TOOL_SERVER_LINK_PIPE_NAME_RANDOM_BYTE_COUNT: usize = 16;
const PAPELIZ_NOTE_TOOL_SERVER_LINK_SECRET_RANDOM_BYTE_COUNT: usize = 32;

// One line, on the link or on the server's stdin, is at most 8 MiB: a whole note fits many times over.
pub(crate) const PAPELIZ_NOTE_TOOL_SERVER_LINE_MAXIMUM_BYTE_COUNT: u64 = 8 * 1024 * 1024;
// A longer answer is replaced by a failure, so the line that carries it always fits.
const PAPELIZ_NOTE_TOOL_ANSWER_MAXIMUM_BYTE_COUNT: usize = 4 * 1024 * 1024;
// A program starts the server once or twice a turn (Codex twice: once to list the tools); a link takes
// a few more connections than that, and closes any beyond.
const PAPELIZ_NOTE_TOOL_SERVER_LINK_MAXIMUM_CONNECTION_COUNT: usize = 8;

// The canonical vault note tools exposed by Papeliz: four look-only tools and three write-proposal
// tools. No other tool name is accepted at the native boundary.
const PAPELIZ_NOTE_LOOK_ONLY_TOOL_NAMES: [&str; 4] = [
    "searchVaultNotes",
    "readVaultNote",
    "listVaultNoteLinks",
    "listVaultNotes",
];
const PAPELIZ_NOTE_WRITE_PROPOSAL_TOOL_NAMES: [&str; 3] = [
    "proposeVaultNoteEdit",
    "proposeVaultNoteCreate",
    "proposeVaultEntriesTrash",
];
// Moving vault entries into `.trash` can apply immediately when Bypass permission is on, so MCP
// marks it destructive.
const PAPELIZ_NOTE_DESTRUCTIVE_TOOL_NAMES: [&str; 1] = ["proposeVaultEntriesTrash"];

// The assistant mode carried optionally on a subscription turn. Ask and Plan allow look-only tools
// only; Write allows all seven canonical vault note tools.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum PapelizSubscriptionAssistantMode {
    Ask,
    Plan,
    Write,
}

impl PapelizSubscriptionAssistantMode {
    pub(crate) fn from_optional_mode_text(
        assistant_mode_text: Option<&str>,
    ) -> Result<Option<Self>, String> {
        let Some(assistant_mode_text) = assistant_mode_text else {
            return Ok(None);
        };
        match assistant_mode_text.trim() {
            "ask" => Ok(Some(PapelizSubscriptionAssistantMode::Ask)),
            "plan" => Ok(Some(PapelizSubscriptionAssistantMode::Plan)),
            "write" => Ok(Some(PapelizSubscriptionAssistantMode::Write)),
            _ => Err("The turn named an unknown assistant mode.".to_string()),
        }
    }

    pub(crate) fn allows_write_note_tools(self) -> bool {
        matches!(self, PapelizSubscriptionAssistantMode::Write)
    }
}

pub(crate) fn is_canonical_papeliz_look_only_note_tool_name(note_tool_name: &str) -> bool {
    PAPELIZ_NOTE_LOOK_ONLY_TOOL_NAMES.contains(&note_tool_name)
}

pub(crate) fn is_canonical_papeliz_note_tool_name(note_tool_name: &str) -> bool {
    is_canonical_papeliz_look_only_note_tool_name(note_tool_name)
        || PAPELIZ_NOTE_WRITE_PROPOSAL_TOOL_NAMES.contains(&note_tool_name)
}

pub(crate) fn is_note_tool_allowed_in_assistant_mode(
    note_tool_name: &str,
    assistant_mode: Option<PapelizSubscriptionAssistantMode>,
) -> bool {
    if !is_canonical_papeliz_note_tool_name(note_tool_name) {
        return false;
    }
    match assistant_mode {
        Some(assistant_mode) if !assistant_mode.allows_write_note_tools() => {
            is_canonical_papeliz_look_only_note_tool_name(note_tool_name)
        }
        _ => true,
    }
}

// Note tool call IDs are unique across turns, since the page answers by the ID alone.
static NEXT_PAPELIZ_NOTE_TOOL_CALL_NUMBER: AtomicU64 = AtomicU64::new(1);

// ---------------------------------------------------------------------------------------------------
// What crosses the link, one JSON line each way
// ---------------------------------------------------------------------------------------------------

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(
    tag = "noteToolLinkMessageKind",
    rename_all = "kebab-case",
    rename_all_fields = "camelCase"
)]
pub(crate) enum PapelizNoteToolLinkMessage {
    // The server's first line: the turn's secret.
    Hello {
        note_tool_link_secret: String,
    },
    // The app's reply to the right secret: the turn's tools, ready for MCP's tools/list.
    HelloAccepted {
        note_tool_mcp_tools: Vec<Value>,
    },
    // One call from the program, passed on by the server.
    NoteToolCall {
        note_tool_name: String,
        note_tool_arguments_json: String,
    },
    // The page's answer to the call before it.
    NoteToolAnswer {
        note_tool_outcome_text: String,
        note_tool_call_succeeded: bool,
    },
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct PapelizNoteToolServerAnswer {
    pub(crate) note_tool_outcome_text: String,
    pub(crate) note_tool_call_succeeded: bool,
}

impl PapelizNoteToolServerAnswer {
    pub(crate) fn failed(note_tool_failure_text: &str) -> Self {
        PapelizNoteToolServerAnswer {
            note_tool_outcome_text: json!({ "error": note_tool_failure_text }).to_string(),
            note_tool_call_succeeded: false,
        }
    }
}

// Reads one line, without its line ending; None at the end of the input. A line longer than the limit
// is an error, so a stuck or hostile writer can't make the reader hold an endless line.
pub(crate) fn read_papeliz_note_tool_server_line(
    line_reader: &mut impl BufRead,
) -> std::io::Result<Option<String>> {
    let mut line_bytes = Vec::new();
    let read_byte_count = line_reader
        .by_ref()
        .take(PAPELIZ_NOTE_TOOL_SERVER_LINE_MAXIMUM_BYTE_COUNT + 1)
        .read_until(b'\n', &mut line_bytes)?;
    if read_byte_count == 0 {
        return Ok(None);
    }
    if line_bytes.last() == Some(&b'\n') {
        line_bytes.pop();
        if line_bytes.last() == Some(&b'\r') {
            line_bytes.pop();
        }
    } else if read_byte_count as u64 > PAPELIZ_NOTE_TOOL_SERVER_LINE_MAXIMUM_BYTE_COUNT {
        return Err(std::io::Error::new(
            std::io::ErrorKind::InvalidData,
            "A line was longer than the note tool server takes.",
        ));
    }
    String::from_utf8(line_bytes)
        .map(Some)
        .map_err(|_| std::io::Error::new(std::io::ErrorKind::InvalidData, "A line wasn't UTF-8."))
}

pub(crate) fn write_papeliz_note_tool_server_line(
    line_writer: &mut impl Write,
    line_value: &impl Serialize,
) -> std::io::Result<()> {
    let mut line_bytes = serde_json::to_vec(line_value)?;
    line_bytes.push(b'\n');
    line_writer.write_all(&line_bytes)?;
    line_writer.flush()
}

// ---------------------------------------------------------------------------------------------------
// The turn's tools, as MCP tools
// ---------------------------------------------------------------------------------------------------

// The turn request's definitions (`{ type: "function", function: { name, description, parameters } }`,
// the assistant's own papelizAssistantVaultToolDefinitions) as MCP tools for tools/list.
#[cfg(test)]
pub(crate) fn convert_papeliz_note_tool_definitions_to_mcp_tools(
    note_tool_definitions_json: &str,
) -> Result<Vec<Value>, String> {
    convert_papeliz_note_tool_definitions_to_mcp_tools_for_mode(note_tool_definitions_json, None)
}

pub(crate) fn convert_papeliz_note_tool_definitions_to_mcp_tools_for_mode(
    note_tool_definitions_json: &str,
    assistant_mode: Option<PapelizSubscriptionAssistantMode>,
) -> Result<Vec<Value>, String> {
    let note_tool_definitions: Vec<Value> = serde_json::from_str(note_tool_definitions_json)
        .map_err(|_| "The note tool definitions aren't a JSON list.".to_string())?;
    if note_tool_definitions.is_empty() {
        return Err("The turn has no note tools.".into());
    }
    let mut note_tool_names = HashSet::new();
    let mut note_tool_mcp_tools = Vec::with_capacity(note_tool_definitions.len());
    for note_tool_definition in &note_tool_definitions {
        let note_tool_function = note_tool_definition
            .get("function")
            .and_then(Value::as_object)
            .ok_or("A note tool definition has no function.")?;
        let note_tool_name = note_tool_function
            .get("name")
            .and_then(Value::as_str)
            .filter(|note_tool_name| is_canonical_papeliz_note_tool_name(note_tool_name))
            .ok_or("A note tool's name isn't one of Papeliz's vault note tools.")?;
        if !is_note_tool_allowed_in_assistant_mode(note_tool_name, assistant_mode) {
            return Err(format!(
                "The note tool {note_tool_name} isn't allowed outside Write mode."
            ));
        }
        if !note_tool_names.insert(note_tool_name.to_string()) {
            return Err(format!("The note tool {note_tool_name} is defined twice."));
        }
        let note_tool_parameters = note_tool_function
            .get("parameters")
            .filter(|note_tool_parameters| {
                note_tool_parameters.get("type") == Some(&json!("object"))
            })
            .ok_or_else(|| format!("The note tool {note_tool_name} has no object parameters."))?;
        let is_look_only_note_tool = is_canonical_papeliz_look_only_note_tool_name(note_tool_name);
        let is_destructive_note_tool =
            PAPELIZ_NOTE_DESTRUCTIVE_TOOL_NAMES.contains(&note_tool_name);
        note_tool_mcp_tools.push(json!({
            "name": note_tool_name,
            "description": note_tool_function.get("description").and_then(Value::as_str).unwrap_or(""),
            "inputSchema": note_tool_parameters,
            "annotations": {
                "readOnlyHint": is_look_only_note_tool,
                "destructiveHint": is_destructive_note_tool,
                "idempotentHint": is_look_only_note_tool,
                "openWorldHint": false,
            },
        }));
    }
    Ok(note_tool_mcp_tools)
}

// ---------------------------------------------------------------------------------------------------
// The app's end: one link per turn
// ---------------------------------------------------------------------------------------------------

type PapelizNoteToolCallHandler = dyn Fn(PapelizNoteToolCallFromServer) + Send + Sync;

struct PapelizNoteToolServerLinkTurnState {
    note_tool_link_secret: String,
    note_tool_mcp_tools: Vec<Value>,
    note_tool_names: HashSet<String>,
    assistant_mode: Option<PapelizSubscriptionAssistantMode>,
    on_note_tool_call: Box<PapelizNoteToolCallHandler>,
    // Each call waiting for the page's answer, by its ID. None once the link is closed: a call then
    // fails at once, and dropping the waiting senders ends every call still waiting.
    waiting_note_tool_call_answer_senders:
        Mutex<Option<HashMap<String, mpsc::SyncSender<PapelizNoteToolServerAnswer>>>>,
    link_connection_count: AtomicUsize,
}

impl PapelizNoteToolServerLinkTurnState {
    fn lock_waiting_answer_senders(
        &self,
    ) -> MutexGuard<'_, Option<HashMap<String, mpsc::SyncSender<PapelizNoteToolServerAnswer>>>>
    {
        self.waiting_note_tool_call_answer_senders
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
    }

    fn is_link_closed(&self) -> bool {
        self.lock_waiting_answer_senders().is_none()
    }

    fn answer_waiting_note_tool_call(
        &self,
        note_tool_call_id: &str,
        note_tool_outcome_text: &str,
        note_tool_call_succeeded: bool,
    ) -> Result<(), String> {
        let answer_sender = self
            .lock_waiting_answer_senders()
            .as_mut()
            .and_then(|waiting_answer_senders| waiting_answer_senders.remove(note_tool_call_id))
            .ok_or("No note tool call is waiting under that ID.")?;
        let note_tool_answer = if note_tool_outcome_text.len()
            > PAPELIZ_NOTE_TOOL_ANSWER_MAXIMUM_BYTE_COUNT
        {
            PapelizNoteToolServerAnswer::failed("The note tool's answer was too long to pass on.")
        } else {
            PapelizNoteToolServerAnswer {
                note_tool_outcome_text: note_tool_outcome_text.to_string(),
                note_tool_call_succeeded,
            }
        };
        answer_sender
            .send(note_tool_answer)
            .map_err(|_| "The note tool call ended before its answer arrived.".to_string())
    }
}

// Constant time, so a wrong secret's timing says nothing about the right one.
fn is_same_note_tool_link_secret(given_secret: &str, expected_secret: &str) -> bool {
    let (given_secret_bytes, expected_secret_bytes) =
        (given_secret.as_bytes(), expected_secret.as_bytes());
    given_secret_bytes.len() == expected_secret_bytes.len()
        && given_secret_bytes.iter().zip(expected_secret_bytes).fold(
            0u8,
            |byte_difference, (given_byte, expected_byte)| {
                byte_difference | (given_byte ^ expected_byte)
            },
        ) == 0
}

// One connection from the server, on the app's side: the secret first, then one call at a time. Reading
// and writing take turns, never overlap, so a pipe opened for plain (blocking) reads and writes is enough.
fn serve_papeliz_note_tool_server_link_connection(
    link_reader: &mut impl BufRead,
    link_writer: &mut impl Write,
    link_turn_state: &PapelizNoteToolServerLinkTurnState,
) -> std::io::Result<()> {
    let Some(hello_line) = read_papeliz_note_tool_server_line(link_reader)? else {
        return Ok(());
    };
    match serde_json::from_str::<PapelizNoteToolLinkMessage>(&hello_line) {
        Ok(PapelizNoteToolLinkMessage::Hello {
            note_tool_link_secret,
        }) if is_same_note_tool_link_secret(
            &note_tool_link_secret,
            &link_turn_state.note_tool_link_secret,
        ) => {}
        // A wrong secret, or no hello: closed without a word.
        _ => return Ok(()),
    }
    write_papeliz_note_tool_server_line(
        link_writer,
        &PapelizNoteToolLinkMessage::HelloAccepted {
            note_tool_mcp_tools: link_turn_state.note_tool_mcp_tools.clone(),
        },
    )?;
    while let Some(call_line) = read_papeliz_note_tool_server_line(link_reader)? {
        let Ok(PapelizNoteToolLinkMessage::NoteToolCall {
            note_tool_name,
            note_tool_arguments_json,
        }) = serde_json::from_str::<PapelizNoteToolLinkMessage>(&call_line)
        else {
            return Ok(());
        };
        let is_note_tool_allowed_for_turn =
            link_turn_state.note_tool_names.contains(&note_tool_name)
                && is_note_tool_allowed_in_assistant_mode(
                    &note_tool_name,
                    link_turn_state.assistant_mode,
                );
        let note_tool_answer = if is_note_tool_allowed_for_turn {
            wait_for_papeliz_note_tool_call_answer(
                link_turn_state,
                note_tool_name,
                note_tool_arguments_json,
            )
        } else {
            PapelizNoteToolServerAnswer::failed(
                "Papeliz has no note tool by that name in this turn.",
            )
        };
        write_papeliz_note_tool_server_line(
            link_writer,
            &PapelizNoteToolLinkMessage::NoteToolAnswer {
                note_tool_outcome_text: note_tool_answer.note_tool_outcome_text,
                note_tool_call_succeeded: note_tool_answer.note_tool_call_succeeded,
            },
        )?;
        // A closed link takes no more calls: the connection ends here. One still waiting to read ends
        // when the program, and the server with it, ends with the turn.
        if link_turn_state.is_link_closed() {
            return Ok(());
        }
    }
    Ok(())
}

fn wait_for_papeliz_note_tool_call_answer(
    link_turn_state: &PapelizNoteToolServerLinkTurnState,
    note_tool_name: String,
    note_tool_arguments_json: String,
) -> PapelizNoteToolServerAnswer {
    let note_tool_call_id = format!(
        "note-tool-call-{}",
        NEXT_PAPELIZ_NOTE_TOOL_CALL_NUMBER.fetch_add(1, Ordering::Relaxed)
    );
    let (answer_sender, answer_receiver) = mpsc::sync_channel(1);
    match link_turn_state.lock_waiting_answer_senders().as_mut() {
        Some(waiting_answer_senders) => {
            waiting_answer_senders.insert(note_tool_call_id.clone(), answer_sender);
        }
        None => return PapelizNoteToolServerAnswer::failed("The turn has ended."),
    }
    (link_turn_state.on_note_tool_call)(PapelizNoteToolCallFromServer {
        note_tool_call_id: note_tool_call_id.clone(),
        note_tool_name,
        note_tool_arguments_json,
    });
    let note_tool_answer = answer_receiver.recv().unwrap_or_else(|_| {
        PapelizNoteToolServerAnswer::failed("The turn ended before the note tool answered.")
    });
    if let Some(waiting_answer_senders) = link_turn_state.lock_waiting_answer_senders().as_mut() {
        waiting_answer_senders.remove(&note_tool_call_id);
    }
    note_tool_answer
}

// The link the runner holds for one turn. Closing it, or dropping it, ends every call still waiting
// and stops taking connections.
pub(crate) struct PapelizNoteToolServerLinkForTurn {
    note_tool_server_command_path: PathBuf,
    note_tool_link_pipe_name: String,
    link_turn_state: Arc<PapelizNoteToolServerLinkTurnState>,
}

impl PapelizNoteToolServerLinkForTurn {
    fn open_for_turn(
        note_tool_definitions_json: &str,
        assistant_mode: Option<PapelizSubscriptionAssistantMode>,
        on_note_tool_call: Box<PapelizNoteToolCallHandler>,
    ) -> Result<Self, String> {
        let note_tool_mcp_tools = convert_papeliz_note_tool_definitions_to_mcp_tools_for_mode(
            note_tool_definitions_json,
            assistant_mode,
        )?;
        let note_tool_names = note_tool_mcp_tools
            .iter()
            .filter_map(|note_tool_mcp_tool| note_tool_mcp_tool.get("name").and_then(Value::as_str))
            .map(str::to_string)
            .collect();
        // The server is this same program, started in its note tool server mode.
        let note_tool_server_command_path = std::env::current_exe().map_err(|_| {
            "Papeliz couldn't find its own program file for the note tools.".to_string()
        })?;
        let note_tool_link_pipe_name = format!(
            "{PAPELIZ_NOTE_TOOL_SERVER_LINK_PIPE_NAME_PREFIX}{}",
            papeliz_note_tool_server_link_random_hex(
                PAPELIZ_NOTE_TOOL_SERVER_LINK_PIPE_NAME_RANDOM_BYTE_COUNT
            )?
        );
        let link_turn_state = Arc::new(PapelizNoteToolServerLinkTurnState {
            note_tool_link_secret: papeliz_note_tool_server_link_random_hex(
                PAPELIZ_NOTE_TOOL_SERVER_LINK_SECRET_RANDOM_BYTE_COUNT,
            )?,
            note_tool_mcp_tools,
            note_tool_names,
            assistant_mode,
            on_note_tool_call,
            waiting_note_tool_call_answer_senders: Mutex::new(Some(HashMap::new())),
            link_connection_count: AtomicUsize::new(0),
        });
        papeliz_note_tool_server_link_pipes::start_listening_on_note_tool_link_pipe(
            &note_tool_link_pipe_name,
            Arc::clone(&link_turn_state),
        )?;
        Ok(PapelizNoteToolServerLinkForTurn {
            note_tool_server_command_path,
            note_tool_link_pipe_name,
            link_turn_state,
        })
    }
}

impl PapelizNoteToolServerLink for PapelizNoteToolServerLinkForTurn {
    fn note_tool_server_launch(&self) -> PapelizNoteToolServerLaunch {
        build_papeliz_note_tool_server_launch(
            &self.note_tool_server_command_path,
            &self.note_tool_link_pipe_name,
            &self.link_turn_state.note_tool_link_secret,
        )
    }

    fn answer_note_tool_call(
        &self,
        note_tool_call_id: &str,
        note_tool_outcome_text: &str,
        note_tool_call_succeeded: bool,
    ) -> Result<(), String> {
        self.link_turn_state.answer_waiting_note_tool_call(
            note_tool_call_id,
            note_tool_outcome_text,
            note_tool_call_succeeded,
        )
    }

    fn close_note_tool_server_link(&self) {
        let was_link_open = self
            .link_turn_state
            .lock_waiting_answer_senders()
            .take()
            .is_some();
        if was_link_open {
            papeliz_note_tool_server_link_pipes::wake_note_tool_link_pipe_listener(
                &self.note_tool_link_pipe_name,
            );
        }
    }
}

impl Drop for PapelizNoteToolServerLinkForTurn {
    fn drop(&mut self) {
        self.close_note_tool_server_link();
    }
}

// Opens one turn's link: the runner's PapelizNoteToolServerLinkOpener.
pub(crate) fn open_papeliz_note_tool_server_link(
    note_tool_server_link_request: PapelizNoteToolServerLinkRequest,
    on_note_tool_call: Box<dyn Fn(PapelizNoteToolCallFromServer) + Send + Sync>,
) -> Result<Box<dyn PapelizNoteToolServerLink>, String> {
    let note_tool_server_link = PapelizNoteToolServerLinkForTurn::open_for_turn(
        &note_tool_server_link_request.note_tool_definitions_json,
        None,
        on_note_tool_call,
    )?;
    Ok(Box::new(note_tool_server_link))
}

// How a program starts the turn's server: this program, in its note tool server mode, with the link's
// pipe name and secret in its environment (never on a command line of its own).
pub(crate) fn build_papeliz_note_tool_server_launch(
    note_tool_server_command_path: &std::path::Path,
    note_tool_link_pipe_name: &str,
    note_tool_link_secret: &str,
) -> PapelizNoteToolServerLaunch {
    PapelizNoteToolServerLaunch {
        note_tool_server_command_path: note_tool_server_command_path.to_path_buf(),
        note_tool_server_arguments: vec![PAPELIZ_NOTE_TOOL_SERVER_START_ARGUMENT.to_string()],
        note_tool_server_environment: vec![
            (
                PAPELIZ_NOTE_TOOL_SERVER_LINK_PIPE_NAME_VARIABLE.to_string(),
                note_tool_link_pipe_name.to_string(),
            ),
            (
                PAPELIZ_NOTE_TOOL_SERVER_LINK_SECRET_VARIABLE.to_string(),
                note_tool_link_secret.to_string(),
            ),
        ],
    }
}

fn papeliz_note_tool_server_link_random_hex(random_byte_count: usize) -> Result<String, String> {
    let mut random_bytes = vec![0u8; random_byte_count];
    papeliz_note_tool_server_link_pipes::fill_with_random_bytes(&mut random_bytes)?;
    Ok(random_bytes
        .iter()
        .map(|random_byte| format!("{random_byte:02x}"))
        .collect())
}

// ---------------------------------------------------------------------------------------------------
// The server's end
// ---------------------------------------------------------------------------------------------------

// The server's connection to the app. One call at a time: write the call, read its answer.
pub(crate) struct PapelizNoteToolServerLinkConnection<LinkReader: BufRead, LinkWriter: Write> {
    link_reader: LinkReader,
    link_writer: LinkWriter,
}

impl<LinkReader: BufRead, LinkWriter: Write>
    PapelizNoteToolServerLinkConnection<LinkReader, LinkWriter>
{
    // Gives the secret, and returns the turn's tools as MCP tools.
    pub(crate) fn greet_papeliz_note_tool_server_link(
        mut link_reader: LinkReader,
        mut link_writer: LinkWriter,
        note_tool_link_secret: &str,
    ) -> Result<(Self, Vec<Value>), String> {
        let link_refused = "Papeliz refused the note tool server's link.";
        write_papeliz_note_tool_server_line(
            &mut link_writer,
            &PapelizNoteToolLinkMessage::Hello {
                note_tool_link_secret: note_tool_link_secret.to_string(),
            },
        )
        .map_err(|_| link_refused.to_string())?;
        let hello_reply_line = read_papeliz_note_tool_server_line(&mut link_reader)
            .ok()
            .flatten()
            .ok_or(link_refused)?;
        match serde_json::from_str::<PapelizNoteToolLinkMessage>(&hello_reply_line) {
            Ok(PapelizNoteToolLinkMessage::HelloAccepted {
                note_tool_mcp_tools,
            }) => Ok((
                PapelizNoteToolServerLinkConnection {
                    link_reader,
                    link_writer,
                },
                note_tool_mcp_tools,
            )),
            _ => Err(link_refused.into()),
        }
    }

    pub(crate) fn forward_note_tool_call_over_link(
        &mut self,
        note_tool_name: &str,
        note_tool_arguments_json: &str,
    ) -> PapelizNoteToolServerAnswer {
        let link_lost = "Papeliz's note tools stopped answering.";
        let note_tool_call = PapelizNoteToolLinkMessage::NoteToolCall {
            note_tool_name: note_tool_name.to_string(),
            note_tool_arguments_json: note_tool_arguments_json.to_string(),
        };
        if write_papeliz_note_tool_server_line(&mut self.link_writer, &note_tool_call).is_err() {
            return PapelizNoteToolServerAnswer::failed(link_lost);
        }
        let answer_line = read_papeliz_note_tool_server_line(&mut self.link_reader)
            .ok()
            .flatten();
        match answer_line
            .map(|answer_line| serde_json::from_str::<PapelizNoteToolLinkMessage>(&answer_line))
        {
            Some(Ok(PapelizNoteToolLinkMessage::NoteToolAnswer {
                note_tool_outcome_text,
                note_tool_call_succeeded,
            })) => PapelizNoteToolServerAnswer {
                note_tool_outcome_text,
                note_tool_call_succeeded,
            },
            _ => PapelizNoteToolServerAnswer::failed(link_lost),
        }
    }
}

// The server's connection over the turn's pipe.
pub(crate) type PapelizNoteToolServerPipeLinkConnection =
    PapelizNoteToolServerLinkConnection<std::io::BufReader<std::fs::File>, std::fs::File>;

// The server's connection, from the pipe name and secret its launch put in its environment.
pub(crate) fn connect_papeliz_note_tool_server_link_from_environment(
) -> Result<(PapelizNoteToolServerPipeLinkConnection, Vec<Value>), String> {
    let note_tool_link_pipe_name = std::env::var(PAPELIZ_NOTE_TOOL_SERVER_LINK_PIPE_NAME_VARIABLE)
        .map_err(|_| "No link name: only Papeliz starts this server, for one turn.".to_string())?;
    let note_tool_link_secret = std::env::var(PAPELIZ_NOTE_TOOL_SERVER_LINK_SECRET_VARIABLE)
        .map_err(|_| {
            "No link secret: only Papeliz starts this server, for one turn.".to_string()
        })?;
    connect_papeliz_note_tool_server_link(&note_tool_link_pipe_name, &note_tool_link_secret)
}

pub(crate) fn connect_papeliz_note_tool_server_link(
    note_tool_link_pipe_name: &str,
    note_tool_link_secret: &str,
) -> Result<(PapelizNoteToolServerPipeLinkConnection, Vec<Value>), String> {
    let is_papeliz_note_tool_link_pipe_name = note_tool_link_pipe_name
        .strip_prefix(PAPELIZ_NOTE_TOOL_SERVER_LINK_PIPE_NAME_PREFIX)
        .is_some_and(|pipe_name_random_part| {
            pipe_name_random_part.len()
                == PAPELIZ_NOTE_TOOL_SERVER_LINK_PIPE_NAME_RANDOM_BYTE_COUNT * 2
                && pipe_name_random_part
                    .chars()
                    .all(|name_character| name_character.is_ascii_hexdigit())
        });
    if !is_papeliz_note_tool_link_pipe_name {
        return Err("The note tool server's link isn't one Papeliz makes.".into());
    }
    let link_pipe_file =
        papeliz_note_tool_server_link_pipes::open_note_tool_link_pipe(note_tool_link_pipe_name)?;
    let link_pipe_writer = link_pipe_file
        .try_clone()
        .map_err(|_| "The note tool server couldn't use its link.".to_string())?;
    PapelizNoteToolServerLinkConnection::greet_papeliz_note_tool_server_link(
        std::io::BufReader::new(link_pipe_file),
        link_pipe_writer,
        note_tool_link_secret,
    )
}

// ---------------------------------------------------------------------------------------------------
// The pipe itself
// ---------------------------------------------------------------------------------------------------

#[cfg(target_os = "windows")]
mod papeliz_note_tool_server_link_pipes {
    use std::os::windows::fs::OpenOptionsExt;
    use std::os::windows::io::{AsRawHandle, FromRawHandle, OwnedHandle};
    use std::sync::atomic::Ordering;
    use std::sync::Arc;
    use std::time::Duration;

    use windows::core::{PCWSTR, PWSTR};
    use windows::Win32::Foundation::{
        LocalFree, ERROR_PIPE_BUSY, ERROR_PIPE_CONNECTED, HANDLE, HLOCAL,
    };
    use windows::Win32::Security::Authorization::{
        ConvertSidToStringSidW, ConvertStringSecurityDescriptorToSecurityDescriptorW,
        SDDL_REVISION_1,
    };
    use windows::Win32::Security::Cryptography::{
        BCryptGenRandom, BCRYPT_USE_SYSTEM_PREFERRED_RNG,
    };
    use windows::Win32::Security::{
        GetTokenInformation, TokenUser, PSECURITY_DESCRIPTOR, SECURITY_ATTRIBUTES, TOKEN_QUERY,
        TOKEN_USER,
    };
    use windows::Win32::Storage::FileSystem::{
        FILE_FLAG_FIRST_PIPE_INSTANCE, PIPE_ACCESS_DUPLEX, SECURITY_IDENTIFICATION,
    };
    use windows::Win32::System::Pipes::{
        ConnectNamedPipe, CreateNamedPipeW, PIPE_READMODE_BYTE, PIPE_REJECT_REMOTE_CLIENTS,
        PIPE_TYPE_BYTE, PIPE_UNLIMITED_INSTANCES, PIPE_WAIT,
    };
    use windows::Win32::System::Threading::{GetCurrentProcess, OpenProcessToken};

    use super::{
        serve_papeliz_note_tool_server_link_connection, PapelizNoteToolServerLinkTurnState,
        PAPELIZ_NOTE_TOOL_SERVER_LINK_MAXIMUM_CONNECTION_COUNT,
    };

    const NOTE_TOOL_LINK_PIPE_BUFFER_BYTE_COUNT: u32 = 64 * 1024;
    // How long the server keeps trying while every pipe instance is busy.
    const NOTE_TOOL_LINK_PIPE_BUSY_RETRY_COUNT: u32 = 100;
    const NOTE_TOOL_LINK_PIPE_BUSY_RETRY_WAIT: Duration = Duration::from_millis(50);
    // Failed connections in a row before the listener stops, so a broken pipe can't spin it.
    const NOTE_TOOL_LINK_PIPE_FAILED_CONNECTIONS_LIMIT: u32 = 16;

    fn wide_null_terminated(text: &str) -> Vec<u16> {
        text.encode_utf16().chain(std::iter::once(0)).collect()
    }

    pub(super) fn fill_with_random_bytes(random_bytes: &mut [u8]) -> Result<(), String> {
        let random_status =
            unsafe { BCryptGenRandom(None, random_bytes, BCRYPT_USE_SYSTEM_PREFERRED_RNG) };
        if random_status.is_ok() {
            Ok(())
        } else {
            Err("Windows gave no random bytes for the note tools' link.".into())
        }
    }

    // This Windows account's SID, as text ("S-1-5-21-…"), from the app's own process token.
    fn this_windows_account_sid_text() -> Result<String, String> {
        let account_problem =
            "Papeliz couldn't read this Windows account for the note tools' link.";
        unsafe {
            let mut process_token_handle = HANDLE::default();
            OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &mut process_token_handle)
                .map_err(|_| account_problem.to_string())?;
            // Closed when this ends.
            let _process_token = OwnedHandle::from_raw_handle(process_token_handle.0);
            let mut token_user_byte_count = 0u32;
            let _ = GetTokenInformation(
                process_token_handle,
                TokenUser,
                None,
                0,
                &mut token_user_byte_count,
            );
            // u64s, so the TOKEN_USER read from it is aligned.
            let mut token_user_buffer = vec![0u64; (token_user_byte_count as usize).div_ceil(8)];
            GetTokenInformation(
                process_token_handle,
                TokenUser,
                Some(token_user_buffer.as_mut_ptr().cast()),
                token_user_byte_count,
                &mut token_user_byte_count,
            )
            .map_err(|_| account_problem.to_string())?;
            let token_user = &*(token_user_buffer.as_ptr() as *const TOKEN_USER);
            let mut account_sid_text = PWSTR::null();
            ConvertSidToStringSidW(token_user.User.Sid, &mut account_sid_text)
                .map_err(|_| account_problem.to_string())?;
            let account_sid_string = account_sid_text.to_string();
            let _ = LocalFree(Some(HLOCAL(account_sid_text.0.cast())));
            account_sid_string.map_err(|_| account_problem.to_string())
        }
    }

    // The pipe's security: full access for this Windows account alone, with nothing inherited, so no other
    // account (Administrators and services included) can open it.
    struct NoteToolLinkPipeSecurity {
        pipe_security_descriptor: PSECURITY_DESCRIPTOR,
    }

    // The descriptor is memory this value alone owns, and only the listener's thread reads it.
    unsafe impl Send for NoteToolLinkPipeSecurity {}

    impl NoteToolLinkPipeSecurity {
        fn for_this_windows_account() -> Result<Self, String> {
            let account_sid_text = this_windows_account_sid_text()?;
            let pipe_security_text =
                wide_null_terminated(&format!("D:P(A;;GA;;;{account_sid_text})"));
            let mut pipe_security_descriptor = PSECURITY_DESCRIPTOR::default();
            unsafe {
                ConvertStringSecurityDescriptorToSecurityDescriptorW(
                    PCWSTR(pipe_security_text.as_ptr()),
                    SDDL_REVISION_1,
                    &mut pipe_security_descriptor,
                    None,
                )
            }
            .map_err(|_| "Papeliz couldn't secure the note tools' link.".to_string())?;
            Ok(NoteToolLinkPipeSecurity {
                pipe_security_descriptor,
            })
        }

        fn security_attributes(&self) -> SECURITY_ATTRIBUTES {
            SECURITY_ATTRIBUTES {
                nLength: std::mem::size_of::<SECURITY_ATTRIBUTES>() as u32,
                lpSecurityDescriptor: self.pipe_security_descriptor.0,
                bInheritHandle: false.into(),
            }
        }
    }

    impl Drop for NoteToolLinkPipeSecurity {
        fn drop(&mut self) {
            unsafe {
                let _ = LocalFree(Some(HLOCAL(self.pipe_security_descriptor.0)));
            }
        }
    }

    // One instance of the pipe, waiting for one connection. The first is made with
    // FILE_FLAG_FIRST_PIPE_INSTANCE, so the open fails if another program already holds the name.
    fn create_note_tool_link_pipe_instance(
        pipe_name_wide: &[u16],
        pipe_security: &NoteToolLinkPipeSecurity,
        is_first_pipe_instance: bool,
    ) -> Result<OwnedHandle, String> {
        let pipe_security_attributes = pipe_security.security_attributes();
        let pipe_open_mode = if is_first_pipe_instance {
            PIPE_ACCESS_DUPLEX | FILE_FLAG_FIRST_PIPE_INSTANCE
        } else {
            PIPE_ACCESS_DUPLEX
        };
        let pipe_instance_handle = unsafe {
            CreateNamedPipeW(
                PCWSTR(pipe_name_wide.as_ptr()),
                pipe_open_mode,
                PIPE_TYPE_BYTE | PIPE_READMODE_BYTE | PIPE_WAIT | PIPE_REJECT_REMOTE_CLIENTS,
                PIPE_UNLIMITED_INSTANCES,
                NOTE_TOOL_LINK_PIPE_BUFFER_BYTE_COUNT,
                NOTE_TOOL_LINK_PIPE_BUFFER_BYTE_COUNT,
                0,
                Some(&pipe_security_attributes),
            )
        };
        if pipe_instance_handle.is_invalid() {
            return Err("Papeliz couldn't open the note tools' link.".into());
        }
        Ok(unsafe { OwnedHandle::from_raw_handle(pipe_instance_handle.0) })
    }

    pub(super) fn start_listening_on_note_tool_link_pipe(
        note_tool_link_pipe_name: &str,
        link_turn_state: Arc<PapelizNoteToolServerLinkTurnState>,
    ) -> Result<(), String> {
        let pipe_security = NoteToolLinkPipeSecurity::for_this_windows_account()?;
        let pipe_name_wide = wide_null_terminated(note_tool_link_pipe_name);
        let first_pipe_instance =
            create_note_tool_link_pipe_instance(&pipe_name_wide, &pipe_security, true)?;
        std::thread::Builder::new()
            .name("papeliz-note-tool-link".into())
            .spawn(move || {
                listen_on_note_tool_link_pipe(
                    first_pipe_instance,
                    &pipe_name_wide,
                    &pipe_security,
                    &link_turn_state,
                )
            })
            .map(|_| ())
            .map_err(|_| "Papeliz couldn't start the note tools' link.".to_string())
    }

    fn listen_on_note_tool_link_pipe(
        first_pipe_instance: OwnedHandle,
        pipe_name_wide: &[u16],
        pipe_security: &NoteToolLinkPipeSecurity,
        link_turn_state: &Arc<PapelizNoteToolServerLinkTurnState>,
    ) {
        let mut waiting_pipe_instance = first_pipe_instance;
        let mut failed_connections_in_a_row = 0u32;
        loop {
            let pipe_connection =
                unsafe { ConnectNamedPipe(HANDLE(waiting_pipe_instance.as_raw_handle()), None) };
            let is_pipe_connected = match pipe_connection {
                Ok(()) => true,
                // The server connected between the instance's making and this wait.
                Err(pipe_connection_error) => {
                    pipe_connection_error.code() == ERROR_PIPE_CONNECTED.to_hresult()
                }
            };
            // Closing the link wakes this wait with a connection of its own.
            if link_turn_state.is_link_closed() {
                return;
            }
            if is_pipe_connected {
                failed_connections_in_a_row = 0;
                let is_under_connection_limit = link_turn_state
                    .link_connection_count
                    .fetch_add(1, Ordering::Relaxed)
                    < PAPELIZ_NOTE_TOOL_SERVER_LINK_MAXIMUM_CONNECTION_COUNT;
                if is_under_connection_limit {
                    let connection_turn_state = Arc::clone(link_turn_state);
                    let connected_pipe_instance = waiting_pipe_instance;
                    let _ = std::thread::Builder::new()
                        .name("papeliz-note-tool-link-connection".into())
                        .spawn(move || {
                            let connected_pipe_file = std::fs::File::from(connected_pipe_instance);
                            let mut link_reader = std::io::BufReader::new(&connected_pipe_file);
                            let mut link_writer = &connected_pipe_file;
                            let _ = serve_papeliz_note_tool_server_link_connection(
                                &mut link_reader,
                                &mut link_writer,
                                &connection_turn_state,
                            );
                        });
                }
            } else {
                failed_connections_in_a_row += 1;
                if failed_connections_in_a_row >= NOTE_TOOL_LINK_PIPE_FAILED_CONNECTIONS_LIMIT {
                    return;
                }
            }
            waiting_pipe_instance =
                match create_note_tool_link_pipe_instance(pipe_name_wide, pipe_security, false) {
                    Ok(next_pipe_instance) => next_pipe_instance,
                    Err(_) => return,
                };
        }
    }

    // Opens the pipe as its client. Identification only: the app may learn who connected, but can't act as
    // the server's process.
    fn try_open_note_tool_link_pipe(
        note_tool_link_pipe_name: &str,
    ) -> std::io::Result<std::fs::File> {
        std::fs::OpenOptions::new()
            .read(true)
            .write(true)
            .security_qos_flags(SECURITY_IDENTIFICATION.0)
            .open(note_tool_link_pipe_name)
    }

    fn is_note_tool_link_pipe_busy(pipe_open_error: &std::io::Error) -> bool {
        pipe_open_error.raw_os_error() == Some(ERROR_PIPE_BUSY.0 as i32)
    }

    pub(super) fn open_note_tool_link_pipe(
        note_tool_link_pipe_name: &str,
    ) -> Result<std::fs::File, String> {
        for _ in 0..NOTE_TOOL_LINK_PIPE_BUSY_RETRY_COUNT {
            match try_open_note_tool_link_pipe(note_tool_link_pipe_name) {
                Ok(link_pipe_file) => return Ok(link_pipe_file),
                Err(pipe_open_error) if is_note_tool_link_pipe_busy(&pipe_open_error) => {
                    std::thread::sleep(NOTE_TOOL_LINK_PIPE_BUSY_RETRY_WAIT)
                }
                Err(_) => break,
            }
        }
        Err("The note tool server couldn't reach Papeliz.".into())
    }

    // Wakes the listener's wait with a connection of its own, so it sees the link closed and stops.
    pub(super) fn wake_note_tool_link_pipe_listener(note_tool_link_pipe_name: &str) {
        for _ in 0..NOTE_TOOL_LINK_PIPE_BUSY_RETRY_COUNT {
            match try_open_note_tool_link_pipe(note_tool_link_pipe_name) {
                Err(pipe_open_error) if is_note_tool_link_pipe_busy(&pipe_open_error) => {
                    std::thread::sleep(NOTE_TOOL_LINK_PIPE_BUSY_RETRY_WAIT)
                }
                // Woken, or no listener left to wake.
                _ => return,
            }
        }
    }
}

// macOS and Linux get the note tools with their own builds (plan step 7).
#[cfg(not(target_os = "windows"))]
mod papeliz_note_tool_server_link_pipes {
    use std::sync::Arc;

    use super::PapelizNoteToolServerLinkTurnState;

    const NOTE_TOOLS_ON_WINDOWS_ONLY: &str =
        "Papeliz's note tools for subscriptions run on Windows for now.";

    pub(super) fn fill_with_random_bytes(_random_bytes: &mut [u8]) -> Result<(), String> {
        Err(NOTE_TOOLS_ON_WINDOWS_ONLY.into())
    }

    pub(super) fn start_listening_on_note_tool_link_pipe(
        _note_tool_link_pipe_name: &str,
        _link_turn_state: Arc<PapelizNoteToolServerLinkTurnState>,
    ) -> Result<(), String> {
        Err(NOTE_TOOLS_ON_WINDOWS_ONLY.into())
    }

    pub(super) fn open_note_tool_link_pipe(
        _note_tool_link_pipe_name: &str,
    ) -> Result<std::fs::File, String> {
        Err(NOTE_TOOLS_ON_WINDOWS_ONLY.into())
    }

    pub(super) fn wake_note_tool_link_pipe_listener(_note_tool_link_pipe_name: &str) {}
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::papeliz_desktop_subscription_driver_contract::PapelizSubscriptionProgramId;
    use std::io::Cursor;
    use std::time::Duration;

    // Two of the assistant's note tools, in the turn request's own shape.
    fn sample_note_tool_definitions_json() -> String {
        json!([
            {
                "type": "function",
                "function": {
                    "name": "readVaultNote",
                    "description": "Read the whole Markdown text of one note.",
                    "parameters": {
                        "type": "object",
                        "properties": { "vaultNoteRelativePath": { "type": "string" } },
                        "required": ["vaultNoteRelativePath"]
                    }
                }
            },
            {
                "type": "function",
                "function": {
                    "name": "proposeVaultNoteCreate",
                    "description": "Propose a new note.",
                    "parameters": {
                        "type": "object",
                        "properties": { "vaultNoteRelativePath": { "type": "string" }, "noteText": { "type": "string" } },
                        "required": ["vaultNoteRelativePath", "noteText"]
                    }
                }
            }
        ])
        .to_string()
    }

    fn sample_link_turn_state(
        on_note_tool_call: Box<PapelizNoteToolCallHandler>,
    ) -> Arc<PapelizNoteToolServerLinkTurnState> {
        let note_tool_mcp_tools = convert_papeliz_note_tool_definitions_to_mcp_tools(
            &sample_note_tool_definitions_json(),
        )
        .unwrap();
        Arc::new(PapelizNoteToolServerLinkTurnState {
            note_tool_link_secret: "a-made-up-test-secret".into(),
            note_tool_names: ["readVaultNote", "proposeVaultNoteCreate"]
                .map(str::to_string)
                .into(),
            assistant_mode: None,
            note_tool_mcp_tools,
            on_note_tool_call,
            waiting_note_tool_call_answer_senders: Mutex::new(Some(HashMap::new())),
            link_connection_count: AtomicUsize::new(0),
        })
    }

    fn link_lines(link_messages: &[PapelizNoteToolLinkMessage]) -> Vec<u8> {
        let mut link_line_bytes = Vec::new();
        for link_message in link_messages {
            write_papeliz_note_tool_server_line(&mut link_line_bytes, link_message).unwrap();
        }
        link_line_bytes
    }

    fn read_link_messages(link_line_bytes: &[u8]) -> Vec<PapelizNoteToolLinkMessage> {
        String::from_utf8(link_line_bytes.to_vec())
            .unwrap()
            .lines()
            .map(|link_line| serde_json::from_str(link_line).unwrap())
            .collect()
    }

    #[test]
    fn the_turns_definitions_become_mcp_tools_with_only_the_look_tools_read_only() {
        let note_tool_mcp_tools = convert_papeliz_note_tool_definitions_to_mcp_tools(
            &sample_note_tool_definitions_json(),
        )
        .unwrap();
        assert_eq!(note_tool_mcp_tools.len(), 2);
        assert_eq!(note_tool_mcp_tools[0]["name"], "readVaultNote");
        assert_eq!(
            note_tool_mcp_tools[0]["inputSchema"]["required"],
            json!(["vaultNoteRelativePath"])
        );
        assert_eq!(note_tool_mcp_tools[0]["annotations"]["readOnlyHint"], true);
        assert_eq!(note_tool_mcp_tools[1]["name"], "proposeVaultNoteCreate");
        assert_eq!(note_tool_mcp_tools[1]["annotations"]["readOnlyHint"], false);
        assert_eq!(
            note_tool_mcp_tools[1]["annotations"]["destructiveHint"],
            false
        );
    }

    #[test]
    fn definitions_that_cant_be_tools_are_refused() {
        let function_definition = |note_tool_name: &str, note_tool_parameters: Value| json!({ "type": "function", "function": { "name": note_tool_name, "description": "", "parameters": note_tool_parameters } });
        let object_parameters = json!({ "type": "object", "properties": {} });
        for refused_definitions_json in [
            "not JSON".to_string(),
            "[]".to_string(),
            json!([{ "type": "function" }]).to_string(),
            json!([function_definition(
                "read vault note",
                object_parameters.clone()
            )])
            .to_string(),
            json!([function_definition(
                "runShellCommand",
                object_parameters.clone()
            )])
            .to_string(),
            json!([function_definition(
                "deleteVaultFile",
                object_parameters.clone()
            )])
            .to_string(),
            json!([function_definition(
                "readVaultNote",
                json!({ "type": "string" })
            )])
            .to_string(),
            json!([
                function_definition("readVaultNote", object_parameters.clone()),
                function_definition("readVaultNote", object_parameters.clone())
            ])
            .to_string(),
        ] {
            assert!(
                convert_papeliz_note_tool_definitions_to_mcp_tools(&refused_definitions_json)
                    .is_err(),
                "{refused_definitions_json}"
            );
        }
    }

    #[test]
    fn all_seven_canonical_tools_convert_with_accurate_destructive_hint_and_mode_guards() {
        let build_definitions_json = |tool_names: &[&str]| {
            Value::Array(
                tool_names
                    .iter()
                    .map(|note_tool_name| {
                        json!({
                            "type": "function",
                            "function": {
                                "name": note_tool_name,
                                "description": "tool",
                                "parameters": { "type": "object", "properties": {} }
                            }
                        })
                    })
                    .collect(),
            )
            .to_string()
        };
        let all_seven_tool_names = [
            "searchVaultNotes",
            "readVaultNote",
            "listVaultNoteLinks",
            "listVaultNotes",
            "proposeVaultNoteEdit",
            "proposeVaultNoteCreate",
            "proposeVaultEntriesTrash",
        ];
        let read_only_tool_names = [
            "searchVaultNotes",
            "readVaultNote",
            "listVaultNoteLinks",
            "listVaultNotes",
        ];
        let all_seven_json = build_definitions_json(&all_seven_tool_names);
        let read_only_json = build_definitions_json(&read_only_tool_names);

        // Omitting mode or specifying Write mode allows all seven canonical tools.
        for assistant_mode in [None, Some(PapelizSubscriptionAssistantMode::Write)] {
            let mcp_tools = convert_papeliz_note_tool_definitions_to_mcp_tools_for_mode(
                &all_seven_json,
                assistant_mode,
            )
            .expect("all seven canonical tools convert");
            assert_eq!(mcp_tools.len(), 7);
            for mcp_tool in &mcp_tools {
                let tool_name = mcp_tool["name"].as_str().unwrap();
                let is_read_only = read_only_tool_names.contains(&tool_name);
                let is_trash = tool_name == "proposeVaultEntriesTrash";
                assert_eq!(mcp_tool["annotations"]["readOnlyHint"], is_read_only);
                assert_eq!(mcp_tool["annotations"]["idempotentHint"], is_read_only);
                assert_eq!(mcp_tool["annotations"]["destructiveHint"], is_trash);
                assert_eq!(mcp_tool["annotations"]["openWorldHint"], false);
            }
        }

        // Ask and Plan modes accept read-only tools and refuse every write tool.
        for read_only_mode in [
            PapelizSubscriptionAssistantMode::Ask,
            PapelizSubscriptionAssistantMode::Plan,
        ] {
            let allowed_tools = convert_papeliz_note_tool_definitions_to_mcp_tools_for_mode(
                &read_only_json,
                Some(read_only_mode),
            )
            .expect("read-only tools allowed");
            assert_eq!(allowed_tools.len(), 4);

            for write_tool_name in [
                "proposeVaultNoteEdit",
                "proposeVaultNoteCreate",
                "proposeVaultEntriesTrash",
            ] {
                let refused = convert_papeliz_note_tool_definitions_to_mcp_tools_for_mode(
                    &build_definitions_json(&["readVaultNote", write_tool_name]),
                    Some(read_only_mode),
                )
                .unwrap_err();
                assert!(
                    refused.contains("Write mode"),
                    "expected Write mode refusal for {write_tool_name}: {refused}"
                );
            }
        }

        // Mode parsing accepts ask/plan/write/None and refuses unknown or blank strings.
        assert_eq!(
            PapelizSubscriptionAssistantMode::from_optional_mode_text(None),
            Ok(None)
        );
        assert_eq!(
            PapelizSubscriptionAssistantMode::from_optional_mode_text(Some("ask")),
            Ok(Some(PapelizSubscriptionAssistantMode::Ask))
        );
        assert_eq!(
            PapelizSubscriptionAssistantMode::from_optional_mode_text(Some("plan")),
            Ok(Some(PapelizSubscriptionAssistantMode::Plan))
        );
        assert_eq!(
            PapelizSubscriptionAssistantMode::from_optional_mode_text(Some("write")),
            Ok(Some(PapelizSubscriptionAssistantMode::Write))
        );
        assert!(PapelizSubscriptionAssistantMode::from_optional_mode_text(Some("")).is_err());
        assert!(PapelizSubscriptionAssistantMode::from_optional_mode_text(Some("admin")).is_err());

        // Defense-in-depth at runtime call dispatch: a write tool call in Ask mode never reaches
        // the page even if its name were present in the link's tool name set.
        let read_only_turn_state = Arc::new(PapelizNoteToolServerLinkTurnState {
            note_tool_link_secret: "a-made-up-test-secret".into(),
            note_tool_names: ["readVaultNote", "proposeVaultEntriesTrash"]
                .map(str::to_string)
                .into(),
            assistant_mode: Some(PapelizSubscriptionAssistantMode::Ask),
            note_tool_mcp_tools: convert_papeliz_note_tool_definitions_to_mcp_tools_for_mode(
                &read_only_json,
                Some(PapelizSubscriptionAssistantMode::Ask),
            )
            .unwrap(),
            on_note_tool_call: Box::new(|_| panic!("write tool call must not reach the page")),
            waiting_note_tool_call_answer_senders: Mutex::new(Some(HashMap::new())),
            link_connection_count: AtomicUsize::new(0),
        });
        let mut link_reader = Cursor::new(link_lines(&[
            PapelizNoteToolLinkMessage::Hello {
                note_tool_link_secret: "a-made-up-test-secret".into(),
            },
            PapelizNoteToolLinkMessage::NoteToolCall {
                note_tool_name: "proposeVaultEntriesTrash".into(),
                note_tool_arguments_json: r#"{"wholeVault":true,"reason":"test"}"#.into(),
            },
        ]));
        let mut link_writer = Vec::new();
        serve_papeliz_note_tool_server_link_connection(
            &mut link_reader,
            &mut link_writer,
            &read_only_turn_state,
        )
        .unwrap();
        let link_messages = read_link_messages(&link_writer);
        assert!(matches!(
            &link_messages[1],
            PapelizNoteToolLinkMessage::NoteToolAnswer {
                note_tool_call_succeeded: false,
                ..
            }
        ));
    }

    #[test]
    fn only_the_same_secret_matches() {
        assert!(is_same_note_tool_link_secret("0a1b2c", "0a1b2c"));
        assert!(!is_same_note_tool_link_secret("0a1b2d", "0a1b2c"));
        assert!(!is_same_note_tool_link_secret("0a1b2c00", "0a1b2c"));
        assert!(!is_same_note_tool_link_secret("", "0a1b2c"));
    }

    #[test]
    fn lines_lose_their_endings_and_an_endless_line_is_refused() {
        let mut line_reader = Cursor::new(b"first\r\nsecond\nlast without an ending".to_vec());
        assert_eq!(
            read_papeliz_note_tool_server_line(&mut line_reader)
                .unwrap()
                .as_deref(),
            Some("first")
        );
        assert_eq!(
            read_papeliz_note_tool_server_line(&mut line_reader)
                .unwrap()
                .as_deref(),
            Some("second")
        );
        assert_eq!(
            read_papeliz_note_tool_server_line(&mut line_reader)
                .unwrap()
                .as_deref(),
            Some("last without an ending")
        );
        assert_eq!(
            read_papeliz_note_tool_server_line(&mut line_reader).unwrap(),
            None
        );

        let endless_line =
            vec![b'x'; PAPELIZ_NOTE_TOOL_SERVER_LINE_MAXIMUM_BYTE_COUNT as usize + 10];
        assert!(read_papeliz_note_tool_server_line(&mut Cursor::new(endless_line)).is_err());
    }

    #[test]
    fn a_wrong_secret_gets_no_tools_and_no_call_reaches_the_page() {
        let link_turn_state =
            sample_link_turn_state(Box::new(|_| panic!("no call may reach the page")));
        let mut link_reader = Cursor::new(link_lines(&[
            PapelizNoteToolLinkMessage::Hello {
                note_tool_link_secret: "a-wrong-secret".into(),
            },
            PapelizNoteToolLinkMessage::NoteToolCall {
                note_tool_name: "readVaultNote".into(),
                note_tool_arguments_json: "{}".into(),
            },
        ]));
        let mut link_writer = Vec::new();
        serve_papeliz_note_tool_server_link_connection(
            &mut link_reader,
            &mut link_writer,
            &link_turn_state,
        )
        .unwrap();
        assert!(link_writer.is_empty());
    }

    #[test]
    fn a_call_waits_for_the_pages_answer_and_an_unknown_tool_never_reaches_the_page() {
        let (page_call_sender, page_call_receiver) = mpsc::channel();
        let link_turn_state = sample_link_turn_state(Box::new(move |note_tool_call| {
            page_call_sender.send(note_tool_call).unwrap();
        }));
        let connection_turn_state = Arc::clone(&link_turn_state);
        let connection_thread = std::thread::spawn(move || {
            let mut link_reader = Cursor::new(link_lines(&[
                PapelizNoteToolLinkMessage::Hello {
                    note_tool_link_secret: "a-made-up-test-secret".into(),
                },
                PapelizNoteToolLinkMessage::NoteToolCall {
                    note_tool_name: "runShellCommand".into(),
                    note_tool_arguments_json: "{}".into(),
                },
                PapelizNoteToolLinkMessage::NoteToolCall {
                    note_tool_name: "readVaultNote".into(),
                    note_tool_arguments_json: json!({ "vaultNoteRelativePath": "Garden.md" })
                        .to_string(),
                },
            ]));
            let mut link_writer = Vec::new();
            serve_papeliz_note_tool_server_link_connection(
                &mut link_reader,
                &mut link_writer,
                &connection_turn_state,
            )
            .unwrap();
            link_writer
        });

        let page_call = page_call_receiver
            .recv_timeout(Duration::from_secs(10))
            .unwrap();
        assert_eq!(page_call.note_tool_name, "readVaultNote");
        assert_eq!(
            page_call.note_tool_arguments_json,
            r#"{"vaultNoteRelativePath":"Garden.md"}"#
        );
        assert!(page_call.note_tool_call_id.starts_with("note-tool-call-"));
        link_turn_state
            .answer_waiting_note_tool_call(
                &page_call.note_tool_call_id,
                r#"{"noteText":"Water twice a week."}"#,
                true,
            )
            .unwrap();
        // Answered once only.
        assert!(link_turn_state
            .answer_waiting_note_tool_call(&page_call.note_tool_call_id, "again", true)
            .is_err());

        let link_messages = read_link_messages(&connection_thread.join().unwrap());
        assert_eq!(link_messages.len(), 3);
        assert!(
            matches!(&link_messages[0], PapelizNoteToolLinkMessage::HelloAccepted { note_tool_mcp_tools } if note_tool_mcp_tools.len() == 2)
        );
        assert!(matches!(
            &link_messages[1],
            PapelizNoteToolLinkMessage::NoteToolAnswer {
                note_tool_call_succeeded: false,
                ..
            }
        ));
        assert_eq!(
            link_messages[2],
            PapelizNoteToolLinkMessage::NoteToolAnswer {
                note_tool_outcome_text: r#"{"noteText":"Water twice a week."}"#.into(),
                note_tool_call_succeeded: true,
            }
        );
        assert!(page_call_receiver.try_recv().is_err());
    }

    #[test]
    fn the_launch_is_this_program_in_its_note_tool_server_mode_with_the_link_in_its_environment() {
        let note_tool_server_launch = build_papeliz_note_tool_server_launch(
            std::path::Path::new(r"C:\Program Files\Papeliz\papeliz-desktop.exe"),
            r"\\.\pipe\papeliz-note-tools-00112233445566778899aabbccddeeff",
            "a-made-up-test-secret",
        );
        assert_eq!(
            note_tool_server_launch.note_tool_server_command_path,
            PathBuf::from(r"C:\Program Files\Papeliz\papeliz-desktop.exe")
        );
        assert_eq!(
            note_tool_server_launch.note_tool_server_arguments,
            vec!["--papeliz-note-tool-server"]
        );
        assert_eq!(
            note_tool_server_launch.note_tool_server_environment,
            vec![
                (
                    "PAPELIZ_NOTE_TOOL_SERVER_LINK_PIPE_NAME".to_string(),
                    r"\\.\pipe\papeliz-note-tools-00112233445566778899aabbccddeeff".to_string()
                ),
                (
                    "PAPELIZ_NOTE_TOOL_SERVER_LINK_SECRET".to_string(),
                    "a-made-up-test-secret".to_string()
                ),
            ]
        );
    }

    #[test]
    fn the_server_connects_to_no_pipe_but_a_papeliz_link() {
        for refused_pipe_name in [
            r"C:\Users\someone\notes.md",
            r"\\.\pipe\another-program",
            r"\\.\pipe\papeliz-note-tools-not-hex-not-hex-not-hex-no",
            r"\\.\pipe\papeliz-note-tools-0011",
        ] {
            assert!(connect_papeliz_note_tool_server_link(refused_pipe_name, "secret").is_err());
        }
    }

    fn sample_link_request() -> PapelizNoteToolServerLinkRequest {
        PapelizNoteToolServerLinkRequest {
            subscription_program_id: PapelizSubscriptionProgramId::Codex,
            papeliz_chat_session_id: "a-made-up-chat-session".into(),
            note_tool_definitions_json: sample_note_tool_definitions_json(),
        }
    }

    fn launch_environment_value(
        note_tool_server_launch: &PapelizNoteToolServerLaunch,
        variable_name: &str,
    ) -> String {
        note_tool_server_launch
            .note_tool_server_environment
            .iter()
            .find(|(launch_variable_name, _)| launch_variable_name == variable_name)
            .map(|(_, launch_variable_value)| launch_variable_value.clone())
            .unwrap()
    }

    // The whole link on a real pipe: the server's end greets, calls, and gets the page's answer; a wrong
    // secret is refused; closing ends a waiting call and the pipe.
    #[cfg(target_os = "windows")]
    #[test]
    fn a_real_pipe_carries_a_call_and_its_answer_and_closes_with_the_turn() {
        let (page_call_sender, page_call_receiver) = mpsc::channel();
        let note_tool_server_link = open_papeliz_note_tool_server_link(
            sample_link_request(),
            Box::new(move |note_tool_call| {
                page_call_sender.send(note_tool_call).unwrap();
            }),
        )
        .unwrap();
        let note_tool_server_launch = note_tool_server_link.note_tool_server_launch();
        assert_eq!(
            note_tool_server_launch.note_tool_server_command_path,
            std::env::current_exe().unwrap()
        );
        let note_tool_link_pipe_name = launch_environment_value(
            &note_tool_server_launch,
            PAPELIZ_NOTE_TOOL_SERVER_LINK_PIPE_NAME_VARIABLE,
        );
        let note_tool_link_secret = launch_environment_value(
            &note_tool_server_launch,
            PAPELIZ_NOTE_TOOL_SERVER_LINK_SECRET_VARIABLE,
        );
        assert_eq!(note_tool_link_secret.len(), 64);

        assert!(
            connect_papeliz_note_tool_server_link(&note_tool_link_pipe_name, "a-wrong-secret")
                .is_err()
        );

        let (mut link_connection, note_tool_mcp_tools) = connect_papeliz_note_tool_server_link(
            &note_tool_link_pipe_name,
            &note_tool_link_secret,
        )
        .unwrap();
        assert_eq!(note_tool_mcp_tools.len(), 2);
        let first_call_thread = std::thread::spawn(move || {
            let first_answer = link_connection.forward_note_tool_call_over_link(
                "readVaultNote",
                r#"{"vaultNoteRelativePath":"Garden.md"}"#,
            );
            (link_connection, first_answer)
        });
        let first_page_call = page_call_receiver
            .recv_timeout(Duration::from_secs(10))
            .unwrap();
        assert_eq!(first_page_call.note_tool_name, "readVaultNote");
        note_tool_server_link
            .answer_note_tool_call(
                &first_page_call.note_tool_call_id,
                r#"{"noteText":"Water twice a week."}"#,
                true,
            )
            .unwrap();
        let (mut link_connection, first_answer) = first_call_thread.join().unwrap();
        assert_eq!(
            first_answer,
            PapelizNoteToolServerAnswer {
                note_tool_outcome_text: r#"{"noteText":"Water twice a week."}"#.into(),
                note_tool_call_succeeded: true,
            }
        );

        // A second call is still waiting for the page when the turn ends.
        let second_call_thread = std::thread::spawn(move || {
            let second_answer = link_connection.forward_note_tool_call_over_link(
                "proposeVaultNoteCreate",
                r#"{"vaultNoteRelativePath":"Compost.md","noteText":"Leaves."}"#,
            );
            // The closed link has ended the connection, so a later call fails at once.
            let third_answer =
                link_connection.forward_note_tool_call_over_link("readVaultNote", "{}");
            (second_answer, third_answer)
        });
        let second_page_call = page_call_receiver
            .recv_timeout(Duration::from_secs(10))
            .unwrap();
        note_tool_server_link.close_note_tool_server_link();
        let (second_answer, third_answer) = second_call_thread.join().unwrap();
        assert!(!second_answer.note_tool_call_succeeded);
        assert!(!third_answer.note_tool_call_succeeded);
        assert!(page_call_receiver.try_recv().is_err());
        assert!(note_tool_server_link
            .answer_note_tool_call(&second_page_call.note_tool_call_id, "{}", true)
            .is_err());
        drop(note_tool_server_link);

        assert!(connect_papeliz_note_tool_server_link(
            &note_tool_link_pipe_name,
            &note_tool_link_secret
        )
        .is_err());
    }

    // Each turn's link has its own pipe name and secret.
    #[cfg(target_os = "windows")]
    #[test]
    fn every_turn_gets_its_own_pipe_and_secret() {
        let first_link =
            open_papeliz_note_tool_server_link(sample_link_request(), Box::new(|_| {})).unwrap();
        let second_link =
            open_papeliz_note_tool_server_link(sample_link_request(), Box::new(|_| {})).unwrap();
        assert_ne!(
            first_link.note_tool_server_launch(),
            second_link.note_tool_server_launch()
        );
    }
}
