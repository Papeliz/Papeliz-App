import { expect, test, type Page } from '@playwright/test'

// The Hidden list's delete question in the phone layout, held through the eye previewer (development builds only): it
// fits the phone's screen, with Cancel at the left of the delete, both a finger's height.

async function holdStartScreenState(page: Page, previewerState: string) {
  await page.evaluate(async (heldPreviewerState) => {
    const { holdPapelizWorkspaceEyePreviewerState } = await import('/src/modules/workspace/papeliz-workspace-eye-previewer.ts')
    await holdPapelizWorkspaceEyePreviewerState(heldPreviewerState)
  }, previewerState)
  await expect(page.getByRole('region', { name: 'Start' })).toBeVisible()
}

test('the phone layout fits the delete question on its screen, Cancel at the left, both a finger’s height', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('region', { name: 'Start' })).toBeVisible()
  const viewportSize = page.viewportSize()!

  await holdStartScreenState(page, 'start-hidden-vault-delete-one-typed')
  const deleteQuestion = page.getByRole('region', { name: 'Hidden Vaults' }).getByRole('form')
  const cancelButton = deleteQuestion.getByRole('button', { name: 'Cancel' })
  const deleteVaultButton = deleteQuestion.getByRole('button', { name: 'Delete Vault' })
  await deleteVaultButton.scrollIntoViewIfNeeded()
  await expect(cancelButton).toBeInViewport()
  await expect(deleteVaultButton).toBeInViewport()
  await expect(deleteVaultButton).toBeEnabled()
  const [cancelBox, deleteVaultBox] = [(await cancelButton.boundingBox())!, (await deleteVaultButton.boundingBox())!]
  expect(cancelBox.x + cancelBox.width).toBeLessThan(deleteVaultBox.x)
  expect(deleteVaultBox.x + deleteVaultBox.width).toBeLessThanOrEqual(viewportSize.width)
  expect(cancelBox.height).toBeGreaterThanOrEqual(40)
  expect(deleteVaultBox.height).toBeGreaterThanOrEqual(40)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true)
})
