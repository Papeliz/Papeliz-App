import { Check, ChevronDown, ChevronUp, CircleAlert, CircleCheck, Copy, Info, Lightbulb, TriangleAlert, X, type LucideIcon } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { PapelizPillButton } from '../ui/papeliz-buttons'
import { PapelizNameHighlightedWords } from '../ui/papeliz-name-highlighted-words'
import { joinPapelizClassNames } from '../ui/papeliz-class-names'
import {
  formatPapelizWorkspaceIssueClock,
  readPapelizWorkspaceIssueAction,
  usePapelizWorkspaceIssueLogStore,
  type PapelizWorkspaceIssueLogEntry,
  type PapelizWorkspaceIssueLogLevel,
  type PapelizWorkspaceNoticeTone,
} from './papeliz-workspace-issue-log-store'
import { describePapelizWorkspaceNoticeFixHeading } from './papeliz-workspace-notice-catalogue'

// A notice's More Info window. A band across its top in the notice's own colour, with its icon, its title and a plain
// X; what happened in a line; the steps that fix it in a light green card; then the issue's log as a small table, each
// row with its level icon and time, an error as the last row with its code at the right. A slim Show More under the
// log opens every line of the issue in place, whole, scrolling both ways under a fixed header, icon and time, filling
// the box to its foot; an up arrow beside Copy in the header (Show Less) folds it back. Copy copies the window's words. The action (Try Again, Undo) runs across the foot; a window with no action has no foot.
// Esc, the X or a click outside closes it.

const papelizWorkspaceNoticeToneIcons: Record<PapelizWorkspaceNoticeTone, LucideIcon> = { success: CircleCheck, warning: TriangleAlert, error: CircleAlert }
const papelizWorkspaceIssueLevelIcons: Record<PapelizWorkspaceIssueLogLevel, LucideIcon> = { info: Info, warn: TriangleAlert, error: CircleAlert }
export const papelizWorkspaceIssueLevelNames: Record<PapelizWorkspaceIssueLogLevel, string> = { info: 'Info', warn: 'Warning', error: 'Error' }
const papelizWorkspaceNoticeWindowMotionMilliseconds = 220
const papelizWorkspaceNoticeWindowClosingMilliseconds = 150
const papelizWorkspaceNoticeCopiedShownMilliseconds = 1800

function isPapelizMotionReduced(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

// Writes text to the clipboard, through a hidden field where the clipboard can't be reached directly.
export async function copyPapelizWorkspaceIssueText(copiedText: string, focusBackElement: HTMLElement | null): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(copiedText)
    return true
  } catch {
    const copyField = document.createElement('textarea')
    copyField.value = copiedText
    copyField.setAttribute('readonly', '')
    copyField.style.position = 'fixed'
    copyField.style.opacity = '0'
    ;(focusBackElement?.closest('dialog') ?? document.body).append(copyField)
    copyField.select()
    let isCopied: boolean
    try {
      isCopied = document.execCommand('copy')
    } catch {
      isCopied = false
    }
    copyField.remove()
    focusBackElement?.focus({ preventScroll: true })
    return isCopied
  }
}

// Copy's way of saying it copied: "Copied" and a check for a moment, then its own look again.
export function usePapelizWorkspaceIssueCopyFeedback() {
  const [copyOutcome, setCopyOutcome] = useState<'idle' | 'copied' | 'failed'>('idle')
  const copyResetTimerRef = useRef(0)
  useEffect(() => () => window.clearTimeout(copyResetTimerRef.current), [])
  const showCopyOutcome = (isCopied: boolean) => {
    setCopyOutcome(isCopied ? 'copied' : 'failed')
    window.clearTimeout(copyResetTimerRef.current)
    copyResetTimerRef.current = window.setTimeout(() => setCopyOutcome('idle'), papelizWorkspaceNoticeCopiedShownMilliseconds)
  }
  return { copyOutcome, showCopyOutcome }
}

