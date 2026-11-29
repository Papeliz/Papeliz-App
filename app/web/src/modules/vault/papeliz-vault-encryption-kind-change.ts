import { deleteAllPapelizNoteRecoveryDraftsForVault } from '../workspace/papeliz-note-recovery-drafts'
import { PapelizEndToEndEncryptingVaultAdapter } from './papeliz-end-to-end-vault-adapter'
import { PapelizVaultOperationError, type PapelizVaultAdapter } from './papeliz-vault-adapter'
import type {
  PapelizVaultChangeToEndToEndRequest,
  PapelizVaultChangeToStandardRequest,
  PapelizVaultEncryptionFailureCode,
  PapelizVaultEncryptionKindChangeProgressListener,
  PapelizVaultEncryptionKindChangeResult,
  PapelizVaultPassphraseChangeRequest,
  PapelizVaultPassphraseChangeResult,
} from './papeliz-vault-encryption'
import {
  forgetRememberedPapelizVaultEncryptionKey,
  readPapelizRecentVaultEncryptionKindRecords,
  recordPapelizRecentVaultEncryptionKind,
} from './papeliz-vault-encryption-device-store'
import { papelizEncryptedVaultAboutFileName, papelizEncryptedVaultFileExtension, papelizEncryptedVaultFilesFolderName } from './papeliz-vault-encryption-format'
import {
  describePapelizVaultEncryptionCaughtError,
  findPapelizVaultPassphraseProblem,
  makePapelizEndToEndVaultKeyAndSettings,
  readPapelizEndToEndEncryptingVaultAdapter,
  readPapelizEndToEndVaultEncryptionSettings,
  writePapelizEncryptedVaultAboutFile,
  type PapelizStoredVaultAdapter,
} from './papeliz-vault-encryption-operations'
import { unwrapPapelizVaultKeyWithPassphrase, wrapPapelizVaultKeyWithPassphrase } from './papeliz-vault-encryption-passphrase-key'
import { arePapelizVaultEncryptionBytesEqual, PapelizVaultDecryptionError } from './papeliz-vault-encryption-primitives'
import {
  papelizVaultEncryptionSettingsFileFormatVersion,
  papelizVaultEncryptionSettingsFileName,
  readPapelizVaultEncryptionSettingsFile,
  writePapelizVaultEncryptionSettingsFile,
  type PapelizEndToEndVaultEncryptionSettings,
} from './papeliz-vault-encryption-settings-file'
import {
  assertVaultFolderRelativePathCarriedByVaultEncryption,
  hasPapelizVaultStoredFileAccess,
  isVaultRelativePathEncryptionControlPath,
  readPapelizVaultAdapterBehindPlainWriteRefusal,
} from './papeliz-vault-encryption-stored-files'
import { isVaultRelativePathInsideFolder, joinVaultRelativePath, papelizVaultSettingsFolderName, splitVaultRelativePath } from './papeliz-vault-relative-paths'

// Changing a vault's kind, both ways, and its passphrase. A change rewrites the files one at a time:
// each new file is written and read back before the old one is removed, so a stop part-way loses
// nothing, and `.papeliz/vault-encryption.json` keeps the unfinished change until the last file is
// done. A file already changed when a stopped change carries on is found by its path and contents and
// isn't written twice.
//
// The plain file a change to End-to-end has encrypted is removed outright, not moved into `.trash/`:
// a copy there would leave every note readable. The vault's `.trash/` itself is encrypted with the
// rest, so trashed notes can still be restored inside Papeliz.

// One change at a time for each vault: a change of kind, a carrying on, or a passphrase change. Two at once would each
// write their own settings over the other's, and a change to End-to-end would leave the files it encrypted under a key
// nothing holds. In this page, each vault is known by its stored adapter, the one every change of it reaches. Across
// this browser's tabs (and Papeliz for Windows' windows, which share one browser profile), every change takes the
// vault's ID and holds an exclusive Web Lock named for it, taken only if it's free, so another tab's change is refused
// at once. A change from somewhere that shares no locks with this page, such as another browser on the same folder, is
// still caught by the settings read just before its first write.
const papelizStoredVaultAdaptersWithEncryptionChangeRunning = new WeakSet<object>()
const papelizEncryptionChangeRunningFailureCode: PapelizVaultEncryptionFailureCode = 'Encryption Change Running'

export function buildPapelizVaultEncryptionChangeLockName(papelizVaultId: string): string {
  return `papeliz-vault-encryption-change:${papelizVaultId}`
}

async function runOnePapelizVaultEncryptionChangeAtATime<ChangeResult>(
  storedVaultAdapter: object,
  papelizVaultId: string,
  refusedChangeResult: ChangeResult,
  runEncryptionChange: () => Promise<ChangeResult>,
): Promise<ChangeResult> {
  if (papelizStoredVaultAdaptersWithEncryptionChangeRunning.has(storedVaultAdapter)) return refusedChangeResult
  papelizStoredVaultAdaptersWithEncryptionChangeRunning.add(storedVaultAdapter)
  try {
    const browserLockManager = typeof navigator === 'undefined' ? undefined : navigator.locks
    if (browserLockManager === undefined) return await runEncryptionChange()
    return await browserLockManager.request(buildPapelizVaultEncryptionChangeLockName(papelizVaultId), { mode: 'exclusive', ifAvailable: true }, (heldChangeLock) =>
      heldChangeLock === null ? refusedChangeResult : runEncryptionChange(),
    )
  } finally {
    papelizStoredVaultAdaptersWithEncryptionChangeRunning.delete(storedVaultAdapter)
  }
}

