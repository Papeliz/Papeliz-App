import { describePapelizFailureCodeMessage, describePapelizFailureMessage } from './papeliz-failure-code-words'
import { createPapelizBrowserVault, listPapelizBrowserVaults, openPapelizBrowserVault, pickFreePapelizBrowserVaultName } from './papeliz-browser-vaults'
import {
  findPapelizNewVaultFolderNameTaken,
  findPapelizNewVaultFreeFolderName,
  makeAndOpenNewPapelizFolderVault,
  openPapelizDesktopVaultFolderPath,
  openPapelizVaultFolderHandle,
  readPapelizNewVaultDefaultParentFolder,
  type PapelizExistingVaultOpenResult,
  type PapelizOpenVault,
  type PapelizOpenVaultRefusal,
  type PapelizOpenVaultResult,
} from './papeliz-open-vault'
import { reopenPapelizRecentVault, type PapelizStartScreenRecentVault } from './papeliz-recent-vaults'
import { readDesktopVaultFolderName, waitForPapelizDesktopPlatform } from './papeliz-remembered-vault-folders'
import { findPapelizLockedEndToEndVault, runPapelizOpenVaultStepOnceNoChangeRuns } from './papeliz-vault-encryption'
import type { PapelizSingleFileReadOnlyVaultAdapter } from './papeliz-single-file-read-only-vault-adapter'
import { PapelizVaultOperationError } from './papeliz-vault-adapter'
import { pickFreeVaultEntryName } from './papeliz-vault-relative-paths'

// Add to a Vault…, for a file opened on its own, read only. Each way ends with a vault open on the note, ready
// to edit, and says where edits go:
// - Edit It Where It Is: the file's folder becomes a vault, picked in the folder window (which opens there), and
//   edits save to the file itself. Papeliz for Windows reaches that folder only once it's picked.
// - Add a Copy to a Vault You Have: a copy goes in at the vault's top, under a free name. The original stays.
// - Copy It into a New Vault: a new vault named after the file's folder (in Papeliz for Windows) or the file,
//   in New Vault's place (Documents › Papeliz) or in this browser, with the copy as its first note.

export type PapelizSingleFileAddToVaultResult =
  | { singleFileAddToVaultOutcome: 'opened'; papelizOpenVault: PapelizOpenVault; vaultNoteRelativePath: string; addedToVaultWords: string }
  | PapelizOpenVaultRefusal

// The folder the file is in, by name, in Papeliz for Windows; null in a browser, which doesn't say.
export function readPapelizSingleFileFolderName(singleFileAdapter: PapelizSingleFileReadOnlyVaultAdapter): string | null {
  const { singleFileWholePath } = singleFileAdapter.singleFileSource
  if (singleFileWholePath === null) return null
  const singleFileFolderPath = singleFileWholePath.replace(/[\\/][^\\/]*$/, '')
  return singleFileFolderPath.length === 0 ? null : readDesktopVaultFolderName(singleFileFolderPath)
}

// Folders that hold everything (Downloads, Desktop, Documents, a drive's root): a copy is offered first there,
// rather than making the whole folder a vault.
export function isPapelizSingleFileFolderCatchAll(singleFileAdapter: PapelizSingleFileReadOnlyVaultAdapter): boolean {
  const { singleFileWholePath } = singleFileAdapter.singleFileSource
  if (singleFileWholePath === null) return false
  const singleFileFolderPath = singleFileWholePath.replace(/[\\/][^\\/]*$/, '')
  if (/^[A-Za-z]:\\?$/.test(singleFileFolderPath)) return true
  return ['downloads', 'desktop', 'documents'].includes(readDesktopVaultFolderName(singleFileFolderPath).toLowerCase())
}

// Edit It Where It Is can run where the file's folder can be picked: Papeliz for Windows, or a browser that gave a
// file handle and has a folder window.
export function canPapelizSingleFileBeEditedWhereItIs(singleFileAdapter: PapelizSingleFileReadOnlyVaultAdapter, isDesktopApp: boolean): boolean {
  const { singleFileSource } = singleFileAdapter
  if (isDesktopApp) return singleFileSource.singleFileWholePath !== null
  return singleFileSource.singleFileHandle !== undefined && typeof window !== 'undefined' && window.showDirectoryPicker !== undefined
}

function describeNotInPickedFolder(singleFileName: string): PapelizOpenVaultRefusal {
  return { openVaultOutcome: 'failed', openVaultFailureMessage: `That folder doesn’t hold “${singleFileName}”. Choose the folder it’s in.` }
}

