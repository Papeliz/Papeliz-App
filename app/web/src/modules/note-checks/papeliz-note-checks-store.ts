import { create } from 'zustand'
import type { PapelizDesktopNewerLeftoverSavingFile } from '../desktop/papeliz-desktop-platform-contract'
import type { PapelizOwnNoteSave } from '../device-log/papeliz-own-note-saves'
import { isVaultRelativePathInsideFolder } from '../vault/papeliz-vault-relative-paths'
import type { PapelizSyncHeldFileReading } from '../sync/papeliz-sync-engine-contract'
import type { PapelizNoteCheckKind, PapelizNoteCheckSettledChoiceName } from './papeliz-note-checks-words'

// The notes to check in each vault, after a stop or another app touched them. Three sources feed it:
// - Sync's held files (papeliz-note-checks-sync-held-files.ts), mirrored here from the engine. An emptied note
//   asks. A zero-byte one is brought back by Papeliz at once, and asks only if that fails.
// - The notes Papeliz brought back by itself: a strip until Got It, and a label in the file list until opened.
// - On the desktop, the saving files a stop left holding newer typing (papeliz-note-checks-workspace-watch.ts).
// Nothing here is kept past this run: Sync holds its files until they're settled, and a saving file stays on
// the disk until its choice is made or its check ends, then goes to the vault's trash. A note renamed or moved, in
// Papeliz or by Sync, takes its check along; one deleted loses it, so a new note made at the old path never
// inherits it.

export interface PapelizNoteCheck {
  papelizVaultId: string
  vaultFileRelativePath: string
  noteCheckKind: PapelizNoteCheckKind
  // Waits for the person's choice: the file list says Check beside it, and the status bar counts it.
  isNoteCheckWaitingForChoice: boolean
}

export interface PapelizBroughtBackNote {
  papelizVaultId: string
  vaultFileRelativePath: string
  broughtBackAt: number
  // Opened since: the file list's label goes, and the strip stays until Got It.
  isOpenedSinceBroughtBack: boolean
}

export interface PapelizNoteCheckNewerLeftover extends PapelizDesktopNewerLeftoverSavingFile {
  papelizVaultId: string
  // The vault's folder on disk, whose `.trash/` the saving file goes to once its choice is made.
  desktopVaultFolderPath: string
  // Where the note was when its saving file was found; a rename since moves `vaultFileRelativePath` only. The
  // saving file keeps its own path.
  vaultFileRelativePathAtFind: string
  // When the finder began to look (milliseconds since 1970), and Papeliz's own latest save of the note since then:
  // the note must still be as the finder saw it, or as that save left it.
  noteCheckFindStartedAt: number
  latestOwnNoteSave: PapelizOwnNoteSave | null
  // A save in Papeliz took in another app's change since (the workspace merges one found on the disk into the
  // person's typing): the note changed outside Papeliz, so the question ends at its next judging.
  hasSaveTakenInOutsideChange: boolean
}

// A choice that didn't go through, for its note's card: which choice, and why, in words for the person.
export interface PapelizNoteCheckChoiceFailure {
  papelizVaultId: string
  vaultFileRelativePath: string
  failedNoteCheckChoiceName: PapelizNoteCheckSettledChoiceName
  noteCheckFailureReason: string
}

// A zero-byte file Papeliz is bringing back right now, or one whose bring-back failed (then it asks).
export type PapelizZeroByteRestoreState = 'restoring' | 'failed'

