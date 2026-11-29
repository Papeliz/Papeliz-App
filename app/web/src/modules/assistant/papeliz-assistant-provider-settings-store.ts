import { isPapelizDesktopApp } from 'virtual:papeliz-desktop-platform-availability'
import { create } from 'zustand'
import type { PapelizSubscriptionProgramId, PapelizSubscriptionProgramSettings } from '../desktop/papeliz-desktop-subscriptions-contract'
import {
  deletePapelizBrowserDatabaseRecord,
  isPapelizBrowserDatabaseAvailable,
  papelizAssistantProviderKeysStoreName,
  putPapelizBrowserDatabaseRecord,
  readAllPapelizBrowserDatabaseRecords,
} from '../browser-database/papeliz-browser-database'
import {
  papelizActiveAssistantProviderModelNameSettingName,
  papelizActiveAssistantProviderSettingName,
  readPapelizUserSetting,
  writePapelizUserSetting,
} from '../settings/papeliz-user-settings'
import type { PapelizAssistantProviderConnection } from './papeliz-openai-compatible-client'
import { normalizePapelizProviderBaseUrl, validatePapelizProviderBaseUrl } from './papeliz-assistant-provider-base-url'
import {
  findPapelizAssistantProviderPreset,
  papelizAssistantProviderPresets,
  papelizAssistantSubscriptionAsProviderPresets,
  papelizDefaultAssistantProviderId,
} from './papeliz-assistant-provider-presets'
import {
  describePapelizAssistantSubscriptionOwnModelName,
  findPapelizAssistantSubscriptionProviderPreset,
  findPapelizAssistantSubscriptionProviderPresetByProgramId,
} from './papeliz-assistant-subscription-providers'

// Subscriptions run only in the desktop app, where the provider's program can be started. The web app
// and the phone app keep API keys only, and never offer a subscription row even if one is stored.
export const isPapelizAssistantSubscriptionAvailable = isPapelizDesktopApp

export type PapelizAssistantProviderKind = 'api-key' | 'subscription'

// One row of the IndexedDB store `papelizAssistantProviderKeys`: what the user set for one
// provider. Several providers can be saved at once, one row each. Each key stays in this browser's
// IndexedDB and goes only to its own row's `providerBaseUrl`. A subscription's row has no address and
// no key: the provider's own program on this computer answers, signed in there.
export interface PapelizAssistantProviderSettingsRecord {
  papelizAssistantProviderId: string
  // Left out on rows saved before subscriptions, which are all API keys. A saved row always has it.
  papelizAssistantProviderKind?: PapelizAssistantProviderKind
  providerBaseUrl: string
  providerApiKey: string
  // A subscription's program, and what Advanced set for it.
  subscriptionProgramId?: PapelizSubscriptionProgramId
  subscriptionProgramSettings?: PapelizSubscriptionProgramSettings
  // The models switched on for the assistant's model chip, in the order they were switched on.
  enabledProviderModelNames?: string[]
  // Saved before several models could be switched on: the provider's one model. It counts as the
  // only model switched on until the provider is saved again (listPapelizEnabledProviderModelNames).
  providerModelName?: string
  // Advanced, each left out for the provider's own default: the context window the assistant's gauge
  // measures against, the most tokens an answer may use (`max_tokens`) and the `temperature` sent.
  providerContextWindowTokenCount?: number
  providerMaximumOutputTokenCount?: number
  providerTemperature?: number
}

// The provider and model the assistant answers with.
export interface PapelizActiveAssistantProviderModel {
  papelizAssistantProviderId: string
  providerModelName: string
}

interface PapelizAssistantProviderSettingsState {
  // The provider and model picked last on the model chip. When that model is switched off or its
  // provider removed, the assistant uses the next one switched on (resolvePapelizActiveAssistantProviderModel).
  activeAssistantProviderId: string
  activeAssistantProviderModelName: string
  providerSettingsByProviderId: Record<string, PapelizAssistantProviderSettingsRecord>
  providerSettingsLoadState: 'not-loaded' | 'loading' | 'loaded'
  // When the first-use card was put away for each subscription program (a time in milliseconds). The
  // card shows in the chat until then.
  subscriptionFirstUseNoticeSeenAtByProgramId: Partial<Record<PapelizSubscriptionProgramId, number>>
  loadAssistantProviderSettings: () => Promise<void>
  // Saves each provider given, by its id; the others stay as they are.
  saveAssistantProviderSettings: (providerSettingsList: readonly PapelizAssistantProviderSettingsRecord[]) => Promise<void>
  forgetAssistantProviderSettings: (papelizAssistantProviderId: string) => Promise<void>
  chooseActiveAssistantProviderModel: (activeProviderModel: PapelizActiveAssistantProviderModel) => Promise<void>
  markPapelizSubscriptionFirstUseNoticeSeen: (subscriptionProgramId: PapelizSubscriptionProgramId) => Promise<void>
}

