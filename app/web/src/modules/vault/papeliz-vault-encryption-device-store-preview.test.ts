import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PapelizDesktopPlatform } from '../desktop/papeliz-desktop-platform-contract'
import {
  forgetRememberedPapelizVaultEncryptionKey,
  holdPapelizVaultEncryptionDeviceStoreInMemoryForPreview,
  isPapelizVaultEncryptionKeyRemembered,
  readPapelizRecentVaultEncryptionKindRecords,
  readRememberedPapelizVaultEncryptionKeyBytes,
  recordPapelizRecentVaultEncryptionKind,
  rememberPapelizVaultEncryptionKeyBytes,
  usePapelizVaultEncryptionDeviceStoreForTests,
  type PapelizVaultEncryptionDeviceRecordStore,
} from './papeliz-vault-encryption-device-store'

// The device's own store, as a spy that fails the test if anything reaches it.
function createWatchedDeviceRecordStore(): PapelizVaultEncryptionDeviceRecordStore {
  return {
    readRememberedVaultEncryptionKeyRecord: vi.fn(async () => undefined),
    putRememberedVaultEncryptionKeyRecord: vi.fn(async () => undefined),
    deleteRememberedVaultEncryptionKeyRecord: vi.fn(async () => undefined),
    readAllRecentVaultEncryptionKindRecords: vi.fn(async () => []),
    putRecentVaultEncryptionKindRecord: vi.fn(async () => undefined),
  }
}

// Windows' key store, watched the same way.
function createWatchedDesktopPlatform(): Pick<PapelizDesktopPlatform, 'rememberDesktopVaultEncryptionKey' | 'readRememberedDesktopVaultEncryptionKey' | 'forgetRememberedDesktopVaultEncryptionKey'> {
  return {
    rememberDesktopVaultEncryptionKey: vi.fn(async () => undefined),
    readRememberedDesktopVaultEncryptionKey: vi.fn(async () => null),
    forgetRememberedDesktopVaultEncryptionKey: vi.fn(async () => undefined),
  }
}

const testVaultEncryptionKeyBytes = new Uint8Array(32).fill(7)

describe('the eye previewer’s stand-in for the device’s key store', () => {
  let watchedDeviceRecordStore = createWatchedDeviceRecordStore()
  let watchedDesktopPlatform = createWatchedDesktopPlatform()

  beforeEach(() => {
    watchedDeviceRecordStore = createWatchedDeviceRecordStore()
    watchedDesktopPlatform = createWatchedDesktopPlatform()
    usePapelizVaultEncryptionDeviceStoreForTests(watchedDeviceRecordStore, watchedDesktopPlatform as PapelizDesktopPlatform)
  })

  afterEach(() => {
    holdPapelizVaultEncryptionDeviceStoreInMemoryForPreview(false)
    usePapelizVaultEncryptionDeviceStoreForTests(null)
  })

  it('keeps a key remembered while a preview is held in memory, and never reaches the browser’s or Windows’ store', async () => {
    holdPapelizVaultEncryptionDeviceStoreInMemoryForPreview(true)
    await rememberPapelizVaultEncryptionKeyBytes('pzvault_preview', testVaultEncryptionKeyBytes)
    expect(await isPapelizVaultEncryptionKeyRemembered('pzvault_preview')).toBe(true)
    expect(await readRememberedPapelizVaultEncryptionKeyBytes('pzvault_preview')).toEqual(testVaultEncryptionKeyBytes)
    await recordPapelizRecentVaultEncryptionKind({ papelizVaultId: 'preview-row', papelizVaultEncryptionKind: 'end-to-end', papelizEncryptedVaultId: 'pzvault_preview' })
    expect((await readPapelizRecentVaultEncryptionKindRecords()).get('preview-row')?.papelizVaultEncryptionKind).toBe('end-to-end')
    await forgetRememberedPapelizVaultEncryptionKey('pzvault_preview')
    expect(await isPapelizVaultEncryptionKeyRemembered('pzvault_preview')).toBe(false)

    for (const watchedCall of [...Object.values(watchedDeviceRecordStore), ...Object.values(watchedDesktopPlatform)]) expect(watchedCall).not.toHaveBeenCalled()
  })

  it('drops what the previews kept once every previewer is Live, and reads the device’s store again', async () => {
    holdPapelizVaultEncryptionDeviceStoreInMemoryForPreview(true)
    await rememberPapelizVaultEncryptionKeyBytes('pzvault_preview', testVaultEncryptionKeyBytes)
    holdPapelizVaultEncryptionDeviceStoreInMemoryForPreview(false)

    expect(await isPapelizVaultEncryptionKeyRemembered('pzvault_preview')).toBe(false)
    expect(watchedDesktopPlatform.readRememberedDesktopVaultEncryptionKey).toHaveBeenCalledWith('pzvault_preview')
    expect(watchedDesktopPlatform.rememberDesktopVaultEncryptionKey).not.toHaveBeenCalled()
  })
})
