import { AppWindow, ArrowLeft, Ban, BookOpen, CloudCheck, CloudDownload, CloudOff, Code, Download, Ellipsis, Eye, EyeOff, FileSearch, FileText, FolderLock, FolderOpen, FolderX, FolderPlus, FolderSearch, HardDrive, History, KeyRound, LayoutTemplate, Lock, Pencil, RefreshCw, RotateCcw, Search, Trash2, X, type LucideIcon } from 'lucide-react'
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode, type Ref } from 'react'
import { isPapelizDesktopApp } from 'virtual:papeliz-desktop-platform-availability'
import { isPapelizMobileApp } from 'virtual:papeliz-mobile-platform-availability'
import { PapelizDesktopWindowControls, usePapelizDesktopWindowBarDragHandlers } from '../desktop/papeliz-desktop-window-controls'
import { isPapelizSyncEngineInThisBuild } from 'virtual:papeliz-sync-engine-availability'
import { isPapelizSyncUsedOnThisDevice, readPapelizSyncDevFakeEngineScenarioText, usePapelizSyncEngineSnapshot, usePapelizSyncEngineStore } from '../sync/papeliz-sync-engine-store'
import { PapelizSyncStartScreenDownloadProgressLines, readPapelizSyncStartScreenDownloadPercent } from '../sync/papeliz-sync-start-screen-download-progress'
import { returnPapelizSyncSyncedVaultsPageToLive, usePapelizSyncSyncedVaultsPagePreviewStore } from '../sync/papeliz-sync-synced-vaults-page-preview-store'
import { papelizSyncAccountBannedWords } from '../sync/papeliz-sync-screen-words'
import { takePapelizTemplateGalleryIdFromAddress } from '../template-gallery/papeliz-template-gallery-address-request'
import { returnPapelizTemplateGalleryPageToLive, usePapelizTemplateGalleryPagePreviewStore } from '../template-gallery/papeliz-template-gallery-page-preview-store'
import { waitToTurnPapelizSyncOnForNewVault } from '../sync/papeliz-sync-new-vault-turn-on'
import {
  forgetPapelizSyncLinksOfDeletedVault,
  resumePapelizSyncStartScreenDownloads,
  retryPapelizSyncStartScreenDownload,
  usePapelizSyncStartScreenDownloadStore,
} from '../sync/papeliz-sync-start-screen-download-store'
import { PapelizIconButton, PapelizPillButton, papelizMainActionButtonColorClassName, papelizOutlineButtonColorClassName } from '../ui/papeliz-buttons'
import { joinPapelizClassNames } from '../ui/papeliz-class-names'
import { PapelizHoverTooltip, PapelizTooltipBubble, PapelizTooltipLine } from '../ui/papeliz-hover-tooltip'
import { PapelizLoadingBar } from '../ui/papeliz-loading-bar'
import { PapelizMark } from '../ui/papeliz-mark'
import { PapelizPopoverMenu, type PapelizPopoverMenuPosition } from '../ui/papeliz-popover-menu'
import {
  describePapelizFolderAccessOffReason,
  detectPapelizFolderAccessSupport,
  type PapelizFolderAccessOffReason,
} from '../vault/papeliz-folder-access-support'
import { subscribeToPapelizBrowserVaultListChanges } from '../vault/papeliz-browser-vault-list-channel'
import { papelizBrowserVaultStorageDisplayName } from '../vault/papeliz-browser-vault-storage-display-name'
import {
  describePapelizBrowserVaultOffReason,
  detectPapelizBrowserVaultSupport,
  probePapelizBrowserVaultStorage,
  type PapelizBrowserVaultOffReason,
} from '../vault/papeliz-browser-vault-support'
import {
  createPapelizBrowserVault,
  openPapelizBrowserVault,
  pickFreePapelizBrowserVaultName,
  renamePapelizBrowserVault,
  type PapelizBrowserVaultRecord,
} from '../vault/papeliz-browser-vaults'
import type { PapelizDesktopVaultFolderState } from '../desktop/papeliz-desktop-platform-contract'
import { showPapelizDesktopPathInFileManager, usePapelizShowInFileManagerLabel } from '../desktop/papeliz-desktop-show-in-file-manager'
import {
  chooseRecentDesktopVaultFolderAgain,
  makeAndOpenNewPapelizFolderVault,
  openPapelizExistingFolderVaultInNewVaultPlace,
  openPapelizSampleVault,
  pickAndOpenPapelizVaultFolder,
  pickPapelizNewVaultParentFolder,
  type PapelizExistingVaultOpenResult,
  type PapelizNewVaultParentFolder,
  type PapelizOpenVault,
  type PapelizOpenVaultResult,
} from '../vault/papeliz-open-vault'
import { makePapelizEndToEndVault, unlockPapelizEndToEndVaultWithRememberedKey, type PapelizLockedEndToEndVault } from '../vault/papeliz-vault-encryption'
import {
  deletePapelizRecentVault,
  isPapelizRecentDesktopFolderVault,
  isPapelizRecentVaultHidden,
  listPapelizRecentVaults,
  readPapelizRecentDesktopVaultFolderStates,
  reopenPapelizRecentVault,
  setPapelizRecentVaultHidden,
  type PapelizStartScreenRecentVault,
} from '../vault/papeliz-recent-vaults'
import { isVaultFolderDeleteSupported } from '../vault/papeliz-remembered-vault-folders'
import {
  findPapelizRecentVaultHoldingSingleFile,
  listPapelizRecentSingleFiles,
  openPapelizSingleFileReadOnly,
  pickPapelizSingleFile,
  reopenPapelizRecentSingleFile,
  takePapelizDesktopWindowOpenedSingleFile,
  type PapelizRecentSingleFile,
  type PapelizSingleFilePickResult,
} from '../vault/papeliz-open-single-file'
import { describePapelizFailureMessage } from '../vault/papeliz-failure-code-words'
import { papelizSampleVaultFirstNoteRelativePath, papelizSampleVaultNotes } from '../vault/papeliz-sample-vault-notes'
import { usePapelizBrowserStorageStore } from './papeliz-browser-storage-store'
import { downloadPapelizBrowserVaultBackupFromClick } from './papeliz-browser-vault-backup-reminder-store'
import { PapelizBrowserVaultNameDialog } from './papeliz-browser-vault-name-dialog'
import { usePapelizDesktopVaultFolderQuestions } from './papeliz-desktop-vault-folder-questions'
import { PapelizNewVaultForm, type PapelizNewVaultConfirmDetails, type PapelizNewVaultPlace } from './papeliz-new-vault-form'
import { PapelizEndToEndVaultUnlockPanel, type PapelizEndToEndVaultUnlockReason, type PapelizUnlockedEndToEndOpenVault } from './papeliz-end-to-end-vault-unlock-panel'
import { readPapelizRecentVaultSyncBadgeKind, readPapelizRecentVaultSyncBadges, type PapelizRecentVaultSyncBadgeKind } from './papeliz-recent-vault-sync-badges'
import {
  describePapelizVaultEncryptionFailureMessage,
  papelizEndToEndVaultBadgeColorClassName,
  papelizVaultRowBadgeClassName,
  PapelizVaultLetterTile,
} from './papeliz-vault-encryption-parts'
import { papelizEndToEndVaultBadgeWords, papelizRememberedEndToEndVaultChipTooltipText, papelizRememberedEndToEndVaultChipWords } from './papeliz-vault-encryption-screen-words'
import { isPapelizNightlyCopy, PapelizNightlyBadge } from './papeliz-new-version-notice-parts'
import { PapelizSettingsGearButton } from './papeliz-settings-gear-button'
import { PapelizStartCardPanelMessage } from './papeliz-start-card-panel-message'
import { PapelizStartCardSettingsPanelHost } from './papeliz-start-card-settings-panel-host'
import { PapelizTopbarNotificationsBellButton } from './papeliz-topbar-notifications-bell'
import { PapelizTopBarPreviewerSlot } from './papeliz-top-bar-previewer-slot'
import { clearPapelizStartScreenArrivalRequest, readPapelizStartScreenArrivalRequest } from './papeliz-start-screen-arrival-request'
import { usePapelizStartScreenEyePreviewStore, type PapelizStartScreenEyePreview } from './papeliz-start-screen-eye-preview-store'
import { PapelizWorkspaceNotice } from './papeliz-workspace-notice'
import { startPapelizWorkspaceIssueLog } from './papeliz-workspace-issue-log-store'
import {
  addPapelizWorkspaceNoticeFailureToIssueLog,
  describePapelizBackupFailedNotice,
  describePapelizBackupSavedNotice,
  describePapelizNoFolderOpenedNotice,
  describePapelizPreviewOnlyNotice,
  describePapelizUncataloguedWorkspaceNotice,
  describePapelizVaultDeletedNotice,
  describePapelizVaultOpenedAsItIsNotice,
  describePapelizVaultOpenFailedNotice,
  describePapelizVaultRenameFailedNotice,
  describePapelizSingleFileOpenFailedNotice,
  describePapelizVaultsDeletedNotice,
  describePapelizVaultsDeleteFailedNotice,
  readPapelizWorkspaceNoticeFailureReason,
  type PapelizDeletedVault,
} from './papeliz-workspace-notice-catalogue'
import { usePapelizWorkspaceStore } from './papeliz-workspace-store'
import { describePapelizStartCardDownloadBarPageUrl, PapelizStartCardDownloadBar } from './papeliz-start-card-download-bar'
import {
  describePapelizStartCardErrorPlatform,
  PapelizStartCardPanelError,
  type PapelizStartCardErrorAction,
  type PapelizStartCardPanelErrorRequest,
} from './papeliz-start-card-panel-error'

// The Synced Vaults page loads with the rest of Sync's screens, only once it's pressed.
const PapelizSyncSyncedVaultsPage = lazy(() =>
  import('../sync/papeliz-sync-synced-vaults-page').then((syncedVaultsPageModule) => ({ default: syncedVaultsPageModule.PapelizSyncSyncedVaultsPage })),
)
// Templates' pages load the same way, once Templates is pressed.
const PapelizTemplateGalleryPage = lazy(() =>
  import('../template-gallery/papeliz-template-gallery-page').then((templateGalleryPageModule) => ({ default: templateGalleryPageModule.PapelizTemplateGalleryPage })),
)

// Papeliz's code, on GitHub: the foot of the blue panel links to it.
const papelizPublicGitHubRepositoryUrl = 'https://github.com/Papeliz/Papeliz-App'

const papelizRelativeTimeFormat = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' })
// The reload's ring stays at least this long, so a quick reload is still seen to happen.
const papelizRecentVaultListReloadMinimumMilliseconds = 600


// Restore and Delete in the Hidden list, and Delete All: Restore outlined like a Cancel, the two deletes
// outlined in red and filled soft red on hover, with a slight give when pressed. None is solid, so no
// delete reads as the page's main action.
const papelizHiddenVaultRestoreButtonClassName = joinPapelizClassNames(papelizOutlineButtonColorClassName, 'enabled:active:scale-[0.985]')
const papelizHiddenVaultDeleteButtonClassName =
  'border-papeliz-diff-removed-ink/35 bg-papeliz-surface text-papeliz-diff-removed-ink enabled:hover:border-papeliz-diff-removed-ink/55 enabled:hover:bg-papeliz-diff-removed enabled:active:scale-[0.985]'
const papelizHiddenVaultActionButtonClassName =
  'inline-flex flex-none items-center justify-center gap-1 rounded-md border font-semibold transition-[background-color,border-color,color,scale] duration-150 disabled:cursor-not-allowed disabled:opacity-50'
// A vault row's right end: when it was opened (or hidden), and its buttons. With a mouse on a wide screen
// the time sits at the far right, and the buttons take its place while the pointer is over the row or
// focus is in it: the two share one grid cell, as wide as the wider, so nothing moves. On a touch screen,
// or below 768px, the buttons always show, after the time.
const papelizVaultRowEndClassName = 'flex flex-none items-center gap-2.5 md:pointer-fine:grid md:pointer-fine:justify-items-end'
// The time never takes a click: faded out on hover, it shares its place with the row's buttons and could sit over them.
const papelizVaultRowEndTimeClassName =
  'pointer-events-none text-[11.5px] whitespace-nowrap text-papeliz-ink-subtle transition-opacity duration-150 max-sm:hidden md:pointer-fine:col-start-1 md:pointer-fine:row-start-1 md:pointer-fine:group-focus-within:opacity-0 md:pointer-fine:group-hover:opacity-0'
const papelizVaultRowEndButtonsClassName =
  'flex items-center transition-opacity duration-150 md:pointer-fine:col-start-1 md:pointer-fine:row-start-1 md:pointer-fine:opacity-0 md:pointer-fine:group-focus-within:opacity-100 md:pointer-fine:group-hover:opacity-100'

// The words under a vault's name: where it's kept, whether it syncs (where Sync is in the build: Sync,
// Sync Closed for a closed account's vault, or Local), and
// for an End-to-end vault its badge and whether this device remembers its key. Each has a tooltip; a
// vault row's button says them all to screen readers and shows them on keyboard focus. A Standard
// vault has no encryption badge: its files aren't encrypted.
// Papeliz for Windows' word on a recent folder vault: Needs Access when it no longer remembers the folder, Missing when
// the folder is gone. None for one that opens with one click, and none in a browser, which can't tell.
type PapelizRecentVaultFolderMark = 'needs-access' | 'missing'

function readRecentVaultFolderMark(recentDesktopVaultFolderState: PapelizDesktopVaultFolderState | undefined): PapelizRecentVaultFolderMark | null {
  if (recentDesktopVaultFolderState === 'not-remembered') return 'needs-access'
  return recentDesktopVaultFolderState === 'missing' ? 'missing' : null
}

type PapelizVaultRowWordKind = 'browser-storage' | 'folder-storage' | PapelizRecentVaultFolderMark | PapelizRecentVaultSyncBadgeKind | 'end-to-end-encryption' | 'remembered'

// Where a deleted browser vault is deleted from, as its question and button say it: App Storage on the phone.
const papelizBrowserVaultDeletePlaceWords = isPapelizMobileApp ? 'App Storage' : 'this browser'

const papelizVaultRowWordTooltips: Record<PapelizVaultRowWordKind, { vaultRowWordTitle: string; vaultRowWordTooltipText: string }> = {
  'browser-storage': {
    vaultRowWordTitle: papelizBrowserVaultStorageDisplayName,
    vaultRowWordTooltipText: isPapelizMobileApp
      ? 'Kept inside the app on this phone. Download backups, since uninstalling Papeliz deletes it.'
      : 'Kept inside this browser. Download backups, since a browser can clear it.',
  },
  'folder-storage': { vaultRowWordTitle: 'Folder Storage', vaultRowWordTooltipText: 'Kept in a folder on this device.' },
  'needs-access': {
    vaultRowWordTitle: 'Needs Access',
    vaultRowWordTooltipText: 'Papeliz for Windows needs you to pick this folder once more. After that it opens with one click.',
  },
  missing: { vaultRowWordTitle: 'Missing', vaultRowWordTooltipText: 'This folder isn’t on the disk any more. It may have been moved, renamed or deleted.' },
  sync: { vaultRowWordTitle: 'Sync', vaultRowWordTooltipText: 'Kept in sync with your other devices through Papeliz Sync.' },
  'sync-closed': {
    vaultRowWordTitle: papelizSyncAccountBannedWords.statusBarWord,
    vaultRowWordTooltipText: 'The Papeliz Sync account this vault synced with is closed. Its notes stay on this device, and it no longer syncs.',
  },
  'end-to-end-encryption': {
    vaultRowWordTitle: papelizEndToEndVaultBadgeWords,
    vaultRowWordTooltipText: 'Encrypted on this device with your passphrase. Only you can read it, and Papeliz can’t recover the passphrase.',
  },
  remembered: { vaultRowWordTitle: papelizRememberedEndToEndVaultChipWords, vaultRowWordTooltipText: papelizRememberedEndToEndVaultChipTooltipText },
  local: { vaultRowWordTitle: 'Local', vaultRowWordTooltipText: 'Only on this device. It doesn’t sync.' },
}

// A vault row's words, in order: where it's kept, Needs Access for a folder Papeliz for Windows no longer remembers or
// Missing for one that's gone, then (where Sync is in the build) Sync, Sync Closed or Local, then an End-to-end vault's badge
// and Key on This Device. `recentVaultSyncBadgeKind` is undefined where there are no sync badges.
function listVaultRowWordKinds(
  recentVault: PapelizStartScreenRecentVault,
  recentVaultSyncBadgeKind: PapelizRecentVaultSyncBadgeKind | undefined,
  recentVaultFolderMark: PapelizRecentVaultFolderMark | null,
): PapelizVaultRowWordKind[] {
  const vaultRowWordKinds: PapelizVaultRowWordKind[] = [recentVault.papelizRecentVaultKind === 'browser-vault-in-opfs' ? 'browser-storage' : 'folder-storage']
  if (recentVaultFolderMark !== null) vaultRowWordKinds.push(recentVaultFolderMark)
  if (recentVaultSyncBadgeKind !== undefined) vaultRowWordKinds.push(recentVaultSyncBadgeKind)
  if (isPapelizRecentVaultEndToEnd(recentVault)) {
    vaultRowWordKinds.push('end-to-end-encryption')
    if (recentVault.papelizRecentVaultEncryption?.isVaultEncryptionKeyRememberedOnThisDevice === true) vaultRowWordKinds.push('remembered')
  }
  return vaultRowWordKinds
}

// The vault's own kind, as this device last saw it.
function isPapelizRecentVaultEndToEnd(recentVault: PapelizStartScreenRecentVault): boolean {
  return recentVault.papelizRecentVaultEncryption?.papelizVaultEncryptionKind === 'end-to-end'
}

// Where an End-to-end vault is, on Unlock: its whole path in Papeliz for Windows, its storage on the web.
function describeEndToEndVaultPlace(recentVault: PapelizStartScreenRecentVault | undefined, papelizLockedEndToEndVault: PapelizLockedEndToEndVault): string {
  if (recentVault !== undefined && isPapelizRecentDesktopFolderVault(recentVault)) return recentVault.desktopVaultFolderPath
  const isBrowserVault =
    recentVault === undefined ? papelizLockedEndToEndVault.lockedStoredVaultAdapter.papelizVaultKind === 'browser-vault-in-opfs' : recentVault.papelizRecentVaultKind === 'browser-vault-in-opfs'
  return isBrowserVault ? papelizBrowserVaultStorageDisplayName : 'Folder Storage'
}

// The row's words as one description, for screen readers.
function describeVaultRowWords(vaultRowWordKinds: readonly PapelizVaultRowWordKind[]): string {
  return vaultRowWordKinds
    .map((vaultRowWordKind) => `${papelizVaultRowWordTooltips[vaultRowWordKind].vaultRowWordTitle}: ${papelizVaultRowWordTooltips[vaultRowWordKind].vaultRowWordTooltipText}`)
    .join(' ')
}

// A word under a vault's name, with its tooltip on hover.
function PapelizVaultRowWord({ vaultRowWordKind, className, children }: { vaultRowWordKind: PapelizVaultRowWordKind; className: string; children: ReactNode }) {
  const { vaultRowWordTitle, vaultRowWordTooltipText } = papelizVaultRowWordTooltips[vaultRowWordKind]
  return (
    <PapelizHoverTooltip tooltipLineTitle={vaultRowWordTitle} tooltipLineText={vaultRowWordTooltipText} className={className}>
      {children}
    </PapelizHoverTooltip>
  )
}

// Where a recent vault is kept, under its name: Browser Storage or Folder Storage, New Vault's names.
function PapelizRecentVaultPlace({ recentVault }: { recentVault: PapelizStartScreenRecentVault }) {
  const isBrowserVault = recentVault.papelizRecentVaultKind === 'browser-vault-in-opfs'
  return (
    <PapelizVaultRowWord vaultRowWordKind={isBrowserVault ? 'browser-storage' : 'folder-storage'} className="inline-flex items-center gap-1">
      {isBrowserVault ? <AppWindow className="size-3 flex-none" aria-hidden="true" /> : <HardDrive className="size-3 flex-none" aria-hidden="true" />}
      {papelizVaultRowWordTooltips[isBrowserVault ? 'browser-storage' : 'folder-storage'].vaultRowWordTitle}
    </PapelizVaultRowWord>
  )
}

// The count of hidden vaults, in gray: beside the Hidden list's title, and on the eye's corner.
const papelizHiddenVaultCountBadgeClassName =
  'grid place-items-center rounded-full border border-papeliz-line bg-papeliz-surface leading-none font-bold text-papeliz-ink-muted tabular-nums'

// "Hidden 12 minutes ago", on a hidden vault's row.
function describeHiddenVaultTime(recentVault: PapelizStartScreenRecentVault): string {
  return `Hidden ${describeTimeSince(recentVault.papelizVaultHiddenAt ?? recentVault.papelizVaultLastOpenedAt).toLowerCase()}`
}