const refusedPapelizVaultEncryptionKindChange: PapelizVaultEncryptionKindChangeResult = {
  vaultEncryptionKindChangeOutcome: 'failed',
  vaultEncryptionFailureCode: papelizEncryptionChangeRunningFailureCode,
}

// The plain files and empty folders a change to End-to-end encrypts: everything the change carries but
// the encryption's own files.
function isStoredVaultFileLeftPlainByEncryption(storedVaultFileRelativePath: string): boolean {
  const lowerCaseVaultFileRelativePath = storedVaultFileRelativePath.toLowerCase()
  return (
    isVaultRelativePathInsideFolder(storedVaultFileRelativePath, papelizEncryptedVaultFilesFolderName) ||
    lowerCaseVaultFileRelativePath === papelizEncryptedVaultAboutFileName.toLowerCase() ||
    lowerCaseVaultFileRelativePath === joinVaultRelativePath(papelizVaultSettingsFolderName, papelizVaultEncryptionSettingsFileName).toLowerCase()
  )
}

function isVaultFolderCarriedByVaultEncryption(vaultFolderRelativePath: string): boolean {
  try {
    assertVaultFolderRelativePathCarriedByVaultEncryption(vaultFolderRelativePath)
    return true
  } catch {
    return false
  }
}

function compareVaultFoldersDeepestFirst(firstVaultFolderRelativePath: string, secondVaultFolderRelativePath: string): number {
  return splitVaultRelativePath(secondVaultFolderRelativePath).length - splitVaultRelativePath(firstVaultFolderRelativePath).length
}

// The plain folders below the vault's top that a change carries: what the file list would show with
// Show Hidden on, less the encryption's own folder and other apps' hidden ones.
async function listPlainVaultFolderRelativePaths(storedVaultAdapter: PapelizStoredVaultAdapter): Promise<string[]> {
  return (await storedVaultAdapter.listVaultTreeEntries({ isEveryHiddenVaultEntryListed: true }))
    .filter((vaultTreeEntry) => vaultTreeEntry.vaultEntryKind === 'folder')
    .map((vaultTreeEntry) => vaultTreeEntry.vaultEntryRelativePath)
    .filter(
      (vaultFolderRelativePath) => !isVaultRelativePathInsideFolder(vaultFolderRelativePath, papelizEncryptedVaultFilesFolderName) && isVaultFolderCarriedByVaultEncryption(vaultFolderRelativePath),
    )
}

// Removes folders left empty, deepest first; one that still holds something (another app's hidden
// files, say) stays.
async function removeEmptiedStoredVaultFolders(storedVaultAdapter: PapelizStoredVaultAdapter, storedVaultFolderRelativePaths: readonly string[]): Promise<void> {
  for (const storedVaultFolderRelativePath of [...storedVaultFolderRelativePaths].sort(compareVaultFoldersDeepestFirst)) {
    await storedVaultAdapter.removeStoredVaultEntry(storedVaultFolderRelativePath).catch(() => undefined)
  }
}

// To End-to-end -------------------------------------------------------------------------------------------

async function encryptEveryPlainVaultFile(
  endToEndVaultAdapter: PapelizEndToEndEncryptingVaultAdapter,
  onVaultEncryptionKindChangeProgress: PapelizVaultEncryptionKindChangeProgressListener | undefined,
): Promise<void> {
  const storedVaultAdapter = endToEndVaultAdapter.readStoredVaultAdapterForEncryption()
  const plainVaultFolderRelativePaths = await listPlainVaultFolderRelativePaths(storedVaultAdapter)
  const plainVaultFileRelativePaths = (await storedVaultAdapter.listStoredVaultFileStats())
    .map((storedVaultFileStat) => storedVaultFileStat.vaultFileRelativePath)
    .filter((storedVaultFileRelativePath) => !isStoredVaultFileLeftPlainByEncryption(storedVaultFileRelativePath))
    .sort()
  const vaultEncryptionChangeFilesInAll = plainVaultFileRelativePaths.length
  let vaultEncryptionChangeFilesDone = 0
  onVaultEncryptionKindChangeProgress?.({ vaultEncryptionChangeFilesDone, vaultEncryptionChangeFilesInAll })
  await endToEndVaultAdapter.refreshEncryptedVaultIndex()
  for (const plainVaultFileRelativePath of plainVaultFileRelativePaths) {
    const plainBytes = await storedVaultAdapter.readVaultFileBytes(plainVaultFileRelativePath)
    const alreadyEncryptedBytes = await endToEndVaultAdapter.readDecryptedVaultFileBytes(plainVaultFileRelativePath).catch(() => null)
    if (alreadyEncryptedBytes === null || !arePapelizVaultEncryptionBytesEqual(alreadyEncryptedBytes, plainBytes)) {
      await endToEndVaultAdapter.writeEncryptedVaultFileBytes(plainVaultFileRelativePath, plainBytes)
      const readBackBytes = await endToEndVaultAdapter.readDecryptedVaultFileBytes(plainVaultFileRelativePath)
      if (!arePapelizVaultEncryptionBytesEqual(readBackBytes, plainBytes)) throw new PapelizVaultDecryptionError('content-address-mismatch', 'The encrypted copy did not read back as written.')
    }
    await storedVaultAdapter.removeStoredVaultEntry(plainVaultFileRelativePath)
    vaultEncryptionChangeFilesDone += 1
    onVaultEncryptionKindChangeProgress?.({ vaultEncryptionChangeFilesDone, vaultEncryptionChangeFilesInAll })
  }
  // Empty folders come along as markers, then the plain folders go.
  for (const plainVaultFolderRelativePath of plainVaultFolderRelativePaths) await endToEndVaultAdapter.keepVaultFolderMarker(plainVaultFolderRelativePath)
  await removeEmptiedStoredVaultFolders(storedVaultAdapter, plainVaultFolderRelativePaths)
}

