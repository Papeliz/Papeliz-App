import {
  notePapelizNoteChecksSyncVaultEntryMovedToTrash,
  notePapelizNoteChecksSyncVaultEntryRenamed,
  notePapelizNoteChecksSyncVaultFileWritten,
} from '../note-checks/papeliz-note-checks-workspace-watch'
import { PapelizVaultOperationError, type PapelizVaultAdapter } from '../vault/papeliz-vault-adapter'
import { buildPapelizVaultEncryptionChangeLockName } from '../vault/papeliz-vault-encryption-kind-change'
import type { PapelizSyncLocalVaultFiles, PapelizSyncLocalVaultFileStat } from './papeliz-sync-engine-contract'

const papelizSyncEncryptionChangeRunningFailureCode = 'Encryption Change Running'

// Optional per-vault encryption-change hold context for Sync's mutating file operations.
export interface PapelizSyncLocalVaultFilesOptions {
  papelizVaultId?: string
  isVaultHeldForEncryptionChange?: () => boolean
}

export interface PapelizSyncWorkspaceEncryptionHoldState {
  openWorkspaceVaultId: string | null
  openWorkspaceVaultAdapter: PapelizVaultAdapter | null
  isOpenWorkspaceVaultHeldForEncryptionChange: boolean
}

export type PapelizSyncWorkspaceEncryptionHoldReader = () => PapelizSyncWorkspaceEncryptionHoldState | null

let papelizSyncWorkspaceEncryptionHoldReader: PapelizSyncWorkspaceEncryptionHoldReader | null = null

// Registers how Sync file operations inspect the open workspace vault's encryption-change hold
// without creating a static module cycle back into the workspace store.
export function setPapelizSyncWorkspaceEncryptionHoldReader(
  workspaceEncryptionHoldReader: PapelizSyncWorkspaceEncryptionHoldReader | null,
): void {
  papelizSyncWorkspaceEncryptionHoldReader = workspaceEncryptionHoldReader
}

// What a vault adapter adds so Sync can read and write any of its files whole, with their sizes and
// times (the same names as the engine's own `PapelizSyncLocalVaultFiles`). An adapter that lacks them
// can't sync yet: the engine's reads fail with "Not Supported Yet".
interface PapelizSyncVaultAdapterWholeFileAccess {
  listSyncableVaultFileStats(): Promise<PapelizSyncLocalVaultFileStat[]>
  readVaultFileBytes(vaultFileRelativePath: string): Promise<Uint8Array>
  writeVaultFileBytes(vaultFileRelativePath: string, vaultFileBytes: Uint8Array): Promise<void>
}

export function hasPapelizSyncVaultAdapterWholeFileAccess(
  papelizVaultAdapter: PapelizVaultAdapter,
): papelizVaultAdapter is PapelizVaultAdapter & PapelizSyncVaultAdapterWholeFileAccess {
  const vaultAdapterMethods = papelizVaultAdapter as Partial<PapelizSyncVaultAdapterWholeFileAccess>
  return (
    typeof vaultAdapterMethods.listSyncableVaultFileStats === 'function' &&
    typeof vaultAdapterMethods.readVaultFileBytes === 'function' &&
    typeof vaultAdapterMethods.writeVaultFileBytes === 'function'
  )
}

function rejectWithoutWholeFileAccess(): Promise<never> {
  return Promise.reject(new PapelizVaultOperationError('Not Supported Yet'))
}

