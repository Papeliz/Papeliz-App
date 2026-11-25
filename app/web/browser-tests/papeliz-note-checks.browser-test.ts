import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test, type Page, type TestInfo } from '@playwright/test'

// The notes to check, in the real app: what shows after a stop or another app touched a note.
// - A note another app emptied: a Check label in the file list, "1 Note to Check" in the status bar (pressed, it opens
//   the note), and an amber strip on the note with Get It Back and Keep It Empty.
// - A note that turned to zero bytes: Papeliz brings it back from Sync at once. A quiet Brought Back label until it's
//   opened, then a blue strip with Got It. Not counted. If bringing it back fails, it asks: This Note Was Damaged.
// - Newer typing a stopped save kept (desktop only): a blue strip with Use Newer Changes and Keep This One. It runs on
//   the desktop build's dev server, whose native side is a stand-in (papeliz-desktop-platform-browser-test-entry.ts)
//   with a disk kept in memory; the native finder of saving files is stood in for there, and tested in cargo.
// - The Device Log's row at the top of Settings › Logs, and the log in its own window, newest lines first.
// None of Papeliz's own terms for these states shows on screen; only the log's own lines keep their real format.
// Sync is the development fake engine. With PAPELIZ_NOTE_CHECKS_SCREENSHOT_FOLDER set, Edge also takes a screenshot
// of each case, in light and dark, into that folder; without it, none is taken.

const papelizNoteChecksScreenshotFolderPath = process.env.PAPELIZ_NOTE_CHECKS_SCREENSHOT_FOLDER ?? null
const papelizDesktopBuildOrigin = 'http://127.0.0.1:14253'
const papelizCodeWordPatterns = [/\bheld\b/i, /\bzero[- ]?filled\b/i, /\bsynced versions?\b/i, /\bunclean[- ]?stops?\b/i]

const ideasNoteText = '# Ideas\n\nA bench under the apple tree.\n'
const planNoteText = '# Plan\n\nTurn the beds in March.\nSow peas and lettuce in April.\n'
const shoppingNoteText = '# Shopping\n\nCompost, 2 bags.\nGarden twine.\n'

async function takeNoteChecksScreenshot(page: Page, testInfo: TestInfo, screenshotName: string): Promise<void> {
  if (papelizNoteChecksScreenshotFolderPath === null || testInfo.project.name !== 'msedge') return
  mkdirSync(papelizNoteChecksScreenshotFolderPath, { recursive: true })
  // The pointer rests on the note's empty margin, so no row or button shows its hover.
  await page.mouse.move(700, 650)
  await page.screenshot({ path: join(papelizNoteChecksScreenshotFolderPath, `${screenshotName}.png`), animations: 'disabled' })
}

async function choosePapelizTheme(page: Page, papelizThemePreference: 'light' | 'dark'): Promise<void> {
  await page.evaluate(async (chosenThemePreference) => {
    const { usePapelizThemeStore } = await import('/src/modules/ui/papeliz-theme.ts')
    usePapelizThemeStore.getState().setPapelizThemePreference(chosenThemePreference)
  }, papelizThemePreference)
  await expect(page.locator('html')).toHaveAttribute('data-papeliz-theme', papelizThemePreference)
  // The colors ease over 300 ms when the theme changes.
  await expect(page.locator('html')).not.toHaveClass(/papeliz-theme-is-changing/)
}

// Light, then dark (the app's own theme setting); back to light after.
async function takeNoteChecksScreenshotsInBothThemes(page: Page, testInfo: TestInfo, screenshotName: string): Promise<void> {
  await takeNoteChecksScreenshot(page, testInfo, `${screenshotName}-light`)
  await choosePapelizTheme(page, 'dark')
  await takeNoteChecksScreenshot(page, testInfo, `${screenshotName}-dark`)
  await choosePapelizTheme(page, 'light')
}

// Everything on screen, outside the device log's lines: text, tooltips and labels.
async function expectNoPapelizCodeWordsOnScreen(page: Page): Promise<void> {
  const shownTexts = await page.evaluate(() => {
    const gatheredTexts: string[] = []
    const textWalker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    while (textWalker.nextNode()) {
      const parentElement = textWalker.currentNode.parentElement
      if (!parentElement || parentElement.closest('[data-papeliz-device-log-line], script, style')) continue
      if (parentElement.getClientRects().length === 0) continue
      const shownText = textWalker.currentNode.textContent?.trim() ?? ''
      if (shownText !== '') gatheredTexts.push(shownText)
    }
    for (const labelledElement of document.body.querySelectorAll('[title], [aria-label]')) {
      if (labelledElement.closest('[data-papeliz-device-log-line]') || labelledElement.getClientRects().length === 0) continue
      for (const labelAttributeName of ['title', 'aria-label']) {
        const labelWords = labelledElement.getAttribute(labelAttributeName)
        if (labelWords) gatheredTexts.push(labelWords)
      }
    }
    return gatheredTexts
  })
  expect(shownTexts.length).toBeGreaterThan(10)
  const codeWordsShown = shownTexts.filter((shownText) => papelizCodeWordPatterns.some((codeWordPattern) => codeWordPattern.test(shownText)))
  expect(codeWordsShown).toEqual([])
}

