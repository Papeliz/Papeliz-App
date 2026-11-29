import type { PapelizSyncEngine, PapelizSyncEngineSnapshot, PapelizSyncHeldFileReading } from '../sync/papeliz-sync-engine-contract'
import {
  makePapelizSyncHeldFileKey,
  notePapelizNoteBroughtBack,
  setPapelizNoteChecksSyncHeldFiles,
  setPapelizZeroByteRestoreState,
  settlePapelizNoteCheckChoice,
  usePapelizNoteChecksStore,
} from './papeliz-note-checks-store'
import { describePapelizNoteCheckSyncFailureReason } from './papeliz-note-checks-words'
import { readPapelizNoteAgainAfterNoteCheck } from './papeliz-note-checks-workspace-watch'
import { isPapelizEyePreviewerVaultId } from '../workspace/papeliz-eye-previewer-vault-id'

// Sync's held files, for the notes to check. Started once, when the Sync engine loads
// (papeliz-sync-engine-store.ts), it mirrors each synced vault's held files into the note-check store as they
// change. A file held because every byte of it is zero is brought back from Sync at once, without asking:
// nobody saves a note like that on purpose. It then tells on its strip, and asks only if bringing it back
// fails (offline, say). An emptied file always asks, since another app may have emptied it on purpose.

let noteChecksSyncEngine: PapelizSyncEngine | null = null
// Each hold is brought back by itself once in this run; a later hold of the same file is a new one.
const zeroByteHoldsTriedThisRun = new Set<string>()

function readSyncHeldFilesByVaultId(syncEngineSnapshot: PapelizSyncEngineSnapshot): Record<string, readonly PapelizSyncHeldFileReading[]> {
  const syncHeldFilesByVaultId: Record<string, readonly PapelizSyncHeldFileReading[]> = {}
  for (const syncLocalVault of syncEngineSnapshot.syncLocalVaults) {
    if (syncLocalVault.syncHeldFiles !== undefined && syncLocalVault.syncHeldFiles.length > 0) syncHeldFilesByVaultId[syncLocalVault.papelizVaultId] = syncLocalVault.syncHeldFiles
  }
  return syncHeldFilesByVaultId
}

function describeSyncHeldFiles(syncHeldFilesByVaultId: Record<string, readonly PapelizSyncHeldFileReading[]>): string {
  return Object.entries(syncHeldFilesByVaultId)
    .flatMap(([papelizVaultId, syncHeldFiles]) => syncHeldFiles.map((syncHeldFile) => `${makePapelizSyncHeldFileKey(papelizVaultId, syncHeldFile)}\n${syncHeldFile.syncHeldFileDamageKind}`))
    .sort()
    .join('\n\n')
}

async function bringBackPapelizZeroByteHeldFile(papelizSyncEngine: PapelizSyncEngine, papelizVaultId: string, syncHeldFile: PapelizSyncHeldFileReading): Promise<void> {
  const heldFileKey = makePapelizSyncHeldFileKey(papelizVaultId, syncHeldFile)
  if (papelizSyncEngine.restoreSyncHeldFile === undefined) {
    setPapelizZeroByteRestoreState(heldFileKey, 'failed')
    return
  }
  setPapelizZeroByteRestoreState(heldFileKey, 'restoring')
  let isBroughtBack: boolean
  try {
    isBroughtBack = (await papelizSyncEngine.restoreSyncHeldFile(papelizVaultId, syncHeldFile.vaultFileRelativePath)).syncActionOutcome === 'done'
  } catch {
    isBroughtBack = false
  }
  if (isBroughtBack) {
    setPapelizZeroByteRestoreState(heldFileKey, null)
    notePapelizNoteBroughtBack(papelizVaultId, syncHeldFile.vaultFileRelativePath, false)
    await readPapelizNoteAgainAfterNoteCheck(papelizVaultId, syncHeldFile.vaultFileRelativePath)
  } else {
    setPapelizZeroByteRestoreState(heldFileKey, 'failed')
  }
}

