import { describe, expect, it } from 'vitest'
import { writePapelizExportZipFile } from './papeliz-export-zip-file-writer'
import {
  decodePapelizCp437Bytes,
  normalizePapelizImportZipEntryPath,
  readPapelizImportZipFile,
  type PapelizImportZipEntry,
} from './papeliz-import-zip-file-reader'

const utf8Encoder = new TextEncoder()
const utf8Decoder = new TextDecoder()

async function writeTestZipBytes(zipEntryTextsByPath: Record<string, string>): Promise<Uint8Array> {
  const zipFileBlob = await writePapelizExportZipFile(
    Object.entries(zipEntryTextsByPath).map(([zipEntryPath, zipEntryText]) => ({ zipEntryPath, zipEntryBytes: utf8Encoder.encode(zipEntryText) })),
    { zipEntryModifiedDate: new Date(2026, 9, 30, 14, 41) },
  )
  return new Uint8Array(await zipFileBlob.arrayBuffer())
}

async function readAllImportZipEntryTexts(importZipEntries: readonly PapelizImportZipEntry[]): Promise<Record<string, string>> {
  const importZipEntryTextsByPath: Record<string, string> = {}
  for (const importZipEntry of importZipEntries) importZipEntryTextsByPath[importZipEntry.importZipEntryPath] = utf8Decoder.decode(await importZipEntry.readImportZipEntryBytes())
  return importZipEntryTextsByPath
}

// A zip of one entry written by hand: the name's bytes as given, stored, with chosen flags.
function writeHandMadeZipBytes(zipEntryNameBytes: Uint8Array, zipEntryFlags: number, zipEntryBytes: Uint8Array = new Uint8Array(0)): Uint8Array {
  const localHeaderBytes = new Uint8Array(30 + zipEntryNameBytes.length)
  const localHeaderView = new DataView(localHeaderBytes.buffer)
  localHeaderView.setUint32(0, 0x04034b50, true)
  localHeaderView.setUint16(6, zipEntryFlags, true)
  localHeaderView.setUint32(18, zipEntryBytes.length, true)
  localHeaderView.setUint32(22, zipEntryBytes.length, true)
  localHeaderView.setUint16(26, zipEntryNameBytes.length, true)
  localHeaderBytes.set(zipEntryNameBytes, 30)
  const centralDirectoryBytes = new Uint8Array(46 + zipEntryNameBytes.length)
  const centralDirectoryView = new DataView(centralDirectoryBytes.buffer)
  centralDirectoryView.setUint32(0, 0x02014b50, true)
  centralDirectoryView.setUint16(8, zipEntryFlags, true)
  centralDirectoryView.setUint32(20, zipEntryBytes.length, true)
  centralDirectoryView.setUint32(24, zipEntryBytes.length, true)
  centralDirectoryView.setUint16(28, zipEntryNameBytes.length, true)
  centralDirectoryBytes.set(zipEntryNameBytes, 46)
  const endOfCentralDirectoryBytes = new Uint8Array(22)
  const endOfCentralDirectoryView = new DataView(endOfCentralDirectoryBytes.buffer)
  endOfCentralDirectoryView.setUint32(0, 0x06054b50, true)
  endOfCentralDirectoryView.setUint16(8, 1, true)
  endOfCentralDirectoryView.setUint16(10, 1, true)
  endOfCentralDirectoryView.setUint32(12, centralDirectoryBytes.length, true)
  endOfCentralDirectoryView.setUint32(16, localHeaderBytes.length + zipEntryBytes.length, true)
  const handMadeZipBytes = new Uint8Array(localHeaderBytes.length + zipEntryBytes.length + centralDirectoryBytes.length + endOfCentralDirectoryBytes.length)
  handMadeZipBytes.set(localHeaderBytes, 0)
  handMadeZipBytes.set(zipEntryBytes, localHeaderBytes.length)
  handMadeZipBytes.set(centralDirectoryBytes, localHeaderBytes.length + zipEntryBytes.length)
  handMadeZipBytes.set(endOfCentralDirectoryBytes, localHeaderBytes.length + zipEntryBytes.length + centralDirectoryBytes.length)
  return handMadeZipBytes
}

