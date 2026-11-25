import { expect, test, type Page } from '@playwright/test'

// Papeliz for Windows, on the desktop build with its native side stood in (papeliz-desktop-platform-browser-test-entry.ts):
// - A recent vault whose folder the native side no longer remembers says Choose Again beside Folder Storage. Its
//   click opens the folder window at its folder, titled for it. Another folder picked is asked about: "That’s a
//   Different Folder", with Choose Again and Open <name>. Picking its own folder opens it.
// - A folder inside Papeliz's own folders is refused wherever it's picked: "This Folder Can’t Be a Vault".
// - The vault switcher's menu carries the same Choose Again mark.

const papelizDesktopBuildOrigin = 'http://127.0.0.1:14253'
const fieldNotesFolderPath = 'C:\\Vaults\\Field Notes'
const launchPlanFolderPath = 'C:\\Vaults\\Launch Plan'
const appFolderPath = 'C:\\Users\\Sam\\AppData\\Roaming\\com.papeliz.desktop\\Notes'

async function openDesktopBuildWithFieldNotesForgotten(page: Page) {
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
  await page.evaluate((fieldNotesPath) => {
    window.papelizBrowserTestDesktopFolders!.desktopVaultFolderStatesByPath = { [fieldNotesPath]: 'not-remembered' }
  }, fieldNotesFolderPath)
  await page.getByRole('complementary', { name: 'Files' }).getByRole('button', { name: 'Field Notes', exact: true }).click()
  await page.getByRole('menu', { name: 'Vaults' }).getByRole('menuitem', { name: 'All Vaults' }).click()
  await expect(page.getByRole('region', { name: 'Start' })).toBeVisible()
}

const fieldNotesRow = (page: Page) => page.getByRole('listitem').filter({ has: page.getByRole('button', { name: 'More for Field Notes' }) })
const readFolderPickRequests = (page: Page) => page.evaluate(() => window.papelizBrowserTestDesktopFolders?.desktopFolderPickRequests ?? [])
const queueFolderPickAnswers = (page: Page, desktopFolderPickAnswers: unknown[]) =>
  page.evaluate((queuedAnswers) => {
    window.papelizBrowserTestDesktopFolders!.desktopFolderPickAnswers = queuedAnswers as never
  }, desktopFolderPickAnswers)

test('a forgotten recent vault says Choose Again, asks about a different folder, and opens from its own', async ({ page }) => {
  await openDesktopBuildWithFieldNotesForgotten(page)
  await expect(fieldNotesRow(page)).toContainText('Choose Again')

  await queueFolderPickAnswers(page, [
    { desktopFolderPickAnswer: 'picked', pickedDesktopFolderPath: launchPlanFolderPath },
    { desktopFolderPickAnswer: 'picked', pickedDesktopFolderPath: fieldNotesFolderPath },
  ])
  await fieldNotesRow(page).getByRole('button', { name: /^Field Notes/ }).click()
  const differentFolderDialog = page.getByRole('dialog', { name: 'That’s a Different Folder' })
  await expect(differentFolderDialog).toContainText('You chose “Launch Plan”, not “Field Notes”.')
  await expect(differentFolderDialog).toContainText(fieldNotesFolderPath)
  await expect(differentFolderDialog).toContainText(launchPlanFolderPath)
  await expect(differentFolderDialog.getByRole('button')).toHaveText(['Cancel', 'Open Launch Plan', 'Choose Again'])
  expect((await readFolderPickRequests(page)).at(-1)).toEqual({
    desktopFolderPickerTitle: 'Choose “Field Notes” Again to Open It',
    desktopFolderPickerStartingFolderPath: fieldNotesFolderPath,
  })

  // Choose Again: the window opens there again, and its own folder opens the vault.
  await differentFolderDialog.getByRole('button', { name: 'Choose Again' }).click()
  await expect(page.getByRole('complementary', { name: 'Files' }).getByRole('button', { name: 'Field Notes', exact: true })).toBeVisible()
  expect(await readFolderPickRequests(page)).toHaveLength(3)
})

test('closing Choose Again’s folder window says nothing, and the mark stays', async ({ page }) => {
  await openDesktopBuildWithFieldNotesForgotten(page)
  await queueFolderPickAnswers(page, [{ desktopFolderPickAnswer: 'cancelled' }])
  await fieldNotesRow(page).getByRole('button', { name: /^Field Notes/ }).click()
  await expect.poll(async () => (await readFolderPickRequests(page)).length).toBe(2)
  await expect(page.getByRole('dialog')).toHaveCount(0)
  // No notice, as closing Open Vault's window would show.
  await expect(page.getByText('No folder is currently open, so there are no notes to show.')).toHaveCount(0)
  await expect(fieldNotesRow(page)).toContainText('Choose Again')
})

test('a folder inside Papeliz’s own folders can’t be a vault, at Open Vault too', async ({ page }) => {
  await openDesktopBuildWithFieldNotesForgotten(page)
  await queueFolderPickAnswers(page, [
    { desktopFolderPickAnswer: 'inside-papeliz-app-folders', refusedDesktopFolderPath: appFolderPath },
    { desktopFolderPickAnswer: 'picked', pickedDesktopFolderPath: launchPlanFolderPath },
  ])
  await page.getByRole('region', { name: 'Start' }).getByRole('button', { name: /^Open Vault/ }).click()
  const refusedFolderDialog = page.getByRole('dialog', { name: 'This Folder Can’t Be a Vault' })
  await expect(refusedFolderDialog).toContainText('It’s inside the folder where Papeliz keeps its settings. Choose a folder outside it.')
  await expect(refusedFolderDialog).toContainText(appFolderPath)
  await expect(refusedFolderDialog.getByRole('button')).toHaveText(['Cancel', 'Choose Another Folder'])
  // Choose Another Folder opens the window again, and a folder outside them opens.
  await refusedFolderDialog.getByRole('button', { name: 'Choose Another Folder' }).click()
  await expect(page.getByRole('complementary', { name: 'Files' }).getByRole('button', { name: 'Launch Plan', exact: true })).toBeVisible()
})

test('the vault switcher’s menu marks a forgotten vault Choose Again', async ({ page }) => {
  await openDesktopBuildWithFieldNotesForgotten(page)
  // Launch Plan opened from Open Vault, so Field Notes is the other recent vault in its menu.
  await queueFolderPickAnswers(page, [{ desktopFolderPickAnswer: 'picked', pickedDesktopFolderPath: launchPlanFolderPath }])
  await page.getByRole('region', { name: 'Start' }).getByRole('button', { name: /^Open Vault/ }).click()
  const launchPlanSwitcherButton = page.getByRole('complementary', { name: 'Files' }).getByRole('button', { name: 'Launch Plan', exact: true })
  await launchPlanSwitcherButton.click()
  await expect(page.getByRole('menu', { name: 'Vaults' }).getByRole('menuitemradio', { name: /^Field Notes/ })).toContainText('Choose Again')
})
