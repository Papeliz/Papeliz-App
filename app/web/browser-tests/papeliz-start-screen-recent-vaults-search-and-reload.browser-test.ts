import { expect, test, type Page } from '@playwright/test'

// Recent Vaults on the start card, held through the eye previewer (development builds only):
// - a search that finds nothing shows what was searched, a hint and Clear Search, in the look of the card's other empty
//   states; hidden vaults that match are listed under In Hidden Vaults instead, each with Restore;
// - a reload keeps the rows readable and pressable, with a thin bar along the list's top and the reload button in blue;
// - an End-to-end vault whose key this device keeps says Key on This Device, and its tooltip says what that means.

async function holdStartScreenState(page: Page, previewerState: string) {
  await page.evaluate(async (heldPreviewerState) => {
    const { holdPapelizWorkspaceEyePreviewerState } = await import('/src/modules/workspace/papeliz-workspace-eye-previewer.ts')
    await holdPapelizWorkspaceEyePreviewerState(heldPreviewerState)
  }, previewerState)
  await expect(page.getByRole('region', { name: 'Start' })).toBeVisible()
}

// The held start screen again, with its hidden vaults renamed, for a search that several hidden vaults match.
async function renameHeldHiddenVaults(page: Page, hiddenVaultNames: string[]) {
  await page.evaluate(async (newHiddenVaultNames) => {
    const { usePapelizStartScreenEyePreviewStore } = await import('/src/modules/workspace/papeliz-start-screen-eye-preview-store.ts')
    const heldStartScreenEyePreview = usePapelizStartScreenEyePreviewStore.getState().heldStartScreenEyePreview!
    let hiddenVaultIndex = 0
    usePapelizStartScreenEyePreviewStore.setState({
      heldStartScreenEyePreview: {
        ...heldStartScreenEyePreview,
        startScreenEyePreviewNumber: heldStartScreenEyePreview.startScreenEyePreviewNumber + 1000,
        previewRememberedVaultFolders: heldStartScreenEyePreview.previewRememberedVaultFolders.map((previewRecentVault) =>
          (previewRecentVault.papelizVaultHiddenAt ?? null) === null
            ? previewRecentVault
            : { ...previewRecentVault, papelizVaultDisplayName: newHiddenVaultNames[hiddenVaultIndex++] ?? previewRecentVault.papelizVaultDisplayName },
        ),
      },
    })
  }, hiddenVaultNames)
}

const findStartRegion = (page: Page) => page.getByRole('region', { name: 'Start' })
// The panel beside the start card's actions, named by its heading: Recent Vaults, or Hidden Vaults.
const findRecentVaultsPanel = (page: Page) => page.getByRole('region', { name: /^(Recent Vaults|Hidden Vaults)$/ })
const findRecentVaultSearchBox = (page: Page) => findRecentVaultsPanel(page).getByRole('searchbox')
const findRecentVaultRow = (page: Page, vaultName: string) => findRecentVaultsPanel(page).getByRole('listitem').filter({ hasText: vaultName })
const findRecentHeading = (page: Page) => page.locator('#papeliz-welcome-recent-heading')

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/')
  await expect(findStartRegion(page)).toBeVisible()
})

test('a search that finds nothing shows what was searched, a hint and Clear Search, which brings the list back', async ({ page }) => {
  await holdStartScreenState(page, 'start-recent-vaults-search-no-match')
  const recentVaultsPanel = findRecentVaultsPanel(page)
  await expect(recentVaultsPanel.getByText('No Vault Matches “Taxes”', { exact: true })).toBeVisible()
  await expect(recentVaultsPanel.getByText('Check the spelling, or try fewer letters.', { exact: true })).toBeVisible()
  await expect(recentVaultsPanel.getByText(/No recent vault matches/)).toHaveCount(0)
  await expect(recentVaultsPanel.getByRole('button', { name: 'Show Hidden' })).toHaveCount(0)

  await recentVaultsPanel.getByRole('button', { name: 'Clear Search' }).click()
  await expect(findRecentVaultSearchBox(page)).toHaveValue('')
  await expect(findRecentVaultSearchBox(page)).toBeFocused()
  await expect(findRecentVaultRow(page, 'Garden journal')).toBeVisible()
  await expect(recentVaultsPanel.getByRole('button', { name: 'Clear Search' })).toHaveCount(0)
})

