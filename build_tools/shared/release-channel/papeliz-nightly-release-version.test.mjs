import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describe, it } from 'node:test'
import {
  describePapelizDesktopReleaseChannelTauriSettings,
  describePapelizNightlyReleaseVersion,
  papelizDesktopNightlyIdentifier,
  papelizDesktopNightlyProductName,
} from './papeliz-nightly-release-version.mjs'

const desktopStableTauriConfig = JSON.parse(readFileSync(new URL('../../../app/desktop/tauri.conf.json', import.meta.url), 'utf8'))
const desktopInstallerScriptText = readFileSync(new URL('../../../app/desktop/installer/papeliz-installer.nsi', import.meta.url), 'utf8')

describe('a Nightly build’s version', () => {
  it('is the next minor version after Stable, marked nightly with the build’s UTC date', () => {
    assert.deepEqual(describePapelizNightlyReleaseVersion('1.0.0', new Date('2026-11-29T21:30:00+08:00')), {
      nightlyReleaseVersion: '1.1.0-nightly.20261129',
      nightlyAndroidVersionCode: 20261129,
    })
    assert.equal(describePapelizNightlyReleaseVersion('1.4.2', new Date('2027-01-05T00:00:00Z')).nightlyReleaseVersion, '1.5.0-nightly.20270105')
  })

  it('takes the date in UTC, so a build just after midnight at UTC+8 is still the day before', () => {
    assert.equal(describePapelizNightlyReleaseVersion('1.0.0', new Date('2026-11-30T07:59:00+08:00')).nightlyReleaseVersion, '1.1.0-nightly.20261129')
  })

  it('gives each night an Android versionCode above Stable’s and the night before’s, within Android’s limit', () => {
    const firstNightVersionCode = describePapelizNightlyReleaseVersion('1.0.0', new Date('2026-11-29T12:00:00Z')).nightlyAndroidVersionCode
    const nextNightVersionCode = describePapelizNightlyReleaseVersion('1.0.0', new Date('2026-11-30T12:00:00Z')).nightlyAndroidVersionCode
    assert.ok(firstNightVersionCode > 2)
    assert.ok(nextNightVersionCode > firstNightVersionCode)
    assert.ok(nextNightVersionCode <= 2_100_000_000)
  })

  it('refuses a Stable version that isn’t three numbers', () => {
    assert.throws(() => describePapelizNightlyReleaseVersion('1.0.0-preview.1', new Date()), /isn't three numbers/)
    assert.throws(() => describePapelizNightlyReleaseVersion('1.0', new Date()), /isn't three numbers/)
  })
})

describe('Papeliz for Windows’ settings for each channel', () => {
  it('adds nothing for Stable, so the Microsoft Store’s MSIX is built from tauri.conf.json as it is', () => {
    assert.deepEqual(describePapelizDesktopReleaseChannelTauriSettings('stable', desktopStableTauriConfig, new Date('2026-11-30T12:00:00Z')), {})
  })

  it('gives Nightly its own name and app ID, and Nightly’s version', () => {
    assert.deepEqual(
      describePapelizDesktopReleaseChannelTauriSettings('nightly', { productName: 'Papeliz', identifier: 'com.papeliz.desktop', version: '1.0.0' }, new Date('2026-11-30T03:00:00+08:00')),
      { productName: 'Papeliz Nightly', identifier: 'com.papeliz.desktop.nightly', version: '1.1.0-nightly.20261129' },
    )
  })

  it('keeps Nightly apart from the app in tauri.conf.json: another app ID for the single-instance lock and data folders, another name', () => {
    const desktopNightlyTauriSettings = describePapelizDesktopReleaseChannelTauriSettings('nightly', desktopStableTauriConfig, new Date('2026-11-30T12:00:00Z'))
    assert.notEqual(desktopNightlyTauriSettings.identifier, desktopStableTauriConfig.identifier)
    assert.notEqual(desktopNightlyTauriSettings.productName, desktopStableTauriConfig.productName)
    assert.equal(
      desktopNightlyTauriSettings.version,
      describePapelizNightlyReleaseVersion(desktopStableTauriConfig.version, new Date('2026-11-30T12:00:00Z')).nightlyReleaseVersion,
    )
  })

  it('refuses a tauri.conf.json that already holds Nightly’s name or app ID', () => {
    for (const desktopMixedTauriConfig of [
      { productName: 'Papeliz', identifier: papelizDesktopNightlyIdentifier, version: '1.0.0' },
      { productName: papelizDesktopNightlyProductName, identifier: 'com.papeliz.desktop', version: '1.0.0' },
    ]) {
      assert.throws(() => describePapelizDesktopReleaseChannelTauriSettings('nightly', desktopMixedTauriConfig, new Date()), /holds Stable's/)
    }
  })

  it('installs Nightly in its own folder, under its own Installed Apps entry, as the installer script names both by the app’s name', () => {
    const desktopInstallerScriptLines = desktopInstallerScriptText.split(/\r?\n/).map((desktopInstallerScriptLine) => desktopInstallerScriptLine.trim())
    for (const desktopInstallerExpectedLine of [
      '!define PRODUCTNAME "{{product_name}}"',
      '!define BUNDLEID "{{bundle_id}}"',
      '!define UNINSTKEY "Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\${PRODUCTNAME}"',
      'StrCpy $INSTDIR "$LOCALAPPDATA\\Programs\\${PRODUCTNAME}"',
    ]) {
      assert.ok(desktopInstallerScriptLines.includes(desktopInstallerExpectedLine), `the installer script has no line ${desktopInstallerExpectedLine}`)
    }
  })
})