// A browser vault "Garden" with Ideas, Plan and Shopping, synced by the fake engine.
async function openGardenBrowserVaultWithSync(page: Page): Promise<void> {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/?papeliz-sync-fake-engine=on')
  await page.getByRole('region', { name: 'Start' }).getByRole('button', { name: /^New Vault/ }).click()
  const newVaultForm = page.getByRole('region', { name: 'New Vault' })
  const browserStorageChoice = newVaultForm.getByRole('radio', { name: /^Browser Storage/ })
  if (await browserStorageChoice.isVisible().catch(() => false)) await browserStorageChoice.check()
  await newVaultForm.getByLabel('Vault Name').fill('Garden')
  await newVaultForm.getByRole('button', { name: 'Create Vault' }).click()
  // The first note starts with its name ready to type.
  await page.waitForFunction(() => document.activeElement instanceof HTMLInputElement)
  await page.keyboard.press('Control+a')
  await page.keyboard.type('Ideas')
  await page.keyboard.press('Enter')
  await expect(page.locator('footer')).toContainText('Ideas.md')
  await page.locator('.cm-content').click()
  await page.keyboard.type('A bench under the apple tree.')
  await expect(page.locator('footer')).toContainText('Saved in browser')
  for (const dismissName of ['Not Now', 'Later']) {
    const dismissButton = page.locator('dialog[open]').getByRole('button', { name: dismissName, exact: true })
    if (await dismissButton.isVisible().catch(() => false)) await dismissButton.click()
  }
  await page.evaluate(
    async ({ vaultNoteTextsByPath }) => {
      const { usePapelizWorkspaceStore } = await import('/src/modules/workspace/papeliz-workspace-store.ts')
      for (const [vaultNoteRelativePath, vaultNoteText] of Object.entries(vaultNoteTextsByPath)) {
        await usePapelizWorkspaceStore.getState().createVaultNoteFromAssistant(vaultNoteRelativePath, vaultNoteText)
      }
      const { usePapelizSyncEngineStore } = await import('/src/modules/sync/papeliz-sync-engine-store.ts')
      await usePapelizSyncEngineStore.getState().loadPapelizSyncEngine()
    },
    { vaultNoteTextsByPath: { 'Plan.md': planNoteText, 'Shopping.md': shoppingNoteText } },
  )
  await expect(page.locator('[data-papeliz-vault-entry-path="Shopping.md"]')).toBeVisible()
  // The fake engine syncs the open vault once it has it.
  await expect
    .poll(() =>
      page.evaluate(async () => {
        const { usePapelizSyncEngineStore } = await import('/src/modules/sync/papeliz-sync-engine-store.ts')
        const { usePapelizWorkspaceStore } = await import('/src/modules/workspace/papeliz-workspace-store.ts')
        const papelizVaultId = usePapelizWorkspaceStore.getState().openVault?.papelizVaultId
        return usePapelizSyncEngineStore.getState().papelizSyncEngine?.getSyncEngineSnapshot().syncLocalVaults.some((syncLocalVault) => syncLocalVault.papelizVaultId === papelizVaultId) ?? false
      }),
    )
    .toBe(true)
}

