import { createRoot } from 'react-dom/client'
import { isPapelizDesktopApp } from 'virtual:papeliz-desktop-platform-availability'
import type { PapelizVaultSyncableFileStat } from '../vault/papeliz-directory-handle-vault-adapter'
import type { PapelizInMemoryVaultNote } from '../vault/papeliz-in-memory-vault-adapter'
import type { PapelizOpenVault } from '../vault/papeliz-open-vault'
import { PapelizVaultOperationError, type PapelizVaultAdapter } from '../vault/papeliz-vault-adapter'
import { makePapelizEndToEndVault, type PapelizEndToEndVaultAdapter, type PapelizLockedEndToEndVault } from '../vault/papeliz-vault-encryption'
import type { PapelizVaultStoredFileAccess } from '../vault/papeliz-vault-encryption-stored-files'
import { getVaultEntryParentFolderRelativePath, papelizVaultRootFolderRelativePath } from '../vault/papeliz-vault-relative-paths'
import type { PapelizEndToEndVaultUnlockPanelPreview } from './papeliz-end-to-end-vault-unlock-panel'
import type { PapelizStartScreenEyePreview } from './papeliz-start-screen-eye-preview-store'
import { PapelizVaultEncryptionChangeDialog, type PapelizVaultEncryptionChange, type PapelizVaultEncryptionChangeStage } from './papeliz-vault-encryption-change-dialog'
import { describePapelizVaultEncryptionFailureMessage } from './papeliz-vault-encryption-parts'

// The eye previewer's Encryption section (development builds only, papeliz-workspace-eye-previewer.ts): Unlock on the
// start screen, the three change windows at each of their stages, and a made-up vault that is End-to-end. While any
// state is held, every key a press would remember stays in memory (papeliz-vault-encryption-device-store.ts); no change
// runs and nothing is unlocked, since every press there only says it's a preview.

// The made-up End-to-end vault Unlock asks for.
const papelizEyePreviewerLockedVaultDisplayName = 'Garden journal'
// The passphrase the made-up End-to-end vault is made with, and the one typed in a held window. It opens nothing real.
const papelizEyePreviewerVaultPassphrase = 'tomatoes-in-the-middle-bed'

// Unlock's looks, as each start screen state shows it.
export type PapelizEyePreviewerUnlockLook =
  | 'from-recent-vaults'
  | 'browser-vault'
  | 'found-by-open-vault'
  | 'after-lock-now'
  | 'remembered-key-wrong'
  | 'unlocking'
  | 'wrong-passphrase'
  | 'failed'
  | 'finishing-change'
  | 'passphrase-shown'
  | 'pressed-without-passphrase'

// A stored adapter that holds bytes in memory, under the made-up End-to-end vault's encrypting adapter: what the
// encryption writes (its settings, its encrypted files) goes into these maps and nowhere else. Plain notes never reach
// it: the encrypting adapter refuses them, and so does this one.
class PapelizEyePreviewerStoredBytesVaultAdapter implements PapelizVaultAdapter, PapelizVaultStoredFileAccess {
  readonly papelizVaultKind = 'folder-on-disk' as const
  private readonly storedFileBytesByRelativePath = new Map<string, Uint8Array>()
  private readonly papelizVaultSettingsFileTextsByName = new Map<string, string>()

  async listStoredVaultFileStats(): Promise<PapelizVaultSyncableFileStat[]> {
    return [...this.storedFileBytesByRelativePath].map(([vaultFileRelativePath, storedFileBytes]) => ({
      vaultFileRelativePath,
      vaultFileByteLength: storedFileBytes.byteLength,
      vaultFileModifiedAt: 0,
    }))
  }
  async readVaultFileBytes(vaultFileRelativePath: string): Promise<Uint8Array> {
    const storedFileBytes = this.storedFileBytesByRelativePath.get(vaultFileRelativePath)
    if (storedFileBytes === undefined) throw new PapelizVaultOperationError('File Not Found')
    return storedFileBytes.slice()
  }
  async writeStoredVaultFileBytes(storedVaultFileRelativePath: string, storedVaultFileBytes: Uint8Array): Promise<void> {
    this.storedFileBytesByRelativePath.set(storedVaultFileRelativePath, storedVaultFileBytes.slice())
  }
  async removeStoredVaultEntry(storedVaultEntryRelativePath: string): Promise<void> {
    this.storedFileBytesByRelativePath.delete(storedVaultEntryRelativePath)
  }
  async makeStoredVaultFolder(): Promise<void> {}
  async readPapelizVaultSettingsFile(papelizVaultSettingsFileName: string): Promise<string | null> {
    return this.papelizVaultSettingsFileTextsByName.get(papelizVaultSettingsFileName) ?? null
  }
  async writePapelizVaultSettingsFile(papelizVaultSettingsFileName: string, papelizVaultSettingsFileText: string): Promise<void> {
    this.papelizVaultSettingsFileTextsByName.set(papelizVaultSettingsFileName, papelizVaultSettingsFileText)
  }

