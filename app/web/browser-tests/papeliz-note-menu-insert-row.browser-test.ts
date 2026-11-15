import { expect, test, type Page } from '@playwright/test'

// The note's right-click menu has an Insert row below Cards: Table, Code Block and Diagram. Each block
// goes in on lines of its own after the line that was right-clicked, as one step for Undo.

const editableMdView = '.papeliz-md-view .cm-content'
const rightClickedLineText = 'MD View shows the note rendered'

async function openSampleWritingInMdViewNote(page: Page): Promise<void> {
  await page.goto('/')
  await page.getByRole('button', { name: 'Try Sample' }).first().click()
  await page.getByRole('navigation', { name: 'Notes' }).getByText('Writing in MD View', { exact: true }).click()
  await expect(page.locator(`${editableMdView} .cm-line`, { hasText: rightClickedLineText })).toBeVisible()
}

async function pressInsertButton(page: Page, insertButtonName: string): Promise<void> {
  await page.locator(`${editableMdView} .cm-line`, { hasText: rightClickedLineText }).click({ button: 'right' })
  const noteMenu = page.getByRole('menu', { name: 'Note actions' })
  await noteMenu.getByRole('group', { name: 'Insert' }).getByRole('menuitem', { name: insertButtonName }).click()
  await expect(noteMenu).toHaveCount(0)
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

test('Insert, Table: a new table opens its first header cell for typing', async ({ page }) => {
  await openSampleWritingInMdViewNote(page)
  const tableCountBefore = await page.locator(`${editableMdView} .cm-papeliz-md-view-table-block`).count()
  await pressInsertButton(page, 'Table')

  const editingCell = page.locator(`${editableMdView} .cm-papeliz-md-view-table-cell-editing`)
  await expect(editingCell.locator('.cm-content')).toBeFocused()
  await page.keyboard.type('Item')
  await page.keyboard.press('Tab')
  await page.keyboard.type('Price')
  await page.keyboard.press('Escape')
  await expect(editingCell).toHaveCount(0)
  await expect(page.locator(`${editableMdView} .cm-papeliz-md-view-table-block`)).toHaveCount(tableCountBefore + 1)

  const noteLines = await readNoteLinesInMdCode(page)
  const rightClickedLineIndex = noteLines.findIndex((noteLine) => noteLine.includes(rightClickedLineText))
  expect(noteLines.slice(rightClickedLineIndex + 1, rightClickedLineIndex + 7)).toEqual(['', '| Item | Price |  |', '| --- | --- | --- |', '|  |  |  |', '|  |  |  |', ''])
})

test('Insert, Code Block: an empty block goes in after the line with the cursor inside, and Undo takes it out again', async ({ page }) => {
  await openSampleWritingInMdViewNote(page)
  await pressInsertButton(page, 'Code Block')
  await page.keyboard.type('let total = 1')

  const noteLines = await readNoteLinesInMdCode(page)
  const rightClickedLineIndex = noteLines.findIndex((noteLine) => noteLine.includes(rightClickedLineText))
  expect(noteLines.slice(rightClickedLineIndex + 1, rightClickedLineIndex + 6)).toEqual(['', '```', 'let total = 1', '```', ''])

  await page.locator(`${editableMdView} .cm-line`, { hasText: 'let total = 1' }).click()
  await page.keyboard.press('ControlOrMeta+z')
  await page.keyboard.press('ControlOrMeta+z')
  const noteLinesAfterUndo = await readNoteLinesInMdCode(page)
  expect(noteLinesAfterUndo.join('\n')).not.toContain('```\n\n```')
  expect(noteLinesAfterUndo.join('\n')).not.toContain('let total = 1')
})

test('Insert, Diagram: the window starts from a flowchart; Cancel adds nothing, Add Diagram puts it in', async ({ page }) => {
  await openSampleWritingInMdViewNote(page)
  const diagramBlocks = page.locator(`${editableMdView} .cm-papeliz-md-view-mermaid-block`)
  const diagramCountBefore = await diagramBlocks.count()

  await pressInsertButton(page, 'Diagram')
  const addDiagramWindow = page.getByRole('dialog', { name: 'Add Diagram' })
  await addDiagramWindow.getByRole('button', { name: 'Text', exact: true }).click()
  await expect(addDiagramWindow.getByRole('textbox', { name: 'Diagram text' })).toHaveValue(/^flowchart TD/)
  await addDiagramWindow.getByRole('button', { name: 'Cancel' }).click()
  await expect(addDiagramWindow).toHaveCount(0)
  await expect(diagramBlocks).toHaveCount(diagramCountBefore)

  await pressInsertButton(page, 'Diagram')
  await expect(addDiagramWindow.getByRole('region', { name: 'Drawing' }).locator('svg')).toBeVisible()
  await addDiagramWindow.getByRole('button', { name: 'Add Diagram' }).click()
  await expect(addDiagramWindow).toHaveCount(0)
  await expect(diagramBlocks).toHaveCount(diagramCountBefore + 1)
  await expect(diagramBlocks.first().locator('svg')).toBeVisible()

  const noteLines = await readNoteLinesInMdCode(page)
  const rightClickedLineIndex = noteLines.findIndex((noteLine) => noteLine.includes(rightClickedLineText))
  expect(noteLines.slice(rightClickedLineIndex + 1, rightClickedLineIndex + 4)).toEqual(['', '```mermaid', 'flowchart TD'])
})
