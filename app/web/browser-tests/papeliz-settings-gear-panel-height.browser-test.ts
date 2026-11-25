import { expect, test, type Locator, type Page } from '@playwright/test'

// The gear panel is its list's height, and that height never changes from page to page:
// - 314 px in the web app's workspace, 190 px on its start screen, and 370 px with touch-sized rows (a tablet side by
//   side, a phone with the list alone and each page opened over it at the same height);
// - in Papeliz for Windows (`msedge-desktop`, a direct download), 390 px in the workspace and 276 px on the start screen.
// The list never scrolls: Update to … takes the Updates row's place, and Lock Now sits at the end of Close Vault's row.
// Every line in the list has 6 px of room above it and 6 px below. A longer page (Accessibility, Sync) scrolls inside
// the page's own area, and the list stays where it is. The list and the page sit side by side from 490 px wide.

const isPapelizDesktopBrowserTestProject = (testProjectName: string) => testProjectName === 'msedge-desktop'

interface PapelizSettingsGearPanelReading {
  panelWidth: number
  panelHeight: number
  isSideBySide: boolean
  // How far the list could scroll: always 0.
  listOverflow: number
  // How far the page could scroll, or null where no page shows (the list alone).
  pageScrollRange: number | null
}

function findSettingsGearPanel(page: Page): Locator {
  return page.getByRole('dialog', { name: 'Settings' })
}

function findSettingsGearRow(settingsPanel: Locator, settingsGearRowName: string): Locator {
  return settingsPanel.getByRole('navigation', { name: 'Settings' }).getByRole('button', { name: settingsGearRowName, exact: true })
}

// The panel pops in, and a page fades or slides in: sizes are read once nothing in it moves.
async function waitForSettingsGearPanelToSettle(settingsPanel: Locator) {
  await expect
    .poll(() => settingsPanel.evaluate((panelElement) => panelElement.getAnimations({ subtree: true }).filter((panelAnimation) => panelAnimation.playState === 'running').length))
    .toBe(0)
}

// The gear, or More › Settings where the top bar has folded the gear into More. Just after the window changes width the
// top bar may still be folding its buttons, so each try looks again.
async function openSettingsGearPanel(page: Page): Promise<Locator> {
  const settingsPanel = findSettingsGearPanel(page)
  const settingsGearButton = page.locator('header').getByRole('button', { name: 'Settings', exact: true })
  await expect(async () => {
    if (await settingsPanel.isVisible()) return
    if (await settingsGearButton.isVisible()) {
      await settingsGearButton.click({ timeout: 2_000 })
    } else {
      await page.locator('header').getByRole('button', { name: /^More/ }).click({ timeout: 2_000 })
      await page.getByRole('menu', { name: 'More' }).getByRole('menuitem', { name: 'Settings' }).click({ timeout: 2_000 })
    }
    await expect(settingsPanel).toBeVisible({ timeout: 2_000 })
  }).toPass({ timeout: 30_000 })
  await waitForSettingsGearPanelToSettle(settingsPanel)
  return settingsPanel
}

// Layout sizes (not the popping-in transform's), and how far the list and the page could scroll.
async function readSettingsGearPanel(settingsPanel: Locator): Promise<PapelizSettingsGearPanelReading> {
  return settingsPanel.evaluate((panelElement) => {
    const listHolderElement = panelElement.querySelector('nav[aria-label="Settings"]')!.parentElement!
    const pageScrollerElement = panelElement.querySelector('[data-papeliz-settings-gear-page-scroller]')
    return {
      panelWidth: (panelElement as HTMLElement).offsetWidth,
      panelHeight: (panelElement as HTMLElement).offsetHeight,
      isSideBySide: panelElement.querySelector('.papeliz-sliding-highlight') !== null,
      listOverflow: listHolderElement.scrollHeight - listHolderElement.clientHeight,
      pageScrollRange: pageScrollerElement === null ? null : pageScrollerElement.scrollHeight - pageScrollerElement.clientHeight,
    }
  })
}

