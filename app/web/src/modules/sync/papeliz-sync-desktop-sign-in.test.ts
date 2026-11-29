import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PapelizDesktopPlatform, PapelizDesktopSyncSignInReturnMessage } from '../desktop/papeliz-desktop-platform-contract'
import { usePapelizDesktopPlatformStore } from '../desktop/papeliz-desktop-platform-store'
import type { PapelizSyncEngineLoadResult } from './papeliz-sync-engine-stand-in'
import { createPapelizSyncFakeEngine } from './papeliz-sync-fake-engine'
import {
  cancelPapelizSyncSignIn,
  resetPapelizSyncFlowsForTests,
  startPapelizSyncSignInFromClick,
  startPapelizSyncSignInFromClickBeforeEngineLoads,
  usePapelizSyncFlowStore,
} from './papeliz-sync-flow-store'

let papelizSyncDesktopTestEngineLoadResult: PapelizSyncEngineLoadResult = { papelizSyncEngineAvailability: 'not-in-this-build' }

vi.mock('virtual:papeliz-sync-engine', () => ({
  loadPapelizSyncEngine: async () => papelizSyncDesktopTestEngineLoadResult,
}))

interface PapelizTestDesktopSignInPlatformHarness {
  desktopPlatform: PapelizDesktopPlatform
  startedListenerStates: string[]
  stoppedListenerStates: string[]
  openedSystemBrowserUrls: string[]
  subscribeCallCount: () => number
  emitDesktopSyncSignInReturn: (desktopSignInReturnMessage: PapelizDesktopSyncSignInReturnMessage) => void
}

function createPapelizTestDesktopSignInPlatform(options?: {
  returnPort?: number
  startListenerHandler?: (papelizSyncSignInState: string) => Promise<number>
  openSystemBrowserHandler?: (externalLinkUrl: string) => Promise<void>
}): PapelizTestDesktopSignInPlatformHarness {
  const startedListenerStates: string[] = []
  const stoppedListenerStates: string[] = []
  const openedSystemBrowserUrls: string[] = []
  let subscribeCount = 0
  let registeredReturnListener: ((desktopSignInReturnMessage: PapelizDesktopSyncSignInReturnMessage) => void) | null = null
  const returnPort = options?.returnPort ?? 51_420

  const desktopPlatform = {
    openLinkInSystemBrowser: async (externalLinkUrl: string) => {
      openedSystemBrowserUrls.push(externalLinkUrl)
      if (options?.openSystemBrowserHandler) await options.openSystemBrowserHandler(externalLinkUrl)
    },
    startDesktopSyncSignInReturnListener: async (papelizSyncSignInState: string) => {
      startedListenerStates.push(papelizSyncSignInState)
      if (options?.startListenerHandler) return options.startListenerHandler(papelizSyncSignInState)
      return returnPort
    },
    stopDesktopSyncSignInReturnListener: async (papelizSyncSignInState: string) => {
      stoppedListenerStates.push(papelizSyncSignInState)
    },
    subscribeToDesktopSyncSignInReturn: async (onDesktopSyncSignInReturn: (desktopSignInReturnMessage: PapelizDesktopSyncSignInReturnMessage) => void) => {
      subscribeCount += 1
      registeredReturnListener = onDesktopSyncSignInReturn
      return () => {
        if (registeredReturnListener === onDesktopSyncSignInReturn) registeredReturnListener = null
      }
    },
  } as unknown as PapelizDesktopPlatform

  return {
    desktopPlatform,
    startedListenerStates,
    stoppedListenerStates,
    openedSystemBrowserUrls,
    subscribeCallCount: () => subscribeCount,
    emitDesktopSyncSignInReturn: (desktopSignInReturnMessage) => {
      registeredReturnListener?.(desktopSignInReturnMessage)
    },
  }
}

class PapelizTestBroadcastChannel {
  static postedRecords: { channelName: string; postedMessage: unknown; isClosed: boolean }[] = []
  private readonly channelRecordIndex: number | null = null

  constructor(readonly name: string) {
    void this.channelRecordIndex
  }

  postMessage(postedMessage: unknown): void {
    PapelizTestBroadcastChannel.postedRecords.push({ channelName: this.name, postedMessage, isClosed: false })
  }

  close(): void {
    const lastRecord = PapelizTestBroadcastChannel.postedRecords.at(-1)
    if (lastRecord && lastRecord.channelName === this.name) lastRecord.isClosed = true
  }
}

beforeEach(() => {
  vi.resetModules()
  PapelizTestBroadcastChannel.postedRecords = []
  usePapelizDesktopPlatformStore.setState({ papelizDesktopPlatform: null })
  resetPapelizSyncFlowsForTests()
  vi.stubGlobal('window', {
    location: { origin: 'https://tauri.localhost', search: '' },
    open: vi.fn(() => null),
  })
  const testStorage = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (storageKey: string) => testStorage.get(storageKey) ?? null,
    setItem: (storageKey: string, storageValue: string) => testStorage.set(storageKey, storageValue),
    removeItem: (storageKey: string) => testStorage.delete(storageKey),
  })
  vi.stubGlobal('BroadcastChannel', PapelizTestBroadcastChannel)
})

