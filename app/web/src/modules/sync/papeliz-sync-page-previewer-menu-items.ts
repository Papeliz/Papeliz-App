import { Ban, CircleAlert, CircleCheck, CircleUserRound, CloudOff, Hourglass, MonitorCheck, MonitorSmartphone, MonitorX, type LucideIcon } from 'lucide-react'
import type { PapelizPopoverMenuItem } from '../ui/papeliz-popover-menu'
import {
  buildPapelizSyncFakeEngineDeviceLimitOutcome,
  createPapelizSyncFakeEngine,
  papelizSyncFakeEngineWorkLaptopSwapHandle,
  type PapelizSyncFakeEngineScenario,
} from './papeliz-sync-fake-engine'
import { swapPapelizSyncDeviceForSignIn, usePapelizSyncFlowStore } from './papeliz-sync-flow-store'
import type { PapelizSyncPlanChangeReading } from './papeliz-sync-engine-contract'
import {
  returnPapelizSyncEnginePreviewToLive,
  usePapelizSyncEnginePreviewStore,
  type PapelizSyncActionPreviewKind,
  type PapelizSyncActionPreviewLook,
} from './papeliz-sync-engine-preview-store'
import { papelizSyncBlockedNewTabWords } from './papeliz-sync-new-tab'
import { requestPapelizSettingsGearPage } from '../workspace/papeliz-settings-gear-page-request-store'
import { describePapelizSyncActionFailureNow, describePapelizSyncSignInFailure } from './papeliz-sync-screen-words'
import { requestPapelizSettingsGearSyncPage, usePapelizSyncSettingsGearRequestStore } from './papeliz-sync-settings-gear-request-store'

// The gear's Sync page states the previewer can hold:
// - `signed-in-with-plan`: signed in on an account with an active Plus plan (the Synced Vaults page's Signed In
//   with a Plan holds it beside that page's own state).
// - `device-limit-step`: a sign-in refused at Free's two devices, the step listing them.
// - `device-limit-remove-confirm`: the step's Remove Device? confirm, for Work Laptop.
// - `device-limit-swap-running`: the confirm, for Work Laptop, with Remove running.
// - `device-limit-swapped-signed-in`: Work Laptop removed and this device signed in, with the line naming it.
export type PapelizSyncPagePreviewChoiceKey = 'signed-in-with-plan' | 'device-limit-step' | 'device-limit-remove-confirm' | 'device-limit-swap-running' | 'device-limit-swapped-signed-in'

// The name the fake's device-limit sign-in gives Work Laptop's row.
const papelizSyncPreviewWorkLaptopDeviceName = 'Work Laptop'

// Each device-limit state's menu row: its words and icon, under the Sync page's own heading.
const papelizSyncPagePreviewerChoices: ReadonlyArray<{
  syncPagePreviewChoiceKey: PapelizSyncPagePreviewChoiceKey
  syncPagePreviewChoiceLabel: string
  SyncPagePreviewChoiceIcon: LucideIcon
  syncPagePreviewGroupHeading?: string
}> = [
  {
    syncPagePreviewChoiceKey: 'device-limit-step',
    syncPagePreviewChoiceLabel: 'Free Syncs 2 Devices',
    SyncPagePreviewChoiceIcon: MonitorSmartphone,
    syncPagePreviewGroupHeading: 'Sync · Signing In',
  },
  { syncPagePreviewChoiceKey: 'device-limit-remove-confirm', syncPagePreviewChoiceLabel: 'Remove Device?', SyncPagePreviewChoiceIcon: MonitorX },
  { syncPagePreviewChoiceKey: 'device-limit-swap-running', syncPagePreviewChoiceLabel: 'Removing a Device', SyncPagePreviewChoiceIcon: Hourglass },
  { syncPagePreviewChoiceKey: 'device-limit-swapped-signed-in', syncPagePreviewChoiceLabel: 'Signed In · Device Removed', SyncPagePreviewChoiceIcon: MonitorCheck },
]

let syncPagePreviewCount = 0