async function finishChangeToEndToEnd(
  endToEndVaultAdapter: PapelizEndToEndEncryptingVaultAdapter,
  endToEndVaultEncryptionSettings: PapelizEndToEndVaultEncryptionSettings,
  papelizVaultId: string,
  onVaultEncryptionKindChangeProgress: PapelizVaultEncryptionKindChangeProgressListener | undefined,
): Promise<PapelizVaultEncryptionKindChangeResult> {
  try {
    await encryptEveryPlainVaultFile(endToEndVaultAdapter, onVaultEncryptionKindChangeProgress)
    await writePapelizVaultEncryptionSettingsFile(endToEndVaultAdapter.readStoredVaultAdapterForEncryption(), {
      ...endToEndVaultEncryptionSettings,
      unfinishedVaultEncryptionKindChange: null,
    })
    endToEndVaultAdapter.noteVaultEncryptionKindChange(null)
    // Remove every plaintext recovery draft for this vault now that all notes are encrypted.
    await deleteAllPapelizNoteRecoveryDraftsForVault(papelizVaultId).catch(() => undefined)
    return { vaultEncryptionKindChangeOutcome: 'changed', changedVaultAdapter: endToEndVaultAdapter }
  } catch (kindChangeError) {
    return { vaultEncryptionKindChangeOutcome: 'stopped', vaultEncryptionFailureCode: describePapelizVaultEncryptionCaughtError(kindChangeError), changedVaultAdapter: endToEndVaultAdapter }
  }
}

export async function changePapelizVaultToEndToEnd(vaultChangeToEndToEndRequest: PapelizVaultChangeToEndToEndRequest): Promise<PapelizVaultEncryptionKindChangeResult> {
  const storedVaultAdapter = readPapelizVaultAdapterBehindPlainWriteRefusal(vaultChangeToEndToEndRequest.standardVaultAdapter)
  return runOnePapelizVaultEncryptionChangeAtATime(storedVaultAdapter, vaultChangeToEndToEndRequest.papelizVaultId, refusedPapelizVaultEncryptionKindChange, async () => {
    const vaultEncryptionChangeRefusalCode = (await vaultChangeToEndToEndRequest.findVaultEncryptionChangeRefusalWhileLocked?.()) ?? null
    if (vaultEncryptionChangeRefusalCode !== null) return { vaultEncryptionKindChangeOutcome: 'failed', vaultEncryptionFailureCode: vaultEncryptionChangeRefusalCode }
    return changePapelizStoredVaultToEndToEnd(storedVaultAdapter, vaultChangeToEndToEndRequest)
  })
}

