import { defaultKeymap, isolateHistory, redo, undo } from '@codemirror/commands'
import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { syntaxTree } from '@codemirror/language'
import { EditorState, Facet, Prec, Transaction, type Extension } from '@codemirror/state'
import { drawSelection, EditorView, keymap } from '@codemirror/view'
import type { MarkdownConfig } from '@lezer/markdown'
import { papelizNoteEditorWikilinkSyntax } from '../note-editor/papeliz-note-editor-markdown-syntax'
import { papelizNoteFormattingKeymapExtension } from '../note-editor/papeliz-note-formatting-commands'
import { splitPapelizMarkdownTableRow, type PapelizMarkdownTableRowCell } from './papeliz-md-view-table-model'
import {
  escapePapelizMarkdownTableCellText,
  findPapelizChangedTextRange,
  insertPapelizMarkdownTableRow,
  papelizMarkdownTableFirstBodyLineIndex,
  papelizMarkdownTableHeaderLineIndex,
  replacePapelizMarkdownTableRowCell,
} from './papeliz-md-view-table-edits'

// Typing in a table in MD View. A click on a cell opens a small editor in that cell, drawn like the
// rest of MD View (bold shows bold, a wikilink as a link), and every change goes straight into the
// table's row in the note, so the note's own Undo takes it back. Tab, Shift+Tab, Enter and the arrows
// move between cells; Esc, or a click outside, closes the cell. One cell is open at a time.

export interface PapelizMdViewTableCellAddress {
  // The cell's line in the table: 0 is the header row, 1 the delimiter row, 2 on the body rows.
  tableLineIndex: number
  tableColumnIndex: number
}

export interface PapelizMdViewTableCellEditorHost {
  // The cell editor's own MD View: hidden marks, wikilinks and colored text, drawn as in the note.
  createTableCellPresentation: () => Extension
  // Draws a cell's Markdown in place, as the table shows it when no one is typing in it.
  renderTableCellContents: (tableCellElement: HTMLElement, tableCellText: string) => void
  // The table's right-click menu, for the cell at `tableCellAddress`.
  openTableCellMenu: (noteEditorView: EditorView, tableBlockElement: HTMLElement, tableCellAddress: PapelizMdViewTableCellAddress, menuAnchorLeft: number, menuAnchorTop: number) => void
}

export type PapelizMdViewTableCellCursorPlacement = 'start' | 'end' | { pointerClientX: number; pointerClientY: number }

interface PapelizMdViewActiveTableCellEditor {
  noteEditorView: EditorView
  tableBlockElement: HTMLElement
  tableCellElement: HTMLElement
  tableCellAddress: PapelizMdViewTableCellAddress
  tableCellEditorView: EditorView
  tableCellEditorHost: PapelizMdViewTableCellEditorHost
  // While the cell takes the note's text (after Undo, say), or writes its own, neither echoes back.
  isSyncingWithNote: boolean
}

let activePapelizMdViewTableCellEditor: PapelizMdViewActiveTableCellEditor | null = null

export const papelizMdViewTableCellEditingClassName = 'cm-papeliz-md-view-table-cell-editing'

// A cell holds one line of inline Markdown: `# 1` or `- none` there are text, never a heading or a list.
const papelizMdViewTableCellBlockParsersRemoved: MarkdownConfig = {
  remove: ['LinkReference', 'IndentedCode', 'FencedCode', 'Blockquote', 'HorizontalRule', 'BulletList', 'OrderedList', 'ATXHeading', 'HTMLBlock', 'SetextHeading', 'Table'],
}

export interface PapelizMdViewTableInNote {
  tableFirstLineNumber: number
  tableLastLineNumber: number
  tableFrom: number
  tableTo: number
  tableMarkdownText: string
}

