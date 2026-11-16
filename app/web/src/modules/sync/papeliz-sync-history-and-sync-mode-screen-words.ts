import type { PapelizSyncActionFailureKind, PapelizSyncOldVersionDeletionReading, PapelizSyncWaitingReason } from './papeliz-sync-engine-contract'
import type { PapelizSyncVaultHistoryDeletionReading, PapelizSyncVaultHistoryVersionReading, PapelizSyncVaultSyncMode } from './papeliz-sync-engine-contract-additions'
import { describePapelizSyncClockTime, describePapelizSyncDay, describePapelizSyncOldVersionCount, formatPapelizSyncByteSize } from './papeliz-sync-screen-words'

// The words of Sync's pack-sync screens: the sync mode and Sync Now, waiting past a hidden limit, a
// vault's version history and its restore, and Free Up Space by date. They move into
// papeliz-sync-screen-words.ts once that file is free to change.

// Sync mode: one switch per synced vault, on by default. Off, the vault syncs only when Sync Now is
// pressed.
export const papelizSyncVaultSyncModeWords = {
  syncModeSwitchTitle: 'Sync Automatically',
  syncModeDetailLines: {
    automatic: 'Soon after each change, and when you leave a note or close Papeliz.',
    'when-pressed': 'Only when you press Sync Now. Changes wait on this device until then.',
  } satisfies Record<PapelizSyncVaultSyncMode, string>,
  syncNowButtonLabel: 'Sync Now',
  syncNowRunningButtonLabel: 'Syncing…',
} as const

export function labelPapelizSyncVaultSyncModeSwitch(papelizVaultDisplayName: string): string {
  return `Sync “${papelizVaultDisplayName}” automatically`
}

export function labelPapelizSyncNowButton(papelizVaultDisplayName: string): string {
  return `Sync “${papelizVaultDisplayName}” now`
}

// Past a hidden limit nothing says a limit was reached: the changes just sync soon. Both hidden-limit
// reasons read the same.
export function isPapelizSyncWaitingSyncingSoon(syncWaitingReason: PapelizSyncWaitingReason | 'waiting-for-sync-now'): boolean {
  return syncWaitingReason === 'pacing-to-allowance' || syncWaitingReason === 'limit-reached'
}

export const papelizSyncSyncingSoonWord = 'Syncing soon'
export const papelizSyncSyncingSoonTitle = 'Syncing soon. Your changes are saved on this device; none are lost.'

// A vault in "only when pressed" mode with changes not sent yet: "3 to sync".
export function describePapelizSyncWaitingForSyncNowWord(syncWaitingFileCount: number): string {
  return `${syncWaitingFileCount.toLocaleString('en-US')} to sync`
}

export function describePapelizSyncWaitingForSyncNowTitle(syncWaitingFileCount: number): string {
  return `${syncWaitingFileCount.toLocaleString('en-US')} ${syncWaitingFileCount === 1 ? 'change waits' : 'changes wait'} on this device until you press Sync Now.`
}

// The action failure words for a hidden limit: never "limit", just when to try again.
export function describePapelizSyncNotJustNowFailure(syncRetryAt: number | null, currentTime: number): string {
  return syncRetryAt === null ? 'Not just now. Try again in a moment.' : `Not just now. Try again at ${describePapelizSyncClockTime(syncRetryAt, currentTime)}.`
}

// Which failure kinds read as "not just now" rather than as their own words.
export function isPapelizSyncNotJustNowFailure(syncActionFailureKind: PapelizSyncActionFailureKind): boolean {
  return syncActionFailureKind === 'limit-reached'
}

// Vault history: a synced vault's kept versions, by day, each restorable.
export const papelizSyncVaultHistoryWords = {
  vaultHistoryIntro: 'Each one is the whole vault as a sync left it. Every sync is kept for an hour, then one an hour for a week, then one a day.',
  vaultHistoryReadingWords: 'Reading this vault’s history…',
  vaultHistoryEmptyLine: 'No history yet. It starts with this vault’s next sync.',
  currentVersionBadge: 'Current',
  restoreButtonLabel: 'Restore',
  restoredButtonLabel: 'Restored',
  restoreConfirmTitle: 'Restore This Vault as It Was Then?',
  restoreConfirmButtonLabel: 'Restore',
  restoreRunningButtonLabel: 'Restoring…',
  freeUpSpaceButtonLabel: 'Free Up Space',
  closeButtonLabel: 'Close',
  restoreUnavailableTitle: 'Restoring needs Sync to be able to change this vault.',
} as const

