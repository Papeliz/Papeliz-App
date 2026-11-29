import type { Nodes as MdastNodes, Root as MdastRoot } from 'mdast'
import remarkFrontmatter from 'remark-frontmatter'
import remarkGfm from 'remark-gfm'
import remarkParse from 'remark-parse'
import { unified } from 'unified'
import { visit } from 'unist-util-visit'
import {
  getVaultNoteTitle,
  isVaultNoteFileName,
  isVaultRelativePathInTrash,
  papelizVaultNoteFileExtension,
} from '../vault/papeliz-vault-relative-paths'
import { createPapelizWikilinkTargetResolver, type PapelizWikilinkTargetResolver } from './papeliz-wikilink-targets'

// Updates wikilinks in one Markdown note after one or more vault notes are renamed or moved.
// Parses the note with the same Markdown grammar as MD View and the note index, and scans raw note
// text outside parsed code, inline code, YAML frontmatter, raw HTML, and Markdown link/image ranges
// so emphasis or strikethrough marks inside `[[...]]` never split a wikilink while non-prose ranges,
// line endings and surrounding formatting stay untouched.

export interface PapelizVaultNotePathRename {
  fromVaultNoteRelativePath: string
  toVaultNoteRelativePath: string
}

export interface PapelizWikilinkRenameRewriteInput {
  vaultNoteText: string
  sourceVaultNoteRelativePathBeforeRename: string
  sourceVaultNoteRelativePathAfterRename: string
  vaultNoteRelativePathsBeforeRename: readonly string[]
  vaultNoteRelativePathsAfterRename: readonly string[]
  renamedVaultNotePaths: readonly PapelizVaultNotePathRename[]
  resolveWikilinkTargetBeforeRename?: PapelizWikilinkTargetResolver
  resolveWikilinkTargetAfterRename?: PapelizWikilinkTargetResolver
}

export interface PapelizWikilinkRenameRewriteResult {
  rewrittenVaultNoteText: string
  updatedWikilinkCount: number
}

interface PapelizWikilinkRawInnerParts {
  rawLeadingTargetWhitespace: string
  trimmedTargetNoteName: string
  rawTrailingTargetWhitespace: string
  rawHeadingSuffix: string
  rawLabelSuffix: string
}

interface PapelizWikilinkSourceReplacement {
  replacementStartOffset: number
  replacementEndOffset: number
  replacementWikilinkText: string
}

export interface PapelizPreparedMarkdownForWikilinkParsing {
  parsedMarkdownText: string
  insertedEscapeOffsetsInParsedText: number[]
}

export interface PapelizScannedWikilinkMatch {
  wikilinkStartOffset: number
  wikilinkEndOffset: number
  wikilinkRawText: string
  wikilinkEmbedPrefix: string
  rawWikilinkInnerText: string
  rawInnerParts: PapelizWikilinkRawInnerParts
}

const papelizWikilinkRewriteMarkdownParser = unified()
  .use(remarkParse)
  .use(remarkFrontmatter, ['yaml'])
  .use(remarkGfm)

const papelizWikilinkRawPattern = /(!?)\[\[([^[\]\n]+?)\]\]/g
const papelizWikilinkUnsafeTargetCharacterPattern = /[#|[\]\r\n]/
const papelizCodeFenceLinePattern = /^ {0,3}(`{3,}|~{3,})(.*)$/
const papelizFrontmatterOpeningPattern = /^---[ \t]*$/
const papelizFrontmatterClosingPattern = /^(?:---|\.\.\.)[ \t]*$/
const papelizTableRowStartPattern = /^ {0,3}\|/
const papelizBlockQuotePrefixPattern = /^(?: {0,3}> ?)+/
const papelizGfmTableDelimiterRowPattern = /^ {0,3}\|?[ \t]*:?-{1,}:?[ \t]*(?:\|[ \t]*:?-{1,}:?[ \t]*)*\|?[ \t]*$/
const papelizTableTerminatingBlockPattern = /^ {0,3}(?:#{1,6}(?:[ \t]|$)|(?:`{3,}|~{3,})|(?:[-*_][ \t]*){3,}$)/

const papelizWikilinkExcludedMdastNodeTypes: ReadonlySet<string> = new Set([
  'code',
  'inlineCode',
  'yaml',
  'html',
  'link',
  'linkReference',
  'image',
  'imageReference',
  'definition',
])

