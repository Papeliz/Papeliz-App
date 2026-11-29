// Saving files a stop left behind (papeliz_desktop_power_safe_saves.rs), found when a vault opens. A save
// that Papeliz or the computer stopped in the middle of leaves its saving file beside its file, never removed:
// it may hold typing that never reached the file. Each is matched to its file by the name hash in its name,
// among the files in its own folder. A saving file this run of Papeliz is still writing is passed over: its
// save may still finish.
//
// Every other saving file found is given back to the page, with what it is, and none stays hidden: the page offers
// the newer typing on its note, or moves the saving file to the vault's trash with a line in the device log
// (app/web/src/modules/note-checks/papeliz-note-checks-workspace-watch.ts).
// - Newer typing: its file is the only one in its folder with that hash, its bytes differ from the file's and are
//   text, and it changed later. When a file has two such, the newest is offered, with every saving file of that
//   file, so either choice sends them all to the trash.
// - Every other one, with its kind: the same as its file, older, holding no typing (empty, or all zero bytes, as a
//   power cut can leave it), not text, matching no file or two, or unreadable (it or its one file can't be read now;
//   the page leaves it where it is, to be judged again at the next opening).
//
// Hidden folders (`.trash/`, `.papeliz/`, `.git/`) aren't looked in, so a saving file sent to the trash
// isn't found again.

use std::collections::BTreeMap;
use std::io::Read;
use std::path::{Path, PathBuf};

use serde::Serialize;
use tauri::{AppHandle, Runtime};

use crate::papeliz_desktop_power_safe_saves::{
    check_papeliz_desktop_file_path_in_scope, is_papeliz_desktop_saving_file_being_written,
    papeliz_desktop_saving_file_name_hash, PAPELIZ_DESKTOP_POWER_SAFE_SAVING_FILE_SUFFIX,
};
use crate::papeliz_desktop_vault_folders::format_canonical_desktop_path_for_storage;

// Fixed streaming chunk size (64 KiB) used when comparing leftover saving files against their
// target files without loading whole files into RAM.
const PAPELIZ_DESKTOP_LEFTOVER_STREAM_BUFFER_BYTES: usize = 64 * 1024;
// Upper byte cap for considering a leftover saving file to be recoverable UTF-8 note text (16 MiB).
const PAPELIZ_DESKTOP_LEFTOVER_TEXT_MAX_BYTE_COUNT: u64 = 16 * 1024 * 1024;

// A saving file that holds newer typing than its file, for the page's "Newer Changes Were Found".
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PapelizDesktopNewerLeftoverSavingFile {
    // The newest of its file's saving files that holds newer typing.
    pub leftover_saving_file_path: String,
    // Its file, in the vault, with "/" between folders.
    pub vault_file_relative_path: String,
    // Milliseconds since 1970.
    pub leftover_saved_at: u64,
    // Its file as the finder saw it: when it last changed, and its length in bytes. The page acts on the newer typing
    // only while the file is still so, or changed by Papeliz's own saves since.
    pub vault_file_modified_at: u64,
    pub vault_file_byte_count: u64,
    // Every saving file of its file, this one included, all sent to the trash by either choice.
    pub every_leftover_saving_file_path: Vec<String>,
}

// What a saving file that isn't offered is.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum PapelizDesktopLeftoverSavingFileKind {
    SameAsItsFile,
    OlderThanItsFile,
    HoldsNoTyping,
    NotText,
    MatchesNoFile,
    MatchesSeveralFiles,
    Unreadable,
}

// A saving file that isn't offered, for the page to move to the vault's trash.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PapelizDesktopOtherLeftoverSavingFile {
    pub leftover_saving_file_path: String,
    // Its file, in the vault, when it matches exactly one (an unreadable one always does); the trash names it after
    // that file.
    pub vault_file_relative_path: Option<String>,
    pub leftover_saving_file_kind: PapelizDesktopLeftoverSavingFileKind,
    // How many files in its folder share its name hash (2 or more for "matches several files").
    pub matched_vault_file_count: usize,
}

// Every saving file a vault's folders hold, except those this run is still writing.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PapelizDesktopVaultLeftoverSavingFiles {
    pub newer_leftover_saving_files: Vec<PapelizDesktopNewerLeftoverSavingFile>,
    pub other_leftover_saving_files: Vec<PapelizDesktopOtherLeftoverSavingFile>,
}

// What a saving file is. The ones that match exactly one file carry that file's path in the vault.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) enum PapelizDesktopLeftoverSavingFileFinding {
    NewerChanges(PapelizDesktopNewerLeftoverSavingFile),
    SameAsItsFile(String),
    OlderThanItsFile(String),
    HoldsNoTyping(String),
    NotText(String),
    MatchesNoFile,
    MatchesSeveralFiles(usize),
    Unreadable(String),
}

impl PapelizDesktopLeftoverSavingFileFinding {
    fn matched_vault_file_relative_path(&self) -> Option<&str> {
        match self {
            Self::NewerChanges(newer_leftover_saving_file) => {
                Some(&newer_leftover_saving_file.vault_file_relative_path)
            }
            Self::SameAsItsFile(vault_file_relative_path)
            | Self::OlderThanItsFile(vault_file_relative_path)
            | Self::HoldsNoTyping(vault_file_relative_path)
            | Self::NotText(vault_file_relative_path)
            | Self::Unreadable(vault_file_relative_path) => Some(vault_file_relative_path),
            Self::MatchesNoFile | Self::MatchesSeveralFiles(_) => None,
        }
    }

    // Its kind, for one that isn't newer typing; None for newer typing.
    fn other_leftover_saving_file_kind(
        &self,
    ) -> Option<(PapelizDesktopLeftoverSavingFileKind, usize)> {
        match self {
            Self::NewerChanges(_) => None,
            Self::SameAsItsFile(_) => {
                Some((PapelizDesktopLeftoverSavingFileKind::SameAsItsFile, 1))
            }
            Self::OlderThanItsFile(_) => {
                Some((PapelizDesktopLeftoverSavingFileKind::OlderThanItsFile, 1))
            }
            Self::HoldsNoTyping(_) => {
                Some((PapelizDesktopLeftoverSavingFileKind::HoldsNoTyping, 1))
            }
            Self::NotText(_) => Some((PapelizDesktopLeftoverSavingFileKind::NotText, 1)),
            Self::MatchesNoFile => Some((PapelizDesktopLeftoverSavingFileKind::MatchesNoFile, 0)),
            Self::MatchesSeveralFiles(matched_file_count) => Some((
                PapelizDesktopLeftoverSavingFileKind::MatchesSeveralFiles,
                *matched_file_count,
            )),
            Self::Unreadable(_) => Some((PapelizDesktopLeftoverSavingFileKind::Unreadable, 1)),
        }
    }
}