describe('reading a zip to import', () => {
  it('reads back what Papeliz’s own zip writer wrote, stored and deflated, with UTF-8 names', async () => {
    const zipEntryTextsByPath = {
      'Field Notes/Inbox.md': '# Inbox\n\n' + 'kale '.repeat(200),
      'Field Notes/Ideas/Café.md': '# Café',
      'Field Notes/attachments/a.txt': 'x',
    }
    const { importZipEntries, skippedUnsafeZipEntryCount } = readPapelizImportZipFile(await writeTestZipBytes(zipEntryTextsByPath))
    expect(skippedUnsafeZipEntryCount).toBe(0)
    expect(importZipEntries.map((importZipEntry) => [importZipEntry.importZipEntryPath, importZipEntry.isImportZipEntryFolder])).toEqual([
      ['Field Notes/Inbox.md', false],
      ['Field Notes/Ideas/Café.md', false],
      ['Field Notes/attachments/a.txt', false],
    ])
    expect(await readAllImportZipEntryTexts(importZipEntries)).toEqual(zipEntryTextsByPath)
  })

  it('reads an old name in the DOS code page, and a UTF-8 name a zip forgot to flag', () => {
    expect(decodePapelizCp437Bytes(new Uint8Array([0x43, 0x61, 0x66, 0x82, 0x2e, 0x6d, 0x64]))).toBe('Café.md')
    const cp437ZipBytes = writeHandMadeZipBytes(new Uint8Array([0x43, 0x61, 0x66, 0x82, 0x2e, 0x6d, 0x64]), 0)
    expect(readPapelizImportZipFile(cp437ZipBytes).importZipEntries[0]?.importZipEntryPath).toBe('Café.md')
    const unflaggedUtf8ZipBytes = writeHandMadeZipBytes(utf8Encoder.encode('Ñandú.md'), 0)
    expect(readPapelizImportZipFile(unflaggedUtf8ZipBytes).importZipEntries[0]?.importZipEntryPath).toBe('Ñandú.md')
  })

  it('has the whole upper half of the DOS code page', () => {
    expect(decodePapelizCp437Bytes(new Uint8Array(Array.from({ length: 128 }, (_, byteIndex) => 128 + byteIndex)))).toHaveLength(128)
  })

  it('skips paths that would leave the vault or hold empty segments, and keeps folder entries', () => {
    expect(normalizePapelizImportZipEntryPath('Ideas\\Deep/Notes.md')).toBe('Ideas/Deep/Notes.md')
    expect(normalizePapelizImportZipEntryPath('../outside.md')).toBeNull()
    expect(normalizePapelizImportZipEntryPath('Ideas/../../outside.md')).toBeNull()
    expect(normalizePapelizImportZipEntryPath('Ideas/./Notes.md')).toBeNull()
    expect(normalizePapelizImportZipEntryPath('Ideas//Notes.md')).toBeNull()
    expect(normalizePapelizImportZipEntryPath('/etc/passwd')).toBeNull()
    expect(normalizePapelizImportZipEntryPath('C:/Windows/notes.md')).toBeNull()
    expect(normalizePapelizImportZipEntryPath('')).toBeNull()
    expect(normalizePapelizImportZipEntryPath('/')).toBeNull()
    const unsafeZipBytes = writeHandMadeZipBytes(utf8Encoder.encode('../outside.md'), 0x0800)
    expect(readPapelizImportZipFile(unsafeZipBytes)).toMatchObject({ importZipEntries: [], skippedUnsafeZipEntryCount: 1 })
    const folderZipBytes = writeHandMadeZipBytes(utf8Encoder.encode('Empty folder/'), 0x0800)
    expect(readPapelizImportZipFile(folderZipBytes).importZipEntries[0]).toMatchObject({ importZipEntryPath: 'Empty folder', isImportZipEntryFolder: true })
  })

  it('refuses what isn’t a zip, an encrypted zip, and the 64-bit extension', () => {
    expect(() => readPapelizImportZipFile(utf8Encoder.encode('# just a note, not a zip at all'))).toThrow('Not A Zip')
    expect(() => readPapelizImportZipFile(writeHandMadeZipBytes(utf8Encoder.encode('secret.md'), 0x0001))).toThrow('Zip Not Supported')
    const zip64Bytes = writeHandMadeZipBytes(utf8Encoder.encode('big.md'), 0x0800)
    new DataView(zip64Bytes.buffer).setUint32(zip64Bytes.length - 22 + 16, 0xffffffff, true)
    expect(() => readPapelizImportZipFile(zip64Bytes)).toThrow('Zip Not Supported')
  })

  it('catches a damaged file by its CRC-32', async () => {
    const damagedZipBytes = writeHandMadeZipBytes(utf8Encoder.encode('note.md'), 0x0800, utf8Encoder.encode('hello'))
    const [damagedZipEntry] = readPapelizImportZipFile(damagedZipBytes).importZipEntries
    await expect(damagedZipEntry!.readImportZipEntryBytes()).rejects.toThrow('Zip Damaged')
  })

  it('stops inflating at the size the zip declares', async () => {
    const zipBytes = await writeTestZipBytes({ 'big.md': 'a'.repeat(5000) })
    const zipView = new DataView(zipBytes.buffer)
    // Shrink the declared size in the central directory, as a zip bomb would understate it.
    const endOfCentralDirectoryOffset = zipBytes.length - 22
    const centralDirectoryOffset = zipView.getUint32(endOfCentralDirectoryOffset + 16, true)
    zipView.setUint32(centralDirectoryOffset + 24, 100, true)
    const [shrunkZipEntry] = readPapelizImportZipFile(zipBytes).importZipEntries
    await expect(shrunkZipEntry!.readImportZipEntryBytes()).rejects.toThrow('Zip Damaged')
  })
})

