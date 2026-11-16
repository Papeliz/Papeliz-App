import { afterEach, describe, expect, it } from 'vitest'
import { PapelizInMemoryVaultAdapter } from '../vault/papeliz-in-memory-vault-adapter'
import { createPapelizSyncFakeEngine, type PapelizSyncFakeEngineScenario } from './papeliz-sync-fake-engine'
import { resetPapelizSyncFlowsForTests, usePapelizSyncFlowStore } from './papeliz-sync-flow-store'
import { createPapelizSyncLocalVaultFiles } from './papeliz-sync-local-vault-files'
import { isPapelizSyncNoteVersionHistoryOffered, listPapelizSyncNoteVersionHistoryMenuItems } from './papeliz-sync-note-version-history-menu-item'

// Version History in a note's right-click menu: only for a note, and only while this device syncs its
// vault and holds the vault's key.

afterEach(() => resetPapelizSyncFlowsForTests())

function readSnapshotWithVaultAttached(fakeEngineScenario: PapelizSyncFakeEngineScenario) {
  const papelizSyncFakeEngine = createPapelizSyncFakeEngine({ fakeEngineScenario })
  papelizSyncFakeEngine.attachSyncToOpenVault({
    papelizVaultId: 'vault-a',
    papelizVaultKind: 'browser-vault-in-opfs',
    papelizVaultDisplayName: 'Field Notes',
    syncLocalVaultFiles: createPapelizSyncLocalVaultFiles(new PapelizInMemoryVaultAdapter([])),
  })
  return papelizSyncFakeEngine.getSyncEngineSnapshot()
}

describe('Version History in a note’s menu', () => {
  it('is offered for a vault synced and unlocked here, and not for another vault', () => {
    const syncEngineSnapshot = readSnapshotWithVaultAttached('on')
    expect(isPapelizSyncNoteVersionHistoryOffered(syncEngineSnapshot, 'vault-a')).toBe(true)
    expect(isPapelizSyncNoteVersionHistoryOffered(syncEngineSnapshot, 'vault-b')).toBe(false)
    expect(isPapelizSyncNoteVersionHistoryOffered(syncEngineSnapshot, null)).toBe(false)
  })

  it('is not offered before the engine loads, signed out, for a vault not synced, or for one locked here', () => {
    expect(isPapelizSyncNoteVersionHistoryOffered(null, 'vault-a')).toBe(false)
    expect(isPapelizSyncNoteVersionHistoryOffered(readSnapshotWithVaultAttached('signed-out'), 'vault-a')).toBe(false)
    expect(isPapelizSyncNoteVersionHistoryOffered(readSnapshotWithVaultAttached('nothing-synced-yet'), 'vault-a')).toBe(false)
    expect(isPapelizSyncNoteVersionHistoryOffered(readSnapshotWithVaultAttached('locked'), 'vault-a')).toBe(false)
  })

  it('shows one item for a note, none for a folder or another file, and opens that note’s Old Versions', () => {
    const noteMenuItems = listPapelizSyncNoteVersionHistoryMenuItems(true, 'vault-a', { vaultEntryKind: 'note', vaultEntryRelativePath: 'Garden/Roses.md' })
    expect(noteMenuItems.map((menuItem) => menuItem.menuItemLabel)).toEqual(['Version History'])
    expect(listPapelizSyncNoteVersionHistoryMenuItems(true, 'vault-a', { vaultEntryKind: 'folder', vaultEntryRelativePath: 'Garden' })).toEqual([])
    expect(listPapelizSyncNoteVersionHistoryMenuItems(true, 'vault-a', { vaultEntryKind: 'text-file', vaultEntryRelativePath: 'Garden/plants.json' })).toEqual([])
    expect(listPapelizSyncNoteVersionHistoryMenuItems(false, 'vault-a', { vaultEntryKind: 'note', vaultEntryRelativePath: 'Garden/Roses.md' })).toEqual([])
    noteMenuItems[0]?.onMenuItemSelect()
    expect(usePapelizSyncFlowStore.getState().shownSyncOldVersionsVaultNote).toEqual({ papelizVaultId: 'vault-a', vaultNoteRelativePath: 'Garden/Roses.md' })
  })
})