// A level's icon, its name in a small tooltip on hover or focus and as its accessible name.
export function PapelizWorkspaceIssueLevelIcon({ issueLogLevel, isFocusable }: { issueLogLevel: PapelizWorkspaceIssueLogLevel; isFocusable: boolean }) {
  const IssueLevelIcon = papelizWorkspaceIssueLevelIcons[issueLogLevel]
  return (
    <span
      role="img"
      aria-label={papelizWorkspaceIssueLevelNames[issueLogLevel]}
      tabIndex={isFocusable ? 0 : undefined}
      data-papeliz-issue-level-tip={papelizWorkspaceIssueLevelNames[issueLogLevel]}
      className={joinPapelizClassNames('papeliz-issue-level-icon', `papeliz-issue-level-${issueLogLevel}`)}
    >
      <IssueLevelIcon aria-hidden="true" />
    </span>
  )
}

// The level icons' tooltip: one for the window, shown above an icon while the pointer is over it or it has focus.
function PapelizWorkspaceIssueLevelTip({ issueLevelTipPlaceRef }: { issueLevelTipPlaceRef: RefObject<HTMLElement | null> }) {
  const [issueLevelTip, setIssueLevelTip] = useState<{ tipWords: string; tipLeft: number; tipTop: number; isTipBelow: boolean } | null>(null)
  useEffect(() => {
    const issueLevelTipPlace = issueLevelTipPlaceRef.current
    if (issueLevelTipPlace === null) return
    const showTipFor = (tipTarget: EventTarget | null) => {
      const levelIconElement = tipTarget instanceof Element ? tipTarget.closest<HTMLElement>('[data-papeliz-issue-level-tip]') : null
      if (levelIconElement === null) return false
      const iconRect = levelIconElement.getBoundingClientRect()
      const isTipBelow = iconRect.top < 40
      setIssueLevelTip({
        tipWords: levelIconElement.dataset.papelizIssueLevelTip ?? '',
        tipLeft: iconRect.left + iconRect.width / 2,
        tipTop: isTipBelow ? iconRect.bottom + 6 : iconRect.top - 6,
        isTipBelow,
      })
      return true
    }
    const showOnPointer = (pointerEvent: PointerEvent) => {
      if (!showTipFor(pointerEvent.target) && document.activeElement?.closest('[data-papeliz-issue-level-tip]') == null) setIssueLevelTip(null)
    }
    const showOnFocus = (focusEvent: FocusEvent) => {
      if (!showTipFor(focusEvent.target)) setIssueLevelTip(null)
    }
    const hideTip = () => setIssueLevelTip(null)
    issueLevelTipPlace.addEventListener('pointerover', showOnPointer)
    issueLevelTipPlace.addEventListener('pointerleave', hideTip)
    issueLevelTipPlace.addEventListener('focusin', showOnFocus)
    issueLevelTipPlace.addEventListener('focusout', hideTip)
    issueLevelTipPlace.addEventListener('scroll', hideTip, true)
    return () => {
      issueLevelTipPlace.removeEventListener('pointerover', showOnPointer)
      issueLevelTipPlace.removeEventListener('pointerleave', hideTip)
      issueLevelTipPlace.removeEventListener('focusin', showOnFocus)
      issueLevelTipPlace.removeEventListener('focusout', hideTip)
      issueLevelTipPlace.removeEventListener('scroll', hideTip, true)
    }
  }, [issueLevelTipPlaceRef])
  if (issueLevelTip === null) return null
  return (
    <span
      aria-hidden="true"
      className={joinPapelizClassNames('papeliz-issue-level-tip', issueLevelTip.isTipBelow && 'papeliz-issue-level-tip-below')}
      style={{ left: issueLevelTip.tipLeft, top: issueLevelTip.tipTop }}
    >
      {issueLevelTip.tipWords}
    </span>
  )
}