export interface PapelizNoteChecksState {
  syncHeldFilesByVaultId: Readonly<Record<string, readonly PapelizSyncHeldFileReading[]>>
  zeroByteRestoreStatesByHeldFileKey: Readonly<Record<string, PapelizZeroByteRestoreState>>
  broughtBackNotesByNoteCheckKey: Readonly<Record<string, PapelizBroughtBackNote>>
  newerLeftoversByNoteCheckKey: Readonly<Record<string, PapelizNoteCheckNewerLeftover>>
  // Choices pressed and not answered yet, so a strip's buttons can't be pressed twice.
  noteCheckKeysBeingSettled: readonly string[]
  // The last choice that didn't go through on each note's card. It stays while the next try runs, and goes when a try
  // succeeds or the note's check ends.
  noteCheckChoiceFailuresByNoteCheckKey: Readonly<Record<string, PapelizNoteCheckChoiceFailure>>
  // Counts the presses of the status bar's count: a card put away with Not Now comes back at the next one, as it does
  // when its note is opened again.
  noteCheckCardsShownAgainCount: number
}

export function makePapelizNoteCheckKey(papelizVaultId: string, vaultFileRelativePath: string): string {
  return `${papelizVaultId}\n${vaultFileRelativePath}`
}

// A hold, by the moment it began: a file held again later is a new hold, brought back by itself again.
export function makePapelizSyncHeldFileKey(papelizVaultId: string, syncHeldFile: PapelizSyncHeldFileReading): string {
  return `${papelizVaultId}\n${syncHeldFile.vaultFileRelativePath}\n${syncHeldFile.syncFileHeldAt}`
}

export const papelizNoteChecksFirstState: PapelizNoteChecksState = {
  syncHeldFilesByVaultId: {},
  zeroByteRestoreStatesByHeldFileKey: {},
  broughtBackNotesByNoteCheckKey: {},
  newerLeftoversByNoteCheckKey: {},
  noteCheckKeysBeingSettled: [],
  noteCheckChoiceFailuresByNoteCheckKey: {},
  noteCheckCardsShownAgainCount: 0,
}

export const usePapelizNoteChecksStore = create<PapelizNoteChecksState>()(() => papelizNoteChecksFirstState)

// A failure belongs to its note's check: once the check ends (Sync brought the note back by itself, say), the failure
// goes too, so a later check of the same note starts without it.
usePapelizNoteChecksStore.subscribe((noteChecksState) => {
  const endedCheckFailureKeys = Object.entries(noteChecksState.noteCheckChoiceFailuresByNoteCheckKey)
    .filter(([, noteCheckChoiceFailure]) => findPapelizNoteCheck(noteChecksState, noteCheckChoiceFailure.papelizVaultId, noteCheckChoiceFailure.vaultFileRelativePath) === null)
    .map(([noteCheckKey]) => noteCheckKey)
  if (endedCheckFailureKeys.length === 0) return
  usePapelizNoteChecksStore.setState((laterNoteChecksState) => {
    const noteCheckChoiceFailuresByNoteCheckKey = { ...laterNoteChecksState.noteCheckChoiceFailuresByNoteCheckKey }
    for (const endedCheckFailureKey of endedCheckFailureKeys) delete noteCheckChoiceFailuresByNoteCheckKey[endedCheckFailureKey]
    return { noteCheckChoiceFailuresByNoteCheckKey }
  })
})

// What one file shows, by these rules, first match first: a note Sync keeps from going up (emptied, or zero
// bytes Papeliz couldn't bring back) asks; newer typing a stop left asks; a note brought back by itself tells.
// A zero-byte note Papeliz is still bringing back shows nothing yet.
function findPapelizNoteCheckKind(
  noteChecksState: PapelizNoteChecksState,
  papelizVaultId: string,
  vaultFileRelativePath: string,
  syncHeldFile: PapelizSyncHeldFileReading | undefined,
): PapelizNoteCheckKind | null {
  if (syncHeldFile?.syncHeldFileDamageKind === 'emptied') return 'emptied'
  if (syncHeldFile?.syncHeldFileDamageKind === 'zero-filled') {
    const zeroByteRestoreState = noteChecksState.zeroByteRestoreStatesByHeldFileKey[makePapelizSyncHeldFileKey(papelizVaultId, syncHeldFile)]
    if (zeroByteRestoreState === 'failed') return 'damaged-by-power-cut'
  }
  const noteCheckKey = makePapelizNoteCheckKey(papelizVaultId, vaultFileRelativePath)
  if (noteChecksState.newerLeftoversByNoteCheckKey[noteCheckKey] !== undefined) return 'newer-changes'
  if (syncHeldFile === undefined && noteChecksState.broughtBackNotesByNoteCheckKey[noteCheckKey] !== undefined) return 'brought-back-after-power-cut'
  return null
}