// Holds the gear's Sync page in a state, on the dev server's fake engine in the scenario that draws it. The
// fake keeps nothing between page loads here, so the live fake (`?papeliz-sync-fake-engine=`) is left as it
// was. The device-limit states end the fake's sign-in as its `device-limit-reached` scenario does, and open
// the gear on Sync, where the step shows.
export async function holdPapelizSyncPagePreview(syncPagePreviewChoiceKey: PapelizSyncPagePreviewChoiceKey): Promise<void> {
  returnPapelizSyncEnginePreviewToLive()
  const isDeviceLimitPreview = syncPagePreviewChoiceKey !== 'signed-in-with-plan'
  const previewFakeEngineScenario: PapelizSyncFakeEngineScenario = isDeviceLimitPreview ? 'device-limit-reached' : 'on'
  const previewPapelizSyncEngine = createPapelizSyncFakeEngine({
    fakeEngineScenario: previewFakeEngineScenario,
    fakeCallDelayMilliseconds: 350,
    fakeOtherTabFinishMilliseconds: null,
    fakeEngineKeptStateStorage: null,
  })
  syncPagePreviewCount += 1
  const syncEnginePreviewNumber = syncPagePreviewCount
  usePapelizSyncEnginePreviewStore.setState({
    heldSyncEnginePreview: {
      syncEnginePreviewNumber,
      syncEnginePreviewChoiceKey: syncPagePreviewChoiceKey,
      previewPapelizSyncEngine,
      previewSyncDeviceSwapHandleToConfirm:
        syncPagePreviewChoiceKey === 'device-limit-remove-confirm' || syncPagePreviewChoiceKey === 'device-limit-swap-running' ? papelizSyncFakeEngineWorkLaptopSwapHandle : null,
      ...(syncPagePreviewChoiceKey === 'device-limit-swap-running' ? { previewSyncActionLook: { syncActionPreviewKind: 'device-swap' as const, syncActionPreviewFailureWords: null } } : {}),
    },
  })
  if (!isDeviceLimitPreview) return
  const isThisPreviewStillHeld = () => usePapelizSyncEnginePreviewStore.getState().heldSyncEnginePreview?.syncEnginePreviewNumber === syncEnginePreviewNumber
  const previewSyncSignInAttempt = previewPapelizSyncEngine.startSyncSignIn({ papelizSyncStoragePlaceForNewAccount: null })
  previewPapelizSyncEngine.finishFakeSyncSignIn(buildPapelizSyncFakeEngineDeviceLimitOutcome(Date.now()))
  const previewSyncSignInOutcome = await previewSyncSignInAttempt.syncSignInOutcome
  if (!isThisPreviewStillHeld() || previewSyncSignInOutcome.syncSignInOutcome !== 'device-limit-reached') return
  usePapelizSyncFlowStore.setState({ syncDeviceLimit: previewSyncSignInOutcome.syncDeviceLimit, syncDeviceSwapRemovedDeviceName: null })
  requestPapelizSettingsGearSyncPage()
  if (syncPagePreviewChoiceKey !== 'device-limit-swapped-signed-in') return
  // Remove Device for Work Laptop, through the step's own swap. The fake answers after its call delay, once the
  // page is open, so the line naming it shows as it does after a real swap.
  await swapPapelizSyncDeviceForSignIn(previewPapelizSyncEngine, papelizSyncFakeEngineWorkLaptopSwapHandle, papelizSyncPreviewWorkLaptopDeviceName)
}

// The gear's Sync page's rows in the top bar's previewer on the start screen (development builds only,
// papeliz-top-bar-previewer-button.tsx): its device-limit states under "Sync · Signing In". A pick holds
// the page in that state after `onSyncPagePreviewHold` lets the previewer put the pages it holds back to live.
export function usePapelizSyncPagePreviewerMenuItems(onSyncPagePreviewHold: () => void): PapelizPopoverMenuItem[] {
  const heldSyncEnginePreviewChoiceKey = usePapelizSyncEnginePreviewStore((syncEnginePreviewState) => syncEnginePreviewState.heldSyncEnginePreview?.syncEnginePreviewChoiceKey ?? null)
  return papelizSyncPagePreviewerChoices.map(
    (previewerChoice): PapelizPopoverMenuItem => ({
      menuItemKey: `sync-page-${previewerChoice.syncPagePreviewChoiceKey}`,
      menuItemLabel: previewerChoice.syncPagePreviewChoiceLabel,
      MenuItemIcon: previewerChoice.SyncPagePreviewChoiceIcon,
      menuItemGroupHeading: previewerChoice.syncPagePreviewGroupHeading,
      isMenuItemChecked: heldSyncEnginePreviewChoiceKey === previewerChoice.syncPagePreviewChoiceKey,
      onMenuItemSelect: () => {
        onSyncPagePreviewHold()
        void holdPapelizSyncPagePreview(previewerChoice.syncPagePreviewChoiceKey)
      },
    }),
  )
}

