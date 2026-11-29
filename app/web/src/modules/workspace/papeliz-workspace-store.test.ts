import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { usePapelizNoteChecksStore } from '../note-checks/papeliz-note-checks-store'
import { usePapelizSyncEngineStore } from '../sync/papeliz-sync-engine-store'
import { createPapelizSyncFakeEngine } from '../sync/papeliz-sync-fake-engine'
import { createPapelizFakeVaultFolder } from '../vault/papeliz-fake-file-system-access.test-support'
import { PapelizFolderOnDiskVaultAdapter } from '../vault/papeliz-folder-on-disk-vault-adapter'
import { PapelizInMemoryVaultAdapter, type PapelizInMemoryVaultNote } from '../vault/papeliz-in-memory-vault-adapter'
import type { PapelizRememberedNoteTabs } from '../vault/papeliz-remembered-note-tabs'
import type { PapelizVaultAdapter } from '../vault/papeliz-vault-adapter'
import { startPapelizVaultKnowledgeSync, usePapelizVaultKnowledgeStore } from './papeliz-vault-knowledge-store'
import { usePapelizWorkspaceIssueLogStore } from './papeliz-workspace-issue-log-store'
import {
  selectActiveVaultMarkdownNoteRelativePath,
  selectActiveVaultNoteLockingEntry,
  selectIsVaultTextFileTabInFront,
  selectShownNoteViewMode,
  selectNewestWorkspaceNotice,
  usePapelizWorkspaceStore,
} from './papeliz-workspace-store'

// Each vault's remembered tabs, kept in memory for these tests in place of the browser database.
const rememberedTestNoteTabsByVaultId = vi.hoisted(() => new Map<string, PapelizRememberedNoteTabs>())

vi.mock('../vault/papeliz-remembered-note-tabs', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../vault/papeliz-remembered-note-tabs')>()),
  readPapelizRememberedNoteTabs: async (papelizVaultId: string) => rememberedTestNoteTabsByVaultId.get(papelizVaultId) ?? null,
  writePapelizRememberedNoteTabs: async (papelizVaultId: string, rememberedNoteTabRelativePaths: readonly string[], rememberedActiveVaultNoteRelativePath: string | null) => {
    rememberedTestNoteTabsByVaultId.set(papelizVaultId, {
      papelizVaultId,
      rememberedNoteTabRelativePaths: [...rememberedNoteTabRelativePaths],
      rememberedActiveVaultNoteRelativePath,
      rememberedNoteTabsWrittenAt: '2026-11-01T12:00:00.000Z',
    })
  },
}))

function rememberTestNoteTabs(papelizVaultId: string, rememberedNoteTabRelativePaths: string[], rememberedActiveVaultNoteRelativePath: string | null) {
  rememberedTestNoteTabsByVaultId.set(papelizVaultId, {
    papelizVaultId,
    rememberedNoteTabRelativePaths,
    rememberedActiveVaultNoteRelativePath,
    rememberedNoteTabsWrittenAt: '2026-10-31T09:00:00.000Z',
  })
}

let testVaultCounter = 0

async function openTestVault(testVaultNotes: readonly PapelizInMemoryVaultNote[], testVaultAdapter?: PapelizVaultAdapter) {
  const vaultAdapter = testVaultAdapter ?? new PapelizInMemoryVaultAdapter(testVaultNotes)
  testVaultCounter += 1
  await usePapelizWorkspaceStore.getState().openVaultInWorkspace(
    { papelizVaultId: `test-vault-${testVaultCounter}`, papelizVaultDisplayName: 'Test vault', papelizVaultAdapter: vaultAdapter },
    { firstVaultNoteRelativePathToOpen: null, firstNoteViewMode: 'md-code', expandAllTopLevelFolders: false },
  )
  return vaultAdapter
}

function typeIntoVaultNote(vaultNoteRelativePath: string, typedVaultNoteText: string) {
  const workspaceState = usePapelizWorkspaceStore.getState()
  const loadedVaultNote = workspaceState.loadedVaultNotesByRelativePath[vaultNoteRelativePath]
  if (loadedVaultNote === undefined) throw new Error(`${vaultNoteRelativePath} is not open`)
  workspaceState.updateVaultNoteDraftText(loadedVaultNote.loadedNoteSessionId, typedVaultNoteText)
}

function getNoteSaveState(vaultNoteRelativePath: string) {
  return usePapelizWorkspaceStore.getState().loadedVaultNotesByRelativePath[vaultNoteRelativePath]?.noteSaveState
}

// Waits until every save, rename and move already queued has finished.
async function waitForQueuedVaultOperations() {
  await usePapelizWorkspaceStore.getState().saveVaultNoteNow('no note has this path')
}

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(async () => {
  vi.useRealTimers()
  await usePapelizWorkspaceStore.getState().closeVaultInWorkspace()
})

describe('autosave', () => {
  it('saves a moment after typing stops, not on every key', async () => {
    const vaultAdapter = await openTestVault([{ vaultNoteRelativePath: 'Inbox.md', vaultNoteText: '# Inbox' }])
    await usePapelizWorkspaceStore.getState().openVaultNote('Inbox.md')
    typeIntoVaultNote('Inbox.md', '# Inbox\nfirst')
    await vi.advanceTimersByTimeAsync(500)
    typeIntoVaultNote('Inbox.md', '# Inbox\nfirst and second')
    await vi.advanceTimersByTimeAsync(500)
    expect(getNoteSaveState('Inbox.md')).toBe('unsaved')
    expect(await vaultAdapter.readVaultNoteText('Inbox.md')).toBe('# Inbox')
    await vi.advanceTimersByTimeAsync(300)
    await waitForQueuedVaultOperations()
    expect(getNoteSaveState('Inbox.md')).toBe('saved')
    expect(await vaultAdapter.readVaultNoteText('Inbox.md')).toBe('# Inbox\nfirst and second')
  })

  it('saves the latest text when typing continues during a slow save', async () => {
    let finishSlowWrite: () => void = () => undefined
    class SlowVaultAdapter extends PapelizInMemoryVaultAdapter {
      override async writeVaultNoteText(vaultNoteRelativePath: string, vaultNoteText: string) {
        if (vaultNoteText === 'first') await new Promise<void>((resolveSlowWrite) => (finishSlowWrite = resolveSlowWrite))
        await super.writeVaultNoteText(vaultNoteRelativePath, vaultNoteText)
      }
    }
    const vaultAdapter = await openTestVault([], new SlowVaultAdapter([{ vaultNoteRelativePath: 'Inbox.md', vaultNoteText: '' }]))
    await usePapelizWorkspaceStore.getState().openVaultNote('Inbox.md')
    typeIntoVaultNote('Inbox.md', 'first')
    await vi.advanceTimersByTimeAsync(700)
    expect(getNoteSaveState('Inbox.md')).toBe('saving')
    typeIntoVaultNote('Inbox.md', 'second')
    finishSlowWrite()
    await vi.advanceTimersByTimeAsync(700)
    await waitForQueuedVaultOperations()
    expect(await vaultAdapter.readVaultNoteText('Inbox.md')).toBe('second')
    expect(getNoteSaveState('Inbox.md')).toBe('saved')
  })

  it('keeps a tab open, with its changes, when the note could not be saved', async () => {
    class FullDiskVaultAdapter extends PapelizInMemoryVaultAdapter {
      override async writeVaultNoteText(): Promise<void> {
        throw new DOMException('The disk is full.', 'QuotaExceededError')
      }
    }
    await openTestVault([], new FullDiskVaultAdapter([{ vaultNoteRelativePath: 'Inbox.md', vaultNoteText: '' }]))
    await usePapelizWorkspaceStore.getState().openVaultNote('Inbox.md')
    typeIntoVaultNote('Inbox.md', 'precious words')
    await usePapelizWorkspaceStore.getState().closeVaultNoteTab('Inbox.md')
    const workspaceState = usePapelizWorkspaceStore.getState()
    expect(workspaceState.openNoteTabRelativePaths).toEqual(['Inbox.md'])
    expect(workspaceState.loadedVaultNotesByRelativePath['Inbox.md']?.draftVaultNoteText).toBe('precious words')
    expect(workspaceState.loadedVaultNotesByRelativePath['Inbox.md']?.noteSaveErrorMessage).toBe('Disk Full')
    expect(selectNewestWorkspaceNotice(workspaceState)?.workspaceNoticeKind).toBe('error')
    expect(selectNewestWorkspaceNotice(workspaceState)?.workspaceNoticeMessage).toBe('Couldn’t close “Inbox.md” because its changes aren’t saved yet.')
    // Its More Info window: the title, the steps, and the log written as the close ran.
    const closeIssueLogEntry = usePapelizWorkspaceIssueLogStore
      .getState()
      .workspaceIssueLogEntries.find((issueLogEntry) => issueLogEntry.workspaceIssueLogEntryId === selectNewestWorkspaceNotice(workspaceState)?.workspaceIssueLogEntryId)
    expect(closeIssueLogEntry).toMatchObject({
      workspaceNoticeTone: 'error',
      issueWindowTitle: 'Couldn’t Close Your Note',
      issueFixSteps: ['Press Try Again on the note to save its changes.', 'Close the tab again.'],
      issueFailure: { issueFailureCode: 'other' },
    })
    expect(closeIssueLogEntry?.issueLogLines.filter((issueLogLine) => issueLogLine.isIssueLogLineInShortLog).map((issueLogLine) => issueLogLine.issueLogLineWords)).toEqual([
      'Closing “Inbox”',
      'Saving its changes first',
      'The save failed because its changes aren’t saved yet',
      'Kept the tab open',
    ])
    expect(closeIssueLogEntry?.issueLogLines.at(-2)?.issueLogLineWords).toBe('Showed the notice: Couldn’t close “Inbox.md” because its changes aren’t saved yet.')
  })
})

