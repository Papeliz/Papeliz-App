import { CircleAlert, CircleHelp, Lightbulb, type LucideIcon } from 'lucide-react'
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { PapelizPillButton } from '../ui/papeliz-buttons'
import { joinPapelizClassNames } from '../ui/papeliz-class-names'
import { PapelizLoadingRing } from '../ui/papeliz-loading-ring'
import { PapelizNameHighlightedWords } from '../ui/papeliz-name-highlighted-words'
import { describePapelizWorkspaceNoticeFixHeading } from './papeliz-workspace-notice-catalogue'

// What a start card panel shows in place of its content when a press needs a word first: a question (a blue tile), an
// error (a red tile), or a wait (the loading ring in a blue tile). It is the panel's own empty look: the icon in its
// tile, the title and the line; then any rows the question names, Try These Fixes in More Info's light green card when
// there are steps, and Cancel on the left with the actions on the right. Cancel alone where there's no action. A wait
// has no buttons. There is no close button: Cancel, or Esc inside it, brings the panel's content back.

export type PapelizStartCardPanelMessageTone = 'question' | 'error' | 'waiting'

export interface PapelizStartCardPanelMessageAction {
  startCardPanelMessageActionLabel: string
  // The main action is blue; a second one is outlined.
  startCardPanelMessageActionVariant: 'primary' | 'outline'
  onStartCardPanelMessageAction: () => void
}

interface PapelizStartCardPanelMessageProps {
  startCardPanelMessageTone: PapelizStartCardPanelMessageTone
  // The tile's icon; by default an alert for an error and a question mark for a question.
  StartCardPanelMessageIcon?: LucideIcon
  startCardPanelMessageTitle: string
  startCardPanelMessageLine: ReactNode
  startCardPanelMessageFixSteps?: readonly string[]
  // Rows under the line, such as the folders a question is about.
  startCardPanelMessageRows?: ReactNode
  startCardPanelMessageActions?: readonly PapelizStartCardPanelMessageAction[]
  // Null for a wait, which can't be cancelled from here.
  onStartCardPanelMessageCancel: (() => void) | null
  className?: string
}

// More Info's light green fix card, in the panel, with the colours it has on a notice.
const papelizStartCardPanelMessageFixCardStyle = {
  '--papeliz-issue-fix-ground': 'color-mix(in srgb, var(--color-papeliz-diff-added) 70%, var(--color-papeliz-surface))',
  '--papeliz-issue-fix-ink': 'var(--color-papeliz-diff-added-ink)',
  '--papeliz-issue-fix-line': 'color-mix(in srgb, var(--color-papeliz-diff-added-ink) 18%, var(--color-papeliz-diff-added))',
} as CSSProperties

