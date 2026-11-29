import { expect, test, type Page } from '@playwright/test'

// Open File's page on the start card, held through the eye previewer (development builds only):
// - Recent Vaults lists vaults only. With files opened on their own before, Open File in the sidebar shows its own page:
//   Recent Files, newest first, and Choose File… for the file window. With none, Open File goes straight to the window.
// - A recent vault's marks: Local with a crossed-out cloud, Sync Closed, Needs Access and Missing; Try Again in the main
//   blue; a download's size and time left on a small line under its bar.
// - The lists scroll with the thin blue scrollbar.

async function holdStartScreenState(page: Page, previewerState: string) {
  await page.evaluate(async (heldPreviewerState) => {
    const { holdPapelizWorkspaceEyePreviewerState } = await import('/src/modules/workspace/papeliz-workspace-eye-previewer.ts')
    await holdPapelizWorkspaceEyePreviewerState(heldPreviewerState)
  }, previewerState)
  await expect(page.getByRole('region', { name: 'Start' })).toBeVisible()
}

const findStartRegion = (page: Page) => page.getByRole('region', { name: 'Start' })
const findSidebarAction = (page: Page, actionTitle: string) => findStartRegion(page).getByRole('button', { name: new RegExp(`^${actionTitle}`) })
const findRecentVaultRow = (page: Page, vaultName: string) => page.getByRole('region', { name: 'Recent Vaults' }).getByRole('listitem').filter({ hasText: vaultName })

// The colour a CSS variable of the app's resolves to, as a computed background colour.
const readAppColor = (page: Page, colorVariableName: string) =>
  page.evaluate((probedColorVariableName) => {
    const colorProbe = document.createElement('span')
    colorProbe.style.backgroundColor = `var(${probedColorVariableName})`
    document.body.append(colorProbe)
    const probedColor = getComputedStyle(colorProbe).backgroundColor
    colorProbe.remove()
    return probedColor
  }, colorVariableName)

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/')
  await expect(findStartRegion(page)).toBeVisible()
})

test('files opened before are on Open File’s page, not in Recent Vaults, and Recent Vaults comes back from the sidebar', async ({ page }) => {
  await holdStartScreenState(page, 'start-recent-files-only')
  const recentVaultsPanel = page.getByRole('region', { name: 'Recent Vaults' })
  await expect(recentVaultsPanel.getByText('No Vaults Yet', { exact: true })).toBeVisible()
  await expect(recentVaultsPanel.getByText('Recent Files', { exact: true })).toHaveCount(0)
  await expect(recentVaultsPanel.getByText('meeting-notes.md')).toHaveCount(0)

  await findSidebarAction(page, 'Open File').click()
  const openFilePanel = page.getByRole('region', { name: 'Open File' })
  await expect(openFilePanel.getByRole('heading', { name: 'Recent Files' })).toBeVisible()
  await expect(openFilePanel.getByRole('list', { name: 'Recent Files' }).getByRole('listitem')).toHaveCount(3)
  await expect(openFilePanel.getByRole('button', { name: /^meeting-notes\.md File · Read Only/ })).toBeVisible()
  await expect(openFilePanel.getByRole('button', { name: 'Choose File…' })).toBeVisible()
  await expect(openFilePanel.getByText('Each file opens on its own, read only.', { exact: true })).toBeVisible()
  await expect(findSidebarAction(page, 'Open File')).toHaveAttribute('aria-current', 'true')
  await expect(findSidebarAction(page, 'Recent Vaults')).not.toHaveAttribute('aria-current', 'true')

  await findSidebarAction(page, 'Recent Vaults').click()
  await expect(page.locator('#papeliz-welcome-recent-heading')).toHaveText('Recent Vaults')
  await expect(findSidebarAction(page, 'Open File')).not.toHaveAttribute('aria-current', 'true')
})

test('the previewer holds Open File’s page, and Choose File… opens the file window, which a preview doesn’t', async ({ page }) => {
  await holdStartScreenState(page, 'start-recent-vaults-with-files')
  const openFilePanel = page.getByRole('region', { name: 'Open File' })
  await expect(openFilePanel.getByRole('button', { name: /^shopping-list\.txt File · Read Only/ })).toBeVisible()
  await openFilePanel.getByRole('button', { name: 'Choose File…' }).click()
  await expect(page.locator('[data-papeliz-workspace-notice-stack]')).toContainText('This is a preview, so no changes were made.')
})

