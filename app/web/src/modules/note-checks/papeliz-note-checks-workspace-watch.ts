import type {
  PapelizDesktopFileSystem,
  PapelizDesktopFileSystemEntry,
  PapelizDesktopLeftoverSavingFileKind,
  PapelizDesktopNewerLeftoverSavingFile,
  PapelizDesktopVaultLeftoverSavingFiles,
} from '../desktop/papeliz-desktop-platform-contract'
import { loadPapelizDesktopPlatformOnce } from '../desktop/papeliz-desktop-platform-store'
import { writePapelizDeviceLogLine } from '../device-log/papeliz-device-log'
import { describePapelizVaultFileForDeviceLog } from '../device-log/papeliz-device-log-lines'
import { listenToPapelizOwnNoteSaves, type PapelizOwnNoteSave } from '../device-log/papeliz-own-note-saves'
import { readPapelizDesktopVaultFolderPath } from '../vault/papeliz-desktop-folder-vault-adapter'
import { describePapelizVaultError, type PapelizVaultAdapter } from '../vault/papeliz-vault-adapter'
import { pickFreeVaultTrashEntryName } from '../vault/papeliz-vault-folder-adapter-rules'
import type { PapelizOpenVault } from '../vault/papeliz-open-vault'
import { getVaultEntryName, isVaultRelativePathHidden, papelizVaultTrashFolderName } from '../vault/papeliz-vault-relative-paths'
import { classifyVaultFileByName, papelizVaultTextFileOpenByteLimit } from '../vault/papeliz-vault-text-files'
import { isPapelizEyePreviewerVaultId } from '../workspace/papeliz-eye-previewer-vault-id'
import type { usePapelizWorkspaceStore } from '../workspace/papeliz-workspace-store'
import {
  clearPapelizNoteChecksInside,
  clearPapelizNoteChecksNewerLeftoversOfVault,
  makePapelizNoteCheckKey,
  movePapelizNoteChecksAfterRename,
  notePapelizNoteCheckOwnNoteSave,
  notePapelizNoteOpenedForNoteChecks,
  removePapelizNoteCheckNewerLeftover,
  setPapelizNoteChecksNewerLeftovers,
  settlePapelizNoteCheckChoice,
  usePapelizNoteChecksStore,
  type PapelizNoteCheckNewerLeftover,
} from './papeliz-note-checks-store'
import { describePapelizNoteCheckVaultFailureReason, papelizNoteCheckUnknownFailureReason } from './papeliz-note-checks-words'

type PapelizWorkspaceStore = typeof usePapelizWorkspaceStore

// The workspace's side of the notes to check, started once with the workspace (papeliz-workspace-store.ts):
// - a note brought back by itself loses its file list label once it's open;
// - each time a desktop folder vault opens (a new adapter, not a rename of the vault), what was found for it before
//   goes, and every saving file a stop left is looked for afresh (app/desktop/src/papeliz_desktop_leftover_saving_files.rs).
//   None stays hidden: newer typing for a note the vault lists asks on that note; every other saving file goes to the
//   vault's `.trash/` at once, under a name the file list shows, with a line in the device log that says why. One that
//   can't be read with its note now stays where it is, with a log line, to be judged again at the next opening;
// - while a note asks, the person's own saves of it (papeliz-own-note-saves.ts) keep the question. The note must be as
//   the finder saw it, or as Papeliz's own latest save left it: a Sync write, another app's change, or a different
//   file at its path ends the question, and its saving files go to the trash with a log line. So does a save in
//   Papeliz that took in another app's change. That's judged when the note is opened or its text changes, when Sync
//   writes it, and again at either button;
// - a note renamed or moved, in Papeliz or by Sync, takes its question along (its saving file keeps its own path for
//   this run; after a restart it matches no note, so it goes to the trash); one moved to the trash loses it.
// Use Newer Changes runs in the note's own save queue (the workspace's `replaceVaultNoteWithStoppedSaveTyping`): the
// note's own typing is saved first; then, in the vault's order, the question is judged, the note as saved is copied
// to the vault's `.trash/` under its own name, the note is read again, and only if it's still as it was is the newer
// typing written. Keep This One leaves the note as it
// is. Either way every saving file of the note goes to the vault's `.trash/`, named after the note, never deleted.

let noteChecksWorkspaceStore: PapelizWorkspaceStore | null = null

// The eye previewer's stand-in for the desktop file system (development builds only,
// papeliz-eye-previewer-desktop-file-system.ts): while one is held, the made-up vault's saving files are judged, used
// and set aside on it. The made-up vault never reaches the real disk, held or not, and writes no device log line.
let heldDesktopFileSystemPreviewStandIn: PapelizDesktopFileSystem | null = null

export function holdPapelizNoteChecksDesktopFileSystemPreviewStandIn(desktopFileSystemPreviewStandIn: PapelizDesktopFileSystem | null): void {
  heldDesktopFileSystemPreviewStandIn = desktopFileSystemPreviewStandIn
}

// The file system a vault's saving files are on: the desktop app's, or for the eye previewer's made-up vault its
// stand-in (none when it isn't held). Null outside the desktop app.
async function loadPapelizNoteChecksDesktopFileSystem(papelizVaultId: string): Promise<PapelizDesktopFileSystem | null> {
  if (isPapelizEyePreviewerVaultId(papelizVaultId)) return heldDesktopFileSystemPreviewStandIn
  return (await loadPapelizDesktopPlatformOnce())?.desktopFileSystem ?? null
}

// A device log line about a vault's saving files; the made-up vault's stay out of the log.
function writePapelizNoteChecksDeviceLogLine(papelizVaultId: string, ...deviceLogLine: Parameters<typeof writePapelizDeviceLogLine>): void {
  if (!isPapelizEyePreviewerVaultId(papelizVaultId)) writePapelizDeviceLogLine(...deviceLogLine)
}

// Papeliz's own latest save of each note in this run, for a question found while a save was landing.
const latestOwnNoteSavesByNoteCheckKey = new Map<string, PapelizOwnNoteSave>()

// Judgings running in the background, for tests to wait on.
const newerLeftoverJudgingsRunning = new Set<Promise<void>>()