export function titlePapelizSyncVaultHistoryDialog(syncVaultName: string): string {
  return `Version History of “${syncVaultName}”`
}

// "Today", "Yesterday", "Nov 14", or "Nov 14, 2025" in another year: the day each group of versions
// was saved.
export function describePapelizSyncVaultHistoryDay(syncVaultVersionSavedAt: number, currentTime: number): string {
  const savedDay = new Date(syncVaultVersionSavedAt).toDateString()
  if (savedDay === new Date(currentTime).toDateString()) return 'Today'
  const yesterdayAtThisTime = new Date(currentTime)
  yesterdayAtThisTime.setDate(yesterdayAtThisTime.getDate() - 1)
  if (savedDay === yesterdayAtThisTime.toDateString()) return 'Yesterday'
  return describePapelizSyncDay(syncVaultVersionSavedAt, currentTime)
}

export interface PapelizSyncVaultHistoryDayGroup {
  vaultHistoryDayLabel: string
  vaultHistoryDayVersions: PapelizSyncVaultHistoryVersionReading[]
}

// The versions, newest first, in groups by the day they were saved.
export function groupPapelizSyncVaultHistoryVersionsByDay(vaultHistoryVersions: readonly PapelizSyncVaultHistoryVersionReading[], currentTime: number): PapelizSyncVaultHistoryDayGroup[] {
  const vaultHistoryDayGroups: PapelizSyncVaultHistoryDayGroup[] = []
  for (const vaultHistoryVersion of vaultHistoryVersions) {
    const vaultHistoryDayLabel = describePapelizSyncVaultHistoryDay(vaultHistoryVersion.syncVaultVersionSavedAt, currentTime)
    const lastDayGroup = vaultHistoryDayGroups.at(-1)
    if (lastDayGroup?.vaultHistoryDayLabel === vaultHistoryDayLabel) lastDayGroup.vaultHistoryDayVersions.push(vaultHistoryVersion)
    else vaultHistoryDayGroups.push({ vaultHistoryDayLabel, vaultHistoryDayVersions: [vaultHistoryVersion] })
  }
  return vaultHistoryDayGroups
}

// A version's line under its time: "On Phone · 3 files changed", or "Restored from Nov 12, 9:41 AM".
export function describePapelizSyncVaultHistoryVersionDetail(vaultHistoryVersion: PapelizSyncVaultHistoryVersionReading, currentTime: number): string {
  const vaultVersionDevicePiece = vaultHistoryVersion.syncVaultVersionDeviceName === null ? 'On a device' : `On ${vaultHistoryVersion.syncVaultVersionDeviceName}`
  if (vaultHistoryVersion.syncVaultVersionRestoredFromSavedAt !== null) {
    return `Restored from ${describePapelizSyncClockTime(vaultHistoryVersion.syncVaultVersionRestoredFromSavedAt, currentTime)} · ${vaultVersionDevicePiece}`
  }
  const changedFileCount = vaultHistoryVersion.syncVaultVersionChangedFileCount
  if (changedFileCount === null) return vaultVersionDevicePiece
  return `${vaultVersionDevicePiece} · ${changedFileCount.toLocaleString('en-US')} ${changedFileCount === 1 ? 'file' : 'files'} changed`
}

// When a version was saved, inside a sentence: "today at 3:10 PM", "on Nov 14 at 3:10 PM".
export function describePapelizSyncVaultVersionMoment(syncVaultVersionSavedAt: number, currentTime: number): string {
  const savedClockTime = describePapelizSyncClockTime(syncVaultVersionSavedAt, syncVaultVersionSavedAt)
  return new Date(syncVaultVersionSavedAt).toDateString() === new Date(currentTime).toDateString()
    ? `today at ${savedClockTime}`
    : `on ${describePapelizSyncDay(syncVaultVersionSavedAt, currentTime)} at ${savedClockTime}`
}

// The restore's confirm: what goes back, on every device, and that the vault as it is now is kept.
export function describePapelizSyncVaultRestoreConfirm(syncVaultName: string, syncVaultVersionSavedAt: number, currentTime: number): string[] {
  return [
    `Every file in “${syncVaultName}” goes back to how it was ${describePapelizSyncVaultVersionMoment(syncVaultVersionSavedAt, currentTime)}, on every device. Files added since then move to the trash.`,
    'The vault as it is now is kept in its history, so you can restore it too.',
  ]
}

