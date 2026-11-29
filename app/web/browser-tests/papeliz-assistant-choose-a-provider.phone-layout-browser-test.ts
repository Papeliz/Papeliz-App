import { expect, test, type Page } from '@playwright/test'

// Papeliz for Android's phone layout: the Assistant's Choose a Provider opens Settings on AI Provider, the page the
// Settings list's row opens, with its back arrow to the list, and every press after that does the same. The Assistant
// and the AI Provider page say the calls go from this phone; the sample vault's Close Vault says it lives in memory and
// leads to the start screen. No word on them names a browser.

const findPhoneBottomBar = (page: Page) => page.getByRole('navigation', { name: 'Places' })

async function openSampleVaultOnPhone(page: Page) {
  await page.goto('/')
  await page.getByRole('button', { name: 'Try Sample' }).first().click()
  await expect(findPhoneBottomBar(page)).toBeVisible()
}

test('Choose a Provider opens Settings on AI Provider, each time it is pressed', async ({ page }) => {
  await openSampleVaultOnPhone(page)
  const phoneBottomBar = findPhoneBottomBar(page)
  const phonePlace = page.locator('.papeliz-mobile-place')

  await phoneBottomBar.getByRole('button', { name: 'Assistant' }).click()
  await expect(phonePlace.getByText('Runs on your own API key, sent straight from this phone to the provider you pick.')).toBeVisible()
  await expect(phonePlace).not.toContainText(/browser/i)

  for (const choosePressNumber of [1, 2]) {
    await phonePlace.getByRole('button', { name: 'Choose a Provider' }).first().click()
    await expect(phoneBottomBar.getByRole('button', { name: 'Settings' }), `press ${choosePressNumber}`).toHaveAttribute('aria-current', 'page')
    await expect(phonePlace.getByRole('heading', { level: 2, name: 'AI Provider' })).toBeVisible()
    await expect(phonePlace.getByRole('heading', { name: 'Saved Providers' })).toBeVisible()
    await expect(phonePlace.getByText('No providers yet. Add one with your own API key: the assistant talks straight from this phone to that provider.')).toBeVisible()
    await expect(phonePlace).not.toContainText(/browser/i)

    await phonePlace.getByRole('button', { name: 'Back to Settings' }).click()
    await expect(phonePlace.getByRole('heading', { level: 2, name: 'Settings' })).toBeVisible()
    await phoneBottomBar.getByRole('button', { name: 'Assistant' }).click()
  }
})

test('the sample vault’s Close Vault says it lives in memory and leads to the start screen', async ({ page }) => {
  await openSampleVaultOnPhone(page)
  await findPhoneBottomBar(page).getByRole('button', { name: 'Settings' }).click()
  await page.locator('.papeliz-mobile-place').getByRole('button', { name: 'Close Vault' }).click()
  const closeVaultDialog = page.getByRole('dialog', { name: /^Close “/ })
  await expect(closeVaultDialog).toContainText('This vault lives only in memory, so changes to its notes are lost when it closes. You go back to the start screen.')
  await expect(closeVaultDialog).not.toContainText(/browser/i)
})
