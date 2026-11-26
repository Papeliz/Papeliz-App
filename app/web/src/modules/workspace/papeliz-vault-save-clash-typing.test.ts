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
      'Couldn’t close “Garden.md”. This note also changed elsewhere. Select Settle in the status bar, then try again.',
    )

    await usePapelizWorkspaceStore.getState().closeOtherVaultNoteTabs('Seeds.md')
    expect(usePapelizWorkspaceStore.getState().openNoteTabRelativePaths).toEqual(expect.arrayContaining(['Garden.md', 'Seeds.md']))
    await usePapelizWorkspaceStore.getState().closeAllVaultNoteTabs()
    expect(usePapelizWorkspaceStore.getState().openNoteTabRelativePaths).toEqual(['Garden.md'])
  })

  it('keeps the typing in the editor and its recovery copy when a clashed note is put in the trash: the trash is refused', async () => {
    const { fakeVaultRootHandle } = await openGardenWithSaveClash()
    typeIntoGardenNote(`${gardenNoteTextTypedHere}Peppers\n`)
    await vi.waitFor(() => expect(recoveryDraftTestWrites.recoveryDraftTextsByNotePath.get('Garden.md')).toBe(`${gardenNoteTextTypedHere}Peppers\n`), { timeout: 4000 })

    await usePapelizWorkspaceStore.getState().moveVaultEntryToTrash('Garden.md')
    expect(usePapelizWorkspaceStore.getState().openNoteTabRelativePaths).toContain('Garden.md')
    expect(readLoadedGardenNote()).toMatchObject({ noteSaveState: 'save-conflict', draftVaultNoteText: `${gardenNoteTextTypedHere}Peppers\n` })
    expect(recoveryDraftTestWrites.recoveryDraftTextsByNotePath.get('Garden.md')).toBe(`${gardenNoteTextTypedHere}Peppers\n`)
    const vaultFilesAfterTrash = await readPapelizFakeVaultFolder(fakeVaultRootHandle)
    expect(vaultFilesAfterTrash['Garden.md']).toBe(gardenNoteTextSavedElsewhere)
    expect(Object.keys(vaultFilesAfterTrash).filter((vaultFilePath) => vaultFilePath.startsWith('.trash/'))).toEqual([])
    expect(usePapelizWorkspaceStore.getState().workspaceNotices.at(-1)?.workspaceNoticeMessage).toBe(
      'Couldn’t move “Garden.md” to the trash. This note also changed elsewhere. Select Settle in the status bar, then try again.',
    )

    // The Assistant's trash is refused the same way.
    await expect(usePapelizWorkspaceStore.getState().moveVaultEntriesToTrashFromAssistant(['Garden.md'])).rejects.toEqual(new PapelizVaultOperationError('Changed Elsewhere Too'))
    expect(usePapelizWorkspaceStore.getState().openNoteTabRelativePaths).toContain('Garden.md')
  })

  it('refuses to put a folder in the trash while a note in it waits on a clash, or its save failed', async () => {
    const fakeVaultRootHandle = await createPapelizFakeVaultFolder('Field Notes', { 'Beds/Kale.md': gardenNoteText, 'Beds/Peas.md': '# Peas\n' })
    const folderVaultAdapter = new PapelizFolderOnDiskVaultAdapter(fakeVaultRootHandle as unknown as FileSystemDirectoryHandle)
    await usePapelizWorkspaceStore.getState().openVaultInWorkspace(
      { papelizVaultId: 'save-clash-folder-vault', papelizVaultDisplayName: 'Field Notes', papelizVaultAdapter: folderVaultAdapter },
      { firstVaultNoteRelativePathToOpen: 'Beds/Kale.md', firstNoteViewMode: 'md-code', expandAllTopLevelFolders: true },
    )
    const kaleSessionId = usePapelizWorkspaceStore.getState().loadedVaultNotesByRelativePath['Beds/Kale.md']!.loadedNoteSessionId
    usePapelizWorkspaceStore.getState().updateVaultNoteDraftText(kaleSessionId, gardenNoteTextTypedHere)
    await folderVaultAdapter.writeVaultNoteText('Beds/Kale.md', gardenNoteTextSavedElsewhere)
    await usePapelizWorkspaceStore.getState().saveVaultNoteNow('Beds/Kale.md')
    expect(usePapelizWorkspaceStore.getState().loadedVaultNotesByRelativePath['Beds/Kale.md']?.noteSaveState).toBe('save-conflict')
    await usePapelizWorkspaceStore.getState().moveVaultEntryToTrash('Beds')
    expect(usePapelizWorkspaceStore.getState().openNoteTabRelativePaths).toContain('Beds/Kale.md')
    expect((await readPapelizFakeVaultFolder(fakeVaultRootHandle))['Beds/Kale.md']).toBe(gardenNoteTextSavedElsewhere)

    // A note whose save failed is kept the same way: here another program holds the file.
    await usePapelizWorkspaceStore.getState().openVaultNote('Beds/Peas.md')
    const peasSessionId = usePapelizWorkspaceStore.getState().loadedVaultNotesByRelativePath['Beds/Peas.md']!.loadedNoteSessionId
    const writeVaultNoteTextAsBefore = folderVaultAdapter.writeVaultNoteText.bind(folderVaultAdapter)
    folderVaultAdapter.writeVaultNoteText = async (vaultNoteRelativePath, vaultNoteText) => {
      if (vaultNoteRelativePath === 'Beds/Peas.md') throw new DOMException('Held by another program', 'NoModificationAllowedError')
      return writeVaultNoteTextAsBefore(vaultNoteRelativePath, vaultNoteText)
    }
    usePapelizWorkspaceStore.getState().updateVaultNoteDraftText(peasSessionId, '# Peas\n\nSugar snap\n')
    await usePapelizWorkspaceStore.getState().saveVaultNoteNow('Beds/Peas.md')
    expect(usePapelizWorkspaceStore.getState().loadedVaultNotesByRelativePath['Beds/Peas.md']?.noteSaveState).toBe('save-failed')
    await usePapelizWorkspaceStore.getState().moveVaultEntryToTrash('Beds/Peas.md')
    expect(usePapelizWorkspaceStore.getState().openNoteTabRelativePaths).toContain('Beds/Peas.md')
    expect(usePapelizWorkspaceStore.getState().workspaceNotices.at(-1)?.workspaceNoticeMessage).toBe('Couldn’t move “Peas.md” to the trash because its changes aren’t saved yet.')
  })

  it('checks again in its own turn in the vault’s order, so a clash met by a save queued during its own saves still refuses the trash', async () => {
    const fakeVaultRootHandle = await createPapelizFakeVaultFolder('Field Notes', { 'Beds/Kale.md': gardenNoteText, 'Beds/Peas.md': '# Peas\n' })
    const folderVaultAdapter = new PapelizFolderOnDiskVaultAdapter(fakeVaultRootHandle as unknown as FileSystemDirectoryHandle)
    await usePapelizWorkspaceStore.getState().openVaultInWorkspace(
      { papelizVaultId: 'save-clash-queued-vault', papelizVaultDisplayName: 'Field Notes', papelizVaultAdapter: folderVaultAdapter },
      { firstVaultNoteRelativePathToOpen: 'Beds/Kale.md', firstNoteViewMode: 'md-code', expandAllTopLevelFolders: true },
    )
    await usePapelizWorkspaceStore.getState().openVaultNote('Beds/Peas.md')
    const kaleSessionId = usePapelizWorkspaceStore.getState().loadedVaultNotesByRelativePath['Beds/Kale.md']!.loadedNoteSessionId
    const peasSessionId = usePapelizWorkspaceStore.getState().loadedVaultNotesByRelativePath['Beds/Peas.md']!.loadedNoteSessionId
    // While the trash saves Peas, Kale is typed in, another app saves Kale's same line, and Kale's save is queued, ahead
    // of the trash's own turn.
    const writeVaultNoteTextAsBefore = folderVaultAdapter.writeVaultNoteText.bind(folderVaultAdapter)
    let isKaleChangedDuringTrashSaves = false
    folderVaultAdapter.writeVaultNoteText = async (vaultNoteRelativePath, vaultNoteText) => {
      if (vaultNoteRelativePath === 'Beds/Peas.md' && !isKaleChangedDuringTrashSaves) {
        isKaleChangedDuringTrashSaves = true
        usePapelizWorkspaceStore.getState().updateVaultNoteDraftText(kaleSessionId, gardenNoteTextTypedHere)
        await writeVaultNoteTextAsBefore('Beds/Kale.md', gardenNoteTextSavedElsewhere)
        void usePapelizWorkspaceStore.getState().saveVaultNoteNow('Beds/Kale.md')
      }
      return writeVaultNoteTextAsBefore(vaultNoteRelativePath, vaultNoteText)
    }
    usePapelizWorkspaceStore.getState().updateVaultNoteDraftText(peasSessionId, '# Peas\n\nSugar snap\n')
    await usePapelizWorkspaceStore.getState().moveVaultEntryToTrash('Beds')

    expect(usePapelizWorkspaceStore.getState().loadedVaultNotesByRelativePath['Beds/Kale.md']).toMatchObject({
      noteSaveState: 'save-conflict',
      draftVaultNoteText: gardenNoteTextTypedHere,
    })
    expect(usePapelizWorkspaceStore.getState().openNoteTabRelativePaths).toContain('Beds/Kale.md')
    const vaultFilesAfterTrash = await readPapelizFakeVaultFolder(fakeVaultRootHandle)
    expect(vaultFilesAfterTrash['Beds/Kale.md']).toBe(gardenNoteTextSavedElsewhere)
    expect(Object.keys(vaultFilesAfterTrash).filter((vaultFilePath) => vaultFilePath.startsWith('.trash/'))).toEqual([])
  })

  it('refuses an Assistant change, or a picture put in, before it touches a clashed note, with the clash’s reason', async () => {
    await openGardenWithSaveClash()
    typeIntoGardenNote(`${gardenNoteTextTypedHere}Peppers\n`)
    await expect(
      usePapelizWorkspaceStore.getState().writeVaultNoteTextFromAssistant('Garden.md', `${gardenNoteTextTypedHere}Peppers\nBy the Assistant\n`),
    ).rejects.toEqual(new PapelizVaultOperationError('Changed Elsewhere Too'))
    expect(readLoadedGardenNote()).toMatchObject({ noteSaveState: 'save-conflict', draftVaultNoteText: `${gardenNoteTextTypedHere}Peppers\n` })

    const { usePapelizImagineStore } = await import('../assistant/papeliz-assistant-imagine-store')
    const pictureLinkText = '![A fox](pictures/fox.png)\n'
    usePapelizImagineStore.setState({
      imaginePictures: [
        {
          imaginePictureId: 'fox-picture',
          imaginePictureOrigin: 'generated',
          imaginePictureBlob: new Blob(['fox']),
          imaginePicturePreviewUrl: 'blob:fox',
          imaginePictureFormat: 'png',
          imaginePictureMetadataNames: [],
          isRemoveMetadataOn: true,
          imaginePictureDescriptionText: 'A fox',
          imaginePictureModelLabel: null,
          savedVaultFileRelativePath: 'pictures/fox.png',
          removedMetadataNamesWhenSaved: [],
          imaginePictureProblem: null,
        },
      ],
      imaginePictureInsertion: {
        imaginePictureId: 'fox-picture',
        vaultNoteRelativePath: 'Garden.md',
        vaultNoteTextWhenProposed: `${gardenNoteTextTypedHere}Peppers\n`,
        plannedPictureVaultFileRelativePath: 'pictures/fox.png',
        pictureNoteTextInsertion: { insertedAtTextOffset: 0, insertedNoteText: pictureLinkText, editedVaultNoteText: `${pictureLinkText}${gardenNoteTextTypedHere}Peppers\n` },
        insertionStage: 'proposed',
        insertionProblem: null,
      },
    })
    await usePapelizImagineStore.getState().acceptImaginePictureInsertion()
    expect(usePapelizImagineStore.getState().imaginePictureInsertion).toMatchObject({
      insertionStage: 'failed',
      insertionProblem: 'This note also changed elsewhere. Select Settle in the status bar, then try again.',
    })
    expect(readLoadedGardenNote()?.draftVaultNoteText).toBe(`${gardenNoteTextTypedHere}Peppers\n`)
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
      'Couldn’t close “Garden.md”. This note was moved or deleted elsewhere. Select Settle in the status bar, then try again.',
    )
  })
})
