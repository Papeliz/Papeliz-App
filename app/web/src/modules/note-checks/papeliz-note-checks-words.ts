// The words of a note to check: the strip on the note, the file list's label and the status bar's count. They
// are kept here, apart from the parts that show them, so they're easy to change. Titles, buttons and labels are
// in Title Case, sentences in sentence case, and none of Papeliz's own terms for these states shows on screen.

// What happened to a note:
// - emptied-by-another-app: another app emptied it, and Sync kept it from going up (it asks);
// - damaged-by-power-cut: it turned to zero bytes, and bringing it back by itself didn't work. It offers only Get It
//   Back: keeping zero bytes would send them to every device, and the note stays held, so nothing uploads, until it
//   comes back or the person deletes it;
// - brought-back-after-power-cut: it turned to zero bytes, and Papeliz brought it back by itself (it tells);
// - newer-changes: Papeliz stopped in the middle of saving it, and the save's newer typing was kept (it asks).
export type PapelizNoteCheckKind = 'emptied-by-another-app' | 'damaged-by-power-cut' | 'brought-back-after-power-cut' | 'newer-changes'

export interface PapelizNoteCheckNoticeWords {
  noteCheckTitle: string
  // At most two short sentences: what happened, and what was done about it.
  noteCheckSentence: string
  primaryChoiceLabel: string
  // Null for a notice with one button.
  secondaryChoiceLabel: string | null
}

export const papelizNoteCheckNoticeWords: Readonly<Record<PapelizNoteCheckKind, PapelizNoteCheckNoticeWords>> = {
  'emptied-by-another-app': {
    noteCheckTitle: 'Another App Emptied This Note',
    noteCheckSentence: 'Your other devices still have it as it was, in case that was a mistake.',
    primaryChoiceLabel: 'Get It Back',
    secondaryChoiceLabel: 'Keep It Empty',
  },
  'damaged-by-power-cut': {
    noteCheckTitle: 'This Note Was Damaged',
    noteCheckSentence: 'The power went out while it was being saved. Your other devices still have it as it was.',
    primaryChoiceLabel: 'Get It Back',
    secondaryChoiceLabel: null,
  },
  'brought-back-after-power-cut': {
    noteCheckTitle: 'Brought Back After a Power Cut',
    noteCheckSentence: 'The power went out while it was being saved, so Sync put it back as your other devices have it.',
    primaryChoiceLabel: 'Got It',
    secondaryChoiceLabel: null,
  },
  'newer-changes': {
    noteCheckTitle: 'Newer Changes Were Found',
    noteCheckSentence: 'Papeliz closed while saving this note. Its last few seconds of typing were kept separately.',
    primaryChoiceLabel: 'Use Newer Changes',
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

// A choice that didn't go through, on the strip under its buttons. A damaged note stays held until it comes back,
// so its line also says what else ends that.
export const papelizNoteCheckChoiceFailureWords = {
  getItBack: 'Couldn’t get it back. Check the connection, then try again.',
  getDamagedNoteBack: 'Couldn’t get it back. Check the connection, then try again. Editing or deleting the note also ends this.',
  keepAsItIs: 'Couldn’t keep it as it is. Try again in a moment.',
  useNewerChanges: 'Couldn’t use the newer changes',
  keepThisOne: 'Couldn’t set the newer changes aside',
} as const
