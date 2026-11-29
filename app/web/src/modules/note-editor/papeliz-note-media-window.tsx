import { CodeXml, Image as ImageIcon, ImageOff, ImagePlus, Info, Link, Monitor, Plus, Video, X, type LucideIcon } from 'lucide-react'
import { useEffect, useRef, useState, type ClipboardEvent, type DragEvent, type KeyboardEvent } from 'react'
import { createRoot } from 'react-dom/client'
import { isPapelizNoteHeldAsZeroBytes, usePapelizNoteChecksStore } from '../note-checks/papeliz-note-checks-store'
import { PapelizPillButton } from '../ui/papeliz-buttons'
import { joinPapelizClassNames } from '../ui/papeliz-class-names'
import { PapelizSlidingChoiceGroup } from '../ui/papeliz-sliding-choice-group'
import { describePapelizVaultError } from '../vault/papeliz-vault-adapter'
import { findVaultNoteEditingLock } from '../workspace/papeliz-vault-entry-locks'
import { describePapelizVaultNoteEditingLockFailureCode, usePapelizWorkspaceStore } from '../workspace/papeliz-workspace-store'
import { registerPapelizWorkspaceVaultCloseResetListener } from '../workspace/papeliz-workspace-vault-close-reset-listeners'
import { buildPapelizVaultFileLinkPathFromNote, pickPapelizFreeMediaFileRelativePath, writePapelizMediaFileToVault } from './papeliz-note-attachment-files'
import {
  buildPapelizNoteMediaPictureFileBaseName,
  buildPapelizNoteMediaPicturesMarkdown,
  buildPapelizNoteMediaSvgPreviewDataUrl,
  canPapelizNoteMediaPictureMetadataBeRemoved,
  cleanPapelizNoteMediaPictureFile,
  describePapelizNoteMediaAddPicturesButton,
  findPapelizNoteMediaWindowTabForWebLink,
  isPapelizNoteMediaSvgFile,
  movePapelizNoteMediaPicture,
  PapelizNoteMediaPictureCleaningError,
  papelizNoteMediaPictureFileChooserAccept,
  papelizNoteMediaPictureMaxBatchBytes,
  papelizNoteMediaPictureMaxFileBytes,
  readPapelizNoteMediaPictureFileExtension,
  readPapelizNoteMediaWebLink,
  type PapelizNoteMediaPictureLink,
  type PapelizNoteMediaWindowTab,
} from './papeliz-note-media-pictures'

// The note's Media window, opened from the Insert row: three tabs, Image, Video and Embed. Image takes
// pictures from this device (chosen, dropped or pasted) or from https links, in an order strip that is
// dragged into order, each with a description screen readers read. Add puts them in after the
// right-clicked line, one under another, as one step for Undo. A picture from this device is saved in
// the vault's `Attachments/` folder only when Add is pressed, so Cancel leaves the vault as it was, and
// it is saved without its location, camera and other metadata (papeliz-note-media-pictures.ts).
// Video and Embed are filled in by later work.

type PapelizNoteMediaPicture =
  | {
      noteMediaPictureId: string
      noteMediaPictureSource: 'device-file'
      pictureDeviceFile: File
      // A blob: URL for raster pictures, or a sanitized data:image/svg+xml;base64,... URL for SVGs.
      picturePreviewUrl: string
      pictureDescription: string
      // Set once saved, so pressing Add again after a failed save doesn't save it twice.
      savedVaultFileRelativePath: string | null
    }
  | {
      noteMediaPictureId: string
      noteMediaPictureSource: 'web-link'
      pictureWebLink: string
      pictureDescription: string
    }

type PapelizNoteMediaPictureSourceChoice = 'this-device' | 'a-link'

const papelizNoteMediaWindowTabChoices: ReadonlyArray<{ noteMediaWindowTab: PapelizNoteMediaWindowTab; noteMediaWindowTabLabel: string; NoteMediaWindowTabIcon: LucideIcon }> = [
  { noteMediaWindowTab: 'image', noteMediaWindowTabLabel: 'Image', NoteMediaWindowTabIcon: ImageIcon },
  { noteMediaWindowTab: 'video', noteMediaWindowTabLabel: 'Video', NoteMediaWindowTabIcon: Video },
  { noteMediaWindowTab: 'embed', noteMediaWindowTabLabel: 'Embed', NoteMediaWindowTabIcon: CodeXml },
]

const papelizNoteMediaPictureSourceChoices: ReadonlyArray<{ pictureSourceChoice: PapelizNoteMediaPictureSourceChoice; pictureSourceLabel: string; PictureSourceIcon: LucideIcon }> = [
  { pictureSourceChoice: 'this-device', pictureSourceLabel: 'This Device', PictureSourceIcon: Monitor },
  { pictureSourceChoice: 'a-link', pictureSourceLabel: 'A Link', PictureSourceIcon: Link },
]

const papelizNoteMediaPictureKindsText = 'PNG, JPEG, GIF, WebP, AVIF or SVG'

function readNoteMediaPictureShownAddress(noteMediaPicture: PapelizNoteMediaPicture): string {
  return noteMediaPicture.noteMediaPictureSource === 'device-file' ? noteMediaPicture.picturePreviewUrl : noteMediaPicture.pictureWebLink
}

function revokePreviewObjectUrlIfBlob(picturePreviewUrl: string): void {
  if (picturePreviewUrl.startsWith('blob:')) URL.revokeObjectURL(picturePreviewUrl)
}

function describeTargetNoteWriteBlockReason(
  fromVaultNoteRelativePath: string | null,
  expectedPapelizVaultId: string | null | undefined,
): string | null {
  const workspaceState = usePapelizWorkspaceStore.getState()
  const openVault = workspaceState.openVault
  if (openVault === null) return 'No vault is open anymore. Nothing went into the note.'
  if (expectedPapelizVaultId !== undefined && expectedPapelizVaultId !== null && openVault.papelizVaultId !== expectedPapelizVaultId) {
    return 'The vault changed before the pictures could be added. Nothing went into the note.'
  }
  if (fromVaultNoteRelativePath === null) return null
  const targetNoteEditingLock = findVaultNoteEditingLock(
    workspaceState.isWholeVaultEditingLocked,
    workspaceState.lockedVaultEntryRelativePaths,
    fromVaultNoteRelativePath,
    openVault.papelizVaultAdapter.papelizVaultKind === 'single-file-read-only',
  )
  if (targetNoteEditingLock !== null) {
    return `This note can’t be changed right now (${describePapelizVaultNoteEditingLockFailureCode(targetNoteEditingLock, fromVaultNoteRelativePath)}). Nothing went into the note.`
  }
  if (isPapelizNoteHeldAsZeroBytes(usePapelizNoteChecksStore.getState(), openVault.papelizVaultId, fromVaultNoteRelativePath)) {
    return 'This note can’t be changed right now. Nothing went into the note.'
  }
  return null
}

