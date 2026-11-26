import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPapelizFakeVaultFolder, readPapelizFakeVaultFolder } from '../vault/papeliz-fake-file-system-access.test-support'
import { PapelizFolderOnDiskVaultAdapter } from '../vault/papeliz-folder-on-disk-vault-adapter'
import { describePapelizVaultError } from '../vault/papeliz-vault-adapter'
import { isPapelizEndToEndVaultAdapter } from '../vault/papeliz-vault-encryption'
import { buildPapelizVaultEncryptionChangeLockName } from '../vault/papeliz-vault-encryption-kind-change'
import { usePapelizVaultEncryptionDeviceStoreForTests, type PapelizRecentVaultEncryptionKindRecord } from '../vault/papeliz-vault-encryption-device-store'
import { usePapelizVaultArgon2idSettingsForTests } from '../vault/papeliz-vault-encryption-passphrase-key'
import { usePapelizWorkspaceStore } from './papeliz-workspace-store'

// A change of the open vault's encryption runs in the workspace, so it finishes there whatever happens to the window
// that started it; while it holds the vault, every write to it is refused; and a change refused after the hold gives
// the vault back as it was.

vi.mock('./papeliz-note-recovery-drafts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./papeliz-note-recovery-drafts')>()),
  readPapelizNoteRecoveryDraft: async () => null,
  writePapelizNoteRecoveryDraft: async () => undefined,
  deletePapelizNoteRecoveryDraft: async () => undefined,
}))

const testVaultPassphrase = 'maple river cloud lantern'
const testVaultId = 'encryption-change-in-workspace-vault'
const fieldNoteTexts: Record<string, string> = { 'Garden.md': '# Garden\n\nKale\n', 'Seeds.md': '# Seeds\n\nTomato\n' }

beforeEach(() => {
  usePapelizVaultArgon2idSettingsForTests({ argon2idMemoryKibibytes: 64, argon2idPassCount: 1, argon2idParallelism: 1 })
  const recentKindRecords = new Map<string, PapelizRecentVaultEncryptionKindRecord>()
  usePapelizVaultEncryptionDeviceStoreForTests(
    {
      readRememberedVaultEncryptionKeyRecord: async () => undefined,
      putRememberedVaultEncryptionKeyRecord: async () => undefined,
      deleteRememberedVaultEncryptionKeyRecord: async () => undefined,
      readAllRecentVaultEncryptionKindRecords: async () => [...recentKindRecords.values()],
      putRecentVaultEncryptionKindRecord: async (recentKindRecord) => void recentKindRecords.set(recentKindRecord.papelizVaultId, recentKindRecord),
    },
    null,
  )
})

afterEach(async () => {
  vi.restoreAllMocks()
  usePapelizWorkspaceStore.setState({ vaultCloseQuestion: null })
  await usePapelizWorkspaceStore.getState().closeVaultInWorkspace()
  usePapelizVaultArgon2idSettingsForTests(null)
  usePapelizVaultEncryptionDeviceStoreForTests(null)
})

async function openFieldNotesVault() {
  const fakeVaultRootHandle = await createPapelizFakeVaultFolder('Field Notes', fieldNoteTexts)
  const folderVaultAdapter = new PapelizFolderOnDiskVaultAdapter(fakeVaultRootHandle.asFileSystemDirectoryHandle())
  await usePapelizWorkspaceStore
    .getState()
    .openVaultInWorkspace(
      { papelizVaultId: testVaultId, papelizVaultDisplayName: 'Field Notes', papelizVaultAdapter: folderVaultAdapter },
      { firstVaultNoteRelativePathToOpen: 'Garden.md', firstNoteViewMode: 'md-code', expandAllTopLevelFolders: false },
    )
  return { fakeVaultRootHandle, folderVaultAdapter }
}

// What a write gives back: 'written', or the code it was refused with.
async function readWriteOutcome(vaultWrite: Promise<unknown>): Promise<string> {
  try {
    await vaultWrite
    return 'written'
  } catch (vaultWriteError) {
    return describePapelizVaultError(vaultWriteError)
  }
}

