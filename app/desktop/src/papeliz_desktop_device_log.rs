// Papeliz's log on this device: a text file in the app's own local data folder, a line for each thing worth
// knowing later (an unclean stop and its reason, a file Sync held, restored or kept, a save that failed,
// Sync's problems). A line is a time, a kind and a few words; the page writes no note text, key, token,
// grant, email address or account ID into one, and nothing here sends it anywhere.
//
// The file is capped at 1 MB. When a line would pass that, the file becomes the older one (one older file
// is kept, the one before it replaced) and a new file starts.

use std::fs::OpenOptions;
use std::io::Write;
use std::path::PathBuf;
use std::sync::Mutex;

use tauri::State;

const PAPELIZ_DESKTOP_DEVICE_LOG_FILE_NAME: &str = "papeliz-device-log.txt";
const PAPELIZ_DESKTOP_DEVICE_LOG_OLDER_FILE_NAME: &str = "papeliz-device-log.older.txt";
pub(crate) const PAPELIZ_DESKTOP_DEVICE_LOG_BYTE_CAP: u64 = 1024 * 1024;
// A line's words are cut here; a kind is a short lowercase name with hyphens.
const PAPELIZ_DESKTOP_DEVICE_LOG_WORDS_LONGEST_CHARACTERS: usize = 600;
const PAPELIZ_DESKTOP_DEVICE_LOG_KIND_LONGEST_CHARACTERS: usize = 40;

pub(crate) struct PapelizDesktopDeviceLog {
    device_log_folder_path: PathBuf,
    // One line at a time, from every window and from the app itself.
    device_log_write_lock: Mutex<()>,
}

impl PapelizDesktopDeviceLog {
    pub(crate) fn new(device_log_folder_path: PathBuf) -> Self {
        Self {
            device_log_folder_path,
            device_log_write_lock: Mutex::new(()),
        }
    }

    fn device_log_file_path(&self) -> PathBuf {
        self.device_log_folder_path
            .join(PAPELIZ_DESKTOP_DEVICE_LOG_FILE_NAME)
    }

    // Adds one line, then flushes it to the disk, so a line written just before a power cut is kept.
    pub(crate) fn append_device_log_line(
        &self,
        device_log_kind: &str,
        device_log_words: &str,
        device_log_line_at: u64,
    ) -> std::io::Result<()> {
        let device_log_words = write_papeliz_desktop_home_folder_as_home(
            device_log_words,
            papeliz_desktop_home_folder_path().as_deref(),
        );
        let device_log_line = format_papeliz_desktop_device_log_line(
            device_log_kind,
            &device_log_words,
            device_log_line_at,
        );
        let _device_log_write_guard = self
            .device_log_write_lock
            .lock()
            .unwrap_or_else(|poisoned_lock| poisoned_lock.into_inner());
        std::fs::create_dir_all(&self.device_log_folder_path)?;
        let device_log_file_path = self.device_log_file_path();
        let device_log_byte_count = std::fs::metadata(&device_log_file_path)
            .map(|device_log_file_info| device_log_file_info.len())
            .unwrap_or(0);
        if device_log_byte_count > 0
            && device_log_byte_count + device_log_line.len() as u64
                > PAPELIZ_DESKTOP_DEVICE_LOG_BYTE_CAP
        {
            std::fs::rename(
                &device_log_file_path,
                self.device_log_folder_path
                    .join(PAPELIZ_DESKTOP_DEVICE_LOG_OLDER_FILE_NAME),
            )?;
        }
        let mut device_log_file = OpenOptions::new()
            .create(true)
            .append(true)
            .open(&device_log_file_path)?;
        device_log_file.write_all(device_log_line.as_bytes())?;
        device_log_file.sync_data()
    }

