import { isPapelizDesktopApp } from 'virtual:papeliz-desktop-platform-availability'
import { create } from 'zustand'
import type { PapelizDesktopPlatform } from '../desktop/papeliz-desktop-platform-contract'
import { usePapelizDesktopPlatformStore } from '../desktop/papeliz-desktop-platform-store'
import { waitForPapelizDesktopPlatform } from '../vault/papeliz-remembered-vault-folders'
import type {
  PapelizSyncAccountReading,
  PapelizSyncBillingPeriod,
  PapelizSyncDeviceLimitReading,
  PapelizSyncEngine,
  PapelizSyncEngineSnapshot,
  PapelizSyncNoteClashVersionReading,
  PapelizSyncPaidPlanName,
  PapelizSyncSignInAttempt,
  PapelizSyncSignInOutcome,
  PapelizSyncStoragePlace,
  PapelizSyncSubscriptionState,
  PapelizSyncVaultEncryptionKind,
} from './papeliz-sync-engine-contract'
import { openPapelizSyncNewTabFromClick, openPapelizSyncNewTabWhenAddressIsReady, papelizSyncBlockedNewTabWords } from './papeliz-sync-new-tab'
import { describePapelizSyncActionFailure, describePapelizSyncSignInFailure } from './papeliz-sync-screen-words'
import { requestPapelizSettingsGearSyncPage } from './papeliz-sync-settings-gear-request-store'

// Where Papeliz Sync's flows stand, outside any one screen, so closing the Settings gear midway
// loses nothing: the subscribe flow (Upgrade on a plan → sign in → checkout), a sign-in
// whose tab the browser blocked, the set-up dialog and the conflict flow. Requests for the gear on Sync are in
// papeliz-sync-settings-gear-request-store.ts.

export interface PapelizSyncChosenPlan {
  syncPlanName: PapelizSyncPaidPlanName
  syncBillingPeriod: PapelizSyncBillingPeriod
}

export type PapelizSyncSubscribeStep =
  // Signed out: the sign-in page in a new tab, where a new account picks its server location on the
  // sign-up card. Waiting for it, or ready to open it again after a sign-in that didn't finish.
  | { syncSubscribeStepKind: 'sign-in'; syncChosenPlan: PapelizSyncChosenPlan }
  | { syncSubscribeStepKind: 'signing-in'; syncChosenPlan: PapelizSyncChosenPlan }
  // Signed in: one more click opens checkout, since a browser opens a tab only from a click.
  | { syncSubscribeStepKind: 'ready-for-checkout'; syncChosenPlan: PapelizSyncChosenPlan }
  | { syncSubscribeStepKind: 'checking-out'; syncChosenPlan: PapelizSyncChosenPlan }

// What the set-up dialog is for:
// - `turn-on-vault-sync`: Turn on Sync for the open vault: Standard or End-to-end, a passphrase for
//   End-to-end, then the first upload.
// - `change-vault-passphrase`: a new passphrase for any End-to-end vault on the account, after its
//   current one, always.
// - `change-vault-encryption`: the open vault's other kind, by deleting its synced copy and turning
//   Sync on again (papeliz-sync-change-encryption-dialog.tsx).
export type PapelizSyncSetUpDialogRequest =
  | { syncSetUpDialogKind: 'turn-on-vault-sync' }
  | { syncSetUpDialogKind: 'change-vault-passphrase'; papelizSyncVaultId: string; syncVaultName: string }
  | {
      syncSetUpDialogKind: 'change-vault-encryption'
      papelizVaultId: string
      papelizSyncVaultId: string
      syncVaultName: string
      currentSyncVaultEncryptionKind: PapelizSyncVaultEncryptionKind
    }

// Where a sign-in was started from, so its failure shows there: the gear's Account and Sync pages, the
// plans' Free card and the start screen's Synced Vaults page. (New Vault keeps its own: its form stays
// while the sign-in waits.)
export type PapelizSyncSignInStartPlace = 'account-page' | 'sync-page' | 'sync-plan-offers' | 'synced-vaults-page'

export interface PapelizSyncSignInFailureReading {
  syncSignInFailureWords: string
  syncSignInStartPlace: PapelizSyncSignInStartPlace
}

