import type { PapelizDesktopFileSystem } from '../src/modules/desktop/papeliz-desktop-platform-contract'
import type { PapelizMobilePlatformLoadResult } from '../src/modules/mobile/papeliz-mobile-platform-contract'
import { fetchFromBrowserTestNativeSide, openLinkInBrowserTestSystemBrowser, readBrowserTestRunningAppSemverVersion } from './papeliz-desktop-platform-browser-test-entry'

// The phone layout's test build (playwright.config.ts, the phone-layout project): the Android app's own layout from
// app/mobile, around the web app, with a stand-in for its native side, so the phone layout runs headless. The release
// version file and the links opened come from the same stand-in as the desktop test build's.

export { PapelizMobileWorkspaceLayout } from '../../mobile/papeliz-mobile-layout/papeliz-mobile-workspace-layout'

interface PapelizBrowserTestTauriInternals {
  invoke: () => Promise<undefined>
  transformCallback: () => number
}

declare global {
  interface Window {
    __TAURI_INTERNALS__?: PapelizBrowserTestTauriInternals
  }
}

// The layout listens to Android's Back through Tauri's app plugin; with no app around the page, those calls go nowhere.
window.__TAURI_INTERNALS__ ??= { invoke: async () => undefined, transformCallback: () => 0 }

// App Storage isn't reached in these tests; any call to it fails loudly.
const browserTestMobileAppStorageFileSystem = new Proxy({} as PapelizDesktopFileSystem, {
  get: () => () => Promise.reject(new Error('App Storage isn’t part of the phone layout’s browser tests.')),
})

export async function loadPapelizMobilePlatform(): Promise<PapelizMobilePlatformLoadResult> {
  return {
    papelizMobilePlatformAvailability: 'in-the-mobile-app',
    papelizMobilePlatform: {
      mobileAppVersion: readBrowserTestRunningAppSemverVersion(),
      mobileAppStorageFolderPath: '/browser-test/Vaults',
      mobileAppStorageFileSystem: browserTestMobileAppStorageFileSystem,
      openLinkInSystemBrowser: openLinkInBrowserTestSystemBrowser,
      saveFileWithMobileSaveScreen: async () => 'save-screen-closed',
      fetchFromMobileNativeSide: fetchFromBrowserTestNativeSide,
    },
  }
}
