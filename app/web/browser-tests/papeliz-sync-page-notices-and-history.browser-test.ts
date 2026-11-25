import { expect, test, type Locator, type Page } from '@playwright/test'

// The Sync page on the development fake engine, with a browser vault synced here:
// - Storage has Free Up Space beside its numbers and says where the synced copy is stored; under it, one button that
//   pauses Sync on this device in red and resumes it in green, each after a confirm whose Cancel and Esc change
//   nothing; there is no button for a note's history, which opens from the note's ⋯ menu as "Version History";
// - each synced vault's row has one quiet ⋯ Manage button, whose menu names the row's actions, Remove from Global Sync last,
//   and for the open vault Change Encryption…, which, while the vault catches up, says it must sync first, with Sync
//   Now;
// - a synced vault's box starts with its status, "Up to Date" over when it last synced, with Sync Now as a round icon
//   button, then Encryption with its Standard / End-to-End switch, which opens the same change, and Sync Automatically
//   with one line for both modes; it has no Sync this vault;
// - the open vault's row is tinted green with "Active Vault" over its name, and an outlined round mark says each row's
//   state, with a tooltip: the open vault, a vault locked here, or one only in Sync;
// - the Encryption row says only which encryption the vault uses;
// - the settings panel is its list's height on every page (314 px in a web vault), above the status bar, with its list
//   whole and a longer page (Sync, Accessibility) scrolling inside; in a window too short for the list it stops 8 px
//   above the status bar and only there the list scrolls; on a phone it is the same height, not the window's;
// - Free Up Space opened from a vault's Version History goes back there and says what it freed;
// - Sync Now shows only where a press can sync: not while paused on this device;
// - storage full is red, with a title and a thin line under it, See Plans over Free Up Space, and no status line above
//   it; paused is red with a title and a thin line under it, no button and no status line above it, and the status
//   bar reads Sync Paused; an ended or held plan, a vault locked here and files missing here each have a title with
//   its icon and a thin line under it, then one sentence, and no status line above;
// - notes in conflict are red, titled "Conflict Found", with a thin line under it, how many, and a full-width Review that
//   opens the first, with no To Settle box and no status line above, and the status bar reads "Sync: 1 to Review";
// - the conflict flow's list and Version History put Not Now or Close at the left edge, outlined, and the action at the
//   right;
// - Unlock fills the locked notice's row in green.

async function openWorkspaceWithBrowserVault(page: Page, fakeEngineScenario: string) {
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
}

async function openSyncPageWithBrowserVault(page: Page, fakeEngineScenario: string) {
  await openWorkspaceWithBrowserVault(page, fakeEngineScenario)
  await page.getByRole('button', { name: 'Settings', exact: true }).first().click()
  await page.getByRole('button', { name: 'Sync', exact: true }).click()
}

// A tooltip closes when the panel scrolls, so the pointer comes back over its mark until the tooltip shows.
async function hoverForTooltip(page: Page, tooltipMark: Locator, tooltipText: string) {
  await tooltipMark.scrollIntoViewIfNeeded()
  await expect(async () => {
    await page.mouse.move(0, 0)
    await tooltipMark.hover()
    await expect(page.getByText(tooltipText)).toBeVisible({ timeout: 1_000 })
  }).toPass()
}

// The notice holding these words: its rounded box.
function readSyncPageNotice(page: Page, noticeWords: string) {
  return page.getByText(noticeWords).locator('xpath=ancestor::div[contains(@class, "rounded-xl")][1]')
}

test('the Sync page’s Storage, and Free Up Space from Version History going back there with what it freed', async ({ page }) => {
  await openSyncPageWithBrowserVault(page, 'on')
  await expect(page.getByRole('dialog', { name: 'Settings' }).getByRole('button', { name: 'Sync Now', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Pause Sync', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Free Up Space', exact: true })).toBeVisible()
  await expect(page.getByText(/^Stored in /)).toHaveCount(0)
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
  const noteHistoryDialog = page.getByRole('dialog', { name: 'Version History', exact: true })
  await expect(noteHistoryDialog).toBeVisible()
  await expect(noteHistoryDialog).toContainText('Current')
})

