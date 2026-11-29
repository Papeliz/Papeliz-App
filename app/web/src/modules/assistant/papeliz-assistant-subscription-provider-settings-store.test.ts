import { beforeEach, describe, expect, it, vi } from 'vitest'
import { papelizAssistantProviderKeysStoreName, papelizUserSettingsStoreName } from '../browser-database/papeliz-browser-database'
import { findPapelizAssistantProviderPreset } from './papeliz-assistant-provider-presets'
import { papelizAssistantSubscriptionProviderPresets } from './papeliz-assistant-subscription-providers'
import {
  createDefaultPapelizAssistantSubscriptionProviderSettings,
  getActivePapelizAssistantProviderConnection,
  listPapelizSavedAssistantProviderIds,
  markPapelizSubscriptionFirstUseNoticeSeen,
  resolvePapelizActiveAssistantProviderModel,
  selectActivePapelizAssistantProviderContextWindowTokenCount,
  selectActivePapelizSubscriptionProvider,
  usePapelizAssistantProviderSettingsStore,
  type PapelizAssistantProviderSettingsRecord,
} from './papeliz-assistant-provider-settings-store'

// The desktop app's build, where subscriptions can be added.
vi.mock('virtual:papeliz-desktop-platform-availability', () => ({ isPapelizDesktopApp: true }))

// The browser's IndexedDB, as plain maps: one per store, keyed as the real stores are.
const testBrowserDatabaseStores = vi.hoisted(() => new Map<string, Map<string, unknown>>())
vi.mock('../browser-database/papeliz-browser-database', async (importOriginal) => {
  const originalBrowserDatabaseModule = await importOriginal<typeof import('../browser-database/papeliz-browser-database')>()
  const testStoreKeyPaths: Record<string, string> = { papelizAssistantProviderKeys: 'papelizAssistantProviderId', papelizUserSettings: 'papelizUserSettingName' }
  const readTestStore = (objectStoreName: string) => {
    if (!testBrowserDatabaseStores.has(objectStoreName)) testBrowserDatabaseStores.set(objectStoreName, new Map())
    return testBrowserDatabaseStores.get(objectStoreName)!
  }
  return {
    ...originalBrowserDatabaseModule,
    isPapelizBrowserDatabaseAvailable: () => true,
    readPapelizBrowserDatabaseRecord: async (objectStoreName: string, storedRecordKey: string) => structuredClone(readTestStore(objectStoreName).get(storedRecordKey)),
    readAllPapelizBrowserDatabaseRecords: async (objectStoreName: string) => [...readTestStore(objectStoreName).values()].map((storedRecord) => structuredClone(storedRecord)),
    putPapelizBrowserDatabaseRecord: async (objectStoreName: string, storedRecord: Record<string, unknown>) => {
      readTestStore(objectStoreName).set(String(storedRecord[testStoreKeyPaths[objectStoreName]!]), structuredClone(storedRecord))
    },
    deletePapelizBrowserDatabaseRecord: async (objectStoreName: string, storedRecordKey: string) => {
      readTestStore(objectStoreName).delete(storedRecordKey)
    },
  }
})

const metaProviderSettings: PapelizAssistantProviderSettingsRecord = {
  papelizAssistantProviderId: 'meta-model-api',
  providerBaseUrl: 'https://api.meta.ai/v1',
  providerApiKey: 'test-meta-key',
  enabledProviderModelNames: ['muse-spark-1.3'],
}

const codexSubscriptionSettings: PapelizAssistantProviderSettingsRecord = {
  ...createDefaultPapelizAssistantSubscriptionProviderSettings('codex-subscription'),
  subscriptionProgramSettings: {
    chosenProgramFilePath: '  ',
    programProfileFolderPath: 'D:/Test Profiles/codex-second',
    answerTimeLimitSeconds: 90,
    contextWindowTokenCountOverride: 1.5,
  },
}

beforeEach(() => {
  testBrowserDatabaseStores.clear()
  usePapelizAssistantProviderSettingsStore.setState({
    activeAssistantProviderId: 'meta-model-api',
    activeAssistantProviderModelName: '',
    providerSettingsByProviderId: {},
    providerSettingsLoadState: 'not-loaded',
    subscriptionFirstUseNoticeSeenAtByProgramId: {},
  })
})