// Another app or a power cut damages a note on the disk, and the fake engine holds it, as Sync does.
async function damageGardenNote(page: Page, vaultNoteRelativePath: string, syncHeldFileDamageKind: 'emptied' | 'zero-filled', isRestoreRefused = false): Promise<void> {
  await page.evaluate(
    async ({ damagedNoteRelativePath, damageKind, isFakeRestoreRefused }) => {
      const { usePapelizSyncEngineStore } = await import('/src/modules/sync/papeliz-sync-engine-store.ts')
      const { usePapelizWorkspaceStore } = await import('/src/modules/workspace/papeliz-workspace-store.ts')
      const papelizSyncFakeEngine = usePapelizSyncEngineStore.getState().papelizSyncEngine as unknown as {
        isFakeHeldFileRestoreRefused: boolean
        holdFakeSyncFile: (papelizVaultId: string, vaultFileRelativePath: string, syncHeldFileDamageKind: string) => Promise<void>
      }
      papelizSyncFakeEngine.isFakeHeldFileRestoreRefused = isFakeRestoreRefused
      await papelizSyncFakeEngine.holdFakeSyncFile(usePapelizWorkspaceStore.getState().openVault!.papelizVaultId, damagedNoteRelativePath, damageKind)
    },
    { damagedNoteRelativePath: vaultNoteRelativePath, damageKind: syncHeldFileDamageKind, isFakeRestoreRefused: isRestoreRefused },
  )
}

// How many times the fake engine was told a file was saved in Papeliz.
async function countFakeSyncSaveReports(page: Page): Promise<number> {
  return page.evaluate(async () => {
    const { usePapelizSyncEngineStore } = await import('/src/modules/sync/papeliz-sync-engine-store.ts')
    const papelizSyncFakeEngine = usePapelizSyncEngineStore.getState().papelizSyncEngine as unknown as { fakeEngineCallNames: string[] }
    return papelizSyncFakeEngine.fakeEngineCallNames.filter((fakeEngineCallName) => fakeEngineCallName === 'reportSyncVaultFileSaved').length
  })
}

// A note's bytes as the open vault holds them.
async function readGardenNoteBytesInPage(page: Page, vaultNoteRelativePath: string): Promise<number[]> {
  return page.evaluate(async (readNoteRelativePath) => {
    const { usePapelizWorkspaceStore } = await import('/src/modules/workspace/papeliz-workspace-store.ts')
    const papelizVaultAdapter = usePapelizWorkspaceStore.getState().openVault!.papelizVaultAdapter as unknown as { readVaultFileBytes: (vaultFileRelativePath: string) => Promise<Uint8Array> }
    return Array.from(await papelizVaultAdapter.readVaultFileBytes(readNoteRelativePath))
  }, vaultNoteRelativePath)
}

async function setFakeRestoreRefused(page: Page, isRestoreRefused: boolean): Promise<void> {
  await page.evaluate(async (isFakeRestoreRefused) => {
    const { usePapelizSyncEngineStore } = await import('/src/modules/sync/papeliz-sync-engine-store.ts')
    ;(usePapelizSyncEngineStore.getState().papelizSyncEngine as unknown as { isFakeHeldFileRestoreRefused: boolean }).isFakeHeldFileRestoreRefused = isFakeRestoreRefused
  }, isRestoreRefused)
}

async function openGardenNote(page: Page, vaultNoteRelativePath: string): Promise<void> {
  await page.locator(`[data-papeliz-vault-entry-path="${vaultNoteRelativePath}"]`).click()
  await expect(page.locator('footer')).toContainText(vaultNoteRelativePath)
}

function readFileListLabel(page: Page, vaultNoteRelativePath: string) {
  return page.locator(`[data-papeliz-vault-entry-path="${vaultNoteRelativePath}"] [data-papeliz-note-check-label]`)
}

const noteCheckStrip = (page: Page) => page.locator('[data-papeliz-note-check-kind]')
// A card's choices, left to right: the main action is rightmost.
const noteCheckChoiceButtons = (page: Page) => noteCheckStrip(page).locator('[data-papeliz-note-check-choice]')
// A failed choice's red row, joined to the bottom of its card.
const noteCheckFailureRow = (page: Page) => noteCheckStrip(page).locator('[data-papeliz-note-check-failure]')
const notesToCheckCount = (page: Page) => page.locator('#papeliz-notes-to-check-count')

