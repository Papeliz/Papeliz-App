// Papeliz's note tool server: a small MCP server over stdin and stdout, started for one turn by the
// subscription program (Codex, Muse), because the runner names it in the program's launch
// (build_papeliz_note_tool_server_launch). It is this same desktop program, started with
// --papeliz-note-tool-server, so there is no second program to install, and it never opens a window.
// It offers the turn's note tools and hands each call to the app over the turn's local link
// (papeliz_desktop_subscription_note_tool_server_link.rs). It opens no file, vault or network connection
// of its own: the page runs every call, and a write is only ever a proposal the person accepts.

use std::collections::HashSet;
use std::ffi::{OsStr, OsString};
use std::io::{BufRead, Write};
use std::process::ExitCode;
use std::sync::{mpsc, Arc, Mutex, PoisonError};

use serde_json::{json, Value};

use crate::papeliz_desktop_subscription_note_tool_server_link::{
    connect_papeliz_note_tool_server_link_from_environment, read_papeliz_note_tool_server_line,
    write_papeliz_note_tool_server_line, PapelizNoteToolServerAnswer,
};

pub const PAPELIZ_NOTE_TOOL_SERVER_START_ARGUMENT: &str = "--papeliz-note-tool-server";

// The MCP versions this server speaks, newest first. A client asking for another gets the newest.
const PAPELIZ_NOTE_TOOL_SERVER_MCP_PROTOCOL_VERSIONS: [&str; 3] =
    ["2025-06-18", "2025-03-26", "2024-11-05"];

const JSON_RPC_PARSE_ERROR_CODE: i64 = -32700;
const JSON_RPC_INVALID_REQUEST_CODE: i64 = -32600;
const JSON_RPC_METHOD_NOT_FOUND_CODE: i64 = -32601;
const JSON_RPC_INVALID_PARAMS_CODE: i64 = -32602;

// True only for the program's own start of the server: the flag and nothing else.
pub fn is_papeliz_note_tool_server_start(
    start_arguments: impl IntoIterator<Item = OsString>,
) -> bool {
    let mut arguments_after_program = start_arguments.into_iter().skip(1);
    arguments_after_program.next().as_deref()
        == Some(OsStr::new(PAPELIZ_NOTE_TOOL_SERVER_START_ARGUMENT))
        && arguments_after_program.next().is_none()
}

// Runs the server until the program closes its stdin. Its few error lines go to stderr, which the
// program keeps in its own log, and never carry a note, a tool's arguments or the link's secret.
pub fn run_papeliz_note_tool_server_start_mode() -> ExitCode {
    let (mut link_connection, note_tool_mcp_tools) =
        match connect_papeliz_note_tool_server_link_from_environment() {
            Ok(connected_link) => connected_link,
            Err(link_problem) => {
                eprintln!("Papeliz note tool server: {link_problem}");
                return ExitCode::from(2);
            }
        };
    let served = serve_papeliz_note_tool_server(
        std::io::stdin().lock(),
        std::io::stdout(),
        note_tool_mcp_tools,
        move |note_tool_name: &str, note_tool_arguments_json: &str| {
            link_connection
                .forward_note_tool_call_over_link(note_tool_name, note_tool_arguments_json)
        },
    );
    match served {
        Ok(()) => ExitCode::SUCCESS,
        Err(_) => {
            eprintln!("Papeliz note tool server: its stdin or stdout failed.");
            ExitCode::FAILURE
        }
    }
}

// What the server does with one line from the program.
#[derive(Debug, PartialEq)]
enum PapelizNoteToolServerLineOutcome {
    Reply(Value),
    CallNoteTool {
        request_id: Value,
        note_tool_name: String,
        note_tool_arguments_json: String,
    },
    Nothing,
}

fn json_rpc_result(request_id: Value, result: Value) -> Value {
    json!({ "jsonrpc": "2.0", "id": request_id, "result": result })
}

fn json_rpc_error(request_id: Value, error_code: i64, error_message: &str) -> Value {
    json!({ "jsonrpc": "2.0", "id": request_id, "error": { "code": error_code, "message": error_message } })
}

fn read_papeliz_note_tool_server_line_outcome(
    program_line: &str,
    note_tool_mcp_tools: &[Value],
    note_tool_names: &HashSet<String>,
) -> PapelizNoteToolServerLineOutcome {
    let Ok(program_message) = serde_json::from_str::<Value>(program_line) else {
        return PapelizNoteToolServerLineOutcome::Reply(json_rpc_error(
            Value::Null,
            JSON_RPC_PARSE_ERROR_CODE,
            "Parse error",
        ));
    };
    let Some(program_message) = program_message.as_object() else {
        return PapelizNoteToolServerLineOutcome::Reply(json_rpc_error(
            Value::Null,
            JSON_RPC_INVALID_REQUEST_CODE,
            "Invalid Request",
        ));
    };
    // A notification (no ID) needs no answer, and the server sends no requests, so a response needs
    // nothing either.
    let (Some(message_method), Some(request_id)) = (
        program_message.get("method").and_then(Value::as_str),
        program_message.get("id").cloned(),
    ) else {
        return PapelizNoteToolServerLineOutcome::Nothing;
    };
    let message_params = program_message.get("params");
    match message_method {
        "initialize" => {
            let requested_protocol_version = message_params
                .and_then(|initialize_params| initialize_params.get("protocolVersion"))
                .and_then(Value::as_str)
                .filter(|requested_protocol_version| {
                    PAPELIZ_NOTE_TOOL_SERVER_MCP_PROTOCOL_VERSIONS
                        .contains(requested_protocol_version)
                })
                .unwrap_or(PAPELIZ_NOTE_TOOL_SERVER_MCP_PROTOCOL_VERSIONS[0]);
            PapelizNoteToolServerLineOutcome::Reply(json_rpc_result(
                request_id,
                json!({
                    "protocolVersion": requested_protocol_version,
                    "capabilities": { "tools": { "listChanged": false } },
                    "serverInfo": { "name": "papeliz", "version": env!("CARGO_PKG_VERSION") },
                }),
            ))
        }
        "ping" => PapelizNoteToolServerLineOutcome::Reply(json_rpc_result(request_id, json!({}))),
        "tools/list" => PapelizNoteToolServerLineOutcome::Reply(json_rpc_result(
            request_id,
            json!({ "tools": note_tool_mcp_tools }),
        )),
        "tools/call" => {
            let note_tool_name = message_params
                .and_then(|call_params| call_params.get("name"))
                .and_then(Value::as_str)
                .unwrap_or_default();
            if !note_tool_names.contains(note_tool_name) {
                return PapelizNoteToolServerLineOutcome::Reply(json_rpc_error(
                    request_id,
                    JSON_RPC_INVALID_PARAMS_CODE,
                    "Unknown tool",
                ));
            }
            let note_tool_arguments = message_params
                .and_then(|call_params| call_params.get("arguments"))
                .filter(|note_tool_arguments| note_tool_arguments.is_object())
                .cloned()
                .unwrap_or_else(|| json!({}));
            PapelizNoteToolServerLineOutcome::CallNoteTool {
                request_id,
                note_tool_name: note_tool_name.to_string(),
                note_tool_arguments_json: note_tool_arguments.to_string(),
            }
        }
        _ => PapelizNoteToolServerLineOutcome::Reply(json_rpc_error(
            request_id,
            JSON_RPC_METHOD_NOT_FOUND_CODE,
            "Method not found",
        )),
    }
}

