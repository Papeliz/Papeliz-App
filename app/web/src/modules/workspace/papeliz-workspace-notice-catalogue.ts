import { isPapelizDesktopApp } from 'virtual:papeliz-desktop-platform-availability'
import { isPapelizMobileApp } from 'virtual:papeliz-mobile-platform-availability'
import { PapelizImportZipError } from '../export-zip/papeliz-import-zip-file-reader'
import { describePapelizFailureCode, type PapelizFailureCodeContext } from '../vault/papeliz-failure-code-words'
import { describePapelizVaultError, PapelizVaultOperationError } from '../vault/papeliz-vault-adapter'
import type { PapelizWorkspaceIssueLogRecorder, PapelizWorkspaceNoticeTone } from './papeliz-workspace-issue-log-store'

// Every workspace notice's words, in one set, by the code each has in the notice catalogue (N01 to N22 notes, F01 to
// F11 folders and vaults, B01 to B08 backups and imports, S01 to S10 Sync, L01 to L06 locks, A01 to A08 the Assistant,
// T01 to T03 templates and previews). Each gives the notice's words and its More Info window's title, line and the
// steps that fix it.
// - A success is green: a short past-tense line saying what was done.
// - A warning is amber: the situation and what follows from it.
// - An error is red: what failed and why, in one sentence ("Couldn’t … because …").
// A window never shows a note's text, a key, a passphrase or a token.

export interface PapelizWorkspaceNoticeContent {
  workspaceNoticeTone: PapelizWorkspaceNoticeTone
  workspaceNoticeWords: string
  issueWindowTitle: string
  issueWindowLine: string | null
  issueFixSteps: string[]
  // A heading of the notice's own over its steps, in place of the tone's ("How to Resolve").
  issueFixStepsHeading?: string
}

// The window titles, in Title Case like the app's other headings.
export const papelizWorkspaceNoticeWindowTitles = {
  N01: 'Your Note Was Created',
  N02: 'Couldn’t Create Your Note',
  N03: 'Your Note Was Renamed',
  N04: 'Couldn’t Rename Your Note',
  N05: 'Couldn’t Open Your Note',
  N06: 'Couldn’t Save Your Note',
  N07: 'Your Changes Couldn’t Be Saved',
  N08: 'Your Note Was Duplicated',
  N09: 'Your Note Was Copied',
  N10: 'A Copy of Your Note Was Pasted',
  N11: 'Couldn’t Copy Your Note',
  N12: 'Couldn’t Paste Your Note',
  N13: 'Your Note Was Moved',
  N14: 'Couldn’t Move Your Note',
  N15: 'Your Note Was Moved to the Trash',
  N16: 'Couldn’t Move Your Note to Trash',
  N17: 'Your Note Was Restored',
  N18: 'Couldn’t Restore Your Note',
  N19: 'Couldn’t Close Your Note',
  N20: 'Note Tab Closed Automatically',
  N21: 'Unsaved Changes Were Found',
  N22: 'Couldn’t Load Your Notes',
  F01: 'Couldn’t Create the Folder',
  F02: 'Couldn’t Open the Vault',
  F03: 'Vault Couldn’t Be Found',
  F04: 'Vault Opened Without Changes',
  F05: 'No Folder Is Currently Open',
  F06: 'Couldn’t Open the Folder',
  F07: 'Browser Storage Is Disabled',
  F08: 'Your Vault Was Deleted',
  F09: '{count} Vaults Were Deleted',
  F10: 'Couldn’t Delete {failed} of {count} Vaults',
  F11: 'Couldn’t Rename the Vault',
  F12: 'Couldn’t Open the File',
  B01: 'Your Backup Was Saved',
  B02: 'Backup Download Was Blocked',
  B03: 'Changes Since Backup {since}',
  B04: '{count} Files Imported Successfully',
  B05: '{count} Files Imported, {skipped} Skipped',
  B06: 'No Files Available to Import',
  B07: 'Couldn’t Import the File',
  B08: 'Your Template Was Imported',
  S01: 'Vault Downloaded to This Device',
  S02: 'Couldn’t Enable Sync',
  S03: 'Note Changed on 2 Devices',
  S04: 'Note Kept After Deletion Elsewhere',
  S05: 'Note Moved to Trash Elsewhere',
  S06: 'File Is Too Large to Sync',
  S07: 'Vault Removed from Sync',
  S08: 'Couldn’t Remove Vault from Sync',
  S09: 'Multiple Notes Need Review',
  S10: 'Vault Unlocked on This Device',
  L01: 'All Notes Are Currently Locked',
  L02: 'This Note Is Locked',
  L03: 'This Note’s Folder Is Locked',
  L04: 'Your Note Is Unlocked',
  L05: 'Hidden Folder Notes Are Read-Only',
  L06: 'Hidden Files Are Read-Only',
  L07: 'This File Is Read Only',
  A01: 'Couldn’t Save Your Chat',
  A02: 'Couldn’t Open Your Chat',
  A03: 'Couldn’t Save Your Plan',
  A04: 'Couldn’t Update Your Plan',
  A05: 'Couldn’t Open Your Plan',
  A06: 'Couldn’t Add More Than {limit} Files',
  A07: 'Couldn’t Read the Attached File',
  A08: 'Couldn’t Save Token Usage',
  T01: 'Vault Name Already in Use',
  T02: 'A Free Account Is Required',
  T03: 'This Is Only a Preview',
} as const

export type PapelizWorkspaceNoticeCode = keyof typeof papelizWorkspaceNoticeWindowTitles

// A title with its numbers filled in: "{count} Vaults Were Deleted" → "2 Vaults Were Deleted".
export function fillPapelizWorkspaceNoticeWindowTitle(noticeCode: PapelizWorkspaceNoticeCode, titleNumbers: Record<string, string | number> = {}): string {
  return papelizWorkspaceNoticeWindowTitles[noticeCode].replace(/\{(\w+)\}/g, (_wholeMatch, numberName: string) => String(titleNumbers[numberName] ?? ''))
}

// A note's title says "Note"; for a folder or a text file the same title says what it is.
export type PapelizWorkspaceNoticeEntryKind = 'note' | 'file' | 'folder'
function titleForPapelizWorkspaceNoticeEntry(noticeCode: PapelizWorkspaceNoticeCode, noticeEntryKind: PapelizWorkspaceNoticeEntryKind): string {
  const noteTitle = fillPapelizWorkspaceNoticeWindowTitle(noticeCode)
  if (noticeEntryKind === 'folder') return noteTitle.replace(/\bNote\b/, 'Folder')
  if (noticeEntryKind === 'file') return noteTitle.replace(/\bNote\b/, 'File')
  return noteTitle
}
const papelizWorkspaceNoticeEntryWords: Record<PapelizWorkspaceNoticeEntryKind, string> = { note: 'note', file: 'file', folder: 'folder' }

// Why something failed, read from what was caught: the clause that ends the notice's sentence ("because the disk is
// full"), the step that fixes it, and for the window the error's short kind and its message as caught.
export interface PapelizWorkspaceNoticeFailureReason {
  noticeFailureCode: string
  // The sentence people read when the failure has no short reason clause.
  noticeFailureSentence: string
  noticeReasonClause: string | null
  noticeReasonFixStep: string | null
  issueFailureCode: string
  issueFailureMessage: string
}

