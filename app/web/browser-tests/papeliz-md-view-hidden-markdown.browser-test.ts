import { expect, test, type Page } from '@playwright/test'

// MD View keeps a note's Markdown hidden wherever the cursor is and whatever is selected: a heading's
// `#`, a task's `- [ ]`, bold text's `**` and a callout's `> [!tip]` stay drawn. Typing beside them
// changes the text, never half a mark. MD Code shows the Markdown as it is.

const editableMdView = '.papeliz-md-view .cm-content'

async function openSampleStartHereNote(page: Page): Promise<void> {
  await page.goto('/')
  await page.getByRole('button', { name: 'Try Sample' }).first().click()
  await expect(page.locator(editableMdView)).toContainText('Welcome to the sample vault.')
}

// The note's lines as MD Code shows them, then back to MD View.
async function readNoteLinesInMdCode(page: Page): Promise<string[]> {
  const noteViewSwitch = page.getByRole('group', { name: 'Note view' })
  await noteViewSwitch.getByRole('button', { name: 'MD Code' }).click()
  await expect(page.locator('.papeliz-md-view')).toHaveCount(0)
  const noteLines = await page.locator('.cm-content .cm-line').allTextContents()
  await noteViewSwitch.getByRole('button', { name: 'MD View' }).click()
  await expect(page.locator(editableMdView)).toBeVisible()
  return noteLines
}

test('MD View keeps the Markdown hidden with the cursor on a line, or a line selected', async ({ page }) => {
  await openSampleStartHereNote(page)
  const startHereHeading = page.locator(`${editableMdView} .cm-line.cm-papeliz-md-view-heading-1`)

  await startHereHeading.click()
  await expect(page.locator(editableMdView)).toBeFocused()
  await expect(startHereHeading).toHaveText('Start here')

  // A whole task line selected: its box, bold text and code stay drawn, and so does the next line.
  const switchViewsTaskLine = page.locator(`${editableMdView} .cm-line`, { hasText: 'Switch to MD Code at the top' })
  await switchViewsTaskLine.click({ clickCount: 3 })
  await expect(switchViewsTaskLine).not.toContainText('[ ]')
  await expect(switchViewsTaskLine).not.toContainText('**')
  await expect(switchViewsTaskLine).not.toContainText('`')
  await expect(page.locator(`${editableMdView} .cm-line`, { hasText: 'Press the lock' })).not.toContainText('-')

  const calloutTitleLine = page.locator(`${editableMdView} .cm-line`, { hasText: 'Your own folder' })
  await calloutTitleLine.click()
  await expect(calloutTitleLine).not.toContainText('[!tip]')
  await expect(calloutTitleLine).not.toContainText('>')
})

test('Backspace and Enter in MD View change what shows, never half a mark', async ({ page }) => {
  await openSampleStartHereNote(page)
  const startHereHeading = page.locator(`${editableMdView} .cm-line.cm-papeliz-md-view-heading-1`)

  // Backspace where a heading's text starts makes it plain text; Undo brings the heading back.
  await startHereHeading.click()
  await page.keyboard.press('Home')
  await page.keyboard.press('Backspace')
  await expect(startHereHeading).toHaveCount(0)
  await page.keyboard.press('ControlOrMeta+z')
  await expect(startHereHeading).toHaveText('Start here')

  // Enter there moves the whole heading down a line.
  await page.keyboard.press('Home')
  await page.keyboard.press('Enter')
  await expect(startHereHeading).toHaveText('Start here')
  const linesAfterEnter = await readNoteLinesInMdCode(page)
  expect(linesAfterEnter[linesAfterEnter.indexOf('# Start here') - 1]).toBe('')

  // Backspace after bold text takes its last letter; once the word is empty its marks go too.
  await page.locator(`${editableMdView} .cm-line`, { hasText: 'Welcome to the sample vault' }).click()
  await page.keyboard.press('ControlOrMeta+End')
  await page.keyboard.press('Enter')
  await page.keyboard.type('Say **hi**')
  await expect(page.locator(`${editableMdView} .cm-line`).last()).toHaveText('Say hi')
  await page.keyboard.press('Backspace')
  await expect(page.locator(`${editableMdView} .cm-line`).last()).toHaveText('Say h')
  await page.keyboard.press('Backspace')
  await expect(page.locator(`${editableMdView} .cm-line`).last()).toHaveText('Say ')
  const linesAfterBackspace = await readNoteLinesInMdCode(page)
  expect(linesAfterBackspace[linesAfterBackspace.length - 1]).toBe('Say ')
})
