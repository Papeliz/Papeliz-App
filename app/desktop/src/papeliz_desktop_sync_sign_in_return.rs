// Ephemeral loopback listener for Papeliz Sync sign-in in the desktop app (RFC 8252).
//
// Desktop Sync sign-in opens the sign-in page in the person's own system browser. Once sign-in
// finishes, the browser redirects to `http://127.0.0.1:<port>/papeliz-sync-sign-in-return#<fields>`
// where `<port>` is an ephemeral loopback port bound only for that sign-in attempt.
//
// Security properties:
// - Binds strictly to IPv4 `127.0.0.1:0` (ephemeral port in 1024..=65535), never `0.0.0.0` or IPv6.
// - At most one active listener at a time; starting a new sign-in stops any earlier listener, and a
//   hard 10-minute deadline closes an abandoned listener so no socket leaks.
// - Rejects any request whose `Host` header does not equal `127.0.0.1:<port>` (blocks DNS rebinding).
// - Sends zero `Access-Control-Allow-Origin` headers on every response.
// - On `GET`, serves a minimal self-contained HTML page with strict CSP and `Cache-Control: no-store`
//   that reads the URL fragment, strips it from browser history immediately, and `POST`s it back to
//   the same loopback origin.
// - On `POST`, requires `Origin: http://127.0.0.1:<port>`, caps header and body sizes, checks the
//   active state in constant time, validates the hand-over code or failure reason, emits the desktop
//   event, brings the Papeliz window forward, replies `200 OK`, and shuts the listener down.
// - Never logs the sign-in state or the hand-over code.

use std::io::{Read, Write};
use std::net::{SocketAddr, TcpListener, TcpStream};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread::JoinHandle;
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, Runtime, State, WebviewWindow};

pub const PAPELIZ_DESKTOP_SYNC_SIGN_IN_RETURN_EVENT_NAME: &str =
    "papeliz-desktop-sync-sign-in-return";
const PAPELIZ_DESKTOP_SYNC_SIGN_IN_RETURN_PATH: &str = "/papeliz-sync-sign-in-return";
const PAPELIZ_DESKTOP_SYNC_SIGN_IN_BASE64URL_TOKEN_LENGTH: usize = 43;
const PAPELIZ_DESKTOP_SYNC_SIGN_IN_RETURN_MAX_HEADER_BYTES: usize = 4 * 1024;
const PAPELIZ_DESKTOP_SYNC_SIGN_IN_RETURN_MAX_BODY_BYTES: usize = 2 * 1024;
const PAPELIZ_DESKTOP_SYNC_SIGN_IN_RETURN_ACCEPT_POLL_INTERVAL: Duration =
    Duration::from_millis(15);
const PAPELIZ_DESKTOP_SYNC_SIGN_IN_RETURN_SOCKET_TIMEOUT: Duration = Duration::from_secs(2);
const PAPELIZ_DESKTOP_SYNC_SIGN_IN_RETURN_HARD_DEADLINE: Duration = Duration::from_secs(10 * 60);
const PAPELIZ_DESKTOP_SYNC_SIGN_IN_RETURN_MINIMUM_EPHEMERAL_PORT: u16 = 1024;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum PapelizDesktopSyncSignInFailureReason {
    Cancelled,
    Refused,
    ServiceError,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(tag = "desktopSyncSignInReturnKind")]
pub enum PapelizDesktopSyncSignInReturnMessage {
    #[serde(rename = "sign-in-code", rename_all = "camelCase")]
    SignInCode {
        papeliz_sync_sign_in_state: String,
        papeliz_sync_sign_in_hand_over_code: String,
    },
    #[serde(rename = "sign-in-failed", rename_all = "camelCase")]
    SignInFailed {
        papeliz_sync_sign_in_state: String,
        sync_sign_in_failure_reason: PapelizDesktopSyncSignInFailureReason,
    },
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct PapelizDesktopSyncSignInReturnPostBody {
    papeliz_sync_sign_in_state: String,
    papeliz_sync_sign_in_hand_over_code: Option<String>,
    sync_sign_in_failure_reason: Option<PapelizDesktopSyncSignInFailureReason>,
}

struct ActivePapelizDesktopSyncSignInReturnListener {
    papeliz_sync_sign_in_state: String,
    stop_requested: Arc<AtomicBool>,
    listener_thread_handle: Option<JoinHandle<()>>,
}

impl ActivePapelizDesktopSyncSignInReturnListener {
    fn signal_stop(&self) {
        self.stop_requested.store(true, Ordering::SeqCst);
    }

    fn stop_and_join(mut self) {
        self.signal_stop();
        if let Some(listener_thread_handle) = self.listener_thread_handle.take() {
            let _ = listener_thread_handle.join();
        }
    }
}

#[derive(Default)]
pub struct PapelizDesktopSyncSignInReturnListeners {
    active_listener: Mutex<Option<ActivePapelizDesktopSyncSignInReturnListener>>,
}

impl PapelizDesktopSyncSignInReturnListeners {
    fn start_listener_with_delivery_callback<DeliveryCallback>(
        &self,
        papeliz_sync_sign_in_state: String,
        listener_hard_deadline: Duration,
        on_return_message: DeliveryCallback,
    ) -> Result<u16, String>
    where
        DeliveryCallback: Fn(PapelizDesktopSyncSignInReturnMessage) + Send + 'static,
    {
        if !is_valid_papeliz_sync_sign_in_base64url_token(&papeliz_sync_sign_in_state) {
            return Err("Sync sign-in state must be 43 ASCII base64url characters.".to_string());
        }

        let previous_listener = {
            let mut active_listener_guard = self
                .active_listener
                .lock()
                .unwrap_or_else(|poisoned_lock| poisoned_lock.into_inner());
            active_listener_guard.take()
        };
        if let Some(previous_listener) = previous_listener {
            previous_listener.signal_stop();
        }

        let loopback_tcp_listener = TcpListener::bind(("127.0.0.1", 0)).map_err(|bind_error| {
            format!("Could not open local sign-in return listener: {bind_error}")
        })?;
        let bound_loopback_address: SocketAddr =
            loopback_tcp_listener
                .local_addr()
                .map_err(|address_error| {
                    format!("Could not read local sign-in return port: {address_error}")
                })?;
        let loopback_port = bound_loopback_address.port();
        if loopback_port < PAPELIZ_DESKTOP_SYNC_SIGN_IN_RETURN_MINIMUM_EPHEMERAL_PORT {
            return Err(format!(
                "Local sign-in return bound outside ephemeral port range: {loopback_port}"
            ));
        }
        loopback_tcp_listener
            .set_nonblocking(true)
            .map_err(|nonblocking_error| {
                format!("Could not configure local sign-in return listener: {nonblocking_error}")
            })?;

        let stop_requested = Arc::new(AtomicBool::new(false));
        let thread_stop_requested = Arc::clone(&stop_requested);
        let thread_expected_state = papeliz_sync_sign_in_state.clone();
        let listener_thread_handle = std::thread::Builder::new()
            .name("papeliz-sync-sign-in-return".to_string())
            .spawn(move || {
                run_papeliz_desktop_sync_sign_in_return_loop(
                    loopback_tcp_listener,
                    loopback_port,
                    &thread_expected_state,
                    &thread_stop_requested,
                    listener_hard_deadline,
                    on_return_message,
                );
            })
            .map_err(|spawn_error| {
                format!("Could not start local sign-in return thread: {spawn_error}")
            })?;

        let replaced_listener = {
            let mut active_listener_guard = self
                .active_listener
                .lock()
                .unwrap_or_else(|poisoned_lock| poisoned_lock.into_inner());
            active_listener_guard.replace(ActivePapelizDesktopSyncSignInReturnListener {
                papeliz_sync_sign_in_state,
                stop_requested,
                listener_thread_handle: Some(listener_thread_handle),
            })
        };
        if let Some(replaced_listener) = replaced_listener {
            replaced_listener.signal_stop();
        }

        Ok(loopback_port)
    }

