import type { Element as HastElement, ElementContent as HastElementContent, Root as HastRoot } from 'hast'
import { toHtml } from 'hast-util-to-html'
import { SKIP, visit } from 'unist-util-visit'
import type { PapelizDocxExportMermaidDiagramPngDrawer } from '../docx-export/papeliz-docx-export-pictures'
import { usePapelizNoteTypographyStore } from '../workspace/papeliz-note-typography-store'
import { papelizMdViewCalloutClassName, papelizMdViewCalloutTitleClassName } from './papeliz-remark-callouts'
import { papelizMdViewTagClassName } from './papeliz-remark-tags'
import { papelizMdViewUnresolvedWikilinkClassName, papelizMdViewWikilinkClassName } from './papeliz-remark-wikilinks'
import { renderPapelizMdViewNote } from './papeliz-md-view-render-pipeline'

// Copy and paste in MD View, so tables and diagrams keep their shape.
//
// A copy carries two things: the Markdown, for Papeliz and any Markdown app, and a formatted copy
// (HTML), for Word, Google Docs or an email: a real table, bold and links, and a diagram as a
// picture. A paste of formatted text from a web page, Word or Google Docs comes in as Markdown, its
// tables as tables. A paste of Papeliz's own copy takes its Markdown as it is.

export const papelizMdViewClipboardMarkerAttributeName = 'data-papeliz-clipboard'

const papelizClipboardTableCellStyle = 'border:1px solid #c5cbd3;padding:4px 8px;vertical-align:top'

function readHastClassNames(hastElement: HastElement): string[] {
  const classNames = hastElement.properties['className']
  return Array.isArray(classNames) ? classNames.map(String) : []
}

function readHastText(hastNode: HastElementContent | HastRoot): string {
  if (hastNode.type === 'text') return hastNode.value
  if (hastNode.type === 'element' || hastNode.type === 'root') return hastNode.children.map((childNode) => readHastText(childNode as HastElementContent)).join('')
  return ''
}

// The Mermaid source of a ```mermaid block in the rendered note, or null.
function readMermaidDiagramSource(hastElement: HastElement): string | null {
  if (hastElement.tagName !== 'pre') return null
  const codeElement = hastElement.children.find((childNode): childNode is HastElement => childNode.type === 'element' && childNode.tagName === 'code')
  if (codeElement === undefined || !readHastClassNames(codeElement).includes('language-mermaid')) return null
  return readHastText(codeElement).replace(/\n$/, '')
}

export function collectPapelizMdViewClipboardDiagramSources(markdownText: string): string[] {
  const mermaidDiagramSources: string[] = []
  visit(renderPapelizMdViewClipboardHast(markdownText), 'element', (hastElement) => {
    const mermaidDiagramSource = readMermaidDiagramSource(hastElement)
    if (mermaidDiagramSource !== null) mermaidDiagramSources.push(mermaidDiagramSource)
  })
  return mermaidDiagramSources
}

function renderPapelizMdViewClipboardHast(markdownText: string): HastRoot {
  return renderPapelizMdViewNote(markdownText, { resolveWikilinkTarget: () => null, fromVaultNoteRelativePath: null }).noteHastRoot
}

