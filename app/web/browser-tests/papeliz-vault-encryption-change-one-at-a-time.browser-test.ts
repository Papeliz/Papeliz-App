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

async function openChangeToEndToEndWindow(page: Page) {
  await page.locator('header').getByRole('button', { name: 'Settings', exact: true }).click()
  const settingsPanel = page.getByRole('dialog', { name: 'Settings' })
  await settingsPanel.getByRole('navigation', { name: 'Settings' }).getByRole('button', { name: 'Settings', exact: true }).click()
  await settingsPanel.getByRole('region', { name: 'Encryption' }).getByRole('button', { name: 'Change to End-to-end' }).click()
  const changeWindow = page.getByRole('dialog', { name: 'Change Twelve Notes to End-to-end' })
  await changeWindow.getByLabel('Vault passphrase').fill(testVaultPassphrase)
  await changeWindow.getByLabel('Type it again').fill(testVaultPassphrase)
  return changeWindow
}

// Holds the change still just after it has made the vault End-to-end, before it encrypts any file, until the test lets
// it go on.
async function holdTheChangeBeforeItsFirstFile(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const { usePapelizWorkspaceStore } = await import('/src/modules/workspace/papeliz-workspace-store.ts')
    const { readPapelizVaultAdapterBehindPlainWriteRefusal } = await import('/src/modules/vault/papeliz-vault-encryption-stored-files.ts')
    const { papelizEncryptedVaultFilesFolderName } = await import('/src/modules/vault/papeliz-vault-encryption.ts')
    const storedVaultAdapter = readPapelizVaultAdapterBehindPlainWriteRefusal(usePapelizWorkspaceStore.getState().openVault!.papelizVaultAdapter)
    const makeStoredVaultFolderAsBuilt = storedVaultAdapter.makeStoredVaultFolder!.bind(storedVaultAdapter)
    const changeHoldControls = window as unknown as { papelizEncryptionChangeHeld: Promise<void>; letPapelizEncryptionChangeGoOn: () => void }
    let markEncryptionChangeHeld: () => void = () => undefined
    changeHoldControls.papelizEncryptionChangeHeld = new Promise<void>((resolveChangeHeld) => {
      markEncryptionChangeHeld = resolveChangeHeld
    })
    const encryptionChangeGoesOn = new Promise<void>((resolveChangeGoesOn) => {
      changeHoldControls.letPapelizEncryptionChangeGoOn = resolveChangeGoesOn
    })
    storedVaultAdapter.makeStoredVaultFolder = async (storedVaultFolderRelativePath: string) => {
      if (storedVaultFolderRelativePath === papelizEncryptedVaultFilesFolderName) {
        markEncryptionChangeHeld()
        await encryptionChangeGoesOn
      }
      return makeStoredVaultFolderAsBuilt(storedVaultFolderRelativePath)
    }
  })
}

