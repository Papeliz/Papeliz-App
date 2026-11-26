import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test, type Page, type TestInfo } from '@playwright/test'

// The notes to check, in the real app: what shows after a stop or another app touched a note.
// - A note another app emptied: a Review label in the file list, "1 Note to Review" in the status bar (pressed, it
//   opens the note), and an amber card on the note with Restore Note and Keep Empty.
// - A note that turned to zero bytes: Papeliz brings it back from Sync at once. A quiet Restored label until it's
//   opened, then a blue card with Got It. Not counted. If bringing it back fails, it asks: Note Damaged by Power Cut,
//   with Restore Note and Not Now.
// - Newer typing a stopped save kept (desktop only): a blue card with Use Newer Changes and Keep Saved Version. It runs on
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

test('an emptied note: its Review label and count, then its card; Restore Note and Keep Empty settle it', async ({ page }, testInfo) => {
  await openGardenBrowserVaultWithSync(page)
  await openGardenNote(page, 'Ideas.md')
  await damageGardenNote(page, 'Shopping.md', 'emptied')

  // Ideas.md stays open; the file list and the status bar say Shopping.md waits.
  await expect(readFileListLabel(page, 'Shopping.md')).toHaveText('Review')
  await expect(readFileListLabel(page, 'Shopping.md')).toHaveAttribute('data-papeliz-note-check-label', 'waiting-for-choice')
  await expect(notesToCheckCount(page)).toHaveText('1 Note to Review')
  await expect(noteCheckStrip(page)).toHaveCount(0)
  await takeNoteChecksScreenshotsInBothThemes(page, testInfo, '01-emptied-note-label-and-count')

  // The count opens it.
  await notesToCheckCount(page).click()
  await expect(page.locator('footer')).toContainText('Shopping.md')
  await expect(noteCheckStrip(page)).toHaveAttribute('data-papeliz-note-check-kind', 'emptied')
  await expect(noteCheckStrip(page).getByRole('heading')).toHaveText('Note Emptied by Another App')
  await expect(noteCheckStrip(page)).toContainText('Restore the copy from your other devices or keep the note empty everywhere.')
  await expect(noteCheckChoiceButtons(page)).toHaveText(['Keep Empty', 'Restore Note'])
  await takeNoteChecksScreenshotsInBothThemes(page, testInfo, '02-emptied-note-strip')
  await expectNoPapelizCodeWordsOnScreen(page)

  // Restore Note: the note is as the other devices have it, and nothing waits.
  await noteCheckStrip(page).getByRole('button', { name: 'Restore Note' }).click()
  await expect(noteCheckStrip(page)).toHaveCount(0)
  await expect(readFileListLabel(page, 'Shopping.md')).toHaveCount(0)
  await expect(notesToCheckCount(page)).toHaveCount(0)
  await expect(page.locator('.cm-content')).toContainText('Compost, 2 bags.')

  // Emptied again: Keep Empty leaves it empty.
  await damageGardenNote(page, 'Shopping.md', 'emptied')
  await expect(noteCheckStrip(page)).toHaveAttribute('data-papeliz-note-check-kind', 'emptied')
  await noteCheckStrip(page).getByRole('button', { name: 'Keep Empty' }).click()
  await expect(noteCheckStrip(page)).toHaveCount(0)
  await expect(notesToCheckCount(page)).toHaveCount(0)
})

