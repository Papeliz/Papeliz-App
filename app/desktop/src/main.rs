// A release build opens no console window beside Papeliz on Windows.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::process::ExitCode;

use papeliz_desktop_lib::papeliz_desktop_subscription_note_tool_server::{
    is_papeliz_note_tool_server_start, run_papeliz_note_tool_server_start_mode,
};

fn main() -> ExitCode {
    // Started by a subscription program as Papeliz's note tool server: serve its stdin and stdout, then end.
    // That's checked first, so this start opens no window and never reaches the copy already running.
    if is_papeliz_note_tool_server_start(std::env::args_os()) {
        return run_papeliz_note_tool_server_start_mode();
    }
    papeliz_desktop_lib::run_papeliz_desktop_app();
    ExitCode::SUCCESS
}
