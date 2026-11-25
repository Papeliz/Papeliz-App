import { describe, expect, it } from 'vitest'
import { describePapelizSyncHeldFileEventForDeviceLog } from './papeliz-device-log-sync-lines'

describe('Papeliz device log: Sync’s held files', () => {
  it('names a held file by its vault and path, and says why it was held', () => {
    expect(
      describePapelizSyncHeldFileEventForDeviceLog(
        { syncHeldFileEventKind: 'file-held', papelizVaultId: 'garden-vault', vaultFileRelativePath: 'notes/Plan.md', syncHeldFileDamageKind: 'zero-filled' },
        'Garden',
      ),
    ).toEqual({
      deviceLogKind: 'sync-file-held',
      deviceLogWords: 'Vault “Garden”, notes/Plan.md: held, not uploaded: every byte of it is zero while its synced version had content, as a power cut just after a save can leave it.',
    })
  })

  it('logs a restore, a keep and a hold another device settled, each by its own kind', () => {
    const letGoEvent = (syncHeldFileOutcome: 'restored' | 'kept-as-it-is' | 'replaced-by-newer-version') =>
      describePapelizSyncHeldFileEventForDeviceLog(
        { syncHeldFileEventKind: 'held-file-let-go', papelizVaultId: 'garden-vault', vaultFileRelativePath: 'Plan.md', syncHeldFileDamageKind: 'emptied', syncHeldFileOutcome },
        'Garden',
      ).deviceLogKind
    expect(letGoEvent('restored')).toBe('sync-file-restored')
    expect(letGoEvent('kept-as-it-is')).toBe('sync-file-kept')
    expect(letGoEvent('replaced-by-newer-version')).toBe('sync-file-let-go')
  })
})
