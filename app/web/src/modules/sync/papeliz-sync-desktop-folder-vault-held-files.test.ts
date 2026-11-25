import { randomBytes } from 'node:crypto'
import { access, mkdir, mkdtemp, open, readdir, readFile, rename, stat, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import {
  papelizDesktopSavingFileSuffix,
  type PapelizDesktopFileSystem,
  type PapelizDesktopFileSystemEntry,
  type PapelizDesktopFileSystemFailureKind,
} from '../desktop/papeliz-desktop-platform-contract'
import { planPapelizOwnNoteSaveCarries, type PapelizOwnNoteSave, type PapelizOwnNoteSaveFileStat } from '../device-log/papeliz-own-note-saves'
import { createPapelizSyncLocalVaultFiles } from './papeliz-sync-local-vault-files'
import { createPapelizDesktopFolderVaultAdapter } from '../vault/papeliz-desktop-folder-vault-adapter'
import type { PapelizVaultAdapter } from '../vault/papeliz-vault-adapter'
import { PapelizSyncEngineCore } from '../../../../../sync/papeliz-sync-client/src/papeliz-sync-engine-core'
import {
  findPapelizNoteCheckFileListLabelKind,
  listPapelizNoteChecks,
  listPapelizNotesWaitingForChoice,
  papelizNoteChecksFirstState,
  usePapelizNoteChecksStore,
} from '../note-checks/papeliz-note-checks-store'
import { forgetPapelizNoteChecksSyncEngineForTests, getPapelizHeldNoteBack, startPapelizNoteChecksForSyncHeldFiles } from '../note-checks/papeliz-note-checks-sync-held-files'
import { expectDone, papelizSyncTestVaultId, PapelizSyncTestWorld, type PapelizSyncTestDevice } from '../../../../../sync/papeliz-sync-client/test/support/papeliz-sync-test-world'

// The desktop app's own vault, run through the Sync engine against the fake service: the desktop folder vault
// adapter, joined to the engine the way the app joins any vault (papeliz-sync-local-vault-files.ts). Its native
// file calls are stood in for by Node's, over a folder in the system's temp folder, as the desktop platform makes
// them (papeliz-desktop-platform-tauri.ts): a listing gives names and kinds only, a stat gives a file's last change
// in whole milliseconds, cut down as the fs plugin's stat cuts it (`as_millis`), a missing file fails as
// `not-found`, and a write goes to a saving file beside its file, flushed, then moved over it. So the damage is
// real bytes on a real disk: a note zero-filled and another emptied while Papeliz was closed.

// The adapter's import words read whether this is the desktop app; here it is.
vi.mock('virtual:papeliz-desktop-platform-availability', () => ({ isPapelizDesktopApp: true }))

const planNoteRelativePath = 'Plan.md'
const planNoteText = 'the plan, written before the power cut\n'
const shoppingNoteRelativePath = 'Shopping.md'
const shoppingNoteText = 'eggs\nmilk\nseeds\n'
const weekNoteRelativePath = 'Week 48.md'
const clearedNoteRelativePath = 'Old Ideas.md'
const pictureRelativePath = 'pictures/garden.png'
const pictureBytes = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3, 4, 5, 6, 7, 8])
// A save a stop cut off, as the desktop's flushed save leaves one: hidden, beside its file.
const leftoverSavingFileName = `.3e08a32d-6add1f6ccdc9${papelizDesktopSavingFileSuffix}`

function createDesktopFileSystemFailure(failureMessage: string, desktopFileSystemFailureKind: PapelizDesktopFileSystemFailureKind): Error {
  return Object.assign(new Error(failureMessage), { desktopFileSystemFailureKind })
}

function readNodeFileFailureCode(nodeFileFailure: unknown): string | undefined {
  return typeof nodeFileFailure === 'object' && nodeFileFailure !== null ? (nodeFileFailure as { code?: string }).code : undefined
}

// Node's errors in the desktop platform's failure kinds, as its own wrapper names Windows' errors.
async function withDesktopFileSystemFailures<DesktopFileCallResult>(desktopFileCall: () => Promise<DesktopFileCallResult>): Promise<DesktopFileCallResult> {
  try {
    return await desktopFileCall()
  } catch (nodeFileFailure) {
    const nodeFileFailureMessage = nodeFileFailure instanceof Error ? nodeFileFailure.message : String(nodeFileFailure)
    switch (readNodeFileFailureCode(nodeFileFailure)) {
      case 'ENOENT':
        throw createDesktopFileSystemFailure(nodeFileFailureMessage, 'not-found')
      case 'EEXIST':
        throw createDesktopFileSystemFailure(nodeFileFailureMessage, 'name-taken')
      case 'EACCES':
      case 'EPERM':
        throw createDesktopFileSystemFailure(nodeFileFailureMessage, 'no-permission')
      case 'EBUSY':
        throw createDesktopFileSystemFailure(nodeFileFailureMessage, 'in-use')
      case 'ENOSPC':
        throw createDesktopFileSystemFailure(nodeFileFailureMessage, 'disk-full')
      default:
        throw createDesktopFileSystemFailure(nodeFileFailureMessage, 'other')
    }
  }
}