// Each line in the list as "room above | the line | room below", in whole pixels.
async function readSettingsGearListLineGaps(settingsPanel: Locator): Promise<string[]> {
  return settingsPanel.getByRole('navigation', { name: 'Settings' }).evaluate((navElement) => {
    const rowRects = [...navElement.querySelectorAll('button')].map((rowElement) => rowElement.getBoundingClientRect())
    return [...navElement.querySelectorAll('[role="separator"]')].map((lineElement) => {
      const lineRect = lineElement.getBoundingClientRect()
      const rowAboveBottom = Math.max(...rowRects.filter((rowRect) => rowRect.bottom <= lineRect.top + 0.5).map((rowRect) => rowRect.bottom))
      const rowBelowTop = Math.min(...rowRects.filter((rowRect) => rowRect.top >= lineRect.bottom - 0.5).map((rowRect) => rowRect.top))
      return `${Math.round(lineRect.top - rowAboveBottom)}|${Math.round(lineRect.height)}|${Math.round(rowBelowTop - lineRect.bottom)}`
    })
  })
}

// Side by side: each page from its row, read once it has settled.
async function readEachSideBySidePage(settingsPanel: Locator, settingsGearRowNames: readonly string[]): Promise<Record<string, PapelizSettingsGearPanelReading>> {
  const readingsByRowName: Record<string, PapelizSettingsGearPanelReading> = {}
  for (const settingsGearRowName of settingsGearRowNames) {
    await findSettingsGearRow(settingsPanel, settingsGearRowName).click()
    await expect(findSettingsGearRow(settingsPanel, settingsGearRowName)).toHaveAttribute('aria-current', 'page')
    await waitForSettingsGearPanelToSettle(settingsPanel)
    readingsByRowName[settingsGearRowName] = await readSettingsGearPanel(settingsPanel)
  }
  return readingsByRowName
}

// Scrolls the open page to its end: how far it went, and whether the list's first row and the panel stayed put.
async function scrollSettingsGearPageToItsEnd(settingsPanel: Locator) {
  return settingsPanel.evaluate((panelElement) => {
    const pageScrollerElement = panelElement.querySelector<HTMLElement>('[data-papeliz-settings-gear-page-scroller]')!
    const firstListRowElement = panelElement.querySelector('nav[aria-label="Settings"] button')!
    const firstListRowTopBefore = firstListRowElement.getBoundingClientRect().top
    const panelHeightBefore = (panelElement as HTMLElement).offsetHeight
    pageScrollerElement.scrollTop = pageScrollerElement.scrollHeight
    return {
      pageScrollTop: pageScrollerElement.scrollTop,
      hasListStayed: firstListRowElement.getBoundingClientRect().top === firstListRowTopBefore,
      hasPanelKeptItsHeight: (panelElement as HTMLElement).offsetHeight === panelHeightBefore,
    }
  })
}

// The sample vault, with the dev server's stand-in Sync account signed in, so Sync shows its whole page (not the short
// note a build without Sync shows).
async function openSampleVault(page: Page) {
  await page.goto('/?papeliz-sync-fake-engine=on')
  await page.getByRole('button', { name: 'Try Sample' }).first().click()
  await expect(page.locator('.cm-content').first()).toContainText('Welcome to the sample vault.')
}

const webWorkspacePageRowNames = ['Account', 'Sync', 'Settings', 'Accessibility', 'AI Provider', 'Logs'] as const
const everyListLineWithItsRoom = ['6|1|6', '6|1|6', '6|1|6']

