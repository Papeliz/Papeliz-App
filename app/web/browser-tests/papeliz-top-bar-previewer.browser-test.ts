import { expect, test, type Locator, type Page } from '@playwright/test'

// The previewer's one button (development builds only): a dark eye first in the top bar's right-hand group,
// then a thin line, in a vault and on the start screen. Its menu lists Live and the sections, the same on the start
// screen and in a vault, each with how many states it holds; a section opens its groups in the menu's place, with
// Back, and a group its states, while a section with one group opens its states straight away. One state is held at a
// time, a dot on the eye and on its section's and group's rows says which, the menu opens on that group, and Live puts
// every previewer back. Neither old eye (the start screen's floating one, the file list's) is left. In a vault's bar
// the eye is the first thing given up when the bar is short of room, so the bar gives way as it would without it.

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

// The menu's first level in the web app, on the start screen and in a vault alike: Live, then each section and how many
// states it holds.
const previewStatesSectionRows = [
  'Live ✓',
  'Start Screen 72',
  'Workspace 79',
  'Notices 42',
  'Encryption 27',
  'AI Assistant 106',
  'Settings 29',
  'Exports 26',
  'Templates 40',
  'Synced Vaults 33',
  'Sync Pages 46',
  'Sync in a Vault 59',
  'Stand-in Sync 21',
  'Updates 2',
]

// Each section's groups, by heading, name and state count. A section with one group opens its states straight away.
const previewStatesSectionGroups: ReadonlyArray<[string, ReadonlyArray<[string, string, number]>]> = [
  [
    'Start Screen',
    [
      ['Start · Folders', 'Folders', 12],
      ['Start · Recent Vaults', 'Recent Vaults', 19],
      ['Start · Hidden Vaults', 'Hidden Vaults', 12],
      ['Start · One Kind of Vault', 'One Kind of Vault', 3],
      ['Start · New Vault', 'New Vault', 19],
      ['Start · New Vault with Sync', 'New Vault with Sync', 7],
    ],
  ],
  [
    'Workspace',
    [
      ['Workspace · Notes', 'Notes', 15],
      ['Workspace · Save Clash', 'Save Clash', 4],
      ['Workspace · Note Checks', 'Note Checks', 9],
      ['Workspace · File List', 'File List', 10],
      ['Workspace · Import from Template', 'Import from Template', 5],
      ['Workspace · Note Windows', 'Note Windows', 6],
      ['Workspace · Window', 'Window', 3],
      ['Workspace · Close Question', 'Close Question', 9],
      ['Workspace · Sample Vault', 'Sample Vault', 5],
      ['Workspace · File on Its Own', 'File on Its Own', 5],
      ['Workspace · Text Files', 'Text Files', 5],
      ['Workspace · Vault Switcher', 'Vault Switcher', 3],
    ],
  ],
  [
    'Notices',
    [
      ['Notices · Toasts', 'Toasts', 4],
      ['Notices · Notes', 'Notes', 12],
      ['Notices · Import', 'Import', 5],
      ['Notices · Vaults and Files', 'Vaults and Files', 5],
      ['Notices · Sync', 'Sync', 9],
      ['Notices · Start Screen', 'Start Screen', 7],
    ],
  ],
  [
    'Encryption',
    [
      ['Encryption · Unlock', 'Unlock', 11],
      ['Encryption · This Vault', 'This Vault', 3],
      ['Encryption · Change', 'Change', 13],
    ],
  ],
  [
    'AI Assistant',
    [
      ['AI Assistant · Chat', 'Chat', 6],
      ['AI Assistant · Chat Box', 'Chat Box', 16],
      ['AI Assistant · Conversation', 'Conversation', 18],
      ['AI Assistant · Messages and Pictures', 'Messages and Pictures', 6],
      ['AI Assistant · Ring and Focus', 'Ring and Focus', 7],
      ['AI Assistant · Sessions and Usage', 'Sessions and Usage', 7],
      ['AI Assistant · Inside a Note', 'Inside a Note', 4],
      ['AI Assistant · Plan', 'Plan', 14],
      ['AI Assistant · Imagine', 'Imagine', 17],
      ['AI Assistant · Provider Setup', 'Provider Setup', 11],
    ],
  ],
  [
    'Settings',
    [
      ['Settings · Pages', 'Pages', 6],
      ['Settings · Inside the Pages', 'Inside the Pages', 9],
      ['Settings · Browser Vault', 'Browser Vault', 10],
      ['Sync · Signing In', 'Sync', 4],
    ],
  ],
  [
    'Exports',
    [
      ['Exports · Export Panel', 'Export Panel', 14],
      ['Exports · Results', 'Results', 8],
      ['Exports · Device Log', 'Device Log', 4],
    ],
  ],
  [
    'Templates',
    [
      ['Templates · Gallery', 'Gallery', 6],
      ['Templates · A Template', 'A Template', 7],
      ['Templates · Use Template', 'Use Template', 8],
      ['Templates · Submit', 'Submit', 6],
      ['Templates · Reading and Checks', 'Reading and Checks', 13],
    ],
  ],
  [
    'Synced Vaults',
    [
      ['Synced Vaults · Signing In', 'Signing In', 9],
      ['Synced Vaults · Account', 'Account', 4],
      ['Synced Vaults · Vault List', 'Vault List', 8],
      ['Synced Vaults · Rows and Actions', 'Rows and Actions', 12],
    ],
  ],
  [
    'Sync Pages',
    [
      ['Sync Pages · Sign-In Tab', 'Sign-In Tab', 6],
      ['Sync Pages · Loading', 'Loading', 4],
      ['Sync Pages · Signing In', 'Signing In', 9],
      ['Sync Pages · Account and Plan', 'Account and Plan', 10],
      ['Sync Pages · Subscribe', 'Subscribe', 7],
      ['Sync Pages · Actions', 'Actions', 10],
    ],
  ],
  [
    'Sync in a Vault',
    [
      ['Sync in a Vault · Status Bar', 'Status Bar', 14],
      ['Sync in a Vault · Dialogs', 'Dialogs', 9],
      ['Sync in a Vault · Turn On', 'Turn On', 9],
      ['Sync in a Vault · Passphrase and Kind', 'Passphrase and Kind', 10],
      ['Sync in a Vault · Page Actions', 'Page Actions', 14],
      ['Sync in a Vault · Conflict Window', 'Conflict Window', 3],
    ],
  ],
  ['Stand-in Sync', [['Stand-in Sync', 'Stand-in Sync', 21]]],
  ['Updates', [['Updates · New Version', 'New Version', 2]]],
]