async function isDesktopEntryThere(desktopEntryPath: string): Promise<boolean> {
  try {
    await access(desktopEntryPath)
    return true
  } catch {
    return false
  }
}

// The desktop's whole-file save: a saving file of its own beside the file, flushed, then moved over it.
async function replaceDesktopTestFileWhole(desktopFilePath: string, desktopFileBytes: Uint8Array): Promise<void> {
  const savingFilePath = join(dirname(desktopFilePath), `.${randomBytes(4).toString('hex')}-${randomBytes(6).toString('hex')}${papelizDesktopSavingFileSuffix}`)
  const savingFileHandle = await open(savingFilePath, 'wx')
  try {
    await savingFileHandle.writeFile(desktopFileBytes)
    await savingFileHandle.sync()
  } finally {
    await savingFileHandle.close()
  }
  await rename(savingFilePath, desktopFilePath)
}

function createNodeDesktopFileSystem(): PapelizDesktopFileSystem {
  return {
    listDesktopFolderEntries: (desktopFolderPath) =>
      withDesktopFileSystemFailures(async () =>
        (await readdir(desktopFolderPath, { withFileTypes: true })).map(
          (desktopFolderChild): PapelizDesktopFileSystemEntry => ({
            desktopEntryName: desktopFolderChild.name,
            isDesktopEntryFolder: desktopFolderChild.isDirectory(),
            desktopFileByteCount: null,
            desktopEntryModifiedAt: null,
          }),
        ),
      ),
    readDesktopEntry: (desktopEntryPath) =>
      withDesktopFileSystemFailures(async () => {
        if (!(await isDesktopEntryThere(desktopEntryPath))) return null
        const desktopEntryInfo = await stat(desktopEntryPath)
        return {
          desktopEntryName: basename(desktopEntryPath),
          isDesktopEntryFolder: desktopEntryInfo.isDirectory(),
          desktopFileByteCount: desktopEntryInfo.isDirectory() ? null : desktopEntryInfo.size,
          desktopEntryModifiedAt: desktopEntryInfo.isDirectory() ? null : Math.trunc(desktopEntryInfo.mtimeMs),
        }
      }),
    readDesktopFileText: (desktopFilePath) => withDesktopFileSystemFailures(() => readFile(desktopFilePath, 'utf8')),
    readDesktopFileBytes: (desktopFilePath) => withDesktopFileSystemFailures(async () => new Uint8Array(await readFile(desktopFilePath))),
    writeDesktopFileText: (desktopFilePath, desktopFileText) =>
      withDesktopFileSystemFailures(() => replaceDesktopTestFileWhole(desktopFilePath, new TextEncoder().encode(desktopFileText))),
    writeDesktopFileBytes: (desktopFilePath, desktopFileBytes) => withDesktopFileSystemFailures(() => replaceDesktopTestFileWhole(desktopFilePath, desktopFileBytes)),
    makeDesktopFolder: (desktopFolderPath) =>
      withDesktopFileSystemFailures(async () => {
        await mkdir(desktopFolderPath, { recursive: true })
      }),
    renameDesktopEntry: (fromDesktopEntryPath, toDesktopEntryPath) =>
      withDesktopFileSystemFailures(async () => {
        if (await isDesktopEntryThere(toDesktopEntryPath)) throw createDesktopFileSystemFailure(`The target is taken: ${toDesktopEntryPath}`, 'name-taken')
        await rename(fromDesktopEntryPath, toDesktopEntryPath)
      }),
    copyDesktopEntry: () => Promise.reject(createDesktopFileSystemFailure('These tests copy nothing.', 'other')),
    // Sync moves files to the vault's trash; nothing here deletes from the disk.
    removeDesktopEntry: () => Promise.reject(createDesktopFileSystemFailure('These tests delete nothing.', 'other')),
    joinDesktopPath: (desktopFolderPath, ...desktopPathNames) => join(desktopFolderPath, ...desktopPathNames),
  }
}

interface DesktopTestVault {
  desktopVaultFolderPath: string
  desktopVaultAdapter: PapelizVaultAdapter
  detachDesktopVaultFromSync: (() => void) | null
}