// "garden.jpg", or a link's last part ("fox.png"), or its site.
function readNoteMediaPictureName(noteMediaPicture: PapelizNoteMediaPicture): string {
  if (noteMediaPicture.noteMediaPictureSource === 'device-file') return noteMediaPicture.pictureDeviceFile.name || 'a pasted picture'
  const pictureWebLinkUrl = new URL(noteMediaPicture.pictureWebLink)
  const lastPathSegment = pictureWebLinkUrl.pathname.split('/').filter((pathSegment) => pathSegment.length > 0).at(-1)
  if (lastPathSegment === undefined) return pictureWebLinkUrl.hostname
  try {
    return decodeURIComponent(lastPathSegment)
  } catch {
    return lastPathSegment
  }
}

// The eye previewer's first look (development builds only): pictures already chosen, the window's notice or problem
// line, and Adding… under way.
export interface PapelizNoteMediaWindowPreview {
  firstNoteMediaPictures: Array<{ pictureDeviceFile: File; pictureDescription: string }>
  firstMediaWindowNotice: string | null
  firstMediaWindowProblem: string | null
  isAddingNoteMediaPicturesFirst: boolean
}

interface PapelizNoteMediaWindowAbortState {
  isClosedByVaultClose: boolean
}

interface PapelizNoteMediaWindowProps {
  // The note the pictures go in, for the path from its folder to `Attachments/`.
  fromVaultNoteRelativePath: string | null
  expectedPapelizVaultId?: string | null
  createdPicturePreviewObjectUrls: Set<string>
  mediaWindowAbortState: PapelizNoteMediaWindowAbortState
  onMediaBlockAdd: (mediaBlockMarkdown: string) => void
  onMediaWindowClose: () => void
  mediaWindowPreview?: PapelizNoteMediaWindowPreview
}

