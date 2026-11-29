// The phone's own save screen for exports and backups: Android's Create Document, through the Storage
// Access Framework plugin. The page hands over the built file; the screen opens here with its name and
// type filled in, and the file is written where the person picks. The page never gets the picked
// file's address, so it can write only the one file the person has just chosen.

use serde::Deserialize;
use tauri::{AppHandle, Runtime};

// Files the save screen makes in Android's Downloads, its first place, have addresses that start so.
#[cfg(any(target_os = "android", test))]
const ANDROID_DOWNLOADS_DOCUMENT_URI_START: &str =
    "content://com.android.providers.downloads.documents/";

// Upper bound on one export file sent across mobile IPC (64 MiB decoded) so malformed or oversized
// exports fail cleanly before allocating heap buffers.
pub(crate) const PAPELIZ_MOBILE_EXPORT_MAX_FILE_BYTES: usize = 64 * 1024 * 1024;
const PAPELIZ_MOBILE_EXPORT_MAX_BASE64_TEXT_BYTES: usize =
    PAPELIZ_MOBILE_EXPORT_MAX_FILE_BYTES.div_ceil(3) * 4;
const PAPELIZ_MOBILE_EXPORT_MAX_FILE_NAME_BYTES: usize = 255;

// Exact export MIME types produced by Papeliz's export and backup flows.
const PAPELIZ_MOBILE_ALLOWED_EXPORT_MEDIA_TYPES: &[&str] = &[
    "application/zip",
    "application/pdf",
    "text/html",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "text/markdown",
    "text/plain",
    "application/octet-stream",
];

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PapelizMobileExportFileSaveRequest {
    suggested_mobile_file_name: String,
    mobile_file_media_type: String,
    // The file's bytes as standard RFC 4648 base64 text. Android's web view hands every call to the
    // app as JSON, where raw bytes would become a list of numbers, about four characters a byte;
    // base64 takes one and a third.
    mobile_file_base64_text: String,
}

fn validate_papeliz_mobile_export_file_name(
    suggested_mobile_file_name: &str,
) -> Result<(), String> {
    let trimmed_mobile_file_name = suggested_mobile_file_name.trim();
    if trimmed_mobile_file_name.is_empty()
        || suggested_mobile_file_name.len() > PAPELIZ_MOBILE_EXPORT_MAX_FILE_NAME_BYTES
        || trimmed_mobile_file_name == "."
        || trimmed_mobile_file_name == ".."
    {
        return Err("The export file name is not valid.".to_string());
    }
    if suggested_mobile_file_name.chars().any(|file_name_char| {
        matches!(file_name_char, '/' | '\\' | '\0' | '\r' | '\n') || file_name_char.is_control()
    }) {
        return Err("The export file name is not valid.".to_string());
    }
    Ok(())
}

fn validate_papeliz_mobile_export_media_type(mobile_file_media_type: &str) -> Result<(), String> {
    if PAPELIZ_MOBILE_ALLOWED_EXPORT_MEDIA_TYPES.contains(&mobile_file_media_type) {
        Ok(())
    } else {
        Err("That export file type is not supported.".to_string())
    }
}

// True once the file is written where the person picked; false when they close the save screen.
#[tauri::command]
pub async fn save_papeliz_mobile_export_file<R: Runtime>(
    app_handle: AppHandle<R>,
    mobile_export_file_save_request: PapelizMobileExportFileSaveRequest,
) -> Result<bool, String> {
    validate_papeliz_mobile_export_file_name(
        &mobile_export_file_save_request.suggested_mobile_file_name,
    )?;
    validate_papeliz_mobile_export_media_type(
        &mobile_export_file_save_request.mobile_file_media_type,
    )?;
    let mobile_file_bytes = decode_papeliz_mobile_base64_text(
        &mobile_export_file_save_request.mobile_file_base64_text,
    )?;
    save_papeliz_mobile_file_with_save_screen(
        &app_handle,
        &mobile_export_file_save_request.suggested_mobile_file_name,
        &mobile_export_file_save_request.mobile_file_media_type,
        mobile_file_bytes,
    )
    .await
}

