// Whether Papeliz in this browser closed cleanly last time. Each tab running Papeliz keeps a mark in the
// browser's storage, with when it started and was last seen, and holds a Web Lock of its own while it
// runs. Closing the tab removes its mark. The browser freezing it marks it frozen, as it may then discard it
// with no other word; resuming marks it running again. A close or a freeze is written at once and again under
// the marks' lock, and a refresh under way follows it, so no refresh brings back the mark from before. The
// browser releases a tab's lock however the tab ends,
// and keeps it while the tab is frozen, so a tab whose lock is held is running, frozen or not.
//
// The tabs of one browser session share one finding, kept beside the marks, and a later tab never replaces
// it. The first tab of a session (no other tab's lock is held) makes it: a mark nobody's lock holds, and that
// wasn't frozen, is a tab that ended without closing, so the browser or the computer stopped while Papeliz ran.
// Tabs the browser discarded after freezing them didn't end the session: the next tab keeps its finding. A
// tab that ended while others ran (its page crashed) isn't counted: its mark is just cleared. There's no
// boot time and no reason here, only "Papeliz in this browser didn't close cleanly".

const papelizBrowserRunningMarksStorageKey = 'papeliz-browser-running-marks'
const papelizBrowserRunningMarksLockName = 'papeliz-browser-running-marks'
const papelizBrowserRunLockNamePrefix = 'papeliz-browser-run-'
const papelizBrowserRunningMarkFormat = 1

export const papelizBrowserRunningMarkRefreshMilliseconds = 5 * 60 * 1000
// The marks' lock is held for a few milliseconds at a time; a wait this long means its holder stopped.
const papelizBrowserRunningMarksLockWaitMilliseconds = 10 * 1000

interface PapelizBrowserRunMark {
  papelizStartedAt: number
  papelizLastSeenAt: number
  // Frozen by the browser (Page Lifecycle), which may discard the tab with no other word.
  isFrozenByBrowser?: boolean
}

// How Papeliz in this browser stopped before the tabs running now: the same for each of them.
interface PapelizBrowserSessionFinding {
  isPreviousRunUnclean: boolean
  previousRunLastSeenAt: number | null
  // When the first of the tabs running now started: a change waiting from before it is from the run that
  // stopped.
  browserSessionStartedAt: number
}

interface PapelizBrowserRunningMarks {
  runningMarkFormat: number
  browserRunMarksByRunId: Record<string, PapelizBrowserRunMark>
  browserSessionFinding: PapelizBrowserSessionFinding | null
}

// What the mark needs from the browser, so its steps are tested with fakes.
export interface PapelizBrowserRunningMarkPorts {
  readRunningMarksText(): string | null
  writeRunningMarksText(runningMarksText: string): void
  // Resolves once this tab holds the lock, which it then keeps until the tab ends.
  holdRunLockForThisTab(runLockName: string): Promise<void>
  listHeldLockNames(): Promise<string[]>
  // The read-change-write of the marks, one tab at a time.
  withRunningMarksLock<RunningMarksTaskResult>(runningMarksTask: () => Promise<RunningMarksTaskResult>): Promise<RunningMarksTaskResult>
  readNow(): number
  createBrowserRunId(): string
}

export interface PapelizBrowserRunningMarkStart {
  isPreviousRunUnclean: boolean
  // When the tab that ended last was last seen, for the log.
  previousRunLastSeenAt: number | null
  // When this browser session's first tab started (this tab, or one still running).
  thisRunStartedAt: number
  // This tab made the finding, so it's the one to log it.
  isFindingNewInThisTab: boolean
  // Writes this tab's mark again as it stands (running, frozen or closed), and clears marks of tabs that ended
  // meanwhile.
  refreshLastSeen(): Promise<void>
  // At the tab's close: written at once, as the page may not get to wait, and again under the marks' lock.
  stampStoppedCleanly(): void
  // When the browser freezes the tab: the same.
  stampFrozenByBrowser(): void
  // When the tab comes back from a freeze or from the back-forward cache: running again, and refreshed.
  stampRunningAgain(): Promise<void>
}

