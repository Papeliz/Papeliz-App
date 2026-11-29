// The interface between Papeliz Sync's screens and its engine. The gear's Account and Sync pages,
// the set-up dialog, the status bar and the clash dialog call only this; the engine implements it.
// The screens get the engine from `loadPapelizSyncEngine()` in `virtual:papeliz-sync-engine`, which
// says when the engine is not part of a build (papeliz-sync-engine-stand-in.ts).
//
// - The engine works off the page's main thread (the sync thread, a Web Worker), so every call that
//   reaches the service, the keys or the vault returns a promise.
// - Readings come as one snapshot the screens subscribe to (it suits React's useSyncExternalStore),
//   plus one-off events for notices.
// - The platform passes in what only it has, once, through `startSyncEngine`: the three-way merge for
//   notes and the service's origin. Each open vault's files come through `attachSyncToOpenVault`.
// - An End-to-end vault's passphrase passes through here on its way into the engine; the screens
//   never keep it. No key ever leaves the engine.
//
// This file imports nothing, so the engine can implement it without the rest of the app. Times are
// milliseconds since 1970 (Date.now()), sizes are bytes.

// Where an account's synced data is stored, chosen once when the account is made. Only `eu` is a
// guarantee (the EU jurisdiction); the others are where the data is placed and stays.
export type PapelizSyncStoragePlace = 'enam' | 'wnam' | 'eu' | 'apac' | 'oc'
export const papelizSyncStoragePlaces: readonly PapelizSyncStoragePlace[] = ['enam', 'wnam', 'eu', 'apac', 'oc']

// Free comes with a signed-in account that has no paid plan; only the paid plans are sold.
export type PapelizSyncPaidPlanName = 'standard' | 'plus' | 'pro'
export const papelizSyncPaidPlanNames: readonly PapelizSyncPaidPlanName[] = ['standard', 'plus', 'pro']
export type PapelizSyncPlanName = 'free' | PapelizSyncPaidPlanName
export const papelizSyncPlanNames: readonly PapelizSyncPlanName[] = ['free', ...papelizSyncPaidPlanNames]

export type PapelizSyncBillingPeriod = 'monthly' | 'yearly'

export type PapelizSyncDevicePlatform = 'web' | 'desktop' | 'mobile'

export type PapelizSyncSignInMethod = 'email-code' | 'google' | 'apple'

// - `ends-at-period-end`: cancelled, still active until `syncSubscriptionEndsAt`.
// - `ended-read-only`: uploads stopped; every device can still download and restore old versions until
//   `syncReadOnlyUntil`.
// - `ended-held`: nothing can be read; the synced copy is kept until `syncSyncedCopyDeletedAt`, then
//   deleted. Subscribing again brings it back. Notes on devices are never touched.
export type PapelizSyncSubscriptionState =
  | 'not-subscribed'
  | 'active'
  | 'ends-at-period-end'
  | 'payment-past-due'
  | 'ended-read-only'
  | 'ended-held'

// A plan with no device limit says so with this word, never a large number.
export const papelizSyncUnlimitedConnectedDeviceLimit = 'unlimited'
export type PapelizSyncConnectedDeviceLimit = number | typeof papelizSyncUnlimitedConnectedDeviceLimit

// What the plan allows, as the Sync page shows it. The hidden fair-use limits are not here; the
// engine paces itself to them and reports only when sync waits.
export interface PapelizSyncVisiblePlanLimits {
  syncStorageByteLimit: number
  syncedVaultLimit: number
  syncFilesPerVaultLimit: number
  syncLargestFileByteLimit: number
  syncNoteHistoryMonthCount: number
  // The note history in days; the months above are the same length in whole 30-day months.
  syncNoteHistoryDayCount: number
  syncAttachmentHistoryDayCount: number
  syncConnectedDeviceLimit: PapelizSyncConnectedDeviceLimit
}

// A plan as the Sync page offers it before subscribing. The prices are part of the engine, not of this
// app: a build without the engine shows no prices.
export interface PapelizSyncPlanOfferReading {
  syncPlanName: PapelizSyncPaidPlanName
  syncBillingPeriod: PapelizSyncBillingPeriod
  // Formatted by the engine with Intl.NumberFormat in the reader's own number format, for the whole
  // billing period.
  syncDisplayPrice: string
  // The same for one month: the monthly price, or the yearly price spread over 12 months. The plan list
  // shows this, with "per month", on either billing period.
  syncDisplayPricePerMonth: string
  syncPriceCurrencyCode: string
  // The whole billing period's price as a number, in the minor units of syncPriceCurrencyCode (cents for US dollars),
  // for the sums the screens make: what a year billed yearly saves over twelve months billed monthly, and how many
  // months that is.
  syncPriceInMinorUnits: number
  syncVisiblePlanLimits: PapelizSyncVisiblePlanLimits
}

// A downgrade waiting for the end of the period already paid for: the plan and period the account moves
// to, and when. Until then the current plan's limits stay.
export interface PapelizSyncWaitingPlanDowngradeReading {
  nextSyncPlanName: PapelizSyncPaidPlanName
  nextSyncBillingPeriod: PapelizSyncBillingPeriod
  syncPlanDowngradeAt: number
}

export interface PapelizSyncAccountReading {
  papelizSyncAccountId: string
  papelizSyncStoragePlace: PapelizSyncStoragePlace
  syncPlanName: PapelizSyncPlanName | null
  // The paid plan's period; null on Free, and when Sync doesn't know it. This and the waiting downgrade
  // below are left out by readings made on the page itself (the Synced Vaults page's previewer), which
  // read as null.
  syncBillingPeriod?: PapelizSyncBillingPeriod | null
  syncSubscriptionState: PapelizSyncSubscriptionState
  // The next renewal while active, or the last day of a cancelled subscription.
  syncSubscriptionRenewsAt: number | null
  syncSubscriptionEndsAt: number | null
  syncReadOnlyUntil: number | null
  syncSyncedCopyDeletedAt: number | null
  syncVisiblePlanLimits: PapelizSyncVisiblePlanLimits | null
  syncWaitingPlanDowngrade?: PapelizSyncWaitingPlanDowngradeReading | null
  // Old versions count toward storage.
  syncStorageUsedByteLength: number
  syncedVaultCount: number
  // Paused by Papeliz (Pause one account): uploads wait, downloads go on.
  isSyncAccountPaused: boolean
  syncAccountReadAt: number
}

