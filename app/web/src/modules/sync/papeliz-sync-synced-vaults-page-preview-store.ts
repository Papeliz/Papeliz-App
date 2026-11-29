import { create } from 'zustand'
import type { PapelizSyncAccountReading, PapelizSyncAccountVaultReading, PapelizSyncActionOutcome } from './papeliz-sync-engine-contract'
import type { PapelizSyncStartScreenDownload } from './papeliz-sync-start-screen-download-store'

// What the start screen's Synced Vaults page shows, from Fetch's press, the engine's load and its snapshot.
export type PapelizSyncSyncedVaultsPageStep =
  | 'waiting-for-fetch'
  | 'loading-engine'
  | 'engine-not-loaded'
  | 'signed-out'
  | 'device-removed'
  | 'waiting-for-sign-in'
  | 'reading-account'
  | 'no-subscription'
  | 'subscription-held'
  // Signed in to an account that was closed (a ban): why, and Sign Out. Nothing downloads.
  | 'account-banned'
  | 'synced-vault-list'

// What the Synced Vaults page shows while its previewer (development builds only,
// papeliz-sync-synced-vaults-page-previewer-menu-items.ts) holds one of its states: the step, and the
// made-up account and vaults it needs. Nothing else sets it, so outside development builds it stays
// null and the page is always live.
export interface PapelizSyncSyncedVaultsPagePreview {
  // Each pick starts the page over.
  syncedVaultsPagePreviewNumber: number
  syncedVaultsPagePreviewChoiceKey: string
  previewSyncedVaultsPageStep: PapelizSyncSyncedVaultsPageStep
  previewSyncAccount: PapelizSyncAccountReading | null
  // The vault list's read; null while it reads.
  previewAccountVaultsOutcome: PapelizSyncActionOutcome<PapelizSyncAccountVaultReading[]> | null
  // The vault picked in the list at first (an End-to-end one, so its passphrase shows); null for the
  // page's own pick.
  previewChosenPapelizSyncVaultId: string | null
  // What the preview changed in Sync's flow (a blocked tab, a sign-in that didn't finish), put back when it ends.
  putBackAfterSyncedVaultsPagePreview?: () => void
  // The page's action (Unlock, Pick Folder or Download, a closed account's Sign Out) held part of the way: running, or
  // the words it ended with; left out for none.
  previewSyncedVaultsPageActionLook?: { isSyncedVaultsPageActionRunning: boolean; syncedVaultsPageActionWords: string | null }
  // Downloads from the start screen as the rows show them; left out for this device's own.
  previewSyncStartScreenDownloads?: readonly PapelizSyncStartScreenDownload[]
  // Synced vaults downloaded here as copies, each with its vault on this device.
  previewSyncVaultCopiesHere?: Readonly<Record<string, string>>
  // Synced vaults here whose vault isn't in Recent Vaults, so they don't open from the page.
  previewSyncVaultIdsNotInRecentVaults?: readonly string[]
  // Folder storage off, so the page keeps a download in the browser and says so.
  isPreviewFolderStorageOff?: boolean
  // Unlock pressed with no passphrase typed, so the field says so.
  isPreviewSyncVaultPassphraseMissingShown?: boolean
}

interface PapelizSyncSyncedVaultsPagePreviewState {
  heldSyncedVaultsPagePreview: PapelizSyncSyncedVaultsPagePreview | null
}

export const usePapelizSyncSyncedVaultsPagePreviewStore = create<PapelizSyncSyncedVaultsPagePreviewState>()(() => ({
  heldSyncedVaultsPagePreview: null,
}))

export function returnPapelizSyncSyncedVaultsPageToLive(): void {
  usePapelizSyncSyncedVaultsPagePreviewStore.getState().heldSyncedVaultsPagePreview?.putBackAfterSyncedVaultsPagePreview?.()
  usePapelizSyncSyncedVaultsPagePreviewStore.setState({ heldSyncedVaultsPagePreview: null })
}