interface PapelizSyncFlowState {
  syncSubscribeStep: PapelizSyncSubscribeStep | null
  syncSubscribeFailureWords: string | null
  // The last sign-in that didn't finish, and where it was started from. It is kept here, not by the button
  // that started it, because that button gives way to "Finish in the new tab" while the sign-in waits. It
  // shows until the next sign-in starts, from anywhere, or until it is dismissed.
  syncSignInFailure: PapelizSyncSignInFailureReading | null
  // A sign-in whose new tab the browser blocked: the sign-in page's address, for a Sign In link the person
  // presses themselves (browsers don't block those) and Copy Link. The sign-in waits on it as on a tab that
  // opened. Null while no sign-in is blocked.
  blockedSyncSignInPageUrl: string | null
  // The sign-in page's address while any sign-in waits, its tab blocked or not, for Copy Link. Null while none
  // waits.
  waitingSyncSignInPageUrl: string | null
  syncSetUpDialogRequest: PapelizSyncSetUpDialogRequest | null
  // The conflict flow, while it is open. It opens only when asked: Review in the workspace's conflict notice, its
  // More Info window, the bell, or the Sync page.
  syncNoteConflictFlow: PapelizSyncNoteConflictFlow | null
  // The note whose Version History window is open, in its vault: any note, from its menu in the file
  // explorer.
  shownSyncOldVersionsVaultNote: PapelizSyncOldVersionsVaultNote | null
  // The open vault whose missing-files dialog shows, and the vaults put off with Not now (until the
  // status bar or the Sync page opens it again).
  shownMissingSyncFilesVaultId: string | null
  laterMissingSyncFilesVaultIds: readonly string[]
  // A sign-in refused because the plan's devices are all signed in: the devices for the Sync page's step,
  // until one is swapped for this device, its swap ends, or the next sign-in starts.
  syncDeviceLimit: PapelizSyncDeviceLimitReading | null
  // The device a swap removed, for the line over the signed-in Settings tab; null once the Sync page closes.
  syncDeviceSwapRemovedDeviceName: string | null
}

// The conflict flow's screens: the open vault's notes in conflict (the list), one note's versions, and the notes
// resolved in this run of the flow.
export type PapelizSyncNoteConflictFlowStep =
  | { conflictFlowStepKind: 'list' }
  | { conflictFlowStepKind: 'note'; papelizSyncClashId: string }
  | { conflictFlowStepKind: 'resolved' }

// A note this run resolved, with the version kept.
export interface PapelizSyncResolvedNoteConflict {
  papelizSyncClashId: string
  vaultNoteRelativePath: string
  keptSyncNoteClashVersion: PapelizSyncNoteClashVersionReading
}

export interface PapelizSyncNoteConflictFlow {
  papelizVaultId: string
  conflictFlowStep: PapelizSyncNoteConflictFlowStep
  // The notes the flow counts through ("2 of 3"), in the list's order as it opened; notes that go into conflict while
  // it is open join the end.
  conflictFlowSyncClashIds: readonly string[]
  resolvedSyncNoteConflicts: readonly PapelizSyncResolvedNoteConflict[]
}

export interface PapelizSyncOldVersionsVaultNote {
  papelizVaultId: string
  vaultNoteRelativePath: string
}

export const usePapelizSyncFlowStore = create<PapelizSyncFlowState>()(() => ({
  syncSubscribeStep: null,
  syncSubscribeFailureWords: null,
  syncSignInFailure: null,
  blockedSyncSignInPageUrl: null,
  waitingSyncSignInPageUrl: null,
  syncSetUpDialogRequest: null,
  syncNoteConflictFlow: null,
  shownSyncOldVersionsVaultNote: null,
  shownMissingSyncFilesVaultId: null,
  laterMissingSyncFilesVaultIds: [],
  syncDeviceLimit: null,
  syncDeviceSwapRemovedDeviceName: null,
}))

const setSyncFlowState = usePapelizSyncFlowStore.setState
const getSyncFlowState = usePapelizSyncFlowStore.getState

export function isPapelizSyncSubscriptionCurrent(syncSubscriptionState: PapelizSyncSubscriptionState | undefined): boolean {
  return syncSubscriptionState === 'active' || syncSubscriptionState === 'ends-at-period-end' || syncSubscriptionState === 'payment-past-due'
}

// An account that syncs now: on a paid plan whose subscription is current, or on Free, which every
// account gets at sign-in and needs no subscription. Checkout still asks only about the subscription.
export function canPapelizSyncAccountSync(syncAccount: Pick<PapelizSyncAccountReading, 'syncPlanName' | 'syncSubscriptionState'>): boolean {
  return isPapelizSyncSubscriptionCurrent(syncAccount.syncSubscriptionState) || (syncAccount.syncPlanName === 'free' && syncAccount.syncSubscriptionState === 'not-subscribed')
}

// The sign-in started from a click, waiting for the other tab or system browser. One at a time: a new
// one replaces it.
let currentSyncSignInAttempt: PapelizSyncSignInAttempt | null = null
let currentDesktopSyncSignInGeneration = 0
let currentDesktopSyncSignInStopListener: (() => void) | null = null

function isRunningOnPapelizDesktopForSignIn(): boolean {
  return isPapelizDesktopApp || usePapelizDesktopPlatformStore.getState().papelizDesktopPlatform !== null
}

