import { expect, test, type Page } from '@playwright/test'

// The landing tab of a Sync sign-in (hand-over version 2), in a real browser: the website's sign-in page
// sends its tab to the app with the state and a one-time code, or a failure reason, after `#`. That tab
// clears its address at once, opens no vault, passes the sign-in on the hand-over channel to the Papeliz
// tab waiting for it, says how that went, and closes itself once the waiting tab acknowledged it. Here a
// second tab of the app stands in for the waiting one, answering on the same channel; the landing tab's
// `window.close` only records the call, so its screen can be read afterwards.

// 43 base64url characters each, as the protocol wants: plain test values, not secrets.
const testSignInState = `landingTabTestState_${'s'.repeat(23)}`
const testHandOverCode = `landingTabTestCode_${'c'.repeat(24)}`

// The waiting tab's side: it records every hand-over message and acknowledges one whose state is its own. A
// code is answered with `codeAnswerKind`: `sign-in-code-received` once signed in, or `sign-in-continues-in-app`
// when the sign-in goes on there (the plan's devices are all signed in).
async function openWaitingTabStandIn(page: Page, codeAnswerKind: 'sign-in-code-received' | 'sign-in-continues-in-app' = 'sign-in-code-received') {
  const waitingPage = await page.context().newPage()
  await waitingPage.goto('/')
  await waitingPage.evaluate(
    ({ waitingSignInState, waitingCodeAnswerKind }) => {
      const recordedHandOverMessages: unknown[] = []
      Object.assign(window, { recordedHandOverMessages })
      const handOverChannel = new BroadcastChannel('papeliz-sync-sign-in-hand-over-v2')
      handOverChannel.addEventListener('message', (handOverMessageEvent: MessageEvent) => {
        const handOverMessage = handOverMessageEvent.data as { papelizSyncHandOverMessageKind?: string; papelizSyncSignInState?: string }
        recordedHandOverMessages.push(handOverMessage)
        if (handOverMessage.papelizSyncSignInState !== waitingSignInState) return
        const acknowledgementKind =
          handOverMessage.papelizSyncHandOverMessageKind === 'sign-in-code' ? waitingCodeAnswerKind : handOverMessage.papelizSyncHandOverMessageKind === 'sign-in-failed' ? 'sign-in-failure-received' : null
        if (acknowledgementKind !== null) {
          handOverChannel.postMessage({ papelizSyncHandOverMessageKind: acknowledgementKind, papelizSyncHandOverVersion: 2, papelizSyncSignInState: waitingSignInState })
        }
      })
    },
    { waitingSignInState: testSignInState, waitingCodeAnswerKind: codeAnswerKind },
  )
  return waitingPage
}

async function openLandingTab(page: Page, landingHash: string) {
  await page.addInitScript(() => {
    Object.assign(window, { landingTabCloseCallCount: 0 })
    window.close = () => Object.assign(window, { landingTabCloseCallCount: (window as unknown as { landingTabCloseCallCount: number }).landingTabCloseCallCount + 1 })
  })
  await page.goto(`/${landingHash}`)
}

function readLandingTabCloseCallCount(page: Page): Promise<number> {
  return page.evaluate(() => (window as unknown as { landingTabCloseCallCount: number }).landingTabCloseCallCount)
}

test('a landing tab with a code clears its address, opens no vault, hands the code over, says it’s signed in and closes', async ({ page }) => {
  const waitingPage = await openWaitingTabStandIn(page)
  await openLandingTab(page, `#papeliz-sync-sign-in-state=${testSignInState}&papeliz-sync-sign-in-code=${testHandOverCode}`)

  await expect(page.getByRole('heading', { name: 'You’re Signed In' })).toBeVisible()
  await expect(page.getByText('Your Papeliz tab is signed in to Papeliz Sync. You can close this tab.')).toBeVisible()
  expect(new URL(page.url()).hash).toBe('')
  await expect(page.getByRole('heading', { name: 'Recent Vaults' })).toHaveCount(0)
  expect(await waitingPage.evaluate(() => (window as unknown as { recordedHandOverMessages: unknown[] }).recordedHandOverMessages)).toContainEqual({
    papelizSyncHandOverMessageKind: 'sign-in-code',
    papelizSyncHandOverVersion: 2,
    papelizSyncSignInState: testSignInState,
    papelizSyncSignInHandOverCode: testHandOverCode,
  })
  await expect.poll(() => readLandingTabCloseCallCount(page)).toBe(1)
})

test('a landing tab whose code the waiting tab took for one more step says to finish in Papeliz, and closes', async ({ page }) => {
  await openWaitingTabStandIn(page, 'sign-in-continues-in-app')
  await openLandingTab(page, `#papeliz-sync-sign-in-state=${testSignInState}&papeliz-sync-sign-in-code=${testHandOverCode}`)

  await expect(page.getByRole('heading', { name: 'Finish in Papeliz' })).toBeVisible()
  await expect(page.getByText('Your Papeliz tab has one more step to sign you in. You can close this tab.')).toBeVisible()
  expect(new URL(page.url()).hash).toBe('')
  // Not a failure: nothing says to sign in again, and there's no Open Papeliz.
  await expect(page.getByText(/sign in again/i)).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Open Papeliz' })).toHaveCount(0)
  await expect.poll(() => readLandingTabCloseCallCount(page)).toBe(1)
})

test('a landing tab with a failure passes it on, says the sign-in didn’t finish and closes', async ({ page }) => {
  const waitingPage = await openWaitingTabStandIn(page)
  await openLandingTab(page, `#papeliz-sync-sign-in-state=${testSignInState}&papeliz-sync-sign-in-failure=cancelled`)

  await expect(page.getByRole('heading', { name: 'Signing In Didn’t Finish' })).toBeVisible()
  expect(new URL(page.url()).hash).toBe('')
  expect(await waitingPage.evaluate(() => (window as unknown as { recordedHandOverMessages: unknown[] }).recordedHandOverMessages)).toContainEqual({
    papelizSyncHandOverMessageKind: 'sign-in-failed',
    papelizSyncHandOverVersion: 2,
    papelizSyncSignInState: testSignInState,
    syncSignInFailureReason: 'cancelled',
  })
  await expect.poll(() => readLandingTabCloseCallCount(page)).toBe(1)
})

test('a landing tab whose fields aren’t a sign-in says to sign in again, stays open, and Open Papeliz starts the app', async ({ page }) => {
  await openLandingTab(page, '#papeliz-sync-sign-in-state=too-short&papeliz-sync-sign-in-code=also-too-short')

  await expect(page.getByText('This sign-in can’t be used here. Go back to Papeliz and sign in again from there.')).toBeVisible()
  expect(new URL(page.url()).hash).toBe('')
  expect(await readLandingTabCloseCallCount(page)).toBe(0)
  await page.getByRole('button', { name: 'Open Papeliz' }).click()
  await expect(page.getByRole('heading', { name: 'Recent Vaults' })).toBeVisible()
})