test('a change of window width while a change runs keeps its window up, a note made meanwhile is refused, and the change finishes in the workspace', async ({
  page,
}) => {
  await makeBrowserVaultWithTwelveNotes(page)
  await slowTheSavesBeforeAClose(page, 1500)
  await holdTheChangeBeforeItsFirstFile(page)
  const changeWindow = await openChangeToEndToEndWindow(page)
  await changeWindow.getByRole('button', { name: /^Encrypt \d/ }).click()
  const runningWindow = page.getByRole('dialog', { name: 'Encrypting Twelve Notes' })
  await expect(runningWindow).toBeVisible()

  // Narrower, then narrower than the Settings panel's side-by-side layout.
  await page.setViewportSize({ width: 1000, height: 800 })
  await expect(runningWindow).toBeVisible()
  await page.setViewportSize({ width: 460, height: 800 })
  await expect(runningWindow).toBeVisible()
  await page.setViewportSize({ width: 1000, height: 800 })
  await expect(runningWindow).toBeVisible()

  // The vault is End-to-end now and no file is encrypted yet: a note made now is refused, with the change's words.
  const noteMadeDuringChangeOutcome = await page.evaluate(async () => {
    const { usePapelizWorkspaceStore } = await import('/src/modules/workspace/papeliz-workspace-store.ts')
    const { describePapelizVaultError } = await import('/src/modules/vault/papeliz-vault-adapter.ts')
    await (window as unknown as { papelizEncryptionChangeHeld: Promise<void> }).papelizEncryptionChangeHeld
    return usePapelizWorkspaceStore
      .getState()
      .createVaultNoteFromAssistant('Made During.md', '# Made During\n')
      .then(
        () => 'written',
        (noteWriteError: unknown) => describePapelizVaultError(noteWriteError),
      )
  })
  expect(noteMadeDuringChangeOutcome).toBe('Encryption Change Running')
  await page.evaluate(() => (window as unknown as { letPapelizEncryptionChangeGoOn: () => void }).letPapelizEncryptionChangeGoOn())

  // Done shows, and the workspace has already opened the vault as End-to-end, before Done is pressed.
  const doneWindow = page.getByRole('dialog', { name: 'Twelve Notes is End-to-end' })
  await expect(doneWindow).toBeVisible({ timeout: 60_000 })
  const openVaultAfterChange = await page.evaluate(async (readNotePaths) => {
    const { usePapelizWorkspaceStore } = await import('/src/modules/workspace/papeliz-workspace-store.ts')
    const { isPapelizEndToEndVaultAdapter } = await import('/src/modules/vault/papeliz-vault-encryption.ts')
    const { openVault, isOpenVaultEncryptionChanging } = usePapelizWorkspaceStore.getState()
    const changedVaultAdapter = openVault!.papelizVaultAdapter
    const readNoteTexts: Record<string, string> = {}
    for (const readNotePath of readNotePaths) readNoteTexts[readNotePath] = await changedVaultAdapter.readVaultNoteText(readNotePath).catch((readError: unknown) => `unreadable: ${String(readError)}`)
    const isNoteMadeDuringChangeThere = await changedVaultAdapter.readVaultNoteText('Made During.md').then(
      () => true,
      () => false,
    )
    return { isOpenVaultEndToEnd: isPapelizEndToEndVaultAdapter(changedVaultAdapter), isOpenVaultEncryptionChanging, readNoteTexts, isNoteMadeDuringChangeThere }
  }, Object.keys(twelveNoteTexts))
  expect(openVaultAfterChange).toEqual({ isOpenVaultEndToEnd: true, isOpenVaultEncryptionChanging: false, readNoteTexts: twelveNoteTexts, isNoteMadeDuringChangeThere: false })
  await doneWindow.getByRole('button', { name: 'Done' }).click()
  await expect(doneWindow).toHaveCount(0)
})

test('Done’s window stays through a change of width until it’s pressed, then the Settings panel closes on Escape again', async ({ page }) => {
  await makeBrowserVaultWithTwelveNotes(page)
  const changeWindow = await openChangeToEndToEndWindow(page)
  await changeWindow.getByRole('button', { name: /^Encrypt \d/ }).click()
  const doneWindow = page.getByRole('dialog', { name: 'Twelve Notes is End-to-end' })
  await expect(doneWindow).toBeVisible({ timeout: 60_000 })

  // Narrower than the panel's side-by-side layout, then wider again: Done's window stays.
  await page.setViewportSize({ width: 460, height: 800 })
  await expect(doneWindow).toBeVisible()
  await page.setViewportSize({ width: 1000, height: 800 })
  await expect(doneWindow).toBeVisible()

  // Done closes it, and the panel no longer holds: Escape closes it as before.
  await doneWindow.getByRole('button', { name: 'Done' }).click()
  await expect(doneWindow).toHaveCount(0)
  const settingsPanel = page.getByRole('dialog', { name: 'Settings' })
  await expect(settingsPanel).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(settingsPanel).toHaveCount(0)
})

