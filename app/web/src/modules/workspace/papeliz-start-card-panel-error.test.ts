import { describe, expect, it } from 'vitest'
import {
  describePapelizStartCardErrorPlatform,
  describePapelizStartCardPanelError,
  papelizStartCardErrorOptionsHeading,
  type PapelizStartCardErrorPlatform,
  type PapelizStartCardPanelErrorRequest,
} from './papeliz-start-card-panel-error'

// Title Case: every word starts with a capital, except the short words a title keeps small.
const isPapelizTitleCase = (titleWords: string) =>
  titleWords.split(' ').every((titleWord, titleWordIndex) => /^[A-Z]/.test(titleWord) || (titleWordIndex > 0 && ['a', 'to', 'of', 'in', 'and'].includes(titleWord)))

const inAComputerBrowser: PapelizStartCardErrorPlatform = { startCardErrorPlatformKind: 'desktop-browser' }
const androidAppDownloadPageUrl = 'https://papeliz.com/download/android/stable/'
const inAnAndroidBrowser: PapelizStartCardErrorPlatform = { startCardErrorPlatformKind: 'mobile-browser', mobileAppDownloadPageUrl: androidAppDownloadPageUrl }
const inAnIPhoneBrowser: PapelizStartCardErrorPlatform = { startCardErrorPlatformKind: 'mobile-browser', mobileAppDownloadPageUrl: null }
const inTheDesktopApp: PapelizStartCardErrorPlatform = { startCardErrorPlatformKind: 'desktop-app' }
const inThePhoneApp: PapelizStartCardErrorPlatform = { startCardErrorPlatformKind: 'mobile-app' }

const desktopAppDownloadLink = { startCardErrorDownloadLinkLabel: 'Download the Desktop App', startCardErrorDownloadPageUrl: 'https://papeliz.com/download' }
const androidAppDownloadLink = { startCardErrorDownloadLinkLabel: 'Download the App', startCardErrorDownloadPageUrl: androidAppDownloadPageUrl }

const everyStartCardPanelErrorRequest: PapelizStartCardPanelErrorRequest[] = [
  { startCardErrorKind: 'no-folder-access' },
  { startCardErrorKind: 'folder-saving-blocked' },
  { startCardErrorKind: 'folder-window-wont-open', startCardFolderWindowRetry: 'reopen-folder-window' },
  { startCardErrorKind: 'folder-window-wont-open', startCardFolderWindowRetry: null },
  { startCardErrorKind: 'permission-refused' },
  { startCardErrorKind: 'folder-not-found', missingVaultFolderName: 'Garden journal' },
  { startCardErrorKind: 'browser-storage-off' },
  { startCardErrorKind: 'nowhere-to-keep-a-vault' },
]

