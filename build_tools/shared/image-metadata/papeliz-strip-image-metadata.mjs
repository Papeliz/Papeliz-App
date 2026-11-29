#!/usr/bin/env node
// Papeliz image metadata remover. The per-OS scripts in build_tools/design/<os>/ call this file:
//   node build_tools/shared/image-metadata/papeliz-strip-image-metadata.mjs <file or folder>... [--check]
// It removes metadata from PNG, JPEG, WebP and SVG files in place: C2PA content credentials, EXIF,
// XMP, IPTC, text chunks, comments and editor data. Pixels and color profiles stay exactly as they
// were: a file is rewritten only after its image data is checked to be byte-identical. Folders are
// searched recursively, skipping dependencies, builds and Git. `--staged` cleans the images being
// committed and re-stages them; the Git pre-commit hook (`--install-git-hook`) runs it on every
// commit, then runs the chat quote check on the lines the commit adds. Node.js only, no packages.

import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, readdir, readFile, rename, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const papelizStripImageMetadataUsage = `Papeliz image metadata remover

Usage:
  node build_tools/shared/image-metadata/papeliz-strip-image-metadata.mjs <file or folder>... [--check]
  node build_tools/shared/image-metadata/papeliz-strip-image-metadata.mjs --staged
  node build_tools/shared/image-metadata/papeliz-strip-image-metadata.mjs --install-git-hook

Removes C2PA content credentials, EXIF, XMP, IPTC, text chunks, comments and editor data from
PNG, JPEG, WebP and SVG files, in place. Pixels and color profiles are kept unchanged.

Options:
  --check             Report which files carry metadata without changing them (exits 1 if any do)
  --staged            Clean the images staged for the next commit and stage the cleaned files
  --install-git-hook  Install the Git pre-commit hook that runs --staged and the chat quote check
                      (build_tools/shared/code-comment-chat-quotes/) on every commit
  --help              Show this help
`

const papelizStripImageMetadataScriptPath = 'build_tools/shared/image-metadata/papeliz-strip-image-metadata.mjs'
const papelizCodeChatQuoteCheckScriptPath = 'build_tools/shared/code-comment-chat-quotes/papeliz-check-code-comment-chat-quotes.mjs'
// The whole Papeliz pre-commit hook: this file installs it, and it runs both commit checks.
const papelizPreCommitHookText = `#!/bin/sh
# Papeliz pre-commit checks. Local hook (.git/hooks), installed by:
#   node ${papelizStripImageMetadataScriptPath} --install-git-hook
# 1. No image enters Git with metadata (C2PA, EXIF, XMP and the like): every staged PNG, JPEG, WebP
#    and SVG is cleaned and the cleaned file staged.
# 2. No code quotes or retells a conversation: the lines a commit adds to code files are checked
#    for chat quotes.

if ! command -v node >/dev/null 2>&1; then
  echo "Papeliz: Node.js was not found, so the pre-commit checks could not run; commit refused." >&2
  exit 1
fi
node ${papelizStripImageMetadataScriptPath} --staged || exit 1
exec node ${papelizCodeChatQuoteCheckScriptPath} --staged
`

const skippedFolderNames = new Set(['node_modules', '.git', '.next', 'out', 'dist', 'build', 'coverage', '.turbo', 'target'])
const imageFormatByExtension = { '.png': 'png', '.jpg': 'jpeg', '.jpeg': 'jpeg', '.webp': 'webp', '.svg': 'svg' }
// Formats that can hold EXIF, XMP, C2PA or comment metadata and have no stripper here:
// refused in --check and --staged so unstripped metadata cannot enter the repository.
const blockedUnsupportedImageExtensions = new Set(['.avif', '.heic', '.heif', '.tif', '.tiff', '.gif'])
// Icon and bitmap assets kept for desktop/mobile installers and app icons.
const skippedUnsupportedImageExtensions = new Set(['.ico', '.bmp'])