// The open vault's files as the engine reads and writes them: through the vault's own adapter, so
// open notes and other tabs see Sync's writes like any other change. Renames and the trash use the
// adapter's own. Each write, rename and move takes the vault's writes lock when available and holds
// a shared encryption-change lock while verifying the vault is not held for an encryption change, so
// Sync never mutates files while an encryption-kind change is running in this tab or another.
export function createPapelizSyncLocalVaultFiles(
  papelizVaultAdapter: PapelizVaultAdapter,
  syncLocalVaultFilesOptions: PapelizSyncLocalVaultFilesOptions = {},
): PapelizSyncLocalVaultFiles {
  const runSyncVaultChangeExclusively = <VaultChangeResult>(syncVaultChange: () => Promise<VaultChangeResult>): Promise<VaultChangeResult> =>
    papelizVaultAdapter.runVaultChangeExclusively ? papelizVaultAdapter.runVaultChangeExclusively(syncVaultChange) : syncVaultChange()

  const resolveSyncVaultId = (): string | null => {
    if (syncLocalVaultFilesOptions.papelizVaultId !== undefined) return syncLocalVaultFilesOptions.papelizVaultId
    const workspaceEncryptionHoldState = papelizSyncWorkspaceEncryptionHoldReader?.() ?? null
    if (workspaceEncryptionHoldState !== null && workspaceEncryptionHoldState.openWorkspaceVaultAdapter === papelizVaultAdapter) {
      return workspaceEncryptionHoldState.openWorkspaceVaultId
    }
    return null
  }

  const isSyncVaultHeldForEncryptionChange = (): boolean => {
    if (syncLocalVaultFilesOptions.isVaultHeldForEncryptionChange?.() === true) return true
    const workspaceEncryptionHoldState = papelizSyncWorkspaceEncryptionHoldReader?.() ?? null
    if (workspaceEncryptionHoldState === null || !workspaceEncryptionHoldState.isOpenWorkspaceVaultHeldForEncryptionChange) return false
    if (workspaceEncryptionHoldState.openWorkspaceVaultAdapter === papelizVaultAdapter) return true
    const explicitPapelizVaultId = syncLocalVaultFilesOptions.papelizVaultId
    return explicitPapelizVaultId !== undefined && workspaceEncryptionHoldState.openWorkspaceVaultId === explicitPapelizVaultId
  }

  const runSyncVaultMutationGuarded = async <VaultChangeResult>(syncVaultChange: () => Promise<VaultChangeResult>): Promise<VaultChangeResult> => {
    if (isSyncVaultHeldForEncryptionChange()) {
      throw new PapelizVaultOperationError(papelizSyncEncryptionChangeRunningFailureCode)
    }
    const runExclusiveSyncVaultChange = (): Promise<VaultChangeResult> =>
      runSyncVaultChangeExclusively(async () => {
        if (isSyncVaultHeldForEncryptionChange()) {
          throw new PapelizVaultOperationError(papelizSyncEncryptionChangeRunningFailureCode)
        }
        return syncVaultChange()
      })
    const resolvedSyncVaultId = resolveSyncVaultId()
    const browserLockManager = typeof navigator === 'undefined' ? undefined : navigator.locks
    if (resolvedSyncVaultId === null || browserLockManager === undefined) {
      return runExclusiveSyncVaultChange()
    }
    return browserLockManager.request(
      buildPapelizVaultEncryptionChangeLockName(resolvedSyncVaultId),
      { mode: 'shared', ifAvailable: true },
      (heldEncryptionChangeSharedLock) => {
        if (heldEncryptionChangeSharedLock === null) {
          throw new PapelizVaultOperationError(papelizSyncEncryptionChangeRunningFailureCode)
        }
        return runExclusiveSyncVaultChange()
      },
    )
  }

  // A note's question after a stop (note-checks/) follows Sync's renames, goes with its moves to the trash, and ends
  // when Sync writes the note.
  const renameVaultFile = async (fromVaultFileRelativePath: string, toVaultFileRelativePath: string) => {
    await runSyncVaultMutationGuarded(() => papelizVaultAdapter.renameVaultEntry(fromVaultFileRelativePath, toVaultFileRelativePath))
    notePapelizNoteChecksSyncVaultEntryRenamed(papelizVaultAdapter, fromVaultFileRelativePath, toVaultFileRelativePath)
  }
  const moveVaultFileToTrash = async (vaultFileRelativePath: string) => {
    const vaultTrashRelativePath = await runSyncVaultMutationGuarded(() => papelizVaultAdapter.moveVaultEntryToTrash(vaultFileRelativePath))
    notePapelizNoteChecksSyncVaultEntryMovedToTrash(papelizVaultAdapter, vaultFileRelativePath)
    return vaultTrashRelativePath
  }
  if (!hasPapelizSyncVaultAdapterWholeFileAccess(papelizVaultAdapter)) {
    return {
      listSyncableVaultFileStats: rejectWithoutWholeFileAccess,
      readVaultFileBytes: rejectWithoutWholeFileAccess,
      writeVaultFileBytes: rejectWithoutWholeFileAccess,
      renameVaultFile,
      moveVaultFileToTrash,
    }
  }
  return {
    listSyncableVaultFileStats: () => papelizVaultAdapter.listSyncableVaultFileStats(),
    readVaultFileBytes: (vaultFileRelativePath) => papelizVaultAdapter.readVaultFileBytes(vaultFileRelativePath),
    writeVaultFileBytes: async (vaultFileRelativePath, vaultFileBytes) => {
      await runSyncVaultMutationGuarded(() => papelizVaultAdapter.writeVaultFileBytes(vaultFileRelativePath, vaultFileBytes))
      notePapelizNoteChecksSyncVaultFileWritten(papelizVaultAdapter, vaultFileRelativePath)
    },
    renameVaultFile,
    moveVaultFileToTrash,
  }
}
