import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { choosePapelizReleaseChannel, takePapelizReleaseChannelOption } from './papeliz-release-channel-option.mjs'

describe('the release channel option', () => {
  it('is taken out of the options, in either spelling, and the rest are kept in order', () => {
    assert.deepEqual(takePapelizReleaseChannelOption(['--apk', '--release-channel', 'nightly', '--aab']), {
      namedReleaseChannel: 'nightly',
      remainingCommandOptions: ['--apk', '--aab'],
    })
    assert.deepEqual(takePapelizReleaseChannelOption(['--release-channel=stable', '--webapp-from', 'copy']), {
      namedReleaseChannel: 'stable',
      remainingCommandOptions: ['--webapp-from', 'copy'],
    })
  })

  it('names no channel when the options leave it out', () => {
    assert.deepEqual(takePapelizReleaseChannelOption(['--apk']), { namedReleaseChannel: null, remainingCommandOptions: ['--apk'] })
  })

  it('refuses a missing or unknown channel', () => {
    assert.throws(() => takePapelizReleaseChannelOption(['--release-channel']), /takes stable or nightly/)
    assert.throws(() => takePapelizReleaseChannelOption(['--release-channel', 'beta']), /not "beta"/)
    assert.throws(() => takePapelizReleaseChannelOption(['--release-channel=']), /not ""/)
  })
})

describe('the channel a build is for', () => {
  it('is the option’s first, then the environment’s', () => {
    assert.equal(choosePapelizReleaseChannel('stable', { VITE_PAPELIZ_RELEASE_CHANNEL: 'nightly' }), 'stable')
    assert.equal(choosePapelizReleaseChannel(null, { VITE_PAPELIZ_RELEASE_CHANNEL: 'nightly' }), 'nightly')
  })

  it('is none when neither names one, and refuses an environment value that isn’t a channel', () => {
    assert.equal(choosePapelizReleaseChannel(null, {}), null)
    assert.equal(choosePapelizReleaseChannel(null, { VITE_PAPELIZ_RELEASE_CHANNEL: '  ' }), null)
    assert.throws(() => choosePapelizReleaseChannel(null, { VITE_PAPELIZ_RELEASE_CHANNEL: 'Stable' }), /takes stable or nightly/)
  })
})