// ---- The gear's Sync and Account pages in their other looks, on the made-up engine ----

// Each look: the page it shows, the engine's scenario, and what's set on top of it (the account as read, the sign-in,
// the flow's waiting sign-in, a sign-in that didn't finish, the plans' list, a plan picked on the website).
export type PapelizSyncPagesPreviewLookKey =
  | 'gate-loading-sync-page'
  | 'gate-failed-sync-page'
  | 'gate-loading-account-page'
  | 'gate-failed-account-page'
  | 'waiting-sync-page'
  | 'tab-blocked-sync-page'
  | 'did-not-finish-sync-page'
  | 'did-not-finish-plan-offers'
  | 'waiting-account-page'
  | 'tab-blocked-account-page'
  | 'did-not-finish-account-page'
  | 'device-removed-account-page'
  | 'device-swap-refused'
  | 'reading-account-sync-page'
  | 'reading-account-account-page'
  | 'no-plan'
  | 'synced-copy-deleted'
  | 'payment-due'
  | 'plan-ending'
  | 'paused-by-papeliz'
  | 'plans-loading'
  | 'plans-failed'
  | 'plan-picked-on-website'
  | 'subscribe-sign-in'
  | 'subscribe-waiting'
  | 'subscribe-sign-in-failed'
  | 'subscribe-ready-for-checkout'
  | 'subscribe-checking-out'
  | 'subscribe-checkout-failed'
  | 'turn-on-on-start-screen'
  | 'plan-asking'
  | 'plan-asking-failed'
  | 'plan-other-period-asking'
  | 'plan-confirming'
  | 'plan-confirm-failed'
  | 'plans-manage-blocked'
  | 'plans-manage-failed'
  | 'account-page-sign-out-running'
  | 'account-page-sign-out-failed'
  | 'account-page-manage-blocked'

