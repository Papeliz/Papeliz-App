// A Mermaid flowchart's text, read as the boxes and arrows the diagram window lets people pick and
// change on the drawing, and each change made as an edit to that text. The diagram stays plain Mermaid.
//
// Only lines of boxes joined by arrows are read (`A[Start] --> B{A choice}`, a chain, a box alone). Every
// other line (`classDef`, `style`, `subgraph`, comments, `&` groups) is kept exactly as written, and so is
// every line a change doesn't touch. Mermaid names each drawn box after its id and each drawn arrow
// `L_<from>_<to>_<n>`; the same names are worked out here, so a click on the drawing finds its line.

export type PapelizFlowchartShapeKind = 'box' | 'round' | 'choice' | 'circle' | 'database' | 'in-or-out' | 'text'
export type PapelizFlowchartArrowKind = 'arrow' | 'line' | 'dotted' | 'thick' | 'both-ways'

export interface PapelizFlowchartBox {
  flowchartBoxId: string
  // Null for a shape the Shape list doesn't offer (a hexagon, say), kept as written until it's changed.
  flowchartBoxShapeKind: PapelizFlowchartShapeKind | null
  flowchartBoxWords: string
}

export interface PapelizFlowchartArrow {
  // Mermaid's own order of arrows, the one `linkStyle` counts in.
  flowchartArrowIndex: number
  // The id Mermaid gives the drawn arrow (`L_A_B_0`).
  mermaidFlowchartEdgeId: string
  fromFlowchartBoxId: string
  toFlowchartBoxId: string
  // Null for a kind the Arrow list doesn't offer (`--o`, `-.-`) and for an unseen link (`~~~`).
  flowchartArrowKind: PapelizFlowchartArrowKind | null
  isUnseenFlowchartLink: boolean
  flowchartArrowWords: string
}

export interface PapelizFlowchart {
  flowchartBoxes: PapelizFlowchartBox[]
  flowchartArrows: PapelizFlowchartArrow[]
}

// The words a new shape starts with, selected in its words field so typing replaces them.
export const papelizFlowchartNewShapeWords = 'New step'
export const papelizFlowchartNewTextWords = 'New words'

interface FlowchartBracketShape {
  shapeOpenText: string
  shapeCloseText: string
  flowchartShapeKind: PapelizFlowchartShapeKind | null
}

// Longest opening first, so `((` is read before `(` and `[(` before `[`.
const papelizFlowchartBracketShapes: readonly FlowchartBracketShape[] = [
  { shapeOpenText: '(((', shapeCloseText: ')))', flowchartShapeKind: null },
  { shapeOpenText: '((', shapeCloseText: '))', flowchartShapeKind: 'circle' },
  { shapeOpenText: '([', shapeCloseText: '])', flowchartShapeKind: 'round' },
  { shapeOpenText: '[(', shapeCloseText: ')]', flowchartShapeKind: 'database' },
  { shapeOpenText: '[[', shapeCloseText: ']]', flowchartShapeKind: null },
  { shapeOpenText: '[/', shapeCloseText: '/]', flowchartShapeKind: 'in-or-out' },
  { shapeOpenText: '[/', shapeCloseText: '\\]', flowchartShapeKind: null },
  { shapeOpenText: '[\\', shapeCloseText: '\\]', flowchartShapeKind: null },
  { shapeOpenText: '[\\', shapeCloseText: '/]', flowchartShapeKind: null },
  { shapeOpenText: '{{', shapeCloseText: '}}', flowchartShapeKind: null },
  { shapeOpenText: '{', shapeCloseText: '}', flowchartShapeKind: 'choice' },
  { shapeOpenText: '(', shapeCloseText: ')', flowchartShapeKind: null },
  { shapeOpenText: '[', shapeCloseText: ']', flowchartShapeKind: 'box' },
  { shapeOpenText: '>', shapeCloseText: ']', flowchartShapeKind: null },
]

const papelizFlowchartShapeBrackets: Record<Exclude<PapelizFlowchartShapeKind, 'text'>, readonly [string, string]> = {
  box: ['[', ']'],
  round: ['([', '])'],
  choice: ['{', '}'],
  circle: ['((', '))'],
  database: ['[(', ')]'],
  'in-or-out': ['[/', '/]'],
}

const papelizFlowchartArrowTokens: Record<PapelizFlowchartArrowKind, string> = {
  arrow: '-->',
  line: '---',
  dotted: '-.->',
  thick: '==>',
  'both-ways': '<-->',
}

const papelizFlowchartUnseenLinkToken = '~~~'

// A box written on a line: its id, then its shape and words if this is where they're given.
interface FlowchartBoxPart {
  flowchartPartKind: 'box'
  flowchartBoxId: string
  // `[Start]`, `{A choice}`, `@{ shape: text, label: "…" }`; empty for a bare id.
  boxShapeText: string
  // `:::className` after the shape, kept as written.
  boxClassSuffixText: string
  boxShape: { flowchartShapeKind: PapelizFlowchartShapeKind | null; boxWords: string } | null
}

// An arrow between two boxes on a line, with the spaces around it.
interface FlowchartArrowPart {
  flowchartPartKind: 'arrow'
  arrowText: string
  // The arrow without its words (`-->`, `--o`, `<-.->`), to write it again with other words.
  arrowTokenText: string
  flowchartArrowKind: PapelizFlowchartArrowKind | null
  isUnseenFlowchartLink: boolean
  arrowWords: string
}

type FlowchartPart = FlowchartBoxPart | FlowchartArrowPart

// A line of boxes and arrows: a box, then an arrow and a box as often as the chain goes on.
interface FlowchartStatement {
  indentText: string
  statementParts: FlowchartPart[]
  // A closing `;` and spaces.
  trailingText: string
}

interface FlowchartSourceLine {
  lineText: string
  // Null for a line kept as written.
  flowchartStatement: FlowchartStatement | null
}

interface FlowchartDocument {
  sourceLines: FlowchartSourceLine[]
  lineBreakText: string
  headerLineIndex: number
}

