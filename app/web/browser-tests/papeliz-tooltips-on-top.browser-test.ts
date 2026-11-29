import { expect, test, type Locator, type Page } from '@playwright/test'

// Every tooltip is drawn on the app's tooltip layer, above the content beside it, never under it:
// - Synced Vaults' Sync Options tooltip, over the vault list under it, and its words still describe the button;
// - a cut name's tooltip, over the menu it comes from.
// The previewer (development builds only) holds the Synced Vaults page in those states.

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

// Whether a tooltip is the topmost thing across its lower half, where the content under its anchor lies. Hit testing
// skips an element that takes no pointer, so the tooltip takes it for this one reading.
function isTooltipOnTop(shownTooltip: Locator): Promise<boolean> {
  return shownTooltip.evaluate((tooltipElement) => {
    const tooltipRect = tooltipElement.getBoundingClientRect()
    const readingPoints = [
      [tooltipRect.left + 6, tooltipRect.bottom - 4],
      [tooltipRect.left + tooltipRect.width / 2, tooltipRect.top + tooltipRect.height * 0.75],
      [tooltipRect.right - 6, tooltipRect.bottom - 4],
    ]
    tooltipElement.style.pointerEvents = 'auto'
    const isTopmostEverywhere = readingPoints.every(([pointLeft, pointTop]) => tooltipElement.contains(document.elementFromPoint(pointLeft!, pointTop!)))
    tooltipElement.style.pointerEvents = ''
    return isTopmostEverywhere
  })
}

test('Sync Options’ tooltip is drawn over the vault list, and still describes its button', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'msedge', 'Checked in Edge.')
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/')
  await expect(page.getByRole('region', { name: 'Start' })).toBeVisible()
  await pickPreviewerState(page, 'Several to Download', 'Synced Vaults', 'Vault List')

  const syncOptionsButton = page.getByRole('button', { name: 'Sync Options', exact: true })
  await expect(syncOptionsButton).toHaveAccessibleDescription(/It keeps syncing after it downloads/)
  await syncOptionsButton.hover()
  const syncOptionsTooltip = page.getByRole('tooltip').filter({ hasText: 'It keeps syncing after it downloads.' })
  await expect(syncOptionsTooltip).toHaveAttribute('data-papeliz-group-tooltip-shown', 'true')
  // Under the button, their right edges lined up.
  const syncOptionsButtonBox = await syncOptionsButton.boundingBox()
  const syncOptionsTooltipBox = await syncOptionsTooltip.boundingBox()
  expect(syncOptionsTooltipBox!.y).toBeGreaterThan(syncOptionsButtonBox!.y + syncOptionsButtonBox!.height)
  expect(Math.abs(syncOptionsTooltipBox!.x + syncOptionsTooltipBox!.width - (syncOptionsButtonBox!.x + syncOptionsButtonBox!.width))).toBeLessThanOrEqual(1)
  expect(await isTooltipOnTop(syncOptionsTooltip)).toBe(true)

  // Leaving the button fades it out.
  await page.mouse.move(640, 760)
  await expect(syncOptionsTooltip).not.toHaveAttribute('data-papeliz-group-tooltip-shown', 'true')
})

test('a cut name’s tooltip is drawn over the menu it comes from', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'msedge', 'Checked in Edge.')
  const longNoteTitle = 'Meeting Notes from the Quarterly Product Planning Review with the Design and Research Team'
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/')
  await page.getByRole('button', { name: 'Try Sample' }).first().click()
  const filesPanel = page.getByRole('complementary', { name: 'Files' })
  await expect(filesPanel.locator('[data-papeliz-vault-entry-path="Start here.md"]')).toBeVisible()
  await page.evaluate(async (noteTitle) => {
    const { usePapelizWorkspaceStore } = await import('/src/modules/workspace/papeliz-workspace-store.ts')
    const workspaceState = usePapelizWorkspaceStore.getState()
    await workspaceState.openVault!.papelizVaultAdapter.createVaultNote(`${noteTitle}.md`, `# ${noteTitle}\n`)
    await workspaceState.refreshVaultTree()
  }, longNoteTitle)
  await filesPanel.locator(`[data-papeliz-vault-entry-path="${longNoteTitle}.md"]`).click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Copy Note' }).click()
  await filesPanel.locator('[data-papeliz-vault-entry-path="Start here.md"]').click({ button: 'right' })
  await page.getByRole('menuitem', { name: `Paste “${longNoteTitle}” Here` }).hover()
  const cutNameTooltip = page.getByRole('tooltip').filter({ hasText: longNoteTitle })
  await expect(cutNameTooltip).toBeVisible()
  expect(await isTooltipOnTop(cutNameTooltip)).toBe(true)
})
