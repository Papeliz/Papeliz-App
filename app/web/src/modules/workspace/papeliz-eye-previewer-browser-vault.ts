import type { PapelizBrowserVaultRecord } from '../vault/papeliz-browser-vaults'
import type { PapelizBrowserStorageEstimate, PapelizBrowserStorageKeptState } from '../vault/papeliz-browser-vault-storage'
import type { PapelizBrowserVaultPreviewStandIn } from './papeliz-browser-vault-backup-reminder-store'
import { showPapelizEyePreviewerPreviewOnlyNotice } from './papeliz-eye-previewer-notice'

// The eye previewer's stand-in for its made-up vault kept in a browser (development builds only,
// papeliz-workspace-eye-previewer.ts). It holds the made-up vault's row (its reminder and last backup), two other browser
// vaults beside it, and the browser's storage, all in memory: the Reminder tab, the status bar and Settings › Vault read
// them from here, and never from this browser's storage. A change to the reminder or a rename is kept here only, and
// Download Backup only says it's a preview.

export type PapelizEyePreviewerBrowserVaultLook =
  | 'vault-tab'
  | 'name-taken'
  | 'reminder-backup-due'
  | 'reminder-off'
  | 'backed-up-today'
  | 'backing-up'
  | 'storage-kept'
  | 'storage-nearly-full'
  | 'reminder-toast'
  | 'storage-full-save'

// The other browser vaults beside the made-up one; Recipes is the name Name Taken types.
export const papelizEyePreviewerTakenBrowserVaultName = 'Recipes'
const papelizEyePreviewerOtherBrowserVaultNames = [papelizEyePreviewerTakenBrowserVaultName, 'Work notes']

const papelizMinuteMilliseconds = 60_000

export function createPapelizEyePreviewerBrowserVaultStandIn(browserVaultLook: PapelizEyePreviewerBrowserVaultLook, previewVaultDisplayName: string): PapelizBrowserVaultPreviewStandIn {
  const previewNow = Date.now()
  // Changes waiting since three hours ago: past the 30-minute reminder, so Backup Due shows.
  const isBackupDue = ['reminder-backup-due', 'reminder-off', 'backing-up', 'reminder-toast', 'storage-full-save'].includes(browserVaultLook)
  let previewBrowserVaultRecordFields: Omit<PapelizBrowserVaultRecord, 'papelizVaultId'> = {
    papelizVaultDisplayName: previewVaultDisplayName,
    papelizBrowserVaultCreatedAt: previewNow - 30 * 24 * 60 * papelizMinuteMilliseconds,
    papelizVaultLastOpenedAt: previewNow,
    papelizVaultHiddenAt: null,
    // Backed up 20 minutes ago, with nothing changed since.
    papelizBrowserVaultLastBackupAt: browserVaultLook === 'backed-up-today' ? previewNow - 20 * papelizMinuteMilliseconds : null,
    papelizBrowserVaultFirstChangeSinceBackupAt: isBackupDue ? previewNow - 3 * 60 * papelizMinuteMilliseconds : null,
    papelizBrowserVaultBackupReminderOn: browserVaultLook !== 'reminder-off',
    papelizBrowserVaultBackupReminderIntervalMinutes: 30,
    // The reminder shows by itself only in its own look; elsewhere it showed just now.
    papelizBrowserVaultBackupReminderShownAt: browserVaultLook === 'reminder-toast' ? null : previewNow,
  }
  const browserStorageKeptState: PapelizBrowserStorageKeptState = browserVaultLook === 'storage-kept' ? 'kept' : 'not-kept'
  const browserStorageEstimate: PapelizBrowserStorageEstimate =
    browserVaultLook === 'storage-nearly-full' || browserVaultLook === 'storage-full-save'
      ? { browserStorageUsedByteCount: 1_940_000_000, browserStorageQuotaByteCount: 2_100_000_000 }
      : { browserStorageUsedByteCount: 12_400_000, browserStorageQuotaByteCount: 2_100_000_000 }

  const readStandInBrowserVaultRecord = (papelizVaultId: string): PapelizBrowserVaultRecord => ({ papelizVaultId, ...previewBrowserVaultRecordFields })
  return {
    readStandInBrowserVaultRecord,
    updateStandInBrowserVaultRecord: (papelizVaultId, browserVaultRecordChanges) => {
      const { papelizVaultId: _changedVaultId, ...changedRecordFields } = browserVaultRecordChanges
      previewBrowserVaultRecordFields = { ...previewBrowserVaultRecordFields, ...changedRecordFields }
      return readStandInBrowserVaultRecord(papelizVaultId)
    },
    listStandInBrowserVaultRecords: (papelizVaultId) => [
      readStandInBrowserVaultRecord(papelizVaultId),
      ...papelizEyePreviewerOtherBrowserVaultNames.map((otherBrowserVaultName, otherBrowserVaultIndex) => ({
        ...readStandInBrowserVaultRecord(`${papelizVaultId}-other-${otherBrowserVaultIndex + 1}`),
        papelizVaultDisplayName: otherBrowserVaultName,
      })),
    ],
    renameStandInBrowserVault: async (papelizVaultId, typedBrowserVaultName) => {
      previewBrowserVaultRecordFields = { ...previewBrowserVaultRecordFields, papelizVaultDisplayName: typedBrowserVaultName.trim() }
      return readStandInBrowserVaultRecord(papelizVaultId)
    },
    downloadStandInBrowserVaultBackup: async () => {
      showPapelizEyePreviewerPreviewOnlyNotice('Nothing backed up: this is only a preview.')
      return { browserVaultBackupDownloadOutcome: 'cancelled' }
    },
    readStandInBrowserStorageState: () => ({ browserStorageKeptState, browserStorageEstimate }),
  }
}