async function changePapelizStoredVaultToEndToEnd(
  storedVaultAdapter: PapelizVaultAdapter,
  vaultChangeToEndToEndRequest: PapelizVaultChangeToEndToEndRequest,
): Promise<PapelizVaultEncryptionKindChangeResult> {
  if (readPapelizEndToEndEncryptingVaultAdapter(storedVaultAdapter) !== null) return { vaultEncryptionKindChangeOutcome: 'failed', vaultEncryptionFailureCode: 'Already End-to-end' }
  if (!hasPapelizVaultStoredFileAccess(storedVaultAdapter)) return { vaultEncryptionKindChangeOutcome: 'failed', vaultEncryptionFailureCode: 'Encryption Not Supported' }
  const vaultPassphraseProblem = findPapelizVaultPassphraseProblem(vaultChangeToEndToEndRequest.vaultPassphrase)
  if (vaultPassphraseProblem !== null) return { vaultEncryptionKindChangeOutcome: 'failed', vaultEncryptionFailureCode: vaultPassphraseProblem }
  let endToEndVaultAdapter: PapelizEndToEndEncryptingVaultAdapter
  let endToEndVaultEncryptionSettings: PapelizEndToEndVaultEncryptionSettings
  try {
    const vaultEncryptionSettingsReadResult = await readPapelizVaultEncryptionSettingsFile(storedVaultAdapter)
    if (vaultEncryptionSettingsReadResult.vaultEncryptionSettingsReadOutcome === 'failed') {
      return { vaultEncryptionKindChangeOutcome: 'failed', vaultEncryptionFailureCode: vaultEncryptionSettingsReadResult.vaultEncryptionFailureCode }
    }
    if (vaultEncryptionSettingsReadResult.vaultEncryptionSettingsReadOutcome === 'read' && vaultEncryptionSettingsReadResult.vaultEncryptionSettings.papelizVaultEncryptionKind === 'end-to-end') {
      return { vaultEncryptionKindChangeOutcome: 'failed', vaultEncryptionFailureCode: 'Already End-to-end' }
    }
    const madeVaultKey = await makePapelizEndToEndVaultKeyAndSettings(
      vaultChangeToEndToEndRequest.vaultPassphrase,
      'to-end-to-end',
      vaultChangeToEndToEndRequest.onVaultPassphraseKeyProgress,
    )
    endToEndVaultEncryptionSettings = madeVaultKey.endToEndVaultEncryptionSettings
    // Making the key takes a second or so. Read again just before the first write: a change from another tab that got
    // there meanwhile has made the vault End-to-end, and writing now would put its files under a key nothing holds.
    const vaultEncryptionSettingsAfterKeyMade = await readPapelizVaultEncryptionSettingsFile(storedVaultAdapter)
    if (vaultEncryptionSettingsAfterKeyMade.vaultEncryptionSettingsReadOutcome === 'failed') {
      return { vaultEncryptionKindChangeOutcome: 'failed', vaultEncryptionFailureCode: vaultEncryptionSettingsAfterKeyMade.vaultEncryptionFailureCode }
    }
    if (
      vaultEncryptionSettingsAfterKeyMade.vaultEncryptionSettingsReadOutcome === 'read' &&
      vaultEncryptionSettingsAfterKeyMade.vaultEncryptionSettings.papelizVaultEncryptionKind === 'end-to-end'
    ) {
      return refusedPapelizVaultEncryptionKindChange
    }
    // From here on the vault is End-to-end, with the change unfinished until every file is encrypted.
    await writePapelizVaultEncryptionSettingsFile(storedVaultAdapter, endToEndVaultEncryptionSettings)
    await writePapelizEncryptedVaultAboutFile(storedVaultAdapter)
    await storedVaultAdapter.makeStoredVaultFolder(papelizEncryptedVaultFilesFolderName)
    endToEndVaultAdapter = await PapelizEndToEndEncryptingVaultAdapter.wrapStoredVaultAdapter(storedVaultAdapter, madeVaultKey.unlockedVaultEncryptionKeyHolder, 'to-end-to-end')
    const previousRecentKindRecord = (await readPapelizRecentVaultEncryptionKindRecords()).get(vaultChangeToEndToEndRequest.papelizVaultId)
    if (
      previousRecentKindRecord?.papelizEncryptedVaultId !== null &&
      previousRecentKindRecord?.papelizEncryptedVaultId !== undefined &&
      previousRecentKindRecord.papelizEncryptedVaultId !== endToEndVaultAdapter.papelizEncryptedVaultId
    ) {
      await forgetRememberedPapelizVaultEncryptionKey(previousRecentKindRecord.papelizEncryptedVaultId).catch(() => undefined)
    }
    await recordPapelizRecentVaultEncryptionKind({
      papelizVaultId: vaultChangeToEndToEndRequest.papelizVaultId,
      papelizVaultEncryptionKind: 'end-to-end',
      papelizEncryptedVaultId: endToEndVaultAdapter.papelizEncryptedVaultId,
    })
  } catch (kindChangeStartError) {
    return { vaultEncryptionKindChangeOutcome: 'failed', vaultEncryptionFailureCode: describePapelizVaultEncryptionCaughtError(kindChangeStartError) }
  }
  return finishChangeToEndToEnd(
    endToEndVaultAdapter,
    endToEndVaultEncryptionSettings,
    vaultChangeToEndToEndRequest.papelizVaultId,
    vaultChangeToEndToEndRequest.onVaultEncryptionKindChangeProgress,
  )
}

// To Standard ---------------------------------------------------------------------------------------------

async function listRemainingEncryptedVaultFileRelativePaths(storedVaultAdapter: PapelizStoredVaultAdapter): Promise<string[]> {
  const storedVaultFileStats = await storedVaultAdapter.listStoredVaultFileStats()
  return storedVaultFileStats
    .map((storedVaultFileStat) => storedVaultFileStat.vaultFileRelativePath)
    .filter(
      (storedVaultFileRelativePath) =>
        isVaultRelativePathInsideFolder(storedVaultFileRelativePath, papelizEncryptedVaultFilesFolderName) &&
        storedVaultFileRelativePath.toLowerCase().endsWith(papelizEncryptedVaultFileExtension),
    )
}