describe('closing tabs from a tab’s menu', () => {
  // Every save of Stuck.md fails, as on a full disk.
  class StuckNoteVaultAdapter extends PapelizInMemoryVaultAdapter {
    override async writeVaultNoteText(vaultNoteRelativePath: string, vaultNoteText: string) {
      if (vaultNoteRelativePath === 'Stuck.md') throw new DOMException('The disk is full.', 'QuotaExceededError')
      await super.writeVaultNoteText(vaultNoteRelativePath, vaultNoteText)
    }
  }

  it('Close Others keeps the picked tab, brings it to the front, and saves the others first', async () => {
    const vaultAdapter = await openTestVault([
      { vaultNoteRelativePath: 'Inbox.md', vaultNoteText: '' },
      { vaultNoteRelativePath: 'Reading.md', vaultNoteText: '' },
      { vaultNoteRelativePath: 'Ideas.md', vaultNoteText: '' },
    ])
    for (const vaultNoteRelativePath of ['Inbox.md', 'Reading.md', 'Ideas.md']) await usePapelizWorkspaceStore.getState().openVaultNote(vaultNoteRelativePath)
    typeIntoVaultNote('Inbox.md', 'inbox words')
    await usePapelizWorkspaceStore.getState().closeOtherVaultNoteTabs('Reading.md')
    const workspaceState = usePapelizWorkspaceStore.getState()
    expect(workspaceState.openNoteTabRelativePaths).toEqual(['Reading.md'])
    expect(workspaceState.activeVaultNoteRelativePath).toBe('Reading.md')
    expect(Object.keys(workspaceState.loadedVaultNotesByRelativePath)).toEqual(['Reading.md'])
    expect(await vaultAdapter.readVaultNoteText('Inbox.md')).toBe('inbox words')
  })

  it('Close Others leaves a note that could not be saved open beside the picked tab', async () => {
    await openTestVault(
      [],
      new StuckNoteVaultAdapter([
        { vaultNoteRelativePath: 'Inbox.md', vaultNoteText: '' },
        { vaultNoteRelativePath: 'Stuck.md', vaultNoteText: '' },
      ]),
    )
    await usePapelizWorkspaceStore.getState().openVaultNote('Stuck.md')
    await usePapelizWorkspaceStore.getState().openVaultNote('Inbox.md')
    typeIntoVaultNote('Stuck.md', 'precious words')
    await usePapelizWorkspaceStore.getState().closeOtherVaultNoteTabs('Inbox.md')
    const workspaceState = usePapelizWorkspaceStore.getState()
    expect(workspaceState.openNoteTabRelativePaths).toEqual(['Stuck.md', 'Inbox.md'])
    expect(workspaceState.activeVaultNoteRelativePath).toBe('Inbox.md')
    expect(workspaceState.loadedVaultNotesByRelativePath['Stuck.md']?.draftVaultNoteText).toBe('precious words')
    expect(selectNewestWorkspaceNotice(workspaceState)?.workspaceNoticeKind).toBe('error')
  })

  it('Close All saves and closes every tab, leaving no note open', async () => {
    const vaultAdapter = await openTestVault([
      { vaultNoteRelativePath: 'Inbox.md', vaultNoteText: '' },
      { vaultNoteRelativePath: 'Reading.md', vaultNoteText: '' },
    ])
    await usePapelizWorkspaceStore.getState().openVaultNote('Inbox.md')
    await usePapelizWorkspaceStore.getState().openVaultNote('Reading.md')
    typeIntoVaultNote('Inbox.md', 'inbox words')
    typeIntoVaultNote('Reading.md', 'reading words')
    await usePapelizWorkspaceStore.getState().closeAllVaultNoteTabs()
    const workspaceState = usePapelizWorkspaceStore.getState()
    expect(workspaceState.openNoteTabRelativePaths).toEqual([])
    expect(workspaceState.activeVaultNoteRelativePath).toBeNull()
    expect(workspaceState.loadedVaultNotesByRelativePath).toEqual({})
    expect(await vaultAdapter.readVaultNoteText('Inbox.md')).toBe('inbox words')
    expect(await vaultAdapter.readVaultNoteText('Reading.md')).toBe('reading words')
  })

  it('Close All keeps a note that could not be saved open, with its changes', async () => {
    await openTestVault(
      [],
      new StuckNoteVaultAdapter([
        { vaultNoteRelativePath: 'Inbox.md', vaultNoteText: '' },
        { vaultNoteRelativePath: 'Stuck.md', vaultNoteText: '' },
      ]),
    )
    await usePapelizWorkspaceStore.getState().openVaultNote('Inbox.md')
    await usePapelizWorkspaceStore.getState().openVaultNote('Stuck.md')
    typeIntoVaultNote('Stuck.md', 'precious words')
    await usePapelizWorkspaceStore.getState().closeAllVaultNoteTabs()
    const workspaceState = usePapelizWorkspaceStore.getState()
    expect(workspaceState.openNoteTabRelativePaths).toEqual(['Stuck.md'])
    expect(workspaceState.activeVaultNoteRelativePath).toBe('Stuck.md')
    expect(workspaceState.loadedVaultNotesByRelativePath['Stuck.md']?.draftVaultNoteText).toBe('precious words')
    expect(selectNewestWorkspaceNotice(workspaceState)?.workspaceNoticeMessage).toBe('Couldn’t close “Stuck.md” because its changes aren’t saved yet.')
  })
})

describe('renaming', () => {
  it('saves pending changes first, then keeps saving under the new name', async () => {
    const vaultAdapter = await openTestVault([{ vaultNoteRelativePath: 'Inbox.md', vaultNoteText: '' }])
    await usePapelizWorkspaceStore.getState().openVaultNote('Inbox.md')
    typeIntoVaultNote('Inbox.md', 'draft')
    const vaultEntryRenameResult = await usePapelizWorkspaceStore.getState().renameVaultEntry('Inbox.md', 'Today')
    expect(vaultEntryRenameResult).toEqual({ vaultEntryRenameOutcome: 'renamed', renamedVaultEntryRelativePath: 'Today.md' })
    expect(await vaultAdapter.readVaultNoteText('Today.md')).toBe('draft')
    expect(usePapelizWorkspaceStore.getState().openNoteTabRelativePaths).toEqual(['Today.md'])
    expect(usePapelizWorkspaceStore.getState().activeVaultNoteRelativePath).toBe('Today.md')
    typeIntoVaultNote('Today.md', 'draft, then more')
    await vi.advanceTimersByTimeAsync(700)
    await waitForQueuedVaultOperations()
    expect(await vaultAdapter.readVaultNoteText('Today.md')).toBe('draft, then more')
    await expect(vaultAdapter.readVaultNoteText('Inbox.md')).rejects.toThrow()
  })

  it('moves open tabs along when their folder is renamed', async () => {
    await openTestVault([
      { vaultNoteRelativePath: 'Ideas/A.md', vaultNoteText: 'a' },
      { vaultNoteRelativePath: 'Ideas/B.md', vaultNoteText: 'b' },
      { vaultNoteRelativePath: 'Ideas 2/C.md', vaultNoteText: 'c' },
    ])
    for (const vaultNoteRelativePath of ['Ideas/A.md', 'Ideas/B.md', 'Ideas 2/C.md']) await usePapelizWorkspaceStore.getState().openVaultNote(vaultNoteRelativePath)
    await usePapelizWorkspaceStore.getState().renameVaultEntry('Ideas', 'Projects')
    const workspaceState = usePapelizWorkspaceStore.getState()
    expect(workspaceState.openNoteTabRelativePaths).toEqual(['Projects/A.md', 'Projects/B.md', 'Ideas 2/C.md'])
    expect(workspaceState.expandedVaultFolderRelativePaths).toEqual({ Projects: true, 'Ideas 2': true })
  })

  it('refuses names that are taken or that a disk would not accept', async () => {
    await openTestVault([
      { vaultNoteRelativePath: 'Inbox.md', vaultNoteText: '' },
      { vaultNoteRelativePath: 'Other.md', vaultNoteText: '' },
    ])
    expect(await usePapelizWorkspaceStore.getState().renameVaultEntry('Inbox.md', 'other')).toMatchObject({ vaultEntryRenameOutcome: 'refused' })
    expect(await usePapelizWorkspaceStore.getState().renameVaultEntry('Inbox.md', 'Plan: week 1')).toMatchObject({ vaultEntryRenameOutcome: 'refused' })
    expect(await usePapelizWorkspaceStore.getState().renameVaultEntry('Inbox.md', '.hidden')).toMatchObject({ vaultEntryRenameOutcome: 'refused' })
  })
})

describe('open-note tabs', () => {
  it('reorders open tabs when one is dragged, and ignores tabs that are not open', async () => {
    await openTestVault([
      { vaultNoteRelativePath: 'A.md', vaultNoteText: '' },
      { vaultNoteRelativePath: 'B.md', vaultNoteText: '' },
      { vaultNoteRelativePath: 'C.md', vaultNoteText: '' },
    ])
    for (const vaultNoteRelativePath of ['A.md', 'B.md', 'C.md']) await usePapelizWorkspaceStore.getState().openVaultNote(vaultNoteRelativePath)
    usePapelizWorkspaceStore.getState().moveVaultNoteTab('A.md', 2)
    expect(usePapelizWorkspaceStore.getState().openNoteTabRelativePaths).toEqual(['B.md', 'C.md', 'A.md'])
    usePapelizWorkspaceStore.getState().moveVaultNoteTab('C.md', -4)
    expect(usePapelizWorkspaceStore.getState().openNoteTabRelativePaths).toEqual(['C.md', 'B.md', 'A.md'])
    usePapelizWorkspaceStore.getState().moveVaultNoteTab('Missing.md', 0)
    expect(usePapelizWorkspaceStore.getState().openNoteTabRelativePaths).toEqual(['C.md', 'B.md', 'A.md'])
    expect(usePapelizWorkspaceStore.getState().activeVaultNoteRelativePath).toBe('C.md')
  })
})

