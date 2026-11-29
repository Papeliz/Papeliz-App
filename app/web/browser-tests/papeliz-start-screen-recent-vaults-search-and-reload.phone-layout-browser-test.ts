import { expect, test, type Page } from '@playwright/test'

// Recent Vaults in the phone layout, held through the eye previewer (development builds only): a search only a hidden
// vault matches lists it on the phone's screen, its Restore a finger's height; a reload keeps the rows with its thin bar
// over them; and Key on This Device shows on its row.

async function holdStartScreenState(page: Page, previewerState: string) {
  await page.evaluate(async (heldPreviewerState) => {
    const { holdPapelizWorkspaceEyePreviewerState } = await import('/src/modules/workspace/papeliz-workspace-eye-previewer.ts')
    await holdPapelizWorkspaceEyePreviewerState(heldPreviewerState)
  }, previewerState)
  await expect(page.getByRole('region', { name: 'Start' })).toBeVisible()
}

const findStartRegion = (page: Page) => page.getByRole('region', { name: 'Start' })
const findRecentVaultsPanel = (page: Page) => page.getByRole('region', { name: /^(Recent Vaults|Hidden Vaults)$/ })

test('the phone layout lists a hidden match on its screen, keeps the rows on a reload, and says Key on This Device', async ({ page }) => {
  await page.goto('/')
  await expect(findStartRegion(page)).toBeVisible()
  const viewportSize = page.viewportSize()!

  await holdStartScreenState(page, 'start-recent-vaults-search-hidden-match')
  const recentVaultsPanel = findRecentVaultsPanel(page)
  await expect(recentVaultsPanel.getByRole('heading', { name: 'In Hidden Vaults' })).toBeVisible()
  const restoreButton = recentVaultsPanel.getByRole('listitem', { name: 'Trip 2025' }).getByRole('button', { name: 'Restore' })
  await restoreButton.scrollIntoViewIfNeeded()
  await expect(restoreButton).toBeInViewport()
  const restoreBox = (await restoreButton.boundingBox())!
  expect(restoreBox.x + restoreBox.width).toBeLessThanOrEqual(viewportSize.width)
  expect(restoreBox.height).toBeGreaterThanOrEqual(40)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true)

  await holdStartScreenState(page, 'start-recent-vaults-reloading')
  await expect(recentVaultsPanel.getByRole('progressbar', { name: 'Reloading the list' })).toBeVisible()
  await expect(recentVaultsPanel.locator('.papeliz-loading-cover-over-pane')).toHaveCount(0)
  await expect(recentVaultsPanel.getByRole('listitem').filter({ hasText: 'Garden journal' })).toBeVisible()

  await holdStartScreenState(page, 'start-recent-vaults-encrypted')
  await expect(recentVaultsPanel.getByRole('listitem').filter({ hasText: 'Work notes' }).getByText('Key on This Device', { exact: true })).toBeVisible()
})
