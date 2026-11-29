import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type {
  PapelizDesktopFileSystem,
  PapelizDesktopFileSystemEntry,
  PapelizDesktopNewerLeftoverSavingFile,
  PapelizDesktopOtherLeftoverSavingFile,
  PapelizDesktopPlatform,
  PapelizDesktopVaultLeftoverSavingFiles,
} from '../desktop/papeliz-desktop-platform-contract'
import type { PapelizSyncEngine } from '../sync/papeliz-sync-engine-contract'
import { usePapelizSyncEngineStore } from '../sync/papeliz-sync-engine-store'
import { createPapelizSyncLocalVaultFiles } from '../sync/papeliz-sync-local-vault-files'
import { createPapelizDesktopFolderVaultAdapter } from '../vault/papeliz-desktop-folder-vault-adapter'
import { PapelizVaultOperationError, type PapelizVaultAdapter } from '../vault/papeliz-vault-adapter'
import { usePapelizWorkspaceStore } from '../workspace/papeliz-workspace-store'
import {
  findPapelizNoteCheck,
  listPapelizNotesWaitingForChoice,
  papelizNoteChecksFirstState,
  setPapelizNoteChecksSyncHeldFiles,
  usePapelizNoteChecksStore,
} from './papeliz-note-checks-store'
import {
  applyPapelizNewerChanges,
  computePapelizDesktopSavingFileNameHash,
  describePapelizSavingFileVaultRelativePath,
  setAsidePapelizNewerChanges,
  settlePapelizNoteChecksJudgesForTests,
} from './papeliz-note-checks-workspace-watch'
import { describePapelizNoteCheckVaultFailureReason, papelizNoteCheckChoiceFailureTitles } from './papeliz-note-checks-words'

// Newer typing a stopped save kept, in a desktop folder vault opened in the real workspace store: its notes open,
// save, lock, rename and go to the trash as in the app. The desktop's disk is kept in memory here, so nothing is
// written to the computer's own folders, and nothing needs deleting: files hold bytes and the time they last changed,
// a whole-file write replaces a file at once, and a rename or copy keeps a file's time, as Windows' do. The native
// finder of saving files (cargo-tested in app/desktop/src/papeliz_desktop_leftover_saving_files.rs) is stood in for
// by its answer, read from the disk as it is when the vault opens.

const desktopTestPlatformHolder = vi.hoisted(() => ({ desktopTestPlatform: null as PapelizDesktopPlatform | null }))
vi.mock('virtual:papeliz-desktop-platform-availability', () => ({ isPapelizDesktopApp: true }))
vi.mock('../desktop/papeliz-desktop-platform-store', async () => {
  const { create } = await import('zustand')
  return {
    loadPapelizDesktopPlatformOnce: () => Promise.resolve(desktopTestPlatformHolder.desktopTestPlatform),
    usePapelizDesktopPlatformStore: create(() => ({ papelizDesktopPlatform: null })),
  }
})
// The workspace keeps its tabs in the browser's database, which Node has none of.
vi.mock('../vault/papeliz-remembered-note-tabs', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../vault/papeliz-remembered-note-tabs')>()),
  readPapelizRememberedNoteTabs: async () => null,
  writePapelizRememberedNoteTabs: async () => undefined,
}))

const seedsNoteText = '- Tomato, 12 seeds\n- Basil, 1 packet\n'
const seedsNewerTypingText = '- Tomato, 12 seeds\n- Basil, 1 packet\n- Carrot, 2 packets\n- Sunflower, 20 seeds\n'
const ideasNoteText = '- A bench under the apple tree\n'
// The name a stopped save of Seeds.md leaves (`.<name hash>-<unique>.papeliz-saving`), and an older one.
const seedsLeftoverFileName = '.eb25e868-00a1b2c3d4e5.papeliz-saving'
const seedsOlderLeftoverFileName = '.eb25e868-00a1b2c3d4ff.papeliz-saving'
const minuteMilliseconds = 60_000
const textEncoder = new TextEncoder()
const textDecoder = new TextDecoder()

// ---- The desktop's disk, in memory. ----

interface DesktopTestDiskFile {
  fileBytes: Uint8Array
  fileChangedAt: number
}

// Files by absolute path ("/" between folders) and the folders made. A folder is there once made, or while a file
// is inside it.
interface DesktopTestDisk {
  filesByPath: Map<string, DesktopTestDiskFile>
  folderPaths: Set<string>
}

function joinTestDiskPath(...pathNames: string[]): string {
  return pathNames.join('/')
}

function readTestDiskEntryName(entryPath: string): string {
  return entryPath.slice(entryPath.lastIndexOf('/') + 1)
}

function isTestDiskFolderThere(desktopTestDisk: DesktopTestDisk, folderPath: string): boolean {
  return desktopTestDisk.folderPaths.has(folderPath) || [...desktopTestDisk.filesByPath.keys()].some((filePath) => filePath.startsWith(`${folderPath}/`))
}

function isTestDiskEntryThere(desktopTestDisk: DesktopTestDisk, entryPath: string): boolean {
  return desktopTestDisk.filesByPath.has(entryPath) || isTestDiskFolderThere(desktopTestDisk, entryPath)
}

function writeTestDiskFile(desktopTestDisk: DesktopTestDisk, filePath: string, fileContent: string | Uint8Array, fileChangedAt = Date.now()): void {
  desktopTestDisk.filesByPath.set(filePath, { fileBytes: typeof fileContent === 'string' ? textEncoder.encode(fileContent) : Uint8Array.from(fileContent), fileChangedAt })
}

// Moves a file or a folder with all it holds; each file keeps its time.
function moveTestDiskEntry(desktopTestDisk: DesktopTestDisk, fromEntryPath: string, toEntryPath: string): void {
  for (const [filePath, desktopTestDiskFile] of [...desktopTestDisk.filesByPath]) {
    if (filePath !== fromEntryPath && !filePath.startsWith(`${fromEntryPath}/`)) continue
    desktopTestDisk.filesByPath.delete(filePath)
    desktopTestDisk.filesByPath.set(`${toEntryPath}${filePath.slice(fromEntryPath.length)}`, desktopTestDiskFile)
  }
  for (const folderPath of [...desktopTestDisk.folderPaths]) {
    if (folderPath !== fromEntryPath && !folderPath.startsWith(`${fromEntryPath}/`)) continue
    desktopTestDisk.folderPaths.delete(folderPath)
    desktopTestDisk.folderPaths.add(`${toEntryPath}${folderPath.slice(fromEntryPath.length)}`)
  }
}

function listTestDiskFolder(desktopTestDisk: DesktopTestDisk, folderPath: string): { entryName: string; isEntryFolder: boolean }[] {
  const entriesByName = new Map<string, boolean>()
  for (const entryPath of [...desktopTestDisk.folderPaths, ...desktopTestDisk.filesByPath.keys()]) {
    if (!entryPath.startsWith(`${folderPath}/`)) continue
    const [entryName, ...deeperNames] = entryPath.slice(folderPath.length + 1).split('/')
    entriesByName.set(entryName!, (entriesByName.get(entryName!) ?? false) || deeperNames.length > 0 || desktopTestDisk.folderPaths.has(entryPath))
  }
  return [...entriesByName].map(([entryName, isEntryFolder]) => ({ entryName, isEntryFolder }))
}

interface DesktopLeftoverTestVault {
  desktopTestDisk: DesktopTestDisk
  desktopVaultFolderPath: string
  desktopVaultAdapter: PapelizVaultAdapter
  papelizVaultId: string
  // Each test's vault has a name of its own, so the device log never takes one test's line for a repeat of another's.
  vaultDisplayName: string
  wholeFileWrites: { desktopFilePath: string; desktopFileText: string }[]
  deviceLogLines: string[]
  nativeFinderCalls: string[]
  // A test makes writes of a file fail, holds a write holding some words until it opens that gate, runs something
  // right after a write holding some words lands (once), or right after a file of a name is copied (once).
  failingWriteFileNames: Set<string>
  writeGatesByWords: Map<string, Promise<void>>
  wordsOfWritesWaitingAtGate: Set<string>
  afterWriteActionsByWords: Map<string, () => Promise<void>>
  afterCopyActionsByFileName: Map<string, () => Promise<void>>
  // Runs something right after the given read of a file's bytes, counted from the vault's opening (once).
  afterBytesReadActions: { readFileName: string; readNumberToActAfter: number; afterReadAction: () => Promise<void> }[]
  bytesReadCountsByFileName: Map<string, number>
}

