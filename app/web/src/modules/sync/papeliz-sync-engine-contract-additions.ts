// What Sync's screens need from the engine for pack sync, beyond papeliz-sync-engine-contract.ts: the
// sync mode and Sync now, a synced vault's history (its kept versions, and restoring the vault as it was
// then), a note's old versions by the version of the vault they were saved in, and Free Up Space by
// date. These move into papeliz-sync-engine-contract.ts, which the engine implements, and this file goes.
//
// Like the contract, this file imports nothing. Times are milliseconds since 1970, sizes are bytes.

// When a synced vault sends its changes, chosen per vault on each device.
// - `automatic` (the default): 10 seconds after changes stop and at most once a minute while they go
//   on, never more often than the plan refills, and at once on leaving a note or closing.
// - `when-pressed`: only when Sync Now is pressed; changes wait on this device until then. Other
//   devices' changes still arrive.
export type PapelizSyncVaultSyncMode = 'automatic' | 'when-pressed'
export const papelizSyncVaultSyncModes: readonly PapelizSyncVaultSyncMode[] = ['automatic', 'when-pressed']

// Added to each local vault's reading (PapelizSyncLocalVaultReading).
export interface PapelizSyncLocalVaultReadingAdditions {
  syncVaultSyncMode: PapelizSyncVaultSyncMode
}

// Added to the contract's PapelizSyncWaitingReason: a vault in `when-pressed` mode with changes not yet
// sent. The two hidden-limit reasons stay as they are (`pacing-to-allowance`, `limit-reached`); the
// screens show both only as syncing soon, never as a limit.
export type PapelizSyncWaitingReasonAddition = 'waiting-for-sync-now'

// One kept version of a synced vault: the whole vault as one sync left it. Every sync is kept for an
// hour, then one an hour for 7 days, then one a day, within the plan's history.
export interface PapelizSyncVaultHistoryVersionReading {
  papelizSyncVaultVersionId: string
  syncVaultVersionSavedAt: number
  // "Phone"; null when the device that synced it has no name.
  syncVaultVersionDeviceName: string | null
  // How many files that sync changed, added or deleted; null when the engine can't tell without
  // reading the version.
  syncVaultVersionChangedFileCount: number | null
  // Set when this version is a restore: when the version it put back was saved.
  syncVaultVersionRestoredFromSavedAt: number | null
}

// What deleting a vault's history removed, or would remove: how many kept versions, and the storage
// it frees. Contents a kept version still holds stay, so they free nothing.
export interface PapelizSyncVaultHistoryDeletionReading {
  syncDeletedVaultVersionCount: number
  syncFreedStoredByteLength: number
}

// One old version of a note: the note as it was in one kept version of its vault. Listed newest first,
// one for each version in which the note changed.
export interface PapelizSyncNoteVersionReading {
  papelizSyncVaultVersionId: string
  syncNoteVersionSavedAt: number
  // "Phone"; null when that device has no name.
  syncNoteVersionDeviceName: string | null
  syncNoteVersionStoredByteLength: number
  isSyncNoteDeletedInVersion: boolean
}

// A copy of the failed outcome's shape from the contract, so this file needs nothing else.
type PapelizSyncActionOutcomeForAdditions<SyncActionDoneValue = null> =
  | { syncActionOutcome: 'done'; syncActionDoneValue: SyncActionDoneValue }
  | { syncActionOutcome: 'failed'; syncActionFailureKind: string; syncActionFailureMessage: string; syncRetryAt: number | null }

// The engine's added calls, as the screens use them.
export interface PapelizSyncEngineContractAdditions {
  // The mode is part of each local vault's reading (`syncVaultSyncMode`), and kept on this device.
  setSyncVaultSyncMode(papelizVaultId: string, syncVaultSyncMode: PapelizSyncVaultSyncMode): Promise<PapelizSyncActionOutcomeForAdditions>
  // Sends this vault's waiting changes now and fetches what other devices synced, in either mode. Past a
  // hidden limit it doesn't fail: the vault's status reads `waiting` (`syncing-soon`) and the sync goes
  // as soon as it may. Resolves once the sync is sent or queued.
  syncVaultNow(papelizVaultId: string): Promise<PapelizSyncActionOutcomeForAdditions>

  // A synced vault's kept versions, newest first. Any vault on the account, open here or not.
  listSyncVaultHistoryVersions(papelizSyncVaultId: string): Promise<PapelizSyncActionOutcomeForAdditions<PapelizSyncVaultHistoryVersionReading[]>>
  // Puts every file back as it was in that version, in one sync, on every device. Changes waiting on
  // this device sync first, so the vault as it was just before is kept whole as a version of its own
  // and can be restored too. A locked End-to-end vault fails with `locked`.
  restoreSyncVaultHistoryVersion(papelizSyncVaultId: string, papelizSyncVaultVersionId: string): Promise<PapelizSyncActionOutcomeForAdditions>

  // A note's old versions, newest (its current one) first, and one version's text, restore and deletes.
  // These replace listSyncFileVersions and the calls after it, which name a version by a number.
  listSyncNoteVersions(papelizVaultId: string, vaultNoteRelativePath: string): Promise<PapelizSyncActionOutcomeForAdditions<PapelizSyncNoteVersionReading[]>>
  readSyncNoteVersionBytes(papelizVaultId: string, vaultNoteRelativePath: string, papelizSyncVaultVersionId: string): Promise<PapelizSyncActionOutcomeForAdditions<Uint8Array>>
  // Writes that version back as the newest, on every device, in one sync.
  restoreSyncNoteVersion(papelizVaultId: string, vaultNoteRelativePath: string, papelizSyncVaultVersionId: string): Promise<PapelizSyncActionOutcomeForAdditions>
  // One old version, or all of them; the newest always stays (`not-found` for it). The reading uses the
  // contract's PapelizSyncOldVersionDeletionReading: `syncOldVersionCount` and `syncFreedStoredByteLength`.
  deleteSyncNoteOldVersion(
    papelizVaultId: string,
    vaultNoteRelativePath: string,
    papelizSyncVaultVersionId: string,
  ): Promise<PapelizSyncActionOutcomeForAdditions<{ syncOldVersionCount: number; syncFreedStoredByteLength: number }>>
  deleteSyncNoteOldVersions(papelizVaultId: string, vaultNoteRelativePath: string): Promise<PapelizSyncActionOutcomeForAdditions<{ syncOldVersionCount: number; syncFreedStoredByteLength: number }>>

  // Free Up Space, for any synced vault on the account, open here or not, locked or not: every kept
  // version saved before this time, or every one but the newest when null. The reading deletes nothing.
  // Storage used goes down once Sync has cleared what no kept version still holds.
  readSyncVaultHistorySpace(papelizSyncVaultId: string, syncVaultHistoryDeletedBeforeTime: number | null): Promise<PapelizSyncActionOutcomeForAdditions<PapelizSyncVaultHistoryDeletionReading>>
  deleteSyncVaultHistory(papelizSyncVaultId: string, syncVaultHistoryDeletedBeforeTime: number | null): Promise<PapelizSyncActionOutcomeForAdditions<PapelizSyncVaultHistoryDeletionReading>>
}
