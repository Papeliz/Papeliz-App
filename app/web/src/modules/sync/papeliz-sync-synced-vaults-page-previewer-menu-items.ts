import {
  AppWindow,
  BadgeCheck,
  Ban,
  CircleAlert,
  Cloud,
  CloudCheck,
  CloudDownload,
  CloudOff,
  Download,
  FolderCheck,
  FolderX,
  Hourglass,
  ListChecks,
  Lock,
  LockOpen,
  LogIn,
  LogOut,
  ReceiptText,
  TimerOff,
  type LucideIcon,
} from 'lucide-react'
import type { PapelizPopoverMenuItem } from '../ui/papeliz-popover-menu'
import type { PapelizSyncAccountReading, PapelizSyncAccountVaultReading, PapelizSyncSubscriptionState } from './papeliz-sync-engine-contract'
import { returnPapelizSyncEnginePreviewToLive } from './papeliz-sync-engine-preview-store'
import { listPapelizSyncFakeNewDeviceAccountVaultReadings } from './papeliz-sync-fake-engine'
import { holdPapelizSyncPagePreview } from './papeliz-sync-page-previewer-menu-items'
import {
  usePapelizSyncSyncedVaultsPagePreviewStore,
  type PapelizSyncSyncedVaultsPagePreview,
  type PapelizSyncSyncedVaultsPageStep,
} from './papeliz-sync-synced-vaults-page-preview-store'
import { usePapelizSyncFlowStore } from './papeliz-sync-flow-store'
import { describePapelizSyncActionFailureNow, describePapelizSyncSignInFailure } from './papeliz-sync-screen-words'
import type { PapelizSyncStartScreenDownload } from './papeliz-sync-start-screen-download-store'

// The made-up vault list: none of it here (its End-to-end vault locked, or unlocked here already),
// all of it here, empty, or a failed read.
type PapelizSyncSyncedVaultsPagePreviewVaultList = 'reading' | 'to-download' | 'to-download-end-to-end-unlocked' | 'all-on-this-device' | 'none-yet' | 'read-failed'

