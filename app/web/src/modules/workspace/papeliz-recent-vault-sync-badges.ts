import type { PapelizSyncEngineSnapshot } from '../sync/papeliz-sync-engine-contract'

// Whether each Recent Vaults row says "Sync", "Sync closed" or "Local". A copy that won't sync isn't
// linked, so it's Local. A vault's encryption badge comes from the vault's own kind
// (papeliz-recent-vaults.ts), in every build, not from Sync.

export type PapelizRecentVaultSyncBadgeKind = 'sync' | 'sync-closed' | 'local'

export interface PapelizRecentVaultSyncBadges {
  // The IDs of every recent vault linked to Sync; a vault missing from it is Local.
  recentVaultSyncedVaultIds: ReadonlySet<string>
  // Signed in to an account that was closed (a ban): its vaults no longer sync, and say "Sync closed".
  isSyncAccountClosed: boolean
}

// The badges' reading, or null while it isn't known, so a row shows neither badge rather than the
// wrong one:
// - On a device that has never used Sync, every vault is Local and the engine isn't loaded for it.
// - On one that has, the engine's linked vaults say, while signed in, once it has loaded. A vault is
//   shown as Sync only while this device is signed in, as it syncs only then.
export function readPapelizRecentVaultSyncBadges({
  isPapelizSyncExpectedOnThisDevice,
  syncEngineSnapshot,
}: {
  // Signed in to Sync before (or the dev fake engine), so the start screen loads the engine.
  isPapelizSyncExpectedOnThisDevice: boolean
  // Null until the engine has loaded.
  syncEngineSnapshot: PapelizSyncEngineSnapshot | null
}): PapelizRecentVaultSyncBadges | null {
  if (syncEngineSnapshot === null) return isPapelizSyncExpectedOnThisDevice ? null : { recentVaultSyncedVaultIds: new Set(), isSyncAccountClosed: false }
  if (syncEngineSnapshot.syncSignIn.syncSignInKind !== 'signed-in') return { recentVaultSyncedVaultIds: new Set(), isSyncAccountClosed: false }
  return {
    recentVaultSyncedVaultIds: new Set(syncEngineSnapshot.syncLinkedLocalVaults.map((syncLinkedLocalVault) => syncLinkedLocalVault.papelizVaultId)),
    isSyncAccountClosed: (syncEngineSnapshot.syncAccountBan ?? null) !== null,
  }
}

// One row's badge: Sync for a linked vault, Sync closed for one linked to a closed account, Local
// otherwise.
export function readPapelizRecentVaultSyncBadgeKind(recentVaultSyncBadges: PapelizRecentVaultSyncBadges, papelizVaultId: string): PapelizRecentVaultSyncBadgeKind {
  if (!recentVaultSyncBadges.recentVaultSyncedVaultIds.has(papelizVaultId)) return 'local'
  return recentVaultSyncBadges.isSyncAccountClosed ? 'sync-closed' : 'sync'
}