const papelizSyncPagesPreviewLookChoices: ReadonlyArray<{
  syncPagesPreviewLookKey: PapelizSyncPagesPreviewLookKey
  syncPagesPreviewLookLabel: string
  SyncPagesPreviewLookIcon: LucideIcon
  syncPagesPreviewGroupHeading?: string
}> = [
  { syncPagesPreviewLookKey: 'gate-loading-sync-page', syncPagesPreviewLookLabel: 'Sync Page Loading', SyncPagesPreviewLookIcon: Hourglass, syncPagesPreviewGroupHeading: 'Sync Pages · Loading' },
  { syncPagesPreviewLookKey: 'gate-failed-sync-page', syncPagesPreviewLookLabel: 'Sync Page Didn’t Load', SyncPagesPreviewLookIcon: CloudOff },
  { syncPagesPreviewLookKey: 'gate-loading-account-page', syncPagesPreviewLookLabel: 'Account Page Loading', SyncPagesPreviewLookIcon: Hourglass },
  { syncPagesPreviewLookKey: 'gate-failed-account-page', syncPagesPreviewLookLabel: 'Account Page Didn’t Load', SyncPagesPreviewLookIcon: CloudOff },
  { syncPagesPreviewLookKey: 'waiting-sync-page', syncPagesPreviewLookLabel: 'Sync: Waiting for Sign-In', SyncPagesPreviewLookIcon: Hourglass, syncPagesPreviewGroupHeading: 'Sync Pages · Signing In' },
  { syncPagesPreviewLookKey: 'tab-blocked-sync-page', syncPagesPreviewLookLabel: 'Sync: Tab Blocked', SyncPagesPreviewLookIcon: Ban },
  { syncPagesPreviewLookKey: 'did-not-finish-sync-page', syncPagesPreviewLookLabel: 'Sync: Sign-In Didn’t Finish', SyncPagesPreviewLookIcon: CircleAlert },
  { syncPagesPreviewLookKey: 'did-not-finish-plan-offers', syncPagesPreviewLookLabel: 'Plans: Sign-In Didn’t Finish', SyncPagesPreviewLookIcon: CircleAlert },
  { syncPagesPreviewLookKey: 'waiting-account-page', syncPagesPreviewLookLabel: 'Account: Waiting for Sign-In', SyncPagesPreviewLookIcon: Hourglass },
  { syncPagesPreviewLookKey: 'tab-blocked-account-page', syncPagesPreviewLookLabel: 'Account: Tab Blocked', SyncPagesPreviewLookIcon: Ban },
  { syncPagesPreviewLookKey: 'did-not-finish-account-page', syncPagesPreviewLookLabel: 'Account: Sign-In Didn’t Finish', SyncPagesPreviewLookIcon: CircleAlert },
  { syncPagesPreviewLookKey: 'device-removed-account-page', syncPagesPreviewLookLabel: 'Account: Device Removed', SyncPagesPreviewLookIcon: MonitorX },
  { syncPagesPreviewLookKey: 'device-swap-refused', syncPagesPreviewLookLabel: 'Device Swap Refused', SyncPagesPreviewLookIcon: MonitorX },
  { syncPagesPreviewLookKey: 'reading-account-sync-page', syncPagesPreviewLookLabel: 'Sync: Reading Your Account', SyncPagesPreviewLookIcon: Hourglass, syncPagesPreviewGroupHeading: 'Sync Pages · Account and Plan' },
  { syncPagesPreviewLookKey: 'reading-account-account-page', syncPagesPreviewLookLabel: 'Account: Reading Your Subscription', SyncPagesPreviewLookIcon: Hourglass },
  { syncPagesPreviewLookKey: 'no-plan', syncPagesPreviewLookLabel: 'Signed In, No Plan', SyncPagesPreviewLookIcon: CircleAlert },
  { syncPagesPreviewLookKey: 'synced-copy-deleted', syncPagesPreviewLookLabel: 'Back on Free, Copy Deleted', SyncPagesPreviewLookIcon: CloudOff },
  { syncPagesPreviewLookKey: 'payment-due', syncPagesPreviewLookLabel: 'Payment Didn’t Go Through', SyncPagesPreviewLookIcon: CircleAlert },
  { syncPagesPreviewLookKey: 'plan-ending', syncPagesPreviewLookLabel: 'Plan Ends on a Day', SyncPagesPreviewLookIcon: Hourglass },
  { syncPagesPreviewLookKey: 'paused-by-papeliz', syncPagesPreviewLookLabel: 'Uploads Paused by Papeliz', SyncPagesPreviewLookIcon: Ban },
  { syncPagesPreviewLookKey: 'plans-loading', syncPagesPreviewLookLabel: 'Plans Loading', SyncPagesPreviewLookIcon: Hourglass },
  { syncPagesPreviewLookKey: 'plans-failed', syncPagesPreviewLookLabel: 'Plans Didn’t Load', SyncPagesPreviewLookIcon: CloudOff },
  { syncPagesPreviewLookKey: 'plan-picked-on-website', syncPagesPreviewLookLabel: 'Plan Picked on the Website', SyncPagesPreviewLookIcon: CircleCheck },
  { syncPagesPreviewLookKey: 'subscribe-sign-in', syncPagesPreviewLookLabel: 'Sign In to Subscribe', SyncPagesPreviewLookIcon: CircleUserRound, syncPagesPreviewGroupHeading: 'Sync Pages · Subscribe' },
  { syncPagesPreviewLookKey: 'subscribe-waiting', syncPagesPreviewLookLabel: 'Waiting for Sign-In', SyncPagesPreviewLookIcon: Hourglass },
  { syncPagesPreviewLookKey: 'subscribe-sign-in-failed', syncPagesPreviewLookLabel: 'Sign-In Didn’t Finish', SyncPagesPreviewLookIcon: CircleAlert },
  { syncPagesPreviewLookKey: 'subscribe-ready-for-checkout', syncPagesPreviewLookLabel: 'Signed In, Now Check Out', SyncPagesPreviewLookIcon: CircleCheck },
  { syncPagesPreviewLookKey: 'subscribe-checking-out', syncPagesPreviewLookLabel: 'Finish Checkout in the New Tab', SyncPagesPreviewLookIcon: Hourglass },
  { syncPagesPreviewLookKey: 'subscribe-checkout-failed', syncPagesPreviewLookLabel: 'Checkout Didn’t Open', SyncPagesPreviewLookIcon: CircleAlert },
  { syncPagesPreviewLookKey: 'turn-on-on-start-screen', syncPagesPreviewLookLabel: 'Turn On Sync, No Vault Open', SyncPagesPreviewLookIcon: CircleAlert },
  { syncPagesPreviewLookKey: 'plan-asking', syncPagesPreviewLookLabel: 'Plans: A Card Asking', SyncPagesPreviewLookIcon: Hourglass, syncPagesPreviewGroupHeading: 'Sync Pages · Actions' },
  { syncPagesPreviewLookKey: 'plan-asking-failed', syncPagesPreviewLookLabel: 'Plans: Asking Failed', SyncPagesPreviewLookIcon: CircleAlert },
  { syncPagesPreviewLookKey: 'plan-other-period-asking', syncPagesPreviewLookLabel: 'Plans: Asking About the Other Period', SyncPagesPreviewLookIcon: Hourglass },
  { syncPagesPreviewLookKey: 'plan-confirming', syncPagesPreviewLookLabel: 'Plans: Confirming', SyncPagesPreviewLookIcon: Hourglass },
  { syncPagesPreviewLookKey: 'plan-confirm-failed', syncPagesPreviewLookLabel: 'Plans: Confirming Failed', SyncPagesPreviewLookIcon: CircleAlert },
  { syncPagesPreviewLookKey: 'plans-manage-blocked', syncPagesPreviewLookLabel: 'Plans: Manage Tab Blocked', SyncPagesPreviewLookIcon: Ban },
  { syncPagesPreviewLookKey: 'plans-manage-failed', syncPagesPreviewLookLabel: 'Plans: Manage Failed', SyncPagesPreviewLookIcon: CircleAlert },
  { syncPagesPreviewLookKey: 'account-page-sign-out-running', syncPagesPreviewLookLabel: 'Account: Signing Out', SyncPagesPreviewLookIcon: Hourglass },
  { syncPagesPreviewLookKey: 'account-page-sign-out-failed', syncPagesPreviewLookLabel: 'Account: Sign Out Failed', SyncPagesPreviewLookIcon: CircleAlert },
  { syncPagesPreviewLookKey: 'account-page-manage-blocked', syncPagesPreviewLookLabel: 'Account: Manage Tab Blocked', SyncPagesPreviewLookIcon: Ban },
]