export function classifyPapelizImageExtension(imageFilePath) {
  const imageExtension = path.extname(imageFilePath).toLowerCase()
  if (imageFormatByExtension[imageExtension]) return { imageSupportKind: 'supported', imageFormat: imageFormatByExtension[imageExtension] }
  if (blockedUnsupportedImageExtensions.has(imageExtension)) return { imageSupportKind: 'blocked-unsupported', imageFormat: null }
  if (skippedUnsupportedImageExtensions.has(imageExtension)) return { imageSupportKind: 'skipped-unsupported', imageFormat: null }
  return { imageSupportKind: 'other', imageFormat: null }
}

// ---------------------------------------------------------------- PNG

// Chunks that draw the picture or set its color; every other chunk (tEXt, zTXt, iTXt, eXIf, tIME,
// caBX for C2PA, and anything unknown) is metadata.
const pngImageChunkTypes = new Set(['IHDR', 'PLTE', 'IDAT', 'IEND', 'tRNS', 'gAMA', 'cHRM', 'sRGB', 'iCCP', 'sBIT', 'pHYs', 'bKGD', 'acTL', 'fcTL', 'fdAT'])

export function stripPngMetadata(pngFileBytes) {
  const pngSignatureBytes = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
  if (pngFileBytes.length < 8 || !pngFileBytes.subarray(0, 8).equals(pngSignatureBytes)) throw new Error('not a PNG file')
  const keptParts = [pngSignatureBytes]
  const removedMetadataNames = []
  const originalImageDataParts = []
  let chunkOffset = 8
  let hasImageData = false
  let hasEndChunk = false
  while (chunkOffset < pngFileBytes.length) {
    if (chunkOffset + 12 > pngFileBytes.length) throw new Error('truncated PNG chunk')
    const chunkLength = pngFileBytes.readUInt32BE(chunkOffset)
    const chunkEndOffset = chunkOffset + 12 + chunkLength
    if (chunkEndOffset > pngFileBytes.length) throw new Error('PNG chunk runs past end of file')
    const chunkType = pngFileBytes.toString('latin1', chunkOffset + 4, chunkOffset + 8)
    if (chunkOffset === 8 && chunkType !== 'IHDR') throw new Error('PNG does not start with IHDR')
    const wholeChunk = pngFileBytes.subarray(chunkOffset, chunkEndOffset)
    if (pngImageChunkTypes.has(chunkType)) {
      keptParts.push(wholeChunk)
      if (chunkType === 'IDAT' || chunkType === 'fdAT') {
        originalImageDataParts.push(wholeChunk)
        hasImageData = true
      }
    } else {
      removedMetadataNames.push(chunkType === 'caBX' ? 'C2PA (caBX)' : chunkType)
    }
    chunkOffset = chunkEndOffset
    if (chunkType === 'IEND') {
      hasEndChunk = true
      break
    }
  }
  if (!hasImageData || !hasEndChunk) throw new Error('PNG is missing image data or IEND')
  if (chunkOffset < pngFileBytes.length) {
    removedMetadataNames.push('trailing data')
  }
  const strippedBytes = Buffer.concat(keptParts)
  return { strippedBytes, removedMetadataNames, imageDataCheck: () => readPngImageData(strippedBytes).equals(Buffer.concat(originalImageDataParts)) }
}

function readPngImageData(pngFileBytes) {
  const imageDataParts = []
  let chunkOffset = 8
  while (chunkOffset < pngFileBytes.length) {
    if (chunkOffset + 12 > pngFileBytes.length) throw new Error('truncated PNG chunk')
    const chunkLength = pngFileBytes.readUInt32BE(chunkOffset)
    const chunkEndOffset = chunkOffset + 12 + chunkLength
    if (chunkEndOffset > pngFileBytes.length) throw new Error('PNG chunk runs past end of file')
    const chunkType = pngFileBytes.toString('latin1', chunkOffset + 4, chunkOffset + 8)
    if (chunkType === 'IDAT' || chunkType === 'fdAT') imageDataParts.push(pngFileBytes.subarray(chunkOffset, chunkEndOffset))
    chunkOffset = chunkEndOffset
    if (chunkType === 'IEND') break
  }
  return Buffer.concat(imageDataParts)
}

// ---------------------------------------------------------------- JPEG

