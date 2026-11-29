import { afterEach, describe, expect, it, vi } from 'vitest'
import { usePapelizSyncEngineStore } from '../sync/papeliz-sync-engine-store'
import { createPapelizSyncFakeEngine } from '../sync/papeliz-sync-fake-engine'
import { createPapelizFakeVaultFolder } from '../vault/papeliz-fake-file-system-access.test-support'
import { PapelizFolderOnDiskVaultAdapter } from '../vault/papeliz-folder-on-disk-vault-adapter'
import { PapelizInMemoryVaultAdapter } from '../vault/papeliz-in-memory-vault-adapter'
import type { PapelizVaultAdapter } from '../vault/papeliz-vault-adapter'
import { usePapelizWorkspaceStore } from '../workspace/papeliz-workspace-store'
import { movePapelizEarlierChatSessionsIntoChatSessionsFolder } from './papeliz-assistant-chat-session-folder-move'
import { formatPapelizChatSessionFile } from './papeliz-assistant-chat-session-files'
import { papelizEmptyChatSessionTokenUsage } from './papeliz-assistant-token-usage'

function formatTestChatSessionFile(papelizChatSessionId: string) {
  return formatPapelizChatSessionFile({
    papelizChatSessionId,
    chatSessionTitle: `Chat ${papelizChatSessionId}`,
    chatSessionCreatedAt: '2026-10-27T09:00:00.000Z',
    chatSessionUpdatedAt: '2026-10-27T09:00:00.000Z',
    chatSessionModelName: 'model-a',
    chatSessionMessages: [{ chatSessionMessageRole: 'user', chatSessionMessageText: 'Hi' }],
    chatSessionTokenUsage: papelizEmptyChatSessionTokenUsage,
  })
}

async function listVaultEntryPaths(vaultAdapter: PapelizInMemoryVaultAdapter): Promise<string[]> {
  return (await vaultAdapter.listVaultTreeEntries({ isEveryHiddenVaultEntryListed: true })).map((vaultTreeEntry) => vaultTreeEntry.vaultEntryRelativePath).sort()
}

describe('moving earlier chats into .csessions', () => {
  it('renames a folder of only chats to .csessions when there is none yet', async () => {
    const vaultAdapter = new PapelizInMemoryVaultAdapter([
      { vaultNoteRelativePath: 'Chat Sessions/2026-10-26 0900 One.md', vaultNoteText: formatTestChatSessionFile('one') },
      { vaultNoteRelativePath: 'Chat Sessions/2026-10-27 0900 Two.md', vaultNoteText: formatTestChatSessionFile('two') },
      { vaultNoteRelativePath: 'Ideas.md', vaultNoteText: '# Ideas' },
    ])
    const movedChatSessionPaths = await movePapelizEarlierChatSessionsIntoChatSessionsFolder(vaultAdapter)
    expect(movedChatSessionPaths.get('Chat Sessions/2026-10-26 0900 One.md')).toBe('.csessions/2026-10-26 0900 One.md')
    expect(await listVaultEntryPaths(vaultAdapter)).toEqual(['.csessions', '.csessions/2026-10-26 0900 One.md', '.csessions/2026-10-27 0900 Two.md', 'Ideas.md'])
  })

  it('moves chats one by one into an existing .csessions, keeps other notes, and trashes a folder left empty', async () => {
    const vaultAdapter = new PapelizInMemoryVaultAdapter([
      { vaultNoteRelativePath: '.csessions/2026-10-28 0900 Now.md', vaultNoteText: formatTestChatSessionFile('now') },
      { vaultNoteRelativePath: '.chatsession/2026-10-28 0900 Now.md', vaultNoteText: formatTestChatSessionFile('same-name') },
      { vaultNoteRelativePath: 'Chat Sessions/2026-10-20 0900 Old.md', vaultNoteText: formatTestChatSessionFile('old') },
      { vaultNoteRelativePath: 'Chat Sessions/My own note.md', vaultNoteText: '# Not a chat' },
    ])
    const movedChatSessionPaths = await movePapelizEarlierChatSessionsIntoChatSessionsFolder(vaultAdapter)
    expect(movedChatSessionPaths.get('.chatsession/2026-10-28 0900 Now.md')).toBe('.csessions/2026-10-28 0900 Now 2.md')
    const vaultEntryPaths = await listVaultEntryPaths(vaultAdapter)
    expect(vaultEntryPaths).toContain('.csessions/2026-10-20 0900 Old.md')
    expect(vaultEntryPaths).toContain('Chat Sessions/My own note.md')
    expect(vaultEntryPaths).not.toContain('.chatsession')
    expect(vaultEntryPaths.some((vaultEntryPath) => vaultEntryPath.startsWith('.trash/') && vaultEntryPath.includes('.chatsession'))).toBe(true)
  })

  it('leaves a vault with no earlier chats alone', async () => {
    const vaultAdapter = new PapelizInMemoryVaultAdapter([{ vaultNoteRelativePath: 'Chat Sessions/Plan.md', vaultNoteText: '# Plan' }])
    expect((await movePapelizEarlierChatSessionsIntoChatSessionsFolder(vaultAdapter)).size).toBe(0)
    expect(await listVaultEntryPaths(vaultAdapter)).toEqual(['Chat Sessions', 'Chat Sessions/Plan.md'])
  })
})

