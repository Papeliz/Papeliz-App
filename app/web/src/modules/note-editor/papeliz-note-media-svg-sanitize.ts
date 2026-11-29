// Strict SVG parsing, metadata stripping, and active-content sanitization for pictures added
// through the Media window. In the browser this uses DOMParser('image/svg+xml') + XMLSerializer;
// in non-DOM test environments it uses a linear-time XML tree parser with the same rules.

const papelizSvgMaxNestingDepth = 256

const papelizRemovedSvgElementReasonsByLocalName: Readonly<Record<string, string>> = {
  metadata: 'metadata',
  rdf: 'metadata',
  xmpmeta: 'metadata',
  namedview: 'editor view',
  script: 'script',
  foreignobject: 'foreignObject',
  iframe: 'iframe',
  object: 'object',
  embed: 'embed',
  applet: 'applet',
  handler: 'handler',
}

const papelizAnimationElementLocalNames: ReadonlySet<string> = new Set([
  'animate',
  'animatecolor',
  'animatemotion',
  'animatetransform',
  'set',
])

const papelizUrlAttributeLocalNames: ReadonlySet<string> = new Set(['href', 'src', 'action', 'formaction'])
const papelizUnsafeUrlSchemePattern = /^(?:javascript|vbscript|data):/i
const papelizUnsafeStyleValuePattern = /(?:javascript\s*:|vbscript\s*:|expression\s*\(|@import\b)/i
const papelizXmlNamePattern = /^[A-Za-z_][A-Za-z0-9_.:-]*$/
const papelizEntityDeclarationPattern = /<!ENTITY\b/i

export interface PapelizSanitizedSvgResult {
  strippedSvgPictureText: string
  removedSvgMetadataNames: string[]
}

function readXmlLocalName(qualifiedXmlName: string): string {
  const colonIndex = qualifiedXmlName.indexOf(':')
  return colonIndex === -1 ? qualifiedXmlName : qualifiedXmlName.slice(colonIndex + 1)
}

function isEditorMetadataAttributeName(attributeName: string): boolean {
  const lowerAttributeName = attributeName.toLowerCase()
  return lowerAttributeName.startsWith('inkscape:') || lowerAttributeName.startsWith('sodipodi:')
}

function decodeXmlEntitiesForInspection(rawAttributeValue: string): string {
  return rawAttributeValue.replace(/&(?:#x([0-9a-fA-F]+)|#([0-9]+)|([A-Za-z]+));/g, (entityMatch, hexDigits, decimalDigits, namedEntity) => {
    if (hexDigits !== undefined) {
      const codePoint = Number.parseInt(hexDigits, 16)
      return Number.isFinite(codePoint) && codePoint >= 0 && codePoint <= 0x10ffff ? String.fromCodePoint(codePoint) : ''
    }
    if (decimalDigits !== undefined) {
      const codePoint = Number.parseInt(decimalDigits, 10)
      return Number.isFinite(codePoint) && codePoint >= 0 && codePoint <= 0x10ffff ? String.fromCodePoint(codePoint) : ''
    }
    switch (namedEntity) {
      case 'amp':
        return '&'
      case 'lt':
        return '<'
      case 'gt':
        return '>'
      case 'quot':
        return '"'
      case 'apos':
        return "'"
      default:
        return entityMatch
    }
  })
}

function isUnsafeSvgAttributeUrl(decodedAttributeValue: string): boolean {
  let compactAttributeValue = ''
  for (let characterIndex = 0; characterIndex < decodedAttributeValue.length; characterIndex += 1) {
    if (decodedAttributeValue.charCodeAt(characterIndex) > 32) {
      compactAttributeValue += decodedAttributeValue.charAt(characterIndex)
    }
  }
  return papelizUnsafeUrlSchemePattern.test(compactAttributeValue)
}

function classifyRemovedSvgAttribute(attributeName: string, decodedAttributeValue: string): string | null {
  if (isEditorMetadataAttributeName(attributeName)) return 'editor attribute'
  const lowerLocalName = readXmlLocalName(attributeName).toLowerCase()
  if (lowerLocalName.startsWith('on')) return 'event handler'
  if (papelizUrlAttributeLocalNames.has(lowerLocalName) && isUnsafeSvgAttributeUrl(decodedAttributeValue)) return 'unsafe link'
  if (lowerLocalName === 'style' && papelizUnsafeStyleValuePattern.test(decodedAttributeValue)) return 'unsafe style'
  return null
}

function isUnsafeAnimationTargetAttribute(attributeTargetName: string | null): boolean {
  if (attributeTargetName === null) return false
  const normalizedTargetName = readXmlLocalName(attributeTargetName.trim()).toLowerCase()
  return normalizedTargetName.startsWith('on') || papelizUrlAttributeLocalNames.has(normalizedTargetName)
}

function sanitizeSvgWithDomParser(svgPictureText: string): PapelizSanitizedSvgResult | null {
  const svgDocument = new DOMParser().parseFromString(svgPictureText, 'image/svg+xml')
  if (
    svgDocument.getElementsByTagName('parsererror').length > 0 ||
    svgDocument.getElementsByTagNameNS('*', 'parsererror').length > 0
  ) {
    return null
  }
  const svgRootElement = svgDocument.documentElement
  if (svgRootElement === null || readXmlLocalName(svgRootElement.localName || svgRootElement.tagName).toLowerCase() !== 'svg') {
    return null
  }

  const removedSvgMetadataNames: string[] = []
  for (const documentChildNode of [...svgDocument.childNodes]) {
    if (documentChildNode === svgRootElement) continue
    if (documentChildNode.nodeType === 8) removedSvgMetadataNames.push('comment')
    else if (documentChildNode.nodeType === 7) removedSvgMetadataNames.push('processing instruction')
    documentChildNode.parentNode?.removeChild(documentChildNode)
  }

  const sanitizeElementAttributes = (svgElement: Element) => {
    for (const elementAttribute of [...svgElement.attributes]) {
      const removedAttributeReason = classifyRemovedSvgAttribute(elementAttribute.name, elementAttribute.value)
      if (removedAttributeReason !== null) {
        svgElement.removeAttributeNode(elementAttribute)
        removedSvgMetadataNames.push(removedAttributeReason)
      }
    }
  }

  sanitizeElementAttributes(svgRootElement)
  const traversalStack: Array<{ svgElement: Element; nestingDepth: number }> = [{ svgElement: svgRootElement, nestingDepth: 0 }]
  while (traversalStack.length > 0) {
    const currentEntry = traversalStack.pop()!
    if (currentEntry.nestingDepth > papelizSvgMaxNestingDepth) return null
    for (const childNode of [...currentEntry.svgElement.childNodes]) {
      if (childNode.nodeType === 8) {
        childNode.parentNode?.removeChild(childNode)
        removedSvgMetadataNames.push('comment')
        continue
      }
      if (childNode.nodeType === 7) {
        childNode.parentNode?.removeChild(childNode)
        removedSvgMetadataNames.push('processing instruction')
        continue
      }
      if (childNode.nodeType !== 1) continue
      const childElement = childNode as Element
      const childLocalName = readXmlLocalName(childElement.localName || childElement.tagName).toLowerCase()
      const removedElementReason = papelizRemovedSvgElementReasonsByLocalName[childLocalName]
      if (removedElementReason !== undefined) {
        childElement.parentNode?.removeChild(childElement)
        removedSvgMetadataNames.push(removedElementReason)
        continue
      }
      if (papelizAnimationElementLocalNames.has(childLocalName) && isUnsafeAnimationTargetAttribute(childElement.getAttribute('attributeName'))) {
        childElement.parentNode?.removeChild(childElement)
        removedSvgMetadataNames.push('active animation')
        continue
      }
      sanitizeElementAttributes(childElement)
      traversalStack.push({ svgElement: childElement, nestingDepth: currentEntry.nestingDepth + 1 })
    }
  }

  return {
    strippedSvgPictureText: new XMLSerializer().serializeToString(svgRootElement),
    removedSvgMetadataNames,
  }
}

interface ParsedXmlAttribute {
  attributeName: string
  attributeQuote: '"' | "'"
  rawAttributeValue: string
  decodedAttributeValue: string
}

function escapeXmlTextContent(rawText: string): string {
  return rawText.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

function isXmlWhitespaceCharacter(character: string): boolean {
  return character === ' ' || character === '\t' || character === '\r' || character === '\n'
}

// Strictly linear-time XML tokenizer and tree sanitizer used when DOMParser is unavailable.
function sanitizeSvgWithLinearXmlParser(svgPictureText: string): PapelizSanitizedSvgResult | null {
  const inputLength = svgPictureText.length
  let cursorIndex = svgPictureText.startsWith('\uFEFF') ? 1 : 0
  const removedSvgMetadataNames: string[] = []
  const outputChunks: string[] = []
  const openElementStack: Array<{ elementTagName: string; isSkippedSubtree: boolean }> = []
  let hasRootSvgElement = false
  let hasClosedRootSvgElement = false

  const skipWhitespace = () => {
    while (cursorIndex < inputLength && isXmlWhitespaceCharacter(svgPictureText[cursorIndex]!)) cursorIndex += 1
  }

  const readXmlName = (): string | null => {
    const nameStartIndex = cursorIndex
    while (cursorIndex < inputLength) {
      const currentChar = svgPictureText[cursorIndex]!
      if (isXmlWhitespaceCharacter(currentChar) || currentChar === '>' || currentChar === '/' || currentChar === '=' || currentChar === '<') break
      cursorIndex += 1
    }
    const xmlName = svgPictureText.slice(nameStartIndex, cursorIndex)
    return papelizXmlNamePattern.test(xmlName) ? xmlName : null
  }

  const isInsideSkippedSubtree = () => openElementStack.length > 0 && openElementStack[openElementStack.length - 1]!.isSkippedSubtree

  while (cursorIndex < inputLength) {
    const nextTagStartIndex = svgPictureText.indexOf('<', cursorIndex)
    const textChunkEndIndex = nextTagStartIndex === -1 ? inputLength : nextTagStartIndex
    if (textChunkEndIndex > cursorIndex) {
      const textChunk = svgPictureText.slice(cursorIndex, textChunkEndIndex)
      if (openElementStack.length === 0) {
        if (textChunk.trim().length > 0) return null
      } else if (!isInsideSkippedSubtree()) {
        outputChunks.push(textChunk)
      }
      cursorIndex = textChunkEndIndex
    }
    if (cursorIndex >= inputLength) break

    if (svgPictureText.startsWith('<!--', cursorIndex)) {
      const commentEndIndex = svgPictureText.indexOf('-->', cursorIndex + 4)
      if (commentEndIndex === -1) return null
      if (!isInsideSkippedSubtree()) removedSvgMetadataNames.push('comment')
      cursorIndex = commentEndIndex + 3
      continue
    }

    if (svgPictureText.startsWith('<?', cursorIndex)) {
      const processingInstructionEndIndex = svgPictureText.indexOf('?>', cursorIndex + 2)
      if (processingInstructionEndIndex === -1) return null
      const processingInstructionBody = svgPictureText.slice(cursorIndex + 2, processingInstructionEndIndex)
      const isLeadingXmlDeclaration = !hasRootSvgElement && /^xml(?:\s|$)/i.test(processingInstructionBody)
      if (!isLeadingXmlDeclaration && !isInsideSkippedSubtree()) removedSvgMetadataNames.push('processing instruction')
      cursorIndex = processingInstructionEndIndex + 2
      continue
    }

    if (svgPictureText.startsWith('<![CDATA[', cursorIndex)) {
      if (openElementStack.length === 0) return null
      const cdataEndIndex = svgPictureText.indexOf(']]>', cursorIndex + 9)
      if (cdataEndIndex === -1) return null
      if (!isInsideSkippedSubtree()) {
        outputChunks.push(escapeXmlTextContent(svgPictureText.slice(cursorIndex + 9, cdataEndIndex)))
      }
      cursorIndex = cdataEndIndex + 3
      continue
    }

    if (svgPictureText.startsWith('<!DOCTYPE', cursorIndex) || svgPictureText.startsWith('<!doctype', cursorIndex)) {
      if (hasRootSvgElement) return null
      const doctypeEndIndex = svgPictureText.indexOf('>', cursorIndex + 9)
      if (doctypeEndIndex === -1) return null
      const doctypeSlice = svgPictureText.slice(cursorIndex, doctypeEndIndex + 1)
      if (doctypeSlice.includes('[')) return null
      cursorIndex = doctypeEndIndex + 1
      continue
    }

    if (svgPictureText.startsWith('<!', cursorIndex)) return null

    if (svgPictureText.startsWith('</', cursorIndex)) {
      cursorIndex += 2
      const closingTagName = readXmlName()
      if (closingTagName === null) return null
      skipWhitespace()
      if (svgPictureText[cursorIndex] !== '>') return null
      cursorIndex += 1
      const poppedElement = openElementStack.pop()
      if (poppedElement === undefined || poppedElement.elementTagName !== closingTagName) return null
      if (!poppedElement.isSkippedSubtree) outputChunks.push(`</${closingTagName}>`)
      if (openElementStack.length === 0) hasClosedRootSvgElement = true
      continue
    }

    // Start tag
    cursorIndex += 1
    const startTagName = readXmlName()
    if (startTagName === null) return null
    if (openElementStack.length >= papelizSvgMaxNestingDepth) return null
    if (openElementStack.length === 0) {
      if (hasClosedRootSvgElement || readXmlLocalName(startTagName).toLowerCase() !== 'svg') return null
      hasRootSvgElement = true
    }

    const parsedAttributes: ParsedXmlAttribute[] = []
    let isSelfClosingTag = false
    for (;;) {
      skipWhitespace()
      if (cursorIndex >= inputLength) return null
      if (svgPictureText.startsWith('/>', cursorIndex)) {
        isSelfClosingTag = true
        cursorIndex += 2
        break
      }
      if (svgPictureText[cursorIndex] === '>') {
        cursorIndex += 1
        break
      }
      const attributeName = readXmlName()
      if (attributeName === null) return null
      skipWhitespace()
      if (svgPictureText[cursorIndex] !== '=') return null
      cursorIndex += 1
      skipWhitespace()
      const attributeQuote = svgPictureText[cursorIndex]
      if (attributeQuote !== '"' && attributeQuote !== "'") return null
      cursorIndex += 1
      const attributeValueEndIndex = svgPictureText.indexOf(attributeQuote, cursorIndex)
      if (attributeValueEndIndex === -1) return null
      const rawAttributeValue = svgPictureText.slice(cursorIndex, attributeValueEndIndex)
      if (rawAttributeValue.includes('<')) return null
      parsedAttributes.push({
        attributeName,
        attributeQuote,
        rawAttributeValue,
        decodedAttributeValue: decodeXmlEntitiesForInspection(rawAttributeValue),
      })
      cursorIndex = attributeValueEndIndex + 1
    }

    const parentIsSkipped = isInsideSkippedSubtree()
    const localTagName = readXmlLocalName(startTagName).toLowerCase()
    let removedElementReason = papelizRemovedSvgElementReasonsByLocalName[localTagName]
    if (removedElementReason === undefined && papelizAnimationElementLocalNames.has(localTagName)) {
      const targetAttributeName =
        parsedAttributes.find((parsedAttribute) => parsedAttribute.attributeName.toLowerCase() === 'attributename')?.decodedAttributeValue ?? null
      if (isUnsafeAnimationTargetAttribute(targetAttributeName)) removedElementReason = 'active animation'
    }
    const isElementSkipped = parentIsSkipped || removedElementReason !== undefined
    if (!parentIsSkipped && removedElementReason !== undefined) {
      removedSvgMetadataNames.push(removedElementReason)
    }

    if (!isElementSkipped) {
      const keptAttributeFragments: string[] = []
      for (const parsedAttribute of parsedAttributes) {
        const removedAttributeReason = classifyRemovedSvgAttribute(parsedAttribute.attributeName, parsedAttribute.decodedAttributeValue)
        if (removedAttributeReason !== null) {
          removedSvgMetadataNames.push(removedAttributeReason)
          continue
        }
        keptAttributeFragments.push(` ${parsedAttribute.attributeName}=${parsedAttribute.attributeQuote}${parsedAttribute.rawAttributeValue}${parsedAttribute.attributeQuote}`)
      }
      outputChunks.push(`<${startTagName}${keptAttributeFragments.join('')}${isSelfClosingTag ? '/>' : '>'}`)
    }

    if (isSelfClosingTag) {
      if (openElementStack.length === 0) hasClosedRootSvgElement = true
    } else {
      openElementStack.push({ elementTagName: startTagName, isSkippedSubtree: isElementSkipped })
    }
  }

  if (!hasRootSvgElement || openElementStack.length > 0) return null
  return {
    strippedSvgPictureText: outputChunks.join(''),
    removedSvgMetadataNames,
  }
}

// Parses an SVG strictly, rejecting malformed XML or non-<svg> roots, and strips metadata blocks,
// editor views/attributes, comments, processing instructions, and active script/handler/link content.
export function sanitizePapelizNoteMediaSvgText(svgPictureText: string): PapelizSanitizedSvgResult | null {
  if (svgPictureText.length === 0 || papelizEntityDeclarationPattern.test(svgPictureText)) return null
  if (typeof DOMParser === 'function' && typeof XMLSerializer === 'function') {
    return sanitizeSvgWithDomParser(svgPictureText)
  }
  return sanitizeSvgWithLinearXmlParser(svgPictureText)
}
