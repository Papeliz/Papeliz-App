import {
  isPapelizBrowserDatabaseAvailable,
  papelizUserSettingsStoreName,
  putPapelizBrowserDatabaseRecord,
  readPapelizBrowserDatabaseRecord,
} from '../browser-database/papeliz-browser-database'

// One row of the IndexedDB store `papelizUserSettings`: a setting's name and its value.
interface PapelizUserSettingRecord<PapelizUserSettingValue> {
  papelizUserSettingName: string
  papelizUserSettingValue: PapelizUserSettingValue
}

export const papelizThemePreferenceSettingName = 'papelizThemePreference'
export const papelizActiveAssistantProviderSettingName = 'papelizActiveAssistantProviderId'
// The model picked on the assistant's model chip, of the provider above (papeliz-assistant-provider-settings-store.ts).
export const papelizActiveAssistantProviderModelNameSettingName = 'papelizActiveAssistantProviderModelName'
export const papelizWorkspacePanelWidthsSettingName = 'papelizWorkspacePanelWidths'
// The note's font, size and width (papeliz-note-typography-store.ts).
export const papelizNoteTypographySettingName = 'papelizNoteTypography'
// The note's zoom, from the status bar or Ctrl+scroll (papeliz-note-typography-store.ts).
export const papelizNoteZoomPercentSettingName = 'papelizNoteZoomPercent'
// Whether the file list shows hidden folders and notes (papeliz-workspace-store.ts).
export const papelizHiddenVaultEntriesShownSettingName = 'papelizHiddenVaultEntriesShown'
// The open-notes strip: one scrolling row, or rows that stack (papeliz-note-tabs-layout-store.ts).
export const papelizNoteTabsLayoutSettingName = 'papelizNoteTabsLayout'
// The shortcuts changed in Key Bindings; the others keep their defaults (papeliz-key-bindings-store.ts).
export const papelizKeyBindingsSettingName = 'papelizKeyBindings'
// This note under the file list: folded or not, and Outline or Backlinks (papeliz-file-list-this-note-store.ts).
export const papelizFileListThisNoteSectionSettingName = 'papelizFileListThisNoteSection'
// The AI Assistant's mode (Ask, Plan, Write) and effort (papeliz-assistant-run-options-store.ts).
export const papelizAssistantRunOptionsSettingName = 'papelizAssistantRunOptions'
// Prices per model that the user typed over Papeliz's own (papeliz-assistant-model-prices.ts).
export const papelizAssistantModelPricesSettingName = 'papelizAssistantModelPrices'
// The paper Word and PDF exports print on, a named size or a custom one (papeliz-settings-gear-export-page.tsx).
export const papelizExportPaperSizeSettingName = 'papelizExportPaperSize'
// Export › HTML's settings: theme, accent and its own text settings (papeliz-settings-gear-export-page.tsx).
export const papelizHtmlExportSettingsSettingName = 'papelizHtmlExportSettings'
// Export › Template's settings, by vault id (papeliz-settings-gear-export-page.tsx).
export const papelizTemplateExportSettingsSettingName = 'papelizTemplateExportSettings'
// Every notice's issue log of the last 30 days, for Settings › Logs (papeliz-workspace-issue-log-store.ts).
export const papelizWorkspaceIssueLogSettingName = 'papelizWorkspaceIssueLog'

const papelizUserSettingReadTimeoutMilliseconds = 400

// While the eye previewer holds a state (development builds only), a setting written is kept here instead of in the
// browser's storage, and read back from here, so a press in a held state never saves a setting. Null while nothing is
// held; letting go drops whatever the preview wrote (papeliz-eye-previewer-session.ts).
let previewHeldUserSettingValuesByName: Map<string, unknown> | null = null

export function holdPapelizUserSettingsInMemoryForPreview(isHeldForPreview: boolean): void {
  if (!import.meta.env.DEV) return
  previewHeldUserSettingValuesByName = isHeldForPreview ? (previewHeldUserSettingValuesByName ?? new Map()) : null
}

export function isPapelizUserSettingsHeldInMemoryForPreview(): boolean {
  return previewHeldUserSettingValuesByName !== null
}

// Reads a setting, or gives back the fallback when there is none, the database is unavailable, or
// it answers too slowly to hold up the first paint.
export async function readPapelizUserSetting<PapelizUserSettingValue>(
  papelizUserSettingName: string,
  fallbackUserSettingValue: PapelizUserSettingValue,
): Promise<PapelizUserSettingValue> {
  if (previewHeldUserSettingValuesByName?.has(papelizUserSettingName) === true) {
    return previewHeldUserSettingValuesByName.get(papelizUserSettingName) as PapelizUserSettingValue
  }
  if (!isPapelizBrowserDatabaseAvailable()) return fallbackUserSettingValue
  const settingRead = readPapelizBrowserDatabaseRecord<PapelizUserSettingRecord<PapelizUserSettingValue>>(papelizUserSettingsStoreName, papelizUserSettingName)
    .then((userSettingRecord) => userSettingRecord?.papelizUserSettingValue ?? fallbackUserSettingValue)
    .catch(() => fallbackUserSettingValue)
  const settingReadTimeout = new Promise<PapelizUserSettingValue>((resolveWithFallback) =>
    setTimeout(() => resolveWithFallback(fallbackUserSettingValue), papelizUserSettingReadTimeoutMilliseconds),
  )
  return Promise.race([settingRead, settingReadTimeout])
}

export async function writePapelizUserSetting<PapelizUserSettingValue>(
  papelizUserSettingName: string,
  papelizUserSettingValue: PapelizUserSettingValue,
): Promise<void> {
  if (previewHeldUserSettingValuesByName !== null) {
    previewHeldUserSettingValuesByName.set(papelizUserSettingName, papelizUserSettingValue)
    return
  }
  if (!isPapelizBrowserDatabaseAvailable()) return
  const userSettingRecord: PapelizUserSettingRecord<PapelizUserSettingValue> = { papelizUserSettingName, papelizUserSettingValue }
  await putPapelizBrowserDatabaseRecord(papelizUserSettingsStoreName, userSettingRecord)
}
