import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  listPapelizNoteRecoveryDraftsOfVault,
  writePapelizNoteRecoveryDraft,
} from '../workspace/papeliz-note-recovery-drafts'
import {
  createPapelizBrowserVault,
  deletePapelizBrowserVault,
  findPapelizBrowserVaultNameProblem,
  listPapelizBrowserVaults,
  openPapelizBrowserVault,
  pickFreePapelizBrowserVaultName,
  readPapelizBrowserVaultRecord,
  renameOpenPapelizBrowserVault,
  renamePapelizBrowserVault,
  setPapelizBrowserVaultHidden,
} from './papeliz-browser-vaults'
import { createPapelizFakeBrowserVaultEnvironment, getPapelizFakeBrowserVaultFolder } from './papeliz-fake-browser-vault-environment.test-support'
import { readPapelizFakeVaultFolder } from './papeliz-fake-file-system-access.test-support'
import {
  isPapelizVaultEncryptionKeyRemembered,
  readPapelizRecentVaultEncryptionKindRecords,
  recordPapelizRecentVaultEncryptionKind,
  rememberPapelizVaultEncryptionKeyBytes,
  usePapelizVaultEncryptionDeviceStoreForTests,
  type PapelizRecentVaultEncryptionKindRecord,
  type PapelizRememberedVaultEncryptionKeyRecord,
  type PapelizVaultEncryptionDeviceRecordStore,
} from './papeliz-vault-encryption-device-store'
import {
  createPapelizEncryptedVaultId,
} from './papeliz-vault-encryption-format'
import {
  createPapelizVaultEncryptionRandomBytes,
  encodePapelizVaultEncryptionBase64Url,
  papelizVaultEncryptionAesGcmNonceByteLength,
  papelizVaultEncryptionSymmetricKeyByteLength,
} from './papeliz-vault-encryption-primitives'
import {
  papelizVaultEncryptionSettingsFileFormatVersion,
  papelizVaultEncryptionSettingsFileName,
} from './papeliz-vault-encryption-settings-file'
import { papelizVaultArgon2idSaltByteLength, papelizVaultKeyWrapFormat } from './papeliz-vault-encryption-passphrase-key'
import { pickVaultCaseOnlyRenameTemporaryName } from './papeliz-vault-folder-adapter-rules'
import { papelizVaultSettingsFolderName } from './papeliz-vault-relative-paths'

function createTestVaultEncryptionDeviceRecordStore(): PapelizVaultEncryptionDeviceRecordStore {
  const rememberedKeyRecordsByEncryptedVaultId = new Map<string, PapelizRememberedVaultEncryptionKeyRecord>()
  const recentVaultKindRecordsByVaultId = new Map<string, PapelizRecentVaultEncryptionKindRecord>()
  return {
    readRememberedVaultEncryptionKeyRecord: async (papelizEncryptedVaultId) => rememberedKeyRecordsByEncryptedVaultId.get(papelizEncryptedVaultId),
    putRememberedVaultEncryptionKeyRecord: async (rememberedKeyRecord) => {
      rememberedKeyRecordsByEncryptedVaultId.set(rememberedKeyRecord.papelizEncryptedVaultId, rememberedKeyRecord)
    },
    deleteRememberedVaultEncryptionKeyRecord: async (papelizEncryptedVaultId) => {
      rememberedKeyRecordsByEncryptedVaultId.delete(papelizEncryptedVaultId)
    },
    readAllRecentVaultEncryptionKindRecords: async () => [...recentVaultKindRecordsByVaultId.values()],
    putRecentVaultEncryptionKindRecord: async (recentVaultKindRecord) => {
      recentVaultKindRecordsByVaultId.set(recentVaultKindRecord.papelizVaultId, recentVaultKindRecord)
    },
    deleteRecentVaultEncryptionKindRecord: async (papelizVaultId) => {
      recentVaultKindRecordsByVaultId.delete(papelizVaultId)
    },
  }
}

