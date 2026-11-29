import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { papelizVaultFolderHandlesStoreName } from '../browser-database/papeliz-browser-database'
import { listPapelizNoteRecoveryDraftsOfVault, writePapelizNoteRecoveryDraft } from '../workspace/papeliz-note-recovery-drafts'
import type { PapelizDesktopFolderPickAnswer, PapelizDesktopPlatform, PapelizDesktopVaultFolderState } from '../desktop/papeliz-desktop-platform-contract'
import { usePapelizDesktopPlatformStore } from '../desktop/papeliz-desktop-platform-store'
import { PapelizFakeDesktopFileSystem } from './papeliz-fake-desktop-file-system.test-support'
import { createPapelizFakeVaultFolder } from './papeliz-fake-file-system-access.test-support'
import {
  chooseRecentDesktopVaultFolderAgain,
  describePapelizChooseAgainDesktopFolderPickerTitle,
  findPapelizNewFolderVaultNameProblem,
  findPapelizNewVaultFolderNameTaken,
  makeAndOpenNewPapelizFolderVault,
  makePapelizNewDesktopFolderVaultFolder,
  papelizNewVaultDesktopFolderPickerTitle,
  papelizOpenVaultDesktopFolderPickerTitle,
  pickAndOpenPapelizVaultFolder,
  pickPapelizNewVaultParentFolder,
  pickPlaceAndOpenNewPapelizFolderVault,
  papelizRefusedAppFolderSentence,
  papelizRefusedAppFolderTitle,
  readPapelizNewVaultDefaultParentFolder,
  type PapelizDesktopVaultFolderQuestions,
  type PapelizDifferentDesktopFolder,
} from './papeliz-open-vault'
import {
  deletePapelizRecentVault,
  isPapelizRecentVaultHidden,
  listPapelizRecentVaults,
  readPapelizRecentDesktopVaultFolderStates,
  reopenPapelizRecentVault,
  setPapelizRecentVaultHidden,
  type PapelizStartScreenRecentVault,
} from './papeliz-recent-vaults'
import { deleteRememberedVaultFolderFromDisk, forgetRememberedVaultFolder, readDesktopVaultFolderName } from './papeliz-remembered-vault-folders'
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
import { createPapelizEncryptedVaultId } from './papeliz-vault-encryption-format'
import {
  createPapelizVaultEncryptionRandomBytes,
  encodePapelizVaultEncryptionBase64Url,
  papelizVaultEncryptionAesGcmNonceByteLength,
  papelizVaultEncryptionSymmetricKeyByteLength,
} from './papeliz-vault-encryption-primitives'
import { papelizVaultArgon2idSaltByteLength, papelizVaultKeyWrapFormat } from './papeliz-vault-encryption-passphrase-key'
import { papelizVaultEncryptionSettingsFileFormatVersion, papelizVaultEncryptionSettingsFileName } from './papeliz-vault-encryption-settings-file'

// Recent Vaults in Papeliz for Windows: folders picked in Windows' own folder picker, opened and
// remembered by path, against a fake native side; and what a browser keeps seeing.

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
      const storedRecordKey = String(storedRecord.noteRecoveryDraftKey ?? storedRecord.papelizVaultId)
      readTestStore(objectStoreName).set(storedRecordKey, { ...storedRecord })
    },
    deletePapelizBrowserDatabaseRecord: async (objectStoreName: string, storedRecordKey: string) => {
      readTestStore(objectStoreName).delete(storedRecordKey)
    },
  }
})

const desktopTestHomeFolderPath = 'C:\\Users\\Ada'
const desktopTestVaultFolderPath = 'C:\\Users\\Ada\\Field Notes'
const desktopTestPlaceFolderPath = 'C:\\Users\\Ada\\Documents'
const desktopTestNewVaultDefaultParentFolderPath = 'C:\\Users\\Ada\\Documents\\Papeliz'
// What New Vault saves in the vault it makes: the name typed, as the vault's own (papeliz-vault-own-name.ts).
const newFieldNotesVaultOwnNameSettingsFileText = '{\n  "papelizVaultName": "Field Notes"\n}\n'
const movedDesktopTestVaultFailureMessage = 'Couldn’t open “Field Notes”. The folder was moved, renamed or deleted. Find it on your disk and open it again.'

