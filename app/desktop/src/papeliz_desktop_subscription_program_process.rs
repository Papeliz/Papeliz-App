// The subscription runner's process side: finding a known program, checking the runner's own folder,
// running a program command, and starting and stopping a program over stdin and stdout.
// - Programs are found on the PATH, the way the person's own terminal finds them, or at a location
//   picked in the runner's own file dialog. Nothing else is ever started.
// - Every program starts in the runner's own empty folder, which must sit outside any Git repository
//   with no instruction file (AGENTS.md, CLAUDE.md) in it or any folder above it.
// - On Windows each program runs inside its own job object, so stopping it ends the whole process tree
//   (a `.cmd` wrapper otherwise leaves the program itself running), and closing Papeliz ends it too.
// - stdin and stdout only: no port. The program's stderr is read and dropped, never logged.

use std::collections::HashSet;
use std::ffi::OsString;
use std::io::{BufRead, BufReader, Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::mpsc::Sender;
use std::time::{Duration, Instant};

use crate::papeliz_desktop_subscription_driver_contract::PapelizSubscriptionProgramCommandOutput;

// The file endings a known program may have. On Windows, `.cmd` and `.bat` are wrappers that Rust runs
// through cmd.exe with its own batch-safe quoting.
#[cfg(windows)]
const PAPELIZ_SUBSCRIPTION_PROGRAM_FILE_EXTENSIONS: [&str; 3] = ["exe", "cmd", "bat"];

// The instruction files a program could load from its folder or a folder above it.
const PAPELIZ_SUBSCRIPTION_FOLDER_INSTRUCTION_FILE_NAMES: [&str; 3] =
    ["AGENTS.md", "AGENTS.override.md", "CLAUDE.md"];

// A program command's output is read up to this size; the rest is dropped.
const PAPELIZ_SUBSCRIPTION_PROGRAM_COMMAND_OUTPUT_BYTE_LIMIT: u64 = 1024 * 1024;
// One stdout line from a running subscription program is capped at 16 MiB so an endless or
// malformed line cannot exhaust desktop memory.
pub const PAPELIZ_SUBSCRIPTION_PROGRAM_STDOUT_LINE_MAXIMUM_BYTE_COUNT: u64 = 16 * 1024 * 1024;

// What the stdout reader thread reports for one started subscription program.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum PapelizSubscriptionProgramOutputEvent {
    LineReceived(String),
    ReadFailed(String),
    StreamEnded,
}

#[cfg(windows)]
const PAPELIZ_SUBSCRIPTION_CREATE_NO_WINDOW_FLAG: u32 = 0x0800_0000;

// Whether a file is the known program itself: its name without the ending matches, and on Windows the
// ending is one a program has.
pub fn is_papeliz_subscription_program_file(
    candidate_program_file_path: &Path,
    program_file_stem: &str,
) -> bool {
    let candidate_file_stem_matches = candidate_program_file_path
        .file_stem()
        .and_then(|candidate_file_stem| candidate_file_stem.to_str())
        .is_some_and(|candidate_file_stem| {
            candidate_file_stem.eq_ignore_ascii_case(program_file_stem)
        });
    if !candidate_file_stem_matches || !candidate_program_file_path.is_file() {
        return false;
    }
    #[cfg(windows)]
    {
        candidate_program_file_path
            .extension()
            .and_then(|candidate_file_extension| candidate_file_extension.to_str())
            .is_some_and(|candidate_file_extension| {
                PAPELIZ_SUBSCRIPTION_PROGRAM_FILE_EXTENSIONS
                    .iter()
                    .any(|program_file_extension| {
                        candidate_file_extension.eq_ignore_ascii_case(program_file_extension)
                    })
            })
    }
    #[cfg(not(windows))]
    {
        use std::os::unix::fs::PermissionsExt;
        candidate_program_file_path.extension().is_none()
            && std::fs::metadata(candidate_program_file_path).is_ok_and(|program_file_metadata| {
                program_file_metadata.permissions().mode() & 0o111 != 0
            })
    }
}

