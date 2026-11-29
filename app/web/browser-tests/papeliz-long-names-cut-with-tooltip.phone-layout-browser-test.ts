import { expect, test } from '@playwright/test'

// Papeliz for Android's phone layout: a note's menu with Paste and a long copied name stays on the screen, the name cut
// with "…" and "” Here" whole, instead of running past the screen's right edge.

const longNoteTitle = 'Meeting Notes from the Quarterly Product Planning Review with the Design and Research Team'

test('a long copied name keeps the note’s menu on the screen', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Try Sample' }).first().click()
  await page.evaluate(async (noteTitle) => {
    const { usePapelizWorkspaceStore } = await import('/src/modules/workspace/papeliz-workspace-store.ts')
    const workspaceState = usePapelizWorkspaceStore.getState()
    await workspaceState.openVault!.papelizVaultAdapter.createVaultNote(`${noteTitle}.md`, `# ${noteTitle}\n`)
    await workspaceState.refreshVaultTree()
  }, longNoteTitle)
  // The vault has only just opened: a press on Files can come before the bar takes it, and the sheet then slides up and
  // its list is drawn again as the vault is read, so a press can land on a row that moves or is replaced, and its menu
  // then closes. The sheet and each menu are opened again until the item is pressed or seen.
  const longNoteMoreButton = page.getByRole('button', { name: `More for ${longNoteTitle}` })
  const copyNoteMenuItem = page.getByRole('menuitem', { name: 'Copy Note' })
  await expect(async () => {
    if (!(await longNoteMoreButton.isVisible()) && !(await copyNoteMenuItem.isVisible())) await page.getByRole('button', { name: 'Files' }).click({ timeout: 2_000 })
    if (!(await copyNoteMenuItem.isVisible())) await longNoteMoreButton.click({ timeout: 2_000 })
    await copyNoteMenuItem.click({ timeout: 2_000 })
  }).toPass({ timeout: 30_000 })
  await expect(page.getByRole('menu')).toHaveCount(0)

  const noteMenu = page.getByRole('menu').last()
  const pasteMenuItem = noteMenu.getByRole('menuitem', { name: `Paste “${longNoteTitle}” Here` })
  await expect(async () => {
    if (!(await pasteMenuItem.isVisible())) await page.getByRole('button', { name: 'More for Start here' }).click({ timeout: 2_000 })
    await expect(pasteMenuItem).toBeVisible({ timeout: 2_000 })
  }).toPass({ timeout: 30_000 })
  const phoneScreenWidth = page.viewportSize()!.width
  // The menu is measured and placed after it first shows, then pops in. Once its laid-out box has stopped changing, with
  // no animation running or waiting to start, it keeps the 8 px margin from the screen's edges.
  const readNoteMenuLayout = () =>
    noteMenu.evaluate((menuElement) => {
      const menuBox = menuElement.getBoundingClientRect()
      const isNoteMenuMoving = menuElement.getAnimations().some((menuAnimation) => menuAnimation.pending || menuAnimation.playState === 'running')
      return JSON.stringify({ menuLeft: menuBox.left, menuTop: menuBox.top, menuWidth: menuBox.width, menuHeight: menuBox.height, isNoteMenuMoving })
    })
  let lastNoteMenuLayout = ''
  await expect
    .poll(
      async () => {
        const noteMenuLayout = await readNoteMenuLayout()
        const isNoteMenuSettled = noteMenuLayout === lastNoteMenuLayout && !(JSON.parse(noteMenuLayout) as { isNoteMenuMoving: boolean }).isNoteMenuMoving
        lastNoteMenuLayout = noteMenuLayout
        return isNoteMenuSettled
      },
      { intervals: [100], timeout: 10_000 },
    )
    .toBe(true)
  const settledNoteMenuBox = await noteMenu.boundingBox()
  expect(settledNoteMenuBox!.x).toBeGreaterThanOrEqual(8)
  expect(settledNoteMenuBox!.x + settledNoteMenuBox!.width).toBeLessThanOrEqual(phoneScreenWidth - 8)
  const labelEndBox = await pasteMenuItem.getByText('” Here', { exact: true }).boundingBox()
  expect(labelEndBox!.x + labelEndBox!.width).toBeLessThanOrEqual(settledNoteMenuBox!.x + settledNoteMenuBox!.width)
  expect(await pasteMenuItem.locator('[data-papeliz-cut-name]').evaluate((nameElement) => nameElement.scrollWidth > nameElement.clientWidth)).toBe(true)
})
