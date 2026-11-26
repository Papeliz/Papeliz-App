import { expect, test, type Page } from '@playwright/test'

// One change of a vault's encryption at a time: Encrypt pressed twice, while the notes are saved and checked before the
// change, starts one change, and every note still opens with the vault's key afterwards; Cancel and Esc can't stop a
// change that has started. And a vault switch that opens a folder window does so in its own click, before the notes are
// saved and checked, as the browser's folder window needs.

test.describe.configure({ timeout: 120_000 })

const testVaultPassphrase = 'maple river cloud lantern'
const papelizDesktopBuildOrigin = 'http://127.0.0.1:14253'
const twelveNoteTexts = Object.fromEntries(Array.from({ length: 12 }, (_, noteIndex) => [`Note ${noteIndex + 1}.md`, `# Note ${noteIndex + 1}\n\nKept safe.\n`]))

const statusBar = (page: Page) => page.locator('footer')

async function makeBrowserVaultWithTwelveNotes(page: Page): Promise<void> {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/')
  const isBrowserStorageOn = await page.evaluate(() => navigator.storage.getDirectory().then(() => true, () => false))
  test.skip(!isBrowserStorageOn, 'This browser refuses its private storage, so it keeps no browser vaults.')
  await page.getByRole('region', { name: 'Start' }).getByRole('button', { name: /^New Vault/ }).click()
  const newVaultForm = page.getByRole('region', { name: 'New Vault' })
  const browserStorageChoice = newVaultForm.getByRole('radio', { name: /^Browser Storage/ })
  if (await browserStorageChoice.isVisible().catch(() => false)) await browserStorageChoice.check()
  await newVaultForm.getByLabel('Vault Name').fill('Twelve Notes')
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
  await page.evaluate(async (createdNoteTexts) => {
    const { usePapelizWorkspaceStore } = await import('/src/modules/workspace/papeliz-workspace-store.ts')
    for (const [createdNotePath, createdNoteText] of Object.entries(createdNoteTexts)) {
      await usePapelizWorkspaceStore.getState().createVaultNoteFromAssistant(createdNotePath, createdNoteText)
    }
  }, twelveNoteTexts)
}

// The saves before a close or a change take a while, as when the vault is busy with an import, Sync or another tab.
async function slowTheSavesBeforeAClose(page: Page, savesMilliseconds: number): Promise<void> {
  await page.evaluate(async (slowSavesMilliseconds) => {
    const { usePapelizWorkspaceStore } = await import('/src/modules/workspace/papeliz-workspace-store.ts')
    const saveAllVaultNotesNowAsBuilt = usePapelizWorkspaceStore.getState().saveAllVaultNotesNow
    usePapelizWorkspaceStore.setState({
      saveAllVaultNotesNow: async () => {
        await new Promise((resolveLater) => setTimeout(resolveLater, slowSavesMilliseconds))
        await saveAllVaultNotesNowAsBuilt()
      },
    })
  }, savesMilliseconds)
}