// The PATH saved in the person's Windows settings, for the machine and then the person, with its
// %VARIABLES% expanded. A program installed after Papeliz started is found here, since Papeliz's own
// PATH is the one it started with.
#[cfg(windows)]
fn read_saved_windows_path_folder_paths() -> Vec<PathBuf> {
    use windows::core::{w, PCWSTR};
    use windows::Win32::Foundation::ERROR_SUCCESS;
    use windows::Win32::System::Environment::ExpandEnvironmentStringsW;
    use windows::Win32::System::Registry::{
        RegGetValueW, HKEY, HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE, RRF_NOEXPAND,
        RRF_RT_REG_EXPAND_SZ, RRF_RT_REG_SZ,
    };

    fn read_saved_path_value(
        registry_root_key: HKEY,
        registry_subkey_name: PCWSTR,
    ) -> Option<String> {
        let registry_value_flags = RRF_RT_REG_SZ | RRF_RT_REG_EXPAND_SZ | RRF_NOEXPAND;
        let mut saved_path_byte_count: u32 = 0;
        let size_answer = unsafe {
            RegGetValueW(
                registry_root_key,
                registry_subkey_name,
                w!("Path"),
                registry_value_flags,
                None,
                None,
                Some(&mut saved_path_byte_count),
            )
        };
        if size_answer != ERROR_SUCCESS || saved_path_byte_count == 0 {
            return None;
        }
        let mut saved_path_wide_text = vec![0u16; (saved_path_byte_count as usize).div_ceil(2) + 1];
        let mut saved_path_buffer_byte_count = (saved_path_wide_text.len() * 2) as u32;
        let read_answer = unsafe {
            RegGetValueW(
                registry_root_key,
                registry_subkey_name,
                w!("Path"),
                registry_value_flags,
                None,
                Some(saved_path_wide_text.as_mut_ptr().cast()),
                Some(&mut saved_path_buffer_byte_count),
            )
        };
        if read_answer != ERROR_SUCCESS {
            return None;
        }
        let saved_path_text_length = saved_path_wide_text
            .iter()
            .position(|wide_character| *wide_character == 0)
            .unwrap_or(saved_path_wide_text.len());
        saved_path_wide_text.truncate(saved_path_text_length);
        saved_path_wide_text.push(0);
        let expanded_length =
            unsafe { ExpandEnvironmentStringsW(PCWSTR(saved_path_wide_text.as_ptr()), None) };
        if expanded_length == 0 {
            return Some(String::from_utf16_lossy(
                &saved_path_wide_text[..saved_path_text_length],
            ));
        }
        let mut expanded_path_wide_text = vec![0u16; expanded_length as usize];
        let written_length = unsafe {
            ExpandEnvironmentStringsW(
                PCWSTR(saved_path_wide_text.as_ptr()),
                Some(&mut expanded_path_wide_text),
            )
        };
        if written_length == 0 || written_length > expanded_length {
            return None;
        }
        let expanded_text_length = expanded_path_wide_text
            .iter()
            .position(|wide_character| *wide_character == 0)
            .unwrap_or(expanded_path_wide_text.len());
        Some(String::from_utf16_lossy(
            &expanded_path_wide_text[..expanded_text_length],
        ))
    }

    [
        (
            HKEY_LOCAL_MACHINE,
            w!("SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment"),
        ),
        (HKEY_CURRENT_USER, w!("Environment")),
    ]
    .into_iter()
    .filter_map(|(registry_root_key, registry_subkey_name)| {
        read_saved_path_value(registry_root_key, registry_subkey_name)
    })
    .flat_map(|saved_path_text| std::env::split_paths(&saved_path_text).collect::<Vec<PathBuf>>())
    .collect()
}

#[cfg(not(windows))]
fn read_saved_windows_path_folder_paths() -> Vec<PathBuf> {
    Vec::new()
}

// The folders to look for programs in: Papeliz's own PATH first, then any folder from the saved PATH
// it doesn't have yet. The same list becomes each program's PATH, so a wrapper finds what it needs.
pub fn papeliz_subscription_program_search_folder_paths() -> Vec<PathBuf> {
    let mut program_search_folder_paths: Vec<PathBuf> = std::env::var_os("PATH")
        .map(|process_path_text| std::env::split_paths(&process_path_text).collect())
        .unwrap_or_default();
    let mut known_folder_keys: HashSet<String> = program_search_folder_paths
        .iter()
        .map(|folder_path| papeliz_subscription_path_key(folder_path))
        .collect();
    for saved_path_folder_path in read_saved_windows_path_folder_paths() {
        if known_folder_keys.insert(papeliz_subscription_path_key(&saved_path_folder_path)) {
            program_search_folder_paths.push(saved_path_folder_path);
        }
    }
    program_search_folder_paths.retain(|folder_path| !folder_path.as_os_str().is_empty());
    program_search_folder_paths
}

// A path as compared on this system: Windows paths ignore letter case and a trailing separator.
pub fn papeliz_subscription_path_key(compared_path: &Path) -> String {
    let compared_path_text = compared_path.to_string_lossy().to_string();
    if cfg!(windows) {
        compared_path_text
            .replace('/', "\\")
            .trim_end_matches('\\')
            .to_lowercase()
    } else {
        compared_path_text.trim_end_matches('/').to_string()
    }
}

pub fn papeliz_subscription_program_path_environment_value(
    program_search_folder_paths: &[PathBuf],
) -> Option<OsString> {
    std::env::join_paths(program_search_folder_paths).ok()
}