// The hidden vaults a Recent Vaults search finds, listed under In Hidden Vaults.
const findHiddenMatchList = (page: Page) => findRecentVaultsPanel(page).getByRole('list', { name: 'In Hidden Vaults' })

test('a search only a hidden vault matches lists it under In Hidden Vaults, with Restore', async ({ page }) => {
  await holdStartScreenState(page, 'start-recent-vaults-listed')
  const recentVaultsPanel = findRecentVaultsPanel(page)
  await findRecentVaultSearchBox(page).fill('Trip')
  await expect(recentVaultsPanel.getByText('No vault on Recent Vaults matches “Trip”.', { exact: true })).toBeVisible()
  await expect(recentVaultsPanel.getByRole('heading', { name: 'In Hidden Vaults' })).toBeVisible()
  const hiddenMatchRow = findHiddenMatchList(page).getByRole('listitem', { name: 'Trip 2025' })
  await expect(hiddenMatchRow).toBeVisible()
  await expect(hiddenMatchRow).toContainText('Browser Storage')
  await expect(hiddenMatchRow.getByRole('button', { name: 'Restore' })).toBeEnabled()
  await expect(findHiddenMatchList(page).getByRole('listitem')).toHaveCount(1)
  // Not an empty state: no big title, and no Show Hidden.
  await expect(recentVaultsPanel.getByText('No Vault Matches “Trip”', { exact: true })).toHaveCount(0)
  await expect(recentVaultsPanel.getByRole('button', { name: 'Show Hidden' })).toHaveCount(0)
  await expect(findRecentHeading(page)).toHaveText('Recent Vaults')

  // In a preview, Restore says it's a preview, and the list stays as it is.
  await hiddenMatchRow.getByRole('button', { name: 'Restore' }).click()
  await expect(page.locator('[data-papeliz-workspace-notice-stack]')).toContainText('preview')
  await expect(hiddenMatchRow).toBeVisible()
})

test('the previewer’s hidden match state, and a search several hidden vaults match, each listed with Restore', async ({ page }) => {
  await holdStartScreenState(page, 'start-recent-vaults-search-hidden-match')
  await expect(findHiddenMatchList(page).getByRole('listitem', { name: 'Trip 2025' })).toBeVisible()

  await renameHeldHiddenVaults(page, ['Trip 2024', 'Trip 2025'])
  await findRecentVaultSearchBox(page).fill('Trip')
  const hiddenMatchRows = findHiddenMatchList(page).getByRole('listitem')
  await expect(hiddenMatchRows).toHaveCount(2)
  await expect(findHiddenMatchList(page).getByRole('listitem', { name: 'Trip 2024' }).getByRole('button', { name: 'Restore' })).toBeVisible()
  await expect(findHiddenMatchList(page).getByRole('listitem', { name: 'Trip 2025' }).getByRole('button', { name: 'Restore' })).toBeVisible()
})

test('a Hidden list search that finds nothing has Clear Search and no Show Hidden', async ({ page }) => {
  await holdStartScreenState(page, 'start-hidden-vaults-search-no-match')
  const recentVaultsPanel = findRecentVaultsPanel(page)
  await expect(recentVaultsPanel.getByText('No Hidden Vault Matches “Taxes”', { exact: true })).toBeVisible()
  await expect(recentVaultsPanel.getByText('Check the spelling, or try fewer letters.', { exact: true })).toBeVisible()
  await expect(recentVaultsPanel.getByRole('button', { name: 'Show Hidden' })).toHaveCount(0)
  await recentVaultsPanel.getByRole('button', { name: 'Clear Search' }).click()
  await expect(findRecentHeading(page)).toHaveText('Hidden Vaults')
  await expect(findRecentVaultRow(page, 'Trip 2025')).toBeVisible()
})

test('Recent Vaults searches vaults only: a file’s name finds nothing there', async ({ page }) => {
  await holdStartScreenState(page, 'start-recent-vaults-listed')
  const recentVaultsPanel = findRecentVaultsPanel(page)
  await findRecentVaultSearchBox(page).fill('shopping')
  await expect(recentVaultsPanel.getByText('No Vault Matches “shopping”', { exact: true })).toBeVisible()
  await expect(recentVaultsPanel.getByText('Recent Files', { exact: true })).toHaveCount(0)
})

