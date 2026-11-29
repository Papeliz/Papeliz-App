import { expect, test, type Page } from '@playwright/test'

// The start card's Hidden list, held through the eye previewer (development builds only):
// - Delete and Delete All ask in the panel, in place of the list, not in a window over the start card: the question,
//   what goes, the box to type the vault's name (or the count) in, then Cancel at the left and the delete at the right.
//   Cancel or Esc brings the list back. The heading stays the Hidden list's.
// - A vault being deleted says so with a red bar sliding under its name, and has no Restore.
// - The notices after Delete: "Deleted … successfully.", and Delete All that kept one names it.
// - With nothing hidden, the list says what it's for and has a way back; the list has no foot line.

async function holdStartScreenState(page: Page, previewerState: string) {
  await page.evaluate(async (heldPreviewerState) => {
    const { holdPapelizWorkspaceEyePreviewerState } = await import('/src/modules/workspace/papeliz-workspace-eye-previewer.ts')
    await holdPapelizWorkspaceEyePreviewerState(heldPreviewerState)
  }, previewerState)
  await expect(page.getByRole('region', { name: 'Start' })).toBeVisible()
}

const findHiddenVaultsPanel = (page: Page) => page.getByRole('region', { name: 'Hidden Vaults' })
const findHiddenVaultRow = (page: Page, vaultName: string) => findHiddenVaultsPanel(page).getByRole('listitem', { name: vaultName })
const findDeleteQuestion = (page: Page) => findHiddenVaultsPanel(page).getByRole('form')
const findNoticeStack = (page: Page) => page.locator('[data-papeliz-workspace-notice-stack]')

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/')
  await expect(page.getByRole('region', { name: 'Start' })).toBeVisible()
})

test('Delete asks in the panel: the vault’s name to type, Cancel at the left, and no window over the start card', async ({ page }) => {
  await holdStartScreenState(page, 'start-hidden-vault-delete-one')
  const deleteQuestion = findDeleteQuestion(page)
  await expect(deleteQuestion.getByRole('heading', { name: 'Delete “Old drafts”?' })).toBeVisible()
  await expect(deleteQuestion).toContainText('This deletes the folder “Old drafts” and every note and file in it from your disk.')
  await expect(page.locator('dialog[open]')).toHaveCount(0)
  // The Hidden list's heading stays, with its count; the list's own tools and rows give way.
  await expect(findHiddenVaultsPanel(page).getByRole('heading', { name: 'Hidden Vaults', level: 2 })).toBeVisible()
  await expect(findHiddenVaultsPanel(page).getByRole('button', { name: 'Delete All' })).toBeHidden()
  await expect(findHiddenVaultsPanel(page).getByRole('listitem')).toHaveCount(0)

  const typedNameBox = deleteQuestion.getByRole('textbox', { name: 'Type Old drafts to delete it' })
  await expect(typedNameBox).toBeFocused()
  const deleteVaultButton = deleteQuestion.getByRole('button', { name: 'Delete Vault' })
  const cancelButton = deleteQuestion.getByRole('button', { name: 'Cancel' })
  await expect(deleteVaultButton).toBeDisabled()
  const [cancelBox, deleteVaultBox] = [(await cancelButton.boundingBox())!, (await deleteVaultButton.boundingBox())!]
  expect(cancelBox.x + cancelBox.width).toBeLessThan(deleteVaultBox.x)
  expect(Math.abs(cancelBox.y - deleteVaultBox.y)).toBeLessThan(1)

  await typedNameBox.fill('Old draft')
  await expect(deleteVaultButton).toBeDisabled()
  await typedNameBox.fill('Old drafts')
  await expect(deleteVaultButton).toBeEnabled()

  // Esc brings the list back as it was.
  await page.keyboard.press('Escape')
  await expect(findDeleteQuestion(page)).toHaveCount(0)
  await expect(findHiddenVaultRow(page, 'Old drafts')).toBeVisible()
  await expect(findHiddenVaultsPanel(page).getByRole('button', { name: 'Delete All' })).toBeVisible()
})