// Where the first-use cards' times are kept, beside the other user settings.
const papelizSubscriptionFirstUseNoticeSeenAtSettingName = 'papelizSubscriptionFirstUseNoticeSeenAtByProgramId'

const papelizSubscriptionProgramIds: readonly PapelizSubscriptionProgramId[] = ['codex', 'muse']

export function isPapelizSubscriptionProgramId(storedProgramId: unknown): storedProgramId is PapelizSubscriptionProgramId {
  return typeof storedProgramId === 'string' && (papelizSubscriptionProgramIds as readonly string[]).includes(storedProgramId)
}

// A row's kind; rows saved before subscriptions are API keys.
export function readPapelizAssistantProviderKind(providerSettings: PapelizAssistantProviderSettingsRecord | undefined): PapelizAssistantProviderKind {
  return providerSettings?.papelizAssistantProviderKind === 'subscription' ? 'subscription' : 'api-key'
}

// A subscription's Advanced as it may be saved: a path that is not blank, and whole numbers of at least
// 1. Anything else goes back to the default (null).
export function normalizePapelizSubscriptionProgramSettings(subscriptionProgramSettings: Partial<PapelizSubscriptionProgramSettings> | undefined): PapelizSubscriptionProgramSettings {
  const readStoredPath = (storedPath: unknown) => (typeof storedPath === 'string' && storedPath.trim().length > 0 ? storedPath.trim() : null)
  return {
    chosenProgramFilePath: readStoredPath(subscriptionProgramSettings?.chosenProgramFilePath),
    programProfileFolderPath: readStoredPath(subscriptionProgramSettings?.programProfileFolderPath),
    answerTimeLimitSeconds: readPapelizProviderTokenCount(subscriptionProgramSettings?.answerTimeLimitSeconds) ?? null,
    contextWindowTokenCountOverride: readPapelizProviderTokenCount(subscriptionProgramSettings?.contextWindowTokenCountOverride) ?? null,
  }
}

// A provider's switched-on models. A row saved before several models could be switched on has only
// `providerModelName`, which carries over as its one model.
export function listPapelizEnabledProviderModelNames(providerSettings: PapelizAssistantProviderSettingsRecord | undefined): string[] {
  if (providerSettings === undefined) return []
  if (providerSettings.enabledProviderModelNames !== undefined) return providerSettings.enabledProviderModelNames
  const carriedOverProviderModelName = providerSettings.providerModelName?.trim() ?? ''
  return carriedOverProviderModelName.length > 0 ? [carriedOverProviderModelName] : []
}

// An Advanced number as it may be saved: a whole count of at least 1, or a temperature from 0 to 2.
export function readPapelizProviderTokenCount(storedTokenCount: unknown): number | undefined {
  return typeof storedTokenCount === 'number' && Number.isInteger(storedTokenCount) && storedTokenCount >= 1 ? storedTokenCount : undefined
}

export function readPapelizProviderTemperature(storedTemperature: unknown): number | undefined {
  return typeof storedTemperature === 'number' && Number.isFinite(storedTemperature) && storedTemperature >= 0 && storedTemperature <= 2 ? storedTemperature : undefined
}

// The program a subscription's row is for, from its provider: null for a provider the desktop app has
// no driver for, whose row is then never offered.
function findPapelizSubscriptionProgramIdForProvider(papelizAssistantProviderId: string): PapelizSubscriptionProgramId | null {
  const subscriptionProviderSupport = findPapelizAssistantSubscriptionProviderPreset(papelizAssistantProviderId)?.subscriptionProviderSupport
  return subscriptionProviderSupport?.subscriptionProviderSupportKind === 'supported' ? subscriptionProviderSupport.subscriptionProgramId : null
}

