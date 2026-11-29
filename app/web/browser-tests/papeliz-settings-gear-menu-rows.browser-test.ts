import { expect, test, type Locator, type Page } from '@playwright/test'

// The gear panel's list: one blue highlight behind the open page's row, which slides to the next one;
// the open page's words semibold in the chosen blue; a row's grey on hover with its icon blue; a press
// that sinks the row. The keyboard's ring shows only after Tab, never on a panel opened by a click, and
// the pointer moving over the panel puts it away. On a phone the rows keep their chevrons, a page opened
// from its row puts focus on Back, and Back lights the row it came from. With Reduce Motion nothing
// slides or sinks.

async function openSampleVaultWorkspace(page: Page) {
  await page.goto('/')
  await page.getByRole('button', { name: 'Try Sample' }).first().click()
  // Wait for the workspace to replace the start page header before interacting with the workspace gear.
  await expect(page.getByRole('region', { name: 'Start' })).toHaveCount(0)
  await expect(page.locator('.cm-content, .papeliz-md-view-article').first()).toBeVisible()
}

async function openSampleVaultSettingsPanel(page: Page) {
  await openSampleVaultWorkspace(page)
  // The vault's name leaves the top bar on a phone; the gear stays.
  await page.locator('header').getByRole('button', { name: 'Settings' }).click()
  const settingsPanel = page.getByRole('dialog', { name: 'Settings' })
  await expect(settingsPanel).toBeVisible()
  return settingsPanel
}

function findSettingsGearRow(settingsPanel: Locator, settingsGearRowName: string) {
  return settingsPanel.getByRole('navigation', { name: 'Settings' }).getByRole('button', { name: settingsGearRowName, exact: true })
}

// Where the highlight sits against a row: their tops and heights, in whole pixels.
async function readHighlightAgainstRow(settingsPanel: Locator, settingsGearRowName: string) {
  const settingsGearRow = findSettingsGearRow(settingsPanel, settingsGearRowName)
  return settingsGearRow.evaluate((settingsGearRowElement) => {
    const slidingHighlightElement = settingsGearRowElement.closest('nav')!.querySelector('.papeliz-sliding-highlight')!
    const rowRect = settingsGearRowElement.getBoundingClientRect()
    const highlightRect = slidingHighlightElement.getBoundingClientRect()
    return { topGap: Math.round(highlightRect.top - rowRect.top), heightGap: Math.round(highlightRect.height - rowRect.height), highlightOpacity: getComputedStyle(slidingHighlightElement).opacity }
  })
}

test('the open page’s row sits on the blue highlight, which slides to the next row picked', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  const settingsPanel = await openSampleVaultSettingsPanel(page)
  const accessibilityRow = findSettingsGearRow(settingsPanel, 'Accessibility')
  await expect(accessibilityRow).toHaveAttribute('aria-current', 'page')
  await expect.poll(() => readHighlightAgainstRow(settingsPanel, 'Accessibility')).toEqual({ topGap: 0, heightGap: 0, highlightOpacity: '1' })
  // The open page's words: semibold, in the chosen blue (not the ink of the others).
  const readLabelLook = (settingsGearRowName: string) =>
    findSettingsGearRow(settingsPanel, settingsGearRowName)
      .locator('.papeliz-settings-gear-row-label')
      .evaluate((labelElement) => ({ fontWeight: getComputedStyle(labelElement).fontWeight, color: getComputedStyle(labelElement).color }))
  const accessibilityLabelLook = await readLabelLook('Accessibility')
  expect(accessibilityLabelLook.fontWeight).toBe('600')
  expect(accessibilityLabelLook.color).not.toBe((await readLabelLook('Logs')).color)

  await findSettingsGearRow(settingsPanel, 'Sync').click()
  await expect(findSettingsGearRow(settingsPanel, 'Sync')).toHaveAttribute('aria-current', 'page')
  await expect(accessibilityRow).not.toHaveAttribute('aria-current')
  await expect.poll(() => readHighlightAgainstRow(settingsPanel, 'Sync')).toEqual({ topGap: 0, heightGap: 0, highlightOpacity: '1' })
  await expect.poll(async () => (await readLabelLook('Sync')).fontWeight).toBe('600')
})

test('a row’s grey fades in on hover with its icon blue, and a press sinks it', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  const settingsPanel = await openSampleVaultSettingsPanel(page)
  const logsRow = findSettingsGearRow(settingsPanel, 'Logs')
  const readRowLife = () =>
    logsRow.evaluate((logsRowElement) => ({
      groundOpacity: getComputedStyle(logsRowElement, '::before').opacity,
      iconColor: getComputedStyle(logsRowElement.querySelector('.papeliz-settings-gear-row-icon')!).color,
    }))
  const restingRowLife = await readRowLife()
  expect(restingRowLife.groundOpacity).toBe('0')
  await logsRow.hover()
  await expect.poll(async () => (await readRowLife()).groundOpacity).toBe('1')
  await expect.poll(async () => (await readRowLife()).iconColor).not.toBe(restingRowLife.iconColor)
  // Held down, the row sinks to 97%.
  await page.mouse.down()
  await expect.poll(() => logsRow.evaluate((logsRowElement) => getComputedStyle(logsRowElement).transform)).toMatch(/^matrix\(0\.97/)
  await page.mouse.up()
  await expect(logsRow).toHaveAttribute('aria-current', 'page')
})