// Back from any level until the first one shows.
async function goBackToPreviewStatesSections(previewStatesMenu: Locator) {
  const backRow = previewStatesMenu.getByRole('menuitem', { name: 'Back', exact: true })
  while (await backRow.isVisible()) await backRow.click()
  await expect(previewStatesMenu.getByRole('menuitemradio', { name: 'Live' })).toBeFocused()
}

// A group's states as they open: Back, the group's heading, as many states as its row counted, and no scroll.
async function expectPreviewStatesGroupOpen(previewStatesMenu: Locator, [groupHeading, , groupStateCount]: readonly [string, string, number]) {
  await expect(previewStatesMenu.getByRole('menuitem', { name: 'Back', exact: true })).toBeFocused()
  const groupRows = await readPreviewStatesMenuRows(previewStatesMenu)
  expect(groupRows.slice(0, 2), groupHeading).toEqual(['Back', `# ${groupHeading}`])
  expect(groupRows.length - 2, groupHeading).toBe(groupStateCount)
  // Stand-in Sync's scenarios are the one list longer than the window: it scrolls inside the menu.
  if (groupHeading !== 'Stand-in Sync') expect((await readPreviewStatesMenuScroll(previewStatesMenu)).menuScrollRange, groupHeading).toBe(0)
}

// Opens each section in turn, then each of its groups, and comes back each time.
async function openEverySectionAndComeBack(previewStatesMenu: Locator) {
  for (const [sectionName, sectionGroups] of previewStatesSectionGroups) {
    await previewStatesMenu.getByRole('menuitem', { name: new RegExp(`^${sectionName} \\d`) }).click()
    if (sectionGroups.length === 1) {
      await expectPreviewStatesGroupOpen(previewStatesMenu, sectionGroups[0]!)
    } else {
      await expect(previewStatesMenu.getByRole('menuitem', { name: 'Back', exact: true })).toBeFocused()
      expect(await readPreviewStatesMenuRows(previewStatesMenu), sectionName).toEqual([
        'Back',
        `# ${sectionName}`,
        ...sectionGroups.map(([, groupName, groupStateCount]) => `${groupName} ${groupStateCount}`),
      ])
      for (const sectionGroup of sectionGroups) {
        await previewStatesMenu.getByRole('menuitem', { name: new RegExp(`^${sectionGroup[1]} \\d`) }).click()
        await expectPreviewStatesGroupOpen(previewStatesMenu, sectionGroup)
        // Back goes to the section's groups.
        await previewStatesMenu.getByRole('menuitem', { name: 'Back', exact: true }).click()
        expect((await readPreviewStatesMenuRows(previewStatesMenu))[1], sectionName).toBe(`# ${sectionName}`)
      }
    }
    await goBackToPreviewStatesSections(previewStatesMenu)
  }
}