// A subscription's row as it is saved: no address and no key, its program from its provider, the
// program's own model as its one model, and its Advanced.
function normalizePapelizAssistantSubscriptionProviderSettings(providerSettings: PapelizAssistantProviderSettingsRecord): PapelizAssistantProviderSettingsRecord {
  const subscriptionProviderPreset = findPapelizAssistantSubscriptionProviderPreset(providerSettings.papelizAssistantProviderId)
  const subscriptionProgramId = findPapelizSubscriptionProgramIdForProvider(providerSettings.papelizAssistantProviderId)
  return {
    papelizAssistantProviderId: providerSettings.papelizAssistantProviderId,
    papelizAssistantProviderKind: 'subscription',
    providerBaseUrl: '',
    providerApiKey: '',
    enabledProviderModelNames: subscriptionProviderPreset === undefined ? [] : [describePapelizAssistantSubscriptionOwnModelName(subscriptionProviderPreset)],
    ...(subscriptionProgramId === null ? {} : { subscriptionProgramId }),
    subscriptionProgramSettings: normalizePapelizSubscriptionProgramSettings(providerSettings.subscriptionProgramSettings),
  }
}

// Builds a new subscription's row for a provider, with every Advanced setting at its default.
export function createDefaultPapelizAssistantSubscriptionProviderSettings(papelizAssistantProviderId: string): PapelizAssistantProviderSettingsRecord {
  return normalizePapelizAssistantSubscriptionProviderSettings({
    papelizAssistantProviderId,
    papelizAssistantProviderKind: 'subscription',
    providerBaseUrl: '',
    providerApiKey: '',
  })
}

// A row as it is saved now: switched-on models only, trimmed, each once, and the Advanced numbers
// that are set.
function normalizePapelizAssistantProviderSettings(providerSettings: PapelizAssistantProviderSettingsRecord): PapelizAssistantProviderSettingsRecord {
  if (readPapelizAssistantProviderKind(providerSettings) === 'subscription') return normalizePapelizAssistantSubscriptionProviderSettings(providerSettings)
  const enabledProviderModelNames = [
    ...new Set(listPapelizEnabledProviderModelNames(providerSettings).map((providerModelName) => providerModelName.trim()).filter((providerModelName) => providerModelName.length > 0)),
  ]
  const providerContextWindowTokenCount = readPapelizProviderTokenCount(providerSettings.providerContextWindowTokenCount)
  const providerMaximumOutputTokenCount = readPapelizProviderTokenCount(providerSettings.providerMaximumOutputTokenCount)
  const providerTemperature = readPapelizProviderTemperature(providerSettings.providerTemperature)
  const normalizedProviderBaseUrl = normalizePapelizProviderBaseUrl(providerSettings.providerBaseUrl) ?? providerSettings.providerBaseUrl.trim()
  return {
    papelizAssistantProviderId: providerSettings.papelizAssistantProviderId,
    papelizAssistantProviderKind: 'api-key',
    providerBaseUrl: normalizedProviderBaseUrl,
    providerApiKey: providerSettings.providerApiKey.trim(),
    enabledProviderModelNames,
    ...(providerContextWindowTokenCount === undefined ? {} : { providerContextWindowTokenCount }),
    ...(providerMaximumOutputTokenCount === undefined ? {} : { providerMaximumOutputTokenCount }),
    ...(providerTemperature === undefined ? {} : { providerTemperature }),
  }
}

// What a provider's settings send with each request, besides the model: its own address and key,
// the headers its preset needs and its Advanced settings. Never another provider's.
export function buildPapelizAssistantProviderConnection(
  providerSettings: PapelizAssistantProviderSettingsRecord,
  providerModelName: string,
): PapelizAssistantProviderConnection {
  const providerPreset = findPapelizAssistantProviderPreset(providerSettings.papelizAssistantProviderId)
  const providerMaximumOutputTokenCount = readPapelizProviderTokenCount(providerSettings.providerMaximumOutputTokenCount)
  const providerTemperature = readPapelizProviderTemperature(providerSettings.providerTemperature)
  return {
    providerBaseUrl: normalizePapelizProviderBaseUrl(providerSettings.providerBaseUrl) ?? providerSettings.providerBaseUrl.trim(),
    providerApiKey: providerSettings.providerApiKey.trim(),
    providerModelName,
    ...(providerPreset.providerExtraRequestHeaders === undefined ? {} : { providerExtraRequestHeaders: providerPreset.providerExtraRequestHeaders }),
    ...(providerMaximumOutputTokenCount === undefined ? {} : { providerMaximumOutputTokenCount }),
    ...(providerTemperature === undefined ? {} : { providerTemperature }),
  }
}

