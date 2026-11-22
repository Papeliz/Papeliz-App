import { describe, expect, it } from 'vitest'
import type { PapelizSyncEngineSnapshot, PapelizSyncSignInReading } from '../sync/papeliz-sync-engine-contract'
import { readPapelizRecentVaultSyncBadgeKind, readPapelizRecentVaultSyncBadges } from './papeliz-recent-vault-sync-badges'

function createTestSyncEngineSnapshot(syncSignIn: PapelizSyncSignInReading, isSyncAccountBanned = false): PapelizSyncEngineSnapshot {
  return {
    syncSignIn,
    syncAccount: null,
    isSyncPausedOnThisDevice: false,
    syncWhatSyncsChoices: { isAttachmentSyncOn: true, isAssistantChatSyncOn: true, isAppSettingSyncOn: true },
    syncLocalVaults: [],
    syncLinkedLocalVaults: [
      { papelizVaultId: 'work-vault', papelizSyncVaultId: 'pzvault_work', syncVaultEncryptionKind: 'standard', syncVaultLockState: 'unlocked', isFirstDownloadUnfinished: false },
      { papelizVaultId: 'journal-vault', papelizSyncVaultId: 'pzvault_journal', syncVaultEncryptionKind: 'end-to-end', syncVaultLockState: 'locked', isFirstDownloadUnfinished: false },
    ],
    syncNoteClashesToSettle: [],
    syncAccountBan: isSyncAccountBanned ? { syncAccountBannedAt: 1_700_000_000_000 } : null,
  }
}

const testSignedInReading: PapelizSyncSignInReading = {
  syncSignInKind: 'signed-in',
  papelizSyncAccountId: 'pzacct_test',
  papelizSyncDeviceId: 'pzdev_test',
  syncSignInEmailAddress: null,
  syncSignInMethod: null,
}

describe('the Recent Vaults sync badges', () => {
  it('calls every vault Local on a device that has never used Sync, without the engine', () => {
    const recentVaultSyncBadges = readPapelizRecentVaultSyncBadges({ isPapelizSyncExpectedOnThisDevice: false, syncEngineSnapshot: null })
    expect(recentVaultSyncBadges).toEqual({ recentVaultSyncedVaultIds: new Set(), isSyncAccountClosed: false })
    expect(recentVaultSyncBadges === null ? null : readPapelizRecentVaultSyncBadgeKind(recentVaultSyncBadges, 'work-vault')).toBe('local')
  })

  it('shows no badge while the engine loads on a device that uses Sync', () => {
    expect(readPapelizRecentVaultSyncBadges({ isPapelizSyncExpectedOnThisDevice: true, syncEngineSnapshot: null })).toBeNull()
  })

  it('reads the linked vaults while signed in: Sync for them, Local for the rest', () => {
    const recentVaultSyncBadges = readPapelizRecentVaultSyncBadges({ isPapelizSyncExpectedOnThisDevice: true, syncEngineSnapshot: createTestSyncEngineSnapshot(testSignedInReading) })
    expect(recentVaultSyncBadges).toEqual({ recentVaultSyncedVaultIds: new Set(['work-vault', 'journal-vault']), isSyncAccountClosed: false })
    if (recentVaultSyncBadges === null) throw new Error('expected the badges')
    expect(readPapelizRecentVaultSyncBadgeKind(recentVaultSyncBadges, 'work-vault')).toBe('sync')
    expect(readPapelizRecentVaultSyncBadgeKind(recentVaultSyncBadges, 'journal-vault')).toBe('sync')
    expect(readPapelizRecentVaultSyncBadgeKind(recentVaultSyncBadges, 'recipes-vault')).toBe('local')
  })

  it('calls the linked vaults Sync closed while signed in to a closed account, and the rest Local', () => {
    const recentVaultSyncBadges = readPapelizRecentVaultSyncBadges({ isPapelizSyncExpectedOnThisDevice: true, syncEngineSnapshot: createTestSyncEngineSnapshot(testSignedInReading, true) })
    if (recentVaultSyncBadges === null) throw new Error('expected the badges')
    expect(recentVaultSyncBadges.isSyncAccountClosed).toBe(true)
    expect(readPapelizRecentVaultSyncBadgeKind(recentVaultSyncBadges, 'work-vault')).toBe('sync-closed')
    expect(readPapelizRecentVaultSyncBadgeKind(recentVaultSyncBadges, 'journal-vault')).toBe('sync-closed')
    expect(readPapelizRecentVaultSyncBadgeKind(recentVaultSyncBadges, 'recipes-vault')).toBe('local')
  })

  it('calls every vault Local while this device is signed out of Sync', () => {
    const recentVaultSyncBadges = readPapelizRecentVaultSyncBadges({ isPapelizSyncExpectedOnThisDevice: true, syncEngineSnapshot: createTestSyncEngineSnapshot({ syncSignInKind: 'device-removed' }) })
    expect(recentVaultSyncBadges).toEqual({ recentVaultSyncedVaultIds: new Set(), isSyncAccountClosed: false })
  })
})
