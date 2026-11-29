import { Bell, ChevronRight } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { PapelizPillButton } from '../ui/papeliz-buttons'
import { joinPapelizClassNames } from '../ui/papeliz-class-names'
import { PapelizNameHighlightedWords } from '../ui/papeliz-name-highlighted-words'
import { subscribeToPapelizWindowWidthChange } from '../ui/papeliz-window-width-change'
import { PapelizNewVersionNotificationsSection, usePapelizNewVersionWaitingCount } from './papeliz-new-version-notice-parts'
import { requestPapelizSettingsGearLogsPage } from './papeliz-settings-gear-logs-page-request-store'
import { PapelizTopbarFrostedSquareButton } from './papeliz-topbar-frosted-square-button'
import { findPapelizTopbarPanelAnchorElement, papelizTopbarBellAttributeName } from './papeliz-topbar-panel-anchor'
import { usePapelizWorkspaceIssueLogStore, type PapelizWorkspaceIssueLogEntry } from './papeliz-workspace-issue-log-store'
import { PapelizWorkspaceNoticeFilledIcon } from './papeliz-workspace-notice'
import { describePapelizWorkspaceIssueNameLine } from './papeliz-workspace-notice-catalogue'
import { PapelizWorkspaceNoticeMoreInfoDialog } from './papeliz-workspace-notice-more-info-dialog'
import { selectWorkspaceWaitingCount, usePapelizWorkspaceWaitingItemsStore } from './papeliz-workspace-waiting-items-store'

// The bell on the blue top bar, between Export and Settings, in their button: Notifications. While something waits on
// the person (notes to review), a small amber count sits on its top-right corner. Pressing it opens a panel: Waiting on
// You, each with its own button (Review); Today, the day's notices with their times, each opening its More Info
// window; and See All in Logs, which opens Settings › Logs. From 640 px up the panel hangs under the bell, 360 px
// wide, right-aligned with it and never off-screen; on a phone it is a sheet across the width under the top bar, with
// 16 px gutters. Either stops above the status bar and scrolls on its own. Esc, a click outside or a change in window
// width closes it.

const papelizTopbarNotificationsPanelWidth = 360
const papelizTopbarNotificationsPhoneGutter = 16
const papelizTopbarNotificationsPanelGap = 8
// Below this width the panel is a sheet under the top bar.
const papelizTopbarNotificationsSheetWidthLimit = 640
// Today lists the newest of the day's notices; Settings › Logs has every one.
const papelizTopbarNotificationsTodayLimit = 10

interface PapelizTopbarNotificationsPanelPlace {
  panelTop: number
  // Null for the phone's sheet, which runs between the gutters.
  panelLeft: number | null
  panelBottomGap: number
}

// The panel's place: under the bell (or More, while the bell is folded into it), or under the top bar on a phone. It
// stops above the status bar, the footer along the window's foot.
function measureTopbarNotificationsPanelPlace(topbarBellButtonElement: HTMLElement): PapelizTopbarNotificationsPanelPlace {
  const bellAnchorRect = findPapelizTopbarPanelAnchorElement(topbarBellButtonElement).getBoundingClientRect()
  const statusBarElement = [...document.querySelectorAll('footer')].find((footerElement) => {
    const footerRect = footerElement.getBoundingClientRect()
    return footerRect.height > 0 && footerRect.bottom >= window.innerHeight - 1
  })
  const statusBarHeight = statusBarElement === undefined ? 0 : window.innerHeight - statusBarElement.getBoundingClientRect().top
  const panelBottomGap = statusBarHeight + papelizTopbarNotificationsPanelGap
  if (window.innerWidth < papelizTopbarNotificationsSheetWidthLimit) {
    const topbarBottom = topbarBellButtonElement.closest('header')?.getBoundingClientRect().bottom ?? bellAnchorRect.bottom
    return { panelTop: topbarBottom + papelizTopbarNotificationsPanelGap, panelLeft: null, panelBottomGap }
  }
  const panelLeft = Math.max(
    papelizTopbarNotificationsPanelGap,
    Math.min(bellAnchorRect.right - papelizTopbarNotificationsPanelWidth, window.innerWidth - papelizTopbarNotificationsPanelGap - papelizTopbarNotificationsPanelWidth),
  )
  return { panelTop: bellAnchorRect.bottom + papelizTopbarNotificationsPanelGap, panelLeft, panelBottomGap }
}

