import { describe, expect, it, vi } from 'vitest'
import { papelizBrowserVaultStorageDisplayName } from './papeliz-browser-vault-storage-display-name'
import { describePapelizBrowserVaultOffReason } from './papeliz-browser-vault-support'
import { describePapelizFailureCode, papelizUnknownFailureSentence } from './papeliz-failure-code-words'
import { describePapelizFolderAccessOffReason } from './papeliz-folder-access-support'
import { papelizSampleVaultNotes } from './papeliz-sample-vault-notes'
import { describePapelizVaultEncryptionFailureCode } from './papeliz-vault-encryption-words'

// This file runs as Papeliz for Android and iOS does: a browser vault there is App Storage, kept inside the app on the
// phone, and no sentence names a browser. The web build's words stay checked in the vault's other tests.
vi.mock('virtual:papeliz-mobile-platform-availability', () => ({ isPapelizMobileApp: true }))

const papelizBrowserWordPattern = /browser/i

describe('the vault words in the phone app', () => {
  it('names a browser vault’s storage App Storage', () => {
    expect(papelizBrowserVaultStorageDisplayName).toBe('App Storage')
  })

  it('says App Storage, or this phone, for a browser vault’s failures', () => {
    expect(describePapelizFailureCode('Browser Storage Full')).toBe('App Storage is full. Delete a vault you no longer need, then try again.')
    expect(describePapelizFailureCode('Not Enough Browser Storage')).toBe('This phone doesn’t have room for it. Free some space, then try again.')
    expect(describePapelizFailureCode('Storage Off')).toBe('App Storage won’t keep files for Papeliz right now. Restart Papeliz, then try again.')
    expect(describePapelizFailureCode('Browser Sent No Files')).toBe('The phone didn’t pass on the folder’s files. Try again, or import a .zip instead.')
    expect(describePapelizFailureCode('Vault Not Found')).toBe('It’s no longer in App Storage.')
  })

  it('says to restart Papeliz, not to reload it', () => {
    expect(papelizUnknownFailureSentence).toBe('Something went wrong. Try again, and restart Papeliz if it keeps failing.')
    expect(describePapelizFailureCode('Unknown Settings File')).toBe('Papeliz doesn’t know that settings file. Restart Papeliz, then try again.')
  })

  it('says why folders and App Storage are off without naming a browser', () => {
    expect(describePapelizFolderAccessOffReason('unsupported')).toBe('Papeliz can’t open folders on this phone yet. Keep your vaults in App Storage.')
    expect(describePapelizBrowserVaultOffReason('unsupported')).toBe('App Storage can’t keep vaults on this phone. Update the phone, then try again.')
    expect(describePapelizBrowserVaultOffReason('storage-off')).toBe('App Storage won’t keep vaults right now. Restart Papeliz, then try again.')
  })

  it('points a vault that can’t be encrypted at App Storage', () => {
    expect(describePapelizVaultEncryptionFailureCode('Encryption Not Supported')).toBe('This vault can’t be encrypted. Make a vault of your own in App Storage for that.')
  })

  it('has no browser word in any of those sentences', () => {
    const phoneVaultSentences = [
      ...['Browser Storage Full', 'Not Enough Browser Storage', 'Storage Off', 'Browser Sent No Files', 'Vault Not Found', 'Unknown Settings File'].map((failureCode) =>
        describePapelizFailureCode(failureCode),
      ),
      describePapelizFolderAccessOffReason('unsupported'),
      describePapelizBrowserVaultOffReason('unsupported'),
      describePapelizBrowserVaultOffReason('storage-off'),
      describePapelizVaultEncryptionFailureCode('Encryption Not Supported') ?? '',
    ]
    for (const phoneVaultSentence of phoneVaultSentences) expect(phoneVaultSentence).not.toMatch(papelizBrowserWordPattern)
  })
})

describe('the sample vault’s notes in the phone app', () => {
  it('say the vault lives in memory and Close Vault leads to the start screen, with no tab or page to reload', () => {
    const sampleVaultTexts = papelizSampleVaultNotes.map((sampleVaultNote) => sampleVaultNote.vaultNoteText).join('\n')
    expect(sampleVaultTexts).toContain('kept in memory while Papeliz is open')
    expect(sampleVaultTexts).toContain('- This sample vault lives only in memory. Close it and it starts fresh.')
    expect(sampleVaultTexts).toContain('to go back to the start screen, then open')
    expect(sampleVaultTexts).not.toMatch(/while this tab is open|Reload the page|start page/)
    expect(sampleVaultTexts).not.toMatch(papelizBrowserWordPattern)
  })
})