    // The whole log, the older file first, for the page's Device Log window. A file not made yet reads as
    // empty.
    pub(crate) fn read_device_log_text(&self) -> std::io::Result<String> {
        let _device_log_write_guard = self
            .device_log_write_lock
            .lock()
            .unwrap_or_else(|poisoned_lock| poisoned_lock.into_inner());
        let read_device_log_file_text =
            |device_log_file_path: PathBuf| match std::fs::read(device_log_file_path) {
                Ok(device_log_file_bytes) => {
                    Ok(String::from_utf8_lossy(&device_log_file_bytes).into_owned())
                }
                Err(read_error) if read_error.kind() == std::io::ErrorKind::NotFound => {
                    Ok(String::new())
                }
                Err(read_error) => Err(read_error),
            };
        let older_device_log_text = read_device_log_file_text(
            self.device_log_folder_path
                .join(PAPELIZ_DESKTOP_DEVICE_LOG_OLDER_FILE_NAME),
        )?;
        let current_device_log_text = read_device_log_file_text(self.device_log_file_path())?;
        Ok(format!("{older_device_log_text}{current_device_log_text}"))
    }
}

// The person's home folder, which a raw error's words may carry inside an absolute path.
fn papeliz_desktop_home_folder_path() -> Option<String> {
    std::env::var("USERPROFILE")
        .or_else(|_| std::env::var("HOME"))
        .ok()
        .filter(|home_folder_path| home_folder_path.len() > 3)
}

fn fold_comparable_path_text(path_text: &str) -> Vec<(char, usize, usize)> {
    let mut folded_characters = Vec::with_capacity(path_text.len());
    for (original_char_index, original_character) in path_text.chars().enumerate() {
        if original_character == '/' {
            folded_characters.push(('\\', original_char_index, original_char_index + 1));
        } else {
            for lowered_character in original_character.to_lowercase() {
                folded_characters.push((
                    lowered_character,
                    original_char_index,
                    original_char_index + 1,
                ));
            }
        }
    }
    folded_characters
}

fn is_home_prefix_leading_boundary(
    words_characters: &[char],
    match_start_index: usize,
    home_starts_with_windows_drive: bool,
) -> Option<usize> {
    if match_start_index == 0 {
        return Some(0);
    }
    // Treat `\\?\C:\Users\...` as a single home prefix starting at `\\?\`.
    if home_starts_with_windows_drive
        && match_start_index >= 4
        && words_characters[match_start_index - 4..match_start_index] == ['\\', '\\', '?', '\\']
    {
        return Some(match_start_index - 4);
    }
    let previous_character = words_characters[match_start_index - 1];
    let is_valid_separator = previous_character.is_whitespace()
        || matches!(
            previous_character,
            ':' | '(' | '[' | '{' | '"' | '\'' | '“' | '‘' | ',' | ';' | '=' | '<'
        );
    is_valid_separator.then_some(match_start_index)
}

fn is_home_prefix_trailing_boundary(words_characters: &[char], match_end_index: usize) -> bool {
    if match_end_index >= words_characters.len() {
        return true;
    }
    let next_character = words_characters[match_end_index];
    if next_character == '\\' || next_character == '/' || next_character.is_whitespace() {
        return true;
    }
    if matches!(
        next_character,
        '"' | '\'' | '”' | '’' | ')' | ']' | '}' | '>' | ',' | ';' | ':'
    ) {
        return true;
    }
    if next_character == '.'
        && (match_end_index + 1 == words_characters.len()
            || words_characters[match_end_index + 1].is_whitespace())
    {
        return true;
    }
    false
}

