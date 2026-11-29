// Whether Papeliz stopped cleanly last time. A running mark in the app's own local data folder says when
// this run started, which version it is, and when Papeliz was last seen running (refreshed every 5
// minutes). A clean exit stamps it stopped: the last window closed, Quit, and Windows' session end when
// Papeliz gets to answer it (all three end in Tauri's exit event). Each write is forced onto the disk.
//
// At the next start, a mark with no stopped stamp means Papeliz didn't stop cleanly. If the computer
// started since Papeliz was last seen, it went down while Papeliz ran, and the system's log says why
// (papeliz_desktop_system_stop_reason.rs); if not, Papeliz itself stopped. A mark from an older version
// with no restart since is an update: the updater ends Papeliz itself to install.
//
// The finding goes to the device log once, and to the page when it asks: Sync holds a file emptied around
// an unclean stop instead of uploading it.

use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tauri::plugin::{Builder as TauriPluginBuilder, TauriPlugin};
use tauri::{AppHandle, Manager, RunEvent, Runtime};

use crate::papeliz_desktop_device_log::{
    format_papeliz_desktop_utc_time, papeliz_desktop_now_milliseconds, PapelizDesktopDeviceLog,
};
use crate::papeliz_desktop_power_safe_saves::write_papeliz_desktop_file_whole_flushed;
use crate::papeliz_desktop_system_stop_reason::{
    classify_papeliz_desktop_unclean_stop, read_papeliz_desktop_computer_started_at,
    read_papeliz_desktop_system_stop_entries, PapelizDesktopSystemStopEntry,
    PapelizDesktopUncleanStopReason,
};

const PAPELIZ_DESKTOP_RUNNING_MARK_FILE_NAME: &str = "papeliz-desktop-running-mark.json";
const PAPELIZ_DESKTOP_RUNNING_MARK_FORMAT: u32 = 1;
const PAPELIZ_DESKTOP_RUNNING_MARK_REFRESH_INTERVAL: Duration = Duration::from_secs(5 * 60);
// The stop entries a log line names, at most.
const PAPELIZ_DESKTOP_UNCLEAN_STOP_LOGGED_ENTRY_COUNT: usize = 6;

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct PapelizDesktopRunningMark {
    running_mark_format: u32,
    papeliz_started_at: u64,
    papeliz_last_seen_at: u64,
    papeliz_app_version: String,
    // Set at a clean exit; a mark without it at the next start is an unclean stop.
    papeliz_stopped_cleanly_at: Option<u64>,
}