// Picks a state from the first level: its section, its group when the section has several, then the state.
async function pickPreviewState(page: Page, sectionName: string, groupName: string | null, stateLabel: string) {
  const previewStatesMenu = await openThePreviewStatesMenu(page)
  await goBackToPreviewStatesSections(previewStatesMenu)
  await previewStatesMenu.getByRole('menuitem', { name: new RegExp(`^${sectionName} \\d`) }).click()
  if (groupName !== null) await previewStatesMenu.getByRole('menuitem', { name: new RegExp(`^${groupName} \\d`) }).click()
  await previewStatesMenu.getByRole('menuitemradio', { name: stateLabel, exact: true }).click()
  await expect(previewStatesMenu).toHaveCount(0)
}

test('in a vault the eye is first in the top bar’s right-hand group, and its menu lists every section, as on the start screen', async ({ page }) => {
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
  expect(await readPreviewStatesMenuRows(previewStatesMenu)).toEqual(previewStatesSectionRows)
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

  await openEverySectionAndComeBack(previewStatesMenu)
})

test('a vault state held: the dot on the eye, its section and its group, the menu reopens on that group, and Live puts it back', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await openTheSampleVault(page)
  await pickPreviewState(page, 'Workspace', 'Notes', 'Unsaved Changes')
  await expect(page.locator('footer')).toContainText('Unsaved changes')
  const previewStatesButton = findPreviewStatesButton(page)
  await expect(previewStatesButton).toHaveAttribute('data-papeliz-top-bar-previewer-held-group', 'Workspace · Notes')
  await expect(previewStatesButton.locator('span')).toHaveCount(1)

  // It reopens on Notes, Unsaved Changes checked; Back shows the dot on Notes' row, and Back again on Workspace's.
  let previewStatesMenu = await openThePreviewStatesMenu(page)
  const heldGroupRows = await readPreviewStatesMenuRows(previewStatesMenu)
  expect(heldGroupRows.slice(0, 2)).toEqual(['Back', '# Workspace · Notes'])
  expect(heldGroupRows).toContain('Unsaved Changes ✓')
  await previewStatesMenu.getByRole('menuitem', { name: 'Back', exact: true }).click()
  expect(await readPreviewStatesMenuRows(previewStatesMenu)).toEqual(expect.arrayContaining(['# Workspace', 'Notes 15 •', 'Save Clash 4']))
  await previewStatesMenu.getByRole('menuitem', { name: 'Back', exact: true }).click()
  expect(await readPreviewStatesMenuRows(previewStatesMenu)).toEqual(expect.arrayContaining(['Live', 'Workspace 79 •', 'Notices 42']))

  // Live closes the made-up vault, as the eye's Live always has: the start screen's eye holds nothing.
  await previewStatesMenu.getByRole('menuitemradio', { name: 'Live' }).click()
  await expect(page.getByRole('region', { name: 'Start' })).toBeVisible()
  await expect(previewStatesButton).toHaveAttribute('data-papeliz-top-bar-previewer-held-group', 'live')
  await expect(previewStatesButton.locator('span')).toHaveCount(0)
  previewStatesMenu = await openThePreviewStatesMenu(page)
  expect((await readPreviewStatesMenuRows(previewStatesMenu))[0]).toBe('Live ✓')
})