// Every mention of the home folder becomes `<home>`, in either slash and any letter case (including
// non-ASCII account names), enforcing path-separator boundaries so sibling folder prefixes stay intact.
fn write_papeliz_desktop_home_folder_as_home(
    device_log_words: &str,
    home_folder_path: Option<&str>,
) -> String {
    let Some(home_folder_path) = home_folder_path else {
        return device_log_words.to_string();
    };
    let trimmed_home_folder_path = home_folder_path.trim_end_matches(['\\', '/']);
    if trimmed_home_folder_path.is_empty() {
        return device_log_words.to_string();
    }
    let comparable_home_characters: Vec<char> = fold_comparable_path_text(trimmed_home_folder_path)
        .into_iter()
        .map(|(folded_character, _, _)| folded_character)
        .collect();
    if comparable_home_characters.is_empty() {
        return device_log_words.to_string();
    }
    let home_starts_with_windows_drive =
        trimmed_home_folder_path
            .as_bytes()
            .get(0..2)
            .is_some_and(|prefix_bytes| {
                prefix_bytes[0].is_ascii_alphabetic() && prefix_bytes[1] == b':'
            });
    let words_characters: Vec<char> = device_log_words.chars().collect();
    let folded_words = fold_comparable_path_text(device_log_words);

    // Map each original character index to its starting index in `folded_words`.
    let mut folded_start_by_original_index = vec![folded_words.len(); words_characters.len() + 1];
    for (folded_index, (_, original_start_index, _)) in folded_words.iter().enumerate() {
        if folded_start_by_original_index[*original_start_index] == folded_words.len() {
            folded_start_by_original_index[*original_start_index] = folded_index;
        }
    }

    let mut words_with_home = String::with_capacity(device_log_words.len());
    let mut original_char_index = 0;
    while original_char_index < words_characters.len() {
        let folded_start = folded_start_by_original_index[original_char_index];
        let matched_original_end = if folded_start + comparable_home_characters.len()
            <= folded_words.len()
            && folded_words[folded_start..folded_start + comparable_home_characters.len()]
                .iter()
                .zip(&comparable_home_characters)
                .all(|((word_char, _, _), home_char)| word_char == home_char)
        {
            let last_matched_folded =
                folded_words[folded_start + comparable_home_characters.len() - 1];
            let next_folded_is_same_original_char = folded_words
                .get(folded_start + comparable_home_characters.len())
                .is_some_and(|(_, next_original_start, _)| {
                    *next_original_start == last_matched_folded.1
                });
            if !next_folded_is_same_original_char
                && is_home_prefix_trailing_boundary(&words_characters, last_matched_folded.2)
            {
                is_home_prefix_leading_boundary(
                    &words_characters,
                    original_char_index,
                    home_starts_with_windows_drive,
                )
                .map(|replacement_start| (replacement_start, last_matched_folded.2))
            } else {
                None
            }
        } else {
            None
        };

        if let Some((replacement_start, matched_end_index)) = matched_original_end {
            // If `\\?\` was just written right before the drive-letter match, trim it so `\\?\C:\Users\...` becomes `<home>`.
            if replacement_start < original_char_index {
                let prefix_chars_to_pop = original_char_index - replacement_start;
                for _ in 0..prefix_chars_to_pop {
                    words_with_home.pop();
                }
            }
            words_with_home.push_str("<home>");
            original_char_index = matched_end_index;
        } else {
            words_with_home.push(words_characters[original_char_index]);
            original_char_index += 1;
        }
    }
    words_with_home
}

// "2026-11-25T04:31:02.123Z unclean-stop Papeliz stopped uncleanly: …", one line ending in a newline.
fn format_papeliz_desktop_device_log_line(
    device_log_kind: &str,
    device_log_words: &str,
    device_log_line_at: u64,
) -> String {
    let device_log_kind: String = device_log_kind
        .chars()
        .map(|kind_character| kind_character.to_ascii_lowercase())
        .filter(|kind_character| {
            kind_character.is_ascii_lowercase()
                || kind_character.is_ascii_digit()
                || *kind_character == '-'
        })
        .take(PAPELIZ_DESKTOP_DEVICE_LOG_KIND_LONGEST_CHARACTERS)
        .collect();
    let device_log_kind = if device_log_kind.is_empty() {
        "note".to_string()
    } else {
        device_log_kind
    };
    let device_log_words: String = device_log_words
        .chars()
        .map(|words_character| {
            if words_character.is_control() {
                ' '
            } else {
                words_character
            }
        })
        .take(PAPELIZ_DESKTOP_DEVICE_LOG_WORDS_LONGEST_CHARACTERS)
        .collect();
    format!(
        "{} {device_log_kind} {}\n",
        format_papeliz_desktop_utc_time(device_log_line_at),
        device_log_words.trim()
    )
}

