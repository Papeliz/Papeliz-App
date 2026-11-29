import {
  deletePapelizBrowserDatabaseRecord,
  isPapelizBrowserDatabaseAvailable,
  papelizNoteRecoveryDraftsStoreName,
  putPapelizBrowserDatabaseRecord,
  readAllPapelizBrowserDatabaseRecords,
  readPapelizBrowserDatabaseRecord,
} from '../browser-database/papeliz-browser-database'
import { isVaultRelativePathInsideFolder, replaceVaultRelativePathPrefix } from '../vault/papeliz-vault-relative-paths'
import { isPapelizEyePreviewerVaultId } from './papeliz-eye-previewer-vault-id'

// Recovery copies of what was typed in a note and not saved yet, kept in this browser, so a crash, a
// closed tab or a save that keeps failing (the folder's permission gone, a full disk) loses nothing.
// A copy is written 1 s after typing stops, at least every 2 s while it goes on, and at once when the
// tab is hidden or put away; it is cleared once the note is saved. Opening the note again offers it
// back. A folder on disk and a browser vault have them: the sample vault starts afresh anyway.

export const papelizNoteRecoveryDraftAfterTypingStopsMilliseconds = 1000
export const papelizNoteRecoveryDraftWhileTypingMilliseconds = 2000

export interface PapelizNoteRecoveryDraft {
  // `papelizVaultId` and the note's path, one copy per note.
  noteRecoveryDraftKey: string
  papelizVaultId: string
  vaultNoteRelativePath: string
  // What was typed, and the saved version it was typed on.
  recoveryDraftVaultNoteText: string
  recoveryDraftBaseVaultNoteText: string
  recoveryDraftWrittenAt: string
}

export interface PapelizNoteRecoveryDraftMovePlan {
  fromVaultNoteRelativePath: string
  toVaultNoteRelativePath: string
  movedNoteRecoveryDraft: PapelizNoteRecoveryDraft
}

export interface PapelizNoteRecoveryDraftStorage {
  listPapelizNoteRecoveryDraftsOfVault: (papelizVaultId: string) => Promise<PapelizNoteRecoveryDraft[]>
  writePapelizNoteRecoveryDraft: (
    papelizVaultId: string,
    vaultNoteRelativePath: string,
    recoveryDraftVaultNoteText: string,
    recoveryDraftBaseVaultNoteText: string,
    recoveryDraftWrittenAt?: string,
  ) => Promise<void>
  deletePapelizNoteRecoveryDraft: (papelizVaultId: string, vaultNoteRelativePath: string) => Promise<void>
}

export function buildPapelizNoteRecoveryDraftKey(papelizVaultId: string, vaultNoteRelativePath: string): string {
  return `${papelizVaultId}\n${vaultNoteRelativePath}`
}

export async function writePapelizNoteRecoveryDraft(
  papelizVaultId: string,
  vaultNoteRelativePath: string,
  recoveryDraftVaultNoteText: string,
  recoveryDraftBaseVaultNoteText: string,
  recoveryDraftWrittenAt: string = new Date().toISOString(),
): Promise<void> {
  // The eye previewer's made-up vault keeps nothing in this browser.
  if (!isPapelizBrowserDatabaseAvailable() || isPapelizEyePreviewerVaultId(papelizVaultId)) return
  await putPapelizBrowserDatabaseRecord<PapelizNoteRecoveryDraft>(
    papelizNoteRecoveryDraftsStoreName,
    {
      noteRecoveryDraftKey: buildPapelizNoteRecoveryDraftKey(papelizVaultId, vaultNoteRelativePath),
      papelizVaultId,
      vaultNoteRelativePath,
      recoveryDraftVaultNoteText,
      recoveryDraftBaseVaultNoteText,
      recoveryDraftWrittenAt,
    },
    { transactionDurability: 'strict' },
  )
}

