import { CircleAlert, Lightbulb } from 'lucide-react'
import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { PapelizPillButton } from '../ui/papeliz-buttons'
import { PapelizNameHighlightedWords } from '../ui/papeliz-name-highlighted-words'
import { describePapelizDownloadPageAddress, papelizDesktopAppDownloadPageUrl, papelizReleaseChannel } from './papeliz-new-version-check'

// The start card's panel error: what a press on the start card shows when it can't run here, in place of the right-hand
// panel's content (Recent Vaults' list, New Vault's form, Templates…), under the panel's own name. It is drawn as the
// panel's own empty look: the icon in its tile (red here), the title and the description; then the options in More
// Info's light green card, as bullets, since any one of them fixes it; then Cancel, which brings the panel's content
// back, and the state's action, side by side under them. There is no close button: Cancel, or Esc inside it, does that.
// The options are only those that work where Papeliz runs, and where none does the card is left out.

// Each problem the start card can meet, by what the person tried.
export type PapelizStartCardErrorKind =
  // Open Vault where the browser has no folder window at all (Firefox, Safari), but keeps browser vaults.
  | 'no-folder-access'
  // Open Vault where the browser has a folder window but can't write into a folder.
  | 'folder-saving-blocked'
  // A folder window that wouldn't open: inside another site's page, or refused from a click.
  | 'folder-window-wont-open'
  // A folder picked, and the browser not allowed to change it.
  | 'permission-refused'
  // A Recent Vaults row whose folder was moved, renamed or deleted.
  | 'folder-not-found'
  // Browser Storage, in New Vault's form, where the browser keeps no vault (some private windows, site data off).
  | 'browser-storage-off'
  // New Vault or Open Vault where the browser can keep a vault neither in a folder nor in itself.
  | 'nowhere-to-keep-a-vault'

// What Try Again does after a folder window wouldn't open: opens it again at once (Open Vault), or only turns opening
// folders back on for the next press (New Vault's Browse…, a template's folder). Null where trying again can't help:
// inside another site's page.
export type PapelizStartCardFolderWindowRetry = 'reopen-folder-window' | 'turn-folder-window-back-on'

export type PapelizStartCardPanelErrorRequest =
  | { startCardErrorKind: 'no-folder-access' | 'folder-saving-blocked' | 'permission-refused' | 'browser-storage-off' | 'nowhere-to-keep-a-vault' }
  | { startCardErrorKind: 'folder-window-wont-open'; startCardFolderWindowRetry: PapelizStartCardFolderWindowRetry | null }
  // Its Recent Vaults row's name, or null where no row named it.
  | { startCardErrorKind: 'folder-not-found'; missingVaultFolderName: string | null }

// The action at the error's right, which the start card runs.
export type PapelizStartCardErrorAction = 'new-vault' | 'try-again' | 'open-vault' | 'use-folder-storage' | 'try-sample'

// Where Papeliz runs, which decides the options an error offers and the app it links to.
export type PapelizStartCardErrorPlatform =
  // A browser on a computer: another browser may open folders, and the Desktop App is offered.
  | { startCardErrorPlatformKind: 'desktop-browser' }
  // A phone's or tablet's browser: the phone app is offered where it would fix the problem and its system has a
  // download page; null where it has none (iPhone and iPad today).
  | { startCardErrorPlatformKind: 'mobile-browser'; mobileAppDownloadPageUrl: string | null }
  // Papeliz for Windows, and Papeliz for Android and iOS: already the app, so no download, and no browser to change.
  | { startCardErrorPlatformKind: 'desktop-app' }
  | { startCardErrorPlatformKind: 'mobile-app' }

export interface PapelizStartCardErrorDownloadLink {
  startCardErrorDownloadLinkLabel: 'Download the Desktop App' | 'Download the App'
  startCardErrorDownloadPageUrl: string
}

export interface PapelizStartCardPanelErrorWords {
  startCardPanelErrorTitle: string
  startCardPanelErrorDescription: string
  // Alternatives, any one of which fixes it, the most immediate first.
  startCardPanelErrorOptions: string[]
  // The last option, a text link to the app's download page, where that app would fix it.
  startCardPanelErrorDownloadLink: PapelizStartCardErrorDownloadLink | null
  startCardPanelErrorAction: { startCardErrorAction: PapelizStartCardErrorAction; startCardErrorActionLabel: string } | null
}

