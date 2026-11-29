import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { usePapelizSyncEngineStore } from '../sync/papeliz-sync-engine-store'
import { createPapelizSyncFakeEngine } from '../sync/papeliz-sync-fake-engine'
import { createPapelizSyncLocalVaultFiles } from '../sync/papeliz-sync-local-vault-files'
import {
  papelizSyncTurnOffBeforeOnDiskEncryptionNoticeWords,
  turnPapelizSyncOffBeforeEncryptingVaultOnDisk,
} from '../sync/papeliz-sync-vault-on-disk-encryption'
import { PapelizInMemoryVaultAdapter } from '../vault/papeliz-in-memory-vault-adapter'
import {
  PapelizVaultEncryptionChangeDialog,
  runPapelizVaultEncryptionKindChangeWithSyncTurnOff,
  type PapelizVaultEncryptionChange,
} from './papeliz-vault-encryption-change-dialog'

// Encrypting an already-synced vault on disk turns Sync off first so local Sync state is cleared,
// fails safely when turning Sync off fails, and explains what happens to Sync in the dialog.

const testVaultId = 'synced-on-disk-change-vault'
const testVaultPassphrase = 'maple river cloud lantern'

afterEach(() => {
  vi.restoreAllMocks()
  usePapelizSyncEngineStore.setState({ papelizSyncEngine: null, syncEngineLoadState: 'not-loaded' })
})

function attachSyncedVaultToFakeEngine(papelizVaultId: string) {
  const papelizSyncFakeEngine = createPapelizSyncFakeEngine({ fakeEngineScenario: 'on' })
  papelizSyncFakeEngine.attachSyncToOpenVault({
    papelizVaultId,
    papelizVaultKind: 'browser-vault-in-opfs',
    papelizVaultDisplayName: 'My Notes',
    syncLocalVaultFiles: createPapelizSyncLocalVaultFiles(new PapelizInMemoryVaultAdapter([])),
  })
  return papelizSyncFakeEngine
}