test('the web app’s panel is 314 px on every page, its list never scrolls, and each line has 6 px above and below', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await openSampleVault(page)
  const settingsPanel = await openSettingsGearPanel(page)
  expect(await readSettingsGearListLineGaps(settingsPanel)).toEqual(everyListLineWithItsRoom)
  const readingsByRowName = await readEachSideBySidePage(settingsPanel, webWorkspacePageRowNames)
  for (const settingsGearRowName of webWorkspacePageRowNames) {
    expect(readingsByRowName[settingsGearRowName], settingsGearRowName).toMatchObject({ panelWidth: 474, panelHeight: 314, isSideBySide: true, listOverflow: 0 })
  }

  // Accessibility and Sync are longer: they scroll inside the page's area, and the list doesn't move.
  for (const longerPageRowName of ['Accessibility', 'Sync']) {
    await findSettingsGearRow(settingsPanel, longerPageRowName).click()
    await waitForSettingsGearPanelToSettle(settingsPanel)
    expect((await readSettingsGearPanel(settingsPanel)).pageScrollRange, longerPageRowName).toBeGreaterThan(0)
    const scrolledToItsEnd = await scrollSettingsGearPageToItsEnd(settingsPanel)
    expect(scrolledToItsEnd.pageScrollTop, longerPageRowName).toBeGreaterThan(0)
    expect(scrolledToItsEnd, longerPageRowName).toMatchObject({ hasListStayed: true, hasPanelKeptItsHeight: true })
    expect((await readSettingsGearPanel(settingsPanel)).listOverflow).toBe(0)
  }
})

test('the web app’s start screen gear is 190 px on every page, with no line under its last row', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/')
  const settingsPanel = await openSettingsGearPanel(page)
  expect(await readSettingsGearListLineGaps(settingsPanel)).toEqual(['6|1|6', '6|1|6'])
  const startScreenPageRowNames = ['Account', 'Sync', 'Accessibility', 'Logs']
  const readingsByRowName = await readEachSideBySidePage(settingsPanel, startScreenPageRowNames)
  for (const settingsGearRowName of startScreenPageRowNames) {
    expect(readingsByRowName[settingsGearRowName], settingsGearRowName).toMatchObject({ panelHeight: 190, isSideBySide: true, listOverflow: 0 })
  }
})

test('the list and the page sit side by side from 490 px wide, and the list shows alone at 489 px, at the same height', async ({ page }) => {
  await page.setViewportSize({ width: 489, height: 800 })
  await openSampleVault(page)
  let settingsPanel = await openSettingsGearPanel(page)
  expect(await readSettingsGearPanel(settingsPanel)).toEqual({ panelWidth: 360, panelHeight: 314, isSideBySide: false, listOverflow: 0, pageScrollRange: null })
  await expect(findSettingsGearRow(settingsPanel, 'Sync').locator('.papeliz-settings-gear-row-chevron')).toBeVisible()
  // A page opens over the list at the list's height, and scrolls inside it.
  await findSettingsGearRow(settingsPanel, 'Sync').click()
  await expect(settingsPanel.getByRole('button', { name: 'Back' })).toBeFocused()
  await waitForSettingsGearPanelToSettle(settingsPanel)
  const syncOverTheList = await readSettingsGearPanel(settingsPanel)
  expect(syncOverTheList).toMatchObject({ panelWidth: 360, panelHeight: 314, isSideBySide: false, listOverflow: 0 })
  expect(syncOverTheList.pageScrollRange).toBeGreaterThan(0)
  await expect(settingsPanel.getByRole('navigation', { name: 'Settings' })).toBeHidden()
  await page.keyboard.press('Escape')
  await expect(settingsPanel).toBeHidden()

  await page.setViewportSize({ width: 490, height: 800 })
  settingsPanel = await openSettingsGearPanel(page)
  expect(await readSettingsGearPanel(settingsPanel)).toMatchObject({ panelWidth: 474, panelHeight: 314, isSideBySide: true, listOverflow: 0 })
  // Side by side it still fits the window: 8 px from each edge.
  expect(await settingsPanel.evaluate((panelElement) => Math.round(panelElement.getBoundingClientRect().left))).toBe(8)
})

