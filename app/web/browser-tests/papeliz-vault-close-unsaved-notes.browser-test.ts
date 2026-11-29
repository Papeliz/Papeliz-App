import { expect, test, type Page } from '@playwright/test'

// Closing a vault while a note can't be saved: Close Vault and the vault switcher's picks open a window that names the
// note, with Cancel and Go to Note, and nothing closes; Go to Note shows the note and opens its clash window, even after
// Not Now put it away. A save that failed adds Close Anyway, in red, which closes with the typing kept for Restore. The
// clash is made by writing the other version straight to the browser vault, as another tab would.

const planNoteText = '# Plan\n\nTurn the beds in March.\nSow peas and lettuce in April.\n'
const planNoteTextTyped = '# Plan\n\nTurn the beds in early March.\nSow peas and lettuce in April.\n'
const planNoteTextSavedElsewhere = '# Plan\n\nTurn the beds in late February.\nSow peas and lettuce in April.\n'
const shoppingNoteText = '# Shopping\n\nCompost, 2 bags.\n'
const shoppingNoteTextTyped = '# Shopping\n\nCompost, 2 bags.\nSeed potatoes, 1 bag.\n'

const statusBar = (page: Page) => page.locator('footer')
const vaultCloseQuestionWindow = (page: Page) => page.locator('dialog[open]').filter({ has: page.getByRole('heading', { name: /Need Review|Not Saved/ }) })

async function openGardenVault(page: Page): Promise<void> {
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
  await expect(statusBar(page)).toContainText('Ideas.md')
  for (const dismissName of ['Not Now', 'Later']) {
    const dismissButton = page.locator('dialog[open]').getByRole('button', { name: dismissName, exact: true })
    if (await dismissButton.isVisible().catch(() => false)) await dismissButton.click()
  }
  await page.evaluate(
    async ({ createdPlanText, createdShoppingText }) => {
      const { usePapelizWorkspaceStore } = await import('/src/modules/workspace/papeliz-workspace-store.ts')
      await usePapelizWorkspaceStore.getState().createVaultNoteFromAssistant('Projects/Plan.md', createdPlanText)
      await usePapelizWorkspaceStore.getState().createVaultNoteFromAssistant('Shopping.md', createdShoppingText)
    },
    { createdPlanText: planNoteText, createdShoppingText: shoppingNoteText },
  )
}

// Plan typed on, then another tab saves the same line: Plan waits in a clash behind Ideas, its window not yet shown.
async function putPlanInClashBehindIdeas(page: Page): Promise<void> {
  await page.evaluate(
    async ({ typedPlanText, savedElsewherePlanText }) => {
      const { usePapelizWorkspaceStore } = await import('/src/modules/workspace/papeliz-workspace-store.ts')
      const readWorkspace = () => usePapelizWorkspaceStore.getState()
      await readWorkspace().openVaultNote('Projects/Plan.md')
      readWorkspace().updateVaultNoteDraftText(readWorkspace().loadedVaultNotesByRelativePath['Projects/Plan.md']!.loadedNoteSessionId, typedPlanText)
      await readWorkspace().openVault!.papelizVaultAdapter.writeVaultNoteText('Projects/Plan.md', savedElsewherePlanText)
      await readWorkspace().openVaultNote('Ideas.md')
      await readWorkspace().saveVaultNoteNow('Projects/Plan.md')
    },
    { typedPlanText: planNoteTextTyped, savedElsewherePlanText: planNoteTextSavedElsewhere },
  )
  await expect(statusBar(page)).toContainText('Ideas.md')
  await expect(page.locator('[data-papeliz-note-tab-path="Projects/Plan.md"]')).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(0)
}

// Shopping typed on while the browser refuses its file: its save fails, and it waits behind Ideas.
async function failShoppingSaveBehindIdeas(page: Page): Promise<void> {
  await page.evaluate(async (typedShoppingText) => {
    const { usePapelizWorkspaceStore } = await import('/src/modules/workspace/papeliz-workspace-store.ts')
    const { PapelizVaultOperationError } = await import('/src/modules/vault/papeliz-vault-adapter.ts')
    const readWorkspace = () => usePapelizWorkspaceStore.getState()
    const gardenVaultAdapter = readWorkspace().openVault!.papelizVaultAdapter
    const writeVaultNoteTextAsBuilt = gardenVaultAdapter.writeVaultNoteText.bind(gardenVaultAdapter)
    gardenVaultAdapter.writeVaultNoteText = async (vaultNoteRelativePath: string, vaultNoteText: string) => {
      if (vaultNoteRelativePath === 'Shopping.md') throw new PapelizVaultOperationError('Browser Storage Full')
      return writeVaultNoteTextAsBuilt(vaultNoteRelativePath, vaultNoteText)
    }
    await readWorkspace().openVaultNote('Shopping.md')
    readWorkspace().updateVaultNoteDraftText(readWorkspace().loadedVaultNotesByRelativePath['Shopping.md']!.loadedNoteSessionId, typedShoppingText)
    await readWorkspace().openVaultNote('Ideas.md')
    await readWorkspace().saveVaultNoteNow('Shopping.md')
    usePapelizWorkspaceStore.setState({ workspaceNotices: [] })
  }, shoppingNoteTextTyped)
  await expect(statusBar(page)).toContainText('Ideas.md')
}