function assertNoDamagedOrUnrecognizedEncryptedVaultFiles(
  endToEndVaultAdapter: PapelizEndToEndEncryptingVaultAdapter,
  remainingEncryptedVaultFileRelativePaths: readonly string[],
  indexedEncryptedVaultFileRelativePaths: ReadonlySet<string>,
): void {
  if (endToEndVaultAdapter.listDamagedEncryptedVaultFileRelativePaths().length > 0) {
    throw new PapelizVaultOperationError('Encrypted File Damaged')
  }
  if (remainingEncryptedVaultFileRelativePaths.some((encryptedVaultFilePath) => !indexedEncryptedVaultFileRelativePaths.has(encryptedVaultFilePath))) {
    throw new PapelizVaultOperationError('Encrypted File Damaged')
  }
}

async function decryptEveryEncryptedVaultFile(
  endToEndVaultAdapter: PapelizEndToEndEncryptingVaultAdapter,
  onVaultEncryptionKindChangeProgress: PapelizVaultEncryptionKindChangeProgressListener | undefined,
): Promise<void> {
  const storedVaultAdapter = endToEndVaultAdapter.readStoredVaultAdapterForEncryption()
  await endToEndVaultAdapter.refreshEncryptedVaultIndex()
  const decryptedVaultEntries = endToEndVaultAdapter
    .listDecryptedVaultEntries()
    .map((decryptedVaultEntry, originalOrderIndex) => ({ decryptedVaultEntry, originalOrderIndex }))
    .sort((firstEntry, secondEntry) => {
      const pathComparison = firstEntry.decryptedVaultEntry.vaultEntryRelativePath.localeCompare(secondEntry.decryptedVaultEntry.vaultEntryRelativePath)
      // Write older duplicate entries before preferred entries so the preferred copy wins deterministically.
      return pathComparison !== 0 ? pathComparison : secondEntry.originalOrderIndex - firstEntry.originalOrderIndex
    })
    .map(({ decryptedVaultEntry }) => decryptedVaultEntry)
  assertNoDamagedOrUnrecognizedEncryptedVaultFiles(
    endToEndVaultAdapter,
    await listRemainingEncryptedVaultFileRelativePaths(storedVaultAdapter),
    new Set(decryptedVaultEntries.map((decryptedVaultEntry) => decryptedVaultEntry.encryptedVaultFileRelativePath)),
  )
  for (const decryptedVaultEntry of decryptedVaultEntries) {
    if (isVaultRelativePathEncryptionControlPath(decryptedVaultEntry.vaultEntryRelativePath)) {
      throw new PapelizVaultOperationError('Encrypted File Damaged')
    }
  }
  const vaultEncryptionChangeFilesInAll = decryptedVaultEntries.filter((decryptedVaultEntry) => decryptedVaultEntry.encryptedVaultEntryKind === 'file').length
  let vaultEncryptionChangeFilesDone = 0
  onVaultEncryptionKindChangeProgress?.({ vaultEncryptionChangeFilesDone, vaultEncryptionChangeFilesInAll })
  for (const decryptedVaultEntry of decryptedVaultEntries) {
    if (decryptedVaultEntry.encryptedVaultEntryKind === 'folder') {
      await storedVaultAdapter.makeStoredVaultFolder(decryptedVaultEntry.vaultEntryRelativePath)
    } else {
      const plainBytes = await endToEndVaultAdapter.readDecryptedVaultFileBytes(decryptedVaultEntry.vaultEntryRelativePath)
      await storedVaultAdapter.writeStoredVaultFileBytes(decryptedVaultEntry.vaultEntryRelativePath, plainBytes)
      const readBackBytes = await storedVaultAdapter.readVaultFileBytes(decryptedVaultEntry.vaultEntryRelativePath)
      if (!arePapelizVaultEncryptionBytesEqual(readBackBytes, plainBytes)) throw new Error('The plain copy did not read back as written')
    }
    await storedVaultAdapter.removeStoredVaultEntry(decryptedVaultEntry.encryptedVaultFileRelativePath)
    endToEndVaultAdapter.forgetEncryptedVaultEntryAt(decryptedVaultEntry.encryptedVaultFileRelativePath)
    if (decryptedVaultEntry.encryptedVaultEntryKind === 'file') {
      vaultEncryptionChangeFilesDone += 1
      onVaultEncryptionKindChangeProgress?.({ vaultEncryptionChangeFilesDone, vaultEncryptionChangeFilesInAll })
    }
  }
  // Verify no damaged or undecrypted `.papeliz-encrypted` files remain before switching the vault to Standard
  // and forgetting the vault key.
  await endToEndVaultAdapter.refreshEncryptedVaultIndex()
  const remainingEncryptedVaultFileRelativePaths = await listRemainingEncryptedVaultFileRelativePaths(storedVaultAdapter)
  if (endToEndVaultAdapter.listDamagedEncryptedVaultFileRelativePaths().length > 0 || remainingEncryptedVaultFileRelativePaths.length > 0) {
    throw new PapelizVaultOperationError('Encrypted File Damaged')
  }
}

