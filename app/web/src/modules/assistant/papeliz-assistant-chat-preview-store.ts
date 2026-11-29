import { create } from 'zustand'

// The chat's looks the eye previewer (development builds only, papeliz-workspace-eye-previewer.ts) holds that no
// conversation value gives: the context ring's card pinned open. Nothing else sets it, so outside development builds it
// stays null and the card opens only on hover, focus or a press.
export interface PapelizAssistantChatPreview {
  isContextWindowCardPinnedFirst: boolean
}

interface PapelizAssistantChatPreviewState {
  heldAssistantChatPreview: PapelizAssistantChatPreview | null
}

export const usePapelizAssistantChatPreviewStore = create<PapelizAssistantChatPreviewState>()(() => ({
  heldAssistantChatPreview: null,
}))