// The desktop app's native side, as far as Recent Vaults reaches it: the files under the home folder
// (picked earlier, so every call there works), the folder picker, which gives back what the test
// says it picks (its queued answers first) and keeps each title and starting folder it was shown, the
// folder states it answers by path, and the call that lets a folder go.
function createTestDesktopPlatform() {
  const fakeDesktopFileSystem = new PapelizFakeDesktopFileSystem([desktopTestHomeFolderPath])
  fakeDesktopFileSystem.addFakeDesktopFiles(desktopTestHomeFolderPath, {})
  const testDesktopPlatform = {
    fakeDesktopFileSystem,
    nextPickedDesktopFolderPath: null as string | null,
    queuedDesktopFolderPickAnswers: [] as PapelizDesktopFolderPickAnswer[],
    shownDesktopFolderPickerTitles: [] as string[],
    shownDesktopFolderPickerStartingFolderPaths: [] as (string | undefined)[],
    desktopVaultFolderStatesByPath: {} as Record<string, PapelizDesktopVaultFolderState>,
    forgottenDesktopVaultFolderPaths: [] as string[],
    nativelyRememberedDesktopVaultFolderPaths: [] as string[],
    rememberedDesktopVaultEncryptionKeysById: new Map<string, Uint8Array>(),
    forgottenDesktopVaultEncryptionKeyIds: [] as string[],
    newVaultDefaultParentFolderPath: desktopTestNewVaultDefaultParentFolderPath as string | null,
  }
  const papelizDesktopPlatform: Pick<
    PapelizDesktopPlatform,
    | 'desktopFileSystem'
    | 'pickDesktopFolder'
    | 'readDesktopVaultFolderStates'
    | 'readDesktopNewVaultDefaultParentFolderPath'
    | 'rememberDesktopVaultFolderPath'
    | 'forgetDesktopVaultFolderPath'
    | 'rememberDesktopVaultEncryptionKey'
    | 'hasRememberedDesktopVaultEncryptionKey'
    | 'readRememberedDesktopVaultEncryptionKey'
    | 'forgetRememberedDesktopVaultEncryptionKey'
  > = {
    desktopFileSystem: fakeDesktopFileSystem,
    readDesktopNewVaultDefaultParentFolderPath: async () => testDesktopPlatform.newVaultDefaultParentFolderPath,
    pickDesktopFolder: async (desktopFolderPickerTitle, desktopFolderPickerStartingFolderPath) => {
      testDesktopPlatform.shownDesktopFolderPickerTitles.push(desktopFolderPickerTitle)
      testDesktopPlatform.shownDesktopFolderPickerStartingFolderPaths.push(desktopFolderPickerStartingFolderPath)
      const queuedDesktopFolderPickAnswer = testDesktopPlatform.queuedDesktopFolderPickAnswers.shift()
      if (queuedDesktopFolderPickAnswer !== undefined) return queuedDesktopFolderPickAnswer
      const { nextPickedDesktopFolderPath } = testDesktopPlatform
      return nextPickedDesktopFolderPath === null
        ? { desktopFolderPickAnswer: 'cancelled' }
        : { desktopFolderPickAnswer: 'picked', pickedDesktopFolderPath: nextPickedDesktopFolderPath }
    },
    readDesktopVaultFolderStates: async (desktopVaultFolderPaths) =>
      desktopVaultFolderPaths.map((desktopVaultFolderPath) => testDesktopPlatform.desktopVaultFolderStatesByPath[desktopVaultFolderPath] ?? 'remembered'),
    rememberDesktopVaultFolderPath: async (desktopVaultFolderPath) => {
      testDesktopPlatform.nativelyRememberedDesktopVaultFolderPaths.push(desktopVaultFolderPath)
    },
    forgetDesktopVaultFolderPath: async (desktopVaultFolderPath) => {
      testDesktopPlatform.forgottenDesktopVaultFolderPaths.push(desktopVaultFolderPath)
    },
    rememberDesktopVaultEncryptionKey: async (papelizEncryptedVaultId, vaultEncryptionKeyBytes) => {
      testDesktopPlatform.rememberedDesktopVaultEncryptionKeysById.set(papelizEncryptedVaultId, new Uint8Array(vaultEncryptionKeyBytes))
    },
    hasRememberedDesktopVaultEncryptionKey: async (papelizEncryptedVaultId) =>
      testDesktopPlatform.rememberedDesktopVaultEncryptionKeysById.has(papelizEncryptedVaultId),
    readRememberedDesktopVaultEncryptionKey: async (papelizEncryptedVaultId) => {
      const storedKeyBytes = testDesktopPlatform.rememberedDesktopVaultEncryptionKeysById.get(papelizEncryptedVaultId)
      return storedKeyBytes === undefined ? null : new Uint8Array(storedKeyBytes)
    },
    forgetRememberedDesktopVaultEncryptionKey: async (papelizEncryptedVaultId) => {
      testDesktopPlatform.forgottenDesktopVaultEncryptionKeyIds.push(papelizEncryptedVaultId)
      testDesktopPlatform.rememberedDesktopVaultEncryptionKeysById.delete(papelizEncryptedVaultId)
    },
  }
  // One window: no other window ever shows the vault.
  usePapelizDesktopPlatformStore.setState({ papelizDesktopPlatform: { ...papelizDesktopPlatform, desktopWindow: { bringForwardDesktopWindowWithVault: async () => false } } as unknown as PapelizDesktopPlatform })
  return testDesktopPlatform
}

// Open Vault on the test vault folder, which holds one note.
async function openDesktopTestVaultFolder(testDesktopPlatform: ReturnType<typeof createTestDesktopPlatform>) {
  testDesktopPlatform.fakeDesktopFileSystem.addFakeDesktopFiles(desktopTestVaultFolderPath, { 'Inbox.md': '# Inbox' })
  testDesktopPlatform.nextPickedDesktopFolderPath = desktopTestVaultFolderPath
  const openVaultResult = await pickAndOpenPapelizVaultFolder()
  if (openVaultResult.openVaultOutcome !== 'opened') throw new Error(`The test vault folder didn’t open: ${openVaultResult.openVaultOutcome}`)
  return openVaultResult.papelizOpenVault
}

async function readOnlyRecentVault(): Promise<PapelizStartScreenRecentVault> {
  const recentVaults = await listPapelizRecentVaults(false)
  expect(recentVaults).toHaveLength(1)
  return recentVaults[0]!
}

beforeEach(() => {
  testBrowserDatabaseStores.clear()
})

afterEach(() => {
  usePapelizDesktopPlatformStore.setState({ papelizDesktopPlatform: null })
  usePapelizVaultEncryptionDeviceStoreForTests(null)
})