// Another plan or billing period for a live paid plan, as the service judges it:
// - `upgrade`: a higher plan, or yearly instead of monthly; switched at once, the difference charged now.
// - `downgrade`: a lower plan, or monthly instead of yearly; nothing charged, and the smaller plan applies
//   at `syncPlanChangeTakesEffectAt`, the end of the period already paid for.
// - `downgrade-withdrawn`: the current plan picked again while a downgrade waits; it stays.
export type PapelizSyncPlanChangeKind = 'upgrade' | 'downgrade' | 'downgrade-withdrawn'

// Whether picking a plan and period from the current one is an upgrade, a downgrade or the same plan: the
// plan decides, then the period (yearly above monthly), and an unknown period counts as monthly. The
// service judges by the same rule (papeliz-sync-plan-changes.ts in the wire contract; its test checks the
// two agree).
export function readPapelizSyncPlanChangeDirection(
  fromSyncPlanName: PapelizSyncPaidPlanName,
  fromSyncBillingPeriod: PapelizSyncBillingPeriod | null,
  toSyncPlanName: PapelizSyncPaidPlanName,
  toSyncBillingPeriod: PapelizSyncBillingPeriod,
): 'upgrade' | 'downgrade' | 'same-plan' {
  const readPaidPlanRank = (syncPlanName: PapelizSyncPaidPlanName, syncBillingPeriod: PapelizSyncBillingPeriod | null) =>
    papelizSyncPaidPlanNames.indexOf(syncPlanName) * 2 + (syncBillingPeriod === 'yearly' ? 1 : 0)
  const fromSyncPlanRank = readPaidPlanRank(fromSyncPlanName, fromSyncBillingPeriod)
  const toSyncPlanRank = readPaidPlanRank(toSyncPlanName, toSyncBillingPeriod)
  if (toSyncPlanRank > fromSyncPlanRank) return 'upgrade'
  if (toSyncPlanRank < fromSyncPlanRank) return 'downgrade'
  return 'same-plan'
}

export interface PapelizSyncPlanChangeReading {
  syncPlanChangeKind: PapelizSyncPlanChangeKind
  nextSyncPlanName: PapelizSyncPaidPlanName
  nextSyncBillingPeriod: PapelizSyncBillingPeriod
  // Null for now.
  syncPlanChangeTakesEffectAt: number | null
  // How far the account is past the smaller plan's limits today, 0 when within them. Past them at the
  // switch, uploads pause and nothing is deleted.
  syncStorageOverByteLength: number
  syncedVaultOverCount: number
  // False when only asked: nothing was charged or changed.
  isSyncPlanChanged: boolean
}

export type PapelizSyncSignInReading =
  | { syncSignInKind: 'signed-out' }
  // The sign-in page is open in another tab; the device session arrives from it.
  | { syncSignInKind: 'waiting-for-sign-in-page' }
  | {
      syncSignInKind: 'signed-in'
      papelizSyncAccountId: string
      papelizSyncDeviceId: string
      // From the sign-in page, kept on this device only, for the Account page. Papeliz's servers never
      // store an email address.
      syncSignInEmailAddress: string | null
      syncSignInMethod: PapelizSyncSignInMethod | null
    }
  // This device was removed on another device, or its device session stopped working: Sign in again.
  // Its notes are untouched.
  | { syncSignInKind: 'device-removed' }

// The signed-in account was closed because a payment was charged back (a ban). Every grant, sync,
// fetch, checkout and plan change is then refused, and the synced copy is deleted 30 days after the
// ban. The device keeps its session only so Sign out still works; its notes are untouched, and the app
// works on without Sync. Only Papeliz can lift a ban.
export interface PapelizSyncAccountBanReading {
  // When the account was closed, as the service said; null when this device learnt of it only from a
  // refusal.
  syncAccountBannedAt: number | null
}

// How a synced vault's key is kept, chosen when Sync is turned on for it. Switching is only by Delete
// from Sync, then turning Sync on again with the other kind. Either way the files are encrypted on the
// device before upload, and the vault's name is readable by Papeliz.
// - `standard`: Papeliz keeps the vault's key, so there's no passphrase, and Papeliz could read it.
// - `end-to-end`: the vault's own passphrase wraps its key. Papeliz never receives the passphrase and
//   can't recover it.
export type PapelizSyncVaultEncryptionKind = 'standard' | 'end-to-end'
export const papelizSyncVaultEncryptionKinds: readonly PapelizSyncVaultEncryptionKind[] = ['standard', 'end-to-end']

// Whether this device holds a synced vault's key. A Standard vault's key comes from the service when
// it's needed, so only an End-to-end vault is ever `locked`: its passphrase opens it once on each device.
export type PapelizSyncVaultLockState = 'unlocked' | 'locked'

// Turning Sync on for a vault: its kind, and for End-to-end its passphrase (12 characters or more).
export type PapelizSyncVaultEncryptionChoice =
  | { syncVaultEncryptionKind: 'standard' }
  | { syncVaultEncryptionKind: 'end-to-end'; syncVaultPassphrase: string }

