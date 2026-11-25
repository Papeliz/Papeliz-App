import { expect, test, type Page } from '@playwright/test'

// The file list's header and foot:
// - The header says "Notes" with the vault's note count, and Show Hidden is an eye beside New and Import.
// - Outline and Backlinks are the foot section's own two tabs, the chosen one on a highlight, with the
//   fold at the row's right end. Folded, the row stays with neither tab chosen, and a tab opens straight
//   to its list.
// - The vault switcher sits at the bottom left with the vault's name and its pill. Its menu opens upward:
//   Recent Vaults (the open one checked), then Open Vault…, New Vault… and All Vaults. Leaving the
//   sample vault asks first, since its notes last only while it's open.

async function openSampleVault(page: Page) {
  await page.goto('/')
  await page.getByRole('button', { name: 'Try Sample' }).first().click()
  await expect(page.locator('header').getByText('Sample vault')).toBeVisible()
}

const filesSidebar = (page: Page) => page.getByRole('complementary', { name: 'Files' })

async function seedBrowserVault(page: Page, papelizBrowserVaultName: string) {
  const isBrowserStorageOn = await page.evaluate(() => navigator.storage.getDirectory().then(() => true, () => false))
  test.skip(!isBrowserStorageOn, 'This browser refuses its private storage (Playwright’s WebKit for Windows does), so it keeps no browser vaults.')
  await page.evaluate(async (seededBrowserVaultName) => {
    const { createPapelizBrowserVault } = await import('/src/modules/vault/papeliz-browser-vaults.ts')
    await createPapelizBrowserVault(seededBrowserVaultName)
  }, papelizBrowserVaultName)
}

test('the header says Notes with the count, and Show Hidden is an eye beside New', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await openSampleVault(page)
  const noteCount = await page.evaluate(async () => {
    const { usePapelizWorkspaceStore } = await import('/src/modules/workspace/papeliz-workspace-store.ts')
    return usePapelizWorkspaceStore.getState().vaultTreeEntries.filter((vaultTreeEntry) => vaultTreeEntry.vaultEntryKind === 'note').length
  })
  await expect(filesSidebar(page).getByRole('heading', { level: 2 })).toHaveText(`Notes ${noteCount}`)
  // The count row at the foot is gone.
  await expect(filesSidebar(page).getByText(/^\d+ notes?$/)).toHaveCount(0)
  const showHiddenButton = filesSidebar(page).getByRole('button', { name: 'Show Hidden' })
  await expect(showHiddenButton).toHaveAttribute('aria-pressed', 'false')
  const [showHiddenBox, newBox] = await Promise.all([showHiddenButton.boundingBox(), filesSidebar(page).getByRole('button', { name: 'New', exact: true }).boundingBox()])
  expect(showHiddenBox!.x + showHiddenBox!.width).toBeLessThanOrEqual(newBox!.x)
  expect(Math.abs(showHiddenBox!.y - newBox!.y)).toBeLessThan(2)
  await showHiddenButton.click()
  await expect(showHiddenButton).toHaveAttribute('aria-pressed', 'true')
})