// Each state's menu row: its group, words and icon, and what the page needs to show it.
const papelizSyncSyncedVaultsPagePreviewerChoices: ReadonlyArray<{
  syncedVaultsPagePreviewChoiceKey: string
  syncedVaultsPagePreviewChoiceLabel: string
  SyncedVaultsPagePreviewChoiceIcon: LucideIcon
  syncedVaultsPagePreviewGroupHeading?: string
  previewSyncedVaultsPageStep: PapelizSyncSyncedVaultsPageStep
  previewSyncSubscriptionState?: PapelizSyncSubscriptionState
  previewVaultList?: PapelizSyncSyncedVaultsPagePreviewVaultList
  // The End-to-end vault is picked at first, rather than the page's own pick.
  isPreviewEndToEndVaultChosen?: boolean
  // The gear's Sync page shows the same signed-in account with an active plan, on the dev server's fake
  // engine (papeliz-sync-page-previewer-menu-items.ts); every other state puts that page back to live.
  isPreviewSyncPageSignedInWithPlan?: boolean
  // Sync's flow as the step shows it: the browser blocked the sign-in tab, or the sign-in didn't finish.
  previewSyncSignInFlow?: 'tab-blocked' | 'did-not-finish'
  // The rest the page shows, from the made-up vaults (their first is the row it marks): an action part of the way, a
  // download, a copy here, a vault not in Recent Vaults, folder storage off.
  buildPreviewSyncedVaultsPageExtras?: (previewAccountVaults: readonly PapelizSyncAccountVaultReading[]) => Partial<PapelizSyncSyncedVaultsPagePreview>
}> = [
  {
    syncedVaultsPagePreviewChoiceKey: 'waiting-for-fetch',
    syncedVaultsPagePreviewChoiceLabel: 'Fetch (Not Signed In Here)',
    SyncedVaultsPagePreviewChoiceIcon: CloudDownload,
    syncedVaultsPagePreviewGroupHeading: 'Synced Vaults · Signing In',
    previewSyncedVaultsPageStep: 'waiting-for-fetch',
  },
  { syncedVaultsPagePreviewChoiceKey: 'loading-engine', syncedVaultsPagePreviewChoiceLabel: 'Loading Sync', SyncedVaultsPagePreviewChoiceIcon: Hourglass, previewSyncedVaultsPageStep: 'loading-engine' },
  { syncedVaultsPagePreviewChoiceKey: 'engine-not-loaded', syncedVaultsPagePreviewChoiceLabel: 'Sync Didn’t Load', SyncedVaultsPagePreviewChoiceIcon: CloudOff, previewSyncedVaultsPageStep: 'engine-not-loaded' },
  { syncedVaultsPagePreviewChoiceKey: 'signed-out', syncedVaultsPagePreviewChoiceLabel: 'Signed Out', SyncedVaultsPagePreviewChoiceIcon: LogIn, previewSyncedVaultsPageStep: 'signed-out' },
  { syncedVaultsPagePreviewChoiceKey: 'device-removed', syncedVaultsPagePreviewChoiceLabel: 'Device Signed Out', SyncedVaultsPagePreviewChoiceIcon: LogOut, previewSyncedVaultsPageStep: 'device-removed' },
  { syncedVaultsPagePreviewChoiceKey: 'waiting-for-sign-in', syncedVaultsPagePreviewChoiceLabel: 'Waiting for Sign-In', SyncedVaultsPagePreviewChoiceIcon: Cloud, previewSyncedVaultsPageStep: 'waiting-for-sign-in' },
  {
    syncedVaultsPagePreviewChoiceKey: 'waiting-tab-blocked',
    syncedVaultsPagePreviewChoiceLabel: 'Sign-In Tab Blocked',
    SyncedVaultsPagePreviewChoiceIcon: Cloud,
    previewSyncedVaultsPageStep: 'waiting-for-sign-in',
    previewSyncSignInFlow: 'tab-blocked',
  },
  {
    syncedVaultsPagePreviewChoiceKey: 'sign-in-did-not-finish',
    syncedVaultsPagePreviewChoiceLabel: 'Sign-In Didn’t Finish',
    SyncedVaultsPagePreviewChoiceIcon: Cloud,
    previewSyncedVaultsPageStep: 'signed-out',
    previewSyncSignInFlow: 'did-not-finish',
  },
  { syncedVaultsPagePreviewChoiceKey: 'reading-account', syncedVaultsPagePreviewChoiceLabel: 'Reading the Account', SyncedVaultsPagePreviewChoiceIcon: Hourglass, previewSyncedVaultsPageStep: 'reading-account' },
  {
    syncedVaultsPagePreviewChoiceKey: 'signed-in-with-plan',
    syncedVaultsPagePreviewChoiceLabel: 'Signed In with a Plan',
    SyncedVaultsPagePreviewChoiceIcon: BadgeCheck,
    syncedVaultsPagePreviewGroupHeading: 'Synced Vaults · Account',
    previewSyncedVaultsPageStep: 'synced-vault-list',
    previewSyncSubscriptionState: 'active',
    previewVaultList: 'to-download',
    isPreviewSyncPageSignedInWithPlan: true,
  },
  {
    syncedVaultsPagePreviewChoiceKey: 'no-subscription',
    syncedVaultsPagePreviewChoiceLabel: 'No Subscription',
    SyncedVaultsPagePreviewChoiceIcon: ReceiptText,
    previewSyncedVaultsPageStep: 'no-subscription',
    previewSyncSubscriptionState: 'not-subscribed',
  },
  {
    syncedVaultsPagePreviewChoiceKey: 'subscription-held',
    syncedVaultsPagePreviewChoiceLabel: 'Subscription Ended',
    SyncedVaultsPagePreviewChoiceIcon: TimerOff,
    previewSyncedVaultsPageStep: 'subscription-held',
    previewSyncSubscriptionState: 'ended-held',
  },
  {
    syncedVaultsPagePreviewChoiceKey: 'account-banned',
    syncedVaultsPagePreviewChoiceLabel: 'Account Closed',
    SyncedVaultsPagePreviewChoiceIcon: Ban,
    previewSyncedVaultsPageStep: 'account-banned',
    previewSyncSubscriptionState: 'active',
  },
  {
    syncedVaultsPagePreviewChoiceKey: 'vault-list-reading',
    syncedVaultsPagePreviewChoiceLabel: 'Reading the Vaults',
    SyncedVaultsPagePreviewChoiceIcon: Hourglass,
    syncedVaultsPagePreviewGroupHeading: 'Synced Vaults · Vault List',
    previewSyncedVaultsPageStep: 'synced-vault-list',
    previewSyncSubscriptionState: 'active',
    previewVaultList: 'reading',
  },
  {
    syncedVaultsPagePreviewChoiceKey: 'vault-list-to-download',
    syncedVaultsPagePreviewChoiceLabel: 'Several to Download',
    SyncedVaultsPagePreviewChoiceIcon: ListChecks,
    previewSyncedVaultsPageStep: 'synced-vault-list',
    previewSyncSubscriptionState: 'active',
    previewVaultList: 'to-download',
  },
  {
    syncedVaultsPagePreviewChoiceKey: 'vault-list-end-to-end-passphrase',
    syncedVaultsPagePreviewChoiceLabel: 'End-to-End Asks Its Passphrase',
    SyncedVaultsPagePreviewChoiceIcon: Lock,
    previewSyncedVaultsPageStep: 'synced-vault-list',
    previewSyncSubscriptionState: 'active',
    previewVaultList: 'to-download',
    isPreviewEndToEndVaultChosen: true,
  },
  {
    syncedVaultsPagePreviewChoiceKey: 'vault-list-end-to-end-unlocked',
    syncedVaultsPagePreviewChoiceLabel: 'End-to-End Unlocked Here',
    SyncedVaultsPagePreviewChoiceIcon: LockOpen,
    previewSyncedVaultsPageStep: 'synced-vault-list',
    previewSyncSubscriptionState: 'active',
    previewVaultList: 'to-download-end-to-end-unlocked',
    isPreviewEndToEndVaultChosen: true,
  },
  {
    syncedVaultsPagePreviewChoiceKey: 'vault-list-read-only',
    syncedVaultsPagePreviewChoiceLabel: 'Read-Only After It Ended',
    SyncedVaultsPagePreviewChoiceIcon: CloudCheck,
    previewSyncedVaultsPageStep: 'synced-vault-list',
    previewSyncSubscriptionState: 'ended-read-only',
    previewVaultList: 'to-download',
  },
  {
    syncedVaultsPagePreviewChoiceKey: 'vault-list-all-on-this-device',
    syncedVaultsPagePreviewChoiceLabel: 'All on This Device',
    SyncedVaultsPagePreviewChoiceIcon: FolderCheck,
    previewSyncedVaultsPageStep: 'synced-vault-list',
    previewSyncSubscriptionState: 'active',
    previewVaultList: 'all-on-this-device',
  },
  {
    syncedVaultsPagePreviewChoiceKey: 'vault-list-none-yet',
    syncedVaultsPagePreviewChoiceLabel: 'No Synced Vaults Yet',
    SyncedVaultsPagePreviewChoiceIcon: FolderX,
    previewSyncedVaultsPageStep: 'synced-vault-list',
    previewSyncSubscriptionState: 'active',
    previewVaultList: 'none-yet',
  },
  {
    syncedVaultsPagePreviewChoiceKey: 'vault-list-read-failed',
    syncedVaultsPagePreviewChoiceLabel: 'Couldn’t Read the Vaults',
    SyncedVaultsPagePreviewChoiceIcon: CircleAlert,
    previewSyncedVaultsPageStep: 'synced-vault-list',
    previewSyncSubscriptionState: 'active',
    previewVaultList: 'read-failed',
  },
  {
    syncedVaultsPagePreviewChoiceKey: 'account-banned-sign-out-running',
    syncedVaultsPagePreviewChoiceLabel: 'Account Closed, Signing Out',
    SyncedVaultsPagePreviewChoiceIcon: Hourglass,
    syncedVaultsPagePreviewGroupHeading: 'Synced Vaults · Rows and Actions',
    previewSyncedVaultsPageStep: 'account-banned',
    previewSyncSubscriptionState: 'active',
    buildPreviewSyncedVaultsPageExtras: () => ({ previewSyncedVaultsPageActionLook: { isSyncedVaultsPageActionRunning: true, syncedVaultsPageActionWords: null } }),
  },
  {
    syncedVaultsPagePreviewChoiceKey: 'account-banned-sign-out-failed',
    syncedVaultsPagePreviewChoiceLabel: 'Account Closed, Sign Out Failed',
    SyncedVaultsPagePreviewChoiceIcon: CircleAlert,
    previewSyncedVaultsPageStep: 'account-banned',
    previewSyncSubscriptionState: 'active',
    buildPreviewSyncedVaultsPageExtras: () => ({ previewSyncedVaultsPageActionLook: { isSyncedVaultsPageActionRunning: false, syncedVaultsPageActionWords: papelizSyncPreviewOfflineFailureWords } }),
  },
  {
    syncedVaultsPagePreviewChoiceKey: 'vault-list-browser-only',
    syncedVaultsPagePreviewChoiceLabel: 'Kept in This Browser Only',
    SyncedVaultsPagePreviewChoiceIcon: AppWindow,
    previewSyncedVaultsPageStep: 'synced-vault-list',
    previewSyncSubscriptionState: 'active',
    previewVaultList: 'to-download',
    buildPreviewSyncedVaultsPageExtras: () => ({ isPreviewFolderStorageOff: true }),
  },
  {
    syncedVaultsPagePreviewChoiceKey: 'vault-list-row-downloading',
    syncedVaultsPagePreviewChoiceLabel: 'A Vault Downloading',
    SyncedVaultsPagePreviewChoiceIcon: Download,
    previewSyncedVaultsPageStep: 'synced-vault-list',
    previewSyncSubscriptionState: 'active',
    previewVaultList: 'to-download',
    buildPreviewSyncedVaultsPageExtras: (previewAccountVaults) => ({ previewSyncStartScreenDownloads: buildPreviewSyncStartScreenDownloads(previewAccountVaults, 'downloading') }),
  },
  {
    syncedVaultsPagePreviewChoiceKey: 'vault-list-row-stopped',
    syncedVaultsPagePreviewChoiceLabel: 'A Download Stopped',
    SyncedVaultsPagePreviewChoiceIcon: CircleAlert,
    previewSyncedVaultsPageStep: 'synced-vault-list',
    previewSyncSubscriptionState: 'active',
    previewVaultList: 'to-download',
    buildPreviewSyncedVaultsPageExtras: (previewAccountVaults) => ({ previewSyncStartScreenDownloads: buildPreviewSyncStartScreenDownloads(previewAccountVaults, 'stopped') }),
  },
  {
    syncedVaultsPagePreviewChoiceKey: 'vault-list-row-not-in-recent-vaults',
    syncedVaultsPagePreviewChoiceLabel: 'Here, Not in Recent Vaults',
    SyncedVaultsPagePreviewChoiceIcon: FolderX,
    previewSyncedVaultsPageStep: 'synced-vault-list',
    previewSyncSubscriptionState: 'active',
    previewVaultList: 'all-on-this-device',
    buildPreviewSyncedVaultsPageExtras: (previewAccountVaults) => ({ previewSyncVaultIdsNotInRecentVaults: previewAccountVaults.slice(0, 1).map((accountVault) => accountVault.papelizSyncVaultId) }),
  },
  {
    syncedVaultsPagePreviewChoiceKey: 'vault-list-row-copy-here',
    syncedVaultsPagePreviewChoiceLabel: 'A Copy on This Device',
    SyncedVaultsPagePreviewChoiceIcon: FolderCheck,
    previewSyncedVaultsPageStep: 'synced-vault-list',
    previewSyncSubscriptionState: 'active',
    previewVaultList: 'to-download',
    buildPreviewSyncedVaultsPageExtras: (previewAccountVaults) => ({
      previewSyncVaultCopiesHere: Object.fromEntries(previewAccountVaults.slice(0, 1).map((accountVault) => [accountVault.papelizSyncVaultId, papelizSyncPreviewCopyVaultId])),
    }),
  },
  {
    syncedVaultsPagePreviewChoiceKey: 'vault-list-unlock-running',
    syncedVaultsPagePreviewChoiceLabel: 'Unlocking',
    SyncedVaultsPagePreviewChoiceIcon: Hourglass,
    previewSyncedVaultsPageStep: 'synced-vault-list',
    previewSyncSubscriptionState: 'active',
    previewVaultList: 'to-download',
    isPreviewEndToEndVaultChosen: true,
    buildPreviewSyncedVaultsPageExtras: () => ({ previewSyncedVaultsPageActionLook: { isSyncedVaultsPageActionRunning: true, syncedVaultsPageActionWords: null } }),
  },
  {
    syncedVaultsPagePreviewChoiceKey: 'vault-list-unlock-pressed-without-passphrase',
    syncedVaultsPagePreviewChoiceLabel: 'Unlock Pressed With No Passphrase',
    SyncedVaultsPagePreviewChoiceIcon: Lock,
    previewSyncedVaultsPageStep: 'synced-vault-list',
    previewSyncSubscriptionState: 'active',
    previewVaultList: 'to-download',
    isPreviewEndToEndVaultChosen: true,
    buildPreviewSyncedVaultsPageExtras: () => ({ isPreviewSyncVaultPassphraseMissingShown: true }),
  },
  {
    syncedVaultsPagePreviewChoiceKey: 'vault-list-unlock-wrong-passphrase',
    syncedVaultsPagePreviewChoiceLabel: 'Wrong Passphrase',
    SyncedVaultsPagePreviewChoiceIcon: Lock,
    previewSyncedVaultsPageStep: 'synced-vault-list',
    previewSyncSubscriptionState: 'active',
    previewVaultList: 'to-download',
    isPreviewEndToEndVaultChosen: true,
    buildPreviewSyncedVaultsPageExtras: () => ({
      previewSyncedVaultsPageActionLook: {
        isSyncedVaultsPageActionRunning: false,
        syncedVaultsPageActionWords: describePapelizSyncActionFailureNow({ syncActionOutcome: 'failed', syncActionFailureKind: 'wrong-passphrase', syncActionFailureMessage: '', syncRetryAt: null }),
      },
    }),
  },
  {
    syncedVaultsPagePreviewChoiceKey: 'vault-list-download-running',
    syncedVaultsPagePreviewChoiceLabel: 'Download Starting',
    SyncedVaultsPagePreviewChoiceIcon: Hourglass,
    previewSyncedVaultsPageStep: 'synced-vault-list',
    previewSyncSubscriptionState: 'active',
    previewVaultList: 'to-download',
    buildPreviewSyncedVaultsPageExtras: () => ({ previewSyncedVaultsPageActionLook: { isSyncedVaultsPageActionRunning: true, syncedVaultsPageActionWords: null } }),
  },
  {
    syncedVaultsPagePreviewChoiceKey: 'vault-list-folder-refused',
    syncedVaultsPagePreviewChoiceLabel: 'Folder Not Empty',
    SyncedVaultsPagePreviewChoiceIcon: FolderX,
    previewSyncedVaultsPageStep: 'synced-vault-list',
    previewSyncSubscriptionState: 'active',
    previewVaultList: 'to-download',
    buildPreviewSyncedVaultsPageExtras: () => ({
      previewSyncedVaultsPageActionLook: {
        isSyncedVaultsPageActionRunning: false,
        syncedVaultsPageActionWords: '“Old notes” isn’t empty. Pick an empty folder, or make a new one in the folder window.',
      },
    }),
  },
]

