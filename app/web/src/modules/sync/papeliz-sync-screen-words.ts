import type {
  PapelizSyncActionFailureKind,
  PapelizSyncActionOutcome,
  PapelizSyncBillingPeriod,
  PapelizSyncOldVersionDeletionReading,
  PapelizSyncPlanName,
  PapelizSyncSignInMethod,
  PapelizSyncStatusReading,
  PapelizSyncStoragePlace,
  PapelizSyncVaultEncryptionKind,
  PapelizSyncVisiblePlanLimits,
  PapelizSyncWaitingReason,
} from './papeliz-sync-engine-contract'
import { papelizSyncUnlimitedConnectedDeviceLimit } from './papeliz-sync-engine-contract'

// The words Papeliz Sync's screens use, kept apart from the screens so tests can read them.

export const papelizSyncPlanDisplayNames: Record<PapelizSyncPlanName, string> = {
  free: 'Free',
  standard: 'Standard',
  plus: 'Plus',
  pro: 'Pro',
}

// A synced vault's kind, as each screen names it and says, in one line, who can read its notes.
export const papelizSyncVaultEncryptionKindDisplayNames: Record<PapelizSyncVaultEncryptionKind, string> = {
  standard: 'Standard',
  'end-to-end': 'End-to-end',
}

export const papelizSyncVaultEncryptionKindReaderLines: Record<PapelizSyncVaultEncryptionKind, string> = {
  standard: 'You, on your devices. Papeliz keeps the key, so it could read them too. No passphrase.',
  'end-to-end': 'Only you. A passphrase you choose locks them, and Papeliz never sees it.',
}

// Set-up says it before Sync is turned on: names aren't encrypted, for either kind.
export const papelizSyncVaultNameReadableLine = 'The vault’s name isn’t encrypted, so Papeliz can see it.'

// An End-to-end vault's passphrase can't be recovered: forgetting it means Remove from Sync.
export const papelizSyncVaultPassphraseNotRecoverableLine =
  'Papeliz can’t recover it. If you forget it, the vault can only be removed from Sync and synced again from a device that still has the notes.'

// Change passphrase, for any End-to-end vault: the vault's key stays the same, only its wrap changes.
// Without the key on this device, the current passphrase opens it first.
export const papelizSyncVaultPassphraseChangeIntro = 'Devices that already have this vault keep working, and a new device asks the new passphrase. Nothing uploads again.'
export const papelizSyncVaultPassphraseChangeCurrentAskedLine = 'This device doesn’t hold this vault’s key, so its current passphrase opens it first.'

// Another device changed the passphrase after this one read the vault: the next try reads it again,
// so a current passphrase typed here has to be the one that device set.
export function describePapelizSyncVaultPassphraseChangedElsewhere(isCurrentSyncVaultPassphraseAsked: boolean): string {
  return isCurrentSyncVaultPassphraseAsked
    ? 'Another device changed this vault’s passphrase just now. Enter the passphrase it set as the current one, then try again.'
    : 'Another device changed this vault’s passphrase just now. Try again to set yours.'
}

export const papelizSyncSignInMethodDisplayNames: Record<PapelizSyncSignInMethod, string> = {
  'email-code': 'Signed in with an email code',
  google: 'Signed in with Google',
  apple: 'Signed in with Apple',
}

export interface PapelizSyncStoragePlaceDescription {
  papelizSyncStoragePlace: PapelizSyncStoragePlace
  storagePlaceDisplayName: string
  // Only the EU is a guarantee (its jurisdiction); the others are where the data is made and stays.
  isStoragePlaceGuaranteed: boolean
}