// The table that starts on the line holding `notePosition`, read from the note as it is now.
export function readPapelizMdViewTableInNote(editorState: EditorState, notePosition: number): PapelizMdViewTableInNote | null {
  const noteDocument = editorState.doc
  const tableFirstLine = noteDocument.lineAt(Math.min(Math.max(notePosition, 0), noteDocument.length))
  for (let topLevelNode = syntaxTree(editorState).topNode.firstChild; topLevelNode !== null; topLevelNode = topLevelNode.nextSibling) {
    if (topLevelNode.from > tableFirstLine.to) break
    if (topLevelNode.name !== 'Table' || noteDocument.lineAt(topLevelNode.from).number !== tableFirstLine.number) continue
    const tableLastLine = noteDocument.lineAt(topLevelNode.to)
    return {
      tableFirstLineNumber: tableFirstLine.number,
      tableLastLineNumber: tableLastLine.number,
      tableFrom: tableFirstLine.from,
      tableTo: tableLastLine.to,
      tableMarkdownText: noteDocument.sliceString(tableFirstLine.from, tableLastLine.to),
    }
  }
  return null
}

export function readPapelizMdViewTableOfElement(noteEditorView: EditorView, tableBlockElement: HTMLElement): PapelizMdViewTableInNote | null {
  if (!tableBlockElement.isConnected || !noteEditorView.contentDOM.contains(tableBlockElement)) return null
  return readPapelizMdViewTableInNote(noteEditorView.state, noteEditorView.posAtDOM(tableBlockElement))
}

function countTableColumns(tableInNote: PapelizMdViewTableInNote): number {
  return splitPapelizMarkdownTableRow(tableInNote.tableMarkdownText.split('\n')[papelizMarkdownTableHeaderLineIndex] ?? '').length
}

function countTableLines(tableInNote: PapelizMdViewTableInNote): number {
  return tableInNote.tableLastLineNumber - tableInNote.tableFirstLineNumber + 1
}

function readTableCellInNote(
  noteEditorView: EditorView,
  tableInNote: PapelizMdViewTableInNote,
  tableCellAddress: PapelizMdViewTableCellAddress,
): { rowLineFrom: number; rowLineText: string; tableRowCell: PapelizMarkdownTableRowCell | undefined } | null {
  const rowLineNumber = tableInNote.tableFirstLineNumber + tableCellAddress.tableLineIndex
  if (rowLineNumber > tableInNote.tableLastLineNumber) return null
  const rowLine = noteEditorView.state.doc.line(rowLineNumber)
  return { rowLineFrom: rowLine.from, rowLineText: rowLine.text, tableRowCell: splitPapelizMarkdownTableRow(rowLine.text)[tableCellAddress.tableColumnIndex] }
}

export function findPapelizMdViewTableCellElement(tableBlockElement: HTMLElement, tableCellAddress: PapelizMdViewTableCellAddress): HTMLElement | null {
  return tableBlockElement.querySelector<HTMLElement>(
    `tr[data-papeliz-table-line-index="${tableCellAddress.tableLineIndex}"] > [data-papeliz-table-column-index="${tableCellAddress.tableColumnIndex}"]`,
  )
}

// The table's element on screen for the table starting at `tableFrom`: the one drawn now, after a
// change that drew the table again.
export function findPapelizMdViewTableBlockElement(noteEditorView: EditorView, tableFrom: number): HTMLElement | null {
  for (const tableBlockElement of noteEditorView.contentDOM.querySelectorAll<HTMLElement>('.cm-papeliz-md-view-table-block')) {
    if (noteEditorView.posAtDOM(tableBlockElement) === tableFrom) return tableBlockElement
  }
  return null
}

export function isPapelizMdViewTableCellEditorIn(tableBlockElement: HTMLElement): boolean {
  return activePapelizMdViewTableCellEditor?.tableBlockElement === tableBlockElement
}

// Gives the open cell the keyboard back (after its menu closed with nothing chosen); false when no
// cell is open.
export function focusActivePapelizMdViewTableCellEditor(): boolean {
  if (activePapelizMdViewTableCellEditor === null) return false
  activePapelizMdViewTableCellEditor.tableCellEditorView.focus()
  return true
}