test('with touch-sized rows the panel is 370 px: side by side on a tablet, and on a phone the list alone with each page over it', async ({ browser }) => {
  const tabletContext = await browser.newContext({ viewport: { width: 768, height: 1024 }, isMobile: true, hasTouch: true })
  const tabletPage = await tabletContext.newPage()
  await openSampleVault(tabletPage)
  const tabletSettingsPanel = await openSettingsGearPanel(tabletPage)
  expect(await readSettingsGearListLineGaps(tabletSettingsPanel)).toEqual(everyListLineWithItsRoom)
  const tabletReadingsByRowName = await readEachSideBySidePage(tabletSettingsPanel, webWorkspacePageRowNames)
  for (const settingsGearRowName of webWorkspacePageRowNames) {
    expect(tabletReadingsByRowName[settingsGearRowName], settingsGearRowName).toMatchObject({ panelHeight: 370, isSideBySide: true, listOverflow: 0 })
  }
  expect(tabletReadingsByRowName.Sync!.pageScrollRange).toBeGreaterThan(0)
  await tabletContext.close()

  const phoneContext = await browser.newContext({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true })
  const phonePage = await phoneContext.newPage()
  await openSampleVault(phonePage)
  const phoneSettingsPanel = await openSettingsGearPanel(phonePage)
  expect(await readSettingsGearPanel(phoneSettingsPanel)).toEqual({ panelWidth: 359, panelHeight: 370, isSideBySide: false, listOverflow: 0, pageScrollRange: null })
  expect(await readSettingsGearListLineGaps(phoneSettingsPanel)).toEqual(everyListLineWithItsRoom)
  for (const settingsGearRowName of webWorkspacePageRowNames) {
    await findSettingsGearRow(phoneSettingsPanel, settingsGearRowName).tap()
    const backButton = phoneSettingsPanel.getByRole('button', { name: 'Back' })
    await expect(backButton).toBeFocused()
    await waitForSettingsGearPanelToSettle(phoneSettingsPanel)
    const pageOverTheList = await readSettingsGearPanel(phoneSettingsPanel)
    expect(pageOverTheList, settingsGearRowName).toMatchObject({ panelHeight: 370, isSideBySide: false, listOverflow: 0 })
    if (settingsGearRowName === 'Sync') {
      expect(pageOverTheList.pageScrollRange).toBeGreaterThan(0)
      expect((await scrollSettingsGearPageToItsEnd(phoneSettingsPanel)).hasPanelKeptItsHeight).toBe(true)
    }
    await backButton.tap()
    await expect(findSettingsGearRow(phoneSettingsPanel, settingsGearRowName)).toBeFocused()
  }
  await phoneContext.close()
})