test('Outline and Backlinks are the section’s own tabs, and fold with the chevron at the right', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await openSampleVault(page)
  const outlineBacklinksSection = filesSidebar(page).getByRole('region', { name: 'Outline and Backlinks' })
  await expect(outlineBacklinksSection).toBeVisible()
  await expect(outlineBacklinksSection.getByText('This Note', { exact: true })).toHaveCount(0)
  const outlineBacklinksTabs = outlineBacklinksSection.getByRole('tablist', { name: 'Outline and Backlinks' })
  const outlineTab = outlineBacklinksTabs.getByRole('tab', { name: 'Outline' })
  const backlinksTab = outlineBacklinksTabs.getByRole('tab', { name: /^Backlinks/ })
  await expect(outlineTab).toHaveAttribute('aria-selected', 'true')
  await expect(outlineBacklinksSection.getByRole('navigation', { name: 'Outline' })).toBeVisible()
  // The highlight sits behind the chosen tab, then slides to the other. It is placed in whole pixels (a
  // tab's width may not be), so its edges may be up to a pixel off.
  const readHighlightAgainstTab = (tabName: string | RegExp) =>
    outlineBacklinksTabs.getByRole('tab', { name: tabName }).evaluate((tabElement) => {
      const highlightRect = tabElement.parentElement!.querySelector('.papeliz-sliding-highlight')!.getBoundingClientRect()
      const tabRect = tabElement.getBoundingClientRect()
      return Math.max(Math.abs(highlightRect.left - tabRect.left), Math.abs(highlightRect.right - tabRect.right), Math.abs(highlightRect.top - tabRect.top), Math.abs(highlightRect.bottom - tabRect.bottom))
    })
  await expect.poll(() => readHighlightAgainstTab('Outline')).toBeLessThanOrEqual(1)
  await backlinksTab.click()
  await expect(backlinksTab).toHaveAttribute('aria-selected', 'true')
  await expect(outlineTab).toHaveAttribute('aria-selected', 'false')
  await expect.poll(() => readHighlightAgainstTab(/^Backlinks/)).toBeLessThanOrEqual(1)

  // The fold: at the row's right end, past both tabs.
  const foldButton = outlineBacklinksSection.getByRole('button', { name: 'Fold Outline and Backlinks' })
  const [foldBox, backlinksBox] = await Promise.all([foldButton.boundingBox(), backlinksTab.boundingBox()])
  expect(foldBox!.x).toBeGreaterThan(backlinksBox!.x + backlinksBox!.width)
  await expect(foldButton).toHaveAttribute('aria-expanded', 'true')
  await foldButton.click()
  const openButton = outlineBacklinksSection.getByRole('button', { name: 'Open Outline and Backlinks' })
  await expect(openButton).toHaveAttribute('aria-expanded', 'false')
  // Folded: the row stays, neither tab chosen.
  await expect(outlineTab).toBeVisible()
  await expect(outlineTab).toHaveAttribute('aria-selected', 'false')
  await expect(backlinksTab).toHaveAttribute('aria-selected', 'false')
  // One press on a tab opens straight to it.
  await outlineTab.click()
  await expect(outlineBacklinksSection.getByRole('button', { name: 'Fold Outline and Backlinks' })).toHaveAttribute('aria-expanded', 'true')
  await expect(outlineTab).toHaveAttribute('aria-selected', 'true')
})

