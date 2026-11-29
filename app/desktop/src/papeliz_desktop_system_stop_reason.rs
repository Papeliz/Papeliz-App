// Why the computer went down while Papeliz ran, from the system's own log, which Papeliz reads but never
// writes. One reader per system, behind the same two functions: when the computer last started, and the
// stop entries the system logged in a stretch of time. Only Windows' is built; on another system both
// say nothing, and the reason is "unknown".
//
// What each system would read once its build exists:
// - macOS: the previous shutdown cause the system logs at every boot ("Previous shutdown cause: <n>" from
//   the kernel, read with `log show --predicate 'eventMessage contains "Previous shutdown cause"'
//   --last boot`, or the `OSLogStore` API). 5 is a normal shutdown, 3 a hard shutdown (the power button
//   held), 0 a power loss or hang, and a negative cause a hardware or temperature stop. An ordinary user
//   can read it; the boot time comes from `sysctl kern.boottime`.
// - Linux: the previous boot's journal (`journalctl --list-boots`, then `journalctl -b -1 -n 50`): a
//   journal that ends without "Reached target ... Shutdown" or "Power-Off" means the computer stopped
//   uncleanly. Reading the system journal needs the `systemd-journal` (or `adm`) group, which most
//   desktop users are in; without it only the user's own journal reads. Where there's no journal, `last
//   -x reboot shutdown` (wtmp, readable by every user) shows "crash" for a boot with no shutdown before
//   it. The boot time comes from /proc/stat's `btime`.

use serde::Serialize;

// The stop entries Papeliz reads, by their source and number in the log. Nothing else of an entry is
// read: only its time and, for Kernel-Power 41, its bugcheck code.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum PapelizDesktopSystemStopEventKind {
    // Kernel-Power 41, logged at the next start: the computer restarted without shutting down cleanly.
    // Its bugcheck code is 0 for a power cut, a hard reset or the power button held, and the crash's code
    // for a system crash.
    KernelPowerRestartedUncleanly,
    // EventLog 6008, logged at the next start: the previous shutdown was unexpected.
    EventLogUnexpectedShutdown,
    // BugCheck 1001: the system crashed (a blue screen), logged once the computer is back.
    BugCheckSystemCrash,
    // User32 1074: a program or the person started a shutdown or restart.
    User32ShutdownStarted,
    // Kernel-General 13: the system finished shutting down cleanly.
    KernelGeneralShutDownCleanly,
}

impl PapelizDesktopSystemStopEventKind {
    // As the log names it, for Papeliz's own log on the device.
    pub(crate) fn system_stop_event_name(self) -> &'static str {
        match self {
            Self::KernelPowerRestartedUncleanly => "Kernel-Power 41",
            Self::EventLogUnexpectedShutdown => "EventLog 6008",
            Self::BugCheckSystemCrash => "BugCheck 1001",
            Self::User32ShutdownStarted => "User32 1074",
            Self::KernelGeneralShutDownCleanly => "Kernel-General 13",
        }
    }

    fn is_unclean_stop_event(self) -> bool {
        matches!(
            self,
            Self::KernelPowerRestartedUncleanly
                | Self::EventLogUnexpectedShutdown
                | Self::BugCheckSystemCrash
        )
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct PapelizDesktopSystemStopEntry {
    pub(crate) system_stop_event_kind: PapelizDesktopSystemStopEventKind,
    // Milliseconds since 1970, UTC.
    pub(crate) system_stop_recorded_at: u64,
    pub(crate) system_stop_bugcheck_code: Option<u32>,
}

// Why Papeliz didn't stop cleanly, as the page and the log name it.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub(crate) enum PapelizDesktopUncleanStopReason {
    // The computer lost power or was reset (Kernel-Power 41 with bugcheck 0).
    PowerCutOrHardReset,
    // The system crashed (a nonzero bugcheck, or BugCheck 1001).
    SystemCrash,
    // The system says its shutdown was unexpected, and nothing more (EventLog 6008 alone).
    UnexpectedShutdown,
    // The computer shut down or restarted cleanly; Papeliz just didn't get to mark itself stopped.
    ComputerShutDown,
    // The computer kept running: Papeliz itself crashed or was ended.
    PapelizStopped,
    // The computer went down, or may have, and its log can't say why (unreadable, or no entry).
    Unknown,
}