export function createDefaultPapelizAssistantProviderSettings(papelizAssistantProviderId: string): PapelizAssistantProviderSettingsRecord {
  const providerPreset = findPapelizAssistantProviderPreset(papelizAssistantProviderId)
  return {
    papelizAssistantProviderId,
    providerBaseUrl: providerPreset.providerBaseUrl,
    providerApiKey: '',
    enabledProviderModelNames: [],
  }
}

// Whether a saved row can be offered here: an API key always; a subscription only in the desktop app,
// and only for a program the desktop app has a driver for.
export function isPapelizSavedAssistantProviderOffered(providerSettings: PapelizAssistantProviderSettingsRecord | undefined): boolean {
  if (providerSettings === undefined) return false
  if (readPapelizAssistantProviderKind(providerSettings) === 'api-key') return true
  return isPapelizAssistantSubscriptionAvailable && isPapelizSubscriptionProgramId(providerSettings.subscriptionProgramId)
}

// The saved providers in the presets' order (the default preset first, Custom last, then the
// subscriptions). Outside the desktop app, subscriptions are left out.
export function listPapelizSavedAssistantProviderIds(providerSettingsByProviderId: Record<string, PapelizAssistantProviderSettingsRecord>): string[] {
  const presetProviderIds = [...papelizAssistantProviderPresets, ...papelizAssistantSubscriptionAsProviderPresets].map((providerPreset) => providerPreset.papelizAssistantProviderId)
  return Object.keys(providerSettingsByProviderId).filter((savedProviderId) => isPapelizSavedAssistantProviderOffered(providerSettingsByProviderId[savedProviderId])).sort(
    (firstProviderId, secondProviderId) =>
      (presetProviderIds.indexOf(firstProviderId) + 1 || presetProviderIds.length + 1) - (presetProviderIds.indexOf(secondProviderId) + 1 || presetProviderIds.length + 1),
  )
}

// The model the assistant uses: the one picked last while it is still switched on, else the picked
// provider's first model, else the first model of the first provider that has one. Null while no
// provider has a model switched on.
export function resolvePapelizActiveAssistantProviderModel(
  settingsState: Pick<PapelizAssistantProviderSettingsState, 'activeAssistantProviderId' | 'activeAssistantProviderModelName' | 'providerSettingsByProviderId'>,
): PapelizActiveAssistantProviderModel | null {
  const activeProviderSettings = settingsState.providerSettingsByProviderId[settingsState.activeAssistantProviderId]
  const activeProviderModelNames = isPapelizSavedAssistantProviderOffered(activeProviderSettings) ? listPapelizEnabledProviderModelNames(activeProviderSettings) : []
  const activeProviderModelName = activeProviderModelNames.includes(settingsState.activeAssistantProviderModelName)
    ? settingsState.activeAssistantProviderModelName
    : activeProviderModelNames[0]
  if (activeProviderModelName !== undefined) return { papelizAssistantProviderId: settingsState.activeAssistantProviderId, providerModelName: activeProviderModelName }
  for (const savedProviderId of listPapelizSavedAssistantProviderIds(settingsState.providerSettingsByProviderId)) {
    const firstProviderModelName = listPapelizEnabledProviderModelNames(settingsState.providerSettingsByProviderId[savedProviderId])[0]
    if (firstProviderModelName !== undefined) return { papelizAssistantProviderId: savedProviderId, providerModelName: firstProviderModelName }
  }
  return null
}

// For components: plain strings, so a selector gives back the same value while nothing changed.
export function selectActivePapelizAssistantProviderModelName(settingsState: PapelizAssistantProviderSettingsState): string {
  return resolvePapelizActiveAssistantProviderModel(settingsState)?.providerModelName ?? ''
}

export function selectActivePapelizAssistantProviderId(settingsState: PapelizAssistantProviderSettingsState): string {
  return resolvePapelizActiveAssistantProviderModel(settingsState)?.papelizAssistantProviderId ?? settingsState.activeAssistantProviderId
}

