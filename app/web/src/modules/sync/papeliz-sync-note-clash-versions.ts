import { mergePapelizVaultNoteText, resolvePapelizVaultNoteMerge, type PapelizMergeChunk, type PapelizVaultNoteMergeChoice } from '../vault/papeliz-vault-note-merge'

// A note in conflict holds one version per device. These are the rules the conflict screens use on them,
// pure and built only on the app's own three-way merge (papeliz-vault-note-merge.ts):
// - Keep: the kept version wins every place it overlaps another version; changes that don't overlap are
//   combined from every version; a place the kept version isn't part of goes to the newest of the others.
// - Newest: the latest made, then the lowest version ID, the order the engine lists versions in.
// - Each version's first place: where it differs from another version, for the line shown under its name.

export interface PapelizSyncNoteClashVersionForKeeping {
  papelizSyncNoteClashVersionId: string
  syncNoteClashVersionMadeAt: number
  syncNoteClashVersionText: string
}

// The first place a version's lines differ from another version's, as the note reads with that version kept.
export interface PapelizSyncNoteClashVersionPlace {
  papelizSyncNoteClashVersionId: string
  // Counted from 1.
  syncNoteClashPlaceLineNumber: number
  // The version's first line at that place; null when the version removed the lines there.
  syncNoteClashPlaceLineText: string | null
  // The other places where it differs, beside this one.
  syncNoteClashMorePlaceCount: number
}

export function comparePapelizSyncNoteClashVersionsNewestFirst(
  leftVersion: Pick<PapelizSyncNoteClashVersionForKeeping, 'papelizSyncNoteClashVersionId' | 'syncNoteClashVersionMadeAt'>,
  rightVersion: Pick<PapelizSyncNoteClashVersionForKeeping, 'papelizSyncNoteClashVersionId' | 'syncNoteClashVersionMadeAt'>,
): number {
  if (leftVersion.syncNoteClashVersionMadeAt !== rightVersion.syncNoteClashVersionMadeAt) return rightVersion.syncNoteClashVersionMadeAt - leftVersion.syncNoteClashVersionMadeAt
  return leftVersion.papelizSyncNoteClashVersionId < rightVersion.papelizSyncNoteClashVersionId ? -1 : leftVersion.papelizSyncNoteClashVersionId > rightVersion.papelizSyncNoteClashVersionId ? 1 : 0
}

export function findPapelizSyncNewestNoteClashVersion<NoteClashVersion extends Pick<PapelizSyncNoteClashVersionForKeeping, 'papelizSyncNoteClashVersionId' | 'syncNoteClashVersionMadeAt'>>(
  noteClashVersions: readonly NoteClashVersion[],
): NoteClashVersion | null {
  return [...noteClashVersions].sort(comparePapelizSyncNoteClashVersionsNewestFirst)[0] ?? null
}

// The note's text with one version kept. Null when that version isn't among them.
export function buildPapelizSyncKeptNoteClashText(baseNoteText: string, noteClashVersions: readonly PapelizSyncNoteClashVersionForKeeping[], keptSyncNoteClashVersionId: string): string | null {
  const keptVersion = noteClashVersions.find((noteClashVersion) => noteClashVersion.papelizSyncNoteClashVersionId === keptSyncNoteClashVersionId)
  if (!keptVersion) return null
  const otherVersionsNewestFirst = noteClashVersions
    .filter((noteClashVersion) => noteClashVersion.papelizSyncNoteClashVersionId !== keptSyncNoteClashVersionId)
    .sort(comparePapelizSyncNoteClashVersionsNewestFirst)
  let keptNoteText = keptVersion.syncNoteClashVersionText
  for (const otherVersion of otherVersionsNewestFirst) {
    const vaultNoteMergeResult = mergePapelizVaultNoteText(baseNoteText, otherVersion.syncNoteClashVersionText, keptNoteText)
    if (vaultNoteMergeResult.mergeOutcome === 'clean') {
      keptNoteText = vaultNoteMergeResult.mergedVaultNoteText
      continue
    }
    // What is kept so far wins every place both changed.
    const keptSideByConflictId: Record<string, PapelizVaultNoteMergeChoice> = {}
    for (const mergeConflict of vaultNoteMergeResult.mergeConflicts) keptSideByConflictId[mergeConflict.mergeConflictId] = 'mine'
    keptNoteText = resolvePapelizVaultNoteMerge(vaultNoteMergeResult, keptSideByConflictId)
  }
  return keptNoteText
}

// Each version's first place, against the newest other version it differs from. A version that differs
// from none at a place is left out.
export function findPapelizSyncNoteClashVersionPlaces(baseNoteText: string, noteClashVersions: readonly PapelizSyncNoteClashVersionForKeeping[]): PapelizSyncNoteClashVersionPlace[] {
  const versionsNewestFirst = [...noteClashVersions].sort(comparePapelizSyncNoteClashVersionsNewestFirst)
  const noteClashVersionPlaces: PapelizSyncNoteClashVersionPlace[] = []
  for (const placedVersion of versionsNewestFirst) {
    for (const otherVersion of versionsNewestFirst) {
      if (otherVersion.papelizSyncNoteClashVersionId === placedVersion.papelizSyncNoteClashVersionId) continue
      const vaultNoteMergeResult = mergePapelizVaultNoteText(baseNoteText, otherVersion.syncNoteClashVersionText, placedVersion.syncNoteClashVersionText)
      if (vaultNoteMergeResult.mergeOutcome === 'clean') continue
      const conflictPlaces = readPapelizSyncMineKeptConflictPlaces(vaultNoteMergeResult.mergeChunks)
      const firstConflictPlace = conflictPlaces[0]
      if (!firstConflictPlace) continue
      noteClashVersionPlaces.push({
        papelizSyncNoteClashVersionId: placedVersion.papelizSyncNoteClashVersionId,
        syncNoteClashPlaceLineNumber: firstConflictPlace.mineKeptLineNumber,
        syncNoteClashPlaceLineText: firstConflictPlace.myFirstLine,
        syncNoteClashMorePlaceCount: conflictPlaces.length - 1,
      })
      break
    }
  }
  return noteClashVersionPlaces
}

// Where each spot starts in the note resolved with "mine" at every spot, and mine's first line there.
function readPapelizSyncMineKeptConflictPlaces(mergeChunks: readonly PapelizMergeChunk[]): { mineKeptLineNumber: number; myFirstLine: string | null }[] {
  const conflictPlaces: { mineKeptLineNumber: number; myFirstLine: string | null }[] = []
  let mineKeptLineNumber = 1
  for (const mergeChunk of mergeChunks) {
    if (mergeChunk.mergeChunkKind === 'stable') {
      mineKeptLineNumber += mergeChunk.mergeChunkLines.length
      continue
    }
    conflictPlaces.push({ mineKeptLineNumber, myFirstLine: mergeChunk.myLines[0] ?? null })
    mineKeptLineNumber += mergeChunk.myLines.length
  }
  return conflictPlaces
}
