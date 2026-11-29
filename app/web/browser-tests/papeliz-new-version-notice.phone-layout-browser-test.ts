import { expect, test, type Locator, type Page } from '@playwright/test'
import type { PapelizBrowserTestReleaseVersionFile } from './papeliz-desktop-platform-browser-test-entry'

// The new-version notice in Papeliz for Android's phone layout, a Nightly copy (the msedge-phone-layout project):
// - at every launch while the Nightly version file names a newer Android build, the bottom notice shows one row, "New
//   Version (v1.1.0)", with Not Now on the left and Download on the right, and sits above the phone's bottom bar;
// - the bell sits in the start screen's bar and the phone's top bar, with an amber 1, and its panel opens as a sheet with
//   Updates at the top: "New Version Available (v1.1.0)", "New version of Papeliz is available, …", and Download across
//   the row with no Not Now; Download opens papeliz.com/download/android/nightly/;
// - a plain "Nightly" badge sits beside Papeliz in the bars and on the start card;
// - the same build, or a file that can't be read, shows nothing;
// - every notice on the phone layout sits above its bottom bar, never over it.

const nightlyVersionFileText = JSON.stringify({ windows: '1.1.0-nightly.20261127', android: '1.1.0-nightly.20261127' })
const nightlyVersionFileAddress = 'https://github.com/Papeliz/Papeliz-App/releases/download/nightly/nightly.json'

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

function findNewVersionBottomNotice(page: Page): Locator {
  return page.locator('.papeliz-new-version-notice')
}

function findNotificationsBell(page: Page): Locator {
  return page.locator('header').getByRole('button', { name: /^Notifications/ })
}

async function openSampleVaultInPhoneLayout(page: Page) {
  await page.getByRole('button', { name: 'Try Sample' }).first().click()
  await expect(page.getByRole('navigation', { name: 'Places' })).toBeVisible()
}

// The notice's foot and the bottom bar's top, once the notice's opening motion has finished.
async function expectAboveBottomBar(page: Page, noticeElement: Locator) {
  await noticeElement.evaluate((animatedElement) => Promise.all(animatedElement.getAnimations().map((runningAnimation) => runningAnimation.finished)))
  const noticeBox = await noticeElement.boundingBox()
  const bottomBarBox = await page.getByRole('navigation', { name: 'Places' }).boundingBox()
  expect(noticeBox).not.toBeNull()
  expect(bottomBarBox).not.toBeNull()
  expect(noticeBox!.y + noticeBox!.height).toBeLessThanOrEqual(bottomBarBox!.y)
}

test('Papeliz for Android Nightly shows a newer build at launch above the bottom bar and in the bell, and Download opens its own page', async ({ page }) => {
  await openWithReleaseVersionFile(page, { runningAppSemverVersion: '1.1.0-nightly.20261126', releaseVersionFileText: nightlyVersionFileText })

  const newVersionBottomNotice = findNewVersionBottomNotice(page)
  await expect(newVersionBottomNotice).toBeVisible()
  await expect(newVersionBottomNotice).toHaveText(/^New Version \(v1\.1\.0\)\s*Not Now\s*Download$/, { useInnerText: true })
  const notNowBox = await newVersionBottomNotice.getByRole('button', { name: 'Not Now' }).boundingBox()
  const downloadBox = await newVersionBottomNotice.getByRole('button', { name: 'Download' }).boundingBox()
  expect(notNowBox!.x + notNowBox!.width).toBeLessThanOrEqual(downloadBox!.x)
  await expect(findNotificationsBell(page)).toHaveAccessibleName('Notifications, 1 waiting on you')
  await expect(page.locator('header .papeliz-nightly-badge')).toHaveText('Nightly')
  await expect(page.getByRole('region', { name: 'Start' }).locator('.papeliz-nightly-badge')).toHaveText('Nightly')
  expect(await readReleaseVersionFileAddressesRead(page)).toEqual([nightlyVersionFileAddress])

  await openSampleVaultInPhoneLayout(page)
  await expect(newVersionBottomNotice).toBeVisible()
  await expectAboveBottomBar(page, newVersionBottomNotice)
  await expect(page.locator('.papeliz-mobile-top-bar .papeliz-nightly-badge')).toHaveText('Nightly')

  const phoneBell = findNotificationsBell(page)
  await expect(phoneBell).toHaveAccessibleName('Notifications, 1 waiting on you')
  await phoneBell.click()
  const notificationsPanel = page.getByRole('dialog', { name: 'Notifications' })
  const updatesSection = notificationsPanel.getByRole('region', { name: 'Updates' })
  await expect(updatesSection).toContainText('New Version Available (v1.1.0)')
  await expect(updatesSection).toContainText('New version of Papeliz is available, download the latest version to stay up to date.')
  await expect(updatesSection.getByRole('button', { name: 'Not Now' })).toHaveCount(0)
  // Measured once its opening motion has finished.
  await notificationsPanel.evaluate((animatedElement) => Promise.all(animatedElement.getAnimations().map((runningAnimation) => runningAnimation.finished)))
  const panelBox = await notificationsPanel.boundingBox()
  const pageWidth = await page.evaluate(() => document.documentElement.clientWidth)
  expect(Math.round(panelBox!.x)).toBe(16)
  expect(Math.round(panelBox!.width)).toBe(pageWidth - 32)
  await updatesSection.getByRole('button', { name: 'Download' }).click()
  await expect(notificationsPanel).toHaveCount(0)
  await expect(newVersionBottomNotice).toHaveCount(0)
  expect(await page.evaluate(() => window.papelizBrowserTestReleaseVersionFile?.systemBrowserLinksOpened ?? [])).toEqual(['https://papeliz.com/download/android/nightly/'])
})

test('Papeliz for Android Nightly shows nothing for the newest build, or a version file that can’t be read', async ({ page }) => {
  for (const browserTestReleaseVersionFile of [
    { runningAppSemverVersion: '1.1.0-nightly.20261127', releaseVersionFileText: nightlyVersionFileText },
    { runningAppSemverVersion: '1.1.0-nightly.20261126', releaseVersionFileText: null },
  ]) {
    await page.goto('about:blank')
    await openWithReleaseVersionFile(page, browserTestReleaseVersionFile)
    await expect.poll(() => readReleaseVersionFileAddressesRead(page)).toEqual([nightlyVersionFileAddress])
    await expect(findNotificationsBell(page)).toHaveAccessibleName('Notifications')
    await expect(findNewVersionBottomNotice(page)).toHaveCount(0)
  }
})

test('on the phone layout every notice sits above the bottom bar', async ({ page }) => {
  await openWithReleaseVersionFile(page, { runningAppSemverVersion: '1.1.0-nightly.20261127', releaseVersionFileText: nightlyVersionFileText })
  await openSampleVaultInPhoneLayout(page)
  await page.evaluate(async () => {
    const { usePapelizWorkspaceStore } = await import('/src/modules/workspace/papeliz-workspace-store.ts')
    usePapelizWorkspaceStore.getState().showWorkspaceNotice('success', 'Saved a copy of Start here.')
  })
  const everydayNotice = page.locator('.papeliz-workspace-notice-card').first()
  await expect(everydayNotice).toBeVisible()
  await expectAboveBottomBar(page, everydayNotice)
})
