import { isPapelizDesktopApp } from 'virtual:papeliz-desktop-platform-availability'
import { loadPapelizMobilePlatform } from 'virtual:papeliz-mobile-platform'
import { isPapelizMobileApp } from 'virtual:papeliz-mobile-platform-availability'
import { Download, RotateCw } from 'lucide-react'
import { useEffect } from 'react'
import { usePapelizDesktopPlatformStore } from '../desktop/papeliz-desktop-platform-store'
import { PapelizPillButton } from '../ui/papeliz-buttons'
import { joinPapelizClassNames } from '../ui/papeliz-class-names'
import {
  describePapelizDownloadPageAddress,
  describePapelizReleaseVersionFileAddress,
  describePapelizReleaseVersionForNotice,
  describePapelizWebAppVersionFileAddress,
  papelizReleaseChannel,
  papelizWebAppReleaseVersionText,
  type PapelizDownloadPagePlatform,
} from './papeliz-new-version-check'
import { reloadPapelizWebAppIntoNewerVersion, usePapelizNewVersionStore, type PapelizNewerVersionFound } from './papeliz-new-version-store'

// The new-version notice's parts: the bottom notice at launch, the bell's Updates row and its count, and a Nightly copy's
// own badge. Every copy checks: the desktop and mobile apps their channel's file on GitHub, and the web app its own.

// A Nightly copy carries a plain "Nightly" badge beside Papeliz, whether or not a newer one is out. The web app is
// always Stable.
export const isPapelizNightlyCopy = (isPapelizDesktopApp || isPapelizMobileApp) && papelizReleaseChannel === 'nightly'

async function readReleaseVersionFileTextWithFetch(fetchVersionFile: typeof fetch, versionFileAddress: string, versionFileRequestInit: RequestInit): Promise<string> {
  const versionFileResponse = await fetchVersionFile(versionFileAddress, versionFileRequestInit)
  if (!versionFileResponse.ok) throw new Error(`The version file answered ${versionFileResponse.status}.`)
  return versionFileResponse.text()
}

// An app's button: its own download page, in the system browser.
function createPapelizDownloadPageAction(downloadPagePlatform: PapelizDownloadPagePlatform, openLinkInSystemBrowser: (externalLinkUrl: string) => Promise<void>) {
  return {
    newVersionActionKind: 'download' as const,
    downloadPageAddress: describePapelizDownloadPageAddress(downloadPagePlatform, papelizReleaseChannel),
    openLinkInSystemBrowser,
  }
}

// Starts the launch's one check: an app's once its native side has loaded, the web app's at once. Papeliz for Windows
// is the desktop app's one copy today, and Papeliz for Android the mobile app's.
function usePapelizNewVersionCheckAtLaunch() {
  const papelizDesktopPlatform = usePapelizDesktopPlatformStore((desktopPlatformState) => desktopPlatformState.papelizDesktopPlatform)
  const checkForNewerPapelizVersionOnce = usePapelizNewVersionStore((newVersionState) => newVersionState.checkForNewerPapelizVersionOnce)
  useEffect(() => {
    if (isPapelizDesktopApp) {
      if (papelizDesktopPlatform === null) return undefined
      void checkForNewerPapelizVersionOnce({
        papelizReleasePlatform: 'windows',
        papelizReleaseChannel,
        runningAppReleaseVersionText: papelizDesktopPlatform.desktopAppSemverVersion,
        releaseVersionFileAddress: describePapelizReleaseVersionFileAddress(papelizReleaseChannel),
        readReleaseVersionFileText: (versionFileAddress) =>
          readReleaseVersionFileTextWithFetch(papelizDesktopPlatform.fetchFromDesktopNativeSide, versionFileAddress, { method: 'GET' }),
        newVersionAction: createPapelizDownloadPageAction('windows', (externalLinkUrl) => papelizDesktopPlatform.openLinkInSystemBrowser(externalLinkUrl)),
      })
      return undefined
    }
    if (!isPapelizMobileApp) {
      // The web app: its own version file, read fresh from its own address, and Reload.
      void checkForNewerPapelizVersionOnce({
        papelizReleasePlatform: 'web',
        papelizReleaseChannel: 'stable',
        runningAppReleaseVersionText: papelizWebAppReleaseVersionText,
        releaseVersionFileAddress: describePapelizWebAppVersionFileAddress(import.meta.env.BASE_URL),
        readReleaseVersionFileText: (versionFileAddress) => readReleaseVersionFileTextWithFetch(fetch, versionFileAddress, { method: 'GET', cache: 'no-store' }),
        newVersionAction: { newVersionActionKind: 'reload', reloadIntoNewerVersion: () => reloadPapelizWebAppIntoNewerVersion() },
      })
      return undefined
    }
    let isMobileCheckStillWanted = true
    void loadPapelizMobilePlatform().then(
      (mobilePlatformLoadResult) => {
        if (!isMobileCheckStillWanted || mobilePlatformLoadResult.papelizMobilePlatformAvailability !== 'in-the-mobile-app') return
        const { papelizMobilePlatform } = mobilePlatformLoadResult
        void checkForNewerPapelizVersionOnce({
          papelizReleasePlatform: 'android',
          papelizReleaseChannel,
          runningAppReleaseVersionText: papelizMobilePlatform.mobileAppVersion,
          releaseVersionFileAddress: describePapelizReleaseVersionFileAddress(papelizReleaseChannel),
          readReleaseVersionFileText: (versionFileAddress) =>
            readReleaseVersionFileTextWithFetch(papelizMobilePlatform.fetchFromMobileNativeSide, versionFileAddress, { method: 'GET' }),
          newVersionAction: createPapelizDownloadPageAction('android', (externalLinkUrl) => papelizMobilePlatform.openLinkInSystemBrowser(externalLinkUrl)),
        })
      },
      () => undefined,
    )
    return () => {
      isMobileCheckStillWanted = false
    }
  }, [papelizDesktopPlatform, checkForNewerPapelizVersionOnce])
}