export const papelizSyncStoragePlaceDescriptions: readonly PapelizSyncStoragePlaceDescription[] = [
  { papelizSyncStoragePlace: 'enam', storagePlaceDisplayName: 'Eastern North America', isStoragePlaceGuaranteed: false },
  { papelizSyncStoragePlace: 'wnam', storagePlaceDisplayName: 'Western North America', isStoragePlaceGuaranteed: false },
  { papelizSyncStoragePlace: 'eu', storagePlaceDisplayName: 'Europe', isStoragePlaceGuaranteed: true },
  { papelizSyncStoragePlace: 'apac', storagePlaceDisplayName: 'Asia-Pacific', isStoragePlaceGuaranteed: false },
  { papelizSyncStoragePlace: 'oc', storagePlaceDisplayName: 'Oceania', isStoragePlaceGuaranteed: false },
]

export function describePapelizSyncStoragePlace(papelizSyncStoragePlace: PapelizSyncStoragePlace): PapelizSyncStoragePlaceDescription {
  return (
    papelizSyncStoragePlaceDescriptions.find((storagePlaceDescription) => storagePlaceDescription.papelizSyncStoragePlace === papelizSyncStoragePlace) ?? {
      papelizSyncStoragePlace,
      storagePlaceDisplayName: papelizSyncStoragePlace,
      isStoragePlaceGuaranteed: false,
    }
  )
}

// "Stored in Asia-Pacific"; Europe says what it promises.
export function describePapelizSyncStoragePlaceLine(papelizSyncStoragePlace: PapelizSyncStoragePlace): string {
  const storagePlaceDescription = describePapelizSyncStoragePlace(papelizSyncStoragePlace)
  return storagePlaceDescription.isStoragePlaceGuaranteed
    ? `Stored in ${storagePlaceDescription.storagePlaceDisplayName}, guaranteed to stay in the European Union`
    : `Stored in ${storagePlaceDescription.storagePlaceDisplayName}`
}

// The place nearest to the browser's time zone, worked out on the device with no request. The
// standard-time offset (minutes east of UTC, as in winter) splits the Americas and Asia. Null when
// the zone says nothing about where the device is (UTC, say): then no place is ticked.
export function pickNearestPapelizSyncStoragePlace(ianaTimeZoneName: string, standardUtcOffsetMinutesEast: number): PapelizSyncStoragePlace | null {
  const timeZoneArea = ianaTimeZoneName.split('/')[0]
  if (timeZoneArea === 'Europe' || timeZoneArea === 'Africa' || timeZoneArea === 'Atlantic') return 'eu'
  if (timeZoneArea === 'America' || timeZoneArea === 'US' || timeZoneArea === 'Canada') return standardUtcOffsetMinutesEast <= -7 * 60 ? 'wnam' : 'enam'
  if (timeZoneArea === 'Asia') return standardUtcOffsetMinutesEast >= 5 * 60 ? 'apac' : 'eu'
  if (timeZoneArea === 'Indian') return 'apac'
  if (timeZoneArea === 'Australia' || timeZoneArea === 'Antarctica') return 'oc'
  if (timeZoneArea === 'Pacific') return standardUtcOffsetMinutesEast < 0 ? 'wnam' : 'oc'
  return null
}

// The browser's own time zone, read with no request.
export function pickNearestPapelizSyncStoragePlaceForThisDevice(): PapelizSyncStoragePlace | null {
  const ianaTimeZoneName = Intl.DateTimeFormat().resolvedOptions().timeZone ?? ''
  const thisYear = new Date().getFullYear()
  // getTimezoneOffset counts minutes west of UTC; standard time has the larger of the two.
  const standardUtcOffsetMinutesWest = Math.max(new Date(thisYear, 0, 1).getTimezoneOffset(), new Date(thisYear, 6, 1).getTimezoneOffset())
  return pickNearestPapelizSyncStoragePlace(ianaTimeZoneName, -standardUtcOffsetMinutesWest)
}

