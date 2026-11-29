import { expect, test, type Page } from '@playwright/test'

// Below 768 px the file list opens as a drawer under the top bar, so the top bar's button that opened it stays in reach
// and closes it, as it hides the docked list in a wide window. Escape and a click or tap outside still close it. The
// AI Assistant's drawer still covers the whole window.

const fileListDrawerSelector = '.papeliz-side-panel-drawer[data-papeliz-side-panel-side="left"]'

async function openSampleVaultWithFileListDrawer(page: Page, viewportSize: { width: number; height: number }) {
  await page.setViewportSize(viewportSize)
  await page.goto('/')
  await page.getByRole('button', { name: 'Try Sample' }).first().click()
  await openFileListDrawer(page)
}

async function openFileListDrawer(page: Page) {
  await page.locator('header').getByRole('button', { name: 'Show the File List' }).click()
  await expect(page.locator(fileListDrawerSelector)).toBeVisible()
}

for (const [viewportName, viewportSize] of [
  ['a narrow window', { width: 700, height: 800 }],
  ['a phone', { width: 390, height: 844 }],
] as const) {
  test(`in ${viewportName}, the drawer opens under the top bar, and the top bar’s button closes it`, async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'msedge', 'Checked in Edge.')
    await openSampleVaultWithFileListDrawer(page, viewportSize)
    const topBarBox = await page.locator('header').first().boundingBox()
    const fileListDrawerBox = await page.locator(fileListDrawerSelector).boundingBox()
    expect(fileListDrawerBox!.y).toBeGreaterThanOrEqual(topBarBox!.y + topBarBox!.height)

    const hideFileListButton = page.locator('header').getByRole('button', { name: 'Hide the File List' })
    await hideFileListButton.click()
    await expect(page.locator(fileListDrawerSelector)).toHaveCount(0)
    await expect(page.locator('header').getByRole('button', { name: 'Show the File List' })).toBeVisible()
  })

  test(`in ${viewportName}, Escape and a click outside still close the drawer`, async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'msedge', 'Checked in Edge.')
    await openSampleVaultWithFileListDrawer(page, viewportSize)
    await page.keyboard.press('Escape')
    await expect(page.locator(fileListDrawerSelector)).toHaveCount(0)

    await openFileListDrawer(page)
    await page.mouse.click(viewportSize.width - 12, viewportSize.height / 2)
    await expect(page.locator(fileListDrawerSelector)).toHaveCount(0)
  })
}

test('the AI Assistant’s drawer still covers the whole window, top bar included', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'msedge', 'Checked in Edge.')
  await page.setViewportSize({ width: 700, height: 800 })
  await page.goto('/')
  await page.getByRole('button', { name: 'Try Sample' }).first().click()
  await expect(page.locator('header').getByRole('button', { name: 'Show the File List' })).toBeVisible()
  await page.evaluate(async () => {
    const { usePapelizWorkspaceStore } = await import('/src/modules/workspace/papeliz-workspace-store.ts')
    usePapelizWorkspaceStore.getState().setAssistantPanelOpen(true)
  })
  const assistantDrawer = page.locator('.papeliz-side-panel-drawer[data-papeliz-side-panel-side="right"]')
  await expect(assistantDrawer).toBeVisible()
  expect((await assistantDrawer.boundingBox())!.y).toBe(0)
})