function findLineEndIndex(markdownText: string, lineStartIndex: number): number {
  const newlineIndex = markdownText.indexOf('\n', lineStartIndex)
  return newlineIndex === -1 ? markdownText.length : newlineIndex
}

function stripTrailingCarriageReturn(markdownLine: string): string {
  return markdownLine.endsWith('\r') ? markdownLine.slice(0, -1) : markdownLine
}

function readBlockQuotePrefixDepth(markdownLine: string): number {
  const blockQuotePrefixMatch = papelizBlockQuotePrefixPattern.exec(markdownLine)
  if (blockQuotePrefixMatch === null) return 0
  let quoteMarkerCount = 0
  for (let characterIndex = 0; characterIndex < blockQuotePrefixMatch[0].length; characterIndex += 1) {
    if (blockQuotePrefixMatch[0].charAt(characterIndex) === '>') quoteMarkerCount += 1
  }
  return quoteMarkerCount
}

function stripOptionalBlockQuotePrefix(markdownLine: string): string {
  return markdownLine.replace(papelizBlockQuotePrefixPattern, '')
}

function isGfmTableDelimiterRowLine(markdownLine: string): boolean {
  const lineWithoutBlockQuote = stripOptionalBlockQuotePrefix(markdownLine)
  return lineWithoutBlockQuote.includes('|') && papelizGfmTableDelimiterRowPattern.test(lineWithoutBlockQuote)
}

function canLineStartOrContinueGfmTable(markdownLine: string): boolean {
  const lineWithoutBlockQuote = stripOptionalBlockQuotePrefix(markdownLine)
  if (lineWithoutBlockQuote.trim().length === 0) return false
  return !papelizTableTerminatingBlockPattern.test(lineWithoutBlockQuote)
}

// Finds where a leading YAML frontmatter block ends (the offset right after its closing line), or
// -1 when the note does not start with a closed YAML frontmatter block.
function findLeadingFrontmatterEndOffset(vaultNoteText: string): number {
  const firstLineEndIndex = findLineEndIndex(vaultNoteText, 0)
  const firstLineText = stripTrailingCarriageReturn(vaultNoteText.slice(0, firstLineEndIndex))
  if (!papelizFrontmatterOpeningPattern.test(firstLineText) || firstLineEndIndex === vaultNoteText.length) return -1
  let lineCursorIndex = firstLineEndIndex + 1
  while (lineCursorIndex <= vaultNoteText.length) {
    const lineEndIndex = findLineEndIndex(vaultNoteText, lineCursorIndex)
    const lineText = stripTrailingCarriageReturn(vaultNoteText.slice(lineCursorIndex, lineEndIndex))
    if (papelizFrontmatterClosingPattern.test(lineText)) {
      return lineEndIndex === vaultNoteText.length ? lineEndIndex : lineEndIndex + 1
    }
    if (lineEndIndex === vaultNoteText.length) break
    lineCursorIndex = lineEndIndex + 1
  }
  return -1
}

// Finds the closing backtick run matching `backtickRunLength` on one line, or -1 if unclosed.
function findClosingBacktickRunIndex(markdownLine: string, searchStartIndex: number, backtickRunLength: number): number {
  let scanIndex = searchStartIndex
  while (scanIndex < markdownLine.length) {
    if (markdownLine.charAt(scanIndex) !== '`') {
      scanIndex += 1
      continue
    }
    let runEndIndex = scanIndex
    while (runEndIndex < markdownLine.length && markdownLine.charAt(runEndIndex) === '`') runEndIndex += 1
    if (runEndIndex - scanIndex === backtickRunLength) return runEndIndex
    scanIndex = runEndIndex
  }
  return -1
}

interface PapelizMarkdownLineEntry {
  rawLineWithNewline: string
  lineWithoutNewline: string
  isInsideCodeFence: boolean
}

