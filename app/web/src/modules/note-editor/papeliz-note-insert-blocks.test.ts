import { describe, expect, it } from 'vitest'
import type { PapelizInlineMarkdownTextChange } from './papeliz-note-inline-formatting'
import {
  findPapelizNoteFrontMatterEndOffset,
  insertPapelizBlockAfterCursorLine,
  insertPapelizNoteCodeBlock,
  insertPapelizNoteMermaidDiagram,
  insertPapelizNoteTable,
  papelizNoteInsertedTableMarkdown,
  papelizNoteStarterMermaidFlowchartSource,
} from './papeliz-note-insert-blocks'

// Applies changes given against the same text, from the last to the first.
function applyTextChanges(noteText: string, textChanges: PapelizInlineMarkdownTextChange[]): string {
  return [...textChanges]
    .sort((firstChange, secondChange) => secondChange.changeFrom - firstChange.changeFrom)
    .reduce((changedText, textChange) => `${changedText.slice(0, textChange.changeFrom)}${textChange.insertedText}${changedText.slice(textChange.changeTo)}`, noteText)
}

describe('Where a block goes in a note', () => {
  it('puts a block on lines of its own after the cursor’s line', () => {
    const pictureLink = '![Fox](Attachments/fox.png)'
    expect(insertPapelizBlockAfterCursorLine('Hello there\nWorld', 3, pictureLink).editedVaultNoteText).toBe(`Hello there\n\n${pictureLink}\n\nWorld`)
    expect(insertPapelizBlockAfterCursorLine('Hello\n\nWorld', 2, pictureLink).editedVaultNoteText).toBe(`Hello\n\n${pictureLink}\n\nWorld`)
    expect(insertPapelizBlockAfterCursorLine('A\n\nB', 2, pictureLink).editedVaultNoteText).toBe(`A\n\n${pictureLink}\n\nB`)
    expect(insertPapelizBlockAfterCursorLine('', 0, pictureLink).editedVaultNoteText).toBe(`${pictureLink}\n`)
    const endInsertion = insertPapelizBlockAfterCursorLine('Last line', null, pictureLink)
    expect(endInsertion.editedVaultNoteText).toBe(`Last line\n\n${pictureLink}\n`)
    expect(endInsertion.insertedAtTextOffset).toBe('Last line'.length)
    expect(endInsertion.insertedNoteText).toBe(`\n\n${pictureLink}\n`)
  })

  it('never puts a block inside the note’s front matter', () => {
    const pictureLink = '![Fox](Attachments/fox.png)'
    const noteWithFrontMatter = '---\ntags: [trip]\n---\n# Trip\n\nDay one.'
    expect(insertPapelizBlockAfterCursorLine(noteWithFrontMatter, 0, pictureLink).editedVaultNoteText).toBe(`---\ntags: [trip]\n---\n\n${pictureLink}\n\n# Trip\n\nDay one.`)
    expect(insertPapelizBlockAfterCursorLine(noteWithFrontMatter, noteWithFrontMatter.indexOf('Day'), pictureLink).editedVaultNoteText).toBe(
      `---\ntags: [trip]\n---\n# Trip\n\nDay one.\n\n${pictureLink}\n`,
    )
    expect(findPapelizNoteFrontMatterEndOffset('# No front matter\n---\n')).toBe(0)
    expect(findPapelizNoteFrontMatterEndOffset('---\nnot closed')).toBe(0)
  })
})