// The context window set in Advanced for the provider in use, or null to go by the model's own. A
// subscription's is its Context Window override.
export function selectActivePapelizAssistantProviderContextWindowTokenCount(settingsState: PapelizAssistantProviderSettingsState): number | null {
  const activeProviderModel = resolvePapelizActiveAssistantProviderModel(settingsState)
  if (activeProviderModel === null) return null
  const activeProviderSettings = settingsState.providerSettingsByProviderId[activeProviderModel.papelizAssistantProviderId]
  if (readPapelizAssistantProviderKind(activeProviderSettings) === 'subscription') {
    return readPapelizProviderTokenCount(activeProviderSettings?.subscriptionProgramSettings?.contextWindowTokenCountOverride) ?? null
  }
  return readPapelizProviderTokenCount(activeProviderSettings?.providerContextWindowTokenCount) ?? null
}

// The subscription the assistant answers with, when the model picked on the model chip is one:
// which program, its Advanced settings, and the model to ask for (null for the program's own, which
// is the only one Papeliz offers today). Null for an API key, or outside the desktop app.
export interface PapelizActiveSubscriptionProvider {
  subscriptionProgramId: PapelizSubscriptionProgramId
  subscriptionProgramSettings: PapelizSubscriptionProgramSettings
  chosenModelName: string | null
}

// The last answer, kept while the row and the model it came from stay the same, so a component's
// selector gets the same object back while nothing changed.
let papelizActiveSubscriptionProviderCache: {
  activeProviderSettings: PapelizAssistantProviderSettingsRecord
  activeProviderModelName: string
  activeSubscriptionProvider: PapelizActiveSubscriptionProvider
} | null = null

export function selectActivePapelizSubscriptionProvider(
  settingsState: Pick<PapelizAssistantProviderSettingsState, 'activeAssistantProviderId' | 'activeAssistantProviderModelName' | 'providerSettingsByProviderId'>,
): PapelizActiveSubscriptionProvider | null {
  const activeProviderModel = resolvePapelizActiveAssistantProviderModel(settingsState)
  if (activeProviderModel === null) return null
  const activeProviderSettings = settingsState.providerSettingsByProviderId[activeProviderModel.papelizAssistantProviderId]
  if (activeProviderSettings === undefined || readPapelizAssistantProviderKind(activeProviderSettings) !== 'subscription') return null
  const subscriptionProgramId = activeProviderSettings.subscriptionProgramId
  if (!isPapelizSubscriptionProgramId(subscriptionProgramId)) return null
  if (
    papelizActiveSubscriptionProviderCache !== null &&
    papelizActiveSubscriptionProviderCache.activeProviderSettings === activeProviderSettings &&
    papelizActiveSubscriptionProviderCache.activeProviderModelName === activeProviderModel.providerModelName
  ) {
    return papelizActiveSubscriptionProviderCache.activeSubscriptionProvider
  }
  const subscriptionProviderPreset = findPapelizAssistantSubscriptionProviderPresetByProgramId(subscriptionProgramId)
  const programOwnModelName = subscriptionProviderPreset === undefined ? null : describePapelizAssistantSubscriptionOwnModelName(subscriptionProviderPreset)
  const activeSubscriptionProvider: PapelizActiveSubscriptionProvider = {
    subscriptionProgramId,
    subscriptionProgramSettings: normalizePapelizSubscriptionProgramSettings(activeProviderSettings.subscriptionProgramSettings),
    chosenModelName: activeProviderModel.providerModelName === programOwnModelName ? null : activeProviderModel.providerModelName,
  }
  papelizActiveSubscriptionProviderCache = { activeProviderSettings, activeProviderModelName: activeProviderModel.providerModelName, activeSubscriptionProvider }
  return activeSubscriptionProvider
}

