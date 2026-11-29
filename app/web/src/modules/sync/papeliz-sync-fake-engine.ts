import type {
  PapelizSyncAccountReading,
  PapelizSyncAccountVaultReading,
  PapelizSyncActionFailureKind,
  PapelizSyncActionOutcome,
  PapelizSyncBillingPeriod,
  PapelizSyncDeviceReading,
  PapelizSyncEngine,
  PapelizSyncEngineEvent,
  PapelizSyncEnginePlatform,
  PapelizSyncEngineSnapshot,
  PapelizSyncHeldFileDamageKind,
  PapelizSyncHeldFileEvent,
  PapelizSyncHeldFileOutcome,
  PapelizSyncLinkedLocalVaultReading,
  PapelizSyncLocalVaultFiles,
  PapelizSyncLocalVaultReading,
  PapelizSyncNoteClashSettlement,
  PapelizSyncNoteClashSettlementReading,
  PapelizSyncNoteClashSummary,
  PapelizSyncNoteClashTexts,
  PapelizSyncNoteVersionReading,
  PapelizSyncOldVersionDeletionReading,
  PapelizSyncOpenLocalVault,
  PapelizSyncPaidPlanName,
  PapelizSyncPlanChangeKind,
  PapelizSyncPlanChangeReading,
  PapelizSyncPlanName,
  PapelizSyncPlanOfferReading,
  PapelizSyncSignInAttempt,
  PapelizSyncSignInOptions,
  PapelizSyncSignInOutcome,
  PapelizSyncStatusReading,
  PapelizSyncStoragePlace,
  PapelizSyncSubscriptionState,
  PapelizSyncVaultEncryptionChoice,
  PapelizSyncVaultEncryptionKind,
  PapelizSyncVaultHistoryDeletionReading,
  PapelizSyncVaultHistoryVersionReading,
  PapelizSyncVaultLockState,
  PapelizSyncVaultSyncMode,
  PapelizSyncVisiblePlanLimits,
  PapelizSyncWhatSyncsChoices,
} from './papeliz-sync-engine-contract'
import { papelizSyncUnlimitedConnectedDeviceLimit, readPapelizSyncPlanChangeDirection } from './papeliz-sync-engine-contract'
import { formatPapelizSyncPriceInMinorUnits, isPapelizSyncPassphraseLongEnough } from './papeliz-sync-screen-words'
import { isVaultRelativePathInsideFolder, papelizVaultSettingsFolderName } from '../vault/papeliz-vault-relative-paths'

// A stand-in for the Papeliz Sync engine that keeps everything in memory and talks to no server,
// for the screens' tests and for the dev server's switch (papeliz-sync-engine-store.ts, dev builds
// only). Each scenario starts the fake in one of the states the Sync and Account pages show. Its
// prices are the real price table's, in US dollars, so its screens read as the app's do.

export type PapelizSyncFakeEngineScenario =
  | 'signed-out'
  | 'not-subscribed'
  // Subscribed, and no vault syncs yet: the open vault waits for Turn on Sync.
  | 'nothing-synced-yet'
  // The open vault syncs End-to-end, and this device lost its key: its passphrase opens it again.
  | 'locked'
  | 'on'
  | 'paused-on-this-device'
  | 'over-storage'
  // A plan that ended two days ago: the synced copy is read-only for 28 more days, then kept until day 88.
  | 'subscription-ended'
  // A plan that ended 32 days ago: past its read-only end, the synced copy is kept until day 58, then
  // deleted.
  | 'subscription-held'
  // An ended plan's synced copy, deleted three days ago at its day: the account is back on Free with no
  // subscription, and no vault here links to Sync any more.
  | 'synced-copy-deleted'
  | 'to-settle'
  // The same with three notes in conflict: "Welcome", "Launch Plan" and "Reading List".
  | 'to-settle-three'
  // The open vault syncs only when Sync Now is pressed, and has 3 changes waiting for it.
  | 'only-when-pressed'
  // The open vault waits past a hidden limit for a minute and a half, as if the plan's syncs were used
  // up; the screens say only that it syncs soon.
  | 'syncing-soon'
  // The open vault syncs, and most of its files went missing on this device while it was closed: its
  // status reads `files-missing` until Download them again or They were deleted.
  | 'files-missing'
  // A new device: signed out, and once signed in, three synced vaults on the account and none of them
  // here (the start screen's Synced Vaults page). "Research notes" is End-to-end, so it asks its
  // passphrase before downloading; "Work" and "Recipes" are Standard.
  | 'new-device'
  // Signed in with the same three vaults; a download stops halfway once, as if the connection
  // dropped, and goes on when tried again.
  | 'download-stops'
  // Signed in to an account a chargeback closed two days ago: the open vault reads as closed, every
  // call is refused with `account-banned`, and only Sign out works.
  | 'account-banned'
  // Signed out, and every sign-in comes back refused by the sign-in page, as the engine reports it.
  | 'sign-in-refused'
  // Signed out on a Free account whose two devices are signed in elsewhere: every sign-in comes back
  // refused at the plan's devices, naming "Work Laptop" and a browser, until one is swapped for this one.
  | 'device-limit-reached'

export const papelizSyncFakeEngineScenarios: readonly PapelizSyncFakeEngineScenario[] = [
  'signed-out',
  'not-subscribed',
  'nothing-synced-yet',
  'locked',
  'on',
  'paused-on-this-device',
  'over-storage',
  'subscription-ended',
  'subscription-held',
  'synced-copy-deleted',
  'to-settle',
  'to-settle-three',
  'only-when-pressed',
  'syncing-soon',
  'files-missing',
  'new-device',
  'download-stops',
  'account-banned',
  'sign-in-refused',
  'device-limit-reached',
]

// The handles the fake's `device-limit-reached` scenario names its two devices by.
export const papelizSyncFakeEngineWorkLaptopSwapHandle = 'fake-work-laptop-handle'
export const papelizSyncFakeEngineBrowserSwapHandle = 'fake-browser-handle-0000'

// How the fake's `device-limit-reached` scenario ends a sign-in: Free's two devices, "Work Laptop" (synced 5
// minutes ago) and an unnamed browser (2 days ago), with a swap that ends 10 minutes on.
export function buildPapelizSyncFakeEngineDeviceLimitOutcome(fakeNowAt: number): PapelizSyncSignInOutcome {
  return {
    syncSignInOutcome: 'device-limit-reached',
    syncDeviceLimit: {
      syncDeviceLimitSignedInDevices: [
        { papelizSyncDeviceSwapHandle: papelizSyncFakeEngineWorkLaptopSwapHandle, syncDevicePlatform: 'desktop', syncDeviceName: 'Work Laptop', syncDeviceLastSeenAt: fakeNowAt - 5 * 60_000 },
        { papelizSyncDeviceSwapHandle: papelizSyncFakeEngineBrowserSwapHandle, syncDevicePlatform: 'web', syncDeviceName: null, syncDeviceLastSeenAt: fakeNowAt - 2 * papelizSyncFakeEngineDayMilliseconds },
      ],
      syncDeviceSwapExpiresAt: fakeNowAt + 10 * 60_000,
    },
  }
}

// How the fake's `sign-in-refused` scenario ends a sign-in.
export const papelizSyncFakeEngineRefusedSignInOutcome: PapelizSyncSignInOutcome = {
  syncSignInOutcome: 'failed',
  syncSignInFailureMessage: 'The sign-in page refused the sign-in.',
  syncSignInFailureReason: 'refused',
}

export function isPapelizSyncFakeEngineScenario(fakeEngineScenarioText: string): fakeEngineScenarioText is PapelizSyncFakeEngineScenario {
  return (papelizSyncFakeEngineScenarios as readonly string[]).includes(fakeEngineScenarioText)
}

// The passphrase of every End-to-end vault the fake starts with.
export const papelizSyncFakeEngineVaultPassphrase = 'papeliz fake passphrase'
// The fake's prices in US cents: the real price table's (sync-protocol's papeliz-sync-plan-prices.ts), copied here
// because the app doesn't import the protocol. Its price text is written from these numbers, so the two agree ("$16").
export const papelizSyncFakeEngineCurrencyCode = 'USD'
const papelizSyncFakeEnginePriceInMinorUnits: Readonly<Record<PapelizSyncPaidPlanName, Readonly<Record<PapelizSyncBillingPeriod, number>>>> = {
  standard: { monthly: 500, yearly: 4800 },
  plus: { monthly: 1000, yearly: 9600 },
  pro: { monthly: 2000, yearly: 19_200 },
}

// The scenarios where this device already syncs whatever vault it opens (Standard, or End-to-end and
// locked); the others sync only what is turned on or downloaded.
const papelizSyncFakeEngineScenariosSyncingEveryOpenVault: ReadonlySet<PapelizSyncFakeEngineScenario> = new Set([
  'locked',
  'on',
  'paused-on-this-device',
  'over-storage',
  'subscription-ended',
  'subscription-held',
  'to-settle',
  'to-settle-three',
  'only-when-pressed',
  'syncing-soon',
  'files-missing',
  'account-banned',
])

// What a one-file delete rebuilds of a 10,000-file vault's master file, in bytes.
const papelizSyncFakeEngineDeletePagesByteLength = 4_955

// The files the `files-missing` scenario's open vault is missing here.
const papelizSyncFakeEngineMissingFileCount = 14

const papelizSyncFakeEngineAccountId = 'pzacct_apac_aaaaaaaaaaaaaaaaaaaaaaaaaa'
const papelizSyncFakeEngineThisDeviceId = 'pzdev_aaaaaaaaaaaaaaaaaaaaaaaaaa'
// The other devices with a version in the `to-settle` scenario's note conflict.
const papelizSyncFakeEnginePhoneVersionId = 'pzdev_bbbbbbbbbbbbbbbbbbbbbbbbbb'
const papelizSyncFakeEngineWorkLaptopVersionId = 'pzdev_cccccccccccccccccccccccccc'
const papelizSyncFakeEngineFreshSignInMilliseconds = 10 * 60_000

const papelizSyncFakeEnginePlanLimits: Record<PapelizSyncPlanName, PapelizSyncVisiblePlanLimits> = {
  free: {
    syncStorageByteLimit: 10e6,
    syncedVaultLimit: 1,
    syncFilesPerVaultLimit: 10_000,
    syncLargestFileByteLimit: 5e6,
    syncNoteHistoryMonthCount: 0,
    syncNoteHistoryDayCount: 7,
    syncAttachmentHistoryDayCount: 7,
    syncConnectedDeviceLimit: 2,
  },
  standard: {
    syncStorageByteLimit: 10e9,
    syncedVaultLimit: 5,
    syncFilesPerVaultLimit: 100_000,
    syncLargestFileByteLimit: 50e6,
    syncNoteHistoryMonthCount: 1,
    syncNoteHistoryDayCount: 30,
    syncAttachmentHistoryDayCount: 14,
    syncConnectedDeviceLimit: papelizSyncUnlimitedConnectedDeviceLimit,
  },
  plus: {
    syncStorageByteLimit: 100e9,
    syncedVaultLimit: 20,
    syncFilesPerVaultLimit: 250_000,
    syncLargestFileByteLimit: 1e9,
    syncNoteHistoryMonthCount: 12,
    syncNoteHistoryDayCount: 360,
    syncAttachmentHistoryDayCount: 14,
    syncConnectedDeviceLimit: papelizSyncUnlimitedConnectedDeviceLimit,
  },
  pro: {
    syncStorageByteLimit: 250e9,
    syncedVaultLimit: 100,
    syncFilesPerVaultLimit: 500_000,
    syncLargestFileByteLimit: 2e9,
    syncNoteHistoryMonthCount: 12,
    syncNoteHistoryDayCount: 360,
    syncAttachmentHistoryDayCount: 14,
    syncConnectedDeviceLimit: papelizSyncUnlimitedConnectedDeviceLimit,
  },
}

// How long `syncing-soon` waits past the hidden limit.
const papelizSyncFakeEngineSyncingSoonMilliseconds = 90_000
// The changes `only-when-pressed` starts with, waiting for Sync Now.
const papelizSyncFakeEngineWaitingForSyncNowFileCount = 3

const papelizSyncFakeEngineHourMilliseconds = 60 * 60_000
const papelizSyncFakeEngineDayMilliseconds = 24 * papelizSyncFakeEngineHourMilliseconds

// A kept version of a vault as the fake holds it: the reading, and the storage deleting it frees.
interface PapelizSyncFakeVaultHistoryVersion {
  vaultHistoryVersion: PapelizSyncVaultHistoryVersionReading
  fakeFreedStoredByteLength: number
}

// How long ago each of a vault's first kept versions was saved, newest first, as the thinning keeps
// them: today's syncs, two a day for the week before, one every 3 days to two months, then one every
// 23 days. The plan's history cuts the oldest off.
const papelizSyncFakeEngineVaultHistoryAges: readonly number[] = [
  6 * 60_000,
  48 * 60_000,
  3 * papelizSyncFakeEngineHourMilliseconds + 10 * 60_000,
  6 * papelizSyncFakeEngineHourMilliseconds + 40 * 60_000,
  ...[1, 2, 3, 4, 5, 6].flatMap((dayCount) => [
    dayCount * papelizSyncFakeEngineDayMilliseconds + 2 * papelizSyncFakeEngineHourMilliseconds,
    dayCount * papelizSyncFakeEngineDayMilliseconds + 7 * papelizSyncFakeEngineHourMilliseconds,
  ]),
  ...Array.from({ length: 18 }, (_unused, ageIndex) => (7 + 3 * ageIndex) * papelizSyncFakeEngineDayMilliseconds + 5 * papelizSyncFakeEngineHourMilliseconds),
  ...Array.from({ length: 15 }, (_unused, ageIndex) => (64 + 23 * ageIndex) * papelizSyncFakeEngineDayMilliseconds + 3 * papelizSyncFakeEngineHourMilliseconds),
]

const papelizSyncFakeEngineOtherDeviceNames: readonly string[] = ['Laptop', 'Phone', 'Desktop']

// A synced vault's first kept versions, from when the fake started, so every read lists the same ones.
// An End-to-end vault locked here can't say what each sync changed.
function buildPapelizSyncFakeVaultHistoryVersions(papelizSyncVaultId: string, fakeEngineStartedAt: number, isChangedFileCountReadable: boolean): PapelizSyncFakeVaultHistoryVersion[] {
  return papelizSyncFakeEngineVaultHistoryAges.map((vaultHistoryAge, vaultHistoryIndex) => ({
    vaultHistoryVersion: {
      papelizSyncVaultVersionId: `${papelizSyncVaultId}:v${papelizSyncFakeEngineVaultHistoryAges.length - vaultHistoryIndex}`,
      syncVaultVersionSavedAt: fakeEngineStartedAt - vaultHistoryAge,
      syncVaultVersionDeviceName: papelizSyncFakeEngineOtherDeviceNames[vaultHistoryIndex % papelizSyncFakeEngineOtherDeviceNames.length] ?? null,
      isSyncVaultVersionFromThisDevice: false,
      syncVaultVersionChangedFileCount: isChangedFileCountReadable ? ((vaultHistoryIndex * 7) % 9) + 1 : null,
      syncVaultVersionRestoredFromSavedAt: null,
    },
    fakeFreedStoredByteLength: (((vaultHistoryIndex * 37) % 23) + 4) * 130_000,
  }))
}

// A note's old versions as the fake holds them: which of the vault's first versions it changed in.
const papelizSyncFakeEngineNoteVersionHistoryIndexes: readonly number[] = [0, 2, 5]
const papelizSyncFakeEngineNoteVersionByteLengths: readonly number[] = [2048, 2048, 1024]

export interface PapelizSyncFakeEngineOptions {
  fakeEngineScenario: PapelizSyncFakeEngineScenario
  // How long each call takes, so the screens' waiting states can be seen. 0 in tests.
  fakeCallDelayMilliseconds?: number
  // In the dev server the sign-in page and the checkout "finish" by themselves after this long; tests
  // finish them with finishFakeSyncSignIn and finishFakeSyncCheckout. Null: never by themselves.
  fakeOtherTabFinishMilliseconds?: number | null
  fakeCurrentTime?: () => number
  // Where the fake keeps its sign-in, the End-to-end vaults it unlocked and its linked vaults between
  // page loads, as a real engine keeps them on the device: the tab's session storage in the dev
  // server, nothing in tests unless a test passes its own.
  fakeEngineKeptStateStorage?: Pick<Storage, 'getItem' | 'setItem'> | null
}

// The dev server's tab keeps the fake's device state, so a reload shows what a real engine would
// remember: the start screen's "Synced" rows, and a first download picking up where it was.
function readPapelizSyncFakeEngineDevServerStorage(): Pick<Storage, 'getItem' | 'setItem'> | null {
  if (import.meta.env.MODE === 'test' || typeof sessionStorage === 'undefined') return null
  return sessionStorage
}

const papelizSyncFakeEngineKeptStateStorageKeyPrefix = 'papeliz:sync-dev-fake-engine-kept-state:v2:'

// A linked vault as the fake keeps it; the counts are set while its first download is unfinished.
interface PapelizSyncFakeKeptLinkedVault {
  papelizVaultId: string
  papelizSyncVaultId: string
  syncVaultEncryptionKind: PapelizSyncVaultEncryptionKind
  syncTransferredFileCount: number | null
  syncTransferFileCount: number | null
  syncTransferredByteCount?: number | null
  syncTransferByteCount?: number | null
}

interface PapelizSyncFakeEngineKeptState {
  isFakeSignedIn: boolean
  // The End-to-end vaults whose key this device holds.
  fakeUnlockedSyncVaultIds: string[]
  isFakeDownloadStopUsed: boolean
  fakeKeptLinkedVaults: PapelizSyncFakeKeptLinkedVault[]
}

function readPapelizSyncFakeEngineKeptState(
  fakeEngineKeptStateStorage: Pick<Storage, 'getItem' | 'setItem'> | null,
  fakeEngineScenario: PapelizSyncFakeEngineScenario,
): PapelizSyncFakeEngineKeptState | null {
  try {
    const keptStateText = fakeEngineKeptStateStorage?.getItem(`${papelizSyncFakeEngineKeptStateStorageKeyPrefix}${fakeEngineScenario}`) ?? null
    return keptStateText === null ? null : (JSON.parse(keptStateText) as PapelizSyncFakeEngineKeptState)
  } catch {
    return null
  }
}

interface PapelizSyncFakeAttachedVault {
  papelizVaultId: string
  papelizVaultDisplayName: string
  syncLocalVaultFiles: PapelizSyncLocalVaultFiles
}

