import { describe, expect, it } from 'vitest'
import {
  countPapelizMarkdownTableColumns,
  deletePapelizMarkdownTableColumn,
  deletePapelizMarkdownTableRow,
  escapePapelizMarkdownTableCellText,
  findPapelizChangedTextRange,
  insertPapelizMarkdownTableColumn,
  insertPapelizMarkdownTableRow,
  readPapelizMarkdownTableColumnAlignmentAt,
  replacePapelizMarkdownTableRowCell,
  setPapelizMarkdownTableColumnAlignment,
} from './papeliz-md-view-table-edits'

const budgetTableText = ['| Item | Cost |', '| --- | ---: |', '| Rent | $900 |', '| Beans | $40 |'].join('\n')

describe('a cell typed in MD View', () => {
  it('escapes its own pipes, keeps a wikilink label’s pipe, and stays on one line', () => {
    expect(escapePapelizMarkdownTableCellText('a | b')).toBe('a \\| b')
    expect(escapePapelizMarkdownTableCellText('[[Hiring|Two baristas]] or |')).toBe('[[Hiring|Two baristas]] or \\|')
    expect(escapePapelizMarkdownTableCellText('already \\| escaped')).toBe('already \\| escaped')
    expect(escapePapelizMarkdownTableCellText('two\nlines')).toBe('two lines')
    expect(escapePapelizMarkdownTableCellText('ends with a space ')).toBe('ends with a space ')
  })

  it('replaces a cell with text where it stands, so the rest of the row keeps its spacing', () => {
    expect(replacePapelizMarkdownTableRowCell('|  Rent   | $900 |', 0, 2, '**Rent**')).toBe('|  **Rent**   | $900 |')
    expect(replacePapelizMarkdownTableRowCell('| Rent | $900 |', 1, 2, '$950 ')).toBe('| Rent | $950  |')
  })

  it('writes the row out again for an empty or missing cell', () => {
    expect(replacePapelizMarkdownTableRowCell('| Rent |  |', 1, 2, '$900')).toBe('| Rent | $900 |')
    expect(replacePapelizMarkdownTableRowCell('| Rent |', 1, 2, '$900')).toBe('| Rent | $900 |')
    expect(replacePapelizMarkdownTableRowCell('| Rent | $900 |', 1, 2, '')).toBe('| Rent |  |')
  })
})

describe('rows and columns', () => {
  it('adds an empty body row, never above the header', () => {
    expect(insertPapelizMarkdownTableRow(budgetTableText, 3).split('\n')).toEqual(['| Item | Cost |', '| --- | ---: |', '| Rent | $900 |', '|  |  |', '| Beans | $40 |'])
    expect(insertPapelizMarkdownTableRow(budgetTableText, 0).split('\n')[2]).toBe('|  |  |')
    expect(insertPapelizMarkdownTableRow(budgetTableText, 99).split('\n').at(-1)).toBe('|  |  |')
  })

  it('deletes a body row, but not the header or the delimiter row', () => {
    expect(deletePapelizMarkdownTableRow(budgetTableText, 2)?.split('\n')).toEqual(['| Item | Cost |', '| --- | ---: |', '| Beans | $40 |'])
    expect(deletePapelizMarkdownTableRow(budgetTableText, 0)).toBeNull()
    expect(deletePapelizMarkdownTableRow(budgetTableText, 1)).toBeNull()
  })

  it('adds an empty column with a plain delimiter, keeping each column’s alignment', () => {
    expect(insertPapelizMarkdownTableColumn(budgetTableText, 1).split('\n')).toEqual([
      '| Item |  | Cost |',
      '| --- | --- | ---: |',
      '| Rent |  | $900 |',
      '| Beans |  | $40 |',
    ])
    expect(countPapelizMarkdownTableColumns(insertPapelizMarkdownTableColumn(budgetTableText, 2))).toBe(3)
  })

  it('deletes a column, but keeps the last one', () => {
    expect(deletePapelizMarkdownTableColumn(budgetTableText, 0)?.split('\n')).toEqual(['| Cost |', '| ---: |', '| $900 |', '| $40 |'])
    expect(deletePapelizMarkdownTableColumn('| Only |\n| --- |\n| one |', 0)).toBeNull()
  })

  it('fills short rows to the header’s width when the columns change', () => {
    expect(insertPapelizMarkdownTableColumn('| a | b |\n| --- | --- |\n| 1 |', 2).split('\n')[2]).toBe('| 1 |  |  |')
  })

  it('sets a column’s alignment in the delimiter row alone', () => {
    const centeredTableText = setPapelizMarkdownTableColumnAlignment(budgetTableText, 0, 'center')
    expect(centeredTableText.split('\n')).toEqual(['| Item | Cost |', '| :---: | ---: |', '| Rent | $900 |', '| Beans | $40 |'])
    expect(readPapelizMarkdownTableColumnAlignmentAt(centeredTableText, 0)).toBe('center')
    expect(readPapelizMarkdownTableColumnAlignmentAt(setPapelizMarkdownTableColumnAlignment(centeredTableText, 1, null), 1)).toBeNull()
  })
})

describe('the shortest change between two texts', () => {
  it('keeps what both share at either end', () => {
    expect(findPapelizChangedTextRange('| Rent | $900 |', '| Rent | $950 |')).toEqual({ changedFrom: 11, changedTo: 12, insertedText: '5' })
    expect(findPapelizChangedTextRange('abc', 'abc')).toBeNull()
    expect(findPapelizChangedTextRange('aaa', 'aaaa')).toEqual({ changedFrom: 3, changedTo: 3, insertedText: 'a' })
  })
})