// A zip made to fill a disk, or too large to import, is turned down before any file is read.
describe('import zip limits', () => {
  // Where the n-th entry of a zip with no comment sits in its central directory.
  function findCentralDirectoryEntryOffset(zipView: DataView, zipEntryIndex: number): number {
    let centralDirectoryEntryOffset = zipView.getUint32(zipView.byteLength - 22 + 16, true)
    for (let skippedEntryIndex = 0; skippedEntryIndex < zipEntryIndex; skippedEntryIndex += 1) {
      centralDirectoryEntryOffset +=
        46 + zipView.getUint16(centralDirectoryEntryOffset + 28, true) + zipView.getUint16(centralDirectoryEntryOffset + 30, true) + zipView.getUint16(centralDirectoryEntryOffset + 32, true)
    }
    return centralDirectoryEntryOffset
  }

  it('refuses more than 20,000 entries', async () => {
    const zipBytes = await writeTestZipBytes({ 'a.md': 'a' })
    new DataView(zipBytes.buffer).setUint16(zipBytes.length - 22 + 10, 20_001, true)
    expect(() => readPapelizImportZipFile(zipBytes)).toThrow('Zip Too Large')
  })

  it('refuses a file over 1 GB, and more than 2 GB in all', async () => {
    const oneFileZipBytes = await writeTestZipBytes({ 'a.md': 'a' })
    const oneFileZipView = new DataView(oneFileZipBytes.buffer)
    const fileEntryOffset = findCentralDirectoryEntryOffset(oneFileZipView, 0)
    oneFileZipView.setUint32(fileEntryOffset + 20, 1_200_000_000, true)
    oneFileZipView.setUint32(fileEntryOffset + 24, 1_200_000_000, true)
    expect(() => readPapelizImportZipFile(oneFileZipBytes)).toThrow('Zip Too Large')

    const threeFileZipBytes = await writeTestZipBytes({ 'a.md': 'a', 'b.md': 'b', 'c.md': 'c' })
    const threeFileZipView = new DataView(threeFileZipBytes.buffer)
    for (let zipEntryIndex = 0; zipEntryIndex < 3; zipEntryIndex += 1) {
      const entryOffset = findCentralDirectoryEntryOffset(threeFileZipView, zipEntryIndex)
      threeFileZipView.setUint32(entryOffset + 20, 900_000_000, true)
      threeFileZipView.setUint32(entryOffset + 24, 900_000_000, true)
    }
    expect(() => readPapelizImportZipFile(threeFileZipBytes)).toThrow('Zip Too Large')
  })

  it('refuses a file over 16 KB or an archive over 1 MB that unpacks to more than 200 times its packed size', async () => {
    const fourMegabyteZerosZipBytes = await writeTestZipBytes({ 'zeros.txt': '0'.repeat(4 * 1024 * 1024) })
    expect(() => readPapelizImportZipFile(fourMegabyteZerosZipBytes)).toThrow('Zip Unsafe')
    // A 1 MiB all-zero entry is also rejected rather than exempted.
    const oneMegabyteZerosZipBytes = await writeTestZipBytes({ 'zeros.txt': '0'.repeat(1024 * 1024) })
    expect(() => readPapelizImportZipFile(oneMegabyteZerosZipBytes)).toThrow('Zip Unsafe')
    const halfMegabyteZerosZipBytes = await writeTestZipBytes({ 'zeros.txt': '0'.repeat(500_000) })
    expect(() => readPapelizImportZipFile(halfMegabyteZerosZipBytes)).toThrow('Zip Unsafe')
    // Tiny files at or under 16 KB may pack tightly when the whole zip stays small.
    expect(readPapelizImportZipFile(await writeTestZipBytes({ 'zeros.txt': '0'.repeat(8_000) })).importZipEntries).toHaveLength(1)

    // Many small 16 KB all-zero entries stay below the per-entry threshold individually but fail the
    // archive-wide aggregate ratio check once total unpacked bytes pass 1 MiB.
    const aggregateBombEntries: Record<string, string> = {}
    const sixteenKilobyteZeros = '0'.repeat(16 * 1024)
    for (let entryIndex = 0; entryIndex < 75; entryIndex += 1) aggregateBombEntries[`z${entryIndex}.txt`] = sixteenKilobyteZeros
    const aggregateBombZipBytes = await writeTestZipBytes(aggregateBombEntries)
    expect(() => readPapelizImportZipFile(aggregateBombZipBytes)).toThrow('Zip Unsafe')
  })

  it('refuses files that share packed bytes directly or via crafted local extra field lengths', async () => {
    const zipBytes = await writeTestZipBytes({ 'a.md': 'first note', 'b.md': 'other note' })
    const zipView = new DataView(zipBytes.buffer)
    zipView.setUint32(findCentralDirectoryEntryOffset(zipView, 1) + 42, zipView.getUint32(findCentralDirectoryEntryOffset(zipView, 0) + 42, true), true)
    expect(() => readPapelizImportZipFile(zipBytes)).toThrow('Zip Unsafe')

    // Build two non-overlapping 30-byte local headers where the first header's localExtraByteCount skips
    // past the second header so both entries read the exact same compressed payload.
    const firstNameBytes = utf8Encoder.encode('a.md')
    const secondNameBytes = utf8Encoder.encode('b.md')
    const sharedPayloadBytes = utf8Encoder.encode('shared payload bytes')
    const firstHeaderByteCount = 30 + firstNameBytes.length
    const secondHeaderByteCount = 30 + secondNameBytes.length
    const secondHeaderOffset = firstHeaderByteCount
    const sharedPayloadOffset = secondHeaderOffset + secondHeaderByteCount
    const centralDirectoryOffset = sharedPayloadOffset + sharedPayloadBytes.length
    const firstCentralDirectoryBytes = new Uint8Array(46 + firstNameBytes.length)
    const firstCentralDirectoryView = new DataView(firstCentralDirectoryBytes.buffer)
    firstCentralDirectoryView.setUint32(0, 0x02014b50, true)
    firstCentralDirectoryView.setUint16(8, 0x0800, true)
    firstCentralDirectoryView.setUint32(20, sharedPayloadBytes.length, true)
    firstCentralDirectoryView.setUint32(24, sharedPayloadBytes.length, true)
    firstCentralDirectoryView.setUint16(28, firstNameBytes.length, true)
    firstCentralDirectoryView.setUint32(42, 0, true)
    firstCentralDirectoryBytes.set(firstNameBytes, 46)

    const secondCentralDirectoryBytes = new Uint8Array(46 + secondNameBytes.length)
    const secondCentralDirectoryView = new DataView(secondCentralDirectoryBytes.buffer)
    secondCentralDirectoryView.setUint32(0, 0x02014b50, true)
    secondCentralDirectoryView.setUint16(8, 0x0800, true)
    secondCentralDirectoryView.setUint32(20, sharedPayloadBytes.length, true)
    secondCentralDirectoryView.setUint32(24, sharedPayloadBytes.length, true)
    secondCentralDirectoryView.setUint16(28, secondNameBytes.length, true)
    secondCentralDirectoryView.setUint32(42, secondHeaderOffset, true)
    secondCentralDirectoryBytes.set(secondNameBytes, 46)

    const centralDirectoryByteCount = firstCentralDirectoryBytes.length + secondCentralDirectoryBytes.length
    const craftedOverlapZipBytes = new Uint8Array(centralDirectoryOffset + centralDirectoryByteCount + 22)
    const craftedOverlapZipView = new DataView(craftedOverlapZipBytes.buffer)
    // Local header 0: localExtraByteCount = secondHeaderByteCount so its payload starts at sharedPayloadOffset.
    craftedOverlapZipView.setUint32(0, 0x04034b50, true)
    craftedOverlapZipView.setUint16(6, 0x0800, true)
    craftedOverlapZipView.setUint32(18, sharedPayloadBytes.length, true)
    craftedOverlapZipView.setUint32(22, sharedPayloadBytes.length, true)
    craftedOverlapZipView.setUint16(26, firstNameBytes.length, true)
    craftedOverlapZipView.setUint16(28, secondHeaderByteCount, true)
    craftedOverlapZipBytes.set(firstNameBytes, 30)
    // Local header 1 placed immediately after header 0's name (inside header 0's extra field).
    craftedOverlapZipView.setUint32(secondHeaderOffset, 0x04034b50, true)
    craftedOverlapZipView.setUint16(secondHeaderOffset + 6, 0x0800, true)
    craftedOverlapZipView.setUint32(secondHeaderOffset + 18, sharedPayloadBytes.length, true)
    craftedOverlapZipView.setUint32(secondHeaderOffset + 22, sharedPayloadBytes.length, true)
    craftedOverlapZipView.setUint16(secondHeaderOffset + 26, secondNameBytes.length, true)
    craftedOverlapZipView.setUint16(secondHeaderOffset + 28, 0, true)
    craftedOverlapZipBytes.set(secondNameBytes, secondHeaderOffset + 30)
    craftedOverlapZipBytes.set(sharedPayloadBytes, sharedPayloadOffset)
    craftedOverlapZipBytes.set(firstCentralDirectoryBytes, centralDirectoryOffset)
    craftedOverlapZipBytes.set(secondCentralDirectoryBytes, centralDirectoryOffset + firstCentralDirectoryBytes.length)
    const endOfCentralDirectoryOffset = centralDirectoryOffset + centralDirectoryByteCount
    craftedOverlapZipView.setUint32(endOfCentralDirectoryOffset, 0x06054b50, true)
    craftedOverlapZipView.setUint16(endOfCentralDirectoryOffset + 8, 2, true)
    craftedOverlapZipView.setUint16(endOfCentralDirectoryOffset + 10, 2, true)
    craftedOverlapZipView.setUint32(endOfCentralDirectoryOffset + 12, centralDirectoryByteCount, true)
    craftedOverlapZipView.setUint32(endOfCentralDirectoryOffset + 16, centralDirectoryOffset, true)

    expect(() => readPapelizImportZipFile(craftedOverlapZipBytes)).toThrow('Zip Unsafe')
  })

  it('rejects a forged 1 GiB declared entry with a truncated deflate stream cleanly without pre-allocating 1 GiB', async () => {
    const forgedEntryNameBytes = utf8Encoder.encode('forged.txt')
    // 5.4 MB stored for 1 GiB declared stays below the 200:1 unpack ratio so the entry reaches inflateZipEntryBytes.
    const forgedDeclaredByteCount = 1024 * 1024 * 1024
    const forgedStoredByteCount = 5_400_000
    const localHeaderByteCount = 30 + forgedEntryNameBytes.length
    const centralDirectoryByteCount = 46 + forgedEntryNameBytes.length
    const forgedZipBytes = new Uint8Array(localHeaderByteCount + forgedStoredByteCount + centralDirectoryByteCount + 22)
    const forgedZipView = new DataView(forgedZipBytes.buffer)
    // Local file header (deflate method = 8).
    forgedZipView.setUint32(0, 0x04034b50, true)
    forgedZipView.setUint16(6, 0x0800, true)
    forgedZipView.setUint16(8, 8, true)
    forgedZipView.setUint32(18, forgedStoredByteCount, true)
    forgedZipView.setUint32(22, forgedDeclaredByteCount, true)
    forgedZipView.setUint16(26, forgedEntryNameBytes.length, true)
    forgedZipBytes.set(forgedEntryNameBytes, 30)
    // Final empty raw-deflate block (0x03, 0x00) inflates to 0 bytes instead of 1 GiB.
    forgedZipBytes[localHeaderByteCount] = 0x03
    forgedZipBytes[localHeaderByteCount + 1] = 0x00
    const centralDirectoryOffset = localHeaderByteCount + forgedStoredByteCount
    forgedZipView.setUint32(centralDirectoryOffset, 0x02014b50, true)
    forgedZipView.setUint16(centralDirectoryOffset + 8, 0x0800, true)
    forgedZipView.setUint16(centralDirectoryOffset + 10, 8, true)
    forgedZipView.setUint32(centralDirectoryOffset + 20, forgedStoredByteCount, true)
    forgedZipView.setUint32(centralDirectoryOffset + 24, forgedDeclaredByteCount, true)
    forgedZipView.setUint16(centralDirectoryOffset + 28, forgedEntryNameBytes.length, true)
    forgedZipView.setUint32(centralDirectoryOffset + 42, 0, true)
    forgedZipBytes.set(forgedEntryNameBytes, centralDirectoryOffset + 46)
    const endOfCentralDirectoryOffset = centralDirectoryOffset + centralDirectoryByteCount
    forgedZipView.setUint32(endOfCentralDirectoryOffset, 0x06054b50, true)
    forgedZipView.setUint16(endOfCentralDirectoryOffset + 8, 1, true)
    forgedZipView.setUint16(endOfCentralDirectoryOffset + 10, 1, true)
    forgedZipView.setUint32(endOfCentralDirectoryOffset + 12, centralDirectoryByteCount, true)
    forgedZipView.setUint32(endOfCentralDirectoryOffset + 16, centralDirectoryOffset, true)

    const { importZipEntries } = readPapelizImportZipFile(forgedZipBytes)
    expect(importZipEntries).toHaveLength(1)
    await expect(importZipEntries[0]!.readImportZipEntryBytes()).rejects.toThrow('Zip Damaged')
  })

  it('rejects a central directory entry whose variable-length fields run past the central directory bounds', async () => {
    const truncatedCentralDirectoryZipBytes = await writeTestZipBytes({ 'note.md': '# Note' })
    const truncatedZipView = new DataView(truncatedCentralDirectoryZipBytes.buffer)
    const centralDirectoryEntryOffset = findCentralDirectoryEntryOffset(truncatedZipView, 0)
    // Inflate the declared entry name length past the end of the central directory / archive.
    truncatedZipView.setUint16(centralDirectoryEntryOffset + 28, 500, true)
    expect(() => readPapelizImportZipFile(truncatedCentralDirectoryZipBytes)).toThrow('Zip Damaged')
  })
})
