import { isPapelizDesktopApp } from 'virtual:papeliz-desktop-platform-availability'
import { useCallback, useSyncExternalStore } from 'react'
import { create } from 'zustand'
import type { PapelizDesktopPlatform, PapelizDesktopSyncSignInReturnMessage } from '../desktop/papeliz-desktop-platform-contract'
import { writePapelizSyncEngineProblemToDeviceLog, writePapelizSyncHeldFileEventToDeviceLog } from '../device-log/papeliz-device-log-sync-lines'
import { readPapelizOwnNoteSave } from '../device-log/papeliz-own-note-saves'
import { startPapelizNoteChecksForSyncHeldFiles } from '../note-checks/papeliz-note-checks-sync-held-files'
import { readPapelizPreviousRunStopOnce } from '../device-log/papeliz-previous-run-stop'
import { waitForPapelizDesktopPlatform } from '../vault/papeliz-remembered-vault-folders'
import type { PapelizSyncEngine, PapelizSyncEngineSnapshot } from './papeliz-sync-engine-contract'
import { setPapelizSyncWorkspaceEncryptionHoldReader } from './papeliz-sync-local-vault-files'
import { mergePapelizSyncNoteText } from './papeliz-sync-note-merge'
import { readPapelizSyncServiceOrigin, readPapelizSyncSignInPageOrigin } from './papeliz-sync-sign-in-page-origin'
import { describePapelizSyncWebDeviceName, nameThisPapelizSyncWebDeviceWhenUnnamed } from './papeliz-sync-web-device-name'
import { usePapelizSyncEnginePreviewStore } from './papeliz-sync-engine-preview-store'

// Loads the Papeliz Sync engine the first time the screens need it, and starts it once. Nothing of
// Sync loads with the app: the engine's chunk (`virtual:papeliz-sync-engine`) loads when someone opens
// the gear's Account or Sync page, or at start when this device has signed in to Sync before. Even
// then the engine sends nothing until someone signs in.

// - `not-in-this-build`: this build has no Sync engine; the pages say so and no indicator shows.
// - `failed-to-load`: the chunk didn't load (offline, say); opening the page again tries again.
export type PapelizSyncEngineLoadState = 'not-loaded' | 'loading' | 'not-in-this-build' | 'in-this-build' | 'failed-to-load'

interface PapelizSyncEngineStoreState {
  syncEngineLoadState: PapelizSyncEngineLoadState
  papelizSyncEngine: PapelizSyncEngine | null
  // Rises each time this web device is named after a sign-in, so the Account page reads its devices
  // again.
  thisWebSyncDeviceNamedCount: number
  // Loads and starts the engine once; later calls wait for the same load. Null when this build has
  // no engine or it didn't load.
  loadPapelizSyncEngine: () => Promise<PapelizSyncEngine | null>
}

// Set once this device has signed in to Sync, so the next start loads the engine and syncs; cleared
// when it signs out. Never set by just looking at the pages.
const papelizSyncUsedOnThisDeviceStorageKey = 'papeliz:sync-used-on-this-device:v1'

export function isPapelizSyncUsedOnThisDevice(): boolean {
  try {
    return localStorage.getItem(papelizSyncUsedOnThisDeviceStorageKey) === 'signed-in'
  } catch {
    return false
  }
}

// Cleared only by Sign out (papeliz-sync-account-page.tsx), never because a
// snapshot says signed out: the engine may say so for a moment while it starts.
export function rememberPapelizSyncUsedOnThisDevice(isPapelizSyncUsedOnThisDevice: boolean): void {
  try {
    if (isPapelizSyncUsedOnThisDevice) localStorage.setItem(papelizSyncUsedOnThisDeviceStorageKey, 'signed-in')
    else localStorage.removeItem(papelizSyncUsedOnThisDeviceStorageKey)
  } catch {
    // Storage blocked: the engine then loads only when the pages are opened.
  }
}

// The dev server's switch to the fake engine (papeliz-sync-fake-engine.ts):
// `?papeliz-sync-fake-engine=<scenario>` starts it for this tab, `=off` turns it off. A build has no
// such switch: `import.meta.env.DEV` is false there, so this code and the fake are left out of it.
const papelizSyncDevFakeEngineScenarioStorageKey = 'papeliz:sync-dev-fake-engine-scenario:v1'