// Escapes bare `|` inside wikilinks on both leading-pipe and headerless-pipe GFM table rows
// strictly for remark-gfm parsing so cells with `[[Note|Label]]` stay intact in one table cell,
// while recording each synthetic `\` offset so AST positions map back to the original note text.
export function preparePapelizMarkdownForWikilinkParsing(vaultNoteText: string): PapelizPreparedMarkdownForWikilinkParsing {
  if (!vaultNoteText.includes('[[') || !vaultNoteText.includes('|')) {
    return { parsedMarkdownText: vaultNoteText, insertedEscapeOffsetsInParsedText: [] }
  }
  const insertedEscapeOffsetsInParsedText: number[] = []
  const parsedMarkdownChunks: string[] = []
  let parsedMarkdownLength = 0
  const appendParsedChunk = (chunkText: string) => {
    parsedMarkdownChunks.push(chunkText)
    parsedMarkdownLength += chunkText.length
  }

  let lineCursorIndex = 0
  const frontmatterEndOffset = findLeadingFrontmatterEndOffset(vaultNoteText)
  if (frontmatterEndOffset > 0) {
    appendParsedChunk(vaultNoteText.slice(0, frontmatterEndOffset))
    lineCursorIndex = frontmatterEndOffset
  }

  const bodyLines: PapelizMarkdownLineEntry[] = []
  let openCodeFenceCharacter: '`' | '~' | null = null
  let openCodeFenceLength = 0

  while (lineCursorIndex < vaultNoteText.length) {
    const lineEndIndex = findLineEndIndex(vaultNoteText, lineCursorIndex)
    const rawLineWithNewline = vaultNoteText.slice(lineCursorIndex, lineEndIndex === vaultNoteText.length ? lineEndIndex : lineEndIndex + 1)
    const lineWithoutNewline = stripTrailingCarriageReturn(vaultNoteText.slice(lineCursorIndex, lineEndIndex))
    lineCursorIndex = lineEndIndex === vaultNoteText.length ? vaultNoteText.length : lineEndIndex + 1

    const codeFenceMatch = papelizCodeFenceLinePattern.exec(lineWithoutNewline)
    if (openCodeFenceCharacter === null) {
      if (codeFenceMatch !== null) {
        const fenceChars = codeFenceMatch[1] ?? ''
        const fenceInfo = codeFenceMatch[2] ?? ''
        if (!(fenceChars.startsWith('`') && fenceInfo.includes('`'))) {
          openCodeFenceCharacter = fenceChars.charAt(0) as '`' | '~'
          openCodeFenceLength = fenceChars.length
        }
        bodyLines.push({ rawLineWithNewline, lineWithoutNewline, isInsideCodeFence: true })
        continue
      }
      bodyLines.push({ rawLineWithNewline, lineWithoutNewline, isInsideCodeFence: false })
    } else {
      if (codeFenceMatch !== null) {
        const fenceChars = codeFenceMatch[1] ?? ''
        const fenceTrailing = codeFenceMatch[2] ?? ''
        if (fenceChars.charAt(0) === openCodeFenceCharacter && fenceChars.length >= openCodeFenceLength && fenceTrailing.trim() === '') {
          openCodeFenceCharacter = null
          openCodeFenceLength = 0
        }
      }
      bodyLines.push({ rawLineWithNewline, lineWithoutNewline, isInsideCodeFence: true })
    }
  }

  const tableRowLineIndices = new Set<number>()
  for (let lineIndex = 0; lineIndex < bodyLines.length; lineIndex += 1) {
    const bodyLineEntry = bodyLines[lineIndex]!
    if (bodyLineEntry.isInsideCodeFence) continue
    const lineWithoutBlockQuote = stripOptionalBlockQuotePrefix(bodyLineEntry.lineWithoutNewline)
    if (papelizTableRowStartPattern.test(lineWithoutBlockQuote)) {
      tableRowLineIndices.add(lineIndex)
    }
    if (lineIndex > 0 && isGfmTableDelimiterRowLine(bodyLineEntry.lineWithoutNewline)) {
      const headerLineEntry = bodyLines[lineIndex - 1]!
      const delimiterQuoteDepth = readBlockQuotePrefixDepth(bodyLineEntry.lineWithoutNewline)
      if (
        !headerLineEntry.isInsideCodeFence &&
        readBlockQuotePrefixDepth(headerLineEntry.lineWithoutNewline) === delimiterQuoteDepth &&
        canLineStartOrContinueGfmTable(headerLineEntry.lineWithoutNewline) &&
        stripOptionalBlockQuotePrefix(headerLineEntry.lineWithoutNewline).includes('|')
      ) {
        tableRowLineIndices.add(lineIndex - 1)
        for (let rowIndex = lineIndex + 1; rowIndex < bodyLines.length; rowIndex += 1) {
          const rowLineEntry = bodyLines[rowIndex]!
          if (
            rowLineEntry.isInsideCodeFence ||
            readBlockQuotePrefixDepth(rowLineEntry.lineWithoutNewline) !== delimiterQuoteDepth ||
            !canLineStartOrContinueGfmTable(rowLineEntry.lineWithoutNewline)
          ) {
            break
          }
          if (stripOptionalBlockQuotePrefix(rowLineEntry.lineWithoutNewline).includes('|')) {
            tableRowLineIndices.add(rowIndex)
          }
        }
      }
    }
  }

  for (let lineIndex = 0; lineIndex < bodyLines.length; lineIndex += 1) {
    const { rawLineWithNewline, lineWithoutNewline, isInsideCodeFence } = bodyLines[lineIndex]!
    if (isInsideCodeFence || !tableRowLineIndices.has(lineIndex) || !lineWithoutNewline.includes('[[') || !lineWithoutNewline.includes('|')) {
      appendParsedChunk(rawLineWithNewline)
      continue
    }

    let characterIndex = 0
    while (characterIndex < rawLineWithNewline.length) {
      const currentCharacter = rawLineWithNewline.charAt(characterIndex)
      if (currentCharacter === '`') {
        let runEndIndex = characterIndex
        while (runEndIndex < rawLineWithNewline.length && rawLineWithNewline.charAt(runEndIndex) === '`') runEndIndex += 1
        const backtickRunLength = runEndIndex - characterIndex
        const closingEndIndex = findClosingBacktickRunIndex(rawLineWithNewline, runEndIndex, backtickRunLength)
        const spanEndIndex = closingEndIndex === -1 ? runEndIndex : closingEndIndex
        const codeSpanSlice = rawLineWithNewline.slice(characterIndex, spanEndIndex)
        if (closingEndIndex !== -1 && codeSpanSlice.includes('|')) {
          for (let codeIndex = 0; codeIndex < codeSpanSlice.length; codeIndex += 1) {
            const codeCharacter = codeSpanSlice.charAt(codeIndex)
            if (codeCharacter === '|' && (codeIndex === 0 || codeSpanSlice.charAt(codeIndex - 1) !== '\\')) {
              insertedEscapeOffsetsInParsedText.push(parsedMarkdownLength)
              appendParsedChunk('\\|')
            } else {
              appendParsedChunk(codeCharacter)
            }
          }
        } else {
          appendParsedChunk(codeSpanSlice)
        }
        characterIndex = spanEndIndex
        continue
      }
      if (currentCharacter === '\\' && characterIndex + 1 < rawLineWithNewline.length) {
        appendParsedChunk(rawLineWithNewline.slice(characterIndex, characterIndex + 2))
        characterIndex += 2
        continue
      }
      if (rawLineWithNewline.startsWith('[[', characterIndex)) {
        const wikilinkCloseIndex = rawLineWithNewline.indexOf(']]', characterIndex + 2)
        if (wikilinkCloseIndex > characterIndex + 2) {
          const wikilinkInnerRaw = rawLineWithNewline.slice(characterIndex + 2, wikilinkCloseIndex)
          if (!wikilinkInnerRaw.includes('[') && !wikilinkInnerRaw.includes(']')) {
            appendParsedChunk('[[')
            for (let innerIndex = 0; innerIndex < wikilinkInnerRaw.length; innerIndex += 1) {
              const innerCharacter = wikilinkInnerRaw.charAt(innerIndex)
              if (innerCharacter === '|' && (innerIndex === 0 || wikilinkInnerRaw.charAt(innerIndex - 1) !== '\\')) {
                insertedEscapeOffsetsInParsedText.push(parsedMarkdownLength)
                appendParsedChunk('\\|')
              } else {
                appendParsedChunk(innerCharacter)
              }
            }
            appendParsedChunk(']]')
            characterIndex = wikilinkCloseIndex + 2
            continue
          }
        }
      }
      appendParsedChunk(currentCharacter)
      characterIndex += 1
    }
  }

  if (insertedEscapeOffsetsInParsedText.length === 0) {
    return { parsedMarkdownText: vaultNoteText, insertedEscapeOffsetsInParsedText }
  }
  return { parsedMarkdownText: parsedMarkdownChunks.join(''), insertedEscapeOffsetsInParsedText }
}