// `.<8 hex>-<12 hex>.papeliz-saving`, as create_papeliz_desktop_power_safe_saving_file_path names it: the
// name hash, or None for any other name.
fn read_papeliz_desktop_leftover_saving_file_name_hash(
    leftover_saving_file_name: &str,
) -> Option<u32> {
    let saving_file_name_middle = leftover_saving_file_name
        .strip_prefix('.')?
        .strip_suffix(PAPELIZ_DESKTOP_POWER_SAFE_SAVING_FILE_SUFFIX)?;
    let (name_hash_digits, unique_digits) = saving_file_name_middle.split_once('-')?;
    let is_hex_of_length = |hex_digits: &str, hex_length: usize| {
        hex_digits.len() == hex_length
            && hex_digits
                .bytes()
                .all(|hex_byte| hex_byte.is_ascii_hexdigit())
    };
    if !is_hex_of_length(name_hash_digits, 8) || !is_hex_of_length(unique_digits, 12) {
        return None;
    }
    u32::from_str_radix(name_hash_digits, 16).ok()
}

fn read_papeliz_desktop_modified_milliseconds(
    desktop_file_info: &std::fs::Metadata,
) -> Option<u64> {
    let modified_at = desktop_file_info.modified().ok()?;
    Some(
        modified_at
            .duration_since(std::time::UNIX_EPOCH)
            .ok()?
            .as_millis() as u64,
    )
}

fn describe_papeliz_desktop_vault_relative_path(
    vault_folder_path: &Path,
    desktop_entry_path: &Path,
) -> String {
    let vault_relative_path = desktop_entry_path
        .strip_prefix(vault_folder_path)
        .unwrap_or(desktop_entry_path);
    vault_relative_path
        .components()
        .map(|path_component| path_component.as_os_str().to_string_lossy().into_owned())
        .collect::<Vec<_>>()
        .join("/")
}

struct PapelizDesktopStreamingUtf8Validator {
    pending_incomplete_bytes: [u8; 4],
    pending_incomplete_len: usize,
    is_valid: bool,
}

impl PapelizDesktopStreamingUtf8Validator {
    fn new() -> Self {
        Self {
            pending_incomplete_bytes: [0u8; 4],
            pending_incomplete_len: 0,
            is_valid: true,
        }
    }

    fn push_chunk(&mut self, chunk_bytes: &[u8]) {
        if !self.is_valid || chunk_bytes.is_empty() {
            return;
        }
        let mut slice_to_check = chunk_bytes;
        if self.pending_incomplete_len > 0 {
            let mut combined_head = [0u8; 8];
            combined_head[..self.pending_incomplete_len]
                .copy_from_slice(&self.pending_incomplete_bytes[..self.pending_incomplete_len]);
            let extra_bytes = chunk_bytes.len().min(4);
            combined_head[self.pending_incomplete_len..self.pending_incomplete_len + extra_bytes]
                .copy_from_slice(&chunk_bytes[..extra_bytes]);
            let combined_len = self.pending_incomplete_len + extra_bytes;
            match std::str::from_utf8(&combined_head[..combined_len]) {
                Ok(_) => {
                    self.pending_incomplete_len = 0;
                    slice_to_check = &chunk_bytes[extra_bytes..];
                }
                Err(utf8_error) => {
                    let valid_up_to = utf8_error.valid_up_to();
                    if valid_up_to >= self.pending_incomplete_len {
                        let consumed_from_chunk = valid_up_to - self.pending_incomplete_len;
                        self.pending_incomplete_len = 0;
                        slice_to_check = &chunk_bytes[consumed_from_chunk..];
                    } else if utf8_error.error_len().is_none() && extra_bytes == chunk_bytes.len() {
                        let remaining_incomplete = &combined_head[valid_up_to..combined_len];
                        self.pending_incomplete_bytes[..remaining_incomplete.len()]
                            .copy_from_slice(remaining_incomplete);
                        self.pending_incomplete_len = remaining_incomplete.len();
                        return;
                    } else {
                        self.is_valid = false;
                        return;
                    }
                }
            }
        }
        match std::str::from_utf8(slice_to_check) {
            Ok(_) => {}
            Err(utf8_error) => {
                if utf8_error.error_len().is_some() {
                    self.is_valid = false;
                } else {
                    let incomplete_tail = &slice_to_check[utf8_error.valid_up_to()..];
                    if incomplete_tail.len() > self.pending_incomplete_bytes.len() {
                        self.is_valid = false;
                    } else {
                        self.pending_incomplete_bytes[..incomplete_tail.len()]
                            .copy_from_slice(incomplete_tail);
                        self.pending_incomplete_len = incomplete_tail.len();
                    }
                }
            }
        }
    }

    fn finish(self) -> bool {
        self.is_valid && self.pending_incomplete_len == 0
    }
}

fn read_up_to_bytes_from_file(
    file: &mut std::fs::File,
    target_buffer: &mut [u8],
) -> std::io::Result<usize> {
    let mut total_bytes_read = 0;
    while total_bytes_read < target_buffer.len() {
        let bytes_read = file.read(&mut target_buffer[total_bytes_read..])?;
        if bytes_read == 0 {
            break;
        }
        total_bytes_read += bytes_read;
    }
    Ok(total_bytes_read)
}

fn judge_papeliz_desktop_leftover_saving_file(
    vault_folder_path: &Path,
    leftover_saving_file_path: &Path,
    matched_vault_file_paths: &[PathBuf],
) -> PapelizDesktopLeftoverSavingFileFinding {
    judge_papeliz_desktop_leftover_saving_file_with_limits(
        vault_folder_path,
        leftover_saving_file_path,
        matched_vault_file_paths,
        PAPELIZ_DESKTOP_LEFTOVER_STREAM_BUFFER_BYTES,
        PAPELIZ_DESKTOP_LEFTOVER_TEXT_MAX_BYTE_COUNT,
    )
}

