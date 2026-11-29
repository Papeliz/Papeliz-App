import { expect, test, type Locator, type Page } from '@playwright/test'
import type { PapelizBrowserTestReleaseVersionFile } from './papeliz-desktop-platform-browser-test-entry'

// The new-version notice, in the web app and Papeliz for Windows' test build (a Stable copy, the Microsoft Store one):
// - at every launch while a newer version is out, the bottom notice shows one row, "New Version Available (v1.1.0)",
//   with Not Now on the left and Download on the right (Reload on the web), on the start screen and in the workspace,
//   and the bell carries an amber 1;
// - Not Now closes the notice for this launch only, and the bell keeps it;
// - the bell's panel opens with Updates at the top: the same title, "New version of Papeliz is available, …", and
//   Download (or Reload) across the row's full width, with no Not Now;
// - Windows' Download opens papeliz.com/download/windows/stable/ in the system browser; the web's Reload reloads the
//   page;
// - the same version, or a file that can't be read, shows nothing; a Stable copy carries no Nightly badge.
// The web app reads its own papeliz-web-app-version.json, stood in here by page.route; Windows reads Stable's file on
// GitHub through its native side's stand-in.

const isPapelizDesktopBrowserTestProject = (testProjectName: string) => testProjectName === 'msedge-desktop'

const stableVersionFileText = JSON.stringify({ windows: '1.1.0', android: '1.1.0' })
const stableVersionFileAddress = 'https://github.com/Papeliz/Papeliz-App/releases/latest/download/stable.json'
const webAppVersionFilePattern = '**/papeliz-web-app-version.json'
const papelizDownloadDescription = 'New version of Papeliz is available, download the latest version to stay up to date.'
const papelizReloadDescription = 'New version of Papeliz is available, reload to stay up to date.'

async function openWithReleaseVersionFile(page: Page, browserTestReleaseVersionFile: PapelizBrowserTestReleaseVersionFile) {
  await page.addInitScript((initialReleaseVersionFile) => {
    window.papelizBrowserTestReleaseVersionFile = initialReleaseVersionFile
  }, browserTestReleaseVersionFile)
  await page.goto('/')
  await expect(page.getByRole('button', { name: 'Try Sample' }).first()).toBeVisible()
}

function readReleaseVersionFileAddressesRead(page: Page) {
  return page.evaluate(() => window.papelizBrowserTestReleaseVersionFile?.releaseVersionFileAddressesRead ?? [])
}

function readSystemBrowserLinksOpened(page: Page) {
  return page.evaluate(() => window.papelizBrowserTestReleaseVersionFile?.systemBrowserLinksOpened ?? [])
}

function findNewVersionBottomNotice(page: Page): Locator {
  return page.locator('.papeliz-new-version-notice')
}

function findNotificationsBell(page: Page): Locator {
  return page.locator('header').getByRole('button', { name: /^Notifications/ })
}

async function expectNotNowLeftOf(newVersionPart: Locator, newVersionActionLabel: string) {
  const notNowBox = await newVersionPart.getByRole('button', { name: 'Not Now' }).boundingBox()
  const actionBox = await newVersionPart.getByRole('button', { name: newVersionActionLabel }).boundingBox()
  expect(notNowBox).not.toBeNull()
  expect(actionBox).not.toBeNull()
  expect(notNowBox!.x + notNowBox!.width).toBeLessThanOrEqual(actionBox!.x)
}

