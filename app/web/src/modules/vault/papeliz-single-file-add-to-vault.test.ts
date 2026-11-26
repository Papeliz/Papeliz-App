import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PapelizDesktopFolderPickAnswer, PapelizDesktopPlatform } from '../desktop/papeliz-desktop-platform-contract'
import { usePapelizDesktopPlatformStore } from '../desktop/papeliz-desktop-platform-store'
import { createPapelizDesktopFolderVaultAdapter } from './papeliz-desktop-folder-vault-adapter'
import { PapelizFakeDesktopFileSystem } from './papeliz-fake-desktop-file-system.test-support'
import { pickAndOpenPapelizVaultFolder } from './papeliz-open-vault'
import { listPapelizRecentVaults } from './papeliz-recent-vaults'
import { copyPapelizSingleFileIntoRecentVault, editPapelizSingleFileWhereItIs } from './papeliz-single-file-add-to-vault'
import { PapelizSingleFileReadOnlyVaultAdapter } from './papeliz-single-file-read-only-vault-adapter'
import { changePapelizVaultToEndToEnd, makePapelizEndToEndVault } from './papeliz-vault-encryption'
import { usePapelizVaultEncryptionDeviceStoreForTests, type PapelizRecentVaultEncryptionKindRecord } from './papeliz-vault-encryption-device-store'
import { buildPapelizVaultEncryptionChangeLockName } from './papeliz-vault-encryption-kind-change'
import { usePapelizVaultArgon2idSettingsForTests } from './papeliz-vault-encryption-passphrase-key'

// Edit It Where It Is, in Papeliz for Windows against a stand-in native side: the picked folder opens as every open
// does. It waits while a change of the vault's encryption runs in another window, and an End-to-end folder asks for its
// Unlock rather than opening as plain.

// The browser's IndexedDB, as plain maps: one per store, every row keyed by its vault id.
const testBrowserDatabaseStores = vi.hoisted(() => new Map<string, Map<string, Record<string, unknown>>>())

vi.mock('../browser-database/papeliz-browser-database', async (importOriginal) => {
  const originalBrowserDatabaseModule = await importOriginal<typeof import('../browser-database/papeliz-browser-database')>()
  const readTestStore = (objectStoreName: string) => {
    if (!testBrowserDatabaseStores.has(objectStoreName)) testBrowserDatabaseStores.set(objectStoreName, new Map())
    return testBrowserDatabaseStores.get(objectStoreName)!
  }
  return {
    ...originalBrowserDatabaseModule,
    isPapelizBrowserDatabaseAvailable: () => true,
    readPapelizBrowserDatabaseRecord: async (objectStoreName: string, storedRecordKey: string) => {
      const storedRecord = readTestStore(objectStoreName).get(storedRecordKey)
      return storedRecord === undefined ? undefined : { ...storedRecord }
    },
    readAllPapelizBrowserDatabaseRecords: async (objectStoreName: string) => [...readTestStore(objectStoreName).values()].map((storedRecord) => ({ ...storedRecord })),
    putPapelizBrowserDatabaseRecord: async (objectStoreName: string, storedRecord: Record<string, unknown>) => {
      readTestStore(objectStoreName).set(String(storedRecord.papelizVaultId), { ...storedRecord })
    },
    deletePapelizBrowserDatabaseRecord: async (objectStoreName: string, storedRecordKey: string) => {
      readTestStore(objectStoreName).delete(storedRecordKey)
    },
  }
})

const desktopTestHomeFolderPath = 'C:\\Users\\Ada'
const launchFolderPath = 'C:\\Users\\Ada\\Launch'
const meetingNotesFileText = '# Launch review\n\nWe walked through the launch build.\n'
const testVaultPassphrase = 'maple river cloud lantern'

