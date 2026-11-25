import { expect, test, type Locator, type Page } from '@playwright/test'

// The top bar's bell and the notice that stays, on the development fake engine with notes in conflict:
// - the clash dialog no longer opens by itself: an amber notice says how many notes wait, with no countdown ring, a
//   small X and More Info, and stays at the bottom right until they are resolved; the status bar reads "Sync: N to
//   Review";
// - other notices stack above it, newest on top, at most three at once, and still count down;
// - the bell sits between Export and Settings in their button, with a small count on its corner while notes wait;
// - pressing it opens Notifications: Waiting on You with Review, Today with the day's notices and their times, and See
//   All in Logs, which opens Settings › Logs; Esc and a click outside close it, Esc giving focus back to the bell;
// - from 640 px up it hangs under the bell, 360 px wide, right-aligned with it; on a phone it is a sheet under the top
//   bar with 16 px gutters, which scrolls on its own;
// - the X sets the notice aside into the bell; its More Info window, in S09's words, has Review across its foot, which
//   opens the conflict flow.

async function openConflictVault(page: Page, fakeEngineScenario: 'to-settle' | 'to-settle-three') {
  await page.goto(`/?papeliz-sync-fake-engine=${fakeEngineScenario}`)
  await page.getByRole('region', { name: 'Start' }).getByRole('button', { name: /^New Vault/ }).click()
  const newVaultForm = page.getByRole('region', { name: 'New Vault' })
  await newVaultForm.getByRole('radio', { name: /^Browser Storage/ }).check()
  await newVaultForm.getByLabel('Vault Name').fill('Field Notes')
  await newVaultForm.getByRole('button', { name: 'Create Vault' }).click()
  await expect(page.locator('footer')).toContainText('Field Notes')
}

// A notice raised the way the app raises its uncatalogued ones, from the store the app itself loaded.
async function showEverydayNotice(page: Page, noticeWords: string) {
  await page.evaluate(async (shownNoticeWords) => {
    const { usePapelizWorkspaceStore } = await import('/src/modules/workspace/papeliz-workspace-store.ts')
    usePapelizWorkspaceStore.getState().showWorkspaceNotice('success', shownNoticeWords)
  }, noticeWords)
}

// Measured once its opening motion has finished.
async function readSettledBox(settlingElement: Locator) {
  await settlingElement.evaluate((animatedElement) => Promise.all(animatedElement.getAnimations().map((runningAnimation) => runningAnimation.finished)))
  return settlingElement.boundingBox()
}

// The file list opens over the note on a phone; the test closes it, as a tap on the note would.
async function closeFileListOnPhone(page: Page) {
  await page.evaluate(async () => {
    const { usePapelizWorkspaceStore } = await import('/src/modules/workspace/papeliz-workspace-store.ts')
    usePapelizWorkspaceStore.getState().setExplorerPanelOpen(false)
  })
}

