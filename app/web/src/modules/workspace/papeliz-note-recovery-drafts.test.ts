import { describe, expect, it } from 'vitest'
import {
  buildPapelizNoteRecoveryDraftKey,
  carryPapelizNoteRecoveryDraftsThroughMove,
  deleteAllPapelizNoteRecoveryDraftsForVault,
  deletePapelizNoteRecoveryDraftsInside,
  listPapelizNoteRecoveryDraftsInside,
  planPapelizNoteRecoveryDraftMoves,
  type PapelizNoteRecoveryDraft,
  type PapelizNoteRecoveryDraftStorage,
} from './papeliz-note-recovery-drafts'

function createInMemoryRecoveryDraftStorage(initialRecoveryDrafts: readonly PapelizNoteRecoveryDraft[]) {
  const recoveryDraftsByKey = new Map<string, PapelizNoteRecoveryDraft>(
    initialRecoveryDrafts.map((noteRecoveryDraft) => [noteRecoveryDraft.noteRecoveryDraftKey, noteRecoveryDraft]),
  )
  const recoveryDraftOperations: string[] = []
  const recoveryDraftStorage: PapelizNoteRecoveryDraftStorage = {
    listPapelizNoteRecoveryDraftsOfVault: async (papelizVaultId) =>
      [...recoveryDraftsByKey.values()].filter((noteRecoveryDraft) => noteRecoveryDraft.papelizVaultId === papelizVaultId),
    writePapelizNoteRecoveryDraft: async (
      papelizVaultId,
      vaultNoteRelativePath,
      recoveryDraftVaultNoteText,
      recoveryDraftBaseVaultNoteText,
      recoveryDraftWrittenAt = '2026-11-28T00:00:00.000Z',
    ) => {
      const noteRecoveryDraftKey = buildPapelizNoteRecoveryDraftKey(papelizVaultId, vaultNoteRelativePath)
      recoveryDraftOperations.push(`write:${vaultNoteRelativePath}`)
      recoveryDraftsByKey.set(noteRecoveryDraftKey, {
        noteRecoveryDraftKey,
        papelizVaultId,
        vaultNoteRelativePath,
        recoveryDraftVaultNoteText,
        recoveryDraftBaseVaultNoteText,
        recoveryDraftWrittenAt,
      })
    },
    deletePapelizNoteRecoveryDraft: async (papelizVaultId, vaultNoteRelativePath) => {
      recoveryDraftOperations.push(`delete:${vaultNoteRelativePath}`)
      recoveryDraftsByKey.delete(buildPapelizNoteRecoveryDraftKey(papelizVaultId, vaultNoteRelativePath))
    },
  }
  return { recoveryDraftsByKey, recoveryDraftOperations, recoveryDraftStorage }
}

function makeTestRecoveryDraft(papelizVaultId: string, vaultNoteRelativePath: string, recoveryDraftVaultNoteText: string): PapelizNoteRecoveryDraft {
  return {
    noteRecoveryDraftKey: buildPapelizNoteRecoveryDraftKey(papelizVaultId, vaultNoteRelativePath),
    papelizVaultId,
    vaultNoteRelativePath,
    recoveryDraftVaultNoteText,
    recoveryDraftBaseVaultNoteText: '# Base\n',
    recoveryDraftWrittenAt: '2026-11-26T12:00:00.000Z',
  }
}