test('the vault switcher sits at the bottom left, and its menu opens upward with Recent Vaults and the ways in', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/')
  await seedBrowserVault(page, 'Field Notes')
  await openSampleVault(page)
  const vaultSwitcherButton = filesSidebar(page).getByRole('button', { name: /^Sample vault/ })
  await expect(vaultSwitcherButton).toHaveText('Sample vaultTemporary')
  const [switcherBox, sidebarBox] = await Promise.all([vaultSwitcherButton.boundingBox(), filesSidebar(page).boundingBox()])
  expect(sidebarBox!.y + sidebarBox!.height - (switcherBox!.y + switcherBox!.height)).toBeLessThan(10)

  await vaultSwitcherButton.click()
  await expect(vaultSwitcherButton).toHaveAttribute('aria-expanded', 'true')
  const vaultsMenu = page.getByRole('menu', { name: 'Vaults' })
  await expect(vaultsMenu).toBeVisible()
  const menuBox = (await vaultsMenu.boundingBox())!
  expect(menuBox.y + menuBox.height).toBeLessThanOrEqual(switcherBox!.y)
  // The open vault first, checked and focused; then Field Notes; then the ways in.
  const openVaultItem = vaultsMenu.getByRole('menuitemradio', { name: /^Sample vault/ })
  await expect(openVaultItem).toHaveAttribute('aria-checked', 'true')
  await expect(openVaultItem).toBeFocused()
  await expect(vaultsMenu.getByRole('menuitemradio', { name: /^Field Notes/ })).toHaveAttribute('aria-checked', 'false')
  await expect(vaultsMenu.getByRole('menuitem')).toHaveText(['Open Vault…', 'New Vault…', 'All Vaults'])
  // The arrows move through it; Esc closes it and gives focus back.
  await page.keyboard.press('ArrowDown')
  await expect(vaultsMenu.getByRole('menuitemradio', { name: /^Field Notes/ })).toBeFocused()
  await page.keyboard.press('End')
  await expect(vaultsMenu.getByRole('menuitem', { name: 'All Vaults' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(vaultsMenu).toHaveCount(0)
  await expect(vaultSwitcherButton).toBeFocused()
})

test('leaving the sample vault for another asks first, and the other vault opens; All Vaults goes to the start screen', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/')
  await seedBrowserVault(page, 'Field Notes')
  await openSampleVault(page)
  await filesSidebar(page).getByRole('button', { name: /^Sample vault/ }).click()
  await page.getByRole('menu', { name: 'Vaults' }).getByRole('menuitemradio', { name: /^Field Notes/ }).click()
  const closeSampleVaultQuestion = page.getByRole('dialog', { name: 'Close “Sample vault”?' })
  await expect(closeSampleVaultQuestion).toBeVisible()
  // Cancel keeps the sample vault open.
  await closeSampleVaultQuestion.getByRole('button', { name: 'Cancel' }).click()
  await expect(filesSidebar(page).getByRole('button', { name: /^Sample vault/ })).toBeVisible()

  await filesSidebar(page).getByRole('button', { name: /^Sample vault/ }).click()
  await page.getByRole('menu', { name: 'Vaults' }).getByRole('menuitemradio', { name: /^Field Notes/ }).click()
  await page.getByRole('dialog', { name: 'Close “Sample vault”?' }).getByRole('button', { name: 'Close Vault' }).click()
  const fieldNotesSwitcherButton = filesSidebar(page).getByRole('button', { name: 'Field Notes', exact: true })
  await expect(fieldNotesSwitcherButton).toBeVisible()

  // A browser vault's notes are kept, so All Vaults goes straight to the start screen.
  await fieldNotesSwitcherButton.click()
  await page.getByRole('menu', { name: 'Vaults' }).getByRole('menuitem', { name: 'All Vaults' }).click()
  await expect(page.getByRole('region', { name: 'Start' })).toBeVisible()
})

test('New Vault… in the switcher opens the start screen on New Vault’s form', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/')
  await seedBrowserVault(page, 'Field Notes')
  await page.reload()
  await page.getByRole('button', { name: /^Field Notes/ }).first().click()
  const fieldNotesSwitcherButton = filesSidebar(page).getByRole('button', { name: 'Field Notes', exact: true })
  await expect(fieldNotesSwitcherButton).toBeVisible()
  await fieldNotesSwitcherButton.click()
  await page.getByRole('menu', { name: 'Vaults' }).getByRole('menuitem', { name: 'New Vault…' }).click()
  await expect(page.getByRole('region', { name: 'New Vault' })).toBeVisible()
})

test('New Vault… in the switcher suggests a name no vault has, even before the start screen has read its vaults', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/')
  await seedBrowserVault(page, 'Notes')
  await seedBrowserVault(page, 'Field Notes')
  await page.reload()
  await page.getByRole('button', { name: /^Field Notes/ }).first().click()
  const fieldNotesSwitcherButton = filesSidebar(page).getByRole('button', { name: 'Field Notes', exact: true })
  await fieldNotesSwitcherButton.click()
  await page.getByRole('menu', { name: 'Vaults' }).getByRole('menuitem', { name: 'New Vault…' }).click()
  const newVaultNameField = page.getByRole('region', { name: 'New Vault' }).getByLabel('Vault Name')
  await expect(newVaultNameField).toHaveValue('Notes 2')
  // Once the person types, the name is theirs.
  await newVaultNameField.fill('Garden')
  await expect(newVaultNameField).toHaveValue('Garden')
})
