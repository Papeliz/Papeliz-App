import { expect, test, type Page } from '@playwright/test'

// While something opens, the start card's panel shows what, in place of its content: "Opening the File" for a single
// file (Open File, Recent Files, a window Windows opened for a file), "Opening the Vault" for a vault. While Open File's
// own window is open, nothing shows, as for the folder window.
// - The system's windows can't be answered in a test, so each is stood in for by one the test answers: on the web
//   a file or folder in the browser's private storage, in Papeliz for Windows the stood-in native side's answer.
// - To see the panel's wait while it shows, the test holds a read: a file's text, or a permission check.
// - Every wait that appears is also written down as it appears, for opens too quick to hold.

const papelizDesktopBuildOrigin = 'http://127.0.0.1:14253'
const meetingNotesFileName = 'meeting-notes.md'
const meetingNotesText = '# Launch review\n\nWe walked through the launch build.\n'
const testVaultFolderName = 'Field Notes'

type PapelizOpeningCoverTestWindow = Window & {
  papelizTestSeenCoverWords?: string[]
  papelizTestIsFileWindowOpen?: boolean
  papelizTestAnswerFileWindow?: () => void
  papelizTestHeldRead?: Promise<void>
  papelizTestLetHeldReadGoOn?: () => void
}

// Writes down the title of every wait the start card's panel shows for an opening, as it appears.
async function writeDownEveryCover(page: Page) {
  await page.addInitScript(() => {
    const coverTestWindow = window as PapelizOpeningCoverTestWindow
    coverTestWindow.papelizTestSeenCoverWords = []
    new MutationObserver((pageChanges) => {
      for (const pageChange of pageChanges) {
        for (const addedNode of pageChange.addedNodes) {
          if (!(addedNode instanceof Element)) continue
          const addedOpeningWaits = addedNode.matches('[data-papeliz-start-card-opening-wait]')
            ? [addedNode]
            : [...addedNode.querySelectorAll('[data-papeliz-start-card-opening-wait]')]
          for (const addedOpeningWait of addedOpeningWaits) {
            coverTestWindow.papelizTestSeenCoverWords!.push(addedOpeningWait.querySelector('h3')?.textContent ?? '')
          }
        }
      }
    }).observe(document, { childList: true, subtree: true })
  })
}

// While the test holds reads, a file's text and a handle's permission check wait until it lets them go on.
async function letTheTestHoldReads(page: Page) {
  await page.addInitScript(() => {
    const coverTestWindow = window as PapelizOpeningCoverTestWindow
    const readBlobText = Blob.prototype.text
    Blob.prototype.text = async function readBlobTextOnceLetGo(this: Blob) {
      await coverTestWindow.papelizTestHeldRead
      return readBlobText.call(this)
    }
    const checkHandlePermission = FileSystemHandle.prototype.queryPermission
    FileSystemHandle.prototype.queryPermission = async function checkHandlePermissionOnceLetGo(this: FileSystemHandle, ...permissionArguments) {
      await coverTestWindow.papelizTestHeldRead
      return checkHandlePermission.apply(this, permissionArguments)
    }
  })
}

const holdReads = (page: Page) =>
  page.evaluate(() => {
    const coverTestWindow = window as PapelizOpeningCoverTestWindow
    coverTestWindow.papelizTestHeldRead = new Promise((letGoOn) => {
      coverTestWindow.papelizTestLetHeldReadGoOn = () => {
        coverTestWindow.papelizTestHeldRead = undefined
        letGoOn()
      }
    })
  })

const letHeldReadsGoOn = (page: Page) => page.evaluate(() => (window as PapelizOpeningCoverTestWindow).papelizTestLetHeldReadGoOn?.())

// The opening waits seen so far.
const readSeenCoverWords = (page: Page) =>
  page.evaluate(() =>
    ((window as PapelizOpeningCoverTestWindow).papelizTestSeenCoverWords ?? []).filter((seenCoverWords) => seenCoverWords === 'Opening the File' || seenCoverWords === 'Opening the Vault'),
  )

const openingCover = (page: Page, openingCoverWords: string) => page.getByRole('status').filter({ hasText: openingCoverWords })