describe('remembered note tabs', () => {
  async function openRememberingTestVault(papelizVaultId: string, vaultAdapter: PapelizVaultAdapter, firstVaultNoteRelativePathToOpen: string | null = null) {
    await usePapelizWorkspaceStore.getState().openVaultInWorkspace(
      { papelizVaultId, papelizVaultDisplayName: 'Garden', papelizVaultAdapter: vaultAdapter },
      { firstVaultNoteRelativePathToOpen, firstNoteViewMode: 'md-code', expandAllTopLevelFolders: false },
    )
  }

  async function createGardenFolderVaultAdapter(fakeVaultFileContentsByRelativePath: Record<string, string>) {
    const fakeVaultRootHandle = await createPapelizFakeVaultFolder('Garden', fakeVaultFileContentsByRelativePath)
    return new PapelizFolderOnDiskVaultAdapter(fakeVaultRootHandle.asFileSystemDirectoryHandle())
  }

  it('reopens a vault with its tabs in order and the note that was in front', async () => {
    const vaultAdapter = await createGardenFolderVaultAdapter({ 'Inbox.md': '# Inbox', 'Projects/Plan.md': '# Plan', 'Reading.md': '# Reading' })
    await openRememberingTestVault('remembering-vault', vaultAdapter)
    for (const vaultNoteRelativePath of ['Inbox.md', 'Projects/Plan.md', 'Reading.md']) await usePapelizWorkspaceStore.getState().openVaultNote(vaultNoteRelativePath)
    usePapelizWorkspaceStore.getState().moveVaultNoteTab('Reading.md', 0)
    await usePapelizWorkspaceStore.getState().openVaultNote('Projects/Plan.md')
    await usePapelizWorkspaceStore.getState().closeVaultInWorkspace()
    expect(usePapelizWorkspaceStore.getState().openNoteTabRelativePaths).toEqual([])

    await openRememberingTestVault('remembering-vault', vaultAdapter)
    const reopenedWorkspaceState = usePapelizWorkspaceStore.getState()
    expect(reopenedWorkspaceState.openNoteTabRelativePaths).toEqual(['Reading.md', 'Inbox.md', 'Projects/Plan.md'])
    expect(reopenedWorkspaceState.activeVaultNoteRelativePath).toBe('Projects/Plan.md')
    expect(reopenedWorkspaceState.loadedVaultNotesByRelativePath['Projects/Plan.md']).toMatchObject({ noteLoadState: 'loaded', draftVaultNoteText: '# Plan' })
    // The others load when their tab is picked.
    expect(reopenedWorkspaceState.loadedVaultNotesByRelativePath['Inbox.md']).toBeUndefined()
    expect(reopenedWorkspaceState.expandedVaultFolderRelativePaths).toEqual({ Projects: true })
  })

  it('leaves out notes that are gone without a word, and brings the next tab forward when the front one is gone', async () => {
    rememberTestNoteTabs('vault-with-gone-notes', ['Inbox.md', 'Deleted.md', 'Moved/Plan.md', 'Reading.md'], 'Moved/Plan.md')
    await openRememberingTestVault('vault-with-gone-notes', await createGardenFolderVaultAdapter({ 'Inbox.md': '# Inbox', 'Reading.md': '# Reading' }))
    expect(usePapelizWorkspaceStore.getState().openNoteTabRelativePaths).toEqual(['Inbox.md', 'Reading.md'])
    expect(usePapelizWorkspaceStore.getState().activeVaultNoteRelativePath).toBe('Reading.md')
    expect(selectNewestWorkspaceNotice(usePapelizWorkspaceStore.getState())).toBeNull()
  })

  it('starts empty when none of the remembered notes are left', async () => {
    rememberTestNoteTabs('vault-with-every-note-gone', ['Deleted.md'], 'Deleted.md')
    await openRememberingTestVault('vault-with-every-note-gone', await createGardenFolderVaultAdapter({ 'Inbox.md': '# Inbox' }))
    expect(usePapelizWorkspaceStore.getState().openNoteTabRelativePaths).toEqual([])
    expect(usePapelizWorkspaceStore.getState().activeVaultNoteRelativePath).toBeNull()
  })

  it('opens the note asked for instead, and remembers nothing for the sample vault', async () => {
    rememberTestNoteTabs('vault-opened-at-a-note', ['Inbox.md'], 'Inbox.md')
    await openRememberingTestVault('vault-opened-at-a-note', await createGardenFolderVaultAdapter({ 'Inbox.md': '# Inbox', 'Reading.md': '# Reading' }), 'Reading.md')
    expect(usePapelizWorkspaceStore.getState().openNoteTabRelativePaths).toEqual(['Reading.md'])

    rememberTestNoteTabs('sample-vault', ['Inbox.md'], 'Inbox.md')
    await openRememberingTestVault('sample-vault', new PapelizInMemoryVaultAdapter([{ vaultNoteRelativePath: 'Inbox.md', vaultNoteText: '' }]))
    expect(usePapelizWorkspaceStore.getState().openNoteTabRelativePaths).toEqual([])
    await usePapelizWorkspaceStore.getState().openVaultNote('Inbox.md')
    expect(rememberedTestNoteTabsByVaultId.get('sample-vault')?.rememberedNoteTabsWrittenAt).toBe('2026-10-31T09:00:00.000Z')
  })

  it('follows a renamed note and a closed tab', async () => {
    await openRememberingTestVault('vault-with-renames', await createGardenFolderVaultAdapter({ 'Inbox.md': '# Inbox', 'Reading.md': '# Reading' }))
    await usePapelizWorkspaceStore.getState().openVaultNote('Inbox.md')
    await usePapelizWorkspaceStore.getState().openVaultNote('Reading.md')
    await usePapelizWorkspaceStore.getState().renameVaultEntry('Reading.md', 'Books')
    await usePapelizWorkspaceStore.getState().closeVaultNoteTab('Inbox.md')
    expect(rememberedTestNoteTabsByVaultId.get('vault-with-renames')).toMatchObject({
      rememberedNoteTabRelativePaths: ['Books.md'],
      rememberedActiveVaultNoteRelativePath: 'Books.md',
    })
  })
})

describe('revealing an entry in the file list', () => {
  it('opens the list and expands the folders on the way, and the folder itself', async () => {
    await openTestVault([{ vaultNoteRelativePath: 'Projects/Garden/Beds.md', vaultNoteText: '' }])
    usePapelizWorkspaceStore.getState().setExplorerPanelOpen(false)
    usePapelizWorkspaceStore.getState().revealVaultEntryInFileList('Projects/Garden', 'folder')
    const workspaceState = usePapelizWorkspaceStore.getState()
    expect(workspaceState.isExplorerPanelOpen).toBe(true)
    expect(workspaceState.expandedVaultFolderRelativePaths['Projects']).toBe(true)
    expect(workspaceState.expandedVaultFolderRelativePaths['Projects/Garden']).toBe(true)
  })
})

describe('moving into another folder', () => {
  it('moves a note with its open tab into a folder and back to the top', async () => {
    const vaultAdapter = await openTestVault([
      { vaultNoteRelativePath: 'Inbox.md', vaultNoteText: 'keep me' },
      { vaultNoteRelativePath: 'Projects/Plan.md', vaultNoteText: '' },
    ])
    await usePapelizWorkspaceStore.getState().openVaultNote('Inbox.md')
    await usePapelizWorkspaceStore.getState().moveVaultEntryIntoFolder('Inbox.md', 'Projects')
    let workspaceState = usePapelizWorkspaceStore.getState()
    expect(workspaceState.activeVaultNoteRelativePath).toBe('Projects/Inbox.md')
    expect(workspaceState.openNoteTabRelativePaths).toEqual(['Projects/Inbox.md'])
    expect(await vaultAdapter.readVaultNoteText('Projects/Inbox.md')).toBe('keep me')
    expect(selectNewestWorkspaceNotice(workspaceState)?.workspaceNoticeMessage).toBe('Moved “Inbox.md” to “Projects” successfully.')
    await usePapelizWorkspaceStore.getState().moveVaultEntryIntoFolder('Projects/Inbox.md', '')
    workspaceState = usePapelizWorkspaceStore.getState()
    expect(workspaceState.activeVaultNoteRelativePath).toBe('Inbox.md')
  })

  it('refuses a taken name and a folder going into itself', async () => {
    await openTestVault([
      { vaultNoteRelativePath: 'Plan.md', vaultNoteText: '' },
      { vaultNoteRelativePath: 'Projects/Plan.md', vaultNoteText: '' },
      { vaultNoteRelativePath: 'Projects/Garden/Beds.md', vaultNoteText: '' },
    ])
    await usePapelizWorkspaceStore.getState().moveVaultEntryIntoFolder('Plan.md', 'Projects')
    expect(selectNewestWorkspaceNotice(usePapelizWorkspaceStore.getState())?.workspaceNoticeMessage).toBe(
      'Couldn’t move “Plan.md” because “Projects” already contains a note with that name.',
    )
    await usePapelizWorkspaceStore.getState().moveVaultEntryIntoFolder('Projects', 'Projects/Garden')
    expect(selectNewestWorkspaceNotice(usePapelizWorkspaceStore.getState())?.workspaceNoticeMessage).toBe(
      'Couldn’t move “Projects” because a folder can’t go inside itself.',
    )
    const vaultEntryPaths = usePapelizWorkspaceStore.getState().vaultTreeEntries.map((vaultTreeEntry) => vaultTreeEntry.vaultEntryRelativePath)
    expect(vaultEntryPaths).toContain('Plan.md')
    expect(vaultEntryPaths).toContain('Projects/Garden/Beds.md')
  })
})