test('a change refused after the notes are saved and closed gives the vault back, watched and written to again', async ({ page }) => {
  await makeBrowserVaultWithTwelveNotes(page)
  // The vault's encryption file is damaged, so the change is refused once it reads it, after the vault is held.
  await page.evaluate(async () => {
    const { usePapelizWorkspaceStore } = await import('/src/modules/workspace/papeliz-workspace-store.ts')
    const { papelizVaultEncryptionSettingsFileName } = await import('/src/modules/vault/papeliz-vault-encryption.ts')
    await usePapelizWorkspaceStore.getState().openVault!.papelizVaultAdapter.writePapelizVaultSettingsFile(papelizVaultEncryptionSettingsFileName, '{ damaged')
  })
  const changeWindow = await openChangeToEndToEndWindow(page)
  await changeWindow.getByRole('button', { name: /^Encrypt \d/ }).click()
  await expect(changeWindow.getByRole('alert')).toContainText('vault-encryption.json', { timeout: 30_000 })
  const workspaceAfterRefusal = await page.evaluate(async () => {
    const { usePapelizWorkspaceStore } = await import('/src/modules/workspace/papeliz-workspace-store.ts')
    const { describePapelizVaultError } = await import('/src/modules/vault/papeliz-vault-adapter.ts')
    const noteWriteOutcome = await usePapelizWorkspaceStore
      .getState()
      .createVaultNoteFromAssistant('After.md', '# After\n')
      .then(
        () => 'written',
        (noteWriteError: unknown) => describePapelizVaultError(noteWriteError),
      )
    return { isOpenVaultEncryptionChanging: usePapelizWorkspaceStore.getState().isOpenVaultEncryptionChanging, noteWriteOutcome }
  })
  expect(workspaceAfterRefusal).toEqual({ isOpenVaultEncryptionChanging: false, noteWriteOutcome: 'written' })
})

test('a switch to a locked End-to-end vault, left at the question, lets that vault’s lock go', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/')
  const isBrowserStorageOn = await page.evaluate(() => navigator.storage.getDirectory().then(() => true, () => false))
  test.skip(!isBrowserStorageOn, 'This browser refuses its private storage, so it keeps no browser vaults.')

  // A locked End-to-end browser vault in Recent Vaults.
  await page.getByRole('region', { name: 'Start' }).getByRole('button', { name: /^New Vault/ }).click()
  const endToEndVaultForm = page.getByRole('region', { name: 'New Vault' })
  const endToEndBrowserStorageChoice = endToEndVaultForm.getByRole('radio', { name: /^Browser Storage/ })
  if (await endToEndBrowserStorageChoice.isVisible().catch(() => false)) await endToEndBrowserStorageChoice.check()
  await endToEndVaultForm.getByLabel('Vault Name').fill('Locked Notes')
  await endToEndVaultForm.getByRole('radio', { name: /^End-to-End/ }).check()
  await endToEndVaultForm.getByLabel('Vault passphrase').fill(testVaultPassphrase)
  await endToEndVaultForm.getByLabel('Type it again').fill(testVaultPassphrase)
  await endToEndVaultForm.getByRole('button', { name: 'Create Vault' }).click()
  await expect(statusBar(page)).toContainText('Locked Notes', { timeout: 20_000 })
  await statusBar(page).getByRole('button', { name: 'Lock Now' }).click()
  const unlockPanel = page.getByRole('region', { name: 'Unlock Locked Notes' })
  await expect(unlockPanel).toBeVisible({ timeout: 10_000 })
  await unlockPanel.getByRole('button', { name: 'Cancel' }).click()

  // A second vault, open, with a note that can't be saved.
  await makeBrowserVaultWithTwelveNotes(page)
  await page.evaluate(async () => {
    const { usePapelizWorkspaceStore } = await import('/src/modules/workspace/papeliz-workspace-store.ts')
    usePapelizWorkspaceStore.setState((workspaceState) => ({
      saveAllVaultNotesNow: async () => undefined,
      loadedVaultNotesByRelativePath: {
        ...workspaceState.loadedVaultNotesByRelativePath,
        'Ideas.md': { ...workspaceState.loadedVaultNotesByRelativePath['Ideas.md']!, noteSaveState: 'save-failed', noteSaveErrorMessage: 'File In Use' },
      },
    }))
  })
  const readHeldLockNames = () => page.evaluate(async () => ((await navigator.locks.query()).held ?? []).map((heldLock) => heldLock.name ?? '').sort())
  const heldLockNamesBeforeSwitch = await readHeldLockNames()

  // The switch opens the locked vault as far as its Unlock, then asks before the open one closes.
  await page.locator('button[title="Switch Vault"]').click()
  await page.getByRole('menu', { name: 'Vaults' }).getByRole('menuitemradio', { name: /^Locked Notes/ }).click()
  await expect
    .poll(() =>
      page.evaluate(async () => {
        const { usePapelizWorkspaceStore } = await import('/src/modules/workspace/papeliz-workspace-store.ts')
        return usePapelizWorkspaceStore.getState().vaultCloseQuestion?.vaultCloseKind ?? null
      }),
    )
    .toBe('close-vault')
  expect((await readHeldLockNames()).length).toBeGreaterThan(heldLockNamesBeforeSwitch.length)

  // Left at the question: the locked vault's lock is let go, and only the open vault's are held.
  await page.evaluate(async () => {
    const { usePapelizWorkspaceStore } = await import('/src/modules/workspace/papeliz-workspace-store.ts')
    usePapelizWorkspaceStore.getState().dismissVaultCloseQuestion()
  })
  await expect.poll(readHeldLockNames).toEqual(heldLockNamesBeforeSwitch)
  await expect(statusBar(page)).toContainText('Twelve Notes')
})

