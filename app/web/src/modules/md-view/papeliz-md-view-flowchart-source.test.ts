import { describe, expect, it } from 'vitest'
import {
  addPapelizFlowchartArrow,
  addPapelizFlowchartShape,
  changePapelizFlowchartArrowKind,
  changePapelizFlowchartArrowWords,
  changePapelizFlowchartBoxShape,
  changePapelizFlowchartBoxWords,
  deletePapelizFlowchartArrow,
  deletePapelizFlowchartBox,
  findPapelizFlowchartBoxIdForDrawnElementId,
  readPapelizFlowchart,
} from './papeliz-md-view-flowchart-source'

const choiceFlowchartSource = ['flowchart TD', '  A[Start] --> B{A choice}', '  B -->|Yes| C[One way]', '  B -->|No| D[Another way]'].join('\n')

describe('reading a flowchart', () => {
  it('finds its boxes, their shapes and words, and its arrows with the ids Mermaid draws them under', () => {
    const flowchart = readPapelizFlowchart(choiceFlowchartSource)
    expect(flowchart?.flowchartBoxes).toEqual([
      { flowchartBoxId: 'A', flowchartBoxShapeKind: 'box', flowchartBoxWords: 'Start' },
      { flowchartBoxId: 'B', flowchartBoxShapeKind: 'choice', flowchartBoxWords: 'A choice' },
      { flowchartBoxId: 'C', flowchartBoxShapeKind: 'box', flowchartBoxWords: 'One way' },
      { flowchartBoxId: 'D', flowchartBoxShapeKind: 'box', flowchartBoxWords: 'Another way' },
    ])
    expect(flowchart?.flowchartArrows.map((flowchartArrow) => [flowchartArrow.mermaidFlowchartEdgeId, flowchartArrow.flowchartArrowKind, flowchartArrow.flowchartArrowWords])).toEqual([
      ['L_A_B_0', 'arrow', ''],
      ['L_B_C_0', 'arrow', 'Yes'],
      ['L_B_D_0', 'arrow', 'No'],
    ])
  })

  it('reads every shape and arrow kind the lists offer, and keeps others as they are', () => {
    const flowchart = readPapelizFlowchart(
      [
        'graph LR',
        '  A([Round]) --- B((Circle))',
        '  B -.-> C[(Database)]',
        '  C ==> D[/In or out/]',
        '  D <--> E@{ shape: text, label: "Some words" }',
        '  E -- inner words --> F{{Hexagon}}',
        '  F --o G(Rounded)',
        '  G ~~~ H',
      ].join('\n'),
    )
    expect(flowchart?.flowchartBoxes.map((flowchartBox) => [flowchartBox.flowchartBoxId, flowchartBox.flowchartBoxShapeKind, flowchartBox.flowchartBoxWords])).toEqual([
      ['A', 'round', 'Round'],
      ['B', 'circle', 'Circle'],
      ['C', 'database', 'Database'],
      ['D', 'in-or-out', 'In or out'],
      ['E', 'text', 'Some words'],
      ['F', null, 'Hexagon'],
      ['G', null, 'Rounded'],
      ['H', 'box', 'H'],
    ])
    expect(flowchart?.flowchartArrows.map((flowchartArrow) => [flowchartArrow.flowchartArrowKind, flowchartArrow.isUnseenFlowchartLink, flowchartArrow.flowchartArrowWords])).toEqual([
      ['line', false, ''],
      ['dotted', false, ''],
      ['thick', false, ''],
      ['both-ways', false, ''],
      ['arrow', false, 'inner words'],
      [null, false, ''],
      [null, true, ''],
    ])
  })

  it('numbers a second arrow between the same two boxes as Mermaid does, and reads a chain', () => {
    const flowchart = readPapelizFlowchart('flowchart TD\n  A --> B --> C\n  A --> B')
    expect(flowchart?.flowchartArrows.map((flowchartArrow) => flowchartArrow.mermaidFlowchartEdgeId)).toEqual(['L_A_B_0', 'L_B_C_0', 'L_A_B_2'])
  })

  it('is null for a diagram that isn’t a flowchart, and reads past settings and comments', () => {
    expect(readPapelizFlowchart('sequenceDiagram\n  Alice->>Bob: Hi')).toBeNull()
    expect(readPapelizFlowchart('---\ntitle: Steps\n---\n%% a comment\nflowchart TD\n  A --> B')?.flowchartArrows).toHaveLength(1)
  })

  it('names the box a drawn element stands for, ids with dashes included', () => {
    expect(findPapelizFlowchartBoxIdForDrawnElementId('papeliz-mermaid-diagram-2-flowchart-A-0', 'papeliz-mermaid-diagram-2')).toBe('A')
    expect(findPapelizFlowchartBoxIdForDrawnElementId('papeliz-mermaid-diagram-2-flowchart-my-step-12', 'papeliz-mermaid-diagram-2')).toBe('my-step')
    expect(findPapelizFlowchartBoxIdForDrawnElementId('papeliz-mermaid-diagram-3-flowchart-A-0', 'papeliz-mermaid-diagram-2')).toBeNull()
  })
})

