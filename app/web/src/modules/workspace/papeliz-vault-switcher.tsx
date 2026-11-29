import { AppWindow, Ban, Check, ChevronsUpDown, CloudCheck, CloudOff, FolderLock, FolderOpen, FolderPlus, FolderSearch, HardDrive, LayoutGrid, Lock, type LucideIcon } from 'lucide-react'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { isPapelizDesktopApp } from 'virtual:papeliz-desktop-platform-availability'
import { isPapelizSyncEngineInThisBuild } from 'virtual:papeliz-sync-engine-availability'
import type { PapelizDesktopVaultFolderState } from '../desktop/papeliz-desktop-platform-contract'
import { describePapelizShowInFileManagerLabel, usePapelizShowInFileManager, type PapelizShowInFileManager } from '../desktop/papeliz-desktop-show-in-file-manager'
import { isPapelizSyncUsedOnThisDevice, readPapelizSyncDevFakeEngineScenarioText, usePapelizSyncEngineSnapshot } from '../sync/papeliz-sync-engine-store'
import { papelizSyncAccountBannedWords } from '../sync/papeliz-sync-screen-words'
import { joinPapelizClassNames } from '../ui/papeliz-class-names'
import { PapelizConfirmDialog } from '../ui/papeliz-confirm-dialog'
import { papelizCutNameAttributeName, usePapelizCutNameTooltip } from '../ui/papeliz-cut-name-tooltip'
import { subscribeToPapelizWindowWidthChange } from '../ui/papeliz-window-width-change'
import { detectPapelizBrowserVaultSupport } from '../vault/papeliz-browser-vault-support'
import { describePapelizFolderAccessOffReason } from '../vault/papeliz-folder-access-support'
import { chooseRecentDesktopVaultFolderAgain, pickAndOpenPapelizVaultFolder, type PapelizExistingVaultOpenResult } from '../vault/papeliz-open-vault'
import {
  isPapelizRecentDesktopFolderVault,
  isPapelizRecentVaultHidden,
  listPapelizRecentVaults,
  readPapelizRecentDesktopVaultFolderStates,
  reopenPapelizRecentVault,
  type PapelizStartScreenRecentVault,
} from '../vault/papeliz-recent-vaults'
import { isPapelizEndToEndVaultAdapter } from '../vault/papeliz-vault-encryption'
import { usePapelizBrowserStorageStore } from './papeliz-browser-storage-store'
import { usePapelizDesktopVaultFolderQuestions } from './papeliz-desktop-vault-folder-questions'
import { readPapelizRecentVaultSyncBadgeKind, readPapelizRecentVaultSyncBadges, type PapelizRecentVaultSyncBadgeKind } from './papeliz-recent-vault-sync-badges'
import { requestPapelizStartScreenArrival } from './papeliz-start-screen-arrival-request'
import { papelizEndToEndVaultBadgeColorClassName, papelizVaultRowBadgeClassName } from './papeliz-vault-encryption-parts'
import { papelizEndToEndVaultBadgeWords } from './papeliz-vault-encryption-screen-words'
import { startPapelizWorkspaceIssueLog } from './papeliz-workspace-issue-log-store'
import { describePapelizFolderOpenFailedNotice, describePapelizNoFolderOpenedNotice, describePapelizVaultOpenFailedNotice } from './papeliz-workspace-notice-catalogue'
import { showPapelizEyePreviewerPreviewOnlyNotice } from './papeliz-eye-previewer-notice'
import { isPapelizEyePreviewerVaultId } from './papeliz-eye-previewer-vault-id'
import { usePapelizVaultSwitcherPreviewStore } from './papeliz-vault-switcher-preview-store'
import { usePapelizWorkspaceStore } from './papeliz-workspace-store'

// The vault switcher, at the file list's bottom left: the open vault's name with its pill (Temporary
// for the sample vault, End-to-End Encryption for an End-to-end one), and a menu opening upward with
// Recent Vaults (the open one checked, the others with their badges and where they're kept), then Open
// Vault…, New Vault… and All Vaults, the start screen. The vault in use stays open until the new one
// opens, so a refusal leaves you where you were, with the app's own notice. An End-to-end vault that
// needs its passphrase, and New Vault…, go on at the start screen, where Unlock and New Vault's form are.
// In Papeliz for Windows a folder it no longer remembers says Needs Access, as on the start screen, and
// picking it opens the folder window there.

// The sample vault's notes are lost when it closes, so leaving it through the menu asks first, with the
// Close Vault question's words (papeliz-workspace.tsx).
const papelizVaultSwitcherSampleVaultPlaceWords = isPapelizDesktopApp ? 'in memory' : 'in this browser tab'

const papelizVaultSwitcherMenuGap = 6
const papelizVaultSwitcherMenuWindowMargin = 8
const papelizVaultSwitcherMenuFocusKeys = ['ArrowDown', 'ArrowUp', 'Home', 'End']