// Sizes in decimal units, as the plans count them: "10 GB", "24.3 GB", "512 KB".
export function formatPapelizSyncByteSize(syncByteLength: number): string {
  const byteSizeUnits = ['B', 'KB', 'MB', 'GB', 'TB'] as const
  let byteSizeValue = Math.max(0, syncByteLength)
  let byteSizeUnitIndex = 0
  while (byteSizeValue >= 1000 && byteSizeUnitIndex < byteSizeUnits.length - 1) {
    byteSizeValue /= 1000
    byteSizeUnitIndex += 1
  }
  const roundedByteSizeValue = byteSizeUnitIndex === 0 || byteSizeValue >= 100 ? Math.round(byteSizeValue) : Math.round(byteSizeValue * 10) / 10
  return `${roundedByteSizeValue.toLocaleString('en-US')} ${byteSizeUnits[byteSizeUnitIndex]}`
}

// "1 file", "1,482 files": one wording for every file count Sync shows.
export function describePapelizSyncFileCount(syncFileCount: number): string {
  return `${syncFileCount.toLocaleString('en-US')} ${syncFileCount === 1 ? 'file' : 'files'}`
}

// Free Up Space: which old versions to delete, by how long ago each was saved. The newest version of every
// file always stays.
export type PapelizSyncOldVersionAgeChoice = '30-days' | '90-days' | 'a-year' | 'all'

export const papelizSyncOldVersionAgeChoices: ReadonlyArray<{
  oldVersionAgeChoice: PapelizSyncOldVersionAgeChoice
  oldVersionAgeChoiceLabel: string
  syncOldVersionsOlderThanDayCount: number | null
}> = [
  { oldVersionAgeChoice: '30-days', oldVersionAgeChoiceLabel: 'Over 30 Days', syncOldVersionsOlderThanDayCount: 30 },
  { oldVersionAgeChoice: '90-days', oldVersionAgeChoiceLabel: 'Over 90 Days', syncOldVersionsOlderThanDayCount: 90 },
  { oldVersionAgeChoice: 'a-year', oldVersionAgeChoiceLabel: 'Over a Year', syncOldVersionsOlderThanDayCount: 365 },
  { oldVersionAgeChoice: 'all', oldVersionAgeChoiceLabel: 'All', syncOldVersionsOlderThanDayCount: null },
]

// "1 old version", "260 old versions".
export function describePapelizSyncOldVersionCount(syncOldVersionCount: number): string {
  return `${syncOldVersionCount.toLocaleString('en-US')} old ${syncOldVersionCount === 1 ? 'version' : 'versions'}`
}

function describePapelizSyncOldVersionAge(syncOldVersionsOlderThanDayCount: number | null): string {
  if (syncOldVersionsOlderThanDayCount === null) return ''
  return syncOldVersionsOlderThanDayCount === 365 ? ' saved more than a year ago' : ` saved more than ${syncOldVersionsOlderThanDayCount} days ago`
}

// What Free Up Space would do, before it is confirmed. Contents a kept file or version still holds stay,
// so deleting such a version frees nothing.
export function describePapelizSyncOldVersionSpace(oldVersionSpace: PapelizSyncOldVersionDeletionReading, syncOldVersionsOlderThanDayCount: number | null): string {
  const oldVersionAge = describePapelizSyncOldVersionAge(syncOldVersionsOlderThanDayCount)
  if (oldVersionSpace.syncOldVersionCount === 0) return `There are no old versions${oldVersionAge} to delete.`
  const deletedOldVersions = `${syncOldVersionsOlderThanDayCount === null ? 'all ' : ''}${describePapelizSyncOldVersionCount(oldVersionSpace.syncOldVersionCount)}${oldVersionAge}`
  if (oldVersionSpace.syncFreedStoredByteLength === 0) return `Deletes ${deletedOldVersions}. Other files still hold the same contents, so this frees no storage.`
  return `Deletes ${deletedOldVersions} and frees ${formatPapelizSyncByteSize(oldVersionSpace.syncFreedStoredByteLength)}.`
}

