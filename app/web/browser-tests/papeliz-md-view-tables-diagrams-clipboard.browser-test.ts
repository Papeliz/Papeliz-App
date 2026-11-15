import { expect, test, type Page } from '@playwright/test'

// MD View edits tables and diagrams as they are drawn: a table is typed into cell by cell, with a
// right-click menu for rows and columns, and a diagram opens an Edit window with a live drawing. A copy
// carries the Markdown and a formatted copy; formatted text pasted from outside comes in as Markdown.

const editableMdView = '.papeliz-md-view .cm-content'

async function openSampleWritingInMdViewNote(page: Page): Promise<void> {
  await page.goto('/')
  await page.getByRole('button', { name: 'Try Sample' }).first().click()
  await page.getByRole('navigation', { name: 'Notes' }).getByText('Writing in MD View', { exact: true }).click()
  // The table and the diagram sit below the note's first screen; the editor draws them once near.
  await page.locator(editableMdView).hover()
  await page.mouse.wheel(0, 400)
  await expect(page.locator(`${editableMdView} .cm-papeliz-md-view-table-block`)).toBeVisible()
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

test('a table in MD View is typed into cell by cell, and its right-click menu adds a column', async ({ page }) => {
  await openSampleWritingInMdViewNote(page)
  const sampleTable = page.locator(`${editableMdView} .cm-papeliz-md-view-table-block`).first()

  await sampleTable.locator('td', { hasText: 'A table like this one' }).click()
  const editingCell = sampleTable.locator('.cm-papeliz-md-view-table-cell-editing')
  await expect(editingCell).toHaveText('A table like this one')
  await expect(editingCell.locator('.cm-content')).toBeFocused()
  await page.keyboard.press('End')
  await page.keyboard.type(' **now**')
  // The cell draws its bold as bold, never as `**`.
  await expect(editingCell).toHaveText('A table like this one now')
  await page.keyboard.press('Tab')
  await expect(editingCell).toHaveText('A real table you type in')
  await expect(sampleTable.locator('td').first().locator('strong')).toHaveText('now')
  // The note's own content, not the open cell's small editor inside it.
  await expect(page.locator(editableMdView).first()).not.toContainText('| You write')

  await sampleTable.locator('th', { hasText: 'You write' }).click({ button: 'right' })
  const tableMenu = page.getByRole('menu', { name: 'Table actions' })
  await expect(tableMenu.getByRole('menuitem', { name: 'Insert Row Above' })).toBeDisabled()
  await tableMenu.getByRole('menuitem', { name: 'Insert Column Right' }).click()
  await expect(tableMenu).toHaveCount(0)
  await page.keyboard.type('Added')
  await page.keyboard.press('Escape')
  await expect(sampleTable.locator('.cm-papeliz-md-view-table-cell-editing')).toHaveCount(0)

  const noteLines = await readNoteLinesInMdCode(page)
  expect(noteLines).toContain('| You write | Added | MD View shows |')
  expect(noteLines).toContain('| --- | --- | --- |')
  expect(noteLines).toContain('| A table like this one **now** |  | A real table you type in |')
})

test('a diagram opens its Edit window: Done changes the note, Cancel leaves it as it was', async ({ page }) => {
  await openSampleWritingInMdViewNote(page)
  const sampleDiagram = page.locator(`${editableMdView} .cm-papeliz-md-view-mermaid-block`).first()
  await expect(sampleDiagram.locator('svg')).toBeVisible()

  await sampleDiagram.click()
  const diagramEditWindow = page.getByRole('dialog', { name: 'Edit Diagram' })
  // A flowchart opens on its drawing; Text shows its Mermaid text.
  await diagramEditWindow.getByRole('button', { name: 'Text', exact: true }).click()
  const diagramText = diagramEditWindow.getByRole('textbox', { name: 'Diagram text' })
  await expect(diagramText).toHaveValue(/^flowchart LR/)
  await diagramText.press('ControlOrMeta+End')
  await diagramText.pressSequentially('\n  D --> E[Back to the note]')
  // The window draws the new step before anything changes in the note.
  await expect(diagramEditWindow.getByRole('region', { name: 'Preview' })).toContainText('Back to the note')
  await expect(sampleDiagram).not.toContainText('Back to the note')
  await diagramEditWindow.getByRole('button', { name: 'Done' }).click()
  await expect(diagramEditWindow).toHaveCount(0)
  await expect(sampleDiagram).toContainText('Back to the note')

  await sampleDiagram.click()
  await diagramEditWindow.getByRole('button', { name: 'Text', exact: true }).click()
  await diagramText.press('ControlOrMeta+End')
  await diagramText.pressSequentially('\n  E --> F[Never saved]')
  await page.keyboard.press('Escape')
  await expect(diagramEditWindow).toHaveCount(0)

  const noteLines = await readNoteLinesInMdCode(page)
  expect(noteLines).toContain('  D --> E[Back to the note]')
  expect(noteLines.join('\n')).not.toContain('Never saved')
})

test('a copy from MD View carries Markdown and a formatted table, and a pasted table comes in as a table', async ({ page }) => {
  await openSampleWritingInMdViewNote(page)
  await page.locator(`${editableMdView} .cm-line`, { hasText: 'MD View shows the note rendered' }).click()
  await page.keyboard.press('ControlOrMeta+a')
  const copiedClipboard = await page.locator(editableMdView).evaluate((contentElement) => {
    const copiedData = new DataTransfer()
    contentElement.dispatchEvent(new ClipboardEvent('copy', { clipboardData: copiedData, bubbles: true, cancelable: true }))
    return { copiedMarkdown: copiedData.getData('text/plain'), copiedHtml: copiedData.getData('text/html') }
  })
  expect(copiedClipboard.copiedMarkdown).toContain('| You write | MD View shows |')
  expect(copiedClipboard.copiedHtml).toContain('data-papeliz-clipboard')
  expect(copiedClipboard.copiedHtml).toMatch(/<table style="border-collapse:collapse">[\s\S]*<th[^>]*>You write<\/th>/)
  expect(copiedClipboard.copiedHtml).not.toContain('| You write')

  await page.keyboard.press('ControlOrMeta+End')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Enter')
  await page.locator(editableMdView).evaluate((contentElement) => {
    const pastedData = new DataTransfer()
    pastedData.setData(
      'text/html',
      '<table><tbody><tr><td><b>Item</b></td><td><b>Cost</b></td></tr><tr><td>Rent | deposit</td><td><i>$900</i></td></tr></tbody></table><p>See <a href="https://example.com">the plan</a>.</p>',
    )
    pastedData.setData('text/plain', 'Item\tCost\nRent | deposit\t$900\nSee the plan.')
    contentElement.dispatchEvent(new ClipboardEvent('paste', { clipboardData: pastedData, bubbles: true, cancelable: true }))
  })
  const pastedTable = page.locator(`${editableMdView} .cm-papeliz-md-view-table-block`).last()
  await expect(pastedTable.locator('td', { hasText: 'Rent | deposit' })).toBeVisible()
  await expect(pastedTable.locator('em')).toHaveText('$900')

  const noteLines = await readNoteLinesInMdCode(page)
  expect(noteLines).toContain('| **Item** | **Cost** |')
  expect(noteLines).toContain('| Rent \\| deposit | *$900* |')
  expect(noteLines).toContain('See [the plan](https://example.com).')
})