// Why changes are waiting while the device is online.
// - `pacing-to-allowance`: near the plan's fair-use allowance, sync slows to its refill rate.
// - `limit-reached`: the service answered 429; sync resumes at `syncResumesAt`.
//   The screens show these two the same way, as syncing soon, and never as a limit.
// - `waiting-for-sync-now`: the vault syncs only when Sync Now is pressed, and has changes not yet sent.
// - `over-storage`: uploads pause until storage is freed or the plan grows; downloads go on.
// - `paused-for-maintenance`: Papeliz paused all uploads for a while.
// - `account-paused`: Papeliz paused this account's uploads.
// - `vault-file-list-full`: this vault's synced file list is full; new files and new contents wait until
//   old versions are deleted, while deletes, renames and downloads go on.
export type PapelizSyncWaitingReason =
  | 'pacing-to-allowance'
  | 'limit-reached'
  | 'waiting-for-sync-now'
  | 'over-storage'
  | 'paused-for-maintenance'
  | 'account-paused'
  | 'vault-file-list-full'

// One vault's state, as the status bar and the Sync page show it. Changes are always saved on the
// device first, so every state with waiting files sends them later and drops none.
export type PapelizSyncStatusReading =
  | { syncStatusKind: 'synced'; syncLastSyncedAt: number | null }
  | { syncStatusKind: 'syncing'; syncingFileCount: number }
  | { syncStatusKind: 'offline'; syncWaitingFileCount: number }
  | {
      syncStatusKind: 'waiting'
      syncWaitingFileCount: number
      syncWaitingReason: PapelizSyncWaitingReason
      syncResumesAt: number | null
    }
  | { syncStatusKind: 'to-settle'; syncClashToSettleCount: number }
  // Most of the vault's synced files went missing here while it was closed (its storage emptied
  // beneath Papeliz, say). They're still on Sync, and nothing is sent as deleted until the user chooses
  // Download them again or They were deleted.
  | { syncStatusKind: 'files-missing'; syncMissingFileCount: number }
  | { syncStatusKind: 'paused-on-this-device'; syncWaitingFileCount: number }
  | { syncStatusKind: 'subscription-ended'; syncReadOnlyUntil: number | null }
  // The account was closed (PapelizSyncAccountBanReading): nothing syncs, nothing waits to, and nothing
  // retries. The vault's files on this device are untouched.
  | { syncStatusKind: 'account-banned' }
  | { syncStatusKind: 'locked' }
  | { syncStatusKind: 'signed-out' }

// A first upload, a first download into a new folder or browser vault, or Connect's merge.
export interface PapelizSyncVaultTransferProgress {
  syncVaultTransferKind: 'first-upload' | 'first-download' | 'connect'
  syncTransferredFileCount: number
  syncTransferFileCount: number
  // Cumulative bytes transferred so far and total known bytes for this transfer; omitted or null
  // when real sizes are not known yet.
  syncTransferredByteCount?: number | null
  syncTransferByteCount?: number | null
}

// When a synced vault sends its changes, chosen per vault on each device and kept there.
// - `automatic` (the default): 10 seconds after changes stop and at most once a minute while they go
//   on, never more often than the plan refills, and at once on leaving a note or closing.
// - `when-pressed`: only when Sync Now is pressed; changes wait on this device until then, with the
//   status `waiting` (`waiting-for-sync-now`). Other devices' changes still arrive.
export type PapelizSyncVaultSyncMode = 'automatic' | 'when-pressed'
export const papelizSyncVaultSyncModes: readonly PapelizSyncVaultSyncMode[] = ['automatic', 'when-pressed']

// A vault on this device that syncs.
export interface PapelizSyncLocalVaultReading {
  papelizVaultId: string
  papelizSyncVaultId: string
  syncVaultEncryptionKind: PapelizSyncVaultEncryptionKind
  // Locked: an End-to-end vault whose key this device lost (signed out elsewhere, say); its status is
  // `locked` until its passphrase is entered again.
  syncVaultLockState: PapelizSyncVaultLockState
  syncVaultStatus: PapelizSyncStatusReading
  syncVaultTransferProgress: PapelizSyncVaultTransferProgress | null
  syncVaultSyncMode: PapelizSyncVaultSyncMode
  // Files Sync holds here instead of uploading, because they look damaged or emptied; each waits for the
  // person to restore its synced version or keep it as it is. Left out by readings made outside the engine.
  syncHeldFiles?: readonly PapelizSyncHeldFileReading[]
}

// Why Sync holds a file instead of uploading it:
// - zero-filled: every byte of it is zero, and its synced version's aren't (what a power cut just after a
//   save can leave);
// - emptied: it's empty while its synced version had content, and Papeliz didn't empty it in this run (it
//   changed outside Papeliz, or its change was still waiting when Papeliz stopped uncleanly).
export type PapelizSyncHeldFileDamageKind = 'zero-filled' | 'emptied'

export interface PapelizSyncHeldFileReading {
  vaultFileRelativePath: string
  syncHeldFileDamageKind: PapelizSyncHeldFileDamageKind
  syncFileHeldAt: number
}

// How a held file stopped being held: its synced version brought back; kept as it is (it then syncs);
// changed again (saved in Papeliz, or no longer damaged), so it goes up as any change; or settled by
// another device, which synced a newer version or deleted it (the held copy goes to the trash then).
export type PapelizSyncHeldFileOutcome = 'restored' | 'kept-as-it-is' | 'changed-again' | 'replaced-by-newer-version' | 'deleted-on-another-device'

// What Sync says about held files as they're held and let go (`syncHeldFiles` has them all). Kept apart
// from PapelizSyncEngineEvent, whose notices are the status bar's.
export type PapelizSyncHeldFileEvent =
  | { syncHeldFileEventKind: 'file-held'; papelizVaultId: string; vaultFileRelativePath: string; syncHeldFileDamageKind: PapelizSyncHeldFileDamageKind }
  | {
      syncHeldFileEventKind: 'held-file-let-go'
      papelizVaultId: string
      vaultFileRelativePath: string
      syncHeldFileDamageKind: PapelizSyncHeldFileDamageKind
      syncHeldFileOutcome: PapelizSyncHeldFileOutcome
    }