// The bell's Updates row: the title and Adam's description, and one button across the row, with no Not Now.
async function expectUpdatesRow(page: Page, newVersionTitle: string, newVersionDescription: string, newVersionActionLabel: string) {
  const notificationsPanel = page.getByRole('dialog', { name: 'Notifications' })
  await notificationsPanel.evaluate((animatedElement) => Promise.all(animatedElement.getAnimations().map((runningAnimation) => runningAnimation.finished)))
  const updatesSection = notificationsPanel.getByRole('region', { name: 'Updates' })
  await expect(updatesSection).toContainText(newVersionTitle)
  await expect(updatesSection).toContainText(newVersionDescription)
  await expect(updatesSection.getByRole('button', { name: 'Not Now' })).toHaveCount(0)
  const updatesRowBox = await updatesSection.locator('.papeliz-new-version-notifications-row').boundingBox()
  const actionBox = await updatesSection.getByRole('button', { name: newVersionActionLabel }).boundingBox()
  expect(actionBox!.width).toBeGreaterThan(updatesRowBox!.width - 30)
  return updatesSection
}

async function openSampleVault(page: Page) {
  await page.getByRole('button', { name: 'Try Sample' }).first().click()
  await expect(page.locator('footer')).toContainText('Sample vault')
}

test('the web app shows a newer deployed version at every launch with Reload, and Reload reloads the page', async ({ page }, testInfo) => {
  test.skip(isPapelizDesktopBrowserTestProject(testInfo.project.name), 'The web build only.')
  const webAppVersionFileReads: string[] = []
  await page.route(webAppVersionFilePattern, (versionFileRoute) => {
    webAppVersionFileReads.push(versionFileRoute.request().url())
    return versionFileRoute.fulfill({ json: { web: '99.0.0' } })
  })
  await page.goto('/')

  const newVersionBottomNotice = findNewVersionBottomNotice(page)
  await expect(newVersionBottomNotice).toBeVisible()
  await expect(newVersionBottomNotice).toHaveText(/^New Version Available \(v99\.0\.0\)\s*Not Now\s*Reload$/, { useInnerText: true })
  await expectNotNowLeftOf(newVersionBottomNotice, 'Reload')
  await expect(findNotificationsBell(page)).toHaveAccessibleName('Notifications, 1 waiting on you')
  expect(webAppVersionFileReads).toHaveLength(1)
  expect(new URL(webAppVersionFileReads[0]!).pathname).toBe('/papeliz-web-app-version.json')

  await findNotificationsBell(page).click()
  await expectUpdatesRow(page, 'New Version Available (v99.0.0)', papelizReloadDescription, 'Reload')
  await page.keyboard.press('Escape')

  // Reload: the page loads again, and the next launch shows the notice again while the deployed version is newer.
  await page.evaluate(() => {
    ;(window as Window & { papelizBrowserTestBeforeReload?: boolean }).papelizBrowserTestBeforeReload = true
  })
  await Promise.all([page.waitForEvent('load'), newVersionBottomNotice.getByRole('button', { name: 'Reload' }).click()])
  expect(await page.evaluate(() => (window as Window & { papelizBrowserTestBeforeReload?: boolean }).papelizBrowserTestBeforeReload ?? false)).toBe(false)
  await expect(newVersionBottomNotice).toBeVisible()
})

test('the web app shows nothing for its own version, or a version file that can’t be read', async ({ page }, testInfo) => {
  test.skip(isPapelizDesktopBrowserTestProject(testInfo.project.name), 'The web build only.')
  // The dev server serves the running build's own version.
  const servedVersionFileResponse = page.waitForResponse(webAppVersionFilePattern)
  await page.goto('/')
  expect((await servedVersionFileResponse).ok()).toBe(true)
  await expect(page.getByRole('button', { name: 'Try Sample' }).first()).toBeVisible()
  await expect(findNotificationsBell(page)).toHaveAccessibleName('Notifications')
  await expect(findNewVersionBottomNotice(page)).toHaveCount(0)

  await page.route(webAppVersionFilePattern, (versionFileRoute) => versionFileRoute.abort())
  const abortedVersionFileRequest = page.waitForEvent('requestfailed', (failedRequest) => failedRequest.url().endsWith('/papeliz-web-app-version.json'))
  await page.reload()
  await abortedVersionFileRequest
  await expect(page.getByRole('button', { name: 'Try Sample' }).first()).toBeVisible()
  await expect(findNewVersionBottomNotice(page)).toHaveCount(0)
})

