import { create } from 'zustand'
import type { PapelizKeyBindingActionId } from './papeliz-key-bindings-store'

// Settings › Settings' tabs.
export type PapelizSettingsGearSettingsTab = 'vault' | 'key-bindings' | 'reminder'

// Settings › Settings as the eye previewer (development builds only, papeliz-workspace-eye-previewer.ts) holds it: the tab
// it opens on, the Vault tab's name typed or a rename failed, and Key Bindings waiting for keys or refusing them. Nothing else sets it, so outside development builds it
// stays null and the page always opens on Vault.
export interface PapelizSettingsGearSettingsPagePreview {
  firstSettingsGearSettingsTab: PapelizSettingsGearSettingsTab
  firstRecordingKeyBindingActionId: PapelizKeyBindingActionId | null
  firstKeyBindingRefusalMessage: string | null
  // The Vault tab with a name typed, and a rename that failed; left out for the vault's own name and no failure.
  firstTypedVaultName?: string
  firstVaultRenameFailureMessage?: string
}

interface PapelizSettingsGearSettingsPagePreviewState {
  heldSettingsGearSettingsPagePreview: PapelizSettingsGearSettingsPagePreview | null
}

export const usePapelizSettingsGearSettingsPagePreviewStore = create<PapelizSettingsGearSettingsPagePreviewState>()(() => ({
  heldSettingsGearSettingsPagePreview: null,
}))
