import { randomBytes, randomUUID } from 'node:crypto'
import { expect, test, type Page, type Response } from '@playwright/test'

// A Papeliz Sync sign-in across two addresses, as app.papeliz.com and papeliz.com have it: the app on the
// launcher's 14202 opens the sign-in page on the site's 14210, which sends its tab back to the app's
// address with a one-time code after `#`. The landing tab passes the code to the app tab waiting for it,
// which swaps it with its verifier for the device session.
//
// Everything here is real (the app, the site's address, the local Account Worker, the landing tab, the
// channel between tabs, the swap) but the sign-in page's own sign-in. That needs a person at the sign-in
// provider (an email code), so this test plays the sign-in page from the moment its sign-in is done: it
// takes a session token from a local stand-in for the provider, which the local Workers trust in this run
// (papeliz-sync-sign-in-provider-browser-test-stand-in.mjs), asks the Account Worker for the code from
// the sign-in page's tab, and sends that tab back to the app, as the page does.
//
// Run with PAPELIZ_BROWSER_TEST_SYNC_LOCAL_WORKERS=1 and `--project=msedge-sync-local`
// (playwright.config.ts), which starts the local Workers and both addresses.

const appSyncLocalOrigin = 'http://127.0.0.1:14202'
const siteSyncLocalOrigin = 'http://127.0.0.1:14210'
const signInProviderStandInOrigin = 'http://127.0.0.1:14211'
const signInHandOverCodesPath = '/api/account/v1/sign-in-hand-over-codes'
const signInHandOverCodeExchangePath = '/api/account/v1/sign-in-hand-over-codes/exchange'
// The storage place the sign-in page picks when a new account needs one.
const storagePlaceForNewAccount = 'enam'

test.skip(process.env.PAPELIZ_BROWSER_TEST_SYNC_LOCAL_WORKERS !== '1', 'Runs with PAPELIZ_BROWSER_TEST_SYNC_LOCAL_WORKERS=1 and --project=msedge-sync-local.')

// The site's address answers once its dev server has compiled /account/, which can come after the app's.
test.beforeAll(async () => {
  const giveUpAt = Date.now() + 120_000
  while (Date.now() < giveUpAt) {
    const accountPageResponse = await fetch(`${siteSyncLocalOrigin}/account/`).catch(() => null)
    if (accountPageResponse?.status === 200) return
    await new Promise((resolve) => setTimeout(resolve, 1_000))
  }
  throw new Error(`${siteSyncLocalOrigin}/account/ didn't answer.`)
})

interface PapelizSyncSignInPageAttempt {
  signInPage: Page
  signInState: string
  signInCodeChallenge: string
  storagePlaceFromApp: string | null
  deviceIdToSignInAgain: string | null
}

async function openSyncAccountPage(appPage: Page) {
  await appPage.goto('/')
  await appPage.getByRole('button', { name: 'Settings', exact: true }).click()
  await appPage.getByRole('navigation', { name: 'Settings' }).getByRole('button', { name: 'Account' }).click()
  await expect(appPage.getByText('Sign in to Papeliz')).toBeVisible({ timeout: 30_000 })
}

// Sign In, from the app's Account page: the sign-in page opens in a new tab on the site's address, with
// the state and the code challenge, and the app tab waits.
async function startSignInFromApp(appPage: Page): Promise<PapelizSyncSignInPageAttempt> {
  const signInPagePromise = appPage.waitForEvent('popup')
  await appPage.getByRole('button', { name: /^Sign In( Again)?$/ }).click()
  const signInPage = await signInPagePromise
  await signInPage.waitForURL((signInPageUrl) => signInPageUrl.origin === siteSyncLocalOrigin && signInPageUrl.pathname === '/account/')
  const signInPageParameters = new URL(signInPage.url()).searchParams
  const signInState = signInPageParameters.get('papeliz-sync-sign-in-state') ?? ''
  const signInCodeChallenge = signInPageParameters.get('papeliz-sync-sign-in-code-challenge') ?? ''
  expect(signInState).toMatch(/^[A-Za-z0-9_-]{43}$/)
  expect(signInCodeChallenge).toMatch(/^[A-Za-z0-9_-]{43}$/)
  await expect(appPage.getByText('Finish in the new tab')).toBeVisible()
  return {
    signInPage,
    signInState,
    signInCodeChallenge,
    storagePlaceFromApp: signInPageParameters.get('papeliz-sync-storage-place'),
    deviceIdToSignInAgain: signInPageParameters.get('papeliz-sync-device-id'),
  }
}

