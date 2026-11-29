import { clearPapelizNoteChecksInside, movePapelizNoteChecksAfterRename } from '../note-checks/papeliz-note-checks-store'
import type { PapelizVaultAdapter } from '../vault/papeliz-vault-adapter'
import { isVaultRelativePathInsideFolder } from '../vault/papeliz-vault-relative-paths'
import { isPapelizEyePreviewerVaultId } from '../workspace/papeliz-eye-previewer-vault-id'
import type { PapelizSyncEngine } from './papeliz-sync-engine-contract'
import { usePapelizSyncEnginePreviewStore } from './papeliz-sync-engine-preview-store'
import { usePapelizSyncEngineStore } from './papeliz-sync-engine-store'
import { hasPapelizSyncVaultAdapterWholeFileAccess } from './papeliz-sync-local-vault-files'

// What the workspace tells Papeliz Sync, so changes go up soon after they are made. Each call is
// cheap, never waits, and does nothing while the engine isn't loaded; none of them loads it.

// The engine a vault's changes go to: the live one, except for the eye previewer's made-up vault (development builds
// only), whose changes go only to the made-up engine the previewer holds, if any.
function readPapelizSyncEngineForVault(papelizVaultId: string): PapelizSyncEngine | null {
  if (isPapelizEyePreviewerVaultId(papelizVaultId)) return usePapelizSyncEnginePreviewStore.getState().heldSyncEnginePreview?.previewPapelizSyncEngine ?? null
  return usePapelizSyncEngineStore.getState().papelizSyncEngine
}

export function reportPapelizSyncVaultFileSaved(papelizVaultId: string, vaultFileRelativePath: string): void {
  readPapelizSyncEngineForVault(papelizVaultId)?.reportSyncVaultFileSaved(papelizVaultId, vaultFileRelativePath)
}

// A folder copied in Papeliz: every file in the copy is new to Sync. The copy's files are listed only
// while the engine is loaded; a vault that can't list them is read whole the next time it opens.
export function reportPapelizSyncVaultFolderCopied(papelizVaultId: string, papelizVaultAdapter: PapelizVaultAdapter, copiedVaultFolderRelativePath: string): void {
  const papelizSyncEngine = readPapelizSyncEngineForVault(papelizVaultId)
  if (papelizSyncEngine === null || !hasPapelizSyncVaultAdapterWholeFileAccess(papelizVaultAdapter)) return
  void papelizVaultAdapter
    .listSyncableVaultFileStats()
    .then((syncableVaultFileStats) => {
      for (const { vaultFileRelativePath } of syncableVaultFileStats) {
        if (isVaultRelativePathInsideFolder(vaultFileRelativePath, copiedVaultFolderRelativePath)) papelizSyncEngine.reportSyncVaultFileSaved(papelizVaultId, vaultFileRelativePath)
      }
    })
    .catch(() => undefined)
}

export function reportPapelizSyncVaultNoteLeft(papelizVaultId: string, vaultNoteRelativePath: string): void {
  readPapelizSyncEngineForVault(papelizVaultId)?.reportSyncVaultNoteLeft(papelizVaultId, vaultNoteRelativePath)
}

// A rename or move made in Papeliz, sent as a rename rather than a delete and a new file. A note's question after a
// stop (note-checks/) moves with it, whether or not Sync is loaded.
export function reportPapelizSyncVaultEntryRenamed(papelizVaultId: string, fromVaultEntryRelativePath: string, toVaultEntryRelativePath: string): void {
  movePapelizNoteChecksAfterRename(papelizVaultId, fromVaultEntryRelativePath, toVaultEntryRelativePath)
  readPapelizSyncEngineForVault(papelizVaultId)?.reportSyncVaultEntryRenamed(papelizVaultId, fromVaultEntryRelativePath, toVaultEntryRelativePath)
}

// Moved to the trash in Papeliz; a note's question after a stop goes with it, so a new note at its path has none.
export function reportPapelizSyncVaultEntryMovedToTrash(papelizVaultId: string, vaultEntryRelativePath: string, vaultTrashRelativePath: string): void {
  clearPapelizNoteChecksInside(papelizVaultId, vaultEntryRelativePath)
  readPapelizSyncEngineForVault(papelizVaultId)?.reportSyncVaultEntryMovedToTrash(papelizVaultId, vaultEntryRelativePath, vaultTrashRelativePath)
}

// Leaving the tab or closing Papeliz.
export function sendWaitingPapelizSyncChangesNow(): void {
  void usePapelizSyncEngineStore.getState().papelizSyncEngine?.sendWaitingSyncChangesNow()
}
