import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPapelizFakeVaultFolder, readPapelizFakeVaultFolder } from '../vault/papeliz-fake-file-system-access.test-support'
import { PapelizFolderOnDiskVaultAdapter } from '../vault/papeliz-folder-on-disk-vault-adapter'
import { PapelizVaultOperationError } from '../vault/papeliz-vault-adapter'
import { usePapelizWorkspaceStore } from './papeliz-workspace-store'

// Typing while a save clash stands (another app saved the same lines): the note stays in the clash, with Settle, and
// writes nothing over the other app's version; Settle takes in what was typed since; closing its tab keeps it open and
// says why; its recovery copy keeps the typing.

// The recovery copies the workspace writes, kept here in place of the browser's database.
const recoveryDraftTestWrites = vi.hoisted(() => ({ recoveryDraftTextsByNotePath: new Map<string, string>() }))

vi.mock('./papeliz-note-recovery-drafts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./papeliz-note-recovery-drafts')>()),
  readPapelizNoteRecoveryDraft: async () => null,
  writePapelizNoteRecoveryDraft: async (...[, vaultNoteRelativePath, recoveryDraftVaultNoteText]: [string, string, string]) => {
    recoveryDraftTestWrites.recoveryDraftTextsByNotePath.set(vaultNoteRelativePath, recoveryDraftVaultNoteText)
  },
  deletePapelizNoteRecoveryDraft: async (...[, vaultNoteRelativePath]: [string, string]) => {
    recoveryDraftTestWrites.recoveryDraftTextsByNotePath.delete(vaultNoteRelativePath)
  },
}))

const gardenNoteText = '# Garden\n\nKale\nBeans\nTomatoes\n'
const gardenNoteTextSavedElsewhere = '# Garden\n\nKale, curly\nBeans\nTomatoes\n'
const gardenNoteTextTypedHere = '# Garden\n\nKale, red\nBeans\nTomatoes\n'

async function openFolderTestVault() {
  const fakeVaultRootHandle = await createPapelizFakeVaultFolder('Field Notes', { 'Garden.md': gardenNoteText, 'Seeds.md': '# Seeds\n' })
  const folderVaultAdapter = new PapelizFolderOnDiskVaultAdapter(fakeVaultRootHandle as unknown as FileSystemDirectoryHandle)
  await usePapelizWorkspaceStore.getState().openVaultInWorkspace(
    { papelizVaultId: 'save-clash-typing-vault', papelizVaultDisplayName: 'Field Notes', papelizVaultAdapter: folderVaultAdapter },
    { firstVaultNoteRelativePathToOpen: 'Garden.md', firstNoteViewMode: 'md-code', expandAllTopLevelFolders: false },
  )
  return { fakeVaultRootHandle, folderVaultAdapter }
}

function readLoadedGardenNote() {
  return usePapelizWorkspaceStore.getState().loadedVaultNotesByRelativePath['Garden.md']
}

function typeIntoGardenNote(typedVaultNoteText: string) {
  usePapelizWorkspaceStore.getState().updateVaultNoteDraftText(readLoadedGardenNote()!.loadedNoteSessionId, typedVaultNoteText)
}

async function readGardenNoteOnDisk(fakeVaultRootHandle: Awaited<ReturnType<typeof openFolderTestVault>>['fakeVaultRootHandle']) {
  return (await readPapelizFakeVaultFolder(fakeVaultRootHandle))['Garden.md']
}

// This tab typed "Kale, red" while another app saved "Kale, curly" on the same line: the save meets a clash.
async function openGardenWithSaveClash() {
  const openedTestVault = await openFolderTestVault()
  typeIntoGardenNote(gardenNoteTextTypedHere)
  await openedTestVault.folderVaultAdapter.writeVaultNoteText('Garden.md', gardenNoteTextSavedElsewhere)
  await usePapelizWorkspaceStore.getState().saveVaultNoteNow('Garden.md')
  expect(readLoadedGardenNote()?.noteSaveState).toBe('save-conflict')
  return openedTestVault
}