export function readActivePapelizMdViewTableCellAddress(tableBlockElement: HTMLElement): PapelizMdViewTableCellAddress | null {
  return activePapelizMdViewTableCellEditor?.tableBlockElement === tableBlockElement ? activePapelizMdViewTableCellEditor.tableCellAddress : null
}

// Replaces the table's text in the note with the shortest change, as a step of its own for Undo: a
// new row and the words then typed in it undo one at a time.
export function replacePapelizMdViewTableText(noteEditorView: EditorView, tableInNote: PapelizMdViewTableInNote, newTableMarkdownText: string, userEvent: string): void {
  const changedTextRange = findPapelizChangedTextRange(tableInNote.tableMarkdownText, newTableMarkdownText)
  if (changedTextRange === null) return
  noteEditorView.dispatch({
    changes: { from: tableInNote.tableFrom + changedTextRange.changedFrom, to: tableInNote.tableFrom + changedTextRange.changedTo, insert: changedTextRange.insertedText },
    userEvent,
    annotations: isolateHistory.of('full'),
  })
}

function writeTableCellEditToNote(activeTableCellEditor: PapelizMdViewActiveTableCellEditor, userEvent: string): void {
  const { noteEditorView, tableBlockElement, tableCellAddress, tableCellEditorView } = activeTableCellEditor
  const tableInNote = readPapelizMdViewTableOfElement(noteEditorView, tableBlockElement)
  if (tableInNote === null) return
  const tableCellInNote = readTableCellInNote(noteEditorView, tableInNote, tableCellAddress)
  if (tableCellInNote === null) return
  const newRowLineText = replacePapelizMarkdownTableRowCell(
    tableCellInNote.rowLineText,
    tableCellAddress.tableColumnIndex,
    countTableColumns(tableInNote),
    escapePapelizMarkdownTableCellText(tableCellEditorView.state.doc.toString()),
  )
  const changedTextRange = findPapelizChangedTextRange(tableCellInNote.rowLineText, newRowLineText)
  if (changedTextRange === null) return
  activeTableCellEditor.isSyncingWithNote = true
  try {
    noteEditorView.dispatch({
      changes: {
        from: tableCellInNote.rowLineFrom + changedTextRange.changedFrom,
        to: tableCellInNote.rowLineFrom + changedTextRange.changedTo,
        insert: changedTextRange.insertedText,
      },
      userEvent,
    })
  } finally {
    activeTableCellEditor.isSyncingWithNote = false
  }
}

// After the note's table changed apart from typing in the cell (Undo, an accepted Assistant edit), the
// open cell takes the note's text for it.
export function syncPapelizMdViewTableCellEditorFromNote(): void {
  const activeTableCellEditor = activePapelizMdViewTableCellEditor
  if (activeTableCellEditor === null || activeTableCellEditor.isSyncingWithNote) return
  const { noteEditorView, tableBlockElement, tableCellAddress, tableCellEditorView } = activeTableCellEditor
  const tableInNote = readPapelizMdViewTableOfElement(noteEditorView, tableBlockElement)
  const tableCellInNote = tableInNote === null ? null : readTableCellInNote(noteEditorView, tableInNote, tableCellAddress)
  if (tableCellInNote === null) {
    closePapelizMdViewTableCellEditor()
    return
  }
  const noteTableRowCell = tableCellInNote.tableRowCell
  const noteCellSource = noteTableRowCell === undefined ? '' : tableCellInNote.rowLineText.slice(noteTableRowCell.tableCellSourceFrom, noteTableRowCell.tableCellSourceTo)
  const cellEditorText = tableCellEditorView.state.doc.toString()
  if (escapePapelizMarkdownTableCellText(cellEditorText).trim() === noteCellSource.trim()) return
  const noteCellText = noteTableRowCell?.tableCellText ?? ''
  activeTableCellEditor.isSyncingWithNote = true
  try {
    tableCellEditorView.dispatch({
      changes: { from: 0, to: cellEditorText.length, insert: noteCellText },
      selection: { anchor: Math.min(tableCellEditorView.state.selection.main.head, noteCellText.length) },
    })
  } finally {
    activeTableCellEditor.isSyncingWithNote = false
  }
}