// The first matching file, folder by folder, the way a terminal finds a command: on Windows, within a
// folder, `.exe` before `.cmd` before `.bat`.
pub fn find_papeliz_subscription_program_in_folders(
    program_search_folder_paths: &[PathBuf],
    program_file_stem: &str,
) -> Option<PathBuf> {
    for program_search_folder_path in program_search_folder_paths {
        #[cfg(windows)]
        let candidate_program_file_paths: Vec<PathBuf> =
            PAPELIZ_SUBSCRIPTION_PROGRAM_FILE_EXTENSIONS
                .iter()
                .map(|program_file_extension| {
                    program_search_folder_path
                        .join(format!("{program_file_stem}.{program_file_extension}"))
                })
                .collect();
        #[cfg(not(windows))]
        let candidate_program_file_paths: Vec<PathBuf> =
            vec![program_search_folder_path.join(program_file_stem)];
        if let Some(found_program_file_path) =
            candidate_program_file_paths
                .into_iter()
                .find(|candidate_program_file_path| {
                    is_papeliz_subscription_program_file(
                        candidate_program_file_path,
                        program_file_stem,
                    )
                })
        {
            return Some(found_program_file_path);
        }
    }
    None
}

// Makes the runner's own folder for a program if needed, then checks it: empty, outside any Git
// repository, and with no instruction file in it or any folder above it. Papeliz never empties it: a
// program must find it empty, or it doesn't start.
pub fn prepare_papeliz_subscription_runner_folder(
    runner_working_folder_path: &Path,
    subscription_program_name: &str,
) -> Result<(), String> {
    std::fs::create_dir_all(runner_working_folder_path).map_err(|folder_error| {
        format!(
            "Papeliz couldn't make its own folder for {subscription_program_name}: {folder_error}."
        )
    })?;
    let resolved_runner_working_folder_path = std::fs::canonicalize(runner_working_folder_path)
        .map_err(|folder_error| format!("Papeliz couldn't open its own folder for {subscription_program_name}: {folder_error}."))?;
    let has_folder_entries = std::fs::read_dir(&resolved_runner_working_folder_path)
        .map_err(|folder_error| format!("Papeliz couldn't open its own folder for {subscription_program_name}: {folder_error}."))?
        .next()
        .is_some();
    if has_folder_entries {
        return Err(format!(
            "Papeliz starts {subscription_program_name} only in its own empty folder, and something is in it now: {}. Move what's there somewhere else, then try again.",
            runner_working_folder_path.display()
        ));
    }
    for runner_folder_or_parent_path in resolved_runner_working_folder_path.ancestors() {
        if runner_folder_or_parent_path.join(".git").exists() {
            return Err(format!(
                "Papeliz's own folder for {subscription_program_name} is inside a Git repository, so {subscription_program_name} could read that project's files. Papeliz didn't start it."
            ));
        }
        if PAPELIZ_SUBSCRIPTION_FOLDER_INSTRUCTION_FILE_NAMES
            .iter()
            .any(|instruction_file_name| {
                runner_folder_or_parent_path
                    .join(instruction_file_name)
                    .exists()
            })
        {
            return Err(format!(
                "A folder above Papeliz's own folder for {subscription_program_name} has an instruction file (AGENTS.md or CLAUDE.md) that {subscription_program_name} would read. Papeliz didn't start it."
            ));
        }
    }
    Ok(())
}

// A job object that holds one program and everything it starts. Closing it ends them all.
#[cfg(windows)]
struct PapelizSubscriptionProcessTreeJob(windows::Win32::Foundation::HANDLE);

// The job handle is used from one thread at a time, behind the process that owns it.
#[cfg(windows)]
unsafe impl Send for PapelizSubscriptionProcessTreeJob {}

#[cfg(windows)]
impl PapelizSubscriptionProcessTreeJob {
    fn create_kill_on_close_job() -> Result<Self, String> {
        use windows::Win32::System::JobObjects::{
            CreateJobObjectW, JobObjectExtendedLimitInformation, SetInformationJobObject,
            JOBOBJECT_EXTENDED_LIMIT_INFORMATION, JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
        };

        let process_tree_job_handle =
            unsafe { CreateJobObjectW(None, windows::core::PCWSTR::null()) }.map_err(|_| {
                "Papeliz couldn't create a Windows process-tree job object for the program."
                    .to_string()
            })?;
        let process_tree_job = PapelizSubscriptionProcessTreeJob(process_tree_job_handle);
        let mut process_tree_job_limits = JOBOBJECT_EXTENDED_LIMIT_INFORMATION::default();
        process_tree_job_limits.BasicLimitInformation.LimitFlags =
            JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
        unsafe {
            SetInformationJobObject(
                process_tree_job.0,
                JobObjectExtendedLimitInformation,
                (&process_tree_job_limits as *const JOBOBJECT_EXTENDED_LIMIT_INFORMATION).cast(),
                std::mem::size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32,
            )
        }
        .map_err(|_| {
            "Papeliz couldn't configure the Windows process-tree job object for the program."
                .to_string()
        })?;
        Ok(process_tree_job)
    }