function PapelizNoteMediaWindow({
  fromVaultNoteRelativePath,
  expectedPapelizVaultId,
  createdPicturePreviewObjectUrls,
  mediaWindowAbortState,
  onMediaBlockAdd,
  onMediaWindowClose,
  mediaWindowPreview,
}: PapelizNoteMediaWindowProps) {
  const mediaWindowDialogRef = useRef<HTMLDialogElement>(null)
  const pictureFileInputRef = useRef<HTMLInputElement>(null)
  const pictureWebLinkInputRef = useRef<HTMLInputElement>(null)
  const [chosenMediaWindowTab, setChosenMediaWindowTab] = useState<PapelizNoteMediaWindowTab>('image')
  const [chosenPictureSource, setChosenPictureSource] = useState<PapelizNoteMediaPictureSourceChoice>('this-device')
  const [noteMediaPictures, setNoteMediaPictures] = useState<PapelizNoteMediaPicture[]>(() =>
    (mediaWindowPreview?.firstNoteMediaPictures ?? []).map((firstNoteMediaPicture, firstNoteMediaPictureIndex): PapelizNoteMediaPicture => {
      const isSvgPreviewFile = isPapelizNoteMediaSvgFile(firstNoteMediaPicture.pictureDeviceFile)
      const picturePreviewUrl = isSvgPreviewFile ? '' : URL.createObjectURL(firstNoteMediaPicture.pictureDeviceFile)
      if (picturePreviewUrl.startsWith('blob:')) createdPicturePreviewObjectUrls.add(picturePreviewUrl)
      return {
        noteMediaPictureId: `papeliz-note-media-preview-picture-${firstNoteMediaPictureIndex + 1}`,
        noteMediaPictureSource: 'device-file',
        pictureDeviceFile: firstNoteMediaPicture.pictureDeviceFile,
        picturePreviewUrl,
        pictureDescription: firstNoteMediaPicture.pictureDescription,
        savedVaultFileRelativePath: null,
      }
    }),
  )
  const [pickedNoteMediaPictureIdState, setPickedNoteMediaPictureIdState] = useState<string | null>(null)
  const [unloadedNoteMediaPictureIds, setUnloadedNoteMediaPictureIds] = useState<ReadonlySet<string>>(() => new Set())
  const [pictureWebLinkText, setPictureWebLinkText] = useState('')
  const [mediaWindowNotice, setMediaWindowNotice] = useState<string | null>(mediaWindowPreview?.firstMediaWindowNotice ?? null)
  const [mediaWindowProblem, setMediaWindowProblem] = useState<string | null>(mediaWindowPreview?.firstMediaWindowProblem ?? null)
  const [isAddingNoteMediaPictures, setIsAddingNoteMediaPictures] = useState(mediaWindowPreview?.isAddingNoteMediaPicturesFirst ?? false)
  const isAddingNoteMediaPicturesRef = useRef(false)
  const [isPictureFileDraggedOver, setIsPictureFileDraggedOver] = useState(false)
  // The strip's own drag: which picture moves, and where it would land.
  const [draggedNoteMediaPictureIndex, setDraggedNoteMediaPictureIndex] = useState<number | null>(null)
  const [noteMediaPictureDropIndex, setNoteMediaPictureDropIndex] = useState<number | null>(null)
  const nextNoteMediaPictureNumberRef = useRef(1)
  const noteMediaPicturesRef = useRef(noteMediaPictures)

  useEffect(() => {
    noteMediaPicturesRef.current = noteMediaPictures
  })

  // Any SVG passed through the dev previewer gets an origin-isolated data: URL instead of a blob: URL.
  useEffect(() => {
    const initialSvgPictures = noteMediaPicturesRef.current.filter(
      (noteMediaPicture): noteMediaPicture is Extract<PapelizNoteMediaPicture, { noteMediaPictureSource: 'device-file' }> =>
        noteMediaPicture.noteMediaPictureSource === 'device-file' && noteMediaPicture.picturePreviewUrl === '' && isPapelizNoteMediaSvgFile(noteMediaPicture.pictureDeviceFile),
    )
    if (initialSvgPictures.length === 0) return
    let isEffectCancelled = false
    void Promise.all(
      initialSvgPictures.map(async (svgPicture) => {
        try {
          const sanitizedSvgDataUrl = await buildPapelizNoteMediaSvgPreviewDataUrl(svgPicture.pictureDeviceFile)
          return { noteMediaPictureId: svgPicture.noteMediaPictureId, sanitizedSvgDataUrl }
        } catch {
          return { noteMediaPictureId: svgPicture.noteMediaPictureId, sanitizedSvgDataUrl: null }
        }
      }),
    ).then((resolvedSvgPreviews) => {
      if (isEffectCancelled || mediaWindowAbortState.isClosedByVaultClose) return
      const previewUrlByPictureId = new Map(
        resolvedSvgPreviews.flatMap((resolvedPreview) =>
          resolvedPreview.sanitizedSvgDataUrl === null ? [] : [[resolvedPreview.noteMediaPictureId, resolvedPreview.sanitizedSvgDataUrl] as const],
        ),
      )
      if (previewUrlByPictureId.size === 0) return
      setNoteMediaPictures((earlierPictures) =>
        earlierPictures.map((earlierPicture) =>
          earlierPicture.noteMediaPictureSource === 'device-file' && previewUrlByPictureId.has(earlierPicture.noteMediaPictureId)
            ? { ...earlierPicture, picturePreviewUrl: previewUrlByPictureId.get(earlierPicture.noteMediaPictureId)! }
            : earlierPicture,
        ),
      )
    })
    return () => {
      isEffectCancelled = true
    }
  }, [mediaWindowAbortState])

  // The picked picture is the one whose description shows; the first when none was picked or the
  // picked one was removed.
  const pickedNoteMediaPictureIndex = Math.max(
    0,
    noteMediaPictures.findIndex((noteMediaPicture) => noteMediaPicture.noteMediaPictureId === pickedNoteMediaPictureIdState),
  )
  const pickedNoteMediaPicture = noteMediaPictures[pickedNoteMediaPictureIndex] ?? null

  useEffect(() => {
    const mediaWindowDialogElement = mediaWindowDialogRef.current
    if (mediaWindowDialogElement === null) return
    mediaWindowDialogElement.showModal()
    mediaWindowDialogElement.querySelector<HTMLElement>('[data-papeliz-note-media-first-focus]')?.focus()
    return () => {
      if (mediaWindowDialogElement.open) mediaWindowDialogElement.close()
    }
  }, [])

  // The pictures' previews are let go with the window.
  useEffect(() => {
    return () => {
      for (const picturePreviewObjectUrl of createdPicturePreviewObjectUrls) revokePreviewObjectUrlIfBlob(picturePreviewObjectUrl)
      createdPicturePreviewObjectUrls.clear()
    }
  }, [createdPicturePreviewObjectUrls])

  const createNoteMediaPictureId = () => {
    const noteMediaPictureNumber = nextNoteMediaPictureNumberRef.current
    nextNoteMediaPictureNumberRef.current += 1
    return `note-media-picture-${noteMediaPictureNumber}`
  }

  const closeMediaWindow = () => {
    if (!isAddingNoteMediaPicturesRef.current) onMediaWindowClose()
  }

  const bringInPictureFiles = async (broughtInFiles: readonly File[], howFilesCame: 'chosen' | 'pasted' | 'dropped') => {
    const pictureFiles = broughtInFiles.filter((broughtInFile) => readPapelizNoteMediaPictureFileExtension(broughtInFile) !== null)
    const otherFiles = broughtInFiles.filter((broughtInFile) => readPapelizNoteMediaPictureFileExtension(broughtInFile) === null)
    const wasOnAnotherTab = chosenMediaWindowTab !== 'image'
    let runningBatchBytes = noteMediaPicturesRef.current.reduce(
      (totalBytes, existingPicture) => totalBytes + (existingPicture.noteMediaPictureSource === 'device-file' ? existingPicture.pictureDeviceFile.size : 0),
      0,
    )
    const addedNoteMediaPictures: PapelizNoteMediaPicture[] = []
    const oversizedPictureFiles: File[] = []
    const invalidSvgFiles: File[] = []
    let skippedForBatchLimitCount = 0

    for (const pictureDeviceFile of pictureFiles) {
      if (mediaWindowAbortState.isClosedByVaultClose) return
      if (pictureDeviceFile.size > papelizNoteMediaPictureMaxFileBytes) {
        oversizedPictureFiles.push(pictureDeviceFile)
        continue
      }
      if (runningBatchBytes + pictureDeviceFile.size > papelizNoteMediaPictureMaxBatchBytes) {
        skippedForBatchLimitCount += 1
        continue
      }
      let picturePreviewUrl: string
      if (isPapelizNoteMediaSvgFile(pictureDeviceFile)) {
        try {
          picturePreviewUrl = await buildPapelizNoteMediaSvgPreviewDataUrl(pictureDeviceFile)
        } catch {
          invalidSvgFiles.push(pictureDeviceFile)
          continue
        }
        if (mediaWindowAbortState.isClosedByVaultClose) return
      } else {
        picturePreviewUrl = URL.createObjectURL(pictureDeviceFile)
        createdPicturePreviewObjectUrls.add(picturePreviewUrl)
      }
      runningBatchBytes += pictureDeviceFile.size
      addedNoteMediaPictures.push({
        noteMediaPictureId: createNoteMediaPictureId(),
        noteMediaPictureSource: 'device-file',
        pictureDeviceFile,
        picturePreviewUrl,
        pictureDescription: '',
        savedVaultFileRelativePath: null,
      })
    }

    if (mediaWindowAbortState.isClosedByVaultClose) {
      for (const addedPicture of addedNoteMediaPictures) {
        if (addedPicture.noteMediaPictureSource === 'device-file') {
          revokePreviewObjectUrlIfBlob(addedPicture.picturePreviewUrl)
          createdPicturePreviewObjectUrls.delete(addedPicture.picturePreviewUrl)
        }
      }
      return
    }

    const noticeSentences: string[] = []
    if (addedNoteMediaPictures.length > 0) {
      setChosenMediaWindowTab('image')
      setChosenPictureSource('this-device')
      setNoteMediaPictures((earlierNoteMediaPictures) => [...earlierNoteMediaPictures, ...addedNoteMediaPictures])
      setPickedNoteMediaPictureIdState(addedNoteMediaPictures[0]?.noteMediaPictureId ?? null)
      if (wasOnAnotherTab) noticeSentences.push(`You ${howFilesCame === 'pasted' ? 'pasted' : 'dropped'} ${addedNoteMediaPictures.length === 1 ? 'a picture' : 'pictures'}, so the window moved to Image.`)
    }
    if (oversizedPictureFiles.length === 1) noticeSentences.push(`${oversizedPictureFiles[0]?.name ?? 'That file'} is larger than 25 MB and wasn’t added.`)
    if (oversizedPictureFiles.length > 1) noticeSentences.push(`${oversizedPictureFiles.length} files are larger than 25 MB and weren’t added.`)
    if (skippedForBatchLimitCount > 0) noticeSentences.push(`${skippedForBatchLimitCount === 1 ? '1 file wasn’t' : `${skippedForBatchLimitCount} files weren’t`} added so the batch stays under 100 MB.`)
    if (invalidSvgFiles.length === 1) noticeSentences.push(`${invalidSvgFiles[0]?.name ?? 'That SVG'} doesn’t read as an SVG drawing and wasn’t added.`)
    if (invalidSvgFiles.length > 1) noticeSentences.push(`${invalidSvgFiles.length} SVG files don’t read as SVG drawings and weren’t added.`)
    if (otherFiles.length === 1) noticeSentences.push(`${otherFiles[0]?.name ?? 'That file'} isn’t a picture this can add (${papelizNoteMediaPictureKindsText}).`)
    if (otherFiles.length > 1) noticeSentences.push(`${otherFiles.length} files aren’t pictures this can add (${papelizNoteMediaPictureKindsText}).`)
    setMediaWindowNotice(noticeSentences.length > 0 ? noticeSentences.join(' ') : null)
    setMediaWindowProblem(null)
  }

  // True when the link went in.
  const bringInPictureWebLink = (pictureWebLinkInput: string, howLinkCame: 'typed' | 'pasted'): boolean => {
    const pictureWebLink = readPapelizNoteMediaWebLink(pictureWebLinkInput)
    setMediaWindowProblem(null)
    if (pictureWebLink === null) {
      setMediaWindowNotice('That isn’t a link this can add: a picture’s link starts with https://.')
      return false
    }
    if (findPapelizNoteMediaWindowTabForWebLink(pictureWebLink) === 'video') {
      setMediaWindowNotice('That’s a video link. Adding videos from here comes in a later update.')
      return false
    }
    const wasOnAnotherTab = chosenMediaWindowTab !== 'image'
    const addedNoteMediaPicture: PapelizNoteMediaPicture = {
      noteMediaPictureId: createNoteMediaPictureId(),
      noteMediaPictureSource: 'web-link',
      pictureWebLink,
      pictureDescription: '',
    }
    setChosenMediaWindowTab('image')
    setChosenPictureSource('a-link')
    setNoteMediaPictures((earlierNoteMediaPictures) => [...earlierNoteMediaPictures, addedNoteMediaPicture])
    setPickedNoteMediaPictureIdState(addedNoteMediaPicture.noteMediaPictureId)
    setMediaWindowNotice(wasOnAnotherTab && howLinkCame === 'pasted' ? 'You pasted a picture link, so the window moved to Image.' : null)
    return true
  }

  const removeNoteMediaPicture = (removedNoteMediaPictureId: string) => {
    const removedNoteMediaPicture = noteMediaPictures.find((noteMediaPicture) => noteMediaPicture.noteMediaPictureId === removedNoteMediaPictureId)
    if (removedNoteMediaPicture?.noteMediaPictureSource === 'device-file') {
      revokePreviewObjectUrlIfBlob(removedNoteMediaPicture.picturePreviewUrl)
      createdPicturePreviewObjectUrls.delete(removedNoteMediaPicture.picturePreviewUrl)
    }
    setNoteMediaPictures((earlierNoteMediaPictures) => earlierNoteMediaPictures.filter((noteMediaPicture) => noteMediaPicture.noteMediaPictureId !== removedNoteMediaPictureId))
  }

  const focusNoteMediaPictureTile = (focusedNoteMediaPictureId: string | null) => {
    requestAnimationFrame(() => {
      const mediaWindowDialogElement = mediaWindowDialogRef.current
      if (mediaWindowDialogElement === null) return
      const focusedTile =
        focusedNoteMediaPictureId === null
          ? mediaWindowDialogElement.querySelector<HTMLElement>('[data-papeliz-note-media-add-more]')
          : mediaWindowDialogElement.querySelector<HTMLElement>(`[data-papeliz-note-media-picture-id="${focusedNoteMediaPictureId}"]`)
      focusedTile?.focus()
    })
  }

  const moveNoteMediaPicture = (fromPictureIndex: number, toPictureIndex: number) => {
    if (fromPictureIndex === toPictureIndex) return
    setNoteMediaPictures((earlierNoteMediaPictures) => movePapelizNoteMediaPicture(earlierNoteMediaPictures, fromPictureIndex, toPictureIndex))
  }

  // Alt+← and Alt+→ move the focused picture; Delete takes it out.
  const handleNoteMediaPictureTileKeyDown = (keyboardEvent: KeyboardEvent<HTMLButtonElement>, noteMediaPictureIndex: number) => {
    const noteMediaPicture = noteMediaPictures[noteMediaPictureIndex]
    if (noteMediaPicture === undefined) return
    if (keyboardEvent.altKey && (keyboardEvent.key === 'ArrowLeft' || keyboardEvent.key === 'ArrowRight')) {
      keyboardEvent.preventDefault()
      const toPictureIndex = noteMediaPictureIndex + (keyboardEvent.key === 'ArrowLeft' ? -1 : 1)
      if (toPictureIndex < 0 || toPictureIndex >= noteMediaPictures.length) return
      moveNoteMediaPicture(noteMediaPictureIndex, toPictureIndex)
      focusNoteMediaPictureTile(noteMediaPicture.noteMediaPictureId)
      return
    }
    if (keyboardEvent.key === 'Delete' || keyboardEvent.key === 'Backspace') {
      keyboardEvent.preventDefault()
      const nextFocusedNoteMediaPicture = noteMediaPictures[noteMediaPictureIndex + 1] ?? noteMediaPictures[noteMediaPictureIndex - 1] ?? null
      removeNoteMediaPicture(noteMediaPicture.noteMediaPictureId)
      focusNoteMediaPictureTile(nextFocusedNoteMediaPicture?.noteMediaPictureId ?? null)
    }
  }

  const changePickedPictureDescription = (pictureDescription: string) => {
    if (pickedNoteMediaPicture === null) return
    setNoteMediaPictures((earlierNoteMediaPictures) =>
      earlierNoteMediaPictures.map((noteMediaPicture) =>
        noteMediaPicture.noteMediaPictureId === pickedNoteMediaPicture.noteMediaPictureId ? { ...noteMediaPicture, pictureDescription } : noteMediaPicture,
      ),
    )
  }

  const openPictureFileChooser = () => pictureFileInputRef.current?.click()

  const addNoteMediaPictures = async () => {
    if (isAddingNoteMediaPicturesRef.current || mediaWindowAbortState.isClosedByVaultClose || chosenMediaWindowTab !== 'image' || noteMediaPictures.length === 0) return
    const addedNoteMediaPictures = noteMediaPictures
    const hasDeviceFiles = addedNoteMediaPictures.some((noteMediaPicture) => noteMediaPicture.noteMediaPictureSource === 'device-file')
    if (fromVaultNoteRelativePath === null && hasDeviceFiles) {
      setMediaWindowProblem('Pictures from this device are saved in the vault, and no note of the vault is open.')
      return
    }
    const targetNoteBlockReason = describeTargetNoteWriteBlockReason(fromVaultNoteRelativePath, expectedPapelizVaultId)
    if (targetNoteBlockReason !== null) {
      setMediaWindowProblem(targetNoteBlockReason)
      return
    }
    isAddingNoteMediaPicturesRef.current = true
    setIsAddingNoteMediaPictures(true)
    setMediaWindowProblem(null)
    setMediaWindowNotice(null)
    const pictureLinks: PapelizNoteMediaPictureLink[] = []
    for (const noteMediaPicture of addedNoteMediaPictures) {
      if (mediaWindowAbortState.isClosedByVaultClose) {
        isAddingNoteMediaPicturesRef.current = false
        return
      }
      if (noteMediaPicture.noteMediaPictureSource === 'web-link') {
        pictureLinks.push({ pictureDescription: noteMediaPicture.pictureDescription, pictureLinkPath: noteMediaPicture.pictureWebLink })
        continue
      }
      let savedVaultFileRelativePath = noteMediaPicture.savedVaultFileRelativePath
      if (savedVaultFileRelativePath === null) {
        try {
          // Location, camera and other metadata come off before the picture is saved.
          const { cleanedPictureBlob, cleanedPictureFileExtension } = await cleanPapelizNoteMediaPictureFile(noteMediaPicture.pictureDeviceFile)
          if (mediaWindowAbortState.isClosedByVaultClose) {
            isAddingNoteMediaPicturesRef.current = false
            return
          }
          const preWriteBlockReason = describeTargetNoteWriteBlockReason(fromVaultNoteRelativePath, expectedPapelizVaultId)
          if (preWriteBlockReason !== null) {
            setMediaWindowProblem(preWriteBlockReason)
            isAddingNoteMediaPicturesRef.current = false
            setIsAddingNoteMediaPictures(false)
            return
          }
          const pictureFileBaseName = buildPapelizNoteMediaPictureFileBaseName(noteMediaPicture.pictureDescription, noteMediaPicture.pictureDeviceFile.name, new Date())
          savedVaultFileRelativePath = await pickPapelizFreeMediaFileRelativePath(pictureFileBaseName, cleanedPictureFileExtension)
          if (mediaWindowAbortState.isClosedByVaultClose) {
            isAddingNoteMediaPicturesRef.current = false
            return
          }
          await writePapelizMediaFileToVault(savedVaultFileRelativePath, cleanedPictureBlob, expectedPapelizVaultId ?? undefined)
        } catch (pictureSaveError) {
          if (mediaWindowAbortState.isClosedByVaultClose) {
            isAddingNoteMediaPicturesRef.current = false
            return
          }
          setMediaWindowProblem(
            pictureSaveError instanceof PapelizNoteMediaPictureCleaningError
              ? `${readNoteMediaPictureName(noteMediaPicture)} wasn’t saved: ${pictureSaveError.message} Take it out to add the others.`
              : `${readNoteMediaPictureName(noteMediaPicture)} couldn’t be saved in the vault (${describePapelizVaultError(pictureSaveError)}). Nothing went into the note yet.`,
          )
          isAddingNoteMediaPicturesRef.current = false
          setIsAddingNoteMediaPictures(false)
          return
        }
        if (mediaWindowAbortState.isClosedByVaultClose) {
          isAddingNoteMediaPicturesRef.current = false
          return
        }
        const savedPictureRelativePath = savedVaultFileRelativePath
        setNoteMediaPictures((earlierNoteMediaPictures) =>
          earlierNoteMediaPictures.map((earlierNoteMediaPicture) =>
            earlierNoteMediaPicture.noteMediaPictureId === noteMediaPicture.noteMediaPictureId && earlierNoteMediaPicture.noteMediaPictureSource === 'device-file'
              ? { ...earlierNoteMediaPicture, savedVaultFileRelativePath: savedPictureRelativePath }
              : earlierNoteMediaPicture,
          ),
        )
      }
      pictureLinks.push({
        pictureDescription: noteMediaPicture.pictureDescription,
        pictureLinkPath: buildPapelizVaultFileLinkPathFromNote(fromVaultNoteRelativePath ?? '', savedVaultFileRelativePath),
      })
    }
    if (mediaWindowAbortState.isClosedByVaultClose) {
      isAddingNoteMediaPicturesRef.current = false
      return
    }
    const postWriteBlockReason = describeTargetNoteWriteBlockReason(fromVaultNoteRelativePath, expectedPapelizVaultId)
    if (postWriteBlockReason !== null) {
      setMediaWindowProblem(postWriteBlockReason)
      isAddingNoteMediaPicturesRef.current = false
      setIsAddingNoteMediaPictures(false)
      return
    }
    onMediaBlockAdd(buildPapelizNoteMediaPicturesMarkdown(pictureLinks))
    isAddingNoteMediaPicturesRef.current = false
    onMediaWindowClose()
  }

  // A picture pasted anywhere in the window comes in; a link pasted outside a field comes in as a
  // picture's link. Typing in a field pastes as usual.
  const handleMediaWindowPaste = (pasteEvent: ClipboardEvent<HTMLDialogElement>) => {
    if (isAddingNoteMediaPicturesRef.current) return
    const pastedFiles = [...pasteEvent.clipboardData.files]
    if (pastedFiles.length > 0) {
      pasteEvent.preventDefault()
      void bringInPictureFiles(pastedFiles, 'pasted')
      return
    }
    if (pasteEvent.target instanceof HTMLInputElement || pasteEvent.target instanceof HTMLTextAreaElement) return
    const pastedText = pasteEvent.clipboardData.getData('text/plain')
    if (pastedText.trim().length === 0) return
    pasteEvent.preventDefault()
    bringInPictureWebLink(pastedText, 'pasted')
  }

  const pictureFileDropHandlers = {
    onDragOver: (fileDragEvent: DragEvent<HTMLDialogElement>) => {
      if (isAddingNoteMediaPicturesRef.current || ![...fileDragEvent.dataTransfer.types].includes('Files')) return
      fileDragEvent.preventDefault()
      fileDragEvent.dataTransfer.dropEffect = 'copy'
      setIsPictureFileDraggedOver(true)
    },
    onDragLeave: (fileDragEvent: DragEvent<HTMLDialogElement>) => {
      if (!fileDragEvent.currentTarget.contains(fileDragEvent.relatedTarget as Node | null)) setIsPictureFileDraggedOver(false)
    },
    onDrop: (fileDropEvent: DragEvent<HTMLDialogElement>) => {
      setIsPictureFileDraggedOver(false)
      if (isAddingNoteMediaPicturesRef.current || fileDropEvent.dataTransfer.files.length === 0) return
      fileDropEvent.preventDefault()
      void bringInPictureFiles([...fileDropEvent.dataTransfer.files], 'dropped')
    },
  }

  const finishNoteMediaPictureDrag = () => {
    setDraggedNoteMediaPictureIndex(null)
    setNoteMediaPictureDropIndex(null)
  }

  const chosenTabChoice = papelizNoteMediaWindowTabChoices.find((tabChoice) => tabChoice.noteMediaWindowTab === chosenMediaWindowTab) ?? papelizNoteMediaWindowTabChoices[0]
  const mainButtonLabel = isAddingNoteMediaPictures
    ? 'Adding…'
    : chosenMediaWindowTab === 'image'
      ? describePapelizNoteMediaAddPicturesButton(noteMediaPictures.length)
      : chosenMediaWindowTab === 'video'
        ? 'Add Video'
        : 'Embed'
  const isMainButtonDisabled = isAddingNoteMediaPictures || chosenMediaWindowTab !== 'image' || noteMediaPictures.length === 0
  const isPickedPictureUnloaded = pickedNoteMediaPicture !== null && unloadedNoteMediaPictureIds.has(pickedNoteMediaPicture.noteMediaPictureId)
  const pictureNamesSavedAsTheyAre = noteMediaPictures.flatMap((noteMediaPicture) =>
    noteMediaPicture.noteMediaPictureSource === 'device-file' && !canPapelizNoteMediaPictureMetadataBeRemoved(noteMediaPicture.pictureDeviceFile)
      ? [readNoteMediaPictureName(noteMediaPicture)]
      : [],
  )

  return (
    <dialog
      ref={mediaWindowDialogRef}
      aria-labelledby="papeliz-note-media-window-title"
      onCancel={(cancelEvent) => {
        cancelEvent.preventDefault()
        closeMediaWindow()
      }}
      onClick={(clickEvent) => {
        if (clickEvent.target === mediaWindowDialogRef.current) closeMediaWindow()
      }}
      // Ctrl+Enter adds, from anywhere in the window.
      onKeyDown={(keyboardEvent) => {
        if (keyboardEvent.key !== 'Enter' || !(keyboardEvent.ctrlKey || keyboardEvent.metaKey)) return
        keyboardEvent.preventDefault()
        void addNoteMediaPictures()
      }}
      onPaste={handleMediaWindowPaste}
      {...pictureFileDropHandlers}
      className="papeliz-dialog-enter m-auto max-h-[calc(100dvh-32px)] open:flex w-[min(520px,calc(100vw-32px))] flex-col overflow-hidden rounded-3xl border border-papeliz-line bg-papeliz-surface p-0 text-papeliz-ink shadow-papeliz-pop backdrop:bg-papeliz-backdrop"
    >
      <div className="flex min-h-0 flex-1 flex-col p-5 sm:p-6">
        <h2 id="papeliz-note-media-window-title" className="text-lg font-semibold">
          Media
        </h2>
        <PapelizSlidingChoiceGroup
          slidingChoiceGroupLabel="Media"
          slidingChoiceGroupRole="tablist"
          slidingChoiceGroupTone="white-pill"
          slidingChoiceGroupClassName="mt-4 flex-none"
          chosenSlidingChoiceValue={chosenMediaWindowTab}
          onSlidingChoiceSelect={(noteMediaWindowTab) => {
            if (isAddingNoteMediaPicturesRef.current) return
            setChosenMediaWindowTab(noteMediaWindowTab)
            setMediaWindowNotice(null)
          }}
          slidingChoices={papelizNoteMediaWindowTabChoices.map(({ noteMediaWindowTab, noteMediaWindowTabLabel, NoteMediaWindowTabIcon }) => ({
            slidingChoiceValue: noteMediaWindowTab,
            slidingChoiceContent: (
              <>
                <NoteMediaWindowTabIcon className="size-3.5 flex-none" aria-hidden="true" />
                <span className="truncate">{noteMediaWindowTabLabel}</span>
              </>
            ),
          }))}
        />
        <div role="tabpanel" aria-label={chosenTabChoice?.noteMediaWindowTabLabel} className="-mx-1 mt-3 flex min-h-[220px] flex-1 flex-col gap-3 overflow-y-auto px-1 pb-1">
          {chosenMediaWindowTab === 'image' ? (
            <>
              <PapelizSlidingChoiceGroup
                slidingChoiceGroupLabel="Where the pictures come from"
                slidingChoiceGroupRole="radiogroup"
                slidingChoiceGroupClassName="flex-none text-[13px]"
                chosenSlidingChoiceValue={chosenPictureSource}
                onSlidingChoiceSelect={(pictureSourceChoice) => {
                  if (isAddingNoteMediaPicturesRef.current) return
                  setChosenPictureSource(pictureSourceChoice)
                  if (pictureSourceChoice === 'a-link') requestAnimationFrame(() => pictureWebLinkInputRef.current?.focus())
                }}
                slidingChoices={papelizNoteMediaPictureSourceChoices.map(({ pictureSourceChoice, pictureSourceLabel, PictureSourceIcon }) => ({
                  slidingChoiceValue: pictureSourceChoice,
                  slidingChoiceContent: (
                    <>
                      <PictureSourceIcon className="size-3.5 flex-none" aria-hidden="true" />
                      <span className="truncate">{pictureSourceLabel}</span>
                    </>
                  ),
                }))}
              />
              <input
                ref={pictureFileInputRef}
                type="file"
                multiple
                hidden
                accept={papelizNoteMediaPictureFileChooserAccept}
                aria-label="Pictures from this device"
                onChange={(changeEvent) => {
                  const chosenFiles = [...(changeEvent.target.files ?? [])]
                  changeEvent.target.value = ''
                  if (chosenFiles.length > 0) void bringInPictureFiles(chosenFiles, 'chosen')
                }}
              />
              {chosenPictureSource === 'this-device' && noteMediaPictures.length === 0 && (
                <div
                  className={joinPapelizClassNames(
                    'flex flex-col items-center gap-2 rounded-2xl border-[1.5px] border-dashed px-4 py-7 text-center transition-colors duration-150',
                    isPictureFileDraggedOver ? 'border-papeliz-blue bg-papeliz-blue-soft' : 'border-papeliz-line-strong',
                  )}
                >
                  <ImagePlus className="size-6 text-papeliz-ink-subtle" aria-hidden="true" />
                  <p className="text-sm text-papeliz-ink-muted">Drop pictures here, paste them, or</p>
                  <PapelizPillButton data-papeliz-note-media-first-focus="" pillButtonVariant="gray" onClick={openPictureFileChooser}>
                    Choose Pictures
                  </PapelizPillButton>
                  <p className="text-xs leading-[1.45] text-papeliz-ink-subtle">
                    {papelizNoteMediaPictureKindsText}. Each is saved in the vault’s Attachments folder, without its location and camera data.
                  </p>
                </div>
              )}
              {chosenPictureSource === 'a-link' && (
                <form
                  className="flex flex-none items-center gap-2"
                  onSubmit={(submitEvent) => {
                    submitEvent.preventDefault()
                    if (bringInPictureWebLink(pictureWebLinkText, 'typed')) setPictureWebLinkText('')
                  }}
                >
                  <input
                    ref={pictureWebLinkInputRef}
                    type="url"
                    inputMode="url"
                    aria-label="Link to a picture"
                    placeholder="https://…"
                    spellCheck={false}
                    autoComplete="off"
                    value={pictureWebLinkText}
                    disabled={isAddingNoteMediaPictures}
                    onChange={(changeEvent) => setPictureWebLinkText(changeEvent.target.value)}
                    className="h-9 min-w-0 flex-1 rounded-xl border border-papeliz-line-strong bg-papeliz-surface px-3 font-mono text-[13px] text-papeliz-ink outline-none focus-visible:border-papeliz-blue"
                  />
                  <PapelizPillButton type="submit" pillButtonVariant="gray" disabled={isAddingNoteMediaPictures || pictureWebLinkText.trim().length === 0}>
                    Add Link
                  </PapelizPillButton>
                </form>
              )}
              <div aria-live="polite" className="empty:hidden">
                {mediaWindowNotice !== null && (
                  <p className="flex items-start gap-2 rounded-xl bg-papeliz-blue-soft px-3 py-2 text-[13px] leading-[1.45] text-papeliz-blue">
                    <Info className="mt-0.5 size-3.5 flex-none" aria-hidden="true" />
                    <span>{mediaWindowNotice}</span>
                  </p>
                )}
              </div>
              {noteMediaPictures.length > 0 && (
                <>
                  <div className="flex-none">
                    <p id="papeliz-note-media-pictures-order-hint" className="text-xs font-semibold text-papeliz-ink-subtle">
                      Drag to change the order
                    </p>
                    <ol aria-label="Pictures, in order" className="flex flex-wrap gap-x-2.5 gap-y-3 pt-3 pl-2">
                      {noteMediaPictures.map((noteMediaPicture, noteMediaPictureIndex) => {
                        const pictureNumber = noteMediaPictureIndex + 1
                        const isPicturePicked = noteMediaPictureIndex === pickedNoteMediaPictureIndex
                        const isPictureUnloaded = unloadedNoteMediaPictureIds.has(noteMediaPicture.noteMediaPictureId)
                        return (
                          <li key={noteMediaPicture.noteMediaPictureId} className="relative">
                            <button
                              type="button"
                              draggable={!isAddingNoteMediaPictures}
                              data-papeliz-note-media-picture-id={noteMediaPicture.noteMediaPictureId}
                              aria-label={`Picture ${pictureNumber} of ${noteMediaPictures.length}: ${readNoteMediaPictureName(noteMediaPicture)}`}
                              aria-pressed={isPicturePicked}
                              aria-describedby="papeliz-note-media-pictures-order-hint"
                              title="Drag, or press Alt+← or Alt+→, to move it. Delete takes it out."
                              onClick={() => setPickedNoteMediaPictureIdState(noteMediaPicture.noteMediaPictureId)}
                              onKeyDown={(keyboardEvent) => handleNoteMediaPictureTileKeyDown(keyboardEvent, noteMediaPictureIndex)}
                              onDragStart={(pictureDragEvent) => {
                                pictureDragEvent.dataTransfer.effectAllowed = 'move'
                                pictureDragEvent.dataTransfer.setData('text/plain', readNoteMediaPictureName(noteMediaPicture))
                                setDraggedNoteMediaPictureIndex(noteMediaPictureIndex)
                                setPickedNoteMediaPictureIdState(noteMediaPicture.noteMediaPictureId)
                              }}
                              onDragOver={(pictureDragEvent) => {
                                if (draggedNoteMediaPictureIndex === null) return
                                pictureDragEvent.preventDefault()
                                pictureDragEvent.dataTransfer.dropEffect = 'move'
                                setNoteMediaPictureDropIndex(noteMediaPictureIndex)
                              }}
                              onDrop={(pictureDropEvent) => {
                                if (draggedNoteMediaPictureIndex === null) return
                                pictureDropEvent.preventDefault()
                                pictureDropEvent.stopPropagation()
                                moveNoteMediaPicture(draggedNoteMediaPictureIndex, noteMediaPictureIndex)
                                finishNoteMediaPictureDrag()
                              }}
                              onDragEnd={finishNoteMediaPictureDrag}
                              className={joinPapelizClassNames(
                                'block h-[46px] w-16 cursor-grab overflow-hidden rounded-lg border border-papeliz-line bg-papeliz-surface-gray outline-offset-2 transition-opacity duration-150 focus-visible:outline-2 focus-visible:outline-papeliz-blue active:cursor-grabbing',
                                isPicturePicked && 'outline-2 outline-papeliz-blue',
                                noteMediaPictureIndex === draggedNoteMediaPictureIndex && 'opacity-40',
                                noteMediaPictureIndex === noteMediaPictureDropIndex && noteMediaPictureIndex !== draggedNoteMediaPictureIndex && 'ring-2 ring-papeliz-blue ring-offset-2 ring-offset-papeliz-surface',
                              )}
                            >
                              {isPictureUnloaded || readNoteMediaPictureShownAddress(noteMediaPicture) === '' ? (
                                <ImageOff className="m-auto size-5 text-papeliz-ink-subtle" aria-hidden="true" />
                              ) : (
                                <img
                                  src={readNoteMediaPictureShownAddress(noteMediaPicture)}
                                  alt=""
                                  draggable={false}
                                  referrerPolicy="no-referrer"
                                  onError={() =>
                                    setUnloadedNoteMediaPictureIds((earlierUnloadedIds) => new Set([...earlierUnloadedIds, noteMediaPicture.noteMediaPictureId]))
                                  }
                                  className="size-full object-cover"
                                />
                              )}
                            </button>
                            <span
                              aria-hidden="true"
                              className="pointer-events-none absolute -top-[7px] -left-[7px] grid size-5 place-items-center rounded-full border-2 border-papeliz-surface bg-papeliz-blue text-[11px] font-semibold text-white"
                            >
                              {pictureNumber}
                            </span>
                            <button
                              type="button"
                              aria-label={`Remove picture ${pictureNumber}`}
                              title="Take it out"
                              disabled={isAddingNoteMediaPictures}
                              onClick={() => removeNoteMediaPicture(noteMediaPicture.noteMediaPictureId)}
                              className="absolute -top-[7px] -right-[7px] grid size-5 place-items-center rounded-full border-2 border-papeliz-surface bg-papeliz-surface-gray text-papeliz-ink-muted transition-colors duration-150 hover:bg-papeliz-diff-removed hover:text-papeliz-diff-removed-ink"
                            >
                              <X className="size-3" strokeWidth={2.5} aria-hidden="true" />
                            </button>
                          </li>
                        )
                      })}
                      <li>
                        <button
                          type="button"
                          data-papeliz-note-media-add-more=""
                          aria-label={chosenPictureSource === 'this-device' ? 'Choose more pictures' : 'Add another link'}
                          title={chosenPictureSource === 'this-device' ? 'Choose more pictures' : 'Add another link'}
                          disabled={isAddingNoteMediaPictures}
                          onClick={() => (chosenPictureSource === 'this-device' ? openPictureFileChooser() : pictureWebLinkInputRef.current?.focus())}
                          className="grid h-[46px] w-[46px] place-items-center rounded-lg border-[1.5px] border-dashed border-papeliz-line-strong text-papeliz-ink-subtle transition-colors duration-150 hover:border-papeliz-blue hover:text-papeliz-blue focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-papeliz-blue"
                        >
                          <Plus className="size-4" aria-hidden="true" />
                        </button>
                      </li>
                    </ol>
                  </div>
                  {pickedNoteMediaPicture !== null && (
                    <label className="flex flex-none flex-col gap-1.5">
                      <span className="text-xs font-semibold text-papeliz-ink-subtle">Description of picture {pickedNoteMediaPictureIndex + 1}</span>
                      <input
                        type="text"
                        placeholder="What it shows, for people who can’t see it"
                        value={pickedNoteMediaPicture.pictureDescription}
                        disabled={isAddingNoteMediaPictures}
                        onChange={(changeEvent) => changePickedPictureDescription(changeEvent.target.value)}
                        className="h-9 rounded-xl border border-papeliz-line-strong bg-papeliz-surface px-3 text-sm text-papeliz-ink outline-none focus-visible:border-papeliz-blue"
                      />
                    </label>
                  )}
                  {isPickedPictureUnloaded && (
                    <p className="text-xs leading-[1.45] text-papeliz-ink-subtle">This link didn’t load as a picture here. It goes into the note as written.</p>
                  )}
                  {pictureNamesSavedAsTheyAre.length > 0 && (
                    <p className="text-xs leading-[1.45] text-papeliz-ink-subtle">
                      {pictureNamesSavedAsTheyAre.join(', ')} {pictureNamesSavedAsTheyAre.length === 1 ? 'is' : 'are'} saved as{' '}
                      {pictureNamesSavedAsTheyAre.length === 1 ? 'it is' : 'they are'}: data in a GIF or AVIF picture can’t be removed here.
                    </p>
                  )}
                </>
              )}
            </>
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center gap-2 px-4 py-8 text-center">
              {chosenTabChoice !== undefined && <chosenTabChoice.NoteMediaWindowTabIcon className="size-6 text-papeliz-ink-subtle" aria-hidden="true" />}
              <p className="max-w-[34ch] text-sm leading-[1.5] text-papeliz-ink-muted">
                {chosenMediaWindowTab === 'video'
                  ? 'Videos from YouTube, Vimeo, X, LinkedIn or a file go in from here in a later update.'
                  : 'Another note, a PDF, an audio file or a page from another site go in from here in a later update.'}
              </p>
            </div>
          )}
        </div>
        {mediaWindowProblem !== null && (
          <p role="alert" className="mt-3 rounded-xl border border-papeliz-error-notice-line bg-papeliz-error-notice-ground px-3 py-2 text-[13px] leading-[1.45] text-papeliz-error-notice-ink">
            {mediaWindowProblem}
          </p>
        )}
        {/* Cancel at the left edge, the named button at the right, as in every Papeliz dialog. */}
        <div className="mt-5 flex items-center justify-between gap-2">
          <PapelizPillButton pillButtonVariant="dialog-cancel" className="min-w-28" disabled={isAddingNoteMediaPictures} onClick={closeMediaWindow}>
            Cancel
          </PapelizPillButton>
          <PapelizPillButton pillButtonVariant="dialog-confirm" className="min-w-28" disabled={isMainButtonDisabled} onClick={() => void addNoteMediaPictures()}>
            {mainButtonLabel}
          </PapelizPillButton>
        </div>
      </div>
    </dialog>
  )
}

