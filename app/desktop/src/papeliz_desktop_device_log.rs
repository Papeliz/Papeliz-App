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
        Self { device_log_folder_path, device_log_write_lock: Mutex::new(()) }
    }

    fn device_log_file_path(&self) -> PathBuf {
        self.device_log_folder_path.join(PAPELIZ_DESKTOP_DEVICE_LOG_FILE_NAME)
    }

    // Adds one line, then flushes it to the disk, so a line written just before a power cut is kept.
    pub(crate) fn append_device_log_line(&self, device_log_kind: &str, device_log_words: &str, device_log_line_at: u64) -> std::io::Result<()> {
        let device_log_words = write_papeliz_desktop_home_folder_as_home(device_log_words, papeliz_desktop_home_folder_path().as_deref());
        let device_log_line = format_papeliz_desktop_device_log_line(device_log_kind, &device_log_words, device_log_line_at);
        let _device_log_write_guard = self.device_log_write_lock.lock().unwrap_or_else(|poisoned_lock| poisoned_lock.into_inner());
        std::fs::create_dir_all(&self.device_log_folder_path)?;
        let device_log_file_path = self.device_log_file_path();
        let device_log_byte_count = std::fs::metadata(&device_log_file_path).map(|device_log_file_info| device_log_file_info.len()).unwrap_or(0);
        if device_log_byte_count > 0 && device_log_byte_count + device_log_line.len() as u64 > PAPELIZ_DESKTOP_DEVICE_LOG_BYTE_CAP {
            std::fs::rename(&device_log_file_path, self.device_log_folder_path.join(PAPELIZ_DESKTOP_DEVICE_LOG_OLDER_FILE_NAME))?;
        }
        let mut device_log_file = OpenOptions::new().create(true).append(true).open(&device_log_file_path)?;
        device_log_file.write_all(device_log_line.as_bytes())?;
        device_log_file.sync_data()
    }

    // The whole log, the older file first, for the page's Device Log window. A file not made yet reads as
    // empty.
    pub(crate) fn read_device_log_text(&self) -> std::io::Result<String> {
        let _device_log_write_guard = self.device_log_write_lock.lock().unwrap_or_else(|poisoned_lock| poisoned_lock.into_inner());
        let read_device_log_file_text = |device_log_file_path: PathBuf| match std::fs::read(device_log_file_path) {
            Ok(device_log_file_bytes) => Ok(String::from_utf8_lossy(&device_log_file_bytes).into_owned()),
            Err(read_error) if read_error.kind() == std::io::ErrorKind::NotFound => Ok(String::new()),
            Err(read_error) => Err(read_error),
        };
        let older_device_log_text = read_device_log_file_text(self.device_log_folder_path.join(PAPELIZ_DESKTOP_DEVICE_LOG_OLDER_FILE_NAME))?;
        let current_device_log_text = read_device_log_file_text(self.device_log_file_path())?;
        Ok(format!("{older_device_log_text}{current_device_log_text}"))
    }
}

// The person's home folder, which a raw error's words may carry inside an absolute path.
fn papeliz_desktop_home_folder_path() -> Option<String> {
    std::env::var("USERPROFILE").or_else(|_| std::env::var("HOME")).ok().filter(|home_folder_path| home_folder_path.len() > 3)
}

// Every mention of the home folder becomes `<home>`, in either slash and any letter case, so a line never names
// the account it ran under.
fn write_papeliz_desktop_home_folder_as_home(device_log_words: &str, home_folder_path: Option<&str>) -> String {
    let Some(home_folder_path) = home_folder_path else {
        return device_log_words.to_string();
    };
    let comparable_home_folder_path: Vec<char> = home_folder_path.trim_end_matches(['\\', '/']).chars().map(|home_character| comparable_path_character(home_character)).collect();
    let words_characters: Vec<char> = device_log_words.chars().collect();
    let mut words_with_home = String::with_capacity(device_log_words.len());
    let mut character_index = 0;
    while character_index < words_characters.len() {
        let is_home_here = words_characters.len() - character_index >= comparable_home_folder_path.len()
            && words_characters[character_index..character_index + comparable_home_folder_path.len()]
                .iter()
                .zip(&comparable_home_folder_path)
                .all(|(words_character, home_character)| comparable_path_character(*words_character) == *home_character);
        if is_home_here {
            words_with_home.push_str("<home>");
            character_index += comparable_home_folder_path.len();
        } else {
            words_with_home.push(words_characters[character_index]);
            character_index += 1;
        }
    }
    words_with_home
}

