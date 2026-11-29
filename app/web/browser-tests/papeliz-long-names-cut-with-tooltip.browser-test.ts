import { expect, test, type Locator, type Page } from '@playwright/test'

// Long names, cut with "…" and shown whole in the app's own tooltip:
// - Paste's label in a note's menu and in the empty space's menu cuts only the copied name: "Paste “" and "” Here"
//   stay whole, and the menu keeps to 288 px instead of stretching across the window;
// - hovering Paste, or reaching it with the arrow keys, shows the whole name in a tooltip;
// - a row inside a folder cuts its long name at the file list's edge, as a row at the vault's top does, and hovering it
//   shows the whole name;
// - in Papeliz for Windows' test build, a vault whose folder name is long has it cut at the file list's foot and in
//   the vault switcher's menu, and hovering either shows it whole.

const longNoteTitle = 'Meeting Notes from the Quarterly Product Planning Review with the Design and Research Team'
const longFolderName = 'Customer Interviews and Feedback Collected During the Spring Pilot Program'
const longNestedNoteTitle = 'Interview with the Operations Lead at the Regional Distribution Center'

const filesPanel = (page: Page) => page.getByRole('complementary', { name: 'Files' })
const fileListRow = (page: Page, vaultEntryRelativePath: string) => filesPanel(page).locator(`[data-papeliz-vault-entry-path="${vaultEntryRelativePath}"]`)

// The sample vault, with a long note at its top and a long note in a long folder.
async function openSampleVaultWithLongNames(page: Page) {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/')
  await page.getByRole('button', { name: 'Try Sample' }).first().click()
  await expect(fileListRow(page, 'Start here.md')).toBeVisible()
  await page.evaluate(
    async ([noteTitle, folderName, nestedNoteTitle]) => {
      const { usePapelizWorkspaceStore } = await import('/src/modules/workspace/papeliz-workspace-store.ts')
      const workspaceState = usePapelizWorkspaceStore.getState()
      const vaultAdapter = workspaceState.openVault!.papelizVaultAdapter
      await vaultAdapter.createVaultNote(`${noteTitle}.md`, `# ${noteTitle}\n`)
      await vaultAdapter.createVaultFolder(folderName)
      await vaultAdapter.createVaultNote(`${folderName}/${nestedNoteTitle}.md`, '# Interview\n')
      await workspaceState.refreshVaultTree()
    },
    [longNoteTitle, longFolderName, longNestedNoteTitle] as const,
  )
  await expect(fileListRow(page, `${longNoteTitle}.md`)).toBeVisible()
}

async function copyLongNote(page: Page) {
  await fileListRow(page, `${longNoteTitle}.md`).click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Copy Note' }).click()
  await expect(page.getByRole('menu')).toHaveCount(0)
}

// Whether an element's text is cut: wider than the box that shows it.
const isTextCut = (textLocator: Locator) => textLocator.evaluate((textElement) => textElement.scrollWidth > textElement.clientWidth)

async function expectPasteLabelCutInMenu(page: Page) {
  const openMenu = page.getByRole('menu').last()
  const pasteMenuItem = openMenu.getByRole('menuitem', { name: `Paste “${longNoteTitle}” Here` })
  await expect(pasteMenuItem).toBeVisible()
  const openMenuBox = await openMenu.boundingBox()
  expect(openMenuBox!.width).toBeLessThanOrEqual(288)
  const pastedNameText = pasteMenuItem.locator('[data-papeliz-cut-name]')
  await expect(pastedNameText).toHaveText(longNoteTitle)
  expect(await isTextCut(pastedNameText)).toBe(true)
  // The words after the name stay whole, inside the menu.
  const labelEndBox = await pasteMenuItem.getByText('” Here', { exact: true }).boundingBox()
  expect(labelEndBox!.x + labelEndBox!.width).toBeLessThanOrEqual(openMenuBox!.x + openMenuBox!.width)
  return pasteMenuItem
}