// What the sign-in page does once the person has signed in at the provider: it asks the Account Worker,
// from its own address, for a one-time code bound to the app tab's challenge. A new account without a
// storage place is answered `409 storage-place-required`; the real page always sends one (the place picked
// at sign-up, otherwise the nearest), and this stand-in sends one on that answer.
async function requestSignInHandOverCodeAsTheSignInPage(
  signInPageAttempt: PapelizSyncSignInPageAttempt,
  syncSignInSubject: string,
): Promise<{ signInHandOverCode: string; wasStoragePlaceAsked: boolean }> {
  const sessionTokenResponse = await fetch(`${signInProviderStandInOrigin}/papeliz-browser-test-sign-in-provider/session-tokens`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ syncSignInSubject, syncSignInSessionId: `sess_${randomUUID()}`, authorizedPartyOrigin: siteSyncLocalOrigin }),
  })
  expect(sessionTokenResponse.status).toBe(200)
  const { signInSessionToken } = (await sessionTokenResponse.json()) as { signInSessionToken: string }
  const requestCodeFromSignInPage = (papelizSyncStoragePlaceForNewAccount: string | null) =>
    signInPageAttempt.signInPage.evaluate(
      async ({ codeRequestPath, sessionToken, codeRequestBody }) => {
        const codeResponse = await fetch(codeRequestPath, {
          method: 'POST',
          headers: { Authorization: `Bearer ${sessionToken}`, 'Content-Type': 'application/json' },
          body: JSON.stringify(codeRequestBody),
        })
        return { codeResponseStatus: codeResponse.status, codeResponseReply: (await codeResponse.json().catch(() => null)) as Record<string, unknown> | null }
      },
      {
        codeRequestPath: signInHandOverCodesPath,
        sessionToken: signInSessionToken,
        codeRequestBody: {
          papelizSyncSignInCodeChallenge: signInPageAttempt.signInCodeChallenge,
          syncDevicePlatform: 'web',
          papelizSyncStoragePlaceForNewAccount,
          papelizSyncDeviceIdToSignInAgain: signInPageAttempt.deviceIdToSignInAgain,
        },
      },
    )
  let codeOutcome = await requestCodeFromSignInPage(signInPageAttempt.storagePlaceFromApp)
  const wasStoragePlaceAsked = codeOutcome.codeResponseStatus === 409
  if (wasStoragePlaceAsked) {
    expect(codeOutcome.codeResponseReply?.syncErrorCode).toBe('storage-place-required')
    codeOutcome = await requestCodeFromSignInPage(storagePlaceForNewAccount)
  }
  expect(codeOutcome.codeResponseStatus).toBe(201)
  const signInHandOverCode = codeOutcome.codeResponseReply?.papelizSyncSignInHandOverCode
  expect(typeof signInHandOverCode).toBe('string')
  expect(typeof codeOutcome.codeResponseReply?.papelizSyncSignInHandOverCodeExpiresAt).toBe('number')
  return { signInHandOverCode: signInHandOverCode as string, wasStoragePlaceAsked }
}

// The sign-in page sends its own tab to the app's address, the fields after `#`.
async function sendSignInPageBackToApp(signInPage: Page, signInLandingFields: Record<string, string>) {
  const signInLandingUrl = `${appSyncLocalOrigin}/#${new URLSearchParams(signInLandingFields).toString()}`
  await signInPage.evaluate((landingUrl) => window.location.replace(landingUrl), signInLandingUrl)
  await signInPage.waitForURL((landingTabUrl) => landingTabUrl.origin === appSyncLocalOrigin)
}

// A landing tab takes its fields out of its address at once, says what became of the sign-in, and closes
// itself once its app tab has it (the app opened it, so the browser allows that).
async function expectLandingTabFinished(landingTab: Page, landingTabTitle: string) {
  const landingTabClosed = landingTab.waitForEvent('close', { timeout: 30_000 })
  await expect(landingTab.getByRole('heading', { name: landingTabTitle })).toBeVisible({ timeout: 30_000 })
  if (!landingTab.isClosed()) expect(new URL(landingTab.url()).hash).toBe('')
  await landingTabClosed
}