export const usePapelizAssistantProviderSettingsStore = create<PapelizAssistantProviderSettingsState>()((setSettingsState, getSettingsState) => ({
  activeAssistantProviderId: papelizDefaultAssistantProviderId,
  activeAssistantProviderModelName: '',
  providerSettingsByProviderId: {},
  providerSettingsLoadState: 'not-loaded',
  subscriptionFirstUseNoticeSeenAtByProgramId: {},

  loadAssistantProviderSettings: async () => {
    if (getSettingsState().providerSettingsLoadState !== 'not-loaded') return
    setSettingsState({ providerSettingsLoadState: 'loading' })
    const storedProviderSettings = isPapelizBrowserDatabaseAvailable()
      ? await readAllPapelizBrowserDatabaseRecords<PapelizAssistantProviderSettingsRecord>(papelizAssistantProviderKeysStoreName).catch(() => [])
      : []
    const activeAssistantProviderId = await readPapelizUserSetting<string>(papelizActiveAssistantProviderSettingName, papelizDefaultAssistantProviderId)
    // Saved before several models: none, so the active provider's one model is used.
    const activeAssistantProviderModelName = await readPapelizUserSetting<string>(papelizActiveAssistantProviderModelNameSettingName, '')
    const storedSubscriptionFirstUseNoticeSeenAt = await readPapelizUserSetting<unknown>(papelizSubscriptionFirstUseNoticeSeenAtSettingName, {})
    setSettingsState({
      activeAssistantProviderId,
      activeAssistantProviderModelName,
      providerSettingsByProviderId: Object.fromEntries(
        storedProviderSettings.map((providerSettings) => [providerSettings.papelizAssistantProviderId, normalizePapelizAssistantProviderSettings(providerSettings)]),
      ),
      providerSettingsLoadState: 'loaded',
      subscriptionFirstUseNoticeSeenAtByProgramId: readPapelizSubscriptionFirstUseNoticeSeenAt(storedSubscriptionFirstUseNoticeSeenAt),
    })
  },

  saveAssistantProviderSettings: async (providerSettingsList) => {
    for (const providerSettings of providerSettingsList) {
      if (readPapelizAssistantProviderKind(providerSettings) === 'subscription') continue
      const providerBaseUrlValidation = validatePapelizProviderBaseUrl(providerSettings.providerBaseUrl)
      if (!providerBaseUrlValidation.isProviderBaseUrlValid) throw new Error(providerBaseUrlValidation.providerBaseUrlProblem)
    }
    const normalizedProviderSettingsList = providerSettingsList.map(normalizePapelizAssistantProviderSettings)
    const activeProviderModelBeforeSave = resolvePapelizActiveAssistantProviderModel(getSettingsState())
    setSettingsState((settingsState) => ({
      providerSettingsByProviderId: {
        ...settingsState.providerSettingsByProviderId,
        ...Object.fromEntries(normalizedProviderSettingsList.map((providerSettings) => [providerSettings.papelizAssistantProviderId, providerSettings])),
      },
    }))
    if (isPapelizBrowserDatabaseAvailable()) {
      for (const providerSettings of normalizedProviderSettingsList) await putPapelizBrowserDatabaseRecord(papelizAssistantProviderKeysStoreName, providerSettings)
    }
    // Adding a provider or a model never changes the model in use; only the model chip does, or
    // switching that model off. The first save picks the first model switched on.
    const settingsStateAfterSave = getSettingsState()
    const isModelInUseStillOn =
      activeProviderModelBeforeSave !== null &&
      listPapelizEnabledProviderModelNames(settingsStateAfterSave.providerSettingsByProviderId[activeProviderModelBeforeSave.papelizAssistantProviderId]).includes(
        activeProviderModelBeforeSave.providerModelName,
      )
    const keptActiveProviderModel = isModelInUseStillOn ? activeProviderModelBeforeSave : resolvePapelizActiveAssistantProviderModel(settingsStateAfterSave)
    if (
      keptActiveProviderModel !== null &&
      (keptActiveProviderModel.papelizAssistantProviderId !== settingsStateAfterSave.activeAssistantProviderId ||
        keptActiveProviderModel.providerModelName !== settingsStateAfterSave.activeAssistantProviderModelName)
    ) {
      await getSettingsState().chooseActiveAssistantProviderModel(keptActiveProviderModel)
    }
  },

  forgetAssistantProviderSettings: async (papelizAssistantProviderId) => {
    setSettingsState((settingsState) => {
      const providerSettingsByProviderId = { ...settingsState.providerSettingsByProviderId }
      delete providerSettingsByProviderId[papelizAssistantProviderId]
      return { providerSettingsByProviderId }
    })
    if (isPapelizBrowserDatabaseAvailable()) await deletePapelizBrowserDatabaseRecord(papelizAssistantProviderKeysStoreName, papelizAssistantProviderId)
  },

  chooseActiveAssistantProviderModel: async ({ papelizAssistantProviderId, providerModelName }) => {
    setSettingsState({ activeAssistantProviderId: papelizAssistantProviderId, activeAssistantProviderModelName: providerModelName })
    await writePapelizUserSetting(papelizActiveAssistantProviderSettingName, papelizAssistantProviderId)
    await writePapelizUserSetting(papelizActiveAssistantProviderModelNameSettingName, providerModelName)
  },

  markPapelizSubscriptionFirstUseNoticeSeen: async (subscriptionProgramId) => {
    if (getSettingsState().subscriptionFirstUseNoticeSeenAtByProgramId[subscriptionProgramId] !== undefined) return
    setSettingsState((settingsState) => ({
      subscriptionFirstUseNoticeSeenAtByProgramId: { ...settingsState.subscriptionFirstUseNoticeSeenAtByProgramId, [subscriptionProgramId]: Date.now() },
    }))
    await writePapelizUserSetting(papelizSubscriptionFirstUseNoticeSeenAtSettingName, getSettingsState().subscriptionFirstUseNoticeSeenAtByProgramId)
  },
}))

