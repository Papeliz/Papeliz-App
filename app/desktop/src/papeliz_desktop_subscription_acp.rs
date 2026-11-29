// Shared Agent Client Protocol (ACP) JSON-RPC 2.0 helpers for local subscription CLI drivers.
//
// ACP drivers communicate with a local subscription CLI over newline-delimited JSON-RPC 2.0 on
// stdin and stdout. These pure helpers build standard ACP envelopes, stdio MCP server descriptors,
// prompt content blocks, permission responses, and fail-closed allowlist checks without owning any
// process or network I/O.

use std::collections::HashSet;

use serde_json::{json, Value};

use crate::papeliz_desktop_subscription_driver_contract::{
    PapelizNoteToolServerLaunch, PapelizSubscriptionProgramVersionNumbers,
    PapelizSubscriptionTurnRequest,
};
use crate::papeliz_desktop_subscription_note_tool_server_link::is_canonical_papeliz_note_tool_name;

pub(crate) const PAPELIZ_ACP_PROTOCOL_VERSION: u64 = 1;
pub(crate) const PAPELIZ_ACP_CLIENT_NAME: &str = "papeliz";
pub(crate) const PAPELIZ_ACP_CLIENT_TITLE: &str = "Papeliz";
pub(crate) const PAPELIZ_ACP_NOTE_TOOL_SERVER_NAME: &str = "papeliz";
pub(crate) const PAPELIZ_ACP_JSON_RPC_METHOD_NOT_FOUND_CODE: i64 = -32601;
pub(crate) const PAPELIZ_ACP_PROGRAM_WORDS_LONGEST_CHARACTER_COUNT: usize = 400;

const PAPELIZ_ACP_EARLIER_CONVERSATION_HEADING: &str = "The conversation so far:";
const PAPELIZ_ACP_NEW_MESSAGE_HEADING: &str = "The new message:";

// ---------------------------------------------------------------------------------------------------
// JSON-RPC 2.0 framing helpers
// ---------------------------------------------------------------------------------------------------

pub(crate) fn build_papeliz_acp_json_rpc_request_line(
    json_rpc_request_id: u64,
    acp_method_name: &str,
    acp_request_params: Value,
) -> String {
    json!({
        "jsonrpc": "2.0",
        "id": json_rpc_request_id,
        "method": acp_method_name,
        "params": acp_request_params,
    })
    .to_string()
}

pub(crate) fn build_papeliz_acp_json_rpc_notification_line(
    acp_method_name: &str,
    acp_notification_params: Value,
) -> String {
    json!({
        "jsonrpc": "2.0",
        "method": acp_method_name,
        "params": acp_notification_params,
    })
    .to_string()
}

pub(crate) fn build_papeliz_acp_json_rpc_result_reply_line(
    json_rpc_request_id: &Value,
    acp_reply_result: Value,
) -> String {
    json!({
        "jsonrpc": "2.0",
        "id": json_rpc_request_id,
        "result": acp_reply_result,
    })
    .to_string()
}

pub(crate) fn build_papeliz_acp_json_rpc_error_reply_line(
    json_rpc_request_id: &Value,
    json_rpc_error_code: i64,
    acp_error_message: &str,
) -> String {
    json!({
        "jsonrpc": "2.0",
        "id": json_rpc_request_id,
        "error": {
            "code": json_rpc_error_code,
            "message": acp_error_message,
        },
    })
    .to_string()
}

// ---------------------------------------------------------------------------------------------------
// Standard ACP message payload helpers
// ---------------------------------------------------------------------------------------------------

pub(crate) fn build_papeliz_acp_initialize_params(
    papeliz_app_version_text: &str,
    acp_client_capabilities: Value,
) -> Value {
    json!({
        "protocolVersion": PAPELIZ_ACP_PROTOCOL_VERSION,
        "clientInfo": {
            "name": PAPELIZ_ACP_CLIENT_NAME,
            "title": PAPELIZ_ACP_CLIENT_TITLE,
            "version": papeliz_app_version_text,
        },
        "clientCapabilities": acp_client_capabilities,
    })
}

// ACP stdio MCP server entry (`{ name, command, args, env: [{ name, value }] }`).
pub(crate) fn build_papeliz_acp_stdio_mcp_server_entry(
    mcp_server_name: &str,
    note_tool_server_launch: &PapelizNoteToolServerLaunch,
) -> Value {
    let acp_environment_entries: Vec<Value> = note_tool_server_launch
        .note_tool_server_environment
        .iter()
        .map(|(environment_variable_name, environment_variable_value)| {
            json!({
                "name": environment_variable_name,
                "value": environment_variable_value,
            })
        })
        .collect();
    json!({
        "name": mcp_server_name,
        "command": note_tool_server_launch
            .note_tool_server_command_path
            .to_string_lossy(),
        "args": note_tool_server_launch.note_tool_server_arguments,
        "env": acp_environment_entries,
    })
}

