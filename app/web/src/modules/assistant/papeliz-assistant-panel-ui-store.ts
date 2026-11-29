import { create } from 'zustand'

// Which part of the AI Assistant panel shows, and whether the provider settings were asked for
// (Choose a Provider, the model chip, an error's link, an inline edit with no provider): the
// workspace's Settings gear then opens on its AI Provider page and clears the request, and in the
// phone layout, which has no gear, its Settings place does the same. Asked for at
// Models for Transcribe and Draw (the chips' menus), the page also scrolls to that section, which takes
// the request back.
export type PapelizAssistantPanelTab = 'chat' | 'imagine' | 'sessions' | 'usage'

interface PapelizAssistantPanelUiState {
  assistantPanelTab: PapelizAssistantPanelTab
  isAssistantProviderSettingsPageRequested: boolean
  isAssistantModelsForEachTaskSectionRequested: boolean
  // Bumped to move keyboard focus into the chat composer (after "Ask Assistant", say).
  composerFocusRequestCount: number
  setAssistantPanelTab: (assistantPanelTab: PapelizAssistantPanelTab) => void
  requestAssistantProviderSettingsPage: () => void
  clearAssistantProviderSettingsPageRequest: () => void
  requestAssistantModelsForEachTaskSection: () => void
  clearAssistantModelsForEachTaskSectionRequest: () => void
  requestComposerFocus: () => void
}

export const usePapelizAssistantPanelUiStore = create<PapelizAssistantPanelUiState>()((setPanelUiState) => ({
  assistantPanelTab: 'chat',
  isAssistantProviderSettingsPageRequested: false,
  isAssistantModelsForEachTaskSectionRequested: false,
  composerFocusRequestCount: 0,
  setAssistantPanelTab: (assistantPanelTab) => setPanelUiState({ assistantPanelTab }),
  requestAssistantProviderSettingsPage: () => setPanelUiState({ isAssistantProviderSettingsPageRequested: true }),
  clearAssistantProviderSettingsPageRequest: () => setPanelUiState({ isAssistantProviderSettingsPageRequested: false }),
  requestAssistantModelsForEachTaskSection: () => setPanelUiState({ isAssistantProviderSettingsPageRequested: true, isAssistantModelsForEachTaskSectionRequested: true }),
  clearAssistantModelsForEachTaskSectionRequest: () => setPanelUiState({ isAssistantModelsForEachTaskSectionRequested: false }),
  requestComposerFocus: () => setPanelUiState((panelUiState) => ({ composerFocusRequestCount: panelUiState.composerFocusRequestCount + 1 })),
}))

// Runs `onAssistantProviderSettingsPageRequest` for a request already waiting, then for each new one, until the
// returned stop is called. Whoever shows the provider settings takes the request back with
// clearAssistantProviderSettingsPageRequest, so the next press asks again. The phone layout's Settings place follows it.
export function followPapelizAssistantProviderSettingsPageRequests(onAssistantProviderSettingsPageRequest: () => void): () => void {
  if (usePapelizAssistantPanelUiStore.getState().isAssistantProviderSettingsPageRequested) onAssistantProviderSettingsPageRequest()
  return usePapelizAssistantPanelUiStore.subscribe((panelUiState, previousPanelUiState) => {
    if (panelUiState.isAssistantProviderSettingsPageRequested && !previousPanelUiState.isAssistantProviderSettingsPageRequested) onAssistantProviderSettingsPageRequest()
  })
}
