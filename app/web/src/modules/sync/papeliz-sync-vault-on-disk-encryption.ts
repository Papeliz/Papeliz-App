import type { PapelizOpenVault } from '../vault/papeliz-open-vault'
import type { PapelizVaultAdapter } from '../vault/papeliz-vault-adapter'
import { isPapelizEndToEndVaultAdapter, type PapelizVaultEncryptionKind } from '../vault/papeliz-vault-encryption'
import type {
  PapelizSyncActionOutcome,
  PapelizSyncEngine,
  PapelizSyncEngineSnapshot,
  PapelizSyncLinkedLocalVaultReading,
  PapelizSyncVaultEncryptionChoice,
} from './papeliz-sync-engine-contract'
import { usePapelizSyncEnginePreviewStore } from './papeliz-sync-engine-preview-store'
import { isPapelizSyncUsedOnThisDevice, usePapelizSyncEngineStore, type PapelizSyncEngineLoadState } from './papeliz-sync-engine-store'
import { describePapelizSyncActionFailureNow, papelizSyncVaultEncryptedOnDiskWords } from './papeliz-sync-screen-words'

// Sync and a vault encrypted on disk (End-to-end, papeliz-vault-encryption.ts). Sync reads a vault's
// files through its open adapter, decrypted, so a synced copy of one would be readable to whoever keeps
// its Sync key: with Standard, Papeliz. Sync doesn't carry one in this version:
// - New Vault keeps "Sync This Vault" off for one (papeliz-new-vault-form-rules.ts, by the rule below);
// - Settings › Sync keeps its switch off, saying why;
// - every way the app turns Sync on for a vault goes through `turnPapelizSyncOnForVault`, which refuses
//   one before the engine hears of it, and Change Encryption stops before it deletes anything;
// - the workspace never attaches one to the engine (papeliz-sync-status-bar-indicator.tsx). So a vault
//   encrypted after it synced stops syncing on this device, and its synced copy stays as it was.

// The rule: Sync carries a vault kept Standard on disk, and not one kept End-to-end.
export function canPapelizSyncCarryVaultEncryptionKind(papelizVaultEncryptionKind: PapelizVaultEncryptionKind): boolean {
  return papelizVaultEncryptionKind === 'standard'
}

// How an open vault is kept on disk, from its adapter: an End-to-end vault's is its encrypting adapter.
export function readPapelizVaultEncryptionKindOnDisk(papelizVaultAdapter: PapelizVaultAdapter): PapelizVaultEncryptionKind {
  return isPapelizEndToEndVaultAdapter(papelizVaultAdapter) ? 'end-to-end' : 'standard'
}

export function canPapelizSyncCarryVaultAdapter(papelizVaultAdapter: PapelizVaultAdapter): boolean {
  return canPapelizSyncCarryVaultEncryptionKind(readPapelizVaultEncryptionKindOnDisk(papelizVaultAdapter))
}

// Settings › Sync's "Sync this vault" for the open vault: null when Sync can carry it, or the line that
// keeps its switch off and says why, and for one that synced before it was encrypted, what became of it.
export function readPapelizSyncOpenVaultEncryptedOnDiskLine(
  openVault: Pick<PapelizOpenVault, 'papelizVaultId' | 'papelizVaultAdapter'>,
  syncLinkedLocalVaults: readonly Pick<PapelizSyncLinkedLocalVaultReading, 'papelizVaultId'>[],
): string | null {
  if (canPapelizSyncCarryVaultAdapter(openVault.papelizVaultAdapter)) return null
  const isLinkedBeforeEncrypted = syncLinkedLocalVaults.some((syncLinkedLocalVault) => syncLinkedLocalVault.papelizVaultId === openVault.papelizVaultId)
  return isLinkedBeforeEncrypted ? papelizSyncVaultEncryptedOnDiskWords.stoppedSyncingLine : papelizSyncVaultEncryptedOnDiskWords.notCarriedLine
}

// The refusal, as the engine's outcomes are shaped, so the screens say it in their usual way.
export function createPapelizSyncVaultEncryptedOnDiskOutcome(): Extract<PapelizSyncActionOutcome, { syncActionOutcome: 'failed' }> {
  return {
    syncActionOutcome: 'failed',
    syncActionFailureKind: 'vault-encrypted-on-disk',
    syncActionFailureMessage: 'This vault is encrypted on disk (End-to-End), and Sync doesn’t carry one in this version.',
    syncRetryAt: null,
  }
}

// The app's one way to ask the engine to turn Sync on for a vault: Settings › Sync's Turn On Sync, New
// Vault's "Sync This Vault" and Change Encryption's second step all come here.
export function turnPapelizSyncOnForVault(
  papelizSyncEngine: PapelizSyncEngine,
  syncedOpenVault: Pick<PapelizOpenVault, 'papelizVaultId' | 'papelizVaultAdapter'>,
  syncVaultEncryptionChoice: PapelizSyncVaultEncryptionChoice,
): Promise<PapelizSyncActionOutcome<{ papelizSyncVaultId: string }>> {
  if (!canPapelizSyncCarryVaultAdapter(syncedOpenVault.papelizVaultAdapter)) return Promise.resolve(createPapelizSyncVaultEncryptedOnDiskOutcome())
  return papelizSyncEngine.turnSyncOnForVault(syncedOpenVault.papelizVaultId, syncVaultEncryptionChoice)
}