test('an End-to-end vault’s Lock Now sits at the end of Close Vault’s row: a square beside the page, half the row with the list alone', async ({ page }) => {
  test.setTimeout(120_000)
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/')
  const isBrowserStorageOn = await page.evaluate(() => navigator.storage.getDirectory().then(() => true, () => false))
  test.skip(!isBrowserStorageOn, 'This browser refuses its private storage (Playwright’s WebKit for Windows does), so it keeps no browser vaults.')
  await page.getByRole('region', { name: 'Start' }).getByRole('button', { name: /^New Vault/ }).click()
  const newVaultForm = page.getByRole('region', { name: 'New Vault' })
  await expect(newVaultForm.getByLabel('Vault Name')).toBeFocused()
  const browserStorageTile = newVaultForm.getByRole('radio', { name: /^Browser Storage/ })
  if ((await browserStorageTile.count()) > 0) await browserStorageTile.check()
  await newVaultForm.getByLabel('Vault Name').fill('Locked Notes')
  await newVaultForm.getByRole('radio', { name: /^End-to-end/ }).check()
  await newVaultForm.getByLabel('Vault passphrase').fill('maple river cloud lantern')
  await newVaultForm.getByLabel('Type it again').fill('maple river cloud lantern')
  await newVaultForm.getByRole('button', { name: 'Create Vault' }).click()
  await expect(page.locator('footer')).toContainText('End-to-end', { timeout: 20_000 })

  // Side by side: the lock alone, a square of the row's height on Close Vault's row, named Lock Now.
  let settingsPanel = await openSettingsGearPanel(page)
  const readFootRow = () =>
    settingsPanel.getByRole('navigation', { name: 'Settings' }).evaluate((navElement) => {
      const findFootRowRect = (footRowElement: Element | null) => {
        const footRowRect = footRowElement!.getBoundingClientRect()
        return { rowTop: Math.round(footRowRect.top), rowWidth: Math.round(footRowRect.width), rowHeight: Math.round(footRowRect.height) }
      }
      const closeVaultRowElement = [...navElement.querySelectorAll('button')].find((rowElement) => rowElement.textContent?.trim() === 'Close Vault') ?? null
      return { closeVaultRow: findFootRowRect(closeVaultRowElement), lockNowRow: findFootRowRect(navElement.querySelector('[data-papeliz-settings-gear-lock-now]')) }
    })
  const lockNowSquare = settingsPanel.getByRole('button', { name: 'Lock Now', exact: true })
  await expect(lockNowSquare).toHaveText('')
  await expect(lockNowSquare).toHaveAttribute('title', /^Save every note, close the vault/)
  const sideBySideFootRow = await readFootRow()
  expect(sideBySideFootRow.lockNowRow).toEqual({ rowTop: sideBySideFootRow.closeVaultRow.rowTop, rowWidth: 36, rowHeight: 36 })
  expect(await readSettingsGearPanel(settingsPanel)).toMatchObject({ panelHeight: 314, listOverflow: 0 })
  await page.keyboard.press('Escape')

  // The list alone: Close Vault and Lock Now share the row half and half, each with its name. The file list and the
  // Assistant are put away first, so the narrower window doesn't open them as drawers over the top bar.
  await page.locator('header').getByRole('button', { name: 'Hide the File List' }).click()
  const assistantPanelToggle = page.locator('header').getByRole('button', { name: 'AI Assistant', exact: true })
  if ((await assistantPanelToggle.getAttribute('aria-pressed')) === 'true') await assistantPanelToggle.click()
  await page.setViewportSize({ width: 480, height: 800 })
  settingsPanel = await openSettingsGearPanel(page)
  await expect(settingsPanel.getByRole('button', { name: 'Lock Now', exact: true })).toHaveText('Lock Now')
  const listAloneFootRow = await readFootRow()
  expect(listAloneFootRow.lockNowRow.rowTop).toBe(listAloneFootRow.closeVaultRow.rowTop)
  expect(Math.abs(listAloneFootRow.lockNowRow.rowWidth - listAloneFootRow.closeVaultRow.rowWidth)).toBeLessThanOrEqual(1)
  expect(await readSettingsGearPanel(settingsPanel)).toMatchObject({ panelHeight: 314, listOverflow: 0 })

  // It still locks the vault.
  await settingsPanel.getByRole('button', { name: 'Lock Now', exact: true }).click()
  await expect(page.getByRole('region', { name: 'Unlock Locked Notes' })).toBeVisible()
})

// Papeliz for Windows, a direct download: Updates after Logs, and New Window above Close Vault. The stand-in native side
// says it came from the Microsoft Store, so the test changes only that word once it has loaded.
async function makeThisADirectDownloadOfPapelizForWindows(page: Page) {
  await page.evaluate(async () => {
    const { usePapelizDesktopPlatformStore } = await import('/src/modules/desktop/papeliz-desktop-platform-store.ts')
    for (let waitedFrameCount = 0; usePapelizDesktopPlatformStore.getState().papelizDesktopPlatform === null && waitedFrameCount < 600; waitedFrameCount += 1) {
      await new Promise((frameShown) => requestAnimationFrame(frameShown))
    }
    const papelizDesktopPlatform = usePapelizDesktopPlatformStore.getState().papelizDesktopPlatform
    if (papelizDesktopPlatform === null) throw new Error('The desktop platform never loaded.')
    usePapelizDesktopPlatformStore.setState({ papelizDesktopPlatform: { ...papelizDesktopPlatform, desktopAppDistribution: 'direct-download' } })
  })
}