function attachDesktopTestVault(laptopDevice: PapelizSyncTestDevice, desktopTestVault: DesktopTestVault): void {
  desktopTestVault.detachDesktopVaultFromSync = laptopDevice.syncEngineCore.attachSyncToOpenVault({
    papelizVaultId: papelizSyncTestVaultId,
    papelizVaultKind: 'folder-on-disk',
    papelizVaultDisplayName: 'Garden',
    syncLocalVaultFiles: createPapelizSyncLocalVaultFiles(desktopTestVault.desktopVaultAdapter),
  })
}

// A new folder in the system's temp folder for each test, made here and never deleted here.
async function setUpDesktopVaultAndPhone(): Promise<{
  testWorld: PapelizSyncTestWorld
  laptopDevice: PapelizSyncTestDevice
  phoneDevice: PapelizSyncTestDevice
  desktopTestVault: DesktopTestVault
}> {
  const desktopVaultFolderPath = await mkdtemp(join(tmpdir(), 'papeliz-sync-desktop-vault-'))
  await writeFile(join(desktopVaultFolderPath, planNoteRelativePath), planNoteText)
  await writeFile(join(desktopVaultFolderPath, shoppingNoteRelativePath), shoppingNoteText)
  await writeFile(join(desktopVaultFolderPath, weekNoteRelativePath), 'monday: water the beds\n')
  await writeFile(join(desktopVaultFolderPath, clearedNoteRelativePath), 'an idea to drop\n')
  await mkdir(join(desktopVaultFolderPath, 'pictures'))
  await writeFile(join(desktopVaultFolderPath, pictureRelativePath), pictureBytes)
  const desktopTestVault: DesktopTestVault = {
    desktopVaultFolderPath,
    desktopVaultAdapter: createPapelizDesktopFolderVaultAdapter(desktopVaultFolderPath, createNodeDesktopFileSystem()),
    detachDesktopVaultFromSync: null,
  }

  const testWorld = new PapelizSyncTestWorld()
  const laptopDevice = testWorld.addTestDevice('Laptop')
  await laptopDevice.startTestEngine()
  attachDesktopTestVault(laptopDevice, desktopTestVault)
  await testWorld.signInTestDevice(laptopDevice)
  expectDone(await laptopDevice.syncEngineCore.nameThisSyncDevice('Laptop'))
  const { papelizSyncVaultId } = expectDone(await laptopDevice.syncEngineCore.turnSyncOnForVault(papelizSyncTestVaultId, { syncVaultEncryptionKind: 'standard' }))
  await testWorld.settleTestWorld()
  const phoneDevice = testWorld.addTestDevice('Phone')
  await testWorld.setUpOtherTestDevice(phoneDevice, 'Phone', papelizSyncVaultId, null)
  expect(phoneDevice.vaultFiles.readVaultNoteText(planNoteRelativePath)).toBe(planNoteText)
  expect(await phoneDevice.vaultFiles.readVaultFileBytes(pictureRelativePath)).toEqual(pictureBytes)
  return { testWorld, laptopDevice, phoneDevice, desktopTestVault }
}

// Papeliz on the laptop stops (closed, or the power went); nothing of the engine runs until it starts again.
function stopLaptopPapeliz(laptopDevice: PapelizSyncTestDevice, desktopTestVault: DesktopTestVault): void {
  desktopTestVault.detachDesktopVaultFromSync?.()
  desktopTestVault.detachDesktopVaultFromSync = null
  laptopDevice.syncEngineCore.stopSyncEngine()
}

// Papeliz starts again on the laptop, with the desktop's answer for how it stopped last time.
async function startLaptopPapelizAgain(testWorld: PapelizSyncTestWorld, laptopDevice: PapelizSyncTestDevice, desktopTestVault: DesktopTestVault, isPreviousRunUnclean: boolean): Promise<void> {
  laptopDevice.syncEngineCore = new PapelizSyncEngineCore(laptopDevice.createEngineEnvironment())
  laptopDevice.syncEngineCore.subscribeToSyncHeldFileEvents((syncHeldFileEvent) => laptopDevice.heldFileEvents.push(syncHeldFileEvent))
  laptopDevice.previousRunStopAtNextStart = { isPreviousRunUnclean, thisRunStartedAt: testWorld.fakeClock.readSyncClockNow() }
  await laptopDevice.startTestEngine()
  attachDesktopTestVault(laptopDevice, desktopTestVault)
  await testWorld.settleTestWorld()
}