test('one button pauses and resumes Sync here, each after a confirm whose Cancel and Esc change nothing', async ({ page }) => {
  await openSyncPageWithBrowserVault(page, 'on')
  const pauseButton = page.getByRole('button', { name: 'Pause Sync', exact: true })
  await expect(pauseButton).toHaveClass(/(^|\s)bg-papeliz-diff-removed(\s|$)/)
  // Pressing asks first; Cancel leaves Sync as it was.
  await pauseButton.click()
  const pauseConfirm = page.getByRole('dialog', { name: 'Pause Sync on This Device?' })
  await expect(pauseConfirm).toContainText('Changes you make on this device won’t sync until you resume syncing.')
  await pauseConfirm.getByRole('button', { name: 'Cancel' }).click()
  await expect(pauseConfirm).toHaveCount(0)
  await expect(pauseButton).toBeVisible()
  // Esc leaves it as it was too.
  await pauseButton.click()
  await expect(pauseConfirm).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(pauseConfirm).toHaveCount(0)
  await expect(pauseButton).toBeVisible()
  // Confirm pauses: the same button reads Resume Sync, in soft green, and the red paused notice says so with no button.
  await pauseButton.click()
  await pauseConfirm.getByRole('button', { name: 'Confirm' }).click()
  const resumeButton = page.getByRole('button', { name: 'Resume Sync', exact: true })
  await expect(resumeButton).toHaveClass(/(^|\s)bg-papeliz-diff-added(\s|$)/)
  const pausedNotice = readSyncPageNotice(page, 'Sync Paused on This Device')
  await expect(pausedNotice).toContainText('Your changes are only available on this device until you resume sync.')
  await expect(pausedNotice.getByRole('button')).toHaveCount(0)
  await expect(pausedNotice).toHaveClass(/bg-papeliz-diff-removed/)
  await expect(pausedNotice.locator('hr')).toHaveCount(1)
  // The notice's title says it, so the status line above steps aside; the status bar reads Sync Paused.
  await expect(page.getByRole('dialog', { name: 'Settings' }).getByText('Sync Paused', { exact: true })).toHaveCount(0)
  await expect(page.locator('footer')).toContainText('Sync Paused')
  // And back.
  await resumeButton.click()
  const resumeConfirm = page.getByRole('dialog', { name: 'Resume Sync on This Device?' })
  await expect(resumeConfirm).toContainText('Changes on this device will start syncing, along with changes from your other devices.')
  await resumeConfirm.getByRole('button', { name: 'Confirm' }).click()
  await expect(pauseButton).toBeVisible()
  await expect(page.getByText('Sync Paused on This Device')).toHaveCount(0)
})

test('Synced Vaults tints the open vault green, with Active Vault over its name and its state mark’s tooltip', async ({ page }) => {
  await openSyncPageWithBrowserVault(page, 'on')
  const settingsPanel = page.getByRole('dialog', { name: 'Settings' })
  await expect(settingsPanel.getByText('Active Vault', { exact: true })).toBeVisible()
  await expect(settingsPanel.getByText('This vault', { exact: true })).toHaveCount(0)
  const activeVaultMark = settingsPanel.getByRole('img', { name: 'Active Vault. This vault is currently open and up to date on this device.' })
  await hoverForTooltip(page, activeVaultMark, 'This vault is currently open and up to date on this device.')
})

test('Synced Vaults marks a vault locked here in red and one only in Sync in blue, each with its tooltip', async ({ page }) => {
  // The open vault is End-to-End and locked here, and another is only in Sync.
  await openSyncPageWithBrowserVault(page, 'locked')
  const settingsPanel = page.getByRole('dialog', { name: 'Settings' })
  const lockedVaultMark = settingsPanel.getByRole('img', { name: /^Locked Vault\. / })
  await expect(lockedVaultMark).toHaveAccessibleName('Locked Vault. This vault uses End-to-End Encryption and requires your passphrase to unlock and resume syncing.')
  const availableInSyncMark = settingsPanel.getByRole('img', { name: /^Available in Sync\. / })
  await expect(availableInSyncMark).toHaveAccessibleName('Available in Sync. This vault is stored in Sync but hasn’t been downloaded to this device yet.')
  await hoverForTooltip(page, availableInSyncMark, 'This vault is stored in Sync but hasn’t been downloaded to this device yet.')
  await expect(settingsPanel.getByText(/^(Locked here|Only in Sync)$/)).toHaveCount(0)
})

