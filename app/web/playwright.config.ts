import { fileURLToPath } from 'node:url'
import { defineConfig, devices } from '@playwright/test'

// Checks in real browser engines, for what unit tests can't reach: browser vaults in Firefox, WebKit
// (Safari's engine) and Edge (the Edge installed on this computer, in a fresh profile). The dev server
// runs on a port of its own for them. Playwright's WebKit is a WebKit build, not Safari: Safari's own
// storage rules (the 7-day clearing, keeping storage) can only be checked in Safari itself. A browser
// that refuses its private storage (Playwright's WebKit for Windows does) skips the checks that need it.
// Each dev server serves the app at the root of its own address, as app.papeliz.com does, on a port of
// its own so the tests never meet the launcher's servers (14201 and 14202).
//
// `msedge-desktop` runs the app as Papeliz for Windows builds it (its window buttons and desktop words),
// from a second dev server whose native side is a stand-in that reaches nothing
// (browser-tests/papeliz-desktop-platform-browser-test-entry.ts). It runs only the tests named for it.
//
// `msedge-phone-layout` runs the app as Papeliz for Android, a Nightly copy, in its phone layout from app/mobile, from a
// dev server of its own on 14254 whose native side is a stand-in (browser-tests/papeliz-mobile-platform-browser-test-entry.ts).
// It keeps its own Vite cache, since the phone layout brings packages the other two servers don't, and runs only the
// files named for it (*.phone-layout-browser-test.ts).
//
// `msedge-sync-local` runs only with PAPELIZ_BROWSER_TEST_SYNC_LOCAL_WORKERS=1: a Sync sign-in across the
// app's and the site's local addresses (browser-tests/papeliz-sync-sign-in-across-addresses.browser-test.ts).
// It starts the launcher's `webapp start sync-local` (the local Workers, the app on 14202 and the site on
// 14210), which needs sync/ and its packages and those ports free, and a stand-in for the sign-in provider
// on 14211 that the local Workers trust in that run.
const papelizDesktopPlatformBrowserTestEntryFilePath = fileURLToPath(new URL('./browser-tests/papeliz-desktop-platform-browser-test-entry.ts', import.meta.url))
const papelizMobilePlatformBrowserTestEntryFilePath = fileURLToPath(new URL('./browser-tests/papeliz-mobile-platform-browser-test-entry.ts', import.meta.url))
// The phone layout's dev server, started through Vite's own API so it can keep a cache folder of its own.
const papelizPhoneLayoutDevServerScript = [
  "const { createServer } = await import('vite')",
  "const phoneLayoutDevServer = await createServer({ configFile: 'vite.config.ts', cacheDir: 'node_modules/.vite-phone-layout-browser-test', server: { host: '127.0.0.1', port: 14254, strictPort: true } })",
  'await phoneLayoutDevServer.listen()',
].join('; ')
const papelizLauncherFilePath = fileURLToPath(new URL('../../build_tools/shared/launcher/papeliz-launcher.mjs', import.meta.url))
const isPapelizSyncLocalWorkersBrowserTestRun = process.env.PAPELIZ_BROWSER_TEST_SYNC_LOCAL_WORKERS === '1'
const papelizSyncSignInAcrossAddressesTestFilePattern = '**/papeliz-sync-sign-in-across-addresses.browser-test.ts'
const papelizSyncSignInProviderBrowserTestStandInOrigin = 'http://127.0.0.1:14211'

export default defineConfig({
  testDir: './browser-tests',
  testMatch: '**/*.browser-test.ts',
  testIgnore: papelizSyncSignInAcrossAddressesTestFilePattern,
  workers: 1,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  use: { baseURL: 'http://127.0.0.1:14252/' },
  webServer: [
    {
      command: 'pnpm exec vite --host 127.0.0.1 --port 14252 --strictPort',
      url: 'http://127.0.0.1:14252/',
      reuseExistingServer: false,
      timeout: 120_000,
    },
    {
      command: 'pnpm exec vite --host 127.0.0.1 --port 14253 --strictPort',
      url: 'http://127.0.0.1:14253/',
      reuseExistingServer: false,
      timeout: 120_000,
      env: { PAPELIZ_WEBAPP_DESKTOP_PLATFORM_ENTRY: papelizDesktopPlatformBrowserTestEntryFilePath },
    },
    {
      command: `node --input-type=module -e "${papelizPhoneLayoutDevServerScript}"`,
      url: 'http://127.0.0.1:14254/',
      reuseExistingServer: false,
      timeout: 120_000,
      env: { PAPELIZ_WEBAPP_MOBILE_PLATFORM_ENTRY: papelizMobilePlatformBrowserTestEntryFilePath, VITE_PAPELIZ_RELEASE_CHANNEL: 'nightly' },
    },
    ...(isPapelizSyncLocalWorkersBrowserTestRun
      ? [
          {
            command: 'node browser-tests/papeliz-sync-sign-in-provider-browser-test-stand-in.mjs',
            url: `${papelizSyncSignInProviderBrowserTestStandInOrigin}/`,
            reuseExistingServer: false,
            timeout: 30_000,
          },
          {
            command: `node "${papelizLauncherFilePath}" webapp start auto sync-local --no-open`,
            url: 'http://127.0.0.1:14202/',
            reuseExistingServer: false,
            timeout: 300_000,
            env: { PAPELIZ_SYNC_LOCAL_BROWSER_TEST_SIGN_IN_PROVIDER_ORIGIN: papelizSyncSignInProviderBrowserTestStandInOrigin },
          },
        ]
      : []),
  ],
  projects: [
    { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
    { name: 'msedge', use: { ...devices['Desktop Edge'], channel: 'msedge' } },
    {
      name: 'msedge-desktop',
      testMatch: [
        '**/papeliz-workspace-topbar-widths.browser-test.ts',
        '**/papeliz-assistant-imagine-and-transcribe.browser-test.ts',
        '**/papeliz-assistant-subscription-settings.browser-test.ts',
        '**/papeliz-assistant-subscription-turn.browser-test.ts',
        '**/papeliz-settings-gear-panel-height.browser-test.ts',
        '**/papeliz-sync-sign-in-copy-link.browser-test.ts',
        '**/papeliz-new-version-notice.browser-test.ts',
        '**/papeliz-desktop-show-in-file-manager.browser-test.ts',
        '**/papeliz-long-names-cut-with-tooltip.browser-test.ts',
        '**/papeliz-top-bar-previewer-every-state.browser-test.ts',
        '**/papeliz-top-bar-previewer-subscriptions.browser-test.ts',
        '**/papeliz-top-bar-previewer-newer-changes.browser-test.ts',
      ],
      grep: [/topbar-widths/, /@papeliz-desktop-app/],
      use: { ...devices['Desktop Edge'], channel: 'msedge', baseURL: 'http://127.0.0.1:14253/' },
    },
    {
      name: 'msedge-phone-layout',
      testMatch: ['**/*.phone-layout-browser-test.ts', '**/papeliz-top-bar-previewer-every-state.browser-test.ts'],
      use: { ...devices['Desktop Edge'], channel: 'msedge', baseURL: 'http://127.0.0.1:14254/', viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
    },
    ...(isPapelizSyncLocalWorkersBrowserTestRun
      ? [
          {
            name: 'msedge-sync-local',
            testMatch: papelizSyncSignInAcrossAddressesTestFilePattern,
            testIgnore: [],
            timeout: 180_000,
            use: { ...devices['Desktop Edge'], channel: 'msedge', baseURL: 'http://127.0.0.1:14202/' },
          },
        ]
      : []),
  ],
})