// A browser vault's storage in the reasons' words: browser storage on the web, App Storage in the phone app.
const papelizBrowserVaultStorageReasonWords = isPapelizMobileApp ? 'App Storage' : 'browser storage'

const papelizWorkspaceNoticeReasons: Record<string, { reasonClause: string; issueFailureCode: string; reasonFixStep: string | null }> = {
  'Disk Full': { reasonClause: 'the disk is full', issueFailureCode: 'disk-full', reasonFixStep: 'Free up space on the disk.' },
  'Browser Storage Full': { reasonClause: `${papelizBrowserVaultStorageReasonWords} is full`, issueFailureCode: 'disk-full', reasonFixStep: 'Delete vaults you no longer need from Hidden Vaults.' },
  'Not Enough Browser Storage': { reasonClause: `${papelizBrowserVaultStorageReasonWords} is full`, issueFailureCode: 'disk-full', reasonFixStep: 'Free up space on this device.' },
  'File Not Found': { reasonClause: 'it was moved or deleted', issueFailureCode: 'not-found', reasonFixStep: null },
  'Not In Vault': { reasonClause: 'it was moved or deleted', issueFailureCode: 'not-found', reasonFixStep: null },
  'Vault Not Found': { reasonClause: isPapelizMobileApp ? 'it’s no longer in App Storage' : 'it’s no longer in this browser', issueFailureCode: 'not-found', reasonFixStep: null },
  'Folder Not Found': { reasonClause: 'its folder was moved or deleted', issueFailureCode: 'not-found', reasonFixStep: 'Moved the folder? Open it from its new place.' },
  'Not In Trash': { reasonClause: 'it’s no longer in the trash', issueFailureCode: 'not-found', reasonFixStep: null },
  'No Permission': isPapelizDesktopApp
    ? { reasonClause: 'Papeliz can’t change this folder', issueFailureCode: 'no-permission', reasonFixStep: 'Check the folder isn’t read-only.' }
    : { reasonClause: 'the browser blocked folder access', issueFailureCode: 'no-permission', reasonFixStep: 'Open the vault again from Recent Vaults and allow folder access.' },
  'Permission Not Given': { reasonClause: 'folder access wasn’t allowed', issueFailureCode: 'no-permission', reasonFixStep: 'Allow folder access when the browser asks.' },
  'Storage Off': isPapelizMobileApp
    ? { reasonClause: 'App Storage is turned off', issueFailureCode: 'no-permission', reasonFixStep: 'Restart Papeliz.' }
    : { reasonClause: 'browser storage is turned off', issueFailureCode: 'no-permission', reasonFixStep: 'Turn on site storage for Papeliz in the browser’s settings.' },
  'File In Use': { reasonClause: 'another program has it open', issueFailureCode: 'in-use', reasonFixStep: 'Close it in the other program.' },
  'Open In Another Tab': { reasonClause: 'it’s open in another tab', issueFailureCode: 'in-use', reasonFixStep: 'Close the other tab.' },
  'Into Itself': { reasonClause: 'a folder can’t go inside itself', issueFailureCode: 'other', reasonFixStep: 'Pick a folder outside it.' },
  'Hidden Folder': { reasonClause: 'it’s in a hidden folder, which Papeliz only reads', issueFailureCode: 'other', reasonFixStep: 'Move it out of the hidden folder first.' },
  'All Notes Locked': { reasonClause: 'all notes are locked', issueFailureCode: 'other', reasonFixStep: 'Disable Lock All Notes in Settings.' },
  'Note Locked': { reasonClause: 'the note is locked', issueFailureCode: 'other', reasonFixStep: 'Select the lock icon on its tab to unlock it.' },
  'Folder Locked': { reasonClause: 'its folder is locked', issueFailureCode: 'other', reasonFixStep: 'Unlock the folder first.' },
  'Not Saved': { reasonClause: 'its changes aren’t saved yet', issueFailureCode: 'other', reasonFixStep: 'Press Try Again on the note to save its changes.' },
}

// The message as it was caught: the browser's or the service's own words, or, for Papeliz's own failure codes, its
// sentence.
function describePapelizWorkspaceCaughtFailureMessage(caughtFailure: unknown, noticeFailureCode: string, failureCodeContext?: PapelizFailureCodeContext): string {
  if (caughtFailure instanceof PapelizVaultOperationError || caughtFailure instanceof PapelizImportZipError || typeof caughtFailure === 'string') {
    return describePapelizFailureCode(noticeFailureCode, failureCodeContext)
  }
  if (caughtFailure instanceof Error || caughtFailure instanceof DOMException) return `${caughtFailure.name}: ${caughtFailure.message}`
  return describePapelizFailureCode(noticeFailureCode, failureCodeContext)
}

// Reads a caught error, or a failure code ("Name Taken") that stands for one.
export function readPapelizWorkspaceNoticeFailureReason(caughtFailure: unknown, failureCodeContext?: PapelizFailureCodeContext): PapelizWorkspaceNoticeFailureReason {
  const noticeFailureCode =
    typeof caughtFailure === 'string' ? caughtFailure : caughtFailure instanceof PapelizImportZipError ? caughtFailure.message : describePapelizVaultError(caughtFailure)
  const noticeReason = papelizWorkspaceNoticeReasons[noticeFailureCode]
  return {
    noticeFailureCode,
    noticeFailureSentence: describePapelizFailureCode(noticeFailureCode, failureCodeContext),
    noticeReasonClause: noticeReason?.reasonClause ?? null,
    noticeReasonFixStep: noticeReason?.reasonFixStep ?? null,
    issueFailureCode: noticeReason?.issueFailureCode ?? (noticeFailureCode === 'Name Taken' ? 'name-taken' : 'other'),
    issueFailureMessage: describePapelizWorkspaceCaughtFailureMessage(caughtFailure, noticeFailureCode, failureCodeContext),
  }
}

// The failing step in the log ("The write failed because the disk is full") and the error as caught after it.
export function addPapelizWorkspaceNoticeFailureToIssueLog(issueLogRecorder: PapelizWorkspaceIssueLogRecorder, failedStepNoun: string, failureReason: PapelizWorkspaceNoticeFailureReason) {
  issueLogRecorder.addIssueStep(
    failureReason.noticeReasonClause === null ? `The ${failedStepNoun} failed` : `The ${failedStepNoun} failed because ${failureReason.noticeReasonClause}`,
    'error',
  )
  issueLogRecorder.addIssueFailure(failureReason.issueFailureCode, failureReason.issueFailureMessage)
}

// A failure known only by its sentence, such as a move that was refused: the sentence is both its words and its
// message.
export function readPapelizWorkspaceNoticeFailureReasonFromSentence(noticeFailureSentence: string): PapelizWorkspaceNoticeFailureReason {
  return {
    noticeFailureCode: 'Refused',
    noticeFailureSentence,
    noticeReasonClause: null,
    noticeReasonFixStep: null,
    issueFailureCode: 'other',
    issueFailureMessage: noticeFailureSentence,
  }
}