describe('turning Sync off before encrypting a vault on disk', () => {
  it('calls turnSyncOffForVault before running on-disk End-to-End encryption and removes the local Sync link', async () => {
    const papelizSyncFakeEngine = attachSyncedVaultToFakeEngine(testVaultId)
    usePapelizSyncEngineStore.setState({ papelizSyncEngine: papelizSyncFakeEngine, syncEngineLoadState: 'in-this-build' })

    const callOrder: string[] = []
    const originalTurnSyncOff = papelizSyncFakeEngine.turnSyncOffForVault.bind(papelizSyncFakeEngine)
    vi.spyOn(papelizSyncFakeEngine, 'turnSyncOffForVault').mockImplementation(async (papelizVaultId) => {
      callOrder.push(`turnSyncOffForVault:${papelizVaultId}`)
      return originalTurnSyncOff(papelizVaultId)
    })

    const kindChangeResult = await runPapelizVaultEncryptionKindChangeWithSyncTurnOff(
      {
        papelizVaultId: testVaultId,
        papelizVaultDisplayName: 'My Notes',
        vaultEncryptionKindChangeDirection: 'to-end-to-end',
        vaultPassphrase: testVaultPassphrase,
      },
      {
        turnSyncOffBeforeEncryptingVaultOnDisk: turnPapelizSyncOffBeforeEncryptingVaultOnDisk,
        runOpenVaultEncryptionKindChange: async () => {
          callOrder.push('runOpenVaultEncryptionKindChange')
          expect(
            papelizSyncFakeEngine.getSyncEngineSnapshot().syncLinkedLocalVaults.some((syncLinkedLocalVault) => syncLinkedLocalVault.papelizVaultId === testVaultId),
          ).toBe(false)
          return { openVaultEncryptionKindChangeOutcome: 'changed' }
        },
      },
    )

    expect(callOrder).toEqual([`turnSyncOffForVault:${testVaultId}`, 'runOpenVaultEncryptionKindChange'])
    expect(kindChangeResult).toEqual({
      kindChangeFlowOutcome: 'workspace-result',
      wasSyncTurnedOffForVault: true,
      openVaultEncryptionKindChangeResult: { openVaultEncryptionKindChangeOutcome: 'changed' },
    })
  })

  it('refuses to encrypt on disk if turnSyncOffForVault returns a failure outcome', async () => {
    const papelizSyncFakeEngine = attachSyncedVaultToFakeEngine(testVaultId)
    usePapelizSyncEngineStore.setState({ papelizSyncEngine: papelizSyncFakeEngine, syncEngineLoadState: 'in-this-build' })
    vi.spyOn(papelizSyncFakeEngine, 'turnSyncOffForVault').mockResolvedValue({
      syncActionOutcome: 'failed',
      syncActionFailureKind: 'service-error',
      syncActionFailureMessage: 'IndexedDB blocked',
      syncRetryAt: null,
    })

    const runOpenVaultEncryptionKindChange = vi.fn(async () => ({ openVaultEncryptionKindChangeOutcome: 'changed' as const }))
    const kindChangeResult = await runPapelizVaultEncryptionKindChangeWithSyncTurnOff(
      {
        papelizVaultId: testVaultId,
        papelizVaultDisplayName: 'My Notes',
        vaultEncryptionKindChangeDirection: 'to-end-to-end',
        vaultPassphrase: testVaultPassphrase,
      },
      {
        turnSyncOffBeforeEncryptingVaultOnDisk: turnPapelizSyncOffBeforeEncryptingVaultOnDisk,
        runOpenVaultEncryptionKindChange,
      },
    )

    expect(runOpenVaultEncryptionKindChange).not.toHaveBeenCalled()
    expect(kindChangeResult.kindChangeFlowOutcome).toBe('sync-turn-off-failed')
    if (kindChangeResult.kindChangeFlowOutcome === 'sync-turn-off-failed') {
      expect(kindChangeResult.encryptionChangeFailureMessage).toContain('Couldn’t turn Sync off for “My Notes” before encrypting.')
    }
  })

  it('refuses to encrypt on disk if turnSyncOffForVault throws unexpectedly', async () => {
    const papelizSyncFakeEngine = attachSyncedVaultToFakeEngine(testVaultId)
    usePapelizSyncEngineStore.setState({ papelizSyncEngine: papelizSyncFakeEngine, syncEngineLoadState: 'in-this-build' })
    vi.spyOn(papelizSyncFakeEngine, 'turnSyncOffForVault').mockRejectedValue(new Error('Storage unavailable'))

    const runOpenVaultEncryptionKindChange = vi.fn(async () => ({ openVaultEncryptionKindChangeOutcome: 'changed' as const }))
    const kindChangeResult = await runPapelizVaultEncryptionKindChangeWithSyncTurnOff(
      {
        papelizVaultId: testVaultId,
        papelizVaultDisplayName: 'My Notes',
        vaultEncryptionKindChangeDirection: 'to-end-to-end',
        vaultPassphrase: testVaultPassphrase,
      },
      {
        turnSyncOffBeforeEncryptingVaultOnDisk: turnPapelizSyncOffBeforeEncryptingVaultOnDisk,
        runOpenVaultEncryptionKindChange,
      },
    )

    expect(runOpenVaultEncryptionKindChange).not.toHaveBeenCalled()
    expect(kindChangeResult).toEqual({
      kindChangeFlowOutcome: 'sync-turn-off-failed',
      encryptionChangeFailureMessage: `Couldn’t turn Sync off for “My Notes” before encrypting. ${papelizSyncTurnOffBeforeOnDiskEncryptionNoticeWords.syncTurnOffUnexpectedFailureLine}`,
    })
  })

  it('fails safely if Sync was used on this device and the Sync engine fails to load', async () => {
    let loadState: 'not-loaded' | 'failed-to-load' = 'not-loaded'
    const turnOffOutcome = await turnPapelizSyncOffBeforeEncryptingVaultOnDisk(testVaultId, {
      readActiveSyncEngine: () => null,
      readSyncEngineLoadState: () => loadState,
      isSyncUsedOnThisDevice: () => true,
      loadSyncEngine: async () => {
        loadState = 'failed-to-load'
        return null
      },
    })
    expect(turnOffOutcome).toEqual({
      syncTurnOffOutcome: 'failed',
      syncTurnOffFailureMessage: papelizSyncTurnOffBeforeOnDiskEncryptionNoticeWords.syncEngineLoadFailedLine,
    })
  })

  it('skips turning Sync off when the vault is not synced or when switching back to Standard', async () => {
    const papelizSyncFakeEngine = createPapelizSyncFakeEngine({ fakeEngineScenario: 'nothing-synced-yet' })
    usePapelizSyncEngineStore.setState({ papelizSyncEngine: papelizSyncFakeEngine, syncEngineLoadState: 'in-this-build' })
    const turnSyncOffSpy = vi.spyOn(papelizSyncFakeEngine, 'turnSyncOffForVault')

    const unsyncedResult = await runPapelizVaultEncryptionKindChangeWithSyncTurnOff(
      {
        papelizVaultId: 'unsynced-vault',
        papelizVaultDisplayName: 'Local Notes',
        vaultEncryptionKindChangeDirection: 'to-end-to-end',
        vaultPassphrase: testVaultPassphrase,
      },
      {
        turnSyncOffBeforeEncryptingVaultOnDisk: turnPapelizSyncOffBeforeEncryptingVaultOnDisk,
        runOpenVaultEncryptionKindChange: async () => ({ openVaultEncryptionKindChangeOutcome: 'changed' }),
      },
    )
    expect(turnSyncOffSpy).not.toHaveBeenCalled()
    expect(unsyncedResult).toEqual({
      kindChangeFlowOutcome: 'workspace-result',
      wasSyncTurnedOffForVault: false,
      openVaultEncryptionKindChangeResult: { openVaultEncryptionKindChangeOutcome: 'changed' },
    })

    const syncedFakeEngine = attachSyncedVaultToFakeEngine(testVaultId)
    usePapelizSyncEngineStore.setState({ papelizSyncEngine: syncedFakeEngine, syncEngineLoadState: 'in-this-build' })
    const toStandardTurnOffSpy = vi.spyOn(syncedFakeEngine, 'turnSyncOffForVault')
    await runPapelizVaultEncryptionKindChangeWithSyncTurnOff(
      {
        papelizVaultId: testVaultId,
        papelizVaultDisplayName: 'My Notes',
        vaultEncryptionKindChangeDirection: 'to-standard',
        vaultPassphrase: testVaultPassphrase,
      },
      {
        turnSyncOffBeforeEncryptingVaultOnDisk: turnPapelizSyncOffBeforeEncryptingVaultOnDisk,
        runOpenVaultEncryptionKindChange: async () => ({ openVaultEncryptionKindChangeOutcome: 'changed' }),
      },
    )
    expect(toStandardTurnOffSpy).not.toHaveBeenCalled()
  })
})

