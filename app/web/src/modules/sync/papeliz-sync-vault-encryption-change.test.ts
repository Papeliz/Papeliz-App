import { describe, expect, it } from 'vitest'
import { PapelizEndToEndEncryptingVaultAdapter } from '../vault/papeliz-end-to-end-vault-adapter'
import { PapelizInMemoryVaultAdapter } from '../vault/papeliz-in-memory-vault-adapter'
import type { PapelizVaultAdapter } from '../vault/papeliz-vault-adapter'
import { createPapelizSyncFakeEngine, type PapelizSyncFakeEngine } from './papeliz-sync-fake-engine'
import { turnPapelizSyncOnForNewVaultWhenWaiting, waitToTurnPapelizSyncOnForNewVault } from './papeliz-sync-new-vault-turn-on'
import {
  changePapelizSyncVaultEncryption,
  readPapelizSyncVaultOtherEncryptionKind,
  turnPapelizSyncOnAgainWithOtherEncryption,
  type PapelizSyncVaultEncryptionChangeStep,
} from './papeliz-sync-vault-encryption-change'

// Change Encryption, against the fake engine: the synced copy deleted, then Sync on again with the
// other kind; where it stops when a step fails, and Try Again's second step alone. Then New Vault's
// "Sync This Vault", turned on once the new vault is attached.

const goodTestPassphrase = 'maple river cloud lantern'

// Deleting the synced copy needs a sign-in from the last 10 minutes; the fake starts with one from two
// hours ago.
async function signInFreshlyToFakeEngine(papelizSyncFakeEngine: PapelizSyncFakeEngine): Promise<void> {
  const syncSignInAttempt = papelizSyncFakeEngine.startSyncSignIn({ papelizSyncStoragePlaceForNewAccount: null })
  papelizSyncFakeEngine.finishFakeSyncSignIn()
  await syncSignInAttempt.syncSignInOutcome
}

// The open vault the tests change, kept Standard on disk; and one kept End-to-end, whose encrypting
// adapter is all Sync's rule looks at.
const testNotesOpenVault = { papelizVaultId: 'vault-notes', papelizVaultAdapter: new PapelizInMemoryVaultAdapter([]) }
const testEncryptedNotesOpenVault = { papelizVaultId: 'vault-notes', papelizVaultAdapter: Object.create(PapelizEndToEndEncryptingVaultAdapter.prototype) as PapelizVaultAdapter }

async function turnTestVaultSyncOnAsStandard(papelizSyncFakeEngine: PapelizSyncFakeEngine): Promise<string> {
  const syncTurnOnOutcome = await papelizSyncFakeEngine.turnSyncOnForVault('vault-notes', { syncVaultEncryptionKind: 'standard' })
  if (syncTurnOnOutcome.syncActionOutcome !== 'done') throw new Error('Sync didn’t turn on for the test vault.')
  return syncTurnOnOutcome.syncActionDoneValue.papelizSyncVaultId
}

function readTestVaultEncryptionKind(papelizSyncFakeEngine: PapelizSyncFakeEngine) {
  return papelizSyncFakeEngine.getSyncEngineSnapshot().syncLocalVaults.find((syncLocalVault) => syncLocalVault.papelizVaultId === 'vault-notes')?.syncVaultEncryptionKind
}

