// Whether a newer Papeliz is out for this copy: which platform and channel the copy is, the version file it reads for
// its channel, how two versions compare, and the page its Download opens. Nothing here installs anything: the stores
// update their own copies, and a downloaded copy is updated by the person, from that page.

export type PapelizReleaseChannel = 'stable' | 'nightly'

// The copies that check: the apps, by the names the website's download pages give their platforms, and the web app.
export type PapelizReleasePlatform = 'windows' | 'android' | 'web'

// The apps, which download a newer copy from their own page; the web app reloads into it instead.
export type PapelizDownloadPagePlatform = Exclude<PapelizReleasePlatform, 'web'>

// The channel this copy was built for, from the build's VITE_PAPELIZ_RELEASE_CHANNEL: stable unless it says nightly.
export function readPapelizReleaseChannel(releaseChannelSetting: unknown): PapelizReleaseChannel {
  return releaseChannelSetting === 'nightly' ? 'nightly' : 'stable'
}

export const papelizReleaseChannel: PapelizReleaseChannel = readPapelizReleaseChannel(import.meta.env.VITE_PAPELIZ_RELEASE_CHANNEL)

// Each channel's version file on the GitHub release it ships from. Nightly's release is replaced each night; Stable's
// is the latest full release.
const papelizReleaseVersionFileAddresses: Record<PapelizReleaseChannel, string> = {
  nightly: 'https://github.com/Papeliz/Papeliz-App/releases/download/nightly/nightly.json',
  stable: 'https://github.com/Papeliz/Papeliz-App/releases/latest/download/stable.json',
}

export function describePapelizReleaseVersionFileAddress(releaseChannel: PapelizReleaseChannel): string {
  return papelizReleaseVersionFileAddresses[releaseChannel]
}

// The web app's own version file, written into its build beside the page (build_tools/webapp/
// papeliz-web-app-version-vite-plugin.mjs), and the version the running build was made with. The web app reads its own
// address, which a page may; GitHub's files it can't.
export function describePapelizWebAppVersionFileAddress(webAppBaseUrl: string): string {
  return `${webAppBaseUrl}papeliz-web-app-version.json`
}

export const papelizWebAppReleaseVersionText: string = typeof import.meta.env.VITE_PAPELIZ_WEB_APP_RELEASE_VERSION === 'string' ? import.meta.env.VITE_PAPELIZ_WEB_APP_RELEASE_VERSION : ''

// The Desktop App's download page on papeliz.com, which the web app offers where it falls short (the start card's errors,
// an AI program the browser can't run).
export const papelizDesktopAppDownloadPageUrl = 'https://papeliz.com/download'

// The one place a copy's Download address is made: the copy's own page on papeliz.com, never a file, so the website can
// move its files without an app update. A copy from an app store that forbids links outside it (the Mac App Store,
// iOS) would open its store page here instead.
export function describePapelizDownloadPageAddress(releasePlatform: PapelizDownloadPagePlatform, releaseChannel: PapelizReleaseChannel): string {
  return `https://papeliz.com/download/${releasePlatform}/${releaseChannel}/`
}

// A release version: three numbers, then an optional pre-release (`-nightly.20261127`) and build part, as semver writes
// them. A leading "v" is accepted.
export interface PapelizReleaseVersion {
  releaseVersionNumbers: readonly [number, number, number]
  releaseVersionPreReleaseParts: readonly (number | string)[]
}

const papelizReleaseVersionPattern =
  /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/

export function parsePapelizReleaseVersion(releaseVersionText: string): PapelizReleaseVersion | null {
  const releaseVersionMatch = papelizReleaseVersionPattern.exec(releaseVersionText.trim())
  if (releaseVersionMatch === null) return null
  const [, majorNumberText, minorNumberText, patchNumberText, preReleaseText] = releaseVersionMatch
  return {
    releaseVersionNumbers: [Number(majorNumberText), Number(minorNumberText), Number(patchNumberText)],
    releaseVersionPreReleaseParts:
      preReleaseText === undefined ? [] : preReleaseText.split('.').map((preReleasePart) => (/^\d+$/.test(preReleasePart) ? Number(preReleasePart) : preReleasePart)),
  }
}

function comparePapelizPreReleaseParts(firstPreReleasePart: number | string, secondPreReleasePart: number | string): number {
  if (typeof firstPreReleasePart === 'number' && typeof secondPreReleasePart === 'number') return firstPreReleasePart - secondPreReleasePart
  // A number sorts before words, as semver orders them.
  if (typeof firstPreReleasePart === 'number') return -1
  if (typeof secondPreReleasePart === 'number') return 1
  return firstPreReleasePart < secondPreReleasePart ? -1 : firstPreReleasePart > secondPreReleasePart ? 1 : 0
}

// Below zero when the first version is older, above zero when it is newer, zero when they're the same. A release sorts
// after its own pre-releases, and two Nightly builds of the same version compare by their date.
export function comparePapelizReleaseVersions(firstReleaseVersion: PapelizReleaseVersion, secondReleaseVersion: PapelizReleaseVersion): number {
  const [firstMajorNumber, firstMinorNumber, firstPatchNumber] = firstReleaseVersion.releaseVersionNumbers
  const [secondMajorNumber, secondMinorNumber, secondPatchNumber] = secondReleaseVersion.releaseVersionNumbers
  const versionNumberDifference = firstMajorNumber - secondMajorNumber || firstMinorNumber - secondMinorNumber || firstPatchNumber - secondPatchNumber
  if (versionNumberDifference !== 0) return versionNumberDifference
  const firstPreReleaseParts = firstReleaseVersion.releaseVersionPreReleaseParts
  const secondPreReleaseParts = secondReleaseVersion.releaseVersionPreReleaseParts
  if (firstPreReleaseParts.length === 0 || secondPreReleaseParts.length === 0) return secondPreReleaseParts.length - firstPreReleaseParts.length
  for (const [preReleasePartIndex, firstPreReleasePart] of firstPreReleaseParts.entries()) {
    const secondPreReleasePart = secondPreReleaseParts[preReleasePartIndex]
    if (secondPreReleasePart === undefined) break
    const preReleasePartDifference = comparePapelizPreReleaseParts(firstPreReleasePart, secondPreReleasePart)
    if (preReleasePartDifference !== 0) return preReleasePartDifference
  }
  return firstPreReleaseParts.length - secondPreReleaseParts.length
}

// A channel's version file names each platform's newest version on that channel, and nothing else:
//   { "windows": "1.1.0-nightly.20261127", "android": "1.1.0-nightly.20261127" }
// The web app's own file names its one version the same way: { "web": "1.1.0" }.
// A platform left out has no newer version to offer. Null when the file can't be read as one, or this platform's version
// isn't a version.
export function readPapelizPlatformVersionFromVersionFile(versionFileText: string, releasePlatform: PapelizReleasePlatform): PapelizReleaseVersion | null {
  let versionFileContents: unknown
  try {
    versionFileContents = JSON.parse(versionFileText)
  } catch {
    return null
  }
  if (typeof versionFileContents !== 'object' || versionFileContents === null || Array.isArray(versionFileContents)) return null
  const platformVersionText: unknown = (versionFileContents as Record<string, unknown>)[releasePlatform]
  return typeof platformVersionText === 'string' ? parsePapelizReleaseVersion(platformVersionText) : null
}

// "v1.1.0", as the notice names a version: its three numbers only.
export function describePapelizReleaseVersionForNotice(releaseVersion: PapelizReleaseVersion): string {
  return `v${releaseVersion.releaseVersionNumbers.join('.')}`
}