#[cfg(target_os = "android")]
async fn save_papeliz_mobile_file_with_save_screen<R: Runtime>(
    app_handle: &AppHandle<R>,
    suggested_mobile_file_name: &str,
    mobile_file_media_type: &str,
    mobile_file_bytes: Vec<u8>,
) -> Result<bool, String> {
    use tauri_plugin_android_fs::{AndroidFsExt, FileAccessMode};

    let android_file_system = app_handle.android_fs_async();
    // Any place the screen offers, the phone's own folders or a cloud drive's.
    let chosen_mobile_file_uri = android_file_system
        .picker()
        .save_file(
            None,
            suggested_mobile_file_name,
            Some(mobile_file_media_type),
            false,
        )
        .await
        .map_err(|save_screen_error| save_screen_error.to_string())?;
    let Some(chosen_mobile_file_uri) = chosen_mobile_file_uri else {
        return Ok(false);
    };
    if let Err(file_write_error) = android_file_system
        .write(&chosen_mobile_file_uri, mobile_file_bytes)
        .await
    {
        // Best-effort cleanup of the empty or partial SAF document created by the picker.
        let _ = android_file_system
            .remove_file(&chosen_mobile_file_uri)
            .await;
        return Err(file_write_error.to_string());
    }
    // Downloads notes a file's size when the app lets go of it, and handing the picked file to Rust
    // counts as letting go before its first byte, so the phone's Files would list the export as 0 B.
    // Opening it once more to add nothing, then closing it, has Downloads note the finished size.
    // The file is already whole, so a refused reopen leaves only the listed size behind.
    if is_android_downloads_document_uri(&chosen_mobile_file_uri.uri) {
        let _ = android_file_system
            .open_file(&chosen_mobile_file_uri, FileAccessMode::WriteAppend)
            .await;
    }
    Ok(true)
}

#[cfg(any(target_os = "android", test))]
fn is_android_downloads_document_uri(mobile_file_uri: &str) -> bool {
    mobile_file_uri.starts_with(ANDROID_DOWNLOADS_DOCUMENT_URI_START)
}

// The iPhone's save screen comes with the iOS app; this computer's run of the app (main.rs) has none.
#[cfg(not(target_os = "android"))]
async fn save_papeliz_mobile_file_with_save_screen<R: Runtime>(
    _app_handle: &AppHandle<R>,
    _suggested_mobile_file_name: &str,
    _mobile_file_media_type: &str,
    _mobile_file_bytes: Vec<u8>,
) -> Result<bool, String> {
    Err("Saving a file through the phone's save screen works only on Android for now.".to_string())
}

fn decode_papeliz_mobile_base64_character(base64_character: u8) -> Result<u8, String> {
    match base64_character {
        b'A'..=b'Z' => Ok(base64_character - b'A'),
        b'a'..=b'z' => Ok(base64_character - b'a' + 26),
        b'0'..=b'9' => Ok(base64_character - b'0' + 52),
        b'+' => Ok(62),
        b'/' => Ok(63),
        _ => Err("The file to save arrived damaged. Try again.".to_string()),
    }
}

fn compute_papeliz_mobile_base64_decoded_byte_count(
    base64_bytes: &[u8],
    max_decoded_file_bytes: usize,
) -> Result<usize, String> {
    let max_base64_text_bytes = max_decoded_file_bytes.div_ceil(3) * 4;
    if base64_bytes.len() > max_base64_text_bytes {
        return Err("This export is too large to save through the phone save screen.".to_string());
    }
    if base64_bytes.is_empty() {
        return Ok(0);
    }
    if !base64_bytes.len().is_multiple_of(4) {
        return Err("The file to save arrived damaged. Try again.".to_string());
    }
    let trailing_pad_count = match (
        base64_bytes[base64_bytes.len() - 2],
        base64_bytes[base64_bytes.len() - 1],
    ) {
        (b'=', b'=') => 2,
        (_, b'=') => 1,
        _ => 0,
    };
    let decoded_byte_count = (base64_bytes.len() / 4) * 3 - trailing_pad_count;
    if decoded_byte_count > max_decoded_file_bytes {
        return Err("This export is too large to save through the phone save screen.".to_string());
    }
    Ok(decoded_byte_count)
}

