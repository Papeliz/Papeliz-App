import { expect, test, type Locator, type Page } from '@playwright/test'

// The previewer's Sync states (development builds only), from its top-bar button on the start screen, on the dev
// server's fake engine:
// - Synced Vaults › Account › Signed In with a Plan: the Synced Vaults page and the gear's Sync page both show the
//   account signed in on an active plan.
// - Settings › Sync: Free Syncs 2 Devices (the step), Remove Device? (its confirm, for Work Laptop) and Signed In ·
//   Device Removed (the line naming Work Laptop) each open the gear on Sync in that state.
// - Live puts the gear's Sync page back on the live engine, which this test build doesn't have.

const findPreviewStatesButton = (page: Page) => page.getByRole('button', { name: 'Preview States', exact: true })

async function openTheStartScreen(page: Page) {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/')
  await expect(page.getByRole('region', { name: 'Start' })).toBeVisible()
}

// Live, or a state by its section and, where the section has several groups, its group. With no section named, a
// state in the held state's group, where the menu opens.
async function pickPreviewerState(page: Page, previewerStateLabel: string, previewerSectionName?: string, previewerGroupName?: string) {
  await findPreviewStatesButton(page).click()
  const previewStatesMenu = page.getByRole('menu', { name: 'Preview States' })
  await expect(previewStatesMenu).toBeVisible()
  const backMenuItem = previewStatesMenu.getByRole('menuitem', { name: 'Back', exact: true })
  if (previewerSectionName !== undefined || previewerStateLabel === 'Live') while (await backMenuItem.isVisible()) await backMenuItem.click()
  if (previewerSectionName !== undefined) await previewStatesMenu.getByRole('menuitem', { name: new RegExp(`^${previewerSectionName} \\d`) }).click()
  if (previewerGroupName !== undefined) await previewStatesMenu.getByRole('menuitem', { name: new RegExp(`^${previewerGroupName} \\d`) }).click()
  await previewStatesMenu.getByRole('menuitemradio', { name: previewerStateLabel, exact: true }).click()
}

const findSettingsPanel = (page: Page) => page.getByRole('dialog', { name: 'Settings' })

async function openTheGearOnSync(page: Page): Promise<Locator> {
  const settingsPanel = findSettingsPanel(page)
  if (!(await settingsPanel.isVisible())) await page.locator('header').getByRole('button', { name: 'Settings', exact: true }).click()
  await settingsPanel.getByRole('navigation', { name: 'Settings' }).getByRole('button', { name: 'Sync', exact: true }).click()
  return settingsPanel
}

test('Signed In with a Plan: the Synced Vaults page and the gear’s Sync page show the account signed in on an active plan', async ({ page }) => {
  await openTheStartScreen(page)
  await pickPreviewerState(page, 'Signed In with a Plan', 'Synced Vaults', 'Account')
  await expect(findPreviewStatesButton(page)).toHaveAttribute('data-papeliz-top-bar-previewer-held-group', 'Synced Vaults · Account')
  // The Synced Vaults page: its list of the account's vaults.
  await expect(page.getByRole('heading', { name: 'Synced Vaults' })).toBeVisible()
  await expect(page.getByText('Research notes').first()).toBeVisible()

  // The gear's Sync page: signed in, on Settings, with the account's synced vaults and no Sign In.
  const settingsPanel = await openTheGearOnSync(page)
  const settingsTab = settingsPanel.getByRole('tabpanel', { name: 'Settings' })
  await expect(settingsTab).toBeVisible()
  await expect(settingsTab.getByText('Synced Vaults', { exact: true })).toBeVisible()
  await expect(settingsTab.getByRole('button', { name: /^Sign In/ })).toHaveCount(0)
  await expect(settingsTab).not.toContainText('Choose a plan to start syncing.')
})

test('Settings › Sync: the device-limit step, its Remove Device? confirm, and the line naming the device removed', async ({ page }) => {
  await openTheStartScreen(page)
  const settingsPanel = findSettingsPanel(page)

  // The step: Free's two devices, each with Remove, and the gear opened on Sync to show it.
  await pickPreviewerState(page, 'Free Syncs 2 Devices', 'Settings', 'Sync')
  const deviceLimitStep = settingsPanel.locator('[data-papeliz-sync-device-limit-step]')
  await expect(deviceLimitStep).toBeVisible()
  await expect(deviceLimitStep).toContainText('Free Syncs 2 Devices')
  await expect(deviceLimitStep.getByRole('button', { name: 'Remove Work Laptop' })).toBeVisible()
  await expect(deviceLimitStep.getByRole('listitem')).toHaveCount(2)
  await page.keyboard.press('Escape')
  await expect(settingsPanel).toHaveCount(0)

  // Its confirm, for Work Laptop, with Cancel taking the focus; Cancel brings the list back. The menu opens on Sync.
  await pickPreviewerState(page, 'Remove Device?')
  const removeDeviceConfirm = settingsPanel.locator('[data-papeliz-sync-device-swap-confirm]')
  await expect(removeDeviceConfirm).toBeVisible()
  await expect(removeDeviceConfirm).toContainText('Remove Device?')
  await expect(removeDeviceConfirm).toContainText('Work Laptop')
  await expect(removeDeviceConfirm.getByRole('button', { name: 'Cancel' })).toBeFocused()
  await removeDeviceConfirm.getByRole('button', { name: 'Cancel' }).click()
  await expect(deviceLimitStep).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(settingsPanel).toHaveCount(0)

  // Signed in in Work Laptop's place: the line over the signed-in Settings tab names it.
  await pickPreviewerState(page, 'Signed In · Device Removed')
  await expect(settingsPanel.getByRole('status').filter({ hasText: 'Work Laptop was removed, and this browser syncs in its place.' })).toBeVisible()
  await expect(settingsPanel.locator('[data-papeliz-sync-device-limit-step]')).toHaveCount(0)
  await expect(findPreviewStatesButton(page)).toHaveAttribute('data-papeliz-top-bar-previewer-held-group', 'Sync · Signing In')
})

test('Live puts the gear’s Sync page back on the live engine', async ({ page }) => {
  await openTheStartScreen(page)
  await pickPreviewerState(page, 'Free Syncs 2 Devices', 'Settings', 'Sync')
  const settingsPanel = findSettingsPanel(page)
  await expect(settingsPanel.locator('[data-papeliz-sync-device-limit-step]')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(settingsPanel).toHaveCount(0)

  await pickPreviewerState(page, 'Live')
  await expect(findPreviewStatesButton(page)).toHaveAttribute('data-papeliz-top-bar-previewer-held-group', 'live')
  await openTheGearOnSync(page)
  await expect(settingsPanel.locator('[data-papeliz-sync-device-limit-step]')).toHaveCount(0)
  await expect(settingsPanel.getByText('Papeliz Sync is coming')).toBeVisible()
})