async function makeADesktopAppUpdateReady(page: Page, readyDesktopAppUpdateVersion: string) {
  await page.evaluate(async (desktopAppUpdateVersion) => {
    const { usePapelizDesktopAppUpdateStore } = await import('/src/modules/desktop/papeliz-desktop-app-update-store.ts')
    usePapelizDesktopAppUpdateStore.setState({ desktopAppUpdateCheckState: 'update-ready', readyDesktopAppUpdate: { desktopAppUpdateVersion, installDesktopAppUpdate: async () => undefined } })
  }, readyDesktopAppUpdateVersion)
}

const windowsWorkspacePageRowNames = [...webWorkspacePageRowNames, 'Updates'] as const

test('in Papeliz for Windows the panel is 390 px on every page and 276 px on the start screen, and Update to … takes the Updates row’s place', { tag: '@papeliz-desktop-app' }, async ({ page }, testInfo) => {
  test.skip(!isPapelizDesktopBrowserTestProject(testInfo.project.name), 'The desktop build only.')
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/?papeliz-sync-fake-engine=on')
  await makeThisADirectDownloadOfPapelizForWindows(page)

  // The start screen: Account | Sync | Accessibility, Logs, Updates | New Window.
  let settingsPanel = await openSettingsGearPanel(page)
  await expect(findSettingsGearRow(settingsPanel, 'New Window')).toBeVisible()
  expect(await readSettingsGearListLineGaps(settingsPanel)).toEqual(everyListLineWithItsRoom)
  const startScreenPageRowNames = ['Account', 'Sync', 'Accessibility', 'Logs', 'Updates']
  const startScreenReadingsByRowName = await readEachSideBySidePage(settingsPanel, startScreenPageRowNames)
  for (const settingsGearRowName of startScreenPageRowNames) {
    expect(startScreenReadingsByRowName[settingsGearRowName], settingsGearRowName).toMatchObject({ panelHeight: 276, isSideBySide: true, listOverflow: 0 })
  }
  await page.keyboard.press('Escape')

  // The workspace: 390 px, whichever page.
  await page.getByRole('button', { name: 'Try Sample' }).first().click()
  await expect(page.locator('.cm-content').first()).toContainText('Welcome to the sample vault.')
  settingsPanel = await openSettingsGearPanel(page)
  expect(await readSettingsGearListLineGaps(settingsPanel)).toEqual(everyListLineWithItsRoom)
  const workspaceReadingsByRowName = await readEachSideBySidePage(settingsPanel, windowsWorkspacePageRowNames)
  for (const settingsGearRowName of windowsWorkspacePageRowNames) {
    expect(workspaceReadingsByRowName[settingsGearRowName], settingsGearRowName).toMatchObject({ panelWidth: 474, panelHeight: 390, isSideBySide: true, listOverflow: 0 })
  }
  for (const longerPageRowName of ['Accessibility', 'Sync']) {
    await findSettingsGearRow(settingsPanel, longerPageRowName).click()
    await waitForSettingsGearPanelToSettle(settingsPanel)
    const scrolledToItsEnd = await scrollSettingsGearPageToItsEnd(settingsPanel)
    expect(scrolledToItsEnd.pageScrollTop, longerPageRowName).toBeGreaterThan(0)
    expect(scrolledToItsEnd, longerPageRowName).toMatchObject({ hasListStayed: true, hasPanelKeptItsHeight: true })
  }
  await page.keyboard.press('Escape')

  // An update ready: the Updates row says so, with the gear's amber dot, and no row is added.
  await makeADesktopAppUpdateReady(page, '1.0.0')
  settingsPanel = await openSettingsGearPanel(page)
  const updateReadyRow = findSettingsGearRow(settingsPanel, 'Update to 1.0.0')
  await expect(updateReadyRow).toBeVisible()
  await expect(updateReadyRow.locator('[data-papeliz-settings-gear-update-dot]')).toHaveCSS('background-color', 'rgb(255, 176, 32)')
  await expect(findSettingsGearRow(settingsPanel, 'Updates')).toHaveCount(0)
  expect(await readSettingsGearPanel(settingsPanel)).toMatchObject({ panelHeight: 390, listOverflow: 0 })
  expect(await readSettingsGearListLineGaps(settingsPanel)).toEqual(everyListLineWithItsRoom)
  // It opens the Updates page, where Restart to Update installs it.
  await updateReadyRow.click()
  await expect(updateReadyRow).toHaveAttribute('aria-current', 'page')
  await expect(settingsPanel.getByRole('button', { name: 'Restart to Update' })).toBeVisible()
  expect(await readSettingsGearPanel(settingsPanel)).toMatchObject({ panelHeight: 390, listOverflow: 0 })
})