describe('a folder opened in Papeliz for Windows', () => {
  it('opens from Windows’ folder picker by its path, named after its last segment, and joins Recent Vaults', async () => {
    const testDesktopPlatform = createTestDesktopPlatform()
    const papelizOpenVault = await openDesktopTestVaultFolder(testDesktopPlatform)
    expect(testDesktopPlatform.shownDesktopFolderPickerTitles).toEqual([papelizOpenVaultDesktopFolderPickerTitle])
    expect(testDesktopPlatform.nativelyRememberedDesktopVaultFolderPaths).toEqual([desktopTestVaultFolderPath])
    expect(papelizOpenVault.papelizVaultDisplayName).toBe('Field Notes')
    expect(papelizOpenVault.papelizVaultAdapter.papelizVaultKind).toBe('folder-on-disk')
    expect(await papelizOpenVault.papelizVaultAdapter.readVaultNoteText('Inbox.md')).toBe('# Inbox')
    expect(await readOnlyRecentVault()).toMatchObject({
      papelizRecentVaultKind: 'desktop-folder-on-disk',
      papelizRememberedVaultFolderKind: 'desktop-folder-path',
      papelizVaultId: papelizOpenVault.papelizVaultId,
      papelizVaultDisplayName: 'Field Notes',
      desktopVaultFolderPath: desktopTestVaultFolderPath,
      papelizVaultHiddenAt: null,
    })
  })

  it('stays one row with one vault id when opened again, however its path is written', async () => {
    const testDesktopPlatform = createTestDesktopPlatform()
    const firstOpenVault = await openDesktopTestVaultFolder(testDesktopPlatform)
    testDesktopPlatform.nextPickedDesktopFolderPath = 'c:/users/ada/field notes/'
    const secondOpenVaultResult = await pickAndOpenPapelizVaultFolder()
    expect(secondOpenVaultResult.openVaultOutcome === 'opened' && secondOpenVaultResult.papelizOpenVault.papelizVaultId).toBe(firstOpenVault.papelizVaultId)
    expect((await readOnlyRecentVault()).papelizVaultId).toBe(firstOpenVault.papelizVaultId)
  })

  it('opens and remembers nothing when the folder picker is closed', async () => {
    createTestDesktopPlatform()
    expect(await pickAndOpenPapelizVaultFolder()).toEqual({ openVaultOutcome: 'cancelled' })
    expect(await listPapelizRecentVaults(false)).toEqual([])
  })

  it('reopens from Recent Vaults by its path, with no picker and no permission to ask for', async () => {
    const testDesktopPlatform = createTestDesktopPlatform()
    const papelizOpenVault = await openDesktopTestVaultFolder(testDesktopPlatform)
    const reopenVaultResult = await reopenPapelizRecentVault(await readOnlyRecentVault())
    expect(reopenVaultResult.openVaultOutcome).toBe('opened')
    // Already remembered when it was picked; reopening asks the native side for nothing more.
    expect(testDesktopPlatform.nativelyRememberedDesktopVaultFolderPaths).toEqual([desktopTestVaultFolderPath])
    if (reopenVaultResult.openVaultOutcome !== 'opened') return
    expect(reopenVaultResult.papelizOpenVault.papelizVaultId).toBe(papelizOpenVault.papelizVaultId)
    expect(await reopenVaultResult.papelizOpenVault.papelizVaultAdapter.readVaultNoteText('Inbox.md')).toBe('# Inbox')
    expect(testDesktopPlatform.shownDesktopFolderPickerTitles).toHaveLength(1)
  })

  it('fails to reopen as a moved folder does once nothing is at its path, or a file is, and stays on the list', async () => {
    const testDesktopPlatform = createTestDesktopPlatform()
    await openDesktopTestVaultFolder(testDesktopPlatform)
    const rememberedRecentVault = await readOnlyRecentVault()
    await testDesktopPlatform.fakeDesktopFileSystem.removeDesktopEntry(desktopTestVaultFolderPath)
    expect(await reopenPapelizRecentVault(rememberedRecentVault)).toEqual({ openVaultOutcome: 'failed', openVaultFailureMessage: movedDesktopTestVaultFailureMessage, openVaultFailureCode: 'Folder Not Found' })
    testDesktopPlatform.fakeDesktopFileSystem.addFakeDesktopFiles(desktopTestHomeFolderPath, { 'Field Notes': 'a file now' })
    expect(await reopenPapelizRecentVault(rememberedRecentVault)).toEqual({ openVaultOutcome: 'failed', openVaultFailureMessage: movedDesktopTestVaultFailureMessage, openVaultFailureCode: 'Folder Not Found' })
    expect((await readOnlyRecentVault()).papelizVaultId).toBe(rememberedRecentVault.papelizVaultId)
  })

  it('hides into the Hidden list and comes back, keeping its path', async () => {
    const testDesktopPlatform = createTestDesktopPlatform()
    await openDesktopTestVaultFolder(testDesktopPlatform)
    await setPapelizRecentVaultHidden(await readOnlyRecentVault(), true)
    const hiddenRecentVault = await readOnlyRecentVault()
    expect(isPapelizRecentVaultHidden(hiddenRecentVault)).toBe(true)
    expect(hiddenRecentVault).toMatchObject({ papelizRecentVaultKind: 'desktop-folder-on-disk', desktopVaultFolderPath: desktopTestVaultFolderPath })
    await setPapelizRecentVaultHidden(hiddenRecentVault, false)
    expect(isPapelizRecentVaultHidden(await readOnlyRecentVault())).toBe(false)
  })

  it('is let go on the native side too when forgotten, and the folder stays on the disk', async () => {
    const testDesktopPlatform = createTestDesktopPlatform()
    const papelizOpenVault = await openDesktopTestVaultFolder(testDesktopPlatform)
    await forgetRememberedVaultFolder(papelizOpenVault.papelizVaultId)
    expect(await listPapelizRecentVaults(false)).toEqual([])
    expect(testDesktopPlatform.forgottenDesktopVaultFolderPaths).toEqual([desktopTestVaultFolderPath])
    expect(testDesktopPlatform.fakeDesktopFileSystem.readFakeDesktopFolder(desktopTestVaultFolderPath)).toEqual({ 'Inbox.md': '# Inbox' })
  })

  it('is erased from the disk by Delete in the Hidden list, through the native side, then forgotten', async () => {
    const testDesktopPlatform = createTestDesktopPlatform()
    await openDesktopTestVaultFolder(testDesktopPlatform)
    expect(await deletePapelizRecentVault(await readOnlyRecentVault())).toEqual({ recentVaultDeleteOutcome: 'deleted' })
    expect(await testDesktopPlatform.fakeDesktopFileSystem.readDesktopEntry(desktopTestVaultFolderPath)).toBeNull()
    expect(testDesktopPlatform.fakeDesktopFileSystem.fakeDesktopCalls).toContainEqual({ desktopCallName: 'removeDesktopEntry', desktopCallPaths: [desktopTestVaultFolderPath] })
    expect(testDesktopPlatform.forgottenDesktopVaultFolderPaths).toEqual([desktopTestVaultFolderPath])
    expect(await listPapelizRecentVaults(false)).toEqual([])
  })

  it('only leaves the list on Delete when the folder is already gone from the disk', async () => {
    const testDesktopPlatform = createTestDesktopPlatform()
    await openDesktopTestVaultFolder(testDesktopPlatform)
    await testDesktopPlatform.fakeDesktopFileSystem.removeDesktopEntry(desktopTestVaultFolderPath)
    testDesktopPlatform.fakeDesktopFileSystem.fakeDesktopCalls.length = 0
    expect(await deletePapelizRecentVault(await readOnlyRecentVault())).toEqual({ recentVaultDeleteOutcome: 'deleted' })
    expect(testDesktopPlatform.fakeDesktopFileSystem.fakeDesktopCalls.map((fakeDesktopCall) => fakeDesktopCall.desktopCallName)).not.toContain('removeDesktopEntry')
    expect(await listPapelizRecentVaults(false)).toEqual([])
  })

  it('takes its name from the path’s last segment, as a folder handle’s name', () => {
    expect(readDesktopVaultFolderName('C:\\Users\\Ada\\Field Notes')).toBe('Field Notes')
    expect(readDesktopVaultFolderName('C:\\Users\\Ada\\Field Notes\\')).toBe('Field Notes')
    expect(readDesktopVaultFolderName('D:\\')).toBe('D:')
  })
})