fn judge_papeliz_desktop_leftover_saving_file_with_limits(
    vault_folder_path: &Path,
    leftover_saving_file_path: &Path,
    matched_vault_file_paths: &[PathBuf],
    stream_buffer_bytes: usize,
    leftover_text_max_byte_count: u64,
) -> PapelizDesktopLeftoverSavingFileFinding {
    let vault_file_path = match matched_vault_file_paths {
        [] => return PapelizDesktopLeftoverSavingFileFinding::MatchesNoFile,
        [vault_file_path] => vault_file_path,
        _ => {
            return PapelizDesktopLeftoverSavingFileFinding::MatchesSeveralFiles(
                matched_vault_file_paths.len(),
            )
        }
    };
    let vault_file_relative_path =
        describe_papeliz_desktop_vault_relative_path(vault_folder_path, vault_file_path);
    let (Ok(mut leftover_file), Ok(mut vault_file)) = (
        std::fs::File::open(leftover_saving_file_path),
        std::fs::File::open(vault_file_path),
    ) else {
        return PapelizDesktopLeftoverSavingFileFinding::Unreadable(vault_file_relative_path);
    };
    let (Ok(leftover_info), Ok(vault_file_info)) =
        (leftover_file.metadata(), vault_file.metadata())
    else {
        return PapelizDesktopLeftoverSavingFileFinding::Unreadable(vault_file_relative_path);
    };
    let leftover_byte_count = leftover_info.len();
    let vault_file_byte_count = vault_file_info.len();
    let leftover_saved_at = read_papeliz_desktop_modified_milliseconds(&leftover_info);
    let vault_file_modified_at = read_papeliz_desktop_modified_milliseconds(&vault_file_info);
    let is_older_than_vault_file = matches!(
        (leftover_saved_at, vault_file_modified_at),
        (Some(leftover_time), Some(vault_file_time)) if leftover_time <= vault_file_time
    );

    let chunk_size = stream_buffer_bytes.max(1);
    let mut leftover_chunk_buffer = vec![0u8; chunk_size];
    let mut vault_chunk_buffer = vec![0u8; chunk_size];
    let mut is_all_zero_bytes = true;
    let mut is_same_as_vault_file = leftover_byte_count == vault_file_byte_count;
    let mut is_within_text_byte_cap = leftover_byte_count <= leftover_text_max_byte_count;
    let mut utf8_validator = PapelizDesktopStreamingUtf8Validator::new();
    let mut total_leftover_bytes_read: u64 = 0;

    loop {
        let Ok(leftover_bytes_read) =
            read_up_to_bytes_from_file(&mut leftover_file, &mut leftover_chunk_buffer)
        else {
            return PapelizDesktopLeftoverSavingFileFinding::Unreadable(vault_file_relative_path);
        };
        if leftover_bytes_read == 0 {
            if is_same_as_vault_file {
                let mut trailing_vault_byte = [0u8; 1];
                match vault_file.read(&mut trailing_vault_byte) {
                    Ok(0) => {}
                    Ok(_) => is_same_as_vault_file = false,
                    Err(_) => {
                        return PapelizDesktopLeftoverSavingFileFinding::Unreadable(
                            vault_file_relative_path,
                        );
                    }
                }
            }
            break;
        }
        let leftover_chunk = &leftover_chunk_buffer[..leftover_bytes_read];
        total_leftover_bytes_read =
            total_leftover_bytes_read.saturating_add(leftover_bytes_read as u64);
        if total_leftover_bytes_read > leftover_text_max_byte_count {
            is_within_text_byte_cap = false;
        }
        if is_all_zero_bytes {
            is_all_zero_bytes = leftover_chunk
                .iter()
                .all(|leftover_byte| *leftover_byte == 0);
        }
        if is_same_as_vault_file {
            let Ok(vault_bytes_read) = read_up_to_bytes_from_file(
                &mut vault_file,
                &mut vault_chunk_buffer[..leftover_bytes_read],
            ) else {
                return PapelizDesktopLeftoverSavingFileFinding::Unreadable(
                    vault_file_relative_path,
                );
            };
            if vault_bytes_read != leftover_bytes_read
                || &vault_chunk_buffer[..vault_bytes_read] != leftover_chunk
            {
                is_same_as_vault_file = false;
            }
        }
        if is_within_text_byte_cap && utf8_validator.is_valid {
            utf8_validator.push_chunk(leftover_chunk);
        }
        if !is_all_zero_bytes
            && !is_same_as_vault_file
            && (is_older_than_vault_file || !is_within_text_byte_cap || !utf8_validator.is_valid)
        {
            break;
        }
    }

    if is_all_zero_bytes {
        return PapelizDesktopLeftoverSavingFileFinding::HoldsNoTyping(vault_file_relative_path);
    }
    if is_same_as_vault_file {
        return PapelizDesktopLeftoverSavingFileFinding::SameAsItsFile(vault_file_relative_path);
    }
    let (Some(leftover_saved_at), Some(vault_file_modified_at)) =
        (leftover_saved_at, vault_file_modified_at)
    else {
        return PapelizDesktopLeftoverSavingFileFinding::Unreadable(vault_file_relative_path);
    };
    if leftover_saved_at <= vault_file_modified_at {
        return PapelizDesktopLeftoverSavingFileFinding::OlderThanItsFile(vault_file_relative_path);
    }
    // Papeliz saves text as UTF-8 within a bounded note size; anything else can't be newer typing.
    if !is_within_text_byte_cap || !utf8_validator.finish() {
        return PapelizDesktopLeftoverSavingFileFinding::NotText(vault_file_relative_path);
    }
    let leftover_saving_file_path = leftover_saving_file_path.to_string_lossy().into_owned();
    PapelizDesktopLeftoverSavingFileFinding::NewerChanges(PapelizDesktopNewerLeftoverSavingFile {
        every_leftover_saving_file_path: vec![leftover_saving_file_path.clone()],
        leftover_saving_file_path,
        vault_file_relative_path,
        leftover_saved_at,
        vault_file_modified_at,
        vault_file_byte_count,
    })
}

