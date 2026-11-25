import { expect, test, type Page } from '@playwright/test'

// The open note's path, in the blue top bar: "Papeliz / vault / its folders / its name", each folder and the note a
// button that shows it in the file list. Nothing of it stays above the note. A locked note in MD Code has a Locked chip
// after its name. The path stays in focus mode, and as the window narrows it goes first: its folders, then the note's
// name, then the vault's name as before. A short vault name shows whole.

const planNoteText = '# Plan\n\nTurn the beds in March.\n'

async function openGardenVaultWithNoteInFolders(page: Page): Promise<void> {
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
  await page.evaluate(async (createdNoteText) => {
    const { usePapelizWorkspaceStore } = await import('/src/modules/workspace/papeliz-workspace-store.ts')
    await usePapelizWorkspaceStore.getState().createVaultNoteFromAssistant('Projects/Spring/Plan.md', createdNoteText)
    await usePapelizWorkspaceStore.getState().openVaultNote('Projects/Spring/Plan.md')
  }, planNoteText)
  await expect(page.locator('footer')).toContainText('Plan.md')
}

const topbarNotePath = (page: Page) => page.locator('header').getByRole('navigation', { name: 'Where this note is' })

// The window at this width, once the bar has measured it (it refits in the frame after its width changes).
async function setWindowWidth(page: Page, windowWidth: number): Promise<void> {
  await page.setViewportSize({ width: windowWidth, height: 800 })
  await page.evaluate(() => new Promise((resolveAfterTwoFrames) => requestAnimationFrame(() => requestAnimationFrame(resolveAfterTwoFrames))))
}

async function readTopbarPathParts(page: Page): Promise<{ areNoteFoldersShown: boolean; isNoteNameShown: boolean; isVaultNameShown: boolean }> {
  return page.evaluate(() => {
    const isShown = (shownElement: Element | null) => shownElement !== null && shownElement.getClientRects().length > 0 && shownElement.getBoundingClientRect().width > 0.5
    const topbarElement = document.querySelector('header')!
    return {
      areNoteFoldersShown: [...topbarElement.querySelectorAll('[data-papeliz-topbar-note-folder]')].every(isShown),
      isNoteNameShown: isShown(topbarElement.querySelector('[data-papeliz-topbar-note-name-part]')),
      isVaultNameShown: isShown(topbarElement.querySelector('[data-papeliz-topbar-vault-name]')),
    }
  })
}

test('the note’s path sits in the top bar after the vault’s name, and nothing of it stays above the note', async ({ page }) => {
  await openGardenVaultWithNoteInFolders(page)
  // "Garden" is narrower than the shortest width a cut name keeps; whole, it shows.
  await expect(page.locator('header [data-papeliz-topbar-vault-name]')).toBeVisible()
  await expect(page.locator('header [data-papeliz-topbar-vault-name]')).toHaveText('/Garden')
  await expect(topbarNotePath(page).getByRole('button')).toHaveText(['Projects', 'Spring', 'Plan'])
  await expect(topbarNotePath(page).getByRole('button', { name: 'Plan' })).toHaveAttribute('aria-current', 'page')
  await expect(page.locator('#papeliz-note-panel').getByRole('navigation')).toHaveCount(0)
  // The note's first line starts 22 px under the tabs: 110 px from the window's top, under the top bar's 48 px and the
  // tab row's 40 px.
  const noteFirstLineTop = await page.locator('#papeliz-note-panel .cm-line').first().evaluate((firstLineElement) => firstLineElement.getBoundingClientRect().top)
  const notePanelTop = await page.locator('#papeliz-note-panel').evaluate((notePanelElement) => notePanelElement.getBoundingClientRect().top)
  expect(Math.round(notePanelTop)).toBe(88)
  expect(Math.round(noteFirstLineTop)).toBe(110)
})

test('each folder and the note in the path show it in the file list', async ({ page }) => {
  await openGardenVaultWithNoteInFolders(page)
  await topbarNotePath(page).getByRole('button', { name: 'Spring' }).click()
  await expect(page.locator('[data-papeliz-vault-entry-path="Projects/Spring"]')).toBeFocused()
  await topbarNotePath(page).getByRole('button', { name: 'Projects' }).click()
  await expect(page.locator('[data-papeliz-vault-entry-path="Projects"]')).toBeFocused()
  await topbarNotePath(page).getByRole('button', { name: 'Plan' }).click()
  await expect(page.locator('[data-papeliz-vault-entry-path="Projects/Spring/Plan.md"]')).toBeFocused()
})

