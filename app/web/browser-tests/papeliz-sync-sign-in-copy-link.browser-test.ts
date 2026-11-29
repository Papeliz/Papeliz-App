import { expect, test, type Page } from '@playwright/test'

// Copy Link while a sign-in waits, on the development fake engine signed out: the start screen's Synced Vaults
// page, the settings panel's Sync page and its Account page offer it, copy the waiting sign-in page's address,
// and say where the copied link works. The fake's sign-in is kept waiting so the step stays on screen. In
// Papeliz for Windows the words name the computer's browser.

const isPapelizDesktopBrowserTestProject = (testProjectName: string) => testProjectName === 'msedge-desktop'
const fakeSignInPageUrl = 'about:blank#papeliz-sync-fake-sign-in'
const webLinkCopiedLine = 'Paste it into another tab in this browser to sign in. It won’t work in another browser or on another device.'

// The fake engine finishes its sign-in after 2.5 seconds; here it never does.
async function keepFakeSignInWaiting(page: Page) {
  await page.evaluate(async () => {
    const { usePapelizSyncEngineStore } = await import('/src/modules/sync/papeliz-sync-engine-store.ts')
    for (let waitedFrameCount = 0; waitedFrameCount < 600; waitedFrameCount += 1) {
      const papelizSyncEngine = usePapelizSyncEngineStore.getState().papelizSyncEngine as { finishFakeSyncSignIn?: () => void } | null
      if (papelizSyncEngine) {
        papelizSyncEngine.finishFakeSyncSignIn = () => undefined
        return
      }
      await new Promise((frameShown) => requestAnimationFrame(frameShown))
    }
    throw new Error('The fake engine never loaded')
  })
}

async function pressSignInAndCloseItsTab(page: Page, signInButton: ReturnType<Page['getByRole']>) {
  const signInTabOpened = page.context().waitForEvent('page')
  await signInButton.click()
  await (await signInTabOpened).close()
}

// Papeliz for Windows signs in through the computer's browser, which the stand-in native side only records, so no tab
// opens here.
async function pressSignInInPapelizForWindows(signInButton: ReturnType<Page['getByRole']>) {
  await signInButton.click()
}

async function openSettingsPanelPage(page: Page, settingsPanelPageName: 'Sync' | 'Account') {
  await page.goto('/?papeliz-sync-fake-engine=signed-out')
  await page.getByRole('button', { name: 'Try Sample' }).first().click()
  await page.locator('.cm-content').first().waitFor()
  await page.locator('header').getByRole('button', { name: 'Settings', exact: true }).click()
  const settingsPanel = page.getByRole('dialog', { name: 'Settings' })
  await settingsPanel.getByRole('navigation', { name: 'Settings' }).getByRole('button', { name: settingsPanelPageName, exact: true }).click()
  await keepFakeSignInWaiting(page)
  return settingsPanel
}

async function readClipboardText(page: Page): Promise<string> {
  return page.evaluate(() => navigator.clipboard.readText())
}

test.beforeEach(async ({ context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
})

test('the Synced Vaults page offers Copy Link beside Open the Sign-In Page, and says where the link works', async ({ page }, testInfo) => {
  test.skip(isPapelizDesktopBrowserTestProject(testInfo.project.name), 'The web words.')
  await page.goto('/?papeliz-sync-fake-engine=signed-out')
  await page.getByRole('button', { name: /^Synced Vaults/ }).first().click()
  await keepFakeSignInWaiting(page)
  const syncedVaultsPage = page.locator('[aria-labelledby="papeliz-synced-vaults-page-heading"]')
  await pressSignInAndCloseItsTab(page, syncedVaultsPage.getByRole('button', { name: 'Sign In', exact: true }))
  await expect(syncedVaultsPage.getByText('Finish signing in in the new tab')).toBeVisible()
  await expect(syncedVaultsPage.getByRole('button', { name: 'Open the Sign-In Page' })).toBeVisible()
  await syncedVaultsPage.getByRole('button', { name: 'Copy Link', exact: true }).click()
  await expect(syncedVaultsPage.getByText('Copied', { exact: true })).toBeVisible()
  await expect(syncedVaultsPage.getByText(webLinkCopiedLine)).toBeVisible()
  expect(await readClipboardText(page)).toBe(fakeSignInPageUrl)
})

test('the Sync page’s waiting line offers Copy Link before Cancel', async ({ page }, testInfo) => {
  test.skip(isPapelizDesktopBrowserTestProject(testInfo.project.name), 'The web words.')
  const settingsPanel = await openSettingsPanelPage(page, 'Sync')
  await settingsPanel.getByRole('tab', { name: 'Settings', exact: true }).click()
  await pressSignInAndCloseItsTab(page, settingsPanel.locator('[role="tabpanel"]').getByRole('button', { name: 'Sign In', exact: true }))
  await expect(settingsPanel.getByText('Finish signing in in the new tab.')).toBeVisible()
  await settingsPanel.getByRole('button', { name: 'Copy Link', exact: true }).click()
  await expect(settingsPanel.getByText(webLinkCopiedLine)).toBeVisible()
  await expect(settingsPanel.getByRole('button', { name: 'Cancel', exact: true })).toBeVisible()
  expect(await readClipboardText(page)).toBe(fakeSignInPageUrl)
  // Cancel ends the wait, and Copy Link goes with it.
  await settingsPanel.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(settingsPanel.getByRole('button', { name: 'Copy Link', exact: true })).toHaveCount(0)
})

test('the Account page offers Copy Link under Waiting for sign-in', async ({ page }, testInfo) => {
  test.skip(isPapelizDesktopBrowserTestProject(testInfo.project.name), 'The web words.')
  const settingsPanel = await openSettingsPanelPage(page, 'Account')
  await pressSignInAndCloseItsTab(page, settingsPanel.getByRole('button', { name: /^Sign In/ }).first())
  await expect(settingsPanel.getByText('Finish in the new tab')).toBeVisible()
  await expect(settingsPanel.getByText('Tab didn’t open?')).toBeVisible()
  await settingsPanel.getByRole('button', { name: 'Copy Link', exact: true }).click()
  await expect(settingsPanel.getByText(webLinkCopiedLine)).toBeVisible()
  expect(await readClipboardText(page)).toBe(fakeSignInPageUrl)
})

test('in Papeliz for Windows the waiting step names the computer’s browser, and a copied link any browser on it', { tag: '@papeliz-desktop-app' }, async ({ page }, testInfo) => {
  test.skip(!isPapelizDesktopBrowserTestProject(testInfo.project.name), 'The desktop build only.')
  const settingsPanel = await openSettingsPanelPage(page, 'Account')
  await pressSignInInPapelizForWindows(settingsPanel.getByRole('button', { name: /^Sign In/ }).first())
  await expect(settingsPanel.getByText('Finish in your browser')).toBeVisible()
  await expect(settingsPanel.getByText('Browser didn’t open?')).toBeVisible()
  await settingsPanel.getByRole('button', { name: 'Copy Link', exact: true }).click()
  await expect(settingsPanel.getByText('Paste it into a browser on this computer to sign in. It won’t work on another device.')).toBeVisible()
})