test('a row’s Delete opens the question, Enter with the name typed runs it, and Cancel brings the list back', async ({ page }) => {
  await holdStartScreenState(page, 'start-hidden-vaults-listed')
  const tripRow = findHiddenVaultRow(page, 'Trip 2025')
  await tripRow.hover()
  await tripRow.getByRole('button', { name: 'Delete' }).click()
  const deleteQuestion = findDeleteQuestion(page)
  await expect(deleteQuestion.getByRole('heading', { name: 'Delete “Trip 2025”?' })).toBeVisible()
  // A browser vault offers its backup first.
  await expect(deleteQuestion.getByRole('button', { name: 'Download a backup' })).toBeVisible()
  await deleteQuestion.getByRole('button', { name: 'Cancel' }).click()
  await expect(findDeleteQuestion(page)).toHaveCount(0)
  await expect(tripRow).toBeVisible()

  await tripRow.hover()
  await tripRow.getByRole('button', { name: 'Delete' }).click()
  await findDeleteQuestion(page).getByRole('textbox').fill('Trip 2025')
  await page.keyboard.press('Enter')
  // In a preview nothing is deleted: it says so, and the list is back.
  await expect(findNoticeStack(page)).toContainText('This is a preview, so no changes were made.')
  await expect(findDeleteQuestion(page)).toHaveCount(0)
  await expect(tripRow).toBeVisible()
})

test('Delete All asks for the count, in the panel, with Delete All Vaults', async ({ page }) => {
  await holdStartScreenState(page, 'start-hidden-vaults-delete-all')
  const deleteQuestion = findDeleteQuestion(page)
  await expect(deleteQuestion.getByRole('heading', { name: 'Delete All 3 Hidden Vaults?' })).toBeVisible()
  const typedCountBox = deleteQuestion.getByRole('textbox', { name: 'Type 3 to delete them' })
  await typedCountBox.fill('3')
  await expect(deleteQuestion.getByRole('button', { name: 'Delete All Vaults' })).toBeEnabled()
  await expect(page.locator('dialog[open]')).toHaveCount(0)

  await holdStartScreenState(page, 'start-hidden-vaults-delete-all-folders')
  await expect(findDeleteQuestion(page)).toContainText('It doesn’t go to the Recycle Bin, and it can’t be undone.')
  await expect(findDeleteQuestion(page).getByRole('textbox', { name: 'Type 2 to delete them' })).toBeVisible()
})

test('a vault being deleted says so with a red bar sliding under its name, and has no Restore', async ({ page }) => {
  await holdStartScreenState(page, 'start-hidden-vaults-deleting')
  const deletingRow = findHiddenVaultRow(page, 'Old drafts')
  await expect(deletingRow.getByRole('status')).toHaveText('Deleting…')
  const deletingBar = deletingRow.getByRole('progressbar', { name: 'Deleting Old drafts' })
  await expect(deletingBar).toBeVisible()
  await deletingRow.hover()
  await expect(deletingRow.getByRole('button')).toHaveCount(0)
  const barColors = await deletingBar.evaluate((deletingBarElement) => {
    const colorProbe = document.createElement('span')
    colorProbe.style.backgroundColor = 'var(--color-papeliz-diff-removed-ink)'
    document.body.append(colorProbe)
    const deleteRed = getComputedStyle(colorProbe).backgroundColor
    colorProbe.remove()
    return { slideColor: getComputedStyle(deletingBarElement.firstElementChild!).backgroundColor, deleteRed }
  })
  expect(barColors.slideColor).toBe(barColors.deleteRed)
  // The others keep Restore and Delete, which wait while Delete runs.
  const tripRow = findHiddenVaultRow(page, 'Trip 2025')
  await tripRow.hover()
  await expect(tripRow.getByRole('button', { name: 'Restore' })).toBeDisabled()
})

test('the notices after Delete say it was deleted successfully, or name the vault Delete All kept', async ({ page }) => {
  await holdStartScreenState(page, 'start-hidden-vault-deleted')
  await expect(findNoticeStack(page)).toContainText('Deleted Old drafts successfully.')

  await holdStartScreenState(page, 'start-hidden-vaults-delete-partly-failed')
  await expect(findNoticeStack(page)).toContainText('Deleted 2 of 3 vaults. Class notes couldn’t be deleted and is still in Hidden Vaults.')
})

test('with nothing hidden the list says what it’s for and goes back to Recent Vaults; the Hidden list has no foot line', async ({ page }) => {
  await holdStartScreenState(page, 'start-hidden-vaults-listed')
  await expect(findHiddenVaultsPanel(page)).not.toContainText('Delete erases')

  await holdStartScreenState(page, 'start-hidden-vaults-empty')
  await expect(findHiddenVaultsPanel(page).getByText('No Hidden Vaults', { exact: true })).toBeVisible()
  await expect(findHiddenVaultsPanel(page).getByText('Vaults you hide from Recent Vaults show here, to restore or delete.', { exact: true })).toBeVisible()
  // The pill with its words (the eye beside the heading is named the same, and has none).
  await findHiddenVaultsPanel(page).getByRole('button', { name: 'Back to Recent Vaults' }).filter({ hasText: 'Back to Recent Vaults' }).click()
  await expect(page.locator('#papeliz-welcome-recent-heading')).toHaveText('Recent Vaults')
})