// The words an action that couldn't reach Sync fails with.
const papelizSyncPreviewOfflineFailureWords = describePapelizSyncActionFailureNow({ syncActionOutcome: 'failed', syncActionFailureKind: 'offline', syncActionFailureMessage: '', syncRetryAt: null })

// The made-up vault a copy came down as; nothing on this device has it.
const papelizSyncPreviewCopyVaultId = 'papeliz-eye-previewer-synced-vault-copy'

// The first made-up vault downloading from the start screen, part of the way, or stopped.
function buildPreviewSyncStartScreenDownloads(previewAccountVaults: readonly PapelizSyncAccountVaultReading[], previewDownloadStage: 'downloading' | 'stopped'): PapelizSyncStartScreenDownload[] {
  return previewAccountVaults.slice(0, 1).map((accountVault) => ({
    papelizVaultId: `papeliz-eye-previewer-download-${accountVault.papelizSyncVaultId}`,
    papelizSyncVaultId: accountVault.papelizSyncVaultId,
    papelizVaultDisplayName: accountVault.syncVaultName,
    isSyncDownloadCopyOnly: false,
    syncStartScreenDownloadStage: previewDownloadStage,
    syncTransferredFileCount: 12,
    syncTransferFileCount: 40,
    syncStartScreenDownloadStopWords: previewDownloadStage === 'stopped' ? papelizSyncPreviewOfflineFailureWords : null,
  }))
}