// A synced vault on the fake account that no vault on this device syncs with yet. A download writes
// its few notes into the vault, through the vault's own files, as the real engine writes every file.
interface PapelizSyncFakeAccountOnlyVault {
  papelizSyncVaultId: string
  syncVaultName: string
  syncVaultEncryptionKind: PapelizSyncVaultEncryptionKind
  syncVaultFileCount: number
  syncVaultStoredByteLength: number
  syncVaultCreatedDaysAgo: number
  syncVaultFakeNoteTextsByRelativePath: Readonly<Record<string, string>>
}

const papelizSyncFakeEngineNewDeviceAccountVaults: readonly PapelizSyncFakeAccountOnlyVault[] = [
  {
    papelizSyncVaultId: 'pzvault_dddddddddddddddddddddddddd',
    syncVaultName: 'Research notes',
    syncVaultEncryptionKind: 'end-to-end',
    syncVaultFileCount: 1482,
    syncVaultStoredByteLength: 310e6,
    syncVaultCreatedDaysAgo: 60,
    syncVaultFakeNoteTextsByRelativePath: {
      'Reading list.md': '# Reading list\n\n- [[Sources/Interviews]]\n',
      'Sources/Interviews.md': '# Interviews\n\nDownloaded by the fake engine.\n',
    },
  },
  {
    papelizSyncVaultId: 'pzvault_eeeeeeeeeeeeeeeeeeeeeeeeee',
    syncVaultName: 'Work',
    syncVaultEncryptionKind: 'standard',
    syncVaultFileCount: 2140,
    syncVaultStoredByteLength: 1.2e9,
    syncVaultCreatedDaysAgo: 45,
    syncVaultFakeNoteTextsByRelativePath: {
      'Projects/Launch plan.md': '# Launch plan\n\nDownloaded by the fake engine.\n',
      'Meetings/Weekly.md': '# Weekly\n\nDownloaded by the fake engine.\n',
    },
  },
  {
    papelizSyncVaultId: 'pzvault_ffffffffffffffffffffffffff',
    syncVaultName: 'Recipes',
    syncVaultEncryptionKind: 'standard',
    syncVaultFileCount: 64,
    syncVaultStoredByteLength: 3.1e6,
    syncVaultCreatedDaysAgo: 12,
    syncVaultFakeNoteTextsByRelativePath: {
      'Breakfast/Pancakes.md': '# Pancakes\n\nDownloaded by the fake engine.\n',
      'Dinner/Adobo.md': '# Adobo\n\nDownloaded by the fake engine.\n',
    },
  },
]

// The locked scenario's account has one more End-to-end vault, not on this device. Its name is its own,
// so it isn't mistaken for a new device's vault downloaded here before and opened.
const papelizSyncFakeEngineLockedScenarioAccountVault: PapelizSyncFakeAccountOnlyVault = {
  papelizSyncVaultId: 'pzvault_gggggggggggggggggggggggggg',
  syncVaultName: 'Travel journal',
  syncVaultEncryptionKind: 'end-to-end',
  syncVaultFileCount: 318,
  syncVaultStoredByteLength: 96e6,
  syncVaultCreatedDaysAgo: 90,
  syncVaultFakeNoteTextsByRelativePath: {
    'Lisbon.md': '# Lisbon\n\nDownloaded by the fake engine.\n',
  },
}

function listPapelizSyncFakeAccountOnlyVaults(fakeEngineScenario: PapelizSyncFakeEngineScenario): PapelizSyncFakeAccountOnlyVault[] {
  if (fakeEngineScenario === 'new-device' || fakeEngineScenario === 'download-stops') return [...papelizSyncFakeEngineNewDeviceAccountVaults]
  if (fakeEngineScenario === 'locked') return [papelizSyncFakeEngineLockedScenarioAccountVault]
  return []
}

// The plan a signed-in scenario starts on: none for `not-subscribed`, Free once an ended plan's copy was
// deleted, Plus otherwise.
function readPapelizSyncFakeEngineStartingPlanName(fakeEngineScenario: PapelizSyncFakeEngineScenario): PapelizSyncPlanName | null {
  if (fakeEngineScenario === 'not-subscribed') return null
  return fakeEngineScenario === 'synced-copy-deleted' ? 'free' : 'plus'
}

function readPapelizSyncFakeEngineSubscriptionState(fakeEngineScenario: PapelizSyncFakeEngineScenario, syncPlanName: PapelizSyncPlanName | null): PapelizSyncSubscriptionState {
  if (syncPlanName === null || fakeEngineScenario === 'synced-copy-deleted') return 'not-subscribed'
  if (fakeEngineScenario === 'subscription-ended') return 'ended-read-only'
  return fakeEngineScenario === 'subscription-held' ? 'ended-held' : 'active'
}

// An ended plan's days, as the service gives them: when it ended, until when its synced copy can be
// read, and when it's deleted (or, once deleted, when it was).
function readPapelizSyncFakeEngineEndedPlanDates(
  fakeEngineScenario: PapelizSyncFakeEngineScenario,
  currentTime: number,
): Pick<PapelizSyncAccountReading, 'syncSubscriptionEndsAt' | 'syncReadOnlyUntil' | 'syncSyncedCopyDeletedAt'> {
  const daysFromNow = (dayCount: number) => currentTime + dayCount * papelizSyncFakeEngineDayMilliseconds
  if (fakeEngineScenario === 'subscription-ended') return { syncSubscriptionEndsAt: daysFromNow(-2), syncReadOnlyUntil: daysFromNow(28), syncSyncedCopyDeletedAt: daysFromNow(88) }
  if (fakeEngineScenario === 'subscription-held') return { syncSubscriptionEndsAt: daysFromNow(-32), syncReadOnlyUntil: daysFromNow(-2), syncSyncedCopyDeletedAt: daysFromNow(58) }
  if (fakeEngineScenario === 'synced-copy-deleted') return { syncSubscriptionEndsAt: null, syncReadOnlyUntil: null, syncSyncedCopyDeletedAt: daysFromNow(-3) }
  return { syncSubscriptionEndsAt: null, syncReadOnlyUntil: null, syncSyncedCopyDeletedAt: null }
}

// Read-only or held: nothing goes up, and Sync Now and restores are refused.
function isPapelizSyncFakeEngineSubscriptionEnded(syncAccount: PapelizSyncAccountReading | null): boolean {
  return syncAccount?.syncSubscriptionState === 'ended-read-only' || syncAccount?.syncSubscriptionState === 'ended-held'
}

function isPapelizSyncFakeNewDeviceScenario(fakeEngineScenario: PapelizSyncFakeEngineScenario): boolean {
  return fakeEngineScenario === 'new-device' || fakeEngineScenario === 'download-stops'
}

function createFakeDoneOutcome<SyncActionDoneValue>(syncActionDoneValue: SyncActionDoneValue): PapelizSyncActionOutcome<SyncActionDoneValue> {
  return { syncActionOutcome: 'done', syncActionDoneValue }
}

function createFakeFailedOutcome<SyncActionDoneValue>(syncActionFailureKind: PapelizSyncActionFailureKind): PapelizSyncActionOutcome<SyncActionDoneValue> {
  return { syncActionOutcome: 'failed', syncActionFailureKind, syncActionFailureMessage: `Fake engine: ${syncActionFailureKind}`, syncRetryAt: null }
}

// The new device's synced vaults as the account lists them, for the Synced Vaults page's previewer:
// none of them on this device (the End-to-end one locked), or every one of them.
export function listPapelizSyncFakeNewDeviceAccountVaultReadings(currentTime: number, isEveryFakeVaultOnThisDevice: boolean): PapelizSyncAccountVaultReading[] {
  return papelizSyncFakeEngineNewDeviceAccountVaults.map((fakeAccountOnlyVault) => ({
    papelizSyncVaultId: fakeAccountOnlyVault.papelizSyncVaultId,
    syncVaultName: fakeAccountOnlyVault.syncVaultName,
    syncVaultEncryptionKind: fakeAccountOnlyVault.syncVaultEncryptionKind,
    syncVaultLockState: isEveryFakeVaultOnThisDevice || fakeAccountOnlyVault.syncVaultEncryptionKind === 'standard' ? 'unlocked' : 'locked',
    syncVaultFileCount: fakeAccountOnlyVault.syncVaultFileCount,
    syncVaultStoredByteLength: fakeAccountOnlyVault.syncVaultStoredByteLength,
    syncVaultCreatedAt: currentTime - fakeAccountOnlyVault.syncVaultCreatedDaysAgo * 24 * 60 * 60_000,
    papelizVaultIdOnThisDevice: isEveryFakeVaultOnThisDevice ? `${fakeAccountOnlyVault.papelizSyncVaultId}-on-this-device` : null,
  }))
}

export class PapelizSyncFakeEngine implements PapelizSyncEngine {
  // Every call, in order, so tests can check what the screens asked for (and what they didn't).
  readonly fakeEngineCallNames: string[] = []
  readonly fakeReportedSyncVaultFileSaves: Array<{ papelizVaultId: string; vaultFileRelativePath: string }> = []
  readonly fakeReportedSyncVaultNoteLeaves: Array<{ papelizVaultId: string; vaultNoteRelativePath: string }> = []
  readonly fakeReportedSyncVaultEntryRenames: Array<{ papelizVaultId: string; fromVaultEntryRelativePath: string; toVaultEntryRelativePath: string }> = []
  readonly fakeReportedSyncVaultEntryTrashMoves: Array<{ papelizVaultId: string; vaultEntryRelativePath: string; vaultTrashRelativePath: string }> = []
  fakeStartedSyncEnginePlatform: PapelizSyncEnginePlatform | null = null
  fakeLastSignInOptions: PapelizSyncSignInOptions | null = null

  private fakeEngineSnapshot: PapelizSyncEngineSnapshot
  private readonly fakeSnapshotListeners = new Set<() => void>()
  private readonly fakeEventListeners = new Set<(syncEngineEvent: PapelizSyncEngineEvent) => void>()
  private readonly fakeCallDelayMilliseconds: number
  private readonly fakeOtherTabFinishMilliseconds: number | null
  private readonly fakeCurrentTime: () => number
  private readonly fakeEngineScenario: PapelizSyncFakeEngineScenario
  private readonly fakeAttachedVaultsById = new Map<string, PapelizSyncFakeAttachedVault>()
  // Each synced vault's kind and, for End-to-end, its passphrase, by its synced vault; the account's
  // own vaults read theirs from the list when they aren't here.
  private readonly fakeVaultEncryptionKindsBySyncVaultId = new Map<string, PapelizSyncVaultEncryptionKind>()
  private readonly fakeVaultPassphrasesBySyncVaultId = new Map<string, string>()
  // The End-to-end vaults whose key this device holds; a Standard vault's key always comes when needed.
  private readonly fakeUnlockedSyncVaultIds = new Set<string>()
  private fakeSignedInAt: number
  private fakePendingSignIn: { resolveSignIn: (signInOutcome: PapelizSyncSignInOutcome) => void } | null = null
  // The swap a sign-in refused at the plan's devices left, as the engine keeps it: used once.
  private fakeHeldDeviceSwap: { fakeDeviceSwapHandles: string[]; fakeDeviceSwapExpiresAt: number } | null = null
  private fakePendingCheckoutPlanName: PapelizSyncPlanName | null = null
  private fakePendingCheckoutBillingPeriod: PapelizSyncBillingPeriod = 'monthly'
  private fakeThisDeviceName: string | null = null
  // Files missing on this device, by the synced vault: held until Download them again or They were deleted.
  private readonly fakeMissingFileCountsBySyncVaultId = new Map<string, number>()
  private fakeRemovedDeviceIds = new Set<string>()
  // Each attached vault's sync mode, and the changes waiting for Sync Now in `when-pressed` mode.
  private readonly fakeSyncVaultSyncModesByVaultId = new Map<string, PapelizSyncVaultSyncMode>()
  private readonly fakeWaitingForSyncNowFileCountsByVaultId = new Map<string, number>()
  // When Sync Now last went, by its synced vault: it syncs even when nothing changed.
  private readonly fakeSyncNowAtsBySyncVaultId = new Map<string, number>()
  // The `over-storage` scenario's vaults whose delete landed at full storage: they show synced, the
  // account stays over its storage, and the next save waits again.
  private readonly fakeOverStorageDeleteLandedSyncVaultIds = new Set<string>()
  // `syncing-soon` waits past the hidden limit until then.
  private readonly fakeSyncingSoonUntil: number
  // Version history: when the fake started (its first versions count back from then), the versions
  // added since (Sync Now, restores), newest first, and how far back Free Up Space deleted (Infinity:
  // every version but the newest), each by its synced vault.
  private readonly fakeEngineStartedAt: number
  private readonly fakeAddedVaultHistoryVersionsBySyncVaultId = new Map<string, PapelizSyncFakeVaultHistoryVersion[]>()
  private readonly fakeVaultHistoryDeletedBeforeTimesBySyncVaultId = new Map<string, number>()
  private fakeAddedVaultHistoryVersionCount = 0
  // A note's old versions: those deleted, and those a restore added, newest first, by vault and path.
  private readonly fakeDeletedNoteVersionIdsByNoteKey = new Map<string, Set<string>>()
  private readonly fakeAddedNoteVersionsByNoteKey = new Map<string, PapelizSyncNoteVersionReading[]>()
  private readonly fakeAccountOnlyVaults: PapelizSyncFakeAccountOnlyVault[]
  // A synced vault downloaded here, by its synced vault: the vault on this device that syncs with it.
  private readonly fakeDownloadedPapelizVaultIdsBySyncVaultId = new Map<string, string>()
  // `download-stops` stops one download halfway, once.
  private isFakeDownloadStopUsed = false
  private readonly fakeEngineKeptStateStorage: Pick<Storage, 'getItem' | 'setItem'> | null
  // Linked vaults kept from the last page load that haven't been attached since.
  private readonly fakeKeptLinkedVaultsById = new Map<string, PapelizSyncFakeKeptLinkedVault>()
  // Each vault's name as it was last attached, for the account's list once it's detached.
  private readonly fakeVaultDisplayNamesByVaultId = new Map<string, string>()

  constructor({
    fakeEngineScenario,
    fakeCallDelayMilliseconds = 0,
    fakeOtherTabFinishMilliseconds = null,
    fakeCurrentTime = () => Date.now(),
    fakeEngineKeptStateStorage = readPapelizSyncFakeEngineDevServerStorage(),
  }: PapelizSyncFakeEngineOptions) {
    this.fakeEngineScenario = fakeEngineScenario
    this.fakeCallDelayMilliseconds = fakeCallDelayMilliseconds
    this.fakeOtherTabFinishMilliseconds = fakeOtherTabFinishMilliseconds
    this.fakeCurrentTime = fakeCurrentTime
    this.fakeEngineKeptStateStorage = fakeEngineKeptStateStorage
    this.fakeEngineStartedAt = fakeCurrentTime()
    this.fakeSyncingSoonUntil = this.fakeEngineStartedAt + papelizSyncFakeEngineSyncingSoonMilliseconds
    this.fakeAccountOnlyVaults = listPapelizSyncFakeAccountOnlyVaults(fakeEngineScenario)
    const isSignedIn = fakeEngineScenario !== 'signed-out' && fakeEngineScenario !== 'new-device' && fakeEngineScenario !== 'sign-in-refused' && fakeEngineScenario !== 'device-limit-reached'
    // Long enough ago that changing a passphrase, Start over and Delete account ask to sign in again.
    this.fakeSignedInAt = fakeCurrentTime() - 2 * 60 * 60_000
    this.fakeEngineSnapshot = {
      syncSignIn: isSignedIn
        ? {
            syncSignInKind: 'signed-in',
            papelizSyncAccountId: papelizSyncFakeEngineAccountId,
            papelizSyncDeviceId: papelizSyncFakeEngineThisDeviceId,
            syncSignInEmailAddress: 'you@example.com',
            syncSignInMethod: 'google',
          }
        : { syncSignInKind: 'signed-out' },
      syncAccount: isSignedIn ? this.buildFakeAccountReading(readPapelizSyncFakeEngineStartingPlanName(fakeEngineScenario)) : null,
      isSyncPausedOnThisDevice: fakeEngineScenario === 'paused-on-this-device',
      syncWhatSyncsChoices: { isAttachmentSyncOn: true, isAssistantChatSyncOn: true, isAppSettingSyncOn: true },
      syncLocalVaults: [],
      syncLinkedLocalVaults: [],
      syncNoteClashesToSettle: [],
      syncAccountBan: fakeEngineScenario === 'account-banned' ? { syncAccountBannedAt: fakeCurrentTime() - 2 * papelizSyncFakeEngineDayMilliseconds } : null,
    }
    const fakeEngineKeptState = readPapelizSyncFakeEngineKeptState(fakeEngineKeptStateStorage, fakeEngineScenario)
    if (fakeEngineKeptState !== null) this.applyFakeEngineKeptState(fakeEngineKeptState)
  }

  // What the last page load kept: signed in or out, the vaults it unlocked, and its linked vaults.
  private applyFakeEngineKeptState(fakeEngineKeptState: PapelizSyncFakeEngineKeptState): void {
    this.isFakeDownloadStopUsed = fakeEngineKeptState.isFakeDownloadStopUsed
    for (const fakeKeptLinkedVault of fakeEngineKeptState.fakeKeptLinkedVaults) {
      this.fakeKeptLinkedVaultsById.set(fakeKeptLinkedVault.papelizVaultId, fakeKeptLinkedVault)
      this.fakeVaultEncryptionKindsBySyncVaultId.set(fakeKeptLinkedVault.papelizSyncVaultId, fakeKeptLinkedVault.syncVaultEncryptionKind)
      if (this.fakeAccountOnlyVaults.some((accountOnlyVault) => accountOnlyVault.papelizSyncVaultId === fakeKeptLinkedVault.papelizSyncVaultId)) {
        this.fakeDownloadedPapelizVaultIdsBySyncVaultId.set(fakeKeptLinkedVault.papelizSyncVaultId, fakeKeptLinkedVault.papelizVaultId)
      }
    }
    if (fakeEngineKeptState.isFakeSignedIn) for (const papelizSyncVaultId of fakeEngineKeptState.fakeUnlockedSyncVaultIds) this.fakeUnlockedSyncVaultIds.add(papelizSyncVaultId)
    this.fakeEngineSnapshot = fakeEngineKeptState.isFakeSignedIn
      ? {
          ...this.fakeEngineSnapshot,
          syncSignIn: {
            syncSignInKind: 'signed-in',
            papelizSyncAccountId: papelizSyncFakeEngineAccountId,
            papelizSyncDeviceId: papelizSyncFakeEngineThisDeviceId,
            syncSignInEmailAddress: 'you@example.com',
            syncSignInMethod: 'email-code',
          },
          // A new device signed in to an account that already has a plan.
          syncAccount: this.fakeEngineSnapshot.syncAccount ?? this.buildFakeAccountReading(isPapelizSyncFakeNewDeviceScenario(this.fakeEngineScenario) ? 'plus' : null),
        }
      : { ...this.fakeEngineSnapshot, syncSignIn: { syncSignInKind: 'signed-out' }, syncAccount: null, syncAccountBan: null }
    this.fakeEngineSnapshot = { ...this.fakeEngineSnapshot, syncLinkedLocalVaults: this.listFakeLinkedLocalVaults(this.fakeEngineSnapshot.syncLocalVaults) }
  }

