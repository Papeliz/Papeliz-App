import { describe, expect, it } from 'vitest'
import { insertPapelizNoteMediaBlock } from './papeliz-note-insert-blocks'
import {
  buildPapelizNoteMediaPictureFileBaseName,
  buildPapelizNoteMediaPicturesMarkdown,
  canPapelizNoteMediaPictureMetadataBeRemoved,
  cleanPapelizNoteMediaPictureFile,
  describePapelizNoteMediaAddPicturesButton,
  PapelizNoteMediaPictureCleaningError,
  findPapelizNoteMediaWindowTabForWebLink,
  movePapelizNoteMediaPicture,
  papelizNoteMediaPictureFileChooserAccept,
  readPapelizNoteMediaPictureFileExtension,
  readPapelizNoteMediaWebLink,
} from './papeliz-note-media-pictures'

describe('The Media window’s Image tab', () => {
  it('takes picture files by their name, or by their type when the name says nothing', () => {
    expect(readPapelizNoteMediaPictureFileExtension({ name: 'Garden Path.JPEG', type: 'image/jpeg' })).toBe('.jpeg')
    expect(readPapelizNoteMediaPictureFileExtension({ name: 'map.svg', type: '' })).toBe('.svg')
    expect(readPapelizNoteMediaPictureFileExtension({ name: 'image', type: 'image/png' })).toBe('.png')
    expect(readPapelizNoteMediaPictureFileExtension({ name: 'photo.heic', type: 'image/heic' })).toBeNull()
    expect(readPapelizNoteMediaPictureFileExtension({ name: 'report.pdf', type: 'application/pdf' })).toBeNull()
    expect(papelizNoteMediaPictureFileChooserAccept).toContain('image/webp')
    expect(papelizNoteMediaPictureFileChooserAccept).toContain('.avif')
  })

  it('takes one https address as a picture link, and refuses anything else', () => {
    expect(readPapelizNoteMediaWebLink('  https://example.com/pictures/fox.png \n')).toBe('https://example.com/pictures/fox.png')
    expect(readPapelizNoteMediaWebLink('http://example.com/fox.png')).toBeNull()
    expect(readPapelizNoteMediaWebLink('javascript:alert(1)')).toBeNull()
    expect(readPapelizNoteMediaWebLink('data:image/png;base64,AAAA')).toBeNull()
    expect(readPapelizNoteMediaWebLink('https://example.com/a.png https://example.com/b.png')).toBeNull()
    expect(readPapelizNoteMediaWebLink('https://name:secret@example.com/fox.png')).toBeNull()
    expect(readPapelizNoteMediaWebLink('Attachments/fox.png')).toBeNull()
  })

  it('knows a video link from a picture link', () => {
    expect(findPapelizNoteMediaWindowTabForWebLink('https://www.youtube.com/watch?v=dQw4w9WgXcQ')).toBe('video')
    expect(findPapelizNoteMediaWindowTabForWebLink('https://youtu.be/dQw4w9WgXcQ')).toBe('video')
    expect(findPapelizNoteMediaWindowTabForWebLink('https://example.com/clips/demo.MP4?size=large')).toBe('video')
    expect(findPapelizNoteMediaWindowTabForWebLink('https://example.com/fox.png')).toBe('image')
    expect(findPapelizNoteMediaWindowTabForWebLink('https://images.example.com/photo/123?w=800')).toBe('image')
  })

  it('names a saved picture from its description, or from its file when it has none', () => {
    const pictureSavedDate = new Date(2026, 10, 15, 15, 30)
    expect(buildPapelizNoteMediaPictureFileBaseName('A gravel path between raised beds', 'IMG_2041.jpg', pictureSavedDate)).toBe('picture-2026-11-15-1530-a-gravel-path-between-raised-beds')
    expect(buildPapelizNoteMediaPictureFileBaseName('  ', 'IMG_2041.jpg', pictureSavedDate)).toBe('picture-2026-11-15-1530-img-2041')
    expect(buildPapelizNoteMediaPictureFileBaseName('', '.png', pictureSavedDate)).toBe('picture-2026-11-15-1530')
  })

  it('writes pictures one under another, with a blank line between', () => {
    expect(
      buildPapelizNoteMediaPicturesMarkdown([
        { pictureDescription: 'A gravel path', pictureLinkPath: 'Attachments/picture-path.jpg' },
        { pictureDescription: '', pictureLinkPath: 'https://example.com/coast.png' },
        { pictureDescription: 'The [old] shed', pictureLinkPath: '../Attachments/my shed.png' },
      ]),
    ).toBe('![A gravel path](Attachments/picture-path.jpg)\n\n![](https://example.com/coast.png)\n\n![The old shed](<../Attachments/my shed.png>)')
  })

  it('goes in after the right-clicked line as one block, never inside the front matter', () => {
    const picturesMarkdown = '![One](Attachments/one.png)\n\n![Two](Attachments/two.png)'
    const noteText = '---\ntags: [garden]\n---\n# Garden\nBeds by the wall.\nNext year.'
    const mediaInsertion = insertPapelizNoteMediaBlock(noteText, noteText.indexOf('Beds'), picturesMarkdown)
    const { changeFrom, changeTo, insertedText } = mediaInsertion.blockTextChange
    const editedNoteText = `${noteText.slice(0, changeFrom)}${insertedText}${noteText.slice(changeTo)}`
    expect(editedNoteText).toBe(`---\ntags: [garden]\n---\n# Garden\nBeds by the wall.\n\n${picturesMarkdown}\n\nNext year.`)
    expect(editedNoteText.slice(mediaInsertion.insertedBlockFrom, mediaInsertion.insertedBlockFrom + picturesMarkdown.length)).toBe(picturesMarkdown)
    expect(editedNoteText.slice(mediaInsertion.cursorPositionAfterInsertion)).toBe('\nNext year.')
    const inFrontMatterInsertion = insertPapelizNoteMediaBlock(noteText, 5, picturesMarkdown)
    expect(inFrontMatterInsertion.blockTextChange.changeFrom).toBe(noteText.indexOf('\n# Garden'))
  })

  it('moves a picture to another place in the order', () => {
    expect(movePapelizNoteMediaPicture(['a', 'b', 'c'], 0, 2)).toEqual(['b', 'c', 'a'])
    expect(movePapelizNoteMediaPicture(['a', 'b', 'c'], 2, 0)).toEqual(['c', 'a', 'b'])
    expect(movePapelizNoteMediaPicture(['a', 'b', 'c'], 1, 9)).toEqual(['a', 'c', 'b'])
    expect(movePapelizNoteMediaPicture(['a', 'b', 'c'], 5, 0)).toEqual(['a', 'b', 'c'])
  })

  it('names what the main button puts in', () => {
    expect(describePapelizNoteMediaAddPicturesButton(0)).toBe('Add Pictures')
    expect(describePapelizNoteMediaAddPicturesButton(1)).toBe('Add Picture')
    expect(describePapelizNoteMediaAddPicturesButton(3)).toBe('Add 3 Pictures')
  })
})

