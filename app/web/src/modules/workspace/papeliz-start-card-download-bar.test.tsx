import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { papelizDesktopAppDownloadPageUrl } from './papeliz-new-version-check'
import {
  describePapelizStartCardDownloadBarPageUrl,
  PapelizStartCardDownloadBar,
  papelizStartCardDownloadBarLabel,
  papelizStartCardDownloadBarLine,
} from './papeliz-start-card-download-bar'
import { describePapelizStartCardErrorPlatform, type PapelizStartCardErrorPlatform, type PapelizStartCardPanelErrorRequest } from './papeliz-start-card-panel-error'

const windowsChromeUserAgent = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
const macSafariUserAgent = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15'
const androidChromeUserAgent = 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36'
const iPhoneSafariUserAgent = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'

const describeBrowserPlatform = (userAgent: string, maxTouchPoints = 0): PapelizStartCardErrorPlatform =>
  describePapelizStartCardErrorPlatform({
    isRunningInPapelizDesktopApp: false,
    isRunningInPapelizMobileApp: false,
    startCardErrorBrowserReading: { userAgent, maxTouchPoints },
  })
const inAComputerBrowser = describeBrowserPlatform(windowsChromeUserAgent)
const inAnAndroidBrowser = describeBrowserPlatform(androidChromeUserAgent, 5)
const inTheDesktopApp = describePapelizStartCardErrorPlatform({ isRunningInPapelizDesktopApp: true, isRunningInPapelizMobileApp: false, startCardErrorBrowserReading: undefined })
const inThePhoneApp = describePapelizStartCardErrorPlatform({ isRunningInPapelizDesktopApp: false, isRunningInPapelizMobileApp: true, startCardErrorBrowserReading: undefined })

describe('the start card’s download bar', () => {
  it('sends a computer’s browser to the Desktop App’s download page, and an Android browser to Android’s', () => {
    expect(describePapelizStartCardDownloadBarPageUrl(inAComputerBrowser, null)).toBe(papelizDesktopAppDownloadPageUrl)
    expect(describePapelizStartCardDownloadBarPageUrl(describeBrowserPlatform(macSafariUserAgent), null)).toBe('https://papeliz.com/download')
    expect(describePapelizStartCardDownloadBarPageUrl(inAnAndroidBrowser, null)).toMatch(/^https:\/\/papeliz\.com\/download\/android\/[a-z]+\/$/)
  })

  it('shows no bar on an iPhone or iPad, which have no download page yet, nor in Papeliz for Windows or the phone app', () => {
    expect(describePapelizStartCardDownloadBarPageUrl(describeBrowserPlatform(iPhoneSafariUserAgent, 5), null)).toBeNull()
    // Safari on an iPad names itself a Mac, with a touch screen.
    expect(describePapelizStartCardDownloadBarPageUrl(describeBrowserPlatform(macSafariUserAgent, 5), null)).toBeNull()
    expect(describePapelizStartCardDownloadBarPageUrl(inTheDesktopApp, null)).toBeNull()
    expect(describePapelizStartCardDownloadBarPageUrl(inThePhoneApp, null)).toBeNull()
  })

  it('hides while the panel’s error offers the download itself, and stays under an error that doesn’t', () => {
    const errorsOfferingTheDesktopApp: PapelizStartCardPanelErrorRequest[] = [
      { startCardErrorKind: 'no-folder-access' },
      { startCardErrorKind: 'folder-saving-blocked' },
      { startCardErrorKind: 'permission-refused' },
      { startCardErrorKind: 'browser-storage-off' },
      { startCardErrorKind: 'nowhere-to-keep-a-vault' },
    ]
    for (const startCardPanelErrorRequest of errorsOfferingTheDesktopApp) {
      expect(describePapelizStartCardDownloadBarPageUrl(inAComputerBrowser, startCardPanelErrorRequest)).toBeNull()
    }
    // No app brings back a gone folder, so its error offers no download and the bar stays.
    expect(describePapelizStartCardDownloadBarPageUrl(inAComputerBrowser, { startCardErrorKind: 'folder-not-found', missingVaultFolderName: 'Garden journal' })).toBe(
      papelizDesktopAppDownloadPageUrl,
    )
    // On Android, the phone app is offered only where the browser keeps no vault.
    expect(describePapelizStartCardDownloadBarPageUrl(inAnAndroidBrowser, { startCardErrorKind: 'browser-storage-off' })).toBeNull()
    expect(describePapelizStartCardDownloadBarPageUrl(inAnAndroidBrowser, { startCardErrorKind: 'no-folder-access' })).toMatch(/\/download\/android\//)
  })

  it('shows the app’s icon, the line word for word, and a blue Download button with its icon, opening the page in a new tab', () => {
    const downloadBarMarkup = renderToStaticMarkup(createElement(PapelizStartCardDownloadBar, { startCardDownloadBarPageUrl: papelizDesktopAppDownloadPageUrl }))
    // Unit tests run without a page, so the markup is read as text.
    expect(downloadBarMarkup.match(/<aside [^>]*>/)![0]).toContain(`aria-label="${papelizStartCardDownloadBarLabel}"`)
    expect(papelizStartCardDownloadBarLine).toBe('We Recommend You Use the App to get the Best Experience')
    const [, downloadBarLineId, downloadBarLineWords] = downloadBarMarkup.match(/<p id="([^"]+)"[^>]*>([^<]*)<\/p>/)!
    expect(downloadBarLineWords).toBe(papelizStartCardDownloadBarLine)
    const appIconTag = downloadBarMarkup.match(/<img [^>]*>/)![0]
    expect(appIconTag).toMatch(/src="[^"]*papeliz-favicon\.svg"/)
    expect(appIconTag).toContain('alt=""')
    const downloadLinks = [...downloadBarMarkup.matchAll(/<a ([^>]*)>(.*?)<\/a>/g)]
    expect(downloadLinks).toHaveLength(1)
    const [, downloadLinkAttributes = '', downloadLinkInside = ''] = downloadLinks[0]!
    expect(downloadLinkAttributes).toContain('href="https://papeliz.com/download"')
    expect(downloadLinkAttributes).toContain('target="_blank"')
    expect(downloadLinkAttributes).toContain('rel="noopener noreferrer"')
    expect(downloadLinkAttributes).toContain(`aria-describedby="${downloadBarLineId}"`)
    expect(downloadLinkAttributes).toContain('bg-papeliz-gradient-start')
    expect(downloadLinkAttributes).toContain('text-white')
    // The arrow into a tray, before the word.
    expect(downloadLinkInside).toMatch(/^<svg [^>]*class="[^"]*lucide-download[^"]*"[^>]*>.*<\/svg>Download$/)
    expect(downloadLinkInside.match(/^<svg [^>]*>/)![0]).toContain('aria-hidden="true"')
  })
})