    fn stop_listener_for_state(&self, papeliz_sync_sign_in_state: &str) -> bool {
        let matching_listener = {
            let mut active_listener_guard = self
                .active_listener
                .lock()
                .unwrap_or_else(|poisoned_lock| poisoned_lock.into_inner());
            let state_matches = active_listener_guard
                .as_ref()
                .is_some_and(|active_listener| {
                    constant_time_ascii_strings_equal(
                        &active_listener.papeliz_sync_sign_in_state,
                        papeliz_sync_sign_in_state,
                    )
                });
            if state_matches {
                active_listener_guard.take()
            } else {
                None
            }
        };

        if let Some(matching_listener) = matching_listener {
            matching_listener.stop_and_join();
            true
        } else {
            false
        }
    }
}

pub fn is_valid_papeliz_sync_sign_in_base64url_token(token_value: &str) -> bool {
    token_value.len() == PAPELIZ_DESKTOP_SYNC_SIGN_IN_BASE64URL_TOKEN_LENGTH
        && token_value.bytes().all(|token_byte| {
            token_byte.is_ascii_alphanumeric() || token_byte == b'_' || token_byte == b'-'
        })
}

fn constant_time_ascii_strings_equal(left_text: &str, right_text: &str) -> bool {
    let left_bytes = left_text.as_bytes();
    let right_bytes = right_text.as_bytes();
    let mut byte_difference = left_bytes.len() ^ right_bytes.len();
    let max_byte_count = left_bytes.len().max(right_bytes.len());
    for byte_index in 0..max_byte_count {
        let left_byte = left_bytes.get(byte_index).copied().unwrap_or(0);
        let right_byte = right_bytes.get(byte_index).copied().unwrap_or(0);
        byte_difference |= usize::from(left_byte ^ right_byte);
    }
    byte_difference == 0
}

fn bring_papeliz_desktop_window_forward_for_sign_in<R: Runtime>(
    app_handle: &AppHandle<R>,
    preferred_window_label: &str,
) {
    let open_windows = app_handle.webview_windows();
    let target_window = open_windows
        .get(preferred_window_label)
        .or_else(|| open_windows.get(crate::PAPELIZ_DESKTOP_MAIN_WINDOW_LABEL))
        .or_else(|| {
            open_windows
                .values()
                .find(|open_window| open_window.is_focused().unwrap_or(false))
        })
        .or_else(|| open_windows.values().next());
    if let Some(target_window) = target_window {
        let _ = target_window.unminimize();
        let _ = target_window.show();
        let _ = target_window.set_focus();
    }
}

#[tauri::command]
pub fn start_papeliz_desktop_sync_sign_in_return_listener<R: Runtime>(
    window: WebviewWindow<R>,
    listeners: State<'_, PapelizDesktopSyncSignInReturnListeners>,
    papeliz_sync_sign_in_state: String,
) -> Result<u16, String> {
    let app_handle = window.app_handle().clone();
    let initiating_window_label = window.label().to_owned();
    listeners.start_listener_with_delivery_callback(
        papeliz_sync_sign_in_state,
        PAPELIZ_DESKTOP_SYNC_SIGN_IN_RETURN_HARD_DEADLINE,
        move |desktop_sync_sign_in_return_message| {
            let _ = app_handle.emit(
                PAPELIZ_DESKTOP_SYNC_SIGN_IN_RETURN_EVENT_NAME,
                &desktop_sync_sign_in_return_message,
            );
            bring_papeliz_desktop_window_forward_for_sign_in(&app_handle, &initiating_window_label);
        },
    )
}

#[tauri::command]
pub fn stop_papeliz_desktop_sync_sign_in_return_listener(
    listeners: State<'_, PapelizDesktopSyncSignInReturnListeners>,
    papeliz_sync_sign_in_state: String,
) -> Result<(), String> {
    listeners.stop_listener_for_state(&papeliz_sync_sign_in_state);
    Ok(())
}

fn run_papeliz_desktop_sync_sign_in_return_loop<DeliveryCallback>(
    loopback_tcp_listener: TcpListener,
    loopback_port: u16,
    expected_state: &str,
    stop_requested: &AtomicBool,
    listener_hard_deadline: Duration,
    on_return_message: DeliveryCallback,
) where
    DeliveryCallback: Fn(PapelizDesktopSyncSignInReturnMessage),
{
    let listener_started_at = Instant::now();
    while !stop_requested.load(Ordering::SeqCst)
        && listener_started_at.elapsed() < listener_hard_deadline
    {
        match loopback_tcp_listener.accept() {
            Ok((mut client_stream, _client_address)) => {
                let _ = client_stream.set_nonblocking(false);
                let _ = client_stream
                    .set_read_timeout(Some(PAPELIZ_DESKTOP_SYNC_SIGN_IN_RETURN_SOCKET_TIMEOUT));
                let _ = client_stream
                    .set_write_timeout(Some(PAPELIZ_DESKTOP_SYNC_SIGN_IN_RETURN_SOCKET_TIMEOUT));
                let should_close_listener = handle_papeliz_desktop_sync_sign_in_return_connection(
                    &mut client_stream,
                    loopback_port,
                    expected_state,
                    &on_return_message,
                );
                if should_close_listener {
                    break;
                }
            }
            Err(accept_error) if accept_error.kind() == std::io::ErrorKind::WouldBlock => {
                std::thread::sleep(PAPELIZ_DESKTOP_SYNC_SIGN_IN_RETURN_ACCEPT_POLL_INTERVAL);
            }
            Err(_) => break,
        }
    }
}

enum PapelizDesktopSyncSignInHttpReadError {
    BadRequest,
    PayloadTooLarge,
}

struct PapelizDesktopSyncSignInParsedHttpHead {
    request_method: String,
    request_path: String,
    host_header: Option<String>,
    origin_header: Option<String>,
    content_length_header: Option<String>,
    has_transfer_encoding: bool,
    initial_body_bytes: Vec<u8>,
}

fn find_http_header_end_index(raw_request_bytes: &[u8]) -> Option<usize> {
    raw_request_bytes
        .windows(4)
        .position(|window| window == b"\r\n\r\n")
}

fn read_papeliz_desktop_sync_sign_in_http_head(
    client_stream: &mut TcpStream,
) -> Result<PapelizDesktopSyncSignInParsedHttpHead, PapelizDesktopSyncSignInHttpReadError> {
    let mut raw_request_bytes: Vec<u8> = Vec::with_capacity(1024);
    let mut read_chunk = [0u8; 1024];
    let header_end_index = loop {
        if let Some(found_header_end_index) = find_http_header_end_index(&raw_request_bytes) {
            break found_header_end_index;
        }
        if raw_request_bytes.len() > PAPELIZ_DESKTOP_SYNC_SIGN_IN_RETURN_MAX_HEADER_BYTES {
            return Err(PapelizDesktopSyncSignInHttpReadError::PayloadTooLarge);
        }
        let bytes_read = client_stream
            .read(&mut read_chunk)
            .map_err(|_| PapelizDesktopSyncSignInHttpReadError::BadRequest)?;
        if bytes_read == 0 {
            return Err(PapelizDesktopSyncSignInHttpReadError::BadRequest);
        }
        raw_request_bytes.extend_from_slice(&read_chunk[..bytes_read]);
    };

    if header_end_index + 4 > PAPELIZ_DESKTOP_SYNC_SIGN_IN_RETURN_MAX_HEADER_BYTES {
        return Err(PapelizDesktopSyncSignInHttpReadError::PayloadTooLarge);
    }

    let header_block_text = std::str::from_utf8(&raw_request_bytes[..header_end_index])
        .map_err(|_| PapelizDesktopSyncSignInHttpReadError::BadRequest)?;
    let mut header_lines = header_block_text.split("\r\n");
    let request_line = header_lines
        .next()
        .ok_or(PapelizDesktopSyncSignInHttpReadError::BadRequest)?;
    let mut request_line_parts = request_line.split(' ');
    let request_method = request_line_parts
        .next()
        .filter(|part| !part.is_empty())
        .ok_or(PapelizDesktopSyncSignInHttpReadError::BadRequest)?
        .to_owned();
    let request_target = request_line_parts
        .next()
        .filter(|part| !part.is_empty())
        .ok_or(PapelizDesktopSyncSignInHttpReadError::BadRequest)?;
    let http_version = request_line_parts
        .next()
        .ok_or(PapelizDesktopSyncSignInHttpReadError::BadRequest)?;
    if request_line_parts.next().is_some() || !http_version.starts_with("HTTP/1.") {
        return Err(PapelizDesktopSyncSignInHttpReadError::BadRequest);
    }
    let request_path = request_target
        .split_once('?')
        .map(|(path_before_query, _)| path_before_query)
        .unwrap_or(request_target)
        .to_owned();

    let mut host_header: Option<String> = None;
    let mut origin_header: Option<String> = None;
    let mut content_length_header: Option<String> = None;
    let mut has_transfer_encoding = false;

    for header_line in header_lines {
        if header_line.is_empty() {
            continue;
        }
        let (header_name, header_value) = header_line
            .split_once(':')
            .ok_or(PapelizDesktopSyncSignInHttpReadError::BadRequest)?;
        let normalized_header_name = header_name.trim().to_ascii_lowercase();
        let trimmed_header_value = header_value.trim().to_owned();
        match normalized_header_name.as_str() {
            "host" => {
                if host_header.is_some() {
                    return Err(PapelizDesktopSyncSignInHttpReadError::BadRequest);
                }
                host_header = Some(trimmed_header_value);
            }
            "origin" => {
                if origin_header.is_some() {
                    return Err(PapelizDesktopSyncSignInHttpReadError::BadRequest);
                }
                origin_header = Some(trimmed_header_value);
            }
            "content-length" => {
                if content_length_header.is_some() {
                    return Err(PapelizDesktopSyncSignInHttpReadError::BadRequest);
                }
                content_length_header = Some(trimmed_header_value);
            }
            "transfer-encoding" => {
                has_transfer_encoding = true;
            }
            _ => {}
        }
    }

    let initial_body_bytes = raw_request_bytes[header_end_index + 4..].to_vec();

    Ok(PapelizDesktopSyncSignInParsedHttpHead {
        request_method,
        request_path,
        host_header,
        origin_header,
        content_length_header,
        has_transfer_encoding,
        initial_body_bytes,
    })
}

fn read_papeliz_desktop_sync_sign_in_http_body(
    client_stream: &mut TcpStream,
    parsed_head: &PapelizDesktopSyncSignInParsedHttpHead,
) -> Result<Vec<u8>, PapelizDesktopSyncSignInHttpReadError> {
    if parsed_head.has_transfer_encoding {
        return Err(PapelizDesktopSyncSignInHttpReadError::BadRequest);
    }
    let content_length_text = parsed_head
        .content_length_header
        .as_deref()
        .ok_or(PapelizDesktopSyncSignInHttpReadError::BadRequest)?;
    if !content_length_text
        .bytes()
        .all(|digit_byte| digit_byte.is_ascii_digit())
        || content_length_text.is_empty()
    {
        return Err(PapelizDesktopSyncSignInHttpReadError::BadRequest);
    }
    let expected_body_byte_count: usize = content_length_text
        .parse()
        .map_err(|_| PapelizDesktopSyncSignInHttpReadError::PayloadTooLarge)?;
    if expected_body_byte_count > PAPELIZ_DESKTOP_SYNC_SIGN_IN_RETURN_MAX_BODY_BYTES {
        return Err(PapelizDesktopSyncSignInHttpReadError::PayloadTooLarge);
    }
    if parsed_head.initial_body_bytes.len() > PAPELIZ_DESKTOP_SYNC_SIGN_IN_RETURN_MAX_BODY_BYTES {
        return Err(PapelizDesktopSyncSignInHttpReadError::PayloadTooLarge);
    }

    let mut body_bytes = parsed_head.initial_body_bytes.clone();
    if body_bytes.len() > expected_body_byte_count {
        body_bytes.truncate(expected_body_byte_count);
    }
    while body_bytes.len() < expected_body_byte_count {
        let remaining_byte_count = expected_body_byte_count - body_bytes.len();
        let mut read_chunk = vec![0u8; remaining_byte_count.min(1024)];
        let bytes_read = client_stream
            .read(&mut read_chunk)
            .map_err(|_| PapelizDesktopSyncSignInHttpReadError::BadRequest)?;
        if bytes_read == 0 {
            return Err(PapelizDesktopSyncSignInHttpReadError::BadRequest);
        }
        body_bytes.extend_from_slice(&read_chunk[..bytes_read]);
    }
    Ok(body_bytes)
}

fn parse_papeliz_desktop_sync_sign_in_return_post_payload(
    body_bytes: &[u8],
    expected_state: &str,
) -> Option<PapelizDesktopSyncSignInReturnMessage> {
    let post_body: PapelizDesktopSyncSignInReturnPostBody =
        serde_json::from_slice(body_bytes).ok()?;
    if !constant_time_ascii_strings_equal(&post_body.papeliz_sync_sign_in_state, expected_state) {
        return None;
    }
    match (
        post_body.papeliz_sync_sign_in_hand_over_code,
        post_body.sync_sign_in_failure_reason,
    ) {
        (Some(papeliz_sync_sign_in_hand_over_code), None) => {
            if !is_valid_papeliz_sync_sign_in_base64url_token(&papeliz_sync_sign_in_hand_over_code)
            {
                return None;
            }
            Some(PapelizDesktopSyncSignInReturnMessage::SignInCode {
                papeliz_sync_sign_in_state: post_body.papeliz_sync_sign_in_state,
                papeliz_sync_sign_in_hand_over_code,
            })
        }
        (None, Some(sync_sign_in_failure_reason)) => {
            Some(PapelizDesktopSyncSignInReturnMessage::SignInFailed {
                papeliz_sync_sign_in_state: post_body.papeliz_sync_sign_in_state,
                sync_sign_in_failure_reason,
            })
        }
        _ => None,
    }
}

fn generate_papeliz_desktop_sync_sign_in_csp_nonce_hex() -> String {
    let mut random_nonce_bytes = [0u8; 16];
    let filled_from_os = fill_random_bytes_from_operating_system(&mut random_nonce_bytes);
    if !filled_from_os {
        let fallback_nanoseconds = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|since_epoch| since_epoch.as_nanos())
            .unwrap_or(0);
        let fallback_pid = u128::from(std::process::id());
        let mixed_seed =
            fallback_nanoseconds ^ (fallback_pid << 64) ^ 0x9e37_79b9_7f4a_7c15_d1b5_4a32_d192_ed03;
        random_nonce_bytes = mixed_seed.to_le_bytes();
    }
    let mut hex_nonce = String::with_capacity(random_nonce_bytes.len() * 2);
    for nonce_byte in random_nonce_bytes {
        use std::fmt::Write as _;
        let _ = write!(&mut hex_nonce, "{nonce_byte:02x}");
    }
    hex_nonce
}

