import { describe, expect, it } from 'vitest'
import {
  buildPapelizAssistantUserMessageContent,
  describePapelizAssistantAttachmentsForTranscript,
  readPapelizAssistantAttachmentFile,
  type PapelizAssistantAttachment,
} from './papeliz-assistant-attachments'
import { listPapelizAssistantImageMetadataNames } from './papeliz-assistant-image-metadata-strip'

const pngCrcTable = Array.from({ length: 256 }, (_, tableIndex) => {
  let crcValue = tableIndex
  for (let bitIndex = 0; bitIndex < 8; bitIndex += 1) crcValue = crcValue & 1 ? 0xedb88320 ^ (crcValue >>> 1) : crcValue >>> 1
  return crcValue >>> 0
})

function latin1Bytes(latin1Text: string): Uint8Array<ArrayBuffer> {
  const encodedBytes = new Uint8Array(latin1Text.length)
  for (let characterIndex = 0; characterIndex < latin1Text.length; characterIndex += 1) encodedBytes[characterIndex] = latin1Text.charCodeAt(characterIndex)
  return encodedBytes
}

function joinBytes(...byteParts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const joinedBytes = new Uint8Array(byteParts.reduce((totalLength, bytePart) => totalLength + bytePart.length, 0))
  let writeOffset = 0
  for (const bytePart of byteParts) {
    joinedBytes.set(bytePart, writeOffset)
    writeOffset += bytePart.length
  }
  return joinedBytes
}

function buildPngChunk(chunkType: string, chunkData: Uint8Array): Uint8Array {
  const typeAndData = joinBytes(latin1Bytes(chunkType), chunkData)
  let crcValue = 0xffffffff
  for (const byteValue of typeAndData) crcValue = pngCrcTable[(crcValue ^ byteValue) & 0xff]! ^ (crcValue >>> 8)
  const lengthBytes = new Uint8Array(4)
  new DataView(lengthBytes.buffer).setUint32(0, chunkData.length)
  const crcBytes = new Uint8Array(4)
  new DataView(crcBytes.buffer).setUint32(0, (crcValue ^ 0xffffffff) >>> 0)
  return joinBytes(lengthBytes, typeAndData, crcBytes)
}

function buildMinimalCleanPngBytes(): Uint8Array<ArrayBuffer> {
  return joinBytes(
    Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10]),
    buildPngChunk('IHDR', Uint8Array.from([0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0])),
    buildPngChunk('IDAT', Uint8Array.from([0x78, 0x9c, 0x63, 0xf8, 0xcf, 0xc0, 0xf0, 0x1f, 0x00, 0x05, 0x00, 0x01, 0xff, 0x56, 0xb7, 0x07, 0xd4])),
    buildPngChunk('IEND', new Uint8Array()),
  )
}

function buildJpegSegment(markerByte: number, payload: Uint8Array): Uint8Array {
  const header = new Uint8Array(4)
  header[0] = 0xff
  header[1] = markerByte
  new DataView(header.buffer).setUint16(2, payload.length + 2)
  return joinBytes(header, payload)
}

function buildTestJpegWithExifAndPostEoiBytes(): Uint8Array<ArrayBuffer> {
  return joinBytes(
    Uint8Array.from([0xff, 0xd8]),
    buildJpegSegment(0xe1, latin1Bytes('Exif\0\0GPS-SECRET-LOCATION')),
    buildJpegSegment(0xc0, Uint8Array.from([8, 0, 1, 0, 1, 1, 1, 0x11, 0])),
    buildJpegSegment(0xda, Uint8Array.from([1, 1, 0, 0, 0x3f, 0])),
    Uint8Array.from([0x12, 0xff, 0x00, 0x34, 0xff, 0xd9]),
    latin1Bytes('C2PA-TRAILING-SECRET'),
  )
}

async function readTestAttachment(attachmentFile: File): Promise<PapelizAssistantAttachment> {
  const attachmentReadResult = await readPapelizAssistantAttachmentFile(attachmentFile)
  if (attachmentReadResult.attachmentReadOutcome !== 'read') throw new Error(attachmentReadResult.attachmentRefusedBecause)
  return attachmentReadResult.assistantAttachment
}

