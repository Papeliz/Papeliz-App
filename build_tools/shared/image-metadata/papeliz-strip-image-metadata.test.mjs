// Unit tests for the Papeliz image metadata remover:
//   node --test build_tools/shared/image-metadata/papeliz-strip-image-metadata.test.mjs
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'
import {
  classifyPapelizImageExtension,
  partitionPapelizStagedImagePaths,
  stripJpegMetadata,
  stripPngMetadata,
  stripSvgMetadata,
  stripWebpMetadata,
} from './papeliz-strip-image-metadata.mjs'

const stripImageMetadataScriptPath = path.join(path.dirname(fileURLToPath(import.meta.url)), 'papeliz-strip-image-metadata.mjs')
const repositoryRootPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..')

function buildUint32BigEndian(value) {
  const bytes = Buffer.alloc(4)
  bytes.writeUInt32BE(value, 0)
  return bytes
}

function buildUint32LittleEndian(value) {
  const bytes = Buffer.alloc(4)
  bytes.writeUInt32LE(value, 0)
  return bytes
}

function buildPngChunk(chunkType, chunkData) {
  const payload = Buffer.isBuffer(chunkData) ? chunkData : Buffer.from(chunkData)
  return Buffer.concat([buildUint32BigEndian(payload.length), Buffer.from(chunkType, 'latin1'), payload, Buffer.alloc(4)])
}

const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
const cleanPngIhdr = buildPngChunk('IHDR', Buffer.from([0, 0, 0, 1, 0, 0, 0, 1, 8, 2, 0, 0, 0]))
const cleanPngIdat = buildPngChunk('IDAT', Buffer.from([0x78, 0x9c, 0x63, 0x60, 0, 0, 0, 2, 0, 1]))
const cleanPngIend = buildPngChunk('IEND', Buffer.alloc(0))
const cleanPngBytes = Buffer.concat([pngSignature, cleanPngIhdr, cleanPngIdat, cleanPngIend])

function buildJpegSegment(markerByte, payload) {
  const payloadBytes = Buffer.isBuffer(payload) ? payload : Buffer.from(payload)
  const lengthBytes = Buffer.alloc(2)
  lengthBytes.writeUInt16BE(payloadBytes.length + 2, 0)
  return Buffer.concat([Buffer.from([0xff, markerByte]), lengthBytes, payloadBytes])
}

const cleanJpegApp0 = buildJpegSegment(0xe0, 'JFIF\0\x01\x01\0\0\x01\0\x01\0\0')
const cleanJpegIcc = buildJpegSegment(0xe2, 'ICC_PROFILE\0\x01\x01profile')
const cleanJpegDqt = buildJpegSegment(0xdb, Buffer.alloc(65, 1))
const cleanJpegDht = buildJpegSegment(0xc4, Buffer.from([0, 1, 2, 3]))
const cleanJpegSosHeader = buildJpegSegment(0xda, Buffer.from([1, 1, 0, 0, 0x3f, 0]))
const cleanJpegEntropyDataWithStuffingAndRestart = Buffer.from([0x12, 0xff, 0x00, 0x34, 0xff, 0xd0, 0x56, 0xff, 0xff, 0xd7, 0x78])
const cleanJpegSecondScanEntropy = Buffer.from([0x9a, 0xff, 0x00, 0xbc])

function buildWebpChunk(chunkType, payload) {
  const payloadBytes = Buffer.isBuffer(payload) ? payload : Buffer.from(payload)
  const padBytes = payloadBytes.length % 2 === 1 ? Buffer.from([0]) : Buffer.alloc(0)
  return Buffer.concat([Buffer.from(chunkType, 'latin1'), buildUint32LittleEndian(payloadBytes.length), payloadBytes, padBytes])
}

