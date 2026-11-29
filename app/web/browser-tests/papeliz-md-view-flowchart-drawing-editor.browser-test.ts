import { expect, test, type Locator, type Page } from '@playwright/test'

// A flowchart's Edit window opens on its drawing: Shape and Arrow add boxes and arrows from short lists,
// a click picks a box or an arrow, a double-click types on it, and the trash icon asks before it deletes.
// Undo and Redo step through the window's changes; the note changes only on Done.

const editableMdView = '.papeliz-md-view .cm-content'

async function openSampleDiagramWindow(page: Page): Promise<{ sampleDiagram: Locator; diagramEditWindow: Locator; diagramDrawing: Locator }> {
  await page.goto('/')
  await page.getByRole('button', { name: 'Try Sample' }).first().click()
  await page.getByRole('navigation', { name: 'Notes' }).getByText('Writing in MD View', { exact: true }).click()
  // The diagram sits below the note's first screen; the editor draws it once near.
  await page.locator(editableMdView).hover()
  await page.mouse.wheel(0, 600)
  const sampleDiagram = page.locator(`${editableMdView} .cm-papeliz-md-view-mermaid-block`).first()
  await expect(sampleDiagram.locator('svg')).toBeVisible()
  await sampleDiagram.click()
  const diagramEditWindow = page.getByRole('dialog', { name: 'Edit Diagram' })
  const diagramDrawing = diagramEditWindow.getByRole('region', { name: 'Drawing' })
  await expect(diagramDrawing.locator('[data-papeliz-flowchart-box-id="D"]')).toBeVisible()
  return { sampleDiagram, diagramEditWindow, diagramDrawing }
}