export function startPapelizNoteChecksWorkspaceWatch(workspaceStore: PapelizWorkspaceStore): void {
  noteChecksWorkspaceStore = workspaceStore
  listenToPapelizOwnNoteSaves((papelizVaultId, vaultNoteRelativePath, ownNoteSave) => {
    latestOwnNoteSavesByNoteCheckKey.set(makePapelizNoteCheckKey(papelizVaultId, vaultNoteRelativePath), ownNoteSave)
    notePapelizNoteCheckOwnNoteSave(papelizVaultId, vaultNoteRelativePath, ownNoteSave)
  })
  const noteActiveNoteOpened = () => {
    const { openVault, activeVaultNoteRelativePath } = workspaceStore.getState()
    if (openVault !== null && activeVaultNoteRelativePath !== null) notePapelizNoteOpenedForNoteChecks(openVault.papelizVaultId, activeVaultNoteRelativePath)
  }
  const lookInOpenedVault = (openVault: PapelizOpenVault) => {
    clearPapelizNoteChecksNewerLeftoversOfVault(openVault.papelizVaultId)
    void findPapelizNoteChecksNewerLeftovers(openVault)
  }
  workspaceStore.subscribe((workspaceState, previousWorkspaceState) => {
    const openVault = workspaceState.openVault
    if (openVault !== null && openVault.papelizVaultAdapter !== previousWorkspaceState.openVault?.papelizVaultAdapter) lookInOpenedVault(openVault)
    if (workspaceState.activeVaultNoteRelativePath !== previousWorkspaceState.activeVaultNoteRelativePath || openVault !== previousWorkspaceState.openVault) {
      noteActiveNoteOpened()
      if (openVault !== null && workspaceState.activeVaultNoteRelativePath !== null) judgePapelizNewerLeftoverAgainSoon(openVault.papelizVaultId, workspaceState.activeVaultNoteRelativePath)
    }
    // A note saved or read again since: its newer typing is judged again.
    if (openVault === null || workspaceState.loadedVaultNotesByRelativePath === previousWorkspaceState.loadedVaultNotesByRelativePath) return
    for (const [vaultNoteRelativePath, loadedVaultNote] of Object.entries(workspaceState.loadedVaultNotesByRelativePath)) {
      const previousLoadedVaultNote = previousWorkspaceState.loadedVaultNotesByRelativePath[vaultNoteRelativePath]
      if (previousLoadedVaultNote !== undefined && previousLoadedVaultNote.savedVaultNoteText !== loadedVaultNote.savedVaultNoteText) {
        judgePapelizNewerLeftoverAgainSoon(openVault.papelizVaultId, vaultNoteRelativePath)
      }
    }
  })
  // A note brought back while it's open is open already.
  usePapelizNoteChecksStore.subscribe((noteChecksState, previousNoteChecksState) => {
    if (noteChecksState.broughtBackNotesByNoteCheckKey !== previousNoteChecksState.broughtBackNotesByNoteCheckKey) noteActiveNoteOpened()
  })
  const openVaultAtStart = workspaceStore.getState().openVault
  if (openVaultAtStart !== null) lookInOpenedVault(openVaultAtStart)
}

// Only notes and text files the vault lists can open, so only theirs ask.
function isPapelizNewerLeftoverForListedNote(newerLeftoverSavingFile: PapelizDesktopNewerLeftoverSavingFile): boolean {
  if (isVaultRelativePathHidden(newerLeftoverSavingFile.vaultFileRelativePath)) return false
  const vaultFileNameKind = classifyVaultFileByName(getVaultEntryName(newerLeftoverSavingFile.vaultFileRelativePath))
  return vaultFileNameKind === 'vault-note' || vaultFileNameKind === 'vault-text-file'
}

function readLatestOwnNoteSaveSinceFind(papelizVaultId: string, vaultFileRelativePath: string, noteCheckFindStartedAt: number): PapelizOwnNoteSave | null {
  const latestOwnNoteSave = latestOwnNoteSavesByNoteCheckKey.get(makePapelizNoteCheckKey(papelizVaultId, vaultFileRelativePath))
  return latestOwnNoteSave !== undefined && latestOwnNoteSave.savedAt >= noteCheckFindStartedAt ? latestOwnNoteSave : null
}

// Every saving file a stop left in a desktop folder vault: newer typing for a note the vault lists asks on that note,
// and every other one goes to the vault's trash, with a log line. An End-to-end vault's hold encrypted bytes, so it
// isn't looked in; nor is a vault in a browser, whose saves leave no saving file. A finder that can't look finds none.
export async function findPapelizNoteChecksNewerLeftovers(openVault: PapelizOpenVault): Promise<void> {
  const desktopVaultFolderPath = readPapelizDesktopVaultFolderPath(openVault.papelizVaultAdapter)
  if (desktopVaultFolderPath === null) return
  const papelizDesktopPlatform = await loadPapelizDesktopPlatformOnce()
  if (papelizDesktopPlatform?.findDesktopVaultLeftoverSavingFiles === undefined) return
  const noteCheckFindStartedAt = Date.now()
  let vaultLeftoverSavingFiles: PapelizDesktopVaultLeftoverSavingFiles
  try {
    vaultLeftoverSavingFiles = await papelizDesktopPlatform.findDesktopVaultLeftoverSavingFiles(desktopVaultFolderPath)
  } catch {
    return
  }
  // Opened again meanwhile: that opening looks for itself.
  if (noteChecksWorkspaceStore !== null && noteChecksWorkspaceStore.getState().openVault?.papelizVaultAdapter !== openVault.papelizVaultAdapter) return
  const { papelizVaultId } = openVault
  setPapelizNoteChecksNewerLeftovers(
    papelizVaultId,
    desktopVaultFolderPath,
    vaultLeftoverSavingFiles.newerLeftoverSavingFiles.filter(isPapelizNewerLeftoverForListedNote),
    noteCheckFindStartedAt,
    (vaultFileRelativePath) => readLatestOwnNoteSaveSinceFind(papelizVaultId, vaultFileRelativePath, noteCheckFindStartedAt),
  )
  const { desktopFileSystem } = papelizDesktopPlatform
  for (const unlistedNewerLeftover of vaultLeftoverSavingFiles.newerLeftoverSavingFiles.filter((newerLeftover) => !isPapelizNewerLeftoverForListedNote(newerLeftover))) {
    await movePapelizLeftoverSavingFilesToVaultTrash(desktopFileSystem, papelizVaultId, desktopVaultFolderPath, {
      leftoverSavingFilePaths: [unlistedNewerLeftover.leftoverSavingFilePath, ...unlistedNewerLeftover.everyLeftoverSavingFilePath],
      vaultFileRelativePath: unlistedNewerLeftover.vaultFileRelativePath,
      leftoverTrashReason: 'not-a-listed-note',
      matchedVaultFileCount: 1,
    })
  }
  for (const otherLeftover of vaultLeftoverSavingFiles.otherLeftoverSavingFiles) {
    // One that can't be read with its note now (another program holds the note, say) stays where it is, to be judged
    // again at the next opening, when it may hold newer typing to offer.
    if (otherLeftover.leftoverSavingFileKind === 'unreadable') {
      writePapelizDeviceLogLine(
        'leftover-save-left-in-place',
        `${describeLeftoverSubjectForDeviceLog(papelizVaultId, desktopVaultFolderPath, otherLeftover.vaultFileRelativePath, otherLeftover.leftoverSavingFilePath)}: a save that never finished couldn’t be read with its note, so it stays where it is until the vault opens again.`,
      )
      continue
    }
    await movePapelizLeftoverSavingFilesToVaultTrash(desktopFileSystem, papelizVaultId, desktopVaultFolderPath, {
      leftoverSavingFilePaths: [otherLeftover.leftoverSavingFilePath],
      vaultFileRelativePath: otherLeftover.vaultFileRelativePath,
      leftoverTrashReason: otherLeftover.leftoverSavingFileKind,
      matchedVaultFileCount: otherLeftover.matchedVaultFileCount,
    })
  }
}