export function closePapelizMdViewTableCellEditor(): void {
  const activeTableCellEditor = activePapelizMdViewTableCellEditor
  if (activeTableCellEditor === null) return
  activePapelizMdViewTableCellEditor = null
  const { noteEditorView, tableBlockElement, tableCellElement, tableCellAddress, tableCellEditorView, tableCellEditorHost } = activeTableCellEditor
  const tableInNote = readPapelizMdViewTableOfElement(noteEditorView, tableBlockElement)
  const tableCellInNote = tableInNote === null ? null : readTableCellInNote(noteEditorView, tableInNote, tableCellAddress)
  tableCellEditorView.destroy()
  tableCellElement.classList.remove(papelizMdViewTableCellEditingClassName)
  tableCellEditorHost.renderTableCellContents(tableCellElement, tableCellInNote?.tableRowCell?.tableCellText ?? '')
}

// Leaves the table for the note: to the line above it, or below it (a new line when it is the note's
// last), with the note's own cursor.
function leaveTableForNote(activeTableCellEditor: PapelizMdViewActiveTableCellEditor, isLeavingBelow: boolean): boolean {
  const { noteEditorView, tableBlockElement } = activeTableCellEditor
  const tableInNote = readPapelizMdViewTableOfElement(noteEditorView, tableBlockElement)
  closePapelizMdViewTableCellEditor()
  noteEditorView.focus()
  if (tableInNote === null) return true
  const noteDocument = noteEditorView.state.doc
  if (isLeavingBelow) {
    if (tableInNote.tableLastLineNumber < noteDocument.lines) {
      noteEditorView.dispatch({ selection: { anchor: noteDocument.line(tableInNote.tableLastLineNumber + 1).from }, scrollIntoView: true, userEvent: 'select' })
    } else {
      noteEditorView.dispatch({ changes: { from: tableInNote.tableTo, insert: noteEditorView.state.lineBreak }, selection: { anchor: tableInNote.tableTo + 1 }, scrollIntoView: true, userEvent: 'input' })
    }
    return true
  }
  if (tableInNote.tableFirstLineNumber > 1) {
    noteEditorView.dispatch({ selection: { anchor: noteDocument.line(tableInNote.tableFirstLineNumber - 1).to }, scrollIntoView: true, userEvent: 'select' })
  }
  return true
}

// The note's MD View gives its table cell host here, so code outside MD View (the note's Insert row)
// can open a cell of a table it just put in. A note in MD Code has none.
export const papelizMdViewTableCellEditorHostFacet = Facet.define<PapelizMdViewTableCellEditorHost, PapelizMdViewTableCellEditorHost | null>({
  combine: (tableCellEditorHosts) => tableCellEditorHosts[0] ?? null,
})

// Opens a cell of a table drawn in MD View; false when the note isn't in MD View or the table isn't drawn.
export function openPapelizMdViewTableCellFromOutside(
  noteEditorView: EditorView,
  tableFrom: number,
  tableCellAddress: PapelizMdViewTableCellAddress,
  cursorPlacement: PapelizMdViewTableCellCursorPlacement,
): boolean {
  const tableCellEditorHost = noteEditorView.state.facet(papelizMdViewTableCellEditorHostFacet)
  if (tableCellEditorHost === null || findPapelizMdViewTableBlockElement(noteEditorView, tableFrom) === null) return false
  openPapelizMdViewTableCellAt(noteEditorView, tableFrom, tableCellAddress, tableCellEditorHost, cursorPlacement)
  return true
}

