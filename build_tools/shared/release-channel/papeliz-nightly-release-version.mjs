// A Nightly build's version: above the last Stable release, as `<major>.<minor + 1>.0-nightly.<YYYYMMDD>` (Stable
// 1.0.0 builds Nightly 1.1.0-nightly.20261129), dated by the day it's built, in UTC. Its Android versionCode is that
// date as a number, so it's above Stable's and each night's is above the last: a Nightly APK installs over an older one.
// Papeliz for Windows' Nightly takes the same version (describePapelizDesktopReleaseChannelTauriSettings, below).
// The new-version notice compares these versions with the nightly release's version file
// (app/web/src/modules/workspace/papeliz-new-version-check.ts).

const papelizStableReleaseVersionPattern = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/

export function describePapelizNightlyReleaseVersion(stableReleaseVersionText, nightlyBuildDate) {
  const stableReleaseVersionMatch = papelizStableReleaseVersionPattern.exec(stableReleaseVersionText.trim())
  if (stableReleaseVersionMatch === null) {
    throw new Error(`The Stable version "${stableReleaseVersionText}" isn't three numbers, so Nightly's can't be made from it.`)
  }
  const [, majorNumberText, minorNumberText] = stableReleaseVersionMatch
  const nightlyBuildDateText = [
    String(nightlyBuildDate.getUTCFullYear()).padStart(4, '0'),
    String(nightlyBuildDate.getUTCMonth() + 1).padStart(2, '0'),
    String(nightlyBuildDate.getUTCDate()).padStart(2, '0'),
  ].join('')
  return {
    nightlyReleaseVersion: `${majorNumberText}.${Number(minorNumberText) + 1}.0-nightly.${nightlyBuildDateText}`,
    nightlyAndroidVersionCode: Number(nightlyBuildDateText),
  }
}

// Papeliz for Windows' Nightly installs beside the Stable copy as its own app. Its app ID keys the single-instance lock
// and the app's data folders (%APPDATA% and %LOCALAPPDATA%), and its name keys the installer's folder, its Start menu
// and desktop shortcuts and its entry in Installed Apps (app/desktop/installer/papeliz-installer.nsi). Its version is
// Nightly's, which the app reports (getVersion) and the new-version notice compares with nightly.json.
export const papelizDesktopNightlyProductName = 'Papeliz Nightly'
export const papelizDesktopNightlyIdentifier = 'com.papeliz.desktop.nightly'

// The Tauri settings a desktop build adds over app/desktop/tauri.conf.json for its channel: none for Stable, which the
// Microsoft Store's MSIX packs as tauri.conf.json says; for Nightly, its own name, app ID and version.
export function describePapelizDesktopReleaseChannelTauriSettings(desktopReleaseChannel, stableTauriConfig, desktopBuildDate) {
  if (desktopReleaseChannel !== 'nightly') return {}
  if (stableTauriConfig.identifier === papelizDesktopNightlyIdentifier || stableTauriConfig.productName === papelizDesktopNightlyProductName) {
    throw new Error("app/desktop/tauri.conf.json names Nightly's app, but it holds Stable's: Nightly's name and app ID are added only by a Nightly build.")
  }
  return {
    productName: papelizDesktopNightlyProductName,
    identifier: papelizDesktopNightlyIdentifier,
    version: describePapelizNightlyReleaseVersion(stableTauriConfig.version, desktopBuildDate).nightlyReleaseVersion,
  }
}
