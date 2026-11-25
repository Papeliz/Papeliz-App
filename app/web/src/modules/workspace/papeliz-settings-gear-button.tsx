import { Accessibility, AppWindow, ChevronLeft, ChevronRight, CircleArrowDown, FolderX, Lock, RefreshCw, ScrollText, Settings, User, WandSparkles, type LucideIcon } from 'lucide-react'
import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react'
import { createPortal, flushSync } from 'react-dom'
import {
  PapelizDesktopAppUpdateGearDot,
  PapelizDesktopAppUpdatesPage,
  useIsPapelizDesktopAppSelfUpdating,
  usePapelizReadyDesktopAppUpdateVersion,
} from '../desktop/papeliz-desktop-app-update-parts'
import { usePapelizDesktopAppUpdateStore } from '../desktop/papeliz-desktop-app-update-store'
import { papelizDesktopNewWindowShortcutLabel } from '../desktop/papeliz-desktop-new-window-shortcut'
import { usePapelizDesktopPlatformStore } from '../desktop/papeliz-desktop-platform-store'
import { usePapelizAssistantPanelUiStore } from '../assistant/papeliz-assistant-panel-ui-store'
import { takePapelizSyncPlanPickFromAddress, usePapelizSyncSettingsGearRequestStore } from '../sync/papeliz-sync-settings-gear-request-store'
import { PapelizIconButton } from '../ui/papeliz-buttons'
import { joinPapelizClassNames } from '../ui/papeliz-class-names'
import { givePapelizFocusBackWithTitleHeldBack } from '../ui/papeliz-focus-back-with-title-held-back'
import { usePapelizMediaQuery } from '../ui/papeliz-media-query'
import { usePapelizSlidingChosenHighlight } from '../ui/papeliz-sliding-chosen-highlight'
import { subscribeToPapelizWindowWidthChange } from '../ui/papeliz-window-width-change'
import {
  PapelizSettingsGearAccessibilityPage,
  PapelizSettingsGearSettingsPage,
  PapelizSettingsGearTeaserPage,
} from './papeliz-settings-gear-pages'
import { PapelizSettingsGearLogsPage } from './papeliz-settings-gear-logs-page'
import { usePapelizSettingsGearLogsPageRequestStore } from './papeliz-settings-gear-logs-page-request-store'
import { PapelizTopbarFrostedSquareButton } from './papeliz-topbar-frosted-square-button'
import { isPapelizEndToEndVaultAdapter } from '../vault/papeliz-vault-encryption'
import { findPapelizTopbarPanelAnchorElement } from './papeliz-topbar-panel-anchor'
import { papelizLockEndToEndVaultNowLabel, papelizLockEndToEndVaultNowTooltipText } from './papeliz-vault-encryption-screen-words'
import { usePapelizWorkspaceStore } from './papeliz-workspace-store'

type PapelizSettingsGearPage = 'account' | 'sync' | 'settings' | 'accessibility' | 'ai-assistant' | 'logs' | 'desktop-updates'

// Settings › AI Provider, loaded when it is opened, so the start page's gear carries none of it.
const PapelizAssistantProviderSettingsPage = lazy(() =>
  import('../assistant/papeliz-assistant-provider-settings-page').then((providerSettingsPageModule) => ({
    default: providerSettingsPageModule.PapelizAssistantProviderSettingsPage,
  })),
)

const papelizSettingsGearPageChoices: Record<PapelizSettingsGearPage, { settingsGearPageLabel: string; SettingsGearPageIcon: LucideIcon }> = {
  account: { settingsGearPageLabel: 'Account', SettingsGearPageIcon: User },
  sync: { settingsGearPageLabel: 'Sync', SettingsGearPageIcon: RefreshCw },
  settings: { settingsGearPageLabel: 'Settings', SettingsGearPageIcon: Settings },
  accessibility: { settingsGearPageLabel: 'Accessibility', SettingsGearPageIcon: Accessibility },
  'ai-assistant': { settingsGearPageLabel: 'AI Provider', SettingsGearPageIcon: WandSparkles },
  logs: { settingsGearPageLabel: 'Logs', SettingsGearPageIcon: ScrollText },
  'desktop-updates': { settingsGearPageLabel: 'Updates', SettingsGearPageIcon: CircleArrowDown },
}