test('an emptied note: its Check label and count, then its strip, which names no other app; Get It Back and Keep It Empty settle it', async ({ page }, testInfo) => {
  await openGardenBrowserVaultWithSync(page)
  await openGardenNote(page, 'Ideas.md')
  await damageGardenNote(page, 'Shopping.md', 'emptied')

  // Ideas.md stays open; the file list and the status bar say Shopping.md waits.
  await expect(readFileListLabel(page, 'Shopping.md')).toHaveText('Check')
  await expect(readFileListLabel(page, 'Shopping.md')).toHaveAttribute('data-papeliz-note-check-label', 'waiting-for-choice')
  await expect(notesToCheckCount(page)).toHaveText('1 Note to Check')
  await expect(noteCheckStrip(page)).toHaveCount(0)
  await takeNoteChecksScreenshotsInBothThemes(page, testInfo, '01-emptied-note-label-and-count')

  // The count opens it.
  await notesToCheckCount(page).click()
  await expect(page.locator('footer')).toContainText('Shopping.md')
  await expect(noteCheckStrip(page)).toHaveAttribute('data-papeliz-note-check-kind', 'emptied')
  await expect(noteCheckStrip(page).getByRole('heading')).toHaveText('This Note Was Emptied')
  await expect(noteCheckStrip(page)).toContainText('Your other devices still have it.')
  await expect(noteCheckChoiceButtons(page)).toHaveText(['Keep It Empty', 'Get It Back'])
  await takeNoteChecksScreenshotsInBothThemes(page, testInfo, '02-emptied-note-strip')
  await expectNoPapelizCodeWordsOnScreen(page)

  // Get It Back: the note is as the other devices have it, and nothing waits.
  await noteCheckStrip(page).getByRole('button', { name: 'Get It Back' }).click()
  await expect(noteCheckStrip(page)).toHaveCount(0)
  await expect(readFileListLabel(page, 'Shopping.md')).toHaveCount(0)
  await expect(notesToCheckCount(page)).toHaveCount(0)
  await expect(page.locator('.cm-content')).toContainText('Compost, 2 bags.')

  // Emptied again: Keep It Empty leaves it empty.
  await damageGardenNote(page, 'Shopping.md', 'emptied')
  await expect(noteCheckStrip(page)).toHaveAttribute('data-papeliz-note-check-kind', 'emptied')
  await noteCheckStrip(page).getByRole('button', { name: 'Keep It Empty' }).click()
  await expect(noteCheckStrip(page)).toHaveCount(0)
  await expect(notesToCheckCount(page)).toHaveCount(0)
})

test('a note turned to zero bytes comes back by itself: a Brought Back label first, then its strip with Got It, never counted', async ({ page }, testInfo) => {
  await openGardenBrowserVaultWithSync(page)
  await openGardenNote(page, 'Ideas.md')
  await damageGardenNote(page, 'Plan.md', 'zero-filled')

  await expect(readFileListLabel(page, 'Plan.md')).toHaveText('Brought Back')
  await expect(readFileListLabel(page, 'Plan.md')).toHaveAttribute('data-papeliz-note-check-label', 'brought-back')
  await expect(notesToCheckCount(page)).toHaveCount(0)
  await takeNoteChecksScreenshotsInBothThemes(page, testInfo, '03-brought-back-label-before-opening')

  await openGardenNote(page, 'Plan.md')
  await expect(readFileListLabel(page, 'Plan.md')).toHaveCount(0)
  await expect(noteCheckStrip(page)).toHaveAttribute('data-papeliz-note-check-kind', 'brought-back-after-power-cut')
  await expect(noteCheckStrip(page).getByRole('heading')).toHaveText('Brought Back After a Power Cut')
  await expect(noteCheckStrip(page)).toContainText('Sync put it back as your other devices have it.')
  await expect(noteCheckChoiceButtons(page)).toHaveText(['Got It'])
  await expect(page.locator('.cm-content')).toContainText('Turn the beds in March.')
  await takeNoteChecksScreenshotsInBothThemes(page, testInfo, '04-brought-back-strip')
  await expectNoPapelizCodeWordsOnScreen(page)

  await noteCheckStrip(page).getByRole('button', { name: 'Got It' }).click()
  await expect(noteCheckStrip(page)).toHaveCount(0)
  await expect(page.locator('.cm-content')).toContainText('Turn the beds in March.')
})