    fn assign_process_handle(
        &self,
        process_handle: windows::Win32::Foundation::HANDLE,
    ) -> Result<(), String> {
        use windows::Win32::System::JobObjects::AssignProcessToJobObject;

        unsafe { AssignProcessToJobObject(self.0, process_handle) }.map_err(|_| {
            "Papeliz couldn't attach the program to its Windows process-tree job object."
                .to_string()
        })
    }

    fn hold_program_process(program_child: &Child) -> Result<Self, String> {
        use std::os::windows::io::AsRawHandle;
        use windows::Win32::Foundation::HANDLE;

        let process_tree_job = Self::create_kill_on_close_job()?;
        process_tree_job.assign_process_handle(HANDLE(program_child.as_raw_handle()))?;
        Ok(process_tree_job)
    }

    fn end_process_tree(&self) {
        let _ = unsafe { windows::Win32::System::JobObjects::TerminateJobObject(self.0, 1) };
    }
}

#[cfg(windows)]
impl Drop for PapelizSubscriptionProcessTreeJob {
    fn drop(&mut self) {
        let _ = unsafe { windows::Win32::Foundation::CloseHandle(self.0) };
    }
}

// Attaches a newly spawned process to a Windows Job Object; if job setup fails, immediately kills
// and reaps the child so wrapper processes cannot be orphaned.
#[cfg(windows)]
fn hold_spawned_program_in_job_or_kill(
    program_child: &mut Child,
    hold_program_process: impl FnOnce(&Child) -> Result<PapelizSubscriptionProcessTreeJob, String>,
) -> Result<PapelizSubscriptionProcessTreeJob, String> {
    match hold_program_process(program_child) {
        Ok(process_tree_job) => Ok(process_tree_job),
        Err(job_setup_error) => {
            let _ = program_child.kill();
            let _ = program_child.wait();
            Err(job_setup_error)
        }
    }
}

// Reads one UTF-8 line without its `\n` or `\r\n` ending, rejecting any line longer than
// `line_maximum_byte_count` without allocating beyond the cap.
pub fn read_papeliz_subscription_program_stdout_line_with_limit(
    program_stdout_reader: &mut impl BufRead,
    line_maximum_byte_count: u64,
) -> Result<Option<String>, String> {
    let mut line_bytes = Vec::new();
    let read_byte_count = program_stdout_reader
        .by_ref()
        .take(line_maximum_byte_count.saturating_add(2))
        .read_until(b'\n', &mut line_bytes)
        .map_err(|_| "Couldn't read the program's output.".to_string())?;
    if read_byte_count == 0 {
        return Ok(None);
    }
    if line_bytes.last() == Some(&b'\n') {
        line_bytes.pop();
        if line_bytes.last() == Some(&b'\r') {
            line_bytes.pop();
        }
    }
    if line_bytes.len() as u64 > line_maximum_byte_count {
        return Err(
            "The program printed a single output line longer than Papeliz's output limit."
                .to_string(),
        );
    }
    String::from_utf8(line_bytes)
        .map(Some)
        .map_err(|_| "The program printed output that wasn't valid UTF-8.".to_string())
}

fn forward_papeliz_subscription_program_stdout_with_limit(
    mut program_stdout_reader: impl BufRead,
    program_output_sender: Sender<PapelizSubscriptionProgramOutputEvent>,
    line_maximum_byte_count: u64,
) {
    loop {
        match read_papeliz_subscription_program_stdout_line_with_limit(
            &mut program_stdout_reader,
            line_maximum_byte_count,
        ) {
            Ok(Some(program_output_line)) => {
                if program_output_sender
                    .send(PapelizSubscriptionProgramOutputEvent::LineReceived(
                        program_output_line,
                    ))
                    .is_err()
                {
                    return;
                }
            }
            Ok(None) => {
                let _ =
                    program_output_sender.send(PapelizSubscriptionProgramOutputEvent::StreamEnded);
                return;
            }
            Err(output_read_error) => {
                let _ = program_output_sender.send(
                    PapelizSubscriptionProgramOutputEvent::ReadFailed(output_read_error),
                );
                return;
            }
        }
    }
}

// One started program: its process, its job, and its stdin while open.
pub struct PapelizSubscriptionProgramProcess {
    program_child: Child,
    program_stdin: Option<ChildStdin>,
    #[cfg(windows)]
    process_tree_job: PapelizSubscriptionProcessTreeJob,
}

fn build_papeliz_subscription_program_command(
    program_file_path: &Path,
    program_arguments: &[String],
    program_environment_additions: &[(String, String)],
    runner_working_folder_path: &Path,
) -> Command {
    let mut program_command = Command::new(program_file_path);
    program_command
        .args(program_arguments)
        .current_dir(runner_working_folder_path);
    if let Some(program_path_environment_value) =
        papeliz_subscription_program_path_environment_value(
            &papeliz_subscription_program_search_folder_paths(),
        )
    {
        program_command.env("PATH", program_path_environment_value);
    }
    for (environment_variable_name, environment_variable_value) in program_environment_additions {
        program_command.env(environment_variable_name, environment_variable_value);
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        program_command.creation_flags(PAPELIZ_SUBSCRIPTION_CREATE_NO_WINDOW_FLAG);
    }
    program_command
}