// A Sync action's failure: its kind ("offline", "limit-reached") and the engine's message. Offline has a short reason;
// the others keep Sync's own sentence.
export function readPapelizSyncNoticeFailureReason(syncActionFailureKind: string, syncActionFailureMessage: string): PapelizWorkspaceNoticeFailureReason {
  const isSyncOffline = syncActionFailureKind === 'offline'
  return {
    noticeFailureCode: syncActionFailureKind,
    noticeFailureSentence: syncActionFailureMessage,
    noticeReasonClause: isSyncOffline ? 'you’re offline' : null,
    noticeReasonFixStep: isSyncOffline ? 'Check your connection.' : null,
    issueFailureCode: syncActionFailureKind,
    issueFailureMessage: syncActionFailureMessage,
  }
}

// "Couldn’t save “Plan” because the disk is full." A failure with no short reason keeps its own sentence after the
// headline, so the notice still says why.
function describePapelizWorkspaceFailedNotice(failureHeadline: string, failureReason: PapelizWorkspaceNoticeFailureReason): string {
  return failureReason.noticeReasonClause === null
    ? `${failureHeadline}. ${failureReason.noticeFailureSentence}`
    : `${failureHeadline} because ${failureReason.noticeReasonClause}.`
}

// The reason's own step first, then the steps of this notice.
function listPapelizWorkspaceFixSteps(failureReason: PapelizWorkspaceNoticeFailureReason, ...noticeFixSteps: Array<string | null>): string[] {
  return [failureReason.noticeReasonFixStep, ...noticeFixSteps].filter((fixStep): fixStep is string => fixStep !== null)
}

function makePapelizWorkspaceNoticeContent(
  workspaceNoticeTone: PapelizWorkspaceNoticeTone,
  workspaceNoticeWords: string,
  issueWindowTitle: string,
  issueWindowLine: string | null,
  issueFixSteps: string[] = [],
): PapelizWorkspaceNoticeContent {
  return { workspaceNoticeTone, workspaceNoticeWords, issueWindowTitle, issueWindowLine, issueFixSteps }
}

// A notice the catalogue doesn't list yet, from its words alone: its window's title is its first sentence up to its
// reason ("Couldn’t save the chat" from "Couldn’t save the chat. The disk is full.").
export function describePapelizUncataloguedWorkspaceNotice(workspaceNoticeTone: PapelizWorkspaceNoticeTone, workspaceNoticeWords: string): PapelizWorkspaceNoticeContent {
  const firstSentence = workspaceNoticeWords.split(/(?<=[.?!])\s/)[0]?.replace(/[.?!]$/, '') ?? workspaceNoticeWords
  const reasonJoin = [' because ', ', so ', ', but '].find((candidateJoin) => firstSentence.includes(candidateJoin))
  const issueWindowTitle = reasonJoin === undefined ? firstSentence : firstSentence.slice(0, firstSentence.indexOf(reasonJoin))
  return makePapelizWorkspaceNoticeContent(workspaceNoticeTone, workspaceNoticeWords, issueWindowTitle, null)
}

// Notes (N01 to N22).

export const describePapelizNoteCreatedNotice = (noteTitle: string, noteFileName: string, folderName: string | null) =>
  makePapelizWorkspaceNoticeContent(
    'success',
    `Created “${noteTitle}” successfully.`,
    fillPapelizWorkspaceNoticeWindowTitle('N01'),
    `“${noteFileName}” is ${folderName === null ? 'at the top of the vault' : `in “${folderName}”`}, and it’s open in a new tab.`,
  )

export const describePapelizNoteCreateFailedNotice = (failureReason: PapelizWorkspaceNoticeFailureReason) =>
  makePapelizWorkspaceNoticeContent(
    'error',
    describePapelizWorkspaceFailedNotice('Couldn’t create the note', failureReason),
    fillPapelizWorkspaceNoticeWindowTitle('N02'),
    'No note was created.',
    listPapelizWorkspaceFixSteps(failureReason, 'Create the note again.'),
  )

export const describePapelizNoteRenamedNotice = (formerNoteTitle: string, renamedNoteTitle: string, renamedFileName: string, noticeEntryKind: PapelizWorkspaceNoticeEntryKind) =>
  makePapelizWorkspaceNoticeContent(
    'success',
    `Renamed “${formerNoteTitle}” to “${renamedNoteTitle}” successfully.`,
    titleForPapelizWorkspaceNoticeEntry('N03', noticeEntryKind),
    noticeEntryKind === 'folder' ? `The folder is now “${renamedFileName}”, in the same place.` : `The ${papelizWorkspaceNoticeEntryWords[noticeEntryKind]}’s file is now “${renamedFileName}”, in the same folder.`,
  )

export const describePapelizNoteRenameFailedNotice = (
  noteTitle: string,
  wantedName: string,
  failureReason: PapelizWorkspaceNoticeFailureReason,
  noticeEntryKind: PapelizWorkspaceNoticeEntryKind,
) =>
  makePapelizWorkspaceNoticeContent(
    'error',
    failureReason.noticeFailureCode === 'Name Taken'
      ? `Couldn’t rename “${noteTitle}” because “${wantedName}” is already in use.`
      : describePapelizWorkspaceFailedNotice(`Couldn’t rename “${noteTitle}”`, failureReason),
    titleForPapelizWorkspaceNoticeEntry('N04', noticeEntryKind),
    `The ${papelizWorkspaceNoticeEntryWords[noticeEntryKind]} keeps its name “${noteTitle}”.`,
    failureReason.noticeFailureCode === 'Name Taken'
      ? [`Pick another name, or rename the other “${wantedName}” first.`]
      : failureReason.noticeReasonClause === null
        ? []
        : listPapelizWorkspaceFixSteps(failureReason, 'Rename it again.'),
  )

export const describePapelizNoteOpenFailedNotice = (noteTitle: string, failureReason: PapelizWorkspaceNoticeFailureReason) =>
  makePapelizWorkspaceNoticeContent(
    'error',
    failureReason.noticeFailureCode === 'Note Not Found'
      ? `Couldn’t open “${noteTitle}” because no note in this vault has that name.`
      : describePapelizWorkspaceFailedNotice(`Couldn’t open “${noteTitle}”`, failureReason),
    fillPapelizWorkspaceNoticeWindowTitle('N05'),
    failureReason.noticeFailureCode === 'Note Not Found' ? 'The link points to a note that isn’t in this vault.' : 'The note isn’t where it was, so it may have been moved or deleted in another app.',
    failureReason.noticeFailureCode === 'Note Not Found'
      ? ['Check the link’s spelling.', `Or create “${noteTitle}” first.`]
      : [`Look for “${noteTitle}” in other folders or in the trash.`, 'If another app moved it, open it from its new place.'],
  )

// Where closing or reloading could lose the unsaved typing (no permission, a folder gone), copying it somewhere safe
// comes first.
export const describePapelizNoteSaveFailedNotice = (noteTitle: string, failureReason: PapelizWorkspaceNoticeFailureReason) => {
  const isCopyFirst = failureReason.noticeFailureCode === 'No Permission' || failureReason.noticeFailureCode === 'File Not Found'
  return makePapelizWorkspaceNoticeContent(
    'error',
    describePapelizWorkspaceFailedNotice(`Couldn’t save “${noteTitle}”`, failureReason),
    fillPapelizWorkspaceNoticeWindowTitle('N06'),
    'Your changes are still open in the editor.',
    isCopyFirst ? ['Copy your changes somewhere safe.', ...listPapelizWorkspaceFixSteps(failureReason, 'Press Try Again.')] : listPapelizWorkspaceFixSteps(failureReason, 'Press Try Again.'),
  )
}

