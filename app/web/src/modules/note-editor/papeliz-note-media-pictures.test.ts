import { describe, expect, it } from 'vitest'
import { insertPapelizNoteMediaBlock } from './papeliz-note-insert-blocks'
import {
  buildPapelizNoteMediaPictureFileBaseName,
  buildPapelizNoteMediaPicturesMarkdown,
  buildPapelizNoteMediaSvgPreviewDataUrl,
  canPapelizNoteMediaPictureMetadataBeRemoved,
  cleanPapelizNoteMediaPictureFile,
  describePapelizNoteMediaAddPicturesButton,
  findPapelizNoteMediaWindowTabForWebLink,
  isPapelizAvifFileBytes,
  movePapelizNoteMediaPicture,
  PapelizNoteMediaPictureCleaningError,
  papelizNoteMediaPictureFileChooserAccept,
  papelizNoteMediaPictureMaxFileBytes,
  readPapelizNoteMediaPictureFileExtension,
  readPapelizNoteMediaWebLink,
  stripPapelizNoteMediaSvgMetadata,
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
      '<svg xmlns="http://www.w3.org/2000/svg" xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:sodipodi="http://sodipodi.sourceforge.net/DTD/sodipodi-0.dtd" viewBox="0 0 10 10">',
      '<!-- Made by a test person -->',
      '<metadata><rdf:RDF><dc:creator>A test person</dc:creator></rdf:RDF></metadata>',
      '<sodipodi:namedview id="view" pagecolor="#fff"/>',
      '<circle cx="5" cy="5" r="4" fill="#0a5cc7"/>',
      '</svg>',
    ].join('\n')
    const cleanedSvg = await cleanPapelizNoteMediaPictureFile(new File([svgPictureText], 'mark.svg', { type: 'image/svg+xml' }))
    const cleanedSvgText = await cleanedSvg.cleanedPictureBlob.text()
    expect(cleanedSvg.removedPictureMetadataNames).toEqual(['comment', 'metadata', 'editor view'])
    expect(cleanedSvgText).not.toContain('A test person')
    expect(cleanedSvgText).toContain('<circle cx="5" cy="5" r="4" fill="#0a5cc7"/>')
    await expect(cleanPapelizNoteMediaPictureFile(new File(['<!-- only a comment -->'], 'empty.svg', { type: 'image/svg+xml' }))).rejects.toThrow(
      PapelizNoteMediaPictureCleaningError,
    )
  })

  it('strips nested/namespaced metadata, editor attributes, processing instructions, and active SVG content in linear time', async () => {
    const hostileSvgText = [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<?xml-stylesheet type="text/xsl" href="evil.xsl"?>',
      '<svg xmlns="http://www.w3.org/2000/svg" xmlns:svg="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#" xmlns:x="adobe:ns:meta/" onload="alert(1)" inkscape:version="1.3" viewBox="0 0 10 10">',
      '<svg:metadata>NS_C2PA</svg:metadata>',
      '<metadata><metadata></metadata>SECRET_C2PA</metadata>',
      '<rdf:RDF><rdf:Description>RDF_SECRET</rdf:Description></rdf:RDF>',
      '<x:xmpmeta>XMP_SECRET</x:xmpmeta>',
      '<script>alert(2)</script>',
      '<foreignObject><body><script>alert(3)</script></body></foreignObject>',
      '<a xlink:href="javascript:alert(4)" href="&#106;avascript:alert(5)" onclick="alert(6)">',
      '<image href="data:image/svg+xml;base64,PHN2Zz4=" width="5" height="5"/>',
      '<rect x="1" y="1" width="8" height="8" fill="#0a5cc7" sodipodi:insensitive="true"/>',
      '</a>',
      '</svg>',
    ].join('\n')
    const { strippedSvgPictureText } = stripPapelizNoteMediaSvgMetadata(hostileSvgText)
    expect(strippedSvgPictureText).not.toContain('NS_C2PA')
    expect(strippedSvgPictureText).not.toContain('SECRET_C2PA')
    expect(strippedSvgPictureText).not.toContain('RDF_SECRET')
    expect(strippedSvgPictureText).not.toContain('XMP_SECRET')
    expect(strippedSvgPictureText).not.toContain('xml-stylesheet')
    expect(strippedSvgPictureText).not.toContain('<script')
    expect(strippedSvgPictureText).not.toContain('<foreignObject')
    expect(strippedSvgPictureText).not.toContain('onload=')
    expect(strippedSvgPictureText).not.toContain('onclick=')
    expect(strippedSvgPictureText).not.toContain('inkscape:')
    expect(strippedSvgPictureText).not.toContain('sodipodi:')
    expect(strippedSvgPictureText).not.toContain('javascript:')
    expect(strippedSvgPictureText).not.toContain('data:image/svg+xml')
    expect(strippedSvgPictureText).toContain('<rect x="1" y="1" width="8" height="8" fill="#0a5cc7"/>')

    // Non-SVG root and malformed repeated unclosed metadata tags fail fast.
    expect(() => stripPapelizNoteMediaSvgMetadata('<html><body><svg></svg></body></html>')).toThrow(PapelizNoteMediaPictureCleaningError)
    const malformedStartMilliseconds = performance.now()
    expect(() => stripPapelizNoteMediaSvgMetadata('<metadata '.repeat(30_000))).toThrow(PapelizNoteMediaPictureCleaningError)
    expect(performance.now() - malformedStartMilliseconds).toBeLessThan(100)

    // Preview data URL uses base64 data:image/svg+xml from the sanitized SVG.
    const svgPreviewDataUrl = await buildPapelizNoteMediaSvgPreviewDataUrl(new File([hostileSvgText], 'preview.svg', { type: 'image/svg+xml' }))
    expect(svgPreviewDataUrl.startsWith('data:image/svg+xml;base64,')).toBe(true)
    const decodedPreviewSvg = Buffer.from(svgPreviewDataUrl.slice('data:image/svg+xml;base64,'.length), 'base64').toString('utf8')
    expect(decodedPreviewSvg).not.toContain('<script')
    expect(decodedPreviewSvg).not.toContain('onload=')
    expect(decodedPreviewSvg).toContain('<rect')
  })

  it('rejects oversized files before reading bytes and verifies GIF and AVIF magic bytes', async () => {
    let arrayBufferCalled = false
    const fakeOversizedFile = {
      name: 'huge.png',
      type: 'image/png',
      size: papelizNoteMediaPictureMaxFileBytes + 1,
      arrayBuffer: async () => {
        arrayBufferCalled = true
        return new ArrayBuffer(0)
      },
    } as unknown as File
    await expect(cleanPapelizNoteMediaPictureFile(fakeOversizedFile)).rejects.toThrow(PapelizNoteMediaPictureCleaningError)
    expect(arrayBufferCalled).toBe(false)

    // Fake GIF and fake AVIF payloads are rejected.
    await expect(cleanPapelizNoteMediaPictureFile(new File([latin1Bytes('<html>not a gif</html>')], 'spoof.gif', { type: 'image/gif' }))).rejects.toThrow(
      PapelizNoteMediaPictureCleaningError,
    )
    await expect(cleanPapelizNoteMediaPictureFile(new File([latin1Bytes('<html>not an avif</html>')], 'spoof.avif', { type: 'image/avif' }))).rejects.toThrow(
      PapelizNoteMediaPictureCleaningError,
    )

    // Real GIF87a and valid ISO-BMFF AVIF ftyp boxes pass validation.
    const gif87aFile = new File([latin1Bytes('GIF87a\x01\0\x01\0\0\0\0;')], 'old.gif', { type: 'image/gif' })
    expect((await cleanPapelizNoteMediaPictureFile(gif87aFile)).cleanedPictureBlob).toBe(gif87aFile)

    const validAvifBytes = joinTestBytes(Uint8Array.from([0, 0, 0, 24]), latin1Bytes('ftypavif'), Uint8Array.from([0, 0, 0, 0]), latin1Bytes('avifmif1'))
    expect(isPapelizAvifFileBytes(validAvifBytes)).toBe(true)
    const validAvifFile = new File([validAvifBytes], 'photo.avif', { type: 'image/avif' })
    expect((await cleanPapelizNoteMediaPictureFile(validAvifFile)).cleanedPictureBlob).toBe(validAvifFile)

    const nonAvifMp4Bytes = joinTestBytes(Uint8Array.from([0, 0, 0, 20]), latin1Bytes('ftypisom'), Uint8Array.from([0, 0, 0, 0]), latin1Bytes('mp42'))
    expect(isPapelizAvifFileBytes(nonAvifMp4Bytes)).toBe(false)
    await expect(cleanPapelizNoteMediaPictureFile(new File([nonAvifMp4Bytes], 'video.avif', { type: 'image/avif' }))).rejects.toThrow(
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

  it('uses DOMParser and XMLSerializer strictly when available, rejecting parsererror and non-svg roots', () => {
    const originalDomParser = globalThis.DOMParser
    const originalXmlSerializer = globalThis.XMLSerializer
    try {
      interface FakeDomAttr {
        name: string
        value: string
      }
      interface FakeDomNode {
        nodeType: number
        tagName?: string
        localName?: string
        attributes?: FakeDomAttr[]
        childNodes: FakeDomNode[]
        parentNode: FakeDomNode | null
        removeChild: (child: FakeDomNode) => void
        removeAttributeNode?: (attr: FakeDomAttr) => void
        getAttribute?: (name: string) => string | null
      }
      const makeElement = (tagName: string, attrs: FakeDomAttr[], children: FakeDomNode[]): FakeDomNode => {
        const node: FakeDomNode = {
          nodeType: 1,
          tagName,
          localName: tagName.includes(':') ? tagName.slice(tagName.indexOf(':') + 1) : tagName,
          attributes: [...attrs],
          childNodes: [...children],
          parentNode: null,
          removeChild(child) {
            const childIndex = this.childNodes.indexOf(child)
            if (childIndex !== -1) this.childNodes.splice(childIndex, 1)
            child.parentNode = null
          },
          removeAttributeNode(attr) {
            const attrIndex = this.attributes?.indexOf(attr) ?? -1
            if (attrIndex !== -1) this.attributes?.splice(attrIndex, 1)
          },
          getAttribute(name) {
            return this.attributes?.find((attr) => attr.name === name)?.value ?? null
          },
        }
        for (const child of node.childNodes) child.parentNode = node
        return node
      }

      class FakeDomParser {
        parseFromString(markup: string, mimeType: string) {
          expect(mimeType).toBe('image/svg+xml')
          if (markup.includes('BROKEN')) {
            const errorNode = makeElement('parsererror', [], [])
            return {
              documentElement: errorNode,
              childNodes: [errorNode],
              getElementsByTagName: (name: string) => (name === 'parsererror' ? [errorNode] : []),
              getElementsByTagNameNS: (_ns: string, name: string) => (name === 'parsererror' ? [errorNode] : []),
            }
          }
          if (markup.includes('<html')) {
            const htmlNode = makeElement('html', [], [])
            return {
              documentElement: htmlNode,
              childNodes: [htmlNode],
              getElementsByTagName: () => [],
              getElementsByTagNameNS: () => [],
            }
          }
          const commentNode: FakeDomNode = { nodeType: 8, childNodes: [], parentNode: null, removeChild: () => undefined }
          const piNode: FakeDomNode = { nodeType: 7, childNodes: [], parentNode: null, removeChild: () => undefined }
          const metadataNode = makeElement('svg:metadata', [], [])
          const scriptNode = makeElement('script', [], [])
          const circleNode = makeElement('circle', [{ name: 'r', value: '4' }, { name: 'onclick', value: 'alert(1)' }, { name: 'xlink:href', value: 'javascript:alert(2)' }], [])
          const svgRoot = makeElement('svg', [{ name: 'onload', value: 'alert(0)' }, { name: 'inkscape:version', value: '1.3' }], [commentNode, piNode, metadataNode, scriptNode, circleNode])
          return {
            documentElement: svgRoot,
            childNodes: [svgRoot],
            getElementsByTagName: () => [],
            getElementsByTagNameNS: () => [],
          }
        }
      }

      class FakeXmlSerializer {
        serializeToString(element: FakeDomNode): string {
          const serializedAttrs = (element.attributes ?? []).map((attr) => ` ${attr.name}="${attr.value}"`).join('')
          const serializedChildren = element.childNodes.map((child) => this.serializeToString(child)).join('')
          return `<${element.tagName}${serializedAttrs}>${serializedChildren}</${element.tagName}>`
        }
      }

      globalThis.DOMParser = FakeDomParser as unknown as typeof DOMParser
      globalThis.XMLSerializer = FakeXmlSerializer as unknown as typeof XMLSerializer

      expect(() => stripPapelizNoteMediaSvgMetadata('BROKEN')).toThrow(PapelizNoteMediaPictureCleaningError)
      expect(() => stripPapelizNoteMediaSvgMetadata('<html/>')).toThrow(PapelizNoteMediaPictureCleaningError)
      const sanitizedDomResult = stripPapelizNoteMediaSvgMetadata('<svg/>')
      expect(sanitizedDomResult.strippedSvgPictureText).toBe('<svg><circle r="4"></circle></svg>')
      expect(sanitizedDomResult.removedSvgMetadataNames).toEqual([
        'event handler',
        'editor attribute',
        'comment',
        'processing instruction',
        'metadata',
        'script',
        'event handler',
        'unsafe link',
      ])
    } finally {
      globalThis.DOMParser = originalDomParser
      globalThis.XMLSerializer = originalXmlSerializer
    }
  })
})
