import { expect, test, type Locator, type Page } from '@playwright/test'

// The previewer's one button (development builds only): a dark eye first in the top bar's right-hand group,
// then a thin line, in a vault and on the start screen. Its menu lists the screen's groups first, each with how
// many states it holds; a group opens its states in the menu's place, with Back. One state is held at a time, a
// dot on the eye and on the group's row says which, the menu opens on that group, and Live puts every previewer
// back. Neither old eye (the start screen's floating one, the file list's) is left. In a vault's bar the eye is the first
// thing given up when the bar is short of room, so the bar gives way as it would without it.

const findPreviewStatesButton = (page: Page) => page.getByRole('button', { name: 'Preview States', exact: true })
const findPreviewStatesMenu = (page: Page) => page.getByRole('menu', { name: 'Preview States' })

async function openTheSampleVault(page: Page) {
  await page.goto('/')
  await page.getByRole('button', { name: 'Try Sample' }).first().click()
  await page.locator('.cm-content').first().waitFor()
}

async function openThePreviewStatesMenu(page: Page): Promise<Locator> {
  const previewStatesMenu = findPreviewStatesMenu(page)
  await expect(async () => {
    if (!(await previewStatesMenu.isVisible())) await findPreviewStatesButton(page).click({ timeout: 2_000 })
    await expect(previewStatesMenu).toBeVisible({ timeout: 2_000 })
  }).toPass({ timeout: 20_000 })
  return previewStatesMenu
}

// The menu's rows as they read: a heading line, or a row's name with its count and whether it is marked.
function readPreviewStatesMenuRows(previewStatesMenu: Locator) {
  return previewStatesMenu.evaluate((menuElement) =>
    [...menuElement.children].map((menuRowElement) => {
      if (menuRowElement.getAttribute('role') === 'presentation') return `# ${menuRowElement.textContent}`
      const rowSpans = [...menuRowElement.querySelectorAll(':scope > span')]
      const rowName = rowSpans[0]?.textContent ?? ''
      const rowCount = rowSpans.find((rowSpan) => /^\d+$/.test(rowSpan.textContent ?? ''))?.textContent
      const isRowMarked = menuRowElement.querySelector('[data-papeliz-popover-menu-item-mark]') !== null
      const isRowChecked = menuRowElement.getAttribute('aria-checked') === 'true'
      return `${rowName}${rowCount === undefined ? '' : ` ${rowCount}`}${isRowMarked ? ' •' : ''}${isRowChecked ? ' ✓' : ''}`
    }),
  )
}

const readPreviewStatesMenuScroll = (previewStatesMenu: Locator) =>
  previewStatesMenu.evaluate((menuElement) => ({ menuScrollRange: menuElement.scrollHeight - menuElement.clientHeight, menuHeight: menuElement.offsetHeight }))

// Opens each group in turn: its heading over its states, as many as its row counted, no scroll, and Back to the
// first level.
async function openEveryGroupAndComeBack(previewStatesMenu: Locator, groupRowsByHeading: ReadonlyArray<[string, string, number]>) {
  for (const [groupHeading, groupName, groupStateCount] of groupRowsByHeading) {
    await previewStatesMenu.getByRole('menuitem', { name: new RegExp(`^${groupName}`) }).click()
    await expect(previewStatesMenu.getByRole('menuitem', { name: 'Back', exact: true })).toBeFocused()
    const groupRows = await readPreviewStatesMenuRows(previewStatesMenu)
    expect(groupRows[0], groupHeading).toBe('Back')
    expect(groupRows[1], groupHeading).toBe(`# ${groupHeading}`)
    expect(groupRows.length - 2, groupHeading).toBe(groupStateCount)
    expect((await readPreviewStatesMenuScroll(previewStatesMenu)).menuScrollRange, groupHeading).toBe(0)
    await previewStatesMenu.getByRole('menuitem', { name: 'Back', exact: true }).click()
    await expect(previewStatesMenu.getByRole('menuitemradio', { name: 'Live' })).toBeFocused()
  }
}

