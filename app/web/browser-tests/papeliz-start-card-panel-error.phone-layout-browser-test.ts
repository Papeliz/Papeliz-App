import { expect, test, type Page } from '@playwright/test'

// The start card's panel error in Papeliz for Android's phone layout, held through the eye previewer (development
// builds only): no action is badged, a press that can't run shows its error in the panel under the sidebar, scrolled
// into view, with Cancel left of its action, and Open Vault stays out where folders never open. The app is no browser
// and is already the app, so an error offers neither a browser's options nor a download, and where none is left, it
// shows no options at all.

async function holdStartCardState(page: Page, previewerState: string) {
  await page.evaluate(async (heldPreviewerState) => {
    const { holdPapelizWorkspaceEyePreviewerState } = await import('/src/modules/workspace/papeliz-workspace-eye-previewer.ts')
    await holdPapelizWorkspaceEyePreviewerState(heldPreviewerState)
  }, previewerState)
  await expect(page.getByRole('region', { name: 'Start' })).toBeVisible()
}

const findStartCardAction = (page: Page, actionTitle: string) => page.getByRole('region', { name: 'Start' }).getByRole('button', { name: new RegExp(`^${actionTitle}`) })
const findPanelError = (page: Page) => page.locator('[data-papeliz-start-card-error-kind]')

test('the phone layout shows the error in the panel under the sidebar, and leaves Open Vault out where folders never open', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('region', { name: 'Start' })).toBeVisible()

  await holdStartCardState(page, 'start-folder-access-unsupported')
  await expect(findStartCardAction(page, 'Open Vault')).toHaveCount(0)
  await expect(findStartCardAction(page, 'New Vault')).toContainText('Kept in App Storage.')

  await holdStartCardState(page, 'start-no-vault-storage')
  await expect(page.getByText('Off in this browser')).toHaveCount(0)
  await findStartCardAction(page, 'New Vault').click()
  const panelError = findPanelError(page)
  await expect(panelError.getByRole('heading', { level: 3 })).toHaveText('Vault Storage Unavailable')
  await expect(panelError).toContainText('This device doesn’t support folder access and isn’t allowing vault storage.')
  await expect(page.locator('dialog[open]')).toHaveCount(0)
  await expect(panelError.getByRole('heading', { name: 'Choose One of These Options' })).toHaveCount(0)
  await expect(panelError.getByRole('list')).toHaveCount(0)
  await expect(panelError.getByRole('link')).toHaveCount(0)
  const viewportSize = page.viewportSize()!
  const panelErrorBox = (await panelError.boundingBox())!
  expect(panelErrorBox.x).toBeGreaterThanOrEqual(0)
  expect(panelErrorBox.x + panelErrorBox.width).toBeLessThanOrEqual(viewportSize.width)
  const cancelButton = panelError.getByRole('button', { name: 'Cancel', exact: true })
  const trySampleButton = panelError.getByRole('button', { name: 'Try Sample', exact: true })
  // The panel scrolls up to show it.
  await expect(cancelButton).toBeInViewport()
  await expect(trySampleButton).toBeInViewport()
  expect((await cancelButton.boundingBox())!.x).toBeLessThan((await trySampleButton.boundingBox())!.x)
  await cancelButton.click()
  await expect(findPanelError(page)).toHaveCount(0)
})