describe('the file list order', () => {
  it('moves an entry up and down among its folder, and places a dragged one before another', async () => {
    await openTestVault([
      { vaultNoteRelativePath: 'A.md', vaultNoteText: '' },
      { vaultNoteRelativePath: 'B.md', vaultNoteText: '' },
      { vaultNoteRelativePath: 'C.md', vaultNoteText: '' },
      { vaultNoteRelativePath: 'Projects/Plan.md', vaultNoteText: '' },
    ])
    const rootOrder = () => usePapelizWorkspaceStore.getState().vaultEntryOrder['']
    usePapelizWorkspaceStore.getState().moveVaultEntryUpOrDown('C.md', 'up')
    expect(rootOrder()).toEqual(['Projects', 'A.md', 'C.md', 'B.md'])
    usePapelizWorkspaceStore.getState().moveVaultEntryUpOrDown('Projects', 'up')
    expect(rootOrder()).toEqual(['Projects', 'A.md', 'C.md', 'B.md'])
    await usePapelizWorkspaceStore.getState().placeVaultEntryInFolder('B.md', '', { vaultEntryPlacementKind: 'before', anchorVaultEntryName: 'Projects' })
    expect(rootOrder()).toEqual(['B.md', 'Projects', 'A.md', 'C.md'])
  })

  it('keeps a renamed entry in its place, and moves a dragged one into a folder at a spot', async () => {
    await openTestVault([
      { vaultNoteRelativePath: 'A.md', vaultNoteText: '' },
      { vaultNoteRelativePath: 'B.md', vaultNoteText: '' },
      { vaultNoteRelativePath: 'Projects/Plan.md', vaultNoteText: '' },
      { vaultNoteRelativePath: 'Projects/Tasks.md', vaultNoteText: '' },
    ])
    usePapelizWorkspaceStore.getState().moveVaultEntryUpOrDown('B.md', 'up')
    await usePapelizWorkspaceStore.getState().renameVaultEntry('B.md', 'Today')
    expect(usePapelizWorkspaceStore.getState().vaultEntryOrder['']).toEqual(['Projects', 'Today.md', 'A.md'])
    await usePapelizWorkspaceStore
      .getState()
      .placeVaultEntryInFolder('A.md', 'Projects', { vaultEntryPlacementKind: 'after', anchorVaultEntryName: 'Plan.md' })
    const workspaceState = usePapelizWorkspaceStore.getState()
    expect(workspaceState.vaultEntryOrder['Projects']).toEqual(['Plan.md', 'A.md', 'Tasks.md'])
    expect(workspaceState.vaultEntryOrder['']).toEqual(['Projects', 'Today.md'])
  })

  it('saves the order in the vault and finds it there when the vault opens again', async () => {
    const vaultAdapter = await openTestVault([
      { vaultNoteRelativePath: 'A.md', vaultNoteText: '' },
      { vaultNoteRelativePath: 'B.md', vaultNoteText: '' },
    ])
    usePapelizWorkspaceStore.getState().moveVaultEntryUpOrDown('B.md', 'up')
    await vi.waitFor(async () => expect(await vaultAdapter.readPapelizVaultSettingsFile('file-list-order.json')).toContain('"B.md"'))
    await usePapelizWorkspaceStore.getState().closeVaultInWorkspace()
    expect(usePapelizWorkspaceStore.getState().vaultEntryOrder).toEqual({})
    await openTestVault([], vaultAdapter)
    expect(usePapelizWorkspaceStore.getState().vaultEntryOrder['']).toEqual(['B.md', 'A.md'])
  })
})

describe('duplicate, copy and paste', () => {
  it('duplicates a note beside the original, right after it in a chosen order', async () => {
    const vaultAdapter = await openTestVault([
      { vaultNoteRelativePath: 'A.md', vaultNoteText: 'first' },
      { vaultNoteRelativePath: 'B.md', vaultNoteText: '' },
    ])
    usePapelizWorkspaceStore.getState().moveVaultEntryUpOrDown('B.md', 'up')
    await usePapelizWorkspaceStore.getState().duplicateVaultEntry('A.md')
    await usePapelizWorkspaceStore.getState().duplicateVaultEntry('A.md')
    expect(await vaultAdapter.readVaultNoteText('A copy.md')).toBe('first')
    expect(await vaultAdapter.readVaultNoteText('A copy 2.md')).toBe('first')
    expect(usePapelizWorkspaceStore.getState().vaultEntryOrder['']).toEqual(['B.md', 'A.md', 'A copy 2.md', 'A copy.md'])
  })

  it('pastes a copied folder into another folder, under its own name when free', async () => {
    const vaultAdapter = await openTestVault([
      { vaultNoteRelativePath: 'Guides/Links.md', vaultNoteText: 'links' },
      { vaultNoteRelativePath: 'Archive/Old.md', vaultNoteText: '' },
    ])
    usePapelizWorkspaceStore.getState().copyVaultEntryForPaste({ vaultEntryRelativePath: 'Guides', vaultEntryKind: 'folder' })
    await usePapelizWorkspaceStore.getState().pasteCopiedVaultEntry('Archive')
    expect(await vaultAdapter.readVaultNoteText('Archive/Guides/Links.md')).toBe('links')
    await usePapelizWorkspaceStore.getState().pasteCopiedVaultEntry('')
    expect(await vaultAdapter.readVaultNoteText('Guides copy/Links.md')).toBe('links')
    await usePapelizWorkspaceStore.getState().pasteCopiedVaultEntry('Guides')
    expect(selectNewestWorkspaceNotice(usePapelizWorkspaceStore.getState())?.workspaceNoticeMessage).toBe('Couldn’t paste “Guides” because a folder can’t go inside itself.')
  })
})

describe('editing locks', () => {
  it('locks the notes in a locked folder, keeps the lock through a rename and in the vault, and drops it with the trash', async () => {
    const vaultAdapter = await openTestVault([
      { vaultNoteRelativePath: 'Projects/Plan.md', vaultNoteText: '' },
      { vaultNoteRelativePath: 'Inbox.md', vaultNoteText: '' },
    ])
    await usePapelizWorkspaceStore.getState().openVaultNote('Projects/Plan.md')
    expect(selectActiveVaultNoteLockingEntry(usePapelizWorkspaceStore.getState())).toBeNull()
    usePapelizWorkspaceStore.getState().setVaultEntryEditingLocked('Projects', true)
    expect(selectActiveVaultNoteLockingEntry(usePapelizWorkspaceStore.getState())).toBe('Projects')
    await usePapelizWorkspaceStore.getState().renameVaultEntry('Projects', 'Work')
    expect(usePapelizWorkspaceStore.getState().lockedVaultEntryRelativePaths).toEqual(['Work'])
    expect(selectActiveVaultNoteLockingEntry(usePapelizWorkspaceStore.getState())).toBe('Work')
    await vi.waitFor(async () => expect(await vaultAdapter.readPapelizVaultSettingsFile('locked-entries.json')).toContain('"Work"'))
    await usePapelizWorkspaceStore.getState().closeVaultInWorkspace()
    await openTestVault([], vaultAdapter)
    expect(usePapelizWorkspaceStore.getState().lockedVaultEntryRelativePaths).toEqual(['Work'])
    await usePapelizWorkspaceStore.getState().moveVaultEntryToTrash('Work')
    expect(usePapelizWorkspaceStore.getState().lockedVaultEntryRelativePaths).toEqual([])
  })

  it('brings a trashed entry’s lock, color and icon back with Undo and with Restore', async () => {
    const vaultAdapter = await openTestVault([
      { vaultNoteRelativePath: 'Projects/Plan.md', vaultNoteText: '' },
      { vaultNoteRelativePath: 'Inbox.md', vaultNoteText: '' },
    ])
    usePapelizWorkspaceStore.getState().setVaultEntryEditingLocked('Inbox.md', true)
    usePapelizWorkspaceStore.getState().setVaultEntryLook('Inbox.md', { lookColor: 'green', lookIconName: 'rocket' })
    usePapelizWorkspaceStore.getState().setVaultEntryEditingLocked('Projects', true)
    usePapelizWorkspaceStore.getState().setVaultEntryLook('Projects/Plan.md', { lookColor: 'red' })

    await usePapelizWorkspaceStore.getState().moveVaultEntryToTrash('Inbox.md')
    expect(usePapelizWorkspaceStore.getState().lockedVaultEntryRelativePaths).toEqual(['Projects'])
    expect(usePapelizWorkspaceStore.getState().vaultEntryLooks['Inbox.md']).toBeUndefined()
    selectNewestWorkspaceNotice(usePapelizWorkspaceStore.getState())?.workspaceNoticeAction?.onWorkspaceNoticeAction()
    await vi.waitFor(() => expect(usePapelizWorkspaceStore.getState().lockedVaultEntryRelativePaths).toContain('Inbox.md'))
    expect(usePapelizWorkspaceStore.getState().vaultEntryLooks['Inbox.md']).toEqual({ lookColor: 'green', lookIconName: 'rocket' })

    // A folder comes back with its own lock and the looks inside it, and they stay after a reopen.
    await usePapelizWorkspaceStore.getState().moveVaultEntryToTrash('Projects')
    expect(usePapelizWorkspaceStore.getState().lockedVaultEntryRelativePaths).toEqual(['Inbox.md'])
    expect(await usePapelizWorkspaceStore.getState().restoreVaultEntryFromTrash('.trash/Projects', 'folder')).toBe('Projects')
    expect(usePapelizWorkspaceStore.getState().lockedVaultEntryRelativePaths).toEqual(['Inbox.md', 'Projects'])
    expect(usePapelizWorkspaceStore.getState().vaultEntryLooks['Projects/Plan.md']).toEqual({ lookColor: 'red' })
    await waitForQueuedVaultOperations()
    await vi.waitFor(async () => expect(await vaultAdapter.readPapelizVaultSettingsFile('trash-origins.json')).not.toContain('trashedEntry'))
    await usePapelizWorkspaceStore.getState().closeVaultInWorkspace()
    await openTestVault([], vaultAdapter)
    expect(usePapelizWorkspaceStore.getState().lockedVaultEntryRelativePaths).toEqual(['Inbox.md', 'Projects'])
    expect(usePapelizWorkspaceStore.getState().vaultEntryLooks['Projects/Plan.md']).toEqual({ lookColor: 'red' })
  })
})