test('a locked note in MD Code has a Locked chip after its name, and MD View has none', async ({ page }) => {
  await openGardenVaultWithNoteInFolders(page)
  await page.evaluate(async () => {
    const { usePapelizWorkspaceStore } = await import('/src/modules/workspace/papeliz-workspace-store.ts')
    usePapelizWorkspaceStore.getState().setVaultEntryEditingLocked('Projects/Spring/Plan.md', true)
  })
  await expect(topbarNotePath(page)).not.toContainText('Locked')
  await page.getByRole('button', { name: 'MD Code', exact: true }).click()
  await expect(topbarNotePath(page).locator('[data-papeliz-topbar-note-lock-chip]')).toHaveText('Locked')
  await page.evaluate(async () => {
    const { usePapelizWorkspaceStore } = await import('/src/modules/workspace/papeliz-workspace-store.ts')
    usePapelizWorkspaceStore.getState().setVaultEntryEditingLocked('Projects/Spring/Plan.md', false)
  })
  await expect(topbarNotePath(page).locator('[data-papeliz-topbar-note-lock-chip]')).toHaveCount(0)
})

test('the path stays in focus mode, and with no note open the bar shows the vault’s name alone', async ({ page }) => {
  await openGardenVaultWithNoteInFolders(page)
  await page.evaluate(async () => {
    const { usePapelizWorkspaceStore } = await import('/src/modules/workspace/papeliz-workspace-store.ts')
    usePapelizWorkspaceStore.getState().setFocusModeOn(true)
  })
  await expect(page.locator('header').getByRole('button', { name: /Exit Focus/ })).toBeVisible()
  await expect(topbarNotePath(page).getByRole('button')).toHaveText(['Projects', 'Spring', 'Plan'])
  await expect(topbarNotePath(page)).toBeVisible()
  await page.evaluate(async () => {
    const { usePapelizWorkspaceStore } = await import('/src/modules/workspace/papeliz-workspace-store.ts')
    usePapelizWorkspaceStore.getState().setFocusModeOn(false)
    for (const openNoteTabRelativePath of [...usePapelizWorkspaceStore.getState().openNoteTabRelativePaths]) {
      await usePapelizWorkspaceStore.getState().closeVaultNoteTab(openNoteTabRelativePath)
    }
  })
  await expect(page.getByRole('heading', { name: 'No note open' })).toBeVisible()
  await expect(page.locator('header').getByRole('navigation')).toHaveCount(0)
  await expect(page.locator('header [data-papeliz-topbar-vault-name]')).toBeVisible()
})

test('narrowing the window, the path goes first: its folders, then the note’s name, then the vault’s name', async ({ page }) => {
  await openGardenVaultWithNoteInFolders(page)
  await page.locator('header').getByRole('button', { name: 'Hide the File List' }).click()
  const assistantPanelButton = page.locator('header').getByRole('button', { name: 'AI Assistant' })
  if ((await assistantPanelButton.getAttribute('aria-pressed')) === 'true') await assistantPanelButton.click()
  await expect.poll(() => readTopbarPathParts(page)).toEqual({ areNoteFoldersShown: true, isNoteNameShown: true, isVaultNameShown: true })

  const givenUpPartsByWidth: string[][] = []
  for (let windowWidth = 1280; windowWidth >= 600; windowWidth -= 10) {
    await setWindowWidth(page, windowWidth)
    const topbarPathParts = await readTopbarPathParts(page)
    givenUpPartsByWidth.push(
      [!topbarPathParts.areNoteFoldersShown && 'folders', !topbarPathParts.isNoteNameShown && 'note name', !topbarPathParts.isVaultNameShown && 'vault name'].filter(
        (givenUpPart): givenUpPart is string => givenUpPart !== false,
      ),
    )
  }
  const papelizTopbarPathGiveWayOrder = ['folders', 'note name', 'vault name']
  for (const [widthIndex, givenUpParts] of givenUpPartsByWidth.entries()) {
    const windowWidthLabel = `${1280 - widthIndex * 10} px`
    expect(givenUpParts, windowWidthLabel).toEqual(papelizTopbarPathGiveWayOrder.slice(0, givenUpParts.length))
    if (widthIndex > 0) expect(givenUpParts.length, windowWidthLabel).toBeGreaterThanOrEqual(givenUpPartsByWidth[widthIndex - 1]!.length)
  }
  // Each part goes somewhere in that range, and the bar never scrolls sideways.
  expect(givenUpPartsByWidth.at(-1)).toEqual(papelizTopbarPathGiveWayOrder)
  expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false)

  await setWindowWidth(page, 1280)
  await expect.poll(() => readTopbarPathParts(page)).toEqual({ areNoteFoldersShown: true, isNoteNameShown: true, isVaultNameShown: true })
})