describe('Change Encryption', () => {
  it('names the other kind', () => {
    expect(readPapelizSyncVaultOtherEncryptionKind('standard')).toBe('end-to-end')
    expect(readPapelizSyncVaultOtherEncryptionKind('end-to-end')).toBe('standard')
  })

  it('deletes the synced copy, then turns Sync on again End-to-end with the passphrase', async () => {
    const papelizSyncFakeEngine = createPapelizSyncFakeEngine({ fakeEngineScenario: 'nothing-synced-yet' })
    const papelizSyncVaultId = await turnTestVaultSyncOnAsStandard(papelizSyncFakeEngine)
    await signInFreshlyToFakeEngine(papelizSyncFakeEngine)
    papelizSyncFakeEngine.fakeEngineCallNames.length = 0
    const changeSteps: PapelizSyncVaultEncryptionChangeStep[] = []
    const syncVaultEncryptionChangeOutcome = await changePapelizSyncVaultEncryption(
      papelizSyncFakeEngine,
      { syncedOpenVault: testNotesOpenVault, papelizSyncVaultId, newSyncVaultEncryptionChoice: { syncVaultEncryptionKind: 'end-to-end', syncVaultPassphrase: goodTestPassphrase } },
      (changeStep) => changeSteps.push(changeStep),
    )
    expect(syncVaultEncryptionChangeOutcome.syncVaultEncryptionChangeOutcome).toBe('changed')
    expect(changeSteps).toEqual(['deleting-synced-copy', 'turning-sync-on'])
    expect(papelizSyncFakeEngine.fakeEngineCallNames).toEqual(['deleteSyncedVaultFromAccount', 'turnSyncOnForVault'])
    expect(papelizSyncFakeEngine.fakeTurnedOnSyncVaultEncryptionChoices.at(-1)).toEqual({
      papelizVaultId: 'vault-notes',
      syncVaultEncryptionChoice: { syncVaultEncryptionKind: 'end-to-end', syncVaultPassphrase: goodTestPassphrase },
    })
    expect(readTestVaultEncryptionKind(papelizSyncFakeEngine)).toBe('end-to-end')
  })

  it('changes nothing when the synced copy can’t be deleted', async () => {
    const papelizSyncFakeEngine = createPapelizSyncFakeEngine({ fakeEngineScenario: 'nothing-synced-yet' })
    const papelizSyncVaultId = await turnTestVaultSyncOnAsStandard(papelizSyncFakeEngine)
    await papelizSyncFakeEngine.signOutOfSync()
    papelizSyncFakeEngine.fakeEngineCallNames.length = 0
    const syncVaultEncryptionChangeOutcome = await changePapelizSyncVaultEncryption(
      papelizSyncFakeEngine,
      { syncedOpenVault: testNotesOpenVault, papelizSyncVaultId, newSyncVaultEncryptionChoice: { syncVaultEncryptionKind: 'end-to-end', syncVaultPassphrase: goodTestPassphrase } },
      () => undefined,
    )
    expect(syncVaultEncryptionChangeOutcome).toMatchObject({
      syncVaultEncryptionChangeOutcome: 'failed',
      failedSyncVaultEncryptionChangeStep: 'deleting-synced-copy',
      failedSyncActionOutcome: { syncActionFailureKind: 'signed-out' },
    })
    expect(papelizSyncFakeEngine.fakeEngineCallNames).toEqual(['deleteSyncedVaultFromAccount'])
  })

  it('stops before anything changes when the sign-in isn’t recent, and goes through once signed in again', async () => {
    const papelizSyncFakeEngine = createPapelizSyncFakeEngine({ fakeEngineScenario: 'nothing-synced-yet' })
    const papelizSyncVaultId = await turnTestVaultSyncOnAsStandard(papelizSyncFakeEngine)
    const changeToEndToEnd = () =>
      changePapelizSyncVaultEncryption(
        papelizSyncFakeEngine,
        { syncedOpenVault: testNotesOpenVault, papelizSyncVaultId, newSyncVaultEncryptionChoice: { syncVaultEncryptionKind: 'end-to-end', syncVaultPassphrase: goodTestPassphrase } },
        () => undefined,
      )
    expect(await changeToEndToEnd()).toMatchObject({
      syncVaultEncryptionChangeOutcome: 'failed',
      failedSyncVaultEncryptionChangeStep: 'deleting-synced-copy',
      failedSyncActionOutcome: { syncActionFailureKind: 'fresh-sign-in-required' },
    })
    expect(readTestVaultEncryptionKind(papelizSyncFakeEngine)).toBe('standard')
    await signInFreshlyToFakeEngine(papelizSyncFakeEngine)
    expect((await changeToEndToEnd()).syncVaultEncryptionChangeOutcome).toBe('changed')
    expect(readTestVaultEncryptionKind(papelizSyncFakeEngine)).toBe('end-to-end')
  })

  it('stops before deleting anything for a vault encrypted on disk, which Sync couldn’t turn on for again', async () => {
    const papelizSyncFakeEngine = createPapelizSyncFakeEngine({ fakeEngineScenario: 'nothing-synced-yet' })
    const papelizSyncVaultId = await turnTestVaultSyncOnAsStandard(papelizSyncFakeEngine)
    await signInFreshlyToFakeEngine(papelizSyncFakeEngine)
    papelizSyncFakeEngine.fakeEngineCallNames.length = 0
    const changeSteps: PapelizSyncVaultEncryptionChangeStep[] = []
    const syncVaultEncryptionChangeOutcome = await changePapelizSyncVaultEncryption(
      papelizSyncFakeEngine,
      { syncedOpenVault: testEncryptedNotesOpenVault, papelizSyncVaultId, newSyncVaultEncryptionChoice: { syncVaultEncryptionKind: 'end-to-end', syncVaultPassphrase: goodTestPassphrase } },
      (changeStep) => changeSteps.push(changeStep),
    )
    expect(syncVaultEncryptionChangeOutcome).toMatchObject({
      syncVaultEncryptionChangeOutcome: 'failed',
      failedSyncVaultEncryptionChangeStep: 'deleting-synced-copy',
      failedSyncActionOutcome: { syncActionFailureKind: 'vault-encrypted-on-disk' },
    })
    expect(changeSteps).toEqual([])
    expect(papelizSyncFakeEngine.fakeEngineCallNames).toEqual([])
    expect(readTestVaultEncryptionKind(papelizSyncFakeEngine)).toBe('standard')
    // Try Again's second step alone refuses it too.
    expect(
      await turnPapelizSyncOnAgainWithOtherEncryption(papelizSyncFakeEngine, testEncryptedNotesOpenVault, { syncVaultEncryptionKind: 'standard' }, () => undefined),
    ).toMatchObject({ syncVaultEncryptionChangeOutcome: 'failed', failedSyncActionOutcome: { syncActionFailureKind: 'vault-encrypted-on-disk' } })
    expect(papelizSyncFakeEngine.fakeEngineCallNames).toEqual([])
  })

  it('says where it stopped when Sync doesn’t turn on again, and Try Again runs only that step', async () => {
    const papelizSyncFakeEngine = createPapelizSyncFakeEngine({ fakeEngineScenario: 'nothing-synced-yet' })
    const papelizSyncVaultId = await turnTestVaultSyncOnAsStandard(papelizSyncFakeEngine)
    await signInFreshlyToFakeEngine(papelizSyncFakeEngine)
    const syncVaultEncryptionChangeOutcome = await changePapelizSyncVaultEncryption(
      papelizSyncFakeEngine,
      { syncedOpenVault: testNotesOpenVault, papelizSyncVaultId, newSyncVaultEncryptionChoice: { syncVaultEncryptionKind: 'end-to-end', syncVaultPassphrase: 'too short' } },
      () => undefined,
    )
    expect(syncVaultEncryptionChangeOutcome).toMatchObject({
      syncVaultEncryptionChangeOutcome: 'failed',
      failedSyncVaultEncryptionChangeStep: 'turning-sync-on',
      failedSyncActionOutcome: { syncActionFailureKind: 'passphrase-too-short' },
    })
    // The synced copy is gone, so the vault doesn't sync until Sync is on again.
    expect(readTestVaultEncryptionKind(papelizSyncFakeEngine)).toBeUndefined()
    papelizSyncFakeEngine.fakeEngineCallNames.length = 0
    const retriedChangeOutcome = await turnPapelizSyncOnAgainWithOtherEncryption(
      papelizSyncFakeEngine,
      testNotesOpenVault,
      { syncVaultEncryptionKind: 'end-to-end', syncVaultPassphrase: goodTestPassphrase },
      () => undefined,
    )
    expect(retriedChangeOutcome.syncVaultEncryptionChangeOutcome).toBe('changed')
    expect(papelizSyncFakeEngine.fakeEngineCallNames).toEqual(['turnSyncOnForVault'])
    expect(readTestVaultEncryptionKind(papelizSyncFakeEngine)).toBe('end-to-end')
  })

  it('goes back to Standard with no passphrase', async () => {
    const papelizSyncFakeEngine = createPapelizSyncFakeEngine({ fakeEngineScenario: 'nothing-synced-yet' })
    const endToEndTurnOnOutcome = await papelizSyncFakeEngine.turnSyncOnForVault('vault-notes', { syncVaultEncryptionKind: 'end-to-end', syncVaultPassphrase: goodTestPassphrase })
    if (endToEndTurnOnOutcome.syncActionOutcome !== 'done') throw new Error('Sync didn’t turn on for the test vault.')
    await signInFreshlyToFakeEngine(papelizSyncFakeEngine)
    const syncVaultEncryptionChangeOutcome = await changePapelizSyncVaultEncryption(
      papelizSyncFakeEngine,
      { syncedOpenVault: testNotesOpenVault, papelizSyncVaultId: endToEndTurnOnOutcome.syncActionDoneValue.papelizSyncVaultId, newSyncVaultEncryptionChoice: { syncVaultEncryptionKind: 'standard' } },
      () => undefined,
    )
    expect(syncVaultEncryptionChangeOutcome.syncVaultEncryptionChangeOutcome).toBe('changed')
    expect(readTestVaultEncryptionKind(papelizSyncFakeEngine)).toBe('standard')
  })
})