  private readFakeVaultEncryptionKind(papelizSyncVaultId: string): PapelizSyncVaultEncryptionKind {
    return (
      this.fakeVaultEncryptionKindsBySyncVaultId.get(papelizSyncVaultId) ??
      this.fakeAccountOnlyVaults.find((accountOnlyVault) => accountOnlyVault.papelizSyncVaultId === papelizSyncVaultId)?.syncVaultEncryptionKind ??
      'standard'
    )
  }

  private readFakeVaultLockState(papelizSyncVaultId: string): PapelizSyncVaultLockState {
    return this.readFakeVaultEncryptionKind(papelizSyncVaultId) === 'standard' || this.fakeUnlockedSyncVaultIds.has(papelizSyncVaultId) ? 'unlocked' : 'locked'
  }

  private readFakeVaultPassphrase(papelizSyncVaultId: string): string {
    return this.fakeVaultPassphrasesBySyncVaultId.get(papelizSyncVaultId) ?? papelizSyncFakeEngineVaultPassphrase
  }

  // Every vault the fake syncs here, attached or not: its local vaults, and those kept from the last
  // page load that haven't been attached yet.
  private listFakeLinkedLocalVaults(syncLocalVaults: readonly PapelizSyncLocalVaultReading[]): PapelizSyncLinkedLocalVaultReading[] {
    const syncLinkedLocalVaults: PapelizSyncLinkedLocalVaultReading[] = syncLocalVaults.map((syncLocalVault) => ({
      papelizVaultId: syncLocalVault.papelizVaultId,
      papelizSyncVaultId: syncLocalVault.papelizSyncVaultId,
      syncVaultEncryptionKind: syncLocalVault.syncVaultEncryptionKind,
      syncVaultLockState: syncLocalVault.syncVaultLockState,
      isFirstDownloadUnfinished: syncLocalVault.syncVaultTransferProgress?.syncVaultTransferKind === 'first-download',
    }))
    for (const fakeKeptLinkedVault of this.fakeKeptLinkedVaultsById.values()) {
      if (syncLinkedLocalVaults.some((syncLinkedLocalVault) => syncLinkedLocalVault.papelizVaultId === fakeKeptLinkedVault.papelizVaultId)) continue
      syncLinkedLocalVaults.push({
        papelizVaultId: fakeKeptLinkedVault.papelizVaultId,
        papelizSyncVaultId: fakeKeptLinkedVault.papelizSyncVaultId,
        syncVaultEncryptionKind: fakeKeptLinkedVault.syncVaultEncryptionKind,
        syncVaultLockState: this.readFakeVaultLockState(fakeKeptLinkedVault.papelizSyncVaultId),
        isFirstDownloadUnfinished: fakeKeptLinkedVault.syncTransferFileCount !== null,
      })
    }
    return syncLinkedLocalVaults
  }

  private keepFakeEngineState(): void {
    if (this.fakeEngineKeptStateStorage === null) return
    const { syncLocalVaults, syncLinkedLocalVaults } = this.fakeEngineSnapshot
    const fakeKeptLinkedVaults = syncLinkedLocalVaults.map((syncLinkedLocalVault): PapelizSyncFakeKeptLinkedVault => {
      const syncVaultTransferProgress = syncLocalVaults.find((syncLocalVault) => syncLocalVault.papelizVaultId === syncLinkedLocalVault.papelizVaultId)?.syncVaultTransferProgress ?? null
      const fakeKeptLinkedVault = this.fakeKeptLinkedVaultsById.get(syncLinkedLocalVault.papelizVaultId)
      return {
        papelizVaultId: syncLinkedLocalVault.papelizVaultId,
        papelizSyncVaultId: syncLinkedLocalVault.papelizSyncVaultId,
        syncVaultEncryptionKind: syncLinkedLocalVault.syncVaultEncryptionKind,
        syncTransferredFileCount: syncLinkedLocalVault.isFirstDownloadUnfinished
          ? (syncVaultTransferProgress?.syncTransferredFileCount ?? fakeKeptLinkedVault?.syncTransferredFileCount ?? 0)
          : null,
        syncTransferFileCount: syncLinkedLocalVault.isFirstDownloadUnfinished ? (syncVaultTransferProgress?.syncTransferFileCount ?? fakeKeptLinkedVault?.syncTransferFileCount ?? 0) : null,
        syncTransferredByteCount: syncLinkedLocalVault.isFirstDownloadUnfinished
          ? (syncVaultTransferProgress?.syncTransferredByteCount ?? fakeKeptLinkedVault?.syncTransferredByteCount ?? null)
          : null,
        syncTransferByteCount: syncLinkedLocalVault.isFirstDownloadUnfinished
          ? (syncVaultTransferProgress?.syncTransferByteCount ?? fakeKeptLinkedVault?.syncTransferByteCount ?? null)
          : null,
      }
    })
    const fakeEngineKeptState: PapelizSyncFakeEngineKeptState = {
      isFakeSignedIn: this.isFakeSignedIn(),
      fakeUnlockedSyncVaultIds: [...this.fakeUnlockedSyncVaultIds],
      isFakeDownloadStopUsed: this.isFakeDownloadStopUsed,
      fakeKeptLinkedVaults,
    }
    try {
      this.fakeEngineKeptStateStorage.setItem(`${papelizSyncFakeEngineKeptStateStorageKeyPrefix}${this.fakeEngineScenario}`, JSON.stringify(fakeEngineKeptState))
    } catch {
      // Storage full or blocked: the next load starts from the scenario.
    }
  }

  private buildFakeAccountReading(syncPlanName: PapelizSyncPlanName | null): PapelizSyncAccountReading {
    const currentTime = this.fakeCurrentTime()
    const syncSubscriptionState = readPapelizSyncFakeEngineSubscriptionState(this.fakeEngineScenario, syncPlanName)
    const syncEndedPlanDates = readPapelizSyncFakeEngineEndedPlanDates(this.fakeEngineScenario, currentTime)
    const syncVisiblePlanLimits = syncPlanName === null ? null : papelizSyncFakeEnginePlanLimits[syncPlanName]
    return {
      papelizSyncAccountId: papelizSyncFakeEngineAccountId,
      papelizSyncStoragePlace: 'apac',
      syncPlanName,
      syncBillingPeriod: syncPlanName === null || syncPlanName === 'free' ? null : 'monthly',
      syncSubscriptionState,
      syncSubscriptionRenewsAt: syncSubscriptionState === 'active' ? currentTime + 30 * 24 * 60 * 60_000 : null,
      ...syncEndedPlanDates,
      syncVisiblePlanLimits,
      syncWaitingPlanDowngrade: null,
      syncStorageUsedByteLength:
        syncVisiblePlanLimits === null || this.fakeEngineScenario === 'synced-copy-deleted'
          ? 0
          : this.fakeEngineScenario === 'over-storage'
            ? syncVisiblePlanLimits.syncStorageByteLimit
            : 0.24 * syncVisiblePlanLimits.syncStorageByteLimit,
      // The account's own vaults; the ones synced here are counted as they're added.
      syncedVaultCount: this.fakeAccountOnlyVaults.length,
      isSyncAccountPaused: false,
      syncAccountReadAt: currentTime,
    }
  }

  // The account's synced vaults: those only on the account, and those synced here (a downloaded one
  // counts once).
  private countFakeSyncedVaults(): number {
    const accountOnlySyncVaultIds = new Set(this.fakeAccountOnlyVaults.map((accountOnlyVault) => accountOnlyVault.papelizSyncVaultId))
    return this.fakeAccountOnlyVaults.length + this.fakeEngineSnapshot.syncLocalVaults.filter((syncLocalVault) => !accountOnlySyncVaultIds.has(syncLocalVault.papelizSyncVaultId)).length
  }

  private async waitForFakeCall(fakeEngineCallName: string): Promise<void> {
    this.fakeEngineCallNames.push(fakeEngineCallName)
    if (this.fakeCallDelayMilliseconds > 0) await new Promise((resolveFakeDelay) => setTimeout(resolveFakeDelay, this.fakeCallDelayMilliseconds))
  }

  private changeFakeSnapshot(fakeSnapshotChange: Partial<PapelizSyncEngineSnapshot>): void {
    const nextFakeEngineSnapshot = { ...this.fakeEngineSnapshot, ...fakeSnapshotChange }
    this.fakeEngineSnapshot = { ...nextFakeEngineSnapshot, syncLinkedLocalVaults: this.listFakeLinkedLocalVaults(nextFakeEngineSnapshot.syncLocalVaults) }
    this.keepFakeEngineState()
    for (const fakeSnapshotListener of [...this.fakeSnapshotListeners]) fakeSnapshotListener()
  }

  private changeFakeAccount(fakeAccountChange: Partial<PapelizSyncAccountReading>): void {
    const syncAccount = this.fakeEngineSnapshot.syncAccount
    if (syncAccount === null) return
    this.changeFakeSnapshot({ syncAccount: { ...syncAccount, ...fakeAccountChange, syncAccountReadAt: this.fakeCurrentTime() } })
  }

  private isFakeSignedIn(): boolean {
    return this.fakeEngineSnapshot.syncSignIn.syncSignInKind === 'signed-in'
  }

  // Signed in to a closed account: every call but Sign out is refused.
  private isFakeAccountBanned(): boolean {
    return this.isFakeSignedIn() && (this.fakeEngineSnapshot.syncAccountBan ?? null) !== null
  }

  // The status a vault shows once the fake syncs it, following the scenario. The vault here is passed
  // while it's being added, before the snapshot lists it.
  private readFakeSteadySyncVaultStatus(papelizSyncVaultId: string, papelizVaultIdHere: string | null = null): PapelizSyncStatusReading {
    const currentTime = this.fakeCurrentTime()
    if (!this.isFakeSignedIn()) return { syncStatusKind: 'signed-out' }
    if (this.isFakeAccountBanned()) return { syncStatusKind: 'account-banned' }
    if (this.readFakeVaultLockState(papelizSyncVaultId) === 'locked') return { syncStatusKind: 'locked' }
    if (this.fakeEngineSnapshot.isSyncPausedOnThisDevice) return { syncStatusKind: 'paused-on-this-device', syncWaitingFileCount: 2 }
    const fakeMissingFileCount = this.fakeMissingFileCountsBySyncVaultId.get(papelizSyncVaultId) ?? 0
    if (fakeMissingFileCount > 0) return { syncStatusKind: 'files-missing', syncMissingFileCount: fakeMissingFileCount }
    if (isPapelizSyncFakeEngineSubscriptionEnded(this.fakeEngineSnapshot.syncAccount)) {
      return { syncStatusKind: 'subscription-ended', syncReadOnlyUntil: this.fakeEngineSnapshot.syncAccount?.syncReadOnlyUntil ?? null }
    }
    // Storage full until old versions are deleted to make room.
    const fakeSyncAccount = this.fakeEngineSnapshot.syncAccount
    if (
      this.fakeEngineScenario === 'over-storage' &&
      fakeSyncAccount?.syncVisiblePlanLimits != null &&
      fakeSyncAccount.syncStorageUsedByteLength >= fakeSyncAccount.syncVisiblePlanLimits.syncStorageByteLimit &&
      !this.fakeOverStorageDeleteLandedSyncVaultIds.has(papelizSyncVaultId)
    ) {
      return { syncStatusKind: 'waiting', syncWaitingFileCount: 3, syncWaitingReason: 'over-storage', syncResumesAt: null }
    }
    if (this.fakeEngineSnapshot.syncNoteClashesToSettle.length > 0) {
      return { syncStatusKind: 'to-settle', syncClashToSettleCount: this.fakeEngineSnapshot.syncNoteClashesToSettle.length }
    }
    if (this.fakeEngineScenario === 'syncing-soon' && currentTime < this.fakeSyncingSoonUntil) {
      return { syncStatusKind: 'waiting', syncWaitingFileCount: 2, syncWaitingReason: 'limit-reached', syncResumesAt: this.fakeSyncingSoonUntil }
    }
    const papelizVaultId =
      papelizVaultIdHere ?? this.fakeEngineSnapshot.syncLocalVaults.find((syncLocalVault) => syncLocalVault.papelizSyncVaultId === papelizSyncVaultId)?.papelizVaultId
    const waitingForSyncNowFileCount = papelizVaultId === undefined ? 0 : (this.fakeWaitingForSyncNowFileCountsByVaultId.get(papelizVaultId) ?? 0)
    if (waitingForSyncNowFileCount > 0) {
      return { syncStatusKind: 'waiting', syncWaitingFileCount: waitingForSyncNowFileCount, syncWaitingReason: 'waiting-for-sync-now', syncResumesAt: null }
    }
    return { syncStatusKind: 'synced', syncLastSyncedAt: this.readFakeLastSyncedAt(papelizSyncVaultId) ?? currentTime }
  }

  // When the vault last synced: its newest kept version, or a later Sync Now that had nothing to send.
  private readFakeLastSyncedAt(papelizSyncVaultId: string): number | null {
    const newestVersionSavedAt = this.listFakeVaultHistoryVersions(papelizSyncVaultId)[0]?.vaultHistoryVersion.syncVaultVersionSavedAt ?? null
    const syncNowAt = this.fakeSyncNowAtsBySyncVaultId.get(papelizSyncVaultId) ?? null
    if (newestVersionSavedAt === null || syncNowAt === null) return newestVersionSavedAt ?? syncNowAt
    return Math.max(newestVersionSavedAt, syncNowAt)
  }

  private refreshFakeLocalVaultStatuses(): void {
    this.changeFakeSnapshot({
      syncLocalVaults: this.fakeEngineSnapshot.syncLocalVaults.map((syncLocalVault) => ({
        ...syncLocalVault,
        syncVaultSyncMode: this.fakeSyncVaultSyncModesByVaultId.get(syncLocalVault.papelizVaultId) ?? 'automatic',
        syncVaultLockState: this.readFakeVaultLockState(syncLocalVault.papelizSyncVaultId),
        syncVaultStatus:
          syncLocalVault.syncVaultTransferProgress === null ? this.readFakeSteadySyncVaultStatus(syncLocalVault.papelizSyncVaultId, syncLocalVault.papelizVaultId) : syncLocalVault.syncVaultStatus,
      })),
    })
  }

  // The synced vault a vault here syncs with: the account's vault it was downloaded from, the one it
  // was linked to before the last page load, or a new one named after it.
  private readFakeSyncVaultIdForLocalVault(papelizVaultId: string): string {
    const downloadedSyncVaultId = [...this.fakeDownloadedPapelizVaultIdsBySyncVaultId].find(([, downloadedPapelizVaultId]) => downloadedPapelizVaultId === papelizVaultId)?.[0]
    return (
      this.fakeEngineSnapshot.syncLocalVaults.find((syncLocalVault) => syncLocalVault.papelizVaultId === papelizVaultId)?.papelizSyncVaultId ??
      downloadedSyncVaultId ??
      this.fakeKeptLinkedVaultsById.get(papelizVaultId)?.papelizSyncVaultId ??
      `pzvault_${papelizVaultId.replace(/[^a-z2-7]/g, '').padEnd(26, 'a').slice(0, 26)}`
    )
  }

  private addFakeLocalVault(papelizVaultId: string, syncVaultTransferProgress: PapelizSyncLocalVaultReading['syncVaultTransferProgress']): PapelizSyncLocalVaultReading {
    const papelizSyncVaultId = this.readFakeSyncVaultIdForLocalVault(papelizVaultId)
    const syncLocalVault: PapelizSyncLocalVaultReading = {
      papelizVaultId,
      papelizSyncVaultId,
      syncVaultEncryptionKind: this.readFakeVaultEncryptionKind(papelizSyncVaultId),
      syncVaultLockState: this.readFakeVaultLockState(papelizSyncVaultId),
      syncVaultStatus:
        syncVaultTransferProgress === null
          ? this.readFakeSteadySyncVaultStatus(papelizSyncVaultId, papelizVaultId)
          : { syncStatusKind: 'syncing', syncingFileCount: syncVaultTransferProgress.syncTransferFileCount - syncVaultTransferProgress.syncTransferredFileCount },
      syncVaultTransferProgress,
      syncVaultSyncMode: this.fakeSyncVaultSyncModesByVaultId.get(papelizVaultId) ?? 'automatic',
    }
    this.changeFakeSnapshot({
      syncLocalVaults: [...this.fakeEngineSnapshot.syncLocalVaults.filter((otherLocalVault) => otherLocalVault.papelizVaultId !== papelizVaultId), syncLocalVault],
    })
    this.changeFakeAccount({ syncedVaultCount: this.countFakeSyncedVaults() })
    return syncLocalVault
  }

  // Test and dev controls ------------------------------------------------------------------------

  // The eye previewer's looks (development builds only, papeliz-sync-page-previewer-menu-items.ts and
  // papeliz-eye-previewer-vault-sync.ts), which nothing else calls: the account as given (null: not read yet), the
  // sign-in as given, the plans' list and the account's synced vaults never answered or refused, and a conflict's
  // versions never read.
  private fakePlanOffersLookForPreview: 'never-answered' | 'failed' | null = null
  private fakeAccountVaultsLookForPreview: 'never-answered' | 'failed' | null = null
  private isFakeNoteClashTextsReadHeldForPreview = false

  changeFakeSyncAccountForPreview(syncAccountChanges: Partial<PapelizSyncAccountReading> | null): void {
    const syncAccount = this.fakeEngineSnapshot.syncAccount
    this.changeFakeSnapshot({ syncAccount: syncAccountChanges === null || syncAccount === null ? null : { ...syncAccount, ...syncAccountChanges } })
  }

  changeFakeSyncSignInForPreview(syncSignIn: PapelizSyncEngineSnapshot['syncSignIn']): void {
    this.changeFakeSnapshot({ syncSignIn })
  }