// Held by Sync as zero bytes, and not brought back yet: the editor shows the note read-only (papeliz-note-area.tsx), so
// no typing lands on its zero bytes, which a save would then send to every device.
export function isPapelizNoteHeldAsZeroBytes(noteChecksState: PapelizNoteChecksState, papelizVaultId: string, vaultFileRelativePath: string): boolean {
  return (noteChecksState.syncHeldFilesByVaultId[papelizVaultId] ?? []).some(
    (syncHeldFile) => syncHeldFile.vaultFileRelativePath === vaultFileRelativePath && syncHeldFile.syncHeldFileDamageKind === 'zero-filled',
  )
}

export function usePapelizIsNoteHeldAsZeroBytes(papelizVaultId: string | null, vaultFileRelativePath: string | null): boolean {
  return usePapelizNoteChecksStore(
    (noteChecksState) => papelizVaultId !== null && vaultFileRelativePath !== null && isPapelizNoteHeldAsZeroBytes(noteChecksState, papelizVaultId, vaultFileRelativePath),
  )
}

// Every note to check in a vault, by its path.
export function listPapelizNoteChecks(noteChecksState: PapelizNoteChecksState, papelizVaultId: string): PapelizNoteCheck[] {
  const syncHeldFilesByPath = new Map((noteChecksState.syncHeldFilesByVaultId[papelizVaultId] ?? []).map((syncHeldFile) => [syncHeldFile.vaultFileRelativePath, syncHeldFile]))
  const vaultFileRelativePaths = new Set<string>(syncHeldFilesByPath.keys())
  for (const noteCheckSource of [noteChecksState.newerLeftoversByNoteCheckKey, noteChecksState.broughtBackNotesByNoteCheckKey]) {
    for (const noteCheckSourceItem of Object.values(noteCheckSource)) {
      if (noteCheckSourceItem.papelizVaultId === papelizVaultId) vaultFileRelativePaths.add(noteCheckSourceItem.vaultFileRelativePath)
    }
  }
  const noteChecks: PapelizNoteCheck[] = []
  for (const vaultFileRelativePath of [...vaultFileRelativePaths].sort((firstPath, secondPath) => firstPath.localeCompare(secondPath))) {
    const noteCheckKind = findPapelizNoteCheckKind(noteChecksState, papelizVaultId, vaultFileRelativePath, syncHeldFilesByPath.get(vaultFileRelativePath))
    if (noteCheckKind === null) continue
    noteChecks.push({ papelizVaultId, vaultFileRelativePath, noteCheckKind, isNoteCheckWaitingForChoice: noteCheckKind !== 'brought-back-after-power-cut' })
  }
  return noteChecks
}

export function findPapelizNoteCheck(noteChecksState: PapelizNoteChecksState, papelizVaultId: string, vaultFileRelativePath: string): PapelizNoteCheck | null {
  const syncHeldFile = noteChecksState.syncHeldFilesByVaultId[papelizVaultId]?.find((heldFile) => heldFile.vaultFileRelativePath === vaultFileRelativePath)
  const noteCheckKind = findPapelizNoteCheckKind(noteChecksState, papelizVaultId, vaultFileRelativePath, syncHeldFile)
  return noteCheckKind === null ? null : { papelizVaultId, vaultFileRelativePath, noteCheckKind, isNoteCheckWaitingForChoice: noteCheckKind !== 'brought-back-after-power-cut' }
}