export function readPapelizSyncDevFakeEngineScenarioText(): string | null {
  if (!import.meta.env.DEV) return null
  try {
    const fakeEngineScenarioParameter = new URLSearchParams(window.location.search).get('papeliz-sync-fake-engine')
    if (fakeEngineScenarioParameter === 'off') sessionStorage.removeItem(papelizSyncDevFakeEngineScenarioStorageKey)
    else if (fakeEngineScenarioParameter !== null) sessionStorage.setItem(papelizSyncDevFakeEngineScenarioStorageKey, fakeEngineScenarioParameter)
    return sessionStorage.getItem(papelizSyncDevFakeEngineScenarioStorageKey)
  } catch {
    return null
  }
}

// The same switch, picked from the eye previewer, where the desktop window has no address bar: the scenario is kept for
// this tab as the address keeps it (null turns the stand-in off), and the page loads again with it. An address that
// still names a scenario would win over the pick, so it goes from the address first: until the page has loaded
// again, every read of the switch then finds the pick.
export function pickPapelizSyncDevFakeEngineScenario(fakeEngineScenarioText: string | null): void {
  if (!import.meta.env.DEV) return
  const pageAddress = new URL(window.location.href)
  if (pageAddress.searchParams.has('papeliz-sync-fake-engine')) {
    pageAddress.searchParams.delete('papeliz-sync-fake-engine')
    window.history.replaceState(window.history.state, '', pageAddress.href)
  }
  try {
    if (fakeEngineScenarioText === null) sessionStorage.removeItem(papelizSyncDevFakeEngineScenarioStorageKey)
    else sessionStorage.setItem(papelizSyncDevFakeEngineScenarioStorageKey, fakeEngineScenarioText)
  } catch {
    return
  }
  window.location.reload()
}

async function loadPapelizSyncEngineFromBuild(): Promise<PapelizSyncEngine | null> {
  if (import.meta.env.DEV) {
    const devFakeEngineScenarioText = readPapelizSyncDevFakeEngineScenarioText()
    if (devFakeEngineScenarioText !== null) {
      const { createPapelizSyncFakeEngine, isPapelizSyncFakeEngineScenario } = await import('./papeliz-sync-fake-engine')
      if (isPapelizSyncFakeEngineScenario(devFakeEngineScenarioText)) {
        return createPapelizSyncFakeEngine({ fakeEngineScenario: devFakeEngineScenarioText, fakeCallDelayMilliseconds: 350, fakeOtherTabFinishMilliseconds: 2500 })
      }
    }
  }
  const { loadPapelizSyncEngine } = await import('virtual:papeliz-sync-engine')
  const syncEngineLoadResult = await loadPapelizSyncEngine()
  return syncEngineLoadResult.papelizSyncEngineAvailability === 'in-this-build' ? syncEngineLoadResult.papelizSyncEngine : null
}

const papelizSyncSignInHandOverChannelName = 'papeliz-sync-sign-in-hand-over-v2'
const papelizSyncSignInHandOverVersion = 2

let bridgedDesktopSyncSignInReturnPlatform: PapelizDesktopPlatform | null = null

function postPapelizDesktopSyncSignInReturnOnHandOverChannel(desktopSignInReturnMessage: PapelizDesktopSyncSignInReturnMessage): void {
  if (typeof BroadcastChannel !== 'function') return
  const handOverChannel = new BroadcastChannel(papelizSyncSignInHandOverChannelName)
  try {
    if (desktopSignInReturnMessage.desktopSyncSignInReturnKind === 'sign-in-code') {
      handOverChannel.postMessage({
        papelizSyncHandOverMessageKind: 'sign-in-code',
        papelizSyncHandOverVersion: papelizSyncSignInHandOverVersion,
        papelizSyncSignInState: desktopSignInReturnMessage.papelizSyncSignInState,
        papelizSyncSignInHandOverCode: desktopSignInReturnMessage.papelizSyncSignInHandOverCode,
      })
    } else {
      handOverChannel.postMessage({
        papelizSyncHandOverMessageKind: 'sign-in-failed',
        papelizSyncHandOverVersion: papelizSyncSignInHandOverVersion,
        papelizSyncSignInState: desktopSignInReturnMessage.papelizSyncSignInState,
        syncSignInFailureReason: desktopSignInReturnMessage.syncSignInFailureReason,
      })
    }
  } finally {
    handOverChannel.close()
  }
}

