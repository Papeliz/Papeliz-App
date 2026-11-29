import { createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { create, type StoreApi } from 'zustand'
import type { PapelizAssistantChatEntry, PapelizAssistantProposal } from '../assistant/papeliz-assistant-conversation-store'
import { usePapelizAssistantConversationStore } from '../assistant/papeliz-assistant-conversation-store'
import { usePapelizImagineAskStore } from '../assistant/papeliz-assistant-imagine-ask-store'
import { usePapelizImagineStore } from '../assistant/papeliz-assistant-imagine-store'
import { setPapelizInlineEditRangeEffect } from '../assistant/papeliz-assistant-inline-edit-extension'
import { usePapelizInlineEditStore } from '../assistant/papeliz-assistant-inline-edit-store'
import { EditorView } from '@codemirror/view'
import { usePapelizAssistantPanelUiStore } from '../assistant/papeliz-assistant-panel-ui-store'
import { findPapelizAssistantProviderPreset } from '../assistant/papeliz-assistant-provider-presets'
import { findPapelizAssistantSubscriptionProviderPreset } from '../assistant/papeliz-assistant-subscription-providers'
import { getActivePapelizAssistantProviderConnection, usePapelizAssistantProviderSettingsStore } from '../assistant/papeliz-assistant-provider-settings-store'
import type { PapelizNoteViewMode } from '../note-editor/papeliz-note-editor'
import { describePapelizFailureCodeMessage } from '../vault/papeliz-failure-code-words'
import { describePapelizFolderAccessOffReason, type PapelizFolderAccessOffReason } from '../vault/papeliz-folder-access-support'
import type { PapelizVaultSyncableFileStat } from '../vault/papeliz-directory-handle-vault-adapter'
import { PapelizInMemoryVaultAdapter, type PapelizInMemoryVaultNote } from '../vault/papeliz-in-memory-vault-adapter'
import type { PapelizOpenVault } from '../vault/papeliz-open-vault'
import { papelizBrowserVaultDefaultBackupReminderIntervalMinutes } from '../vault/papeliz-browser-vaults'
import type { PapelizRecentDesktopFolderVault, PapelizRecentVault, PapelizStartScreenRecentVault } from '../vault/papeliz-recent-vaults'
import { papelizSampleVaultNotes } from '../vault/papeliz-sample-vault-notes'
import { PapelizSingleFileReadOnlyVaultAdapter } from '../vault/papeliz-single-file-read-only-vault-adapter'
import { PapelizLoadingOpeningScreen } from '../ui/papeliz-loading-opening-screen'
import { PapelizVaultOperationError, type PapelizVaultAdapter, type PapelizVaultTreeListingOptions } from '../vault/papeliz-vault-adapter'
import { isPapelizEndToEndVaultAdapter, rememberPapelizVaultEncryptionKeyOnThisDevice } from '../vault/papeliz-vault-encryption'
import type { PapelizVaultStoredFileAccess } from '../vault/papeliz-vault-encryption-stored-files'
import type { PapelizVaultImportFile, PapelizVaultImportOptions } from '../vault/papeliz-vault-folder-import'
import { mergePapelizVaultNoteText } from '../vault/papeliz-vault-note-merge'
import { requestPapelizFileExplorerSearch } from './papeliz-file-explorer-search-request-store'
import { usePapelizFileListThisNoteStore } from './papeliz-file-list-this-note-store'
import { describePapelizKeyboardShortcut, readPapelizKeyBindingShortcut, usePapelizKeyBindingsStore } from './papeliz-key-bindings-store'
import { usePapelizNoteTabsLayoutStore } from './papeliz-note-tabs-layout-store'
import { usePapelizNoteTypographyStore } from './papeliz-note-typography-store'
import { usePapelizSettingsGearSettingsPagePreviewStore } from './papeliz-settings-gear-settings-page-preview-store'
import { usePapelizSingleFileAddToVaultRequestStore } from './papeliz-single-file-add-to-vault-request-store'
import type { PapelizTemplateGalleryVaultImportPreviewLook } from '../template-gallery/papeliz-template-gallery-page-previewer-menu-items'
import { usePapelizVaultImportButtonPreviewStore } from './papeliz-vault-import-button-preview-store'
import { usePapelizVaultSwitcherPreviewStore } from './papeliz-vault-switcher-preview-store'
import { usePapelizBrowserStorageStore } from './papeliz-browser-storage-store'
import { holdPapelizBrowserVaultPreviewStandIn, usePapelizBrowserVaultBackupReminderStore } from './papeliz-browser-vault-backup-reminder-store'
import type { PapelizEyePreviewerBrowserVaultLook } from './papeliz-eye-previewer-browser-vault'
import { parsePapelizReleaseVersion, type PapelizReleasePlatform, type PapelizReleaseVersion } from './papeliz-new-version-check'
import { usePapelizNewVersionStore } from './papeliz-new-version-store'
import { usePapelizTopbarExportPanelPreviewStore } from './papeliz-topbar-export-panel-preview-store'
import { usePapelizDeviceLogPreviewStore } from '../device-log/papeliz-device-log-preview-store'
import { usePapelizMobileLayoutPreviewStore, type PapelizMobileLayoutPreview } from '../mobile/papeliz-mobile-layout-preview-store'
import { usePapelizSyncDialogPreviewStore } from '../sync/papeliz-sync-dialog-preview-store'
import { usePapelizSyncFlowStore } from '../sync/papeliz-sync-flow-store'
import { notePapelizSyncStartScreenDownloadFirstByteSample } from '../sync/papeliz-sync-start-screen-download-progress'
import { usePapelizSyncStartScreenDownloadStore, type PapelizSyncStartScreenDownload } from '../sync/papeliz-sync-start-screen-download-store'
import { isPapelizDesktopApp } from 'virtual:papeliz-desktop-platform-availability'
import type { PapelizRecentSingleFile } from '../vault/papeliz-open-single-file'
import { requestPapelizSettingsGearPage, type PapelizSettingsGearPage } from './papeliz-settings-gear-page-request-store'
import { usePapelizStartScreenEyePreviewStore, type PapelizStartScreenEyePreview } from './papeliz-start-screen-eye-preview-store'
import type { PapelizEyePreviewerAssistantChatLook } from './papeliz-eye-previewer-assistant-chat'
import type {
  PapelizEyePreviewerAssistantContext,
  PapelizEyePreviewerImagineLook,
  PapelizEyePreviewerPlanLook,
  PapelizEyePreviewerProviderLook,
} from './papeliz-eye-previewer-assistant'
import type { PapelizEyePreviewerDeviceLogLook, PapelizEyePreviewerExportLook } from './papeliz-eye-previewer-exports'
import type { PapelizEyePreviewerNoticeLook } from './papeliz-eye-previewer-notices'
import type { PapelizSyncSignInLandingStep } from '../sync/papeliz-sync-sign-in-landing-tab'
import type { PapelizEyePreviewerSubscriptionLook } from './papeliz-eye-previewer-subscriptions'
import type { PapelizEyePreviewerEncryptionChangeLook, PapelizEyePreviewerUnlockLook } from './papeliz-eye-previewer-encryption'
import { isPapelizEyePreviewerVaultId, papelizEyePreviewerVaultIdPrefix } from './papeliz-eye-previewer-vault-id'
import type { PapelizEyePreviewerVaultSyncLook } from './papeliz-eye-previewer-vault-sync'
import type { PapelizEyePreviewerNewVaultLook } from './papeliz-eye-previewer-new-vault'
import type { PapelizSyncFakeEngineScenario } from '../sync/papeliz-sync-fake-engine'
import { startPapelizWorkspaceIssueLog, usePapelizWorkspaceIssueLogStore } from './papeliz-workspace-issue-log-store'
import { describePapelizNoteRecoveryFoundNotice, describePapelizPreviewOnlyNotice } from './papeliz-workspace-notice-catalogue'
import {
  makePapelizNoteCheckKey,
  makePapelizSyncHeldFileKey,
  usePapelizNoteChecksStore,
  type PapelizNoteChecksState,
} from '../note-checks/papeliz-note-checks-store'
import { describePapelizNoteCheckSyncFailureReason } from '../note-checks/papeliz-note-checks-words'
import { holdPapelizNoteChecksDesktopFileSystemPreviewStandIn } from '../note-checks/papeliz-note-checks-workspace-watch'
import type { PapelizSyncHeldFileReading } from '../sync/papeliz-sync-engine-contract'
import {
  usePapelizWorkspaceStore,
  type PapelizLoadedVaultNote,
  type PapelizUnsavedVaultNoteBeforeClose,
  type PapelizUnsavedVaultNoteReason,
  type PapelizVaultCloseKind,
} from './papeliz-workspace-store'

// The eye previewer, in development builds only (papeliz-top-bar-previewer-slot.tsx). Its states are
// listed by the previewer button in the top bar, on the start screen and in a vault, and it holds the app
// in one of its states so every label, message and toast can be looked at without making it happen
// for real:
// - the start screen's states, first: the folder actions off in this browser, Open Vault failing,
//   and the Recent and Hidden lists with made-up vaults (papeliz-start-screen-eye-preview-store.ts);
// - a vault's states: a made-up vault opened in the workspace and held in one of its states.
// Nothing is read from or written to a disk or the browser's storage, no message goes to a provider
// and no setting is saved. Live puts everything back.

// Every state the previewer can hold, in its menu's order.
export const papelizWorkspaceEyePreviewerStates = [
  'start-folder-access-unsupported',
  'start-folder-access-unsupported-panel-error',
  'start-folder-access-writes-blocked',
  'start-folder-access-writes-blocked-panel-error',
  'start-folder-access-chooser-unavailable',
  'start-folder-access-chooser-unavailable-panel-error',
  'start-open-vault-permission-refused',
  'start-open-vault-folder-gone',
  'start-browser-storage-off',
  'start-browser-storage-off-panel-error',
  'start-no-vault-storage',
  'start-no-vault-storage-panel-error',
  'start-recent-vaults-empty',
  'start-recent-vaults-all-hidden',
  'start-recent-vaults-listed',
  'start-recent-vaults-many',
  'start-recent-vaults-search-no-match',
  'start-recent-vaults-search-hidden-match',
  'start-recent-vaults-reloading',
  'start-recent-vaults-encrypted',
  'start-recent-vaults-with-files',
  'start-recent-files-only',
  'start-recent-vaults-opening-vault',
  'start-recent-vaults-opening-file',
  'start-recent-vaults-folder-window-open',
  'start-recent-vaults-sync-downloading',
  'start-recent-vaults-sync-download-stopped',
  'start-recent-vaults-sync-badges',
  'start-recent-vaults-sync-closed',
  'start-recent-vaults-choose-again',
  'start-recent-vault-menu',
  'start-recent-browser-vault-menu',
  'start-recent-file-menu',
  'start-hidden-vaults-empty',
  'start-hidden-vaults-listed',
  'start-hidden-vault-delete-one',
  'start-hidden-vaults-delete-all',
  'start-hidden-vaults-deleting',
  'start-hidden-vault-deleted',
  'start-notice-no-folder-picked',
  'start-notice-browser-storage-off',
  'start-notice-backup-saved',
  'start-notice-backup-failed',
  'start-notice-vault-rename-failed',
  'start-notice-vault-opened-as-it-is',
  'start-notice-single-file-open-failed',
  'start-hidden-vaults-delete-partly-failed',
  'start-hidden-vaults-search-no-match',
  'start-hidden-vault-delete-one-typed',
  'start-hidden-browser-vault-delete-one',
  'start-hidden-vaults-delete-all-folders',
  'start-new-vault-form',
  'start-new-vault-browser-storage',
  'start-new-vault-browser-storage-only',
  'start-new-vault-folder-storage-only',
  'start-new-vault-no-storage',
  'start-new-vault-create-failed',
  'start-new-vault-making',
  'start-new-vault-folder-picked',
  'start-new-vault-name-empty',
  'start-new-vault-name-problem',
  'start-new-vault-name-taken-by-a-vault',
  'start-new-vault-name-taken-by-a-folder',
  'start-new-vault-folder-name-field',
  'start-new-vault-folder-name-typed',
  'start-new-vault-compare',
  'start-new-vault-end-to-end',
  'start-new-vault-passphrases-differ',
  'start-new-vault-create-pressed-name-empty',
  'start-new-vault-create-pressed-passphrase-empty',
  'start-new-vault-sync-signed-out',
  'start-new-vault-sync-sign-in-failed',
  'start-new-vault-sync-signed-in',
  'start-new-vault-sync-switched-off',
  'start-new-vault-sync-end-to-end',
  'start-new-vault-sync-account-closed',
  'start-new-vault-sync-plan-ended',
  'start-unlock-from-recent-vaults',
  'start-unlock-browser-vault',
  'start-unlock-found-by-open-vault',
  'start-unlock-after-lock-now',
  'start-unlock-remembered-key-wrong',
  'start-unlock-unlocking',
  'start-unlock-wrong-passphrase',
  'start-unlock-failed',
  'start-unlock-finishing-change',
  'start-unlock-passphrase-shown',
  'start-unlock-pressed-without-passphrase',
  'encryption-vault-standard',
  'encryption-vault-end-to-end',
  'encryption-vault-end-to-end-remembered',
  'encryption-change-to-end-to-end',
  'encryption-change-to-standard',
  'encryption-change-passphrase',
  'encryption-change-checking-passphrase',
  'encryption-change-wrong-passphrase',
  'encryption-change-refused',
  'encryption-change-counting-files',
  'encryption-change-encrypting',
  'encryption-change-decrypting',
  'encryption-change-done-end-to-end',
  'encryption-change-done-standard',
  'encryption-change-passphrase-changed',
  'encryption-change-stopped',
  'export-one-note',
  'export-no-notes',
  'export-every-note',
  'export-several-notes',
  'export-search',
  'export-search-no-match',
  'export-empty-vault',
  'export-pdf',
  'export-html',
  'export-template',
  'export-paper-settings',
  'export-custom-paper',
  'export-html-settings',
  'export-template-settings',
  'export-exporting-one',
  'export-exporting-several',
  'export-fonts-question',
  'export-downloaded',
  'export-saved',
  'export-saved-with-notices',
  'export-cancelled',
  'export-failed',
  'device-log-lines',
  'device-log-reading',
  'device-log-empty',
  'device-log-unreadable',
  'vault-sync-synced',
  'vault-sync-syncing-soon',
  'vault-sync-waiting-for-sync-now',
  'vault-sync-storage-full',
  'vault-sync-paused-here',
  'vault-sync-to-review',
  'vault-sync-subscription-ended',
  'vault-sync-account-closed',
  'vault-sync-locked',
  'vault-sync-offline',
  'vault-sync-syncing',
  'vault-sync-signed-out',
  'vault-sync-file-list-full',
  'vault-sync-paused-for-maintenance',
  'vault-sync-files-missing',
  'vault-sync-turn-on',
  'vault-sync-conflicts',
  'vault-sync-conflict-note',
  'vault-sync-version-history',
  'vault-sync-change-encryption',
  'vault-sync-turn-on-end-to-end',
  'vault-sync-turn-on-passphrase',
  'vault-sync-turn-on-running',
  'vault-sync-turn-on-failed',
  'vault-sync-turn-on-confirm',
  'vault-sync-turn-on-end-to-end-on-disk',
  'vault-sync-end-to-end-sync-page',
  'vault-sync-page-sync-now-running',
  'vault-sync-page-sync-now-failed',
  'vault-sync-page-sync-mode-changing',
  'vault-sync-page-sync-mode-failed',
  'vault-sync-page-vaults-reading',
  'vault-sync-page-vaults-failed',
  'vault-sync-page-vault-removing',
  'vault-sync-page-vault-remove-confirm',
  'vault-sync-page-vault-remove-sign-in-waiting',
  'vault-sync-page-vault-remove-sign-in-tab-blocked',
  'vault-sync-page-vault-remove-failed',
  'vault-sync-page-free-up-space-deleting',
  'vault-sync-account-closed-sign-out-running',
  'vault-sync-account-closed-sign-out-failed',
  'vault-sync-conflict-note-reading',
  'vault-sync-conflict-note-keeping',
  'vault-sync-conflict-note-keep-failed',
  'vault-sync-change-encryption-refused-on-disk',
  'sample-vault-sync-page',
  'vault-sync-turn-on-uploading',
  'vault-sync-turn-on-up-to-date',
  'vault-sync-change-passphrase',
  'vault-sync-change-passphrase-wrong',
  'vault-sync-change-passphrase-confirm',
  'vault-sync-change-passphrase-done',
  'vault-sync-change-encryption-passphrase',
  'vault-sync-change-encryption-confirm',
  'vault-sync-change-encryption-running',
  'vault-sync-change-encryption-done',
  'vault-sync-change-encryption-failed',
  'vault-sync-files-missing-confirm',
  'vault-sync-files-missing-running',
  'vault-sync-files-missing-failed',
  'phone-files-place',
  'phone-files-empty-vault',
  'phone-note-no-note-open',
  'phone-note-changes-waiting',
  'phone-assistant-place',
  'phone-assistant-sessions',
  'phone-assistant-usage',
  'phone-close-question',
  'phone-settings-place',
  'phone-settings-place-end-to-end',
  'phone-settings-page-settings',
  'phone-settings-page-accessibility',
  'phone-settings-page-ai-provider',
  'phone-more-menu',
  'phone-more-menu-note-locked',
  'phone-export-sheet',
  'phone-move-to-trash',
  'phone-rename-from-more',
  'note-md-code',
  'note-md-view',
  'note-loading',
  'note-load-failed',
  'note-unsaved',
  'note-saving',
  'note-save-failed',
  'note-locked',
  'note-md-code-locked',
  'note-locked-by-folder',
  'no-note-open',
  'many-notes-open',
  'note-tabs-stacked',
  'note-save-clash-changed-elsewhere',
  'note-save-clash-deleted-elsewhere',
  'note-save-clash-several',
  'note-save-clash-put-away',
  'note-check-put-away',
  'note-check-emptied',
  'note-check-damaged',
  'note-check-bringing-back',
  'note-check-restored',
  'note-check-choice-running',
  'note-check-choice-failed',
  'note-check-several-notes',
  'note-check-recovery-copy-found',
  'note-check-newer-changes',
  'file-list-reading',
  'file-list-failed',
  'vault-empty',
  'file-list-search-by-name',
  'file-list-search-no-match',
  'file-list-search-in-note-text',
  'file-list-backlinks',
  'file-list-no-backlinks',
  'file-list-this-note-folded',
  'window-media',
  'window-diagram-add',
  'window-diagram-edit',
  'window-table-cell-menu',
  'assistant-not-set-up',
  'assistant-ready',
  'assistant-answered',
  'assistant-writing',
  'assistant-changes-waiting',
  'assistant-provider-error',
  'assistant-chat-no-note-open',
  'assistant-chat-half-set-up',
  'assistant-chat-mode-write',
  'assistant-chat-write-bypass',
  'assistant-chat-sees-whole-vault',
  'assistant-chat-sees-open-notes',
  'assistant-chat-typed',
  'assistant-chat-steer-or-queue',
  'assistant-chat-queued',
  'assistant-chat-files-waiting',
  'assistant-chat-selection',
  'assistant-chat-model-menu',
  'assistant-chat-no-model-on',
  'assistant-chat-imagine-tab-plan-building',
  'assistant-chat-imagine-tab-plan-waiting',
  'assistant-chat-waiting-for-reply',
  'assistant-chat-message-kinds',
  'assistant-chat-look-ups-failed',
  'assistant-chat-not-a-plan',
  'assistant-chat-stopped-after-many-steps',
  'assistant-chat-stopped',
  'assistant-chat-error-retry',
  'assistant-chat-error-not-found',
  'assistant-chat-error-cannot-reach',
  'assistant-chat-question',
  'assistant-chat-questions-several',
  'assistant-chat-question-in-plan',
  'assistant-chat-question-answered',
  'assistant-chat-questions-answered',
  'assistant-chat-questions-skipped',
  'assistant-chat-delete-proposal',
  'assistant-chat-proposals-decided',
  'assistant-chat-proposal-shown-whole',
  'assistant-chat-ring-roomy',
  'assistant-chat-ring-filling',
  'assistant-chat-ring-nearly-full',
  'assistant-chat-ring-card-open',
  'assistant-chat-ring-window-unknown',
  'assistant-chat-focus-answer',
  'assistant-chat-focus-waiting',
  'assistant-chat-sessions-empty',
  'assistant-chat-sessions-listed',
  'assistant-chat-sessions-reply-running',
  'assistant-chat-usage-empty',
  'assistant-chat-usage-figures',
  'assistant-chat-context-labels',
  'assistant-chat-chat-picture-making',
  'assistant-chat-chat-picture-failed',
  'assistant-chat-chat-picture-made',
  'assistant-chat-chat-picture-older',
  'assistant-chat-answer-web-picture',
  'assistant-chat-model-chip-contributor',
  'assistant-chat-sessions-reading',
  'assistant-chat-usage-reading',
  'assistant-inline-edit-composing',
  'assistant-inline-edit-running',
  'assistant-inline-edit-review',
  'assistant-inline-edit-failed',
  'assistant-plan-empty',
  'assistant-plan-in-progress',
  'assistant-plan-draft',
  'assistant-plan-draft-details',
  'assistant-plan-every-step-ticked',
  'assistant-plan-saved',
  'assistant-plan-step-running',
  'assistant-plan-step-needs-review',
  'assistant-plan-step-failed',
  'assistant-plan-stopped',
  'assistant-plan-done',
  'assistant-plan-full-height',
  'assistant-plan-step-running-scrolled',
  'assistant-plan-focus-answer',
  'assistant-imagine-draw-empty',
  'assistant-imagine-draw-no-picture-provider',
  'assistant-imagine-draw-prompt-typed',
  'assistant-imagine-draw-making',
  'assistant-imagine-draw-made',
  'assistant-imagine-draw-failed',
  'assistant-imagine-draw-stopped',
  'assistant-imagine-brought-in',
  'assistant-imagine-gallery-empty',
  'assistant-imagine-gallery',
  'assistant-imagine-ask-empty',
  'assistant-imagine-ask-not-set-up',
  'assistant-imagine-ask-answering',
  'assistant-imagine-ask-answer',
  'assistant-imagine-ask-stopped',
  'assistant-imagine-put-in-note',
  'assistant-imagine-lightbox',
  'assistant-provider-add',
  'assistant-provider-add-list',
  'assistant-provider-add-every-saved',
  'assistant-provider-testing',
  'assistant-provider-test-passed',
  'assistant-provider-test-failed',
  'assistant-provider-test-waiting',
  'assistant-provider-models-loaded',
  'assistant-provider-advanced',
  'assistant-provider-saved-gear',
  'assistant-provider-remove-question',
  'assistant-subscription-status-checking',
  'assistant-subscription-status-ready',
  'assistant-subscription-status-not-found',
  'assistant-subscription-status-not-found-at-chosen-location',
  'assistant-subscription-status-not-signed-in',
  'assistant-subscription-status-version-not-supported',
  'assistant-subscription-status-did-not-start',
  'assistant-subscription-status-plan-limit-reached',
  'assistant-subscription-status-own-tools-off-failed',
  'assistant-subscription-status-could-not-check',
  'assistant-subscription-checks-from-failed-answer',
  'assistant-subscription-advanced',
  'assistant-subscription-advanced-chosen-places',
  'assistant-subscription-remove-question',
  'assistant-subscription-add-checking',
  'assistant-subscription-add-not-ready',
  'assistant-subscription-add-ready',
  'assistant-subscription-saved-rows-ready',
  'assistant-subscription-saved-rows-problems',
  'assistant-subscription-saved-rows-not-checked',
  'assistant-subscription-first-use',
  'assistant-subscription-first-use-muse-code',
  'assistant-subscription-plan-line',
  'assistant-subscription-plan-line-limit-reached',
  'assistant-subscription-answering',
  'assistant-subscription-answer-failed',
  'assistant-subscription-answer-plan-limit',
  'assistant-subscription-ring-card',
  'assistant-subscription-model-menu',
  'assistant-subscription-usage-plan',
  'assistant-subscription-inline-edit',
  'toast-info',
  'toast-error',
  'toast-error-try-again',
  'toast-copy-blocked',
  'notice-note-create-failed',
  'notice-note-open-failed',
  'notice-note-link-missing',
  'notice-note-copy-failed',
  'notice-note-paste-failed',
  'notice-note-move-failed',
  'notice-note-trash-failed',
  'notice-note-restore-failed',
  'notice-note-close-failed',
  'notice-note-tab-closed-elsewhere',
  'notice-notes-load-failed',
  'notice-folder-create-failed',
  'notice-files-imported',
  'notice-files-imported-some-skipped',
  'notice-no-files-to-import',
  'notice-import-failed',
  'notice-template-imported',
  'notice-three-at-once',
  'notice-show-in-folder-failed',
  'notice-copy-added-to-vault',
  'notice-no-folder-picked',
  'notice-folder-window-failed',
  'notice-vault-open-failed',
  'notice-sync-vault-downloaded',
  'notice-sync-turn-on-failed',
  'notice-sync-both-versions-kept',
  'notice-sync-edit-kept-over-delete',
  'notice-sync-moved-to-trash-elsewhere',
  'notice-sync-file-too-large',
  'notice-sync-vault-removed',
  'notice-sync-vault-remove-failed',
  'notice-sync-vault-unlocked',
  'focus-mode',
  'close-vault-question',
  'close-question-changed-elsewhere',
  'close-question-moved-elsewhere',
  'close-question-not-saved',
  'close-question-not-saved-no-recovery-copy',
  'close-question-still-saving',
  'close-question-several-notes',
  'close-question-before-locking',
  'close-question-before-closing-papeliz',
  'close-question-before-encryption-change',
  'update-new-version-web-reload',
  'update-new-version-app-download',
  'settings-page-account',
  'settings-page-sync',
  'settings-page-settings',
  'settings-page-accessibility',
  'settings-page-ai-provider',
  'settings-page-logs',
  'settings-text-settings-changed',
  'settings-all-notes-locked',
  'settings-key-bindings-changed',
  'settings-key-bindings-recording',
  'settings-key-bindings-refused',
  'settings-vault-rename-failed',
  'settings-browser-vault-vault-tab',
  'settings-browser-vault-name-taken',
  'settings-browser-vault-reminder-backup-due',
  'settings-browser-vault-reminder-off',
  'settings-browser-vault-backed-up-today',
  'settings-browser-vault-backing-up',
  'settings-browser-vault-storage-kept',
  'settings-browser-vault-storage-nearly-full',
  'settings-browser-vault-reminder-toast',
  'settings-browser-vault-storage-full-save',
  'sample-vault-open',
  'sample-vault-close-question',
  'sample-vault-settings',
  'sample-vault-switch-question',
  'single-file-open',
  'single-file-chip-menu',
  'single-file-close-question',
  'single-file-add-to-vault',
  'single-file-add-to-vault-no-vault',
  'text-file-json',
  'text-file-json-broken',
  'text-file-plain',
  'text-file-opening',
  'text-file-open-failed',
  'note-open-failed-gone',
  'tabs-same-title',
  'switcher-menu',
  'switcher-menu-reading',
  'switcher-menu-badges',
  'switcher-show-in-explorer',
  'opening-screen-starting',
  'opening-screen-vault',
  'file-list-import-running',
  'vault-templates-gallery',
  'vault-templates-import-into-vault',
  'vault-templates-import-failed',
  'vault-templates-importing',
  'vault-templates-imported',
  'window-media-pictures',
  'window-media-adding',
  'settings-logs-reading',
  'settings-logs-empty',
  'bell-nothing-today',
  'phone-more-menu-folder-locked',
  'start-folder-access-unsupported-browser-vaults',
  'start-recent-vaults-folders-only',
  'start-recent-vaults-browser-only',
  'start-hidden-vaults-delete-off',
  'start-folder-question-app-folder',
  'start-folder-question-different-folder',
  'start-sync-landing-handing-over',
  'start-sync-landing-signed-in',
  'start-sync-landing-sign-in-not-finished',
  'start-sync-landing-continues-in-papeliz',
  'start-sync-landing-not-acknowledged',
  'start-sync-landing-not-usable',
] as const

export type PapelizWorkspaceEyePreviewerState = (typeof papelizWorkspaceEyePreviewerStates)[number]

type PapelizStartScreenEyePreviewerState = Extract<PapelizWorkspaceEyePreviewerState, `start-${string}`>
type PapelizVaultEyePreviewerState = Exclude<PapelizWorkspaceEyePreviewerState, PapelizStartScreenEyePreviewerState>

function isStartScreenEyePreviewerState(workspaceEyePreviewerState: PapelizWorkspaceEyePreviewerState): workspaceEyePreviewerState is PapelizStartScreenEyePreviewerState {
  return workspaceEyePreviewerState.startsWith('start-')
}

interface PapelizWorkspaceEyePreviewerHeld {
  // The state held now; null is Live.
  heldWorkspaceEyePreviewerState: PapelizWorkspaceEyePreviewerState | null
  // True while a pick is still setting its state up (a vault opening, a part loading, a press the state makes itself).
  isWorkspaceEyePreviewerStateSettingUp: boolean
}

export const usePapelizWorkspaceEyePreviewerStore = create<PapelizWorkspaceEyePreviewerHeld>()(() => ({
  heldWorkspaceEyePreviewerState: null,
  isWorkspaceEyePreviewerStateSettingUp: false,
}))

const papelizEyePreviewerVaultDisplayName = 'Preview vault'
const papelizEyePreviewerSingleFileName = 'Tomato soup.md'
const papelizEyePreviewerActiveNoteRelativePath = 'Projects/Garden plan.md'
const papelizEyePreviewerFirstTabRelativePaths = ['Start here.md', 'Inbox.md']
// A stray request from a preview (an inline edit, say) goes to this computer's port 1 and fails at
// once, so it never reaches a provider.
const papelizEyePreviewerProviderBaseUrl = 'http://127.0.0.1:1/papeliz-eye-previewer'
const papelizEyePreviewerProviderApiKey = 'papeliz-eye-previewer-made-up-key'

// The made-up vault shows as a folder on disk, as most vaults are, while its notes stay in memory.
class PapelizWorkspaceEyePreviewerVaultAdapter implements PapelizVaultAdapter {
  readonly papelizVaultKind: 'folder-on-disk' | 'browser-vault-in-opfs' | 'sample-vault-in-memory' = 'folder-on-disk'
  protected readonly inMemoryVaultAdapter: PapelizInMemoryVaultAdapter

  constructor(previewVaultNotes: readonly PapelizInMemoryVaultNote[]) {
    this.inMemoryVaultAdapter = new PapelizInMemoryVaultAdapter(previewVaultNotes)
  }

  listVaultTreeEntries(vaultTreeListingOptions?: PapelizVaultTreeListingOptions) {
    return this.inMemoryVaultAdapter.listVaultTreeEntries(vaultTreeListingOptions)
  }
  readVaultNoteText(vaultNoteRelativePath: string) {
    return this.inMemoryVaultAdapter.readVaultNoteText(vaultNoteRelativePath)
  }
  writeVaultNoteText(vaultNoteRelativePath: string, vaultNoteText: string) {
    return this.inMemoryVaultAdapter.writeVaultNoteText(vaultNoteRelativePath, vaultNoteText)
  }
  createVaultNote(vaultNoteRelativePath: string, vaultNoteText: string) {
    return this.inMemoryVaultAdapter.createVaultNote(vaultNoteRelativePath, vaultNoteText)
  }
  createVaultFolder(vaultFolderRelativePath: string) {
    return this.inMemoryVaultAdapter.createVaultFolder(vaultFolderRelativePath)
  }
  createVaultAttachmentFile(vaultAttachmentFileRelativePath: string, vaultAttachmentFileBlob: Blob) {
    return this.inMemoryVaultAdapter.createVaultAttachmentFile(vaultAttachmentFileRelativePath, vaultAttachmentFileBlob)
  }
  importVaultFilesIntoNewFolder(suggestedVaultFolderName: string, vaultImportFiles: readonly PapelizVaultImportFile[], vaultImportOptions?: PapelizVaultImportOptions) {
    return this.inMemoryVaultAdapter.importVaultFilesIntoNewFolder(suggestedVaultFolderName, vaultImportFiles, vaultImportOptions)
  }
  listVaultAttachmentFileRelativePaths() {
    return this.inMemoryVaultAdapter.listVaultAttachmentFileRelativePaths()
  }
  readVaultAttachmentFileBlob(vaultAttachmentFileRelativePath: string) {
    return this.inMemoryVaultAdapter.readVaultAttachmentFileBlob(vaultAttachmentFileRelativePath)
  }
  renameVaultEntry(fromVaultEntryRelativePath: string, toVaultEntryRelativePath: string) {
    return this.inMemoryVaultAdapter.renameVaultEntry(fromVaultEntryRelativePath, toVaultEntryRelativePath)
  }
  copyVaultEntry(fromVaultEntryRelativePath: string, toVaultEntryRelativePath: string) {
    return this.inMemoryVaultAdapter.copyVaultEntry(fromVaultEntryRelativePath, toVaultEntryRelativePath)
  }
  moveVaultEntryToTrash(vaultEntryRelativePath: string) {
    return this.inMemoryVaultAdapter.moveVaultEntryToTrash(vaultEntryRelativePath)
  }
  restoreVaultEntryFromTrash(vaultTrashEntryRelativePath: string, toVaultEntryRelativePath: string) {
    return this.inMemoryVaultAdapter.restoreVaultEntryFromTrash(vaultTrashEntryRelativePath, toVaultEntryRelativePath)
  }
  readPapelizVaultSettingsFile(papelizVaultSettingsFileName: string) {
    return this.inMemoryVaultAdapter.readPapelizVaultSettingsFile(papelizVaultSettingsFileName)
  }
  writePapelizVaultSettingsFile(papelizVaultSettingsFileName: string, papelizVaultSettingsFileText: string) {
    return this.inMemoryVaultAdapter.writePapelizVaultSettingsFile(papelizVaultSettingsFileName, papelizVaultSettingsFileText)
  }
}

// The made-up vault kept in a browser, as a browser vault is: Settings shows its Reminder tab and the status bar its
// backups, both read from the stand-in (papeliz-eye-previewer-browser-vault.ts). Its notes stay in memory.
class PapelizWorkspaceEyePreviewerBrowserVaultAdapter extends PapelizWorkspaceEyePreviewerVaultAdapter {
  override readonly papelizVaultKind = 'browser-vault-in-opfs'
}

// The made-up vault whose saved chats are still being read: a read in `.csessions/` waits until the look is let go, then
// answers, so Sessions and Usage stay on their reading lines and the search index carries on afterwards.
class PapelizWorkspaceEyePreviewerHeldChatSessionsVaultAdapter extends PapelizWorkspaceEyePreviewerVaultAdapter {
  private readonly heldChatSessionReadAnswers: Array<() => void> = []

  override readVaultNoteText(vaultNoteRelativePath: string) {
    if (!vaultNoteRelativePath.startsWith('.csessions/')) return super.readVaultNoteText(vaultNoteRelativePath)
    return new Promise<void>((answerHeldChatSessionRead) => {
      this.heldChatSessionReadAnswers.push(answerHeldChatSessionRead)
    }).then(() => super.readVaultNoteText(vaultNoteRelativePath))
  }

  answerHeldChatSessionReads(): void {
    for (const answerHeldChatSessionRead of this.heldChatSessionReadAnswers.splice(0)) answerHeldChatSessionRead()
  }
}

// The made-up vault as the sample vault, kept in this tab only: its Temporary pill, its close question and its fixed
// name.
class PapelizWorkspaceEyePreviewerSampleVaultAdapter extends PapelizWorkspaceEyePreviewerVaultAdapter {
  override readonly papelizVaultKind = 'sample-vault-in-memory'
}

// A made-up Markdown file opened on its own, read only, as Open File opens one. Its text is in memory.
function createPreviewSingleFileAdapter(): PapelizSingleFileReadOnlyVaultAdapter {
  return new PapelizSingleFileReadOnlyVaultAdapter({
    singleFileName: papelizEyePreviewerSingleFileName,
    singleFileWholePath: isPapelizDesktopApp ? `C:\\Users\\Preview\\Documents\\${papelizEyePreviewerSingleFileName}` : null,
    readSingleFileText: async () => '# Tomato soup\n\nRoast the tomatoes with garlic, then blend them with a little stock.\n',
  })
}

// Text files beside the notes, for the states about them: settings as JSON, the same with a mistake, and plain text.
const papelizEyePreviewerTextFiles: readonly PapelizInMemoryVaultNote[] = [
  { vaultNoteRelativePath: 'settings.json', vaultNoteText: '{\n  "theme": "garden",\n  "beds": ["north", "middle", "south"],\n  "waterTwiceAWeek": true\n}\n' },
  { vaultNoteRelativePath: 'Projects/beds.json', vaultNoteText: '{\n  "north": "Peas",\n  "middle": "Tomatoes"\n  "south": "Beans"\n}\n' },
  { vaultNoteRelativePath: 'shopping.txt', vaultNoteText: 'Seeds\nCompost\nTwine\n' },
]

// The made-up vault as a Standard vault that could be encrypted, as a folder on disk can: Settings › Vault shows its
// Encryption. Its files are read from memory; every write a change of kind would make is refused, so nothing is rewritten
// (the change windows say it's a preview before any write is asked for).
class PapelizWorkspaceEyePreviewerStandardVaultAdapter extends PapelizWorkspaceEyePreviewerVaultAdapter implements PapelizVaultStoredFileAccess {
  async listStoredVaultFileStats(): Promise<PapelizVaultSyncableFileStat[]> {
    const vaultTreeEntries = await this.inMemoryVaultAdapter.listVaultTreeEntries()
    const vaultFileRelativePaths = [
      ...vaultTreeEntries.filter((vaultTreeEntry) => vaultTreeEntry.vaultEntryKind !== 'folder').map((vaultTreeEntry) => vaultTreeEntry.vaultEntryRelativePath),
      ...(await this.inMemoryVaultAdapter.listVaultAttachmentFileRelativePaths()),
    ]
    return Promise.all(
      vaultFileRelativePaths.map(async (vaultFileRelativePath) => ({
        vaultFileRelativePath,
        vaultFileByteLength: (await this.readVaultFileBytes(vaultFileRelativePath)).byteLength,
        vaultFileModifiedAt: 0,
      })),
    )
  }
  async readVaultFileBytes(vaultFileRelativePath: string): Promise<Uint8Array> {
    const attachmentFileRelativePaths = await this.inMemoryVaultAdapter.listVaultAttachmentFileRelativePaths()
    if (attachmentFileRelativePaths.includes(vaultFileRelativePath)) {
      return new Uint8Array(await (await this.inMemoryVaultAdapter.readVaultAttachmentFileBlob(vaultFileRelativePath)).arrayBuffer())
    }
    return new TextEncoder().encode(await this.inMemoryVaultAdapter.readVaultNoteText(vaultFileRelativePath))
  }
  writeStoredVaultFileBytes(): Promise<void> {
    return Promise.reject(new PapelizVaultOperationError('Plain Write Refused'))
  }
  removeStoredVaultEntry(): Promise<void> {
    return Promise.reject(new PapelizVaultOperationError('Plain Write Refused'))
  }
  makeStoredVaultFolder(): Promise<void> {
    return Promise.reject(new PapelizVaultOperationError('Plain Write Refused'))
  }
}

export function isPapelizWorkspaceEyePreviewerVault(papelizOpenVault: PapelizOpenVault | null): boolean {
  return papelizOpenVault !== null && isPapelizEyePreviewerVaultId(papelizOpenVault.papelizVaultId)
}

// Every Assistant action that starts an answer, a plan step or a build, set aside while a preview is held, so no press in
// a held state reaches the answer runner (Retry, say, would send the person's own last message again).
const papelizEyePreviewerHeldAssistantRunActionNames = [
  'sendAssistantMessage',
  'retryAssistantAnswer',
  'steerAssistant',
  'sendQueuedAssistantMessageNow',
  'answerAssistantQuestion',
  'skipAssistantQuestionsForPlan',
  'changeAssistantPlanAssumptions',
  'buildAssistantPlan',
  'retryAssistantPlanStep',
  'skipAssistantPlanStep',
  'continueAssistantPlanFromNote',
] as const satisfies ReadonlyArray<keyof ReturnType<typeof usePapelizAssistantConversationStore.getState>>

type PapelizEyePreviewerHeldAssistantRunActions = Pick<
  ReturnType<typeof usePapelizAssistantConversationStore.getState>,
  (typeof papelizEyePreviewerHeldAssistantRunActionNames)[number]
>

// The provider a preview answers as when the person's own is one of their AI programs (Codex, Muse Code), which a
// held state must never start: a provider reached by its address, here the made-up one that answers nothing.
const papelizEyePreviewerFallbackProviderId = 'meta-model-api'

// What the previews change outside the made-up vault, as it was before the first one, for Live.
interface PapelizWorkspaceEyePreviewerOutsideState {
  activeAssistantProviderId: string
  providerSettingsByProviderId: ReturnType<typeof usePapelizAssistantProviderSettingsStore.getState>['providerSettingsByProviderId']
  saveAssistantProviderSettings: ReturnType<typeof usePapelizAssistantProviderSettingsStore.getState>['saveAssistantProviderSettings']
  forgetAssistantProviderSettings: ReturnType<typeof usePapelizAssistantProviderSettingsStore.getState>['forgetAssistantProviderSettings']
  assistantRunActions: PapelizEyePreviewerHeldAssistantRunActions
  stopAssistant: ReturnType<typeof usePapelizAssistantConversationStore.getState>['stopAssistant']
  sendImaginePrompt: ReturnType<typeof usePapelizImagineStore.getState>['sendImaginePrompt']
  sendImagineAskQuestion: ReturnType<typeof usePapelizImagineAskStore.getState>['sendImagineAskQuestion']
  runInlineEdit: ReturnType<typeof usePapelizInlineEditStore.getState>['runInlineEdit']
}

let heldOutsideState: PapelizWorkspaceEyePreviewerOutsideState | null = null
let nextEyePreviewerVaultNumber = 1
let isSwitchingEyePreviewerState = false
let stopWatchingEyePreviewerVault: (() => void) | null = null

function showPreviewOnlyNotice(previewOnlyMessage: string): void {
  const previewOnlyIssueLog = startPapelizWorkspaceIssueLog('templates')
  previewOnlyIssueLog.addIssueStep('Asked for a change in a preview')
  previewOnlyIssueLog.addIssueStep('Changes are off in a preview', 'warn')
  usePapelizWorkspaceStore.getState().showWorkspaceIssueNotice(describePapelizPreviewOnlyNotice(previewOnlyMessage), previewOnlyIssueLog)
}

// Fields the previews set in stores outside the made-up vault (the update notices, say), each as it was before the
// first preview set it, for Live and for the next state.
const heldOutsideStoreFieldsByStore = new Map<StoreApi<object>, Record<string, unknown>>()

function setOutsideStoreStateForPreview<OutsideStoreState extends object>(outsideStore: StoreApi<OutsideStoreState>, previewStoreState: Partial<OutsideStoreState>): void {
  const outsideStoreKey = outsideStore as unknown as StoreApi<object>
  const heldOutsideStoreFields = heldOutsideStoreFieldsByStore.get(outsideStoreKey) ?? {}
  const outsideStoreStateNow = outsideStore.getState() as Record<string, unknown>
  for (const previewFieldName of Object.keys(previewStoreState)) {
    if (!(previewFieldName in heldOutsideStoreFields)) heldOutsideStoreFields[previewFieldName] = outsideStoreStateNow[previewFieldName]
  }
  heldOutsideStoreFieldsByStore.set(outsideStoreKey, heldOutsideStoreFields)
  outsideStore.setState(previewStoreState)
}

// Windows a state opened in their own root, outside the app's tree, closed on Live and before the next state.
let previewWindowClosers: Array<() => void> = []

function closePreviewWindows(): void {
  for (const closePreviewWindow of previewWindowClosers) closePreviewWindow()
  previewWindowClosers = []
}

function putBackOutsideStores(): void {
  for (const [outsideStore, heldOutsideStoreFields] of heldOutsideStoreFieldsByStore) outsideStore.setState(heldOutsideStoreFields)
  heldOutsideStoreFieldsByStore.clear()
}

// Keeps the previews to themselves: the provider settings and the assistant's send, stop and save
// work only in memory while a preview is held.
function setAsideOutsideStateOnce(): void {
  if (heldOutsideState !== null) return
  const providerSettingsState = usePapelizAssistantProviderSettingsStore.getState()
  const conversationState = usePapelizAssistantConversationStore.getState()
  heldOutsideState = {
    activeAssistantProviderId: providerSettingsState.activeAssistantProviderId,
    providerSettingsByProviderId: providerSettingsState.providerSettingsByProviderId,
    saveAssistantProviderSettings: providerSettingsState.saveAssistantProviderSettings,
    forgetAssistantProviderSettings: providerSettingsState.forgetAssistantProviderSettings,
    assistantRunActions: Object.fromEntries(
      papelizEyePreviewerHeldAssistantRunActionNames.map((assistantRunActionName) => [assistantRunActionName, conversationState[assistantRunActionName]]),
    ) as PapelizEyePreviewerHeldAssistantRunActions,
    stopAssistant: conversationState.stopAssistant,
    sendImaginePrompt: usePapelizImagineStore.getState().sendImaginePrompt,
    sendImagineAskQuestion: usePapelizImagineAskStore.getState().sendImagineAskQuestion,
    runInlineEdit: usePapelizInlineEditStore.getState().runInlineEdit,
  }
  usePapelizInlineEditStore.setState({ runInlineEdit: async () => showPreviewOnlyNotice('Nothing sent: this is only a preview.') })
  // Imagine's Draw and Ask send nothing either.
  usePapelizImagineStore.setState({ sendImaginePrompt: async () => showPreviewOnlyNotice('Nothing sent: this is only a preview.') })
  usePapelizImagineAskStore.setState({ sendImagineAskQuestion: async () => showPreviewOnlyNotice('Nothing sent: this is only a preview.') })
  usePapelizAssistantProviderSettingsStore.setState({
    saveAssistantProviderSettings: async () => showPreviewOnlyNotice('Settings not saved: this is only a preview.'),
    forgetAssistantProviderSettings: async () => showPreviewOnlyNotice('Settings not changed: this is only a preview.'),
  })
  const showNothingSentNotice = async () => showPreviewOnlyNotice('Nothing sent: this is only a preview.')
  usePapelizAssistantConversationStore.setState({
    ...(Object.fromEntries(
      papelizEyePreviewerHeldAssistantRunActionNames.map((assistantRunActionName) => [assistantRunActionName, showNothingSentNotice]),
    ) as unknown as PapelizEyePreviewerHeldAssistantRunActions),
    // Stop ends the made-up answer where it is.
    stopAssistant: () =>
      usePapelizAssistantConversationStore.setState((conversationState) => ({
        isAssistantRunning: false,
        chatEntries: conversationState.chatEntries.map((chatEntry) =>
          chatEntry.chatEntryKind === 'assistant-message' ? { ...chatEntry, isChatEntryStreaming: false } : chatEntry,
        ),
      })),
  })
  // Leaving the made-up vault any other way (Start page, Close vault) is Live too.
  stopWatchingEyePreviewerVault = usePapelizWorkspaceStore.subscribe((workspaceState, previousWorkspaceState) => {
    if (isSwitchingEyePreviewerState || workspaceState.openVault === previousWorkspaceState.openVault) return
    if (!isPapelizWorkspaceEyePreviewerVault(workspaceState.openVault)) putBackOutsideState()
  })
}

function clearAssistantConversation(chatVaultId: string | null): void {
  usePapelizAssistantConversationStore.setState({
    chatVaultId,
    chatEntries: [],
    providerChatMessages: [],
    assistantProposalsById: {},
    isAssistantRunning: false,
    pendingSelectionContext: null,
    chatSessionVaultNoteRelativePath: null,
    composerDraftText: '',
  })
}

function putBackOutsideState(): void {
  putBackOutsideStores()
  closePreviewWindows()
  requestPapelizSettingsGearPage(null)
  stopWatchingEyePreviewerVault?.()
  stopWatchingEyePreviewerVault = null
  if (heldOutsideState !== null) {
    usePapelizAssistantProviderSettingsStore.setState({
      activeAssistantProviderId: heldOutsideState.activeAssistantProviderId,
      providerSettingsByProviderId: heldOutsideState.providerSettingsByProviderId,
      saveAssistantProviderSettings: heldOutsideState.saveAssistantProviderSettings,
      forgetAssistantProviderSettings: heldOutsideState.forgetAssistantProviderSettings,
    })
    usePapelizAssistantConversationStore.setState({
      ...heldOutsideState.assistantRunActions,
      stopAssistant: heldOutsideState.stopAssistant,
    })
    usePapelizImagineStore.setState({ sendImaginePrompt: heldOutsideState.sendImaginePrompt })
    usePapelizImagineAskStore.setState({ sendImagineAskQuestion: heldOutsideState.sendImagineAskQuestion })
    usePapelizInlineEditStore.setState({ runInlineEdit: heldOutsideState.runInlineEdit })
    heldOutsideState = null
  }
  clearAssistantConversation(null)
  usePapelizAssistantPanelUiStore.setState({ assistantPanelTab: 'chat', isAssistantProviderSettingsPageRequested: false })
  usePapelizWorkspaceEyePreviewerStore.setState({ heldWorkspaceEyePreviewerState: null })
  usePapelizStartScreenEyePreviewStore.setState({ heldStartScreenEyePreview: null })
}

// Live: closes the made-up vault (back to the start page), shows the real start screen and puts
// everything back.
export async function returnPapelizWorkspaceEyePreviewerToLive(): Promise<void> {
  if (isPapelizWorkspaceEyePreviewerVault(usePapelizWorkspaceStore.getState().openVault)) {
    await usePapelizWorkspaceStore.getState().closeVaultInWorkspace()
  }
  putBackOutsideState()
}

function setPreviewProviderReady(isPreviewProviderReady: boolean): void {
  const activeAssistantProviderId = usePapelizAssistantProviderSettingsStore.getState().activeAssistantProviderId
  const providerPreset = findPapelizAssistantProviderPreset(activeAssistantProviderId)
  usePapelizAssistantProviderSettingsStore.setState({
    providerSettingsByProviderId: isPreviewProviderReady
      ? {
          [activeAssistantProviderId]: {
            papelizAssistantProviderId: activeAssistantProviderId,
            providerBaseUrl: papelizEyePreviewerProviderBaseUrl,
            providerModelName: providerPreset.suggestedProviderModelNames[0] ?? 'preview-model',
            providerApiKey: papelizEyePreviewerProviderApiKey,
          },
        }
      : {},
  })
}

function updateActivePreviewNote(updateLoadedVaultNote: (loadedVaultNote: PapelizLoadedVaultNote) => PapelizLoadedVaultNote): void {
  usePapelizWorkspaceStore.setState((workspaceState) => {
    const activeLoadedVaultNote = workspaceState.loadedVaultNotesByRelativePath[papelizEyePreviewerActiveNoteRelativePath]
    if (activeLoadedVaultNote === undefined) return workspaceState
    return {
      loadedVaultNotesByRelativePath: {
        ...workspaceState.loadedVaultNotesByRelativePath,
        [papelizEyePreviewerActiveNoteRelativePath]: updateLoadedVaultNote(activeLoadedVaultNote),
      },
    }
  })
}

async function waitForPreviewAnimationFrames(previewAnimationFrameCount: number): Promise<void> {
  for (let previewAnimationFrameNumber = 0; previewAnimationFrameNumber < previewAnimationFrameCount; previewAnimationFrameNumber++) {
    await new Promise<void>((resolvePreviewAnimationFrame) => requestAnimationFrame(() => resolvePreviewAnimationFrame()))
  }
}

let nextPreviewChatEntryNumber = 1
function createPreviewChatEntryId(): string {
  return `papeliz-eye-previewer-chat-entry-${nextPreviewChatEntryNumber++}`
}

const papelizEyePreviewerQuestionText = 'How often should I water the tomatoes?'

function previewQuestionAndLookups(): PapelizAssistantChatEntry[] {
  return [
    { chatEntryId: createPreviewChatEntryId(), chatEntryKind: 'user-message', chatEntryText: papelizEyePreviewerQuestionText, chatEntryContextLabel: 'Garden plan' },
    {
      chatEntryId: createPreviewChatEntryId(),
      chatEntryKind: 'tool-activity',
      toolActivityKind: 'searched',
      toolActivityLabel: 'Searched for “tomatoes”',
      toolActivityVaultNoteRelativePaths: [papelizEyePreviewerActiveNoteRelativePath],
    },
    {
      chatEntryId: createPreviewChatEntryId(),
      chatEntryKind: 'tool-activity',
      toolActivityKind: 'read',
      toolActivityLabel: 'Read',
      toolActivityVaultNoteRelativePaths: [papelizEyePreviewerActiveNoteRelativePath],
    },
  ]
}

const papelizEyePreviewerAnswerText =
  'Your **Garden plan** says tomatoes want deep watering **twice a week** rather than a little every day, early in the morning. They grow in the middle bed.'

function previewProposals(): PapelizAssistantProposal[] {
  const gardenPlanNote = papelizSampleVaultNotes.find((sampleVaultNote) => sampleVaultNote.vaultNoteRelativePath === papelizEyePreviewerActiveNoteRelativePath)
  const gardenPlanText = gardenPlanNote?.vaultNoteText ?? ''
  return [
    {
      assistantProposalId: 'papeliz-eye-previewer-proposal-edit',
      assistantProposalKind: 'edit-note',
      vaultNoteRelativePath: papelizEyePreviewerActiveNoteRelativePath,
      proposalReason: 'Add when to water to the plan.',
      vaultNoteTextEdits: [
        { findText: 'Water early in the morning.', replaceWithText: 'Water early in the morning, deeply, twice a week.' },
      ],
      newVaultNoteText: gardenPlanText.replace('Water early in the morning.', 'Water early in the morning, deeply, twice a week.'),
      originalVaultNoteText: gardenPlanText,
      trashedVaultEntryRelativePaths: [],
      proposalStatus: 'pending',
      proposalProblem: null,
    },
    {
      assistantProposalId: 'papeliz-eye-previewer-proposal-create',
      assistantProposalKind: 'create-note',
      vaultNoteRelativePath: 'Projects/Watering.md',
      proposalReason: 'Keep the watering times in one place.',
      vaultNoteTextEdits: [],
      newVaultNoteText: '# Watering\n\n- Tomatoes: deeply, twice a week\n- Beans and peas: when the top of the soil is dry\n\nFrom the [[Garden plan]].\n',
      originalVaultNoteText: '',
      trashedVaultEntryRelativePaths: [],
      proposalStatus: 'pending',
      proposalProblem: null,
    },
  ]
}

function applyAssistantPreviewState(previewVaultId: string, workspaceEyePreviewerState: PapelizVaultEyePreviewerState): void {
  usePapelizWorkspaceStore.getState().setAssistantPanelOpen(true)
  usePapelizAssistantPanelUiStore.setState({ assistantPanelTab: 'chat', isAssistantProviderSettingsPageRequested: false })
  setPreviewProviderReady(workspaceEyePreviewerState !== 'assistant-not-set-up')
  clearAssistantConversation(previewVaultId)
  if (workspaceEyePreviewerState === 'assistant-answered') {
    usePapelizAssistantConversationStore.setState({
      chatEntries: [
        ...previewQuestionAndLookups(),
        { chatEntryId: createPreviewChatEntryId(), chatEntryKind: 'assistant-message', chatEntryText: papelizEyePreviewerAnswerText, isChatEntryStreaming: false },
      ],
    })
  } else if (workspaceEyePreviewerState === 'assistant-writing') {
    usePapelizAssistantConversationStore.setState({
      isAssistantRunning: true,
      chatEntries: [
        ...previewQuestionAndLookups(),
        {
          chatEntryId: createPreviewChatEntryId(),
          chatEntryKind: 'assistant-message',
          chatEntryText: 'Your **Garden plan** says tomatoes want deep watering',
          isChatEntryStreaming: true,
        },
      ],
    })
  } else if (workspaceEyePreviewerState === 'assistant-changes-waiting') {
    const previewAssistantProposals = previewProposals()
    usePapelizAssistantConversationStore.setState({
      assistantProposalsById: Object.fromEntries(
        previewAssistantProposals.map((previewAssistantProposal) => [previewAssistantProposal.assistantProposalId, previewAssistantProposal]),
      ),
      chatEntries: [
        { chatEntryId: createPreviewChatEntryId(), chatEntryKind: 'user-message', chatEntryText: 'Write down when to water each bed.', chatEntryContextLabel: 'Garden plan' },
        {
          chatEntryId: createPreviewChatEntryId(),
          chatEntryKind: 'tool-activity',
          toolActivityKind: 'read',
          toolActivityLabel: 'Read',
          toolActivityVaultNoteRelativePaths: [papelizEyePreviewerActiveNoteRelativePath],
        },
        {
          chatEntryId: createPreviewChatEntryId(),
          chatEntryKind: 'assistant-message',
          chatEntryText: 'Here are two changes. Nothing changes until you accept them.',
          isChatEntryStreaming: false,
        },
        ...previewAssistantProposals.map(
          (previewAssistantProposal): PapelizAssistantChatEntry => ({
            chatEntryId: createPreviewChatEntryId(),
            chatEntryKind: 'proposal',
            assistantProposalId: previewAssistantProposal.assistantProposalId,
          }),
        ),
      ],
    })
  } else if (workspaceEyePreviewerState === 'assistant-provider-error') {
    usePapelizAssistantConversationStore.setState({
      chatEntries: [
        { chatEntryId: createPreviewChatEntryId(), chatEntryKind: 'user-message', chatEntryText: papelizEyePreviewerQuestionText, chatEntryContextLabel: 'Garden plan' },
        // The words the provider client uses for a refused key.
        { chatEntryId: createPreviewChatEntryId(), chatEntryKind: 'notice', chatEntryText: 'The provider refused the API key (401).', isChatEntryError: true },
      ],
    })
  }
}

// ---- The start screen's states ----

let nextStartScreenEyePreviewNumber = 1
const papelizEyePreviewerMinuteMilliseconds = 60_000

// A recent vault for a preview, a folder or a browser vault: a name only. Its made-up handle or
// folder is never used, since every action on it in a preview says so instead
// (papeliz-welcome-screen.tsx).
function createPreviewRecentVault(
  previewVaultDisplayName: string,
  previewRecentVaultKind: PapelizRecentVault['papelizRecentVaultKind'],
  openedMinutesAgo: number,
  hiddenMinutesAgo: number | null,
): PapelizRecentVault {
  const previewNow = Date.now()
  const previewVaultLastOpenedAt = previewNow - openedMinutesAgo * papelizEyePreviewerMinuteMilliseconds
  const previewVaultHiddenAt = hiddenMinutesAgo === null ? null : previewNow - hiddenMinutesAgo * papelizEyePreviewerMinuteMilliseconds
  const previewPapelizVaultId = `papeliz-eye-previewer-remembered-vault-${previewVaultDisplayName.toLowerCase().replaceAll(' ', '-')}`
  if (previewRecentVaultKind === 'browser-vault-in-opfs') {
    return {
      papelizRecentVaultKind: 'browser-vault-in-opfs',
      papelizVaultId: previewPapelizVaultId,
      papelizVaultDisplayName: previewVaultDisplayName,
      papelizBrowserVaultCreatedAt: previewVaultLastOpenedAt,
      papelizVaultLastOpenedAt: previewVaultLastOpenedAt,
      papelizVaultHiddenAt: previewVaultHiddenAt,
      papelizBrowserVaultLastBackupAt: null,
      papelizBrowserVaultFirstChangeSinceBackupAt: null,
      papelizBrowserVaultBackupReminderOn: true,
      papelizBrowserVaultBackupReminderIntervalMinutes: papelizBrowserVaultDefaultBackupReminderIntervalMinutes,
      papelizBrowserVaultBackupReminderShownAt: null,
    }
  }
  return {
    papelizRecentVaultKind: 'folder-on-disk',
    papelizVaultId: previewPapelizVaultId,
    papelizVaultDisplayName: previewVaultDisplayName,
    papelizVaultFolderHandle: { kind: 'directory', name: previewVaultDisplayName } as unknown as FileSystemDirectoryHandle,
    papelizVaultLastOpenedAt: previewVaultLastOpenedAt,
    papelizVaultHiddenAt: previewVaultHiddenAt,
  }
}

// Which made-up vaults are browser vaults; the rest are folders.
const papelizEyePreviewerBrowserVaultNames = new Set(['Reading notes', 'Recipes', 'Travel plans', 'Trip 2025'])

function findPreviewRecentVaultKind(previewVaultDisplayName: string): PapelizRecentVault['papelizRecentVaultKind'] {
  return papelizEyePreviewerBrowserVaultNames.has(previewVaultDisplayName) ? 'browser-vault-in-opfs' : 'folder-on-disk'
}

function createPreviewRecentVaultFolders(previewVaultCount: 'few' | 'many'): PapelizRecentVault[] {
  const previewRecentVaultNames =
    previewVaultCount === 'few'
      ? ['Garden journal', 'Work notes', 'Reading notes', 'Recipes']
      : [
          'Garden journal', 'Work notes', 'Reading notes', 'Recipes', 'Thesis', 'Travel plans', 'Meeting notes',
          'Book drafts', 'Course notes', 'Home projects', 'Ideas', 'Research', 'Daily log', 'Fitness',
        ]
  return previewRecentVaultNames.map((previewRecentVaultName, previewRecentVaultIndex) =>
    createPreviewRecentVault(
      previewRecentVaultName,
      findPreviewRecentVaultKind(previewRecentVaultName),
      [3, 95, 60 * 26, 60 * 24 * 6][previewRecentVaultIndex] ?? 60 * 24 * (previewRecentVaultIndex + 3),
      null,
    ),
  )
}

function createPreviewHiddenVaultFolders(previewHiddenVaultNames: readonly string[]): PapelizRecentVault[] {
  return previewHiddenVaultNames.map((previewHiddenVaultName, previewHiddenVaultIndex) =>
    createPreviewRecentVault(
      previewHiddenVaultName,
      findPreviewRecentVaultKind(previewHiddenVaultName),
      60 * 24 * 30,
      [12, 60 * 5, 60 * 24 * 2][previewHiddenVaultIndex] ?? 60 * 24 * 3,
    ),
  )
}

const papelizEyePreviewerHiddenVaultNames = ['Old drafts', 'Trip 2025', 'Class notes']

// The usual few Recent Vaults, every one of the same kind.
function createPreviewRecentVaultsOfOneKind(previewRecentVaultKind: PapelizRecentVault['papelizRecentVaultKind']): PapelizRecentVault[] {
  return createPreviewRecentVaultFolders('few').map((previewRecentVault, previewRecentVaultIndex) =>
    createPreviewRecentVault(previewRecentVault.papelizVaultDisplayName, previewRecentVaultKind, [3, 95, 60 * 26, 60 * 24 * 6][previewRecentVaultIndex] ?? 60 * 24 * 9, null),
  )
}

// A few vaults with their encryption shown: End-to-end, End-to-end with its key remembered here, and Standard.
function createPreviewEncryptedRecentVaults(): PapelizRecentVault[] {
  const previewEncryptionByVaultName: Readonly<Record<string, PapelizRecentVault['papelizRecentVaultEncryption']>> = {
    'Garden journal': { papelizVaultEncryptionKind: 'end-to-end', papelizEncryptedVaultId: 'papeliz-eye-previewer-encrypted-garden', isVaultEncryptionKeyRememberedOnThisDevice: false },
    'Work notes': { papelizVaultEncryptionKind: 'end-to-end', papelizEncryptedVaultId: 'papeliz-eye-previewer-encrypted-work', isVaultEncryptionKeyRememberedOnThisDevice: true },
    'Reading notes': { papelizVaultEncryptionKind: 'standard', papelizEncryptedVaultId: null, isVaultEncryptionKeyRememberedOnThisDevice: false },
  }
  return createPreviewRecentVaultFolders('few').map((previewRecentVault) => {
    const papelizRecentVaultEncryption = previewEncryptionByVaultName[previewRecentVault.papelizVaultDisplayName]
    return papelizRecentVaultEncryption === undefined ? previewRecentVault : { ...previewRecentVault, papelizRecentVaultEncryption }
  })
}

// Papeliz for Windows' folders, by their made-up paths. No path is ever read: opening one in a preview says so instead,
// and whether Papeliz for Windows still remembers each is the preview's own (previewRecentDesktopVaultFolderStates).
function createPreviewRecentDesktopFolderVaults(): PapelizRecentDesktopFolderVault[] {
  return createPreviewRecentVaultFolders('few').map((previewRecentVault) => ({
    papelizRecentVaultKind: 'desktop-folder-on-disk',
    papelizRememberedVaultFolderKind: 'desktop-folder-path',
    papelizVaultId: previewRecentVault.papelizVaultId,
    papelizVaultDisplayName: previewRecentVault.papelizVaultDisplayName,
    papelizVaultLastOpenedAt: previewRecentVault.papelizVaultLastOpenedAt,
    papelizVaultHiddenAt: null,
    desktopVaultFolderPath: `C:\\Users\\Preview\\Documents\\Papeliz\\${previewRecentVault.papelizVaultDisplayName}`,
  }))
}

// Recent Files: a path in Papeliz for Windows, a made-up file handle in a browser. Neither is ever read: opening one in a
// preview says so instead.
function createPreviewRecentSingleFiles(): PapelizRecentSingleFile[] {
  const previewNow = Date.now()
  return [
    ['meeting-notes.md', 20],
    ['shopping-list.txt', 60 * 30],
    ['draft-letter.md', 60 * 24 * 3],
  ].map(([previewSingleFileName, openedMinutesAgo]) => {
    const previewSingleFile = {
      papelizSingleFileId: `papeliz-eye-previewer-recent-file-${previewSingleFileName}`,
      singleFileName: String(previewSingleFileName),
      singleFileLastOpenedAt: previewNow - Number(openedMinutesAgo) * papelizEyePreviewerMinuteMilliseconds,
    }
    return isPapelizDesktopApp
      ? { ...previewSingleFile, recentSingleFileKind: 'desktop-file-path' as const, desktopSingleFilePath: `C:\\Users\\Preview\\Documents\\${previewSingleFileName}` }
      : {
          ...previewSingleFile,
          recentSingleFileKind: 'browser-file-handle' as const,
          singleFileHandle: { kind: 'file', name: previewSingleFileName } as unknown as FileSystemFileHandle,
        }
  })
}

function describeStartScreenEyePreview(
  startScreenEyePreviewerState: PapelizStartScreenEyePreviewerState,
): Omit<PapelizStartScreenEyePreview, 'startScreenEyePreviewNumber'> {
  const liveLikeStartScreenEyePreview = {
    previewRememberedVaultFolders: [...createPreviewRecentVaultFolders('few'), ...createPreviewHiddenVaultFolders(papelizEyePreviewerHiddenVaultNames.slice(0, 2))],
    previewFolderAccessOffReason: null as PapelizFolderAccessOffReason | null,
    isPreviewHiddenVaultListShown: false,
    previewRecentVaultSearchText: '',
    isPreviewRecentVaultListReloading: false,
    previewVaultFolderDeleteScope: null as PapelizStartScreenEyePreview['previewVaultFolderDeleteScope'],
    isPreviewVaultFolderDeleting: false,
    previewStartScreenNotice: null as PapelizStartScreenEyePreview['previewStartScreenNotice'],
    previewStartCardPanelErrorRequest: null as PapelizStartScreenEyePreview['previewStartCardPanelErrorRequest'],
    previewBrowserVaultOffReason: null as PapelizStartScreenEyePreview['previewBrowserVaultOffReason'],
    previewRecentSingleFiles: [] as PapelizRecentSingleFile[],
    isPreviewOpenFilePageShown: false,
    previewOpeningStartScreenEntryKind: null as PapelizStartScreenEyePreview['previewOpeningStartScreenEntryKind'],
    isPreviewVaultFolderWindowOpen: false,
    previewTypedVaultDeleteConfirmation: '',
    previewNewVaultFormPlace: null as PapelizStartScreenEyePreview['previewNewVaultFormPlace'],
    previewNewVaultCreateFailureMessage: null as string | null,
    previewNewVaultForm: null as PapelizStartScreenEyePreview['previewNewVaultForm'],
    previewEndToEndVaultUnlock: null as PapelizStartScreenEyePreview['previewEndToEndVaultUnlock'],
    previewRecentVaultSyncBadges: null as PapelizStartScreenEyePreview['previewRecentVaultSyncBadges'],
    previewRecentDesktopVaultFolderStates: null as PapelizStartScreenEyePreview['previewRecentDesktopVaultFolderStates'],
    previewOpenRowMenuEntryName: null as string | null,
  }
  const hiddenListStartScreenEyePreview = {
    ...liveLikeStartScreenEyePreview,
    previewRememberedVaultFolders: [...createPreviewRecentVaultFolders('few'), ...createPreviewHiddenVaultFolders(papelizEyePreviewerHiddenVaultNames)],
    isPreviewHiddenVaultListShown: true,
  }
  switch (startScreenEyePreviewerState) {
    // A browser without folder access has never opened one, so its list is empty.
    // The start card's folder and storage states: the card as it looks (no action badged), and, in its own state, the
    // error a press shows in the panel.
    case 'start-folder-access-unsupported':
      return { ...liveLikeStartScreenEyePreview, previewRememberedVaultFolders: [], previewFolderAccessOffReason: 'unsupported' }
    case 'start-folder-access-unsupported-panel-error':
      return {
        ...liveLikeStartScreenEyePreview,
        previewRememberedVaultFolders: [],
        previewFolderAccessOffReason: 'unsupported',
        previewStartCardPanelErrorRequest: { startCardErrorKind: 'no-folder-access' },
      }
    case 'start-folder-access-writes-blocked':
      return { ...liveLikeStartScreenEyePreview, previewRememberedVaultFolders: [], previewFolderAccessOffReason: 'writes-blocked' }
    case 'start-folder-access-writes-blocked-panel-error':
      return {
        ...liveLikeStartScreenEyePreview,
        previewRememberedVaultFolders: [],
        previewFolderAccessOffReason: 'writes-blocked',
        previewStartCardPanelErrorRequest: { startCardErrorKind: 'folder-saving-blocked' },
      }
    case 'start-folder-access-chooser-unavailable':
      return { ...liveLikeStartScreenEyePreview, previewRememberedVaultFolders: [], previewFolderAccessOffReason: 'chooser-unavailable' }
    case 'start-folder-access-chooser-unavailable-panel-error':
      return {
        ...liveLikeStartScreenEyePreview,
        previewRememberedVaultFolders: [],
        previewFolderAccessOffReason: 'chooser-unavailable',
        previewStartCardPanelErrorRequest: { startCardErrorKind: 'folder-window-wont-open', startCardFolderWindowRetry: 'reopen-folder-window' },
      }
    // Open Vault's folder picked and refused, and a Recent Vaults row whose folder is gone: the error each shows in the
    // panel.
    case 'start-open-vault-permission-refused':
      return { ...liveLikeStartScreenEyePreview, previewStartCardPanelErrorRequest: { startCardErrorKind: 'permission-refused' } }
    case 'start-open-vault-folder-gone':
      return {
        ...liveLikeStartScreenEyePreview,
        previewStartCardPanelErrorRequest: { startCardErrorKind: 'folder-not-found', missingVaultFolderName: 'Garden journal' },
      }
    case 'start-recent-vaults-empty':
      return { ...liveLikeStartScreenEyePreview, previewRememberedVaultFolders: [] }
    // Every vault hidden: the empty list still offers the Hidden list's eye.
    case 'start-recent-vaults-all-hidden':
      return { ...liveLikeStartScreenEyePreview, previewRememberedVaultFolders: createPreviewHiddenVaultFolders(papelizEyePreviewerHiddenVaultNames) }
    case 'start-recent-vaults-listed':
      return liveLikeStartScreenEyePreview
    case 'start-recent-vaults-many':
      return { ...liveLikeStartScreenEyePreview, previewRememberedVaultFolders: createPreviewRecentVaultFolders('many') }
    case 'start-recent-vaults-search-no-match':
      return { ...liveLikeStartScreenEyePreview, previewRecentVaultSearchText: 'Taxes' }
    // A search that finds no listed vault but a hidden one, "Trip 2025".
    case 'start-recent-vaults-search-hidden-match':
      return { ...liveLikeStartScreenEyePreview, previewRecentVaultSearchText: 'Trip' }
    case 'start-recent-vaults-reloading':
      return { ...liveLikeStartScreenEyePreview, isPreviewRecentVaultListReloading: true }
    case 'start-hidden-vaults-empty':
      return { ...liveLikeStartScreenEyePreview, previewRememberedVaultFolders: createPreviewRecentVaultFolders('few'), isPreviewHiddenVaultListShown: true }
    case 'start-hidden-vaults-listed':
      return hiddenListStartScreenEyePreview
    case 'start-hidden-vault-delete-one':
      return { ...hiddenListStartScreenEyePreview, previewVaultFolderDeleteScope: 'one-vault' }
    case 'start-hidden-vaults-delete-all':
      return { ...hiddenListStartScreenEyePreview, previewVaultFolderDeleteScope: 'all-hidden-vaults' }
    case 'start-hidden-vaults-deleting':
      return { ...hiddenListStartScreenEyePreview, isPreviewVaultFolderDeleting: true }
    // The words Delete uses (papeliz-welcome-screen.tsx).
    case 'start-hidden-vault-deleted':
      return {
        ...hiddenListStartScreenEyePreview,
        previewRememberedVaultFolders: [...createPreviewRecentVaultFolders('few'), ...createPreviewHiddenVaultFolders(papelizEyePreviewerHiddenVaultNames.slice(1))],
        previewStartScreenNotice: { previewNoticeKind: 'info', previewNoticeMessage: `Deleted “${papelizEyePreviewerHiddenVaultNames[0]}” successfully.` },
      }
    // Chrome with its storage off for the site: New Vault makes folders only, and Browser Storage in its form shows the
    // panel error, in place of the form.
    case 'start-browser-storage-off':
      return { ...liveLikeStartScreenEyePreview, previewBrowserVaultOffReason: 'storage-off' }
    case 'start-browser-storage-off-panel-error':
      return {
        ...liveLikeStartScreenEyePreview,
        previewBrowserVaultOffReason: 'storage-off',
        previewNewVaultFormPlace: 'default',
        previewStartCardPanelErrorRequest: { startCardErrorKind: 'browser-storage-off' },
      }
    // Neither folders nor browser vaults: only Try Sample, and the reason as the list's line.
    case 'start-no-vault-storage':
      return { ...liveLikeStartScreenEyePreview, previewRememberedVaultFolders: [], previewFolderAccessOffReason: 'unsupported', previewBrowserVaultOffReason: 'storage-off' }
    case 'start-no-vault-storage-panel-error':
      return {
        ...liveLikeStartScreenEyePreview,
        previewRememberedVaultFolders: [],
        previewFolderAccessOffReason: 'unsupported',
        previewBrowserVaultOffReason: 'storage-off',
        previewStartCardPanelErrorRequest: { startCardErrorKind: 'nowhere-to-keep-a-vault' },
      }
    case 'start-recent-vaults-encrypted':
      return { ...liveLikeStartScreenEyePreview, previewRememberedVaultFolders: createPreviewEncryptedRecentVaults() }
    // Open File's page, with the files opened on their own before.
    case 'start-recent-vaults-with-files':
      return { ...liveLikeStartScreenEyePreview, previewRecentSingleFiles: createPreviewRecentSingleFiles(), isPreviewOpenFilePageShown: true }
    // Files opened, but no vault yet: Recent Vaults shows its empty look, and the files are on Open File's page.
    case 'start-recent-files-only':
      return { ...liveLikeStartScreenEyePreview, previewRememberedVaultFolders: [], previewRecentSingleFiles: createPreviewRecentSingleFiles() }
    case 'start-recent-vaults-opening-vault':
      return { ...liveLikeStartScreenEyePreview, previewOpeningStartScreenEntryKind: 'vault' }
    case 'start-recent-vaults-opening-file':
      return {
        ...liveLikeStartScreenEyePreview,
        previewRecentSingleFiles: createPreviewRecentSingleFiles(),
        isPreviewOpenFilePageShown: true,
        previewOpeningStartScreenEntryKind: 'single-file',
      }
    case 'start-recent-vaults-folder-window-open':
      return { ...liveLikeStartScreenEyePreview, isPreviewVaultFolderWindowOpen: true, previewOpeningStartScreenEntryKind: 'vault' }
    // The first vault's row shows the download, set beside the start screen (showPreviewSyncStartScreenDownload).
    case 'start-recent-vaults-sync-downloading':
    case 'start-recent-vaults-sync-download-stopped':
      return liveLikeStartScreenEyePreview
    case 'start-hidden-vaults-search-no-match':
      return { ...hiddenListStartScreenEyePreview, previewRecentVaultSearchText: 'Taxes' }
    case 'start-hidden-vault-delete-one-typed':
      return { ...hiddenListStartScreenEyePreview, previewVaultFolderDeleteScope: 'one-vault', previewTypedVaultDeleteConfirmation: papelizEyePreviewerHiddenVaultNames[0] ?? '' }
    // The most recently hidden vault is a browser vault, whose delete asks for a backup first.
    case 'start-hidden-browser-vault-delete-one':
      return {
        ...hiddenListStartScreenEyePreview,
        previewRememberedVaultFolders: [
          ...createPreviewRecentVaultFolders('few'),
          ...createPreviewHiddenVaultFolders(['Trip 2025', 'Old drafts', 'Class notes']),
        ],
        previewVaultFolderDeleteScope: 'one-vault',
      }
    case 'start-hidden-vaults-delete-all-folders':
      return {
        ...hiddenListStartScreenEyePreview,
        previewRememberedVaultFolders: [...createPreviewRecentVaultFolders('few'), ...createPreviewHiddenVaultFolders(['Old drafts', 'Class notes'])],
        previewVaultFolderDeleteScope: 'all-hidden-vaults',
      }
    case 'start-new-vault-form':
      return { ...liveLikeStartScreenEyePreview, previewNewVaultFormPlace: 'default' }
    case 'start-new-vault-browser-storage':
      return { ...liveLikeStartScreenEyePreview, previewNewVaultFormPlace: 'browser-vault-in-opfs' }
    case 'start-new-vault-browser-storage-only':
      return { ...liveLikeStartScreenEyePreview, previewFolderAccessOffReason: 'unsupported', previewNewVaultFormPlace: 'default' }
    case 'start-new-vault-folder-storage-only':
      return { ...liveLikeStartScreenEyePreview, previewBrowserVaultOffReason: 'storage-off', previewNewVaultFormPlace: 'default' }
    case 'start-new-vault-no-storage':
      return { ...liveLikeStartScreenEyePreview, previewFolderAccessOffReason: 'writes-blocked', previewBrowserVaultOffReason: 'storage-off', previewNewVaultFormPlace: 'default' }
    case 'start-new-vault-create-failed':
      return {
        ...liveLikeStartScreenEyePreview,
        previewNewVaultFormPlace: 'default',
        previewNewVaultCreateFailureMessage: describePapelizFailureCodeMessage('Couldn’t make “Notes”', 'Permission Not Given'),
      }
    case 'start-new-vault-making':
      return { ...liveLikeStartScreenEyePreview, previewNewVaultFormPlace: 'default', previewOpeningStartScreenEntryKind: 'vault' }
    case 'start-unlock-from-recent-vaults':
    case 'start-unlock-browser-vault':
    case 'start-unlock-found-by-open-vault':
    case 'start-unlock-after-lock-now':
    case 'start-unlock-remembered-key-wrong':
    case 'start-unlock-unlocking':
    case 'start-unlock-wrong-passphrase':
    case 'start-unlock-failed':
    case 'start-unlock-finishing-change':
    case 'start-unlock-passphrase-shown':
    case 'start-unlock-pressed-without-passphrase':
      // Unlock itself is filled in once the previewer's Encryption part has loaded (holdStartScreenEyePreviewerState).
      return { ...liveLikeStartScreenEyePreview, previewRememberedVaultFolders: createPreviewEncryptedRecentVaults() }
    // Sync on the first two vaults' rows and Local on the rest, as a signed-in device shows them; or Sync Closed, for an
    // account that was closed.
    case 'start-recent-vaults-sync-badges':
    case 'start-recent-vaults-sync-closed':
      return {
        ...liveLikeStartScreenEyePreview,
        previewRecentVaultSyncBadges: {
          recentVaultSyncedVaultIds: new Set(createPreviewRecentVaultFolders('few').slice(0, 2).map((previewRecentVault) => previewRecentVault.papelizVaultId)),
          isSyncAccountClosed: startScreenEyePreviewerState === 'start-recent-vaults-sync-closed',
        },
      }
    // Papeliz for Windows' folders: the first no longer remembered (Needs Access), the second gone from the disk (Missing).
    case 'start-recent-vaults-choose-again': {
      const previewRecentDesktopFolderVaults = createPreviewRecentDesktopFolderVaults()
      return {
        ...liveLikeStartScreenEyePreview,
        previewRememberedVaultFolders: previewRecentDesktopFolderVaults,
        previewRecentDesktopVaultFolderStates: new Map(
          previewRecentDesktopFolderVaults.map((previewRecentDesktopFolderVault, previewRecentDesktopFolderVaultIndex) => [
            previewRecentDesktopFolderVault.papelizVaultId,
            previewRecentDesktopFolderVaultIndex === 0 ? 'not-remembered' : previewRecentDesktopFolderVaultIndex === 1 ? 'missing' : 'remembered',
          ]),
        ),
      }
    }
    // A folder vault's menu: Open and Hide, with Show in Explorer for Papeliz for Windows' folders.
    case 'start-recent-vault-menu':
      return {
        ...liveLikeStartScreenEyePreview,
        previewRememberedVaultFolders: isPapelizDesktopApp ? createPreviewRecentDesktopFolderVaults() : liveLikeStartScreenEyePreview.previewRememberedVaultFolders,
        previewOpenRowMenuEntryName: 'Garden journal',
      }
    // A browser vault's menu: Open, Rename, Download Backup and Hide.
    case 'start-recent-browser-vault-menu':
      return { ...liveLikeStartScreenEyePreview, previewOpenRowMenuEntryName: 'Reading notes' }
    // A Recent Files row's menu in Papeliz for Windows: Open and Show in Explorer.
    case 'start-recent-file-menu':
      return {
        ...liveLikeStartScreenEyePreview,
        previewRecentSingleFiles: createPreviewRecentSingleFiles(),
        isPreviewOpenFilePageShown: true,
        previewOpenRowMenuEntryName: 'meeting-notes.md',
      }
    case 'start-new-vault-folder-picked':
    case 'start-new-vault-name-empty':
    case 'start-new-vault-name-problem':
    case 'start-new-vault-name-taken-by-a-vault':
    case 'start-new-vault-name-taken-by-a-folder':
    case 'start-new-vault-folder-name-field':
    case 'start-new-vault-folder-name-typed':
    case 'start-new-vault-compare':
    case 'start-new-vault-end-to-end':
    case 'start-new-vault-passphrases-differ':
    case 'start-new-vault-create-pressed-name-empty':
    case 'start-new-vault-create-pressed-passphrase-empty':
    case 'start-new-vault-sync-signed-out':
    case 'start-new-vault-sync-sign-in-failed':
    case 'start-new-vault-sync-signed-in':
    case 'start-new-vault-sync-switched-off':
    case 'start-new-vault-sync-end-to-end':
    case 'start-new-vault-sync-account-closed':
    case 'start-new-vault-sync-plan-ended':
      // The form's first look is filled in once the previewer's New Vault part has loaded (holdStartScreenEyePreviewerState).
      return { ...liveLikeStartScreenEyePreview, previewNewVaultFormPlace: 'default' }
    case 'start-hidden-vaults-delete-partly-failed':
      return {
        ...hiddenListStartScreenEyePreview,
        previewRememberedVaultFolders: [...createPreviewRecentVaultFolders('few'), ...createPreviewHiddenVaultFolders(papelizEyePreviewerHiddenVaultNames.slice(2))],
        previewStartScreenNotice: {
          previewNoticeKind: 'error',
          previewNoticeMessage: `Deleted ${papelizEyePreviewerHiddenVaultNames.length - 1} of ${papelizEyePreviewerHiddenVaultNames.length} vaults. “${papelizEyePreviewerHiddenVaultNames.at(-1)}” couldn’t be deleted and is still in Hidden Vaults.`,
        },
      }
    // Folder access off, with browser vaults listed: a browser-only start screen.
    case 'start-folder-access-unsupported-browser-vaults':
      return { ...liveLikeStartScreenEyePreview, previewRememberedVaultFolders: createPreviewRecentVaultsOfOneKind('browser-vault-in-opfs'), previewFolderAccessOffReason: 'unsupported' }
    // Recent Vaults of one kind, with the footer line for that kind.
    case 'start-recent-vaults-folders-only':
      return { ...liveLikeStartScreenEyePreview, previewRememberedVaultFolders: createPreviewRecentVaultsOfOneKind('folder-on-disk') }
    case 'start-recent-vaults-browser-only':
      return { ...liveLikeStartScreenEyePreview, previewRememberedVaultFolders: createPreviewRecentVaultsOfOneKind('browser-vault-in-opfs') }
    // Hidden Vaults where this browser can't delete folders: Delete and Delete All off for them.
    case 'start-hidden-vaults-delete-off':
      return { ...hiddenListStartScreenEyePreview, isPreviewVaultFolderDeleteUnsupported: true }
    // Papeliz for Windows' questions about a folder picked: one inside Papeliz's own folders, and a different folder
    // from the one Choose Again was for.
    case 'start-folder-question-app-folder':
      return { ...liveLikeStartScreenEyePreview, previewDesktopVaultFolderQuestion: 'refused-app-folder' }
    case 'start-folder-question-different-folder':
      return { ...liveLikeStartScreenEyePreview, previewDesktopVaultFolderQuestion: 'different-folder' }
    // Sync's sign-in tab, drawn over the start screen once it's held (holdStartScreenEyePreviewerState).
    case 'start-sync-landing-handing-over':
    case 'start-sync-landing-signed-in':
    case 'start-sync-landing-sign-in-not-finished':
    case 'start-sync-landing-continues-in-papeliz':
    case 'start-sync-landing-not-acknowledged':
    case 'start-sync-landing-not-usable':
      return liveLikeStartScreenEyePreview
    // A notice in the catalogue's words over the start screen as it is (shown once it's held, holdStartScreenEyePreviewerState).
    case 'start-notice-no-folder-picked':
    case 'start-notice-browser-storage-off':
    case 'start-notice-backup-saved':
    case 'start-notice-backup-failed':
    case 'start-notice-vault-rename-failed':
    case 'start-notice-vault-opened-as-it-is':
    case 'start-notice-single-file-open-failed':
      return liveLikeStartScreenEyePreview
  }
}

// New Vault's states past its place, each with its look (papeliz-eye-previewer-new-vault.ts).
const papelizEyePreviewerNewVaultLooksByState: Partial<Record<PapelizWorkspaceEyePreviewerState, PapelizEyePreviewerNewVaultLook>> = {
  'start-new-vault-folder-picked': 'folder-picked',
  'start-new-vault-name-empty': 'name-empty',
  'start-new-vault-name-problem': 'name-problem',
  'start-new-vault-name-taken-by-a-vault': 'name-taken-by-a-vault',
  'start-new-vault-name-taken-by-a-folder': 'name-taken-by-a-folder',
  'start-new-vault-folder-name-field': 'folder-name-field',
  'start-new-vault-folder-name-typed': 'folder-name-typed',
  'start-new-vault-compare': 'compare',
  'start-new-vault-end-to-end': 'end-to-end',
  'start-new-vault-passphrases-differ': 'passphrases-differ',
  'start-new-vault-create-pressed-name-empty': 'create-pressed-name-empty',
  'start-new-vault-create-pressed-passphrase-empty': 'create-pressed-passphrase-empty',
  'start-new-vault-sync-signed-out': 'sync-signed-out',
  'start-new-vault-sync-sign-in-failed': 'sync-sign-in-failed',
  'start-new-vault-sync-signed-in': 'sync-signed-in',
  'start-new-vault-sync-switched-off': 'sync-switched-off',
  'start-new-vault-sync-end-to-end': 'sync-end-to-end',
  'start-new-vault-sync-account-closed': 'sync-account-closed',
  'start-new-vault-sync-plan-ended': 'sync-plan-ended',
}

// The made-up engine's scenario for each New Vault state that shows Sync's part.
const papelizEyePreviewerNewVaultSyncScenariosByState: Partial<Record<PapelizWorkspaceEyePreviewerState, PapelizSyncFakeEngineScenario>> = {
  'start-new-vault-sync-signed-out': 'signed-out',
  'start-new-vault-sync-sign-in-failed': 'signed-out',
  'start-new-vault-sync-signed-in': 'on',
  'start-new-vault-sync-switched-off': 'on',
  'start-new-vault-sync-end-to-end': 'on',
  'start-new-vault-sync-account-closed': 'account-banned',
  'start-new-vault-sync-plan-ended': 'subscription-ended',
}

// Shows the start screen in `startScreenEyePreviewerState`. An open vault closes first, the usual
// way (its notes are saved).
async function holdStartScreenEyePreviewerState(startScreenEyePreviewerState: PapelizStartScreenEyePreviewerState): Promise<void> {
  isSwitchingEyePreviewerState = true
  try {
    await usePapelizWorkspaceStore.getState().closeVaultInWorkspace()
  } finally {
    isSwitchingEyePreviewerState = false
  }
  putBackOutsideState()
  usePapelizWorkspaceEyePreviewerStore.setState({ heldWorkspaceEyePreviewerState: startScreenEyePreviewerState })
  const startScreenEyePreview = describeStartScreenEyePreview(startScreenEyePreviewerState)
  // The previewer's Encryption and New Vault parts load only when one of their states is held, so a development start
  // loads neither.
  if (startScreenEyePreviewerState.startsWith('start-unlock-')) {
    const { describePapelizEyePreviewerEndToEndVaultUnlock } = await import('./papeliz-eye-previewer-encryption')
    startScreenEyePreview.previewEndToEndVaultUnlock = describePapelizEyePreviewerEndToEndVaultUnlock(
      startScreenEyePreviewerState.slice('start-unlock-'.length) as PapelizEyePreviewerUnlockLook,
      new PapelizWorkspaceEyePreviewerVaultAdapter([]),
    )
  }
  const newVaultLook = papelizEyePreviewerNewVaultLooksByState[startScreenEyePreviewerState]
  if (newVaultLook !== undefined) {
    const { describePapelizEyePreviewerNewVaultForm } = await import('./papeliz-eye-previewer-new-vault')
    startScreenEyePreview.previewNewVaultForm = describePapelizEyePreviewerNewVaultForm(newVaultLook)
  }
  // A state picked while a part loaded takes over.
  if (usePapelizWorkspaceEyePreviewerStore.getState().heldWorkspaceEyePreviewerState !== startScreenEyePreviewerState) return
  usePapelizStartScreenEyePreviewStore.setState({
    heldStartScreenEyePreview: { startScreenEyePreviewNumber: nextStartScreenEyePreviewNumber++, ...startScreenEyePreview },
  })
  // New Vault's Sync part reads a made-up engine, in the scenario the state shows.
  const newVaultSyncScenario = papelizEyePreviewerNewVaultSyncScenariosByState[startScreenEyePreviewerState]
  if (newVaultSyncScenario !== undefined) {
    const { holdPapelizEyePreviewerSyncEngine } = await import('./papeliz-eye-previewer-vault-sync')
    if (usePapelizWorkspaceEyePreviewerStore.getState().heldWorkspaceEyePreviewerState === startScreenEyePreviewerState) {
      previewWindowClosers.push(holdPapelizEyePreviewerSyncEngine(newVaultSyncScenario))
    }
  }
  if (startScreenEyePreviewerState === 'start-recent-vaults-sync-downloading' || startScreenEyePreviewerState === 'start-recent-vaults-sync-download-stopped') {
    showPreviewSyncStartScreenDownload(startScreenEyePreviewerState === 'start-recent-vaults-sync-downloading' ? 'downloading' : 'stopped')
  }
  // Sync's sign-in tab at each step, in its own words; Open Papeliz only says it's a preview, and nothing closes a tab.
  if (startScreenEyePreviewerState.startsWith('start-sync-landing-')) {
    const { PapelizSyncSignInLandingCard } = await import('../sync/papeliz-sync-sign-in-landing-screen')
    if (usePapelizWorkspaceEyePreviewerStore.getState().heldWorkspaceEyePreviewerState === startScreenEyePreviewerState) {
      previewWindowClosers.push(
        showPreviewOverlayScreen(
          createElement(PapelizSyncSignInLandingCard, {
            signInLandingStep: startScreenEyePreviewerState.slice('start-sync-landing-'.length) as PapelizSyncSignInLandingStep,
            onOpenPapeliz: () => showPreviewOnlyNotice('Nothing opened: this is only a preview.'),
          }),
        ),
      )
    }
  }
  if (startScreenEyePreviewerState.startsWith('start-notice-')) {
    const { showPapelizEyePreviewerNotice } = await import('./papeliz-eye-previewer-notices')
    if (usePapelizWorkspaceEyePreviewerStore.getState().heldWorkspaceEyePreviewerState === startScreenEyePreviewerState) {
      showPapelizEyePreviewerNotice(startScreenEyePreviewerState.slice('start-notice-'.length) as PapelizEyePreviewerNoticeLook)
    }
  }
}

// Sync's first download of a vault into its row: running, part of the way, or stopped with why (the words the download
// uses when Papeliz closed before it finished). Try Again only says it's a preview.
function showPreviewSyncStartScreenDownload(syncStartScreenDownloadStage: PapelizSyncStartScreenDownload['syncStartScreenDownloadStage']): void {
  const [previewDownloadVault] = createPreviewRecentVaultFolders('few')
  if (previewDownloadVault === undefined) return
  setOutsideStoreStateForPreview(usePapelizSyncStartScreenDownloadStore, {
    syncStartScreenDownloadsByVaultId: {
      [previewDownloadVault.papelizVaultId]: {
        papelizVaultId: previewDownloadVault.papelizVaultId,
        papelizSyncVaultId: 'papeliz-eye-previewer-sync-vault',
        papelizVaultDisplayName: previewDownloadVault.papelizVaultDisplayName,
        isSyncDownloadCopyOnly: false,
        syncStartScreenDownloadStage,
        syncTransferredFileCount: 37,
        syncTransferFileCount: 120,
        syncTransferredByteCount: 12_400_000,
        syncTransferByteCount: 40_200_000,
        syncStartScreenDownloadStopWords: syncStartScreenDownloadStage === 'stopped' ? 'Papeliz closed before it finished.' : null,
      },
    },
  })
  // A minute of downloading so far, so the row can say how long is left.
  if (syncStartScreenDownloadStage === 'downloading') {
    notePapelizSyncStartScreenDownloadFirstByteSample(previewDownloadVault.papelizVaultId, { firstByteSampleAt: Date.now() - 60_000, firstByteSampleCount: 0 })
  }
}

// ---- A vault's states ----

function describeFirstNoteViewMode(workspaceEyePreviewerState: PapelizVaultEyePreviewerState): PapelizNoteViewMode {
  return ['note-md-view', 'note-locked', 'note-locked-by-folder'].includes(workspaceEyePreviewerState)
    ? 'md-view'
    : 'md-code'
}

// The made-up diagram the Edit Diagram window opens on.
const papelizEyePreviewerDiagramSource = 'flowchart TD\n  Seeds[Seeds indoors] --> Seedlings\n  Seedlings --> Beds[Raised beds]\n  Beds --> Harvest'

// The made-up note's line a save clash changes, and how each side changed it.
const papelizEyePreviewerClashLine = 'Water early in the morning.'
const papelizEyePreviewerClashMyLine = 'Water early in the morning, deeply, twice a week.'
const papelizEyePreviewerClashSavedElsewhereLine = 'Water early in the morning, before work.'

// The front note in a save clash, as a save finds one: changed elsewhere on the same lines, or moved or deleted
// elsewhere. The status bar opens the clash window by itself; settling it writes only to the made-up vault.
// With several clashes, both sides also changed the middle bed's row, and one side removed a to-do the other ticked.
const papelizEyePreviewerSeveralClashesLineChanges: ReadonlyArray<{ clashLine: string; myLine: string; savedElsewhereLine: string }> = [
  { clashLine: '| Middle | Tomatoes | Spinach |', myLine: '| Middle | Peppers | Spinach |', savedElsewhereLine: '| Middle | Tomatoes | Lettuce |' },
  { clashLine: '- [ ] Order seeds\n', myLine: '', savedElsewhereLine: '- [x] Order seeds\n' },
]

function showPreviewSaveClash(vaultNoteSaveConflictKind: 'same-lines-changed' | 'deleted-elsewhere', isSeveralClashes = false): void {
  const activeLoadedVaultNote = usePapelizWorkspaceStore.getState().loadedVaultNotesByRelativePath[papelizEyePreviewerActiveNoteRelativePath]
  if (activeLoadedVaultNote === undefined) return
  const baseVaultNoteText = activeLoadedVaultNote.savedVaultNoteText
  const severalClashesLineChanges = isSeveralClashes ? papelizEyePreviewerSeveralClashesLineChanges : []
  const myVaultNoteText = severalClashesLineChanges.reduce(
    (changedVaultNoteText, lineChange) => changedVaultNoteText.replace(lineChange.clashLine, lineChange.myLine),
    baseVaultNoteText.replace(papelizEyePreviewerClashLine, papelizEyePreviewerClashMyLine),
  )
  const savedElsewhereVaultNoteText = severalClashesLineChanges.reduce(
    (changedVaultNoteText, lineChange) => changedVaultNoteText.replace(lineChange.clashLine, lineChange.savedElsewhereLine),
    baseVaultNoteText.replace(papelizEyePreviewerClashLine, papelizEyePreviewerClashSavedElsewhereLine),
  )
  usePapelizWorkspaceStore.setState((workspaceState) => ({
    vaultNoteSaveConflictsByLoadedNoteSessionId: {
      ...workspaceState.vaultNoteSaveConflictsByLoadedNoteSessionId,
      [activeLoadedVaultNote.loadedNoteSessionId]:
        vaultNoteSaveConflictKind === 'same-lines-changed'
          ? {
              vaultNoteSaveConflictKind,
              vaultNoteRelativePath: papelizEyePreviewerActiveNoteRelativePath,
              baseVaultNoteText,
              savedElsewhereVaultNoteText,
              myVaultNoteText,
              vaultNoteMergeResult: mergePapelizVaultNoteText(baseVaultNoteText, savedElsewhereVaultNoteText, myVaultNoteText),
            }
          : { vaultNoteSaveConflictKind, vaultNoteRelativePath: papelizEyePreviewerActiveNoteRelativePath },
    },
  }))
  updateActivePreviewNote((loadedVaultNote) => ({ ...loadedVaultNote, draftVaultNoteText: myVaultNoteText, noteSaveState: 'save-conflict', noteSaveErrorMessage: null }))
}

// The cards a note shows after a stop or another app touched it, in memory: Sync's held files for the made-up vault
// (which no engine knows), Papeliz bringing a note back, and a choice running or failed. Their buttons only say it's a
// preview (papeliz-note-check-strip.tsx).
function showPreviewNoteChecks(
  previewVaultId: string,
  noteChecksPreviewerState: Exclude<Extract<PapelizWorkspaceEyePreviewerState, `note-check-${string}`>, 'note-check-recovery-copy-found' | 'note-check-put-away' | 'note-check-newer-changes'>,
): void {
  const previewHeldAt = Date.now() - 4 * papelizEyePreviewerMinuteMilliseconds
  const activeNoteCheckKey = makePapelizNoteCheckKey(previewVaultId, papelizEyePreviewerActiveNoteRelativePath)
  const makePreviewHeldFile = (vaultFileRelativePath: string, syncHeldFileDamageKind: PapelizSyncHeldFileReading['syncHeldFileDamageKind']): PapelizSyncHeldFileReading => ({
    vaultFileRelativePath,
    syncHeldFileDamageKind,
    syncFileHeldAt: previewHeldAt,
  })
  const activeEmptiedHeldFile = makePreviewHeldFile(papelizEyePreviewerActiveNoteRelativePath, 'emptied')
  const activeZeroFilledHeldFile = makePreviewHeldFile(papelizEyePreviewerActiveNoteRelativePath, 'zero-filled')
  const previewNoteChecksState: Partial<PapelizNoteChecksState> = (() => {
    switch (noteChecksPreviewerState) {
      case 'note-check-emptied':
        return { syncHeldFilesByVaultId: { [previewVaultId]: [activeEmptiedHeldFile] } }
      case 'note-check-damaged':
      case 'note-check-bringing-back':
        return {
          syncHeldFilesByVaultId: { [previewVaultId]: [activeZeroFilledHeldFile] },
          zeroByteRestoreStatesByHeldFileKey: {
            [makePapelizSyncHeldFileKey(previewVaultId, activeZeroFilledHeldFile)]: noteChecksPreviewerState === 'note-check-damaged' ? 'failed' : 'restoring',
          },
        }
      // The front note brought back and open (its card), and Inbox brought back and not opened yet (its label).
      case 'note-check-restored':
        return {
          broughtBackNotesByNoteCheckKey: {
            [activeNoteCheckKey]: { papelizVaultId: previewVaultId, vaultFileRelativePath: papelizEyePreviewerActiveNoteRelativePath, broughtBackAt: previewHeldAt, isOpenedSinceBroughtBack: true },
            [makePapelizNoteCheckKey(previewVaultId, 'Inbox.md')]: { papelizVaultId: previewVaultId, vaultFileRelativePath: 'Inbox.md', broughtBackAt: previewHeldAt, isOpenedSinceBroughtBack: false },
          },
        }
      case 'note-check-choice-running':
        return { syncHeldFilesByVaultId: { [previewVaultId]: [activeEmptiedHeldFile] }, noteCheckKeysBeingSettled: [activeNoteCheckKey] }
      // The words a card uses when Sync couldn't bring the note back.
      case 'note-check-choice-failed':
        return {
          syncHeldFilesByVaultId: { [previewVaultId]: [activeEmptiedHeldFile] },
          noteCheckChoiceFailuresByNoteCheckKey: {
            [activeNoteCheckKey]: {
              papelizVaultId: previewVaultId,
              vaultFileRelativePath: papelizEyePreviewerActiveNoteRelativePath,
              failedNoteCheckChoiceName: 'get-it-back',
              noteCheckFailureReason: describePapelizNoteCheckSyncFailureReason(null),
            },
          },
        }
      // Three notes to review: the front one, and two in the file list that aren't open.
      case 'note-check-several-notes':
        return {
          syncHeldFilesByVaultId: {
            [previewVaultId]: [activeEmptiedHeldFile, makePreviewHeldFile('Inbox.md', 'emptied'), makePreviewHeldFile('Projects/Reading list.md', 'emptied')],
          },
        }
    }
  })()
  setOutsideStoreStateForPreview(usePapelizNoteChecksStore, previewNoteChecksState)
}

// The made-up notes a close question names, in order: the front note, then the first tabs.
function listPreviewUnsavedNotesBeforeClose(unsavedVaultNoteReasons: readonly PapelizUnsavedVaultNoteReason[]): PapelizUnsavedVaultNoteBeforeClose[] {
  const loadedVaultNotesByRelativePath = usePapelizWorkspaceStore.getState().loadedVaultNotesByRelativePath
  const namedVaultNoteRelativePaths = [papelizEyePreviewerActiveNoteRelativePath, ...papelizEyePreviewerFirstTabRelativePaths]
  return unsavedVaultNoteReasons.flatMap((unsavedVaultNoteReason, unsavedVaultNoteIndex) => {
    const vaultNoteRelativePath = namedVaultNoteRelativePaths[unsavedVaultNoteIndex]
    const loadedVaultNote = vaultNoteRelativePath === undefined ? undefined : loadedVaultNotesByRelativePath[vaultNoteRelativePath]
    if (vaultNoteRelativePath === undefined || loadedVaultNote === undefined) return []
    return [
      {
        loadedNoteSessionId: loadedVaultNote.loadedNoteSessionId,
        vaultNoteRelativePath,
        unsavedVaultNoteReason,
        // The words the vault uses when another program holds the file.
        noteSaveErrorCode: unsavedVaultNoteReason === 'save-failed' ? 'File In Use' : null,
      },
    ]
  })
}

// The question a close asks while notes can't be saved, as the workspace asks it: Close Anyway is offered only when
// every note named is a failed save, and never before an encryption change. Here it only closes the question.
function showPreviewVaultCloseQuestion(
  vaultCloseKind: PapelizVaultCloseKind,
  unsavedVaultNoteReasons: readonly PapelizUnsavedVaultNoteReason[],
  isUnsavedTypingKeptOnDevice = true,
): void {
  const unsavedVaultNotesBeforeClose = listPreviewUnsavedNotesBeforeClose(unsavedVaultNoteReasons)
  const isCloseAnywayOffered =
    vaultCloseKind !== 'change-vault-encryption' && unsavedVaultNotesBeforeClose.every((unsavedVaultNote) => unsavedVaultNote.unsavedVaultNoteReason === 'save-failed')
  usePapelizWorkspaceStore.setState({
    vaultCloseQuestion: {
      vaultCloseKind,
      unsavedVaultNotesBeforeClose,
      isUnsavedTypingKeptOnDevice,
      closeVaultAnyway: isCloseAnywayOffered ? () => usePapelizWorkspaceStore.setState({ vaultCloseQuestion: null }) : null,
    },
  })
}

const papelizEyePreviewerNothingInstalledWords = 'Nothing installed: this is only a preview.'

function readPreviewReleaseVersion(releaseVersionText: string): PapelizReleaseVersion {
  return parsePapelizReleaseVersion(releaseVersionText) ?? { releaseVersionNumbers: [0, 0, 0], releaseVersionPreReleaseParts: [] }
}

// A newer version found for this copy: the bottom notice and the bell's row. Its button only says it's a preview.
function showPreviewNewerVersion(papelizReleasePlatform: PapelizReleasePlatform, newVersionActionKind: 'reload' | 'download'): void {
  setOutsideStoreStateForPreview(usePapelizNewVersionStore, {
    newVersionCheckState: 'checked',
    newerPapelizVersionFound: {
      papelizReleasePlatform,
      papelizReleaseChannel: 'stable',
      newerReleaseVersion: readPreviewReleaseVersion('0.3.0'),
      runningAppReleaseVersion: readPreviewReleaseVersion('0.2.0'),
      newVersionActionKind,
    },
    isNewVersionBottomNoticeClosedThisLaunch: false,
    takeNewerPapelizVersion: async () => showPreviewOnlyNotice(papelizEyePreviewerNothingInstalledWords),
  })
}

// Key Bindings as each state shows it. The changed shortcut is set in memory only: its setter, which saves, isn't called.
function showPreviewKeyBindings(keyBindingsPreviewerState: 'settings-key-bindings-changed' | 'settings-key-bindings-recording' | 'settings-key-bindings-refused'): void {
  const papelizKeyBindings = usePapelizKeyBindingsStore.getState().papelizKeyBindings
  if (keyBindingsPreviewerState === 'settings-key-bindings-changed') {
    setOutsideStoreStateForPreview(usePapelizKeyBindingsStore, {
      papelizKeyBindings: papelizKeyBindings.map((keyBinding) =>
        keyBinding.papelizKeyBindingActionId === 'focus-mode-toggle' ? { ...keyBinding, papelizKeyBindingUserShortcut: 'Mod-Alt-f' } : keyBinding,
      ),
    })
  }
  const focusModeKeyBinding = papelizKeyBindings.find((keyBinding) => keyBinding.papelizKeyBindingActionId === 'focus-mode-toggle')
  setOutsideStoreStateForPreview(usePapelizSettingsGearSettingsPagePreviewStore, {
    heldSettingsGearSettingsPagePreview: {
      firstSettingsGearSettingsTab: 'key-bindings',
      firstRecordingKeyBindingActionId: keyBindingsPreviewerState === 'settings-key-bindings-changed' ? null : 'note-format-bold',
      // The words Key Bindings uses for keys another action already has.
      firstKeyBindingRefusalMessage:
        keyBindingsPreviewerState === 'settings-key-bindings-refused' && focusModeKeyBinding !== undefined
          ? `${focusModeKeyBinding.keyBindingActionLabel} already uses ${describePapelizKeyboardShortcut(readPapelizKeyBindingShortcut('focus-mode-toggle', papelizKeyBindings))}.`
          : null,
    },
  })
}

// The place and Settings page each phone state holds the phone layout on.
const papelizEyePreviewerMobileLayoutLooksByState: Readonly<
  Record<
    | 'phone-files-place'
    | 'phone-files-empty-vault'
    | 'phone-note-no-note-open'
    | 'phone-settings-place'
    | 'phone-settings-place-end-to-end'
    | 'phone-settings-page-settings'
    | 'phone-settings-page-accessibility'
    | 'phone-settings-page-ai-provider',
    Omit<PapelizMobileLayoutPreview, 'mobileLayoutPreviewNumber'>
  >
> = {
  'phone-files-place': { firstMobilePlace: 'files', firstMobileSettingsPage: null, firstMoreMenuLook: null },
  'phone-files-empty-vault': { firstMobilePlace: 'files', firstMobileSettingsPage: null, firstMoreMenuLook: null },
  'phone-note-no-note-open': { firstMobilePlace: 'note', firstMobileSettingsPage: null, firstMoreMenuLook: null },
  'phone-settings-place': { firstMobilePlace: 'settings', firstMobileSettingsPage: null, firstMoreMenuLook: null },
  'phone-settings-place-end-to-end': { firstMobilePlace: 'settings', firstMobileSettingsPage: null, firstMoreMenuLook: null },
  'phone-settings-page-settings': { firstMobilePlace: 'settings', firstMobileSettingsPage: 'settings', firstMoreMenuLook: null },
  'phone-settings-page-accessibility': { firstMobilePlace: 'settings', firstMobileSettingsPage: 'accessibility', firstMoreMenuLook: null },
  'phone-settings-page-ai-provider': { firstMobilePlace: 'settings', firstMobileSettingsPage: 'ai-provider', firstMoreMenuLook: null },
}

let nextMobileLayoutPreviewNumber = 1

function holdPreviewMobileLayout(mobileLayoutLook: Omit<PapelizMobileLayoutPreview, 'mobileLayoutPreviewNumber'>): void {
  setOutsideStoreStateForPreview(usePapelizMobileLayoutPreviewStore, {
    heldMobileLayoutPreview: { mobileLayoutPreviewNumber: nextMobileLayoutPreviewNumber++, ...mobileLayoutLook },
  })
}

// The passage Ctrl+K's card edits, and what the made-up answer makes of it.
const papelizEyePreviewerInlineEditPassage = 'Three raised beds along the south fence. Water early in the morning.'
const papelizEyePreviewerInlineEditReplacement = 'Three raised beds along the south fence, watered deeply twice a week, early in the morning.'

// Opens the inline edit card on the front note's editor, as Ctrl+K on a selection does, once the editor is drawn.
async function showPreviewInlineEdit(inlineEditPreviewerState: `assistant-inline-edit-${'composing' | 'running' | 'review' | 'failed'}`): Promise<void> {
  let noteEditorElement: HTMLElement | null = null
  for (let findAttemptIndex = 0; findAttemptIndex < 40 && noteEditorElement === null; findAttemptIndex += 1) {
    noteEditorElement = document.querySelector<HTMLElement>('.cm-editor')
    if (noteEditorElement === null) await new Promise((resolveWait) => setTimeout(resolveWait, 50))
  }
  const noteEditorView = noteEditorElement === null ? null : EditorView.findFromDOM(noteEditorElement)
  if (noteEditorView === null) return
  const passageFrom = noteEditorView.state.doc.toString().indexOf(papelizEyePreviewerInlineEditPassage)
  if (passageFrom === -1) return
  const passageTo = passageFrom + papelizEyePreviewerInlineEditPassage.length
  noteEditorView.dispatch({ selection: { anchor: passageFrom, head: passageTo }, effects: setPapelizInlineEditRangeEffect.of({ inlineEditFrom: passageFrom, inlineEditTo: passageTo }) })
  usePapelizInlineEditStore.getState().openInlineEdit(noteEditorView, papelizEyePreviewerInlineEditPassage, 'Garden plan')
  previewWindowClosers.push(() => usePapelizInlineEditStore.getState().closeInlineEdit())
  const inlineEditStage = inlineEditPreviewerState.slice('assistant-inline-edit-'.length) as 'composing' | 'running' | 'review' | 'failed'
  if (inlineEditStage === 'composing') return
  usePapelizInlineEditStore.setState({
    inlineEditInstruction: 'Say how often to water.',
    inlineEditStage,
    replacementPassageText: inlineEditStage === 'running' ? papelizEyePreviewerInlineEditReplacement.slice(0, 50) : inlineEditStage === 'review' ? papelizEyePreviewerInlineEditReplacement : '',
    // The provider client's words for a refused key.
    inlineEditProblem: inlineEditStage === 'failed' ? 'The provider refused the API key (401).' : null,
  })
}

// A note of the made-up vault, changed in place (its load or save state, say).
function updatePreviewNote(vaultNoteRelativePath: string, updateLoadedVaultNote: (loadedVaultNote: PapelizLoadedVaultNote) => PapelizLoadedVaultNote): void {
  usePapelizWorkspaceStore.setState((workspaceState) => {
    const loadedVaultNote = workspaceState.loadedVaultNotesByRelativePath[vaultNoteRelativePath]
    if (loadedVaultNote === undefined) return workspaceState
    return { loadedVaultNotesByRelativePath: { ...workspaceState.loadedVaultNotesByRelativePath, [vaultNoteRelativePath]: updateLoadedVaultNote(loadedVaultNote) } }
  })
}

// A file gone from the made-up vault's list, as after another app deleted it.
function dropPreviewVaultTreeEntry(vaultEntryRelativePath: string): void {
  usePapelizWorkspaceStore.setState((workspaceState) => ({
    vaultTreeEntries: workspaceState.vaultTreeEntries.filter((vaultTreeEntry) => vaultTreeEntry.vaultEntryRelativePath !== vaultEntryRelativePath),
  }))
}

// A menu row of the screen a state shows, found by the name it starts with.
function findPreviewMenuItemByName(menuItemName: string): HTMLElement | undefined {
  return [...document.querySelectorAll<HTMLElement>('[role^="menuitem"]')].find((menuItem) => menuItem.textContent?.trim().startsWith(menuItemName) === true)
}

// The vault switcher's made-up Recent Vaults: the usual few (Papeliz for Windows' as its folders), none, still being read,
// or with every badge (End-to-end, a folder asking for access again or to be chosen again, and Sync's).
function holdPreviewVaultSwitcher(vaultSwitcherLook: 'rows' | 'no-rows' | 'reading' | 'badges', isOpenVaultShownInFileManager = false): void {
  const previewRecentVaults: PapelizStartScreenRecentVault[] = isPapelizDesktopApp
    ? createPreviewRecentDesktopFolderVaults()
    : vaultSwitcherLook === 'badges'
      ? createPreviewEncryptedRecentVaults()
      : createPreviewRecentVaultFolders('few')
  const previewRecentVaultIds = previewRecentVaults.map((previewRecentVault) => previewRecentVault.papelizVaultId)
  setOutsideStoreStateForPreview(usePapelizVaultSwitcherPreviewStore, {
    heldVaultSwitcherPreview: {
      previewRecentVaults: vaultSwitcherLook === 'reading' ? null : vaultSwitcherLook === 'no-rows' ? [] : previewRecentVaults,
      previewAccessAskingRecentVaultIds: vaultSwitcherLook === 'badges' && !isPapelizDesktopApp ? previewRecentVaultIds.slice(2, 3) : [],
      previewRecentDesktopVaultFolderStates: new Map(
        vaultSwitcherLook === 'badges' && isPapelizDesktopApp ? previewRecentVaultIds.map((previewRecentVaultId, previewRecentVaultIndex) => [previewRecentVaultId, previewRecentVaultIndex === 2 ? 'not-remembered' : 'remembered'] as const) : [],
      ),
      previewRecentVaultSyncBadges: vaultSwitcherLook === 'badges' ? { recentVaultSyncedVaultIds: new Set(previewRecentVaultIds.slice(0, 2)), isSyncAccountClosed: false } : null,
      isOpenVaultShownInFileManager,
    },
  })
}

// A full-window screen drawn over the app in its own root (the opening screen, Sync's sign-in tab). It covers the eye
// too, so Esc or a click puts it away. Gives back what puts it away.
function showPreviewOverlayScreen(overlayScreenElement: ReturnType<typeof createElement>): () => void {
  const overlayScreenHostElement = document.createElement('div')
  document.body.append(overlayScreenHostElement)
  const overlayScreenRoot = createRoot(overlayScreenHostElement)
  overlayScreenRoot.render(overlayScreenElement)
  let isOverlayScreenShown = true
  const putOverlayScreenAway = () => {
    if (!isOverlayScreenShown) return
    isOverlayScreenShown = false
    document.removeEventListener('keydown', putOverlayScreenAwayOnEscape, true)
    overlayScreenHostElement.removeEventListener('pointerdown', putOverlayScreenAway)
    overlayScreenRoot.unmount()
    overlayScreenHostElement.remove()
  }
  const putOverlayScreenAwayOnEscape = (keyboardEvent: KeyboardEvent) => {
    if (keyboardEvent.key === 'Escape') putOverlayScreenAway()
  }
  document.addEventListener('keydown', putOverlayScreenAwayOnEscape, true)
  overlayScreenHostElement.addEventListener('pointerdown', putOverlayScreenAway)
  return putOverlayScreenAway
}

// The opening screen, as the app starts or as a vault opens (the real one goes by itself).
function showPreviewOpeningScreen(openingScreenLook: 'starting' | 'vault'): () => void {
  return showPreviewOverlayScreen(
    createElement(PapelizLoadingOpeningScreen, {
      loadingWords: openingScreenLook === 'starting' ? 'Starting Papeliz' : `Opening ${papelizEyePreviewerVaultDisplayName}`,
      loadingSteps:
        openingScreenLook === 'starting'
          ? [
              { loadingStepLabel: 'Reading your settings', loadingStepState: 'done' },
              { loadingStepLabel: 'Opening the start page', loadingStepState: 'running' },
            ]
          : [{ loadingStepLabel: 'Loading MD Code and MD View', loadingStepState: 'running' }],
      loadingStartedAtMilliseconds: performance.now(),
    }),
  )
}

// Two made-up pictures for the media window: a few pixels each, made here, never fetched.
function createPreviewMediaPictures(): Array<{ pictureDeviceFile: File; pictureDescription: string }> {
  const createPreviewPictureFile = (pictureFileName: string, pictureBase64: string) =>
    new File([Uint8Array.from(atob(pictureBase64), (pictureCharacter) => pictureCharacter.charCodeAt(0))], pictureFileName, { type: 'image/png' })
  return [
    {
      pictureDeviceFile: createPreviewPictureFile('raised-beds.png', 'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEUlEQVR4nGNgYGD4z4AJsAsCAEh8AQe8lTj8AAAAAElFTkSuQmCC'),
      pictureDescription: 'Three raised beds along the south fence',
    },
    {
      pictureDeviceFile: createPreviewPictureFile('tomatoes.png', 'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEUlEQVR4nGNgYGD4z4AJsAsCAEh8AQe8lTj8AAAAAElFTkSuQmCC'),
      pictureDescription: 'Tomatoes ripening in the middle bed',
    },
  ]
}

// A button of the screen a state shows, found by its words.
function findPreviewButtonByWords(buttonScope: ParentNode | null, buttonWords: string): HTMLElement | undefined {
  if (buttonScope === null) return undefined
  return [...buttonScope.querySelectorAll<HTMLElement>('button')].find((screenButton) => screenButton.textContent?.trim() === buttonWords)
}

// Presses a button of the screen a state shows, once it's drawn (within about two seconds): the one way into a look only a
// press gives, such as a window put away or a picture opened larger. The press acts on the made-up vault only.
async function pressPreviewScreenButton(findScreenButton: () => HTMLElement | null | undefined): Promise<void> {
  for (let findAttemptIndex = 0; findAttemptIndex < 40; findAttemptIndex += 1) {
    const screenButton = findScreenButton()
    if (screenButton !== null && screenButton !== undefined) {
      screenButton.click()
      return
    }
    await new Promise((resolveWait) => setTimeout(resolveWait, 50))
  }
}

// The change window's stage each Encryption › Change state opens.
const papelizEyePreviewerEncryptionChangeLooksByState: Readonly<Record<Extract<PapelizWorkspaceEyePreviewerState, `encryption-change-${string}`>, PapelizEyePreviewerEncryptionChangeLook>> = {
  'encryption-change-to-end-to-end': 'to-end-to-end',
  'encryption-change-to-standard': 'to-standard',
  'encryption-change-passphrase': 'change-passphrase',
  'encryption-change-checking-passphrase': 'checking-passphrase',
  'encryption-change-wrong-passphrase': 'wrong-passphrase',
  'encryption-change-refused': 'refused',
  'encryption-change-counting-files': 'counting-files',
  'encryption-change-encrypting': 'encrypting',
  'encryption-change-decrypting': 'decrypting',
  'encryption-change-done-end-to-end': 'done-end-to-end',
  'encryption-change-done-standard': 'done-standard',
  'encryption-change-passphrase-changed': 'passphrase-changed',
  'encryption-change-stopped': 'stopped',
}

// The gear's page each Settings state opens, in the made-up vault.
const papelizEyePreviewerSettingsGearPagesByState: Readonly<Record<Extract<PapelizWorkspaceEyePreviewerState, `settings-page-${string}`>, PapelizSettingsGearPage>> = {
  'settings-page-account': 'account',
  'settings-page-sync': 'sync',
  'settings-page-settings': 'settings',
  'settings-page-accessibility': 'accessibility',
  'settings-page-ai-provider': 'ai-assistant',
  'settings-page-logs': 'logs',
}

// The made-up vault's adapter for a state: empty for Empty Vault; End-to-end, made in memory, for the End-to-end states;
// a Standard vault that could be encrypted for the other Encryption states; otherwise a folder vault in memory. Null
// when the End-to-end vault couldn't be made.
async function createPreviewVaultAdapter(workspaceEyePreviewerState: PapelizVaultEyePreviewerState, previewVaultId: string): Promise<PapelizVaultAdapter | null> {
  if (
    workspaceEyePreviewerState === 'encryption-vault-end-to-end' ||
    workspaceEyePreviewerState === 'vault-sync-turn-on-end-to-end-on-disk' ||
    workspaceEyePreviewerState === 'vault-sync-end-to-end-sync-page' ||
    workspaceEyePreviewerState === 'vault-sync-change-encryption-refused-on-disk' ||
    workspaceEyePreviewerState === 'encryption-vault-end-to-end-remembered' ||
    workspaceEyePreviewerState === 'phone-settings-place-end-to-end'
  ) {
    const { makePapelizEyePreviewerEndToEndVaultAdapter } = await import('./papeliz-eye-previewer-encryption')
    return makePapelizEyePreviewerEndToEndVaultAdapter(previewVaultId, papelizEyePreviewerVaultDisplayName, papelizSampleVaultNotes)
  }
  if (workspaceEyePreviewerState.startsWith('encryption-')) return new PapelizWorkspaceEyePreviewerStandardVaultAdapter(papelizSampleVaultNotes)
  // Sessions and Usage list two saved chats in the made-up vault's .csessions/.
  if (['assistant-chat-sessions-listed', 'assistant-chat-sessions-reply-running', 'assistant-chat-usage-figures', 'assistant-subscription-usage-plan'].includes(workspaceEyePreviewerState)) {
    const { createPapelizEyePreviewerChatSessionNotes } = await import('./papeliz-eye-previewer-assistant-chat')
    return new PapelizWorkspaceEyePreviewerVaultAdapter([...papelizSampleVaultNotes, ...createPapelizEyePreviewerChatSessionNotes(readPreviewProviderModelName())])
  }
  if (workspaceEyePreviewerState === 'assistant-chat-sessions-reading' || workspaceEyePreviewerState === 'assistant-chat-usage-reading') {
    const { createPapelizEyePreviewerChatSessionNotes } = await import('./papeliz-eye-previewer-assistant-chat')
    const heldChatSessionsVaultAdapter = new PapelizWorkspaceEyePreviewerHeldChatSessionsVaultAdapter([
      ...papelizSampleVaultNotes,
      ...createPapelizEyePreviewerChatSessionNotes(readPreviewProviderModelName()),
    ])
    previewWindowClosers.push(() => heldChatSessionsVaultAdapter.answerHeldChatSessionReads())
    return heldChatSessionsVaultAdapter
  }
  // Plan's empty page lists the plans in progress in Plans/.
  if (workspaceEyePreviewerState === 'assistant-plan-in-progress') {
    const { createPapelizEyePreviewerPlanNoteInProgress } = await import('./papeliz-eye-previewer-assistant')
    return new PapelizWorkspaceEyePreviewerVaultAdapter([...papelizSampleVaultNotes, createPapelizEyePreviewerPlanNoteInProgress()])
  }
  if (workspaceEyePreviewerState.startsWith('sample-vault-')) return new PapelizWorkspaceEyePreviewerSampleVaultAdapter(papelizSampleVaultNotes)
  if (workspaceEyePreviewerState.startsWith('single-file-')) return createPreviewSingleFileAdapter()
  if (workspaceEyePreviewerState.startsWith('text-file-')) return new PapelizWorkspaceEyePreviewerVaultAdapter([...papelizSampleVaultNotes, ...papelizEyePreviewerTextFiles])
  // Two notes named Inbox, in different folders.
  if (workspaceEyePreviewerState === 'tabs-same-title') {
    return new PapelizWorkspaceEyePreviewerVaultAdapter([...papelizSampleVaultNotes, { vaultNoteRelativePath: 'Projects/Inbox.md', vaultNoteText: '# Inbox\n\nGarden jobs to sort.\n' }])
  }
  // A browser vault: its stand-in is held before the vault opens, as the status bar reads it as soon as it shows, and
  // the browser's storage the stand-in gives is set the same way, so Live puts back what the app knew before.
  if (workspaceEyePreviewerState.startsWith('settings-browser-vault-')) {
    const { createPapelizEyePreviewerBrowserVaultStandIn } = await import('./papeliz-eye-previewer-browser-vault')
    const browserVaultPreviewStandIn = createPapelizEyePreviewerBrowserVaultStandIn(
      workspaceEyePreviewerState.slice('settings-browser-vault-'.length) as PapelizEyePreviewerBrowserVaultLook,
      papelizEyePreviewerVaultDisplayName,
    )
    holdPapelizBrowserVaultPreviewStandIn(browserVaultPreviewStandIn)
    previewWindowClosers.push(() => holdPapelizBrowserVaultPreviewStandIn(null))
    setOutsideStoreStateForPreview(usePapelizBrowserStorageStore, browserVaultPreviewStandIn.readStandInBrowserStorageState())
    return new PapelizWorkspaceEyePreviewerBrowserVaultAdapter(papelizSampleVaultNotes)
  }
  return new PapelizWorkspaceEyePreviewerVaultAdapter(papelizEyePreviewerEmptyVaultStates.has(workspaceEyePreviewerState) ? [] : papelizSampleVaultNotes)
}

// The model the made-up provider answers with: its preset's first.
function readPreviewProviderModelName(): string {
  return findPapelizAssistantProviderPreset(usePapelizAssistantProviderSettingsStore.getState().activeAssistantProviderId).suggestedProviderModelNames[0] ?? 'preview-model'
}

// States whose made-up vault has no notes, so no note opens first.
const papelizEyePreviewerEmptyVaultStates: ReadonlySet<PapelizWorkspaceEyePreviewerState> = new Set(['vault-empty', 'export-empty-vault', 'phone-files-empty-vault'])

let nextExportPanelPreviewNumber = 1

// Holds `workspaceEyePreviewerState`. Picking a state again starts it over.
export async function holdPapelizWorkspaceEyePreviewerState(workspaceEyePreviewerState: PapelizWorkspaceEyePreviewerState): Promise<void> {
  usePapelizWorkspaceEyePreviewerStore.setState({ isWorkspaceEyePreviewerStateSettingUp: true })
  try {
    if (isStartScreenEyePreviewerState(workspaceEyePreviewerState)) await holdStartScreenEyePreviewerState(workspaceEyePreviewerState)
    else await holdVaultEyePreviewerState(workspaceEyePreviewerState)
  } finally {
    usePapelizWorkspaceEyePreviewerStore.setState({ isWorkspaceEyePreviewerStateSettingUp: false })
  }
}

// Opens a fresh made-up vault in `workspaceEyePreviewerState`. A real vault that is open closes
// first, the usual way (its notes are saved).
async function holdVaultEyePreviewerState(workspaceEyePreviewerState: PapelizVaultEyePreviewerState): Promise<void> {
  usePapelizStartScreenEyePreviewStore.setState({ heldStartScreenEyePreview: null })
  putBackOutsideStores()
  closePreviewWindows()
  // The saved provider settings load first, so they can't land over a preview's afterwards.
  await usePapelizAssistantProviderSettingsStore.getState().loadAssistantProviderSettings()
  setAsideOutsideStateOnce()
  // The settings were loaded again, so a person's own AI program picked there is set aside for each state.
  if (findPapelizAssistantSubscriptionProviderPreset(usePapelizAssistantProviderSettingsStore.getState().activeAssistantProviderId) !== undefined) {
    usePapelizAssistantProviderSettingsStore.setState({ activeAssistantProviderId: papelizEyePreviewerFallbackProviderId })
  }
  usePapelizWorkspaceEyePreviewerStore.setState({ heldWorkspaceEyePreviewerState: workspaceEyePreviewerState })

  const previewVaultId = `${papelizEyePreviewerVaultIdPrefix}${nextEyePreviewerVaultNumber++}`
  const previewVaultAdapter = await createPreviewVaultAdapter(workspaceEyePreviewerState, previewVaultId)
  // A state picked while the End-to-end vault was being made takes over.
  if (previewVaultAdapter === null || usePapelizWorkspaceEyePreviewerStore.getState().heldWorkspaceEyePreviewerState !== workspaceEyePreviewerState) return
  const previewVault: PapelizOpenVault = {
    papelizVaultId: previewVaultId,
    // A file on its own goes by its file's name, as Open File names it.
    papelizVaultDisplayName: previewVaultAdapter instanceof PapelizSingleFileReadOnlyVaultAdapter ? papelizEyePreviewerSingleFileName : papelizEyePreviewerVaultDisplayName,
    papelizVaultAdapter: previewVaultAdapter,
  }
  // Every Note Locked opens no note: the note's "All notes locked" would take the bar's room, and the eye gives way first.
  const isNoteOpenedFirst = ![
    'no-note-open',
    'file-list-reading',
    'file-list-failed',
    'vault-empty',
    'export-empty-vault',
    'settings-all-notes-locked',
    'phone-files-empty-vault',
    'phone-note-no-note-open',
    'assistant-chat-no-note-open',
  ].includes(workspaceEyePreviewerState) && !(previewVaultAdapter instanceof PapelizSingleFileReadOnlyVaultAdapter)
  isSwitchingEyePreviewerState = true
  try {
    clearAssistantConversation(previewVault.papelizVaultId)
    setPreviewProviderReady(false)
    await usePapelizWorkspaceStore.getState().openVaultInWorkspace(previewVault, {
      firstVaultNoteRelativePathToOpen: null,
      firstNoteViewMode: describeFirstNoteViewMode(workspaceEyePreviewerState),
      expandAllTopLevelFolders: true,
    })
  } finally {
    isSwitchingEyePreviewerState = false
  }
  const workspaceState = usePapelizWorkspaceStore.getState()
  if (workspaceState.openVault !== previewVault) return

  if (isNoteOpenedFirst) {
    const previewTabRelativePaths =
      workspaceEyePreviewerState === 'many-notes-open' || workspaceEyePreviewerState === 'note-tabs-stacked'
        ? papelizSampleVaultNotes.map((sampleVaultNote) => sampleVaultNote.vaultNoteRelativePath).filter((vaultNoteRelativePath) => vaultNoteRelativePath !== papelizEyePreviewerActiveNoteRelativePath)
        : papelizEyePreviewerFirstTabRelativePaths
    for (const previewTabRelativePath of previewTabRelativePaths) await workspaceState.openVaultNote(previewTabRelativePath)
    await workspaceState.openVaultNote(papelizEyePreviewerActiveNoteRelativePath)
  }

  switch (workspaceEyePreviewerState) {
    case 'note-loading':
      updateActivePreviewNote((loadedVaultNote) => ({ ...loadedVaultNote, noteLoadState: 'loading' }))
      break
    case 'note-load-failed':
      // The words the vault uses for a file that has gone from the folder.
      updateActivePreviewNote((loadedVaultNote) => ({ ...loadedVaultNote, noteLoadState: 'load-failed', noteLoadErrorMessage: 'The file is no longer in the folder.' }))
      break
    case 'note-unsaved':
      updateActivePreviewNote((loadedVaultNote) => ({ ...loadedVaultNote, noteSaveState: 'unsaved' }))
      break
    case 'note-saving':
      updateActivePreviewNote((loadedVaultNote) => ({ ...loadedVaultNote, noteSaveState: 'saving' }))
      break
    case 'note-save-failed':
      // The words the vault uses when another program holds the file.
      updateActivePreviewNote((loadedVaultNote) => ({ ...loadedVaultNote, noteSaveState: 'save-failed', noteSaveErrorMessage: 'File In Use' }))
      break
    case 'note-locked':
      usePapelizWorkspaceStore.setState({ lockedVaultEntryRelativePaths: [papelizEyePreviewerActiveNoteRelativePath] })
      break
    case 'note-tabs-stacked':
      setOutsideStoreStateForPreview(usePapelizNoteTabsLayoutStore, { noteTabsLayout: 'stack' })
      break
    case 'file-list-search-in-note-text':
      requestPapelizFileExplorerSearch('water')
      break
    // The front note is linked from two notes; Inbox, from none.
    case 'file-list-backlinks':
      setOutsideStoreStateForPreview(usePapelizFileListThisNoteStore, { thisNoteSectionView: 'backlinks', isThisNoteSectionFolded: false })
      break
    case 'file-list-no-backlinks':
      setOutsideStoreStateForPreview(usePapelizFileListThisNoteStore, { thisNoteSectionView: 'backlinks', isThisNoteSectionFolded: false })
      await workspaceState.openVaultNote('Inbox.md')
      break
    case 'file-list-this-note-folded':
      setOutsideStoreStateForPreview(usePapelizFileListThisNoteStore, { isThisNoteSectionFolded: true })
      break
    // These windows load only when a state opens one, so a development start loads none of them. A state picked again
    // while one loads leaves it unopened.
    case 'window-media': {
      const { openPapelizNoteMediaWindow } = await import('../note-editor/papeliz-note-media-window')
      if (usePapelizWorkspaceStore.getState().openVault !== previewVault) break
      previewWindowClosers.push(
        openPapelizNoteMediaWindow({
          fromVaultNoteRelativePath: papelizEyePreviewerActiveNoteRelativePath,
          onMediaBlockAdd: () => showPreviewOnlyNotice('Nothing added: this is only a preview.'),
          focusAfterClose: () => undefined,
        }),
      )
      break
    }
    case 'window-diagram-add':
    case 'window-diagram-edit': {
      const { openPapelizMdViewDiagramEditWindow } = await import('../md-view/papeliz-md-view-diagram-edit-window')
      if (usePapelizWorkspaceStore.getState().openVault !== previewVault) break
      previewWindowClosers.push(
        openPapelizMdViewDiagramEditWindow({
          diagramEditWindowPurpose: workspaceEyePreviewerState === 'window-diagram-add' ? 'add-diagram' : 'edit-diagram',
          initialMermaidDiagramSource: workspaceEyePreviewerState === 'window-diagram-add' ? '' : papelizEyePreviewerDiagramSource,
          onDiagramEditDone: () => showPreviewOnlyNotice('Nothing changed: this is only a preview.'),
          focusAfterClose: () => undefined,
        }),
      )
      break
    }
    case 'window-table-cell-menu': {
      const { openPapelizMdViewTableCellMenu } = await import('../md-view/papeliz-md-view-table-cell-menu')
      if (usePapelizWorkspaceStore.getState().openVault !== previewVault) break
      previewWindowClosers.push(
        openPapelizMdViewTableCellMenu({
          menuAnchorLeft: Math.round(window.innerWidth / 2),
          menuAnchorTop: Math.round(window.innerHeight / 3),
          isHeaderRowCell: false,
          canDeleteColumn: true,
          currentColumnAlignment: null,
          onTableCellMenuAction: () => showPreviewOnlyNotice('Nothing changed: this is only a preview.'),
          onTableCellMenuClose: () => undefined,
        }),
      )
      break
    }
    // Settings › Accessibility with the text settings changed, so Reset Text Settings is on.
    case 'settings-text-settings-changed':
      setOutsideStoreStateForPreview(usePapelizNoteTypographyStore, { noteFontFamily: 'serif', noteColumnWidth: 'wide' })
      requestPapelizSettingsGearPage('accessibility')
      break
    case 'settings-all-notes-locked':
      usePapelizWorkspaceStore.setState({ isWholeVaultEditingLocked: true })
      requestPapelizSettingsGearPage('accessibility')
      break
    // Settings › Settings › Key Bindings: one shortcut changed (Reset on its row, and Reset All), waiting for new keys,
    // or refusing keys another action has.
    case 'settings-key-bindings-changed':
    case 'settings-key-bindings-recording':
    case 'settings-key-bindings-refused':
      showPreviewKeyBindings(workspaceEyePreviewerState)
      requestPapelizSettingsGearPage('settings')
      break
    // Settings › Settings › Vault: a new name typed, and the rename refused, in the words the app uses.
    case 'settings-vault-rename-failed':
      setOutsideStoreStateForPreview(usePapelizSettingsGearSettingsPagePreviewStore, {
        heldSettingsGearSettingsPagePreview: {
          firstSettingsGearSettingsTab: 'vault',
          firstRecordingKeyBindingActionId: null,
          firstKeyBindingRefusalMessage: null,
          firstTypedVaultName: 'Garden notes',
          firstVaultRenameFailureMessage: describePapelizFailureCodeMessage(`Couldn’t rename “${papelizEyePreviewerVaultDisplayName}”`, 'No Permission', {
            failedEntryName: 'Garden notes',
            failedEntryKind: 'vault',
          }),
        },
      })
      requestPapelizSettingsGearPage('settings')
      break
    // The made-up vault kept in a browser, its row and the browser's storage read from the stand-in: Settings' Vault and
    // Reminder tabs, the status bar's backups, the reminder's toast and a save the full storage refused.
    case 'settings-browser-vault-vault-tab':
    case 'settings-browser-vault-name-taken':
    case 'settings-browser-vault-reminder-backup-due':
    case 'settings-browser-vault-reminder-off':
    case 'settings-browser-vault-backed-up-today':
    case 'settings-browser-vault-backing-up':
    case 'settings-browser-vault-storage-kept':
    case 'settings-browser-vault-storage-nearly-full':
    case 'settings-browser-vault-reminder-toast':
    case 'settings-browser-vault-storage-full-save':
    {
      const { papelizEyePreviewerTakenBrowserVaultName } = await import('./papeliz-eye-previewer-browser-vault')
      const browserVaultLook = workspaceEyePreviewerState.slice('settings-browser-vault-'.length) as PapelizEyePreviewerBrowserVaultLook
      if (browserVaultLook === 'backing-up') setOutsideStoreStateForPreview(usePapelizBrowserVaultBackupReminderStore, { isBrowserVaultBackupDownloading: true })
      if (browserVaultLook === 'storage-full-save') {
        updateActivePreviewNote((loadedVaultNote) => ({ ...loadedVaultNote, noteSaveState: 'save-failed', noteSaveErrorMessage: 'Browser Storage Full' }))
      }
      if (browserVaultLook === 'reminder-toast' || browserVaultLook === 'storage-full-save') break
      setOutsideStoreStateForPreview(usePapelizSettingsGearSettingsPagePreviewStore, {
        heldSettingsGearSettingsPagePreview: {
          firstSettingsGearSettingsTab: browserVaultLook === 'vault-tab' || browserVaultLook === 'name-taken' ? 'vault' : 'reminder',
          firstRecordingKeyBindingActionId: null,
          firstKeyBindingRefusalMessage: null,
          ...(browserVaultLook === 'name-taken' ? { firstTypedVaultName: papelizEyePreviewerTakenBrowserVaultName } : {}),
        },
      })
      requestPapelizSettingsGearPage('settings')
      break
    }
    // Ctrl+K's inline edit card on a passage of the front note, as each of its stages shows it. Run sends nothing.
    case 'assistant-inline-edit-composing':
    case 'assistant-inline-edit-running':
    case 'assistant-inline-edit-review':
    case 'assistant-inline-edit-failed':
      setPreviewProviderReady(true)
      await showPreviewInlineEdit(workspaceEyePreviewerState)
      break
    // The chat box, the conversation, the ring, Focus mode, Sessions and Usage. Their part loads only when one is held.
    case 'assistant-chat-no-note-open':
    case 'assistant-chat-half-set-up':
    case 'assistant-chat-mode-write':
    case 'assistant-chat-write-bypass':
    case 'assistant-chat-sees-whole-vault':
    case 'assistant-chat-sees-open-notes':
    case 'assistant-chat-typed':
    case 'assistant-chat-steer-or-queue':
    case 'assistant-chat-queued':
    case 'assistant-chat-files-waiting':
    case 'assistant-chat-selection':
    case 'assistant-chat-model-menu':
    case 'assistant-chat-no-model-on':
    case 'assistant-chat-imagine-tab-plan-building':
    case 'assistant-chat-imagine-tab-plan-waiting':
    case 'assistant-chat-waiting-for-reply':
    case 'assistant-chat-message-kinds':
    case 'assistant-chat-look-ups-failed':
    case 'assistant-chat-not-a-plan':
    case 'assistant-chat-stopped-after-many-steps':
    case 'assistant-chat-stopped':
    case 'assistant-chat-error-retry':
    case 'assistant-chat-error-not-found':
    case 'assistant-chat-error-cannot-reach':
    case 'assistant-chat-question':
    case 'assistant-chat-questions-several':
    case 'assistant-chat-question-in-plan':
    case 'assistant-chat-question-answered':
    case 'assistant-chat-questions-answered':
    case 'assistant-chat-questions-skipped':
    case 'assistant-chat-delete-proposal':
    case 'assistant-chat-proposals-decided':
    case 'assistant-chat-proposal-shown-whole':
    case 'assistant-chat-ring-roomy':
    case 'assistant-chat-ring-filling':
    case 'assistant-chat-ring-nearly-full':
    case 'assistant-chat-ring-card-open':
    case 'assistant-chat-ring-window-unknown':
    case 'assistant-chat-focus-answer':
    case 'assistant-chat-focus-waiting':
    case 'assistant-chat-sessions-empty':
    case 'assistant-chat-sessions-listed':
    case 'assistant-chat-sessions-reply-running':
    case 'assistant-chat-usage-empty':
    case 'assistant-chat-usage-figures':
    case 'assistant-chat-context-labels':
    case 'assistant-chat-chat-picture-making':
    case 'assistant-chat-chat-picture-failed':
    case 'assistant-chat-chat-picture-made':
    case 'assistant-chat-chat-picture-older':
    case 'assistant-chat-answer-web-picture':
    case 'assistant-chat-model-chip-contributor':
    case 'assistant-chat-sessions-reading':
    case 'assistant-chat-usage-reading':
    {
      const { holdPapelizEyePreviewerAssistantChat } = await import('./papeliz-eye-previewer-assistant-chat')
      if (usePapelizWorkspaceStore.getState().openVault !== previewVault) break
      applyAssistantPreviewState(previewVault.papelizVaultId, 'assistant-ready')
      const letGoOfChatLook = await holdPapelizEyePreviewerAssistantChat(workspaceEyePreviewerState.slice('assistant-chat-'.length) as PapelizEyePreviewerAssistantChatLook, {
        createPreviewChatEntryId,
        previewAssistantProposals: previewProposals(),
        activePreviewProviderId: usePapelizAssistantProviderSettingsStore.getState().activeAssistantProviderId,
        activePreviewProviderModelName: readPreviewProviderModelName(),
        activeNoteRelativePath: papelizEyePreviewerActiveNoteRelativePath,
        setOutsideStoreStateForPreview,
      })
      if (letGoOfChatLook) previewWindowClosers.push(letGoOfChatLook)
      break
    }
    // The rest of the AI Assistant: Plan, Imagine and the provider window. Its part loads only when one is held.
    case 'assistant-plan-empty':
    case 'assistant-plan-in-progress':
    case 'assistant-plan-draft':
    case 'assistant-plan-draft-details':
    case 'assistant-plan-every-step-ticked':
    case 'assistant-plan-saved':
    case 'assistant-plan-step-running':
    case 'assistant-plan-step-needs-review':
    case 'assistant-plan-step-failed':
    case 'assistant-plan-stopped':
    case 'assistant-plan-done':
    case 'assistant-plan-full-height':
    case 'assistant-plan-step-running-scrolled':
    case 'assistant-plan-focus-answer':
    case 'assistant-imagine-draw-empty':
    case 'assistant-imagine-draw-no-picture-provider':
    case 'assistant-imagine-draw-prompt-typed':
    case 'assistant-imagine-draw-making':
    case 'assistant-imagine-draw-made':
    case 'assistant-imagine-draw-failed':
    case 'assistant-imagine-draw-stopped':
    case 'assistant-imagine-brought-in':
    case 'assistant-imagine-gallery-empty':
    case 'assistant-imagine-gallery':
    case 'assistant-imagine-ask-empty':
    case 'assistant-imagine-ask-not-set-up':
    case 'assistant-imagine-ask-answering':
    case 'assistant-imagine-ask-answer':
    case 'assistant-imagine-ask-stopped':
    case 'assistant-imagine-put-in-note':
    case 'assistant-imagine-lightbox':
    case 'assistant-provider-add':
    case 'assistant-provider-add-list':
    case 'assistant-provider-add-every-saved':
    case 'assistant-provider-testing':
    case 'assistant-provider-test-passed':
    case 'assistant-provider-test-failed':
    case 'assistant-provider-test-waiting':
    case 'assistant-provider-models-loaded':
    case 'assistant-provider-advanced':
    case 'assistant-provider-saved-gear':
    case 'assistant-provider-remove-question':
    {
      const previewAssistantPart = await import('./papeliz-eye-previewer-assistant')
      if (usePapelizWorkspaceStore.getState().openVault !== previewVault) break
      const assistantLook = workspaceEyePreviewerState.slice('assistant-'.length)
      // The provider is set up, at the made-up address, except where the look is about having none.
      const isPreviewProviderSetUp = !['imagine-draw-no-picture-provider', 'imagine-ask-not-set-up', 'provider-add', 'provider-add-list', 'provider-testing', 'provider-test-passed', 'provider-test-failed', 'provider-test-waiting', 'provider-models-loaded', 'provider-advanced'].includes(assistantLook)
      applyAssistantPreviewState(previewVault.papelizVaultId, isPreviewProviderSetUp ? 'assistant-ready' : 'assistant-not-set-up')
      const { activeAssistantProviderId } = usePapelizAssistantProviderSettingsStore.getState()
      const previewAssistantContext: PapelizEyePreviewerAssistantContext = {
        previewVaultId: previewVault.papelizVaultId,
        createPreviewChatEntryId,
        previewAssistantProposals: previewProposals(),
        activePreviewProviderId: activeAssistantProviderId,
        activePreviewProviderModelName: findPapelizAssistantProviderPreset(activeAssistantProviderId).suggestedProviderModelNames[0] ?? 'preview-model',
        setOutsideStoreStateForPreview,
      }
      if (assistantLook.startsWith('plan-')) {
        // Focus mode first, as a press on it would come before the answer.
        if (assistantLook === 'plan-focus-answer') {
          usePapelizWorkspaceStore.getState().setFocusModeOn(true)
          await waitForPreviewAnimationFrames(2)
        }
        previewAssistantPart.holdPapelizEyePreviewerPlan(assistantLook as PapelizEyePreviewerPlanLook, previewAssistantContext)
      } else if (assistantLook.startsWith('imagine-')) {
        previewWindowClosers.push(await previewAssistantPart.holdPapelizEyePreviewerImagine(assistantLook as PapelizEyePreviewerImagineLook, previewAssistantContext))
        // Put in Note's change card and the lightbox show only after a press on the first picture.
        if (assistantLook === 'imagine-put-in-note') await pressPreviewScreenButton(() => findPreviewButtonByWords(document, 'Put in Note'))
        if (assistantLook === 'imagine-lightbox') await pressPreviewScreenButton(() => document.querySelector<HTMLElement>('button[title="Open larger"]'))
      } else {
        previewAssistantPart.holdPapelizEyePreviewerProviderEditor(assistantLook as PapelizEyePreviewerProviderLook, previewAssistantContext)
        requestPapelizSettingsGearPage('ai-assistant')
      }
      break
    }
    // Papeliz for Windows' subscriptions (Codex, Muse Code): their settings, Saved Providers' rows, and the chat answering
    // through them. Every check and answer goes to the stand-in programs. Their part loads only when one is held.
    case 'assistant-subscription-status-checking':
    case 'assistant-subscription-status-ready':
    case 'assistant-subscription-status-not-found':
    case 'assistant-subscription-status-not-found-at-chosen-location':
    case 'assistant-subscription-status-not-signed-in':
    case 'assistant-subscription-status-version-not-supported':
    case 'assistant-subscription-status-did-not-start':
    case 'assistant-subscription-status-plan-limit-reached':
    case 'assistant-subscription-status-own-tools-off-failed':
    case 'assistant-subscription-status-could-not-check':
    case 'assistant-subscription-checks-from-failed-answer':
    case 'assistant-subscription-advanced':
    case 'assistant-subscription-advanced-chosen-places':
    case 'assistant-subscription-remove-question':
    case 'assistant-subscription-add-checking':
    case 'assistant-subscription-add-not-ready':
    case 'assistant-subscription-add-ready':
    case 'assistant-subscription-saved-rows-ready':
    case 'assistant-subscription-saved-rows-problems':
    case 'assistant-subscription-saved-rows-not-checked':
    case 'assistant-subscription-first-use':
    case 'assistant-subscription-first-use-muse-code':
    case 'assistant-subscription-plan-line':
    case 'assistant-subscription-plan-line-limit-reached':
    case 'assistant-subscription-answering':
    case 'assistant-subscription-answer-failed':
    case 'assistant-subscription-answer-plan-limit':
    case 'assistant-subscription-ring-card':
    case 'assistant-subscription-model-menu':
    case 'assistant-subscription-usage-plan':
    case 'assistant-subscription-inline-edit':
    {
      const previewSubscriptionPart = await import('./papeliz-eye-previewer-subscriptions')
      if (usePapelizWorkspaceStore.getState().openVault !== previewVault) break
      applyAssistantPreviewState(previewVault.papelizVaultId, 'assistant-ready')
      const subscriptionLook = workspaceEyePreviewerState.slice('assistant-subscription-'.length) as PapelizEyePreviewerSubscriptionLook
      await previewSubscriptionPart.holdPapelizEyePreviewerSubscription(subscriptionLook, { createPreviewChatEntryId, setOutsideStoreStateForPreview })
      if (previewSubscriptionPart.isPapelizEyePreviewerSubscriptionSettingsLook(subscriptionLook)) requestPapelizSettingsGearPage('ai-assistant')
      // Ctrl+K with Codex picked: the card says Codex answers in the chat only, as Run does.
      if (subscriptionLook === 'inline-edit') {
        await showPreviewInlineEdit('assistant-inline-edit-failed')
        const subscriptionProviderConnection = getActivePapelizAssistantProviderConnection()
        if (subscriptionProviderConnection.providerConnectionOutcome === 'not-set-up') usePapelizInlineEditStore.setState({ inlineEditProblem: subscriptionProviderConnection.providerSetupProblem })
      }
      break
    }
    // The phone layout held on one of its places, or on a Settings place page (the phone build only).
    case 'phone-files-place':
    case 'phone-files-empty-vault':
    case 'phone-note-no-note-open':
    case 'phone-settings-place':
    case 'phone-settings-place-end-to-end':
    case 'phone-settings-page-settings':
    case 'phone-settings-page-accessibility':
    case 'phone-settings-page-ai-provider':
      holdPreviewMobileLayout(papelizEyePreviewerMobileLayoutLooksByState[workspaceEyePreviewerState])
      break
    // Note's More open: its menu (with the note locked, Unlock Editing), the Export sheet, or Move to Trash's question.
    case 'phone-more-menu':
    case 'phone-more-menu-note-locked':
    case 'phone-export-sheet':
    case 'phone-move-to-trash':
      if (workspaceEyePreviewerState === 'phone-more-menu-note-locked') usePapelizWorkspaceStore.setState({ lockedVaultEntryRelativePaths: [papelizEyePreviewerActiveNoteRelativePath] })
      holdPreviewMobileLayout({
        firstMobilePlace: 'note',
        firstMobileSettingsPage: null,
        firstMoreMenuLook:
          workspaceEyePreviewerState === 'phone-export-sheet' ? 'export-sheet' : workspaceEyePreviewerState === 'phone-move-to-trash' ? 'move-to-trash' : 'more-menu',
      })
      break
    // Rename from More: the Files place, the open note's name being edited, as More's Rename leaves it.
    case 'phone-rename-from-more':
      holdPreviewMobileLayout({ firstMobilePlace: 'files', firstMobileSettingsPage: null, firstMoreMenuLook: null })
      workspaceState.revealVaultEntryInFileList(papelizEyePreviewerActiveNoteRelativePath, 'note')
      workspaceState.startRenamingVaultEntry(papelizEyePreviewerActiveNoteRelativePath)
      break
    case 'phone-close-question':
      holdPreviewMobileLayout({ firstMobilePlace: 'files', firstMobileSettingsPage: null, firstMoreMenuLook: null })
      workspaceState.setVaultCloseConfirmationShown(true)
      break
    // The Assistant's place, on its chat, Sessions or Usage.
    case 'phone-assistant-place':
    case 'phone-assistant-sessions':
    case 'phone-assistant-usage':
      applyAssistantPreviewState(previewVault.papelizVaultId, 'assistant-answered')
      if (workspaceEyePreviewerState !== 'phone-assistant-place') {
        setOutsideStoreStateForPreview(usePapelizAssistantPanelUiStore, { assistantPanelTab: workspaceEyePreviewerState === 'phone-assistant-sessions' ? 'sessions' : 'usage' })
      }
      holdPreviewMobileLayout({ firstMobilePlace: 'assistant', firstMobileSettingsPage: null, firstMoreMenuLook: null })
      break
    // The Assistant's changes waiting, the first one shown on Note in place of the note.
    case 'phone-note-changes-waiting': {
      applyAssistantPreviewState(previewVault.papelizVaultId, 'assistant-changes-waiting')
      const [firstPreviewProposal] = previewProposals()
      if (firstPreviewProposal !== undefined) {
        workspaceState.showAssistantProposalPreview({
          previewedAssistantProposalId: firstPreviewProposal.assistantProposalId,
          previewedVaultNoteRelativePath: firstPreviewProposal.vaultNoteRelativePath,
          previewedVaultNoteText: firstPreviewProposal.newVaultNoteText,
        })
      }
      holdPreviewMobileLayout({ firstMobilePlace: 'note', firstMobileSettingsPage: null, firstMoreMenuLook: null })
      break
    }
    // The made-up vault attached to a made-up Sync engine: the status bar, and Sync's dialogs.
    case 'vault-sync-synced':
    case 'vault-sync-syncing-soon':
    case 'vault-sync-waiting-for-sync-now':
    case 'vault-sync-storage-full':
    case 'vault-sync-paused-here':
    case 'vault-sync-to-review':
    case 'vault-sync-subscription-ended':
    case 'vault-sync-account-closed':
    case 'vault-sync-locked':
    case 'vault-sync-offline':
    case 'vault-sync-syncing':
    case 'vault-sync-signed-out':
    case 'vault-sync-file-list-full':
    case 'vault-sync-paused-for-maintenance':
    case 'vault-sync-files-missing':
    case 'vault-sync-turn-on':
    case 'vault-sync-conflicts':
    case 'vault-sync-conflict-note':
    case 'vault-sync-version-history':
    case 'vault-sync-change-encryption':
    case 'vault-sync-turn-on-end-to-end':
    case 'vault-sync-turn-on-passphrase':
    case 'vault-sync-turn-on-running':
    case 'vault-sync-turn-on-failed':
    case 'vault-sync-turn-on-confirm':
    case 'vault-sync-turn-on-end-to-end-on-disk':
    case 'vault-sync-end-to-end-sync-page':
    case 'vault-sync-change-encryption-refused-on-disk':
    case 'vault-sync-turn-on-uploading':
    case 'vault-sync-turn-on-up-to-date':
    case 'vault-sync-change-passphrase':
    case 'vault-sync-change-passphrase-wrong':
    case 'vault-sync-change-passphrase-confirm':
    case 'vault-sync-change-passphrase-done':
    case 'vault-sync-change-encryption-passphrase':
    case 'vault-sync-change-encryption-confirm':
    case 'vault-sync-change-encryption-running':
    case 'vault-sync-change-encryption-done':
    case 'vault-sync-change-encryption-failed':
    case 'vault-sync-files-missing-confirm':
    case 'vault-sync-files-missing-running':
    case 'vault-sync-files-missing-failed':
    case 'vault-sync-page-sync-now-running':
    case 'vault-sync-page-sync-now-failed':
    case 'vault-sync-page-sync-mode-changing':
    case 'vault-sync-page-sync-mode-failed':
    case 'vault-sync-page-vaults-reading':
    case 'vault-sync-page-vaults-failed':
    case 'vault-sync-page-vault-removing':
    case 'vault-sync-page-vault-remove-confirm':
    case 'vault-sync-page-vault-remove-sign-in-waiting':
    case 'vault-sync-page-vault-remove-sign-in-tab-blocked':
    case 'vault-sync-page-vault-remove-failed':
    case 'vault-sync-page-free-up-space-deleting':
    case 'vault-sync-account-closed-sign-out-running':
    case 'vault-sync-account-closed-sign-out-failed':
    case 'vault-sync-conflict-note-reading':
    case 'vault-sync-conflict-note-keeping':
    case 'vault-sync-conflict-note-keep-failed':
    {
      const { holdPapelizEyePreviewerVaultSync } = await import('./papeliz-eye-previewer-vault-sync')
      if (usePapelizWorkspaceStore.getState().openVault !== previewVault) break
      const { putVaultSyncBackToLive, whenVaultSyncLookShown } = holdPapelizEyePreviewerVaultSync(
        workspaceEyePreviewerState.slice('vault-sync-'.length) as PapelizEyePreviewerVaultSyncLook,
        previewVault,
        (previewFlowState) => setOutsideStoreStateForPreview(usePapelizSyncFlowStore, previewFlowState),
        (syncDialogPreview) => setOutsideStoreStateForPreview(usePapelizSyncDialogPreviewStore, { heldSyncDialogPreview: syncDialogPreview }),
      )
      previewWindowClosers.push(putVaultSyncBackToLive)
      if (workspaceEyePreviewerState === 'vault-sync-end-to-end-sync-page') requestPapelizSettingsGearPage('sync')
      // The state is held once its dialog or page is open, so nothing opens over a pick that follows.
      await whenVaultSyncLookShown
      break
    }
    // The sample vault on Settings › Sync, with a made-up engine: it never syncs.
    case 'sample-vault-sync-page': {
      const { holdPapelizEyePreviewerSyncEngine } = await import('./papeliz-eye-previewer-vault-sync')
      if (usePapelizWorkspaceStore.getState().openVault !== previewVault) break
      previewWindowClosers.push(holdPapelizEyePreviewerSyncEngine('on'))
      requestPapelizSettingsGearPage('sync')
      break
    }
    // The Export panel, open under its button.
    case 'export-one-note':
    case 'export-no-notes':
    case 'export-every-note':
    case 'export-several-notes':
    case 'export-search':
    case 'export-search-no-match':
    case 'export-empty-vault':
    case 'export-pdf':
    case 'export-html':
    case 'export-template':
    case 'export-paper-settings':
    case 'export-custom-paper':
    case 'export-html-settings':
    case 'export-template-settings':
    case 'export-exporting-one':
    case 'export-exporting-several':
    case 'export-fonts-question':
    case 'export-downloaded':
    case 'export-saved':
    case 'export-saved-with-notices':
    case 'export-cancelled':
    case 'export-failed': {
      const { describePapelizEyePreviewerExportPagePreview } = await import('./papeliz-eye-previewer-exports')
      if (usePapelizWorkspaceStore.getState().openVault !== previewVault) break
      setOutsideStoreStateForPreview(usePapelizTopbarExportPanelPreviewStore, {
        heldTopbarExportPanelPreview: {
          exportPanelPreviewNumber: nextExportPanelPreviewNumber++,
          exportPagePreview: describePapelizEyePreviewerExportPagePreview(workspaceEyePreviewerState.slice('export-'.length) as PapelizEyePreviewerExportLook),
        },
      })
      break
    }
    // The Device Log window over Settings › Logs.
    case 'device-log-lines':
    case 'device-log-reading':
    case 'device-log-empty':
    case 'device-log-unreadable': {
      const { describePapelizEyePreviewerDeviceLogRead } = await import('./papeliz-eye-previewer-exports')
      if (usePapelizWorkspaceStore.getState().openVault !== previewVault) break
      setOutsideStoreStateForPreview(usePapelizDeviceLogPreviewStore, {
        heldDeviceLogPreviewRead: describePapelizEyePreviewerDeviceLogRead(workspaceEyePreviewerState.slice('device-log-'.length) as PapelizEyePreviewerDeviceLogLook),
      })
      requestPapelizSettingsGearPage('logs')
      break
    }
    // Settings › Vault, with the vault's Encryption.
    case 'encryption-vault-standard':
    case 'encryption-vault-end-to-end':
      requestPapelizSettingsGearPage('settings')
      break
    case 'encryption-vault-end-to-end-remembered':
      // Remembered in the previewer's stand-in for this device's key store, never in the real one.
      if (isPapelizEndToEndVaultAdapter(previewVault.papelizVaultAdapter)) await rememberPapelizVaultEncryptionKeyOnThisDevice(previewVault.papelizVaultAdapter)
      requestPapelizSettingsGearPage('settings')
      break
    case 'encryption-change-to-end-to-end':
    case 'encryption-change-to-standard':
    case 'encryption-change-passphrase':
    case 'encryption-change-checking-passphrase':
    case 'encryption-change-wrong-passphrase':
    case 'encryption-change-refused':
    case 'encryption-change-counting-files':
    case 'encryption-change-encrypting':
    case 'encryption-change-decrypting':
    case 'encryption-change-done-end-to-end':
    case 'encryption-change-done-standard':
    case 'encryption-change-passphrase-changed':
    case 'encryption-change-stopped': {
      const { openPapelizEyePreviewerVaultEncryptionChangeDialog } = await import('./papeliz-eye-previewer-encryption')
      if (usePapelizWorkspaceStore.getState().openVault !== previewVault) break
      const listedVaultFileCount = usePapelizWorkspaceStore.getState().vaultTreeEntries.filter((vaultTreeEntry) => vaultTreeEntry.vaultEntryKind !== 'folder').length
      previewWindowClosers.push(
        openPapelizEyePreviewerVaultEncryptionChangeDialog(
          papelizEyePreviewerEncryptionChangeLooksByState[workspaceEyePreviewerState],
          previewVault,
          listedVaultFileCount,
        ),
      )
      break
    }
    // The words the note's menu uses when the browser blocks its Copy.
    case 'toast-copy-blocked':
      workspaceState.showWorkspaceNotice('error', 'The browser blocked Copy from this menu. Press Ctrl+C instead.')
      break
    case 'note-md-code-locked':
      usePapelizWorkspaceStore.setState({ lockedVaultEntryRelativePaths: [papelizEyePreviewerActiveNoteRelativePath] })
      break
    case 'note-locked-by-folder':
      usePapelizWorkspaceStore.setState({ lockedVaultEntryRelativePaths: ['Projects'] })
      break
    case 'note-save-clash-changed-elsewhere':
      showPreviewSaveClash('same-lines-changed')
      break
    case 'note-save-clash-deleted-elsewhere':
      showPreviewSaveClash('deleted-elsewhere')
      break
    case 'note-save-clash-several':
      showPreviewSaveClash('same-lines-changed', true)
      break
    // The clash window put away with Not Now: only Settle stays in the status bar.
    case 'note-save-clash-put-away':
      showPreviewSaveClash('same-lines-changed')
      await pressPreviewScreenButton(() => findPreviewButtonByWords(document.querySelector('dialog[open]'), 'Not Now'))
      break
    // A card put away with Not Now: the count in the status bar brings it back.
    case 'note-check-put-away':
      showPreviewNoteChecks(previewVault.papelizVaultId, 'note-check-emptied')
      await pressPreviewScreenButton(() => findPreviewButtonByWords(document, 'Not Now'))
      break
    case 'note-check-emptied':
    case 'note-check-damaged':
    case 'note-check-bringing-back':
    case 'note-check-restored':
    case 'note-check-choice-running':
    case 'note-check-choice-failed':
    case 'note-check-several-notes':
      showPreviewNoteChecks(previewVault.papelizVaultId, workspaceEyePreviewerState)
      break
    // Newer typing a stop left beside the front note (Papeliz for Windows): its card, judged on the stand-in file system
    // as it would be on the disk. Its buttons only say it's a preview (papeliz-note-check-strip.tsx).
    case 'note-check-newer-changes': {
      const { createPapelizEyePreviewerNewerChangesStandIn } = await import('./papeliz-eye-previewer-desktop-file-system')
      const savedVaultNoteText = usePapelizWorkspaceStore.getState().loadedVaultNotesByRelativePath[papelizEyePreviewerActiveNoteRelativePath]?.savedVaultNoteText ?? ''
      const { desktopFileSystemPreviewStandIn, previewNewerLeftover } = createPapelizEyePreviewerNewerChangesStandIn(
        previewVault.papelizVaultId,
        papelizEyePreviewerActiveNoteRelativePath,
        savedVaultNoteText,
      )
      holdPapelizNoteChecksDesktopFileSystemPreviewStandIn(desktopFileSystemPreviewStandIn)
      previewWindowClosers.push(() => holdPapelizNoteChecksDesktopFileSystemPreviewStandIn(null))
      setOutsideStoreStateForPreview(usePapelizNoteChecksStore, {
        newerLeftoversByNoteCheckKey: {
          ...usePapelizNoteChecksStore.getState().newerLeftoversByNoteCheckKey,
          [makePapelizNoteCheckKey(previewVault.papelizVaultId, papelizEyePreviewerActiveNoteRelativePath)]: previewNewerLeftover,
        },
      })
      break
    }
    // The words a note uses when it opens with a recovery copy this browser kept. Restore only says it's a preview.
    case 'note-check-recovery-copy-found': {
      const recoveryIssueLog = startPapelizWorkspaceIssueLog('notes')
      recoveryIssueLog.addIssueStep('Opened “Garden plan”')
      recoveryIssueLog.addIssueDetail(papelizEyePreviewerActiveNoteRelativePath, 'files')
      recoveryIssueLog.addIssueStep('Found unsaved changes from a moment ago', 'warn')
      workspaceState.showWorkspaceIssueNotice(describePapelizNoteRecoveryFoundNotice('Garden plan.md'), recoveryIssueLog, {
        workspaceNoticeActionLabel: 'Restore',
        onWorkspaceNoticeAction: () => showPreviewOnlyNotice('Nothing restored: this is only a preview.'),
      })
      break
    }
    case 'file-list-search-by-name':
      requestPapelizFileExplorerSearch('garden')
      break
    case 'file-list-search-no-match':
      requestPapelizFileExplorerSearch('Taxes')
      break
    case 'close-question-changed-elsewhere':
      showPreviewVaultCloseQuestion('close-vault', ['changed-elsewhere'])
      break
    case 'close-question-moved-elsewhere':
      showPreviewVaultCloseQuestion('close-vault', ['moved-or-deleted-elsewhere'])
      break
    case 'close-question-not-saved':
      showPreviewVaultCloseQuestion('close-vault', ['save-failed'])
      break
    case 'close-question-not-saved-no-recovery-copy':
      showPreviewVaultCloseQuestion('close-vault', ['save-failed'], false)
      break
    case 'close-question-still-saving':
      showPreviewVaultCloseQuestion('close-vault', ['still-saving'])
      break
    case 'close-question-several-notes':
      showPreviewVaultCloseQuestion('close-vault', ['changed-elsewhere', 'save-failed', 'still-saving'])
      break
    case 'close-question-before-locking':
      showPreviewVaultCloseQuestion('lock-vault', ['save-failed'])
      break
    case 'close-question-before-closing-papeliz':
      showPreviewVaultCloseQuestion('close-desktop-window', ['save-failed'])
      break
    case 'close-question-before-encryption-change':
      showPreviewVaultCloseQuestion('change-vault-encryption', ['save-failed'])
      break
    case 'update-new-version-web-reload':
      showPreviewNewerVersion('web', 'reload')
      break
    case 'update-new-version-app-download':
      showPreviewNewerVersion('windows', 'download')
      break
    case 'settings-page-account':
    case 'settings-page-sync':
    case 'settings-page-settings':
    case 'settings-page-accessibility':
    case 'settings-page-ai-provider':
    case 'settings-page-logs':
      requestPapelizSettingsGearPage(papelizEyePreviewerSettingsGearPagesByState[workspaceEyePreviewerState])
      break
    case 'file-list-reading':
      usePapelizWorkspaceStore.setState({ vaultTreeEntries: [], vaultTreeLoadState: 'loading' })
      break
    case 'file-list-failed':
      usePapelizWorkspaceStore.setState({ vaultTreeEntries: [], vaultTreeLoadState: 'load-failed' })
      break
    case 'assistant-not-set-up':
    case 'assistant-ready':
    case 'assistant-answered':
    case 'assistant-writing':
    case 'assistant-changes-waiting':
    case 'assistant-provider-error':
      applyAssistantPreviewState(previewVault.papelizVaultId, workspaceEyePreviewerState)
      break
    // The made-up vault as the sample vault: its Temporary pill and status bar, its close question, its fixed name in
    // Settings, and the question the switcher asks before leaving it (a press on a made-up row).
    case 'sample-vault-open':
      break
    case 'sample-vault-close-question':
    case 'single-file-close-question':
      workspaceState.setVaultCloseConfirmationShown(true)
      break
    case 'sample-vault-settings':
      requestPapelizSettingsGearPage('settings')
      break
    case 'sample-vault-switch-question':
      holdPreviewVaultSwitcher('rows')
      await pressPreviewScreenButton(() => document.querySelector<HTMLElement>('button[title="Switch Vault"]'))
      await pressPreviewScreenButton(() => findPreviewMenuItemByName('Work notes'))
      break
    // A made-up Markdown file opened on its own: the read-only strip, the File chip (and its menu), and Add to a Vault with
    // made-up vaults or none. Its Continue only says it's a preview.
    case 'single-file-open':
    case 'single-file-chip-menu':
    case 'single-file-add-to-vault':
    case 'single-file-add-to-vault-no-vault':
      if (previewVaultAdapter instanceof PapelizSingleFileReadOnlyVaultAdapter) await workspaceState.openVaultNote(previewVaultAdapter.singleFileVaultNoteRelativePath)
      if (workspaceEyePreviewerState === 'single-file-chip-menu') {
        await pressPreviewScreenButton(() => document.querySelector<HTMLElement>('header button[title="This file is open on its own, read only"]'))
      }
      if (workspaceEyePreviewerState === 'single-file-add-to-vault' || workspaceEyePreviewerState === 'single-file-add-to-vault-no-vault') {
        holdPreviewVaultSwitcher(workspaceEyePreviewerState === 'single-file-add-to-vault' ? 'rows' : 'no-rows')
        setOutsideStoreStateForPreview(usePapelizSingleFileAddToVaultRequestStore, { isSingleFileAddToVaultDialogShown: true })
        previewWindowClosers.push(() => usePapelizSingleFileAddToVaultRequestStore.getState().setSingleFileAddToVaultDialogShown(false))
      }
      break
    // Text files beside the notes: settings as JSON in front, the same with a mistake, plain text, one opening, and one that
    // couldn't be opened and is gone from the list.
    case 'text-file-json':
      await workspaceState.openVaultNote('settings.json')
      break
    case 'text-file-json-broken':
      await workspaceState.openVaultNote('Projects/beds.json')
      break
    case 'text-file-plain':
      await workspaceState.openVaultNote('shopping.txt')
      break
    case 'text-file-opening':
    case 'text-file-open-failed':
      await workspaceState.openVaultNote('shopping.txt')
      updatePreviewNote('shopping.txt', (loadedVaultNote) =>
        workspaceEyePreviewerState === 'text-file-opening'
          ? { ...loadedVaultNote, noteLoadState: 'loading' }
          : { ...loadedVaultNote, noteLoadState: 'load-failed', noteLoadErrorMessage: 'The file is no longer in the folder.' },
      )
      if (workspaceEyePreviewerState === 'text-file-open-failed') dropPreviewVaultTreeEntry('shopping.txt')
      break
    // A note that couldn't be opened and is gone from the list: no Try Again.
    case 'note-open-failed-gone':
      updateActivePreviewNote((loadedVaultNote) => ({ ...loadedVaultNote, noteLoadState: 'load-failed', noteLoadErrorMessage: 'The file is no longer in the folder.' }))
      dropPreviewVaultTreeEntry(papelizEyePreviewerActiveNoteRelativePath)
      break
    // Two notes named Inbox open side by side: each tab adds its folder.
    case 'tabs-same-title':
      await workspaceState.openVaultNote('Projects/Inbox.md')
      break
    // The vault switcher's menu with made-up vaults: as it opens, while its list is read, with every badge, and with Show
    // in Explorer under the open vault (Papeliz for Windows). A pick only says it's a preview.
    case 'switcher-menu':
    case 'switcher-menu-reading':
    case 'switcher-menu-badges':
    case 'switcher-show-in-explorer':
      holdPreviewVaultSwitcher(
        workspaceEyePreviewerState === 'switcher-menu-reading' ? 'reading' : workspaceEyePreviewerState === 'switcher-menu-badges' ? 'badges' : 'rows',
        workspaceEyePreviewerState === 'switcher-show-in-explorer',
      )
      await pressPreviewScreenButton(() => document.querySelector<HTMLElement>('button[title="Switch Vault"]'))
      break
    // The opening screen over the app, as it starts and as a vault opens; it stays until the next state.
    case 'opening-screen-starting':
    case 'opening-screen-vault':
      previewWindowClosers.push(showPreviewOpeningScreen(workspaceEyePreviewerState === 'opening-screen-starting' ? 'starting' : 'vault'))
      break
    // The file list's Import busy, as while an import runs.
    case 'file-list-import-running':
      setOutsideStoreStateForPreview(usePapelizVaultImportButtonPreviewStore, { isVaultImportRunningInPreview: true })
      break
    // Import from Template in the made-up vault, on the made-up gallery: its pages, Import into This Vault, its failure,
    // the files being written, and the template imported.
    case 'vault-templates-gallery':
    case 'vault-templates-import-into-vault':
    case 'vault-templates-import-failed':
    case 'vault-templates-importing':
    case 'vault-templates-imported':
    {
      const { holdPapelizTemplateGalleryVaultImportPreview } = await import('../template-gallery/papeliz-template-gallery-page-previewer-menu-items')
      const { returnPapelizTemplateGalleryPageToLive } = await import('../template-gallery/papeliz-template-gallery-page-preview-store')
      if (usePapelizWorkspaceStore.getState().openVault !== previewVault) break
      holdPapelizTemplateGalleryVaultImportPreview(workspaceEyePreviewerState.slice('vault-templates-'.length) as PapelizTemplateGalleryVaultImportPreviewLook)
      previewWindowClosers.push(returnPapelizTemplateGalleryPageToLive)
      setOutsideStoreStateForPreview(usePapelizVaultImportButtonPreviewStore, { isTemplateImportDialogShownInPreview: true })
      break
    }
    // The media window with pictures chosen (and a video link's notice), and with Adding… under way and its problem line.
    case 'window-media-pictures':
    case 'window-media-adding': {
      const { openPapelizNoteMediaWindow } = await import('../note-editor/papeliz-note-media-window')
      if (usePapelizWorkspaceStore.getState().openVault !== previewVault) break
      const isAddingLook = workspaceEyePreviewerState === 'window-media-adding'
      previewWindowClosers.push(
        openPapelizNoteMediaWindow({
          fromVaultNoteRelativePath: papelizEyePreviewerActiveNoteRelativePath,
          onMediaBlockAdd: () => showPreviewOnlyNotice('Nothing added: this is only a preview.'),
          focusAfterClose: () => undefined,
          mediaWindowPreview: {
            firstNoteMediaPictures: createPreviewMediaPictures(),
            firstMediaWindowNotice: isAddingLook ? null : 'That’s a video link. Adding videos from here comes in a later update.',
            firstMediaWindowProblem: isAddingLook ? 'raised-beds.png couldn’t be saved in the vault (the disk is full). Nothing went into the note yet.' : null,
            isAddingNoteMediaPicturesFirst: isAddingLook,
          },
        }),
      )
      break
    }
    // Settings › Logs while the log is read, and with nothing in it; the bell with nothing today. The log stays in memory.
    case 'settings-logs-reading':
    case 'settings-logs-empty':
      setOutsideStoreStateForPreview(usePapelizWorkspaceIssueLogStore, { workspaceIssueLogEntries: [], isWorkspaceIssueLogLoaded: workspaceEyePreviewerState === 'settings-logs-empty' })
      requestPapelizSettingsGearPage('logs')
      break
    case 'bell-nothing-today':
      setOutsideStoreStateForPreview(usePapelizWorkspaceIssueLogStore, { workspaceIssueLogEntries: [], isWorkspaceIssueLogLoaded: true })
      await pressPreviewScreenButton(() => document.querySelector<HTMLElement>('header button[aria-label^="Notifications"]'))
      break
    // The phone's More menu for a note whose folder is locked.
    case 'phone-more-menu-folder-locked':
      usePapelizWorkspaceStore.setState({ lockedVaultEntryRelativePaths: ['Projects'] })
      holdPreviewMobileLayout({ firstMobilePlace: 'note', firstMobileSettingsPage: null, firstMoreMenuLook: 'more-menu' })
      break
    // A notice in the catalogue's words, as if its action had run on the made-up vault.
    case 'notice-note-create-failed':
    case 'notice-note-open-failed':
    case 'notice-note-link-missing':
    case 'notice-note-copy-failed':
    case 'notice-note-paste-failed':
    case 'notice-note-move-failed':
    case 'notice-note-trash-failed':
    case 'notice-note-restore-failed':
    case 'notice-note-close-failed':
    case 'notice-note-tab-closed-elsewhere':
    case 'notice-notes-load-failed':
    case 'notice-folder-create-failed':
    case 'notice-files-imported':
    case 'notice-files-imported-some-skipped':
    case 'notice-no-files-to-import':
    case 'notice-import-failed':
    case 'notice-template-imported':
    case 'notice-three-at-once':
    case 'notice-show-in-folder-failed':
    case 'notice-copy-added-to-vault':
    case 'notice-no-folder-picked':
    case 'notice-folder-window-failed':
    case 'notice-vault-open-failed':
    case 'notice-sync-vault-downloaded':
    case 'notice-sync-turn-on-failed':
    case 'notice-sync-both-versions-kept':
    case 'notice-sync-edit-kept-over-delete':
    case 'notice-sync-moved-to-trash-elsewhere':
    case 'notice-sync-file-too-large':
    case 'notice-sync-vault-removed':
    case 'notice-sync-vault-remove-failed':
    case 'notice-sync-vault-unlocked':
    {
      const { showPapelizEyePreviewerNotice } = await import('./papeliz-eye-previewer-notices')
      if (usePapelizWorkspaceStore.getState().openVault !== previewVault) break
      showPapelizEyePreviewerNotice(workspaceEyePreviewerState.slice('notice-'.length) as PapelizEyePreviewerNoticeLook)
      break
    }
    case 'toast-info':
      // The words the file list uses after Move to Trash.
      workspaceState.showWorkspaceNotice('info', 'Moved “Inbox” to the trash.')
      break
    case 'toast-error':
      workspaceState.showWorkspaceNotice('error', describePapelizFailureCodeMessage('Couldn’t save the chat', 'Disk Full'))
      break
    case 'toast-error-try-again':
      workspaceState.showWorkspaceNotice('error', describePapelizFolderAccessOffReason('chooser-unavailable'), {
        workspaceNoticeActionLabel: 'Try Again',
        onWorkspaceNoticeAction: () => undefined,
      })
      break
    case 'focus-mode':
      workspaceState.setFocusModeOn(true)
      break
    case 'close-vault-question':
      workspaceState.setVaultCloseConfirmationShown(true)
      break
    case 'note-md-code':
    case 'note-md-view':
    case 'no-note-open':
    case 'many-notes-open':
    case 'vault-empty':
      break
  }
}