  private refusePlainWrite(): never {
    throw new PapelizVaultOperationError('Plain Write Refused')
  }
  async listVaultTreeEntries() {
    return []
  }
  readVaultNoteText(): Promise<string> {
    return this.refusePlainWrite()
  }
  writeVaultNoteText(): Promise<void> {
    return this.refusePlainWrite()
  }
  createVaultNote(): Promise<void> {
    return this.refusePlainWrite()
  }
  createVaultFolder(): Promise<void> {
    return this.refusePlainWrite()
  }
  createVaultAttachmentFile(): Promise<void> {
    return this.refusePlainWrite()
  }
  async listVaultAttachmentFileRelativePaths() {
    return []
  }
  readVaultAttachmentFileBlob(): Promise<Blob> {
    return this.refusePlainWrite()
  }
  renameVaultEntry(): Promise<void> {
    return this.refusePlainWrite()
  }
  copyVaultEntry(): Promise<void> {
    return this.refusePlainWrite()
  }
  importVaultFilesIntoNewFolder(): Promise<string> {
    return this.refusePlainWrite()
  }
  moveVaultEntryToTrash(): Promise<string> {
    return this.refusePlainWrite()
  }
  restoreVaultEntryFromTrash(): Promise<void> {
    return this.refusePlainWrite()
  }
}

// A made-up vault that is End-to-end, kept in memory: made the way New Vault makes one (its passphrase turned into a
// key, about a second), then given the made-up notes, each encrypted. The key isn't remembered.
export async function makePapelizEyePreviewerEndToEndVaultAdapter(
  previewVaultId: string,
  previewVaultDisplayName: string,
  previewVaultNotes: readonly PapelizInMemoryVaultNote[],
): Promise<PapelizEndToEndVaultAdapter | null> {
  const endToEndVaultMakeResult = await makePapelizEndToEndVault({
    newVaultOpenVault: { papelizVaultId: previewVaultId, papelizVaultDisplayName: previewVaultDisplayName, papelizVaultAdapter: new PapelizEyePreviewerStoredBytesVaultAdapter() },
    vaultPassphrase: papelizEyePreviewerVaultPassphrase,
  })
  if (endToEndVaultMakeResult.endToEndVaultUnlockOutcome !== 'unlocked') return null
  const endToEndVaultAdapter = endToEndVaultMakeResult.papelizOpenVault.papelizVaultAdapter
  const previewVaultFolderRelativePaths = [
    ...new Set(previewVaultNotes.map((previewVaultNote) => getVaultEntryParentFolderRelativePath(previewVaultNote.vaultNoteRelativePath))),
  ].filter((previewVaultFolderRelativePath) => previewVaultFolderRelativePath !== papelizVaultRootFolderRelativePath)
  for (const previewVaultFolderRelativePath of previewVaultFolderRelativePaths) await endToEndVaultAdapter.createVaultFolder(previewVaultFolderRelativePath)
  for (const previewVaultNote of previewVaultNotes) await endToEndVaultAdapter.createVaultNote(previewVaultNote.vaultNoteRelativePath, previewVaultNote.vaultNoteText)
  return endToEndVaultAdapter
}

