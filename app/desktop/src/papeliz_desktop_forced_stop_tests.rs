// A forced stop straight after a save, as Task Manager's End Task or `taskkill /F` makes one. The test starts
// this test binary again as a child process. The child does what Papeliz does at start (its running mark
// written, with no stopped stamp), then saves one note through the flushed whole-file write, over and over. The
// test ends the child while it saves, with nothing in the child let to run, then starts again the way Papeliz
// does. Each round checks:
// - the note is the last save the child finished or the one it was making, whole, never a mix or cut short;
// - a saving file the stop left is kept beside the note under a hidden name, and no later save removes it;
// - the next start finds one unclean stop (Papeliz itself stopped, the computer kept running) and logs it once,
//   however often it's asked.
//
// A test can't cut the power. The flush before the replace is what keeps a save whole through a power cut; the
// test proves the replace itself is whole at any point a process can stop.

use std::io::{BufRead, BufReader};
use std::process::{Child, Command, Stdio};
use std::sync::mpsc;
use std::time::Duration;

use super::*;
use crate::papeliz_desktop_power_safe_saves::create_papeliz_desktop_power_safe_saving_file_path;

const FORCED_STOP_TEST_FOLDER_VARIABLE: &str = "PAPELIZ_DESKTOP_FORCED_STOP_TEST_FOLDER";
const FORCED_STOP_CHILD_TEST_FUNCTION_NAME: &str =
    "save_in_a_loop_until_the_forced_stop_test_ends_this_process";
const FORCED_STOP_ROUND_COUNT: usize = 8;
// Large enough that most of the child's time goes on writing and flushing, so a stop lands inside a save.
const FORCED_STOP_NOTE_BYTE_LENGTH: usize = 1024 * 1024;
const FORCED_STOP_SAVED_NOTE_NAME: &str = "Plan.md";
const FORCED_STOP_TEST_APP_VERSION: &str = "1.0.0-forced-stop-test";
const FORCED_STOP_CHILD_FIRST_SAVE_WAIT: Duration = Duration::from_secs(60);

// Save number `save_number` of the note: the number on its first line, then lines that carry it too, to the same
// length every time, so a mix of two saves or a save cut short never reads back as a whole one.
fn forced_stop_note_bytes(save_number: u64) -> Vec<u8> {
    let mut forced_stop_note_bytes = format!("save {save_number:012}\n").into_bytes();
    let forced_stop_note_line = format!("a line of save {save_number:012}\n");
    while forced_stop_note_bytes.len() < FORCED_STOP_NOTE_BYTE_LENGTH {
        forced_stop_note_bytes.extend_from_slice(forced_stop_note_line.as_bytes());
    }
    forced_stop_note_bytes.truncate(FORCED_STOP_NOTE_BYTE_LENGTH);
    forced_stop_note_bytes
}

fn read_forced_stop_note_save_number(forced_stop_note_bytes: &[u8]) -> Option<u64> {
    let first_note_line = forced_stop_note_bytes
        .split(|note_byte| *note_byte == b'\n')
        .next()?;
    std::str::from_utf8(first_note_line)
        .ok()?
        .strip_prefix("save ")?
        .parse()
        .ok()
}

// The child's half: it runs only when the test below starts it, with its folder named in the environment.
#[test]
#[ignore = "the forced-stop test's child process, started by that test"]
fn save_in_a_loop_until_the_forced_stop_test_ends_this_process() {
    let Some(forced_stop_folder) =
        std::env::var_os(FORCED_STOP_TEST_FOLDER_VARIABLE).map(PathBuf::from)
    else {
        return;
    };
    // What Papeliz does at start: the previous mark read, then this run's mark written with no stopped stamp.
    let _child_running_mark_state = begin_papeliz_desktop_running_mark(
        &forced_stop_folder,
        FORCED_STOP_TEST_APP_VERSION.to_string(),
    );
    let saved_note_path = forced_stop_folder.join(FORCED_STOP_SAVED_NOTE_NAME);
    let mut save_number = std::fs::read(&saved_note_path)
        .ok()
        .and_then(|saved_note_bytes| read_forced_stop_note_save_number(&saved_note_bytes))
        .unwrap_or(0);
    loop {
        save_number += 1;
        write_papeliz_desktop_file_whole_flushed(
            &saved_note_path,
            &forced_stop_note_bytes(save_number),
        )
        .expect("the child's save goes through");
        println!("saved {save_number}");
    }
}

// The child, ended when the test is done with it or fails first, so no child goes on saving.
struct ForcedStopChildProcess {
    forced_stop_child: Child,
    // The numbers of the saves the child finished, as it says them.
    finished_save_numbers: mpsc::Receiver<u64>,
    child_output_reader: Option<std::thread::JoinHandle<()>>,
}

