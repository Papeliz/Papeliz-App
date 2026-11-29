// A Nightly build's version: above the last Stable release, as `<major>.<minor + 1>.0-nightly.<YYYYMMDD>` (Stable
// 1.0.0 builds Nightly 1.1.0-nightly.20261129), dated by the day it's built, in UTC. Its Android versionCode is that
// date as a number, so it's above Stable's and each night's is above the last: a Nightly APK installs over an older one.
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
