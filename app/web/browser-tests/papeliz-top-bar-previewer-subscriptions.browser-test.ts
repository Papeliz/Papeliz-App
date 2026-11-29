import { expect, test, type Locator, type Page } from '@playwright/test'

// The previewer's subscription states in Papeliz for Windows' build (development builds only): Settings › AI Provider's
// Codex settings and Saved Providers' rows, and the chat answering through Codex. Every check, location pick and
// answer goes to the previewer's stand-in programs, so the desktop platform's own subscriptions are never asked.

const isPapelizDesktopBrowserTestProject = (testProjectName: string) => testProjectName === 'msedge-desktop'

const findPreviewStatesButton = (page: Page) => page.getByRole('button', { name: 'Preview States', exact: true })

async function openThePreviewStatesMenu(page: Page): Promise<Locator> {
  const previewStatesMenu = page.getByRole('menu', { name: 'Preview States' })
  await expect(async () => {
    if (!(await previewStatesMenu.isVisible())) await findPreviewStatesButton(page).click({ timeout: 2_000 })
    await expect(previewStatesMenu).toBeVisible({ timeout: 2_000 })
  }).toPass({ timeout: 20_000 })
  const backRow = previewStatesMenu.getByRole('menuitem', { name: 'Back', exact: true })
  while (await backRow.isVisible()) await backRow.click()
  return previewStatesMenu
}

async function pickSubscriptionPreviewState(page: Page, groupName: string, stateLabel: string) {
  const previewStatesMenu = await openThePreviewStatesMenu(page)
  await previewStatesMenu.getByRole('menuitem', { name: /^AI Assistant \d/ }).click()
  await previewStatesMenu.getByRole('menuitem', { name: new RegExp(`^${groupName} \\d`) }).click()
  await previewStatesMenu.getByRole('menuitemradio', { name: stateLabel, exact: true }).click()
  await expect(previewStatesMenu).toHaveCount(0)
  await expect(findPreviewStatesButton(page)).not.toHaveAttribute('aria-busy', 'true', { timeout: 15_000 })
}

// What the desktop platform's own subscriptions were asked: every check and every answer started.
const readDesktopPlatformSubscriptionCalls = (page: Page) =>
  page.evaluate(() => ({
    subscriptionStatusReadCount: window.papelizBrowserTestDesktopSubscriptions?.subscriptionStatusReads?.length ?? 0,
    subscriptionTurnRequestCount: window.papelizBrowserTestDesktopSubscriptions?.subscriptionTurnRequests?.length ?? 0,
  }))

test('the subscription states show Codex’s settings, rows and chat, and never ask the desktop app’s programs @papeliz-desktop-app', async ({ page }, testInfo) => {
  test.skip(!isPapelizDesktopBrowserTestProject(testInfo.project.name), 'The desktop build only.')
  test.setTimeout(180_000)
  const pageProblems: string[] = []
  page.on('pageerror', (pageError) => pageProblems.push(`page error: ${pageError.message}`))
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/')
  await expect(page.getByRole('region', { name: 'Start' })).toBeVisible()

  // Codex not found: its card and Install; Choose Location only says it's a preview.
  await pickSubscriptionPreviewState(page, 'Subscription Settings', 'Codex Not Found')
  const codexSettingsWindow = page.locator('dialog[open]')
  await expect(codexSettingsWindow.getByText("Codex wasn't found", { exact: false }).first()).toBeVisible({ timeout: 10_000 })
  await codexSettingsWindow.getByRole('button', { name: 'Choose Location' }).first().click()
  await expect(page.getByText('Nothing chosen: this is only a preview.')).toBeVisible()
  // Check Again asks the stand-in, which answers the same.
  await codexSettingsWindow.getByRole('button', { name: 'Check Again' }).click()
  await expect(codexSettingsWindow.getByText("Codex wasn't found", { exact: false }).first()).toBeVisible({ timeout: 10_000 })
  await page.keyboard.press('Escape')

  // Opened from a failed answer: Checks open, the Turn check failed.
  await pickSubscriptionPreviewState(page, 'Subscription Settings', 'Checks from a Failed Answer')
  await expect(page.locator('dialog[open]').getByText('Turn check failed', { exact: true }).first()).toBeVisible({ timeout: 10_000 })
  await page.keyboard.press('Escape')

  // Saved Providers: Codex at its plan's limit, Muse Code whose Start check failed.
  await pickSubscriptionPreviewState(page, 'Subscription Settings', 'Saved Rows: Limit, Failed Check')
  await expect(page.getByText('Subscription · Plan limit reached')).toBeVisible({ timeout: 10_000 })
  await expect(page.getByText('Subscription · Start check failed')).toBeVisible()
  await page.keyboard.press('Escape')

  // The chat: Codex answering, so a message waits for the answer to end.
  await pickSubscriptionPreviewState(page, 'Subscription Chat', 'Codex Answering')
  await expect(page.getByPlaceholder('Queue a message for when the answer ends')).toBeVisible({ timeout: 10_000 })
  await expect(page.getByText('On your ChatGPT plan, through Codex', { exact: false }).first()).toBeVisible()

  // Codex stopped: its card, and Open Checks opens Codex's settings on its Checks.
  await pickSubscriptionPreviewState(page, 'Subscription Chat', 'Codex Stopped')
  const failedAnswerCard = page.getByRole('alert', { name: 'Codex stopped' })
  await expect(failedAnswerCard).toBeVisible({ timeout: 10_000 })
  await failedAnswerCard.getByRole('button', { name: 'Open Checks' }).click()
  await expect(page.locator('dialog[open]').getByText('Turn check failed', { exact: true }).first()).toBeVisible({ timeout: 10_000 })
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')

  // Live: nothing was asked of the desktop platform's own programs.
  const previewStatesMenu = await openThePreviewStatesMenu(page)
  await previewStatesMenu.getByRole('menuitemradio', { name: 'Live' }).click()
  await expect(page.getByRole('region', { name: 'Start' })).toBeVisible()
  expect(await readDesktopPlatformSubscriptionCalls(page)).toEqual({ subscriptionStatusReadCount: 0, subscriptionTurnRequestCount: 0 })
  expect(pageProblems).toEqual([])
})
