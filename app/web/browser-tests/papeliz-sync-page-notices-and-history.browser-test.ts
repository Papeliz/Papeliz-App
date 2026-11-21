import { expect, test, type Page } from '@playwright/test'

// The Sync page on the development fake engine, with a browser vault synced here:
// - its foot holds Free Up Space and Pause Here, both outlined, half each, and no button for a note's history, which
//   opens from the note's ⋯ menu in the file explorer as "Version History";
// - each synced vault's row has one Manage button, whose menu names the row's actions, Remove from Sync last;
// - the settings panel reaches down to the status bar;
// - Free Up Space opened from a vault's Version History goes back there and says what it freed;
// - Sync Now shows only where a press can sync: not while paused on this device;
// - storage full and an ended plan say it in short words, each with its buttons;
// - a clash and Version History put Not Now or Close at the left edge, outlined, and the action at the right;
// - every button row takes the full width: one button fills it, two share it; Resume and Unlock in green, a notice's
//   other main actions in the blue, a second button outlined; the Encryption button reads "Switch to End-to-End", and
//   while the vault catches up it waits in soft red, its ⓘ saying why.

async function openSyncPageWithBrowserVault(page: Page, fakeEngineScenario: string) {
  await page.goto(`/?papeliz-sync-fake-engine=${fakeEngineScenario}`)
  await page.getByRole('region', { name: 'Start' }).getByRole('button', { name: /^New Vault/ }).click()
  const newVaultForm = page.getByRole('region', { name: 'New Vault' })
  await newVaultForm.getByRole('radio', { name: /^Browser Storage/ }).check()
  await newVaultForm.getByLabel('Vault Name').fill('Field Notes')
  await newVaultForm.getByRole('button', { name: 'Create Vault' }).click()
  await expect(page.locator('footer')).toContainText('Field Notes')
  for (const dismissName of ['Not Now', 'Later']) {
    const dismissButton = page.locator('dialog[open]').getByRole('button', { name: dismissName, exact: true })
    if (await dismissButton.isVisible().catch(() => false)) await dismissButton.click()
  }
  await page.getByRole('button', { name: 'Settings', exact: true }).first().click()
  await page.getByRole('button', { name: 'Sync', exact: true }).click()
}

test('the Sync page’s foot, and Free Up Space from Version History going back there with what it freed', async ({ page }) => {
  await openSyncPageWithBrowserVault(page, 'on')
  await expect(page.getByRole('button', { name: 'Sync “Field Notes” now' }).last()).toBeVisible()
  await expect(page.getByRole('button', { name: 'Pause Here' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Free Up Space', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Old Versions', exact: true })).toHaveCount(0)

  await page.getByRole('button', { name: 'Manage “Field Notes”' }).click()
  await page.getByRole('menu', { name: 'Manage “Field Notes”' }).getByRole('menuitem', { name: 'Version History' }).click()
  const vaultHistoryDialog = page.getByRole('dialog', { name: 'Version History of “Field Notes”' })
  await expect(vaultHistoryDialog).toContainText('Restore puts the whole vault back as it was then, on every device.')
  await vaultHistoryDialog.getByRole('button', { name: 'Free Up Space' }).click()
  const freeUpSpaceDialog = page.locator('dialog[open]').last()
  await freeUpSpaceDialog.getByRole('radio', { name: /90 Days$/ }).click()
  await freeUpSpaceDialog.getByRole('button', { name: 'Delete Old Versions' }).click()
  await expect(vaultHistoryDialog).toBeVisible()
  await expect(vaultHistoryDialog).toContainText(/Deleted \d+ old versions?/)
})

test('a note’s Version History opens from its ⋯ menu in the file explorer, with Current on the newest', async ({ page }) => {
  await openSyncPageWithBrowserVault(page, 'on')
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: /^More for / }).first().click()
  await page.getByRole('menuitem', { name: 'Version History' }).click()
  const noteHistoryDialog = page.getByRole('dialog', { name: /^Version History of “/ })
  await expect(noteHistoryDialog).toBeVisible()
  await expect(noteHistoryDialog).toContainText('Current')
})