test('a note turned to zero bytes that can’t come back now asks: This Note Was Damaged, with Get It Back only', async ({ page }, testInfo) => {
  await openGardenBrowserVaultWithSync(page)
  await openGardenNote(page, 'Ideas.md')
  await damageGardenNote(page, 'Plan.md', 'zero-filled', true)

  await expect(readFileListLabel(page, 'Plan.md')).toHaveText('Check')
  await expect(notesToCheckCount(page)).toHaveText('1 Note to Check')
  await notesToCheckCount(page).click()
  await expect(noteCheckStrip(page)).toHaveAttribute('data-papeliz-note-check-kind', 'damaged-by-power-cut')
  await expect(noteCheckStrip(page).getByRole('heading')).toHaveText('This Note Was Damaged')
  await expect(noteCheckStrip(page)).toContainText('A power cut broke it, but your other devices have it.')
  // Only Get It Back: keeping zero bytes would send them to every device, so the note stays held until it comes back.
  await expect(noteCheckChoiceButtons(page)).toHaveText(['Get It Back'])
  await takeNoteChecksScreenshotsInBothThemes(page, testInfo, '05-restore-failed-asks-strip')

  // Held as zero bytes and not brought back, the note's broken text isn't shown, in either view: a quiet line takes its
  // place, and no editor is there to type into. Typing changes nothing, so nothing of it is saved or reported to Sync,
  // and its zero bytes never go up with typing on them.
  const damagedNotePlaceholder = page.locator('[data-papeliz-damaged-note-text-placeholder]')
  await expect(damagedNotePlaceholder).toHaveText('This note’s text can’t be shown until it’s back.')
  await expect(page.locator('#papeliz-note-panel .cm-content')).toHaveCount(0)
  const syncSaveReportsBeforeTyping = await countFakeSyncSaveReports(page)
  await page.getByRole('button', { name: 'MD Code', exact: true }).click()
  await expect(damagedNotePlaceholder).toBeVisible()
  await expect(page.locator('#papeliz-note-panel .cm-content')).toHaveCount(0)
  await page.locator('#papeliz-note-panel').click({ position: { x: 300, y: 300 } })
  await page.keyboard.type('- Order seed potatoes')
  await page.waitForTimeout(1500)
  await expect(page.locator('#papeliz-note-panel')).not.toContainText('Order seed potatoes')
  expect(await countFakeSyncSaveReports(page)).toBe(syncSaveReportsBeforeTyping)
  const planNoteBytesAfterTyping = await readGardenNoteBytesInPage(page, 'Plan.md')
  expect(planNoteBytesAfterTyping.length).toBeGreaterThan(0)
  expect(planNoteBytesAfterTyping.every((planNoteByte) => planNoteByte === 0)).toBe(true)
  await page.getByRole('button', { name: 'MD View', exact: true }).click()

  // The Read-Only mark is a button: it opens a window that says why, with Get It Back and Cancel.
  const readOnlyMark = noteCheckStrip(page).getByRole('button', { name: /^Read-Only/ })
  await expect(readOnlyMark).toHaveAttribute('aria-haspopup', 'dialog')
  await readOnlyMark.click()
  const readOnlyWindow = page.getByRole('dialog', { name: 'This Note Is Read-Only' })
  await expect(readOnlyWindow).toContainText('A power cut broke this note’s text while it was being saved.')
  await expect(readOnlyWindow).toContainText('It stays read-only so the broken text isn’t sent to your other devices, which still have it as it was.')
  await readOnlyWindow.getByRole('button', { name: 'Cancel' }).click()
  await expect(readOnlyWindow).toHaveCount(0)
  await expect(noteCheckFailureRow(page)).toHaveCount(0)

  // Still offline: Get It Back in the window runs the card's own Get It Back, and its failure shows as a red row joined
  // to the card: the failed choice, a colon and why, in Sync's own words. Its button reads Try Again.
  await readOnlyMark.click()
  await readOnlyWindow.getByRole('button', { name: 'Get It Back' }).click()
  await expect(readOnlyWindow).toHaveCount(0)
  await expect(noteCheckFailureRow(page)).toHaveText('Couldn’t Get It Back: You’re offline. Try again once you’re back online.')
  await expect(noteCheckChoiceButtons(page)).toHaveText(['Try Again'])
  await takeNoteChecksScreenshot(page, testInfo, '06-restore-failed-try-again-light')
  await expectNoPapelizCodeWordsOnScreen(page)

  // Pressed again while still offline: the row comes back with the reason.
  await noteCheckStrip(page).getByRole('button', { name: 'Try Again' }).click()
  await expect(noteCheckFailureRow(page)).toHaveText('Couldn’t Get It Back: You’re offline. Try again once you’re back online.')

  await setFakeRestoreRefused(page, false)
  await noteCheckStrip(page).getByRole('button', { name: 'Try Again' }).click()
  await expect(noteCheckStrip(page)).toHaveCount(0)
  await expect(notesToCheckCount(page)).toHaveCount(0)
  await expect(page.locator('.cm-content')).toContainText('Turn the beds in March.')
})