// The desktop's file calls over the disk in memory, as the native side makes them: a whole-file write replaces the
// file at once, and every one is recorded.
function createDesktopLeftoverTestFileSystem(desktopLeftoverTestVault: Omit<DesktopLeftoverTestVault, 'desktopVaultAdapter'>): PapelizDesktopFileSystem {
  const { desktopTestDisk } = desktopLeftoverTestVault
  const failAs = (failureWords: string, desktopFileSystemFailureKind: string): never => {
    throw Object.assign(new Error(failureWords), { desktopFileSystemFailureKind })
  }
  const readFileOrFail = (desktopFilePath: string): Uint8Array =>
    desktopTestDisk.filesByPath.get(desktopFilePath)?.fileBytes.slice() ?? failAs(`Not found: ${desktopFilePath}`, 'not-found')
  const writeWhole = async (desktopFilePath: string, desktopFileBytes: Uint8Array) => {
    const desktopFileText = textDecoder.decode(desktopFileBytes)
    if (desktopLeftoverTestVault.failingWriteFileNames.has(readTestDiskEntryName(desktopFilePath))) failAs('Another program holds the file.', 'in-use')
    for (const [gatedWords, writeGate] of desktopLeftoverTestVault.writeGatesByWords) {
      if (!desktopFileText.includes(gatedWords)) continue
      desktopLeftoverTestVault.wordsOfWritesWaitingAtGate.add(gatedWords)
      await writeGate
    }
    writeTestDiskFile(desktopTestDisk, desktopFilePath, desktopFileBytes)
    desktopLeftoverTestVault.wholeFileWrites.push({ desktopFilePath, desktopFileText })
    for (const [actionWords, afterWriteAction] of desktopLeftoverTestVault.afterWriteActionsByWords) {
      if (!desktopFileText.includes(actionWords)) continue
      desktopLeftoverTestVault.afterWriteActionsByWords.delete(actionWords)
      await afterWriteAction()
    }
  }
  return {
    listDesktopFolderEntries: async (desktopFolderPath) =>
      listTestDiskFolder(desktopTestDisk, desktopFolderPath).map(
        ({ entryName, isEntryFolder }): PapelizDesktopFileSystemEntry => ({ desktopEntryName: entryName, isDesktopEntryFolder: isEntryFolder, desktopFileByteCount: null, desktopEntryModifiedAt: null }),
      ),
    readDesktopEntry: async (desktopEntryPath) => {
      const desktopTestDiskFile = desktopTestDisk.filesByPath.get(desktopEntryPath)
      if (desktopTestDiskFile !== undefined) {
        return {
          desktopEntryName: readTestDiskEntryName(desktopEntryPath),
          isDesktopEntryFolder: false,
          desktopFileByteCount: desktopTestDiskFile.fileBytes.length,
          desktopEntryModifiedAt: desktopTestDiskFile.fileChangedAt,
        }
      }
      return isTestDiskFolderThere(desktopTestDisk, desktopEntryPath)
        ? { desktopEntryName: readTestDiskEntryName(desktopEntryPath), isDesktopEntryFolder: true, desktopFileByteCount: null, desktopEntryModifiedAt: null }
        : null
    },
    readDesktopFileText: async (desktopFilePath) => textDecoder.decode(readFileOrFail(desktopFilePath)),
    readDesktopFileBytes: async (desktopFilePath) => {
      const readFileBytes = readFileOrFail(desktopFilePath)
      const readFileName = readTestDiskEntryName(desktopFilePath)
      const readNumber = (desktopLeftoverTestVault.bytesReadCountsByFileName.get(readFileName) ?? 0) + 1
      desktopLeftoverTestVault.bytesReadCountsByFileName.set(readFileName, readNumber)
      const afterBytesReadAction = desktopLeftoverTestVault.afterBytesReadActions.find(
        (bytesReadAction) => bytesReadAction.readFileName === readFileName && bytesReadAction.readNumberToActAfter === readNumber,
      )
      if (afterBytesReadAction !== undefined) await afterBytesReadAction.afterReadAction()
      return readFileBytes
    },
    writeDesktopFileText: (desktopFilePath, desktopFileText) => writeWhole(desktopFilePath, textEncoder.encode(desktopFileText)),
    writeDesktopFileBytes: writeWhole,
    makeDesktopFolder: async (desktopFolderPath) => {
      desktopTestDisk.folderPaths.add(desktopFolderPath)
    },
    renameDesktopEntry: async (fromDesktopEntryPath, toDesktopEntryPath) => {
      if (!isTestDiskEntryThere(desktopTestDisk, fromDesktopEntryPath)) failAs(`Not found: ${fromDesktopEntryPath}`, 'not-found')
      if (isTestDiskEntryThere(desktopTestDisk, toDesktopEntryPath)) failAs('The target is taken.', 'name-taken')
      moveTestDiskEntry(desktopTestDisk, fromDesktopEntryPath, toDesktopEntryPath)
    },
    // A whole copy that never replaces a file already there, as the native side's flushed copy; it keeps the time.
    copyDesktopEntry: async (fromDesktopEntryPath, toDesktopEntryPath) => {
      if (isTestDiskEntryThere(desktopTestDisk, toDesktopEntryPath)) failAs('The target is taken.', 'name-taken')
      const copiedFile = desktopTestDisk.filesByPath.get(fromDesktopEntryPath) ?? failAs(`Not found: ${fromDesktopEntryPath}`, 'not-found')
      desktopTestDisk.filesByPath.set(toDesktopEntryPath, { fileBytes: copiedFile.fileBytes.slice(), fileChangedAt: copiedFile.fileChangedAt })
      const copiedFileName = readTestDiskEntryName(fromDesktopEntryPath)
      const afterCopyAction = desktopLeftoverTestVault.afterCopyActionsByFileName.get(copiedFileName)
      if (afterCopyAction === undefined) return
      desktopLeftoverTestVault.afterCopyActionsByFileName.delete(copiedFileName)
      await afterCopyAction()
    },
    removeDesktopEntry: () => Promise.reject(new Error('These tests delete nothing.')),
    joinDesktopPath: (desktopFolderPath, ...desktopPathNames) => joinTestDiskPath(desktopFolderPath, ...desktopPathNames),
  }
}

// A saving file's name for a file, as the desktop names it.
function nameSavingFileFor(vaultFileName: string, uniqueDigits: string): string {
  return `.${computePapelizDesktopSavingFileNameHash(vaultFileName).toString(16).padStart(8, '0')}-${uniqueDigits}.papeliz-saving`
}

// The finder's reading of newer typing, with the file and the saving file as they are on the disk now.
function readNewerLeftoverReading(
  desktopTestDisk: DesktopTestDisk,
  desktopVaultFolderPath: string,
  vaultFileRelativePath = 'Seeds.md',
  leftoverSavingFileName = seedsLeftoverFileName,
): PapelizDesktopNewerLeftoverSavingFile {
  const leftoverSavingFilePath = joinTestDiskPath(desktopVaultFolderPath, leftoverSavingFileName)
  const vaultFile = desktopTestDisk.filesByPath.get(joinTestDiskPath(desktopVaultFolderPath, ...vaultFileRelativePath.split('/')))
  return {
    leftoverSavingFilePath,
    vaultFileRelativePath,
    leftoverSavedAt: desktopTestDisk.filesByPath.get(leftoverSavingFilePath)!.fileChangedAt,
    vaultFileModifiedAt: vaultFile?.fileChangedAt ?? 0,
    vaultFileByteCount: vaultFile?.fileBytes.length ?? 0,
    everyLeftoverSavingFilePath: [leftoverSavingFilePath],
  }
}

// What the native finder answers for Seeds.md's saving file: newer typing while Seeds.md is there, matching no
// file once it isn't (renamed since, say), nothing once the saving file is gone.
function readSeedsFinderAnswer(desktopTestDisk: DesktopTestDisk, desktopVaultFolderPath: string): PapelizDesktopVaultLeftoverSavingFiles {
  const leftoverSavingFilePath = joinTestDiskPath(desktopVaultFolderPath, seedsLeftoverFileName)
  if (!desktopTestDisk.filesByPath.has(leftoverSavingFilePath)) return { newerLeftoverSavingFiles: [], otherLeftoverSavingFiles: [] }
  if (!desktopTestDisk.filesByPath.has(joinTestDiskPath(desktopVaultFolderPath, 'Seeds.md'))) {
    return {
      newerLeftoverSavingFiles: [],
      otherLeftoverSavingFiles: [{ leftoverSavingFilePath, vaultFileRelativePath: null, leftoverSavingFileKind: 'matches-no-file', matchedVaultFileCount: 0 }],
    }
  }
  return { newerLeftoverSavingFiles: [readNewerLeftoverReading(desktopTestDisk, desktopVaultFolderPath)], otherLeftoverSavingFiles: [] }
}

let desktopLeftoverTestVaultCount = 0

// A desktop folder vault with Seeds.md (changed 10 minutes ago), Ideas.md, and a saving file a stop left beside
// Seeds.md a minute ago, holding newer typing; opened in the workspace, which finds the saving file.
async function openDesktopVaultWithLeftover(
  testVaultOptions: {
    leftoverBytes?: Uint8Array
    prepareVaultFolder?: (desktopTestDisk: DesktopTestDisk, desktopVaultFolderPath: string) => void
    nativeFinderAnswer?: (desktopTestDisk: DesktopTestDisk, desktopVaultFolderPath: string) => PapelizDesktopVaultLeftoverSavingFiles
  } = {},
): Promise<DesktopLeftoverTestVault> {
  desktopLeftoverTestVaultCount += 1
  const desktopTestDisk: DesktopTestDisk = { filesByPath: new Map(), folderPaths: new Set() }
  const desktopVaultFolderPath = `/desktop-test-disk/leftover-garden-${desktopLeftoverTestVaultCount}`
  desktopTestDisk.folderPaths.add(desktopVaultFolderPath)
  writeTestDiskFile(desktopTestDisk, joinTestDiskPath(desktopVaultFolderPath, 'Seeds.md'), seedsNoteText, Date.now() - 10 * minuteMilliseconds)
  writeTestDiskFile(desktopTestDisk, joinTestDiskPath(desktopVaultFolderPath, 'Ideas.md'), ideasNoteText, Date.now() - 10 * minuteMilliseconds)
  writeTestDiskFile(desktopTestDisk, joinTestDiskPath(desktopVaultFolderPath, seedsLeftoverFileName), testVaultOptions.leftoverBytes ?? seedsNewerTypingText, Date.now() - minuteMilliseconds)
  testVaultOptions.prepareVaultFolder?.(desktopTestDisk, desktopVaultFolderPath)
  const desktopLeftoverTestVaultWithoutAdapter: Omit<DesktopLeftoverTestVault, 'desktopVaultAdapter'> = {
    desktopTestDisk,
    desktopVaultFolderPath,
    papelizVaultId: `leftover-garden-${desktopLeftoverTestVaultCount}`,
    vaultDisplayName: `Garden ${desktopLeftoverTestVaultCount}`,
    wholeFileWrites: [],
    deviceLogLines: [],
    nativeFinderCalls: [],
    failingWriteFileNames: new Set(),
    writeGatesByWords: new Map(),
    wordsOfWritesWaitingAtGate: new Set(),
    afterWriteActionsByWords: new Map(),
    afterCopyActionsByFileName: new Map(),
    afterBytesReadActions: [],
    bytesReadCountsByFileName: new Map(),
  }
  const desktopFileSystem = createDesktopLeftoverTestFileSystem(desktopLeftoverTestVaultWithoutAdapter)
  const desktopLeftoverTestVault: DesktopLeftoverTestVault = {
    ...desktopLeftoverTestVaultWithoutAdapter,
    desktopVaultAdapter: createPapelizDesktopFolderVaultAdapter(desktopVaultFolderPath, desktopFileSystem),
  }
  desktopTestPlatformHolder.desktopTestPlatform = {
    desktopFileSystem,
    appendDesktopDeviceLogLine: async (deviceLogKind: string, deviceLogWords: string) => {
      desktopLeftoverTestVault.deviceLogLines.push(`${deviceLogKind} ${deviceLogWords}`)
    },
    findDesktopVaultLeftoverSavingFiles: async (finderVaultFolderPath: string) => {
      desktopLeftoverTestVault.nativeFinderCalls.push(finderVaultFolderPath)
      return (testVaultOptions.nativeFinderAnswer ?? readSeedsFinderAnswer)(desktopTestDisk, finderVaultFolderPath)
    },
  } as unknown as PapelizDesktopPlatform
  await usePapelizWorkspaceStore.getState().openVaultInWorkspace(
    { papelizVaultId: desktopLeftoverTestVault.papelizVaultId, papelizVaultDisplayName: desktopLeftoverTestVault.vaultDisplayName, papelizVaultAdapter: desktopLeftoverTestVault.desktopVaultAdapter },
    { firstVaultNoteRelativePathToOpen: null, firstNoteViewMode: 'md-code', expandAllTopLevelFolders: false },
  )
  await vi.waitFor(() => expect(desktopLeftoverTestVault.nativeFinderCalls).toEqual([desktopVaultFolderPath]))
  return desktopLeftoverTestVault
}