// Dialog copy when encrypting an already-synced vault on disk.
export const papelizSyncTurnOffBeforeOnDiskEncryptionNoticeWords = {
  askingSyncTurnOffNoticeLine:
    'Sync will be turned off for this vault on this device, clearing its local Sync data here. Its synced copy remains on your Papeliz Sync account.',
  doneSyncTurnedOffNoteLine: 'Sync was turned off for this vault on this device; its synced copy remains on your Papeliz Sync account.',
  syncEngineLoadFailedLine: 'Papeliz Sync didn’t load, so Sync couldn’t be turned off for this vault first. Check your connection or reload Papeliz, then try again.',
  syncTurnOffUnexpectedFailureLine: 'Sync couldn’t be turned off for this vault on this device, so nothing was changed. Try again.',
} as const

// True when this device currently has an active or stored Sync link for the vault.
export function isPapelizVaultLinkedToSync(
  syncEngineSnapshot: Pick<PapelizSyncEngineSnapshot, 'syncLocalVaults' | 'syncLinkedLocalVaults'> | null,
  papelizVaultId: string,
): boolean {
  if (syncEngineSnapshot === null) return false
  return (
    syncEngineSnapshot.syncLinkedLocalVaults.some((syncLinkedLocalVault) => syncLinkedLocalVault.papelizVaultId === papelizVaultId) ||
    syncEngineSnapshot.syncLocalVaults.some((syncLocalVault) => syncLocalVault.papelizVaultId === papelizVaultId)
  )
}

export type PapelizSyncTurnOffBeforeOnDiskEncryptionOutcome =
  | { syncTurnOffOutcome: 'not-linked' }
  | { syncTurnOffOutcome: 'turned-off' }
  | { syncTurnOffOutcome: 'failed'; syncTurnOffFailureMessage: string }

export interface PapelizSyncTurnOffBeforeOnDiskEncryptionDependencies {
  readActiveSyncEngine: () => PapelizSyncEngine | null
  readSyncEngineLoadState: () => PapelizSyncEngineLoadState
  isSyncUsedOnThisDevice: () => boolean
  loadSyncEngine: () => Promise<PapelizSyncEngine | null>
}

const defaultSyncTurnOffBeforeOnDiskEncryptionDependencies: PapelizSyncTurnOffBeforeOnDiskEncryptionDependencies = {
  readActiveSyncEngine: () =>
    usePapelizSyncEnginePreviewStore.getState().heldSyncEnginePreview?.previewPapelizSyncEngine ?? usePapelizSyncEngineStore.getState().papelizSyncEngine,
  readSyncEngineLoadState: () => usePapelizSyncEngineStore.getState().syncEngineLoadState,
  isSyncUsedOnThisDevice: isPapelizSyncUsedOnThisDevice,
  loadSyncEngine: () => usePapelizSyncEngineStore.getState().loadPapelizSyncEngine(),
}

// Before encrypting a vault on disk (End-to-End), turns Sync off for it on this device so local
// unencrypted Sync state in IndexedDB is wiped first. Fails safely if Sync cannot load or turn off.
export async function turnPapelizSyncOffBeforeEncryptingVaultOnDisk(
  papelizVaultId: string,
  syncTurnOffDependencies: PapelizSyncTurnOffBeforeOnDiskEncryptionDependencies = defaultSyncTurnOffBeforeOnDiskEncryptionDependencies,
): Promise<PapelizSyncTurnOffBeforeOnDiskEncryptionOutcome> {
  let papelizSyncEngine = syncTurnOffDependencies.readActiveSyncEngine()
  if (papelizSyncEngine === null) {
    const syncEngineLoadState = syncTurnOffDependencies.readSyncEngineLoadState()
    const shouldEnsureEngineLoaded = syncTurnOffDependencies.isSyncUsedOnThisDevice() || syncEngineLoadState === 'loading'
    if (shouldEnsureEngineLoaded) {
      papelizSyncEngine = await syncTurnOffDependencies.loadSyncEngine()
      if (papelizSyncEngine === null && syncTurnOffDependencies.readSyncEngineLoadState() === 'failed-to-load') {
        return {
          syncTurnOffOutcome: 'failed',
          syncTurnOffFailureMessage: papelizSyncTurnOffBeforeOnDiskEncryptionNoticeWords.syncEngineLoadFailedLine,
        }
      }
    }
  }
  if (papelizSyncEngine === null) return { syncTurnOffOutcome: 'not-linked' }
  if (!isPapelizVaultLinkedToSync(papelizSyncEngine.getSyncEngineSnapshot(), papelizVaultId)) {
    return { syncTurnOffOutcome: 'not-linked' }
  }
  try {
    const syncTurnOffActionOutcome = await papelizSyncEngine.turnSyncOffForVault(papelizVaultId)
    if (syncTurnOffActionOutcome.syncActionOutcome === 'failed') {
      return {
        syncTurnOffOutcome: 'failed',
        syncTurnOffFailureMessage: describePapelizSyncActionFailureNow(syncTurnOffActionOutcome),
      }
    }
    return { syncTurnOffOutcome: 'turned-off' }
  } catch {
    return {
      syncTurnOffOutcome: 'failed',
      syncTurnOffFailureMessage: papelizSyncTurnOffBeforeOnDiskEncryptionNoticeWords.syncTurnOffUnexpectedFailureLine,
    }
  }
}