// A vault on this device linked to a synced vault, open or not: the start screen marks its row
// "Synced", and picks up a first download that closing the tab left unfinished.
export interface PapelizSyncLinkedLocalVaultReading {
  papelizVaultId: string
  papelizSyncVaultId: string
  syncVaultEncryptionKind: PapelizSyncVaultEncryptionKind
  syncVaultLockState: PapelizSyncVaultLockState
  isFirstDownloadUnfinished: boolean
}

// A synced vault on the account, for the Synced Vaults page, Download and Connect.
export interface PapelizSyncAccountVaultReading {
  papelizSyncVaultId: string
  // As the account keeps it: names are readable by Papeliz, for both kinds.
  syncVaultName: string
  syncVaultEncryptionKind: PapelizSyncVaultEncryptionKind
  // Locked: an End-to-end vault this device has no key for yet. Its passphrase opens it before a
  // download or Connect.
  syncVaultLockState: PapelizSyncVaultLockState
  syncVaultFileCount: number
  syncVaultStoredByteLength: number
  syncVaultCreatedAt: number
  // The vault on this device that syncs with it, if one does.
  papelizVaultIdOnThisDevice: string | null
}

export interface PapelizSyncDeviceReading {
  papelizSyncDeviceId: string
  // Readable by Papeliz, as the account keeps it; null until named.
  syncDeviceName: string | null
  syncDevicePlatform: PapelizSyncDevicePlatform
  syncDeviceAddedAt: number
  syncDeviceLastSeenAt: number | null
  isThisSyncDevice: boolean
}

// What syncs besides notes and the vault's own `.papeliz/` files (which always sync), kept on each device.
// Each follows its vault's kind. AI provider keys never sync: they're pasted on each device.
// - Attachments: every file that isn't a note, outside `.papeliz/` and `.csessions/`. Off, they neither go up
//   nor come down on this device; what is here and in Sync stays, and deleting or renaming one here changes
//   nothing in Sync. Back on, they come up to date both ways.
// - Assistant chats: the vault's `.csessions/` folder, the same way.
export interface PapelizSyncWhatSyncsChoices {
  isAttachmentSyncOn: boolean
  isAssistantChatSyncOn: boolean
  isAppSettingSyncOn: boolean
}

// One device's version of a note in conflict.
export interface PapelizSyncNoteClashVersionReading {
  papelizSyncNoteClashVersionId: string
  // "Phone"; null when the device has no name or is no longer on the account.
  syncNoteClashVersionDeviceName: string | null
  syncNoteClashVersionDevicePlatform: PapelizSyncDevicePlatform | null
  isSyncNoteClashVersionFromThisDevice: boolean
  // When it was made on its device, never later than when it reached Sync.
  syncNoteClashVersionMadeAt: number
}

// A note changed on more than one device in the same lines: every device's version, until one is kept.
// Every device that syncs the vault sees it, and the first to keep a version settles it everywhere.
export interface PapelizSyncNoteClashSummary {
  papelizSyncClashId: string
  papelizVaultId: string
  vaultNoteRelativePath: string
  // The newest version from another device: "On Phone"; null when that device has no name yet. Kept for
  // the two-version dialog until the screens list every version.
  otherSyncDeviceName: string | null
  otherSyncDevicePlatform: PapelizSyncDevicePlatform | null
  syncClashFoundAt: number
  // Two or more, newest first.
  syncNoteClashVersions: readonly PapelizSyncNoteClashVersionReading[]
}

export interface PapelizSyncNoteClashVersionText {
  papelizSyncNoteClashVersionId: string
  syncNoteClashVersionText: string
}

export interface PapelizSyncNoteClashTexts {
  // What every version started from.
  baseNoteText: string
  // The newest version from another device, and this device's note as it is here now. Kept for the
  // two-version dialog until the screens list every version.
  otherDeviceNoteText: string
  thisDeviceNoteText: string
  // Each version's text, newest first; this device's is the note as it is here now.
  syncNoteClashVersionTexts: readonly PapelizSyncNoteClashVersionText[]
}

// One note's conflict settled: the version the user kept, and the note's text once kept.
export interface PapelizSyncNoteClashSettlement {
  papelizSyncClashId: string
  keptSyncNoteClashVersionId: string
  settledNoteText: string
  // The versions the settled text was built from: only these close. A version that joined after the screen
  // read them stays open, against the kept text. Left out, the versions the two-version dialog last showed
  // close; with no such read since the vault's session opened, nothing closes and the settle is refused
  // (`changed-elsewhere`), so the versions are read again.
  settledFromSyncNoteClashVersionIds?: readonly string[]
}

export interface PapelizSyncNoteClashSettlementReading {
  settledSyncClashIds: string[]
}

export interface PapelizSyncEngineSnapshot {
  syncSignIn: PapelizSyncSignInReading
  syncAccount: PapelizSyncAccountReading | null
  isSyncPausedOnThisDevice: boolean
  syncWhatSyncsChoices: PapelizSyncWhatSyncsChoices
  // The vaults attached now (open in the workspace, or downloading from the start screen) that sync.
  syncLocalVaults: readonly PapelizSyncLocalVaultReading[]
  // Every vault on this device that syncs, attached or not.
  syncLinkedLocalVaults: readonly PapelizSyncLinkedLocalVaultReading[]
  syncNoteClashesToSettle: readonly PapelizSyncNoteClashSummary[]
  // Set while the signed-in account is closed (a ban): the screens then offer only Sign out. Left out by
  // snapshots made outside the engine, which read as not closed.
  syncAccountBan?: PapelizSyncAccountBanReading | null
}