// ---- Saving files into the vault's trash, each move with a line in the device log. ----

// Why a saving file goes to the vault's trash unused: what the finder found it to be, or why its question ended.
type PapelizLeftoverTrashReason =
  | PapelizDesktopLeftoverSavingFileKind
  | 'not-a-listed-note'
  | 'note-changed-outside-papeliz'
  | 'synced-write'
  | 'note-gone'
  | 'different-note-at-path'

const papelizLeftoverTrashReasonWords: Readonly<Record<PapelizLeftoverTrashReason, (matchedVaultFileCount: number) => string>> = {
  'same-as-its-file': () => 'a save that never finished held the same as the note',
  'older-than-its-file': () => 'a save that never finished was older than the note',
  'holds-no-typing': () => 'a save that never finished held no typing',
  'not-text': () => "a save that never finished held bytes that aren't text",
  'matches-no-file': () => 'a save that never finished matched no file in its folder',
  'matches-several-files': (matchedVaultFileCount) => `a save that never finished matched ${matchedVaultFileCount} files in its folder`,
  unreadable: () => 'a save that never finished couldn’t be read',
  'not-a-listed-note': () => 'a save that never finished was for a file the vault doesn’t list as a note',
  'note-changed-outside-papeliz': () => 'the note changed outside Papeliz after a save that never finished was found',
  'synced-write': () => 'Sync wrote the note after a save that never finished was found',
  'note-gone': () => 'the note was gone after a save that never finished was found',
  'different-note-at-path': () => 'the note at its path isn’t the one a save that never finished was for',
}

// The trash never takes a saving file's own `.papeliz-saving` name, which the file list leaves out and Restore can't
// find. One with a note takes the note's name; one with none is typing from a stopped save when its bytes are text,
// a note the file list shows, or a stopped save otherwise. The trash's own free-name pick adds a number when taken.
const papelizStoppedSaveTypingTrashEntryName = 'Typing From a Stopped Save.md'
const papelizStoppedSaveTrashEntryName = 'Stopped Save'
// Upper byte cap for checking whether an unmatched leftover saving file holds UTF-8 text before
// reading it into memory, preventing huge non-text files from exhausting renderer RAM.
const papelizLeftoverTrashTextCheckByteLimit = papelizVaultTextFileOpenByteLimit
// Upper byte cap for reading a matched leftover saving file during live re-judging.
const papelizLeftoverNoteTextByteLimit = 16 * 1024 * 1024

async function namePapelizLeftoverInVaultTrash(
  desktopFileSystem: PapelizDesktopFileSystem,
  leftoverSavingFilePath: string,
  vaultFileRelativePath: string | null,
  leftoverFileByteCount: number | null,
): Promise<string> {
  if (vaultFileRelativePath !== null) return getVaultEntryName(vaultFileRelativePath)
  if (leftoverFileByteCount === null || leftoverFileByteCount > papelizLeftoverTrashTextCheckByteLimit) {
    return papelizStoppedSaveTrashEntryName
  }
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(await desktopFileSystem.readDesktopFileBytes(leftoverSavingFilePath))
    return papelizStoppedSaveTypingTrashEntryName
  } catch {
    return papelizStoppedSaveTrashEntryName
  }
}

function readPapelizDesktopEntryNameOfPath(desktopEntryPath: string): string {
  return desktopEntryPath.split(/[\\/]/).pop() ?? desktopEntryPath
}

function stripWindowsVerbatimPathPrefix(desktopPath: string): string {
  if (desktopPath.startsWith('\\\\?\\UNC\\')) return `\\\\${desktopPath.slice('\\\\?\\UNC\\'.length)}`
  if (desktopPath.startsWith('\\\\?\\')) return desktopPath.slice('\\\\?\\'.length)
  return desktopPath
}

function isWindowsStyleDesktopPath(desktopPath: string): boolean {
  return /^[A-Za-z]:[\\/]/.test(desktopPath) || desktopPath.startsWith('\\\\') || desktopPath.includes('\\')
}

