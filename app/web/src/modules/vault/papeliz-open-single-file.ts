import {
  deletePapelizBrowserDatabaseRecord,
  isPapelizBrowserDatabaseAvailable,
  papelizRecentSingleFilesStoreName,
  putPapelizBrowserDatabaseRecord,
  readAllPapelizBrowserDatabaseRecords,
} from '../browser-database/papeliz-browser-database'
import { describePapelizFailureCodeMessage, describePapelizFailureMessage } from './papeliz-failure-code-words'
import { papelizFolderWindowShortestHumanCancelMilliseconds, type PapelizOpenVault, type PapelizOpenVaultRefusal } from './papeliz-open-vault'
import { isPapelizRecentDesktopFolderVault, listPapelizRecentVaults, type PapelizStartScreenRecentVault } from './papeliz-recent-vaults'
import { isSameDesktopVaultFolderPath, readDesktopVaultFolderName, waitForPapelizDesktopPlatform } from './papeliz-remembered-vault-folders'
import { isPapelizSingleFileName, PapelizSingleFileReadOnlyVaultAdapter, papelizSingleFileExtensions, type PapelizSingleFileSource } from './papeliz-single-file-read-only-vault-adapter'
import { papelizVaultTextFileOpenByteLimit } from './papeliz-vault-text-files'

// Open File: one .md, .markdown or .txt file, shown on its own, read only (papeliz-single-file-read-only-vault-adapter.ts).
// - In a browser, its file window gives a file handle, which Recent Files keeps; a browser without one (Firefox,
//   Safari) gives the file's text once, and keeps nothing. Reading needs no permission until a later visit,
//   when Recent Files asks for it again, from its click.
// - In Papeliz for Windows, Windows' file window gives a path, which the native side lets the app read, alone,
//   now and at later starts (papeliz_desktop_single_files.rs).
// - A file inside a vault you have opens in that vault instead, ready to edit (findPapelizRecentVaultHoldingSingleFile).

export const papelizOpenFileDesktopFilePickerTitle = 'Open File'
// How many files Recent Files keeps in a browser, newest first.
const papelizRecentSingleFilesMost = 20

export type PapelizRecentSingleFile = {
  papelizSingleFileId: string
  singleFileName: string
  singleFileLastOpenedAt: number
} & ({ recentSingleFileKind: 'browser-file-handle'; singleFileHandle: FileSystemFileHandle } | { recentSingleFileKind: 'desktop-file-path'; desktopSingleFilePath: string })

// A file picked or reopened, read once already, before it opens: read only on its own, or in a vault that holds it.
export interface PapelizPickedSingleFile {
  singleFileSource: PapelizSingleFileSource
  // Its row in Recent Files; null when the browser gave no file handle to keep.
  recentSingleFile: PapelizRecentSingleFile | null
}

export type PapelizSingleFilePickResult = { singleFilePickOutcome: 'picked'; pickedSingleFile: PapelizPickedSingleFile } | PapelizOpenVaultRefusal

// Recent Files, newest first: file handles in a browser, paths in Papeliz for Windows.
export async function listPapelizRecentSingleFiles(): Promise<PapelizRecentSingleFile[]> {
  if (!isPapelizBrowserDatabaseAvailable()) return []
  const papelizDesktopPlatform = await waitForPapelizDesktopPlatform()
  const recentSingleFileKindHere = papelizDesktopPlatform === null ? 'browser-file-handle' : 'desktop-file-path'
  const recentSingleFiles = await readAllPapelizBrowserDatabaseRecords<PapelizRecentSingleFile>(papelizRecentSingleFilesStoreName).catch((): PapelizRecentSingleFile[] => [])
  return recentSingleFiles
    .filter((recentSingleFile) => recentSingleFile.recentSingleFileKind === recentSingleFileKindHere)
    .sort((firstRecentSingleFile, secondRecentSingleFile) => secondRecentSingleFile.singleFileLastOpenedAt - firstRecentSingleFile.singleFileLastOpenedAt)
}

