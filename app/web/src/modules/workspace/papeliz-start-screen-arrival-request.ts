import type { PapelizLockedEndToEndVault } from '../vault/papeliz-vault-encryption'
import type { PapelizStartScreenRecentVault } from '../vault/papeliz-recent-vaults'

// What the start screen opens on as it appears, when the vault switcher (papeliz-vault-switcher.tsx)
// closed the open vault to get there: New Vault's form, or Unlock for an End-to-end vault picked in the
// switcher's menu or found by its Open Vault…. The start screen reads it as it appears, then clears it.
export type PapelizStartScreenArrivalRequest =
  | { startScreenArrivalKind: 'new-vault-form' }
  | {
      startScreenArrivalKind: 'end-to-end-vault-unlock'
      papelizLockedEndToEndVault: PapelizLockedEndToEndVault
      endToEndVaultUnlockReason: 'opened-from-recent-vaults' | 'found-by-open-vault'
      // Its Recent Vaults row, when it was picked from there: Unlock says where the vault is from it.
      lockedRecentVault: PapelizStartScreenRecentVault | undefined
    }

let pendingStartScreenArrivalRequest: PapelizStartScreenArrivalRequest | null = null

export function requestPapelizStartScreenArrival(startScreenArrivalRequest: PapelizStartScreenArrivalRequest): void {
  pendingStartScreenArrivalRequest = startScreenArrivalRequest
}

export function readPapelizStartScreenArrivalRequest(): PapelizStartScreenArrivalRequest | null {
  return pendingStartScreenArrivalRequest
}

export function clearPapelizStartScreenArrivalRequest(): void {
  pendingStartScreenArrivalRequest = null
}