  holdFakeSyncPlanOffersForPreview(planOffersLook: 'never-answered' | 'failed' | null): void {
    this.fakePlanOffersLookForPreview = planOffersLook
  }

  holdFakeSyncAccountVaultsForPreview(accountVaultsLook: 'never-answered' | 'failed' | null): void {
    this.fakeAccountVaultsLookForPreview = accountVaultsLook
  }

  holdFakeSyncNoteClashTextsReadForPreview(isNoteClashTextsReadHeld: boolean): void {
    this.isFakeNoteClashTextsReadHeldForPreview = isNoteClashTextsReadHeld
  }

  finishFakeSyncSignIn(signInOutcome: PapelizSyncSignInOutcome = { syncSignInOutcome: 'signed-in' }): void {
    const fakePendingSignIn = this.fakePendingSignIn
    if (fakePendingSignIn === null) return
    this.fakePendingSignIn = null
    if (signInOutcome.syncSignInOutcome === 'signed-in') {
      this.signFakeEngineIn()
    } else {
      if (signInOutcome.syncSignInOutcome === 'device-limit-reached') {
        this.fakeHeldDeviceSwap = {
          fakeDeviceSwapHandles: signInOutcome.syncDeviceLimit.syncDeviceLimitSignedInDevices.map((signedInDevice) => signedInDevice.papelizSyncDeviceSwapHandle),
          fakeDeviceSwapExpiresAt: signInOutcome.syncDeviceLimit.syncDeviceSwapExpiresAt,
        }
      }
      this.changeFakeSnapshot({ syncSignIn: this.fakeEngineSnapshot.syncAccount === null ? { syncSignInKind: 'signed-out' } : this.fakeEngineSnapshot.syncSignIn })
    }
    fakePendingSignIn.resolveSignIn(signInOutcome)
  }

  // The held swap, used once: a handle it named, before it ends, signs this device in.
  async swapSyncDeviceForSignIn(papelizSyncDeviceSwapHandle: string): Promise<PapelizSyncSignInOutcome> {
    await this.waitForFakeCall('swapSyncDeviceForSignIn')
    const fakeHeldDeviceSwap = this.fakeHeldDeviceSwap
    this.fakeHeldDeviceSwap = null
    if (fakeHeldDeviceSwap === null || this.fakeCurrentTime() >= fakeHeldDeviceSwap.fakeDeviceSwapExpiresAt || !fakeHeldDeviceSwap.fakeDeviceSwapHandles.includes(papelizSyncDeviceSwapHandle)) {
      return { syncSignInOutcome: 'failed', syncSignInFailureMessage: 'The device swap ended or was used already; sign in again.', syncSignInFailureReason: 'device-swap-refused' }
    }
    this.signFakeEngineIn()
    return { syncSignInOutcome: 'signed-in' }
  }

  private signFakeEngineIn(): void {
    this.fakeSignedInAt = this.fakeCurrentTime()
    const wasSignedInBefore = this.fakeEngineSnapshot.syncAccount !== null
    this.changeFakeSnapshot({
      syncSignIn: {
        syncSignInKind: 'signed-in',
        papelizSyncAccountId: papelizSyncFakeEngineAccountId,
        papelizSyncDeviceId: papelizSyncFakeEngineThisDeviceId,
        syncSignInEmailAddress: 'you@example.com',
        syncSignInMethod: 'email-code',
      },
      // A new device signs in to an account that already has a plan.
      syncAccount: wasSignedInBefore ? this.fakeEngineSnapshot.syncAccount : this.buildFakeAccountReading(this.fakeEngineScenario === 'new-device' ? 'plus' : null),
    })
    this.refreshFakeLocalVaultStatuses()
    for (const fakeEventListener of [...this.fakeEventListeners]) fakeEventListener({ syncEngineEventKind: 'signed-in' })
  }

  finishFakeSyncCheckout(): void {
    const fakePendingCheckoutPlanName = this.fakePendingCheckoutPlanName
    if (fakePendingCheckoutPlanName === null) return
    this.fakePendingCheckoutPlanName = null
    const syncPlanName = fakePendingCheckoutPlanName
    this.changeFakeAccount({
      syncPlanName,
      syncBillingPeriod: syncPlanName === 'free' ? null : this.fakePendingCheckoutBillingPeriod,
      syncSubscriptionState: 'active',
      syncVisiblePlanLimits: papelizSyncFakeEnginePlanLimits[syncPlanName],
      syncSubscriptionRenewsAt: this.fakeCurrentTime() + 30 * 24 * 60 * 60_000,
      syncWaitingPlanDowngrade: null,
    })
  }

  setFakeSyncVaultStatus(papelizVaultId: string, syncVaultStatus: PapelizSyncStatusReading, syncVaultTransferProgress: PapelizSyncLocalVaultReading['syncVaultTransferProgress'] = null): void {
    const hasFakeLocalVault = this.fakeEngineSnapshot.syncLocalVaults.some((syncLocalVault) => syncLocalVault.papelizVaultId === papelizVaultId)
    if (!hasFakeLocalVault) this.addFakeLocalVault(papelizVaultId, null)
    this.changeFakeSnapshot({
      syncLocalVaults: this.fakeEngineSnapshot.syncLocalVaults.map((syncLocalVault) =>
        syncLocalVault.papelizVaultId === papelizVaultId ? { ...syncLocalVault, syncVaultStatus, syncVaultTransferProgress } : syncLocalVault,
      ),
    })
  }

  // Every clash the fake has made, so each gets an id of its own even after others are settled.
  private fakeSyncNoteClashCount = 0

  // A note changed on three devices in the same lines, as the conflict screens draw it: the Phone's
  // version 5 minutes ago (the newest), this device's 20 minutes ago and the Work Laptop's an hour ago.
  addFakeSyncNoteClash(papelizVaultId: string, vaultNoteRelativePath: string): PapelizSyncNoteClashSummary {
    const currentTime = this.fakeCurrentTime()
    const syncNoteClash: PapelizSyncNoteClashSummary = {
      papelizSyncClashId: `pzclash-fake-${++this.fakeSyncNoteClashCount}`,
      papelizVaultId,
      vaultNoteRelativePath,
      otherSyncDeviceName: 'Phone',
      otherSyncDevicePlatform: 'mobile',
      syncClashFoundAt: currentTime,
      syncNoteClashVersions: [
        {
          papelizSyncNoteClashVersionId: papelizSyncFakeEnginePhoneVersionId,
          syncNoteClashVersionDeviceName: 'Phone',
          syncNoteClashVersionDevicePlatform: 'mobile',
          isSyncNoteClashVersionFromThisDevice: false,
          syncNoteClashVersionMadeAt: currentTime - 5 * 60_000,
        },
        {
          papelizSyncNoteClashVersionId: papelizSyncFakeEngineThisDeviceId,
          syncNoteClashVersionDeviceName: this.fakeThisDeviceName,
          syncNoteClashVersionDevicePlatform: 'web',
          isSyncNoteClashVersionFromThisDevice: true,
          syncNoteClashVersionMadeAt: currentTime - 20 * 60_000,
        },
        {
          papelizSyncNoteClashVersionId: papelizSyncFakeEngineWorkLaptopVersionId,
          syncNoteClashVersionDeviceName: 'Work Laptop',
          syncNoteClashVersionDevicePlatform: 'desktop',
          isSyncNoteClashVersionFromThisDevice: false,
          syncNoteClashVersionMadeAt: currentTime - 60 * 60_000,
        },
      ],
    }
    this.changeFakeSnapshot({ syncNoteClashesToSettle: [...this.fakeEngineSnapshot.syncNoteClashesToSettle, syncNoteClash] })
    this.refreshFakeLocalVaultStatuses()
    return syncNoteClash
  }

  emitFakeSyncEngineEvent(syncEngineEvent: PapelizSyncEngineEvent): void {
    for (const fakeEventListener of [...this.fakeEventListeners]) fakeEventListener(syncEngineEvent)
  }

  // The engine ---------------------------------------------------------------------------------

  async startSyncEngine(syncEnginePlatform: PapelizSyncEnginePlatform): Promise<void> {
    this.fakeEngineCallNames.push('startSyncEngine')
    this.fakeStartedSyncEnginePlatform = syncEnginePlatform
  }

  stopSyncEngine(): void {
    this.fakeEngineCallNames.push('stopSyncEngine')
    this.fakeSnapshotListeners.clear()
    this.fakeEventListeners.clear()
  }

  getSyncEngineSnapshot(): PapelizSyncEngineSnapshot {
    return this.fakeEngineSnapshot
  }

  subscribeToSyncEngineSnapshot(syncEngineSnapshotListener: () => void): () => void {
    this.fakeSnapshotListeners.add(syncEngineSnapshotListener)
    return () => this.fakeSnapshotListeners.delete(syncEngineSnapshotListener)
  }

  subscribeToSyncEngineEvents(syncEngineEventListener: (syncEngineEvent: PapelizSyncEngineEvent) => void): () => void {
    this.fakeEventListeners.add(syncEngineEventListener)
    return () => this.fakeEventListeners.delete(syncEngineEventListener)
  }

  async listSyncPlanOffers(): Promise<PapelizSyncActionOutcome<PapelizSyncPlanOfferReading[]>> {
    await this.waitForFakeCall('listSyncPlanOffers')
    if (this.fakePlanOffersLookForPreview === 'never-answered') return new Promise<PapelizSyncActionOutcome<PapelizSyncPlanOfferReading[]>>(() => undefined)
    if (this.fakePlanOffersLookForPreview === 'failed') return createFakeFailedOutcome('offline')
    const syncPlanOffers: PapelizSyncPlanOfferReading[] = []
    for (const syncPlanName of ['standard', 'plus', 'pro'] as const) {
      for (const syncBillingPeriod of ['yearly', 'monthly'] as const) {
        const syncPriceInMinorUnits = papelizSyncFakeEnginePriceInMinorUnits[syncPlanName][syncBillingPeriod]
        syncPlanOffers.push({
          syncPlanName,
          syncBillingPeriod,
          syncDisplayPrice: formatPapelizSyncPriceInMinorUnits(syncPriceInMinorUnits, papelizSyncFakeEngineCurrencyCode),
          // A year spread over its 12 months, to the hundredth, as the real engine does.
          syncDisplayPricePerMonth: formatPapelizSyncPriceInMinorUnits(
            syncBillingPeriod === 'yearly' ? Math.round(syncPriceInMinorUnits / 12) : syncPriceInMinorUnits,
            papelizSyncFakeEngineCurrencyCode,
          ),
          syncPriceCurrencyCode: papelizSyncFakeEngineCurrencyCode,
          syncPriceInMinorUnits,
          syncVisiblePlanLimits: papelizSyncFakeEnginePlanLimits[syncPlanName],
        })
      }
    }
    return createFakeDoneOutcome(syncPlanOffers)
  }

  readSyncFreePlanLimits(): PapelizSyncVisiblePlanLimits {
    return { ...papelizSyncFakeEnginePlanLimits.free }
  }

  startSyncSignIn(syncSignInOptions: PapelizSyncSignInOptions): PapelizSyncSignInAttempt {
    this.fakeEngineCallNames.push('startSyncSignIn')
    this.fakeLastSignInOptions = syncSignInOptions
    this.fakePendingSignIn?.resolveSignIn({ syncSignInOutcome: 'cancelled' })
    const syncSignInOutcome = new Promise<PapelizSyncSignInOutcome>((resolveSignIn) => {
      this.fakePendingSignIn = { resolveSignIn }
    })
    if (this.fakeEngineSnapshot.syncSignIn.syncSignInKind !== 'signed-in') this.changeFakeSnapshot({ syncSignIn: { syncSignInKind: 'waiting-for-sign-in-page' } })
    if (this.fakeOtherTabFinishMilliseconds !== null) {
      setTimeout(
        () =>
          this.finishFakeSyncSignIn(
            this.fakeEngineScenario === 'sign-in-refused'
              ? papelizSyncFakeEngineRefusedSignInOutcome
              : this.fakeEngineScenario === 'device-limit-reached'
                ? buildPapelizSyncFakeEngineDeviceLimitOutcome(this.fakeCurrentTime())
                : undefined,
          ),
        this.fakeOtherTabFinishMilliseconds,
      )
    }
    return {
      syncSignInPageUrl: 'about:blank#papeliz-sync-fake-sign-in',
      syncSignInOutcome,
      cancelSyncSignIn: () => this.finishFakeSyncSignIn({ syncSignInOutcome: 'cancelled' }),
    }
  }

  async signOutOfSync(): Promise<PapelizSyncActionOutcome> {
    await this.waitForFakeCall('signOutOfSync')
    this.fakeUnlockedSyncVaultIds.clear()
    // A closed account signs out too: what Sync kept here goes, the notes stay.
    this.changeFakeSnapshot({
      syncSignIn: { syncSignInKind: 'signed-out' },
      syncAccount: null,
      syncAccountBan: null,
      syncLocalVaults: this.fakeEngineSnapshot.syncLocalVaults.map((syncLocalVault) => ({ ...syncLocalVault, syncVaultStatus: { syncStatusKind: 'signed-out' } })),
    })
    return createFakeDoneOutcome(null)
  }

  async refreshSyncAccountReading(): Promise<PapelizSyncActionOutcome<PapelizSyncAccountReading>> {
    await this.waitForFakeCall('refreshSyncAccountReading')
    const syncAccount = this.fakeEngineSnapshot.syncAccount
    if (syncAccount === null) return createFakeFailedOutcome('signed-out')
    if (this.isFakeAccountBanned()) return createFakeFailedOutcome('account-banned')
    this.changeFakeAccount({})
    return createFakeDoneOutcome(this.fakeEngineSnapshot.syncAccount ?? syncAccount)
  }

  async listSyncDevices(): Promise<PapelizSyncActionOutcome<PapelizSyncDeviceReading[]>> {
    await this.waitForFakeCall('listSyncDevices')
    if (!this.isFakeSignedIn()) return createFakeFailedOutcome('signed-out')
    if (this.isFakeAccountBanned()) return createFakeFailedOutcome('account-banned')
    const currentTime = this.fakeCurrentTime()
    const fakeSyncDevices: PapelizSyncDeviceReading[] = [
      {
        papelizSyncDeviceId: papelizSyncFakeEngineThisDeviceId,
        syncDeviceName: this.fakeThisDeviceName,
        syncDevicePlatform: 'web',
        syncDeviceAddedAt: currentTime - 40 * 24 * 60 * 60_000,
        syncDeviceLastSeenAt: currentTime,
        isThisSyncDevice: true,
      },
      {
        papelizSyncDeviceId: 'pzdev_bbbbbbbbbbbbbbbbbbbbbbbbbb',
        syncDeviceName: 'Phone',
        syncDevicePlatform: 'mobile',
        syncDeviceAddedAt: currentTime - 20 * 24 * 60 * 60_000,
        syncDeviceLastSeenAt: currentTime - 2 * 60 * 60_000,
        isThisSyncDevice: false,
      },
      {
        papelizSyncDeviceId: 'pzdev_cccccccccccccccccccccccccc',
        syncDeviceName: 'Laptop',
        syncDevicePlatform: 'desktop',
        syncDeviceAddedAt: currentTime - 10 * 24 * 60 * 60_000,
        syncDeviceLastSeenAt: currentTime - 26 * 60 * 60_000,
        isThisSyncDevice: false,
      },
      // A browser that has no name: it shows as its kind.
      {
        papelizSyncDeviceId: 'pzdev_dddddddddddddddddddddddddd',
        syncDeviceName: null,
        syncDevicePlatform: 'web',
        syncDeviceAddedAt: currentTime - 5 * 24 * 60 * 60_000,
        syncDeviceLastSeenAt: currentTime - 3 * 24 * 60 * 60_000,
        isThisSyncDevice: false,
      },
    ]
    return createFakeDoneOutcome(fakeSyncDevices.filter((fakeSyncDevice) => !this.fakeRemovedDeviceIds.has(fakeSyncDevice.papelizSyncDeviceId)))
  }

  async nameThisSyncDevice(syncDeviceName: string): Promise<PapelizSyncActionOutcome> {
    await this.waitForFakeCall('nameThisSyncDevice')
    this.fakeThisDeviceName = syncDeviceName
    return createFakeDoneOutcome(null)
  }

  async removeSyncDevice(papelizSyncDeviceId: string): Promise<PapelizSyncActionOutcome> {
    await this.waitForFakeCall('removeSyncDevice')
    this.fakeRemovedDeviceIds.add(papelizSyncDeviceId)
    return createFakeDoneOutcome(null)
  }

  async createSyncCheckoutPageUrl(syncPlanName: PapelizSyncPlanName, syncBillingPeriod: PapelizSyncBillingPeriod): Promise<PapelizSyncActionOutcome<string>> {
    await this.waitForFakeCall('createSyncCheckoutPageUrl')
    if (!this.isFakeSignedIn()) return createFakeFailedOutcome('signed-out')
    if (this.isFakeAccountBanned()) return createFakeFailedOutcome('account-banned')
    this.fakePendingCheckoutPlanName = syncPlanName
    this.fakePendingCheckoutBillingPeriod = syncBillingPeriod
    if (this.fakeOtherTabFinishMilliseconds !== null) setTimeout(() => this.finishFakeSyncCheckout(), this.fakeOtherTabFinishMilliseconds)
    return createFakeDoneOutcome('about:blank#papeliz-sync-fake-checkout')
  }

  async createSyncBillingPortalUrl(): Promise<PapelizSyncActionOutcome<string>> {
    await this.waitForFakeCall('createSyncBillingPortalUrl')
    if (this.isFakeAccountBanned()) return createFakeFailedOutcome('account-banned')
    return this.isFakeSignedIn() ? createFakeDoneOutcome('about:blank#papeliz-sync-fake-billing') : createFakeFailedOutcome('signed-out')
  }