describe('making a new vault in a folder in Papeliz for Windows', () => {
  it('makes a folder named after the vault in the place picked, then opens and remembers it', async () => {
    const testDesktopPlatform = createTestDesktopPlatform()
    testDesktopPlatform.fakeDesktopFileSystem.addFakeDesktopFiles(desktopTestPlaceFolderPath, { 'Taxes.pdf': 'pdf' })
    testDesktopPlatform.nextPickedDesktopFolderPath = desktopTestPlaceFolderPath
    const openVaultResult = await pickPlaceAndOpenNewPapelizFolderVault('Field Notes')
    expect(testDesktopPlatform.shownDesktopFolderPickerTitles).toEqual([papelizNewVaultDesktopFolderPickerTitle])
    expect(openVaultResult.openVaultOutcome === 'opened' && openVaultResult.papelizOpenVault.papelizVaultDisplayName).toBe('Field Notes')
    expect(testDesktopPlatform.fakeDesktopFileSystem.readFakeDesktopFolder(desktopTestPlaceFolderPath)).toEqual({
      'Taxes.pdf': 'pdf',
      'Field Notes/': '',
      'Field Notes/.papeliz/': '',
      'Field Notes/.papeliz/vault-name.json': newFieldNotesVaultOwnNameSettingsFileText,
    })
    expect(await readOnlyRecentVault()).toMatchObject({ papelizVaultDisplayName: 'Field Notes', desktopVaultFolderPath: `${desktopTestPlaceFolderPath}\\Field Notes` })
    // The vault's own folder is remembered on the native side, never the place picked for it.
    expect(testDesktopPlatform.nativelyRememberedDesktopVaultFolderPaths).toEqual([`${desktopTestPlaceFolderPath}\\Field Notes`])
  })

  it('checks the name as the browser does', () => {
    expect(findPapelizNewFolderVaultNameProblem('Work/Home')).toBe('Has A Blocked Character')
    expect(findPapelizNewFolderVaultNameProblem('Notes.')).toBe('Ends With A Dot')
    expect(findPapelizNewFolderVaultNameProblem('Field Notes')).toBeNull()
  })

  it('uses an empty folder of that name already there', async () => {
    const testDesktopPlatform = createTestDesktopPlatform()
    testDesktopPlatform.fakeDesktopFileSystem.addFakeDesktopFiles(desktopTestPlaceFolderPath, { 'Field Notes/': '' })
    testDesktopPlatform.fakeDesktopFileSystem.fakeDesktopCalls.length = 0
    expect(await makePapelizNewDesktopFolderVaultFolder(desktopTestPlaceFolderPath, 'Field Notes', testDesktopPlatform.fakeDesktopFileSystem)).toEqual({
      newFolderVaultFolderOutcome: 'ready',
      desktopVaultFolderPath: `${desktopTestPlaceFolderPath}\\Field Notes`,
    })
    expect(testDesktopPlatform.fakeDesktopFileSystem.fakeDesktopCalls.map((fakeDesktopCall) => fakeDesktopCall.desktopCallName)).not.toContain('makeDesktopFolder')
  })

  it('refuses a folder of that name with something in it, and a file of that name, leaving both and remembering nothing', async () => {
    const testDesktopPlatform = createTestDesktopPlatform()
    testDesktopPlatform.fakeDesktopFileSystem.addFakeDesktopFiles(desktopTestPlaceFolderPath, { 'Field Notes/Inbox.md': '# Inbox', 'Reading List': 'a file' })
    testDesktopPlatform.nextPickedDesktopFolderPath = desktopTestPlaceFolderPath
    expect(await pickPlaceAndOpenNewPapelizFolderVault('Field Notes')).toEqual({
      openVaultOutcome: 'failed',
      openVaultFailureMessage: 'A folder named “Field Notes” is already there. Pick another name or another place.',
    })
    expect(await pickPlaceAndOpenNewPapelizFolderVault('Reading List')).toEqual({
      openVaultOutcome: 'failed',
      openVaultFailureMessage: 'A file named “Reading List” is already there. Pick another name or another place.',
    })
    expect(testDesktopPlatform.fakeDesktopFileSystem.readFakeDesktopFolder(desktopTestPlaceFolderPath)).toEqual({
      'Field Notes/': '',
      'Field Notes/Inbox.md': '# Inbox',
      'Reading List': 'a file',
    })
    expect(await listPapelizRecentVaults(false)).toEqual([])
  })

  it('makes nothing when the folder picker is closed', async () => {
    const testDesktopPlatform = createTestDesktopPlatform()
    testDesktopPlatform.fakeDesktopFileSystem.addFakeDesktopFiles(desktopTestPlaceFolderPath, {})
    expect(await pickPlaceAndOpenNewPapelizFolderVault('Field Notes')).toEqual({ openVaultOutcome: 'cancelled' })
    expect(testDesktopPlatform.fakeDesktopFileSystem.readFakeDesktopFolder(desktopTestPlaceFolderPath)).toEqual({})
  })
})