test('in a vault, a state the start screen shows closes the vault first', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await openTheSampleVault(page)
  await pickPreviewState(page, 'Templates', 'Gallery', 'Featured')
  await expect(page.getByRole('region', { name: 'Start' })).toBeVisible()
  await expect(findPreviewStatesButton(page)).toHaveAttribute('data-papeliz-top-bar-previewer-held-group', 'Templates · Gallery')
  await pickPreviewState(page, 'Workspace', 'Notes', 'Saving')
  await expect(page.locator('footer')).toContainText('Saving')
  await pickPreviewState(page, 'Synced Vaults', 'Account', 'Signed In with a Plan')
  await expect(page.getByRole('heading', { name: 'Synced Vaults' })).toBeVisible()
  await expect(findPreviewStatesButton(page)).toHaveAttribute('data-papeliz-top-bar-previewer-held-group', 'Synced Vaults · Account')
})

test('the start screen: the eye just before Settings, the same sections, and one state held from each previewer', async ({ page }) => {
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
  expect(await readPreviewStatesMenuRows(previewStatesMenu)).toEqual(previewStatesSectionRows)
  expect((await readPreviewStatesMenuScroll(previewStatesMenu)).menuScrollRange).toBe(0)
  await openEverySectionAndComeBack(previewStatesMenu)
  await page.keyboard.press('Escape')

  // One state from each previewer, each putting the one before back to live.
  const previewStatesButton = findPreviewStatesButton(page)

  await pickPreviewState(page, 'Start Screen', 'Recent Vaults', 'A Few Vaults')
  await expect(previewStatesButton).toHaveAttribute('data-papeliz-top-bar-previewer-held-group', 'Start · Recent Vaults')

  await pickPreviewState(page, 'Templates', 'Gallery', 'Featured')
  await expect(previewStatesButton).toHaveAttribute('data-papeliz-top-bar-previewer-held-group', 'Templates · Gallery')

  await pickPreviewState(page, 'Synced Vaults', 'Account', 'Signed In with a Plan')
  await expect(previewStatesButton).toHaveAttribute('data-papeliz-top-bar-previewer-held-group', 'Synced Vaults · Account')
  await expect(page.getByRole('heading', { name: 'Synced Vaults' })).toBeVisible()

  await pickPreviewState(page, 'Settings', 'Sync', 'Free Syncs 2 Devices')
  await expect(previewStatesButton).toHaveAttribute('data-papeliz-top-bar-previewer-held-group', 'Sync · Signing In')
  await expect(page.getByRole('dialog', { name: 'Settings' }).locator('[data-papeliz-sync-device-limit-step]')).toBeVisible()
  await page.keyboard.press('Escape')

  // The menu opens on the held group; Back shows its row marked among Settings' groups, and Back again Settings' row.
  previewStatesMenu = await openThePreviewStatesMenu(page)
  expect((await readPreviewStatesMenuRows(previewStatesMenu)).slice(0, 2)).toEqual(['Back', '# Sync · Signing In'])
  await previewStatesMenu.getByRole('menuitem', { name: 'Back', exact: true }).click()
  expect(await readPreviewStatesMenuRows(previewStatesMenu)).toEqual(['Back', '# Settings', 'Pages 6', 'Inside the Pages 9', 'Browser Vault 10', 'Sync 4 •'])
  await previewStatesMenu.getByRole('menuitem', { name: 'Back', exact: true }).click()
  expect(await readPreviewStatesMenuRows(previewStatesMenu)).toContain('Settings 29 •')

  // Live puts all four back.
  await previewStatesMenu.getByRole('menuitemradio', { name: 'Live' }).click()
  await expect(previewStatesButton).toHaveAttribute('data-papeliz-top-bar-previewer-held-group', 'live')
  await expect(previewStatesButton.locator('span')).toHaveCount(0)
})