describe('creating and moving to the trash', () => {
  it('picks a free name for a new note and, with the file list showing, starts renaming it there', async () => {
    await openTestVault([{ vaultNoteRelativePath: 'Untitled.md', vaultNoteText: '' }])
    usePapelizWorkspaceStore.getState().setExplorerPanelOpen(true)
    await usePapelizWorkspaceStore.getState().createVaultNoteInFolder('')
    const workspaceState = usePapelizWorkspaceStore.getState()
    expect(workspaceState.activeVaultNoteRelativePath).toBe('Untitled 2.md')
    expect(workspaceState.vaultEntryBeingRenamedRelativePath).toBe('Untitled 2.md')
  })

  it('never opens a closed file list for a new note: the note opens as Untitled, with no name box', async () => {
    await openTestVault([{ vaultNoteRelativePath: 'Untitled.md', vaultNoteText: '' }])
    usePapelizWorkspaceStore.getState().setExplorerPanelOpen(false)
    await usePapelizWorkspaceStore.getState().createVaultNoteInFolder('')
    const workspaceState = usePapelizWorkspaceStore.getState()
    expect(workspaceState.isExplorerPanelOpen).toBe(false)
    expect(workspaceState.activeVaultNoteRelativePath).toBe('Untitled 2.md')
    expect(workspaceState.vaultEntryBeingRenamedRelativePath).toBeNull()
    expect(workspaceState.newVaultNoteBeingNamedRelativePath).toBeNull()
    // New Folder still opens the list, for its name box there.
    usePapelizWorkspaceStore.getState().createVaultFolderInFolder('')
    expect(usePapelizWorkspaceStore.getState().isExplorerPanelOpen).toBe(true)
  })

  it('takes a new note back on Escape while it is empty, and keeps any other', async () => {
    const vaultAdapter = await openTestVault([{ vaultNoteRelativePath: 'Inbox.md', vaultNoteText: 'hello' }])
    await usePapelizWorkspaceStore.getState().openVaultNote('Inbox.md')
    // The name box, and its Escape, are in the file list, so it shows.
    usePapelizWorkspaceStore.getState().setExplorerPanelOpen(true)
    await usePapelizWorkspaceStore.getState().createVaultNoteInFolder('')
    expect(usePapelizWorkspaceStore.getState().newVaultNoteBeingNamedRelativePath).toBe('Untitled.md')
    expect(await usePapelizWorkspaceStore.getState().cancelRenamingVaultEntry()).toBe(true)
    let workspaceState = usePapelizWorkspaceStore.getState()
    expect(workspaceState.openNoteTabRelativePaths).toEqual(['Inbox.md'])
    expect(workspaceState.activeVaultNoteRelativePath).toBe('Inbox.md')
    expect(workspaceState.vaultTreeEntries.map((vaultTreeEntry) => vaultTreeEntry.vaultEntryRelativePath)).toEqual(['Inbox.md'])
    await expect(vaultAdapter.readVaultNoteText('Untitled.md')).rejects.toThrow()

    // Escape on a rename of a note that already was there only stops renaming.
    usePapelizWorkspaceStore.getState().startRenamingVaultEntry('Inbox.md')
    expect(await usePapelizWorkspaceStore.getState().cancelRenamingVaultEntry()).toBe(false)
    expect(await vaultAdapter.readVaultNoteText('Inbox.md')).toBe('hello')

    // A new note kept by clicking away stays a note on a later rename's Escape.
    await usePapelizWorkspaceStore.getState().createVaultNoteInFolder('')
    usePapelizWorkspaceStore.getState().stopRenamingVaultEntry()
    usePapelizWorkspaceStore.getState().startRenamingVaultEntry('Untitled.md')
    expect(await usePapelizWorkspaceStore.getState().cancelRenamingVaultEntry()).toBe(false)
    expect(await vaultAdapter.readVaultNoteText('Untitled.md')).toBe('')

    // A new note written in stays too.
    await usePapelizWorkspaceStore.getState().createVaultNoteInFolder('')
    workspaceState = usePapelizWorkspaceStore.getState()
    const writtenNewVaultNote = workspaceState.loadedVaultNotesByRelativePath['Untitled 2.md']
    workspaceState.updateVaultNoteDraftText(writtenNewVaultNote?.loadedNoteSessionId ?? -1, 'a start')
    expect(await usePapelizWorkspaceStore.getState().cancelRenamingVaultEntry()).toBe(false)
    expect(usePapelizWorkspaceStore.getState().openNoteTabRelativePaths).toContain('Untitled 2.md')
  })

  it('keeps a new note on Escape when its file has text the tab never saw', async () => {
    const vaultAdapter = await openTestVault([])
    await usePapelizWorkspaceStore.getState().createVaultNoteInFolder('')
    // Another app writes into the file meanwhile.
    await vaultAdapter.writeVaultNoteText('Untitled.md', 'from elsewhere')
    expect(await usePapelizWorkspaceStore.getState().cancelRenamingVaultEntry()).toBe(false)
    expect(await vaultAdapter.readVaultNoteText('Untitled.md')).toBe('from elsewhere')
  })

  it('creates the note an unresolved wikilink points to, with its folders', async () => {
    const vaultAdapter = await openTestVault([{ vaultNoteRelativePath: 'Inbox.md', vaultNoteText: '' }])
    await usePapelizWorkspaceStore.getState().openOrCreateVaultNoteForWikilinkTarget(null, 'Plans/Next week')
    expect(await vaultAdapter.readVaultNoteText('Plans/Next week.md')).toBe('')
    const workspaceState = usePapelizWorkspaceStore.getState()
    expect(workspaceState.activeVaultNoteRelativePath).toBe('Plans/Next week.md')
    expect(workspaceState.vaultTreeEntries).toContainEqual({ vaultEntryRelativePath: 'Plans', vaultEntryKind: 'folder' })
  })

  it('moves a note to the trash, closes its tab and says where it went', async () => {
    const vaultAdapter = await openTestVault([
      { vaultNoteRelativePath: 'Inbox.md', vaultNoteText: 'keep me' },
      { vaultNoteRelativePath: 'Other.md', vaultNoteText: '' },
    ])
    await usePapelizWorkspaceStore.getState().openVaultNote('Other.md')
    await usePapelizWorkspaceStore.getState().openVaultNote('Inbox.md')
    await usePapelizWorkspaceStore.getState().moveVaultEntryToTrash('Inbox.md')
    const workspaceState = usePapelizWorkspaceStore.getState()
    expect(workspaceState.openNoteTabRelativePaths).toEqual(['Other.md'])
    expect(workspaceState.activeVaultNoteRelativePath).toBe('Other.md')
    expect(selectNewestWorkspaceNotice(workspaceState)?.workspaceNoticeMessage).toBe('Moved “Inbox.md” to the trash. You can restore it from there.')
    expect(await vaultAdapter.readVaultNoteText('.trash/Inbox.md')).toBe('keep me')
    expect(workspaceState.vaultTreeEntries.map((vaultTreeEntry) => vaultTreeEntry.vaultEntryRelativePath)).toEqual(['Other.md'])
  })

  it('takes a note that is gone from the folder off the file list when it fails to open', async () => {
    const vaultAdapter = await openTestVault([
      { vaultNoteRelativePath: 'Inbox.md', vaultNoteText: '' },
      { vaultNoteRelativePath: 'Other.md', vaultNoteText: '' },
    ])
    // Another app moves it away; this tab still lists it.
    await vaultAdapter.moveVaultEntryToTrash('Inbox.md')
    await usePapelizWorkspaceStore.getState().openVaultNote('Inbox.md')
    const workspaceState = usePapelizWorkspaceStore.getState()
    expect(workspaceState.loadedVaultNotesByRelativePath['Inbox.md']?.noteLoadState).toBe('load-failed')
    expect(workspaceState.vaultTreeEntries.map((vaultTreeEntry) => vaultTreeEntry.vaultEntryRelativePath)).toEqual(['Other.md'])
    await usePapelizWorkspaceStore.getState().closeVaultNoteTab('Inbox.md')
    expect(usePapelizWorkspaceStore.getState().openNoteTabRelativePaths).toEqual([])
  })

  it('makes a new folder only once its name is confirmed, so Escape leaves none behind', async () => {
    await openTestVault([{ vaultNoteRelativePath: 'Projects/Plan.md', vaultNoteText: '' }])
    const listFolderPaths = () =>
      usePapelizWorkspaceStore
        .getState()
        .vaultTreeEntries.filter((vaultTreeEntry) => vaultTreeEntry.vaultEntryKind === 'folder')
        .map((vaultTreeEntry) => vaultTreeEntry.vaultEntryRelativePath)
    await usePapelizWorkspaceStore.getState().createVaultFolderInFolder('Projects')
    expect(usePapelizWorkspaceStore.getState().newVaultFolderParentRelativePath).toBe('Projects')
    expect(usePapelizWorkspaceStore.getState().expandedVaultFolderRelativePaths['Projects']).toBe(true)
    usePapelizWorkspaceStore.getState().cancelNamingNewVaultFolder()
    expect(usePapelizWorkspaceStore.getState().newVaultFolderParentRelativePath).toBeNull()
    expect(listFolderPaths()).toEqual(['Projects'])

    await usePapelizWorkspaceStore.getState().createVaultFolderInFolder('Projects')
    expect(await usePapelizWorkspaceStore.getState().finishNamingNewVaultFolder('Plan.md')).toEqual({
      newVaultFolderNamingOutcome: 'refused',
      newVaultFolderNameProblem: 'A note or folder named “Plan.md” is already there. Pick another name.',
      newVaultFolderNameFailure: 'Name Taken',
    })
    expect(await usePapelizWorkspaceStore.getState().finishNamingNewVaultFolder('  Drafts ')).toEqual({
      newVaultFolderNamingOutcome: 'created',
      newVaultFolderRelativePath: 'Projects/Drafts',
    })
    expect(usePapelizWorkspaceStore.getState().newVaultFolderParentRelativePath).toBeNull()
    expect(listFolderPaths()).toEqual(['Projects', 'Projects/Drafts'])
  })

  it('restores a trashed note where it was, by Undo or later from the trash, under a free name', async () => {
    const vaultAdapter = await openTestVault([
      { vaultNoteRelativePath: 'Projects/Inbox.md', vaultNoteText: 'first' },
      { vaultNoteRelativePath: 'Inbox.md', vaultNoteText: 'second' },
    ])
    await usePapelizWorkspaceStore.getState().openVaultNote('Projects/Inbox.md')
    await usePapelizWorkspaceStore.getState().moveVaultEntryToTrash('Projects/Inbox.md')
    const trashNotice = selectNewestWorkspaceNotice(usePapelizWorkspaceStore.getState())
    expect(trashNotice?.workspaceNoticeAction?.workspaceNoticeActionLabel).toBe('Undo')
    // Undo puts it back in its folder and opens it again.
    trashNotice?.workspaceNoticeAction?.onWorkspaceNoticeAction()
    await vi.waitFor(() => expect(usePapelizWorkspaceStore.getState().activeVaultNoteRelativePath).toBe('Projects/Inbox.md'))
    expect(await vaultAdapter.readVaultNoteText('Projects/Inbox.md')).toBe('first')
    expect(selectNewestWorkspaceNotice(usePapelizWorkspaceStore.getState())?.workspaceNoticeMessage).toBe('Restored “Inbox.md” from the trash to “Projects”.')

    // Both go to the trash; the second lands as "Inbox 2.md" there, and still knows its place.
    await usePapelizWorkspaceStore.getState().moveVaultEntryToTrash('Projects/Inbox.md')
    await usePapelizWorkspaceStore.getState().moveVaultEntryToTrash('Inbox.md')
    expect(await vaultAdapter.readPapelizVaultSettingsFile('trash-origins.json')).toContain('".trash/Inbox 2.md": "Inbox.md"')
    // Meanwhile a new note took the first one's name.
    await vaultAdapter.createVaultNote('Projects/Inbox.md', 'newer')
    await usePapelizWorkspaceStore.getState().refreshVaultTree()
    expect(await usePapelizWorkspaceStore.getState().restoreVaultEntryFromTrash('.trash/Inbox.md', 'note')).toBe('Projects/Inbox 2.md')
    expect(await usePapelizWorkspaceStore.getState().restoreVaultEntryFromTrash('.trash/Inbox 2.md', 'note')).toBe('Inbox.md')
    expect(await vaultAdapter.readVaultNoteText('Projects/Inbox 2.md')).toBe('first')
    expect(await vaultAdapter.readVaultNoteText('Inbox.md')).toBe('second')
    await waitForQueuedVaultOperations()
    await vi.waitFor(async () => expect(await vaultAdapter.readPapelizVaultSettingsFile('trash-origins.json')).toContain('"trashOrigins": {}'))
  })

  it('restores a trashed folder with its notes, making its folder again, and a note from inside a trashed folder', async () => {
    const fakeVaultRootHandle = await createPapelizFakeVaultFolder('Restore', {
      'Work/Projects/Plan.md': '# Plan',
      'Work/Projects/Budget.md': '# Budget',
      'Work/Notes.md': '',
    })
    const vaultAdapter = await openTestVault([], new PapelizFolderOnDiskVaultAdapter(fakeVaultRootHandle.asFileSystemDirectoryHandle()))
    await usePapelizWorkspaceStore.getState().moveVaultEntryToTrash('Work/Projects')
    await usePapelizWorkspaceStore.getState().moveVaultEntryToTrash('Work')
    // One note out of the trashed folder goes where it was inside it, its folders made again.
    expect(await usePapelizWorkspaceStore.getState().restoreVaultEntryFromTrash('.trash/Projects/Budget.md', 'note')).toBe('Work/Projects/Budget.md')
    expect(await vaultAdapter.readVaultNoteText('Work/Projects/Budget.md')).toBe('# Budget')
    // The rest of the folder joins it under a free name.
    expect(await usePapelizWorkspaceStore.getState().restoreVaultEntryFromTrash('.trash/Projects', 'folder')).toBe('Work/Projects 2')
    expect(await vaultAdapter.readVaultNoteText('Work/Projects 2/Plan.md')).toBe('# Plan')
    expect(selectNewestWorkspaceNotice(usePapelizWorkspaceStore.getState())?.workspaceNoticeMessage).toBe('Restored “Projects 2” from the trash to “Work”.')
    // Nothing outside the trash can be "restored".
    expect(await usePapelizWorkspaceStore.getState().restoreVaultEntryFromTrash('Work/Notes.md', 'note')).toBeNull()
    expect(selectNewestWorkspaceNotice(usePapelizWorkspaceStore.getState())?.workspaceNoticeKind).toBe('error')
  })
})