// Papeliz's own save of a note on the desktop: written through the vault, kept as Papeliz's own, reported.
async function saveDesktopNoteInPapeliz(laptopDevice: PapelizSyncTestDevice, desktopTestVault: DesktopTestVault, vaultNoteRelativePath: string, vaultNoteText: string): Promise<void> {
  await desktopTestVault.desktopVaultAdapter.writeVaultNoteText(vaultNoteRelativePath, vaultNoteText)
  laptopDevice.testBrowser.ownFileSavesByPath.set(vaultNoteRelativePath, { savedByteLength: new TextEncoder().encode(vaultNoteText).length, savedAt: Date.now() })
  laptopDevice.syncEngineCore.reportSyncVaultFileSaved(papelizSyncTestVaultId, vaultNoteRelativePath)
}

async function listDesktopVaultFileStatsByPath(desktopTestVault: DesktopTestVault): Promise<Map<string, PapelizOwnNoteSaveFileStat>> {
  const desktopVaultFileStats = await createPapelizSyncLocalVaultFiles(desktopTestVault.desktopVaultAdapter).listSyncableVaultFileStats()
  return new Map(desktopVaultFileStats.map(({ vaultFileRelativePath, vaultFileByteLength, vaultFileModifiedAt }) => [vaultFileRelativePath, { vaultFileByteLength, vaultFileModifiedAt }]))
}

// A rename made in Papeliz on the desktop, as the workspace makes it: the vault's files listed before and after the
// vault renames, Papeliz's own save records carried by the app's own rule (papeliz-own-note-saves.ts), then Sync told.
async function renameDesktopNoteInPapeliz(
  laptopDevice: PapelizSyncTestDevice,
  desktopTestVault: DesktopTestVault,
  fromVaultNoteRelativePath: string,
  toVaultNoteRelativePath: string,
): Promise<void> {
  const ownNoteSaveKeyStart = `${papelizSyncTestVaultId}/`
  const ownFileSavesByPath = laptopDevice.testBrowser.ownFileSavesByPath
  const ownNoteSavesByKey = new Map<string, PapelizOwnNoteSave>([...ownFileSavesByPath].map(([vaultNoteRelativePath, ownNoteSave]) => [`${ownNoteSaveKeyStart}${vaultNoteRelativePath}`, ownNoteSave]))
  const fileStatsByPathBeforeRename = await listDesktopVaultFileStatsByPath(desktopTestVault)
  await desktopTestVault.desktopVaultAdapter.renameVaultEntry(fromVaultNoteRelativePath, toVaultNoteRelativePath)
  const fileStatsByPathAfterRename = await listDesktopVaultFileStatsByPath(desktopTestVault)
  const plannedOwnNoteSaveCarries = planPapelizOwnNoteSaveCarries(
    { papelizVaultId: papelizSyncTestVaultId, fromVaultEntryRelativePath: fromVaultNoteRelativePath, ownNoteSavesByKey, fileStatsByPathBeforeRename },
    toVaultNoteRelativePath,
    fileStatsByPathAfterRename,
  )
  for (const [fromOwnNoteSaveKey, toOwnNoteSaveKey, carriedOwnNoteSave] of plannedOwnNoteSaveCarries) {
    ownFileSavesByPath.delete(fromOwnNoteSaveKey.slice(ownNoteSaveKeyStart.length))
    ownFileSavesByPath.set(toOwnNoteSaveKey.slice(ownNoteSaveKeyStart.length), carriedOwnNoteSave)
  }
  laptopDevice.syncEngineCore.reportSyncVaultEntryRenamed(papelizSyncTestVaultId, fromVaultNoteRelativePath, toVaultNoteRelativePath)
}

// Sets a file's last change on the disk, in milliseconds since 1970, fractions kept.
async function setDesktopTestFileModifiedAt(desktopTestVault: DesktopTestVault, vaultFileRelativePath: string, fileModifiedAt: number): Promise<void> {
  const desktopFilePath = join(desktopTestVault.desktopVaultFolderPath, vaultFileRelativePath)
  await utimes(desktopFilePath, fileModifiedAt / 1000, fileModifiedAt / 1000)
}

async function readDesktopVaultFileBytes(desktopTestVault: DesktopTestVault, vaultFileRelativePath: string): Promise<Uint8Array> {
  return new Uint8Array(await readFile(join(desktopTestVault.desktopVaultFolderPath, vaultFileRelativePath)))
}

