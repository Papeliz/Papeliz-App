import { useEffect, useState } from 'react'
import type { PapelizSyncAccountReading, PapelizSyncEngine, PapelizSyncLocalVaultReading } from './papeliz-sync-engine-contract'

// Whether the Sync page shows "Your Sync storage is full". The account's own storage numbers decide: a
// delete can land at full storage and leave the account over its plan's storage while the vault shows
// synced, so the vault's state alone would drop the notice too soon. A vault waiting on full storage
// counts too, since the account may have been read before it filled. When that wait ends (a delete
// landed, say), the account is read again, and the notice stays until that reading says there's room.

export function isAnyPapelizSyncVaultWaitingOnOverStorage(syncLocalVaults: readonly PapelizSyncLocalVaultReading[]): boolean {
  return syncLocalVaults.some((syncLocalVault) => syncLocalVault.syncVaultStatus.syncStatusKind === 'waiting' && syncLocalVault.syncVaultStatus.syncWaitingReason === 'over-storage')
}

export function isPapelizSyncOverStorageNoticeShown({
  syncAccount,
  isAnySyncVaultWaitingOnOverStorage,
  accountReadAtWhenOverStorageWaitEnded,
}: {
  syncAccount: PapelizSyncAccountReading
  isAnySyncVaultWaitingOnOverStorage: boolean
  // When the account had last been read as the last wait on full storage ended; null when none has.
  accountReadAtWhenOverStorageWaitEnded: number | null
}): boolean {
  const syncVisiblePlanLimits = syncAccount.syncVisiblePlanLimits
  if (syncVisiblePlanLimits !== null && syncAccount.syncStorageUsedByteLength >= syncVisiblePlanLimits.syncStorageByteLimit) return true
  if (isAnySyncVaultWaitingOnOverStorage) return true
  // The numbers are from before the wait ended, so they can't yet say there's room.
  return accountReadAtWhenOverStorageWaitEnded !== null && syncAccount.syncAccountReadAt <= accountReadAtWhenOverStorageWaitEnded
}

// The notice for the Sync page: it follows the vaults' waits, and reads the account again when one on
// full storage ends.
export function usePapelizSyncOverStorageNoticeShown(
  papelizSyncEngine: PapelizSyncEngine,
  syncAccount: PapelizSyncAccountReading,
  syncLocalVaults: readonly PapelizSyncLocalVaultReading[],
): boolean {
  const isAnySyncVaultWaitingOnOverStorage = isAnyPapelizSyncVaultWaitingOnOverStorage(syncLocalVaults)
  const [overStorageWaitTracking, setOverStorageWaitTracking] = useState<{
    wasAnySyncVaultWaitingOnOverStorage: boolean
    accountReadAtWhenOverStorageWaitEnded: number | null
  }>({ wasAnySyncVaultWaitingOnOverStorage: isAnySyncVaultWaitingOnOverStorage, accountReadAtWhenOverStorageWaitEnded: null })
  // A wait starting or ending is noted as the page draws, so the notice never drops for a frame.
  if (overStorageWaitTracking.wasAnySyncVaultWaitingOnOverStorage !== isAnySyncVaultWaitingOnOverStorage) {
    setOverStorageWaitTracking({
      wasAnySyncVaultWaitingOnOverStorage: isAnySyncVaultWaitingOnOverStorage,
      accountReadAtWhenOverStorageWaitEnded: isAnySyncVaultWaitingOnOverStorage ? null : syncAccount.syncAccountReadAt,
    })
  }
  const { accountReadAtWhenOverStorageWaitEnded } = overStorageWaitTracking
  useEffect(() => {
    if (accountReadAtWhenOverStorageWaitEnded !== null) void papelizSyncEngine.refreshSyncAccountReading()
  }, [papelizSyncEngine, accountReadAtWhenOverStorageWaitEnded])
  return isPapelizSyncOverStorageNoticeShown({ syncAccount, isAnySyncVaultWaitingOnOverStorage, accountReadAtWhenOverStorageWaitEnded })
}
