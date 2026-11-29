import { expect, test, type Page } from '@playwright/test'

// Show in Explorer, in Papeliz for Windows' test build (its native side stood in, with a folder vault on a disk kept in
// memory), and in the web app:
// - a note's and a folder's menu has Show in Explorer right after Lock Editing, which asks the file manager to show the
//   note's or folder's own path, and a note's tab has it last;
// - the empty space's menu (in a group of its own, last) and the vault switcher's menu (right under the open vault)
//   show the vault's own folder;
// - on the start screen, a Recent Vaults row shows its folder and a Recent Files row its file, right after Open, and a
//   file opened on its own shows it from its tab; one that's gone says so, as Open would;
// - macOS calls it Show in Finder, and Linux Show in Folder;
// - the sample vault, which has no folder on disk, has none in the desktop app, and the web app has none at all.

const isPapelizDesktopBrowserTestProject = (testProjectName: string) => testProjectName === 'msedge-desktop'
const fieldNotesFolderPath = 'C:\\Users\\Sam\\Documents\\Field Notes'
const meetingNotesFilePath = 'D:\\Work\\meeting-notes.md'

async function openFieldNotesInDesktopBuild(page: Page, desktopOperatingSystem: 'windows' | 'macos' | 'linux' = 'windows') {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.addInitScript(
    ([vaultFolderPath, stoodInOperatingSystem, singleFilePath]) => {
      window.papelizBrowserTestDesktopFolders = {
        desktopFolderPathPicked: vaultFolderPath,
        desktopFolderPaths: ['C:\\Users\\Sam\\Documents', vaultFolderPath, `${vaultFolderPath}\\Projects`, 'D:\\Work'],
        desktopFileTextsByPath: {
          [`${vaultFolderPath}\\Inbox.md`]: '# Inbox\n',
          [`${vaultFolderPath}\\Projects\\Roadmap.md`]: '# Roadmap\n',
          [singleFilePath]: '# Launch review\n',
        },
        desktopOperatingSystem: stoodInOperatingSystem,
      }
    },
    [fieldNotesFolderPath, desktopOperatingSystem, meetingNotesFilePath] as const,
  )
  await page.goto('/')
  await page.getByRole('region', { name: 'Start' }).getByRole('button', { name: /^Open Vault/ }).click()
  await expect(filesPanel(page).getByRole('button', { name: 'Field Notes', exact: true })).toBeVisible()
}

const filesPanel = (page: Page) => page.getByRole('complementary', { name: 'Files' })
const fileListRow = (page: Page, vaultEntryRelativePath: string) => filesPanel(page).locator(`[data-papeliz-vault-entry-path="${vaultEntryRelativePath}"]`)
const readRevealedDesktopPaths = (page: Page) => page.evaluate(() => window.papelizBrowserTestDesktopFolders?.desktopEntryPathsRevealed ?? [])
const readOpenMenuItemLabels = (page: Page) => page.getByRole('menu').last().getByRole('menuitem').allTextContents()

async function rightClickFileListEmptySpace(page: Page) {
  const notesNavigationBox = await filesPanel(page).getByRole('navigation', { name: 'Notes' }).boundingBox()
  if (notesNavigationBox === null) throw new Error('The file list isn’t on screen.')
  await page.mouse.click(notesNavigationBox.x + 40, notesNavigationBox.y + notesNavigationBox.height - 24, { button: 'right' })
  await expect(page.getByRole('menu').last()).toBeVisible()
}

test('a note’s and a folder’s menu show it in Explorer, right after Lock Editing, and a note’s tab too', { tag: '@papeliz-desktop-app' }, async ({ page }, testInfo) => {
  test.skip(!isPapelizDesktopBrowserTestProject(testInfo.project.name), 'Papeliz for Windows’ test build runs in its own project.')
  await openFieldNotesInDesktopBuild(page)

  await fileListRow(page, 'Inbox.md').click({ button: 'right' })
  const noteMenuItemLabels = await readOpenMenuItemLabels(page)
  expect(noteMenuItemLabels.indexOf('Show in Explorer')).toBe(noteMenuItemLabels.indexOf('Lock Editing') + 1)
  await page.getByRole('menuitem', { name: 'Show in Explorer' }).click()
  await expect(page.getByRole('menu')).toHaveCount(0)
  expect(await readRevealedDesktopPaths(page)).toEqual([`${fieldNotesFolderPath}\\Inbox.md`])

  await fileListRow(page, 'Projects').click({ button: 'right' })
  const folderMenuItemLabels = await readOpenMenuItemLabels(page)
  expect(folderMenuItemLabels.indexOf('Show in Explorer')).toBe(folderMenuItemLabels.indexOf('Lock Editing of Its Notes') + 1)
  await page.getByRole('menuitem', { name: 'Show in Explorer' }).click()
  expect(await readRevealedDesktopPaths(page)).toEqual([`${fieldNotesFolderPath}\\Inbox.md`, `${fieldNotesFolderPath}\\Projects`])

  // A note's tab: Show in Explorer, last, after the Close rows.
  await fileListRow(page, 'Inbox.md').click()
  await page.locator('[data-papeliz-note-tab-title]').filter({ hasText: 'Inbox' }).click({ button: 'right' })
  expect((await readOpenMenuItemLabels(page)).at(-1)).toBe('Show in Explorer')
  await page.getByRole('menuitem', { name: 'Show in Explorer' }).click()
  expect((await readRevealedDesktopPaths(page)).at(-1)).toBe(`${fieldNotesFolderPath}\\Inbox.md`)
})

