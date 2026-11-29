import { expect, test, type Page } from '@playwright/test'

// The start card's blue panel: Recent Vaults, New Vault, Open Vault and Open File; a little space and a line; then
// Synced Vaults, where the build has Sync, and Templates last; then the licence under its own line. Development builds
// show Synced Vaults with Sync's stand-in engine on (`?papeliz-sync-fake-engine=on`), and while the previewer holds
// the Synced Vaults page in one of its states, lit beside it.

const startPanel = (page: Page) => page.getByRole('region', { name: 'Start' })

// The card grows into place as the page opens; it's measured once it has settled.
async function waitForStartCardToSettle(page: Page) {
  await startPanel(page).evaluate((startPanelElement) =>
    Promise.all(
      (startPanelElement.closest('.papeliz-welcome-enter') ?? startPanelElement).getAnimations({ subtree: true }).map((runningAnimation) => runningAnimation.finished),
    ),
  )
}

async function readBox(page: Page, startActionTitle: string) {
  const startActionBox = await startPanel(page).getByRole('button', { name: new RegExp(`^${startActionTitle}`) }).boundingBox()
  if (startActionBox === null) throw new Error(`${startActionTitle} isn’t on screen.`)
  return startActionBox
}

// The line that opens the panel's foot: the bordered box holding Templates.
async function readFootLineTop(page: Page) {
  const footGroupBox = await startPanel(page)
    .locator('div.border-t')
    .filter({ has: page.getByRole('button', { name: /^Templates/ }) })
    .boundingBox()
  if (footGroupBox === null) throw new Error('The foot’s line isn’t on screen.')
  return footGroupBox.y
}

for (const [viewportName, viewportSize] of [
  ['a wide window', { width: 1280, height: 800 }],
  ['a phone', { width: 390, height: 844 }],
] as const) {
  test(`with Sync, Synced Vaults then Templates sit under a line below Open File, in ${viewportName}`, async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'msedge', 'Checked in Edge.')
    await page.setViewportSize(viewportSize)
    await page.goto('/?papeliz-sync-fake-engine=on')
    await expect(startPanel(page).getByRole('button', { name: /^Synced Vaults/ })).toBeVisible()
    await waitForStartCardToSettle(page)
    const openFileBox = await readBox(page, 'Open File')
    const footLineTop = await readFootLineTop(page)
    const syncedVaultsBox = await readBox(page, 'Synced Vaults')
    const templatesBox = await readBox(page, 'Templates')
    const licenceBox = await startPanel(page).getByRole('link', { name: 'Open Source (MIT License)' }).boundingBox()
    // A little space, then the line, then the two actions, Templates last, then the licence.
    expect(footLineTop - (openFileBox.y + openFileBox.height)).toBeGreaterThanOrEqual(14)
    expect(syncedVaultsBox.y).toBeGreaterThan(footLineTop)
    expect(templatesBox.y).toBeGreaterThan(syncedVaultsBox.y + syncedVaultsBox.height)
    expect(licenceBox!.y).toBeGreaterThan(templatesBox.y + templatesBox.height)
  })

  test(`without Sync, Templates alone sits under the line, in ${viewportName}`, async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'msedge', 'Checked in Edge.')
    await page.setViewportSize(viewportSize)
    await page.goto('/?papeliz-sync-fake-engine=off')
    await expect(startPanel(page).getByRole('button', { name: /^Templates/ })).toBeVisible()
    await expect(startPanel(page).getByRole('button', { name: /^Synced Vaults/ })).toHaveCount(0)
    await waitForStartCardToSettle(page)
    const openFileBox = await readBox(page, 'Open File')
    const footLineTop = await readFootLineTop(page)
    const templatesBox = await readBox(page, 'Templates')
    expect(footLineTop - (openFileBox.y + openFileBox.height)).toBeGreaterThanOrEqual(14)
    expect(templatesBox.y).toBeGreaterThan(footLineTop)
  })
}

const findPreviewStatesButton = (page: Page) => page.getByRole('button', { name: 'Preview States', exact: true })