fn comparable_path_character(path_character: char) -> char {
    if path_character == '/' {
        '\\'
    } else {
        path_character.to_ascii_lowercase()
    }
}

// "2026-11-25T04:31:02.123Z unclean-stop Papeliz stopped uncleanly: …", one line ending in a newline.
fn format_papeliz_desktop_device_log_line(device_log_kind: &str, device_log_words: &str, device_log_line_at: u64) -> String {
    let device_log_kind: String = device_log_kind
        .chars()
        .map(|kind_character| kind_character.to_ascii_lowercase())
        .filter(|kind_character| kind_character.is_ascii_lowercase() || kind_character.is_ascii_digit() || *kind_character == '-')
        .take(PAPELIZ_DESKTOP_DEVICE_LOG_KIND_LONGEST_CHARACTERS)
        .collect();
    let device_log_kind = if device_log_kind.is_empty() { "note".to_string() } else { device_log_kind };
    let device_log_words: String = device_log_words
        .chars()
        .map(|words_character| if words_character.is_control() { ' ' } else { words_character })
        .take(PAPELIZ_DESKTOP_DEVICE_LOG_WORDS_LONGEST_CHARACTERS)
        .collect();
    format!("{} {device_log_kind} {}\n", format_papeliz_desktop_utc_time(device_log_line_at), device_log_words.trim())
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
    let year_of_era = (day_of_era - day_of_era / 1_460 + day_of_era / 36_524 - day_of_era / 146_096) / 365;
    let day_of_year = day_of_era - (365 * year_of_era + year_of_era / 4 - year_of_era / 100);
    let shifted_month = (5 * day_of_year + 2) / 153;
    let calendar_day = day_of_year - (153 * shifted_month + 2) / 5 + 1;
    let calendar_month = if shifted_month < 10 { shifted_month + 3 } else { shifted_month - 9 };
    let calendar_year = year_of_era + era * 400 + i64::from(calendar_month <= 2);
    (calendar_year as u64, calendar_month as u64, calendar_day as u64, day_milliseconds)
}

pub(crate) fn format_papeliz_desktop_utc_time(unix_milliseconds: u64) -> String {
    let (calendar_year, calendar_month, calendar_day, day_milliseconds) = papeliz_desktop_utc_calendar_parts(unix_milliseconds);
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
        .append_device_log_line(&device_log_kind, &device_log_words, papeliz_desktop_now_milliseconds())
        .map_err(|device_log_error| device_log_error.to_string())
}