// What a delete of old versions did.
export function describePapelizSyncOldVersionDeletion(oldVersionDeletion: PapelizSyncOldVersionDeletionReading): string {
  if (oldVersionDeletion.syncOldVersionCount === 0) return 'There were no old versions to delete.'
  const deletedOldVersions = describePapelizSyncOldVersionCount(oldVersionDeletion.syncOldVersionCount)
  if (oldVersionDeletion.syncFreedStoredByteLength === 0) return `Deleted ${deletedOldVersions}. Other files still hold the same contents, so no storage was freed.`
  return `Freed ${formatPapelizSyncByteSize(oldVersionDeletion.syncFreedStoredByteLength)}: ${deletedOldVersions} deleted.`
}

// A plan card's one line: its synced vaults ("5 Vaults", "1 Vault") and Version History, which every
// plan has. Storage and the rest are in the plan's tooltip.
export function describePapelizSyncPlanCardLine(syncVisiblePlanLimits: PapelizSyncVisiblePlanLimits): string {
  const { syncedVaultLimit } = syncVisiblePlanLimits
  return `${syncedVaultLimit.toLocaleString('en-US')} ${syncedVaultLimit === 1 ? 'Vault' : 'Vaults'} · Version History`
}

// "7 days", "2 weeks", "1 month", "12 months", as the help guide words a plan's version history.
function describePapelizSyncPlanHistoryLength(syncHistoryMonthCount: number, syncHistoryDayCount: number): string {
  if (syncHistoryMonthCount > 0) return `${syncHistoryMonthCount} ${syncHistoryMonthCount === 1 ? 'month' : 'months'}`
  if (syncHistoryDayCount > 7 && syncHistoryDayCount % 7 === 0) return `${syncHistoryDayCount / 7} weeks`
  return `${syncHistoryDayCount} ${syncHistoryDayCount === 1 ? 'day' : 'days'}`
}

// A plan's tooltip, one point each: storage, synced vaults, devices, the largest file, and how long notes
// and attachments keep their old versions, all from the plan's own limits.
export function describePapelizSyncPlanDetailLines(syncVisiblePlanLimits: PapelizSyncVisiblePlanLimits): string[] {
  const { syncStorageByteLimit, syncedVaultLimit, syncConnectedDeviceLimit, syncLargestFileByteLimit } = syncVisiblePlanLimits
  return [
    `${formatPapelizSyncByteSize(syncStorageByteLimit)} of storage.`,
    `${syncedVaultLimit.toLocaleString('en-US')} synced ${syncedVaultLimit === 1 ? 'vault' : 'vaults'}.`,
    syncConnectedDeviceLimit === papelizSyncUnlimitedConnectedDeviceLimit
      ? 'Unlimited devices.'
      : `Up to ${syncConnectedDeviceLimit.toLocaleString('en-US')} ${syncConnectedDeviceLimit === 1 ? 'device' : 'devices'}.`,
    `Files up to ${formatPapelizSyncByteSize(syncLargestFileByteLimit)} each.`,
    `Notes keep ${describePapelizSyncPlanHistoryLength(syncVisiblePlanLimits.syncNoteHistoryMonthCount, syncVisiblePlanLimits.syncNoteHistoryDayCount)} of version history.`,
    `Attachments keep ${describePapelizSyncPlanHistoryLength(0, syncVisiblePlanLimits.syncAttachmentHistoryDayCount)} of version history.`,
  ]
}

// The engine's formatted price for a month, shown as it is: "$5 a month", "$4 a month, billed yearly".
export function describePapelizSyncPlanPrice(syncDisplayPricePerMonth: string, syncBillingPeriod: PapelizSyncBillingPeriod): string {
  return syncBillingPeriod === 'monthly' ? `${syncDisplayPricePerMonth} a month` : `${syncDisplayPricePerMonth} a month, billed yearly`
}

const papelizSyncDayFormat = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' })
const papelizSyncDayWithYearFormat = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
const papelizSyncClockFormat = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' })