const testBrowserDatabaseStores = vi.hoisted(() => new Map<string, Map<string, Record<string, unknown>>>())
vi.mock('../browser-database/papeliz-browser-database', async (importOriginal) => {
  const originalBrowserDatabaseModule = await importOriginal<typeof import('../browser-database/papeliz-browser-database')>()
  const readTestObjectStore = (objectStoreName: string) => {
    if (!testBrowserDatabaseStores.has(objectStoreName)) testBrowserDatabaseStores.set(objectStoreName, new Map())
    return testBrowserDatabaseStores.get(objectStoreName)!
  }
  return {
    ...originalBrowserDatabaseModule,
    isPapelizBrowserDatabaseAvailable: () => true,
    readPapelizBrowserDatabaseRecord: async (objectStoreName: string, storedRecordKey: string) => {
      const storedRecord = readTestObjectStore(objectStoreName).get(storedRecordKey)
      return storedRecord === undefined ? undefined : { ...storedRecord }
    },
    readAllPapelizBrowserDatabaseRecords: async (objectStoreName: string) =>
      [...readTestObjectStore(objectStoreName).values()].map((storedRecord) => ({ ...storedRecord })),
    putPapelizBrowserDatabaseRecord: async (objectStoreName: string, storedRecord: Record<string, unknown>) => {
      const storedRecordKey = String(storedRecord.noteRecoveryDraftKey ?? storedRecord.papelizVaultId)
      readTestObjectStore(objectStoreName).set(storedRecordKey, { ...storedRecord })
    },
    deletePapelizBrowserDatabaseRecord: async (objectStoreName: string, storedRecordKey: string) => {
      readTestObjectStore(objectStoreName).delete(storedRecordKey)
    },
  }
})

beforeEach(() => {
  testBrowserDatabaseStores.clear()
})

afterEach(() => {
  usePapelizVaultEncryptionDeviceStoreForTests(null)
})