impl PapelizDesktopUncleanStopReason {
    pub(crate) fn unclean_stop_reason_words(self) -> &'static str {
        match self {
            Self::PowerCutOrHardReset => "a power cut or hard reset",
            Self::SystemCrash => "a system crash",
            Self::UnexpectedShutdown => "an unexpected shutdown",
            Self::ComputerShutDown => "the computer shut down before Papeliz closed",
            Self::PapelizStopped => "Papeliz itself stopped (a crash, or it was ended)",
            Self::Unknown => "unknown",
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct PapelizDesktopUncleanStopFinding {
    pub(crate) unclean_stop_reason: PapelizDesktopUncleanStopReason,
    pub(crate) system_bugcheck_code: Option<u32>,
}

// The entries logged after an unclean stop come within minutes of each other at the next start; a
// BugCheck 1001 may come a while after its Kernel-Power 41, once the crash dump is read.
const PAPELIZ_DESKTOP_UNCLEAN_STOP_ENTRIES_SPAN_MILLISECONDS: u64 = 30 * 60 * 1000;

// The reason from what the log holds after Papeliz was last seen running.
// - `is_computer_restarted_since`: whether the computer started after Papeliz was last seen, when known.
// - `system_stop_entries`: None when the log couldn't be read.
// The first stop after Papeliz was last seen decides: an unclean stop's entries are logged at the start
// after it, so one that comes before the first clean shutdown's Kernel-General 13 was that first stop.
pub(crate) fn classify_papeliz_desktop_unclean_stop(
    is_computer_restarted_since: Option<bool>,
    system_stop_entries: Option<&[PapelizDesktopSystemStopEntry]>,
) -> PapelizDesktopUncleanStopFinding {
    let finding = |unclean_stop_reason, system_bugcheck_code| PapelizDesktopUncleanStopFinding {
        unclean_stop_reason,
        system_bugcheck_code,
    };
    let Some(system_stop_entries) = system_stop_entries else {
        return match is_computer_restarted_since {
            Some(false) => finding(PapelizDesktopUncleanStopReason::PapelizStopped, None),
            _ => finding(PapelizDesktopUncleanStopReason::Unknown, None),
        };
    };
    let earliest_entry_at = |entry_matches: &dyn Fn(&PapelizDesktopSystemStopEntry) -> bool| {
        system_stop_entries
            .iter()
            .filter(|system_stop_entry| entry_matches(system_stop_entry))
            .map(|system_stop_entry| system_stop_entry.system_stop_recorded_at)
            .min()
    };
    let earliest_unclean_stop_at = earliest_entry_at(&|system_stop_entry| {
        system_stop_entry
            .system_stop_event_kind
            .is_unclean_stop_event()
    });
    let earliest_clean_shutdown_at = earliest_entry_at(&|system_stop_entry| {
        system_stop_entry.system_stop_event_kind
            == PapelizDesktopSystemStopEventKind::KernelGeneralShutDownCleanly
    });

    if let Some(earliest_unclean_stop_at) = earliest_unclean_stop_at {
        if earliest_clean_shutdown_at.is_none_or(|earliest_clean_shutdown_at| {
            earliest_unclean_stop_at < earliest_clean_shutdown_at
        }) {
            let unclean_stop_entries: Vec<&PapelizDesktopSystemStopEntry> = system_stop_entries
                .iter()
                .filter(|system_stop_entry| {
                    system_stop_entry
                        .system_stop_event_kind
                        .is_unclean_stop_event()
                        && system_stop_entry.system_stop_recorded_at
                            <= earliest_unclean_stop_at
                                + PAPELIZ_DESKTOP_UNCLEAN_STOP_ENTRIES_SPAN_MILLISECONDS
                })
                .collect();
            let kernel_power_bugcheck_codes: Vec<u32> = unclean_stop_entries
                .iter()
                .filter(|system_stop_entry| {
                    system_stop_entry.system_stop_event_kind
                        == PapelizDesktopSystemStopEventKind::KernelPowerRestartedUncleanly
                })
                .filter_map(|system_stop_entry| system_stop_entry.system_stop_bugcheck_code)
                .collect();
            let crash_bugcheck_code = kernel_power_bugcheck_codes
                .iter()
                .copied()
                .find(|bugcheck_code| *bugcheck_code != 0);
            let has_bugcheck_entry = unclean_stop_entries.iter().any(|system_stop_entry| {
                system_stop_entry.system_stop_event_kind
                    == PapelizDesktopSystemStopEventKind::BugCheckSystemCrash
            });
            if crash_bugcheck_code.is_some() || has_bugcheck_entry {
                return finding(
                    PapelizDesktopUncleanStopReason::SystemCrash,
                    crash_bugcheck_code,
                );
            }
            if kernel_power_bugcheck_codes.contains(&0) {
                return finding(
                    PapelizDesktopUncleanStopReason::PowerCutOrHardReset,
                    Some(0),
                );
            }
            return finding(PapelizDesktopUncleanStopReason::UnexpectedShutdown, None);
        }
    }
    let has_clean_shutdown_entry = earliest_clean_shutdown_at.is_some()
        || system_stop_entries.iter().any(|system_stop_entry| {
            system_stop_entry.system_stop_event_kind
                == PapelizDesktopSystemStopEventKind::User32ShutdownStarted
        });
    if has_clean_shutdown_entry {
        return finding(PapelizDesktopUncleanStopReason::ComputerShutDown, None);
    }
    match is_computer_restarted_since {
        Some(false) => finding(PapelizDesktopUncleanStopReason::PapelizStopped, None),
        _ => finding(PapelizDesktopUncleanStopReason::Unknown, None),
    }
}

// When the computer last started, in milliseconds since 1970, from how long it has been running. Sleep
// counts as running, so a computer that slept and woke keeps its start.
#[cfg(target_os = "windows")]
pub(crate) fn read_papeliz_desktop_computer_started_at(now_at: u64) -> Option<u64> {
    // SAFETY: GetTickCount64 takes nothing and reads a counter.
    let running_milliseconds =
        unsafe { windows::Win32::System::SystemInformation::GetTickCount64() };
    now_at.checked_sub(running_milliseconds)
}

#[cfg(not(target_os = "windows"))]
pub(crate) fn read_papeliz_desktop_computer_started_at(_now_at: u64) -> Option<u64> {
    None
}

#[cfg(not(target_os = "windows"))]
pub(crate) fn read_papeliz_desktop_system_stop_entries(
    _from_at: u64,
    _until_at: u64,
) -> Result<Vec<PapelizDesktopSystemStopEntry>, String> {
    Err("This system's log reader isn't built yet.".to_string())
}

#[cfg(target_os = "windows")]
pub(crate) use papeliz_desktop_windows_system_log::read_papeliz_desktop_system_stop_entries;

// Windows' System log, through the Event Log API (wevtapi). An ordinary user may read it: no admin, and
// no other program run. The query names only the five entries above, in the stretch asked.
#[cfg(target_os = "windows")]
mod papeliz_desktop_windows_system_log {
    use super::{PapelizDesktopSystemStopEntry, PapelizDesktopSystemStopEventKind};
    use windows::core::{HSTRING, PCWSTR};
    use windows::Win32::Foundation::ERROR_NO_MORE_ITEMS;
    use windows::Win32::System::EventLog::{
        EvtClose, EvtCreateRenderContext, EvtNext, EvtQuery, EvtQueryChannelPath,
        EvtQueryForwardDirection, EvtRender, EvtRenderContextValues, EvtRenderEventValues,
        EvtVarTypeFileTime, EvtVarTypeString, EvtVarTypeUInt16, EvtVarTypeUInt32, EVT_HANDLE,
    };

    // The values read from each entry, in this order.
    const SYSTEM_LOG_RENDERED_VALUE_PATHS: [&str; 4] = [
        "Event/System/Provider/@Name",
        "Event/System/EventID",
        "Event/System/TimeCreated/@SystemTime",
        "Event/EventData/Data[@Name='BugcheckCode']",
    ];
    const SYSTEM_LOG_ENTRIES_READ_AT_ONCE: usize = 16;
    const SYSTEM_LOG_LONGEST_ENTRIES_READ: usize = 200;
    const SYSTEM_LOG_READ_TIMEOUT_MILLISECONDS: u32 = 5_000;
    // FILETIME counts 100-nanosecond steps from 1601; Unix time counts from 1970.
    const FILETIME_STEPS_PER_MILLISECOND: u64 = 10_000;
    const FILETIME_MILLISECONDS_BEFORE_1970: u64 = 11_644_473_600_000;

    // One rendered value, laid out as Windows' EVT_VARIANT: an 8-byte value (or a pointer to it), then
    // its count and type. Declared here so the read needs no more of the windows crate than the API.
    #[repr(C)]
    #[derive(Clone, Copy)]
    struct SystemLogRenderedValue {
        rendered_value_bits: u64,
        rendered_value_count: u32,
        rendered_value_type: u32,
    }

    // An Event Log handle, closed when dropped.
    struct SystemLogHandle(EVT_HANDLE);

    impl Drop for SystemLogHandle {
        fn drop(&mut self) {
            if !self.0.is_invalid() {
                // SAFETY: the handle came from the Event Log API and is closed once.
                let _ = unsafe { EvtClose(self.0) };
            }
        }
    }

    fn system_stop_event_kind(
        provider_name: &str,
        event_id: u16,
    ) -> Option<PapelizDesktopSystemStopEventKind> {
        match (provider_name, event_id) {
            ("Microsoft-Windows-Kernel-Power", 41) => {
                Some(PapelizDesktopSystemStopEventKind::KernelPowerRestartedUncleanly)
            }
            ("EventLog", 6008) => {
                Some(PapelizDesktopSystemStopEventKind::EventLogUnexpectedShutdown)
            }
            ("Microsoft-Windows-WER-SystemErrorReporting", 1001) => {
                Some(PapelizDesktopSystemStopEventKind::BugCheckSystemCrash)
            }
            ("User32", 1074) => Some(PapelizDesktopSystemStopEventKind::User32ShutdownStarted),
            ("Microsoft-Windows-Kernel-General", 13) => {
                Some(PapelizDesktopSystemStopEventKind::KernelGeneralShutDownCleanly)
            }
            _ => None,
        }
    }

    // Times as the log writes its own ("2026-11-25T04:31:02.123Z").
    use crate::papeliz_desktop_device_log::format_papeliz_desktop_utc_time as system_log_query_time;

    fn system_stop_entries_query(from_at: u64, until_at: u64) -> String {
        format!(
            "*[System[(\
             (Provider[@Name='Microsoft-Windows-Kernel-Power'] and EventID=41) or \
             (Provider[@Name='EventLog'] and EventID=6008) or \
             (Provider[@Name='Microsoft-Windows-WER-SystemErrorReporting'] and EventID=1001) or \
             (Provider[@Name='User32'] and EventID=1074) or \
             (Provider[@Name='Microsoft-Windows-Kernel-General'] and EventID=13)\
             ) and TimeCreated[@SystemTime>='{}' and @SystemTime<='{}']]]",
            system_log_query_time(from_at),
            system_log_query_time(until_at)
        )
    }

    fn read_rendered_text(rendered_value: &SystemLogRenderedValue) -> Option<String> {
        if rendered_value.rendered_value_type != EvtVarTypeString.0 as u32
            || rendered_value.rendered_value_bits == 0
        {
            return None;
        }
        // SAFETY: a string value points at a null-terminated wide string inside the render buffer.
        unsafe {
            PCWSTR(rendered_value.rendered_value_bits as *const u16)
                .to_string()
                .ok()
        }
    }

    fn read_one_system_stop_entry(
        render_context: &SystemLogHandle,
        event_handle: &SystemLogHandle,
    ) -> Option<PapelizDesktopSystemStopEntry> {
        let mut render_buffer_bytes_used = 0u32;
        let mut rendered_value_count = 0u32;
        // The first call only measures the buffer; it fails with ERROR_INSUFFICIENT_BUFFER.
        // SAFETY: no buffer is passed, and both counts are written to locals.
        let _ = unsafe {
            EvtRender(
                Some(render_context.0),
                event_handle.0,
                EvtRenderEventValues.0,
                0,
                None,
                &mut render_buffer_bytes_used,
                &mut rendered_value_count,
            )
        };
        if render_buffer_bytes_used == 0 {
            return None;
        }
        // u64 words keep the values 8-byte aligned.
        let mut render_buffer = vec![0u64; (render_buffer_bytes_used as usize).div_ceil(8)];
        // SAFETY: the buffer holds `render_buffer_bytes_used` bytes, as the first call asked.
        unsafe {
            EvtRender(
                Some(render_context.0),
                event_handle.0,
                EvtRenderEventValues.0,
                (render_buffer.len() * 8) as u32,
                Some(render_buffer.as_mut_ptr().cast()),
                &mut render_buffer_bytes_used,
                &mut rendered_value_count,
            )
        }
        .ok()?;
        if (rendered_value_count as usize) < SYSTEM_LOG_RENDERED_VALUE_PATHS.len() {
            return None;
        }
        // SAFETY: Windows wrote `rendered_value_count` values at the start of the aligned buffer.
        let rendered_values = unsafe {
            std::slice::from_raw_parts(
                render_buffer.as_ptr().cast::<SystemLogRenderedValue>(),
                SYSTEM_LOG_RENDERED_VALUE_PATHS.len(),
            )
        };
        let provider_name = read_rendered_text(&rendered_values[0])?;
        if rendered_values[1].rendered_value_type != EvtVarTypeUInt16.0 as u32 {
            return None;
        }
        let event_id = rendered_values[1].rendered_value_bits as u16;
        let system_stop_event_kind = system_stop_event_kind(&provider_name, event_id)?;
        if rendered_values[2].rendered_value_type != EvtVarTypeFileTime.0 as u32 {
            return None;
        }
        let system_stop_recorded_at = (rendered_values[2].rendered_value_bits
            / FILETIME_STEPS_PER_MILLISECOND)
            .checked_sub(FILETIME_MILLISECONDS_BEFORE_1970)?;
        let system_stop_bugcheck_code = (rendered_values[3].rendered_value_type
            == EvtVarTypeUInt32.0 as u32)
            .then_some(rendered_values[3].rendered_value_bits as u32);
        Some(PapelizDesktopSystemStopEntry {
            system_stop_event_kind,
            system_stop_recorded_at,
            system_stop_bugcheck_code,
        })
    }

    // The stop entries logged from `from_at` to `until_at`, oldest first. Read only: ids, times and the
    // bugcheck code, nothing else of an entry.
    pub(crate) fn read_papeliz_desktop_system_stop_entries(
        from_at: u64,
        until_at: u64,
    ) -> Result<Vec<PapelizDesktopSystemStopEntry>, String> {
        let system_log_failure = |system_log_step: &str, windows_error: windows::core::Error| {
            format!(
                "Reading the System log ({system_log_step}): {}",
                windows_error.message()
            )
        };
        let rendered_value_paths: Vec<HSTRING> = SYSTEM_LOG_RENDERED_VALUE_PATHS
            .iter()
            .map(|rendered_value_path| HSTRING::from(*rendered_value_path))
            .collect();
        let rendered_value_path_pointers: Vec<PCWSTR> = rendered_value_paths
            .iter()
            .map(|rendered_value_path| PCWSTR(rendered_value_path.as_ptr()))
            .collect();
        // SAFETY: the value paths outlive the call; the context is closed by its handle's drop.
        let render_context = SystemLogHandle(
            unsafe {
                EvtCreateRenderContext(
                    Some(&rendered_value_path_pointers),
                    EvtRenderContextValues.0,
                )
            }
            .map_err(|windows_error| system_log_failure("render context", windows_error))?,
        );
        let system_log_query_text = HSTRING::from(system_stop_entries_query(from_at, until_at));
        // SAFETY: the channel name and query are null-terminated wide strings that outlive the call.
        let system_log_results = SystemLogHandle(
            unsafe {
                EvtQuery(
                    None,
                    &HSTRING::from("System"),
                    &system_log_query_text,
                    EvtQueryChannelPath.0 | EvtQueryForwardDirection.0,
                )
            }
            .map_err(|windows_error| system_log_failure("query", windows_error))?,
        );
        let mut system_stop_entries = Vec::new();
        let mut system_log_entries_read = 0usize;
        while system_log_entries_read < SYSTEM_LOG_LONGEST_ENTRIES_READ {
            let mut event_handle_values = [0isize; SYSTEM_LOG_ENTRIES_READ_AT_ONCE];
            let mut event_handles_returned = 0u32;
            // SAFETY: Windows writes up to the array's length of handles, each closed below.
            let next_result = unsafe {
                EvtNext(
                    system_log_results.0,
                    &mut event_handle_values,
                    SYSTEM_LOG_READ_TIMEOUT_MILLISECONDS,
                    0,
                    &mut event_handles_returned,
                )
            };
            if let Err(windows_error) = next_result {
                if windows_error.code() == ERROR_NO_MORE_ITEMS.to_hresult() {
                    break;
                }
                return Err(system_log_failure("next entries", windows_error));
            }
            if event_handles_returned == 0 {
                break;
            }
            for event_handle_value in &event_handle_values[..event_handles_returned as usize] {
                let event_handle = SystemLogHandle(EVT_HANDLE(*event_handle_value));
                if let Some(system_stop_entry) =
                    read_one_system_stop_entry(&render_context, &event_handle)
                {
                    system_stop_entries.push(system_stop_entry);
                }
            }
            system_log_entries_read += event_handles_returned as usize;
        }
        system_stop_entries
            .sort_by_key(|system_stop_entry| system_stop_entry.system_stop_recorded_at);
        Ok(system_stop_entries)
    }

    #[cfg(test)]
    mod tests {
        use super::*;

        #[test]
        fn the_query_names_the_five_entries_and_the_stretch_in_the_logs_own_time_format() {
            let system_log_query = system_stop_entries_query(1_786_000_000_000, 1_786_000_360_123);
            assert!(system_log_query
                .contains("Provider[@Name='Microsoft-Windows-Kernel-Power'] and EventID=41"));
            assert!(system_log_query.contains("Provider[@Name='EventLog'] and EventID=6008"));
            assert!(
                system_log_query.contains("@SystemTime>='2026-08-06T07:06:40.000Z'"),
                "{system_log_query}"
            );
            assert!(
                system_log_query.contains("@SystemTime<='2026-08-06T07:12:40.123Z'"),
                "{system_log_query}"
            );
        }

        // Reads this computer's real System log, read only, over the last 120 days, and prints what it
        // found: times, ids and codes only. Run by hand:
        // `cargo test system_log_on_this_computer -- --ignored --nocapture`.
        #[test]
        #[ignore]
        fn system_log_on_this_computer() {
            let now_at = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_millis() as u64;
            let system_stop_entries = read_papeliz_desktop_system_stop_entries(
                now_at - 120 * 24 * 60 * 60 * 1000,
                now_at,
            )
            .expect("the System log reads");
            for system_stop_entry in &system_stop_entries {
                println!(
                    "{} {} bugcheck {:?}",
                    system_log_query_time(system_stop_entry.system_stop_recorded_at),
                    system_stop_entry
                        .system_stop_event_kind
                        .system_stop_event_name(),
                    system_stop_entry.system_stop_bugcheck_code
                );
            }
            println!(
                "computer started at {:?}",
                super::super::read_papeliz_desktop_computer_started_at(now_at)
                    .map(system_log_query_time)
            );
            println!("{} entries", system_stop_entries.len());
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const MINUTE: u64 = 60 * 1000;

    fn stop_entry(
        system_stop_event_kind: PapelizDesktopSystemStopEventKind,
        minutes_after: u64,
        system_stop_bugcheck_code: Option<u32>,
    ) -> PapelizDesktopSystemStopEntry {
        PapelizDesktopSystemStopEntry {
            system_stop_event_kind,
            system_stop_recorded_at: 1_786_000_000_000 + minutes_after * MINUTE,
            system_stop_bugcheck_code,
        }
    }

    use PapelizDesktopSystemStopEventKind::*;
    use PapelizDesktopUncleanStopReason::*;

    #[test]
    fn kernel_power_41_with_bugcheck_0_is_a_power_cut_or_hard_reset() {
        let system_stop_entries = [
            stop_entry(KernelPowerRestartedUncleanly, 10, Some(0)),
            stop_entry(EventLogUnexpectedShutdown, 10, None),
        ];
        let finding = classify_papeliz_desktop_unclean_stop(Some(true), Some(&system_stop_entries));
        assert_eq!(finding.unclean_stop_reason, PowerCutOrHardReset);
        assert_eq!(finding.system_bugcheck_code, Some(0));
    }

    #[test]
    fn a_nonzero_bugcheck_or_a_bugcheck_1001_is_a_system_crash() {
        let crash_entries = [
            stop_entry(KernelPowerRestartedUncleanly, 10, Some(278)),
            stop_entry(BugCheckSystemCrash, 11, None),
        ];
        assert_eq!(
            classify_papeliz_desktop_unclean_stop(Some(true), Some(&crash_entries)),
            PapelizDesktopUncleanStopFinding {
                unclean_stop_reason: SystemCrash,
                system_bugcheck_code: Some(278)
            }
        );
        let bugcheck_only = [
            stop_entry(EventLogUnexpectedShutdown, 10, None),
            stop_entry(BugCheckSystemCrash, 14, None),
        ];
        assert_eq!(
            classify_papeliz_desktop_unclean_stop(Some(true), Some(&bugcheck_only))
                .unclean_stop_reason,
            SystemCrash
        );
    }

    #[test]
    fn eventlog_6008_alone_is_an_unexpected_shutdown() {
        let system_stop_entries = [stop_entry(EventLogUnexpectedShutdown, 10, None)];
        assert_eq!(
            classify_papeliz_desktop_unclean_stop(Some(true), Some(&system_stop_entries))
                .unclean_stop_reason,
            UnexpectedShutdown
        );
    }

    #[test]
    fn a_clean_shutdown_first_means_papeliz_just_didnt_get_to_mark_itself_stopped() {
        let clean_then_later_cut = [
            stop_entry(User32ShutdownStarted, 5, None),
            stop_entry(KernelGeneralShutDownCleanly, 6, None),
            stop_entry(KernelPowerRestartedUncleanly, 300, Some(0)),
        ];
        assert_eq!(
            classify_papeliz_desktop_unclean_stop(Some(true), Some(&clean_then_later_cut))
                .unclean_stop_reason,
            ComputerShutDown
        );
        let started_only = [stop_entry(User32ShutdownStarted, 5, None)];
        assert_eq!(
            classify_papeliz_desktop_unclean_stop(Some(true), Some(&started_only))
                .unclean_stop_reason,
            ComputerShutDown
        );
    }

    #[test]
    fn a_shutdown_that_hung_and_was_reset_is_a_power_cut_or_hard_reset() {
        let system_stop_entries = [
            stop_entry(User32ShutdownStarted, 5, None),
            stop_entry(KernelPowerRestartedUncleanly, 9, Some(0)),
        ];
        assert_eq!(
            classify_papeliz_desktop_unclean_stop(Some(true), Some(&system_stop_entries))
                .unclean_stop_reason,
            PowerCutOrHardReset
        );
    }

    #[test]
    fn with_no_entry_the_computer_either_kept_running_or_the_reason_is_unknown() {
        assert_eq!(
            classify_papeliz_desktop_unclean_stop(Some(false), Some(&[])).unclean_stop_reason,
            PapelizStopped
        );
        assert_eq!(
            classify_papeliz_desktop_unclean_stop(Some(true), Some(&[])).unclean_stop_reason,
            Unknown
        );
        assert_eq!(
            classify_papeliz_desktop_unclean_stop(None, Some(&[])).unclean_stop_reason,
            Unknown
        );
    }

    #[test]
    fn an_unreadable_log_says_unknown_unless_the_computer_kept_running() {
        assert_eq!(
            classify_papeliz_desktop_unclean_stop(Some(true), None).unclean_stop_reason,
            Unknown
        );
        assert_eq!(
            classify_papeliz_desktop_unclean_stop(None, None).unclean_stop_reason,
            Unknown
        );
        assert_eq!(
            classify_papeliz_desktop_unclean_stop(Some(false), None).unclean_stop_reason,
            PapelizStopped
        );
    }

    #[test]
    fn a_later_second_unclean_stop_is_left_out_of_the_first_ones_entries() {
        let system_stop_entries = [
            stop_entry(KernelPowerRestartedUncleanly, 10, Some(0)),
            stop_entry(KernelPowerRestartedUncleanly, 600, Some(209)),
        ];
        assert_eq!(
            classify_papeliz_desktop_unclean_stop(Some(true), Some(&system_stop_entries))
                .unclean_stop_reason,
            PowerCutOrHardReset
        );
    }
}