// The formatted copy: plain HTML that word processors and email read well, with the table's lines
// drawn in, Papeliz's own classes taken off, and each diagram as its picture where one was drawn.
export function renderPapelizMdViewClipboardHtml(markdownText: string, diagramPictureDataUrls: ReadonlyMap<string, string>): string {
  const clipboardHastRoot = renderPapelizMdViewClipboardHast(markdownText)
  visit(clipboardHastRoot, 'element', (hastElement, elementIndex, parentNode) => {
    const mermaidDiagramSource = readMermaidDiagramSource(hastElement)
    if (mermaidDiagramSource !== null) {
      const diagramPictureDataUrl = diagramPictureDataUrls.get(mermaidDiagramSource)
      if (diagramPictureDataUrl !== undefined && parentNode !== undefined && elementIndex !== undefined) {
        parentNode.children[elementIndex] = { type: 'element', tagName: 'p', properties: {}, children: [{ type: 'element', tagName: 'img', properties: { src: diagramPictureDataUrl, alt: 'Diagram' }, children: [] }] }
      }
      return SKIP
    }
    const classNames = readHastClassNames(hastElement)
    // A wikilink and a tag read as their words.
    if ((classNames.includes(papelizMdViewWikilinkClassName) || classNames.includes(papelizMdViewUnresolvedWikilinkClassName) || classNames.includes(papelizMdViewTagClassName)) && parentNode !== undefined && elementIndex !== undefined) {
      parentNode.children.splice(elementIndex, 1, ...hastElement.children)
      return [SKIP, elementIndex]
    }
    if (classNames.includes(papelizMdViewCalloutClassName)) hastElement.tagName = 'blockquote'
    if (classNames.includes(papelizMdViewCalloutTitleClassName)) hastElement.children = [{ type: 'element', tagName: 'strong', properties: {}, children: hastElement.children }]
    // A picture from the vault means nothing outside Papeliz: its description stays.
    if (hastElement.tagName === 'img' && !/^(https?:|data:image\/)/i.test(String(hastElement.properties['src'] ?? '')) && parentNode !== undefined && elementIndex !== undefined) {
      parentNode.children[elementIndex] = { type: 'text', value: String(hastElement.properties['alt'] ?? '') }
      return SKIP
    }
    if (hastElement.tagName === 'table') hastElement.properties['style'] = 'border-collapse:collapse'
    if (hastElement.tagName === 'th' || hastElement.tagName === 'td') {
      const cellAlignment = hastElement.properties['align']
      hastElement.properties['style'] = typeof cellAlignment === 'string' ? `${papelizClipboardTableCellStyle};text-align:${cellAlignment}` : papelizClipboardTableCellStyle
    }
    for (const propertyName of Object.keys(hastElement.properties)) {
      if (propertyName === 'className' || propertyName.startsWith('data')) delete hastElement.properties[propertyName]
    }
    return undefined
  })
  return `<meta charset="utf-8"><div ${papelizMdViewClipboardMarkerAttributeName}="">${toHtml(clipboardHastRoot)}</div>`
}

function encodePngBytesAsDataUrl(pngBytes: Uint8Array): string {
  let pngBinaryText = ''
  for (let byteIndex = 0; byteIndex < pngBytes.length; byteIndex += 0x8000) {
    pngBinaryText += String.fromCharCode(...pngBytes.subarray(byteIndex, byteIndex + 0x8000))
  }
  return `data:image/png;base64,${btoa(pngBinaryText)}`
}

// Word's diagram pictures, loaded the first time a copy holds a diagram.
let papelizClipboardDiagramPngDrawer: Promise<PapelizDocxExportMermaidDiagramPngDrawer> | null = null

async function drawClipboardDiagramPictures(mermaidDiagramSources: readonly string[]): Promise<Map<string, string>> {
  const diagramPictureDataUrls = new Map<string, string>()
  if (mermaidDiagramSources.length === 0) return diagramPictureDataUrls
  papelizClipboardDiagramPngDrawer ??= import('../docx-export/papeliz-docx-export-pictures').then((docxExportPictures) =>
    docxExportPictures.createPapelizDocxExportMermaidDiagramPngDrawerOnPage(),
  )
  const drawPapelizClipboardDiagramPng = await papelizClipboardDiagramPngDrawer
  const noteFontFamily = usePapelizNoteTypographyStore.getState().noteFontFamily
  for (const mermaidDiagramSource of new Set(mermaidDiagramSources)) {
    const diagramPngResult = await drawPapelizClipboardDiagramPng(mermaidDiagramSource, noteFontFamily).catch(() => null)
    if (diagramPngResult !== null && 'docxExportPicture' in diagramPngResult) {
      diagramPictureDataUrls.set(mermaidDiagramSource, encodePngBytesAsDataUrl(diagramPngResult.docxExportPicture.pictureBytes))
    }
  }
  return diagramPictureDataUrls
}