describe('what Papeliz Sync hears from the workspace', () => {
  // The fake engine stands in for the loaded engine; the reports go to it as they would to the real one.
  function loadTestSyncEngine() {
    const papelizSyncFakeEngine = createPapelizSyncFakeEngine({ fakeEngineScenario: 'on' })
    usePapelizSyncEngineStore.setState({ papelizSyncEngine: papelizSyncFakeEngine })
    return papelizSyncFakeEngine
  }

  function readOpenTestVaultId() {
    return usePapelizWorkspaceStore.getState().openVault?.papelizVaultId ?? ''
  }

  afterEach(() => {
    usePapelizSyncEngineStore.setState({ papelizSyncEngine: null })
  })

  it('hears a rename, a move and a move to the trash as such, with the paths they took', async () => {
    const papelizSyncFakeEngine = loadTestSyncEngine()
    await openTestVault([
      { vaultNoteRelativePath: 'Projects/Plan.md', vaultNoteText: '' },
      { vaultNoteRelativePath: 'Inbox.md', vaultNoteText: 'keep me' },
    ])
    const papelizVaultId = readOpenTestVaultId()
    await usePapelizWorkspaceStore.getState().renameVaultEntry('Projects', 'Work')
    await usePapelizWorkspaceStore.getState().moveVaultEntryIntoFolder('Inbox.md', 'Work')
    await usePapelizWorkspaceStore.getState().moveVaultEntryToTrash('Work/Inbox.md')
    expect(papelizSyncFakeEngine.fakeReportedSyncVaultEntryRenames).toEqual([
      { papelizVaultId, fromVaultEntryRelativePath: 'Projects', toVaultEntryRelativePath: 'Work' },
      { papelizVaultId, fromVaultEntryRelativePath: 'Inbox.md', toVaultEntryRelativePath: 'Work/Inbox.md' },
    ])
    expect(papelizSyncFakeEngine.fakeReportedSyncVaultEntryTrashMoves).toEqual([
      { papelizVaultId, vaultEntryRelativePath: 'Work/Inbox.md', vaultTrashRelativePath: '.trash/Inbox.md' },
    ])
  })

  it('hears the Assistant’s writes to notes that aren’t open, its new notes and its pictures', async () => {
    const papelizSyncFakeEngine = loadTestSyncEngine()
    await openTestVault([
      { vaultNoteRelativePath: 'Inbox.md', vaultNoteText: '' },
      { vaultNoteRelativePath: 'Open.md', vaultNoteText: '' },
    ])
    const papelizVaultId = readOpenTestVaultId()
    await usePapelizWorkspaceStore.getState().writeVaultNoteTextFromAssistant('Inbox.md', 'Linked to [[Open]]')
    await usePapelizWorkspaceStore.getState().createVaultNoteFromAssistant('Plans/Next week.md', '# Next week')
    const attachmentFileRelativePath = await usePapelizWorkspaceStore.getState().createChatAttachmentFileFromAssistant('photo.png', new Blob(['picture']))
    // An open note saves through its tab, which the status bar reports; the store doesn't report it twice.
    await usePapelizWorkspaceStore.getState().openVaultNote('Open.md')
    await usePapelizWorkspaceStore.getState().writeVaultNoteTextFromAssistant('Open.md', 'Changed by the Assistant')
    expect(papelizSyncFakeEngine.fakeReportedSyncVaultFileSaves).toEqual([
      { papelizVaultId, vaultFileRelativePath: 'Inbox.md' },
      { papelizVaultId, vaultFileRelativePath: 'Plans/Next week.md' },
      { papelizVaultId, vaultFileRelativePath: attachmentFileRelativePath },
    ])
    expect(attachmentFileRelativePath).toBe('.csessions/attachments/photo.png')
  })

  it('hears a new note, Papeliz’s own files, a duplicated note and every file in a copied folder', async () => {
    const papelizSyncFakeEngine = loadTestSyncEngine()
    const fakeVaultRootHandle = await createPapelizFakeVaultFolder('Copies', {
      'Projects/Plan.md': '# Plan',
      'Projects/Pictures/chart.png': 'picture',
      'Inbox.md': '',
    })
    await openTestVault([], new PapelizFolderOnDiskVaultAdapter(fakeVaultRootHandle.asFileSystemDirectoryHandle()))
    const papelizVaultId = readOpenTestVaultId()
    const readReportedSavePaths = () => papelizSyncFakeEngine.fakeReportedSyncVaultFileSaves.map((reportedSave) => reportedSave.vaultFileRelativePath)
    await usePapelizWorkspaceStore.getState().createVaultNoteInFolder('')
    usePapelizWorkspaceStore.getState().setVaultEntryEditingLocked('Inbox.md', true)
    await usePapelizWorkspaceStore.getState().duplicateVaultEntry('Inbox.md')
    await usePapelizWorkspaceStore.getState().duplicateVaultEntry('Projects')
    await vi.waitFor(() =>
      expect(readReportedSavePaths()).toEqual(
        expect.arrayContaining(['Untitled.md', '.papeliz/locked-entries.json', 'Inbox copy.md', 'Projects copy/Plan.md', 'Projects copy/Pictures/chart.png']),
      ),
    )
    expect(papelizSyncFakeEngine.fakeReportedSyncVaultFileSaves.every((reportedSave) => reportedSave.papelizVaultId === papelizVaultId)).toBe(true)
    // The original folder's files weren't changed, so they aren't reported.
    expect(readReportedSavePaths()).not.toContain('Projects/Plan.md')
  })

  it('hears a note or folder restored from the trash as new files, since it never carries the trash', async () => {
    const papelizSyncFakeEngine = loadTestSyncEngine()
    const fakeVaultRootHandle = await createPapelizFakeVaultFolder('Restores', { 'Inbox.md': 'keep me', 'Projects/Plan.md': '# Plan' })
    await openTestVault([], new PapelizFolderOnDiskVaultAdapter(fakeVaultRootHandle.asFileSystemDirectoryHandle()))
    await usePapelizWorkspaceStore.getState().moveVaultEntryToTrash('Inbox.md')
    await usePapelizWorkspaceStore.getState().moveVaultEntryToTrash('Projects')
    await usePapelizWorkspaceStore.getState().restoreVaultEntryFromTrash('.trash/Inbox.md', 'note')
    await usePapelizWorkspaceStore.getState().restoreVaultEntryFromTrash('.trash/Projects', 'folder')
    await vi.waitFor(() =>
      expect(papelizSyncFakeEngine.fakeReportedSyncVaultFileSaves.map((reportedSave) => reportedSave.vaultFileRelativePath)).toEqual(
        expect.arrayContaining(['Inbox.md', 'Projects/Plan.md', '.papeliz/trash-origins.json']),
      ),
    )
  })

  it('reports nothing, and still works, while the engine isn’t loaded', async () => {
    const vaultAdapter = await openTestVault([{ vaultNoteRelativePath: 'Inbox.md', vaultNoteText: '' }])
    await usePapelizWorkspaceStore.getState().renameVaultEntry('Inbox.md', 'Outbox')
    await usePapelizWorkspaceStore.getState().writeVaultNoteTextFromAssistant('Outbox.md', 'written')
    expect(await vaultAdapter.readVaultNoteText('Outbox.md')).toBe('written')
  })
})