test('a change is refused while another tab has the vault open, and the vault isn’t held', async ({ page, context }) => {
  await makeBrowserVaultWithTwelveNotes(page)
  // The same vault, open in a second tab.
  const otherTab = await context.newPage()
  await otherTab.setViewportSize({ width: 1280, height: 800 })
  await otherTab.goto('/')
  await otherTab.getByRole('button', { name: /^Twelve Notes/ }).first().click()
  await expect(statusBar(otherTab)).toContainText('Twelve Notes')

  const changeWindow = await openChangeToEndToEndWindow(page)
  await changeWindow.getByRole('button', { name: /^Encrypt \d/ }).click()
  await expect(changeWindow.getByRole('alert')).toContainText('It’s open in another Papeliz tab. Close it there, then try again.', { timeout: 30_000 })
  const workspaceAfterRefusal = await page.evaluate(async () => {
    const { usePapelizWorkspaceStore } = await import('/src/modules/workspace/papeliz-workspace-store.ts')
    const { isPapelizEndToEndVaultAdapter } = await import('/src/modules/vault/papeliz-vault-encryption.ts')
    const { openVault, isOpenVaultEncryptionChanging } = usePapelizWorkspaceStore.getState()
    return { isOpenVaultEncryptionChanging, isOpenVaultEndToEnd: isPapelizEndToEndVaultAdapter(openVault!.papelizVaultAdapter) }
  })
  expect(workspaceAfterRefusal).toEqual({ isOpenVaultEncryptionChanging: false, isOpenVaultEndToEnd: false })
  await otherTab.close()
})

