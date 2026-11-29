import { expect, test, type Page } from '@playwright/test'

// Papeliz for Android's phone layout in a development build: the eye in the vault's top bar, and its Phone section
// holding the layout on each place and Settings page, with Live putting it back.

const findPreviewStatesButton = (page: Page) => page.getByRole('button', { name: 'Preview States', exact: true })
const findBottomBarPlace = (page: Page, placeName: string) => page.getByRole('navigation', { name: 'Places' }).getByRole('button', { name: placeName, exact: true })

async function pickPhonePreviewState(page: Page, groupName: string, stateLabel: string) {
  const previewStatesMenu = page.getByRole('menu', { name: 'Preview States' })
  await expect(async () => {
    if (!(await previewStatesMenu.isVisible())) await findPreviewStatesButton(page).click({ timeout: 2_000 })
    await expect(previewStatesMenu).toBeVisible({ timeout: 2_000 })
  }).toPass({ timeout: 20_000 })
  const backRow = previewStatesMenu.getByRole('menuitem', { name: 'Back', exact: true })
  while (await backRow.isVisible()) await backRow.click()
  await previewStatesMenu.getByRole('menuitem', { name: /^Phone \d/ }).click()
  await previewStatesMenu.getByRole('menuitem', { name: new RegExp(`^${groupName} \\d`) }).click()
  await previewStatesMenu.getByRole('menuitemradio', { name: stateLabel, exact: true }).click()
  await expect(previewStatesMenu).toHaveCount(0)
}

test('the phone layout has the eye in a vault, and the Phone section holds each place and Settings page', async ({ page }) => {
  test.setTimeout(120_000)
  const pageProblems: string[] = []
  page.on('pageerror', (pageError) => pageProblems.push(`page error: ${pageError.message}`))
  await page.goto('/')
  await page.getByRole('button', { name: 'Try Sample' }).first().click()
  await expect(page.locator('.papeliz-mobile-top-bar')).toBeVisible()
  await expect(page.locator('.papeliz-mobile-top-bar').getByRole('button', { name: 'Preview States', exact: true })).toBeVisible()

  await pickPhonePreviewState(page, 'Places', 'Files')
  await expect(findBottomBarPlace(page, 'Files')).toHaveAttribute('aria-current', 'page')
  await expect(page.getByRole('button', { name: 'Close Preview vault' })).toBeVisible()

  await pickPhonePreviewState(page, 'Places', 'Assistant: Sessions')
  await expect(findBottomBarPlace(page, 'Assistant')).toHaveAttribute('aria-current', 'page')
  await expect(page.getByRole('button', { name: 'Sessions' })).toHaveAttribute('aria-pressed', 'true')

  await pickPhonePreviewState(page, 'Settings Place', 'Accessibility Page')
  await expect(findBottomBarPlace(page, 'Settings')).toHaveAttribute('aria-current', 'page')
  await expect(page.getByRole('heading', { name: 'Accessibility' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Back to Settings' })).toBeVisible()

  // Note's More, open on its menu; then its Export sheet, whose Export only says it's a preview.
  await pickPhonePreviewState(page, 'Places', 'Note: More Menu')
  await expect(page.getByRole('menu', { name: 'More' })).toBeVisible()
  // A tap on its backdrop puts the menu away, as on the phone, and the eye shows again.
  await page.locator('.papeliz-mobile-menu-backdrop').click({ position: { x: 4, y: 4 } })
  await expect(page.getByRole('menu', { name: 'More' })).toHaveCount(0)
  await pickPhonePreviewState(page, 'Places', 'Note: Export Sheet')
  const exportSheet = page.getByRole('dialog', { name: 'Export' })
  await expect(exportSheet).toBeVisible()
  await exportSheet.getByRole('button', { name: /^Export as/ }).click()
  await expect(page.getByText('Nothing exported: this is only a preview.')).toBeVisible()
  await exportSheet.getByRole('button', { name: 'Close Export' }).click()

  // Live closes the made-up vault: the start screen, nothing held.
  const previewStatesMenu = page.getByRole('menu', { name: 'Preview States' })
  await findPreviewStatesButton(page).click()
  const backRow = previewStatesMenu.getByRole('menuitem', { name: 'Back', exact: true })
  while (await backRow.isVisible()) await backRow.click()
  await previewStatesMenu.getByRole('menuitemradio', { name: 'Live' }).click()
  await expect(page.getByRole('region', { name: 'Start' })).toBeVisible()
  await expect(findPreviewStatesButton(page)).toHaveAttribute('data-papeliz-top-bar-previewer-held-group', 'live')
  expect(pageProblems).toEqual([])
})