// Every saving file in the vault's folders that aren't hidden and remain in scope, with what it is,
// except those this run is still writing. Links to folders aren't followed, so a link can't lead
// outside the vault or round in a circle.
pub(crate) fn find_papeliz_desktop_leftover_saving_files_in_scope<F>(
    vault_folder_path: &Path,
    is_path_in_scope: F,
) -> Vec<(PathBuf, PapelizDesktopLeftoverSavingFileFinding)>
where
    F: Fn(&Path) -> bool,
{
    let mut leftover_saving_file_findings = Vec::new();
    if !is_path_in_scope(vault_folder_path) {
        return leftover_saving_file_findings;
    }
    let mut folders_to_look_in = vec![vault_folder_path.to_path_buf()];
    while let Some(folder_path) = folders_to_look_in.pop() {
        if !is_path_in_scope(&folder_path) {
            continue;
        }
        let Ok(folder_entries) = std::fs::read_dir(&folder_path) else {
            continue;
        };
        let mut leftover_saving_files: Vec<(PathBuf, u32)> = Vec::new();
        let mut vault_file_paths_by_name_hash: Vec<(u32, PathBuf)> = Vec::new();
        for folder_entry in folder_entries.flatten() {
            let Ok(folder_entry_type) = folder_entry.file_type() else {
                continue;
            };
            if folder_entry_type.is_symlink() {
                continue;
            }
            let folder_entry_path = folder_entry.path();
            let folder_entry_name = folder_entry.file_name().to_string_lossy().into_owned();
            if folder_entry_type.is_dir() {
                if !folder_entry_name.starts_with('.') && is_path_in_scope(&folder_entry_path) {
                    folders_to_look_in.push(folder_entry_path);
                }
            } else if folder_entry_type.is_file() {
                if !is_path_in_scope(&folder_entry_path) {
                    continue;
                }
                if let Some(leftover_name_hash) =
                    read_papeliz_desktop_leftover_saving_file_name_hash(&folder_entry_name)
                {
                    if !is_papeliz_desktop_saving_file_being_written(&folder_entry_path) {
                        leftover_saving_files.push((folder_entry_path, leftover_name_hash));
                    }
                } else if !folder_entry_name
                    .ends_with(PAPELIZ_DESKTOP_POWER_SAFE_SAVING_FILE_SUFFIX)
                {
                    vault_file_paths_by_name_hash.push((
                        papeliz_desktop_saving_file_name_hash(&folder_entry_path),
                        folder_entry_path,
                    ));
                }
            }
        }
        for (leftover_saving_file_path, leftover_name_hash) in leftover_saving_files {
            let matched_vault_file_paths: Vec<PathBuf> = vault_file_paths_by_name_hash
                .iter()
                .filter(|(vault_file_name_hash, _)| *vault_file_name_hash == leftover_name_hash)
                .map(|(_, vault_file_path)| vault_file_path.clone())
                .collect();
            let leftover_saving_file_finding = judge_papeliz_desktop_leftover_saving_file(
                vault_folder_path,
                &leftover_saving_file_path,
                &matched_vault_file_paths,
            );
            leftover_saving_file_findings
                .push((leftover_saving_file_path, leftover_saving_file_finding));
        }
    }
    leftover_saving_file_findings
        .sort_by(|first_finding, second_finding| first_finding.0.cmp(&second_finding.0));
    leftover_saving_file_findings
}

#[cfg(test)]
pub(crate) fn find_papeliz_desktop_leftover_saving_files(
    vault_folder_path: &Path,
) -> Vec<(PathBuf, PapelizDesktopLeftoverSavingFileFinding)> {
    find_papeliz_desktop_leftover_saving_files_in_scope(vault_folder_path, |_| true)
}

// One offer per file: the newest of its saving files that holds newer typing (by when it changed), with every
// saving file of that file. Every saving file of a file with no offer is given back with its kind.
pub(crate) fn gather_papeliz_desktop_vault_leftover_saving_files(
    leftover_saving_file_findings: &[(PathBuf, PapelizDesktopLeftoverSavingFileFinding)],
) -> PapelizDesktopVaultLeftoverSavingFiles {
    let mut newest_by_vault_file_relative_path: BTreeMap<
        String,
        PapelizDesktopNewerLeftoverSavingFile,
    > = BTreeMap::new();
    for (_, leftover_saving_file_finding) in leftover_saving_file_findings {
        let PapelizDesktopLeftoverSavingFileFinding::NewerChanges(newer_leftover_saving_file) =
            leftover_saving_file_finding
        else {
            continue;
        };
        let is_newest_so_far = newest_by_vault_file_relative_path
            .get(&newer_leftover_saving_file.vault_file_relative_path)
            .is_none_or(|newest_so_far| {
                newer_leftover_saving_file.leftover_saved_at > newest_so_far.leftover_saved_at
            });
        if is_newest_so_far {
            newest_by_vault_file_relative_path.insert(
                newer_leftover_saving_file.vault_file_relative_path.clone(),
                newer_leftover_saving_file.clone(),
            );
        }
    }
    let other_leftover_saving_files = leftover_saving_file_findings
        .iter()
        .filter(|(_, leftover_saving_file_finding)| {
            leftover_saving_file_finding
                .matched_vault_file_relative_path()
                .is_none_or(|vault_file_relative_path| {
                    !newest_by_vault_file_relative_path.contains_key(vault_file_relative_path)
                })
        })
        .filter_map(
            |(leftover_saving_file_path, leftover_saving_file_finding)| {
                let (leftover_saving_file_kind, matched_vault_file_count) =
                    leftover_saving_file_finding.other_leftover_saving_file_kind()?;
                Some(PapelizDesktopOtherLeftoverSavingFile {
                    leftover_saving_file_path: leftover_saving_file_path
                        .to_string_lossy()
                        .into_owned(),
                    vault_file_relative_path: leftover_saving_file_finding
                        .matched_vault_file_relative_path()
                        .map(str::to_string),
                    leftover_saving_file_kind,
                    matched_vault_file_count,
                })
            },
        )
        .collect();
    let newer_leftover_saving_files = newest_by_vault_file_relative_path
        .into_values()
        .map(|mut newest_leftover_saving_file| {
            newest_leftover_saving_file.every_leftover_saving_file_path =
                leftover_saving_file_findings
                    .iter()
                    .filter(|(_, leftover_saving_file_finding)| {
                        leftover_saving_file_finding.matched_vault_file_relative_path()
                            == Some(
                                newest_leftover_saving_file
                                    .vault_file_relative_path
                                    .as_str(),
                            )
                    })
                    .map(|(leftover_saving_file_path, _)| {
                        leftover_saving_file_path.to_string_lossy().into_owned()
                    })
                    .collect();
            newest_leftover_saving_file
        })
        .collect();
    PapelizDesktopVaultLeftoverSavingFiles {
        newer_leftover_saving_files,
        other_leftover_saving_files,
    }
}

pub fn find_papeliz_desktop_vault_leftover_saving_files_for_app<R: Runtime>(
    app_handle: &AppHandle<R>,
    vault_folder_path: &Path,
) -> Result<PapelizDesktopVaultLeftoverSavingFiles, String> {
    let canonical_vault_folder_path =
        check_papeliz_desktop_file_path_in_scope(app_handle, vault_folder_path)?;
    let walk_vault_folder_path =
        format_canonical_desktop_path_for_storage(&canonical_vault_folder_path);
    let leftover_saving_file_findings = find_papeliz_desktop_leftover_saving_files_in_scope(
        &walk_vault_folder_path,
        |candidate_path| {
            check_papeliz_desktop_file_path_in_scope(app_handle, candidate_path).is_ok()
        },
    );
    Ok(gather_papeliz_desktop_vault_leftover_saving_files(
        &leftover_saving_file_findings,
    ))
}