// "Nov 30", or "Nov 30, 2027" in another year.
export function describePapelizSyncDay(syncTime: number, currentTime: number): string {
  return new Date(syncTime).getFullYear() === new Date(currentTime).getFullYear() ? papelizSyncDayFormat.format(syncTime) : papelizSyncDayWithYearFormat.format(syncTime)
}

// "3:10 PM" today, otherwise "Nov 30, 3:10 PM".
export function describePapelizSyncClockTime(syncTime: number, currentTime: number): string {
  const syncClockTime = papelizSyncClockFormat.format(syncTime)
  return new Date(syncTime).toDateString() === new Date(currentTime).toDateString() ? syncClockTime : `${describePapelizSyncDay(syncTime, currentTime)}, ${syncClockTime}`
}

// "just now", "5 minutes ago", "3 hours ago", "Yesterday", "Oct 29".
export function describePapelizSyncTimeAgo(syncTime: number, currentTime: number): string {
  const elapsedMilliseconds = Math.max(0, currentTime - syncTime)
  if (elapsedMilliseconds < 60_000) return 'just now'
  const elapsedMinutes = Math.floor(elapsedMilliseconds / 60_000)
  if (elapsedMinutes < 60) return elapsedMinutes === 1 ? '1 minute ago' : `${elapsedMinutes} minutes ago`
  const elapsedHours = Math.floor(elapsedMinutes / 60)
  if (elapsedHours < 24 && new Date(syncTime).toDateString() === new Date(currentTime).toDateString()) return elapsedHours === 1 ? '1 hour ago' : `${elapsedHours} hours ago`
  const yesterdayAtThisTime = new Date(currentTime)
  yesterdayAtThisTime.setDate(yesterdayAtThisTime.getDate() - 1)
  if (new Date(syncTime).toDateString() === yesterdayAtThisTime.toDateString()) return 'Yesterday'
  return describePapelizSyncDay(syncTime, currentTime)
}

function countWithNoun(itemCount: number, singularNoun: string, pluralNoun: string): string {
  return `${itemCount.toLocaleString('en-US')} ${itemCount === 1 ? singularNoun : pluralNoun}`
}

// What the status bar shows for the open vault: an icon, one word (icon only below 640 px) and a
// longer title. The attention states are underlined, like the save state's Settle.
export type PapelizSyncStatusIconKind = 'synced' | 'syncing' | 'offline' | 'waiting' | 'attention' | 'files-missing' | 'paused' | 'locked'

export interface PapelizSyncStatusBarDescription {
  syncStatusIconKind: PapelizSyncStatusIconKind
  syncStatusWord: string
  syncStatusTitle: string
  isSyncStatusAttention: boolean
}

// The missing-files dialog (papeliz-sync-missing-files-dialog.tsx): the files are still on Sync, Download
// them again puts them back here, and They were deleted removes them everywhere, after a second step.
export const papelizSyncMissingFilesDialogWords = {
  downloadAgainButtonLabel: 'Download Them Again',
  downloadAgainChoiceText: 'puts them back on this device, from Sync.',
  deletedButtonLabel: 'They Were Deleted',
  deletedChoiceText: 'removes them from Sync and from your other devices, which move them to their trash.',
  notNowButtonLabel: 'Not Now',
  deleteConfirmIntro: 'They’ll be removed from Sync, and your other devices will move them to their trash.',
  deleteConfirmButtonLabel: 'Delete from Sync',
  deleteConfirmBackButtonLabel: 'Back',
  noticeButtonLabel: 'Choose',
} as const

export function titlePapelizSyncMissingFilesDialog(syncMissingFileCount: number): string {
  return `${countWithNoun(syncMissingFileCount, 'Synced File Is', 'Synced Files Are')} Missing Here`
}

export function introducePapelizSyncMissingFilesDialog(syncMissingFileCount: number, papelizVaultDisplayName: string): string {
  return `${syncMissingFileCount === 1 ? 'It was' : 'They were'} gone from “${papelizVaultDisplayName}” when it opened on this device. ${syncMissingFileCount === 1 ? 'It’s' : 'They’re'} still on Sync, and nothing has been deleted.`
}