test('in Papeliz for Windows a 560 px window keeps the list and the page side by side, and a 480 px one shows the list alone, all at 390 px', { tag: '@papeliz-desktop-app' }, async ({ page }, testInfo) => {
  test.skip(!isPapelizDesktopBrowserTestProject(testInfo.project.name), 'The desktop build only.')
  await page.setViewportSize({ width: 560, height: 800 })
  await page.goto('/?papeliz-sync-fake-engine=on')
  await makeThisADirectDownloadOfPapelizForWindows(page)
  await page.getByRole('button', { name: 'Try Sample' }).first().click()
  await expect(page.locator('.cm-content').first()).toContainText('Welcome to the sample vault.')
  let settingsPanel = await openSettingsGearPanel(page)
  expect(await readSettingsGearPanel(settingsPanel)).toMatchObject({ panelWidth: 474, panelHeight: 390, isSideBySide: true, listOverflow: 0 })
  await page.keyboard.press('Escape')

  await page.setViewportSize({ width: 480, height: 800 })
  settingsPanel = await openSettingsGearPanel(page)
  expect(await readSettingsGearPanel(settingsPanel)).toEqual({ panelWidth: 360, panelHeight: 390, isSideBySide: false, listOverflow: 0, pageScrollRange: null })
  await findSettingsGearRow(settingsPanel, 'Sync').click()
  await waitForSettingsGearPanelToSettle(settingsPanel)
  const syncOverTheList = await readSettingsGearPanel(settingsPanel)
  expect(syncOverTheList).toMatchObject({ panelHeight: 390, listOverflow: 0 })
  expect(syncOverTheList.pageScrollRange).toBeGreaterThan(0)
})

// Saved providers, written as Add Provider saves them, at made-up addresses with a made-up key. Nothing leaves this
// computer: every request off it is refused.
async function saveTestProviders(page: Page, savedTestProviderCount: number) {
  await page.route('**/*', (route) => {
    const requestUrl = new URL(route.request().url())
    return requestUrl.hostname === '127.0.0.1' || requestUrl.hostname === 'localhost' ? route.continue() : route.abort('blockedbyclient')
  })
  await page.evaluate(async (providerCount) => {
    const { papelizAssistantProviderPresets } = await import('/src/modules/assistant/papeliz-assistant-provider-presets.ts')
    const { usePapelizAssistantProviderSettingsStore } = await import('/src/modules/assistant/papeliz-assistant-provider-settings-store.ts')
    // Saved once the saved ones have loaded, so the load never puts back an empty list over them.
    if (usePapelizAssistantProviderSettingsStore.getState().providerSettingsLoadState === 'not-loaded') await usePapelizAssistantProviderSettingsStore.getState().loadAssistantProviderSettings()
    for (let waitedFrameCount = 0; usePapelizAssistantProviderSettingsStore.getState().providerSettingsLoadState !== 'loaded' && waitedFrameCount < 600; waitedFrameCount += 1) {
      await new Promise((frameShown) => requestAnimationFrame(frameShown))
    }
    const testProviderSettingsList = papelizAssistantProviderPresets.slice(0, providerCount).map((providerPreset, providerIndex) => ({
      papelizAssistantProviderId: providerPreset.papelizAssistantProviderId,
      papelizAssistantProviderKind: 'api-key' as const,
      providerBaseUrl: `https://papeliz-test-provider-${providerIndex}.invalid/v1`,
      providerApiKey: 'papeliz-test-key-not-a-real-key',
      enabledProviderModelNames: ['papeliz-test-chat-model'],
    }))
    await usePapelizAssistantProviderSettingsStore.getState().saveAssistantProviderSettings(testProviderSettingsList)
  }, savedTestProviderCount)
}