describe('The Insert row', () => {
  it('puts a three-column table after the line, with the cursor in its first header cell', () => {
    const noteText = 'Shopping\nNext line'
    const tableInsertion = insertPapelizNoteTable(noteText, 3)
    const insertedNoteText = applyTextChanges(noteText, [tableInsertion.blockTextChange])
    expect(insertedNoteText).toBe(`Shopping\n\n${papelizNoteInsertedTableMarkdown}\n\nNext line`)
    expect(insertedNoteText.slice(tableInsertion.insertedBlockFrom).startsWith(papelizNoteInsertedTableMarkdown)).toBe(true)
    expect(insertedNoteText.slice(tableInsertion.cursorPositionAfterInsertion - 2, tableInsertion.cursorPositionAfterInsertion + 2)).toBe('|  |')
  })

  it('wraps the selected lines in a code block, whole lines, keeping them selected', () => {
    const noteText = 'Intro\nlet total = 1\ntotal += 2\nAfter'
    const codeBlockInsertion = insertPapelizNoteCodeBlock(noteText, noteText.indexOf('total ='), noteText.indexOf('+= 2'))
    const wrappedNoteText = applyTextChanges(noteText, codeBlockInsertion.codeBlockTextChanges)
    expect(wrappedNoteText).toBe('Intro\n```\nlet total = 1\ntotal += 2\n```\nAfter')
    expect(wrappedNoteText.slice(codeBlockInsertion.selectionAnchorAfterInsertion, codeBlockInsertion.selectionHeadAfterInsertion)).toBe('let total = 1\ntotal += 2')
  })

  it('stops at the line before when a selection ends at the start of a line', () => {
    const noteText = 'one\ntwo\nthree'
    const codeBlockInsertion = insertPapelizNoteCodeBlock(noteText, 0, 'one\n'.length)
    expect(applyTextChanges(noteText, codeBlockInsertion.codeBlockTextChanges)).toBe('```\none\n```\ntwo\nthree')
  })

  it('uses a longer fence when the code holds backticks of its own', () => {
    const noteText = 'Use ```js like this'
    const codeBlockInsertion = insertPapelizNoteCodeBlock(noteText, 0, noteText.length)
    expect(applyTextChanges(noteText, codeBlockInsertion.codeBlockTextChanges)).toBe('````\nUse ```js like this\n````')
  })

  it('puts an empty code block after the line when nothing is selected, with the cursor inside', () => {
    const noteText = 'Steps\nMore'
    const codeBlockInsertion = insertPapelizNoteCodeBlock(noteText, 2, 2)
    const insertedNoteText = applyTextChanges(noteText, codeBlockInsertion.codeBlockTextChanges)
    expect(insertedNoteText).toBe('Steps\n\n```\n\n```\n\nMore')
    expect(codeBlockInsertion.selectionAnchorAfterInsertion).toBe('Steps\n\n```\n'.length)
    expect(codeBlockInsertion.selectionHeadAfterInsertion).toBe(codeBlockInsertion.selectionAnchorAfterInsertion)
  })

  it('never wraps the front matter: a selection there gets an empty block after it', () => {
    const noteText = '---\ntags: [code]\n---\nBody'
    const codeBlockInsertion = insertPapelizNoteCodeBlock(noteText, 4, 10)
    expect(applyTextChanges(noteText, codeBlockInsertion.codeBlockTextChanges)).toBe('---\ntags: [code]\n---\n\n```\n\n```\n\nBody')
  })

  it('puts a diagram after the line as a mermaid block, with the cursor on the line after it', () => {
    const noteText = 'Flow\nEnd'
    const diagramInsertion = insertPapelizNoteMermaidDiagram(noteText, 0, `${papelizNoteStarterMermaidFlowchartSource}\n\n`)
    const insertedNoteText = applyTextChanges(noteText, [diagramInsertion.blockTextChange])
    expect(insertedNoteText).toBe(`Flow\n\n\`\`\`mermaid\n${papelizNoteStarterMermaidFlowchartSource}\n\`\`\`\n\nEnd`)
    expect(insertedNoteText.slice(diagramInsertion.cursorPositionAfterInsertion)).toBe('\nEnd')
    const lastLineInsertion = insertPapelizNoteMermaidDiagram('Flow', 0, 'flowchart LR\n  A --> B')
    expect(applyTextChanges('Flow', [lastLineInsertion.blockTextChange]).length).toBe(lastLineInsertion.cursorPositionAfterInsertion)
  })

  it('widens the mermaid code fence when the diagram source contains triple or longer backtick runs', () => {
    const diagramWithTripleBackticks = 'flowchart LR\n  A["Use ```code``` here"] --> B'
    const insertion = insertPapelizNoteMermaidDiagram('Intro', 0, diagramWithTripleBackticks)
    expect(applyTextChanges('Intro', [insertion.blockTextChange])).toBe(
      `Intro\n\n\`\`\`\`mermaid\n${diagramWithTripleBackticks}\n\`\`\`\`\n`,
    )

    const diagramWithFourBackticks = 'flowchart LR\n  A["````nested````"] --> B'
    const widerInsertion = insertPapelizNoteMermaidDiagram('Intro', 0, diagramWithFourBackticks)
    expect(applyTextChanges('Intro', [widerInsertion.blockTextChange])).toBe(
      `Intro\n\n\`\`\`\`\`mermaid\n${diagramWithFourBackticks}\n\`\`\`\`\`\n`,
    )
  })
})