export const papelizStartCardErrorOptionsHeading = 'Choose One of These Options'

// What the browser says it is: its user agent, and how many touch points its screen has.
export interface PapelizStartCardErrorBrowserReading {
  userAgent?: string | undefined
  maxTouchPoints?: number | undefined
}

// The platform, from the build (Papeliz for Windows, the phone app) and else from the browser: Android's browsers get
// Android's download page for this build's channel; iPhone and iPad, whose Safari on iPadOS names itself a Mac but
// has a touch screen, get none yet; every other browser is a computer's.
export function describePapelizStartCardErrorPlatform({
  isRunningInPapelizDesktopApp,
  isRunningInPapelizMobileApp,
  startCardErrorBrowserReading,
}: {
  isRunningInPapelizDesktopApp: boolean
  isRunningInPapelizMobileApp: boolean
  startCardErrorBrowserReading: PapelizStartCardErrorBrowserReading | undefined
}): PapelizStartCardErrorPlatform {
  if (isRunningInPapelizDesktopApp) return { startCardErrorPlatformKind: 'desktop-app' }
  if (isRunningInPapelizMobileApp) return { startCardErrorPlatformKind: 'mobile-app' }
  const browserUserAgent = startCardErrorBrowserReading?.userAgent ?? ''
  if (/\bAndroid\b/.test(browserUserAgent)) {
    return { startCardErrorPlatformKind: 'mobile-browser', mobileAppDownloadPageUrl: describePapelizDownloadPageAddress('android', papelizReleaseChannel) }
  }
  const isIPadOsSafari = /\bMacintosh\b/.test(browserUserAgent) && (startCardErrorBrowserReading?.maxTouchPoints ?? 0) > 1
  if (/\biPhone\b|\biPad\b|\biPod\b/.test(browserUserAgent) || isIPadOsSafari) return { startCardErrorPlatformKind: 'mobile-browser', mobileAppDownloadPageUrl: null }
  return { startCardErrorPlatformKind: 'desktop-browser' }
}

const createVaultInBrowserStorageOption = 'Select New Vault to Create a Vault in Browser Storage.'
const useAnotherComputerBrowserOption = 'Use Papeliz in another browser (Chrome, Edge or Brave) on your computer.'
const openInSeparateBrowserTabOption = 'Open Papeliz in a separate browser tab.'
const useRegularBrowserWindowOption = 'Use a regular browser window instead of private browsing.'
const allowBrowserStorageOption = 'Allow Papeliz to store data in your browser settings.'

// How far an app would get past each problem: the Desktop App opens and saves folders and keeps its own vaults, so it
// fixes all but a gone folder; the phone app opens no folder, so it fixes only where the browser won't store a vault.
const startCardErrorKindsTheDesktopAppFixes: readonly PapelizStartCardErrorKind[] = [
  'no-folder-access',
  'folder-saving-blocked',
  'folder-window-wont-open',
  'permission-refused',
  'browser-storage-off',
  'nowhere-to-keep-a-vault',
]
const startCardErrorKindsThePhoneAppFixes: readonly PapelizStartCardErrorKind[] = ['browser-storage-off', 'nowhere-to-keep-a-vault']

function describeStartCardErrorDownloadLink(
  startCardErrorKind: PapelizStartCardErrorKind,
  startCardErrorPlatform: PapelizStartCardErrorPlatform,
): PapelizStartCardErrorDownloadLink | null {
  switch (startCardErrorPlatform.startCardErrorPlatformKind) {
    case 'desktop-browser':
      return startCardErrorKindsTheDesktopAppFixes.includes(startCardErrorKind)
        ? { startCardErrorDownloadLinkLabel: 'Download the Desktop App', startCardErrorDownloadPageUrl: papelizDesktopAppDownloadPageUrl }
        : null
    case 'mobile-browser':
      return startCardErrorPlatform.mobileAppDownloadPageUrl !== null && startCardErrorKindsThePhoneAppFixes.includes(startCardErrorKind)
        ? { startCardErrorDownloadLinkLabel: 'Download the App', startCardErrorDownloadPageUrl: startCardErrorPlatform.mobileAppDownloadPageUrl }
        : null
    case 'desktop-app':
    case 'mobile-app':
      return null
  }
}