function readPapelizBrowserRunningMarks(runningMarksText: string | null): PapelizBrowserRunningMarks {
  const emptyRunningMarks: PapelizBrowserRunningMarks = { runningMarkFormat: papelizBrowserRunningMarkFormat, browserRunMarksByRunId: {}, browserSessionFinding: null }
  if (runningMarksText === null) return emptyRunningMarks
  try {
    const storedRunningMarks = JSON.parse(runningMarksText) as Partial<PapelizBrowserRunningMarks> | null
    const storedRunMarksByRunId = storedRunningMarks?.browserRunMarksByRunId
    if (typeof storedRunMarksByRunId !== 'object' || storedRunMarksByRunId === null) return emptyRunningMarks
    const browserRunMarksByRunId: Record<string, PapelizBrowserRunMark> = {}
    for (const [browserRunId, storedRunMark] of Object.entries(storedRunMarksByRunId)) {
      if (typeof storedRunMark?.papelizStartedAt === 'number' && typeof storedRunMark.papelizLastSeenAt === 'number') {
        browserRunMarksByRunId[browserRunId] = {
          papelizStartedAt: storedRunMark.papelizStartedAt,
          papelizLastSeenAt: storedRunMark.papelizLastSeenAt,
          ...(storedRunMark.isFrozenByBrowser === true ? { isFrozenByBrowser: true } : {}),
        }
      }
    }
    const storedSessionFinding = storedRunningMarks?.browserSessionFinding
    const browserSessionFinding =
      typeof storedSessionFinding?.isPreviousRunUnclean === 'boolean' && typeof storedSessionFinding.browserSessionStartedAt === 'number'
        ? {
            isPreviousRunUnclean: storedSessionFinding.isPreviousRunUnclean,
            previousRunLastSeenAt: typeof storedSessionFinding.previousRunLastSeenAt === 'number' ? storedSessionFinding.previousRunLastSeenAt : null,
            browserSessionStartedAt: storedSessionFinding.browserSessionStartedAt,
          }
        : null
    return { runningMarkFormat: papelizBrowserRunningMarkFormat, browserRunMarksByRunId, browserSessionFinding }
  } catch {
    return emptyRunningMarks
  }
}

function papelizBrowserRunLockName(browserRunId: string): string {
  return `${papelizBrowserRunLockNamePrefix}${browserRunId}`
}