test.describe('long names in the web app', () => {
  test('Paste’s label cuts the copied name, and the menu keeps its width', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'msedge', 'Checked in Edge.')
    await openSampleVaultWithLongNames(page)
    await copyLongNote(page)

    await fileListRow(page, 'Start here.md').click({ button: 'right' })
    await expectPasteLabelCutInMenu(page)
    await page.keyboard.press('Escape')

    const notesNavigationBox = await filesPanel(page).getByRole('navigation', { name: 'Notes' }).boundingBox()
    await page.mouse.click(notesNavigationBox!.x + 40, notesNavigationBox!.y + notesNavigationBox!.height - 24, { button: 'right' })
    await expectPasteLabelCutInMenu(page)
  })

  test('the whole name shows in a tooltip on hover, and with keyboard focus', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'msedge', 'Checked in Edge.')
    await openSampleVaultWithLongNames(page)
    await copyLongNote(page)

    await fileListRow(page, 'Start here.md').click({ button: 'right' })
    const pasteMenuItem = await expectPasteLabelCutInMenu(page)
    await pasteMenuItem.hover()
    await expect(page.getByRole('tooltip')).toHaveText(longNoteTitle)
    // Moving off it takes the tooltip away.
    await page.getByRole('menu').last().getByRole('menuitem', { name: 'Rename' }).hover()
    await expect(page.getByRole('tooltip')).toHaveCount(0)

    // From the first row, ArrowUp reaches Move to Trash, then Paste.
    await page.getByRole('menu').last().getByRole('menuitem').first().focus()
    await page.keyboard.press('ArrowUp')
    await page.keyboard.press('ArrowUp')
    await expect(pasteMenuItem).toBeFocused()
    await expect(page.getByRole('tooltip')).toHaveText(longNoteTitle)
    await page.keyboard.press('ArrowUp')
    await expect(page.getByRole('tooltip')).toHaveCount(0)
  })

  test('a row inside a folder cuts its long name at the list’s edge, and shows it whole on hover', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'msedge', 'Checked in Edge.')
    await openSampleVaultWithLongNames(page)
    await fileListRow(page, longFolderName).click()
    const nestedNoteRow = fileListRow(page, `${longFolderName}/${longNestedNoteTitle}.md`)
    await expect(nestedNoteRow).toBeVisible()

    const nestedNoteName = nestedNoteRow.locator('[data-papeliz-cut-name]')
    expect(await isTextCut(nestedNoteName)).toBe(true)
    expect(await nestedNoteName.evaluate((nameElement) => getComputedStyle(nameElement).textOverflow)).toBe('ellipsis')
    const nestedNoteNameBox = await nestedNoteName.boundingBox()
    const notesNavigationBox = await filesPanel(page).getByRole('navigation', { name: 'Notes' }).boundingBox()
    expect(nestedNoteNameBox!.x + nestedNoteNameBox!.width).toBeLessThanOrEqual(notesNavigationBox!.x + notesNavigationBox!.width)

    await nestedNoteRow.hover()
    await expect(page.getByRole('tooltip')).toHaveText(longNestedNoteTitle)

    // A name that fits shows no tooltip.
    await fileListRow(page, 'Start here.md').hover()
    await page.waitForTimeout(700)
    await expect(page.getByRole('tooltip')).toHaveCount(0)
  })
})

test('a long vault name is cut at the file list’s foot and in the vault switcher, and shows whole on hover', { tag: '@papeliz-desktop-app' }, async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'msedge-desktop', 'Papeliz for Windows’ test build runs in its own project.')
  const longVaultFolderName = 'Shared Research Archive for the Northern Region Customer Experience Program'
  const longVaultFolderPath = `C:\\Users\\Sam\\Documents\\${longVaultFolderName}`
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.addInitScript((vaultFolderPath) => {
    window.papelizBrowserTestDesktopFolders = {
      desktopFolderPathPicked: vaultFolderPath,
      desktopFolderPaths: ['C:\\Users\\Sam\\Documents', vaultFolderPath],
      desktopFileTextsByPath: { [`${vaultFolderPath}\\Readme.md`]: '# Readme\n' },
    }
  }, longVaultFolderPath)
  await page.goto('/')
  await page.getByRole('region', { name: 'Start' }).getByRole('button', { name: /^Open Vault/ }).click()
  const vaultSwitcherButton = filesPanel(page).getByRole('button', { name: longVaultFolderName, exact: true })
  await expect(vaultSwitcherButton).toBeVisible()

  expect(await isTextCut(vaultSwitcherButton.locator('[data-papeliz-cut-name]'))).toBe(true)
  await vaultSwitcherButton.hover()
  await expect(page.getByRole('tooltip')).toHaveText(longVaultFolderName)
  // The browser's own tooltip gives way to it.
  await expect(vaultSwitcherButton).not.toHaveAttribute('title')

  await vaultSwitcherButton.click()
  const openVaultRow = page.getByRole('menu', { name: 'Vaults' }).getByRole('menuitemradio', { name: longVaultFolderName })
  expect(await isTextCut(openVaultRow.locator('[data-papeliz-cut-name]'))).toBe(true)
  await openVaultRow.hover()
  await expect(page.getByRole('tooltip')).toHaveText(longVaultFolderName)
})