// The notices' filled icon in this notice's blue: a disc in its ink with a down arrow cut out in its ground.
function PapelizNewVersionFilledIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={joinPapelizClassNames('flex-none', className)}>
      <circle cx="12" cy="12" r="12" fill="currentColor" />
      <g fill="none" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" style={{ stroke: 'var(--papeliz-notice-ground)' }}>
        <path d="M12 6.8v9.4" />
        <path d="m7.9 12.3 4.1 4.1 4.1-4.1" />
      </g>
    </svg>
  )
}

// Every copy's words: "New Version Available (v1.1.0)", or "New Version (v1.1.0)" in a phone's bottom notice.
function describeNewerPapelizVersionTitle(newerPapelizVersionFound: PapelizNewerVersionFound): string {
  return `New Version Available (${describePapelizReleaseVersionForNotice(newerPapelizVersionFound.newerReleaseVersion)})`
}

function describeNewerPapelizVersionShortTitle(newerPapelizVersionFound: PapelizNewerVersionFound): string {
  return `New Version (${describePapelizReleaseVersionForNotice(newerPapelizVersionFound.newerReleaseVersion)})`
}

const papelizNewVersionActionLabels: Record<PapelizNewerVersionFound['newVersionActionKind'], string> = { download: 'Download', reload: 'Reload' }

const papelizNewVersionDescriptions: Record<PapelizNewerVersionFound['newVersionActionKind'], string> = {
  download: 'New version of Papeliz is available, download the latest version to stay up to date.',
  reload: 'New version of Papeliz is available, reload to stay up to date.',
}