async function finishChangeToStandard(
  endToEndVaultAdapter: PapelizEndToEndEncryptingVaultAdapter,
  papelizVaultId: string,
  onVaultEncryptionKindChangeProgress: PapelizVaultEncryptionKindChangeProgressListener | undefined,
): Promise<PapelizVaultEncryptionKindChangeResult> {
  const storedVaultAdapter = endToEndVaultAdapter.readStoredVaultAdapterForEncryption()
  const { papelizEncryptedVaultId } = endToEndVaultAdapter
  try {
    await decryptEveryEncryptedVaultFile(endToEndVaultAdapter, onVaultEncryptionKindChangeProgress)
    await writePapelizVaultEncryptionSettingsFile(storedVaultAdapter, {
      papelizVaultEncryptionFormatVersion: papelizVaultEncryptionSettingsFileFormatVersion,
      papelizVaultEncryptionKind: 'standard',
    })
  } catch (kindChangeError) {
    return { vaultEncryptionKindChangeOutcome: 'stopped', vaultEncryptionFailureCode: describePapelizVaultEncryptionCaughtError(kindChangeError), changedVaultAdapter: endToEndVaultAdapter }
  }
  // The vault is Standard now: what follows only tidies, and its failures change nothing.
  await storedVaultAdapter.removeStoredVaultEntry(papelizEncryptedVaultFilesFolderName).catch(() => undefined)
  await storedVaultAdapter.removeStoredVaultEntry(papelizEncryptedVaultAboutFileName).catch(() => undefined)
  await forgetRememberedPapelizVaultEncryptionKey(papelizEncryptedVaultId).catch(() => undefined)
  await recordPapelizRecentVaultEncryptionKind({ papelizVaultId, papelizVaultEncryptionKind: 'standard', papelizEncryptedVaultId: null })
  endToEndVaultAdapter.noteVaultEncryptionKindChange(null)
  endToEndVaultAdapter.lockEndToEndVault()
  return { vaultEncryptionKindChangeOutcome: 'changed', changedVaultAdapter: storedVaultAdapter }
}

async function verifyPapelizVaultPassphrase(
  storedVaultAdapter: PapelizVaultAdapter,
  vaultPassphrase: string,
  onVaultPassphraseKeyProgress: ((vaultPassphraseKeyProgressFraction: number) => void) | undefined,
): Promise<{ endToEndVaultEncryptionSettings: PapelizEndToEndVaultEncryptionSettings; vaultEncryptionKeyBytes: Uint8Array<ArrayBuffer> } | 'wrong-passphrase' | string> {
  const endToEndVaultEncryptionSettings = await readPapelizEndToEndVaultEncryptionSettings(storedVaultAdapter)
  if (typeof endToEndVaultEncryptionSettings === 'string') return endToEndVaultEncryptionSettings
  try {
    const vaultEncryptionKeyBytes = await unwrapPapelizVaultKeyWithPassphrase({
      papelizEncryptedVaultId: endToEndVaultEncryptionSettings.papelizEncryptedVaultId,
      vaultPassphraseWrappedKey: endToEndVaultEncryptionSettings.vaultPassphraseWrappedKey,
      vaultPassphrase,
      ...(onVaultPassphraseKeyProgress ? { onArgon2idProgress: onVaultPassphraseKeyProgress } : {}),
    })
    return { endToEndVaultEncryptionSettings, vaultEncryptionKeyBytes }
  } catch (vaultKeyUnwrapError) {
    if (vaultKeyUnwrapError instanceof PapelizVaultDecryptionError && vaultKeyUnwrapError.vaultDecryptionFailureKind === 'wrong-key-or-tampered') return 'wrong-passphrase'
    throw vaultKeyUnwrapError
  }
}

export async function changePapelizVaultToStandard(vaultChangeToStandardRequest: PapelizVaultChangeToStandardRequest): Promise<PapelizVaultEncryptionKindChangeResult> {
  const endToEndVaultAdapter = readPapelizEndToEndEncryptingVaultAdapter(vaultChangeToStandardRequest.endToEndVaultAdapter)
  if (endToEndVaultAdapter === null) return { vaultEncryptionKindChangeOutcome: 'failed', vaultEncryptionFailureCode: 'Already Standard' }
  return runOnePapelizVaultEncryptionChangeAtATime(
    endToEndVaultAdapter.readStoredVaultAdapterForEncryption(),
    vaultChangeToStandardRequest.papelizVaultId,
    refusedPapelizVaultEncryptionKindChange,
    async () => {
      const vaultEncryptionChangeRefusalCode = (await vaultChangeToStandardRequest.findVaultEncryptionChangeRefusalWhileLocked?.()) ?? null
      if (vaultEncryptionChangeRefusalCode !== null) return { vaultEncryptionKindChangeOutcome: 'failed', vaultEncryptionFailureCode: vaultEncryptionChangeRefusalCode }
      return changePapelizEndToEndVaultToStandard(endToEndVaultAdapter, vaultChangeToStandardRequest)
    },
  )
}