test('in a vault the eye is first in the top bar’s right-hand group, and its menu lists the vault’s groups, then the start screen’s', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await openTheSampleVault(page)
  // First in the right-hand group, then the line, then AI Assistant; the file list's old eye is gone.
  const rightHandGroupOrder = await page.locator('header [data-papeliz-topbar-side]').last().evaluate((topbarSideElement) =>
    [...topbarSideElement.querySelectorAll('button, [data-papeliz-top-bar-previewer-line]')]
      .filter((topbarElement) => topbarElement.getClientRects().length > 0)
      .slice(0, 3)
      .map((topbarElement) => topbarElement.getAttribute('aria-label') ?? (topbarElement.hasAttribute('data-papeliz-top-bar-previewer-line') ? 'line' : topbarElement.textContent)),
  )
  expect(rightHandGroupOrder).toEqual(['Preview States', 'line', 'AI Assistant'])
  expect(await findPreviewStatesButton(page).evaluate((buttonElement) => [buttonElement.offsetWidth, buttonElement.offsetHeight])).toEqual([32, 32])
  await expect(page.getByRole('button', { name: 'Preview app states' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Preview start screen states' })).toHaveCount(0)

  const previewStatesMenu = await openThePreviewStatesMenu(page)
  expect(await readPreviewStatesMenuRows(previewStatesMenu)).toEqual([
    'Live ✓',
    '# Vault',
    'Notes 11',
    'File List 3',
    'Assistant 6',
    'Toasts 3',
    'Window 2',
    '# Start Screen',
    'Folders 5',
    'Recent Vaults 6',
    'Hidden Vaults 7',
  ])
  expect((await readPreviewStatesMenuScroll(previewStatesMenu)).menuScrollRange).toBe(0)
  // Its right edge under the eye's, once it has popped in.
  await expect
    .poll(() => previewStatesMenu.evaluate((menuElement) => menuElement.getAnimations().filter((menuAnimation) => menuAnimation.playState === 'running').length))
    .toBe(0)
  const [menuRight, eyeRight] = await Promise.all([
    previewStatesMenu.evaluate((menuElement) => menuElement.getBoundingClientRect().right),
    findPreviewStatesButton(page).evaluate((buttonElement) => buttonElement.getBoundingClientRect().right),
  ])
  expect(Math.abs(menuRight - eyeRight)).toBeLessThanOrEqual(1)

  await openEveryGroupAndComeBack(previewStatesMenu, [
    ['Vault · Notes', 'Notes', 11],
    ['Vault · File List', 'File List', 3],
    ['Vault · Assistant', 'Assistant', 6],
    ['Vault · Toasts', 'Toasts', 3],
    ['Vault · Window', 'Window', 2],
    ['Start · Folders', 'Folders', 5],
    ['Start · Recent Vaults', 'Recent Vaults', 6],
    ['Start · Hidden Vaults', 'Hidden Vaults', 7],
  ])
})

test('a vault state held: the dot on the eye and on its group, the menu reopens on that group, and Live puts it back', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await openTheSampleVault(page)
  let previewStatesMenu = await openThePreviewStatesMenu(page)
  await previewStatesMenu.getByRole('menuitem', { name: /^Notes/ }).click()
  await previewStatesMenu.getByRole('menuitemradio', { name: 'Unsaved Changes' }).click()
  await expect(previewStatesMenu).toHaveCount(0)
  await expect(page.locator('footer')).toContainText('Unsaved changes')
  const previewStatesButton = findPreviewStatesButton(page)
  await expect(previewStatesButton).toHaveAttribute('data-papeliz-top-bar-previewer-held-group', 'Vault · Notes')
  await expect(previewStatesButton.locator('span')).toHaveCount(1)

  // It reopens on Notes, Unsaved Changes checked; Back shows the dot on Notes' row.
  previewStatesMenu = await openThePreviewStatesMenu(page)
  const heldGroupRows = await readPreviewStatesMenuRows(previewStatesMenu)
  expect(heldGroupRows.slice(0, 2)).toEqual(['Back', '# Vault · Notes'])
  expect(heldGroupRows).toContain('Unsaved Changes ✓')
  await previewStatesMenu.getByRole('menuitem', { name: 'Back', exact: true }).click()
  expect(await readPreviewStatesMenuRows(previewStatesMenu)).toEqual(expect.arrayContaining(['Live', 'Notes 11 •', 'Toasts 3']))

  // Live closes the made-up vault, as the eye's Live always has: the start screen's eye holds nothing.
  await previewStatesMenu.getByRole('menuitemradio', { name: 'Live' }).click()
  await expect(page.getByRole('region', { name: 'Start' })).toBeVisible()
  await expect(previewStatesButton).toHaveAttribute('data-papeliz-top-bar-previewer-held-group', 'live')
  await expect(previewStatesButton.locator('span')).toHaveCount(0)
  previewStatesMenu = await openThePreviewStatesMenu(page)
  expect((await readPreviewStatesMenuRows(previewStatesMenu))[0]).toBe('Live ✓')
})

test('the start screen: the eye just before Settings, its pages’ groups, and one state held from each previewer', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/')
  await expect(page.getByRole('region', { name: 'Start' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Preview start screen states' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Preview app states' })).toHaveCount(0)
  // The eye, the line, then Settings.
  const startScreenBarOrder = await findPreviewStatesButton(page).evaluate((buttonElement) => {
    const lineElement = buttonElement.nextElementSibling
    // The eye and its line share one wrapper (`display: contents`); Settings comes after it.
    const afterPreviewerElement = buttonElement.closest('[data-papeliz-top-bar-previewer]')?.nextElementSibling
    return [buttonElement.getAttribute('aria-label'), lineElement?.hasAttribute('data-papeliz-top-bar-previewer-line') ? 'line' : null, afterPreviewerElement?.getAttribute('aria-label')]
  })
  expect(startScreenBarOrder).toEqual(['Preview States', 'line', 'Settings'])

  let previewStatesMenu = await openThePreviewStatesMenu(page)
  expect(await readPreviewStatesMenuRows(previewStatesMenu)).toEqual([
    'Live ✓',
    '# Start Screen',
    'Folders 5',
    'Recent Vaults 6',
    'Hidden Vaults 7',
    '# Templates',
    'Gallery 6',
    'A Template 6',
    'Use Template 7',
    'Submit 5',
    '# Synced Vaults',
    'Signing In 7',
    'Account 4',
    'Vault List 8',
    '# Settings',
    'Sync 3',
  ])
  expect((await readPreviewStatesMenuScroll(previewStatesMenu)).menuScrollRange).toBe(0)
  await openEveryGroupAndComeBack(previewStatesMenu, [
    ['Start · Folders', 'Folders', 5],
    ['Start · Recent Vaults', 'Recent Vaults', 6],
    ['Start · Hidden Vaults', 'Hidden Vaults', 7],
    ['Templates · Gallery', 'Gallery', 6],
    ['Templates · A Template', 'A Template', 6],
    ['Templates · Use Template', 'Use Template', 7],
    ['Templates · Submit', 'Submit', 5],
    ['Synced Vaults · Signing In', 'Signing In', 7],
    ['Synced Vaults · Account', 'Account', 4],
    ['Synced Vaults · Vault List', 'Vault List', 8],
    ['Sync · Signing In', 'Sync', 3],
  ])

  // One state from each previewer, each putting the one before back to live.
  const pickPreviewState = async (groupName: string, stateLabel: string) => {
    previewStatesMenu = await openThePreviewStatesMenu(page)
    if (await previewStatesMenu.getByRole('menuitem', { name: 'Back', exact: true }).isVisible()) await previewStatesMenu.getByRole('menuitem', { name: 'Back', exact: true }).click()
    await previewStatesMenu.getByRole('menuitem', { name: new RegExp(`^${groupName}`) }).click()
    await previewStatesMenu.getByRole('menuitemradio', { name: stateLabel, exact: true }).click()
    await expect(previewStatesMenu).toHaveCount(0)
  }
  const previewStatesButton = findPreviewStatesButton(page)

  await pickPreviewState('Recent Vaults', 'A Few Vaults')
  await expect(previewStatesButton).toHaveAttribute('data-papeliz-top-bar-previewer-held-group', 'Start · Recent Vaults')

  await pickPreviewState('Gallery', 'Featured')
  await expect(previewStatesButton).toHaveAttribute('data-papeliz-top-bar-previewer-held-group', 'Templates · Gallery')

  await pickPreviewState('Account', 'Signed In with a Plan')
  await expect(previewStatesButton).toHaveAttribute('data-papeliz-top-bar-previewer-held-group', 'Synced Vaults · Account')
  await expect(page.getByRole('heading', { name: 'Synced Vaults' })).toBeVisible()

  await pickPreviewState('Sync', 'Free Syncs 2 Devices')
  await expect(previewStatesButton).toHaveAttribute('data-papeliz-top-bar-previewer-held-group', 'Sync · Signing In')
  await expect(page.getByRole('dialog', { name: 'Settings' }).locator('[data-papeliz-sync-device-limit-step]')).toBeVisible()
  await page.keyboard.press('Escape')

  // The menu opens on the held group, its row marked once Back is pressed.
  previewStatesMenu = await openThePreviewStatesMenu(page)
  expect((await readPreviewStatesMenuRows(previewStatesMenu)).slice(0, 2)).toEqual(['Back', '# Sync · Signing In'])
  await previewStatesMenu.getByRole('menuitem', { name: 'Back', exact: true }).click()
  expect(await readPreviewStatesMenuRows(previewStatesMenu)).toContain('Sync 3 •')

  // Live puts all four back.
  await previewStatesMenu.getByRole('menuitemradio', { name: 'Live' }).click()
  await expect(previewStatesButton).toHaveAttribute('data-papeliz-top-bar-previewer-held-group', 'live')
  await expect(previewStatesButton.locator('span')).toHaveCount(0)
})

