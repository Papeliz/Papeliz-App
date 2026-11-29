import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { describePapelizFolderAccessOffReason } from '../vault/papeliz-folder-access-support'
import { PapelizNewVaultForm } from './papeliz-new-vault-form'
import { readPapelizMarkupReadableWords } from './papeliz-phone-words-markup.test-support'

// New Vault in Papeliz for Android and iOS, as markup. The phone opens no folder, so New Vault shows its one place,
// App Storage, as a plain line with Risky and why, and no Compare, which weighs a folder against a browser. No word
// people read names a browser, its words for screen readers included.
vi.mock('virtual:papeliz-mobile-platform-availability', () => ({ isPapelizMobileApp: true }))

const papelizBrowserWordPattern = /browser/i

function renderPhoneNewVaultForm(browserVaultOffReasonText: string | null): string {
  return renderToStaticMarkup(
    createElement(PapelizNewVaultForm, {
      newVaultFormHeadingId: 'test-new-vault-heading',
      folderAccessOffReasonText: describePapelizFolderAccessOffReason('unsupported'),
      browserVaultOffReasonText,
      suggestedNewVaultName: 'Notes',
      existingBrowserVaultRecords: [],
      areNewVaultEncryptionAndSyncPartsShown: true,
      onNewVaultConfirm: () => undefined,
      onNewVaultCancel: () => undefined,
    }),
  )
}

describe('New Vault in the phone app', () => {
  it('shows App Storage as its one place, inside the app on this phone, with no Compare', () => {
    const newVaultFormMarkup = renderPhoneNewVaultForm(null)
    expect(newVaultFormMarkup).not.toContain('value="browser-vault-in-opfs"')
    expect(newVaultFormMarkup).toMatch(/>App Storage<\/span>/)
    expect(newVaultFormMarkup).toContain('Inside the app on this phone, the only place it can keep vaults. Download backups to keep your notes safe.')
    expect(newVaultFormMarkup).toContain('>Risky<')
    expect(newVaultFormMarkup).not.toContain('>Compare<')
    expect(readPapelizMarkupReadableWords(newVaultFormMarkup)).not.toMatch(papelizBrowserWordPattern)
  })

  it('names App Storage and this phone where neither place can keep a vault', () => {
    const newVaultFormMarkup = renderPhoneNewVaultForm('App Storage won’t keep vaults right now. Restart Papeliz, then try again.')
    expect(newVaultFormMarkup).toContain('value="browser-vault-in-opfs"')
    expect(newVaultFormMarkup).toContain('Papeliz can’t open folders on this phone yet. Keep your vaults in App Storage.')
    expect(newVaultFormMarkup).toContain('App Storage won’t keep vaults right now. Restart Papeliz, then try again.')
    expect(newVaultFormMarkup).not.toContain('>Compare<')
    expect(readPapelizMarkupReadableWords(newVaultFormMarkup)).not.toMatch(papelizBrowserWordPattern)
  })
})