async function subscribeToDesktopSyncSignInReturnOnce(papelizDesktopPlatform: PapelizDesktopPlatform): Promise<void> {
  if (bridgedDesktopSyncSignInReturnPlatform === papelizDesktopPlatform) return
  bridgedDesktopSyncSignInReturnPlatform = papelizDesktopPlatform
  try {
    await papelizDesktopPlatform.subscribeToDesktopSyncSignInReturn((desktopSignInReturnMessage) => {
      postPapelizDesktopSyncSignInReturnOnHandOverChannel(desktopSignInReturnMessage)
    })
  } catch (desktopSignInReturnSubscribeError) {
    if (bridgedDesktopSyncSignInReturnPlatform === papelizDesktopPlatform) bridgedDesktopSyncSignInReturnPlatform = null
    console.warn('Papeliz desktop Sync sign-in return subscription failed:', desktopSignInReturnSubscribeError)
  }
}

async function wirePapelizSyncWorkspaceEncryptionHoldReaderOnce(): Promise<void> {
  try {
    const { isPapelizOpenVaultHeldForEncryptionChange, usePapelizWorkspaceStore } = await import('../workspace/papeliz-workspace-store')
    setPapelizSyncWorkspaceEncryptionHoldReader(() => {
      const openWorkspaceVault = usePapelizWorkspaceStore.getState().openVault
      return {
        openWorkspaceVaultId: openWorkspaceVault?.papelizVaultId ?? null,
        openWorkspaceVaultAdapter: openWorkspaceVault?.papelizVaultAdapter ?? null,
        isOpenWorkspaceVaultHeldForEncryptionChange: isPapelizOpenVaultHeldForEncryptionChange(),
      }
    })
  } catch {
    // Isolated environments without the workspace store rely on explicit options and Web Locks.
  }
}

let papelizSyncEngineLoad: Promise<PapelizSyncEngine | null> | null = null