// The sign-in page's made-up address, shown and copied, never opened.
const papelizSyncPagesPreviewSignInPageUrl = 'https://sync.papeliz.app/sign-in?from=papeliz&preview=1'

const papelizSyncPagesPreviewDayMilliseconds = 24 * 60 * 60 * 1000

// The words an action that couldn't reach Sync fails with.
const papelizSyncPagesPreviewOfflineFailureWords = describePapelizSyncActionFailureNow({ syncActionOutcome: 'failed', syncActionFailureKind: 'offline', syncActionFailureMessage: '', syncRetryAt: null })

// Asked about from Plus: Pro, billed yearly, charging nothing yet.
const papelizSyncPagesPreviewPlanChangeReading: PapelizSyncPlanChangeReading = {
  syncPlanChangeKind: 'upgrade',
  nextSyncPlanName: 'pro',
  nextSyncBillingPeriod: 'yearly',
  syncPlanChangeTakesEffectAt: null,
  syncStorageOverByteLength: 0,
  syncedVaultOverCount: 0,
  isSyncPlanChanged: false,
}

// Each action look's action, and how it stands: running, failed, or its new tab blocked.
const papelizSyncPagesPreviewActionLooks: Partial<Record<PapelizSyncPagesPreviewLookKey, { syncActionPreviewKind: PapelizSyncActionPreviewKind; syncActionStanding: 'running' | 'failed' | 'tab-blocked' }>> = {
  'plan-asking': { syncActionPreviewKind: 'plan-change-asking', syncActionStanding: 'running' },
  'plan-asking-failed': { syncActionPreviewKind: 'plan-change-asking', syncActionStanding: 'failed' },
  'plan-other-period-asking': { syncActionPreviewKind: 'plan-change-other-period-asking', syncActionStanding: 'running' },
  'plan-confirming': { syncActionPreviewKind: 'plan-change-confirming', syncActionStanding: 'running' },
  'plan-confirm-failed': { syncActionPreviewKind: 'plan-change-confirming', syncActionStanding: 'failed' },
  'plans-manage-blocked': { syncActionPreviewKind: 'manage-subscription', syncActionStanding: 'tab-blocked' },
  'plans-manage-failed': { syncActionPreviewKind: 'manage-subscription', syncActionStanding: 'failed' },
  'account-page-sign-out-running': { syncActionPreviewKind: 'account-page-sign-out', syncActionStanding: 'running' },
  'account-page-sign-out-failed': { syncActionPreviewKind: 'account-page-sign-out', syncActionStanding: 'failed' },
  'account-page-manage-blocked': { syncActionPreviewKind: 'account-page-manage', syncActionStanding: 'tab-blocked' },
}

