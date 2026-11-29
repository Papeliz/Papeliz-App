import { computePapelizCrc32 } from './papeliz-export-zip-file-writer'

// Reads a `.zip` file in the browser, for importing a vault: the list of files from the zip's
// central directory, and each file's bytes on demand, inflated with the browser's own
// `DecompressionStream('deflate-raw')`. Stored and deflated files only; encrypted zips and the 64-bit
// extension (over 65,535 files or 4 GB) are refused. Names are UTF-8 when the zip says so or when
// they read as UTF-8, else the old DOS code page (CP437). Paths that would leave the vault (absolute,
// a drive letter, `..`, empty segments) are skipped and counted. Every file's size and CRC-32 are
// checked, and inflating accumulates chunks up to the size the zip declares rather than allocating it
// upfront. Before any file is read, every central directory and local file header is checked, and a
// zip is refused when it holds more than 20,000 entries, a file over 1 GB or 2 GB in all ("Zip Too
// Large"), a file over 16 KB or a whole zip over 1 MB that unpacks to more than 200 times its packed
// size, or entries whose local headers, extra fields or packed bytes overlap ("Zip Unsafe"), as a zip
// made to fill a disk does.

export interface PapelizImportZipEntry {
  // A relative path with "/" between folders: "Ideas/Offline first.md".
  importZipEntryPath: string
  isImportZipEntryFolder: boolean
  // The file's size once inflated, as the zip declares it.
  importZipEntryByteCount: number
  readImportZipEntryBytes: () => Promise<Uint8Array>
}

export interface PapelizImportZipReadResult {
  importZipEntries: PapelizImportZipEntry[]
  // Entries left out because their path would leave the vault.
  skippedUnsafeZipEntryCount: number
}

// Why a zip can't be read, as a short code ("Not A Zip"); people read its sentence
// (papeliz-failure-code-words.ts).
export class PapelizImportZipError extends Error {
  override readonly name = 'PapelizImportZipError'
}

const papelizZipLocalFileHeaderSignature = 0x04034b50
const papelizZipCentralDirectoryHeaderSignature = 0x02014b50
const papelizZipEndOfCentralDirectorySignature = 0x06054b50
const papelizZip64EndOfCentralDirectoryLocatorSignature = 0x07064b50
const papelizZipEncryptedFlag = 0x0001
const papelizZipUtf8FileNameFlag = 0x0800
const papelizZipStoredMethod = 0
const papelizZipDeflatedMethod = 8
const papelizZipEndOfCentralDirectoryByteCount = 22
const papelizZipLongestCommentByteCount = 0xffff
const papelizZipLocalFileHeaderByteCount = 30

// What an imported zip may hold.
export const papelizImportZipMostEntryCount = 20_000
export const papelizImportZipMostEntryByteCount = 1024 * 1024 * 1024
export const papelizImportZipMostTotalByteCount = 2 * 1024 * 1024 * 1024
// A file over this size may unpack to at most this many times its packed size; ordinary text and
// pictures stay far below it. The whole zip is checked against the same ratio once its unpacked
// total crosses the aggregate threshold, so many small high-ratio entries cannot slip past.
export const papelizImportZipRatioCheckedEntryByteCount = 16 * 1024
export const papelizImportZipRatioCheckedTotalByteCount = 1024 * 1024
export const papelizImportZipMostUnpackRatio = 200

interface PapelizParsedZipCentralDirectoryEntry {
  rawZipEntryPath: string
  zipEntryMethod: number
  zipEntryCrc32: number
  zipEntryStoredByteCount: number
  zipEntryByteCount: number
  zipEntryLocalHeaderOffset: number
}

// Bytes 128 to 255 of the DOS code page zips used before UTF-8.
const papelizCp437UpperHalfCharacters =
  'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜ¢£¥₧ƒáíóúñÑªº¿⌐¬½¼¡«»░▒▓│┤╡╢╖╕╣║╗╝╜╛┐└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀αßΓπΣσµτΦΘΩδ∞φε∩≡±≥≤⌠⌡÷≈°∙·√ⁿ²■ '

export function decodePapelizCp437Bytes(cp437Bytes: Uint8Array): string {
  let decodedText = ''
  for (const cp437Byte of cp437Bytes) decodedText += cp437Byte < 0x80 ? String.fromCharCode(cp437Byte) : (papelizCp437UpperHalfCharacters[cp437Byte - 0x80] ?? '?')
  return decodedText
}