// Notices the screens may show once; everything lasting is in the snapshot.
export type PapelizSyncEngineEvent =
  | { syncEngineEventKind: 'signed-in' }
  // A file that can't merge (a picture, a PDF) changed on two devices: both copies were kept.
  | {
      syncEngineEventKind: 'attachment-kept-both'
      papelizVaultId: string
      vaultFileRelativePath: string
      keptOtherCopyRelativePath: string
    }
  // Another device deleted a note this device had edited: the edit wins and the note stays.
  | { syncEngineEventKind: 'edit-kept-over-delete'; papelizVaultId: string; vaultFileRelativePath: string }
  // Another device moved a file to the trash; this device moved it into its own `.trash/` too.
  | {
      syncEngineEventKind: 'moved-to-trash-by-other-device'
      papelizVaultId: string
      vaultFileRelativePath: string
      vaultTrashRelativePath: string
    }
  // A file over the plan's largest file size stays on this device only.
  | { syncEngineEventKind: 'file-too-large-to-sync'; papelizVaultId: string; vaultFileRelativePath: string }

// Why an action didn't happen. Screens map each to their own words.
// - `fresh-sign-in-required`: deleting a synced vault from the account (Remove from Sync, and Change
//   Encryption's first step), changing a vault's passphrase, Start over and Delete account need a
//   sign-in from the last few minutes; the screen starts one and tries again.
// - `locked`: an End-to-end vault this device has no key for; its passphrase opens it first.
// - `changed-elsewhere`: another device changed the same thing first (the vault's passphrase, say).
// - `standard-vaults-unavailable`: this Sync service keeps no Standard vault keys, so only End-to-end
//   vaults sync on it.
// - `account-banned`: the account was closed (PapelizSyncAccountBanReading); only Sign out still works.
// - `vault-encrypted-on-disk`: the vault is encrypted on disk on this device (End-to-end), and Sync
//   doesn't carry one in this version. The app refuses it before the engine is asked
//   (papeliz-sync-vault-on-disk-encryption.ts), so an engine never gives it.
export type PapelizSyncActionFailureKind =
  | 'offline'
  | 'signed-out'
  | 'account-banned'
  | 'fresh-sign-in-required'
  | 'locked'
  | 'subscription-required'
  | 'read-only'
  | 'limit-reached'
  | 'wrong-passphrase'
  | 'passphrase-too-short'
  | 'changed-elsewhere'
  | 'standard-vaults-unavailable'
  | 'not-found'
  | 'service-error'
  | 'vault-encrypted-on-disk'

export type PapelizSyncActionOutcome<SyncActionDoneValue = null> =
  | { syncActionOutcome: 'done'; syncActionDoneValue: SyncActionDoneValue }
  | {
      syncActionOutcome: 'failed'
      syncActionFailureKind: PapelizSyncActionFailureKind
      // English, for a log or a detail line; screens lead with their own words for the kind.
      syncActionFailureMessage: string
      // When the service said to try again (a limit).
      syncRetryAt: number | null
    }

export type PapelizSyncSignInFailureReason = 'refused' | 'service-error' | 'hand-over-code-refused' | 'device-swap-refused'

// One of the plan's devices already signed in, as a sign-in refused at the plan's devices names it: what the
// account page shows of it, and a handle for `swapSyncDeviceForSignIn` that works with that refusal only.
export interface PapelizSyncDeviceLimitSignedInDeviceReading {
  papelizSyncDeviceSwapHandle: string
  syncDevicePlatform: PapelizSyncDevicePlatform
  // Null until named.
  syncDeviceName: string | null
  syncDeviceLastSeenAt: number | null
}

// A sign-in refused because the plan's devices are all signed in (Free's two): those devices, last synced
// first, and when the one-time swap that removes one of them and signs this device in ends.
export interface PapelizSyncDeviceLimitReading {
  syncDeviceLimitSignedInDevices: PapelizSyncDeviceLimitSignedInDeviceReading[]
  syncDeviceSwapExpiresAt: number
}

export type PapelizSyncSignInOutcome =
  | { syncSignInOutcome: 'signed-in' }
  // The tab was closed, or the sign-in was cancelled from the screen.
  | { syncSignInOutcome: 'cancelled' }
  // `syncSignInFailureReason`, when the engine knows it, lets the screens use their own words: the
  // sign-in page refused it or couldn't reach Papeliz Sync, the hand-over's one-time code was refused
  // (ended, or used already), or a device swap was (ended, or used already).
  | { syncSignInOutcome: 'failed'; syncSignInFailureMessage: string; syncSignInFailureReason?: PapelizSyncSignInFailureReason }
  // The plan's devices are all signed in. `swapSyncDeviceForSignIn` removes one of them and signs this
  // device in, until the swap ends.
  | { syncSignInOutcome: 'device-limit-reached'; syncDeviceLimit: PapelizSyncDeviceLimitReading }

export interface PapelizSyncSignInAttempt {
  // Open this in a new tab from the click itself, so the browser allows it.
  syncSignInPageUrl: string
  syncSignInOutcome: Promise<PapelizSyncSignInOutcome>
  cancelSyncSignIn(): void
}

export interface PapelizSyncSignInOptions {
  // A new account is made in this place. Null when the screen hasn't asked: then the sign-in page asks
  // a new user itself. An existing account keeps its place.
  papelizSyncStoragePlaceForNewAccount: PapelizSyncStoragePlace | null
  // Optional 43-character base64url state prepared before the attempt starts (for example, bound to a
  // desktop loopback return listener). When omitted, the engine generates a fresh random state.
  papelizSyncSignInState?: string
  // Optional loopback return port (1024..65535) for the desktop app's browser sign-in return listener.
  papelizSyncDesktopReturnPort?: number | null
}

// One kept version of a synced vault: the whole vault as one sync left it. Every sync is kept for an
// hour, then one an hour for 7 days, then one a day, within the plan's history.
export interface PapelizSyncVaultHistoryVersionReading {
  papelizSyncVaultVersionId: string
  syncVaultVersionSavedAt: number
  // "Phone"; null when the device that synced it has no name.
  syncVaultVersionDeviceName: string | null
  // Synced from this device, which the screens call "this device" whatever its name.
  isSyncVaultVersionFromThisDevice: boolean
  // How many files that sync changed, added or deleted; null when the engine can't tell without
  // reading the version (an End-to-end vault locked here, say).
  syncVaultVersionChangedFileCount: number | null
  // Set when this version restored the whole vault: when the version it put back was saved.
  syncVaultVersionRestoredFromSavedAt: number | null
}

