import { isPapelizEndToEndVaultAdapter } from '../vault/papeliz-vault-encryption'
import type { usePapelizWorkspaceStore } from '../workspace/papeliz-workspace-store'
import { writePapelizDeviceLogLine } from './papeliz-device-log'
import { describePapelizVaultFileForDeviceLog } from './papeliz-device-log-lines'
import { rememberPapelizVaultDisplayNameForDeviceLog } from './papeliz-device-log-sync-lines'
import { readPapelizPreviousRunStopOnce } from './papeliz-previous-run-stop'

type PapelizWorkspaceStore = typeof usePapelizWorkspaceStore
type PapelizWorkspaceStoreState = ReturnType<PapelizWorkspaceStore['getState']>

export function describePapelizVaultDisplayNameForDeviceLog(openVault: NonNullable<PapelizWorkspaceStoreState['openVault']>): string {
  return isPapelizEndToEndVaultAdapter(openVault.papelizVaultAdapter) ? 'End-to-end vault' : openVault.papelizVaultDisplayName
}

// Started once with the workspace: notices how Papeliz stopped last time (and, in a browser, starts this
// tab's running mark), and writes a line to the device log when a note's save fails. The line names the
// vault, the note's path and the failure's words, never the note's text. For an End-to-end vault, the
// vault display name and exact note path are omitted from persisted log lines.
export function startPapelizDeviceLogWorkspaceWatch(workspaceStore: PapelizWorkspaceStore): void {
  if (typeof window === 'undefined') return
  void readPapelizPreviousRunStopOnce().catch(() => undefined)
  workspaceStore.subscribe((workspaceState, previousWorkspaceState) => {
    // Sync's lines name a held file's vault by the name it was open under here.
    const openVault = workspaceState.openVault
    if (openVault && openVault !== previousWorkspaceState.openVault) {
      rememberPapelizVaultDisplayNameForDeviceLog(openVault.papelizVaultId, describePapelizVaultDisplayNameForDeviceLog(openVault))
    }
    for (const failedSaveWords of listPapelizNoteSavesFailedSince(previousWorkspaceState, workspaceState)) writePapelizDeviceLogLine('save-failed', failedSaveWords)
  })
}

// The notes whose save failed in this change of the workspace, as the log names them.
export function listPapelizNoteSavesFailedSince(
  previousWorkspaceState: Pick<PapelizWorkspaceStoreState, 'loadedVaultNotesByRelativePath'>,
  workspaceState: Pick<PapelizWorkspaceStoreState, 'loadedVaultNotesByRelativePath' | 'openVault'>,
): string[] {
  if (workspaceState.loadedVaultNotesByRelativePath === previousWorkspaceState.loadedVaultNotesByRelativePath) return []
  const isOpenVaultEndToEnd = workspaceState.openVault !== null && isPapelizEndToEndVaultAdapter(workspaceState.openVault.papelizVaultAdapter)
  const vaultDisplayName = workspaceState.openVault?.papelizVaultDisplayName ?? 'no vault'
  const failedSaveWords: string[] = []
  for (const [vaultNoteRelativePath, loadedVaultNote] of Object.entries(workspaceState.loadedVaultNotesByRelativePath)) {
    if (loadedVaultNote.noteSaveState !== 'save-failed') continue
    if (previousWorkspaceState.loadedVaultNotesByRelativePath[vaultNoteRelativePath]?.noteSaveState === 'save-failed') continue
    const failedSaveLocationWords = isOpenVaultEndToEnd
      ? 'End-to-end vault, [redacted path]'
      : describePapelizVaultFileForDeviceLog(vaultDisplayName, vaultNoteRelativePath)
    failedSaveWords.push(`${failedSaveLocationWords}: ${loadedVaultNote.noteSaveErrorMessage ?? 'no reason given'}`)
  }
  return failedSaveWords
}