fn write_papeliz_note_tool_server_reply(
    mcp_output: &Mutex<impl Write>,
    mcp_reply: &Value,
) -> std::io::Result<()> {
    let mut mcp_output = mcp_output.lock().unwrap_or_else(PoisonError::into_inner);
    write_papeliz_note_tool_server_line(&mut *mcp_output, mcp_reply)
}

// Serves MCP over the given input and output until the input ends. Tool calls run one at a time on
// their own thread, in order, so a ping or another request is still answered while a call waits for
// the person.
pub(crate) fn serve_papeliz_note_tool_server(
    mut mcp_input: impl BufRead,
    mcp_output: impl Write + Send + 'static,
    note_tool_mcp_tools: Vec<Value>,
    mut forward_note_tool_call: impl FnMut(&str, &str) -> PapelizNoteToolServerAnswer + Send + 'static,
) -> std::io::Result<()> {
    let note_tool_names: HashSet<String> = note_tool_mcp_tools
        .iter()
        .filter_map(|note_tool_mcp_tool| note_tool_mcp_tool.get("name").and_then(Value::as_str))
        .map(str::to_string)
        .collect();
    let mcp_output = Arc::new(Mutex::new(mcp_output));
    let (note_tool_call_sender, note_tool_call_receiver) =
        mpsc::channel::<(Value, String, String)>();
    let call_mcp_output = Arc::clone(&mcp_output);
    let note_tool_call_thread = std::thread::Builder::new()
        .name("papeliz-note-tool-calls".into())
        .spawn(move || {
            for (request_id, note_tool_name, note_tool_arguments_json) in note_tool_call_receiver {
                let note_tool_answer = forward_note_tool_call(&note_tool_name, &note_tool_arguments_json);
                let note_tool_result = json!({
                    "content": [{ "type": "text", "text": note_tool_answer.note_tool_outcome_text }],
                    "isError": !note_tool_answer.note_tool_call_succeeded,
                });
                if write_papeliz_note_tool_server_reply(&call_mcp_output, &json_rpc_result(request_id, note_tool_result))
                    .is_err()
                {
                    return;
                }
            }
        })?;

    let served = loop {
        let program_line = match read_papeliz_note_tool_server_line(&mut mcp_input) {
            Ok(Some(program_line)) => program_line,
            Ok(None) => break Ok(()),
            Err(read_error) => break Err(read_error),
        };
        if program_line.trim().is_empty() {
            continue;
        }
        match read_papeliz_note_tool_server_line_outcome(
            &program_line,
            &note_tool_mcp_tools,
            &note_tool_names,
        ) {
            PapelizNoteToolServerLineOutcome::Reply(mcp_reply) => {
                if let Err(write_error) =
                    write_papeliz_note_tool_server_reply(&mcp_output, &mcp_reply)
                {
                    break Err(write_error);
                }
            }
            PapelizNoteToolServerLineOutcome::CallNoteTool {
                request_id,
                note_tool_name,
                note_tool_arguments_json,
            } => {
                if note_tool_call_sender
                    .send((request_id, note_tool_name, note_tool_arguments_json))
                    .is_err()
                {
                    break Err(std::io::Error::new(
                        std::io::ErrorKind::BrokenPipe,
                        "The note tool calls stopped.",
                    ));
                }
            }
            PapelizNoteToolServerLineOutcome::Nothing => {}
        }
    };
    // The calls already sent still get their answers before the server ends.
    drop(note_tool_call_sender);
    let _ = note_tool_call_thread.join();
    served
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_note_tool_mcp_tools() -> Vec<Value> {
        vec![json!({
            "name": "readVaultNote",
            "description": "Read the whole Markdown text of one note.",
            "inputSchema": { "type": "object", "properties": { "vaultNoteRelativePath": { "type": "string" } } },
            "annotations": { "readOnlyHint": true },
        })]
    }

    fn line_outcome(program_line: &str) -> PapelizNoteToolServerLineOutcome {
        let note_tool_mcp_tools = sample_note_tool_mcp_tools();
        let note_tool_names = HashSet::from(["readVaultNote".to_string()]);
        read_papeliz_note_tool_server_line_outcome(
            program_line,
            &note_tool_mcp_tools,
            &note_tool_names,
        )
    }

    fn reply_of(line_outcome: PapelizNoteToolServerLineOutcome) -> Value {
        match line_outcome {
            PapelizNoteToolServerLineOutcome::Reply(mcp_reply) => mcp_reply,
            other_outcome => panic!("expected a reply, got {other_outcome:?}"),
        }
    }

    #[test]
    fn only_the_flag_alone_starts_the_server() {
        let start = |start_arguments: &[&str]| {
            is_papeliz_note_tool_server_start(
                start_arguments
                    .iter()
                    .map(OsString::from)
                    .collect::<Vec<_>>(),
            )
        };
        assert!(start(&[
            "papeliz-desktop.exe",
            "--papeliz-note-tool-server"
        ]));
        assert!(!start(&["papeliz-desktop.exe"]));
        assert!(!start(&[
            "papeliz-desktop.exe",
            "--papeliz-note-tool-server",
            "extra"
        ]));
        assert!(!start(&["papeliz-desktop.exe", "Garden.md"]));
    }

    #[test]
    fn initialize_answers_in_the_clients_version_or_the_newest() {
        let initialize_reply = reply_of(line_outcome(
            r#"{"jsonrpc":"2.0","id":0,"method":"initialize","params":{"protocolVersion":"2025-03-26","capabilities":{},"clientInfo":{"name":"a-client","version":"1"}}}"#,
        ));
        assert_eq!(initialize_reply["id"], 0);
        assert_eq!(initialize_reply["result"]["protocolVersion"], "2025-03-26");
        assert_eq!(
            initialize_reply["result"]["capabilities"]["tools"]["listChanged"],
            false
        );
        assert_eq!(initialize_reply["result"]["serverInfo"]["name"], "papeliz");

        let later_version_reply = reply_of(line_outcome(
            r#"{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2099-01-01"}}"#,
        ));
        assert_eq!(
            later_version_reply["result"]["protocolVersion"],
            "2025-06-18"
        );
    }

    #[test]
    fn the_tools_list_is_the_turns_tools() {
        let tools_reply = reply_of(line_outcome(
            r#"{"jsonrpc":"2.0","id":"list-1","method":"tools/list","params":{}}"#,
        ));
        assert_eq!(tools_reply["id"], "list-1");
        assert_eq!(
            tools_reply["result"]["tools"],
            json!(sample_note_tool_mcp_tools())
        );
    }

    #[test]
    fn a_known_tool_call_is_passed_on_and_an_unknown_one_refused() {
        assert_eq!(
            line_outcome(
                r#"{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"readVaultNote","arguments":{"vaultNoteRelativePath":"Garden.md"}}}"#
            ),
            PapelizNoteToolServerLineOutcome::CallNoteTool {
                request_id: json!(2),
                note_tool_name: "readVaultNote".into(),
                note_tool_arguments_json: r#"{"vaultNoteRelativePath":"Garden.md"}"#.into(),
            }
        );
        assert_eq!(
            line_outcome(
                r#"{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"readVaultNote"}}"#
            ),
            PapelizNoteToolServerLineOutcome::CallNoteTool {
                request_id: json!(3),
                note_tool_name: "readVaultNote".into(),
                note_tool_arguments_json: "{}".into(),
            }
        );
        let unknown_tool_reply = reply_of(line_outcome(
            r#"{"jsonrpc":"2.0","id":4,"method":"tools/call","params":{"name":"runShellCommand","arguments":{}}}"#,
        ));
        assert_eq!(
            unknown_tool_reply["error"]["code"],
            JSON_RPC_INVALID_PARAMS_CODE
        );
    }

    #[test]
    fn notifications_and_responses_get_nothing_and_the_rest_a_json_rpc_answer() {
        assert_eq!(
            line_outcome(r#"{"jsonrpc":"2.0","method":"notifications/initialized"}"#),
            PapelizNoteToolServerLineOutcome::Nothing
        );
        assert_eq!(
            line_outcome(r#"{"jsonrpc":"2.0","id":5,"result":{}}"#),
            PapelizNoteToolServerLineOutcome::Nothing
        );
        assert_eq!(
            reply_of(line_outcome(r#"{"jsonrpc":"2.0","id":6,"method":"ping"}"#)),
            json!({ "jsonrpc": "2.0", "id": 6, "result": {} })
        );
        assert_eq!(
            reply_of(line_outcome(
                r#"{"jsonrpc":"2.0","id":7,"method":"resources/list"}"#
            ))["error"]["code"],
            JSON_RPC_METHOD_NOT_FOUND_CODE
        );
        assert_eq!(
            reply_of(line_outcome("not JSON"))["error"]["code"],
            JSON_RPC_PARSE_ERROR_CODE
        );
        assert_eq!(
            reply_of(line_outcome("[1,2]"))["error"]["code"],
            JSON_RPC_INVALID_REQUEST_CODE
        );
    }

    // Collects what the server writes, for the tests to read after it ends.
    #[derive(Clone, Default)]
    struct SharedTestOutput(Arc<Mutex<Vec<u8>>>);

    impl Write for SharedTestOutput {
        fn write(&mut self, written_bytes: &[u8]) -> std::io::Result<usize> {
            self.0.lock().unwrap().extend_from_slice(written_bytes);
            Ok(written_bytes.len())
        }
        fn flush(&mut self) -> std::io::Result<()> {
            Ok(())
        }
    }

    impl SharedTestOutput {
        fn replies(&self) -> Vec<Value> {
            String::from_utf8(self.0.lock().unwrap().clone())
                .unwrap()
                .lines()
                .map(|reply_line| serde_json::from_str(reply_line).unwrap())
                .collect()
        }
    }

    #[test]
    fn a_session_answers_every_request_and_each_call_with_the_pages_answer() {
        let program_lines = [
            r#"{"jsonrpc":"2.0","id":0,"method":"initialize","params":{"protocolVersion":"2025-06-18"}}"#,
            r#"{"jsonrpc":"2.0","method":"notifications/initialized"}"#,
            "",
            r#"{"jsonrpc":"2.0","id":1,"method":"tools/list"}"#,
            r#"{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"readVaultNote","arguments":{"vaultNoteRelativePath":"Garden.md"}}}"#,
            r#"{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"readVaultNote","arguments":{"vaultNoteRelativePath":"Missing.md"}}}"#,
            r#"{"jsonrpc":"2.0","id":4,"method":"ping"}"#,
        ]
        .join("\n");
        let test_output = SharedTestOutput::default();
        let forwarded_calls = Arc::new(Mutex::new(Vec::new()));
        let forwarded_calls_seen = Arc::clone(&forwarded_calls);
        serve_papeliz_note_tool_server(
            std::io::Cursor::new(program_lines.into_bytes()),
            test_output.clone(),
            sample_note_tool_mcp_tools(),
            move |note_tool_name: &str, note_tool_arguments_json: &str| {
                forwarded_calls_seen.lock().unwrap().push((
                    note_tool_name.to_string(),
                    note_tool_arguments_json.to_string(),
                ));
                if note_tool_arguments_json.contains("Garden.md") {
                    PapelizNoteToolServerAnswer {
                        note_tool_outcome_text: r#"{"noteText":"Water twice a week."}"#.into(),
                        note_tool_call_succeeded: true,
                    }
                } else {
                    PapelizNoteToolServerAnswer::failed("There is no note with that name or path.")
                }
            },
        )
        .unwrap();

        assert_eq!(forwarded_calls.lock().unwrap().len(), 2);
        let replies = test_output.replies();
        assert_eq!(replies.len(), 5);
        let reply_with_id = |request_id: i64| {
            replies
                .iter()
                .find(|mcp_reply| mcp_reply["id"] == request_id)
                .cloned()
                .unwrap()
        };
        assert_eq!(
            reply_with_id(1)["result"]["tools"][0]["name"],
            "readVaultNote"
        );
        assert_eq!(
            reply_with_id(2)["result"],
            json!({ "content": [{ "type": "text", "text": r#"{"noteText":"Water twice a week."}"# }], "isError": false })
        );
        assert_eq!(reply_with_id(3)["result"]["isError"], true);
        assert_eq!(reply_with_id(4)["result"], json!({}));
    }
}

// Real program turns through the runner, the program and this server. Never run by `cargo test` alone:
// each one uses the person's own plan. Run one by name, with only made-up words and no vault, after
// `cargo build --bin papeliz-desktop` (the server is the debug build's note tool server mode):
// `cargo test <test name> -- --ignored --nocapture`. Each runs in the runner's own fixed folder, the one
// the product uses, so a program adds its trust entry for that folder once only.
#[cfg(all(test, target_os = "windows"))]
mod real_program_turn_checks {
    use std::collections::BTreeMap;
    use std::path::{Path, PathBuf};
    use std::sync::{mpsc, Arc, Mutex};
    use std::time::Duration;

    use serde_json::{json, Value};

    use crate::papeliz_desktop_subscription_driver_codex::PapelizSubscriptionDriverCodex;
    use crate::papeliz_desktop_subscription_driver_contract::*;
    use crate::papeliz_desktop_subscription_driver_muse::PapelizSubscriptionDriverMuse;
    use crate::papeliz_desktop_subscription_note_tool_server_link::open_papeliz_note_tool_server_link;
    use crate::papeliz_desktop_subscription_runner::PapelizSubscriptionRunner;

    // The program that serves as the note tool server: an installed build named in
    // PAPELIZ_NOTE_TOOL_SERVER_CHECK_PROGRAM, or else the debug build. A test binary has no note tool
    // server mode of its own.
    fn note_tool_server_check_program() -> PathBuf {
        std::env::var_os("PAPELIZ_NOTE_TOOL_SERVER_CHECK_PROGRAM")
            .map(PathBuf::from)
            .unwrap_or_else(|| {
                Path::new(env!("CARGO_MANIFEST_DIR"))
                    .join("target")
                    .join("debug")
                    .join("papeliz-desktop.exe")
            })
    }

    // A short name for an installed build's check, for its folders and files ("nsis", "msix").
    fn note_tool_server_check_label() -> String {
        std::env::var("PAPELIZ_NOTE_TOOL_SERVER_CHECK_LABEL")
            .unwrap_or_else(|_| "installed".to_string())
    }

    // The product's own runner folder; the runner adds the program's name under it.
    fn product_subscription_runner_folder_path() -> PathBuf {
        PathBuf::from(std::env::var("LOCALAPPDATA").expect("LOCALAPPDATA"))
            .join("com.papeliz.desktop")
            .join("subscription-runner")
    }

    struct NoteToolServerLinkWithCheckProgram(Box<dyn PapelizNoteToolServerLink>);

    impl PapelizNoteToolServerLink for NoteToolServerLinkWithCheckProgram {
        fn note_tool_server_launch(&self) -> PapelizNoteToolServerLaunch {
            PapelizNoteToolServerLaunch {
                note_tool_server_command_path: note_tool_server_check_program(),
                ..self.0.note_tool_server_launch()
            }
        }
        fn answer_note_tool_call(
            &self,
            note_tool_call_id: &str,
            note_tool_outcome_text: &str,
            note_tool_call_succeeded: bool,
        ) -> Result<(), String> {
            self.0.answer_note_tool_call(
                note_tool_call_id,
                note_tool_outcome_text,
                note_tool_call_succeeded,
            )
        }
        fn close_note_tool_server_link(&self) {
            self.0.close_note_tool_server_link()
        }
    }

    fn open_note_tool_server_link_with_check_program(
        note_tool_server_link_request: PapelizNoteToolServerLinkRequest,
        on_note_tool_call: Box<dyn Fn(PapelizNoteToolCallFromServer) + Send + Sync>,
    ) -> Result<Box<dyn PapelizNoteToolServerLink>, String> {
        let note_tool_server_link =
            open_papeliz_note_tool_server_link(note_tool_server_link_request, on_note_tool_call)?;
        Ok(Box::new(NoteToolServerLinkWithCheckProgram(
            note_tool_server_link,
        )))
    }

    // Which kinds of message the program sent, counted by method (and by item type for items), and how
    // the driver answered any request: names only, never a message's text.
    type ObservedMessageCounts = Arc<Mutex<BTreeMap<String, usize>>>;

    fn observed_message_kind(program_message_line: &str) -> Option<String> {
        let program_message: Value = serde_json::from_str(program_message_line).ok()?;
        let message_method = program_message.get("method")?.as_str()?.to_string();
        let item_type = program_message
            .get("params")
            .and_then(|message_params| message_params.get("item"))
            .and_then(|message_item| message_item.get("type"))
            .and_then(Value::as_str);
        Some(match item_type {
            Some(item_type) => format!("{message_method} ({item_type})"),
            None => message_method,
        })
    }

    fn observed_reply_kind(reply_line: &str) -> String {
        let Ok(reply_message) = serde_json::from_str::<Value>(reply_line) else {
            return "a reply that isn't JSON".to_string();
        };
        let reply_result = reply_message.get("result");
        let reply_choice = reply_result
            .and_then(|result| result.get("action").or_else(|| result.get("decision")))
            .map(Value::to_string)
            .unwrap_or_default();
        match (reply_message.get("method"), reply_result) {
            (Some(reply_method), _) => format!("request {reply_method}"),
            (None, Some(_)) => format!("result {reply_choice}"),
            (None, None) => "error".to_string(),
        }
    }

    // Muse's own log of a session (`session/start`'s `session.path`), for `muse trace inspect`.
    type ObservedSessionLogPath = Arc<Mutex<Option<String>>>;
    // What Codex says about Papeliz's server: its `mcpServerStatus/list` entry, or its failed startup.
    type ObservedPapelizServerStatus = Arc<Mutex<Option<Value>>>;

    #[derive(Clone, Copy, PartialEq)]
    enum NoteToolTurnCheckKind {
        // A real turn, on the person's own plan.
        RealModelCall,
        // Muse's `echo` provider: a whole turn with no model call.
        OfflineEchoProvider,
        // Codex's connection and thread, then `mcpServerStatus/list` for Papeliz's server instead of a turn.
        CodexServerStatusOnly,
    }

    const CODEX_SERVER_STATUS_REQUEST_ID: u64 = 9001;

    fn ended_check_reading() -> PapelizSubscriptionProgramMessageReading {
        PapelizSubscriptionProgramMessageReading {
            turn_events: vec![PapelizSubscriptionTurnEvent::TurnFinished],
            replies_to_program: Vec::new(),
            protocol_progress: vec![PapelizSubscriptionProtocolProgress::TurnEnded],
        }
    }

    struct ObservedProtocolSession {
        protocol_session: Box<dyn PapelizSubscriptionProtocolSession>,
        observed_message_counts: ObservedMessageCounts,
        observed_session_log_path: ObservedSessionLogPath,
        note_tool_turn_check_kind: NoteToolTurnCheckKind,
        observed_papeliz_server_status: ObservedPapelizServerStatus,
        codex_thread_id: Option<String>,
        is_connection_opened: bool,
        is_papeliz_server_ready: bool,
        has_asked_papeliz_server_status: bool,
    }

    impl ObservedProtocolSession {
        // Asked once the thread is open and Codex has said Papeliz's server is ready.
        fn codex_server_status_request(&mut self) -> Option<String> {
            let codex_thread_id = self.codex_thread_id.clone()?;
            if !self.is_connection_opened
                || !self.is_papeliz_server_ready
                || self.has_asked_papeliz_server_status
            {
                return None;
            }
            self.has_asked_papeliz_server_status = true;
            Some(
                json!({
                    "id": CODEX_SERVER_STATUS_REQUEST_ID,
                    "method": "mcpServerStatus/list",
                    "params": { "threadId": codex_thread_id, "serverName": "papeliz", "detail": "toolsAndAuthOnly" },
                })
                .to_string(),
            )
        }
    }

    impl PapelizSubscriptionProtocolSession for ObservedProtocolSession {
        fn connection_opening_messages(&mut self) -> Vec<String> {
            self.protocol_session.connection_opening_messages()
        }
        fn turn_start_messages(&mut self) -> Vec<String> {
            if self.note_tool_turn_check_kind != NoteToolTurnCheckKind::CodexServerStatusOnly {
                return self.protocol_session.turn_start_messages();
            }
            self.is_connection_opened = true;
            self.codex_server_status_request().into_iter().collect()
        }
        fn turn_cancel_messages(&mut self) -> Vec<String> {
            self.protocol_session.turn_cancel_messages()
        }
        fn read_program_message(
            &mut self,
            program_message_line: &str,
        ) -> PapelizSubscriptionProgramMessageReading {
            let program_message: Value =
                serde_json::from_str(program_message_line).unwrap_or(Value::Null);
            let is_server_status_check =
                self.note_tool_turn_check_kind == NoteToolTurnCheckKind::CodexServerStatusOnly;
            if is_server_status_check {
                if let Some(codex_thread_id) = program_message
                    .pointer("/result/thread/id")
                    .and_then(Value::as_str)
                {
                    self.codex_thread_id = Some(codex_thread_id.to_string());
                }
                if program_message.get("id") == Some(&json!(CODEX_SERVER_STATUS_REQUEST_ID)) {
                    let papeliz_server_status = program_message
                        .pointer("/result/data")
                        .and_then(Value::as_array)
                        .and_then(|server_statuses| {
                            server_statuses.iter().find(|server_status| {
                                server_status.get("name") == Some(&json!("papeliz"))
                            })
                        })
                        .cloned()
                        .unwrap_or_else(|| program_message.clone());
                    *self.observed_papeliz_server_status.lock().unwrap() =
                        Some(papeliz_server_status);
                    return ended_check_reading();
                }
            }
            let mut program_message_reading = self
                .protocol_session
                .read_program_message(program_message_line);
            let is_papeliz_server_startup = program_message.get("method")
                == Some(&json!("mcpServer/startupStatus/updated"))
                && program_message.pointer("/params/name") == Some(&json!("papeliz"));
            if is_server_status_check && is_papeliz_server_startup {
                match program_message
                    .pointer("/params/status")
                    .and_then(Value::as_str)
                {
                    Some("ready") => {
                        self.is_papeliz_server_ready = true;
                        program_message_reading
                            .replies_to_program
                            .extend(self.codex_server_status_request());
                    }
                    Some("failed") => {
                        *self.observed_papeliz_server_status.lock().unwrap() = Some(json!({
                            "startupStatus": "failed",
                            "error": program_message.pointer("/params/error"),
                            "failureReason": program_message.pointer("/params/failureReason"),
                        }));
                        return ended_check_reading();
                    }
                    _ => {}
                }
            }
            let session_log_path = serde_json::from_str::<Value>(program_message_line)
                .ok()
                .and_then(|program_message| {
                    program_message
                        .pointer("/result/session/path")
                        .and_then(Value::as_str)
                        .map(str::to_string)
                });
            if session_log_path.is_some() {
                *self.observed_session_log_path.lock().unwrap() = session_log_path;
            }
            let mut observed_message_counts = self.observed_message_counts.lock().unwrap();
            if let Some(message_kind) = observed_message_kind(program_message_line) {
                *observed_message_counts.entry(message_kind).or_default() += 1;
            }
            for reply_line in &program_message_reading.replies_to_program {
                *observed_message_counts
                    .entry(format!(
                        "driver answered: {}",
                        observed_reply_kind(reply_line)
                    ))
                    .or_default() += 1;
            }
            program_message_reading
        }
    }

    // The program's own driver, with what its program sent counted. For an offline echo turn, the one
    // change is the provider: `echo`, which answers with no model call.
    struct ObservedSubscriptionDriver {
        subscription_driver: Arc<dyn PapelizSubscriptionDriver>,
        observed_message_counts: ObservedMessageCounts,
        observed_session_log_path: ObservedSessionLogPath,
        observed_papeliz_server_status: ObservedPapelizServerStatus,
        note_tool_turn_check_kind: NoteToolTurnCheckKind,
    }

    impl PapelizSubscriptionDriver for ObservedSubscriptionDriver {
        fn subscription_program_id(&self) -> PapelizSubscriptionProgramId {
            self.subscription_driver.subscription_program_id()
        }
        fn program_file_stem(&self) -> &'static str {
            self.subscription_driver.program_file_stem()
        }
        fn supported_version_range(&self) -> PapelizSubscriptionSupportedVersionRange {
            self.subscription_driver.supported_version_range()
        }
        fn version_command_arguments(&self) -> Vec<String> {
            self.subscription_driver.version_command_arguments()
        }
        fn read_program_version(
            &self,
            version_command_output: &PapelizSubscriptionProgramCommandOutput,
        ) -> Option<PapelizSubscriptionProgramVersionNumbers> {
            self.subscription_driver
                .read_program_version(version_command_output)
        }
        fn update_command_text(&self) -> String {
            self.subscription_driver.update_command_text()
        }
        fn sign_in_check(&self) -> PapelizSubscriptionSignInCheck {
            self.subscription_driver.sign_in_check()
        }
        fn read_sign_in_command_output(
            &self,
            sign_in_command_output: &PapelizSubscriptionProgramCommandOutput,
        ) -> PapelizSubscriptionSignInState {
            self.subscription_driver
                .read_sign_in_command_output(sign_in_command_output)
        }
        fn sign_in_command_text(&self) -> String {
            self.subscription_driver.sign_in_command_text()
        }
        fn own_tool_server_names_command_arguments(&self) -> Option<Vec<String>> {
            self.subscription_driver
                .own_tool_server_names_command_arguments()
        }
        fn read_own_tool_server_names(
            &self,
            own_tool_server_names_command_output: &PapelizSubscriptionProgramCommandOutput,
        ) -> Result<Vec<String>, String> {
            self.subscription_driver
                .read_own_tool_server_names(own_tool_server_names_command_output)
        }
        fn profile_folder_environment_additions(
            &self,
            program_profile_folder_path: &Path,
        ) -> Vec<(String, String)> {
            self.subscription_driver
                .profile_folder_environment_additions(program_profile_folder_path)
        }
        fn program_launch(
            &self,
            launch_context: &PapelizSubscriptionLaunchContext,
        ) -> PapelizSubscriptionProgramLaunch {
            let mut program_launch = self.subscription_driver.program_launch(launch_context);
            let launch_arguments = &mut program_launch.program_launch_arguments;
            if self.note_tool_turn_check_kind == NoteToolTurnCheckKind::OfflineEchoProvider {
                let provider_flag_index = launch_arguments
                    .iter()
                    .position(|launch_argument| launch_argument == "--provider")
                    .expect("a --provider flag to switch to echo");
                launch_arguments[provider_flag_index + 1] = "echo".to_string();
            }
            let flag_value = |flag_name: &str| {
                launch_arguments
                    .iter()
                    .position(|launch_argument| launch_argument == flag_name)
                    .and_then(|flag_index| launch_arguments.get(flag_index + 1))
                    .cloned()
            };
            println!(
                "launch: --provider {:?}, --contributor-mode {:?}",
                flag_value("--provider"),
                flag_value("--contributor-mode")
            );
            program_launch
        }
        fn open_protocol_session(
            &self,
            protocol_session_context: PapelizSubscriptionProtocolSessionContext,
            subscription_connection_purpose: PapelizSubscriptionConnectionPurpose,
        ) -> Box<dyn PapelizSubscriptionProtocolSession> {
            Box::new(ObservedProtocolSession {
                protocol_session: self.subscription_driver.open_protocol_session(
                    protocol_session_context,
                    subscription_connection_purpose,
                ),
                observed_message_counts: Arc::clone(&self.observed_message_counts),
                observed_session_log_path: Arc::clone(&self.observed_session_log_path),
                note_tool_turn_check_kind: self.note_tool_turn_check_kind,
                observed_papeliz_server_status: Arc::clone(&self.observed_papeliz_server_status),
                codex_thread_id: None,
                is_connection_opened: false,
                is_papeliz_server_ready: false,
                has_asked_papeliz_server_status: false,
            })
        }
        fn read_program_exit(
            &self,
            program_exit_code: Option<i32>,
        ) -> Option<PapelizSubscriptionCheckFailure> {
            self.subscription_driver
                .read_program_exit(program_exit_code)
        }
    }

    // Two of the assistant's note tools, with made-up descriptions.
    fn made_up_note_tool_definitions_json() -> String {
        json!([
            {
                "type": "function",
                "function": {
                    "name": "readVaultNote",
                    "description": "Read the whole Markdown text of one note.",
                    "parameters": {
                        "type": "object",
                        "properties": { "vaultNoteRelativePath": { "type": "string", "description": "The note's path." } },
                        "required": ["vaultNoteRelativePath"]
                    }
                }
            },
            {
                "type": "function",
                "function": {
                    "name": "proposeVaultNoteCreate",
                    "description": "Propose a new note. Nothing is created until the user accepts.",
                    "parameters": {
                        "type": "object",
                        "properties": {
                            "vaultNoteRelativePath": { "type": "string" },
                            "noteText": { "type": "string" },
                            "reason": { "type": "string" }
                        },
                        "required": ["vaultNoteRelativePath", "noteText", "reason"]
                    }
                }
            }
        ])
        .to_string()
    }

    struct NoteToolTurnCheck<'check> {
        subscription_driver: Arc<dyn PapelizSubscriptionDriver>,
        subscription_program_id: PapelizSubscriptionProgramId,
        subscription_turn_run_id: &'check str,
        subscription_turn_text: &'check str,
        page_answer_text: &'check str,
        runner_folder_path: PathBuf,
        note_tool_turn_check_kind: NoteToolTurnCheckKind,
    }

    struct NoteToolTurnCheckOutcome {
        session_log_path: Option<String>,
        papeliz_server_status: Option<Value>,
    }

    // One turn through the runner; the test answers each note tool call as the page would. It prints every
    // turn event but the answer's pieces (joined at the end), and what kinds of message the program sent.
    // A real turn must call a note tool. Gives back the program's session log, where it reports one, and
    // what Codex said about Papeliz's server, for a server status check.
    fn run_note_tool_turn_check(
        note_tool_turn_check: NoteToolTurnCheck,
    ) -> NoteToolTurnCheckOutcome {
        let NoteToolTurnCheck {
            subscription_driver,
            subscription_program_id,
            subscription_turn_run_id,
            subscription_turn_text,
            page_answer_text,
            runner_folder_path,
            note_tool_turn_check_kind,
        } = note_tool_turn_check;
        assert!(
            note_tool_server_check_program().is_file(),
            "build it first (cargo build --bin papeliz-desktop), or name an installed one in PAPELIZ_NOTE_TOOL_SERVER_CHECK_PROGRAM"
        );
        println!(
            "note tool server: {}",
            note_tool_server_check_program()
                .display()
                .to_string()
                .replace(
                    &std::env::var("LOCALAPPDATA").unwrap_or_default(),
                    "<LOCALAPPDATA>"
                )
        );
        let observed_message_counts = ObservedMessageCounts::default();
        let observed_session_log_path = ObservedSessionLogPath::default();
        let observed_papeliz_server_status = ObservedPapelizServerStatus::default();
        let subscription_runner = PapelizSubscriptionRunner::with_paths(
            vec![Arc::new(ObservedSubscriptionDriver {
                subscription_driver,
                observed_message_counts: Arc::clone(&observed_message_counts),
                observed_session_log_path: Arc::clone(&observed_session_log_path),
                observed_papeliz_server_status: Arc::clone(&observed_papeliz_server_status),
                note_tool_turn_check_kind,
            })],
            Some(open_note_tool_server_link_with_check_program),
            Some(runner_folder_path),
            None,
            None,
            env!("CARGO_PKG_VERSION").to_string(),
        );
        let (turn_event_sender, turn_event_receiver) = mpsc::channel();
        subscription_runner
            .start_subscription_turn(
                subscription_turn_run_id.to_string(),
                PapelizSubscriptionTurnRequest {
                    subscription_program_id,
                    subscription_program_settings: PapelizSubscriptionProgramSettings::default(),
                    papeliz_chat_session_id: subscription_turn_run_id.to_string(),
                    subscription_turn_text: subscription_turn_text.to_string(),
                    subscription_turn_picture_data_urls: Vec::new(),
                    papeliz_assistant_instructions_text:
                        "You help with a made-up notes vault. Use the note tools when asked. Answer in one short sentence."
                            .to_string(),
                    earlier_conversation_text: None,
                    chosen_model_name: None,
                    note_tool_definitions_json: made_up_note_tool_definitions_json(),
                },
                Box::new(move |subscription_turn_event| {
                    let _ = turn_event_sender.send(subscription_turn_event);
                }),
            )
            .unwrap();
        let mut note_tool_call_count = 0;
        let mut answer_text = String::new();
        let turn_end_event = loop {
            let subscription_turn_event = turn_event_receiver
                .recv_timeout(Duration::from_secs(300))
                .expect("the turn sent nothing for five minutes");
            match &subscription_turn_event {
                PapelizSubscriptionTurnEvent::AnswerTextDelta { answer_text_delta } => {
                    answer_text.push_str(answer_text_delta);
                    continue;
                }
                PapelizSubscriptionTurnEvent::NoteToolCall {
                    note_tool_call_id, ..
                } => {
                    note_tool_call_count += 1;
                    subscription_runner
                        .answer_subscription_note_tool_call(
                            note_tool_call_id,
                            page_answer_text,
                            true,
                        )
                        .unwrap();
                }
                _ => {}
            }
            println!("event: {subscription_turn_event:?}");
            if matches!(
                subscription_turn_event,
                PapelizSubscriptionTurnEvent::TurnFinished
                    | PapelizSubscriptionTurnEvent::TurnFailed { .. }
            ) {
                break subscription_turn_event;
            }
        };
        println!("answer: {answer_text}");
        for (message_kind, message_count) in observed_message_counts.lock().unwrap().iter() {
            println!("program message: {message_kind} x{message_count}");
        }
        assert_eq!(turn_end_event, PapelizSubscriptionTurnEvent::TurnFinished);
        if note_tool_turn_check_kind == NoteToolTurnCheckKind::RealModelCall {
            assert!(note_tool_call_count >= 1, "the program called no note tool");
        }
        let session_log_path = observed_session_log_path.lock().unwrap().clone();
        let papeliz_server_status = observed_papeliz_server_status.lock().unwrap().clone();
        NoteToolTurnCheckOutcome {
            session_log_path,
            papeliz_server_status,
        }
    }

    #[test]
    #[ignore = "a real Codex turn on the person's own plan"]
    fn a_real_codex_turn_reads_a_note_through_papeliz() {
        run_note_tool_turn_check(NoteToolTurnCheck {
            subscription_driver: Arc::new(PapelizSubscriptionDriverCodex),
            subscription_program_id: PapelizSubscriptionProgramId::Codex,
            subscription_turn_run_id: "as-nt-codex-read-1",
            subscription_turn_text:
                "Read the note Garden.md with the readVaultNote tool, then tell me what it says.",
            page_answer_text: r#"{"vaultNoteRelativePath":"Garden.md","noteText":"Water the marigolds twice a week.","isTruncated":false}"#,
            runner_folder_path: product_subscription_runner_folder_path(),
            note_tool_turn_check_kind: NoteToolTurnCheckKind::RealModelCall,
        });
    }

    #[test]
    #[ignore = "a real Codex turn on the person's own plan"]
    fn a_real_codex_turn_proposes_a_note_through_papeliz() {
        run_note_tool_turn_check(NoteToolTurnCheck {
            subscription_driver: Arc::new(PapelizSubscriptionDriverCodex),
            subscription_program_id: PapelizSubscriptionProgramId::Codex,
            subscription_turn_run_id: "as-nt-codex-propose-1",
            subscription_turn_text: MADE_UP_PROPOSE_TURN_TEXT,
            page_answer_text: MADE_UP_PROPOSE_PAGE_ANSWER_TEXT,
            runner_folder_path: product_subscription_runner_folder_path(),
            note_tool_turn_check_kind: NoteToolTurnCheckKind::RealModelCall,
        });
    }

    const MADE_UP_PROPOSE_TURN_TEXT: &str =
        "Use the proposeVaultNoteCreate tool to propose a note Compost.md that says: Leaves and coffee grounds.";
    const MADE_UP_PROPOSE_PAGE_ANSWER_TEXT: &str = r#"{"proposed":true,"vaultNoteRelativePath":"Compost.md","note":"The user will decide whether to create it."}"#;

    // Muse runs in its own run folder with an empty home folder, for this check only, so the person's own
    // rules file, skills and memory stay out of a test turn. Both are recycled with `trash` afterwards.
    fn muse_check_folders(muse_check_folder_name: &str) -> (PathBuf, PathBuf) {
        let running_check_folder_path = std::env::temp_dir().join("papeliz-running-check");
        let muse_check_home_folder_path =
            running_check_folder_path.join(format!("{muse_check_folder_name}-home"));
        std::fs::create_dir_all(&muse_check_home_folder_path).unwrap();
        // For the program this check starts. These checks run one at a time, by name, alone in their
        // process, so nothing else sees the change.
        std::env::set_var("HOME", &muse_check_home_folder_path);
        std::env::set_var("USERPROFILE", &muse_check_home_folder_path);
        (
            running_check_folder_path.join(muse_check_folder_name),
            muse_check_home_folder_path,
        )
    }

    // Where a check leaves Muse's session log path, for `muse trace inspect` (untracked).
    fn write_muse_session_log_path(check_name: &str, session_log_path: Option<String>) {
        let check_output_folder_path = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("..")
            .join("..")
            .join("test_trash")
            .join("2026-11-25-as-nt-note-tools");
        std::fs::create_dir_all(&check_output_folder_path).unwrap();
        std::fs::write(
            check_output_folder_path.join(format!("{check_name}-session-log-path.txt")),
            session_log_path.expect("Muse reported its session log"),
        )
        .unwrap();
    }

    #[test]
    #[ignore = "Muse's offline echo provider, no model call; run before the real Muse turn"]
    fn an_offline_muse_preflight_through_papeliz() {
        let (muse_runner_folder_path, _muse_check_home_folder_path) =
            muse_check_folders("as-nt-muse-1");
        let note_tool_turn_check_outcome = run_note_tool_turn_check(NoteToolTurnCheck {
            subscription_driver: Arc::new(PapelizSubscriptionDriverMuse),
            subscription_program_id: PapelizSubscriptionProgramId::Muse,
            subscription_turn_run_id: "as-nt-muse-preflight-1",
            subscription_turn_text: MADE_UP_PROPOSE_TURN_TEXT,
            page_answer_text: MADE_UP_PROPOSE_PAGE_ANSWER_TEXT,
            runner_folder_path: muse_runner_folder_path,
            note_tool_turn_check_kind: NoteToolTurnCheckKind::OfflineEchoProvider,
        });
        write_muse_session_log_path(
            "muse-preflight-1",
            note_tool_turn_check_outcome.session_log_path,
        );
    }

    #[test]
    #[ignore = "a real Muse turn on the person's own plan"]
    fn a_real_muse_turn_proposes_a_note_through_papeliz() {
        let (muse_runner_folder_path, _muse_check_home_folder_path) =
            muse_check_folders("as-nt-muse-1");
        let note_tool_turn_check_outcome = run_note_tool_turn_check(NoteToolTurnCheck {
            subscription_driver: Arc::new(PapelizSubscriptionDriverMuse),
            subscription_program_id: PapelizSubscriptionProgramId::Muse,
            subscription_turn_run_id: "as-nt-muse-propose-1",
            subscription_turn_text: MADE_UP_PROPOSE_TURN_TEXT,
            page_answer_text: MADE_UP_PROPOSE_PAGE_ANSWER_TEXT,
            runner_folder_path: muse_runner_folder_path,
            note_tool_turn_check_kind: NoteToolTurnCheckKind::RealModelCall,
        });
        write_muse_session_log_path("muse-real-1", note_tool_turn_check_outcome.session_log_path);
    }

    // An installed build as the note tool server, named in PAPELIZ_NOTE_TOOL_SERVER_CHECK_PROGRAM: Codex
    // opens its thread, starts the server from that build and lists it, with no model turn.
    #[test]
    #[ignore = "starts Codex with an installed build as Papeliz's server; no model turn"]
    fn codex_lists_an_installed_builds_note_tool_server_without_a_turn() {
        assert!(
            std::env::var_os("PAPELIZ_NOTE_TOOL_SERVER_CHECK_PROGRAM").is_some(),
            "name the installed build in PAPELIZ_NOTE_TOOL_SERVER_CHECK_PROGRAM"
        );
        let note_tool_turn_check_outcome = run_note_tool_turn_check(NoteToolTurnCheck {
            subscription_driver: Arc::new(PapelizSubscriptionDriverCodex),
            subscription_program_id: PapelizSubscriptionProgramId::Codex,
            subscription_turn_run_id: &format!("as-nt-codex-{}-1", note_tool_server_check_label()),
            subscription_turn_text: MADE_UP_PROPOSE_TURN_TEXT,
            page_answer_text: MADE_UP_PROPOSE_PAGE_ANSWER_TEXT,
            runner_folder_path: product_subscription_runner_folder_path(),
            note_tool_turn_check_kind: NoteToolTurnCheckKind::CodexServerStatusOnly,
        });
        let papeliz_server_status = note_tool_turn_check_outcome
            .papeliz_server_status
            .expect("Codex reported Papeliz's server");
        let papeliz_server_tool_names: Vec<String> = papeliz_server_status
            .get("tools")
            .and_then(Value::as_object)
            .map(|server_tools| server_tools.keys().cloned().collect())
            .unwrap_or_default();
        println!(
            "papeliz server: runtimeStatus {}, serverInfo {}, tools {papeliz_server_tool_names:?}, toolsError {}, startup {}",
            papeliz_server_status.get("runtimeStatus").unwrap_or(&Value::Null),
            papeliz_server_status.get("serverInfo").unwrap_or(&Value::Null),
            papeliz_server_status.get("toolsError").unwrap_or(&Value::Null),
            papeliz_server_status.get("startupStatus").unwrap_or(&Value::Null),
        );
        assert_eq!(
            papeliz_server_status.get("runtimeStatus"),
            Some(&json!("connected"))
        );
        for note_tool_name in ["readVaultNote", "proposeVaultNoteCreate"] {
            assert!(
                papeliz_server_tool_names
                    .iter()
                    .any(|server_tool_name| server_tool_name.contains(note_tool_name)),
                "Codex listed no {note_tool_name}"
            );
        }
    }

    // The same for Muse: its session starts the installed build as a required server, in a turn with
    // Muse's echo provider and no model call. Its trace shows the tools that loaded.
    #[test]
    #[ignore = "starts Muse with an installed build as Papeliz's server; Muse's echo provider, no model call"]
    fn muse_starts_an_installed_builds_note_tool_server_in_an_offline_turn() {
        assert!(
            std::env::var_os("PAPELIZ_NOTE_TOOL_SERVER_CHECK_PROGRAM").is_some(),
            "name the installed build in PAPELIZ_NOTE_TOOL_SERVER_CHECK_PROGRAM"
        );
        let note_tool_server_check_label = note_tool_server_check_label();
        let (muse_runner_folder_path, _muse_check_home_folder_path) =
            muse_check_folders(&format!("as-nt-muse-{note_tool_server_check_label}"));
        let note_tool_turn_check_outcome = run_note_tool_turn_check(NoteToolTurnCheck {
            subscription_driver: Arc::new(PapelizSubscriptionDriverMuse),
            subscription_program_id: PapelizSubscriptionProgramId::Muse,
            subscription_turn_run_id: &format!("as-nt-muse-{note_tool_server_check_label}-1"),
            subscription_turn_text: MADE_UP_PROPOSE_TURN_TEXT,
            page_answer_text: MADE_UP_PROPOSE_PAGE_ANSWER_TEXT,
            runner_folder_path: muse_runner_folder_path,
            note_tool_turn_check_kind: NoteToolTurnCheckKind::OfflineEchoProvider,
        });
        write_muse_session_log_path(
            &format!("muse-{note_tool_server_check_label}-1"),
            note_tool_turn_check_outcome.session_log_path,
        );
    }
}