function drawnBox(diagramDrawing: Locator, flowchartBoxId: string): Locator {
  return diagramDrawing.locator(`g.node[data-papeliz-flowchart-box-id="${flowchartBoxId}"]`)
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

test('Shape adds a box after the picked one, ready for its words, and Done puts it in the note', async ({ page }) => {
  const { sampleDiagram, diagramEditWindow, diagramDrawing } = await openSampleDiagramWindow(page)
  await expect(diagramDrawing).toBeFocused()

  await drawnBox(diagramDrawing, 'D').click()
  await expect(drawnBox(diagramDrawing, 'D')).toHaveClass(/papeliz-flowchart-picked/)
  await diagramEditWindow.getByRole('button', { name: 'Shape' }).click()
  const shapeList = diagramEditWindow.getByRole('menu', { name: 'Shapes' })
  await expect(shapeList.getByRole('radio', { name: 'Add After' })).toHaveAttribute('aria-checked', 'true')
  await shapeList.getByRole('menuitem', { name: /^Round/ }).click()

  const boxWordsField = diagramEditWindow.getByRole('textbox', { name: 'Words in the box' })
  await expect(boxWordsField).toBeFocused()
  await expect(boxWordsField).toHaveValue('New step')
  await boxWordsField.fill('Try again')
  await boxWordsField.press('Enter')
  await expect(drawnBox(diagramDrawing, 'E')).toContainText('Try again')
  await expect(sampleDiagram).not.toContainText('Try again')

  await diagramEditWindow.getByRole('button', { name: 'Done' }).click()
  await expect(diagramEditWindow).toHaveCount(0)
  await expect(sampleDiagram).toContainText('Try again')
  expect(await readNoteLinesInMdCode(page)).toContain('  D --> E([Try again])')
})

test('Change turns a box into a Choice, and an arrow out of it offers Yes and No', async ({ page }) => {
  const { diagramEditWindow, diagramDrawing } = await openSampleDiagramWindow(page)

  await drawnBox(diagramDrawing, 'B').click()
  await diagramEditWindow.getByRole('button', { name: 'Shape' }).click()
  const shapeList = diagramEditWindow.getByRole('menu', { name: 'Shapes' })
  await shapeList.getByRole('radio', { name: 'Change' }).click()
  await expect(shapeList.getByRole('menuitemradio', { name: /^Box/ })).toHaveAttribute('aria-checked', 'true')
  await shapeList.getByRole('menuitemradio', { name: /^Choice/ }).click()
  await expect(drawnBox(diagramDrawing, 'B').locator('polygon')).toHaveCount(1)

  // B is still picked, so the arrow starts there.
  await diagramEditWindow.getByRole('button', { name: 'Arrow' }).click()
  await diagramEditWindow.getByRole('menu', { name: 'Arrows' }).getByRole('menuitem', { name: /^Dotted/ }).click()
  await expect(diagramEditWindow.getByText('Arrow: now click the box it points to. Esc stops.')).toBeVisible()
  await drawnBox(diagramDrawing, 'A').click()
  await expect(diagramEditWindow.getByRole('textbox', { name: 'Words on the arrow' })).toBeFocused()
  await diagramEditWindow.getByRole('group', { name: 'Offered words' }).getByRole('button', { name: 'No' }).click()
  await expect(diagramEditWindow.getByRole('textbox', { name: 'Words on the arrow' })).toHaveCount(0)

  await diagramEditWindow.getByRole('button', { name: 'Text', exact: true }).click()
  const diagramText = diagramEditWindow.getByRole('textbox', { name: 'Diagram text' })
  await expect(diagramText).toHaveValue(/ {2}A\[Click the diagram\] --> B\{Edit Diagram\}\n/)
  await expect(diagramText).toHaveValue(/\n {2}B -\.->\|No\| A$/)
})

test('a double-click types new words on an arrow', async ({ page }) => {
  const { diagramEditWindow, diagramDrawing } = await openSampleDiagramWindow(page)
  await diagramDrawing.locator('g.edgeLabel', { hasText: 'Done' }).dblclick()
  const arrowWordsField = diagramEditWindow.getByRole('textbox', { name: 'Words on the arrow' })
  await expect(arrowWordsField).toHaveValue('Done')
  await arrowWordsField.fill('Finish')
  await arrowWordsField.press('Enter')
  await expect(diagramDrawing.locator('g.edgeLabel', { hasText: 'Finish' })).toBeVisible()
  await diagramEditWindow.getByRole('button', { name: 'Text', exact: true }).click()
  await expect(diagramEditWindow.getByRole('textbox', { name: 'Diagram text' })).toHaveValue(/ {2}B -->\|Finish\| C\[The note's diagram changes\]/)
})

test('the trash icon asks first; Delete takes the box and its arrow, Undo brings them back, Cancel keeps the note', async ({ page }) => {
  const { sampleDiagram, diagramEditWindow, diagramDrawing } = await openSampleDiagramWindow(page)
  const trashButton = diagramEditWindow.getByRole('button', { name: 'Delete', exact: true })
  await expect(trashButton).toBeDisabled()

  await drawnBox(diagramDrawing, 'C').click()
  await expect(trashButton).toBeEnabled()
  await trashButton.click()
  const deleteQuestion = diagramEditWindow.getByRole('alertdialog', { name: 'Delete' })
  await expect(deleteQuestion).toBeVisible()
  await expect(deleteQuestion).toContainText("Delete The note's diagram changes? Its arrow goes too.")
  // Esc keeps the box and leaves the window open.
  await page.keyboard.press('Escape')
  await expect(deleteQuestion).toHaveCount(0)
  await expect(diagramEditWindow).toBeVisible()
  await expect(drawnBox(diagramDrawing, 'C')).toBeVisible()
  await expect(diagramDrawing).toBeFocused()

  // The Delete key asks too.
  await page.keyboard.press('Delete')
  await expect(deleteQuestion).toBeVisible()
  await deleteQuestion.getByRole('button', { name: 'Delete' }).click()
  await expect(drawnBox(diagramDrawing, 'C')).toHaveCount(0)
  const undoNotice = diagramEditWindow.getByRole('status')
  await expect(undoNotice).toBeVisible()
  await expect(undoNotice).toContainText("Deleted The note's diagram changes and its arrow.")
  await undoNotice.getByRole('button', { name: 'Undo' }).click()
  await expect(drawnBox(diagramDrawing, 'C')).toBeVisible()
  await expect(diagramDrawing).toBeFocused()
  const redoButton = diagramEditWindow.getByRole('button', { name: 'Redo' })
  await expect(redoButton).toBeEnabled()
  await redoButton.click()
  await expect(drawnBox(diagramDrawing, 'C')).toHaveCount(0)
  await expect(redoButton).toBeDisabled()
  await expect(diagramDrawing).toBeFocused()
  await page.keyboard.press('ControlOrMeta+z')
  await expect(drawnBox(diagramDrawing, 'C')).toBeVisible()
  await page.keyboard.press('ControlOrMeta+y')
  await expect(drawnBox(diagramDrawing, 'C')).toHaveCount(0)

  await diagramEditWindow.getByRole('button', { name: 'Cancel' }).click()
  await expect(diagramEditWindow).toHaveCount(0)
  await expect(sampleDiagram).toContainText("The note's diagram changes")
})
