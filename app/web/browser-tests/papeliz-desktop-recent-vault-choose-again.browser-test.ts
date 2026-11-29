import { expect, test, type Page } from '@playwright/test'

// Papeliz for Windows, on the desktop build with its native side stood in (papeliz-desktop-platform-browser-test-entry.ts):
// - A recent vault whose folder the native side no longer remembers says Needs Access beside Folder Storage. Its
//   click opens the folder window at its folder, titled for it. Another folder picked is asked about in the start card's
//   panel, in place of Recent Vaults: "That’s a Different Folder", with Choose Again and Open <name>. Picking its own
//   folder opens it.
// - A folder inside Papeliz's own folders is refused wherever it's picked, in the same place: "This Folder Can’t Be a
//   Vault".
// - The vault switcher's menu carries the same Needs Access mark.
// - A recent vault whose folder is gone from the disk says Missing instead, and its click says Folder Not Found in the
//   panel.

const papelizDesktopBuildOrigin = 'http://127.0.0.1:14253'
const fieldNotesFolderPath = 'C:\\Vaults\\Field Notes'
const launchPlanFolderPath = 'C:\\Vaults\\Launch Plan'
const appFolderPath = 'C:\\Users\\Sam\\AppData\\Roaming\\com.papeliz.desktop\\Notes'

// Field Notes opened once, so it is a recent vault; then the native side forgets it (Needs Access) or it goes from the
// disk (Missing), and the start screen shows.
async function openDesktopBuildWithFieldNotesForgotten(page: Page, fieldNotesFolderState: 'not-remembered' | 'missing' = 'not-remembered') {
  test.skip(test.info().project.name !== 'msedge', 'The desktop build runs in Edge.')
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.addInitScript(
    ([fieldNotesPath, launchPlanPath]) => {
      window.papelizBrowserTestDesktopFolders = {
        desktopFolderPathPicked: fieldNotesPath,
        desktopFolderPaths: ['C:\\Vaults', fieldNotesPath, launchPlanPath],
        desktopFileTextsByPath: { [`${fieldNotesPath}\\Inbox.md`]: '# Inbox\n', [`${launchPlanPath}\\Plan.md`]: '# Plan\n' },
      }
    },
    [fieldNotesFolderPath, launchPlanFolderPath],
  )
  await page.goto(`${papelizDesktopBuildOrigin}/`)
  // Opened once, so it is a recent vault; then the native side forgets it, and the vault closes.
  await page.getByRole('region', { name: 'Start' }).getByRole('button', { name: /^Open Vault/ }).click()
  await expect(page.getByRole('complementary', { name: 'Files' }).getByRole('button', { name: 'Field Notes', exact: true })).toBeVisible()
  await page.evaluate(
    ([fieldNotesPath, folderState]) => {
      const browserTestDesktopFolders = window.papelizBrowserTestDesktopFolders!
      browserTestDesktopFolders.desktopVaultFolderStatesByPath = { [fieldNotesPath]: folderState }
      if (folderState !== 'missing') return
      // Gone from the stand-in's disk too, in place: the stand-in holds these very lists.
      for (const desktopFilePath of Object.keys(browserTestDesktopFolders.desktopFileTextsByPath)) {
        if (desktopFilePath.startsWith(`${fieldNotesPath}\\`)) delete browserTestDesktopFolders.desktopFileTextsByPath[desktopFilePath]
      }
      const desktopFolderPaths = browserTestDesktopFolders.desktopFolderPaths!
      desktopFolderPaths.splice(desktopFolderPaths.indexOf(fieldNotesPath), 1)
    },
    [fieldNotesFolderPath, fieldNotesFolderState] as const,
  )
  await page.getByRole('complementary', { name: 'Files' }).getByRole('button', { name: 'Field Notes', exact: true }).click()
  await page.getByRole('menu', { name: 'Vaults' }).getByRole('menuitem', { name: 'All Vaults' }).click()
  await expect(page.getByRole('region', { name: 'Start' })).toBeVisible()
}

// The start card's right-hand panel, still named for Recent Vaults while a question shows in place of its list.
const recentVaultsPanel = (page: Page) => page.getByRole('region', { name: 'Recent Vaults' })
const fieldNotesRow = (page: Page) => page.getByRole('listitem').filter({ has: page.getByRole('button', { name: 'More for Field Notes' }) })
const readFolderPickRequests = (page: Page) => page.evaluate(() => window.papelizBrowserTestDesktopFolders?.desktopFolderPickRequests ?? [])
const queueFolderPickAnswers = (page: Page, desktopFolderPickAnswers: unknown[]) =>
  page.evaluate((queuedAnswers) => {
    window.papelizBrowserTestDesktopFolders!.desktopFolderPickAnswers = queuedAnswers as never
  }, desktopFolderPickAnswers)