export const usePapelizSyncEngineStore = create<PapelizSyncEngineStoreState>()((setSyncEngineState) => ({
  syncEngineLoadState: 'not-loaded',
  papelizSyncEngine: null,
  thisWebSyncDeviceNamedCount: 0,
  loadPapelizSyncEngine: () => {
    if (papelizSyncEngineLoad !== null) return papelizSyncEngineLoad
    setSyncEngineState({ syncEngineLoadState: 'loading' })
    papelizSyncEngineLoad = (async () => {
      try {
        const papelizSyncEngine = await loadPapelizSyncEngineFromBuild()
        if (papelizSyncEngine === null) {
          setSyncEngineState({ syncEngineLoadState: 'not-in-this-build' })
          return null
        }
        await wirePapelizSyncWorkspaceEncryptionHoldReaderOnce()
        const papelizDesktopPlatform = await waitForPapelizDesktopPlatform()
        const isDesktopSyncApp = isPapelizDesktopApp || papelizDesktopPlatform !== null
        if (papelizDesktopPlatform !== null) {
          await subscribeToDesktopSyncSignInReturnOnce(papelizDesktopPlatform)
        }
        await papelizSyncEngine.startSyncEngine({
          // On the web, `/api/account/v1/` and `/api/sync/v1/` sit beside the app on its own origin;
          // on desktop, they live on the configured Sync service origin (or the website origin).
          papelizSyncServiceOrigin: isDesktopSyncApp ? readPapelizSyncServiceOrigin() : window.location.origin,
          papelizSyncSignInPageOrigin: readPapelizSyncSignInPageOrigin(),
          syncDevicePlatform: isDesktopSyncApp ? 'desktop' : 'web',
          mergeSyncNoteText: mergePapelizSyncNoteText,
          // An emptied file found after an unclean stop is held, not uploaded; and the engine's problems
          // go to the device log as well as the console (papeliz-device-log-sync-lines.ts).
          readPapelizPreviousRunStop: readPapelizPreviousRunStopOnce,
          reportSyncEngineProblem: writePapelizSyncEngineProblemToDeviceLog,
          // Papeliz's own note saves, kept whether or not Sync was loaded: an empty note counts as cleared in
          // Papeliz only when Papeliz's last save of it was empty.
          readPapelizOwnFileSave: readPapelizOwnNoteSave,
        })
        papelizSyncEngine.subscribeToSyncHeldFileEvents?.(writePapelizSyncHeldFileEventToDeviceLog)
        // Held files become notes to check: one turned to zero bytes is brought back at once, an emptied one asks.
        startPapelizNoteChecksForSyncHeldFiles(papelizSyncEngine)
        const rememberSignInOnThisDevice = () => {
          if (papelizSyncEngine.getSyncEngineSnapshot().syncSignIn.syncSignInKind === 'signed-in') rememberPapelizSyncUsedOnThisDevice(true)
        }
        rememberSignInOnThisDevice()
        papelizSyncEngine.subscribeToSyncEngineSnapshot(rememberSignInOnThisDevice)
        // A web device made by the sign-in page has no name; it takes the browser's, such as "Chrome on
        // Windows", unless it has one already.
        papelizSyncEngine.subscribeToSyncEngineEvents((syncEngineEvent) => {
          if (syncEngineEvent.syncEngineEventKind !== 'signed-in') return
          void nameThisPapelizSyncWebDeviceWhenUnnamed(papelizSyncEngine, describePapelizSyncWebDeviceName(globalThis.navigator)).then((isThisWebSyncDeviceNamed) => {
            if (isThisWebSyncDeviceNamed) setSyncEngineState((syncEngineState) => ({ thisWebSyncDeviceNamedCount: syncEngineState.thisWebSyncDeviceNamedCount + 1 }))
          })
        })
        setSyncEngineState({ syncEngineLoadState: 'in-this-build', papelizSyncEngine })
        return papelizSyncEngine
      } catch (syncEngineLoadError) {
        console.warn('Papeliz Sync engine did not load:', syncEngineLoadError)
        papelizSyncEngineLoad = null
        setSyncEngineState({ syncEngineLoadState: 'failed-to-load' })
        return null
      }
    })()
    return papelizSyncEngineLoad
  },
}))

// The engine's snapshot, for the screens; null until the engine is loaded (and in a build without it). While the eye
// previewer holds a made-up engine (development builds only, papeliz-sync-engine-preview-store.ts), the screens read that
// one instead.
export function usePapelizSyncEngineSnapshot(): { papelizSyncEngine: PapelizSyncEngine; syncEngineSnapshot: PapelizSyncEngineSnapshot } | null {
  const readLivePapelizSyncEngine = () => usePapelizSyncEngineStore.getState().papelizSyncEngine
  const livePapelizSyncEngine = useSyncExternalStore(usePapelizSyncEngineStore.subscribe, readLivePapelizSyncEngine, readLivePapelizSyncEngine)
  const readPreviewPapelizSyncEngine = () => usePapelizSyncEnginePreviewStore.getState().heldSyncEnginePreview?.previewPapelizSyncEngine ?? null
  const previewPapelizSyncEngine = useSyncExternalStore(
    usePapelizSyncEnginePreviewStore.subscribe,
    readPreviewPapelizSyncEngine,
    readPreviewPapelizSyncEngine,
  )
  const papelizSyncEngine = previewPapelizSyncEngine ?? livePapelizSyncEngine
  const subscribeToSnapshot = useCallback(
    (onSnapshotChange: () => void) => (papelizSyncEngine === null ? () => undefined : papelizSyncEngine.subscribeToSyncEngineSnapshot(onSnapshotChange)),
    [papelizSyncEngine],
  )
  const readSyncEngineSnapshot = () => papelizSyncEngine?.getSyncEngineSnapshot() ?? null
  const syncEngineSnapshot = useSyncExternalStore(subscribeToSnapshot, readSyncEngineSnapshot, readSyncEngineSnapshot)
  return papelizSyncEngine === null || syncEngineSnapshot === null ? null : { papelizSyncEngine, syncEngineSnapshot }
}
