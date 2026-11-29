import { create } from 'zustand'

// The phone layout (app/mobile/papeliz-mobile-layout/) as the eye previewer (development builds only,
// papeliz-workspace-eye-previewer.ts) holds it: the place it shows, the Settings place's page, and what Note's More holds
// open. Nothing else sets
// it, so outside development builds it stays null and the phone opens on Note as always.
export type PapelizMobileLayoutPreviewPlace = 'files' | 'note' | 'assistant' | 'settings'
export type PapelizMobileLayoutPreviewSettingsPage = 'settings' | 'accessibility' | 'ai-provider'
// What Note's More holds open: its menu, the Export sheet, or Move to Trash's question.
export type PapelizMobileLayoutPreviewMoreMenuLook = 'more-menu' | 'export-sheet' | 'move-to-trash'

export interface PapelizMobileLayoutPreview {
  // Each pick moves the layout again.
  mobileLayoutPreviewNumber: number
  firstMobilePlace: PapelizMobileLayoutPreviewPlace
  firstMobileSettingsPage: PapelizMobileLayoutPreviewSettingsPage | null
  firstMoreMenuLook: PapelizMobileLayoutPreviewMoreMenuLook | null
}

interface PapelizMobileLayoutPreviewState {
  heldMobileLayoutPreview: PapelizMobileLayoutPreview | null
}

export const usePapelizMobileLayoutPreviewStore = create<PapelizMobileLayoutPreviewState>()(() => ({
  heldMobileLayoutPreview: null,
}))
