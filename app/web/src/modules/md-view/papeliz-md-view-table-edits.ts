import { readPapelizMarkdownTableColumnAlignment, splitPapelizMarkdownTableRow, type PapelizMdViewTableColumnAlignment } from './papeliz-md-view-table-model'

// The changes MD View's table makes to a GitHub-flavored Markdown table's text, cell by cell and row
// by row:
//
//   | Item | Cost |      line 0, the header row
//   | --- | ---: |      line 1, the delimiter row, which holds each column's alignment
//   | Rent | $900 |     line 2 on, the body rows
//
// A cell keeps the Markdown it was typed with. A `|` typed in a cell is written `\|`, except inside a
// `[[wikilink|label]]`, whose `|` stays as it is, as the table's reader expects.

export const papelizMarkdownTableHeaderLineIndex = 0
export const papelizMarkdownTableFirstBodyLineIndex = 2

// A cell's text as it goes into the row: one line, with its own `|`s escaped.
export function escapePapelizMarkdownTableCellText(tableCellText: string): string {
  const singleLineCellText = tableCellText.replace(/\r?\n/g, ' ')
  let escapedCellText = ''
  for (let characterIndex = 0; characterIndex < singleLineCellText.length; characterIndex += 1) {
    if (singleLineCellText.startsWith('[[', characterIndex)) {
      const wikilinkCloseIndex = singleLineCellText.indexOf(']]', characterIndex + 2)
      if (wikilinkCloseIndex !== -1 && !singleLineCellText.slice(characterIndex + 2, wikilinkCloseIndex).includes('[')) {
        escapedCellText += singleLineCellText.slice(characterIndex, wikilinkCloseIndex + 2)
        characterIndex = wikilinkCloseIndex + 1
        continue
      }
    }
    const cellCharacter = singleLineCellText.charAt(characterIndex)
    if (cellCharacter === '\\' && characterIndex + 1 < singleLineCellText.length) {
      escapedCellText += singleLineCellText.slice(characterIndex, characterIndex + 2)
      characterIndex += 1
      continue
    }
    escapedCellText += cellCharacter === '|' ? '\\|' : cellCharacter
  }
  // Spaces at either end stay, so a space typed last is still there for the next word; the table's
  // reader trims them.
  return escapedCellText
}

// Each cell's Markdown as written in the row, escapes and all.
function readPapelizMarkdownTableRowCellSources(tableRowText: string): string[] {
  return splitPapelizMarkdownTableRow(tableRowText).map((tableRowCell) => tableRowText.slice(tableRowCell.tableCellSourceFrom, tableRowCell.tableCellSourceTo))
}

function formatPapelizMarkdownTableRow(tableCellSources: readonly string[]): string {
  return `| ${tableCellSources.join(' | ')} |`
}

function fitCellSourcesToColumns(tableCellSources: readonly string[], tableColumnCount: number): string[] {
  return Array.from({ length: tableColumnCount }, (_unusedValue, tableColumnIndex) => tableCellSources[tableColumnIndex] ?? '')
}

export function countPapelizMarkdownTableColumns(tableMarkdownText: string): number {
  return splitPapelizMarkdownTableRow(tableMarkdownText.split('\n')[papelizMarkdownTableHeaderLineIndex] ?? '').length
}

// The row with one cell's Markdown replaced. A cell that has text is replaced where it stands, so the
// rest of the row keeps its spacing; an empty or missing cell has the row written out again.
export function replacePapelizMarkdownTableRowCell(tableRowText: string, tableColumnIndex: number, tableColumnCount: number, tableCellSource: string): string {
  const tableRowCells = splitPapelizMarkdownTableRow(tableRowText)
  const replacedRowCell = tableRowCells[tableColumnIndex]
  if (replacedRowCell !== undefined && replacedRowCell.tableCellText !== '' && tableCellSource !== '') {
    return tableRowText.slice(0, replacedRowCell.tableCellSourceFrom) + tableCellSource + tableRowText.slice(replacedRowCell.tableCellSourceTo)
  }
  const tableCellSources = fitCellSourcesToColumns(readPapelizMarkdownTableRowCellSources(tableRowText), Math.max(tableColumnCount, tableColumnIndex + 1))
  tableCellSources[tableColumnIndex] = tableCellSource
  return formatPapelizMarkdownTableRow(tableCellSources)
}

// An empty body row, at `insertAtTableLineIndex` (the header and delimiter rows stay first).
export function insertPapelizMarkdownTableRow(tableMarkdownText: string, insertAtTableLineIndex: number): string {
  const tableLines = tableMarkdownText.split('\n')
  const tableColumnCount = countPapelizMarkdownTableColumns(tableMarkdownText)
  const insertedLineIndex = Math.min(Math.max(insertAtTableLineIndex, papelizMarkdownTableFirstBodyLineIndex), tableLines.length)
  tableLines.splice(insertedLineIndex, 0, formatPapelizMarkdownTableRow(fitCellSourcesToColumns([], tableColumnCount)))
  return tableLines.join('\n')
}

