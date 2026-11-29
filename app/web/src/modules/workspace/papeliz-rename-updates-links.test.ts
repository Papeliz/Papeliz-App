import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { findPapelizVaultNoteBacklinks } from '../links/papeliz-vault-note-index'
import { usePapelizSyncEngineStore } from '../sync/papeliz-sync-engine-store'
import { createPapelizSyncFakeEngine } from '../sync/papeliz-sync-fake-engine'
import { PapelizInMemoryVaultAdapter, type PapelizInMemoryVaultNote } from '../vault/papeliz-in-memory-vault-adapter'
import type { PapelizVaultAdapter } from '../vault/papeliz-vault-adapter'
import { getPapelizVaultSearchClient, startPapelizVaultKnowledgeSync, usePapelizVaultKnowledgeStore } from './papeliz-vault-knowledge-store'
import { usePapelizWorkspaceStore } from './papeliz-workspace-store'

let testVaultCounter = 0

async function openRenameTestVault(testVaultNotes: readonly PapelizInMemoryVaultNote[], customVaultAdapter?: PapelizVaultAdapter) {
  const vaultAdapter = customVaultAdapter ?? new PapelizInMemoryVaultAdapter(testVaultNotes)
  testVaultCounter += 1
  await usePapelizWorkspaceStore.getState().openVaultInWorkspace(
    { papelizVaultId: `rename-links-vault-${testVaultCounter}`, papelizVaultDisplayName: 'Rename links vault', papelizVaultAdapter: vaultAdapter },
    { firstVaultNoteRelativePathToOpen: null, firstNoteViewMode: 'md-code', expandAllTopLevelFolders: false },
  )
  return vaultAdapter
}

function typeIntoOpenNote(vaultNoteRelativePath: string, nextDraftVaultNoteText: string) {
  const workspaceState = usePapelizWorkspaceStore.getState()
  const loadedVaultNote = workspaceState.loadedVaultNotesByRelativePath[vaultNoteRelativePath]
  if (loadedVaultNote === undefined) throw new Error(`${vaultNoteRelativePath} is not open`)
  workspaceState.updateVaultNoteDraftText(loadedVaultNote.loadedNoteSessionId, nextDraftVaultNoteText)
}

async function waitForQueuedVaultOperations() {
  await usePapelizWorkspaceStore.getState().saveVaultNoteNow('no-such-note.md')
}

async function waitForCondition(checkCondition: () => boolean) {
  for (let attempt = 0; attempt < 100 && !checkCondition(); attempt += 1) {
    await new Promise((resolveWait) => setTimeout(resolveWait, 15))
  }
  expect(checkCondition()).toBe(true)
}

let stopKnowledgeSync: (() => void) | null = null

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(async () => {
  stopKnowledgeSync?.()
  stopKnowledgeSync = null
  usePapelizSyncEngineStore.setState({ papelizSyncEngine: null })
  vi.useRealTimers()
  await usePapelizWorkspaceStore.getState().closeVaultInWorkspace()
})