// The vault opens again on a new adapter of the same folder, as after a restart, and the finder looks afresh.
async function openDesktopVaultAgain(desktopLeftoverTestVault: DesktopLeftoverTestVault): Promise<PapelizVaultAdapter> {
  const nativeFinderCallCount = desktopLeftoverTestVault.nativeFinderCalls.length
  const desktopVaultAdapterAfterRestart = createPapelizDesktopFolderVaultAdapter(desktopLeftoverTestVault.desktopVaultFolderPath, desktopTestPlatformHolder.desktopTestPlatform!.desktopFileSystem)
  await usePapelizWorkspaceStore.getState().openVaultInWorkspace(
    { papelizVaultId: desktopLeftoverTestVault.papelizVaultId, papelizVaultDisplayName: desktopLeftoverTestVault.vaultDisplayName, papelizVaultAdapter: desktopVaultAdapterAfterRestart },
    { firstVaultNoteRelativePathToOpen: null, firstNoteViewMode: 'md-code', expandAllTopLevelFolders: false },
  )
  await vi.waitFor(() => expect(desktopLeftoverTestVault.nativeFinderCalls).toHaveLength(nativeFinderCallCount + 1))
  return desktopVaultAdapterAfterRestart
}

function readNoteCheckKind(desktopLeftoverTestVault: DesktopLeftoverTestVault, vaultFileRelativePath: string) {
  return findPapelizNoteCheck(usePapelizNoteChecksStore.getState(), desktopLeftoverTestVault.papelizVaultId, vaultFileRelativePath)?.noteCheckKind ?? null
}

// The card's red row: the failed choice's title, a colon, and the reason.
function readNoteCheckFailureWords(desktopLeftoverTestVault: DesktopLeftoverTestVault, vaultFileRelativePath: string) {
  const noteCheckChoiceFailure = usePapelizNoteChecksStore.getState().noteCheckChoiceFailuresByNoteCheckKey[`${desktopLeftoverTestVault.papelizVaultId}\n${vaultFileRelativePath}`]
  if (noteCheckChoiceFailure === undefined) return null
  return `${papelizNoteCheckChoiceFailureTitles[noteCheckChoiceFailure.failedNoteCheckChoiceName]}: ${noteCheckChoiceFailure.noteCheckFailureReason}`
}

function readVaultBytes(desktopLeftoverTestVault: DesktopLeftoverTestVault, ...vaultPathNames: string[]): Uint8Array | null {
  return desktopLeftoverTestVault.desktopTestDisk.filesByPath.get(joinTestDiskPath(desktopLeftoverTestVault.desktopVaultFolderPath, ...vaultPathNames))?.fileBytes ?? null
}

function readVaultText(desktopLeftoverTestVault: DesktopLeftoverTestVault, ...vaultPathNames: string[]): string | null {
  const vaultFileBytes = readVaultBytes(desktopLeftoverTestVault, ...vaultPathNames)
  return vaultFileBytes === null ? null : textDecoder.decode(vaultFileBytes)
}

function writeVaultFile(desktopLeftoverTestVault: DesktopLeftoverTestVault, vaultFileName: string, vaultFileContent: string | Uint8Array, vaultFileChangedAt = Date.now()): void {
  writeTestDiskFile(desktopLeftoverTestVault.desktopTestDisk, joinTestDiskPath(desktopLeftoverTestVault.desktopVaultFolderPath, vaultFileName), vaultFileContent, vaultFileChangedAt)
}

function listVaultTrashNames(desktopLeftoverTestVault: DesktopLeftoverTestVault): string[] {
  return listTestDiskFolder(desktopLeftoverTestVault.desktopTestDisk, joinTestDiskPath(desktopLeftoverTestVault.desktopVaultFolderPath, '.trash'))
    .map(({ entryName }) => entryName)
    .sort()
}

function listSavingFilesLeftInVaultFolder(desktopLeftoverTestVault: DesktopLeftoverTestVault): string[] {
  return listTestDiskFolder(desktopLeftoverTestVault.desktopTestDisk, desktopLeftoverTestVault.desktopVaultFolderPath)
    .map(({ entryName }) => entryName)
    .filter((vaultEntryName) => vaultEntryName.endsWith('.papeliz-saving'))
    .sort()
}

function readLoadedSeedsNote() {
  return usePapelizWorkspaceStore.getState().loadedVaultNotesByRelativePath['Seeds.md']
}

function typeIntoSeeds(typedText: string) {
  usePapelizWorkspaceStore.getState().updateVaultNoteDraftText(readLoadedSeedsNote()!.loadedNoteSessionId, typedText)
}

// Every judging of a note's newer typing that started has finished.
async function settleNoteCheckJudges() {
  await new Promise((resolveSoon) => setTimeout(resolveSoon, 20))
  await settlePapelizNoteChecksJudgesForTests()
}

function expectNothingChangedForSeeds(desktopLeftoverTestVault: DesktopLeftoverTestVault) {
  expect(readVaultText(desktopLeftoverTestVault, seedsLeftoverFileName)).toBe(seedsNewerTypingText)
  expect(readVaultText(desktopLeftoverTestVault, '.trash', 'Seeds.md')).toBeNull()
  expect(readNoteCheckKind(desktopLeftoverTestVault, 'Seeds.md')).toBe('newer-changes')
}