// The file list's label: Check for a note that waits, Brought Back for one brought back by itself and not opened
// since, or none.
export function findPapelizNoteCheckFileListLabelKind(
  noteChecksState: PapelizNoteChecksState,
  papelizVaultId: string,
  vaultFileRelativePath: string,
): 'waiting-for-choice' | 'brought-back' | null {
  const noteCheck = findPapelizNoteCheck(noteChecksState, papelizVaultId, vaultFileRelativePath)
  if (noteCheck === null) return null
  if (noteCheck.isNoteCheckWaitingForChoice) return 'waiting-for-choice'
  const broughtBackNote = noteChecksState.broughtBackNotesByNoteCheckKey[makePapelizNoteCheckKey(papelizVaultId, vaultFileRelativePath)]
  return broughtBackNote !== undefined && !broughtBackNote.isOpenedSinceBroughtBack ? 'brought-back' : null
}

// The notes that wait for a choice, for the status bar's count and its press: only those the file list shows (given
// as `listedVaultFileRelativePaths`), so the press never opens a hidden file or an attachment as text.
export function listPapelizNotesWaitingForChoice(
  noteChecksState: PapelizNoteChecksState,
  papelizVaultId: string,
  listedVaultFileRelativePaths?: ReadonlySet<string>,
): string[] {
  return listPapelizNoteChecks(noteChecksState, papelizVaultId)
    .filter((noteCheck) => noteCheck.isNoteCheckWaitingForChoice)
    .map((noteCheck) => noteCheck.vaultFileRelativePath)
    .filter((vaultFileRelativePath) => listedVaultFileRelativePaths === undefined || listedVaultFileRelativePaths.has(vaultFileRelativePath))
}

// The note after the open one among those waiting, wrapping round; the first when the open one isn't among them.
export function pickPapelizNextNoteToCheck(vaultFileRelativePathsWaiting: readonly string[], openVaultFileRelativePath: string | null): string | null {
  if (vaultFileRelativePathsWaiting.length === 0) return null
  const openNoteIndex = openVaultFileRelativePath === null ? -1 : vaultFileRelativePathsWaiting.indexOf(openVaultFileRelativePath)
  return vaultFileRelativePathsWaiting[(openNoteIndex + 1) % vaultFileRelativePathsWaiting.length] ?? null
}

// ---- Changes to the store. ----

// The status bar's count was pressed: every card put away with Not Now shows again.
export function showPapelizNoteCheckCardsAgain(): void {
  usePapelizNoteChecksStore.setState((noteChecksState) => ({ noteCheckCardsShownAgainCount: noteChecksState.noteCheckCardsShownAgainCount + 1 }))
}

export function setPapelizNoteChecksSyncHeldFiles(syncHeldFilesByVaultId: Record<string, readonly PapelizSyncHeldFileReading[]>): void {
  usePapelizNoteChecksStore.setState({ syncHeldFilesByVaultId })
}

export function setPapelizZeroByteRestoreState(heldFileKey: string, zeroByteRestoreState: PapelizZeroByteRestoreState | null): void {
  usePapelizNoteChecksStore.setState((noteChecksState) => {
    const zeroByteRestoreStatesByHeldFileKey = { ...noteChecksState.zeroByteRestoreStatesByHeldFileKey }
    if (zeroByteRestoreState === null) delete zeroByteRestoreStatesByHeldFileKey[heldFileKey]
    else zeroByteRestoreStatesByHeldFileKey[heldFileKey] = zeroByteRestoreState
    return { zeroByteRestoreStatesByHeldFileKey }
  })
}

export function notePapelizNoteBroughtBack(papelizVaultId: string, vaultFileRelativePath: string, isOpenNow: boolean, broughtBackAt = Date.now()): void {
  usePapelizNoteChecksStore.setState((noteChecksState) => ({
    broughtBackNotesByNoteCheckKey: {
      ...noteChecksState.broughtBackNotesByNoteCheckKey,
      [makePapelizNoteCheckKey(papelizVaultId, vaultFileRelativePath)]: { papelizVaultId, vaultFileRelativePath, broughtBackAt, isOpenedSinceBroughtBack: isOpenNow },
    },
  }))
}