impl ForcedStopChildProcess {
    fn start(forced_stop_folder: &Path) -> Self {
        let child_test_name = format!(
            "{}::{FORCED_STOP_CHILD_TEST_FUNCTION_NAME}",
            module_path!()
                .split_once("::")
                .map(|(_crate_name, module_path_in_crate)| module_path_in_crate)
                .unwrap_or(module_path!())
        );
        let mut forced_stop_child =
            Command::new(std::env::current_exe().expect("this test binary's path"))
                .args([
                    child_test_name.as_str(),
                    "--exact",
                    "--ignored",
                    "--nocapture",
                    "--test-threads=1",
                ])
                .env(FORCED_STOP_TEST_FOLDER_VARIABLE, forced_stop_folder)
                .stdout(Stdio::piped())
                .stderr(Stdio::inherit())
                .spawn()
                .expect("the child process starts");
        let child_output = forced_stop_child.stdout.take().expect("the child's output");
        let (finished_save_number_sender, finished_save_numbers) = mpsc::channel();
        let child_output_reader = std::thread::spawn(move || {
            for child_output_line in BufReader::new(child_output).lines().map_while(Result::ok) {
                if let Some(finished_save_number) = child_output_line
                    .strip_prefix("saved ")
                    .and_then(|save_number_words| save_number_words.trim().parse::<u64>().ok())
                {
                    let _ = finished_save_number_sender.send(finished_save_number);
                }
            }
        });
        Self {
            forced_stop_child,
            finished_save_numbers,
            child_output_reader: Some(child_output_reader),
        }
    }

    // Ends the child as `taskkill /F` does (TerminateProcess), and gives the last save it said it finished.
    fn end_now(&mut self, first_finished_save_number: u64) -> u64 {
        assert!(
            self.forced_stop_child
                .try_wait()
                .expect("the child's state")
                .is_none(),
            "the child was still saving when it was ended"
        );
        self.forced_stop_child.kill().expect("the child is ended");
        self.forced_stop_child.wait().expect("the child's end");
        if let Some(child_output_reader) = self.child_output_reader.take() {
            child_output_reader
                .join()
                .expect("the child's output is read to its end");
        }
        self.finished_save_numbers
            .try_iter()
            .last()
            .unwrap_or(first_finished_save_number)
    }
}

impl Drop for ForcedStopChildProcess {
    fn drop(&mut self) {
        let _ = self.forced_stop_child.kill();
        let _ = self.forced_stop_child.wait();
    }
}

// The note's saving files in the folder, by the start every saving file of the note carries.
fn list_forced_stop_note_saving_files(
    forced_stop_folder: &Path,
    saved_note_path: &Path,
) -> Vec<PathBuf> {
    let note_saving_file_name_start: String =
        create_papeliz_desktop_power_safe_saving_file_path(saved_note_path)
            .file_name()
            .map(|saving_file_name| {
                saving_file_name
                    .to_string_lossy()
                    .chars()
                    .take(10)
                    .collect()
            })
            .unwrap_or_default();
    let mut note_saving_file_paths: Vec<PathBuf> = std::fs::read_dir(forced_stop_folder)
        .expect("the test's folder is listed")
        .map_while(Result::ok)
        .map(|folder_entry| folder_entry.path())
        .filter(|folder_entry_path| {
            folder_entry_path
                .file_name()
                .map(|entry_name| entry_name.to_string_lossy())
                .is_some_and(|entry_name| {
                    entry_name.starts_with(&note_saving_file_name_start)
                        && entry_name.ends_with(".papeliz-saving")
                })
        })
        .collect();
    note_saving_file_paths.sort();
    note_saving_file_paths
}

fn count_forced_stop_unclean_stop_log_lines(forced_stop_folder: &Path) -> usize {
    std::fs::read_to_string(forced_stop_folder.join("papeliz-device-log.txt"))
        .unwrap_or_default()
        .lines()
        .filter(|device_log_line| device_log_line.split(' ').nth(1) == Some("unclean-stop"))
        .count()
}

// How long the test lets the child save before it ends it: a few milliseconds that differ from round to round, so
// the stop lands at different points in a save.
fn forced_stop_wait_milliseconds(forced_stop_round: usize) -> u64 {
    let run_nanoseconds = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|since_1970| since_1970.subsec_nanos())
        .unwrap_or(0);
    u64::from(run_nanoseconds % 23) + (forced_stop_round as u64 * 7) % 31
}