async function pressCloseVaultInGear(page: Page): Promise<void> {
  await page.locator('header').getByRole('button', { name: 'Settings', exact: true }).click()
  await page.getByRole('dialog', { name: 'Settings' }).getByRole('button', { name: 'Close Vault' }).click()
}

async function pickAllVaultsInSwitcher(page: Page): Promise<void> {
  await page.locator('button[title="Switch Vault"]').click()
  await page.getByRole('menu', { name: 'Vaults' }).getByRole('menuitem', { name: 'All Vaults' }).click()
}

test('a clashed note: Close Vault and All Vaults ask first and close nothing; Go to Note opens its clash window, even after Not Now', async ({ page }) => {
  await openGardenVault(page)
  await putPlanInClashBehindIdeas(page)

  await pressCloseVaultInGear(page)
  const closeQuestion = vaultCloseQuestionWindow(page)
  await expect(closeQuestion.getByRole('heading')).toHaveText('Changes Need Review')
  await expect(closeQuestion).toContainText('“Plan” was also changed in another tab or app while you were editing, so choose which version to keep before closing “Garden”.')
  await expect(closeQuestion.getByRole('button')).toHaveText(['Cancel', 'Go to Note'])
  await expect(page.getByRole('dialog', { name: 'Close “Garden”?' })).toHaveCount(0)
  await closeQuestion.getByRole('button', { name: 'Cancel' }).click()
  await expect(closeQuestion).toHaveCount(0)
  await expect(statusBar(page)).toContainText('Ideas.md')

  await pickAllVaultsInSwitcher(page)
  await expect(closeQuestion.getByRole('heading')).toHaveText('Changes Need Review')
  await expect(page.getByRole('region', { name: 'Start' })).toHaveCount(0)

  // Go to Note: Plan shows, and its clash window opens.
  await closeQuestion.getByRole('button', { name: 'Go to Note' }).click()
  const planClashWindow = page.getByRole('dialog', { name: '“Plan” Changed Elsewhere Too' })
  await expect(planClashWindow).toBeVisible()
  await expect(statusBar(page)).toContainText('Projects/Plan.md')

  // Not Now puts it away; asked again from the switcher, Go to Note opens it again.
  await planClashWindow.getByRole('button', { name: 'Not Now' }).click()
  await expect(planClashWindow).toHaveCount(0)
  await pickAllVaultsInSwitcher(page)
  await closeQuestion.getByRole('button', { name: 'Go to Note' }).click()
  await expect(planClashWindow).toBeVisible()

  // Settled at Keep Both, the vault closes as it always has.
  await planClashWindow.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(statusBar(page)).toContainText('Saved in browser')
  await pickAllVaultsInSwitcher(page)
  await expect(page.getByRole('region', { name: 'Start' })).toBeVisible()
})

test('a failed save and a clash list both, with no Close Anyway; the failed save alone offers Close Anyway, which keeps its typing for Restore', async ({ page }) => {
  await openGardenVault(page)
  await putPlanInClashBehindIdeas(page)
  await failShoppingSaveBehindIdeas(page)
  const papelizVaultId = await page.evaluate(async () => {
    const { usePapelizWorkspaceStore } = await import('/src/modules/workspace/papeliz-workspace-store.ts')
    return usePapelizWorkspaceStore.getState().openVault!.papelizVaultId
  })

  await pressCloseVaultInGear(page)
  const closeQuestion = vaultCloseQuestionWindow(page)
  await expect(closeQuestion.getByRole('heading')).toHaveText('2 Notes Need Review')
  await expect(closeQuestion.locator('[data-papeliz-unsaved-vault-notes] li')).toHaveText(['Plan: Also changed in another tab or app', 'Shopping: Browser storage full'])
  await expect(closeQuestion.getByRole('button')).toHaveText(['Cancel', 'Go to Note'])

  // The clash settled: only the failed save is left, and Close Anyway appears, in red.
  await closeQuestion.getByRole('button', { name: 'Go to Note' }).click()
  await page.getByRole('dialog', { name: '“Plan” Changed Elsewhere Too' }).getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await pickAllVaultsInSwitcher(page)
  await expect(closeQuestion.getByRole('heading')).toHaveText('Note Not Saved')
  await expect(closeQuestion).toContainText('“Shopping” couldn’t be saved. This browser’s storage for Papeliz is full. Delete a vault you no longer need, then try again.')
  await expect(closeQuestion).toContainText('You can close anyway, and your changes will remain on this device until you reopen “Shopping” and restore them.')
  await expect(closeQuestion.getByRole('button')).toHaveText(['Cancel', 'Close Anyway', 'Go to Note'])
  const closeAnywayBackground = await closeQuestion.getByRole('button', { name: 'Close Anyway' }).evaluate((closeAnywayButton) => getComputedStyle(closeAnywayButton).backgroundColor)
  const goToNoteBackground = await closeQuestion.getByRole('button', { name: 'Go to Note' }).evaluate((goToNoteButton) => getComputedStyle(goToNoteButton).backgroundColor)
  expect(closeAnywayBackground).not.toBe(goToNoteBackground)

  await closeQuestion.getByRole('button', { name: 'Close Anyway' }).click()
  await expect(page.getByRole('region', { name: 'Start' })).toBeVisible()
  const shoppingRecoveryCopyText = await page.evaluate(async (closedVaultId) => {
    const { readPapelizNoteRecoveryDraft } = await import('/src/modules/workspace/papeliz-note-recovery-drafts.ts')
    return (await readPapelizNoteRecoveryDraft(closedVaultId, 'Shopping.md'))?.recoveryDraftVaultNoteText ?? null
  }, papelizVaultId)
  expect(shoppingRecoveryCopyText).toBe(shoppingNoteTextTyped)
})