// Edit It Where It Is opens the picked folder as every open does: it waits while a change of the vault's encryption runs
// in another tab or window, and an End-to-end folder isn't opened as plain, half-changed or not. It asks for an Unlock
// first, as Add a Copy does.
function finishFolderOpenedForEditWhereItIs(
  folderVaultOpenResult: PapelizExistingVaultOpenResult,
  singleFileName: string,
  vaultNoteRelativePath: string,
  addedToVaultWords: (papelizOpenVault: PapelizOpenVault) => string,
): PapelizSingleFileAddToVaultResult {
  if (folderVaultOpenResult.openVaultOutcome === 'needs-unlock') {
    const { papelizLockedEndToEndVault } = folderVaultOpenResult
    papelizLockedEndToEndVault.lockedStoredVaultAdapter.closeVaultAdapter?.()
    return {
      openVaultOutcome: 'failed',
      openVaultFailureMessage: `Couldn’t edit ${singleFileName} in “${papelizLockedEndToEndVault.papelizVaultDisplayName}”. Unlock it from Recent Vaults first, then try again.`,
    }
  }
  return finishOpenedVault(folderVaultOpenResult, vaultNoteRelativePath, addedToVaultWords)
}

function finishOpenedVault(vaultOpenResult: PapelizOpenVaultResult, vaultNoteRelativePath: string, addedToVaultWords: (papelizOpenVault: PapelizOpenVault) => string): PapelizSingleFileAddToVaultResult {
  if (vaultOpenResult.openVaultOutcome !== 'opened') return vaultOpenResult
  return { singleFileAddToVaultOutcome: 'opened', papelizOpenVault: vaultOpenResult.papelizOpenVault, vaultNoteRelativePath, addedToVaultWords: addedToVaultWords(vaultOpenResult.papelizOpenVault) }
}