export const describePapelizBrowserStorageFullSaveNotice = () =>
  makePapelizWorkspaceNoticeContent(
    'error',
    `Couldn’t save your changes because ${papelizBrowserVaultStorageReasonWords} is full.`,
    fillPapelizWorkspaceNoticeWindowTitle('N07'),
    isPapelizMobileApp ? 'This vault is kept in App Storage on this phone, and its storage is full.' : 'This vault is stored in this browser, and its storage is full.',
    ['Press Download Backup to keep a copy of your notes.', 'Delete vaults you no longer need from Hidden Vaults.'],
  )

export const describePapelizNoteDuplicatedNotice = (noteTitle: string, copyTitle: string, noticeEntryKind: PapelizWorkspaceNoticeEntryKind) =>
  makePapelizWorkspaceNoticeContent(
    'success',
    `Duplicated “${noteTitle}” as “${copyTitle}” in the same folder.`,
    titleForPapelizWorkspaceNoticeEntry('N08', noticeEntryKind),
    `The copy is “${copyTitle}”, beside it in the same folder.`,
  )

export const describePapelizNoteCopiedNotice = (noteTitle: string, noticeEntryKind: PapelizWorkspaceNoticeEntryKind) =>
  makePapelizWorkspaceNoticeContent(
    'success',
    `Copied “${noteTitle}”. You can paste it into another folder.`,
    titleForPapelizWorkspaceNoticeEntry('N09', noticeEntryKind),
    `The ${papelizWorkspaceNoticeEntryWords[noticeEntryKind]} is ready to paste into another folder.`,
  )

export const describePapelizNotePastedNotice = (noteTitle: string, pastedFileName: string, folderName: string | null, noticeEntryKind: PapelizWorkspaceNoticeEntryKind) =>
  makePapelizWorkspaceNoticeContent(
    'success',
    `Pasted a copy of “${noteTitle}” into ${folderName === null ? 'the top of the vault' : `“${folderName}”`}.`,
    titleForPapelizWorkspaceNoticeEntry('N10', noticeEntryKind),
    `“${pastedFileName}” is now in ${folderName === null ? 'the top of the vault' : `“${folderName}”`} too.`,
  )

export const describePapelizNoteCopyFailedNotice = (noteTitle: string, failureReason: PapelizWorkspaceNoticeFailureReason, noticeEntryKind: PapelizWorkspaceNoticeEntryKind) =>
  makePapelizWorkspaceNoticeContent(
    'error',
    describePapelizWorkspaceFailedNotice(`Couldn’t copy “${noteTitle}”`, failureReason),
    titleForPapelizWorkspaceNoticeEntry('N11', noticeEntryKind),
    failureReason.noticeFailureCode === 'File Not Found' || failureReason.noticeFailureCode === 'Not In Vault'
      ? `Nothing was copied because the ${papelizWorkspaceNoticeEntryWords[noticeEntryKind]} is no longer where it was.`
      : 'Nothing was copied.',
    failureReason.noticeFailureCode === 'File Not Found' || failureReason.noticeFailureCode === 'Not In Vault'
      ? [`Open “${noteTitle}” in its new folder, then copy it.`]
      : listPapelizWorkspaceFixSteps(failureReason, `Copy “${noteTitle}” again.`),
  )

export const describePapelizNotePasteFailedNotice = (noteTitle: string, failureReason: PapelizWorkspaceNoticeFailureReason, noticeEntryKind: PapelizWorkspaceNoticeEntryKind) =>
  makePapelizWorkspaceNoticeContent(
    'error',
    describePapelizWorkspaceFailedNotice(`Couldn’t paste “${noteTitle}”`, failureReason),
    titleForPapelizWorkspaceNoticeEntry('N12', noticeEntryKind),
    'Nothing was pasted.',
    failureReason.noticeFailureCode === 'File Not Found' || failureReason.noticeFailureCode === 'Not In Vault'
      ? [`Find “${noteTitle}” in its new folder, then copy it again.`]
      : listPapelizWorkspaceFixSteps(failureReason, `Paste “${noteTitle}” again.`),
  )

export const describePapelizNoteMovedNotice = (noteTitle: string, folderName: string | null, noticeEntryKind: PapelizWorkspaceNoticeEntryKind, movedFileName: string) =>
  makePapelizWorkspaceNoticeContent(
    'success',
    `Moved “${noteTitle}” to ${folderName === null ? 'the top' : `“${folderName}”`} successfully.`,
    titleForPapelizWorkspaceNoticeEntry('N13', noticeEntryKind),
    noticeEntryKind === 'folder'
      ? `“${movedFileName}” is now in ${folderName === null ? 'the top of the vault' : `“${folderName}”`}, with everything in it.`
      : `“${movedFileName}” is now in ${folderName === null ? 'the top of the vault' : `“${folderName}”`}, and its tab moved with it.`,
  )

export const describePapelizNoteMoveFailedNotice = (
  noteTitle: string,
  folderName: string | null,
  failureReason: PapelizWorkspaceNoticeFailureReason,
  noticeEntryKind: PapelizWorkspaceNoticeEntryKind,
) =>
  makePapelizWorkspaceNoticeContent(
    'error',
    failureReason.noticeFailureCode === 'Name Taken'
      ? `Couldn’t move “${noteTitle}” because ${folderName === null ? 'the top of the vault' : `“${folderName}”`} already contains a ${papelizWorkspaceNoticeEntryWords[noticeEntryKind]} with that name.`
      : describePapelizWorkspaceFailedNotice(`Couldn’t move “${noteTitle}”`, failureReason),
    titleForPapelizWorkspaceNoticeEntry('N14', noticeEntryKind),
    `“${noteTitle}” stays where it was.`,
    failureReason.noticeFailureCode === 'Name Taken'
      ? [`Rename one of the two ${papelizWorkspaceNoticeEntryWords[noticeEntryKind]}s.`, `Move “${noteTitle}” again.`]
      : listPapelizWorkspaceFixSteps(failureReason, `Move “${noteTitle}” again.`),
  )

export const describePapelizNoteTrashedNotice = (noteTitle: string, noticeEntryKind: PapelizWorkspaceNoticeEntryKind) =>
  makePapelizWorkspaceNoticeContent(
    'success',
    `Moved “${noteTitle}” to the trash. You can restore it from there.`,
    titleForPapelizWorkspaceNoticeEntry('N15', noticeEntryKind),
    `“${noteTitle}” is in this vault’s trash, and Undo puts it back where it was.`,
  )

// Several moved at once, as the Assistant can.
export const describePapelizNotesTrashedNotice = (trashedCountWords: string) =>
  makePapelizWorkspaceNoticeContent('success', `Moved ${trashedCountWords} to the trash. You can restore them from there.`, `${trashedCountWords.replace(/\b\w/g, (firstLetter) => firstLetter.toUpperCase())} Moved to the Trash`, 'They are in this vault’s trash.')