const papelizSyncPreviewDayMilliseconds = 24 * 60 * 60_000

function buildPreviewSyncAccountReading(previewSyncSubscriptionState: PapelizSyncSubscriptionState, currentTime: number): PapelizSyncAccountReading {
  return {
    papelizSyncAccountId: 'preview-sync-account',
    papelizSyncStoragePlace: 'apac',
    syncPlanName: previewSyncSubscriptionState === 'not-subscribed' ? null : 'plus',
    syncSubscriptionState: previewSyncSubscriptionState,
    syncSubscriptionRenewsAt: previewSyncSubscriptionState === 'active' ? currentTime + 20 * papelizSyncPreviewDayMilliseconds : null,
    syncSubscriptionEndsAt: previewSyncSubscriptionState.startsWith('ended-') ? currentTime - 3 * papelizSyncPreviewDayMilliseconds : null,
    syncReadOnlyUntil: previewSyncSubscriptionState === 'ended-read-only' ? currentTime + 27 * papelizSyncPreviewDayMilliseconds : null,
    // Read-only for 27 more days, then kept until day 87; held, kept until day 57.
    syncSyncedCopyDeletedAt:
      previewSyncSubscriptionState === 'ended-held'
        ? currentTime + 57 * papelizSyncPreviewDayMilliseconds
        : previewSyncSubscriptionState === 'ended-read-only'
          ? currentTime + 87 * papelizSyncPreviewDayMilliseconds
          : null,
    syncVisiblePlanLimits: null,
    syncStorageUsedByteLength: 0,
    syncedVaultCount: 3,
    isSyncAccountPaused: false,
    syncAccountReadAt: currentTime,
  }
}

