import type { PapelizSyncActionOutcome } from '../sync/papeliz-sync-engine-contract'
import { describePapelizSyncActionFailureNow } from '../sync/papeliz-sync-screen-words'
import { describePapelizFailureCode } from '../vault/papeliz-failure-code-words'
import { describePapelizVaultError } from '../vault/papeliz-vault-adapter'

// The words of a note to check: the card on the note, the file list's label and the status bar's count. They
// are kept here, apart from the parts that show them, so they're easy to change. Titles, buttons and labels are
// in Title Case, sentences in sentence case, and none of Papeliz's own terms for these states shows on screen.

// What happened to a note:
// - emptied: it was emptied, and Sync kept it from going up (it asks). Another app may have emptied it, or the person
//   cleared it in Papeliz just before a stop, which Sync can't tell apart, so its words fit both;
// - damaged-by-power-cut: it turned to zero bytes, and bringing it back by itself didn't work. It offers only Get It
//   Back: keeping zero bytes would send them to every device. Until it comes back the note is read-only, so no typing
//   lands on its zero bytes and lets them go up, and nothing on screen suggests editing or deleting it;
// - brought-back-after-power-cut: it turned to zero bytes, and Papeliz brought it back by itself (it tells);
// - newer-changes: Papeliz stopped in the middle of saving it, and the save's newer typing was kept (it asks).
export type PapelizNoteCheckKind = 'emptied' | 'damaged-by-power-cut' | 'brought-back-after-power-cut' | 'newer-changes'

// Each choice a card offers, by what it does. Got It only closes the card, so it can't fail.
export type PapelizNoteCheckSettledChoiceName = 'get-it-back' | 'keep-as-it-is' | 'use-newer-changes' | 'keep-this-one'
export type PapelizNoteCheckChoiceName = PapelizNoteCheckSettledChoiceName | 'got-it'

export interface PapelizNoteCheckNoticeWords {
  noteCheckTitle: string
  // One short sentence, on one line beside the buttons at 1280 px wide.
  noteCheckSentence: string
  // The main action, rightmost.
  primaryChoiceName: PapelizNoteCheckChoiceName
  primaryChoiceLabel: string
  // Null for a card with one button; otherwise on the main action's left.
  secondaryChoiceName: PapelizNoteCheckChoiceName | null
  secondaryChoiceLabel: string | null
}

export const papelizNoteCheckNoticeWords: Readonly<Record<PapelizNoteCheckKind, PapelizNoteCheckNoticeWords>> = {
  emptied: {
    noteCheckTitle: 'This Note Was Emptied',
    noteCheckSentence: 'Your other devices still have it.',
    primaryChoiceName: 'get-it-back',
    primaryChoiceLabel: 'Get It Back',
    secondaryChoiceName: 'keep-as-it-is',
    secondaryChoiceLabel: 'Keep It Empty',
  },
  'damaged-by-power-cut': {
    noteCheckTitle: 'This Note Was Damaged',
    noteCheckSentence: 'A power cut broke it, but your other devices have it.',
    primaryChoiceName: 'get-it-back',
    primaryChoiceLabel: 'Get It Back',
    secondaryChoiceName: null,
    secondaryChoiceLabel: null,
  },
  'brought-back-after-power-cut': {
    noteCheckTitle: 'Brought Back After a Power Cut',
    noteCheckSentence: 'Sync put it back as your other devices have it.',
    primaryChoiceName: 'got-it',
    primaryChoiceLabel: 'Got It',
    secondaryChoiceName: null,
    secondaryChoiceLabel: null,
  },
  'newer-changes': {
    noteCheckTitle: 'Newer Changes Were Found',
    noteCheckSentence: 'Papeliz closed while saving it.',
    primaryChoiceName: 'use-newer-changes',
    primaryChoiceLabel: 'Use Newer Changes',
    secondaryChoiceName: 'keep-this-one',
    secondaryChoiceLabel: 'Keep This One',
  },
}

// Beside a note in the file list: one that waits for a choice, and one brought back by itself until it's opened.
export const papelizNoteCheckWaitingLabel = 'Check'
export const papelizNoteCheckBroughtBackLabel = 'Brought Back'

// The status bar's count of notes that wait for a choice.
export function describePapelizNotesToCheckCount(notesToCheckCount: number): string {
  return notesToCheckCount === 1 ? '1 Note to Check' : `${notesToCheckCount.toLocaleString()} Notes to Check`
}

export const papelizNotesToCheckCountTooltip = 'Open the next note to check'

// A choice that didn't go through: a slim red row joined to the bottom of its card reads its title, a colon and the
// reason, and the choice's own button reads Try Again.
export const papelizNoteCheckChoiceFailureTitles: Readonly<Record<PapelizNoteCheckSettledChoiceName, string>> = {
  'get-it-back': 'Couldn’t Get It Back',
  'keep-as-it-is': 'Couldn’t Keep It as It Is',
  'use-newer-changes': 'Couldn’t Use the Newer Changes',
  'keep-this-one': 'Couldn’t Set the Newer Changes Aside',
}
export const papelizNoteCheckTryAgainLabel = 'Try Again'

// The reason when the cause isn't known: nothing on screen guesses at one.
export const papelizNoteCheckUnknownFailureReason = 'Try again in a moment.'

// Why a Sync choice (Get It Back, Keep It Empty) didn't go through, in the words Sync's own screens give each failure.
export function describePapelizNoteCheckSyncFailureReason(syncActionOutcome: PapelizSyncActionOutcome | null): string {
  if (syncActionOutcome === null || syncActionOutcome.syncActionOutcome === 'done') return papelizNoteCheckUnknownFailureReason
  return describePapelizSyncActionFailureNow(syncActionOutcome)
}

// Why a choice on the disk (Use Newer Changes, Keep This One) didn't go through: the vault's own sentence for its
// failure, or the plain one when the cause isn't known.
export function describePapelizNoteCheckVaultFailureReason(vaultError: unknown): string {
  const vaultFailureCode = describePapelizVaultError(vaultError)
  return vaultFailureCode === 'Unknown Error' ? papelizNoteCheckUnknownFailureReason : describePapelizFailureCode(vaultFailureCode)
}

// The damaged note: its text isn't shown while it's away, and its Read-Only mark opens a window that says why.
export const papelizDamagedNoteWords = {
  textPlaceholder: 'This note’s text can’t be shown until it’s back.',
  readOnlyMarkLabel: 'Read-Only',
  readOnlyMarkAccessibleName: 'Read-Only: why this note can’t be edited',
  readOnlyWindowTitle: 'This Note Is Read-Only',
  readOnlyWindowSentences: [
    'A power cut broke this note’s text while it was being saved.',
    'It stays read-only so the broken text isn’t sent to your other devices, which still have it as it was.',
  ],
  readOnlyWindowConfirmLabel: 'Get It Back',
} as const