impl PapelizSubscriptionProgramProcess {
    // Starts the program with stdin and stdout as pipes. Each bounded line it prints goes to
    // `program_output_sender`, followed by StreamEnded (or ReadFailed if a line exceeds the
    // output cap or is unreadable).
    pub fn start_papeliz_subscription_program(
        program_file_path: &Path,
        program_arguments: &[String],
        program_environment_additions: &[(String, String)],
        runner_working_folder_path: &Path,
        program_output_sender: Sender<PapelizSubscriptionProgramOutputEvent>,
    ) -> Result<Self, String> {
        let mut program_command = build_papeliz_subscription_program_command(
            program_file_path,
            program_arguments,
            program_environment_additions,
            runner_working_folder_path,
        );
        program_command
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        let mut program_child = program_command
            .spawn()
            .map_err(|start_error| start_error.to_string())?;
        #[cfg(windows)]
        let process_tree_job = hold_spawned_program_in_job_or_kill(
            &mut program_child,
            PapelizSubscriptionProcessTreeJob::hold_program_process,
        )?;

        let program_stdin = program_child.stdin.take();
        if let Some(program_stdout) = program_child.stdout.take() {
            std::thread::spawn(move || {
                forward_papeliz_subscription_program_stdout_with_limit(
                    BufReader::new(program_stdout),
                    program_output_sender,
                    PAPELIZ_SUBSCRIPTION_PROGRAM_STDOUT_LINE_MAXIMUM_BYTE_COUNT,
                );
            });
        }
        // stderr is drained so the program never blocks on it, and dropped unread.
        if let Some(mut program_stderr) = program_child.stderr.take() {
            std::thread::spawn(move || {
                let _ = std::io::copy(&mut program_stderr, &mut std::io::sink());
            });
        }
        Ok(PapelizSubscriptionProgramProcess {
            program_child,
            program_stdin,
            #[cfg(windows)]
            process_tree_job,
        })
    }

    pub fn write_program_line(&mut self, program_input_line: &str) -> Result<(), String> {
        let program_stdin = self
            .program_stdin
            .as_mut()
            .ok_or_else(|| "The program's input is closed.".to_string())?;
        program_stdin
            .write_all(program_input_line.as_bytes())
            .and_then(|()| program_stdin.write_all(b"\n"))
            .and_then(|()| program_stdin.flush())
            .map_err(|write_error| write_error.to_string())
    }

    pub fn close_program_stdin(&mut self) {
        self.program_stdin = None;
    }

    // The exit code once the program has ended, waiting at most `exit_wait_limit`. Outer None: still running.
    pub fn wait_for_program_exit(&mut self, exit_wait_limit: Duration) -> Option<Option<i32>> {
        let exit_wait_started_at = Instant::now();
        loop {
            match self.program_child.try_wait() {
                Ok(Some(program_exit_status)) => return Some(program_exit_status.code()),
                Ok(None) if exit_wait_started_at.elapsed() < exit_wait_limit => {
                    std::thread::sleep(Duration::from_millis(25))
                }
                Ok(None) => return None,
                Err(_) => return Some(None),
            }
        }
    }

    // Ends the program and everything it started.
    pub fn end_program_process_tree(&mut self) {
        self.program_stdin = None;
        #[cfg(windows)]
        self.process_tree_job.end_process_tree();
        let _ = self.program_child.kill();
        let _ = self.program_child.wait();
    }

    // Closes stdin, gives the program a moment to end by itself, then ends its whole tree. The exit code
    // when it ended by itself.
    pub fn stop_papeliz_subscription_program(&mut self, exit_wait_limit: Duration) -> Option<i32> {
        self.close_program_stdin();
        let program_exit_code = self.wait_for_program_exit(exit_wait_limit);
        // Even when the program ended by itself, anything it left running in its job ends now.
        self.end_program_process_tree();
        program_exit_code.flatten()
    }
}

impl Drop for PapelizSubscriptionProgramProcess {
    fn drop(&mut self) {
        if matches!(self.program_child.try_wait(), Ok(None)) {
            self.end_program_process_tree();
        }
    }
}

