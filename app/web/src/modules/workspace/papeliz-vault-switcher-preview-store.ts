import { create } from 'zustand'
import type { PapelizDesktopVaultFolderState } from '../desktop/papeliz-desktop-platform-contract'
import type { PapelizStartScreenRecentVault } from '../vault/papeliz-recent-vaults'
import type { PapelizRecentVaultSyncBadges } from './papeliz-recent-vault-sync-badges'

// The vault switcher as the eye previewer (development builds only, papeliz-workspace-eye-previewer.ts) holds it: its
// menu's made-up Recent Vaults (null while they're still being read), which of them ask for access again or have to be
// chosen again, their Sync badges, and Show in Explorer under the open vault. Nothing else sets it, so outside development
// builds it stays null. In the eye previewer's made-up vault the menu, and a made-up file's Add to a Vault window, list only
// these rows, never this device's vaults.
export interface PapelizVaultSwitcherPreview {
  previewRecentVaults: PapelizStartScreenRecentVault[] | null
  previewAccessAskingRecentVaultIds: string[]
  previewRecentDesktopVaultFolderStates: ReadonlyMap<string, PapelizDesktopVaultFolderState>
  previewRecentVaultSyncBadges: PapelizRecentVaultSyncBadges | null
  isOpenVaultShownInFileManager: boolean
}

interface PapelizVaultSwitcherPreviewState {
  heldVaultSwitcherPreview: PapelizVaultSwitcherPreview | null
}

export const usePapelizVaultSwitcherPreviewStore = create<PapelizVaultSwitcherPreviewState>()(() => ({
  heldVaultSwitcherPreview: null,
}))