export function PapelizStartCardPanelMessage({
  startCardPanelMessageTone,
  StartCardPanelMessageIcon,
  startCardPanelMessageTitle,
  startCardPanelMessageLine,
  startCardPanelMessageFixSteps = [],
  startCardPanelMessageRows,
  startCardPanelMessageActions = [],
  onStartCardPanelMessageCancel,
  className,
}: PapelizStartCardPanelMessageProps) {
  const startCardPanelMessageTitleRef = useRef<HTMLHeadingElement>(null)
  // What focus goes back to once the message goes, read once as it appears.
  const [focusedBeforeStartCardPanelMessage] = useState(() =>
    document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null,
  )
  // A question or an error takes the focus to its title, so it is read out; a wait leaves the focus where it is.
  const isStartCardPanelMessageWaiting = startCardPanelMessageTone === 'waiting'
  useEffect(() => {
    if (!isStartCardPanelMessageWaiting) startCardPanelMessageTitleRef.current?.focus({ preventScroll: true })
    return () => {
      if (focusedBeforeStartCardPanelMessage?.isConnected && (document.activeElement === null || document.activeElement === document.body)) {
        focusedBeforeStartCardPanelMessage.focus({ preventScroll: true })
      }
    }
  }, [focusedBeforeStartCardPanelMessage, isStartCardPanelMessageWaiting])

  const TileIcon = StartCardPanelMessageIcon ?? (startCardPanelMessageTone === 'error' ? CircleAlert : CircleHelp)
  const fixStepCount = startCardPanelMessageFixSteps.length
  return (
    <div
      role={startCardPanelMessageTone === 'error' ? 'alert' : isStartCardPanelMessageWaiting ? 'status' : undefined}
      data-papeliz-start-card-panel-message-tone={startCardPanelMessageTone}
      onKeyDown={(keyboardEvent) => {
        if (keyboardEvent.key !== 'Escape' || onStartCardPanelMessageCancel === null) return
        keyboardEvent.preventDefault()
        onStartCardPanelMessageCancel()
      }}
      className={joinPapelizClassNames(
        'papeliz-welcome-enter papeliz-start-card-panel-scroller flex min-h-0 flex-1 flex-col items-center justify-center overflow-y-auto px-4 py-8 text-center',
        className,
      )}
    >
      <span
        className={joinPapelizClassNames(
          'grid size-11 flex-none place-items-center rounded-xl',
          startCardPanelMessageTone === 'error' ? 'bg-papeliz-error-notice-ground text-papeliz-error-notice-ink' : 'bg-papeliz-blue-soft text-papeliz-blue',
        )}
      >
        {isStartCardPanelMessageWaiting ? <PapelizLoadingRing /> : <TileIcon className="size-5" aria-hidden="true" />}
      </span>
      <h3 ref={startCardPanelMessageTitleRef} tabIndex={-1} className="mt-3 text-[14px] font-semibold focus:outline-none">
        {startCardPanelMessageTitle}
      </h3>
      <div className="mt-1 max-w-[340px] text-[12.5px] leading-[1.5] text-papeliz-ink-muted">
        {typeof startCardPanelMessageLine === 'string' ? <PapelizNameHighlightedWords highlightedWords={startCardPanelMessageLine} /> : startCardPanelMessageLine}
      </div>
      {startCardPanelMessageRows !== undefined && <div className="mt-3 w-full max-w-[400px] text-left">{startCardPanelMessageRows}</div>}
      {fixStepCount > 0 && (
        <div className="papeliz-notice-window-fix w-full max-w-[380px] text-left text-[13px] leading-[1.45]" style={papelizStartCardPanelMessageFixCardStyle}>
          <h4 className="papeliz-notice-window-fix-heading">
            <Lightbulb aria-hidden="true" />
            {describePapelizWorkspaceNoticeFixHeading('error', fixStepCount)}
          </h4>
          <ol className="papeliz-notice-window-fix-steps">
            {startCardPanelMessageFixSteps.map((fixStep) => (
              <li key={fixStep}>
                <span className="papeliz-notice-window-fix-step">
                  <PapelizNameHighlightedWords highlightedWords={fixStep} />
                </span>
              </li>
            ))}
          </ol>
        </div>
      )}
      {onStartCardPanelMessageCancel !== null && (
        // Cancel at the left and the actions at the right, the main one last and blue.
        <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
          <PapelizPillButton pillButtonVariant="outline" className="pointer-coarse:h-10" onClick={onStartCardPanelMessageCancel}>
            Cancel
          </PapelizPillButton>
          {startCardPanelMessageActions.map((startCardPanelMessageAction) => (
            <PapelizPillButton
              key={startCardPanelMessageAction.startCardPanelMessageActionLabel}
              pillButtonVariant={startCardPanelMessageAction.startCardPanelMessageActionVariant}
              className="pointer-coarse:h-10"
              onClick={startCardPanelMessageAction.onStartCardPanelMessageAction}
            >
              {startCardPanelMessageAction.startCardPanelMessageActionLabel}
            </PapelizPillButton>
          ))}
        </div>
      )}
    </div>
  )
}