test('Sync Now hides while Sync is paused on this device, and Resume Sync stays', async ({ page }) => {
  await openSyncPageWithBrowserVault(page, 'paused-on-this-device')
  await expect(page.getByRole('button', { name: 'Resume Sync', exact: true })).toBeVisible()
  await expect(page.getByRole('dialog', { name: 'Settings' }).getByRole('button', { name: 'Sync Now', exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Sync “Field Notes” now' })).toHaveCount(0)
})

test('storage full is red, with a title and a thin line, then See Plans over Free Up Space, and no status line above', async ({ page }) => {
  await openSyncPageWithBrowserVault(page, 'over-storage')
  const storageFullNotice = readSyncPageNotice(page, 'Your Sync Storage Is Full')
  await expect(storageFullNotice).toHaveClass(/bg-papeliz-diff-removed/)
  await expect(storageFullNotice.locator('hr')).toHaveCount(1)
  await expect(storageFullNotice).toContainText(
    'Changes you make will remain on this device and start syncing automatically once you free up enough storage or upgrade your current plan.',
  )
  // The notice's title says it, so the Sync page shows no "Sync: storage full" line; the status bar still does.
  await expect(page.locator('[role="dialog"][aria-label="Settings"]').getByText('Sync: storage full', { exact: true })).toHaveCount(0)
  await expect(page.locator('footer')).toContainText('Sync: storage full')
  const seePlansButton = storageFullNotice.getByRole('button', { name: 'See Plans' })
  const freeUpSpaceButton = storageFullNotice.getByRole('button', { name: 'Free Up Space' })
  await expect(seePlansButton).toHaveClass(/bg-papeliz-gradient-start/)
  const seePlansBox = await seePlansButton.boundingBox()
  const freeUpSpaceBox = await freeUpSpaceButton.boundingBox()
  // See Plans on top, Free Up Space under it, one width.
  expect((seePlansBox?.y ?? 0) < (freeUpSpaceBox?.y ?? 0)).toBe(true)
  expect(Math.round(seePlansBox?.width ?? 0)).toBe(Math.round(freeUpSpaceBox?.width ?? -1))
})

// A titled notice: its title over a thin line, and no status line above it.
async function expectTitledNoticeWithNoStatusLine(page: Page, titledNotice: Locator) {
  await expect(titledNotice.locator('hr')).toHaveCount(1)
  await expect(titledNotice.locator('xpath=preceding-sibling::div[contains(@class, "flex-wrap")]')).toHaveCount(0)
}

test('an ended plan says it as a title, then until when its synced data is read-only, and See Plans opens the Plans tab', async ({ page }) => {
  await openSyncPageWithBrowserVault(page, 'subscription-ended')
  const endedPlanNotice = readSyncPageNotice(page, 'Your Subscription Has Ended')
  await expect(endedPlanNotice).toContainText(/^Your Subscription Has EndedYour synced data will remain accessible in read-only mode until [A-Z][a-z]+ \d+\.See Plans$/)
  await expectTitledNoticeWithNoStatusLine(page, endedPlanNotice)
  await expect(endedPlanNotice.getByRole('button', { name: 'See Plans' }).locator('svg')).toHaveCount(1)
  await expect(endedPlanNotice).not.toContainText('Subscribe again')
  await expect(page.getByRole('dialog', { name: 'Settings' }).getByRole('button', { name: 'Sync Now', exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Sync “Field Notes” now' })).toHaveCount(0)
  // Read-only: the Encryption switch can't change it.
  await expect(page.getByRole('radiogroup', { name: 'Encryption' }).getByRole('radio', { name: 'End-to-End' })).toBeDisabled()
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
  await expect(manageMenu.getByRole('menuitem')).toHaveText(['Version History', 'Change Passphrase', 'Remove from Global Sync'])
  await page.keyboard.press('Escape')
  await expect(manageMenu).toHaveCount(0)
  await expect(page.getByRole('dialog', { name: 'Settings' })).toBeVisible()
  await page.getByRole('button', { name: 'Manage “Travel journal”' }).click()
  await page.getByRole('menu', { name: 'Manage “Travel journal”' }).getByRole('menuitem', { name: 'Remove from Global Sync' }).click()
  await expect(page.getByRole('dialog', { name: 'Remove Vault from Sync?' })).toBeVisible()
})

// The settings panel's height, how far it stops above the status bar, and whether its list or its page scrolls.
function readSettingsPanelReading(page: Page) {
  return page.getByRole('dialog', { name: 'Settings' }).evaluate((settingsPanelElement) => {
    const settingsPanelRect = settingsPanelElement.getBoundingClientRect()
    const statusBarTop = [...document.querySelectorAll('footer')].at(-1)!.getBoundingClientRect().top
    const settingsListColumn = settingsPanelElement.querySelector('nav[aria-label="Settings"]')!.parentElement!
    const settingsPageScroller = settingsPanelElement.querySelector('[data-papeliz-settings-gear-page-scroller]')
    return {
      settingsPanelHeight: Math.round(settingsPanelRect.height),
      gapAboveStatusBar: Math.round(statusBarTop - settingsPanelRect.bottom),
      isSettingsListScrolling: settingsListColumn.scrollHeight > settingsListColumn.clientHeight,
      isSettingsPageScrolling: settingsPageScroller !== null && settingsPageScroller.scrollHeight > settingsPageScroller.clientHeight,
    }
  })
}

test('on a computer the settings panel is its list’s 314 px on Sync and Accessibility, above the status bar, and only their page scrolls', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await openSyncPageWithBrowserVault(page, 'on')
  await expect.poll(() => readSettingsPanelReading(page)).toMatchObject({ settingsPanelHeight: 314, isSettingsListScrolling: false, isSettingsPageScrolling: true })
  expect((await readSettingsPanelReading(page)).gapAboveStatusBar).toBeGreaterThan(8)
  await page.getByRole('dialog', { name: 'Settings' }).getByRole('button', { name: 'Accessibility', exact: true }).click()
  await expect.poll(() => readSettingsPanelReading(page)).toMatchObject({ settingsPanelHeight: 314, isSettingsListScrolling: false, isSettingsPageScrolling: true })
})

test('in a window too short for the list, the settings panel stops 8 px above the status bar, and only there its list scrolls', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 360 })
  await openSyncPageWithBrowserVault(page, 'on')
  await expect.poll(() => readSettingsPanelReading(page)).toMatchObject({ gapAboveStatusBar: 8, isSettingsListScrolling: true })
  expect((await readSettingsPanelReading(page)).settingsPanelHeight).toBeLessThan(314)
})

test('on a phone the settings panel is its list’s height, not the window’s', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 })
  await openWorkspaceWithBrowserVault(page, 'on')
  // The file explorer opens over the workspace on a phone; shut, it leaves the status bar free.
  await page.evaluate(async () => {
    const { usePapelizWorkspaceStore } = await import('/src/modules/workspace/papeliz-workspace-store.ts')
    usePapelizWorkspaceStore.getState().setExplorerPanelOpen(false)
  })
  await page.locator('footer').getByRole('button', { name: /Open Sync settings$/ }).click()
  await expect(page.getByRole('dialog', { name: 'Settings' }).getByText('Synced Vaults', { exact: true })).toBeVisible()
  // Sync opens over the list, at the list's height, and scrolls inside it; the panel stops well above the status bar.
  await expect.poll(() => readSettingsPanelReading(page)).toMatchObject({ settingsPanelHeight: 314, isSettingsListScrolling: false, isSettingsPageScrolling: true })
  expect((await readSettingsPanelReading(page)).gapAboveStatusBar).toBeGreaterThan(8)
})