describe('the start card’s panel error', () => {
  it('words each error in a computer’s browser, its options ending with the Desktop App where that fixes it', () => {
    expect(everyStartCardPanelErrorRequest.map((startCardPanelErrorRequest) => describePapelizStartCardPanelError(startCardPanelErrorRequest, inAComputerBrowser))).toEqual([
      {
        startCardPanelErrorTitle: 'Folder Access Unavailable',
        startCardPanelErrorDescription: 'This browser doesn’t support opening folders on your computer.',
        startCardPanelErrorOptions: [
          'Select New Vault to Create a Vault in Browser Storage.',
          'Use Papeliz in another browser (Chrome, Edge or Brave) on your computer.',
        ],
        startCardPanelErrorDownloadLink: desktopAppDownloadLink,
        startCardPanelErrorAction: { startCardErrorAction: 'new-vault', startCardErrorActionLabel: 'New Vault' },
      },
      {
        startCardPanelErrorTitle: 'Folder Saving Unavailable',
        startCardPanelErrorDescription: 'This browser can open folders but doesn’t support saving changes to them.',
        startCardPanelErrorOptions: [
          'Select New Vault to Create a Vault in Browser Storage.',
          'Use Papeliz in another browser (Chrome, Edge or Brave) on your computer.',
        ],
        startCardPanelErrorDownloadLink: desktopAppDownloadLink,
        startCardPanelErrorAction: { startCardErrorAction: 'new-vault', startCardErrorActionLabel: 'New Vault' },
      },
      {
        startCardPanelErrorTitle: 'Folder Window Didn’t Open',
        startCardPanelErrorDescription: 'Your browser couldn’t open the folder selection window.',
        startCardPanelErrorOptions: ['Select Try Again to open the folder window.', 'Open Papeliz in a separate browser tab.'],
        startCardPanelErrorDownloadLink: desktopAppDownloadLink,
        startCardPanelErrorAction: { startCardErrorAction: 'try-again', startCardErrorActionLabel: 'Try Again' },
      },
      // Inside another site's page, where trying again can't open the folder window: Cancel alone.
      {
        startCardPanelErrorTitle: 'Folder Window Didn’t Open',
        startCardPanelErrorDescription: 'Your browser couldn’t open the folder selection window.',
        startCardPanelErrorOptions: ['Open Papeliz in a separate browser tab.'],
        startCardPanelErrorDownloadLink: desktopAppDownloadLink,
        startCardPanelErrorAction: null,
      },
      {
        startCardPanelErrorTitle: 'Folder Permission Required',
        startCardPanelErrorDescription: 'Papeliz needs permission to make changes to this folder.',
        startCardPanelErrorOptions: ['Select Try Again and allow editing when your browser asks.'],
        startCardPanelErrorDownloadLink: desktopAppDownloadLink,
        startCardPanelErrorAction: { startCardErrorAction: 'try-again', startCardErrorActionLabel: 'Try Again' },
      },
      // No app brings a gone folder back.
      {
        startCardPanelErrorTitle: 'Vault Folder Not Found',
        startCardPanelErrorDescription: '“Garden journal” couldn’t be found because it was moved, renamed or deleted.',
        startCardPanelErrorOptions: ['If moved or renamed, select Open Vault to locate it.', 'If deleted, remove it from Recent Vaults.'],
        startCardPanelErrorDownloadLink: null,
        startCardPanelErrorAction: { startCardErrorAction: 'open-vault', startCardErrorActionLabel: 'Open Vault' },
      },
      {
        startCardPanelErrorTitle: 'Browser Storage Unavailable',
        startCardPanelErrorDescription: 'This browser isn’t allowing Papeliz to store vaults, which may happen in private browsing.',
        startCardPanelErrorOptions: [
          'Select Use Folder Storage to save your vault on your computer.',
          'Use a regular browser window instead of private browsing.',
          'Allow Papeliz to store data in your browser settings.',
        ],
        startCardPanelErrorDownloadLink: desktopAppDownloadLink,
        startCardPanelErrorAction: { startCardErrorAction: 'use-folder-storage', startCardErrorActionLabel: 'Use Folder Storage' },
      },
      {
        startCardPanelErrorTitle: 'Vault Storage Unavailable',
        startCardPanelErrorDescription: 'This browser doesn’t support folder access and isn’t allowing vault storage.',
        startCardPanelErrorOptions: [
          'Use Papeliz in another browser (Chrome, Edge or Brave) on your computer.',
          'Use a regular browser window instead of private browsing.',
          'Allow Papeliz to store data in your browser settings.',
        ],
        startCardPanelErrorDownloadLink: desktopAppDownloadLink,
        startCardPanelErrorAction: { startCardErrorAction: 'try-sample', startCardErrorActionLabel: 'Try Sample' },
      },
    ])
    expect(papelizStartCardErrorOptionsHeading).toBe('Choose One of These Options')
    for (const startCardPanelErrorRequest of everyStartCardPanelErrorRequest) {
      const { startCardPanelErrorTitle, startCardPanelErrorAction } = describePapelizStartCardPanelError(startCardPanelErrorRequest, inAComputerBrowser)
      expect(isPapelizTitleCase(startCardPanelErrorTitle), startCardPanelErrorTitle).toBe(true)
      if (startCardPanelErrorAction !== null) expect(isPapelizTitleCase(startCardPanelErrorAction.startCardErrorActionLabel)).toBe(true)
    }
  })

  it('in a phone’s browser, suggests no computer browser, and offers the phone app only where it fixes the problem and has a page', () => {
    const androidBrowserWords = everyStartCardPanelErrorRequest.map((startCardPanelErrorRequest) => describePapelizStartCardPanelError(startCardPanelErrorRequest, inAnAndroidBrowser))
    for (const { startCardPanelErrorOptions } of androidBrowserWords) expect(startCardPanelErrorOptions.join(' ')).not.toContain('another browser')
    // The phone app opens no folder: only the two storage problems offer it.
    expect(androidBrowserWords.map(({ startCardPanelErrorDownloadLink }) => startCardPanelErrorDownloadLink)).toEqual([
      null,
      null,
      null,
      null,
      null,
      null,
      androidAppDownloadLink,
      androidAppDownloadLink,
    ])
    expect(androidBrowserWords[0]!.startCardPanelErrorOptions).toEqual(['Select New Vault to Create a Vault in Browser Storage.'])
    expect(androidBrowserWords[7]!.startCardPanelErrorOptions).toEqual([
      'Use a regular browser window instead of private browsing.',
      'Allow Papeliz to store data in your browser settings.',
    ])
    // iPhone and iPad have no download page yet, so no link.
    for (const startCardPanelErrorRequest of everyStartCardPanelErrorRequest) {
      expect(describePapelizStartCardPanelError(startCardPanelErrorRequest, inAnIPhoneBrowser).startCardPanelErrorDownloadLink).toBeNull()
    }
  })

  it('in the apps, offers no download and no browser change, and leaves the options out where none works', () => {
    for (const inAnApp of [inTheDesktopApp, inThePhoneApp]) {
      for (const startCardPanelErrorRequest of everyStartCardPanelErrorRequest) {
        const inAnAppWords = describePapelizStartCardPanelError(startCardPanelErrorRequest, inAnApp)
        expect(inAnAppWords.startCardPanelErrorDownloadLink).toBeNull()
        for (const startCardPanelErrorOption of inAnAppWords.startCardPanelErrorOptions) {
          expect(startCardPanelErrorOption).not.toMatch(/another browser|separate browser tab|private browsing|browser settings/)
        }
      }
    }
    // Papeliz for Windows: a gone folder, the one error it meets, as in a browser.
    expect(describePapelizStartCardPanelError({ startCardErrorKind: 'folder-not-found', missingVaultFolderName: 'Garden journal' }, inTheDesktopApp)).toEqual(
      describePapelizStartCardPanelError({ startCardErrorKind: 'folder-not-found', missingVaultFolderName: 'Garden journal' }, inAComputerBrowser),
    )
    // The phone app, where nothing keeps a vault: its own description, no options, and Try Sample.
    expect(describePapelizStartCardPanelError({ startCardErrorKind: 'nowhere-to-keep-a-vault' }, inThePhoneApp)).toEqual({
      startCardPanelErrorTitle: 'Vault Storage Unavailable',
      startCardPanelErrorDescription: 'This device doesn’t support folder access and isn’t allowing vault storage.',
      startCardPanelErrorOptions: [],
      startCardPanelErrorDownloadLink: null,
      startCardPanelErrorAction: { startCardErrorAction: 'try-sample', startCardErrorActionLabel: 'Try Sample' },
    })
  })

  it('offers Try Again after New Vault’s folder window too, and names a gone folder’s vault only when known', () => {
    expect(
      describePapelizStartCardPanelError({ startCardErrorKind: 'folder-window-wont-open', startCardFolderWindowRetry: 'turn-folder-window-back-on' }, inAComputerBrowser)
        .startCardPanelErrorAction,
    ).toEqual({ startCardErrorAction: 'try-again', startCardErrorActionLabel: 'Try Again' })
    expect(describePapelizStartCardPanelError({ startCardErrorKind: 'folder-not-found', missingVaultFolderName: null }, inAComputerBrowser).startCardPanelErrorDescription).toBe(
      'The vault’s folder couldn’t be found because it was moved, renamed or deleted.',
    )
  })

  it('tells the platform from the build first, then from the browser', () => {
    const readPlatform = (startCardErrorBrowserReading: { userAgent?: string; maxTouchPoints?: number } | undefined, isRunningInPapelizDesktopApp = false, isRunningInPapelizMobileApp = false) =>
      describePapelizStartCardErrorPlatform({ isRunningInPapelizDesktopApp, isRunningInPapelizMobileApp, startCardErrorBrowserReading })
    const androidChromeUserAgent = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36'
    const iPhoneSafariUserAgent = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1'
    const macSafariUserAgent = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15'
    const windowsEdgeUserAgent = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0'
    expect(readPlatform({ userAgent: androidChromeUserAgent }, true)).toEqual(inTheDesktopApp)
    expect(readPlatform({ userAgent: androidChromeUserAgent }, false, true)).toEqual(inThePhoneApp)
    expect(readPlatform({ userAgent: androidChromeUserAgent })).toEqual(inAnAndroidBrowser)
    expect(readPlatform({ userAgent: iPhoneSafariUserAgent })).toEqual(inAnIPhoneBrowser)
    // Safari on an iPad names itself a Mac, with a touch screen.
    expect(readPlatform({ userAgent: macSafariUserAgent, maxTouchPoints: 5 })).toEqual(inAnIPhoneBrowser)
    expect(readPlatform({ userAgent: macSafariUserAgent, maxTouchPoints: 0 })).toEqual(inAComputerBrowser)
    expect(readPlatform({ userAgent: windowsEdgeUserAgent })).toEqual(inAComputerBrowser)
    expect(readPlatform(undefined)).toEqual(inAComputerBrowser)
  })
})