// Diagrams become pictures after the copy itself, which can't wait: the clipboard first gets the
// Markdown and the formatted copy with each diagram as its text, then the pictures as they are drawn.
function writeClipboardDiagramPicturesLater(markdownText: string, mermaidDiagramSources: readonly string[]): void {
  if (mermaidDiagramSources.length === 0 || typeof ClipboardItem === 'undefined' || typeof navigator.clipboard?.write !== 'function') return
  const clipboardHtmlBlob = drawClipboardDiagramPictures(mermaidDiagramSources).then(
    (diagramPictureDataUrls) => new Blob([renderPapelizMdViewClipboardHtml(markdownText, diagramPictureDataUrls)], { type: 'text/html' }),
  )
  void navigator.clipboard
    .write([new ClipboardItem({ 'text/plain': new Blob([markdownText], { type: 'text/plain' }), 'text/html': clipboardHtmlBlob })])
    .catch(() => undefined)
}

// Ctrl+C and Ctrl+X in MD View: the selection's Markdown and its formatted copy.
export function writePapelizMdViewCopyToClipboardEvent(clipboardEvent: ClipboardEvent, markdownText: string): boolean {
  const clipboardData = clipboardEvent.clipboardData
  if (clipboardData === null) return false
  clipboardData.setData('text/plain', markdownText)
  clipboardData.setData('text/html', renderPapelizMdViewClipboardHtml(markdownText, new Map()))
  clipboardEvent.preventDefault()
  writeClipboardDiagramPicturesLater(markdownText, collectPapelizMdViewClipboardDiagramSources(markdownText))
  return true
}

// Copy from a menu (Copy Table), where there is no copy event to write into.
export async function writePapelizMarkdownToClipboard(markdownText: string): Promise<boolean> {
  try {
    if (typeof ClipboardItem !== 'undefined' && typeof navigator.clipboard?.write === 'function') {
      const mermaidDiagramSources = collectPapelizMdViewClipboardDiagramSources(markdownText)
      const clipboardHtmlBlob = drawClipboardDiagramPictures(mermaidDiagramSources).then(
        (diagramPictureDataUrls) => new Blob([renderPapelizMdViewClipboardHtml(markdownText, diagramPictureDataUrls)], { type: 'text/html' }),
      )
      await navigator.clipboard.write([new ClipboardItem({ 'text/plain': new Blob([markdownText], { type: 'text/plain' }), 'text/html': clipboardHtmlBlob })])
      return true
    }
    await navigator.clipboard.writeText(markdownText)
    return true
  } catch {
    return false
  }
}

// --- Paste: formatted text from outside, as Markdown ---

const papelizClipboardBlockTagNames = new Set([
  'address', 'article', 'aside', 'blockquote', 'dd', 'details', 'div', 'dl', 'dt', 'figcaption', 'figure', 'footer', 'form', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'header', 'hr', 'li', 'main', 'nav', 'ol', 'p', 'pre', 'section', 'table', 'ul', 'center',
])
const papelizClipboardSkippedTagNames = new Set(['script', 'style', 'meta', 'title', 'head', 'template', 'noscript', 'link', 'button', 'select', 'textarea', 'svg', 'colgroup', 'col'])