function mapParsedOffsetToOriginalOffset(parsedOffset: number, insertedEscapeOffsetsInParsedText: readonly number[]): number {
  if (insertedEscapeOffsetsInParsedText.length === 0) return parsedOffset
  let lowIndex = 0
  let highIndex = insertedEscapeOffsetsInParsedText.length
  while (lowIndex < highIndex) {
    const midIndex = (lowIndex + highIndex) >> 1
    if ((insertedEscapeOffsetsInParsedText[midIndex] ?? 0) < parsedOffset) lowIndex = midIndex + 1
    else highIndex = midIndex
  }
  return parsedOffset - lowIndex
}

// Splits the raw text inside `[[...]]` while preserving leading/trailing whitespace, `#Heading`,
// and `|Label` or `\|Label` verbatim so only the note target portion changes.
function splitRawPapelizWikilinkInnerText(rawWikilinkInnerText: string): PapelizWikilinkRawInnerParts {
  const labelSeparatorIndex = rawWikilinkInnerText.indexOf('|')
  const rawLabelSuffixStartIndex =
    labelSeparatorIndex === -1
      ? rawWikilinkInnerText.length
      : labelSeparatorIndex > 0 && rawWikilinkInnerText.charAt(labelSeparatorIndex - 1) === '\\'
        ? labelSeparatorIndex - 1
        : labelSeparatorIndex
  const rawTargetAndHeading = rawWikilinkInnerText.slice(0, rawLabelSuffixStartIndex)
  const rawLabelSuffix = rawWikilinkInnerText.slice(rawLabelSuffixStartIndex)

  const headingSeparatorIndex = rawTargetAndHeading.indexOf('#')
  const rawTargetSegment = headingSeparatorIndex === -1 ? rawTargetAndHeading : rawTargetAndHeading.slice(0, headingSeparatorIndex)
  const rawHeadingSuffix = headingSeparatorIndex === -1 ? '' : rawTargetAndHeading.slice(headingSeparatorIndex)

  const trimmedTargetNoteName = rawTargetSegment.trim()
  if (trimmedTargetNoteName.length === 0) {
    return {
      rawLeadingTargetWhitespace: '',
      trimmedTargetNoteName: '',
      rawTrailingTargetWhitespace: '',
      rawHeadingSuffix,
      rawLabelSuffix,
    }
  }
  const leadingWhitespaceLength = rawTargetSegment.length - rawTargetSegment.trimStart().length
  const trailingWhitespaceLength = rawTargetSegment.length - rawTargetSegment.trimEnd().length
  return {
    rawLeadingTargetWhitespace: rawTargetSegment.slice(0, leadingWhitespaceLength),
    trimmedTargetNoteName,
    rawTrailingTargetWhitespace: trailingWhitespaceLength > 0 ? rawTargetSegment.slice(rawTargetSegment.length - trailingWhitespaceLength) : '',
    rawHeadingSuffix,
    rawLabelSuffix,
  }
}