describe('vault encryption change dialog Sync notice markup', () => {
  function renderChangeDialogForVault(papelizVaultId: string, vaultEncryptionChange: PapelizVaultEncryptionChange): string {
    return renderToStaticMarkup(
      createElement(PapelizVaultEncryptionChangeDialog, {
        changedOpenVault: {
          papelizVaultId,
          papelizVaultDisplayName: 'My Notes',
          papelizVaultAdapter: new PapelizInMemoryVaultAdapter([]),
        },
        vaultEncryptionChange,
        listedVaultFileCount: 15,
        onVaultEncryptionChangeDialogClose: () => undefined,
      }),
    )
  }

  it('shows the Sync turn-off notice when switching a synced vault to End-to-End, and hides it otherwise', () => {
    const papelizSyncFakeEngine = attachSyncedVaultToFakeEngine(testVaultId)
    usePapelizSyncEngineStore.setState({ papelizSyncEngine: papelizSyncFakeEngine, syncEngineLoadState: 'in-this-build' })

    const syncedToEndToEndMarkup = renderChangeDialogForVault(testVaultId, 'to-end-to-end')
    expect(syncedToEndToEndMarkup).toContain(papelizSyncTurnOffBeforeOnDiskEncryptionNoticeWords.askingSyncTurnOffNoticeLine)
    expect(syncedToEndToEndMarkup).toContain('Sync will be turned off')
    expect(syncedToEndToEndMarkup).toContain('remains on your Papeliz Sync account')

    const unsyncedToEndToEndMarkup = renderChangeDialogForVault('other-local-vault', 'to-end-to-end')
    expect(unsyncedToEndToEndMarkup).not.toContain(papelizSyncTurnOffBeforeOnDiskEncryptionNoticeWords.askingSyncTurnOffNoticeLine)

    const syncedToStandardMarkup = renderChangeDialogForVault(testVaultId, 'to-standard')
    expect(syncedToStandardMarkup).not.toContain(papelizSyncTurnOffBeforeOnDiskEncryptionNoticeWords.askingSyncTurnOffNoticeLine)

    const syncedPassphraseMarkup = renderChangeDialogForVault(testVaultId, 'change-passphrase')
    expect(syncedPassphraseMarkup).not.toContain(papelizSyncTurnOffBeforeOnDiskEncryptionNoticeWords.askingSyncTurnOffNoticeLine)
  })
})
