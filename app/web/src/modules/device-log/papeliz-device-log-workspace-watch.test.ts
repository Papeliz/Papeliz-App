import { describe, expect, it } from 'vitest'
import { createPapelizFakeVaultFolder } from '../vault/papeliz-fake-file-system-access.test-support'
import { PapelizFolderOnDiskVaultAdapter } from '../vault/papeliz-folder-on-disk-vault-adapter'
import { makePapelizEndToEndVault } from '../vault/papeliz-vault-encryption'
import { usePapelizVaultArgon2idSettingsForTests } from '../vault/papeliz-vault-encryption-passphrase-key'
import type { PapelizLoadedVaultNote } from '../workspace/papeliz-workspace-store'
import { describePapelizVaultDisplayNameForDeviceLog, listPapelizNoteSavesFailedSince } from './papeliz-device-log-workspace-watch'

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

  it('omits End-to-end vault display names and exact note paths from device log lines and remembered vault names', async () => {
    usePapelizVaultArgon2idSettingsForTests({ argon2idMemoryKibibytes: 64, argon2idPassCount: 1, argon2idParallelism: 1 })
    try {
      const fakeVaultRootHandle = await createPapelizFakeVaultFolder('Secret Medical Vault', {})
      const endToEndMakeResult = await makePapelizEndToEndVault({
        newVaultOpenVault: {
          papelizVaultId: 'secret-e2e-vault-id',
          papelizVaultDisplayName: 'Secret Medical Vault',
          papelizVaultAdapter: new PapelizFolderOnDiskVaultAdapter(fakeVaultRootHandle.asFileSystemDirectoryHandle()),
        },
        vaultPassphrase: 'vault-passphrase-for-redaction-test',
      })
      if (endToEndMakeResult.endToEndVaultUnlockOutcome !== 'unlocked') throw new Error('Expected unlocked End-to-end vault')
      const endToEndOpenVault = endToEndMakeResult.papelizOpenVault
      expect(describePapelizVaultDisplayNameForDeviceLog(endToEndOpenVault)).toBe('End-to-end vault')

      const failedSaveWords = listPapelizNoteSavesFailedSince(
        { loadedVaultNotesByRelativePath: { 'Private/Diagnosis.md': loadedNote('saving') } },
        { openVault: endToEndOpenVault, loadedVaultNotesByRelativePath: { 'Private/Diagnosis.md': loadedNote('save-failed', 'Disk Full') } },
      )
      expect(failedSaveWords).toEqual(['End-to-end vault, [redacted path]: Disk Full'])
      expect(failedSaveWords.join(' ')).not.toContain('Secret Medical Vault')
      expect(failedSaveWords.join(' ')).not.toContain('Diagnosis.md')
    } finally {
      usePapelizVaultArgon2idSettingsForTests(null)
    }
  })
})