// "9:41 AM", as Today shows a notice's time.
function describePapelizTopbarNotificationsTime(issueShownAt: number): string {
  return new Date(issueShownAt).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
}

// The small amber count on the bell's corner (and on More while the bell is folded into it), ringed in the top bar's
// own colour. Its number is in the button's name, so it is hidden from screen readers.
export function PapelizTopbarWaitingCountBadge({ waitingCount }: { waitingCount: number }) {
  if (waitingCount <= 0) return null
  return (
    <span aria-hidden="true" className="papeliz-topbar-waiting-count">
      {waitingCount > 99 ? '99+' : waitingCount}
    </span>
  )
}

// The bell's name says how many wait, so a screen reader hears the count.
export function describePapelizTopbarWaitingCount(buttonName: string, waitingCount: number): string {
  return waitingCount > 0 ? `${buttonName}, ${waitingCount.toLocaleString('en-US')} waiting on you` : buttonName
}

// The bell's count: the notes waiting on the person, and one more while a newer version of the app is out.
export function usePapelizTopbarNotificationsWaitingCount(): number {
  const workspaceWaitingCount = usePapelizWorkspaceWaitingItemsStore(selectWorkspaceWaitingCount)
  return workspaceWaitingCount + usePapelizNewVersionWaitingCount()
}

// The phone app's bar draws its buttons its own way: a frosted square inside a larger button for a thumb. Its layout
// passes its own class names, so the web build carries none of the phone's.
export interface PapelizPhoneTopBarBellLook {
  bellButtonClassName: string
  bellSquareClassName: string
}

interface PapelizTopbarNotificationsBellButtonProps {
  // Left out, the web bar's frosted square.
  phoneTopBarBellLook?: PapelizPhoneTopBarBellLook
}