// An End-to-end vault in Browser Storage, with Ideas, Plan and Shopping.
async function openPrivateGardenEndToEndVault(page: Page): Promise<void> {
  const privateGardenPassphrase = 'maple river cloud lantern'
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/')
  await page.getByRole('region', { name: 'Start' }).getByRole('button', { name: /^New Vault/ }).click()
  const newVaultForm = page.getByRole('region', { name: 'New Vault' })
  const browserStorageChoice = newVaultForm.getByRole('radio', { name: /^Browser Storage/ })
  if (await browserStorageChoice.isVisible().catch(() => false)) await browserStorageChoice.check()
  await newVaultForm.getByLabel('Vault Name').fill('Private Garden')
  await newVaultForm.getByRole('radio', { name: /^End-to-End/ }).check()
  await newVaultForm.getByLabel('Vault passphrase').fill(privateGardenPassphrase)
  await newVaultForm.getByLabel('Type it again').fill(privateGardenPassphrase)
  await newVaultForm.getByRole('button', { name: 'Create Vault' }).click()
  await expect(statusBar(page)).toContainText('End-to-end', { timeout: 20_000 })
  for (const dismissName of ['Not Now', 'Later']) {
    const dismissButton = page.locator('dialog[open]').getByRole('button', { name: dismissName, exact: true })
    if (await dismissButton.isVisible().catch(() => false)) await dismissButton.click()
  }
  await page.evaluate(
    async ({ createdPlanText, createdShoppingText }) => {
      const { usePapelizWorkspaceStore } = await import('/src/modules/workspace/papeliz-workspace-store.ts')
      const readWorkspace = () => usePapelizWorkspaceStore.getState()
      if (readWorkspace().newVaultNoteBeingNamedRelativePath !== null) await readWorkspace().cancelRenamingVaultEntry()
      await readWorkspace()
        .createVaultNoteFromAssistant('Ideas.md', '# Ideas\n\nA bench under the apple tree.\n')
        .catch(() => undefined)
      await readWorkspace().createVaultNoteFromAssistant('Projects/Plan.md', createdPlanText)
      await readWorkspace().createVaultNoteFromAssistant('Shopping.md', createdShoppingText)
    },
    { createdPlanText: planNoteText, createdShoppingText: shoppingNoteText },
  )
}

test('an End-to-end vault: Lock Now, from the status bar or the gear, asks first while a note is clashed, and nothing locks', async ({ page }) => {
  test.setTimeout(120_000)
  await openPrivateGardenEndToEndVault(page)
  await putPlanInClashBehindIdeas(page)

  await statusBar(page).getByRole('button', { name: 'Lock Now' }).click()
  const lockQuestion = vaultCloseQuestionWindow(page)
  await expect(lockQuestion.getByRole('heading')).toHaveText('Changes Need Review')
  await expect(lockQuestion).toContainText('so choose which version to keep before locking “Private Garden”.')
  await expect(lockQuestion.getByRole('button')).toHaveText(['Cancel', 'Go to Note'])
  await lockQuestion.getByRole('button', { name: 'Cancel' }).click()
  await expect(lockQuestion).toHaveCount(0)
  await expect(statusBar(page).getByRole('button', { name: 'Lock Now' })).toBeVisible()

  await page.locator('header').getByRole('button', { name: 'Settings', exact: true }).click()
  await page.locator('[data-papeliz-settings-gear-lock-now]').click()
  await expect(lockQuestion.getByRole('heading')).toHaveText('Changes Need Review')
  await expect(page.getByRole('region', { name: /^Unlock/ })).toHaveCount(0)
})
