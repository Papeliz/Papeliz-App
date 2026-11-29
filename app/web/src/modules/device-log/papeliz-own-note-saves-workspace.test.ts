import { describe, expect, it, vi } from 'vitest'
import { reportPapelizSyncVaultEntryRenamed } from '../sync/papeliz-sync-workspace-reports'
import { PapelizInMemoryVaultAdapter } from '../vault/papeliz-in-memory-vault-adapter'
import { usePapelizWorkspaceStore } from '../workspace/papeliz-workspace-store'

// Papeliz's own note saves are kept where Papeliz writes a note's text, against the vault the save was made in,
// and follow renames made in Papeliz. The browser database is replaced by what each call was given.
const ownNoteSaveCalls = vi.hoisted(() => ({ notedSaves: [] as [string, string, string][], renameSteps: [] as string[] }))

vi.mock('./papeliz-own-note-saves', async (importOriginal) => {
  const ownNoteSavesModule = await importOriginal<typeof import('./papeliz-own-note-saves')>()
  return {
    ...ownNoteSavesModule,
    notePapelizOwnNoteSave: (papelizVaultId: string, vaultNoteRelativePath: string, savedVaultNoteText: string) => {
      ownNoteSaveCalls.notedSaves.push([papelizVaultId, vaultNoteRelativePath, savedVaultNoteText])
    },
    readPapelizOwnNoteSavesBeforeRename: async (...readArguments: Parameters<typeof ownNoteSavesModule.readPapelizOwnNoteSavesBeforeRename>) => {
      const [papelizVaultId, papelizVaultAdapter, fromVaultEntryRelativePath] = readArguments
      ownNoteSaveCalls.renameSteps.push(`read ${papelizVaultId} ${fromVaultEntryRelativePath}`)
      return { papelizVaultId, papelizVaultAdapter, fromVaultEntryRelativePath, ownNoteSavesByKey: new Map(), fileStatsByPathBeforeRename: null }
    },
    carryPapelizOwnNoteSavesAfterRename: async (...carryArguments: Parameters<typeof ownNoteSavesModule.carryPapelizOwnNoteSavesAfterRename>) => {
      const [ownNoteSavesBeforeRename, toVaultEntryRelativePath] = carryArguments
      ownNoteSaveCalls.renameSteps.push(`carry ${ownNoteSavesBeforeRename.fromVaultEntryRelativePath} to ${toVaultEntryRelativePath}`)
    },
  }
})

vi.mock('../vault/papeliz-remembered-note-tabs', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../vault/papeliz-remembered-note-tabs')>()),
  readPapelizRememberedNoteTabs: async () => null,
  writePapelizRememberedNoteTabs: async () => undefined,
}))

// A vault whose note writes wait until the test lets them go.
class PapelizHeldWritesVaultAdapter extends PapelizInMemoryVaultAdapter {
  private releaseHeldWrite: (() => void) | null = null
  private heldWrite: Promise<void> | null = null

  holdNextWrite(): void {
    this.heldWrite = new Promise<void>((resolveHeldWrite) => {
      this.releaseHeldWrite = resolveHeldWrite
    })
  }

  letHeldWriteGo(): void {
    this.releaseHeldWrite?.()
  }

  override async writeVaultNoteText(vaultNoteRelativePath: string, vaultNoteText: string): Promise<void> {
    if (this.heldWrite) await this.heldWrite
    this.heldWrite = null
    return super.writeVaultNoteText(vaultNoteRelativePath, vaultNoteText)
  }
}

async function openTestVault(papelizVaultId: string, vaultAdapter: PapelizInMemoryVaultAdapter) {
  await usePapelizWorkspaceStore.getState().openVaultInWorkspace(
    { papelizVaultId, papelizVaultDisplayName: papelizVaultId, papelizVaultAdapter: vaultAdapter },
    { firstVaultNoteRelativePathToOpen: null, firstNoteViewMode: 'md-code', expandAllTopLevelFolders: false },
  )
}