#[cfg(windows)]
fn fill_random_bytes_from_operating_system(random_bytes_buffer: &mut [u8]) -> bool {
    use windows::Win32::Security::Cryptography::{
        BCryptGenRandom, BCRYPT_USE_SYSTEM_PREFERRED_RNG,
    };
    // SAFETY: `random_bytes_buffer` is valid for writes across its length and `BCRYPT_USE_SYSTEM_PREFERRED_RNG`
    // uses the system RNG when the algorithm handle is `None`.
    unsafe { BCryptGenRandom(None, random_bytes_buffer, BCRYPT_USE_SYSTEM_PREFERRED_RNG) }.is_ok()
}

#[cfg(not(windows))]
fn fill_random_bytes_from_operating_system(random_bytes_buffer: &mut [u8]) -> bool {
    std::fs::File::open("/dev/urandom")
        .and_then(|mut urandom_file| urandom_file.read_exact(random_bytes_buffer))
        .is_ok()
}

fn build_papeliz_desktop_sync_sign_in_return_html(script_csp_nonce: &str) -> String {
    format!(
        r##"<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Papeliz</title>
<style>
  :root {{ color-scheme: light dark; }}
  body {{
    margin: 0;
    min-height: 100vh;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 24px;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    background: #f5f7fb;
    color: #0f172a;
  }}
  @media (prefers-color-scheme: dark) {{
    body {{ background: #0f172a; color: #f8fafc; }}
    main {{ background: #1e293b; border-color: #334155; }}
    p {{ color: #cbd5e1; }}
  }}
  main {{
    max-width: 440px;
    width: 100%;
    background: #ffffff;
    border: 1px solid #dbe4f0;
    border-radius: 12px;
    padding: 28px;
    box-sizing: border-box;
  }}
  h1 {{
    margin: 0 0 10px;
    font-size: 18px;
    font-weight: 600;
    color: #0064d4;
  }}
  p {{
    margin: 0;
    font-size: 15px;
    line-height: 1.5;
    color: #334155;
  }}
</style>
</head>
<body>
<main>
  <h1>Papeliz</h1>
  <p id="papeliz-desktop-sync-sign-in-return-status">Finishing sign-in...</p>
</main>
<script nonce="{script_csp_nonce}">
(function () {{
  var statusElement = document.getElementById("papeliz-desktop-sync-sign-in-return-status");
  var hashText = window.location.hash.charAt(0) === "#" ? window.location.hash.slice(1) : window.location.hash;
  try {{
    window.history.replaceState(null, "", "{PAPELIZ_DESKTOP_SYNC_SIGN_IN_RETURN_PATH}");
  }} catch (_historyError) {{}}
  var hashParameters = new URLSearchParams(hashText);
  var signInState = hashParameters.get("papeliz-sync-sign-in-state");
  var signInHandOverCode = hashParameters.get("papeliz-sync-sign-in-code");
  var signInFailureReason = hashParameters.get("papeliz-sync-sign-in-failure");
  var retryMessage = "Return to Papeliz and try signing in again.";
  if (!signInState || (!!signInHandOverCode === !!signInFailureReason)) {{
    if (statusElement) statusElement.textContent = retryMessage;
    return;
  }}
  var postPayload = signInHandOverCode
    ? {{ papelizSyncSignInState: signInState, papelizSyncSignInHandOverCode: signInHandOverCode }}
    : {{ papelizSyncSignInState: signInState, syncSignInFailureReason: signInFailureReason }};
  window.fetch("{PAPELIZ_DESKTOP_SYNC_SIGN_IN_RETURN_PATH}", {{
    method: "POST",
    headers: {{ "Content-Type": "application/json" }},
    body: JSON.stringify(postPayload)
  }}).then(function (response) {{
    if (!response.ok) {{
      if (statusElement) statusElement.textContent = retryMessage;
      return;
    }}
    if (signInHandOverCode) {{
      if (statusElement) statusElement.textContent = "You're signed in to Papeliz. You can close this tab and return to the app.";
      try {{ window.close(); }} catch (_closeError) {{}}
    }} else {{
      if (statusElement) statusElement.textContent = "Sign-in didn't finish. Return to Papeliz to try again.";
    }}
  }}).catch(function () {{
    if (statusElement) statusElement.textContent = retryMessage;
  }});
}})();
</script>
</body>
</html>
"##
    )
}

fn write_papeliz_desktop_sync_sign_in_http_response(
    client_stream: &mut TcpStream,
    status_line: &str,
    content_type: &str,
    extra_headers: &[(&str, String)],
    response_body: &[u8],
) {
    let mut response_header = format!(
        "HTTP/1.1 {status_line}\r\n\
         Content-Type: {content_type}\r\n\
         Content-Length: {}\r\n\
         Cache-Control: no-store\r\n\
         Referrer-Policy: no-referrer\r\n\
         X-Content-Type-Options: nosniff\r\n\
         Connection: close\r\n",
        response_body.len()
    );
    for (header_name, header_value) in extra_headers {
        response_header.push_str(header_name);
        response_header.push_str(": ");
        response_header.push_str(header_value);
        response_header.push_str("\r\n");
    }
    response_header.push_str("\r\n");

    let _ = client_stream.write_all(response_header.as_bytes());
    let _ = client_stream.write_all(response_body);
    let _ = client_stream.flush();
    // Half-close writes and drain a bounded amount of any unread request bytes so Windows sends a
    // clean TCP FIN instead of RST when rejecting an oversized request early.
    let _ = client_stream.shutdown(std::net::Shutdown::Write);
    let _ = client_stream.set_read_timeout(Some(Duration::from_millis(50)));
    let mut drain_buffer = [0u8; 1024];
    let mut drained_byte_count = 0usize;
    while drained_byte_count < 16 * 1024 {
        match client_stream.read(&mut drain_buffer) {
            Ok(0) | Err(_) => break,
            Ok(bytes_drained) => drained_byte_count += bytes_drained,
        }
    }
}

// Handles one HTTP/1.1 request and returns `true` when a valid callback was delivered and the
// listener should close.
fn handle_papeliz_desktop_sync_sign_in_return_connection<DeliveryCallback>(
    client_stream: &mut TcpStream,
    loopback_port: u16,
    expected_state: &str,
    on_return_message: &DeliveryCallback,
) -> bool
where
    DeliveryCallback: Fn(PapelizDesktopSyncSignInReturnMessage),
{
    let parsed_head = match read_papeliz_desktop_sync_sign_in_http_head(client_stream) {
        Ok(parsed_head) => parsed_head,
        Err(PapelizDesktopSyncSignInHttpReadError::PayloadTooLarge) => {
            write_papeliz_desktop_sync_sign_in_http_response(
                client_stream,
                "413 Payload Too Large",
                "text/plain; charset=utf-8",
                &[],
                b"Payload Too Large",
            );
            return false;
        }
        Err(PapelizDesktopSyncSignInHttpReadError::BadRequest) => {
            write_papeliz_desktop_sync_sign_in_http_response(
                client_stream,
                "400 Bad Request",
                "text/plain; charset=utf-8",
                &[],
                b"Bad Request",
            );
            return false;
        }
    };

    let expected_host = format!("127.0.0.1:{loopback_port}");
    if parsed_head.host_header.as_deref() != Some(expected_host.as_str()) {
        write_papeliz_desktop_sync_sign_in_http_response(
            client_stream,
            "403 Forbidden",
            "text/plain; charset=utf-8",
            &[],
            b"Forbidden",
        );
        return false;
    }

    if parsed_head.request_path != PAPELIZ_DESKTOP_SYNC_SIGN_IN_RETURN_PATH {
        write_papeliz_desktop_sync_sign_in_http_response(
            client_stream,
            "404 Not Found",
            "text/plain; charset=utf-8",
            &[],
            b"Not Found",
        );
        return false;
    }

    match parsed_head.request_method.as_str() {
        "GET" => {
            let script_csp_nonce = generate_papeliz_desktop_sync_sign_in_csp_nonce_hex();
            let content_security_policy = format!(
                "default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-{script_csp_nonce}'; connect-src 'self'; form-action 'none'; frame-ancestors 'none'"
            );
            let html_body = build_papeliz_desktop_sync_sign_in_return_html(&script_csp_nonce);
            write_papeliz_desktop_sync_sign_in_http_response(
                client_stream,
                "200 OK",
                "text/html; charset=utf-8",
                &[("Content-Security-Policy", content_security_policy)],
                html_body.as_bytes(),
            );
            false
        }
        "POST" => {
            let expected_origin = format!("http://127.0.0.1:{loopback_port}");
            if parsed_head.origin_header.as_deref() != Some(expected_origin.as_str()) {
                write_papeliz_desktop_sync_sign_in_http_response(
                    client_stream,
                    "403 Forbidden",
                    "text/plain; charset=utf-8",
                    &[],
                    b"Forbidden",
                );
                return false;
            }

            let body_bytes =
                match read_papeliz_desktop_sync_sign_in_http_body(client_stream, &parsed_head) {
                    Ok(body_bytes) => body_bytes,
                    Err(PapelizDesktopSyncSignInHttpReadError::PayloadTooLarge) => {
                        write_papeliz_desktop_sync_sign_in_http_response(
                            client_stream,
                            "413 Payload Too Large",
                            "text/plain; charset=utf-8",
                            &[],
                            b"Payload Too Large",
                        );
                        return false;
                    }
                    Err(PapelizDesktopSyncSignInHttpReadError::BadRequest) => {
                        write_papeliz_desktop_sync_sign_in_http_response(
                            client_stream,
                            "400 Bad Request",
                            "text/plain; charset=utf-8",
                            &[],
                            b"Bad Request",
                        );
                        return false;
                    }
                };

            let Some(return_message) =
                parse_papeliz_desktop_sync_sign_in_return_post_payload(&body_bytes, expected_state)
            else {
                write_papeliz_desktop_sync_sign_in_http_response(
                    client_stream,
                    "400 Bad Request",
                    "text/plain; charset=utf-8",
                    &[],
                    b"Bad Request",
                );
                return false;
            };

            on_return_message(return_message);
            write_papeliz_desktop_sync_sign_in_http_response(
                client_stream,
                "200 OK",
                "application/json; charset=utf-8",
                &[],
                br#"{"ok":true}"#,
            );
            true
        }
        _ => {
            write_papeliz_desktop_sync_sign_in_http_response(
                client_stream,
                "405 Method Not Allowed",
                "text/plain; charset=utf-8",
                &[("Allow", "GET, POST".to_string())],
                b"Method Not Allowed",
            );
            false
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::mpsc;

    const EXAMPLE_SYNC_SIGN_IN_STATE: &str = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklm012_";
    const EXAMPLE_SYNC_SIGN_IN_OTHER_STATE: &str = "zyxwvutsrqponmlkjihgfedcbaZYXWVUTSRQPON987-";
    const EXAMPLE_SYNC_SIGN_IN_HAND_OVER_CODE: &str = "0123456789abcdefghijklmnopqrstuvwxyzABCDEF-";

    fn send_raw_http_request(loopback_port: u16, raw_request_bytes: &[u8]) -> String {
        let mut client_stream =
            TcpStream::connect(("127.0.0.1", loopback_port)).expect("connect to local listener");
        client_stream
            .set_read_timeout(Some(Duration::from_secs(3)))
            .unwrap();
        client_stream
            .set_write_timeout(Some(Duration::from_secs(3)))
            .unwrap();
        client_stream.write_all(raw_request_bytes).unwrap();
        client_stream.flush().unwrap();
        let mut raw_response_bytes = Vec::new();
        client_stream.read_to_end(&mut raw_response_bytes).unwrap();
        String::from_utf8(raw_response_bytes).expect("UTF-8 HTTP response")
    }

    fn wait_until_loopback_port_closes(loopback_port: u16) {
        let wait_started_at = Instant::now();
        while wait_started_at.elapsed() < Duration::from_secs(2) {
            if TcpStream::connect_timeout(
                &SocketAddr::from(([127, 0, 0, 1], loopback_port)),
                Duration::from_millis(50),
            )
            .is_err()
            {
                return;
            }
            std::thread::sleep(Duration::from_millis(15));
        }
        panic!("loopback listener on port {loopback_port} did not close");
    }

    #[test]
    fn valid_get_returns_html_with_no_store_strict_csp_and_no_cors_headers() {
        let listeners = PapelizDesktopSyncSignInReturnListeners::default();
        let loopback_port = listeners
            .start_listener_with_delivery_callback(
                EXAMPLE_SYNC_SIGN_IN_STATE.to_string(),
                Duration::from_secs(30),
                |_| {},
            )
            .unwrap();
        assert!(loopback_port >= 1024);

        let raw_get_request = format!(
            "GET /papeliz-sync-sign-in-return?ignored=1 HTTP/1.1\r\nHost: 127.0.0.1:{loopback_port}\r\n\r\n"
        );
        let raw_get_response = send_raw_http_request(loopback_port, raw_get_request.as_bytes());
        let (response_headers, response_body) = raw_get_response.split_once("\r\n\r\n").unwrap();
        let lower_response_headers = response_headers.to_ascii_lowercase();

        assert!(
            response_headers.starts_with("HTTP/1.1 200 OK\r\n"),
            "{response_headers}"
        );
        assert!(lower_response_headers.contains("content-type: text/html; charset=utf-8"));
        assert!(lower_response_headers.contains("cache-control: no-store"));
        assert!(lower_response_headers.contains("referrer-policy: no-referrer"));
        assert!(lower_response_headers.contains("x-content-type-options: nosniff"));
        assert!(lower_response_headers.contains("content-security-policy: default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-"));
        assert!(lower_response_headers
            .contains("connect-src 'self'; form-action 'none'; frame-ancestors 'none'"));
        assert!(!lower_response_headers.contains("access-control-allow-origin"));
        assert!(response_body.contains("Finishing sign-in..."));
        assert!(response_body.contains("history.replaceState"));
        assert!(response_body.contains("papeliz-sync-sign-in-state"));
        assert!(response_body.contains("papeliz-sync-sign-in-code"));
        assert!(response_body.contains("papeliz-sync-sign-in-failure"));

        assert!(listeners.stop_listener_for_state(EXAMPLE_SYNC_SIGN_IN_STATE));
    }

    #[test]
    fn valid_post_with_hand_over_code_delivers_exact_message_and_closes_listener() {
        let listeners = PapelizDesktopSyncSignInReturnListeners::default();
        let (delivered_sender, delivered_receiver) = mpsc::channel();
        let loopback_port = listeners
            .start_listener_with_delivery_callback(
                EXAMPLE_SYNC_SIGN_IN_STATE.to_string(),
                Duration::from_secs(30),
                move |delivered_message| {
                    let _ = delivered_sender.send(delivered_message);
                },
            )
            .unwrap();

        let post_body = serde_json::json!({
            "papelizSyncSignInState": EXAMPLE_SYNC_SIGN_IN_STATE,
            "papelizSyncSignInHandOverCode": EXAMPLE_SYNC_SIGN_IN_HAND_OVER_CODE,
        })
        .to_string();
        let raw_post_request = format!(
            "POST /papeliz-sync-sign-in-return HTTP/1.1\r\n\
             Host: 127.0.0.1:{loopback_port}\r\n\
             Origin: http://127.0.0.1:{loopback_port}\r\n\
             Content-Type: application/json\r\n\
             Content-Length: {}\r\n\r\n\
             {post_body}",
            post_body.len()
        );
        let raw_post_response = send_raw_http_request(loopback_port, raw_post_request.as_bytes());
        let (response_headers, response_body) = raw_post_response.split_once("\r\n\r\n").unwrap();

        assert!(
            response_headers.starts_with("HTTP/1.1 200 OK\r\n"),
            "{response_headers}"
        );
        assert!(!response_headers
            .to_ascii_lowercase()
            .contains("access-control-allow-origin"));
        assert_eq!(response_body, r#"{"ok":true}"#);

        let delivered_message = delivered_receiver
            .recv_timeout(Duration::from_secs(2))
            .unwrap();
        assert_eq!(
            delivered_message,
            PapelizDesktopSyncSignInReturnMessage::SignInCode {
                papeliz_sync_sign_in_state: EXAMPLE_SYNC_SIGN_IN_STATE.to_string(),
                papeliz_sync_sign_in_hand_over_code: EXAMPLE_SYNC_SIGN_IN_HAND_OVER_CODE
                    .to_string(),
            }
        );
        assert_eq!(
            serde_json::to_value(&delivered_message).unwrap(),
            serde_json::json!({
                "desktopSyncSignInReturnKind": "sign-in-code",
                "papelizSyncSignInState": EXAMPLE_SYNC_SIGN_IN_STATE,
                "papelizSyncSignInHandOverCode": EXAMPLE_SYNC_SIGN_IN_HAND_OVER_CODE,
            })
        );

        wait_until_loopback_port_closes(loopback_port);
    }

    #[test]
    fn valid_post_with_failure_reason_delivers_sign_in_failed_and_closes_listener() {
        let listeners = PapelizDesktopSyncSignInReturnListeners::default();
        let (delivered_sender, delivered_receiver) = mpsc::channel();
        let loopback_port = listeners
            .start_listener_with_delivery_callback(
                EXAMPLE_SYNC_SIGN_IN_STATE.to_string(),
                Duration::from_secs(30),
                move |delivered_message| {
                    let _ = delivered_sender.send(delivered_message);
                },
            )
            .unwrap();

        let post_body = serde_json::json!({
            "papelizSyncSignInState": EXAMPLE_SYNC_SIGN_IN_STATE,
            "syncSignInFailureReason": "refused",
        })
        .to_string();
        let raw_post_request = format!(
            "POST /papeliz-sync-sign-in-return HTTP/1.1\r\n\
             Host: 127.0.0.1:{loopback_port}\r\n\
             Origin: http://127.0.0.1:{loopback_port}\r\n\
             Content-Type: application/json\r\n\
             Content-Length: {}\r\n\r\n\
             {post_body}",
            post_body.len()
        );
        let raw_post_response = send_raw_http_request(loopback_port, raw_post_request.as_bytes());
        assert!(
            raw_post_response.starts_with("HTTP/1.1 200 OK\r\n"),
            "{raw_post_response}"
        );

        let delivered_message = delivered_receiver
            .recv_timeout(Duration::from_secs(2))
            .unwrap();
        assert_eq!(
            delivered_message,
            PapelizDesktopSyncSignInReturnMessage::SignInFailed {
                papeliz_sync_sign_in_state: EXAMPLE_SYNC_SIGN_IN_STATE.to_string(),
                sync_sign_in_failure_reason: PapelizDesktopSyncSignInFailureReason::Refused,
            }
        );
        assert_eq!(
            serde_json::to_value(&delivered_message).unwrap(),
            serde_json::json!({
                "desktopSyncSignInReturnKind": "sign-in-failed",
                "papelizSyncSignInState": EXAMPLE_SYNC_SIGN_IN_STATE,
                "syncSignInFailureReason": "refused",
            })
        );

        wait_until_loopback_port_closes(loopback_port);
    }

    #[test]
    fn wrong_host_and_missing_or_cross_origin_are_rejected_with_403_and_listener_stays_alive() {
        let listeners = PapelizDesktopSyncSignInReturnListeners::default();
        let (delivered_sender, delivered_receiver) = mpsc::channel();
        let loopback_port = listeners
            .start_listener_with_delivery_callback(
                EXAMPLE_SYNC_SIGN_IN_STATE.to_string(),
                Duration::from_secs(30),
                move |delivered_message| {
                    let _ = delivered_sender.send(delivered_message);
                },
            )
            .unwrap();

        let post_body = serde_json::json!({
            "papelizSyncSignInState": EXAMPLE_SYNC_SIGN_IN_STATE,
            "papelizSyncSignInHandOverCode": EXAMPLE_SYNC_SIGN_IN_HAND_OVER_CODE,
        })
        .to_string();

        // DNS rebinding Host mismatch on GET and POST
        let wrong_host_get = format!("GET /papeliz-sync-sign-in-return HTTP/1.1\r\nHost: attacker.example:{loopback_port}\r\n\r\n");
        assert!(
            send_raw_http_request(loopback_port, wrong_host_get.as_bytes())
                .starts_with("HTTP/1.1 403 Forbidden\r\n")
        );

        let localhost_host_get = format!(
            "GET /papeliz-sync-sign-in-return HTTP/1.1\r\nHost: localhost:{loopback_port}\r\n\r\n"
        );
        assert!(
            send_raw_http_request(loopback_port, localhost_host_get.as_bytes())
                .starts_with("HTTP/1.1 403 Forbidden\r\n")
        );

        // Missing Origin on POST
        let missing_origin_post = format!(
            "POST /papeliz-sync-sign-in-return HTTP/1.1\r\n\
             Host: 127.0.0.1:{loopback_port}\r\n\
             Content-Length: {}\r\n\r\n\
             {post_body}",
            post_body.len()
        );
        assert!(
            send_raw_http_request(loopback_port, missing_origin_post.as_bytes())
                .starts_with("HTTP/1.1 403 Forbidden\r\n")
        );

        // Cross-origin Origin on POST
        let cross_origin_post = format!(
            "POST /papeliz-sync-sign-in-return HTTP/1.1\r\n\
             Host: 127.0.0.1:{loopback_port}\r\n\
             Origin: https://evil.example\r\n\
             Content-Length: {}\r\n\r\n\
             {post_body}",
            post_body.len()
        );
        assert!(
            send_raw_http_request(loopback_port, cross_origin_post.as_bytes())
                .starts_with("HTTP/1.1 403 Forbidden\r\n")
        );

        assert!(delivered_receiver.try_recv().is_err());

        // Legitimate POST still succeeds afterward.
        let legitimate_post = format!(
            "POST /papeliz-sync-sign-in-return HTTP/1.1\r\n\
             Host: 127.0.0.1:{loopback_port}\r\n\
             Origin: http://127.0.0.1:{loopback_port}\r\n\
             Content-Length: {}\r\n\r\n\
             {post_body}",
            post_body.len()
        );
        assert!(
            send_raw_http_request(loopback_port, legitimate_post.as_bytes())
                .starts_with("HTTP/1.1 200 OK\r\n")
        );
        assert!(delivered_receiver
            .recv_timeout(Duration::from_secs(2))
            .is_ok());
        wait_until_loopback_port_closes(loopback_port);
    }

    #[test]
    fn mismatched_state_or_malformed_payload_is_rejected_with_400_and_listener_stays_alive() {
        let listeners = PapelizDesktopSyncSignInReturnListeners::default();
        let (delivered_sender, delivered_receiver) = mpsc::channel();
        let loopback_port = listeners
            .start_listener_with_delivery_callback(
                EXAMPLE_SYNC_SIGN_IN_STATE.to_string(),
                Duration::from_secs(30),
                move |delivered_message| {
                    let _ = delivered_sender.send(delivered_message);
                },
            )
            .unwrap();

        let bad_payloads = [
            // Wrong state
            serde_json::json!({
                "papelizSyncSignInState": EXAMPLE_SYNC_SIGN_IN_OTHER_STATE,
                "papelizSyncSignInHandOverCode": EXAMPLE_SYNC_SIGN_IN_HAND_OVER_CODE,
            })
            .to_string(),
            // Short code
            serde_json::json!({
                "papelizSyncSignInState": EXAMPLE_SYNC_SIGN_IN_STATE,
                "papelizSyncSignInHandOverCode": "too-short",
            })
            .to_string(),
            // Invalid character in 43-char code
            serde_json::json!({
                "papelizSyncSignInState": EXAMPLE_SYNC_SIGN_IN_STATE,
                "papelizSyncSignInHandOverCode": "0123456789abcdefghijklmnopqrstuvwxyzABCDE+=",
            })
            .to_string(),
            // Both code and failure reason
            serde_json::json!({
                "papelizSyncSignInState": EXAMPLE_SYNC_SIGN_IN_STATE,
                "papelizSyncSignInHandOverCode": EXAMPLE_SYNC_SIGN_IN_HAND_OVER_CODE,
                "syncSignInFailureReason": "cancelled",
            })
            .to_string(),
            // Neither code nor failure reason
            serde_json::json!({
                "papelizSyncSignInState": EXAMPLE_SYNC_SIGN_IN_STATE,
            })
            .to_string(),
            // Unknown failure reason
            serde_json::json!({
                "papelizSyncSignInState": EXAMPLE_SYNC_SIGN_IN_STATE,
                "syncSignInFailureReason": "unknown-reason",
            })
            .to_string(),
        ];

        for bad_payload in &bad_payloads {
            let raw_bad_post = format!(
                "POST /papeliz-sync-sign-in-return HTTP/1.1\r\n\
                 Host: 127.0.0.1:{loopback_port}\r\n\
                 Origin: http://127.0.0.1:{loopback_port}\r\n\
                 Content-Length: {}\r\n\r\n\
                 {bad_payload}",
                bad_payload.len()
            );
            let bad_response = send_raw_http_request(loopback_port, raw_bad_post.as_bytes());
            assert!(
                bad_response.starts_with("HTTP/1.1 400 Bad Request\r\n"),
                "{bad_payload} -> {bad_response}"
            );
        }

        assert!(delivered_receiver.try_recv().is_err());

        // Listener is still alive for the legitimate callback.
        let valid_payload = serde_json::json!({
            "papelizSyncSignInState": EXAMPLE_SYNC_SIGN_IN_STATE,
            "syncSignInFailureReason": "service-error",
        })
        .to_string();
        let raw_valid_post = format!(
            "POST /papeliz-sync-sign-in-return HTTP/1.1\r\n\
             Host: 127.0.0.1:{loopback_port}\r\n\
             Origin: http://127.0.0.1:{loopback_port}\r\n\
             Content-Length: {}\r\n\r\n\
             {valid_payload}",
            valid_payload.len()
        );
        assert!(
            send_raw_http_request(loopback_port, raw_valid_post.as_bytes())
                .starts_with("HTTP/1.1 200 OK\r\n")
        );
        assert_eq!(
            delivered_receiver
                .recv_timeout(Duration::from_secs(2))
                .unwrap(),
            PapelizDesktopSyncSignInReturnMessage::SignInFailed {
                papeliz_sync_sign_in_state: EXAMPLE_SYNC_SIGN_IN_STATE.to_string(),
                sync_sign_in_failure_reason: PapelizDesktopSyncSignInFailureReason::ServiceError,
            }
        );
        wait_until_loopback_port_closes(loopback_port);
    }

    #[test]
    fn oversized_body_and_headers_are_rejected_with_413_and_other_routes_return_404_or_405() {
        let listeners = PapelizDesktopSyncSignInReturnListeners::default();
        let loopback_port = listeners
            .start_listener_with_delivery_callback(
                EXAMPLE_SYNC_SIGN_IN_STATE.to_string(),
                Duration::from_secs(30),
                |_| {},
            )
            .unwrap();

        let oversized_body = "x".repeat(PAPELIZ_DESKTOP_SYNC_SIGN_IN_RETURN_MAX_BODY_BYTES + 1);
        let raw_oversized_body_post = format!(
            "POST /papeliz-sync-sign-in-return HTTP/1.1\r\n\
             Host: 127.0.0.1:{loopback_port}\r\n\
             Origin: http://127.0.0.1:{loopback_port}\r\n\
             Content-Length: {}\r\n\r\n\
             {oversized_body}",
            oversized_body.len()
        );
        assert!(
            send_raw_http_request(loopback_port, raw_oversized_body_post.as_bytes())
                .starts_with("HTTP/1.1 413 Payload Too Large\r\n")
        );

        let oversized_header_value =
            "a".repeat(PAPELIZ_DESKTOP_SYNC_SIGN_IN_RETURN_MAX_HEADER_BYTES + 128);
        let raw_oversized_header_get = format!(
            "GET /papeliz-sync-sign-in-return HTTP/1.1\r\n\
             Host: 127.0.0.1:{loopback_port}\r\n\
             X-Padding: {oversized_header_value}\r\n\r\n"
        );
        assert!(
            send_raw_http_request(loopback_port, raw_oversized_header_get.as_bytes())
                .starts_with("HTTP/1.1 413 Payload Too Large\r\n")
        );

        let wrong_path_get =
            format!("GET /other HTTP/1.1\r\nHost: 127.0.0.1:{loopback_port}\r\n\r\n");
        assert!(
            send_raw_http_request(loopback_port, wrong_path_get.as_bytes())
                .starts_with("HTTP/1.1 404 Not Found\r\n")
        );

        let options_request = format!("OPTIONS /papeliz-sync-sign-in-return HTTP/1.1\r\nHost: 127.0.0.1:{loopback_port}\r\n\r\n");
        let options_response = send_raw_http_request(loopback_port, options_request.as_bytes());
        assert!(
            options_response.starts_with("HTTP/1.1 405 Method Not Allowed\r\n"),
            "{options_response}"
        );
        assert!(!options_response
            .to_ascii_lowercase()
            .contains("access-control-allow-origin"));

        assert!(listeners.stop_listener_for_state(EXAMPLE_SYNC_SIGN_IN_STATE));
    }

    #[test]
    fn explicit_stop_and_invalid_state_handling_work_cleanly() {
        let listeners = PapelizDesktopSyncSignInReturnListeners::default();
        assert!(listeners
            .start_listener_with_delivery_callback(
                "short".to_string(),
                Duration::from_secs(30),
                |_| {}
            )
            .is_err());

        let first_port = listeners
            .start_listener_with_delivery_callback(
                EXAMPLE_SYNC_SIGN_IN_STATE.to_string(),
                Duration::from_secs(30),
                |_| {},
            )
            .unwrap();
        // Stopping with a different state leaves the listener running.
        assert!(!listeners.stop_listener_for_state(EXAMPLE_SYNC_SIGN_IN_OTHER_STATE));
        let health_get = format!(
            "GET /papeliz-sync-sign-in-return HTTP/1.1\r\nHost: 127.0.0.1:{first_port}\r\n\r\n"
        );
        assert!(send_raw_http_request(first_port, health_get.as_bytes())
            .starts_with("HTTP/1.1 200 OK\r\n"));

        // Explicit stop with matching state closes the listener cleanly.
        assert!(listeners.stop_listener_for_state(EXAMPLE_SYNC_SIGN_IN_STATE));
        wait_until_loopback_port_closes(first_port);
    }
}