// The UTC date of a time in milliseconds since 1970: (year, month, day, milliseconds into the day). The
// civil-from-days steps of Howard Hinnant's date algorithms, so no date library is needed.
fn papeliz_desktop_utc_calendar_parts(unix_milliseconds: u64) -> (u64, u64, u64, u64) {
    const DAY_MILLISECONDS: u64 = 86_400_000;
    let days_since_1970 = (unix_milliseconds / DAY_MILLISECONDS) as i64;
    let day_milliseconds = unix_milliseconds % DAY_MILLISECONDS;
    let shifted_days = days_since_1970 + 719_468;
    let era = shifted_days.div_euclid(146_097);
    let day_of_era = shifted_days - era * 146_097;
    let year_of_era =
        (day_of_era - day_of_era / 1_460 + day_of_era / 36_524 - day_of_era / 146_096) / 365;
    let day_of_year = day_of_era - (365 * year_of_era + year_of_era / 4 - year_of_era / 100);
    let shifted_month = (5 * day_of_year + 2) / 153;
    let calendar_day = day_of_year - (153 * shifted_month + 2) / 5 + 1;
    let calendar_month = if shifted_month < 10 {
        shifted_month + 3
    } else {
        shifted_month - 9
    };
    let calendar_year = year_of_era + era * 400 + i64::from(calendar_month <= 2);
    (
        calendar_year as u64,
        calendar_month as u64,
        calendar_day as u64,
        day_milliseconds,
    )
}

pub(crate) fn format_papeliz_desktop_utc_time(unix_milliseconds: u64) -> String {
    let (calendar_year, calendar_month, calendar_day, day_milliseconds) =
        papeliz_desktop_utc_calendar_parts(unix_milliseconds);
    format!(
        "{calendar_year:04}-{calendar_month:02}-{calendar_day:02}T{:02}:{:02}:{:02}.{:03}Z",
        day_milliseconds / 3_600_000,
        day_milliseconds / 60_000 % 60,
        day_milliseconds / 1_000 % 60,
        day_milliseconds % 1_000
    )
}

pub(crate) fn papeliz_desktop_now_milliseconds() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|since_1970| since_1970.as_millis() as u64)
        .unwrap_or(0)
}

// A line from the page. The page has already left out anything private; here the line is kept to one
// line and its kind to a short name.
#[tauri::command]
pub async fn append_papeliz_desktop_device_log_line(
    device_log: State<'_, PapelizDesktopDeviceLog>,
    device_log_kind: String,
    device_log_words: String,
) -> Result<(), String> {
    device_log
        .append_device_log_line(
            &device_log_kind,
            &device_log_words,
            papeliz_desktop_now_milliseconds(),
        )
        .map_err(|device_log_error| device_log_error.to_string())
}