// The same file again keeps its row, opened now; another one gets a row, and the oldest beyond 20 go.
async function rememberPapelizRecentSingleFile(
  openedSingleFile: { recentSingleFileKind: 'browser-file-handle'; singleFileHandle: FileSystemFileHandle } | { recentSingleFileKind: 'desktop-file-path'; desktopSingleFilePath: string },
  singleFileName: string,
): Promise<PapelizRecentSingleFile> {
  const recentSingleFiles = await listPapelizRecentSingleFiles()
  let sameRecentSingleFile: PapelizRecentSingleFile | undefined
  for (const recentSingleFile of recentSingleFiles) {
    const isSameSingleFile =
      openedSingleFile.recentSingleFileKind === 'desktop-file-path'
        ? recentSingleFile.recentSingleFileKind === 'desktop-file-path' && isSameDesktopVaultFolderPath(recentSingleFile.desktopSingleFilePath, openedSingleFile.desktopSingleFilePath)
        : recentSingleFile.recentSingleFileKind === 'browser-file-handle' && (await recentSingleFile.singleFileHandle.isSameEntry(openedSingleFile.singleFileHandle).catch(() => false))
    if (isSameSingleFile) {
      sameRecentSingleFile = recentSingleFile
      break
    }
  }
  const rememberedSingleFile: PapelizRecentSingleFile = {
    ...openedSingleFile,
    papelizSingleFileId: sameRecentSingleFile?.papelizSingleFileId ?? crypto.randomUUID(),
    singleFileName,
    singleFileLastOpenedAt: Date.now(),
  }
  if (isPapelizBrowserDatabaseAvailable()) {
    await putPapelizBrowserDatabaseRecord(papelizRecentSingleFilesStoreName, rememberedSingleFile).catch(() => undefined)
    const oldRecentSingleFiles = recentSingleFiles.filter((recentSingleFile) => recentSingleFile.papelizSingleFileId !== rememberedSingleFile.papelizSingleFileId).slice(papelizRecentSingleFilesMost - 1)
    for (const oldRecentSingleFile of oldRecentSingleFiles) {
      await deletePapelizBrowserDatabaseRecord(papelizRecentSingleFilesStoreName, oldRecentSingleFile.papelizSingleFileId).catch(() => undefined)
    }
  }
  return rememberedSingleFile
}

// A file read whole, once, to say early when it can't be read or is too big for a text file.
function describeSingleFileOpenFailure(singleFileName: string, singleFileReadError: unknown): PapelizOpenVaultRefusal {
  return { openVaultOutcome: 'failed', openVaultFailureMessage: describePapelizFailureMessage(`Couldn’t open “${singleFileName}”`, singleFileReadError, { failedEntryName: singleFileName, failedEntryKind: 'note' }) }
}

function describeSingleFileTooBigFailure(singleFileName: string): PapelizOpenVaultRefusal {
  return { openVaultOutcome: 'failed', openVaultFailureMessage: describePapelizFailureCodeMessage(`Couldn’t open “${singleFileName}”`, 'Text File Over 5 MB') }
}

// A browser's file handle, as a source read again each time.
async function readBrowserSingleFileHandle(singleFileHandle: FileSystemFileHandle): Promise<PapelizSingleFilePickResult> {
  try {
    const singleFile = await singleFileHandle.getFile()
    if (singleFile.size > papelizVaultTextFileOpenByteLimit) return describeSingleFileTooBigFailure(singleFileHandle.name)
    const recentSingleFile = await rememberPapelizRecentSingleFile({ recentSingleFileKind: 'browser-file-handle', singleFileHandle }, singleFileHandle.name)
    return {
      singleFilePickOutcome: 'picked',
      pickedSingleFile: {
        singleFileSource: { singleFileName: singleFileHandle.name, singleFileWholePath: null, readSingleFileText: async () => (await singleFileHandle.getFile()).text(), singleFileHandle },
        recentSingleFile,
      },
    }
  } catch (singleFileReadError) {
    return describeSingleFileOpenFailure(singleFileHandle.name, singleFileReadError)
  }
}

