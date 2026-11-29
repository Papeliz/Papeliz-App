import { create } from 'zustand'
import type { PapelizSettingsGearExportPagePreview } from './papeliz-settings-gear-export-page'

// The Export panel as the eye previewer (development builds only, papeliz-workspace-eye-previewer.ts) holds it: open under
// its button, in a first look. Nothing else sets it, so outside development builds it stays null and Export is always
// live.
export interface PapelizTopbarExportPanelPreview {
  // Each pick opens the panel over again.
  exportPanelPreviewNumber: number
  exportPagePreview: Omit<PapelizSettingsGearExportPagePreview, 'onExportPagePressedInPreview'>
}

interface PapelizTopbarExportPanelPreviewState {
  heldTopbarExportPanelPreview: PapelizTopbarExportPanelPreview | null
}

export const usePapelizTopbarExportPanelPreviewStore = create<PapelizTopbarExportPanelPreviewState>()(() => ({
  heldTopbarExportPanelPreview: null,
}))