// The moves go through the workspace store, which tells Papeliz Sync of them while the vault is open.
// The fake engine stands in for the loaded one.
describe('what Papeliz Sync hears of moving earlier chats into .csessions', () => {
  const chatSessionMoveTestVaultId = 'chat-session-move-test-vault'

  function loadChatSessionMoveTestSyncEngine() {
    const papelizSyncFakeEngine = createPapelizSyncFakeEngine({ fakeEngineScenario: 'on' })
    usePapelizSyncEngineStore.setState({ papelizSyncEngine: papelizSyncFakeEngine })
    return papelizSyncFakeEngine
  }

  async function openChatSessionMoveTestVault(vaultAdapter: PapelizVaultAdapter) {
    await usePapelizWorkspaceStore.getState().openVaultInWorkspace(
      { papelizVaultId: chatSessionMoveTestVaultId, papelizVaultDisplayName: 'Test vault', papelizVaultAdapter: vaultAdapter },
      { firstVaultNoteRelativePathToOpen: null, firstNoteViewMode: 'md-code', expandAllTopLevelFolders: false },
    )
  }

  afterEach(async () => {
    usePapelizSyncEngineStore.setState({ papelizSyncEngine: null })
    await usePapelizWorkspaceStore.getState().closeVaultInWorkspace()
  })

  it('hears chats moved out of the visible folder as renames, and a second run moves and reports nothing', async () => {
    const papelizSyncFakeEngine = loadChatSessionMoveTestSyncEngine()
    const vaultAdapter = new PapelizInMemoryVaultAdapter([
      { vaultNoteRelativePath: '.csessions/2026-10-28 0900 Now.md', vaultNoteText: formatTestChatSessionFile('now') },
      { vaultNoteRelativePath: 'Chat Sessions/2026-10-20 0900 Old.md', vaultNoteText: formatTestChatSessionFile('old') },
      { vaultNoteRelativePath: 'Chat Sessions/2026-10-21 0900 Older.md', vaultNoteText: formatTestChatSessionFile('older') },
    ])
    await openChatSessionMoveTestVault(vaultAdapter)
    await movePapelizEarlierChatSessionsIntoChatSessionsFolder(vaultAdapter)
    const expectedChatSessionRenames = [
      { papelizVaultId: chatSessionMoveTestVaultId, fromVaultEntryRelativePath: 'Chat Sessions/2026-10-20 0900 Old.md', toVaultEntryRelativePath: '.csessions/2026-10-20 0900 Old.md' },
      { papelizVaultId: chatSessionMoveTestVaultId, fromVaultEntryRelativePath: 'Chat Sessions/2026-10-21 0900 Older.md', toVaultEntryRelativePath: '.csessions/2026-10-21 0900 Older.md' },
    ]
    expect(papelizSyncFakeEngine.fakeReportedSyncVaultEntryRenames).toEqual(expectedChatSessionRenames)
    expect(papelizSyncFakeEngine.fakeReportedSyncVaultFileSaves).toEqual([])
    expect((await movePapelizEarlierChatSessionsIntoChatSessionsFolder(vaultAdapter)).size).toBe(0)
    expect(papelizSyncFakeEngine.fakeReportedSyncVaultEntryRenames).toEqual(expectedChatSessionRenames)
  })

  it('hears chats moved one by one out of .chatsession, which it never carried, as new files', async () => {
    const papelizSyncFakeEngine = loadChatSessionMoveTestSyncEngine()
    const vaultAdapter = new PapelizInMemoryVaultAdapter([
      { vaultNoteRelativePath: '.csessions/2026-10-28 0900 Now.md', vaultNoteText: formatTestChatSessionFile('now') },
      { vaultNoteRelativePath: '.chatsession/2026-10-28 0900 Now.md', vaultNoteText: formatTestChatSessionFile('same-name') },
    ])
    await openChatSessionMoveTestVault(vaultAdapter)
    await movePapelizEarlierChatSessionsIntoChatSessionsFolder(vaultAdapter)
    expect(papelizSyncFakeEngine.fakeReportedSyncVaultFileSaves).toEqual([
      { papelizVaultId: chatSessionMoveTestVaultId, vaultFileRelativePath: '.csessions/2026-10-28 0900 Now 2.md' },
    ])
    expect(papelizSyncFakeEngine.fakeReportedSyncVaultEntryRenames).toEqual([])
  })

  it('hears every chat in a renamed .chatsession folder as a new file', async () => {
    const papelizSyncFakeEngine = loadChatSessionMoveTestSyncEngine()
    const fakeVaultRootHandle = await createPapelizFakeVaultFolder('Chats', {
      '.chatsession/2026-10-26 0900 One.md': formatTestChatSessionFile('one'),
      '.chatsession/2026-10-27 0900 Two.md': formatTestChatSessionFile('two'),
      'Ideas.md': '# Ideas',
    })
    const vaultAdapter = new PapelizFolderOnDiskVaultAdapter(fakeVaultRootHandle.asFileSystemDirectoryHandle())
    await openChatSessionMoveTestVault(vaultAdapter)
    const movedChatSessionPaths = await movePapelizEarlierChatSessionsIntoChatSessionsFolder(vaultAdapter)
    expect(movedChatSessionPaths.get('.chatsession/2026-10-26 0900 One.md')).toBe('.csessions/2026-10-26 0900 One.md')
    await vi.waitFor(() =>
      expect(papelizSyncFakeEngine.fakeReportedSyncVaultFileSaves.map((reportedSave) => reportedSave.vaultFileRelativePath).sort()).toEqual([
        '.csessions/2026-10-26 0900 One.md',
        '.csessions/2026-10-27 0900 Two.md',
      ]),
    )
    expect(papelizSyncFakeEngine.fakeReportedSyncVaultFileSaves.every((reportedSave) => reportedSave.papelizVaultId === chatSessionMoveTestVaultId)).toBe(true)
    expect(papelizSyncFakeEngine.fakeReportedSyncVaultEntryRenames).toEqual([])
  })

  it('routes folder creation and empty-folder trash through the vault exclusive operation gate', async () => {
    const exclusiveOperations: string[] = []
    class PapelizExclusiveTrackingVaultAdapter extends PapelizInMemoryVaultAdapter {
      private exclusiveDepth = 0

      async runVaultChangeExclusively<VaultChangeResult>(vaultChange: () => Promise<VaultChangeResult>): Promise<VaultChangeResult> {
        this.exclusiveDepth += 1
        try {
          return await vaultChange()
        } finally {
          this.exclusiveDepth -= 1
        }
      }

      override async createVaultFolder(vaultFolderRelativePath: string): Promise<void> {
        exclusiveOperations.push(`createVaultFolder:${vaultFolderRelativePath}:exclusive=${this.exclusiveDepth > 0}`)
        return super.createVaultFolder(vaultFolderRelativePath)
      }

      override async moveVaultEntryToTrash(vaultEntryRelativePath: string): Promise<string> {
        exclusiveOperations.push(`moveVaultEntryToTrash:${vaultEntryRelativePath}:exclusive=${this.exclusiveDepth > 0}`)
        return super.moveVaultEntryToTrash(vaultEntryRelativePath)
      }
    }

    const vaultAdapter = new PapelizExclusiveTrackingVaultAdapter([
      { vaultNoteRelativePath: '.chatsession/2026-10-21 0900 Legacy.md', vaultNoteText: formatTestChatSessionFile('legacy') },
      { vaultNoteRelativePath: '.chatsession/My own note.md', vaultNoteText: '# Not a chat' },
      { vaultNoteRelativePath: 'Chat Sessions/2026-10-20 0900 Old.md', vaultNoteText: formatTestChatSessionFile('old') },
    ])
    await openChatSessionMoveTestVault(vaultAdapter)
    await movePapelizEarlierChatSessionsIntoChatSessionsFolder(vaultAdapter)

    expect(exclusiveOperations).toContain('createVaultFolder:.csessions:exclusive=true')
    expect(exclusiveOperations).toContain('moveVaultEntryToTrash:Chat Sessions:exclusive=true')
  })
})