  // The service's plan-change rules, in the fake: an upgrade at once; a downgrade waiting for the
  // renewal, with the account's storage over the smaller plan's limit; the current plan again withdraws
  // a waiting downgrade. The over-storage scenario is over every plan's storage.
  async changeSyncPlan(
    syncPlanName: PapelizSyncPaidPlanName,
    syncBillingPeriod: PapelizSyncBillingPeriod,
    isSyncPlanChangeConfirmed: boolean,
  ): Promise<PapelizSyncActionOutcome<PapelizSyncPlanChangeReading>> {
    await this.waitForFakeCall('changeSyncPlan')
    if (!this.isFakeSignedIn()) return createFakeFailedOutcome('signed-out')
    if (this.isFakeAccountBanned()) return createFakeFailedOutcome('account-banned')
    const syncAccount = this.fakeEngineSnapshot.syncAccount
    if (syncAccount === null || syncAccount.syncPlanName === null || syncAccount.syncPlanName === 'free' || syncAccount.syncSubscriptionState !== 'active') {
      return createFakeFailedOutcome('subscription-required')
    }
    const syncWaitingPlanDowngrade = syncAccount.syncWaitingPlanDowngrade ?? null
    const isWaitingDowngradeAgain = syncWaitingPlanDowngrade?.nextSyncPlanName === syncPlanName && syncWaitingPlanDowngrade.nextSyncBillingPeriod === syncBillingPeriod
    const syncPlanChangeDirection = readPapelizSyncPlanChangeDirection(syncAccount.syncPlanName, syncAccount.syncBillingPeriod ?? null, syncPlanName, syncBillingPeriod)
    if (isWaitingDowngradeAgain || (syncPlanChangeDirection === 'same-plan' && syncWaitingPlanDowngrade === null)) return createFakeFailedOutcome('service-error')
    const syncPlanChangeKind: PapelizSyncPlanChangeKind =
      syncPlanChangeDirection === 'upgrade' ? 'upgrade' : syncPlanChangeDirection === 'downgrade' ? 'downgrade' : 'downgrade-withdrawn'
    const syncPlanChangeTakesEffectAt = syncPlanChangeKind === 'downgrade' ? (syncWaitingPlanDowngrade?.syncPlanDowngradeAt ?? syncAccount.syncSubscriptionRenewsAt) : null
    const nextSyncPlanLimits = papelizSyncFakeEnginePlanLimits[syncPlanName]
    const planChangeReading: PapelizSyncPlanChangeReading = {
      syncPlanChangeKind,
      nextSyncPlanName: syncPlanName,
      nextSyncBillingPeriod: syncBillingPeriod,
      syncPlanChangeTakesEffectAt,
      syncStorageOverByteLength: syncPlanChangeKind === 'downgrade' ? Math.max(0, syncAccount.syncStorageUsedByteLength - nextSyncPlanLimits.syncStorageByteLimit) : 0,
      syncedVaultOverCount: syncPlanChangeKind === 'downgrade' ? Math.max(0, syncAccount.syncedVaultCount - nextSyncPlanLimits.syncedVaultLimit) : 0,
      isSyncPlanChanged: isSyncPlanChangeConfirmed,
    }
    if (!isSyncPlanChangeConfirmed) return createFakeDoneOutcome(planChangeReading)
    if (syncPlanChangeKind === 'upgrade') {
      this.changeFakeAccount({ syncPlanName, syncBillingPeriod, syncVisiblePlanLimits: nextSyncPlanLimits, syncWaitingPlanDowngrade: null })
    } else if (syncPlanChangeKind === 'downgrade' && syncPlanChangeTakesEffectAt !== null) {
      this.changeFakeAccount({ syncWaitingPlanDowngrade: { nextSyncPlanName: syncPlanName, nextSyncBillingPeriod: syncBillingPeriod, syncPlanDowngradeAt: syncPlanChangeTakesEffectAt } })
    } else {
      this.changeFakeAccount({ syncWaitingPlanDowngrade: null })
    }
    return createFakeDoneOutcome(planChangeReading)
  }

  private isFakeSignInFresh(): boolean {
    return this.fakeCurrentTime() - this.fakeSignedInAt <= papelizSyncFakeEngineFreshSignInMilliseconds
  }

  async deleteSyncAccount(): Promise<PapelizSyncActionOutcome> {
    await this.waitForFakeCall('deleteSyncAccount')
    if (this.isFakeAccountBanned()) return createFakeFailedOutcome('account-banned')
    if (!this.isFakeSignInFresh()) return createFakeFailedOutcome('fresh-sign-in-required')
    this.forgetFakeSyncedVaults()
    this.changeFakeSnapshot({ syncSignIn: { syncSignInKind: 'signed-out' }, syncAccount: null, syncLocalVaults: [], syncNoteClashesToSettle: [] })
    return createFakeDoneOutcome(null)
  }

  // Every synced vault gone: the account's, and what this device kept of them.
  private forgetFakeSyncedVaults(): void {
    this.fakeKeptLinkedVaultsById.clear()
    this.fakeDownloadedPapelizVaultIdsBySyncVaultId.clear()
    this.fakeUnlockedSyncVaultIds.clear()
    this.fakeVaultEncryptionKindsBySyncVaultId.clear()
    this.fakeVaultPassphrasesBySyncVaultId.clear()
    this.fakeAccountOnlyVaults.splice(0, this.fakeAccountOnlyVaults.length)
  }

  async startSyncOver(): Promise<PapelizSyncActionOutcome> {
    await this.waitForFakeCall('startSyncOver')
    if (this.isFakeAccountBanned()) return createFakeFailedOutcome('account-banned')
    if (!this.isFakeSignInFresh()) return createFakeFailedOutcome('fresh-sign-in-required')
    this.forgetFakeSyncedVaults()
    this.changeFakeSnapshot({ syncLocalVaults: [], syncNoteClashesToSettle: [] })
    this.changeFakeAccount({ syncStorageUsedByteLength: 0, syncedVaultCount: 0 })
    return createFakeDoneOutcome(null)
  }

  // The synced vault on the account, here or not; undefined when the account has none by that ID.
  private findFakeAccountVaultName(papelizSyncVaultId: string): string | undefined {
    const syncLocalVault = this.fakeEngineSnapshot.syncLocalVaults.find((otherLocalVault) => otherLocalVault.papelizSyncVaultId === papelizSyncVaultId)
    if (syncLocalVault !== undefined) return this.fakeAttachedVaultsById.get(syncLocalVault.papelizVaultId)?.papelizVaultDisplayName ?? 'Synced vault'
    return this.fakeAccountOnlyVaults.find((accountOnlyVault) => accountOnlyVault.papelizSyncVaultId === papelizSyncVaultId)?.syncVaultName
  }

  async unlockSyncedVaultWithPassphrase(papelizSyncVaultId: string, syncVaultPassphrase: string): Promise<PapelizSyncActionOutcome> {
    await this.waitForFakeCall('unlockSyncedVaultWithPassphrase')
    if (!this.isFakeSignedIn()) return createFakeFailedOutcome('signed-out')
    if (this.isFakeAccountBanned()) return createFakeFailedOutcome('account-banned')
    if (this.findFakeAccountVaultName(papelizSyncVaultId) === undefined) return createFakeFailedOutcome('not-found')
    if (this.readFakeVaultLockState(papelizSyncVaultId) === 'unlocked') return createFakeDoneOutcome(null)
    if (syncVaultPassphrase.normalize('NFC') !== this.readFakeVaultPassphrase(papelizSyncVaultId).normalize('NFC')) return createFakeFailedOutcome('wrong-passphrase')
    this.fakeUnlockedSyncVaultIds.add(papelizSyncVaultId)
    this.refreshFakeLocalVaultStatuses()
    // A first download that waited on the passphrase goes on, as the real engine's does.
    for (const syncLocalVault of this.fakeEngineSnapshot.syncLocalVaults) {
      const syncVaultTransferProgress = syncLocalVault.syncVaultTransferProgress
      if (syncLocalVault.papelizSyncVaultId !== papelizSyncVaultId || syncVaultTransferProgress === null || syncLocalVault.syncVaultStatus.syncStatusKind !== 'locked') continue
      if (this.fakeAttachedVaultsById.has(syncLocalVault.papelizVaultId)) {
        this.runFakeFirstTransfer(
          syncLocalVault.papelizVaultId,
          syncVaultTransferProgress.syncVaultTransferKind,
          syncVaultTransferProgress.syncTransferFileCount,
          syncVaultTransferProgress.syncTransferredFileCount,
          syncVaultTransferProgress.syncTransferByteCount ?? null,
          syncVaultTransferProgress.syncTransferredByteCount ?? null,
        )
      }
    }
    return createFakeDoneOutcome(null)
  }

  // In the same order as the real engine: the new passphrase, the vault, the current passphrase (always
  // checked, held key or not), then the account's answer (a recent sign-in, the revision).
  async changeSyncVaultPassphrase(papelizSyncVaultId: string, newSyncVaultPassphrase: string, currentSyncVaultPassphrase: string): Promise<PapelizSyncActionOutcome> {
    await this.waitForFakeCall('changeSyncVaultPassphrase')
    if (!this.isFakeSignedIn()) return createFakeFailedOutcome('signed-out')
    if (this.isFakeAccountBanned()) return createFakeFailedOutcome('account-banned')
    if (!isPapelizSyncPassphraseLongEnough(newSyncVaultPassphrase)) return createFakeFailedOutcome('passphrase-too-short')
    if (this.findFakeAccountVaultName(papelizSyncVaultId) === undefined || this.readFakeVaultEncryptionKind(papelizSyncVaultId) !== 'end-to-end') return createFakeFailedOutcome('not-found')
    if (currentSyncVaultPassphrase.normalize('NFC') !== this.readFakeVaultPassphrase(papelizSyncVaultId).normalize('NFC')) return createFakeFailedOutcome('wrong-passphrase')
    if (!this.isFakeSignInFresh()) return createFakeFailedOutcome('fresh-sign-in-required')
    // Another device changed it after this one read the vault: the next try reads it again.
    if (this.fakeVaultPassphraseChangedElsewhereSyncVaultIds.delete(papelizSyncVaultId)) return createFakeFailedOutcome('changed-elsewhere')
    this.fakeVaultPassphrasesBySyncVaultId.set(papelizSyncVaultId, newSyncVaultPassphrase)
    return createFakeDoneOutcome(null)
  }

  // Test and dev control: another device changes a vault's passphrase while this one has the vault
  // read; this device's next change meets the newer revision once.
  private readonly fakeVaultPassphraseChangedElsewhereSyncVaultIds = new Set<string>()

  changeFakeSyncVaultPassphraseElsewhere(papelizSyncVaultId: string, otherDeviceSyncVaultPassphrase: string): void {
    this.fakeVaultPassphrasesBySyncVaultId.set(papelizSyncVaultId, otherDeviceSyncVaultPassphrase)
    this.fakeVaultPassphraseChangedElsewhereSyncVaultIds.add(papelizSyncVaultId)
  }

  // ---- Held files: a note that looks damaged or emptied, held instead of sent, for the notes to check. ----
  // Each held file's bytes from before it was damaged, which bring it back.
  private readonly fakeHeldFileSyncedBytesByKey = new Map<string, Uint8Array>()
  private readonly fakeHeldFileEventListeners = new Set<(syncHeldFileEvent: PapelizSyncHeldFileEvent) => void>()
  // Set by a test: bringing a held file back fails, as it does offline.
  isFakeHeldFileRestoreRefused = false

  // For the tests: a note in an attached vault is damaged, as another app emptying it or a power cut zeroing it
  // would, and Sync holds it. Its bytes from before are kept as its synced version.
  async holdFakeSyncFile(papelizVaultId: string, vaultFileRelativePath: string, syncHeldFileDamageKind: PapelizSyncHeldFileDamageKind): Promise<void> {
    const syncLocalVaultFiles = this.fakeAttachedVaultsById.get(papelizVaultId)?.syncLocalVaultFiles
    if (syncLocalVaultFiles === undefined) throw new Error(`Fake engine: ${papelizVaultId} isn't attached`)
    const syncedVaultFileBytes = await syncLocalVaultFiles.readVaultFileBytes(vaultFileRelativePath)
    this.fakeHeldFileSyncedBytesByKey.set(`${papelizVaultId}\n${vaultFileRelativePath}`, syncedVaultFileBytes)
    await syncLocalVaultFiles.writeVaultFileBytes(
      vaultFileRelativePath,
      syncHeldFileDamageKind === 'emptied' ? new Uint8Array() : new Uint8Array(Math.max(1, syncedVaultFileBytes.length)),
    )
    this.changeFakeHeldFiles(papelizVaultId, (syncHeldFiles) => [
      ...syncHeldFiles.filter((syncHeldFile) => syncHeldFile.vaultFileRelativePath !== vaultFileRelativePath),
      { vaultFileRelativePath, syncHeldFileDamageKind, syncFileHeldAt: this.fakeCurrentTime() },
    ])
    for (const heldFileEventListener of [...this.fakeHeldFileEventListeners]) {
      heldFileEventListener({ syncHeldFileEventKind: 'file-held', papelizVaultId, vaultFileRelativePath, syncHeldFileDamageKind })
    }
  }

  private changeFakeHeldFiles(
    papelizVaultId: string,
    changeSyncHeldFiles: (syncHeldFiles: NonNullable<PapelizSyncLocalVaultReading['syncHeldFiles']>) => NonNullable<PapelizSyncLocalVaultReading['syncHeldFiles']>,
  ): void {
    this.changeFakeSnapshot({
      syncLocalVaults: this.fakeEngineSnapshot.syncLocalVaults.map((syncLocalVault) =>
        syncLocalVault.papelizVaultId === papelizVaultId ? { ...syncLocalVault, syncHeldFiles: changeSyncHeldFiles(syncLocalVault.syncHeldFiles ?? []) } : syncLocalVault,
      ),
    })
  }

  private letGoFakeHeldFile(papelizVaultId: string, vaultFileRelativePath: string, syncHeldFileOutcome: PapelizSyncHeldFileOutcome): boolean {
    const syncLocalVault = this.fakeEngineSnapshot.syncLocalVaults.find((localVault) => localVault.papelizVaultId === papelizVaultId)
    const syncHeldFile = syncLocalVault?.syncHeldFiles?.find((heldFile) => heldFile.vaultFileRelativePath === vaultFileRelativePath)
    if (syncHeldFile === undefined) return false
    this.changeFakeHeldFiles(papelizVaultId, (syncHeldFiles) => syncHeldFiles.filter((heldFile) => heldFile.vaultFileRelativePath !== vaultFileRelativePath))
    this.fakeHeldFileSyncedBytesByKey.delete(`${papelizVaultId}\n${vaultFileRelativePath}`)
    for (const heldFileEventListener of [...this.fakeHeldFileEventListeners]) {
      heldFileEventListener({
        syncHeldFileEventKind: 'held-file-let-go',
        papelizVaultId,
        vaultFileRelativePath,
        syncHeldFileDamageKind: syncHeldFile.syncHeldFileDamageKind,
        syncHeldFileOutcome,
      })
    }
    return true
  }

  async restoreSyncHeldFile(papelizVaultId: string, vaultFileRelativePath: string): Promise<PapelizSyncActionOutcome> {
    await this.waitForFakeCall('restoreSyncHeldFile')
    const syncedVaultFileBytes = this.fakeHeldFileSyncedBytesByKey.get(`${papelizVaultId}\n${vaultFileRelativePath}`)
    const syncLocalVaultFiles = this.fakeAttachedVaultsById.get(papelizVaultId)?.syncLocalVaultFiles
    if (syncedVaultFileBytes === undefined || syncLocalVaultFiles === undefined) return createFakeFailedOutcome('not-found')
    if (this.isFakeHeldFileRestoreRefused) return createFakeFailedOutcome('offline')
    await syncLocalVaultFiles.writeVaultFileBytes(vaultFileRelativePath, syncedVaultFileBytes)
    this.letGoFakeHeldFile(papelizVaultId, vaultFileRelativePath, 'restored')
    return createFakeDoneOutcome(null)
  }

  async keepSyncHeldFileAsItIs(papelizVaultId: string, vaultFileRelativePath: string): Promise<PapelizSyncActionOutcome> {
    await this.waitForFakeCall('keepSyncHeldFileAsItIs')
    return this.letGoFakeHeldFile(papelizVaultId, vaultFileRelativePath, 'kept-as-it-is') ? createFakeDoneOutcome(null) : createFakeFailedOutcome('not-found')
  }

  subscribeToSyncHeldFileEvents(syncHeldFileEventListener: (syncHeldFileEvent: PapelizSyncHeldFileEvent) => void): () => void {
    this.fakeHeldFileEventListeners.add(syncHeldFileEventListener)
    return () => this.fakeHeldFileEventListeners.delete(syncHeldFileEventListener)
  }