// The check ended without the note being touched: the saving file is in the trash under the note's name, with a
// line in the device log that says why.
async function expectSeedsCheckEndedWithSavingFileInTrash(desktopLeftoverTestVault: DesktopLeftoverTestVault, endingWords: RegExp) {
  await vi.waitFor(() => expect(readNoteCheckKind(desktopLeftoverTestVault, 'Seeds.md')).toBeNull())
  await vi.waitFor(() => expect(readVaultText(desktopLeftoverTestVault, '.trash', 'Seeds.md')).toBe(seedsNewerTypingText))
  expect(readVaultText(desktopLeftoverTestVault, '.trash', 'Seeds 2.md')).toBeNull()
  expect(listSavingFilesLeftInVaultFolder(desktopLeftoverTestVault)).toEqual([])
  expect(readNoteCheckFailureWords(desktopLeftoverTestVault, 'Seeds.md')).toBeNull()
  await vi.waitFor(() => expect(desktopLeftoverTestVault.deviceLogLines).toHaveLength(1))
  expect(desktopLeftoverTestVault.deviceLogLines[0]).toMatch(/^leftover-save-moved-to-trash Vault “Garden \d+”, Seeds\.md: /)
  expect(desktopLeftoverTestVault.deviceLogLines[0]).toMatch(endingWords)
  expect(desktopLeftoverTestVault.deviceLogLines[0]).toMatch(/, so it went to the vault's trash as “Seeds\.md”\.$/)
}

beforeEach(() => {
  usePapelizNoteChecksStore.setState(papelizNoteChecksFirstState, true)
})

afterEach(async () => {
  await usePapelizWorkspaceStore.getState().closeVaultInWorkspace()
})

describe('newer typing a stopped save kept, in a desktop folder vault in the workspace', () => {
  it('asks about it when the vault opens, with the count', async () => {
    const desktopLeftoverTestVault = await openDesktopVaultWithLeftover()
    await vi.waitFor(() => expect(readNoteCheckKind(desktopLeftoverTestVault, 'Seeds.md')).toBe('newer-changes'))
    expect(listPapelizNotesWaitingForChoice(usePapelizNoteChecksStore.getState(), desktopLeftoverTestVault.papelizVaultId)).toEqual(['Seeds.md'])
  })

  it('Use Newer Changes keeps the note in the trash under its own name, then the note holds the saving file’s bytes', async () => {
    const desktopLeftoverTestVault = await openDesktopVaultWithLeftover()
    await vi.waitFor(() => expect(readNoteCheckKind(desktopLeftoverTestVault, 'Seeds.md')).toBe('newer-changes'))
    const leftoverBytes = readVaultBytes(desktopLeftoverTestVault, seedsLeftoverFileName)
    await applyPapelizNewerChanges(desktopLeftoverTestVault.papelizVaultId, 'Seeds.md')
    expect(readVaultBytes(desktopLeftoverTestVault, 'Seeds.md')).toEqual(leftoverBytes)
    expect(desktopLeftoverTestVault.wholeFileWrites.map(({ desktopFilePath }) => readTestDiskEntryName(desktopFilePath))).toEqual(['Seeds.md'])
    expect(readVaultText(desktopLeftoverTestVault, '.trash', 'Seeds.md')).toBe(seedsNoteText)
    expect(readVaultText(desktopLeftoverTestVault, '.trash', 'Seeds 2.md')).toBe(seedsNewerTypingText)
    expect(readVaultText(desktopLeftoverTestVault, seedsLeftoverFileName)).toBeNull()
    expect(readNoteCheckKind(desktopLeftoverTestVault, 'Seeds.md')).toBeNull()
    await vi.waitFor(() => expect(desktopLeftoverTestVault.deviceLogLines).toHaveLength(1))
    expect(desktopLeftoverTestVault.deviceLogLines[0]).toMatch(
      /^leftover-save-used Vault “Garden \d+”, Seeds\.md: the newer typing a stopped save kept was used; the note as it was went to the vault's trash as “Seeds\.md”, and its saving file as “Seeds 2\.md”\.$/,
    )
  })

  it('Keep This One leaves the note as it is and sends the saving file to the trash under a free name', async () => {
    const desktopLeftoverTestVault = await openDesktopVaultWithLeftover()
    writeVaultFile(desktopLeftoverTestVault, '.trash/Seeds.md', 'an older Seeds, deleted\n')
    await vi.waitFor(() => expect(readNoteCheckKind(desktopLeftoverTestVault, 'Seeds.md')).toBe('newer-changes'))
    await setAsidePapelizNewerChanges(desktopLeftoverTestVault.papelizVaultId, 'Seeds.md')
    expect(desktopLeftoverTestVault.wholeFileWrites).toEqual([])
    expect(readVaultText(desktopLeftoverTestVault, 'Seeds.md')).toBe(seedsNoteText)
    expect(readVaultText(desktopLeftoverTestVault, '.trash', 'Seeds 2.md')).toBe(seedsNewerTypingText)
    expect(readNoteCheckKind(desktopLeftoverTestVault, 'Seeds.md')).toBeNull()
  })

  it('saves typing still waiting for its autosave first, keeps it in the trash, and the editor then shows the newer typing', async () => {
    const desktopLeftoverTestVault = await openDesktopVaultWithLeftover()
    await vi.waitFor(() => expect(readNoteCheckKind(desktopLeftoverTestVault, 'Seeds.md')).toBe('newer-changes'))
    await usePapelizWorkspaceStore.getState().openVaultNote('Seeds.md')
    typeIntoSeeds(`${seedsNoteText}- Typed just now\n`)
    await applyPapelizNewerChanges(desktopLeftoverTestVault.papelizVaultId, 'Seeds.md')
    expect(readVaultText(desktopLeftoverTestVault, '.trash', 'Seeds.md')).toBe(`${seedsNoteText}- Typed just now\n`)
    expect(readVaultText(desktopLeftoverTestVault, 'Seeds.md')).toBe(seedsNewerTypingText)
    expect(readLoadedSeedsNote()).toMatchObject({ draftVaultNoteText: seedsNewerTypingText, savedVaultNoteText: seedsNewerTypingText, noteSaveState: 'saved' })
  })

  it('waits for a save already running, and keeps what it saved in the trash', async () => {
    const desktopLeftoverTestVault = await openDesktopVaultWithLeftover()
    await vi.waitFor(() => expect(readNoteCheckKind(desktopLeftoverTestVault, 'Seeds.md')).toBe('newer-changes'))
    await usePapelizWorkspaceStore.getState().openVaultNote('Seeds.md')
    let openSlowSaveGate = () => undefined as void
    desktopLeftoverTestVault.writeGatesByWords.set('- Saved slowly', new Promise<void>((resolveWriteGate) => (openSlowSaveGate = resolveWriteGate)))
    typeIntoSeeds(`${seedsNoteText}- Saved slowly\n`)
    const runningSave = usePapelizWorkspaceStore.getState().saveVaultNoteNow('Seeds.md')
    await vi.waitFor(() => expect(desktopLeftoverTestVault.wordsOfWritesWaitingAtGate.has('- Saved slowly')).toBe(true))
    const newerChangesChoice = applyPapelizNewerChanges(desktopLeftoverTestVault.papelizVaultId, 'Seeds.md')
    await new Promise((resolveSoon) => setTimeout(resolveSoon, 30))
    openSlowSaveGate()
    await Promise.all([runningSave, newerChangesChoice])
    expect(readVaultText(desktopLeftoverTestVault, '.trash', 'Seeds.md')).toBe(`${seedsNoteText}- Saved slowly\n`)
    expect(readVaultText(desktopLeftoverTestVault, 'Seeds.md')).toBe(seedsNewerTypingText)
  })

  it('changes nothing while the note’s own typing can’t be saved, and says so', async () => {
    const desktopLeftoverTestVault = await openDesktopVaultWithLeftover()
    await vi.waitFor(() => expect(readNoteCheckKind(desktopLeftoverTestVault, 'Seeds.md')).toBe('newer-changes'))
    await usePapelizWorkspaceStore.getState().openVaultNote('Seeds.md')
    desktopLeftoverTestVault.failingWriteFileNames.add('Seeds.md')
    typeIntoSeeds(`${seedsNoteText}- Typing another program won’t let save\n`)
    await applyPapelizNewerChanges(desktopLeftoverTestVault.papelizVaultId, 'Seeds.md')
    expect(readLoadedSeedsNote()?.draftVaultNoteText).toBe(`${seedsNoteText}- Typing another program won’t let save\n`)
    expect(readVaultText(desktopLeftoverTestVault, 'Seeds.md')).toBe(seedsNoteText)
    expectNothingChangedForSeeds(desktopLeftoverTestVault)
    // The save failed on its own, not on a clash: its own reason, which Try Again can fix once the file is free.
    expect(readNoteCheckFailureWords(desktopLeftoverTestVault, 'Seeds.md')).toBe(
      'Couldn’t Use Newer Changes: Another program has this file open. Close it there, then try again.',
    )
    desktopLeftoverTestVault.failingWriteFileNames.delete('Seeds.md')
    await applyPapelizNewerChanges(desktopLeftoverTestVault.papelizVaultId, 'Seeds.md')
    expect(readNoteCheckKind(desktopLeftoverTestVault, 'Seeds.md')).toBeNull()
    expect(readNoteCheckFailureWords(desktopLeftoverTestVault, 'Seeds.md')).toBeNull()
  })

  // The other app's change lands whole, with its time, in one step, once the note's own judging at its opening is
  // over; nothing in between can see the file half changed.
  it('changes nothing for a note whose save met a clash with another app’s change', async () => {
    const desktopLeftoverTestVault = await openDesktopVaultWithLeftover()
    await vi.waitFor(() => expect(readNoteCheckKind(desktopLeftoverTestVault, 'Seeds.md')).toBe('newer-changes'))
    await usePapelizWorkspaceStore.getState().openVaultNote('Seeds.md')
    await settleNoteCheckJudges()
    writeVaultFile(desktopLeftoverTestVault, 'Seeds.md', '- Tomato, 20 seeds\n- Basil, 1 packet\n', Date.now() - 5 * minuteMilliseconds)
    typeIntoSeeds('- Tomato, 30 seeds\n- Basil, 1 packet\n')
    await usePapelizWorkspaceStore.getState().saveVaultNoteNow('Seeds.md')
    expect(readLoadedSeedsNote()?.noteSaveState).toBe('save-conflict')
    await applyPapelizNewerChanges(desktopLeftoverTestVault.papelizVaultId, 'Seeds.md')
    expect(readVaultText(desktopLeftoverTestVault, 'Seeds.md')).toBe('- Tomato, 20 seeds\n- Basil, 1 packet\n')
    expectNothingChangedForSeeds(desktopLeftoverTestVault)
    // Try Again can't help while the clash stands, so the reason says what to do first, in the status bar's words.
    expect(readNoteCheckFailureWords(desktopLeftoverTestVault, 'Seeds.md')).toBe(
      'Couldn’t Use Newer Changes: This note also changed elsewhere. Select Settle in the status bar, then try again.',
    )
    await applyPapelizNewerChanges(desktopLeftoverTestVault.papelizVaultId, 'Seeds.md')
    expect(readNoteCheckFailureWords(desktopLeftoverTestVault, 'Seeds.md')).toBe(
      'Couldn’t Use Newer Changes: This note also changed elsewhere. Select Settle in the status bar, then try again.',
    )

    // Typed on during the clash: the note still waits on it, so the status bar keeps Settle, as the row says.
    typeIntoSeeds('- Tomato, 30 seeds\n- Basil, 1 packet\n- Chard, 1 packet\n')
    expect(readLoadedSeedsNote()?.noteSaveState).toBe('save-conflict')
    await applyPapelizNewerChanges(desktopLeftoverTestVault.papelizVaultId, 'Seeds.md')
    expect(readLoadedSeedsNote()?.noteSaveState).toBe('save-conflict')
    expect(readNoteCheckFailureWords(desktopLeftoverTestVault, 'Seeds.md')).toBe(
      'Couldn’t Use Newer Changes: This note also changed elsewhere. Select Settle in the status bar, then try again.',
    )
    expect(readVaultText(desktopLeftoverTestVault, 'Seeds.md')).toBe('- Tomato, 20 seeds\n- Basil, 1 packet\n')
  })

  // Settling writes a text built on the other app's version, so it's no save of Papeliz's own alone: the question ends
  // at its next judging, even when the settled write lands before that judging reads the note.
  it('ends the question once a clash is settled, so Try Again never puts the newer typing over the other app’s change', async () => {
    const desktopLeftoverTestVault = await openDesktopVaultWithLeftover()
    await vi.waitFor(() => expect(readNoteCheckKind(desktopLeftoverTestVault, 'Seeds.md')).toBe('newer-changes'))
    await usePapelizWorkspaceStore.getState().openVaultNote('Seeds.md')
    await settleNoteCheckJudges()
    writeVaultFile(desktopLeftoverTestVault, 'Seeds.md', '- Tomato, 20 seeds\n- Basil, 1 packet\n', Date.now() - 5 * minuteMilliseconds)
    typeIntoSeeds('- Tomato, 30 seeds\n- Basil, 1 packet\n')
    await usePapelizWorkspaceStore.getState().saveVaultNoteNow('Seeds.md')
    expect(readLoadedSeedsNote()?.noteSaveState).toBe('save-conflict')
    await applyPapelizNewerChanges(desktopLeftoverTestVault.papelizVaultId, 'Seeds.md')

    // Settle, keeping both lines: the settled write lands on the in-memory disk at once, before any judging runs.
    await usePapelizWorkspaceStore.getState().resolveVaultNoteSaveConflict(readLoadedSeedsNote()!.loadedNoteSessionId, { 'conflict-1': 'both' })
    const settledSeedsText = readVaultText(desktopLeftoverTestVault, 'Seeds.md')
    expect(settledSeedsText).toContain('- Tomato, 20 seeds')
    expect(settledSeedsText).toContain('- Tomato, 30 seeds')
    await settleNoteCheckJudges()
    expect(readNoteCheckKind(desktopLeftoverTestVault, 'Seeds.md')).toBeNull()

    // Try Again then finds no question, and leaves the settled note as it is.
    await applyPapelizNewerChanges(desktopLeftoverTestVault.papelizVaultId, 'Seeds.md')
    expect(readVaultText(desktopLeftoverTestVault, 'Seeds.md')).toBe(settledSeedsText)
    // The trash holds only the newer typing the ended question set aside, never the settled note.
    expect(new TextDecoder().decode(readVaultBytes(desktopLeftoverTestVault, '.trash', 'Seeds.md') ?? new Uint8Array())).not.toBe(settledSeedsText)
  })

  it('says a save that failed without a reason of its own isn’t saved yet, and names each kind of clash', async () => {
    expect(describePapelizNoteCheckVaultFailureReason(new PapelizVaultOperationError('Not Saved'))).toBe('Its changes aren’t saved yet. Press Try Again to save them first.')
    expect(describePapelizNoteCheckVaultFailureReason(new PapelizVaultOperationError('Changed Elsewhere Too'))).toBe(
      'This note also changed elsewhere. Select Settle in the status bar, then try again.',
    )
    expect(describePapelizNoteCheckVaultFailureReason(new PapelizVaultOperationError('Moved Or Deleted Elsewhere'))).toBe(
      'This note was moved or deleted elsewhere. Select Settle in the status bar, then try again.',
    )
  })

  it('refuses a locked note before anything is copied to the trash', async () => {
    const desktopLeftoverTestVault = await openDesktopVaultWithLeftover()
    await vi.waitFor(() => expect(readNoteCheckKind(desktopLeftoverTestVault, 'Seeds.md')).toBe('newer-changes'))
    usePapelizWorkspaceStore.getState().setVaultEntryEditingLocked('Seeds.md', true)
    await applyPapelizNewerChanges(desktopLeftoverTestVault.papelizVaultId, 'Seeds.md')
    expect(readVaultText(desktopLeftoverTestVault, 'Seeds.md')).toBe(seedsNoteText)
    expectNothingChangedForSeeds(desktopLeftoverTestVault)
    expect(readNoteCheckFailureWords(desktopLeftoverTestVault, 'Seeds.md')).toBe('Couldn’t Use Newer Changes: This note is locked. Unlock it, then try again.')
  })

  it('keeps the check through an autosave made while it’s up, and Use Newer Changes then still works', async () => {
    const desktopLeftoverTestVault = await openDesktopVaultWithLeftover()
    await vi.waitFor(() => expect(readNoteCheckKind(desktopLeftoverTestVault, 'Seeds.md')).toBe('newer-changes'))
    await usePapelizWorkspaceStore.getState().openVaultNote('Seeds.md')
    typeIntoSeeds(`${seedsNoteText}- Typed while the strip was up\n`)
    await vi.waitFor(() => expect(readVaultText(desktopLeftoverTestVault, 'Seeds.md')).toBe(`${seedsNoteText}- Typed while the strip was up\n`), { timeout: 3000 })
    await settleNoteCheckJudges()
    expect(readNoteCheckKind(desktopLeftoverTestVault, 'Seeds.md')).toBe('newer-changes')
    expect(readVaultText(desktopLeftoverTestVault, seedsLeftoverFileName)).toBe(seedsNewerTypingText)
    await applyPapelizNewerChanges(desktopLeftoverTestVault.papelizVaultId, 'Seeds.md')
    expect(readVaultText(desktopLeftoverTestVault, 'Seeds.md')).toBe(seedsNewerTypingText)
    expect(readVaultText(desktopLeftoverTestVault, '.trash', 'Seeds.md')).toBe(`${seedsNoteText}- Typed while the strip was up\n`)
    expect(readVaultText(desktopLeftoverTestVault, '.trash', 'Seeds 2.md')).toBe(seedsNewerTypingText)
  })

  // Another app's change taken into the person's save is no save of Papeliz's own alone.
  it('typing plus another app’s line in the same save ends the check, with the saving file in the trash and a log line', async () => {
    const desktopLeftoverTestVault = await openDesktopVaultWithLeftover()
    await vi.waitFor(() => expect(readNoteCheckKind(desktopLeftoverTestVault, 'Seeds.md')).toBe('newer-changes'))
    await usePapelizWorkspaceStore.getState().openVaultNote('Seeds.md')
    await settleNoteCheckJudges()
    typeIntoSeeds(`${seedsNoteText}- Typed at the end\n`)
    writeVaultFile(desktopLeftoverTestVault, 'Seeds.md', `- Garlic, from the other app\n${seedsNoteText}`)
    await usePapelizWorkspaceStore.getState().saveVaultNoteNow('Seeds.md')
    expect(readVaultText(desktopLeftoverTestVault, 'Seeds.md')).toBe(`- Garlic, from the other app\n${seedsNoteText}- Typed at the end\n`)
    await expectSeedsCheckEndedWithSavingFileInTrash(desktopLeftoverTestVault, /: the note changed outside Papeliz after a save that never finished was found, so /)
  })

  it('a Sync write that makes the note newer ends the check: the saving file goes to the trash, with a log line', async () => {
    const desktopLeftoverTestVault = await openDesktopVaultWithLeftover()
    await vi.waitFor(() => expect(readNoteCheckKind(desktopLeftoverTestVault, 'Seeds.md')).toBe('newer-changes'))
    await createPapelizSyncLocalVaultFiles(desktopLeftoverTestVault.desktopVaultAdapter).writeVaultFileBytes('Seeds.md', textEncoder.encode('- From the phone\n'))
    await expectSeedsCheckEndedWithSavingFileInTrash(desktopLeftoverTestVault, /: Sync wrote the note after a save that never finished was found, so /)
    expect(readVaultText(desktopLeftoverTestVault, 'Seeds.md')).toBe('- From the phone\n')
  })

  it('another app’s change found at the press ends the check, writing nothing: the saving file goes to the trash, with a log line', async () => {
    const desktopLeftoverTestVault = await openDesktopVaultWithLeftover()
    await vi.waitFor(() => expect(readNoteCheckKind(desktopLeftoverTestVault, 'Seeds.md')).toBe('newer-changes'))
    writeVaultFile(desktopLeftoverTestVault, 'Seeds.md', '- Synced from the phone\n')
    await applyPapelizNewerChanges(desktopLeftoverTestVault.papelizVaultId, 'Seeds.md')
    expect(readVaultText(desktopLeftoverTestVault, 'Seeds.md')).toBe('- Synced from the phone\n')
    await expectSeedsCheckEndedWithSavingFileInTrash(desktopLeftoverTestVault, /: the note changed outside Papeliz after a save that never finished was found, so /)
  })

  it('a different file put at the note’s path with an old time ends the check instead of being replaced', async () => {
    const desktopLeftoverTestVault = await openDesktopVaultWithLeftover()
    await vi.waitFor(() => expect(readNoteCheckKind(desktopLeftoverTestVault, 'Seeds.md')).toBe('newer-changes'))
    writeVaultFile(desktopLeftoverTestVault, 'Seeds.md', '- A list copied in from a backup\n', Date.now() - 20 * minuteMilliseconds)
    await applyPapelizNewerChanges(desktopLeftoverTestVault.papelizVaultId, 'Seeds.md')
    expect(readVaultText(desktopLeftoverTestVault, 'Seeds.md')).toBe('- A list copied in from a backup\n')
    await expectSeedsCheckEndedWithSavingFileInTrash(desktopLeftoverTestVault, /: the note changed outside Papeliz after a save that never finished was found, so /)
  })

  it('a Sync download landing right after the note’s own save stops Use Newer Changes before anything is copied or written', async () => {
    const desktopLeftoverTestVault = await openDesktopVaultWithLeftover()
    await vi.waitFor(() => expect(readNoteCheckKind(desktopLeftoverTestVault, 'Seeds.md')).toBe('newer-changes'))
    await usePapelizWorkspaceStore.getState().openVaultNote('Seeds.md')
    await settleNoteCheckJudges()
    desktopLeftoverTestVault.afterWriteActionsByWords.set('- Typed before the press', async () => {
      writeVaultFile(desktopLeftoverTestVault, 'Seeds.md', '- From the phone, landed in between\n')
    })
    typeIntoSeeds(`${seedsNoteText}- Typed before the press\n`)
    await applyPapelizNewerChanges(desktopLeftoverTestVault.papelizVaultId, 'Seeds.md')
    expect(readVaultText(desktopLeftoverTestVault, 'Seeds.md')).toBe('- From the phone, landed in between\n')
    expect(desktopLeftoverTestVault.wholeFileWrites.map(({ desktopFileText }) => desktopFileText)).toEqual([`${seedsNoteText}- Typed before the press\n`])
    await expectSeedsCheckEndedWithSavingFileInTrash(desktopLeftoverTestVault, /: the note changed outside Papeliz after a save that never finished was found, so /)
  })

  // The read after the copy is compared with the note as the judge accepted it, so an outside change at any moment from
  // the judge to the copy is caught before anything is written.
  it('an outside write while the saving file is being read ends the check, and nothing is written', async () => {
    const desktopLeftoverTestVault = await openDesktopVaultWithLeftover()
    await vi.waitFor(() => expect(readNoteCheckKind(desktopLeftoverTestVault, 'Seeds.md')).toBe('newer-changes'))
    // The saving file's first read is the judge's own comparison of bytes; its second is the read of the newer typing.
    desktopLeftoverTestVault.afterBytesReadActions.push({
      readFileName: seedsLeftoverFileName,
      readNumberToActAfter: 2,
      afterReadAction: async () => {
        writeVaultFile(desktopLeftoverTestVault, 'Seeds.md', '- From another app, while the saving file was read\n')
      },
    })
    await applyPapelizNewerChanges(desktopLeftoverTestVault.papelizVaultId, 'Seeds.md')
    expect(desktopLeftoverTestVault.bytesReadCountsByFileName.get(seedsLeftoverFileName)).toBeGreaterThanOrEqual(2)
    expect(readVaultText(desktopLeftoverTestVault, 'Seeds.md')).toBe('- From another app, while the saving file was read\n')
    expect(desktopLeftoverTestVault.wholeFileWrites).toEqual([])
    await vi.waitFor(() => expect(readNoteCheckKind(desktopLeftoverTestVault, 'Seeds.md')).toBeNull())
    await vi.waitFor(() => expect(readVaultText(desktopLeftoverTestVault, '.trash', 'Seeds 2.md')).toBe(seedsNewerTypingText))
    expect(listSavingFilesLeftInVaultFolder(desktopLeftoverTestVault)).toEqual([])
    await vi.waitFor(() => expect(desktopLeftoverTestVault.deviceLogLines).toHaveLength(1))
    expect(desktopLeftoverTestVault.deviceLogLines[0]).toMatch(
      /^leftover-save-moved-to-trash Vault “Garden \d+”, Seeds\.md: the note changed outside Papeliz after a save that never finished was found, so it went to the vault's trash as “Seeds 2\.md”\.$/,
    )
  })

  // The note is read again after the copy, right before the write.
  it('an outside write that lands during the copy to the trash is never written over', async () => {
    const desktopLeftoverTestVault = await openDesktopVaultWithLeftover()
    await vi.waitFor(() => expect(readNoteCheckKind(desktopLeftoverTestVault, 'Seeds.md')).toBe('newer-changes'))
    desktopLeftoverTestVault.afterCopyActionsByFileName.set('Seeds.md', async () => {
      writeVaultFile(desktopLeftoverTestVault, 'Seeds.md', '- From another app, during the copy\n')
    })
    await applyPapelizNewerChanges(desktopLeftoverTestVault.papelizVaultId, 'Seeds.md')
    expect(readVaultText(desktopLeftoverTestVault, 'Seeds.md')).toBe('- From another app, during the copy\n')
    expect(desktopLeftoverTestVault.wholeFileWrites).toEqual([])
    await vi.waitFor(() => expect(readNoteCheckKind(desktopLeftoverTestVault, 'Seeds.md')).toBeNull())
    // The copy made before the outside version landed stays in the trash, beside the saving file.
    await vi.waitFor(() => expect(listVaultTrashNames(desktopLeftoverTestVault)).toEqual(['Seeds 2.md', 'Seeds.md']))
    expect(readVaultText(desktopLeftoverTestVault, '.trash', 'Seeds.md')).toBe(seedsNoteText)
    expect(readVaultText(desktopLeftoverTestVault, '.trash', 'Seeds 2.md')).toBe(seedsNewerTypingText)
    expect(listSavingFilesLeftInVaultFolder(desktopLeftoverTestVault)).toEqual([])
    await vi.waitFor(() => expect(desktopLeftoverTestVault.deviceLogLines).toHaveLength(1))
    expect(desktopLeftoverTestVault.deviceLogLines[0]).toMatch(
      /^leftover-save-moved-to-trash Vault “Garden \d+”, Seeds\.md: the note changed outside Papeliz after a save that never finished was found, so it went to the vault's trash as “Seeds 2\.md”\.$/,
    )
  })

  // Sync writes share the desktop folder's exclusive queue with workspace saves, so a Sync write that starts while
  // Use Newer Changes is mid-copy waits its turn instead of racing the write.
  it('a concurrent Sync write started during the copy waits for Use Newer Changes on the shared queue and lands afterwards', async () => {
    const desktopLeftoverTestVault = await openDesktopVaultWithLeftover()
    await vi.waitFor(() => expect(readNoteCheckKind(desktopLeftoverTestVault, 'Seeds.md')).toBe('newer-changes'))
    let queuedSyncWritePromise: Promise<void> | null = null
    desktopLeftoverTestVault.afterCopyActionsByFileName.set('Seeds.md', async () => {
      queuedSyncWritePromise = createPapelizSyncLocalVaultFiles(desktopLeftoverTestVault.desktopVaultAdapter).writeVaultFileBytes(
        'Seeds.md',
        textEncoder.encode('- From the phone, queued behind the copy\n'),
      )
    })
    await applyPapelizNewerChanges(desktopLeftoverTestVault.papelizVaultId, 'Seeds.md')
    expect(queuedSyncWritePromise).not.toBeNull()
    await queuedSyncWritePromise
    expect(desktopLeftoverTestVault.wholeFileWrites.map(({ desktopFileText }) => desktopFileText)).toEqual([
      seedsNewerTypingText,
      '- From the phone, queued behind the copy\n',
    ])
    expect(readVaultText(desktopLeftoverTestVault, 'Seeds.md')).toBe('- From the phone, queued behind the copy\n')
    expect(readVaultText(desktopLeftoverTestVault, '.trash', 'Seeds.md')).toBe(seedsNoteText)
    expect(readVaultText(desktopLeftoverTestVault, '.trash', 'Seeds 2.md')).toBe(seedsNewerTypingText)
    expect(listSavingFilesLeftInVaultFolder(desktopLeftoverTestVault)).toEqual([])
  })

  it('uses the newest of two saving files, and sends both to the trash', async () => {
    const desktopLeftoverTestVault = await openDesktopVaultWithLeftover({
      prepareVaultFolder: (desktopTestDisk, desktopVaultFolderPath) =>
        writeTestDiskFile(desktopTestDisk, joinTestDiskPath(desktopVaultFolderPath, seedsOlderLeftoverFileName), `${seedsNoteText}- Carrot\n`),
      nativeFinderAnswer: (desktopTestDisk, desktopVaultFolderPath) => ({
        newerLeftoverSavingFiles: [
          {
            ...readNewerLeftoverReading(desktopTestDisk, desktopVaultFolderPath),
            everyLeftoverSavingFilePath: [joinTestDiskPath(desktopVaultFolderPath, seedsLeftoverFileName), joinTestDiskPath(desktopVaultFolderPath, seedsOlderLeftoverFileName)],
          },
        ],
        otherLeftoverSavingFiles: [],
      }),
    })
    await vi.waitFor(() => expect(readNoteCheckKind(desktopLeftoverTestVault, 'Seeds.md')).toBe('newer-changes'))
    await applyPapelizNewerChanges(desktopLeftoverTestVault.papelizVaultId, 'Seeds.md')
    expect(readVaultText(desktopLeftoverTestVault, 'Seeds.md')).toBe(seedsNewerTypingText)
    expect(readVaultText(desktopLeftoverTestVault, '.trash', 'Seeds.md')).toBe(seedsNoteText)
    expect(readVaultText(desktopLeftoverTestVault, '.trash', 'Seeds 2.md')).toBe(seedsNewerTypingText)
    expect(readVaultText(desktopLeftoverTestVault, '.trash', 'Seeds 3.md')).toBe(`${seedsNoteText}- Carrot\n`)
    expect(listSavingFilesLeftInVaultFolder(desktopLeftoverTestVault)).toEqual([])
  })

  it('clears the check quietly when its saving file is gone by the time a button is pressed', async () => {
    const desktopLeftoverTestVault = await openDesktopVaultWithLeftover()
    await vi.waitFor(() => expect(readNoteCheckKind(desktopLeftoverTestVault, 'Seeds.md')).toBe('newer-changes'))
    moveTestDiskEntry(desktopLeftoverTestVault.desktopTestDisk, joinTestDiskPath(desktopLeftoverTestVault.desktopVaultFolderPath, seedsLeftoverFileName), `/desktop-test-disk/moved-elsewhere/${seedsLeftoverFileName}`)
    await setAsidePapelizNewerChanges(desktopLeftoverTestVault.papelizVaultId, 'Seeds.md')
    expect(readNoteCheckKind(desktopLeftoverTestVault, 'Seeds.md')).toBeNull()
    expect(readNoteCheckFailureWords(desktopLeftoverTestVault, 'Seeds.md')).toBeNull()
    expect(desktopLeftoverTestVault.deviceLogLines).toEqual([])
  })

  it('doesn’t look again when the vault is only renamed', async () => {
    const desktopLeftoverTestVault = await openDesktopVaultWithLeftover()
    usePapelizWorkspaceStore.getState().setOpenVaultDisplayName(`${desktopLeftoverTestVault.vaultDisplayName} Renamed`)
    await new Promise((resolveSoon) => setTimeout(resolveSoon, 20))
    expect(desktopLeftoverTestVault.nativeFinderCalls).toHaveLength(1)
  })

  it('a rename in Papeliz takes the check along, and Use Newer Changes then works on the renamed note', async () => {
    const desktopLeftoverTestVault = await openDesktopVaultWithLeftover()
    await vi.waitFor(() => expect(readNoteCheckKind(desktopLeftoverTestVault, 'Seeds.md')).toBe('newer-changes'))
    await usePapelizWorkspaceStore.getState().renameVaultEntry('Seeds.md', 'Garden Seeds')
    expect(readNoteCheckKind(desktopLeftoverTestVault, 'Seeds.md')).toBeNull()
    expect(readNoteCheckKind(desktopLeftoverTestVault, 'Garden Seeds.md')).toBe('newer-changes')
    expect(listPapelizNotesWaitingForChoice(usePapelizNoteChecksStore.getState(), desktopLeftoverTestVault.papelizVaultId)).toEqual(['Garden Seeds.md'])
    await applyPapelizNewerChanges(desktopLeftoverTestVault.papelizVaultId, 'Garden Seeds.md')
    expect(readVaultText(desktopLeftoverTestVault, 'Garden Seeds.md')).toBe(seedsNewerTypingText)
    expect(readVaultText(desktopLeftoverTestVault, '.trash', 'Garden Seeds.md')).toBe(seedsNoteText)
  })

  // A renamed note's saving file keeps working by its own path for this run; after a restart it matches no note, so
  // it goes to the trash under a name the app lists, with its log line, and Restore brings it back.
  it('after a rename and a restart, the saving file is in the trash under a name the app lists, and Restore brings it back', async () => {
    const desktopLeftoverTestVault = await openDesktopVaultWithLeftover()
    await vi.waitFor(() => expect(readNoteCheckKind(desktopLeftoverTestVault, 'Seeds.md')).toBe('newer-changes'))
    await usePapelizWorkspaceStore.getState().renameVaultEntry('Seeds.md', 'Garden Seeds')
    expect(readNoteCheckKind(desktopLeftoverTestVault, 'Garden Seeds.md')).toBe('newer-changes')
    const desktopVaultAdapterAfterRestart = await openDesktopVaultAgain(desktopLeftoverTestVault)
    await vi.waitFor(() => expect(readVaultText(desktopLeftoverTestVault, '.trash', 'Typing From a Stopped Save.md')).toBe(seedsNewerTypingText))
    expect(listVaultTrashNames(desktopLeftoverTestVault)).toEqual(['Typing From a Stopped Save.md'])
    expect(listSavingFilesLeftInVaultFolder(desktopLeftoverTestVault)).toEqual([])
    expect(readNoteCheckKind(desktopLeftoverTestVault, 'Garden Seeds.md')).toBeNull()
    expect(readVaultText(desktopLeftoverTestVault, 'Garden Seeds.md')).toBe(seedsNoteText)
    await vi.waitFor(() => expect(desktopLeftoverTestVault.deviceLogLines).toHaveLength(1))
    expect(desktopLeftoverTestVault.deviceLogLines[0]).toBe(
      `leftover-save-moved-to-trash Vault “${desktopLeftoverTestVault.vaultDisplayName}”, ${seedsLeftoverFileName}: a save that never finished matched no file in its folder, so it went to the vault's trash as “Typing From a Stopped Save.md”.`,
    )
    // The file list shows it in the trash, and Restore brings it back.
    const listedVaultEntryPaths = (await desktopVaultAdapterAfterRestart.listVaultTreeEntries({ isEveryHiddenVaultEntryListed: true })).map(
      (vaultTreeEntry) => vaultTreeEntry.vaultEntryRelativePath,
    )
    expect(listedVaultEntryPaths).toContain('.trash/Typing From a Stopped Save.md')
    await desktopVaultAdapterAfterRestart.restoreVaultEntryFromTrash('.trash/Typing From a Stopped Save.md', 'Typing From a Stopped Save.md')
    expect(readVaultText(desktopLeftoverTestVault, 'Typing From a Stopped Save.md')).toBe(seedsNewerTypingText)
  })

  it('a rename by Sync takes the check along too', async () => {
    const desktopLeftoverTestVault = await openDesktopVaultWithLeftover()
    await vi.waitFor(() => expect(readNoteCheckKind(desktopLeftoverTestVault, 'Seeds.md')).toBe('newer-changes'))
    await createPapelizSyncLocalVaultFiles(desktopLeftoverTestVault.desktopVaultAdapter).renameVaultFile('Seeds.md', 'Seeds from the phone.md')
    expect(readNoteCheckKind(desktopLeftoverTestVault, 'Seeds.md')).toBeNull()
    expect(readNoteCheckKind(desktopLeftoverTestVault, 'Seeds from the phone.md')).toBe('newer-changes')
  })

  it('a delete clears the check, and a new note made at the old path has none', async () => {
    const desktopLeftoverTestVault = await openDesktopVaultWithLeftover()
    await vi.waitFor(() => expect(readNoteCheckKind(desktopLeftoverTestVault, 'Seeds.md')).toBe('newer-changes'))
    await usePapelizWorkspaceStore.getState().moveVaultEntryToTrash('Seeds.md')
    expect(readNoteCheckKind(desktopLeftoverTestVault, 'Seeds.md')).toBeNull()
    await usePapelizWorkspaceStore.getState().createVaultNoteFromAssistant('Seeds.md', '- A different list\n')
    expect(readNoteCheckKind(desktopLeftoverTestVault, 'Seeds.md')).toBeNull()
    expect(listPapelizNotesWaitingForChoice(usePapelizNoteChecksStore.getState(), desktopLeftoverTestVault.papelizVaultId)).toEqual([])
  })

  it('a note at the check’s path whose name isn’t the one the saving file was for is left alone; the saving file goes to the trash under that note’s name', async () => {
    const desktopLeftoverTestVault = await openDesktopVaultWithLeftover({
      nativeFinderAnswer: (desktopTestDisk, desktopVaultFolderPath) => ({
        newerLeftoverSavingFiles: [readNewerLeftoverReading(desktopTestDisk, desktopVaultFolderPath, 'Ideas.md')],
        otherLeftoverSavingFiles: [],
      }),
    })
    await vi.waitFor(() => expect(readNoteCheckKind(desktopLeftoverTestVault, 'Ideas.md')).toBe('newer-changes'))
    await applyPapelizNewerChanges(desktopLeftoverTestVault.papelizVaultId, 'Ideas.md')
    expect(readVaultText(desktopLeftoverTestVault, 'Ideas.md')).toBe(ideasNoteText)
    expect(readNoteCheckKind(desktopLeftoverTestVault, 'Ideas.md')).toBeNull()
    expect(listVaultTrashNames(desktopLeftoverTestVault)).toEqual(['Ideas.md'])
    expect(readVaultText(desktopLeftoverTestVault, '.trash', 'Ideas.md')).toBe(seedsNewerTypingText)
    expect(listSavingFilesLeftInVaultFolder(desktopLeftoverTestVault)).toEqual([])
    await vi.waitFor(() => expect(desktopLeftoverTestVault.deviceLogLines).toHaveLength(1))
    expect(desktopLeftoverTestVault.deviceLogLines[0]).toMatch(
      /^leftover-save-moved-to-trash Vault “Garden \d+”, Ideas\.md: the note at its path isn’t the one a save that never finished was for, so it went to the vault's trash as “Ideas\.md”\.$/,
    )
  })

  it('opening the vault again on another adapter clears its checks', async () => {
    const desktopLeftoverTestVault = await openDesktopVaultWithLeftover()
    await vi.waitFor(() => expect(readNoteCheckKind(desktopLeftoverTestVault, 'Seeds.md')).toBe('newer-changes'))
    // An End-to-end vault's adapter wraps the folder's, so it has no folder of its own to look in.
    await usePapelizWorkspaceStore.getState().openVaultInWorkspace(
      { papelizVaultId: desktopLeftoverTestVault.papelizVaultId, papelizVaultDisplayName: desktopLeftoverTestVault.vaultDisplayName, papelizVaultAdapter: { ...desktopLeftoverTestVault.desktopVaultAdapter } },
      { firstVaultNoteRelativePathToOpen: null, firstNoteViewMode: 'md-code', expandAllTopLevelFolders: false },
    )
    await vi.waitFor(() => expect(readNoteCheckKind(desktopLeftoverTestVault, 'Seeds.md')).toBeNull())
  })

  it('shows none when the vault opens again and the native finder can’t look', async () => {
    let isNativeFinderRefusing = false
    const desktopLeftoverTestVault = await openDesktopVaultWithLeftover({
      nativeFinderAnswer: (desktopTestDisk, desktopVaultFolderPath) => {
        if (isNativeFinderRefusing) throw new Error('The folder can’t be read.')
        return readSeedsFinderAnswer(desktopTestDisk, desktopVaultFolderPath)
      },
    })
    await vi.waitFor(() => expect(readNoteCheckKind(desktopLeftoverTestVault, 'Seeds.md')).toBe('newer-changes'))
    isNativeFinderRefusing = true
    await openDesktopVaultAgain(desktopLeftoverTestVault)
    await vi.waitFor(() => expect(listPapelizNotesWaitingForChoice(usePapelizNoteChecksStore.getState(), desktopLeftoverTestVault.papelizVaultId)).toEqual([]))
  })

  // A saving file whose note can't be read when the vault opens stays where it is, to be judged again at the next
  // opening.
  it('leaves a saving file whose note can’t be read at opening where it is, and offers it at the next opening', async () => {
    let isSeedsUnreadable = true
    const desktopLeftoverTestVault = await openDesktopVaultWithLeftover({
      nativeFinderAnswer: (desktopTestDisk, desktopVaultFolderPath) =>
        isSeedsUnreadable
          ? {
              newerLeftoverSavingFiles: [],
              otherLeftoverSavingFiles: [
                { leftoverSavingFilePath: joinTestDiskPath(desktopVaultFolderPath, seedsLeftoverFileName), vaultFileRelativePath: 'Seeds.md', leftoverSavingFileKind: 'unreadable', matchedVaultFileCount: 1 },
              ],
            }
          : readSeedsFinderAnswer(desktopTestDisk, desktopVaultFolderPath),
    })
    await vi.waitFor(() => expect(desktopLeftoverTestVault.deviceLogLines).toHaveLength(1))
    expect(desktopLeftoverTestVault.deviceLogLines[0]).toBe(
      `leftover-save-left-in-place Vault “${desktopLeftoverTestVault.vaultDisplayName}”, Seeds.md: a save that never finished couldn’t be read with its note, so it stays where it is until the vault opens again.`,
    )
    expect(listSavingFilesLeftInVaultFolder(desktopLeftoverTestVault)).toEqual([seedsLeftoverFileName])
    expect(listVaultTrashNames(desktopLeftoverTestVault)).toEqual([])
    expect(readNoteCheckKind(desktopLeftoverTestVault, 'Seeds.md')).toBeNull()
    isSeedsUnreadable = false
    await openDesktopVaultAgain(desktopLeftoverTestVault)
    await vi.waitFor(() => expect(readNoteCheckKind(desktopLeftoverTestVault, 'Seeds.md')).toBe('newer-changes'))
  })

  it('a saving file whose bytes aren’t text goes to the trash at the press, with a log line, and the note stays', async () => {
    const notTextBytes = Uint8Array.from([0x2d, 0x20, 0xff, 0xfe, 0x41, 0x0a])
    const desktopLeftoverTestVault = await openDesktopVaultWithLeftover({ leftoverBytes: notTextBytes })
    await vi.waitFor(() => expect(readNoteCheckKind(desktopLeftoverTestVault, 'Seeds.md')).toBe('newer-changes'))
    await applyPapelizNewerChanges(desktopLeftoverTestVault.papelizVaultId, 'Seeds.md')
    expect(readVaultText(desktopLeftoverTestVault, 'Seeds.md')).toBe(seedsNoteText)
    expect(readNoteCheckKind(desktopLeftoverTestVault, 'Seeds.md')).toBeNull()
    expect(readVaultBytes(desktopLeftoverTestVault, '.trash', 'Seeds.md')).toEqual(notTextBytes)
    expect(listSavingFilesLeftInVaultFolder(desktopLeftoverTestVault)).toEqual([])
    await vi.waitFor(() => expect(desktopLeftoverTestVault.deviceLogLines).toHaveLength(1))
    expect(desktopLeftoverTestVault.deviceLogLines[0]).toBe(
      `leftover-save-moved-to-trash Vault “${desktopLeftoverTestVault.vaultDisplayName}”, Seeds.md: a save that never finished held bytes that aren't text, so it went to the vault's trash as “Seeds.md”.`,
    )
  })

  // The rule: every saving file found when the vault opens is offered on its note, goes to the vault's trash under a
  // name the app lists, or (when it can't be read now) stays where it is until the next opening.
  it('every saving file not offered goes to the trash when the vault opens, each under a name the app lists and with a log line', async () => {
    const otherSavingFileNames = {
      sameAsItsFile: nameSavingFileFor('Ideas.md', '000000000011'),
      olderThanItsFile: nameSavingFileFor('Plan.md', '000000000012'),
      holdsNoTyping: nameSavingFileFor('Week 48.md', '000000000013'),
      notText: nameSavingFileFor('Notes.md', '000000000014'),
      matchesNoFile: nameSavingFileFor('Gone.md', '000000000015'),
      matchesSeveralFiles: nameSavingFileFor('liquid', '000000000016'),
      matchesNoFileNotText: nameSavingFileFor('Gone.png', '000000000017'),
      notAListedNote: nameSavingFileFor('bench.png', '000000000018'),
      unreadable: nameSavingFileFor('Locked.md', '000000000019'),
    }
    const savingFileBytesByName = new Map<string, Uint8Array>([
      [otherSavingFileNames.sameAsItsFile, textEncoder.encode(ideasNoteText)],
      [otherSavingFileNames.olderThanItsFile, textEncoder.encode('## Winter\n')],
      [otherSavingFileNames.holdsNoTyping, new Uint8Array(64)],
      [otherSavingFileNames.notText, Uint8Array.from([0x2d, 0x20, 0xff, 0xfe, 0x0a])],
      [otherSavingFileNames.matchesNoFile, textEncoder.encode('- Gone\n')],
      [otherSavingFileNames.matchesSeveralFiles, textEncoder.encode('two, typed on\n')],
      [otherSavingFileNames.matchesNoFileNotText, Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0xff])],
      [otherSavingFileNames.notAListedNote, textEncoder.encode('<svg/>\n')],
      [otherSavingFileNames.unreadable, textEncoder.encode('- Locked\n')],
    ])
    const desktopLeftoverTestVault = await openDesktopVaultWithLeftover({
      prepareVaultFolder: (desktopTestDisk, desktopVaultFolderPath) => {
        for (const [savingFileName, savingFileBytes] of savingFileBytesByName) writeTestDiskFile(desktopTestDisk, joinTestDiskPath(desktopVaultFolderPath, savingFileName), savingFileBytes)
      },
      nativeFinderAnswer: (desktopTestDisk, desktopVaultFolderPath) => {
        const otherAt = (
          savingFileName: string,
          vaultFileRelativePath: string | null,
          leftoverSavingFileKind: PapelizDesktopOtherLeftoverSavingFile['leftoverSavingFileKind'],
          matchedVaultFileCount: number,
        ): PapelizDesktopOtherLeftoverSavingFile => ({ leftoverSavingFilePath: joinTestDiskPath(desktopVaultFolderPath, savingFileName), vaultFileRelativePath, leftoverSavingFileKind, matchedVaultFileCount })
        return {
          newerLeftoverSavingFiles: [
            readNewerLeftoverReading(desktopTestDisk, desktopVaultFolderPath),
            readNewerLeftoverReading(desktopTestDisk, desktopVaultFolderPath, 'bench.png', otherSavingFileNames.notAListedNote),
          ],
          otherLeftoverSavingFiles: [
            otherAt(otherSavingFileNames.sameAsItsFile, 'Ideas.md', 'same-as-its-file', 1),
            otherAt(otherSavingFileNames.olderThanItsFile, 'Plan.md', 'older-than-its-file', 1),
            otherAt(otherSavingFileNames.holdsNoTyping, 'Week 48.md', 'holds-no-typing', 1),
            otherAt(otherSavingFileNames.notText, 'Notes.md', 'not-text', 1),
            otherAt(otherSavingFileNames.matchesNoFile, null, 'matches-no-file', 0),
            otherAt(otherSavingFileNames.matchesSeveralFiles, null, 'matches-several-files', 2),
            otherAt(otherSavingFileNames.matchesNoFileNotText, null, 'matches-no-file', 0),
            otherAt(otherSavingFileNames.unreadable, 'Locked.md', 'unreadable', 1),
          ],
        }
      },
    })
    await vi.waitFor(() => expect(readNoteCheckKind(desktopLeftoverTestVault, 'Seeds.md')).toBe('newer-changes'))
    await vi.waitFor(() => expect(listSavingFilesLeftInVaultFolder(desktopLeftoverTestVault)).toEqual([seedsLeftoverFileName, otherSavingFileNames.unreadable].sort()))
    // Named after its note when it has one; text with no note is typing from a stopped save, anything else a stopped save.
    const expectedTrashNamesBySavingFileName = new Map([
      [otherSavingFileNames.sameAsItsFile, 'Ideas.md'],
      [otherSavingFileNames.olderThanItsFile, 'Plan.md'],
      [otherSavingFileNames.holdsNoTyping, 'Week 48.md'],
      [otherSavingFileNames.notText, 'Notes.md'],
      [otherSavingFileNames.matchesNoFile, 'Typing From a Stopped Save.md'],
      [otherSavingFileNames.matchesSeveralFiles, 'Typing From a Stopped Save 2.md'],
      [otherSavingFileNames.matchesNoFileNotText, 'Stopped Save'],
      [otherSavingFileNames.notAListedNote, 'bench.png'],
    ])
    expect(listVaultTrashNames(desktopLeftoverTestVault)).toEqual([...expectedTrashNamesBySavingFileName.values()].sort())
    expect(listVaultTrashNames(desktopLeftoverTestVault).every((vaultTrashEntryName) => !vaultTrashEntryName.endsWith('.papeliz-saving'))).toBe(true)
    for (const [savingFileName, vaultTrashEntryName] of expectedTrashNamesBySavingFileName) {
      expect(readVaultBytes(desktopLeftoverTestVault, '.trash', vaultTrashEntryName), savingFileName).toEqual(savingFileBytesByName.get(savingFileName))
    }
    await vi.waitFor(() => expect(desktopLeftoverTestVault.deviceLogLines).toHaveLength(9))
    const vaultWords = `Vault “${desktopLeftoverTestVault.vaultDisplayName}”`
    for (const expectedLine of [
      `leftover-save-moved-to-trash ${vaultWords}, Ideas.md: a save that never finished held the same as the note, so it went to the vault's trash as “Ideas.md”.`,
      `leftover-save-moved-to-trash ${vaultWords}, Plan.md: a save that never finished was older than the note, so it went to the vault's trash as “Plan.md”.`,
      `leftover-save-moved-to-trash ${vaultWords}, Week 48.md: a save that never finished held no typing, so it went to the vault's trash as “Week 48.md”.`,
      `leftover-save-moved-to-trash ${vaultWords}, Notes.md: a save that never finished held bytes that aren't text, so it went to the vault's trash as “Notes.md”.`,
      `leftover-save-moved-to-trash ${vaultWords}, ${otherSavingFileNames.matchesNoFile}: a save that never finished matched no file in its folder, so it went to the vault's trash as “Typing From a Stopped Save.md”.`,
      `leftover-save-moved-to-trash ${vaultWords}, ${otherSavingFileNames.matchesSeveralFiles}: a save that never finished matched 2 files in its folder, so it went to the vault's trash as “Typing From a Stopped Save 2.md”.`,
      `leftover-save-moved-to-trash ${vaultWords}, ${otherSavingFileNames.matchesNoFileNotText}: a save that never finished matched no file in its folder, so it went to the vault's trash as “Stopped Save”.`,
      `leftover-save-moved-to-trash ${vaultWords}, bench.png: a save that never finished was for a file the vault doesn’t list as a note, so it went to the vault's trash as “bench.png”.`,
      `leftover-save-left-in-place ${vaultWords}, Locked.md: a save that never finished couldn’t be read with its note, so it stays where it is until the vault opens again.`,
    ]) {
      expect(desktopLeftoverTestVault.deviceLogLines).toContain(expectedLine)
    }
  })
})

