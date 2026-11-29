import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { syntaxTree } from '@codemirror/language'
import { EditorState } from '@codemirror/state'
import { describe, expect, it } from 'vitest'
import { buildPapelizMdViewMermaidDiagramReplacementChanges } from './papeliz-md-view-presentation'

function createMarkdownEditorState(noteText: string, isReadOnly = false): EditorState {
  return EditorState.create({
    doc: noteText,
    extensions: [markdown({ base: markdownLanguage }), EditorState.readOnly.of(isReadOnly)],
  })
}

describe('mermaid diagram replacement fences and read-only guard', () => {
  it('refuses diagram replacement changes when the editor state is read-only', () => {
    const readOnlyState = createMarkdownEditorState('```mermaid\nflowchart LR\n  A --> B\n```', true)
    expect(buildPapelizMdViewMermaidDiagramReplacementChanges(readOnlyState, 0, 'flowchart LR\n  A --> C')).toBeNull()
  })

  it('widens enclosing backtick or tilde fences whenever edited diagram source contains a matching fence run', () => {
    const originalNoteText = 'Before\n\n```mermaid\nflowchart LR\n  A --> B\n```\n\nAfter'
    const editorState = createMarkdownEditorState(originalNoteText)
    const diagramFrom = originalNoteText.indexOf('```mermaid')
    const updatedSourceWithBackticks = 'flowchart LR\n  A["```breakout```"] --> B'

    const replacementChanges = buildPapelizMdViewMermaidDiagramReplacementChanges(editorState, diagramFrom, updatedSourceWithBackticks)
    expect(replacementChanges).not.toBeNull()
    const nextState = editorState.update({ changes: replacementChanges! }).state
    const nextNoteText = nextState.doc.toString()
    expect(nextNoteText).toBe(`Before\n\n\`\`\`\`mermaid\n${updatedSourceWithBackticks}\n\`\`\`\`\n\nAfter`)

    // Confirm the updated document still parses as one single FencedCode block containing the backticks.
    const fencedCodeNodes: string[] = []
    for (let topNode = syntaxTree(nextState).topNode.firstChild; topNode !== null; topNode = topNode.nextSibling) {
      if (topNode.name === 'FencedCode') fencedCodeNodes.push(nextState.sliceDoc(topNode.from, topNode.to))
    }
    expect(fencedCodeNodes).toEqual([`\`\`\`\`mermaid\n${updatedSourceWithBackticks}\n\`\`\`\``])

    // Tilde fences widen with tildes too.
    const tildeNoteText = '~~~mermaid\nflowchart TD\n  A --> B\n~~~'
    const tildeState = createMarkdownEditorState(tildeNoteText)
    const updatedSourceWithTildes = 'flowchart TD\n  A["~~~tilde~~~"] --> B'
    const tildeChanges = buildPapelizMdViewMermaidDiagramReplacementChanges(tildeState, 0, updatedSourceWithTildes)
    expect(tildeChanges).not.toBeNull()
    expect(tildeState.update({ changes: tildeChanges! }).state.doc.toString()).toBe(`~~~~mermaid\n${updatedSourceWithTildes}\n~~~~`)
  })
})