function buildPreviewAccountVaultsOutcome(previewVaultList: PapelizSyncSyncedVaultsPagePreviewVaultList | undefined, currentTime: number): PapelizSyncSyncedVaultsPagePreview['previewAccountVaultsOutcome'] {
  if (previewVaultList === undefined || previewVaultList === 'reading') return null
  if (previewVaultList === 'read-failed') {
    return { syncActionOutcome: 'failed', syncActionFailureKind: 'offline', syncActionFailureMessage: 'Preview: offline', syncRetryAt: null }
  }
  if (previewVaultList === 'none-yet') return { syncActionOutcome: 'done', syncActionDoneValue: [] }
  const previewAccountVaults = listPapelizSyncFakeNewDeviceAccountVaultReadings(currentTime, previewVaultList === 'all-on-this-device')
  return {
    syncActionOutcome: 'done',
    syncActionDoneValue:
      previewVaultList === 'to-download-end-to-end-unlocked' ? previewAccountVaults.map((accountVault) => ({ ...accountVault, syncVaultLockState: 'unlocked' })) : previewAccountVaults,
  }
}

// The made-up list's End-to-end vault, for the choices that pick it.
function readPreviewEndToEndVaultId(previewAccountVaultsOutcome: PapelizSyncSyncedVaultsPagePreview['previewAccountVaultsOutcome']): string | null {
  if (previewAccountVaultsOutcome?.syncActionOutcome !== 'done') return null
  return previewAccountVaultsOutcome.syncActionDoneValue.find((accountVault) => accountVault.syncVaultEncryptionKind === 'end-to-end')?.papelizSyncVaultId ?? null
}