describe('files and pictures added to a message', () => {
  it('reads a valid picture as a data URL and a text file as text, and turns spoofed or unsupported files away', async () => {
    const cleanPngBytes = buildMinimalCleanPngBytes()
    const pictureAttachment = await readTestAttachment(new File([cleanPngBytes], 'beds.png', { type: 'image/png' }))
    expect(pictureAttachment.attachmentImageDataUrl).toMatch(/^data:image\/png;base64,/)
    expect(new Uint8Array(await pictureAttachment.attachmentFileBlob.arrayBuffer())).toEqual(cleanPngBytes)

    const gifBytes = latin1Bytes('GIF89a\x01\0\x01\0\0\0\0;')
    const gifAttachment = await readTestAttachment(new File([gifBytes], 'wave.gif', { type: 'image/gif' }))
    expect(gifAttachment.attachmentImageDataUrl).toMatch(/^data:image\/gif;base64,/)

    const textAttachment = await readTestAttachment(new File(['name,count\nkale,3'], 'seeds.csv', { type: '' }))
    expect(textAttachment).toMatchObject({ attachmentKind: 'text-file', attachmentFileText: 'name,count\nkale,3' })

    expect(await readPapelizAssistantAttachmentFile(new File(['%PDF'], 'plan.pdf', { type: 'application/pdf' }))).toEqual({
      attachmentReadOutcome: 'refused',
      attachmentRefusedBecause: 'File Type Not Supported',
    })
    expect(await readPapelizAssistantAttachmentFile(new File(['x'], 'scan.bmp', { type: 'image/bmp' }))).toMatchObject({ attachmentRefusedBecause: 'Picture Type Not Supported' })
    // Non-image bytes claiming image/png are refused by magic-byte verification.
    expect(await readPapelizAssistantAttachmentFile(new File([new Uint8Array([1, 2])], 'fake.png', { type: 'image/png' }))).toEqual({
      attachmentReadOutcome: 'refused',
      attachmentRefusedBecause: 'Picture Type Not Supported',
    })
    expect(await readPapelizAssistantAttachmentFile(new File(['<script>alert(1)</script>'], 'xss.png', { type: 'image/png' }))).toEqual({
      attachmentReadOutcome: 'refused',
      attachmentRefusedBecause: 'Picture Type Not Supported',
    })
  })

  it('strips EXIF, C2PA, and post-EOI metadata from attached pictures and uses magic-byte MIME for both saved blob and data URL', async () => {
    const jpegWithMetadata = buildTestJpegWithExifAndPostEoiBytes()
    // Even if browser claims image/png, magic bytes identify JPEG and strip metadata cleanly.
    const cleanedAttachment = await readTestAttachment(new File([jpegWithMetadata], 'photo.jpg', { type: 'image/png' }))
    const cleanedBlobBytes = new Uint8Array(await cleanedAttachment.attachmentFileBlob.arrayBuffer())
    expect(cleanedAttachment.attachmentFileBlob.type).toBe('image/jpeg')
    expect(cleanedAttachment.attachmentImageDataUrl).toMatch(/^data:image\/jpeg;base64,/)
    expect(listPapelizAssistantImageMetadataNames(cleanedBlobBytes)).toEqual([])
    const cleanedText = new TextDecoder('latin1').decode(cleanedBlobBytes)
    expect(cleanedText).not.toContain('GPS-SECRET-LOCATION')
    expect(cleanedText).not.toContain('C2PA-TRAILING-SECRET')
    const decodedDataUrlText = atob(cleanedAttachment.attachmentImageDataUrl!.split(',')[1]!)
    expect(decodedDataUrlText).not.toContain('GPS-SECRET-LOCATION')
    expect(decodedDataUrlText).not.toContain('C2PA-TRAILING-SECRET')
  })

  it('sends text files inside the message and pictures as image parts', async () => {
    const cleanPngBytes = buildMinimalCleanPngBytes()
    const pictureAttachment = await readTestAttachment(new File([cleanPngBytes], 'beds.png', { type: 'image/png' }))
    const textAttachment = await readTestAttachment(new File(['kale'], 'seeds.txt', { type: 'text/plain' }))
    expect(buildPapelizAssistantUserMessageContent('Plan this', [textAttachment])).toBe('Plan this\n\n<attached-file name="seeds.txt">\nkale\n</attached-file>')
    expect(buildPapelizAssistantUserMessageContent('', [pictureAttachment])).toEqual([
      { type: 'text', text: 'See the attached pictures.' },
      { type: 'image_url', image_url: { url: pictureAttachment.attachmentImageDataUrl } },
    ])
    expect(
      describePapelizAssistantAttachmentsForTranscript([{ ...pictureAttachment, savedAttachmentVaultFileRelativePath: '.csessions/attachments/beds.png' }, textAttachment]),
    ).toBe('![beds.png](<attachments/beds.png>)\nAttached: seeds.txt')
  })
})