test('states that open a screen of their own: the gear on a page, New Vault’s form, Open File’s Recent Files', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/')
  await expect(page.getByRole('region', { name: 'Start' })).toBeVisible()

  // The gear opens on the page asked for, in the made-up vault.
  await pickPreviewState(page, 'Settings', 'Pages', 'Logs')
  await expect(page.getByRole('dialog', { name: 'Settings' })).toBeVisible()
  await expect(page.getByRole('dialog', { name: 'Settings' }).locator('[data-papeliz-settings-gear-page="logs"]')).toHaveAttribute('data-papeliz-sliding-highlight-chosen', 'true')
  await page.keyboard.press('Escape')

  await pickPreviewState(page, 'Start Screen', 'New Vault', 'Create Failed')
  await expect(page.locator('#papeliz-new-vault-form-heading')).toBeVisible()
  // Create Failed shows in place of the form, under New Vault's name.
  await expect(page.getByRole('heading', { name: 'Couldn’t Make the Vault' })).toBeVisible()

  // A window drawn outside the app's tree: Edit Diagram opens over the made-up vault, and the table cell menu is gone
  // after Live.
  await pickPreviewState(page, 'Workspace', 'Note Windows', 'Edit Diagram')
  await expect(page.locator('dialog[open]')).toHaveCount(1)
  await page.keyboard.press('Escape')
  await pickPreviewState(page, 'Workspace', 'Note Windows', 'Table Cell Menu')
  await expect(page.getByRole('menuitem', { name: 'Copy Table' })).toBeVisible()
  const previewStatesMenu = await openThePreviewStatesMenu(page)
  await goBackToPreviewStatesSections(previewStatesMenu)
  await previewStatesMenu.getByRole('menuitemradio', { name: 'Live' }).click()
  await expect(page.getByRole('region', { name: 'Start' })).toBeVisible()
  await expect(page.getByRole('menuitem', { name: 'Copy Table' })).toHaveCount(0)

  await pickPreviewState(page, 'Start Screen', 'Recent Vaults', 'Open File’s Recent Files')
  await expect(page.locator('#papeliz-open-file-page-heading')).toHaveText('Open File')
  await expect(page.getByText('meeting-notes.md', { exact: true })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Start' }).getByRole('button', { name: /^Open File/ })).toHaveAttribute('aria-current', 'true')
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
  await previewStatesMenu.getByRole('menuitem', { name: /^Synced Vaults \d/ }).click()
  expect(await readMenuFit()).toEqual({ isInsideTheWindow: true, menuScrollRange: 0 })
  await previewStatesMenu.getByRole('menuitem', { name: /^Vault List \d/ }).click()
  expect(await readMenuFit()).toEqual({ isInsideTheWindow: true, menuScrollRange: 0 })
})