export async function readPapelizNoteRecoveryDraft(papelizVaultId: string, vaultNoteRelativePath: string): Promise<PapelizNoteRecoveryDraft | null> {
  if (!isPapelizBrowserDatabaseAvailable() || isPapelizEyePreviewerVaultId(papelizVaultId)) return null
  return (
    (await readPapelizBrowserDatabaseRecord<PapelizNoteRecoveryDraft>(
      papelizNoteRecoveryDraftsStoreName,
      buildPapelizNoteRecoveryDraftKey(papelizVaultId, vaultNoteRelativePath),
    ).catch(() => undefined)) ?? null
  )
}

// Every copy this browser keeps for one vault: a change to End-to-end takes them all in first, as the vault keeps none
// once it's End-to-end.
export async function listPapelizNoteRecoveryDraftsOfVault(papelizVaultId: string): Promise<PapelizNoteRecoveryDraft[]> {
  if (!isPapelizBrowserDatabaseAvailable() || isPapelizEyePreviewerVaultId(papelizVaultId)) return []
  const noteRecoveryDrafts = await readAllPapelizBrowserDatabaseRecords<PapelizNoteRecoveryDraft>(papelizNoteRecoveryDraftsStoreName)
  return noteRecoveryDrafts.filter((noteRecoveryDraft) => noteRecoveryDraft.papelizVaultId === papelizVaultId)
}

export async function deletePapelizNoteRecoveryDraft(papelizVaultId: string, vaultNoteRelativePath: string): Promise<void> {
  if (!isPapelizBrowserDatabaseAvailable() || isPapelizEyePreviewerVaultId(papelizVaultId)) return
  await deletePapelizBrowserDatabaseRecord(
    papelizNoteRecoveryDraftsStoreName,
    buildPapelizNoteRecoveryDraftKey(papelizVaultId, vaultNoteRelativePath),
    { transactionDurability: 'strict' },
  )
}

// Every recovery copy belonging to a note or to any note inside a folder.
export function listPapelizNoteRecoveryDraftsInside(
  noteRecoveryDrafts: readonly PapelizNoteRecoveryDraft[],
  vaultEntryRelativePath: string,
): PapelizNoteRecoveryDraft[] {
  if (vaultEntryRelativePath.length === 0) return []
  return noteRecoveryDrafts.filter((noteRecoveryDraft) => isVaultRelativePathInsideFolder(noteRecoveryDraft.vaultNoteRelativePath, vaultEntryRelativePath))
}

// Plans how stored recovery copies follow a renamed or moved note or folder.
export function planPapelizNoteRecoveryDraftMoves(
  noteRecoveryDrafts: readonly PapelizNoteRecoveryDraft[],
  fromVaultEntryRelativePath: string,
  toVaultEntryRelativePath: string,
): PapelizNoteRecoveryDraftMovePlan[] {
  if (fromVaultEntryRelativePath.length === 0 || fromVaultEntryRelativePath === toVaultEntryRelativePath) return []
  return listPapelizNoteRecoveryDraftsInside(noteRecoveryDrafts, fromVaultEntryRelativePath).map((noteRecoveryDraft) => {
    const toVaultNoteRelativePath = replaceVaultRelativePathPrefix(
      noteRecoveryDraft.vaultNoteRelativePath,
      fromVaultEntryRelativePath,
      toVaultEntryRelativePath,
    )
    return {
      fromVaultNoteRelativePath: noteRecoveryDraft.vaultNoteRelativePath,
      toVaultNoteRelativePath,
      movedNoteRecoveryDraft: {
        ...noteRecoveryDraft,
        noteRecoveryDraftKey: buildPapelizNoteRecoveryDraftKey(noteRecoveryDraft.papelizVaultId, toVaultNoteRelativePath),
        vaultNoteRelativePath: toVaultNoteRelativePath,
      },
    }
  })
}

const defaultPapelizNoteRecoveryDraftStorage: PapelizNoteRecoveryDraftStorage = {
  listPapelizNoteRecoveryDraftsOfVault,
  writePapelizNoteRecoveryDraft,
  deletePapelizNoteRecoveryDraft,
}