// Every picture here is built byte by byte while the test runs, metadata included, so no picture
// carrying metadata is ever stored in the repository. The EXIF and GPS bytes are made up.
function latin1Bytes(latin1Text: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(latin1Text, (latin1Character) => latin1Character.charCodeAt(0))
}

function joinTestBytes(...byteParts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const joinedBytes = new Uint8Array(byteParts.reduce((totalLength, bytePart) => totalLength + bytePart.length, 0))
  let writeOffset = 0
  for (const bytePart of byteParts) {
    joinedBytes.set(bytePart, writeOffset)
    writeOffset += bytePart.length
  }
  return joinedBytes
}

function readLatin1Text(textBytes: Uint8Array): string {
  return String.fromCharCode(...textBytes)
}

const pngCrcTable = Array.from({ length: 256 }, (_, tableIndex) => {
  let crcValue = tableIndex
  for (let bitIndex = 0; bitIndex < 8; bitIndex += 1) crcValue = crcValue & 1 ? 0xedb88320 ^ (crcValue >>> 1) : crcValue >>> 1
  return crcValue >>> 0
})

function buildPngChunk(pngChunkType: string, pngChunkData: Uint8Array): Uint8Array {
  const chunkTypeAndData = joinTestBytes(latin1Bytes(pngChunkType), pngChunkData)
  let crcValue = 0xffffffff
  for (const crcInputByte of chunkTypeAndData) crcValue = pngCrcTable[(crcValue ^ crcInputByte) & 0xff]! ^ (crcValue >>> 8)
  const chunkFrameBytes = new Uint8Array(8)
  new DataView(chunkFrameBytes.buffer).setUint32(0, pngChunkData.length)
  new DataView(chunkFrameBytes.buffer).setUint32(4, (crcValue ^ 0xffffffff) >>> 0)
  return joinTestBytes(chunkFrameBytes.slice(0, 4), chunkTypeAndData, chunkFrameBytes.slice(4))
}

