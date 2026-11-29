import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { PapelizAssistantProviderEditorDialog } from './papeliz-assistant-provider-editor-dialog'
import { usePapelizAssistantProviderSettingsStore, type PapelizAssistantProviderSettingsRecord } from './papeliz-assistant-provider-settings-store'

// During renderToStaticMarkup, React's useSyncExternalStore reads getInitialState instead of live
// state; bind the selector hook to live getState so test store snapshots render directly.
vi.mock('./papeliz-assistant-provider-settings-store', async (importOriginal) => {
  const actualStoreModule = await importOriginal<typeof import('./papeliz-assistant-provider-settings-store')>()
  const originalStore = actualStoreModule.usePapelizAssistantProviderSettingsStore
  const ssrAwareStoreHook = Object.assign(
    <SelectedValue,>(selector?: (state: ReturnType<typeof originalStore.getState>) => SelectedValue) => {
      const currentState = originalStore.getState()
      return selector === undefined ? currentState : selector(currentState)
    },
    originalStore,
  )
  return { ...actualStoreModule, usePapelizAssistantProviderSettingsStore: ssrAwareStoreHook }
})

function renderProviderEditDialog(providerSettingsRecord: PapelizAssistantProviderSettingsRecord): string {
  usePapelizAssistantProviderSettingsStore.setState({
    activeAssistantProviderId: providerSettingsRecord.papelizAssistantProviderId,
    activeAssistantProviderModelName: providerSettingsRecord.enabledProviderModelNames?.[0] ?? '',
    providerSettingsByProviderId: { [providerSettingsRecord.papelizAssistantProviderId]: providerSettingsRecord },
    providerSettingsLoadState: 'loaded',
  })
  return renderToStaticMarkup(
    createElement(PapelizAssistantProviderEditorDialog, {
      providerEditorRequest: { providerEditorKind: 'edit', papelizAssistantProviderId: providerSettingsRecord.papelizAssistantProviderId },
      onProviderEditorClose: () => undefined,
    }),
  )
}

beforeEach(() => {
  usePapelizAssistantProviderSettingsStore.setState({
    activeAssistantProviderId: 'meta-model-api',
    activeAssistantProviderModelName: '',
    providerSettingsByProviderId: {},
    providerSettingsLoadState: 'loaded',
  })
})

describe('provider editor dialog base URL validation', () => {
  it('shows an alert error and disables Save, Test Connection, and Load Models for an invalid remote http base URL', () => {
    const dialogMarkup = renderProviderEditDialog({
      papelizAssistantProviderId: 'custom',
      providerBaseUrl: 'http://remote.example.com/v1',
      providerApiKey: 'test-key',
      enabledProviderModelNames: ['test-model'],
    })
    expect(dialogMarkup).toContain('aria-invalid="true"')
    expect(dialogMarkup).toContain('role="alert"')
    expect(dialogMarkup).toContain('Use https:// for remote providers. Plain http:// is allowed only for localhost, 127.0.0.1, or [::1].')
    expect(dialogMarkup).toMatch(/<button[^>]*disabled=""[^>]*>.*?Test Connection<\/button>/)
    expect(dialogMarkup).toMatch(/<button[^>]*disabled=""[^>]*>.*?Load Models<\/button>/)
    expect(dialogMarkup).toMatch(/<button[^>]*disabled=""[^>]*>Save<\/button>/)
  })

  it('shows an alert error and opens Advanced when a preset provider holds a saved URL with embedded credentials', () => {
    const dialogMarkup = renderProviderEditDialog({
      papelizAssistantProviderId: 'openai',
      providerBaseUrl: 'https://user:pass@api.openai.com/v1',
      providerApiKey: 'test-key',
      enabledProviderModelNames: ['gpt-test'],
    })
    expect(dialogMarkup).toContain('aria-invalid="true"')
    expect(dialogMarkup).toContain('Remove any username or password from the base URL.')
    expect(dialogMarkup).toMatch(/<button[^>]*disabled=""[^>]*>Save<\/button>/)
  })

  it('allows saving a valid loopback http base URL with no validation alert', () => {
    const dialogMarkup = renderProviderEditDialog({
      papelizAssistantProviderId: 'custom',
      providerBaseUrl: 'http://localhost:11434/v1',
      providerApiKey: '',
      enabledProviderModelNames: ['local-model'],
    })
    expect(dialogMarkup).toContain('aria-invalid="false"')
    expect(dialogMarkup).not.toContain('role="alert"')
    expect(dialogMarkup).toMatch(/<button[^>]*>Save<\/button>/)
    expect(dialogMarkup).not.toMatch(/<button[^>]*disabled=""[^>]*>Save<\/button>/)
  })
})
