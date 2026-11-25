// Text the native side keeps where only it can read and write it: string values under this Windows
// account's own registry (HKEY_CURRENT_USER). The page's file access can't reach the registry, so a
// script in a note can't plant what is kept here: the subscription programs' picks and the remembered
// vault folders.

#[cfg(windows)]
fn wide_text_with_end(plain_text: &str) -> Vec<u16> {
    plain_text
        .encode_utf16()
        .chain(std::iter::once(0))
        .collect()
}

// One string value, or None when the key or the value isn't there, is empty, or isn't text.
#[cfg(windows)]
pub(crate) fn read_papeliz_desktop_registry_text(
    registry_key_path: &str,
    registry_value_name: &str,
) -> Option<String> {
    use windows::core::PCWSTR;
    use windows::Win32::Foundation::{ERROR_MORE_DATA, ERROR_SUCCESS};
    use windows::Win32::System::Registry::{RegGetValueW, HKEY_CURRENT_USER, RRF_RT_REG_SZ};

    let registry_key_path_wide_text = wide_text_with_end(registry_key_path);
    let registry_value_name_wide_text = wide_text_with_end(registry_value_name);
    // The value can grow between asking its size and reading it, so a read that finds it longer asks
    // again, a few times at most.
    for _ in 0..3 {
        let mut registry_text_byte_count: u32 = 0;
        let size_answer = unsafe {
            RegGetValueW(
                HKEY_CURRENT_USER,
                PCWSTR(registry_key_path_wide_text.as_ptr()),
                PCWSTR(registry_value_name_wide_text.as_ptr()),
                RRF_RT_REG_SZ,
                None,
                None,
                Some(&mut registry_text_byte_count),
            )
        };
        if size_answer != ERROR_SUCCESS || registry_text_byte_count < 2 {
            return None;
        }
        let mut registry_wide_text = vec![0u16; (registry_text_byte_count as usize).div_ceil(2)];
        let mut registry_buffer_byte_count = (registry_wide_text.len() * 2) as u32;
        let read_answer = unsafe {
            RegGetValueW(
                HKEY_CURRENT_USER,
                PCWSTR(registry_key_path_wide_text.as_ptr()),
                PCWSTR(registry_value_name_wide_text.as_ptr()),
                RRF_RT_REG_SZ,
                None,
                Some(registry_wide_text.as_mut_ptr().cast()),
                Some(&mut registry_buffer_byte_count),
            )
        };
        if read_answer == ERROR_MORE_DATA {
            continue;
        }
        if read_answer != ERROR_SUCCESS {
            return None;
        }
        let registry_text_length = registry_wide_text
            .iter()
            .position(|wide_character| *wide_character == 0)
            .unwrap_or(registry_wide_text.len());
        let registry_text = String::from_utf16(&registry_wide_text[..registry_text_length]).ok()?;
        return (!registry_text.is_empty()).then_some(registry_text);
    }
    None
}

// Writes one string value, making the key if it isn't there yet.
#[cfg(windows)]
pub(crate) fn write_papeliz_desktop_registry_text(
    registry_key_path: &str,
    registry_value_name: &str,
    registry_text: &str,
) -> Result<(), String> {
    use windows::core::PCWSTR;
    use windows::Win32::Foundation::ERROR_SUCCESS;
    use windows::Win32::System::Registry::{RegSetKeyValueW, HKEY_CURRENT_USER, REG_SZ};

    let registry_key_path_wide_text = wide_text_with_end(registry_key_path);
    let registry_value_name_wide_text = wide_text_with_end(registry_value_name);
    let registry_text_wide_text = wide_text_with_end(registry_text);
    let write_answer = unsafe {
        RegSetKeyValueW(
            HKEY_CURRENT_USER,
            PCWSTR(registry_key_path_wide_text.as_ptr()),
            PCWSTR(registry_value_name_wide_text.as_ptr()),
            REG_SZ.0,
            Some(registry_text_wide_text.as_ptr().cast()),
            (registry_text_wide_text.len() * 2) as u32,
        )
    };
    if write_answer != ERROR_SUCCESS {
        return Err(format!(
            "Papeliz couldn't keep this in Windows' registry (Windows error {}).",
            write_answer.0
        ));
    }
    Ok(())
}

// Every test key sits under this one, apart from the app's own `Software\Papeliz\Desktop`.
#[cfg(all(windows, test))]
pub(crate) const PAPELIZ_DESKTOP_TEST_REGISTRY_KEY_PATH_START: &str =
    r"Software\Papeliz\Desktop Tests\";