export function describePapelizSyncVaultRestoreDone(syncVaultName: string, syncVaultVersionSavedAt: number, currentTime: number): string {
  return `Restored “${syncVaultName}” as it was ${describePapelizSyncVaultVersionMoment(syncVaultVersionSavedAt, currentTime)}.`
}

// A note's old versions: the window's words, kept as they were for the per-file versions.
export const papelizSyncNoteOldVersionsWords = {
  noteOldVersionsIntro:
    'Restoring one makes it the newest version on every device. The version it replaces stays in this list. Old versions count toward storage, and deleting them frees it.',
  noteOldVersionsReadingWords: 'Reading old versions…',
  noteOldVersionsEmptyLine: 'This note has no old versions yet.',
  noteVersionOpeningWords: 'Opening this version…',
  newestVersionBadge: 'Newest',
  deletedVersionLine: 'Deleted',
  lookButtonLabel: 'Look',
  restoreButtonLabel: 'Restore',
  restoredButtonLabel: 'Restored',
  deleteButtonLabel: 'Delete',
  deleteRunningButtonLabel: 'Deleting…',
  deleteAllButtonLabel: 'Delete All Old Versions',
  closeButtonLabel: 'Close',
  deleteOneConfirmTitle: 'Delete This Old Version?',
  deleteAllConfirmTitle: 'Delete All Old Versions?',
  deleteConfirmClosingLine: 'The newest version stays, and so does the note on your devices. This can’t be undone.',
} as const

export function titlePapelizSyncNoteOldVersionsDialog(vaultNoteTitle: string): string {
  return `Old Versions of “${vaultNoteTitle}”`
}

// "On Phone · 2 KB", "Deleted · 0 B".
export function describePapelizSyncNoteVersionDetail(syncNoteVersionDeviceName: string | null, isSyncNoteDeletedInVersion: boolean, syncNoteVersionStoredByteLength: number): string {
  const noteVersionPlace = isSyncNoteDeletedInVersion ? papelizSyncNoteOldVersionsWords.deletedVersionLine : syncNoteVersionDeviceName === null ? 'On a device' : `On ${syncNoteVersionDeviceName}`
  return `${noteVersionPlace} · ${formatPapelizSyncByteSize(syncNoteVersionStoredByteLength)}`
}

export function describePapelizSyncNoteOldVersionDeleteConfirm(
  noteOldVersionDeleteKind: 'one-version' | 'every-old-version',
  deletedVersionSavedAt: number | null,
  oldNoteVersionCount: number,
  vaultNoteTitle: string,
  currentTime: number,
): string {
  const deletedOldVersions =
    noteOldVersionDeleteKind === 'one-version' && deletedVersionSavedAt !== null
      ? `The version from ${describePapelizSyncClockTime(deletedVersionSavedAt, currentTime)} is deleted`
      : oldNoteVersionCount === 1
        ? 'Its one old version is deleted'
        : `All ${describePapelizSyncOldVersionCount(oldNoteVersionCount)} of “${vaultNoteTitle}” are deleted`
  return `${deletedOldVersions} from Sync on every device. ${papelizSyncNoteOldVersionsWords.deleteConfirmClosingLine}`
}

// What deleting a note's old versions did.
export function describePapelizSyncNoteOldVersionDeletion(oldVersionDeletion: PapelizSyncOldVersionDeletionReading): string {
  if (oldVersionDeletion.syncOldVersionCount === 0) return 'There were no old versions to delete.'
  const deletedOldVersions = `Deleted ${describePapelizSyncOldVersionCount(oldVersionDeletion.syncOldVersionCount)}`
  if (oldVersionDeletion.syncFreedStoredByteLength === 0) return `${deletedOldVersions}. Other versions still hold the same contents, so no storage was freed.`
  return `${deletedOldVersions}, freeing ${formatPapelizSyncByteSize(oldVersionDeletion.syncFreedStoredByteLength)}. Storage used goes down once Sync has cleared them.`
}

// Free Up Space: a vault's history saved before a date. Each choice names its date.
export type PapelizSyncVaultHistoryAgeChoice = '30-days' | '90-days' | 'a-year' | 'all'