test('a note turned to zero bytes comes back by itself: a Restored label first, then its card with Got It, never counted', async ({ page }, testInfo) => {
  await openGardenBrowserVaultWithSync(page)
  await openGardenNote(page, 'Ideas.md')
  await damageGardenNote(page, 'Plan.md', 'zero-filled')

  await expect(readFileListLabel(page, 'Plan.md')).toHaveText('Restored')
  await expect(readFileListLabel(page, 'Plan.md')).toHaveAttribute('data-papeliz-note-check-label', 'brought-back')
  await expect(notesToCheckCount(page)).toHaveCount(0)
  await takeNoteChecksScreenshotsInBothThemes(page, testInfo, '03-brought-back-label-before-opening')

  await openGardenNote(page, 'Plan.md')
  await expect(readFileListLabel(page, 'Plan.md')).toHaveCount(0)
  await expect(noteCheckStrip(page)).toHaveAttribute('data-papeliz-note-check-kind', 'brought-back-after-power-cut')
  await expect(noteCheckStrip(page).getByRole('heading')).toHaveText('Note Restored After Power Cut')
  await expect(noteCheckStrip(page)).toContainText('Sync restored this note using the copy from your other devices.')
  await expect(noteCheckChoiceButtons(page)).toHaveText(['Got It'])
  await expect(page.locator('.cm-content')).toContainText('Turn the beds in March.')
  await takeNoteChecksScreenshotsInBothThemes(page, testInfo, '04-brought-back-strip')
  await expectNoPapelizCodeWordsOnScreen(page)

  await noteCheckStrip(page).getByRole('button', { name: 'Got It' }).click()
  await expect(noteCheckStrip(page)).toHaveCount(0)
  await expect(page.locator('.cm-content')).toContainText('Turn the beds in March.')
})