// "notes/.0a1b2c3d-00112233aabb.papeliz-saving": a saving file named by its place in the vault, never the folder's
// full path. Compares Windows vault folder prefixes case-insensitively after separator normalization.
export function describePapelizSavingFileVaultRelativePath(desktopVaultFolderPath: string, leftoverSavingFilePath: string): string {
  const cleanVaultFolderPath = stripWindowsVerbatimPathPrefix(desktopVaultFolderPath)
  const cleanLeftoverFilePath = stripWindowsVerbatimPathPrefix(leftoverSavingFilePath)
  const vaultSegments = cleanVaultFolderPath.split(/[\\/]+/).filter((pathName) => pathName.length > 0)
  const leftoverSegments = cleanLeftoverFilePath.split(/[\\/]+/).filter((pathName) => pathName.length > 0)
  const compareCaseInsensitively = isWindowsStyleDesktopPath(cleanVaultFolderPath) || isWindowsStyleDesktopPath(cleanLeftoverFilePath)
  const isSamePathSegment = (firstSegment: string, secondSegment: string) =>
    compareCaseInsensitively ? firstSegment.toLowerCase() === secondSegment.toLowerCase() : firstSegment === secondSegment
  if (
    vaultSegments.length > 0 &&
    leftoverSegments.length > vaultSegments.length &&
    vaultSegments.every((vaultSegment, segmentIndex) => isSamePathSegment(vaultSegment, leftoverSegments[segmentIndex]!))
  ) {
    return leftoverSegments.slice(vaultSegments.length).join('/')
  }
  return readPapelizDesktopEntryNameOfPath(cleanLeftoverFilePath)
}

// A free place in the vault's `.trash/` for an entry of that name: "Seeds.md", or "Seeds 2.md" when that name is taken
// there, so it opens from the trash and is brought back like any note.
async function pickPapelizVaultTrashPath(
  desktopFileSystem: PapelizDesktopFileSystem,
  desktopVaultFolderPath: string,
  vaultTrashEntryNameWanted: string,
): Promise<{ vaultTrashEntryName: string; vaultTrashEntryPath: string }> {
  const vaultTrashFolderPath = desktopFileSystem.joinDesktopPath(desktopVaultFolderPath, papelizVaultTrashFolderName)
  await desktopFileSystem.makeDesktopFolder(vaultTrashFolderPath)
  const vaultTrashEntryNames = (await desktopFileSystem.listDesktopFolderEntries(vaultTrashFolderPath)).map((vaultTrashEntry) => vaultTrashEntry.desktopEntryName)
  const vaultTrashEntryName = pickFreeVaultTrashEntryName(vaultTrashEntryNameWanted, false, vaultTrashEntryNames)
  return { vaultTrashEntryName, vaultTrashEntryPath: desktopFileSystem.joinDesktopPath(vaultTrashFolderPath, vaultTrashEntryName) }
}

// Saving files into the vault's `.trash/`, in the order given, each under a name the file list shows: its note's
// name when known (namePapelizLeftoverInVaultTrash). One already gone is passed over. Gives back the names they took.
async function sendPapelizSavingFilesToVaultTrash(
  desktopFileSystem: PapelizDesktopFileSystem,
  desktopVaultFolderPath: string,
  leftoverSavingFilePaths: readonly string[],
  vaultFileRelativePath: string | null,
): Promise<string[]> {
  const vaultTrashEntryNames: string[] = []
  for (const leftoverSavingFilePath of new Set(leftoverSavingFilePaths)) {
    const leftoverSavingFileEntry = await desktopFileSystem.readDesktopEntry(leftoverSavingFilePath)
    if (leftoverSavingFileEntry === null) continue
    const vaultTrashEntryNameWanted = await namePapelizLeftoverInVaultTrash(
      desktopFileSystem,
      leftoverSavingFilePath,
      vaultFileRelativePath,
      leftoverSavingFileEntry.desktopFileByteCount,
    )
    const { vaultTrashEntryName, vaultTrashEntryPath } = await pickPapelizVaultTrashPath(desktopFileSystem, desktopVaultFolderPath, vaultTrashEntryNameWanted)
    await desktopFileSystem.renameDesktopEntry(leftoverSavingFilePath, vaultTrashEntryPath)
    vaultTrashEntryNames.push(vaultTrashEntryName)
  }
  return vaultTrashEntryNames
}

// Every saving file of the note into the vault's `.trash/`, the newest first, each named after the note.
export function sendEveryPapelizSavingFileToVaultTrash(desktopFileSystem: PapelizDesktopFileSystem, newerLeftover: PapelizNoteCheckNewerLeftover): Promise<string[]> {
  return sendPapelizSavingFilesToVaultTrash(
    desktopFileSystem,
    newerLeftover.desktopVaultFolderPath,
    [newerLeftover.leftoverSavingFilePath, ...newerLeftover.everyLeftoverSavingFilePath],
    newerLeftover.vaultFileRelativePath,
  )
}

function describeVaultOfNoteCheckForDeviceLog(papelizVaultId: string, vaultFileRelativePath: string): string {
  const openVault = noteChecksWorkspaceStore?.getState().openVault ?? null
  const vaultDisplayName = openVault !== null && openVault.papelizVaultId === papelizVaultId ? openVault.papelizVaultDisplayName : 'a vault not open here'
  return describePapelizVaultFileForDeviceLog(vaultDisplayName, vaultFileRelativePath)
}

// What a device log line about a saving file names: its note when it has one, else the saving file by its place in
// the vault.
function describeLeftoverSubjectForDeviceLog(papelizVaultId: string, desktopVaultFolderPath: string, vaultFileRelativePath: string | null, leftoverSavingFilePath: string): string {
  return describeVaultOfNoteCheckForDeviceLog(papelizVaultId, vaultFileRelativePath ?? describePapelizSavingFileVaultRelativePath(desktopVaultFolderPath, leftoverSavingFilePath))
}

function describeQuotedNamesForDeviceLog(quotedNames: readonly string[]): string {
  const quotedWords = quotedNames.map((quotedName) => `“${quotedName}”`)
  return quotedWords.length <= 1 ? (quotedWords[0] ?? '') : `${quotedWords.slice(0, -1).join(', ')} and ${quotedWords.at(-1)}`
}