function buildWebpFile(chunks) {
  const chunkBytes = Buffer.concat(chunks)
  return Buffer.concat([Buffer.from('RIFF', 'latin1'), buildUint32LittleEndian(chunkBytes.length + 4), Buffer.from('WEBP', 'latin1'), chunkBytes])
}

const cleanWebpVp8l = buildWebpChunk('VP8L', Buffer.from([0x2f, 0, 0, 0, 0x10, 0x07, 0x10, 0x11, 0x11, 0x88, 0x88, 0xfe, 0x07, 0]))

describe('PNG metadata stripping', () => {
  it('reports clean for a minimal PNG without metadata', () => {
    const result = stripPngMetadata(cleanPngBytes)
    assert.deepEqual(result.removedMetadataNames, [])
    assert.equal(result.strippedBytes.equals(cleanPngBytes), true)
    assert.equal(result.imageDataCheck(), true)
  })

  it('flags and truncates trailing bytes appended after IEND', () => {
    const pngWithTrailingPayload = Buffer.concat([cleanPngBytes, Buffer.from('c2pa-trailing-payload')])
    const result = stripPngMetadata(pngWithTrailingPayload)
    assert.deepEqual(result.removedMetadataNames, ['trailing data'])
    assert.equal(result.strippedBytes.equals(cleanPngBytes), true)
    assert.equal(result.imageDataCheck(), true)
  })

  it('throws when a PNG chunk length overflows past EOF or is truncated', () => {
    const overflowChunkPng = Buffer.concat([pngSignature, buildUint32BigEndian(0x7fffffff), Buffer.from('IHDR', 'latin1'), Buffer.alloc(16)])
    assert.throws(() => stripPngMetadata(overflowChunkPng), /runs past end/)

    const truncatedPng = cleanPngBytes.subarray(0, cleanPngBytes.length - 4)
    assert.throws(() => stripPngMetadata(truncatedPng), /truncated|missing/)
  })
})

describe('JPEG metadata stripping', () => {
  it('strips inter-scan EXIF, C2PA and COM segments across progressive scans while preserving stuffing and restart markers', () => {
    const progressiveWithInterScanMetadata = Buffer.concat([
      Buffer.from([0xff, 0xd8]),
      cleanJpegApp0,
      buildJpegSegment(0xe1, 'Exif\0\0MM\0*'),
      cleanJpegIcc,
      cleanJpegDqt,
      cleanJpegSosHeader,
      cleanJpegEntropyDataWithStuffingAndRestart,
      Buffer.from([0xff, 0xff]), // fill bytes before inter-scan marker
      buildJpegSegment(0xe1, 'http://ns.adobe.com/xap/1.0/\0<x:xmpmeta/>'),
      buildJpegSegment(0xeb, 'JP\0\0c2pa-interscan'),
      buildJpegSegment(0xfe, 'interscan comment'),
      cleanJpegDht,
      cleanJpegSosHeader,
      cleanJpegSecondScanEntropy,
      Buffer.from([0xff, 0xd9]),
    ])
    const expectedCleanProgressive = Buffer.concat([
      Buffer.from([0xff, 0xd8]),
      cleanJpegApp0,
      cleanJpegIcc,
      cleanJpegDqt,
      cleanJpegSosHeader,
      cleanJpegEntropyDataWithStuffingAndRestart,
      cleanJpegDht,
      cleanJpegSosHeader,
      cleanJpegSecondScanEntropy,
      Buffer.from([0xff, 0xd9]),
    ])

    const result = stripJpegMetadata(progressiveWithInterScanMetadata)
    assert.deepEqual(result.removedMetadataNames, ['EXIF', 'XMP', 'C2PA (JUMBF)', 'comment'])
    assert.equal(result.strippedBytes.equals(expectedCleanProgressive), true)
    assert.equal(result.imageDataCheck(), true)
  })

  it('flags and truncates trailing metadata appended after EOI', () => {
    const cleanJpeg = Buffer.concat([
      Buffer.from([0xff, 0xd8]),
      cleanJpegApp0,
      cleanJpegDqt,
      cleanJpegSosHeader,
      cleanJpegEntropyDataWithStuffingAndRestart,
      Buffer.from([0xff, 0xd9]),
    ])
    const jpegWithTrailingData = Buffer.concat([cleanJpeg, Buffer.from('post-eoi-c2pa-manifest')])
    const result = stripJpegMetadata(jpegWithTrailingData)
    assert.deepEqual(result.removedMetadataNames, ['trailing data'])
    assert.equal(result.strippedBytes.equals(cleanJpeg), true)
    assert.equal(result.imageDataCheck(), true)
  })

  it('throws on truncated JPEG scan or segment running past EOF', () => {
    const missingEoiJpeg = Buffer.concat([Buffer.from([0xff, 0xd8]), cleanJpegDqt, cleanJpegSosHeader, cleanJpegEntropyDataWithStuffingAndRestart])
    assert.throws(() => stripJpegMetadata(missingEoiJpeg), /unterminated|no image scan or EOI/)

    const badSegmentLengthJpeg = Buffer.from([0xff, 0xd8, 0xff, 0xdb, 0x00, 0xff, 0x01, 0x02])
    assert.throws(() => stripJpegMetadata(badSegmentLengthJpeg), /runs past end/)
  })
})