// Unlock in place of Recent Vaults, for a made-up End-to-end vault, in `unlockLook`. Its adapter is never read.
export function describePapelizEyePreviewerEndToEndVaultUnlock(
  unlockLook: PapelizEyePreviewerUnlockLook,
  lockedStoredVaultAdapter: PapelizVaultAdapter,
): NonNullable<PapelizStartScreenEyePreview['previewEndToEndVaultUnlock']> {
  const previewLockedEndToEndVault: PapelizLockedEndToEndVault = {
    papelizVaultId: 'papeliz-eye-previewer-remembered-vault-garden-journal',
    papelizVaultDisplayName: papelizEyePreviewerLockedVaultDisplayName,
    papelizEncryptedVaultId: 'papeliz-eye-previewer-encrypted-garden',
    unfinishedVaultEncryptionKindChange: unlockLook === 'finishing-change' ? 'to-end-to-end' : null,
    lockedStoredVaultAdapter,
  }
  // The words the start screen uses for where a vault is: its whole path in Papeliz for Windows, its storage on the web.
  const previewEndToEndVaultPlaceLine = isPapelizDesktopApp
    ? `C:\\Users\\Preview\\Documents\\Papeliz\\${papelizEyePreviewerLockedVaultDisplayName}`
    : unlockLook === 'browser-vault'
      ? 'Browser Storage'
      : 'Folder Storage'
  const isPassphraseTyped = unlockLook === 'unlocking' || unlockLook === 'wrong-passphrase' || unlockLook === 'failed' || unlockLook === 'passphrase-shown'
  const firstEndToEndVaultUnlockStage: PapelizEndToEndVaultUnlockPanelPreview['firstEndToEndVaultUnlockStage'] =
    unlockLook === 'unlocking'
      ? { endToEndVaultUnlockStageKind: 'unlocking' }
      : unlockLook === 'wrong-passphrase'
        ? { endToEndVaultUnlockStageKind: 'wrong-passphrase' }
        : unlockLook === 'failed'
          ? {
              endToEndVaultUnlockStageKind: 'failed',
              // The words Unlock uses when the vault's settings can't be read.
              endToEndVaultUnlockFailureMessage: describePapelizVaultEncryptionFailureMessage(`Couldn’t unlock “${papelizEyePreviewerLockedVaultDisplayName}”`, 'Encryption Settings Damaged'),
            }
          : unlockLook === 'finishing-change'
            ? { endToEndVaultUnlockStageKind: 'finishing-kind-change', vaultEncryptionKindChangeProgress: { vaultEncryptionChangeFilesDone: 14, vaultEncryptionChangeFilesInAll: 40 } }
            : unlockLook === 'pressed-without-passphrase'
              ? { endToEndVaultUnlockStageKind: 'passphrase-not-typed' }
              : { endToEndVaultUnlockStageKind: 'typing' }
  return {
    previewLockedEndToEndVault,
    previewEndToEndVaultPlaceLine,
    previewEndToEndVaultUnlockReason: unlockLook === 'found-by-open-vault' ? 'found-by-open-vault' : unlockLook === 'after-lock-now' ? 'locked-now' : 'opened-from-recent-vaults',
    // The words the start screen uses when the key this device remembered no longer opens the vault.
    previewEndToEndVaultUnlockNoticeLine:
      unlockLook === 'remembered-key-wrong'
        ? describePapelizVaultEncryptionFailureMessage(`“${papelizEyePreviewerLockedVaultDisplayName}” didn’t open without its passphrase`, 'Remembered Key Wrong')
        : null,
    previewEndToEndVaultUnlockPanel: {
      firstEndToEndVaultUnlockStage,
      firstTypedVaultPassphrase: isPassphraseTyped ? papelizEyePreviewerVaultPassphrase : '',
      isVaultPassphraseShownFirst: unlockLook === 'passphrase-shown',
      isRememberOnThisDeviceTickedFirst: unlockLook === 'passphrase-shown',
    },
  }
}

// The change windows' stages, as each vault state shows one.
export type PapelizEyePreviewerEncryptionChangeLook =
  | 'to-end-to-end'
  | 'to-standard'
  | 'change-passphrase'
  | 'checking-passphrase'
  | 'wrong-passphrase'
  | 'refused'
  | 'counting-files'
  | 'encrypting'
  | 'decrypting'
  | 'done-end-to-end'
  | 'done-standard'
  | 'passphrase-changed'
  | 'stopped'