let syncedVaultsPagePreviewCount = 0

// The sign-in page's made-up address, shown and copied, never opened.
const papelizSyncPreviewSignInPageUrl = 'https://sync.papeliz.app/sign-in?from=papeliz&preview=1'

// The Synced Vaults page's rows in the top bar's previewer on the start screen (development builds only,
// papeliz-top-bar-previewer-button.tsx): each of the page's states, under its group headings. A
// pick opens the page in that state with made-up account and vaults, after `onSyncedVaultsPagePreviewHold`
// lets the previewer put any other page it holds back to live.
export function usePapelizSyncSyncedVaultsPagePreviewerMenuItems(onSyncedVaultsPagePreviewHold: () => void): PapelizPopoverMenuItem[] {
  const heldSyncedVaultsPagePreview = usePapelizSyncSyncedVaultsPagePreviewStore((syncedVaultsPagePreviewState) => syncedVaultsPagePreviewState.heldSyncedVaultsPagePreview)
  return papelizSyncSyncedVaultsPagePreviewerChoices.map(
    (previewerChoice): PapelizPopoverMenuItem => ({
      menuItemKey: previewerChoice.syncedVaultsPagePreviewChoiceKey,
      menuItemLabel: previewerChoice.syncedVaultsPagePreviewChoiceLabel,
      MenuItemIcon: previewerChoice.SyncedVaultsPagePreviewChoiceIcon,
      menuItemGroupHeading: previewerChoice.syncedVaultsPagePreviewGroupHeading,
      isMenuItemChecked: heldSyncedVaultsPagePreview?.syncedVaultsPagePreviewChoiceKey === previewerChoice.syncedVaultsPagePreviewChoiceKey,
      onMenuItemSelect: () => {
        onSyncedVaultsPagePreviewHold()
        if (previewerChoice.isPreviewSyncPageSignedInWithPlan === true) void holdPapelizSyncPagePreview('signed-in-with-plan')
        else returnPapelizSyncEnginePreviewToLive()
        const currentTime = Date.now()
        syncedVaultsPagePreviewCount += 1
        const previewAccountVaultsOutcome = buildPreviewAccountVaultsOutcome(previewerChoice.previewVaultList, currentTime)
        // Sync's flow for the sign-in steps, put back when the preview ends.
        const { waitingSyncSignInPageUrl, blockedSyncSignInPageUrl, syncSignInFailure } = usePapelizSyncFlowStore.getState()
        if (previewerChoice.previewSyncSignInFlow === 'tab-blocked') {
          usePapelizSyncFlowStore.setState({ waitingSyncSignInPageUrl: papelizSyncPreviewSignInPageUrl, blockedSyncSignInPageUrl: papelizSyncPreviewSignInPageUrl })
        }
        if (previewerChoice.previewSyncSignInFlow === 'did-not-finish') {
          usePapelizSyncFlowStore.setState({
            syncSignInFailure: { syncSignInFailureWords: describePapelizSyncSignInFailure('', 'service-error'), syncSignInStartPlace: 'synced-vaults-page' },
          })
        }
        usePapelizSyncSyncedVaultsPagePreviewStore.setState({
          heldSyncedVaultsPagePreview: {
            syncedVaultsPagePreviewNumber: syncedVaultsPagePreviewCount,
            syncedVaultsPagePreviewChoiceKey: previewerChoice.syncedVaultsPagePreviewChoiceKey,
            previewSyncedVaultsPageStep: previewerChoice.previewSyncedVaultsPageStep,
            previewSyncAccount:
              previewerChoice.previewSyncSubscriptionState === undefined ? null : buildPreviewSyncAccountReading(previewerChoice.previewSyncSubscriptionState, currentTime),
            previewAccountVaultsOutcome,
            previewChosenPapelizSyncVaultId: previewerChoice.isPreviewEndToEndVaultChosen === true ? readPreviewEndToEndVaultId(previewAccountVaultsOutcome) : null,
            ...(previewerChoice.previewSyncSignInFlow === undefined
              ? {}
              : { putBackAfterSyncedVaultsPagePreview: () => usePapelizSyncFlowStore.setState({ waitingSyncSignInPageUrl, blockedSyncSignInPageUrl, syncSignInFailure }) }),
            ...previewerChoice.buildPreviewSyncedVaultsPageExtras?.(previewAccountVaultsOutcome?.syncActionOutcome === 'done' ? previewAccountVaultsOutcome.syncActionDoneValue : []),
          },
        })
      },
    }),
  )
}