describe('WebP metadata stripping', () => {
  it('flags and truncates trailing bytes past declared RIFF size', () => {
    const cleanWebp = buildWebpFile([cleanWebpVp8l])
    const webpWithTrailingBytes = Buffer.concat([cleanWebp, Buffer.from('trailing-xmp-payload')])
    const result = stripWebpMetadata(webpWithTrailingBytes)
    assert.deepEqual(result.removedMetadataNames, ['trailing data'])
    assert.equal(result.strippedBytes.equals(cleanWebp), true)
    assert.equal(result.imageDataCheck(), true)
  })

  it('flags and clears VP8X EXIF and XMP flag bits when set without corresponding chunks', () => {
    const webpWithStaleVp8xFlags = buildWebpFile([
      buildWebpChunk('VP8X', Buffer.from([0x0c, 0, 0, 0, 0, 0, 0, 0, 0, 0])),
      cleanWebpVp8l,
    ])
    const expectedCleanWebp = buildWebpFile([
      buildWebpChunk('VP8X', Buffer.from([0x00, 0, 0, 0, 0, 0, 0, 0, 0, 0])),
      cleanWebpVp8l,
    ])
    const result = stripWebpMetadata(webpWithStaleVp8xFlags)
    assert.deepEqual(result.removedMetadataNames, ['VP8X EXIF flag', 'VP8X XMP flag'])
    assert.equal(result.strippedBytes.equals(expectedCleanWebp), true)
    assert.equal(result.imageDataCheck(), true)
  })

  it('throws on out-of-bounds WebP chunk lengths or mismatched RIFF size', () => {
    const badChunkSizeWebp = Buffer.concat([
      Buffer.from('RIFF', 'latin1'),
      buildUint32LittleEndian(20),
      Buffer.from('WEBP', 'latin1'),
      Buffer.from('VP8L', 'latin1'),
      buildUint32LittleEndian(9999),
      Buffer.alloc(8),
    ])
    assert.throws(() => stripWebpMetadata(badChunkSizeWebp), /runs past RIFF/)
  })
})