describe('New Vault’s place in Papeliz for Windows, picked before Create Vault', () => {
  it('starts at Documents\\Papeliz, or at no place when Documents can’t be found', async () => {
    const testDesktopPlatform = createTestDesktopPlatform()
    expect(await readPapelizNewVaultDefaultParentFolder()).toEqual({
      newVaultParentFolderKind: 'desktop-folder-path',
      desktopParentFolderPath: desktopTestNewVaultDefaultParentFolderPath,
    })
    testDesktopPlatform.newVaultDefaultParentFolderPath = null
    expect(await readPapelizNewVaultDefaultParentFolder()).toBeNull()
  })

  it('makes Documents\\Papeliz with the vault inside it, then opens and remembers only the vault', async () => {
    const testDesktopPlatform = createTestDesktopPlatform()
    testDesktopPlatform.fakeDesktopFileSystem.addFakeDesktopFiles(desktopTestPlaceFolderPath, { 'Taxes.pdf': 'pdf' })
    const newVaultDefaultParentFolder = await readPapelizNewVaultDefaultParentFolder()
    const openVaultResult = await makeAndOpenNewPapelizFolderVault(newVaultDefaultParentFolder!, 'Field Notes')
    expect(openVaultResult.openVaultOutcome === 'opened' && openVaultResult.papelizOpenVault.papelizVaultDisplayName).toBe('Field Notes')
    expect(testDesktopPlatform.fakeDesktopFileSystem.readFakeDesktopFolder(desktopTestPlaceFolderPath)).toEqual({
      'Taxes.pdf': 'pdf',
      'Papeliz/': '',
      'Papeliz/Field Notes/': '',
      'Papeliz/Field Notes/.papeliz/': '',
      'Papeliz/Field Notes/.papeliz/vault-name.json': newFieldNotesVaultOwnNameSettingsFileText,
    })
    expect(testDesktopPlatform.nativelyRememberedDesktopVaultFolderPaths).toEqual([`${desktopTestNewVaultDefaultParentFolderPath}\\Field Notes`])
    expect(testDesktopPlatform.shownDesktopFolderPickerTitles).toEqual([])
  })

  it('finds the name taken in the place before Create Vault, by the same rule as making it', async () => {
    const testDesktopPlatform = createTestDesktopPlatform()
    testDesktopPlatform.fakeDesktopFileSystem.addFakeDesktopFiles(desktopTestPlaceFolderPath, { 'Field Notes/Inbox.md': '# Inbox', 'Reading List': 'a file', 'Empty/': '' })
    const pickedParentFolder = { newVaultParentFolderKind: 'desktop-folder-path' as const, desktopParentFolderPath: desktopTestPlaceFolderPath }
    expect(await findPapelizNewVaultFolderNameTaken(pickedParentFolder, 'Field Notes')).toBe('folder-not-empty')
    expect(await findPapelizNewVaultFolderNameTaken(pickedParentFolder, 'Reading List')).toBe('file-has-the-name')
    expect(await findPapelizNewVaultFolderNameTaken(pickedParentFolder, 'Empty')).toBeNull()
    expect(await findPapelizNewVaultFolderNameTaken(pickedParentFolder, 'Garden')).toBeNull()
  })

  it('picks another place in Windows’ folder picker, titled New Vault, and makes nothing yet', async () => {
    const testDesktopPlatform = createTestDesktopPlatform()
    testDesktopPlatform.fakeDesktopFileSystem.addFakeDesktopFiles(desktopTestPlaceFolderPath, {})
    testDesktopPlatform.nextPickedDesktopFolderPath = desktopTestPlaceFolderPath
    expect(await pickPapelizNewVaultParentFolder()).toEqual({
      newVaultParentFolderPickOutcome: 'picked',
      pickedNewVaultParentFolder: { newVaultParentFolderKind: 'desktop-folder-path', desktopParentFolderPath: desktopTestPlaceFolderPath },
    })
    expect(testDesktopPlatform.shownDesktopFolderPickerTitles).toEqual([papelizNewVaultDesktopFolderPickerTitle])
    expect(testDesktopPlatform.fakeDesktopFileSystem.readFakeDesktopFolder(desktopTestPlaceFolderPath)).toEqual({})
    testDesktopPlatform.nextPickedDesktopFolderPath = null
    expect(await pickPapelizNewVaultParentFolder()).toEqual({ openVaultOutcome: 'cancelled' })
  })
})

describe('remembered folders in a browser', () => {
  async function storeOldHandleRow() {
    const oldVaultFolderHandle = (await createPapelizFakeVaultFolder('Old Notes', {})).asFileSystemDirectoryHandle()
    // As an older Papeliz saved it: no kind, a handle.
    testBrowserDatabaseStores.set(
      papelizVaultFolderHandlesStoreName,
      new Map([['old-vault-id', { papelizVaultId: 'old-vault-id', papelizVaultDisplayName: 'Old Notes', papelizVaultFolderHandle: oldVaultFolderHandle, papelizVaultLastOpenedAt: 1 }]]),
    )
    return oldVaultFolderHandle
  }

  it('reads a row saved before folders were kept by path as a folder handle, in either app', async () => {
    const oldVaultFolderHandle = await storeOldHandleRow()
    expect(await listPapelizRecentVaults(false)).toEqual([
      expect.objectContaining({ papelizRecentVaultKind: 'folder-on-disk', papelizVaultId: 'old-vault-id', papelizVaultFolderHandle: oldVaultFolderHandle }),
    ])
    createTestDesktopPlatform()
    expect((await readOnlyRecentVault()).papelizRecentVaultKind).toBe('folder-on-disk')
  })

  it('never lists a folder by path, which only Papeliz for Windows can open', async () => {
    createTestDesktopPlatform()
    await storeOldHandleRow()
    testBrowserDatabaseStores.get(papelizVaultFolderHandlesStoreName)!.set('desktop-vault-id', {
      papelizRememberedVaultFolderKind: 'desktop-folder-path',
      papelizVaultId: 'desktop-vault-id',
      papelizVaultDisplayName: 'Field Notes',
      desktopVaultFolderPath: desktopTestVaultFolderPath,
      papelizVaultLastOpenedAt: 2,
    })
    expect((await listPapelizRecentVaults(false)).map((recentVault) => recentVault.papelizRecentVaultKind)).toEqual(['desktop-folder-on-disk', 'folder-on-disk'])
    usePapelizDesktopPlatformStore.setState({ papelizDesktopPlatform: null })
    expect((await listPapelizRecentVaults(false)).map((recentVault) => recentVault.papelizVaultId)).toEqual(['old-vault-id'])
  })
})

