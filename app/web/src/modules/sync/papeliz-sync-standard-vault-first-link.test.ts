import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PapelizInMemoryVaultAdapter } from '../vault/papeliz-in-memory-vault-adapter'
import type { PapelizSyncAccountVaultReading } from './papeliz-sync-engine-contract'
import { createPapelizSyncFakeEngine, papelizSyncFakeEngineVaultPassphrase } from './papeliz-sync-fake-engine'
import { createPapelizSyncLocalVaultFiles } from './papeliz-sync-local-vault-files'
import {
  connectPapelizVaultToSyncedVaultWithStandardConfirmation,
  describePapelizSyncStandardVaultFirstLinkLead,
  doesPapelizSyncVaultFirstLinkNeedStandardConfirmation,
  papelizSyncStandardVaultFirstLinkConfirmWords,
  PapelizSyncStandardVaultFirstLinkConfirmDialog,
  runPapelizSyncVaultFirstLinkWithStandardConfirmation,
} from './papeliz-sync-standard-vault-first-link'

// First-link confirmation for Standard synced vaults: Download and Connect require confirmation
// before linking an unlinked Standard vault, End-to-End vaults skip it, and linked vaults skip it.

function createAccountVaultReading(accountVaultOverrides: Partial<PapelizSyncAccountVaultReading> = {}): PapelizSyncAccountVaultReading {
  return {
    papelizSyncVaultId: 'pzvault_standard_example_0000000000',
    syncVaultName: 'Work',
    syncVaultEncryptionKind: 'standard',
    syncVaultLockState: 'unlocked',
    syncVaultFileCount: 12,
    syncVaultStoredByteLength: 4096,
    syncVaultCreatedAt: 1_700_000_000_000,
    papelizVaultIdOnThisDevice: null,
    ...accountVaultOverrides,
  }
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('Standard-vault first-link confirmation rules', () => {
  it('requires confirmation only for an unlinked Standard vault, never for End-to-End or already-linked vaults', () => {
    const unlinkedStandardVault = createAccountVaultReading()
    expect(doesPapelizSyncVaultFirstLinkNeedStandardConfirmation(unlinkedStandardVault, [])).toBe(true)

    const linkedOnAccountStandardVault = createAccountVaultReading({ papelizVaultIdOnThisDevice: 'local-work' })
    expect(doesPapelizSyncVaultFirstLinkNeedStandardConfirmation(linkedOnAccountStandardVault, [])).toBe(false)

    expect(
      doesPapelizSyncVaultFirstLinkNeedStandardConfirmation(unlinkedStandardVault, [{ papelizSyncVaultId: unlinkedStandardVault.papelizSyncVaultId }]),
    ).toBe(false)

    const lockedEndToEndVault = createAccountVaultReading({
      papelizSyncVaultId: 'pzvault_end_to_end_example_0000000',
      syncVaultName: 'Research notes',
      syncVaultEncryptionKind: 'end-to-end',
      syncVaultLockState: 'locked',
    })
    const unlockedEndToEndVault = createAccountVaultReading({
      ...lockedEndToEndVault,
      syncVaultLockState: 'unlocked',
    })
    expect(doesPapelizSyncVaultFirstLinkNeedStandardConfirmation(lockedEndToEndVault, [])).toBe(false)
    expect(doesPapelizSyncVaultFirstLinkNeedStandardConfirmation(unlockedEndToEndVault, [])).toBe(false)
  })

  it('waits for confirmation before downloading an unlinked Standard vault, stops on cancel, and runs on confirm', async () => {
    const unlinkedStandardVault = createAccountVaultReading({ syncVaultName: 'Work' })
    const askedVaultNames: string[] = []
    let downloadCallCount = 0

    const cancelledOutcome = await runPapelizSyncVaultFirstLinkWithStandardConfirmation(
      unlinkedStandardVault,
      [],
      async (syncVaultName) => {
        askedVaultNames.push(syncVaultName)
        return false
      },
      async () => {
        downloadCallCount += 1
        return { syncActionOutcome: 'done', syncActionDoneValue: null }
      },
    )
    expect(cancelledOutcome).toEqual({ syncConfirmedVaultLinkOutcome: 'cancelled' })
    expect(askedVaultNames).toEqual(['Work'])
    expect(downloadCallCount).toBe(0)

    const confirmedOutcome = await runPapelizSyncVaultFirstLinkWithStandardConfirmation(
      unlinkedStandardVault,
      [],
      async (syncVaultName) => {
        askedVaultNames.push(syncVaultName)
        return true
      },
      async () => {
        downloadCallCount += 1
        return { syncActionOutcome: 'done', syncActionDoneValue: null }
      },
    )
    expect(confirmedOutcome).toEqual({
      syncConfirmedVaultLinkOutcome: 'completed',
      syncActionOutcome: { syncActionOutcome: 'done', syncActionDoneValue: null },
    })
    expect(askedVaultNames).toEqual(['Work', 'Work'])
    expect(downloadCallCount).toBe(1)
  })

  it('requires confirmation before connecting an unlinked Standard vault, cancels cleanly, and skips for End-to-End', async () => {
    const papelizSyncFakeEngine = createPapelizSyncFakeEngine({ fakeEngineScenario: 'new-device' })
    papelizSyncFakeEngine.startSyncSignIn({ papelizSyncStoragePlaceForNewAccount: null })
    papelizSyncFakeEngine.finishFakeSyncSignIn()
    papelizSyncFakeEngine.attachSyncToOpenVault({
      papelizVaultId: 'local-work',
      papelizVaultKind: 'browser-vault-in-opfs',
      papelizVaultDisplayName: 'Work',
      syncLocalVaultFiles: createPapelizSyncLocalVaultFiles(new PapelizInMemoryVaultAdapter([])),
    })

    const listedVaultsOutcome = await papelizSyncFakeEngine.listSyncedVaultsOnAccount()
    if (listedVaultsOutcome.syncActionOutcome !== 'done') throw new Error('Expected fake synced vaults list')
    const standardAccountVault = listedVaultsOutcome.syncActionDoneValue.find((accountVault) => accountVault.syncVaultEncryptionKind === 'standard')
    const endToEndAccountVault = listedVaultsOutcome.syncActionDoneValue.find((accountVault) => accountVault.syncVaultEncryptionKind === 'end-to-end')
    if (standardAccountVault === undefined || endToEndAccountVault === undefined) throw new Error('Expected both Standard and End-to-End fake vaults')

    const cancelledConnectOutcome = await connectPapelizVaultToSyncedVaultWithStandardConfirmation(
      papelizSyncFakeEngine,
      'local-work',
      standardAccountVault,
      async () => false,
    )
    expect(cancelledConnectOutcome).toEqual({ syncConfirmedVaultLinkOutcome: 'cancelled' })
    expect(papelizSyncFakeEngine.fakeEngineCallNames).not.toContain('connectVaultToSyncedVault')
    expect(papelizSyncFakeEngine.getSyncEngineSnapshot().syncLinkedLocalVaults).toEqual([])

    const confirmedConnectOutcome = await connectPapelizVaultToSyncedVaultWithStandardConfirmation(
      papelizSyncFakeEngine,
      'local-work',
      standardAccountVault,
      async () => true,
    )
    expect(confirmedConnectOutcome).toEqual({
      syncConfirmedVaultLinkOutcome: 'completed',
      syncActionOutcome: { syncActionOutcome: 'done', syncActionDoneValue: null },
    })
    expect(papelizSyncFakeEngine.fakeEngineCallNames).toContain('connectVaultToSyncedVault')
    expect(
      papelizSyncFakeEngine
        .getSyncEngineSnapshot()
        .syncLinkedLocalVaults.some((syncLinkedLocalVault) => syncLinkedLocalVault.papelizSyncVaultId === standardAccountVault.papelizSyncVaultId),
    ).toBe(true)

    // End-to-End vault skips Standard confirmation once unlocked with its passphrase.
    await papelizSyncFakeEngine.unlockSyncedVaultWithPassphrase(endToEndAccountVault.papelizSyncVaultId, papelizSyncFakeEngineVaultPassphrase)
    papelizSyncFakeEngine.attachSyncToOpenVault({
      papelizVaultId: 'local-research',
      papelizVaultKind: 'browser-vault-in-opfs',
      papelizVaultDisplayName: 'Research notes',
      syncLocalVaultFiles: createPapelizSyncLocalVaultFiles(new PapelizInMemoryVaultAdapter([])),
    })
    let standardConfirmCallsForEndToEnd = 0
    const endToEndConnectOutcome = await connectPapelizVaultToSyncedVaultWithStandardConfirmation(
      papelizSyncFakeEngine,
      'local-research',
      endToEndAccountVault,
      async () => {
        standardConfirmCallsForEndToEnd += 1
        return false
      },
    )
    expect(standardConfirmCallsForEndToEnd).toBe(0)
    expect(endToEndConnectOutcome).toEqual({
      syncConfirmedVaultLinkOutcome: 'completed',
      syncActionOutcome: { syncActionOutcome: 'done', syncActionDoneValue: null },
    })
  })
})

describe('Standard-vault first-link confirmation dialog markup', () => {
  it('explains Standard encryption and the recovery key clearly with Cancel and Continue buttons', () => {
    vi.stubGlobal('HTMLElement', class {})
    vi.stubGlobal('document', { activeElement: null, body: null })
    const confirmDialogMarkup = renderToStaticMarkup(
      createElement(PapelizSyncStandardVaultFirstLinkConfirmDialog, {
        syncVaultName: 'Work',
        onConfirm: () => undefined,
        onCancel: () => undefined,
      }),
    )
    expect(confirmDialogMarkup).toContain(papelizSyncStandardVaultFirstLinkConfirmWords.confirmDialogTitle)
    expect(confirmDialogMarkup).toContain(describePapelizSyncStandardVaultFirstLinkLead('Work'))
    expect(confirmDialogMarkup).toContain('Standard encryption')
    expect(confirmDialogMarkup).toContain('Papeliz keeps a recovery copy of this vault’s key')
    expect(confirmDialogMarkup).toContain('Papeliz could read its synced copy')
    expect(confirmDialogMarkup).toContain('>Cancel</button>')
    expect(confirmDialogMarkup).toContain('>Continue</button>')
  })
})