// Every line of one issue: a header row, then one row per line, the level as an icon, the time to the millisecond,
// the part of the app that wrote it and what happened. Rows never wrap; the table scrolls both ways inside its box,
// with its header at the top and each row's icon and time at the left.
export function PapelizWorkspaceIssueFullLogTable({ issueLogEntry, fullLogPlaceClassName }: { issueLogEntry: PapelizWorkspaceIssueLogEntry; fullLogPlaceClassName?: string }) {
  return (
    <div role="table" aria-label="This issue’s log" tabIndex={0} className={joinPapelizClassNames('papeliz-issue-full-log', fullLogPlaceClassName)}>
      <div role="row" className="papeliz-issue-full-log-row papeliz-issue-full-log-head">
        <span role="columnheader">
          <span className="sr-only">Level</span>
        </span>
        <span role="columnheader">Time</span>
        <span role="columnheader">Source</span>
        <span role="columnheader">Event</span>
      </div>
      {issueLogEntry.issueLogLines.map((issueLogLine, issueLogLineIndex) => (
        <div
          key={`${issueLogLine.issueLogLineAt}-${issueLogLineIndex}`}
          role="row"
          className={joinPapelizClassNames('papeliz-issue-full-log-row', `papeliz-issue-full-log-row-${issueLogLine.issueLogLineLevel}`, `papeliz-issue-full-log-kind-${issueLogLine.issueLogLineKind}`)}
        >
          <span role="cell" className="papeliz-issue-full-log-level">
            <PapelizWorkspaceIssueLevelIcon issueLogLevel={issueLogLine.issueLogLineLevel} isFocusable />
          </span>
          <span role="cell">
            <time dateTime={new Date(issueLogLine.issueLogLineAt).toISOString()}>{formatPapelizWorkspaceIssueClock(issueLogLine.issueLogLineAt, true)}</time>
          </span>
          <span role="cell" className="papeliz-issue-full-log-source">
            {issueLogLine.issueLogLineSource}
          </span>
          <span role="cell" className="papeliz-issue-full-log-text">
            {issueLogLine.issueLogLineWords}
          </span>
        </div>
      ))}
    </div>
  )
}

// The steps' heading: the issue's own ("How to Resolve"), or the tone's ("Try These Fixes").
function readPapelizWorkspaceIssueFixStepsHeading(issueLogEntry: PapelizWorkspaceIssueLogEntry): string {
  return issueLogEntry.issueFixStepsHeading ?? describePapelizWorkspaceNoticeFixHeading(issueLogEntry.workspaceNoticeTone, issueLogEntry.issueFixSteps.length)
}

// What Copy copies: the window's own words, its steps, its short log and the error, never a note's text.
function writePapelizWorkspaceIssueDetailsText(issueLogEntry: PapelizWorkspaceIssueLogEntry): string {
  const shortLogLines = issueLogEntry.issueLogLines.filter((issueLogLine) => issueLogLine.isIssueLogLineInShortLog)
  return [
    issueLogEntry.issueWindowTitle,
    ...(issueLogEntry.issueWindowLine === null ? [] : [issueLogEntry.issueWindowLine]),
    ...(issueLogEntry.issueFixSteps.length === 0
      ? []
      : ['', readPapelizWorkspaceIssueFixStepsHeading(issueLogEntry), ...issueLogEntry.issueFixSteps.map((fixStep, fixStepIndex) => `${fixStepIndex + 1}. ${fixStep}`)]),
    '',
    'What Happened',
    ...shortLogLines.map((issueLogLine) => `${formatPapelizWorkspaceIssueClock(issueLogLine.issueLogLineAt)}  ${issueLogLine.issueLogLineWords}`),
    ...(issueLogEntry.issueFailure === null ? [] : ['', 'Error', `${issueLogEntry.issueFailure.issueFailureCode}: ${issueLogEntry.issueFailure.issueFailureMessage}`]),
  ].join('\n')
}

interface PapelizWorkspaceNoticeMoreInfoDialogProps {
  workspaceIssueLogEntryId: string
  // From the notice, its action shows while this tab still holds it; Settings › Logs shows past issues without one.
  isIssueActionOffered: boolean
  // Inside the Settings gear the window stays in the gear's own tree, so a click in it isn't a click outside the gear.
  isNoticeDialogDrawnInPlace: boolean
  onNoticeDialogClose: () => void
}

