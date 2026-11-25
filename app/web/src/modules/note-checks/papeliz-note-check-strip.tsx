import { Lock } from 'lucide-react'
import { useState, type CSSProperties } from 'react'
import { joinPapelizClassNames } from '../ui/papeliz-class-names'
import { PapelizConfirmDialog } from '../ui/papeliz-confirm-dialog'
import { PapelizWorkspaceNoticeFilledIcon } from '../workspace/papeliz-workspace-notice'
import { dismissPapelizBroughtBackNote, findPapelizNoteCheck, makePapelizNoteCheckKey, usePapelizNoteChecksStore } from './papeliz-note-checks-store'
import { getPapelizHeldNoteBack, keepPapelizHeldNoteAsItIs } from './papeliz-note-checks-sync-held-files'
import {
  papelizDamagedNoteWords,
  papelizNoteCheckChoiceFailureTitles,
  papelizNoteCheckNoticeWords,
  papelizNoteCheckTryAgainLabel,
  type PapelizNoteCheckChoiceName,
} from './papeliz-note-checks-words'
import { applyPapelizNewerChanges, setAsidePapelizNewerChanges } from './papeliz-note-checks-workspace-watch'

interface PapelizNoteCheckStripProps {
  papelizVaultId: string
  vaultNoteRelativePath: string
}

// What each button does.
function runPapelizNoteCheckChoice(noteCheckChoiceName: PapelizNoteCheckChoiceName, papelizVaultId: string, vaultNoteRelativePath: string): void {
  if (noteCheckChoiceName === 'got-it') dismissPapelizBroughtBackNote(papelizVaultId, vaultNoteRelativePath)
  if (noteCheckChoiceName === 'get-it-back') void getPapelizHeldNoteBack(papelizVaultId, vaultNoteRelativePath)
  if (noteCheckChoiceName === 'keep-as-it-is') void keepPapelizHeldNoteAsItIs(papelizVaultId, vaultNoteRelativePath)
  if (noteCheckChoiceName === 'use-newer-changes') void applyPapelizNewerChanges(papelizVaultId, vaultNoteRelativePath)
  if (noteCheckChoiceName === 'keep-this-one') void setAsidePapelizNewerChanges(papelizVaultId, vaultNoteRelativePath)
}

// The notices' tone tokens (papeliz-webapp.css) give an amber or red card its ground and ink by the tone's name. Blue,
// which no notice wears, is set here from the app's blues.
const papelizNoteCheckBlueToneStyle = { '--papeliz-notice-ground': 'var(--color-papeliz-blue-soft)', '--papeliz-notice-ink': 'var(--color-papeliz-blue)' } as CSSProperties

// A filled "i" for a blue card, made as the notices' filled icons are: a disc in the ink with its mark cut out in the
// ground.
function PapelizNoteCheckInfoFilledIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="12" fill="currentColor" />
      <g fill="none" strokeWidth="2.6" strokeLinecap="round" style={{ stroke: 'var(--papeliz-notice-ground)' }}>
        <path d="M12 11.2v5.4" />
        <path d="M12 7.6h.01" />
      </g>
    </svg>
  )
}

// A card's button in the card's own colour: the main action filled with the ink, the other outlined.
const papelizNoteCheckButtonClassName =
  'rounded-lg border-[1.5px] border-[var(--papeliz-notice-ink)] px-3 py-[5px] text-[12.5px] font-semibold whitespace-nowrap transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--papeliz-notice-ink)] disabled:cursor-default disabled:opacity-60'
const papelizNoteCheckMainButtonClassName =
  'bg-[var(--papeliz-notice-ink)] text-[var(--papeliz-notice-ground)] enabled:hover:bg-[color-mix(in_srgb,var(--papeliz-notice-ink)_86%,var(--papeliz-notice-ground))]'
const papelizNoteCheckOtherButtonClassName = 'bg-transparent text-[var(--papeliz-notice-ink)] enabled:hover:bg-[color-mix(in_srgb,var(--papeliz-notice-ink)_12%,transparent)]'