// The cell `tableCellAddress` of the table starting at `tableFrom`, opened once the table is drawn again.
export function openPapelizMdViewTableCellAt(
  noteEditorView: EditorView,
  tableFrom: number,
  tableCellAddress: PapelizMdViewTableCellAddress,
  tableCellEditorHost: PapelizMdViewTableCellEditorHost,
  cursorPlacement: PapelizMdViewTableCellCursorPlacement,
): void {
  const tableBlockElement = findPapelizMdViewTableBlockElement(noteEditorView, tableFrom)
  if (tableBlockElement === null) {
    noteEditorView.focus()
    return
  }
  openPapelizMdViewTableCellEditor({ noteEditorView, tableBlockElement, tableCellAddress, tableCellEditorHost, cursorPlacement })
}

function moveToTableCell(activeTableCellEditor: PapelizMdViewActiveTableCellEditor, tableCellAddress: PapelizMdViewTableCellAddress, cursorPlacement: PapelizMdViewTableCellCursorPlacement): boolean {
  const { noteEditorView, tableBlockElement, tableCellEditorHost } = activeTableCellEditor
  openPapelizMdViewTableCellEditor({ noteEditorView, tableBlockElement, tableCellAddress, tableCellEditorHost, cursorPlacement })
  return true
}

// A new empty row at the table's end, then the cursor in its cell at `tableColumnIndex`.
function addTableRowAndMoveThere(activeTableCellEditor: PapelizMdViewActiveTableCellEditor, tableColumnIndex: number): boolean {
  const { noteEditorView, tableBlockElement, tableCellEditorHost } = activeTableCellEditor
  const tableInNote = readPapelizMdViewTableOfElement(noteEditorView, tableBlockElement)
  if (tableInNote === null) return true
  const addedRowLineIndex = countTableLines(tableInNote)
  closePapelizMdViewTableCellEditor()
  replacePapelizMdViewTableText(noteEditorView, tableInNote, insertPapelizMarkdownTableRow(tableInNote.tableMarkdownText, addedRowLineIndex), 'input.table-row')
  openPapelizMdViewTableCellAt(noteEditorView, tableInNote.tableFrom, { tableLineIndex: addedRowLineIndex, tableColumnIndex }, tableCellEditorHost, 'start')
  return true
}

function nextRowLineIndex(tableLineIndex: number): number {
  return tableLineIndex === papelizMarkdownTableHeaderLineIndex ? papelizMarkdownTableFirstBodyLineIndex : tableLineIndex + 1
}

function previousRowLineIndex(tableLineIndex: number): number | null {
  if (tableLineIndex === papelizMarkdownTableHeaderLineIndex) return null
  return tableLineIndex === papelizMarkdownTableFirstBodyLineIndex ? papelizMarkdownTableHeaderLineIndex : tableLineIndex - 1
}

function moveToNeighborTableCell(activeTableCellEditor: PapelizMdViewActiveTableCellEditor, isMovingForward: boolean, isAddingRowAtEnd: boolean): boolean {
  const tableInNote = readPapelizMdViewTableOfElement(activeTableCellEditor.noteEditorView, activeTableCellEditor.tableBlockElement)
  if (tableInNote === null) return true
  const tableColumnCount = countTableColumns(tableInNote)
  const { tableLineIndex, tableColumnIndex } = activeTableCellEditor.tableCellAddress
  if (isMovingForward) {
    if (tableColumnIndex + 1 < tableColumnCount) return moveToTableCell(activeTableCellEditor, { tableLineIndex, tableColumnIndex: tableColumnIndex + 1 }, 'start')
    const followingRowLineIndex = nextRowLineIndex(tableLineIndex)
    if (followingRowLineIndex < countTableLines(tableInNote)) return moveToTableCell(activeTableCellEditor, { tableLineIndex: followingRowLineIndex, tableColumnIndex: 0 }, 'start')
    return isAddingRowAtEnd ? addTableRowAndMoveThere(activeTableCellEditor, 0) : true
  }
  if (tableColumnIndex > 0) return moveToTableCell(activeTableCellEditor, { tableLineIndex, tableColumnIndex: tableColumnIndex - 1 }, 'end')
  const precedingRowLineIndex = previousRowLineIndex(tableLineIndex)
  if (precedingRowLineIndex === null) return true
  return moveToTableCell(activeTableCellEditor, { tableLineIndex: precedingRowLineIndex, tableColumnIndex: tableColumnCount - 1 }, 'end')
}