// Live, or a state by its section and, where the section has several groups, its group. With no section named, a
// state in the held state's group, where the menu opens.
async function pickPreviewerState(page: Page, previewerStateLabel: string, previewerSectionName?: string, previewerGroupName?: string) {
  await findPreviewStatesButton(page).click()
  const previewStatesMenu = page.getByRole('menu', { name: 'Preview States' })
  await expect(previewStatesMenu).toBeVisible()
  const backMenuItem = previewStatesMenu.getByRole('menuitem', { name: 'Back', exact: true })
  if (previewerSectionName !== undefined || previewerStateLabel === 'Live') while (await backMenuItem.isVisible()) await backMenuItem.click()
  if (previewerSectionName !== undefined) await previewStatesMenu.getByRole('menuitem', { name: new RegExp(`^${previewerSectionName} \\d`) }).click()
  if (previewerGroupName !== undefined) await previewStatesMenu.getByRole('menuitem', { name: new RegExp(`^${previewerGroupName} \\d`) }).click()
  await previewStatesMenu.getByRole('menuitemradio', { name: previewerStateLabel, exact: true }).click()
}

test('without Sync, the previewer’s Synced Vaults states show the Synced Vaults row, lit, and Live takes it away', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'msedge', 'Checked in Edge.')
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/?papeliz-sync-fake-engine=off')
  const syncedVaultsRow = startPanel(page).getByRole('button', { name: /^Synced Vaults/ })
  await expect(startPanel(page).getByRole('button', { name: /^Templates/ })).toBeVisible()
  await expect(syncedVaultsRow).toHaveCount(0)

  for (const [previewerStateLabel, previewerGroupName] of [
    ['Signed Out', 'Signing In'],
    ['Signed In with a Plan', 'Account'],
    ['Several to Download', 'Vault List'],
  ] as const) {
    await pickPreviewerState(page, previewerStateLabel, 'Synced Vaults', previewerGroupName)
    await expect(page.getByRole('heading', { name: 'Synced Vaults' })).toBeVisible()
    await expect(syncedVaultsRow).toBeVisible()
    await expect(syncedVaultsRow).toHaveAttribute('aria-current', 'true')
  }

  await pickPreviewerState(page, 'Live')
  await expect(syncedVaultsRow).toHaveCount(0)
})

test('the previewer’s Stand-in Sync starts Sync’s stand-in engine for the whole app, ticks the one running, and Off stops it', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'msedge', 'Checked in Edge.')
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/?papeliz-sync-fake-engine=off')
  const syncedVaultsRow = startPanel(page).getByRole('button', { name: /^Synced Vaults/ })
  await expect(startPanel(page).getByRole('button', { name: /^Templates/ })).toBeVisible()
  await expect(syncedVaultsRow).toHaveCount(0)

  // Picking a scenario loads the page again with it, as the address would, and drops the address's own.
  await pickPreviewerState(page, 'On', 'Stand-in Sync')
  await expect(syncedVaultsRow).toBeVisible()
  expect(page.url()).not.toContain('papeliz-sync-fake-engine')
  // A switch, not a held state: the previewer stays on Live.
  await expect(findPreviewStatesButton(page)).toHaveAttribute('data-papeliz-top-bar-previewer-held-group', 'live')

  await findPreviewStatesButton(page).click()
  const previewStatesMenu = page.getByRole('menu', { name: 'Preview States' })
  await previewStatesMenu.getByRole('menuitem', { name: /^Stand-in Sync/ }).click()
  await expect(previewStatesMenu.getByRole('menuitemradio', { name: 'On', exact: true })).toHaveAttribute('aria-checked', 'true')
  await expect(previewStatesMenu.getByRole('menuitemradio', { name: 'Off', exact: true })).toHaveAttribute('aria-checked', 'false')
  await expect(previewStatesMenu.getByRole('menuitemradio', { name: 'Paused on This Device', exact: true })).toBeVisible()
  await previewStatesMenu.getByRole('menuitemradio', { name: 'Off', exact: true }).click()
  await expect(syncedVaultsRow).toHaveCount(0)
  await expect(startPanel(page).getByRole('button', { name: /^Templates/ })).toBeVisible()
})