// A note Sync holds as zero bytes takes no change from the Assistant either, as the editor shows it
// read-only; its zero bytes would go up with the change. The vault's disk and workspace are the ones above.
describe('a note Sync holds as zero bytes, in a desktop folder vault in the workspace', () => {
  it('refuses an Assistant change to it, open or not: nothing is saved, and Sync is told of no save', async () => {
    const desktopLeftoverTestVault = await openDesktopVaultWithLeftover({ nativeFinderAnswer: () => ({ newerLeftoverSavingFiles: [], otherLeftoverSavingFiles: [] }) })
    const seedsZeroBytes = new Uint8Array(seedsNoteText.length)
    writeVaultFile(desktopLeftoverTestVault, 'Seeds.md', seedsZeroBytes)
    setPapelizNoteChecksSyncHeldFiles({
      [desktopLeftoverTestVault.papelizVaultId]: [{ vaultFileRelativePath: 'Seeds.md', syncHeldFileDamageKind: 'zero-filled', syncFileHeldAt: Date.now() }],
    })
    const syncSaveReports: string[] = []
    usePapelizSyncEngineStore.setState({
      papelizSyncEngine: {
        reportSyncVaultFileSaved: (_papelizVaultId: string, vaultFileRelativePath: string) => {
          syncSaveReports.push(vaultFileRelativePath)
        },
      } as unknown as PapelizSyncEngine,
    })
    try {
      // The note's zero bytes, with the Assistant's line after them, as an accepted change would write it.
      const assistantChangeText = `${String.fromCharCode(0).repeat(seedsZeroBytes.length)}- Order seed potatoes\n`
      await expect(usePapelizWorkspaceStore.getState().writeVaultNoteTextFromAssistant('Seeds.md', assistantChangeText)).rejects.toThrow('Note Damaged')
      await usePapelizWorkspaceStore.getState().openVaultNote('Seeds.md')
      await expect(usePapelizWorkspaceStore.getState().writeVaultNoteTextFromAssistant('Seeds.md', assistantChangeText)).rejects.toThrow('Note Damaged')
      expect(readLoadedSeedsNote()?.draftVaultNoteText).toBe(String.fromCharCode(0).repeat(seedsZeroBytes.length))
      expect(readVaultBytes(desktopLeftoverTestVault, 'Seeds.md')).toEqual(seedsZeroBytes)
      expect(desktopLeftoverTestVault.wholeFileWrites).toEqual([])
      expect(syncSaveReports).toEqual([])
      // Any other note still takes the Assistant's change.
      await usePapelizWorkspaceStore.getState().writeVaultNoteTextFromAssistant('Ideas.md', `${ideasNoteText}- A pond by the bench\n`)
      expect(readVaultText(desktopLeftoverTestVault, 'Ideas.md')).toBe(`${ideasNoteText}- A pond by the bench\n`)
      expect(syncSaveReports).toEqual(['Ideas.md'])
    } finally {
      usePapelizSyncEngineStore.setState({ papelizSyncEngine: null })
      setPapelizNoteChecksSyncHeldFiles({})
    }
  })
})