afterEach(() => {
  usePapelizDesktopPlatformStore.setState({ papelizDesktopPlatform: null })
  resetPapelizSyncFlowsForTests()
  vi.unstubAllGlobals()
})

describe('desktop Sync engine start and return bridging', () => {
  it('starts the Sync engine with platform desktop and the Sync service origin, subscribes once, and bridges return events to BroadcastChannel', async () => {
    const fakeSyncEngine = createPapelizSyncFakeEngine({ fakeEngineScenario: 'signed-out' })
    papelizSyncDesktopTestEngineLoadResult = { papelizSyncEngineAvailability: 'in-this-build', papelizSyncEngine: fakeSyncEngine }
    const desktopHarness = createPapelizTestDesktopSignInPlatform()
    const { usePapelizDesktopPlatformStore: freshDesktopStore } = await import('../desktop/papeliz-desktop-platform-store')
    freshDesktopStore.setState({ papelizDesktopPlatform: desktopHarness.desktopPlatform })
    const { usePapelizSyncEngineStore } = await import('./papeliz-sync-engine-store')

    await Promise.all([
      usePapelizSyncEngineStore.getState().loadPapelizSyncEngine(),
      usePapelizSyncEngineStore.getState().loadPapelizSyncEngine(),
    ])

    expect(fakeSyncEngine.fakeStartedSyncEnginePlatform).toMatchObject({
      papelizSyncServiceOrigin: 'https://papeliz.com',
      papelizSyncSignInPageOrigin: 'https://papeliz.com',
      syncDevicePlatform: 'desktop',
    })
    expect(desktopHarness.subscribeCallCount()).toBe(1)

    const testSignInState = 'A'.repeat(43)
    const testHandOverCode = 'B'.repeat(43)
    desktopHarness.emitDesktopSyncSignInReturn({
      desktopSyncSignInReturnKind: 'sign-in-code',
      papelizSyncSignInState: testSignInState,
      papelizSyncSignInHandOverCode: testHandOverCode,
    })
    desktopHarness.emitDesktopSyncSignInReturn({
      desktopSyncSignInReturnKind: 'sign-in-failed',
      papelizSyncSignInState: testSignInState,
      syncSignInFailureReason: 'refused',
    })

    expect(PapelizTestBroadcastChannel.postedRecords).toEqual([
      {
        channelName: 'papeliz-sync-sign-in-hand-over-v2',
        postedMessage: {
          papelizSyncHandOverMessageKind: 'sign-in-code',
          papelizSyncHandOverVersion: 2,
          papelizSyncSignInState: testSignInState,
          papelizSyncSignInHandOverCode: testHandOverCode,
        },
        isClosed: true,
      },
      {
        channelName: 'papeliz-sync-sign-in-hand-over-v2',
        postedMessage: {
          papelizSyncHandOverMessageKind: 'sign-in-failed',
          papelizSyncHandOverVersion: 2,
          papelizSyncSignInState: testSignInState,
          syncSignInFailureReason: 'refused',
        },
        isClosed: true,
      },
    ])
  })
})