  attachSyncToOpenVault(openLocalVault: PapelizSyncOpenLocalVault): () => void {
    this.fakeEngineCallNames.push('attachSyncToOpenVault')
    const { papelizVaultId, papelizVaultDisplayName, syncLocalVaultFiles } = openLocalVault
    const fakeAttachedVault = { papelizVaultId, papelizVaultDisplayName, syncLocalVaultFiles }
    this.fakeAttachedVaultsById.set(papelizVaultId, fakeAttachedVault)
    this.fakeVaultDisplayNamesByVaultId.set(papelizVaultId, papelizVaultDisplayName)
    // As the real engine: a later attach of the same vault isn't undone by this one's detach, and a
    // detached vault leaves the attached list but stays linked, so it syncs again once attached.
    const detachSyncFromOpenVault = () => {
      this.fakeEngineCallNames.push('detachSyncFromOpenVault')
      if (this.fakeAttachedVaultsById.get(papelizVaultId) !== fakeAttachedVault) return
      this.fakeAttachedVaultsById.delete(papelizVaultId)
      this.keepFakeDetachedVaultLinked(papelizVaultId)
    }
    // Some scenarios start with this device already syncing whatever vault it opens (End-to-end and
    // locked in `locked`, Standard in the others); the rest sync only what is turned on or downloaded.
    const isSyncedInScenario = this.isFakeSignedIn() && papelizSyncFakeEngineScenariosSyncingEveryOpenVault.has(this.fakeEngineScenario)
    const attachedLocalVault = this.fakeEngineSnapshot.syncLocalVaults.find((syncLocalVault) => syncLocalVault.papelizVaultId === papelizVaultId)
    // A vault linked before the last page load syncs again; its unfinished first download picks up
    // where it was once its key is here, as the real engine's does.
    const fakeKeptLinkedVault = this.fakeKeptLinkedVaultsById.get(papelizVaultId)
    if (fakeKeptLinkedVault !== undefined && attachedLocalVault === undefined) {
      const { syncTransferredFileCount, syncTransferFileCount, syncTransferredByteCount = null, syncTransferByteCount = null } = fakeKeptLinkedVault
      if (syncTransferFileCount === null) this.addFakeLocalVault(papelizVaultId, null)
      else if (this.isFakeSignedIn() && this.readFakeVaultLockState(fakeKeptLinkedVault.papelizSyncVaultId) === 'unlocked') {
        this.runFakeFirstTransfer(
          papelizVaultId,
          'first-download',
          syncTransferFileCount,
          syncTransferredFileCount ?? 0,
          syncTransferByteCount,
          syncTransferredByteCount,
        )
      } else {
        this.setFakeSyncVaultStatus(papelizVaultId, this.isFakeSignedIn() ? { syncStatusKind: 'locked' } : { syncStatusKind: 'signed-out' }, {
          syncVaultTransferKind: 'first-download',
          syncTransferredFileCount: syncTransferredFileCount ?? 0,
          syncTransferFileCount,
          ...(syncTransferByteCount !== null
            ? {
                syncTransferredByteCount: syncTransferredByteCount ?? 0,
                syncTransferByteCount,
              }
            : {}),
        })
      }
      this.fakeKeptLinkedVaultsById.delete(papelizVaultId)
      return detachSyncFromOpenVault
    }
    if (isSyncedInScenario && attachedLocalVault === undefined) {
      if (this.fakeEngineScenario === 'locked') this.fakeVaultEncryptionKindsBySyncVaultId.set(this.readFakeSyncVaultIdForLocalVault(papelizVaultId), 'end-to-end')
      if (this.fakeEngineScenario === 'files-missing') this.fakeMissingFileCountsBySyncVaultId.set(this.readFakeSyncVaultIdForLocalVault(papelizVaultId), papelizSyncFakeEngineMissingFileCount)
      if (this.fakeEngineScenario === 'only-when-pressed') {
        this.fakeSyncVaultSyncModesByVaultId.set(papelizVaultId, 'when-pressed')
        this.fakeWaitingForSyncNowFileCountsByVaultId.set(papelizVaultId, papelizSyncFakeEngineWaitingForSyncNowFileCount)
      }
      this.addFakeLocalVault(papelizVaultId, null)
      // In the dev server, the wait past the hidden limit ends by itself.
      if (this.fakeEngineScenario === 'syncing-soon' && this.fakeCallDelayMilliseconds > 0) {
        setTimeout(() => this.refreshFakeLocalVaultStatuses(), Math.max(0, this.fakeSyncingSoonUntil - this.fakeCurrentTime()) + 50)
      }
      if (this.fakeEngineScenario === 'to-settle' && this.fakeEngineSnapshot.syncNoteClashesToSettle.length === 0) this.addFakeSyncNoteClash(papelizVaultId, 'Welcome.md')
      if (this.fakeEngineScenario === 'to-settle-three' && this.fakeEngineSnapshot.syncNoteClashesToSettle.length === 0) {
        for (const clashingNoteRelativePath of ['Welcome.md', 'Launch Plan.md', 'Reading List.md']) this.addFakeSyncNoteClash(papelizVaultId, clashingNoteRelativePath)
      }
    }
    // A download that stopped (offline, or locked or signed out and unlocked since) goes on when its
    // vault is attached again, as the real engine's does.
    const stoppedSyncStatusKind = attachedLocalVault?.syncVaultStatus.syncStatusKind
    const isStoppedTransferGoingOn =
      stoppedSyncStatusKind === 'offline' ||
      ((stoppedSyncStatusKind === 'locked' || stoppedSyncStatusKind === 'signed-out') &&
        this.isFakeSignedIn() &&
        attachedLocalVault !== undefined &&
        this.readFakeVaultLockState(attachedLocalVault.papelizSyncVaultId) === 'unlocked')
    const stoppedTransferProgress = isStoppedTransferGoingOn ? attachedLocalVault?.syncVaultTransferProgress : null
    if (stoppedTransferProgress !== null && stoppedTransferProgress !== undefined) {
      this.runFakeFirstTransfer(
        papelizVaultId,
        stoppedTransferProgress.syncVaultTransferKind,
        stoppedTransferProgress.syncTransferFileCount,
        stoppedTransferProgress.syncTransferredFileCount,
        stoppedTransferProgress.syncTransferByteCount ?? null,
        stoppedTransferProgress.syncTransferredByteCount ?? null,
      )
    }
    return detachSyncFromOpenVault
  }

  async listSyncedVaultsOnAccount(): Promise<PapelizSyncActionOutcome<PapelizSyncAccountVaultReading[]>> {
    await this.waitForFakeCall('listSyncedVaultsOnAccount')
    if (this.fakeAccountVaultsLookForPreview === 'never-answered') return new Promise<PapelizSyncActionOutcome<PapelizSyncAccountVaultReading[]>>(() => undefined)
    if (this.fakeAccountVaultsLookForPreview === 'failed') return createFakeFailedOutcome('offline')
    if (!this.isFakeSignedIn()) return createFakeFailedOutcome('signed-out')
    if (this.isFakeAccountBanned()) return createFakeFailedOutcome('account-banned')
    const currentTime = this.fakeCurrentTime()
    const downloadedPapelizVaultIds = new Set(this.fakeDownloadedPapelizVaultIdsBySyncVaultId.values())
    // Every vault linked here, attached now or not, as the account keeps them.
    const fakeAccountVaults: PapelizSyncAccountVaultReading[] = this.fakeEngineSnapshot.syncLinkedLocalVaults
      .filter((syncLinkedLocalVault) => !downloadedPapelizVaultIds.has(syncLinkedLocalVault.papelizVaultId))
      .map((syncLinkedLocalVault) => ({
        papelizSyncVaultId: syncLinkedLocalVault.papelizSyncVaultId,
        syncVaultName: this.fakeVaultDisplayNamesByVaultId.get(syncLinkedLocalVault.papelizVaultId) ?? 'Synced vault',
        syncVaultEncryptionKind: syncLinkedLocalVault.syncVaultEncryptionKind,
        syncVaultLockState: this.readFakeVaultLockState(syncLinkedLocalVault.papelizSyncVaultId),
        syncVaultFileCount: 128,
        syncVaultStoredByteLength: 42e6,
        syncVaultCreatedAt: currentTime - 30 * 24 * 60 * 60_000,
        papelizVaultIdOnThisDevice: syncLinkedLocalVault.papelizVaultId,
      }))
    for (const fakeAccountOnlyVault of this.fakeAccountOnlyVaults) {
      fakeAccountVaults.push({
        papelizSyncVaultId: fakeAccountOnlyVault.papelizSyncVaultId,
        syncVaultName: fakeAccountOnlyVault.syncVaultName,
        syncVaultEncryptionKind: fakeAccountOnlyVault.syncVaultEncryptionKind,
        syncVaultLockState: this.readFakeVaultLockState(fakeAccountOnlyVault.papelizSyncVaultId),
        syncVaultFileCount: fakeAccountOnlyVault.syncVaultFileCount,
        syncVaultStoredByteLength: fakeAccountOnlyVault.syncVaultStoredByteLength,
        syncVaultCreatedAt: currentTime - fakeAccountOnlyVault.syncVaultCreatedDaysAgo * 24 * 60 * 60_000,
        papelizVaultIdOnThisDevice: this.fakeDownloadedPapelizVaultIdsBySyncVaultId.get(fakeAccountOnlyVault.papelizSyncVaultId) ?? null,
      })
    }
    return createFakeDoneOutcome(fakeAccountVaults)
  }

  // A download's few notes, written into the vault before it reads as synced. A vault whose files
  // can't be written (one without whole-file access) still finishes, with a warning.
  private async writeFakeDownloadedVaultFiles(papelizVaultId: string): Promise<void> {
    const syncLocalVaultFiles = this.fakeAttachedVaultsById.get(papelizVaultId)?.syncLocalVaultFiles
    const downloadedSyncVaultId = [...this.fakeDownloadedPapelizVaultIdsBySyncVaultId].find(([, downloadedPapelizVaultId]) => downloadedPapelizVaultId === papelizVaultId)?.[0]
    const fakeAccountOnlyVault = this.fakeAccountOnlyVaults.find((accountOnlyVault) => accountOnlyVault.papelizSyncVaultId === downloadedSyncVaultId)
    if (syncLocalVaultFiles === undefined || fakeAccountOnlyVault === undefined) return
    try {
      for (const [vaultNoteRelativePath, vaultNoteText] of Object.entries(fakeAccountOnlyVault.syncVaultFakeNoteTextsByRelativePath)) {
        await syncLocalVaultFiles.writeVaultFileBytes(vaultNoteRelativePath, new TextEncoder().encode(vaultNoteText))
      }
    } catch (fakeVaultWriteError) {
      console.warn('Papeliz Sync fake engine: the downloaded notes weren’t written.', fakeVaultWriteError)
    }
  }

  // The fake's first upload or download: the progress counts up in the dev server (ten steps), or
  // finishes as soon as a download's notes are written in tests. `download-stops` stops one download
  // halfway, offline, once.
  private runFakeFirstTransfer(
    papelizVaultId: string,
    syncVaultTransferKind: 'first-upload' | 'first-download' | 'connect',
    syncTransferFileCount = 40,
    syncAlreadyTransferredFileCount = 0,
    syncTransferByteCount: number | null = null,
    syncAlreadyTransferredByteCount: number | null = null,
  ): void {
    const buildTransferProgress = (transferredFileCount: number, explicitTransferredByteCount: number | null = null) => {
      const byteProgress =
        syncTransferByteCount === null
          ? {}
          : {
              syncTransferredByteCount:
                explicitTransferredByteCount ??
                (syncTransferFileCount > 0 ? Math.min(syncTransferByteCount, Math.round((syncTransferByteCount * transferredFileCount) / syncTransferFileCount)) : 0),
              syncTransferByteCount,
            }
      return {
        syncVaultTransferKind,
        syncTransferredFileCount: transferredFileCount,
        syncTransferFileCount,
        ...byteProgress,
      }
    }
    const finishFakeFirstTransfer = () =>
      void this.writeFakeDownloadedVaultFiles(papelizVaultId).then(() =>
        this.setFakeSyncVaultStatus(papelizVaultId, this.readFakeSteadySyncVaultStatus(this.readFakeSyncVaultIdForLocalVault(papelizVaultId)), null),
      )
    if (this.fakeCallDelayMilliseconds === 0) {
      if (syncVaultTransferKind !== 'first-download') {
        this.addFakeLocalVault(papelizVaultId, null)
        return
      }
      this.addFakeLocalVault(papelizVaultId, buildTransferProgress(syncAlreadyTransferredFileCount, syncAlreadyTransferredByteCount))
      finishFakeFirstTransfer()
      return
    }
    this.addFakeLocalVault(papelizVaultId, buildTransferProgress(syncAlreadyTransferredFileCount, syncAlreadyTransferredByteCount))
    let syncTransferredFileCount = syncAlreadyTransferredFileCount
    const syncTransferStepFileCount = Math.max(4, Math.ceil(syncTransferFileCount / 10))
    const fakeTransferTimer = setInterval(() => {
      syncTransferredFileCount = Math.min(syncTransferFileCount, syncTransferredFileCount + syncTransferStepFileCount)
      if (this.fakeEngineScenario === 'download-stops' && !this.isFakeDownloadStopUsed && syncTransferredFileCount >= syncTransferFileCount / 2) {
        this.isFakeDownloadStopUsed = true
        clearInterval(fakeTransferTimer)
        this.setFakeSyncVaultStatus(
          papelizVaultId,
          { syncStatusKind: 'offline', syncWaitingFileCount: syncTransferFileCount - syncTransferredFileCount },
          buildTransferProgress(syncTransferredFileCount),
        )
        return
      }
      if (syncTransferredFileCount >= syncTransferFileCount) {
        clearInterval(fakeTransferTimer)
        finishFakeFirstTransfer()
        return
      }
      this.setFakeSyncVaultStatus(
        papelizVaultId,
        { syncStatusKind: 'syncing', syncingFileCount: syncTransferFileCount - syncTransferredFileCount },
        buildTransferProgress(syncTransferredFileCount),
      )
    }, 400)
  }

  // The vault turned on here, with what was passed for its kind (the passphrases the fake was given,
  // so tests can check the screens passed the one typed).
  readonly fakeTurnedOnSyncVaultEncryptionChoices: Array<{ papelizVaultId: string; syncVaultEncryptionChoice: PapelizSyncVaultEncryptionChoice }> = []

  async turnSyncOnForVault(papelizVaultId: string, syncVaultEncryptionChoice: PapelizSyncVaultEncryptionChoice): Promise<PapelizSyncActionOutcome<{ papelizSyncVaultId: string }>> {
    await this.waitForFakeCall('turnSyncOnForVault')
    if (!this.isFakeSignedIn()) return createFakeFailedOutcome('signed-out')
    if (this.isFakeAccountBanned()) return createFakeFailedOutcome('account-banned')
    const syncAccount = this.fakeEngineSnapshot.syncAccount
    // Free needs no subscription; any other plan does.
    if (syncAccount === null || (syncAccount.syncSubscriptionState === 'not-subscribed' && syncAccount.syncPlanName !== 'free')) return createFakeFailedOutcome('subscription-required')
    if (syncAccount.syncSubscriptionState === 'ended-read-only' || syncAccount.syncSubscriptionState === 'ended-held') return createFakeFailedOutcome('read-only')
    if (syncVaultEncryptionChoice.syncVaultEncryptionKind === 'end-to-end' && !isPapelizSyncPassphraseLongEnough(syncVaultEncryptionChoice.syncVaultPassphrase)) {
      return createFakeFailedOutcome('passphrase-too-short')
    }
    const existingLocalVault = this.fakeEngineSnapshot.syncLocalVaults.find((otherLocalVault) => otherLocalVault.papelizVaultId === papelizVaultId)
    if (existingLocalVault !== undefined) return createFakeDoneOutcome({ papelizSyncVaultId: existingLocalVault.papelizSyncVaultId })
    this.fakeTurnedOnSyncVaultEncryptionChoices.push({ papelizVaultId, syncVaultEncryptionChoice })
    const papelizSyncVaultId = this.readFakeSyncVaultIdForLocalVault(papelizVaultId)
    this.fakeVaultEncryptionKindsBySyncVaultId.set(papelizSyncVaultId, syncVaultEncryptionChoice.syncVaultEncryptionKind)
    if (syncVaultEncryptionChoice.syncVaultEncryptionKind === 'end-to-end') {
      // The vault's key is made here, so this device holds it from the start.
      this.fakeVaultPassphrasesBySyncVaultId.set(papelizSyncVaultId, syncVaultEncryptionChoice.syncVaultPassphrase)
      this.fakeUnlockedSyncVaultIds.add(papelizSyncVaultId)
    }
    this.runFakeFirstTransfer(papelizVaultId, 'first-upload')
    return createFakeDoneOutcome({ papelizSyncVaultId })
  }

  async downloadSyncedVaultInto(papelizSyncVaultId: string, papelizVaultId: string): Promise<PapelizSyncActionOutcome> {
    await this.waitForFakeCall('downloadSyncedVaultInto')
    if (!this.isFakeSignedIn()) return createFakeFailedOutcome('signed-out')
    if (this.isFakeAccountBanned()) return createFakeFailedOutcome('account-banned')
    if (this.readFakeVaultLockState(papelizSyncVaultId) === 'locked') return createFakeFailedOutcome('locked')
    const fakeAccountOnlyVault = this.fakeAccountOnlyVaults.find((accountOnlyVault) => accountOnlyVault.papelizSyncVaultId === papelizSyncVaultId)
    if (fakeAccountOnlyVault !== undefined) this.fakeDownloadedPapelizVaultIdsBySyncVaultId.set(papelizSyncVaultId, papelizVaultId)
    this.runFakeFirstTransfer(
      papelizVaultId,
      'first-download',
      fakeAccountOnlyVault?.syncVaultFileCount,
      0,
      fakeAccountOnlyVault?.syncVaultStoredByteLength ?? null,
    )
    return createFakeDoneOutcome(null)
  }

  async connectVaultToSyncedVault(papelizVaultId: string, papelizSyncVaultId: string): Promise<PapelizSyncActionOutcome> {
    await this.waitForFakeCall('connectVaultToSyncedVault')
    if (!this.isFakeSignedIn()) return createFakeFailedOutcome('signed-out')
    if (this.isFakeAccountBanned()) return createFakeFailedOutcome('account-banned')
    if (this.readFakeVaultLockState(papelizSyncVaultId) === 'locked') return createFakeFailedOutcome('locked')
    if (this.fakeAccountOnlyVaults.some((accountOnlyVault) => accountOnlyVault.papelizSyncVaultId === papelizSyncVaultId)) {
      this.fakeDownloadedPapelizVaultIdsBySyncVaultId.set(papelizSyncVaultId, papelizVaultId)
    }
    this.runFakeFirstTransfer(papelizVaultId, 'connect')
    return createFakeDoneOutcome(null)
  }

  async turnSyncOffForVault(papelizVaultId: string): Promise<PapelizSyncActionOutcome> {
    await this.waitForFakeCall('turnSyncOffForVault')
    for (const [papelizSyncVaultId, downloadedPapelizVaultId] of this.fakeDownloadedPapelizVaultIdsBySyncVaultId) {
      if (downloadedPapelizVaultId === papelizVaultId) this.fakeDownloadedPapelizVaultIdsBySyncVaultId.delete(papelizSyncVaultId)
    }
    this.fakeKeptLinkedVaultsById.delete(papelizVaultId)
    this.changeFakeSnapshot({ syncLocalVaults: this.fakeEngineSnapshot.syncLocalVaults.filter((syncLocalVault) => syncLocalVault.papelizVaultId !== papelizVaultId) })
    this.changeFakeAccount({ syncedVaultCount: this.countFakeSyncedVaults() })
    return createFakeDoneOutcome(null)
  }

  async deleteSyncedVaultFromAccount(papelizSyncVaultId: string): Promise<PapelizSyncActionOutcome> {
    await this.waitForFakeCall('deleteSyncedVaultFromAccount')
    if (!this.isFakeSignedIn()) return createFakeFailedOutcome('signed-out')
    if (this.isFakeAccountBanned()) return createFakeFailedOutcome('account-banned')
    // As the Account Worker: a sign-in from the last 10 minutes, as Start over needs.
    if (!this.isFakeSignInFresh()) return createFakeFailedOutcome('fresh-sign-in-required')
    // Gone from the account: no device syncs it any more, and the Synced Vaults page no longer lists it.
    this.fakeDownloadedPapelizVaultIdsBySyncVaultId.delete(papelizSyncVaultId)
    this.fakeUnlockedSyncVaultIds.delete(papelizSyncVaultId)
    this.fakeVaultEncryptionKindsBySyncVaultId.delete(papelizSyncVaultId)
    this.fakeVaultPassphrasesBySyncVaultId.delete(papelizSyncVaultId)
    for (const [papelizVaultId, fakeKeptLinkedVault] of this.fakeKeptLinkedVaultsById) {
      if (fakeKeptLinkedVault.papelizSyncVaultId === papelizSyncVaultId) this.fakeKeptLinkedVaultsById.delete(papelizVaultId)
    }
    const deletedAccountOnlyVaultIndex = this.fakeAccountOnlyVaults.findIndex((accountOnlyVault) => accountOnlyVault.papelizSyncVaultId === papelizSyncVaultId)
    if (deletedAccountOnlyVaultIndex !== -1) this.fakeAccountOnlyVaults.splice(deletedAccountOnlyVaultIndex, 1)
    this.changeFakeSnapshot({
      syncLocalVaults: this.fakeEngineSnapshot.syncLocalVaults.filter((syncLocalVault) => syncLocalVault.papelizSyncVaultId !== papelizSyncVaultId),
    })
    this.changeFakeAccount({ syncedVaultCount: this.countFakeSyncedVaults() })
    return createFakeDoneOutcome(null)
  }

