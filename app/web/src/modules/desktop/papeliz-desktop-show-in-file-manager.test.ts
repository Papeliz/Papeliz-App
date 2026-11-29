import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createPapelizDesktopFolderVaultAdapter } from '../vault/papeliz-desktop-folder-vault-adapter'
import { createPapelizFakeDesktopFileSystem } from '../vault/papeliz-fake-desktop-file-system.test-support'
import { PapelizInMemoryVaultAdapter } from '../vault/papeliz-in-memory-vault-adapter'
import { makePapelizEndToEndVault } from '../vault/papeliz-vault-encryption'
import { usePapelizVaultEncryptionDeviceStoreForTests, type PapelizVaultEncryptionDeviceRecordStore } from '../vault/papeliz-vault-encryption-device-store'
import { usePapelizVaultArgon2idSettingsForTests } from '../vault/papeliz-vault-encryption-passphrase-key'
import { describePapelizShowInFileManagerLabel, readPapelizVaultFileManagerPlace, resolvePapelizVaultEntryDesktopPath } from './papeliz-desktop-show-in-file-manager'

const testVaultFolderPath = 'C:\\Users\\Sam\\Documents\\Field Notes'
const joinWindowsDesktopPath = (desktopFolderPath: string, ...desktopPathNames: string[]) => [desktopFolderPath, ...desktopPathNames].join('\\')

describe('Show in Explorer', () => {
  it('goes by each system’s own name for its file manager', () => {
    expect(describePapelizShowInFileManagerLabel('windows')).toBe('Show in Explorer')
    expect(describePapelizShowInFileManagerLabel('macos')).toBe('Show in Finder')
    expect(describePapelizShowInFileManagerLabel('linux')).toBe('Show in Folder')
  })

  it('shows a note or folder at its path inside the vault’s folder, and the vault’s top as the folder itself', () => {
    expect(resolvePapelizVaultEntryDesktopPath(testVaultFolderPath, '', joinWindowsDesktopPath)).toBe(testVaultFolderPath)
    expect(resolvePapelizVaultEntryDesktopPath(testVaultFolderPath, 'Projects/Roadmap.md', joinWindowsDesktopPath)).toBe(`${testVaultFolderPath}\\Projects\\Roadmap.md`)
    expect(resolvePapelizVaultEntryDesktopPath(testVaultFolderPath, 'Projects', joinWindowsDesktopPath)).toBe(`${testVaultFolderPath}\\Projects`)
  })

  it('knows a desktop folder vault’s folder, and shows its notes one by one', () => {
    const desktopFolderVaultAdapter = createPapelizDesktopFolderVaultAdapter(testVaultFolderPath, createPapelizFakeDesktopFileSystem(testVaultFolderPath, { 'Inbox.md': '# Inbox\n' }))
    expect(readPapelizVaultFileManagerPlace(desktopFolderVaultAdapter)).toEqual({ desktopVaultFolderPath: testVaultFolderPath, areVaultEntriesShownInFileManager: true })
  })

  it('has nothing to show for a vault with no folder on disk', () => {
    expect(readPapelizVaultFileManagerPlace(new PapelizInMemoryVaultAdapter([{ vaultNoteRelativePath: 'Inbox.md', vaultNoteText: '# Inbox\n' }]))).toBeNull()
  })
})

describe('Show in Explorer in an End-to-end vault', () => {
  const testDeviceRecordStore: PapelizVaultEncryptionDeviceRecordStore = {
    readRememberedVaultEncryptionKeyRecord: async () => undefined,
    putRememberedVaultEncryptionKeyRecord: async () => undefined,
    deleteRememberedVaultEncryptionKeyRecord: async () => undefined,
    readAllRecentVaultEncryptionKindRecords: async () => [],
    putRecentVaultEncryptionKindRecord: async () => undefined,
  }

  beforeEach(() => {
    usePapelizVaultArgon2idSettingsForTests({ argon2idMemoryKibibytes: 64, argon2idPassCount: 1, argon2idParallelism: 1 })
    usePapelizVaultEncryptionDeviceStoreForTests(testDeviceRecordStore, null)
  })

  afterEach(() => {
    usePapelizVaultArgon2idSettingsForTests(null)
    usePapelizVaultEncryptionDeviceStoreForTests(null)
  })

  it('shows only the vault’s folder, since each note is stored under a hidden name', async () => {
    const desktopFolderVaultAdapter = createPapelizDesktopFolderVaultAdapter(testVaultFolderPath, createPapelizFakeDesktopFileSystem(testVaultFolderPath, {}))
    const madeEndToEndVault = await makePapelizEndToEndVault({
      newVaultOpenVault: { papelizVaultId: 'test-vault-row', papelizVaultDisplayName: 'Field Notes', papelizVaultAdapter: desktopFolderVaultAdapter },
      vaultPassphrase: 'correct horse battery staple',
    })
    if (madeEndToEndVault.endToEndVaultUnlockOutcome !== 'unlocked') throw new Error(`The vault wasn’t made: ${JSON.stringify(madeEndToEndVault)}`)
    expect(readPapelizVaultFileManagerPlace(madeEndToEndVault.papelizOpenVault.papelizVaultAdapter)).toEqual({
      desktopVaultFolderPath: testVaultFolderPath,
      areVaultEntriesShownInFileManager: false,
    })
  })
})