test('with no file opened before, Open File goes straight to the file window', async ({ page }) => {
  await holdStartScreenState(page, 'start-recent-vaults-listed')
  await findSidebarAction(page, 'Open File').click()
  // In a preview the window doesn't open: it says so, and no page of its own shows.
  await expect(page.locator('[data-papeliz-workspace-notice-stack]')).toContainText('This is a preview, so no changes were made.')
  await expect(page.getByRole('region', { name: 'Open File' })).toHaveCount(0)
  await expect(page.locator('#papeliz-welcome-recent-heading')).toHaveText('Recent Vaults')
})

test('a recent vault’s marks: Local with a crossed-out cloud, Sync Closed, Needs Access and Missing', async ({ page }) => {
  await holdStartScreenState(page, 'start-recent-vaults-sync-badges')
  const localMark = findRecentVaultRow(page, 'Reading notes').locator('[data-papeliz-vault-row-words]').getByText('Local', { exact: true })
  await expect(localMark.locator('svg.lucide-cloud-off')).toHaveCount(1)

  await holdStartScreenState(page, 'start-recent-vaults-sync-closed')
  const syncClosedMark = findRecentVaultRow(page, 'Garden journal').locator('[data-papeliz-vault-row-words]').getByText('Sync Closed', { exact: true })
  await expect(syncClosedMark).toBeVisible()
  await syncClosedMark.hover()
  await expect(page.locator('body > div[aria-hidden="true"]').filter({ hasText: 'Its notes stay on this device, and it no longer syncs.' })).toBeVisible()

  await holdStartScreenState(page, 'start-recent-vaults-choose-again')
  await expect(findRecentVaultRow(page, 'Garden journal')).toContainText('Needs Access')
  await expect(findRecentVaultRow(page, 'Garden journal')).not.toContainText('Choose Again')
  await expect(findRecentVaultRow(page, 'Work notes')).toContainText('Missing')
  await expect(findRecentVaultRow(page, 'Work notes')).not.toContainText('Needs Access')
})

test('a download shows its size and time left on a small line under its bar, with the file count beside its icon', async ({ page }) => {
  await holdStartScreenState(page, 'start-recent-vaults-sync-downloading')
  const downloadRow = findRecentVaultRow(page, 'Garden journal')
  await expect(downloadRow.getByRole('status')).toContainText('Downloading 37 of 120 files')
  await expect(downloadRow.getByRole('status')).not.toContainText('MB')
  const downloadBar = downloadRow.getByRole('progressbar', { name: 'Downloading' })
  const sizeWords = downloadRow.getByText('12.4 MB of 40.2 MB', { exact: true })
  const timeLeftWords = downloadRow.getByText('About 2 Min Left', { exact: true })
  await expect(sizeWords).toBeVisible()
  await expect(timeLeftWords).toBeVisible()
  // Under the bar: the size at its left, the time left at its right.
  const [barBox, sizeBox, timeLeftBox] = [(await downloadBar.boundingBox())!, (await sizeWords.boundingBox())!, (await timeLeftWords.boundingBox())!]
  expect(sizeBox.y).toBeGreaterThan(barBox.y)
  expect(sizeBox.x + sizeBox.width).toBeLessThan(timeLeftBox.x)
  await expect(downloadRow).toContainText('30%')
})

test('a stopped download’s Try Again is the main blue', async ({ page }) => {
  await holdStartScreenState(page, 'start-recent-vaults-sync-download-stopped')
  const tryAgainButton = findRecentVaultRow(page, 'Garden journal').getByRole('button', { name: 'Try Again' })
  await expect(tryAgainButton).toBeVisible()
  const tryAgainBackground = await tryAgainButton.evaluate((tryAgainButtonElement) => getComputedStyle(tryAgainButtonElement).backgroundColor)
  expect(tryAgainBackground).toBe(await readAppColor(page, '--color-papeliz-gradient-start'))
})

test('a long list scrolls with the thin blue scrollbar', async ({ page }) => {
  await holdStartScreenState(page, 'start-recent-vaults-many')
  const recentVaultList = page.getByRole('region', { name: 'Recent Vaults' }).getByRole('list')
  await expect(recentVaultList).toHaveClass(/papeliz-recent-vaults-scroller/)
  expect(await recentVaultList.evaluate((recentVaultListElement) => recentVaultListElement.scrollHeight > recentVaultListElement.clientHeight)).toBe(true)
})