test('notes in conflict: a notice that stays under the others, the bell with its count and its panel, and Review', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await openConflictVault(page, 'to-settle-three')

  const stayingNotice = page.locator('[data-papeliz-staying-notice]')
  await expect(stayingNotice).toHaveText(/^3 notes were changed in the same places on two devices and need your review\./, { timeout: 20_000 })
  await expect(stayingNotice).toHaveAttribute('data-papeliz-notice-tone', 'warning')
  await expect(stayingNotice.getByRole('button')).toHaveText(['', 'More Info'])
  await expect(stayingNotice.getByRole('button', { name: 'Move to Notifications' })).toBeVisible()
  await expect(stayingNotice.locator('.papeliz-workspace-notice-ring-track')).toHaveCount(0)
  await expect(page.locator('dialog[open]')).toHaveCount(0)
  await expect(page.locator('footer').getByRole('button', { name: 'Sync: 3 to Review. Open Sync settings' })).toBeVisible()

  // The bell, between Export and Settings, in their very button.
  const topbar = page.locator('header')
  const bellButton = topbar.getByRole('button', { name: 'Notifications, 3 waiting on you' })
  const exportButton = topbar.getByRole('button', { name: 'Export', exact: true })
  const settingsButton = topbar.getByRole('button', { name: 'Settings', exact: true })
  const [exportBox, bellBox, settingsBox] = await Promise.all([exportButton.boundingBox(), bellButton.boundingBox(), settingsButton.boundingBox()])
  expect(exportBox!.x).toBeLessThan(bellBox!.x)
  expect(bellBox!.x).toBeLessThan(settingsBox!.x)
  const readButtonLook = (buttonElement: Element) => {
    const buttonStyle = getComputedStyle(buttonElement)
    const iconElement = buttonElement.querySelector('svg')!
    return [
      buttonStyle.width,
      buttonStyle.height,
      buttonStyle.borderRadius,
      buttonStyle.borderColor,
      buttonStyle.backgroundColor,
      buttonStyle.color,
      getComputedStyle(iconElement).width,
      iconElement.getAttribute('stroke-width'),
    ].join(' ')
  }
  expect(await bellButton.evaluate(readButtonLook)).toBe(await exportButton.evaluate(readButtonLook))
  const bellCount = bellButton.locator('.papeliz-topbar-waiting-count')
  await expect(bellCount).toHaveText('3')
  const bellCountBox = await bellCount.boundingBox()
  expect(Math.round(bellCountBox!.height)).toBe(16)
  expect(bellCountBox!.x + bellCountBox!.width).toBeGreaterThan(bellBox!.x + bellBox!.width)
  expect(bellCountBox!.y).toBeLessThan(bellBox!.y)

  // Other notices stack above it, newest on top, at most three at once.
  await showEverydayNotice(page, 'Created “Welcome” successfully.')
  await showEverydayNotice(page, 'Created “Launch Plan” successfully.')
  await showEverydayNotice(page, 'Created “Reading List” successfully.')
  const shownNotices = page.locator('.papeliz-workspace-notice-card')
  await expect(shownNotices).toHaveCount(3)
  // Each name in its highlight, its quotes dropped.
  await expect(shownNotices.nth(0)).toHaveText(/^Created Reading List successfully\./)
  await expect(shownNotices.nth(0).locator('.papeliz-name-highlight')).toHaveText('Reading List')
  await expect(shownNotices.nth(1)).toHaveText(/^Created Launch Plan successfully\./)
  await expect(shownNotices.nth(2)).toHaveAttribute('data-papeliz-staying-notice', '')
  const [newestNoticeBox, stayingNoticeBox] = await Promise.all([shownNotices.nth(0).boundingBox(), stayingNotice.boundingBox()])
  expect(newestNoticeBox!.y).toBeLessThan(stayingNoticeBox!.y)
  await expect(shownNotices.nth(0).locator('.papeliz-workspace-notice-ring-track')).toHaveCount(1)

  // Notifications: what waits first with Review, then today's notices with their times.
  await bellButton.click()
  const notificationsPanel = page.getByRole('dialog', { name: 'Notifications' })
  await expect(notificationsPanel).toBeVisible()
  await expect(bellButton).toHaveAttribute('aria-expanded', 'true')
  const waitingRow = notificationsPanel.getByRole('region', { name: 'Waiting on You' }).getByRole('listitem')
  await expect(waitingRow).toHaveCount(1)
  await expect(waitingRow).toContainText('Multiple Notes Need Review')
  await expect(waitingRow).toContainText('Changed in the same places on two devices')
  const todayRows = notificationsPanel.getByRole('region', { name: 'Today' }).getByRole('button')
  await expect(todayRows).toHaveCount(3)
  await expect(todayRows.first()).toContainText('Created “Reading List” successfully')
  await expect(todayRows.first().locator('.papeliz-name-highlight')).toHaveText('Reading List')
  await expect(todayRows.first().locator('time')).toHaveText(/^\d{1,2}:\d{2}\s?(AM|PM)$/)
  await expect(notificationsPanel.getByRole('button', { name: 'See All in Logs' })).toBeVisible()
  const panelBox = await readSettledBox(notificationsPanel)
  expect(Math.round(panelBox!.width)).toBe(360)
  expect(Math.abs(panelBox!.x + panelBox!.width - (bellBox!.x + bellBox!.width))).toBeLessThanOrEqual(1)
  expect(panelBox!.y).toBeGreaterThan(bellBox!.y + bellBox!.height)

  // Esc closes it and gives focus back to the bell; so does a click outside.
  await page.keyboard.press('Escape')
  await expect(notificationsPanel).toHaveCount(0)
  await expect(bellButton).toBeFocused()
  await bellButton.click()
  await expect(notificationsPanel).toBeVisible()
  await page.mouse.click(500, 400)
  await expect(notificationsPanel).toHaveCount(0)

  // Review under the bell opens the conflict flow on its list.
  await bellButton.click()
  await notificationsPanel.getByRole('button', { name: 'Review: Multiple Notes Need Review' }).click()
  await expect(notificationsPanel).toHaveCount(0)
  const clashDialog = page.getByRole('dialog', { name: 'Resolve Conflict' })
  await expect(clashDialog).toBeVisible()
  await clashDialog.getByRole('button', { name: 'Not Now' }).click()
  await expect(clashDialog).toHaveCount(0)

  // More Info: S09's window, steps headed How to Resolve, and Review across its foot.
  await stayingNotice.getByRole('button', { name: 'More Info' }).click()
  const conflictWindow = page.getByRole('dialog', { name: 'Multiple Notes Need Review' })
  await expect(conflictWindow).toBeVisible()
  await expect(conflictWindow).toContainText('The same lines were changed on two devices in these 3 notes, so your vault saved both versions of each for you to review.')
  await expect(conflictWindow.getByRole('heading', { name: 'How to Resolve' })).toBeVisible()
  await expect(conflictWindow.getByRole('listitem').filter({ hasText: 'Select Review.' })).toHaveCount(1)
  await expect(conflictWindow.getByRole('list', { name: 'What Happened' })).toContainText('Found changes to the same lines in 3 notes')
  await expect(stayingNotice).toBeVisible()
  await conflictWindow.getByRole('button', { name: 'Review', exact: true }).click()
  await expect(clashDialog).toBeVisible()
  await clashDialog.getByRole('button', { name: 'Not Now' }).click()

  // The X sets the notice aside: it leaves the corner, and still waits under the bell with its count.
  await stayingNotice.getByRole('button', { name: 'Move to Notifications' }).click()
  await expect(stayingNotice).toHaveCount(0)
  await expect(bellCount).toHaveText('3')
  await bellButton.click()
  await expect(waitingRow).toContainText('Multiple Notes Need Review')

  // See All in Logs opens Settings › Logs.
  await notificationsPanel.getByRole('button', { name: 'See All in Logs' }).click()
  await expect(notificationsPanel).toHaveCount(0)
  const settingsPanel = page.getByRole('dialog', { name: 'Settings' })
  await expect(settingsPanel).toBeVisible()
  await expect(settingsPanel.getByRole('button', { name: 'Logs' })).toHaveAttribute('aria-current', 'page')
  await expect(settingsPanel).toContainText('Multiple Notes Need Review')
})