#[test]
fn a_forced_stop_during_a_save_leaves_the_note_whole_and_the_next_start_finds_it_once() {
    let run_nanoseconds = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap()
        .as_nanos();
    // Under the build's own target folder, a folder of its own for each run; made here and never deleted here.
    let forced_stop_folder = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("target")
        .join("papeliz-desktop-forced-stop-tests")
        .join(format!("run-{run_nanoseconds}"));
    std::fs::create_dir_all(&forced_stop_folder).expect("the test's folder could be made");
    let saved_note_path = forced_stop_folder.join(FORCED_STOP_SAVED_NOTE_NAME);
    let device_log = PapelizDesktopDeviceLog::new(forced_stop_folder.clone());
    let mut kept_saving_file_paths: Vec<PathBuf> = Vec::new();
    let mut rounds_ended_inside_a_save = 0;

    for forced_stop_round in 1..=FORCED_STOP_ROUND_COUNT {
        let mut forced_stop_child = ForcedStopChildProcess::start(&forced_stop_folder);
        let first_finished_save_number = forced_stop_child
            .finished_save_numbers
            .recv_timeout(FORCED_STOP_CHILD_FIRST_SAVE_WAIT)
            .unwrap_or_else(|_| panic!("round {forced_stop_round}: the child finished a save"));
        std::thread::sleep(Duration::from_millis(forced_stop_wait_milliseconds(
            forced_stop_round,
        )));
        let last_finished_save_number = forced_stop_child.end_now(first_finished_save_number);

        // The note: the last save the child finished, or the one it was making if its replace went through.
        let saved_note_bytes = std::fs::read(&saved_note_path).expect("the note is there");
        let note_save_number =
            read_forced_stop_note_save_number(&saved_note_bytes).unwrap_or_else(|| {
                panic!("round {forced_stop_round}: the note starts with its save's number")
            });
        assert!(
            note_save_number == last_finished_save_number || note_save_number == last_finished_save_number + 1,
            "round {forced_stop_round}: the note is save {note_save_number}, after the child finished save {last_finished_save_number}"
        );
        assert!(
            saved_note_bytes == forced_stop_note_bytes(note_save_number),
            "round {forced_stop_round}: save {note_save_number} is whole"
        );

        // A saving file the stop left: kept, hidden, and still there after every later round's saves.
        let note_saving_file_paths =
            list_forced_stop_note_saving_files(&forced_stop_folder, &saved_note_path);
        for kept_saving_file_path in &kept_saving_file_paths {
            assert!(
                note_saving_file_paths.contains(kept_saving_file_path),
                "round {forced_stop_round}: {} is kept",
                kept_saving_file_path.display()
            );
        }
        let new_saving_file_paths: Vec<PathBuf> = note_saving_file_paths
            .into_iter()
            .filter(|saving_file_path| !kept_saving_file_paths.contains(saving_file_path))
            .collect();
        assert!(
            new_saving_file_paths.len() <= 1,
            "round {forced_stop_round}: one save at a time leaves one saving file at most"
        );
        for new_saving_file_path in &new_saving_file_paths {
            let saving_file_name = new_saving_file_path
                .file_name()
                .unwrap()
                .to_string_lossy()
                .into_owned();
            // A dot first and the suffix the vault's listing leaves out (papelizDesktopSavingFileSuffix in the web app).
            assert!(
                saving_file_name.starts_with('.') && saving_file_name.ends_with(".papeliz-saving"),
                "{saving_file_name}"
            );
            assert_eq!(saving_file_name.len(), 37, "{saving_file_name}");
            assert_eq!(new_saving_file_path.parent(), saved_note_path.parent());
        }
        if !new_saving_file_paths.is_empty() {
            rounds_ended_inside_a_save += 1;
        }
        kept_saving_file_paths.extend(new_saving_file_paths);

        // The next start, as Papeliz makes it: the child's mark has no stopped stamp, so one unclean stop is found.
        // The start's own thread and a window both ask; the log has one line for it.
        let next_start = begin_papeliz_desktop_running_mark(
            &forced_stop_folder,
            FORCED_STOP_TEST_APP_VERSION.to_string(),
        );
        let first_previous_run_stop = next_start.read_previous_run_stop(&device_log).clone();
        let second_previous_run_stop = next_start.read_previous_run_stop(&device_log).clone();
        assert_eq!(first_previous_run_stop, second_previous_run_stop);
        assert_eq!(
            first_previous_run_stop.previous_run_stop_kind,
            PapelizDesktopPreviousRunStopKind::Unclean
        );
        let unclean_stop = first_previous_run_stop
            .unclean_stop
            .expect("an unclean stop");
        assert_eq!(unclean_stop.is_computer_restarted_since, Some(false));
        assert_eq!(
            unclean_stop.unclean_stop_reason,
            PapelizDesktopUncleanStopReason::PapelizStopped
        );
        assert_eq!(
            count_forced_stop_unclean_stop_log_lines(&forced_stop_folder),
            forced_stop_round,
            "round {forced_stop_round}: one line for each stop"
        );
    }
    assert!(
        rounds_ended_inside_a_save >= 1,
        "at least one round ended the child inside a save, leaving its saving file"
    );

    // A clean exit after all that: the next start finds it clean and logs nothing more.
    let clean_run = begin_papeliz_desktop_running_mark(
        &forced_stop_folder,
        FORCED_STOP_TEST_APP_VERSION.to_string(),
    );
    clean_run.stamp_stopped_cleanly();
    let start_after_clean_exit = begin_papeliz_desktop_running_mark(
        &forced_stop_folder,
        FORCED_STOP_TEST_APP_VERSION.to_string(),
    );
    assert_eq!(
        start_after_clean_exit
            .read_previous_run_stop(&device_log)
            .previous_run_stop_kind,
        PapelizDesktopPreviousRunStopKind::Clean
    );
    assert_eq!(
        count_forced_stop_unclean_stop_log_lines(&forced_stop_folder),
        FORCED_STOP_ROUND_COUNT
    );
    for kept_saving_file_path in &kept_saving_file_paths {
        assert!(
            kept_saving_file_path.exists(),
            "{} is kept",
            kept_saving_file_path.display()
        );
    }
}