test('Sync Now hides while Sync is paused on this device, and Resume stays', async ({ page }) => {
  await openSyncPageWithBrowserVault(page, 'paused-on-this-device')
  await expect(page.getByRole('button', { name: 'Resume Here' }).first()).toBeVisible()
  await expect(page.getByRole('button', { name: 'Sync “Field Notes” now' })).toHaveCount(0)
})

test('storage full says it in two short sentences, with Free Up Space and See Plans one width', async ({ page }) => {
  await openSyncPageWithBrowserVault(page, 'over-storage')
  const storageFullNotice = page.getByText('Your Sync storage is full.').locator('xpath=ancestor::div[contains(@class, "rounded-xl")][1]')
  await expect(storageFullNotice).toContainText('Your Sync storage is full. New changes wait on this device until there’s room; nothing is lost.')
  const freeUpSpaceBox = await storageFullNotice.getByRole('button', { name: 'Free Up Space' }).boundingBox()
  const seePlansBox = await storageFullNotice.getByRole('button', { name: 'See Plans' }).boundingBox()
  expect(Math.round(freeUpSpaceBox?.width ?? 0)).toBe(Math.round(seePlansBox?.width ?? -1))
})

test('an ended plan says what happens to the synced copy, and See Plans opens the Plans tab', async ({ page }) => {
  await openSyncPageWithBrowserVault(page, 'subscription-ended')
  const endedPlanNotice = page.getByText('Your subscription ended.').locator('xpath=ancestor::div[contains(@class, "rounded-xl")][1]')
  await expect(endedPlanNotice).toContainText(/Your subscription ended\. Your synced copy is read-only until .+, then kept until .+\. The notes on your devices are untouched\./)
  await expect(endedPlanNotice).not.toContainText('Subscribe again')
  await expect(page.getByRole('button', { name: 'Sync “Field Notes” now' })).toHaveCount(0)
  await endedPlanNotice.getByRole('button', { name: 'See Plans' }).click()
  await expect(page.getByRole('tab', { name: 'Plans' })).toHaveAttribute('aria-selected', 'true')
})

