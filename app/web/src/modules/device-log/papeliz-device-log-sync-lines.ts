import type { PapelizSyncHeldFileDamageKind, PapelizSyncHeldFileEvent } from '../sync/papeliz-sync-engine-contract'
import { writePapelizDeviceLogLine } from './papeliz-device-log'
import { describePapelizVaultFileForDeviceLog, type PapelizDeviceLogKind } from './papeliz-device-log-lines'

// Sync's lines in the device log: its problems, and the files it held as damaged or emptied, restored or
// kept. A held file is named by its vault's name, as the workspace last had it open here
// (papeliz-device-log-workspace-watch.ts keeps the names), and its path.

const papelizVaultDisplayNamesById = new Map<string, string>()

export function rememberPapelizVaultDisplayNameForDeviceLog(papelizVaultId: string, papelizVaultDisplayName: string): void {
  papelizVaultDisplayNamesById.set(papelizVaultId, papelizVaultDisplayName)
}

const papelizSyncHeldFileDamageWords: Record<PapelizSyncHeldFileDamageKind, string> = {
  'zero-filled': 'every byte of it is zero while its synced version had content, as a power cut just after a save can leave it',
  emptied: 'it is empty while its synced version had content, and Papeliz didn’t empty it in this run',
}

export function describePapelizSyncHeldFileEventForDeviceLog(
  syncHeldFileEvent: PapelizSyncHeldFileEvent,
  vaultDisplayName: string,
): { deviceLogKind: PapelizDeviceLogKind; deviceLogWords: string } {
  const heldVaultFileWords = describePapelizVaultFileForDeviceLog(vaultDisplayName, syncHeldFileEvent.vaultFileRelativePath)
  const damageWords = papelizSyncHeldFileDamageWords[syncHeldFileEvent.syncHeldFileDamageKind]
  if (syncHeldFileEvent.syncHeldFileEventKind === 'file-held') {
    return { deviceLogKind: 'sync-file-held', deviceLogWords: `${heldVaultFileWords}: held, not uploaded: ${damageWords}.` }
  }
  switch (syncHeldFileEvent.syncHeldFileOutcome) {
    case 'restored':
      return { deviceLogKind: 'sync-file-restored', deviceLogWords: `${heldVaultFileWords}: its synced version was brought back.` }
    case 'kept-as-it-is':
      return { deviceLogKind: 'sync-file-kept', deviceLogWords: `${heldVaultFileWords}: kept as it is (${syncHeldFileEvent.syncHeldFileDamageKind}), so it syncs.` }
    case 'changed-again':
      return { deviceLogKind: 'sync-file-let-go', deviceLogWords: `${heldVaultFileWords}: no longer held; it changed again, and syncs as any change.` }
    case 'replaced-by-newer-version':
      return { deviceLogKind: 'sync-file-let-go', deviceLogWords: `${heldVaultFileWords}: no longer held; another device's newer version replaced it here.` }
    case 'deleted-on-another-device':
      return { deviceLogKind: 'sync-file-let-go', deviceLogWords: `${heldVaultFileWords}: no longer held; another device deleted it, so it went to this vault's trash.` }
  }
}

export function writePapelizSyncHeldFileEventToDeviceLog(syncHeldFileEvent: PapelizSyncHeldFileEvent): void {
  const vaultDisplayName = papelizVaultDisplayNamesById.get(syncHeldFileEvent.papelizVaultId) ?? 'a vault not open here'
  const { deviceLogKind, deviceLogWords } = describePapelizSyncHeldFileEventForDeviceLog(syncHeldFileEvent, vaultDisplayName)
  writePapelizDeviceLogLine(deviceLogKind, deviceLogWords)
}

// The engine's own problem report: the console has it too.
export function writePapelizSyncEngineProblemToDeviceLog(syncEngineProblemDescription: string): void {
  writePapelizDeviceLogLine('sync-problem', syncEngineProblemDescription)
}