async function changePapelizEndToEndVaultToStandard(
  endToEndVaultAdapter: PapelizEndToEndEncryptingVaultAdapter,
  vaultChangeToStandardRequest: PapelizVaultChangeToStandardRequest,
): Promise<PapelizVaultEncryptionKindChangeResult> {
  if (endToEndVaultAdapter.isEndToEndVaultLocked()) return { vaultEncryptionKindChangeOutcome: 'failed', vaultEncryptionFailureCode: 'Vault Locked' }
  try {
    const storedVaultAdapter = endToEndVaultAdapter.readStoredVaultAdapterForEncryption()
    const passphraseCheck = await verifyPapelizVaultPassphrase(storedVaultAdapter, vaultChangeToStandardRequest.vaultPassphrase, vaultChangeToStandardRequest.onVaultPassphraseKeyProgress)
    if (passphraseCheck === 'wrong-passphrase') return { vaultEncryptionKindChangeOutcome: 'wrong-passphrase' }
    if (typeof passphraseCheck === 'string') return { vaultEncryptionKindChangeOutcome: 'failed', vaultEncryptionFailureCode: passphraseCheck }
    passphraseCheck.vaultEncryptionKeyBytes.fill(0)
    await endToEndVaultAdapter.refreshEncryptedVaultIndex()
    assertNoDamagedOrUnrecognizedEncryptedVaultFiles(
      endToEndVaultAdapter,
      await listRemainingEncryptedVaultFileRelativePaths(storedVaultAdapter),
      new Set(endToEndVaultAdapter.listDecryptedVaultEntries().map((decryptedVaultEntry) => decryptedVaultEntry.encryptedVaultFileRelativePath)),
    )
    await writePapelizVaultEncryptionSettingsFile(storedVaultAdapter, { ...passphraseCheck.endToEndVaultEncryptionSettings, unfinishedVaultEncryptionKindChange: 'to-standard' })
    endToEndVaultAdapter.noteVaultEncryptionKindChange('to-standard')
  } catch (kindChangeStartError) {
    return { vaultEncryptionKindChangeOutcome: 'failed', vaultEncryptionFailureCode: describePapelizVaultEncryptionCaughtError(kindChangeStartError) }
  }
  return finishChangeToStandard(
    endToEndVaultAdapter,
    vaultChangeToStandardRequest.papelizVaultId,
    vaultChangeToStandardRequest.onVaultEncryptionKindChangeProgress,
  )
}

// Carrying on ------------------------------------------------------------------------------------------------

export async function finishPapelizVaultEncryptionKindChange(
  endToEndVaultAdapter: PapelizVaultAdapter,
  papelizVaultId: string,
  onVaultEncryptionKindChangeProgress?: PapelizVaultEncryptionKindChangeProgressListener,
): Promise<PapelizVaultEncryptionKindChangeResult> {
  const endToEndEncryptingVaultAdapter = readPapelizEndToEndEncryptingVaultAdapter(endToEndVaultAdapter)
  if (endToEndEncryptingVaultAdapter === null) return { vaultEncryptionKindChangeOutcome: 'failed', vaultEncryptionFailureCode: 'Already Standard' }
  return runOnePapelizVaultEncryptionChangeAtATime(endToEndEncryptingVaultAdapter.readStoredVaultAdapterForEncryption(), papelizVaultId, refusedPapelizVaultEncryptionKindChange, () =>
    carryOnPapelizVaultEncryptionKindChange(endToEndEncryptingVaultAdapter, papelizVaultId, onVaultEncryptionKindChangeProgress),
  )
}

async function carryOnPapelizVaultEncryptionKindChange(
  endToEndEncryptingVaultAdapter: PapelizEndToEndEncryptingVaultAdapter,
  papelizVaultId: string,
  onVaultEncryptionKindChangeProgress: PapelizVaultEncryptionKindChangeProgressListener | undefined,
): Promise<PapelizVaultEncryptionKindChangeResult> {
  if (endToEndEncryptingVaultAdapter.isEndToEndVaultLocked()) return { vaultEncryptionKindChangeOutcome: 'failed', vaultEncryptionFailureCode: 'Vault Locked' }
  const unfinishedVaultEncryptionKindChange = endToEndEncryptingVaultAdapter.unfinishedVaultEncryptionKindChange
  if (unfinishedVaultEncryptionKindChange === null) return { vaultEncryptionKindChangeOutcome: 'changed', changedVaultAdapter: endToEndEncryptingVaultAdapter }
  if (unfinishedVaultEncryptionKindChange === 'to-standard') {
    return finishChangeToStandard(endToEndEncryptingVaultAdapter, papelizVaultId, onVaultEncryptionKindChangeProgress)
  }
  let endToEndVaultEncryptionSettings: PapelizEndToEndVaultEncryptionSettings | string
  try {
    endToEndVaultEncryptionSettings = await readPapelizEndToEndVaultEncryptionSettings(endToEndEncryptingVaultAdapter.readStoredVaultAdapterForEncryption())
  } catch (settingsReadError) {
    return { vaultEncryptionKindChangeOutcome: 'failed', vaultEncryptionFailureCode: describePapelizVaultEncryptionCaughtError(settingsReadError) }
  }
  if (typeof endToEndVaultEncryptionSettings === 'string') return { vaultEncryptionKindChangeOutcome: 'failed', vaultEncryptionFailureCode: endToEndVaultEncryptionSettings }
  return finishChangeToEndToEnd(endToEndEncryptingVaultAdapter, endToEndVaultEncryptionSettings, papelizVaultId, onVaultEncryptionKindChangeProgress)
}