// The questions the app asks while a vault's folder is picked, answered the way each test says, and kept.
function createTestDesktopVaultFolderQuestions(answers: { refusedAppFolderAnswers?: boolean[]; differentDesktopFolderAnswers?: ('choose-again' | 'open-picked-folder' | 'cancel')[] }) {
  const askedQuestions = { refusedAppFolderPaths: [] as string[], differentDesktopFolders: [] as PapelizDifferentDesktopFolder[] }
  const desktopVaultFolderQuestions: PapelizDesktopVaultFolderQuestions = {
    askAboutRefusedAppFolder: async (refusedDesktopFolderPath) => {
      askedQuestions.refusedAppFolderPaths.push(refusedDesktopFolderPath)
      return answers.refusedAppFolderAnswers?.shift() ?? false
    },
    askAboutDifferentDesktopFolder: async (differentDesktopFolder) => {
      askedQuestions.differentDesktopFolders.push(differentDesktopFolder)
      return answers.differentDesktopFolderAnswers?.shift() ?? 'cancel'
    },
  }
  return { askedQuestions, desktopVaultFolderQuestions }
}

const desktopTestAppFolderPath = 'C:\\Users\\Ada\\AppData\\Roaming\\com.papeliz.desktop\\Notes'
const desktopTestOtherVaultFolderPath = 'C:\\Users\\Ada\\Launch Plan'

describe('a recent vault Papeliz for Windows no longer remembers (Choose Again)', () => {
  it('says which recent folders open with one click, by vault id, and nothing in a browser', async () => {
    const testDesktopPlatform = createTestDesktopPlatform()
    const papelizOpenVault = await openDesktopTestVaultFolder(testDesktopPlatform)
    expect(await readPapelizRecentDesktopVaultFolderStates(await listPapelizRecentVaults(false))).toEqual(new Map([[papelizOpenVault.papelizVaultId, 'remembered']]))
    testDesktopPlatform.desktopVaultFolderStatesByPath[desktopTestVaultFolderPath] = 'not-remembered'
    expect(await readPapelizRecentDesktopVaultFolderStates(await listPapelizRecentVaults(false))).toEqual(new Map([[papelizOpenVault.papelizVaultId, 'not-remembered']]))
    usePapelizDesktopPlatformStore.setState({ papelizDesktopPlatform: null })
    expect(await readPapelizRecentDesktopVaultFolderStates([])).toEqual(new Map())
  })

  it('opens the folder window at its folder, titled for it; picking that folder opens and remembers it', async () => {
    const testDesktopPlatform = createTestDesktopPlatform()
    const papelizOpenVault = await openDesktopTestVaultFolder(testDesktopPlatform)
    testDesktopPlatform.nativelyRememberedDesktopVaultFolderPaths.length = 0
    // Picked with another letter case and a slash at the end: still its own folder, opened by the row's path.
    testDesktopPlatform.nextPickedDesktopFolderPath = 'c:\\users\\ada\\field notes\\'
    const { askedQuestions, desktopVaultFolderQuestions } = createTestDesktopVaultFolderQuestions({})
    const chooseAgainResult = await chooseRecentDesktopVaultFolderAgain(await readOnlyRecentVault() as { papelizVaultDisplayName: string; desktopVaultFolderPath: string }, desktopVaultFolderQuestions)
    expect(testDesktopPlatform.shownDesktopFolderPickerTitles.at(-1)).toBe('Choose “Field Notes” Again to Open It')
    expect(describePapelizChooseAgainDesktopFolderPickerTitle('Field Notes')).toBe('Choose “Field Notes” Again to Open It')
    expect(testDesktopPlatform.shownDesktopFolderPickerStartingFolderPaths.at(-1)).toBe(desktopTestVaultFolderPath)
    expect(chooseAgainResult?.openVaultOutcome === 'opened' && chooseAgainResult.papelizOpenVault.papelizVaultId).toBe(papelizOpenVault.papelizVaultId)
    expect(testDesktopPlatform.nativelyRememberedDesktopVaultFolderPaths).toEqual([desktopTestVaultFolderPath])
    expect(askedQuestions).toEqual({ refusedAppFolderPaths: [], differentDesktopFolders: [] })
  })

  it('closes quietly when the folder window is closed', async () => {
    const testDesktopPlatform = createTestDesktopPlatform()
    await openDesktopTestVaultFolder(testDesktopPlatform)
    testDesktopPlatform.nextPickedDesktopFolderPath = null
    const { desktopVaultFolderQuestions } = createTestDesktopVaultFolderQuestions({})
    expect(await chooseRecentDesktopVaultFolderAgain(await readOnlyRecentVault() as { papelizVaultDisplayName: string; desktopVaultFolderPath: string }, desktopVaultFolderQuestions)).toBeNull()
  })

  it('asks about a different folder: Choose Again opens the window again, and Open opens the folder picked', async () => {
    const testDesktopPlatform = createTestDesktopPlatform()
    await openDesktopTestVaultFolder(testDesktopPlatform)
    testDesktopPlatform.fakeDesktopFileSystem.addFakeDesktopFiles(desktopTestOtherVaultFolderPath, { 'Plan.md': '# Plan' })
    const recentDesktopVault = (await readOnlyRecentVault()) as { papelizVaultDisplayName: string; desktopVaultFolderPath: string }
    testDesktopPlatform.queuedDesktopFolderPickAnswers.push(
      { desktopFolderPickAnswer: 'picked', pickedDesktopFolderPath: desktopTestOtherVaultFolderPath },
      { desktopFolderPickAnswer: 'picked', pickedDesktopFolderPath: desktopTestOtherVaultFolderPath },
    )
    const { askedQuestions, desktopVaultFolderQuestions } = createTestDesktopVaultFolderQuestions({ differentDesktopFolderAnswers: ['choose-again', 'open-picked-folder'] })
    const chooseAgainResult = await chooseRecentDesktopVaultFolderAgain(recentDesktopVault, desktopVaultFolderQuestions)
    expect(askedQuestions.differentDesktopFolders).toEqual([
      { recentVaultDisplayName: 'Field Notes', recentDesktopVaultFolderPath: desktopTestVaultFolderPath, pickedDesktopFolderName: 'Launch Plan', pickedDesktopFolderPath: desktopTestOtherVaultFolderPath },
      { recentVaultDisplayName: 'Field Notes', recentDesktopVaultFolderPath: desktopTestVaultFolderPath, pickedDesktopFolderName: 'Launch Plan', pickedDesktopFolderPath: desktopTestOtherVaultFolderPath },
    ])
    expect(testDesktopPlatform.shownDesktopFolderPickerTitles.filter((shownTitle) => shownTitle === 'Choose “Field Notes” Again to Open It')).toHaveLength(2)
    expect(chooseAgainResult?.openVaultOutcome === 'opened' && chooseAgainResult.papelizOpenVault.papelizVaultDisplayName).toBe('Launch Plan')
    // Cancel there stops quietly.
    testDesktopPlatform.queuedDesktopFolderPickAnswers.push({ desktopFolderPickAnswer: 'picked', pickedDesktopFolderPath: desktopTestOtherVaultFolderPath })
    const cancellingQuestions = createTestDesktopVaultFolderQuestions({ differentDesktopFolderAnswers: ['cancel'] })
    expect(await chooseRecentDesktopVaultFolderAgain(recentDesktopVault, cancellingQuestions.desktopVaultFolderQuestions)).toBeNull()
  })

  it('refuses a folder inside Papeliz’s own folders at every pick, asking to choose another, or failing with the same words', async () => {
    const testDesktopPlatform = createTestDesktopPlatform()
    testDesktopPlatform.fakeDesktopFileSystem.addFakeDesktopFiles(desktopTestVaultFolderPath, { 'Inbox.md': '# Inbox' })
    const refusedAppFolderAnswer: PapelizDesktopFolderPickAnswer = { desktopFolderPickAnswer: 'inside-papeliz-app-folders', refusedDesktopFolderPath: desktopTestAppFolderPath }
    // Open Vault: refused, Choose Another Folder, then a folder outside them opens.
    testDesktopPlatform.queuedDesktopFolderPickAnswers.push(refusedAppFolderAnswer)
    testDesktopPlatform.nextPickedDesktopFolderPath = desktopTestVaultFolderPath
    const openVaultQuestions = createTestDesktopVaultFolderQuestions({ refusedAppFolderAnswers: [true] })
    const openVaultResult = await pickAndOpenPapelizVaultFolder(openVaultQuestions.desktopVaultFolderQuestions)
    expect(openVaultQuestions.askedQuestions.refusedAppFolderPaths).toEqual([desktopTestAppFolderPath])
    expect(openVaultResult.openVaultOutcome === 'opened' && openVaultResult.papelizOpenVault.papelizVaultDisplayName).toBe('Field Notes')
    expect(testDesktopPlatform.nativelyRememberedDesktopVaultFolderPaths).toEqual([desktopTestVaultFolderPath])
    // New Vault's place: refused, then Cancel.
    testDesktopPlatform.queuedDesktopFolderPickAnswers.push(refusedAppFolderAnswer)
    const newVaultQuestions = createTestDesktopVaultFolderQuestions({ refusedAppFolderAnswers: [false] })
    expect(await pickPapelizNewVaultParentFolder(newVaultQuestions.desktopVaultFolderQuestions)).toEqual({ openVaultOutcome: 'cancelled' })
    // Choose Again: refused, then Cancel, quietly.
    testDesktopPlatform.queuedDesktopFolderPickAnswers.push(refusedAppFolderAnswer)
    const chooseAgainQuestions = createTestDesktopVaultFolderQuestions({ refusedAppFolderAnswers: [false] })
    expect(await chooseRecentDesktopVaultFolderAgain(await readOnlyRecentVault() as { papelizVaultDisplayName: string; desktopVaultFolderPath: string }, chooseAgainQuestions.desktopVaultFolderQuestions)).toBeNull()
    expect(chooseAgainQuestions.askedQuestions.refusedAppFolderPaths).toEqual([desktopTestAppFolderPath])
    // With no one to ask, the same words as a failure.
    testDesktopPlatform.queuedDesktopFolderPickAnswers.push(refusedAppFolderAnswer)
    expect(await pickAndOpenPapelizVaultFolder()).toEqual({ openVaultOutcome: 'failed', openVaultFailureMessage: `${papelizRefusedAppFolderTitle}. ${papelizRefusedAppFolderSentence}` })
    expect(papelizRefusedAppFolderTitle).toBe('This Folder Can’t Be a Vault')
    expect(papelizRefusedAppFolderSentence).toBe('It’s inside the folder where Papeliz keeps its settings. Choose a folder outside it.')
  })
})