describe('subscriptions in AI Provider settings, in the desktop app', () => {
  it('saves a subscription with no address or key, its program from its provider, the program’s own model and only Advanced settings that read', async () => {
    await usePapelizAssistantProviderSettingsStore.getState().saveAssistantProviderSettings([{ ...codexSubscriptionSettings, providerApiKey: 'never-kept' }])

    const savedSubscriptionSettings = {
      papelizAssistantProviderId: 'codex-subscription',
      papelizAssistantProviderKind: 'subscription',
      providerBaseUrl: '',
      providerApiKey: '',
      enabledProviderModelNames: ['Codex'],
      subscriptionProgramId: 'codex',
      subscriptionProgramSettings: {
        chosenProgramFilePath: null,
        programProfileFolderPath: 'D:/Test Profiles/codex-second',
        answerTimeLimitSeconds: 90,
        contextWindowTokenCountOverride: null,
      },
    }
    expect(usePapelizAssistantProviderSettingsStore.getState().providerSettingsByProviderId['codex-subscription']).toEqual(savedSubscriptionSettings)
    expect(testBrowserDatabaseStores.get(papelizAssistantProviderKeysStoreName)?.get('codex-subscription')).toEqual(savedSubscriptionSettings)
    expect(findPapelizAssistantProviderPreset('codex-subscription').providerPresetDisplayName).toBe('Codex')
    expect(findPapelizAssistantProviderPreset('muse-code-subscription').providerPresetDisplayName).toBe('Muse Code')
    expect(findPapelizAssistantProviderPreset('grok-build-subscription').providerPresetDisplayName).toBe('Grok Build')
    expect(findPapelizAssistantProviderPreset('opencode-subscription').providerPresetDisplayName).toBe('OpenCode')
  })

  it('answers with the subscription picked on the model chip: its program, its settings and no model of its own choosing', async () => {
    await usePapelizAssistantProviderSettingsStore.getState().saveAssistantProviderSettings([metaProviderSettings, codexSubscriptionSettings])
    expect(selectActivePapelizSubscriptionProvider(usePapelizAssistantProviderSettingsStore.getState())).toBeNull()

    await usePapelizAssistantProviderSettingsStore.getState().chooseActiveAssistantProviderModel({ papelizAssistantProviderId: 'codex-subscription', providerModelName: 'Codex' })
    const activeSubscriptionProvider = selectActivePapelizSubscriptionProvider(usePapelizAssistantProviderSettingsStore.getState())
    expect(activeSubscriptionProvider).toEqual({
      subscriptionProgramId: 'codex',
      subscriptionProgramSettings: {
        chosenProgramFilePath: null,
        programProfileFolderPath: 'D:/Test Profiles/codex-second',
        answerTimeLimitSeconds: 90,
        contextWindowTokenCountOverride: null,
      },
      chosenModelName: null,
    })
    // The same answer while nothing changed, so a component's selector stays still.
    expect(selectActivePapelizSubscriptionProvider(usePapelizAssistantProviderSettingsStore.getState())).toBe(activeSubscriptionProvider)
    // A subscription has nothing to call over HTTP: the chat's subscription turn answers it.
    expect(getActivePapelizAssistantProviderConnection()).toEqual({
      providerConnectionOutcome: 'not-set-up',
      providerSetupProblem: 'Codex answers in the chat only. Pick a model with an API key for this.',
    })
  })

  it('measures the context ring against a subscription’s Context Window override', async () => {
    await usePapelizAssistantProviderSettingsStore.getState().saveAssistantProviderSettings([
      { ...codexSubscriptionSettings, subscriptionProgramSettings: { ...codexSubscriptionSettings.subscriptionProgramSettings!, contextWindowTokenCountOverride: 200000 } },
    ])
    await usePapelizAssistantProviderSettingsStore.getState().chooseActiveAssistantProviderModel({ papelizAssistantProviderId: 'codex-subscription', providerModelName: 'Codex' })
    expect(selectActivePapelizAssistantProviderContextWindowTokenCount(usePapelizAssistantProviderSettingsStore.getState())).toBe(200000)
  })

  it('lists the API keys first, then the supported subscriptions, and never offers an unknown subscription or disallowed providers', async () => {
    expect(papelizAssistantSubscriptionProviderPresets.map((subscriptionProviderPreset) => subscriptionProviderPreset.papelizAssistantProviderId)).toEqual([
      'codex-subscription',
      'muse-code-subscription',
      'grok-build-subscription',
      'opencode-subscription',
    ])
    for (const subscriptionProviderPreset of papelizAssistantSubscriptionProviderPresets) {
      expect(subscriptionProviderPreset.subscriptionProviderSupport.subscriptionProviderSupportKind).toBe('supported')
    }

    await usePapelizAssistantProviderSettingsStore.getState().saveAssistantProviderSettings([
      createDefaultPapelizAssistantSubscriptionProviderSettings('opencode-subscription'),
      createDefaultPapelizAssistantSubscriptionProviderSettings('grok-build-subscription'),
      createDefaultPapelizAssistantSubscriptionProviderSettings('muse-code-subscription'),
      createDefaultPapelizAssistantSubscriptionProviderSettings('unknown-cli-subscription'),
      metaProviderSettings,
    ])
    const { providerSettingsByProviderId } = usePapelizAssistantProviderSettingsStore.getState()
    expect(providerSettingsByProviderId['grok-build-subscription']?.subscriptionProgramId).toBe('grok')
    expect(providerSettingsByProviderId['opencode-subscription']?.subscriptionProgramId).toBe('opencode')
    expect(providerSettingsByProviderId['unknown-cli-subscription']?.subscriptionProgramId).toBeUndefined()
    expect(listPapelizSavedAssistantProviderIds(providerSettingsByProviderId)).toEqual([
      'meta-model-api',
      'muse-code-subscription',
      'grok-build-subscription',
      'opencode-subscription',
    ])
  })

  it('keeps when each first-use card was put away, across a reload, and only for known programs', async () => {
    const markedBefore = Date.now()
    await markPapelizSubscriptionFirstUseNoticeSeen('muse')
    await markPapelizSubscriptionFirstUseNoticeSeen('grok')
    await markPapelizSubscriptionFirstUseNoticeSeen('opencode')
    const museSeenAt = usePapelizAssistantProviderSettingsStore.getState().subscriptionFirstUseNoticeSeenAtByProgramId.muse
    const grokSeenAt = usePapelizAssistantProviderSettingsStore.getState().subscriptionFirstUseNoticeSeenAtByProgramId.grok
    const opencodeSeenAt = usePapelizAssistantProviderSettingsStore.getState().subscriptionFirstUseNoticeSeenAtByProgramId.opencode
    expect(museSeenAt).toBeGreaterThanOrEqual(markedBefore)
    expect(grokSeenAt).toBeGreaterThanOrEqual(markedBefore)
    expect(opencodeSeenAt).toBeGreaterThanOrEqual(markedBefore)
    // Put away once: a second time keeps the first time.
    await markPapelizSubscriptionFirstUseNoticeSeen('muse')
    expect(usePapelizAssistantProviderSettingsStore.getState().subscriptionFirstUseNoticeSeenAtByProgramId.muse).toBe(museSeenAt)

    const storedSeenAtSetting = testBrowserDatabaseStores.get(papelizUserSettingsStoreName)?.get('papelizSubscriptionFirstUseNoticeSeenAtByProgramId') as {
      papelizUserSettingValue: Record<string, unknown>
    }
    storedSeenAtSetting.papelizUserSettingValue = { ...storedSeenAtSetting.papelizUserSettingValue, unknownProgram: 5, codex: 'yesterday' }
    usePapelizAssistantProviderSettingsStore.setState({ providerSettingsLoadState: 'not-loaded', subscriptionFirstUseNoticeSeenAtByProgramId: {} })
    await usePapelizAssistantProviderSettingsStore.getState().loadAssistantProviderSettings()
    expect(usePapelizAssistantProviderSettingsStore.getState().subscriptionFirstUseNoticeSeenAtByProgramId).toEqual({
      muse: museSeenAt,
      grok: grokSeenAt,
      opencode: opencodeSeenAt,
    })
  })

  it('carries a subscription row across a reload, and falls back to an API key model once it is removed', async () => {
    await usePapelizAssistantProviderSettingsStore.getState().saveAssistantProviderSettings([metaProviderSettings, codexSubscriptionSettings])
    await usePapelizAssistantProviderSettingsStore.getState().chooseActiveAssistantProviderModel({ papelizAssistantProviderId: 'codex-subscription', providerModelName: 'Codex' })
    usePapelizAssistantProviderSettingsStore.setState({ providerSettingsLoadState: 'not-loaded', providerSettingsByProviderId: {} })
    await usePapelizAssistantProviderSettingsStore.getState().loadAssistantProviderSettings()
    expect(selectActivePapelizSubscriptionProvider(usePapelizAssistantProviderSettingsStore.getState())?.subscriptionProgramId).toBe('codex')

    await usePapelizAssistantProviderSettingsStore.getState().forgetAssistantProviderSettings('codex-subscription')
    expect(resolvePapelizActiveAssistantProviderModel(usePapelizAssistantProviderSettingsStore.getState())).toEqual({
      papelizAssistantProviderId: 'meta-model-api',
      providerModelName: 'muse-spark-1.3',
    })
    expect(selectActivePapelizSubscriptionProvider(usePapelizAssistantProviderSettingsStore.getState())).toBeNull()
  })
})
