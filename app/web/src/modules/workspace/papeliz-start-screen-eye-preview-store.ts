import { create } from 'zustand'
import type { PapelizBrowserVaultOffReason } from '../vault/papeliz-browser-vault-support'
import type { PapelizFolderAccessOffReason } from '../vault/papeliz-folder-access-support'
import type { PapelizRecentSingleFile } from '../vault/papeliz-open-single-file'
import type { PapelizDesktopVaultFolderState } from '../desktop/papeliz-desktop-platform-contract'
import type { PapelizStartScreenRecentVault } from '../vault/papeliz-recent-vaults'
import type { PapelizLockedEndToEndVault } from '../vault/papeliz-vault-encryption'
import type { PapelizEndToEndVaultUnlockPanelPreview, PapelizEndToEndVaultUnlockReason } from './papeliz-end-to-end-vault-unlock-panel'
import type { PapelizRecentVaultSyncBadges } from './papeliz-recent-vault-sync-badges'
import type { PapelizNewVaultFormPreview, PapelizNewVaultPlace } from './papeliz-new-vault-form'
import type { PapelizStartCardPanelErrorRequest } from './papeliz-start-card-panel-error'

// What the start screen shows while the eye previewer (development builds only,
// papeliz-workspace-eye-previewer.ts) holds one of its states: made-up vaults and the state to
// start in. Nothing else sets it, so outside development builds it stays null and the start screen
// is always live.
export interface PapelizStartScreenEyePreview {
  // Each pick starts the start screen over.
  startScreenEyePreviewNumber: number
  previewRememberedVaultFolders: PapelizStartScreenRecentVault[]
  previewFolderAccessOffReason: PapelizFolderAccessOffReason | null
  isPreviewHiddenVaultListShown: boolean
  previewRecentVaultSearchText: string
  isPreviewRecentVaultListReloading: boolean
  previewVaultFolderDeleteScope: 'one-vault' | 'all-hidden-vaults' | null
  isPreviewVaultFolderDeleting: boolean
  previewStartScreenNotice: { previewNoticeKind: 'info' | 'error'; previewNoticeMessage: string } | null
  // The start card's panel error, shown as the start screen opens, as a press that can't run here shows it; null for none.
  previewStartCardPanelErrorRequest: PapelizStartCardPanelErrorRequest | null
  // Why this browser keeps no vault, in place of what it's found to support; null is what it supports.
  previewBrowserVaultOffReason: PapelizBrowserVaultOffReason | null
  previewRecentSingleFiles: PapelizRecentSingleFile[]
  // Open File's page, with Recent Files, in place of Recent Vaults.
  isPreviewOpenFilePageShown: boolean
  // The cover over the card while a vault or a file opens.
  previewOpeningStartScreenEntryKind: 'vault' | 'single-file' | null
  isPreviewVaultFolderWindowOpen: boolean
  // What's typed in the delete window.
  previewTypedVaultDeleteConfirmation: string
  // New Vault's form, open on its place ('default' for the one it picks itself), with Create Vault's failure.
  previewNewVaultFormPlace: PapelizNewVaultPlace | 'default' | null
  previewNewVaultCreateFailureMessage: string | null
  // The form's first look past its place: what's typed and open, a made-up place picked, the encryption and Sync parts.
  previewNewVaultForm: Omit<PapelizNewVaultFormPreview, 'onNewVaultSyncSignInPressedInPreview'> | null
  // Unlock, shown in place of Recent Vaults for a made-up End-to-end vault, in its first look. Its made-up adapter is
  // never read: Unlock only says it's a preview.
  // Each row's Sync badge, in place of what Sync's engine says; null reads the engine.
  previewRecentVaultSyncBadges: PapelizRecentVaultSyncBadges | null
  // Whether Papeliz for Windows still remembers each made-up folder, in place of asking it; null asks nothing.
  previewRecentDesktopVaultFolderStates: ReadonlyMap<string, PapelizDesktopVaultFolderState> | null
  // The row whose menu opens at first, by the name its "…" names; null opens none.
  previewOpenRowMenuEntryName: string | null
  // Delete off for folders, as in a browser that can't erase them; left out for what the browser supports.
  isPreviewVaultFolderDeleteUnsupported?: boolean
  // Papeliz for Windows' question about a folder picked, asked as the start screen opens; left out for none.
  previewDesktopVaultFolderQuestion?: 'refused-app-folder' | 'different-folder'
  previewEndToEndVaultUnlock: {
    previewLockedEndToEndVault: PapelizLockedEndToEndVault
    previewEndToEndVaultPlaceLine: string
    previewEndToEndVaultUnlockReason: PapelizEndToEndVaultUnlockReason
    previewEndToEndVaultUnlockNoticeLine: string | null
    previewEndToEndVaultUnlockPanel: Omit<PapelizEndToEndVaultUnlockPanelPreview, 'onEndToEndVaultUnlockPressedInPreview'>
  } | null
}

interface PapelizStartScreenEyePreviewState {
  heldStartScreenEyePreview: PapelizStartScreenEyePreview | null
}

export const usePapelizStartScreenEyePreviewStore = create<PapelizStartScreenEyePreviewState>()(() => ({
  heldStartScreenEyePreview: null,
}))