const testPngImageDataChunk = buildPngChunk('IDAT', Uint8Array.from([0x78, 0x9c, 0x63, 0xf8, 0xcf, 0xc0, 0xf0, 0x1f, 0x00, 0x05, 0x00, 0x01, 0xff, 0x56, 0xb7, 0x07, 0xd4]))

function buildTestPngWithLocation(): Uint8Array<ArrayBuffer> {
  return joinTestBytes(
    Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10]),
    buildPngChunk('IHDR', Uint8Array.from([0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0])),
    buildPngChunk('eXIf', latin1Bytes('MM\0*\0\0\0\bGPS 51.5N 0.1W')),
    buildPngChunk('tEXt', latin1Bytes('Author\0A test person')),
    testPngImageDataChunk,
    buildPngChunk('IEND', new Uint8Array()),
  )
}

function buildJpegSegment(jpegMarkerByte: number, jpegSegmentPayload: Uint8Array): Uint8Array {
  const segmentHeader = new Uint8Array(4)
  segmentHeader[0] = 0xff
  segmentHeader[1] = jpegMarkerByte
  new DataView(segmentHeader.buffer).setUint16(2, jpegSegmentPayload.length + 2)
  return joinTestBytes(segmentHeader, jpegSegmentPayload)
}

function buildTestJpegWithCameraData(): Uint8Array<ArrayBuffer> {
  return joinTestBytes(
    Uint8Array.from([0xff, 0xd8]),
    buildJpegSegment(0xe0, latin1Bytes('JFIF\0\x01\x01\0\0\x01\0\x01\0\0')),
    buildJpegSegment(0xe1, latin1Bytes('Exif\0\0MM\0*\0\0\0\bTest Camera GPS 51.5N')),
    buildJpegSegment(0xc0, Uint8Array.from([8, 0, 1, 0, 1, 1, 1, 0x11, 0])),
    buildJpegSegment(0xda, Uint8Array.from([1, 1, 0, 0, 0x3f, 0])),
    Uint8Array.from([0x12, 0xff, 0x00, 0x34, 0x56, 0xff, 0xd9]),
  )
}

async function readCleanedPictureText(cleanedPictureBlob: Blob): Promise<string> {
  return readLatin1Text(new Uint8Array(await cleanedPictureBlob.arrayBuffer()))
}