// Edit It Where It Is. Must run from a click.
export async function editPapelizSingleFileWhereItIs(singleFileAdapter: PapelizSingleFileReadOnlyVaultAdapter): Promise<PapelizSingleFileAddToVaultResult> {
  const { singleFileName, singleFileWholePath, singleFileHandle } = singleFileAdapter.singleFileSource
  const describeEditedWhereItIs = (papelizOpenVault: PapelizOpenVault) => `“${papelizOpenVault.papelizVaultDisplayName}” is now a vault. Edits save to ${singleFileName}.`
  const papelizDesktopPlatform = await waitForPapelizDesktopPlatform()
  if (papelizDesktopPlatform !== null && singleFileWholePath !== null) {
    const singleFileFolderPath = singleFileWholePath.replace(/[\\/][^\\/]*$/, '')
    let desktopFolderPickAnswer: Awaited<ReturnType<typeof papelizDesktopPlatform.pickDesktopFolder>>
    try {
      desktopFolderPickAnswer = await papelizDesktopPlatform.pickDesktopFolder(`Choose the Folder That Holds “${singleFileName}”`, singleFileFolderPath)
    } catch (desktopFolderPickerError) {
      return { openVaultOutcome: 'failed', openVaultFailureMessage: describePapelizFailureMessage('Couldn’t open the folder', desktopFolderPickerError) }
    }
    if (desktopFolderPickAnswer.desktopFolderPickAnswer === 'cancelled') return { openVaultOutcome: 'cancelled' }
    if (desktopFolderPickAnswer.desktopFolderPickAnswer === 'inside-papeliz-app-folders') {
      return { openVaultOutcome: 'failed', openVaultFailureMessage: 'This folder can’t be a vault. It’s inside the folder where Papeliz keeps its settings.' }
    }
    const pickedFolderPrefix = `${desktopFolderPickAnswer.pickedDesktopFolderPath.replace(/[\\/]+$/, '')}\\`.replace(/\//g, '\\')
    const normalizedSingleFilePath = singleFileWholePath.replace(/\//g, '\\')
    if (!normalizedSingleFilePath.toLowerCase().startsWith(pickedFolderPrefix.toLowerCase())) return describeNotInPickedFolder(singleFileName)
    const vaultNoteRelativePath = normalizedSingleFilePath.slice(pickedFolderPrefix.length).replace(/\\/g, '/')
    return finishFolderOpenedForEditWhereItIs(
      await findPapelizLockedEndToEndVault(
        await openPapelizDesktopVaultFolderPath(desktopFolderPickAnswer.pickedDesktopFolderPath, papelizDesktopPlatform, { isDesktopVaultFolderJustPicked: true }),
      ),
      singleFileName,
      vaultNoteRelativePath,
      describeEditedWhereItIs,
    )
  }
  if (singleFileHandle === undefined || window.showDirectoryPicker === undefined) {
    return { openVaultOutcome: 'failed', openVaultFailureMessage: describePapelizFailureCodeMessage('Couldn’t open the folder', 'Not Supported Yet') }
  }
  let pickedVaultFolderHandle: FileSystemDirectoryHandle
  try {
    pickedVaultFolderHandle = await window.showDirectoryPicker({ id: 'papeliz-vault-folder', mode: 'readwrite', startIn: singleFileHandle })
  } catch (folderPickerError) {
    if (folderPickerError instanceof DOMException && folderPickerError.name === 'AbortError') return { openVaultOutcome: 'cancelled' }
    return { openVaultOutcome: 'failed', openVaultFailureMessage: describePapelizFailureMessage('Couldn’t open the folder', folderPickerError) }
  }
  const vaultEntryPathNames = await pickedVaultFolderHandle.resolve(singleFileHandle).catch(() => null)
  if (vaultEntryPathNames === null || vaultEntryPathNames.length === 0) return describeNotInPickedFolder(singleFileName)
  return finishFolderOpenedForEditWhereItIs(
    await findPapelizLockedEndToEndVault(await openPapelizVaultFolderHandle(pickedVaultFolderHandle)),
    singleFileName,
    vaultEntryPathNames.join('/'),
    describeEditedWhereItIs,
  )
}

// The copy's name in a folder of the vault: the note's own name, or the next free one ("meeting-notes 2.md").
async function pickFreeCopyName(papelizOpenVault: PapelizOpenVault, singleFileVaultNoteRelativePath: string): Promise<string> {
  const takenVaultEntryNames = new Set(
    (await papelizOpenVault.papelizVaultAdapter.listVaultTreeEntries())
      .map((vaultTreeEntry) => vaultTreeEntry.vaultEntryRelativePath)
      .filter((vaultEntryRelativePath) => !vaultEntryRelativePath.includes('/'))
      .map((vaultEntryName) => vaultEntryName.toLowerCase()),
  )
  const extensionDotIndex = singleFileVaultNoteRelativePath.lastIndexOf('.')
  const copyBaseName = extensionDotIndex > 0 ? singleFileVaultNoteRelativePath.slice(0, extensionDotIndex) : singleFileVaultNoteRelativePath
  const copyExtension = extensionDotIndex > 0 ? singleFileVaultNoteRelativePath.slice(extensionDotIndex) : ''
  return pickFreeVaultEntryName(copyBaseName, copyExtension, (candidateCopyName) => takenVaultEntryNames.has(candidateCopyName.toLowerCase()))
}

// Writes the copy into a vault that has just opened, under a free name at its top. It reads the vault's kind again first,
// and writes while no change of its encryption can start: a change that started since the vault was opened has made it
// End-to-end, and a plain copy written now would never be listed. Then it asks for the vault's Unlock, as an End-to-end
// vault found at the open does.
async function writeCopyIntoOpenedVault(
  singleFileAdapter: PapelizSingleFileReadOnlyVaultAdapter,
  vaultOpenResult: PapelizOpenVaultResult,
  addedToVaultWords: (papelizOpenVault: PapelizOpenVault) => string,
): Promise<PapelizSingleFileAddToVaultResult> {
  if (vaultOpenResult.openVaultOutcome !== 'opened') return vaultOpenResult
  const { papelizOpenVault } = vaultOpenResult
  try {
    const singleFileText = await singleFileAdapter.singleFileSource.readSingleFileText()
    const copyWriteOutcome = await runPapelizOpenVaultStepOnceNoChangeRuns(papelizOpenVault, async (vaultEncryptionStateNow) => {
      if (vaultEncryptionStateNow?.vaultEncryptionStateReadOutcome === 'failed') throw new PapelizVaultOperationError(vaultEncryptionStateNow.vaultEncryptionFailureCode)
      if (vaultEncryptionStateNow !== null && vaultEncryptionStateNow.papelizVaultEncryptionState.vaultEncryptionKind !== 'standard') return null
      const freeCopyVaultNoteRelativePath = await pickFreeCopyName(papelizOpenVault, singleFileAdapter.singleFileVaultNoteRelativePath)
      await papelizOpenVault.papelizVaultAdapter.createVaultNote(freeCopyVaultNoteRelativePath, singleFileText)
      return freeCopyVaultNoteRelativePath
    })
    if (copyWriteOutcome === null) {
      papelizOpenVault.papelizVaultAdapter.closeVaultAdapter?.()
      return describeEndToEndVaultUnlockNeededForCopy(papelizOpenVault.papelizVaultDisplayName)
    }
    return finishOpenedVault(vaultOpenResult, copyWriteOutcome, addedToVaultWords)
  } catch (copyWriteError) {
    papelizOpenVault.papelizVaultAdapter.closeVaultAdapter?.()
    return {
      openVaultOutcome: 'failed',
      openVaultFailureMessage: describePapelizFailureMessage(`Couldn’t copy “${singleFileAdapter.singleFileSource.singleFileName}”`, copyWriteError, {
        failedEntryName: singleFileAdapter.singleFileSource.singleFileName,
        failedEntryKind: 'note',
      }),
    }
  }
}

function describeEndToEndVaultUnlockNeededForCopy(papelizVaultDisplayName: string): PapelizOpenVaultRefusal {
  return { openVaultOutcome: 'failed', openVaultFailureMessage: `Couldn’t copy into “${papelizVaultDisplayName}”. Unlock it from Recent Vaults first, then try again.` }
}

// Add a Copy to a Vault You Have. A folder may ask for permission again, so run it from a click.
export async function copyPapelizSingleFileIntoRecentVault(
  singleFileAdapter: PapelizSingleFileReadOnlyVaultAdapter,
  recentVault: PapelizStartScreenRecentVault,
): Promise<PapelizSingleFileAddToVaultResult> {
  const recentVaultOpenResult = await reopenPapelizRecentVault(recentVault)
  if (recentVaultOpenResult.openVaultOutcome === 'needs-unlock') return describeEndToEndVaultUnlockNeededForCopy(recentVault.papelizVaultDisplayName)
  return writeCopyIntoOpenedVault(singleFileAdapter, recentVaultOpenResult, (papelizOpenVault) => `A copy is in ${papelizOpenVault.papelizVaultDisplayName}. The original file isn’t changed.`)
}

// The new vault's name: the file's folder's, in Papeliz for Windows; otherwise the file's own name without its extension.
export function suggestPapelizSingleFileNewVaultName(singleFileAdapter: PapelizSingleFileReadOnlyVaultAdapter): string {
  const singleFileFolderName = readPapelizSingleFileFolderName(singleFileAdapter)
  if (singleFileFolderName !== null && !isPapelizSingleFileFolderCatchAll(singleFileAdapter)) return singleFileFolderName
  return singleFileAdapter.singleFileSource.singleFileName.replace(/\.[^.]+$/, '') || 'Notes'
}

// Copy It into a New Vault: a folder vault in New Vault's place in Papeliz for Windows, a browser vault otherwise.
export async function copyPapelizSingleFileIntoNewVault(singleFileAdapter: PapelizSingleFileReadOnlyVaultAdapter): Promise<PapelizSingleFileAddToVaultResult> {
  const suggestedNewVaultName = suggestPapelizSingleFileNewVaultName(singleFileAdapter)
  const describeCopiedIntoNewVault = (papelizOpenVault: PapelizOpenVault) => `“${papelizOpenVault.papelizVaultDisplayName}” is a new vault with a copy of the file. The original file isn’t changed.`
  const papelizDesktopPlatform = await waitForPapelizDesktopPlatform()
  if (papelizDesktopPlatform !== null) {
    const newVaultParentFolder = await readPapelizNewVaultDefaultParentFolder()
    if (newVaultParentFolder === null) return { openVaultOutcome: 'failed', openVaultFailureMessage: describePapelizFailureCodeMessage(`Couldn’t make “${suggestedNewVaultName}”`, 'Folder Not Found') }
    const isNewVaultFolderNameTaken = (await findPapelizNewVaultFolderNameTaken(newVaultParentFolder, suggestedNewVaultName)) !== null
    const newVaultFolderName = isNewVaultFolderNameTaken ? await findPapelizNewVaultFreeFolderName(newVaultParentFolder, suggestedNewVaultName) : suggestedNewVaultName
    if (newVaultFolderName === null) return { openVaultOutcome: 'failed', openVaultFailureMessage: describePapelizFailureCodeMessage(`Couldn’t make “${suggestedNewVaultName}”`, 'Name Taken') }
    return writeCopyIntoOpenedVault(singleFileAdapter, await makeAndOpenNewPapelizFolderVault(newVaultParentFolder, newVaultFolderName, newVaultFolderName), describeCopiedIntoNewVault)
  }
  try {
    const newBrowserVaultName = pickFreePapelizBrowserVaultName(suggestedNewVaultName, await listPapelizBrowserVaults())
    const newBrowserVaultRecord = await createPapelizBrowserVault(newBrowserVaultName)
    return writeCopyIntoOpenedVault(singleFileAdapter, await openPapelizBrowserVault(newBrowserVaultRecord), describeCopiedIntoNewVault)
  } catch (newBrowserVaultError) {
    return {
      openVaultOutcome: 'failed',
      openVaultFailureMessage: describePapelizFailureMessage(`Couldn’t make “${suggestedNewVaultName}”`, newBrowserVaultError, { failedEntryName: suggestedNewVaultName, failedEntryKind: 'vault' }),
    }
  }
}
