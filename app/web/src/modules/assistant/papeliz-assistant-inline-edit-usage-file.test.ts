import { afterEach, describe, expect, it } from 'vitest'
import { usePapelizSyncEngineStore } from '../sync/papeliz-sync-engine-store'
import { createPapelizSyncFakeEngine } from '../sync/papeliz-sync-fake-engine'
import { PapelizInMemoryVaultAdapter } from '../vault/papeliz-in-memory-vault-adapter'
import { usePapelizWorkspaceStore } from '../workspace/papeliz-workspace-store'
import {
  papelizAssistantInlineEditUsageFileName,
  parsePapelizAssistantInlineEditUsageFile,
  recordPapelizInlineEditTokenUsageInVault,
} from './papeliz-assistant-inline-edit-usage-file'

// The inline edits' usage file is written through the workspace store, which tells Papeliz Sync of
// each write while the vault is open. The fake engine stands in for the loaded one.

const inlineEditUsageTestVaultId = 'inline-edit-usage-test-vault'
const inlineEditUsageFileRelativePath = `.papeliz/${papelizAssistantInlineEditUsageFileName}`

function loadInlineEditUsageTestSyncEngine() {
  const papelizSyncFakeEngine = createPapelizSyncFakeEngine({ fakeEngineScenario: 'on' })
  usePapelizSyncEngineStore.setState({ papelizSyncEngine: papelizSyncFakeEngine })
  return papelizSyncFakeEngine
}

async function openInlineEditUsageTestVault(vaultAdapter: PapelizInMemoryVaultAdapter) {
  await usePapelizWorkspaceStore.getState().openVaultInWorkspace(
    { papelizVaultId: inlineEditUsageTestVaultId, papelizVaultDisplayName: 'Test vault', papelizVaultAdapter: vaultAdapter },
    { firstVaultNoteRelativePathToOpen: null, firstNoteViewMode: 'md-code', expandAllTopLevelFolders: false },
  )
}

afterEach(async () => {
  usePapelizSyncEngineStore.setState({ papelizSyncEngine: null })
  await usePapelizWorkspaceStore.getState().closeVaultInWorkspace()
})

describe('what Papeliz Sync hears of the inline edits’ usage file', () => {
  it('hears each write while the vault is open, and the file adds up as before', async () => {
    const papelizSyncFakeEngine = loadInlineEditUsageTestSyncEngine()
    const vaultAdapter = new PapelizInMemoryVaultAdapter([{ vaultNoteRelativePath: 'Inbox.md', vaultNoteText: '# Inbox' }])
    await openInlineEditUsageTestVault(vaultAdapter)
    await Promise.all([
      recordPapelizInlineEditTokenUsageInVault(vaultAdapter, 'model-a', { completionInputTokenCount: 100, completionOutputTokenCount: 20, isCompletionTokenUsageEstimated: false }),
      recordPapelizInlineEditTokenUsageInVault(vaultAdapter, 'model-a', { completionInputTokenCount: 50, completionOutputTokenCount: 5, isCompletionTokenUsageEstimated: true }),
    ])
    expect(papelizSyncFakeEngine.fakeReportedSyncVaultFileSaves).toEqual([
      { papelizVaultId: inlineEditUsageTestVaultId, vaultFileRelativePath: inlineEditUsageFileRelativePath },
      { papelizVaultId: inlineEditUsageTestVaultId, vaultFileRelativePath: inlineEditUsageFileRelativePath },
    ])
    expect(parsePapelizAssistantInlineEditUsageFile(await vaultAdapter.readPapelizVaultSettingsFile(papelizAssistantInlineEditUsageFileName))).toEqual([
      { providerModelName: 'model-a', assistantInputTokenCount: 150, assistantOutputTokenCount: 25, assistantRequestCount: 2, isAssistantTokenCountEstimated: true },
    ])
  })

  it('still writes to the vault an edit was asked in after it closed, and Sync hears nothing of it then', async () => {
    const papelizSyncFakeEngine = loadInlineEditUsageTestSyncEngine()
    const vaultAdapter = new PapelizInMemoryVaultAdapter([{ vaultNoteRelativePath: 'Inbox.md', vaultNoteText: '# Inbox' }])
    await openInlineEditUsageTestVault(vaultAdapter)
    await usePapelizWorkspaceStore.getState().closeVaultInWorkspace()
    await recordPapelizInlineEditTokenUsageInVault(vaultAdapter, 'model-b', { completionInputTokenCount: 10, completionOutputTokenCount: 1, isCompletionTokenUsageEstimated: false })
    expect(parsePapelizAssistantInlineEditUsageFile(await vaultAdapter.readPapelizVaultSettingsFile(papelizAssistantInlineEditUsageFileName))).toEqual([
      { providerModelName: 'model-b', assistantInputTokenCount: 10, assistantOutputTokenCount: 1, assistantRequestCount: 1, isAssistantTokenCountEstimated: false },
    ])
    expect(papelizSyncFakeEngine.fakeReportedSyncVaultFileSaves).toEqual([])
  })
})