// Opens the window over the page. `onMediaBlockAdd` runs once, with the Markdown of what Add put in;
// Cancel or Esc adds nothing. Focus goes back to `focusAfterClose` either way.
export function openPapelizNoteMediaWindow(mediaWindowRequest: {
  fromVaultNoteRelativePath: string | null
  expectedPapelizVaultId?: string | null
  onMediaBlockAdd: (mediaBlockMarkdown: string) => void
  focusAfterClose: () => void
  mediaWindowPreview?: PapelizNoteMediaWindowPreview
}): () => void {
  const mediaWindowHostElement = document.createElement('div')
  document.body.append(mediaWindowHostElement)
  const mediaWindowRoot = createRoot(mediaWindowHostElement)
  const createdPicturePreviewObjectUrls = new Set<string>()
  const mediaWindowAbortState: PapelizNoteMediaWindowAbortState = { isClosedByVaultClose: false }
  let isMediaWindowClosed = false
  let unregisterVaultCloseResetListener: (() => void) | null = null

  const revokeAllPreviewObjectUrls = () => {
    for (const picturePreviewObjectUrl of createdPicturePreviewObjectUrls) {
      revokePreviewObjectUrlIfBlob(picturePreviewObjectUrl)
    }
    createdPicturePreviewObjectUrls.clear()
  }

  const closeMediaWindowSynchronouslyForVaultClose = () => {
    if (isMediaWindowClosed) return
    isMediaWindowClosed = true
    mediaWindowAbortState.isClosedByVaultClose = true
    unregisterVaultCloseResetListener?.()
    unregisterVaultCloseResetListener = null
    revokeAllPreviewObjectUrls()
    const openDialogElement = mediaWindowHostElement.querySelector('dialog')
    if (openDialogElement !== null && openDialogElement.open) openDialogElement.close()
    mediaWindowRoot.unmount()
    mediaWindowHostElement.remove()
  }

  const closeMediaWindow = () => {
    if (isMediaWindowClosed) return
    isMediaWindowClosed = true
    unregisterVaultCloseResetListener?.()
    unregisterVaultCloseResetListener = null
    revokeAllPreviewObjectUrls()
    // Unmounted after the event that closed it, never during a React render.
    queueMicrotask(() => {
      mediaWindowRoot.unmount()
      mediaWindowHostElement.remove()
      mediaWindowRequest.focusAfterClose()
    })
  }

  unregisterVaultCloseResetListener = registerPapelizWorkspaceVaultCloseResetListener(closeMediaWindowSynchronouslyForVaultClose)

  mediaWindowRoot.render(
    <PapelizNoteMediaWindow
      fromVaultNoteRelativePath={mediaWindowRequest.fromVaultNoteRelativePath}
      expectedPapelizVaultId={mediaWindowRequest.expectedPapelizVaultId}
      createdPicturePreviewObjectUrls={createdPicturePreviewObjectUrls}
      mediaWindowAbortState={mediaWindowAbortState}
      onMediaBlockAdd={(mediaBlockMarkdown) => {
        if (!isMediaWindowClosed && !mediaWindowAbortState.isClosedByVaultClose) {
          mediaWindowRequest.onMediaBlockAdd(mediaBlockMarkdown)
        }
      }}
      onMediaWindowClose={closeMediaWindow}
      mediaWindowPreview={mediaWindowRequest.mediaWindowPreview}
    />,
  )
  // Closes it from outside, as Cancel would.
  return closeMediaWindow
}