// The held record's action for `syncPagesPreviewLookKey`, or none.
function readSyncPagesPreviewActionLook(syncPagesPreviewLookKey: PapelizSyncPagesPreviewLookKey): PapelizSyncActionPreviewLook | null {
  const syncActionLook = papelizSyncPagesPreviewActionLooks[syncPagesPreviewLookKey]
  if (syncActionLook === undefined) return null
  return {
    syncActionPreviewKind: syncActionLook.syncActionPreviewKind,
    syncActionPreviewFailureWords:
      syncActionLook.syncActionStanding === 'running' ? null : syncActionLook.syncActionStanding === 'tab-blocked' ? papelizSyncBlockedNewTabWords : papelizSyncPagesPreviewOfflineFailureWords,
    ...(syncActionLook.syncActionPreviewKind.startsWith('plan-change-') ? { previewSyncPlanChangeReading: papelizSyncPagesPreviewPlanChangeReading } : {}),
  }
}

function readSyncPagesPreviewScenario(syncPagesPreviewLookKey: PapelizSyncPagesPreviewLookKey): PapelizSyncFakeEngineScenario {
  switch (syncPagesPreviewLookKey) {
    case 'waiting-sync-page':
    case 'tab-blocked-sync-page':
    case 'did-not-finish-sync-page':
    case 'did-not-finish-plan-offers':
    case 'waiting-account-page':
    case 'tab-blocked-account-page':
    case 'did-not-finish-account-page':
    case 'plans-loading':
    case 'plans-failed':
    case 'plan-picked-on-website':
    case 'subscribe-sign-in':
    case 'subscribe-waiting':
    case 'subscribe-sign-in-failed':
      return 'signed-out'
    case 'subscribe-ready-for-checkout':
    case 'subscribe-checking-out':
    case 'subscribe-checkout-failed':
      return 'not-subscribed'
    case 'device-swap-refused':
      return 'device-limit-reached'
    case 'no-plan':
      return 'not-subscribed'
    case 'synced-copy-deleted':
      return 'synced-copy-deleted'
    default:
      return 'on'
  }
}