function formatVaultNoteRelativePathForWikilink(vaultNoteRelativePath: string, originalMarkdownExtension: string): string {
  const vaultNotePathWithoutExtension = isVaultNoteFileName(vaultNoteRelativePath)
    ? vaultNoteRelativePath.slice(0, -papelizVaultNoteFileExtension.length)
    : vaultNoteRelativePath
  return `${vaultNotePathWithoutExtension}${originalMarkdownExtension}`
}

function hasOddPrecedingBackslashes(rawText: string, characterIndex: number): boolean {
  let backslashCount = 0
  for (let scanIndex = characterIndex - 1; scanIndex >= 0 && rawText.charAt(scanIndex) === '\\'; scanIndex -= 1) {
    backslashCount += 1
  }
  return backslashCount % 2 === 1
}

function isSafePapelizWikilinkTargetNoteName(candidateWikilinkTargetNoteName: string): boolean {
  return !papelizWikilinkUnsafeTargetCharacterPattern.test(candidateWikilinkTargetNoteName)
}

function chooseReplacementWikilinkTargetNoteName(
  originalTargetNoteName: string,
  resolvedVaultNotePathBeforeRename: string,
  renamedToVaultNoteRelativePath: string,
  sourceVaultNoteRelativePathAfterRename: string,
  resolveWikilinkTargetAfterRename: PapelizWikilinkTargetResolver,
): string | null {
  const hasOriginalMarkdownExtension = isVaultNoteFileName(originalTargetNoteName)
  const originalMarkdownExtension = hasOriginalMarkdownExtension
    ? originalTargetNoteName.slice(-papelizVaultNoteFileExtension.length)
    : ''
  const hadFolderSeparator = originalTargetNoteName.includes('/') || originalTargetNoteName.includes('\\')
  const fullPathCandidate = formatVaultNoteRelativePathForWikilink(renamedToVaultNoteRelativePath, originalMarkdownExtension)

  if (!hadFolderSeparator) {
    // When only the folder changed and the existing bare link still resolves cleanly to the moved
    // note, keep the link as written so moving a uniquely named note does not dirty unrelated files.
    const isNoteTitleUnchanged = getVaultNoteTitle(resolvedVaultNotePathBeforeRename) === getVaultNoteTitle(renamedToVaultNoteRelativePath)
    if (
      isNoteTitleUnchanged &&
      resolveWikilinkTargetAfterRename(originalTargetNoteName, sourceVaultNoteRelativePathAfterRename) === renamedToVaultNoteRelativePath
    ) {
      return originalTargetNoteName
    }
    const bareTitleCandidate = `${getVaultNoteTitle(renamedToVaultNoteRelativePath)}${originalMarkdownExtension}`
    if (
      isSafePapelizWikilinkTargetNoteName(bareTitleCandidate) &&
      resolveWikilinkTargetAfterRename(bareTitleCandidate, sourceVaultNoteRelativePathAfterRename) === renamedToVaultNoteRelativePath
    ) {
      return bareTitleCandidate
    }
  }

  if (
    isSafePapelizWikilinkTargetNoteName(fullPathCandidate) &&
    resolveWikilinkTargetAfterRename(fullPathCandidate, sourceVaultNoteRelativePathAfterRename) === renamedToVaultNoteRelativePath
  ) {
    return fullPathCandidate
  }
  return null
}

