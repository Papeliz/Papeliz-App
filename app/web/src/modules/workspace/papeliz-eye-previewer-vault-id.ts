// The eye previewer's made-up vaults (papeliz-workspace-eye-previewer.ts) carry IDs that start so, so the app keeps
// them to memory: nothing in them is watched on disk, and no recovery copy of their notes is kept in this browser.
export const papelizEyePreviewerVaultIdPrefix = 'papeliz-workspace-eye-previewer-vault-'

export function isPapelizEyePreviewerVaultId(papelizVaultId: string): boolean {
  return papelizVaultId.startsWith(papelizEyePreviewerVaultIdPrefix)
}