export const describePapelizNoteTrashFailedNotice = (noteTitle: string, failureReason: PapelizWorkspaceNoticeFailureReason, noticeEntryKind: PapelizWorkspaceNoticeEntryKind) =>
  makePapelizWorkspaceNoticeContent(
    'error',
    describePapelizWorkspaceFailedNotice(`Couldn’t move “${noteTitle}” to the trash`, failureReason),
    titleForPapelizWorkspaceNoticeEntry('N16', noticeEntryKind),
    failureReason.noticeFailureCode === 'File Not Found' || failureReason.noticeFailureCode === 'Not In Vault'
      ? `Nothing was moved because the ${papelizWorkspaceNoticeEntryWords[noticeEntryKind]} is no longer where it was.`
      : 'Nothing was moved.',
    failureReason.noticeFailureCode === 'File Not Found' || failureReason.noticeFailureCode === 'Not In Vault'
      ? [`Open “${noteTitle}” in its new folder, then move it.`]
      : listPapelizWorkspaceFixSteps(failureReason, `Move “${noteTitle}” to the trash again.`),
  )

export const describePapelizNoteRestoredNotice = (noteTitle: string, restoredFileName: string, folderName: string | null, noticeEntryKind: PapelizWorkspaceNoticeEntryKind) =>
  makePapelizWorkspaceNoticeContent(
    'success',
    `Restored “${noteTitle}” from the trash to ${folderName === null ? 'the top' : `“${folderName}”`}.`,
    titleForPapelizWorkspaceNoticeEntry('N17', noticeEntryKind),
    `“${restoredFileName}” is back in ${folderName === null ? 'the top of the vault' : `“${folderName}”`}, out of this vault’s trash.`,
  )

export const describePapelizNoteRestoreFailedNotice = (noteTitle: string, failureReason: PapelizWorkspaceNoticeFailureReason, noticeEntryKind: PapelizWorkspaceNoticeEntryKind) =>
  makePapelizWorkspaceNoticeContent(
    'error',
    describePapelizWorkspaceFailedNotice(`Couldn’t restore “${noteTitle}”`, failureReason),
    titleForPapelizWorkspaceNoticeEntry('N18', noticeEntryKind),
    failureReason.noticeFailureCode === 'Not In Trash' ? `“${noteTitle}” was restored or deleted elsewhere.` : `“${noteTitle}” stays in the trash.`,
    listPapelizWorkspaceFixSteps(failureReason, failureReason.noticeFailureCode === 'Not In Trash' ? null : `Restore “${noteTitle}” again.`),
  )

export const describePapelizNoteCloseFailedNotice = (noteTitle: string, failureReason: PapelizWorkspaceNoticeFailureReason) =>
  makePapelizWorkspaceNoticeContent(
    'error',
    describePapelizWorkspaceFailedNotice(`Couldn’t close “${noteTitle}”`, failureReason),
    fillPapelizWorkspaceNoticeWindowTitle('N19'),
    'The tab stays open with your unsaved changes until they’re saved.',
    listPapelizWorkspaceFixSteps(failureReason, 'Close the tab again.'),
  )

export const describePapelizNoteTabClosedElsewhereNotice = (noteTitle: string, noteFileName: string) =>
  makePapelizWorkspaceNoticeContent(
    'warning',
    `Closed the “${noteTitle}” tab because the note was moved or deleted elsewhere.`,
    fillPapelizWorkspaceNoticeWindowTitle('N20'),
    `Another app or tab moved or deleted “${noteFileName}”, so its tab had nothing left to show.`,
    [`Find “${noteTitle}” in its new folder to open it again.`],
  )

export const describePapelizNoteRecoveryFoundNotice = (noteTitle: string) =>
  makePapelizWorkspaceNoticeContent(
    'warning',
    `Found previously unsaved changes in “${noteTitle}”.`,
    fillPapelizWorkspaceNoticeWindowTitle('N21'),
    'Papeliz kept changes that weren’t saved last time.',
    ['Press Restore to put them back in the note.'],
  )

export const describePapelizNotesLoadFailedNotice = (failureReason: PapelizWorkspaceNoticeFailureReason) =>
  makePapelizWorkspaceNoticeContent(
    'error',
    describePapelizWorkspaceFailedNotice('Couldn’t load your notes', failureReason),
    fillPapelizWorkspaceNoticeWindowTitle('N22'),
    failureReason.issueFailureCode === 'no-permission' ? 'The vault’s folder needs your permission again before its notes can load.' : 'The vault’s notes couldn’t be listed.',
    failureReason.issueFailureCode === 'no-permission' ? ['Open the vault again and allow folder access.'] : listPapelizWorkspaceFixSteps(failureReason, 'Open the vault again.'),
  )

// A vault's own settings file (the order, the colors and icons, the locks), which no catalogue code covers by name.
export const describePapelizVaultSettingsSaveFailedNotice = (savedThingDescription: string, failureReason: PapelizWorkspaceNoticeFailureReason) =>
  makePapelizWorkspaceNoticeContent(
    'error',
    describePapelizWorkspaceFailedNotice(`Couldn’t save ${savedThingDescription}`, failureReason),
    'Couldn’t Save the Vault’s Settings',
    'The change shows here, but it wasn’t written to the vault.',
    listPapelizWorkspaceFixSteps(failureReason, 'Make the change again.'),
  )

// Folders and vaults (F01 to F11).

export const describePapelizFolderCreateFailedNotice = (folderName: string, failureReason: PapelizWorkspaceNoticeFailureReason) =>
  makePapelizWorkspaceNoticeContent(
    'error',
    failureReason.noticeFailureCode === 'Name Taken'
      ? `Couldn’t create “${folderName}” because a folder with that name already exists here.`
      : describePapelizWorkspaceFailedNotice(folderName.length > 0 ? `Couldn’t create “${folderName}”` : 'Couldn’t create the folder', failureReason),
    fillPapelizWorkspaceNoticeWindowTitle('F01'),
    'Nothing was created.',
    failureReason.noticeReasonClause === null && failureReason.noticeFailureCode !== 'Name Taken' ? [] : ['Pick another name for the folder.'],
  )

// The opening's own words already say which vault and why.
export const describePapelizVaultOpenFailedNotice = (failureWords: string) =>
  makePapelizWorkspaceNoticeContent('error', failureWords, fillPapelizWorkspaceNoticeWindowTitle('F02'), 'The vault didn’t open.', [])

export const describePapelizSingleFileOpenFailedNotice = (failureWords: string) =>
  makePapelizWorkspaceNoticeContent('error', failureWords, fillPapelizWorkspaceNoticeWindowTitle('F12'), 'The file didn’t open.', [])

export const describePapelizVaultNotFoundNotice = (vaultName: string | null) =>
  makePapelizWorkspaceNoticeContent(
    'error',
    vaultName === null ? 'Couldn’t find that vault because it was moved or deleted.' : `Couldn’t find “${vaultName}” because it was moved or deleted.`,
    fillPapelizWorkspaceNoticeWindowTitle('F03'),
    'The vault isn’t where it was, so it may have been moved or deleted.',
    ['Moved the folder? Open it from its new place.'],
  )

export const describePapelizVaultOpenedAsItIsNotice = (vaultName: string) =>
  makePapelizWorkspaceNoticeContent(
    'success',
    `Opened “${vaultName}” without modifying it.`,
    fillPapelizWorkspaceNoticeWindowTitle('F04'),
    'The vault opened as it is, with no file added or changed.',
  )

export const describePapelizNoFolderOpenedNotice = () =>
  makePapelizWorkspaceNoticeContent(
    'warning',
    'No folder is currently open, so there are no notes to show.',
    fillPapelizWorkspaceNoticeWindowTitle('F05'),
    'No folder was picked, so no vault opened.',
    ['Open a folder, or create a vault, to start writing.'],
  )