describe('the list of browser vaults', () => {
  it('makes a vault: a folder named by its id, its name in .papeliz/, and a row', async () => {
    const { browserVaultEnvironment, fakeOriginPrivateFileSystemRoot, fakeBrowserVaultRecordsById } = createPapelizFakeBrowserVaultEnvironment()
    const browserVaultRecord = await createPapelizBrowserVault('  Field Notes ', browserVaultEnvironment)
    expect(browserVaultRecord).toMatchObject({
      papelizVaultDisplayName: 'Field Notes',
      papelizVaultHiddenAt: null,
      papelizBrowserVaultLastBackupAt: null,
      papelizBrowserVaultBackupReminderOn: true,
      papelizBrowserVaultBackupReminderIntervalMinutes: 30,
    })
    expect(fakeBrowserVaultRecordsById.get(browserVaultRecord.papelizVaultId)).toEqual(browserVaultRecord)
    const originPrivateFileSystemContents = await readPapelizFakeVaultFolder(fakeOriginPrivateFileSystemRoot)
    expect(Object.keys(originPrivateFileSystemContents)).toEqual([
      'papeliz-browser-vaults/',
      `papeliz-browser-vaults/${browserVaultRecord.papelizVaultId}/`,
      `papeliz-browser-vaults/${browserVaultRecord.papelizVaultId}/.papeliz/`,
      `papeliz-browser-vaults/${browserVaultRecord.papelizVaultId}/.papeliz/browser-vault.json`,
    ])
  })

  it('refuses a name another browser vault has, ignoring case, and names that can’t be a folder', async () => {
    const { browserVaultEnvironment } = createPapelizFakeBrowserVaultEnvironment()
    await createPapelizBrowserVault('Field Notes', browserVaultEnvironment)
    await expect(createPapelizBrowserVault('field notes', browserVaultEnvironment)).rejects.toThrow('Name Taken')
    await expect(createPapelizBrowserVault('a/b', browserVaultEnvironment)).rejects.toThrow('Has A Blocked Character')
    await expect(createPapelizBrowserVault('   ', browserVaultEnvironment)).rejects.toThrow('Name Empty')
    expect(findPapelizBrowserVaultNameProblem('x'.repeat(81), [])).toBe('Name Too Long')
    const browserVaultRecords = await listPapelizBrowserVaults(browserVaultEnvironment)
    expect(pickFreePapelizBrowserVaultName('Field Notes', browserVaultRecords)).toBe('Field Notes 2')
    expect(pickFreePapelizBrowserVaultName('Recipes', browserVaultRecords)).toBe('Recipes')
  })

  it('lists the most recently opened first, and opening one brings it back from the Hidden list', async () => {
    const { browserVaultEnvironment, fakeClock } = createPapelizFakeBrowserVaultEnvironment()
    const fieldNotesRecord = await createPapelizBrowserVault('Field Notes', browserVaultEnvironment)
    fakeClock.fakeCurrentTime += 1000
    await createPapelizBrowserVault('Recipes', browserVaultEnvironment)
    expect((await listPapelizBrowserVaults(browserVaultEnvironment)).map((browserVaultRecord) => browserVaultRecord.papelizVaultDisplayName)).toEqual(['Recipes', 'Field Notes'])
    await setPapelizBrowserVaultHidden(fieldNotesRecord, true, browserVaultEnvironment)
    expect((await readPapelizBrowserVaultRecord(fieldNotesRecord.papelizVaultId, browserVaultEnvironment))?.papelizVaultHiddenAt).toBe(fakeClock.fakeCurrentTime)
    fakeClock.fakeCurrentTime += 1000
    const openVaultResult = await openPapelizBrowserVault(fieldNotesRecord, browserVaultEnvironment)
    expect(openVaultResult.openVaultOutcome).toBe('opened')
    const listedBrowserVaultRecords = await listPapelizBrowserVaults(browserVaultEnvironment)
    expect(listedBrowserVaultRecords.map((browserVaultRecord) => browserVaultRecord.papelizVaultDisplayName)).toEqual(['Field Notes', 'Recipes'])
    expect(listedBrowserVaultRecords[0]?.papelizVaultHiddenAt).toBeNull()
    if (openVaultResult.openVaultOutcome === 'opened') openVaultResult.papelizOpenVault.papelizVaultAdapter.closeVaultAdapter?.()
  })

  it('lists a vault whose row went missing from its own .papeliz/browser-vault.json, and drops a row whose folder is gone', async () => {
    const { browserVaultEnvironment, fakeOriginPrivateFileSystemRoot, fakeBrowserVaultRecordsById } = createPapelizFakeBrowserVaultEnvironment()
    const fieldNotesRecord = await createPapelizBrowserVault('Field Notes', browserVaultEnvironment)
    const recipesRecord = await createPapelizBrowserVault('Recipes', browserVaultEnvironment)
    fakeBrowserVaultRecordsById.delete(fieldNotesRecord.papelizVaultId)
    await (await fakeOriginPrivateFileSystemRoot.getDirectoryHandle('papeliz-browser-vaults')).removeEntry(recipesRecord.papelizVaultId, { recursive: true })
    const listedBrowserVaultRecords = await listPapelizBrowserVaults(browserVaultEnvironment)
    expect(listedBrowserVaultRecords.map((browserVaultRecord) => [browserVaultRecord.papelizVaultId, browserVaultRecord.papelizVaultDisplayName])).toEqual([
      [fieldNotesRecord.papelizVaultId, 'Field Notes'],
    ])
    expect(fakeBrowserVaultRecordsById.has(fieldNotesRecord.papelizVaultId)).toBe(true)
    expect(fakeBrowserVaultRecordsById.has(recipesRecord.papelizVaultId)).toBe(false)
  })

  it('renames a vault in its row and its .papeliz/browser-vault.json, unless it is open in a tab', async () => {
    const { browserVaultEnvironment, fakeOriginPrivateFileSystemRoot } = createPapelizFakeBrowserVaultEnvironment()
    const fieldNotesRecord = await createPapelizBrowserVault('Field Notes', browserVaultEnvironment)
    await createPapelizBrowserVault('Recipes', browserVaultEnvironment)
    await expect(renamePapelizBrowserVault(fieldNotesRecord.papelizVaultId, 'RECIPES', browserVaultEnvironment)).rejects.toThrow('Name Taken')
    const renamedRecord = await renamePapelizBrowserVault(fieldNotesRecord.papelizVaultId, 'Garden Notes', browserVaultEnvironment)
    expect(renamedRecord.papelizVaultDisplayName).toBe('Garden Notes')
    const originPrivateFileSystemContents = await readPapelizFakeVaultFolder(fakeOriginPrivateFileSystemRoot)
    expect(JSON.parse(originPrivateFileSystemContents[`papeliz-browser-vaults/${fieldNotesRecord.papelizVaultId}/.papeliz/browser-vault.json`] ?? '')).toMatchObject({
      papelizBrowserVaultName: 'Garden Notes',
    })
    const openVaultResult = await openPapelizBrowserVault(renamedRecord, browserVaultEnvironment)
    await new Promise((resolveWait) => setTimeout(resolveWait, 0))
    await expect(renamePapelizBrowserVault(fieldNotesRecord.papelizVaultId, 'Other', browserVaultEnvironment)).rejects.toThrow('Open In Another Tab')
    if (openVaultResult.openVaultOutcome === 'opened') openVaultResult.papelizOpenVault.papelizVaultAdapter.closeVaultAdapter?.()
  })

  it('renames the vault open in this tab from Settings, unless another tab has it open too', async () => {
    const { browserVaultEnvironment, fakeOriginPrivateFileSystemRoot } = createPapelizFakeBrowserVaultEnvironment()
    const fieldNotesRecord = await createPapelizBrowserVault('Field Notes', browserVaultEnvironment)
    const openVaultResult = await openPapelizBrowserVault(fieldNotesRecord, browserVaultEnvironment)
    await new Promise((resolveWait) => setTimeout(resolveWait, 0))
    const renamedRecord = await renameOpenPapelizBrowserVault(fieldNotesRecord.papelizVaultId, 'Garden Notes', browserVaultEnvironment)
    expect(renamedRecord.papelizVaultDisplayName).toBe('Garden Notes')
    const originPrivateFileSystemContents = await readPapelizFakeVaultFolder(fakeOriginPrivateFileSystemRoot)
    expect(JSON.parse(originPrivateFileSystemContents[`papeliz-browser-vaults/${fieldNotesRecord.papelizVaultId}/.papeliz/browser-vault.json`] ?? '')).toMatchObject({
      papelizBrowserVaultName: 'Garden Notes',
    })
    const secondTabOpenVaultResult = await openPapelizBrowserVault(renamedRecord, browserVaultEnvironment)
    await new Promise((resolveWait) => setTimeout(resolveWait, 0))
    await expect(renameOpenPapelizBrowserVault(fieldNotesRecord.papelizVaultId, 'Other', browserVaultEnvironment)).rejects.toThrow('Open In Another Tab')
    for (const tabOpenVaultResult of [openVaultResult, secondTabOpenVaultResult]) {
      if (tabOpenVaultResult.openVaultOutcome === 'opened') tabOpenVaultResult.papelizOpenVault.papelizVaultAdapter.closeVaultAdapter?.()
    }
  })

  it('deletes a vault and its row for good, unless it is open in a tab', async () => {
    const { browserVaultEnvironment, fakeOriginPrivateFileSystemRoot, fakeBrowserVaultRecordsById } = createPapelizFakeBrowserVaultEnvironment()
    const fieldNotesRecord = await createPapelizBrowserVault('Field Notes', browserVaultEnvironment)
    const openVaultResult = await openPapelizBrowserVault(fieldNotesRecord, browserVaultEnvironment)
    await new Promise((resolveWait) => setTimeout(resolveWait, 0))
    expect(await deletePapelizBrowserVault(fieldNotesRecord, browserVaultEnvironment)).toEqual({
      browserVaultDeleteOutcome: 'failed',
      browserVaultDeleteFailureMessage: 'Couldn’t delete “Field Notes”. It’s open in another Papeliz tab. Close it there, then try again.',
    })
    if (openVaultResult.openVaultOutcome === 'opened') openVaultResult.papelizOpenVault.papelizVaultAdapter.closeVaultAdapter?.()
    await new Promise((resolveWait) => setTimeout(resolveWait, 0))
    expect(await deletePapelizBrowserVault(fieldNotesRecord, browserVaultEnvironment)).toEqual({ browserVaultDeleteOutcome: 'deleted' })
    expect(fakeBrowserVaultRecordsById.size).toBe(0)
    expect(await readPapelizFakeVaultFolder(fakeOriginPrivateFileSystemRoot)).toEqual({ 'papeliz-browser-vaults/': '' })
    expect(await listPapelizBrowserVaults(browserVaultEnvironment)).toEqual([])
  })

  it('says a vault is gone when its folder is', async () => {
    const { browserVaultEnvironment, fakeOriginPrivateFileSystemRoot } = createPapelizFakeBrowserVaultEnvironment()
    const fieldNotesRecord = await createPapelizBrowserVault('Field Notes', browserVaultEnvironment)
    await (await fakeOriginPrivateFileSystemRoot.getDirectoryHandle('papeliz-browser-vaults')).removeEntry(fieldNotesRecord.papelizVaultId, { recursive: true })
    expect(await openPapelizBrowserVault(fieldNotesRecord, browserVaultEnvironment)).toEqual({
      openVaultOutcome: 'failed',
      openVaultFailureMessage: 'Couldn’t open “Field Notes”. It’s no longer in this browser. It may have been deleted in another tab.',
    })
  })

  it('holds the open lock before returning from open so immediate delete and rename refuse without waiting a tick', async () => {
    const { browserVaultEnvironment, fakeLockManager } = createPapelizFakeBrowserVaultEnvironment()
    const fieldNotesRecord = await createPapelizBrowserVault('Field Notes', browserVaultEnvironment)
    const openVaultResult = await openPapelizBrowserVault(fieldNotesRecord, browserVaultEnvironment)
    expect(openVaultResult.openVaultOutcome).toBe('opened')

    await expect(renamePapelizBrowserVault(fieldNotesRecord.papelizVaultId, 'Renamed Immediately', browserVaultEnvironment)).rejects.toThrow('Open In Another Tab')
    expect(await deletePapelizBrowserVault(fieldNotesRecord, browserVaultEnvironment)).toEqual({
      browserVaultDeleteOutcome: 'failed',
      browserVaultDeleteFailureMessage: 'Couldn’t delete “Field Notes”. It’s open in another Papeliz tab. Close it there, then try again.',
    })

    if (openVaultResult.openVaultOutcome === 'opened') openVaultResult.papelizOpenVault.papelizVaultAdapter.closeVaultAdapter?.()
    await Promise.resolve()
    expect(fakeLockManager.fakeHeldLocks).toEqual([])
  })

  it('prevents a concurrent open from opening a vault while delete holds the exclusive open lock', async () => {
    const { browserVaultEnvironment, fakeLockManager } = createPapelizFakeBrowserVaultEnvironment()
    const fieldNotesRecord = await createPapelizBrowserVault('Field Notes', browserVaultEnvironment)

    let signalDeleteEnteredStore!: () => void
    const deleteEnteredStorePromise = new Promise<void>((resolveEntered) => {
      signalDeleteEnteredStore = resolveEntered
    })
    let releaseDeleteRecordStep!: () => void
    const allowDeleteRecordCompletionPromise = new Promise<void>((resolveRelease) => {
      releaseDeleteRecordStep = resolveRelease
    })
    const originalDeleteBrowserVaultRecord = browserVaultEnvironment.browserVaultRecordStore.deleteBrowserVaultRecord
    browserVaultEnvironment.browserVaultRecordStore.deleteBrowserVaultRecord = async (papelizVaultId) => {
      signalDeleteEnteredStore()
      await allowDeleteRecordCompletionPromise
      return originalDeleteBrowserVaultRecord(papelizVaultId)
    }

    const deleteVaultPromise = deletePapelizBrowserVault(fieldNotesRecord, browserVaultEnvironment)
    await deleteEnteredStorePromise

    let isConcurrentOpenSettled = false
    const concurrentOpenPromise = openPapelizBrowserVault(fieldNotesRecord, browserVaultEnvironment).then((openResult) => {
      isConcurrentOpenSettled = true
      return openResult
    })

    await new Promise((resolveWait) => setTimeout(resolveWait, 10))
    expect(isConcurrentOpenSettled).toBe(false)

    releaseDeleteRecordStep()
    expect(await deleteVaultPromise).toEqual({ browserVaultDeleteOutcome: 'deleted' })
    expect(await concurrentOpenPromise).toEqual({
      openVaultOutcome: 'failed',
      openVaultFailureMessage: 'Couldn’t open “Field Notes”. It’s no longer in this browser. It may have been deleted in another tab.',
    })
    expect(fakeLockManager.fakeHeldLocks).toEqual([])
  })

  it('serializes catalog listing against concurrent vault creation so an unfinished folder is never listed as Browser Vault', async () => {
    const { browserVaultEnvironment, fakeLockManager } = createPapelizFakeBrowserVaultEnvironment()

    let signalSettingsWriteStarted!: () => void
    const settingsWriteStartedPromise = new Promise<void>((resolveStarted) => {
      signalSettingsWriteStarted = resolveStarted
    })
    let releaseSettingsWrite!: () => void
    const allowSettingsWritePromise = new Promise<void>((resolveRelease) => {
      releaseSettingsWrite = resolveRelease
    })
    const originalVaultFileContentsWriter = browserVaultEnvironment.vaultFileContentsWriter
    browserVaultEnvironment.vaultFileContentsWriter = async (vaultFileHandle, vaultFileContents) => {
      signalSettingsWriteStarted()
      await allowSettingsWritePromise
      return originalVaultFileContentsWriter(vaultFileHandle, vaultFileContents)
    }

    const createVaultPromise = createPapelizBrowserVault('Field Notes', browserVaultEnvironment)
    await settingsWriteStartedPromise

    let isConcurrentListSettled = false
    const concurrentListPromise = listPapelizBrowserVaults(browserVaultEnvironment).then((listedVaults) => {
      isConcurrentListSettled = true
      return listedVaults
    })

    await new Promise((resolveWait) => setTimeout(resolveWait, 10))
    expect(isConcurrentListSettled).toBe(false)

    releaseSettingsWrite()
    const createdVaultRecord = await createVaultPromise
    const listedVaultRecords = await concurrentListPromise
    expect(listedVaultRecords.map((listedVault) => [listedVault.papelizVaultId, listedVault.papelizVaultDisplayName])).toEqual([
      [createdVaultRecord.papelizVaultId, 'Field Notes'],
    ])
    expect(fakeLockManager.fakeHeldLocks).toEqual([])
  })

  it('removes plaintext recovery drafts, remembered encryption keys, and recent encryption kind rows when deleting a browser vault', async () => {
    const vaultEncryptionDeviceStore = createTestVaultEncryptionDeviceRecordStore()
    usePapelizVaultEncryptionDeviceStoreForTests(vaultEncryptionDeviceStore)

    const { browserVaultEnvironment, fakeOriginPrivateFileSystemRoot } = createPapelizFakeBrowserVaultEnvironment()
    const deletedVaultRecord = await createPapelizBrowserVault('Secret Notes', browserVaultEnvironment)
    const survivingVaultRecord = await createPapelizBrowserVault('Keep Notes', browserVaultEnvironment)

    const deletedEncryptedVaultId = createPapelizEncryptedVaultId()
    const survivingEncryptedVaultId = createPapelizEncryptedVaultId()
    const buildTestEndToEndSettingsJson = (papelizEncryptedVaultId: string) =>
      JSON.stringify(
        {
          papelizVaultEncryptionFormatVersion: papelizVaultEncryptionSettingsFileFormatVersion,
          papelizVaultEncryptionKind: 'end-to-end',
          papelizEncryptedVaultId,
          vaultPassphraseWrappedKey: {
            vaultKeyWrapFormat: papelizVaultKeyWrapFormat,
            vaultKeyDerivation: {
              vaultKeyDerivationAlgorithm: 'argon2id',
              argon2idMemoryKibibytes: 65_536,
              argon2idPassCount: 3,
              argon2idParallelism: 1,
              vaultKeyDerivationSalt: encodePapelizVaultEncryptionBase64Url(createPapelizVaultEncryptionRandomBytes(papelizVaultArgon2idSaltByteLength)),
            },
            vaultKeyWrapNonce: encodePapelizVaultEncryptionBase64Url(createPapelizVaultEncryptionRandomBytes(papelizVaultEncryptionAesGcmNonceByteLength)),
            wrappedVaultEncryptionKey: encodePapelizVaultEncryptionBase64Url(createPapelizVaultEncryptionRandomBytes(48)),
          },
          sealedVaultKeyCheck: encodePapelizVaultEncryptionBase64Url(createPapelizVaultEncryptionRandomBytes(32)),
          unfinishedVaultEncryptionKindChange: null,
        },
        null,
        2,
      )

    const deletedVaultFolderHandle = await getPapelizFakeBrowserVaultFolder(fakeOriginPrivateFileSystemRoot, deletedVaultRecord.papelizVaultId)
    const deletedSettingsFolderHandle = await deletedVaultFolderHandle.getDirectoryHandle(papelizVaultSettingsFolderName, { create: true })
    const deletedEncryptionSettingsFileHandle = await deletedSettingsFolderHandle.getFileHandle(papelizVaultEncryptionSettingsFileName, { create: true })
    await browserVaultEnvironment.vaultFileContentsWriter(
      deletedEncryptionSettingsFileHandle as unknown as FileSystemFileHandle,
      buildTestEndToEndSettingsJson(deletedEncryptedVaultId),
    )

    await writePapelizNoteRecoveryDraft(deletedVaultRecord.papelizVaultId, 'Journal.md', 'unsaved private text', 'saved text')
    await writePapelizNoteRecoveryDraft(deletedVaultRecord.papelizVaultId, 'Folder/Draft.md', 'more unsaved private text', '')
    await writePapelizNoteRecoveryDraft(survivingVaultRecord.papelizVaultId, 'Keep.md', 'surviving draft', '')

    await rememberPapelizVaultEncryptionKeyBytes(
      deletedEncryptedVaultId,
      createPapelizVaultEncryptionRandomBytes(papelizVaultEncryptionSymmetricKeyByteLength),
    )
    await rememberPapelizVaultEncryptionKeyBytes(
      survivingEncryptedVaultId,
      createPapelizVaultEncryptionRandomBytes(papelizVaultEncryptionSymmetricKeyByteLength),
    )
    await recordPapelizRecentVaultEncryptionKind({
      papelizVaultId: deletedVaultRecord.papelizVaultId,
      papelizVaultEncryptionKind: 'end-to-end',
      papelizEncryptedVaultId: deletedEncryptedVaultId,
    })
    await recordPapelizRecentVaultEncryptionKind({
      papelizVaultId: survivingVaultRecord.papelizVaultId,
      papelizVaultEncryptionKind: 'end-to-end',
      papelizEncryptedVaultId: survivingEncryptedVaultId,
    })

    expect(await deletePapelizBrowserVault(deletedVaultRecord, browserVaultEnvironment)).toEqual({ browserVaultDeleteOutcome: 'deleted' })

    expect(await listPapelizNoteRecoveryDraftsOfVault(deletedVaultRecord.papelizVaultId)).toEqual([])
    expect(await listPapelizNoteRecoveryDraftsOfVault(survivingVaultRecord.papelizVaultId)).toHaveLength(1)
    expect(await isPapelizVaultEncryptionKeyRemembered(deletedEncryptedVaultId)).toBe(false)
    expect(await isPapelizVaultEncryptionKeyRemembered(survivingEncryptedVaultId)).toBe(true)
    const remainingEncryptionKinds = await readPapelizRecentVaultEncryptionKindRecords()
    expect(remainingEncryptionKinds.has(deletedVaultRecord.papelizVaultId)).toBe(false)
    expect(remainingEncryptionKinds.get(survivingVaultRecord.papelizVaultId)?.papelizEncryptedVaultId).toBe(survivingEncryptedVaultId)
  })
})

describe('case-only rename temporary entry names', () => {
  it('generates randomized, collision-free temporary names within the maximum entry length', () => {
    const firstTemporaryName = pickVaultCaseOnlyRenameTemporaryName('Inbox.md')
    const secondTemporaryName = pickVaultCaseOnlyRenameTemporaryName('Inbox.md', [firstTemporaryName, firstTemporaryName.toUpperCase()])
    expect(firstTemporaryName).toMatch(/^Inbox\.md\.[0-9a-f]{16}\.papeliz-renaming$/)
    expect(secondTemporaryName).not.toBe(firstTemporaryName)
    expect(secondTemporaryName.toLowerCase()).not.toBe(firstTemporaryName.toLowerCase())

    const longEntryName = `${'a'.repeat(197)}.md`
    const longTemporaryName = pickVaultCaseOnlyRenameTemporaryName(longEntryName)
    expect(longTemporaryName.length).toBeLessThanOrEqual(200)
    expect(longTemporaryName.endsWith('.papeliz-renaming')).toBe(true)
  })
})