pub(crate) fn build_papeliz_acp_session_cancel_line(acp_session_id: &str) -> String {
    build_papeliz_acp_json_rpc_notification_line(
        "session/cancel",
        json!({ "sessionId": acp_session_id }),
    )
}

pub(crate) fn build_papeliz_acp_permission_selected_result(
    chosen_permission_option_id: &str,
) -> Value {
    json!({
        "outcome": {
            "outcome": "selected",
            "optionId": chosen_permission_option_id,
        },
    })
}

pub(crate) fn build_papeliz_acp_permission_cancelled_result() -> Value {
    json!({
        "outcome": {
            "outcome": "cancelled",
        },
    })
}

// Finds the first permission option matching `wanted_permission_option_kind` (for example
// `"allow_once"` or `"reject_once"`), never selecting a persistent `"allow_always"` scope.
pub(crate) fn find_papeliz_acp_permission_option_id_by_kind(
    acp_permission_params: &Value,
    wanted_permission_option_kind: &str,
) -> Option<String> {
    acp_permission_params
        .get("options")
        .and_then(Value::as_array)?
        .iter()
        .find_map(|acp_permission_option| {
            let option_kind = acp_permission_option.get("kind").and_then(Value::as_str)?;
            if option_kind != wanted_permission_option_kind {
                return None;
            }
            acp_permission_option
                .get("optionId")
                .and_then(Value::as_str)
                .filter(|option_id| !option_id.is_empty())
                .map(str::to_string)
        })
}

pub(crate) fn is_papeliz_acp_restricted_client_method(acp_method_name: &str) -> bool {
    acp_method_name.starts_with("fs/") || acp_method_name.starts_with("terminal/")
}

// ---------------------------------------------------------------------------------------------------
// Version, prompt, update, allowlist, and failure-text helpers
// ---------------------------------------------------------------------------------------------------

// Reads the first `major.minor.patch` numeric triplet in a version command's stdout, ignoring
// surrounding program names, build hashes, or channel labels.
pub(crate) fn parse_papeliz_subscription_semver_numbers(
    version_command_output_text: &str,
) -> Option<PapelizSubscriptionProgramVersionNumbers> {
    version_command_output_text
        .split(|output_character: char| {
            !(output_character.is_ascii_digit() || output_character == '.')
        })
        .find_map(|version_candidate_text| {
            let mut version_number_parts = version_candidate_text.split('.');
            Some(PapelizSubscriptionProgramVersionNumbers {
                major_version_number: version_number_parts.next()?.parse().ok()?,
                minor_version_number: version_number_parts.next()?.parse().ok()?,
                patch_version_number: version_number_parts.next()?.parse().ok()?,
            })
        })
}

// Extracts the canonical Papeliz note tool names registered for a turn. An empty JSON array
// returns `None` (allowing recorded fixtures without explicit tool definitions); malformed JSON
// fails closed with an empty set so no tool call is allowed.
pub(crate) fn read_allowed_papeliz_note_tool_names_for_acp(
    note_tool_definitions_json: &str,
) -> Option<HashSet<String>> {
    let Ok(note_tool_definitions) = serde_json::from_str::<Vec<Value>>(note_tool_definitions_json)
    else {
        return Some(HashSet::new());
    };
    if note_tool_definitions.is_empty() {
        return None;
    }
    let allowed_note_tool_names = note_tool_definitions
        .iter()
        .filter_map(|note_tool_definition| {
            note_tool_definition
                .pointer("/function/name")
                .and_then(Value::as_str)
        })
        .filter(|note_tool_name| is_canonical_papeliz_note_tool_name(note_tool_name))
        .map(str::to_string)
        .collect();
    Some(allowed_note_tool_names)
}

pub(crate) fn compose_papeliz_acp_turn_prompt_text(
    earlier_conversation_text: Option<&str>,
    subscription_turn_text: &str,
) -> String {
    match earlier_conversation_text
        .map(str::trim)
        .filter(|earlier_conversation_text| !earlier_conversation_text.is_empty())
    {
        Some(earlier_conversation_text) => format!(
            "{PAPELIZ_ACP_EARLIER_CONVERSATION_HEADING}\n\n{earlier_conversation_text}\n\n{PAPELIZ_ACP_NEW_MESSAGE_HEADING}\n\n{subscription_turn_text}"
        ),
        None => subscription_turn_text.to_string(),
    }
}