function createTestDesktopPlatform() {
  const fakeDesktopFileSystem = new PapelizFakeDesktopFileSystem([desktopTestHomeFolderPath])
  const queuedDesktopFolderPickAnswers: PapelizDesktopFolderPickAnswer[] = []
  const papelizDesktopPlatform: Pick<
    PapelizDesktopPlatform,
    'desktopFileSystem' | 'pickDesktopFolder' | 'readDesktopVaultFolderStates' | 'rememberDesktopVaultFolderPath' | 'forgetDesktopVaultFolderPath'
  > = {
    desktopFileSystem: fakeDesktopFileSystem,
    pickDesktopFolder: async () => queuedDesktopFolderPickAnswers.shift() ?? { desktopFolderPickAnswer: 'cancelled' },
    readDesktopVaultFolderStates: async (desktopVaultFolderPaths) => desktopVaultFolderPaths.map(() => 'remembered'),
    rememberDesktopVaultFolderPath: async () => undefined,
    forgetDesktopVaultFolderPath: async () => undefined,
  }
  // One window: no other window ever shows the vault.
  usePapelizDesktopPlatformStore.setState({
    papelizDesktopPlatform: { ...papelizDesktopPlatform, desktopWindow: { bringForwardDesktopWindowWithVault: async () => false } } as unknown as PapelizDesktopPlatform,
  })
  const pickLaunchFolderNext = () => queuedDesktopFolderPickAnswers.push({ desktopFolderPickAnswer: 'picked', pickedDesktopFolderPath: launchFolderPath })
  return { fakeDesktopFileSystem, pickLaunchFolderNext }
}

// meeting-notes.md, opened on its own from the Launch folder.
function openMeetingNotesOnItsOwn() {
  return new PapelizSingleFileReadOnlyVaultAdapter({
    singleFileName: 'meeting-notes.md',
    singleFileWholePath: `${launchFolderPath}\\meeting-notes.md`,
    readSingleFileText: async () => meetingNotesFileText,
  })
}

beforeEach(() => {
  testBrowserDatabaseStores.clear()
  usePapelizVaultArgon2idSettingsForTests({ argon2idMemoryKibibytes: 64, argon2idPassCount: 1, argon2idParallelism: 1 })
  const recentKindRecords = new Map<string, PapelizRecentVaultEncryptionKindRecord>()
  usePapelizVaultEncryptionDeviceStoreForTests(
    {
      readRememberedVaultEncryptionKeyRecord: async () => undefined,
      putRememberedVaultEncryptionKeyRecord: async () => undefined,
      deleteRememberedVaultEncryptionKeyRecord: async () => undefined,
      readAllRecentVaultEncryptionKindRecords: async () => [...recentKindRecords.values()],
      putRecentVaultEncryptionKindRecord: async (recentKindRecord) => void recentKindRecords.set(recentKindRecord.papelizVaultId, recentKindRecord),
    },
    null,
  )
})

afterEach(() => {
  usePapelizDesktopPlatformStore.setState({ papelizDesktopPlatform: null })
  usePapelizVaultArgon2idSettingsForTests(null)
  usePapelizVaultEncryptionDeviceStoreForTests(null)
})

describe('Edit It Where It Is opens the folder as every open does', () => {
  it('opens nothing when the folder is an End-to-end vault, and asks for its Unlock first', async () => {
    const { fakeDesktopFileSystem, pickLaunchFolderNext } = createTestDesktopPlatform()
    fakeDesktopFileSystem.addFakeDesktopFiles(launchFolderPath, {})
    const madeEndToEndVault = await makePapelizEndToEndVault({
      newVaultOpenVault: {
        papelizVaultId: 'launch-vault',
        papelizVaultDisplayName: 'Launch',
        papelizVaultAdapter: createPapelizDesktopFolderVaultAdapter(launchFolderPath, fakeDesktopFileSystem),
      },
      vaultPassphrase: testVaultPassphrase,
    })
    expect(madeEndToEndVault.endToEndVaultUnlockOutcome).toBe('unlocked')
    // A file put in its folder from outside, opened on its own.
    fakeDesktopFileSystem.addFakeDesktopFiles(launchFolderPath, { 'meeting-notes.md': meetingNotesFileText })
    pickLaunchFolderNext()
    expect(await editPapelizSingleFileWhereItIs(openMeetingNotesOnItsOwn())).toEqual({
      openVaultOutcome: 'failed',
      openVaultFailureMessage: 'Couldn’t edit meeting-notes.md in “Launch”. Unlock it from Recent Vaults first, then try again.',
    })
  })

  it('waits while a change of the folder’s vault runs in another window, then opens it', async () => {
    const { fakeDesktopFileSystem, pickLaunchFolderNext } = createTestDesktopPlatform()
    fakeDesktopFileSystem.addFakeDesktopFiles(launchFolderPath, { 'meeting-notes.md': meetingNotesFileText })
    // The folder is a vault this device knows, so it keeps its ID.
    pickLaunchFolderNext()
    const knownVaultOpenResult = await pickAndOpenPapelizVaultFolder()
    if (knownVaultOpenResult.openVaultOutcome !== 'opened') throw new Error(`The Launch folder didn’t open: ${knownVaultOpenResult.openVaultOutcome}`)
    const launchVaultId = knownVaultOpenResult.papelizOpenVault.papelizVaultId
    knownVaultOpenResult.papelizOpenVault.papelizVaultAdapter.closeVaultAdapter?.()

    // Another window's change of it holds its lock.
    let endOtherWindowChange: () => void = () => undefined
    await new Promise<void>((resolveLockHeld) => {
      void navigator.locks.request(buildPapelizVaultEncryptionChangeLockName(launchVaultId), () => {
        resolveLockHeld()
        return new Promise<void>((resolveOtherWindowChange) => {
          endOtherWindowChange = resolveOtherWindowChange
        })
      })
    })
    pickLaunchFolderNext()
    const editWhereItIs = editPapelizSingleFileWhereItIs(openMeetingNotesOnItsOwn())
    try {
      const editWhereItIsSoon = await Promise.race([editWhereItIs.then(() => 'opened'), new Promise((resolveLater) => setTimeout(() => resolveLater('still waiting'), 100))])
      expect(editWhereItIsSoon).toBe('still waiting')
    } finally {
      endOtherWindowChange()
    }
    expect(await editWhereItIs).toMatchObject({ singleFileAddToVaultOutcome: 'opened', vaultNoteRelativePath: 'meeting-notes.md' })
  })
})