// Segments anywhere before EOI (including between progressive scans) are kept unless they are
// metadata: APP1 (EXIF, XMP), APP11 (JUMBF, where C2PA lives), APP13 (IPTC), COM comments and other
// APPn. Kept APPn: JFIF/JFXX (APP0), the ICC color profile (APP2) and Adobe color transform (APP14).
// Trailing bytes past EOI are flagged and truncated.
function jpegAppSegmentIsImageData(markerByte, segmentPayload) {
  const segmentSignature = segmentPayload.toString('latin1', 0, 12)
  if (markerByte === 0xe0) return segmentSignature.startsWith('JFIF\0') || segmentSignature.startsWith('JFXX\0')
  if (markerByte === 0xe2) return segmentSignature.startsWith('ICC_PROFILE\0')
  if (markerByte === 0xee) return segmentSignature.startsWith('Adobe')
  return false
}

function describeJpegMetadataSegment(markerByte, segmentPayload) {
  const segmentSignature = segmentPayload.toString('latin1', 0, 32)
  if (markerByte === 0xfe) return 'comment'
  if (markerByte === 0xe1 && segmentSignature.startsWith('Exif')) return 'EXIF'
  if (markerByte === 0xe1 && segmentSignature.includes('ns.adobe.com/xap')) return 'XMP'
  if (markerByte === 0xeb) return 'C2PA (JUMBF)'
  if (markerByte === 0xed) return 'IPTC'
  return `APP${markerByte - 0xe0}`
}

// Walks entropy-coded JPEG scan data past byte-stuffed 0xFF 0x00 and restart markers (0xFF 0xD0..0xD7)
// until the next real JPEG marker (another scan, inter-scan table/segment, or EOI).
function findJpegEntropyScanEndOffset(jpegFileBytes, scanDataStartOffset) {
  let scanCursor = scanDataStartOffset
  while (scanCursor < jpegFileBytes.length) {
    if (jpegFileBytes[scanCursor] !== 0xff) {
      scanCursor++
      continue
    }
    let markerSearchOffset = scanCursor
    while (markerSearchOffset + 1 < jpegFileBytes.length && jpegFileBytes[markerSearchOffset + 1] === 0xff) {
      markerSearchOffset++
    }
    if (markerSearchOffset + 1 >= jpegFileBytes.length) throw new Error('truncated JPEG scan data')
    const nextMarkerByte = jpegFileBytes[markerSearchOffset + 1]
    if (nextMarkerByte === 0x00 || (nextMarkerByte >= 0xd0 && nextMarkerByte <= 0xd7)) {
      scanCursor = markerSearchOffset + 2
      continue
    }
    return scanCursor
  }
  throw new Error('unterminated JPEG scan data')
}

function readJpegScanData(jpegFileBytes) {
  const scanDataParts = []
  let segmentOffset = 2
  while (segmentOffset < jpegFileBytes.length) {
    if (jpegFileBytes[segmentOffset] !== 0xff) throw new Error(`unexpected byte at ${segmentOffset}`)
    let markerOffset = segmentOffset
    while (markerOffset + 1 < jpegFileBytes.length && jpegFileBytes[markerOffset + 1] === 0xff) markerOffset++
    if (markerOffset + 1 >= jpegFileBytes.length) throw new Error('truncated JPEG marker')
    const markerByte = jpegFileBytes[markerOffset + 1]
    if (markerByte === 0xd9) break
    if ((markerByte >= 0xd0 && markerByte <= 0xd7) || markerByte === 0x01) {
      segmentOffset = markerOffset + 2
      continue
    }
    if (markerOffset + 4 > jpegFileBytes.length) throw new Error('truncated JPEG segment length')
    const segmentLength = jpegFileBytes.readUInt16BE(markerOffset + 2)
    const segmentEndOffset = markerOffset + 2 + segmentLength
    if (segmentLength < 2 || segmentEndOffset > jpegFileBytes.length) throw new Error('JPEG segment runs past end of file')
    if (markerByte === 0xda) {
      const scanEndOffset = findJpegEntropyScanEndOffset(jpegFileBytes, segmentEndOffset)
      scanDataParts.push(jpegFileBytes.subarray(markerOffset, scanEndOffset))
      segmentOffset = scanEndOffset
      continue
    }
    segmentOffset = segmentEndOffset
  }
  return Buffer.concat(scanDataParts)
}