// Saving files that won't be used, into the vault's trash, with one line in the device log that says why and where
// they went. One that can't move stays where it is, and the line says so; the next opening of the vault tries again.
async function movePapelizLeftoverSavingFilesToVaultTrash(
  desktopFileSystem: PapelizDesktopFileSystem,
  papelizVaultId: string,
  desktopVaultFolderPath: string,
  leftoverToTrash: {
    leftoverSavingFilePaths: readonly string[]
    vaultFileRelativePath: string | null
    leftoverTrashReason: PapelizLeftoverTrashReason
    matchedVaultFileCount: number
  },
): Promise<void> {
  const { leftoverSavingFilePaths, vaultFileRelativePath, leftoverTrashReason, matchedVaultFileCount } = leftoverToTrash
  const firstLeftoverSavingFilePath = leftoverSavingFilePaths[0]
  if (firstLeftoverSavingFilePath === undefined) return
  const deviceLogSubject = describeLeftoverSubjectForDeviceLog(papelizVaultId, desktopVaultFolderPath, vaultFileRelativePath, firstLeftoverSavingFilePath)
  const reasonWords = papelizLeftoverTrashReasonWords[leftoverTrashReason](matchedVaultFileCount)
  try {
    const vaultTrashEntryNames = await sendPapelizSavingFilesToVaultTrash(desktopFileSystem, desktopVaultFolderPath, leftoverSavingFilePaths, vaultFileRelativePath)
    if (vaultTrashEntryNames.length === 0) return
    const whereWords =
      vaultTrashEntryNames.length === 1
        ? `so it went to the vault's trash as ${describeQuotedNamesForDeviceLog(vaultTrashEntryNames)}`
        : `so its ${vaultTrashEntryNames.length} saving files went to the vault's trash as ${describeQuotedNamesForDeviceLog(vaultTrashEntryNames)}`
    writePapelizNoteChecksDeviceLogLine(papelizVaultId, 'leftover-save-moved-to-trash', `${deviceLogSubject}: ${reasonWords}, ${whereWords}.`)
  } catch (vaultTrashError) {
    writePapelizNoteChecksDeviceLogLine(
      papelizVaultId,
      'leftover-save-left-in-place',
      `${deviceLogSubject}: ${reasonWords}, but it couldn’t move to the vault's trash (${describePapelizVaultError(vaultTrashError)}), so it stays where it is until the vault opens again.`,
    )
  }
}

// ---- Judging newer typing again. ----

// FNV-1a over a file's name in lower case, as the desktop app names its saving files
// (papeliz_desktop_saving_file_name_hash in app/desktop/src/papeliz_desktop_power_safe_saves.rs).
export function computePapelizDesktopSavingFileNameHash(vaultFileName: string): number {
  let savingFileNameHash = 0x811c9dc5
  for (const nameByte of new TextEncoder().encode(vaultFileName.toLowerCase())) savingFileNameHash = Math.imul(savingFileNameHash ^ nameByte, 0x01000193) >>> 0
  return savingFileNameHash
}

function readPapelizSavingFileNameHash(leftoverSavingFilePath: string): number | null {
  const savingFileNameMatch = /^\.([0-9a-f]{8})-[0-9a-f]{12}\.papeliz-saving$/i.exec(readPapelizDesktopEntryNameOfPath(leftoverSavingFilePath))
  return savingFileNameMatch === null ? null : Number.parseInt(savingFileNameMatch[1]!, 16)
}

function readPapelizNewerLeftover(papelizVaultId: string, vaultFileRelativePath: string): PapelizNoteCheckNewerLeftover | undefined {
  return usePapelizNoteChecksStore.getState().newerLeftoversByNoteCheckKey[makePapelizNoteCheckKey(papelizVaultId, vaultFileRelativePath)]
}

function isPapelizNoteCheckBeingSettled(papelizVaultId: string, vaultFileRelativePath: string): boolean {
  return usePapelizNoteChecksStore.getState().noteCheckKeysBeingSettled.includes(makePapelizNoteCheckKey(papelizVaultId, vaultFileRelativePath))
}

function areBytesTheSame(firstBytes: Uint8Array, secondBytes: Uint8Array): boolean {
  return firstBytes.length === secondBytes.length && firstBytes.every((firstByte, byteIndex) => firstByte === secondBytes[byteIndex])
}

// The same file in both readings: there each time, with the same length and the same last change.
function isPapelizDesktopFileEntryUnchanged(firstFileEntry: PapelizDesktopFileSystemEntry | null, secondFileEntry: PapelizDesktopFileSystemEntry | null): boolean {
  return (
    firstFileEntry !== null &&
    secondFileEntry !== null &&
    !firstFileEntry.isDesktopEntryFolder &&
    !secondFileEntry.isDesktopEntryFolder &&
    firstFileEntry.desktopFileByteCount === secondFileEntry.desktopFileByteCount &&
    firstFileEntry.desktopEntryModifiedAt === secondFileEntry.desktopEntryModifiedAt
  )
}

// Two readings of one file's last change may round its time apart by a millisecond.
const papelizFileTimeSlackMilliseconds = 1

// The note as its question expects it: as the finder saw it (its time and length), or, after Papeliz's own saves of
// it since, as the latest of them left it (that length, changed since the finder looked and by the time the save was
// kept). Anything else is a change made outside Papeliz, a different file put at its path among them, whatever time
// that file kept.
function isPapelizNoteAsItsCheckExpects(newerLeftover: PapelizNoteCheckNewerLeftover, vaultNoteEntry: PapelizDesktopFileSystemEntry): boolean {
  const { desktopFileByteCount, desktopEntryModifiedAt } = vaultNoteEntry
  if (desktopFileByteCount === null || desktopEntryModifiedAt === null) return false
  const { latestOwnNoteSave } = newerLeftover
  if (latestOwnNoteSave !== null) {
    return (
      desktopFileByteCount === latestOwnNoteSave.savedByteLength &&
      desktopEntryModifiedAt >= newerLeftover.noteCheckFindStartedAt - papelizFileTimeSlackMilliseconds &&
      desktopEntryModifiedAt <= latestOwnNoteSave.savedAt + papelizFileTimeSlackMilliseconds
    )
  }
  return desktopFileByteCount === newerLeftover.vaultFileByteCount && Math.abs(desktopEntryModifiedAt - newerLeftover.vaultFileModifiedAt) <= papelizFileTimeSlackMilliseconds
}

