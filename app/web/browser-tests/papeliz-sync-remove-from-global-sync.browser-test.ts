import { expect, test } from '@playwright/test'

// Removing a vault from Sync on the development fake engine: its ⋯ menu names it "Remove from Global Sync" on one row;
// the confirm reads "Remove Vault from Sync?" with what it deletes and what stays, a red warning that it can't be
// undone, and the vault's name typed to confirm; Remove from Sync asks Confirm It's You "to remove … from Sync", then
// removes it, and its green notice, the name highlighted, shows above the open Settings panel.

test('Remove from Global Sync confirms in its own words, then its notice shows above Settings', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/?papeliz-sync-fake-engine=on')
  await page.getByRole('region', { name: 'Start' }).getByRole('button', { name: /^New Vault/ }).click()
  const newVaultForm = page.getByRole('region', { name: 'New Vault' })
  await newVaultForm.getByRole('radio', { name: /^Browser Storage/ }).check()
  await newVaultForm.getByLabel('Vault Name').fill('Field Notes')
  await newVaultForm.getByRole('button', { name: 'Create Vault' }).click()
  await expect(page.locator('footer')).toContainText('Field Notes')
  await page.getByRole('button', { name: 'Settings', exact: true }).first().click()
  await page.getByRole('button', { name: 'Sync', exact: true }).click()

  await page.getByRole('button', { name: 'Manage “Field Notes”' }).click()
  const removeMenuItem = page.getByRole('menu', { name: 'Manage “Field Notes”' }).getByRole('menuitem', { name: 'Remove from Global Sync' })
  await expect(removeMenuItem).toBeVisible()
  // One row: the item is as tall as its neighbours.
  expect((await removeMenuItem.boundingBox())!.height).toBeLessThanOrEqual(40)
  await removeMenuItem.click()

  const removeConfirm = page.getByRole('dialog', { name: 'Remove Vault from Sync?' })
  await expect(removeConfirm).toBeVisible()
  await expect(removeConfirm).toContainText(
    'Removing this vault from Sync will permanently delete its synced copy and Version History while keeping the local copies on your devices without further syncing.',
  )
  const removeWarning = removeConfirm.getByText('This action cannot be undone, but you can enable Sync again to upload the vault as a new synced copy.')
  await expect(removeWarning.locator('xpath=..')).toHaveClass(/bg-papeliz-diff-removed/)
  await expect(removeConfirm).toContainText('Type Field Notes to confirm removal.')
  const removeButton = removeConfirm.getByRole('button', { name: 'Remove from Sync', exact: true })
  await expect(removeButton).toBeDisabled()
  await removeConfirm.getByRole('textbox').fill('Field Notes')
  await expect(removeButton).toBeEnabled()
  await removeButton.click()
  // A removal needs a recent sign-in: Confirm It's You says which vault, and from where.
  await expect(page.getByText('To remove “Field Notes” from Sync, confirm it’s you by signing in again. The sign-in page opens in a new tab.')).toBeAttached()
  const signInTabOpening = page.context().waitForEvent('page')
  await page.getByRole('button', { name: 'Sign In Again' }).click()
  await signInTabOpening

  const removedNotice = page.locator('.papeliz-workspace-notice-card').filter({ hasText: 'Removed Field Notes from Sync without deleting local copies.' })
  await expect(removedNotice).toBeVisible({ timeout: 15_000 })
  await expect(removedNotice).toHaveAttribute('data-papeliz-notice-tone', 'success')
  await expect(removedNotice.locator('.papeliz-name-highlight')).toHaveText('Field Notes')
  // Above the Settings panel: the point at the notice's middle is the notice's own.
  await expect(page.getByRole('dialog', { name: 'Settings' })).toBeVisible()
  const isNoticeOnTop = await removedNotice.evaluate((noticeCardElement) => {
    const noticeRect = noticeCardElement.getBoundingClientRect()
    return noticeCardElement.contains(document.elementFromPoint(noticeRect.left + noticeRect.width / 2, noticeRect.top + noticeRect.height / 2))
  })
  expect(isNoticeOnTop).toBe(true)
})
