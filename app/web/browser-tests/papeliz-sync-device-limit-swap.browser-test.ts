import { expect, test, type Page } from '@playwright/test'

// A sign-in refused because the plan's devices are all signed in, on the development fake engine's
// `device-limit-reached` scenario: the Sync page's Settings tab names the two devices, centered in the room
// under the Plans | Settings switch. Remove on a row puts the confirm in the step's place inside the panel,
// with no dialog over the window; Cancel and Esc bring the list back, and Remove Device signs this browser in,
// with a line naming the device it replaced.

// In the sample vault, whose settings panel is the web app's full 314 px; on the start screen Settings fills the start
// card's right-hand panel.
async function signInFromTheFreeCard(page: Page, isVaultOpened = true) {
  await page.goto('/?papeliz-sync-fake-engine=device-limit-reached')
  if (isVaultOpened) {
    await page.getByRole('button', { name: 'Try Sample' }).first().click()
    await page.locator('.cm-content').first().waitFor()
  }
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  await page.getByRole('button', { name: 'Sync', exact: true }).click()
  const signInTabOpened = page.context().waitForEvent('page')
  await page.getByRole('button', { name: 'Sign In for Free', exact: true }).click()
  await (await signInTabOpened).close()
  // The fake's sign-in page answers after 2.5 seconds.
  await expect(page.getByText('Free Syncs 2 Devices')).toBeVisible({ timeout: 10_000 })
}

// The room the step has (the page area under the switch, inside its padding), and where the step sits in it.
function readStepPlaceInRoom(page: Page, stepSelector: string) {
  return page.evaluate((shownStepSelector) => {
    const pageScroller = document.querySelector('[data-papeliz-settings-gear-page-scroller]')
    const settingsTabPanel = document.querySelector('[role="tabpanel"][aria-label="Settings"]')
    const shownStep = document.querySelector(shownStepSelector)
    if (!(pageScroller instanceof HTMLElement) || settingsTabPanel === null || shownStep === null) throw new Error('No step in the Settings tab')
    const scrollerBox = pageScroller.getBoundingClientRect()
    const scrollerPaddingBottom = parseFloat(getComputedStyle(pageScroller).paddingBottom)
    const stepBox = shownStep.getBoundingClientRect()
    return {
      roomAboveStep: stepBox.top - settingsTabPanel.getBoundingClientRect().top,
      roomBelowStep: scrollerBox.bottom - scrollerPaddingBottom - stepBox.bottom,
      pageScrollRange: pageScroller.scrollHeight - pageScroller.clientHeight,
    }
  }, stepSelector)
}

test('names the two devices, centered under the switch, with Remove on each row', async ({ page }) => {
  await signInFromTheFreeCard(page)
  await expect(page.getByRole('tab', { name: 'Settings', exact: true })).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByText('These two are signed in. Remove one to sign in on this browser.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Remove Work Laptop', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Remove Browser', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'See Plans for More Devices', exact: true })).toBeVisible()
  const stepPlace = await readStepPlaceInRoom(page, '[data-papeliz-sync-device-limit-step]')
  expect(stepPlace.pageScrollRange).toBeLessThanOrEqual(1)
  expect(Math.abs(stepPlace.roomAboveStep - stepPlace.roomBelowStep)).toBeLessThanOrEqual(2)
})

test('on the start screen it shows whole in the start card’s panel, and the panel keeps its height', async ({ page }) => {
  await signInFromTheFreeCard(page, false)
  const settingsPanel = page.getByRole('dialog', { name: 'Settings' })
  // Settings covers the start card's right-hand panel whole.
  const startCardPanelBox = await page.locator('[data-papeliz-start-card-settings-panel-host]').boundingBox()
  const panelBoxWithStep = await settingsPanel.boundingBox()
  expect(panelBoxWithStep).toEqual(startCardPanelBox)
  const stepPlace = await readStepPlaceInRoom(page, '[data-papeliz-sync-device-limit-step]')
  expect(stepPlace.pageScrollRange).toBeLessThanOrEqual(1)
  await expect(page.getByRole('button', { name: 'See Plans for More Devices', exact: true })).toBeInViewport()
  await page.getByRole('button', { name: 'Account', exact: true }).click()
  expect((await settingsPanel.boundingBox())?.height).toBe(panelBoxWithStep?.height)
})

test('opens the confirm inside the panel in the step’s place, and Cancel and Esc bring the list back', async ({ page }) => {
  await signInFromTheFreeCard(page)
  await page.getByRole('button', { name: 'Remove Work Laptop', exact: true }).click()
  const removeConfirm = page.getByRole('group', { name: 'Remove Device?' })
  await expect(removeConfirm).toBeVisible()
  await expect(removeConfirm.getByText('This will remove “Work Laptop” from Sync.')).toBeVisible()
  // Inside the panel: no dialog over the window, the switch still above it, and the list gone.
  await expect(page.locator('dialog')).toHaveCount(0)
  await expect(page.getByRole('tab', { name: 'Plans', exact: true })).toBeVisible()
  await expect(page.getByText('Free Syncs 2 Devices')).toHaveCount(0)
  await expect(removeConfirm.getByRole('button', { name: 'Cancel', exact: true })).toBeFocused()
  const confirmPlace = await readStepPlaceInRoom(page, '[data-papeliz-sync-device-swap-confirm]')
  expect(Math.abs(confirmPlace.roomAboveStep - confirmPlace.roomBelowStep)).toBeLessThanOrEqual(2)

  await removeConfirm.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(page.getByText('Free Syncs 2 Devices')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Remove Work Laptop', exact: true })).toBeFocused()

  await page.getByRole('button', { name: 'Remove Work Laptop', exact: true }).click()
  await page.keyboard.press('Escape')
  await expect(page.getByText('Free Syncs 2 Devices')).toBeVisible()
  // Esc closed only the confirm: the settings panel is still open.
  await expect(page.getByRole('dialog', { name: 'Settings' })).toBeVisible()
})

test('Remove Device signs this browser in, with a line naming the device it replaced', async ({ page }) => {
  await signInFromTheFreeCard(page)
  await page.getByRole('button', { name: 'Remove Work Laptop', exact: true }).click()
  await page.getByRole('group', { name: 'Remove Device?' }).getByRole('button', { name: 'Remove Device', exact: true }).click()
  await expect(page.getByText('Work Laptop was removed, and this browser syncs in its place.')).toBeVisible()
  await expect(page.getByText('Free Syncs 2 Devices')).toHaveCount(0)
})

test('See Plans for More Devices shows the plans, and Settings shows the step again', async ({ page }) => {
  await signInFromTheFreeCard(page)
  await page.getByRole('button', { name: 'See Plans for More Devices', exact: true }).click()
  await expect(page.getByRole('tab', { name: 'Plans', exact: true })).toHaveAttribute('aria-selected', 'true')
  await page.getByRole('tab', { name: 'Settings', exact: true }).click()
  await expect(page.getByText('Free Syncs 2 Devices')).toBeVisible()
})