// A card at the top of the note, above its text, when something happened to it after a stop or in another app, in the
// look of the workspace's notices: one row of the filled icon, the title over one short sentence, and the buttons on
// the right, the main action rightmost; on a narrow window the buttons wrap under the words. Amber while what's on the
// disk may be wrong and the note waits for a choice; blue for a note brought back by itself, or for newer typing a stop
// kept aside. A choice that failed shows as a slim red row joined to the card's bottom, its button reading Try Again;
// the row hides while the next try runs.
export function PapelizNoteCheckStrip({ papelizVaultId, vaultNoteRelativePath }: PapelizNoteCheckStripProps) {
  const noteCheckKey = makePapelizNoteCheckKey(papelizVaultId, vaultNoteRelativePath)
  const noteCheckKind = usePapelizNoteChecksStore((noteChecksState) => findPapelizNoteCheck(noteChecksState, papelizVaultId, vaultNoteRelativePath)?.noteCheckKind ?? null)
  const isNoteCheckBeingSettled = usePapelizNoteChecksStore((noteChecksState) => noteChecksState.noteCheckKeysBeingSettled.includes(noteCheckKey))
  const noteCheckChoiceFailure = usePapelizNoteChecksStore((noteChecksState) => noteChecksState.noteCheckChoiceFailuresByNoteCheckKey[noteCheckKey] ?? null)
  const [isReadOnlyWindowShown, setReadOnlyWindowShown] = useState(false)
  // The Read-Only window belongs to this damaged note's check: when the check ends or turns into another kind, it
  // closes, and it never opens again by itself for a later check of the note.
  const [readOnlyWindowNoteCheckKind, setReadOnlyWindowNoteCheckKind] = useState(noteCheckKind)
  if (noteCheckKind !== readOnlyWindowNoteCheckKind) {
    setReadOnlyWindowNoteCheckKind(noteCheckKind)
    setReadOnlyWindowShown(false)
  }
  if (noteCheckKind === null) return null
  const noteCheckNoticeWords = papelizNoteCheckNoticeWords[noteCheckKind]
  const isNoteCheckAmber = noteCheckKind === 'emptied' || noteCheckKind === 'damaged-by-power-cut'
  const noteCheckTitleId = `papeliz-note-check-title-${noteCheckKind}`
  // The failure of one of this card's own choices; it hides while a try runs.
  const shownNoteCheckChoiceFailure =
    noteCheckChoiceFailure !== null &&
    (noteCheckChoiceFailure.failedNoteCheckChoiceName === noteCheckNoticeWords.primaryChoiceName ||
      noteCheckChoiceFailure.failedNoteCheckChoiceName === noteCheckNoticeWords.secondaryChoiceName)
      ? noteCheckChoiceFailure
      : null
  const noteCheckChoiceButtons = [
    { noteCheckChoiceName: noteCheckNoticeWords.secondaryChoiceName, noteCheckChoiceLabel: noteCheckNoticeWords.secondaryChoiceLabel, isMainNoteCheckChoice: false },
    { noteCheckChoiceName: noteCheckNoticeWords.primaryChoiceName, noteCheckChoiceLabel: noteCheckNoticeWords.primaryChoiceLabel, isMainNoteCheckChoice: true },
  ]
  return (
    <>
      {/* The card is the one live region, polite, for its news and its failure: the red row inside it is read out once,
          when it appears, and the buttons are kept out of it, so a label turning to Try Again isn't read out too. */}
      <section
        role="status"
        aria-labelledby={noteCheckTitleId}
        data-papeliz-note-check-kind={noteCheckKind}
        data-papeliz-notice-tone={isNoteCheckAmber ? 'warning' : undefined}
        className="papeliz-note-view-enter mx-auto mb-[18px]"
        style={{ maxWidth: 'var(--papeliz-note-column-width)', ...(isNoteCheckAmber ? {} : papelizNoteCheckBlueToneStyle) }}
      >
        <div
          className={joinPapelizClassNames(
            'flex items-center gap-2.5 border-2 border-[var(--papeliz-notice-ink)] bg-[var(--papeliz-notice-ground)] px-2.5 py-2 text-[13px] leading-[1.375] font-medium text-[var(--papeliz-notice-ink)]',
            shownNoteCheckChoiceFailure !== null && !isNoteCheckBeingSettled ? 'rounded-t-xl' : 'rounded-xl',
          )}
        >
          <span className="grid size-[26px] flex-none place-items-center">
            {isNoteCheckAmber ? (
              <PapelizWorkspaceNoticeFilledIcon workspaceNoticeTone="warning" className="size-4" />
            ) : (
              <PapelizNoteCheckInfoFilledIcon className="size-4" />
            )}
          </span>
          <div className="flex min-w-0 flex-1 flex-wrap items-center justify-end gap-x-3 gap-y-2">
            <div className="min-w-[min(12rem,100%)] flex-[1_1_12rem]">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <h2 id={noteCheckTitleId} className="font-bold">
                  {noteCheckNoticeWords.noteCheckTitle}
                </h2>
                {/* A damaged note is read-only, so its broken text can't be saved and sent over the good copy on the other
                    devices. The mark says why typing does nothing, and opens a window that says so in full. */}
                {noteCheckKind === 'damaged-by-power-cut' && (
                  <button
                    type="button"
                    aria-haspopup="dialog"
                    aria-label={papelizDamagedNoteWords.readOnlyMarkAccessibleName}
                    data-papeliz-damaged-note-read-only-mark=""
                    onClick={() => setReadOnlyWindowShown(true)}
                    className="inline-flex items-center gap-[3px] rounded-full border border-current px-1.5 text-[11px] leading-4 font-semibold opacity-85 transition-[background-color,opacity] duration-150 hover:bg-[color-mix(in_srgb,currentColor_16%,transparent)] hover:opacity-100 focus-visible:opacity-100"
                  >
                    <Lock className="size-[11px]" strokeWidth={2.4} aria-hidden="true" />
                    {papelizDamagedNoteWords.readOnlyMarkLabel}
                  </button>
                )}
              </div>
              <p>{noteCheckNoticeWords.noteCheckSentence}</p>
            </div>
            <div aria-live="off" data-papeliz-note-check-choices="" className="flex flex-none flex-wrap justify-end gap-1.5">
              {noteCheckChoiceButtons.map(({ noteCheckChoiceName, noteCheckChoiceLabel, isMainNoteCheckChoice }) =>
                noteCheckChoiceName === null || noteCheckChoiceLabel === null ? null : (
                  <button
                    key={noteCheckChoiceName}
                    type="button"
                    disabled={isNoteCheckBeingSettled}
                    data-papeliz-note-check-choice={isMainNoteCheckChoice ? 'primary' : 'secondary'}
                    onClick={() => runPapelizNoteCheckChoice(noteCheckChoiceName, papelizVaultId, vaultNoteRelativePath)}
                    className={joinPapelizClassNames(
                      papelizNoteCheckButtonClassName,
                      isMainNoteCheckChoice ? papelizNoteCheckMainButtonClassName : papelizNoteCheckOtherButtonClassName,
                    )}
                  >
                    {shownNoteCheckChoiceFailure?.failedNoteCheckChoiceName === noteCheckChoiceName ? papelizNoteCheckTryAgainLabel : noteCheckChoiceLabel}
                  </button>
                ),
              )}
            </div>
          </div>
        </div>
        {shownNoteCheckChoiceFailure !== null && !isNoteCheckBeingSettled && (
          <div
            data-papeliz-notice-tone="error"
            data-papeliz-note-check-failure=""
            className="flex items-center gap-2.5 rounded-b-xl border-2 border-t-0 border-[var(--papeliz-notice-ink)] bg-[var(--papeliz-notice-ground)] px-2.5 py-[5px] text-[12.5px] leading-[1.375] font-medium text-[var(--papeliz-notice-ink)]"
          >
            <span className="grid w-[26px] flex-none place-items-center">
              <PapelizWorkspaceNoticeFilledIcon workspaceNoticeTone="error" className="size-3.5" />
            </span>
            <p className="min-w-0">
              <strong className="font-bold">{papelizNoteCheckChoiceFailureTitles[shownNoteCheckChoiceFailure.failedNoteCheckChoiceName]}:</strong>{' '}
              {shownNoteCheckChoiceFailure.noteCheckFailureReason}
            </p>
          </div>
        )}
      </section>
      {isReadOnlyWindowShown && noteCheckKind === 'damaged-by-power-cut' && (
        <PapelizConfirmDialog
          confirmDialogTitle={papelizDamagedNoteWords.readOnlyWindowTitle}
          confirmDialogBody={papelizDamagedNoteWords.readOnlyWindowSentences.map((readOnlyWindowSentence, sentenceIndex) => (
            <p key={readOnlyWindowSentence} className={sentenceIndex > 0 ? 'mt-2' : undefined}>
              {readOnlyWindowSentence}
            </p>
          ))}
          confirmButtonLabel={papelizDamagedNoteWords.readOnlyWindowConfirmLabel}
          onCancel={() => setReadOnlyWindowShown(false)}
          onConfirm={() => {
            setReadOnlyWindowShown(false)
            runPapelizNoteCheckChoice('get-it-back', papelizVaultId, vaultNoteRelativePath)
          }}
        />
      )}
    </>
  )
}
