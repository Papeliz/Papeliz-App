import { X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { joinPapelizClassNames } from '../ui/papeliz-class-names'
import { PapelizNameHighlightedWords } from '../ui/papeliz-name-highlighted-words'
import { PapelizNewVersionBottomNotice } from './papeliz-new-version-notice-parts'
import { findPapelizTopbarPanelAnchorElement, papelizTopbarBellAttributeName } from './papeliz-topbar-panel-anchor'
import type { PapelizWorkspaceNoticeTone } from './papeliz-workspace-issue-log-store'
import { PapelizWorkspaceNoticeMoreInfoDialog } from './papeliz-workspace-notice-more-info-dialog'
import { papelizWorkspaceShownNoticeLimit, usePapelizWorkspaceStore, type PapelizWorkspaceNotice as PapelizWorkspaceNoticeReading } from './papeliz-workspace-store'
import { usePapelizWorkspaceWaitingItemsStore, type PapelizWorkspaceWaitingItem } from './papeliz-workspace-waiting-items-store'

// How long a notice stays: a success or a warning 5 seconds, an error 9.
const papelizWorkspaceNoticeShownMilliseconds: Record<PapelizWorkspaceNoticeTone, number> = { success: 5000, warning: 5000, error: 9000 }
// The fade as it goes, in step with the CSS's.
const papelizWorkspaceNoticeLeavingMilliseconds = 260
const papelizWorkspaceNoticeRingRadius = 11
const papelizWorkspaceNoticeRingLength = 2 * Math.PI * papelizWorkspaceNoticeRingRadius

// A notice's icon, filled: a solid disc in the notice's ink with its mark cut out of it in the notice's ground. Green
// carries a check and red an exclamation mark; amber cuts out a warning triangle with its exclamation mark inside, so
// the three differ by shape as well as colour.
export function PapelizWorkspaceNoticeFilledIcon({ workspaceNoticeTone, className }: { workspaceNoticeTone: PapelizWorkspaceNoticeTone; className?: string }) {
  const cutColorStyle = { stroke: 'var(--papeliz-notice-ground)' }
  return (
    <svg className={className} viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="12" fill="currentColor" />
      <g fill="none" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
        {workspaceNoticeTone === 'success' && <path d="m7.6 12.3 3 3 5.8-5.8" style={cutColorStyle} />}
        {workspaceNoticeTone === 'error' && (
          <>
            <path d="M12 7.2v5.6" style={cutColorStyle} />
            <path d="M12 16.6h.01" style={cutColorStyle} />
          </>
        )}
        {workspaceNoticeTone === 'warning' && (
          <>
            <path
              d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"
              transform="translate(12 12.4) scale(0.68) translate(-12 -12)"
              strokeWidth="2.4"
              style={{ fill: 'var(--papeliz-notice-ground)', stroke: 'var(--papeliz-notice-ground)' }}
            />
            <path d="M12 10.3v3" strokeWidth="2.1" style={{ stroke: 'currentColor' }} />
            <path d="M12 16.1h.01" strokeWidth="2.3" style={{ stroke: 'currentColor' }} />
          </>
        )}
      </g>
    </svg>
  )
}

interface PapelizWorkspaceNoticeCardProps {
  workspaceNotice: PapelizWorkspaceNoticeReading
  // Its More Info window is open: the countdown waits for it to close.
  isNoticeMoreInfoOpen: boolean
  onWorkspaceNoticeEnd: () => void
  onWorkspaceNoticeMoreInfoOpen: () => void
}

// One notice: green, amber or red with a strong outline in its own ink, its filled icon inside a ring that counts down
// the time it has left, its words, and More Info at its right, all in one row. It has no X and no action of its own:
// More Info opens its window, where the action is. The pointer resting on it, keyboard focus inside it, or its More Info window
// open pauses the countdown, and the ring stops where it is; once none of them holds it, the countdown goes on from the
// time it had left. Esc lets it go.
function PapelizWorkspaceNoticeCard({ workspaceNotice, isNoticeMoreInfoOpen, onWorkspaceNoticeEnd, onWorkspaceNoticeMoreInfoOpen }: PapelizWorkspaceNoticeCardProps) {
  const noticeCardRef = useRef<HTMLDivElement>(null)
  const noticeRingLeftRef = useRef<SVGCircleElement>(null)
  const isNoticePointerOverRef = useRef(false)
  const isNoticeKeyboardFocusInsideRef = useRef(false)
  const isNoticeMoreInfoOpenRef = useRef(isNoticeMoreInfoOpen)
  useEffect(() => {
    isNoticeMoreInfoOpenRef.current = isNoticeMoreInfoOpen
  }, [isNoticeMoreInfoOpen])
  const [isNoticeLeaving, setIsNoticeLeaving] = useState(false)
  const isNoticeLeavingRef = useRef(false)
  const onWorkspaceNoticeEndRef = useRef(onWorkspaceNoticeEnd)
  useEffect(() => {
    onWorkspaceNoticeEndRef.current = onWorkspaceNoticeEnd
  })

  const letNoticeGo = () => {
    if (isNoticeLeavingRef.current) return
    isNoticeLeavingRef.current = true
    setIsNoticeLeaving(true)
    setTimeout(() => onWorkspaceNoticeEndRef.current(), papelizWorkspaceNoticeLeavingMilliseconds)
  }
  const letNoticeGoRef = useRef(letNoticeGo)
  useEffect(() => {
    letNoticeGoRef.current = letNoticeGo
  })

  // The ring counts down each frame while nothing holds the notice. Time held is never counted, so it goes on from where
  // it stopped.
  useEffect(() => {
    const noticeShownMilliseconds = papelizWorkspaceNoticeShownMilliseconds[workspaceNotice.workspaceNoticeKind]
    let noticeLeftMilliseconds = noticeShownMilliseconds
    let lastFrameTime = performance.now()
    let noticeFrameRequest = 0
    const countDownNotice = (frameTime: number) => {
      if (isNoticeLeavingRef.current) return
      // The pointer counts only while the card is still under it: a leave can go unheard while its window covers it.
      const isNoticePointerOver = isNoticePointerOverRef.current && noticeCardRef.current?.matches(':hover') === true
      const isNoticeHeld = isNoticePointerOver || isNoticeKeyboardFocusInsideRef.current || isNoticeMoreInfoOpenRef.current
      if (!isNoticeHeld) noticeLeftMilliseconds -= frameTime - lastFrameTime
      lastFrameTime = frameTime
      noticeRingLeftRef.current?.setAttribute('stroke-dashoffset', String(papelizWorkspaceNoticeRingLength * (1 - Math.max(0, noticeLeftMilliseconds) / noticeShownMilliseconds)))
      if (noticeLeftMilliseconds <= 0) {
        letNoticeGoRef.current()
        return
      }
      noticeFrameRequest = requestAnimationFrame(countDownNotice)
    }
    noticeFrameRequest = requestAnimationFrame(countDownNotice)
    return () => cancelAnimationFrame(noticeFrameRequest)
  }, [workspaceNotice.workspaceNoticeKind])

  return (
    <div
      ref={noticeCardRef}
      role={workspaceNotice.workspaceNoticeKind === 'error' ? 'alert' : 'status'}
      data-papeliz-notice-tone={workspaceNotice.workspaceNoticeKind}
      className={joinPapelizClassNames('papeliz-workspace-notice-card pointer-events-auto', isNoticeLeaving && 'papeliz-workspace-notice-card-leaving')}
      onPointerEnter={() => {
        isNoticePointerOverRef.current = true
      }}
      onPointerLeave={() => {
        isNoticePointerOverRef.current = false
      }}
      // Focus from the keyboard holds it; a click's focus doesn't, so it goes on once the pointer leaves.
      onFocus={(focusEvent) => {
        isNoticeKeyboardFocusInsideRef.current = focusEvent.target.matches(':focus-visible')
      }}
      onBlur={(focusEvent) => {
        if (!noticeCardRef.current?.contains(focusEvent.relatedTarget as Node | null)) isNoticeKeyboardFocusInsideRef.current = false
      }}
      onKeyDown={(keyboardEvent) => {
        if (keyboardEvent.key !== 'Escape') return
        keyboardEvent.stopPropagation()
        letNoticeGo()
      }}
    >
      <span className="papeliz-workspace-notice-ring">
        <svg className="papeliz-workspace-notice-ring-track" viewBox="0 0 26 26" aria-hidden="true">
          <circle cx="13" cy="13" r={papelizWorkspaceNoticeRingRadius} fill="none" stroke="currentColor" strokeOpacity="0.22" strokeWidth="2" />
          <circle
            ref={noticeRingLeftRef}
            cx="13"
            cy="13"
            r={papelizWorkspaceNoticeRingRadius}
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeDasharray={papelizWorkspaceNoticeRingLength}
            strokeDashoffset="0"
          />
        </svg>
        <PapelizWorkspaceNoticeFilledIcon workspaceNoticeTone={workspaceNotice.workspaceNoticeKind} className="papeliz-workspace-notice-icon" />
      </span>
      <span className="papeliz-workspace-notice-words">
        <PapelizNameHighlightedWords highlightedWords={workspaceNotice.workspaceNoticeMessage} />
      </span>
      <button type="button" className="papeliz-workspace-notice-more-info" onClick={onWorkspaceNoticeMoreInfoOpen}>
        More Info
      </button>
    </div>
  )
}

interface PapelizWorkspaceStayingNoticeCardProps {
  workspaceWaitingItem: PapelizWorkspaceWaitingItem
  onWorkspaceNoticeMoreInfoOpen: () => void
}

// The notice that stays, for something that waits on the person (notes in conflict): its tone, its filled icon with no
// ring, since it doesn't count down, its words, a small X that sets it aside into the bell's Waiting on You, and More
// Info across its foot, where its action is. It goes once what it waits for is done.
function PapelizWorkspaceStayingNoticeCard({ workspaceWaitingItem, onWorkspaceNoticeMoreInfoOpen }: PapelizWorkspaceStayingNoticeCardProps) {
  const setWorkspaceWaitingNoticeAside = usePapelizWorkspaceWaitingItemsStore((waitingItemsState) => waitingItemsState.setWorkspaceWaitingNoticeAside)
  return (
    <div
      role="status"
      data-papeliz-notice-tone={workspaceWaitingItem.workspaceWaitingItemTone}
      data-papeliz-staying-notice=""
      className="papeliz-workspace-notice-card papeliz-workspace-notice-card-staying pointer-events-auto"
    >
      <span className="papeliz-workspace-notice-ring">
        <PapelizWorkspaceNoticeFilledIcon workspaceNoticeTone={workspaceWaitingItem.workspaceWaitingItemTone} className="papeliz-workspace-notice-staying-icon" />
      </span>
      <span className="papeliz-workspace-notice-words">{workspaceWaitingItem.workspaceWaitingItemNoticeWords}</span>
      <button
        type="button"
        className="papeliz-workspace-notice-set-aside"
        aria-label="Move to Notifications"
        title="Move to Notifications"
        onClick={(clickEvent) => {
          const wasFocusInNotice = clickEvent.currentTarget.contains(document.activeElement)
          setWorkspaceWaitingNoticeAside(workspaceWaitingItem.workspaceWaitingItemKey)
          // Focus follows it to the bell (or More, while the bell is folded into it).
          const topbarBellButtonElement = document.querySelector<HTMLElement>(`[${papelizTopbarBellAttributeName}]`)
          if (wasFocusInNotice && topbarBellButtonElement !== null) findPapelizTopbarPanelAnchorElement(topbarBellButtonElement).focus()
        }}
      >
        <X aria-hidden="true" />
      </button>
      <button type="button" className="papeliz-workspace-notice-more-info" onClick={onWorkspaceNoticeMoreInfoOpen}>
        More Info
      </button>
    </div>
  )
}

interface PapelizWorkspaceNoticeProps {
  // The docked Assistant panel's width, when it shows: the notice keeps left of it, so the panel's
  // own buttons stay in reach.
  dockedAssistantPanelWidth?: number | null
}

// The opened More Info window: its issue, whether it offers the issue's action, and the notice it was opened from,
// whose countdown waits for it to close (null for the notice that stays, which has none).
interface PapelizWorkspaceNoticeMoreInfoRequest {
  workspaceIssueLogEntryId: string
  isIssueActionOffered: boolean
  workspaceNoticeId: number | null
}

// The notices at the bottom right, just above the status bar, clear of the note tabs, in the workspace and on the start
// screen; on a phone they run across the bottom, between the side gutters, and the phone app's layout lifts them above
// its bottom bar. They stack, newest on top, at most three at
// once. A notice that waits on the person stays closest to the corner, under the others, and keeps its place while they
// count down and go. More Info opens a notice's window over the page.
export function PapelizWorkspaceNotice({ dockedAssistantPanelWidth = null }: PapelizWorkspaceNoticeProps) {
  const workspaceNotices = usePapelizWorkspaceStore((workspaceState) => workspaceState.workspaceNotices)
  const dismissWorkspaceNotice = usePapelizWorkspaceStore((workspaceState) => workspaceState.dismissWorkspaceNotice)
  const workspaceWaitingItems = usePapelizWorkspaceWaitingItemsStore((waitingItemsState) => waitingItemsState.workspaceWaitingItems)
  const [noticeMoreInfoRequest, setNoticeMoreInfoRequest] = useState<PapelizWorkspaceNoticeMoreInfoRequest | null>(null)
  const stayingWaitingItems = workspaceWaitingItems.filter((waitingItem) => !waitingItem.isWorkspaceWaitingNoticeSetAside).slice(0, papelizWorkspaceShownNoticeLimit)
  const everydayNoticeRoom = papelizWorkspaceShownNoticeLimit - stayingWaitingItems.length
  const shownEverydayNotices = everydayNoticeRoom <= 0 ? [] : workspaceNotices.slice(-everydayNoticeRoom).reverse()

  // A notice with no room left goes, so it never shows later with its time full again.
  useEffect(() => {
    const shownWorkspaceNoticeIds = new Set(shownEverydayNotices.map((shownNotice) => shownNotice.workspaceNoticeId))
    for (const workspaceNotice of workspaceNotices) if (!shownWorkspaceNoticeIds.has(workspaceNotice.workspaceNoticeId)) dismissWorkspaceNotice(workspaceNotice.workspaceNoticeId)
  })

  return (
    <>
      <div
        aria-live="polite"
        data-papeliz-workspace-notice-stack=""
        className="pointer-events-none fixed bottom-10 z-[60] flex flex-col items-end gap-2 pl-4 max-sm:left-4 max-sm:pl-0"
        style={{ right: dockedAssistantPanelWidth === null ? 16 : `calc(min(${dockedAssistantPanelWidth}px, 45vw) + 16px)` }}
      >
        {/* The desktop and mobile apps: a newer version out for this copy, at every launch until it's installed. */}
        <PapelizNewVersionBottomNotice />
        {shownEverydayNotices.map((workspaceNotice) => (
          <PapelizWorkspaceNoticeCard
            key={workspaceNotice.workspaceNoticeId}
            workspaceNotice={workspaceNotice}
            isNoticeMoreInfoOpen={noticeMoreInfoRequest?.workspaceNoticeId === workspaceNotice.workspaceNoticeId}
            onWorkspaceNoticeEnd={() => dismissWorkspaceNotice(workspaceNotice.workspaceNoticeId)}
            onWorkspaceNoticeMoreInfoOpen={() =>
              setNoticeMoreInfoRequest({
                workspaceIssueLogEntryId: workspaceNotice.workspaceIssueLogEntryId,
                isIssueActionOffered: true,
                workspaceNoticeId: workspaceNotice.workspaceNoticeId,
              })
            }
          />
        ))}
        {stayingWaitingItems.map((waitingItem) => (
          <PapelizWorkspaceStayingNoticeCard
            key={waitingItem.workspaceWaitingItemKey}
            workspaceWaitingItem={waitingItem}
            onWorkspaceNoticeMoreInfoOpen={() =>
              setNoticeMoreInfoRequest({ workspaceIssueLogEntryId: waitingItem.workspaceIssueLogEntryId, isIssueActionOffered: true, workspaceNoticeId: null })
            }
          />
        ))}
      </div>
      {noticeMoreInfoRequest !== null && (
        <PapelizWorkspaceNoticeMoreInfoDialog
          key={noticeMoreInfoRequest.workspaceIssueLogEntryId}
          workspaceIssueLogEntryId={noticeMoreInfoRequest.workspaceIssueLogEntryId}
          isIssueActionOffered={noticeMoreInfoRequest.isIssueActionOffered}
          isNoticeDialogDrawnInPlace={false}
          onNoticeDialogClose={() => setNoticeMoreInfoRequest(null)}
        />
      )}
    </>
  )
}