describe('a desktop folder vault through Sync, with damaged files on the disk', () => {
  it('holds a note zero-filled and a note emptied while Papeliz was closed, never uploads them, and restores and keeps', async () => {
    const { testWorld, laptopDevice, phoneDevice, desktopTestVault } = await setUpDesktopVaultAndPhone()

    // The power goes just after a save: Plan.md comes back its own length in zero bytes, and the cut-off save's
    // own saving file is left beside it. Shopping.md was emptied by another program while Papeliz was closed.
    stopLaptopPapeliz(laptopDevice, desktopTestVault)
    const planNoteByteLength = (await readDesktopVaultFileBytes(desktopTestVault, planNoteRelativePath)).length
    await writeFile(join(desktopTestVault.desktopVaultFolderPath, planNoteRelativePath), new Uint8Array(planNoteByteLength))
    await writeFile(join(desktopTestVault.desktopVaultFolderPath, leftoverSavingFileName), 'the save the power cut stopped\n')
    await writeFile(join(desktopTestVault.desktopVaultFolderPath, shoppingNoteRelativePath), '')
    await startLaptopPapelizAgain(testWorld, laptopDevice, desktopTestVault, true)
    await testWorld.advanceTestWorldBy(10 * 60_000)

    expect(laptopDevice.readTestVaultHeldFiles()).toEqual([
      expect.objectContaining({ vaultFileRelativePath: planNoteRelativePath, syncHeldFileDamageKind: 'zero-filled' }),
      expect.objectContaining({ vaultFileRelativePath: shoppingNoteRelativePath, syncHeldFileDamageKind: 'emptied' }),
    ])
    expect(await laptopDevice.readServiceVaultFileText(planNoteRelativePath)).toBe(planNoteText)
    expect(await laptopDevice.readServiceVaultFileText(shoppingNoteRelativePath)).toBe(shoppingNoteText)
    expect(phoneDevice.vaultFiles.readVaultNoteText(planNoteRelativePath)).toBe(planNoteText)
    expect(phoneDevice.vaultFiles.readVaultNoteText(shoppingNoteRelativePath)).toBe(shoppingNoteText)
    expect(laptopDevice.readTestVaultStatus()).toMatchObject({ syncStatusKind: 'synced' })
    // The cut-off save stays where it was and stays hidden: the vault doesn't list it even with Show Hidden on, and
    // Sync never carries it.
    expect(await readFile(join(desktopTestVault.desktopVaultFolderPath, leftoverSavingFileName), 'utf8')).toBe('the save the power cut stopped\n')
    const listedWithShowHidden = await desktopTestVault.desktopVaultAdapter.listVaultTreeEntries({ isEveryHiddenVaultEntryListed: true })
    expect(listedWithShowHidden.map((vaultTreeEntry) => vaultTreeEntry.vaultEntryRelativePath)).toContain(planNoteRelativePath)
    expect(listedWithShowHidden.map((vaultTreeEntry) => vaultTreeEntry.vaultEntryRelativePath)).not.toContain(leftoverSavingFileName)
    expect((await laptopDevice.listServiceVaultFiles()).map((serviceVaultFile) => serviceVaultFile.vaultFileRelativePath)).not.toContain(leftoverSavingFileName)

    // Other files go on syncing while two are held.
    await saveDesktopNoteInPapeliz(laptopDevice, desktopTestVault, weekNoteRelativePath, 'monday: water the beds\ntuesday: sow the peas\n')
    await testWorld.advanceTestWorldBy(10 * 60_000)
    expect(phoneDevice.vaultFiles.readVaultNoteText(weekNoteRelativePath)).toBe('monday: water the beds\ntuesday: sow the peas\n')
    expect(laptopDevice.readTestVaultHeldFiles()).toHaveLength(2)

    // Restore: the synced text is written back onto the disk, and nothing goes up.
    expectDone(await laptopDevice.syncEngineCore.restoreSyncHeldFile(papelizSyncTestVaultId, planNoteRelativePath))
    await testWorld.advanceTestWorldBy(10 * 60_000)
    expect(new TextDecoder().decode(await readDesktopVaultFileBytes(desktopTestVault, planNoteRelativePath))).toBe(planNoteText)
    expect(await laptopDevice.readServiceVaultFileText(planNoteRelativePath)).toBe(planNoteText)
    expect(laptopDevice.readTestVaultHeldFiles()).toEqual([expect.objectContaining({ vaultFileRelativePath: shoppingNoteRelativePath })])

    // Keep: the empty note is what the person wants; it syncs, and the phone empties too.
    expectDone(await laptopDevice.syncEngineCore.keepSyncHeldFileAsItIs(papelizSyncTestVaultId, shoppingNoteRelativePath))
    await testWorld.advanceTestWorldBy(10 * 60_000)
    expect(laptopDevice.readTestVaultHeldFiles()).toEqual([])
    expect(await laptopDevice.readServiceVaultFileText(shoppingNoteRelativePath)).toBe('')
    expect(phoneDevice.vaultFiles.readVaultNoteText(shoppingNoteRelativePath)).toBe('')
    expect((await readDesktopVaultFileBytes(desktopTestVault, shoppingNoteRelativePath)).length).toBe(0)
    expect(laptopDevice.heldFileEvents.map((syncHeldFileEvent) => syncHeldFileEvent.syncHeldFileEventKind)).toEqual(['file-held', 'file-held', 'held-file-let-go', 'held-file-let-go'])
    // Still beside Plan.md after the restore wrote over it.
    expect(await readFile(join(desktopTestVault.desktopVaultFolderPath, leftoverSavingFileName), 'utf8')).toBe('the save the power cut stopped\n')
  })

  it('restores a zero-filled picture on the disk by downloading it again', async () => {
    const { testWorld, laptopDevice, phoneDevice, desktopTestVault } = await setUpDesktopVaultAndPhone()
    stopLaptopPapeliz(laptopDevice, desktopTestVault)
    await writeFile(join(desktopTestVault.desktopVaultFolderPath, pictureRelativePath), new Uint8Array(pictureBytes.length))
    await startLaptopPapelizAgain(testWorld, laptopDevice, desktopTestVault, true)
    await testWorld.advanceTestWorldBy(10 * 60_000)
    expect(laptopDevice.readTestVaultHeldFiles()).toEqual([expect.objectContaining({ vaultFileRelativePath: pictureRelativePath, syncHeldFileDamageKind: 'zero-filled' })])
    expect(await phoneDevice.vaultFiles.readVaultFileBytes(pictureRelativePath)).toEqual(pictureBytes)

    expectDone(await laptopDevice.syncEngineCore.restoreSyncHeldFile(papelizSyncTestVaultId, pictureRelativePath))
    await testWorld.advanceTestWorldBy(10 * 60_000)
    expect(await readDesktopVaultFileBytes(desktopTestVault, pictureRelativePath)).toEqual(pictureBytes)
    expect(laptopDevice.readTestVaultHeldFiles()).toEqual([])
    expect(await phoneDevice.vaultFiles.readVaultFileBytes(pictureRelativePath)).toEqual(pictureBytes)
  })

  // The desktop's listing gives no file times; an empty file's comes from a stat, so Papeliz's own empty save
  // still counts for it.
  it('syncs a note cleared in Papeliz on the desktop as any change', async () => {
    const { testWorld, laptopDevice, phoneDevice, desktopTestVault } = await setUpDesktopVaultAndPhone()
    await saveDesktopNoteInPapeliz(laptopDevice, desktopTestVault, clearedNoteRelativePath, '')
    await testWorld.advanceTestWorldBy(10 * 60_000)
    expect(laptopDevice.readTestVaultHeldFiles()).toEqual([])
    expect(await laptopDevice.readServiceVaultFileText(clearedNoteRelativePath)).toBe('')
    expect(phoneDevice.vaultFiles.readVaultNoteText(clearedNoteRelativePath)).toBe('')

    // Cleared while Sync wasn't running (closed cleanly before it reported): still synced at the next start.
    await saveDesktopNoteInPapeliz(laptopDevice, desktopTestVault, weekNoteRelativePath, 'a week to clear\n')
    await testWorld.advanceTestWorldBy(10 * 60_000)
    stopLaptopPapeliz(laptopDevice, desktopTestVault)
    await desktopTestVault.desktopVaultAdapter.writeVaultNoteText(weekNoteRelativePath, '')
    laptopDevice.testBrowser.ownFileSavesByPath.set(weekNoteRelativePath, { savedByteLength: 0, savedAt: Date.now() })
    await startLaptopPapelizAgain(testWorld, laptopDevice, desktopTestVault, false)
    await testWorld.advanceTestWorldBy(10 * 60_000)
    expect(laptopDevice.readTestVaultHeldFiles()).toEqual([])
    expect(await laptopDevice.readServiceVaultFileText(weekNoteRelativePath)).toBe('')
    expect(phoneDevice.vaultFiles.readVaultNoteText(weekNoteRelativePath)).toBe('')
  })

  // Two clocks: the save's time is Date.now() just after the write, in whole milliseconds; the file's comes from
  // the disk, cut down to whole milliseconds. A write that fell inside the save's own millisecond reads as equal.
  it('counts Papeliz’s own empty save when the file’s last change falls in the same millisecond', async () => {
    const { testWorld, laptopDevice, phoneDevice, desktopTestVault } = await setUpDesktopVaultAndPhone()
    expectDone(await laptopDevice.syncEngineCore.setSyncVaultSyncMode(papelizSyncTestVaultId, 'when-pressed'))
    await saveDesktopNoteInPapeliz(laptopDevice, desktopTestVault, clearedNoteRelativePath, '')
    const ownEmptySave = laptopDevice.testBrowser.ownFileSavesByPath.get(clearedNoteRelativePath)!
    await setDesktopTestFileModifiedAt(desktopTestVault, clearedNoteRelativePath, ownEmptySave.savedAt + 0.6)
    // The disk keeps the fraction, so the stat really cuts it down.
    expect((await stat(join(desktopTestVault.desktopVaultFolderPath, clearedNoteRelativePath))).mtimeMs).toBeGreaterThan(ownEmptySave.savedAt)

    expectDone(await laptopDevice.syncEngineCore.syncVaultNow(papelizSyncTestVaultId))
    await testWorld.advanceTestWorldBy(10 * 60_000)
    expect(laptopDevice.readTestVaultHeldFiles()).toEqual([])
    expect(await laptopDevice.readServiceVaultFileText(clearedNoteRelativePath)).toBe('')
    expect(phoneDevice.vaultFiles.readVaultNoteText(clearedNoteRelativePath)).toBe('')
  })

  // A rename on the desktop keeps the file's last change, so the record carried to the new path still counts.
  it('syncs a note cleared in Papeliz, then renamed in Papeliz before it went up', async () => {
    const { testWorld, laptopDevice, phoneDevice, desktopTestVault } = await setUpDesktopVaultAndPhone()
    const renamedClearedNoteRelativePath = 'Dropped Ideas.md'
    expectDone(await laptopDevice.syncEngineCore.setSyncVaultSyncMode(papelizSyncTestVaultId, 'when-pressed'))
    await saveDesktopNoteInPapeliz(laptopDevice, desktopTestVault, clearedNoteRelativePath, '')
    await testWorld.advanceTestWorldBy(60_000)
    await renameDesktopNoteInPapeliz(laptopDevice, desktopTestVault, clearedNoteRelativePath, renamedClearedNoteRelativePath)
    expect(laptopDevice.testBrowser.ownFileSavesByPath.has(clearedNoteRelativePath)).toBe(false)
    expect(laptopDevice.testBrowser.ownFileSavesByPath.get(renamedClearedNoteRelativePath)).toMatchObject({ savedByteLength: 0 })

    expectDone(await laptopDevice.syncEngineCore.syncVaultNow(papelizSyncTestVaultId))
    await testWorld.advanceTestWorldBy(10 * 60_000)
    expect(laptopDevice.readTestVaultHeldFiles()).toEqual([])
    expect(await laptopDevice.readServiceVaultFileText(renamedClearedNoteRelativePath)).toBe('')
    expect(await laptopDevice.readServiceVaultFileText(clearedNoteRelativePath)).toBeNull()
    expect(phoneDevice.vaultFiles.readVaultNoteText(renamedClearedNoteRelativePath)).toBe('')
    expect(phoneDevice.vaultFiles.readVaultNoteText(clearedNoteRelativePath)).toBeNull()
  })

  it('holds a note another program emptied after Papeliz’s own empty save of it', async () => {
    const { testWorld, laptopDevice, phoneDevice, desktopTestVault } = await setUpDesktopVaultAndPhone()
    // Monday: cleared in Papeliz, and synced.
    await saveDesktopNoteInPapeliz(laptopDevice, desktopTestVault, clearedNoteRelativePath, '')
    await testWorld.advanceTestWorldBy(10 * 60_000)
    expect(await laptopDevice.readServiceVaultFileText(clearedNoteRelativePath)).toBe('')
    const ownEmptySave = laptopDevice.testBrowser.ownFileSavesByPath.get(clearedNoteRelativePath)!
    // Tuesday: the phone's new text comes down onto the disk.
    phoneDevice.typeInTestNote(clearedNoteRelativePath, 'a better idea\n')
    await testWorld.advanceTestWorldBy(10 * 60_000)
    expect(new TextDecoder().decode(await readDesktopVaultFileBytes(desktopTestVault, clearedNoteRelativePath))).toBe('a better idea\n')
    // Wednesday: another program empties it while Papeliz is closed.
    stopLaptopPapeliz(laptopDevice, desktopTestVault)
    await writeFile(join(desktopTestVault.desktopVaultFolderPath, clearedNoteRelativePath), '')
    await setDesktopTestFileModifiedAt(desktopTestVault, clearedNoteRelativePath, ownEmptySave.savedAt + 2 * 86_400_000)
    await startLaptopPapelizAgain(testWorld, laptopDevice, desktopTestVault, false)
    await testWorld.advanceTestWorldBy(10 * 60_000)

    expect(laptopDevice.readTestVaultHeldFiles()).toEqual([expect.objectContaining({ vaultFileRelativePath: clearedNoteRelativePath, syncHeldFileDamageKind: 'emptied' })])
    expect(await laptopDevice.readServiceVaultFileText(clearedNoteRelativePath)).toBe('a better idea\n')
    expect(phoneDevice.vaultFiles.readVaultNoteText(clearedNoteRelativePath)).toBe('a better idea\n')
  })
})