// The list's groups, split by lines: Account | Sync, Settings | Accessibility, AI Provider, Logs (then, in
// the workspace, Lock Now for an End-to-end vault and Close Vault, under Papeliz for Windows' New Window on both). Export has its own button on the top bar. The start page has no vault, so no
// Settings or AI Provider, and its Accessibility has only the theme.
const papelizSettingsGearWorkspacePageGroups: ReadonlyArray<ReadonlyArray<PapelizSettingsGearPage>> = [
  ['account'],
  ['sync', 'settings'],
  ['accessibility', 'ai-assistant', 'logs'],
]
const papelizSettingsGearStartPagePageGroups: ReadonlyArray<ReadonlyArray<PapelizSettingsGearPage>> = [['account'], ['sync'], ['accessibility', 'logs']]

// A direct download of Papeliz for Windows also lists Updates, after the last group's rows.
function addPapelizDesktopAppUpdatesPage(settingsGearPageGroups: ReadonlyArray<ReadonlyArray<PapelizSettingsGearPage>>): ReadonlyArray<ReadonlyArray<PapelizSettingsGearPage>> {
  return settingsGearPageGroups.map((settingsGearPageGroup, settingsGearPageGroupIndex) =>
    settingsGearPageGroupIndex === settingsGearPageGroups.length - 1 ? [...settingsGearPageGroup, 'desktop-updates'] : settingsGearPageGroup,
  )
}

// A row's hover, press, chosen look and keyboard ring live in papeliz-webapp.css (.papeliz-settings-gear-row).
const papelizSettingsGearRowClassName =
  'papeliz-settings-gear-row flex h-9 w-full flex-none items-center gap-2.5 rounded-full px-2.5 text-left text-[13px] font-medium whitespace-nowrap pointer-coarse:h-11'