// Where the menu opens: above the switcher, as wide as it or wider, kept inside the window.
interface PapelizVaultSwitcherMenuPlace {
  menuLeft: number
  menuBottom: number
  menuWidth: number
  menuMaximumHeight: number
}

function measureVaultSwitcherMenuPlace(vaultSwitcherButtonElement: HTMLElement): PapelizVaultSwitcherMenuPlace {
  const vaultSwitcherButtonRect = vaultSwitcherButtonElement.getBoundingClientRect()
  const windowWidth = window.innerWidth
  const isPhoneWidth = windowWidth < 640
  const menuWidth = isPhoneWidth
    ? Math.min(windowWidth - 2 * papelizVaultSwitcherMenuWindowMargin, Math.max(vaultSwitcherButtonRect.width, 300))
    : Math.max(vaultSwitcherButtonRect.width, 312)
  return {
    menuLeft: Math.max(papelizVaultSwitcherMenuWindowMargin, Math.min(vaultSwitcherButtonRect.left, windowWidth - papelizVaultSwitcherMenuWindowMargin - menuWidth)),
    menuBottom: window.innerHeight - vaultSwitcherButtonRect.top + papelizVaultSwitcherMenuGap,
    menuWidth,
    menuMaximumHeight: vaultSwitcherButtonRect.top - papelizVaultSwitcherMenuGap - papelizVaultSwitcherMenuWindowMargin,
  }
}

// What the menu was asked to do; with the sample vault open it waits for the question's answer.
type PapelizVaultSwitch =
  | { vaultSwitchKind: 'recent-vault'; switchedToRecentVault: PapelizStartScreenRecentVault }
  | { vaultSwitchKind: 'open-vault' }
  | { vaultSwitchKind: 'new-vault' }
  | { vaultSwitchKind: 'all-vaults' }

// A badge under a vault's name, in the start screen's colours.
function PapelizVaultSwitcherBadge({ vaultSwitcherBadgeClassName, VaultSwitcherBadgeIcon, children }: { vaultSwitcherBadgeClassName: string; VaultSwitcherBadgeIcon?: LucideIcon; children: ReactNode }) {
  return (
    <span className={joinPapelizClassNames(papelizVaultRowBadgeClassName, vaultSwitcherBadgeClassName)}>
      {VaultSwitcherBadgeIcon !== undefined && <VaultSwitcherBadgeIcon className="size-3" aria-hidden="true" />}
      {children}
    </span>
  )
}

const papelizVaultSwitcherTemporaryBadgeClassName = 'bg-papeliz-surface-gray text-papeliz-ink-muted'

function PapelizVaultSwitcherSyncBadge({ recentVaultSyncBadgeKind }: { recentVaultSyncBadgeKind: PapelizRecentVaultSyncBadgeKind }) {
  if (recentVaultSyncBadgeKind === 'sync-closed') {
    return (
      <PapelizVaultSwitcherBadge vaultSwitcherBadgeClassName="bg-papeliz-callout-red-ground text-papeliz-callout-red-ink" VaultSwitcherBadgeIcon={Ban}>
        {papelizSyncAccountBannedWords.statusBarWord}
      </PapelizVaultSwitcherBadge>
    )
  }
  if (recentVaultSyncBadgeKind === 'local') {
    return (
      <PapelizVaultSwitcherBadge vaultSwitcherBadgeClassName="bg-papeliz-callout-orange-ground text-papeliz-callout-orange-ink" VaultSwitcherBadgeIcon={CloudOff}>
        Local
      </PapelizVaultSwitcherBadge>
    )
  }
  return (
    <PapelizVaultSwitcherBadge vaultSwitcherBadgeClassName="bg-papeliz-callout-green-ground text-papeliz-callout-green-ink" VaultSwitcherBadgeIcon={CloudCheck}>
      Sync
    </PapelizVaultSwitcherBadge>
  )
}

const papelizVaultSwitcherMenuItemClassName =
  'flex w-full items-center gap-2.5 text-left text-papeliz-ink transition-colors hover:bg-papeliz-hover focus-visible:bg-papeliz-hover focus-visible:outline-none'

interface PapelizVaultSwitcherVaultRowProps {
  vaultRowName: string
  VaultRowPlaceIcon: LucideIcon
  vaultRowBadges: ReactNode
  isVaultRowOpen: boolean
  onVaultRowSelect: () => void
}

