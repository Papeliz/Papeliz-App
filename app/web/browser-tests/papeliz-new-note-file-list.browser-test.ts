import { expect, test, type Page } from '@playwright/test'

// A new note never opens the file list. With the list closed (a narrow window's drawer, say), New Note on the tab
// strip opens the note as "Untitled", the list stays closed, and the cursor is in the note, ready to type. With the
// list showing, the new note's name box shows there, as it always has.

async function openSampleVault(page: Page) {
  await page.goto('/')
  await page.getByRole('button', { name: 'Try Sample' }).first().click()
  await expect(page.getByRole('button', { name: 'New Note', exact: true })).toBeVisible()
}

test('in a narrow window with the file list closed, New Note leaves it closed and puts the cursor in the note', async ({ page }) => {
  await page.setViewportSize({ width: 700, height: 800 })
  await openSampleVault(page)
  const fileListToggle = page.locator('header').getByRole('button', { name: 'Show the File List' })
  await expect(fileListToggle).toBeVisible()
  await page.getByRole('button', { name: 'New Note', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Close Untitled', exact: true })).toBeVisible()
  // The list stays closed: its toggle still offers to show it, and no drawer covers the note.
  await expect(fileListToggle).toBeVisible()
  await expect(page.getByRole('complementary', { name: 'Files' })).not.toBeInViewport()
  // Ready to type: the cursor is in the new note.
  await expect(page.locator('.papeliz-note-editor .cm-content')).toBeFocused()
  await page.keyboard.type('Plant the beans')
  await expect(page.locator('.papeliz-note-editor .cm-content')).toContainText('Plant the beans')
})

test('with the file list showing, New Note shows its name box there, as before', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await openSampleVault(page)
  const filesSidebar = page.getByRole('complementary', { name: 'Files' })
  await expect(filesSidebar).toBeVisible()
  await page.getByRole('button', { name: 'New Note', exact: true }).click()
  await expect(filesSidebar.getByRole('textbox').first()).toBeFocused()
  await expect(filesSidebar.getByRole('textbox').first()).toHaveValue('Untitled')
})