// A path in Papeliz for Windows, as a source read again each time.
async function readDesktopSingleFilePath(desktopSingleFilePath: string): Promise<PapelizSingleFilePickResult> {
  const papelizDesktopPlatform = await waitForPapelizDesktopPlatform()
  const singleFileName = readDesktopVaultFolderName(desktopSingleFilePath)
  if (papelizDesktopPlatform === null) return { openVaultOutcome: 'failed', openVaultFailureMessage: describePapelizFailureCodeMessage(`Couldn’t open “${singleFileName}”`, 'Not Supported Yet') }
  const { desktopFileSystem } = papelizDesktopPlatform
  const readSingleFileEntry = () =>
    papelizDesktopPlatform.readDesktopSingleFileEntry !== undefined
      ? papelizDesktopPlatform.readDesktopSingleFileEntry(desktopSingleFilePath)
      : desktopFileSystem.readDesktopEntry(desktopSingleFilePath)
  const readSingleFileText = () =>
    papelizDesktopPlatform.readDesktopSingleFileText !== undefined
      ? papelizDesktopPlatform.readDesktopSingleFileText(desktopSingleFilePath)
      : desktopFileSystem.readDesktopFileText(desktopSingleFilePath)
  try {
    const desktopSingleFileEntry = await readSingleFileEntry()
    if (desktopSingleFileEntry === null || desktopSingleFileEntry.isDesktopEntryFolder) {
      return { openVaultOutcome: 'failed', openVaultFailureMessage: describePapelizFailureCodeMessage(`Couldn’t open “${singleFileName}”`, 'File Not Found') }
    }
    if ((desktopSingleFileEntry.desktopFileByteCount ?? 0) > papelizVaultTextFileOpenByteLimit) return describeSingleFileTooBigFailure(singleFileName)
    await readSingleFileText()
  } catch (singleFileReadError) {
    return describeSingleFileOpenFailure(singleFileName, singleFileReadError)
  }
  const recentSingleFile = await rememberPapelizRecentSingleFile({ recentSingleFileKind: 'desktop-file-path', desktopSingleFilePath }, singleFileName)
  return {
    singleFilePickOutcome: 'picked',
    pickedSingleFile: {
      singleFileSource: { singleFileName, singleFileWholePath: desktopSingleFilePath, readSingleFileText },
      recentSingleFile,
    },
  }
}

// A browser without a file window of its own (Firefox, Safari): a file input, read once. Nothing is kept.
function pickBrowserSingleFileFromInput(): Promise<PapelizSingleFilePickResult> {
  return new Promise((resolveSingleFilePick) => {
    const singleFileInput = document.createElement('input')
    singleFileInput.type = 'file'
    singleFileInput.accept = papelizSingleFileExtensions.join(',')
    singleFileInput.addEventListener('cancel', () => resolveSingleFilePick({ openVaultOutcome: 'cancelled' }))
    singleFileInput.addEventListener('change', () => {
      const pickedFile = singleFileInput.files?.[0]
      if (pickedFile === undefined) {
        resolveSingleFilePick({ openVaultOutcome: 'cancelled' })
        return
      }
      if (pickedFile.size > papelizVaultTextFileOpenByteLimit) {
        resolveSingleFilePick(describeSingleFileTooBigFailure(pickedFile.name))
        return
      }
      void pickedFile.text().then(
        (pickedFileText) =>
          resolveSingleFilePick({
            singleFilePickOutcome: 'picked',
            pickedSingleFile: { singleFileSource: { singleFileName: pickedFile.name, singleFileWholePath: null, readSingleFileText: async () => pickedFileText }, recentSingleFile: null },
          }),
        (singleFileReadError: unknown) => resolveSingleFilePick(describeSingleFileOpenFailure(pickedFile.name, singleFileReadError)),
      )
    })
    singleFileInput.click()
  })
}

