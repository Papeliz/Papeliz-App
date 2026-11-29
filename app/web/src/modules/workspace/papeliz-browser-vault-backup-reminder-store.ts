import { create } from 'zustand'
import { buildPapelizBrowserVaultBackupFileName, createPapelizBrowserVaultBackupZipBlob, notePapelizBrowserVaultBackedUp } from '../vault/papeliz-browser-vault-backup'
import {
  readPapelizBrowserVaultRecord,
  updatePapelizBrowserVaultRecord,
  type PapelizBrowserVaultBackupReminderIntervalMinutes,
  type PapelizBrowserVaultRecord,
} from '../vault/papeliz-browser-vaults'
import type { PapelizBrowserStorageEstimate, PapelizBrowserStorageKeptState } from '../vault/papeliz-browser-vault-storage'
import { describePapelizFailureMessage } from '../vault/papeliz-failure-code-words'
import { isPapelizEyePreviewerVaultId } from './papeliz-eye-previewer-vault-id'
import { buildThenSavePapelizExportFile } from './papeliz-export-file-save'

// A browser vault's backups: Download backup, and the reminder (Settings › Reminder). The reminder is
// due only while the vault has changes since its last backup, once its interval has passed since the
// first of them, and again an interval after it last showed (Later counts as shown). It shows in the
// tab in view; the time it showed is kept in the vault's row, so the other tabs don't repeat it. The
// status bar says "Backup due" from the first interval on, until a backup is done.

const papelizMinuteMilliseconds = 60_000

function getBrowserVaultBackupReminderIntervalMilliseconds(browserVaultRecord: PapelizBrowserVaultRecord): number {
  return browserVaultRecord.papelizBrowserVaultBackupReminderIntervalMinutes * papelizMinuteMilliseconds
}

// The status bar's "Backup due": changes waiting longer than the interval.
export function isPapelizBrowserVaultBackupOverdue(browserVaultRecord: PapelizBrowserVaultRecord, currentTime: number): boolean {
  const firstChangeSinceBackupAt = browserVaultRecord.papelizBrowserVaultFirstChangeSinceBackupAt
  if (!browserVaultRecord.papelizBrowserVaultBackupReminderOn || firstChangeSinceBackupAt === null) return false
  return currentTime - firstChangeSinceBackupAt >= getBrowserVaultBackupReminderIntervalMilliseconds(browserVaultRecord)
}

// Whether the reminder should show now.
export function isPapelizBrowserVaultBackupReminderDue(browserVaultRecord: PapelizBrowserVaultRecord, currentTime: number): boolean {
  if (!isPapelizBrowserVaultBackupOverdue(browserVaultRecord, currentTime)) return false
  const backupReminderShownAt = browserVaultRecord.papelizBrowserVaultBackupReminderShownAt
  return backupReminderShownAt === null || currentTime - backupReminderShownAt >= getBrowserVaultBackupReminderIntervalMilliseconds(browserVaultRecord)
}

export type PapelizBrowserVaultBackupDownloadResult =
  | { browserVaultBackupDownloadOutcome: 'downloaded'; browserVaultBackupFileName: string }
  | { browserVaultBackupDownloadOutcome: 'cancelled' }
  | { browserVaultBackupDownloadOutcome: 'failed'; browserVaultBackupFailureMessage: string }

// Download backup, from a click: the backup is built first, then Chrome and Edge ask where to save it
// (shortly after the click only; a longer build downloads), other browsers download it. It counts as
// done once the file is handed over.
export async function downloadPapelizBrowserVaultBackupFromClick(browserVaultRecord: PapelizBrowserVaultRecord): Promise<PapelizBrowserVaultBackupDownloadResult> {
  const browserVaultBackupDate = new Date()
  const browserVaultBackupFileName = buildPapelizBrowserVaultBackupFileName(browserVaultRecord.papelizVaultDisplayName, browserVaultBackupDate)
  try {
    const { exportFileSaveOutcome: backupFileSaveOutcome } = await buildThenSavePapelizExportFile(
      browserVaultBackupFileName,
      { exportFileDescription: 'Vault backup (.zip)', exportFileMediaType: 'application/zip', exportFileExtension: '.zip' },
      async () => ({ exportFileBlob: await createPapelizBrowserVaultBackupZipBlob(browserVaultRecord, browserVaultBackupDate) }),
    )
    if (backupFileSaveOutcome === 'save-dialog-closed') return { browserVaultBackupDownloadOutcome: 'cancelled' }
    await notePapelizBrowserVaultBackedUp(browserVaultRecord.papelizVaultId)
    return { browserVaultBackupDownloadOutcome: 'downloaded', browserVaultBackupFileName }
  } catch (browserVaultBackupError) {
    return {
      browserVaultBackupDownloadOutcome: 'failed',
      browserVaultBackupFailureMessage: describePapelizFailureMessage(`Couldn’t back up “${browserVaultRecord.papelizVaultDisplayName}”`, browserVaultBackupError),
    }
  }
}

// The eye previewer's stand-in for its made-up browser vault (development builds only,
// papeliz-eye-previewer-browser-vault.ts). While one is held, the made-up vault's row, the other browser vaults beside it
// and the browser's storage are read from it, and the reminder's changes, a rename and Download Backup go to it. The
// made-up vault never reads or writes this browser's storage, held or not.
export interface PapelizBrowserVaultPreviewStandIn {
  readStandInBrowserVaultRecord: (papelizVaultId: string) => PapelizBrowserVaultRecord
  updateStandInBrowserVaultRecord: (papelizVaultId: string, browserVaultRecordChanges: Partial<PapelizBrowserVaultRecord>) => PapelizBrowserVaultRecord
  listStandInBrowserVaultRecords: (papelizVaultId: string) => PapelizBrowserVaultRecord[]
  renameStandInBrowserVault: (papelizVaultId: string, typedBrowserVaultName: string) => Promise<PapelizBrowserVaultRecord>
  downloadStandInBrowserVaultBackup: () => Promise<PapelizBrowserVaultBackupDownloadResult>
  readStandInBrowserStorageState: () => { browserStorageKeptState: PapelizBrowserStorageKeptState; browserStorageEstimate: PapelizBrowserStorageEstimate | null }
}

