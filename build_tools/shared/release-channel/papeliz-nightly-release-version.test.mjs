import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { describePapelizNightlyReleaseVersion } from './papeliz-nightly-release-version.mjs'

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