describe('renaming notes updates wikilinks across the workspace', () => {
  it('updates closed notes on disk, clean open tabs, dirty open tabs without discarding typing, and reports closed writes to Sync', async () => {
    const syncFakeEngine = createPapelizSyncFakeEngine({ fakeEngineScenario: 'on' })
    usePapelizSyncEngineStore.setState({ papelizSyncEngine: syncFakeEngine })

    const vaultAdapter = await openRenameTestVault([
      { vaultNoteRelativePath: 'Old.md', vaultNoteText: '# Old\n\nSelf: [[Old#Intro]]\n' },
      { vaultNoteRelativePath: 'Closed.md', vaultNoteText: 'Read [[Old#Intro|the intro]] and `[[Old]]`.' },
      { vaultNoteRelativePath: 'CleanOpen.md', vaultNoteText: 'Open clean link: [[Old]].' },
      { vaultNoteRelativePath: 'DirtyOpen.md', vaultNoteText: 'Initial [[Old]].' },
      { vaultNoteRelativePath: 'Unrelated.md', vaultNoteText: 'No links here.' },
    ])
    const papelizVaultId = usePapelizWorkspaceStore.getState().openVault?.papelizVaultId ?? ''

    await usePapelizWorkspaceStore.getState().openVaultNote('CleanOpen.md')
    await usePapelizWorkspaceStore.getState().openVaultNote('DirtyOpen.md')
    typeIntoOpenNote('DirtyOpen.md', 'Initial [[Old]].\n\nUnsaved user typing.')

    const renameResult = await usePapelizWorkspaceStore.getState().renameVaultEntry('Old.md', 'New')
    expect(renameResult).toEqual({ vaultEntryRenameOutcome: 'renamed', renamedVaultEntryRelativePath: 'New.md' })

    // Closed note and moved note's own self-link updated on disk.
    expect(await vaultAdapter.readVaultNoteText('New.md')).toBe('# Old\n\nSelf: [[New#Intro]]\n')
    expect(await vaultAdapter.readVaultNoteText('Closed.md')).toBe('Read [[New#Intro|the intro]] and `[[Old]]`.')
    expect(await vaultAdapter.readVaultNoteText('Unrelated.md')).toBe('No links here.')

    // Clean open tab updated in memory AND saved cleanly to disk.
    const cleanOpenNote = usePapelizWorkspaceStore.getState().loadedVaultNotesByRelativePath['CleanOpen.md']
    expect(cleanOpenNote?.draftVaultNoteText).toBe('Open clean link: [[New]].')
    expect(cleanOpenNote?.savedVaultNoteText).toBe('Open clean link: [[New]].')
    expect(cleanOpenNote?.noteSaveState).toBe('saved')
    expect(await vaultAdapter.readVaultNoteText('CleanOpen.md')).toBe('Open clean link: [[New]].')

    // Dirty open tab updated its link while preserving unsaved user typing until autosave runs.
    const dirtyOpenNote = usePapelizWorkspaceStore.getState().loadedVaultNotesByRelativePath['DirtyOpen.md']
    expect(dirtyOpenNote?.draftVaultNoteText).toBe('Initial [[New]].\n\nUnsaved user typing.')
    expect(dirtyOpenNote?.savedVaultNoteText).toBe('Initial [[Old]].')
    expect(dirtyOpenNote?.noteSaveState).toBe('unsaved')
    expect(await vaultAdapter.readVaultNoteText('DirtyOpen.md')).toBe('Initial [[Old]].')

    // Advancing autosave saves the dirty open tab with both the user's typing and the rewritten link.
    await vi.advanceTimersByTimeAsync(750)
    await waitForQueuedVaultOperations()
    expect(usePapelizWorkspaceStore.getState().loadedVaultNotesByRelativePath['DirtyOpen.md']?.noteSaveState).toBe('saved')
    expect(await vaultAdapter.readVaultNoteText('DirtyOpen.md')).toBe('Initial [[New]].\n\nUnsaved user typing.')

    // Sync received the rename and closed-note saves (and did not touch unrelated notes).
    expect(syncFakeEngine.fakeReportedSyncVaultEntryRenames).toEqual([
      { papelizVaultId, fromVaultEntryRelativePath: 'Old.md', toVaultEntryRelativePath: 'New.md' },
    ])
    const reportedSavedPaths = syncFakeEngine.fakeReportedSyncVaultFileSaves.map((reportedSave) => reportedSave.vaultFileRelativePath)
    expect(reportedSavedPaths).toContain('Closed.md')
    expect(reportedSavedPaths).toContain('New.md')
    expect(reportedSavedPaths).not.toContain('Unrelated.md')
  })

  it('skips notes in trash, locked notes, locked folders, whole-vault locks, save-conflict notes, and save-failed notes', async () => {
    class FailingWriteVaultAdapter extends PapelizInMemoryVaultAdapter {
      shouldFailWriteForPath: string | null = null
      override async writeVaultNoteText(vaultNoteRelativePath: string, vaultNoteText: string): Promise<void> {
        if (vaultNoteRelativePath === this.shouldFailWriteForPath) {
          throw new DOMException('The disk is full.', 'QuotaExceededError')
        }
        await super.writeVaultNoteText(vaultNoteRelativePath, vaultNoteText)
      }
    }

    const vaultAdapter = new FailingWriteVaultAdapter([
      { vaultNoteRelativePath: 'Old.md', vaultNoteText: '# Old' },
      { vaultNoteRelativePath: 'LockedNote.md', vaultNoteText: 'Locked: [[Old]]' },
      { vaultNoteRelativePath: 'LockedFolder/Inside.md', vaultNoteText: 'In locked folder: [[Old]]' },
      { vaultNoteRelativePath: '.trash/Trashed.md', vaultNoteText: 'In trash: [[Old]]' },
      { vaultNoteRelativePath: 'ConflictNote.md', vaultNoteText: 'Conflict: [[Old]]' },
      { vaultNoteRelativePath: 'FailedNote.md', vaultNoteText: 'Failed: [[Old]]' },
      { vaultNoteRelativePath: 'Normal.md', vaultNoteText: 'Normal: [[Old]]' },
    ])
    await openRenameTestVault([], vaultAdapter)

    usePapelizWorkspaceStore.getState().setHiddenVaultEntriesShown(true)
    await usePapelizWorkspaceStore.getState().refreshVaultTree()
    usePapelizWorkspaceStore.getState().setVaultEntryEditingLocked('LockedNote.md', true)
    usePapelizWorkspaceStore.getState().setVaultEntryEditingLocked('LockedFolder', true)

    // Put ConflictNote.md into save-conflict by changing the same line on disk while it has unsaved edits.
    await usePapelizWorkspaceStore.getState().openVaultNote('ConflictNote.md')
    typeIntoOpenNote('ConflictNote.md', 'Conflict: [[Old]] from this tab')
    await vaultAdapter.writeVaultNoteText('ConflictNote.md', 'Conflict: [[Old]] from another app')
    await usePapelizWorkspaceStore.getState().saveVaultNoteNow('ConflictNote.md')
    expect(usePapelizWorkspaceStore.getState().loadedVaultNotesByRelativePath['ConflictNote.md']?.noteSaveState).toBe('save-conflict')

    // Put FailedNote.md into save-failed.
    await usePapelizWorkspaceStore.getState().openVaultNote('FailedNote.md')
    vaultAdapter.shouldFailWriteForPath = 'FailedNote.md'
    typeIntoOpenNote('FailedNote.md', 'Failed: [[Old]] unsaved')
    await usePapelizWorkspaceStore.getState().saveVaultNoteNow('FailedNote.md')
    vaultAdapter.shouldFailWriteForPath = null
    expect(usePapelizWorkspaceStore.getState().loadedVaultNotesByRelativePath['FailedNote.md']?.noteSaveState).toBe('save-failed')

    const renameResult = await usePapelizWorkspaceStore.getState().renameVaultEntry('Old.md', 'New')
    expect(renameResult).toEqual({ vaultEntryRenameOutcome: 'renamed', renamedVaultEntryRelativePath: 'New.md' })

    expect(await vaultAdapter.readVaultNoteText('Normal.md')).toBe('Normal: [[New]]')
    expect(await vaultAdapter.readVaultNoteText('LockedNote.md')).toBe('Locked: [[Old]]')
    expect(await vaultAdapter.readVaultNoteText('LockedFolder/Inside.md')).toBe('In locked folder: [[Old]]')
    expect(await vaultAdapter.readVaultNoteText('.trash/Trashed.md')).toBe('In trash: [[Old]]')
    expect(usePapelizWorkspaceStore.getState().loadedVaultNotesByRelativePath['ConflictNote.md']?.draftVaultNoteText).toBe('Conflict: [[Old]] from this tab')
    expect(usePapelizWorkspaceStore.getState().loadedVaultNotesByRelativePath['FailedNote.md']?.draftVaultNoteText).toBe('Failed: [[Old]] unsaved')

    // Whole-vault lock prevents rewriting even unlocked notes.
    usePapelizWorkspaceStore.getState().setWholeVaultEditingLocked(true)
    const secondRenameResult = await usePapelizWorkspaceStore.getState().renameVaultEntry('New.md', 'Final')
    expect(secondRenameResult).toEqual({ vaultEntryRenameOutcome: 'renamed', renamedVaultEntryRelativePath: 'Final.md' })
    expect(await vaultAdapter.readVaultNoteText('Normal.md')).toBe('Normal: [[New]]')
  })

  it('continues updating remaining notes when one closed note fails to read or write', async () => {
    class PartiallyBrokenVaultAdapter extends PapelizInMemoryVaultAdapter {
      override async readVaultNoteText(vaultNoteRelativePath: string): Promise<string> {
        if (vaultNoteRelativePath === 'Broken.md') throw new Error('Permission denied')
        return super.readVaultNoteText(vaultNoteRelativePath)
      }
    }

    const vaultAdapter = new PartiallyBrokenVaultAdapter([
      { vaultNoteRelativePath: 'Old.md', vaultNoteText: '# Old' },
      { vaultNoteRelativePath: 'Broken.md', vaultNoteText: 'See [[Old]]' },
      { vaultNoteRelativePath: 'Healthy.md', vaultNoteText: 'See [[Old]]' },
    ])
    await openRenameTestVault([], vaultAdapter)

    const renameResult = await usePapelizWorkspaceStore.getState().renameVaultEntry('Old.md', 'New')
    expect(renameResult).toEqual({ vaultEntryRenameOutcome: 'renamed', renamedVaultEntryRelativePath: 'New.md' })
    expect(await vaultAdapter.readVaultNoteText('Healthy.md')).toBe('See [[New]]')
  })

  it('updates path-qualified links and disambiguates bare links across folder moves and renames', async () => {
    const syncFakeEngine = createPapelizSyncFakeEngine({ fakeEngineScenario: 'on' })
    usePapelizSyncEngineStore.setState({ papelizSyncEngine: syncFakeEngine })

    const vaultAdapter = await openRenameTestVault([
      { vaultNoteRelativePath: 'Projects/Alpha.md', vaultNoteText: 'Links to [[Projects/Beta]] and [[Unique]].' },
      { vaultNoteRelativePath: 'Projects/Beta.md', vaultNoteText: 'Back to [[Projects/Alpha]].' },
      { vaultNoteRelativePath: 'Unique.md', vaultNoteText: '# Unique' },
      { vaultNoteRelativePath: 'Plan.md', vaultNoteText: '# Root plan' },
      { vaultNoteRelativePath: 'Home/Plan.md', vaultNoteText: '# Home plan' },
      { vaultNoteRelativePath: 'Home/Notes.md', vaultNoteText: 'Follow [[Plan]] and [[Projects/Alpha]].' },
      { vaultNoteRelativePath: 'Archive/Empty.md', vaultNoteText: '# Archive' },
      { vaultNoteRelativePath: 'Work/Empty.md', vaultNoteText: '# Work' },
    ])

    // Renaming a folder updates path-qualified links inside and outside the folder.
    await usePapelizWorkspaceStore.getState().renameVaultEntry('Projects', 'Active')
    expect(await vaultAdapter.readVaultNoteText('Active/Alpha.md')).toBe('Links to [[Active/Beta]] and [[Unique]].')
    expect(await vaultAdapter.readVaultNoteText('Active/Beta.md')).toBe('Back to [[Active/Alpha]].')
    expect(await vaultAdapter.readVaultNoteText('Home/Notes.md')).toBe('Follow [[Plan]] and [[Active/Alpha]].')

    // Moving a uniquely named note into a folder leaves bare `[[Unique]]` untouched and does not dirty `Active/Alpha.md`.
    syncFakeEngine.fakeReportedSyncVaultFileSaves.length = 0
    await usePapelizWorkspaceStore.getState().moveVaultEntryIntoFolder('Unique.md', 'Archive')
    expect(await vaultAdapter.readVaultNoteText('Active/Alpha.md')).toBe('Links to [[Active/Beta]] and [[Unique]].')
    expect(syncFakeEngine.fakeReportedSyncVaultFileSaves.map((savedFile) => savedFile.vaultFileRelativePath)).not.toContain('Active/Alpha.md')

    // Moving root `Plan.md` into `Work/` disambiguates `[[Plan]]` in `Home/Notes.md` so `Home/Plan.md` does not shadow it.
    await usePapelizWorkspaceStore.getState().placeVaultEntryInFolder('Plan.md', 'Work', { vaultEntryPlacementKind: 'last' })
    expect(await vaultAdapter.readVaultNoteText('Home/Notes.md')).toBe('Follow [[Work/Plan]] and [[Active/Alpha]].')
  })

  it('refreshes the vault knowledge index and search index right away for rewritten closed notes and newly typed dirty tabs', async () => {
    vi.useRealTimers()
    stopKnowledgeSync = startPapelizVaultKnowledgeSync()

    await openRenameTestVault([
      { vaultNoteRelativePath: 'Old.md', vaultNoteText: '# Old' },
      { vaultNoteRelativePath: 'ClosedLinker.md', vaultNoteText: 'Check [[Old]] for details.' },
      { vaultNoteRelativePath: 'NoLinks.md', vaultNoteText: 'Plain text without links.' },
    ])
    await waitForCondition(() => usePapelizVaultKnowledgeStore.getState().vaultKnowledgeBuildState === 'ready')

    // Type a fresh link into a tab previously indexed with zero outgoing links, then rename before debounce fires.
    await usePapelizWorkspaceStore.getState().openVaultNote('NoLinks.md')
    typeIntoOpenNote('NoLinks.md', 'Just added [[Old]] right before rename.')

    const renameResult = await usePapelizWorkspaceStore.getState().renameVaultEntry('Old.md', 'RenamedTarget')
    expect(renameResult).toEqual({ vaultEntryRenameOutcome: 'renamed', renamedVaultEntryRelativePath: 'RenamedTarget.md' })

    expect(usePapelizWorkspaceStore.getState().loadedVaultNotesByRelativePath['NoLinks.md']?.draftVaultNoteText).toBe(
      'Just added [[RenamedTarget]] right before rename.',
    )

    await waitForCondition(() => usePapelizVaultKnowledgeStore.getState().vaultNoteIndexEntriesByRelativePath['RenamedTarget.md'] !== undefined)

    const knowledgeEntries = Object.values(usePapelizVaultKnowledgeStore.getState().vaultNoteIndexEntriesByRelativePath)
    expect(findPapelizVaultNoteBacklinks(knowledgeEntries, 'RenamedTarget.md')).toEqual([
      { linkingVaultNoteRelativePath: 'ClosedLinker.md', linkCount: 1 },
      { linkingVaultNoteRelativePath: 'NoLinks.md', linkCount: 1 },
    ])
    const searchResults = await getPapelizVaultSearchClient().searchVaultNotes('RenamedTarget', 10)
    expect(searchResults.map((searchResult) => searchResult.vaultNoteRelativePath)).toContain('ClosedLinker.md')
  })
})