// Parses a `data:image/<subtype>;base64,<data>` URL into `(mime_type, base64_data)`.
pub(crate) fn parse_papeliz_acp_picture_data_url(
    picture_data_url: &str,
) -> Option<(String, String)> {
    let (picture_data_url_header, picture_base64_data) =
        picture_data_url.strip_prefix("data:")?.split_once(',')?;
    let picture_mime_type = picture_data_url_header.strip_suffix(";base64")?;
    let trimmed_picture_base64_data = picture_base64_data.trim();
    let is_usable_picture =
        picture_mime_type.starts_with("image/") && !trimmed_picture_base64_data.is_empty();
    is_usable_picture.then(|| {
        (
            picture_mime_type.to_string(),
            trimmed_picture_base64_data.to_string(),
        )
    })
}

pub(crate) fn build_papeliz_acp_prompt_content_blocks(
    subscription_turn_request: &PapelizSubscriptionTurnRequest,
    include_acp_image_blocks: bool,
) -> Vec<Value> {
    let mut acp_prompt_blocks: Vec<Value> = if include_acp_image_blocks {
        subscription_turn_request
            .subscription_turn_picture_data_urls
            .iter()
            .filter_map(|picture_data_url| parse_papeliz_acp_picture_data_url(picture_data_url))
            .map(|(picture_mime_type, picture_base64_data)| {
                json!({
                    "type": "image",
                    "mimeType": picture_mime_type,
                    "data": picture_base64_data,
                })
            })
            .collect()
    } else {
        Vec::new()
    };
    let acp_turn_prompt_text = compose_papeliz_acp_turn_prompt_text(
        subscription_turn_request
            .earlier_conversation_text
            .as_deref(),
        &subscription_turn_request.subscription_turn_text,
    );
    if !acp_turn_prompt_text.trim().is_empty() || acp_prompt_blocks.is_empty() {
        acp_prompt_blocks.push(json!({
            "type": "text",
            "text": acp_turn_prompt_text,
        }));
    }
    acp_prompt_blocks
}

// Extracts streamed answer text from an ACP `session/update` `update` object when its
// `sessionUpdate` kind is `"agent_message_chunk"` with a text content block.
pub(crate) fn read_papeliz_acp_agent_message_chunk_text(
    acp_session_update: &Value,
) -> Option<&str> {
    if acp_session_update
        .get("sessionUpdate")
        .and_then(Value::as_str)
        != Some("agent_message_chunk")
    {
        return None;
    }
    let acp_chunk_content = acp_session_update.get("content")?;
    let is_text_content = acp_chunk_content
        .get("type")
        .and_then(Value::as_str)
        .is_none_or(|content_type| content_type == "text");
    if !is_text_content {
        return None;
    }
    acp_chunk_content
        .get("text")
        .and_then(Value::as_str)
        .filter(|chunk_text| !chunk_text.is_empty())
}

pub(crate) fn format_papeliz_acp_failure_detail(
    papeliz_failure_sentence: &str,
    program_display_name: &str,
    program_error_words: &str,
) -> String {
    let trimmed_program_error_words = program_error_words.trim();
    if trimmed_program_error_words.is_empty() {
        return papeliz_failure_sentence.to_string();
    }
    let shortened_program_error_words: String = trimmed_program_error_words
        .chars()
        .take(PAPELIZ_ACP_PROGRAM_WORDS_LONGEST_CHARACTER_COUNT)
        .collect();
    format!(
        "{papeliz_failure_sentence} {program_display_name} said: {shortened_program_error_words}"
    )
}

#[cfg(test)]
mod tests {
    use std::path::PathBuf;

    use super::*;

    #[test]
    fn semver_parser_reads_major_minor_patch_from_cli_version_lines() {
        assert_eq!(
            parse_papeliz_subscription_semver_numbers("grok 1.0.52 (0920c8169e27) [stable]\n"),
            Some(PapelizSubscriptionProgramVersionNumbers {
                major_version_number: 1,
                minor_version_number: 0,
                patch_version_number: 52,
            })
        );
        assert_eq!(
            parse_papeliz_subscription_semver_numbers("1.18.31\n"),
            Some(PapelizSubscriptionProgramVersionNumbers {
                major_version_number: 1,
                minor_version_number: 18,
                patch_version_number: 31,
            })
        );
        assert_eq!(
            parse_papeliz_subscription_semver_numbers("not a version"),
            None
        );
    }