// Open File's window on the web: it stays open until the test answers, then gives back a file written into this
// page's private storage.
async function standInForTheFileWindow(page: Page) {
  await page.addInitScript(
    ([pickedFileName, pickedFileText]) => {
      const coverTestWindow = window as PapelizOpeningCoverTestWindow
      window.showOpenFilePicker = async () => {
        const pickedFilesFolder = await (await navigator.storage.getDirectory()).getDirectoryHandle('files-picked-in-a-test', { create: true })
        const pickedFileHandle = await pickedFilesFolder.getFileHandle(pickedFileName, { create: true })
        const pickedFileWriter = await pickedFileHandle.createWritable()
        await pickedFileWriter.write(pickedFileText)
        await pickedFileWriter.close()
        coverTestWindow.papelizTestIsFileWindowOpen = true
        await new Promise<void>((answerFileWindow) => {
          coverTestWindow.papelizTestAnswerFileWindow = answerFileWindow
        })
        coverTestWindow.papelizTestIsFileWindowOpen = false
        return [pickedFileHandle]
      }
    },
    [meetingNotesFileName, meetingNotesText],
  )
}

// Open Vault's folder window on the web: a folder in the browser's private storage holding one note.
async function standInForTheFolderWindow(page: Page) {
  await page.addInitScript((pickedFolderName) => {
    window.showDirectoryPicker = async () => {
      const testFolderVaultsHandle = await (await navigator.storage.getDirectory()).getDirectoryHandle('papeliz-test-folder-vaults', { create: true })
      const pickedFolderHandle = await testFolderVaultsHandle.getDirectoryHandle(pickedFolderName, { create: true })
      const inboxNoteWriter = await (await pickedFolderHandle.getFileHandle('Inbox.md', { create: true })).createWritable()
      await inboxNoteWriter.write('# Inbox\n\nSeeds to order.\n')
      await inboxNoteWriter.close()
      return pickedFolderHandle
    }
  }, testVaultFolderName)
}

async function openTheWebStartScreen(page: Page, browserName: string) {
  test.skip(browserName !== 'chromium', 'Only Chrome and Edge open files and folders from their own windows.')
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/')
  const isBrowserStorageOn = await page.evaluate(() => navigator.storage.getDirectory().then(() => true, () => false))
  test.skip(!isBrowserStorageOn, 'This browser refuses its private storage, so the file window can’t be stood in for.')
}

test('Open File: nothing in the panel while its window is open, then “Opening the File”, and Recent Files says the same', async ({ page, browserName }) => {
  await writeDownEveryCover(page)
  await letTheTestHoldReads(page)
  await standInForTheFileWindow(page)
  await openTheWebStartScreen(page, browserName)

  const startRegion = page.getByRole('region', { name: 'Start' })
  const openFileButton = startRegion.getByRole('button', { name: /^Open File/ })
  await openFileButton.click()
  await expect.poll(() => page.evaluate(() => (window as PapelizOpeningCoverTestWindow).papelizTestIsFileWindowOpen)).toBe(true)
  // The start screen is opening (its buttons wait), and with the file window open the panel shows no wait.
  await expect(openFileButton).toBeDisabled()
  await expect(page.getByRole('status').filter({ hasText: /^Opening the/ })).toHaveCount(0)
  expect(await readSeenCoverWords(page)).toEqual([])

  // The window answers; the file's text is held, so the wait stays while the file opens.
  await holdReads(page)
  await page.evaluate(() => (window as PapelizOpeningCoverTestWindow).papelizTestAnswerFileWindow?.())
  await expect(openingCover(page, 'Opening the File')).toBeVisible()
  await expect(openingCover(page, 'Opening the Vault')).toHaveCount(0)
  await letHeldReadsGoOn(page)
  await expect(page.getByRole('region', { name: 'Read Only' })).toBeVisible()
  expect(await readSeenCoverWords(page)).toEqual(['Opening the File'])

  // Recent Files on Open File's page: the same wait, and never the vault's. With a file opened before, Open File shows
  // its page rather than the file window.
  await page.goto('/')
  await page.getByRole('region', { name: 'Start' }).getByRole('button', { name: /^Open File/ }).click()
  const recentFileRow = page.getByRole('region', { name: 'Open File' }).getByRole('button', { name: /^meeting-notes\.md File · Read Only/ })
  await expect(recentFileRow).toBeVisible()
  await holdReads(page)
  await recentFileRow.click()
  await expect(openingCover(page, 'Opening the File')).toBeVisible()
  await expect(openingCover(page, 'Opening the Vault')).toHaveCount(0)
  await letHeldReadsGoOn(page)
  await expect(page.getByRole('region', { name: 'Read Only' })).toBeVisible()
  expect(await readSeenCoverWords(page)).toEqual(['Opening the File'])
})