export function PapelizWorkspaceNoticeMoreInfoDialog({ workspaceIssueLogEntryId, isIssueActionOffered, isNoticeDialogDrawnInPlace, onNoticeDialogClose }: PapelizWorkspaceNoticeMoreInfoDialogProps) {
  const issueLogEntry = usePapelizWorkspaceIssueLogStore(
    (issueLogState) => issueLogState.workspaceIssueLogEntries.find((loggedIssue) => loggedIssue.workspaceIssueLogEntryId === workspaceIssueLogEntryId) ?? null,
  )
  const noticeDialogRef = useRef<HTMLDialogElement>(null)
  const issueDetailsRef = useRef<HTMLDivElement>(null)
  const showMoreButtonRef = useRef<HTMLButtonElement>(null)
  const showLessButtonRef = useRef<HTMLButtonElement>(null)
  const [isFullLogOpen, setIsFullLogOpen] = useState(false)
  // Show More and Show Less trade places, so focus follows from one to the other when the one pressed had it.
  const isFullLogToggleFocusFollowingRef = useRef(false)
  const [isNoticeDialogClosing, setIsNoticeDialogClosing] = useState(false)
  const detailsStartHeightRef = useRef<number | null>(null)
  const { copyOutcome, showCopyOutcome } = usePapelizWorkspaceIssueCopyFeedback()
  const onNoticeDialogCloseRef = useRef(onNoticeDialogClose)
  useEffect(() => {
    onNoticeDialogCloseRef.current = onNoticeDialogClose
  })

  useEffect(() => {
    const noticeDialogElement = noticeDialogRef.current
    if (noticeDialogElement === null) return
    const focusedBeforeDialog = document.activeElement instanceof HTMLElement ? document.activeElement : null
    noticeDialogElement.showModal()
    noticeDialogElement.focus({ preventScroll: true })
    return () => {
      noticeDialogElement.close()
      if (focusedBeforeDialog?.isConnected && (document.activeElement === null || document.activeElement === document.body)) focusedBeforeDialog.focus({ preventScroll: true })
    }
  }, [])

  // An issue cleared from the log while its window is open closes the window.
  useEffect(() => {
    if (issueLogEntry === null) onNoticeDialogCloseRef.current()
  }, [issueLogEntry])

  // As it closes it stops being a dialog at once, and fades out; with reduced motion it goes at once.
  const closeNoticeDialog = () => {
    const noticeDialogElement = noticeDialogRef.current
    if (isNoticeDialogClosing) return
    if (noticeDialogElement === null || isPapelizMotionReduced() || typeof noticeDialogElement.animate !== 'function') {
      onNoticeDialogClose()
      return
    }
    setIsNoticeDialogClosing(true)
    noticeDialogElement.animate(
      [
        { opacity: 1, transform: 'none' },
        { opacity: 0, transform: 'translateY(6px) scale(0.98)' },
      ],
      { duration: papelizWorkspaceNoticeWindowClosingMilliseconds, easing: 'ease-in', fill: 'forwards' },
    )
    noticeDialogElement
      .animate([{ opacity: 1 }, { opacity: 0 }], { duration: papelizWorkspaceNoticeWindowClosingMilliseconds + 10, easing: 'ease-out', fill: 'forwards', pseudoElement: '::backdrop' })
      .finished.then(
        () => onNoticeDialogCloseRef.current(),
        () => onNoticeDialogCloseRef.current(),
      )
  }

  const toggleFullLog = (isFullLogOpening: boolean, toggleButtonElement: HTMLButtonElement) => {
    detailsStartHeightRef.current = issueDetailsRef.current?.offsetHeight ?? null
    isFullLogToggleFocusFollowingRef.current = document.activeElement === toggleButtonElement
    setIsFullLogOpen(isFullLogOpening)
  }

  // Show More's motion: the details box's height glides to its new size while the new rows fade in.
  useLayoutEffect(() => {
    if (isFullLogToggleFocusFollowingRef.current) {
      isFullLogToggleFocusFollowingRef.current = false
      ;(isFullLogOpen ? showLessButtonRef : showMoreButtonRef).current?.focus({ preventScroll: true })
    }
    const detailsStartHeight = detailsStartHeightRef.current
    const issueDetailsElement = issueDetailsRef.current
    detailsStartHeightRef.current = null
    if (detailsStartHeight === null || issueDetailsElement === null || isPapelizMotionReduced() || typeof issueDetailsElement.animate !== 'function') return
    const detailsEndHeight = issueDetailsElement.offsetHeight
    issueDetailsElement.style.overflow = 'hidden'
    issueDetailsElement
      .animate([{ height: `${detailsStartHeight}px` }, { height: `${detailsEndHeight}px` }], { duration: papelizWorkspaceNoticeWindowMotionMilliseconds, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' })
      .finished.then(
        () => {
          issueDetailsElement.style.overflow = ''
        },
        () => {
          issueDetailsElement.style.overflow = ''
        },
      )
    issueDetailsElement
      .querySelector('[data-papeliz-issue-details-content]')
      ?.animate(
        [
          { opacity: 0, transform: 'translateY(-4px)' },
          { opacity: 1, transform: 'none' },
        ],
        { duration: papelizWorkspaceNoticeWindowMotionMilliseconds, easing: 'ease-out' },
      )
  }, [isFullLogOpen])

  if (issueLogEntry === null) return null
  const NoticeToneIcon = papelizWorkspaceNoticeToneIcons[issueLogEntry.workspaceNoticeTone]
  const noticeDialogTitleId = `papeliz-notice-window-title-${issueLogEntry.workspaceIssueLogEntryId}`
  const shortLogLines = issueLogEntry.issueLogLines.filter((issueLogLine) => issueLogLine.isIssueLogLineInShortLog)
  const issueFailure = issueLogEntry.issueFailure
  const onIssueAction = isIssueActionOffered ? readPapelizWorkspaceIssueAction(issueLogEntry.workspaceIssueLogEntryId) : null

  const noticeDialog: ReactNode = (
    <dialog
      ref={noticeDialogRef}
      aria-labelledby={noticeDialogTitleId}
      aria-hidden={isNoticeDialogClosing || undefined}
      tabIndex={-1}
      data-papeliz-notice-tone={issueLogEntry.workspaceNoticeTone}
      className={joinPapelizClassNames('papeliz-notice-window', isNoticeDialogClosing && 'papeliz-notice-window-closing')}
      onKeyDown={(keyboardEvent) => {
        if (keyboardEvent.key !== 'Escape') return
        // Handled here, so the gear behind doesn't close on the same Esc.
        keyboardEvent.preventDefault()
        keyboardEvent.stopPropagation()
        closeNoticeDialog()
      }}
      onCancel={(cancelEvent) => {
        cancelEvent.preventDefault()
        closeNoticeDialog()
      }}
      onClick={(clickEvent) => {
        // A click on the dim layer around the window lands on the dialog itself, outside its box.
        if (clickEvent.target !== clickEvent.currentTarget) return
        const dialogRect = clickEvent.currentTarget.getBoundingClientRect()
        const isClickOutsideBox =
          clickEvent.clientX < dialogRect.left || clickEvent.clientX > dialogRect.right || clickEvent.clientY < dialogRect.top || clickEvent.clientY > dialogRect.bottom
        if (isClickOutsideBox) closeNoticeDialog()
      }}
    >
      <div className="papeliz-notice-window-band">
        <span className="papeliz-notice-window-tile">
          <NoticeToneIcon aria-hidden="true" />
        </span>
        <h2 id={noticeDialogTitleId} className="papeliz-notice-window-title">
          {issueLogEntry.issueWindowTitle}
        </h2>
        <button type="button" className="papeliz-notice-window-x" aria-label="Close" title="Close" onClick={closeNoticeDialog}>
          <X aria-hidden="true" />
        </button>
      </div>
      {issueLogEntry.issueWindowLine !== null && (
        <p className="papeliz-notice-window-line">
          <PapelizNameHighlightedWords highlightedWords={issueLogEntry.issueWindowLine} />
        </p>
      )}
      {issueLogEntry.issueFixSteps.length > 0 && (
        <div className="papeliz-notice-window-fix">
          <h3 className="papeliz-notice-window-fix-heading">
            <Lightbulb aria-hidden="true" />
            {readPapelizWorkspaceIssueFixStepsHeading(issueLogEntry)}
          </h3>
          <ol className="papeliz-notice-window-fix-steps">
            {issueLogEntry.issueFixSteps.map((fixStep) => (
              <li key={fixStep}>
                <span className="papeliz-notice-window-fix-step">
                  <PapelizNameHighlightedWords highlightedWords={fixStep} />
                </span>
              </li>
            ))}
          </ol>
        </div>
      )}
      <div ref={issueDetailsRef} className={joinPapelizClassNames('papeliz-notice-window-details', isFullLogOpen && 'papeliz-notice-window-details-open')}>
        <div className="papeliz-notice-window-details-tools">
          {isFullLogOpen && (
            <button
              ref={showLessButtonRef}
              type="button"
              aria-expanded="true"
              aria-label="Show Less"
              title="Show Less"
              className="papeliz-notice-window-details-tool papeliz-notice-window-show-less"
              onClick={(clickEvent) => toggleFullLog(false, clickEvent.currentTarget)}
            >
              <ChevronUp aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            className={joinPapelizClassNames('papeliz-notice-window-details-tool', copyOutcome !== 'idle' && 'papeliz-issue-copy-done')}
            title="Copy Details"
            onClick={(clickEvent) => {
              const copyButton = clickEvent.currentTarget
              void copyPapelizWorkspaceIssueText(writePapelizWorkspaceIssueDetailsText(issueLogEntry), copyButton).then(showCopyOutcome)
            }}
          >
            <span className={copyOutcome === 'idle' ? 'sr-only' : undefined}>{copyOutcome === 'copied' ? 'Copied' : copyOutcome === 'failed' ? 'Couldn’t copy' : 'Copy Details'}</span>
            {copyOutcome === 'copied' ? <Check key="copied" aria-hidden="true" /> : <Copy key="copy" aria-hidden="true" />}
          </button>
        </div>
        {isFullLogOpen ? (
          <div data-papeliz-issue-details-content>
            <PapelizWorkspaceIssueFullLogTable issueLogEntry={issueLogEntry} fullLogPlaceClassName="papeliz-issue-full-log-in-window" />
          </div>
        ) : (
          <ol className="papeliz-notice-window-short-log" aria-label="What Happened" data-papeliz-issue-details-content>
            {shortLogLines.map((issueLogLine, issueLogLineIndex) => (
              <li key={`${issueLogLine.issueLogLineAt}-${issueLogLineIndex}`} className={`papeliz-notice-window-short-log-${issueLogLine.issueLogLineLevel}`}>
                <PapelizWorkspaceIssueLevelIcon issueLogLevel={issueLogLine.issueLogLineLevel} isFocusable={false} />
                <time>{formatPapelizWorkspaceIssueClock(issueLogLine.issueLogLineAt)}</time>
                <span className="papeliz-notice-window-short-log-words" title={issueLogLine.issueLogLineWords}>
                  {issueLogLine.issueLogLineWords}
                </span>
              </li>
            ))}
            {issueFailure !== null && (
              // The error is the log's last row: its icon, the failure's time, the message, and the code at the right.
              <li className="papeliz-notice-window-short-log-failure">
                <PapelizWorkspaceIssueLevelIcon issueLogLevel="error" isFocusable={false} />
                <time>{formatPapelizWorkspaceIssueClock(issueFailure.issueFailureAt)}</time>
                <span className="papeliz-notice-window-short-log-failure-words">
                  <span className="sr-only">Error: </span>
                  <span className="papeliz-notice-window-short-log-failure-message" title={issueFailure.issueFailureMessage}>
                    {issueFailure.issueFailureMessage}
                  </span>{' '}
                  <span className="papeliz-notice-window-short-log-failure-code">{issueFailure.issueFailureCode}</span>
                </span>
              </li>
            )}
          </ol>
        )}
        {!isFullLogOpen && (
          <button
            ref={showMoreButtonRef}
            type="button"
            aria-expanded="false"
            className="papeliz-notice-window-show-more"
            onClick={(clickEvent) => toggleFullLog(true, clickEvent.currentTarget)}
          >
            Show More
            <ChevronDown aria-hidden="true" />
          </button>
        )}
      </div>
      {onIssueAction !== null && issueLogEntry.issueActionLabel !== null && (
        <div className="papeliz-notice-window-foot">
          <PapelizPillButton
            pillButtonVariant="primary"
            pillButtonSize="medium"
            className="w-full"
            onClick={() => {
              onIssueAction()
              closeNoticeDialog()
            }}
          >
            {issueLogEntry.issueActionLabel}
          </PapelizPillButton>
        </div>
      )}
      <PapelizWorkspaceIssueLevelTip issueLevelTipPlaceRef={noticeDialogRef} />
    </dialog>
  )
  return isNoticeDialogDrawnInPlace ? noticeDialog : createPortal(noticeDialog, document.body)
}
