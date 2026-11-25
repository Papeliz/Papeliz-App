import { expect, test, type Page } from '@playwright/test'

// Open File in Papeliz for Windows, on the desktop build with its native side stood in
// (papeliz-desktop-platform-browser-test-entry.ts):
// - A file opens on its own, read only, with its whole path in the status bar.
// - Add to a Vault… offers Edit It Where It Is first for a folder that isn't a catch-all; its folder window opens
//   there, and picking that folder makes it a vault, the note ready to edit.
// - A file inside a vault you have opens in that vault, ready to edit.

const papelizDesktopBuildOrigin = 'http://127.0.0.1:14253'
const gardenVaultFolderPath = 'C:\\Vaults\\Garden'
const launchFolderPath = 'D:\\Work\\Launch'
const meetingNotesFilePath = `${launchFolderPath}\\meeting-notes.md`

async function openDesktopBuild(page: Page) {
  test.skip(test.info().project.name !== 'msedge', 'The desktop build runs in Edge.')
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.addInitScript(
    ([gardenPath, launchPath, meetingNotesPath]) => {
      window.papelizBrowserTestDesktopFolders = {
        desktopFolderPathPicked: gardenPath,
        desktopFolderPaths: ['C:\\Vaults', gardenPath, 'D:\\Work', launchPath],
        desktopFileTextsByPath: {
          [`${gardenPath}\\Ideas.md`]: '# Ideas\n\nTurn the beds in March.\n',
          [meetingNotesPath]: '# Launch review\n\nWe walked through the launch build.\n',
        },
      }
    },
    [gardenVaultFolderPath, launchFolderPath, meetingNotesFilePath],
  )
  await page.goto(`${papelizDesktopBuildOrigin}/`)
}

const queueFilePickAnswers = (page: Page, desktopSingleFilePickAnswers: unknown[], desktopFolderPickAnswers: unknown[] = []) =>
  page.evaluate(
    ([singleFileAnswers, folderAnswers]) => {
      window.papelizBrowserTestDesktopFolders!.desktopSingleFilePickAnswers = singleFileAnswers as never
      window.papelizBrowserTestDesktopFolders!.desktopFolderPickAnswers = folderAnswers as never
    },
    [desktopSingleFilePickAnswers, desktopFolderPickAnswers],
  )

test('a file opens on its own with its whole path, and Edit It Where It Is makes its folder a vault', async ({ page }) => {
  await openDesktopBuild(page)
  await queueFilePickAnswers(
    page,
    [{ desktopSingleFilePickAnswer: 'picked', pickedDesktopSingleFilePath: meetingNotesFilePath }],
    [{ desktopFolderPickAnswer: 'picked', pickedDesktopFolderPath: launchFolderPath }],
  )
  await page.getByRole('region', { name: 'Start' }).getByRole('button', { name: /^Open File/ }).click()
  await expect(page.getByRole('region', { name: 'Read Only' })).toBeVisible()
  await expect(page.locator('footer')).toContainText(meetingNotesFilePath)

  await page.getByRole('region', { name: 'Read Only' }).getByRole('button', { name: 'Add to a Vault…' }).click()
  const addToVaultDialog = page.getByRole('dialog', { name: 'Add meeting-notes.md to a Vault' })
  const editWhereItIsChoice = addToVaultDialog.getByRole('radio', { name: /Edit It Where It Is/ })
  await expect(editWhereItIsChoice).toBeChecked()
  await expect(addToVaultDialog).toContainText('Its folder, Launch, becomes a vault. Edits save to this file.')
  await expect(addToVaultDialog).toContainText('A new vault named Launch, in Documents › Papeliz. The original stays as it is.')
  await addToVaultDialog.getByRole('button', { name: 'Continue' }).click()

  // Its folder is a vault now, open on the note, with nothing read only about it.
  await expect(page.getByRole('complementary', { name: 'Files' }).getByTitle('Switch Vault')).toHaveText('Launch')
  await expect(page.getByRole('region', { name: 'Read Only' })).toHaveCount(0)
  await expect(page.getByText(/is now a vault\. Edits save to meeting-notes\.md\./).first()).toBeVisible()
  const folderPickRequest = await page.evaluate(() => window.papelizBrowserTestDesktopFolders?.desktopFolderPickRequests?.at(-1))
  expect(folderPickRequest).toEqual({ desktopFolderPickerTitle: 'Choose the Folder That Holds “meeting-notes.md”', desktopFolderPickerStartingFolderPath: launchFolderPath })
})

test('a file inside a vault you have opens in that vault, ready to edit', async ({ page }) => {
  await openDesktopBuild(page)
  // Garden is a recent vault: opened once, then left for the start screen.
  await page.getByRole('region', { name: 'Start' }).getByRole('button', { name: /^Open Vault/ }).click()
  const vaultSwitcherButton = page.getByRole('complementary', { name: 'Files' }).getByTitle('Switch Vault')
  await expect(vaultSwitcherButton).toHaveText('Garden')
  await vaultSwitcherButton.click()
  await page.getByRole('menu', { name: 'Vaults' }).getByRole('menuitem', { name: 'All Vaults' }).click()

  await queueFilePickAnswers(page, [{ desktopSingleFilePickAnswer: 'picked', pickedDesktopSingleFilePath: `${gardenVaultFolderPath}\\Ideas.md` }])
  await page.getByRole('region', { name: 'Start' }).getByRole('button', { name: /^Open File/ }).click()
  await expect(vaultSwitcherButton).toHaveText('Garden')
  await expect(page.getByRole('region', { name: 'Read Only' })).toHaveCount(0)
  // Open on its note, in its tab, and saved to disk like any note of the vault.
  await expect(page.getByRole('button', { name: 'Close Ideas' })).toBeVisible()
  await expect(page.locator('footer')).toContainText('Ideas.md')
  await expect(page.locator('footer')).toContainText('Saved to disk')
})

test('a window Windows opened for a file (Open with) opens it on its own as it appears', async ({ page }) => {
  await openDesktopBuild(page)
  // Every load after this one comes with the file Windows opened the window for; the page takes it as its start screen appears.
  await page.addInitScript((meetingNotesPath) => {
    window.papelizBrowserTestDesktopFolders!.desktopWindowOpenedSingleFilePath = meetingNotesPath
  }, meetingNotesFilePath)
  await page.reload()
  await expect(page.getByRole('region', { name: 'Read Only' })).toBeVisible()
  await expect(page.locator('footer')).toContainText(meetingNotesFilePath)
})