export async function startPapelizBrowserRunningMark(runningMarkPorts: PapelizBrowserRunningMarkPorts): Promise<PapelizBrowserRunningMarkStart> {
  const thisBrowserRunId = runningMarkPorts.createBrowserRunId()
  const thisTabStartedAt = runningMarkPorts.readNow()
  await runningMarkPorts.holdRunLockForThisTab(papelizBrowserRunLockName(thisBrowserRunId))

  // What this tab last said of itself. Every write of its mark follows it, so a refresh that finishes after the
  // tab closed or froze writes what the close or freeze wrote, never the mark from before.
  let thisTabState: 'running' | 'frozen' | 'closed' = 'running'

  // Every other tab, sorted by the locks held before the marks were read: running (its lock is held, frozen or
  // not), discarded after the browser froze it, or ended without closing. The marks of tabs that ended are
  // cleared. A mark is written only under the marks' lock by a tab already holding its own, so a mark read
  // after the listing whose lock wasn't listed is a tab that ended.
  const sortOtherTabs = (runningMarks: PapelizBrowserRunningMarks, heldLockNames: readonly string[]) => {
    const runningTabRunIds = heldLockNames
      .filter((heldLockName) => heldLockName.startsWith(papelizBrowserRunLockNamePrefix))
      .map((heldLockName) => heldLockName.slice(papelizBrowserRunLockNamePrefix.length))
      .filter((browserRunId) => browserRunId !== thisBrowserRunId)
    const runningTabMarks: PapelizBrowserRunMark[] = []
    const discardedTabMarks: PapelizBrowserRunMark[] = []
    const endedTabMarks: PapelizBrowserRunMark[] = []
    for (const [browserRunId, browserRunMark] of Object.entries(runningMarks.browserRunMarksByRunId)) {
      if (browserRunId === thisBrowserRunId) continue
      if (runningTabRunIds.includes(browserRunId)) {
        runningTabMarks.push(browserRunMark)
        continue
      }
      if (browserRunMark.isFrozenByBrowser) discardedTabMarks.push(browserRunMark)
      else endedTabMarks.push(browserRunMark)
      delete runningMarks.browserRunMarksByRunId[browserRunId]
    }
    return { runningTabCount: runningTabRunIds.length, runningTabMarks, discardedTabMarks, endedTabMarks }
  }

  // This tab's mark as its state says (gone once closed, marked while frozen), written with the marks read just
  // before, with no wait between the read and the write.
  const writeThisTabMark = (runningMarks: PapelizBrowserRunningMarks, papelizLastSeenAt: number) => {
    if (thisTabState === 'closed') {
      delete runningMarks.browserRunMarksByRunId[thisBrowserRunId]
    } else {
      const thisRunMark = runningMarks.browserRunMarksByRunId[thisBrowserRunId]
      runningMarks.browserRunMarksByRunId[thisBrowserRunId] = {
        papelizStartedAt: thisRunMark?.papelizStartedAt ?? thisTabStartedAt,
        papelizLastSeenAt,
        ...(thisTabState === 'frozen' ? { isFrozenByBrowser: true } : {}),
      }
    }
    runningMarkPorts.writeRunningMarksText(JSON.stringify(runningMarks))
  }

  const refreshThisTabMark = () =>
    runningMarkPorts.withRunningMarksLock(async () => {
      const heldLockNames = await runningMarkPorts.listHeldLockNames()
      const runningMarks = readPapelizBrowserRunningMarks(runningMarkPorts.readRunningMarksText())
      sortOtherTabs(runningMarks, heldLockNames)
      writeThisTabMark(runningMarks, runningMarkPorts.readNow())
    })

  // A close or a freeze: written at once, as the page may not get to wait, and again under the marks' lock, after
  // any refresh another tab had under way, which may have read the marks before this tab's write reached it.
  const stampThisTab = (stampedTabState: 'frozen' | 'closed') => {
    thisTabState = stampedTabState
    writeThisTabMark(readPapelizBrowserRunningMarks(runningMarkPorts.readRunningMarksText()), runningMarkPorts.readNow())
    void runningMarkPorts
      .withRunningMarksLock(async () => {
        if (thisTabState !== stampedTabState) return
        writeThisTabMark(readPapelizBrowserRunningMarks(runningMarkPorts.readRunningMarksText()), runningMarkPorts.readNow())
      })
      .catch(() => undefined)
  }

  const { browserSessionFinding, isFindingNewInThisTab } = await runningMarkPorts.withRunningMarksLock(async () => {
    const heldLockNames = await runningMarkPorts.listHeldLockNames()
    const runningMarks = readPapelizBrowserRunningMarks(runningMarkPorts.readRunningMarksText())
    const storedSessionFinding = runningMarks.browserSessionFinding
    const { runningTabCount, runningTabMarks, discardedTabMarks, endedTabMarks } = sortOtherTabs(runningMarks, heldLockNames)
    let sessionFinding: PapelizBrowserSessionFinding
    let isNewFinding = false
    if (runningTabCount > 0 && storedSessionFinding !== null) {
      // Another tab of this session still runs (frozen or not): its finding stands.
      sessionFinding = storedSessionFinding
    } else if (runningTabCount > 0) {
      const runningTabStartTimes = runningTabMarks.map((runningTabMark) => runningTabMark.papelizStartedAt)
      sessionFinding = { isPreviousRunUnclean: false, previousRunLastSeenAt: null, browserSessionStartedAt: runningTabStartTimes.length > 0 ? Math.min(...runningTabStartTimes) : thisTabStartedAt }
    } else if (endedTabMarks.length > 0) {
      // Tabs ended without closing and none runs: the browser or the computer stopped while Papeliz ran.
      sessionFinding = {
        isPreviousRunUnclean: true,
        previousRunLastSeenAt: Math.max(...endedTabMarks.map((endedTabMark) => endedTabMark.papelizLastSeenAt)),
        browserSessionStartedAt: thisTabStartedAt,
      }
      isNewFinding = true
    } else if (discardedTabMarks.length > 0 && storedSessionFinding !== null) {
      // The session's tabs were only discarded by the browser: it goes on, with its finding.
      sessionFinding = storedSessionFinding
    } else {
      // Every tab closed cleanly: a new session, and a clean one.
      sessionFinding = { isPreviousRunUnclean: false, previousRunLastSeenAt: null, browserSessionStartedAt: thisTabStartedAt }
      isNewFinding = true
    }
    runningMarks.browserSessionFinding = sessionFinding
    writeThisTabMark(runningMarks, thisTabStartedAt)
    return { browserSessionFinding: sessionFinding, isFindingNewInThisTab: isNewFinding }
  })

  return {
    isPreviousRunUnclean: browserSessionFinding.isPreviousRunUnclean,
    previousRunLastSeenAt: browserSessionFinding.previousRunLastSeenAt,
    thisRunStartedAt: browserSessionFinding.browserSessionStartedAt,
    isFindingNewInThisTab,
    refreshLastSeen: refreshThisTabMark,
    stampStoppedCleanly: () => stampThisTab('closed'),
    stampFrozenByBrowser: () => stampThisTab('frozen'),
    stampRunningAgain: () => {
      thisTabState = 'running'
      return refreshThisTabMark()
    },
  }
}