// Up and Down from a cell's first or last line, and Enter: the cell above or below. Past the table,
// Up and Down leave it; Enter on the last row adds a row.
function moveToTableCellAboveOrBelow(activeTableCellEditor: PapelizMdViewActiveTableCellEditor, isMovingDown: boolean, isAddingRowAtEnd: boolean): boolean {
  const tableInNote = readPapelizMdViewTableOfElement(activeTableCellEditor.noteEditorView, activeTableCellEditor.tableBlockElement)
  if (tableInNote === null) return true
  const { tableLineIndex, tableColumnIndex } = activeTableCellEditor.tableCellAddress
  if (isMovingDown) {
    const followingRowLineIndex = nextRowLineIndex(tableLineIndex)
    if (followingRowLineIndex < countTableLines(tableInNote)) return moveToTableCell(activeTableCellEditor, { tableLineIndex: followingRowLineIndex, tableColumnIndex }, 'end')
    return isAddingRowAtEnd ? addTableRowAndMoveThere(activeTableCellEditor, tableColumnIndex) : leaveTableForNote(activeTableCellEditor, true)
  }
  const precedingRowLineIndex = previousRowLineIndex(tableLineIndex)
  if (precedingRowLineIndex === null) return leaveTableForNote(activeTableCellEditor, false)
  return moveToTableCell(activeTableCellEditor, { tableLineIndex: precedingRowLineIndex, tableColumnIndex }, 'end')
}

function isCursorOnCellEdgeLine(tableCellEditorView: EditorView, isLastLine: boolean): boolean {
  const mainSelection = tableCellEditorView.state.selection.main
  if (!mainSelection.empty) return false
  const cursorCoordinates = tableCellEditorView.coordsAtPos(mainSelection.head)
  const edgeCoordinates = tableCellEditorView.coordsAtPos(isLastLine ? tableCellEditorView.state.doc.length : 0)
  if (cursorCoordinates === null || edgeCoordinates === null) return true
  return Math.abs(cursorCoordinates.top - edgeCoordinates.top) < 2
}

// Undo and Redo in a cell are the note's, so a cell's typing and the table's other changes undo in order.
function runNoteHistoryCommand(activeTableCellEditor: PapelizMdViewActiveTableCellEditor, noteHistoryCommand: (noteEditorView: EditorView) => boolean): boolean {
  noteHistoryCommand(activeTableCellEditor.noteEditorView)
  if (activePapelizMdViewTableCellEditor === activeTableCellEditor) syncPapelizMdViewTableCellEditorFromNote()
  else activeTableCellEditor.noteEditorView.focus()
  return true
}