// The note is open: a brought-back note's label goes (its strip stays until Got It).
export function notePapelizNoteOpenedForNoteChecks(papelizVaultId: string, vaultFileRelativePath: string): void {
  const noteCheckKey = makePapelizNoteCheckKey(papelizVaultId, vaultFileRelativePath)
  const broughtBackNote = usePapelizNoteChecksStore.getState().broughtBackNotesByNoteCheckKey[noteCheckKey]
  if (broughtBackNote === undefined || broughtBackNote.isOpenedSinceBroughtBack) return
  usePapelizNoteChecksStore.setState((noteChecksState) => ({
    broughtBackNotesByNoteCheckKey: { ...noteChecksState.broughtBackNotesByNoteCheckKey, [noteCheckKey]: { ...broughtBackNote, isOpenedSinceBroughtBack: true } },
  }))
}

// Got It.
export function dismissPapelizBroughtBackNote(papelizVaultId: string, vaultFileRelativePath: string): void {
  usePapelizNoteChecksStore.setState((noteChecksState) => {
    const broughtBackNotesByNoteCheckKey = { ...noteChecksState.broughtBackNotesByNoteCheckKey }
    delete broughtBackNotesByNoteCheckKey[makePapelizNoteCheckKey(papelizVaultId, vaultFileRelativePath)]
    return { broughtBackNotesByNoteCheckKey }
  })
}

// The open vault's newer typing found on the desktop, replacing what an earlier look found for it. Each note's own
// latest save since the finder began to look comes with it.
export function setPapelizNoteChecksNewerLeftovers(
  papelizVaultId: string,
  desktopVaultFolderPath: string,
  newerLeftoverSavingFiles: readonly PapelizDesktopNewerLeftoverSavingFile[],
  noteCheckFindStartedAt: number,
  readLatestOwnNoteSaveSinceFind: (vaultFileRelativePath: string) => PapelizOwnNoteSave | null,
): void {
  usePapelizNoteChecksStore.setState((noteChecksState) => {
    const newerLeftoversByNoteCheckKey: Record<string, PapelizNoteCheckNewerLeftover> = {}
    for (const [noteCheckKey, newerLeftover] of Object.entries(noteChecksState.newerLeftoversByNoteCheckKey)) {
      if (newerLeftover.papelizVaultId !== papelizVaultId) newerLeftoversByNoteCheckKey[noteCheckKey] = newerLeftover
    }
    for (const newerLeftoverSavingFile of newerLeftoverSavingFiles) {
      newerLeftoversByNoteCheckKey[makePapelizNoteCheckKey(papelizVaultId, newerLeftoverSavingFile.vaultFileRelativePath)] = {
        ...newerLeftoverSavingFile,
        papelizVaultId,
        desktopVaultFolderPath,
        vaultFileRelativePathAtFind: newerLeftoverSavingFile.vaultFileRelativePath,
        noteCheckFindStartedAt,
        latestOwnNoteSave: readLatestOwnNoteSaveSinceFind(newerLeftoverSavingFile.vaultFileRelativePath),
        hasSaveTakenInOutsideChange: false,
      }
    }
    return { newerLeftoversByNoteCheckKey }
  })
}

// A vault opens (again): what was found for it before goes, before anything is looked for afresh.
export function clearPapelizNoteChecksNewerLeftoversOfVault(papelizVaultId: string): void {
  usePapelizNoteChecksStore.setState((noteChecksState) => ({
    newerLeftoversByNoteCheckKey: Object.fromEntries(
      Object.entries(noteChecksState.newerLeftoversByNoteCheckKey).filter(([, newerLeftover]) => newerLeftover.papelizVaultId !== papelizVaultId),
    ),
  }))
}