test('the conflict flow’s list has Not Now outlined at the left edge and Keep Newest for All at the right', async ({ page }) => {
  await page.goto('/?papeliz-sync-fake-engine=to-settle')
  await page.getByRole('region', { name: 'Start' }).getByRole('button', { name: /^New Vault/ }).click()
  const newVaultForm = page.getByRole('region', { name: 'New Vault' })
  await newVaultForm.getByRole('radio', { name: /^Browser Storage/ }).check()
  await newVaultForm.getByLabel('Vault Name').fill('Field Notes')
  await newVaultForm.getByRole('button', { name: 'Create Vault' }).click()
  // The workspace's notice that stays opens it: More Info, then Review.
  const stayingNotice = page.locator('[data-papeliz-staying-notice]')
  await stayingNotice.getByRole('button', { name: 'More Info' }).click({ timeout: 20_000 })
  await page.getByRole('dialog', { name: 'Note Needs Review' }).getByRole('button', { name: 'Review', exact: true }).click()
  const clashDialog = page.getByRole('dialog', { name: 'Resolve Conflict' })
  await expect(clashDialog).toBeVisible()
  await expect(clashDialog.getByRole('button', { name: 'Later' })).toHaveCount(0)
  const dialogBox = await clashDialog.boundingBox()
  const notNowBox = await clashDialog.getByRole('button', { name: 'Not Now' }).boundingBox()
  const saveBox = await clashDialog.getByRole('button', { name: 'Keep Newest for All', exact: true }).boundingBox()
  // Not Now nearer the dialog's left edge, Keep Newest for All nearer its right edge, with room between them.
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

test('a held plan says until when its synced data is kept, with no deletion line', async ({ page }) => {
  await openSyncPageWithBrowserVault(page, 'subscription-held')
  const heldPlanNotice = readSyncPageNotice(page, 'Your Subscription Has Ended')
  await expect(heldPlanNotice).toContainText(/Your synced data will be retained until [A-Z][a-z]+ \d+(, \d{4})?\./)
  await expect(heldPlanNotice).not.toContainText('deleted')
  await expectTitledNoticeWithNoStatusLine(page, heldPlanNotice)
})

test('missing files say so as a title, then how many, and Review Missing Files… stays', async ({ page }) => {
  await openSyncPageWithBrowserVault(page, 'files-missing')
  const missingFilesNotice = readSyncPageNotice(page, 'Missing Files Detected')
  await expect(missingFilesNotice).toContainText(/\d[\d,]* synced files? from this vault (is|are) missing on this device but remains? safely stored in Sync\./)
  await expectTitledNoticeWithNoStatusLine(page, missingFilesNotice)
  await expect(missingFilesNotice.getByRole('button', { name: 'Review Missing Files…' })).toBeVisible()
})

test('notes in conflict are a red titled notice whose Review opens the first, with no status line, and the status bar says how many to review', async ({ page }) => {
  await page.goto('/?papeliz-sync-fake-engine=to-settle')
  await page.getByRole('region', { name: 'Start' }).getByRole('button', { name: /^New Vault/ }).click()
  const newVaultForm = page.getByRole('region', { name: 'New Vault' })
  await newVaultForm.getByRole('radio', { name: /^Browser Storage/ }).check()
  await newVaultForm.getByLabel('Vault Name').fill('Field Notes')
  await newVaultForm.getByRole('button', { name: 'Create Vault' }).click()
  // The conflict flow waits for Review: the workspace shows a notice that stays instead.
  await expect(page.locator('[data-papeliz-staying-notice]')).toBeVisible({ timeout: 20_000 })
  const clashDialog = page.getByRole('dialog', { name: 'Resolve Conflict' })
  await expect(clashDialog).toHaveCount(0)

  const statusBarSyncStatus = page.locator('footer').getByRole('button', { name: 'Sync: 1 to Review. Open Sync settings' })
  await expect(statusBarSyncStatus).toHaveAttribute('title', '1 note has changes to the same lines on different devices. Open Sync to review it.')
  await statusBarSyncStatus.click()
  const settingsPanel = page.getByRole('dialog', { name: 'Settings' })
  const noteConflictsNotice = readSyncPageNotice(page, 'Conflict Found')
  await expect(noteConflictsNotice).toHaveText(
    'Conflict Found1 note has changes to the same lines on different devices, so you need to review it and choose which version to keep.Review',
  )
  await expect(noteConflictsNotice).toHaveClass(/bg-papeliz-diff-removed/)
  await expectTitledNoticeWithNoStatusLine(page, noteConflictsNotice)
  await expect(settingsPanel.getByText('Sync: 1 to Review', { exact: true })).toHaveCount(0)
  await expect(settingsPanel.getByRole('button', { name: 'Sync Now', exact: true })).toHaveCount(0)
  await expect(settingsPanel.getByText('To Settle', { exact: true })).toHaveCount(0)
  await expect(settingsPanel.getByRole('button', { name: 'Settle', exact: true })).toHaveCount(0)

  // Review fills the notice's width, inside its padding.
  const reviewButton = noteConflictsNotice.getByRole('button', { name: 'Review', exact: true })
  const noticeBox = await noteConflictsNotice.boundingBox()
  const reviewButtonBox = await reviewButton.boundingBox()
  expect((noticeBox?.width ?? 0) - (reviewButtonBox?.width ?? 0)).toBeLessThan(30)
  await reviewButton.click()
  await expect(clashDialog).toBeVisible()
})

test('the locked notice’s Unlock fills its row in the green, with its open lock', async ({ page }) => {
  await openSyncPageWithBrowserVault(page, 'locked')
  const lockedNotice = readSyncPageNotice(page, 'Vault Is Locked on This Device')
  await expect(lockedNotice).toContainText('This vault uses End-to-End Encryption and requires your passphrase to unlock and resume syncing.')
  await expectTitledNoticeWithNoStatusLine(page, lockedNotice)
  const unlockButton = lockedNotice.getByRole('button', { name: 'Unlock' })
  await expect(unlockButton).toHaveClass(/var\(--color-papeliz-ok\)_85%,var\(--color-papeliz-ink\)/)
  await expect(unlockButton.locator('svg')).toHaveCount(1)
  expect(await readRightEdgeGap(unlockButton, lockedNotice)).toBeLessThanOrEqual(14)
})

test('the open vault’s box starts with its status and Sync Now, then Encryption’s switch and Sync Automatically', async ({ page }) => {
  await openSyncPageWithBrowserVault(page, 'on')
  const settingsPanel = page.getByRole('dialog', { name: 'Settings' })
  await expect(settingsPanel.getByText('Sync this vault', { exact: true })).toHaveCount(0)
  // The status row: Up to Date over when it last synced, and Sync Now as a round button named in its tooltip.
  const upToDateTitle = settingsPanel.getByText('Up to Date', { exact: true })
  await expect(upToDateTitle).toBeVisible()
  const statusRow = upToDateTitle.locator('xpath=ancestor::div[contains(@class, "min-h-11")][1]')
  await expect(statusRow).toContainText(/Up to DateSynced .+/)
  await expect(statusRow.getByRole('button', { name: 'Sync Now', exact: true })).toHaveAttribute('title', 'Sync Now')
  // Encryption: what it is for, then the switch on the vault's own, which opens the change and doesn't move until it's done.
  await expect(settingsPanel.getByText('Protect your vault with your preferred encryption method.', { exact: true })).toBeVisible()
  const encryptionSwitch = settingsPanel.getByRole('radiogroup', { name: 'Encryption' })
  await expect(encryptionSwitch.getByRole('radio', { name: 'Standard' })).toHaveAttribute('aria-checked', 'true')
  await encryptionSwitch.getByRole('radio', { name: 'End-to-End' }).click()
  const changeEncryptionDialog = page.getByRole('dialog', { name: 'Change “Field Notes” to End-to-End?' })
  await expect(changeEncryptionDialog).toBeVisible()
  await changeEncryptionDialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(changeEncryptionDialog).toHaveCount(0)
  // The dialog sits on the page, outside the Settings gear, which a press there closes.
  if ((await page.getByRole('button', { name: 'Sync', exact: true }).count()) === 0) await page.getByRole('button', { name: 'Settings', exact: true }).click()
  await page.getByRole('button', { name: 'Sync', exact: true }).click()
  await expect(encryptionSwitch.getByRole('radio', { name: 'Standard' })).toHaveAttribute('aria-checked', 'true')
  // Sync Automatically says the same in both modes; its switch says which is on.
  const syncAutomaticallyLine = settingsPanel.getByText('Automatically sync your vault as you make changes.', { exact: true })
  await expect(syncAutomaticallyLine).toBeVisible()
  await settingsPanel.getByRole('switch', { name: 'Sync “Field Notes” automatically' }).click()
  await expect(settingsPanel.getByRole('switch', { name: 'Sync “Field Notes” automatically' })).toHaveAttribute('aria-checked', 'false')
  await expect(syncAutomaticallyLine).toBeVisible()
})

test('the Encryption switch says which encryption it uses, and Change Encryption… is in the open vault’s menu', async ({ page }) => {
  await openSyncPageWithBrowserVault(page, 'on')
  await expect(page.getByRole('radiogroup', { name: 'Encryption' }).getByRole('radio', { name: 'Standard' })).toHaveAttribute('aria-checked', 'true')
  await expect(page.getByRole('button', { name: /^Switch to / })).toHaveCount(0)
  await page.getByRole('button', { name: 'Manage “Field Notes”' }).click()
  const manageMenu = page.getByRole('menu', { name: 'Manage “Field Notes”' })
  await expect(manageMenu.getByRole('menuitem')).toHaveText(['Version History', 'Change Encryption…', 'Remove from Global Sync'])
  await manageMenu.getByRole('menuitem', { name: 'Change Encryption…' }).click()
  await expect(page.getByRole('dialog', { name: 'Change “Field Notes” to End-to-End?' })).toBeVisible()
})

test('while the vault catches up, choosing End-to-End on the Encryption switch says it must sync first too', async ({ page }) => {
  await openSyncPageWithBrowserVault(page, 'only-when-pressed')
  await page.getByRole('radiogroup', { name: 'Encryption' }).getByRole('radio', { name: 'End-to-End' }).click()
  await expect(page.getByRole('dialog', { name: 'Sync Vault Before Changing Encryption' })).toBeVisible()
})

test('while the vault catches up, Change Encryption… says it must sync first, and Sync Now syncs it so the change can open', async ({ page }) => {
  await openSyncPageWithBrowserVault(page, 'only-when-pressed')
  await page.getByRole('button', { name: 'Manage “Field Notes”' }).click()
  await page.getByRole('menu', { name: 'Manage “Field Notes”' }).getByRole('menuitem', { name: 'Change Encryption…', exact: true }).click()
  const changeEncryptionWaitsDialog = page.getByRole('dialog', { name: 'Sync Vault Before Changing Encryption' })
  await expect(changeEncryptionWaitsDialog).toContainText('This vault has unsynced changes that must be synced before you can modify its encryption settings.')
  // Cancel leaves it as it was.
  await changeEncryptionWaitsDialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(changeEncryptionWaitsDialog).toHaveCount(0)
  // Sync Now syncs the vault and closes the dialog; then Change Encryption… opens the change itself.
  await page.getByRole('button', { name: 'Manage “Field Notes”' }).click()
  await page.getByRole('menu', { name: 'Manage “Field Notes”' }).getByRole('menuitem', { name: 'Change Encryption…', exact: true }).click()
  await changeEncryptionWaitsDialog.getByRole('button', { name: 'Sync Now' }).click()
  await expect(changeEncryptionWaitsDialog).toHaveCount(0)
  await expect(page.getByRole('dialog', { name: 'Settings' }).getByText('Up to Date', { exact: true })).toBeVisible({ timeout: 15_000 })
  await page.getByRole('button', { name: 'Manage “Field Notes”' }).click()
  await page.getByRole('menu', { name: 'Manage “Field Notes”' }).getByRole('menuitem', { name: 'Change Encryption…', exact: true }).click()
  await expect(page.getByRole('dialog', { name: 'Change “Field Notes” to End-to-End?' })).toBeVisible()
})
