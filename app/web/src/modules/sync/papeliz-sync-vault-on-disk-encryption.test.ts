import { describe, expect, it } from 'vitest'
import { PapelizEndToEndEncryptingVaultAdapter } from '../vault/papeliz-end-to-end-vault-adapter'
import { PapelizInMemoryVaultAdapter } from '../vault/papeliz-in-memory-vault-adapter'
import type { PapelizVaultAdapter } from '../vault/papeliz-vault-adapter'
import { canPapelizSyncCarryNewVault } from '../workspace/papeliz-new-vault-form-rules'
import { createPapelizSyncFakeEngine } from './papeliz-sync-fake-engine'
import { describePapelizSyncActionFailureNow } from './papeliz-sync-screen-words'
import {
  canPapelizSyncCarryVaultAdapter,
  canPapelizSyncCarryVaultEncryptionKind,
  readPapelizSyncOpenVaultEncryptedOnDiskLine,
  readPapelizVaultEncryptionKindOnDisk,
  turnPapelizSyncOnForVault,
} from './papeliz-sync-vault-on-disk-encryption'

// A vault encrypted on disk (End-to-end) doesn't sync in this version: one rule for New Vault and
// Settings › Sync, the switch's line, and the app's one turn-on call refusing it before the engine hears.

// The rule looks only at the open vault's adapter: an End-to-end vault's is the encrypting one.
const encryptedVaultAdapter = Object.create(PapelizEndToEndEncryptingVaultAdapter.prototype) as PapelizVaultAdapter
const plainVaultAdapter = new PapelizInMemoryVaultAdapter([])

describe('Sync and a vault encrypted on disk', () => {
  it('carries a Standard vault and not an End-to-end one, by the same rule as New Vault', () => {
    expect(canPapelizSyncCarryVaultEncryptionKind('standard')).toBe(true)
    expect(canPapelizSyncCarryVaultEncryptionKind('end-to-end')).toBe(false)
    expect(canPapelizSyncCarryNewVault('standard')).toBe(canPapelizSyncCarryVaultEncryptionKind('standard'))
    expect(canPapelizSyncCarryNewVault('end-to-end')).toBe(canPapelizSyncCarryVaultEncryptionKind('end-to-end'))
    expect(readPapelizVaultEncryptionKindOnDisk(plainVaultAdapter)).toBe('standard')
    expect(readPapelizVaultEncryptionKindOnDisk(encryptedVaultAdapter)).toBe('end-to-end')
    expect(canPapelizSyncCarryVaultAdapter(plainVaultAdapter)).toBe(true)
    expect(canPapelizSyncCarryVaultAdapter(encryptedVaultAdapter)).toBe(false)
  })

  it('keeps the switch off with New Vault’s words, and says when one stopped syncing after it was encrypted', () => {
    const encryptedOpenVault = { papelizVaultId: 'vault-a', papelizVaultAdapter: encryptedVaultAdapter }
    expect(readPapelizSyncOpenVaultEncryptedOnDiskLine({ papelizVaultId: 'vault-a', papelizVaultAdapter: plainVaultAdapter }, [])).toBeNull()
    expect(readPapelizSyncOpenVaultEncryptedOnDiskLine(encryptedOpenVault, [{ papelizVaultId: 'vault-b' }])).toBe('Sync doesn’t carry vaults encrypted on this device yet.')
    expect(readPapelizSyncOpenVaultEncryptedOnDiskLine(encryptedOpenVault, [{ papelizVaultId: 'vault-a' }])).toBe(
      'Sync doesn’t carry vaults encrypted on this device yet, so it no longer syncs here. Its synced copy stays as it was.',
    )
  })

  it('refuses to turn Sync on for one, without asking the engine, and turns it on for a Standard one', async () => {
    const papelizSyncFakeEngine = createPapelizSyncFakeEngine({ fakeEngineScenario: 'nothing-synced-yet' })
    for (const syncVaultEncryptionChoice of [{ syncVaultEncryptionKind: 'standard' }, { syncVaultEncryptionKind: 'end-to-end', syncVaultPassphrase: 'maple river cloud lantern' }] as const) {
      const refusedOutcome = await turnPapelizSyncOnForVault(papelizSyncFakeEngine, { papelizVaultId: 'vault-a', papelizVaultAdapter: encryptedVaultAdapter }, syncVaultEncryptionChoice)
      expect(refusedOutcome).toMatchObject({ syncActionOutcome: 'failed', syncActionFailureKind: 'vault-encrypted-on-disk' })
      if (refusedOutcome.syncActionOutcome === 'failed') expect(describePapelizSyncActionFailureNow(refusedOutcome)).toBe('Sync doesn’t carry vaults encrypted on this device yet.')
    }
    expect(papelizSyncFakeEngine.fakeEngineCallNames).not.toContain('turnSyncOnForVault')
    expect(papelizSyncFakeEngine.getSyncEngineSnapshot().syncLocalVaults).toEqual([])
    expect(await turnPapelizSyncOnForVault(papelizSyncFakeEngine, { papelizVaultId: 'vault-a', papelizVaultAdapter: plainVaultAdapter }, { syncVaultEncryptionKind: 'standard' })).toMatchObject({
      syncActionOutcome: 'done',
    })
    expect(papelizSyncFakeEngine.fakeEngineCallNames).toContain('turnSyncOnForVault')
  })
})
