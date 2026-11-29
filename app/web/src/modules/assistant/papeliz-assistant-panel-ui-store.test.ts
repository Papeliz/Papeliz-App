import { afterEach, describe, expect, it, vi } from 'vitest'
import { followPapelizAssistantProviderSettingsPageRequests, usePapelizAssistantPanelUiStore } from './papeliz-assistant-panel-ui-store'

afterEach(() => {
  usePapelizAssistantPanelUiStore.setState({ isAssistantProviderSettingsPageRequested: false, isAssistantModelsForEachTaskSectionRequested: false })
})

describe('following the Assistant’s asks for its provider settings', () => {
  it('runs at once for an ask already waiting', () => {
    usePapelizAssistantPanelUiStore.getState().requestAssistantProviderSettingsPage()
    const onAssistantProviderSettingsPageRequest = vi.fn()
    const stopFollowingRequests = followPapelizAssistantProviderSettingsPageRequests(onAssistantProviderSettingsPageRequest)
    expect(onAssistantProviderSettingsPageRequest).toHaveBeenCalledTimes(1)
    stopFollowingRequests()
  })

  it('runs for each new ask, once it was taken back, and not for an ask still waiting', () => {
    const onAssistantProviderSettingsPageRequest = vi.fn()
    const stopFollowingRequests = followPapelizAssistantProviderSettingsPageRequests(onAssistantProviderSettingsPageRequest)
    expect(onAssistantProviderSettingsPageRequest).not.toHaveBeenCalled()

    usePapelizAssistantPanelUiStore.getState().requestAssistantProviderSettingsPage()
    expect(onAssistantProviderSettingsPageRequest).toHaveBeenCalledTimes(1)
    // A second press before the first was taken back is the same ask.
    usePapelizAssistantPanelUiStore.getState().requestAssistantProviderSettingsPage()
    expect(onAssistantProviderSettingsPageRequest).toHaveBeenCalledTimes(1)

    usePapelizAssistantPanelUiStore.getState().clearAssistantProviderSettingsPageRequest()
    usePapelizAssistantPanelUiStore.getState().requestAssistantModelsForEachTaskSection()
    expect(onAssistantProviderSettingsPageRequest).toHaveBeenCalledTimes(2)
    stopFollowingRequests()
  })

  it('stops when told to', () => {
    const onAssistantProviderSettingsPageRequest = vi.fn()
    const stopFollowingRequests = followPapelizAssistantProviderSettingsPageRequests(onAssistantProviderSettingsPageRequest)
    stopFollowingRequests()
    usePapelizAssistantPanelUiStore.getState().requestAssistantProviderSettingsPage()
    expect(onAssistantProviderSettingsPageRequest).not.toHaveBeenCalled()
  })
})