export const papelizSyncVaultHistoryAgeChoices: ReadonlyArray<{
  vaultHistoryAgeChoice: PapelizSyncVaultHistoryAgeChoice
  vaultHistoryAgeChoiceLabel: string
  // How long ago the cut-off is; null deletes every old version.
  vaultHistoryAgeDayCount: number | null
}> = [
  { vaultHistoryAgeChoice: '30-days', vaultHistoryAgeChoiceLabel: 'Over 30 Days', vaultHistoryAgeDayCount: 30 },
  { vaultHistoryAgeChoice: '90-days', vaultHistoryAgeChoiceLabel: 'Over 90 Days', vaultHistoryAgeDayCount: 90 },
  { vaultHistoryAgeChoice: 'a-year', vaultHistoryAgeChoiceLabel: 'Over a Year', vaultHistoryAgeDayCount: 365 },
  { vaultHistoryAgeChoice: 'all', vaultHistoryAgeChoiceLabel: 'All', vaultHistoryAgeDayCount: null },
]

// The cut-off for a choice: the start of the day that many days ago, so a choice made twice in one day
// deletes the same versions. Null for All.
export function readPapelizSyncVaultHistoryDeletedBeforeTime(vaultHistoryAgeDayCount: number | null, currentTime: number): number | null {
  if (vaultHistoryAgeDayCount === null) return null
  const cutOffDay = new Date(currentTime)
  cutOffDay.setHours(0, 0, 0, 0)
  cutOffDay.setDate(cutOffDay.getDate() - vaultHistoryAgeDayCount)
  return cutOffDay.getTime()
}

export const papelizSyncVaultHistoryFreeUpSpaceWords = {
  freeUpSpaceTitle: 'Free Up Space',
  freeUpSpaceIntro: 'Delete a vault’s old versions from Sync, on every device. The vault as it is now stays, and so do the files on your devices.',
  vaultFieldLabel: 'Vault',
  ageChoiceGroupTitle: 'Old Versions to Delete',
  ageChoiceGroupLabel: 'Old versions to delete',
  readingWords: 'Reading what this frees…',
  cannotBeUndoneLine: 'This can’t be undone.',
  confirmButtonLabel: 'Delete Old Versions',
  runningButtonLabel: 'Deleting…',
} as const

// What Free Up Space would do for one vault, before it's confirmed.
export function describePapelizSyncVaultHistorySpace(
  vaultHistorySpace: PapelizSyncVaultHistoryDeletionReading,
  syncVaultName: string,
  syncVaultHistoryDeletedBeforeTime: number | null,
  currentTime: number,
): string {
  const savedBeforePiece = syncVaultHistoryDeletedBeforeTime === null ? '' : ` saved before ${describePapelizSyncDay(syncVaultHistoryDeletedBeforeTime, currentTime)}`
  if (vaultHistorySpace.syncDeletedVaultVersionCount === 0) return `“${syncVaultName}” has no old versions${savedBeforePiece} to delete.`
  const deletedOldVersions = `${syncVaultHistoryDeletedBeforeTime === null ? 'all ' : ''}${describePapelizSyncOldVersionCount(vaultHistorySpace.syncDeletedVaultVersionCount)} of “${syncVaultName}”${savedBeforePiece}`
  if (vaultHistorySpace.syncFreedStoredByteLength === 0) return `Deletes ${deletedOldVersions}. Newer versions still hold the same contents, so this frees no storage.`
  return `Deletes ${deletedOldVersions} and frees ${formatPapelizSyncByteSize(vaultHistorySpace.syncFreedStoredByteLength)}.`
}

// What Free Up Space did.
export function describePapelizSyncVaultHistoryDeletion(vaultHistoryDeletion: PapelizSyncVaultHistoryDeletionReading): string {
  if (vaultHistoryDeletion.syncDeletedVaultVersionCount === 0) return 'There were no old versions to delete.'
  const deletedOldVersions = `Deleted ${describePapelizSyncOldVersionCount(vaultHistoryDeletion.syncDeletedVaultVersionCount)}`
  if (vaultHistoryDeletion.syncFreedStoredByteLength === 0) return `${deletedOldVersions}. Newer versions still hold the same contents, so no storage was freed.`
  return `${deletedOldVersions}, freeing ${formatPapelizSyncByteSize(vaultHistoryDeletion.syncFreedStoredByteLength)}. Storage used goes down once Sync has cleared them.`
}