test('the Encryption, Exports, Sync in a Vault and Note Checks states show their screens, and their presses only say it’s a preview', async ({ page }) => {
  test.setTimeout(120_000)
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/')
  await expect(page.getByRole('region', { name: 'Start' })).toBeVisible()

  // Unlock in place of Recent Vaults, the wrong passphrase said under its box; Unlock opens nothing.
  await pickPreviewState(page, 'Encryption', 'Unlock', 'Wrong Passphrase')
  await expect(page.locator('#papeliz-end-to-end-vault-unlock-heading')).toHaveText('Unlock Garden journal')
  await expect(page.getByRole('alert').filter({ hasText: 'Garden journal' })).toBeVisible()
  await page.getByRole('button', { name: 'Unlock', exact: true }).click()
  await expect(page.getByText('This is a preview, so no changes were made.')).toBeVisible()
  await expect(page.locator('#papeliz-end-to-end-vault-unlock-heading')).toBeVisible()

  // A change window over the made-up vault, part-way through; Esc closes a preview's window.
  await pickPreviewState(page, 'Encryption', 'Change', 'Encrypting Files')
  await expect(page.getByRole('dialog', { name: 'Encrypting Preview vault' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog', { name: 'Encrypting Preview vault' })).toHaveCount(0)
  // Change to End-to-end asks; its Encrypt only says it's a preview.
  await pickPreviewState(page, 'Encryption', 'Change', 'Passphrase Changed')
  await expect(page.getByRole('dialog', { name: 'Passphrase Changed' })).toBeVisible()
  await page.keyboard.press('Escape')

  // The made-up vault is End-to-end: Settings › Vault says so, with Keep the Key on This Device off.
  await pickPreviewState(page, 'Encryption', 'This Vault', 'End-to-End')
  const settingsDialog = page.getByRole('dialog', { name: 'Settings' })
  await expect(settingsDialog.getByText('Change Passphrase', { exact: true })).toBeVisible({ timeout: 20_000 })
  await expect(settingsDialog.getByRole('switch', { name: 'Keep the Key on This Device' })).not.toBeChecked()
  await page.keyboard.press('Escape')

  // The Export panel under its button, every note ticked; Export only says it's a preview.
  await pickPreviewState(page, 'Exports', 'Export Panel', 'Every Note Ticked')
  const exportPanel = page.getByRole('dialog', { name: 'Export' })
  await expect(exportPanel.getByText('Every note in “Preview vault”', { exact: false })).toBeVisible()
  await exportPanel.getByRole('button', { name: /^Export All Notes as/ }).click()
  await expect(page.getByText('Nothing exported: this is only a preview.')).toBeVisible()
  await pickPreviewState(page, 'Exports', 'Results', 'Export Stopped')
  await expect(page.getByRole('dialog', { name: 'Export' }).getByText('A note was moved or deleted while it was exported.', { exact: false })).toBeVisible()

  // The Device Log window with made-up lines, newest first; Copy Log only says it's a preview.
  await pickPreviewState(page, 'Exports', 'Device Log', 'Lines, Newest First')
  const deviceLogLines = page.locator('#papeliz-device-log-lines [data-papeliz-device-log-line]')
  await expect(deviceLogLines).toHaveCount(3)
  await expect(deviceLogLines.first()).toContainText('save-failed')
  await page.locator('#papeliz-device-log-dialog').getByRole('button', { name: 'Copy Log', exact: true }).click()
  await expect(page.getByText('Nothing copied: this is only a preview.')).toBeVisible()
  await page.keyboard.press('Escape')

  // The made-up vault on a made-up Sync engine: the status bar says Synced.
  await pickPreviewState(page, 'Sync in a Vault', 'Status Bar', 'Synced')
  await expect(page.getByRole('button', { name: /^Synced\./ })).toBeVisible({ timeout: 20_000 })

  // A note emptied by another app: its card, and its buttons only say it's a preview.
  await pickPreviewState(page, 'Workspace', 'Note Checks', 'Emptied by Another App')
  await expect(page.getByText('Note Emptied by Another App', { exact: false })).toBeVisible()

  // Live puts everything back.
  const previewStatesMenu = await openThePreviewStatesMenu(page)
  await goBackToPreviewStatesSections(previewStatesMenu)
  await previewStatesMenu.getByRole('menuitemradio', { name: 'Live' }).click()
  await expect(page.getByRole('region', { name: 'Start' })).toBeVisible()
  await expect(findPreviewStatesButton(page)).toHaveAttribute('data-papeliz-top-bar-previewer-held-group', 'live')
})

test('the AI Assistant’s Plan, Imagine and provider window states show their screens, and send nothing', async ({ page }) => {
  test.setTimeout(120_000)
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/')
  await expect(page.getByRole('region', { name: 'Start' })).toBeVisible()

  // A plan's step waiting for review, its change under it.
  await pickPreviewState(page, 'AI Assistant', 'Plan', 'A Step Needs Review')
  await expect(page.getByText('Weekly watering', { exact: true }).first()).toBeVisible()
  await expect(page.getByText('Needs review', { exact: false }).first()).toBeVisible()

  // Imagine's Draw with two made-up pictures under the prompt.
  await pickPreviewState(page, 'AI Assistant', 'Imagine', 'Pictures Made')
  await expect(page.getByText('Three raised garden beds at sunrise, watercolour', { exact: false }).first()).toBeVisible()
  await expect(page.locator('img[src^="blob:"]')).toHaveCount(2)

  // The provider window: a refused key in red; Test Connection sends nothing from the made-up vault.
  await pickPreviewState(page, 'AI Assistant', 'Provider Setup', 'Key Refused')
  await expect(page.getByText('The provider refused the API key (401).')).toBeVisible()
  await page.getByRole('button', { name: 'Test Connection' }).click()
  await expect(page.getByText('Nothing sent: this is only a preview.')).toBeVisible()
  // Esc closes the provider window, then the gear behind it.
  await page.keyboard.press('Escape')
  await expect(page.locator('dialog[open]')).toHaveCount(0)
  await page.keyboard.press('Escape')

  const previewStatesMenu = await openThePreviewStatesMenu(page)
  await goBackToPreviewStatesSections(previewStatesMenu)
  await previewStatesMenu.getByRole('menuitemradio', { name: 'Live' }).click()
  await expect(page.getByRole('region', { name: 'Start' })).toBeVisible()
})

test('the chat box, the ring, inline edit and a vault’s Sync dialogs past their first step show their screens', async ({ page }) => {
  test.setTimeout(120_000)
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/')
  await expect(page.getByRole('region', { name: 'Start' })).toBeVisible()

  // Two messages queued while the answer runs.
  await pickPreviewState(page, 'AI Assistant', 'Chat Box', 'Messages Queued')
  await expect(page.getByText('Add it to the plan.', { exact: true })).toBeVisible()

  // Ctrl+K's card, its change to review.
  await pickPreviewState(page, 'AI Assistant', 'Inside a Note', 'Ctrl+K Change to Review')
  await expect(page.getByText('watered deeply twice a week', { exact: false }).first()).toBeVisible({ timeout: 10_000 })
  await page.keyboard.press('Escape')

  // Turn On Sync's passphrase step, on the made-up engine.
  await pickPreviewState(page, 'Sync in a Vault', 'Turn On', 'Choose a Passphrase')
  await expect(page.locator('dialog[open]')).toContainText('Passphrase', { timeout: 10_000 })
  await page.keyboard.press('Escape')

  const previewStatesMenu = await openThePreviewStatesMenu(page)
  await goBackToPreviewStatesSections(previewStatesMenu)
  await previewStatesMenu.getByRole('menuitemradio', { name: 'Live' }).click()
  await expect(page.getByRole('region', { name: 'Start' })).toBeVisible()
})

test('a made-up vault kept in the browser: its Vault and Reminder tabs, its backups in the status bar, and nothing backed up for real', async ({ page }) => {
  test.setTimeout(120_000)
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/')
  await expect(page.getByRole('region', { name: 'Start' })).toBeVisible()
  const settingsDialog = page.getByRole('dialog', { name: 'Settings' })

  // The Reminder tab with a backup due: never backed up, and the status bar says so.
  await pickPreviewState(page, 'Settings', 'Browser Vault', 'Reminder, Backup Due')
  await expect(settingsDialog.getByRole('switch', { name: 'Backup Reminder' })).toHaveAttribute('aria-checked', 'true')
  await expect(settingsDialog.getByText('Never', { exact: true })).toBeVisible()
  await expect(settingsDialog.getByText('Not kept for sure')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Backup due' })).toBeVisible()
  await expect(page.getByText('Saved in browser')).toBeVisible()
  // Download Backup only says it's a preview.
  await settingsDialog.getByRole('button', { name: 'Download Backup' }).click()
  await expect(page.getByText('Nothing backed up: this is only a preview.')).toBeVisible()
  await page.keyboard.press('Escape')

  // A name another browser vault has.
  await pickPreviewState(page, 'Settings', 'Browser Vault', 'Name Taken')
  await expect(settingsDialog.getByText('Browser Storage. Kept inside this browser.')).toBeVisible()
  await expect(settingsDialog.getByRole('button', { name: 'Rename' })).toBeDisabled()
  await page.keyboard.press('Escape')

  // The browser's storage nearly full: the Reminder tab's line, and the status bar's chip.
  await pickPreviewState(page, 'Settings', 'Browser Vault', 'Storage Nearly Full')
  await expect(settingsDialog.getByText('Storage nearly full')).toBeVisible()
  await expect(page.locator('[title^="This browser’s storage is nearly full"]')).toBeVisible()
  await page.keyboard.press('Escape')

  // The reminder's toast, by itself.
  await pickPreviewState(page, 'Settings', 'Browser Vault', 'Backup Reminder Toast')
  await expect(page.getByText('Preview vault has changes and no backup yet.')).toBeVisible({ timeout: 10_000 })

  // A folder vault's rename refused.
  await pickPreviewState(page, 'Settings', 'Inside the Pages', 'Vault Rename Failed')
  await expect(settingsDialog.getByRole('alert')).toContainText('Couldn’t rename “Preview vault”')
  await page.keyboard.press('Escape')

  const previewStatesMenu = await openThePreviewStatesMenu(page)
  await goBackToPreviewStatesSections(previewStatesMenu)
  await previewStatesMenu.getByRole('menuitemradio', { name: 'Live' }).click()
  await expect(page.getByRole('region', { name: 'Start' })).toBeVisible()
})

test('the notices in the catalogue’s words, the sample vault, a file on its own, text files and the switcher’s made-up vaults', async ({ page }) => {
  test.setTimeout(180_000)
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/')
  await expect(page.getByRole('region', { name: 'Start' })).toBeVisible()

  // A note that couldn't be made, in the catalogue's words.
  await pickPreviewState(page, 'Notices', 'Notes', 'Couldn’t Create a Note')
  await expect(page.getByText('Couldn’t create the note', { exact: false }).first()).toBeVisible({ timeout: 10_000 })

  // The made-up vault as the sample vault: its Temporary pill.
  await pickPreviewState(page, 'Workspace', 'Sample Vault', 'Sample Vault Open')
  await expect(page.getByText('Temporary', { exact: true }).first()).toBeVisible({ timeout: 10_000 })

  // A file on its own: read only, and Add to a Vault's Continue only says it's a preview.
  await pickPreviewState(page, 'Workspace', 'File on Its Own', 'Add to a Vault')
  const addToVaultWindow = page.locator('dialog[open]')
  await expect(addToVaultWindow).toBeVisible({ timeout: 10_000 })
  await addToVaultWindow.getByRole('button', { name: 'Continue' }).click()
  await expect(page.getByText('Nothing added: this is only a preview.')).toBeVisible()
  await page.keyboard.press('Escape')

  // A JSON file with a mistake shows where it stops parsing.
  await pickPreviewState(page, 'Workspace', 'Text Files', 'JSON with a Mistake')
  await expect(page.getByText('JSON stops parsing here', { exact: false }).first()).toBeVisible({ timeout: 10_000 })

  // The switcher lists the made-up vaults, never this device's; a pick only says it's a preview.
  await pickPreviewState(page, 'Workspace', 'Vault Switcher', 'Recent Vaults')
  const workNotesRow = page.locator('[role^="menuitem"]').filter({ hasText: 'Work notes' }).first()
  await expect(workNotesRow).toBeVisible({ timeout: 10_000 })
  await workNotesRow.click()
  await expect(page.getByText('Nothing opened: this is only a preview.')).toBeVisible()

  const previewStatesMenu = await openThePreviewStatesMenu(page)
  await goBackToPreviewStatesSections(previewStatesMenu)
  await previewStatesMenu.getByRole('menuitemradio', { name: 'Live' }).click()
  await expect(page.getByRole('region', { name: 'Start' })).toBeVisible()
})

test('Sync’s actions part of the way, the Synced Vaults page’s rows and Import from Template in a vault show their screens', async ({ page }) => {
  test.setTimeout(180_000)
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/')
  await expect(page.getByRole('region', { name: 'Start' })).toBeVisible()

  // The Synced Vaults page with folder storage off, and a folder refused for a download.
  await pickPreviewState(page, 'Synced Vaults', 'Rows and Actions', 'Kept in This Browser Only')
  await expect(page.getByText('It’s kept in this browser, and Sync is its backup.')).toBeVisible({ timeout: 10_000 })
  await page.keyboard.press('Escape')
  await pickPreviewState(page, 'Synced Vaults', 'Rows and Actions', 'Folder Not Empty')
  await expect(page.getByText('“Old notes” isn’t empty.', { exact: false })).toBeVisible({ timeout: 10_000 })
  await page.keyboard.press('Escape')

  // The Account page's Manage, its new tab blocked.
  await pickPreviewState(page, 'Sync Pages', 'Actions', 'Account: Manage Tab Blocked')
  await expect(page.getByText('Your browser blocked the new tab.', { exact: false }).first()).toBeVisible({ timeout: 10_000 })
  await page.keyboard.press('Escape')

  // The gear's Sync page in the made-up vault, its synced vaults never read.
  await pickPreviewState(page, 'Sync in a Vault', 'Page Actions', 'Reading Synced Vaults')
  await expect(page.getByRole('status').filter({ hasText: 'Reading your synced vaults' })).toBeVisible({ timeout: 10_000 })
  await page.keyboard.press('Escape')

  // Import from Template in the made-up vault: Import into This Vault, and its failure line.
  await pickPreviewState(page, 'Workspace', 'Import from Template', 'Import into This Vault')
  await expect(page.locator('dialog[open]').getByRole('button', { name: 'Import into This Vault' })).toBeVisible({ timeout: 10_000 })
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await pickPreviewState(page, 'Workspace', 'Import from Template', 'Import Failed')
  await expect(page.getByText('The template isn’t ready yet.', { exact: false })).toBeVisible({ timeout: 10_000 })
})