function createTableCellEditorExtensions(tableCellEditorHost: PapelizMdViewTableCellEditorHost, readActiveTableCellEditor: () => PapelizMdViewActiveTableCellEditor): Extension {
  return [
    Prec.highest(
      keymap.of([
        { key: 'Tab', run: () => moveToNeighborTableCell(readActiveTableCellEditor(), true, true) },
        { key: 'Shift-Tab', run: () => moveToNeighborTableCell(readActiveTableCellEditor(), false, false) },
        { key: 'Enter', run: () => moveToTableCellAboveOrBelow(readActiveTableCellEditor(), true, true) },
        { key: 'Escape', run: () => leaveTableForNote(readActiveTableCellEditor(), true) },
        {
          key: 'ArrowUp',
          run: (tableCellEditorView) => isCursorOnCellEdgeLine(tableCellEditorView, false) && moveToTableCellAboveOrBelow(readActiveTableCellEditor(), false, false),
        },
        {
          key: 'ArrowDown',
          run: (tableCellEditorView) => isCursorOnCellEdgeLine(tableCellEditorView, true) && moveToTableCellAboveOrBelow(readActiveTableCellEditor(), true, false),
        },
        {
          key: 'ArrowLeft',
          run: (tableCellEditorView) =>
            tableCellEditorView.state.selection.main.empty && tableCellEditorView.state.selection.main.head === 0 && moveToNeighborTableCell(readActiveTableCellEditor(), false, false),
        },
        {
          key: 'ArrowRight',
          run: (tableCellEditorView) =>
            tableCellEditorView.state.selection.main.empty &&
            tableCellEditorView.state.selection.main.head === tableCellEditorView.state.doc.length &&
            moveToNeighborTableCell(readActiveTableCellEditor(), true, false),
        },
        { key: 'Mod-z', run: () => runNoteHistoryCommand(readActiveTableCellEditor(), undo) },
        { key: 'Mod-y', run: () => runNoteHistoryCommand(readActiveTableCellEditor(), redo) },
        { key: 'Mod-Shift-z', run: () => runNoteHistoryCommand(readActiveTableCellEditor(), redo) },
      ]),
    ),
    // One line: a line break pasted or dropped in becomes a space.
    EditorState.transactionFilter.of((transaction) => {
      if (!transaction.docChanged || transaction.newDoc.lines === 1) return transaction
      const singleLineChanges: Array<{ from: number; to: number; insert: string }> = []
      transaction.changes.iterChanges((changedFromA, changedToA, _changedFromB, _changedToB, insertedText) => {
        singleLineChanges.push({ from: changedFromA, to: changedToA, insert: insertedText.toString().replace(/\n/g, ' ') })
      })
      return { changes: singleLineChanges, selection: transaction.selection, scrollIntoView: transaction.scrollIntoView, userEvent: transaction.annotation(Transaction.userEvent) }
    }),
    EditorView.updateListener.of((viewUpdate) => {
      const activeTableCellEditor = readActiveTableCellEditor()
      if (!viewUpdate.docChanged || activeTableCellEditor.isSyncingWithNote) return
      const typedUserEvent = viewUpdate.transactions.map((transaction) => transaction.annotation(Transaction.userEvent)).find((userEvent) => userEvent !== undefined)
      writeTableCellEditToNote(activeTableCellEditor, typedUserEvent ?? 'input')
    }),
    markdown({ base: markdownLanguage, extensions: [papelizNoteEditorWikilinkSyntax, papelizMdViewTableCellBlockParsersRemoved], addKeymap: false }),
    tableCellEditorHost.createTableCellPresentation(),
    papelizNoteFormattingKeymapExtension,
    keymap.of(defaultKeymap),
    drawSelection(),
    EditorView.lineWrapping,
    EditorView.contentAttributes.of({ 'aria-label': 'Table cell', spellcheck: 'true', autocorrect: 'on' }),
    EditorView.editorAttributes.of({ class: 'cm-papeliz-md-view-table-cell-editor' }),
    EditorView.domEventHandlers({
      // Leaving the cell for anything outside it closes the cell; the table's own menu keeps it open.
      focusout: (focusEvent) => {
        const focusedNext = focusEvent.relatedTarget
        if (focusedNext instanceof Element && (focusedNext.closest('.cm-papeliz-md-view-table-cell-editor') !== null || focusedNext.closest('[data-papeliz-table-cell-menu]') !== null)) {
          return false
        }
        const activeTableCellEditor = activePapelizMdViewTableCellEditor
        queueMicrotask(() => {
          if (activeTableCellEditor === null || activePapelizMdViewTableCellEditor !== activeTableCellEditor) return
          if (activeTableCellEditor.tableCellEditorView.hasFocus) return
          const focusedElement = document.activeElement
          if (focusedElement !== null && focusedElement.closest('[data-papeliz-table-cell-menu]') !== null) return
          closePapelizMdViewTableCellEditor()
        })
        return false
      },
      // Shift+right-click keeps the browser's menu, with its spelling suggestions.
      contextmenu: (contextMenuEvent) => {
        if (contextMenuEvent.shiftKey) return false
        contextMenuEvent.preventDefault()
        const activeTableCellEditor = readActiveTableCellEditor()
        const isOpenedFromKeyboard = contextMenuEvent.button !== 2
        const cursorCoordinates = activeTableCellEditor.tableCellEditorView.coordsAtPos(activeTableCellEditor.tableCellEditorView.state.selection.main.head)
        activeTableCellEditor.tableCellEditorHost.openTableCellMenu(
          activeTableCellEditor.noteEditorView,
          activeTableCellEditor.tableBlockElement,
          activeTableCellEditor.tableCellAddress,
          isOpenedFromKeyboard ? (cursorCoordinates?.left ?? 0) : contextMenuEvent.clientX,
          isOpenedFromKeyboard ? (cursorCoordinates?.bottom ?? 0) : contextMenuEvent.clientY,
        )
        return true
      },
    }),
  ]
}

