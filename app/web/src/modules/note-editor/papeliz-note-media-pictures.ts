import {
  detectPapelizAssistantImageFileFormat,
  papelizAssistantImageFileExtensions,
  papelizAssistantImageFileMimeTypes,
  stripPapelizAssistantImageMetadata,
} from '../assistant/papeliz-assistant-image-metadata-strip'
import { getPapelizMdViewVideoMediaType, readPapelizYouTubeVideoId } from '../md-view/papeliz-md-view-media-sources'
import { buildPapelizMediaFileBaseName, buildPapelizPictureLinkMarkdown } from './papeliz-note-attachment-files'

// The Media window's Image tab: which files and links it takes as pictures, how a picture from this
// device is cleaned of its metadata before it is saved, the names pictures get in `Attachments/`, and
// the Markdown that puts them in the note one under another.

// The Media window's tabs. A pasted link or file that belongs in another tab is named by this.
export type PapelizNoteMediaWindowTab = 'image' | 'video' | 'embed'

const papelizNoteMediaPictureFileExtensions: ReadonlySet<string> = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'svg'])

const papelizNoteMediaPictureFileExtensionsByMediaType: Readonly<Record<string, string>> = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/gif': '.gif',
  'image/webp': '.webp',
  'image/avif': '.avif',
  'image/svg+xml': '.svg',
}

// What the file chooser offers: the same pictures, by type and by name.
export const papelizNoteMediaPictureFileChooserAccept = [
  ...Object.keys(papelizNoteMediaPictureFileExtensionsByMediaType),
  ...[...papelizNoteMediaPictureFileExtensions].map((pictureFileExtension) => `.${pictureFileExtension}`),
].join(',')

// ".jpg" for a picture file the Image tab takes, from its name's ending or else its type (a pasted
// picture may come without a name); null for any other file.
export function readPapelizNoteMediaPictureFileExtension(pictureFile: { name: string; type: string }): string | null {
  const pictureFileNameExtension = /\.([^./\\]+)$/.exec(pictureFile.name)?.[1]?.toLowerCase()
  if (pictureFileNameExtension !== undefined && papelizNoteMediaPictureFileExtensions.has(pictureFileNameExtension)) return `.${pictureFileNameExtension}`
  return papelizNoteMediaPictureFileExtensionsByMediaType[pictureFile.type.toLowerCase()] ?? null
}

// PNG, JPEG, WebP and SVG pictures lose their metadata when saved; GIF and AVIF are saved as they are.
const papelizNoteMediaCleanedPictureFileExtensions: ReadonlySet<string> = new Set(['.png', '.jpg', '.jpeg', '.webp', '.svg'])

export function canPapelizNoteMediaPictureMetadataBeRemoved(pictureFile: { name: string; type: string }): boolean {
  const pictureFileExtension = readPapelizNoteMediaPictureFileExtension(pictureFile)
  return pictureFileExtension !== null && papelizNoteMediaCleanedPictureFileExtensions.has(pictureFileExtension)
}

export class PapelizNoteMediaPictureCleaningError extends Error {
  override readonly name = 'PapelizNoteMediaPictureCleaningError'
}

// An SVG's <metadata> blocks (where C2PA, RDF and authors sit), comments, and Inkscape/Sodipodi editor
// views; the drawing itself is left untouched.
export function stripPapelizNoteMediaSvgMetadata(svgPictureText: string): { strippedSvgPictureText: string; removedSvgMetadataNames: string[] } {
  const removedSvgMetadataNames: string[] = []
  const svgMetadataPatterns: ReadonlyArray<{ svgMetadataName: string; svgMetadataPattern: RegExp }> = [
    { svgMetadataName: 'metadata', svgMetadataPattern: /<metadata\b[^>]*\/>|<metadata\b[\s\S]*?<\/metadata>/gi },
    { svgMetadataName: 'comment', svgMetadataPattern: /<!--[\s\S]*?-->/g },
    { svgMetadataName: 'editor view', svgMetadataPattern: /<sodipodi:namedview\b[^>]*\/>|<sodipodi:namedview\b[\s\S]*?<\/sodipodi:namedview>/gi },
  ]
  let strippedSvgPictureText = svgPictureText
  for (const { svgMetadataName, svgMetadataPattern } of svgMetadataPatterns) {
    strippedSvgPictureText = strippedSvgPictureText.replace(svgMetadataPattern, () => {
      removedSvgMetadataNames.push(svgMetadataName)
      return ''
    })
  }
  return { strippedSvgPictureText, removedSvgMetadataNames }
}

export interface PapelizNoteMediaCleanedPicture {
  cleanedPictureBlob: Blob
  // ".jpg": the file's own ending when it matches what the file is, or else the one that does.
  cleanedPictureFileExtension: string
  removedPictureMetadataNames: string[]
}

