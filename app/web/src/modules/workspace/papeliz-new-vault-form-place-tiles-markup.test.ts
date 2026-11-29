import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { PapelizNewVaultForm } from './papeliz-new-vault-form'

// New Vault's Location on the web, as markup: the two storage tiles, each with its line on its own under the title and
// its badge (Recommended, Risky) on a row of its own at the tile's lower left; a tile that is off says why, with no
// badge; and the one place's plain line, which keeps its badge inline before its words.

function renderNewVaultForm(folderAccessOffReasonText: string | null, browserVaultOffReasonText: string | null): string {
  return renderToStaticMarkup(
    createElement(PapelizNewVaultForm, {
      newVaultFormHeadingId: 'test-new-vault-heading',
      folderAccessOffReasonText,
      browserVaultOffReasonText,
      suggestedNewVaultName: 'Notes',
      existingBrowserVaultRecords: [],
      onNewVaultConfirm: () => undefined,
      onNewVaultCancel: () => undefined,
    }),
  )
}

// The markup of one storage tile, from its label to its end, found by the radio's value.
function readNewVaultPlaceTileMarkup(newVaultFormMarkup: string, newVaultPlaceRadioValue: string): string {
  const newVaultPlaceTileMatch = newVaultFormMarkup.match(new RegExp(`<label(?:(?!</label>).)*value="${newVaultPlaceRadioValue}"(?:(?!</label>).)*</label>`, 's'))
  expect(newVaultPlaceTileMatch).not.toBeNull()
  return newVaultPlaceTileMatch?.[0] ?? ''
}

describe('New Vault’s storage tiles on the web', () => {
  it('show each line on its own under the title, and the badge on its own row at the tile’s lower left', () => {
    const newVaultFormMarkup = renderNewVaultForm(null, null)
    const folderStorageTileMarkup = readNewVaultPlaceTileMarkup(newVaultFormMarkup, 'folder-on-disk')
    const browserStorageTileMarkup = readNewVaultPlaceTileMarkup(newVaultFormMarkup, 'browser-vault-in-opfs')
    // The line stands alone, with no badge inside it.
    expect(folderStorageTileMarkup).toMatch(/>Folder Storage<\/span><span class="[^"]*text-papeliz-ink-subtle">A folder on your machine\.<\/span>/)
    expect(browserStorageTileMarkup).toMatch(/>Browser Storage<\/span><span class="[^"]*text-papeliz-ink-subtle">Inside this browser\.<\/span>/)
    // The badge's row closes the tile, takes its whole width, and comes after the radio, so it sits at the lower left.
    expect(folderStorageTileMarkup).toMatch(/<span class="order-last flex basis-full"><span class="[^"]*rounded-full[^"]*text-papeliz-diff-added-ink">Recommended<\/span><\/span><\/label>$/)
    expect(browserStorageTileMarkup).toMatch(/<span class="order-last flex basis-full"><span class="[^"]*rounded-full[^"]*text-papeliz-diff-removed-ink">Risky<\/span><\/span><\/label>$/)
    // The web keeps Browser Storage a place it can choose: none of Papeliz for Windows' off tile.
    expect(newVaultFormMarkup).not.toContain('data-papeliz-new-vault-browser-storage-off-tile')
    expect(newVaultFormMarkup).not.toContain('Only in the web app.')
    // The tile wraps onto the badge's row; the badge has no gap of its own after it.
    for (const newVaultPlaceTileMarkup of [folderStorageTileMarkup, browserStorageTileMarkup]) {
      expect(newVaultPlaceTileMarkup).toMatch(/^<label class="[^"]*\bflex-wrap\b/)
      expect(newVaultPlaceTileMarkup).not.toMatch(/rounded-full[^"]*\bmr-1\b/)
    }
  })

  it('leave the badge off a tile that is off, which says why in place of its line', () => {
    const newVaultFormMarkup = renderNewVaultForm('Folders need Chrome, Edge or Brave.', 'This browser keeps no vaults.')
    const folderStorageTileMarkup = readNewVaultPlaceTileMarkup(newVaultFormMarkup, 'folder-on-disk')
    expect(folderStorageTileMarkup).toContain('Folders need Chrome, Edge or Brave.')
    expect(folderStorageTileMarkup).not.toContain('Recommended')
    expect(folderStorageTileMarkup).not.toContain('flex-wrap')
    expect(readNewVaultPlaceTileMarkup(newVaultFormMarkup, 'browser-vault-in-opfs')).not.toContain('Risky')
  })

  it('keep the badge inline before the words where the browser has one place, as a plain line', () => {
    const newVaultFormMarkup = renderNewVaultForm('Folders need Chrome, Edge or Brave.', null)
    expect(newVaultFormMarkup).not.toContain('value="browser-vault-in-opfs"')
    expect(newVaultFormMarkup).toMatch(/<span class="inline-block rounded-full[^"]*\bmr-1\b[^"]*">Risky<\/span>Inside this browser, the only place it can keep vaults\./)
  })
})