// AI Provider with providers saved: the page scrolls inside its area, and the panel keeps its height.
async function readAiProviderPageWithSavedProviders(settingsPanel: Locator) {
  await findSettingsGearRow(settingsPanel, 'AI Provider').click()
  await expect(settingsPanel.getByRole('heading', { name: 'Saved Providers' })).toBeVisible()
  await waitForSettingsGearPanelToSettle(settingsPanel)
  return settingsPanel.evaluate((panelElement) => {
    const savedProvidersBoxElement = panelElement.querySelector<HTMLElement>('ul[aria-labelledby]')!
    const pageScrollerElement = panelElement.querySelector<HTMLElement>('[data-papeliz-settings-gear-page-scroller]')!
    const savedProviderRowCount = savedProvidersBoxElement.querySelectorAll('li').length
    return {
      panelHeight: (panelElement as HTMLElement).offsetHeight,
      savedProviderRowCount,
      savedProvidersBoxHeight: savedProvidersBoxElement.offsetHeight,
      pageScrollRange: pageScrollerElement.scrollHeight - pageScrollerElement.clientHeight,
    }
  })
}

test('AI Provider with saved providers keeps the web app’s 314 px panel and scrolls inside it', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await openSampleVault(page)
  await saveTestProviders(page, 3)
  const settingsPanel = await openSettingsGearPanel(page)
  const aiProviderPage = await readAiProviderPageWithSavedProviders(settingsPanel)
  console.log(`web AI Provider with 3 saved providers: ${JSON.stringify(aiProviderPage)}`)
  expect(aiProviderPage).toMatchObject({ panelHeight: 314, savedProviderRowCount: 3 })
  expect((await readSettingsGearPanel(settingsPanel)).listOverflow).toBe(0)
  await expect(settingsPanel.getByRole('region', { name: 'Models for Transcribe and Draw' })).toBeAttached()
})

test('in Papeliz for Windows AI Provider with saved providers keeps the 390 px panel and scrolls inside it', { tag: '@papeliz-desktop-app' }, async ({ page }, testInfo) => {
  test.skip(!isPapelizDesktopBrowserTestProject(testInfo.project.name), 'The desktop build only.')
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/')
  await makeThisADirectDownloadOfPapelizForWindows(page)
  await page.getByRole('button', { name: 'Try Sample' }).first().click()
  await expect(page.locator('.cm-content').first()).toContainText('Welcome to the sample vault.')
  await saveTestProviders(page, 3)
  const settingsPanel = await openSettingsGearPanel(page)
  const aiProviderPage = await readAiProviderPageWithSavedProviders(settingsPanel)
  console.log(`Windows AI Provider with 3 saved providers: ${JSON.stringify(aiProviderPage)}`)
  expect(aiProviderPage).toMatchObject({ panelHeight: 390, savedProviderRowCount: 3 })
  expect((await readSettingsGearPanel(settingsPanel)).listOverflow).toBe(0)
})