function describeTimeSince(papelizEventTime: number): string {
  const elapsedMinutes = Math.round((papelizEventTime - Date.now()) / 60_000)
  if (Math.abs(elapsedMinutes) < 1) return 'Just now'
  if (Math.abs(elapsedMinutes) < 60) return papelizRelativeTimeFormat.format(elapsedMinutes, 'minute')
  const elapsedHours = Math.round(elapsedMinutes / 60)
  if (Math.abs(elapsedHours) < 24) return papelizRelativeTimeFormat.format(elapsedHours, 'hour')
  return papelizRelativeTimeFormat.format(Math.round(elapsedHours / 24), 'day')
}

interface PapelizWelcomeActionProps {
  WelcomeActionIcon: LucideIcon
  welcomeActionTitle: string
  welcomeActionDescription: string
  isWelcomeActionDisabled: boolean
  // Lit while its panel shows in the start card (Recent Vaults, New Vault, Synced Vaults): a brighter
  // fill with a white left edge.
  isWelcomeActionCurrent?: boolean
  welcomeActionButtonRef?: Ref<HTMLButtonElement>
  onWelcomeActionSelect: () => void
}

// One of the start screen's actions, on the blue panel. An action that can't run in this browser looks and presses like
// any other: the press shows the start card's panel error, which says why and how to fix it.
function PapelizWelcomeAction({
  WelcomeActionIcon,
  welcomeActionTitle,
  welcomeActionDescription,
  isWelcomeActionDisabled,
  isWelcomeActionCurrent = false,
  welcomeActionButtonRef,
  onWelcomeActionSelect,
}: PapelizWelcomeActionProps) {
  return (
    <div className="relative">
      <button
        ref={welcomeActionButtonRef}
        type="button"
        disabled={isWelcomeActionDisabled}
        aria-current={isWelcomeActionCurrent || undefined}
        onClick={onWelcomeActionSelect}
        className={joinPapelizClassNames(
          'flex min-h-[42px] w-full min-w-0 items-center gap-2 rounded-[10px] border px-2 py-[5px] text-left text-white transition-[background-color,border-color,transform,box-shadow] duration-150 ease-out focus-visible:outline-white disabled:cursor-not-allowed disabled:opacity-50',
          isWelcomeActionCurrent
            ? 'border-white/45 bg-white/[0.28] shadow-[inset_3px_0_0_#fff]'
            : 'border-white/15 bg-white/[0.07] enabled:hover:-translate-y-px enabled:hover:border-white/30 enabled:hover:bg-white/[0.14] enabled:active:scale-[0.99]',
        )}
      >
        <span className="grid size-6 flex-none place-items-center rounded-md bg-white/[0.14]">
          <WelcomeActionIcon className="size-3.5" aria-hidden="true" />
        </span>
        <span className="flex min-w-0 flex-col items-start leading-tight">
          <span className="max-w-full truncate text-[12px] font-semibold">{welcomeActionTitle}</span>
          <span className="mt-px text-[10px] leading-snug text-white/75">{welcomeActionDescription}</span>
        </span>
      </button>
    </div>
  )
}

// Missing, in red beside Folder Storage: no folder is at the vault's path any more, so its click says Folder Not Found.
// Papeliz for Windows tells; in a browser it shows only once the folder is opened.
function PapelizRecentVaultMissingBadge() {
  return (
    <PapelizVaultRowWord vaultRowWordKind="missing" className={joinPapelizClassNames(papelizVaultRowBadgeClassName, 'bg-papeliz-callout-red-ground text-papeliz-callout-red-ink')}>
      <FolderX className="size-3" aria-hidden="true" />
      {papelizVaultRowWordTooltips.missing.vaultRowWordTitle}
    </PapelizVaultRowWord>
  )
}

// Needs Access, in amber beside Folder Storage: Papeliz for Windows no longer remembers this vault's
// folder, so its click opens the folder window there, once. The folder itself is still there.
function PapelizRecentVaultNeedsAccessBadge() {
  return (
    <PapelizVaultRowWord vaultRowWordKind="needs-access" className={joinPapelizClassNames(papelizVaultRowBadgeClassName, 'bg-papeliz-callout-yellow-ground text-papeliz-callout-yellow-ink')}>
      <FolderLock className="size-3" aria-hidden="true" />
      {papelizVaultRowWordTooltips['needs-access'].vaultRowWordTitle}
    </PapelizVaultRowWord>
  )
}

// A recent vault's sync badge after where it's kept: "Sync" (green, a cloud with a tick), "Sync Closed" (red, with
// the closed sign) for a vault that synced with an account that was closed, or "Local" (orange, a crossed-out cloud)
// for a vault that doesn't sync (a copy that won't sync among them).
function PapelizRecentVaultSyncBadge({ recentVaultSyncBadgeKind }: { recentVaultSyncBadgeKind: PapelizRecentVaultSyncBadgeKind }) {
  if (recentVaultSyncBadgeKind === 'sync-closed') {
    return (
      <PapelizVaultRowWord vaultRowWordKind="sync-closed" className={joinPapelizClassNames(papelizVaultRowBadgeClassName, 'bg-papeliz-callout-red-ground text-papeliz-callout-red-ink')}>
        <Ban className="size-3" aria-hidden="true" />
        {papelizVaultRowWordTooltips['sync-closed'].vaultRowWordTitle}
      </PapelizVaultRowWord>
    )
  }
  if (recentVaultSyncBadgeKind === 'local') {
    return (
      <PapelizVaultRowWord vaultRowWordKind="local" className={joinPapelizClassNames(papelizVaultRowBadgeClassName, 'bg-papeliz-callout-orange-ground text-papeliz-callout-orange-ink')}>
        <CloudOff className="size-3" aria-hidden="true" />
        Local
      </PapelizVaultRowWord>
    )
  }
  return (
    <PapelizVaultRowWord vaultRowWordKind="sync" className={joinPapelizClassNames(papelizVaultRowBadgeClassName, 'bg-papeliz-callout-green-ground text-papeliz-callout-green-ink')}>
      <CloudCheck className="size-3" aria-hidden="true" />
      Sync
    </PapelizVaultRowWord>
  )
}

// An End-to-end vault's badges, in every build: End-to-End Encryption (purple, with a lock), and a grey
// "Key on This Device" when this device keeps its key, so it opens without the passphrase.
function PapelizRecentVaultEncryptionBadges({ recentVault }: { recentVault: PapelizStartScreenRecentVault }) {
  if (!isPapelizRecentVaultEndToEnd(recentVault)) return null
  return (
    <>
      <PapelizVaultRowWord vaultRowWordKind="end-to-end-encryption" className={joinPapelizClassNames(papelizVaultRowBadgeClassName, papelizEndToEndVaultBadgeColorClassName)}>
        <Lock className="size-3" aria-hidden="true" />
        {papelizEndToEndVaultBadgeWords}
      </PapelizVaultRowWord>
      {recentVault.papelizRecentVaultEncryption?.isVaultEncryptionKeyRememberedOnThisDevice === true && (
        <PapelizVaultRowWord vaultRowWordKind="remembered" className={joinPapelizClassNames(papelizVaultRowBadgeClassName, 'bg-papeliz-surface-gray text-papeliz-ink-muted')}>
          <KeyRound className="size-3" aria-hidden="true" />
          {papelizRememberedEndToEndVaultChipWords}
        </PapelizVaultRowWord>
      )}
    </>
  )
}

interface PapelizRecentVaultSearchFoundNothingProps {
  recentVaultSearchText: string
  isHiddenVaultListShown: boolean
  hiddenRecentVaultsMatchingSearch: PapelizStartScreenRecentVault[]
  isHiddenVaultRestoreDisabled: boolean
  onRecentVaultSearchClear: () => void
  onHiddenVaultRestore: (restoredRecentVault: PapelizStartScreenRecentVault) => void
}

// A search that finds nothing on the list shown. On Recent Vaults, the hidden vaults it finds are listed instead, under
// In Hidden Vaults, each with Restore: a result, not a dead end. Otherwise it's the start card's other empty states'
// look: what was searched, a hint, and Clear Search.
function PapelizRecentVaultSearchFoundNothing({
  recentVaultSearchText,
  isHiddenVaultListShown,
  hiddenRecentVaultsMatchingSearch,
  isHiddenVaultRestoreDisabled,
  onRecentVaultSearchClear,
  onHiddenVaultRestore,
}: PapelizRecentVaultSearchFoundNothingProps) {
  if (!isHiddenVaultListShown && hiddenRecentVaultsMatchingSearch.length > 0) {
    return (
      <div className="papeliz-recent-vaults-scroller mt-1.5 flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto px-3 pb-1">
        <p className="px-1 pt-0.5 text-[12.5px] break-words text-papeliz-ink-muted">No vault on Recent Vaults matches “{recentVaultSearchText}”.</p>
        <h3 id="papeliz-recent-vault-search-hidden-matches-heading" className="flex items-center gap-1.5 px-1 pt-2.5 text-[12.5px] font-semibold text-papeliz-ink-muted">
          <EyeOff className="size-3.5 flex-none" aria-hidden="true" />
          In Hidden Vaults
        </h3>
        <ul aria-labelledby="papeliz-recent-vault-search-hidden-matches-heading" className="flex flex-col gap-1.5">
          {hiddenRecentVaultsMatchingSearch.map((hiddenRecentVault) => (
            <li
              key={hiddenRecentVault.papelizVaultId}
              aria-label={hiddenRecentVault.papelizVaultDisplayName}
              className="flex items-center gap-3 rounded-xl border border-papeliz-line bg-papeliz-surface px-2.5 py-2"
            >
              <span aria-hidden="true" className="grid size-9 flex-none place-items-center rounded-lg bg-papeliz-hover text-[15px] font-semibold text-papeliz-ink-muted">
                {hiddenRecentVault.papelizVaultDisplayName.trim().charAt(0).toUpperCase() || '·'}
              </span>
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="truncate text-[13.5px] font-semibold">{hiddenRecentVault.papelizVaultDisplayName}</span>
                <span className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[11.5px] text-papeliz-ink-subtle">
                  <PapelizRecentVaultPlace recentVault={hiddenRecentVault} />
                </span>
              </span>
              <span className="flex-none text-[11.5px] whitespace-nowrap text-papeliz-ink-subtle max-sm:hidden">{describeHiddenVaultTime(hiddenRecentVault)}</span>
              <button
                type="button"
                disabled={isHiddenVaultRestoreDisabled}
                onClick={() => onHiddenVaultRestore(hiddenRecentVault)}
                className={joinPapelizClassNames(
                  papelizHiddenVaultActionButtonClassName,
                  papelizHiddenVaultRestoreButtonClassName,
                  'h-8 px-2.5 text-[12px] pointer-coarse:h-10',
                )}
              >
                <RotateCcw className="size-3.5" aria-hidden="true" />
                Restore
              </button>
            </li>
          ))}
        </ul>
      </div>
    )
  }
  return (
    <div className="flex flex-1 flex-col items-center justify-center px-4 py-8 text-center">
      <span className="grid size-11 place-items-center rounded-xl bg-papeliz-blue-soft text-papeliz-blue">
        <Search className="size-5" aria-hidden="true" />
      </span>
      <p className="mt-3 max-w-full text-[14px] font-semibold break-words">
        {isHiddenVaultListShown ? 'No Hidden Vault Matches' : 'No Vault Matches'} “{recentVaultSearchText}”
      </p>
      <p className="mt-1 max-w-[300px] text-[12.5px] break-words text-papeliz-ink-muted">Check the spelling, or try fewer letters.</p>
      <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
        <PapelizPillButton
          pillButtonVariant="outline"
          pillButtonSize="small"
          onClick={onRecentVaultSearchClear}
          className="h-8 gap-1.5 px-3 text-[12.5px] pointer-coarse:h-10"
        >
          <X className="size-3.5 flex-none" aria-hidden="true" />
          Clear Search
        </PapelizPillButton>
      </div>
    </div>
  )
}

// What the start screen is opening: a vault (Open Vault, New Vault, Recent Vaults), or a single file
// (Open File, Recent Files), and what the panel shows in place of its content meanwhile: a vault New Vault is making,
// a vault opening, or a file opening.
type PapelizStartScreenOpeningEntryKind = 'vault' | 'single-file'
const papelizStartScreenOpeningPanelWords: Record<'new-vault' | PapelizStartScreenOpeningEntryKind, { openingPanelTitle: string; openingPanelLine: string }> = {
  'new-vault': { openingPanelTitle: 'Making the Vault', openingPanelLine: 'Making its folder and its first note.' },
  vault: { openingPanelTitle: 'Opening the Vault', openingPanelLine: 'Reading its folder.' },
  'single-file': { openingPanelTitle: 'Opening the File', openingPanelLine: 'Reading the file.' },
}

// What the delete dialog is about to delete: one hidden vault, or every hidden vault (Delete All).
type PapelizRecentVaultDeleteRequest =
  | { recentVaultDeleteScope: 'one-vault'; recentVault: PapelizStartScreenRecentVault }
  | { recentVaultDeleteScope: 'all-hidden-vaults'; recentVaults: readonly PapelizStartScreenRecentVault[] }

// The delete dialog's first words: what goes, and from where. Nothing deleted goes to the Recycle Bin.
function describeRecentVaultDeleteRequest(recentVaultDeleteRequest: PapelizRecentVaultDeleteRequest): string {
  if (recentVaultDeleteRequest.recentVaultDeleteScope === 'one-vault') {
    const { recentVault } = recentVaultDeleteRequest
    return recentVault.papelizRecentVaultKind === 'browser-vault-in-opfs'
      ? `This deletes the vault “${recentVault.papelizVaultDisplayName}” and every note and file in it from ${papelizBrowserVaultDeletePlaceWords}. It can’t be undone.`
      : `This deletes the folder “${recentVault.papelizVaultDisplayName}” and every note and file in it from your disk. It doesn’t go to the Recycle Bin, and it can’t be undone.`
  }
  const isBrowserVaultDeleted = recentVaultDeleteRequest.recentVaults.some((recentVault) => recentVault.papelizRecentVaultKind === 'browser-vault-in-opfs')
  if (isBrowserVaultDeleted && isPapelizMobileApp) return 'This deletes every vault in the Hidden list, with every note and file in it, from App Storage. It can’t be undone.'
  return isBrowserVaultDeleted
    ? 'This deletes every vault in the Hidden list, with every note and file in it: folders from your disk, browser vaults from this browser. It can’t be undone.'
    : 'This deletes every vault in the Hidden list: each folder and every note and file in it, from your disk. It doesn’t go to the Recycle Bin, and it can’t be undone.'
}

// The delete question's title: the vault's name, or how many Delete All takes.
function describeRecentVaultDeleteTitle(recentVaultDeleteRequest: PapelizRecentVaultDeleteRequest): string {
  if (recentVaultDeleteRequest.recentVaultDeleteScope === 'one-vault') return `Delete “${recentVaultDeleteRequest.recentVault.papelizVaultDisplayName}”?`
  return recentVaultDeleteRequest.recentVaults.length === 1 ? 'Delete 1 Hidden Vault?' : `Delete All ${recentVaultDeleteRequest.recentVaults.length} Hidden Vaults?`
}

interface PapelizHiddenVaultDeleteQuestionProps {
  recentVaultDeleteRequest: PapelizRecentVaultDeleteRequest
  hiddenVaultCount: number
  typedVaultDeleteConfirmation: string
  // The vault's name, or for Delete All the count, typed to unlock the delete.
  expectedVaultDeleteConfirmation: string
  isVaultDeleteConfirmationTyped: boolean
  onTypedVaultDeleteConfirmationChange: (typedVaultDeleteConfirmation: string) => void
  onBrowserVaultBackupDownload: (browserVaultRecord: PapelizBrowserVaultRecord) => void
  // Runs from the button's own click (or Enter), so the browser can ask for permission to change a folder.
  onVaultDeleteConfirm: () => void
  onVaultDeleteCancel: () => void
}