test('each synced vault’s row has one Manage button, whose menu names its actions and Esc closes only the menu', async ({ page }) => {
  await page.goto('/?papeliz-sync-fake-engine=locked')
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  await page.getByRole('button', { name: 'Sync', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Manage “Travel journal”' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Remove “Travel journal” from Sync' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Manage “Travel journal”' }).click()
  const manageMenu = page.getByRole('menu', { name: 'Manage “Travel journal”' })
  await expect(manageMenu.getByRole('menuitem')).toHaveText(['Version History', 'Change Passphrase', 'Remove from Sync'])
  await page.keyboard.press('Escape')
  await expect(manageMenu).toHaveCount(0)
  await expect(page.getByRole('dialog', { name: 'Settings' })).toBeVisible()
  await page.getByRole('button', { name: 'Manage “Travel journal”' }).click()
  await page.getByRole('menu', { name: 'Manage “Travel journal”' }).getByRole('menuitem', { name: 'Remove from Sync' }).click()
  await expect(page.getByRole('dialog', { name: /Remove “Travel journal” from Sync/ })).toBeVisible()
})

test('the settings panel reaches down to the status bar', async ({ page }) => {
  await openSyncPageWithBrowserVault(page, 'on')
  const settingsPanelBox = await page.getByRole('dialog', { name: 'Settings' }).boundingBox()
  const statusBarBox = await page.locator('footer').last().boundingBox()
  expect(Math.round((statusBarBox?.y ?? 0) - ((settingsPanelBox?.y ?? 0) + (settingsPanelBox?.height ?? 0)))).toBe(8)
})

test('a clash from another device has Not Now outlined at the left edge and Save at the right', async ({ page }) => {
  await page.goto('/?papeliz-sync-fake-engine=to-settle')
  await page.getByRole('region', { name: 'Start' }).getByRole('button', { name: /^New Vault/ }).click()
  const newVaultForm = page.getByRole('region', { name: 'New Vault' })
  await newVaultForm.getByRole('radio', { name: /^Browser Storage/ }).check()
  await newVaultForm.getByLabel('Vault Name').fill('Field Notes')
  await newVaultForm.getByRole('button', { name: 'Create Vault' }).click()
  const clashDialog = page.locator('dialog[open]').filter({ hasText: 'The lines both changed' })
  await expect(clashDialog).toBeVisible({ timeout: 20_000 })
  await expect(clashDialog.getByRole('button', { name: 'Later' })).toHaveCount(0)
  const dialogBox = await clashDialog.boundingBox()
  const notNowBox = await clashDialog.getByRole('button', { name: 'Not Now' }).boundingBox()
  const saveBox = await clashDialog.getByRole('button', { name: 'Save', exact: true }).boundingBox()
  // Not Now nearer the dialog's left edge, Save nearer its right edge, with room between them.
  expect((notNowBox?.x ?? 0) - (dialogBox?.x ?? 0)).toBeLessThan(40)
  expect((dialogBox?.x ?? 0) + (dialogBox?.width ?? 0) - ((saveBox?.x ?? 0) + (saveBox?.width ?? 0))).toBeLessThan(40)
  await clashDialog.getByRole('button', { name: 'Not Now' }).click()
  await expect(clashDialog).toHaveCount(0)
})

test('Version History’s Close is outlined at the dialog’s left edge', async ({ page }) => {
  await openSyncPageWithBrowserVault(page, 'on')
  await page.getByRole('button', { name: 'Manage “Field Notes”' }).click()
  await page.getByRole('menu', { name: 'Manage “Field Notes”' }).getByRole('menuitem', { name: 'Version History' }).click()
  const vaultHistoryDialog = page.getByRole('dialog', { name: 'Version History of “Field Notes”' })
  const closeButton = vaultHistoryDialog.getByRole('button', { name: 'Close', exact: true })
  await expect(closeButton).toBeVisible()
  expect(await closeButton.evaluate((button) => getComputedStyle(button).borderTopWidth)).toBe('1px')
  // Its laid-out width, not its box while the dialog scales in.
  expect(await closeButton.evaluate((button) => button.offsetWidth)).toBeGreaterThanOrEqual(112)
})

// How far a button's right edge sits from its container's right edge, in pixels.
async function readRightEdgeGap(buttonLocator: ReturnType<Page['locator']>, containerLocator: ReturnType<Page['locator']>): Promise<number> {
  const buttonBox = await buttonLocator.boundingBox()
  const containerBox = await containerLocator.boundingBox()
  return Math.round((containerBox?.x ?? 0) + (containerBox?.width ?? 0) - ((buttonBox?.x ?? 0) + (buttonBox?.width ?? 0)))
}

test('a notice’s two buttons share its full width, the main action at the right in the blue, the other outlined', async ({ page }) => {
  await openSyncPageWithBrowserVault(page, 'over-storage')
  const storageFullNotice = page.getByText('Your Sync storage is full.').locator('xpath=ancestor::div[contains(@class, "rounded-xl")][1]')
  const seePlansButton = storageFullNotice.getByRole('button', { name: 'See Plans' })
  const freeUpSpaceButton = storageFullNotice.getByRole('button', { name: 'Free Up Space' })
  expect(await readRightEdgeGap(seePlansButton, storageFullNotice)).toBeLessThanOrEqual(14)
  expect(((await freeUpSpaceButton.boundingBox())?.x ?? 0) < ((await seePlansButton.boundingBox())?.x ?? 0)).toBe(true)
  await expect(seePlansButton).toHaveClass(/bg-papeliz-gradient-start/)
  await expect(freeUpSpaceButton).toHaveClass(/bg-papeliz-surface/)
  // Half the row each: Free Up Space from the left edge, See Plans to the right edge, one width.
  const noticeBox = await storageFullNotice.boundingBox()
  const freeUpSpaceBox = await freeUpSpaceButton.boundingBox()
  const seePlansBox = await seePlansButton.boundingBox()
  expect((freeUpSpaceBox?.x ?? 0) - (noticeBox?.x ?? 0)).toBeLessThanOrEqual(14)
  expect(Math.round(freeUpSpaceBox?.width ?? 0)).toBe(Math.round(seePlansBox?.width ?? -1))
})

test('the paused notice’s Resume fills its row in the green', async ({ page }) => {
  await openSyncPageWithBrowserVault(page, 'paused-on-this-device')
  const pausedNotice = page.getByText('Sync is paused on this device').locator('xpath=ancestor::div[contains(@class, "rounded-xl")][1]')
  const resumeButton = pausedNotice.getByRole('button', { name: 'Resume' })
  expect(await readRightEdgeGap(resumeButton, pausedNotice)).toBeLessThanOrEqual(14)
  expect(((await resumeButton.boundingBox())?.x ?? 0) - ((await pausedNotice.boundingBox())?.x ?? 0)).toBeLessThanOrEqual(14)
  await expect(resumeButton).toHaveClass(/var\(--color-papeliz-ok\)_85%,var\(--color-papeliz-ink\)/)
})

test('the locked notice’s Unlock fills its row in the green, with its open lock', async ({ page }) => {
  await openSyncPageWithBrowserVault(page, 'locked')
  const lockedNotice = page.getByText('locked on this device').locator('xpath=ancestor::div[contains(@class, "rounded-xl")][1]')
  const unlockButton = lockedNotice.getByRole('button', { name: 'Unlock' })
  await expect(unlockButton).toHaveClass(/var\(--color-papeliz-ok\)_85%,var\(--color-papeliz-ink\)/)
  await expect(unlockButton.locator('svg')).toHaveCount(1)
  expect(await readRightEdgeGap(unlockButton, lockedNotice)).toBeLessThanOrEqual(14)
})

test('the Encryption row’s button fills its row in the blue, and the foot’s two buttons share one row', async ({ page }) => {
  await openSyncPageWithBrowserVault(page, 'on')
  const changeEncryptionButton = page.getByRole('button', { name: 'Switch to End-to-End' })
  await expect(changeEncryptionButton).toHaveClass(/bg-papeliz-gradient-start/)
  const encryptionRow = changeEncryptionButton.locator('xpath=ancestor::div[contains(@class, "flex-wrap")][1]')
  expect(await readRightEdgeGap(changeEncryptionButton, encryptionRow)).toBeLessThanOrEqual(14)
  const pauseButton = page.getByRole('button', { name: 'Pause Here' })
  const footRow = pauseButton.locator('xpath=..')
  expect(await readRightEdgeGap(pauseButton, footRow)).toBeLessThanOrEqual(1)
  // One row, in the computer's narrow panel too: Free Up Space and Pause Here side by side, one width.
  const footFreeUpSpaceBox = await footRow.getByRole('button', { name: 'Free Up Space' }).boundingBox()
  const pauseBox = await pauseButton.boundingBox()
  expect(Math.round(footFreeUpSpaceBox?.y ?? 0)).toBe(Math.round(pauseBox?.y ?? -1))
  expect(Math.round(footFreeUpSpaceBox?.width ?? 0)).toBe(Math.round(pauseBox?.width ?? -1))
})

test('while the vault catches up, the Encryption button waits in soft red, its ⓘ saying why', async ({ page }) => {
  await openSyncPageWithBrowserVault(page, 'only-when-pressed')
  await expect(page.getByRole('button', { name: 'Switch to End-to-End' })).toHaveCount(0)
  const waitingInfoButton = page.getByRole('button', { name: 'Why it waits' })
  await expect(waitingInfoButton).toHaveAccessibleDescription(/It can switch once this vault is up to date here\./)
  const waitingBlock = waitingInfoButton.locator('xpath=..')
  await expect(waitingBlock).toContainText('Switch to End-to-End')
  await expect(waitingBlock).toHaveClass(/bg-papeliz-diff-removed/)
})
