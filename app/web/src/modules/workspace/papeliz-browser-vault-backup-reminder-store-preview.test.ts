import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PapelizBrowserVaultRecord } from '../vault/papeliz-browser-vaults'
import { usePapelizBrowserStorageStore } from './papeliz-browser-storage-store'
import { holdPapelizBrowserVaultPreviewStandIn, usePapelizBrowserVaultBackupReminderStore, type PapelizBrowserVaultPreviewStandIn } from './papeliz-browser-vault-backup-reminder-store'
import { papelizEyePreviewerVaultIdPrefix } from './papeliz-eye-previewer-vault-id'

// The browser's own storage, watched: none of it may be reached for the eye previewer's made-up vault.
const browserStorageCalls = vi.hoisted(() => ({
  readBrowserVaultRecord: vi.fn(async () => undefined),
  updateBrowserVaultRecord: vi.fn(async () => null),
  readBrowserStorageKeptState: vi.fn(async () => 'kept' as const),
  readBrowserStorageEstimate: vi.fn(async () => ({ browserStorageUsedByteCount: 1, browserStorageQuotaByteCount: 2 })),
}))

vi.mock('../vault/papeliz-browser-vaults', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../vault/papeliz-browser-vaults')>()),
  readPapelizBrowserVaultRecord: browserStorageCalls.readBrowserVaultRecord,
  updatePapelizBrowserVaultRecord: browserStorageCalls.updateBrowserVaultRecord,
}))

vi.mock('../vault/papeliz-browser-vault-storage', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../vault/papeliz-browser-vault-storage')>()),
  readPapelizBrowserStorageKeptState: browserStorageCalls.readBrowserStorageKeptState,
  readPapelizBrowserStorageEstimate: browserStorageCalls.readBrowserStorageEstimate,
}))

const madeUpVaultId = `${papelizEyePreviewerVaultIdPrefix}7`

function createTestStandIn(): PapelizBrowserVaultPreviewStandIn {
  let standInRecordFields: Omit<PapelizBrowserVaultRecord, 'papelizVaultId'> = {
    papelizVaultDisplayName: 'Preview vault',
    papelizBrowserVaultCreatedAt: 0,
    papelizVaultLastOpenedAt: 0,
    papelizVaultHiddenAt: null,
    papelizBrowserVaultLastBackupAt: null,
    papelizBrowserVaultFirstChangeSinceBackupAt: 0,
    papelizBrowserVaultBackupReminderOn: true,
    papelizBrowserVaultBackupReminderIntervalMinutes: 30,
    papelizBrowserVaultBackupReminderShownAt: null,
  }
  return {
    readStandInBrowserVaultRecord: (papelizVaultId) => ({ papelizVaultId, ...standInRecordFields }),
    updateStandInBrowserVaultRecord: (papelizVaultId, browserVaultRecordChanges) => {
      standInRecordFields = { ...standInRecordFields, ...browserVaultRecordChanges }
      return { papelizVaultId, ...standInRecordFields }
    },
    listStandInBrowserVaultRecords: () => [],
    renameStandInBrowserVault: async (papelizVaultId, typedBrowserVaultName) => ({ papelizVaultId, ...standInRecordFields, papelizVaultDisplayName: typedBrowserVaultName }),
    downloadStandInBrowserVaultBackup: vi.fn(async () => ({ browserVaultBackupDownloadOutcome: 'cancelled' as const })),
    readStandInBrowserStorageState: () => ({ browserStorageKeptState: 'not-kept', browserStorageEstimate: { browserStorageUsedByteCount: 95, browserStorageQuotaByteCount: 100 } }),
  }
}

beforeEach(() => {
  vi.clearAllMocks()
  usePapelizBrowserVaultBackupReminderStore.setState({ openBrowserVaultRecord: null, isBrowserVaultBackupDownloading: false })
  usePapelizBrowserStorageStore.setState({ browserStorageKeptState: 'unknown', browserStorageEstimate: null })
})

afterEach(() => holdPapelizBrowserVaultPreviewStandIn(null))

describe('the eye previewer’s made-up browser vault', () => {
  it('reads and changes its row, its backup and the storage through the stand-in, never the browser’s storage', async () => {
    const testStandIn = createTestStandIn()
    holdPapelizBrowserVaultPreviewStandIn(testStandIn)
    const reminderStore = usePapelizBrowserVaultBackupReminderStore.getState()

    await reminderStore.refreshOpenBrowserVaultRecord(madeUpVaultId)
    expect(usePapelizBrowserVaultBackupReminderStore.getState().openBrowserVaultRecord?.papelizVaultDisplayName).toBe('Preview vault')
    await reminderStore.setBrowserVaultBackupReminder({ papelizBrowserVaultBackupReminderOn: false })
    await reminderStore.noteBrowserVaultBackupReminderShown(5)
    expect(usePapelizBrowserVaultBackupReminderStore.getState().openBrowserVaultRecord).toMatchObject({
      papelizBrowserVaultBackupReminderOn: false,
      papelizBrowserVaultBackupReminderShownAt: 5,
    })
    await reminderStore.downloadOpenBrowserVaultBackup()
    expect(testStandIn.downloadStandInBrowserVaultBackup).toHaveBeenCalledOnce()

    await usePapelizBrowserStorageStore.getState().refreshBrowserStorageState()
    expect(usePapelizBrowserStorageStore.getState().browserStorageEstimate).toEqual({ browserStorageUsedByteCount: 95, browserStorageQuotaByteCount: 100 })

    expect(browserStorageCalls.readBrowserVaultRecord).not.toHaveBeenCalled()
    expect(browserStorageCalls.updateBrowserVaultRecord).not.toHaveBeenCalled()
    expect(browserStorageCalls.readBrowserStorageKeptState).not.toHaveBeenCalled()
    expect(browserStorageCalls.readBrowserStorageEstimate).not.toHaveBeenCalled()
  })

  it('reads nothing from the browser’s storage once the stand-in is put away', async () => {
    await usePapelizBrowserVaultBackupReminderStore.getState().refreshOpenBrowserVaultRecord(madeUpVaultId)
    expect(usePapelizBrowserVaultBackupReminderStore.getState().openBrowserVaultRecord).toBeNull()
    expect(browserStorageCalls.readBrowserVaultRecord).not.toHaveBeenCalled()

    // A real browser vault still reads its own row.
    await usePapelizBrowserVaultBackupReminderStore.getState().refreshOpenBrowserVaultRecord('a-real-browser-vault')
    expect(browserStorageCalls.readBrowserVaultRecord).toHaveBeenCalledWith('a-real-browser-vault')
  })
})