test(
  'in Papeliz for Windows a Stable copy shows the new version at every launch, in one row and in the bell, and Download opens its own page',
  { tag: '@papeliz-desktop-app' },
  async ({ page }, testInfo) => {
    test.skip(!isPapelizDesktopBrowserTestProject(testInfo.project.name), 'The desktop build only.')
    await openWithReleaseVersionFile(page, { runningAppSemverVersion: '1.0.0', releaseVersionFileText: stableVersionFileText })

    const newVersionBottomNotice = findNewVersionBottomNotice(page)
    await expect(newVersionBottomNotice).toBeVisible()
    await expect(newVersionBottomNotice).toHaveText(/^New Version Available \(v1\.1\.0\)\s*Not Now\s*Download$/, { useInnerText: true })
    await expectNotNowLeftOf(newVersionBottomNotice, 'Download')
    const bottomNoticeBox = await newVersionBottomNotice.boundingBox()
    expect(bottomNoticeBox!.height).toBeLessThan(56)
    await expect(findNotificationsBell(page)).toHaveAccessibleName('Notifications, 1 waiting on you')
    await expect(page.locator('.papeliz-nightly-badge')).toHaveCount(0)
    expect(await readReleaseVersionFileAddressesRead(page)).toEqual([stableVersionFileAddress])

    // Not Now: gone for this launch, and the bell keeps the new version.
    await newVersionBottomNotice.getByRole('button', { name: 'Not Now' }).click()
    await expect(newVersionBottomNotice).toHaveCount(0)
    await expect(findNotificationsBell(page)).toHaveAccessibleName('Notifications, 1 waiting on you')

    // The next launch shows it again, in the workspace too, above the status bar.
    await page.reload()
    await expect(newVersionBottomNotice).toBeVisible()
    await openSampleVault(page)
    await expect(newVersionBottomNotice).toBeVisible()
    const workspaceNoticeBox = await newVersionBottomNotice.boundingBox()
    const statusBarBox = await page.locator('footer').boundingBox()
    expect(workspaceNoticeBox!.y + workspaceNoticeBox!.height).toBeLessThanOrEqual(statusBarBox!.y)

    // The bell's panel: Updates first, and its Download opens Windows Stable's page.
    await findNotificationsBell(page).click()
    const updatesSection = await expectUpdatesRow(page, 'New Version Available (v1.1.0)', papelizDownloadDescription, 'Download')
    await updatesSection.getByRole('button', { name: 'Download' }).click()
    await expect(page.getByRole('dialog', { name: 'Notifications' })).toHaveCount(0)
    await expect(newVersionBottomNotice).toHaveCount(0)
    expect(await readSystemBrowserLinksOpened(page)).toEqual(['https://papeliz.com/download/windows/stable/'])
    await expect(findNotificationsBell(page)).toHaveAccessibleName('Notifications, 1 waiting on you')
  },
)

test('in Papeliz for Windows the newest copy, or a version file that can’t be read, shows nothing', { tag: '@papeliz-desktop-app' }, async ({ page }, testInfo) => {
  test.skip(!isPapelizDesktopBrowserTestProject(testInfo.project.name), 'The desktop build only.')
  for (const browserTestReleaseVersionFile of [
    { runningAppSemverVersion: '1.1.0', releaseVersionFileText: stableVersionFileText },
    { runningAppSemverVersion: '1.0.0', releaseVersionFileText: null },
    { runningAppSemverVersion: '1.0.0', releaseVersionFileText: '<!DOCTYPE html><title>Not Found</title>' },
  ]) {
    await page.goto('about:blank')
    await openWithReleaseVersionFile(page, browserTestReleaseVersionFile)
    await expect.poll(() => readReleaseVersionFileAddressesRead(page)).toEqual([stableVersionFileAddress])
    await expect(findNotificationsBell(page)).toHaveAccessibleName('Notifications')
    await expect(findNewVersionBottomNotice(page)).toHaveCount(0)
  }
})