// Every error's words where Papeliz runs: only the options that work there, and its download link where an app helps.
export function describePapelizStartCardPanelError(
  startCardPanelErrorRequest: PapelizStartCardPanelErrorRequest,
  startCardErrorPlatform: PapelizStartCardErrorPlatform,
): PapelizStartCardPanelErrorWords {
  const startCardErrorPlatformKind = startCardErrorPlatform.startCardErrorPlatformKind
  const isInABrowser = startCardErrorPlatformKind === 'desktop-browser' || startCardErrorPlatformKind === 'mobile-browser'
  // Another browser on a computer opens folders; no phone browser does, so a phone's browser doesn't suggest one.
  const anotherComputerBrowserOptions = startCardErrorPlatformKind === 'desktop-browser' ? [useAnotherComputerBrowserOption] : []
  const browserWindowAndStorageOptions = isInABrowser ? [useRegularBrowserWindowOption, allowBrowserStorageOption] : []
  const startCardPanelErrorDownloadLink = describeStartCardErrorDownloadLink(startCardPanelErrorRequest.startCardErrorKind, startCardErrorPlatform)
  switch (startCardPanelErrorRequest.startCardErrorKind) {
    case 'no-folder-access':
      return {
        startCardPanelErrorTitle: 'Folder Access Unavailable',
        startCardPanelErrorDescription: 'This browser doesn’t support opening folders on your computer.',
        startCardPanelErrorOptions: [createVaultInBrowserStorageOption, ...anotherComputerBrowserOptions],
        startCardPanelErrorDownloadLink,
        startCardPanelErrorAction: { startCardErrorAction: 'new-vault', startCardErrorActionLabel: 'New Vault' },
      }
    case 'folder-saving-blocked':
      return {
        startCardPanelErrorTitle: 'Folder Saving Unavailable',
        startCardPanelErrorDescription: 'This browser can open folders but doesn’t support saving changes to them.',
        startCardPanelErrorOptions: [createVaultInBrowserStorageOption, ...anotherComputerBrowserOptions],
        startCardPanelErrorDownloadLink,
        startCardPanelErrorAction: { startCardErrorAction: 'new-vault', startCardErrorActionLabel: 'New Vault' },
      }
    case 'folder-window-wont-open': {
      // Inside another site's page the folder window never opens, so Try Again is left out there.
      const isRetryOffered = startCardPanelErrorRequest.startCardFolderWindowRetry !== null
      return {
        startCardPanelErrorTitle: 'Folder Window Didn’t Open',
        startCardPanelErrorDescription: 'Your browser couldn’t open the folder selection window.',
        startCardPanelErrorOptions: [
          ...(isRetryOffered ? ['Select Try Again to open the folder window.'] : []),
          ...(isInABrowser ? [openInSeparateBrowserTabOption] : []),
        ],
        startCardPanelErrorDownloadLink,
        startCardPanelErrorAction: isRetryOffered ? { startCardErrorAction: 'try-again', startCardErrorActionLabel: 'Try Again' } : null,
      }
    }
    case 'permission-refused':
      return {
        startCardPanelErrorTitle: 'Folder Permission Required',
        startCardPanelErrorDescription: 'Papeliz needs permission to make changes to this folder.',
        startCardPanelErrorOptions: ['Select Try Again and allow editing when your browser asks.'],
        startCardPanelErrorDownloadLink,
        startCardPanelErrorAction: { startCardErrorAction: 'try-again', startCardErrorActionLabel: 'Try Again' },
      }
    case 'folder-not-found':
      return {
        startCardPanelErrorTitle: 'Vault Folder Not Found',
        startCardPanelErrorDescription:
          startCardPanelErrorRequest.missingVaultFolderName === null
            ? 'The vault’s folder couldn’t be found because it was moved, renamed or deleted.'
            : `“${startCardPanelErrorRequest.missingVaultFolderName}” couldn’t be found because it was moved, renamed or deleted.`,
        startCardPanelErrorOptions: ['If moved or renamed, select Open Vault to locate it.', 'If deleted, remove it from Recent Vaults.'],
        startCardPanelErrorDownloadLink,
        startCardPanelErrorAction: { startCardErrorAction: 'open-vault', startCardErrorActionLabel: 'Open Vault' },
      }
    case 'browser-storage-off':
      return {
        startCardPanelErrorTitle: 'Browser Storage Unavailable',
        startCardPanelErrorDescription: 'This browser isn’t allowing Papeliz to store vaults, which may happen in private browsing.',
        startCardPanelErrorOptions: ['Select Use Folder Storage to save your vault on your computer.', ...browserWindowAndStorageOptions],
        startCardPanelErrorDownloadLink,
        startCardPanelErrorAction: { startCardErrorAction: 'use-folder-storage', startCardErrorActionLabel: 'Use Folder Storage' },
      }
    case 'nowhere-to-keep-a-vault':
      return {
        startCardPanelErrorTitle: 'Vault Storage Unavailable',
        // The phone app is no browser: its own words say the device won't keep one.
        startCardPanelErrorDescription: isInABrowser
          ? 'This browser doesn’t support folder access and isn’t allowing vault storage.'
          : 'This device doesn’t support folder access and isn’t allowing vault storage.',
        startCardPanelErrorOptions: [...anotherComputerBrowserOptions, ...browserWindowAndStorageOptions],
        startCardPanelErrorDownloadLink,
        startCardPanelErrorAction: { startCardErrorAction: 'try-sample', startCardErrorActionLabel: 'Try Sample' },
      }
  }
}