// One old version of a note: the note as it was in one kept version of its vault. Listed newest first,
// one for each version in which the note changed.
export interface PapelizSyncNoteVersionReading {
  papelizSyncVaultVersionId: string
  syncNoteVersionSavedAt: number
  // "Phone"; null when that device has no name.
  syncNoteVersionDeviceName: string | null
  // Synced from this device, which the screens call "This Device" whatever its name. An engine that doesn't tell
  // leaves it out, and the screens use the device's name.
  isSyncNoteVersionFromThisDevice?: boolean
  syncNoteVersionStoredByteLength: number
  isSyncNoteDeletedInVersion: boolean
}

// What deleting a vault's history removed, or would remove: how many kept versions, and the storage
// it frees. Contents a newer version still holds stay, so they free nothing.
export interface PapelizSyncVaultHistoryDeletionReading {
  syncDeletedVaultVersionCount: number
  syncFreedStoredByteLength: number
}

// What deleting a note's old versions removed: how many versions, and the storage it frees. Contents
// another version still holds stay, so they free nothing.
export interface PapelizSyncOldVersionDeletionReading {
  syncOldVersionCount: number
  syncFreedStoredByteLength: number
}

// The three-way merge the platform passes in (the app's own, for two tabs and other apps): the text
// both sides started from, the other device's and this device's. `clash` when the same lines changed
// differently; the clash dialog then settles the note with the same merge.
export type PapelizSyncNoteMergeOutcome =
  | { syncNoteMergeOutcome: 'merged'; mergedNoteText: string }
  | { syncNoteMergeOutcome: 'clash' }

export type PapelizSyncNoteThreeWayMerge = (baseNoteText: string, otherDeviceNoteText: string, thisDeviceNoteText: string) => PapelizSyncNoteMergeOutcome

export interface PapelizSyncLocalVaultFileStat {
  vaultFileRelativePath: string
  vaultFileByteLength: number
  vaultFileModifiedAt: number
}

// One open vault's files, as the engine reads and writes them. The platform implements it on its own
// vault (on the web, the app's vault adapter, so open notes and other tabs see Sync's writes like any
// save). Paths use `/`, relative to the vault.
export interface PapelizSyncLocalVaultFiles {
  // Every file that syncs: notes, attachments, `.papeliz/`, `.csessions/`. Never `.trash/` or any other
  // hidden folder.
  listSyncableVaultFileStats(): Promise<PapelizSyncLocalVaultFileStat[]>
  readVaultFileBytes(vaultFileRelativePath: string): Promise<Uint8Array>
  // Writes the whole file, making its folders.
  writeVaultFileBytes(vaultFileRelativePath: string, vaultFileBytes: Uint8Array): Promise<void>
  renameVaultFile(fromVaultFileRelativePath: string, toVaultFileRelativePath: string): Promise<void>
  // Into the vault's `.trash/`, never deleted. Returns where it went.
  moveVaultFileToTrash(vaultFileRelativePath: string): Promise<string>
}

export interface PapelizSyncOpenLocalVault {
  papelizVaultId: string
  // The sample vault never syncs.
  papelizVaultKind: 'folder-on-disk' | 'browser-vault-in-opfs'
  papelizVaultDisplayName: string
  syncLocalVaultFiles: PapelizSyncLocalVaultFiles
}

// How Papeliz stopped before this run, as Sync uses it.
export interface PapelizSyncPreviousRunStop {
  isPreviousRunUnclean: boolean
  // When this run started, by this device's clock: a change waiting from before it is from the run that
  // stopped.
  thisRunStartedAt: number
}

// Papeliz's own last save of a file, which the app keeps whether or not Sync is running: an empty file
// counts as cleared in Papeliz only when Papeliz's last save of it was empty.
export interface PapelizSyncOwnFileSave {
  savedByteLength: number
  // By this device's clock.
  savedAt: number
}

export interface PapelizSyncEnginePlatform {
  // Where `/api/account/v1/` and `/api/sync/v1/` live: the app's own address, or the local dev origin.
  papelizSyncServiceOrigin: string
  // Where the `/account/` sign-in page lives, on the website's address: `https://papeliz.com`, or the
  // local site's (papeliz-sync-sign-in-page-origin.ts). Without it, `https://papeliz.com`.
  papelizSyncSignInPageOrigin?: string
  syncDevicePlatform: PapelizSyncDevicePlatform
  mergeSyncNoteText: PapelizSyncNoteThreeWayMerge
  // How Papeliz stopped before this run, asked once before an emptied file would go up: one found after an
  // unclean stop is held. Left out, the last run counts as clean.
  readPapelizPreviousRunStop?: () => Promise<PapelizSyncPreviousRunStop>
  // Something Sync didn't expect, for the device log as well as the console (never a note, a key or a name).
  reportSyncEngineProblem?: (syncEngineProblemDescription: string) => void
  // Papeliz's own last save of a file in a vault, or null when it has none. Left out, an empty file counts
  // as cleared in Papeliz when Papeliz reported its change.
  readPapelizOwnFileSave?: (papelizVaultId: string, vaultFileRelativePath: string) => Promise<PapelizSyncOwnFileSave | null>
}

export interface PapelizSyncEngine {
  // Once, before anything else. Makes no request until the user signs in (or was signed in before).
  startSyncEngine(syncEnginePlatform: PapelizSyncEnginePlatform): Promise<void>
  // Ends the sync thread; the engine can't be used again.
  stopSyncEngine(): void

  getSyncEngineSnapshot(): PapelizSyncEngineSnapshot
  // Returns the unsubscribe function. The listener runs after each new snapshot.
  subscribeToSyncEngineSnapshot(syncEngineSnapshotListener: () => void): () => void
  subscribeToSyncEngineEvents(syncEngineEventListener: (syncEngineEvent: PapelizSyncEngineEvent) => void): () => void