// Holds the gear's Sync or Account page in one of these looks. It waits two frames first: a start screen another
// previewer held is drawn again by then, and putting it back would otherwise put this look back too.
export async function holdPapelizSyncPagesPreviewLook(syncPagesPreviewLookKey: PapelizSyncPagesPreviewLookKey): Promise<void> {
  await new Promise((resolveFrame) => requestAnimationFrame(() => requestAnimationFrame(() => resolveFrame(undefined))))
  returnPapelizSyncEnginePreviewToLive()
  const previewPapelizSyncEngine = createPapelizSyncFakeEngine({
    fakeEngineScenario: readSyncPagesPreviewScenario(syncPagesPreviewLookKey),
    fakeCallDelayMilliseconds: 350,
    fakeOtherTabFinishMilliseconds: null,
    fakeEngineKeptStateStorage: null,
  })
  const previewNow = Date.now()
  switch (syncPagesPreviewLookKey) {
    case 'waiting-sync-page':
    case 'tab-blocked-sync-page':
    case 'waiting-account-page':
    case 'tab-blocked-account-page':
    case 'subscribe-waiting':
      previewPapelizSyncEngine.changeFakeSyncSignInForPreview({ syncSignInKind: 'waiting-for-sign-in-page' })
      break
    case 'device-removed-account-page':
      previewPapelizSyncEngine.changeFakeSyncSignInForPreview({ syncSignInKind: 'device-removed' })
      break
    case 'reading-account-sync-page':
    case 'reading-account-account-page':
      previewPapelizSyncEngine.changeFakeSyncAccountForPreview(null)
      break
    case 'payment-due':
      previewPapelizSyncEngine.changeFakeSyncAccountForPreview({ syncSubscriptionState: 'payment-past-due' })
      break
    case 'plan-ending':
      previewPapelizSyncEngine.changeFakeSyncAccountForPreview({ syncSubscriptionState: 'ends-at-period-end', syncSubscriptionEndsAt: previewNow + 12 * papelizSyncPagesPreviewDayMilliseconds })
      break
    case 'paused-by-papeliz':
      previewPapelizSyncEngine.changeFakeSyncAccountForPreview({ isSyncAccountPaused: true })
      break
    case 'plans-loading':
      previewPapelizSyncEngine.holdFakeSyncPlanOffersForPreview('never-answered')
      break
    case 'plans-failed':
      previewPapelizSyncEngine.holdFakeSyncPlanOffersForPreview('failed')
      break
  }
  // The flow's sign-in and the plan picked from the address, as the look shows them, put back when it ends.
  const { waitingSyncSignInPageUrl, blockedSyncSignInPageUrl, syncSignInFailure, syncSubscribeStep, syncSubscribeFailureWords, syncSetUpDialogRequest } = usePapelizSyncFlowStore.getState()
  const { syncPlanPickedFromAddress } = usePapelizSyncSettingsGearRequestStore.getState()
  const signInFailureWords =
    syncPagesPreviewLookKey === 'device-swap-refused' ? describePapelizSyncSignInFailure('', 'device-swap-refused') : describePapelizSyncSignInFailure('', 'service-error')
  // Subscribe's dialog, drawn over the start screen, at each of its steps (Plus, yearly).
  const previewSyncChosenPlan = { syncPlanName: 'plus', syncBillingPeriod: 'yearly' } as const
  usePapelizSyncFlowStore.setState({
    syncSubscribeStep:
      syncPagesPreviewLookKey === 'subscribe-sign-in' || syncPagesPreviewLookKey === 'subscribe-sign-in-failed'
        ? { syncSubscribeStepKind: 'sign-in', syncChosenPlan: previewSyncChosenPlan }
        : syncPagesPreviewLookKey === 'subscribe-waiting'
          ? { syncSubscribeStepKind: 'signing-in', syncChosenPlan: previewSyncChosenPlan }
          : syncPagesPreviewLookKey === 'subscribe-ready-for-checkout' || syncPagesPreviewLookKey === 'subscribe-checkout-failed'
            ? { syncSubscribeStepKind: 'ready-for-checkout', syncChosenPlan: previewSyncChosenPlan }
            : syncPagesPreviewLookKey === 'subscribe-checking-out'
              ? { syncSubscribeStepKind: 'checking-out', syncChosenPlan: previewSyncChosenPlan }
              : null,
    syncSubscribeFailureWords: syncPagesPreviewLookKey === 'subscribe-checkout-failed' ? 'Checkout didn’t open. Try again.' : null,
    syncSetUpDialogRequest: syncPagesPreviewLookKey === 'turn-on-on-start-screen' ? { syncSetUpDialogKind: 'turn-on-vault-sync' } : null,
    waitingSyncSignInPageUrl:
      syncPagesPreviewLookKey.startsWith('waiting-') || syncPagesPreviewLookKey.startsWith('tab-blocked-') || syncPagesPreviewLookKey === 'subscribe-waiting'
        ? papelizSyncPagesPreviewSignInPageUrl
        : null,
    blockedSyncSignInPageUrl: syncPagesPreviewLookKey.startsWith('tab-blocked-') ? papelizSyncPagesPreviewSignInPageUrl : null,
    syncSignInFailure:
      syncPagesPreviewLookKey === 'did-not-finish-sync-page' || syncPagesPreviewLookKey === 'device-swap-refused'
        ? { syncSignInFailureWords: signInFailureWords, syncSignInStartPlace: 'sync-page' }
        : syncPagesPreviewLookKey === 'did-not-finish-plan-offers' || syncPagesPreviewLookKey === 'subscribe-sign-in-failed'
          ? { syncSignInFailureWords: signInFailureWords, syncSignInStartPlace: 'sync-plan-offers' }
          : syncPagesPreviewLookKey === 'did-not-finish-account-page'
            ? { syncSignInFailureWords: signInFailureWords, syncSignInStartPlace: 'account-page' }
            : null,
  })
  if (syncPagesPreviewLookKey === 'plan-picked-on-website') {
    usePapelizSyncSettingsGearRequestStore.setState({ syncPlanPickedFromAddress: { pickedSyncPlanName: 'plus', pickedSyncBillingPeriod: 'yearly' } })
  }
  const previewSyncActionLook = readSyncPagesPreviewActionLook(syncPagesPreviewLookKey)
  syncPagePreviewCount += 1
  usePapelizSyncEnginePreviewStore.setState({
    heldSyncEnginePreview: {
      syncEnginePreviewNumber: syncPagePreviewCount,
      syncEnginePreviewChoiceKey: syncPagesPreviewLookKey,
      previewPapelizSyncEngine,
      previewSyncDeviceSwapHandleToConfirm: null,
      ...(syncPagesPreviewLookKey.startsWith('gate-loading-') ? { previewSyncEngineGateLook: 'loading' as const } : {}),
      ...(syncPagesPreviewLookKey.startsWith('gate-failed-') ? { previewSyncEngineGateLook: 'failed-to-load' as const } : {}),
      ...(previewSyncActionLook === null ? {} : { previewSyncActionLook }),
      putBackAfterSyncEnginePreview: () => {
        usePapelizSyncFlowStore.setState({ waitingSyncSignInPageUrl, blockedSyncSignInPageUrl, syncSignInFailure, syncSubscribeStep, syncSubscribeFailureWords, syncSetUpDialogRequest })
        usePapelizSyncSettingsGearRequestStore.setState({ syncPlanPickedFromAddress })
      },
    },
  })
  const isAccountPageLook = syncPagesPreviewLookKey.includes('account-page')
  if (isAccountPageLook) requestPapelizSettingsGearPage('account')
  else requestPapelizSettingsGearSyncPage()
}

// The rows for these looks, under their own section, Sync Pages.
export function usePapelizSyncPagesPreviewerMenuItems(onSyncPagePreviewHold: () => void): PapelizPopoverMenuItem[] {
  const heldSyncEnginePreviewChoiceKey = usePapelizSyncEnginePreviewStore((syncEnginePreviewState) => syncEnginePreviewState.heldSyncEnginePreview?.syncEnginePreviewChoiceKey ?? null)
  return papelizSyncPagesPreviewLookChoices.map(
    (previewerChoice): PapelizPopoverMenuItem => ({
      menuItemKey: `sync-pages-${previewerChoice.syncPagesPreviewLookKey}`,
      menuItemLabel: previewerChoice.syncPagesPreviewLookLabel,
      MenuItemIcon: previewerChoice.SyncPagesPreviewLookIcon,
      menuItemGroupHeading: previewerChoice.syncPagesPreviewGroupHeading,
      isMenuItemChecked: heldSyncEnginePreviewChoiceKey === previewerChoice.syncPagesPreviewLookKey,
      onMenuItemSelect: () => {
        onSyncPagePreviewHold()
        void holdPapelizSyncPagesPreviewLook(previewerChoice.syncPagesPreviewLookKey)
      },
    }),
  )
}
