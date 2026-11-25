import { expect, test, type Page } from '@playwright/test'

// A recent vault's row on the start screen ends with when it was last opened and its ··· menu, with no Hide button of
// its own: Hide is in ··· and in the row's right-click menu, and moves the vault to Hidden Vaults. A browser that
// refuses its private storage keeps no browser vaults, so these skip there.

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  const isBrowserStorageOn = await page.evaluate(() => navigator.storage.getDirectory().then(() => true, () => false))
  test.skip(!isBrowserStorageOn, 'This browser refuses its private storage (Playwright’s WebKit for Windows does), so it keeps no browser vaults.')
})

// Makes an empty browser vault straight through the app's own modules, as one left from an earlier visit would be.
async function seedRecentBrowserVault(page: Page, papelizBrowserVaultName: string) {
  await page.evaluate(async (seededBrowserVaultName) => {
    const { createPapelizBrowserVault } = await import('/src/modules/vault/papeliz-browser-vaults.ts')
    await createPapelizBrowserVault(seededBrowserVaultName)
  }, papelizBrowserVaultName)
  await page.reload()
}

// Hidden Vaults lists the vault, and Recent Vaults no longer does.
async function expectRecentVaultHidden(page: Page, papelizBrowserVaultName: string) {
  await expect(page.getByRole('button', { name: `More for ${papelizBrowserVaultName}` })).toHaveCount(0)
  await page.getByRole('button', { name: 'Hidden Vaults (1)' }).click()
  await expect(page.getByRole('listitem').filter({ hasText: papelizBrowserVaultName })).toHaveCount(1)
}

test('a recent vault’s row ends with its time and ···, with no Hide button, and ··· › Hide hides it', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await seedRecentBrowserVault(page, 'Field Notes')
  const moreButton = page.getByRole('button', { name: 'More for Field Notes' })
  const recentVaultRow = page.getByRole('listitem').filter({ has: moreButton })
  await expect(recentVaultRow).toHaveCount(1)
  await moreButton.hover()
  await expect(recentVaultRow.getByRole('button', { name: /^Hide/ })).toHaveCount(0)
  // ··· sits at the row's end, inside it.
  const [recentVaultRowBox, moreButtonBox] = await Promise.all([recentVaultRow.boundingBox(), moreButton.boundingBox()])
  expect(moreButtonBox!.x + moreButtonBox!.width).toBeLessThanOrEqual(recentVaultRowBox!.x + recentVaultRowBox!.width)
  expect(recentVaultRowBox!.x + recentVaultRowBox!.width - (moreButtonBox!.x + moreButtonBox!.width)).toBeLessThan(16)
  await moreButton.click()
  await page.getByRole('menu', { name: 'Field Notes' }).getByRole('menuitem', { name: 'Hide' }).click()
  await expectRecentVaultHidden(page, 'Field Notes')
})

test('a recent vault’s right-click menu has Hide too', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await seedRecentBrowserVault(page, 'Field Notes')
  const recentVaultRow = page.getByRole('listitem').filter({ has: page.getByRole('button', { name: 'More for Field Notes' }) })
  await recentVaultRow.click({ button: 'right' })
  await page.getByRole('menu', { name: 'Field Notes' }).getByRole('menuitem', { name: 'Hide' }).click()
  await expectRecentVaultHidden(page, 'Field Notes')
})

// The time, faded out where ··· shows, never takes ···'s click: not even right after Esc closes the right-click menu,
// with the row still hovered and focused, when it used to.
test('··· opens its menu right after Esc closes the right-click menu', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await seedRecentBrowserVault(page, 'Field Notes')
  const moreButton = page.getByRole('button', { name: 'More for Field Notes' })
  const recentVaultRow = page.getByRole('listitem').filter({ has: moreButton })
  const recentVaultMenu = page.getByRole('menu', { name: 'Field Notes' })
  await recentVaultRow.click({ button: 'right' })
  await expect(recentVaultMenu).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(recentVaultMenu).toHaveCount(0)
  await page.waitForTimeout(400)
  await moreButton.click({ timeout: 5_000 })
  await expect(recentVaultMenu.getByRole('menuitem', { name: 'Hide' })).toBeVisible()
})