export function stripJpegMetadata(jpegFileBytes) {
  if (jpegFileBytes.length < 4 || jpegFileBytes[0] !== 0xff || jpegFileBytes[1] !== 0xd8) throw new Error('not a JPEG file')
  const keptParts = [jpegFileBytes.subarray(0, 2)]
  const removedMetadataNames = []
  const originalScanParts = []
  let segmentOffset = 2
  let hasImageScan = false
  let foundEoi = false
  while (segmentOffset < jpegFileBytes.length) {
    if (jpegFileBytes[segmentOffset] !== 0xff) throw new Error(`unexpected byte at ${segmentOffset}`)
    let markerOffset = segmentOffset
    while (markerOffset + 1 < jpegFileBytes.length && jpegFileBytes[markerOffset + 1] === 0xff) markerOffset++ // fill bytes
    if (markerOffset + 1 >= jpegFileBytes.length) throw new Error('truncated JPEG marker')
    const markerByte = jpegFileBytes[markerOffset + 1]
    if (markerByte === 0xd9) {
      if (!hasImageScan) throw new Error('no image scan found')
      keptParts.push(jpegFileBytes.subarray(markerOffset, markerOffset + 2))
      segmentOffset = markerOffset + 2
      foundEoi = true
      break
    }
    if ((markerByte >= 0xd0 && markerByte <= 0xd7) || markerByte === 0x01) {
      keptParts.push(jpegFileBytes.subarray(markerOffset, markerOffset + 2))
      segmentOffset = markerOffset + 2
      continue
    }
    if (markerByte === 0x00 || markerByte === 0xd8) throw new Error(`unexpected JPEG marker 0x${markerByte.toString(16)}`)
    if (markerOffset + 4 > jpegFileBytes.length) throw new Error('truncated JPEG segment length')
    const segmentLength = jpegFileBytes.readUInt16BE(markerOffset + 2)
    const segmentEndOffset = markerOffset + 2 + segmentLength
    if (segmentLength < 2 || segmentEndOffset > jpegFileBytes.length) throw new Error('JPEG segment runs past end of file')
    if (markerByte === 0xda) {
      hasImageScan = true
      const scanEndOffset = findJpegEntropyScanEndOffset(jpegFileBytes, segmentEndOffset)
      const wholeScanSegment = jpegFileBytes.subarray(markerOffset, scanEndOffset)
      keptParts.push(wholeScanSegment)
      originalScanParts.push(wholeScanSegment)
      segmentOffset = scanEndOffset
      continue
    }
    const wholeSegment = jpegFileBytes.subarray(markerOffset, segmentEndOffset)
    const segmentPayload = jpegFileBytes.subarray(markerOffset + 4, segmentEndOffset)
    const isMetadataSegment = markerByte === 0xfe || (markerByte >= 0xe0 && markerByte <= 0xef && !jpegAppSegmentIsImageData(markerByte, segmentPayload))
    if (isMetadataSegment) removedMetadataNames.push(describeJpegMetadataSegment(markerByte, segmentPayload))
    else keptParts.push(wholeSegment)
    segmentOffset = segmentEndOffset
  }
  if (!hasImageScan || !foundEoi) throw new Error('no image scan or EOI found')
  if (segmentOffset < jpegFileBytes.length) {
    removedMetadataNames.push('trailing data')
  }
  const strippedBytes = Buffer.concat(keptParts)
  const expectedScanData = Buffer.concat(originalScanParts)
  return {
    strippedBytes,
    removedMetadataNames,
    imageDataCheck: () => readJpegScanData(strippedBytes).equals(expectedScanData),
  }
}

// ---------------------------------------------------------------- WebP

// RIFF chunks EXIF, XMP and C2PA are metadata; the VP8X header's EXIF and XMP flags are cleared to match.
const webpImageChunkTypes = new Set(['VP8 ', 'VP8L', 'VP8X', 'ALPH', 'ANIM', 'ANMF', 'ICCP'])

