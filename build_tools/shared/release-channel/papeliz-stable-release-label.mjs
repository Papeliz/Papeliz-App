// The word the Stable store builds carry after their version where people read it: 1.0.0 ships as "1.0.0 Beta". It
// labels Google Play's version name (app/mobile/gen/android/app/build.gradle.kts, through the build command,
// build_tools/mobile/papeliz-mobile-tauri-command.mjs). Empty for a release with no label. Nightly never carries it.
//
// The version itself stays three numbers, and every reader of it sees only those: tauri.conf.json's version, which
// the app reads (getVersion) and the new-version notice compares with its channel's version file
// (app/web/src/modules/workspace/papeliz-new-version-check.ts), Nightly's version made from it
// (papeliz-nightly-release-version.mjs), Android's versionCode, and the Microsoft Store's 1.0.0.0
// (build_tools/desktop/papeliz-desktop-msix-pack.mjs). As a semver pre-release, "1.0.0-beta" would sort below 1.0.0, so
// the label is never written into the version.
export const papelizStableReleaseLabel = 'Beta'

const papelizStableReleaseVersionPattern = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/

// "1.0.0 Beta": a Stable version with its label, as people read it. Never compared.
export function describePapelizStableReleaseVersionName(stableReleaseVersionText, stableReleaseLabel) {
  const stableReleaseVersion = stableReleaseVersionText.trim()
  if (!papelizStableReleaseVersionPattern.test(stableReleaseVersion)) {
    throw new Error(`The Stable version "${stableReleaseVersionText}" isn't three numbers, so its version name can't be made from it.`)
  }
  const trimmedStableReleaseLabel = stableReleaseLabel.trim()
  if (!/^[A-Za-z]*$/.test(trimmedStableReleaseLabel)) {
    throw new Error(`The Stable label "${stableReleaseLabel}" isn't one word.`)
  }
  return trimmedStableReleaseLabel === '' ? stableReleaseVersion : `${stableReleaseVersion} ${trimmedStableReleaseLabel}`
}
