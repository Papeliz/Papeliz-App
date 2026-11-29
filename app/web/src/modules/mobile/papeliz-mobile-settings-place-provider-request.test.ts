import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PapelizMobileSettingsPlace } from '../../../../mobile/papeliz-mobile-layout/papeliz-mobile-settings-place'
import { usePapelizAssistantPanelUiStore } from '../assistant/papeliz-assistant-panel-ui-store'

// The phone layout's Settings place (app/mobile/papeliz-mobile-layout/), drawn as markup: the Assistant's ask for its
// provider settings (Choose a Provider, an error's link) opens it on AI Provider, the page the Settings list's row
// opens, with the back arrow to the list. The layout moves to Settings for the ask (papeliz-mobile-workspace-layout.tsx);
// the phone-layout browser test presses Choose a Provider itself. The web app's own Settings pages stand in for theirs.
vi.mock('../workspace/papeliz-settings-gear-pages', () => ({
  PapelizSettingsGearSettingsPage: () => null,
  PapelizSettingsGearAccessibilityPage: () => null,
}))
vi.mock('../assistant/papeliz-assistant-provider-settings-page', () => ({
  PapelizAssistantProviderSettingsPage: () => null,
}))

afterEach(() => {
  usePapelizAssistantPanelUiStore.setState({ isAssistantProviderSettingsPageRequested: false })
})

describe('the phone’s Settings place and the Assistant’s provider settings', () => {
  it('opens on AI Provider, with the way back to Settings, while the Assistant asks for it', () => {
    usePapelizAssistantPanelUiStore.getState().requestAssistantProviderSettingsPage()
    const mobileSettingsPlaceMarkup = renderToStaticMarkup(createElement(PapelizMobileSettingsPlace))
    expect(mobileSettingsPlaceMarkup).toContain('aria-label="Back to Settings"')
    expect(mobileSettingsPlaceMarkup).toContain('<h2>AI Provider</h2>')
    expect(mobileSettingsPlaceMarkup).not.toContain('papeliz-mobile-settings-row')
  })

  it('opens on the Settings list when nothing asks', () => {
    const mobileSettingsPlaceMarkup = renderToStaticMarkup(createElement(PapelizMobileSettingsPlace))
    expect(mobileSettingsPlaceMarkup).toContain('<h2 class="papeliz-mobile-settings-title">Settings</h2>')
    expect(mobileSettingsPlaceMarkup).toContain('>AI Provider</span>')
    expect(mobileSettingsPlaceMarkup).not.toContain('aria-label="Back to Settings"')
  })
})