// The previous run's mark, as read at this start before this run's mark replaced it.
#[derive(Clone, Debug, PartialEq)]
enum PapelizDesktopPreviousRunningMark {
    // No mark: the first start, or a data folder made anew.
    Missing,
    // A mark that can't be read, as a power cut can leave a file: its last change stands in for the last
    // time Papeliz was seen.
    Unreadable {
        running_mark_file_changed_at: Option<u64>,
    },
    Read(PapelizDesktopRunningMark),
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub(crate) enum PapelizDesktopPreviousRunStopKind {
    FirstRun,
    Clean,
    Updated,
    Unclean,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct PapelizDesktopUncleanStopReading {
    papeliz_last_seen_at: Option<u64>,
    computer_started_at: Option<u64>,
    is_computer_restarted_since: Option<bool>,
    unclean_stop_reason: PapelizDesktopUncleanStopReason,
    system_bugcheck_code: Option<u32>,
}

// What the page reads (papeliz-desktop-platform-contract.ts names the same fields).
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct PapelizDesktopPreviousRunStopReading {
    previous_run_stop_kind: PapelizDesktopPreviousRunStopKind,
    this_run_started_at: u64,
    unclean_stop: Option<PapelizDesktopUncleanStopReading>,
    // The log's stop entries behind the reason, for the device log line only.
    #[serde(skip)]
    system_stop_entries: Vec<PapelizDesktopSystemStopEntry>,
}

pub(crate) struct PapelizDesktopRunningMarkState {
    running_mark_file_path: PathBuf,
    this_run_mark: Mutex<PapelizDesktopRunningMark>,
    previous_running_mark: PapelizDesktopPreviousRunningMark,
    previous_run_stop_reading: OnceLock<PapelizDesktopPreviousRunStopReading>,
}

impl PapelizDesktopRunningMarkState {
    fn write_this_run_mark(&self, this_run_mark: &PapelizDesktopRunningMark) {
        if let Ok(running_mark_json) = serde_json::to_vec_pretty(this_run_mark) {
            let _ = write_papeliz_desktop_file_whole_flushed(
                &self.running_mark_file_path,
                &running_mark_json,
            );
        }
    }

    fn refresh_last_seen(&self) {
        let mut this_run_mark = self
            .this_run_mark
            .lock()
            .unwrap_or_else(|poisoned_lock| poisoned_lock.into_inner());
        if this_run_mark.papeliz_stopped_cleanly_at.is_some() {
            return;
        }
        this_run_mark.papeliz_last_seen_at = papeliz_desktop_now_milliseconds();
        self.write_this_run_mark(&this_run_mark);
    }

    fn stamp_stopped_cleanly(&self) {
        let mut this_run_mark = self
            .this_run_mark
            .lock()
            .unwrap_or_else(|poisoned_lock| poisoned_lock.into_inner());
        let stopped_at = papeliz_desktop_now_milliseconds();
        this_run_mark.papeliz_last_seen_at = stopped_at;
        this_run_mark.papeliz_stopped_cleanly_at = Some(stopped_at);
        self.write_this_run_mark(&this_run_mark);
    }

    // Found once, the first time anything asks: at start, from the refresh thread, or from a window.
    fn read_previous_run_stop(
        &self,
        device_log: &PapelizDesktopDeviceLog,
    ) -> &PapelizDesktopPreviousRunStopReading {
        self.previous_run_stop_reading.get_or_init(|| {
            let (this_run_started_at, this_app_version) = {
                let this_run_mark = self
                    .this_run_mark
                    .lock()
                    .unwrap_or_else(|poisoned_lock| poisoned_lock.into_inner());
                (
                    this_run_mark.papeliz_started_at,
                    this_run_mark.papeliz_app_version.clone(),
                )
            };
            let previous_run_stop_reading = find_papeliz_desktop_previous_run_stop(
                &self.previous_running_mark,
                this_run_started_at,
                &this_app_version,
                || read_papeliz_desktop_computer_started_at(papeliz_desktop_now_milliseconds()),
                read_papeliz_desktop_system_stop_entries,
            );
            if let Some(unclean_stop_log_words) =
                describe_papeliz_desktop_unclean_stop_for_device_log(&previous_run_stop_reading)
            {
                let _ = device_log.append_device_log_line(
                    "unclean-stop",
                    &unclean_stop_log_words,
                    papeliz_desktop_now_milliseconds(),
                );
            }
            previous_run_stop_reading
        })
    }
}

fn read_papeliz_desktop_previous_running_mark(
    running_mark_file_path: &Path,
) -> PapelizDesktopPreviousRunningMark {
    let Ok(running_mark_bytes) = std::fs::read(running_mark_file_path) else {
        return PapelizDesktopPreviousRunningMark::Missing;
    };
    match serde_json::from_slice::<PapelizDesktopRunningMark>(&running_mark_bytes) {
        Ok(previous_running_mark) => PapelizDesktopPreviousRunningMark::Read(previous_running_mark),
        Err(_) => PapelizDesktopPreviousRunningMark::Unreadable {
            running_mark_file_changed_at: std::fs::metadata(running_mark_file_path)
                .and_then(|running_mark_file_info| running_mark_file_info.modified())
                .ok()
                .and_then(|running_mark_changed_at| {
                    running_mark_changed_at
                        .duration_since(std::time::UNIX_EPOCH)
                        .ok()
                })
                .map(|since_1970| since_1970.as_millis() as u64),
        },
    }
}

// The finding, from the previous mark and what the system says; the two system readers are passed in,
// so the steps are tested without a real log.
fn find_papeliz_desktop_previous_run_stop(
    previous_running_mark: &PapelizDesktopPreviousRunningMark,
    this_run_started_at: u64,
    this_app_version: &str,
    read_computer_started_at: impl Fn() -> Option<u64>,
    read_system_stop_entries: impl Fn(u64, u64) -> Result<Vec<PapelizDesktopSystemStopEntry>, String>,
) -> PapelizDesktopPreviousRunStopReading {
    let previous_run_stop_reading = |previous_run_stop_kind, unclean_stop, system_stop_entries| {
        PapelizDesktopPreviousRunStopReading {
            previous_run_stop_kind,
            this_run_started_at,
            unclean_stop,
            system_stop_entries,
        }
    };
    let papeliz_last_seen_at = match previous_running_mark {
        PapelizDesktopPreviousRunningMark::Missing => {
            return previous_run_stop_reading(
                PapelizDesktopPreviousRunStopKind::FirstRun,
                None,
                Vec::new(),
            )
        }
        PapelizDesktopPreviousRunningMark::Read(previous_mark)
            if previous_mark.papeliz_stopped_cleanly_at.is_some() =>
        {
            return previous_run_stop_reading(
                PapelizDesktopPreviousRunStopKind::Clean,
                None,
                Vec::new(),
            )
        }
        PapelizDesktopPreviousRunningMark::Read(previous_mark) => {
            Some(previous_mark.papeliz_last_seen_at)
        }
        PapelizDesktopPreviousRunningMark::Unreadable {
            running_mark_file_changed_at,
        } => *running_mark_file_changed_at,
    };
    let computer_started_at = read_computer_started_at();
    let is_computer_restarted_since = computer_started_at.zip(papeliz_last_seen_at).map(
        |(computer_started_at, papeliz_last_seen_at)| computer_started_at > papeliz_last_seen_at,
    );
    if let PapelizDesktopPreviousRunningMark::Read(previous_mark) = previous_running_mark {
        if previous_mark.papeliz_app_version != this_app_version
            && is_computer_restarted_since == Some(false)
        {
            return previous_run_stop_reading(
                PapelizDesktopPreviousRunStopKind::Updated,
                None,
                Vec::new(),
            );
        }
    }
    let system_stop_entries = papeliz_last_seen_at.and_then(|papeliz_last_seen_at| {
        read_system_stop_entries(papeliz_last_seen_at, this_run_started_at).ok()
    });
    let unclean_stop_finding = classify_papeliz_desktop_unclean_stop(
        is_computer_restarted_since,
        system_stop_entries.as_deref(),
    );
    previous_run_stop_reading(
        PapelizDesktopPreviousRunStopKind::Unclean,
        Some(PapelizDesktopUncleanStopReading {
            papeliz_last_seen_at,
            computer_started_at,
            is_computer_restarted_since,
            unclean_stop_reason: unclean_stop_finding.unclean_stop_reason,
            system_bugcheck_code: unclean_stop_finding.system_bugcheck_code,
        }),
        system_stop_entries.unwrap_or_default(),
    )
}

// The device log's words for an unclean stop: the reason, the times, and the log's entries by id, time
// and bugcheck code.
fn describe_papeliz_desktop_unclean_stop_for_device_log(
    previous_run_stop_reading: &PapelizDesktopPreviousRunStopReading,
) -> Option<String> {
    let unclean_stop = previous_run_stop_reading.unclean_stop.as_ref()?;
    let mut unclean_stop_log_words = format!(
        "Papeliz didn't stop cleanly: {}",
        unclean_stop.unclean_stop_reason.unclean_stop_reason_words()
    );
    if let Some(system_bugcheck_code) = unclean_stop
        .system_bugcheck_code
        .filter(|bugcheck_code| *bugcheck_code != 0)
    {
        unclean_stop_log_words.push_str(&format!(" (bugcheck 0x{system_bugcheck_code:X})"));
    }
    unclean_stop_log_words.push('.');
    if let Some(papeliz_last_seen_at) = unclean_stop.papeliz_last_seen_at {
        unclean_stop_log_words.push_str(&format!(
            " Last seen running {}.",
            format_papeliz_desktop_utc_time(papeliz_last_seen_at)
        ));
    }
    match (
        unclean_stop.is_computer_restarted_since,
        unclean_stop.computer_started_at,
    ) {
        (Some(true), Some(computer_started_at)) => unclean_stop_log_words.push_str(&format!(
            " The computer started again {}.",
            format_papeliz_desktop_utc_time(computer_started_at)
        )),
        (Some(false), _) => unclean_stop_log_words.push_str(" The computer kept running."),
        _ => {}
    }
    let system_stop_entry_words: Vec<String> = previous_run_stop_reading
        .system_stop_entries
        .iter()
        .take(PAPELIZ_DESKTOP_UNCLEAN_STOP_LOGGED_ENTRY_COUNT)
        .map(|system_stop_entry| {
            let bugcheck_words = system_stop_entry
                .system_stop_bugcheck_code
                .map(|bugcheck_code| format!(" bugcheck {bugcheck_code}"))
                .unwrap_or_default();
            format!(
                "{} at {}{bugcheck_words}",
                system_stop_entry
                    .system_stop_event_kind
                    .system_stop_event_name(),
                format_papeliz_desktop_utc_time(system_stop_entry.system_stop_recorded_at)
            )
        })
        .collect();
    if !system_stop_entry_words.is_empty() {
        unclean_stop_log_words.push_str(&format!(
            " System log: {}.",
            system_stop_entry_words.join("; ")
        ));
    }
    Some(unclean_stop_log_words)
}

// The plugin that keeps the mark and the device log. It has no commands of its own: the page's two
// commands are the app's (lib.rs). Its setup runs after the single-instance plugin's, so a second launch,
// which hands over to the copy already running and ends there, never touches the mark.
pub fn build_papeliz_desktop_running_mark_plugin<R: Runtime>() -> TauriPlugin<R> {
    TauriPluginBuilder::new("papeliz-running-mark")
        .setup(|app_handle, _plugin_api| {
            start_papeliz_desktop_running_mark(app_handle);
            Ok(())
        })
        .on_event(|app_handle, run_event| {
            if let RunEvent::Exit = run_event {
                if let Some(running_mark_state) =
                    app_handle.try_state::<PapelizDesktopRunningMarkState>()
                {
                    running_mark_state.stamp_stopped_cleanly();
                }
            }
        })
        .build()
}

fn start_papeliz_desktop_running_mark<R: Runtime>(app_handle: &AppHandle<R>) {
    // The app's local data folder (on Windows %LOCALAPPDATA%\com.papeliz.desktop); the system's temp folder
    // only if that one isn't known, so the log and the mark always have a place.
    let local_data_folder_path = app_handle
        .path()
        .app_local_data_dir()
        .unwrap_or_else(|_| std::env::temp_dir().join("com.papeliz.desktop"));
    let _ = std::fs::create_dir_all(&local_data_folder_path);
    app_handle.manage(PapelizDesktopDeviceLog::new(local_data_folder_path.clone()));
    app_handle.manage(begin_papeliz_desktop_running_mark(
        &local_data_folder_path,
        app_handle.package_info().version.to_string(),
    ));

    // Off the start's own thread: the previous stop is found and logged (reading the system's log), then
    // the mark is refreshed every 5 minutes until Papeliz ends.
    let refresh_app_handle = app_handle.clone();
    let _ = std::thread::Builder::new()
        .name("papeliz-running-mark".into())
        .spawn(move || {
            let running_mark_state = refresh_app_handle.state::<PapelizDesktopRunningMarkState>();
            running_mark_state
                .read_previous_run_stop(&refresh_app_handle.state::<PapelizDesktopDeviceLog>());
            loop {
                std::thread::sleep(PAPELIZ_DESKTOP_RUNNING_MARK_REFRESH_INTERVAL);
                running_mark_state.refresh_last_seen();
            }
        });
}

// This run's mark in the app's local data folder, written once the previous run's mark has been read.
fn begin_papeliz_desktop_running_mark(
    local_data_folder_path: &Path,
    this_app_version: String,
) -> PapelizDesktopRunningMarkState {
    let running_mark_file_path =
        local_data_folder_path.join(PAPELIZ_DESKTOP_RUNNING_MARK_FILE_NAME);
    let previous_running_mark = read_papeliz_desktop_previous_running_mark(&running_mark_file_path);
    let this_run_started_at = papeliz_desktop_now_milliseconds();
    let this_run_mark = PapelizDesktopRunningMark {
        running_mark_format: PAPELIZ_DESKTOP_RUNNING_MARK_FORMAT,
        papeliz_started_at: this_run_started_at,
        papeliz_last_seen_at: this_run_started_at,
        papeliz_app_version: this_app_version,
        papeliz_stopped_cleanly_at: None,
    };
    let running_mark_state = PapelizDesktopRunningMarkState {
        running_mark_file_path,
        this_run_mark: Mutex::new(this_run_mark.clone()),
        previous_running_mark,
        previous_run_stop_reading: OnceLock::new(),
    };
    running_mark_state.write_this_run_mark(&this_run_mark);
    running_mark_state
}

// How the previous run stopped, for the page: Sync holds an emptied file found after an unclean stop.
#[tauri::command]
pub async fn read_papeliz_desktop_previous_run_stop<R: Runtime>(
    app_handle: AppHandle<R>,
) -> Result<PapelizDesktopPreviousRunStopReading, String> {
    tauri::async_runtime::spawn_blocking(move || {
        app_handle
            .state::<PapelizDesktopRunningMarkState>()
            .read_previous_run_stop(&app_handle.state::<PapelizDesktopDeviceLog>())
            .clone()
    })
    .await
    .map_err(|read_error| read_error.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::papeliz_desktop_system_stop_reason::PapelizDesktopSystemStopEventKind;

    const MINUTE: u64 = 60 * 1000;
    const LAST_SEEN_AT: u64 = 1_786_000_000_000;
    const THIS_RUN_STARTED_AT: u64 = LAST_SEEN_AT + 60 * MINUTE;

    fn previous_mark(
        papeliz_app_version: &str,
        papeliz_stopped_cleanly_at: Option<u64>,
    ) -> PapelizDesktopPreviousRunningMark {
        PapelizDesktopPreviousRunningMark::Read(PapelizDesktopRunningMark {
            running_mark_format: 1,
            papeliz_started_at: LAST_SEEN_AT - 120 * MINUTE,
            papeliz_last_seen_at: LAST_SEEN_AT,
            papeliz_app_version: papeliz_app_version.to_string(),
            papeliz_stopped_cleanly_at,
        })
    }

    fn no_log_read(
        _from_at: u64,
        _until_at: u64,
    ) -> Result<Vec<PapelizDesktopSystemStopEntry>, String> {
        panic!("the log isn't read for this mark")
    }

    #[test]
    fn no_mark_is_a_first_run_and_a_stopped_stamp_is_a_clean_stop() {
        let first_run = find_papeliz_desktop_previous_run_stop(
            &PapelizDesktopPreviousRunningMark::Missing,
            THIS_RUN_STARTED_AT,
            "1.0.0",
            || None,
            no_log_read,
        );
        assert_eq!(
            first_run.previous_run_stop_kind,
            PapelizDesktopPreviousRunStopKind::FirstRun
        );
        let clean_stop = find_papeliz_desktop_previous_run_stop(
            &previous_mark("1.0.0", Some(LAST_SEEN_AT)),
            THIS_RUN_STARTED_AT,
            "1.0.0",
            || None,
            no_log_read,
        );
        assert_eq!(
            clean_stop.previous_run_stop_kind,
            PapelizDesktopPreviousRunStopKind::Clean
        );
        assert_eq!(clean_stop.unclean_stop, None);
    }

    #[test]
    fn a_restart_since_papeliz_was_last_seen_reads_the_log_from_then_until_this_start() {
        let unclean_stop = find_papeliz_desktop_previous_run_stop(
            &previous_mark("1.0.0", None),
            THIS_RUN_STARTED_AT,
            "1.0.0",
            || Some(LAST_SEEN_AT + 20 * MINUTE),
            |from_at, until_at| {
                assert_eq!((from_at, until_at), (LAST_SEEN_AT, THIS_RUN_STARTED_AT));
                Ok(vec![PapelizDesktopSystemStopEntry {
                    system_stop_event_kind:
                        PapelizDesktopSystemStopEventKind::KernelPowerRestartedUncleanly,
                    system_stop_recorded_at: LAST_SEEN_AT + 21 * MINUTE,
                    system_stop_bugcheck_code: Some(0),
                }])
            },
        );
        assert_eq!(
            unclean_stop.previous_run_stop_kind,
            PapelizDesktopPreviousRunStopKind::Unclean
        );
        let unclean_stop_reading = unclean_stop.unclean_stop.clone().unwrap();
        assert_eq!(
            unclean_stop_reading.unclean_stop_reason,
            PapelizDesktopUncleanStopReason::PowerCutOrHardReset
        );
        assert_eq!(unclean_stop_reading.is_computer_restarted_since, Some(true));
        assert_eq!(
            describe_papeliz_desktop_unclean_stop_for_device_log(&unclean_stop).unwrap(),
            "Papeliz didn't stop cleanly: a power cut or hard reset. Last seen running 2026-08-06T07:06:40.000Z. The computer started again \
             2026-08-06T07:26:40.000Z. System log: Kernel-Power 41 at 2026-08-06T07:27:40.000Z bugcheck 0."
        );
    }

    #[test]
    fn no_restart_and_no_stop_entry_means_papeliz_itself_stopped() {
        let unclean_stop = find_papeliz_desktop_previous_run_stop(
            &previous_mark("1.0.0", None),
            THIS_RUN_STARTED_AT,
            "1.0.0",
            || Some(LAST_SEEN_AT - 600 * MINUTE),
            |_, _| Ok(Vec::new()),
        );
        assert_eq!(
            unclean_stop.unclean_stop.unwrap().unclean_stop_reason,
            PapelizDesktopUncleanStopReason::PapelizStopped
        );
    }

    #[test]
    fn an_older_version_with_no_restart_since_is_an_update_not_an_unclean_stop() {
        let updated = find_papeliz_desktop_previous_run_stop(
            &previous_mark("0.9.0", None),
            THIS_RUN_STARTED_AT,
            "1.0.0",
            || Some(LAST_SEEN_AT - 600 * MINUTE),
            no_log_read,
        );
        assert_eq!(
            updated.previous_run_stop_kind,
            PapelizDesktopPreviousRunStopKind::Updated
        );
        let cut_then_reinstalled = find_papeliz_desktop_previous_run_stop(
            &previous_mark("0.9.0", None),
            THIS_RUN_STARTED_AT,
            "1.0.0",
            || Some(LAST_SEEN_AT + MINUTE),
            |_, _| Ok(Vec::new()),
        );
        assert_eq!(
            cut_then_reinstalled.previous_run_stop_kind,
            PapelizDesktopPreviousRunStopKind::Unclean
        );
    }

    #[test]
    fn an_unreadable_mark_is_an_unclean_stop_last_seen_when_the_mark_last_changed() {
        let unreadable_mark = PapelizDesktopPreviousRunningMark::Unreadable {
            running_mark_file_changed_at: Some(LAST_SEEN_AT),
        };
        let unclean_stop = find_papeliz_desktop_previous_run_stop(
            &unreadable_mark,
            THIS_RUN_STARTED_AT,
            "1.0.0",
            || Some(LAST_SEEN_AT + MINUTE),
            |_, _| Err("no log".into()),
        );
        let unclean_stop_reading = unclean_stop.unclean_stop.unwrap();
        assert_eq!(
            unclean_stop_reading.papeliz_last_seen_at,
            Some(LAST_SEEN_AT)
        );
        assert_eq!(
            unclean_stop_reading.unclean_stop_reason,
            PapelizDesktopUncleanStopReason::Unknown
        );
    }

    #[test]
    fn the_mark_reads_back_and_a_zero_filled_mark_is_unreadable() {
        let running_mark_folder = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("target")
            .join("papeliz-desktop-running-mark-tests");
        std::fs::create_dir_all(&running_mark_folder).unwrap();
        let running_mark_file_path = running_mark_folder.join("papeliz-desktop-running-mark.json");
        let written_mark = PapelizDesktopRunningMark {
            running_mark_format: 1,
            papeliz_started_at: LAST_SEEN_AT,
            papeliz_last_seen_at: LAST_SEEN_AT,
            papeliz_app_version: "1.0.0-preview.1".to_string(),
            papeliz_stopped_cleanly_at: None,
        };
        write_papeliz_desktop_file_whole_flushed(
            &running_mark_file_path,
            &serde_json::to_vec_pretty(&written_mark).unwrap(),
        )
        .unwrap();
        assert_eq!(
            read_papeliz_desktop_previous_running_mark(&running_mark_file_path),
            PapelizDesktopPreviousRunningMark::Read(written_mark)
        );
        let zero_filled_mark_file_path = running_mark_folder.join("zero-filled-running-mark.json");
        write_papeliz_desktop_file_whole_flushed(&zero_filled_mark_file_path, &[0u8; 64]).unwrap();
        assert!(matches!(
            read_papeliz_desktop_previous_running_mark(&zero_filled_mark_file_path),
            PapelizDesktopPreviousRunningMark::Unreadable {
                running_mark_file_changed_at: Some(_)
            }
        ));
        assert_eq!(
            read_papeliz_desktop_previous_running_mark(&running_mark_folder.join("not-there.json")),
            PapelizDesktopPreviousRunningMark::Missing
        );
    }

    #[test]
    fn the_page_reads_camel_case_fields_and_kebab_case_kinds() {
        let reading = find_papeliz_desktop_previous_run_stop(
            &previous_mark("1.0.0", None),
            THIS_RUN_STARTED_AT,
            "1.0.0",
            || Some(LAST_SEEN_AT - MINUTE),
            |_, _| Ok(Vec::new()),
        );
        let reading_json = serde_json::to_value(&reading).unwrap();
        assert_eq!(reading_json["previousRunStopKind"], "unclean");
        assert_eq!(reading_json["thisRunStartedAt"], THIS_RUN_STARTED_AT);
        assert_eq!(
            reading_json["uncleanStop"]["uncleanStopReason"],
            "papeliz-stopped"
        );
        assert_eq!(
            reading_json["uncleanStop"]["isComputerRestartedSince"],
            false
        );
        assert!(reading_json.get("systemStopEntries").is_none());
    }
}

// A forced stop during a save, in a child process the test ends.
#[cfg(test)]
#[path = "papeliz_desktop_forced_stop_tests.rs"]
mod papeliz_desktop_forced_stop_tests;