// Open File's window: Windows' own in Papeliz for Windows, the browser's otherwise. Must run from a click.
export async function pickPapelizSingleFile(): Promise<PapelizSingleFilePickResult> {
  const papelizDesktopPlatform = await waitForPapelizDesktopPlatform()
  if (papelizDesktopPlatform !== null) {
    let desktopSingleFilePickAnswer: Awaited<ReturnType<typeof papelizDesktopPlatform.pickDesktopSingleFile>>
    try {
      desktopSingleFilePickAnswer = await papelizDesktopPlatform.pickDesktopSingleFile(papelizOpenFileDesktopFilePickerTitle)
    } catch (desktopFilePickerError) {
      return { openVaultOutcome: 'failed', openVaultFailureMessage: describePapelizFailureMessage('Couldn’t open the file', desktopFilePickerError) }
    }
    if (desktopSingleFilePickAnswer.desktopSingleFilePickAnswer === 'cancelled') return { openVaultOutcome: 'cancelled' }
    if (desktopSingleFilePickAnswer.desktopSingleFilePickAnswer === 'inside-papeliz-app-folders') {
      return {
        openVaultOutcome: 'failed',
        openVaultFailureMessage: `Couldn’t open “${readDesktopVaultFolderName(desktopSingleFilePickAnswer.refusedDesktopSingleFilePath)}”. It’s inside the folder where Papeliz keeps its settings.`,
      }
    }
    if (desktopSingleFilePickAnswer.desktopSingleFilePickAnswer === 'unsupported-file-type') {
      return {
        openVaultOutcome: 'failed',
        openVaultFailureMessage: `Couldn’t open “${readDesktopVaultFolderName(desktopSingleFilePickAnswer.refusedDesktopSingleFilePath)}”. Papeliz opens .md, .markdown and .txt files on their own.`,
      }
    }
    return readDesktopSingleFilePath(desktopSingleFilePickAnswer.pickedDesktopSingleFilePath)
  }
  if (window.showOpenFilePicker === undefined) return pickBrowserSingleFileFromInput()
  const fileWindowOpenedAt = performance.now()
  let pickedSingleFileHandles: FileSystemFileHandle[]
  try {
    pickedSingleFileHandles = await window.showOpenFilePicker({
      id: 'papeliz-single-file',
      types: [{ description: 'Markdown or Text', accept: { 'text/markdown': ['.md', '.markdown'], 'text/plain': ['.txt'] } }],
      multiple: false,
    })
  } catch (filePickerError) {
    if (filePickerError instanceof DOMException && filePickerError.name === 'AbortError') {
      return performance.now() - fileWindowOpenedAt < papelizFolderWindowShortestHumanCancelMilliseconds ? { openVaultOutcome: 'chooser-unavailable' } : { openVaultOutcome: 'cancelled' }
    }
    if (filePickerError instanceof DOMException && filePickerError.name === 'SecurityError') return { openVaultOutcome: 'chooser-unavailable' }
    return { openVaultOutcome: 'failed', openVaultFailureMessage: describePapelizFailureCodeMessage('Couldn’t open the file', 'Unknown Error') }
  }
  const pickedSingleFileHandle = pickedSingleFileHandles[0]
  if (pickedSingleFileHandle === undefined) return { openVaultOutcome: 'cancelled' }
  if (!isPapelizSingleFileName(pickedSingleFileHandle.name)) {
    return { openVaultOutcome: 'failed', openVaultFailureMessage: `Couldn’t open “${pickedSingleFileHandle.name}”. Papeliz opens .md, .markdown and .txt files on their own.` }
  }
  return readBrowserSingleFileHandle(pickedSingleFileHandle)
}

// Papeliz for Windows: the file Windows opened this window for (Open with), read and remembered as a picked one;
// null when there is none.
export async function takePapelizDesktopWindowOpenedSingleFile(): Promise<PapelizSingleFilePickResult | null> {
  const papelizDesktopPlatform = await waitForPapelizDesktopPlatform()
  if (papelizDesktopPlatform === null) return null
  const windowOpenedSingleFilePath = await papelizDesktopPlatform.takeDesktopWindowOpenedSingleFilePath().catch(() => null)
  return windowOpenedSingleFilePath === null ? null : readDesktopSingleFilePath(windowOpenedSingleFilePath)
}