describe('Add a Copy writes while no change of the vault can start', () => {
  it('reads the vault again before it writes the copy, so a change that started after the open writes no plain copy into it', async () => {
    const { fakeDesktopFileSystem, pickLaunchFolderNext } = createTestDesktopPlatform()
    fakeDesktopFileSystem.addFakeDesktopFiles(launchFolderPath, { 'Plan.md': '# Plan\n' })
    pickLaunchFolderNext()
    const knownVaultOpenResult = await pickAndOpenPapelizVaultFolder()
    if (knownVaultOpenResult.openVaultOutcome !== 'opened') throw new Error(`The Launch folder didn’t open: ${knownVaultOpenResult.openVaultOutcome}`)
    const launchVaultId = knownVaultOpenResult.papelizOpenVault.papelizVaultId
    knownVaultOpenResult.papelizOpenVault.papelizVaultAdapter.closeVaultAdapter?.()
    const launchRecentVault = (await listPapelizRecentVaults(false)).find((recentVault) => recentVault.papelizVaultId === launchVaultId)!

    // Another window starts changing the vault to End-to-end just after Add a Copy's open has read it.
    const browserLockManager = navigator.locks as unknown as { request: (...lockRequestArguments: unknown[]) => Promise<unknown> }
    const requestLockAsBuilt = browserLockManager.request.bind(browserLockManager)
    let isOtherWindowChangeRun = false
    browserLockManager.request = async (...lockRequestArguments: unknown[]) => {
      const lockRequestResult = await requestLockAsBuilt(...lockRequestArguments)
      const [requestedLockName, requestedLockOptions] = lockRequestArguments as [string, { mode?: string } | undefined]
      if (requestedLockName === buildPapelizVaultEncryptionChangeLockName(launchVaultId) && requestedLockOptions?.mode === 'shared' && !isOtherWindowChangeRun) {
        isOtherWindowChangeRun = true
        const otherWindowChange = await changePapelizVaultToEndToEnd({
          standardVaultAdapter: createPapelizDesktopFolderVaultAdapter(launchFolderPath, fakeDesktopFileSystem),
          papelizVaultId: launchVaultId,
          vaultPassphrase: testVaultPassphrase,
        })
        expect(otherWindowChange.vaultEncryptionKindChangeOutcome).toBe('changed')
      }
      return lockRequestResult
    }
    try {
      const meetingNotesFromDownloads = new PapelizSingleFileReadOnlyVaultAdapter({
        singleFileName: 'meeting-notes.md',
        singleFileWholePath: `${desktopTestHomeFolderPath}\\Downloads\\meeting-notes.md`,
        readSingleFileText: async () => meetingNotesFileText,
      })
      expect(await copyPapelizSingleFileIntoRecentVault(meetingNotesFromDownloads, launchRecentVault)).toEqual({
        openVaultOutcome: 'failed',
        openVaultFailureMessage: 'Couldn’t copy into “Launch”. Unlock it from Recent Vaults first, then try again.',
      })
    } finally {
      browserLockManager.request = requestLockAsBuilt
    }
    expect(isOtherWindowChangeRun).toBe(true)
    expect(Object.keys(fakeDesktopFileSystem.readFakeDesktopFolder(launchFolderPath))).not.toContain('meeting-notes.md')
  })
})