let heldBrowserVaultPreviewStandIn: PapelizBrowserVaultPreviewStandIn | null = null

export function holdPapelizBrowserVaultPreviewStandIn(browserVaultPreviewStandIn: PapelizBrowserVaultPreviewStandIn | null): void {
  heldBrowserVaultPreviewStandIn = browserVaultPreviewStandIn
}

export function readPapelizBrowserVaultPreviewStandIn(): PapelizBrowserVaultPreviewStandIn | null {
  return heldBrowserVaultPreviewStandIn
}

interface PapelizBrowserVaultBackupReminderState {
  // The open browser vault's row, as last read; null when no browser vault is open.
  openBrowserVaultRecord: PapelizBrowserVaultRecord | null
  isBrowserVaultBackupDownloading: boolean
  // Reads the row again (or forgets it, for null).
  refreshOpenBrowserVaultRecord: (papelizVaultId: string | null) => Promise<void>
  setBrowserVaultBackupReminder: (
    backupReminderChanges: Partial<{ papelizBrowserVaultBackupReminderOn: boolean; papelizBrowserVaultBackupReminderIntervalMinutes: PapelizBrowserVaultBackupReminderIntervalMinutes }>,
  ) => Promise<void>
  noteBrowserVaultBackupReminderShown: (backupReminderShownAt: number) => Promise<void>
  downloadOpenBrowserVaultBackup: () => Promise<PapelizBrowserVaultBackupDownloadResult | null>
}

export const usePapelizBrowserVaultBackupReminderStore = create<PapelizBrowserVaultBackupReminderState>()((setReminderState, getReminderState) => ({
  openBrowserVaultRecord: null,
  isBrowserVaultBackupDownloading: false,

  refreshOpenBrowserVaultRecord: async (papelizVaultId) => {
    if (papelizVaultId === null) {
      setReminderState({ openBrowserVaultRecord: null })
      return
    }
    if (isPapelizEyePreviewerVaultId(papelizVaultId)) {
      setReminderState({ openBrowserVaultRecord: heldBrowserVaultPreviewStandIn?.readStandInBrowserVaultRecord(papelizVaultId) ?? null })
      return
    }
    const openBrowserVaultRecord = await readPapelizBrowserVaultRecord(papelizVaultId).catch(() => null)
    setReminderState({ openBrowserVaultRecord })
  },

  setBrowserVaultBackupReminder: async (backupReminderChanges) => {
    const openBrowserVaultRecord = getReminderState().openBrowserVaultRecord
    if (openBrowserVaultRecord === null) return
    setReminderState({ openBrowserVaultRecord: { ...openBrowserVaultRecord, ...backupReminderChanges } })
    const updatedBrowserVaultRecord = isPapelizEyePreviewerVaultId(openBrowserVaultRecord.papelizVaultId)
      ? (heldBrowserVaultPreviewStandIn?.updateStandInBrowserVaultRecord(openBrowserVaultRecord.papelizVaultId, backupReminderChanges) ?? null)
      : await updatePapelizBrowserVaultRecord(openBrowserVaultRecord.papelizVaultId, backupReminderChanges).catch(() => null)
    if (updatedBrowserVaultRecord !== null) setReminderState({ openBrowserVaultRecord: updatedBrowserVaultRecord })
  },

  noteBrowserVaultBackupReminderShown: async (backupReminderShownAt) => {
    const openBrowserVaultRecord = getReminderState().openBrowserVaultRecord
    if (openBrowserVaultRecord === null) return
    const updatedBrowserVaultRecord = isPapelizEyePreviewerVaultId(openBrowserVaultRecord.papelizVaultId)
      ? (heldBrowserVaultPreviewStandIn?.updateStandInBrowserVaultRecord(openBrowserVaultRecord.papelizVaultId, { papelizBrowserVaultBackupReminderShownAt: backupReminderShownAt }) ??
        null)
      : await updatePapelizBrowserVaultRecord(openBrowserVaultRecord.papelizVaultId, {
          papelizBrowserVaultBackupReminderShownAt: backupReminderShownAt,
        }).catch(() => null)
    if (updatedBrowserVaultRecord !== null) setReminderState({ openBrowserVaultRecord: updatedBrowserVaultRecord })
  },

  downloadOpenBrowserVaultBackup: async () => {
    const { openBrowserVaultRecord, isBrowserVaultBackupDownloading } = getReminderState()
    if (openBrowserVaultRecord === null || isBrowserVaultBackupDownloading) return null
    if (isPapelizEyePreviewerVaultId(openBrowserVaultRecord.papelizVaultId)) return (await heldBrowserVaultPreviewStandIn?.downloadStandInBrowserVaultBackup()) ?? null
    setReminderState({ isBrowserVaultBackupDownloading: true })
    try {
      const browserVaultBackupDownloadResult = await downloadPapelizBrowserVaultBackupFromClick(openBrowserVaultRecord)
      await getReminderState().refreshOpenBrowserVaultRecord(openBrowserVaultRecord.papelizVaultId)
      return browserVaultBackupDownloadResult
    } finally {
      setReminderState({ isBrowserVaultBackupDownloading: false })
    }
  },
}))
