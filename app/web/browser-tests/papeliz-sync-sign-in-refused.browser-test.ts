import { expect, test, type Page } from '@playwright/test'

// A sign-in the sign-in page refused, on the development fake engine's `sign-in-refused` scenario: while
// it waits, the Account page's Sign In gives way to "Finish in the new tab". Once it comes back refused,
// the button is back with why, in the app's own words, until Dismiss or the next sign-in. The Sync page's
// plans say it the same way, under the Free card's Sign In.

const refusedSignInWords = 'Signing in didn’t finish: Papeliz Sync refused it. Try again in a moment.'

async function signInAndCloseTheSignInTab(page: Page, signInButtonName: string) {
  const signInTabOpened = page.context().waitForEvent('page')
  await page.getByRole('button', { name: signInButtonName, exact: true }).click()
  await (await signInTabOpened).close()
}

test('a refused sign-in says why on the Account page once its button is back, until Dismiss', async ({ page }) => {
  await page.goto('/?papeliz-sync-fake-engine=sign-in-refused')
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  await page.getByRole('button', { name: 'Account', exact: true }).click()

  await signInAndCloseTheSignInTab(page, 'Sign In')
  // The fake's sign-in page answers after 2.5 seconds; until then the button has given way.
  await expect(page.getByRole('button', { name: 'Sign In', exact: true })).toHaveCount(0)
  await expect(page.getByText(refusedSignInWords)).toBeVisible({ timeout: 10_000 })
  await expect(page.getByRole('button', { name: 'Sign In', exact: true })).toBeVisible()

  await page.getByRole('button', { name: 'Dismiss', exact: true }).click()
  await expect(page.getByText(refusedSignInWords)).toHaveCount(0)
})

test('a refused sign-in from the Sync page’s Free plan says why there, and the next sign-in clears it', async ({ page }) => {
  await page.goto('/?papeliz-sync-fake-engine=sign-in-refused')
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  await page.getByRole('button', { name: 'Sync', exact: true }).click()

  await signInAndCloseTheSignInTab(page, 'Sign In for Free')
  await expect(page.getByText(refusedSignInWords)).toBeVisible({ timeout: 10_000 })

  await signInAndCloseTheSignInTab(page, 'Sign In for Free')
  await expect(page.getByText(refusedSignInWords)).toHaveCount(0)
  await expect(page.getByText(refusedSignInWords)).toBeVisible({ timeout: 10_000 })
})
