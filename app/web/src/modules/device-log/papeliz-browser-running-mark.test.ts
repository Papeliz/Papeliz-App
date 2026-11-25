import { describe, expect, it } from 'vitest'
import { followPapelizBrowserTabLifecycle, startPapelizBrowserRunningMark, type PapelizBrowserRunningMarkPorts } from './papeliz-browser-running-mark'

// One browser's storage and locks, shared by the tabs a test starts. A tab that "ends" lets go of its
// lock, as the browser does however a tab ends.
function createFakeBrowser() {
  const fakeBrowser = {
    runningMarksText: null as string | null,
    heldLockNames: new Set<string>(),
    nowAt: 1_000,
    nextRunNumber: 1,
    // While set, listing the held locks waits for it: a refresh caught half-way.
    lockListingGate: null as Promise<void> | null,
  }
  // The marks' lock, one task at a time, as the browser's Web Lock is.
  let runningMarksLockQueue: Promise<unknown> = Promise.resolve()
  const openFakeTab = () => {
    const thisTabLockNames: string[] = []
    // While set, this tab reads these marks: another tab's write that hasn't reached it yet.
    const fakeTabStorageView = { staleRunningMarksText: null as string | null }
    const runningMarkPorts: PapelizBrowserRunningMarkPorts = {
      readRunningMarksText: () => fakeTabStorageView.staleRunningMarksText ?? fakeBrowser.runningMarksText,
      writeRunningMarksText: (runningMarksText) => {
        fakeBrowser.runningMarksText = runningMarksText
      },
      holdRunLockForThisTab: async (runLockName) => {
        fakeBrowser.heldLockNames.add(runLockName)
        thisTabLockNames.push(runLockName)
      },
      listHeldLockNames: async () => {
        if (fakeBrowser.lockListingGate) await fakeBrowser.lockListingGate
        return [...fakeBrowser.heldLockNames]
      },
      withRunningMarksLock: (runningMarksTask) => {
        const lockedTask = runningMarksLockQueue.then(() => runningMarksTask())
        runningMarksLockQueue = lockedTask.catch(() => undefined)
        return lockedTask
      },
      readNow: () => fakeBrowser.nowAt,
      createBrowserRunId: () => `run-${fakeBrowser.nextRunNumber++}`,
    }
    const endFakeTab = () => {
      for (const thisTabLockName of thisTabLockNames) fakeBrowser.heldLockNames.delete(thisTabLockName)
    }
    return { runningMarkPorts, endFakeTab, fakeTabStorageView }
  }
  return { fakeBrowser, openFakeTab }
}

