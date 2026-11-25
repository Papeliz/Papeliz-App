import { expect, test, type Locator, type Page } from '@playwright/test'

// A notice's countdown on the start screen, in real time: the pointer resting on it pauses it and the ring stops; once
// the pointer leaves, it goes on from the time it had left, never from the full 5 seconds. Its More Info window open
// pauses it the same way. Notices stacked together each keep their own time. The notice sits inside the window.

// A green notice, raised as the app raises them, from the modules the app itself loaded.
async function showSuccessNotice(page: Page, noticeWords: string) {
  await page.evaluate(async (shownNoticeWords) => {
    const { usePapelizWorkspaceStore } = await import('/src/modules/workspace/papeliz-workspace-store.ts')
    usePapelizWorkspaceStore.getState().showWorkspaceNotice('success', shownNoticeWords)
  }, noticeWords)
}

// The share of the ring still drawn, 1 when the notice has just shown.
function readRingShareLeft(noticeCard: Locator): Promise<number> {
  return noticeCard.evaluate((noticeCardElement) => {
    const ringLeftCircle = noticeCardElement.querySelectorAll('.papeliz-workspace-notice-ring-track circle')[1]!
    return 1 - Number(ringLeftCircle.getAttribute('stroke-dashoffset')) / Number(ringLeftCircle.getAttribute('stroke-dasharray'))
  })
}

// How long the notice holding these words stays from now, in milliseconds, timed in the page frame by frame.
function measureNoticeStayMilliseconds(page: Page, noticeWords: string): Promise<number> {
  return page.evaluate(
    (measuredNoticeWords) =>
      new Promise<number>((resolveStayMilliseconds) => {
        const measuredFrom = performance.now()
        const checkNoticeStillThere = () => {
          const isNoticeStillThere = [...document.querySelectorAll('.papeliz-workspace-notice-card')].some((noticeCardElement) => noticeCardElement.textContent?.includes(measuredNoticeWords))
          if (isNoticeStillThere && performance.now() - measuredFrom < 10_000) requestAnimationFrame(checkNoticeStillThere)
          else resolveStayMilliseconds(performance.now() - measuredFrom)
        }
        checkNoticeStillThere()
      }),
    noticeWords,
  )
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/')
  await expect(page.getByRole('region', { name: 'Start' })).toBeVisible()
})

test('resting the pointer on a notice pauses it, and leaving goes on from the time it had left', async ({ page }) => {
  await showSuccessNotice(page, 'Created “Welcome” successfully.')
  const noticeCard = page.locator('.papeliz-workspace-notice-card').filter({ hasText: 'Created Welcome successfully.' })
  await expect(noticeCard).toBeVisible()
  const noticeBox = (await noticeCard.boundingBox())!
  expect(noticeBox.x + noticeBox.width).toBeLessThanOrEqual(1280 - 16 + 0.5)

  // About 1.5 seconds in, the pointer rests on it for 2 seconds: the ring stops where it is.
  await page.waitForTimeout(1_500)
  await page.mouse.move(noticeBox.x + noticeBox.width / 2, noticeBox.y + 16)
  const ringShareWhenHeld = await readRingShareLeft(noticeCard)
  expect(ringShareWhenHeld).toBeGreaterThan(0.55)
  expect(ringShareWhenHeld).toBeLessThan(0.8)
  await page.waitForTimeout(2_000)
  const ringShareAfterHold = await readRingShareLeft(noticeCard)
  expect(Math.abs(ringShareAfterHold - ringShareWhenHeld)).toBeLessThan(0.02)

  // The pointer leaves: it goes on from what was left (about 3.5 of 5 seconds), not from 5, and not at once.
  await page.mouse.move(10, 300)
  await page.waitForTimeout(400)
  expect(await readRingShareLeft(noticeCard)).toBeLessThan(ringShareAfterHold)
  const noticeStayMilliseconds = await measureNoticeStayMilliseconds(page, 'Created Welcome successfully.')
  // What was left, less the 400 ms just waited, and the 260 ms fade.
  const expectedStayMilliseconds = ringShareAfterHold * 5_000 - 400 + 260
  expect(noticeStayMilliseconds).toBeGreaterThan(expectedStayMilliseconds - 400)
  expect(noticeStayMilliseconds).toBeLessThan(expectedStayMilliseconds + 400)
})

test('its More Info window pauses it, and closing the window goes on from there; stacked notices keep their own time', async ({ page }) => {
  await showSuccessNotice(page, 'Created “Welcome” successfully.')
  const firstNotice = page.locator('.papeliz-workspace-notice-card').filter({ hasText: 'Created Welcome successfully.' })
  await expect(firstNotice).toBeVisible()
  await page.waitForTimeout(1_000)
  await firstNotice.getByRole('button', { name: 'More Info' }).click()
  const moreInfoWindow = page.getByRole('dialog', { name: 'Created “Welcome” successfully' })
  await expect(moreInfoWindow).toBeVisible()
  await page.mouse.move(10, 300)
  const ringShareWhenOpened = await readRingShareLeft(firstNotice)
  await page.waitForTimeout(2_500)
  expect(Math.abs((await readRingShareLeft(firstNotice)) - ringShareWhenOpened)).toBeLessThan(0.02)
  await moreInfoWindow.getByRole('button', { name: 'Close' }).click()

  // A second notice now: the first goes after its own time left (with the window's 150 ms close and the 260 ms fade),
  // and the second, with its full 5 seconds, stays on after it.
  await showSuccessNotice(page, 'Created “Launch Plan” successfully.')
  const firstNoticeStayMilliseconds = await measureNoticeStayMilliseconds(page, 'Created Welcome successfully.')
  const expectedFirstNoticeStayMilliseconds = ringShareWhenOpened * 5_000 + 150 + 260
  expect(firstNoticeStayMilliseconds).toBeGreaterThan(expectedFirstNoticeStayMilliseconds - 500)
  expect(firstNoticeStayMilliseconds).toBeLessThan(expectedFirstNoticeStayMilliseconds + 400)
  await expect(page.locator('.papeliz-workspace-notice-card').filter({ hasText: 'Created Launch Plan successfully.' })).toBeVisible()
})

test('the start screen’s notice sits inside the window on a phone and on a wide window', async ({ page }) => {
  for (const viewportSize of [
    { width: 375, height: 812 },
    { width: 1440, height: 900 },
  ]) {
    await page.setViewportSize(viewportSize)
    await showSuccessNotice(page, `Created “Welcome ${viewportSize.width}” successfully.`)
    const noticeCard = page.locator('.papeliz-workspace-notice-card').filter({ hasText: `Welcome ${viewportSize.width}` })
    await expect(noticeCard).toBeVisible()
    await noticeCard.evaluate((noticeCardElement) => Promise.all(noticeCardElement.getAnimations().map((runningAnimation) => runningAnimation.finished)))
    const noticeBox = (await noticeCard.boundingBox())!
    expect(noticeBox.x).toBeGreaterThanOrEqual(16 - 0.5)
    expect(noticeBox.x + noticeBox.width).toBeLessThanOrEqual(viewportSize.width - 16 + 0.5)
    expect(noticeBox.y + noticeBox.height).toBeLessThanOrEqual(viewportSize.height)
  }
})