// One whole sign-in, from Sign In in the app to the app tab signed in. Answers whether the account was
// new, from the app's own swap of the code, which must come from the app's address.
async function signInAcrossAddresses(appPage: Page, syncSignInSubject: string): Promise<{ isNewPapelizSyncAccount: boolean; wasStoragePlaceAsked: boolean }> {
  const signInPageAttempt = await startSignInFromApp(appPage)
  const { signInHandOverCode, wasStoragePlaceAsked } = await requestSignInHandOverCodeAsTheSignInPage(signInPageAttempt, syncSignInSubject)
  const exchangeResponsePromise = appPage.waitForResponse((appResponse: Response) => new URL(appResponse.url()).pathname === signInHandOverCodeExchangePath, { timeout: 30_000 })
  await sendSignInPageBackToApp(signInPageAttempt.signInPage, {
    'papeliz-sync-sign-in-state': signInPageAttempt.signInState,
    'papeliz-sync-sign-in-code': signInHandOverCode,
  })
  const exchangeResponse = await exchangeResponsePromise
  expect(exchangeResponse.status()).toBe(200)
  expect(new URL(exchangeResponse.url()).origin).toBe(appSyncLocalOrigin)
  expect(await exchangeResponse.request().headerValue('origin')).toBe(appSyncLocalOrigin)
  const { isNewPapelizSyncAccount } = (await exchangeResponse.json()) as { isNewPapelizSyncAccount: boolean }
  await expectLandingTabFinished(signInPageAttempt.signInPage, 'You’re Signed In')
  await expect(appPage.getByRole('button', { name: 'Sign Out' })).toBeVisible({ timeout: 30_000 })
  return { isNewPapelizSyncAccount, wasStoragePlaceAsked }
}

test('a new account signs in across the two addresses, and signs in again after signing out', async ({ page: appPage }) => {
  const syncSignInSubject = `user_papeliz_browser_test_${randomUUID()}`
  await openSyncAccountPage(appPage)

  const firstSignIn = await signInAcrossAddresses(appPage, syncSignInSubject)
  expect(firstSignIn.isNewPapelizSyncAccount).toBe(true)

  await appPage.getByRole('button', { name: 'Sign Out' }).click()
  await expect(appPage.getByRole('button', { name: /^Sign In( Again)?$/ })).toBeVisible({ timeout: 30_000 })

  const secondSignIn = await signInAcrossAddresses(appPage, syncSignInSubject)
  expect(secondSignIn.isNewPapelizSyncAccount).toBe(false)
  expect(secondSignIn.wasStoragePlaceAsked).toBe(false)
})

test('a refused sign-in and a cancelled one come back to the app tab, which stays signed out', async ({ page: appPage }) => {
  await openSyncAccountPage(appPage)

  const refusedAttempt = await startSignInFromApp(appPage)
  await sendSignInPageBackToApp(refusedAttempt.signInPage, {
    'papeliz-sync-sign-in-state': refusedAttempt.signInState,
    'papeliz-sync-sign-in-failure': 'refused',
  })
  // "Didn't finish" shows only once the app tab took the message; otherwise the landing tab says to sign in again.
  await expectLandingTabFinished(refusedAttempt.signInPage, 'Signing In Didn’t Finish')
  await expect(appPage.getByText('Sign in to Papeliz')).toBeVisible()
  await expect(appPage.getByRole('button', { name: 'Sign In', exact: true })).toBeVisible()

  const cancelledAttempt = await startSignInFromApp(appPage)
  await sendSignInPageBackToApp(cancelledAttempt.signInPage, {
    'papeliz-sync-sign-in-state': cancelledAttempt.signInState,
    'papeliz-sync-sign-in-failure': 'cancelled',
  })
  await expectLandingTabFinished(cancelledAttempt.signInPage, 'Signing In Didn’t Finish')
  await expect(appPage.getByText('Sign in to Papeliz')).toBeVisible()
  await expect(appPage.getByRole('button', { name: 'Sign In', exact: true })).toBeVisible()
})

test('a landing tab with no app tab waiting says to sign in again from Papeliz, and keeps no code in its address', async ({ browser }) => {
  // A browser with no Papeliz tab open at all: nothing is waiting on the channel.
  const landingContext = await browser.newContext()
  const landingTab = await landingContext.newPage()
  await landingTab.clock.install()
  const unclaimedSignInFields = new URLSearchParams({
    'papeliz-sync-sign-in-state': randomBytes(32).toString('base64url'),
    'papeliz-sync-sign-in-code': randomBytes(32).toString('base64url'),
  })
  await landingTab.goto(`${appSyncLocalOrigin}/#${unclaimedSignInFields.toString()}`)
  await expect(landingTab.getByRole('heading', { name: 'Finishing Your Sign-In' })).toBeVisible({ timeout: 30_000 })
  expect(new URL(landingTab.url()).hash).toBe('')
  // It asks every second for 30 seconds, then gives up.
  await landingTab.clock.fastForward(31_000)
  await expect(landingTab.getByRole('heading', { name: 'Sign In Again' })).toBeVisible()
  await expect(landingTab.getByRole('button', { name: 'Open Papeliz' })).toBeVisible()
  expect(landingTab.isClosed()).toBe(false)
  await landingContext.close()
})
