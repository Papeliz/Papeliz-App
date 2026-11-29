import { expect, test, type Page } from '@playwright/test'

// Open File on the web: one .md or .txt file, opened on its own, read only.
// - The window has no file list. The top bar says Papeliz / <file> with a File chip, the tab carries the
//   file's whole name and a lock, and the strip under it reads "Read only. To edit this file, add it to a
//   vault." with Add to a Vault…. The status bar says Read only.
// - Typing into it says it's read only, with Add to a Vault… in the notice.
// - Add to a Vault… › Copy It into a New Vault opens a new vault on a copy, ready to edit.
// - Open File's page on the start screen lists it under Recent Files, and opens it again.
// The browser's own file window can't be driven in a test, so it is stood in for by one that gives back a file
// written into this page's private storage.

async function standInForTheFileWindow(page: Page, singleFileName: string, singleFileText: string) {
  await page.addInitScript(
    ([pickedFileName, pickedFileText]) => {
      window.showOpenFilePicker = async () => {
        const privateStorageFolder = await navigator.storage.getDirectory()
        const pickedFilesFolder = await privateStorageFolder.getDirectoryHandle('files-picked-in-a-test', { create: true })
        const pickedFileHandle = await pickedFilesFolder.getFileHandle(pickedFileName, { create: true })
        if ((await pickedFileHandle.getFile()).size === 0) {
          const pickedFileWriter = await pickedFileHandle.createWritable()
          await pickedFileWriter.write(pickedFileText)
          await pickedFileWriter.close()
        }
        return [pickedFileHandle]
      }
    },
    [singleFileName, singleFileText],
  )
}

async function openFileFromTheStartScreen(page: Page) {
  await page.goto('/')
  const isBrowserStorageOn = await page.evaluate(() => navigator.storage.getDirectory().then(() => true, () => false))
  test.skip(!isBrowserStorageOn, 'This browser refuses its private storage (Playwright’s WebKit for Windows does), so the file window can’t be stood in for.')
  await page.getByRole('region', { name: 'Start' }).getByRole('button', { name: /^Open File/ }).click()
}

const meetingNotesText = '# Launch review\n\nWe walked through the launch build.\n'

test('a file opened on its own is read only, with the strip, the File chip and no file list', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await standInForTheFileWindow(page, 'meeting-notes.md', meetingNotesText)
  await openFileFromTheStartScreen(page)
  const readOnlyStrip = page.getByRole('region', { name: 'Read Only' })
  await expect(readOnlyStrip).toHaveText('Read only. To edit this file, add it to a vault.Add to a Vault…')
  await expect(page.getByRole('article', { name: 'MD View' }).getByRole('heading', { name: 'Launch review' })).toBeVisible()
  await expect(page.getByRole('complementary', { name: 'Files' })).toHaveCount(0)
  await expect(page.locator('header').getByRole('button', { name: /File List/ })).toHaveCount(0)
  await expect(page.locator('header')).toContainText('meeting-notes.md')
  await expect(page.locator('header').getByRole('button', { name: 'File', exact: true })).toBeVisible()
  await expect(page.locator('footer')).toContainText('meeting-notes.md')
  await expect(page.locator('footer')).toContainText('Read only')
  // The tab: the file's whole name, and its lock.
  await expect(page.getByRole('button', { name: 'meeting-notes.md is read only. Add it to a vault' })).toBeVisible()

  // Typing into it in MD Code changes nothing and says why, with Add to a Vault….
  await page.getByRole('button', { name: 'MD Code', exact: true }).click()
  await page.locator('.cm-content').click()
  await page.keyboard.type('x')
  await expect(page.getByText('This file is read only. Add it to a vault to edit it.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Add to a Vault…' }).first()).toBeVisible()
  await expect(page.locator('.cm-content')).toHaveText(/^# Launch review/)
  await expect(page.locator('.cm-content')).not.toContainText('x# Launch')
})