beforeEach(() => {
  recoveryDraftTestWrites.recoveryDraftTextsByNotePath.clear()
})

afterEach(async () => {
  await usePapelizWorkspaceStore.getState().closeVaultInWorkspace()
})

describe('typing while a save clash stands', () => {
  it('keeps the note in the clash, with Settle, and writes nothing over the other app’s version', async () => {
    const { fakeVaultRootHandle } = await openGardenWithSaveClash()
    typeIntoGardenNote(`${gardenNoteTextTypedHere}Peppers\n`)
    expect(readLoadedGardenNote()?.noteSaveState).toBe('save-conflict')
    await usePapelizWorkspaceStore.getState().saveVaultNoteNow('Garden.md')
    expect(readLoadedGardenNote()).toMatchObject({ noteSaveState: 'save-conflict', draftVaultNoteText: `${gardenNoteTextTypedHere}Peppers\n` })
    expect(usePapelizWorkspaceStore.getState().vaultNoteSaveConflictsByLoadedNoteSessionId[readLoadedGardenNote()!.loadedNoteSessionId]).toBeDefined()
    expect(await readGardenNoteOnDisk(fakeVaultRootHandle)).toBe(gardenNoteTextSavedElsewhere)

    // Typed back to the version it last saved, it still waits on the clash rather than reading as saved.
    typeIntoGardenNote(gardenNoteText)
    await usePapelizWorkspaceStore.getState().saveVaultNoteNow('Garden.md')
    expect(readLoadedGardenNote()?.noteSaveState).toBe('save-conflict')
  })

  it('Settle keeps the choice made and takes in the typing done since the clash', async () => {
    const { fakeVaultRootHandle } = await openGardenWithSaveClash()
    typeIntoGardenNote(`${gardenNoteTextTypedHere}Peppers\n`)
    // Kept the other app's line; the line typed since is added to it.
    await usePapelizWorkspaceStore.getState().resolveVaultNoteSaveConflict(readLoadedGardenNote()!.loadedNoteSessionId, { 'conflict-1': 'saved' })
    expect(await readGardenNoteOnDisk(fakeVaultRootHandle)).toBe(`${gardenNoteTextSavedElsewhere}Peppers\n`)
    expect(readLoadedGardenNote()).toMatchObject({ noteSaveState: 'saved', draftVaultNoteText: `${gardenNoteTextSavedElsewhere}Peppers\n` })
  })

  it('asks again, with the typing in it, when the typing since the clash changed the lines that clashed', async () => {
    const { fakeVaultRootHandle } = await openGardenWithSaveClash()
    const typedOnClashedLineText = '# Garden\n\nKale, red and green\nBeans\nTomatoes\n'
    typeIntoGardenNote(typedOnClashedLineText)
    await usePapelizWorkspaceStore.getState().resolveVaultNoteSaveConflict(readLoadedGardenNote()!.loadedNoteSessionId, { 'conflict-1': 'saved' })
    // Nothing was written over either version, and the clash now holds the newest typing.
    expect(await readGardenNoteOnDisk(fakeVaultRootHandle)).toBe(gardenNoteTextSavedElsewhere)
    const askedAgainSaveConflict = usePapelizWorkspaceStore.getState().vaultNoteSaveConflictsByLoadedNoteSessionId[readLoadedGardenNote()!.loadedNoteSessionId]
    expect(askedAgainSaveConflict).toMatchObject({ vaultNoteSaveConflictKind: 'same-lines-changed', myVaultNoteText: typedOnClashedLineText, savedElsewhereVaultNoteText: gardenNoteTextSavedElsewhere })
    expect(readLoadedGardenNote()).toMatchObject({ noteSaveState: 'save-conflict', draftVaultNoteText: typedOnClashedLineText })
    await usePapelizWorkspaceStore.getState().resolveVaultNoteSaveConflict(readLoadedGardenNote()!.loadedNoteSessionId, { 'conflict-1': 'mine' })
    expect(await readGardenNoteOnDisk(fakeVaultRootHandle)).toBe(typedOnClashedLineText)
  })

  it('keeps a clashed note’s tab open when it’s closed, alone or with the others, and says why', async () => {
    await openGardenWithSaveClash()
    await usePapelizWorkspaceStore.getState().openVaultNote('Seeds.md')
    typeIntoGardenNote(`${gardenNoteTextTypedHere}Peppers\n`)

    await usePapelizWorkspaceStore.getState().closeVaultNoteTab('Garden.md')
    expect(usePapelizWorkspaceStore.getState().openNoteTabRelativePaths).toContain('Garden.md')
    expect(readLoadedGardenNote()?.draftVaultNoteText).toBe(`${gardenNoteTextTypedHere}Peppers\n`)
    expect(usePapelizWorkspaceStore.getState().workspaceNotices.at(-1)?.workspaceNoticeMessage).toBe(
      'Couldn’t close “Garden.md”. It changed elsewhere too. Press Settle in the status bar, then try again.',
    )

    await usePapelizWorkspaceStore.getState().closeOtherVaultNoteTabs('Seeds.md')
    expect(usePapelizWorkspaceStore.getState().openNoteTabRelativePaths).toEqual(expect.arrayContaining(['Garden.md', 'Seeds.md']))
    await usePapelizWorkspaceStore.getState().closeAllVaultNoteTabs()
    expect(usePapelizWorkspaceStore.getState().openNoteTabRelativePaths).toEqual(['Garden.md'])
  })

  it('keeps the typing in the note’s recovery copy while the clash stands', async () => {
    await openGardenWithSaveClash()
    typeIntoGardenNote(`${gardenNoteTextTypedHere}Peppers\n`)
    await vi.waitFor(() => expect(recoveryDraftTestWrites.recoveryDraftTextsByNotePath.get('Garden.md')).toBe(`${gardenNoteTextTypedHere}Peppers\n`), { timeout: 4000 })
    await usePapelizWorkspaceStore.getState().saveVaultNoteNow('Garden.md')
    expect(recoveryDraftTestWrites.recoveryDraftTextsByNotePath.get('Garden.md')).toBe(`${gardenNoteTextTypedHere}Peppers\n`)
  })

  it('names the clash when a note moved or deleted elsewhere stops a replacing write, and a same-lines clash as changed', async () => {
    const { folderVaultAdapter } = await openFolderTestVault()
    typeIntoGardenNote(gardenNoteTextTypedHere)
    await folderVaultAdapter.moveVaultEntryToTrash('Garden.md')
    await usePapelizWorkspaceStore.getState().saveVaultNoteNow('Garden.md')
    expect(usePapelizWorkspaceStore.getState().vaultNoteSaveConflictsByLoadedNoteSessionId[readLoadedGardenNote()!.loadedNoteSessionId]?.vaultNoteSaveConflictKind).toBe(
      'deleted-elsewhere',
    )
    typeIntoGardenNote(`${gardenNoteTextTypedHere}Peppers\n`)
    expect(readLoadedGardenNote()?.noteSaveState).toBe('save-conflict')
    await expect(usePapelizWorkspaceStore.getState().replaceVaultNoteWithStoppedSaveTyping('Garden.md', async () => 'Newer typing')).rejects.toEqual(
      new PapelizVaultOperationError('Moved Or Deleted Elsewhere'),
    )
    await usePapelizWorkspaceStore.getState().closeVaultNoteTab('Garden.md')
    expect(usePapelizWorkspaceStore.getState().workspaceNotices.at(-1)?.workspaceNoticeMessage).toBe(
      'Couldn’t close “Garden.md”. It was moved or deleted elsewhere. Press Settle in the status bar, then try again.',
    )
  })
})