// A Recent Files row again. In a browser it may ask to read the file again, so run it from a click.
export async function reopenPapelizRecentSingleFile(recentSingleFile: PapelizRecentSingleFile): Promise<PapelizSingleFilePickResult> {
  if (recentSingleFile.recentSingleFileKind === 'desktop-file-path') return readDesktopSingleFilePath(recentSingleFile.desktopSingleFilePath)
  const { singleFileHandle } = recentSingleFile
  try {
    const singleFileReadPermission =
      (await singleFileHandle.queryPermission({ mode: 'read' })) === 'granted' ? 'granted' : await singleFileHandle.requestPermission({ mode: 'read' })
    if (singleFileReadPermission !== 'granted') return { openVaultOutcome: 'cancelled' }
  } catch (singleFilePermissionError) {
    return describeSingleFileOpenFailure(recentSingleFile.singleFileName, singleFilePermissionError)
  }
  return readBrowserSingleFileHandle(singleFileHandle)
}

// A file inside a vault you have, with its path in that vault: that vault opens instead, ready to edit. A
// browser asks each remembered folder whether the file is inside it; Papeliz for Windows compares paths.
export async function findPapelizRecentVaultHoldingSingleFile(
  pickedSingleFile: PapelizPickedSingleFile,
): Promise<{ recentVault: PapelizStartScreenRecentVault; vaultEntryRelativePath: string } | null> {
  const { recentSingleFile } = pickedSingleFile
  if (recentSingleFile === null) return null
  const recentVaults = await listPapelizRecentVaults(false).catch((): PapelizStartScreenRecentVault[] => [])
  for (const recentVault of recentVaults) {
    if (recentSingleFile.recentSingleFileKind === 'desktop-file-path' && isPapelizRecentDesktopFolderVault(recentVault)) {
      const desktopVaultFolderPrefix = `${recentVault.desktopVaultFolderPath.replace(/[\\/]+$/, '')}\\`
      const normalizedSingleFilePath = recentSingleFile.desktopSingleFilePath.replace(/\//g, '\\')
      if (normalizedSingleFilePath.toLowerCase().startsWith(desktopVaultFolderPrefix.replace(/\//g, '\\').toLowerCase())) {
        return { recentVault, vaultEntryRelativePath: normalizedSingleFilePath.slice(desktopVaultFolderPrefix.length).replace(/\\/g, '/') }
      }
    }
    if (recentSingleFile.recentSingleFileKind === 'browser-file-handle' && recentVault.papelizRecentVaultKind === 'folder-on-disk') {
      const vaultEntryPathNames = await recentVault.papelizVaultFolderHandle.resolve(recentSingleFile.singleFileHandle).catch(() => null)
      if (vaultEntryPathNames !== null && vaultEntryPathNames.length > 0) return { recentVault, vaultEntryRelativePath: vaultEntryPathNames.join('/') }
    }
  }
  return null
}

// The file, opened on its own, read only: a vault of that one note, named after the file, and the note's
// name in it.
export function openPapelizSingleFileReadOnly(pickedSingleFile: PapelizPickedSingleFile): { papelizOpenVault: PapelizOpenVault; singleFileVaultNoteRelativePath: string } {
  const singleFileReadOnlyVaultAdapter = new PapelizSingleFileReadOnlyVaultAdapter(pickedSingleFile.singleFileSource)
  return {
    papelizOpenVault: {
      papelizVaultId: `single-file-${pickedSingleFile.recentSingleFile?.papelizSingleFileId ?? crypto.randomUUID()}`,
      papelizVaultDisplayName: pickedSingleFile.singleFileSource.singleFileName,
      papelizVaultAdapter: singleFileReadOnlyVaultAdapter,
    },
    singleFileVaultNoteRelativePath: singleFileReadOnlyVaultAdapter.singleFileVaultNoteRelativePath,
  }
}