// The page's Device Log window reads the whole log, the older file first.
#[tauri::command]
pub async fn read_papeliz_desktop_device_log_text(device_log: State<'_, PapelizDesktopDeviceLog>) -> Result<String, String> {
    device_log.read_device_log_text().map_err(|device_log_error| device_log_error.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::Path;

    #[test]
    fn a_line_is_a_utc_time_a_kind_and_its_words_on_one_line() {
        assert_eq!(
            format_papeliz_desktop_device_log_line("unclean-stop", "Papeliz stopped\nuncleanly", 1_786_000_000_123),
            "2026-08-06T07:06:40.123Z unclean-stop Papeliz stopped uncleanly\n"
        );
        assert_eq!(format_papeliz_desktop_device_log_line("Bad Kind!", "words", 0), "1970-01-01T00:00:00.000Z badkind words\n");
        assert_eq!(format_papeliz_desktop_device_log_line("", "words", 0), "1970-01-01T00:00:00.000Z note words\n");
    }

    #[test]
    fn the_home_folder_in_a_raw_error_is_written_as_home() {
        assert_eq!(
            write_papeliz_desktop_home_folder_as_home(r"forbidden path: C:\Users\Someone\Documents\Garden\Plan.md", Some(r"C:\Users\Someone")),
            r"forbidden path: <home>\Documents\Garden\Plan.md"
        );
        assert_eq!(write_papeliz_desktop_home_folder_as_home(r"c:/users/someone/x and C:\USERS\SOMEONE", Some(r"C:\Users\Someone\")), "<home>/x and <home>");
        assert_eq!(write_papeliz_desktop_home_folder_as_home("no path here", Some(r"C:\Users\Someone")), "no path here");
        assert_eq!(write_papeliz_desktop_home_folder_as_home(r"C:\Users\Someone", None), r"C:\Users\Someone");
    }

    #[test]
    fn utc_dates_land_on_the_right_day_across_years_and_leap_days() {
        assert_eq!(format_papeliz_desktop_utc_time(951_782_400_000), "2000-02-29T00:00:00.000Z");
        assert_eq!(format_papeliz_desktop_utc_time(1_798_761_599_999), "2026-12-31T23:59:59.999Z");
        assert_eq!(format_papeliz_desktop_utc_time(1_798_761_600_000), "2027-01-01T00:00:00.000Z");
    }

    #[test]
    fn the_log_starts_an_older_file_when_a_line_would_pass_1_mb() {
        let device_log_folder_path = Path::new(env!("CARGO_MANIFEST_DIR")).join("target").join("papeliz-desktop-device-log-tests").join("rotation");
        std::fs::create_dir_all(&device_log_folder_path).unwrap();
        let device_log = PapelizDesktopDeviceLog::new(device_log_folder_path.clone());
        // Fill the current file to just under the cap, whatever an earlier run left.
        let device_log_file_path = device_log_folder_path.join(PAPELIZ_DESKTOP_DEVICE_LOG_FILE_NAME);
        std::fs::write(&device_log_file_path, vec![b'x'; (PAPELIZ_DESKTOP_DEVICE_LOG_BYTE_CAP - 10) as usize]).unwrap();
        device_log.append_device_log_line("save-failed", "Vault “Garden”, Plan.md: Disk Full", 0).unwrap();
        let older_device_log_bytes = std::fs::read(device_log_folder_path.join(PAPELIZ_DESKTOP_DEVICE_LOG_OLDER_FILE_NAME)).unwrap();
        assert_eq!(older_device_log_bytes.len() as u64, PAPELIZ_DESKTOP_DEVICE_LOG_BYTE_CAP - 10);
        assert_eq!(
            std::fs::read_to_string(&device_log_file_path).unwrap(),
            "1970-01-01T00:00:00.000Z save-failed Vault “Garden”, Plan.md: Disk Full\n"
        );
    }

    #[test]
    fn the_whole_log_reads_back_older_file_first_and_a_log_not_made_yet_reads_empty() {
        let device_log_tests_folder_path = Path::new(env!("CARGO_MANIFEST_DIR")).join("target").join("papeliz-desktop-device-log-tests");
        let since_1970_nanoseconds = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos();
        let device_log_folder_path = device_log_tests_folder_path.join(format!("read-back-{since_1970_nanoseconds}"));
        let device_log = PapelizDesktopDeviceLog::new(device_log_folder_path.clone());
        assert_eq!(device_log.read_device_log_text().unwrap(), "");
        std::fs::create_dir_all(&device_log_folder_path).unwrap();
        std::fs::write(device_log_folder_path.join(PAPELIZ_DESKTOP_DEVICE_LOG_OLDER_FILE_NAME), "1970-01-01T00:00:00.000Z sync-problem Older.\n").unwrap();
        device_log.append_device_log_line("save-failed", "Newer.", 1_000).unwrap();
        assert_eq!(
            device_log.read_device_log_text().unwrap(),
            "1970-01-01T00:00:00.000Z sync-problem Older.\n1970-01-01T00:00:01.000Z save-failed Newer.\n"
        );
    }
}
