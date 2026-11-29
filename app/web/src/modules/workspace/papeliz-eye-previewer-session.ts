import { isPapelizDesktopApp } from 'virtual:papeliz-desktop-platform-availability'
import { usePapelizAssistantMediaModelChoicesStore } from '../assistant/papeliz-assistant-media-model-choices-store'
import { usePapelizAssistantModelPricesStore } from '../assistant/papeliz-assistant-model-prices'
import { usePapelizAssistantProviderSettingsStore } from '../assistant/papeliz-assistant-provider-settings-store'
import { usePapelizAssistantRunOptionsStore } from '../assistant/papeliz-assistant-run-options-store'
import { holdPapelizDesktopSubscriptionsForPreview } from '../assistant/papeliz-assistant-subscription-status-store'
import { holdPapelizUserSettingsInMemoryForPreview } from '../settings/papeliz-user-settings'
import { usePapelizSyncEnginePreviewStore } from '../sync/papeliz-sync-engine-preview-store'
import { usePapelizSyncSyncedVaultsPagePreviewStore } from '../sync/papeliz-sync-synced-vaults-page-preview-store'
import { usePapelizTemplateGalleryPagePreviewStore } from '../template-gallery/papeliz-template-gallery-page-preview-store'
import { applyPapelizThemePreference, loadPapelizThemePreference, usePapelizThemeStore } from '../ui/papeliz-theme'
import { holdPapelizVaultEncryptionDeviceStoreInMemoryForPreview } from '../vault/papeliz-vault-encryption-device-store'
import { papelizEyePreviewerDesktopSubscriptions, setPapelizEyePreviewerSubscriptionProgramLooks } from './papeliz-eye-previewer-subscription-programs'
import { usePapelizFileListThisNoteStore } from './papeliz-file-list-this-note-store'
import { usePapelizKeyBindingsStore } from './papeliz-key-bindings-store'
import { usePapelizNoteTabsLayoutStore } from './papeliz-note-tabs-layout-store'
import { usePapelizNoteTypographyStore } from './papeliz-note-typography-store'
import { usePapelizWorkspaceEyePreviewerStore } from './papeliz-workspace-eye-previewer'
import { reloadPapelizWorkspaceIssueLogFromStorage } from './papeliz-workspace-issue-log-store'
import { usePapelizWorkspacePanelWidthsStore } from './papeliz-workspace-panel-widths-store'

// The eye previewer's session (development builds only): while any previewer holds a state, nothing the app does is
// kept. A setting written stays in memory (papeliz-user-settings.ts), and so does every notice in the issue log and every
// vault key a preview would remember (papeliz-vault-encryption-device-store.ts). In Papeliz for Windows, the subscription
// programs are stood in for (papeliz-eye-previewer-subscription-programs.ts), so no preview starts, finds or asks a
// real one. Once every previewer is Live again, what the previews wrote goes, and each setting the app shows is read
// again from storage, as it was before the first preview.

let isAnyPreviewerHeld = false
let isFollowingPreviewers = false

function readIsAnyPreviewerHeld(): boolean {
  return (
    usePapelizWorkspaceEyePreviewerStore.getState().heldWorkspaceEyePreviewerState !== null ||
    usePapelizTemplateGalleryPagePreviewStore.getState().heldTemplateGalleryPagePreview !== null ||
    usePapelizSyncSyncedVaultsPagePreviewStore.getState().heldSyncedVaultsPagePreview !== null ||
    usePapelizSyncEnginePreviewStore.getState().heldSyncEnginePreview !== null
  )
}

// Every setting a held state could have changed, read again from storage.
async function readSettingsAgainAfterPreviews(): Promise<void> {
  usePapelizAssistantMediaModelChoicesStore.setState({ mediaModelChoicesLoadState: 'not-loaded' })
  const papelizThemePreference = await loadPapelizThemePreference()
  usePapelizThemeStore.setState({ papelizThemePreference })
  applyPapelizThemePreference(papelizThemePreference)
  await Promise.allSettled([
    reloadPapelizWorkspaceIssueLogFromStorage(),
    usePapelizAssistantProviderSettingsStore.getState().loadAssistantProviderSettings(),
    usePapelizAssistantRunOptionsStore.getState().loadAssistantRunOptions(),
    usePapelizAssistantMediaModelChoicesStore.getState().loadAssistantMediaModelChoices(),
    usePapelizAssistantModelPricesStore.getState().loadUserModelPrices(),
    usePapelizFileListThisNoteStore.getState().loadFileListThisNoteSection(),
    usePapelizKeyBindingsStore.getState().loadKeyBindings(),
    usePapelizNoteTabsLayoutStore.getState().loadNoteTabsLayout(),
    usePapelizNoteTypographyStore.getState().loadNoteTypography(),
    usePapelizWorkspacePanelWidthsStore.getState().loadWorkspacePanelWidths(),
  ])
}

function followPreviewers(): void {
  const isHeldNow = readIsAnyPreviewerHeld()
  if (isHeldNow === isAnyPreviewerHeld) return
  isAnyPreviewerHeld = isHeldNow
  holdPapelizUserSettingsInMemoryForPreview(isHeldNow)
  holdPapelizVaultEncryptionDeviceStoreInMemoryForPreview(isHeldNow)
  if (isPapelizDesktopApp) {
    if (!isHeldNow) setPapelizEyePreviewerSubscriptionProgramLooks({})
    holdPapelizDesktopSubscriptionsForPreview(isHeldNow ? papelizEyePreviewerDesktopSubscriptions : null)
  }
  if (!isHeldNow) void readSettingsAgainAfterPreviews()
}

// Starts following every previewer, once; the top bar's previewer button calls it as it loads.
export function startFollowingPapelizEyePreviewers(): void {
  if (!import.meta.env.DEV || isFollowingPreviewers) return
  isFollowingPreviewers = true
  usePapelizWorkspaceEyePreviewerStore.subscribe(followPreviewers)
  usePapelizTemplateGalleryPagePreviewStore.subscribe(followPreviewers)
  usePapelizSyncSyncedVaultsPagePreviewStore.subscribe(followPreviewers)
  usePapelizSyncEnginePreviewStore.subscribe(followPreviewers)
  followPreviewers()
}