// More Info's light green fix card keeps its colours on the window; the panel gives the card the same ones.
const papelizStartCardPanelErrorFixCardStyle = {
  '--papeliz-issue-fix-ground': 'color-mix(in srgb, var(--color-papeliz-diff-added) 70%, var(--color-papeliz-surface))',
  '--papeliz-issue-fix-ink': 'var(--color-papeliz-diff-added-ink)',
  '--papeliz-issue-fix-line': 'color-mix(in srgb, var(--color-papeliz-diff-added-ink) 18%, var(--color-papeliz-diff-added))',
} as CSSProperties

interface PapelizStartCardPanelErrorProps {
  // The panel's own name, kept as its heading over the error ("Recent Vaults", "New Vault", "Templates"…).
  startPagePanelTitle: string
  startPagePanelHeadingId: string
  startCardPanelErrorRequest: PapelizStartCardPanelErrorRequest
  startCardErrorPlatform: PapelizStartCardErrorPlatform
  // Runs from the action's own click, so a folder window it opens has the click it needs.
  onStartCardErrorAction: (startCardErrorAction: PapelizStartCardErrorAction) => void
  onStartCardPanelErrorCancel: () => void
}

export function PapelizStartCardPanelError({
  startPagePanelTitle,
  startPagePanelHeadingId,
  startCardPanelErrorRequest,
  startCardErrorPlatform,
  onStartCardErrorAction,
  onStartCardPanelErrorCancel,
}: PapelizStartCardPanelErrorProps) {
  const startCardPanelErrorTitleRef = useRef<HTMLHeadingElement>(null)
  // What focus goes back to when the error goes: read once, as it appears (an effect that runs again, as React's
  // development checks do, would find the error's own title).
  const [focusedBeforeStartCardPanelError] = useState(() =>
    document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null,
  )
  // Focus moves to the error's title as it appears, so it is read out, and goes back where it was once it's gone.
  useEffect(() => {
    startCardPanelErrorTitleRef.current?.focus({ preventScroll: true })
    return () => {
      if (focusedBeforeStartCardPanelError?.isConnected && (document.activeElement === null || document.activeElement === document.body)) {
        focusedBeforeStartCardPanelError.focus({ preventScroll: true })
      }
    }
  }, [focusedBeforeStartCardPanelError])

  const startCardPanelErrorWords = describePapelizStartCardPanelError(startCardPanelErrorRequest, startCardErrorPlatform)
  const startCardPanelErrorAction = startCardPanelErrorWords.startCardPanelErrorAction
  const startCardPanelErrorDownloadLink = startCardPanelErrorWords.startCardPanelErrorDownloadLink
  const isOptionsCardShown = startCardPanelErrorWords.startCardPanelErrorOptions.length > 0 || startCardPanelErrorDownloadLink !== null

  return (
    <div
      className="papeliz-welcome-enter flex min-h-0 flex-1 flex-col"
      data-papeliz-start-card-error-kind={startCardPanelErrorRequest.startCardErrorKind}
      onKeyDown={(keyboardEvent) => {
        if (keyboardEvent.key !== 'Escape') return
        keyboardEvent.preventDefault()
        onStartCardPanelErrorCancel()
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2.5 px-3 pt-[11px] pb-1.5 sm:flex-nowrap">
        <h2 id={startPagePanelHeadingId} className="text-[18px] font-semibold tracking-[-0.01em]">
          {startPagePanelTitle}
        </h2>
      </div>
      <div role="alert" className="flex flex-1 flex-col items-center justify-center overflow-y-auto px-4 py-8 text-center">
        <span className="grid size-11 flex-none place-items-center rounded-xl bg-papeliz-error-notice-ground text-papeliz-error-notice-ink">
          <CircleAlert className="size-5" aria-hidden="true" />
        </span>
        <h3 ref={startCardPanelErrorTitleRef} tabIndex={-1} className="mt-3 text-[14px] font-semibold focus:outline-none">
          {startCardPanelErrorWords.startCardPanelErrorTitle}
        </h3>
        <p className="mt-1 max-w-[300px] text-[12.5px] text-papeliz-ink-muted">
          <PapelizNameHighlightedWords highlightedWords={startCardPanelErrorWords.startCardPanelErrorDescription} />
        </p>
        {isOptionsCardShown && (
          <div className="papeliz-notice-window-fix w-full max-w-[380px] text-left text-[13px] leading-[1.45]" style={papelizStartCardPanelErrorFixCardStyle}>
            <h4 className="papeliz-notice-window-fix-heading">
              <Lightbulb aria-hidden="true" />
              {papelizStartCardErrorOptionsHeading}
            </h4>
            {/* Bullets, not numbers: the options are alternatives, not steps in turn. */}
            <ul className="m-0 flex list-disc flex-col gap-1.5 pl-5 marker:text-[var(--papeliz-issue-fix-ink)]">
              {startCardPanelErrorWords.startCardPanelErrorOptions.map((startCardPanelErrorOption) => (
                <li key={startCardPanelErrorOption} className="papeliz-notice-window-fix-step">
                  <PapelizNameHighlightedWords highlightedWords={startCardPanelErrorOption} />
                </li>
              ))}
              {/* The app's download page, in a new tab, so this one stays open. */}
              {startCardPanelErrorDownloadLink !== null && (
                <li>
                  <a
                    href={startCardPanelErrorDownloadLink.startCardErrorDownloadPageUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="rounded-sm font-semibold text-papeliz-blue underline-offset-2 hover:underline focus-visible:underline"
                  >
                    {startCardPanelErrorDownloadLink.startCardErrorDownloadLinkLabel}
                  </a>
                </li>
              )}
            </ul>
          </div>
        )}
        {/* Cancel at the left and the action at the right, side by side, as the panel's own pair of buttons. */}
        <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
          <PapelizPillButton pillButtonVariant="outline" className="pointer-coarse:h-10" onClick={onStartCardPanelErrorCancel}>
            Cancel
          </PapelizPillButton>
          {startCardPanelErrorAction !== null && (
            <PapelizPillButton
              pillButtonVariant="primary"
              className="pointer-coarse:h-10"
              onClick={() => onStartCardErrorAction(startCardPanelErrorAction.startCardErrorAction)}
            >
              {startCardPanelErrorAction.startCardErrorActionLabel}
            </PapelizPillButton>
          )}
        </div>
      </div>
    </div>
  )
}