// The page's Device Log window reads the whole log, the older file first.
#[tauri::command]
pub async fn read_papeliz_desktop_device_log_text(
    device_log: State<'_, PapelizDesktopDeviceLog>,
) -> Result<String, String> {
    device_log
        .read_device_log_text()
        .map_err(|device_log_error| device_log_error.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::Path;

    #[test]
    fn a_line_is_a_utc_time_a_kind_and_its_words_on_one_line() {
        assert_eq!(
            format_papeliz_desktop_device_log_line(
                "unclean-stop",
                "Papeliz stopped\nuncleanly",
                1_786_000_000_123
            ),
            "2026-08-06T07:06:40.123Z unclean-stop Papeliz stopped uncleanly\n"
        );
        assert_eq!(
            format_papeliz_desktop_device_log_line("Bad Kind!", "words", 0),
            "1970-01-01T00:00:00.000Z badkind words\n"
        );
        assert_eq!(
            format_papeliz_desktop_device_log_line("", "words", 0),
            "1970-01-01T00:00:00.000Z note words\n"
        );
    }

    #[test]
    fn the_home_folder_in_a_raw_error_is_written_as_home() {
        assert_eq!(
            write_papeliz_desktop_home_folder_as_home(
                r"forbidden path: C:\Users\Someone\Documents\Garden\Plan.md",
                Some(r"C:\Users\Someone")
            ),
            r"forbidden path: <home>\Documents\Garden\Plan.md"
        );
        assert_eq!(
            write_papeliz_desktop_home_folder_as_home(
                r"c:/users/someone/x and C:\USERS\SOMEONE",
                Some(r"C:\Users\Someone\")
            ),
            "<home>/x and <home>"
        );
        assert_eq!(
            write_papeliz_desktop_home_folder_as_home("no path here", Some(r"C:\Users\Someone")),
            "no path here"
        );
        assert_eq!(
            write_papeliz_desktop_home_folder_as_home(r"C:\Users\Someone", None),
            r"C:\Users\Someone"
        );
        // Sibling prefixes are not mangled because a path-separator boundary is enforced.
        assert_eq!(
            write_papeliz_desktop_home_folder_as_home(
                r"C:\Users\SomeoneElse\Notes and C:\Users\Someone2\Plan.md and C:\Users\Someone.Backup\x",
                Some(r"C:\Users\Someone")
            ),
            r"C:\Users\SomeoneElse\Notes and C:\Users\Someone2\Plan.md and C:\Users\Someone.Backup\x"
        );
        // Non-ASCII Windows account names fold case-insensitively and verbatim `\\?\` prefixes redact cleanly.
        assert_eq!(
            write_papeliz_desktop_home_folder_as_home(
                r"failed at \\?\C:\USERS\JOSÉ\Documents\Plan.md and c:/users/josé.",
                Some(r"C:\Users\José")
            ),
            r"failed at <home>\Documents\Plan.md and <home>."
        );
        // Empty or slash-only home values never loop or alter the text.
        assert_eq!(
            write_papeliz_desktop_home_folder_as_home(r"C:\Users\Someone", Some(r"\")),
            r"C:\Users\Someone"
        );
    }

    #[test]
    fn utc_dates_land_on_the_right_day_across_years_and_leap_days() {
        assert_eq!(
            format_papeliz_desktop_utc_time(951_782_400_000),
            "2000-02-29T00:00:00.000Z"
        );
        assert_eq!(
            format_papeliz_desktop_utc_time(1_798_761_599_999),
            "2026-12-31T23:59:59.999Z"
        );
        assert_eq!(
            format_papeliz_desktop_utc_time(1_798_761_600_000),
            "2027-01-01T00:00:00.000Z"
        );
    }

    #[test]
    fn the_log_starts_an_older_file_when_a_line_would_pass_1_mb() {
        let device_log_folder_path = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("target")
            .join("papeliz-desktop-device-log-tests")
            .join("rotation");
        std::fs::create_dir_all(&device_log_folder_path).unwrap();
        let device_log = PapelizDesktopDeviceLog::new(device_log_folder_path.clone());
        // Fill the current file to just under the cap, whatever an earlier run left.
        let device_log_file_path =
            device_log_folder_path.join(PAPELIZ_DESKTOP_DEVICE_LOG_FILE_NAME);
        std::fs::write(
            &device_log_file_path,
            vec![b'x'; (PAPELIZ_DESKTOP_DEVICE_LOG_BYTE_CAP - 10) as usize],
        )
        .unwrap();
        device_log
            .append_device_log_line("save-failed", "Vault “Garden”, Plan.md: Disk Full", 0)
            .unwrap();
        let older_device_log_bytes =
            std::fs::read(device_log_folder_path.join(PAPELIZ_DESKTOP_DEVICE_LOG_OLDER_FILE_NAME))
                .unwrap();
        assert_eq!(
            older_device_log_bytes.len() as u64,
            PAPELIZ_DESKTOP_DEVICE_LOG_BYTE_CAP - 10
        );
        assert_eq!(
            std::fs::read_to_string(&device_log_file_path).unwrap(),
            "1970-01-01T00:00:00.000Z save-failed Vault “Garden”, Plan.md: Disk Full\n"
        );
    }

    #[test]
    fn the_whole_log_reads_back_older_file_first_and_a_log_not_made_yet_reads_empty() {
        let device_log_tests_folder_path = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("target")
            .join("papeliz-desktop-device-log-tests");
        let since_1970_nanoseconds = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let device_log_folder_path =
            device_log_tests_folder_path.join(format!("read-back-{since_1970_nanoseconds}"));
        let device_log = PapelizDesktopDeviceLog::new(device_log_folder_path.clone());
        assert_eq!(device_log.read_device_log_text().unwrap(), "");
        std::fs::create_dir_all(&device_log_folder_path).unwrap();
        std::fs::write(
            device_log_folder_path.join(PAPELIZ_DESKTOP_DEVICE_LOG_OLDER_FILE_NAME),
            "1970-01-01T00:00:00.000Z sync-problem Older.\n",
        )
        .unwrap();
        device_log
            .append_device_log_line("save-failed", "Newer.", 1_000)
            .unwrap();
        assert_eq!(
            device_log.read_device_log_text().unwrap(),
            "1970-01-01T00:00:00.000Z sync-problem Older.\n1970-01-01T00:00:01.000Z save-failed Newer.\n"
        );
    }
}
