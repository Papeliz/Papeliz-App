import { create } from 'zustand'
import type { PapelizAssistantProviderEditorRequest, PapelizProviderCheckState } from './papeliz-assistant-provider-editor-dialog'

// Settings › AI Provider's provider window as the eye previewer (development builds only, papeliz-workspace-eye-previewer.ts)
// holds it: which window opens, the list or a provider's form, what a check said, and Advanced or the remove question
// open. Nothing else sets it, so outside development builds it stays null and the window opens only when asked.
export interface PapelizAssistantProviderEditorPreview {
  // Each pick opens the window over again.
  providerEditorPreviewNumber: number
  previewProviderEditorRequest: PapelizAssistantProviderEditorRequest
  isProviderPickerShownFirst: boolean
  // Add Provider with this provider already picked from the list (a subscription, say); left out for the list's own pick.
  firstChosenProviderIdForAdd?: string
  firstProviderApiKey: string
  firstProviderCheckState: PapelizProviderCheckState
  isAdvancedOpenFirst: boolean
  isRemovalQuestionOpenFirst: boolean
}

interface PapelizAssistantProviderEditorPreviewState {
  heldProviderEditorPreview: PapelizAssistantProviderEditorPreview | null
}

export const usePapelizAssistantProviderEditorPreviewStore = create<PapelizAssistantProviderEditorPreviewState>()(() => ({
  heldProviderEditorPreview: null,
}))