export function stripWebpMetadata(webpFileBytes) {
  if (webpFileBytes.length < 12 || webpFileBytes.toString('latin1', 0, 4) !== 'RIFF' || webpFileBytes.toString('latin1', 8, 12) !== 'WEBP') throw new Error('not a WebP file')
  const declaredRiffPayloadLength = webpFileBytes.readUInt32LE(4)
  const declaredRiffEndOffset = 8 + declaredRiffPayloadLength
  if (declaredRiffEndOffset < 12 || declaredRiffEndOffset > webpFileBytes.length) throw new Error('WebP RIFF size does not match file length')
  const keptChunks = []
  const removedMetadataNames = []
  const originalImageChunks = []
  let chunkOffset = 12
  let hasImageChunk = false
  let vp8xClearedExifFlag = false
  let vp8xClearedXmpFlag = false
  let removedExifChunk = false
  let removedXmpChunk = false
  while (chunkOffset < declaredRiffEndOffset) {
    if (chunkOffset + 8 > declaredRiffEndOffset) throw new Error('truncated WebP chunk header')
    const chunkType = webpFileBytes.toString('latin1', chunkOffset, chunkOffset + 4)
    const chunkLength = webpFileBytes.readUInt32LE(chunkOffset + 4)
    const paddedChunkEnd = chunkOffset + 8 + chunkLength + (chunkLength % 2)
    if (paddedChunkEnd > declaredRiffEndOffset) throw new Error('WebP chunk runs past RIFF container end')
    const wholeChunk = Buffer.from(webpFileBytes.subarray(chunkOffset, paddedChunkEnd))
    if (webpImageChunkTypes.has(chunkType)) {
      if (chunkType === 'VP8X') {
        if (chunkLength < 10) throw new Error('truncated VP8X chunk')
        if ((wholeChunk[8] & 0x08) !== 0) vp8xClearedExifFlag = true
        if ((wholeChunk[8] & 0x04) !== 0) vp8xClearedXmpFlag = true
        wholeChunk[8] &= ~(0x08 | 0x04)
      }
      keptChunks.push(wholeChunk)
      if (chunkType !== 'VP8X') {
        originalImageChunks.push(wholeChunk)
        if (chunkType === 'VP8 ' || chunkType === 'VP8L' || chunkType === 'ANMF') hasImageChunk = true
      }
    } else {
      const trimmedChunkType = chunkType.trim()
      if (trimmedChunkType === 'EXIF') removedExifChunk = true
      if (trimmedChunkType === 'XMP') removedXmpChunk = true
      removedMetadataNames.push(trimmedChunkType === 'C2PA' ? 'C2PA' : trimmedChunkType)
    }
    chunkOffset = paddedChunkEnd
  }
  if (!hasImageChunk) throw new Error('WebP has no image data')
  if (vp8xClearedExifFlag && !removedExifChunk) removedMetadataNames.push('VP8X EXIF flag')
  if (vp8xClearedXmpFlag && !removedXmpChunk) removedMetadataNames.push('VP8X XMP flag')
  if (declaredRiffEndOffset < webpFileBytes.length) removedMetadataNames.push('trailing data')
  const riffHeader = Buffer.from(webpFileBytes.subarray(0, 12))
  const chunkBytes = Buffer.concat(keptChunks)
  riffHeader.writeUInt32LE(chunkBytes.length + 4, 4)
  const strippedBytes = Buffer.concat([riffHeader, chunkBytes])
  const keptImageBytes = Buffer.concat(originalImageChunks)
  return { strippedBytes, removedMetadataNames, imageDataCheck: () => strippedBytes.includes(keptImageBytes) }
}

// ---------------------------------------------------------------- SVG