export function PapelizTopbarNotificationsBellButton({ phoneTopBarBellLook }: PapelizTopbarNotificationsBellButtonProps) {
  const workspaceWaitingItems = usePapelizWorkspaceWaitingItemsStore((waitingItemsState) => waitingItemsState.workspaceWaitingItems)
  const workspaceWaitingCount = usePapelizTopbarNotificationsWaitingCount()
  const workspaceIssueLogEntries = usePapelizWorkspaceIssueLogStore((issueLogState) => issueLogState.workspaceIssueLogEntries)
  const [notificationsPanelPlace, setNotificationsPanelPlace] = useState<PapelizTopbarNotificationsPanelPlace | null>(null)
  const [openedWorkspaceIssueLogEntryId, setOpenedWorkspaceIssueLogEntryId] = useState<string | null>(null)
  // Read as the panel opens: Today is the day it was opened on.
  const [panelOpenedAt, setPanelOpenedAt] = useState(0)
  const topbarBellButtonRef = useRef<HTMLButtonElement>(null)
  const notificationsPanelRef = useRef<HTMLDivElement>(null)
  const isNotificationsPanelOpen = notificationsPanelPlace !== null

  // Focus goes back to the bell, or to More while the bell is folded into it and has no box.
  const closeNotificationsPanel = (isFocusGivenBack: boolean) => {
    setNotificationsPanelPlace(null)
    const topbarBellButtonElement = topbarBellButtonRef.current
    if (isFocusGivenBack && topbarBellButtonElement !== null) findPapelizTopbarPanelAnchorElement(topbarBellButtonElement).focus()
  }

  useLayoutEffect(() => {
    if (isNotificationsPanelOpen) notificationsPanelRef.current?.focus({ preventScroll: true })
  }, [isNotificationsPanelOpen])

  useEffect(() => {
    if (!isNotificationsPanelOpen) return
    const closeOnOutsidePointer = (pointerEvent: PointerEvent) => {
      const pointerTarget = pointerEvent.target as Node
      if (!notificationsPanelRef.current?.contains(pointerTarget) && !topbarBellButtonRef.current?.contains(pointerTarget)) setNotificationsPanelPlace(null)
    }
    const closeOnEscape = (keyboardEvent: KeyboardEvent) => {
      if (keyboardEvent.key !== 'Escape' || keyboardEvent.defaultPrevented) return
      // The workspace leaves focus mode on Esc too; this Esc only closes the panel.
      keyboardEvent.preventDefault()
      closeNotificationsPanel(true)
    }
    document.addEventListener('pointerdown', closeOnOutsidePointer, true)
    document.addEventListener('keydown', closeOnEscape)
    // Only a change in width closes it: a phone's height changes as its address bar hides.
    const stopWatchingWindowWidth = subscribeToPapelizWindowWidthChange(() => setNotificationsPanelPlace(null))
    return () => {
      document.removeEventListener('pointerdown', closeOnOutsidePointer, true)
      document.removeEventListener('keydown', closeOnEscape)
      stopWatchingWindowWidth()
    }
  }, [isNotificationsPanelOpen])

  const waitingIssueLogEntryIds = new Set(workspaceWaitingItems.map((waitingItem) => waitingItem.workspaceIssueLogEntryId))
  const startOfToday = new Date(new Date(panelOpenedAt).toDateString()).getTime()
  const todayIssueLogEntries: PapelizWorkspaceIssueLogEntry[] = workspaceIssueLogEntries
    .filter((issueLogEntry) => issueLogEntry.issueShownAt >= startOfToday && !waitingIssueLogEntryIds.has(issueLogEntry.workspaceIssueLogEntryId))
    .slice(0, papelizTopbarNotificationsTodayLimit)

  const pressTopbarBellButton = (bellButtonElement: HTMLButtonElement) => {
    if (isNotificationsPanelOpen) {
      closeNotificationsPanel(false)
      return
    }
    void usePapelizWorkspaceIssueLogStore.getState().loadWorkspaceIssueLog()
    setPanelOpenedAt(Date.now())
    setNotificationsPanelPlace(measureTopbarNotificationsPanelPlace(bellButtonElement))
  }

  return (
    <>
      {phoneTopBarBellLook !== undefined ? (
        <button
          ref={topbarBellButtonRef}
          type="button"
          className={phoneTopBarBellLook.bellButtonClassName}
          aria-label={describePapelizTopbarWaitingCount('Notifications', workspaceWaitingCount)}
          aria-haspopup="dialog"
          aria-expanded={isNotificationsPanelOpen}
          {...{ [papelizTopbarBellAttributeName]: '' }}
          onClick={(clickEvent) => pressTopbarBellButton(clickEvent.currentTarget)}
        >
          <span className={joinPapelizClassNames(phoneTopBarBellLook.bellSquareClassName, 'relative')}>
            <Bell aria-hidden="true" />
            <PapelizTopbarWaitingCountBadge waitingCount={workspaceWaitingCount} />
          </span>
        </button>
      ) : (
        <PapelizTopbarFrostedSquareButton
          ref={topbarBellButtonRef}
          topbarFrostedSquareButtonLabel="Notifications"
          aria-label={describePapelizTopbarWaitingCount('Notifications', workspaceWaitingCount)}
          aria-haspopup="dialog"
          aria-expanded={isNotificationsPanelOpen}
          {...{ [papelizTopbarBellAttributeName]: '' }}
          className="relative"
          onClick={(clickEvent) => pressTopbarBellButton(clickEvent.currentTarget)}
        >
          <Bell className="size-[17px]" aria-hidden="true" />
          <PapelizTopbarWaitingCountBadge waitingCount={workspaceWaitingCount} />
        </PapelizTopbarFrostedSquareButton>
      )}
      {notificationsPanelPlace !== null &&
        createPortal(
          <div
            ref={notificationsPanelRef}
            role="dialog"
            aria-label="Notifications"
            tabIndex={-1}
            className="papeliz-topbar-notifications-panel papeliz-pop-enter"
            style={{
              top: notificationsPanelPlace.panelTop,
              left: notificationsPanelPlace.panelLeft ?? papelizTopbarNotificationsPhoneGutter,
              ...(notificationsPanelPlace.panelLeft === null ? { right: papelizTopbarNotificationsPhoneGutter } : { width: papelizTopbarNotificationsPanelWidth }),
              maxHeight: `calc(100dvh - ${notificationsPanelPlace.panelTop + notificationsPanelPlace.panelBottomGap}px)`,
            }}
          >
            <h2 className="papeliz-topbar-notifications-heading">Notifications</h2>
            <PapelizNewVersionNotificationsSection onNotificationsPanelClose={() => closeNotificationsPanel(true)} />
            {workspaceWaitingItems.length > 0 && (
              <section aria-labelledby="papeliz-topbar-notifications-waiting-label">
                <h3 id="papeliz-topbar-notifications-waiting-label" className="papeliz-topbar-notifications-label">
                  Waiting on You
                </h3>
                <ul className="papeliz-topbar-notifications-waiting-list">
                  {workspaceWaitingItems.map((waitingItem) => (
                    <li key={waitingItem.workspaceWaitingItemKey} data-papeliz-notice-tone={waitingItem.workspaceWaitingItemTone} className="papeliz-topbar-notifications-waiting-row">
                      <PapelizWorkspaceNoticeFilledIcon workspaceNoticeTone={waitingItem.workspaceWaitingItemTone} className="papeliz-topbar-notifications-waiting-icon" />
                      <span className="papeliz-topbar-notifications-waiting-words">
                        <span className="papeliz-topbar-notifications-waiting-title">{waitingItem.workspaceWaitingItemTitle}</span>
                        <span className="papeliz-topbar-notifications-waiting-line">{waitingItem.workspaceWaitingItemLine}</span>
                      </span>
                      <PapelizPillButton
                        pillButtonVariant="primary"
                        pillButtonSize="small"
                        className="flex-none"
                        aria-label={`${waitingItem.workspaceWaitingItemActionLabel}: ${waitingItem.workspaceWaitingItemTitle}`}
                        onClick={() => {
                          closeNotificationsPanel(false)
                          waitingItem.onWorkspaceWaitingItemAction()
                        }}
                      >
                        {waitingItem.workspaceWaitingItemActionLabel}
                      </PapelizPillButton>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            <section aria-labelledby="papeliz-topbar-notifications-today-label">
              <h3 id="papeliz-topbar-notifications-today-label" className="papeliz-topbar-notifications-label">
                Today
              </h3>
              {todayIssueLogEntries.length === 0 ? (
                <p className="papeliz-topbar-notifications-empty">No notices yet today.</p>
              ) : (
                <ul className="papeliz-topbar-notifications-today-list">
                  {todayIssueLogEntries.map((issueLogEntry) => {
                    const issueNameLine = describePapelizWorkspaceIssueNameLine(issueLogEntry.workspaceNoticeWords)
                    return (
                    <li key={issueLogEntry.workspaceIssueLogEntryId}>
                      <button
                        type="button"
                        data-papeliz-notice-tone={issueLogEntry.workspaceNoticeTone}
                        className="papeliz-topbar-notifications-today-row"
                        onClick={() => {
                          closeNotificationsPanel(false)
                          setOpenedWorkspaceIssueLogEntryId(issueLogEntry.workspaceIssueLogEntryId)
                        }}
                      >
                        <PapelizWorkspaceNoticeFilledIcon workspaceNoticeTone={issueLogEntry.workspaceNoticeTone} className="papeliz-topbar-notifications-today-icon" />
                        <span className="papeliz-topbar-notifications-today-words">
                          <span className="papeliz-topbar-notifications-today-title">{issueLogEntry.issueWindowTitle}</span>
                          {issueNameLine !== null && (
                            <span className="papeliz-workspace-issue-name-line">
                              <PapelizNameHighlightedWords highlightedWords={issueNameLine} />
                            </span>
                          )}
                        </span>
                        <time className="papeliz-topbar-notifications-today-time" dateTime={new Date(issueLogEntry.issueShownAt).toISOString()}>
                          {describePapelizTopbarNotificationsTime(issueLogEntry.issueShownAt)}
                        </time>
                      </button>
                    </li>
                    )
                  })}
                </ul>
              )}
            </section>
            <div className="papeliz-topbar-notifications-foot">
              <button
                type="button"
                className="papeliz-topbar-notifications-see-all"
                onClick={() => {
                  closeNotificationsPanel(false)
                  requestPapelizSettingsGearLogsPage()
                }}
              >
                See All in Logs
                <ChevronRight aria-hidden="true" />
              </button>
            </div>
          </div>,
          document.body,
        )}
      {openedWorkspaceIssueLogEntryId !== null && (
        <PapelizWorkspaceNoticeMoreInfoDialog
          key={openedWorkspaceIssueLogEntryId}
          workspaceIssueLogEntryId={openedWorkspaceIssueLogEntryId}
          isIssueActionOffered={false}
          isNoticeDialogDrawnInPlace={false}
          onNoticeDialogClose={() => setOpenedWorkspaceIssueLogEntryId(null)}
        />
      )}
    </>
  )
}