// One vault in the menu: where it's kept as its icon (a window for Browser Storage, a drive for Folder
// Storage), its name and its badges; the open one is checked. A name cut with "…" shows whole in a tooltip.
function PapelizVaultSwitcherVaultRow({ vaultRowName, VaultRowPlaceIcon, vaultRowBadges, isVaultRowOpen, onVaultRowSelect }: PapelizVaultSwitcherVaultRowProps) {
  const { cutNameTooltipTriggerHandlers, cutNameTooltip } = usePapelizCutNameTooltip(vaultRowName)
  return (
    <button
      {...cutNameTooltipTriggerHandlers}
      type="button"
      role="menuitemradio"
      aria-checked={isVaultRowOpen}
      tabIndex={-1}
      onClick={onVaultRowSelect}
      className={joinPapelizClassNames(papelizVaultSwitcherMenuItemClassName, 'min-h-12 rounded-2xl px-3 py-[5px] pointer-coarse:min-h-[52px]')}
    >
      <VaultRowPlaceIcon className="size-4 flex-none text-papeliz-ink-subtle" aria-hidden="true" />
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span {...{ [papelizCutNameAttributeName]: '' }} className={joinPapelizClassNames('truncate text-[14px]', isVaultRowOpen ? 'font-semibold' : 'font-medium')}>
          {vaultRowName}
        </span>
        <span className="flex flex-wrap items-center gap-[5px] empty:hidden">{vaultRowBadges}</span>
      </span>
      {isVaultRowOpen && <Check className="ml-2 size-4 flex-none text-papeliz-blue" aria-hidden="true" />}
      {cutNameTooltip}
    </button>
  )
}

// Open Vault…, New Vault… and All Vaults, under the vaults.
function PapelizVaultSwitcherActionItem({ actionItemLabel, ActionItemIcon, onActionItemSelect }: { actionItemLabel: string; ActionItemIcon: LucideIcon; onActionItemSelect: () => void }) {
  return (
    <button
      type="button"
      role="menuitem"
      tabIndex={-1}
      onClick={onActionItemSelect}
      className={joinPapelizClassNames(papelizVaultSwitcherMenuItemClassName, 'h-9 rounded-full px-3 text-[14px] font-medium pointer-coarse:h-11')}
    >
      <ActionItemIcon className="size-4 flex-none opacity-80" aria-hidden="true" />
      {actionItemLabel}
    </button>
  )
}