// What a line that isn't boxes and arrows starts with.
const papelizFlowchartKeywordLinePattern = /^\s*(?:subgraph|end|style|classDef|class|click|linkStyle|direction|accTitle|accDescr|%%)\b/
const papelizFlowchartHeaderPattern = /^\s*(?:flowchart|graph)(?:-elk)?\b/i
const papelizFlowchartBoxIdPattern = /[\p{L}\p{N}_]+(?:-[\p{L}\p{N}_]+)*/uy
const papelizFlowchartClassSuffixPattern = /:::[\w-]+/y
// `-- words -->`, `-. words .->`, `== words ==>`: an arrow with its words inside it.
const papelizFlowchartArrowWithInnerWordsPattern = /(\s*)(<?)(--|==|-\.)\s+([^|]*?)\s+(-{2,}|={2,}|\.-+)([>ox]?)(\s*)/y
// `-->`, `---`, `-.->`, `==>`, `<-->`, `~~~`, `--o` and so on, with `|words|` after it.
const papelizFlowchartArrowPattern = /(\s*)(<?)(-{2,}|={2,}|-\.+-|~{3,})([>ox]?)(?:\s*\|((?:"[^"]*"|[^|"])*)\|)?(\s*)/y
const papelizFlowchartTrailingPattern = /^\s*;?\s*$/

function decodeFlowchartWords(writtenWords: string): string {
  const trimmedWords = writtenWords.trim()
  const unquotedWords = trimmedWords.length >= 2 && trimmedWords.startsWith('"') && trimmedWords.endsWith('"') ? trimmedWords.slice(1, -1) : trimmedWords
  return unquotedWords.replaceAll('#quot;', '"')
}