// Runs a short program command (a version, a sign-in status, a list) in the runner's folder, with no
// input, and reads what it prints. Ends the whole tree if it takes longer than `command_time_limit`.
pub fn run_papeliz_subscription_program_command(
    program_file_path: &Path,
    program_arguments: &[String],
    program_environment_additions: &[(String, String)],
    runner_working_folder_path: &Path,
    command_time_limit: Duration,
) -> Result<PapelizSubscriptionProgramCommandOutput, String> {
    let mut program_command = build_papeliz_subscription_program_command(
        program_file_path,
        program_arguments,
        program_environment_additions,
        runner_working_folder_path,
    );
    program_command
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    let mut program_child = program_command
        .spawn()
        .map_err(|start_error| start_error.to_string())?;
    #[cfg(windows)]
    let process_tree_job = hold_spawned_program_in_job_or_kill(
        &mut program_child,
        PapelizSubscriptionProcessTreeJob::hold_program_process,
    )?;

    let (program_output_sender, program_output_receiver) = std::sync::mpsc::channel::<Vec<u8>>();
    if let Some(program_stdout) = program_child.stdout.take() {
        std::thread::spawn(move || {
            let mut program_output_bytes = Vec::new();
            let _ = program_stdout
                .take(PAPELIZ_SUBSCRIPTION_PROGRAM_COMMAND_OUTPUT_BYTE_LIMIT)
                .read_to_end(&mut program_output_bytes);
            let _ = program_output_sender.send(program_output_bytes);
        });
    }

    let command_started_at = Instant::now();
    let program_exit_code = loop {
        match program_child.try_wait() {
            Ok(Some(program_exit_status)) => break program_exit_status.code(),
            Ok(None) if command_started_at.elapsed() < command_time_limit => {
                std::thread::sleep(Duration::from_millis(25))
            }
            Ok(None) => {
                #[cfg(windows)]
                process_tree_job.end_process_tree();
                let _ = program_child.kill();
                let _ = program_child.wait();
                return Err(format!(
                    "It didn't answer within {} seconds.",
                    command_time_limit.as_secs()
                ));
            }
            Err(wait_error) => return Err(wait_error.to_string()),
        }
    };
    #[cfg(windows)]
    process_tree_job.end_process_tree();
    let program_output_bytes = program_output_receiver
        .recv_timeout(Duration::from_secs(2))
        .unwrap_or_default();
    Ok(PapelizSubscriptionProgramCommandOutput {
        program_command_exit_code: program_exit_code,
        program_command_standard_output_text: String::from_utf8_lossy(&program_output_bytes)
            .into_owned(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    // A fresh folder for one test under the system's temp folder, outside this repository. Left in
    // place: the tests never delete.
    fn papeliz_test_temp_folder(test_folder_name: &str) -> PathBuf {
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

    #[test]
    fn a_program_file_must_carry_the_program_name_and_a_program_ending() {
        let test_folder_path = papeliz_test_temp_folder("program-file");
        #[cfg(windows)]
        {
            let codex_command_wrapper = test_folder_path.join("codex.cmd");
            std::fs::write(&codex_command_wrapper, "@echo off\r\n").unwrap();
            let codex_text_file = test_folder_path.join("codex.txt");
            std::fs::write(&codex_text_file, "").unwrap();
            let other_program = test_folder_path.join("notcodex.exe");
            std::fs::write(&other_program, "").unwrap();
            assert!(is_papeliz_subscription_program_file(
                &codex_command_wrapper,
                "codex"
            ));
            assert!(!is_papeliz_subscription_program_file(
                &codex_text_file,
                "codex"
            ));
            assert!(!is_papeliz_subscription_program_file(
                &other_program,
                "codex"
            ));
            assert_eq!(
                find_papeliz_subscription_program_in_folders(
                    std::slice::from_ref(&test_folder_path),
                    "codex"
                ),
                Some(codex_command_wrapper.clone())
            );
            // Within one folder, the .exe comes first.
            let codex_program = test_folder_path.join("codex.exe");
            std::fs::write(&codex_program, "").unwrap();
            assert_eq!(
                find_papeliz_subscription_program_in_folders(
                    std::slice::from_ref(&test_folder_path),
                    "codex"
                ),
                Some(codex_program)
            );
        }
        assert_eq!(
            find_papeliz_subscription_program_in_folders(&[test_folder_path], "muse"),
            None
        );
    }

    #[test]
    fn the_runner_folder_must_be_empty_outside_git_and_free_of_instruction_files() {
        let clean_parent_path = papeliz_test_temp_folder("runner-folder-clean");
        let clean_runner_folder = clean_parent_path.join("codex");
        assert_eq!(
            prepare_papeliz_subscription_runner_folder(&clean_runner_folder, "Codex"),
            Ok(())
        );

        std::fs::write(clean_runner_folder.join("left-behind.txt"), "x").unwrap();
        let not_empty_answer =
            prepare_papeliz_subscription_runner_folder(&clean_runner_folder, "Codex").unwrap_err();
        assert!(not_empty_answer.contains("empty folder"));

        let git_parent_path = papeliz_test_temp_folder("runner-folder-git");
        std::fs::create_dir_all(git_parent_path.join(".git")).unwrap();
        let git_answer =
            prepare_papeliz_subscription_runner_folder(&git_parent_path.join("codex"), "Codex")
                .unwrap_err();
        assert!(git_answer.contains("Git repository"));

        let instruction_parent_path = papeliz_test_temp_folder("runner-folder-instructions");
        std::fs::write(instruction_parent_path.join("AGENTS.md"), "# notes").unwrap();
        let instruction_answer = prepare_papeliz_subscription_runner_folder(
            &instruction_parent_path.join("nested").join("codex"),
            "Codex",
        )
        .unwrap_err();
        assert!(instruction_answer.contains("instruction file"));
    }

    #[cfg(windows)]
    #[test]
    fn a_program_command_is_read_and_a_started_program_talks_over_stdin_and_stdout_and_its_tree_ends(
    ) {
        let runner_folder = papeliz_test_temp_folder("program-process");
        let command_processor_path = PathBuf::from(
            std::env::var("ComSpec").unwrap_or_else(|_| r"C:\Windows\System32\cmd.exe".to_string()),
        );

        let echo_output = run_papeliz_subscription_program_command(
            &command_processor_path,
            &[
                "/d".to_string(),
                "/c".to_string(),
                "echo papeliz-runner-check 1.2.3".to_string(),
            ],
            &[],
            &runner_folder,
            Duration::from_secs(20),
        )
        .expect("cmd runs");
        assert_eq!(echo_output.program_command_exit_code, Some(0));
        assert!(echo_output
            .program_command_standard_output_text
            .contains("papeliz-runner-check 1.2.3"));

        // A long wait is ended at the time limit.
        let slow_answer = run_papeliz_subscription_program_command(
            &command_processor_path,
            &[
                "/d".to_string(),
                "/c".to_string(),
                "ping -n 30 127.0.0.1 > nul".to_string(),
            ],
            &[],
            &runner_folder,
            Duration::from_millis(600),
        );
        assert!(slow_answer.unwrap_err().contains("didn't answer"));

        // cmd reads lines from stdin and echoes each back; a child it starts goes with it.
        let (program_output_sender, program_output_receiver) = std::sync::mpsc::channel();
        let mut command_processor =
            PapelizSubscriptionProgramProcess::start_papeliz_subscription_program(
                &command_processor_path,
                &[
                    "/d".to_string(),
                    "/q".to_string(),
                    "/k".to_string(),
                    "prompt $G".to_string(),
                ],
                &[],
                &runner_folder,
                program_output_sender,
            )
            .expect("cmd starts");
        command_processor
            .write_program_line("echo papeliz-line-one")
            .unwrap();
        let echoed_line_arrived = (0..40).any(|_| {
            matches!(
                program_output_receiver.recv_timeout(Duration::from_millis(250)),
                Ok(PapelizSubscriptionProgramOutputEvent::LineReceived(program_output_line))
                    if program_output_line.contains("papeliz-line-one")
                        && !program_output_line.contains("echo")
            )
        });
        assert!(echoed_line_arrived, "cmd echoed the line");
        command_processor
            .write_program_line("start /b ping -n 60 127.0.0.1")
            .unwrap();
        std::thread::sleep(Duration::from_millis(300));
        let stop_started_at = Instant::now();
        command_processor.end_program_process_tree();
        assert!(stop_started_at.elapsed() < Duration::from_secs(5));
        assert!(command_processor
            .wait_for_program_exit(Duration::from_secs(2))
            .is_some());
        // The output ends once the whole tree is gone, the ping included (it shares the pipe).
        let output_ended = (0..40).any(|_| {
            matches!(
                program_output_receiver.recv_timeout(Duration::from_millis(250)),
                Ok(PapelizSubscriptionProgramOutputEvent::StreamEnded)
                    | Err(std::sync::mpsc::RecvTimeoutError::Disconnected)
            )
        });
        assert!(output_ended, "the whole tree ended");
    }

    #[test]
    fn bounded_stdout_reader_streams_normal_lines_and_strips_crlf_and_lf() {
        let mut multi_line_reader = std::io::Cursor::new(
            b"first line\r\nsecond line\n\nexact10chr\r\nfinal line without newline".to_vec(),
        );
        let mut read_lines = Vec::new();
        while let Some(program_output_line) =
            read_papeliz_subscription_program_stdout_line_with_limit(&mut multi_line_reader, 32)
                .unwrap()
        {
            read_lines.push(program_output_line);
        }
        assert_eq!(
            read_lines,
            vec![
                "first line",
                "second line",
                "",
                "exact10chr",
                "final line without newline",
            ]
        );

        // Exact boundary at the cap (both LF and CRLF) succeeds.
        let mut exact_cap_reader = std::io::Cursor::new(b"0123456789\r\nabcdefghij\n".to_vec());
        assert_eq!(
            read_papeliz_subscription_program_stdout_line_with_limit(&mut exact_cap_reader, 10)
                .unwrap()
                .as_deref(),
            Some("0123456789")
        );
        assert_eq!(
            read_papeliz_subscription_program_stdout_line_with_limit(&mut exact_cap_reader, 10)
                .unwrap()
                .as_deref(),
            Some("abcdefghij")
        );
        assert_eq!(
            read_papeliz_subscription_program_stdout_line_with_limit(&mut exact_cap_reader, 10)
                .unwrap(),
            None
        );

        let (program_output_sender, program_output_receiver) = std::sync::mpsc::channel();
        forward_papeliz_subscription_program_stdout_with_limit(
            std::io::Cursor::new(b"line-one\r\nline-two\n".to_vec()),
            program_output_sender,
            64,
        );
        let collected_events: Vec<PapelizSubscriptionProgramOutputEvent> =
            program_output_receiver.try_iter().collect();
        assert_eq!(
            collected_events,
            vec![
                PapelizSubscriptionProgramOutputEvent::LineReceived("line-one".to_string()),
                PapelizSubscriptionProgramOutputEvent::LineReceived("line-two".to_string()),
                PapelizSubscriptionProgramOutputEvent::StreamEnded,
            ]
        );
    }

    #[test]
    fn bounded_stdout_reader_rejects_over_cap_and_unbounded_lines_without_unbounded_allocation() {
        // One byte over the cap with a newline is rejected cleanly and leaks no payload bytes.
        let over_cap_secret = "SENSITIVE_LINE_BYTES_OVER_LIMIT";
        let mut over_cap_reader = std::io::Cursor::new(format!("{over_cap_secret}\n").into_bytes());
        let over_cap_error =
            read_papeliz_subscription_program_stdout_line_with_limit(&mut over_cap_reader, 16)
                .unwrap_err();
        assert!(over_cap_error.contains("output limit"));
        assert!(!over_cap_error.contains(over_cap_secret));

        // An infinite stream with no newline fails promptly without unbounded allocation.
        let mut endless_stdout_reader = BufReader::new(std::io::repeat(b'x'));
        let endless_line_error = read_papeliz_subscription_program_stdout_line_with_limit(
            &mut endless_stdout_reader,
            1024,
        )
        .unwrap_err();
        assert!(endless_line_error.contains("output limit"));

        // Forwarding stops immediately with ReadFailed on an over-cap second line.
        let (program_output_sender, program_output_receiver) = std::sync::mpsc::channel();
        let streaming_input = std::io::Read::chain(
            std::io::Cursor::new(b"valid-first-line\n".to_vec()),
            std::io::repeat(b'z'),
        );
        forward_papeliz_subscription_program_stdout_with_limit(
            BufReader::new(streaming_input),
            program_output_sender,
            64,
        );
        let collected_events: Vec<PapelizSubscriptionProgramOutputEvent> =
            program_output_receiver.try_iter().collect();
        assert_eq!(collected_events.len(), 2);
        assert_eq!(
            collected_events[0],
            PapelizSubscriptionProgramOutputEvent::LineReceived("valid-first-line".to_string())
        );
        assert!(matches!(
            &collected_events[1],
            PapelizSubscriptionProgramOutputEvent::ReadFailed(failure_detail)
                if failure_detail.contains("output limit")
        ));

        // Invalid UTF-8 fails cleanly with a non-secret error.
        let mut invalid_utf8_reader = std::io::Cursor::new(vec![0xff, 0xfe, b'\n']);
        let utf8_error =
            read_papeliz_subscription_program_stdout_line_with_limit(&mut invalid_utf8_reader, 64)
                .unwrap_err();
        assert!(utf8_error.contains("UTF-8"));
    }

    #[cfg(windows)]
    #[test]
    fn windows_job_object_setup_failure_kills_and_reaps_child_process() {
        // Real Win32 AssignProcessToJobObject rejects an invalid handle with Err.
        let process_tree_job =
            PapelizSubscriptionProcessTreeJob::create_kill_on_close_job().expect("job created");
        assert!(process_tree_job
            .assign_process_handle(windows::Win32::Foundation::HANDLE::default())
            .is_err());

        // When job attachment fails, the spawned child is immediately killed and reaped.
        let runner_folder = papeliz_test_temp_folder("job-setup-fail-closed");
        let command_processor_path = PathBuf::from(
            std::env::var("ComSpec").unwrap_or_else(|_| r"C:\Windows\System32\cmd.exe".to_string()),
        );
        let mut spawned_child = build_papeliz_subscription_program_command(
            &command_processor_path,
            &["/d".to_string(), "/k".to_string()],
            &[],
            &runner_folder,
        )
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .expect("cmd starts");
        let job_setup_result = hold_spawned_program_in_job_or_kill(&mut spawned_child, |_| {
            Err("simulated job object failure".to_string())
        });
        assert_eq!(
            job_setup_result.err().as_deref(),
            Some("simulated job object failure")
        );
        // Because the child was already killed and reaped, try_wait sees an exited status.
        assert!(
            matches!(spawned_child.try_wait(), Ok(Some(_))),
            "spawned child must be terminated and reaped on job failure"
        );
    }
}