// The path a rename or move gives a note at or inside `fromVaultEntryRelativePath`, or null when it isn't there.
function readPapelizPathAfterRename(vaultFileRelativePath: string, fromVaultEntryRelativePath: string, toVaultEntryRelativePath: string): string | null {
  if (vaultFileRelativePath === fromVaultEntryRelativePath) return toVaultEntryRelativePath
  if (!isVaultRelativePathInsideFolder(vaultFileRelativePath, fromVaultEntryRelativePath)) return null
  return `${toVaultEntryRelativePath}${vaultFileRelativePath.slice(fromVaultEntryRelativePath.length)}`
}

// A note or a folder renamed or moved, in Papeliz or by Sync: its checks move with it.
export function movePapelizNoteChecksAfterRename(papelizVaultId: string, fromVaultEntryRelativePath: string, toVaultEntryRelativePath: string): void {
  usePapelizNoteChecksStore.setState((noteChecksState) => {
    const moveKeyedNoteChecks = <NoteCheckItem extends { papelizVaultId: string; vaultFileRelativePath: string }>(noteChecksByKey: Readonly<Record<string, NoteCheckItem>>) =>
      Object.fromEntries(
        Object.values(noteChecksByKey).map((noteCheckItem) => {
          const movedVaultFileRelativePath =
            noteCheckItem.papelizVaultId === papelizVaultId ? readPapelizPathAfterRename(noteCheckItem.vaultFileRelativePath, fromVaultEntryRelativePath, toVaultEntryRelativePath) : null
          const movedNoteCheckItem = movedVaultFileRelativePath === null ? noteCheckItem : { ...noteCheckItem, vaultFileRelativePath: movedVaultFileRelativePath }
          return [makePapelizNoteCheckKey(movedNoteCheckItem.papelizVaultId, movedNoteCheckItem.vaultFileRelativePath), movedNoteCheckItem]
        }),
      )
    return {
      newerLeftoversByNoteCheckKey: moveKeyedNoteChecks(noteChecksState.newerLeftoversByNoteCheckKey),
      broughtBackNotesByNoteCheckKey: moveKeyedNoteChecks(noteChecksState.broughtBackNotesByNoteCheckKey),
      noteCheckChoiceFailuresByNoteCheckKey: {},
    }
  })
}

// A note or a folder moved to the trash, in Papeliz or by Sync: its checks go.
export function clearPapelizNoteChecksInside(papelizVaultId: string, vaultEntryRelativePath: string): void {
  const isNoteCheckInside = (noteCheckItem: { papelizVaultId: string; vaultFileRelativePath: string }) =>
    noteCheckItem.papelizVaultId === papelizVaultId &&
    (noteCheckItem.vaultFileRelativePath === vaultEntryRelativePath || isVaultRelativePathInsideFolder(noteCheckItem.vaultFileRelativePath, vaultEntryRelativePath))
  usePapelizNoteChecksStore.setState((noteChecksState) => ({
    newerLeftoversByNoteCheckKey: Object.fromEntries(Object.entries(noteChecksState.newerLeftoversByNoteCheckKey).filter(([, noteCheckItem]) => !isNoteCheckInside(noteCheckItem))),
    broughtBackNotesByNoteCheckKey: Object.fromEntries(Object.entries(noteChecksState.broughtBackNotesByNoteCheckKey).filter(([, noteCheckItem]) => !isNoteCheckInside(noteCheckItem))),
  }))
}

// Papeliz saved the note: its check, if it has one, now expects the note as that save left it.
export function notePapelizNoteCheckOwnNoteSave(papelizVaultId: string, vaultFileRelativePath: string, ownNoteSave: PapelizOwnNoteSave): void {
  const noteCheckKey = makePapelizNoteCheckKey(papelizVaultId, vaultFileRelativePath)
  const newerLeftover = usePapelizNoteChecksStore.getState().newerLeftoversByNoteCheckKey[noteCheckKey]
  if (newerLeftover === undefined) return
  usePapelizNoteChecksStore.setState((noteChecksState) => ({
    newerLeftoversByNoteCheckKey: { ...noteChecksState.newerLeftoversByNoteCheckKey, [noteCheckKey]: { ...newerLeftover, latestOwnNoteSave: ownNoteSave } },
  }))
}

