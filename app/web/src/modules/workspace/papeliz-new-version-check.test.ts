import { describe, expect, it } from 'vitest'
import {
  comparePapelizReleaseVersions,
  describePapelizDownloadPageAddress,
  describePapelizReleaseVersionFileAddress,
  describePapelizReleaseVersionForNotice,
  describePapelizWebAppVersionFileAddress,
  parsePapelizReleaseVersion,
  readPapelizPlatformVersionFromVersionFile,
  readPapelizReleaseChannel,
  type PapelizReleaseVersion,
} from './papeliz-new-version-check'

function parseTestReleaseVersion(releaseVersionText: string): PapelizReleaseVersion {
  const parsedReleaseVersion = parsePapelizReleaseVersion(releaseVersionText)
  if (parsedReleaseVersion === null) throw new Error(`Not a version: ${releaseVersionText}`)
  return parsedReleaseVersion
}

function compareTestReleaseVersions(firstReleaseVersionText: string, secondReleaseVersionText: string): number {
  return Math.sign(comparePapelizReleaseVersions(parseTestReleaseVersion(firstReleaseVersionText), parseTestReleaseVersion(secondReleaseVersionText)))
}

describe('the new-version check', () => {
  it('builds Stable unless the build says nightly', () => {
    expect(readPapelizReleaseChannel('nightly')).toBe('nightly')
    expect(readPapelizReleaseChannel('stable')).toBe('stable')
    expect(readPapelizReleaseChannel(undefined)).toBe('stable')
    expect(readPapelizReleaseChannel('Nightly')).toBe('stable')
  })

  it('reads each channel’s own version file on GitHub, and sends Download to the copy’s own page', () => {
    expect(describePapelizReleaseVersionFileAddress('nightly')).toBe('https://github.com/Papeliz/Papeliz-App/releases/download/nightly/nightly.json')
    expect(describePapelizReleaseVersionFileAddress('stable')).toBe('https://github.com/Papeliz/Papeliz-App/releases/latest/download/stable.json')
    expect(describePapelizDownloadPageAddress('windows', 'stable')).toBe('https://papeliz.com/download/windows/stable/')
    expect(describePapelizDownloadPageAddress('windows', 'nightly')).toBe('https://papeliz.com/download/windows/nightly/')
    expect(describePapelizDownloadPageAddress('android', 'stable')).toBe('https://papeliz.com/download/android/stable/')
    expect(describePapelizDownloadPageAddress('android', 'nightly')).toBe('https://papeliz.com/download/android/nightly/')
  })

  it('reads versions as semver writes them, and nothing else', () => {
    expect(parsePapelizReleaseVersion('1.1.0')).toEqual({ releaseVersionNumbers: [1, 1, 0], releaseVersionPreReleaseParts: [] })
    expect(parsePapelizReleaseVersion('v1.1.0')).toEqual({ releaseVersionNumbers: [1, 1, 0], releaseVersionPreReleaseParts: [] })
    expect(parsePapelizReleaseVersion('1.1.0-nightly.20261127')).toEqual({ releaseVersionNumbers: [1, 1, 0], releaseVersionPreReleaseParts: ['nightly', 20261127] })
    expect(parsePapelizReleaseVersion('1.0.0-preview.1+build.7')).toEqual({ releaseVersionNumbers: [1, 0, 0], releaseVersionPreReleaseParts: ['preview', 1] })
    for (const notAVersionText of ['', '1.1', '1.1.0.0', '01.1.0', '1.1.0-', 'Papeliz 1.1.0', '1.0.0 Preview 1']) {
      expect(parsePapelizReleaseVersion(notAVersionText)).toBeNull()
    }
  })

  it('compares versions by their numbers, then a release after its own pre-releases', () => {
    expect(compareTestReleaseVersions('1.1.0', '1.0.0')).toBe(1)
    expect(compareTestReleaseVersions('1.0.0', '1.1.0')).toBe(-1)
    expect(compareTestReleaseVersions('1.10.0', '1.9.0')).toBe(1)
    expect(compareTestReleaseVersions('2.0.0', '1.99.99')).toBe(1)
    expect(compareTestReleaseVersions('1.1.0', '1.1.0')).toBe(0)
    expect(compareTestReleaseVersions('v1.1.0', '1.1.0')).toBe(0)
    expect(compareTestReleaseVersions('1.1.0', '1.1.0-nightly.20261127')).toBe(1)
    expect(compareTestReleaseVersions('1.0.0-preview.1', '1.0.0')).toBe(-1)
  })

  it('compares two Nightly builds of one version by their date', () => {
    expect(compareTestReleaseVersions('1.1.0-nightly.20261127', '1.1.0-nightly.20261126')).toBe(1)
    expect(compareTestReleaseVersions('1.1.0-nightly.20261126', '1.1.0-nightly.20261127')).toBe(-1)
    expect(compareTestReleaseVersions('1.1.0-nightly.20261127', '1.1.0-nightly.20261127')).toBe(0)
    expect(compareTestReleaseVersions('1.1.0-nightly.20270101', '1.1.0-nightly.20261231')).toBe(1)
    expect(compareTestReleaseVersions('1.2.0-nightly.20261101', '1.1.0-nightly.20261231')).toBe(1)
  })

  it('orders pre-release parts as semver does: numbers before words, and more parts after fewer', () => {
    expect(compareTestReleaseVersions('1.0.0-alpha.1', '1.0.0-alpha.beta')).toBe(-1)
    expect(compareTestReleaseVersions('1.0.0-alpha', '1.0.0-alpha.1')).toBe(-1)
    expect(compareTestReleaseVersions('1.0.0-beta', '1.0.0-alpha')).toBe(1)
    expect(compareTestReleaseVersions('1.0.0-preview.2', '1.0.0-preview.10')).toBe(-1)
  })

  it('compares a Stable store copy labelled Beta by its numbers alone', () => {
    // "1.0.0 Beta" is only the name people read. The copy's version is 1.0.0: the same as Stable's version file names,
    // and older than the next release.
    expect(parsePapelizReleaseVersion('1.0.0 Beta')).toBeNull()
    const stableVersionFileText = JSON.stringify({ windows: '1.0.0', android: '1.0.0' })
    expect(readPapelizPlatformVersionFromVersionFile(stableVersionFileText, 'android')).toEqual(parseTestReleaseVersion('1.0.0'))
    expect(compareTestReleaseVersions('1.0.0', '1.0.0')).toBe(0)
    expect(compareTestReleaseVersions('1.0.0', '1.0.1')).toBe(-1)
    // Written into the version as a pre-release, Beta would sort below its own release.
    expect(compareTestReleaseVersions('1.0.0-beta', '1.0.0')).toBe(-1)
  })

  it('reads this platform’s version from the version file, and nothing from a file that won’t read as one', () => {
    const nightlyVersionFileText = JSON.stringify({ windows: '1.1.0-nightly.20261127', android: '1.1.0-nightly.20261126' })
    expect(readPapelizPlatformVersionFromVersionFile(nightlyVersionFileText, 'windows')).toEqual(parseTestReleaseVersion('1.1.0-nightly.20261127'))
    expect(readPapelizPlatformVersionFromVersionFile(nightlyVersionFileText, 'android')).toEqual(parseTestReleaseVersion('1.1.0-nightly.20261126'))
    expect(readPapelizPlatformVersionFromVersionFile(JSON.stringify({ windows: '1.1.0' }), 'android')).toBeNull()
    expect(readPapelizPlatformVersionFromVersionFile(JSON.stringify({ windows: 110 }), 'windows')).toBeNull()
    expect(readPapelizPlatformVersionFromVersionFile(JSON.stringify({ windows: 'soon' }), 'windows')).toBeNull()
    expect(readPapelizPlatformVersionFromVersionFile(JSON.stringify(['1.1.0']), 'windows')).toBeNull()
    expect(readPapelizPlatformVersionFromVersionFile('null', 'windows')).toBeNull()
    expect(readPapelizPlatformVersionFromVersionFile('<!DOCTYPE html><title>Not Found</title>', 'windows')).toBeNull()
    expect(readPapelizPlatformVersionFromVersionFile('', 'windows')).toBeNull()
  })

  it('names a version by its three numbers', () => {
    expect(describePapelizReleaseVersionForNotice(parseTestReleaseVersion('1.1.0'))).toBe('v1.1.0')
    expect(describePapelizReleaseVersionForNotice(parseTestReleaseVersion('1.1.0-nightly.20261127'))).toBe('v1.1.0')
    expect(describePapelizReleaseVersionForNotice(parseTestReleaseVersion('1.0.0-preview.1'))).toBe('v1.0.0')
  })

  it('reads the web app’s own version file beside its page', () => {
    expect(describePapelizWebAppVersionFileAddress('/')).toBe('/papeliz-web-app-version.json')
    expect(readPapelizPlatformVersionFromVersionFile(JSON.stringify({ web: '1.1.0' }), 'web')).toEqual(parseTestReleaseVersion('1.1.0'))
  })
})
