import { expect, test, type Page } from '@playwright/test'

// The previewer's Newer Changes Found in Papeliz for Windows' build (development builds only): the front note's card
// for newer typing a stop left, judged on the previewer's stand-in file system. Its buttons only say it's a preview,
// and the card stays when the note is opened again, as it would with the saving file still on the disk.

const isPapelizDesktopBrowserTestProject = (testProjectName: string) => testProjectName === 'msedge-desktop'

const findPreviewStatesButton = (page: Page) => page.getByRole('button', { name: 'Preview States', exact: true })

async function pickWorkspacePreviewState(page: Page, groupName: string, stateLabel: string) {
  const previewStatesMenu = page.getByRole('menu', { name: 'Preview States' })
  await expect(async () => {
    if (!(await previewStatesMenu.isVisible())) await findPreviewStatesButton(page).click({ timeout: 2_000 })
    await expect(previewStatesMenu).toBeVisible({ timeout: 2_000 })
  }).toPass({ timeout: 20_000 })
  const backRow = previewStatesMenu.getByRole('menuitem', { name: 'Back', exact: true })
  while (await backRow.isVisible()) await backRow.click()
  await previewStatesMenu.getByRole('menuitem', { name: /^Workspace \d/ }).click()
  await previewStatesMenu.getByRole('menuitem', { name: new RegExp(`^${groupName} \\d`) }).click()
  await previewStatesMenu.getByRole('menuitemradio', { name: stateLabel, exact: true }).click()
  await expect(previewStatesMenu).toHaveCount(0)
  await expect(findPreviewStatesButton(page)).not.toHaveAttribute('aria-busy', 'true', { timeout: 15_000 })
}

test('Newer Changes Found shows its card on the stand-in file system, and its buttons only say it’s a preview @papeliz-desktop-app', async ({ page }, testInfo) => {
  test.skip(!isPapelizDesktopBrowserTestProject(testInfo.project.name), 'The desktop build only.')
  test.setTimeout(120_000)
  const pageProblems: string[] = []
  page.on('pageerror', (pageError) => pageProblems.push(`page error: ${pageError.message}`))
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/')
  await expect(page.getByRole('region', { name: 'Start' })).toBeVisible()

  await pickWorkspacePreviewState(page, 'Note Checks', 'Newer Changes Found')
  await expect(page.getByText('Newer Changes Found', { exact: true }).first()).toBeVisible({ timeout: 10_000 })
  await page.getByRole('button', { name: 'Use Newer Changes' }).click()
  await expect(page.getByText('Nothing changed: this is only a preview.')).toBeVisible()

  // The file list marks the note to review. Another tab, then the front note's again: the question is judged again on
  // the stand-in, and stays.
  await expect(page.getByRole('button', { name: 'Garden plan Review' })).toBeVisible()
  await page.getByRole('button', { name: 'Inbox', exact: true }).last().click()
  await page.getByRole('button', { name: 'Garden plan', exact: true }).last().click()
  await expect(page.getByRole('button', { name: 'Keep Saved Version' })).toBeVisible({ timeout: 10_000 })

  const previewStatesMenu = page.getByRole('menu', { name: 'Preview States' })
  await findPreviewStatesButton(page).click()
  const backRow = previewStatesMenu.getByRole('menuitem', { name: 'Back', exact: true })
  while (await backRow.isVisible()) await backRow.click()
  await previewStatesMenu.getByRole('menuitemradio', { name: 'Live' }).click()
  await expect(page.getByRole('region', { name: 'Start' })).toBeVisible()
  expect(pageProblems).toEqual([])
})
