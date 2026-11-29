import type { PapelizInlineMarkdownTextChange } from './papeliz-note-inline-formatting'

// The blocks the note's Insert row puts in (a table, a code block, a diagram), and where a block goes:
// on lines of its own after the line the cursor is on, never inside the note's front matter. Pictures
// from the assistant go in the same way.

export interface PapelizNoteTextInsertion {
  insertedAtTextOffset: number
  insertedNoteText: string
  editedVaultNoteText: string
}

// Where a note's front matter (the `---` block of properties at its top) ends, or 0 when it has none.
export function findPapelizNoteFrontMatterEndOffset(vaultNoteText: string): number {
  const openingLineMatch = /^---[ \t]*\r?\n/.exec(vaultNoteText)
  if (openingLineMatch === null) return 0
  const closingLinePattern = /^(?:---|\.\.\.)[ \t]*$/gm
  closingLinePattern.lastIndex = openingLineMatch[0].length
  const closingLineMatch = closingLinePattern.exec(vaultNoteText)
  return closingLineMatch === null ? 0 : closingLineMatch.index + closingLineMatch[0].length
}

// A block (a picture link, say) put on lines of its own: after the line the cursor is on, with a blank
// line before and after it, so it never splits a sentence, and never inside the front matter. No cursor
// puts it at the end of the note.
export function insertPapelizBlockAfterCursorLine(vaultNoteText: string, cursorTextOffset: number | null, insertedBlockText: string): PapelizNoteTextInsertion {
  const clampedCursorOffset = cursorTextOffset === null ? vaultNoteText.length : Math.max(0, Math.min(cursorTextOffset, vaultNoteText.length))
  const cursorLineEndOffset = vaultNoteText.indexOf('\n', clampedCursorOffset)
  const insertedAtTextOffset = Math.max(cursorLineEndOffset === -1 ? vaultNoteText.length : cursorLineEndOffset, findPapelizNoteFrontMatterEndOffset(vaultNoteText))
  const textBeforeInsertion = vaultNoteText.slice(0, insertedAtTextOffset)
  const textAfterInsertion = vaultNoteText.slice(insertedAtTextOffset)
  const separatorBefore = textBeforeInsertion.length === 0 || textBeforeInsertion.endsWith('\n\n') ? '' : textBeforeInsertion.endsWith('\n') ? '\n' : '\n\n'
  // The text after starts at the cursor line's own line break, which ends the block's line.
  const separatorAfter = textAfterInsertion.length === 0 ? '\n' : textAfterInsertion.startsWith('\n\n') ? '' : '\n'
  const insertedNoteText = `${separatorBefore}${insertedBlockText}${separatorAfter}`
  return { insertedAtTextOffset, insertedNoteText, editedVaultNoteText: `${textBeforeInsertion}${insertedNoteText}${textAfterInsertion}` }
}

// Where an inserted block's own text starts and ends in the note after the insertion.
function locateInsertedBlock(noteTextInsertion: PapelizNoteTextInsertion, insertedBlockText: string): { insertedBlockFrom: number; insertedBlockTo: number } {
  const insertedBlockFrom = noteTextInsertion.insertedAtTextOffset + noteTextInsertion.insertedNoteText.indexOf(insertedBlockText)
  return { insertedBlockFrom, insertedBlockTo: insertedBlockFrom + insertedBlockText.length }
}

export interface PapelizNoteBlockInsertion {
  blockTextChange: PapelizInlineMarkdownTextChange
  insertedBlockFrom: number
  // Where the cursor goes after the insertion.
  cursorPositionAfterInsertion: number
}

// A new table: three empty columns, a header row and two rows, written so that any Markdown app reads it.
export const papelizNoteInsertedTableMarkdown = ['|  |  |  |', '| --- | --- | --- |', '|  |  |  |', '|  |  |  |'].join('\n')

// The cursor lands in the table's first header cell, between its `| ` and ` |`.
export function insertPapelizNoteTable(noteText: string, cursorTextOffset: number): PapelizNoteBlockInsertion {
  const noteTextInsertion = insertPapelizBlockAfterCursorLine(noteText, cursorTextOffset, papelizNoteInsertedTableMarkdown)
  const { insertedBlockFrom } = locateInsertedBlock(noteTextInsertion, papelizNoteInsertedTableMarkdown)
  return {
    blockTextChange: { changeFrom: noteTextInsertion.insertedAtTextOffset, changeTo: noteTextInsertion.insertedAtTextOffset, insertedText: noteTextInsertion.insertedNoteText },
    insertedBlockFrom,
    cursorPositionAfterInsertion: insertedBlockFrom + 2,
  }
}

// A code fence longer than any run of the fence character in the code it holds, so the code can't close it early.
export function buildPapelizCodeBlockFence(codeText: string, fenceCharacter: '`' | '~' = '`'): string {
  let longestFenceRun = 0
  let currentFenceRun = 0
  for (let characterIndex = 0; characterIndex < codeText.length; characterIndex += 1) {
    if (codeText[characterIndex] === fenceCharacter) {
      currentFenceRun += 1
      if (currentFenceRun > longestFenceRun) longestFenceRun = currentFenceRun
    } else {
      currentFenceRun = 0
    }
  }
  return fenceCharacter.repeat(Math.max(3, longestFenceRun + 1))
}

export interface PapelizNoteCodeBlockInsertion {
  codeBlockTextChanges: PapelizInlineMarkdownTextChange[]
  // The selection after the change: the wrapped lines, or the cursor in a new empty block.
  selectionAnchorAfterInsertion: number
  selectionHeadAfterInsertion: number
}