interface PapelizTextByteRange {
  rangeStartOffset: number
  rangeEndOffset: number
}

function mergeSortedTextByteRanges(rawRanges: readonly PapelizTextByteRange[]): PapelizTextByteRange[] {
  if (rawRanges.length <= 1) return [...rawRanges]
  const sortedRanges = [...rawRanges].sort(
    (firstRange, secondRange) => firstRange.rangeStartOffset - secondRange.rangeStartOffset || firstRange.rangeEndOffset - secondRange.rangeEndOffset,
  )
  const mergedRanges: PapelizTextByteRange[] = [sortedRanges[0]!]
  for (let rangeIndex = 1; rangeIndex < sortedRanges.length; rangeIndex += 1) {
    const nextRange = sortedRanges[rangeIndex]!
    const lastMergedRange = mergedRanges[mergedRanges.length - 1]!
    if (nextRange.rangeStartOffset <= lastMergedRange.rangeEndOffset) {
      if (nextRange.rangeEndOffset > lastMergedRange.rangeEndOffset) {
        lastMergedRange.rangeEndOffset = nextRange.rangeEndOffset
      }
    } else {
      mergedRanges.push({ rangeStartOffset: nextRange.rangeStartOffset, rangeEndOffset: nextRange.rangeEndOffset })
    }
  }
  return mergedRanges
}