export const describePapelizFolderOpenFailedNotice = (failureWords: string) =>
  makePapelizWorkspaceNoticeContent('error', failureWords, fillPapelizWorkspaceNoticeWindowTitle('F06'), 'No folder opened.', [])

export const describePapelizBrowserStorageOffNotice = (failureWords: string) =>
  makePapelizWorkspaceNoticeContent(
    'error',
    failureWords,
    fillPapelizWorkspaceNoticeWindowTitle('F07'),
    'This browser’s site storage is turned off, so vaults can’t be kept in it.',
    ['Turn on site storage for Papeliz in the browser’s settings.', 'Reload the page.'],
  )

// A vault Delete erased, and where it was kept: a folder on the disk, or a vault in this browser.
export interface PapelizDeletedVault {
  deletedVaultName: string
  deletedVaultPlace: 'disk' | 'browser'
}

// Where the deleted vaults went from, for the notice's window. In the phone app a browser vault is deleted from App
// Storage.
function describeDeletedVaultsPlace(deletedVaults: readonly PapelizDeletedVault[]): string {
  const isDiskVaultDeleted = deletedVaults.some((deletedVault) => deletedVault.deletedVaultPlace === 'disk')
  const isBrowserVaultDeleted = deletedVaults.some((deletedVault) => deletedVault.deletedVaultPlace === 'browser')
  const browserVaultDeletedPlaceWords = isPapelizMobileApp ? 'App Storage' : 'this browser'
  if (isDiskVaultDeleted && isBrowserVaultDeleted) return `from your disk and ${browserVaultDeletedPlaceWords}`
  return isBrowserVaultDeleted ? `from ${browserVaultDeletedPlaceWords}` : 'from your disk'
}

const joinQuotedVaultNames = (vaultNames: readonly string[]) =>
  vaultNames
    .map((vaultName) => `“${vaultName}”`)
    .join(', ')
    .replace(/, ([^,]*)$/, ' and $1')

export const describePapelizVaultDeletedNotice = (deletedVault: PapelizDeletedVault) =>
  makePapelizWorkspaceNoticeContent(
    'success',
    `Deleted “${deletedVault.deletedVaultName}” successfully.`,
    fillPapelizWorkspaceNoticeWindowTitle('F08'),
    `“${deletedVault.deletedVaultName}” and its notes were deleted ${describeDeletedVaultsPlace([deletedVault])}.`,
  )

export const describePapelizVaultsDeletedNotice = (deletedVaults: readonly PapelizDeletedVault[]) =>
  makePapelizWorkspaceNoticeContent(
    'success',
    deletedVaults.length === 2
      ? `Deleted “${deletedVaults[0]?.deletedVaultName}” and “${deletedVaults[1]?.deletedVaultName}” successfully.`
      : `Deleted ${deletedVaults.length} vaults successfully.`,
    fillPapelizWorkspaceNoticeWindowTitle('F09', { count: deletedVaults.length }),
    `${joinQuotedVaultNames(deletedVaults.map((deletedVault) => deletedVault.deletedVaultName))} were deleted ${describeDeletedVaultsPlace(deletedVaults)}.`,
  )

// Delete All that erased some vaults and not others: what was deleted first, then the vault, or how many, still in
// Hidden Vaults.
export const describePapelizVaultsDeleteFailedNotice = (deletedVaultCount: number, keptVaultNames: readonly string[], failureLine: string) => {
  const pickedVaultCount = deletedVaultCount + keptVaultNames.length
  const [onlyKeptVaultName] = keptVaultNames
  const keptVaultsWords =
    keptVaultNames.length === 1
      ? `“${onlyKeptVaultName}” couldn’t be deleted and is still in Hidden Vaults.`
      : `${keptVaultNames.length} couldn’t be deleted and are still in Hidden Vaults.`
  return makePapelizWorkspaceNoticeContent(
    'error',
    deletedVaultCount === 0
      ? `None of the ${pickedVaultCount} vaults could be deleted. They’re still in Hidden Vaults.`
      : `Deleted ${deletedVaultCount} of ${pickedVaultCount} vaults. ${keptVaultsWords}`,
    fillPapelizWorkspaceNoticeWindowTitle('F10', { failed: keptVaultNames.length, count: pickedVaultCount }),
    failureLine,
    [keptVaultNames.length === 1 ? 'Delete it again from Hidden Vaults.' : 'Delete them again from Hidden Vaults.'],
  )
}

export const describePapelizVaultRenamedNotice = (formerVaultName: string, renamedVaultName: string) =>
  makePapelizWorkspaceNoticeContent(
    'success',
    `Renamed “${formerVaultName}” to “${renamedVaultName}” successfully.`,
    'Your Vault Was Renamed',
    `The vault is now “${renamedVaultName}”.`,
  )

export const describePapelizVaultRenameFailedNotice = (vaultName: string, wantedVaultName: string, failureReason: PapelizWorkspaceNoticeFailureReason) =>
  makePapelizWorkspaceNoticeContent(
    'error',
    failureReason.noticeFailureCode === 'Name Taken'
      ? `Couldn’t rename “${vaultName}” because a vault named “${wantedVaultName}” already exists.`
      : describePapelizWorkspaceFailedNotice(`Couldn’t rename “${vaultName}”`, failureReason),
    fillPapelizWorkspaceNoticeWindowTitle('F11'),
    `“${vaultName}” keeps its name.`,
    failureReason.noticeFailureCode === 'Name Taken' ? ['Pick a name no other vault uses.'] : listPapelizWorkspaceFixSteps(failureReason, 'Rename it again.'),
  )

// Backups and imports (B01 to B08).

export const describePapelizBackupSavedNotice = (backupFileName: string, vaultName: string) =>
  makePapelizWorkspaceNoticeContent(
    'success',
    `Backup saved as “${backupFileName}”.`,
    fillPapelizWorkspaceNoticeWindowTitle('B01'),
    // The phone app saves it through the phone's own save screen, where the person picked.
    isPapelizMobileApp
      ? `The backup is where you saved it, with every note and attachment in “${vaultName}”.`
      : `The backup is where your browser saves downloads, with every note and attachment in “${vaultName}”.`,
  )

export const describePapelizBackupFailedNotice = (failureWords: string) =>
  makePapelizWorkspaceNoticeContent('error', failureWords, fillPapelizWorkspaceNoticeWindowTitle('B02'), 'No backup was saved.', ['Download the backup again.'])

// `lastBackupAgoWords` is "3 days ago", "yesterday" or "today", or null for a vault never backed up.
export const describePapelizBackupReminderNotice = (vaultName: string, lastBackupAgoWords: string | null) =>
  makePapelizWorkspaceNoticeContent(
    'warning',
    lastBackupAgoWords === null ? `“${vaultName}” has changes and no backup yet.` : `“${vaultName}” has new changes since its last backup ${lastBackupAgoWords}.`,
    lastBackupAgoWords === null
      ? 'This Vault Has No Backup Yet'
      : fillPapelizWorkspaceNoticeWindowTitle('B03', { since: lastBackupAgoWords.replace(/\b\w/g, (firstLetter) => firstLetter.toUpperCase()) }),
    isPapelizMobileApp
      ? 'This vault is kept in App Storage on this phone, and a backup keeps a copy of it outside the app.'
      : 'This vault is stored in this browser, and a backup keeps a copy of it on your disk.',
    ['Press Download Backup.'],
  )