test('a reload keeps the rows readable and pressable, with a thin bar along the list’s top and the button in blue', async ({ page }) => {
  await holdStartScreenState(page, 'start-recent-vaults-reloading')
  const recentVaultsPanel = findRecentVaultsPanel(page)
  await expect(recentVaultsPanel.locator('.papeliz-loading-cover-over-pane')).toHaveCount(0)
  const reloadBar = recentVaultsPanel.getByRole('progressbar', { name: 'Reloading the list' })
  await expect(reloadBar).toBeVisible()
  const reloadBarBox = (await reloadBar.boundingBox())!
  expect(reloadBarBox.height).toBe(3)
  const firstRowBox = (await findRecentVaultRow(page, 'Garden journal').boundingBox())!
  expect(reloadBarBox.y + reloadBarBox.height).toBeLessThanOrEqual(firstRowBox.y)

  // Nothing covers the rows: the row itself is what's under its middle.
  const isFirstRowUncovered = await page.evaluate(
    ({ pointX, pointY }) => document.elementFromPoint(pointX, pointY)?.closest('li')?.textContent?.includes('Garden journal') === true,
    { pointX: firstRowBox.x + firstRowBox.width / 2, pointY: firstRowBox.y + firstRowBox.height / 2 },
  )
  expect(isFirstRowUncovered).toBe(true)

  const reloadButton = recentVaultsPanel.getByRole('button', { name: 'Reload the List' })
  await expect(reloadButton).toHaveAttribute('aria-busy', 'true')
  const reloadButtonColors = await reloadButton.evaluate((reloadButtonElement) => {
    const colorProbe = document.createElement('span')
    colorProbe.style.backgroundColor = 'var(--color-papeliz-blue-soft)'
    colorProbe.style.color = 'var(--color-papeliz-blue)'
    document.body.append(colorProbe)
    const probeStyle = getComputedStyle(colorProbe)
    const buttonStyle = getComputedStyle(reloadButtonElement)
    const comparedColors = {
      buttonBackground: buttonStyle.backgroundColor,
      blueSoft: probeStyle.backgroundColor,
      buttonColor: buttonStyle.color,
      blue: probeStyle.color,
    }
    colorProbe.remove()
    return comparedColors
  })
  expect(reloadButtonColors.buttonBackground).toBe(reloadButtonColors.blueSoft)
  expect(reloadButtonColors.buttonColor).toBe(reloadButtonColors.blue)
})

test('pressing Reload shows the bar while the rows stay, then takes it away', async ({ page }) => {
  await holdStartScreenState(page, 'start-recent-vaults-listed')
  const recentVaultsPanel = findRecentVaultsPanel(page)
  const reloadButton = recentVaultsPanel.getByRole('button', { name: 'Reload the List' })
  await reloadButton.click()
  await expect(recentVaultsPanel.getByRole('progressbar', { name: 'Reloading the list' })).toBeVisible()
  await expect(findRecentVaultRow(page, 'Garden journal')).toBeVisible()
  await expect(recentVaultsPanel.getByText('Reloading…')).toHaveCount(0)
  await expect(recentVaultsPanel.getByRole('progressbar', { name: 'Reloading the list' })).toHaveCount(0)
  await expect(reloadButton).not.toHaveAttribute('aria-busy', 'true')
})

test('an End-to-end vault whose key this device keeps says Key on This Device, and its tooltip says what that means', async ({ page }) => {
  await holdStartScreenState(page, 'start-recent-vaults-encrypted')
  const rememberedVaultRow = findRecentVaultRow(page, 'Work notes')
  await expect(rememberedVaultRow).toContainText('Key on This Device')
  await expect(rememberedVaultRow).not.toContainText('Remembered')
  await expect(findRecentVaultRow(page, 'Garden journal')).not.toContainText('Key on This Device')

  await rememberedVaultRow.locator('[data-papeliz-vault-row-words]').getByText('Key on This Device', { exact: true }).hover()
  const chipTooltip = page.locator('body > div[aria-hidden="true"]').filter({ hasText: 'Other devices still ask for it.' })
  await expect(chipTooltip).toBeVisible()
  await expect(chipTooltip).toHaveText(
    'Key on This DeviceYou ticked Keep the Key on This Device, so it opens here without the passphrase. Other devices still ask for it. Turn it off in Settings › Vault.',
  )
})