test('Add to a Vault… › Copy It into a New Vault opens a new vault on a copy, ready to edit, and Recent Files opens the file again', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await standInForTheFileWindow(page, 'meeting-notes.md', meetingNotesText)
  await openFileFromTheStartScreen(page)
  await page.getByRole('region', { name: 'Read Only' }).getByRole('button', { name: 'Add to a Vault…' }).click()
  const addToVaultDialog = page.getByRole('dialog', { name: 'Add meeting-notes.md to a Vault' })
  await expect(addToVaultDialog).toContainText('Then you can edit it. Pick where your edits go.')
  await expect(addToVaultDialog.getByRole('radio')).toHaveCount(3)
  await addToVaultDialog.getByRole('radio', { name: /Copy It into a New Vault/ }).check()
  await expect(addToVaultDialog).toContainText('A new vault named meeting-notes, in this browser. The original stays as it is.')
  await addToVaultDialog.getByRole('button', { name: 'Continue' }).click()

  // The new vault, on the copy: a file list, no strip, and the note can be changed.
  const vaultSwitcherButton = page.getByRole('complementary', { name: 'Files' }).getByTitle('Switch Vault')
  await expect(vaultSwitcherButton).toHaveText('meeting-notes')
  await expect(page.getByRole('region', { name: 'Read Only' })).toHaveCount(0)
  // The notice shows the vault's name in its soft highlight, without the quote marks.
  await expect(page.getByText(/is a new vault with a copy of the file. The original file isn’t changed./).first()).toBeVisible()
  await page.getByRole('button', { name: 'MD Code', exact: true }).click()
  await page.locator('.cm-content').click()
  await page.keyboard.press('Control+End')
  await page.keyboard.type('Shipped.')
  await expect(page.locator('.cm-content')).toContainText('Shipped.')

  // Back on the start screen, Recent Vaults lists vaults only; Open File shows its page, where Recent Files has the file,
  // and it opens read only again.
  await vaultSwitcherButton.click()
  await page.getByRole('menu', { name: 'Vaults' }).getByRole('menuitem', { name: 'All Vaults' }).click()
  await expect(page.getByRole('region', { name: 'Recent Vaults' }).getByText('Recent Files', { exact: true })).toHaveCount(0)
  await page.getByRole('region', { name: 'Start' }).getByRole('button', { name: /^Open File/ }).click()
  const openFilePanel = page.getByRole('region', { name: 'Open File' })
  await expect(openFilePanel.getByRole('heading', { name: 'Recent Files' })).toBeVisible()
  await openFilePanel.getByRole('button', { name: /^meeting-notes\.md File · Read Only/ }).click()
  await expect(page.getByRole('region', { name: 'Read Only' })).toBeVisible()
})

test('a .txt file opens on its own in MD Code, read only', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await standInForTheFileWindow(page, 'todo.txt', 'Buy seeds\nWater the beds\n')
  await openFileFromTheStartScreen(page)
  await expect(page.getByRole('region', { name: 'Read Only' })).toBeVisible()
  await expect(page.locator('.cm-content')).toContainText('Buy seeds')
  await expect(page.locator('footer')).toContainText('MD Code')
  await expect(page.locator('header')).toContainText('todo.txt')
})

test('on a file opened on its own the Assistant asks only: Plan and Write wait until the file is in a vault', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await standInForTheFileWindow(page, 'meeting-notes.md', meetingNotesText)
  await openFileFromTheStartScreen(page)
  await expect(page.getByRole('region', { name: 'Read Only' })).toBeVisible()
  const assistantModeSwitch = page.getByRole('radiogroup', { name: 'AI Assistant mode' })
  await expect(assistantModeSwitch.getByRole('radio', { name: 'Ask' })).toHaveAttribute('aria-checked', 'true')
  await expect(assistantModeSwitch.getByRole('radio', { name: 'Plan' })).toBeDisabled()
  await expect(assistantModeSwitch.getByRole('radio', { name: 'Write' })).toBeDisabled()
  await expect(page.getByText('Answers from this file and never changes it. Add this file to a vault to plan or write.')).toBeVisible()
})