// <metadata> and namespaced *:metadata blocks (where C2PA, RDF and licenses-as-data sit), top-level
// RDF/XMP blocks, XML processing instructions, comments, and Inkscape/Sodipodi editor elements and
// attributes. The drawing itself is left untouched.
export function stripSvgMetadata(svgFileBytes) {
  const svgText = svgFileBytes.toString('utf8')
  const removedMetadataNames = []
  const svgMetadataPatterns = [
    { metadataName: 'metadata', metadataPattern: /<metadata\b[^>]*\/>|<metadata\b[\s\S]*?<\/metadata\s*>/gi },
    { metadataName: 'metadata', metadataPattern: /<([a-z_][\w.-]*):metadata\b[^>]*\/>|<([a-z_][\w.-]*):metadata\b[\s\S]*?<\/\2:metadata\s*>/gi },
    { metadataName: 'RDF metadata', metadataPattern: /<([a-z_][\w.-]*):rdf\b[^>]*\/>|<([a-z_][\w.-]*):rdf\b[\s\S]*?<\/\2:rdf\s*>/gi },
    { metadataName: 'XMP metadata', metadataPattern: /<([a-z_][\w.-]*):xmpmeta\b[^>]*\/>|<([a-z_][\w.-]*):xmpmeta\b[\s\S]*?<\/\2:xmpmeta\s*>/gi },
    { metadataName: 'processing instruction', metadataPattern: /<\?[\s\S]*?\?>/g },
    { metadataName: 'comment', metadataPattern: /<!--[\s\S]*?-->/g },
    { metadataName: 'editor view', metadataPattern: /<(inkscape|sodipodi):([a-z_][\w.-]*)\b[^>]*\/>|<(inkscape|sodipodi):([a-z_][\w.-]*)\b[\s\S]*?<\/\3:\4\s*>/gi },
  ]
  let strippedText = svgText
  for (const { metadataName, metadataPattern } of svgMetadataPatterns) {
    strippedText = strippedText.replace(metadataPattern, () => {
      removedMetadataNames.push(metadataName)
      return ''
    })
  }
  strippedText = strippedText.replace(/<[a-z_][\w:.-]*\b[^>]*>/gi, (openingTagText) =>
    openingTagText.replace(/\s+(?:xmlns:(?:inkscape|sodipodi)|(?:inkscape|sodipodi):[a-z_][\w.-]*)\s*=\s*(?:"[^"]*"|'[^']*')/gi, () => {
      removedMetadataNames.push('editor attribute')
      return ''
    }),
  )
  const strippedBytes = Buffer.from(strippedText, 'utf8')
  return { strippedBytes, removedMetadataNames, imageDataCheck: () => /<svg\b/i.test(strippedText) }
}

const stripMetadataByImageFormat = { png: stripPngMetadata, jpeg: stripJpegMetadata, webp: stripWebpMetadata, svg: stripSvgMetadata }

// ---------------------------------------------------------------- files

async function collectImagePaths(inputPath, imagePaths, blockedUnsupportedImagePaths, skippedUnsupportedImagePaths) {
  const inputStat = await stat(inputPath)
  if (inputStat.isDirectory()) {
    for (const directoryEntry of await readdir(inputPath, { withFileTypes: true })) {
      if (directoryEntry.isDirectory() && skippedFolderNames.has(directoryEntry.name)) continue
      if (directoryEntry.isDirectory() || directoryEntry.isFile()) {
        await collectImagePaths(path.join(inputPath, directoryEntry.name), imagePaths, blockedUnsupportedImagePaths, skippedUnsupportedImagePaths)
      }
    }
    return
  }
  const { imageSupportKind } = classifyPapelizImageExtension(inputPath)
  if (imageSupportKind === 'supported') imagePaths.push(inputPath)
  else if (imageSupportKind === 'blocked-unsupported') blockedUnsupportedImagePaths.push(inputPath)
  else if (imageSupportKind === 'skipped-unsupported') skippedUnsupportedImagePaths.push(inputPath)
}

function summarizeMetadataNames(removedMetadataNames) {
  const metadataCounts = new Map()
  for (const metadataName of removedMetadataNames) metadataCounts.set(metadataName, (metadataCounts.get(metadataName) ?? 0) + 1)
  return [...metadataCounts].map(([metadataName, metadataCount]) => (metadataCount > 1 ? `${metadataName} x${metadataCount}` : metadataName)).join(', ')
}