// Why a question about newer typing ends: its saving file is gone (it ends quietly), or the saving file goes to the
// trash because of the note.
type PapelizNewerLeftoverEnding = 'saving-file-gone' | 'note-gone' | 'different-note-at-path' | 'note-changed-outside-papeliz' | 'same-as-its-file' | 'synced-write' | 'not-text'

// Does the saving file still hold newer typing for the note at this path, as the question expects the note? Null
// when it does, or why the question ends. A file call that fails throws, and the question stays.
async function judgePapelizNewerLeftover(desktopFileSystem: PapelizDesktopFileSystem, newerLeftover: PapelizNoteCheckNewerLeftover): Promise<PapelizNewerLeftoverEnding | null> {
  return (await judgePapelizNewerLeftoverWithItsNote(desktopFileSystem, newerLeftover)).newerLeftoverEnding
}

// The same judging, giving back the note's entry as it was accepted (its length and last change), for a choice to
// compare the note with right before it writes.
async function judgePapelizNewerLeftoverWithItsNote(
  desktopFileSystem: PapelizDesktopFileSystem,
  newerLeftover: PapelizNoteCheckNewerLeftover,
): Promise<{ newerLeftoverEnding: PapelizNewerLeftoverEnding; acceptedVaultNoteEntry: null } | { newerLeftoverEnding: null; acceptedVaultNoteEntry: PapelizDesktopFileSystemEntry }> {
  const endedAs = (newerLeftoverEnding: PapelizNewerLeftoverEnding) => ({ newerLeftoverEnding, acceptedVaultNoteEntry: null })
  const vaultNoteDesktopPath = desktopFileSystem.joinDesktopPath(newerLeftover.desktopVaultFolderPath, ...newerLeftover.vaultFileRelativePath.split('/'))
  const [vaultNoteEntry, leftoverEntry] = await Promise.all([desktopFileSystem.readDesktopEntry(vaultNoteDesktopPath), desktopFileSystem.readDesktopEntry(newerLeftover.leftoverSavingFilePath)])
  if (leftoverEntry === null || leftoverEntry.isDesktopEntryFolder) return endedAs('saving-file-gone')
  if (vaultNoteEntry === null || vaultNoteEntry.isDesktopEntryFolder) return endedAs('note-gone')
  // At the path it was found for, the note must still be the one the saving file names; a rename seen since moved it.
  if (
    newerLeftover.vaultFileRelativePath === newerLeftover.vaultFileRelativePathAtFind &&
    computePapelizDesktopSavingFileNameHash(getVaultEntryName(newerLeftover.vaultFileRelativePath)) !== readPapelizSavingFileNameHash(newerLeftover.leftoverSavingFilePath)
  ) {
    return endedAs('different-note-at-path')
  }
  if (newerLeftover.hasSaveTakenInOutsideChange || !isPapelizNoteAsItsCheckExpects(newerLeftover, vaultNoteEntry)) return endedAs('note-changed-outside-papeliz')
  if (leftoverEntry.desktopFileByteCount !== null && leftoverEntry.desktopFileByteCount > papelizLeftoverNoteTextByteLimit) return endedAs('not-text')
  const [vaultNoteBytes, leftoverBytes] = await Promise.all([
    desktopFileSystem.readDesktopFileBytes(vaultNoteDesktopPath),
    desktopFileSystem.readDesktopFileBytes(newerLeftover.leftoverSavingFilePath),
  ])
  if (areBytesTheSame(vaultNoteBytes, leftoverBytes)) return endedAs('same-as-its-file')
  return { newerLeftoverEnding: null, acceptedVaultNoteEntry: vaultNoteEntry }
}

// The question ends: it goes, and, unless its saving file is gone already, every saving file of the note goes to the
// vault's trash with a log line that says why.
async function endPapelizNewerLeftover(papelizVaultId: string, vaultFileRelativePath: string, newerLeftover: PapelizNoteCheckNewerLeftover, newerLeftoverEnding: PapelizNewerLeftoverEnding): Promise<void> {
  if (readPapelizNewerLeftover(papelizVaultId, vaultFileRelativePath) === newerLeftover) removePapelizNoteCheckNewerLeftover(papelizVaultId, vaultFileRelativePath)
  if (newerLeftoverEnding === 'saving-file-gone') return
  const desktopFileSystem = await loadPapelizNoteChecksDesktopFileSystem(papelizVaultId)
  if (desktopFileSystem === null) return
  await movePapelizLeftoverSavingFilesToVaultTrash(desktopFileSystem, papelizVaultId, newerLeftover.desktopVaultFolderPath, {
    leftoverSavingFilePaths: [newerLeftover.leftoverSavingFilePath, ...newerLeftover.everyLeftoverSavingFilePath],
    vaultFileRelativePath,
    leftoverTrashReason: newerLeftoverEnding,
    matchedVaultFileCount: 1,
  })
}

function keepPapelizNewerLeftoverJudgingForTests(newerLeftoverJudging: Promise<void>): void {
  newerLeftoverJudgingsRunning.add(newerLeftoverJudging)
  void newerLeftoverJudging.finally(() => newerLeftoverJudgingsRunning.delete(newerLeftoverJudging))
}

// Judged again in the background, unless a choice for it is running (that choice judges it itself). An ending is
// judged once more a moment later, with the question as it is then: a save of Papeliz's own that landed meanwhile has
// been noted by then.
function judgePapelizNewerLeftoverAgainSoon(papelizVaultId: string, vaultFileRelativePath: string): void {
  if (readPapelizNewerLeftover(papelizVaultId, vaultFileRelativePath) === undefined || isPapelizNoteCheckBeingSettled(papelizVaultId, vaultFileRelativePath)) return
  const judgeOnce = async (): Promise<{ newerLeftover: PapelizNoteCheckNewerLeftover; newerLeftoverEnding: PapelizNewerLeftoverEnding | null } | null> => {
    const newerLeftover = readPapelizNewerLeftover(papelizVaultId, vaultFileRelativePath)
    const desktopFileSystem = await loadPapelizNoteChecksDesktopFileSystem(papelizVaultId)
    if (newerLeftover === undefined || desktopFileSystem === null) return null
    const newerLeftoverEnding = await judgePapelizNewerLeftover(desktopFileSystem, newerLeftover).catch(() => null)
    return { newerLeftover, newerLeftoverEnding }
  }
  keepPapelizNewerLeftoverJudgingForTests(
    (async () => {
      const firstJudging = await judgeOnce()
      if (firstJudging === null || firstJudging.newerLeftoverEnding === null) return
      await new Promise((resolveSoon) => setTimeout(resolveSoon, 0))
      const judgedAgain = await judgeOnce()
      if (judgedAgain === null || judgedAgain.newerLeftoverEnding === null || isPapelizNoteCheckBeingSettled(papelizVaultId, vaultFileRelativePath)) return
      if (readPapelizNewerLeftover(papelizVaultId, vaultFileRelativePath) !== judgedAgain.newerLeftover) return
      await endPapelizNewerLeftover(papelizVaultId, vaultFileRelativePath, judgedAgain.newerLeftover, judgedAgain.newerLeftoverEnding)
    })(),
  )
}