// Characters that would turn plain words into Markdown.
function escapeMarkdownText(plainText: string): string {
  return plainText
    .replace(/[\\`*[\]]/g, (markdownCharacter) => `\\${markdownCharacter}`)
    .replace(/(^|[^\p{L}\p{N}])_|_(?=[^\p{L}\p{N}]|$)/gu, (underscoreText) => underscoreText.replace('_', '\\_'))
    .replace(/<(?=[A-Za-z/!])/g, '\\<')
}

function readElementStyle(htmlElement: Element, cssPropertyName: string): string {
  return htmlElement instanceof HTMLElement ? htmlElement.style.getPropertyValue(cssPropertyName).trim().toLowerCase() : ''
}

function isBoldElement(htmlElement: Element): boolean {
  const fontWeight = readElementStyle(htmlElement, 'font-weight')
  if (fontWeight === 'normal' || (/^\d+$/.test(fontWeight) && Number(fontWeight) < 600)) return false
  if (htmlElement.localName === 'b' || htmlElement.localName === 'strong') return true
  return fontWeight === 'bold' || fontWeight === 'bolder' || (/^\d+$/.test(fontWeight) && Number(fontWeight) >= 600)
}

function isItalicElement(htmlElement: Element): boolean {
  const fontStyle = readElementStyle(htmlElement, 'font-style')
  if (fontStyle === 'normal') return false
  return htmlElement.localName === 'em' || htmlElement.localName === 'i' || fontStyle === 'italic'
}

function isStruckElement(htmlElement: Element): boolean {
  return ['s', 'del', 'strike'].includes(htmlElement.localName) || readElementStyle(htmlElement, 'text-decoration').includes('line-through') || readElementStyle(htmlElement, 'text-decoration-line').includes('line-through')
}

// Wraps text in a mark (`**`, `*`, `~~`) with the mark against the words: spaces stay outside it.
function wrapInlineMarkdown(innerMarkdown: string, openingMark: string, closingMark = openingMark): string {
  const innerMatch = /^(\s*)([\s\S]*?)(\s*)$/.exec(innerMarkdown)
  const [, leadingSpace = '', innerWords = '', trailingSpace = ''] = innerMatch ?? []
  return innerWords === '' ? innerMarkdown : `${leadingSpace}${openingMark}${innerWords}${closingMark}${trailingSpace}`
}

function convertInlineNodes(parentNode: Node, isInsideTableCell: boolean): string {
  return [...parentNode.childNodes].map((childNode) => convertInlineNode(childNode, isInsideTableCell)).join('')
}

function convertInlineNode(htmlNode: Node, isInsideTableCell: boolean): string {
  if (htmlNode.nodeType === Node.TEXT_NODE) return escapeMarkdownText((htmlNode.textContent ?? '').replace(/\s+/g, ' '))
  if (!(htmlNode instanceof Element) || papelizClipboardSkippedTagNames.has(htmlNode.localName)) return ''
  const htmlElement = htmlNode
  switch (htmlElement.localName) {
    case 'br':
      return isInsideTableCell ? ' ' : '\n'
    case 'img': {
      const pictureSource = htmlElement.getAttribute('src') ?? ''
      const pictureDescription = (htmlElement.getAttribute('alt') ?? '').replace(/[[\]]/g, '')
      return /^https:\/\//i.test(pictureSource) ? `![${pictureDescription}](${pictureSource.replace(/\s/g, '%20')})` : escapeMarkdownText(pictureDescription)
    }
    case 'code': {
      const codeText = (htmlElement.textContent ?? '').replace(/\s+/g, ' ')
      if (codeText.trim() === '') return codeText
      const codeFence = codeText.includes('`') ? '``' : '`'
      return `${codeFence}${codeFence.length > 1 ? ' ' : ''}${codeText}${codeFence.length > 1 ? ' ' : ''}${codeFence}`
    }
    case 'input':
      return ''
    default:
      break
  }
  let inlineMarkdown = convertInlineNodes(htmlElement, isInsideTableCell)
  if (htmlElement.localName === 'a') {
    const linkHref = htmlElement.getAttribute('href') ?? ''
    if (/^(https?:|mailto:)/i.test(linkHref) && inlineMarkdown.trim() !== '') inlineMarkdown = wrapInlineMarkdown(inlineMarkdown, '[', `](${linkHref.replace(/\s/g, '%20').replace(/\)/g, '%29')})`)
  }
  if (htmlElement.localName === 'u') inlineMarkdown = wrapInlineMarkdown(inlineMarkdown, '<u>', '</u>')
  if (isStruckElement(htmlElement)) inlineMarkdown = wrapInlineMarkdown(inlineMarkdown, '~~')
  if (isItalicElement(htmlElement)) inlineMarkdown = wrapInlineMarkdown(inlineMarkdown, '*')
  if (isBoldElement(htmlElement)) inlineMarkdown = wrapInlineMarkdown(inlineMarkdown, '**')
  return inlineMarkdown
}

// A cell's words on one line: its paragraphs and line breaks become spaces, its `|`s are escaped.
function convertTableCell(tableCellElement: Element): string {
  return convertInlineNodes(tableCellElement, true)
    .replace(/\n+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\|/g, '\\|')
}

function readCellAlignment(tableCellElement: Element): string {
  return (tableCellElement.getAttribute('align') ?? readElementStyle(tableCellElement, 'text-align')).toLowerCase()
}

function convertTable(tableElement: Element): string {
  const tableRowElements = [...tableElement.querySelectorAll('tr')].filter((tableRowElement) => tableRowElement.closest('table') === tableElement)
  const tableRows = tableRowElements
    .map((tableRowElement) => [...tableRowElement.children].filter((cellElement) => cellElement.localName === 'td' || cellElement.localName === 'th'))
    .filter((tableRowCells) => tableRowCells.length > 0)
  if (tableRows.length === 0) return ''
  const tableColumnCount = Math.max(...tableRows.map((tableRowCells) => tableRowCells.length))
  const formatRow = (cellTexts: readonly string[]) =>
    `| ${Array.from({ length: tableColumnCount }, (_unusedValue, tableColumnIndex) => cellTexts[tableColumnIndex] ?? '').join(' | ')} |`
  const [headerRowCells = [], ...bodyRows] = tableRows
  const delimiterCells = Array.from({ length: tableColumnCount }, (_unusedValue, tableColumnIndex) => {
    const headerCellElement = headerRowCells[tableColumnIndex]
    const columnAlignment = headerCellElement === undefined ? '' : readCellAlignment(headerCellElement)
    if (columnAlignment === 'center') return ':---:'
    if (columnAlignment === 'right') return '---:'
    return '---'
  })
  return [formatRow(headerRowCells.map(convertTableCell)), formatRow(delimiterCells), ...bodyRows.map((bodyRowCells) => formatRow(bodyRowCells.map(convertTableCell)))].join('\n')
}

function convertList(listElement: Element, listDepth: number): string {
  const isNumbered = listElement.localName === 'ol'
  const listIndent = '   '.repeat(listDepth)
  const listLines: string[] = []
  let listItemNumber = Number(listElement.getAttribute('start') ?? '1') || 1
  for (const listItemElement of listElement.children) {
    if (listItemElement.localName !== 'li') continue
    const taskCheckbox = listItemElement.querySelector(':scope > input[type="checkbox"], :scope > p > input[type="checkbox"]')
    const listMarker = isNumbered ? `${listItemNumber}.` : '-'
    listItemNumber += 1
    const taskMarker = taskCheckbox === null ? '' : (taskCheckbox as HTMLInputElement).checked || taskCheckbox.hasAttribute('checked') ? '[x] ' : '[ ] '
    const itemTextParts: string[] = []
    const nestedListParts: string[] = []
    for (const itemChildNode of listItemElement.childNodes) {
      if (itemChildNode instanceof Element && (itemChildNode.localName === 'ul' || itemChildNode.localName === 'ol')) nestedListParts.push(convertList(itemChildNode, listDepth + 1))
      else itemTextParts.push(itemChildNode instanceof Element && papelizClipboardBlockTagNames.has(itemChildNode.localName) ? ` ${convertInlineNodes(itemChildNode, false)} ` : convertInlineNode(itemChildNode, false))
    }
    const itemText = itemTextParts.join('').replace(/\s*\n\s*/g, ' ').replace(/\s+/g, ' ').trim()
    listLines.push(`${listIndent}${listMarker} ${taskMarker}${itemText}`.trimEnd(), ...nestedListParts)
  }
  return listLines.join('\n')
}

function convertBlockElement(htmlElement: Element): string[] {
  const tagName = htmlElement.localName
  const headingMatch = /^h([1-6])$/.exec(tagName)
  if (headingMatch !== null) {
    const headingText = convertInlineNodes(htmlElement, false).replace(/\s+/g, ' ').trim()
    return headingText === '' ? [] : [`${'#'.repeat(Number(headingMatch[1]))} ${headingText}`]
  }
  switch (tagName) {
    case 'table': {
      const tableMarkdown = convertTable(htmlElement)
      return tableMarkdown === '' ? [] : [tableMarkdown]
    }
    case 'ul':
    case 'ol': {
      const listMarkdown = convertList(htmlElement, 0)
      return listMarkdown === '' ? [] : [listMarkdown]
    }
    case 'pre': {
      const codeText = (htmlElement.textContent ?? '').replace(/\n$/, '')
      const codeLanguage = /language-([\w-]+)/.exec(htmlElement.querySelector('code')?.className ?? '')?.[1] ?? ''
      const codeFence = codeText.includes('```') ? '~~~' : '```'
      return [`${codeFence}${codeLanguage}\n${codeText}\n${codeFence}`]
    }
    case 'hr':
      return ['---']
    case 'blockquote': {
      const quotedBlocks = convertBlockChildren(htmlElement)
      return quotedBlocks.length === 0 ? [] : [quotedBlocks.join('\n\n').split('\n').map((quotedLine) => (quotedLine === '' ? '>' : `> ${quotedLine}`)).join('\n')]
    }
    default:
      return convertBlockChildren(htmlElement)
  }
}

// A container's blocks; runs of inline content between them become paragraphs.
function convertBlockChildren(parentElement: Element): string[] {
  const convertedBlocks: string[] = []
  let inlineRun = ''
  const endInlineRun = () => {
    for (const paragraphText of inlineRun.split(/\n{2,}/)) {
      const cleanedParagraph = paragraphText.split('\n').map((paragraphLine) => paragraphLine.replace(/\s+/g, ' ').trim()).filter((paragraphLine) => paragraphLine !== '').join('\n')
      if (cleanedParagraph !== '') convertedBlocks.push(cleanedParagraph)
    }
    inlineRun = ''
  }
  for (const childNode of parentElement.childNodes) {
    if (childNode instanceof Element && papelizClipboardSkippedTagNames.has(childNode.localName)) continue
    if (childNode instanceof Element && (papelizClipboardBlockTagNames.has(childNode.localName) || childNode.querySelector('table, p, div, ul, ol, h1, h2, h3, h4, h5, h6, pre, blockquote') !== null)) {
      endInlineRun()
      convertedBlocks.push(...convertBlockElement(childNode))
      continue
    }
    inlineRun += convertInlineNode(childNode, false)
  }
  endInlineRun()
  return convertedBlocks
}

// Formatted text from outside Papeliz as Markdown, or null to paste the plain text instead: Papeliz's
// own copies (whose plain text is the Markdown) and text with no formatting worth keeping.
export function convertPapelizClipboardHtmlToMarkdown(clipboardHtml: string): string | null {
  const clipboardDocument = new DOMParser().parseFromString(clipboardHtml, 'text/html')
  const clipboardBody = clipboardDocument.body
  if (clipboardBody.querySelector(`[${papelizMdViewClipboardMarkerAttributeName}]`) !== null) return null
  if (clipboardBody.querySelector('table, h1, h2, h3, h4, h5, h6, ul, ol, strong, b, em, i, u, s, del, strike, a[href], code, pre, blockquote, span[style]') === null) return null
  const convertedMarkdown = convertBlockChildren(clipboardBody).join('\n\n').replace(/\n{3,}/g, '\n\n').trim()
  return convertedMarkdown === '' ? null : convertedMarkdown
}
