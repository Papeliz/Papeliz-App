import { usePapelizWorkspaceStore } from '../workspace/papeliz-workspace-store'
import type { PapelizAssistantMode } from './papeliz-assistant-run-options-store'

// A file opened on its own is read only until it's added to a vault: the Assistant answers about it in Ask,
// Plan and Write wait (greyed, saying why), and its chat isn't saved, since chats live in a vault's
// `.csessions` folder. The mode picked for vaults is kept as it was, for the next vault.

export const papelizAssistantSingleFileHintText = 'Answers from this file and never changes it. Add this file to a vault to plan or write.'
export const papelizAssistantSingleFileWaitingModeTitle = 'Add this file to a vault to plan or write.'

export function isPapelizAssistantOnSingleFile(): boolean {
  return usePapelizWorkspaceStore.getState().openVault?.papelizVaultAdapter.papelizVaultKind === 'single-file-read-only'
}

export function usePapelizAssistantOnSingleFile(): boolean {
  return usePapelizWorkspaceStore((workspaceState) => workspaceState.openVault?.papelizVaultAdapter.papelizVaultKind === 'single-file-read-only')
}

// The mode a message runs in: Ask on a file opened on its own, the mode picked otherwise.
export function readPapelizAssistantModeShown(assistantModePicked: PapelizAssistantMode, isAssistantOnSingleFile: boolean): PapelizAssistantMode {
  return isAssistantOnSingleFile ? 'ask' : assistantModePicked
}