// The tab's own life (Page Lifecycle): closing it takes its mark away, the browser freezing it marks it frozen,
// and coming back (from a freeze, or from the back-forward cache) marks it running again.
export function followPapelizBrowserTabLifecycle(
  windowEvents: EventTarget,
  documentEvents: EventTarget,
  browserRunningMark: Pick<PapelizBrowserRunningMarkStart, 'stampRunningAgain' | 'stampStoppedCleanly' | 'stampFrozenByBrowser'>,
): void {
  const markRunningAgain = () => void browserRunningMark.stampRunningAgain().catch(() => undefined)
  windowEvents.addEventListener('pagehide', () => browserRunningMark.stampStoppedCleanly())
  windowEvents.addEventListener('pageshow', (pageShowEvent) => {
    if ((pageShowEvent as PageTransitionEvent).persisted) markRunningAgain()
  })
  documentEvents.addEventListener('freeze', () => browserRunningMark.stampFrozenByBrowser())
  documentEvents.addEventListener('resume', markRunningAgain)
}

// The browser's own ports, or null where there's no localStorage or Web Locks (an old browser, a test).
export function createPapelizBrowserRunningMarkPorts(): PapelizBrowserRunningMarkPorts | null {
  if (typeof window === 'undefined' || typeof navigator === 'undefined' || !navigator.locks || typeof crypto?.randomUUID !== 'function') return null
  let browserStorage: Storage
  try {
    browserStorage = window.localStorage
  } catch {
    return null
  }
  return {
    readRunningMarksText: () => browserStorage.getItem(papelizBrowserRunningMarksStorageKey),
    writeRunningMarksText: (runningMarksText) => {
      try {
        browserStorage.setItem(papelizBrowserRunningMarksStorageKey, runningMarksText)
      } catch {
        // A full storage keeps the marks it had.
      }
    },
    holdRunLockForThisTab: (runLockName) =>
      new Promise<void>((resolveLockHeld) => {
        void navigator.locks.request(runLockName, () => {
          resolveLockHeld()
          // Never settles, so the lock is held until the tab ends.
          return new Promise<void>(() => undefined)
        })
      }),
    listHeldLockNames: async () => ((await navigator.locks.query()).held ?? []).flatMap((heldLock) => (heldLock.name ? [heldLock.name] : [])),
    withRunningMarksLock: async (runningMarksTask) => {
      try {
        return await navigator.locks.request(papelizBrowserRunningMarksLockName, { signal: AbortSignal.timeout(papelizBrowserRunningMarksLockWaitMilliseconds) }, runningMarksTask)
      } catch (lockWaitError) {
        if (!(lockWaitError instanceof DOMException && lockWaitError.name === 'TimeoutError')) throw lockWaitError
        // A tab the browser froze just after it was given the marks' lock keeps it until it resumes. Each task
        // only writes its own tab's state again, so the lock is taken from it rather than waited on.
        return navigator.locks.request(papelizBrowserRunningMarksLockName, { steal: true }, runningMarksTask)
      }
    },
    readNow: () => Date.now(),
    createBrowserRunId: () => crypto.randomUUID(),
  }
}