    #[test]
    fn acp_stdio_mcp_server_entry_serializes_env_as_name_value_objects() {
        let mcp_entry = build_papeliz_acp_stdio_mcp_server_entry(
            PAPELIZ_ACP_NOTE_TOOL_SERVER_NAME,
            &PapelizNoteToolServerLaunch {
                note_tool_server_command_path: PathBuf::from("Papeliz.exe"),
                note_tool_server_arguments: vec!["--papeliz-note-tool-server".to_string()],
                note_tool_server_environment: vec![
                    (
                        "PAPELIZ_NOTE_TOOL_SERVER_LINK_PIPE_NAME".to_string(),
                        r"\\.\pipe\papeliz-note-tools-00".to_string(),
                    ),
                    (
                        "PAPELIZ_NOTE_TOOL_SERVER_LINK_SECRET".to_string(),
                        "secret-value".to_string(),
                    ),
                ],
            },
        );
        assert_eq!(mcp_entry["name"], json!("papeliz"));
        assert_eq!(mcp_entry["command"], json!("Papeliz.exe"));
        assert_eq!(mcp_entry["args"], json!(["--papeliz-note-tool-server"]));
        assert_eq!(
            mcp_entry["env"],
            json!([
                {
                    "name": "PAPELIZ_NOTE_TOOL_SERVER_LINK_PIPE_NAME",
                    "value": r"\\.\pipe\papeliz-note-tools-00"
                },
                {
                    "name": "PAPELIZ_NOTE_TOOL_SERVER_LINK_SECRET",
                    "value": "secret-value"
                }
            ])
        );
    }

    #[test]
    fn permission_option_lookup_matches_exact_kind_and_never_picks_always_scope() {
        let permission_params = json!({
            "options": [
                { "optionId": "allow-always", "kind": "allow_always", "name": "always" },
                { "optionId": "allow-once", "kind": "allow_once", "name": "once" },
                { "optionId": "reject-once", "kind": "reject_once", "name": "reject" }
            ]
        });
        assert_eq!(
            find_papeliz_acp_permission_option_id_by_kind(&permission_params, "allow_once"),
            Some("allow-once".to_string())
        );
        assert_eq!(
            find_papeliz_acp_permission_option_id_by_kind(&permission_params, "reject_once"),
            Some("reject-once".to_string())
        );
        let always_only_params = json!({
            "options": [
                { "optionId": "allow-always", "kind": "allow_always", "name": "always" }
            ]
        });
        assert_eq!(
            find_papeliz_acp_permission_option_id_by_kind(&always_only_params, "allow_once"),
            None
        );
    }

    #[test]
    fn note_tool_allowlist_fails_closed_on_malformed_json_and_non_canonical_names() {
        assert_eq!(read_allowed_papeliz_note_tool_names_for_acp("[]"), None);
        assert_eq!(
            read_allowed_papeliz_note_tool_names_for_acp("{not-json"),
            Some(HashSet::new())
        );
        let parsed_allowed_names = read_allowed_papeliz_note_tool_names_for_acp(
            r#"[
                {"type":"function","function":{"name":"readVaultNote"}},
                {"type":"function","function":{"name":"runShell"}}
            ]"#,
        )
        .expect("non-empty tool definitions return an explicit allowlist");
        assert!(parsed_allowed_names.contains("readVaultNote"));
        assert!(!parsed_allowed_names.contains("runShell"));
    }

    #[test]
    fn agent_message_chunk_reader_extracts_text_and_ignores_thoughts_or_tool_updates() {
        let answer_chunk = json!({
            "sessionUpdate": "agent_message_chunk",
            "content": { "type": "text", "text": "Hello" }
        });
        assert_eq!(
            read_papeliz_acp_agent_message_chunk_text(&answer_chunk),
            Some("Hello")
        );
        let thought_chunk = json!({
            "sessionUpdate": "agent_thought_chunk",
            "content": { "type": "text", "text": "Thinking" }
        });
        assert_eq!(
            read_papeliz_acp_agent_message_chunk_text(&thought_chunk),
            None
        );
    }

    #[test]
    fn restricted_client_method_detector_flags_fs_and_terminal_callbacks() {
        assert!(is_papeliz_acp_restricted_client_method("fs/read_text_file"));
        assert!(is_papeliz_acp_restricted_client_method(
            "fs/write_text_file"
        ));
        assert!(is_papeliz_acp_restricted_client_method("terminal/create"));
        assert!(!is_papeliz_acp_restricted_client_method(
            "session/request_permission"
        ));
    }
}