// The page asks when a vault opens: every saving file a stop left, the newer typing to offer and the rest.
#[tauri::command]
pub async fn find_papeliz_desktop_vault_leftover_saving_files<R: Runtime>(
    app_handle: AppHandle<R>,
    desktop_vault_folder_path: String,
) -> Result<PapelizDesktopVaultLeftoverSavingFiles, String> {
    let vault_folder_path = PathBuf::from(desktop_vault_folder_path);
    tauri::async_runtime::spawn_blocking(move || {
        find_papeliz_desktop_vault_leftover_saving_files_for_app(&app_handle, &vault_folder_path)
    })
    .await
    .map_err(|join_error| join_error.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::papeliz_desktop_power_safe_saves::{
        create_papeliz_desktop_power_safe_saving_file_path, PapelizDesktopSavingFileBeingWritten,
    };
    use std::time::{Duration, SystemTime};

    fn leftover_test_vault_folder(leftover_test_case_name: &str) -> PathBuf {
        let since_1970_nanoseconds = SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let leftover_test_vault_folder = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("target")
            .join("papeliz-desktop-leftover-saving-file-tests")
            .join(format!(
                "{leftover_test_case_name}-{since_1970_nanoseconds}"
            ));
        std::fs::create_dir_all(&leftover_test_vault_folder).unwrap();
        leftover_test_vault_folder
    }

    // A file, with its last change set to `seconds_ago` before now.
    fn write_leftover_test_file(
        leftover_test_file_path: &Path,
        leftover_test_file_bytes: &[u8],
        seconds_ago: u64,
    ) {
        std::fs::write(leftover_test_file_path, leftover_test_file_bytes).unwrap();
        let leftover_test_file = std::fs::OpenOptions::new()
            .write(true)
            .open(leftover_test_file_path)
            .unwrap();
        leftover_test_file
            .set_modified(SystemTime::now() - Duration::from_secs(seconds_ago))
            .unwrap();
    }

    // A saving file as a stopped save of that file leaves it.
    fn write_leftover_saving_file(
        vault_file_path: &Path,
        leftover_bytes: &[u8],
        seconds_ago: u64,
    ) -> PathBuf {
        let leftover_saving_file_path =
            create_papeliz_desktop_power_safe_saving_file_path(vault_file_path);
        write_leftover_test_file(&leftover_saving_file_path, leftover_bytes, seconds_ago);
        leftover_saving_file_path
    }

    // A saving file of that file with a fixed unique part (12 hex digits), so its place in a sort by path is known.
    fn write_leftover_saving_file_named(
        vault_file_path: &Path,
        unique_digits: &str,
        leftover_bytes: &[u8],
        seconds_ago: u64,
    ) -> PathBuf {
        let saving_file_name = format!(
            ".{:08x}-{unique_digits}{PAPELIZ_DESKTOP_POWER_SAFE_SAVING_FILE_SUFFIX}",
            papeliz_desktop_saving_file_name_hash(vault_file_path)
        );
        let leftover_saving_file_path = vault_file_path.parent().unwrap().join(saving_file_name);
        write_leftover_test_file(&leftover_saving_file_path, leftover_bytes, seconds_ago);
        leftover_saving_file_path
    }

    fn find_one_leftover_finding(
        vault_folder_path: &Path,
    ) -> PapelizDesktopLeftoverSavingFileFinding {
        let leftover_saving_file_findings =
            find_papeliz_desktop_leftover_saving_files(vault_folder_path);
        assert_eq!(
            leftover_saving_file_findings.len(),
            1,
            "{leftover_saving_file_findings:?}"
        );
        leftover_saving_file_findings[0].1.clone()
    }

    #[test]
    fn a_saving_file_with_newer_different_typing_shows_with_its_file() {
        let vault_folder = leftover_test_vault_folder("newer");
        std::fs::create_dir_all(vault_folder.join("Garden")).unwrap();
        let vault_file_path = vault_folder.join("Garden").join("Seeds.md");
        write_leftover_test_file(&vault_file_path, b"- Tomato\n- Basil\n", 120);
        let leftover_saving_file_path =
            write_leftover_saving_file(&vault_file_path, b"- Tomato\n- Basil\n- Carrot\n", 5);
        let PapelizDesktopLeftoverSavingFileFinding::NewerChanges(newer_leftover_saving_file) =
            find_one_leftover_finding(&vault_folder)
        else {
            panic!("not found as newer changes");
        };
        assert_eq!(
            newer_leftover_saving_file.vault_file_relative_path,
            "Garden/Seeds.md"
        );
        assert_eq!(
            PathBuf::from(&newer_leftover_saving_file.leftover_saving_file_path),
            leftover_saving_file_path
        );
        assert!(
            newer_leftover_saving_file.leftover_saved_at
                > newer_leftover_saving_file.vault_file_modified_at
        );
        // The file as the finder saw it: its time and its length.
        let vault_file_info = std::fs::metadata(&vault_file_path).unwrap();
        assert_eq!(
            Some(newer_leftover_saving_file.vault_file_modified_at),
            read_papeliz_desktop_modified_milliseconds(&vault_file_info)
        );
        assert_eq!(
            newer_leftover_saving_file.vault_file_byte_count,
            "- Tomato\n- Basil\n".len() as u64
        );
    }

    #[test]
    fn a_saving_file_the_same_as_its_file_or_older_is_given_back_with_its_kind() {
        let same_vault_folder = leftover_test_vault_folder("same");
        let same_vault_file_path = same_vault_folder.join("Plan.md");
        write_leftover_test_file(&same_vault_file_path, b"## Spring\n", 120);
        write_leftover_saving_file(&same_vault_file_path, b"## Spring\n", 5);
        assert_eq!(
            find_one_leftover_finding(&same_vault_folder),
            PapelizDesktopLeftoverSavingFileFinding::SameAsItsFile("Plan.md".to_string())
        );

        let older_vault_folder = leftover_test_vault_folder("older");
        let older_vault_file_path = older_vault_folder.join("Plan.md");
        write_leftover_test_file(&older_vault_file_path, b"## Spring, saved since\n", 5);
        write_leftover_saving_file(&older_vault_file_path, b"## Spring\n", 120);
        assert_eq!(
            find_one_leftover_finding(&older_vault_folder),
            PapelizDesktopLeftoverSavingFileFinding::OlderThanItsFile("Plan.md".to_string())
        );
    }

    #[test]
    fn a_saving_file_that_holds_no_typing_is_given_back_with_its_kind() {
        for (leftover_test_case_name, leftover_bytes) in
            [("empty", Vec::new()), ("zero-filled", vec![0_u8; 300])]
        {
            let vault_folder = leftover_test_vault_folder(leftover_test_case_name);
            let vault_file_path = vault_folder.join("Plan.md");
            write_leftover_test_file(&vault_file_path, b"## Spring\n", 120);
            write_leftover_saving_file(&vault_file_path, &leftover_bytes, 5);
            assert_eq!(
                find_one_leftover_finding(&vault_folder),
                PapelizDesktopLeftoverSavingFileFinding::HoldsNoTyping("Plan.md".to_string()),
                "{leftover_test_case_name}"
            );
        }
    }

    #[test]
    fn a_saving_file_that_matches_no_file_or_two_is_given_back_with_its_kind() {
        let vault_folder = leftover_test_vault_folder("unmatched");
        // Its file was renamed or deleted since.
        let gone_vault_file_path = vault_folder.join("Gone.md");
        let unmatched_saving_file_path =
            write_leftover_saving_file(&gone_vault_file_path, b"text\n", 5);
        // "costarring" and "liquid" share a name hash, so a saving file for either matches both.
        std::fs::create_dir_all(vault_folder.join("Words")).unwrap();
        assert_eq!(
            papeliz_desktop_saving_file_name_hash(Path::new("costarring")),
            papeliz_desktop_saving_file_name_hash(Path::new("liquid"))
        );
        write_leftover_test_file(
            &vault_folder.join("Words").join("costarring"),
            b"one\n",
            120,
        );
        write_leftover_test_file(&vault_folder.join("Words").join("liquid"), b"two\n", 120);
        let ambiguous_saving_file_path = write_leftover_saving_file(
            &vault_folder.join("Words").join("liquid"),
            b"two, typed on\n",
            5,
        );

        let leftover_saving_file_findings =
            find_papeliz_desktop_leftover_saving_files(&vault_folder);
        let finding_of = |leftover_saving_file_path: &Path| {
            leftover_saving_file_findings
                .iter()
                .find(|(found_path, _)| found_path == leftover_saving_file_path)
                .map(|(_, finding)| finding.clone())
                .unwrap()
        };
        assert_eq!(
            finding_of(&unmatched_saving_file_path),
            PapelizDesktopLeftoverSavingFileFinding::MatchesNoFile
        );
        assert_eq!(
            finding_of(&ambiguous_saving_file_path),
            PapelizDesktopLeftoverSavingFileFinding::MatchesSeveralFiles(2)
        );

        let vault_leftover_saving_files =
            gather_papeliz_desktop_vault_leftover_saving_files(&leftover_saving_file_findings);
        assert!(vault_leftover_saving_files
            .newer_leftover_saving_files
            .is_empty());
        let mut other_leftover_saving_files =
            vault_leftover_saving_files.other_leftover_saving_files;
        other_leftover_saving_files.sort_by_key(|other_leftover_saving_file| {
            other_leftover_saving_file.matched_vault_file_count
        });
        assert_eq!(
            other_leftover_saving_files,
            vec![
                PapelizDesktopOtherLeftoverSavingFile {
                    leftover_saving_file_path: unmatched_saving_file_path
                        .to_string_lossy()
                        .into_owned(),
                    vault_file_relative_path: None,
                    leftover_saving_file_kind: PapelizDesktopLeftoverSavingFileKind::MatchesNoFile,
                    matched_vault_file_count: 0,
                },
                PapelizDesktopOtherLeftoverSavingFile {
                    leftover_saving_file_path: ambiguous_saving_file_path
                        .to_string_lossy()
                        .into_owned(),
                    vault_file_relative_path: None,
                    leftover_saving_file_kind:
                        PapelizDesktopLeftoverSavingFileKind::MatchesSeveralFiles,
                    matched_vault_file_count: 2,
                },
            ]
        );
    }

    #[test]
    fn every_saving_file_not_offered_is_given_back_with_its_kind_so_none_stays_hidden() {
        let vault_folder = leftover_test_vault_folder("every-kind");
        let write_note = |note_name: &str, note_bytes: &[u8]| {
            let vault_file_path = vault_folder.join(note_name);
            write_leftover_test_file(&vault_file_path, note_bytes, 120);
            vault_file_path
        };
        let offered_saving_file_path = write_leftover_saving_file(
            &write_note("Seeds.md", b"- Tomato\n"),
            b"- Tomato\n- Carrot\n",
            5,
        );
        let same_saving_file_path =
            write_leftover_saving_file(&write_note("Ideas.md", b"- A bench\n"), b"- A bench\n", 5);
        let older_saving_file_path =
            write_leftover_saving_file(&write_note("Plan.md", b"## Spring\n"), b"## Winter\n", 300);
        let no_typing_saving_file_path =
            write_leftover_saving_file(&write_note("Week 48.md", b"- Frost\n"), &[0_u8; 64], 5);
        let not_text_saving_file_path = write_leftover_saving_file(
            &write_note("Notes.md", b"- One\n"),
            &[0x2d, 0x20, 0xff, 0xfe, 0x0a],
            5,
        );
        let no_file_saving_file_path =
            write_leftover_saving_file(&vault_folder.join("Gone.md"), b"- Gone\n", 5);

        let vault_leftover_saving_files = gather_papeliz_desktop_vault_leftover_saving_files(
            &find_papeliz_desktop_leftover_saving_files(&vault_folder),
        );
        assert_eq!(
            vault_leftover_saving_files
                .newer_leftover_saving_files
                .len(),
            1
        );
        assert_eq!(
            PathBuf::from(
                &vault_leftover_saving_files.newer_leftover_saving_files[0]
                    .leftover_saving_file_path
            ),
            offered_saving_file_path
        );
        let mut other_kinds: Vec<(
            PathBuf,
            Option<String>,
            PapelizDesktopLeftoverSavingFileKind,
        )> = vault_leftover_saving_files
            .other_leftover_saving_files
            .into_iter()
            .map(|other_leftover_saving_file| {
                (
                    PathBuf::from(other_leftover_saving_file.leftover_saving_file_path),
                    other_leftover_saving_file.vault_file_relative_path,
                    other_leftover_saving_file.leftover_saving_file_kind,
                )
            })
            .collect();
        other_kinds.sort();
        let mut expected_other_kinds = vec![
            (
                same_saving_file_path,
                Some("Ideas.md".to_string()),
                PapelizDesktopLeftoverSavingFileKind::SameAsItsFile,
            ),
            (
                older_saving_file_path,
                Some("Plan.md".to_string()),
                PapelizDesktopLeftoverSavingFileKind::OlderThanItsFile,
            ),
            (
                no_typing_saving_file_path,
                Some("Week 48.md".to_string()),
                PapelizDesktopLeftoverSavingFileKind::HoldsNoTyping,
            ),
            (
                not_text_saving_file_path,
                Some("Notes.md".to_string()),
                PapelizDesktopLeftoverSavingFileKind::NotText,
            ),
            (
                no_file_saving_file_path,
                None,
                PapelizDesktopLeftoverSavingFileKind::MatchesNoFile,
            ),
        ];
        expected_other_kinds.sort();
        assert_eq!(other_kinds, expected_other_kinds);
        // As the page reads it.
        let other_kind_json =
            serde_json::to_value(PapelizDesktopLeftoverSavingFileKind::MatchesSeveralFiles)
                .unwrap();
        assert_eq!(other_kind_json, serde_json::json!("matches-several-files"));
    }

    #[test]
    fn a_saving_file_in_the_trash_or_another_hidden_folder_is_never_found() {
        let vault_folder = leftover_test_vault_folder("hidden-folders");
        let vault_file_path = vault_folder.join("Seeds.md");
        write_leftover_test_file(&vault_file_path, b"- Tomato\n", 120);
        let leftover_saving_file_path =
            write_leftover_saving_file(&vault_file_path, b"- Tomato\n- Carrot\n", 5);
        assert!(matches!(
            find_one_leftover_finding(&vault_folder),
            PapelizDesktopLeftoverSavingFileFinding::NewerChanges(_)
        ));
        // Either choice sends it to the vault's trash, named after its file; it's never found again.
        std::fs::create_dir_all(vault_folder.join(".trash")).unwrap();
        std::fs::rename(
            &leftover_saving_file_path,
            vault_folder.join(".trash").join("Seeds.md"),
        )
        .unwrap();
        assert!(find_papeliz_desktop_leftover_saving_files(&vault_folder).is_empty());
        std::fs::create_dir_all(vault_folder.join(".papeliz")).unwrap();
        let papeliz_folder_file_path = vault_folder.join(".papeliz").join("vault.json");
        write_leftover_test_file(&papeliz_folder_file_path, b"{}", 120);
        write_leftover_saving_file(&papeliz_folder_file_path, b"{\"a\":1}", 5);
        assert!(find_papeliz_desktop_leftover_saving_files(&vault_folder).is_empty());
    }

    #[test]
    fn the_newest_of_two_saving_files_for_one_note_is_offered_with_every_saving_file_of_that_note()
    {
        let vault_folder = leftover_test_vault_folder("two-for-one-note");
        let vault_file_path = vault_folder.join("Seeds.md");
        write_leftover_test_file(&vault_file_path, b"- Tomato\n", 300);
        // The newer one sorts first by path, so a pick of the last by path would take the older one.
        let newer_saving_file_path = write_leftover_saving_file_named(
            &vault_file_path,
            "000000000001",
            b"- Tomato\n- Carrot\n- Sunflower\n",
            5,
        );
        let same_saving_file_path =
            write_leftover_saving_file_named(&vault_file_path, "000000000002", b"- Tomato\n", 60);
        let older_saving_file_path = write_leftover_saving_file_named(
            &vault_file_path,
            "ffffffffffff",
            b"- Tomato\n- Carrot\n",
            120,
        );
        let leftover_saving_file_findings =
            find_papeliz_desktop_leftover_saving_files(&vault_folder);
        let findings_in_path_order: Vec<&PathBuf> = leftover_saving_file_findings
            .iter()
            .map(|(found_path, _)| found_path)
            .collect();
        assert_eq!(
            findings_in_path_order,
            vec![
                &newer_saving_file_path,
                &same_saving_file_path,
                &older_saving_file_path
            ]
        );
        let vault_leftover_saving_files =
            gather_papeliz_desktop_vault_leftover_saving_files(&leftover_saving_file_findings);
        assert_eq!(
            vault_leftover_saving_files
                .newer_leftover_saving_files
                .len(),
            1,
            "{vault_leftover_saving_files:?}"
        );
        let newer_leftover_saving_file =
            &vault_leftover_saving_files.newer_leftover_saving_files[0];
        assert_eq!(
            PathBuf::from(&newer_leftover_saving_file.leftover_saving_file_path),
            newer_saving_file_path
        );
        let every_saving_file_path: Vec<PathBuf> = newer_leftover_saving_file
            .every_leftover_saving_file_path
            .iter()
            .map(PathBuf::from)
            .collect();
        assert_eq!(
            every_saving_file_path,
            vec![
                newer_saving_file_path,
                same_saving_file_path,
                older_saving_file_path
            ]
        );
        // They all go with the offer, so none is given back apart from it.
        assert!(vault_leftover_saving_files
            .other_leftover_saving_files
            .is_empty());
    }

    #[test]
    fn a_saving_file_this_run_is_still_writing_is_passed_over() {
        let vault_folder = leftover_test_vault_folder("still-writing");
        let vault_file_path = vault_folder.join("Seeds.md");
        write_leftover_test_file(&vault_file_path, b"- Tomato\n", 120);
        let saving_file_path =
            write_leftover_saving_file(&vault_file_path, b"- Tomato\n- Carrot\n", 5);
        let saving_file_being_written =
            PapelizDesktopSavingFileBeingWritten::begin(&saving_file_path);
        assert!(find_papeliz_desktop_leftover_saving_files(&vault_folder).is_empty());
        drop(saving_file_being_written);
        assert!(matches!(
            find_one_leftover_finding(&vault_folder),
            PapelizDesktopLeftoverSavingFileFinding::NewerChanges(_)
        ));
    }

    #[test]
    fn a_newer_saving_file_that_isnt_text_is_given_back_as_not_text() {
        let vault_folder = leftover_test_vault_folder("not-text");
        let vault_file_path = vault_folder.join("Seeds.md");
        write_leftover_test_file(&vault_file_path, b"- Tomato\n", 120);
        let not_text_saving_file_path =
            write_leftover_saving_file(&vault_file_path, &[0x2d, 0x20, 0xff, 0xfe, 0x41, 0x0a], 5);
        let leftover_saving_file_findings =
            find_papeliz_desktop_leftover_saving_files(&vault_folder);
        assert_eq!(leftover_saving_file_findings.len(), 1);
        assert_eq!(
            leftover_saving_file_findings[0].1,
            PapelizDesktopLeftoverSavingFileFinding::NotText("Seeds.md".to_string())
        );
        let vault_leftover_saving_files =
            gather_papeliz_desktop_vault_leftover_saving_files(&leftover_saving_file_findings);
        assert!(vault_leftover_saving_files
            .newer_leftover_saving_files
            .is_empty());
        assert_eq!(
            vault_leftover_saving_files.other_leftover_saving_files,
            vec![PapelizDesktopOtherLeftoverSavingFile {
                leftover_saving_file_path: not_text_saving_file_path.to_string_lossy().into_owned(),
                vault_file_relative_path: Some("Seeds.md".to_string()),
                leftover_saving_file_kind: PapelizDesktopLeftoverSavingFileKind::NotText,
                matched_vault_file_count: 1,
            }]
        );
    }

    // A file another program holds open without sharing can't be read now; its saving file comes back as unreadable,
    // with its one file, and holds newer typing again once the file can be read.
    #[cfg(windows)]
    #[test]
    fn a_saving_file_whose_file_cant_be_read_now_is_given_back_with_its_one_file() {
        use std::os::windows::fs::OpenOptionsExt;
        let vault_folder = leftover_test_vault_folder("unreadable");
        let vault_file_path = vault_folder.join("Seeds.md");
        write_leftover_test_file(&vault_file_path, b"- Tomato\n", 120);
        let saving_file_path =
            write_leftover_saving_file(&vault_file_path, b"- Tomato\n- Carrot\n", 5);
        let vault_file_held_open = std::fs::OpenOptions::new()
            .read(true)
            .share_mode(0)
            .open(&vault_file_path)
            .unwrap();
        assert_eq!(
            find_one_leftover_finding(&vault_folder),
            PapelizDesktopLeftoverSavingFileFinding::Unreadable("Seeds.md".to_string())
        );
        assert_eq!(
            gather_papeliz_desktop_vault_leftover_saving_files(
                &find_papeliz_desktop_leftover_saving_files(&vault_folder)
            )
            .other_leftover_saving_files,
            vec![PapelizDesktopOtherLeftoverSavingFile {
                leftover_saving_file_path: saving_file_path.to_string_lossy().into_owned(),
                vault_file_relative_path: Some("Seeds.md".to_string()),
                leftover_saving_file_kind: PapelizDesktopLeftoverSavingFileKind::Unreadable,
                matched_vault_file_count: 1,
            }]
        );
        drop(vault_file_held_open);
        assert!(matches!(
            find_one_leftover_finding(&vault_folder),
            PapelizDesktopLeftoverSavingFileFinding::NewerChanges(_)
        ));
    }

    #[test]
    fn only_a_saving_files_own_name_shape_counts() {
        assert_eq!(
            read_papeliz_desktop_leftover_saving_file_name_hash(
                ".0a1b2c3d-00112233aabb.papeliz-saving"
            ),
            Some(0x0a1b_2c3d)
        );
        for other_file_name in [
            "Plan.md.papeliz-saving",
            ".0a1b2c3d-00112233aab.papeliz-saving",
            ".0a1b2c3g-00112233aabb.papeliz-saving",
            "0a1b2c3d-00112233aabb.papeliz-saving",
            ".0a1b2c3d-00112233aabb.papeliz-saving.md",
        ] {
            assert_eq!(
                read_papeliz_desktop_leftover_saving_file_name_hash(other_file_name),
                None,
                "{other_file_name}"
            );
        }
    }

    #[test]
    fn streaming_leftover_comparison_handles_utf8_across_chunk_boundaries_and_enforces_text_byte_cap(
    ) {
        let vault_folder = leftover_test_vault_folder("streaming-utf8-and-cap");
        let vault_file_path = vault_folder.join("Unicode.md");
        write_leftover_test_file(&vault_file_path, b"old\n", 120);

        // Multi-byte UTF-8 (2-, 3-, and 4-byte characters) split across tiny 3-byte chunks.
        let valid_multibyte_text = "café — 日本語 🌱 done\n";
        let valid_saving_file_path = write_leftover_saving_file_named(
            &vault_file_path,
            "0000000000a1",
            valid_multibyte_text.as_bytes(),
            5,
        );
        assert!(matches!(
            judge_papeliz_desktop_leftover_saving_file_with_limits(
                &vault_folder,
                &valid_saving_file_path,
                std::slice::from_ref(&vault_file_path),
                3,
                1024,
            ),
            PapelizDesktopLeftoverSavingFileFinding::NewerChanges(_)
        ));

        // Truncated 4-byte sequence at EOF across chunk boundaries is classified as NotText.
        let truncated_utf8_bytes = [b'a', b'b', b'c', 0xF0, 0x9F, 0x98];
        let truncated_saving_file_path = write_leftover_saving_file_named(
            &vault_file_path,
            "0000000000a2",
            &truncated_utf8_bytes,
            5,
        );
        assert_eq!(
            judge_papeliz_desktop_leftover_saving_file_with_limits(
                &vault_folder,
                &truncated_saving_file_path,
                std::slice::from_ref(&vault_file_path),
                2,
                1024,
            ),
            PapelizDesktopLeftoverSavingFileFinding::NotText("Unicode.md".to_string())
        );

        // A valid UTF-8 leftover file exceeding the text byte cap is classified as NotText.
        let oversized_saving_file_path =
            write_leftover_saving_file_named(&vault_file_path, "0000000000a3", &vec![b'x'; 256], 5);
        assert_eq!(
            judge_papeliz_desktop_leftover_saving_file_with_limits(
                &vault_folder,
                &oversized_saving_file_path,
                std::slice::from_ref(&vault_file_path),
                16,
                128,
            ),
            PapelizDesktopLeftoverSavingFileFinding::NotText("Unicode.md".to_string())
        );
    }

    #[test]
    fn scoped_leftover_walk_skips_denied_subdirectories_and_denied_files() {
        let vault_folder = leftover_test_vault_folder("scoped-walk");
        let allowed_folder = vault_folder.join("Notes");
        let denied_app_folder = vault_folder
            .join("AppData")
            .join("Local")
            .join("com.papeliz.desktop");
        std::fs::create_dir_all(&allowed_folder).unwrap();
        std::fs::create_dir_all(&denied_app_folder).unwrap();

        let allowed_note_path = allowed_folder.join("Seeds.md");
        write_leftover_test_file(&allowed_note_path, b"- Tomato\n", 120);
        let allowed_saving_path =
            write_leftover_saving_file(&allowed_note_path, b"- Tomato\n- Basil\n", 5);

        let denied_state_path = denied_app_folder.join("papeliz-desktop-running-mark.json");
        write_leftover_test_file(&denied_state_path, b"{}", 120);
        let _denied_saving_path =
            write_leftover_saving_file(&denied_state_path, b"{\"running\":true}", 5);

        let findings =
            find_papeliz_desktop_leftover_saving_files_in_scope(&vault_folder, |candidate_path| {
                !candidate_path.starts_with(&denied_app_folder)
            });
        assert_eq!(findings.len(), 1);
        assert_eq!(findings[0].0, allowed_saving_path);
        assert!(matches!(
            findings[0].1,
            PapelizDesktopLeftoverSavingFileFinding::NewerChanges(_)
        ));
    }
}