// Plain words go in as they are; anything Mermaid would read as part of the diagram goes in quotes.
function encodeFlowchartWords(flowchartWords: string): string {
  if (/^[\p{L}\p{N}][\p{L}\p{N} ,.'!?_-]*$/u.test(flowchartWords) && !flowchartWords.endsWith(' ')) return flowchartWords
  return `"${flowchartWords.replaceAll('"', '#quot;')}"`
}

function encodeFlowchartQuotedValue(flowchartWords: string): string {
  return `"${flowchartWords.replaceAll('"', '#quot;')}"`
}

// `@{ shape: text, label: "Words" }` read as its key and value pairs, in order.
function readFlowchartAtShapeFields(atShapeText: string): Array<[string, string]> {
  const atShapeInnerText = atShapeText.slice(2, -1)
  const atShapeFields: Array<[string, string]> = []
  for (const fieldMatch of atShapeInnerText.matchAll(/\s*([\w-]+)\s*:\s*("(?:[^"\\]|\\.)*"|[^,]*?)\s*(?:,|$)/g)) {
    const [, fieldName, fieldValueText] = fieldMatch
    if (fieldName !== undefined && fieldValueText !== undefined) atShapeFields.push([fieldName, fieldValueText])
  }
  return atShapeFields
}

function writeFlowchartAtShape(atShapeFields: ReadonlyArray<readonly [string, string]>): string {
  return `@{ ${atShapeFields.map(([fieldName, fieldValueText]) => `${fieldName}: ${fieldValueText}`).join(', ')} }`
}

// The end of `@{ … }` from its `@`, past any `}` inside quotes; -1 when it never closes.
function findFlowchartAtShapeEnd(lineText: string, atShapeStart: number): number {
  let isInsideQuotes = false
  for (let characterIndex = atShapeStart + 2; characterIndex < lineText.length; characterIndex += 1) {
    const lineCharacter = lineText[characterIndex]
    if (lineCharacter === '"') isInsideQuotes = !isInsideQuotes
    else if (lineCharacter === '}' && !isInsideQuotes) return characterIndex + 1
  }
  return -1
}

// A shape in brackets from `shapeStart`: its end and what it holds, or null when no shape is there.
function readFlowchartBracketShape(lineText: string, shapeStart: number): { shapeEnd: number; bracketShape: FlowchartBracketShape; boxWords: string } | null {
  for (const bracketShape of papelizFlowchartBracketShapes) {
    if (!lineText.startsWith(bracketShape.shapeOpenText, shapeStart)) continue
    const wordsStart = shapeStart + bracketShape.shapeOpenText.length
    if (lineText[wordsStart] === '"') {
      const closingQuoteIndex = lineText.indexOf('"', wordsStart + 1)
      if (closingQuoteIndex !== -1 && lineText.startsWith(bracketShape.shapeCloseText, closingQuoteIndex + 1)) {
        return { shapeEnd: closingQuoteIndex + 1 + bracketShape.shapeCloseText.length, bracketShape, boxWords: decodeFlowchartWords(lineText.slice(wordsStart, closingQuoteIndex + 1)) }
      }
      continue
    }
    // Unquoted words hold no brackets: the shape closes at the first one, less the `/` or `\` a closing
    // like `/]` starts with.
    let bracketIndex = wordsStart
    while (bracketIndex < lineText.length && !'[](){}"'.includes(lineText[bracketIndex] ?? '')) bracketIndex += 1
    const closeLeadLength = /^[/\\]/.test(bracketShape.shapeCloseText) ? 1 : 0
    const closeStart = bracketIndex - closeLeadLength
    if (closeStart >= wordsStart && lineText.startsWith(bracketShape.shapeCloseText, closeStart)) {
      return { shapeEnd: closeStart + bracketShape.shapeCloseText.length, bracketShape, boxWords: decodeFlowchartWords(lineText.slice(wordsStart, closeStart)) }
    }
  }
  return null
}

function readFlowchartBoxPart(lineText: string, partStart: number): { flowchartBoxPart: FlowchartBoxPart; partEnd: number } | null {
  papelizFlowchartBoxIdPattern.lastIndex = partStart
  const boxIdMatch = papelizFlowchartBoxIdPattern.exec(lineText)
  if (boxIdMatch === null) return null
  const flowchartBoxId = boxIdMatch[0]
  let partEnd = partStart + flowchartBoxId.length
  let boxShape: FlowchartBoxPart['boxShape'] = null
  if (lineText.startsWith('@{', partEnd)) {
    const atShapeEnd = findFlowchartAtShapeEnd(lineText, partEnd)
    if (atShapeEnd === -1) return null
    const atShapeFields = readFlowchartAtShapeFields(lineText.slice(partEnd, atShapeEnd))
    const shapeName = atShapeFields.find(([fieldName]) => fieldName === 'shape')?.[1].trim()
    const labelValueText = atShapeFields.find(([fieldName]) => fieldName === 'label')?.[1]
    boxShape = { flowchartShapeKind: shapeName === 'text' ? 'text' : null, boxWords: labelValueText === undefined ? flowchartBoxId : decodeFlowchartWords(labelValueText) }
    partEnd = atShapeEnd
  } else {
    const bracketShapeRead = readFlowchartBracketShape(lineText, partEnd)
    if (bracketShapeRead !== null) {
      boxShape = { flowchartShapeKind: bracketShapeRead.bracketShape.flowchartShapeKind, boxWords: bracketShapeRead.boxWords }
      partEnd = bracketShapeRead.shapeEnd
    }
  }
  const boxShapeText = lineText.slice(partStart + flowchartBoxId.length, partEnd)
  papelizFlowchartClassSuffixPattern.lastIndex = partEnd
  const classSuffixMatch = papelizFlowchartClassSuffixPattern.exec(lineText)
  const boxClassSuffixText = classSuffixMatch?.[0] ?? ''
  partEnd += boxClassSuffixText.length
  return { flowchartBoxPart: { flowchartPartKind: 'box', flowchartBoxId, boxShapeText, boxClassSuffixText, boxShape }, partEnd }
}

function classifyFlowchartArrow(arrowStartText: string, arrowBodyText: string, arrowHeadText: string): { flowchartArrowKind: PapelizFlowchartArrowKind | null; isUnseenFlowchartLink: boolean } {
  if (arrowBodyText.startsWith('~')) return { flowchartArrowKind: null, isUnseenFlowchartLink: true }
  const isDashedBody = /^-+$/.test(arrowBodyText)
  if (arrowStartText === '<') return { flowchartArrowKind: isDashedBody && arrowHeadText === '>' ? 'both-ways' : null, isUnseenFlowchartLink: false }
  if (isDashedBody && arrowHeadText === '>') return { flowchartArrowKind: 'arrow', isUnseenFlowchartLink: false }
  if (isDashedBody && arrowHeadText === '' && arrowBodyText.length >= 3) return { flowchartArrowKind: 'line', isUnseenFlowchartLink: false }
  if (/^-\.+-$/.test(arrowBodyText) && arrowHeadText === '>') return { flowchartArrowKind: 'dotted', isUnseenFlowchartLink: false }
  if (/^=+$/.test(arrowBodyText) && arrowHeadText === '>') return { flowchartArrowKind: 'thick', isUnseenFlowchartLink: false }
  return { flowchartArrowKind: null, isUnseenFlowchartLink: false }
}

function readFlowchartArrowPart(lineText: string, partStart: number): { flowchartArrowPart: FlowchartArrowPart; partEnd: number } | null {
  papelizFlowchartArrowWithInnerWordsPattern.lastIndex = partStart
  const innerWordsMatch = papelizFlowchartArrowWithInnerWordsPattern.exec(lineText)
  if (innerWordsMatch !== null) {
    const [arrowText, , arrowStartText = '', arrowOpenText = '', innerWordsText = '', arrowCloseText = '', arrowHeadText = ''] = innerWordsMatch
    // The closing half says the arrow's body: `-->` for `-- words -->`, `-.->` for `-. words .->`.
    const arrowBodyText = arrowOpenText === '-.' ? '-.-' : arrowOpenText === '==' ? '='.repeat(Math.max(2, arrowCloseText.length)) : '-'.repeat(Math.max(2, arrowCloseText.length))
    const arrowTokenText = `${arrowStartText}${arrowBodyText}${arrowHeadText}`
    return {
      flowchartArrowPart: { flowchartPartKind: 'arrow', arrowText, arrowTokenText, ...classifyFlowchartArrow(arrowStartText, arrowBodyText, arrowHeadText), arrowWords: decodeFlowchartWords(innerWordsText) },
      partEnd: partStart + arrowText.length,
    }
  }
  papelizFlowchartArrowPattern.lastIndex = partStart
  const arrowMatch = papelizFlowchartArrowPattern.exec(lineText)
  if (arrowMatch === null) return null
  const [arrowText, , arrowStartText = '', arrowBodyText = '', arrowHeadText = '', pipeWordsText] = arrowMatch
  // `--` alone opens an arrow with words inside it; it isn't an arrow of its own.
  if (arrowBodyText === '--' && arrowHeadText === '' && arrowStartText === '') return null
  return {
    flowchartArrowPart: {
      flowchartPartKind: 'arrow',
      arrowText,
      arrowTokenText: `${arrowStartText}${arrowBodyText}${arrowHeadText}`,
      ...classifyFlowchartArrow(arrowStartText, arrowBodyText, arrowHeadText),
      arrowWords: pipeWordsText === undefined ? '' : decodeFlowchartWords(pipeWordsText),
    },
    partEnd: partStart + arrowText.length,
  }
}

// A line of boxes and arrows, or null for a line to keep as written.
function readFlowchartStatement(lineText: string): FlowchartStatement | null {
  if (lineText.trim().length === 0 || papelizFlowchartKeywordLinePattern.test(lineText)) return null
  const indentText = /^\s*/.exec(lineText)?.[0] ?? ''
  const statementParts: FlowchartPart[] = []
  const firstBoxRead = readFlowchartBoxPart(lineText, indentText.length)
  if (firstBoxRead === null) return null
  statementParts.push(firstBoxRead.flowchartBoxPart)
  let readPosition = firstBoxRead.partEnd
  for (;;) {
    const arrowRead = readFlowchartArrowPart(lineText, readPosition)
    if (arrowRead === null) break
    const nextBoxRead = readFlowchartBoxPart(lineText, arrowRead.partEnd)
    if (nextBoxRead === null) return null
    statementParts.push(arrowRead.flowchartArrowPart, nextBoxRead.flowchartBoxPart)
    readPosition = nextBoxRead.partEnd
  }
  const trailingText = lineText.slice(readPosition)
  if (!papelizFlowchartTrailingPattern.test(trailingText)) return null
  return { indentText, statementParts, trailingText }
}

function writeFlowchartStatement(flowchartStatement: FlowchartStatement): string {
  const partTexts = flowchartStatement.statementParts.map((statementPart) =>
    statementPart.flowchartPartKind === 'box' ? `${statementPart.flowchartBoxId}${statementPart.boxShapeText}${statementPart.boxClassSuffixText}` : statementPart.arrowText,
  )
  return `${flowchartStatement.indentText}${partTexts.join('')}${flowchartStatement.trailingText}`
}

// Where the diagram's own lines start: past its settings block (`---` … `---`), blank lines and comments.
function findFlowchartHeaderLineIndex(lineTexts: readonly string[]): number {
  let lineIndex = 0
  if (lineTexts[0]?.trim() === '---') {
    const settingsEndIndex = lineTexts.findIndex((lineText, settingsLineIndex) => settingsLineIndex > 0 && lineText.trim() === '---')
    if (settingsEndIndex === -1) return -1
    lineIndex = settingsEndIndex + 1
  }
  while (lineIndex < lineTexts.length && (lineTexts[lineIndex]?.trim() === '' || lineTexts[lineIndex]?.trim().startsWith('%%'))) lineIndex += 1
  return lineIndex < lineTexts.length && papelizFlowchartHeaderPattern.test(lineTexts[lineIndex] ?? '') ? lineIndex : -1
}

function readFlowchartDocument(mermaidDiagramSource: string): FlowchartDocument | null {
  const lineBreakText = mermaidDiagramSource.includes('\r\n') ? '\r\n' : '\n'
  const lineTexts = mermaidDiagramSource.split(/\r?\n/)
  const headerLineIndex = findFlowchartHeaderLineIndex(lineTexts)
  if (headerLineIndex === -1) return null
  const sourceLines = lineTexts.map((lineText, lineIndex) => ({ lineText, flowchartStatement: lineIndex > headerLineIndex ? readFlowchartStatement(lineText) : null }))
  return { sourceLines, lineBreakText, headerLineIndex }
}

function writeFlowchartDocument(flowchartDocument: FlowchartDocument): string {
  return flowchartDocument.sourceLines.map((sourceLine) => sourceLine.lineText).join(flowchartDocument.lineBreakText)
}

// A line built from boxes and arrows, its text written out.
function makeFlowchartSourceLine(flowchartStatement: FlowchartStatement): FlowchartSourceLine {
  return { lineText: writeFlowchartStatement(flowchartStatement), flowchartStatement }
}

interface FlowchartArrowPlace {
  flowchartArrow: PapelizFlowchartArrow
  sourceLineIndex: number
  arrowPartIndex: number
}

interface FlowchartReading {
  flowchart: PapelizFlowchart
  flowchartArrowPlaces: FlowchartArrowPlace[]
}

function describeFlowchartDocument(flowchartDocument: FlowchartDocument): FlowchartReading {
  const flowchartBoxesById = new Map<string, PapelizFlowchartBox>()
  const flowchartArrowPlaces: FlowchartArrowPlace[] = []
  const arrowCountsByEnds = new Map<string, number>()
  flowchartDocument.sourceLines.forEach((sourceLine, sourceLineIndex) => {
    const statementParts = sourceLine.flowchartStatement?.statementParts ?? []
    statementParts.forEach((statementPart, partIndex) => {
      if (statementPart.flowchartPartKind === 'box') {
        const knownFlowchartBox = flowchartBoxesById.get(statementPart.flowchartBoxId)
        // A bare id draws a box with the id for words; a later shape gives it its own.
        if (knownFlowchartBox === undefined) {
          flowchartBoxesById.set(statementPart.flowchartBoxId, {
            flowchartBoxId: statementPart.flowchartBoxId,
            flowchartBoxShapeKind: statementPart.boxShape === null ? 'box' : statementPart.boxShape.flowchartShapeKind,
            flowchartBoxWords: statementPart.boxShape === null ? statementPart.flowchartBoxId : statementPart.boxShape.boxWords,
          })
        } else if (statementPart.boxShape !== null) {
          knownFlowchartBox.flowchartBoxShapeKind = statementPart.boxShape.flowchartShapeKind
          knownFlowchartBox.flowchartBoxWords = statementPart.boxShape.boxWords
        }
        return
      }
      const fromBoxPart = statementParts[partIndex - 1]
      const toBoxPart = statementParts[partIndex + 1]
      if (fromBoxPart?.flowchartPartKind !== 'box' || toBoxPart?.flowchartPartKind !== 'box') return
      // Mermaid numbers a second arrow between the same two boxes 2, then 3, after the first's 0.
      const arrowEndsKey = `${fromBoxPart.flowchartBoxId}\n${toBoxPart.flowchartBoxId}`
      const earlierArrowCount = arrowCountsByEnds.get(arrowEndsKey) ?? 0
      arrowCountsByEnds.set(arrowEndsKey, earlierArrowCount + 1)
      flowchartArrowPlaces.push({
        flowchartArrow: {
          flowchartArrowIndex: flowchartArrowPlaces.length,
          mermaidFlowchartEdgeId: `L_${fromBoxPart.flowchartBoxId}_${toBoxPart.flowchartBoxId}_${earlierArrowCount === 0 ? 0 : earlierArrowCount + 1}`,
          fromFlowchartBoxId: fromBoxPart.flowchartBoxId,
          toFlowchartBoxId: toBoxPart.flowchartBoxId,
          flowchartArrowKind: statementPart.flowchartArrowKind,
          isUnseenFlowchartLink: statementPart.isUnseenFlowchartLink,
          flowchartArrowWords: statementPart.arrowWords,
        },
        sourceLineIndex,
        arrowPartIndex: partIndex,
      })
    })
  })
  return { flowchart: { flowchartBoxes: [...flowchartBoxesById.values()], flowchartArrows: flowchartArrowPlaces.map((arrowPlace) => arrowPlace.flowchartArrow) }, flowchartArrowPlaces }
}

// The boxes and arrows of a flowchart, or null when the diagram isn't a flowchart.
export function readPapelizFlowchart(mermaidDiagramSource: string): PapelizFlowchart | null {
  const flowchartDocument = readFlowchartDocument(mermaidDiagramSource)
  return flowchartDocument === null ? null : describeFlowchartDocument(flowchartDocument).flowchart
}

function writeFlowchartShapeText(flowchartShapeKind: PapelizFlowchartShapeKind, boxWords: string): string {
  if (flowchartShapeKind === 'text') return writeFlowchartAtShape([['shape', 'text'], ['label', encodeFlowchartQuotedValue(boxWords)]])
  const [shapeOpenText, shapeCloseText] = papelizFlowchartShapeBrackets[flowchartShapeKind]
  // An empty box still needs something between its brackets.
  return `${shapeOpenText}${boxWords.length === 0 ? '" "' : encodeFlowchartWords(boxWords)}${shapeCloseText}`
}

// The same shape as written, holding other words.
function rewriteFlowchartShapeWords(boxShapeText: string, boxWords: string): string {
  if (boxShapeText.startsWith('@{')) {
    const atShapeFields = readFlowchartAtShapeFields(boxShapeText).filter(([fieldName]) => fieldName !== 'label')
    return writeFlowchartAtShape([...atShapeFields, ['label', encodeFlowchartQuotedValue(boxWords)]])
  }
  const bracketShapeRead = readFlowchartBracketShape(boxShapeText, 0)
  if (bracketShapeRead === null) return writeFlowchartShapeText('box', boxWords)
  const { shapeOpenText, shapeCloseText } = bracketShapeRead.bracketShape
  return `${shapeOpenText}${boxWords.length === 0 ? '" "' : encodeFlowchartWords(boxWords)}${shapeCloseText}`
}

function writeFlowchartArrowText(arrowTokenText: string, arrowWords: string): string {
  return ` ${arrowTokenText}${arrowWords.length === 0 ? '' : `|${encodeFlowchartWords(arrowWords)}|`} `
}

// Every box part across the document with this id that gives a shape, or the first part with the id
// when none does.
function findFlowchartBoxShapeParts(flowchartDocument: FlowchartDocument, flowchartBoxId: string): Array<{ sourceLineIndex: number; boxPartIndex: number }> {
  const boxPartPlaces: Array<{ sourceLineIndex: number; boxPartIndex: number; givesShape: boolean }> = []
  flowchartDocument.sourceLines.forEach((sourceLine, sourceLineIndex) => {
    sourceLine.flowchartStatement?.statementParts.forEach((statementPart, partIndex) => {
      if (statementPart.flowchartPartKind === 'box' && statementPart.flowchartBoxId === flowchartBoxId) {
        boxPartPlaces.push({ sourceLineIndex, boxPartIndex: partIndex, givesShape: statementPart.boxShape !== null })
      }
    })
  })
  const shapeGivingPlaces = boxPartPlaces.filter((boxPartPlace) => boxPartPlace.givesShape)
  return shapeGivingPlaces.length > 0 ? shapeGivingPlaces : boxPartPlaces.slice(0, 1)
}

function changeFlowchartBoxParts(
  mermaidDiagramSource: string,
  flowchartBoxId: string,
  rewriteBoxPart: (flowchartBoxPart: FlowchartBoxPart, currentFlowchartBox: PapelizFlowchartBox) => FlowchartBoxPart,
): string {
  const flowchartDocument = readFlowchartDocument(mermaidDiagramSource)
  if (flowchartDocument === null) return mermaidDiagramSource
  const currentFlowchartBox = describeFlowchartDocument(flowchartDocument).flowchart.flowchartBoxes.find((flowchartBox) => flowchartBox.flowchartBoxId === flowchartBoxId)
  if (currentFlowchartBox === undefined) return mermaidDiagramSource
  for (const { sourceLineIndex, boxPartIndex } of findFlowchartBoxShapeParts(flowchartDocument, flowchartBoxId)) {
    const flowchartStatement = flowchartDocument.sourceLines[sourceLineIndex]?.flowchartStatement
    const flowchartBoxPart = flowchartStatement?.statementParts[boxPartIndex]
    if (flowchartStatement === undefined || flowchartStatement === null || flowchartBoxPart?.flowchartPartKind !== 'box') continue
    const changedStatementParts = [...flowchartStatement.statementParts]
    changedStatementParts[boxPartIndex] = rewriteBoxPart(flowchartBoxPart, currentFlowchartBox)
    flowchartDocument.sourceLines[sourceLineIndex] = makeFlowchartSourceLine({ ...flowchartStatement, statementParts: changedStatementParts })
  }
  return writeFlowchartDocument(flowchartDocument)
}

export function changePapelizFlowchartBoxShape(mermaidDiagramSource: string, flowchartBoxId: string, flowchartShapeKind: PapelizFlowchartShapeKind): string {
  return changeFlowchartBoxParts(mermaidDiagramSource, flowchartBoxId, (flowchartBoxPart, currentFlowchartBox) => {
    const boxWords = flowchartBoxPart.boxShape?.boxWords ?? currentFlowchartBox.flowchartBoxWords
    return { ...flowchartBoxPart, boxShapeText: writeFlowchartShapeText(flowchartShapeKind, boxWords), boxShape: { flowchartShapeKind, boxWords } }
  })
}

export function changePapelizFlowchartBoxWords(mermaidDiagramSource: string, flowchartBoxId: string, boxWords: string): string {
  return changeFlowchartBoxParts(mermaidDiagramSource, flowchartBoxId, (flowchartBoxPart) => {
    const boxShapeText = flowchartBoxPart.boxShape === null ? writeFlowchartShapeText('box', boxWords) : rewriteFlowchartShapeWords(flowchartBoxPart.boxShapeText, boxWords)
    return { ...flowchartBoxPart, boxShapeText, boxShape: { flowchartShapeKind: flowchartBoxPart.boxShape?.flowchartShapeKind ?? 'box', boxWords } }
  })
}

function changeFlowchartArrowPart(mermaidDiagramSource: string, flowchartArrowIndex: number, rewriteArrowPart: (flowchartArrowPart: FlowchartArrowPart) => FlowchartArrowPart): string {
  const flowchartDocument = readFlowchartDocument(mermaidDiagramSource)
  if (flowchartDocument === null) return mermaidDiagramSource
  const arrowPlace = describeFlowchartDocument(flowchartDocument).flowchartArrowPlaces[flowchartArrowIndex]
  const flowchartStatement = arrowPlace === undefined ? null : flowchartDocument.sourceLines[arrowPlace.sourceLineIndex]?.flowchartStatement
  const flowchartArrowPart = arrowPlace === undefined ? undefined : flowchartStatement?.statementParts[arrowPlace.arrowPartIndex]
  if (arrowPlace === undefined || flowchartStatement === undefined || flowchartStatement === null || flowchartArrowPart?.flowchartPartKind !== 'arrow') return mermaidDiagramSource
  const changedStatementParts = [...flowchartStatement.statementParts]
  changedStatementParts[arrowPlace.arrowPartIndex] = rewriteArrowPart(flowchartArrowPart)
  flowchartDocument.sourceLines[arrowPlace.sourceLineIndex] = makeFlowchartSourceLine({ ...flowchartStatement, statementParts: changedStatementParts })
  return writeFlowchartDocument(flowchartDocument)
}

export function changePapelizFlowchartArrowKind(mermaidDiagramSource: string, flowchartArrowIndex: number, flowchartArrowKind: PapelizFlowchartArrowKind): string {
  return changeFlowchartArrowPart(mermaidDiagramSource, flowchartArrowIndex, (flowchartArrowPart) => {
    const arrowTokenText = papelizFlowchartArrowTokens[flowchartArrowKind]
    return { ...flowchartArrowPart, arrowTokenText, arrowText: writeFlowchartArrowText(arrowTokenText, flowchartArrowPart.arrowWords), flowchartArrowKind, isUnseenFlowchartLink: false }
  })
}

export function changePapelizFlowchartArrowWords(mermaidDiagramSource: string, flowchartArrowIndex: number, arrowWords: string): string {
  return changeFlowchartArrowPart(mermaidDiagramSource, flowchartArrowIndex, (flowchartArrowPart) => ({
    ...flowchartArrowPart,
    arrowText: writeFlowchartArrowText(flowchartArrowPart.arrowTokenText, arrowWords),
    arrowWords,
  }))
}

// Every word written anywhere in the diagram, so a new box never takes an id already in use.
function listFlowchartWordsInUse(mermaidDiagramSource: string): Set<string> {
  return new Set(mermaidDiagramSource.match(/[\p{L}\p{N}_-]+/gu) ?? [])
}

// A, B, C … for a new box, then Step1, Step2 … once the letters are used up.
function chooseNewFlowchartBoxId(mermaidDiagramSource: string): string {
  const wordsInUse = listFlowchartWordsInUse(mermaidDiagramSource)
  for (let letterCode = 'A'.charCodeAt(0); letterCode <= 'Z'.charCodeAt(0); letterCode += 1) {
    const letterBoxId = String.fromCharCode(letterCode)
    if (!wordsInUse.has(letterBoxId)) return letterBoxId
  }
  let stepNumber = 1
  while (wordsInUse.has(`Step${stepNumber}`)) stepNumber += 1
  return `Step${stepNumber}`
}

// A new line goes in after the last line of boxes and arrows, indented as the first one is.
function insertFlowchartStatementLine(flowchartDocument: FlowchartDocument, statementPartsText: string): number {
  const statementLineIndexes = flowchartDocument.sourceLines.flatMap((sourceLine, sourceLineIndex) => (sourceLine.flowchartStatement === null ? [] : [sourceLineIndex]))
  const firstStatementLineIndex = statementLineIndexes[0]
  const indentText = firstStatementLineIndex === undefined ? '  ' : (flowchartDocument.sourceLines[firstStatementLineIndex]?.flowchartStatement?.indentText ?? '  ')
  let insertedLineIndex = (statementLineIndexes.at(-1) ?? flowchartDocument.headerLineIndex) + 1
  // Past any subgraph the last line closes, so a new box never lands inside one by chance.
  while (/^\s*end\s*;?\s*$/.test(flowchartDocument.sourceLines[insertedLineIndex]?.lineText ?? '')) insertedLineIndex += 1
  const lineText = `${indentText}${statementPartsText}`
  flowchartDocument.sourceLines.splice(insertedLineIndex, 0, { lineText, flowchartStatement: readFlowchartStatement(lineText) })
  return insertedLineIndex
}

// A new shape: on its own, or after `afterFlowchartBoxId`, joined by an arrow (a text by an unseen
// link, so it sits beside the box).
export function addPapelizFlowchartShape(
  mermaidDiagramSource: string,
  newShape: { flowchartShapeKind: PapelizFlowchartShapeKind; afterFlowchartBoxId: string | null; boxWords: string },
): { mermaidDiagramSource: string; addedFlowchartBoxId: string } {
  const flowchartDocument = readFlowchartDocument(mermaidDiagramSource)
  if (flowchartDocument === null) return { mermaidDiagramSource, addedFlowchartBoxId: '' }
  const addedFlowchartBoxId = chooseNewFlowchartBoxId(mermaidDiagramSource)
  const newBoxText = `${addedFlowchartBoxId}${writeFlowchartShapeText(newShape.flowchartShapeKind, newShape.boxWords)}`
  const joiningToken = newShape.flowchartShapeKind === 'text' ? papelizFlowchartUnseenLinkToken : papelizFlowchartArrowTokens.arrow
  insertFlowchartStatementLine(flowchartDocument, newShape.afterFlowchartBoxId === null ? newBoxText : `${newShape.afterFlowchartBoxId} ${joiningToken} ${newBoxText}`)
  return { mermaidDiagramSource: writeFlowchartDocument(flowchartDocument), addedFlowchartBoxId }
}

export function addPapelizFlowchartArrow(
  mermaidDiagramSource: string,
  newArrow: { fromFlowchartBoxId: string; toFlowchartBoxId: string; flowchartArrowKind: PapelizFlowchartArrowKind },
): { mermaidDiagramSource: string; addedFlowchartArrowIndex: number } {
  const flowchartDocument = readFlowchartDocument(mermaidDiagramSource)
  if (flowchartDocument === null) return { mermaidDiagramSource, addedFlowchartArrowIndex: -1 }
  const insertedLineIndex = insertFlowchartStatementLine(flowchartDocument, `${newArrow.fromFlowchartBoxId} ${papelizFlowchartArrowTokens[newArrow.flowchartArrowKind]} ${newArrow.toFlowchartBoxId}`)
  const addedArrowPlace = describeFlowchartDocument(flowchartDocument).flowchartArrowPlaces.find((arrowPlace) => arrowPlace.sourceLineIndex === insertedLineIndex)
  return { mermaidDiagramSource: writeFlowchartDocument(flowchartDocument), addedFlowchartArrowIndex: addedArrowPlace?.flowchartArrow.flowchartArrowIndex ?? -1 }
}

function isBareFlowchartBoxPart(flowchartPart: FlowchartPart): boolean {
  return flowchartPart.flowchartPartKind === 'box' && flowchartPart.boxShape === null && flowchartPart.boxClassSuffixText === ''
}

function countFlowchartBoxParts(flowchartDocument: FlowchartDocument, flowchartBoxId: string): number {
  let boxPartCount = 0
  for (const sourceLine of flowchartDocument.sourceLines) {
    for (const statementPart of sourceLine.flowchartStatement?.statementParts ?? []) {
      if (statementPart.flowchartPartKind === 'box' && statementPart.flowchartBoxId === flowchartBoxId) boxPartCount += 1
    }
  }
  return boxPartCount
}

// A chain cut into pieces: each piece a box, then arrows and boxes. A piece that's only a bare id is left
// out when the box is written elsewhere, since a bare id on a line of its own only draws it again.
function writeFlowchartStatementPieces(flowchartDocument: FlowchartDocument, sourceLineIndex: number, statementPieces: FlowchartPart[][]): void {
  const sourceLine = flowchartDocument.sourceLines[sourceLineIndex]
  const flowchartStatement = sourceLine?.flowchartStatement
  if (sourceLine === undefined || flowchartStatement === undefined || flowchartStatement === null) return
  // Boxes are counted on the other lines only, with this line taken out for the count.
  flowchartDocument.sourceLines[sourceLineIndex] = { lineText: '', flowchartStatement: null }
  const keptBareBoxIds = new Set<string>()
  const keptPieces = statementPieces.filter((statementPiece) => {
    const [onlyPart] = statementPiece
    if (statementPiece.length !== 1 || onlyPart?.flowchartPartKind !== 'box' || !isBareFlowchartBoxPart(onlyPart)) return statementPiece.length > 0
    if (keptBareBoxIds.has(onlyPart.flowchartBoxId) || countFlowchartBoxParts(flowchartDocument, onlyPart.flowchartBoxId) > 0) return false
    keptBareBoxIds.add(onlyPart.flowchartBoxId)
    return true
  })
  const pieceLines = keptPieces.map((statementPiece, pieceIndex) =>
    makeFlowchartSourceLine({
      indentText: flowchartStatement.indentText,
      statementParts: statementPiece,
      trailingText: pieceIndex === keptPieces.length - 1 ? flowchartStatement.trailingText : '',
    }),
  )
  flowchartDocument.sourceLines.splice(sourceLineIndex, 1, ...pieceLines)
}

// `style`, `click` and `class` lines that name a deleted box lose it, and `linkStyle` counts the
// arrows that are left. Arrows read from lines this file can't read would make that count wrong, so
// `linkStyle` is left alone then.
function tidyFlowchartLinesAfterDelete(flowchartDocument: FlowchartDocument, deletedFlowchartBoxId: string | null, deletedFlowchartArrowIndexes: readonly number[]): void {
  const hasUnreadArrows = flowchartDocument.sourceLines.some(
    (sourceLine, sourceLineIndex) =>
      sourceLineIndex > flowchartDocument.headerLineIndex &&
      sourceLine.flowchartStatement === null &&
      !papelizFlowchartKeywordLinePattern.test(sourceLine.lineText) &&
      /--|==|-\.|~~~/.test(sourceLine.lineText),
  )
  const sortedDeletedArrowIndexes = [...deletedFlowchartArrowIndexes].sort((firstIndex, secondIndex) => firstIndex - secondIndex)
  const tidiedSourceLines: FlowchartSourceLine[] = []
  for (const sourceLine of flowchartDocument.sourceLines) {
    if (sourceLine.flowchartStatement !== null) {
      tidiedSourceLines.push(sourceLine)
      continue
    }
    const styleOrClickMatch = /^\s*(?:style|click)\s+([^\s,]+)/.exec(sourceLine.lineText)
    if (deletedFlowchartBoxId !== null && styleOrClickMatch?.[1] === deletedFlowchartBoxId) continue
    const classMatch = /^(\s*class\s+)([^\s]+)(\s+.*)$/.exec(sourceLine.lineText)
    if (deletedFlowchartBoxId !== null && classMatch !== null) {
      const [, classLeadText = '', classBoxIdsText = '', classRestText = ''] = classMatch
      const keptClassBoxIds = classBoxIdsText.split(',').filter((classBoxId) => classBoxId !== deletedFlowchartBoxId)
      if (keptClassBoxIds.length === 0) continue
      tidiedSourceLines.push({ lineText: `${classLeadText}${keptClassBoxIds.join(',')}${classRestText}`, flowchartStatement: null })
      continue
    }
    const linkStyleMatch = /^(\s*linkStyle\s+)([\d,\s]+?)(\s+\S.*)$/.exec(sourceLine.lineText)
    if (!hasUnreadArrows && sortedDeletedArrowIndexes.length > 0 && linkStyleMatch !== null) {
      const [, linkStyleLeadText = '', linkStyleIndexesText = '', linkStyleRestText = ''] = linkStyleMatch
      const keptArrowIndexes = linkStyleIndexesText
        .split(',')
        .map((arrowIndexText) => Number(arrowIndexText.trim()))
        .filter((arrowIndex) => !sortedDeletedArrowIndexes.includes(arrowIndex))
        .map((arrowIndex) => arrowIndex - sortedDeletedArrowIndexes.filter((deletedArrowIndex) => deletedArrowIndex < arrowIndex).length)
      if (keptArrowIndexes.length === 0) continue
      tidiedSourceLines.push({ lineText: `${linkStyleLeadText}${keptArrowIndexes.join(',')}${linkStyleRestText}`, flowchartStatement: null })
      continue
    }
    tidiedSourceLines.push(sourceLine)
  }
  flowchartDocument.sourceLines = tidiedSourceLines
}

// Deletes an arrow; both its boxes stay.
export function deletePapelizFlowchartArrow(mermaidDiagramSource: string, flowchartArrowIndex: number): string {
  const flowchartDocument = readFlowchartDocument(mermaidDiagramSource)
  if (flowchartDocument === null) return mermaidDiagramSource
  const arrowPlace = describeFlowchartDocument(flowchartDocument).flowchartArrowPlaces[flowchartArrowIndex]
  const flowchartStatement = arrowPlace === undefined ? null : flowchartDocument.sourceLines[arrowPlace.sourceLineIndex]?.flowchartStatement
  if (arrowPlace === undefined || flowchartStatement === undefined || flowchartStatement === null) return mermaidDiagramSource
  const { statementParts } = flowchartStatement
  writeFlowchartStatementPieces(flowchartDocument, arrowPlace.sourceLineIndex, [statementParts.slice(0, arrowPlace.arrowPartIndex), statementParts.slice(arrowPlace.arrowPartIndex + 1)])
  tidyFlowchartLinesAfterDelete(flowchartDocument, null, [flowchartArrowIndex])
  return writeFlowchartDocument(flowchartDocument)
}

// Deletes a box and every arrow to or from it.
export function deletePapelizFlowchartBox(mermaidDiagramSource: string, flowchartBoxId: string): string {
  const flowchartDocument = readFlowchartDocument(mermaidDiagramSource)
  if (flowchartDocument === null) return mermaidDiagramSource
  const deletedArrowIndexes = describeFlowchartDocument(flowchartDocument)
    .flowchart.flowchartArrows.filter((flowchartArrow) => flowchartArrow.fromFlowchartBoxId === flowchartBoxId || flowchartArrow.toFlowchartBoxId === flowchartBoxId)
    .map((flowchartArrow) => flowchartArrow.flowchartArrowIndex)
  // From the last line up, so cutting a line into pieces doesn't move the lines still to visit.
  for (let sourceLineIndex = flowchartDocument.sourceLines.length - 1; sourceLineIndex >= 0; sourceLineIndex -= 1) {
    const statementParts = flowchartDocument.sourceLines[sourceLineIndex]?.flowchartStatement?.statementParts
    if (statementParts === undefined || !statementParts.some((statementPart) => statementPart.flowchartPartKind === 'box' && statementPart.flowchartBoxId === flowchartBoxId)) continue
    const statementPieces: FlowchartPart[][] = [[]]
    statementParts.forEach((statementPart, partIndex) => {
      const currentPiece = statementPieces.at(-1) ?? []
      if (statementPart.flowchartPartKind === 'box') {
        if (statementPart.flowchartBoxId === flowchartBoxId) {
          // The arrow into the deleted box goes with it, and a new piece starts after it.
          if (currentPiece.at(-1)?.flowchartPartKind === 'arrow') currentPiece.pop()
          statementPieces.push([])
        } else {
          currentPiece.push(statementPart)
        }
        return
      }
      // An arrow out of the deleted box goes with it too.
      const previousPart = statementParts[partIndex - 1]
      if (previousPart?.flowchartPartKind === 'box' && previousPart.flowchartBoxId === flowchartBoxId) return
      currentPiece.push(statementPart)
    })
    writeFlowchartStatementPieces(flowchartDocument, sourceLineIndex, statementPieces.filter((statementPiece) => statementPiece.length > 0))
  }
  tidyFlowchartLinesAfterDelete(flowchartDocument, flowchartBoxId, deletedArrowIndexes)
  return writeFlowchartDocument(flowchartDocument)
}

// The box a drawn box stands for: Mermaid names it `<drawing id>-flowchart-<box id>-<count>`.
export function findPapelizFlowchartBoxIdForDrawnElementId(drawnElementId: string, mermaidDrawingElementId: string): string | null {
  const drawnBoxIdPrefix = `${mermaidDrawingElementId}-flowchart-`
  if (!drawnElementId.startsWith(drawnBoxIdPrefix)) return null
  const drawnBoxIdMatch = /^(.+)-\d+$/.exec(drawnElementId.slice(drawnBoxIdPrefix.length))
  return drawnBoxIdMatch?.[1] ?? null
}
