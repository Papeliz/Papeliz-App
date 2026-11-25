import {
  notePapelizNoteChecksSyncVaultEntryMovedToTrash,
  notePapelizNoteChecksSyncVaultEntryRenamed,
  notePapelizNoteChecksSyncVaultFileWritten,
} from '../note-checks/papeliz-note-checks-workspace-watch'
import { PapelizVaultOperationError, type PapelizVaultAdapter } from '../vault/papeliz-vault-adapter'
import type { PapelizSyncLocalVaultFiles, PapelizSyncLocalVaultFileStat } from './papeliz-sync-engine-contract'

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
// adapter's own. On a browser vault each write, rename and move takes the vault's writes lock, as the
// workspace's own changes do, so a save in another tab never reads, merges and writes around it.
export function createPapelizSyncLocalVaultFiles(papelizVaultAdapter: PapelizVaultAdapter): PapelizSyncLocalVaultFiles {
  const runSyncVaultChangeExclusively = <VaultChangeResult>(syncVaultChange: () => Promise<VaultChangeResult>): Promise<VaultChangeResult> =>
    papelizVaultAdapter.runVaultChangeExclusively ? papelizVaultAdapter.runVaultChangeExclusively(syncVaultChange) : syncVaultChange()
  // A note's question after a stop (note-checks/) follows Sync's renames, goes with its moves to the trash, and ends
  // when Sync writes the note.
  const renameVaultFile = async (fromVaultFileRelativePath: string, toVaultFileRelativePath: string) => {
    await runSyncVaultChangeExclusively(() => papelizVaultAdapter.renameVaultEntry(fromVaultFileRelativePath, toVaultFileRelativePath))
    notePapelizNoteChecksSyncVaultEntryRenamed(papelizVaultAdapter, fromVaultFileRelativePath, toVaultFileRelativePath)
  }
  const moveVaultFileToTrash = async (vaultFileRelativePath: string) => {
    const vaultTrashRelativePath = await runSyncVaultChangeExclusively(() => papelizVaultAdapter.moveVaultEntryToTrash(vaultFileRelativePath))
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
      await runSyncVaultChangeExclusively(() => papelizVaultAdapter.writeVaultFileBytes(vaultFileRelativePath, vaultFileBytes))
      notePapelizNoteChecksSyncVaultFileWritten(papelizVaultAdapter, vaultFileRelativePath)
    },
    renameVaultFile,
    moveVaultFileToTrash,
  }
}
