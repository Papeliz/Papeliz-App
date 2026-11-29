import { expect, test } from '@playwright/test'

// Papeliz for Android's phone layout is already the app, so its start card shows no download bar.

test('the phone app’s start card shows no download bar', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('region', { name: 'Start' })).toBeVisible()
  await expect(page.getByText('No Vaults Yet', { exact: true })).toBeVisible()
  await expect(page.getByRole('complementary', { name: 'Download the App' })).toHaveCount(0)
  await expect(page.getByText('We Recommend You Use the App to get the Best Experience')).toHaveCount(0)
})
