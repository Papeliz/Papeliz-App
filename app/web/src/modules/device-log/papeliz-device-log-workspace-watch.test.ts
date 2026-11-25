import { describe, expect, it } from 'vitest'
import type { PapelizLoadedVaultNote } from '../workspace/papeliz-workspace-store'
import { listPapelizNoteSavesFailedSince } from './papeliz-device-log-workspace-watch'

function loadedNote(noteSaveState: PapelizLoadedVaultNote['noteSaveState'], noteSaveErrorMessage: string | null = null): PapelizLoadedVaultNote {
  return {
    loadedNoteSessionId: 1,
    noteLoadState: 'loaded',
    noteLoadErrorMessage: null,
    savedVaultNoteText: 'saved text that never reaches the log',
    draftVaultNoteText: 'typed text that never reaches the log',
    noteSaveState,
    noteSaveErrorMessage,
  }
}

const gardenVault = { papelizVaultId: 'garden-vault', papelizVaultDisplayName: 'Garden', papelizVaultAdapter: {} } as never

describe('Papeliz device log: failed note saves', () => {
  it('names a note whose save just failed by its vault, path and failure, never its text', () => {
    const failedSaveWords = listPapelizNoteSavesFailedSince(
      { loadedVaultNotesByRelativePath: { 'Plan.md': loadedNote('saving') } },
      { openVault: gardenVault, loadedVaultNotesByRelativePath: { 'Plan.md': loadedNote('save-failed', 'Couldn’t save · Disk Full') } },
    )
    expect(failedSaveWords).toEqual(['Vault “Garden”, Plan.md: Couldn’t save · Disk Full'])
    expect(failedSaveWords.join(' ')).not.toContain('never reaches the log')
  })

  it('names a failure once, not again while it stays failed', () => {
    const failedNotes = { 'Plan.md': loadedNote('save-failed', 'File In Use') }
    expect(
      listPapelizNoteSavesFailedSince({ loadedVaultNotesByRelativePath: failedNotes }, { openVault: gardenVault, loadedVaultNotesByRelativePath: { ...failedNotes } }),
    ).toEqual([])
  })
})