test('the Device Log’s row at the top of Settings › Logs, above the last 30 days, and the log in its own window, newest lines first', async ({ page }, testInfo) => {
  await openGardenBrowserVaultWithSync(page)
  await openGardenNote(page, 'Ideas.md')
  await damageGardenNote(page, 'Plan.md', 'zero-filled')
  await expect(readFileListLabel(page, 'Plan.md')).toHaveText('Brought Back')

  await page.getByRole('button', { name: 'Settings', exact: true }).first().click()
  await page.getByRole('navigation', { name: 'Settings' }).getByRole('button', { name: 'Logs', exact: true }).click()
  const deviceLogRow = page.locator('#papeliz-device-log-settings-row')
  await expect(deviceLogRow).toContainText('Device Log')
  await expect(deviceLogRow).toContainText('A record of problems on this device, like power cuts and damaged notes. It stays on this device.')
  // The page's first row, above its filter and "Last 30 days".
  const lastThirtyDaysLine = page.getByText('Last 30 days', { exact: true })
  await expect(lastThirtyDaysLine).toBeVisible()
  expect(await deviceLogRow.evaluate((deviceLogRowElement) => deviceLogRowElement.parentElement?.firstElementChild === deviceLogRowElement)).toBe(true)
  expect((await deviceLogRow.boundingBox())!.y).toBeLessThan((await lastThirtyDaysLine.boundingBox())!.y)
  await takeNoteChecksScreenshotsInBothThemes(page, testInfo, '07-settings-logs-device-log-row')

  await deviceLogRow.getByRole('button', { name: 'Open Log' }).click()
  const deviceLogDialog = page.getByRole('dialog', { name: 'Device Log' })
  await expect(deviceLogDialog).toContainText('A record of problems on this device, like power cuts and damaged notes. It stays on this device.')
  await expect(deviceLogDialog).toContainText('Newest first. Times are in UTC.')
  const deviceLogLines = deviceLogDialog.locator('[data-papeliz-device-log-line]')
  await expect(deviceLogLines.first()).toContainText('sync-file-restored')
  const deviceLogLineTexts = await deviceLogLines.allTextContents()
  for (const deviceLogLineText of deviceLogLineTexts) expect(deviceLogLineText).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z [a-z]+(?:-[a-z]+)* \S.*$/)
  const deviceLogKinds = deviceLogLineTexts.map((deviceLogLineText) => deviceLogLineText.split(' ')[1])
  expect(deviceLogKinds.indexOf('sync-file-restored')).toBeLessThan(deviceLogKinds.indexOf('sync-file-held'))
  await expect(deviceLogDialog.getByRole('button', { name: 'Copy Log' })).toBeVisible()
  await expect(deviceLogDialog.getByRole('button', { name: 'Save as File' })).toBeVisible()
  await takeNoteChecksScreenshotsInBothThemes(page, testInfo, '08-device-log-window')
  await expectNoPapelizCodeWordsOnScreen(page)

  // Esc closes the log's window only; Settings stays open behind it.
  await page.keyboard.press('Escape')
  await expect(deviceLogDialog).toHaveCount(0)
  await expect(deviceLogRow).toBeVisible()
})

// The desktop build, with a vault folder on a disk kept in memory.
async function openDesktopGardenVaultWithLeftover(page: Page): Promise<void> {
  const desktopVaultFolderPath = 'C:\\Vaults\\Garden'
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.addInitScript((seededDesktopFolders) => {
    window.papelizBrowserTestDesktopFolders = seededDesktopFolders
  }, {
    desktopFolderPathPicked: desktopVaultFolderPath,
    desktopFolderPaths: ['C:\\Vaults', desktopVaultFolderPath],
    // Seeds.md changed 10 minutes ago, its saving file a minute ago.
    desktopFileChangedAtsByPath: {
      [`${desktopVaultFolderPath}\\Seeds.md`]: Date.now() - 600_000,
      [`${desktopVaultFolderPath}\\.eb25e868-00a1b2c3d4e5.papeliz-saving`]: Date.now() - 60_000,
    },
    desktopFileTextsByPath: {
      [`${desktopVaultFolderPath}\\Ideas.md`]: ideasNoteText,
      [`${desktopVaultFolderPath}\\Seeds.md`]: '# Seeds\n\nTomato, 12 seeds.\nBasil, 1 packet.\n',
      [`${desktopVaultFolderPath}\\.eb25e868-00a1b2c3d4e5.papeliz-saving`]: '# Seeds\n\nTomato, 12 seeds.\nBasil, 1 packet.\nCarrot, 2 packets.\nSunflower, 20 seeds.\n',
    },
    newerLeftoverSavingFiles: [
      {
        leftoverSavingFilePath: `${desktopVaultFolderPath}\\.eb25e868-00a1b2c3d4e5.papeliz-saving`,
        vaultFileRelativePath: 'Seeds.md',
        leftoverSavedAt: Date.now() - 60_000,
        everyLeftoverSavingFilePath: [`${desktopVaultFolderPath}\\.eb25e868-00a1b2c3d4e5.papeliz-saving`],
      },
    ],
  })
  await page.goto(`${papelizDesktopBuildOrigin}/`)
  await page.getByRole('region', { name: 'Start' }).getByRole('button', { name: /^Open Vault/ }).click()
  await expect(page.locator('footer')).toContainText('Garden')
}