// How long Enter or Space shows a row's press, as a pointer's press would.
const papelizSettingsGearRowKeyPressMilliseconds = 130
// The keys that bring the keyboard's ring back.
const papelizSettingsGearKeyboardKeys = new Set(['Tab', 'Enter', ' ', 'Escape', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End'])

// Enter or Space on a row sinks it for a moment, as a press does.
function showSettingsGearRowKeyPress(keyboardEvent: ReactKeyboardEvent<HTMLButtonElement>) {
  if (keyboardEvent.key !== 'Enter' && keyboardEvent.key !== ' ') return
  const pressedRowElement = keyboardEvent.currentTarget
  pressedRowElement.dataset.papelizSettingsGearRowKeyPress = ''
  window.setTimeout(() => delete pressedRowElement.dataset.papelizSettingsGearRowKeyPress, papelizSettingsGearRowKeyPressMilliseconds)
}

function PapelizSettingsGearListLine() {
  return <div role="separator" className="mx-1.5 my-1 h-px flex-none bg-papeliz-line" />
}

// The panel's one height, whichever page shows, so nothing jumps between pages; a longer page (Sync, Logs, Export, AI
// Provider) scrolls inside it. Side by side it is 520 px, the whole list in view, or less in a window too short for that;
// as a phone's list or page it reaches down to the status bar. Either way it stops this far above the status bar (or the
// window's foot where there is none, as on the start page).
const papelizSettingsGearSideBySidePanelHeightPixels = 520
const papelizSettingsGearPanelBottomGapPixels = 8

interface PapelizSettingsGearPanelAnchor {
  anchorRight: number
  anchorTop: number
  // How far the panel stops above the window's foot: the status bar's height, if there is one, and the gap.
  anchorBottomGap: number
}

// The panel hangs below the gear, its right edge in line with the gear's (or More's, when the top bar
// has folded the gear into it), and stops above the status bar: the footer along the window's foot.
function measureSettingsGearPanelAnchor(settingsGearButtonElement: HTMLElement): PapelizSettingsGearPanelAnchor {
  const settingsGearButtonRect = findPapelizTopbarPanelAnchorElement(settingsGearButtonElement).getBoundingClientRect()
  const statusBarElement = [...document.querySelectorAll('footer')].find((footerElement) => {
    const footerRect = footerElement.getBoundingClientRect()
    return footerRect.height > 0 && footerRect.bottom >= window.innerHeight - 1
  })
  const statusBarHeight = statusBarElement === undefined ? 0 : window.innerHeight - statusBarElement.getBoundingClientRect().top
  return {
    anchorRight: window.innerWidth - settingsGearButtonRect.right,
    anchorTop: settingsGearButtonRect.bottom + 6,
    anchorBottomGap: statusBarHeight + papelizSettingsGearPanelBottomGapPixels,
  }
}

interface PapelizSettingsGearButtonProps {
  // The workspace's gear has every page and Close Vault; the start page's has Account,
  // Sync and Accessibility (the theme only), since no vault is open there.
  settingsGearPlace: 'workspace' | 'start-page'
}

// The Settings gear in the blue top bar. It opens a panel: the list on the left, the chosen page on
// the right, opening on Accessibility (on Sync when the status bar's Sync state or a plan in the
// address asks). Below the md breakpoint the list fills the panel and each page opens over it with a
// back arrow. Esc, a click outside or a change in window width closes it.
export function PapelizSettingsGearButton({ settingsGearPlace }: PapelizSettingsGearButtonProps) {
  const isWorkspaceSettingsGear = settingsGearPlace === 'workspace'
  const isSettingsGearSideBySide = usePapelizMediaQuery('(min-width: 768px)')
  const setVaultCloseConfirmationShown = usePapelizWorkspaceStore((workspaceState) => workspaceState.setVaultCloseConfirmationShown)
  const lockOpenEndToEndVault = usePapelizWorkspaceStore((workspaceState) => workspaceState.lockOpenEndToEndVault)
  const isOpenVaultEndToEnd = usePapelizWorkspaceStore((workspaceState) => workspaceState.openVault !== null && isPapelizEndToEndVaultAdapter(workspaceState.openVault.papelizVaultAdapter))
  const [settingsGearPanelAnchor, setSettingsGearPanelAnchor] = useState<PapelizSettingsGearPanelAnchor | null>(null)
  const [chosenSettingsGearPage, setChosenSettingsGearPage] = useState<PapelizSettingsGearPage>('accessibility')
  // Phones only: a page is open over the list.
  const [isSettingsGearPageOpenOnPhone, setIsSettingsGearPageOpenOnPhone] = useState(false)
  // Where input comes from now: the rows' keyboard ring shows only while keys are in use, and never on a
  // panel opened by a click (papeliz-webapp.css).
  const [settingsGearInputSource, setSettingsGearInputSource] = useState<'pointer' | 'keyboard'>('pointer')
  // A page chosen from the list fades in (on a phone, slides in over it), and on a phone Back slides the
  // list back; a page the panel opens on just shows.
  const [settingsGearPageMotion, setSettingsGearPageMotion] = useState<'page-arriving' | 'list-returning' | null>(null)
  // A phone, back on the list: the page it came from, whose row is lit for a moment.
  const [returnedFromSettingsGearPage, setReturnedFromSettingsGearPage] = useState<PapelizSettingsGearPage | null>(null)
  const settingsGearPanelRef = useRef<HTMLDivElement>(null)
  const settingsGearNavRef = useRef<HTMLElement>(null)
  const settingsGearButtonRef = useRef<HTMLButtonElement>(null)
  // Esc puts focus back on the gear, and Edge shows the title of a button focused from a key as a
  // tooltip that stays until focus moves on. So after Esc the gear has no title (its name stays
  // Settings) until focus leaves it or the pointer comes back over it. A Tab onto it still shows the
  // tooltip.
  const [isSettingsGearTitleHeldBack, setIsSettingsGearTitleHeldBack] = useState(false)
  const isPapelizDesktopAppSelfUpdating = useIsPapelizDesktopAppSelfUpdating()
  const readyDesktopAppUpdateVersion = usePapelizReadyDesktopAppUpdateVersion()
  const installReadyDesktopAppUpdate = usePapelizDesktopAppUpdateStore((desktopAppUpdateState) => desktopAppUpdateState.installReadyDesktopAppUpdate)
  // Papeliz for Windows only: New Window, in the start page's gear and the workspace's.
  const papelizDesktopWindow = usePapelizDesktopPlatformStore((desktopPlatformState) => desktopPlatformState.papelizDesktopPlatform?.desktopWindow ?? null)
  const placeSettingsGearPageGroups = isWorkspaceSettingsGear ? papelizSettingsGearWorkspacePageGroups : papelizSettingsGearStartPagePageGroups
  const settingsGearPageGroups = isPapelizDesktopAppSelfUpdating ? addPapelizDesktopAppUpdatesPage(placeSettingsGearPageGroups) : placeSettingsGearPageGroups
  const isSettingsGearPanelOpen = settingsGearPanelAnchor !== null
  const isPhonePageShown = !isSettingsGearSideBySide && isSettingsGearPageOpenOnPhone
  // Side by side, one blue highlight sits behind the open page's row and slides to the next one.
  usePapelizSlidingChosenHighlight(settingsGearNavRef, 'vertical', chosenSettingsGearPage, isSettingsGearPanelOpen && isSettingsGearSideBySide)

  const closeSettingsGearPanel = () => setSettingsGearPanelAnchor(null)

  useLayoutEffect(() => {
    if (!isSettingsGearPanelOpen) return
    // The chosen page's row on desktop; the list's first row on phones, or Back when it opens on a page.
    const settingsGearPanelElement = settingsGearPanelRef.current
    ;(
      settingsGearPanelElement?.querySelector<HTMLButtonElement>('[aria-current="page"]') ??
      settingsGearPanelElement?.querySelector<HTMLButtonElement>('[data-papeliz-settings-gear-first-row]') ??
      settingsGearPanelElement?.querySelector<HTMLButtonElement>('button')
    )?.focus()
  }, [isSettingsGearPanelOpen])

  useEffect(() => {
    // Opens on Sync when asked. The status bar asks from its click, after its pointerdown, so the
    // outside-click check below never sees it; a plan in the address asks once, as the gear appears.
    const stopFollowingSyncPageRequests = usePapelizSyncSettingsGearRequestStore.subscribe((requestState, previousRequestState) => {
      if (requestState.settingsGearSyncPageRequestCount === previousRequestState.settingsGearSyncPageRequestCount) return
      const settingsGearButtonElement = settingsGearButtonRef.current
      if (settingsGearButtonElement === null) return
      setChosenSettingsGearPage('sync')
      setIsSettingsGearPageOpenOnPhone(true)
      setSettingsGearInputSource('pointer')
      setSettingsGearPageMotion(null)
      setReturnedFromSettingsGearPage(null)
      setSettingsGearPanelAnchor(measureSettingsGearPanelAnchor(settingsGearButtonElement))
    })
    takePapelizSyncPlanPickFromAddress()
    return stopFollowingSyncPageRequests
  }, [])

  useEffect(() => {
    // Opens on Logs when the bell's See All in Logs asks, from its click.
    return usePapelizSettingsGearLogsPageRequestStore.subscribe((requestState, previousRequestState) => {
      if (requestState.settingsGearLogsPageRequestCount === previousRequestState.settingsGearLogsPageRequestCount) return
      const settingsGearButtonElement = settingsGearButtonRef.current
      if (settingsGearButtonElement === null) return
      setChosenSettingsGearPage('logs')
      setIsSettingsGearPageOpenOnPhone(true)
      setSettingsGearInputSource('pointer')
      setSettingsGearPageMotion(null)
      setReturnedFromSettingsGearPage(null)
      setSettingsGearPanelAnchor(measureSettingsGearPanelAnchor(settingsGearButtonElement))
    })
  }, [])

  useEffect(() => {
    if (!isWorkspaceSettingsGear) return
    // Opens on AI Provider when the Assistant asks for its provider settings (Choose a Provider, the
    // model chip, an error's link), and takes the request back.
    const openAssistantProviderSettingsPage = () => {
      const settingsGearButtonElement = settingsGearButtonRef.current
      if (settingsGearButtonElement === null) return
      usePapelizAssistantPanelUiStore.getState().clearAssistantProviderSettingsPageRequest()
      setChosenSettingsGearPage('ai-assistant')
      setIsSettingsGearPageOpenOnPhone(true)
      setSettingsGearInputSource('pointer')
      setSettingsGearPageMotion(null)
      setReturnedFromSettingsGearPage(null)
      setSettingsGearPanelAnchor(measureSettingsGearPanelAnchor(settingsGearButtonElement))
    }
    if (usePapelizAssistantPanelUiStore.getState().isAssistantProviderSettingsPageRequested) openAssistantProviderSettingsPage()
    return usePapelizAssistantPanelUiStore.subscribe((panelUiState, previousPanelUiState) => {
      if (panelUiState.isAssistantProviderSettingsPageRequested && !previousPanelUiState.isAssistantProviderSettingsPageRequested) openAssistantProviderSettingsPage()
    })
  }, [isWorkspaceSettingsGear])

  useEffect(() => {
    if (!isSettingsGearPanelOpen) return
    // A menu opened from the panel (a row of Models for Transcribe and Draw) sits on the page, outside
    // it: a press there is the panel's own.
    const closeOnOutsidePointer = (pointerEvent: PointerEvent) => {
      const pointerTarget = pointerEvent.target as Node
      const isPointerInOpenMenu = pointerTarget instanceof Element && pointerTarget.closest('[role="menu"]') !== null
      if (!settingsGearPanelRef.current?.contains(pointerTarget) && !settingsGearButtonRef.current?.contains(pointerTarget) && !isPointerInOpenMenu) {
        setSettingsGearPanelAnchor(null)
      }
    }
    const closeOnEscape = (keyboardEvent: KeyboardEvent) => {
      if (keyboardEvent.key !== 'Escape' || keyboardEvent.defaultPrevented) return
      // The workspace leaves focus mode on Esc too; this Esc only closes the panel.
      keyboardEvent.preventDefault()
      // Focus goes back to the gear, or to More while the gear is folded into it and has no box. The title
      // is gone before focus comes back, so Edge has none to show: the gear's held in state, More's on it.
      const settingsGearButtonElement = settingsGearButtonRef.current
      const settingsGearFocusReturnElement = settingsGearButtonElement === null ? null : findPapelizTopbarPanelAnchorElement(settingsGearButtonElement)
      if (settingsGearFocusReturnElement === settingsGearButtonElement) flushSync(() => setIsSettingsGearTitleHeldBack(true))
      setSettingsGearPanelAnchor(null)
      if (settingsGearFocusReturnElement !== null) givePapelizFocusBackWithTitleHeldBack(settingsGearFocusReturnElement, () => settingsGearFocusReturnElement.focus())
    }
    document.addEventListener('pointerdown', closeOnOutsidePointer, true)
    document.addEventListener('keydown', closeOnEscape)
    // Only a change in width closes it: on a phone the height changes whenever the address bar
    // hides or the keyboard opens, and the panel would close under the user's finger.
    const stopWatchingWindowWidth = subscribeToPapelizWindowWidthChange(() => setSettingsGearPanelAnchor(null))
    return () => {
      document.removeEventListener('pointerdown', closeOnOutsidePointer, true)
      document.removeEventListener('keydown', closeOnEscape)
      stopWatchingWindowWidth()
    }
  }, [isSettingsGearPanelOpen])

  useEffect(() => {
    if (!isSettingsGearPanelOpen) return
    // Keys bring the rows' ring back; any press puts it away, as the pointer moving over the panel does.
    const followKeyboardInput = (keyboardEvent: KeyboardEvent) => {
      if (papelizSettingsGearKeyboardKeys.has(keyboardEvent.key)) setSettingsGearInputSource('keyboard')
    }
    const followPointerPress = () => setSettingsGearInputSource('pointer')
    document.addEventListener('keydown', followKeyboardInput, true)
    document.addEventListener('pointerdown', followPointerPress, true)
    return () => {
      document.removeEventListener('keydown', followKeyboardInput, true)
      document.removeEventListener('pointerdown', followPointerPress, true)
    }
  }, [isSettingsGearPanelOpen])

  useLayoutEffect(() => {
    // A phone: a page opened from its row puts focus on Back, and Back puts it on the row again.
    const settingsGearPanelElement = settingsGearPanelRef.current
    if (settingsGearPanelElement === null) return
    if (settingsGearPageMotion === 'page-arriving' && isPhonePageShown) {
      settingsGearPanelElement.querySelector<HTMLButtonElement>('[data-papeliz-settings-gear-phone-back]')?.focus({ preventScroll: true })
    }
    if (settingsGearPageMotion === 'list-returning' && !isPhonePageShown && returnedFromSettingsGearPage !== null) {
      settingsGearPanelElement.querySelector<HTMLButtonElement>(`[data-papeliz-settings-gear-page="${returnedFromSettingsGearPage}"]`)?.focus({ preventScroll: true })
    }
  }, [settingsGearPageMotion, isPhonePageShown, returnedFromSettingsGearPage])

  const openSettingsGearPage = (settingsGearPage: PapelizSettingsGearPage) => {
    // Side by side, a press on the open page's row changes nothing.
    if (!isSettingsGearSideBySide || settingsGearPage !== chosenSettingsGearPage) setSettingsGearPageMotion('page-arriving')
    setReturnedFromSettingsGearPage(null)
    setChosenSettingsGearPage(settingsGearPage)
    setIsSettingsGearPageOpenOnPhone(true)
  }

  // A phone's Back: the list slides back, the page's row lit for a moment.
  const returnToSettingsGearList = () => {
    setReturnedFromSettingsGearPage(chosenSettingsGearPage)
    setSettingsGearPageMotion('list-returning')
    setIsSettingsGearPageOpenOnPhone(false)
  }

  const renderSettingsGearPage = (): ReactNode => {
    if (chosenSettingsGearPage === 'account' || chosenSettingsGearPage === 'sync') return <PapelizSettingsGearTeaserPage settingsGearTeaser={chosenSettingsGearPage} />
    if (chosenSettingsGearPage === 'settings') return <PapelizSettingsGearSettingsPage />
    if (chosenSettingsGearPage === 'desktop-updates') return <PapelizDesktopAppUpdatesPage />
    if (chosenSettingsGearPage === 'logs') return <PapelizSettingsGearLogsPage />
    if (chosenSettingsGearPage === 'ai-assistant') {
      return (
        <Suspense fallback={null}>
          <PapelizAssistantProviderSettingsPage />
        </Suspense>
      )
    }
    return <PapelizSettingsGearAccessibilityPage areVaultNoteSettingsShown={isWorkspaceSettingsGear} />
  }

  const settingsGearList = (
    <nav
      ref={settingsGearNavRef}
      aria-label="Settings"
      data-papeliz-sliding-highlight-axis={isSettingsGearSideBySide ? 'vertical' : undefined}
      className={joinPapelizClassNames('flex min-h-0 flex-1 flex-col gap-0.5', isSettingsGearSideBySide && 'papeliz-sliding-highlight-list')}
    >
      {isSettingsGearSideBySide && <span aria-hidden="true" className="papeliz-sliding-highlight" />}
      {/* Papeliz for Windows: a newer version ready, first in the list, installed and restarted into. */}
      {readyDesktopAppUpdateVersion !== null && (
        <button
          type="button"
          onKeyDown={showSettingsGearRowKeyPress}
          onClick={() => void installReadyDesktopAppUpdate()}
          className={joinPapelizClassNames(papelizSettingsGearRowClassName, 'mb-1 bg-papeliz-chosen-row-ground text-papeliz-chosen-row-ink hover:bg-papeliz-chosen-row-ground')}
        >
          <CircleArrowDown className="size-4 flex-none text-papeliz-chosen-row-ink" aria-hidden="true" />
          <span className="min-w-0 flex-1 truncate">Update to {readyDesktopAppUpdateVersion}</span>
        </button>
      )}
      {settingsGearPageGroups.map((settingsGearPageGroup, settingsGearPageGroupIndex) => (
        <div key={settingsGearPageGroup.join('-')} className="flex flex-col gap-0.5">
          {settingsGearPageGroupIndex > 0 && <PapelizSettingsGearListLine />}
          {settingsGearPageGroup.map((settingsGearPage, settingsGearPageIndex) => {
            const { settingsGearPageLabel, SettingsGearPageIcon } = papelizSettingsGearPageChoices[settingsGearPage]
            const isSettingsGearPageChosen = isSettingsGearSideBySide && settingsGearPage === chosenSettingsGearPage
            const isReturnedFromSettingsGearPage = !isSettingsGearSideBySide && returnedFromSettingsGearPage === settingsGearPage
            return (
              <button
                key={settingsGearPage}
                type="button"
                aria-current={isSettingsGearPageChosen ? 'page' : undefined}
                data-papeliz-settings-gear-page={settingsGearPage}
                data-papeliz-settings-gear-first-row={settingsGearPageGroupIndex === 0 && settingsGearPageIndex === 0 ? true : undefined}
                data-papeliz-sliding-highlight-item={isSettingsGearSideBySide ? '' : undefined}
                data-papeliz-sliding-highlight-chosen={isSettingsGearSideBySide ? String(isSettingsGearPageChosen) : undefined}
                data-papeliz-settings-gear-row-returning={isReturnedFromSettingsGearPage ? '' : undefined}
                onKeyDown={showSettingsGearRowKeyPress}
                onClick={() => openSettingsGearPage(settingsGearPage)}
                onAnimationEnd={(animationEvent) => {
                  if (animationEvent.animationName === 'papeliz-settings-gear-row-returning') setReturnedFromSettingsGearPage(null)
                }}
                className={papelizSettingsGearRowClassName}
              >
                <SettingsGearPageIcon className="papeliz-settings-gear-row-icon size-4 flex-none" aria-hidden="true" />
                <span className="papeliz-settings-gear-row-label min-w-0 flex-1 truncate">{settingsGearPageLabel}</span>
                {!isSettingsGearSideBySide && <ChevronRight className="papeliz-settings-gear-row-chevron size-4 flex-none" aria-hidden="true" />}
              </button>
            )
          })}
        </div>
      ))}
      {(isWorkspaceSettingsGear || papelizDesktopWindow !== null) && (
        <>
          <div className="mt-auto flex flex-none flex-col gap-0.5 border-t border-papeliz-line pt-1.5">
            {papelizDesktopWindow !== null && (
              <button
                type="button"
                title={`Open another Papeliz window, on the start page (${papelizDesktopNewWindowShortcutLabel})`}
                onKeyDown={showSettingsGearRowKeyPress}
                onClick={() => {
                  closeSettingsGearPanel()
                  void papelizDesktopWindow.openNewDesktopWindow()
                }}
                className={papelizSettingsGearRowClassName}
              >
                <AppWindow className="papeliz-settings-gear-row-icon size-4 flex-none" aria-hidden="true" />
                <span className="papeliz-settings-gear-row-label min-w-0 flex-1 truncate">New Window</span>
              </button>
            )}
            {isWorkspaceSettingsGear && isOpenVaultEndToEnd && (
              <button
                type="button"
                title={papelizLockEndToEndVaultNowTooltipText}
                onKeyDown={showSettingsGearRowKeyPress}
                onClick={() => {
                  closeSettingsGearPanel()
                  void lockOpenEndToEndVault()
                }}
                className={papelizSettingsGearRowClassName}
              >
                <Lock className="papeliz-settings-gear-row-icon size-4 flex-none" aria-hidden="true" />
                <span className="papeliz-settings-gear-row-label min-w-0 flex-1 truncate">{papelizLockEndToEndVaultNowLabel}</span>
              </button>
            )}
            {isWorkspaceSettingsGear && (
              <button
                type="button"
                title="Close this vault and go back to the start page"
                onKeyDown={showSettingsGearRowKeyPress}
                onClick={() => {
                  // Focus waits on the gear, so it comes back there when the question closes.
                  settingsGearButtonRef.current?.focus()
                  closeSettingsGearPanel()
                  setVaultCloseConfirmationShown(true)
                }}
                className={papelizSettingsGearRowClassName}
              >
                <FolderX className="papeliz-settings-gear-row-icon size-4 flex-none" aria-hidden="true" />
                <span className="papeliz-settings-gear-row-label min-w-0 flex-1 truncate">Close Vault</span>
              </button>
            )}
          </div>
        </>
      )}
    </nav>
  )

  // AI Provider fits the panel as a flex column: in a shorter window its providers' box shrinks before
  // the page scrolls. Accessibility, in the workspace, is 2.75 px taller than the 520 px panel with the usual
  // 14 px under it, so it keeps 11 px there and fits without scrolling.
  const settingsGearPageLayoutClassName =
    chosenSettingsGearPage === 'ai-assistant' ? 'flex flex-col' : chosenSettingsGearPage === 'accessibility' ? 'pb-[11px]' : undefined

  return (
    <>
      <PapelizTopbarFrostedSquareButton
        ref={settingsGearButtonRef}
        topbarFrostedSquareButtonLabel="Settings"
        title={isSettingsGearTitleHeldBack ? undefined : 'Settings'}
        aria-haspopup="dialog"
        aria-expanded={isSettingsGearPanelOpen}
        onBlur={() => setIsSettingsGearTitleHeldBack(false)}
        onPointerEnter={() => setIsSettingsGearTitleHeldBack(false)}
        onClick={(clickEvent) => {
          if (isSettingsGearPanelOpen) {
            closeSettingsGearPanel()
            return
          }
          setChosenSettingsGearPage('accessibility')
          setIsSettingsGearPageOpenOnPhone(false)
          // Opened with Enter or Space on the gear (a click with no pointer), the rows' ring shows at once.
          setSettingsGearInputSource(clickEvent.detail === 0 ? 'keyboard' : 'pointer')
          setSettingsGearPageMotion(null)
          setReturnedFromSettingsGearPage(null)
          setSettingsGearPanelAnchor(measureSettingsGearPanelAnchor(clickEvent.currentTarget))
        }}
      >
        <span className="relative">
          <Settings className="size-[17px]" aria-hidden="true" />
          <PapelizDesktopAppUpdateGearDot />
        </span>
      </PapelizTopbarFrostedSquareButton>
      {settingsGearPanelAnchor !== null &&
        createPortal(
          <div
            ref={settingsGearPanelRef}
            role="dialog"
            aria-label="Settings"
            data-papeliz-settings-gear-input={settingsGearInputSource}
            // The pointer moving over the panel puts the keyboard's ring away.
            onPointerMove={(pointerEvent) => {
              if (pointerEvent.movementX !== 0 || pointerEvent.movementY !== 0) setSettingsGearInputSource('pointer')
            }}
            className={joinPapelizClassNames(
              'papeliz-pop-enter fixed z-50 flex overflow-hidden rounded-2xl border border-papeliz-line bg-papeliz-surface text-papeliz-ink shadow-papeliz-pop',
              isSettingsGearSideBySide ? 'w-[474px]' : 'w-[min(360px,calc(100vw-16px))]',
            )}
            style={{
              // Under its button, but never past the window's left edge: in Papeliz for Windows the window
              // buttons sit right of More, so at the narrowest window its right edge alone would push the
              // panel off the left.
              right: `max(8px, min(${settingsGearPanelAnchor.anchorRight}px, calc(100vw - ${isSettingsGearSideBySide ? '474px' : 'min(360px, 100vw - 16px)'} - 8px)))`,
              top: settingsGearPanelAnchor.anchorTop,
              height: isSettingsGearSideBySide
                ? `min(${papelizSettingsGearSideBySidePanelHeightPixels}px, calc(100dvh - ${settingsGearPanelAnchor.anchorTop + settingsGearPanelAnchor.anchorBottomGap}px))`
                : `calc(100dvh - ${settingsGearPanelAnchor.anchorTop + settingsGearPanelAnchor.anchorBottomGap}px)`,
            }}
          >
            {isSettingsGearSideBySide ? (
              <>
                <div className="flex w-[184px] flex-none flex-col overflow-y-auto border-r border-papeliz-line bg-papeliz-surface-soft p-2 papeliz-settings-gear-scroller">{settingsGearList}</div>
                <div
                  key={chosenSettingsGearPage}
                  className={joinPapelizClassNames(
                    'min-w-0 flex-1 overflow-y-auto overscroll-contain p-3.5 papeliz-settings-gear-scroller',
                    settingsGearPageLayoutClassName,
                    settingsGearPageMotion === 'page-arriving' && 'papeliz-settings-gear-page-arriving',
                  )}
                >
                  {renderSettingsGearPage()}
                </div>
              </>
            ) : isPhonePageShown ? (
              <div className={joinPapelizClassNames('flex min-w-0 flex-1 flex-col', settingsGearPageMotion === 'page-arriving' && 'papeliz-settings-gear-phone-page-arriving')}>
                <div className="flex flex-none items-center gap-1 border-b border-papeliz-line px-2 py-1.5">
                  <PapelizIconButton
                    iconButtonLabel="Back"
                    iconButtonSize="small"
                    data-papeliz-settings-gear-phone-back=""
                    onClick={returnToSettingsGearList}
                    className="pointer-coarse:size-10"
                  >
                    <ChevronLeft className="size-4" aria-hidden="true" />
                  </PapelizIconButton>
                  <p className="text-[14px] font-semibold">{papelizSettingsGearPageChoices[chosenSettingsGearPage].settingsGearPageLabel}</p>
                </div>
                <div className={joinPapelizClassNames('min-h-0 flex-1 overflow-y-auto overscroll-contain p-3.5 papeliz-settings-gear-scroller', settingsGearPageLayoutClassName)}>
                  {renderSettingsGearPage()}
                </div>
              </div>
            ) : (
              <div
                className={joinPapelizClassNames(
                  'min-w-0 flex-1 overflow-y-auto overscroll-contain p-2 papeliz-settings-gear-scroller',
                  settingsGearPageMotion === 'list-returning' && 'papeliz-settings-gear-phone-list-returning',
                )}
              >
                {settingsGearList}
              </div>
            )}
          </div>,
          document.body,
        )}
    </>
  )
}
