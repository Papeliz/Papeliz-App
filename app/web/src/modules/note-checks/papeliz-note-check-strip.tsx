import { useState, type CSSProperties } from 'react'
import { joinPapelizClassNames } from '../ui/papeliz-class-names'
import { showPapelizEyePreviewerPreviewOnlyNotice } from '../workspace/papeliz-eye-previewer-notice'
import { isPapelizEyePreviewerVaultId } from '../workspace/papeliz-eye-previewer-vault-id'
import { PapelizWorkspaceNoticeFilledIcon } from '../workspace/papeliz-workspace-notice'
import { dismissPapelizBroughtBackNote, findPapelizNoteCheck, makePapelizNoteCheckKey, usePapelizNoteChecksStore } from './papeliz-note-checks-store'
import { getPapelizHeldNoteBack, keepPapelizHeldNoteAsItIs } from './papeliz-note-checks-sync-held-files'
import {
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

// What each button does. Not Now is the card's own (it puts the card away), so it isn't here. On the eye previewer's
// made-up vault (development builds only) a choice reaches neither Sync nor the disk: it only says it's a preview.
function runPapelizNoteCheckChoice(noteCheckChoiceName: PapelizNoteCheckChoiceName, papelizVaultId: string, vaultNoteRelativePath: string): void {
  if (isPapelizEyePreviewerVaultId(papelizVaultId)) {
    showPapelizEyePreviewerPreviewOnlyNotice('Nothing changed: this is only a preview.')
    return
  }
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

// The note panel's space above the note (papeliz-note-area.tsx): the card takes it back to hang from the tab row's line,
// and leaves the same space under it before the note.
const papelizNoteCheckCardHangingSpaceClassName = '-mt-6 mb-6 sm:-mt-[22px] sm:mb-[22px]'
// A soft shadow under the card's bottom edge, as if it hung over the note.
const papelizNoteCheckCardBottomShadowClassName = 'shadow-[0_8px_16px_-10px_rgb(16_24_40/0.4)]'

// A card hanging from the tab row at the top of the note, above its text, when something happened to it after a stop
// or in another app, in the look of the workspace's notices: the width of the note's text column, its top edge on the
// tab row's line with no top border, its sides running up into that line, and only its bottom corners rounded. It
// scrolls with the note. One row of the filled icon, the title over one short sentence, and the buttons on the right,
// the main action rightmost; on a narrow window the buttons wrap under the words. Amber while what's on the disk may be
// wrong and the note waits for a choice; blue for a note brought back by itself, or for newer typing a stop kept aside.
// A choice that failed shows as a slim red row hanging under the card, its button reading Try Again; the row hides while
// the next try runs.
export function PapelizNoteCheckStrip({ papelizVaultId, vaultNoteRelativePath }: PapelizNoteCheckStripProps) {
  const noteCheckKey = makePapelizNoteCheckKey(papelizVaultId, vaultNoteRelativePath)
  const noteCheckKind = usePapelizNoteChecksStore((noteChecksState) => findPapelizNoteCheck(noteChecksState, papelizVaultId, vaultNoteRelativePath)?.noteCheckKind ?? null)
  const isNoteCheckBeingSettled = usePapelizNoteChecksStore((noteChecksState) => noteChecksState.noteCheckKeysBeingSettled.includes(noteCheckKey))
  const noteCheckChoiceFailure = usePapelizNoteChecksStore((noteChecksState) => noteChecksState.noteCheckChoiceFailuresByNoteCheckKey[noteCheckKey] ?? null)
  const noteCheckCardsShownAgainCount = usePapelizNoteChecksStore((noteChecksState) => noteChecksState.noteCheckCardsShownAgainCount)
  // Not Now puts this card away for now: the note stays as it is (a damaged one read-only behind its placeholder), and
  // its file list label and the status bar's count stay. The card is back when the note is opened again (the note's
  // panel, and this card with it, start afresh) or when the count is pressed.
  const [noteCheckPutAwayForNow, setNoteCheckPutAwayForNow] = useState<{ putAwayNoteCheckKind: string; putAwayAtShownAgainCount: number } | null>(null)
  if (noteCheckKind === null) return null
  if (
    noteCheckPutAwayForNow !== null &&
    noteCheckPutAwayForNow.putAwayNoteCheckKind === noteCheckKind &&
    noteCheckPutAwayForNow.putAwayAtShownAgainCount === noteCheckCardsShownAgainCount
  ) {
    return null
  }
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
  // The red row, hidden while a try runs.
  const noteCheckFailureInRow = isNoteCheckBeingSettled ? null : shownNoteCheckChoiceFailure
  const noteCheckChoiceButtons = [
    { noteCheckChoiceName: noteCheckNoticeWords.secondaryChoiceName, noteCheckChoiceLabel: noteCheckNoticeWords.secondaryChoiceLabel, isMainNoteCheckChoice: false },
    { noteCheckChoiceName: noteCheckNoticeWords.primaryChoiceName, noteCheckChoiceLabel: noteCheckNoticeWords.primaryChoiceLabel, isMainNoteCheckChoice: true },
  ]
  // The card is the one live region, polite, for its news and its failure: the red row inside it is read out once, when
  // it appears, and the buttons are kept out of it, so a label turning to Try Again isn't read out too.
  return (
    <section
      role="status"
      aria-labelledby={noteCheckTitleId}
      data-papeliz-note-check-kind={noteCheckKind}
      data-papeliz-notice-tone={isNoteCheckAmber ? 'warning' : undefined}
      className={joinPapelizClassNames('papeliz-note-view-enter mx-auto', papelizNoteCheckCardHangingSpaceClassName)}
      style={{ maxWidth: 'var(--papeliz-note-column-width)', ...(isNoteCheckAmber ? {} : papelizNoteCheckBlueToneStyle) }}
    >
      <div
        className={joinPapelizClassNames(
          'flex items-center gap-2.5 border-2 border-t-0 border-[var(--papeliz-notice-ink)] bg-[var(--papeliz-notice-ground)] px-2.5 py-2 text-[13px] leading-[1.375] font-medium text-[var(--papeliz-notice-ink)]',
          noteCheckFailureInRow !== null ? 'rounded-none' : joinPapelizClassNames('rounded-b-xl', papelizNoteCheckCardBottomShadowClassName),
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
            <h2 id={noteCheckTitleId} className="font-bold">
              {noteCheckNoticeWords.noteCheckTitle}
            </h2>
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
                  onClick={() => {
                    if (noteCheckChoiceName === 'not-now') {
                      setNoteCheckPutAwayForNow({ putAwayNoteCheckKind: noteCheckKind, putAwayAtShownAgainCount: noteCheckCardsShownAgainCount })
                      return
                    }
                    runPapelizNoteCheckChoice(noteCheckChoiceName, papelizVaultId, vaultNoteRelativePath)
                  }}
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
      {noteCheckFailureInRow !== null && (
        <div
          data-papeliz-notice-tone="error"
          data-papeliz-note-check-failure=""
          className={joinPapelizClassNames(
            'flex items-center gap-2.5 rounded-b-xl border-2 border-t-0 border-[var(--papeliz-notice-ink)] bg-[var(--papeliz-notice-ground)] px-2.5 py-[5px] text-[12.5px] leading-[1.375] font-medium text-[var(--papeliz-notice-ink)]',
            papelizNoteCheckCardBottomShadowClassName,
          )}
        >
          <span className="grid w-[26px] flex-none place-items-center">
            <PapelizWorkspaceNoticeFilledIcon workspaceNoticeTone="error" className="size-3.5" />
          </span>
          <p className="min-w-0">
            <strong className="font-bold">{papelizNoteCheckChoiceFailureTitles[noteCheckFailureInRow.failedNoteCheckChoiceName]}:</strong>{' '}
            {noteCheckFailureInRow.noteCheckFailureReason}
          </p>
        </div>
      )}
    </section>
  )
}
