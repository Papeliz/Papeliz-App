import { afterEach, describe, expect, it } from 'vitest'
import { PapelizInMemoryVaultAdapter } from '../vault/papeliz-in-memory-vault-adapter'
import { getPapelizVaultSearchClient, startPapelizVaultKnowledgeSync, usePapelizVaultKnowledgeStore } from './papeliz-vault-knowledge-store'
import { usePapelizWorkspaceStore } from './papeliz-workspace-store'
import { runPapelizWorkspaceVaultCloseResetListeners } from './papeliz-workspace-vault-close-reset-listeners'

async function waitInTestUntil(isTestConditionMet: () => boolean) {
  for (let attempt = 0; attempt < 100 && !isTestConditionMet(); attempt += 1) {
    await new Promise((resolveWait) => setTimeout(resolveWait, 20))
  }
  expect(isTestConditionMet()).toBe(true)
}

async function searchVaultNotePathsInTest(searchQueryText: string): Promise<string[]> {
  return (await getPapelizVaultSearchClient().searchVaultNotes(searchQueryText, 20)).map((vaultSearchResult) => vaultSearchResult.vaultNoteRelativePath)
}

let stopVaultKnowledgeSyncInTest: (() => void) | null = null

afterEach(async () => {
  stopVaultKnowledgeSyncInTest?.()
  stopVaultKnowledgeSyncInTest = null
  await usePapelizWorkspaceStore.getState().closeVaultInWorkspace()
})

describe('the vault search index', () => {
  it('tells the search box to look again once a note’s text changes, so an edited note leaves the results', async () => {
    stopVaultKnowledgeSyncInTest = startPapelizVaultKnowledgeSync()
    await usePapelizWorkspaceStore.getState().openVaultInWorkspace(
      {
        papelizVaultId: 'knowledge-search-vault',
        papelizVaultDisplayName: 'Test vault',
        papelizVaultAdapter: new PapelizInMemoryVaultAdapter([{ vaultNoteRelativePath: 'Garden.md', vaultNoteText: '# Garden\n\nPlant the purple beans by the fence.\n' }]),
      },
      { firstVaultNoteRelativePathToOpen: 'Garden.md', firstNoteViewMode: 'md-code', expandAllTopLevelFolders: false },
    )
    await waitInTestUntil(() => usePapelizVaultKnowledgeStore.getState().vaultKnowledgeBuildState === 'ready')
    expect(await searchVaultNotePathsInTest('purple beans')).toEqual(['Garden.md'])

    const searchIndexVersionBeforeEdit = usePapelizVaultKnowledgeStore.getState().vaultSearchIndexVersion
    const loadedGardenNote = usePapelizWorkspaceStore.getState().loadedVaultNotesByRelativePath['Garden.md']!
    usePapelizWorkspaceStore.getState().updateVaultNoteDraftText(loadedGardenNote.loadedNoteSessionId, '# Garden\n\nPlant the squash by the fence.\n')

    await waitInTestUntil(() => usePapelizVaultKnowledgeStore.getState().vaultSearchIndexVersion > searchIndexVersionBeforeEdit)
    expect(await searchVaultNotePathsInTest('purple beans')).toEqual([])
    expect(await searchVaultNotePathsInTest('squash')).toEqual(['Garden.md'])
  })

  it('synchronously clears indexed metadata, cancels pending draft timers, and resets search on vault close', async () => {
    stopVaultKnowledgeSyncInTest = startPapelizVaultKnowledgeSync()
    await usePapelizWorkspaceStore.getState().openVaultInWorkspace(
      {
        papelizVaultId: 'knowledge-lock-reset-vault',
        papelizVaultDisplayName: 'Encrypted vault',
        papelizVaultAdapter: new PapelizInMemoryVaultAdapter([
          { vaultNoteRelativePath: 'Secret.md', vaultNoteText: '# Secret\n\nConfidential passphrase details.\n' },
        ]),
      },
      { firstVaultNoteRelativePathToOpen: 'Secret.md', firstNoteViewMode: 'md-code', expandAllTopLevelFolders: false },
    )
    await waitInTestUntil(() => usePapelizVaultKnowledgeStore.getState().vaultKnowledgeBuildState === 'ready')
    expect(Object.keys(usePapelizVaultKnowledgeStore.getState().vaultNoteIndexEntriesByRelativePath)).toEqual(['Secret.md'])
    expect(await searchVaultNotePathsInTest('Confidential')).toEqual(['Secret.md'])

    // Queue a debounced draft reindex right before closing/locking.
    const loadedSecretNote = usePapelizWorkspaceStore.getState().loadedVaultNotesByRelativePath['Secret.md']!
    usePapelizWorkspaceStore.getState().updateVaultNoteDraftText(loadedSecretNote.loadedNoteSessionId, '# Secret\n\nPending draft secret.\n')

    // Triggering the vault-close reset listener wipes knowledge state and search synchronously.
    runPapelizWorkspaceVaultCloseResetListeners()
    expect(usePapelizVaultKnowledgeStore.getState().indexedOpenVault).toBeNull()
    expect(usePapelizVaultKnowledgeStore.getState().vaultNoteIndexEntriesByRelativePath).toEqual({})
    expect(usePapelizVaultKnowledgeStore.getState().vaultKnowledgeBuildState).toBe('idle')
    expect(await searchVaultNotePathsInTest('Confidential')).toEqual([])

    await usePapelizWorkspaceStore.getState().closeVaultInWorkspace()
    // Waiting past the 400ms draft reindex debounce must not resurrect any plaintext in the index.
    await new Promise((resolveWait) => setTimeout(resolveWait, 450))
    expect(usePapelizVaultKnowledgeStore.getState().vaultNoteIndexEntriesByRelativePath).toEqual({})
    expect(await searchVaultNotePathsInTest('Pending')).toEqual([])
  })
})