test('the empty space’s menu and the vault switcher show the vault’s own folder', { tag: '@papeliz-desktop-app' }, async ({ page }, testInfo) => {
  test.skip(!isPapelizDesktopBrowserTestProject(testInfo.project.name), 'Papeliz for Windows’ test build runs in its own project.')
  await openFieldNotesInDesktopBuild(page)

  await rightClickFileListEmptySpace(page)
  expect((await readOpenMenuItemLabels(page)).at(-1)).toBe('Show in Explorer')
  await page.getByRole('menuitem', { name: 'Show in Explorer' }).click()
  expect(await readRevealedDesktopPaths(page)).toEqual([fieldNotesFolderPath])

  await filesPanel(page).getByRole('button', { name: 'Field Notes', exact: true }).click()
  const vaultSwitcherMenu = page.getByRole('menu', { name: 'Vaults' })
  const vaultSwitcherMenuItemLabels = (await vaultSwitcherMenu.locator('[role^="menuitem"]').allTextContents()).map((menuItemLabel) => menuItemLabel.trim())
  expect(vaultSwitcherMenuItemLabels.slice(0, 2)).toEqual(['Field Notes', 'Show in Explorer'])
  await vaultSwitcherMenu.getByRole('menuitem', { name: 'Show in Explorer' }).click()
  await expect(vaultSwitcherMenu).toHaveCount(0)
  expect(await readRevealedDesktopPaths(page)).toEqual([fieldNotesFolderPath, fieldNotesFolderPath])
})

test('macOS calls it Show in Finder, and Linux Show in Folder', { tag: '@papeliz-desktop-app' }, async ({ browser }, testInfo) => {
  test.skip(!isPapelizDesktopBrowserTestProject(testInfo.project.name), 'Papeliz for Windows’ test build runs in its own project.')
  for (const [desktopOperatingSystem, showInFileManagerLabel] of [
    ['macos', 'Show in Finder'],
    ['linux', 'Show in Folder'],
  ] as const) {
    const operatingSystemContext = await browser.newContext({ baseURL: testInfo.project.use.baseURL })
    const operatingSystemPage = await operatingSystemContext.newPage()
    await openFieldNotesInDesktopBuild(operatingSystemPage, desktopOperatingSystem)
    await fileListRow(operatingSystemPage, 'Inbox.md').click({ button: 'right' })
    const noteMenuItemLabels = await readOpenMenuItemLabels(operatingSystemPage)
    expect(noteMenuItemLabels.indexOf(showInFileManagerLabel)).toBe(noteMenuItemLabels.indexOf('Lock Editing') + 1)
    expect(noteMenuItemLabels).not.toContain('Show in Explorer')
    await operatingSystemContext.close()
  }
})

test('the sample vault, with no folder on disk, has none in the desktop app', { tag: '@papeliz-desktop-app' }, async ({ page }, testInfo) => {
  test.skip(!isPapelizDesktopBrowserTestProject(testInfo.project.name), 'Papeliz for Windows’ test build runs in its own project.')
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/')
  await page.getByRole('button', { name: 'Try Sample' }).first().click()
  await expect(fileListRow(page, 'Start here.md')).toBeVisible()
  await fileListRow(page, 'Start here.md').click({ button: 'right' })
  expect((await readOpenMenuItemLabels(page)).join('|')).not.toMatch(/Show in/)
  await page.keyboard.press('Escape')
  await rightClickFileListEmptySpace(page)
  expect((await readOpenMenuItemLabels(page)).join('|')).not.toMatch(/Show in/)
})

test('the web app has no Show in Explorer', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'msedge', 'One browser is enough to see it’s missing.')
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/')
  await page.getByRole('button', { name: 'Try Sample' }).first().click()
  await expect(fileListRow(page, 'Start here.md')).toBeVisible()
  await fileListRow(page, 'Start here.md').click({ button: 'right' })
  expect((await readOpenMenuItemLabels(page)).join('|')).not.toMatch(/Show in/)
})