describe('leftover trash naming bounds and Windows vault-relative device log paths', () => {
  it('classifies huge unmatched leftover files as Stopped Save without reading their bytes into renderer RAM', async () => {
    const hugeLeftoverFileName = nameSavingFileFor('Video.mp4', '0000000000aa')
    const hugeReportedByteCount = 6 * 1024 * 1024
    const desktopLeftoverTestVault = await openDesktopVaultWithLeftover({
      prepareVaultFolder: (desktopTestDisk, desktopVaultFolderPath) => {
        writeTestDiskFile(desktopTestDisk, joinTestDiskPath(desktopVaultFolderPath, hugeLeftoverFileName), textEncoder.encode('small stand-in'))
      },
      nativeFinderAnswer: (_desktopTestDisk, desktopVaultFolderPath) => ({
        newerLeftoverSavingFiles: [],
        otherLeftoverSavingFiles: [
          {
            leftoverSavingFilePath: joinTestDiskPath(desktopVaultFolderPath, hugeLeftoverFileName),
            vaultFileRelativePath: null,
            leftoverSavingFileKind: 'matches-no-file',
            matchedVaultFileCount: 0,
          },
        ],
      }),
    })
    // Simulate a 6 MiB entry stat on reopen without allocating a 6 MiB buffer in memory.
    const originalReadDesktopEntry = desktopTestPlatformHolder.desktopTestPlatform!.desktopFileSystem.readDesktopEntry
    desktopTestPlatformHolder.desktopTestPlatform!.desktopFileSystem.readDesktopEntry = async (desktopEntryPath) => {
      const entry = await originalReadDesktopEntry(desktopEntryPath)
      if (entry !== null && desktopEntryPath.endsWith(hugeLeftoverFileName)) {
        return { ...entry, desktopFileByteCount: hugeReportedByteCount }
      }
      return entry
    }
    writeVaultFile(desktopLeftoverTestVault, hugeLeftoverFileName, textEncoder.encode('small stand-in'))
    desktopLeftoverTestVault.bytesReadCountsByFileName.delete(hugeLeftoverFileName)
    await openDesktopVaultAgain(desktopLeftoverTestVault)
    await vi.waitFor(() => expect(listVaultTrashNames(desktopLeftoverTestVault)).toContain('Stopped Save'))
    expect(desktopLeftoverTestVault.bytesReadCountsByFileName.get(hugeLeftoverFileName) ?? 0).toBe(0)
  })

  it('strips Windows vault prefixes case-insensitively with normalized separators and never leaks full paths on sibling mismatches', () => {
    expect(
      describePapelizSavingFileVaultRelativePath(
        'C:\\Users\\Ada\\Garden',
        'c:/users/ADA/garden/Notes/.0a1b2c3d-00112233aabb.papeliz-saving',
      ),
    ).toBe('Notes/.0a1b2c3d-00112233aabb.papeliz-saving')
    expect(
      describePapelizSavingFileVaultRelativePath(
        'C:\\Users\\Ada\\Garden\\',
        '\\\\?\\C:\\Users\\Ada\\Garden\\Sub\\.0a1b2c3d-00112233aabb.papeliz-saving',
      ),
    ).toBe('Sub/.0a1b2c3d-00112233aabb.papeliz-saving')
    expect(
      describePapelizSavingFileVaultRelativePath(
        'C:\\Users\\Ada\\Garden',
        'C:\\Users\\Ada\\Garden2\\Secret\\.0a1b2c3d-00112233aabb.papeliz-saving',
      ),
    ).toBe('.0a1b2c3d-00112233aabb.papeliz-saving')
  })
})