export const describePapelizFilesImportedNotice = (importedFileCount: number, folderName: string, skippedFileCount: number) => {
  const importedFileWords = importedFileCount === 1 ? '1 file' : `${importedFileCount.toLocaleString('en-US')} files`
  return skippedFileCount === 0
    ? makePapelizWorkspaceNoticeContent(
        'success',
        `Imported ${importedFileWords} into “${folderName}” successfully.`,
        fillPapelizWorkspaceNoticeWindowTitle('B04', { count: importedFileCount.toLocaleString('en-US') }).replace(/^1 Files/, '1 File'),
        importedFileCount === 1 ? 'The file is a note or an attachment, so it wasn’t skipped.' : `All ${importedFileWords} are notes or attachments, so none were skipped.`,
      )
    : makePapelizWorkspaceNoticeContent(
        'success',
        `Imported ${importedFileWords} into “${folderName}”, but ${skippedFileCount} ${skippedFileCount === 1 ? 'was' : 'were'} skipped.`,
        fillPapelizWorkspaceNoticeWindowTitle('B05', { count: importedFileCount.toLocaleString('en-US'), skipped: skippedFileCount }).replace(/^1 Files/, '1 File'),
        `${skippedFileCount === 1 ? '1 file was' : `${skippedFileCount} files were`} left out: Git’s folder, system leftovers, or another vault’s own Papeliz folders.`,
      )
}

export const describePapelizNoFilesToImportNotice = (sourceName: string) =>
  makePapelizWorkspaceNoticeContent(
    'warning',
    `No files available to import from “${sourceName}”.`,
    fillPapelizWorkspaceNoticeWindowTitle('B06'),
    `“${sourceName}” has no notes or attachments, so nothing was imported.`,
    ['Pick a folder with notes or attachments in it.'],
  )

export const describePapelizImportFailedNotice = (sourceName: string, failureReason: PapelizWorkspaceNoticeFailureReason) =>
  makePapelizWorkspaceNoticeContent(
    'error',
    describePapelizWorkspaceFailedNotice(`Couldn’t import “${sourceName}”`, failureReason),
    fillPapelizWorkspaceNoticeWindowTitle('B07'),
    'Nothing was imported.',
    listPapelizWorkspaceFixSteps(failureReason, `Import “${sourceName}” again.`),
  )

// An import that stopped partway, with the import's own words.
export const describePapelizImportStoppedNotice = (failureWords: string) =>
  makePapelizWorkspaceNoticeContent('error', failureWords, fillPapelizWorkspaceNoticeWindowTitle('B07'), null, [])

export const describePapelizTemplateImportedNotice = (folderName: string) =>
  makePapelizWorkspaceNoticeContent(
    'success',
    `Imported the template into “${folderName}”. Its notes are ready to edit.`,
    fillPapelizWorkspaceNoticeWindowTitle('B08'),
    `The template’s notes are in “${folderName}”, ready to edit.`,
  )

// Sync (S01 to S10).

export const describePapelizSyncVaultDownloadedNotice = (vaultName: string, isCopyThatWontSync: boolean) =>
  makePapelizWorkspaceNoticeContent(
    'success',
    isCopyThatWontSync ? `Downloaded “${vaultName}” to this device, as a copy that won’t sync.` : `Downloaded “${vaultName}” to this device.`,
    fillPapelizWorkspaceNoticeWindowTitle('S01'),
    isCopyThatWontSync ? `“${vaultName}” is on this device now as a copy that won’t sync, so open it to start.` : `“${vaultName}” is on this device now and syncs, so open it to start.`,
  )

export const describePapelizSyncTurnOnFailedNotice = (vaultName: string, failureReason: PapelizWorkspaceNoticeFailureReason, failureWords: string) =>
  makePapelizWorkspaceNoticeContent(
    'error',
    failureReason.noticeReasonClause === null ? `Couldn’t enable Sync for “${vaultName}”. ${failureWords}` : `Couldn’t enable Sync for “${vaultName}” because ${failureReason.noticeReasonClause}.`,
    fillPapelizWorkspaceNoticeWindowTitle('S02'),
    'Sync is still off for this vault, and nothing was uploaded.',
    listPapelizWorkspaceFixSteps(failureReason, `Enable Sync for “${vaultName}” again.`),
  )

export const describePapelizSyncBothVersionsKeptNotice = (fileName: string, otherVersionName: string, noticeEntryKind: PapelizWorkspaceNoticeEntryKind) =>
  makePapelizWorkspaceNoticeContent(
    'warning',
    `“${fileName}” was edited on two devices, so both versions were saved.`,
    titleForPapelizWorkspaceNoticeEntry('S03', noticeEntryKind),
    `The other version is “${otherVersionName}”, saved beside it in the same folder.`,
    ['Open both versions and keep what you need.', 'Delete the version you don’t need.'],
  )

export const describePapelizSyncEditKeptOverDeleteNotice = (fileName: string, noticeEntryKind: PapelizWorkspaceNoticeEntryKind) =>
  makePapelizWorkspaceNoticeContent(
    'warning',
    `Kept “${fileName}” after another device deleted it.`,
    titleForPapelizWorkspaceNoticeEntry('S04', noticeEntryKind),
    `You changed “${fileName}” after another device deleted it, so it stays on every device.`,
    ['If you meant to delete it, delete it again on this device.'],
  )

export const describePapelizSyncMovedToTrashElsewhereNotice = (fileName: string, noticeEntryKind: PapelizWorkspaceNoticeEntryKind) =>
  makePapelizWorkspaceNoticeContent(
    'warning',
    `“${fileName}” was moved to the trash on another device.`,
    titleForPapelizWorkspaceNoticeEntry('S05', noticeEntryKind),
    'Another device moved it to the trash, so it’s in this vault’s trash here too.',
    ['Restore it from the trash if you still need it.'],
  )

export const describePapelizSyncFileTooLargeNotice = (fileName: string) =>
  makePapelizWorkspaceNoticeContent(
    'warning',
    `“${fileName}” is too large to sync under your current plan, so it remains on this device.`,
    fillPapelizWorkspaceNoticeWindowTitle('S06'),
    'Files larger than your plan allows stay on the device they were added on.',
    ['Upgrade to sync larger files, or keep it on this device.'],
  )

export const describePapelizSyncVaultRemovedNotice = (vaultName: string) =>
  makePapelizWorkspaceNoticeContent(
    'success',
    `Removed “${vaultName}” from Sync without deleting local copies.`,
    fillPapelizWorkspaceNoticeWindowTitle('S07'),
    'Its synced copy and Version History were deleted, and each device keeps its own copy.',
  )

export const describePapelizSyncVaultRemoveFailedNotice = (vaultName: string, failureReason: PapelizWorkspaceNoticeFailureReason, failureWords: string) =>
  makePapelizWorkspaceNoticeContent(
    'error',
    failureReason.noticeReasonClause === null ? `Couldn’t remove “${vaultName}” from Sync. ${failureWords}` : `Couldn’t remove “${vaultName}” from Sync because ${failureReason.noticeReasonClause}.`,
    fillPapelizWorkspaceNoticeWindowTitle('S08'),
    `The removal didn’t reach Sync, so “${vaultName}” is still in Sync and nothing changed on this device.`,
    listPapelizWorkspaceFixSteps(failureReason, 'Press Try Again.'),
  )