function decodeZipEntryName(zipEntryNameBytes: Uint8Array, zipEntryFlags: number): string {
  if ((zipEntryFlags & papelizZipUtf8FileNameFlag) !== 0) return new TextDecoder('utf-8').decode(zipEntryNameBytes)
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(zipEntryNameBytes)
  } catch {
    return decodePapelizCp437Bytes(zipEntryNameBytes)
  }
}

// "Ideas\\Deep/Notes.md" -> "Ideas/Deep/Notes.md"; null for a path that would leave the vault or
// holds an empty segment. A single trailing slash (as zip folder entries carry) is stripped.
export function normalizePapelizImportZipEntryPath(rawZipEntryPath: string): string | null {
  const slashedZipEntryPath = rawZipEntryPath.replaceAll('\\', '/')
  if (slashedZipEntryPath.length === 0 || slashedZipEntryPath.startsWith('/') || /^[a-zA-Z]:/.test(slashedZipEntryPath)) return null
  const zipEntryPathWithoutTrailingSlash = slashedZipEntryPath.endsWith('/') ? slashedZipEntryPath.slice(0, -1) : slashedZipEntryPath
  if (zipEntryPathWithoutTrailingSlash.length === 0) return null
  const zipEntryPathSegments = zipEntryPathWithoutTrailingSlash.split('/')
  if (zipEntryPathSegments.some((zipEntryPathSegment) => zipEntryPathSegment.length === 0 || zipEntryPathSegment === '.' || zipEntryPathSegment === '..')) {
    return null
  }
  return zipEntryPathSegments.join('/')
}

function findEndOfCentralDirectoryOffset(zipFileView: DataView): number {
  const lastPossibleOffset = zipFileView.byteLength - papelizZipEndOfCentralDirectoryByteCount
  const firstPossibleOffset = Math.max(0, lastPossibleOffset - papelizZipLongestCommentByteCount)
  for (let candidateOffset = lastPossibleOffset; candidateOffset >= firstPossibleOffset; candidateOffset -= 1) {
    if (zipFileView.getUint32(candidateOffset, true) === papelizZipEndOfCentralDirectorySignature) return candidateOffset
  }
  throw new PapelizImportZipError('Not A Zip')
}