// Carries any recovery copies at or inside a renamed or moved entry to their new paths, writing the
// destination copies first so an interruption cannot drop unsaved typing before removing old paths.
export async function carryPapelizNoteRecoveryDraftsThroughMove(
  papelizVaultId: string,
  fromVaultEntryRelativePath: string,
  toVaultEntryRelativePath: string,
  recoveryDraftStorage: PapelizNoteRecoveryDraftStorage = defaultPapelizNoteRecoveryDraftStorage,
): Promise<void> {
  if (fromVaultEntryRelativePath.length === 0 || fromVaultEntryRelativePath === toVaultEntryRelativePath) return
  const noteRecoveryDrafts = await recoveryDraftStorage.listPapelizNoteRecoveryDraftsOfVault(papelizVaultId)
  const recoveryDraftMovePlans = planPapelizNoteRecoveryDraftMoves(noteRecoveryDrafts, fromVaultEntryRelativePath, toVaultEntryRelativePath)
  if (recoveryDraftMovePlans.length === 0) return
  const destinationVaultNoteRelativePaths = new Set(recoveryDraftMovePlans.map((movePlan) => movePlan.toVaultNoteRelativePath))
  for (const movePlan of recoveryDraftMovePlans) {
    await recoveryDraftStorage.writePapelizNoteRecoveryDraft(
      papelizVaultId,
      movePlan.toVaultNoteRelativePath,
      movePlan.movedNoteRecoveryDraft.recoveryDraftVaultNoteText,
      movePlan.movedNoteRecoveryDraft.recoveryDraftBaseVaultNoteText,
      movePlan.movedNoteRecoveryDraft.recoveryDraftWrittenAt,
    )
  }
  for (const movePlan of recoveryDraftMovePlans) {
    if (destinationVaultNoteRelativePaths.has(movePlan.fromVaultNoteRelativePath)) continue
    await recoveryDraftStorage.deletePapelizNoteRecoveryDraft(papelizVaultId, movePlan.fromVaultNoteRelativePath)
  }
}

// Removes every recovery copy at or inside a trashed note or folder so old paths are never left behind.
export async function deletePapelizNoteRecoveryDraftsInside(
  papelizVaultId: string,
  vaultEntryRelativePath: string,
  recoveryDraftStorage: Pick<PapelizNoteRecoveryDraftStorage, 'listPapelizNoteRecoveryDraftsOfVault' | 'deletePapelizNoteRecoveryDraft'> = defaultPapelizNoteRecoveryDraftStorage,
): Promise<void> {
  if (vaultEntryRelativePath.length === 0) return
  const noteRecoveryDrafts = await recoveryDraftStorage.listPapelizNoteRecoveryDraftsOfVault(papelizVaultId)
  const vaultNoteRelativePathsToDelete = new Set(
    listPapelizNoteRecoveryDraftsInside(noteRecoveryDrafts, vaultEntryRelativePath).map((noteRecoveryDraft) => noteRecoveryDraft.vaultNoteRelativePath),
  )
  vaultNoteRelativePathsToDelete.add(vaultEntryRelativePath)
  for (const vaultNoteRelativePathToDelete of vaultNoteRelativePathsToDelete) {
    await recoveryDraftStorage.deletePapelizNoteRecoveryDraft(papelizVaultId, vaultNoteRelativePathToDelete)
  }
}

// Removes every recovery copy stored for one vault, used when deleting a vault or after encrypting it.
export async function deleteAllPapelizNoteRecoveryDraftsForVault(
  papelizVaultId: string,
  recoveryDraftStorage: Pick<PapelizNoteRecoveryDraftStorage, 'listPapelizNoteRecoveryDraftsOfVault' | 'deletePapelizNoteRecoveryDraft'> = defaultPapelizNoteRecoveryDraftStorage,
): Promise<void> {
  if (papelizVaultId.length === 0) return
  const noteRecoveryDrafts = await recoveryDraftStorage.listPapelizNoteRecoveryDraftsOfVault(papelizVaultId)
  for (const noteRecoveryDraft of noteRecoveryDrafts) {
    await recoveryDraftStorage.deletePapelizNoteRecoveryDraft(papelizVaultId, noteRecoveryDraft.vaultNoteRelativePath)
  }
}