// The first-use cards' times as stored: a time for each known program, anything else left out.
function readPapelizSubscriptionFirstUseNoticeSeenAt(storedSeenAt: unknown): Partial<Record<PapelizSubscriptionProgramId, number>> {
  if (typeof storedSeenAt !== 'object' || storedSeenAt === null) return {}
  return Object.fromEntries(
    Object.entries(storedSeenAt).filter(
      ([storedProgramId, storedSeenAtTime]) => isPapelizSubscriptionProgramId(storedProgramId) && typeof storedSeenAtTime === 'number' && Number.isFinite(storedSeenAtTime),
    ),
  )
}

// The store's own action, for callers outside a component.
export function markPapelizSubscriptionFirstUseNoticeSeen(subscriptionProgramId: PapelizSubscriptionProgramId): Promise<void> {
  return usePapelizAssistantProviderSettingsStore.getState().markPapelizSubscriptionFirstUseNoticeSeen(subscriptionProgramId)
}

// The setup problem while no provider has been chosen at all.
export const papelizAssistantProviderNotChosenProblem = 'Add your provider and API key to start.'

// The provider and model the assistant should use now, or a plain reason why it can't run yet.
export function getActivePapelizAssistantProviderConnection():
  | { providerConnectionOutcome: 'ready'; providerConnection: PapelizAssistantProviderConnection; providerDisplayName: string }
  | { providerConnectionOutcome: 'not-set-up'; providerSetupProblem: string } {
  const settingsState = usePapelizAssistantProviderSettingsStore.getState()
  const activeProviderModel = resolvePapelizActiveAssistantProviderModel(settingsState)
  if (activeProviderModel === null) {
    return {
      providerConnectionOutcome: 'not-set-up',
      providerSetupProblem: Object.keys(settingsState.providerSettingsByProviderId).length === 0 ? papelizAssistantProviderNotChosenProblem : 'Switch on a model.',
    }
  }
  const providerPreset = findPapelizAssistantProviderPreset(activeProviderModel.papelizAssistantProviderId)
  const providerSettings = settingsState.providerSettingsByProviderId[activeProviderModel.papelizAssistantProviderId]
  if (providerSettings === undefined) return { providerConnectionOutcome: 'not-set-up', providerSetupProblem: papelizAssistantProviderNotChosenProblem }
  // A subscription has no address or key to call: its program answers through the subscription turn
  // (selectActivePapelizSubscriptionProvider), which the chat checks for first.
  if (readPapelizAssistantProviderKind(providerSettings) === 'subscription') {
    return { providerConnectionOutcome: 'not-set-up', providerSetupProblem: `${providerPreset.providerPresetDisplayName} answers in the chat only. Pick a model with an API key for this.` }
  }
  const providerBaseUrlValidation = validatePapelizProviderBaseUrl(providerSettings.providerBaseUrl)
  if (!providerBaseUrlValidation.isProviderBaseUrlValid) {
    return { providerConnectionOutcome: 'not-set-up', providerSetupProblem: providerBaseUrlValidation.providerBaseUrlProblem }
  }
  if (providerPreset.isProviderApiKeyRequired && providerSettings.providerApiKey.length === 0) {
    return { providerConnectionOutcome: 'not-set-up', providerSetupProblem: `Add your ${providerPreset.providerPresetDisplayName} API key.` }
  }
  // The key and the address come from the same row, so a key goes only to its own provider.
  return {
    providerConnectionOutcome: 'ready',
    providerConnection: buildPapelizAssistantProviderConnection(providerSettings, activeProviderModel.providerModelName),
    providerDisplayName: providerPreset.providerPresetDisplayName,
  }
}