// Delete and Delete All's question, in the Hidden list's place, in the look of the start card's panel errors: the red
// tile, the question, what goes and from where, the box to type the vault's name (or the count) in, then Cancel and the
// delete side by side. The heading stays the Hidden list's. Cancel, or Esc, brings the list back; there is no window
// over the start card.
function PapelizHiddenVaultDeleteQuestion({
  recentVaultDeleteRequest,
  hiddenVaultCount,
  typedVaultDeleteConfirmation,
  expectedVaultDeleteConfirmation,
  isVaultDeleteConfirmationTyped,
  onTypedVaultDeleteConfirmationChange,
  onBrowserVaultBackupDownload,
  onVaultDeleteConfirm,
  onVaultDeleteCancel,
}: PapelizHiddenVaultDeleteQuestionProps) {
  const vaultDeleteConfirmationInputRef = useRef<HTMLInputElement>(null)
  // What focus goes back to when the question goes (the Delete button that asked it): read once, as it appears.
  const [focusedBeforeVaultDeleteQuestion] = useState(() =>
    document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null,
  )
  // Focus moves to the box to type in as the question appears, and goes back where it was once it's gone.
  useEffect(() => {
    vaultDeleteConfirmationInputRef.current?.focus({ preventScroll: true })
    return () => {
      if (focusedBeforeVaultDeleteQuestion?.isConnected && (document.activeElement === null || document.activeElement === document.body)) {
        focusedBeforeVaultDeleteQuestion.focus({ preventScroll: true })
      }
    }
  }, [focusedBeforeVaultDeleteQuestion])
  const deletedRecentVault = recentVaultDeleteRequest.recentVaultDeleteScope === 'one-vault' ? recentVaultDeleteRequest.recentVault : null
  const isOneVaultDeleted = recentVaultDeleteRequest.recentVaultDeleteScope === 'one-vault' || recentVaultDeleteRequest.recentVaults.length === 1

  return (
    <div
      className="papeliz-welcome-enter flex min-h-0 flex-1 flex-col"
      onKeyDown={(keyboardEvent) => {
        if (keyboardEvent.key !== 'Escape') return
        keyboardEvent.preventDefault()
        onVaultDeleteCancel()
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2.5 px-3 pt-[11px] pb-1.5 sm:flex-nowrap">
        <div className="flex flex-none items-center gap-2">
          <h2 id="papeliz-hidden-vault-delete-heading" className="text-[18px] font-semibold tracking-[-0.01em]">
            Hidden Vaults
          </h2>
          <span className={joinPapelizClassNames(papelizHiddenVaultCountBadgeClassName, 'h-5 min-w-5 px-1.5 text-[11px]')}>{hiddenVaultCount}</span>
        </div>
      </div>
      <form
        aria-labelledby="papeliz-hidden-vault-delete-question"
        onSubmit={(submitEvent) => {
          submitEvent.preventDefault()
          if (isVaultDeleteConfirmationTyped) onVaultDeleteConfirm()
        }}
        className="flex flex-1 flex-col items-center justify-center overflow-y-auto px-4 py-8 text-center"
      >
        <span className="grid size-11 flex-none place-items-center rounded-xl bg-papeliz-error-notice-ground text-papeliz-error-notice-ink">
          <Trash2 className="size-5" aria-hidden="true" />
        </span>
        <h3 id="papeliz-hidden-vault-delete-question" className="mt-3 max-w-full text-[14px] font-semibold break-words">
          {describeRecentVaultDeleteTitle(recentVaultDeleteRequest)}
        </h3>
        <p className="mt-1 max-w-[400px] text-[12.5px] break-words text-papeliz-ink-muted">
          {describeRecentVaultDeleteRequest(recentVaultDeleteRequest)}
          {deletedRecentVault !== null && deletedRecentVault.papelizRecentVaultKind === 'browser-vault-in-opfs' && (
            <>
              {' '}
              <button
                type="button"
                onClick={() => onBrowserVaultBackupDownload(deletedRecentVault)}
                className="font-semibold text-papeliz-blue underline-offset-2 hover:underline"
              >
                Download a backup
              </button>{' '}
              first if you might want it back.
            </>
          )}
        </p>
        <label className="mt-4 block w-full max-w-[340px] text-left text-[12.5px] font-medium text-papeliz-ink">
          Type <span className="papeliz-selectable-text font-semibold">{expectedVaultDeleteConfirmation}</span> to delete {isOneVaultDeleted ? 'it' : 'them'}
          <input
            ref={vaultDeleteConfirmationInputRef}
            value={typedVaultDeleteConfirmation}
            onChange={(changeEvent) => onTypedVaultDeleteConfirmationChange(changeEvent.target.value)}
            autoComplete="off"
            spellCheck={false}
            className="mt-1.5 block h-9 w-full rounded-xl border border-papeliz-line bg-papeliz-surface px-3 text-[14px] font-normal text-papeliz-ink focus:border-papeliz-blue-line focus:shadow-[0_0_0_3px_var(--color-papeliz-blue-soft)] focus:outline-none pointer-coarse:h-10"
          />
        </label>
        {/* Cancel at the left and the delete at the right, side by side, as the panel's errors have them. */}
        <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
          <PapelizPillButton pillButtonVariant="outline" className="min-w-28 pointer-coarse:h-10" onClick={onVaultDeleteCancel}>
            Cancel
          </PapelizPillButton>
          <PapelizPillButton type="submit" pillButtonVariant="red-primary" className="min-w-28 pointer-coarse:h-10" disabled={!isVaultDeleteConfirmationTyped}>
            {recentVaultDeleteRequest.recentVaultDeleteScope === 'one-vault' ? 'Delete Vault' : 'Delete All Vaults'}
          </PapelizPillButton>
        </div>
      </form>
    </div>
  )
}

// The start screen, shown when no vault is open: on the blue panel, Papeliz, the ways in (Recent
// Vaults; a new vault, an import into this browser, a folder already in use; at the foot, under a line,
// Synced Vaults where the build has Sync, then Templates) and who made it; beside it, the vaults opened
// before, to come back to in one click, each saying whether it syncs, and the Hidden list. Recent
// Vaults' button and the logo in the top bar bring that list back from any other panel. A new vault
// is a folder on the disk or a browser vault: Chrome and Edge ask which, other browsers keep it in
// the browser. Hide only takes a vault off Recent vaults; Delete in the Hidden list erases it, from
// the disk or from this browser, once its name is typed. In a browser that can keep neither kind, the
// actions say so on a badge, on hover and in a toast; where only folders are missing, Open Vault goes.
// In Papeliz for Windows every vault is a real folder, picked in Windows' own folder picker: New Vault
// makes no browser vault and the lists show none; the sample stays. In development builds the eye
// previewer in an open vault's file list can hold it in any of its states, with made-up vaults;
// nothing on the disk or in the browser's storage changes then.
export function PapelizWelcomeScreen() {
  const heldStartScreenEyePreview = usePapelizStartScreenEyePreviewStore((eyePreviewState) => eyePreviewState.heldStartScreenEyePreview)
  return (
    <PapelizWelcomeScreenContent
      key={heldStartScreenEyePreview?.startScreenEyePreviewNumber ?? 'live'}
      startScreenEyePreview={heldStartScreenEyePreview}
    />
  )
}

function findPreviewHiddenRecentVaults(startScreenEyePreview: PapelizStartScreenEyePreview): PapelizStartScreenRecentVault[] {
  return startScreenEyePreview.previewRememberedVaultFolders.filter(isPapelizRecentVaultHidden)
}

function PapelizWelcomeScreenContent({ startScreenEyePreview }: { startScreenEyePreview: PapelizStartScreenEyePreview | null }) {
  const desktopWindowBarDragHandlers = usePapelizDesktopWindowBarDragHandlers()
  const openVaultInWorkspace = usePapelizWorkspaceStore((workspaceState) => workspaceState.openVaultInWorkspace)
  const showWorkspaceNotice = usePapelizWorkspaceStore((workspaceState) => workspaceState.showWorkspaceNotice)
  const showWorkspaceIssueNotice = usePapelizWorkspaceStore((workspaceState) => workspaceState.showWorkspaceIssueNotice)
  const askBrowserToKeepStorage = usePapelizBrowserStorageStore((browserStorageState) => browserStorageState.askBrowserToKeepStorage)
  const [recentVaults, setRecentVaults] = useState<PapelizStartScreenRecentVault[]>(
    () => startScreenEyePreview?.previewRememberedVaultFolders ?? [],
  )
  const [recentVaultSearchText, setRecentVaultSearchText] = useState(startScreenEyePreview?.previewRecentVaultSearchText ?? '')
  // Papeliz for Windows: whether each recent folder still opens with one click, by vault ID (Needs Access).
  const [recentDesktopVaultFolderStates, setRecentDesktopVaultFolderStates] = useState<ReadonlyMap<string, PapelizDesktopVaultFolderState>>(
    () => startScreenEyePreview?.previewRecentDesktopVaultFolderStates ?? new Map(),
  )
  // Its questions while a folder is picked: a folder inside Papeliz's own folders, or a different folder.
  const { desktopVaultFolderQuestions, desktopVaultFolderQuestionPanelMessage } = usePapelizDesktopVaultFolderQuestions()
  const [isHiddenVaultListShown, setHiddenVaultListShown] = useState(startScreenEyePreview?.isPreviewHiddenVaultListShown ?? false)
  const [isRecentVaultListReloading, setRecentVaultListReloading] = useState(startScreenEyePreview?.isPreviewRecentVaultListReloading ?? false)
  const [recentVaultDeleteRequest, setRecentVaultDeleteRequest] = useState<PapelizRecentVaultDeleteRequest | null>(() => {
    if (startScreenEyePreview === null || startScreenEyePreview.previewVaultFolderDeleteScope === null) return null
    const previewHiddenRecentVaults = findPreviewHiddenRecentVaults(startScreenEyePreview)
    if (startScreenEyePreview.previewVaultFolderDeleteScope === 'all-hidden-vaults') {
      return { recentVaultDeleteScope: 'all-hidden-vaults', recentVaults: previewHiddenRecentVaults }
    }
    const firstPreviewHiddenRecentVault = previewHiddenRecentVaults[0]
    return firstPreviewHiddenRecentVault === undefined ? null : { recentVaultDeleteScope: 'one-vault', recentVault: firstPreviewHiddenRecentVault }
  })
  // Come from the vault switcher's menu in the file list (papeliz-vault-switcher.tsx): New Vault's form,
  // or Unlock for the End-to-end vault picked there. Read once, as the screen appears.
  const [startScreenArrivalRequest] = useState(() => (startScreenEyePreview === null ? readPapelizStartScreenArrivalRequest() : null))
  const isArrivalUnlockStartedRef = useRef(false)
  // New Vault's form, shown in the start card in place of Recent Vaults. The name it suggests is picked
  // as it shows, from the vaults this screen has read, so a form opened before they are read (from the
  // vault switcher's New Vault…) still ends up suggesting a free one.
  const [newVaultFormRequest, setNewVaultFormRequest] = useState<{ initialNewVaultPlace?: PapelizNewVaultPlace } | null>(() => {
    const previewNewVaultFormPlace = startScreenEyePreview?.previewNewVaultFormPlace ?? null
    if (previewNewVaultFormPlace !== null) return previewNewVaultFormPlace === 'default' ? {} : { initialNewVaultPlace: previewNewVaultFormPlace }
    return startScreenArrivalRequest?.startScreenArrivalKind === 'new-vault-form' ? {} : null
  })
  // Why New Vault's last Create Vault (or Browse…) didn't work, shown in the form under Location.
  const [newVaultCreateFailureMessage, setNewVaultCreateFailureMessage] = useState<string | null>(startScreenEyePreview?.previewNewVaultCreateFailureMessage ?? null)
  // Unlock, shown there instead for an End-to-end vault opened from a row or Open Vault, or locked.
  const [endToEndVaultUnlockRequest, setEndToEndVaultUnlockRequest] = useState<{
    papelizLockedEndToEndVault: PapelizLockedEndToEndVault
    endToEndVaultPlaceLine: string
    endToEndVaultUnlockReason: PapelizEndToEndVaultUnlockReason
    endToEndVaultUnlockNoticeLine: string | null
    rememberedKeyUnlockedOpenVault: PapelizUnlockedEndToEndOpenVault | null
  } | null>(() => {
    const previewEndToEndVaultUnlock = startScreenEyePreview?.previewEndToEndVaultUnlock ?? null
    if (previewEndToEndVaultUnlock === null) return null
    return {
      papelizLockedEndToEndVault: previewEndToEndVaultUnlock.previewLockedEndToEndVault,
      endToEndVaultPlaceLine: previewEndToEndVaultUnlock.previewEndToEndVaultPlaceLine,
      endToEndVaultUnlockReason: previewEndToEndVaultUnlock.previewEndToEndVaultUnlockReason,
      endToEndVaultUnlockNoticeLine: previewEndToEndVaultUnlock.previewEndToEndVaultUnlockNoticeLine,
      rememberedKeyUnlockedOpenVault: null,
    }
  })
  // The Synced Vaults page, shown there instead, and why the sign-in its button started didn't happen.
  const [isSyncedVaultsPageShown, setSyncedVaultsPageShown] = useState(false)
  // A pick in the page's previewer (development builds only) shows the page in that state.
  const heldSyncedVaultsPagePreview = usePapelizSyncSyncedVaultsPagePreviewStore((syncedVaultsPagePreviewState) => syncedVaultsPagePreviewState.heldSyncedVaultsPagePreview)
  const isSyncedVaultsPageOnScreen = isSyncedVaultsPageShown || heldSyncedVaultsPagePreview !== null
  // Templates' pages, shown there instead, as Synced Vaults' is; its previewer can hold them too. The
  // website's Open in Papeliz opens them at once, on the template its address names.
  const [templateGalleryIdFromAddress, setTemplateGalleryIdFromAddress] = useState(takePapelizTemplateGalleryIdFromAddress)
  const [isTemplateGalleryPageShown, setTemplateGalleryPageShown] = useState(templateGalleryIdFromAddress !== null)
  const heldTemplateGalleryPagePreview = usePapelizTemplateGalleryPagePreviewStore((templateGalleryPagePreviewState) => templateGalleryPagePreviewState.heldTemplateGalleryPagePreview)
  const isTemplateGalleryPageOnScreen = !isSyncedVaultsPageOnScreen && (isTemplateGalleryPageShown || heldTemplateGalleryPagePreview !== null)
  // Open File's page, shown there instead once files have been opened on their own: Recent Files, and Choose File… for
  // the file window. Unlock, New Vault, Synced Vaults and Templates take its place while they show.
  const [isOpenFilePageShown, setOpenFilePageShown] = useState(startScreenEyePreview?.isPreviewOpenFilePageShown ?? false)
  const isOpenFilePageOnScreen =
    isOpenFilePageShown && !isSyncedVaultsPageOnScreen && !isTemplateGalleryPageOnScreen && newVaultFormRequest === null && endToEndVaultUnlockRequest === null
  const syncStartScreenDownloadsByVaultId = usePapelizSyncStartScreenDownloadStore((syncStartScreenDownloadState) => syncStartScreenDownloadState.syncStartScreenDownloadsByVaultId)
  // New Vault's button, where focus goes back when its form is cancelled.
  const newVaultActionButtonRef = useRef<HTMLButtonElement>(null)
  // Rename's dialog, for a browser vault, while it is open.
  const [browserVaultNameDialogRequest, setBrowserVaultNameDialogRequest] = useState<{ renamedBrowserVaultRecord: PapelizBrowserVaultRecord } | null>(null)
  // What has been typed in the delete dialog: the vault's name, or for Delete All the count.
  const [typedVaultDeleteConfirmation, setTypedVaultDeleteConfirmation] = useState(startScreenEyePreview?.previewTypedVaultDeleteConfirmation ?? '')
  // The vaults a running Delete takes, and the one it's on now (Delete All goes through them in turn). A preview shows
  // the first hidden vault being deleted.
  const [deletingPapelizVaultIds, setDeletingPapelizVaultIds] = useState<ReadonlySet<string> | null>(() => {
    const firstPreviewHiddenRecentVault = startScreenEyePreview?.isPreviewVaultFolderDeleting === true ? findPreviewHiddenRecentVaults(startScreenEyePreview)[0] : undefined
    return firstPreviewHiddenRecentVault === undefined ? null : new Set([firstPreviewHiddenRecentVault.papelizVaultId])
  })
  const [currentlyDeletingPapelizVaultId, setCurrentlyDeletingPapelizVaultId] = useState<string | null>(() =>
    startScreenEyePreview?.isPreviewVaultFolderDeleting === true ? (findPreviewHiddenRecentVaults(startScreenEyePreview)[0]?.papelizVaultId ?? null) : null,
  )
  // What the start screen is opening, which its cover names: a vault, or a single file (Open File, Recent
  // Files). Null while nothing is opening.
  const [openingStartScreenEntryKind, setOpeningStartScreenEntryKind] = useState<PapelizStartScreenOpeningEntryKind | null>(
    startScreenEyePreview?.previewOpeningStartScreenEntryKind ?? null,
  )
  const isStartScreenEntryOpening = openingStartScreenEntryKind !== null
  // The system's folder window is open (Open Vault, or New Vault's Pick Folder): the list says so, in
  // case the window opened behind this one or on another screen.
  const [isVaultFolderWindowOpen, setVaultFolderWindowOpen] = useState(startScreenEyePreview?.isPreviewVaultFolderWindowOpen ?? false)
  // Open File's window is open. The cover waits until it closes, as it does for the folder window.
  const [isSingleFileWindowOpen, setSingleFileWindowOpen] = useState(false)
  // The recent vault row a keyboard user is on: its words' tooltips show under them.
  const [keyboardFocusedVaultRowWords, setKeyboardFocusedVaultRowWords] = useState<{
    focusedPapelizVaultId: string
    vaultRowWordKinds: readonly PapelizVaultRowWordKind[]
    vaultRowWordsElement: HTMLElement
  } | null>(null)
  const hideKeyboardFocusedVaultRowWords = useCallback(() => setKeyboardFocusedVaultRowWords(null), [])
  // The start card's right-hand panel (Recent Vaults, New Vault, Synced Vaults). On a phone it sits under
  // the blue panel's buttons, so pressing one scrolls it to the top of the screen.
  const startPagePanelRef = useRef<HTMLElement>(null)
  // The recent vault whose menu is open (from a right-click or its "…" button), and where.
  const [recentVaultMenu, setRecentVaultMenu] = useState<{
    recentVault: PapelizStartScreenRecentVault
    recentVaultMenuPosition: PapelizPopoverMenuPosition
  } | null>(null)
  // A Recent Files row's menu, in the desktop app, where a file kept by its path can be shown in its folder.
  const [recentSingleFileMenu, setRecentSingleFileMenu] = useState<{
    recentSingleFile: PapelizRecentSingleFile
    recentSingleFileMenuPosition: PapelizPopoverMenuPosition
  } | null>(null)
  // Show in Explorer (Finder, or Folder on Linux) for a recent vault's folder and a recent file: the desktop app only.
  const showInFileManagerLabel = usePapelizShowInFileManagerLabel()
  // The folder window failed to open from a click of the user's own: opening a folder is off for
  // this page until Try again.
  const [isFolderChooserUnavailable, setFolderChooserUnavailable] = useState(startScreenEyePreview?.previewFolderAccessOffReason === 'chooser-unavailable')
  // The error a press that can't run here shows in the right-hand panel, in place of the panel's content, or null. A
  // preview can start with one shown. Any press that changes the panel, and Cancel, take it away.
  const [startCardPanelErrorRequest, setStartCardPanelErrorRequest] = useState<PapelizStartCardPanelErrorRequest | null>(
    startScreenEyePreview?.previewStartCardPanelErrorRequest ?? null,
  )
  // On a phone the panel sits under the sidebar's buttons, so it scrolls up to show the error.
  const showStartCardPanelError = (shownStartCardPanelErrorRequest: PapelizStartCardPanelErrorRequest) => {
    setStartCardPanelErrorRequest(shownStartCardPanelErrorRequest)
    scrollStartPagePanelIntoViewOnPhone()
  }
  const clearStartCardPanelError = () => setStartCardPanelErrorRequest(null)
  // Where Papeliz runs, for the options and download link the panel error offers.
  const startCardErrorPlatform = useMemo(
    () =>
      describePapelizStartCardErrorPlatform({
        isRunningInPapelizDesktopApp: isPapelizDesktopApp,
        isRunningInPapelizMobileApp: isPapelizMobileApp,
        startCardErrorBrowserReading: typeof navigator === 'undefined' ? undefined : navigator,
      }),
    [],
  )

  // Papeliz for Windows opens folders through its native side, whatever its web view supports.
  const detectedFolderAccessSupport = useMemo(
    () => (isPapelizDesktopApp ? { isFolderAccessOn: true, folderAccessOffReason: null } : detectPapelizFolderAccessSupport()),
    [],
  )
  // In a preview, what the browser is said to support; a closed folder window is this page's own,
  // so Try again turns it back on as it does for real.
  const detectedFolderAccessOffReason =
    startScreenEyePreview === null
      ? detectedFolderAccessSupport.folderAccessOffReason
      : startScreenEyePreview.previewFolderAccessOffReason === 'chooser-unavailable'
        ? null
        : startScreenEyePreview.previewFolderAccessOffReason
  const folderAccessOffReason: PapelizFolderAccessOffReason | null =
    detectedFolderAccessOffReason ?? (isFolderChooserUnavailable ? 'chooser-unavailable' : null)
  const folderAccessOffReasonText = folderAccessOffReason === null ? null : describePapelizFolderAccessOffReason(folderAccessOffReason)

  // Browser vaults: what the browser has, then whether it lets this page use its storage.
  const [browserVaultOffReason, setBrowserVaultOffReason] = useState<PapelizBrowserVaultOffReason | null>(() =>
    startScreenEyePreview?.previewBrowserVaultOffReason ?? detectPapelizBrowserVaultSupport().browserVaultOffReason,
  )
  useEffect(() => {
    // A preview that says the browser keeps no vault keeps saying so.
    if ((startScreenEyePreview?.previewBrowserVaultOffReason ?? null) !== null) return
    let isProbeAnswerWanted = true
    void probePapelizBrowserVaultStorage().then((probedBrowserVaultSupport) => {
      if (isProbeAnswerWanted) setBrowserVaultOffReason(probedBrowserVaultSupport.browserVaultOffReason)
    })
    return () => {
      isProbeAnswerWanted = false
    }
  }, [startScreenEyePreview])
  // Papeliz for Windows lists and makes no browser vault: every vault there is a real folder.
  const isBrowserVaultOn = !isPapelizDesktopApp && browserVaultOffReason === null
  const browserVaultOffReasonText = browserVaultOffReason === null ? null : describePapelizBrowserVaultOffReason(browserVaultOffReason)
  // New Vault: a folder, a browser vault, or a choice of the two. On the web its form keeps both places while folders
  // work; Browser Storage, where this browser keeps no vault, shows the panel error when it's chosen.
  const isFolderVaultOn = folderAccessOffReason === null
  const newVaultActionDescription = isPapelizDesktopApp
    ? 'Start in a new folder.'
    : isPapelizMobileApp
      ? 'Kept in App Storage.'
      : isFolderVaultOn || !isBrowserVaultOn
        ? 'On disk or in this browser.'
        : 'Kept in this browser.'
  // Open Vault shows on the web wherever folders can't open too, and a press says why. The Android and iOS app, where
  // folders never open, leaves it out while browser vaults work.
  const isOpenFolderVaultActionShown = !(isPapelizMobileApp && folderAccessOffReason === 'unsupported' && isBrowserVaultOn)
  // The panel error for a press that needs a folder when folders can't open here. Where browser vaults don't work
  // either, nothing can keep a vault, unless the folder window only failed to open, which trying again can fix.
  const describeFolderAccessOffPanelError = (
    offReason: PapelizFolderAccessOffReason,
    folderWindowRetry: 'reopen-folder-window' | 'turn-folder-window-back-on',
  ): PapelizStartCardPanelErrorRequest => {
    if (offReason === 'chooser-unavailable') {
      // Inside another site's page the folder window never opens, so trying again can't help.
      return { startCardErrorKind: 'folder-window-wont-open', startCardFolderWindowRetry: detectedFolderAccessOffReason === null ? folderWindowRetry : null }
    }
    if (!isBrowserVaultOn) return { startCardErrorKind: 'nowhere-to-keep-a-vault' }
    return { startCardErrorKind: offReason === 'unsupported' ? 'no-folder-access' : 'folder-saving-blocked' }
  }
  const browserVaultRecords = useMemo(
    () =>
      recentVaults.filter(
        (recentVault): recentVault is Extract<PapelizStartScreenRecentVault, { papelizRecentVaultKind: 'browser-vault-in-opfs' }> =>
          recentVault.papelizRecentVaultKind === 'browser-vault-in-opfs',
      ),
    [recentVaults],
  )

  // A preview keeps its made-up vaults: the real list is read only when live.
  const reloadRecentVaults = useCallback(() => {
    if (startScreenEyePreview !== null) return
    listPapelizRecentVaults(isBrowserVaultOn)
      .then(setRecentVaults)
      .catch(() => setRecentVaults([]))
  }, [startScreenEyePreview, isBrowserVaultOn])

  useEffect(reloadRecentVaults, [reloadRecentVaults])
  // Each time the list is read: which folders Papeliz for Windows no longer remembers. A preview's made-up folders are
  // never asked about.
  useEffect(() => {
    if (startScreenEyePreview !== null) return
    let isFolderStateReadingWanted = true
    void readPapelizRecentDesktopVaultFolderStates(recentVaults).then((readRecentDesktopVaultFolderStates) => {
      if (isFolderStateReadingWanted) setRecentDesktopVaultFolderStates(readRecentDesktopVaultFolderStates)
    })
    return () => {
      isFolderStateReadingWanted = false
    }
  }, [recentVaults, startScreenEyePreview])
  // Another tab made, renamed, hid or deleted a browser vault.
  useEffect(() => subscribeToPapelizBrowserVaultListChanges(reloadRecentVaults), [reloadRecentVaults])

  // A preview opens a row's menu at first, as a press on the row's "…" does.
  useEffect(() => {
    const previewOpenRowMenuEntryName = startScreenEyePreview?.previewOpenRowMenuEntryName ?? null
    if (previewOpenRowMenuEntryName === null) return
    const rowMoreButtonLabel = `More for ${previewOpenRowMenuEntryName}`
    const rowMoreButton = [...document.querySelectorAll<HTMLButtonElement>('button[aria-haspopup="menu"]')].find((menuButton) => menuButton.getAttribute('aria-label') === rowMoreButtonLabel)
    rowMoreButton?.click()
  }, [startScreenEyePreview])

  // A preview's question about a picked folder (Papeliz for Windows) is asked once it opens; its answer only closes it.
  useEffect(() => {
    const previewDesktopVaultFolderQuestion = startScreenEyePreview?.previewDesktopVaultFolderQuestion
    if (previewDesktopVaultFolderQuestion === 'refused-app-folder') {
      void desktopVaultFolderQuestions.askAboutRefusedAppFolder('C:\\Users\\Preview\\AppData\\Local\\Papeliz\\Vaults')
    }
    if (previewDesktopVaultFolderQuestion === 'different-folder') {
      void desktopVaultFolderQuestions.askAboutDifferentDesktopFolder({
        recentVaultDisplayName: 'Garden journal',
        recentDesktopVaultFolderPath: 'C:\\Users\\Preview\\Documents\\Papeliz\\Garden journal',
        pickedDesktopFolderName: 'Garden journal (old)',
        pickedDesktopFolderPath: 'D:\\Backups\\Garden journal (old)',
      })
    }
    // Only when a preview opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startScreenEyePreview])

  // A preview's toast shows once it opens, once per preview: React's development checks run this effect twice on the
  // same card, and the ref, which they keep, stops the second toast.
  const shownPreviewNoticeNumberRef = useRef<number | null>(null)
  useEffect(() => {
    const previewStartScreenNotice = startScreenEyePreview?.previewStartScreenNotice
    if (previewStartScreenNotice === null || previewStartScreenNotice === undefined) return
    if (shownPreviewNoticeNumberRef.current === startScreenEyePreview?.startScreenEyePreviewNumber) return
    shownPreviewNoticeNumberRef.current = startScreenEyePreview?.startScreenEyePreviewNumber ?? null
    showWorkspaceNotice(previewStartScreenNotice.previewNoticeKind, previewStartScreenNotice.previewNoticeMessage)
  }, [startScreenEyePreview, showWorkspaceNotice])

  // In a preview, anything that would touch a folder or the remembered list says so instead.
  // Show in Explorer from a Recent Vaults or Recent Files row. One that's gone says so as Open would.
  const showRecentEntryInFileManager = async (desktopEntryPath: string, shownEntryName: string, shownEntryKind: 'folder' | 'file') => {
    if (startScreenEyePreview !== null) {
      showStartScreenPreviewOnlyNotice()
      return
    }
    const desktopPathShowResult = await showPapelizDesktopPathInFileManager(desktopEntryPath, shownEntryName, shownEntryKind)
    if (desktopPathShowResult.desktopPathShowOutcome === 'shown') return
    const showInFileManagerIssueLog = startPapelizWorkspaceIssueLog('vaults')
    showInFileManagerIssueLog.addIssueStep(`Showing “${shownEntryName}” in its folder`)
    showInFileManagerIssueLog.addIssueStep('It isn’t there', 'error')
    showWorkspaceIssueNotice(
      shownEntryKind === 'folder'
        ? describePapelizVaultOpenFailedNotice(desktopPathShowResult.desktopPathShowFailureMessage)
        : describePapelizSingleFileOpenFailedNotice(desktopPathShowResult.desktopPathShowFailureMessage),
      showInFileManagerIssueLog,
    )
  }

  const showStartScreenPreviewOnlyNotice = () => {
    const previewOnlyIssueLog = startPapelizWorkspaceIssueLog('templates')
    previewOnlyIssueLog.addIssueStep('Asked for a change in a preview')
    previewOnlyIssueLog.addIssueStep('Changes are off in a preview', 'warn')
    showWorkspaceIssueNotice(describePapelizPreviewOnlyNotice(), previewOnlyIssueLog)
  }

  const recentListVaults = useMemo(
    () => recentVaults.filter((recentVault) => !isPapelizRecentVaultHidden(recentVault)),
    [recentVaults],
  )
  // Most recently hidden first.
  const hiddenRecentVaults = useMemo(
    () =>
      recentVaults
        .filter(isPapelizRecentVaultHidden)
        .sort((firstRecentVault, secondRecentVault) => (secondRecentVault.papelizVaultHiddenAt ?? 0) - (firstRecentVault.papelizVaultHiddenAt ?? 0)),
    [recentVaults],
  )
  const listedRecentVaults = isHiddenVaultListShown ? hiddenRecentVaults : recentListVaults
  // The Hidden list's eye: once there is a vault, hidden or not, and always in the Hidden list, the way back.
  const isHiddenVaultToggleShown = recentVaults.length > 0 || isHiddenVaultListShown

  // Recent Files: the .md and .txt files opened on their own, newest first, read when the screen shows.
  const [recentSingleFiles, setRecentSingleFiles] = useState<PapelizRecentSingleFile[]>(() => startScreenEyePreview?.previewRecentSingleFiles ?? [])
  useEffect(() => {
    if (startScreenEyePreview !== null) return
    let isRecentSingleFileReadingWanted = true
    void listPapelizRecentSingleFiles().then((listedRecentSingleFiles) => {
      if (isRecentSingleFileReadingWanted) setRecentSingleFiles(listedRecentSingleFiles)
    })
    return () => {
      isRecentSingleFileReadingWanted = false
    }
  }, [startScreenEyePreview])
  const shownRecentVaults = useMemo(() => {
    const lowerCaseSearchText = recentVaultSearchText.trim().toLowerCase()
    if (lowerCaseSearchText.length === 0) return listedRecentVaults
    return listedRecentVaults.filter((recentVault) => recentVault.papelizVaultDisplayName.toLowerCase().includes(lowerCaseSearchText))
  }, [recentVaultSearchText, listedRecentVaults])
  // On Recent Vaults, the hidden vaults the search finds, so a search that finds nothing there can name them.
  const hiddenRecentVaultsMatchingSearch = useMemo(() => {
    const lowerCaseSearchText = recentVaultSearchText.trim().toLowerCase()
    if (lowerCaseSearchText.length === 0 || isHiddenVaultListShown) return []
    return hiddenRecentVaults.filter((recentVault) => recentVault.papelizVaultDisplayName.toLowerCase().includes(lowerCaseSearchText))
  }, [recentVaultSearchText, isHiddenVaultListShown, hiddenRecentVaults])
  // A search that finds no vault on the list shown.
  const isRecentVaultSearchFindingNothing = recentVaultSearchText.trim().length > 0 && shownRecentVaults.length === 0
  const recentVaultSearchInputRef = useRef<HTMLInputElement>(null)
  // Clear Search: the whole list comes back, and the search box takes the focus, except on a touch screen, where that
  // would open the keyboard.
  const clearRecentVaultSearch = () => {
    setRecentVaultSearchText('')
    if (window.matchMedia('(pointer: fine)').matches) recentVaultSearchInputRef.current?.focus()
  }

  // A folder action that can't run here shows its panel error: why, and how to fix it. After a folder window that
  // wouldn't open, Try Again turns opening folders back on and, for Open Vault, opens the folder window again at once.
  // New Vault's form and a template's are back, for Browse… again.
  const showFolderAccessOffPanelError = (offReason: PapelizFolderAccessOffReason, isNewVault: boolean) =>
    showStartCardPanelError(describeFolderAccessOffPanelError(offReason, isNewVault ? 'turn-folder-window-back-on' : 'reopen-folder-window'))

  // The panel error's action, from its own click, so a folder window it opens has the click it needs. The panel's own
  // content comes back first. In a preview a folder is never picked: Try Again only turns opening folders back on, and
  // Open Vault says it's a preview.
  const runStartCardErrorAction = (startCardErrorAction: PapelizStartCardErrorAction, shownStartCardPanelErrorRequest: PapelizStartCardPanelErrorRequest) => {
    clearStartCardPanelError()
    switch (startCardErrorAction) {
      case 'new-vault':
        startNewVault()
        return
      case 'try-again':
        if (shownStartCardPanelErrorRequest.startCardErrorKind === 'folder-window-wont-open') {
          setFolderChooserUnavailable(false)
          if (startScreenEyePreview === null && shownStartCardPanelErrorRequest.startCardFolderWindowRetry === 'reopen-folder-window') void pickAndOpenFolderVault(false)
          return
        }
        // Permission Refused: the folder window again, to pick the folder and allow editing this time.
        void openFolderVault(false)
        return
      case 'open-vault':
        void openFolderVault(false)
        return
      // New Vault's form comes back on Folder Storage, which Browser Storage never took.
      case 'use-folder-storage':
        return
      case 'try-sample':
        void openSampleVault()
        return
    }
  }

  // Opens a vault: a picked or remembered folder, or a browser vault. A new vault with no notes yet
  // starts its first note right away, named and ready to write in.
  // An End-to-end vault shows Unlock, saying how it was found.
  const finishOpeningVault = async (
    openVaultResult: PapelizExistingVaultOpenResult,
    isNewVault: boolean,
    endToEndVaultUnlockReason: PapelizEndToEndVaultUnlockReason = 'opened-from-recent-vaults',
    // The Recent Vaults row's name, for a folder that's gone; null when a folder was just picked.
    openedRecentVaultDisplayName: string | null = null,
  ) => {
    // Closing the folder window and a browser refusing to let Papeliz edit the picked folder (the user
    // turned its question down, or it doesn't ask at all) look the same.
    if (openVaultResult.openVaultOutcome === 'cancelled') {
      const noFolderIssueLog = startPapelizWorkspaceIssueLog('vaults')
      noFolderIssueLog.addIssueStep('Asked to open a folder')
      noFolderIssueLog.addIssueStep('No folder was picked', 'warn')
      showWorkspaceIssueNotice(describePapelizNoFolderOpenedNotice(), noFolderIssueLog)
      return
    }
    if (openVaultResult.openVaultOutcome === 'chooser-unavailable') {
      setFolderChooserUnavailable(true)
      showFolderAccessOffPanelError('chooser-unavailable', isNewVault)
      return
    }
    if (openVaultResult.openVaultOutcome === 'failed') {
      // A folder the browser wasn't allowed to change, or one gone from its place: the panel error says how to fix it.
      if (openVaultResult.openVaultFailureCode === 'Permission Not Given') {
        showStartCardPanelError({ startCardErrorKind: 'permission-refused' })
        return
      }
      if (openVaultResult.openVaultFailureCode === 'Folder Not Found') {
        showStartCardPanelError({ startCardErrorKind: 'folder-not-found', missingVaultFolderName: openedRecentVaultDisplayName })
        return
      }
      const vaultOpenIssueLog = startPapelizWorkspaceIssueLog('vaults')
      vaultOpenIssueLog.addIssueStep('Opening the vault')
      vaultOpenIssueLog.addIssueStep('It didn’t open', 'error')
      showWorkspaceIssueNotice(describePapelizVaultOpenFailedNotice(openVaultResult.openVaultFailureMessage), vaultOpenIssueLog)
      return
    }
    if (openVaultResult.openVaultOutcome === 'needs-unlock') {
      await startEndToEndVaultUnlock(openVaultResult.papelizLockedEndToEndVault, endToEndVaultUnlockReason)
      return
    }
    await openVaultInWorkspace(openVaultResult.papelizOpenVault, {
      firstVaultNoteRelativePathToOpen: null,
      firstNoteViewMode: 'md-view',
      expandAllTopLevelFolders: false,
    })
    if (!isNewVault) return
    const workspaceState = usePapelizWorkspaceStore.getState()
    if (workspaceState.vaultTreeEntries.some((vaultTreeEntry) => vaultTreeEntry.vaultEntryKind === 'note')) {
      const openedAsItIsIssueLog = startPapelizWorkspaceIssueLog('vaults')
      const foundNoteCount = workspaceState.vaultTreeEntries.filter((vaultTreeEntry) => vaultTreeEntry.vaultEntryKind === 'note').length
      openedAsItIsIssueLog.addIssueStep(`Opening “${openVaultResult.papelizOpenVault.papelizVaultDisplayName}”`)
      openedAsItIsIssueLog.addIssueStep(`Found ${foundNoteCount.toLocaleString('en-US')} ${foundNoteCount === 1 ? 'note' : 'notes'}`)
      openedAsItIsIssueLog.addIssueStep('Opened without changing any file')
      workspaceState.showWorkspaceIssueNotice(describePapelizVaultOpenedAsItIsNotice(openVaultResult.papelizOpenVault.papelizVaultDisplayName), openedAsItIsIssueLog)
    } else {
      await workspaceState.createVaultNoteInFolder('')
    }
  }

  // An End-to-end vault found: a key this device remembers opens it at once (except after Lock Now,
  // which asks again); otherwise Unlock shows in the start card. A vault whose change of kind stopped part-way opens only
  // once Unlock has carried the change on, with its progress, even with the remembered key: opened as it is, half its
  // notes would be hidden, and another tab's change of it would get past the change's lock.
  const startEndToEndVaultUnlock = async (
    papelizLockedEndToEndVault: PapelizLockedEndToEndVault,
    endToEndVaultUnlockReason: PapelizEndToEndVaultUnlockReason,
    lockedRecentVault = recentVaults.find((recentVault) => recentVault.papelizVaultId === papelizLockedEndToEndVault.papelizVaultId),
  ) => {
    let endToEndVaultUnlockNoticeLine: string | null = null
    let rememberedKeyUnlockedOpenVault: PapelizUnlockedEndToEndOpenVault | null = null
    if (endToEndVaultUnlockReason !== 'locked-now') {
      const rememberedKeyUnlockResult = await unlockPapelizEndToEndVaultWithRememberedKey(papelizLockedEndToEndVault)
      if (rememberedKeyUnlockResult.endToEndVaultUnlockOutcome === 'unlocked') {
        if (rememberedKeyUnlockResult.papelizOpenVault.papelizVaultAdapter.unfinishedVaultEncryptionKindChange === null) {
          await openUnlockedEndToEndVault(rememberedKeyUnlockResult.papelizOpenVault)
          return
        }
        rememberedKeyUnlockedOpenVault = rememberedKeyUnlockResult.papelizOpenVault
      }
      if (rememberedKeyUnlockResult.endToEndVaultUnlockOutcome === 'failed') {
        endToEndVaultUnlockNoticeLine = describePapelizVaultEncryptionFailureMessage(
          `“${papelizLockedEndToEndVault.papelizVaultDisplayName}” didn’t open without its passphrase`,
          rememberedKeyUnlockResult.vaultEncryptionFailureCode,
        )
        reloadRecentVaults()
      }
    }
    clearStartCardPanelError()
    closeSyncedVaultsPage()
    closeTemplateGalleryPage()
    setNewVaultFormRequest(null)
    setEndToEndVaultUnlockRequest({
      papelizLockedEndToEndVault,
      endToEndVaultPlaceLine: describeEndToEndVaultPlace(lockedRecentVault, papelizLockedEndToEndVault),
      endToEndVaultUnlockReason,
      endToEndVaultUnlockNoticeLine,
      rememberedKeyUnlockedOpenVault,
    })
    scrollStartPagePanelIntoViewOnPhone()
  }

  // Unlocked: the vault opens, and its row says whether it's remembered now.
  const openUnlockedEndToEndVault = async (unlockedOpenVault: PapelizOpenVault) => {
    setEndToEndVaultUnlockRequest(null)
    reloadRecentVaults()
    await openVaultInWorkspace(unlockedOpenVault, { firstVaultNoteRelativePathToOpen: null, firstNoteViewMode: 'md-view', expandAllTopLevelFolders: false })
  }

  const cancelEndToEndVaultUnlock = () => setEndToEndVaultUnlockRequest(null)
  // In a preview, Unlock starts in its held look and only says it's a preview.
  const previewEndToEndVaultUnlockPanel = startScreenEyePreview?.previewEndToEndVaultUnlock?.previewEndToEndVaultUnlockPanel
  // And New Vault's form starts in its own, Sign In saying it's a preview.
  const previewNewVaultForm = startScreenEyePreview?.previewNewVaultForm ?? null

  // Lock Now just locked a vault: its Unlock shows, saying so. The vault is found again from its row.
  useEffect(() => {
    if (startScreenEyePreview !== null) return
    const lockedEndToEndVaultForUnlock = usePapelizWorkspaceStore.getState().takeLockedEndToEndVaultForUnlock()
    if (lockedEndToEndVaultForUnlock === null) return
    void (async () => {
      const lockedRecentVault = (await listPapelizRecentVaults(isBrowserVaultOn).catch(() => [])).find(
        (recentVault) => recentVault.papelizVaultId === lockedEndToEndVaultForUnlock.papelizVaultId,
      )
      if (lockedRecentVault === undefined) return
      const lockedVaultOpenResult = await reopenPapelizRecentVault(lockedRecentVault)
      if (lockedVaultOpenResult.openVaultOutcome === 'needs-unlock') await startEndToEndVaultUnlock(lockedVaultOpenResult.papelizLockedEndToEndVault, 'locked-now', lockedRecentVault)
    })()
    // Once, as the start screen appears after Lock Now.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Synced Vaults, at the panel's foot, only in a build with Sync's engine switched on (and in
  // development builds on the fake engine). It needs somewhere to put a vault.
  const isSyncedVaultsActionShown = useMemo(() => isPapelizSyncEngineInThisBuild || readPapelizSyncDevFakeEngineScenarioText() !== null, [])
  // Its row shows too while the previewer holds the Synced Vaults page in one of its states, lit beside the page it
  // opens. The previewer is in development builds only, so a released build's row still follows Sync's build switch.
  const isSyncedVaultsRowShown = isSyncedVaultsActionShown || (import.meta.env.DEV && heldSyncedVaultsPagePreview !== null)

  // A device signed in to Sync before (or the dev fake engine) loads the engine now, for the recent
  // vaults' "Sync" badge and the downloads left unfinished below.
  const loadPapelizSyncEngine = usePapelizSyncEngineStore((syncEngineState) => syncEngineState.loadPapelizSyncEngine)
  const isPapelizSyncExpectedOnThisDevice = useMemo(() => isPapelizSyncUsedOnThisDevice() || readPapelizSyncDevFakeEngineScenarioText() !== null, [])
  useEffect(() => {
    if (!isSyncedVaultsActionShown || startScreenEyePreview !== null) return
    if (isPapelizSyncExpectedOnThisDevice) void loadPapelizSyncEngine()
  }, [isSyncedVaultsActionShown, startScreenEyePreview, isPapelizSyncExpectedOnThisDevice, loadPapelizSyncEngine])

  // Once the engine has loaded: which recent vaults sync ("Sync" on their row, while signed in; "Sync
  // closed" while signed in to a closed account; "Local" otherwise), and the first downloads closing the
  // tab left unfinished, picked up once the list is read. A build without Sync shows neither badge.
  const syncEngineReading = usePapelizSyncEngineSnapshot()
  const loadedSyncEngine = syncEngineReading?.papelizSyncEngine ?? null
  const syncEngineSnapshot = syncEngineReading?.syncEngineSnapshot ?? null
  const recentVaultSyncBadges = useMemo(
    () =>
      startScreenEyePreview?.previewRecentVaultSyncBadges ??
      (isSyncedVaultsActionShown ? readPapelizRecentVaultSyncBadges({ isPapelizSyncExpectedOnThisDevice, syncEngineSnapshot }) : null),
    [startScreenEyePreview, isSyncedVaultsActionShown, isPapelizSyncExpectedOnThisDevice, syncEngineSnapshot],
  )
  const unfinishedSyncDownloadVaultIdsText =
    syncEngineSnapshot?.syncLinkedLocalVaults
      .filter((syncLinkedLocalVault) => syncLinkedLocalVault.isFirstDownloadUnfinished)
      .map((syncLinkedLocalVault) => syncLinkedLocalVault.papelizVaultId)
      .join('\n') ?? ''
  useEffect(() => {
    if (loadedSyncEngine === null || startScreenEyePreview !== null || unfinishedSyncDownloadVaultIdsText === '') return
    void resumePapelizSyncStartScreenDownloads(loadedSyncEngine, recentVaults)
  }, [loadedSyncEngine, startScreenEyePreview, unfinishedSyncDownloadVaultIdsText, recentVaults])
  // Every vault this device holds, hidden ones too: the Synced Vaults page calls a synced vault copied into
  // one of them on this device.
  const recentVaultIds = useMemo(() => new Set(recentVaults.map((recentVault) => recentVault.papelizVaultId)), [recentVaults])

  // On a phone the right-hand panel sits under the blue panel's buttons: the page one of them chose
  // scrolls up to open at its top.
  const scrollStartPagePanelIntoViewOnPhone = () => {
    if (window.matchMedia('(min-width: 768px)').matches) return
    requestAnimationFrame(() => startPagePanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
  }

  // Synced Vaults: only its page in the start card. Nothing of Sync loads or signs in until its
  // Fetch button is pressed. It needs somewhere to put a vault: where nothing can keep one here, the panel error says
  // why.
  const openSyncedVaultsPage = () => {
    if (!isFolderVaultOn && !isBrowserVaultOn && folderAccessOffReason !== null) {
      showFolderAccessOffPanelError(folderAccessOffReason, true)
      return
    }
    clearStartCardPanelError()
    if (startScreenEyePreview !== null) {
      showStartScreenPreviewOnlyNotice()
      return
    }
    setNewVaultFormRequest(null)
    setEndToEndVaultUnlockRequest(null)
    closeTemplateGalleryPage()
    setOpenFilePageShown(false)
    setRecentVaultDeleteRequest(null)
    setSyncedVaultsPageShown(true)
    scrollStartPagePanelIntoViewOnPhone()
  }

  const closeSyncedVaultsPage = () => {
    setSyncedVaultsPageShown(false)
    returnPapelizSyncSyncedVaultsPageToLive()
  }

  // Templates: its pages in the start card. The gallery's list is read only once it's pressed.
  const openTemplateGalleryPage = () => {
    clearStartCardPanelError()
    if (startScreenEyePreview !== null) {
      showStartScreenPreviewOnlyNotice()
      return
    }
    closeSyncedVaultsPage()
    setNewVaultFormRequest(null)
    setEndToEndVaultUnlockRequest(null)
    setOpenFilePageShown(false)
    setRecentVaultDeleteRequest(null)
    setTemplateGalleryPageShown(true)
    scrollStartPagePanelIntoViewOnPhone()
  }

  const closeTemplateGalleryPage = () => {
    setTemplateGalleryIdFromAddress(null)
    setTemplateGalleryPageShown(false)
    returnPapelizTemplateGalleryPageToLive()
  }

  // A vault made from a template opens on the template's first note, in MD View.
  const openTemplateVault = async (templateVault: PapelizOpenVault, templateFirstNotePath: string) => {
    await openVaultInWorkspace(templateVault, {
      firstVaultNoteRelativePathToOpen: templateFirstNotePath,
      firstNoteViewMode: 'md-view',
      expandAllTopLevelFolders: false,
    })
  }

  // Recent Vaults in the start card, from its button or the logo: Synced Vaults, Templates, New Vault's
  // form and the Hidden list give way to it. Its button stays lit in the Hidden list too, which its eye
  // opens.
  const isRecentVaultsPanelOnScreen =
    !isSyncedVaultsPageOnScreen && !isTemplateGalleryPageOnScreen && newVaultFormRequest === null && endToEndVaultUnlockRequest === null && !isOpenFilePageOnScreen
  const showRecentVaults = () => {
    clearStartCardPanelError()
    closeSyncedVaultsPage()
    closeTemplateGalleryPage()
    setNewVaultFormRequest(null)
    setEndToEndVaultUnlockRequest(null)
    setOpenFilePageShown(false)
    setRecentVaultDeleteRequest(null)
    if (isHiddenVaultListShown) {
      setHiddenVaultListShown(false)
      setRecentVaultSearchText('')
    }
  }

  // A synced vault already on this device, pressed on the Synced Vaults page, opens as its Recent
  // Vaults row does.
  const openVaultOnThisDeviceFromSyncedVaults = (papelizVaultId: string) => {
    if (heldSyncedVaultsPagePreview !== null) {
      showStartScreenPreviewOnlyNotice()
      return
    }
    const recentVaultToOpen = recentVaults.find((recentVault) => recentVault.papelizVaultId === papelizVaultId)
    if (recentVaultToOpen !== undefined && !isStartScreenEntryOpening) void reopenRecentVault(recentVaultToOpen)
  }

  // New Vault: its form in the start card (the vault's name, and where to keep it). Where nothing can keep a vault,
  // the panel error says why in the panel showing, which stays.
  // Open File from the sidebar: with files opened before, its page; with none yet, the file window at once, from the
  // click, as before.
  const showOpenFilePage = () => {
    if (recentSingleFiles.length === 0) {
      void openSingleFile()
      return
    }
    clearStartCardPanelError()
    closeSyncedVaultsPage()
    closeTemplateGalleryPage()
    setNewVaultFormRequest(null)
    setEndToEndVaultUnlockRequest(null)
    setRecentVaultDeleteRequest(null)
    setOpenFilePageShown(true)
    scrollStartPagePanelIntoViewOnPhone()
  }
  const startNewVault = () => {
    if (!isBrowserVaultOn && folderAccessOffReason !== null) {
      showFolderAccessOffPanelError(folderAccessOffReason, true)
      return
    }
    clearStartCardPanelError()
    closeSyncedVaultsPage()
    closeTemplateGalleryPage()
    setOpenFilePageShown(false)
    setRecentVaultDeleteRequest(null)
    scrollStartPagePanelIntoViewOnPhone()
    setEndToEndVaultUnlockRequest(null)
    if (newVaultFormRequest !== null) return
    setNewVaultCreateFailureMessage(null)
    setNewVaultFormRequest({})
  }

  // New Vault's form cancelled: Recent Vaults again, and focus back on New Vault.
  const cancelNewVault = () => {
    setNewVaultFormRequest(null)
    setNewVaultCreateFailureMessage(null)
    newVaultActionButtonRef.current?.focus()
  }

  // The switcher's request, done: New Vault's form already shows; Unlock starts here, once.
  useEffect(() => {
    clearPapelizStartScreenArrivalRequest()
    if (startScreenArrivalRequest?.startScreenArrivalKind !== 'end-to-end-vault-unlock' || isArrivalUnlockStartedRef.current) return
    isArrivalUnlockStartedRef.current = true
    void startEndToEndVaultUnlock(
      startScreenArrivalRequest.papelizLockedEndToEndVault,
      startScreenArrivalRequest.endToEndVaultUnlockReason,
      startScreenArrivalRequest.lockedRecentVault,
    )
    // Once, as the start screen appears.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // New Vault's Browse…: the folder window picks where the vault's folder is made. Must run from a
  // click. Null when nothing was picked; a folder window that can't open, or a folder the browser won't
  // share, says so as Open Vault does.
  const pickNewVaultParentFolderFromForm = async (): Promise<PapelizNewVaultParentFolder | null> => {
    if (startScreenEyePreview !== null) {
      showStartScreenPreviewOnlyNotice()
      return null
    }
    setVaultFolderWindowOpen(true)
    let newVaultParentFolderPickResult: Awaited<ReturnType<typeof pickPapelizNewVaultParentFolder>>
    try {
      newVaultParentFolderPickResult = await pickPapelizNewVaultParentFolder(desktopVaultFolderQuestions)
    } finally {
      setVaultFolderWindowOpen(false)
    }
    if ('newVaultParentFolderPickOutcome' in newVaultParentFolderPickResult) {
      setNewVaultCreateFailureMessage(null)
      return newVaultParentFolderPickResult.pickedNewVaultParentFolder
    }
    if (newVaultParentFolderPickResult.openVaultOutcome === 'failed') setNewVaultCreateFailureMessage(newVaultParentFolderPickResult.openVaultFailureMessage)
    if (newVaultParentFolderPickResult.openVaultOutcome === 'chooser-unavailable') {
      setFolderChooserUnavailable(true)
      showFolderAccessOffPanelError('chooser-unavailable', true)
    }
    return null
  }

  // New Vault's form confirmed. Runs from its click: the folder window and Firefox's question about
  // keeping storage need one. The form stays while the vault is made, and says under Location why it
  // couldn't be. End-to-end makes the new, empty vault End-to-end, and it opens unlocked for this
  // session. With "Sync This Vault" on, Sync is turned on for the vault once it opens.
  const finishNewVault = async (
    typedNewVaultName: string,
    chosenNewVaultPlace: PapelizNewVaultPlace,
    { newVaultParentFolder, newVaultFolderName, newVaultEncryptionChoice, newVaultSyncVaultEncryptionChoice }: PapelizNewVaultConfirmDetails,
  ) => {
    if (startScreenEyePreview !== null) {
      showStartScreenPreviewOnlyNotice()
      return
    }
    setNewVaultCreateFailureMessage(null)
    const openNewVaultInWorkspace = async (madeVaultOpenResult: PapelizOpenVaultResult) => {
      const newVaultOpenResult = await makeNewVaultEndToEndWhenChosen(madeVaultOpenResult)
      if (newVaultOpenResult.openVaultOutcome === 'failed') {
        setNewVaultCreateFailureMessage(newVaultOpenResult.openVaultFailureMessage)
        return
      }
      if (newVaultOpenResult.openVaultOutcome === 'opened' && newVaultSyncVaultEncryptionChoice !== null) {
        waitToTurnPapelizSyncOnForNewVault(newVaultOpenResult.papelizOpenVault.papelizVaultId, newVaultSyncVaultEncryptionChoice)
      }
      if (newVaultOpenResult.openVaultOutcome === 'opened') setNewVaultFormRequest(null)
      await finishOpeningVault(newVaultOpenResult, true)
    }
    // The vault is made Standard and empty first, then End-to-end, which gives it back unlocked.
    const makeNewVaultEndToEndWhenChosen = async (madeVaultOpenResult: PapelizOpenVaultResult): Promise<PapelizOpenVaultResult> => {
      if (madeVaultOpenResult.openVaultOutcome !== 'opened' || newVaultEncryptionChoice.newVaultEncryptionKind !== 'end-to-end') return madeVaultOpenResult
      const endToEndVaultMakeResult = await makePapelizEndToEndVault({
        newVaultOpenVault: madeVaultOpenResult.papelizOpenVault,
        vaultPassphrase: newVaultEncryptionChoice.newEndToEndVaultPassphrase,
      })
      if (endToEndVaultMakeResult.endToEndVaultUnlockOutcome === 'unlocked') return { openVaultOutcome: 'opened', papelizOpenVault: endToEndVaultMakeResult.papelizOpenVault }
      madeVaultOpenResult.papelizOpenVault.papelizVaultAdapter.closeVaultAdapter?.()
      reloadRecentVaults()
      return {
        openVaultOutcome: 'failed',
        openVaultFailureMessage:
          endToEndVaultMakeResult.endToEndVaultUnlockOutcome === 'failed'
            ? describePapelizVaultEncryptionFailureMessage(`Couldn’t encrypt “${typedNewVaultName}”`, endToEndVaultMakeResult.vaultEncryptionFailureCode)
            : `Couldn’t encrypt “${typedNewVaultName}”.`,
      }
    }
    // Papeliz for Windows makes every new vault a folder. No folder picked yet: the folder window asks
    // now, from Create Vault's click.
    if (chosenNewVaultPlace === 'folder-on-disk' || isPapelizDesktopApp) {
      const pickedNewVaultParentFolder = newVaultParentFolder ?? (await pickNewVaultParentFolderFromForm())
      if (pickedNewVaultParentFolder === null) return
      setOpeningStartScreenEntryKind('vault')
      try {
        await openNewVaultInWorkspace(await makeAndOpenNewPapelizFolderVault(pickedNewVaultParentFolder, newVaultFolderName ?? typedNewVaultName, typedNewVaultName))
      } finally {
        setOpeningStartScreenEntryKind(null)
      }
      return
    }
    askBrowserToKeepStorage()
    setOpeningStartScreenEntryKind('vault')
    try {
      const createdBrowserVaultRecord = await createPapelizBrowserVault(typedNewVaultName)
      await openNewVaultInWorkspace(await openPapelizBrowserVault(createdBrowserVaultRecord))
    } catch (browserVaultCreateError) {
      setNewVaultCreateFailureMessage(
        describePapelizFailureMessage(`Couldn’t make “${typedNewVaultName}”`, browserVaultCreateError, { failedEntryName: typedNewVaultName, failedEntryKind: 'vault' }),
      )
      reloadRecentVaults()
    } finally {
      setOpeningStartScreenEntryKind(null)
    }
  }

  // New Vault's Open It: its folder name is already a Papeliz vault in the place picked, so that vault
  // opens instead, as Open Vault opens one. Runs from its click, which a browser may need to ask for
  // permission again.
  const openExistingFolderVaultFromNewVault = async (newVaultParentFolder: PapelizNewVaultParentFolder, existingVaultFolderName: string) => {
    if (startScreenEyePreview !== null) {
      showStartScreenPreviewOnlyNotice()
      return
    }
    setOpeningStartScreenEntryKind('vault')
    try {
      const existingVaultOpenResult = await openPapelizExistingFolderVaultInNewVaultPlace(newVaultParentFolder, existingVaultFolderName)
      if (existingVaultOpenResult.openVaultOutcome === 'opened') setNewVaultFormRequest(null)
      await finishOpeningVault(existingVaultOpenResult, false, 'found-by-open-vault')
    } finally {
      setOpeningStartScreenEntryKind(null)
    }
  }

  // Download backup for a browser vault in the list. Runs from its click: Chrome and Edge ask where.
  const downloadRecentBrowserVaultBackup = async (browserVaultRecord: PapelizBrowserVaultRecord) => {
    if (startScreenEyePreview !== null) {
      showStartScreenPreviewOnlyNotice()
      return
    }
    const backupIssueLog = startPapelizWorkspaceIssueLog('backup')
    backupIssueLog.addIssueStep(`Packing “${browserVaultRecord.papelizVaultDisplayName}”`)
    const browserVaultBackupDownloadResult = await downloadPapelizBrowserVaultBackupFromClick(browserVaultRecord)
    if (browserVaultBackupDownloadResult.browserVaultBackupDownloadOutcome === 'downloaded') {
      backupIssueLog.addIssueStep(`Saved “${browserVaultBackupDownloadResult.browserVaultBackupFileName}”`)
      showWorkspaceIssueNotice(describePapelizBackupSavedNotice(browserVaultBackupDownloadResult.browserVaultBackupFileName, browserVaultRecord.papelizVaultDisplayName), backupIssueLog)
    } else if (browserVaultBackupDownloadResult.browserVaultBackupDownloadOutcome === 'failed') {
      backupIssueLog.addIssueStep('The backup failed', 'error')
      showWorkspaceIssueNotice(describePapelizBackupFailedNotice(browserVaultBackupDownloadResult.browserVaultBackupFailureMessage), backupIssueLog)
    }
  }

  const openFolderVault = async (isNewVault: boolean) => {
    if (folderAccessOffReason !== null) {
      showFolderAccessOffPanelError(folderAccessOffReason, isNewVault)
      return
    }
    clearStartCardPanelError()
    if (startScreenEyePreview !== null) {
      showStartScreenPreviewOnlyNotice()
      return
    }
    await pickAndOpenFolderVault(isNewVault)
  }

  // Shows the folder window and opens the folder picked. Must run from a click.
  const pickAndOpenFolderVault = async (isNewVault: boolean) => {
    setOpeningStartScreenEntryKind('vault')
    setVaultFolderWindowOpen(true)
    try {
      let pickedVaultFolderOpenResult: PapelizExistingVaultOpenResult
      try {
        pickedVaultFolderOpenResult = await pickAndOpenPapelizVaultFolder(desktopVaultFolderQuestions)
      } finally {
        setVaultFolderWindowOpen(false)
      }
      await finishOpeningVault(pickedVaultFolderOpenResult, isNewVault, 'found-by-open-vault')
    } finally {
      setOpeningStartScreenEntryKind(null)
    }
  }

  // A file picked in Open File or reopened from Recent Files. One inside a vault you have opens in that vault,
  // ready to edit; otherwise, or when its vault doesn't open now, it opens on its own, read only. Closing the
  // file window says nothing.
  const openPickedSingleFile = async (singleFilePickResult: PapelizSingleFilePickResult) => {
    if (!('singleFilePickOutcome' in singleFilePickResult)) {
      if (singleFilePickResult.openVaultOutcome === 'cancelled') return
      const singleFileOpenIssueLog = startPapelizWorkspaceIssueLog('vaults')
      singleFileOpenIssueLog.addIssueStep('Opening a file')
      singleFileOpenIssueLog.addIssueStep('It didn’t open', 'error')
      showWorkspaceIssueNotice(
        describePapelizSingleFileOpenFailedNotice(
          singleFilePickResult.openVaultOutcome === 'failed' ? singleFilePickResult.openVaultFailureMessage : 'The file window couldn’t open. Try again.',
        ),
        singleFileOpenIssueLog,
      )
      return
    }
    const { pickedSingleFile } = singleFilePickResult
    setRecentSingleFiles(await listPapelizRecentSingleFiles())
    const recentVaultHoldingSingleFile = await findPapelizRecentVaultHoldingSingleFile(pickedSingleFile)
    if (recentVaultHoldingSingleFile !== null) {
      const holdingVaultOpenResult = await reopenPapelizRecentVault(recentVaultHoldingSingleFile.recentVault)
      if (holdingVaultOpenResult.openVaultOutcome === 'opened') {
        await openVaultInWorkspace(holdingVaultOpenResult.papelizOpenVault, {
          firstVaultNoteRelativePathToOpen: recentVaultHoldingSingleFile.vaultEntryRelativePath,
          firstNoteViewMode: 'md-view',
          expandAllTopLevelFolders: false,
        })
        return
      }
      if (holdingVaultOpenResult.openVaultOutcome === 'needs-unlock') {
        await finishOpeningVault(holdingVaultOpenResult, false)
        return
      }
    }
    const { papelizOpenVault, singleFileVaultNoteRelativePath } = openPapelizSingleFileReadOnly(pickedSingleFile)
    await openVaultInWorkspace(papelizOpenVault, { firstVaultNoteRelativePathToOpen: singleFileVaultNoteRelativePath, firstNoteViewMode: 'md-view', expandAllTopLevelFolders: false })
  }

  // Papeliz for Windows: a window opened for a file (Open with) opens it as it appears, as Open File would,
  // under the same cover.
  useEffect(() => {
    if (startScreenEyePreview !== null) return
    void takePapelizDesktopWindowOpenedSingleFile().then(async (windowOpenedSingleFilePickResult) => {
      if (windowOpenedSingleFilePickResult === null) return
      setOpeningStartScreenEntryKind('single-file')
      try {
        await openPickedSingleFile(windowOpenedSingleFilePickResult)
      } finally {
        setOpeningStartScreenEntryKind(null)
      }
    })
    // Once, as the window's start screen appears.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Open File: one .md, .markdown or .txt file. Must run from a click.
  const openSingleFile = async () => {
    clearStartCardPanelError()
    if (startScreenEyePreview !== null) {
      showStartScreenPreviewOnlyNotice()
      return
    }
    setOpeningStartScreenEntryKind('single-file')
    setSingleFileWindowOpen(true)
    try {
      let singleFilePickResult: PapelizSingleFilePickResult
      try {
        singleFilePickResult = await pickPapelizSingleFile()
      } finally {
        setSingleFileWindowOpen(false)
      }
      await openPickedSingleFile(singleFilePickResult)
    } finally {
      setOpeningStartScreenEntryKind(null)
    }
  }

  // A Recent Files row. A browser may ask to read the file again, so it runs from the click.
  const reopenRecentSingleFile = async (recentSingleFile: PapelizRecentSingleFile) => {
    setOpeningStartScreenEntryKind('single-file')
    try {
      await openPickedSingleFile(await reopenPapelizRecentSingleFile(recentSingleFile))
    } finally {
      setOpeningStartScreenEntryKind(null)
    }
  }

  const reopenRecentVault = async (recentVault: PapelizStartScreenRecentVault) => {
    if (startScreenEyePreview !== null) {
      showStartScreenPreviewOnlyNotice()
      return
    }
    if (recentVault.papelizRecentVaultKind === 'browser-vault-in-opfs') askBrowserToKeepStorage()
    const recentDesktopVaultFolderState = recentDesktopVaultFolderStates.get(recentVault.papelizVaultId)
    // Papeliz for Windows: a folder inside Papeliz's own folders can never open, so the question shows at
    // once, and Choose Another Folder opens the folder window as Open Vault does.
    if (recentDesktopVaultFolderState === 'inside-papeliz-app-folders' && isPapelizRecentDesktopFolderVault(recentVault)) {
      if (await desktopVaultFolderQuestions.askAboutRefusedAppFolder(recentVault.desktopVaultFolderPath)) await pickAndOpenFolderVault(false)
      return
    }
    setOpeningStartScreenEntryKind('vault')
    try {
      // A folder it no longer remembers (Needs Access): its folder window opens there, to pick it again. Closing it says
      // nothing.
      if (recentDesktopVaultFolderState === 'not-remembered' && isPapelizRecentDesktopFolderVault(recentVault)) {
        setVaultFolderWindowOpen(true)
        let chooseAgainResult: Awaited<ReturnType<typeof chooseRecentDesktopVaultFolderAgain>>
        try {
          chooseAgainResult = await chooseRecentDesktopVaultFolderAgain(recentVault, desktopVaultFolderQuestions)
        } finally {
          setVaultFolderWindowOpen(false)
        }
        if (chooseAgainResult !== null) await finishOpeningVault(chooseAgainResult, false, 'opened-from-recent-vaults', recentVault.papelizVaultDisplayName)
        reloadRecentVaults()
        return
      }
      await finishOpeningVault(await reopenPapelizRecentVault(recentVault), false, 'opened-from-recent-vaults', recentVault.papelizVaultDisplayName)
    } finally {
      setOpeningStartScreenEntryKind(null)
    }
  }

  // Reload: the list is read again while the button shows blue with its icon turning and a thin bar slides along the
  // top of the list. The rows stay as they are, readable and pressable. Pressing it again during a reload does nothing.
  const reloadRecentVaultList = () => {
    if (isRecentVaultListReloading) return
    setRecentVaultListReloading(true)
    const reloadStartedAt = Date.now()
    if (startScreenEyePreview !== null) {
      setTimeout(() => setRecentVaultListReloading(false), papelizRecentVaultListReloadMinimumMilliseconds)
      return
    }
    void listPapelizRecentVaults(isBrowserVaultOn)
      .then(setRecentVaults)
      .catch(() => setRecentVaults([]))
      .finally(() => {
        setTimeout(() => setRecentVaultListReloading(false), Math.max(0, papelizRecentVaultListReloadMinimumMilliseconds - (Date.now() - reloadStartedAt)))
      })
  }

  // Hides a vault into the Hidden list or restores it; the folder and its notes stay on the disk.
  const setRecentVaultHidden = (recentVault: PapelizStartScreenRecentVault, isVaultHidden: boolean) => {
    if (startScreenEyePreview !== null) {
      showStartScreenPreviewOnlyNotice()
      return
    }
    void setPapelizRecentVaultHidden(recentVault, isVaultHidden).finally(reloadRecentVaults)
  }

  // Runs straight from the dialog's click, so the browser can ask for permission to change a folder.
  // Delete All goes through the vaults in turn; one that can't be deleted now stays in the list.
  const deleteHiddenRecentVaults = async (confirmedRecentVaultDeleteRequest: PapelizRecentVaultDeleteRequest) => {
    const recentVaultsToDelete =
      confirmedRecentVaultDeleteRequest.recentVaultDeleteScope === 'one-vault'
        ? [confirmedRecentVaultDeleteRequest.recentVault]
        : confirmedRecentVaultDeleteRequest.recentVaults
    setRecentVaultDeleteRequest(null)
    if (startScreenEyePreview !== null) {
      showStartScreenPreviewOnlyNotice()
      return
    }
    setDeletingPapelizVaultIds(new Set(recentVaultsToDelete.map((recentVault) => recentVault.papelizVaultId)))
    try {
      const recentVaultDeleteFailureMessages: string[] = []
      const keptVaultNames: string[] = []
      const deletedVaults: PapelizDeletedVault[] = []
      const vaultDeleteIssueLog = startPapelizWorkspaceIssueLog('vaults')
      vaultDeleteIssueLog.addIssueStep(recentVaultsToDelete.length === 1 ? `Asked to delete “${recentVaultsToDelete[0]?.papelizVaultDisplayName ?? ''}”` : `Asked to delete ${recentVaultsToDelete.length} vaults`)
      for (const recentVault of recentVaultsToDelete) {
        setCurrentlyDeletingPapelizVaultId(recentVault.papelizVaultId)
        const recentVaultDeleteResult = await deletePapelizRecentVault(recentVault)
        if (recentVaultDeleteResult.recentVaultDeleteOutcome === 'failed') {
          recentVaultDeleteFailureMessages.push(recentVaultDeleteResult.recentVaultDeleteFailureMessage)
          keptVaultNames.push(recentVault.papelizVaultDisplayName)
          vaultDeleteIssueLog.addIssueStep(`Deleting “${recentVault.papelizVaultDisplayName}” failed`, 'error')
          vaultDeleteIssueLog.addIssueFailure('other', recentVaultDeleteResult.recentVaultDeleteFailureMessage)
        } else {
          forgetPapelizSyncLinksOfDeletedVault(recentVault.papelizVaultId)
          deletedVaults.push({
            deletedVaultName: recentVault.papelizVaultDisplayName,
            deletedVaultPlace: recentVault.papelizRecentVaultKind === 'browser-vault-in-opfs' ? 'browser' : 'disk',
          })
          vaultDeleteIssueLog.addIssueStep(`Deleted “${recentVault.papelizVaultDisplayName}”`)
        }
      }
      const [onlyDeletedVault] = deletedVaults
      if (keptVaultNames.length === 0) {
        showWorkspaceIssueNotice(
          deletedVaults.length === 1 && onlyDeletedVault !== undefined ? describePapelizVaultDeletedNotice(onlyDeletedVault) : describePapelizVaultsDeletedNotice(deletedVaults),
          vaultDeleteIssueLog,
        )
      } else if (recentVaultsToDelete.length === 1) {
        showWorkspaceIssueNotice(describePapelizUncataloguedWorkspaceNotice('error', recentVaultDeleteFailureMessages[0] ?? ''), vaultDeleteIssueLog)
      } else {
        // A vault that couldn't be deleted stays in the Hidden list.
        showWorkspaceIssueNotice(describePapelizVaultsDeleteFailedNotice(deletedVaults.length, keptVaultNames, recentVaultDeleteFailureMessages[0] ?? ''), vaultDeleteIssueLog)
      }
    } finally {
      setDeletingPapelizVaultIds(null)
      setCurrentlyDeletingPapelizVaultId(null)
      reloadRecentVaults()
    }
  }

  const expectedVaultDeleteConfirmation =
    recentVaultDeleteRequest === null
      ? ''
      : recentVaultDeleteRequest.recentVaultDeleteScope === 'one-vault'
        ? recentVaultDeleteRequest.recentVault.papelizVaultDisplayName
        : String(recentVaultDeleteRequest.recentVaults.length)
  const isVaultDeleteConfirmationTyped = recentVaultDeleteRequest !== null && typedVaultDeleteConfirmation.trim() === expectedVaultDeleteConfirmation
  // A browser vault can always be deleted, and so can any folder in the desktop app (Papeliz for
  // Windows' native side erases it by its path); a folder opened in the browser only where the browser
  // can erase folders.
  const canDeleteRecentVault = (recentVault: PapelizStartScreenRecentVault) =>
    recentVault.papelizRecentVaultKind !== 'folder-on-disk' ||
    isPapelizDesktopApp ||
    (isVaultFolderDeleteSupported() && startScreenEyePreview?.isPreviewVaultFolderDeleteUnsupported !== true)
  const canDeleteEveryHiddenRecentVault = hiddenRecentVaults.every(canDeleteRecentVault)
  const isFolderVaultListed = listedRecentVaults.some((recentVault) => recentVault.papelizRecentVaultKind !== 'browser-vault-in-opfs')
  const isBrowserVaultListed = listedRecentVaults.some((recentVault) => recentVault.papelizRecentVaultKind === 'browser-vault-in-opfs')

  // Rename's dialog confirmed, for a browser vault.
  const finishBrowserVaultRename = async (renamedBrowserVaultRecord: PapelizBrowserVaultRecord, typedBrowserVaultName: string) => {
    setBrowserVaultNameDialogRequest(null)
    if (startScreenEyePreview !== null) {
      showStartScreenPreviewOnlyNotice()
      return
    }
    try {
      await renamePapelizBrowserVault(renamedBrowserVaultRecord.papelizVaultId, typedBrowserVaultName)
    } catch (browserVaultRenameError) {
      const vaultRenameIssueLog = startPapelizWorkspaceIssueLog('vaults')
      const vaultRenameFailureReason = readPapelizWorkspaceNoticeFailureReason(browserVaultRenameError, { failedEntryName: typedBrowserVaultName, failedEntryKind: 'vault' })
      vaultRenameIssueLog.addIssueStep(`Asked to rename “${renamedBrowserVaultRecord.papelizVaultDisplayName}” to “${typedBrowserVaultName.trim()}”`)
      addPapelizWorkspaceNoticeFailureToIssueLog(vaultRenameIssueLog, 'rename', vaultRenameFailureReason)
      showWorkspaceIssueNotice(describePapelizVaultRenameFailedNotice(renamedBrowserVaultRecord.papelizVaultDisplayName, typedBrowserVaultName.trim(), vaultRenameFailureReason), vaultRenameIssueLog)
    } finally {
      reloadRecentVaults()
    }
  }

  // A Recent Files row, on Open File's page: it opens on its own, read only, or in a vault that holds it. In the desktop
  // app a file kept by its path has a menu: Open, and Show in Explorer.
  const renderRecentSingleFileRow = (recentSingleFile: PapelizRecentSingleFile) => {
    const isRecentSingleFileMenuOffered = showInFileManagerLabel !== null && recentSingleFile.recentSingleFileKind === 'desktop-file-path'
    const recentSingleFileTimeText = describeTimeSince(recentSingleFile.singleFileLastOpenedAt)
    return (
      <li
        key={recentSingleFile.papelizSingleFileId}
        onContextMenu={
          isRecentSingleFileMenuOffered
            ? (contextMenuEvent) => {
                contextMenuEvent.preventDefault()
                setRecentSingleFileMenu({
                  recentSingleFile,
                  recentSingleFileMenuPosition: { menuAnchorLeft: contextMenuEvent.clientX, menuAnchorTop: contextMenuEvent.clientY },
                })
              }
            : undefined
        }
        className="group flex items-center rounded-xl border border-papeliz-line bg-papeliz-surface transition-[border-color,background-color,box-shadow] duration-150 hover:border-papeliz-blue-line hover:bg-papeliz-blue-soft/40 hover:shadow-papeliz-card"
      >
        <button
          type="button"
          disabled={isStartScreenEntryOpening}
          onClick={() => void reopenRecentSingleFile(recentSingleFile)}
          className="flex min-w-0 flex-1 items-center gap-3 rounded-xl px-2.5 py-2 text-left disabled:cursor-default"
        >
          <span aria-hidden="true" className="grid size-9 flex-none place-items-center rounded-lg bg-papeliz-blue-soft text-papeliz-blue">
            <FileText className="size-4" />
          </span>
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="truncate text-[13.5px] font-semibold">{recentSingleFile.singleFileName}</span>
            <span className="flex items-center gap-1 text-[11.5px] text-papeliz-ink-subtle">
              <AppWindow className="size-3 flex-none" aria-hidden="true" />
              File · Read Only
            </span>
          </span>
          {!isRecentSingleFileMenuOffered && (
            <span className="flex-none pr-1 text-[11.5px] whitespace-nowrap text-papeliz-ink-subtle max-sm:hidden">{recentSingleFileTimeText}</span>
          )}
        </button>
        {/* The time, then the row's menu, as a vault's row has them. */}
        {isRecentSingleFileMenuOffered && (
          <span className={joinPapelizClassNames(papelizVaultRowEndClassName, 'mr-2.5 pointer-coarse:mr-1')}>
            <span className={papelizVaultRowEndTimeClassName}>{recentSingleFileTimeText}</span>
            <span className={papelizVaultRowEndButtonsClassName}>
              <PapelizIconButton
                iconButtonLabel={`More for ${recentSingleFile.singleFileName}`}
                iconButtonSize="small"
                aria-haspopup="menu"
                className="pointer-coarse:size-10"
                onClick={(clickEvent) => {
                  const moreButtonRect = clickEvent.currentTarget.getBoundingClientRect()
                  setRecentSingleFileMenu({
                    recentSingleFile,
                    recentSingleFileMenuPosition: { menuAnchorLeft: moreButtonRect.left, menuAnchorTop: moreButtonRect.bottom + 4 },
                  })
                }}
              >
                <Ellipsis className="size-[15px]" aria-hidden="true" />
              </PapelizIconButton>
            </span>
          </span>
        )}
      </li>
    )
  }

  const openSampleVault = () =>
    openVaultInWorkspace(openPapelizSampleVault(), {
      firstVaultNoteRelativePathToOpen: papelizSampleVaultFirstNoteRelativePath,
      firstNoteViewMode: 'md-view',
      expandAllTopLevelFolders: true,
    })

  // The right-hand panel's name, over an error, a question or a wait shown in place of its content.
  const startPagePanelTitle = isSyncedVaultsPageOnScreen
    ? 'Synced Vaults'
    : isTemplateGalleryPageOnScreen
      ? 'Templates'
      : endToEndVaultUnlockRequest !== null
        ? `Unlock ${endToEndVaultUnlockRequest.papelizLockedEndToEndVault.papelizVaultDisplayName}`
        : newVaultFormRequest !== null
          ? 'New Vault'
          : isOpenFilePageOnScreen
            ? 'Open File'
            : isHiddenVaultListShown
              ? 'Hidden Vaults'
              : 'Recent Vaults'
  // In place of the panel's content, under its name, after an error: Papeliz for Windows' question about a folder picked,
  // or what is opening (not while the folder or file window is still open). The content stays as it was underneath.
  const startScreenOpeningPanelWords =
    openingStartScreenEntryKind === null || isVaultFolderWindowOpen || isSingleFileWindowOpen
      ? null
      : papelizStartScreenOpeningPanelWords[openingStartScreenEntryKind === 'vault' && newVaultFormRequest !== null ? 'new-vault' : openingStartScreenEntryKind]
  const startCardPanelInPlaceMessage: ReactNode =
    desktopVaultFolderQuestionPanelMessage ??
    (startScreenOpeningPanelWords === null ? null : (
      <div data-papeliz-start-card-opening-wait="" className="contents">
        <PapelizStartCardPanelMessage
          startCardPanelMessageTone="waiting"
          startCardPanelMessageTitle={startScreenOpeningPanelWords.openingPanelTitle}
          startCardPanelMessageLine={startScreenOpeningPanelWords.openingPanelLine}
          onStartCardPanelMessageCancel={null}
        />
      </div>
    ))
  const isStartCardPanelInPlaceMessageShown = startCardPanelErrorRequest === null && startCardPanelInPlaceMessage !== null
  // The web app's download bar at the panel's foot, where an app can be downloaded and the panel's error doesn't offer it.
  const startCardDownloadBarPageUrl = describePapelizStartCardDownloadBarPageUrl(startCardErrorPlatform, startCardPanelErrorRequest)

  return (
    // The blue bar stays put and only the card's place scrolls on a short window (under 600 px, where
    // the 520 px card no longer fits), so Papeliz for Windows' window buttons and the bar's drag area
    // never scroll away.
    <div className="flex h-dvh flex-col overflow-hidden bg-papeliz-surface-soft">
      <header
        {...desktopWindowBarDragHandlers}
        className={joinPapelizClassNames(
          'flex h-12 flex-none items-center gap-2.5 bg-papeliz-topbar pl-3 text-white sm:pl-5',
          // In Papeliz for Windows the window buttons end the header, flush with the window's edge.
          isPapelizDesktopApp ? 'pr-0' : 'pr-3 sm:pr-5',
        )}
      >
        {/* The logo goes back to Recent Vaults from any panel. On hover it glows white, with no box behind it,
            and a press sinks it slightly. */}
        <button
          type="button"
          aria-label="Papeliz, back to Recent Vaults"
          title="Recent Vaults"
          onClick={showRecentVaults}
          className="-mx-1.5 flex items-center gap-2.5 rounded-lg px-1.5 py-1 transition-[filter,transform] duration-200 hover:drop-shadow-[0_0_12px_rgb(255_255_255/0.45)] focus-visible:outline-white active:scale-[0.98] motion-reduce:transition-none motion-reduce:active:scale-100"
        >
          <PapelizMark papelizMarkSize={26} papelizMarkTone="on-blue" />
          <span className="text-[15px] font-semibold tracking-[-0.01em]">Papeliz</span>
        </button>
        <PapelizNightlyBadge nightlyBadgePlace="top-bar" />
        <div className="ml-auto flex items-center gap-1.5">
          {/* The bell, which carries a newer version of the app as well as the day's notices. */}
          <PapelizTopbarNotificationsBellButton />
          {/* The previewer (development builds only), with its line, just before Settings. */}
          <PapelizTopBarPreviewerSlot topBarPreviewerPlace="start-screen" />
          <PapelizSettingsGearButton settingsGearPlace="start-page" />
          <PapelizDesktopWindowControls />
        </div>
      </header>

      {/* The card is centered by its auto margins, which, unlike centering the row, never push its top
          out of reach when it's taller than the window. Side by side it is 520 px tall and never
          shrinks with the window, so neither panel scrolls on its own: on a shorter window this place
          scrolls as a whole instead. */}
      <main className="flex min-h-0 flex-1 overflow-y-auto p-3 sm:p-4">
        <div className="papeliz-welcome-enter relative m-auto flex w-[750px] max-w-[calc(100vw-24px)] overflow-hidden rounded-[14px] border border-papeliz-line bg-papeliz-surface shadow-papeliz-card max-md:flex-col md:min-h-[520px] sm:max-w-[calc(100vw-48px)]">
          {/* The blue panel fits the 520 px card whole without Sync. Where it's taller (Synced Vaults' row, or
              longer words), the card grows with it rather than cut them off. */}
          <section aria-label="Start" className="flex flex-none flex-col bg-papeliz-topbar p-3 text-white md:w-[190px]">
            <div className="flex items-center gap-2.5">
              <PapelizMark papelizMarkSize={34} papelizMarkTone="on-blue" className="flex-none" />
              <div className="flex flex-col">
                <h1 className="text-[24px] leading-none font-semibold tracking-[-0.02em]">Papeliz</h1>
                {/* A Nightly copy's badge leads the "by" line, since the column is too narrow beside the name. */}
                {isPapelizNightlyCopy ? (
                  <span className="mt-1 flex items-center justify-between gap-1.5">
                    <PapelizNightlyBadge nightlyBadgePlace="start-card" />
                    <span className="text-[10.5px] leading-none whitespace-nowrap text-white/70">by Adam Natad</span>
                  </span>
                ) : (
                  <span className="mt-1 self-end text-[10.5px] leading-none text-white/70">by Adam Natad</span>
                )}
              </div>
            </div>
            {/* Papeliz's long description. */}
            <p className="mt-2.5 text-[11.5px] leading-[1.45] text-pretty text-white/80">
              Papeliz is a Free, Open-Source Markdown Editor for Building your Personal Knowledge Base, with a built-in AI Assistant that works with your
              Preferred AI Provider, as well as the ability to create and import Workflow Templates for Coding and AI Agents.
            </p>

            <div className="mt-3 grid grid-cols-1 gap-1.5">
              <PapelizWelcomeAction
                WelcomeActionIcon={History}
                welcomeActionTitle="Recent Vaults"
                welcomeActionDescription="Vaults opened before."
                isWelcomeActionDisabled={false}
                isWelcomeActionCurrent={isRecentVaultsPanelOnScreen}
                onWelcomeActionSelect={() => {
                  showRecentVaults()
                  scrollStartPagePanelIntoViewOnPhone()
                }}
              />
              <PapelizWelcomeAction
                WelcomeActionIcon={FolderPlus}
                welcomeActionTitle="New Vault"
                welcomeActionDescription={newVaultActionDescription}
                isWelcomeActionDisabled={isStartScreenEntryOpening}
                isWelcomeActionCurrent={newVaultFormRequest !== null}
                welcomeActionButtonRef={newVaultActionButtonRef}
                onWelcomeActionSelect={startNewVault}
              />
              {isOpenFolderVaultActionShown && (
                <PapelizWelcomeAction
                  WelcomeActionIcon={FolderOpen}
                  welcomeActionTitle="Open Vault"
                  welcomeActionDescription="Use notes you have."
                  isWelcomeActionDisabled={isStartScreenEntryOpening}
                  onWelcomeActionSelect={() => void openFolderVault(false)}
                />
              )}
              <PapelizWelcomeAction
                WelcomeActionIcon={FileText}
                welcomeActionTitle="Open File"
                welcomeActionDescription="One .md or .txt file."
                isWelcomeActionDisabled={isStartScreenEntryOpening}
                isWelcomeActionCurrent={isOpenFilePageOnScreen}
                onWelcomeActionSelect={showOpenFilePage}
              />
            </div>

            {/* The panel's foot, pinned to its bottom on wide screens: a little space and a line under Open File,
                then Synced Vaults (where the build has Sync) and Templates, then the licence under its own line. Free
                space falls above the first line. */}
            <div className="md:mt-auto">
              <div className="mt-3.5 flex flex-col gap-1.5 border-t border-white/15 pt-2.5">
                {isSyncedVaultsRowShown && (
                  <PapelizWelcomeAction
                    WelcomeActionIcon={CloudDownload}
                    welcomeActionTitle="Synced Vaults"
                    welcomeActionDescription="Across devices."
                    isWelcomeActionDisabled={isStartScreenEntryOpening}
                    isWelcomeActionCurrent={isSyncedVaultsPageOnScreen}
                    onWelcomeActionSelect={openSyncedVaultsPage}
                  />
                )}
                <PapelizWelcomeAction
                  WelcomeActionIcon={LayoutTemplate}
                  welcomeActionTitle="Templates"
                  welcomeActionDescription="Start from a template."
                  isWelcomeActionDisabled={isStartScreenEntryOpening}
                  isWelcomeActionCurrent={isTemplateGalleryPageOnScreen}
                  onWelcomeActionSelect={openTemplateGalleryPage}
                />
              </div>
              {/* A flex row, so the line is as tall as the link and no taller. The link's underline grows
                  from the center on hover and focus (papeliz-webapp.css). */}
              <p className="mt-[9px] flex border-t border-white/15 pt-[9px]">
                <a
                  href={papelizPublicGitHubRepositoryUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  title="Papeliz on GitHub"
                  className="papeliz-welcome-open-source-link inline-flex items-center gap-2 rounded text-[11px] font-medium text-white/80 transition-colors hover:text-white focus-visible:text-white focus-visible:outline-white"
                >
                  <Code className="size-3.5 flex-none" aria-hidden="true" />
                  Open Source (MIT License)
                </a>
              </p>
            </div>
          </section>

          <section
            ref={startPagePanelRef}
            aria-labelledby={
              startCardPanelErrorRequest !== null
                ? 'papeliz-start-card-panel-error-heading'
                : isStartCardPanelInPlaceMessageShown
                  ? 'papeliz-start-card-panel-message-heading'
                : isSyncedVaultsPageOnScreen
                  ? 'papeliz-synced-vaults-page-heading'
                  : isTemplateGalleryPageOnScreen
                    ? 'papeliz-template-gallery-page-heading'
                    : endToEndVaultUnlockRequest !== null
                      ? 'papeliz-end-to-end-vault-unlock-heading'
                      : newVaultFormRequest !== null
                        ? 'papeliz-new-vault-form-heading'
                        : isOpenFilePageOnScreen
                          ? 'papeliz-open-file-page-heading'
                          : recentVaultDeleteRequest !== null && isHiddenVaultListShown
                            ? 'papeliz-hidden-vault-delete-heading'
                            : 'papeliz-welcome-recent-heading'
            }
            // Side by side, its own content never sets the card's height (the blue panel and the 520 px
            // floor do): it stretches to the card, and its lists scroll inside it.
            className="relative flex min-h-[280px] min-w-0 flex-1 flex-col p-2.5 md:[contain:size]"
          >
            {/* A press that can't run here shows its error in place of the panel's content, under the panel's name.
                The content stays as it was underneath, hidden, so Cancel brings it back as it was left (what was
                typed in New Vault's form, say). */}
            {startCardPanelErrorRequest !== null && (
              <PapelizStartCardPanelError
                startPagePanelTitle={startPagePanelTitle}
                startPagePanelHeadingId="papeliz-start-card-panel-error-heading"
                startCardPanelErrorRequest={startCardPanelErrorRequest}
                startCardErrorPlatform={startCardErrorPlatform}
                onStartCardErrorAction={(startCardErrorAction) => runStartCardErrorAction(startCardErrorAction, startCardPanelErrorRequest)}
                onStartCardPanelErrorCancel={clearStartCardPanelError}
              />
            )}
            {isStartCardPanelInPlaceMessageShown && (
              <div className="papeliz-welcome-enter flex min-h-0 flex-1 flex-col">
                <div className="px-3 pt-[11px] pb-1.5">
                  <h2 id="papeliz-start-card-panel-message-heading" className="text-[18px] font-semibold tracking-[-0.01em]">
                    {startPagePanelTitle}
                  </h2>
                </div>
                {startCardPanelInPlaceMessage}
              </div>
            )}
            <div className={startCardPanelErrorRequest === null && !isStartCardPanelInPlaceMessageShown ? 'contents' : 'hidden'}>
            {/* New Vault, Unlock, Synced Vaults or Templates takes Recent Vaults' place while its page shows. */}
            {isSyncedVaultsPageOnScreen ? (
              <Suspense fallback={null}>
                <PapelizSyncSyncedVaultsPage
                  key={heldSyncedVaultsPagePreview?.syncedVaultsPagePreviewNumber ?? 'live'}
                  syncedVaultsPageHeadingId="papeliz-synced-vaults-page-heading"
                  isFolderStorageOn={isFolderVaultOn}
                  isBrowserStorageOn={isBrowserVaultOn}
                  existingBrowserVaultRecords={browserVaultRecords}
                  papelizVaultIdsOnThisDevice={recentVaultIds}
                  onVaultOnThisDeviceOpen={openVaultOnThisDeviceFromSyncedVaults}
                  onSyncedVaultsPageClose={closeSyncedVaultsPage}
                  onSyncDownloadStarted={() => {
                    closeSyncedVaultsPage()
                    reloadRecentVaults()
                  }}
                />
              </Suspense>
            ) : isTemplateGalleryPageOnScreen ? (
              <Suspense fallback={null}>
                <PapelizTemplateGalleryPage
                  key={heldTemplateGalleryPagePreview?.templateGalleryPagePreviewNumber ?? 'live'}
                  templateGalleryPageHeadingId="papeliz-template-gallery-page-heading"
                  folderAccessOffReasonText={folderAccessOffReasonText}
                  browserVaultOffReasonText={browserVaultOffReasonText}
                  existingBrowserVaultRecords={browserVaultRecords}
                  onTemplateGalleryPageClose={closeTemplateGalleryPage}
                  initialPapelizTemplateGalleryId={templateGalleryIdFromAddress ?? undefined}
                  onTemplateVaultOpen={openTemplateVault}
                  onVaultFolderChooserUnavailable={() => {
                    setFolderChooserUnavailable(true)
                    showFolderAccessOffPanelError('chooser-unavailable', true)
                  }}
                />
              </Suspense>
            ) : endToEndVaultUnlockRequest !== null ? (
              <PapelizEndToEndVaultUnlockPanel
                key={endToEndVaultUnlockRequest.papelizLockedEndToEndVault.papelizVaultId}
                endToEndVaultUnlockPanelHeadingId="papeliz-end-to-end-vault-unlock-heading"
                papelizLockedEndToEndVault={endToEndVaultUnlockRequest.papelizLockedEndToEndVault}
                endToEndVaultPlaceLine={endToEndVaultUnlockRequest.endToEndVaultPlaceLine}
                endToEndVaultUnlockReason={endToEndVaultUnlockRequest.endToEndVaultUnlockReason}
                endToEndVaultUnlockNoticeLine={endToEndVaultUnlockRequest.endToEndVaultUnlockNoticeLine}
                rememberedKeyUnlockedOpenVault={endToEndVaultUnlockRequest.rememberedKeyUnlockedOpenVault}
                onEndToEndVaultUnlocked={(unlockedOpenVault) => void openUnlockedEndToEndVault(unlockedOpenVault)}
                onEndToEndVaultUnlockCancel={cancelEndToEndVaultUnlock}
                endToEndVaultUnlockPreview={
                  previewEndToEndVaultUnlockPanel === undefined
                    ? undefined
                    : { ...previewEndToEndVaultUnlockPanel, onEndToEndVaultUnlockPressedInPreview: showStartScreenPreviewOnlyNotice }
                }
              />
            ) : newVaultFormRequest !== null ? (
              <PapelizNewVaultForm
                newVaultFormHeadingId="papeliz-new-vault-form-heading"
                folderAccessOffReasonText={folderAccessOffReasonText}
                browserVaultOffReasonText={browserVaultOffReasonText}
                suggestedNewVaultName={pickFreePapelizBrowserVaultName('Notes', browserVaultRecords)}
                initialNewVaultPlace={newVaultFormRequest.initialNewVaultPlace}
                existingBrowserVaultRecords={browserVaultRecords}
                isNewVaultConfirmHeld={isStartScreenEntryOpening}
                onNewVaultParentFolderPick={pickNewVaultParentFolderFromForm}
                isNewVaultFolderNameEditable
                onNewVaultExistingFolderVaultOpen={(newVaultParentFolder, existingVaultFolderName) => void openExistingFolderVaultFromNewVault(newVaultParentFolder, existingVaultFolderName)}
                areNewVaultEncryptionAndSyncPartsShown
                newVaultCreateFailureMessage={newVaultCreateFailureMessage}
                isNewVaultDefaultParentFolderRead={startScreenEyePreview === null}
                onNewVaultBrowserStorageOffChoose={() => showStartCardPanelError({ startCardErrorKind: 'browser-storage-off' })}
                newVaultFormPreview={
                  previewNewVaultForm === null ? undefined : { ...previewNewVaultForm, onNewVaultSyncSignInPressedInPreview: showStartScreenPreviewOnlyNotice }
                }
                onNewVaultConfirm={(typedNewVaultName, chosenNewVaultPlace, newVaultConfirmDetails) =>
                  void finishNewVault(typedNewVaultName, chosenNewVaultPlace, newVaultConfirmDetails)
                }
                onNewVaultCancel={cancelNewVault}
              />
            ) : isOpenFilePageOnScreen ? (
              // Open File's page: the files opened on their own before, newest first, and Choose File… for the file window.
              <>
                <div className="flex flex-wrap items-center justify-between gap-2.5 px-3 pt-[11px] pb-1.5 sm:flex-nowrap">
                  <h2 id="papeliz-open-file-page-heading" className="text-[18px] font-semibold tracking-[-0.01em]">
                    Open File
                  </h2>
                  <PapelizPillButton
                    pillButtonVariant="primary"
                    pillButtonSize="small"
                    disabled={isStartScreenEntryOpening}
                    onClick={() => void openSingleFile()}
                    className="h-8 gap-1.5 px-3 text-[12.5px] pointer-coarse:h-10"
                  >
                    <FileSearch className="size-3.5 flex-none" aria-hidden="true" />
                    Choose File…
                  </PapelizPillButton>
                </div>
                <div className="relative flex min-h-0 flex-1 flex-col">
                  {recentSingleFiles.length === 0 ? (
                    <div className="flex flex-1 flex-col items-center justify-center px-4 py-8 text-center">
                      <span className="grid size-11 place-items-center rounded-xl bg-papeliz-blue-soft text-papeliz-blue">
                        <FileText className="size-5" aria-hidden="true" />
                      </span>
                      <p className="mt-3 text-[14px] font-semibold">No Recent Files</p>
                      <p className="mt-1 max-w-[300px] text-[12.5px] text-papeliz-ink-muted">Files you open on their own show here.</p>
                    </div>
                  ) : (
                    <div className="papeliz-recent-vaults-scroller mt-1.5 flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto px-3 pb-1">
                      <h3 id="papeliz-open-file-recent-files-heading" className="px-1 text-[12.5px] font-semibold text-papeliz-ink-muted">
                        Recent Files
                      </h3>
                      <ul aria-labelledby="papeliz-open-file-recent-files-heading" className="flex flex-col gap-1.5">
                        {recentSingleFiles.map(renderRecentSingleFileRow)}
                      </ul>
                    </div>
                  )}
                </div>
                <p className="mt-2 px-3 text-[11px] text-papeliz-ink-subtle">Each file opens on its own, read only.</p>
              </>
            ) : (
              <>
                {recentVaultDeleteRequest !== null && isHiddenVaultListShown && (
                  <PapelizHiddenVaultDeleteQuestion
                    recentVaultDeleteRequest={recentVaultDeleteRequest}
                    hiddenVaultCount={hiddenRecentVaults.length}
                    typedVaultDeleteConfirmation={typedVaultDeleteConfirmation}
                    expectedVaultDeleteConfirmation={expectedVaultDeleteConfirmation}
                    isVaultDeleteConfirmationTyped={isVaultDeleteConfirmationTyped}
                    onTypedVaultDeleteConfirmationChange={setTypedVaultDeleteConfirmation}
                    onBrowserVaultBackupDownload={(browserVaultRecord) => void downloadRecentBrowserVaultBackup(browserVaultRecord)}
                    onVaultDeleteConfirm={() => void deleteHiddenRecentVaults(recentVaultDeleteRequest)}
                    onVaultDeleteCancel={() => setRecentVaultDeleteRequest(null)}
                  />
                )}
                {/* The lists stay underneath while the question shows, hidden, so Cancel brings them back as they were. */}
                <div className={recentVaultDeleteRequest !== null && isHiddenVaultListShown ? 'hidden' : 'contents'}>
                {/* Heading, on one line in both lists so it stays put when they switch: the title (and in the
                    Hidden list its count) on the left; on the right, Try Sample (Recent Vaults only), the eye
                    previewer (development builds only), the Hidden list's eye, Reload, the search box and, in the
                    Hidden list, Delete All last. The search box gives way when the line is short. Before there is
                    a vault, only the title and the previewer show (the empty list has its own Try Sample): the eye
                    too while vaults are hidden, Try Sample, Reload and search once the list has one. */}
                <div className="flex flex-wrap items-center justify-between gap-2.5 px-3 pt-[11px] pb-1.5 sm:flex-nowrap">
                  <div className="flex flex-none items-center gap-2">
                    <h2 id="papeliz-welcome-recent-heading" className="text-[18px] font-semibold tracking-[-0.01em]">
                      {isHiddenVaultListShown ? 'Hidden Vaults' : 'Recent Vaults'}
                    </h2>
                    {isHiddenVaultListShown && hiddenRecentVaults.length > 0 && (
                      <span className={joinPapelizClassNames(papelizHiddenVaultCountBadgeClassName, 'h-5 min-w-5 px-1.5 text-[11px]')}>{hiddenRecentVaults.length}</span>
                    )}
                  </div>
                  <div className="flex min-w-0 items-center justify-end gap-1.5 max-sm:w-full sm:flex-1">
                    {!isHiddenVaultListShown && listedRecentVaults.length > 0 && (
                      <PapelizPillButton
                        pillButtonVariant="outline"
                        pillButtonSize="small"
                        disabled={isStartScreenEntryOpening}
                        title={`Open the sample vault: ${papelizSampleVaultNotes.length} notes, nothing saved`}
                        onClick={() => void openSampleVault()}
                        className="h-8 gap-1.5 px-3 text-[12.5px] max-sm:w-8 max-sm:px-0 pointer-coarse:h-10 max-sm:pointer-coarse:w-10"
                      >
                        <BookOpen className="size-3.5 flex-none" aria-hidden="true" />
                        {/* On a phone the book alone, so the search box keeps its room. */}
                        <span className="max-sm:sr-only">Try Sample</span>
                      </PapelizPillButton>
                    )}
                    {/* The eye follows the view: crossed out on Recent Vaults (the vaults hidden from it, counted on
                        its corner), open in the Hidden list (they are showing). */}
                    {isHiddenVaultToggleShown && (
                      <button
                        type="button"
                        aria-pressed={isHiddenVaultListShown}
                        aria-label={isHiddenVaultListShown ? 'Back to Recent Vaults' : `Hidden Vaults (${hiddenRecentVaults.length})`}
                        title={isHiddenVaultListShown ? 'Back to Recent Vaults' : `Hidden Vaults (${hiddenRecentVaults.length})`}
                        onClick={() => {
                          setHiddenVaultListShown(!isHiddenVaultListShown)
                          setRecentVaultSearchText('')
                        }}
                        className="relative grid size-8 flex-none place-items-center rounded-full border border-papeliz-line text-papeliz-ink-muted transition-colors hover:bg-papeliz-hover hover:text-papeliz-ink aria-pressed:border-papeliz-blue-line aria-pressed:bg-papeliz-blue-soft aria-pressed:text-papeliz-blue"
                      >
                        {isHiddenVaultListShown ? <Eye className="size-4" aria-hidden="true" /> : <EyeOff className="size-4" aria-hidden="true" />}
                        {!isHiddenVaultListShown && hiddenRecentVaults.length > 0 && (
                          <span aria-hidden="true" className={joinPapelizClassNames(papelizHiddenVaultCountBadgeClassName, 'absolute -top-1 -right-1 h-4 min-w-4 px-1 text-[9.5px]')}>
                            {hiddenRecentVaults.length}
                          </span>
                        )}
                      </button>
                    )}
                    {listedRecentVaults.length > 0 && (
                      <>
                        <button
                          type="button"
                          aria-label="Reload the List"
                          title="Reload the List"
                          aria-busy={isRecentVaultListReloading || undefined}
                          onClick={reloadRecentVaultList}
                          className="papeliz-recent-vaults-reload-button grid size-8 flex-none place-items-center rounded-full border border-papeliz-line text-papeliz-ink-muted hover:bg-papeliz-hover hover:text-papeliz-ink aria-busy:border-papeliz-blue-line aria-busy:bg-papeliz-blue-soft aria-busy:text-papeliz-blue"
                        >
                          <RefreshCw
                            className={joinPapelizClassNames('size-4', isRecentVaultListReloading && 'papeliz-recent-vaults-reload-icon-turning')}
                            aria-hidden="true"
                          />
                        </button>
                        <label className="flex h-8 min-w-24 flex-1 items-center gap-2 rounded-full border border-papeliz-line bg-papeliz-surface px-3 text-papeliz-ink-subtle focus-within:border-papeliz-blue-line focus-within:shadow-[0_0_0_3px_var(--color-papeliz-blue-soft)] sm:max-w-[180px]">
                          <Search className="size-3.5 flex-none" aria-hidden="true" />
                          <span className="sr-only">{isHiddenVaultListShown ? 'Find a hidden vault' : 'Find a recent vault'}</span>
                          <input
                            ref={recentVaultSearchInputRef}
                            type="search"
                            value={recentVaultSearchText}
                            onChange={(changeEvent) => setRecentVaultSearchText(changeEvent.target.value)}
                            placeholder={isHiddenVaultListShown ? 'Search hidden' : 'Search vaults'}
                            className="min-w-0 flex-1 bg-transparent text-[12.5px] text-papeliz-ink placeholder:text-papeliz-ink-subtle focus:outline-none"
                          />
                        </label>
                      </>
                    )}
                    {isHiddenVaultListShown && hiddenRecentVaults.length > 0 && (
                      <button
                        type="button"
                        disabled={deletingPapelizVaultIds !== null || !canDeleteEveryHiddenRecentVault}
                        title={canDeleteEveryHiddenRecentVault ? 'Delete every hidden vault for good' : 'This browser can’t delete folders'}
                        onClick={() => {
                          setTypedVaultDeleteConfirmation('')
                          setRecentVaultDeleteRequest({ recentVaultDeleteScope: 'all-hidden-vaults', recentVaults: hiddenRecentVaults })
                        }}
                        className={joinPapelizClassNames(papelizHiddenVaultActionButtonClassName, papelizHiddenVaultDeleteButtonClassName, 'h-8 px-2.5 text-[12.5px] pointer-coarse:h-10')}
                      >
                        <Trash2 className="size-3.5" aria-hidden="true" />
                        Delete All
                      </button>
                    )}
                  </div>
                </div>

                {/* The list and, while it reloads, the thin bar along its top. */}
                <div className="relative flex min-h-0 flex-1 flex-col">
                  {isRecentVaultListReloading && (
                    <div className="pointer-events-none absolute inset-x-3 top-px z-10">
                      <PapelizLoadingBar loadingBarPercent={null} loadingBarLabel="Reloading the list" />
                    </div>
                  )}
                  {isVaultFolderWindowOpen && (
                    <div role="status" className="papeliz-recent-vaults-reload-overlay px-6 text-center">
                      <span className="grid size-11 place-items-center rounded-xl bg-papeliz-blue-soft text-papeliz-blue">
                        <FolderOpen className="size-5" aria-hidden="true" />
                      </span>
                      <p className="text-[14px] font-semibold">Choose a folder in the window that opened</p>
                      <p className="-mt-1.5 max-w-[300px] text-[12.5px] text-papeliz-ink-muted">If you can’t see it, it may be behind this window.</p>
                    </div>
                  )}
                  {listedRecentVaults.length === 0 ? (
                    isHiddenVaultListShown ? (
                      // The Hidden list with nothing in it: what it's for, and the way back besides the eye.
                      <div className="flex flex-1 flex-col items-center justify-center px-4 py-8 text-center">
                        <span className="grid size-11 place-items-center rounded-xl bg-papeliz-blue-soft text-papeliz-blue">
                          <EyeOff className="size-5" aria-hidden="true" />
                        </span>
                        <p className="mt-3 text-[14px] font-semibold">No Hidden Vaults</p>
                        <p className="mt-1 max-w-[300px] text-[12.5px] text-papeliz-ink-muted">Vaults you hide from Recent Vaults show here, to restore or delete.</p>
                        <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                          <PapelizPillButton
                            pillButtonVariant="outline"
                            onClick={() => {
                              setHiddenVaultListShown(false)
                              setRecentVaultSearchText('')
                            }}
                            className="pointer-coarse:h-10"
                          >
                            <ArrowLeft className="size-3.5 flex-none" aria-hidden="true" />
                            Back to Recent Vaults
                          </PapelizPillButton>
                        </div>
                      </div>
                    ) : (
                      // No vault on the list yet: the two ways to start, the sample first. Where this browser can
                      // keep no vault at all, it says why, and only the sample is offered.
                      <div className="flex flex-1 flex-col items-center justify-center px-4 py-8 text-center">
                        <span className="grid size-11 place-items-center rounded-xl bg-papeliz-blue-soft text-papeliz-blue">
                          <FolderOpen className="size-5" aria-hidden="true" />
                        </span>
                        <p className="mt-3 text-[14px] font-semibold">{hiddenRecentVaults.length > 0 ? 'All Your Vaults Are Hidden' : 'No Vaults Yet'}</p>
                        <p className="mt-1 max-w-[300px] text-[12.5px] text-papeliz-ink-muted">
                          {!isBrowserVaultOn && !isFolderVaultOn
                            ? (browserVaultOffReasonText ?? folderAccessOffReasonText)
                            : hiddenRecentVaults.length > 0
                              ? 'Show them with the eye button, or start with the sample or a new vault.'
                              : 'Start with the sample, or make your own.'}
                        </p>
                        <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                          <PapelizPillButton pillButtonVariant="outline" disabled={isStartScreenEntryOpening} onClick={() => void openSampleVault()} className="pointer-coarse:h-10">
                            Try Sample
                          </PapelizPillButton>
                          {(isBrowserVaultOn || isFolderVaultOn) && (
                            <PapelizPillButton pillButtonVariant="primary" disabled={isStartScreenEntryOpening} onClick={startNewVault} className="pointer-coarse:h-10">
                              New Vault
                            </PapelizPillButton>
                          )}
                        </div>
                      </div>
                    )
                  ) : isRecentVaultSearchFindingNothing ? (
                    <PapelizRecentVaultSearchFoundNothing
                      recentVaultSearchText={recentVaultSearchText.trim()}
                      isHiddenVaultListShown={isHiddenVaultListShown}
                      hiddenRecentVaultsMatchingSearch={hiddenRecentVaultsMatchingSearch}
                      isHiddenVaultRestoreDisabled={isStartScreenEntryOpening}
                      onRecentVaultSearchClear={clearRecentVaultSearch}
                      onHiddenVaultRestore={(restoredRecentVault) => setRecentVaultHidden(restoredRecentVault, false)}
                    />
                  ) : (
                    <ul className="papeliz-recent-vaults-scroller mt-1.5 flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto px-3 pb-1">
                      {isHiddenVaultListShown
                        ? shownRecentVaults.map((recentVault) => {
                            // While Delete runs: the vault being deleted says so, with a red bar sliding under its place
                            // (nothing counts the files), and has no buttons. With Delete All, the vaults still to come wait.
                            const isThisVaultDeleting = currentlyDeletingPapelizVaultId === recentVault.papelizVaultId
                            const isThisVaultWaitingToDelete = !isThisVaultDeleting && deletingPapelizVaultIds?.has(recentVault.papelizVaultId) === true
                            const isThisVaultInDelete = isThisVaultDeleting || isThisVaultWaitingToDelete
                            return (
                              // A hidden vault's row: the same card, not clickable, with where it's kept, when it was
                              // hidden, and Restore and Delete (Delete asks first, in the panel).
                              <li
                                key={recentVault.papelizVaultId}
                                aria-label={recentVault.papelizVaultDisplayName}
                                className={joinPapelizClassNames(
                                  'group flex items-center gap-3 rounded-xl border bg-papeliz-surface px-2.5 py-2 max-sm:flex-wrap max-sm:gap-y-2',
                                  isThisVaultDeleting ? 'border-papeliz-diff-removed-ink/35' : 'border-papeliz-line',
                                )}
                              >
                                <span
                                  aria-hidden="true"
                                  className="grid size-9 flex-none place-items-center rounded-lg bg-papeliz-hover text-[15px] font-semibold text-papeliz-ink-muted"
                                >
                                  {recentVault.papelizVaultDisplayName.trim().charAt(0).toUpperCase() || '·'}
                                </span>
                                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                                  <span className="truncate text-[13.5px] font-semibold">{recentVault.papelizVaultDisplayName}</span>
                                  {isThisVaultDeleting ? (
                                    <>
                                      <span role="status" className="flex items-center gap-1 text-[11.5px] text-papeliz-diff-removed-ink">
                                        <Trash2 className="size-3 flex-none" aria-hidden="true" />
                                        Deleting…
                                      </span>
                                      <PapelizLoadingBar
                                        className="papeliz-loading-bar-deleting mt-1"
                                        loadingBarPercent={null}
                                        loadingBarLabel={`Deleting ${recentVault.papelizVaultDisplayName}`}
                                      />
                                    </>
                                  ) : isThisVaultWaitingToDelete ? (
                                    <span className="text-[11.5px] text-papeliz-ink-subtle">Waiting to Delete</span>
                                  ) : (
                                    <span className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[11.5px] text-papeliz-ink-subtle">
                                      <PapelizRecentVaultPlace recentVault={recentVault} />
                                      {/* On a phone the time sits on its own line here. */}
                                      <span className="basis-full sm:hidden">{describeHiddenVaultTime(recentVault)}</span>
                                    </span>
                                  )}
                                </span>
                                {/* The time, then Restore and Delete, as tall as the toolbar's buttons (40px on a touch screen),
                                    inside the Recent Vaults row height. On a phone the buttons take a line of their own under
                                    the name. A vault in a Delete that's running has neither. */}
                                {!isThisVaultInDelete && (
                                  <span className={joinPapelizClassNames(papelizVaultRowEndClassName, 'max-sm:w-full max-sm:justify-end')}>
                                    <span className={papelizVaultRowEndTimeClassName}>{describeHiddenVaultTime(recentVault)}</span>
                                    <span className={joinPapelizClassNames(papelizVaultRowEndButtonsClassName, 'gap-1.5')}>
                                      <button
                                        type="button"
                                        disabled={deletingPapelizVaultIds !== null}
                                        onClick={() => setRecentVaultHidden(recentVault, false)}
                                        className={joinPapelizClassNames(
                                          papelizHiddenVaultActionButtonClassName,
                                          papelizHiddenVaultRestoreButtonClassName,
                                          'h-8 px-2.5 text-[12px] pointer-coarse:h-10',
                                        )}
                                      >
                                        <RotateCcw className="size-3.5" aria-hidden="true" />
                                        Restore
                                      </button>
                                      <button
                                        type="button"
                                        disabled={deletingPapelizVaultIds !== null || !canDeleteRecentVault(recentVault)}
                                        title={
                                          !canDeleteRecentVault(recentVault)
                                            ? 'This browser can’t delete folders'
                                            : recentVault.papelizRecentVaultKind === 'browser-vault-in-opfs'
                                              ? `Delete “${recentVault.papelizVaultDisplayName}” and its notes from ${papelizBrowserVaultDeletePlaceWords}`
                                              : `Delete “${recentVault.papelizVaultDisplayName}” and its notes from your disk`
                                        }
                                        onClick={() => {
                                          setTypedVaultDeleteConfirmation('')
                                          setRecentVaultDeleteRequest({ recentVaultDeleteScope: 'one-vault', recentVault })
                                        }}
                                        className={joinPapelizClassNames(
                                          papelizHiddenVaultActionButtonClassName,
                                          papelizHiddenVaultDeleteButtonClassName,
                                          'h-8 px-2.5 text-[12px] pointer-coarse:h-10',
                                        )}
                                      >
                                        <Trash2 className="size-3.5" aria-hidden="true" />
                                        Delete
                                      </button>
                                    </span>
                                  </span>
                                )}
                              </li>
                            )
                          })
                        : shownRecentVaults.map((recentVault) => {
                            // A vault the Synced Vaults page is filling: how far it is, or where it stopped. It opens once it's all here.
                            const syncStartScreenDownload = syncStartScreenDownloadsByVaultId[recentVault.papelizVaultId]
                            const isSyncDownloadStopped = syncStartScreenDownload?.syncStartScreenDownloadStage === 'stopped'
                            const syncDownloadPercent = syncStartScreenDownload === undefined ? null : readPapelizSyncStartScreenDownloadPercent(syncStartScreenDownload)
                            const recentVaultSyncBadgeKind = recentVaultSyncBadges === null ? undefined : readPapelizRecentVaultSyncBadgeKind(recentVaultSyncBadges, recentVault.papelizVaultId)
                            const recentVaultFolderMark = readRecentVaultFolderMark(recentDesktopVaultFolderStates.get(recentVault.papelizVaultId))
                            const vaultRowWordKinds = listVaultRowWordKinds(recentVault, recentVaultSyncBadgeKind, recentVaultFolderMark)
                            const vaultRowWordsDescriptionId = `papeliz-recent-vault-row-words-${recentVault.papelizVaultId}`
                            return (
                              <li
                                key={recentVault.papelizVaultId}
                                onContextMenu={(contextMenuEvent) => {
                                  contextMenuEvent.preventDefault()
                                  if (syncStartScreenDownload !== undefined) return
                                  setRecentVaultMenu({
                                    recentVault,
                                    recentVaultMenuPosition: { menuAnchorLeft: contextMenuEvent.clientX, menuAnchorTop: contextMenuEvent.clientY },
                                  })
                                }}
                                className={joinPapelizClassNames(
                                  'papeliz-recent-vault-row group flex items-center rounded-xl border bg-papeliz-surface transition-[border-color,background-color,box-shadow] duration-150',
                                  syncStartScreenDownload === undefined
                                    ? 'border-papeliz-line hover:border-papeliz-blue-line hover:bg-papeliz-blue-soft/40 hover:shadow-papeliz-card'
                                    : isSyncDownloadStopped
                                      ? 'border-papeliz-diff-removed-ink/35'
                                      : 'border-papeliz-blue-line',
                                )}
                              >
                                {/* The words under the name, with their tooltips' sentences, for screen readers. */}
                                <span id={vaultRowWordsDescriptionId} className="sr-only">
                                  {describeVaultRowWords(vaultRowWordKinds)}
                                </span>
                                <button
                                  type="button"
                                  disabled={isStartScreenEntryOpening || syncStartScreenDownload !== undefined}
                                  aria-describedby={syncStartScreenDownload === undefined ? vaultRowWordsDescriptionId : undefined}
                                  onClick={() => void reopenRecentVault(recentVault)}
                                  onFocus={(focusEvent) => {
                                    // A keyboard user sees the words' tooltips, under them, while the row has focus.
                                    if (syncStartScreenDownload !== undefined || !focusEvent.currentTarget.matches(':focus-visible')) return
                                    const vaultRowWordsElement = focusEvent.currentTarget.querySelector<HTMLElement>('[data-papeliz-vault-row-words]')
                                    if (vaultRowWordsElement !== null) setKeyboardFocusedVaultRowWords({ focusedPapelizVaultId: recentVault.papelizVaultId, vaultRowWordKinds, vaultRowWordsElement })
                                  }}
                                  onBlur={() => setKeyboardFocusedVaultRowWords(null)}
                                  className="flex min-w-0 flex-1 items-center gap-3 rounded-xl px-2.5 py-2 text-left disabled:cursor-default"
                                >
                                  <PapelizVaultLetterTile papelizVaultDisplayName={recentVault.papelizVaultDisplayName} isEndToEndVault={isPapelizRecentVaultEndToEnd(recentVault)} />
                                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                                    <span className="truncate text-[13.5px] font-semibold">{recentVault.papelizVaultDisplayName}</span>
                                    {syncStartScreenDownload === undefined ? (
                                      <span data-papeliz-vault-row-words className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[11.5px] text-papeliz-ink-subtle">
                                        <PapelizRecentVaultPlace recentVault={recentVault} />
                                        {recentVaultFolderMark === 'needs-access' && <PapelizRecentVaultNeedsAccessBadge />}
                                        {recentVaultFolderMark === 'missing' && <PapelizRecentVaultMissingBadge />}
                                        {recentVaultSyncBadgeKind !== undefined && <PapelizRecentVaultSyncBadge recentVaultSyncBadgeKind={recentVaultSyncBadgeKind} />}
                                        <PapelizRecentVaultEncryptionBadges recentVault={recentVault} />
                                        {/* On a phone the time sits on its own line here, so the name keeps the width. */}
                                        <span className="basis-full sm:hidden">{describeTimeSince(recentVault.papelizVaultLastOpenedAt)}</span>
                                      </span>
                                    ) : (
                                      <PapelizSyncStartScreenDownloadProgressLines syncStartScreenDownload={syncStartScreenDownload} />
                                    )}
                                  </span>
                                  {syncStartScreenDownload !== undefined && !isSyncDownloadStopped && syncDownloadPercent !== null && (
                                    <span className="flex-none text-[11.5px] text-papeliz-ink-subtle tabular-nums">{syncDownloadPercent}%</span>
                                  )}
                                </button>
                                {isSyncDownloadStopped ? (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      startScreenEyePreview === null ? void retryPapelizSyncStartScreenDownload(recentVault.papelizVaultId) : showStartScreenPreviewOnlyNotice()
                                    }
                                    className={joinPapelizClassNames(
                                      papelizMainActionButtonColorClassName,
                                      'mr-2.5 inline-flex h-7 flex-none items-center gap-1.5 rounded-full px-3 text-[12.5px] font-semibold transition-[filter] duration-150',
                                    )}
                                  >
                                    <RotateCcw className="size-3.5" aria-hidden="true" />
                                    Try Again
                                  </button>
                                ) : (
                                  syncStartScreenDownload === undefined && (
                                    // The time, then the row's menu (the right-click one, which holds Hide), for a mouse, a
                                    // keyboard or a finger. On a touch screen ··· grows to 40px.
                                    <span className={joinPapelizClassNames(papelizVaultRowEndClassName, 'mr-2.5 pointer-coarse:mr-1')}>
                                      <span className={papelizVaultRowEndTimeClassName}>{describeTimeSince(recentVault.papelizVaultLastOpenedAt)}</span>
                                      <span className={papelizVaultRowEndButtonsClassName}>
                                        <PapelizIconButton
                                          iconButtonLabel={`More for ${recentVault.papelizVaultDisplayName}`}
                                          iconButtonSize="small"
                                          aria-haspopup="menu"
                                          className="pointer-coarse:size-10"
                                          onClick={(clickEvent) => {
                                            const moreButtonRect = clickEvent.currentTarget.getBoundingClientRect()
                                            setRecentVaultMenu({
                                              recentVault,
                                              recentVaultMenuPosition: { menuAnchorLeft: moreButtonRect.left, menuAnchorTop: moreButtonRect.bottom + 4 },
                                            })
                                          }}
                                        >
                                          <Ellipsis className="size-[15px]" aria-hidden="true" />
                                        </PapelizIconButton>
                                      </span>
                                    </span>
                                  )
                                )}
                              </li>
                            )
                          })}
                    </ul>
                  )}
                </div>

                {/* Recent Vaults' foot line. The Hidden list has none: its delete question says what goes, and that it can't be
                    undone. */}
                {!isHiddenVaultListShown && listedRecentVaults.length > 0 && (
                  <p className="mt-2 px-3 text-[11px] text-papeliz-ink-subtle">
                    {isBrowserVaultListed && isPapelizMobileApp
                      ? 'Vaults stay in App Storage. Hide only takes one off this list.'
                      : isBrowserVaultListed
                        ? isFolderVaultListed
                          ? 'Folders stay on your disk and browser vaults in this browser. Hide only takes one off this list.'
                          : 'Browser vaults stay in this browser. Hide only takes one off this list.'
                        : 'The folders stay on your disk. Hide only takes one off this list.'}
                  </p>
                )}
                </div>
              </>
            )}
            </div>

            {startCardDownloadBarPageUrl !== null && (
              <PapelizStartCardDownloadBar startCardDownloadBarPageUrl={startCardDownloadBarPageUrl} />
            )}

            {keyboardFocusedVaultRowWords !== null && (
              <PapelizTooltipBubble
                key={keyboardFocusedVaultRowWords.focusedPapelizVaultId}
                tooltipAnchorElement={keyboardFocusedVaultRowWords.vaultRowWordsElement}
                tooltipBubbleContent={keyboardFocusedVaultRowWords.vaultRowWordKinds.map((vaultRowWordKind) => (
                  <PapelizTooltipLine
                    key={vaultRowWordKind}
                    tooltipLineTitle={papelizVaultRowWordTooltips[vaultRowWordKind].vaultRowWordTitle}
                    tooltipLineText={papelizVaultRowWordTooltips[vaultRowWordKind].vaultRowWordTooltipText}
                  />
                ))}
                onTooltipBubbleLeftBehind={hideKeyboardFocusedVaultRowWords}
              />
            )}

            {recentVaultMenu !== null && (
              <PapelizPopoverMenu
                menuLabel={recentVaultMenu.recentVault.papelizVaultDisplayName}
                menuPosition={recentVaultMenu.recentVaultMenuPosition}
                onMenuClose={() => setRecentVaultMenu(null)}
                menuItems={[
                  {
                    menuItemKey: 'open-recent-vault',
                    menuItemLabel: 'Open',
                    MenuItemIcon: FolderOpen,
                    onMenuItemSelect: () => void reopenRecentVault(recentVaultMenu.recentVault),
                  },
                  // A folder on disk, End-to-end ones too; a browser vault has no folder to show.
                  ...(showInFileManagerLabel !== null && isPapelizRecentDesktopFolderVault(recentVaultMenu.recentVault)
                    ? [
                        {
                          menuItemKey: 'show-recent-vault-folder-in-file-manager',
                          menuItemLabel: showInFileManagerLabel,
                          MenuItemIcon: FolderSearch,
                          onMenuItemSelect: () => {
                            const shownRecentVault = recentVaultMenu.recentVault
                            if (isPapelizRecentDesktopFolderVault(shownRecentVault)) {
                              void showRecentEntryInFileManager(shownRecentVault.desktopVaultFolderPath, shownRecentVault.papelizVaultDisplayName, 'folder')
                            }
                          },
                        },
                      ]
                    : []),
                  ...(recentVaultMenu.recentVault.papelizRecentVaultKind === 'browser-vault-in-opfs'
                    ? [
                        {
                          menuItemKey: 'rename-browser-vault',
                          menuItemLabel: 'Rename',
                          MenuItemIcon: Pencil,
                          onMenuItemSelect: () => {
                            const renamedRecentVault = recentVaultMenu.recentVault
                            if (renamedRecentVault.papelizRecentVaultKind === 'browser-vault-in-opfs') {
                              setBrowserVaultNameDialogRequest({ renamedBrowserVaultRecord: renamedRecentVault })
                            }
                          },
                        },
                        {
                          menuItemKey: 'download-browser-vault-backup',
                          menuItemLabel: 'Download Backup',
                          MenuItemIcon: Download,
                          onMenuItemSelect: () => {
                            const backedUpRecentVault = recentVaultMenu.recentVault
                            if (backedUpRecentVault.papelizRecentVaultKind === 'browser-vault-in-opfs') void downloadRecentBrowserVaultBackup(backedUpRecentVault)
                          },
                        },
                      ]
                    : []),
                  {
                    menuItemKey: 'hide-recent-vault',
                    menuItemLabel: 'Hide',
                    MenuItemIcon: EyeOff,
                    menuItemGroupHeading: ' ',
                    onMenuItemSelect: () => setRecentVaultHidden(recentVaultMenu.recentVault, true),
                  },
                ]}
              />
            )}

            {recentSingleFileMenu !== null && showInFileManagerLabel !== null && (
              <PapelizPopoverMenu
                menuLabel={recentSingleFileMenu.recentSingleFile.singleFileName}
                menuPosition={recentSingleFileMenu.recentSingleFileMenuPosition}
                onMenuClose={() => setRecentSingleFileMenu(null)}
                menuItems={[
                  {
                    menuItemKey: 'open-recent-single-file',
                    menuItemLabel: 'Open',
                    MenuItemIcon: FileText,
                    onMenuItemSelect: () => void reopenRecentSingleFile(recentSingleFileMenu.recentSingleFile),
                  },
                  {
                    menuItemKey: 'show-recent-single-file-in-file-manager',
                    menuItemLabel: showInFileManagerLabel,
                    MenuItemIcon: FolderSearch,
                    onMenuItemSelect: () => {
                      const shownRecentSingleFile = recentSingleFileMenu.recentSingleFile
                      if (shownRecentSingleFile.recentSingleFileKind === 'desktop-file-path') {
                        void showRecentEntryInFileManager(shownRecentSingleFile.desktopSingleFilePath, shownRecentSingleFile.singleFileName, 'file')
                      }
                    },
                  },
                ]}
              />
            )}

            {browserVaultNameDialogRequest !== null && (
              <PapelizBrowserVaultNameDialog
                renamedBrowserVaultRecord={browserVaultNameDialogRequest.renamedBrowserVaultRecord}
                existingBrowserVaultRecords={browserVaultRecords}
                onBrowserVaultRenameConfirm={(typedBrowserVaultName) =>
                  void finishBrowserVaultRename(browserVaultNameDialogRequest.renamedBrowserVaultRecord, typedBrowserVaultName)
                }
                onBrowserVaultRenameCancel={() => setBrowserVaultNameDialogRequest(null)}
              />
            )}

            {/* The start page's Settings shows here, over what the panel shows. */}
            <PapelizStartCardSettingsPanelHost />
          </section>
        </div>
      </main>

      <PapelizWorkspaceNotice />
    </div>
  )
}