// The bottom notice, at the top of the notice stack, at every launch while a newer version is out: one row, outlined in
// its ink as the app's notices are, with Not Now on the left and Download (Reload on the web) on the right. Not Now
// closes it for this launch only. Below 640 px its words shorten so the row fits a phone.
function PapelizNewVersionBottomNoticeAtLaunch() {
  usePapelizNewVersionCheckAtLaunch()
  const newerPapelizVersionFound = usePapelizNewVersionStore((newVersionState) => newVersionState.newerPapelizVersionFound)
  const isNewVersionBottomNoticeClosedThisLaunch = usePapelizNewVersionStore((newVersionState) => newVersionState.isNewVersionBottomNoticeClosedThisLaunch)
  const closeNewVersionBottomNoticeThisLaunch = usePapelizNewVersionStore((newVersionState) => newVersionState.closeNewVersionBottomNoticeThisLaunch)
  const takeNewerPapelizVersion = usePapelizNewVersionStore((newVersionState) => newVersionState.takeNewerPapelizVersion)
  if (newerPapelizVersionFound === null || isNewVersionBottomNoticeClosedThisLaunch) return null
  return (
    <div role="status" data-papeliz-notice-tone="new-version" className="papeliz-new-version-notice papeliz-notice-enter pointer-events-auto">
      <PapelizNewVersionFilledIcon className="size-5" />
      <span className="min-w-0 flex-1 truncate font-semibold">
        <span className="max-sm:hidden">{describeNewerPapelizVersionTitle(newerPapelizVersionFound)}</span>
        <span className="sm:hidden">{describeNewerPapelizVersionShortTitle(newerPapelizVersionFound)}</span>
      </span>
      <PapelizPillButton pillButtonVariant="line" pillButtonSize="small" className="flex-none" onClick={closeNewVersionBottomNoticeThisLaunch}>
        Not Now
      </PapelizPillButton>
      <PapelizPillButton pillButtonVariant="primary" pillButtonSize="small" className="flex-none" onClick={() => void takeNewerPapelizVersion()}>
        {papelizNewVersionActionLabels[newerPapelizVersionFound.newVersionActionKind]}
      </PapelizPillButton>
    </div>
  )
}

// The bell's Updates section, above Waiting on You, while a newer version is out: one outlined row with the title, the
// description, and Download (Reload on the web) across its full width. It has no Not Now: the row and the bell's count
// stay until the copy is updated, and opening the panel doesn't clear them.
export function PapelizNewVersionNotificationsSection({ onNotificationsPanelClose }: { onNotificationsPanelClose: () => void }) {
  const newerPapelizVersionFound = usePapelizNewVersionStore((newVersionState) => newVersionState.newerPapelizVersionFound)
  const takeNewerPapelizVersion = usePapelizNewVersionStore((newVersionState) => newVersionState.takeNewerPapelizVersion)
  if (newerPapelizVersionFound === null) return null
  const NewVersionActionIcon = newerPapelizVersionFound.newVersionActionKind === 'reload' ? RotateCw : Download
  return (
    <section aria-labelledby="papeliz-topbar-notifications-updates-label">
      <h3 id="papeliz-topbar-notifications-updates-label" className="papeliz-topbar-notifications-label">
        Updates
      </h3>
      <div data-papeliz-notice-tone="new-version" className="papeliz-new-version-notifications-row">
        <div className="flex items-center gap-2.5">
          <PapelizNewVersionFilledIcon className="size-[22px]" />
          <span className="papeliz-topbar-notifications-waiting-words">
            <span className="papeliz-topbar-notifications-waiting-title">{describeNewerPapelizVersionTitle(newerPapelizVersionFound)}</span>
            <span className="papeliz-topbar-notifications-waiting-line">{papelizNewVersionDescriptions[newerPapelizVersionFound.newVersionActionKind]}</span>
          </span>
        </div>
        <PapelizPillButton
          pillButtonVariant="primary"
          pillButtonSize="small"
          className="mt-2.5 w-full"
          onClick={() => {
            onNotificationsPanelClose()
            void takeNewerPapelizVersion()
          }}
        >
          <NewVersionActionIcon className="size-3.5" aria-hidden="true" />
          {papelizNewVersionActionLabels[newerPapelizVersionFound.newVersionActionKind]}
        </PapelizPillButton>
      </div>
    </section>
  )
}

// The bell's count for the new version: one while a newer version is out.
export function usePapelizNewVersionWaitingCount(): number {
  return usePapelizNewVersionStore((newVersionState) => (newVersionState.newerPapelizVersionFound === null ? 0 : 1))
}

// "Nightly", plain, beside Papeliz in the blue bar and on the start card, in a Nightly copy only.
export function PapelizNightlyBadge({ nightlyBadgePlace }: { nightlyBadgePlace: 'top-bar' | 'start-card' }) {
  if (!isPapelizNightlyCopy) return null
  return <span className={joinPapelizClassNames('papeliz-nightly-badge', nightlyBadgePlace === 'start-card' && 'papeliz-nightly-badge-start-card')}>Nightly</span>
}

export const PapelizNewVersionBottomNotice = PapelizNewVersionBottomNoticeAtLaunch