export function PapelizVaultSwitcher() {
  const openVault = usePapelizWorkspaceStore((workspaceState) => workspaceState.openVault)
  const openVaultInWorkspace = usePapelizWorkspaceStore((workspaceState) => workspaceState.openVaultInWorkspace)
  const closeVaultInWorkspace = usePapelizWorkspaceStore((workspaceState) => workspaceState.closeVaultInWorkspace)
  const askBeforeVaultClose = usePapelizWorkspaceStore((workspaceState) => workspaceState.askBeforeVaultClose)
  const showWorkspaceIssueNotice = usePapelizWorkspaceStore((workspaceState) => workspaceState.showWorkspaceIssueNotice)
  const showWorkspaceNotice = usePapelizWorkspaceStore((workspaceState) => workspaceState.showWorkspaceNotice)
  // The eye previewer's made-up vault (development builds only): its menu lists the made-up rows the previewer holds, or
  // none, and never reads this device's vaults; picking one only says it's a preview.
  const isEyePreviewerVaultOpen = openVault !== null && isPapelizEyePreviewerVaultId(openVault.papelizVaultId)
  const heldVaultSwitcherPreview = usePapelizVaultSwitcherPreviewStore((vaultSwitcherPreviewState) => vaultSwitcherPreviewState.heldVaultSwitcherPreview)
  // Show in Explorer for the open vault's own folder, under its row: only in the desktop app, for a folder vault.
  const liveShowInFileManager = usePapelizShowInFileManager(openVault?.papelizVaultAdapter ?? null)
  const showInFileManager: PapelizShowInFileManager | null =
    isEyePreviewerVaultOpen && heldVaultSwitcherPreview?.isOpenVaultShownInFileManager === true
      ? {
          showInFileManagerLabel: describePapelizShowInFileManagerLabel('windows'),
          areVaultEntriesShownInFileManager: false,
          showVaultEntryInFileManager: async () => showPapelizEyePreviewerPreviewOnlyNotice('Nothing opened: this is only a preview.'),
        }
      : liveShowInFileManager
  // The vault's name at the file list's foot, cut with "…" when long, shows whole in a tooltip.
  const {
    cutNameTooltipTriggerHandlers: vaultSwitcherButtonCutNameTooltipHandlers,
    cutNameTooltip: vaultSwitcherButtonCutNameTooltip,
    isCutNameTooltipShown: isVaultSwitcherButtonCutNameTooltipShown,
  } = usePapelizCutNameTooltip(openVault?.papelizVaultDisplayName ?? '')
  const askBrowserToKeepStorage = usePapelizBrowserStorageStore((browserStorageState) => browserStorageState.askBrowserToKeepStorage)
  const vaultSwitcherButtonRef = useRef<HTMLButtonElement>(null)
  const vaultSwitcherMenuRef = useRef<HTMLDivElement>(null)
  const [vaultSwitcherMenuPlace, setVaultSwitcherMenuPlace] = useState<PapelizVaultSwitcherMenuPlace | null>(null)
  // The menu's Recent Vaults, read each time it opens; null while they're read.
  const [vaultSwitcherRecentVaults, setVaultSwitcherRecentVaults] = useState<PapelizStartScreenRecentVault[] | null>(null)
  // Folders the browser no longer lets Papeliz change: picking one asks for access again.
  const [accessAskingRecentVaultIds, setAccessAskingRecentVaultIds] = useState<ReadonlySet<string>>(() => new Set())
  // Papeliz for Windows: whether each recent folder still opens with one click, by vault ID.
  const [recentDesktopVaultFolderStates, setRecentDesktopVaultFolderStates] = useState<ReadonlyMap<string, PapelizDesktopVaultFolderState>>(() => new Map())
  const { desktopVaultFolderQuestions, desktopVaultFolderQuestionDialog } = usePapelizDesktopVaultFolderQuestions()
  const [vaultSwitchAwaitingSampleVaultClose, setVaultSwitchAwaitingSampleVaultClose] = useState<PapelizVaultSwitch | null>(null)
  const [isVaultSwitching, setIsVaultSwitching] = useState(false)
  const isVaultSwitcherMenuOpen = vaultSwitcherMenuPlace !== null
  // What the menu shows: the made-up rows in the eye previewer's made-up vault, else what was read.
  const shownVaultSwitcherRecentVaults = isEyePreviewerVaultOpen ? (heldVaultSwitcherPreview === null ? [] : heldVaultSwitcherPreview.previewRecentVaults) : vaultSwitcherRecentVaults
  const shownAccessAskingRecentVaultIds: ReadonlySet<string> = isEyePreviewerVaultOpen
    ? new Set(heldVaultSwitcherPreview?.previewAccessAskingRecentVaultIds ?? [])
    : accessAskingRecentVaultIds
  const shownRecentDesktopVaultFolderStates = isEyePreviewerVaultOpen
    ? (heldVaultSwitcherPreview?.previewRecentDesktopVaultFolderStates ?? new Map<string, PapelizDesktopVaultFolderState>())
    : recentDesktopVaultFolderStates

  // Sync's badges, where the build has Sync, once its engine has loaded (as on the start screen).
  const isSyncBadgeShown = useMemo(() => isPapelizSyncEngineInThisBuild || readPapelizSyncDevFakeEngineScenarioText() !== null, [])
  const isPapelizSyncExpectedOnThisDevice = useMemo(() => isPapelizSyncUsedOnThisDevice() || readPapelizSyncDevFakeEngineScenarioText() !== null, [])
  const syncEngineSnapshot = usePapelizSyncEngineSnapshot()?.syncEngineSnapshot ?? null
  const liveRecentVaultSyncBadges = useMemo(
    () => (isSyncBadgeShown ? readPapelizRecentVaultSyncBadges({ isPapelizSyncExpectedOnThisDevice, syncEngineSnapshot }) : null),
    [isSyncBadgeShown, isPapelizSyncExpectedOnThisDevice, syncEngineSnapshot],
  )
  const recentVaultSyncBadges = isEyePreviewerVaultOpen && heldVaultSwitcherPreview !== null ? heldVaultSwitcherPreview.previewRecentVaultSyncBadges : liveRecentVaultSyncBadges

  const closeVaultSwitcherMenu = () => setVaultSwitcherMenuPlace(null)

  useEffect(() => {
    if (!isVaultSwitcherMenuOpen) return
    if (isEyePreviewerVaultOpen) return
    let isRecentVaultReadingWanted = true
    // Papeliz for Windows lists no browser vault: every vault there is a folder.
    const isBrowserVaultListRead = !isPapelizDesktopApp && detectPapelizBrowserVaultSupport().browserVaultOffReason === null
    void listPapelizRecentVaults(isBrowserVaultListRead)
      .catch((): PapelizStartScreenRecentVault[] => [])
      .then(async (listedRecentVaults) => {
        const shownRecentVaults = listedRecentVaults.filter((listedRecentVault) => !isPapelizRecentVaultHidden(listedRecentVault))
        // The browser says whether a folder still lets Papeliz change it without asking.
        const accessAskingVaultIds = new Set<string>()
        await Promise.all(
          shownRecentVaults.map(async (shownRecentVault) => {
            if (shownRecentVault.papelizRecentVaultKind !== 'folder-on-disk') return
            const folderPermission = await shownRecentVault.papelizVaultFolderHandle.queryPermission({ mode: 'readwrite' }).catch(() => 'prompt')
            if (folderPermission !== 'granted') accessAskingVaultIds.add(shownRecentVault.papelizVaultId)
          }),
        )
        const readRecentDesktopVaultFolderStates = await readPapelizRecentDesktopVaultFolderStates(shownRecentVaults)
        if (!isRecentVaultReadingWanted) return
        setRecentDesktopVaultFolderStates(readRecentDesktopVaultFolderStates)
        setAccessAskingRecentVaultIds(accessAskingVaultIds)
        setVaultSwitcherRecentVaults(shownRecentVaults)
      })
    return () => {
      isRecentVaultReadingWanted = false
    }
  }, [isVaultSwitcherMenuOpen, isEyePreviewerVaultOpen])

  useEffect(() => {
    if (!isVaultSwitcherMenuOpen) return
    const closeOnOutsidePointer = (pointerEvent: PointerEvent) => {
      const pointerTarget = pointerEvent.target as Node
      if (!vaultSwitcherMenuRef.current?.contains(pointerTarget) && !vaultSwitcherButtonRef.current?.contains(pointerTarget)) setVaultSwitcherMenuPlace(null)
    }
    const closeOnWindowChange = () => setVaultSwitcherMenuPlace(null)
    document.addEventListener('pointerdown', closeOnOutsidePointer, true)
    const stopWatchingWindowWidth = subscribeToPapelizWindowWidthChange(closeOnWindowChange)
    window.addEventListener('blur', closeOnWindowChange)
    return () => {
      document.removeEventListener('pointerdown', closeOnOutsidePointer, true)
      stopWatchingWindowWidth()
      window.removeEventListener('blur', closeOnWindowChange)
    }
  }, [isVaultSwitcherMenuOpen])

  // Focus starts on the menu's first item: the open vault.
  useLayoutEffect(() => {
    if (isVaultSwitcherMenuOpen) vaultSwitcherMenuRef.current?.querySelector<HTMLButtonElement>('[role^="menuitem"]')?.focus({ preventScroll: true })
  }, [isVaultSwitcherMenuOpen])

  if (openVault === null) return null
  const isSampleVaultOpen = openVault.papelizVaultAdapter.papelizVaultKind === 'sample-vault-in-memory'
  const isOpenVaultEndToEnd = isPapelizEndToEndVaultAdapter(openVault.papelizVaultAdapter)

  // What a pick does, once the vault it picked is open. The vault in use closes only after asking about unsaved notes,
  // checked now, at the moment of closing; if the question is left without closing, the picked vault is let go again.
  // A refusal shows the notice the start screen shows and leaves the open vault as it is.
  const finishVaultSwitch = async (
    vaultSwitchOpenResult: PapelizExistingVaultOpenResult,
    endToEndVaultUnlockReason: 'opened-from-recent-vaults' | 'found-by-open-vault',
    lockedRecentVault: PapelizStartScreenRecentVault | undefined,
  ) => {
    if (vaultSwitchOpenResult.openVaultOutcome === 'opened') {
      const pickedOpenVault = vaultSwitchOpenResult.papelizOpenVault
      await askBeforeVaultClose('close-vault', {
        continueVaultClose: () => openVaultInWorkspace(pickedOpenVault, { firstVaultNoteRelativePathToOpen: null, firstNoteViewMode: 'md-view', expandAllTopLevelFolders: false }),
        onVaultCloseQuestionLeft: () => pickedOpenVault.papelizVaultAdapter.closeVaultAdapter?.(),
      })
      return
    }
    if (vaultSwitchOpenResult.openVaultOutcome === 'needs-unlock') {
      const { papelizLockedEndToEndVault } = vaultSwitchOpenResult
      await askBeforeVaultClose('close-vault', {
        continueVaultClose: async () => {
          requestPapelizStartScreenArrival({ startScreenArrivalKind: 'end-to-end-vault-unlock', papelizLockedEndToEndVault, endToEndVaultUnlockReason, lockedRecentVault })
          await closeVaultInWorkspace()
        },
        // Left without closing: the picked vault, opened as far as its Unlock, is let go again, so a browser vault's
        // open lock isn't held.
        onVaultCloseQuestionLeft: () => papelizLockedEndToEndVault.lockedStoredVaultAdapter.closeVaultAdapter?.(),
      })
      return
    }
    const vaultSwitchIssueLog = startPapelizWorkspaceIssueLog('vaults')
    if (vaultSwitchOpenResult.openVaultOutcome === 'cancelled') {
      vaultSwitchIssueLog.addIssueStep('Asked to open a folder')
      vaultSwitchIssueLog.addIssueStep('No folder was picked', 'warn')
      showWorkspaceIssueNotice(describePapelizNoFolderOpenedNotice(), vaultSwitchIssueLog)
      return
    }
    if (vaultSwitchOpenResult.openVaultOutcome === 'chooser-unavailable') {
      vaultSwitchIssueLog.addIssueStep('Asked to open a folder')
      vaultSwitchIssueLog.addIssueStep('The folder window couldn’t open', 'error')
      showWorkspaceIssueNotice(describePapelizFolderOpenFailedNotice(describePapelizFolderAccessOffReason('chooser-unavailable')), vaultSwitchIssueLog)
      return
    }
    vaultSwitchIssueLog.addIssueStep('Opening the vault')
    vaultSwitchIssueLog.addIssueStep('It didn’t open', 'error')
    showWorkspaceIssueNotice(describePapelizVaultOpenFailedNotice(vaultSwitchOpenResult.openVaultFailureMessage), vaultSwitchIssueLog)
  }

  // Runs from the pick's own click (or the question's), since a folder may ask for access again.
  const runVaultSwitch = async (vaultSwitch: PapelizVaultSwitch) => {
    if (vaultSwitch.vaultSwitchKind === 'all-vaults') {
      await closeVaultInWorkspace()
      return
    }
    if (vaultSwitch.vaultSwitchKind === 'new-vault') {
      requestPapelizStartScreenArrival({ startScreenArrivalKind: 'new-vault-form' })
      await closeVaultInWorkspace()
      return
    }
    // A made-up row opens nothing.
    if (isEyePreviewerVaultOpen && vaultSwitch.vaultSwitchKind === 'recent-vault') {
      showPapelizEyePreviewerPreviewOnlyNotice('Nothing opened: this is only a preview.')
      return
    }
    setIsVaultSwitching(true)
    try {
      if (vaultSwitch.vaultSwitchKind === 'open-vault') {
        await finishVaultSwitch(await pickAndOpenPapelizVaultFolder(desktopVaultFolderQuestions), 'found-by-open-vault', undefined)
        return
      }
      const { switchedToRecentVault } = vaultSwitch
      const recentDesktopVaultFolderState = shownRecentDesktopVaultFolderStates.get(switchedToRecentVault.papelizVaultId)
      if (isPapelizRecentDesktopFolderVault(switchedToRecentVault)) {
        // Inside Papeliz's own folders: it can never open, so the question shows at once.
        if (recentDesktopVaultFolderState === 'inside-papeliz-app-folders') {
          if (await desktopVaultFolderQuestions.askAboutRefusedAppFolder(switchedToRecentVault.desktopVaultFolderPath)) {
            await finishVaultSwitch(await pickAndOpenPapelizVaultFolder(desktopVaultFolderQuestions), 'found-by-open-vault', undefined)
          }
          return
        }
        // No longer remembered (Needs Access): its folder window opens there, to pick it again. Closing it says nothing.
        if (recentDesktopVaultFolderState === 'not-remembered') {
          const chooseAgainResult = await chooseRecentDesktopVaultFolderAgain(switchedToRecentVault, desktopVaultFolderQuestions)
          if (chooseAgainResult !== null) await finishVaultSwitch(chooseAgainResult, 'opened-from-recent-vaults', switchedToRecentVault)
          return
        }
      }
      if (switchedToRecentVault.papelizRecentVaultKind === 'browser-vault-in-opfs') askBrowserToKeepStorage()
      await finishVaultSwitch(await reopenPapelizRecentVault(switchedToRecentVault), 'opened-from-recent-vaults', switchedToRecentVault)
    } finally {
      setIsVaultSwitching(false)
    }
  }

  // Every pick closes the vault in use, so each asks first while a note can't be saved; Close Anyway goes on with it.
  // All Vaults and New Vault… ask at once. Open Vault… and a recent vault run in the click itself, as the folder window
  // and the browser's access question need, and ask just before the vault in use closes (finishVaultSwitch). The sample
  // vault, in memory, can't hold a note that failed to save; it keeps its own question.
  const pickVaultSwitch = (vaultSwitch: PapelizVaultSwitch) => {
    closeVaultSwitcherMenu()
    vaultSwitcherButtonRef.current?.focus({ preventScroll: true })
    if (isSampleVaultOpen) {
      setVaultSwitchAwaitingSampleVaultClose(vaultSwitch)
      return
    }
    if (vaultSwitch.vaultSwitchKind === 'all-vaults' || vaultSwitch.vaultSwitchKind === 'new-vault') {
      void askBeforeVaultClose('close-vault', { continueVaultClose: () => runVaultSwitch(vaultSwitch) })
      return
    }
    void runVaultSwitch(vaultSwitch)
  }

  const moveVaultSwitcherMenuFocus = (keyboardEvent: KeyboardEvent<HTMLDivElement>) => {
    if (papelizVaultSwitcherMenuFocusKeys.includes(keyboardEvent.key)) {
      keyboardEvent.preventDefault()
      const vaultSwitcherMenuItems = [...(vaultSwitcherMenuRef.current?.querySelectorAll<HTMLButtonElement>('[role^="menuitem"]') ?? [])]
      const focusedMenuItemIndex = vaultSwitcherMenuItems.findIndex((vaultSwitcherMenuItem) => vaultSwitcherMenuItem === document.activeElement)
      const menuItemCount = vaultSwitcherMenuItems.length
      const nextMenuItemIndex =
        keyboardEvent.key === 'ArrowDown'
          ? (focusedMenuItemIndex + 1) % menuItemCount
          : keyboardEvent.key === 'ArrowUp'
            ? (focusedMenuItemIndex - 1 + menuItemCount) % menuItemCount
            : keyboardEvent.key === 'Home'
              ? 0
              : menuItemCount - 1
      vaultSwitcherMenuItems[nextMenuItemIndex]?.focus()
      return
    }
    if (keyboardEvent.key === 'Escape' || keyboardEvent.key === 'Tab') {
      keyboardEvent.preventDefault()
      keyboardEvent.stopPropagation()
      closeVaultSwitcherMenu()
      vaultSwitcherButtonRef.current?.focus({ preventScroll: true })
    }
  }

  // The open vault's pill: Temporary for the sample vault, End-to-End Encryption for an End-to-end one.
  const openVaultPill = isSampleVaultOpen ? (
    <PapelizVaultSwitcherBadge vaultSwitcherBadgeClassName={papelizVaultSwitcherTemporaryBadgeClassName}>Temporary</PapelizVaultSwitcherBadge>
  ) : isOpenVaultEndToEnd ? (
    <PapelizVaultSwitcherBadge vaultSwitcherBadgeClassName={papelizEndToEndVaultBadgeColorClassName} VaultSwitcherBadgeIcon={Lock}>
      {papelizEndToEndVaultBadgeWords}
    </PapelizVaultSwitcherBadge>
  ) : null

  const openRecentVault = shownVaultSwitcherRecentVaults?.find((recentVault) => recentVault.papelizVaultId === openVault.papelizVaultId)
  const otherRecentVaults = shownVaultSwitcherRecentVaults?.filter((recentVault) => recentVault.papelizVaultId !== openVault.papelizVaultId) ?? []

  const renderRecentVaultBadges = (recentVault: PapelizStartScreenRecentVault) => (
    <>
      {shownRecentDesktopVaultFolderStates.get(recentVault.papelizVaultId) === 'not-remembered' && (
        <PapelizVaultSwitcherBadge vaultSwitcherBadgeClassName="bg-papeliz-callout-yellow-ground text-papeliz-callout-yellow-ink" VaultSwitcherBadgeIcon={FolderLock}>
          Needs Access
        </PapelizVaultSwitcherBadge>
      )}
      {recentVaultSyncBadges !== null && <PapelizVaultSwitcherSyncBadge recentVaultSyncBadgeKind={readPapelizRecentVaultSyncBadgeKind(recentVaultSyncBadges, recentVault.papelizVaultId)} />}
      {recentVault.papelizRecentVaultEncryption?.papelizVaultEncryptionKind === 'end-to-end' && (
        <PapelizVaultSwitcherBadge vaultSwitcherBadgeClassName={papelizEndToEndVaultBadgeColorClassName} VaultSwitcherBadgeIcon={Lock}>
          {papelizEndToEndVaultBadgeWords}
        </PapelizVaultSwitcherBadge>
      )}
      {shownAccessAskingRecentVaultIds.has(recentVault.papelizVaultId) && (
        <PapelizVaultSwitcherBadge vaultSwitcherBadgeClassName="bg-papeliz-callout-yellow-ground text-papeliz-callout-yellow-ink" VaultSwitcherBadgeIcon={FolderLock}>
          Asks for Access
        </PapelizVaultSwitcherBadge>
      )}
    </>
  )

  return (
    <div className="-mx-2.5 -mb-2.5 flex-none border-t border-papeliz-line p-1.5">
      <button
        {...vaultSwitcherButtonCutNameTooltipHandlers}
        ref={vaultSwitcherButtonRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={isVaultSwitcherMenuOpen}
        aria-busy={isVaultSwitching || undefined}
        // The browser's own tooltip gives way while the app's shows the vault's whole name.
        title={isVaultSwitcherButtonCutNameTooltipShown ? undefined : 'Switch Vault'}
        onClick={(clickEvent) => {
          if (isVaultSwitcherMenuOpen) {
            closeVaultSwitcherMenu()
            return
          }
          setVaultSwitcherRecentVaults(null)
          setVaultSwitcherMenuPlace(measureVaultSwitcherMenuPlace(clickEvent.currentTarget))
        }}
        className="flex h-10 w-full items-center gap-2 rounded-xl px-2.5 text-left text-[13.5px] font-semibold text-papeliz-ink transition-[background-color,transform] duration-150 hover:bg-papeliz-hover focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-papeliz-blue active:scale-[0.99] aria-expanded:bg-papeliz-press pointer-coarse:h-11"
      >
        <ChevronsUpDown className="size-4 flex-none text-papeliz-ink-muted" aria-hidden="true" />
        <span {...{ [papelizCutNameAttributeName]: '' }} className="min-w-0 truncate">
          {openVault.papelizVaultDisplayName}
        </span>
        {openVaultPill}
      </button>
      {vaultSwitcherButtonCutNameTooltip}

      {vaultSwitcherMenuPlace !== null &&
        createPortal(
          <div
            ref={vaultSwitcherMenuRef}
            role="menu"
            aria-label="Vaults"
            onKeyDown={moveVaultSwitcherMenuFocus}
            onContextMenu={(contextMenuEvent) => contextMenuEvent.preventDefault()}
            className="papeliz-pop-enter fixed z-50 overflow-y-auto rounded-2xl border border-papeliz-line bg-papeliz-surface p-1 text-papeliz-ink shadow-papeliz-pop"
            style={{
              left: vaultSwitcherMenuPlace.menuLeft,
              bottom: vaultSwitcherMenuPlace.menuBottom,
              width: vaultSwitcherMenuPlace.menuWidth,
              maxHeight: vaultSwitcherMenuPlace.menuMaximumHeight,
              transformOrigin: 'bottom left',
            }}
          >
            <div role="presentation" className="px-3 pt-1.5 pb-1 text-[12px] font-semibold text-papeliz-ink-subtle">
              Recent Vaults
            </div>
            <PapelizVaultSwitcherVaultRow
              vaultRowName={openVault.papelizVaultDisplayName}
              VaultRowPlaceIcon={openVault.papelizVaultAdapter.papelizVaultKind === 'folder-on-disk' ? HardDrive : AppWindow}
              vaultRowBadges={isSampleVaultOpen || openRecentVault === undefined ? openVaultPill : renderRecentVaultBadges(openRecentVault)}
              isVaultRowOpen
              onVaultRowSelect={() => {
                closeVaultSwitcherMenu()
                vaultSwitcherButtonRef.current?.focus({ preventScroll: true })
              }}
            />
            {showInFileManager !== null && (
              <PapelizVaultSwitcherActionItem
                actionItemLabel={showInFileManager.showInFileManagerLabel}
                ActionItemIcon={FolderSearch}
                onActionItemSelect={() => {
                  closeVaultSwitcherMenu()
                  vaultSwitcherButtonRef.current?.focus({ preventScroll: true })
                  showInFileManager.showVaultEntryInFileManager('').catch(() => {
                    showWorkspaceNotice('error', `Couldn’t show “${openVault.papelizVaultDisplayName}” in its folder.`)
                  })
                }}
              />
            )}
            {otherRecentVaults.map((otherRecentVault) => (
              <PapelizVaultSwitcherVaultRow
                key={otherRecentVault.papelizVaultId}
                vaultRowName={otherRecentVault.papelizVaultDisplayName}
                VaultRowPlaceIcon={otherRecentVault.papelizRecentVaultKind === 'browser-vault-in-opfs' ? AppWindow : HardDrive}
                vaultRowBadges={renderRecentVaultBadges(otherRecentVault)}
                isVaultRowOpen={false}
                onVaultRowSelect={() => pickVaultSwitch({ vaultSwitchKind: 'recent-vault', switchedToRecentVault: otherRecentVault })}
              />
            ))}
            <div role="separator" className="my-1 h-px bg-papeliz-line" />
            <PapelizVaultSwitcherActionItem actionItemLabel="Open Vault…" ActionItemIcon={FolderOpen} onActionItemSelect={() => pickVaultSwitch({ vaultSwitchKind: 'open-vault' })} />
            <PapelizVaultSwitcherActionItem actionItemLabel="New Vault…" ActionItemIcon={FolderPlus} onActionItemSelect={() => pickVaultSwitch({ vaultSwitchKind: 'new-vault' })} />
            <PapelizVaultSwitcherActionItem actionItemLabel="All Vaults" ActionItemIcon={LayoutGrid} onActionItemSelect={() => pickVaultSwitch({ vaultSwitchKind: 'all-vaults' })} />
          </div>,
          document.body,
        )}

      {desktopVaultFolderQuestionDialog}
      {vaultSwitchAwaitingSampleVaultClose !== null && (
        <PapelizConfirmDialog
          confirmDialogTitle={`Close “${openVault.papelizVaultDisplayName}”?`}
          confirmDialogBody={<p>This vault lives only {papelizVaultSwitcherSampleVaultPlaceWords}, so changes to its notes are lost when it closes.</p>}
          confirmButtonLabel="Close Vault"
          onCancel={() => setVaultSwitchAwaitingSampleVaultClose(null)}
          onConfirm={() => {
            const confirmedVaultSwitch = vaultSwitchAwaitingSampleVaultClose
            setVaultSwitchAwaitingSampleVaultClose(null)
            void runVaultSwitch(confirmedVaultSwitch)
          }}
        />
      )}
    </div>
  )
}