// Scans raw Markdown text for `[[...]]` / `![[...]]` wikilinks outside parsed code, inline code,
// YAML frontmatter, raw HTML, and Markdown link/image AST byte ranges, so emphasis or strikethrough
// marks inside targets or labels never split a wikilink.
export function scanPapelizWikilinksInMarkdown(vaultNoteText: string): PapelizScannedWikilinkMatch[] {
  if (!vaultNoteText.includes('[[')) return []

  // Strip a single leading UTF-8 BOM before parsing because remark-parse computes offsets after
  // removing it, then add its length back when mapping offsets onto the original raw note text.
  const leadingBomLength = vaultNoteText.startsWith('\uFEFF') ? 1 : 0
  const markdownTextWithoutLeadingBom = leadingBomLength > 0 ? vaultNoteText.slice(leadingBomLength) : vaultNoteText
  const { parsedMarkdownText, insertedEscapeOffsetsInParsedText } = preparePapelizMarkdownForWikilinkParsing(markdownTextWithoutLeadingBom)
  const noteMdastRoot = papelizWikilinkRewriteMarkdownParser.parse(parsedMarkdownText) as MdastRoot

  const rawExcludedRanges: PapelizTextByteRange[] = []
  visit(noteMdastRoot, (mdastNode: MdastNodes) => {
    if (!papelizWikilinkExcludedMdastNodeTypes.has(mdastNode.type)) return
    const mdastNodePosition = 'position' in mdastNode ? mdastNode.position : undefined
    const parsedStartOffset = mdastNodePosition?.start.offset
    const parsedEndOffset = mdastNodePosition?.end.offset
    if (parsedStartOffset === undefined || parsedEndOffset === undefined || parsedEndOffset <= parsedStartOffset) return
    const originalStartOffset = leadingBomLength + mapParsedOffsetToOriginalOffset(parsedStartOffset, insertedEscapeOffsetsInParsedText)
    const originalEndOffset = leadingBomLength + mapParsedOffsetToOriginalOffset(parsedEndOffset, insertedEscapeOffsetsInParsedText)
    if (originalEndOffset > originalStartOffset) {
      rawExcludedRanges.push({ rangeStartOffset: originalStartOffset, rangeEndOffset: originalEndOffset })
    }
  })

  const mergedExcludedRanges = mergeSortedTextByteRanges(rawExcludedRanges)
  const scannableGaps: PapelizTextByteRange[] = []
  let gapStartOffset = leadingBomLength
  for (const excludedRange of mergedExcludedRanges) {
    if (excludedRange.rangeStartOffset > gapStartOffset) {
      scannableGaps.push({ rangeStartOffset: gapStartOffset, rangeEndOffset: excludedRange.rangeStartOffset })
    }
    if (excludedRange.rangeEndOffset > gapStartOffset) {
      gapStartOffset = excludedRange.rangeEndOffset
    }
  }
  if (gapStartOffset < vaultNoteText.length) {
    scannableGaps.push({ rangeStartOffset: gapStartOffset, rangeEndOffset: vaultNoteText.length })
  }

  const scannedWikilinkMatches: PapelizScannedWikilinkMatch[] = []
  for (const scannableGap of scannableGaps) {
    const gapTextSlice = vaultNoteText.slice(scannableGap.rangeStartOffset, scannableGap.rangeEndOffset)
    if (!gapTextSlice.includes('[[')) continue
    for (const wikilinkMatch of gapTextSlice.matchAll(papelizWikilinkRawPattern)) {
      const wikilinkMatchLocalIndex = wikilinkMatch.index
      if (wikilinkMatchLocalIndex === undefined) continue
      const wikilinkStartOffset = scannableGap.rangeStartOffset + wikilinkMatchLocalIndex
      const wikilinkEmbedPrefix = wikilinkMatch[1] ?? ''
      const rawWikilinkInnerText = wikilinkMatch[2] ?? ''
      if (wikilinkEmbedPrefix === '' && hasOddPrecedingBackslashes(vaultNoteText, wikilinkStartOffset)) continue
      const rawInnerParts = splitRawPapelizWikilinkInnerText(rawWikilinkInnerText)
      scannedWikilinkMatches.push({
        wikilinkStartOffset,
        wikilinkEndOffset: wikilinkStartOffset + wikilinkMatch[0].length,
        wikilinkRawText: wikilinkMatch[0],
        wikilinkEmbedPrefix,
        rawWikilinkInnerText,
        rawInnerParts,
      })
    }
  }
  return scannedWikilinkMatches
}