// A test's own key, with whatever it holds, once the test ends. Only a key under the tests' own key is
// ever removed.
#[cfg(all(windows, test))]
pub(crate) fn remove_papeliz_desktop_test_registry_key(test_registry_key_path: &str) {
    use windows::core::PCWSTR;
    use windows::Win32::System::Registry::{RegDeleteTreeW, HKEY_CURRENT_USER};

    assert!(
        test_registry_key_path.starts_with(PAPELIZ_DESKTOP_TEST_REGISTRY_KEY_PATH_START)
            && test_registry_key_path.len() > PAPELIZ_DESKTOP_TEST_REGISTRY_KEY_PATH_START.len(),
        "only a test's own key is removed: {test_registry_key_path}"
    );
    use windows::Win32::System::Registry::RegDeleteKeyW;

    let test_registry_key_path_wide_text = wide_text_with_end(test_registry_key_path);
    // The key, its values and any keys under it.
    let _ = unsafe {
        RegDeleteTreeW(
            HKEY_CURRENT_USER,
            PCWSTR(test_registry_key_path_wide_text.as_ptr()),
        )
    };
    let _ = unsafe {
        RegDeleteKeyW(
            HKEY_CURRENT_USER,
            PCWSTR(test_registry_key_path_wide_text.as_ptr()),
        )
    };
    // The tests' own key too, once no test's key is left under it: Windows refuses to remove a key that
    // still holds one, so a test running beside this one keeps its key.
    let tests_registry_key_path_wide_text =
        wide_text_with_end(PAPELIZ_DESKTOP_TEST_REGISTRY_KEY_PATH_START.trim_end_matches('\\'));
    let _ = unsafe {
        RegDeleteKeyW(
            HKEY_CURRENT_USER,
            PCWSTR(tests_registry_key_path_wide_text.as_ptr()),
        )
    };
}

// A test's own key under the tests' key, removed when the value goes out of use, even when the test
// fails.
#[cfg(all(windows, test))]
pub(crate) struct PapelizDesktopTestRegistryKey {
    pub(crate) test_registry_key_path: String,
}

#[cfg(all(windows, test))]
impl PapelizDesktopTestRegistryKey {
    // A key no other test or run uses: the test's name, this process and the time.
    pub(crate) fn new(test_registry_key_name: &str) -> Self {
        let test_run_nanoseconds = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|time_since_1970| time_since_1970.as_nanos())
            .unwrap_or(0);
        PapelizDesktopTestRegistryKey {
            test_registry_key_path: format!(
                "{PAPELIZ_DESKTOP_TEST_REGISTRY_KEY_PATH_START}{test_registry_key_name} {} {test_run_nanoseconds}",
                std::process::id()
            ),
        }
    }
}

#[cfg(all(windows, test))]
impl Drop for PapelizDesktopTestRegistryKey {
    fn drop(&mut self) {
        remove_papeliz_desktop_test_registry_key(&self.test_registry_key_path);
    }
}

#[cfg(all(windows, test))]
mod tests {
    use super::*;

    #[test]
    fn a_value_is_kept_read_back_replaced_and_gone_with_its_test_key() {
        let test_registry_key = PapelizDesktopTestRegistryKey::new("text store");
        let test_registry_key_path = test_registry_key.test_registry_key_path.clone();
        assert_eq!(
            read_papeliz_desktop_registry_text(&test_registry_key_path, "kept-text"),
            None
        );

        write_papeliz_desktop_registry_text(
            &test_registry_key_path,
            "kept-text",
            "first, with é and 日本",
        )
        .unwrap();
        assert_eq!(
            read_papeliz_desktop_registry_text(&test_registry_key_path, "kept-text").as_deref(),
            Some("first, with é and 日本")
        );
        // A long value reads back whole.
        let long_registry_text = "C:\\Notes\\a folder\\".repeat(2_000);
        write_papeliz_desktop_registry_text(
            &test_registry_key_path,
            "kept-text",
            &long_registry_text,
        )
        .unwrap();
        assert_eq!(
            read_papeliz_desktop_registry_text(&test_registry_key_path, "kept-text"),
            Some(long_registry_text)
        );
        // An empty value reads as nothing, and another value name is its own.
        write_papeliz_desktop_registry_text(&test_registry_key_path, "kept-text", "").unwrap();
        assert_eq!(
            read_papeliz_desktop_registry_text(&test_registry_key_path, "kept-text"),
            None
        );
        assert_eq!(
            read_papeliz_desktop_registry_text(&test_registry_key_path, "other-text"),
            None
        );

        // The test's key goes when the test ends.
        write_papeliz_desktop_registry_text(&test_registry_key_path, "kept-text", "last").unwrap();
        drop(test_registry_key);
        assert_eq!(
            read_papeliz_desktop_registry_text(&test_registry_key_path, "kept-text"),
            None
        );
    }

    #[test]
    #[should_panic(expected = "only a test's own key is removed")]
    fn the_apps_own_key_is_never_removed_by_a_test() {
        remove_papeliz_desktop_test_registry_key(r"Software\Papeliz\Desktop");
    }
}