describe('changing a flowchart', () => {
  it('adds a shape after the picked box, joined by an arrow, with an id not yet in use', () => {
    const { mermaidDiagramSource, addedFlowchartBoxId } = addPapelizFlowchartShape(choiceFlowchartSource, { flowchartShapeKind: 'round', afterFlowchartBoxId: 'C', boxWords: 'New step' })
    expect(addedFlowchartBoxId).toBe('E')
    expect(mermaidDiagramSource).toBe(`${choiceFlowchartSource}\n  C --> E([New step])`)
  })

  it('adds a text beside a box by an unseen link, and a shape alone when nothing is picked', () => {
    expect(addPapelizFlowchartShape(choiceFlowchartSource, { flowchartShapeKind: 'text', afterFlowchartBoxId: 'D', boxWords: 'at most "three" times' }).mermaidDiagramSource).toBe(
      `${choiceFlowchartSource}\n  D ~~~ E@{ shape: text, label: "at most #quot;three#quot; times" }`,
    )
    expect(addPapelizFlowchartShape('flowchart TD', { flowchartShapeKind: 'choice', afterFlowchartBoxId: null, boxWords: 'Ready?' }).mermaidDiagramSource).toBe('flowchart TD\n  A{Ready?}')
  })

  it('adds an arrow and gives back its place among the arrows', () => {
    const { mermaidDiagramSource, addedFlowchartArrowIndex } = addPapelizFlowchartArrow(choiceFlowchartSource, { fromFlowchartBoxId: 'C', toFlowchartBoxId: 'D', flowchartArrowKind: 'dotted' })
    expect(mermaidDiagramSource).toBe(`${choiceFlowchartSource}\n  C -.-> D`)
    expect(addedFlowchartArrowIndex).toBe(3)
  })

  it('puts a new line after a subgraph the last line closes, before the styles', () => {
    const subgraphSource = ['flowchart TD', '  subgraph One', '    A --> B', '  end', '  classDef hot fill:#f96'].join('\n')
    expect(addPapelizFlowchartArrow(subgraphSource, { fromFlowchartBoxId: 'B', toFlowchartBoxId: 'A', flowchartArrowKind: 'arrow' }).mermaidDiagramSource).toBe(
      ['flowchart TD', '  subgraph One', '    A --> B', '  end', '    B --> A', '  classDef hot fill:#f96'].join('\n'),
    )
  })

  it('changes a box’s shape and words wherever it’s given them, and leaves other lines alone', () => {
    const twiceGivenSource = 'flowchart TD\n  A[Start] --> B\n  A[Start]:::hot --> C\n  %% keep me'
    expect(changePapelizFlowchartBoxShape(twiceGivenSource, 'A', 'circle')).toBe('flowchart TD\n  A((Start)) --> B\n  A((Start)):::hot --> C\n  %% keep me')
    expect(changePapelizFlowchartBoxWords(twiceGivenSource, 'A', 'Begin [here]')).toBe('flowchart TD\n  A["Begin [here]"] --> B\n  A["Begin [here]"]:::hot --> C\n  %% keep me')
    // A bare id gets a box on its first line.
    expect(changePapelizFlowchartBoxWords(twiceGivenSource, 'B', 'Then')).toBe('flowchart TD\n  A[Start] --> B[Then]\n  A[Start]:::hot --> C\n  %% keep me')
    expect(changePapelizFlowchartBoxShape('flowchart TD\n  T@{ shape: text, label: "Note" }', 'T', 'box')).toBe('flowchart TD\n  T[Note]')
    expect(changePapelizFlowchartBoxWords('flowchart TD\n  T@{ shape: text, label: "Note" }', 'T', 'Other')).toBe('flowchart TD\n  T@{ shape: text, label: "Other" }')
  })

  it('changes an arrow’s kind and words, inner words included', () => {
    expect(changePapelizFlowchartArrowKind(choiceFlowchartSource, 1, 'thick')).toBe(choiceFlowchartSource.replace('B -->|Yes| C', 'B ==>|Yes| C'))
    expect(changePapelizFlowchartArrowWords(choiceFlowchartSource, 0, 'Go')).toBe(choiceFlowchartSource.replace('A[Start] --> B', 'A[Start] -->|Go| B'))
    expect(changePapelizFlowchartArrowWords(choiceFlowchartSource, 2, '')).toBe(choiceFlowchartSource.replace('B -->|No| D', 'B --> D'))
    expect(changePapelizFlowchartArrowWords('flowchart TD\n  A -- maybe --> B', 0, 'surely')).toBe('flowchart TD\n  A -->|surely| B')
    expect(changePapelizFlowchartArrowWords('flowchart TD\n  A --o B', 0, 'ends')).toBe('flowchart TD\n  A --o|ends| B')
  })
})