// Settings › Sync's notice for the open vault, with Choose opening the dialog.
export function describePapelizSyncMissingFilesNotice(syncMissingFileCount: number, papelizVaultDisplayName: string): string {
  return `${countWithNoun(syncMissingFileCount, 'synced file is', 'synced files are')} missing from “${papelizVaultDisplayName}” on this device. ${syncMissingFileCount === 1 ? 'It’s' : 'They’re'} still on Sync, and nothing is deleted until you choose.`
}

export function titlePapelizSyncMissingFilesDeleteConfirm(syncMissingFileCount: number): string {
  return `Delete ${countWithNoun(syncMissingFileCount, 'File', 'Files')} from Sync?`
}

function describeSyncWaitingReason(syncWaitingReason: PapelizSyncWaitingReason, syncResumesAt: number | null, currentTime: number): string {
  if (syncWaitingReason === 'pacing-to-allowance') return 'Sync is pacing itself to your plan’s allowance, so changes go up a little later.'
  if (syncWaitingReason === 'limit-reached')
    return syncResumesAt === null ? 'Your plan’s limit for now is reached.' : `Your plan’s limit for now is reached. Sync resumes at ${describePapelizSyncClockTime(syncResumesAt, currentTime)}.`
  if (syncWaitingReason === 'over-storage') return 'Your Sync storage is full, so uploads are paused. Downloads go on.'
  if (syncWaitingReason === 'vault-file-list-full') return 'This vault’s file list is full, so new files and changes wait. Delete old versions to make room. Downloads go on.'
  if (syncWaitingReason === 'paused-for-maintenance') return 'Papeliz paused uploads for maintenance for a while.'
  return 'Papeliz paused uploads for this account.'
}