test('a note turned to zero bytes that can’t come back now asks: Note Damaged by Power Cut, with Restore Note and Not Now', async ({ page }, testInfo) => {
  await openGardenBrowserVaultWithSync(page)
  await openGardenNote(page, 'Ideas.md')
  await damageGardenNote(page, 'Plan.md', 'zero-filled', true)

  await expect(readFileListLabel(page, 'Plan.md')).toHaveText('Review')
  await expect(notesToCheckCount(page)).toHaveText('1 Note to Review')
  await notesToCheckCount(page).click()
  await expect(noteCheckStrip(page)).toHaveAttribute('data-papeliz-note-check-kind', 'damaged-by-power-cut')
  await expect(noteCheckStrip(page).getByRole('heading')).toHaveText('Note Damaged by Power Cut')
  await expect(noteCheckStrip(page)).toContainText('A working copy is available on your other devices.')
  // Restore Note, and Not Now, which only puts the card away: keeping zero bytes would send them to every device, so the
  // note stays held until it comes back.
  await expect(noteCheckChoiceButtons(page)).toHaveText(['Not Now', 'Restore Note'])
  await takeNoteChecksScreenshotsInBothThemes(page, testInfo, '05-restore-failed-asks-strip')

  // Held as zero bytes and not brought back, the note's broken text isn't shown, in either view: a quiet line takes its
  // place, and no editor is there to type into. Typing changes nothing, so nothing of it is saved or reported to Sync,
  // and its zero bytes never go up with typing on them.
  const damagedNotePlaceholder = page.locator('[data-papeliz-damaged-note-text-placeholder]')
  await expect(damagedNotePlaceholder).toHaveText('This note can’t be displayed until it’s restored.')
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

  // No Read-Only mark and no window: the placeholder stands in for the text, so there is nothing to type in, and Get It
  // Back is the card's own button.
  await expect(noteCheckStrip(page)).not.toContainText('Read-Only')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(noteCheckFailureRow(page)).toHaveCount(0)

  // Still offline: Restore Note's failure shows as a red row hanging under the card: the failed choice, a colon and why,
  // in Sync's own words. Its button reads Try Again.
  await noteCheckStrip(page).getByRole('button', { name: 'Restore Note' }).click()
  await expect(noteCheckFailureRow(page)).toHaveText('Couldn’t Restore Note: You’re offline. Try again once you’re back online.')
  await expect(noteCheckChoiceButtons(page)).toHaveText(['Not Now', 'Try Again'])
  await takeNoteChecksScreenshot(page, testInfo, '06-restore-failed-try-again-light')
  await expectNoPapelizCodeWordsOnScreen(page)

  // Pressed again while still offline: the row comes back with the reason.
  await noteCheckStrip(page).getByRole('button', { name: 'Try Again' }).click()
  await expect(noteCheckFailureRow(page)).toHaveText('Couldn’t Restore Note: You’re offline. Try again once you’re back online.')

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
  await expect(readFileListLabel(page, 'Plan.md')).toHaveText('Restored')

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

test('newer typing a stopped save kept, on the desktop: its card, then Use Newer Changes or Keep Saved Version', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'msedge', 'The desktop build runs in Edge.')
  await openDesktopGardenVaultWithLeftover(page)
  await expect(readFileListLabel(page, 'Seeds.md')).toHaveText('Review')
  await expect(notesToCheckCount(page)).toHaveText('1 Note to Review')
  await notesToCheckCount(page).click()
  await expect(noteCheckStrip(page)).toHaveAttribute('data-papeliz-note-check-kind', 'newer-changes')
  await expect(noteCheckStrip(page).getByRole('heading')).toHaveText('Newer Changes Found')
  await expect(noteCheckStrip(page)).toContainText('Papeliz stopped while saving, so choose which version to keep.')
  await expect(noteCheckChoiceButtons(page)).toHaveText(['Keep Saved Version', 'Use Newer Changes'])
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

test('Keep Saved Version on the desktop leaves the note as it was, and the newer typing goes to the trash', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'msedge', 'The desktop build runs in Edge.')
  await openDesktopGardenVaultWithLeftover(page)
  await openGardenNote(page, 'Seeds.md')
  await noteCheckStrip(page).getByRole('button', { name: 'Keep Saved Version' }).click()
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

// Where the card's parts sit, from the window's top, and how its top and bottom are drawn.
async function measureHangingNoteCheckCard(page: Page) {
  return page.evaluate(() => {
    const notePanel = document.querySelector<HTMLElement>('#papeliz-note-panel')!
    const cardSection = notePanel.querySelector<HTMLElement>('[data-papeliz-note-check-kind]')!
    const cardRow = cardSection.firstElementChild as HTMLElement
    const failureRow = cardSection.querySelector<HTMLElement>('[data-papeliz-note-check-failure]')
    const cardRowLook = getComputedStyle(cardRow)
    const firstNotePart = notePanel.querySelector('[data-papeliz-damaged-note-text-placeholder]') ?? notePanel.querySelector('.cm-line')
    return {
      tabRowBottom: Math.round(notePanel.getBoundingClientRect().top),
      cardTop: Math.round(cardSection.getBoundingClientRect().top),
      cardBottom: Math.round(cardSection.getBoundingClientRect().bottom),
      noteTop: firstNotePart === null ? null : Math.round(firstNotePart.getBoundingClientRect().top),
      cardPosition: getComputedStyle(cardSection).position,
      cardRowTopBorderWidth: cardRowLook.borderTopWidth,
      cardRowTopCornerRadius: cardRowLook.borderTopLeftRadius,
      cardRowBottomCornerRadius: cardRowLook.borderBottomLeftRadius,
      cardRowShadow: cardRowLook.boxShadow,
      failureRowBottomCornerRadius: failureRow === null ? null : getComputedStyle(failureRow).borderBottomLeftRadius,
      failureRowShadow: failureRow === null ? null : getComputedStyle(failureRow).boxShadow,
    }
  })
}

test('the card hangs from the tab row: on its line, with no top border, the note 22 px under it, and its red row hanging under it', async ({ page }) => {
  await openGardenBrowserVaultWithSync(page)
  await openGardenNote(page, 'Ideas.md')
  // A note with no card starts where it always has, 22 px under the tab row.
  const ideasFirstLineTop = await page.evaluate(() => Math.round(document.querySelector('#papeliz-note-panel .cm-line')!.getBoundingClientRect().top))
  expect(ideasFirstLineTop).toBe(110)

  await damageGardenNote(page, 'Plan.md', 'zero-filled', true)
  await expect(readFileListLabel(page, 'Plan.md')).toHaveText('Review')
  await openGardenNote(page, 'Plan.md')
  await expect(page.locator('[data-papeliz-damaged-note-text-placeholder]')).toBeVisible()
  const hangingCard = await measureHangingNoteCheckCard(page)
  // Its height follows its words and buttons; the note starts the panel's 22 px under it.
  expect(hangingCard).toMatchObject({
    tabRowBottom: 88,
    cardTop: 88,
    noteTop: hangingCard.cardBottom + 22,
    cardPosition: 'static',
    cardRowTopBorderWidth: '0px',
    cardRowTopCornerRadius: '0px',
    cardRowBottomCornerRadius: '12px',
    failureRowBottomCornerRadius: null,
  })
  expect(hangingCard.cardRowShadow).not.toBe('none')

  // The red row hangs under the card: the card's own corners go square, and the row takes the rounded corners and the
  // shadow.
  await noteCheckStrip(page).getByRole('button', { name: 'Restore Note' }).click()
  await expect(noteCheckFailureRow(page)).toBeVisible()
  const hangingCardWithFailure = await measureHangingNoteCheckCard(page)
  expect(hangingCardWithFailure).toMatchObject({ cardTop: 88, cardRowBottomCornerRadius: '0px', cardRowShadow: 'none', failureRowBottomCornerRadius: '12px' })
  expect(hangingCardWithFailure.failureRowShadow).not.toBe('none')
  expect(hangingCardWithFailure.noteTop).toBe(hangingCardWithFailure.cardBottom + 22)
})

test('a card and its failure are read out once: the card is the one live region, and its buttons’ Try Again isn’t read out', async ({ page }) => {
  await openGardenBrowserVaultWithSync(page)
  await openGardenNote(page, 'Ideas.md')
  await damageGardenNote(page, 'Plan.md', 'zero-filled', true)
  await expect(readFileListLabel(page, 'Plan.md')).toHaveText('Review')
  await openGardenNote(page, 'Plan.md')
  await noteCheckStrip(page).getByRole('button', { name: 'Restore Note' }).click()
  await expect(noteCheckFailureRow(page)).toHaveText('Couldn’t Restore Note: You’re offline. Try again once you’re back online.')

  // One live region: the card itself, polite. Nothing inside it is a live region of its own, and its buttons, whose
  // label flips to Try Again, are kept out of what it reads out.
  await expect(noteCheckStrip(page)).toHaveAttribute('role', 'status')
  await expect(noteCheckStrip(page).locator('[role="alert"], [role="status"], [role="log"], [aria-live="polite"], [aria-live="assertive"]')).toHaveCount(0)
  await expect(noteCheckFailureRow(page)).not.toHaveAttribute('role', /.+/)
  await expect(noteCheckStrip(page).locator('[data-papeliz-note-check-choices]')).toHaveAttribute('aria-live', 'off')
  await expect(noteCheckChoiceButtons(page)).toHaveText(['Not Now', 'Try Again'])
})

test('Not Now puts the damaged note’s card away for now; it comes back when the note is opened again or the count is pressed', async ({ page }) => {
  await openGardenBrowserVaultWithSync(page)
  await openGardenNote(page, 'Ideas.md')
  await damageGardenNote(page, 'Plan.md', 'zero-filled', true)
  await expect(readFileListLabel(page, 'Plan.md')).toHaveText('Review')
  await openGardenNote(page, 'Plan.md')
  const damagedNotePlaceholder = page.locator('[data-papeliz-damaged-note-text-placeholder]')

  // Put away: the note stays read-only behind its placeholder, and its label and the count stay.
  await noteCheckStrip(page).getByRole('button', { name: 'Not Now' }).click()
  await expect(noteCheckStrip(page)).toHaveCount(0)
  await expect(damagedNotePlaceholder).toHaveText('This note can’t be displayed until it’s restored.')
  await expect(page.locator('#papeliz-note-panel .cm-content')).toHaveCount(0)
  await expect(readFileListLabel(page, 'Plan.md')).toHaveText('Review')
  await expect(notesToCheckCount(page)).toHaveText('1 Note to Review')

  // Opened again: the card is back.
  await openGardenNote(page, 'Ideas.md')
  await openGardenNote(page, 'Plan.md')
  await expect(noteCheckStrip(page)).toHaveAttribute('data-papeliz-note-check-kind', 'damaged-by-power-cut')

  // Put away again, then the count pressed while the note shows: the card is back.
  await noteCheckStrip(page).getByRole('button', { name: 'Not Now' }).click()
  await expect(noteCheckStrip(page)).toHaveCount(0)
  await notesToCheckCount(page).click()
  await expect(noteCheckStrip(page)).toHaveAttribute('data-papeliz-note-check-kind', 'damaged-by-power-cut')
  await expect(noteCheckChoiceButtons(page)).toHaveText(['Not Now', 'Restore Note'])
})