describe('A picture from this device, cleaned before it is saved', () => {
  it('takes location, camera and text data out of a PNG and a JPEG, keeping the pixels', async () => {
    const cleanedPng = await cleanPapelizNoteMediaPictureFile(new File([buildTestPngWithLocation()], 'garden.png', { type: 'image/png' }))
    const cleanedPngText = await readCleanedPictureText(cleanedPng.cleanedPictureBlob)
    expect(cleanedPng.removedPictureMetadataNames).toEqual(['eXIf', 'tEXt'])
    expect(cleanedPngText).not.toContain('GPS')
    expect(cleanedPngText).not.toContain('A test person')
    expect(cleanedPngText).toContain(readLatin1Text(testPngImageDataChunk))
    expect(cleanedPng.cleanedPictureFileExtension).toBe('.png')

    const cleanedJpeg = await cleanPapelizNoteMediaPictureFile(new File([buildTestJpegWithCameraData()], 'IMG_2041.JPEG', { type: 'image/jpeg' }))
    expect(await readCleanedPictureText(cleanedJpeg.cleanedPictureBlob)).not.toContain('Test Camera')
    expect(cleanedJpeg.cleanedPictureFileExtension).toBe('.jpeg')
  })

  it('names a picture by what it is when its name says otherwise', async () => {
    const cleanedPicture = await cleanPapelizNoteMediaPictureFile(new File([buildTestJpegWithCameraData()], 'shot.png', { type: 'image/png' }))
    expect(cleanedPicture.cleanedPictureFileExtension).toBe('.jpg')
    await expect(cleanPapelizNoteMediaPictureFile(new File([latin1Bytes('not a picture')], 'broken.png', { type: 'image/png' }))).rejects.toThrow(
      PapelizNoteMediaPictureCleaningError,
    )
  })

  it('takes metadata, comments and editor views out of an SVG, keeping the drawing', async () => {
    const svgPictureText = [
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">',
      '<!-- Made by a test person -->',
      '<metadata><rdf:RDF><dc:creator>A test person</dc:creator></rdf:RDF></metadata>',
      '<sodipodi:namedview id="view" pagecolor="#fff"/>',
      '<circle cx="5" cy="5" r="4" fill="#0a5cc7"/>',
      '</svg>',
    ].join('\n')
    const cleanedSvg = await cleanPapelizNoteMediaPictureFile(new File([svgPictureText], 'mark.svg', { type: 'image/svg+xml' }))
    const cleanedSvgText = await cleanedSvg.cleanedPictureBlob.text()
    expect(cleanedSvg.removedPictureMetadataNames).toEqual(['metadata', 'comment', 'editor view'])
    expect(cleanedSvgText).not.toContain('A test person')
    expect(cleanedSvgText).toContain('<circle cx="5" cy="5" r="4" fill="#0a5cc7"/>')
    await expect(cleanPapelizNoteMediaPictureFile(new File(['<!-- only a comment -->'], 'empty.svg', { type: 'image/svg+xml' }))).rejects.toThrow(
      PapelizNoteMediaPictureCleaningError,
    )
  })

  it('saves a GIF or AVIF as it is, and says which pictures can be cleaned', async () => {
    const gifPictureFile = new File([latin1Bytes('GIF89a\x01\0\x01\0\0\0\0;')], 'wave.gif', { type: 'image/gif' })
    const savedGif = await cleanPapelizNoteMediaPictureFile(gifPictureFile)
    expect(savedGif.cleanedPictureBlob).toBe(gifPictureFile)
    expect(savedGif.removedPictureMetadataNames).toEqual([])
    expect(canPapelizNoteMediaPictureMetadataBeRemoved({ name: 'wave.gif', type: 'image/gif' })).toBe(false)
    expect(canPapelizNoteMediaPictureMetadataBeRemoved({ name: 'photo.avif', type: 'image/avif' })).toBe(false)
    expect(canPapelizNoteMediaPictureMetadataBeRemoved({ name: 'photo.jpg', type: 'image/jpeg' })).toBe(true)
    expect(canPapelizNoteMediaPictureMetadataBeRemoved({ name: 'image', type: 'image/webp' })).toBe(true)
  })
})