export function describePapelizSyncStatusForStatusBar(
  syncVaultStatus: PapelizSyncStatusReading,
  syncTransferredFileCount: number | null,
  syncTransferFileCount: number | null,
  currentTime: number,
): PapelizSyncStatusBarDescription {
  const savedHereLine = 'Your changes are saved on this device and go up later; none are lost.'
  switch (syncVaultStatus.syncStatusKind) {
    case 'synced':
      return {
        syncStatusIconKind: 'synced',
        syncStatusWord: 'Synced',
        syncStatusTitle:
          syncVaultStatus.syncLastSyncedAt === null ? 'Synced' : `Synced ${describePapelizSyncTimeAgo(syncVaultStatus.syncLastSyncedAt, currentTime)}`,
        isSyncStatusAttention: false,
      }
    case 'syncing': {
      const isFirstTransferShown = syncTransferredFileCount !== null && syncTransferFileCount !== null && syncTransferFileCount > 0
      return {
        syncStatusIconKind: 'syncing',
        syncStatusWord: isFirstTransferShown
          ? `Syncing ${syncTransferredFileCount.toLocaleString('en-US')} of ${syncTransferFileCount.toLocaleString('en-US')}…`
          : `Syncing ${syncVaultStatus.syncingFileCount.toLocaleString('en-US')}…`,
        syncStatusTitle: isFirstTransferShown
          ? `Syncing: ${syncTransferredFileCount.toLocaleString('en-US')} of ${countWithNoun(syncTransferFileCount, 'file', 'files')}`
          : `Syncing ${countWithNoun(syncVaultStatus.syncingFileCount, 'file', 'files')}`,
        isSyncStatusAttention: false,
      }
    }
    case 'offline':
      return {
        syncStatusIconKind: 'offline',
        syncStatusWord: syncVaultStatus.syncWaitingFileCount > 0 ? `Offline · ${syncVaultStatus.syncWaitingFileCount.toLocaleString('en-US')} waiting` : 'Offline',
        syncStatusTitle: syncVaultStatus.syncWaitingFileCount > 0 ? `Offline. ${savedHereLine}` : 'Offline. Sync goes on when this device is back online.',
        isSyncStatusAttention: false,
      }
    case 'waiting': {
      const isWaitingForAttention =
        syncVaultStatus.syncWaitingReason === 'over-storage' || syncVaultStatus.syncWaitingReason === 'account-paused' || syncVaultStatus.syncWaitingReason === 'vault-file-list-full'
      const syncWaitingWord =
        syncVaultStatus.syncWaitingReason === 'over-storage'
          ? 'Sync: storage full'
          : syncVaultStatus.syncWaitingReason === 'vault-file-list-full'
            ? 'Sync: file list full'
          : syncVaultStatus.syncWaitingReason === 'limit-reached' && syncVaultStatus.syncResumesAt !== null
            ? `Sync resumes ${describePapelizSyncClockTime(syncVaultStatus.syncResumesAt, currentTime)}`
            : syncVaultStatus.syncWaitingReason === 'paused-for-maintenance' || syncVaultStatus.syncWaitingReason === 'account-paused'
              ? 'Sync paused'
              : `${syncVaultStatus.syncWaitingFileCount.toLocaleString('en-US')} waiting`
      return {
        syncStatusIconKind: isWaitingForAttention ? 'attention' : 'waiting',
        syncStatusWord: syncWaitingWord,
        syncStatusTitle: `${describeSyncWaitingReason(syncVaultStatus.syncWaitingReason, syncVaultStatus.syncResumesAt, currentTime)} ${savedHereLine}`,
        isSyncStatusAttention: isWaitingForAttention,
      }
    }
    case 'to-settle':
      return {
        syncStatusIconKind: 'attention',
        syncStatusWord: `Sync: ${syncVaultStatus.syncClashToSettleCount.toLocaleString('en-US')} to settle`,
        syncStatusTitle: `${countWithNoun(syncVaultStatus.syncClashToSettleCount, 'note was', 'notes were')} changed on two devices in the same lines. Open Sync to settle.`,
        isSyncStatusAttention: true,
      }
    case 'files-missing':
      return {
        syncStatusIconKind: 'files-missing',
        syncStatusWord: `Sync: ${syncVaultStatus.syncMissingFileCount.toLocaleString('en-US')} missing`,
        syncStatusTitle: `${countWithNoun(syncVaultStatus.syncMissingFileCount, 'synced file is', 'synced files are')} missing from this device. They’re still on Sync, and nothing is deleted until you choose what to do.`,
        isSyncStatusAttention: true,
      }
    case 'paused-on-this-device':
      return {
        syncStatusIconKind: 'paused',
        syncStatusWord: 'Sync paused',
        syncStatusTitle:
          syncVaultStatus.syncWaitingFileCount > 0
            ? `Sync is paused on this device. ${countWithNoun(syncVaultStatus.syncWaitingFileCount, 'change waits', 'changes wait')} here until you resume it.`
            : 'Sync is paused on this device.',
        isSyncStatusAttention: false,
      }
    case 'subscription-ended':
      return {
        syncStatusIconKind: 'attention',
        syncStatusWord: 'Sync ended',
        syncStatusTitle:
          syncVaultStatus.syncReadOnlyUntil === null
            ? 'Your Sync subscription ended. Your notes on this device are untouched.'
            : `Your Sync subscription ended. The synced copy can be read until ${describePapelizSyncDay(syncVaultStatus.syncReadOnlyUntil, currentTime)}; your notes on this device are untouched.`,
        isSyncStatusAttention: true,
      }
    case 'locked':
      return {
        syncStatusIconKind: 'locked',
        syncStatusWord: 'Sync locked',
        syncStatusTitle: 'This vault is End-to-end. Enter its passphrase on this device to sync it.',
        isSyncStatusAttention: true,
      }
    case 'signed-out':
      return {
        syncStatusIconKind: 'offline',
        syncStatusWord: 'Sync signed out',
        syncStatusTitle: 'This device is signed out of Sync. Sign in again to sync; your notes here are untouched.',
        isSyncStatusAttention: true,
      }
  }
}

