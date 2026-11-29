# Papeliz for Android and iOS

The Papeliz web app (`app/web/`) in a [Tauri 2](https://tauri.app) shell, one app for both phones.
Android comes first; iOS builds on a Mac or GitHub's macOS runner later. It uses the phone's own web
view: Android's WebView (Chrome's engine) and iOS's WKWebView.

## What you need

- Node.js and pnpm, as for the rest of the repository.
- Rust, from [rustup.rs](https://rustup.rs) (1.90 or later), with the Android targets:
  `rustup target add aarch64-linux-android armv7-linux-androideabi i686-linux-android x86_64-linux-android`.
- Android Studio's SDK with "NDK (Side by side)" and "Android SDK Command-line Tools", from its SDK
  Manager, and `ANDROID_HOME` set to the SDK folder. `NDK_HOME` is optional: without it the build uses
  the newest NDK in the SDK.
- Java 17 or later; Android Studio's own runtime works (`JAVA_HOME`).
- On Windows, Developer Mode, which the Android build needs for its links.

## Run and build

| | Windows | Any OS |
| --- | --- | --- |
| Run on a phone or emulator | `build_tools\mobile\windows\start.bat` | `pnpm mobile:android:dev` |
| Build the Nightly APK | `build_tools\mobile\windows\build.bat` | `pnpm mobile:android:build:nightly` (or `pnpm mobile:android:build`) |
| Build for Stable (Google Play’s App Bundle) | | `pnpm mobile:android:build:release` |

- `mobile:android:dev` starts the webapp's Vite server on port 14208 and opens the app on the phone
  or emulator that `adb devices` lists.
- `mobile:android:build:nightly` (and `mobile:android:build`) builds the webapp into
  `app/mobile/papeliz-mobile-webapp-build/` for the Nightly channel, then the release APK, the one people download.
  `mobile:android:build:release` builds for the Stable channel, the app bundle (`.aab`) for Google Play and an APK
  beside it for testing. The channel (`--release-channel stable|nightly`) is what the web app reads as
  `VITE_PAPELIZ_RELEASE_CHANNEL`: the version file its new-version notice reads, and the download page its Download
  opens.
- **With the channel's key,** Gradle signs what the build makes:
  `gen/android/app/build/outputs/apk/universal/release/app-universal-release.apk` and
  `gen/android/app/build/outputs/bundle/universalRelease/app-universal-release.aab`. Each channel names its own key
  in its own file in this folder, a Git-ignored copy of `papeliz-mobile-android-release-signing.template.properties`
  that you fill in: `papeliz-mobile-android-stable-signing.properties` for Google Play’s upload key, and
  `papeliz-mobile-android-nightly-signing.properties` for the Nightly key. A build reads only its own channel’s file.
  The keystore itself stays outside the repository. A build from another copy of the repository finds the file
  through `PAPELIZ_MOBILE_ANDROID_RELEASE_SIGNING_PROPERTIES_FILE`, set to its full path.
- **Without it,** the release APK is left unsigned (`app-universal-release-unsigned.apk`). Android
  installs only signed apps, so a copy is signed with this computer's Android debug key,
  `app-universal-release-debug-signed.apk` beside it, for testing on a phone.
- The version is `tauri.conf.json`'s `version` (Android's version name), and its
  `bundle.android.versionCode`, the whole number Android and Google Play compare. It goes up by one
  with every release.
- **Nightly installs beside Stable.** A Nightly build is the app `com.papeliz.mobile.nightly`, named Papeliz Nightly
  on the phone (`gen/android/app/build.gradle.kts`), with the version `<major>.<minor + 1>.0-nightly.<YYYYMMDD>` and
  that date as its versionCode, dated in UTC (`build_tools/shared/release-channel/papeliz-nightly-release-version.mjs`).
  Stable stays `com.papeliz.mobile`, named Papeliz. The Kotlin package is `com.papeliz.mobile` in both.
- **Stable's version name carries the release's label,** such as "1.0.0 Beta"
  (`build_tools/shared/release-channel/papeliz-stable-release-label.mjs`; empty for a release with none). Google Play and
  the phone's app info show it. The version stays three numbers: the app reads `tauri.conf.json`'s, the new-version
  notice compares it, and the versionCode stays the release's own.
- `pnpm mobile:android:build --webapp-from <repository copy>` builds the webapp from another copy of
  the repository instead, such as a clean `git archive` of a commit, so the APK wraps a known version
  of `app/web`.
- Both run through `build_tools/mobile/papeliz-mobile-tauri-command.mjs`, which gives Tauri the
  webapp's own Content-Security-Policy (`build_tools/webapp/papeliz-webapp-content-security-policy.mjs`)
  plus Tauri's IPC address, as the desktop app's command does.

To put the APK on a phone: turn on USB debugging (Settings, About phone, tap Build number seven
times, then Developer options), plug the phone in, allow this computer, and run
`adb install -r <the debug-signed APK>`. Or copy the APK to the phone and open it there, allowing
installs from that app when Android asks.

## The phone layout

Once a vault is open, the app draws its own layout, the same on Android and iOS:
- **the blue top bar on every place:** the mark, Papeliz, and the note's or vault's name under it. On
  Note it ends with the web's MD Code | MD View switch and More (the square menu, in the web bar's
  frosted square), which holds Export and the note's menu. The switch's words fold to its icons only
  on a phone too narrow for them.
- **the bottom bar:** Files, Note, Assistant and Settings.

It lives in `papeliz-mobile-layout/` and reuses the web app's own panels. The web app gets it only
through `virtual:papeliz-mobile-platform` (`app/web/src/modules/mobile/`), which the mobile build
resolves to `papeliz-mobile-platform/papeliz-mobile-platform-tauri.ts`. The web build resolves it to a
stand-in with no layout, so papeliz.com, its phone view included, is unchanged.

`pnpm mobile:check-web-dist` checks that a web build carries no Tauri and none of the phone layout.

## Vaults

App Storage keeps each vault as a folder inside Papeliz's own data folder (`<app data>/Vaults`), which
the phone removes with the app. The page reaches that folder through Tauri's fs plugin and nothing
else (`capabilities/papeliz-mobile-main-window.json`). The page's side of it is
`papeliz-mobile-platform/papeliz-mobile-platform-tauri.ts`, for the web app's
`virtual:papeliz-mobile-platform`.

## Exports and backups

Export and Download Backup save through Android's own save screen (Create Document), with the file's
name and type filled in, and write the file where the person picks. The web view's own save dialog
closes at once on Android and its downloads go nowhere, so in the phone app the web app hands the built
file to Papeliz's save command instead (`src/papeliz_mobile_export_file_save.rs`, through
`tauri-plugin-android-fs`). The page reaches that one command, none of the plugin's own. The iPhone has
no save screen yet.

## Layout

```text
app/mobile/
├─ tauri.conf.json              the app: name, identifier (com.papeliz.mobile), version
├─ Cargo.toml, build.rs         the Rust crate (papeliz-mobile)
├─ src/                         the shell: the web view, its permissions, links opening in the browser,
│                               the save screen for exports and backups
├─ capabilities/                what the page may ask of the shell
├─ papeliz-mobile-platform/     the web app's mobile side, built into the app only
├─ papeliz-mobile-layout/       the phone layout: the top bar, the bottom bar, More and Settings
├─ icons/                       made from branding/logo/svg/papeliz-logo-scroll-spark-traced-app-tile.svg
└─ gen/android/                 the Android project Tauri made (tauri android init), with the mic permission
```