// ---------------------------------------------------------------- Git

function runGitCommand(gitArguments) {
  const gitResult = spawnSync('git', gitArguments, { encoding: 'utf8' })
  if (gitResult.status !== 0) throw new Error(`git ${gitArguments.join(' ')} failed: ${(gitResult.stderr || '').trim()}`)
  return gitResult.stdout
}

const splitGitPathList = (gitOutput) => gitOutput.split('\0').filter(Boolean)

// The images staged for the next commit (added, copied, modified or renamed), as repository paths.
export function partitionPapelizStagedImagePaths(stagedPaths) {
  const stagedSupportedImagePaths = []
  const stagedBlockedUnsupportedImagePaths = []
  for (const stagedPath of stagedPaths) {
    const { imageSupportKind } = classifyPapelizImageExtension(stagedPath)
    if (imageSupportKind === 'supported') stagedSupportedImagePaths.push(stagedPath)
    else if (imageSupportKind === 'blocked-unsupported') stagedBlockedUnsupportedImagePaths.push(stagedPath)
  }
  return { stagedSupportedImagePaths, stagedBlockedUnsupportedImagePaths }
}

function listStagedImagePaths() {
  return partitionPapelizStagedImagePaths(splitGitPathList(runGitCommand(['diff', '--cached', '--name-only', '--diff-filter=ACMR', '-z'])))
}

async function installPapelizPreCommitGitHook() {
  const repositoryRoot = runGitCommand(['rev-parse', '--show-toplevel']).trim()
  const gitHooksFolder = path.resolve(repositoryRoot, runGitCommand(['-C', repositoryRoot, 'rev-parse', '--git-path', 'hooks']).trim())
  const preCommitHookPath = path.join(gitHooksFolder, 'pre-commit')
  if (existsSync(preCommitHookPath)) {
    const existingHookText = await readFile(preCommitHookPath, 'utf8')
    if (existingHookText === papelizPreCommitHookText) {
      console.log(`  already installed: ${preCommitHookPath}`)
      return
    }
    // An earlier Papeliz hook (it runs this file) is replaced; any other hook is left for its owner.
    if (!existingHookText.includes(`${papelizStripImageMetadataScriptPath} --staged`)) {
      throw new Error(`${preCommitHookPath} already exists. Add these lines to it instead: node ${papelizStripImageMetadataScriptPath} --staged || exit 1, then node ${papelizCodeChatQuoteCheckScriptPath} --staged`)
    }
  }
  await mkdir(gitHooksFolder, { recursive: true })
  await writeFile(preCommitHookPath, papelizPreCommitHookText, { mode: 0o755 })
  console.log(`  installed: ${preCommitHookPath}`)
}

// ---------------------------------------------------------------- run

