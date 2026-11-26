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
// - damaged-by-power-cut: it turned to zero bytes, and bringing it back by itself didn't work. It offers Restore Note, and
//   Not Now, which only puts the card away for now: keeping zero bytes would send them to every device. Until it comes
//   back the note is read-only, so no typing lands on its zero bytes and lets them go up, and nothing on screen suggests
//   editing or deleting it;
// - brought-back-after-power-cut: it turned to zero bytes, and Papeliz brought it back by itself (it tells);
// - newer-changes: Papeliz stopped in the middle of saving it, and the save's newer typing was kept (it asks).
export type PapelizNoteCheckKind = 'emptied' | 'damaged-by-power-cut' | 'brought-back-after-power-cut' | 'newer-changes'

// Each choice a card offers, by what it does. Got It only closes the card, and Not Now only puts it away until the note
// is opened again, so neither can fail.
export type PapelizNoteCheckSettledChoiceName = 'get-it-back' | 'keep-as-it-is' | 'use-newer-changes' | 'keep-this-one'
export type PapelizNoteCheckChoiceName = PapelizNoteCheckSettledChoiceName | 'got-it' | 'not-now'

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
    noteCheckTitle: 'Note Emptied by Another App',
    noteCheckSentence: 'Restore the copy from your other devices or keep the note empty everywhere.',
    primaryChoiceName: 'get-it-back',
    primaryChoiceLabel: 'Restore Note',
    secondaryChoiceName: 'keep-as-it-is',
    secondaryChoiceLabel: 'Keep Empty',
  },
  'damaged-by-power-cut': {
    noteCheckTitle: 'Note Damaged by Power Cut',
    noteCheckSentence: 'A working copy is available on your other devices.',
    primaryChoiceName: 'get-it-back',
    primaryChoiceLabel: 'Restore Note',
    secondaryChoiceName: 'not-now',
    secondaryChoiceLabel: 'Not Now',
  },
  'brought-back-after-power-cut': {
    noteCheckTitle: 'Note Restored After Power Cut',
    noteCheckSentence: 'Sync restored this note using the copy from your other devices.',
    primaryChoiceName: 'got-it',
    primaryChoiceLabel: 'Got It',
    secondaryChoiceName: null,
    secondaryChoiceLabel: null,
  },
  'newer-changes': {
    noteCheckTitle: 'Newer Changes Found',
    noteCheckSentence: 'Papeliz stopped while saving, so choose which version to keep.',
    primaryChoiceName: 'use-newer-changes',
    primaryChoiceLabel: 'Use Newer Changes',
    secondaryChoiceName: 'keep-this-one',
    secondaryChoiceLabel: 'Keep Saved Version',
  },
}

// Beside a note in the file list: one that waits for a choice, and one brought back by itself until it's opened.
export const papelizNoteCheckWaitingLabel = 'Review'
export const papelizNoteCheckBroughtBackLabel = 'Restored'

// The status bar's count of notes that wait for a choice.
export function describePapelizNotesToCheckCount(notesToCheckCount: number): string {
  return notesToCheckCount === 1 ? '1 Note to Review' : `${notesToCheckCount.toLocaleString()} Notes to Review`
}

export const papelizNotesToCheckCountTooltip = 'Open the next note that needs review.'

// A choice that didn't go through: a slim red row joined to the bottom of its card reads its title, a colon and the
// reason, and the choice's own button reads Try Again.
export const papelizNoteCheckChoiceFailureTitles: Readonly<Record<PapelizNoteCheckSettledChoiceName, string>> = {
  'get-it-back': 'Couldn’t Restore Note',
  'keep-as-it-is': 'Couldn’t Keep Empty',
  'use-newer-changes': 'Couldn’t Use Newer Changes',
  'keep-this-one': 'Couldn’t Keep Saved Version',
}
export const papelizNoteCheckTryAgainLabel = 'Try Again'

// The reason when the cause isn't known: nothing on screen guesses at one.
export const papelizNoteCheckUnknownFailureReason = 'Please try again in a moment.'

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

// The damaged note: its text isn't shown while it's away, only this line, so there is nothing to type in.
export const papelizDamagedNoteWords = {
  textPlaceholder: 'This note can’t be displayed until it’s restored.',
} as const
