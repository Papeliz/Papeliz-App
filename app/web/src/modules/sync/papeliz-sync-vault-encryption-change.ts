import type { PapelizOpenVault } from '../vault/papeliz-open-vault'
import type { PapelizSyncActionOutcome, PapelizSyncEngine, PapelizSyncVaultEncryptionChoice, PapelizSyncVaultEncryptionKind } from './papeliz-sync-engine-contract'
import { canPapelizSyncCarryVaultAdapter, createPapelizSyncVaultEncryptedOnDiskOutcome, turnPapelizSyncOnForVault } from './papeliz-sync-vault-on-disk-encryption'

// Change Encryption, for an open vault that syncs. A synced vault's kind can't change in place (each
// kind keeps its key its own way), so its synced copy is deleted from the account, then Sync is turned
// on for it again with the other kind, which uploads it again. The notes on this device don't change.
// The steps are the engine's own calls, run one after the other for the person. A vault encrypted on
// disk stops before anything is deleted, since Sync couldn't turn on for it again.

// The vault whose Sync changes kind: the open one, by its ID and its adapter.
export type PapelizSyncVaultEncryptionChangeOpenVault = Pick<PapelizOpenVault, 'papelizVaultId' | 'papelizVaultAdapter'>

export type PapelizSyncVaultEncryptionChangeStep = 'deleting-synced-copy' | 'turning-sync-on'

export type PapelizSyncVaultEncryptionChangeOutcome =
  | { syncVaultEncryptionChangeOutcome: 'changed'; papelizSyncVaultId: string }
  | {
      syncVaultEncryptionChangeOutcome: 'failed'
      // Where it stopped: before anything changed, or with the synced copy already deleted and Sync
      // not on again (the vault then doesn't sync until Sync is turned on for it).
      failedSyncVaultEncryptionChangeStep: PapelizSyncVaultEncryptionChangeStep
      failedSyncActionOutcome: Extract<PapelizSyncActionOutcome<unknown>, { syncActionOutcome: 'failed' }>
    }

export function readPapelizSyncVaultOtherEncryptionKind(syncVaultEncryptionKind: PapelizSyncVaultEncryptionKind): PapelizSyncVaultEncryptionKind {
  return syncVaultEncryptionKind === 'standard' ? 'end-to-end' : 'standard'
}

export async function changePapelizSyncVaultEncryption(
  papelizSyncEngine: PapelizSyncEngine,
  {
    syncedOpenVault,
    papelizSyncVaultId,
    newSyncVaultEncryptionChoice,
  }: { syncedOpenVault: PapelizSyncVaultEncryptionChangeOpenVault; papelizSyncVaultId: string; newSyncVaultEncryptionChoice: PapelizSyncVaultEncryptionChoice },
  onSyncVaultEncryptionChangeStep: (syncVaultEncryptionChangeStep: PapelizSyncVaultEncryptionChangeStep) => void,
): Promise<PapelizSyncVaultEncryptionChangeOutcome> {
  if (!canPapelizSyncCarryVaultAdapter(syncedOpenVault.papelizVaultAdapter)) {
    return { syncVaultEncryptionChangeOutcome: 'failed', failedSyncVaultEncryptionChangeStep: 'deleting-synced-copy', failedSyncActionOutcome: createPapelizSyncVaultEncryptedOnDiskOutcome() }
  }
  onSyncVaultEncryptionChangeStep('deleting-synced-copy')
  const syncedCopyDeleteOutcome = await papelizSyncEngine.deleteSyncedVaultFromAccount(papelizSyncVaultId)
  if (syncedCopyDeleteOutcome.syncActionOutcome === 'failed') {
    return { syncVaultEncryptionChangeOutcome: 'failed', failedSyncVaultEncryptionChangeStep: 'deleting-synced-copy', failedSyncActionOutcome: syncedCopyDeleteOutcome }
  }
  return turnPapelizSyncOnAgainWithOtherEncryption(papelizSyncEngine, syncedOpenVault, newSyncVaultEncryptionChoice, onSyncVaultEncryptionChangeStep)
}

// The second step alone: Try Again after the synced copy was deleted and Sync didn't turn on again.
export async function turnPapelizSyncOnAgainWithOtherEncryption(
  papelizSyncEngine: PapelizSyncEngine,
  syncedOpenVault: PapelizSyncVaultEncryptionChangeOpenVault,
  newSyncVaultEncryptionChoice: PapelizSyncVaultEncryptionChoice,
  onSyncVaultEncryptionChangeStep: (syncVaultEncryptionChangeStep: PapelizSyncVaultEncryptionChangeStep) => void,
): Promise<PapelizSyncVaultEncryptionChangeOutcome> {
  onSyncVaultEncryptionChangeStep('turning-sync-on')
  const syncTurnOnOutcome = await turnPapelizSyncOnForVault(papelizSyncEngine, syncedOpenVault, newSyncVaultEncryptionChoice)
  if (syncTurnOnOutcome.syncActionOutcome === 'failed') {
    return { syncVaultEncryptionChangeOutcome: 'failed', failedSyncVaultEncryptionChangeStep: 'turning-sync-on', failedSyncActionOutcome: syncTurnOnOutcome }
  }
  return { syncVaultEncryptionChangeOutcome: 'changed', papelizSyncVaultId: syncTurnOnOutcome.syncActionDoneValue.papelizSyncVaultId }
}