  async setSyncPausedOnThisDevice(isSyncPausedOnThisDevice: boolean): Promise<void> {
    await this.waitForFakeCall('setSyncPausedOnThisDevice')
    this.changeFakeSnapshot({ isSyncPausedOnThisDevice })
    this.refreshFakeLocalVaultStatuses()
  }

  async setSyncWhatSyncsChoices(syncWhatSyncsChoices: PapelizSyncWhatSyncsChoices): Promise<PapelizSyncActionOutcome> {
    await this.waitForFakeCall('setSyncWhatSyncsChoices')
    this.changeFakeSnapshot({ syncWhatSyncsChoices })
    return createFakeDoneOutcome(null)
  }

  // A vault that syncs only when pressed counts the change toward Sync Now; an automatic one has
  // nothing waiting in the fake.
  reportSyncVaultFileSaved(papelizVaultId: string, vaultFileRelativePath: string): void {
    this.fakeEngineCallNames.push('reportSyncVaultFileSaved')
    this.fakeReportedSyncVaultFileSaves.push({ papelizVaultId, vaultFileRelativePath })
    // At full storage a note or attachment saved has nothing to upload into, so the vault waits again.
    // Papeliz's own small files (the trash's record, say) go up with the delete they follow.
    const savedSyncVaultId = this.findFakeLocalSyncVaultId(papelizVaultId)
    const isPapelizSettingsFileSaved = isVaultRelativePathInsideFolder(vaultFileRelativePath, papelizVaultSettingsFolderName)
    if (savedSyncVaultId !== null && !isPapelizSettingsFileSaved && this.fakeOverStorageDeleteLandedSyncVaultIds.delete(savedSyncVaultId)) this.refreshFakeLocalVaultStatuses()
    if (this.fakeSyncVaultSyncModesByVaultId.get(papelizVaultId) !== 'when-pressed') return
    this.fakeWaitingForSyncNowFileCountsByVaultId.set(papelizVaultId, (this.fakeWaitingForSyncNowFileCountsByVaultId.get(papelizVaultId) ?? 0) + 1)
    this.refreshFakeLocalVaultStatuses()
  }

  reportSyncVaultNoteLeft(papelizVaultId: string, vaultNoteRelativePath: string): void {
    this.fakeEngineCallNames.push('reportSyncVaultNoteLeft')
    this.fakeReportedSyncVaultNoteLeaves.push({ papelizVaultId, vaultNoteRelativePath })
  }

  reportSyncVaultEntryRenamed(papelizVaultId: string, fromVaultEntryRelativePath: string, toVaultEntryRelativePath: string): void {
    this.fakeEngineCallNames.push('reportSyncVaultEntryRenamed')
    this.fakeReportedSyncVaultEntryRenames.push({ papelizVaultId, fromVaultEntryRelativePath, toVaultEntryRelativePath })
  }

  reportSyncVaultEntryMovedToTrash(papelizVaultId: string, vaultEntryRelativePath: string, vaultTrashRelativePath: string): void {
    this.fakeEngineCallNames.push('reportSyncVaultEntryMovedToTrash')
    this.fakeReportedSyncVaultEntryTrashMoves.push({ papelizVaultId, vaultEntryRelativePath, vaultTrashRelativePath })
    // At full storage a delete still lands, its rebuilt master-file page (about 5 KB) taking the account
    // a little further over its storage; the vault shows synced until the next save waits again.
    const trashedSyncVaultId = this.findFakeLocalSyncVaultId(papelizVaultId)
    const fakeSyncAccount = this.fakeEngineSnapshot.syncAccount
    if (this.fakeEngineScenario !== 'over-storage' || trashedSyncVaultId === null || fakeSyncAccount === null || this.isFakeAccountBanned()) return
    this.fakeOverStorageDeleteLandedSyncVaultIds.add(trashedSyncVaultId)
    this.addFakeVaultHistoryVersion(trashedSyncVaultId, { syncVaultVersionChangedFileCount: 1 })
    this.changeFakeAccount({ syncStorageUsedByteLength: fakeSyncAccount.syncStorageUsedByteLength + papelizSyncFakeEngineDeletePagesByteLength })
    this.refreshFakeLocalVaultStatuses()
  }

  // A detached vault, linked and done with its first transfer, waits among the kept links until it's
  // attached again. One mid-transfer stays listed, its transfer running on.
  private keepFakeDetachedVaultLinked(papelizVaultId: string): void {
    const detachedLocalVault = this.fakeEngineSnapshot.syncLocalVaults.find((syncLocalVault) => syncLocalVault.papelizVaultId === papelizVaultId)
    if (detachedLocalVault === undefined || detachedLocalVault.syncVaultTransferProgress !== null) return
    this.fakeKeptLinkedVaultsById.set(papelizVaultId, {
      papelizVaultId,
      papelizSyncVaultId: detachedLocalVault.papelizSyncVaultId,
      syncVaultEncryptionKind: detachedLocalVault.syncVaultEncryptionKind,
      syncTransferredFileCount: null,
      syncTransferFileCount: null,
    })
    this.changeFakeSnapshot({ syncLocalVaults: this.fakeEngineSnapshot.syncLocalVaults.filter((syncLocalVault) => syncLocalVault.papelizVaultId !== papelizVaultId) })
  }

  // The synced vault an attached vault here syncs with, or null when it doesn't sync.
  private findFakeLocalSyncVaultId(papelizVaultId: string): string | null {
    return this.fakeEngineSnapshot.syncLocalVaults.find((syncLocalVault) => syncLocalVault.papelizVaultId === papelizVaultId)?.papelizSyncVaultId ?? null
  }

  async sendWaitingSyncChangesNow(): Promise<void> {
    this.fakeEngineCallNames.push('sendWaitingSyncChangesNow')
  }

  async readSyncNoteClashTexts(papelizSyncClashId: string): Promise<PapelizSyncNoteClashTexts | null> {
    await this.waitForFakeCall('readSyncNoteClashTexts')
    if (this.isFakeNoteClashTextsReadHeldForPreview) return new Promise<PapelizSyncNoteClashTexts | null>(() => undefined)
    if (!this.fakeEngineSnapshot.syncNoteClashesToSettle.some((syncNoteClash) => syncNoteClash.papelizSyncClashId === papelizSyncClashId)) return null
    const otherDeviceNoteText = '# Plan\n\nGoals for the quarter.\n\nLaunch the beta in the second week.\n'
    const thisDeviceNoteText = '# Plan\n\nGoals for the quarter, the beta and the review.\n\nLaunch the beta after the security review.\n'
    return {
      baseNoteText: '# Plan\n\nGoals for the quarter.\n\nLaunch the beta.\n',
      otherDeviceNoteText,
      thisDeviceNoteText,
      syncNoteClashVersionTexts: [
        { papelizSyncNoteClashVersionId: papelizSyncFakeEnginePhoneVersionId, syncNoteClashVersionText: otherDeviceNoteText },
        { papelizSyncNoteClashVersionId: papelizSyncFakeEngineThisDeviceId, syncNoteClashVersionText: thisDeviceNoteText },
        { papelizSyncNoteClashVersionId: papelizSyncFakeEngineWorkLaptopVersionId, syncNoteClashVersionText: '# Plan\n\nGoals for the quarter.\n\nLaunch the beta next month.\n' },
      ],
    }
  }

  readonly fakeSettledSyncNoteTexts: Array<{ papelizSyncClashId: string; settledNoteText: string }> = []

  async settleSyncNoteClash(papelizSyncClashId: string, settledNoteText: string): Promise<PapelizSyncActionOutcome> {
    await this.waitForFakeCall('settleSyncNoteClash')
    this.settleFakeSyncNoteClashes([{ papelizSyncClashId, settledNoteText }])
    return createFakeDoneOutcome(null)
  }

  async settleSyncNoteClashes(syncNoteClashSettlements: readonly PapelizSyncNoteClashSettlement[]): Promise<PapelizSyncActionOutcome<PapelizSyncNoteClashSettlementReading>> {
    await this.waitForFakeCall('settleSyncNoteClashes')
    const settledSyncClashIds = this.settleFakeSyncNoteClashes(syncNoteClashSettlements)
    if (settledSyncClashIds.length === 0) return createFakeFailedOutcome('not-found')
    return createFakeDoneOutcome({ settledSyncClashIds })
  }

  // Each open one is settled at once, in one go, as the engine's one sync does.
  private settleFakeSyncNoteClashes(syncNoteClashSettlements: readonly Pick<PapelizSyncNoteClashSettlement, 'papelizSyncClashId' | 'settledNoteText'>[]): string[] {
    const openSyncClashIds = new Set(this.fakeEngineSnapshot.syncNoteClashesToSettle.map((syncNoteClash) => syncNoteClash.papelizSyncClashId))
    const settledSyncClashIds: string[] = []
    for (const syncNoteClashSettlement of syncNoteClashSettlements) {
      if (!openSyncClashIds.has(syncNoteClashSettlement.papelizSyncClashId)) continue
      this.fakeSettledSyncNoteTexts.push({ papelizSyncClashId: syncNoteClashSettlement.papelizSyncClashId, settledNoteText: syncNoteClashSettlement.settledNoteText })
      settledSyncClashIds.push(syncNoteClashSettlement.papelizSyncClashId)
    }
    this.changeFakeSnapshot({
      syncNoteClashesToSettle: this.fakeEngineSnapshot.syncNoteClashesToSettle.filter((syncNoteClash) => !settledSyncClashIds.includes(syncNoteClash.papelizSyncClashId)),
    })
    this.refreshFakeLocalVaultStatuses()
    return settledSyncClashIds
  }

  // Download them again shows Syncing while the files come back (at once in tests); They were deleted
  // clears them at once.
  async downloadMissingSyncFilesAgain(papelizVaultId: string): Promise<PapelizSyncActionOutcome> {
    await this.waitForFakeCall('downloadMissingSyncFilesAgain')
    const papelizSyncVaultId = this.readFakeMissingFilesSyncVaultId(papelizVaultId)
    if (papelizSyncVaultId === null) return createFakeFailedOutcome('not-found')
    const fakeMissingFileCount = this.fakeMissingFileCountsBySyncVaultId.get(papelizSyncVaultId) ?? 0
    this.fakeMissingFileCountsBySyncVaultId.delete(papelizSyncVaultId)
    if (this.fakeCallDelayMilliseconds === 0) {
      this.refreshFakeLocalVaultStatuses()
      return createFakeDoneOutcome(null)
    }
    this.setFakeSyncVaultStatus(papelizVaultId, { syncStatusKind: 'syncing', syncingFileCount: fakeMissingFileCount }, null)
    setTimeout(() => this.refreshFakeLocalVaultStatuses(), 4 * this.fakeCallDelayMilliseconds)
    return createFakeDoneOutcome(null)
  }

  async confirmMissingSyncFilesDeleted(papelizVaultId: string): Promise<PapelizSyncActionOutcome> {
    await this.waitForFakeCall('confirmMissingSyncFilesDeleted')
    const papelizSyncVaultId = this.readFakeMissingFilesSyncVaultId(papelizVaultId)
    if (papelizSyncVaultId === null) return createFakeFailedOutcome('not-found')
    this.fakeMissingFileCountsBySyncVaultId.delete(papelizSyncVaultId)
    this.refreshFakeLocalVaultStatuses()
    return createFakeDoneOutcome(null)
  }

  // The synced vault of an attached vault with files missing here, or null.
  private readFakeMissingFilesSyncVaultId(papelizVaultId: string): string | null {
    const papelizSyncVaultId = this.fakeEngineSnapshot.syncLocalVaults.find((syncLocalVault) => syncLocalVault.papelizVaultId === papelizVaultId)?.papelizSyncVaultId
    return papelizSyncVaultId !== undefined && this.fakeMissingFileCountsBySyncVaultId.has(papelizSyncVaultId) ? papelizSyncVaultId : null
  }

  // Sync mode and Sync Now ------------------------------------------------------------------------

  async setSyncVaultSyncMode(papelizVaultId: string, syncVaultSyncMode: PapelizSyncVaultSyncMode): Promise<PapelizSyncActionOutcome> {
    await this.waitForFakeCall('setSyncVaultSyncMode')
    if (!this.fakeEngineSnapshot.syncLocalVaults.some((syncLocalVault) => syncLocalVault.papelizVaultId === papelizVaultId)) return createFakeFailedOutcome('not-found')
    this.fakeSyncVaultSyncModesByVaultId.set(papelizVaultId, syncVaultSyncMode)
    // Back to automatic: what waited for Sync Now goes now.
    if (syncVaultSyncMode === 'automatic') this.sendFakeChangesWaitingForSyncNow(papelizVaultId)
    this.refreshFakeLocalVaultStatuses()
    return createFakeDoneOutcome(null)
  }

  // Shows Syncing for a moment in the dev server (at once in tests), then the steady status. Past the
  // hidden limit in `syncing-soon` it's queued, and the status keeps saying it syncs soon.
  async syncVaultNow(papelizVaultId: string): Promise<PapelizSyncActionOutcome> {
    await this.waitForFakeCall('syncVaultNow')
    if (!this.isFakeSignedIn()) return createFakeFailedOutcome('signed-out')
    if (this.isFakeAccountBanned()) return createFakeFailedOutcome('account-banned')
    const syncLocalVault = this.fakeEngineSnapshot.syncLocalVaults.find((otherLocalVault) => otherLocalVault.papelizVaultId === papelizVaultId)
    if (syncLocalVault === undefined) return createFakeFailedOutcome('not-found')
    if (syncLocalVault.syncVaultLockState === 'locked') return createFakeFailedOutcome('locked')
    if (isPapelizSyncFakeEngineSubscriptionEnded(this.fakeEngineSnapshot.syncAccount)) return createFakeFailedOutcome('read-only')
    if (syncLocalVault.syncVaultTransferProgress !== null) return createFakeDoneOutcome(null)
    if (this.fakeEngineScenario === 'syncing-soon' && this.fakeCurrentTime() < this.fakeSyncingSoonUntil) return createFakeDoneOutcome(null)
    const sentFileCount = this.sendFakeChangesWaitingForSyncNow(papelizVaultId)
    this.fakeSyncNowAtsBySyncVaultId.set(syncLocalVault.papelizSyncVaultId, this.fakeCurrentTime())
    if (this.fakeCallDelayMilliseconds === 0) {
      this.refreshFakeLocalVaultStatuses()
      return createFakeDoneOutcome(null)
    }
    this.setFakeSyncVaultStatus(papelizVaultId, { syncStatusKind: 'syncing', syncingFileCount: Math.max(1, sentFileCount) }, null)
    setTimeout(() => this.refreshFakeLocalVaultStatuses(), 3 * this.fakeCallDelayMilliseconds)
    return createFakeDoneOutcome(null)
  }

  // The changes waiting for Sync Now become one sync, kept as a version of the vault. Returns how many.
  private sendFakeChangesWaitingForSyncNow(papelizVaultId: string): number {
    const waitingForSyncNowFileCount = this.fakeWaitingForSyncNowFileCountsByVaultId.get(papelizVaultId) ?? 0
    this.fakeWaitingForSyncNowFileCountsByVaultId.delete(papelizVaultId)
    const papelizSyncVaultId = this.fakeEngineSnapshot.syncLocalVaults.find((syncLocalVault) => syncLocalVault.papelizVaultId === papelizVaultId)?.papelizSyncVaultId
    if (papelizSyncVaultId !== undefined && waitingForSyncNowFileCount > 0) {
      this.addFakeVaultHistoryVersion(papelizSyncVaultId, { syncVaultVersionChangedFileCount: waitingForSyncNowFileCount })
    }
    return waitingForSyncNowFileCount
  }

  // Version history -------------------------------------------------------------------------------

  // Whether the account has this synced vault, here or not.
  private hasFakeAccountVault(papelizSyncVaultId: string): boolean {
    return (
      this.fakeEngineSnapshot.syncLocalVaults.some((syncLocalVault) => syncLocalVault.papelizSyncVaultId === papelizSyncVaultId) ||
      this.fakeAccountOnlyVaults.some((accountOnlyVault) => accountOnlyVault.papelizSyncVaultId === papelizSyncVaultId)
    )
  }

  // The vault's kept versions, newest first: those added since the fake started, then its first ones
  // within the plan's history, without those Free Up Space deleted. The newest always stays.
  private listFakeVaultHistoryVersions(papelizSyncVaultId: string): PapelizSyncFakeVaultHistoryVersion[] {
    const fakeSyncAccount = this.fakeEngineSnapshot.syncAccount
    const historyDayCount = fakeSyncAccount?.syncVisiblePlanLimits?.syncNoteHistoryDayCount ?? papelizSyncFakeEnginePlanLimits.free.syncNoteHistoryDayCount
    const oldestKeptAt = this.fakeCurrentTime() - historyDayCount * papelizSyncFakeEngineDayMilliseconds
    const isChangedFileCountReadable = this.readFakeVaultLockState(papelizSyncVaultId) === 'unlocked'
    const keptVaultHistoryVersions = [
      ...(this.fakeAddedVaultHistoryVersionsBySyncVaultId.get(papelizSyncVaultId) ?? []),
      ...buildPapelizSyncFakeVaultHistoryVersions(papelizSyncVaultId, this.fakeEngineStartedAt, isChangedFileCountReadable),
    ].filter((fakeVaultHistoryVersion) => fakeVaultHistoryVersion.vaultHistoryVersion.syncVaultVersionSavedAt >= oldestKeptAt)
    const deletedBeforeTime = this.fakeVaultHistoryDeletedBeforeTimesBySyncVaultId.get(papelizSyncVaultId)
    if (deletedBeforeTime === undefined) return keptVaultHistoryVersions
    return keptVaultHistoryVersions.filter(
      (fakeVaultHistoryVersion, vaultHistoryIndex) => vaultHistoryIndex === 0 || fakeVaultHistoryVersion.vaultHistoryVersion.syncVaultVersionSavedAt >= deletedBeforeTime,
    )
  }