function buildTestEndToEndVaultEncryptionSettingsJson(papelizEncryptedVaultId: string): string {
  return JSON.stringify(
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
}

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

describe('deleting remembered vault folders cleans up drafts, keys, and recent encryption kind rows', () => {
  it('clears recovery drafts, desktop remembered key, and recent encryption kind row when deleting a desktop folder vault', async () => {
    const vaultEncryptionDeviceStore = createTestVaultEncryptionDeviceRecordStore()
    const testDesktopPlatform = createTestDesktopPlatform()
    usePapelizVaultEncryptionDeviceStoreForTests(
      vaultEncryptionDeviceStore,
      usePapelizDesktopPlatformStore.getState().papelizDesktopPlatform,
    )
    const deletedEncryptedVaultId = createPapelizEncryptedVaultId()
    const survivingEncryptedVaultId = createPapelizEncryptedVaultId()

    testDesktopPlatform.fakeDesktopFileSystem.addFakeDesktopFiles(desktopTestVaultFolderPath, {
      'Inbox.md': '# Inbox',
      [`.papeliz/${papelizVaultEncryptionSettingsFileName}`]: buildTestEndToEndVaultEncryptionSettingsJson(deletedEncryptedVaultId),
    })
    testDesktopPlatform.nextPickedDesktopFolderPath = desktopTestVaultFolderPath
    const openVaultResult = await pickAndOpenPapelizVaultFolder()
    expect(openVaultResult.openVaultOutcome).toBe('needs-unlock')
    const deletedVaultId = (await readOnlyRecentVault()).papelizVaultId
    const survivingVaultId = 'surviving-desktop-vault-id'

    await writePapelizNoteRecoveryDraft(deletedVaultId, 'Inbox.md', 'unsaved private desktop draft', '# Inbox')
    await writePapelizNoteRecoveryDraft(survivingVaultId, 'Keep.md', 'surviving draft', '# Keep')
    await rememberPapelizVaultEncryptionKeyBytes(
      deletedEncryptedVaultId,
      createPapelizVaultEncryptionRandomBytes(papelizVaultEncryptionSymmetricKeyByteLength),
    )
    await rememberPapelizVaultEncryptionKeyBytes(
      survivingEncryptedVaultId,
      createPapelizVaultEncryptionRandomBytes(papelizVaultEncryptionSymmetricKeyByteLength),
    )
    await recordPapelizRecentVaultEncryptionKind({
      papelizVaultId: deletedVaultId,
      papelizVaultEncryptionKind: 'end-to-end',
      papelizEncryptedVaultId: deletedEncryptedVaultId,
    })
    await recordPapelizRecentVaultEncryptionKind({
      papelizVaultId: survivingVaultId,
      papelizVaultEncryptionKind: 'end-to-end',
      papelizEncryptedVaultId: survivingEncryptedVaultId,
    })

    expect(await deletePapelizRecentVault(await readOnlyRecentVault())).toEqual({ recentVaultDeleteOutcome: 'deleted' })

    expect(await listPapelizNoteRecoveryDraftsOfVault(deletedVaultId)).toEqual([])
    expect(await listPapelizNoteRecoveryDraftsOfVault(survivingVaultId)).toHaveLength(1)
    expect(testDesktopPlatform.forgottenDesktopVaultEncryptionKeyIds).toContain(deletedEncryptedVaultId)
    expect(testDesktopPlatform.rememberedDesktopVaultEncryptionKeysById.has(deletedEncryptedVaultId)).toBe(false)
    expect(testDesktopPlatform.rememberedDesktopVaultEncryptionKeysById.has(survivingEncryptedVaultId)).toBe(true)
    const remainingEncryptionKinds = await readPapelizRecentVaultEncryptionKindRecords()
    expect(remainingEncryptionKinds.has(deletedVaultId)).toBe(false)
    expect(remainingEncryptionKinds.get(survivingVaultId)?.papelizEncryptedVaultId).toBe(survivingEncryptedVaultId)
  })

  it('clears recovery drafts, web remembered key, and recent encryption kind row when deleting a browser folder handle vault', async () => {
    const vaultEncryptionDeviceStore = createTestVaultEncryptionDeviceRecordStore()
    usePapelizVaultEncryptionDeviceStoreForTests(vaultEncryptionDeviceStore)
    usePapelizDesktopPlatformStore.setState({ papelizDesktopPlatform: null })

    const deletedVaultId = 'browser-handle-deleted-vault'
    const survivingVaultId = 'browser-handle-surviving-vault'
    const deletedEncryptedVaultId = createPapelizEncryptedVaultId()
    const survivingEncryptedVaultId = createPapelizEncryptedVaultId()
    const fakeVaultFolder = await createPapelizFakeVaultFolder('Field Notes', {
      'Inbox.md': '# Inbox',
      [`.papeliz/${papelizVaultEncryptionSettingsFileName}`]: buildTestEndToEndVaultEncryptionSettingsJson(deletedEncryptedVaultId),
    })
    const vaultFolderHandle = fakeVaultFolder.asFileSystemDirectoryHandle() as FileSystemDirectoryHandle & {
      remove?: (removeOptions?: { recursive?: boolean }) => Promise<void>
    }
    let wasFolderRemoved = false
    vaultFolderHandle.remove = async () => {
      wasFolderRemoved = true
    }

    testBrowserDatabaseStores.set(
      papelizVaultFolderHandlesStoreName,
      new Map([
        [
          deletedVaultId,
          {
            papelizRememberedVaultFolderKind: 'browser-folder-handle',
            papelizVaultId: deletedVaultId,
            papelizVaultDisplayName: 'Field Notes',
            papelizVaultFolderHandle: vaultFolderHandle,
            papelizVaultLastOpenedAt: 1,
          },
        ],
      ]),
    )

    await writePapelizNoteRecoveryDraft(deletedVaultId, 'Inbox.md', 'unsaved private browser handle draft', '# Inbox')
    await writePapelizNoteRecoveryDraft(survivingVaultId, 'Keep.md', 'surviving browser handle draft', '# Keep')
    await rememberPapelizVaultEncryptionKeyBytes(
      deletedEncryptedVaultId,
      createPapelizVaultEncryptionRandomBytes(papelizVaultEncryptionSymmetricKeyByteLength),
    )
    await rememberPapelizVaultEncryptionKeyBytes(
      survivingEncryptedVaultId,
      createPapelizVaultEncryptionRandomBytes(papelizVaultEncryptionSymmetricKeyByteLength),
    )
    await recordPapelizRecentVaultEncryptionKind({
      papelizVaultId: deletedVaultId,
      papelizVaultEncryptionKind: 'end-to-end',
      papelizEncryptedVaultId: deletedEncryptedVaultId,
    })
    await recordPapelizRecentVaultEncryptionKind({
      papelizVaultId: survivingVaultId,
      papelizVaultEncryptionKind: 'end-to-end',
      papelizEncryptedVaultId: survivingEncryptedVaultId,
    })

    expect(
      await deleteRememberedVaultFolderFromDisk({
        papelizRememberedVaultFolderKind: 'browser-folder-handle',
        papelizVaultId: deletedVaultId,
        papelizVaultDisplayName: 'Field Notes',
        papelizVaultFolderHandle: vaultFolderHandle,
        papelizVaultLastOpenedAt: 1,
      }),
    ).toEqual({ vaultFolderDeleteOutcome: 'deleted' })

    expect(wasFolderRemoved).toBe(true)
    expect(await listPapelizNoteRecoveryDraftsOfVault(deletedVaultId)).toEqual([])
    expect(await listPapelizNoteRecoveryDraftsOfVault(survivingVaultId)).toHaveLength(1)
    expect(await isPapelizVaultEncryptionKeyRemembered(deletedEncryptedVaultId)).toBe(false)
    expect(await isPapelizVaultEncryptionKeyRemembered(survivingEncryptedVaultId)).toBe(true)
    const remainingEncryptionKinds = await readPapelizRecentVaultEncryptionKindRecords()
    expect(remainingEncryptionKinds.has(deletedVaultId)).toBe(false)
    expect(remainingEncryptionKinds.get(survivingVaultId)?.papelizEncryptedVaultId).toBe(survivingEncryptedVaultId)
  })
})