describe('desktop Sync sign-in flow', () => {
  it('starts the loopback listener, passes state and port to the engine, opens the system browser, and stops the listener when finished', async () => {
    const desktopHarness = createPapelizTestDesktopSignInPlatform({ returnPort: 52_345 })
    usePapelizDesktopPlatformStore.setState({ papelizDesktopPlatform: desktopHarness.desktopPlatform })
    const fakeSyncEngine = createPapelizSyncFakeEngine({ fakeEngineScenario: 'signed-out' })

    const signInOutcomePromise = startPapelizSyncSignInFromClick(fakeSyncEngine, 'eu', 'account-page')
    await vi.waitFor(() => expect(desktopHarness.openedSystemBrowserUrls).toHaveLength(1))

    expect(window.open).not.toHaveBeenCalled()
    expect(desktopHarness.startedListenerStates).toHaveLength(1)
    const generatedSignInState = desktopHarness.startedListenerStates[0] ?? ''
    expect(generatedSignInState).toMatch(/^[A-Za-z0-9_-]{43}$/)
    expect(fakeSyncEngine.fakeLastSignInOptions).toEqual({
      papelizSyncStoragePlaceForNewAccount: 'eu',
      papelizSyncSignInState: generatedSignInState,
      papelizSyncDesktopReturnPort: 52_345,
    })
    expect(desktopHarness.openedSystemBrowserUrls).toEqual(['about:blank#papeliz-sync-fake-sign-in'])
    expect(desktopHarness.stoppedListenerStates).toEqual([])

    fakeSyncEngine.finishFakeSyncSignIn()
    expect(await signInOutcomePromise).toEqual({ syncSignInOutcome: 'signed-in' })
    expect(desktopHarness.stoppedListenerStates).toEqual([generatedSignInState])
  })

  it('stops the loopback listener when the user cancels while waiting or while the listener is starting', async () => {
    const desktopHarness = createPapelizTestDesktopSignInPlatform({ returnPort: 53_100 })
    usePapelizDesktopPlatformStore.setState({ papelizDesktopPlatform: desktopHarness.desktopPlatform })
    const fakeSyncEngine = createPapelizSyncFakeEngine({ fakeEngineScenario: 'signed-out' })

    const signInOutcomePromise = startPapelizSyncSignInFromClick(fakeSyncEngine, null)
    await vi.waitFor(() => expect(desktopHarness.openedSystemBrowserUrls).toHaveLength(1))
    const activeSignInState = desktopHarness.startedListenerStates[0] ?? ''

    cancelPapelizSyncSignIn()
    expect(await signInOutcomePromise).toEqual({ syncSignInOutcome: 'cancelled' })
    expect(desktopHarness.stoppedListenerStates).toEqual([activeSignInState])

    // Cancelling while startDesktopSyncSignInReturnListener is still awaiting stops it once it resolves.
    const deferredPortHolder: { resolvePort: ((port: number) => void) | null } = { resolvePort: null }
    const deferredHarness = createPapelizTestDesktopSignInPlatform({
      startListenerHandler: () =>
        new Promise<number>((resolvePort) => {
          deferredPortHolder.resolvePort = resolvePort
        }),
    })
    usePapelizDesktopPlatformStore.setState({ papelizDesktopPlatform: deferredHarness.desktopPlatform })
    const cancelledDuringStartPromise = startPapelizSyncSignInFromClick(fakeSyncEngine, null)
    await vi.waitFor(() => expect(deferredHarness.startedListenerStates).toHaveLength(1))
    const deferredState = deferredHarness.startedListenerStates[0] ?? ''
    cancelPapelizSyncSignIn()
    deferredPortHolder.resolvePort?.(53_101)
    expect(await cancelledDuringStartPromise).toEqual({ syncSignInOutcome: 'cancelled' })
    expect(deferredHarness.stoppedListenerStates).toEqual([deferredState])
  })

  it('loads the engine first on desktop before opening the system browser without opening a blank tab', async () => {
    const desktopHarness = createPapelizTestDesktopSignInPlatform({ returnPort: 54_001 })
    usePapelizDesktopPlatformStore.setState({ papelizDesktopPlatform: desktopHarness.desktopPlatform })
    const fakeSyncEngine = createPapelizSyncFakeEngine({ fakeEngineScenario: 'new-device' })

    const signInOutcomePromise = startPapelizSyncSignInFromClickBeforeEngineLoads(async () => fakeSyncEngine, 'synced-vaults-page')
    await vi.waitFor(() => expect(desktopHarness.openedSystemBrowserUrls).toHaveLength(1))

    expect(window.open).not.toHaveBeenCalled()
    const generatedSignInState = desktopHarness.startedListenerStates[0] ?? ''
    expect(fakeSyncEngine.fakeLastSignInOptions).toEqual({
      papelizSyncStoragePlaceForNewAccount: null,
      papelizSyncSignInState: generatedSignInState,
      papelizSyncDesktopReturnPort: 54_001,
    })

    fakeSyncEngine.finishFakeSyncSignIn()
    expect(await signInOutcomePromise).toEqual({ syncSignInOutcome: 'signed-in' })
    expect(desktopHarness.stoppedListenerStates).toEqual([generatedSignInState])
  })

  it('falls back to a blocked sign-in link when opening the system browser fails', async () => {
    const desktopHarness = createPapelizTestDesktopSignInPlatform({
      returnPort: 54_002,
      openSystemBrowserHandler: async () => {
        throw new Error('No system browser configured')
      },
    })
    usePapelizDesktopPlatformStore.setState({ papelizDesktopPlatform: desktopHarness.desktopPlatform })
    const fakeSyncEngine = createPapelizSyncFakeEngine({ fakeEngineScenario: 'signed-out' })

    const signInOutcomePromise = startPapelizSyncSignInFromClick(fakeSyncEngine, null)
    await vi.waitFor(() => expect(usePapelizSyncFlowStore.getState().blockedSyncSignInPageUrl).toBe('about:blank#papeliz-sync-fake-sign-in'))

    fakeSyncEngine.finishFakeSyncSignIn()
    expect(await signInOutcomePromise).toEqual({ syncSignInOutcome: 'signed-in' })
    expect(usePapelizSyncFlowStore.getState().blockedSyncSignInPageUrl).toBeNull()
    expect(desktopHarness.stoppedListenerStates).toHaveLength(1)
  })
})
