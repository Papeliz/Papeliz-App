import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PapelizSyncDeviceLimitStep, PapelizSyncDeviceSwapSignedInLine } from './papeliz-sync-device-limit-step'
import {
  buildPapelizSyncFakeEngineDeviceLimitOutcome,
  createPapelizSyncFakeEngine,
  papelizSyncFakeEngineBrowserSwapHandle,
  papelizSyncFakeEngineWorkLaptopSwapHandle,
} from './papeliz-sync-fake-engine'
import { resetPapelizSyncFlowsForTests, startPapelizSyncSignInFromClick, swapPapelizSyncDeviceForSignIn, usePapelizSyncFlowStore } from './papeliz-sync-flow-store'
import { usePapelizSyncSettingsGearRequestStore } from './papeliz-sync-settings-gear-request-store'
import {
  describePapelizSyncDeviceLimitDeviceSeen,
  describePapelizSyncDeviceLimitStepLine,
  describePapelizSyncDeviceLimitStepTitle,
  describePapelizSyncDeviceSwapConfirmLine,
  describePapelizSyncDeviceSwapSignedInLine,
} from './papeliz-sync-screen-words'

// A sign-in refused because the plan's devices are all signed in: the Sync page's step names them, Remove on a
// row opens the confirm in the step's place, and its Remove Device swaps that device for this one.

const millisecondsPerMinute = 60_000

beforeEach(() => {
  resetPapelizSyncFlowsForTests()
  vi.stubGlobal('window', { open: () => ({ set opener(_newOpener: unknown) {}, location: { replace: () => undefined }, close: () => undefined }) })
})