  // Account: plans, sign in, devices.
  // From the engine's built-in table: no request, so it works signed out and offline.
  listSyncPlanOffers(): Promise<PapelizSyncActionOutcome<PapelizSyncPlanOfferReading[]>>
  // The Free plan's limits, from the same table: no request, no price and no checkout.
  readSyncFreePlanLimits(): PapelizSyncVisiblePlanLimits
  startSyncSignIn(syncSignInOptions: PapelizSyncSignInOptions): PapelizSyncSignInAttempt
  // After a sign-in refused at the plan's devices (`device-limit-reached`): removes the device whose handle
  // is given and signs this device in, in one step, with no second sign-in. The swap works once. It answers
  // `device-limit-reached` again, with a new swap, when that device left already and the plan's devices
  // are still all signed in; `failed` with `device-swap-refused` once the swap has ended or was used.
  swapSyncDeviceForSignIn(papelizSyncDeviceSwapHandle: string): Promise<PapelizSyncSignInOutcome>
  // Ends this device's session on the service and forgets the keys here. Notes stay.
  signOutOfSync(): Promise<PapelizSyncActionOutcome>
  refreshSyncAccountReading(): Promise<PapelizSyncActionOutcome<PapelizSyncAccountReading>>
  listSyncDevices(): Promise<PapelizSyncActionOutcome<PapelizSyncDeviceReading[]>>
  nameThisSyncDevice(syncDeviceName: string): Promise<PapelizSyncActionOutcome>
  // Its session ends now and its last grant within the hour; its notes stay on it.
  removeSyncDevice(papelizSyncDeviceId: string): Promise<PapelizSyncActionOutcome>
  // The checkout and the subscription's own page, each to open in a new tab.
  createSyncCheckoutPageUrl(syncPlanName: PapelizSyncPaidPlanName, syncBillingPeriod: PapelizSyncBillingPeriod): Promise<PapelizSyncActionOutcome<string>>
  createSyncBillingPortalUrl(): Promise<PapelizSyncActionOutcome<string>>
  // Another plan or period for a live paid plan. Asked unconfirmed first, it charges and changes nothing
  // and says what would happen; confirmed, the change is made and the account read again.
  changeSyncPlan(
    syncPlanName: PapelizSyncPaidPlanName,
    syncBillingPeriod: PapelizSyncBillingPeriod,
    isSyncPlanChangeConfirmed: boolean,
  ): Promise<PapelizSyncActionOutcome<PapelizSyncPlanChangeReading>>
  // Deletes the subscription, every synced copy and the version history; notes on devices stay.
  deleteSyncAccount(): Promise<PapelizSyncActionOutcome>

  // Every synced vault and its history are deleted from the account; every device keeps its files and
  // stops syncing them. Each vault is turned on again one by one, choosing its kind.
  startSyncOver(): Promise<PapelizSyncActionOutcome>

  // Vaults. The workspace attaches each vault it opens and calls the returned function when it closes.
  attachSyncToOpenVault(openLocalVault: PapelizSyncOpenLocalVault): () => void
  listSyncedVaultsOnAccount(): Promise<PapelizSyncActionOutcome<PapelizSyncAccountVaultReading[]>>
  // An attached vault becomes a synced vault on the account, of the chosen kind, and starts its first
  // upload. The vault's key is made here; an End-to-end vault's passphrase wraps it before it's sent.
  turnSyncOnForVault(papelizVaultId: string, syncVaultEncryptionChoice: PapelizSyncVaultEncryptionChoice): Promise<PapelizSyncActionOutcome<{ papelizSyncVaultId: string }>>
  // An End-to-end vault's passphrase, once on this device: a vault on the account before its download
  // or Connect, or a vault here that is locked. The key is then kept here, sealed by this device's own
  // key, so the vault opens without asking again.
  unlockSyncedVaultWithPassphrase(papelizSyncVaultId: string, syncVaultPassphrase: string): Promise<PapelizSyncActionOutcome>
  // Any End-to-end vault on the account: its key is wrapped again with the new passphrase, on this
  // device. The current passphrase is always checked first, whether or not this device holds the key
  // (`wrong-passphrase` when it doesn't open the vault); a key not held here isn't kept afterwards.
  // Nothing uploads again: devices that hold the key keep working, and a new device asks the new
  // passphrase.
  changeSyncVaultPassphrase(papelizSyncVaultId: string, newSyncVaultPassphrase: string, currentSyncVaultPassphrase: string): Promise<PapelizSyncActionOutcome>
  // An attached vault (new and empty) is filled from a synced vault. An End-to-end one is unlocked first.
  downloadSyncedVaultInto(papelizSyncVaultId: string, papelizVaultId: string): Promise<PapelizSyncActionOutcome>
  // An attached vault with notes of its own joins a synced vault; the two are merged. An End-to-end one
  // is unlocked first.
  connectVaultToSyncedVault(papelizVaultId: string, papelizSyncVaultId: string): Promise<PapelizSyncActionOutcome>
  // This device stops syncing the vault; the synced copy and other devices are untouched.
  turnSyncOffForVault(papelizVaultId: string): Promise<PapelizSyncActionOutcome>
  // Deletes the synced copy and its history from the account; every device keeps its files.
  deleteSyncedVaultFromAccount(papelizSyncVaultId: string): Promise<PapelizSyncActionOutcome>
  setSyncPausedOnThisDevice(isSyncPausedOnThisDevice: boolean): Promise<void>
  setSyncWhatSyncsChoices(syncWhatSyncsChoices: PapelizSyncWhatSyncsChoices): Promise<PapelizSyncActionOutcome>
  // An attached vault's sync mode, kept on this device. Switching to `automatic` sends what waits.
  setSyncVaultSyncMode(papelizVaultId: string, syncVaultSyncMode: PapelizSyncVaultSyncMode): Promise<PapelizSyncActionOutcome>
  // Sync Now, in either mode: sends the vault's waiting changes and fetches what other devices synced.
  // Each press is one sync. Past a hidden limit it doesn't fail: the status reads `waiting`
  // (`limit-reached`) and the sync goes as soon as it may. Resolves once the sync is sent or queued.
  syncVaultNow(papelizVaultId: string): Promise<PapelizSyncActionOutcome>