test('on a phone the bell’s panel is a sheet under the top bar, with 16 px gutters, scrolling on its own', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 })
  await openConflictVault(page, 'to-settle')
  const stayingNotice = page.locator('[data-papeliz-staying-notice]')
  await expect(stayingNotice).toHaveText(/^1 note was changed in the same place on two devices and needs your review\./, { timeout: 20_000 })
  await closeFileListOnPhone(page)
  // A phone's notice runs the width between the gutters.
  const stayingNoticeBox = await stayingNotice.boundingBox()
  expect(Math.round(stayingNoticeBox!.x)).toBe(16)
  expect(Math.round(stayingNoticeBox!.width)).toBe(375 - 32)

  const bellButton = page.locator('header').getByRole('button', { name: 'Notifications, 1 waiting on you' })
  await expect(bellButton.locator('.papeliz-topbar-waiting-count')).toHaveText('1')
  for (let shownNoticeNumber = 1; shownNoticeNumber <= 12; shownNoticeNumber += 1) await showEverydayNotice(page, `Created “Note ${shownNoticeNumber}” successfully.`)
  await bellButton.click()
  const notificationsPanel = page.getByRole('dialog', { name: 'Notifications' })
  await expect(notificationsPanel).toBeVisible()
  await expect(notificationsPanel.getByRole('region', { name: 'Waiting on You' })).toContainText('Note Needs Review')
  const [panelBox, topbarBox] = await Promise.all([readSettledBox(notificationsPanel), page.locator('header').boundingBox()])
  expect(Math.round(panelBox!.x)).toBe(16)
  expect(Math.round(panelBox!.width)).toBe(375 - 32)
  expect(panelBox!.y).toBeGreaterThanOrEqual(topbarBox!.y + topbarBox!.height)
  const panelScrolling = await notificationsPanel.evaluate((panelElement) => ({
    overflowY: getComputedStyle(panelElement).overflowY,
    isFitInWindow: panelElement.getBoundingClientRect().bottom <= window.innerHeight,
  }))
  expect(panelScrolling).toEqual({ overflowY: 'auto', isFitInWindow: true })
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375)
  await page.keyboard.press('Escape')
  await expect(notificationsPanel).toHaveCount(0)
})
