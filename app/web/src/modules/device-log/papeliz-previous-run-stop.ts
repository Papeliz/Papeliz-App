import { isPapelizMobileApp } from 'virtual:papeliz-mobile-platform-availability'
import type { PapelizDesktopPreviousRunStop } from '../desktop/papeliz-desktop-platform-contract'
import { loadPapelizDesktopPlatformOnce } from '../desktop/papeliz-desktop-platform-store'
import {
  createPapelizBrowserRunningMarkPorts,
  followPapelizBrowserTabLifecycle,
  papelizBrowserRunningMarkRefreshMilliseconds,
  startPapelizBrowserRunningMark,
} from './papeliz-browser-running-mark'
import { writePapelizDeviceLogLine } from './papeliz-device-log'

// How Papeliz stopped last time, found once per start. In the desktop app the native side keeps the
// running mark and reads the system's log (app/desktop/src/papeliz_desktop_running_mark.rs), and logs
// the stop itself. In a browser this page keeps its own mark (papeliz-browser-running-mark.ts) and logs
// an unclean stop here. Sync asks this before it uploads an emptied file: one found after an unclean
// stop is held, not uploaded.

export interface PapelizPreviousRunStop {
  previousRunStopPlace: 'desktop' | 'browser'
  isPreviousRunUnclean: boolean
  // When this run started, by this device's clock (in a browser, this session's first tab): a change waiting
  // from before it is from the run that stopped.
  thisRunStartedAt: number
  // What the desktop app found; null in a browser.
  desktopPreviousRunStop: PapelizDesktopPreviousRunStop | null
}

let papelizPreviousRunStopFinding: Promise<PapelizPreviousRunStop> | null = null

export function readPapelizPreviousRunStopOnce(): Promise<PapelizPreviousRunStop> {
  papelizPreviousRunStopFinding ??= findPapelizPreviousRunStop()
  return papelizPreviousRunStopFinding
}

async function findPapelizPreviousRunStop(): Promise<PapelizPreviousRunStop> {
  const pageStartedAt = Date.now()
  const papelizDesktopPlatform = await loadPapelizDesktopPlatformOnce().catch(() => null)
  if (papelizDesktopPlatform) {
    try {
      const desktopPreviousRunStop = papelizDesktopPlatform.readDesktopPreviousRunStop ? await papelizDesktopPlatform.readDesktopPreviousRunStop() : null
      return {
        previousRunStopPlace: 'desktop',
        isPreviousRunUnclean: desktopPreviousRunStop?.previousRunStopKind === 'unclean',
        thisRunStartedAt: desktopPreviousRunStop?.thisRunStartedAt ?? pageStartedAt,
        desktopPreviousRunStop,
      }
    } catch {
      return { previousRunStopPlace: 'desktop', isPreviousRunUnclean: false, thisRunStartedAt: pageStartedAt, desktopPreviousRunStop: null }
    }
  }

  const browserRunningMarkPorts = createPapelizBrowserRunningMarkPorts()
  if (!browserRunningMarkPorts) return { previousRunStopPlace: 'browser', isPreviousRunUnclean: false, thisRunStartedAt: pageStartedAt, desktopPreviousRunStop: null }
  const browserRunningMark = await startPapelizBrowserRunningMark(browserRunningMarkPorts)
  window.setInterval(() => void browserRunningMark.refreshLastSeen().catch(() => undefined), papelizBrowserRunningMarkRefreshMilliseconds)
  followPapelizBrowserTabLifecycle(window, document, browserRunningMark)
  // Every tab of this browser session reads the same finding; the tab that made it logs it.
  if (browserRunningMark.isPreviousRunUnclean && browserRunningMark.isFindingNewInThisTab) {
    const lastSeenWords = browserRunningMark.previousRunLastSeenAt === null ? '' : ` Last seen running ${new Date(browserRunningMark.previousRunLastSeenAt).toISOString()}.`
    // The phone app keeps the same mark in its web view, so its log line names the phone.
    writePapelizDeviceLogLine('unclean-stop', `Papeliz ${isPapelizMobileApp ? 'on this phone' : 'in this browser'} didn't close cleanly.${lastSeenWords}`)
  }
  return {
    previousRunStopPlace: 'browser',
    isPreviousRunUnclean: browserRunningMark.isPreviousRunUnclean,
    thisRunStartedAt: browserRunningMark.thisRunStartedAt,
    desktopPreviousRunStop: null,
  }
}