async function readDesktopTestFileText(page: Page, desktopFilePath: string): Promise<string | null> {
  return page.evaluate((readFilePath) => window.papelizBrowserTestDesktopFolders?.desktopFileTextsByPath[readFilePath] ?? null, desktopFilePath)
}

test('newer typing a stopped save kept, on the desktop: its strip, then Use Newer Changes or Keep This One', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'msedge', 'The desktop build runs in Edge.')
  await openDesktopGardenVaultWithLeftover(page)
  await expect(readFileListLabel(page, 'Seeds.md')).toHaveText('Check')
  await expect(notesToCheckCount(page)).toHaveText('1 Note to Check')
  await notesToCheckCount(page).click()
  await expect(noteCheckStrip(page)).toHaveAttribute('data-papeliz-note-check-kind', 'newer-changes')
  await expect(noteCheckStrip(page).getByRole('heading')).toHaveText('Newer Changes Were Found')
  await expect(noteCheckStrip(page)).toContainText('Papeliz closed while saving it.')
  await expect(noteCheckChoiceButtons(page)).toHaveText(['Keep This One', 'Use Newer Changes'])
  await expect(page.locator('.cm-content')).not.toContainText('Carrot')
  await takeNoteChecksScreenshotsInBothThemes(page, testInfo, '09-newer-changes-strip-desktop')
  await expectNoPapelizCodeWordsOnScreen(page)

  await noteCheckStrip(page).getByRole('button', { name: 'Use Newer Changes' }).click()
  await expect(noteCheckStrip(page)).toHaveCount(0)
  await expect(notesToCheckCount(page)).toHaveCount(0)
  await expect(page.locator('.cm-content')).toContainText('Sunflower, 20 seeds.')
  await expect.poll(() => readDesktopTestFileText(page, 'C:\\Vaults\\Garden\\Seeds.md')).toContain('Sunflower, 20 seeds.')
  expect(await readDesktopTestFileText(page, 'C:\\Vaults\\Garden\\.eb25e868-00a1b2c3d4e5.papeliz-saving')).toBeNull()
  // Both versions can be got back from the trash: the note as it was under its own name, the newer typing after it.
  expect(await readDesktopTestFileText(page, 'C:\\Vaults\\Garden\\.trash\\Seeds.md')).toBe('# Seeds\n\nTomato, 12 seeds.\nBasil, 1 packet.\n')
  expect(await readDesktopTestFileText(page, 'C:\\Vaults\\Garden\\.trash\\Seeds 2.md')).toContain('Sunflower, 20 seeds.')
})

test('Keep This One on the desktop leaves the note as it was, and the newer typing goes to the trash', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'msedge', 'The desktop build runs in Edge.')
  await openDesktopGardenVaultWithLeftover(page)
  await openGardenNote(page, 'Seeds.md')
  await noteCheckStrip(page).getByRole('button', { name: 'Keep This One' }).click()
  await expect(noteCheckStrip(page)).toHaveCount(0)
  await expect(page.locator('.cm-content')).not.toContainText('Carrot')
  expect(await readDesktopTestFileText(page, 'C:\\Vaults\\Garden\\Seeds.md')).not.toContain('Carrot')
  expect(await readDesktopTestFileText(page, 'C:\\Vaults\\Garden\\.trash\\Seeds.md')).toContain('Sunflower, 20 seeds.')

  // The desktop's own log has the choice, read through its native side.
  await page.getByRole('button', { name: 'Settings', exact: true }).first().click()
  await page.getByRole('navigation', { name: 'Settings' }).getByRole('button', { name: 'Logs', exact: true }).click()
  await page.locator('#papeliz-device-log-settings-row').getByRole('button', { name: 'Open Log' }).click()
  const deviceLogDialog = page.getByRole('dialog', { name: 'Device Log' })
  await expect(deviceLogDialog.locator('[data-papeliz-device-log-line]').first()).toContainText('leftover-save-set-aside Vault “Garden”, Seeds.md')
  await takeNoteChecksScreenshot(page, testInfo, '10-device-log-window-desktop-light')
})