test('Change Passphrase keeps its window up through a change of window width', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/')
  const isBrowserStorageOn = await page.evaluate(() => navigator.storage.getDirectory().then(() => true, () => false))
  test.skip(!isBrowserStorageOn, 'This browser refuses its private storage, so it keeps no browser vaults.')
  await page.getByRole('region', { name: 'Start' }).getByRole('button', { name: /^New Vault/ }).click()
  const endToEndVaultForm = page.getByRole('region', { name: 'New Vault' })
  const endToEndBrowserStorageChoice = endToEndVaultForm.getByRole('radio', { name: /^Browser Storage/ })
  if (await endToEndBrowserStorageChoice.isVisible().catch(() => false)) await endToEndBrowserStorageChoice.check()
  await endToEndVaultForm.getByLabel('Vault Name').fill('Private Notes')
  await endToEndVaultForm.getByRole('radio', { name: /^End-to-End/ }).check()
  await endToEndVaultForm.getByLabel('Vault passphrase').fill(testVaultPassphrase)
  await endToEndVaultForm.getByLabel('Type it again').fill(testVaultPassphrase)
  await endToEndVaultForm.getByRole('button', { name: 'Create Vault' }).click()
  await expect(statusBar(page)).toContainText('End-to-end', { timeout: 20_000 })

  // The change is held still just before it writes the vault's settings, until the test lets it go on.
  await page.evaluate(async () => {
    const { usePapelizWorkspaceStore } = await import('/src/modules/workspace/papeliz-workspace-store.ts')
    const { papelizVaultEncryptionSettingsFileName } = await import('/src/modules/vault/papeliz-vault-encryption.ts')
    const endToEndVaultAdapter = usePapelizWorkspaceStore.getState().openVault!.papelizVaultAdapter as unknown as {
      readStoredVaultAdapterForEncryption(): { writePapelizVaultSettingsFile(settingsFileName: string, settingsFileText: string): Promise<void> }
    }
    const storedVaultAdapter = endToEndVaultAdapter.readStoredVaultAdapterForEncryption()
    const writeSettingsFileAsBuilt = storedVaultAdapter.writePapelizVaultSettingsFile.bind(storedVaultAdapter)
    const changeHoldControls = window as unknown as { letPapelizPassphraseChangeGoOn: () => void }
    const passphraseChangeGoesOn = new Promise<void>((resolveGoesOn) => {
      changeHoldControls.letPapelizPassphraseChangeGoOn = resolveGoesOn
    })
    storedVaultAdapter.writePapelizVaultSettingsFile = async (settingsFileName: string, settingsFileText: string) => {
      if (settingsFileName === papelizVaultEncryptionSettingsFileName) await passphraseChangeGoesOn
      return writeSettingsFileAsBuilt(settingsFileName, settingsFileText)
    }
  })
  await page.locator('header').getByRole('button', { name: 'Settings', exact: true }).click()
  const settingsPanel = page.getByRole('dialog', { name: 'Settings' })
  await settingsPanel.getByRole('navigation', { name: 'Settings' }).getByRole('button', { name: 'Settings', exact: true }).click()
  await settingsPanel.getByRole('region', { name: 'Encryption' }).getByRole('button', { name: 'Change Passphrase' }).click()
  const passphraseWindow = page.getByRole('dialog', { name: 'Change Passphrase' })
  await passphraseWindow.getByLabel('Current passphrase').fill(testVaultPassphrase)
  await passphraseWindow.getByLabel('New passphrase').fill('quiet harbor paper kite')
  await passphraseWindow.getByLabel('Type it again').fill('quiet harbor paper kite')
  await passphraseWindow.getByRole('button', { name: 'Change Passphrase' }).click()
  await expect(passphraseWindow.getByRole('button', { name: 'Checking…' })).toBeVisible()

  await page.setViewportSize({ width: 1000, height: 800 })
  await expect(passphraseWindow).toBeVisible()
  await page.evaluate(() => (window as unknown as { letPapelizPassphraseChangeGoOn: () => void }).letPapelizPassphraseChangeGoOn())
  await expect(page.getByRole('dialog', { name: 'Passphrase Changed' })).toBeVisible({ timeout: 30_000 })
})

