import { expect, test, type Page } from '@playwright/test'

// The web app's download bar at the foot of the start card's right-hand panel: the app's icon, the line, and a blue
// Download button with its icon. It sits under whatever page the panel shows, hides while the panel's error offers the
// download itself, and Settings covers it with the rest of the panel. A computer's browser gets the Desktop App's page,
// an Android browser Android's, and an iPhone no bar until a download page exists for it.

const findDownloadBar = (page: Page) => page.getByRole('complementary', { name: 'Download the App' })
// The card's right-hand panel, not the sections inside a page such as New Vault's.
const findStartCardPanel = (page: Page) => page.locator('main > div > section[aria-labelledby]')
const findStartCardAction = (page: Page, actionTitle: string) => page.getByRole('region', { name: 'Start' }).getByRole('button', { name: new RegExp(`^${actionTitle}`) })

async function holdStartCardState(page: Page, previewerState: string) {
  await page.evaluate(async (heldPreviewerState) => {
    const { holdPapelizWorkspaceEyePreviewerState } = await import('/src/modules/workspace/papeliz-workspace-eye-previewer.ts')
    await holdPapelizWorkspaceEyePreviewerState(heldPreviewerState)
  }, previewerState)
  await expect(page.getByRole('region', { name: 'Start' })).toBeVisible()
}

// The bar is the panel's last row, the panel's own 10 px padding around it, whatever the page above it.
async function expectDownloadBarAtPanelFoot(page: Page) {
  const downloadBar = findDownloadBar(page)
  await expect(downloadBar).toBeVisible()
  await expect(findStartCardPanel(page).getByRole('complementary', { name: 'Download the App' })).toHaveCount(1)
  await expect
    .poll(async () => {
      const startCardPanelBox = (await findStartCardPanel(page).boundingBox())!
      const downloadBarBox = (await downloadBar.boundingBox())!
      return [
        Math.round(startCardPanelBox.y + startCardPanelBox.height - (downloadBarBox.y + downloadBarBox.height)),
        Math.round(downloadBarBox.x - startCardPanelBox.x),
        Math.round(startCardPanelBox.x + startCardPanelBox.width - (downloadBarBox.x + downloadBarBox.width)),
      ]
    })
    .toEqual([10, 10, 10])
}

async function expectDownloadBarWords(page: Page, downloadPageUrl: string | RegExp) {
  const downloadBar = findDownloadBar(page)
  await expect(downloadBar.getByText('We Recommend You Use the App to get the Best Experience', { exact: true })).toBeVisible()
  const downloadLink = downloadBar.getByRole('link', { name: 'Download', exact: true })
  await expect(downloadLink).toHaveAttribute('href', downloadPageUrl)
  await expect(downloadLink).toHaveAttribute('target', '_blank')
  await expect(downloadLink).toHaveAccessibleDescription('We Recommend You Use the App to get the Best Experience')
  await expect(downloadLink.locator('svg.lucide-download')).toBeVisible()
  // The app's blue main button: white words on the blue, the icon to the left of the word.
  const downloadLinkLook = await downloadLink.evaluate((linkElement) => {
    const linkStyle = getComputedStyle(linkElement)
    const iconBox = linkElement.querySelector('svg')!.getBoundingClientRect()
    const wordsRange = document.createRange()
    wordsRange.selectNodeContents(linkElement.lastChild!)
    return { linkColor: linkStyle.color, linkGround: linkStyle.backgroundColor, isIconBeforeWords: iconBox.right <= wordsRange.getBoundingClientRect().left }
  })
  expect(downloadLinkLook.linkColor).toBe('rgb(255, 255, 255)')
  expect(downloadLinkLook.linkGround).not.toBe('rgba(0, 0, 0, 0)')
  expect(downloadLinkLook.isIconBeforeWords).toBe(true)
}