describe('New Vault’s "Sync This Vault"', () => {
  it('turns Sync on once, with the kind picked, when the new vault is attached', async () => {
    const papelizSyncFakeEngine = createPapelizSyncFakeEngine({ fakeEngineScenario: 'nothing-synced-yet' })
    waitToTurnPapelizSyncOnForNewVault('vault-new', { syncVaultEncryptionKind: 'end-to-end', syncVaultPassphrase: goodTestPassphrase })
    expect(turnPapelizSyncOnForNewVaultWhenWaiting(papelizSyncFakeEngine, { papelizVaultId: 'vault-other', papelizVaultAdapter: new PapelizInMemoryVaultAdapter([]) })).toBeNull()
    const newVaultSyncTurnOnOutcome = await turnPapelizSyncOnForNewVaultWhenWaiting(papelizSyncFakeEngine, { papelizVaultId: 'vault-new', papelizVaultAdapter: new PapelizInMemoryVaultAdapter([]) })
    expect(newVaultSyncTurnOnOutcome?.syncActionOutcome).toBe('done')
    expect(papelizSyncFakeEngine.fakeTurnedOnSyncVaultEncryptionChoices).toEqual([
      { papelizVaultId: 'vault-new', syncVaultEncryptionChoice: { syncVaultEncryptionKind: 'end-to-end', syncVaultPassphrase: goodTestPassphrase } },
    ])
    // Taken once: attaching the vault again turns nothing on.
    expect(turnPapelizSyncOnForNewVaultWhenWaiting(papelizSyncFakeEngine, { papelizVaultId: 'vault-new', papelizVaultAdapter: new PapelizInMemoryVaultAdapter([]) })).toBeNull()
  })

  it('refuses a new vault encrypted on disk without asking the engine, and takes it once', async () => {
    const papelizSyncFakeEngine = createPapelizSyncFakeEngine({ fakeEngineScenario: 'nothing-synced-yet' })
    const encryptedNewOpenVault = { papelizVaultId: 'vault-new-encrypted', papelizVaultAdapter: Object.create(PapelizEndToEndEncryptingVaultAdapter.prototype) as PapelizVaultAdapter }
    waitToTurnPapelizSyncOnForNewVault('vault-new-encrypted', { syncVaultEncryptionKind: 'standard' })
    expect(await turnPapelizSyncOnForNewVaultWhenWaiting(papelizSyncFakeEngine, encryptedNewOpenVault)).toMatchObject({
      syncActionOutcome: 'failed',
      syncActionFailureKind: 'vault-encrypted-on-disk',
    })
    expect(papelizSyncFakeEngine.fakeEngineCallNames).not.toContain('turnSyncOnForVault')
    expect(turnPapelizSyncOnForNewVaultWhenWaiting(papelizSyncFakeEngine, encryptedNewOpenVault)).toBeNull()
  })
})