afterEach(() => {
  resetPapelizSyncFlowsForTests()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

async function refuseSignInAtTheDeviceLimit(syncSignInStartPlace: 'sync-page' | 'account-page') {
  const papelizSyncFakeEngine = createPapelizSyncFakeEngine({ fakeEngineScenario: 'device-limit-reached' })
  const refusedSignIn = startPapelizSyncSignInFromClick(papelizSyncFakeEngine, null, syncSignInStartPlace)
  papelizSyncFakeEngine.finishFakeSyncSignIn(buildPapelizSyncFakeEngineDeviceLimitOutcome(Date.now()))
  expect((await refusedSignIn).syncSignInOutcome).toBe('device-limit-reached')
  return papelizSyncFakeEngine
}

describe('the step of a sign-in refused at the plan’s devices', () => {
  it('holds the devices for the Sync page, with no failure words, and stays signed out', async () => {
    const papelizSyncFakeEngine = await refuseSignInAtTheDeviceLimit('sync-page')
    const syncFlowState = usePapelizSyncFlowStore.getState()
    expect(syncFlowState.syncDeviceLimit?.syncDeviceLimitSignedInDevices.map((signedInDevice) => signedInDevice.syncDeviceName)).toEqual(['Work Laptop', null])
    expect(syncFlowState.syncSignInFailure).toBeNull()
    expect(papelizSyncFakeEngine.getSyncEngineSnapshot().syncSignIn.syncSignInKind).toBe('signed-out')
  })

  it('opens the gear on Sync when the sign-in started anywhere else', async () => {
    const requestCountBefore = usePapelizSyncSettingsGearRequestStore.getState().settingsGearSyncPageRequestCount
    await refuseSignInAtTheDeviceLimit('sync-page')
    expect(usePapelizSyncSettingsGearRequestStore.getState().settingsGearSyncPageRequestCount).toBe(requestCountBefore)
    await refuseSignInAtTheDeviceLimit('account-page')
    expect(usePapelizSyncSettingsGearRequestStore.getState().settingsGearSyncPageRequestCount).toBe(requestCountBefore + 1)
  })

  it('swaps the device picked for this one: signed in, the step gone, and the removed device named once', async () => {
    const papelizSyncFakeEngine = await refuseSignInAtTheDeviceLimit('sync-page')
    expect(await swapPapelizSyncDeviceForSignIn(papelizSyncFakeEngine, papelizSyncFakeEngineWorkLaptopSwapHandle, 'Work Laptop')).toEqual({ syncSignInOutcome: 'signed-in' })
    expect(papelizSyncFakeEngine.getSyncEngineSnapshot().syncSignIn.syncSignInKind).toBe('signed-in')
    expect(usePapelizSyncFlowStore.getState().syncDeviceLimit).toBeNull()
    expect(usePapelizSyncFlowStore.getState().syncDeviceSwapRemovedDeviceName).toBe('Work Laptop')
    // The next sign-in, from anywhere, takes the line away.
    void startPapelizSyncSignInFromClick(papelizSyncFakeEngine, null, 'account-page')
    expect(usePapelizSyncFlowStore.getState().syncDeviceSwapRemovedDeviceName).toBeNull()
  })

  it('works once: a second swap takes the step away and says the sign-in ended, beside the Sync page’s Sign In', async () => {
    const papelizSyncFakeEngine = await refuseSignInAtTheDeviceLimit('sync-page')
    await swapPapelizSyncDeviceForSignIn(papelizSyncFakeEngine, papelizSyncFakeEngineWorkLaptopSwapHandle, 'Work Laptop')
    await papelizSyncFakeEngine.signOutOfSync()
    expect((await swapPapelizSyncDeviceForSignIn(papelizSyncFakeEngine, papelizSyncFakeEngineBrowserSwapHandle, 'Browser')).syncSignInOutcome).toBe('failed')
    expect(usePapelizSyncFlowStore.getState().syncDeviceLimit).toBeNull()
    expect(usePapelizSyncFlowStore.getState().syncSignInFailure).toEqual({
      syncSignInFailureWords: 'Signing in didn’t finish: it had ended or was used already. Sign in again.',
      syncSignInStartPlace: 'sync-page',
    })
  })

  it('goes once its swap ends, and says so beside the Sync page’s Sign In', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    await refuseSignInAtTheDeviceLimit('sync-page')
    vi.advanceTimersByTime(10 * millisecondsPerMinute - 1)
    expect(usePapelizSyncFlowStore.getState().syncDeviceLimit).not.toBeNull()
    vi.advanceTimersByTime(1)
    expect(usePapelizSyncFlowStore.getState().syncDeviceLimit).toBeNull()
    expect(usePapelizSyncFlowStore.getState().syncSignInFailure?.syncSignInFailureWords).toBe('Signing in didn’t finish: it had ended or was used already. Sign in again.')
  })

  it('starts afresh with the next sign-in', async () => {
    const papelizSyncFakeEngine = await refuseSignInAtTheDeviceLimit('sync-page')
    void startPapelizSyncSignInFromClick(papelizSyncFakeEngine, null, 'sync-page')
    expect(usePapelizSyncFlowStore.getState().syncDeviceLimit).toBeNull()
  })
})

describe('the step’s words and markup', () => {
  it('says the plan’s devices, and when each one last synced', () => {
    expect(describePapelizSyncDeviceLimitStepTitle(2)).toBe('Free Syncs 2 Devices')
    expect(describePapelizSyncDeviceLimitStepLine(2, 'browser')).toBe('These two are signed in. Remove one to sign in on this browser.')
    expect(describePapelizSyncDeviceLimitStepLine(1, 'computer')).toBe('This one is signed in. Remove one to sign in on this computer.')
    expect(describePapelizSyncDeviceLimitDeviceSeen(null, Date.now())).toBe('Not seen yet')
    const currentTime = Date.UTC(2026, 10, 26, 12)
    expect(describePapelizSyncDeviceLimitDeviceSeen(currentTime - 5 * millisecondsPerMinute, currentTime)).toBe('Synced 5 minutes ago')
    expect(describePapelizSyncDeviceSwapConfirmLine('Work Laptop')).toBe('This will remove “Work Laptop” from Sync.')
    expect(describePapelizSyncDeviceSwapSignedInLine('Work Laptop', 'computer')).toBe('Work Laptop was removed, and this computer syncs in its place.')
  })

  it('lists each device with Remove on its row, an unnamed one by its kind, and See Plans for More Devices', () => {
    const papelizSyncFakeEngine = createPapelizSyncFakeEngine({ fakeEngineScenario: 'device-limit-reached' })
    const deviceLimitOutcome = buildPapelizSyncFakeEngineDeviceLimitOutcome(Date.now())
    if (deviceLimitOutcome.syncSignInOutcome !== 'device-limit-reached') throw new Error('The fake names its devices')
    const stepMarkup = renderToStaticMarkup(
      createElement(PapelizSyncDeviceLimitStep, { papelizSyncEngine: papelizSyncFakeEngine, syncDeviceLimit: deviceLimitOutcome.syncDeviceLimit, onSyncPlansTabShow: () => undefined }),
    )
    expect(stepMarkup).toContain('Free Syncs 2 Devices')
    expect(stepMarkup).toContain('aria-label="Remove Work Laptop"')
    expect(stepMarkup).toContain('aria-label="Remove Browser"')
    expect(stepMarkup).toContain('Synced 5 minutes ago')
    expect(stepMarkup).toContain('See Plans for More Devices')
    // No round icon over the title, and no dialog.
    expect(stepMarkup).not.toContain('<dialog')
    expect(stepMarkup).not.toContain('rounded-full bg-papeliz-blue-soft')
  })

  it('names the removed device in the signed-in line', () => {
    expect(renderToStaticMarkup(createElement(PapelizSyncDeviceSwapSignedInLine, { removedSyncDeviceName: 'Work Laptop' }))).toContain('Work Laptop was removed, and this')
  })
})