export function openPapelizMdViewTableCellEditor(tableCellEditorRequest: {
  noteEditorView: EditorView
  tableBlockElement: HTMLElement
  tableCellAddress: PapelizMdViewTableCellAddress
  tableCellEditorHost: PapelizMdViewTableCellEditorHost
  cursorPlacement: PapelizMdViewTableCellCursorPlacement
}): boolean {
  const { noteEditorView, tableBlockElement, tableCellAddress, tableCellEditorHost, cursorPlacement } = tableCellEditorRequest
  if (noteEditorView.state.readOnly) return false
  const openTableCellEditor = activePapelizMdViewTableCellEditor
  if (openTableCellEditor?.tableBlockElement === tableBlockElement && openTableCellEditor.tableCellAddress.tableLineIndex === tableCellAddress.tableLineIndex && openTableCellEditor.tableCellAddress.tableColumnIndex === tableCellAddress.tableColumnIndex) {
    openTableCellEditor.tableCellEditorView.focus()
    return true
  }
  closePapelizMdViewTableCellEditor()
  const tableCellElement = findPapelizMdViewTableCellElement(tableBlockElement, tableCellAddress)
  const tableInNote = readPapelizMdViewTableOfElement(noteEditorView, tableBlockElement)
  if (tableCellElement === null || tableInNote === null) return false
  const tableCellText = readTableCellInNote(noteEditorView, tableInNote, tableCellAddress)?.tableRowCell?.tableCellText ?? ''

  // The cell editor's own handlers run only after it exists, so they read it from here.
  let createdTableCellEditor: PapelizMdViewActiveTableCellEditor | null = null
  const readActiveTableCellEditor = () => {
    if (createdTableCellEditor === null) throw new Error('The table cell editor is not ready.')
    return createdTableCellEditor
  }
  const tableCellEditorView = new EditorView({
    state: EditorState.create({ doc: tableCellText, extensions: createTableCellEditorExtensions(tableCellEditorHost, readActiveTableCellEditor) }),
  })
  createdTableCellEditor = { noteEditorView, tableBlockElement, tableCellElement, tableCellAddress, tableCellEditorView, tableCellEditorHost, isSyncingWithNote: false }
  activePapelizMdViewTableCellEditor = createdTableCellEditor

  tableCellElement.classList.add(papelizMdViewTableCellEditingClassName)
  tableCellElement.replaceChildren(tableCellEditorView.dom)
  tableCellEditorView.focus()
  let cursorPosition = tableCellText.length
  if (cursorPlacement === 'start') cursorPosition = 0
  else if (cursorPlacement !== 'end') {
    cursorPosition = tableCellEditorView.posAtCoords({ x: cursorPlacement.pointerClientX, y: cursorPlacement.pointerClientY }) ?? tableCellText.length
  }
  tableCellEditorView.dispatch({ selection: { anchor: cursorPosition }, scrollIntoView: true, userEvent: 'select' })
  return true
}