function describeEncryptionChangeLook(
  encryptionChangeLook: PapelizEyePreviewerEncryptionChangeLook,
  previewVaultDisplayName: string,
): { vaultEncryptionChange: PapelizVaultEncryptionChange; firstEncryptionChangeStage: PapelizVaultEncryptionChangeStage; isPassphraseTyped: boolean } {
  const previewChangeProgress = { vaultEncryptionChangeFilesDone: 14, vaultEncryptionChangeFilesInAll: 40 }
  switch (encryptionChangeLook) {
    case 'to-end-to-end':
    case 'to-standard':
    case 'change-passphrase':
      return { vaultEncryptionChange: encryptionChangeLook, firstEncryptionChangeStage: { encryptionChangeStageKind: 'asking' }, isPassphraseTyped: false }
    case 'checking-passphrase':
      return { vaultEncryptionChange: 'change-passphrase', firstEncryptionChangeStage: { encryptionChangeStageKind: 'checking-passphrase' }, isPassphraseTyped: true }
    case 'wrong-passphrase':
      return { vaultEncryptionChange: 'to-standard', firstEncryptionChangeStage: { encryptionChangeStageKind: 'wrong-passphrase' }, isPassphraseTyped: true }
    // The words a change uses when another tab's change of the same vault still runs.
    case 'refused':
      return {
        vaultEncryptionChange: 'to-end-to-end',
        firstEncryptionChangeStage: {
          encryptionChangeStageKind: 'refused',
          encryptionChangeFailureMessage: describePapelizVaultEncryptionFailureMessage(`Couldn’t change “${previewVaultDisplayName}” to End-to-end`, 'Encryption Change Running'),
        },
        isPassphraseTyped: true,
      }
    case 'counting-files':
      return { vaultEncryptionChange: 'to-end-to-end', firstEncryptionChangeStage: { encryptionChangeStageKind: 'checking-passphrase' }, isPassphraseTyped: false }
    case 'encrypting':
      return { vaultEncryptionChange: 'to-end-to-end', firstEncryptionChangeStage: { encryptionChangeStageKind: 'rewriting-files', vaultEncryptionKindChangeProgress: previewChangeProgress }, isPassphraseTyped: false }
    case 'decrypting':
      return { vaultEncryptionChange: 'to-standard', firstEncryptionChangeStage: { encryptionChangeStageKind: 'rewriting-files', vaultEncryptionKindChangeProgress: previewChangeProgress }, isPassphraseTyped: false }
    case 'done-end-to-end':
      return { vaultEncryptionChange: 'to-end-to-end', firstEncryptionChangeStage: { encryptionChangeStageKind: 'done', changedVaultFileCount: 40 }, isPassphraseTyped: false }
    case 'done-standard':
      return { vaultEncryptionChange: 'to-standard', firstEncryptionChangeStage: { encryptionChangeStageKind: 'done', changedVaultFileCount: 40 }, isPassphraseTyped: false }
    case 'passphrase-changed':
      return { vaultEncryptionChange: 'change-passphrase', firstEncryptionChangeStage: { encryptionChangeStageKind: 'done', changedVaultFileCount: null }, isPassphraseTyped: false }
    // The words a change uses when the disk fills part-way.
    case 'stopped':
      return {
        vaultEncryptionChange: 'to-end-to-end',
        firstEncryptionChangeStage: {
          encryptionChangeStageKind: 'stopped',
          encryptionChangeFailureMessage: describePapelizVaultEncryptionFailureMessage(`Couldn’t change “${previewVaultDisplayName}” to End-to-end`, 'Disk Full'),
        },
        isPassphraseTyped: false,
      }
  }
}

// Opens a change window over the made-up vault, in its own root as Settings › Vault draws it, at `encryptionChangeLook`'s
// stage. Its presses say it's a preview (papeliz-vault-encryption-change-dialog.tsx). Gives back a function that closes it.
export function openPapelizEyePreviewerVaultEncryptionChangeDialog(
  encryptionChangeLook: PapelizEyePreviewerEncryptionChangeLook,
  previewOpenVault: PapelizOpenVault,
  listedVaultFileCount: number,
): () => void {
  const { vaultEncryptionChange, firstEncryptionChangeStage, isPassphraseTyped } = describeEncryptionChangeLook(encryptionChangeLook, previewOpenVault.papelizVaultDisplayName)
  const changeDialogHostElement = document.createElement('div')
  document.body.append(changeDialogHostElement)
  const changeDialogRoot = createRoot(changeDialogHostElement)
  let isChangeDialogClosed = false
  const closeChangeDialog = () => {
    if (isChangeDialogClosed) return
    isChangeDialogClosed = true
    // Unmounted after the event that closed it, never during a React render.
    queueMicrotask(() => {
      changeDialogRoot.unmount()
      changeDialogHostElement.remove()
    })
  }
  changeDialogRoot.render(
    <PapelizVaultEncryptionChangeDialog
      changedOpenVault={previewOpenVault}
      vaultEncryptionChange={vaultEncryptionChange}
      listedVaultFileCount={listedVaultFileCount}
      onVaultEncryptionChangeDialogClose={closeChangeDialog}
      vaultEncryptionChangePreview={{ firstEncryptionChangeStage, firstTypedVaultPassphrase: isPassphraseTyped ? papelizEyePreviewerVaultPassphrase : '' }}
    />,
  )
  return closeChangeDialog
}