// Strict standard RFC 4648 base64 (A-Z, a-z, 0-9, +, /, canonical `=` padding, zero trailing pad
// bits, no whitespace or mid-string padding) capped before decoding.
fn decode_papeliz_mobile_base64_text(base64_text: &str) -> Result<Vec<u8>, String> {
    if base64_text.len() > PAPELIZ_MOBILE_EXPORT_MAX_BASE64_TEXT_BYTES {
        return Err("This export is too large to save through the phone save screen.".to_string());
    }
    decode_papeliz_mobile_base64_text_with_limit(base64_text, PAPELIZ_MOBILE_EXPORT_MAX_FILE_BYTES)
}

fn decode_papeliz_mobile_base64_text_with_limit(
    base64_text: &str,
    max_decoded_file_bytes: usize,
) -> Result<Vec<u8>, String> {
    let base64_bytes = base64_text.as_bytes();
    let decoded_byte_count =
        compute_papeliz_mobile_base64_decoded_byte_count(base64_bytes, max_decoded_file_bytes)?;
    if decoded_byte_count == 0 {
        return Ok(Vec::new());
    }

    let mut decoded_bytes = Vec::with_capacity(decoded_byte_count);
    let total_chunk_count = base64_bytes.len() / 4;
    for (chunk_index, base64_chunk) in base64_bytes.chunks_exact(4).enumerate() {
        let is_final_chunk = chunk_index + 1 == total_chunk_count;
        let first_six_bits = decode_papeliz_mobile_base64_character(base64_chunk[0])?;
        let second_six_bits = decode_papeliz_mobile_base64_character(base64_chunk[1])?;

        if !is_final_chunk {
            let third_six_bits = decode_papeliz_mobile_base64_character(base64_chunk[2])?;
            let fourth_six_bits = decode_papeliz_mobile_base64_character(base64_chunk[3])?;
            decoded_bytes.push((first_six_bits << 2) | (second_six_bits >> 4));
            decoded_bytes.push((second_six_bits << 4) | (third_six_bits >> 2));
            decoded_bytes.push((third_six_bits << 6) | fourth_six_bits);
            continue;
        }

        match (base64_chunk[2], base64_chunk[3]) {
            (b'=', b'=') => {
                if second_six_bits & 0b0000_1111 != 0 {
                    return Err("The file to save arrived damaged. Try again.".to_string());
                }
                decoded_bytes.push((first_six_bits << 2) | (second_six_bits >> 4));
            }
            (third_char, b'=') if third_char != b'=' => {
                let third_six_bits = decode_papeliz_mobile_base64_character(third_char)?;
                if third_six_bits & 0b0000_0011 != 0 {
                    return Err("The file to save arrived damaged. Try again.".to_string());
                }
                decoded_bytes.push((first_six_bits << 2) | (second_six_bits >> 4));
                decoded_bytes.push((second_six_bits << 4) | (third_six_bits >> 2));
            }
            (b'=', _) => {
                return Err("The file to save arrived damaged. Try again.".to_string());
            }
            (third_char, fourth_char) => {
                let third_six_bits = decode_papeliz_mobile_base64_character(third_char)?;
                let fourth_six_bits = decode_papeliz_mobile_base64_character(fourth_char)?;
                decoded_bytes.push((first_six_bits << 2) | (second_six_bits >> 4));
                decoded_bytes.push((second_six_bits << 4) | (third_six_bits >> 2));
                decoded_bytes.push((third_six_bits << 6) | fourth_six_bits);
            }
        }
    }
    Ok(decoded_bytes)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn valid_standard_base64_decodes_to_exact_bytes() {
        assert_eq!(decode_papeliz_mobile_base64_text("").unwrap(), b"");
        assert_eq!(decode_papeliz_mobile_base64_text("TQ==").unwrap(), b"M");
        assert_eq!(decode_papeliz_mobile_base64_text("TWE=").unwrap(), b"Ma");
        assert_eq!(decode_papeliz_mobile_base64_text("TWFu").unwrap(), b"Man");
        assert_eq!(
            decode_papeliz_mobile_base64_text("JVBERi0xLjc=").unwrap(),
            b"%PDF-1.7"
        );
        assert_eq!(
            decode_papeliz_mobile_base64_text("AP8Q/+8=").unwrap(),
            [0x00, 0xff, 0x10, 0xff, 0xef]
        );
    }

    #[test]
    fn malformed_padding_lengths_mid_padding_and_nonzero_pad_bits_are_rejected() {
        let invalid_base64_inputs = [
            // Length not divisible by 4 (including unpadded and unpadded % 4 == 1).
            "A",
            "AB",
            "ABC",
            "JVBERi0xLjc",
            "TQ=",
            "TQ===",
            "TQ=========",
            // Padding count > 2 / unpadded % 4 == 1 inside 4-char quantum.
            "====",
            "T===",
            "A===",
            "TWFu====",
            // Mid-string or malformed padding position.
            "TQ==TWFu",
            "TWE=TWFu",
            "TW=u",
            "=WFu",
            "T=Fu",
            // Non-zero trailing pad bits: "TQ==" has low 4 bits 0, "TR==" has bit 0 set;
            // "TWE=" has low 2 bits 0, "TWF=" has bit 0 set.
            "TR==",
            "TZ==",
            "TWF=",
            "TWG=",
            // Non-standard / whitespace characters.
            "TW Fu",
            "TWFu\n",
            "data:,TWFu",
            "AP8Q_-8=",
        ];
        for invalid_base64_input in invalid_base64_inputs {
            assert!(
                decode_papeliz_mobile_base64_text(invalid_base64_input).is_err(),
                "expected strict RFC 4648 base64 decoder to reject {invalid_base64_input:?}"
            );
        }
    }

    #[test]
    fn oversized_export_payload_is_rejected_before_decoding() {
        // Exactly at limit passes; 1 byte over limit fails.
        assert_eq!(
            decode_papeliz_mobile_base64_text_with_limit("TWFu", 3).unwrap(),
            b"Man"
        );
        assert_eq!(
            decode_papeliz_mobile_base64_text_with_limit("QUJDRA==", 4).unwrap(),
            b"ABCD"
        );
        let over_small_limit_error =
            decode_papeliz_mobile_base64_text_with_limit("QUJDREU=", 4).unwrap_err();
        assert!(over_small_limit_error.contains("too large"));

        // Exact 64 MiB boundary check on decoded byte count calculator:
        // 64 MiB (67,108,864) % 3 == 1, so padded base64 ends with "==" and is 89,478,488 chars.
        let mut at_limit_placeholder = vec![b'A'; PAPELIZ_MOBILE_EXPORT_MAX_BASE64_TEXT_BYTES];
        at_limit_placeholder[PAPELIZ_MOBILE_EXPORT_MAX_BASE64_TEXT_BYTES - 2] = b'=';
        at_limit_placeholder[PAPELIZ_MOBILE_EXPORT_MAX_BASE64_TEXT_BYTES - 1] = b'=';
        assert_eq!(
            compute_papeliz_mobile_base64_decoded_byte_count(
                &at_limit_placeholder,
                PAPELIZ_MOBILE_EXPORT_MAX_FILE_BYTES,
            )
            .unwrap(),
            PAPELIZ_MOBILE_EXPORT_MAX_FILE_BYTES
        );

        // Changing the second-to-last pad to 'A' represents 64 MiB + 1 byte (same base64 length):
        // must fail before decoding.
        at_limit_placeholder[PAPELIZ_MOBILE_EXPORT_MAX_BASE64_TEXT_BYTES - 2] = b'A';
        assert!(compute_papeliz_mobile_base64_decoded_byte_count(
            &at_limit_placeholder,
            PAPELIZ_MOBILE_EXPORT_MAX_FILE_BYTES,
        )
        .is_err());

        // Exceeding max base64 text byte length must fail immediately.
        let over_base64_limit = vec![b'A'; PAPELIZ_MOBILE_EXPORT_MAX_BASE64_TEXT_BYTES + 4];
        assert!(compute_papeliz_mobile_base64_decoded_byte_count(
            &over_base64_limit,
            PAPELIZ_MOBILE_EXPORT_MAX_FILE_BYTES,
        )
        .is_err());
    }

    #[test]
    fn export_file_name_validation_accepts_safe_basenames_and_rejects_separators_or_controls() {
        let valid_file_names = [
            "Launch plan.pdf",
            "Field- Notes Word.zip",
            "Notes (2026).html",
            "papeliz-device-log.txt",
            "日記.md",
            &format!("{}.md", "a".repeat(252)),
        ];
        for valid_file_name in valid_file_names {
            assert!(
                validate_papeliz_mobile_export_file_name(valid_file_name).is_ok(),
                "expected export filename to pass: {valid_file_name:?}"
            );
        }

        let too_long_file_name = format!("{}.md", "a".repeat(253));
        let invalid_file_names = [
            "",
            "   ",
            ".",
            "..",
            " . ",
            " .. ",
            "sub/note.pdf",
            r"sub\note.pdf",
            "/etc/passwd",
            "note\0.pdf",
            "note\r.pdf",
            "note\n.pdf",
            "note\t.pdf",
            "note\x1b.pdf",
            "note\x7f.pdf",
            &too_long_file_name,
        ];
        for invalid_file_name in invalid_file_names {
            assert!(
                validate_papeliz_mobile_export_file_name(invalid_file_name).is_err(),
                "expected export filename to be rejected: {invalid_file_name:?}"
            );
        }
    }

    #[test]
    fn export_media_type_validation_allows_only_explicit_papeliz_export_types() {
        let allowed_media_types = [
            "application/zip",
            "application/pdf",
            "text/html",
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            "text/markdown",
            "text/plain",
            "application/octet-stream",
        ];
        for allowed_media_type in allowed_media_types {
            assert!(
                validate_papeliz_mobile_export_media_type(allowed_media_type).is_ok(),
                "expected export media type to pass: {allowed_media_type}"
            );
        }

        let rejected_media_types = [
            "",
            "*/*",
            "text/javascript",
            "application/javascript",
            "application/vnd.android.package-archive",
            "image/svg+xml",
            "TEXT/HTML",
            "text/html; charset=utf-8",
            "application/zip ",
        ];
        for rejected_media_type in rejected_media_types {
            assert!(
                validate_papeliz_mobile_export_media_type(rejected_media_type).is_err(),
                "expected export media type to be rejected: {rejected_media_type:?}"
            );
        }
    }

    #[test]
    fn only_a_file_in_android_downloads_is_reopened_for_its_size() {
        assert!(is_android_downloads_document_uri(
            "content://com.android.providers.downloads.documents/document/msf%3A19"
        ));
        assert!(!is_android_downloads_document_uri(
            "content://com.android.externalstorage.documents/document/primary%3ADocuments%2FNotes.pdf"
        ));
        assert!(!is_android_downloads_document_uri(
            "content://com.google.android.apps.docs.storage/document/acc%3D1"
        ));
    }
}