// Selected lines are wrapped in a code block, whole lines from the first selected one to the last.
// With nothing selected (or a selection in the front matter), an empty block goes in after the
// cursor's line with the cursor inside it.
export function insertPapelizNoteCodeBlock(noteText: string, selectionFrom: number, selectionTo: number): PapelizNoteCodeBlockInsertion {
  const frontMatterEndOffset = findPapelizNoteFrontMatterEndOffset(noteText)
  const isSelectionAfterFrontMatter = frontMatterEndOffset === 0 || selectionFrom > frontMatterEndOffset
  const isSelectionWrappable = selectionTo > selectionFrom && isSelectionAfterFrontMatter && noteText.slice(selectionFrom, selectionTo).trim().length > 0
  if (isSelectionWrappable) {
    const wrappedLinesFrom = noteText.lastIndexOf('\n', selectionFrom - 1) + 1
    // A selection that ends at the very start of a line (a whole line selected with its line break)
    // stops at the line before it.
    const lastSelectedOffset = selectionTo > wrappedLinesFrom && noteText[selectionTo - 1] === '\n' ? selectionTo - 1 : selectionTo
    const lineBreakAfterSelection = noteText.indexOf('\n', lastSelectedOffset)
    const wrappedLinesTo = lineBreakAfterSelection === -1 ? noteText.length : lineBreakAfterSelection
    const codeBlockFence = buildPapelizCodeBlockFence(noteText.slice(wrappedLinesFrom, wrappedLinesTo))
    const openingFenceText = `${codeBlockFence}\n`
    return {
      codeBlockTextChanges: [
        { changeFrom: wrappedLinesFrom, changeTo: wrappedLinesFrom, insertedText: openingFenceText },
        { changeFrom: wrappedLinesTo, changeTo: wrappedLinesTo, insertedText: `\n${codeBlockFence}` },
      ],
      selectionAnchorAfterInsertion: wrappedLinesFrom + openingFenceText.length,
      selectionHeadAfterInsertion: wrappedLinesTo + openingFenceText.length,
    }
  }
  const emptyCodeBlockText = '```\n\n```'
  const noteTextInsertion = insertPapelizBlockAfterCursorLine(noteText, selectionTo, emptyCodeBlockText)
  const { insertedBlockFrom } = locateInsertedBlock(noteTextInsertion, emptyCodeBlockText)
  const cursorInsideCodeBlock = insertedBlockFrom + '```\n'.length
  return {
    codeBlockTextChanges: [{ changeFrom: noteTextInsertion.insertedAtTextOffset, changeTo: noteTextInsertion.insertedAtTextOffset, insertedText: noteTextInsertion.insertedNoteText }],
    selectionAnchorAfterInsertion: cursorInsideCodeBlock,
    selectionHeadAfterInsertion: cursorInsideCodeBlock,
  }
}

// What a new diagram's window starts with: a small flowchart to change, in Mermaid.
export const papelizNoteStarterMermaidFlowchartSource = ['flowchart TD', '  A[Start] --> B{A choice}', '  B -->|Yes| C[One way]', '  B -->|No| D[Another way]'].join('\n')

// Pictures from the Media window after the cursor's line, as one block; the cursor goes to the line
// after them.
export function insertPapelizNoteMediaBlock(noteText: string, cursorTextOffset: number, mediaBlockMarkdown: string): PapelizNoteBlockInsertion {
  const noteTextInsertion = insertPapelizBlockAfterCursorLine(noteText, cursorTextOffset, mediaBlockMarkdown)
  const { insertedBlockFrom, insertedBlockTo } = locateInsertedBlock(noteTextInsertion, mediaBlockMarkdown)
  return {
    blockTextChange: { changeFrom: noteTextInsertion.insertedAtTextOffset, changeTo: noteTextInsertion.insertedAtTextOffset, insertedText: noteTextInsertion.insertedNoteText },
    insertedBlockFrom,
    // A line break always follows the block, so the line after it exists.
    cursorPositionAfterInsertion: insertedBlockTo + 1,
  }
}

// A diagram as a fenced mermaid block after the cursor's line; the fence widens past any backtick
// runs in the source so the block never closes early. The cursor goes to the line after it.
export function insertPapelizNoteMermaidDiagram(noteText: string, cursorTextOffset: number, mermaidDiagramSource: string): PapelizNoteBlockInsertion {
  const trimmedMermaidDiagramSource = mermaidDiagramSource.replace(/\s+$/, '')
  const mermaidCodeBlockFence = buildPapelizCodeBlockFence(trimmedMermaidDiagramSource)
  const mermaidDiagramBlockText = `${mermaidCodeBlockFence}mermaid\n${trimmedMermaidDiagramSource}\n${mermaidCodeBlockFence}`
  const noteTextInsertion = insertPapelizBlockAfterCursorLine(noteText, cursorTextOffset, mermaidDiagramBlockText)
  const { insertedBlockFrom, insertedBlockTo } = locateInsertedBlock(noteTextInsertion, mermaidDiagramBlockText)
  return {
    blockTextChange: { changeFrom: noteTextInsertion.insertedAtTextOffset, changeTo: noteTextInsertion.insertedAtTextOffset, insertedText: noteTextInsertion.insertedNoteText },
    insertedBlockFrom,
    // A line break always follows the block's closing fence, so the line after it exists.
    cursorPositionAfterInsertion: insertedBlockTo + 1,
  }
}