test('the start screen’s Recent Vaults and Recent Files rows show their folder or file, and one that’s gone says so', { tag: '@papeliz-desktop-app' }, async ({ page }, testInfo) => {
  test.skip(!isPapelizDesktopBrowserTestProject(testInfo.project.name), 'Papeliz for Windows’ test build runs in its own project.')
  await openFieldNotesInDesktopBuild(page)
  // Field Notes is a recent vault now; meeting-notes.md is opened on its own, and its tab shows it.
  await filesPanel(page).getByRole('button', { name: 'Field Notes', exact: true }).click()
  await page.getByRole('menu', { name: 'Vaults' }).getByRole('menuitem', { name: 'All Vaults' }).click()
  await page.evaluate((singleFilePath) => {
    window.papelizBrowserTestDesktopFolders!.desktopSingleFilePickAnswers = [{ desktopSingleFilePickAnswer: 'picked', pickedDesktopSingleFilePath: singleFilePath }]
  }, meetingNotesFilePath)
  await page.getByRole('region', { name: 'Start' }).getByRole('button', { name: /^Open File/ }).click()
  await expect(page.getByRole('region', { name: 'Read Only' })).toBeVisible()
  await page.locator('[data-papeliz-note-tab-title]').first().click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Show in Explorer' }).click()
  expect(await readRevealedDesktopPaths(page)).toEqual([meetingNotesFilePath])

  // Back on the start screen: Recent Vaults, then Recent Files on Open File's page.
  await page.reload()
  const startRegion = page.getByRole('region', { name: 'Start' })
  await expect(startRegion).toBeVisible()
  await page.getByRole('button', { name: 'More for Field Notes' }).click()
  const vaultRowMenuItemLabels = await readOpenMenuItemLabels(page)
  expect(vaultRowMenuItemLabels.indexOf('Show in Explorer')).toBe(vaultRowMenuItemLabels.indexOf('Open') + 1)
  await page.getByRole('menuitem', { name: 'Show in Explorer' }).click()
  await expect.poll(() => readRevealedDesktopPaths(page)).toEqual([fieldNotesFolderPath])

  await startRegion.getByRole('button', { name: /^Open File/ }).click()
  await expect(page.getByRole('region', { name: 'Open File' })).toBeVisible()
  await page.getByRole('button', { name: 'More for meeting-notes.md' }).click()
  expect(await readOpenMenuItemLabels(page)).toEqual(['Open', 'Show in Explorer'])
  await page.getByRole('menuitem', { name: 'Show in Explorer' }).click()
  await expect.poll(() => readRevealedDesktopPaths(page)).toEqual([fieldNotesFolderPath, meetingNotesFilePath])

  // Gone from the disk: each says so in Open's words, and the file manager isn't asked.
  await page.evaluate(([vaultFolderPath, singleFilePath]) => {
    const browserTestDesktopFolders = window.papelizBrowserTestDesktopFolders!
    delete browserTestDesktopFolders.desktopFileTextsByPath[singleFilePath]
    for (const desktopFilePath of Object.keys(browserTestDesktopFolders.desktopFileTextsByPath)) {
      if (desktopFilePath.startsWith(`${vaultFolderPath}\\`)) delete browserTestDesktopFolders.desktopFileTextsByPath[desktopFilePath]
    }
    // The stand-in's disk holds this very list, so the folders go from it in place.
    const desktopFolderPaths = browserTestDesktopFolders.desktopFolderPaths!
    for (let folderPathIndex = desktopFolderPaths.length - 1; folderPathIndex >= 0; folderPathIndex -= 1) {
      const desktopFolderPath = desktopFolderPaths[folderPathIndex]!
      if (desktopFolderPath === vaultFolderPath || desktopFolderPath.startsWith(`${vaultFolderPath}\\`)) desktopFolderPaths.splice(folderPathIndex, 1)
    }
  }, [fieldNotesFolderPath, meetingNotesFilePath] as const)
  await page.getByRole('button', { name: 'More for meeting-notes.md' }).click()
  await page.getByRole('menuitem', { name: 'Show in Explorer' }).click()
  await expect(page.getByRole('alert').filter({ hasText: 'Couldn’t show meeting-notes.md in its folder.' })).toBeVisible()
  await startRegion.getByRole('button', { name: /^Recent Vaults/ }).click()
  await page.getByRole('button', { name: 'More for Field Notes' }).click()
  await page.getByRole('menuitem', { name: 'Show in Explorer' }).click()
  await expect(page.getByRole('alert').filter({ hasText: 'Couldn’t show Field Notes in its folder.' })).toBeVisible()
  expect(await readRevealedDesktopPaths(page)).toEqual([fieldNotesFolderPath, meetingNotesFilePath])
})