  // A new newest version, synced from this device now.
  private addFakeVaultHistoryVersion(papelizSyncVaultId: string, vaultHistoryVersionFields: Partial<PapelizSyncVaultHistoryVersionReading>): PapelizSyncVaultHistoryVersionReading {
    this.fakeAddedVaultHistoryVersionCount += 1
    const vaultHistoryVersion: PapelizSyncVaultHistoryVersionReading = {
      papelizSyncVaultVersionId: `${papelizSyncVaultId}:added${this.fakeAddedVaultHistoryVersionCount}`,
      syncVaultVersionSavedAt: this.fakeCurrentTime(),
      syncVaultVersionDeviceName: this.fakeThisDeviceName,
      isSyncVaultVersionFromThisDevice: true,
      syncVaultVersionChangedFileCount: null,
      syncVaultVersionRestoredFromSavedAt: null,
      ...vaultHistoryVersionFields,
    }
    this.fakeAddedVaultHistoryVersionsBySyncVaultId.set(papelizSyncVaultId, [
      { vaultHistoryVersion, fakeFreedStoredByteLength: 200_000 },
      ...(this.fakeAddedVaultHistoryVersionsBySyncVaultId.get(papelizSyncVaultId) ?? []),
    ])
    return vaultHistoryVersion
  }

  async listSyncVaultHistoryVersions(papelizSyncVaultId: string): Promise<PapelizSyncActionOutcome<PapelizSyncVaultHistoryVersionReading[]>> {
    await this.waitForFakeCall('listSyncVaultHistoryVersions')
    if (!this.isFakeSignedIn()) return createFakeFailedOutcome('signed-out')
    if (this.isFakeAccountBanned()) return createFakeFailedOutcome('account-banned')
    if (!this.hasFakeAccountVault(papelizSyncVaultId)) return createFakeFailedOutcome('not-found')
    return createFakeDoneOutcome(this.listFakeVaultHistoryVersions(papelizSyncVaultId).map((fakeVaultHistoryVersion) => fakeVaultHistoryVersion.vaultHistoryVersion))
  }

  // The restore is a new newest version; a vault open here shows Syncing for a moment in the dev server.
  async restoreSyncVaultHistoryVersion(papelizSyncVaultId: string, papelizSyncVaultVersionId: string): Promise<PapelizSyncActionOutcome> {
    await this.waitForFakeCall('restoreSyncVaultHistoryVersion')
    if (!this.isFakeSignedIn()) return createFakeFailedOutcome('signed-out')
    if (this.isFakeAccountBanned()) return createFakeFailedOutcome('account-banned')
    if (!this.hasFakeAccountVault(papelizSyncVaultId)) return createFakeFailedOutcome('not-found')
    if (isPapelizSyncFakeEngineSubscriptionEnded(this.fakeEngineSnapshot.syncAccount)) return createFakeFailedOutcome('read-only')
    if (this.readFakeVaultLockState(papelizSyncVaultId) === 'locked') return createFakeFailedOutcome('locked')
    const fakeVaultHistoryVersions = this.listFakeVaultHistoryVersions(papelizSyncVaultId)
    const restoredVersionIndex = fakeVaultHistoryVersions.findIndex(
      (fakeVaultHistoryVersion) => fakeVaultHistoryVersion.vaultHistoryVersion.papelizSyncVaultVersionId === papelizSyncVaultVersionId,
    )
    const restoredVaultVersion = fakeVaultHistoryVersions[restoredVersionIndex]?.vaultHistoryVersion
    if (restoredVaultVersion === undefined) return createFakeFailedOutcome('not-found')
    // The newest is the vault as it is: nothing to put back.
    if (restoredVersionIndex === 0) return createFakeDoneOutcome(null)
    const papelizVaultId = this.fakeEngineSnapshot.syncLocalVaults.find((syncLocalVault) => syncLocalVault.papelizSyncVaultId === papelizSyncVaultId)?.papelizVaultId
    if (papelizVaultId !== undefined) this.sendFakeChangesWaitingForSyncNow(papelizVaultId)
    this.addFakeVaultHistoryVersion(papelizSyncVaultId, { syncVaultVersionRestoredFromSavedAt: restoredVaultVersion.syncVaultVersionSavedAt })
    if (papelizVaultId === undefined || this.fakeCallDelayMilliseconds === 0) {
      this.refreshFakeLocalVaultStatuses()
      return createFakeDoneOutcome(null)
    }
    this.setFakeSyncVaultStatus(papelizVaultId, { syncStatusKind: 'syncing', syncingFileCount: 12 }, null)
    setTimeout(() => this.refreshFakeLocalVaultStatuses(), 4 * this.fakeCallDelayMilliseconds)
    return createFakeDoneOutcome(null)
  }

  // A note's old versions ---------------------------------------------------------------------------

  private readFakeNoteKey(papelizVaultId: string, vaultNoteRelativePath: string): string {
    return `${papelizVaultId}\n${vaultNoteRelativePath}`
  }

  // The attached vault a note is in, or why its versions can't be read.
  private readFakeNoteVaultOutcome(papelizVaultId: string): PapelizSyncActionOutcome<PapelizSyncLocalVaultReading> {
    if (!this.isFakeSignedIn()) return createFakeFailedOutcome('signed-out')
    if (this.isFakeAccountBanned()) return createFakeFailedOutcome('account-banned')
    const syncLocalVault = this.fakeEngineSnapshot.syncLocalVaults.find((otherLocalVault) => otherLocalVault.papelizVaultId === papelizVaultId)
    if (syncLocalVault === undefined) return createFakeFailedOutcome('not-found')
    if (syncLocalVault.syncVaultLockState === 'locked') return createFakeFailedOutcome('locked')
    return createFakeDoneOutcome(syncLocalVault)
  }

  // The note's versions, its current one first: those a restore added, then three of the vault's first
  // versions it changed in, without those deleted.
  private listFakeNoteVersions(syncLocalVault: PapelizSyncLocalVaultReading, vaultNoteRelativePath: string): PapelizSyncNoteVersionReading[] {
    const fakeNoteKey = this.readFakeNoteKey(syncLocalVault.papelizVaultId, vaultNoteRelativePath)
    const firstVaultHistoryVersions = buildPapelizSyncFakeVaultHistoryVersions(syncLocalVault.papelizSyncVaultId, this.fakeEngineStartedAt, true)
    const firstNoteVersions = papelizSyncFakeEngineNoteVersionHistoryIndexes.flatMap((vaultHistoryIndex, noteVersionIndex): PapelizSyncNoteVersionReading[] => {
      const vaultHistoryVersion = firstVaultHistoryVersions[vaultHistoryIndex]?.vaultHistoryVersion
      if (vaultHistoryVersion === undefined) return []
      return [
        {
          papelizSyncVaultVersionId: vaultHistoryVersion.papelizSyncVaultVersionId,
          syncNoteVersionSavedAt: vaultHistoryVersion.syncVaultVersionSavedAt,
          syncNoteVersionDeviceName: vaultHistoryVersion.syncVaultVersionDeviceName,
          isSyncNoteVersionFromThisDevice: vaultHistoryVersion.isSyncVaultVersionFromThisDevice,
          syncNoteVersionStoredByteLength: papelizSyncFakeEngineNoteVersionByteLengths[noteVersionIndex] ?? 1024,
          isSyncNoteDeletedInVersion: false,
        },
      ]
    })
    const deletedNoteVersionIds = this.fakeDeletedNoteVersionIdsByNoteKey.get(fakeNoteKey)
    return [...(this.fakeAddedNoteVersionsByNoteKey.get(fakeNoteKey) ?? []), ...firstNoteVersions].filter(
      (noteVersion) => !deletedNoteVersionIds?.has(noteVersion.papelizSyncVaultVersionId),
    )
  }

  async listSyncNoteVersions(papelizVaultId: string, vaultNoteRelativePath: string): Promise<PapelizSyncActionOutcome<PapelizSyncNoteVersionReading[]>> {
    await this.waitForFakeCall('listSyncNoteVersions')
    const noteVaultOutcome = this.readFakeNoteVaultOutcome(papelizVaultId)
    if (noteVaultOutcome.syncActionOutcome === 'failed') return noteVaultOutcome
    return createFakeDoneOutcome(this.listFakeNoteVersions(noteVaultOutcome.syncActionDoneValue, vaultNoteRelativePath))
  }

  async readSyncNoteVersionBytes(papelizVaultId: string, vaultNoteRelativePath: string, papelizSyncVaultVersionId: string): Promise<PapelizSyncActionOutcome<Uint8Array>> {
    await this.waitForFakeCall('readSyncNoteVersionBytes')
    const noteVaultOutcome = this.readFakeNoteVaultOutcome(papelizVaultId)
    if (noteVaultOutcome.syncActionOutcome === 'failed') return noteVaultOutcome
    const noteVersion = this.listFakeNoteVersions(noteVaultOutcome.syncActionDoneValue, vaultNoteRelativePath).find(
      (listedNoteVersion) => listedNoteVersion.papelizSyncVaultVersionId === papelizSyncVaultVersionId,
    )
    if (noteVersion === undefined) return createFakeFailedOutcome('not-found')
    return createFakeDoneOutcome(new TextEncoder().encode(`This note as it was on ${new Date(noteVersion.syncNoteVersionSavedAt).toLocaleString()}, from the fake engine.\n`))
  }

  // The restored text becomes the note's newest version, in a new version of the vault.
  async restoreSyncNoteVersion(papelizVaultId: string, vaultNoteRelativePath: string, papelizSyncVaultVersionId: string): Promise<PapelizSyncActionOutcome> {
    await this.waitForFakeCall('restoreSyncNoteVersion')
    const noteVaultOutcome = this.readFakeNoteVaultOutcome(papelizVaultId)
    if (noteVaultOutcome.syncActionOutcome === 'failed') return noteVaultOutcome
    const syncLocalVault = noteVaultOutcome.syncActionDoneValue
    const restoredNoteVersion = this.listFakeNoteVersions(syncLocalVault, vaultNoteRelativePath).find(
      (listedNoteVersion) => listedNoteVersion.papelizSyncVaultVersionId === papelizSyncVaultVersionId,
    )
    if (restoredNoteVersion === undefined) return createFakeFailedOutcome('not-found')
    const restoreVaultVersion = this.addFakeVaultHistoryVersion(syncLocalVault.papelizSyncVaultId, { syncVaultVersionChangedFileCount: 1 })
    const fakeNoteKey = this.readFakeNoteKey(papelizVaultId, vaultNoteRelativePath)
    this.fakeAddedNoteVersionsByNoteKey.set(fakeNoteKey, [
      {
        papelizSyncVaultVersionId: restoreVaultVersion.papelizSyncVaultVersionId,
        syncNoteVersionSavedAt: restoreVaultVersion.syncVaultVersionSavedAt,
        syncNoteVersionDeviceName: restoreVaultVersion.syncVaultVersionDeviceName,
        isSyncNoteVersionFromThisDevice: restoreVaultVersion.isSyncVaultVersionFromThisDevice,
        syncNoteVersionStoredByteLength: restoredNoteVersion.syncNoteVersionStoredByteLength,
        isSyncNoteDeletedInVersion: false,
      },
      ...(this.fakeAddedNoteVersionsByNoteKey.get(fakeNoteKey) ?? []),
    ])
    return createFakeDoneOutcome(null)
  }

  async deleteSyncNoteOldVersion(
    papelizVaultId: string,
    vaultNoteRelativePath: string,
    papelizSyncVaultVersionId: string,
  ): Promise<PapelizSyncActionOutcome<PapelizSyncOldVersionDeletionReading>> {
    await this.waitForFakeCall('deleteSyncNoteOldVersion')
    return this.deleteFakeNoteOldVersions(papelizVaultId, vaultNoteRelativePath, papelizSyncVaultVersionId)
  }

  async deleteSyncNoteOldVersions(papelizVaultId: string, vaultNoteRelativePath: string): Promise<PapelizSyncActionOutcome<PapelizSyncOldVersionDeletionReading>> {
    await this.waitForFakeCall('deleteSyncNoteOldVersions')
    return this.deleteFakeNoteOldVersions(papelizVaultId, vaultNoteRelativePath, null)
  }

  // One old version, or every one (null); the newest is never one of them.
  private deleteFakeNoteOldVersions(
    papelizVaultId: string,
    vaultNoteRelativePath: string,
    papelizSyncVaultVersionId: string | null,
  ): PapelizSyncActionOutcome<PapelizSyncOldVersionDeletionReading> {
    const noteVaultOutcome = this.readFakeNoteVaultOutcome(papelizVaultId)
    if (noteVaultOutcome.syncActionOutcome === 'failed') return noteVaultOutcome
    const [newestNoteVersion, ...oldNoteVersions] = this.listFakeNoteVersions(noteVaultOutcome.syncActionDoneValue, vaultNoteRelativePath)
    const deletedOldNoteVersions = oldNoteVersions.filter(
      (oldNoteVersion) => papelizSyncVaultVersionId === null || oldNoteVersion.papelizSyncVaultVersionId === papelizSyncVaultVersionId,
    )
    if (newestNoteVersion === undefined || (papelizSyncVaultVersionId !== null && deletedOldNoteVersions.length === 0)) return createFakeFailedOutcome('not-found')
    const fakeNoteKey = this.readFakeNoteKey(papelizVaultId, vaultNoteRelativePath)
    const deletedNoteVersionIds = this.fakeDeletedNoteVersionIdsByNoteKey.get(fakeNoteKey) ?? new Set<string>()
    for (const deletedOldNoteVersion of deletedOldNoteVersions) deletedNoteVersionIds.add(deletedOldNoteVersion.papelizSyncVaultVersionId)
    this.fakeDeletedNoteVersionIdsByNoteKey.set(fakeNoteKey, deletedNoteVersionIds)
    const syncFreedStoredByteLength = deletedOldNoteVersions.reduce((freedByteSum, deletedOldNoteVersion) => freedByteSum + deletedOldNoteVersion.syncNoteVersionStoredByteLength, 0)
    this.freeFakeStorage(syncFreedStoredByteLength)
    return createFakeDoneOutcome({ syncOldVersionCount: deletedOldNoteVersions.length, syncFreedStoredByteLength })
  }

  // Free Up Space -----------------------------------------------------------------------------------

  // The kept versions saved before the time (every one but the newest when null), and what deleting
  // them frees.
  private readFakeVaultHistorySpace(papelizSyncVaultId: string, syncVaultHistoryDeletedBeforeTime: number | null): PapelizSyncVaultHistoryDeletionReading {
    const deletedVaultHistoryVersions = this.listFakeVaultHistoryVersions(papelizSyncVaultId)
      .slice(1)
      .filter(
        (fakeVaultHistoryVersion) => syncVaultHistoryDeletedBeforeTime === null || fakeVaultHistoryVersion.vaultHistoryVersion.syncVaultVersionSavedAt < syncVaultHistoryDeletedBeforeTime,
      )
    return {
      syncDeletedVaultVersionCount: deletedVaultHistoryVersions.length,
      syncFreedStoredByteLength: deletedVaultHistoryVersions.reduce((freedByteSum, fakeVaultHistoryVersion) => freedByteSum + fakeVaultHistoryVersion.fakeFreedStoredByteLength, 0),
    }
  }

  async readSyncVaultHistorySpace(papelizSyncVaultId: string, syncVaultHistoryDeletedBeforeTime: number | null): Promise<PapelizSyncActionOutcome<PapelizSyncVaultHistoryDeletionReading>> {
    await this.waitForFakeCall('readSyncVaultHistorySpace')
    if (!this.isFakeSignedIn()) return createFakeFailedOutcome('signed-out')
    if (this.isFakeAccountBanned()) return createFakeFailedOutcome('account-banned')
    if (!this.hasFakeAccountVault(papelizSyncVaultId)) return createFakeFailedOutcome('not-found')
    return createFakeDoneOutcome(this.readFakeVaultHistorySpace(papelizSyncVaultId, syncVaultHistoryDeletedBeforeTime))
  }

  async deleteSyncVaultHistory(papelizSyncVaultId: string, syncVaultHistoryDeletedBeforeTime: number | null): Promise<PapelizSyncActionOutcome<PapelizSyncVaultHistoryDeletionReading>> {
    await this.waitForFakeCall('deleteSyncVaultHistory')
    if (!this.isFakeSignedIn()) return createFakeFailedOutcome('signed-out')
    if (this.isFakeAccountBanned()) return createFakeFailedOutcome('account-banned')
    if (!this.hasFakeAccountVault(papelizSyncVaultId)) return createFakeFailedOutcome('not-found')
    const vaultHistoryDeletion = this.readFakeVaultHistorySpace(papelizSyncVaultId, syncVaultHistoryDeletedBeforeTime)
    const newDeletedBeforeTime = syncVaultHistoryDeletedBeforeTime ?? Number.POSITIVE_INFINITY
    const earlierDeletedBeforeTime = this.fakeVaultHistoryDeletedBeforeTimesBySyncVaultId.get(papelizSyncVaultId) ?? Number.NEGATIVE_INFINITY
    this.fakeVaultHistoryDeletedBeforeTimesBySyncVaultId.set(papelizSyncVaultId, Math.max(newDeletedBeforeTime, earlierDeletedBeforeTime))
    this.freeFakeStorage(vaultHistoryDeletion.syncFreedStoredByteLength)
    return createFakeDoneOutcome(vaultHistoryDeletion)
  }

  // Storage drops at once, as the engine reads the account again after a delete.
  private freeFakeStorage(syncFreedStoredByteLength: number): void {
    const syncAccount = this.fakeEngineSnapshot.syncAccount
    if (syncAccount === null || syncFreedStoredByteLength <= 0) return
    this.changeFakeAccount({ syncStorageUsedByteLength: Math.max(0, syncAccount.syncStorageUsedByteLength - syncFreedStoredByteLength) })
    this.refreshFakeLocalVaultStatuses()
  }
}

export function createPapelizSyncFakeEngine(fakeEngineOptions: PapelizSyncFakeEngineOptions): PapelizSyncFakeEngine {
  return new PapelizSyncFakeEngine(fakeEngineOptions)
}

// The fake's storage place for a new account, as the screens passed it.
export function readPapelizSyncFakeEngineStoragePlaceForNewAccount(papelizSyncFakeEngine: PapelizSyncFakeEngine): PapelizSyncStoragePlace | null {
  return papelizSyncFakeEngine.fakeLastSignInOptions?.papelizSyncStoragePlaceForNewAccount ?? null
}
