import { create } from 'zustand'

// Add to a Vault…, for a file opened on its own, read only (papeliz-single-file-add-to-vault-dialog.tsx). The strip
// under its tab, its tab's lock, the File chip and the notice shown when it's typed into all ask for it here.

interface PapelizSingleFileAddToVaultRequestState {
  isSingleFileAddToVaultDialogShown: boolean
  setSingleFileAddToVaultDialogShown: (isSingleFileAddToVaultDialogShown: boolean) => void
}

export const usePapelizSingleFileAddToVaultRequestStore = create<PapelizSingleFileAddToVaultRequestState>()((setRequestState) => ({
  isSingleFileAddToVaultDialogShown: false,
  setSingleFileAddToVaultDialogShown: (isSingleFileAddToVaultDialogShown) => setRequestState({ isSingleFileAddToVaultDialogShown }),
}))

export function requestPapelizSingleFileAddToVault(): void {
  usePapelizSingleFileAddToVaultRequestStore.getState().setSingleFileAddToVaultDialogShown(true)
}
