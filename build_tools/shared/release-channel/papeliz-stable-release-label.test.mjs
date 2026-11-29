import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'
import { describePapelizNightlyReleaseVersion } from './papeliz-nightly-release-version.mjs'
import { describePapelizStableReleaseVersionName, papelizStableReleaseLabel } from './papeliz-stable-release-label.mjs'

const repositoryRootDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..')

function readRepositoryFile(repositoryRelativeFilePath) {
  return readFileSync(path.join(repositoryRootDirectory, repositoryRelativeFilePath), 'utf8')
}

function readCargoPackageVersion(repositoryRelativeFilePath) {
  const cargoPackageVersionMatch = /^\[package\][^[]*?^version\s*=\s*"([^"]*)"/m.exec(readRepositoryFile(repositoryRelativeFilePath))
  assert.ok(cargoPackageVersionMatch, `${repositoryRelativeFilePath} has no package version`)
  return cargoPackageVersionMatch[1]
}

describe('the Stable store builds’ label', () => {
  it('follows the version where people read it, as Google Play’s version name', () => {
    assert.equal(describePapelizStableReleaseVersionName('1.0.0', 'Beta'), '1.0.0 Beta')
    assert.equal(describePapelizStableReleaseVersionName(' 1.0.0 ', ' Beta '), '1.0.0 Beta')
  })

  it('leaves a release with no label as its three numbers', () => {
    assert.equal(describePapelizStableReleaseVersionName('1.0.1', ''), '1.0.1')
  })

  it('is one word on a version of three numbers, never a pre-release', () => {
    assert.match(papelizStableReleaseLabel, /^[A-Za-z]*$/)
    assert.throws(() => describePapelizStableReleaseVersionName('1.0.0-beta.1', 'Beta'), /isn't three numbers/)
    assert.throws(() => describePapelizStableReleaseVersionName('1.0.0 Beta', 'Beta'), /isn't three numbers/)
    assert.throws(() => describePapelizStableReleaseVersionName('1.0.0', 'Beta 2'), /isn't one word/)
  })

  it('stays out of every version a build or a comparison reads, which keeps its three numbers', () => {
    const trackedReleaseVersions = {
      'app/desktop/tauri.conf.json': JSON.parse(readRepositoryFile('app/desktop/tauri.conf.json')).version,
      'app/mobile/tauri.conf.json': JSON.parse(readRepositoryFile('app/mobile/tauri.conf.json')).version,
      'app/desktop/package.json': JSON.parse(readRepositoryFile('app/desktop/package.json')).version,
      'app/mobile/package.json': JSON.parse(readRepositoryFile('app/mobile/package.json')).version,
      'app/desktop/Cargo.toml': readCargoPackageVersion('app/desktop/Cargo.toml'),
      'app/mobile/Cargo.toml': readCargoPackageVersion('app/mobile/Cargo.toml'),
    }
    const desktopReleaseVersion = trackedReleaseVersions['app/desktop/tauri.conf.json']
    for (const [versionFilePath, trackedReleaseVersion] of Object.entries(trackedReleaseVersions)) {
      assert.match(trackedReleaseVersion, /^\d+\.\d+\.\d+$/, `${versionFilePath}'s version is three numbers`)
      assert.equal(trackedReleaseVersion, desktopReleaseVersion, `${versionFilePath}'s version matches app/desktop/tauri.conf.json's`)
    }
    assert.equal(Number.isInteger(JSON.parse(readRepositoryFile('app/mobile/tauri.conf.json')).bundle.android.versionCode), true)
    // Nightly's version is still made from Stable's numbers.
    assert.match(describePapelizNightlyReleaseVersion(desktopReleaseVersion, new Date('2026-11-29T12:00:00Z')).nightlyReleaseVersion, /^\d+\.\d+\.0-nightly\.20261129$/)
  })
})