export function rewritePapelizVaultNoteWikilinksForRenames(
  rewriteInput: PapelizWikilinkRenameRewriteInput,
): PapelizWikilinkRenameRewriteResult {
  const {
    vaultNoteText,
    sourceVaultNoteRelativePathBeforeRename,
    sourceVaultNoteRelativePathAfterRename,
    vaultNoteRelativePathsBeforeRename,
    vaultNoteRelativePathsAfterRename,
    renamedVaultNotePaths,
  } = rewriteInput

  if (!vaultNoteText.includes('[[') || renamedVaultNotePaths.length === 0) {
    return { rewrittenVaultNoteText: vaultNoteText, updatedWikilinkCount: 0 }
  }

  const renamedVaultNotePathByFromLowerCasePath = new Map<string, string>()
  for (const { fromVaultNoteRelativePath, toVaultNoteRelativePath } of renamedVaultNotePaths) {
    if (fromVaultNoteRelativePath === toVaultNoteRelativePath) continue
    if (isVaultRelativePathInTrash(fromVaultNoteRelativePath) || isVaultRelativePathInTrash(toVaultNoteRelativePath)) continue
    renamedVaultNotePathByFromLowerCasePath.set(fromVaultNoteRelativePath.toLowerCase(), toVaultNoteRelativePath)
  }
  if (renamedVaultNotePathByFromLowerCasePath.size === 0) {
    return { rewrittenVaultNoteText: vaultNoteText, updatedWikilinkCount: 0 }
  }

  const resolveWikilinkTargetBeforeRename =
    rewriteInput.resolveWikilinkTargetBeforeRename ?? createPapelizWikilinkTargetResolver(vaultNoteRelativePathsBeforeRename)
  const resolveWikilinkTargetAfterRename =
    rewriteInput.resolveWikilinkTargetAfterRename ?? createPapelizWikilinkTargetResolver(vaultNoteRelativePathsAfterRename)

  const scannedWikilinkMatches = scanPapelizWikilinksInMarkdown(vaultNoteText)
  const wikilinkSourceReplacements: PapelizWikilinkSourceReplacement[] = []

  for (const scannedWikilinkMatch of scannedWikilinkMatches) {
    const { rawInnerParts, wikilinkEmbedPrefix, wikilinkRawText, wikilinkStartOffset, wikilinkEndOffset } = scannedWikilinkMatch
    if (rawInnerParts.trimmedTargetNoteName.length === 0) continue

    const resolvedVaultNotePathBeforeRename = resolveWikilinkTargetBeforeRename(
      rawInnerParts.trimmedTargetNoteName,
      sourceVaultNoteRelativePathBeforeRename,
    )
    if (resolvedVaultNotePathBeforeRename === null) continue

    const renamedToVaultNoteRelativePath = renamedVaultNotePathByFromLowerCasePath.get(resolvedVaultNotePathBeforeRename.toLowerCase())
    if (renamedToVaultNoteRelativePath === undefined) continue

    const replacementTargetNoteName = chooseReplacementWikilinkTargetNoteName(
      rawInnerParts.trimmedTargetNoteName,
      resolvedVaultNotePathBeforeRename,
      renamedToVaultNoteRelativePath,
      sourceVaultNoteRelativePathAfterRename,
      resolveWikilinkTargetAfterRename,
    )
    if (replacementTargetNoteName === null || replacementTargetNoteName === rawInnerParts.trimmedTargetNoteName) continue

    const replacementWikilinkText = `${wikilinkEmbedPrefix}[[${rawInnerParts.rawLeadingTargetWhitespace}${replacementTargetNoteName}${rawInnerParts.rawTrailingTargetWhitespace}${rawInnerParts.rawHeadingSuffix}${rawInnerParts.rawLabelSuffix}]]`
    if (replacementWikilinkText === wikilinkRawText) continue

    wikilinkSourceReplacements.push({
      replacementStartOffset: wikilinkStartOffset,
      replacementEndOffset: wikilinkEndOffset,
      replacementWikilinkText,
    })
  }

  if (wikilinkSourceReplacements.length === 0) {
    return { rewrittenVaultNoteText: vaultNoteText, updatedWikilinkCount: 0 }
  }

  wikilinkSourceReplacements.sort((firstReplacement, secondReplacement) => secondReplacement.replacementStartOffset - firstReplacement.replacementStartOffset)
  let rewrittenVaultNoteText = vaultNoteText
  let lastAppliedStartOffset = vaultNoteText.length
  let updatedWikilinkCount = 0

  for (const wikilinkReplacement of wikilinkSourceReplacements) {
    if (wikilinkReplacement.replacementEndOffset > lastAppliedStartOffset) continue
    rewrittenVaultNoteText =
      rewrittenVaultNoteText.slice(0, wikilinkReplacement.replacementStartOffset) +
      wikilinkReplacement.replacementWikilinkText +
      rewrittenVaultNoteText.slice(wikilinkReplacement.replacementEndOffset)
    lastAppliedStartOffset = wikilinkReplacement.replacementStartOffset
    updatedWikilinkCount += 1
  }

  return { rewrittenVaultNoteText, updatedWikilinkCount }
}
