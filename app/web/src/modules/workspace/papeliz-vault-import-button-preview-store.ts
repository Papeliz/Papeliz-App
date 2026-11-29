import { create } from 'zustand'

// The file list's Import button as the eye previewer (development builds only, papeliz-workspace-eye-previewer.ts) holds
// it: busy, as while an import runs, or with Import from Template open. Nothing else sets it, so outside development
// builds both stay false.
interface PapelizVaultImportButtonPreviewState {
  isVaultImportRunningInPreview: boolean
  isTemplateImportDialogShownInPreview: boolean
}

export const usePapelizVaultImportButtonPreviewStore = create<PapelizVaultImportButtonPreviewState>()(() => ({
  isVaultImportRunningInPreview: false,
  isTemplateImportDialogShownInPreview: false,
}))