describe('text files', () => {
  it('opens a text file in a tab and saves it a moment after typing stops, as a note', async () => {
    const vaultAdapter = await openTestVault([
      { vaultNoteRelativePath: 'Inbox.md', vaultNoteText: '# Inbox' },
      { vaultNoteRelativePath: 'Agent/settings.json', vaultNoteText: '{}' },
    ])
    expect(usePapelizWorkspaceStore.getState().vaultTreeEntries).toContainEqual({ vaultEntryRelativePath: 'Agent/settings.json', vaultEntryKind: 'text-file' })
    await usePapelizWorkspaceStore.getState().openVaultNote('Agent/settings.json')
    expect(usePapelizWorkspaceStore.getState().openNoteTabRelativePaths).toEqual(['Agent/settings.json'])
    typeIntoVaultNote('Agent/settings.json', '{"hooks": {}}')
    await vi.advanceTimersByTimeAsync(800)
    await waitForQueuedVaultOperations()
    expect(getNoteSaveState('Agent/settings.json')).toBe('saved')
    expect(await vaultAdapter.readVaultNoteText('Agent/settings.json')).toBe('{"hooks": {}}')
  })

  it('shows a text file in MD Code only, and gives notes back the view picked for them', async () => {
    await openTestVault([
      { vaultNoteRelativePath: 'Inbox.md', vaultNoteText: '# Inbox' },
      { vaultNoteRelativePath: 'settings.json', vaultNoteText: '{}' },
    ])
    await usePapelizWorkspaceStore.getState().openVaultNote('Inbox.md')
    usePapelizWorkspaceStore.getState().setNoteViewMode('md-view')
    await usePapelizWorkspaceStore.getState().openVaultNote('settings.json')
    expect(selectIsVaultTextFileTabInFront(usePapelizWorkspaceStore.getState())).toBe(true)
    expect(selectShownNoteViewMode(usePapelizWorkspaceStore.getState())).toBe('md-code')
    // The switch's shortcut does nothing on a text file.
    usePapelizWorkspaceStore.getState().toggleNoteViewMode()
    expect(usePapelizWorkspaceStore.getState().noteViewMode).toBe('md-view')
    await usePapelizWorkspaceStore.getState().openVaultNote('Inbox.md')
    expect(selectShownNoteViewMode(usePapelizWorkspaceStore.getState())).toBe('md-view')
  })

  it('duplicates a text file and restores it from the trash with its extension kept last', async () => {
    const vaultAdapter = await openTestVault([{ vaultNoteRelativePath: 'settings.json', vaultNoteText: '{"a": 1}' }])
    await usePapelizWorkspaceStore.getState().duplicateVaultEntry('settings.json')
    expect(await vaultAdapter.readVaultNoteText('settings copy.json')).toBe('{"a": 1}')
    expect(selectNewestWorkspaceNotice(usePapelizWorkspaceStore.getState())?.workspaceNoticeMessage).toBe('Duplicated “settings.json” as “settings copy.json” in the same folder.')
    await usePapelizWorkspaceStore.getState().moveVaultEntryToTrash('settings.json')
    await vaultAdapter.createVaultNote('settings.json', '{"a": 2}')
    await usePapelizWorkspaceStore.getState().refreshVaultTree()
    expect(await usePapelizWorkspaceStore.getState().restoreVaultEntryFromTrash('.trash/settings.json', 'text-file')).toBe('settings 2.json')
    expect(await vaultAdapter.readVaultNoteText('settings 2.json')).toBe('{"a": 1}')
    expect(selectNewestWorkspaceNotice(usePapelizWorkspaceStore.getState())?.workspaceNoticeMessage).toBe('Restored “settings 2.json” from the trash to the top.')
  })

  it('says in a sentence why a text file over 5 MB doesn’t open, and never offers it as the open note', async () => {
    await openTestVault([
      { vaultNoteRelativePath: 'Inbox.md', vaultNoteText: '# Inbox' },
      { vaultNoteRelativePath: 'server.log', vaultNoteText: 'a'.repeat(5 * 1024 * 1024 + 1) },
    ])
    await usePapelizWorkspaceStore.getState().openVaultNote('Inbox.md')
    expect(selectActiveVaultMarkdownNoteRelativePath(usePapelizWorkspaceStore.getState())).toBe('Inbox.md')
    await usePapelizWorkspaceStore.getState().openVaultNote('server.log')
    const serverLogTab = usePapelizWorkspaceStore.getState().loadedVaultNotesByRelativePath['server.log']
    expect(serverLogTab?.noteLoadState).toBe('load-failed')
    expect(serverLogTab?.noteLoadErrorMessage).toBe('Papeliz opens text files up to 5 MB, and this one is bigger. Open it in another app.')
    expect(selectActiveVaultMarkdownNoteRelativePath(usePapelizWorkspaceStore.getState())).toBeNull()
  })

  it('names a text file as a file when its name is taken', async () => {
    await openTestVault([
      { vaultNoteRelativePath: 'notes.txt', vaultNoteText: 'one' },
      { vaultNoteRelativePath: 'todo.txt', vaultNoteText: 'two' },
    ])
    expect(await usePapelizWorkspaceStore.getState().renameVaultEntry('notes.txt', 'todo.txt')).toEqual({
      vaultEntryRenameOutcome: 'refused',
      vaultEntryRenameProblem: 'A file named “todo.txt” is already there. Pick another name.',
      vaultEntryRenameFailure: 'Name Taken',
    })
  })

  it('brings a text file’s tab back when the vault opens again', async () => {
    rememberTestNoteTabs('vault-with-a-text-file-tab', ['Inbox.md', '.claude/settings.json', 'LICENSE'], 'LICENSE')
    const fakeVaultRootHandle = await createPapelizFakeVaultFolder('Agent vault', { 'Inbox.md': '# Inbox', 'LICENSE': 'MIT License', '.claude/settings.json': '{}' })
    await usePapelizWorkspaceStore.getState().openVaultInWorkspace(
      { papelizVaultId: 'vault-with-a-text-file-tab', papelizVaultDisplayName: 'Agent vault', papelizVaultAdapter: new PapelizFolderOnDiskVaultAdapter(fakeVaultRootHandle.asFileSystemDirectoryHandle()) },
      { firstVaultNoteRelativePathToOpen: null, firstNoteViewMode: 'md-code', expandAllTopLevelFolders: false },
    )
    // A hidden file is listed only with Show Hidden, so its tab stays closed.
    expect(usePapelizWorkspaceStore.getState().openNoteTabRelativePaths).toEqual(['Inbox.md', 'LICENSE'])
    expect(usePapelizWorkspaceStore.getState().loadedVaultNotesByRelativePath['LICENSE']).toMatchObject({ noteLoadState: 'loaded', draftVaultNoteText: 'MIT License' })
  })
})

