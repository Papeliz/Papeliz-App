import { expect, test, type Page } from '@playwright/test'

// The window a save clash opens (another tab or app saved the same lines): asked again after Settle, its picks start
// afresh at Keep Both; and a note renamed during the clash is named by its name now. The other version is written
// straight to the browser vault, as another tab would write it.

const planNoteText = '# Plan\n\nKale\nBeans\n'
const planNoteTextSavedElsewhere = '# Plan\n\nKale, curly\nBeans\n'

async function openGardenVaultWithPlanInSaveClash(page: Page): Promise<void> {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/')
  await page.getByRole('region', { name: 'Start' }).getByRole('button', { name: /^New Vault/ }).click()
  const newVaultForm = page.getByRole('region', { name: 'New Vault' })
  const browserStorageChoice = newVaultForm.getByRole('radio', { name: /^Browser Storage/ })
  if (await browserStorageChoice.isVisible().catch(() => false)) await browserStorageChoice.check()
  await newVaultForm.getByLabel('Vault Name').fill('Garden')
  await newVaultForm.getByRole('button', { name: 'Create Vault' }).click()
  await page.waitForFunction(() => document.activeElement instanceof HTMLInputElement)
  await page.keyboard.press('Control+a')
  await page.keyboard.type('Ideas')
  await page.keyboard.press('Enter')
  await expect(page.locator('footer')).toContainText('Ideas.md')
  for (const dismissName of ['Not Now', 'Later']) {
    const dismissButton = page.locator('dialog[open]').getByRole('button', { name: dismissName, exact: true })
    if (await dismissButton.isVisible().catch(() => false)) await dismissButton.click()
  }
  await page.evaluate(
    async ({ createdNoteText, typedNoteText, savedElsewhereNoteText }) => {
      const { usePapelizWorkspaceStore } = await import('/src/modules/workspace/papeliz-workspace-store.ts')
      const workspaceStore = usePapelizWorkspaceStore.getState()
      await workspaceStore.createVaultNoteFromAssistant('Plan.md', createdNoteText)
      await workspaceStore.openVaultNote('Plan.md')
      const planSessionId = usePapelizWorkspaceStore.getState().loadedVaultNotesByRelativePath['Plan.md']!.loadedNoteSessionId
      usePapelizWorkspaceStore.getState().updateVaultNoteDraftText(planSessionId, typedNoteText)
      await usePapelizWorkspaceStore.getState().openVault!.papelizVaultAdapter.writeVaultNoteText('Plan.md', savedElsewhereNoteText)
      await usePapelizWorkspaceStore.getState().saveVaultNoteNow('Plan.md')
    },
    { createdNoteText: planNoteText, typedNoteText: '# Plan\n\nKale, red\nBeans\n', savedElsewhereNoteText: planNoteTextSavedElsewhere },
  )
  await expect(page.locator('footer').getByRole('button', { name: 'Settle' })).toBeVisible()
}

async function typeIntoPlanNote(page: Page, typedNoteText: string): Promise<void> {
  await page.evaluate(async (typedPlanText) => {
    const { usePapelizWorkspaceStore } = await import('/src/modules/workspace/papeliz-workspace-store.ts')
    const loadedPlanNote = Object.values(usePapelizWorkspaceStore.getState().loadedVaultNotesByRelativePath).find((loadedVaultNote) =>
      loadedVaultNote.draftVaultNoteText.startsWith('# Plan'),
    )!
    usePapelizWorkspaceStore.getState().updateVaultNoteDraftText(loadedPlanNote.loadedNoteSessionId, typedPlanText)
  }, typedNoteText)
}

async function readPlanNoteOnDisk(page: Page, vaultNoteRelativePath: string): Promise<string> {
  return page.evaluate(async (readNoteRelativePath) => {
    const { usePapelizWorkspaceStore } = await import('/src/modules/workspace/papeliz-workspace-store.ts')
    return usePapelizWorkspaceStore.getState().openVault!.papelizVaultAdapter.readVaultNoteText(readNoteRelativePath)
  }, vaultNoteRelativePath)
}

test('a clash asked again after Settle starts its picks afresh at Keep Both, so the newest typing isn’t dropped', async ({ page }) => {
  await openGardenVaultWithPlanInSaveClash(page)
  const saveClashWindow = page.getByRole('dialog', { name: '“Plan” Changed Elsewhere Too' })
  await expect(saveClashWindow).toBeVisible()
  await expect(saveClashWindow.getByRole('radio', { name: 'Keep Both' })).toHaveAttribute('aria-checked', 'true')

  // Typed on the line that clashed, then Keep Saved picked and saved: Settle asks again, with that typing in it.
  await typeIntoPlanNote(page, '# Plan\n\nKale, red and green\nBeans\n')
  await saveClashWindow.getByRole('radio', { name: 'Keep Saved' }).click()
  await expect(saveClashWindow.getByRole('radio', { name: 'Keep Saved' })).toHaveAttribute('aria-checked', 'true')
  await saveClashWindow.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(saveClashWindow).toBeVisible()
  await expect(saveClashWindow).toContainText('Kale, red and green')
  await expect(saveClashWindow.getByRole('radio', { name: 'Keep Both' })).toHaveAttribute('aria-checked', 'true')
  await expect(saveClashWindow.getByRole('radio', { name: 'Keep Saved' })).toHaveAttribute('aria-checked', 'false')
  expect(await readPlanNoteOnDisk(page, 'Plan.md')).toBe(planNoteTextSavedElsewhere)

  // Saved as it stands, at Keep Both: both lines are kept.
  await saveClashWindow.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(saveClashWindow).toHaveCount(0)
  await expect.poll(() => readPlanNoteOnDisk(page, 'Plan.md')).toContain('Kale, red and green')
  expect(await readPlanNoteOnDisk(page, 'Plan.md')).toContain('Kale, curly')
})

test('a note renamed during a clash is named by its name now in the clash window', async ({ page }) => {
  await openGardenVaultWithPlanInSaveClash(page)
  await page.getByRole('dialog', { name: '“Plan” Changed Elsewhere Too' }).getByRole('button', { name: 'Not Now' }).click()
  await page.evaluate(async () => {
    const { usePapelizWorkspaceStore } = await import('/src/modules/workspace/papeliz-workspace-store.ts')
    await usePapelizWorkspaceStore.getState().renameVaultEntry('Plan.md', 'Kitchen Garden')
  })
  await expect(page.locator('footer')).toContainText('Kitchen Garden.md')
  await page.locator('footer').getByRole('button', { name: 'Settle' }).click()
  await expect(page.getByRole('dialog', { name: '“Kitchen Garden” Changed Elsewhere Too' })).toBeVisible()
})