async function inflateZipEntryBytes(storedBytes: Uint8Array, declaredByteCount: number): Promise<Uint8Array> {
  const inflatedStreamReader = new Blob([storedBytes as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader()
  const inflatedChunks: Uint8Array[] = []
  let inflatedByteCount = 0
  try {
    for (;;) {
      const { done: isInflateDone, value: inflatedChunk } = await inflatedStreamReader.read()
      if (isInflateDone) break
      if (inflatedChunk.length === 0) continue
      if (inflatedByteCount + inflatedChunk.length > declaredByteCount) throw new PapelizImportZipError('Zip Damaged')
      inflatedChunks.push(inflatedChunk)
      inflatedByteCount += inflatedChunk.length
    }
  } catch (inflateError) {
    await inflatedStreamReader.cancel().catch(() => undefined)
    throw inflateError instanceof PapelizImportZipError ? inflateError : new PapelizImportZipError('Zip Damaged')
  }
  if (inflatedByteCount !== declaredByteCount) throw new PapelizImportZipError('Zip Damaged')
  if (inflatedChunks.length === 0) return new Uint8Array(0)
  if (inflatedChunks.length === 1) return inflatedChunks[0]!
  const inflatedBytes = new Uint8Array(inflatedByteCount)
  let inflatedWriteOffset = 0
  for (const inflatedChunk of inflatedChunks) {
    inflatedBytes.set(inflatedChunk, inflatedWriteOffset)
    inflatedWriteOffset += inflatedChunk.length
  }
  return inflatedBytes
}

export function readPapelizImportZipFile(zipFileBytes: Uint8Array): PapelizImportZipReadResult {
  if (zipFileBytes.byteLength < papelizZipEndOfCentralDirectoryByteCount) throw new PapelizImportZipError('Not A Zip')
  const zipFileView = new DataView(zipFileBytes.buffer, zipFileBytes.byteOffset, zipFileBytes.byteLength)
  const endOfCentralDirectoryOffset = findEndOfCentralDirectoryOffset(zipFileView)
  const zip64LocatorOffset = endOfCentralDirectoryOffset - 20
  if (zip64LocatorOffset >= 0 && zipFileView.getUint32(zip64LocatorOffset, true) === papelizZip64EndOfCentralDirectoryLocatorSignature) {
    throw new PapelizImportZipError('Zip Not Supported')
  }
  const centralDirectoryEntryCount = zipFileView.getUint16(endOfCentralDirectoryOffset + 10, true)
  const centralDirectoryOffset = zipFileView.getUint32(endOfCentralDirectoryOffset + 16, true)
  if (centralDirectoryEntryCount === 0xffff || centralDirectoryOffset === 0xffffffff) throw new PapelizImportZipError('Zip Not Supported')
  if (centralDirectoryEntryCount > papelizImportZipMostEntryCount) throw new PapelizImportZipError('Zip Too Large')
  if (centralDirectoryOffset > endOfCentralDirectoryOffset) throw new PapelizImportZipError('Zip Damaged')

  const parsedCentralDirectoryEntries: PapelizParsedZipCentralDirectoryEntry[] = []
  let zipTotalByteCount = 0
  let zipTotalStoredByteCount = 0
  let centralDirectoryEntryOffset = centralDirectoryOffset
  for (let centralDirectoryEntryIndex = 0; centralDirectoryEntryIndex < centralDirectoryEntryCount; centralDirectoryEntryIndex += 1) {
    if (centralDirectoryEntryOffset + 46 > endOfCentralDirectoryOffset) throw new PapelizImportZipError('Zip Damaged')
    if (zipFileView.getUint32(centralDirectoryEntryOffset, true) !== papelizZipCentralDirectoryHeaderSignature) throw new PapelizImportZipError('Zip Damaged')
    const zipEntryFlags = zipFileView.getUint16(centralDirectoryEntryOffset + 8, true)
    const zipEntryMethod = zipFileView.getUint16(centralDirectoryEntryOffset + 10, true)
    const zipEntryCrc32 = zipFileView.getUint32(centralDirectoryEntryOffset + 16, true)
    const zipEntryStoredByteCount = zipFileView.getUint32(centralDirectoryEntryOffset + 20, true)
    const zipEntryByteCount = zipFileView.getUint32(centralDirectoryEntryOffset + 24, true)
    const zipEntryNameByteCount = zipFileView.getUint16(centralDirectoryEntryOffset + 28, true)
    const zipEntryExtraByteCount = zipFileView.getUint16(centralDirectoryEntryOffset + 30, true)
    const zipEntryCommentByteCount = zipFileView.getUint16(centralDirectoryEntryOffset + 32, true)
    const zipEntryLocalHeaderOffset = zipFileView.getUint32(centralDirectoryEntryOffset + 42, true)
    const nextCentralDirectoryEntryOffset =
      centralDirectoryEntryOffset + 46 + zipEntryNameByteCount + zipEntryExtraByteCount + zipEntryCommentByteCount
    if (nextCentralDirectoryEntryOffset > endOfCentralDirectoryOffset) throw new PapelizImportZipError('Zip Damaged')
    const rawZipEntryPath = decodeZipEntryName(
      zipFileBytes.subarray(centralDirectoryEntryOffset + 46, centralDirectoryEntryOffset + 46 + zipEntryNameByteCount),
      zipEntryFlags,
    )
    centralDirectoryEntryOffset = nextCentralDirectoryEntryOffset

    if ((zipEntryFlags & papelizZipEncryptedFlag) !== 0) throw new PapelizImportZipError('Zip Not Supported')
    if (zipEntryMethod !== papelizZipStoredMethod && zipEntryMethod !== papelizZipDeflatedMethod) throw new PapelizImportZipError('Zip Not Supported')
    if (zipEntryStoredByteCount === 0xffffffff || zipEntryByteCount === 0xffffffff || zipEntryLocalHeaderOffset === 0xffffffff) {
      throw new PapelizImportZipError('Zip Not Supported')
    }
    zipTotalByteCount += zipEntryByteCount
    zipTotalStoredByteCount += zipEntryStoredByteCount
    if (zipEntryByteCount > papelizImportZipMostEntryByteCount || zipTotalByteCount > papelizImportZipMostTotalByteCount) throw new PapelizImportZipError('Zip Too Large')
    if (zipEntryByteCount > papelizImportZipRatioCheckedEntryByteCount && zipEntryByteCount > zipEntryStoredByteCount * papelizImportZipMostUnpackRatio) {
      throw new PapelizImportZipError('Zip Unsafe')
    }
    parsedCentralDirectoryEntries.push({
      rawZipEntryPath,
      zipEntryMethod,
      zipEntryCrc32,
      zipEntryStoredByteCount,
      zipEntryByteCount,
      zipEntryLocalHeaderOffset,
    })
  }
  if (
    zipTotalByteCount > papelizImportZipRatioCheckedTotalByteCount &&
    (zipTotalByteCount > zipTotalStoredByteCount * papelizImportZipMostUnpackRatio ||
      zipTotalByteCount > zipFileBytes.byteLength * papelizImportZipMostUnpackRatio)
  ) {
    throw new PapelizImportZipError('Zip Unsafe')
  }

  const importZipEntries: PapelizImportZipEntry[] = []
  let skippedUnsafeZipEntryCount = 0
  // The full byte range every entry covers: its local header, local name and extra field, and packed stream.
  const zipEntryStoredRanges: Array<{ zipEntryRangeStart: number; zipEntryRangeEnd: number }> = []
  for (const parsedCentralDirectoryEntry of parsedCentralDirectoryEntries) {
    const { rawZipEntryPath, zipEntryMethod, zipEntryCrc32, zipEntryStoredByteCount, zipEntryByteCount, zipEntryLocalHeaderOffset } = parsedCentralDirectoryEntry
    if (zipEntryMethod === papelizZipStoredMethod && zipEntryStoredByteCount !== zipEntryByteCount) {
      throw new PapelizImportZipError('Zip Damaged')
    }
    if (zipEntryLocalHeaderOffset + papelizZipLocalFileHeaderByteCount > zipFileBytes.byteLength) throw new PapelizImportZipError('Zip Damaged')
    if (zipFileView.getUint32(zipEntryLocalHeaderOffset, true) !== papelizZipLocalFileHeaderSignature) throw new PapelizImportZipError('Zip Damaged')
    const localNameByteCount = zipFileView.getUint16(zipEntryLocalHeaderOffset + 26, true)
    const localExtraByteCount = zipFileView.getUint16(zipEntryLocalHeaderOffset + 28, true)
    const storedBytesOffset = zipEntryLocalHeaderOffset + papelizZipLocalFileHeaderByteCount + localNameByteCount + localExtraByteCount
    const storedBytesEndOffset = storedBytesOffset + zipEntryStoredByteCount
    if (storedBytesOffset > zipFileBytes.byteLength || storedBytesEndOffset > zipFileBytes.byteLength) throw new PapelizImportZipError('Zip Damaged')
    zipEntryStoredRanges.push({
      zipEntryRangeStart: zipEntryLocalHeaderOffset,
      zipEntryRangeEnd: storedBytesEndOffset,
    })

    const importZipEntryPath = normalizePapelizImportZipEntryPath(rawZipEntryPath)
    if (importZipEntryPath === null) {
      skippedUnsafeZipEntryCount += 1
      continue
    }
    const isImportZipEntryFolder = rawZipEntryPath.endsWith('/') || rawZipEntryPath.endsWith('\\')

    importZipEntries.push({
      importZipEntryPath,
      isImportZipEntryFolder,
      importZipEntryByteCount: isImportZipEntryFolder ? 0 : zipEntryByteCount,
      readImportZipEntryBytes: async () => {
        if (isImportZipEntryFolder) return new Uint8Array(0)
        const storedBytes = zipFileBytes.subarray(storedBytesOffset, storedBytesEndOffset)
        const zipEntryBytes =
          zipEntryMethod === papelizZipStoredMethod ? storedBytes.slice() : await inflateZipEntryBytes(storedBytes, zipEntryByteCount)
        if (zipEntryBytes.length !== zipEntryByteCount || computePapelizCrc32(zipEntryBytes) !== zipEntryCrc32) throw new PapelizImportZipError('Zip Damaged')
        return zipEntryBytes
      },
    })
  }
  // Two entries whose local headers, extra fields or packed bytes overlap unpack the same bytes twice over:
  // a zip made to fill a disk.
  zipEntryStoredRanges.sort(
    (firstStoredRange, secondStoredRange) =>
      firstStoredRange.zipEntryRangeStart - secondStoredRange.zipEntryRangeStart || firstStoredRange.zipEntryRangeEnd - secondStoredRange.zipEntryRangeEnd,
  )
  for (let storedRangeIndex = 1; storedRangeIndex < zipEntryStoredRanges.length; storedRangeIndex += 1) {
    const earlierStoredRange = zipEntryStoredRanges[storedRangeIndex - 1]
    const laterStoredRange = zipEntryStoredRanges[storedRangeIndex]
    if (earlierStoredRange !== undefined && laterStoredRange !== undefined && laterStoredRange.zipEntryRangeStart < earlierStoredRange.zipEntryRangeEnd) {
      throw new PapelizImportZipError('Zip Unsafe')
    }
  }
  return { importZipEntries, skippedUnsafeZipEntryCount }
}