test('the close question’s words for a note still saving, and for a change of a vault’s encryption', async ({ page }) => {
  await makeBrowserVaultWithTwelveNotes(page)
  const showVaultCloseQuestion = (vaultCloseKind: string, unsavedVaultNoteReasons: string[]) =>
    page.evaluate(
      async ({ shownVaultCloseKind, shownUnsavedVaultNoteReasons }) => {
        const { usePapelizWorkspaceStore } = await import('/src/modules/workspace/papeliz-workspace-store.ts')
        const { loadedVaultNotesByRelativePath } = usePapelizWorkspaceStore.getState()
        const shownNotePaths = ['Ideas.md', 'Note 1.md']
        usePapelizWorkspaceStore.setState({
          vaultCloseQuestion: {
            vaultCloseKind: shownVaultCloseKind as 'close-vault',
            unsavedVaultNotesBeforeClose: shownUnsavedVaultNoteReasons.map((shownReason, shownNoteIndex) => ({
              loadedNoteSessionId: loadedVaultNotesByRelativePath[shownNotePaths[shownNoteIndex]!]?.loadedNoteSessionId ?? 1000 + shownNoteIndex,
              vaultNoteRelativePath: shownNotePaths[shownNoteIndex]!,
              unsavedVaultNoteReason: shownReason as 'still-saving',
              noteSaveErrorCode: null,
            })),
            closeVaultAnyway: null,
            isUnsavedTypingKeptOnDevice: true,
          },
        })
      },
      { shownVaultCloseKind: vaultCloseKind, shownUnsavedVaultNoteReasons: unsavedVaultNoteReasons },
    )
  const dismissVaultCloseQuestion = () =>
    page.evaluate(async () => {
      const { usePapelizWorkspaceStore } = await import('/src/modules/workspace/papeliz-workspace-store.ts')
      usePapelizWorkspaceStore.getState().dismissVaultCloseQuestion()
    })

  // A note the saves before a close didn't catch up with: nothing failed, so it says to wait, with no Close Anyway.
  await showVaultCloseQuestion('close-vault', ['still-saving'])
  const stillSavingWindow = page.getByRole('dialog', { name: 'Note Still Saving' })
  await expect(stillSavingWindow).toContainText('“Ideas” is still saving your latest changes, so wait a moment and try again.')
  await expect(stillSavingWindow.getByRole('button', { name: 'Close Anyway' })).toHaveCount(0)
  await dismissVaultCloseQuestion()

  await showVaultCloseQuestion('close-vault', ['still-saving', 'still-saving'])
  const severalStillSavingWindow = page.getByRole('dialog', { name: '2 Notes Still Saving' })
  await expect(severalStillSavingWindow).toContainText('These notes are still saving your latest changes, so wait a moment and try again.')
  await expect(severalStillSavingWindow).toContainText('Ideas: Still saving')
  await dismissVaultCloseQuestion()

  // A change of encryption names the vault, not the note.
  await showVaultCloseQuestion('change-vault-encryption', ['changed-elsewhere'])
  await expect(page.getByRole('dialog', { name: 'Changes Need Review' })).toContainText('so choose which version to keep before changing the encryption of “Twelve Notes”.')
  await dismissVaultCloseQuestion()
})