describe('import into a new folder', () => {
  const importFile = (importFileRelativePath: string, importFileText: string) => ({
    importFileRelativePath,
    isImportFileFolder: false,
    importFileByteCount: importFileText.length,
    readImportFileBytes: async () => new TextEncoder().encode(importFileText),
  })

  it('imports into a new folder at the top, shown open, records a template’s source, and the folder reorganizes like any other', async () => {
    const testVaultAdapter = await openTestVault([
      { vaultNoteRelativePath: 'Inbox.md', vaultNoteText: '# Inbox' },
      { vaultNoteRelativePath: 'P1-Workflow/Old.md', vaultNoteText: '# Already here' },
    ])
    const vaultFolderImportResult = await usePapelizWorkspaceStore.getState().importIntoNewVaultFolder(
      {
        suggestedVaultFolderName: 'P1-Workflow',
        vaultFolderImportFiles: [importFile('README.md', '# P1-Workflow'), importFile('workflow/TASKS.md', '# Tasks')],
        skippedImportFileCount: 0,
        importFileCount: 2,
        importTotalByteCount: 20,
      },
      {
        importedTemplateFolderSource: {
          papelizTemplateGalleryId: 'AdamNatad/P1-Workflow',
          templateSourceCommitSha: 'a'.repeat(40),
          templateSourceName: 'P1-Workflow',
          templateSourceAuthor: 'AdamNatad',
          templateSourceLicenseId: 'MIT',
        },
      },
    )
    expect(vaultFolderImportResult).toEqual({ vaultFolderImportOutcome: 'imported', importedVaultFolderRelativePath: 'P1-Workflow 2', importedFileCount: 2 })
    const { vaultTreeEntries, expandedVaultFolderRelativePaths } = usePapelizWorkspaceStore.getState()
    expect(vaultTreeEntries.map((vaultTreeEntry) => vaultTreeEntry.vaultEntryRelativePath)).toEqual(expect.arrayContaining(['Inbox.md', 'P1-Workflow/Old.md', 'P1-Workflow 2/README.md', 'P1-Workflow 2/workflow/TASKS.md']))
    expect(expandedVaultFolderRelativePaths['P1-Workflow 2']).toBe(true)
    expect(await testVaultAdapter.readVaultNoteText('P1-Workflow/Old.md')).toBe('# Already here')
    await vi.waitFor(async () => expect(await testVaultAdapter.readPapelizVaultSettingsFile('imported-template-folders.json')).toContain('"importedTemplateFolderRelativePath": "P1-Workflow 2"'))
    // Nothing holds the folder in place: it renames, and its notes move out.
    expect(await usePapelizWorkspaceStore.getState().renameVaultEntry('P1-Workflow 2', 'Workflow')).toMatchObject({ vaultEntryRenameOutcome: 'renamed' })
    await usePapelizWorkspaceStore.getState().moveVaultEntryIntoFolder('Workflow/README.md', '')
    await waitForQueuedVaultOperations()
    expect(await testVaultAdapter.readVaultNoteText('README.md')).toBe('# P1-Workflow')
    expect(await testVaultAdapter.readVaultNoteText('Workflow/workflow/TASKS.md')).toBe('# Tasks')
  })
})

describe('editing-lock, hidden-segment, and zero-byte save guards', () => {
  it('blocks wikilink note creation while locked or targeting dot-prefixed folders including .csessions', async () => {
    const vaultAdapter = await openTestVault([
      { vaultNoteRelativePath: 'Inbox.md', vaultNoteText: '# Inbox' },
      { vaultNoteRelativePath: 'LockedFolder/Existing.md', vaultNoteText: '# Existing' },
    ])

    // Whole-vault lock blocks creating any note via wikilink.
    usePapelizWorkspaceStore.getState().setWholeVaultEditingLocked(true)
    await usePapelizWorkspaceStore.getState().openOrCreateVaultNoteForWikilinkTarget(null, 'NewLockedNote')
    await waitForQueuedVaultOperations()
    await expect(vaultAdapter.readVaultNoteText('NewLockedNote.md')).rejects.toThrow()
    expect(selectNewestWorkspaceNotice(usePapelizWorkspaceStore.getState())?.workspaceNoticeKind).toBe('error')

    // Folder lock blocks creating a note inside that locked folder, while unlocked folders still work.
    usePapelizWorkspaceStore.getState().setWholeVaultEditingLocked(false)
    usePapelizWorkspaceStore.getState().setVaultEntryEditingLocked('LockedFolder', true)
    await usePapelizWorkspaceStore.getState().openOrCreateVaultNoteForWikilinkTarget(null, 'LockedFolder/Blocked')
    await waitForQueuedVaultOperations()
    await expect(vaultAdapter.readVaultNoteText('LockedFolder/Blocked.md')).rejects.toThrow()

    // Dot-prefixed segments including `.csessions` are blocked for wikilink creation.
    await usePapelizWorkspaceStore.getState().openOrCreateVaultNoteForWikilinkTarget(null, '.csessions/injected')
    await usePapelizWorkspaceStore.getState().openOrCreateVaultNoteForWikilinkTarget(null, '.hidden/secret')
    await waitForQueuedVaultOperations()
    await expect(vaultAdapter.readVaultNoteText('.csessions/injected.md')).rejects.toThrow()
    await expect(vaultAdapter.readVaultNoteText('.hidden/secret.md')).rejects.toThrow()
  })

  it('blocks draft mutations and saves on locked notes and zero-byte-held notes', async () => {
    const vaultAdapter = await openTestVault([
      { vaultNoteRelativePath: 'Inbox.md', vaultNoteText: 'Original text' },
    ])
    await usePapelizWorkspaceStore.getState().openVaultNote('Inbox.md')
    const papelizVaultId = usePapelizWorkspaceStore.getState().openVault!.papelizVaultId
    const loadedInboxNote = usePapelizWorkspaceStore.getState().loadedVaultNotesByRelativePath['Inbox.md']!

    // Lock the note and attempt direct store draft update + explicit save.
    usePapelizWorkspaceStore.getState().setVaultEntryEditingLocked('Inbox.md', true)
    usePapelizWorkspaceStore.getState().updateVaultNoteDraftText(loadedInboxNote.loadedNoteSessionId, 'Mutated while locked')
    await usePapelizWorkspaceStore.getState().saveVaultNoteNow('Inbox.md')
    await vi.advanceTimersByTimeAsync(900)
    await waitForQueuedVaultOperations()
    expect(usePapelizWorkspaceStore.getState().loadedVaultNotesByRelativePath['Inbox.md']?.draftVaultNoteText).toBe('Original text')
    expect(await vaultAdapter.readVaultNoteText('Inbox.md')).toBe('Original text')

    // Unlock the note, then hold it as zero bytes in note-checks store.
    usePapelizWorkspaceStore.getState().setVaultEntryEditingLocked('Inbox.md', false)
    const previousSyncHeldFiles = usePapelizNoteChecksStore.getState().syncHeldFilesByVaultId
    try {
      usePapelizNoteChecksStore.setState({
        syncHeldFilesByVaultId: {
          ...previousSyncHeldFiles,
          [papelizVaultId]: [
            {
              vaultFileRelativePath: 'Inbox.md',
              syncHeldFileDamageKind: 'zero-filled',
              syncFileHeldAt: Date.now(),
            },
          ],
        },
      })
      usePapelizWorkspaceStore.getState().updateVaultNoteDraftText(loadedInboxNote.loadedNoteSessionId, 'Mutated while zero-byte held')
      await usePapelizWorkspaceStore.getState().saveVaultNoteNow('Inbox.md')
      await vi.advanceTimersByTimeAsync(900)
      await waitForQueuedVaultOperations()
      expect(usePapelizWorkspaceStore.getState().loadedVaultNotesByRelativePath['Inbox.md']?.draftVaultNoteText).toBe('Original text')
      expect(await vaultAdapter.readVaultNoteText('Inbox.md')).toBe('Original text')
    } finally {
      usePapelizNoteChecksStore.setState({ syncHeldFilesByVaultId: previousSyncHeldFiles })
    }
  })

  it('updates closed notes whose only wikilinks are aliased links inside tables or formatted targets on rename', async () => {
    const stopKnowledgeSync = startPapelizVaultKnowledgeSync()
    try {
      const vaultAdapter = await openTestVault([
        { vaultNoteRelativePath: 'Target.md', vaultNoteText: '# Target' },
        {
          vaultNoteRelativePath: 'ClosedTableNote.md',
          vaultNoteText: '| Link | Note |\n| --- | --- |\n| [[Target|See target]] | Row |\n\nCol A | Col B\n--- | ---\n[[Target|Headerless]] | Val\n',
        },
      ])
      await vi.waitFor(() => expect(usePapelizVaultKnowledgeStore.getState().vaultKnowledgeBuildState).toBe('ready'))

      const renameResult = await usePapelizWorkspaceStore.getState().renameVaultEntry('Target.md', 'RenamedTarget')
      expect(renameResult).toEqual({ vaultEntryRenameOutcome: 'renamed', renamedVaultEntryRelativePath: 'RenamedTarget.md' })
      await waitForQueuedVaultOperations()

      expect(await vaultAdapter.readVaultNoteText('ClosedTableNote.md')).toBe(
        '| Link | Note |\n| --- | --- |\n| [[RenamedTarget|See target]] | Row |\n\nCol A | Col B\n--- | ---\n[[RenamedTarget|Headerless]] | Val\n',
      )
    } finally {
      stopKnowledgeSync()
    }
  })
})