// Change Passphrase ---------------------------------------------------------------------------------------------

export async function changePapelizEndToEndVaultPassphrase(vaultPassphraseChangeRequest: PapelizVaultPassphraseChangeRequest): Promise<PapelizVaultPassphraseChangeResult> {
  const endToEndVaultAdapter = readPapelizEndToEndEncryptingVaultAdapter(vaultPassphraseChangeRequest.endToEndVaultAdapter)
  if (endToEndVaultAdapter === null) return { vaultPassphraseChangeOutcome: 'failed', vaultEncryptionFailureCode: 'Already Standard' }
  return runOnePapelizVaultEncryptionChangeAtATime(
    endToEndVaultAdapter.readStoredVaultAdapterForEncryption(),
    vaultPassphraseChangeRequest.papelizVaultId,
    { vaultPassphraseChangeOutcome: 'failed', vaultEncryptionFailureCode: papelizEncryptionChangeRunningFailureCode },
    () => changePapelizEndToEndVaultPassphraseNow(endToEndVaultAdapter, vaultPassphraseChangeRequest),
  )
}

async function changePapelizEndToEndVaultPassphraseNow(
  endToEndVaultAdapter: PapelizEndToEndEncryptingVaultAdapter,
  vaultPassphraseChangeRequest: PapelizVaultPassphraseChangeRequest,
): Promise<PapelizVaultPassphraseChangeResult> {
  if (endToEndVaultAdapter.isEndToEndVaultLocked()) return { vaultPassphraseChangeOutcome: 'failed', vaultEncryptionFailureCode: 'Vault Locked' }
  const vaultPassphraseProblem = findPapelizVaultPassphraseProblem(vaultPassphraseChangeRequest.newVaultPassphrase)
  if (vaultPassphraseProblem !== null) return { vaultPassphraseChangeOutcome: 'failed', vaultEncryptionFailureCode: vaultPassphraseProblem }
  try {
    const storedVaultAdapter = endToEndVaultAdapter.readStoredVaultAdapterForEncryption()
    // Each Argon2id run reports its own half of the progress.
    const onVaultPassphraseKeyProgress = vaultPassphraseChangeRequest.onVaultPassphraseKeyProgress
    const passphraseCheck = await verifyPapelizVaultPassphrase(
      storedVaultAdapter,
      vaultPassphraseChangeRequest.currentVaultPassphrase,
      onVaultPassphraseKeyProgress ? (progressFraction) => onVaultPassphraseKeyProgress(progressFraction / 2) : undefined,
    )
    if (passphraseCheck === 'wrong-passphrase') return { vaultPassphraseChangeOutcome: 'wrong-passphrase' }
    if (typeof passphraseCheck === 'string') return { vaultPassphraseChangeOutcome: 'failed', vaultEncryptionFailureCode: passphraseCheck }
    const { endToEndVaultEncryptionSettings, vaultEncryptionKeyBytes } = passphraseCheck
    try {
      const vaultPassphraseWrappedKey = await wrapPapelizVaultKeyWithPassphrase({
        papelizEncryptedVaultId: endToEndVaultEncryptionSettings.papelizEncryptedVaultId,
        vaultEncryptionKeyBytes,
        vaultPassphrase: vaultPassphraseChangeRequest.newVaultPassphrase,
        ...(onVaultPassphraseKeyProgress ? { onArgon2idProgress: (progressFraction: number) => onVaultPassphraseKeyProgress(0.5 + progressFraction / 2) } : {}),
      })
      // Making the two keys takes a couple of seconds. Read again just before the write: a change from another tab that
      // got there meanwhile (to Standard, or another passphrase) would be written over, and a vault changed to Standard
      // would open empty, as End-to-end again.
      const endToEndVaultEncryptionSettingsBeforeWrite = await readPapelizEndToEndVaultEncryptionSettings(storedVaultAdapter)
      if (JSON.stringify(endToEndVaultEncryptionSettingsBeforeWrite) !== JSON.stringify(endToEndVaultEncryptionSettings)) {
        return { vaultPassphraseChangeOutcome: 'failed', vaultEncryptionFailureCode: papelizEncryptionChangeRunningFailureCode }
      }
      await writePapelizVaultEncryptionSettingsFile(storedVaultAdapter, { ...endToEndVaultEncryptionSettings, vaultPassphraseWrappedKey })
    } finally {
      vaultEncryptionKeyBytes.fill(0)
    }
    return { vaultPassphraseChangeOutcome: 'changed' }
  } catch (passphraseChangeError) {
    return { vaultPassphraseChangeOutcome: 'failed', vaultEncryptionFailureCode: describePapelizVaultEncryptionCaughtError(passphraseChangeError) }
  }
}