// The fake engine brings a held note back by itself, as Sync does once it can: the note's check ends.
async function restoreHeldNoteByItself(page: Page, vaultNoteRelativePath: string): Promise<void> {
  await page.evaluate(async (restoredNoteRelativePath) => {
    const { usePapelizSyncEngineStore } = await import('/src/modules/sync/papeliz-sync-engine-store.ts')
    const { usePapelizWorkspaceStore } = await import('/src/modules/workspace/papeliz-workspace-store.ts')
    const papelizSyncFakeEngine = usePapelizSyncEngineStore.getState().papelizSyncEngine as unknown as {
      isFakeHeldFileRestoreRefused: boolean
      restoreSyncHeldFile: (papelizVaultId: string, vaultFileRelativePath: string) => Promise<unknown>
    }
    papelizSyncFakeEngine.isFakeHeldFileRestoreRefused = false
    await papelizSyncFakeEngine.restoreSyncHeldFile(usePapelizWorkspaceStore.getState().openVault!.papelizVaultId, restoredNoteRelativePath)
  }, vaultNoteRelativePath)
}

test('the Read-Only window belongs to its damaged note: it closes when the check ends or turns into another, and never comes back', async ({ page }) => {
  await openGardenBrowserVaultWithSync(page)
  await openGardenNote(page, 'Ideas.md')
  await damageGardenNote(page, 'Plan.md', 'zero-filled', true)
  await expect(readFileListLabel(page, 'Plan.md')).toHaveText('Check')
  await openGardenNote(page, 'Plan.md')
  const readOnlyMark = noteCheckStrip(page).getByRole('button', { name: /^Read-Only/ })
  const readOnlyWindow = page.getByRole('dialog', { name: 'This Note Is Read-Only' })

  // The check turns into another while the window is open: the note is emptied instead. The window closes.
  await readOnlyMark.click()
  await expect(readOnlyWindow).toBeVisible()
  await damageGardenNote(page, 'Plan.md', 'emptied')
  await expect(noteCheckStrip(page)).toHaveAttribute('data-papeliz-note-check-kind', 'emptied')
  await expect(readOnlyWindow).toHaveCount(0)

  // Zero bytes again, with the window open, then brought back by itself: the check ends, and later checks of the note
  // open without the window.
  await damageGardenNote(page, 'Plan.md', 'zero-filled', true)
  await expect(noteCheckStrip(page)).toHaveAttribute('data-papeliz-note-check-kind', 'damaged-by-power-cut')
  await readOnlyMark.click()
  await expect(readOnlyWindow).toBeVisible()
  await restoreHeldNoteByItself(page, 'Plan.md')
  await expect(noteCheckStrip(page)).toHaveCount(0)
  await expect(readOnlyWindow).toHaveCount(0)
  await damageGardenNote(page, 'Plan.md', 'emptied')
  await expect(noteCheckStrip(page)).toHaveAttribute('data-papeliz-note-check-kind', 'emptied')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await damageGardenNote(page, 'Plan.md', 'zero-filled', true)
  await expect(noteCheckStrip(page)).toHaveAttribute('data-papeliz-note-check-kind', 'damaged-by-power-cut')
  await expect(page.getByRole('dialog')).toHaveCount(0)
})

test('a card and its failure are read out once: the card is the one live region, and its buttons’ Try Again isn’t read out', async ({ page }) => {
  await openGardenBrowserVaultWithSync(page)
  await openGardenNote(page, 'Ideas.md')
  await damageGardenNote(page, 'Plan.md', 'zero-filled', true)
  await expect(readFileListLabel(page, 'Plan.md')).toHaveText('Check')
  await openGardenNote(page, 'Plan.md')
  await noteCheckStrip(page).getByRole('button', { name: 'Get It Back' }).click()
  await expect(noteCheckFailureRow(page)).toHaveText('Couldn’t Get It Back: You’re offline. Try again once you’re back online.')

  // One live region: the card itself, polite. Nothing inside it is a live region of its own, and its buttons, whose
  // label flips to Try Again, are kept out of what it reads out.
  await expect(noteCheckStrip(page)).toHaveAttribute('role', 'status')
  await expect(noteCheckStrip(page).locator('[role="alert"], [role="status"], [role="log"], [aria-live="polite"], [aria-live="assertive"]')).toHaveCount(0)
  await expect(noteCheckFailureRow(page)).not.toHaveAttribute('role', /.+/)
  await expect(noteCheckStrip(page).locator('[data-papeliz-note-check-choices]')).toHaveAttribute('aria-live', 'off')
  await expect(noteCheckChoiceButtons(page)).toHaveText(['Try Again'])
})