// Each failure in the screen's own words.
const papelizSyncActionFailureWords: Record<PapelizSyncActionFailureKind, string> = {
  offline: 'You’re offline. Try again once you’re back online.',
  'signed-out': 'Sign in to Papeliz Sync first.',
  'fresh-sign-in-required': 'Confirm it’s you: this needs a sign-in from the last 10 minutes.',
  locked: 'Enter this vault’s passphrase on this device first.',
  'subscription-required': 'This needs a Papeliz Sync subscription.',
  'read-only': 'Your subscription ended, so Sync can only be read.',
  'limit-reached': 'Your plan’s limit is reached.',
  'wrong-passphrase': 'That passphrase doesn’t open this vault.',
  'passphrase-too-short': 'Use at least 12 characters.',
  'changed-elsewhere': 'Another device changed this first. Try again.',
  'standard-vaults-unavailable': 'This Sync service keeps only End-to-end vaults. Choose End-to-end.',
  'not-found': 'That isn’t there any more.',
  'service-error': 'Papeliz Sync didn’t answer. Try again in a moment.',
}

export function describePapelizSyncActionFailure(failedOutcome: Extract<PapelizSyncActionOutcome<unknown>, { syncActionOutcome: 'failed' }>, currentTime: number): string {
  const failureWords = papelizSyncActionFailureWords[failedOutcome.syncActionFailureKind]
  return failedOutcome.syncRetryAt === null ? failureWords : `${failureWords} Try again at ${describePapelizSyncClockTime(failedOutcome.syncRetryAt, currentTime)}.`
}

// The same, at the moment it failed: for a click's or a call's outcome, not for drawing.
export function describePapelizSyncActionFailureNow(failedOutcome: Extract<PapelizSyncActionOutcome<unknown>, { syncActionOutcome: 'failed' }>): string {
  return describePapelizSyncActionFailure(failedOutcome, Date.now())
}

// The passphrase rule, for an End-to-end vault: at least 12 characters, counted after NFC, as the
// engine counts them.
export const papelizSyncMinimumPassphraseCharacterCount = 12

export function countPapelizSyncPassphraseCharacters(syncPassphrase: string): number {
  return [...syncPassphrase.normalize('NFC')].length
}

export function isPapelizSyncPassphraseLongEnough(syncPassphrase: string): boolean {
  return countPapelizSyncPassphraseCharacters(syncPassphrase) >= papelizSyncMinimumPassphraseCharacterCount
}

// A rough strength for the meter: 0 under the minimum, then 1 to 4 for length and variety. It only
// guides; the minimum is the one rule.
export function ratePapelizSyncPassphraseStrength(syncPassphrase: string): 0 | 1 | 2 | 3 | 4 {
  const passphraseCharacterCount = countPapelizSyncPassphraseCharacters(syncPassphrase)
  if (passphraseCharacterCount < papelizSyncMinimumPassphraseCharacterCount) return 0
  const passphraseCharacterKindCount = [/\p{Ll}/u, /\p{Lu}/u, /\p{N}/u, /[^\p{L}\p{N}]/u].filter((characterKindPattern) => characterKindPattern.test(syncPassphrase)).length
  const hasSeveralWords = syncPassphrase.trim().split(/\s+/).length >= 4
  if (passphraseCharacterCount >= 24 || (passphraseCharacterCount >= 18 && (hasSeveralWords || passphraseCharacterKindCount >= 3))) return 4
  if (passphraseCharacterCount >= 16 || passphraseCharacterKindCount >= 3) return 3
  return passphraseCharacterKindCount >= 2 ? 2 : 1
}

export const papelizSyncPassphraseStrengthWords = ['Too short. Use 12 characters or more.', 'Weak', 'Fair', 'Good', 'Strong'] as const