// For tests: waits until every judging running in the background has finished.
export async function settlePapelizNoteChecksJudgesForTests(): Promise<void> {
  while (newerLeftoverJudgingsRunning.size > 0) await Promise.allSettled([...newerLeftoverJudgingsRunning])
}

// ---- The two choices. ----

// Thrown inside the vault's order when the question has ended, so nothing is copied or written.
class PapelizNewerLeftoverEndedError extends Error {
  constructor(
    readonly endedNewerLeftover: PapelizNoteCheckNewerLeftover | null,
    readonly newerLeftoverEnding: PapelizNewerLeftoverEnding,
  ) {
    super('The newer typing a stopped save kept is no longer for this note as it is.')
  }
}

// Copies the note as it is now into the vault's `.trash/`, under its own name, before Use Newer Changes replaces it: a
// whole copy, flushed, that never replaces anything already there. Gives back the name it took there.
export async function copyPapelizNoteReplacedByNewerChangesToVaultTrash(
  desktopFileSystem: PapelizDesktopFileSystem,
  newerLeftover: PapelizNoteCheckNewerLeftover,
): Promise<string> {
  const { vaultTrashEntryName, vaultTrashEntryPath } = await pickPapelizVaultTrashPath(desktopFileSystem, newerLeftover.desktopVaultFolderPath, getVaultEntryName(newerLeftover.vaultFileRelativePath))
  const vaultNoteDesktopPath = desktopFileSystem.joinDesktopPath(newerLeftover.desktopVaultFolderPath, ...newerLeftover.vaultFileRelativePath.split('/'))
  await desktopFileSystem.copyDesktopEntry(vaultNoteDesktopPath, vaultTrashEntryPath)
  return vaultTrashEntryName
}

// Use Newer Changes.
export function applyPapelizNewerChanges(papelizVaultId: string, vaultFileRelativePath: string): Promise<void> {
  return settlePapelizNoteCheckChoice(papelizVaultId, vaultFileRelativePath, 'use-newer-changes', async () => {
    if (readPapelizNewerLeftover(papelizVaultId, vaultFileRelativePath) === undefined) return null
    const desktopFileSystem = await loadPapelizNoteChecksDesktopFileSystem(papelizVaultId)
    const workspaceStore = noteChecksWorkspaceStore
    if (desktopFileSystem === null || workspaceStore === null || workspaceStore.getState().openVault?.papelizVaultId !== papelizVaultId) {
      return { noteCheckFailureReason: papelizNoteCheckUnknownFailureReason }
    }
    let replacedNoteTrashEntryName = ''
    let newerLeftoverUsed = null as PapelizNoteCheckNewerLeftover | null
    try {
      // The note's own typing is saved first; then, in the vault's order, the question is judged with the note as it
      // is now, the newer typing read, and the note as saved kept in the trash, before the newer typing is written.
      await workspaceStore.getState().replaceVaultNoteWithStoppedSaveTyping(vaultFileRelativePath, async () => {
        const newerLeftover = readPapelizNewerLeftover(papelizVaultId, vaultFileRelativePath) ?? null
        if (newerLeftover === null) throw new PapelizNewerLeftoverEndedError(null, 'saving-file-gone')
        const newerLeftoverJudging = await judgePapelizNewerLeftoverWithItsNote(desktopFileSystem, newerLeftover)
        if (newerLeftoverJudging.newerLeftoverEnding !== null) throw new PapelizNewerLeftoverEndedError(newerLeftover, newerLeftoverJudging.newerLeftoverEnding)
        const newerTypingBytes = await desktopFileSystem.readDesktopFileBytes(newerLeftover.leftoverSavingFilePath)
        let newerTypingText: string
        try {
          newerTypingText = new TextDecoder('utf-8', { fatal: true }).decode(newerTypingBytes)
        } catch {
          throw new PapelizNewerLeftoverEndedError(newerLeftover, 'not-text')
        }
        const vaultNoteDesktopPath = desktopFileSystem.joinDesktopPath(newerLeftover.desktopVaultFolderPath, ...newerLeftover.vaultFileRelativePath.split('/'))
        replacedNoteTrashEntryName = await copyPapelizNoteReplacedByNewerChangesToVaultTrash(desktopFileSystem, newerLeftover)
        // Read again right before the write, and compared with the note as the judging accepted it: a change that
        // landed at any moment since (a Sync download while the newer typing was read, or during the copy) isn't written
        // over; the question ends, and the copy already in the trash stays.
        const vaultNoteEntryAfterCopy = await desktopFileSystem.readDesktopEntry(vaultNoteDesktopPath)
        if (!isPapelizDesktopFileEntryUnchanged(newerLeftoverJudging.acceptedVaultNoteEntry, vaultNoteEntryAfterCopy)) {
          throw new PapelizNewerLeftoverEndedError(newerLeftover, 'note-changed-outside-papeliz')
        }
        newerLeftoverUsed = newerLeftover
        return newerTypingText
      })
    } catch (newerChangesError) {
      if (newerChangesError instanceof PapelizNewerLeftoverEndedError) {
        if (newerChangesError.endedNewerLeftover !== null) {
          await endPapelizNewerLeftover(papelizVaultId, vaultFileRelativePath, newerChangesError.endedNewerLeftover, newerChangesError.newerLeftoverEnding)
        }
        return null
      }
      return { noteCheckFailureReason: describePapelizNoteCheckVaultFailureReason(newerChangesError) }
    }
    if (newerLeftoverUsed === null) return null
    // The note has the newer typing now, so its question is answered even if a saving file can't move; one that
    // stays is the same as its note at the next opening, and goes to the trash then.
    const savingFilesTrashWords = await sendEveryPapelizSavingFileToVaultTrash(desktopFileSystem, newerLeftoverUsed).then(
      (savingFileTrashEntryNames) =>
        savingFileTrashEntryNames.length === 1
          ? `its saving file as ${describeQuotedNamesForDeviceLog(savingFileTrashEntryNames)}`
          : `its ${savingFileTrashEntryNames.length} saving files as ${describeQuotedNamesForDeviceLog(savingFileTrashEntryNames)}`,
      () => 'its saving files couldn’t all move there, and go at the next opening of the vault',
    )
    removePapelizNoteCheckNewerLeftover(papelizVaultId, vaultFileRelativePath)
    writePapelizNoteChecksDeviceLogLine(
      papelizVaultId,
      'leftover-save-used',
      `${describeVaultOfNoteCheckForDeviceLog(papelizVaultId, vaultFileRelativePath)}: the newer typing a stopped save kept was used; the note as it was went to the vault's trash as “${replacedNoteTrashEntryName}”, and ${savingFilesTrashWords}.`,
    )
    return null
  })
}