  // What the workspace tells the engine, so uploads go 10 seconds after typing stops, at least once a
  // minute while typing, and right away on leaving a note or the tab. Each is cheap and never waits.
  reportSyncVaultFileSaved(papelizVaultId: string, vaultFileRelativePath: string): void
  reportSyncVaultNoteLeft(papelizVaultId: string, vaultNoteRelativePath: string): void
  // Renames and moves made in Papeliz are sent as renames.
  reportSyncVaultEntryRenamed(papelizVaultId: string, fromVaultEntryRelativePath: string, toVaultEntryRelativePath: string): void
  reportSyncVaultEntryMovedToTrash(papelizVaultId: string, vaultEntryRelativePath: string, vaultTrashRelativePath: string): void
  // Leaving the tab or closing Papeliz.
  sendWaitingSyncChangesNow(): Promise<void>

  // A vault whose status is `files-missing`. Download them again: each missing file comes back from
  // Sync, where it was (the status reads `syncing` meanwhile). They were deleted: they're sent as
  // deleted, so they leave Sync and go to the trash on the other devices.
  downloadMissingSyncFilesAgain(papelizVaultId: string): Promise<PapelizSyncActionOutcome>
  confirmMissingSyncFilesDeleted(papelizVaultId: string): Promise<PapelizSyncActionOutcome>
  // A held file (`syncHeldFiles`). Restore brings back its synced version: a note from the synced text kept
  // here, or from Sync; any other file downloaded again. Keep lets it go as it is, and it syncs. `not-found`
  // when the file isn't held. Left out by an engine that holds nothing.
  restoreSyncHeldFile?(papelizVaultId: string, vaultFileRelativePath: string): Promise<PapelizSyncActionOutcome>
  keepSyncHeldFileAsItIs?(papelizVaultId: string, vaultFileRelativePath: string): Promise<PapelizSyncActionOutcome>
  // Returns the unsubscribe function.
  subscribeToSyncHeldFileEvents?(syncHeldFileEventListener: (syncHeldFileEvent: PapelizSyncHeldFileEvent) => void): () => void

  // Clashes to settle.
  readSyncNoteClashTexts(papelizSyncClashId: string): Promise<PapelizSyncNoteClashTexts | null>
  // The note's text once the user settled it in the clash dialog (Keep both by default). The versions that
  // dialog showed close; `changed-elsewhere` when it showed none since the vault's session opened.
  settleSyncNoteClash(papelizSyncClashId: string, settledNoteText: string): Promise<PapelizSyncActionOutcome>
  // Keep, or Keep Newest for All: every note given, in one sync. A note settled meanwhile on another device
  // is left out of `settledSyncClashIds`; the others still go. `not-found` when none of them is open here.
  settleSyncNoteClashes(syncNoteClashSettlements: readonly PapelizSyncNoteClashSettlement[]): Promise<PapelizSyncActionOutcome<PapelizSyncNoteClashSettlementReading>>

  // Version history (old versions count toward storage). Reading it is a fetch; a restore or a delete
  // is one sync, however many files it touches.
  // A synced vault's kept versions, newest first: any vault on the account, open here or not.
  listSyncVaultHistoryVersions(papelizSyncVaultId: string): Promise<PapelizSyncActionOutcome<PapelizSyncVaultHistoryVersionReading[]>>
  // Puts every file back as it was in that version, in one sync, on every device; files added since go
  // to each device's trash. Changes waiting on this device sync first, so the vault as it was just
  // before is kept whole as a version of its own and can be restored too. A locked End-to-end vault
  // fails with `locked`.
  restoreSyncVaultHistoryVersion(papelizSyncVaultId: string, papelizSyncVaultVersionId: string): Promise<PapelizSyncActionOutcome>
  // A note's old versions, its current one first.
  listSyncNoteVersions(papelizVaultId: string, vaultNoteRelativePath: string): Promise<PapelizSyncActionOutcome<PapelizSyncNoteVersionReading[]>>
  readSyncNoteVersionBytes(papelizVaultId: string, vaultNoteRelativePath: string, papelizSyncVaultVersionId: string): Promise<PapelizSyncActionOutcome<Uint8Array>>
  // Writes that version back as the newest, on every device.
  restoreSyncNoteVersion(papelizVaultId: string, vaultNoteRelativePath: string, papelizSyncVaultVersionId: string): Promise<PapelizSyncActionOutcome>
  // One old version, or all of them, on every device; the newest always stays (`not-found` for it, or
  // for a version no longer kept).
  deleteSyncNoteOldVersion(papelizVaultId: string, vaultNoteRelativePath: string, papelizSyncVaultVersionId: string): Promise<PapelizSyncActionOutcome<PapelizSyncOldVersionDeletionReading>>
  deleteSyncNoteOldVersions(papelizVaultId: string, vaultNoteRelativePath: string): Promise<PapelizSyncActionOutcome<PapelizSyncOldVersionDeletionReading>>
  // Free Up Space, for any synced vault on the account, open here or not, locked or not: every kept
  // version saved before this time, or every one but the newest when null. The reading deletes
  // nothing. Storage used goes down once Sync has cleared what no kept version still holds.
  readSyncVaultHistorySpace(papelizSyncVaultId: string, syncVaultHistoryDeletedBeforeTime: number | null): Promise<PapelizSyncActionOutcome<PapelizSyncVaultHistoryDeletionReading>>
  deleteSyncVaultHistory(papelizSyncVaultId: string, syncVaultHistoryDeletedBeforeTime: number | null): Promise<PapelizSyncActionOutcome<PapelizSyncVaultHistoryDeletionReading>>
}