test('Encrypt pressed twice while the notes are saved first starts one change, Cancel can’t stop it, and every note still opens', async ({ page }) => {
  await makeBrowserVaultWithTwelveNotes(page)
  await slowTheSavesBeforeAClose(page, 1500)

  await page.locator('header').getByRole('button', { name: 'Settings', exact: true }).click()
  const settingsPanel = page.getByRole('dialog', { name: 'Settings' })
  await settingsPanel.getByRole('navigation', { name: 'Settings' }).getByRole('button', { name: 'Settings', exact: true }).click()
  await settingsPanel.getByRole('region', { name: 'Encryption' }).getByRole('button', { name: 'Change to End-to-end' }).click()
  const changeWindow = page.getByRole('dialog', { name: 'Change Twelve Notes to End-to-end' })
  await changeWindow.getByLabel('Vault passphrase').fill(testVaultPassphrase)
  await changeWindow.getByLabel('Type it again').fill(testVaultPassphrase)

  // Two presses in the same moment, before the window can show anything.
  await changeWindow.getByRole('button', { name: /^Encrypt \d/ }).evaluate((encryptButton) => {
    ;(encryptButton as HTMLButtonElement).click()
    ;(encryptButton as HTMLButtonElement).click()
  })
  // While the notes are saved and checked, the window shows the change running: no Cancel, and Esc does nothing.
  const runningWindow = page.getByRole('dialog', { name: 'Encrypting Twelve Notes' })
  await expect(runningWindow).toBeVisible()
  await expect(runningWindow.getByRole('button', { name: 'Cancel' })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(runningWindow).toBeVisible()

  const doneWindow = page.getByRole('dialog', { name: 'Twelve Notes is End-to-end' })
  await expect(doneWindow).toBeVisible({ timeout: 60_000 })
  await doneWindow.getByRole('button', { name: 'Done' }).click()
  await expect(statusBar(page)).toContainText('End-to-end', { timeout: 10_000 })

  // Locked and unlocked again: every note opens with the vault's key.
  await statusBar(page).getByRole('button', { name: 'Lock Now' }).click()
  const unlockPanel = page.getByRole('region', { name: 'Unlock Twelve Notes' })
  await expect(unlockPanel).toBeVisible({ timeout: 10_000 })
  await unlockPanel.getByLabel('Passphrase', { exact: true }).fill(testVaultPassphrase)
  await unlockPanel.getByRole('button', { name: 'Unlock' }).click()
  await expect(statusBar(page)).toContainText('Twelve Notes', { timeout: 20_000 })
  const noteTextsAfterUnlock = await page.evaluate(async (readNotePaths) => {
    const { usePapelizWorkspaceStore } = await import('/src/modules/workspace/papeliz-workspace-store.ts')
    const unlockedVaultAdapter = usePapelizWorkspaceStore.getState().openVault!.papelizVaultAdapter
    const readNoteTexts: Record<string, string> = {}
    for (const readNotePath of readNotePaths) readNoteTexts[readNotePath] = await unlockedVaultAdapter.readVaultNoteText(readNotePath).catch((readError: unknown) => `unreadable: ${String(readError)}`)
    return readNoteTexts
  }, Object.keys(twelveNoteTexts))
  expect(noteTextsAfterUnlock).toEqual(twelveNoteTexts)
})

test('a switch to a folder opens the folder window in its own click, before the notes are saved and checked', async ({ page }) => {
  const gardenFolderPath = 'C:\\Vaults\\Garden'
  const kitchenFolderPath = 'C:\\Vaults\\Kitchen'
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.addInitScript((seededDesktopFolders) => {
    window.papelizBrowserTestDesktopFolders = seededDesktopFolders
  }, {
    desktopFolderPathPicked: gardenFolderPath,
    desktopFolderPaths: ['C:\\Vaults', gardenFolderPath, kitchenFolderPath],
    desktopFileChangedAtsByPath: {},
    desktopFileTextsByPath: { [`${gardenFolderPath}\\Ideas.md`]: '# Ideas\n\nA bench.\n', [`${kitchenFolderPath}\\Soup.md`]: '# Soup\n\nLeeks.\n' },
    newerLeftoverSavingFiles: [],
  })
  await page.goto(`${papelizDesktopBuildOrigin}/`)
  await page.getByRole('region', { name: 'Start' }).getByRole('button', { name: /^Open Vault/ }).click()
  await expect(statusBar(page)).toContainText('Garden')

  // What happens, in order: the folder window, and the saves before the vault in use closes.
  await slowTheSavesBeforeAClose(page, 300)
  await page.evaluate(async (pickedFolderPath) => {
    const { usePapelizWorkspaceStore } = await import('/src/modules/workspace/papeliz-workspace-store.ts')
    const { loadPapelizDesktopPlatformOnce } = await import('/src/modules/desktop/papeliz-desktop-platform-store.ts')
    const switchSteps: string[] = []
    ;(window as unknown as { papelizVaultSwitchSteps: string[] }).papelizVaultSwitchSteps = switchSteps
    const saveAllVaultNotesNowSlowed = usePapelizWorkspaceStore.getState().saveAllVaultNotesNow
    usePapelizWorkspaceStore.setState({
      saveAllVaultNotesNow: async () => {
        switchSteps.push('notes saved')
        await saveAllVaultNotesNowSlowed()
      },
    })
    const papelizDesktopPlatform = (await loadPapelizDesktopPlatformOnce())!
    const pickDesktopFolderAsBuilt = papelizDesktopPlatform.pickDesktopFolder
    papelizDesktopPlatform.pickDesktopFolder = async (...pickArguments: Parameters<typeof pickDesktopFolderAsBuilt>) => {
      switchSteps.push('folder window')
      return pickDesktopFolderAsBuilt(...pickArguments)
    }
    window.papelizBrowserTestDesktopFolders!.desktopFolderPickAnswers = [{ desktopFolderPickAnswer: 'picked', pickedDesktopFolderPath: pickedFolderPath }]
  }, kitchenFolderPath)

  await page.locator('button[title="Switch Vault"]').click()
  await page.getByRole('menu', { name: 'Vaults' }).getByRole('menuitem', { name: 'Open Vault…' }).click()
  await expect(statusBar(page)).toContainText('Kitchen')
  const vaultSwitchSteps = await page.evaluate(() => (window as unknown as { papelizVaultSwitchSteps: string[] }).papelizVaultSwitchSteps)
  expect(vaultSwitchSteps[0]).toBe('folder window')
  expect(vaultSwitchSteps).toContain('notes saved')
})