// Keep This One. The note isn't written, so its own typing needn't be saved first; the question is still judged, and
// one that ended says why in the log.
export function setAsidePapelizNewerChanges(papelizVaultId: string, vaultFileRelativePath: string): Promise<void> {
  return settlePapelizNoteCheckChoice(papelizVaultId, vaultFileRelativePath, 'keep-this-one', async () => {
    const newerLeftover = readPapelizNewerLeftover(papelizVaultId, vaultFileRelativePath)
    if (newerLeftover === undefined) return null
    const desktopFileSystem = await loadPapelizNoteChecksDesktopFileSystem(papelizVaultId)
    if (desktopFileSystem === null) return { noteCheckFailureReason: papelizNoteCheckUnknownFailureReason }
    let savingFileTrashEntryNames: string[]
    try {
      const newerLeftoverEnding = await judgePapelizNewerLeftover(desktopFileSystem, newerLeftover)
      if (newerLeftoverEnding !== null) {
        await endPapelizNewerLeftover(papelizVaultId, vaultFileRelativePath, newerLeftover, newerLeftoverEnding)
        return null
      }
      savingFileTrashEntryNames = await sendEveryPapelizSavingFileToVaultTrash(desktopFileSystem, newerLeftover)
    } catch (setAsideError) {
      return { noteCheckFailureReason: describePapelizNoteCheckVaultFailureReason(setAsideError) }
    }
    removePapelizNoteCheckNewerLeftover(papelizVaultId, vaultFileRelativePath)
    writePapelizNoteChecksDeviceLogLine(
      papelizVaultId,
      'leftover-save-set-aside',
      `${describeVaultOfNoteCheckForDeviceLog(papelizVaultId, vaultFileRelativePath)}: the note was kept as it was, and the newer typing a stopped save kept went to the vault's trash as ${describeQuotedNamesForDeviceLog(savingFileTrashEntryNames)}.`,
    )
    return null
  })
}

// ---- Sync's changes to the open vault's files. ----

// Sync renamed or moved a file of the open vault, or moved it to the trash: its question follows, or goes.
export function notePapelizNoteChecksSyncVaultEntryRenamed(papelizVaultAdapter: PapelizVaultAdapter, fromVaultEntryRelativePath: string, toVaultEntryRelativePath: string): void {
  const openVault = noteChecksWorkspaceStore?.getState().openVault ?? null
  if (openVault?.papelizVaultAdapter === papelizVaultAdapter) movePapelizNoteChecksAfterRename(openVault.papelizVaultId, fromVaultEntryRelativePath, toVaultEntryRelativePath)
}

export function notePapelizNoteChecksSyncVaultEntryMovedToTrash(papelizVaultAdapter: PapelizVaultAdapter, vaultEntryRelativePath: string): void {
  const openVault = noteChecksWorkspaceStore?.getState().openVault ?? null
  if (openVault?.papelizVaultAdapter === papelizVaultAdapter) clearPapelizNoteChecksInside(openVault.papelizVaultId, vaultEntryRelativePath)
}

// Sync wrote a file of the open vault: a note that asked about newer typing is newer now, so its question ends and its
// saving files go to the trash, with a log line. A choice running for it judges the note itself, in the vault's order.
export function notePapelizNoteChecksSyncVaultFileWritten(papelizVaultAdapter: PapelizVaultAdapter, vaultFileRelativePath: string): void {
  const openVault = noteChecksWorkspaceStore?.getState().openVault ?? null
  if (openVault?.papelizVaultAdapter !== papelizVaultAdapter) return
  const newerLeftover = readPapelizNewerLeftover(openVault.papelizVaultId, vaultFileRelativePath)
  if (newerLeftover === undefined || isPapelizNoteCheckBeingSettled(openVault.papelizVaultId, vaultFileRelativePath)) return
  keepPapelizNewerLeftoverJudgingForTests(endPapelizNewerLeftover(openVault.papelizVaultId, vaultFileRelativePath, newerLeftover, 'synced-write'))
}

// ---- Opening notes. ----

// Opens a note from the status bar's count.
export function openPapelizNoteToCheck(vaultFileRelativePath: string): void {
  void noteChecksWorkspaceStore?.getState().openVaultNote(vaultFileRelativePath)
}

// A note Sync brought back in this tab: if it's open here with nothing unsaved, it shows the text that came back.
export async function readPapelizNoteAgainAfterNoteCheck(papelizVaultId: string, vaultFileRelativePath: string): Promise<void> {
  const workspaceState = noteChecksWorkspaceStore?.getState()
  if (workspaceState === undefined || workspaceState.openVault?.papelizVaultId !== papelizVaultId) return
  await workspaceState.readVaultNoteAgainAfterChangeHere(vaultFileRelativePath).catch(() => undefined)
}
