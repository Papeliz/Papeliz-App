import { History } from 'lucide-react'
import { useCallback, useSyncExternalStore } from 'react'
import type { PapelizPopoverMenuItem } from '../ui/papeliz-popover-menu'
import type { PapelizVaultTreeEntry } from '../vault/papeliz-vault-adapter'
import type { PapelizSyncEngineSnapshot } from './papeliz-sync-engine-contract'
import { usePapelizSyncEngineStore } from './papeliz-sync-engine-store'
import { showPapelizSyncOldVersions } from './papeliz-sync-flow-store'
import { papelizSyncNoteVersionHistoryMenuItemLabel } from './papeliz-sync-screen-words'

// Version History in a note's right-click menu in the file explorer: it opens that note's Old Versions
// window, open note or not. It's there only while this device signed in to Sync syncs the vault and holds
// its key, and only for notes: not for folders, other files or the trash.

export function isPapelizSyncNoteVersionHistoryOffered(syncEngineSnapshot: PapelizSyncEngineSnapshot | null, papelizVaultId: string | null): boolean {
  if (syncEngineSnapshot === null || papelizVaultId === null || syncEngineSnapshot.syncSignIn.syncSignInKind !== 'signed-in') return false
  const syncLocalVault = syncEngineSnapshot.syncLocalVaults.find((otherLocalVault) => otherLocalVault.papelizVaultId === papelizVaultId)
  return syncLocalVault !== undefined && syncLocalVault.syncVaultLockState === 'unlocked'
}

// Whether the open vault's notes get the item. Only this yes or no is followed, so the file explorer
// draws again only when it changes, not on every sync.
export function usePapelizSyncNoteVersionHistoryOffered(papelizVaultId: string | null): boolean {
  const papelizSyncEngine = usePapelizSyncEngineStore((syncEngineState) => syncEngineState.papelizSyncEngine)
  const subscribeToSnapshot = useCallback(
    (onSnapshotChange: () => void) => (papelizSyncEngine === null ? () => undefined : papelizSyncEngine.subscribeToSyncEngineSnapshot(onSnapshotChange)),
    [papelizSyncEngine],
  )
  return useSyncExternalStore(subscribeToSnapshot, () => isPapelizSyncNoteVersionHistoryOffered(papelizSyncEngine?.getSyncEngineSnapshot() ?? null, papelizVaultId))
}

// The item for one entry's menu: none for a folder, another kind of file, or a vault that isn't synced
// here.
export function listPapelizSyncNoteVersionHistoryMenuItems(
  isNoteVersionHistoryOffered: boolean,
  papelizVaultId: string | null,
  menuVaultEntry: Pick<PapelizVaultTreeEntry, 'vaultEntryKind' | 'vaultEntryRelativePath'>,
): PapelizPopoverMenuItem[] {
  if (!isNoteVersionHistoryOffered || papelizVaultId === null || menuVaultEntry.vaultEntryKind !== 'note') return []
  return [
    {
      menuItemKey: 'version-history',
      menuItemLabel: papelizSyncNoteVersionHistoryMenuItemLabel,
      MenuItemIcon: History,
      onMenuItemSelect: () => showPapelizSyncOldVersions(papelizVaultId, menuVaultEntry.vaultEntryRelativePath),
    },
  ]
}