test('Open Vault and Recent Vaults: the panel says “Opening the Vault”', async ({ page, browserName }) => {
  await writeDownEveryCover(page)
  await letTheTestHoldReads(page)
  await standInForTheFolderWindow(page)
  await openTheWebStartScreen(page, browserName)

  await page.getByRole('region', { name: 'Start' }).getByRole('button', { name: /^Open Vault/ }).click()
  const vaultSwitcherButton = page.getByRole('complementary', { name: 'Files' }).getByTitle('Switch Vault')
  await expect(vaultSwitcherButton).toHaveText(testVaultFolderName, { timeout: 20_000 })
  expect(await readSeenCoverWords(page)).not.toContain('Opening the File')

  // Back on the start screen, its row opens it again, with the vault's wait in the panel, held at its permission check.
  await vaultSwitcherButton.click()
  await page.getByRole('menu', { name: 'Vaults' }).getByRole('menuitem', { name: 'All Vaults' }).click()
  const recentVaultRow = page.getByRole('region', { name: 'Recent Vaults' }).getByRole('button', { name: new RegExp(`^${testVaultFolderName}`) }).first()
  await expect(recentVaultRow).toBeVisible()
  await holdReads(page)
  await recentVaultRow.click()
  await expect(openingCover(page, 'Opening the Vault')).toBeVisible()
  await expect(openingCover(page, 'Opening the File')).toHaveCount(0)
  await letHeldReadsGoOn(page)
  await expect(vaultSwitcherButton).toHaveText(testVaultFolderName)
  const seenCoverWords = await readSeenCoverWords(page)
  expect(seenCoverWords).toContain('Opening the Vault')
  expect(seenCoverWords).not.toContain('Opening the File')
})

// Papeliz for Windows, on the desktop build with its native side stood in (papeliz-desktop-platform-browser-test-entry.ts).
const launchFolderPath = 'D:\\Work\\Launch'
const meetingNotesFilePath = `${launchFolderPath}\\${meetingNotesFileName}`

async function openTheDesktopBuild(page: Page) {
  test.skip(test.info().project.name !== 'msedge', 'The desktop build runs in Edge.')
  await page.setViewportSize({ width: 1280, height: 800 })
  await writeDownEveryCover(page)
  await page.addInitScript(
    ([launchPath, meetingNotesPath, meetingNotesFileText]) => {
      window.papelizBrowserTestDesktopFolders = {
        desktopFolderPathPicked: launchPath,
        desktopFolderPaths: ['D:\\Work', launchPath],
        desktopFileTextsByPath: { [meetingNotesPath]: meetingNotesFileText },
      }
    },
    [launchFolderPath, meetingNotesFilePath, meetingNotesText],
  )
  await page.goto(`${papelizDesktopBuildOrigin}/`)
}

test('Papeliz for Windows, Open File: nothing in the panel while Windows’ file window is open, then “Opening the File”', async ({ page }) => {
  await openTheDesktopBuild(page)
  // Windows' file window stays open until the test answers it.
  await page.evaluate((meetingNotesPath) => {
    const coverTestWindow = window as PapelizOpeningCoverTestWindow
    window.papelizBrowserTestDesktopFolders!.desktopSingleFilePickAnswers = [
      new Promise((answerFileWindow) => {
        coverTestWindow.papelizTestAnswerFileWindow = () => answerFileWindow({ desktopSingleFilePickAnswer: 'picked', pickedDesktopSingleFilePath: meetingNotesPath })
      }),
    ] as never
  }, meetingNotesFilePath)

  const openFileButton = page.getByRole('region', { name: 'Start' }).getByRole('button', { name: /^Open File/ })
  await openFileButton.click()
  await expect(openFileButton).toBeDisabled()
  await expect(page.getByRole('status').filter({ hasText: /^Opening the/ })).toHaveCount(0)
  expect(await readSeenCoverWords(page)).toEqual([])

  await page.evaluate(() => (window as PapelizOpeningCoverTestWindow).papelizTestAnswerFileWindow?.())
  await expect(page.getByRole('region', { name: 'Read Only' })).toBeVisible()
  await expect(page.locator('footer')).toContainText(meetingNotesFilePath)
  expect(await readSeenCoverWords(page)).toEqual(['Opening the File'])
})

test('Papeliz for Windows, a window Windows opened for a file (Open with): the panel says “Opening the File”', async ({ page }) => {
  await openTheDesktopBuild(page)
  // Every load after this one comes with the file Windows opened the window for.
  await page.addInitScript((meetingNotesPath) => {
    window.papelizBrowserTestDesktopFolders!.desktopWindowOpenedSingleFilePath = meetingNotesPath
  }, meetingNotesFilePath)
  await page.reload()
  await expect(page.getByRole('region', { name: 'Read Only' })).toBeVisible()
  await expect(page.locator('footer')).toContainText(meetingNotesFilePath)
  expect(await readSeenCoverWords(page)).toEqual(['Opening the File'])
})