test('the keyboard’s ring shows after Tab only, and goes when the pointer moves over the panel', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  const settingsPanel = await openSampleVaultSettingsPanel(page)
  const accessibilityRow = findSettingsGearRow(settingsPanel, 'Accessibility')
  // Opened by a click: focus is on the open page's row, with no ring.
  await expect(accessibilityRow).toBeFocused()
  await expect(accessibilityRow).toHaveCSS('outline-style', 'none')
  await expect(settingsPanel).toHaveAttribute('data-papeliz-settings-gear-input', 'pointer')

  await page.keyboard.press('Tab')
  const aiProviderRow = findSettingsGearRow(settingsPanel, 'AI Provider')
  await expect(aiProviderRow).toBeFocused()
  await expect(settingsPanel).toHaveAttribute('data-papeliz-settings-gear-input', 'keyboard')
  await expect(aiProviderRow).toHaveCSS('outline-style', 'solid')
  // Shift+Tab back onto the open page's row: the ring inside the highlight's edge.
  await page.keyboard.press('Shift+Tab')
  await expect(accessibilityRow).toBeFocused()
  await expect(accessibilityRow).toHaveCSS('outline-style', 'solid')

  // The pointer moving over the list puts the ring away, so a ring and a hover grey never sit side by side.
  const settingsRowBox = (await findSettingsGearRow(settingsPanel, 'Settings').boundingBox())!
  await page.mouse.move(settingsRowBox.x + 20, settingsRowBox.y + 10)
  await page.mouse.move(settingsRowBox.x + 30, settingsRowBox.y + 12)
  await expect(settingsPanel).toHaveAttribute('data-papeliz-settings-gear-input', 'pointer')
  await expect(accessibilityRow).toHaveCSS('outline-style', 'none')
})

test('opened with Enter on the gear, the ring shows at once', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await openSampleVaultWorkspace(page)
  const settingsGearButton = page.locator('header').getByRole('button', { name: 'Settings' })
  await settingsGearButton.focus()
  await expect(settingsGearButton).toBeFocused()
  await page.keyboard.press('Enter')
  const settingsPanel = page.getByRole('dialog', { name: 'Settings' })
  const accessibilityRow = findSettingsGearRow(settingsPanel, 'Accessibility')
  await expect(settingsPanel).toHaveAttribute('data-papeliz-settings-gear-input', 'keyboard')
  await expect(accessibilityRow).toBeFocused()
  await expect(accessibilityRow).toHaveCSS('outline-style', 'solid')
})

test('on a phone a page opened from its row puts focus on Back, and Back lights the row it came from', async ({ browser }) => {
  const phoneContext = await browser.newContext({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true })
  const page = await phoneContext.newPage()
  const settingsPanel = await openSampleVaultSettingsPanel(page)
  const syncRow = findSettingsGearRow(settingsPanel, 'Sync')
  // 44 px rows (their layout height: the panel may still be popping in), each with its chevron, and no highlight.
  expect(await syncRow.evaluate((syncRowElement) => syncRowElement.offsetHeight)).toBe(44)
  await expect(syncRow.locator('.papeliz-settings-gear-row-chevron')).toBeVisible()
  await expect(settingsPanel.locator('.papeliz-sliding-highlight')).toHaveCount(0)

  await syncRow.tap()
  const backButton = settingsPanel.getByRole('button', { name: 'Back' })
  await expect(backButton).toBeFocused()
  await backButton.tap()
  const syncRowAgain = findSettingsGearRow(settingsPanel, 'Sync')
  await expect(syncRowAgain).toBeFocused()
  await expect(syncRowAgain).toHaveAttribute('data-papeliz-settings-gear-row-returning', '')
  // The lit row fades out, and the mark goes with it.
  await expect(syncRowAgain).not.toHaveAttribute('data-papeliz-settings-gear-row-returning', { timeout: 3_000 })
  await phoneContext.close()
})

test('with Reduce Motion the highlight jumps and nothing sinks', async ({ browser }) => {
  const reducedMotionContext = await browser.newContext({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' })
  const page = await reducedMotionContext.newPage()
  const settingsPanel = await openSampleVaultSettingsPanel(page)
  await findSettingsGearRow(settingsPanel, 'Sync').click()
  // No slide to wait for: the highlight is behind Sync at once.
  expect(await readHighlightAgainstRow(settingsPanel, 'Sync')).toEqual({ topGap: 0, heightGap: 0, highlightOpacity: '1' })
  const logsRow = findSettingsGearRow(settingsPanel, 'Logs')
  await logsRow.hover()
  await page.mouse.down()
  expect(await logsRow.evaluate((logsRowElement) => getComputedStyle(logsRowElement).transform)).toBe('none')
  await page.mouse.up()
  await reducedMotionContext.close()
})