// An End-to-end browser vault with twelve notes and its key remembered on this device, whose change to Standard stopped
// at its sixth file, as a closed window or a crash would leave it, then closed. Gives back the vault's ID.
async function makeRememberedVaultWithStoppedChangeToStandard(page: Page): Promise<string | null> {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/')
  const isBrowserStorageOn = await page.evaluate(() => navigator.storage.getDirectory().then(() => true, () => false))
  if (!isBrowserStorageOn) return null
  await page.getByRole('region', { name: 'Start' }).getByRole('button', { name: /^New Vault/ }).click()
  const endToEndVaultForm = page.getByRole('region', { name: 'New Vault' })
  const endToEndBrowserStorageChoice = endToEndVaultForm.getByRole('radio', { name: /^Browser Storage/ })
  if (await endToEndBrowserStorageChoice.isVisible().catch(() => false)) await endToEndBrowserStorageChoice.check()
  await endToEndVaultForm.getByLabel('Vault Name').fill('Private Notes')
  await endToEndVaultForm.getByRole('radio', { name: /^End-to-End/ }).check()
  await endToEndVaultForm.getByLabel('Vault passphrase').fill(testVaultPassphrase)
  await endToEndVaultForm.getByLabel('Type it again').fill(testVaultPassphrase)
  await endToEndVaultForm.getByRole('button', { name: 'Create Vault' }).click()
  await expect(statusBar(page)).toContainText('End-to-end', { timeout: 20_000 })
  const stoppedChangeVaultId = await page.evaluate(
    async ({ createdNoteTexts, changeVaultPassphrase }) => {
      const { usePapelizWorkspaceStore } = await import('/src/modules/workspace/papeliz-workspace-store.ts')
      const { rememberPapelizVaultEncryptionKeyOnThisDevice } = await import('/src/modules/vault/papeliz-vault-encryption.ts')
      const workspaceStore = usePapelizWorkspaceStore.getState()
      for (const [createdNotePath, createdNoteText] of Object.entries(createdNoteTexts)) await workspaceStore.createVaultNoteFromAssistant(createdNotePath, createdNoteText)
      const { openVault } = usePapelizWorkspaceStore.getState()
      await rememberPapelizVaultEncryptionKeyOnThisDevice(openVault!.papelizVaultAdapter)
      const storedVaultAdapter = (
        openVault!.papelizVaultAdapter as unknown as {
          readStoredVaultAdapterForEncryption(): { writeStoredVaultFileBytes(storedFilePath: string, storedFileBytes: Uint8Array): Promise<void> }
        }
      ).readStoredVaultAdapterForEncryption()
      const writeStoredVaultFileBytesAsBuilt = storedVaultAdapter.writeStoredVaultFileBytes.bind(storedVaultAdapter)
      let plainFileWriteCount = 0
      storedVaultAdapter.writeStoredVaultFileBytes = async (storedFilePath: string, storedFileBytes: Uint8Array) => {
        plainFileWriteCount += 1
        if (plainFileWriteCount === 6) throw new Error('The disk stopped answering.')
        return writeStoredVaultFileBytesAsBuilt(storedFilePath, storedFileBytes)
      }
      const changeResult = await usePapelizWorkspaceStore
        .getState()
        .runOpenVaultEncryptionKindChange({ vaultEncryptionKindChangeDirection: 'to-standard', vaultPassphrase: changeVaultPassphrase })
      if (changeResult.openVaultEncryptionKindChangeOutcome !== 'stopped') throw new Error(`The change didn’t stop part-way: ${JSON.stringify(changeResult)}`)
      await usePapelizWorkspaceStore.getState().closeVaultInWorkspace()
      return openVault!.papelizVaultId
    },
    { createdNoteTexts: twelveNoteTexts, changeVaultPassphrase: testVaultPassphrase },
  )
  await expect(statusBar(page)).toHaveCount(0)
  return stoppedChangeVaultId
}

// Once the change is carried on, the vault opens as Standard with every note listed.
async function expectVaultOpenAsStandardWithEveryNote(page: Page): Promise<void> {
  await expect(statusBar(page)).toContainText('Private Notes', { timeout: 60_000 })
  const openedVault = await page.evaluate(async () => {
    const { usePapelizWorkspaceStore } = await import('/src/modules/workspace/papeliz-workspace-store.ts')
    const { isPapelizEndToEndVaultAdapter } = await import('/src/modules/vault/papeliz-vault-encryption.ts')
    const { openVault, vaultTreeEntries } = usePapelizWorkspaceStore.getState()
    return {
      isOpenVaultEndToEnd: isPapelizEndToEndVaultAdapter(openVault!.papelizVaultAdapter),
      listedNotePaths: vaultTreeEntries.filter((vaultTreeEntry) => vaultTreeEntry.vaultEntryKind === 'note').map((vaultTreeEntry) => vaultTreeEntry.vaultEntryRelativePath),
    }
  })
  expect(openedVault.isOpenVaultEndToEnd).toBe(false)
  expect(openedVault.listedNotePaths).toEqual(expect.arrayContaining(Object.keys(twelveNoteTexts)))
}