describe('Papeliz’s own note saves in the workspace', () => {
  it('keeps a cleared note’s save against the vault it was made in, though the vault changed before it finished', async () => {
    ownNoteSaveCalls.notedSaves.length = 0
    const gardenVaultAdapter = new PapelizHeldWritesVaultAdapter([{ vaultNoteRelativePath: 'Plan.md', vaultNoteText: 'the plan\n' }])
    await openTestVault('garden-vault', gardenVaultAdapter)
    await usePapelizWorkspaceStore.getState().openVaultNote('Plan.md')
    const loadedPlanNote = usePapelizWorkspaceStore.getState().loadedVaultNotesByRelativePath['Plan.md']
    if (!loadedPlanNote) throw new Error('Plan.md is not open')
    gardenVaultAdapter.holdNextWrite()
    usePapelizWorkspaceStore.getState().updateVaultNoteDraftText(loadedPlanNote.loadedNoteSessionId, '')
    const planSave = usePapelizWorkspaceStore.getState().saveVaultNoteNow('Plan.md')
    // Another vault opens while the save is still writing.
    const otherVaultOpening = openTestVault('other-vault', new PapelizInMemoryVaultAdapter([{ vaultNoteRelativePath: 'Else.md', vaultNoteText: 'x' }]))
    gardenVaultAdapter.letHeldWriteGo()
    await planSave
    await otherVaultOpening
    expect(ownNoteSaveCalls.notedSaves).toContainEqual(['garden-vault', 'Plan.md', ''])
    expect(ownNoteSaveCalls.notedSaves.some(([papelizVaultId]) => papelizVaultId === 'other-vault')).toBe(false)
  })

  it('reads the records before the vault renames, and carries them once it has', async () => {
    ownNoteSaveCalls.renameSteps.length = 0
    class PapelizRenameStepsVaultAdapter extends PapelizInMemoryVaultAdapter {
      override async renameVaultEntry(fromVaultEntryRelativePath: string, toVaultEntryRelativePath: string): Promise<void> {
        ownNoteSaveCalls.renameSteps.push(`rename ${fromVaultEntryRelativePath} to ${toVaultEntryRelativePath}`)
        return super.renameVaultEntry(fromVaultEntryRelativePath, toVaultEntryRelativePath)
      }
    }
    await openTestVault('rename-vault', new PapelizRenameStepsVaultAdapter([{ vaultNoteRelativePath: 'Draft.md', vaultNoteText: '' }]))
    await usePapelizWorkspaceStore.getState().renameVaultEntry('Draft.md', 'Done')
    expect(ownNoteSaveCalls.renameSteps).toEqual(['read rename-vault Draft.md', 'rename Draft.md to Done.md', 'carry Draft.md to Done.md'])
  })

  it('no longer moves the records from the report to Sync, which runs after the rename', () => {
    ownNoteSaveCalls.renameSteps.length = 0
    reportPapelizSyncVaultEntryRenamed('garden-vault', 'Draft.md', 'Done.md')
    expect(ownNoteSaveCalls.renameSteps).toEqual([])
  })

  it('records newly created notes including empty notes created from links and assistant proposals', async () => {
    ownNoteSaveCalls.notedSaves.length = 0
    const vaultAdapter = new PapelizInMemoryVaultAdapter([{ vaultNoteRelativePath: 'Home.md', vaultNoteText: '# Home' }])
    await openTestVault('create-note-vault', vaultAdapter)

    await usePapelizWorkspaceStore.getState().openOrCreateVaultNoteForWikilinkTarget(null, 'Blank Link Target')
    await usePapelizWorkspaceStore.getState().createVaultNoteFromAssistant('Notes/Empty.md', '')
    await usePapelizWorkspaceStore.getState().createVaultNoteFromAssistant('Notes/Filled.md', '# Filled')

    expect(ownNoteSaveCalls.notedSaves).toContainEqual(['create-note-vault', 'Blank Link Target.md', ''])
    expect(ownNoteSaveCalls.notedSaves).toContainEqual(['create-note-vault', 'Notes/Empty.md', ''])
    expect(ownNoteSaveCalls.notedSaves).toContainEqual(['create-note-vault', 'Notes/Filled.md', '# Filled'])
    await usePapelizWorkspaceStore.getState().closeVaultInWorkspace()
  })
})