describe('note recovery drafts on rename, move and trash', () => {
  it('matches only exact notes or nested folder descendants, never sibling prefixes or empty paths', () => {
    const vaultDrafts = [
      makeTestRecoveryDraft('vault-1', 'Plans/Pond.md', '# Pond\n'),
      makeTestRecoveryDraft('vault-1', 'Plans/Sub/Bench.md', '# Bench\n'),
      makeTestRecoveryDraft('vault-1', 'Plans 2/Deck.md', '# Deck\n'),
      makeTestRecoveryDraft('vault-1', 'Seeds.md', '# Seeds\n'),
    ]
    expect(listPapelizNoteRecoveryDraftsInside(vaultDrafts, 'Plans').map((draft) => draft.vaultNoteRelativePath)).toEqual([
      'Plans/Pond.md',
      'Plans/Sub/Bench.md',
    ])
    expect(listPapelizNoteRecoveryDraftsInside(vaultDrafts, 'Seeds.md').map((draft) => draft.vaultNoteRelativePath)).toEqual(['Seeds.md'])
    expect(listPapelizNoteRecoveryDraftsInside(vaultDrafts, '')).toEqual([])
  })

  it('carries a renamed note’s or folder’s recovery drafts to the new paths, writing destinations before deleting old keys', async () => {
    const { recoveryDraftsByKey, recoveryDraftOperations, recoveryDraftStorage } = createInMemoryRecoveryDraftStorage([
      makeTestRecoveryDraft('vault-1', 'Plans/Pond.md', '# Pond\n\nLilies\n'),
      makeTestRecoveryDraft('vault-1', 'Plans/Sub/Bench.md', '# Bench\n\nCedar\n'),
      makeTestRecoveryDraft('vault-1', 'Plans 2/Deck.md', '# Deck\n'),
      makeTestRecoveryDraft('vault-2', 'Plans/Pond.md', '# Other vault\n'),
    ])
    await carryPapelizNoteRecoveryDraftsThroughMove('vault-1', 'Plans', 'Archive/Plans', recoveryDraftStorage)
    expect(recoveryDraftOperations).toEqual([
      'write:Archive/Plans/Pond.md',
      'write:Archive/Plans/Sub/Bench.md',
      'delete:Plans/Pond.md',
      'delete:Plans/Sub/Bench.md',
    ])
    expect([...recoveryDraftsByKey.values()].filter((draft) => draft.papelizVaultId === 'vault-1').map((draft) => draft.vaultNoteRelativePath)).toEqual([
      'Plans 2/Deck.md',
      'Archive/Plans/Pond.md',
      'Archive/Plans/Sub/Bench.md',
    ])
    expect(recoveryDraftsByKey.get(buildPapelizNoteRecoveryDraftKey('vault-1', 'Archive/Plans/Pond.md'))?.recoveryDraftWrittenAt).toBe('2026-11-26T12:00:00.000Z')
    expect(recoveryDraftsByKey.get(buildPapelizNoteRecoveryDraftKey('vault-2', 'Plans/Pond.md'))?.recoveryDraftVaultNoteText).toBe('# Other vault\n')
  })

  it('plans no moves when the source path is empty or unchanged', () => {
    const vaultDrafts = [makeTestRecoveryDraft('vault-1', 'Seeds.md', '# Seeds\n')]
    expect(planPapelizNoteRecoveryDraftMoves(vaultDrafts, '', 'Other.md')).toEqual([])
    expect(planPapelizNoteRecoveryDraftMoves(vaultDrafts, 'Seeds.md', 'Seeds.md')).toEqual([])
  })

  it('deletes every recovery draft at or inside a trashed note or folder without touching siblings or other vaults', async () => {
    const { recoveryDraftsByKey, recoveryDraftStorage } = createInMemoryRecoveryDraftStorage([
      makeTestRecoveryDraft('vault-1', 'Plans/Pond.md', '# Pond\n'),
      makeTestRecoveryDraft('vault-1', 'Plans/Sub/Bench.md', '# Bench\n'),
      makeTestRecoveryDraft('vault-1', 'Plans 2/Deck.md', '# Deck\n'),
      makeTestRecoveryDraft('vault-2', 'Plans/Pond.md', '# Other vault\n'),
    ])
    await deletePapelizNoteRecoveryDraftsInside('vault-1', 'Plans', recoveryDraftStorage)
    expect([...recoveryDraftsByKey.values()].filter((draft) => draft.papelizVaultId === 'vault-1').map((draft) => draft.vaultNoteRelativePath)).toEqual([
      'Plans 2/Deck.md',
    ])
    expect(recoveryDraftsByKey.has(buildPapelizNoteRecoveryDraftKey('vault-2', 'Plans/Pond.md'))).toBe(true)
  })

  it('deletes every recovery draft belonging to one vault without touching other vaults', async () => {
    const { recoveryDraftsByKey, recoveryDraftStorage } = createInMemoryRecoveryDraftStorage([
      makeTestRecoveryDraft('vault-1', 'Plans/Pond.md', '# Pond\n'),
      makeTestRecoveryDraft('vault-1', 'Seeds.md', '# Seeds\n'),
      makeTestRecoveryDraft('vault-2', 'Seeds.md', '# Other vault\n'),
    ])
    await deleteAllPapelizNoteRecoveryDraftsForVault('vault-1', recoveryDraftStorage)
    expect([...recoveryDraftsByKey.values()].filter((draft) => draft.papelizVaultId === 'vault-1')).toEqual([])
    expect([...recoveryDraftsByKey.values()].map((draft) => draft.noteRecoveryDraftKey)).toEqual([
      buildPapelizNoteRecoveryDraftKey('vault-2', 'Seeds.md'),
    ])
  })
})
