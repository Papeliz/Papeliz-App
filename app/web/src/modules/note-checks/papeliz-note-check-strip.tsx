import { CircleAlert, History } from 'lucide-react'
import { PapelizPillButton } from '../ui/papeliz-buttons'
import { joinPapelizClassNames } from '../ui/papeliz-class-names'
import { dismissPapelizBroughtBackNote, findPapelizNoteCheck, makePapelizNoteCheckKey, usePapelizNoteChecksStore } from './papeliz-note-checks-store'
import { getPapelizHeldNoteBack, keepPapelizHeldNoteAsItIs } from './papeliz-note-checks-sync-held-files'
import { papelizNoteCheckNoticeWords, type PapelizNoteCheckKind } from './papeliz-note-checks-words'
import { applyPapelizNewerChanges, setAsidePapelizNewerChanges } from './papeliz-note-checks-workspace-watch'

interface PapelizNoteCheckStripProps {
  papelizVaultId: string
  vaultNoteRelativePath: string
}

// What each button does, by what happened to the note.
function runPapelizNoteCheckChoice(noteCheckKind: PapelizNoteCheckKind, isPrimaryChoice: boolean, papelizVaultId: string, vaultNoteRelativePath: string): void {
  if (noteCheckKind === 'brought-back-after-power-cut') {
    dismissPapelizBroughtBackNote(papelizVaultId, vaultNoteRelativePath)
    return
  }
  if (noteCheckKind === 'newer-changes') {
    void (isPrimaryChoice ? applyPapelizNewerChanges : setAsidePapelizNewerChanges)(papelizVaultId, vaultNoteRelativePath)
    return
  }
  void (isPrimaryChoice ? getPapelizHeldNoteBack : keepPapelizHeldNoteAsItIs)(papelizVaultId, vaultNoteRelativePath)
}

// A strip at the top of the note, above its text, when something happened to it after a stop or in another app.
// Amber while what's on the disk may be wrong and the note waits for a choice; blue for a note brought back by
// itself, or for newer typing a stop kept aside. The note's text stays readable below it.
export function PapelizNoteCheckStrip({ papelizVaultId, vaultNoteRelativePath }: PapelizNoteCheckStripProps) {
  const noteCheckKey = makePapelizNoteCheckKey(papelizVaultId, vaultNoteRelativePath)
  const noteCheckKind = usePapelizNoteChecksStore((noteChecksState) => findPapelizNoteCheck(noteChecksState, papelizVaultId, vaultNoteRelativePath)?.noteCheckKind ?? null)
  const isNoteCheckBeingSettled = usePapelizNoteChecksStore((noteChecksState) => noteChecksState.noteCheckKeysBeingSettled.includes(noteCheckKey))
  const noteCheckFailureWords = usePapelizNoteChecksStore((noteChecksState) => noteChecksState.noteCheckFailureWordsByNoteCheckKey[noteCheckKey] ?? null)
  if (noteCheckKind === null) return null
  const noteCheckNoticeWords = papelizNoteCheckNoticeWords[noteCheckKind]
  const isNoteCheckAmber = noteCheckKind === 'emptied-by-another-app' || noteCheckKind === 'damaged-by-power-cut'
  const NoteCheckIcon = isNoteCheckAmber ? CircleAlert : History
  const noteCheckTitleId = `papeliz-note-check-title-${noteCheckKind}`
  return (
    <section
      role="status"
      aria-labelledby={noteCheckTitleId}
      data-papeliz-note-check-kind={noteCheckKind}
      className={joinPapelizClassNames(
        'papeliz-note-view-enter mx-auto mb-[18px] flex gap-3 rounded-2xl border px-4 py-3',
        isNoteCheckAmber ? 'border-papeliz-warning-ink/30 bg-papeliz-warning text-papeliz-warning-ink' : 'border-papeliz-blue-line bg-papeliz-blue-soft text-papeliz-ink',
      )}
      style={{ maxWidth: 'var(--papeliz-note-column-width)' }}
    >
      <NoteCheckIcon className={joinPapelizClassNames('mt-0.5 size-[18px] flex-none', isNoteCheckAmber ? 'text-papeliz-warning-ink' : 'text-papeliz-blue')} aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <h2 id={noteCheckTitleId} className={joinPapelizClassNames('text-[14px] font-semibold', !isNoteCheckAmber && 'text-papeliz-blue')}>
          {noteCheckNoticeWords.noteCheckTitle}
        </h2>
        <p className="mt-0.5 text-[13.5px] leading-snug">{noteCheckNoticeWords.noteCheckSentence}</p>
        <div className="mt-2.5 flex flex-wrap gap-2">
          <PapelizPillButton
            pillButtonVariant="primary"
            pillButtonSize="small"
            disabled={isNoteCheckBeingSettled}
            data-papeliz-note-check-choice="primary"
            onClick={() => runPapelizNoteCheckChoice(noteCheckKind, true, papelizVaultId, vaultNoteRelativePath)}
          >
            {noteCheckNoticeWords.primaryChoiceLabel}
          </PapelizPillButton>
          {noteCheckNoticeWords.secondaryChoiceLabel !== null && (
            <PapelizPillButton
              pillButtonVariant="outline"
              pillButtonSize="small"
              disabled={isNoteCheckBeingSettled}
              data-papeliz-note-check-choice="secondary"
              onClick={() => runPapelizNoteCheckChoice(noteCheckKind, false, papelizVaultId, vaultNoteRelativePath)}
            >
              {noteCheckNoticeWords.secondaryChoiceLabel}
            </PapelizPillButton>
          )}
        </div>
        {noteCheckFailureWords !== null && (
          <p role="alert" className="mt-2 text-[12.5px] font-medium">
            {noteCheckFailureWords}
          </p>
        )}
      </div>
    </section>
  )
}