test('on a 375 px phone a vault’s bar gives the eye up first and keeps the rest as before; on the start screen the eye stays and its menus fit', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 })
  await openTheSampleVault(page)
  // Short of room, the bar gives up the eye before anything of its own: Export and Settings stay, with no More.
  const vaultTopbar = page.locator('header.group\\/papeliz-topbar')
  await expect(vaultTopbar).toHaveAttribute('data-papeliz-topbar-previewer-hidden', '')
  await expect(findPreviewStatesButton(page)).toBeHidden()
  await expect(vaultTopbar.getByRole('button', { name: 'Export', exact: true })).toBeVisible()
  await expect(vaultTopbar.getByRole('button', { name: 'More', exact: true })).toBeHidden()
  expect(await vaultTopbar.evaluate((topbarElement) => topbarElement.scrollWidth <= topbarElement.clientWidth + 0.5)).toBe(true)

  // The start screen's bar has room: the eye stays before Settings, and its menus fit the phone with no scroll.
  await page.goto('/')
  await expect(findPreviewStatesButton(page)).toBeVisible()
  const previewStatesMenu = await openThePreviewStatesMenu(page)
  const readMenuFit = () =>
    previewStatesMenu.evaluate((menuElement) => {
      const menuBox = menuElement.getBoundingClientRect()
      return { isInsideTheWindow: menuBox.left >= 0 && menuBox.right <= window.innerWidth, menuScrollRange: menuElement.scrollHeight - menuElement.clientHeight }
    })
  expect(await readMenuFit()).toEqual({ isInsideTheWindow: true, menuScrollRange: 0 })
  await previewStatesMenu.getByRole('menuitem', { name: /^Vault List/ }).click()
  expect(await readMenuFit()).toEqual({ isInsideTheWindow: true, menuScrollRange: 0 })
})