describe('Papeliz browser running mark', () => {
  it('finds nothing unclean at the first start, nor after a tab closed cleanly', async () => {
    const { openFakeTab } = createFakeBrowser()
    const firstTab = openFakeTab()
    const firstStart = await startPapelizBrowserRunningMark(firstTab.runningMarkPorts)
    expect(firstStart.isPreviousRunUnclean).toBe(false)
    firstStart.stampStoppedCleanly()
    firstTab.endFakeTab()
    const secondStart = await startPapelizBrowserRunningMark(openFakeTab().runningMarkPorts)
    expect(secondStart.isPreviousRunUnclean).toBe(false)
  })

  it('finds an unclean stop once when a tab ended without closing, with when it was last seen', async () => {
    const { fakeBrowser, openFakeTab } = createFakeBrowser()
    const crashedTab = openFakeTab()
    const crashedStart = await startPapelizBrowserRunningMark(crashedTab.runningMarkPorts)
    fakeBrowser.nowAt = 5_000
    await crashedStart.refreshLastSeen()
    crashedTab.endFakeTab()
    fakeBrowser.nowAt = 9_000
    const nextTab = openFakeTab()
    const nextStart = await startPapelizBrowserRunningMark(nextTab.runningMarkPorts)
    expect(nextStart.isPreviousRunUnclean).toBe(true)
    expect(nextStart.previousRunLastSeenAt).toBe(5_000)
    // Once that session closed cleanly, the next one starts clean.
    nextStart.stampStoppedCleanly()
    nextTab.endFakeTab()
    const laterStart = await startPapelizBrowserRunningMark(openFakeTab().runningMarkPorts)
    expect(laterStart.isPreviousRunUnclean).toBe(false)
  })

  it('never counts a tab that is still open as stopped', async () => {
    const { openFakeTab } = createFakeBrowser()
    await startPapelizBrowserRunningMark(openFakeTab().runningMarkPorts)
    const secondTabStart = await startPapelizBrowserRunningMark(openFakeTab().runningMarkPorts)
    expect(secondTabStart.isPreviousRunUnclean).toBe(false)
  })

  it('gives every tab of the same browser restart the same finding', async () => {
    const { fakeBrowser, openFakeTab } = createFakeBrowser()
    const crashedTab = openFakeTab()
    await startPapelizBrowserRunningMark(crashedTab.runningMarkPorts)
    crashedTab.endFakeTab()
    // The browser comes back with two tabs; a third opens later in the same session.
    fakeBrowser.nowAt = 9_000
    const firstRestoredStart = await startPapelizBrowserRunningMark(openFakeTab().runningMarkPorts)
    fakeBrowser.nowAt = 9_200
    const secondRestoredStart = await startPapelizBrowserRunningMark(openFakeTab().runningMarkPorts)
    fakeBrowser.nowAt = 60_000
    const laterStart = await startPapelizBrowserRunningMark(openFakeTab().runningMarkPorts)
    for (const restartStart of [firstRestoredStart, secondRestoredStart, laterStart]) {
      expect(restartStart.isPreviousRunUnclean).toBe(true)
      expect(restartStart.thisRunStartedAt).toBe(9_000)
    }
    expect(firstRestoredStart.isFindingNewInThisTab).toBe(true)
    expect(secondRestoredStart.isFindingNewInThisTab).toBe(false)
  })

  it('doesn’t count a tab that ended while another tab ran (discarded, or its page crashed)', async () => {
    const { openFakeTab } = createFakeBrowser()
    const runningTab = openFakeTab()
    await startPapelizBrowserRunningMark(runningTab.runningMarkPorts)
    const discardedTab = openFakeTab()
    await startPapelizBrowserRunningMark(discardedTab.runningMarkPorts)
    discardedTab.endFakeTab()
    const newTabStart = await startPapelizBrowserRunningMark(openFakeTab().runningMarkPorts)
    expect(newTabStart.isPreviousRunUnclean).toBe(false)
  })

  it('marks a tab frozen when the browser freezes it, and running again when it resumes', async () => {
    const { fakeBrowser, openFakeTab } = createFakeBrowser()
    const frozenTab = openFakeTab()
    const frozenTabStart = await startPapelizBrowserRunningMark(frozenTab.runningMarkPorts)
    const fakeWindowEvents = new EventTarget()
    const fakeDocumentEvents = new EventTarget()
    followPapelizBrowserTabLifecycle(fakeWindowEvents, fakeDocumentEvents, frozenTabStart)
    const readThisTabMark = () => JSON.parse(fakeBrowser.runningMarksText ?? '{}').browserRunMarksByRunId['run-1']
    fakeDocumentEvents.dispatchEvent(new Event('freeze'))
    expect(readThisTabMark()).toMatchObject({ isFrozenByBrowser: true })
    fakeDocumentEvents.dispatchEvent(new Event('resume'))
    await new Promise((resolveRefresh) => setTimeout(resolveRefresh, 0))
    expect(readThisTabMark()?.isFrozenByBrowser).toBeUndefined()
    // Frozen, then discarded: its lock goes; a discard isn't an unclean stop, so the next start is clean.
    fakeDocumentEvents.dispatchEvent(new Event('freeze'))
    frozenTab.endFakeTab()
    expect((await startPapelizBrowserRunningMark(openFakeTab().runningMarkPorts)).isPreviousRunUnclean).toBe(false)
  })

  it('counts a frozen tab whose lock is held as running, so a later tab reads the same unclean finding', async () => {
    const { fakeBrowser, openFakeTab } = createFakeBrowser()
    const crashedTab = openFakeTab()
    await startPapelizBrowserRunningMark(crashedTab.runningMarkPorts)
    crashedTab.endFakeTab()
    fakeBrowser.nowAt = 9_000
    const restoredTab = openFakeTab()
    const restoredStart = await startPapelizBrowserRunningMark(restoredTab.runningMarkPorts)
    expect(restoredStart.isPreviousRunUnclean).toBe(true)
    restoredStart.stampFrozenByBrowser()
    fakeBrowser.nowAt = 20_000
    const laterStart = await startPapelizBrowserRunningMark(openFakeTab().runningMarkPorts)
    expect(laterStart.isPreviousRunUnclean).toBe(true)
    expect(laterStart.thisRunStartedAt).toBe(9_000)
  })

  it('keeps the unclean finding when the only tab that read it was discarded by the browser', async () => {
    const { fakeBrowser, openFakeTab } = createFakeBrowser()
    const crashedTab = openFakeTab()
    await startPapelizBrowserRunningMark(crashedTab.runningMarkPorts)
    crashedTab.endFakeTab()
    fakeBrowser.nowAt = 9_000
    const restoredTab = openFakeTab()
    const restoredStart = await startPapelizBrowserRunningMark(restoredTab.runningMarkPorts)
    restoredStart.stampFrozenByBrowser()
    restoredTab.endFakeTab()
    fakeBrowser.nowAt = 20_000
    const nextStart = await startPapelizBrowserRunningMark(openFakeTab().runningMarkPorts)
    expect(nextStart.isPreviousRunUnclean).toBe(true)
    expect(nextStart.thisRunStartedAt).toBe(9_000)
  })

  it('never brings back a mark its own tab took away while a refresh was half-way', async () => {
    const { fakeBrowser, openFakeTab } = createFakeBrowser()
    const closingTabStart = await startPapelizBrowserRunningMark(openFakeTab().runningMarkPorts)
    let releaseLockListing = () => undefined as void
    fakeBrowser.lockListingGate = new Promise<void>((resolveLockListing) => {
      releaseLockListing = resolveLockListing
    })
    const halfWayRefresh = closingTabStart.refreshLastSeen()
    // The refresh has read the marks and waits on the lock listing.
    await new Promise((resolveRefreshRead) => setTimeout(resolveRefreshRead, 0))
    closingTabStart.stampStoppedCleanly()
    fakeBrowser.lockListingGate = null
    releaseLockListing()
    await halfWayRefresh
    await new Promise((resolveLockedWrites) => setTimeout(resolveLockedWrites, 0))
    expect(JSON.parse(fakeBrowser.runningMarksText ?? '{}').browserRunMarksByRunId).toEqual({})
  })

  it('never brings back another tab’s mark that tab took away while this one refreshed', async () => {
    const { fakeBrowser, openFakeTab } = createFakeBrowser()
    const closingTabStart = await startPapelizBrowserRunningMark(openFakeTab().runningMarkPorts)
    const refreshingTabStart = await startPapelizBrowserRunningMark(openFakeTab().runningMarkPorts)
    let releaseLockListing = () => undefined as void
    fakeBrowser.lockListingGate = new Promise<void>((resolveLockListing) => {
      releaseLockListing = resolveLockListing
    })
    const halfWayRefresh = refreshingTabStart.refreshLastSeen()
    // The refresh has read the marks and waits on the lock listing.
    await new Promise((resolveRefreshRead) => setTimeout(resolveRefreshRead, 0))
    closingTabStart.stampStoppedCleanly()
    fakeBrowser.lockListingGate = null
    releaseLockListing()
    await halfWayRefresh
    await new Promise((resolveLockedWrites) => setTimeout(resolveLockedWrites, 0))
    expect(Object.keys(JSON.parse(fakeBrowser.runningMarksText ?? '{}').browserRunMarksByRunId)).toEqual(['run-2'])
  })

  it('keeps a freeze its own tab wrote while a refresh was half-way', async () => {
    const { fakeBrowser, openFakeTab } = createFakeBrowser()
    const frozenTabStart = await startPapelizBrowserRunningMark(openFakeTab().runningMarkPorts)
    let releaseLockListing = () => undefined as void
    fakeBrowser.lockListingGate = new Promise<void>((resolveLockListing) => {
      releaseLockListing = resolveLockListing
    })
    const halfWayRefresh = frozenTabStart.refreshLastSeen()
    await new Promise((resolveRefreshRead) => setTimeout(resolveRefreshRead, 0))
    frozenTabStart.stampFrozenByBrowser()
    fakeBrowser.lockListingGate = null
    releaseLockListing()
    await halfWayRefresh
    await new Promise((resolveLockedWrites) => setTimeout(resolveLockedWrites, 0))
    expect(JSON.parse(fakeBrowser.runningMarksText ?? '{}').browserRunMarksByRunId['run-1']).toMatchObject({ isFrozenByBrowser: true })
  })

  it('writes a close again under the marks’ lock, after a refresh another tab read before the close reached it', async () => {
    const { fakeBrowser, openFakeTab } = createFakeBrowser()
    const closingTab = openFakeTab()
    const closingTabStart = await startPapelizBrowserRunningMark(closingTab.runningMarkPorts)
    const refreshingTab = openFakeTab()
    const refreshingTabStart = await startPapelizBrowserRunningMark(refreshingTab.runningMarkPorts)
    let releaseLockListing = () => undefined as void
    fakeBrowser.lockListingGate = new Promise<void>((resolveLockListing) => {
      releaseLockListing = resolveLockListing
    })
    const halfWayRefresh = refreshingTabStart.refreshLastSeen()
    await new Promise((resolveRefreshListing) => setTimeout(resolveRefreshListing, 0))
    // The closing tab's write reaches the refreshing tab only after its refresh read the marks; the closing
    // tab's lock is still held, as its page hasn't gone yet.
    refreshingTab.fakeTabStorageView.staleRunningMarksText = fakeBrowser.runningMarksText
    closingTabStart.stampStoppedCleanly()
    fakeBrowser.lockListingGate = null
    releaseLockListing()
    await halfWayRefresh
    refreshingTab.fakeTabStorageView.staleRunningMarksText = null
    await new Promise((resolveLockedWrites) => setTimeout(resolveLockedWrites, 0))
    closingTab.endFakeTab()
    expect(Object.keys(JSON.parse(fakeBrowser.runningMarksText ?? '{}').browserRunMarksByRunId)).toEqual(['run-2'])
  })

  it('reads damaged marks as no marks', async () => {
    const { fakeBrowser, openFakeTab } = createFakeBrowser()
    fakeBrowser.runningMarksText = '\u0000\u0000\u0000'
    const damagedMarksStart = await startPapelizBrowserRunningMark(openFakeTab().runningMarkPorts)
    expect(damagedMarksStart.isPreviousRunUnclean).toBe(false)
    expect(JSON.parse(fakeBrowser.runningMarksText ?? '{}').browserRunMarksByRunId).toHaveProperty('run-1')
  })
})