test('a remembered key opens a vault whose change to Standard stopped part-way only once Unlock carries the change on, and not when another tab starts changing it', async ({
  page,
}) => {
  const stoppedChangeVaultId = await makeRememberedVaultWithStoppedChangeToStandard(page)
  test.skip(stoppedChangeVaultId === null, 'This browser refuses its private storage, so it keeps no browser vaults.')

  // Another tab starts changing the vault just after this tab's open has read it: the carrying on is refused, Unlock says
  // why, and nothing opens.
  await page.evaluate(async (changedVaultId) => {
    const { buildPapelizVaultEncryptionChangeLockName } = await import('/src/modules/vault/papeliz-vault-encryption-kind-change.ts')
    const changeLockName = buildPapelizVaultEncryptionChangeLockName(changedVaultId!)
    const browserLockManager = navigator.locks
    const requestLockAsBuilt = browserLockManager.request.bind(browserLockManager) as (...lockRequestArguments: unknown[]) => Promise<unknown>
    const otherTabChange = window as unknown as { endPapelizOtherTabChange: () => void }
    let isOtherTabChangeStarted = false
    ;(browserLockManager as unknown as { request: (...lockRequestArguments: unknown[]) => Promise<unknown> }).request = async (...lockRequestArguments: unknown[]) => {
      const lockRequestResult = await requestLockAsBuilt(...lockRequestArguments)
      const [requestedLockName, requestedLockOptions] = lockRequestArguments as [string, { mode?: string } | undefined]
      if (requestedLockName === changeLockName && requestedLockOptions?.mode === 'shared' && !isOtherTabChangeStarted) {
        isOtherTabChangeStarted = true
        await new Promise<void>((resolveLockHeld) => {
          void requestLockAsBuilt(changeLockName, () => {
            resolveLockHeld()
            return new Promise<void>((resolveOtherTabChange) => {
              otherTabChange.endPapelizOtherTabChange = resolveOtherTabChange
            })
          })
        })
      }
      return lockRequestResult
    }
  }, stoppedChangeVaultId)
  await page.getByRole('button', { name: /^Private Notes/ }).first().click()
  const unlockPanel = page.getByRole('region', { name: 'Unlock Private Notes' })
  // Unlock says why in place of its passphrase, with Cancel alone, since this device's key can't be typed again.
  const unlockFailure = unlockPanel.getByRole('alert')
  await expect(unlockFailure).toContainText('Couldn’t Unlock', { timeout: 20_000 })
  await expect(unlockFailure).toContainText('This vault’s encryption is already being changed. Wait for that to finish.')
  await expect(statusBar(page)).toHaveCount(0)

  // Once the other tab is done, the same row carries the change on first, then opens the vault.
  await page.evaluate(() => (window as unknown as { endPapelizOtherTabChange: () => void }).endPapelizOtherTabChange())
  // Cancel brings the passphrase back, and the form's own Cancel goes back to Recent Vaults.
  await unlockPanel.getByRole('button', { name: 'Cancel' }).click()
  await expect(unlockPanel.getByRole('textbox', { name: 'Passphrase' })).toBeVisible()
  await unlockPanel.getByRole('button', { name: 'Cancel' }).click()
  await page.getByRole('button', { name: /^Private Notes/ }).first().click()
  await expectVaultOpenAsStandardWithEveryNote(page)
})

test('an open waits while another tab changes the vault, behind the start screen’s opening cover, then goes on', async ({ page }) => {
  const stoppedChangeVaultId = await makeRememberedVaultWithStoppedChangeToStandard(page)
  test.skip(stoppedChangeVaultId === null, 'This browser refuses its private storage, so it keeps no browser vaults.')

  // Another tab's change of the vault is running.
  await page.evaluate(async (changedVaultId) => {
    const { buildPapelizVaultEncryptionChangeLockName } = await import('/src/modules/vault/papeliz-vault-encryption-kind-change.ts')
    await new Promise<void>((resolveLockHeld) => {
      void navigator.locks.request(buildPapelizVaultEncryptionChangeLockName(changedVaultId!), () => {
        resolveLockHeld()
        return new Promise<void>((resolveOtherTabChange) => {
          ;(window as unknown as { endPapelizOtherTabChange: () => void }).endPapelizOtherTabChange = resolveOtherTabChange
        })
      })
    })
  }, stoppedChangeVaultId)
  await page.getByRole('button', { name: /^Private Notes/ }).first().click()
  await expect(page.getByText('Opening the vault')).toBeVisible()
  await page.waitForTimeout(2000)
  await expect(statusBar(page)).toHaveCount(0)
  await expect(page.getByRole('region', { name: 'Unlock Private Notes' })).toHaveCount(0)

  // Once it's done, the open goes on: the change is carried on, then the vault opens.
  await page.evaluate(() => (window as unknown as { endPapelizOtherTabChange: () => void }).endPapelizOtherTabChange())
  await expectVaultOpenAsStandardWithEveryNote(page)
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