test('a forgotten recent vault says Needs Access, asks about a different folder, and opens from its own', async ({ page }) => {
  await openDesktopBuildWithFieldNotesForgotten(page)
  await expect(fieldNotesRow(page)).toContainText('Needs Access')

  await queueFolderPickAnswers(page, [
    { desktopFolderPickAnswer: 'picked', pickedDesktopFolderPath: launchPlanFolderPath },
    { desktopFolderPickAnswer: 'picked', pickedDesktopFolderPath: fieldNotesFolderPath },
  ])
  await fieldNotesRow(page).getByRole('button', { name: /^Field Notes/ }).click()
  const differentFolderQuestion = recentVaultsPanel(page)
  await expect(differentFolderQuestion.getByRole('heading', { name: 'That’s a Different Folder' })).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  // The two names stand out as chips in place of their quotes.
  await expect(differentFolderQuestion).toContainText('You chose Launch Plan, not Field Notes.')
  await expect(differentFolderQuestion).toContainText(fieldNotesFolderPath)
  await expect(differentFolderQuestion).toContainText(launchPlanFolderPath)
  await expect(differentFolderQuestion.getByRole('button')).toHaveText(['Cancel', 'Open Launch Plan', 'Choose Again'])
  expect((await readFolderPickRequests(page)).at(-1)).toEqual({
    desktopFolderPickerTitle: 'Choose “Field Notes” Again to Open It',
    desktopFolderPickerStartingFolderPath: fieldNotesFolderPath,
  })

  // Choose Again: the window opens there again, and its own folder opens the vault.
  await differentFolderQuestion.getByRole('button', { name: 'Choose Again' }).click()
  await expect(page.getByRole('complementary', { name: 'Files' }).getByRole('button', { name: 'Field Notes', exact: true })).toBeVisible()
  expect(await readFolderPickRequests(page)).toHaveLength(3)
})

test('closing a forgotten vault’s folder window says nothing, and Needs Access stays', async ({ page }) => {
  await openDesktopBuildWithFieldNotesForgotten(page)
  await queueFolderPickAnswers(page, [{ desktopFolderPickAnswer: 'cancelled' }])
  await fieldNotesRow(page).getByRole('button', { name: /^Field Notes/ }).click()
  await expect.poll(async () => (await readFolderPickRequests(page)).length).toBe(2)
  await expect(page.getByRole('dialog')).toHaveCount(0)
  // No notice, as closing Open Vault's window would show.
  await expect(page.getByText('No folder is currently open, so there are no notes to show.')).toHaveCount(0)
  await expect(fieldNotesRow(page)).toContainText('Needs Access')
})

test('a folder inside Papeliz’s own folders can’t be a vault, at Open Vault too', async ({ page }) => {
  await openDesktopBuildWithFieldNotesForgotten(page)
  await queueFolderPickAnswers(page, [
    { desktopFolderPickAnswer: 'inside-papeliz-app-folders', refusedDesktopFolderPath: appFolderPath },
    { desktopFolderPickAnswer: 'picked', pickedDesktopFolderPath: launchPlanFolderPath },
  ])
  await page.getByRole('region', { name: 'Start' }).getByRole('button', { name: /^Open Vault/ }).click()
  const refusedFolderQuestion = recentVaultsPanel(page)
  await expect(refusedFolderQuestion.getByRole('heading', { name: 'This Folder Can’t Be a Vault' })).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(refusedFolderQuestion).toContainText('It’s inside the folder where Papeliz keeps its settings. Choose a folder outside it.')
  await expect(refusedFolderQuestion).toContainText(appFolderPath)
  await expect(refusedFolderQuestion.getByRole('button')).toHaveText(['Cancel', 'Choose Another Folder'])
  // Choose Another Folder opens the window again, and a folder outside them opens.
  await refusedFolderQuestion.getByRole('button', { name: 'Choose Another Folder' }).click()
  await expect(page.getByRole('complementary', { name: 'Files' }).getByRole('button', { name: 'Launch Plan', exact: true })).toBeVisible()
})

test('the vault switcher’s menu marks a forgotten vault Needs Access', async ({ page }) => {
  await openDesktopBuildWithFieldNotesForgotten(page)
  // Launch Plan opened from Open Vault, so Field Notes is the other recent vault in its menu.
  await queueFolderPickAnswers(page, [{ desktopFolderPickAnswer: 'picked', pickedDesktopFolderPath: launchPlanFolderPath }])
  await page.getByRole('region', { name: 'Start' }).getByRole('button', { name: /^Open Vault/ }).click()
  const launchPlanSwitcherButton = page.getByRole('complementary', { name: 'Files' }).getByRole('button', { name: 'Launch Plan', exact: true })
  await launchPlanSwitcherButton.click()
  await expect(page.getByRole('menu', { name: 'Vaults' }).getByRole('menuitemradio', { name: /^Field Notes/ })).toContainText('Needs Access')
})

test('a recent vault whose folder is gone says Missing, and its click says Folder Not Found in the panel', async ({ page }) => {
  await openDesktopBuildWithFieldNotesForgotten(page, 'missing')
  await expect(fieldNotesRow(page)).toContainText('Missing')
  await expect(fieldNotesRow(page)).not.toContainText('Needs Access')
  await fieldNotesRow(page).locator('[data-papeliz-vault-row-words]').getByText('Missing', { exact: true }).hover()
  await expect(page.locator('body > div[aria-hidden="true"]').filter({ hasText: 'This folder isn’t on the disk any more.' })).toBeVisible()

  await fieldNotesRow(page).getByRole('button', { name: /^Field Notes/ }).click()
  await expect(recentVaultsPanel(page).getByRole('heading', { name: 'Folder Not Found' })).toBeVisible()
  // No folder window: the folder isn't there to pick.
  expect(await readFolderPickRequests(page)).toHaveLength(1)
})