describe('SVG metadata stripping', () => {
  it('strips processing instructions, namespaced metadata, RDF, XMP, editor elements/attributes, and whitespace closing tags', () => {
    const dirtySvg = [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<?xpacket begin="" id="W5M0MpCehiHzreSzNTczkc9d"?>',
      '<svg xmlns="http://www.w3.org/2000/svg" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" xmlns:sodipodi="http://sodipodi.sourceforge.net/DTD/sodipodi-0.dtd" inkscape:version="1.3" sodipodi:docname="icon.svg" viewBox="0 0 24 24">',
      '  <!-- generator comment -->',
      '  <metadata>author info</metadata   >',
      '  <svg:metadata><desc>hidden c2pa</desc></svg:metadata >',
      '  <rdf:RDF><rdf:Description/></rdf:RDF >',
      '  <x:xmpmeta xmlns:x="adobe:ns:meta/"><data/></x:xmpmeta >',
      '  <sodipodi:namedview id="nv1" inkscape:zoom="2" />',
      '  <inkscape:perspective id="p1" />',
      '  <path d="M0 0h24v24H0z" inkscape:label="layer-1" sodipodi:nodetypes="cccc" />',
      '</svg>',
    ].join('\n')

    const result = stripSvgMetadata(Buffer.from(dirtySvg, 'utf8'))
    const strippedText = result.strippedBytes.toString('utf8')
    assert.ok(result.removedMetadataNames.length >= 10)
    assert.equal(result.imageDataCheck(), true)
    assert.equal(strippedText.includes('<?'), false)
    assert.equal(strippedText.includes('metadata'), false)
    assert.equal(strippedText.includes('rdf:RDF'), false)
    assert.equal(strippedText.includes('xmpmeta'), false)
    assert.equal(strippedText.includes('inkscape'), false)
    assert.equal(strippedText.includes('sodipodi'), false)
    assert.equal(strippedText.includes('generator comment'), false)
    assert.equal(strippedText.includes('<path d="M0 0h24v24H0z" />'), true)

    // Re-running on stripped SVG reports clean.
    const secondPass = stripSvgMetadata(result.strippedBytes)
    assert.deepEqual(secondPass.removedMetadataNames, [])
  })
})

describe('image extension classification', () => {
  it('blocks metadata-capable unsupported raster formats while keeping .ico and .bmp skipped', () => {
    for (const blockedFileName of ['photo.avif', 'photo.HEIC', 'photo.heif', 'scan.tif', 'scan.tiff', 'anim.gif']) {
      assert.equal(classifyPapelizImageExtension(blockedFileName).imageSupportKind, 'blocked-unsupported', blockedFileName)
    }
    for (const skippedFileName of ['app/desktop/icons/icon.ico', 'app/desktop/installer/header.bmp']) {
      assert.equal(classifyPapelizImageExtension(skippedFileName).imageSupportKind, 'skipped-unsupported', skippedFileName)
    }
    for (const supportedFileName of ['a.png', 'b.jpg', 'c.JPEG', 'd.webp', 'e.svg']) {
      assert.equal(classifyPapelizImageExtension(supportedFileName).imageSupportKind, 'supported', supportedFileName)
    }
  })

  it('partitions staged paths so metadata-capable unsupported formats fail closed while .ico and .bmp are allowed', () => {
    const partitioned = partitionPapelizStagedImagePaths([
      'docs/shot.png',
      'app/desktop/icons/icon.ico',
      'app/desktop/installer/header.bmp',
      'docs/anim.gif',
      'docs/photo.heic',
      'README.md',
    ])
    assert.deepEqual(partitioned.stagedSupportedImagePaths, ['docs/shot.png'])
    assert.deepEqual(partitioned.stagedBlockedUnsupportedImagePaths, ['docs/anim.gif', 'docs/photo.heic'])
  })

  it('exits 0 on tracked desktop/mobile icon folders containing .png and .ico assets', () => {
    const cliResult = spawnSync(
      process.execPath,
      [stripImageMetadataScriptPath, '--check', 'app/desktop/icons', 'app/mobile/icons'],
      { cwd: repositoryRootPath, encoding: 'utf8' },
    )
    assert.equal(cliResult.status, 0, cliResult.stderr || cliResult.stdout)
    assert.match(cliResult.stdout, /0 with metadata/)
    assert.match(cliResult.stdout, /0 failed/)
  })
})