// The notes to check, on the real engine: what the app shows for the files Sync holds on a desktop vault.
describe('the notes to check, from the real Sync engine on a desktop folder vault', () => {
  it('brings a zero-byte note back by itself, asks about an emptied one, and shows nothing for a note cleared in Papeliz', async () => {
    usePapelizNoteChecksStore.setState(papelizNoteChecksFirstState, true)
    forgetPapelizNoteChecksSyncEngineForTests()
    const { testWorld, laptopDevice, phoneDevice, desktopTestVault } = await setUpDesktopVaultAndPhone()
    stopLaptopPapeliz(laptopDevice, desktopTestVault)
    const planNoteByteLength = (await readDesktopVaultFileBytes(desktopTestVault, planNoteRelativePath)).length
    await writeFile(join(desktopTestVault.desktopVaultFolderPath, planNoteRelativePath), new Uint8Array(planNoteByteLength))
    await writeFile(join(desktopTestVault.desktopVaultFolderPath, shoppingNoteRelativePath), '')
    await startLaptopPapelizAgain(testWorld, laptopDevice, desktopTestVault, true)
    const stopFollowingHeldFiles = startPapelizNoteChecksForSyncHeldFiles(laptopDevice.syncEngineCore)
    await testWorld.advanceTestWorldBy(10 * 60_000)

    // Plan.md is back on the disk as the phone has it, without asking; it tells, and isn't counted.
    await vi.waitFor(async () => expect(new TextDecoder().decode(await readDesktopVaultFileBytes(desktopTestVault, planNoteRelativePath))).toBe(planNoteText))
    await testWorld.advanceTestWorldBy(10 * 60_000)
    expect(laptopDevice.readTestVaultHeldFiles()).toEqual([expect.objectContaining({ vaultFileRelativePath: shoppingNoteRelativePath, syncHeldFileDamageKind: 'emptied' })])
    await vi.waitFor(() =>
      expect(listPapelizNoteChecks(usePapelizNoteChecksStore.getState(), papelizSyncTestVaultId).map(({ vaultFileRelativePath, noteCheckKind }) => [vaultFileRelativePath, noteCheckKind])).toEqual([
        [planNoteRelativePath, 'brought-back-after-power-cut'],
        [shoppingNoteRelativePath, 'emptied-by-another-app'],
      ]),
    )
    expect(listPapelizNotesWaitingForChoice(usePapelizNoteChecksStore.getState(), papelizSyncTestVaultId)).toEqual([shoppingNoteRelativePath])
    expect(findPapelizNoteCheckFileListLabelKind(usePapelizNoteChecksStore.getState(), papelizSyncTestVaultId, planNoteRelativePath)).toBe('brought-back')
    expect(findPapelizNoteCheckFileListLabelKind(usePapelizNoteChecksStore.getState(), papelizSyncTestVaultId, shoppingNoteRelativePath)).toBe('waiting-for-choice')
    expect(laptopDevice.heldFileEvents.filter((syncHeldFileEvent) => syncHeldFileEvent.syncHeldFileEventKind === 'held-file-let-go')).toEqual([
      expect.objectContaining({ vaultFileRelativePath: planNoteRelativePath, syncHeldFileOutcome: 'restored' }),
    ])

    // A note cleared in Papeliz syncs, and shows nothing.
    await saveDesktopNoteInPapeliz(laptopDevice, desktopTestVault, clearedNoteRelativePath, '')
    await testWorld.advanceTestWorldBy(10 * 60_000)
    expect(phoneDevice.vaultFiles.readVaultNoteText(clearedNoteRelativePath)).toBe('')
    expect(findPapelizNoteCheckFileListLabelKind(usePapelizNoteChecksStore.getState(), papelizSyncTestVaultId, clearedNoteRelativePath)).toBeNull()

    // Get It Back brings Shopping.md back on the disk, and nothing waits any more.
    await getPapelizHeldNoteBack(papelizSyncTestVaultId, shoppingNoteRelativePath)
    await testWorld.advanceTestWorldBy(10 * 60_000)
    expect(new TextDecoder().decode(await readDesktopVaultFileBytes(desktopTestVault, shoppingNoteRelativePath))).toBe(shoppingNoteText)
    await vi.waitFor(() => expect(listPapelizNotesWaitingForChoice(usePapelizNoteChecksStore.getState(), papelizSyncTestVaultId)).toEqual([]))
    stopFollowingHeldFiles()
  })
})
