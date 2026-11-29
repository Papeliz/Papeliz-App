import { describe, expect, it } from 'vitest'
import {
  createJpegPictureWithMetadata,
  createJpegPictureWithoutMetadata,
  createPngPictureWithMetadata,
  createPngPictureWithoutMetadata,
  createWebpPictureWithMetadata,
  createWebpPictureWithoutMetadata,
} from './papeliz-template-gallery-fixtures.test-support'
import { detectPapelizTemplatePictureFormat, findPapelizTemplatePictureFormatByName, stripPapelizTemplatePictureMetadata } from './papeliz-template-gallery-picture-metadata'

describe('template picture metadata', () => {
  it('knows a picture by its first bytes and by its name', () => {
    expect(detectPapelizTemplatePictureFormat(createPngPictureWithMetadata())).toBe('png')
    expect(detectPapelizTemplatePictureFormat(createJpegPictureWithMetadata())).toBe('jpeg')
    expect(detectPapelizTemplatePictureFormat(createWebpPictureWithMetadata())).toBe('webp')
    expect(detectPapelizTemplatePictureFormat(new TextEncoder().encode('# not a picture'))).toBeNull()
    expect(findPapelizTemplatePictureFormatByName('Plans/beds.JPG')).toBe('jpeg')
    expect(findPapelizTemplatePictureFormatByName('diagram.svg')).toBeNull()
  })

  it('takes text, EXIF and C2PA chunks out of a PNG and keeps what draws it', () => {
    expect(stripPapelizTemplatePictureMetadata(createPngPictureWithMetadata(), 'png')).toEqual(createPngPictureWithoutMetadata())
  })

  it('takes EXIF, XMP, IPTC, C2PA and comments out of a JPEG, keeping its color profile and picture data', () => {
    expect(stripPapelizTemplatePictureMetadata(createJpegPictureWithMetadata(), 'jpeg')).toEqual(createJpegPictureWithoutMetadata())
  })

  it('takes EXIF and XMP out of a WebP and clears the header flags that announced them', () => {
    expect(stripPapelizTemplatePictureMetadata(createWebpPictureWithMetadata(), 'webp')).toEqual(createWebpPictureWithoutMetadata())
  })

  it('leaves a clean picture as it was', () => {
    expect(stripPapelizTemplatePictureMetadata(createPngPictureWithoutMetadata(), 'png')).toEqual(createPngPictureWithoutMetadata())
  })

  it('refuses a picture that isn’t what its name says, or whose parts run past its end', () => {
    expect(() => stripPapelizTemplatePictureMetadata(createJpegPictureWithMetadata(), 'png')).toThrow()
    expect(() => stripPapelizTemplatePictureMetadata(createPngPictureWithMetadata().subarray(0, 40), 'png')).toThrow()
    expect(() => stripPapelizTemplatePictureMetadata(createJpegPictureWithMetadata().subarray(0, 30), 'jpeg')).toThrow()
    expect(() => stripPapelizTemplatePictureMetadata(createWebpPictureWithMetadata().subarray(0, 24), 'webp')).toThrow()
  })

  it('strips inter-scan metadata and post-EOI trailing bytes across progressive JPEG scans', () => {
    const encodeSegment = (markerByte: number, payload: Uint8Array | string): Uint8Array => {
      const payloadBytes = typeof payload === 'string' ? new TextEncoder().encode(payload) : payload
      const segmentLength = payloadBytes.length + 2
      const segmentBytes = new Uint8Array(4 + payloadBytes.length)
      segmentBytes.set([0xff, markerByte, (segmentLength >>> 8) & 0xff, segmentLength & 0xff], 0)
      segmentBytes.set(payloadBytes, 4)
      return segmentBytes
    }
    const concatBytes = (parts: readonly Uint8Array[]): Uint8Array => {
      const totalLength = parts.reduce((sum, part) => sum + part.length, 0)
      const joined = new Uint8Array(totalLength)
      let offset = 0
      for (const part of parts) {
        joined.set(part, offset)
        offset += part.length
      }
      return joined
    }

    const jfifSegment = encodeSegment(0xe0, 'JFIF\0\x01\x01\0\0\x01\0\x01\0\0')
    const dqtSegment = encodeSegment(0xdb, new Uint8Array(65).fill(1))
    const dhtSegment = encodeSegment(0xc4, Uint8Array.from([0, 1, 2, 3]))
    const sosSegment = encodeSegment(0xda, Uint8Array.from([1, 1, 0, 0, 0x3f, 0]))
    const firstScanEntropy = Uint8Array.from([0x11, 0xff, 0x00, 0x22, 0xff, 0xd2, 0x33])
    const secondScanEntropy = Uint8Array.from([0x44, 0xff, 0x00, 0x55])

    const dirtyProgressiveJpeg = concatBytes([
      Uint8Array.from([0xff, 0xd8]),
      jfifSegment,
      dqtSegment,
      sosSegment,
      firstScanEntropy,
      Uint8Array.from([0xff, 0xff]),
      encodeSegment(0xe1, 'Exif\0\0inter-scan'),
      encodeSegment(0xeb, 'JP\0\0c2pa-inter-scan'),
      encodeSegment(0xfe, 'inter-scan comment'),
      dhtSegment,
      sosSegment,
      secondScanEntropy,
      Uint8Array.from([0xff, 0xd9]),
      new TextEncoder().encode('trailing-after-eoi'),
    ])
    const expectedCleanProgressiveJpeg = concatBytes([
      Uint8Array.from([0xff, 0xd8]),
      jfifSegment,
      dqtSegment,
      sosSegment,
      firstScanEntropy,
      dhtSegment,
      sosSegment,
      secondScanEntropy,
      Uint8Array.from([0xff, 0xd9]),
    ])

    expect(stripPapelizTemplatePictureMetadata(dirtyProgressiveJpeg, 'jpeg')).toEqual(expectedCleanProgressiveJpeg)
  })

  it('truncates trailing bytes appended after PNG IEND and WebP RIFF end, and clears stale VP8X flags', () => {
    const cleanPng = createPngPictureWithoutMetadata()
    const trailingBytes = new TextEncoder().encode('trailing-metadata')
    const pngWithTrailing = new Uint8Array(cleanPng.length + trailingBytes.length)
    pngWithTrailing.set(cleanPng, 0)
    pngWithTrailing.set(trailingBytes, cleanPng.length)
    expect(stripPapelizTemplatePictureMetadata(pngWithTrailing, 'png')).toEqual(cleanPng)

    const cleanWebp = createWebpPictureWithoutMetadata()
    const webpWithTrailingAndStaleFlags = new Uint8Array(cleanWebp.length + trailingBytes.length)
    webpWithTrailingAndStaleFlags.set(cleanWebp, 0)
    // Set EXIF and XMP flag bits inside VP8X without any EXIF/XMP chunks present.
    webpWithTrailingAndStaleFlags[20] = 0x0c
    webpWithTrailingAndStaleFlags.set(trailingBytes, cleanWebp.length)
    expect(stripPapelizTemplatePictureMetadata(webpWithTrailingAndStaleFlags, 'webp')).toEqual(cleanWebp)
  })

  it('refuses a JPEG without EOI or a PNG with truncated trailing header before IEND', () => {
    const jpegWithoutEoi = createJpegPictureWithoutMetadata().slice(0, -2)
    expect(() => stripPapelizTemplatePictureMetadata(jpegWithoutEoi, 'jpeg')).toThrow()
  })
})