function stopCurrentDesktopSyncSignInListener(): void {
  const stopDesktopListener = currentDesktopSyncSignInStopListener
  currentDesktopSyncSignInStopListener = null
  stopDesktopListener?.()
}

function createPapelizDesktopSyncSignInState(): string {
  const randomSignInStateBytes = crypto.getRandomValues(new Uint8Array(32))
  let randomSignInStateBinary = ''
  for (const randomSignInStateByte of randomSignInStateBytes) {
    randomSignInStateBinary += String.fromCharCode(randomSignInStateByte)
  }
  return btoa(randomSignInStateBinary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
}

async function startPapelizDesktopSyncSignInAttempt(
  papelizDesktopPlatform: PapelizDesktopPlatform,
  papelizSyncEngine: PapelizSyncEngine,
  papelizSyncStoragePlaceForNewAccount: PapelizSyncStoragePlace | null,
  desktopSignInGeneration: number,
): Promise<PapelizSyncSignInFromClickOutcome> {
  const papelizSyncSignInState = createPapelizDesktopSyncSignInState()
  let isDesktopSignInListenerStopped = false
  const stopDesktopSignInListenerOnce = () => {
    if (isDesktopSignInListenerStopped) return
    isDesktopSignInListenerStopped = true
    void papelizDesktopPlatform.stopDesktopSyncSignInReturnListener(papelizSyncSignInState).catch(() => undefined)
  }
  let papelizSyncDesktopReturnPort: number
  try {
    papelizSyncDesktopReturnPort = await papelizDesktopPlatform.startDesktopSyncSignInReturnListener(papelizSyncSignInState)
  } catch (desktopListenerStartError) {
    return {
      syncSignInOutcome: 'failed',
      syncSignInFailureMessage:
        desktopListenerStartError instanceof Error && desktopListenerStartError.message.trim() !== ''
          ? desktopListenerStartError.message
          : 'Papeliz couldn’t prepare the browser sign-in return listener. Try again.',
    }
  }
  if (desktopSignInGeneration !== currentDesktopSyncSignInGeneration) {
    stopDesktopSignInListenerOnce()
    return { syncSignInOutcome: 'cancelled' }
  }
  currentDesktopSyncSignInStopListener = stopDesktopSignInListenerOnce
  let syncSignInAttempt: PapelizSyncSignInAttempt
  try {
    syncSignInAttempt = papelizSyncEngine.startSyncSignIn({
      papelizSyncStoragePlaceForNewAccount,
      papelizSyncSignInState,
      papelizSyncDesktopReturnPort,
    })
  } catch (startSyncSignInError) {
    if (currentDesktopSyncSignInStopListener === stopDesktopSignInListenerOnce) currentDesktopSyncSignInStopListener = null
    stopDesktopSignInListenerOnce()
    return {
      syncSignInOutcome: 'failed',
      syncSignInFailureMessage:
        startSyncSignInError instanceof Error && startSyncSignInError.message.trim() !== ''
          ? startSyncSignInError.message
          : 'Papeliz couldn’t start signing in. Try again.',
    }
  }
  const followedDesktopSignInAttempt: PapelizSyncSignInAttempt = {
    ...syncSignInAttempt,
    cancelSyncSignIn: () => {
      if (currentDesktopSyncSignInStopListener === stopDesktopSignInListenerOnce) currentDesktopSyncSignInStopListener = null
      stopDesktopSignInListenerOnce()
      syncSignInAttempt.cancelSyncSignIn()
    },
  }
  const followedSignInOutcome = followPapelizSyncSignInAttempt(followedDesktopSignInAttempt, false).finally(() => {
    if (currentDesktopSyncSignInStopListener === stopDesktopSignInListenerOnce) currentDesktopSyncSignInStopListener = null
    stopDesktopSignInListenerOnce()
  })
  try {
    await papelizDesktopPlatform.openLinkInSystemBrowser(syncSignInAttempt.syncSignInPageUrl)
  } catch {
    if (currentSyncSignInAttempt === followedDesktopSignInAttempt && !openPapelizSyncNewTabFromClick(syncSignInAttempt.syncSignInPageUrl)) {
      setSyncFlowState({ blockedSyncSignInPageUrl: syncSignInAttempt.syncSignInPageUrl })
    }
  }
  return followedSignInOutcome
}

export type PapelizSyncSignInFromClickOutcome = PapelizSyncSignInOutcome

// Waits for the attempt to hand the sign-in back. When the browser blocked its tab, the sign-in page's
// address waits in the store for the person to open it themselves; it goes once the attempt ends.
function followPapelizSyncSignInAttempt(syncSignInAttempt: PapelizSyncSignInAttempt, isSyncSignInTabBlocked: boolean): Promise<PapelizSyncSignInFromClickOutcome> {
  currentSyncSignInAttempt = syncSignInAttempt
  showPapelizSyncDeviceLimit(null)
  setSyncFlowState({
    blockedSyncSignInPageUrl: isSyncSignInTabBlocked ? syncSignInAttempt.syncSignInPageUrl : null,
    waitingSyncSignInPageUrl: syncSignInAttempt.syncSignInPageUrl,
    syncSignInFailure: null,
    syncDeviceSwapRemovedDeviceName: null,
  })
  return syncSignInAttempt.syncSignInOutcome.finally(() => {
    if (currentSyncSignInAttempt !== syncSignInAttempt) return
    currentSyncSignInAttempt = null
    setSyncFlowState({ blockedSyncSignInPageUrl: null, waitingSyncSignInPageUrl: null })
  })
}

// Keeps a failed sign-in's words for the place it was started from (syncSignInFailure). A sign-in
// started without a place (the subscribe flow, Confirm It's You) says its failure its own way. A sign-in
// refused at the plan's devices, from anywhere, shows its step on the Sync page, and the gear opens there.
function keepPapelizSyncSignInFailure(
  signInFromClickOutcome: PapelizSyncSignInFromClickOutcome,
  syncSignInStartPlace: PapelizSyncSignInStartPlace | null,
): PapelizSyncSignInFromClickOutcome {
  if (signInFromClickOutcome.syncSignInOutcome === 'device-limit-reached') {
    showPapelizSyncDeviceLimit(signInFromClickOutcome.syncDeviceLimit)
    if (syncSignInStartPlace !== 'sync-page') requestPapelizSettingsGearSyncPage()
    return signInFromClickOutcome
  }
  const syncSignInFailureWords = describePapelizSyncSignInFromClickFailure(signInFromClickOutcome)
  if (syncSignInStartPlace !== null && syncSignInFailureWords !== null) setSyncFlowState({ syncSignInFailure: { syncSignInFailureWords, syncSignInStartPlace } })
  return signInFromClickOutcome
}

// The step of a sign-in refused at the plan's devices -------------------------------------------------------

let syncDeviceLimitEndTimer: ReturnType<typeof setTimeout> | null = null

// Shows the step (or takes it away, with null). Once its swap ends, the step goes and the Sync page says
// the sign-in didn't finish, beside its Sign In.
function showPapelizSyncDeviceLimit(syncDeviceLimit: PapelizSyncDeviceLimitReading | null): void {
  if (syncDeviceLimitEndTimer !== null) clearTimeout(syncDeviceLimitEndTimer)
  syncDeviceLimitEndTimer = null
  setSyncFlowState({ syncDeviceLimit })
  if (syncDeviceLimit === null) return
  syncDeviceLimitEndTimer = setTimeout(
    () => {
      syncDeviceLimitEndTimer = null
      if (getSyncFlowState().syncDeviceLimit !== syncDeviceLimit) return
      setSyncFlowState({
        syncDeviceLimit: null,
        syncSignInFailure: { syncSignInFailureWords: describePapelizSyncSignInFailure('', 'device-swap-refused'), syncSignInStartPlace: 'sync-page' },
      })
    },
    Math.max(0, syncDeviceLimit.syncDeviceSwapExpiresAt - Date.now()),
  )
}

// Remove on a listed device, once its confirm is pressed: that device is removed and this one signed in, in one
// step. A swap that is refused again at the plan's devices shows the new list; one that ended or failed takes
// the step away and says so beside Sign In.
export async function swapPapelizSyncDeviceForSignIn(
  papelizSyncEngine: PapelizSyncEngine,
  papelizSyncDeviceSwapHandle: string,
  removedSyncDeviceName: string,
): Promise<PapelizSyncSignInOutcome> {
  const deviceSwapOutcome = await papelizSyncEngine.swapSyncDeviceForSignIn(papelizSyncDeviceSwapHandle)
  if (deviceSwapOutcome.syncSignInOutcome === 'signed-in') {
    showPapelizSyncDeviceLimit(null)
    setSyncFlowState({ syncDeviceSwapRemovedDeviceName: removedSyncDeviceName, syncSignInFailure: null })
  } else if (deviceSwapOutcome.syncSignInOutcome === 'device-limit-reached') {
    showPapelizSyncDeviceLimit(deviceSwapOutcome.syncDeviceLimit)
  } else {
    showPapelizSyncDeviceLimit(null)
    const syncSignInFailureWords = describePapelizSyncSignInFromClickFailure(deviceSwapOutcome)
    if (syncSignInFailureWords !== null) setSyncFlowState({ syncSignInFailure: { syncSignInFailureWords, syncSignInStartPlace: 'sync-page' } })
  }
  return deviceSwapOutcome
}

export function dismissPapelizSyncDeviceSwapSignedInLine(): void {
  setSyncFlowState({ syncDeviceSwapRemovedDeviceName: null })
}

// Opens the sign-in page in a new tab (on the web) or the system browser with a loopback return
// listener (on desktop), and waits for the sign-in hand-over. The web path stays synchronous inside the
// click handler so browser popup blockers allow the new tab.
export function startPapelizSyncSignInFromClick(
  papelizSyncEngine: PapelizSyncEngine,
  papelizSyncStoragePlaceForNewAccount: PapelizSyncStoragePlace | null,
  syncSignInStartPlace: PapelizSyncSignInStartPlace | null = null,
): Promise<PapelizSyncSignInFromClickOutcome> {
  currentDesktopSyncSignInGeneration += 1
  const desktopSignInGeneration = currentDesktopSyncSignInGeneration
  stopCurrentDesktopSyncSignInListener()
  currentSyncSignInAttempt?.cancelSyncSignIn()
  if (isRunningOnPapelizDesktopForSignIn()) {
    return (async () => {
      const papelizDesktopPlatform = await waitForPapelizDesktopPlatform()
      if (desktopSignInGeneration !== currentDesktopSyncSignInGeneration) return { syncSignInOutcome: 'cancelled' }
      if (papelizDesktopPlatform !== null) {
        const desktopSignInOutcome = await startPapelizDesktopSyncSignInAttempt(
          papelizDesktopPlatform,
          papelizSyncEngine,
          papelizSyncStoragePlaceForNewAccount,
          desktopSignInGeneration,
        )
        return keepPapelizSyncSignInFailure(desktopSignInOutcome, syncSignInStartPlace)
      }
      const webFallbackSignInAttempt = papelizSyncEngine.startSyncSignIn({ papelizSyncStoragePlaceForNewAccount })
      return followPapelizSyncSignInAttempt(
        webFallbackSignInAttempt,
        !openPapelizSyncNewTabFromClick(webFallbackSignInAttempt.syncSignInPageUrl),
      ).then((signInFromClickOutcome) => keepPapelizSyncSignInFailure(signInFromClickOutcome, syncSignInStartPlace))
    })()
  }
  const syncSignInAttempt = papelizSyncEngine.startSyncSignIn({ papelizSyncStoragePlaceForNewAccount })
  return followPapelizSyncSignInAttempt(syncSignInAttempt, !openPapelizSyncNewTabFromClick(syncSignInAttempt.syncSignInPageUrl)).then((signInFromClickOutcome) =>
    keepPapelizSyncSignInFailure(signInFromClickOutcome, syncSignInStartPlace),
  )
}

export function dismissPapelizSyncSignInFailure(): void {
  setSyncFlowState({ syncSignInFailure: null })
}

// The last failed sign-in's words, when it was started from this place.
export function usePapelizSyncSignInFailureWords(syncSignInStartPlace: PapelizSyncSignInStartPlace): string | null {
  return usePapelizSyncFlowStore((syncFlowState) =>
    syncFlowState.syncSignInFailure !== null && syncFlowState.syncSignInFailure.syncSignInStartPlace === syncSignInStartPlace ? syncFlowState.syncSignInFailure.syncSignInFailureWords : null,
  )
}

export function cancelPapelizSyncSignIn(): void {
  currentDesktopSyncSignInGeneration += 1
  stopCurrentDesktopSyncSignInListener()
  currentSyncSignInAttempt?.cancelSyncSignIn()
  currentSyncSignInAttempt = null
  setSyncFlowState({ blockedSyncSignInPageUrl: null, waitingSyncSignInPageUrl: null })
}

// The same from a click made before the engine has loaded (Synced Vaults on the start screen): on the
// web, a blank tab opens synchronously from the click, then goes to the sign-in page once the engine is
// there; on desktop, the engine loads first and then opens the sign-in page in the system browser with
// a loopback return listener.
export async function startPapelizSyncSignInFromClickBeforeEngineLoads(
  loadPapelizSyncEngine: () => Promise<PapelizSyncEngine | null>,
  syncSignInStartPlace: PapelizSyncSignInStartPlace | null = null,
): Promise<PapelizSyncSignInFromClickOutcome> {
  if (isRunningOnPapelizDesktopForSignIn()) {
    currentDesktopSyncSignInGeneration += 1
    const desktopSignInGeneration = currentDesktopSyncSignInGeneration
    stopCurrentDesktopSyncSignInListener()
    currentSyncSignInAttempt?.cancelSyncSignIn()
    setSyncFlowState({ syncSignInFailure: null })
    const papelizDesktopPlatform = await waitForPapelizDesktopPlatform()
    if (desktopSignInGeneration !== currentDesktopSyncSignInGeneration) return { syncSignInOutcome: 'cancelled' }
    if (papelizDesktopPlatform !== null) {
      const papelizSyncEngine = await loadPapelizSyncEngine()
      if (desktopSignInGeneration !== currentDesktopSyncSignInGeneration) return { syncSignInOutcome: 'cancelled' }
      if (papelizSyncEngine === null) {
        return keepPapelizSyncSignInFailure(
          { syncSignInOutcome: 'failed', syncSignInFailureMessage: 'Papeliz Sync didn’t load. Check your connection, then try again.' },
          syncSignInStartPlace,
        )
      }
      if (papelizSyncEngine.getSyncEngineSnapshot().syncSignIn.syncSignInKind === 'signed-in') {
        return { syncSignInOutcome: 'signed-in' }
      }
      const desktopSignInOutcome = await startPapelizDesktopSyncSignInAttempt(
        papelizDesktopPlatform,
        papelizSyncEngine,
        null,
        desktopSignInGeneration,
      )
      return keepPapelizSyncSignInFailure(desktopSignInOutcome, syncSignInStartPlace)
    }
  }
  setSyncFlowState({ syncSignInFailure: null })
  const syncSignInTab = window.open('about:blank', '_blank')
  if (syncSignInTab !== null) syncSignInTab.opener = null
  const papelizSyncEngine = await loadPapelizSyncEngine()
  if (papelizSyncEngine === null) {
    syncSignInTab?.close()
    return keepPapelizSyncSignInFailure(
      { syncSignInOutcome: 'failed', syncSignInFailureMessage: 'Papeliz Sync didn’t load. Check your connection, then try again.' },
      syncSignInStartPlace,
    )
  }
  if (papelizSyncEngine.getSyncEngineSnapshot().syncSignIn.syncSignInKind === 'signed-in') {
    syncSignInTab?.close()
    return { syncSignInOutcome: 'signed-in' }
  }
  currentSyncSignInAttempt?.cancelSyncSignIn()
  const syncSignInAttempt = papelizSyncEngine.startSyncSignIn({ papelizSyncStoragePlaceForNewAccount: null })
  syncSignInTab?.location.replace(syncSignInAttempt.syncSignInPageUrl)
  return followPapelizSyncSignInAttempt(syncSignInAttempt, syncSignInTab === null).then((signInFromClickOutcome) =>
    keepPapelizSyncSignInFailure(signInFromClickOutcome, syncSignInStartPlace),
  )
}

export function describePapelizSyncSignInFromClickFailure(signInFromClickOutcome: PapelizSyncSignInFromClickOutcome): string | null {
  if (signInFromClickOutcome.syncSignInOutcome === 'failed') return describePapelizSyncSignInFailure(signInFromClickOutcome.syncSignInFailureMessage, signInFromClickOutcome.syncSignInFailureReason)
  return null
}

// The subscribe flow -----------------------------------------------------------------------------

async function openPapelizSyncCheckoutFromClick(papelizSyncEngine: PapelizSyncEngine, syncChosenPlan: PapelizSyncChosenPlan): Promise<void> {
  setSyncFlowState({ syncSubscribeStep: { syncSubscribeStepKind: 'checking-out', syncChosenPlan }, syncSubscribeFailureWords: null })
  const checkoutTabOutcome = await openPapelizSyncNewTabWhenAddressIsReady(() =>
    papelizSyncEngine.createSyncCheckoutPageUrl(syncChosenPlan.syncPlanName, syncChosenPlan.syncBillingPeriod),
  )
  if (checkoutTabOutcome.syncNewTabOutcome === 'opened') return
  setSyncFlowState({
    syncSubscribeStep: { syncSubscribeStepKind: 'ready-for-checkout', syncChosenPlan },
    syncSubscribeFailureWords:
      checkoutTabOutcome.syncNewTabOutcome === 'blocked'
        ? papelizSyncBlockedNewTabWords
        : describePapelizSyncActionFailure(checkoutTabOutcome.syncNewTabFailedOutcome, Date.now()),
  })
}

// Upgrade on a plan. Signed in, checkout opens from this click. Signed out, the sign-in page opens from
// this click, and checkout follows once signed in. The app never asks for a server location: a new
// account picks it on the sign-up card there, and an account that exists keeps its own.
export function choosePapelizSyncPlan(papelizSyncEngine: PapelizSyncEngine, syncEngineSnapshot: PapelizSyncEngineSnapshot, syncChosenPlan: PapelizSyncChosenPlan): void {
  if (syncEngineSnapshot.syncSignIn.syncSignInKind === 'signed-in') {
    void openPapelizSyncCheckoutFromClick(papelizSyncEngine, syncChosenPlan)
    return
  }
  setSyncFlowState({ syncSubscribeStep: { syncSubscribeStepKind: 'sign-in', syncChosenPlan }, syncSubscribeFailureWords: null })
  void continuePapelizSyncSubscribeToSignIn(papelizSyncEngine)
}

// The sign-in page opens from this click: Upgrade's, or Continue to Sign In's after a sign-in that didn't
// finish.
export async function continuePapelizSyncSubscribeToSignIn(papelizSyncEngine: PapelizSyncEngine): Promise<void> {
  const syncSubscribeStep = getSyncFlowState().syncSubscribeStep
  if (syncSubscribeStep?.syncSubscribeStepKind !== 'sign-in') return
  const { syncChosenPlan } = syncSubscribeStep
  setSyncFlowState({ syncSubscribeStep: { syncSubscribeStepKind: 'signing-in', syncChosenPlan }, syncSubscribeFailureWords: null })
  const signInFromClickOutcome = await startPapelizSyncSignInFromClick(papelizSyncEngine, null)
  if (getSyncFlowState().syncSubscribeStep?.syncSubscribeStepKind !== 'signing-in') return
  if (signInFromClickOutcome.syncSignInOutcome !== 'signed-in') {
    setSyncFlowState({
      syncSubscribeStep: { syncSubscribeStepKind: 'sign-in', syncChosenPlan },
      syncSubscribeFailureWords: describePapelizSyncSignInFromClickFailure(signInFromClickOutcome),
    })
    return
  }
  // A returning subscriber needs no checkout: straight on to turning Sync on, if nothing syncs here yet.
  const syncEngineSnapshot = papelizSyncEngine.getSyncEngineSnapshot()
  if (isPapelizSyncSubscriptionCurrent(syncEngineSnapshot.syncAccount?.syncSubscriptionState)) {
    finishPapelizSyncSubscribeFlow(syncEngineSnapshot)
    return
  }
  setSyncFlowState({ syncSubscribeStep: { syncSubscribeStepKind: 'ready-for-checkout', syncChosenPlan } })
}

export function continuePapelizSyncSubscribeToCheckout(papelizSyncEngine: PapelizSyncEngine): void {
  const syncSubscribeStep = getSyncFlowState().syncSubscribeStep
  if (syncSubscribeStep?.syncSubscribeStepKind !== 'ready-for-checkout' && syncSubscribeStep?.syncSubscribeStepKind !== 'checking-out') return
  void openPapelizSyncCheckoutFromClick(papelizSyncEngine, syncSubscribeStep.syncChosenPlan)
}

export function closePapelizSyncSubscribeFlow(): void {
  if (getSyncFlowState().syncSubscribeStep?.syncSubscribeStepKind === 'signing-in') cancelPapelizSyncSignIn()
  setSyncFlowState({ syncSubscribeStep: null, syncSubscribeFailureWords: null })
}

// What set-up to show once a subscription starts here: Turn on Sync for this vault, while no vault on
// this device syncs yet. A device that already syncs, or a new device with synced vaults to download,
// goes on from the Sync page or Synced Vaults instead.
export function readPapelizSyncSetUpDialogRequestAfterSubscribing(syncEngineSnapshot: PapelizSyncEngineSnapshot): PapelizSyncSetUpDialogRequest | null {
  if (syncEngineSnapshot.syncSignIn.syncSignInKind !== 'signed-in') return null
  if (!isPapelizSyncSubscriptionCurrent(syncEngineSnapshot.syncAccount?.syncSubscriptionState)) return null
  if (syncEngineSnapshot.syncLinkedLocalVaults.length > 0 || (syncEngineSnapshot.syncAccount?.syncedVaultCount ?? 0) > 0) return null
  return { syncSetUpDialogKind: 'turn-on-vault-sync' }
}

function finishPapelizSyncSubscribeFlow(syncEngineSnapshot: PapelizSyncEngineSnapshot): void {
  setSyncFlowState({ syncSubscribeStep: null, syncSubscribeFailureWords: null, syncSetUpDialogRequest: readPapelizSyncSetUpDialogRequestAfterSubscribing(syncEngineSnapshot) })
}

// Each new snapshot moves the flow on: checkout done (the subscription is current) closes the
// subscribe dialog and opens set-up. The conflict flow counts notes that go into conflict while it is open.
export function followPapelizSyncSnapshotInFlows(syncEngineSnapshot: PapelizSyncEngineSnapshot): void {
  const syncSubscribeStep = getSyncFlowState().syncSubscribeStep
  if (syncSubscribeStep?.syncSubscribeStepKind === 'checking-out' && isPapelizSyncSubscriptionCurrent(syncEngineSnapshot.syncAccount?.syncSubscriptionState)) {
    finishPapelizSyncSubscribeFlow(syncEngineSnapshot)
  }
  const syncNoteConflictFlow = getSyncFlowState().syncNoteConflictFlow
  if (syncNoteConflictFlow === null) return
  const arrivedSyncClashIds = syncEngineSnapshot.syncNoteClashesToSettle
    .filter((syncNoteClash) => syncNoteClash.papelizVaultId === syncNoteConflictFlow.papelizVaultId && !syncNoteConflictFlow.conflictFlowSyncClashIds.includes(syncNoteClash.papelizSyncClashId))
    .map((syncNoteClash) => syncNoteClash.papelizSyncClashId)
  if (arrivedSyncClashIds.length === 0) return
  setSyncFlowState({ syncNoteConflictFlow: { ...syncNoteConflictFlow, conflictFlowSyncClashIds: [...syncNoteConflictFlow.conflictFlowSyncClashIds, ...arrivedSyncClashIds] } })
}

export function openPapelizSyncSetUpDialog(syncSetUpDialogRequest: PapelizSyncSetUpDialogRequest): void {
  setSyncFlowState({ syncSetUpDialogRequest })
}

export function closePapelizSyncSetUpDialog(): void {
  setSyncFlowState({ syncSetUpDialogRequest: null })
}

// The conflict flow opens on the list of the vault's notes in conflict, in the order given.
export function openPapelizSyncNoteConflictFlow(papelizVaultId: string, conflictFlowSyncClashIds: readonly string[]): void {
  setSyncFlowState({ syncNoteConflictFlow: { papelizVaultId, conflictFlowStep: { conflictFlowStepKind: 'list' }, conflictFlowSyncClashIds, resolvedSyncNoteConflicts: [] } })
}

export function showPapelizSyncNoteConflictFlowStep(conflictFlowStep: PapelizSyncNoteConflictFlowStep): void {
  const syncNoteConflictFlow = getSyncFlowState().syncNoteConflictFlow
  if (syncNoteConflictFlow !== null) setSyncFlowState({ syncNoteConflictFlow: { ...syncNoteConflictFlow, conflictFlowStep } })
}

// Notes kept here: they join the resolved ones, and the flow shows the step given.
export function recordPapelizSyncNoteConflictsResolved(resolvedSyncNoteConflicts: readonly PapelizSyncResolvedNoteConflict[], conflictFlowStep: PapelizSyncNoteConflictFlowStep): void {
  const syncNoteConflictFlow = getSyncFlowState().syncNoteConflictFlow
  if (syncNoteConflictFlow === null) return
  setSyncFlowState({
    syncNoteConflictFlow: { ...syncNoteConflictFlow, conflictFlowStep, resolvedSyncNoteConflicts: [...syncNoteConflictFlow.resolvedSyncNoteConflicts, ...resolvedSyncNoteConflicts] },
  })
}

// Not Now, Done, Esc, or the vault closing: the flow closes. Notes already kept stay kept; the rest wait for Review.
export function closePapelizSyncNoteConflictFlow(): void {
  setSyncFlowState({ syncNoteConflictFlow: null })
}

export function showPapelizSyncOldVersions(papelizVaultId: string, vaultNoteRelativePath: string): void {
  setSyncFlowState({ shownSyncOldVersionsVaultNote: { papelizVaultId, vaultNoteRelativePath } })
}

export function closePapelizSyncOldVersions(): void {
  setSyncFlowState({ shownSyncOldVersionsVaultNote: null })
}

// Files missing here: the dialog opens by itself once for the open vault. Not now, or a choice, puts it
// off until the status bar or the Sync page opens it again.
export function showPapelizSyncMissingFiles(papelizVaultId: string): void {
  setSyncFlowState((syncFlowState) => ({
    shownMissingSyncFilesVaultId: papelizVaultId,
    laterMissingSyncFilesVaultIds: syncFlowState.laterMissingSyncFilesVaultIds.filter((laterVaultId) => laterVaultId !== papelizVaultId),
  }))
}

export function putOffPapelizSyncMissingFiles(papelizVaultId: string): void {
  setSyncFlowState((syncFlowState) => ({
    shownMissingSyncFilesVaultId: null,
    laterMissingSyncFilesVaultIds: syncFlowState.laterMissingSyncFilesVaultIds.includes(papelizVaultId)
      ? syncFlowState.laterMissingSyncFilesVaultIds
      : [...syncFlowState.laterMissingSyncFilesVaultIds, papelizVaultId],
  }))
}

// Tests start each case from nothing.
export function resetPapelizSyncFlowsForTests(): void {
  cancelPapelizSyncSignIn()
  showPapelizSyncDeviceLimit(null)
  setSyncFlowState({
    syncDeviceSwapRemovedDeviceName: null,
    syncSubscribeStep: null,
    syncSubscribeFailureWords: null,
    syncSignInFailure: null,
    blockedSyncSignInPageUrl: null,
    waitingSyncSignInPageUrl: null,
    syncSetUpDialogRequest: null,
    syncNoteConflictFlow: null,
    shownSyncOldVersionsVaultNote: null,
    shownMissingSyncFilesVaultId: null,
    laterMissingSyncFilesVaultIds: [],
  })
}