async function runPapelizStripImageMetadata() {
  const commandLineArguments = process.argv.slice(2)
  const knownOptions = new Set(['--check', '--staged', '--install-git-hook', '--help', '-h'])
  const unknownOptions = commandLineArguments.filter((commandLineArgument) => commandLineArgument.startsWith('-') && !knownOptions.has(commandLineArgument))
  if (unknownOptions.length) throw new Error(`Unknown option ${unknownOptions[0]}`)
  const isCheckOnly = commandLineArguments.includes('--check')
  const isStagedRun = commandLineArguments.includes('--staged')
  const inputPaths = commandLineArguments.filter((commandLineArgument) => !commandLineArgument.startsWith('-'))
  if (commandLineArguments.includes('--install-git-hook')) {
    await installPapelizPreCommitGitHook()
    return
  }
  if (commandLineArguments.includes('--help') || commandLineArguments.includes('-h') || (inputPaths.length === 0 && !isStagedRun)) {
    process.stdout.write(papelizStripImageMetadataUsage)
    process.exitCode = commandLineArguments.includes('--help') || commandLineArguments.includes('-h') ? 0 : 1
    return
  }

  const imagePaths = []
  const blockedUnsupportedImagePaths = []
  const skippedUnsupportedImagePaths = []
  if (isStagedRun) {
    // Re-staging a file with unstaged edits would commit those edits too, so such a file stops the commit.
    const unstagedPaths = new Set(splitGitPathList(runGitCommand(['diff', '--name-only', '-z'])))
    const { stagedSupportedImagePaths, stagedBlockedUnsupportedImagePaths } = listStagedImagePaths()
    for (const stagedBlockedUnsupportedPath of stagedBlockedUnsupportedImagePaths) {
      blockedUnsupportedImagePaths.push(stagedBlockedUnsupportedPath)
    }
    for (const stagedImagePath of stagedSupportedImagePaths) {
      if (unstagedPaths.has(stagedImagePath)) {
        console.error(`  failed    ${stagedImagePath}  (it also has unstaged changes; stage or discard them, then commit again)`)
        process.exitCode = 1
      } else {
        imagePaths.push(stagedImagePath)
      }
    }
    if (process.exitCode === 1) return
    if (imagePaths.length === 0 && blockedUnsupportedImagePaths.length === 0) return
  } else {
    for (const inputPath of inputPaths) await collectImagePaths(inputPath, imagePaths, blockedUnsupportedImagePaths, skippedUnsupportedImagePaths)
  }

  const strippedImagePaths = []
  let strippedFileCount = 0
  let cleanFileCount = 0
  let failedFileCount = 0
  for (const imagePath of imagePaths) {
    const imageFormat = imageFormatByExtension[path.extname(imagePath).toLowerCase()]
    try {
      const originalBytes = await readFile(imagePath)
      const { strippedBytes, removedMetadataNames, imageDataCheck } = stripMetadataByImageFormat[imageFormat](originalBytes)
      if (removedMetadataNames.length === 0) {
        cleanFileCount++
        console.log(`  clean     ${imagePath}`)
        continue
      }
      const metadataSummary = summarizeMetadataNames(removedMetadataNames)
      if (isCheckOnly) {
        strippedFileCount++
        console.log(`  metadata  ${imagePath}  (${metadataSummary})`)
        continue
      }
      if (!imageDataCheck()) throw new Error('image data would change; left as it was')
      // Write beside the file, then swap it in, so a failure never leaves a half-written image.
      const temporaryImagePath = `${imagePath}.papeliz-strip-metadata.tmp`
      await writeFile(temporaryImagePath, strippedBytes)
      await rename(temporaryImagePath, imagePath)
      strippedImagePaths.push(imagePath)
      strippedFileCount++
      console.log(`  stripped  ${imagePath}  (removed ${metadataSummary}; ${originalBytes.length.toLocaleString('en-US')} -> ${strippedBytes.length.toLocaleString('en-US')} bytes)`)
    } catch (stripError) {
      failedFileCount++
      console.error(`  failed    ${imagePath}  (${stripError.message})`)
    }
  }
  for (const blockedUnsupportedImagePath of blockedUnsupportedImagePaths) {
    failedFileCount++
    console.error(`  failed    ${blockedUnsupportedImagePath}  (unsupported metadata-capable image format; convert to PNG, JPEG, WebP or SVG)`)
  }
  for (const skippedUnsupportedImagePath of skippedUnsupportedImagePaths) {
    console.log(`  skipped   ${skippedUnsupportedImagePath}  (format not supported)`)
  }
  if (isStagedRun && strippedImagePaths.length > 0) runGitCommand(['add', '--', ...strippedImagePaths])
  const strippedLabel = isCheckOnly ? 'with metadata' : 'stripped'
  const runLabel = isStagedRun ? 'staged images' : 'images'
  console.log(`\n  ${imagePaths.length} ${runLabel}: ${strippedFileCount} ${strippedLabel}, ${cleanFileCount} clean, ${failedFileCount} failed, ${skippedUnsupportedImagePaths.length} skipped`)
  if (failedFileCount > 0 || (isCheckOnly && strippedFileCount > 0)) process.exitCode = 1
}

const isDirectImageMetadataScriptExecution =
  process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)

if (isDirectImageMetadataScriptExecution) {
  runPapelizStripImageMetadata().catch((stripImageMetadataError) => {
    console.error(` [error] ${stripImageMetadataError.message}`)
    process.exitCode = 1
  })
}
