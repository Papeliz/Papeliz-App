import { describe, expect, it } from 'vitest'
import type { PapelizSyncAccountReading, PapelizSyncLocalVaultReading, PapelizSyncStatusReading } from './papeliz-sync-engine-contract'
import { isAnyPapelizSyncVaultWaitingOnOverStorage, isPapelizSyncOverStorageNoticeShown } from './papeliz-sync-over-storage-notice'

// The Sync page's "Your Sync storage is full" notice: from the account's own storage numbers, so a delete
// that lands at full storage, leaving the vault synced and the account still over, keeps it up.

const testStorageByteLimit = 5e9

function createTestSyncAccount(syncStorageUsedByteLength: number, syncAccountReadAt: number): PapelizSyncAccountReading {
  return {
    papelizSyncAccountId: 'pzacct_test',
    papelizSyncStoragePlace: 'apac',
    syncPlanName: 'plus',
    syncSubscriptionState: 'active',
    syncSubscriptionRenewsAt: null,
    syncSubscriptionEndsAt: null,
    syncReadOnlyUntil: null,
    syncSyncedCopyDeletedAt: null,
    syncVisiblePlanLimits: {
      syncStorageByteLimit: testStorageByteLimit,
      syncedVaultLimit: 20,
      syncFilesPerVaultLimit: 100_000,
      syncLargestFileByteLimit: 200e6,
      syncNoteHistoryMonthCount: 12,
      syncNoteHistoryDayCount: 360,
      syncAttachmentHistoryDayCount: 90,
      syncConnectedDeviceLimit: 'unlimited',
    },
    syncStorageUsedByteLength,
    syncedVaultCount: 1,
    isSyncAccountPaused: false,
    syncAccountReadAt,
  }
}

function createTestLocalVault(syncVaultStatus: PapelizSyncStatusReading): PapelizSyncLocalVaultReading {
  return {
    papelizVaultId: 'vault-a',
    papelizSyncVaultId: 'pzvault_a',
    syncVaultEncryptionKind: 'standard',
    syncVaultLockState: 'unlocked',
    syncVaultSyncMode: 'automatic',
    syncVaultStatus,
    syncVaultTransferProgress: null,
  }
}

const waitingOnOverStorage: PapelizSyncStatusReading = { syncStatusKind: 'waiting', syncWaitingFileCount: 3, syncWaitingReason: 'over-storage', syncResumesAt: null }
const syncedNow: PapelizSyncStatusReading = { syncStatusKind: 'synced', syncLastSyncedAt: 2_000 }

describe('the over-storage notice', () => {
  it('reads a wait on full storage from the vaults, and no other wait', () => {
    expect(isAnyPapelizSyncVaultWaitingOnOverStorage([createTestLocalVault(waitingOnOverStorage)])).toBe(true)
    expect(isAnyPapelizSyncVaultWaitingOnOverStorage([createTestLocalVault(syncedNow)])).toBe(false)
    expect(
      isAnyPapelizSyncVaultWaitingOnOverStorage([createTestLocalVault({ syncStatusKind: 'waiting', syncWaitingFileCount: 1, syncWaitingReason: 'limit-reached', syncResumesAt: null })]),
    ).toBe(false)
  })

  it('stays up after a delete lands at full storage: the vault shows synced, and the account is still over', () => {
    expect(
      isPapelizSyncOverStorageNoticeShown({
        syncAccount: createTestSyncAccount(testStorageByteLimit + 4_955, 3_000),
        isAnySyncVaultWaitingOnOverStorage: false,
        accountReadAtWhenOverStorageWaitEnded: 1_000,
      }),
    ).toBe(true)
  })

  it('shows while a vault waits on full storage, even when the account was read before it filled', () => {
    expect(
      isPapelizSyncOverStorageNoticeShown({ syncAccount: createTestSyncAccount(0.99 * testStorageByteLimit, 1_000), isAnySyncVaultWaitingOnOverStorage: true, accountReadAtWhenOverStorageWaitEnded: null }),
    ).toBe(true)
  })

  it('stays up once that wait ends, until the account is read again after it', () => {
    const syncAccountReadBeforeTheWaitEnded = createTestSyncAccount(0.99 * testStorageByteLimit, 1_000)
    expect(
      isPapelizSyncOverStorageNoticeShown({ syncAccount: syncAccountReadBeforeTheWaitEnded, isAnySyncVaultWaitingOnOverStorage: false, accountReadAtWhenOverStorageWaitEnded: 1_000 }),
    ).toBe(true)
    // Read again after: still over keeps it, room drops it.
    expect(
      isPapelizSyncOverStorageNoticeShown({
        syncAccount: createTestSyncAccount(testStorageByteLimit + 4_955, 2_500),
        isAnySyncVaultWaitingOnOverStorage: false,
        accountReadAtWhenOverStorageWaitEnded: 1_000,
      }),
    ).toBe(true)
    expect(
      isPapelizSyncOverStorageNoticeShown({
        syncAccount: createTestSyncAccount(0.6 * testStorageByteLimit, 2_500),
        isAnySyncVaultWaitingOnOverStorage: false,
        accountReadAtWhenOverStorageWaitEnded: 1_000,
      }),
    ).toBe(false)
  })

  it('is down with room and nothing waiting, and on a plan the page doesn’t know yet', () => {
    expect(
      isPapelizSyncOverStorageNoticeShown({ syncAccount: createTestSyncAccount(0.24 * testStorageByteLimit, 1_000), isAnySyncVaultWaitingOnOverStorage: false, accountReadAtWhenOverStorageWaitEnded: null }),
    ).toBe(false)
    expect(
      isPapelizSyncOverStorageNoticeShown({
        syncAccount: { ...createTestSyncAccount(testStorageByteLimit, 1_000), syncVisiblePlanLimits: null },
        isAnySyncVaultWaitingOnOverStorage: false,
        accountReadAtWhenOverStorageWaitEnded: null,
      }),
    ).toBe(false)
  })
})