// S09 in plain words: notes changed in the same places on two devices, each kept both ways for the person to choose. It
// doesn't count down: it stays until every note is resolved, and its steps are headed "How to Resolve".
export const papelizSyncNoteConflictsFixStepsHeading = 'How to Resolve'

export const describePapelizSyncNoteConflictsNotice = (conflictNoteCount: number): PapelizWorkspaceNoticeContent => ({
  ...makePapelizWorkspaceNoticeContent(
    'warning',
    conflictNoteCount === 1
      ? '1 note was changed in the same place on two devices and needs your review.'
      : `${conflictNoteCount.toLocaleString('en-US')} notes were changed in the same places on two devices and need your review.`,
    conflictNoteCount === 1 ? 'Note Needs Review' : fillPapelizWorkspaceNoticeWindowTitle('S09'),
    conflictNoteCount === 1
      ? 'The same lines were changed on two devices, so your vault saved both versions for you to review.'
      : `The same lines were changed on two devices in these ${conflictNoteCount.toLocaleString('en-US')} notes, so your vault saved both versions of each for you to review.`,
    ['Select Review.', conflictNoteCount === 1 ? 'Choose which version to keep.' : 'Choose which version to keep for each note.'],
  ),
  issueFixStepsHeading: papelizSyncNoteConflictsFixStepsHeading,
})

// The same, as one row under the bell's Waiting on You: its title over a short line.
export const describePapelizSyncNoteConflictsWaitingLine = (conflictNoteCount: number) =>
  conflictNoteCount === 1 ? 'Changed in the same place on two devices' : 'Changed in the same places on two devices'

export const describePapelizSyncVaultUnlockedNotice = (vaultName: string) =>
  makePapelizWorkspaceNoticeContent(
    'success',
    `Unlocked “${vaultName}” on this device.`,
    fillPapelizWorkspaceNoticeWindowTitle('S10'),
    'The vault’s notes open on this device now.',
  )

// Locks and read-only (L01 to L06).

export const describePapelizAllNotesLockedNotice = () =>
  makePapelizWorkspaceNoticeContent(
    'warning',
    'All notes are locked. Disable Lock All Notes in Settings to edit them.',
    fillPapelizWorkspaceNoticeWindowTitle('L01'),
    'Lock All Notes is on in Settings, so every note opens read-only.',
    ['Disable Lock All Notes in Settings.'],
  )

export const describePapelizNoteLockedNotice = (noteTitle: string) =>
  makePapelizWorkspaceNoticeContent(
    'warning',
    `“${noteTitle}” is locked. Select the lock icon on its tab to edit it.`,
    fillPapelizWorkspaceNoticeWindowTitle('L02'),
    'The note was locked to keep it from changing by mistake.',
    ['Select the lock icon on its tab to edit it.'],
  )

export const describePapelizNoteFolderLockedNotice = (noteTitle: string, folderName: string) =>
  makePapelizWorkspaceNoticeContent(
    'warning',
    `“${noteTitle}” is locked because its folder “${folderName}” is locked. Select the lock icon on its tab to unlock the folder.`,
    fillPapelizWorkspaceNoticeWindowTitle('L03'),
    `Every note in “${folderName}” is locked with it, and unlocking the folder unlocks them all.`,
    ['Select the lock icon on its tab to unlock the folder.'],
  )

export const describePapelizNoteUnlockedNotice = (noteTitle: string, noticeEntryKind: PapelizWorkspaceNoticeEntryKind) =>
  makePapelizWorkspaceNoticeContent(
    'success',
    `Unlocked “${noteTitle}”. You can edit it again.`,
    titleForPapelizWorkspaceNoticeEntry('L04', noticeEntryKind),
    noticeEntryKind === 'folder' ? 'Its notes can be edited again, and the lock on their tabs is open.' : 'The note can be edited again, and the lock on its tab is open.',
  )

export const describePapelizHiddenFolderNoteReadOnlyNotice = () =>
  makePapelizWorkspaceNoticeContent(
    'warning',
    'Notes in hidden folders open in read-only mode.',
    fillPapelizWorkspaceNoticeWindowTitle('L05'),
    'Folders whose names start with a dot belong to other apps, so their notes open read-only.',
    ['Copy the note into a regular folder to edit it there.'],
  )

export const describePapelizSingleFileReadOnlyNotice = () =>
  makePapelizWorkspaceNoticeContent(
    'warning',
    'This file is read only. Add it to a vault to edit it.',
    fillPapelizWorkspaceNoticeWindowTitle('L07'),
    'Papeliz opened this file on its own, so it only reads it.',
    ['Press Add to a Vault…, then edit it where it is or copy it into a vault.'],
  )

export const describePapelizHiddenFileReadOnlyNotice = () =>
  makePapelizWorkspaceNoticeContent(
    'warning',
    'Hidden files open in read-only mode.',
    fillPapelizWorkspaceNoticeWindowTitle('L06'),
    'Files whose names start with a dot belong to other apps, so they open read-only.',
    ['Copy the file into a regular folder to edit it there.'],
  )

// Templates and previews (T01 to T03).

export const describePapelizTemplateVaultCreateFailedNotice = (failureWords: string) =>
  makePapelizWorkspaceNoticeContent('error', failureWords, fillPapelizWorkspaceNoticeWindowTitle('T01'), 'No vault was created.', [])

export const describePapelizTemplateAccountNeededNotice = (noticeWords: string) =>
  makePapelizWorkspaceNoticeContent(
    'warning',
    noticeWords,
    fillPapelizWorkspaceNoticeWindowTitle('T02'),
    'No account is signed in on this device.',
    ['Sign in with a free Papeliz account.', 'Try it again.'],
  )

export const describePapelizPreviewOnlyNotice = (previewWords = 'This is a preview, so no changes were made.') =>
  makePapelizWorkspaceNoticeContent(
    'warning',
    previewWords,
    fillPapelizWorkspaceNoticeWindowTitle('T03'),
    'A preview opens first, so you can look before making a vault from it.',
    ['Make a vault from the template to edit it.'],
  )

// The names an issue is about, for the line under its title in the bell and Settings › Logs: "“Old.md” is now “New.md”"
// for a rename, otherwise the first name its notice gives; null when it names none.
export function describePapelizWorkspaceIssueNameLine(workspaceNoticeWords: string): string | null {
  const renamedNames = /^Renamed (“[^”]+”) to (“[^”]+”)/.exec(workspaceNoticeWords)
  if (renamedNames !== null) return `${renamedNames[1]} is now ${renamedNames[2]}`
  return /“[^”]+”/.exec(workspaceNoticeWords)?.[0] ?? null
}

// The solution's heading: "Try These Fixes" ("Try This Fix" for one step) on an error, "Try These Steps" ("Try This
// Step") on a warning.
export function describePapelizWorkspaceNoticeFixHeading(workspaceNoticeTone: PapelizWorkspaceNoticeTone, fixStepCount: number): string {
  if (workspaceNoticeTone === 'warning') return fixStepCount === 1 ? 'Try This Step' : 'Try These Steps'
  return fixStepCount === 1 ? 'Try This Fix' : 'Try These Fixes'
}
