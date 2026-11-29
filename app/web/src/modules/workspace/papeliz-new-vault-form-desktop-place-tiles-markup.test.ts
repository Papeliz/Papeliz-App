import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { PapelizNewVaultForm } from './papeliz-new-vault-form'

// New Vault's Location in Papeliz for Windows, as markup: Folder Storage, chosen, with Recommended at its lower left,
// beside Browser Storage, which can't be chosen. Browser Storage sits in a soft red, with an info icon after its name,
// the line "Only in the web app.", Risky at its lower left, and the note on why as the radio's description.

vi.mock('virtual:papeliz-desktop-platform-availability', () => ({ isPapelizDesktopApp: true }))

const browserStorageOffNoteWords = 'For your Protection, Browser Storage is disabled in the Desktop App because clearing Browser Data could erase your Stored Vaults.'

function renderDesktopNewVaultForm(): string {
  return renderToStaticMarkup(
    createElement(PapelizNewVaultForm, {
      newVaultFormHeadingId: 'test-new-vault-heading',
      folderAccessOffReasonText: null,
      browserVaultOffReasonText: null,
      suggestedNewVaultName: 'Notes',
      existingBrowserVaultRecords: [],
      onNewVaultParentFolderPick: async () => null,
      isNewVaultDefaultParentFolderRead: false,
      onNewVaultConfirm: () => undefined,
      onNewVaultCancel: () => undefined,
    }),
  )
}

function readDesktopNewVaultPlaceTileMarkup(newVaultFormMarkup: string, newVaultPlaceRadioValue: string): string {
  const newVaultPlaceTileMatch = newVaultFormMarkup.match(new RegExp(`<label(?:(?!</label>).)*value="${newVaultPlaceRadioValue}"(?:(?!</label>).)*</label>`, 's'))
  expect(newVaultPlaceTileMatch).not.toBeNull()
  return newVaultPlaceTileMatch?.[0] ?? ''
}

describe('New Vault’s storage tiles in Papeliz for Windows', () => {
  it('show Folder Storage chosen, with Recommended at its lower left, and no Compare', () => {
    const newVaultFormMarkup = renderDesktopNewVaultForm()
    expect(newVaultFormMarkup).toContain('role="radiogroup"')
    const folderStorageTileMarkup = readDesktopNewVaultPlaceTileMarkup(newVaultFormMarkup, 'folder-on-disk')
    expect(folderStorageTileMarkup).toMatch(/checked="" value="folder-on-disk"/)
    expect(folderStorageTileMarkup).toMatch(/>Folder Storage<\/span><span class="[^"]*text-papeliz-ink-subtle">A folder on your machine\.<\/span>/)
    expect(folderStorageTileMarkup).toMatch(/<span class="order-last flex basis-full"><span class="[^"]*rounded-full[^"]*">Recommended<\/span><\/span><\/label>$/)
    expect(newVaultFormMarkup).not.toContain('>Compare<')
  })

  it('show Browser Storage off, in a soft red, with its info icon, its line, Risky at its lower left and the note for screen readers', () => {
    const newVaultFormMarkup = renderDesktopNewVaultForm()
    const browserStorageTileMarkup = readDesktopNewVaultPlaceTileMarkup(newVaultFormMarkup, 'browser-vault-in-opfs')
    expect(browserStorageTileMarkup).toMatch(/^<label data-papeliz-new-vault-browser-storage-off-tile="" class="[^"]*\bcursor-not-allowed\b[^"]*\bborder-papeliz-diff-removed-ink\/28\b/)
    const browserStorageRadioMarkup = browserStorageTileMarkup.match(/<input [^>]*value="browser-vault-in-opfs"[^>]*>/)?.[0] ?? ''
    expect(browserStorageRadioMarkup).toContain('type="radio"')
    expect(browserStorageRadioMarkup).toContain('disabled=""')
    expect(browserStorageRadioMarkup).not.toContain('checked=""')
    expect(browserStorageTileMarkup).toContain('aria-label="About Browser Storage in the Desktop App"')
    expect(browserStorageTileMarkup).toContain('>Only in the web app.</span>')
    expect(browserStorageTileMarkup).not.toContain('Inside this browser.')
    expect(browserStorageTileMarkup).toMatch(/<span id="[^"]*-badge" class="order-last flex basis-full"><span class="[^"]*text-papeliz-diff-removed-ink">Risky<\/span><\/span><\/label>$/)
    // The note is the radio's and the info icon's description, word for word; it shows on screen only on hover or focus.
    const browserStorageOffNoteIdMatch = browserStorageTileMarkup.match(/aria-describedby="([^"]*-note)"/)
    expect(browserStorageOffNoteIdMatch).not.toBeNull()
    expect(newVaultFormMarkup).toContain(`<span id="${browserStorageOffNoteIdMatch?.[1]}" class="sr-only">${browserStorageOffNoteWords}</span>`)
    expect(newVaultFormMarkup).not.toContain('data-papeliz-new-vault-browser-storage-off-note')
  })

  it('keep the folder the vault goes in under the tiles', () => {
    const newVaultFormMarkup = renderDesktopNewVaultForm()
    const browserStorageTileIndex = newVaultFormMarkup.indexOf('value="browser-vault-in-opfs"')
    expect(browserStorageTileIndex).toBeGreaterThan(-1)
    expect(newVaultFormMarkup.indexOf('Where the vault’s folder goes: ')).toBeGreaterThan(browserStorageTileIndex)
  })
})