describe('a change of encryption runs in the workspace', () => {
  it('finishes a change to End-to-end in the workspace with no window at all, and the vault is open as End-to-end', async () => {
    await openFieldNotesVault()
    const openVaultEncryptionKindChangeResult = await usePapelizWorkspaceStore
      .getState()
      .runOpenVaultEncryptionKindChange({ vaultEncryptionKindChangeDirection: 'to-end-to-end', vaultPassphrase: testVaultPassphrase })
    expect(openVaultEncryptionKindChangeResult).toEqual({ openVaultEncryptionKindChangeOutcome: 'changed' })
    const workspaceStateAfterChange = usePapelizWorkspaceStore.getState()
    expect(workspaceStateAfterChange.isOpenVaultEncryptionChanging).toBe(false)
    expect(workspaceStateAfterChange.openVault?.papelizVaultId).toBe(testVaultId)
    expect(isPapelizEndToEndVaultAdapter(workspaceStateAfterChange.openVault!.papelizVaultAdapter)).toBe(true)
    // A note made now is written encrypted, through the vault's new adapter.
    expect(await readWriteOutcome(workspaceStateAfterChange.createVaultNoteFromAssistant('After.md', '# After\n'))).toBe('written')
    expect(await workspaceStateAfterChange.openVault!.papelizVaultAdapter.readVaultNoteText('After.md')).toBe('# After\n')
  })

  it('refuses every write while the vault is held, with the change’s words, and writes nothing until it gives the vault back', async () => {
    const { fakeVaultRootHandle } = await openFieldNotesVault()
    const vaultFilesBeforeHold = await readPapelizFakeVaultFolder(fakeVaultRootHandle)
    await usePapelizWorkspaceStore.getState().holdOpenVaultForEncryptionChange()
    const heldWorkspace = usePapelizWorkspaceStore.getState()
    const heldVaultAdapter = heldWorkspace.openVault!.papelizVaultAdapter
    expect({
      assistantNewNote: await readWriteOutcome(heldWorkspace.createVaultNoteFromAssistant('Made During.md', '# Made During\n')),
      assistantNoteChange: await readWriteOutcome(heldWorkspace.writeVaultNoteTextFromAssistant('Garden.md', '# Garden\n\nKale, red\n')),
      assistantSettingsFile: await readWriteOutcome(heldWorkspace.writePapelizVaultSettingsFileFromAssistant(heldVaultAdapter, 'test-settings.json', '{}')),
    }).toEqual({
      assistantNewNote: 'Encryption Change Running',
      assistantNoteChange: 'Encryption Change Running',
      assistantSettingsFile: 'Encryption Change Running',
    })
    // The trash and New Note show their failure in a notice, with the change's sentence, rather than throwing.
    await heldWorkspace.moveVaultEntryToTrash('Seeds.md')
    expect(JSON.stringify(usePapelizWorkspaceStore.getState().workspaceNotices.at(-1))).toContain('This vault’s encryption is already being changed.')
    await heldWorkspace.createVaultNoteInFolder('')
    expect(await readPapelizFakeVaultFolder(fakeVaultRootHandle)).toEqual(vaultFilesBeforeHold)

    // Given back, writes go through again.
    await usePapelizWorkspaceStore.getState().finishOpenVaultEncryptionChange(null)
    expect(await readWriteOutcome(usePapelizWorkspaceStore.getState().createVaultNoteFromAssistant('After.md', '# After\n'))).toBe('written')
  })

  it('refuses a note made while a change to End-to-end runs, so nothing is written plain beside the encrypted files', async () => {
    const { fakeVaultRootHandle } = await openFieldNotesVault()
    let duringChangeWriteOutcome: Promise<string> | null = null
    const openVaultEncryptionKindChangeResult = await usePapelizWorkspaceStore.getState().runOpenVaultEncryptionKindChange({
      vaultEncryptionKindChangeDirection: 'to-end-to-end',
      vaultPassphrase: testVaultPassphrase,
      // The first file being encrypted: the vault is held.
      onVaultEncryptionKindChangeProgress: () => {
        duringChangeWriteOutcome ??= readWriteOutcome(usePapelizWorkspaceStore.getState().createVaultNoteFromAssistant('Made During.md', '# Made During\n'))
      },
    })
    expect(openVaultEncryptionKindChangeResult).toEqual({ openVaultEncryptionKindChangeOutcome: 'changed' })
    expect(await duringChangeWriteOutcome).toBe('Encryption Change Running')
    expect(Object.keys(await readPapelizFakeVaultFolder(fakeVaultRootHandle)).filter((storedVaultFilePath) => storedVaultFilePath.endsWith('.md'))).toEqual([])
    const changedVaultAdapter = usePapelizWorkspaceStore.getState().openVault!.papelizVaultAdapter
    for (const [noteRelativePath, noteText] of Object.entries(fieldNoteTexts)) expect(await changedVaultAdapter.readVaultNoteText(noteRelativePath)).toBe(noteText)
    expect(await readWriteOutcome(changedVaultAdapter.readVaultNoteText('Made During.md'))).not.toBe('written')
  })

  it('gives the vault back as it was when the change is refused after the hold, so writes go through and nothing stays held', async () => {
    await openFieldNotesVault()
    // Another tab of the same vault is changing it.
    let letOtherTabChangeEnd: () => void = () => undefined
    const otherTabChangeLockHeld = new Promise<void>((resolveLockHeld) => {
      void navigator.locks.request(buildPapelizVaultEncryptionChangeLockName(testVaultId), () => {
        resolveLockHeld()
        return new Promise<void>((resolveOtherTabChange) => {
          letOtherTabChangeEnd = resolveOtherTabChange
        })
      })
    })
    await otherTabChangeLockHeld
    try {
      const openVaultEncryptionKindChangeResult = await usePapelizWorkspaceStore
        .getState()
        .runOpenVaultEncryptionKindChange({ vaultEncryptionKindChangeDirection: 'to-end-to-end', vaultPassphrase: testVaultPassphrase })
      expect(openVaultEncryptionKindChangeResult).toEqual({ openVaultEncryptionKindChangeOutcome: 'refused', vaultEncryptionFailureCode: 'Encryption Change Running' })
    } finally {
      letOtherTabChangeEnd()
    }
    const workspaceStateAfterRefusal = usePapelizWorkspaceStore.getState()
    expect(workspaceStateAfterRefusal.isOpenVaultEncryptionChanging).toBe(false)
    expect(isPapelizEndToEndVaultAdapter(workspaceStateAfterRefusal.openVault!.papelizVaultAdapter)).toBe(false)
    expect(await readWriteOutcome(workspaceStateAfterRefusal.createVaultNoteFromAssistant('After.md', '# After\n'))).toBe('written')
  })

  it('starts nothing while a note can’t be saved: the question opens, and the vault isn’t held', async () => {
    const { folderVaultAdapter } = await openFieldNotesVault()
    // Garden clashes: typed here while another app saved it.
    const gardenLoadedNote = usePapelizWorkspaceStore.getState().loadedVaultNotesByRelativePath['Garden.md']!
    usePapelizWorkspaceStore.getState().updateVaultNoteDraftText(gardenLoadedNote.loadedNoteSessionId, '# Garden\n\nKale, red\n')
    await folderVaultAdapter.writeVaultNoteText('Garden.md', '# Garden\n\nKale, curly\n')
    await usePapelizWorkspaceStore.getState().saveVaultNoteNow('Garden.md')
    const openVaultEncryptionKindChangeResult = await usePapelizWorkspaceStore
      .getState()
      .runOpenVaultEncryptionKindChange({ vaultEncryptionKindChangeDirection: 'to-end-to-end', vaultPassphrase: testVaultPassphrase })
    expect(openVaultEncryptionKindChangeResult).toEqual({ openVaultEncryptionKindChangeOutcome: 'not-started' })
    const workspaceStateAfterAsk = usePapelizWorkspaceStore.getState()
    expect(workspaceStateAfterAsk.vaultCloseQuestion?.vaultCloseKind).toBe('change-vault-encryption')
    expect(workspaceStateAfterAsk.isOpenVaultEncryptionChanging).toBe(false)
    expect(isPapelizEndToEndVaultAdapter(workspaceStateAfterAsk.openVault!.papelizVaultAdapter)).toBe(false)
  })
})