// Only a body row can go; the header row is the table's own.
export function deletePapelizMarkdownTableRow(tableMarkdownText: string, deletedTableLineIndex: number): string | null {
  const tableLines = tableMarkdownText.split('\n')
  if (deletedTableLineIndex < papelizMarkdownTableFirstBodyLineIndex || deletedTableLineIndex >= tableLines.length) return null
  tableLines.splice(deletedTableLineIndex, 1)
  return tableLines.join('\n')
}

function delimiterCellSource(tableColumnAlignment: PapelizMdViewTableColumnAlignment): string {
  if (tableColumnAlignment === 'center') return ':---:'
  if (tableColumnAlignment === 'right') return '---:'
  if (tableColumnAlignment === 'left') return ':---'
  return '---'
}

// Every row written out again with its cells changed by `changeRowCells`, the delimiter row included.
function rewritePapelizMarkdownTableColumns(
  tableMarkdownText: string,
  changeRowCells: (tableCellSources: string[], tableLineIndex: number) => string[],
): string {
  const tableColumnCount = countPapelizMarkdownTableColumns(tableMarkdownText)
  return tableMarkdownText
    .split('\n')
    .map((tableLineText, tableLineIndex) => {
      if (tableLineText.trim() === '') return tableLineText
      const tableCellSources = fitCellSourcesToColumns(readPapelizMarkdownTableRowCellSources(tableLineText), tableColumnCount)
      return formatPapelizMarkdownTableRow(changeRowCells(tableCellSources, tableLineIndex))
    })
    .join('\n')
}

// An empty column at `insertAtColumnIndex`, aligned by default.
export function insertPapelizMarkdownTableColumn(tableMarkdownText: string, insertAtColumnIndex: number): string {
  return rewritePapelizMarkdownTableColumns(tableMarkdownText, (tableCellSources, tableLineIndex) => {
    tableCellSources.splice(Math.min(Math.max(insertAtColumnIndex, 0), tableCellSources.length), 0, tableLineIndex === 1 ? delimiterCellSource(null) : '')
    return tableCellSources
  })
}

// A table keeps at least one column.
export function deletePapelizMarkdownTableColumn(tableMarkdownText: string, deletedColumnIndex: number): string | null {
  const tableColumnCount = countPapelizMarkdownTableColumns(tableMarkdownText)
  if (tableColumnCount <= 1 || deletedColumnIndex < 0 || deletedColumnIndex >= tableColumnCount) return null
  return rewritePapelizMarkdownTableColumns(tableMarkdownText, (tableCellSources) => {
    tableCellSources.splice(deletedColumnIndex, 1)
    return tableCellSources
  })
}

export function readPapelizMarkdownTableColumnAlignmentAt(tableMarkdownText: string, tableColumnIndex: number): PapelizMdViewTableColumnAlignment {
  const tableDelimiterLine = tableMarkdownText.split('\n')[1] ?? ''
  const delimiterCell = splitPapelizMarkdownTableRow(tableDelimiterLine)[tableColumnIndex]
  return delimiterCell === undefined ? null : readPapelizMarkdownTableColumnAlignment(delimiterCell.tableCellText)
}

// The delimiter row alone changes; the cells keep their text.
export function setPapelizMarkdownTableColumnAlignment(tableMarkdownText: string, tableColumnIndex: number, tableColumnAlignment: PapelizMdViewTableColumnAlignment): string {
  const tableLines = tableMarkdownText.split('\n')
  const tableColumnCount = countPapelizMarkdownTableColumns(tableMarkdownText)
  const delimiterCellSources = fitCellSourcesToColumns(readPapelizMarkdownTableRowCellSources(tableLines[1] ?? ''), tableColumnCount).map(
    (delimiterCellSourceText) => (delimiterCellSourceText === '' ? delimiterCellSource(null) : delimiterCellSourceText),
  )
  if (tableColumnIndex < 0 || tableColumnIndex >= tableColumnCount) return tableMarkdownText
  delimiterCellSources[tableColumnIndex] = delimiterCellSource(tableColumnAlignment)
  tableLines[1] = formatPapelizMarkdownTableRow(delimiterCellSources)
  return tableLines.join('\n')
}

// The shortest change that turns `oldText` into `newText`: what they share at both ends stays.
export function findPapelizChangedTextRange(oldText: string, newText: string): { changedFrom: number; changedTo: number; insertedText: string } | null {
  if (oldText === newText) return null
  let sharedStartLength = 0
  const shorterLength = Math.min(oldText.length, newText.length)
  while (sharedStartLength < shorterLength && oldText.charCodeAt(sharedStartLength) === newText.charCodeAt(sharedStartLength)) sharedStartLength += 1
  let sharedEndLength = 0
  while (
    sharedEndLength < shorterLength - sharedStartLength &&
    oldText.charCodeAt(oldText.length - 1 - sharedEndLength) === newText.charCodeAt(newText.length - 1 - sharedEndLength)
  ) {
    sharedEndLength += 1
  }
  return { changedFrom: sharedStartLength, changedTo: oldText.length - sharedEndLength, insertedText: newText.slice(sharedStartLength, newText.length - sharedEndLength) }
}