test.describe('in a computer’s browser', () => {
  test.use({ viewport: { width: 1280, height: 800 } })

  test.beforeEach(async ({ page }) => {
    await page.goto('/')
    await expect(page.getByRole('region', { name: 'Start' })).toBeVisible()
  })

  test('the bar sits at the panel’s foot under every page, and Download opens the Desktop App’s page in a new tab', async ({ page }) => {
    await expect(page.getByText('No Vaults Yet', { exact: true })).toBeVisible()
    await expectDownloadBarWords(page, 'https://papeliz.com/download')
    await expectDownloadBarAtPanelFoot(page)
    // One line on a computer.
    const downloadBarLineHeight = await findDownloadBar(page).locator('p').evaluate((lineElement) => lineElement.getBoundingClientRect().height)
    expect(downloadBarLineHeight).toBeLessThan(24)

    // Open File has a page only once a file was opened before; with none it goes straight to the file window.
    for (const { actionTitle, panelName } of [
      { actionTitle: 'New Vault', panelName: 'New Vault' },
      { actionTitle: 'Templates', panelName: 'Templates' },
      { actionTitle: 'Recent Vaults', panelName: 'Recent Vaults' },
    ]) {
      await findStartCardAction(page, actionTitle).click()
      await expect(findStartCardPanel(page)).toHaveAccessibleName(panelName)
      await expectDownloadBarAtPanelFoot(page)
    }

    await holdStartCardState(page, 'start-unlock-from-recent-vaults')
    await expect(findStartCardPanel(page)).toHaveAccessibleName(/^Unlock /)
    await expectDownloadBarAtPanelFoot(page)
  })

  test('the bar hides while the panel’s error offers the download itself, and stays under one that doesn’t', async ({ page }) => {
    await holdStartCardState(page, 'start-folder-access-unsupported')
    await findStartCardAction(page, 'Open Vault').click()
    const panelError = page.locator('[data-papeliz-start-card-error-kind]')
    await expect(panelError.getByRole('link', { name: 'Download the Desktop App', exact: true })).toBeVisible()
    await expect(findDownloadBar(page)).toHaveCount(0)
    await panelError.getByRole('button', { name: 'Cancel', exact: true }).click()
    await expect(panelError).toHaveCount(0)
    await expectDownloadBarAtPanelFoot(page)

    // No app brings back a gone folder, so its error offers no download and the bar stays under it.
    await holdStartCardState(page, 'start-open-vault-folder-gone')
    await expect(panelError).toHaveAttribute('data-papeliz-start-card-error-kind', 'folder-not-found')
    await expect(panelError.getByRole('link')).toHaveCount(0)
    await expectDownloadBarAtPanelFoot(page)
  })

  test('Settings covers the bar with the rest of the panel, and closing Settings shows it again', async ({ page }) => {
    await page.locator('header').getByRole('button', { name: 'Settings', exact: true }).click()
    const settingsPanel = page.getByRole('dialog', { name: 'Settings' })
    await expect(settingsPanel).toBeVisible()
    const downloadLink = findDownloadBar(page).getByRole('link', { name: 'Download', exact: true })
    const downloadLinkCover = await downloadLink.evaluate((linkElement) => {
      const linkBox = linkElement.getBoundingClientRect()
      const topElement = document.elementFromPoint(linkBox.left + linkBox.width / 2, linkBox.top + linkBox.height / 2)
      return { isUnderSettings: topElement?.closest('[data-papeliz-settings-gear-panel]') !== null, isInert: linkElement.closest('[inert]') !== null }
    })
    expect(downloadLinkCover).toEqual({ isUnderSettings: true, isInert: true })
    await page.keyboard.press('Escape')
    await expect(settingsPanel).toHaveCount(0)
    await expectDownloadBarAtPanelFoot(page)
  })
})

test.describe('in an Android phone’s browser', () => {
  test.use({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  })

  test('the bar sits at the foot of the panel under the sidebar, and Download opens Android’s download page', async ({ page }) => {
    await page.goto('/')
    await expect(page.getByText('No Vaults Yet', { exact: true })).toBeVisible()
    await expectDownloadBarWords(page, /^https:\/\/papeliz\.com\/download\/android\/[a-z]+\/$/)
    await expectDownloadBarAtPanelFoot(page)
    const viewportWidth = page.viewportSize()!.width
    const downloadBarBox = (await findDownloadBar(page).boundingBox())!
    expect(downloadBarBox.x + downloadBarBox.width).toBeLessThanOrEqual(viewportWidth)
  })
})

test.describe('in an iPhone’s browser', () => {
  test.use({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
  })

  test('there is no bar until a download page exists for it', async ({ page }) => {
    await page.goto('/')
    await expect(page.getByText('No Vaults Yet', { exact: true })).toBeVisible()
    await expect(findDownloadBar(page)).toHaveCount(0)
    await expect(page.getByText('We Recommend You Use the App to get the Best Experience')).toHaveCount(0)
  })
})
