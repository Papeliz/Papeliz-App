import { create } from 'zustand'

// Sync's dialogs past their first step, as the eye previewer (development builds only, papeliz-workspace-eye-previewer.ts)
// holds them on its made-up engine: the step each dialog opens on, and where its action stands. Nothing else sets it, so
// outside development builds it stays null and every dialog opens on its first step.
export interface PapelizSyncDialogPreview {
  firstSyncSetUpStepKind: 'encryption-kind' | 'vault-passphrase' | 'first-transfer' | 'new-vault-passphrase' | 'vault-passphrase-changed' | null
  firstSyncSetUpActionLook: 'running' | 'failed' | 'fresh-sign-in-needed' | null
  firstSyncSetUpFailureWords: string | null
  isEndToEndChosenFirst: boolean
  firstChangeEncryptionDialogStep: 'what-happens' | 'passphrase' | 'syncing-again' | null
  firstChangeEncryptionRunLook: 'deleting-synced-copy' | 'turning-sync-on' | 'changed' | 'failed' | 'fresh-sign-in-needed' | null
  firstChangeEncryptionFailureWords: string | null
  // The failure's kind, for the refusal of a vault encrypted on disk; left out for any other.
  firstChangeEncryptionFailureKind?: 'vault-encrypted-on-disk'
  isMissingFilesDeleteConfirmShownFirst: boolean
  isMissingFilesChoiceRunningFirst: boolean
  firstMissingFilesChoiceFailureWords: string | null
}

interface PapelizSyncDialogPreviewState {
  heldSyncDialogPreview: PapelizSyncDialogPreview | null
}

export const usePapelizSyncDialogPreviewStore = create<PapelizSyncDialogPreviewState>()(() => ({
  heldSyncDialogPreview: null,
}))

export function readPapelizHeldSyncDialogPreview(): PapelizSyncDialogPreview | null {
  return usePapelizSyncDialogPreviewStore.getState().heldSyncDialogPreview
}
