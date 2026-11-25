import type { PapelizSyncEngine, PapelizSyncEngineSnapshot, PapelizSyncHeldFileReading } from '../sync/papeliz-sync-engine-contract'
import {
  findPapelizNoteCheck,
  makePapelizSyncHeldFileKey,
  notePapelizNoteBroughtBack,
  setPapelizNoteChecksSyncHeldFiles,
  setPapelizZeroByteRestoreState,
  settlePapelizNoteCheckChoice,
  usePapelizNoteChecksStore,
} from './papeliz-note-checks-store'
import { papelizNoteCheckChoiceFailureWords } from './papeliz-note-checks-words'
import { readPapelizNoteAgainAfterNoteCheck } from './papeliz-note-checks-workspace-watch'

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
  if (describeSyncHeldFiles(syncHeldFilesByVaultId) !== describeSyncHeldFiles(usePapelizNoteChecksStore.getState().syncHeldFilesByVaultId)) {
    setPapelizNoteChecksSyncHeldFiles(syncHeldFilesByVaultId)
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
// devices have it.
export function getPapelizHeldNoteBack(papelizVaultId: string, vaultFileRelativePath: string): Promise<void> {
  return settlePapelizNoteCheckChoice(papelizVaultId, vaultFileRelativePath, async () => {
    const isDamagedNote = findPapelizNoteCheck(usePapelizNoteChecksStore.getState(), papelizVaultId, vaultFileRelativePath)?.noteCheckKind === 'damaged-by-power-cut'
    const getItBackFailure = {
      noteCheckChoiceFailureWords: isDamagedNote ? papelizNoteCheckChoiceFailureWords.getDamagedNoteBack : papelizNoteCheckChoiceFailureWords.getItBack,
    }
    const restoreSyncHeldFile = noteChecksSyncEngine?.restoreSyncHeldFile
    if (noteChecksSyncEngine === null || restoreSyncHeldFile === undefined) return getItBackFailure
    try {
      const restoreOutcome = await restoreSyncHeldFile.call(noteChecksSyncEngine, papelizVaultId, vaultFileRelativePath)
      if (restoreOutcome.syncActionOutcome !== 'done') return getItBackFailure
      await readPapelizNoteAgainAfterNoteCheck(papelizVaultId, vaultFileRelativePath)
      return null
    } catch {
      return getItBackFailure
    }
  })
}

// Keep It Empty: the note stays as it is, and Sync sends it as any change.
export function keepPapelizHeldNoteAsItIs(papelizVaultId: string, vaultFileRelativePath: string): Promise<void> {
  return settlePapelizNoteCheckChoice(papelizVaultId, vaultFileRelativePath, async () => {
    const keepSyncHeldFileAsItIs = noteChecksSyncEngine?.keepSyncHeldFileAsItIs
    if (noteChecksSyncEngine === null || keepSyncHeldFileAsItIs === undefined) return { noteCheckChoiceFailureWords: papelizNoteCheckChoiceFailureWords.keepAsItIs }
    try {
      const keepOutcome = await keepSyncHeldFileAsItIs.call(noteChecksSyncEngine, papelizVaultId, vaultFileRelativePath)
      return keepOutcome.syncActionOutcome === 'done' ? null : { noteCheckChoiceFailureWords: papelizNoteCheckChoiceFailureWords.keepAsItIs }
    } catch {
      return { noteCheckChoiceFailureWords: papelizNoteCheckChoiceFailureWords.keepAsItIs }
    }
  })
}

// For tests: forgets the engine and the holds tried.
export function forgetPapelizNoteChecksSyncEngineForTests(): void {
  noteChecksSyncEngine = null
  zeroByteHoldsTriedThisRun.clear()
}