function followPapelizSyncHeldFiles(papelizSyncEngine: PapelizSyncEngine): void {
  const syncHeldFilesByVaultId = readSyncHeldFilesByVaultId(papelizSyncEngine.getSyncEngineSnapshot())
  // The eye previewer's made-up vault (development builds only) keeps the held files its state set: the engine knows
  // nothing of it.
  const previewSyncHeldFilesByVaultId = Object.fromEntries(
    Object.entries(usePapelizNoteChecksStore.getState().syncHeldFilesByVaultId).filter(([papelizVaultId]) => isPapelizEyePreviewerVaultId(papelizVaultId)),
  )
  const keptSyncHeldFilesByVaultId = { ...previewSyncHeldFilesByVaultId, ...syncHeldFilesByVaultId }
  if (describeSyncHeldFiles(keptSyncHeldFilesByVaultId) !== describeSyncHeldFiles(usePapelizNoteChecksStore.getState().syncHeldFilesByVaultId)) {
    setPapelizNoteChecksSyncHeldFiles(keptSyncHeldFilesByVaultId)
  }
  for (const [papelizVaultId, syncHeldFiles] of Object.entries(syncHeldFilesByVaultId)) {
    for (const syncHeldFile of syncHeldFiles) {
      if (syncHeldFile.syncHeldFileDamageKind !== 'zero-filled') continue
      const heldFileKey = makePapelizSyncHeldFileKey(papelizVaultId, syncHeldFile)
      if (zeroByteHoldsTriedThisRun.has(heldFileKey)) continue
      zeroByteHoldsTriedThisRun.add(heldFileKey)
      void bringBackPapelizZeroByteHeldFile(papelizSyncEngine, papelizVaultId, syncHeldFile)
    }
  }
}

// Gives back the call that stops following.
export function startPapelizNoteChecksForSyncHeldFiles(papelizSyncEngine: PapelizSyncEngine): () => void {
  noteChecksSyncEngine = papelizSyncEngine
  followPapelizSyncHeldFiles(papelizSyncEngine)
  return papelizSyncEngine.subscribeToSyncEngineSnapshot(() => followPapelizSyncHeldFiles(papelizSyncEngine))
}

// Get It Back, for an emptied note or one Papeliz couldn't bring back: Sync brings back the note as the other
// devices have it. A failure gives Sync's own words for why.
export function getPapelizHeldNoteBack(papelizVaultId: string, vaultFileRelativePath: string): Promise<void> {
  return settlePapelizNoteCheckChoice(papelizVaultId, vaultFileRelativePath, 'get-it-back', async () => {
    const restoreSyncHeldFile = noteChecksSyncEngine?.restoreSyncHeldFile
    if (noteChecksSyncEngine === null || restoreSyncHeldFile === undefined) return { noteCheckFailureReason: describePapelizNoteCheckSyncFailureReason(null) }
    try {
      const restoreOutcome = await restoreSyncHeldFile.call(noteChecksSyncEngine, papelizVaultId, vaultFileRelativePath)
      if (restoreOutcome.syncActionOutcome !== 'done') return { noteCheckFailureReason: describePapelizNoteCheckSyncFailureReason(restoreOutcome) }
      await readPapelizNoteAgainAfterNoteCheck(papelizVaultId, vaultFileRelativePath)
      return null
    } catch {
      return { noteCheckFailureReason: describePapelizNoteCheckSyncFailureReason(null) }
    }
  })
}

// Keep It Empty: the note stays as it is, and Sync sends it as any change.
export function keepPapelizHeldNoteAsItIs(papelizVaultId: string, vaultFileRelativePath: string): Promise<void> {
  return settlePapelizNoteCheckChoice(papelizVaultId, vaultFileRelativePath, 'keep-as-it-is', async () => {
    const keepSyncHeldFileAsItIs = noteChecksSyncEngine?.keepSyncHeldFileAsItIs
    if (noteChecksSyncEngine === null || keepSyncHeldFileAsItIs === undefined) return { noteCheckFailureReason: describePapelizNoteCheckSyncFailureReason(null) }
    try {
      const keepOutcome = await keepSyncHeldFileAsItIs.call(noteChecksSyncEngine, papelizVaultId, vaultFileRelativePath)
      return keepOutcome.syncActionOutcome === 'done' ? null : { noteCheckFailureReason: describePapelizNoteCheckSyncFailureReason(keepOutcome) }
    } catch {
      return { noteCheckFailureReason: describePapelizNoteCheckSyncFailureReason(null) }
    }
  })
}

// For tests: forgets the engine and the holds tried.
export function forgetPapelizNoteChecksSyncEngineForTests(): void {
  noteChecksSyncEngine = null
  zeroByteHoldsTriedThisRun.clear()
}