describe('deleting from a flowchart', () => {
  it('deletes a box with its arrows, keeping the boxes at their other ends', () => {
    expect(deletePapelizFlowchartBox(choiceFlowchartSource, 'C')).toBe(['flowchart TD', '  A[Start] --> B{A choice}', '  B -->|No| D[Another way]'].join('\n'))
    expect(deletePapelizFlowchartBox(choiceFlowchartSource, 'B')).toBe(['flowchart TD', '  A[Start]', '  C[One way]', '  D[Another way]'].join('\n'))
  })

  it('cuts a chain around a deleted box, keeping a bare box written nowhere else', () => {
    expect(deletePapelizFlowchartBox('flowchart LR\n  A --> B --> C;', 'B')).toBe('flowchart LR\n  A\n  C;')
    expect(deletePapelizFlowchartBox('flowchart LR\n  A --> B --> C\n  C --> D', 'B')).toBe('flowchart LR\n  A\n  C --> D')
  })

  it('deletes an arrow and leaves both boxes', () => {
    expect(deletePapelizFlowchartArrow(choiceFlowchartSource, 0)).toBe(['flowchart TD', '  A[Start]', '  B{A choice}', '  B -->|Yes| C[One way]', '  B -->|No| D[Another way]'].join('\n'))
    expect(deletePapelizFlowchartArrow('flowchart LR\n  A --> B --> C', 1)).toBe('flowchart LR\n  A --> B\n  C')
  })

  it('takes a deleted box out of style, class and click lines, and renumbers linkStyle', () => {
    const styledSource = ['flowchart TD', '  A --> B', '  B --> C', '  C --> A', '  style B fill:#f96', '  class B,C hot', '  click B "https://example.com"', '  linkStyle 0,2 stroke:#f00'].join('\n')
    // A stays: it's still drawn from `C --> A`, so its bare line goes.
    expect(deletePapelizFlowchartBox(styledSource, 'B')).toBe(['flowchart TD', '  C --> A', '  class C hot', '  linkStyle 0 stroke:#f00'].join('\n'))
  })

  it('leaves linkStyle alone when a line it can’t read holds arrows', () => {
    const groupSource = ['flowchart TD', '  A & B --> C', '  C --> D', '  linkStyle 2 stroke:#f00'].join('\n')
    expect(deletePapelizFlowchartArrow(groupSource, 0)).toBe(['flowchart TD', '  A & B --> C', '  C', '  D', '  linkStyle 2 stroke:#f00'].join('\n'))
  })
})
