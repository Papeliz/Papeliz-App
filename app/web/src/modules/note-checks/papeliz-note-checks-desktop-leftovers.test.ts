import { copyFile, constants as nodeFileConstants, mkdir, mkdtemp, readdir, readFile, rename, stat, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type {
  PapelizDesktopFileSystem,
  PapelizDesktopFileSystemEntry,
  PapelizDesktopNewerLeftoverSavingFile,
  PapelizDesktopOtherLeftoverSavingFile,
  PapelizDesktopPlatform,
  PapelizDesktopVaultLeftoverSavingFiles,
} from '../desktop/papeliz-desktop-platform-contract'
import { createPapelizSyncLocalVaultFiles } from '../sync/papeliz-sync-local-vault-files'
import { createPapelizDesktopFolderVaultAdapter } from '../vault/papeliz-desktop-folder-vault-adapter'
import type { PapelizVaultAdapter } from '../vault/papeliz-vault-adapter'
import { usePapelizWorkspaceStore } from '../workspace/papeliz-workspace-store'
import { findPapelizNoteCheck, listPapelizNotesWaitingForChoice, papelizNoteChecksFirstState, usePapelizNoteChecksStore } from './papeliz-note-checks-store'
import {
  applyPapelizNewerChanges,
  computePapelizDesktopSavingFileNameHash,
  setAsidePapelizNewerChanges,
  settlePapelizNoteChecksJudgesForTests,
} from './papeliz-note-checks-workspace-watch'

// Newer typing a stopped save kept, in a desktop folder vault opened in the real workspace store: its notes open,
// save, lock, rename and go to the trash as in the app. The desktop's file calls are Node's over a folder in the
// system's temp folder (made here, never deleted here), writing whole files as the native side does. The native
// finder of saving files (cargo-tested in app/desktop/src/papeliz_desktop_leftover_saving_files.rs) is stood in for
// by its answer, read from the folder as it is when the vault opens.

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

interface DesktopLeftoverTestVault {
  desktopVaultFolderPath: string
  desktopVaultAdapter: PapelizVaultAdapter
  papelizVaultId: string
  // Each test's vault has a name of its own, so the device log never takes one test's line for a repeat of another's.
  vaultDisplayName: string
  wholeFileWrites: { desktopFilePath: string; desktopFileText: string }[]
  deviceLogLines: string[]
  nativeFinderCalls: string[]
  // A test makes writes of a file fail, holds a write holding some words until it opens that gate, or runs
  // something right after a write holding some words lands (once).
  failingWriteFileNames: Set<string>
  writeGatesByWords: Map<string, Promise<void>>
  wordsOfWritesWaitingAtGate: Set<string>
  afterWriteActionsByWords: Map<string, () => Promise<void>>
}

// The desktop's file calls over a real folder, writing whole files as the native side does: into a saving file
// beside the file, then moved over it. Every whole-file write is recorded.
function createDesktopLeftoverTestFileSystem(
  desktopLeftoverTestVault: Pick<DesktopLeftoverTestVault, 'wholeFileWrites' | 'failingWriteFileNames' | 'writeGatesByWords' | 'wordsOfWritesWaitingAtGate' | 'afterWriteActionsByWords'>,
): PapelizDesktopFileSystem {
  const failAs = (failureWords: string, desktopFileSystemFailureKind: string): never => {
    throw Object.assign(new Error(failureWords), { desktopFileSystemFailureKind })
  }
  let savingFileCount = 0
  const writeWhole = async (desktopFilePath: string, desktopFileBytes: Uint8Array) => {
    const desktopFileText = new TextDecoder().decode(desktopFileBytes)
    if (desktopLeftoverTestVault.failingWriteFileNames.has(basename(desktopFilePath))) failAs('Another program holds the file.', 'in-use')
    for (const [gatedWords, writeGate] of desktopLeftoverTestVault.writeGatesByWords) {
      if (!desktopFileText.includes(gatedWords)) continue
      desktopLeftoverTestVault.wordsOfWritesWaitingAtGate.add(gatedWords)
      await writeGate
    }
    savingFileCount += 1
    const savingFilePath = join(desktopFilePath, '..', `.00000000-${String(savingFileCount).padStart(12, '0')}.papeliz-saving`)
    await writeFile(savingFilePath, desktopFileBytes)
    await rename(savingFilePath, desktopFilePath)
    desktopLeftoverTestVault.wholeFileWrites.push({ desktopFilePath, desktopFileText })
    for (const [actionWords, afterWriteAction] of desktopLeftoverTestVault.afterWriteActionsByWords) {
      if (!desktopFileText.includes(actionWords)) continue
      desktopLeftoverTestVault.afterWriteActionsByWords.delete(actionWords)
      await afterWriteAction()
    }
  }
  return {
    listDesktopFolderEntries: async (desktopFolderPath) =>
      (await readdir(desktopFolderPath, { withFileTypes: true })).map(
        (folderChild): PapelizDesktopFileSystemEntry => ({ desktopEntryName: folderChild.name, isDesktopEntryFolder: folderChild.isDirectory(), desktopFileByteCount: null, desktopEntryModifiedAt: null }),
      ),
    readDesktopEntry: async (desktopEntryPath) => {
      if (!(await isDesktopTestEntryThere(desktopEntryPath))) return null
      const desktopEntryInfo = await stat(desktopEntryPath)
      return {
        desktopEntryName: basename(desktopEntryPath),
        isDesktopEntryFolder: desktopEntryInfo.isDirectory(),
        desktopFileByteCount: desktopEntryInfo.isDirectory() ? null : desktopEntryInfo.size,
        desktopEntryModifiedAt: desktopEntryInfo.isDirectory() ? null : Math.trunc(desktopEntryInfo.mtimeMs),
      }
    },
    readDesktopFileText: async (desktopFilePath) => ((await isDesktopTestEntryThere(desktopFilePath)) ? readFile(desktopFilePath, 'utf8') : failAs(`Not found: ${desktopFilePath}`, 'not-found')),
    readDesktopFileBytes: async (desktopFilePath) =>
      (await isDesktopTestEntryThere(desktopFilePath)) ? new Uint8Array(await readFile(desktopFilePath)) : failAs(`Not found: ${desktopFilePath}`, 'not-found'),
    writeDesktopFileText: (desktopFilePath, desktopFileText) => writeWhole(desktopFilePath, new TextEncoder().encode(desktopFileText)),
    writeDesktopFileBytes: writeWhole,
    makeDesktopFolder: async (desktopFolderPath) => {
      await mkdir(desktopFolderPath, { recursive: true })
    },
    renameDesktopEntry: async (fromDesktopEntryPath, toDesktopEntryPath) => {
      if (await isDesktopTestEntryThere(toDesktopEntryPath)) failAs('The target is taken.', 'name-taken')
      await rename(fromDesktopEntryPath, toDesktopEntryPath)
    },
    // A whole copy that never replaces a file already there, as the native side's flushed copy.
    copyDesktopEntry: async (fromDesktopEntryPath, toDesktopEntryPath) => {
      if (await isDesktopTestEntryThere(toDesktopEntryPath)) failAs('The target is taken.', 'name-taken')
      await copyFile(fromDesktopEntryPath, toDesktopEntryPath, nodeFileConstants.COPYFILE_EXCL)
    },
    removeDesktopEntry: () => Promise.reject(new Error('These tests delete nothing.')),
    joinDesktopPath: (desktopFolderPath, ...desktopPathNames) => join(desktopFolderPath, ...desktopPathNames),
  }
}

function isDesktopTestEntryThere(desktopEntryPath: string): Promise<boolean> {
  return stat(desktopEntryPath).then(
    () => true,
    () => false,
  )
}

async function setDesktopTestFileChangedAt(desktopFilePath: string, changedAt: number): Promise<void> {
  await utimes(desktopFilePath, changedAt / 1000, changedAt / 1000)
}

// A saving file's name for a file, as the desktop names it.
function nameSavingFileFor(vaultFileName: string, uniqueDigits: string): string {
  return `.${computePapelizDesktopSavingFileNameHash(vaultFileName).toString(16).padStart(8, '0')}-${uniqueDigits}.papeliz-saving`
}

// The finder's reading of newer typing, with the file and the saving file as they are on the disk now.
async function readNewerLeftoverReading(
  desktopVaultFolderPath: string,
  vaultFileRelativePath = 'Seeds.md',
  leftoverSavingFileName = seedsLeftoverFileName,
): Promise<PapelizDesktopNewerLeftoverSavingFile> {
  const leftoverSavingFilePath = join(desktopVaultFolderPath, leftoverSavingFileName)
  const [leftoverInfo, vaultFileInfo] = await Promise.all([stat(leftoverSavingFilePath), stat(join(desktopVaultFolderPath, ...vaultFileRelativePath.split('/'))).catch(() => null)])
  return {
    leftoverSavingFilePath,
    vaultFileRelativePath,
    leftoverSavedAt: Math.trunc(leftoverInfo.mtimeMs),
    vaultFileModifiedAt: vaultFileInfo === null ? 0 : Math.trunc(vaultFileInfo.mtimeMs),
    vaultFileByteCount: vaultFileInfo?.size ?? 0,
    everyLeftoverSavingFilePath: [leftoverSavingFilePath],
  }
}

// What the native finder answers for Seeds.md's saving file: newer typing while Seeds.md is there, matching no
// file once it isn't (renamed since, say), nothing once the saving file is gone.
async function readSeedsFinderAnswer(desktopVaultFolderPath: string): Promise<PapelizDesktopVaultLeftoverSavingFiles> {
  const leftoverSavingFilePath = join(desktopVaultFolderPath, seedsLeftoverFileName)
  if (!(await isDesktopTestEntryThere(leftoverSavingFilePath))) return { newerLeftoverSavingFiles: [], otherLeftoverSavingFiles: [] }
  if (!(await isDesktopTestEntryThere(join(desktopVaultFolderPath, 'Seeds.md')))) {
    return {
      newerLeftoverSavingFiles: [],
      otherLeftoverSavingFiles: [{ leftoverSavingFilePath, vaultFileRelativePath: null, leftoverSavingFileKind: 'matches-no-file', matchedVaultFileCount: 0 }],
    }
  }
  return { newerLeftoverSavingFiles: [await readNewerLeftoverReading(desktopVaultFolderPath)], otherLeftoverSavingFiles: [] }
}

let desktopLeftoverTestVaultCount = 0

// A desktop folder vault with Seeds.md (changed 10 minutes ago), Ideas.md, and a saving file a stop left beside
// Seeds.md a minute ago, holding newer typing; opened in the workspace, which finds the saving file.
async function openDesktopVaultWithLeftover(
  testVaultOptions: {
    leftoverBytes?: Uint8Array
    prepareVaultFolder?: (desktopVaultFolderPath: string) => Promise<void>
    nativeFinderAnswer?: (desktopVaultFolderPath: string) => Promise<PapelizDesktopVaultLeftoverSavingFiles>
  } = {},
): Promise<DesktopLeftoverTestVault> {
  const desktopVaultFolderPath = await mkdtemp(join(tmpdir(), 'papeliz-note-checks-leftovers-'))
  await writeFile(join(desktopVaultFolderPath, 'Seeds.md'), seedsNoteText)
  await writeFile(join(desktopVaultFolderPath, 'Ideas.md'), ideasNoteText)
  await writeFile(join(desktopVaultFolderPath, seedsLeftoverFileName), testVaultOptions.leftoverBytes ?? seedsNewerTypingText)
  await setDesktopTestFileChangedAt(join(desktopVaultFolderPath, 'Seeds.md'), Date.now() - 10 * minuteMilliseconds)
  await setDesktopTestFileChangedAt(join(desktopVaultFolderPath, seedsLeftoverFileName), Date.now() - minuteMilliseconds)
  await testVaultOptions.prepareVaultFolder?.(desktopVaultFolderPath)
  desktopLeftoverTestVaultCount += 1
  const desktopLeftoverTestVault: DesktopLeftoverTestVault = {
    desktopVaultFolderPath,
    desktopVaultAdapter: null as unknown as PapelizVaultAdapter,
    papelizVaultId: `leftover-garden-${desktopLeftoverTestVaultCount}`,
    vaultDisplayName: `Garden ${desktopLeftoverTestVaultCount}`,
    wholeFileWrites: [],
    deviceLogLines: [],
    nativeFinderCalls: [],
    failingWriteFileNames: new Set(),
    writeGatesByWords: new Map(),
    wordsOfWritesWaitingAtGate: new Set(),
    afterWriteActionsByWords: new Map(),
  }
  const desktopFileSystem = createDesktopLeftoverTestFileSystem(desktopLeftoverTestVault)
  const answerAsTheFinder = async (finderVaultFolderPath: string) => {
    desktopLeftoverTestVault.nativeFinderCalls.push(finderVaultFolderPath)
    return (testVaultOptions.nativeFinderAnswer ?? readSeedsFinderAnswer)(finderVaultFolderPath)
  }
  desktopTestPlatformHolder.desktopTestPlatform = {
    desktopFileSystem,
    appendDesktopDeviceLogLine: async (deviceLogKind: string, deviceLogWords: string) => {
      desktopLeftoverTestVault.deviceLogLines.push(`${deviceLogKind} ${deviceLogWords}`)
    },
    findDesktopVaultLeftoverSavingFiles: answerAsTheFinder,
  } as unknown as PapelizDesktopPlatform
  desktopLeftoverTestVault.desktopVaultAdapter = createPapelizDesktopFolderVaultAdapter(desktopVaultFolderPath, desktopFileSystem)
  await usePapelizWorkspaceStore.getState().openVaultInWorkspace(
    { papelizVaultId: desktopLeftoverTestVault.papelizVaultId, papelizVaultDisplayName: desktopLeftoverTestVault.vaultDisplayName, papelizVaultAdapter: desktopLeftoverTestVault.desktopVaultAdapter },
    { firstVaultNoteRelativePathToOpen: null, firstNoteViewMode: 'md-code', expandAllTopLevelFolders: false },
  )
  await vi.waitFor(() => expect(desktopLeftoverTestVault.nativeFinderCalls).toEqual([desktopVaultFolderPath]))
  return desktopLeftoverTestVault
}

// The vault opens again on a new adapter of the same folder, as after a restart, and the finder looks afresh.
async function openDesktopVaultAgain(desktopLeftoverTestVault: DesktopLeftoverTestVault): Promise<void> {
  const nativeFinderCallCount = desktopLeftoverTestVault.nativeFinderCalls.length
  await usePapelizWorkspaceStore.getState().openVaultInWorkspace(
    {
      papelizVaultId: desktopLeftoverTestVault.papelizVaultId,
      papelizVaultDisplayName: desktopLeftoverTestVault.vaultDisplayName,
      papelizVaultAdapter: createPapelizDesktopFolderVaultAdapter(desktopLeftoverTestVault.desktopVaultFolderPath, desktopTestPlatformHolder.desktopTestPlatform!.desktopFileSystem),
    },
    { firstVaultNoteRelativePathToOpen: null, firstNoteViewMode: 'md-code', expandAllTopLevelFolders: false },
  )
  await vi.waitFor(() => expect(desktopLeftoverTestVault.nativeFinderCalls).toHaveLength(nativeFinderCallCount + 1))
}

function readNoteCheckKind(desktopLeftoverTestVault: DesktopLeftoverTestVault, vaultFileRelativePath: string) {
  return findPapelizNoteCheck(usePapelizNoteChecksStore.getState(), desktopLeftoverTestVault.papelizVaultId, vaultFileRelativePath)?.noteCheckKind ?? null
}

function readNoteCheckFailureWords(desktopLeftoverTestVault: DesktopLeftoverTestVault, vaultFileRelativePath: string) {
  return usePapelizNoteChecksStore.getState().noteCheckFailureWordsByNoteCheckKey[`${desktopLeftoverTestVault.papelizVaultId}\n${vaultFileRelativePath}`] ?? null
}

async function readVaultText(desktopLeftoverTestVault: DesktopLeftoverTestVault, ...vaultPathNames: string[]): Promise<string | null> {
  return readFile(join(desktopLeftoverTestVault.desktopVaultFolderPath, ...vaultPathNames), 'utf8').catch(() => null)
}

async function listSavingFilesLeftInVaultFolder(desktopLeftoverTestVault: DesktopLeftoverTestVault): Promise<string[]> {
  return (await readdir(desktopLeftoverTestVault.desktopVaultFolderPath)).filter((vaultEntryName) => vaultEntryName.endsWith('.papeliz-saving'))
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

async function expectNothingChangedForSeeds(desktopLeftoverTestVault: DesktopLeftoverTestVault) {
  expect(await readVaultText(desktopLeftoverTestVault, seedsLeftoverFileName)).toBe(seedsNewerTypingText)
  expect(await readVaultText(desktopLeftoverTestVault, '.trash', 'Seeds.md')).toBeNull()
  expect(readNoteCheckKind(desktopLeftoverTestVault, 'Seeds.md')).toBe('newer-changes')
}

// The check ended without the note being touched: the saving file is in the trash under the note's name, with a
// line in the device log that says why.
async function expectSeedsCheckEndedWithSavingFileInTrash(desktopLeftoverTestVault: DesktopLeftoverTestVault, endingWords: RegExp) {
  await vi.waitFor(() => expect(readNoteCheckKind(desktopLeftoverTestVault, 'Seeds.md')).toBeNull())
  await vi.waitFor(async () => expect(await readVaultText(desktopLeftoverTestVault, '.trash', 'Seeds.md')).toBe(seedsNewerTypingText))
  expect(await readVaultText(desktopLeftoverTestVault, '.trash', 'Seeds 2.md')).toBeNull()
  expect(await listSavingFilesLeftInVaultFolder(desktopLeftoverTestVault)).toEqual([])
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
    const leftoverBytes = new Uint8Array(await readFile(join(desktopLeftoverTestVault.desktopVaultFolderPath, seedsLeftoverFileName)))
    await applyPapelizNewerChanges(desktopLeftoverTestVault.papelizVaultId, 'Seeds.md')
    expect(new Uint8Array(await readFile(join(desktopLeftoverTestVault.desktopVaultFolderPath, 'Seeds.md')))).toEqual(leftoverBytes)
    expect(desktopLeftoverTestVault.wholeFileWrites.map(({ desktopFilePath }) => basename(desktopFilePath))).toEqual(['Seeds.md'])
    expect(await readVaultText(desktopLeftoverTestVault, '.trash', 'Seeds.md')).toBe(seedsNoteText)
    expect(await readVaultText(desktopLeftoverTestVault, '.trash', 'Seeds 2.md')).toBe(seedsNewerTypingText)
    expect(await readVaultText(desktopLeftoverTestVault, seedsLeftoverFileName)).toBeNull()
    expect(readNoteCheckKind(desktopLeftoverTestVault, 'Seeds.md')).toBeNull()
    await vi.waitFor(() => expect(desktopLeftoverTestVault.deviceLogLines).toHaveLength(1))
    expect(desktopLeftoverTestVault.deviceLogLines[0]).toMatch(
      /^leftover-save-used Vault “Garden \d+”, Seeds\.md: the newer typing a stopped save kept was used; the note as it was went to the vault's trash as “Seeds\.md”, and its saving file as “Seeds 2\.md”\.$/,
    )
  })

  it('Keep This One leaves the note as it is and sends the saving file to the trash under a free name', async () => {
    const desktopLeftoverTestVault = await openDesktopVaultWithLeftover()
    await mkdir(join(desktopLeftoverTestVault.desktopVaultFolderPath, '.trash'))
    await writeFile(join(desktopLeftoverTestVault.desktopVaultFolderPath, '.trash', 'Seeds.md'), 'an older Seeds, deleted\n')
    await vi.waitFor(() => expect(readNoteCheckKind(desktopLeftoverTestVault, 'Seeds.md')).toBe('newer-changes'))
    await setAsidePapelizNewerChanges(desktopLeftoverTestVault.papelizVaultId, 'Seeds.md')
    expect(desktopLeftoverTestVault.wholeFileWrites).toEqual([])
    expect(await readVaultText(desktopLeftoverTestVault, 'Seeds.md')).toBe(seedsNoteText)
    expect(await readVaultText(desktopLeftoverTestVault, '.trash', 'Seeds 2.md')).toBe(seedsNewerTypingText)
    expect(readNoteCheckKind(desktopLeftoverTestVault, 'Seeds.md')).toBeNull()
  })

  it('saves typing still waiting for its autosave first, keeps it in the trash, and the editor then shows the newer typing', async () => {
    const desktopLeftoverTestVault = await openDesktopVaultWithLeftover()
    await vi.waitFor(() => expect(readNoteCheckKind(desktopLeftoverTestVault, 'Seeds.md')).toBe('newer-changes'))
    await usePapelizWorkspaceStore.getState().openVaultNote('Seeds.md')
    typeIntoSeeds(`${seedsNoteText}- Typed just now\n`)
    await applyPapelizNewerChanges(desktopLeftoverTestVault.papelizVaultId, 'Seeds.md')
    expect(await readVaultText(desktopLeftoverTestVault, '.trash', 'Seeds.md')).toBe(`${seedsNoteText}- Typed just now\n`)
    expect(await readVaultText(desktopLeftoverTestVault, 'Seeds.md')).toBe(seedsNewerTypingText)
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
    expect(await readVaultText(desktopLeftoverTestVault, '.trash', 'Seeds.md')).toBe(`${seedsNoteText}- Saved slowly\n`)
    expect(await readVaultText(desktopLeftoverTestVault, 'Seeds.md')).toBe(seedsNewerTypingText)
  })

  it('changes nothing while the note’s own typing can’t be saved, and says so', async () => {
    const desktopLeftoverTestVault = await openDesktopVaultWithLeftover()
    await vi.waitFor(() => expect(readNoteCheckKind(desktopLeftoverTestVault, 'Seeds.md')).toBe('newer-changes'))
    await usePapelizWorkspaceStore.getState().openVaultNote('Seeds.md')
    desktopLeftoverTestVault.failingWriteFileNames.add('Seeds.md')
    typeIntoSeeds(`${seedsNoteText}- Typing another program won’t let save\n`)
    await applyPapelizNewerChanges(desktopLeftoverTestVault.papelizVaultId, 'Seeds.md')
    expect(readLoadedSeedsNote()?.draftVaultNoteText).toBe(`${seedsNoteText}- Typing another program won’t let save\n`)
    expect(await readVaultText(desktopLeftoverTestVault, 'Seeds.md')).toBe(seedsNoteText)
    await expectNothingChangedForSeeds(desktopLeftoverTestVault)
    expect(readNoteCheckFailureWords(desktopLeftoverTestVault, 'Seeds.md')).toMatch(/^Couldn’t use the newer changes: .+\.$/)
  })

  // Item 4: the other app's change lands whole, with its time, in one step, once the note's own judging at its
  // opening is over; nothing in between can see the file half changed.
  it('changes nothing for a note whose save met a clash with another app’s change', async () => {
    const desktopLeftoverTestVault = await openDesktopVaultWithLeftover()
    await vi.waitFor(() => expect(readNoteCheckKind(desktopLeftoverTestVault, 'Seeds.md')).toBe('newer-changes'))
    await usePapelizWorkspaceStore.getState().openVaultNote('Seeds.md')
    await settleNoteCheckJudges()
    const otherAppSavePath = join(await mkdtemp(join(tmpdir(), 'papeliz-other-app-save-')), 'Seeds.md')
    await writeFile(otherAppSavePath, '- Tomato, 20 seeds\n- Basil, 1 packet\n')
    await setDesktopTestFileChangedAt(otherAppSavePath, Date.now() - 5 * minuteMilliseconds)
    await rename(otherAppSavePath, join(desktopLeftoverTestVault.desktopVaultFolderPath, 'Seeds.md'))
    typeIntoSeeds('- Tomato, 30 seeds\n- Basil, 1 packet\n')
    await usePapelizWorkspaceStore.getState().saveVaultNoteNow('Seeds.md')
    expect(readLoadedSeedsNote()?.noteSaveState).toBe('save-conflict')
    await applyPapelizNewerChanges(desktopLeftoverTestVault.papelizVaultId, 'Seeds.md')
    expect(await readVaultText(desktopLeftoverTestVault, 'Seeds.md')).toBe('- Tomato, 20 seeds\n- Basil, 1 packet\n')
    await expectNothingChangedForSeeds(desktopLeftoverTestVault)
    expect(readNoteCheckFailureWords(desktopLeftoverTestVault, 'Seeds.md')).toMatch(/^Couldn’t use the newer changes: .+\.$/)
  })

  it('refuses a locked note before anything is copied to the trash', async () => {
    const desktopLeftoverTestVault = await openDesktopVaultWithLeftover()
    await vi.waitFor(() => expect(readNoteCheckKind(desktopLeftoverTestVault, 'Seeds.md')).toBe('newer-changes'))
    usePapelizWorkspaceStore.getState().setVaultEntryEditingLocked('Seeds.md', true)
    await applyPapelizNewerChanges(desktopLeftoverTestVault.papelizVaultId, 'Seeds.md')
    expect(await readVaultText(desktopLeftoverTestVault, 'Seeds.md')).toBe(seedsNoteText)
    await expectNothingChangedForSeeds(desktopLeftoverTestVault)
    expect(readNoteCheckFailureWords(desktopLeftoverTestVault, 'Seeds.md')).toBe('Couldn’t use the newer changes: Note Locked.')
  })

  // Item 1: the person's own typing doesn't end the check.
  it('keeps the check through an autosave made while it’s up, and Use Newer Changes then still works', async () => {
    const desktopLeftoverTestVault = await openDesktopVaultWithLeftover()
    await vi.waitFor(() => expect(readNoteCheckKind(desktopLeftoverTestVault, 'Seeds.md')).toBe('newer-changes'))
    await usePapelizWorkspaceStore.getState().openVaultNote('Seeds.md')
    typeIntoSeeds(`${seedsNoteText}- Typed while the strip was up\n`)
    await vi.waitFor(async () => expect(await readVaultText(desktopLeftoverTestVault, 'Seeds.md')).toBe(`${seedsNoteText}- Typed while the strip was up\n`), { timeout: 3000 })
    await settleNoteCheckJudges()
    expect(readNoteCheckKind(desktopLeftoverTestVault, 'Seeds.md')).toBe('newer-changes')
    expect(await readVaultText(desktopLeftoverTestVault, seedsLeftoverFileName)).toBe(seedsNewerTypingText)
    await applyPapelizNewerChanges(desktopLeftoverTestVault.papelizVaultId, 'Seeds.md')
    expect(await readVaultText(desktopLeftoverTestVault, 'Seeds.md')).toBe(seedsNewerTypingText)
    expect(await readVaultText(desktopLeftoverTestVault, '.trash', 'Seeds.md')).toBe(`${seedsNoteText}- Typed while the strip was up\n`)
    expect(await readVaultText(desktopLeftoverTestVault, '.trash', 'Seeds 2.md')).toBe(seedsNewerTypingText)
  })

  it('a Sync write that makes the note newer ends the check: the saving file goes to the trash, with a log line', async () => {
    const desktopLeftoverTestVault = await openDesktopVaultWithLeftover()
    await vi.waitFor(() => expect(readNoteCheckKind(desktopLeftoverTestVault, 'Seeds.md')).toBe('newer-changes'))
    await createPapelizSyncLocalVaultFiles(desktopLeftoverTestVault.desktopVaultAdapter).writeVaultFileBytes('Seeds.md', new TextEncoder().encode('- From the phone\n'))
    await expectSeedsCheckEndedWithSavingFileInTrash(desktopLeftoverTestVault, /: Sync wrote the note after a save that never finished was found, so /)
    expect(await readVaultText(desktopLeftoverTestVault, 'Seeds.md')).toBe('- From the phone\n')
  })

  it('another app’s change found at the press ends the check, writing nothing: the saving file goes to the trash, with a log line', async () => {
    const desktopLeftoverTestVault = await openDesktopVaultWithLeftover()
    await vi.waitFor(() => expect(readNoteCheckKind(desktopLeftoverTestVault, 'Seeds.md')).toBe('newer-changes'))
    await writeFile(join(desktopLeftoverTestVault.desktopVaultFolderPath, 'Seeds.md'), '- Synced from the phone\n')
    await applyPapelizNewerChanges(desktopLeftoverTestVault.papelizVaultId, 'Seeds.md')
    expect(await readVaultText(desktopLeftoverTestVault, 'Seeds.md')).toBe('- Synced from the phone\n')
    await expectSeedsCheckEndedWithSavingFileInTrash(desktopLeftoverTestVault, /: the note changed outside Papeliz after a save that never finished was found, so /)
  })

  // Item 2: the guard at the press.
  it('a different file put at the note’s path with an old time ends the check instead of being replaced', async () => {
    const desktopLeftoverTestVault = await openDesktopVaultWithLeftover()
    await vi.waitFor(() => expect(readNoteCheckKind(desktopLeftoverTestVault, 'Seeds.md')).toBe('newer-changes'))
    const putInNotePath = join(desktopLeftoverTestVault.desktopVaultFolderPath, 'Seeds.md')
    await writeFile(putInNotePath, '- A list copied in from a backup\n')
    await setDesktopTestFileChangedAt(putInNotePath, Date.now() - 20 * minuteMilliseconds)
    await applyPapelizNewerChanges(desktopLeftoverTestVault.papelizVaultId, 'Seeds.md')
    expect(await readVaultText(desktopLeftoverTestVault, 'Seeds.md')).toBe('- A list copied in from a backup\n')
    await expectSeedsCheckEndedWithSavingFileInTrash(desktopLeftoverTestVault, /: the note changed outside Papeliz after a save that never finished was found, so /)
  })

  it('a Sync download landing right after the note’s own save stops Use Newer Changes before anything is copied or written', async () => {
    const desktopLeftoverTestVault = await openDesktopVaultWithLeftover()
    await vi.waitFor(() => expect(readNoteCheckKind(desktopLeftoverTestVault, 'Seeds.md')).toBe('newer-changes'))
    await usePapelizWorkspaceStore.getState().openVaultNote('Seeds.md')
    await settleNoteCheckJudges()
    desktopLeftoverTestVault.afterWriteActionsByWords.set('- Typed before the press', async () => {
      await writeFile(join(desktopLeftoverTestVault.desktopVaultFolderPath, 'Seeds.md'), '- From the phone, landed in between\n')
    })
    typeIntoSeeds(`${seedsNoteText}- Typed before the press\n`)
    await applyPapelizNewerChanges(desktopLeftoverTestVault.papelizVaultId, 'Seeds.md')
    expect(await readVaultText(desktopLeftoverTestVault, 'Seeds.md')).toBe('- From the phone, landed in between\n')
    expect(desktopLeftoverTestVault.wholeFileWrites.map(({ desktopFileText }) => desktopFileText)).toEqual([`${seedsNoteText}- Typed before the press\n`])
    await expectSeedsCheckEndedWithSavingFileInTrash(desktopLeftoverTestVault, /: the note changed outside Papeliz after a save that never finished was found, so /)
  })

  it('uses the newest of two saving files, and sends both to the trash', async () => {
    const desktopLeftoverTestVault = await openDesktopVaultWithLeftover({
      prepareVaultFolder: (desktopVaultFolderPath) => writeFile(join(desktopVaultFolderPath, seedsOlderLeftoverFileName), `${seedsNoteText}- Carrot\n`),
      nativeFinderAnswer: async (desktopVaultFolderPath) => ({
        newerLeftoverSavingFiles: [
          {
            ...(await readNewerLeftoverReading(desktopVaultFolderPath)),
            everyLeftoverSavingFilePath: [join(desktopVaultFolderPath, seedsLeftoverFileName), join(desktopVaultFolderPath, seedsOlderLeftoverFileName)],
          },
        ],
        otherLeftoverSavingFiles: [],
      }),
    })
    await vi.waitFor(() => expect(readNoteCheckKind(desktopLeftoverTestVault, 'Seeds.md')).toBe('newer-changes'))
    await applyPapelizNewerChanges(desktopLeftoverTestVault.papelizVaultId, 'Seeds.md')
    expect(await readVaultText(desktopLeftoverTestVault, 'Seeds.md')).toBe(seedsNewerTypingText)
    expect(await readVaultText(desktopLeftoverTestVault, '.trash', 'Seeds.md')).toBe(seedsNoteText)
    expect(await readVaultText(desktopLeftoverTestVault, '.trash', 'Seeds 2.md')).toBe(seedsNewerTypingText)
    expect(await readVaultText(desktopLeftoverTestVault, '.trash', 'Seeds 3.md')).toBe(`${seedsNoteText}- Carrot\n`)
    expect(await listSavingFilesLeftInVaultFolder(desktopLeftoverTestVault)).toEqual([])
  })

  it('clears the check quietly when its saving file is gone by the time a button is pressed', async () => {
    const desktopLeftoverTestVault = await openDesktopVaultWithLeftover()
    await vi.waitFor(() => expect(readNoteCheckKind(desktopLeftoverTestVault, 'Seeds.md')).toBe('newer-changes'))
    await rename(join(desktopLeftoverTestVault.desktopVaultFolderPath, seedsLeftoverFileName), join(tmpdir(), `papeliz-moved-${Date.now()}${seedsLeftoverFileName}`))
    await setAsidePapelizNewerChanges(desktopLeftoverTestVault.papelizVaultId, 'Seeds.md')
    expect(readNoteCheckKind(desktopLeftoverTestVault, 'Seeds.md')).toBeNull()
    expect(readNoteCheckFailureWords(desktopLeftoverTestVault, 'Seeds.md')).toBeNull()
    expect(desktopLeftoverTestVault.deviceLogLines).toEqual([])
  })

  it('doesn’t look again when the vault is only renamed', async () => {
    const desktopLeftoverTestVault = await openDesktopVaultWithLeftover()
    usePapelizWorkspaceStore.getState().setOpenVaultDisplayName('Garden 2')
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
    expect(await readVaultText(desktopLeftoverTestVault, 'Garden Seeds.md')).toBe(seedsNewerTypingText)
    expect(await readVaultText(desktopLeftoverTestVault, '.trash', 'Garden Seeds.md')).toBe(seedsNoteText)
  })

  // Item 3: a renamed note's saving file keeps working by its own path for this run; after a restart it matches
  // no note, so it goes to the trash under its own name, with its log line.
  it('after a rename and a restart, the saving file matches no note and goes to the trash with a log line', async () => {
    const desktopLeftoverTestVault = await openDesktopVaultWithLeftover()
    await vi.waitFor(() => expect(readNoteCheckKind(desktopLeftoverTestVault, 'Seeds.md')).toBe('newer-changes'))
    await usePapelizWorkspaceStore.getState().renameVaultEntry('Seeds.md', 'Garden Seeds')
    expect(readNoteCheckKind(desktopLeftoverTestVault, 'Garden Seeds.md')).toBe('newer-changes')
    await openDesktopVaultAgain(desktopLeftoverTestVault)
    await vi.waitFor(async () => expect(await readVaultText(desktopLeftoverTestVault, '.trash', seedsLeftoverFileName)).toBe(seedsNewerTypingText))
    expect(await listSavingFilesLeftInVaultFolder(desktopLeftoverTestVault)).toEqual([])
    expect(readNoteCheckKind(desktopLeftoverTestVault, 'Garden Seeds.md')).toBeNull()
    expect(await readVaultText(desktopLeftoverTestVault, 'Garden Seeds.md')).toBe(seedsNoteText)
    await vi.waitFor(() => expect(desktopLeftoverTestVault.deviceLogLines).toHaveLength(1))
    expect(desktopLeftoverTestVault.deviceLogLines[0]).toBe(
      `leftover-save-moved-to-trash Vault “${desktopLeftoverTestVault.vaultDisplayName}”, ${seedsLeftoverFileName}: a save that never finished matched no file in its folder, so it went to the vault's trash as “${seedsLeftoverFileName}”.`,
    )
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

  it('a note at the check’s path whose name isn’t the one the saving file was for is left alone; the saving file goes to the trash under its own name', async () => {
    const desktopLeftoverTestVault = await openDesktopVaultWithLeftover({
      nativeFinderAnswer: async (desktopVaultFolderPath) => ({ newerLeftoverSavingFiles: [await readNewerLeftoverReading(desktopVaultFolderPath, 'Ideas.md')], otherLeftoverSavingFiles: [] }),
    })
    await vi.waitFor(() => expect(readNoteCheckKind(desktopLeftoverTestVault, 'Ideas.md')).toBe('newer-changes'))
    await applyPapelizNewerChanges(desktopLeftoverTestVault.papelizVaultId, 'Ideas.md')
    expect(await readVaultText(desktopLeftoverTestVault, 'Ideas.md')).toBe(ideasNoteText)
    expect(readNoteCheckKind(desktopLeftoverTestVault, 'Ideas.md')).toBeNull()
    expect(await readVaultText(desktopLeftoverTestVault, '.trash', seedsLeftoverFileName)).toBe(seedsNewerTypingText)
    expect(await listSavingFilesLeftInVaultFolder(desktopLeftoverTestVault)).toEqual([])
    await vi.waitFor(() => expect(desktopLeftoverTestVault.deviceLogLines).toHaveLength(1))
    expect(desktopLeftoverTestVault.deviceLogLines[0]).toMatch(/^leftover-save-moved-to-trash Vault “Garden \d+”, Ideas\.md: the note at its path isn’t the one a save that never finished was for, so /)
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
      nativeFinderAnswer: async (desktopVaultFolderPath) => {
        if (isNativeFinderRefusing) throw new Error('The folder can’t be read.')
        return readSeedsFinderAnswer(desktopVaultFolderPath)
      },
    })
    await vi.waitFor(() => expect(readNoteCheckKind(desktopLeftoverTestVault, 'Seeds.md')).toBe('newer-changes'))
    isNativeFinderRefusing = true
    await openDesktopVaultAgain(desktopLeftoverTestVault)
    await vi.waitFor(() => expect(listPapelizNotesWaitingForChoice(usePapelizNoteChecksStore.getState(), desktopLeftoverTestVault.papelizVaultId)).toEqual([]))
  })

  it('a saving file whose bytes aren’t text goes to the trash at the press, with a log line, and the note stays', async () => {
    const notTextBytes = Uint8Array.from([0x2d, 0x20, 0xff, 0xfe, 0x41, 0x0a])
    const desktopLeftoverTestVault = await openDesktopVaultWithLeftover({ leftoverBytes: notTextBytes })
    await vi.waitFor(() => expect(readNoteCheckKind(desktopLeftoverTestVault, 'Seeds.md')).toBe('newer-changes'))
    await applyPapelizNewerChanges(desktopLeftoverTestVault.papelizVaultId, 'Seeds.md')
    expect(await readVaultText(desktopLeftoverTestVault, 'Seeds.md')).toBe(seedsNoteText)
    expect(readNoteCheckKind(desktopLeftoverTestVault, 'Seeds.md')).toBeNull()
    expect(new Uint8Array(await readFile(join(desktopLeftoverTestVault.desktopVaultFolderPath, '.trash', 'Seeds.md')))).toEqual(notTextBytes)
    expect(await listSavingFilesLeftInVaultFolder(desktopLeftoverTestVault)).toEqual([])
    await vi.waitFor(() => expect(desktopLeftoverTestVault.deviceLogLines).toHaveLength(1))
    expect(desktopLeftoverTestVault.deviceLogLines[0]).toBe(
      `leftover-save-moved-to-trash Vault “${desktopLeftoverTestVault.vaultDisplayName}”, Seeds.md: a save that never finished held bytes that aren't text, so it went to the vault's trash as “Seeds.md”.`,
    )
  })

  // The rule: every saving file found when the vault opens is offered on its note, or goes to the vault's trash.
  it('every saving file not offered goes to the trash when the vault opens, each with a log line', async () => {
    const otherSavingFileNames = {
      sameAsItsFile: nameSavingFileFor('Ideas.md', '000000000011'),
      olderThanItsFile: nameSavingFileFor('Plan.md', '000000000012'),
      holdsNoTyping: nameSavingFileFor('Week 48.md', '000000000013'),
      notText: nameSavingFileFor('Notes.md', '000000000014'),
      matchesNoFile: nameSavingFileFor('Gone.md', '000000000015'),
      matchesSeveralFiles: nameSavingFileFor('liquid', '000000000016'),
      unreadable: nameSavingFileFor('Locked.md', '000000000017'),
      notAListedNote: nameSavingFileFor('bench.png', '000000000018'),
    }
    const savingFileBytesByName = new Map<string, Uint8Array>([
      [otherSavingFileNames.sameAsItsFile, new TextEncoder().encode(ideasNoteText)],
      [otherSavingFileNames.olderThanItsFile, new TextEncoder().encode('## Winter\n')],
      [otherSavingFileNames.holdsNoTyping, new Uint8Array(64)],
      [otherSavingFileNames.notText, Uint8Array.from([0x2d, 0x20, 0xff, 0xfe, 0x0a])],
      [otherSavingFileNames.matchesNoFile, new TextEncoder().encode('- Gone\n')],
      [otherSavingFileNames.matchesSeveralFiles, new TextEncoder().encode('two, typed on\n')],
      [otherSavingFileNames.unreadable, new TextEncoder().encode('- Locked\n')],
      [otherSavingFileNames.notAListedNote, new TextEncoder().encode('<svg/>\n')],
    ])
    const desktopLeftoverTestVault = await openDesktopVaultWithLeftover({
      prepareVaultFolder: async (desktopVaultFolderPath) => {
        for (const [savingFileName, savingFileBytes] of savingFileBytesByName) await writeFile(join(desktopVaultFolderPath, savingFileName), savingFileBytes)
      },
      nativeFinderAnswer: async (desktopVaultFolderPath) => {
        const otherAt = (savingFileName: string, vaultFileRelativePath: string | null, leftoverSavingFileKind: PapelizDesktopOtherLeftoverSavingFile['leftoverSavingFileKind'], matchedVaultFileCount: number) => ({
          leftoverSavingFilePath: join(desktopVaultFolderPath, savingFileName),
          vaultFileRelativePath,
          leftoverSavingFileKind,
          matchedVaultFileCount,
        })
        return {
          newerLeftoverSavingFiles: [
            await readNewerLeftoverReading(desktopVaultFolderPath),
            await readNewerLeftoverReading(desktopVaultFolderPath, 'bench.png', otherSavingFileNames.notAListedNote),
          ],
          otherLeftoverSavingFiles: [
            otherAt(otherSavingFileNames.sameAsItsFile, 'Ideas.md', 'same-as-its-file', 1),
            otherAt(otherSavingFileNames.olderThanItsFile, 'Plan.md', 'older-than-its-file', 1),
            otherAt(otherSavingFileNames.holdsNoTyping, 'Week 48.md', 'holds-no-typing', 1),
            otherAt(otherSavingFileNames.notText, 'Notes.md', 'not-text', 1),
            otherAt(otherSavingFileNames.matchesNoFile, null, 'matches-no-file', 0),
            otherAt(otherSavingFileNames.matchesSeveralFiles, null, 'matches-several-files', 2),
            otherAt(otherSavingFileNames.unreadable, null, 'unreadable', 0),
          ],
        }
      },
    })
    await vi.waitFor(() => expect(readNoteCheckKind(desktopLeftoverTestVault, 'Seeds.md')).toBe('newer-changes'))
    await vi.waitFor(async () => expect(await listSavingFilesLeftInVaultFolder(desktopLeftoverTestVault)).toEqual([seedsLeftoverFileName]))
    const vaultTrashBytesByName = new Map<string, Uint8Array>()
    for (const vaultTrashEntryName of await readdir(join(desktopLeftoverTestVault.desktopVaultFolderPath, '.trash'))) {
      vaultTrashBytesByName.set(vaultTrashEntryName, new Uint8Array(await readFile(join(desktopLeftoverTestVault.desktopVaultFolderPath, '.trash', vaultTrashEntryName))))
    }
    // Named after its note when it matches one, after itself when it matches none or two, or can't be read.
    const expectedTrashNamesBySavingFileName = new Map([
      [otherSavingFileNames.sameAsItsFile, 'Ideas.md'],
      [otherSavingFileNames.olderThanItsFile, 'Plan.md'],
      [otherSavingFileNames.holdsNoTyping, 'Week 48.md'],
      [otherSavingFileNames.notText, 'Notes.md'],
      [otherSavingFileNames.matchesNoFile, otherSavingFileNames.matchesNoFile],
      [otherSavingFileNames.matchesSeveralFiles, otherSavingFileNames.matchesSeveralFiles],
      [otherSavingFileNames.unreadable, otherSavingFileNames.unreadable],
      [otherSavingFileNames.notAListedNote, 'bench.png'],
    ])
    expect([...vaultTrashBytesByName.keys()].sort()).toEqual([...expectedTrashNamesBySavingFileName.values()].sort())
    for (const [savingFileName, vaultTrashEntryName] of expectedTrashNamesBySavingFileName) {
      expect(vaultTrashBytesByName.get(vaultTrashEntryName), savingFileName).toEqual(savingFileBytesByName.get(savingFileName))
    }
    await vi.waitFor(() => expect(desktopLeftoverTestVault.deviceLogLines).toHaveLength(8))
    expect(desktopLeftoverTestVault.deviceLogLines.every((deviceLogLine) => deviceLogLine.startsWith(`leftover-save-moved-to-trash Vault “${desktopLeftoverTestVault.vaultDisplayName}”, `))).toBe(true)
    const deviceLogText = desktopLeftoverTestVault.deviceLogLines.join('\n')
    for (const expectedWords of [
      'Ideas.md: a save that never finished held the same as the note, so it went to the vault\'s trash as “Ideas.md”.',
      'Plan.md: a save that never finished was older than the note, so it went to the vault\'s trash as “Plan.md”.',
      'Week 48.md: a save that never finished held no typing, so it went to the vault\'s trash as “Week 48.md”.',
      'Notes.md: a save that never finished held bytes that aren\'t text, so it went to the vault\'s trash as “Notes.md”.',
      `${otherSavingFileNames.matchesNoFile}: a save that never finished matched no file in its folder, so it went to the vault's trash as “${otherSavingFileNames.matchesNoFile}”.`,
      `${otherSavingFileNames.matchesSeveralFiles}: a save that never finished matched 2 files in its folder, so it went to the vault's trash as “${otherSavingFileNames.matchesSeveralFiles}”.`,
      `${otherSavingFileNames.unreadable}: a save that never finished couldn’t be read, so it went to the vault's trash as “${otherSavingFileNames.unreadable}”.`,
      'bench.png: a save that never finished was for a file the vault doesn’t list as a note, so it went to the vault\'s trash as “bench.png”.',
    ]) {
      expect(deviceLogText).toContain(expectedWords)
    }
  })
})