// A save of the note in Papeliz took in another app's change (papeliz-workspace-store.ts, before the save is kept as
// Papeliz's own): its question, if it has one, ends at its next judging.
export function notePapelizNoteCheckSaveTookInOutsideChange(papelizVaultId: string, vaultFileRelativePath: string): void {
  const noteCheckKey = makePapelizNoteCheckKey(papelizVaultId, vaultFileRelativePath)
  const newerLeftover = usePapelizNoteChecksStore.getState().newerLeftoversByNoteCheckKey[noteCheckKey]
  if (newerLeftover === undefined) return
  usePapelizNoteChecksStore.setState((noteChecksState) => ({
    newerLeftoversByNoteCheckKey: { ...noteChecksState.newerLeftoversByNoteCheckKey, [noteCheckKey]: { ...newerLeftover, hasSaveTakenInOutsideChange: true } },
  }))
}

export function removePapelizNoteCheckNewerLeftover(papelizVaultId: string, vaultFileRelativePath: string): void {
  usePapelizNoteChecksStore.setState((noteChecksState) => {
    const newerLeftoversByNoteCheckKey = { ...noteChecksState.newerLeftoversByNoteCheckKey }
    delete newerLeftoversByNoteCheckKey[makePapelizNoteCheckKey(papelizVaultId, vaultFileRelativePath)]
    return { newerLeftoversByNoteCheckKey }
  })
}

// Runs one choice for a note: its buttons wait meanwhile, and a choice that fails leaves its reason for the card. An
// earlier failure stays while the try runs (the card hides its row meanwhile and keeps its Try Again), and is replaced
// by the try's own failure or goes when the try succeeds.
export async function settlePapelizNoteCheckChoice(
  papelizVaultId: string,
  vaultFileRelativePath: string,
  noteCheckChoiceName: PapelizNoteCheckSettledChoiceName,
  runNoteCheckChoice: () => Promise<{ noteCheckFailureReason: string } | null>,
): Promise<void> {
  const noteCheckKey = makePapelizNoteCheckKey(papelizVaultId, vaultFileRelativePath)
  if (usePapelizNoteChecksStore.getState().noteCheckKeysBeingSettled.includes(noteCheckKey)) return
  usePapelizNoteChecksStore.setState((noteChecksState) => ({ noteCheckKeysBeingSettled: [...noteChecksState.noteCheckKeysBeingSettled, noteCheckKey] }))
  let noteCheckChoiceFailure: { noteCheckFailureReason: string } | null = null
  try {
    noteCheckChoiceFailure = await runNoteCheckChoice()
  } finally {
    usePapelizNoteChecksStore.setState((noteChecksState) => {
      const noteCheckChoiceFailuresByNoteCheckKey = { ...noteChecksState.noteCheckChoiceFailuresByNoteCheckKey }
      if (noteCheckChoiceFailure === null) delete noteCheckChoiceFailuresByNoteCheckKey[noteCheckKey]
      else {
        noteCheckChoiceFailuresByNoteCheckKey[noteCheckKey] = {
          papelizVaultId,
          vaultFileRelativePath,
          failedNoteCheckChoiceName: noteCheckChoiceName,
          noteCheckFailureReason: noteCheckChoiceFailure.noteCheckFailureReason,
        }
      }
      return { noteCheckKeysBeingSettled: noteChecksState.noteCheckKeysBeingSettled.filter((settledKey) => settledKey !== noteCheckKey), noteCheckChoiceFailuresByNoteCheckKey }
    })
  }
}