// What a picture from this device is saved as. A PNG, JPEG or WebP loses C2PA, EXIF (where location and
// camera data sit), XMP, IPTC, text chunks and comments, with its pixels and color profile kept byte
// for byte; an SVG loses its metadata blocks, comments and editor views. A GIF or AVIF is saved as it
// is. A picture that can't be cleaned is refused, never saved half cleaned.
export async function cleanPapelizNoteMediaPictureFile(pictureDeviceFile: File): Promise<PapelizNoteMediaCleanedPicture> {
  const pictureFileExtension = readPapelizNoteMediaPictureFileExtension(pictureDeviceFile)
  if (pictureFileExtension === null) throw new PapelizNoteMediaPictureCleaningError('It isn’t a picture this can add.')
  const pictureFileBytes = new Uint8Array(await pictureDeviceFile.arrayBuffer())
  const pictureFileFormat = detectPapelizAssistantImageFileFormat(pictureFileBytes)
  if (pictureFileFormat !== null) {
    let pictureStripResult: ReturnType<typeof stripPapelizAssistantImageMetadata>
    try {
      pictureStripResult = stripPapelizAssistantImageMetadata(pictureFileBytes)
    } catch {
      throw new PapelizNoteMediaPictureCleaningError('Its metadata couldn’t be removed cleanly.')
    }
    const formatFileExtension = papelizAssistantImageFileExtensions[pictureFileFormat]
    const isOwnExtensionRight = pictureFileExtension === formatFileExtension || (pictureFileFormat === 'jpeg' && pictureFileExtension === '.jpeg')
    return {
      cleanedPictureBlob: new Blob([pictureStripResult.strippedImageFileBytes], { type: papelizAssistantImageFileMimeTypes[pictureFileFormat] }),
      cleanedPictureFileExtension: isOwnExtensionRight ? pictureFileExtension : formatFileExtension,
      removedPictureMetadataNames: pictureStripResult.removedImageMetadataNames,
    }
  }
  if (pictureFileExtension === '.svg') {
    const { strippedSvgPictureText, removedSvgMetadataNames } = stripPapelizNoteMediaSvgMetadata(new TextDecoder().decode(pictureFileBytes))
    if (!/<svg\b/i.test(strippedSvgPictureText)) throw new PapelizNoteMediaPictureCleaningError('It doesn’t read as an SVG drawing.')
    return {
      cleanedPictureBlob: new Blob([strippedSvgPictureText], { type: 'image/svg+xml' }),
      cleanedPictureFileExtension: '.svg',
      removedPictureMetadataNames: removedSvgMetadataNames,
    }
  }
  // A PNG, JPEG or WebP by name whose bytes say otherwise is refused, since it can't be cleaned.
  if (papelizNoteMediaCleanedPictureFileExtensions.has(pictureFileExtension)) throw new PapelizNoteMediaPictureCleaningError('Its contents don’t match its kind.')
  return { cleanedPictureBlob: pictureDeviceFile, cleanedPictureFileExtension: pictureFileExtension, removedPictureMetadataNames: [] }
}

// One https address and nothing else, as the Image tab takes a picture's link. Every other scheme is
// refused, as MD View never loads it.
export function readPapelizNoteMediaWebLink(webLinkText: string): string | null {
  const trimmedWebLinkText = webLinkText.trim()
  if (trimmedWebLinkText.length === 0 || /\s/.test(trimmedWebLinkText)) return null
  let parsedWebLinkUrl: URL
  try {
    parsedWebLinkUrl = new URL(trimmedWebLinkText)
  } catch {
    return null
  }
  if (parsedWebLinkUrl.protocol !== 'https:' || parsedWebLinkUrl.username !== '' || parsedWebLinkUrl.password !== '') return null
  return parsedWebLinkUrl.href
}

// Which tab a link belongs in: a YouTube address or an MP4 or WebM file is a video; any other https
// address is taken as a picture.
export function findPapelizNoteMediaWindowTabForWebLink(mediaWebLink: string): Extract<PapelizNoteMediaWindowTab, 'image' | 'video'> {
  if (readPapelizYouTubeVideoId(mediaWebLink) !== null) return 'video'
  return getPapelizMdViewVideoMediaType(new URL(mediaWebLink).pathname) === null ? 'image' : 'video'
}

// "picture-2026-11-15-1530-a-gravel-path": named from its description, or from the file's own name
// when it has none.
export function buildPapelizNoteMediaPictureFileBaseName(pictureDescription: string, pictureDeviceFileName: string, pictureSavedDate: Date): string {
  const pictureFileWords = pictureDescription.trim().length > 0 ? pictureDescription : pictureDeviceFileName.replace(/\.[^./\\]+$/, '')
  return buildPapelizMediaFileBaseName('picture', pictureSavedDate, pictureFileWords)
}

export interface PapelizNoteMediaPictureLink {
  pictureDescription: string
  // A path from the note's folder to a vault file, or an https address.
  pictureLinkPath: string
}

// Pictures one under another: each on a line of its own with a blank line between, so every Markdown
// app shows each picture on its own row.
export function buildPapelizNoteMediaPicturesMarkdown(pictureLinks: readonly PapelizNoteMediaPictureLink[]): string {
  return pictureLinks.map((pictureLink) => buildPapelizPictureLinkMarkdown(pictureLink.pictureDescription, pictureLink.pictureLinkPath)).join('\n\n')
}

// The pictures with one moved to another place in the order.
export function movePapelizNoteMediaPicture<NoteMediaPicture>(noteMediaPictures: readonly NoteMediaPicture[], fromPictureIndex: number, toPictureIndex: number): NoteMediaPicture[] {
  const reorderedNoteMediaPictures = [...noteMediaPictures]
  const lastPictureIndex = reorderedNoteMediaPictures.length - 1
  if (fromPictureIndex < 0 || fromPictureIndex > lastPictureIndex) return reorderedNoteMediaPictures
  const [movedNoteMediaPicture] = reorderedNoteMediaPictures.splice(fromPictureIndex, 1)
  reorderedNoteMediaPictures.splice(Math.max(0, Math.min(toPictureIndex, lastPictureIndex)), 0, movedNoteMediaPicture as NoteMediaPicture)
  return reorderedNoteMediaPictures
}

// "Add Picture", "Add 3 Pictures": the main button names what goes in.
export function describePapelizNoteMediaAddPicturesButton(noteMediaPictureCount: number): string {
  if (noteMediaPictureCount <= 0) return 'Add Pictures'
  return noteMediaPictureCount === 1 ? 'Add Picture' : `Add ${noteMediaPictureCount} Pictures`
}
