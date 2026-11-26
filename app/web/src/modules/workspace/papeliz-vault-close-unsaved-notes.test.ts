import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPapelizFakeVaultFolder } from '../vault/papeliz-fake-file-system-access.test-support'
import { PapelizFolderOnDiskVaultAdapter } from '../vault/papeliz-folder-on-disk-vault-adapter'
import { PapelizVaultOperationError } from '../vault/papeliz-vault-adapter'
import { usePapelizWorkspaceStore } from './papeliz-workspace-store'

// Closing a vault while a note can't be saved (a save clash, or a save that failed): every way of closing asks first,
// naming the note, and Close Anyway is offered only when every note left is a failed save. Every close writes the
// recovery copies before the notes are cleared, so the last typing is kept.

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

const gardenNoteText = '# Garden\n\nKale\nBeans\n'
const gardenNoteTextSavedElsewhere = '# Garden\n\nKale, curly\nBeans\n'
const gardenNoteTextTypedHere = '# Garden\n\nKale, red\nBeans\n'
const seedsNoteText = '# Seeds\n\nTomato\n'

async function openFieldNotesVault() {
  const fakeVaultRootHandle = await createPapelizFakeVaultFolder('Field Notes', { 'Garden.md': gardenNoteText, 'Seeds.md': seedsNoteText })
  const folderVaultAdapter = new PapelizFolderOnDiskVaultAdapter(fakeVaultRootHandle as unknown as FileSystemDirectoryHandle)
  const fieldNotesOpenVault = { papelizVaultId: 'vault-close-unsaved-notes-vault', papelizVaultDisplayName: 'Field Notes', papelizVaultAdapter: folderVaultAdapter }
  await usePapelizWorkspaceStore
    .getState()
    .openVaultInWorkspace(fieldNotesOpenVault, { firstVaultNoteRelativePathToOpen: 'Garden.md', firstNoteViewMode: 'md-code', expandAllTopLevelFolders: false })
  await usePapelizWorkspaceStore.getState().openVaultNote('Seeds.md')
  return { folderVaultAdapter, fieldNotesOpenVault }
}

function readLoadedNote(vaultNoteRelativePath: string) {
  return usePapelizWorkspaceStore.getState().loadedVaultNotesByRelativePath[vaultNoteRelativePath]
}

function typeIntoNote(vaultNoteRelativePath: string, typedVaultNoteText: string) {
  usePapelizWorkspaceStore.getState().updateVaultNoteDraftText(readLoadedNote(vaultNoteRelativePath)!.loadedNoteSessionId, typedVaultNoteText)
}

// Garden typed "Kale, red" while another app saved "Kale, curly" on the same line.
async function putGardenInSaveClash(folderVaultAdapter: PapelizFolderOnDiskVaultAdapter) {
  typeIntoNote('Garden.md', gardenNoteTextTypedHere)
  await folderVaultAdapter.writeVaultNoteText('Garden.md', gardenNoteTextSavedElsewhere)
  await usePapelizWorkspaceStore.getState().saveVaultNoteNow('Garden.md')
  expect(readLoadedNote('Garden.md')?.noteSaveState).toBe('save-conflict')
}

// Seeds can't be written: another program has the file open.
async function failSeedsSave(folderVaultAdapter: PapelizFolderOnDiskVaultAdapter) {
  const writeVaultNoteTextAsBuilt = folderVaultAdapter.writeVaultNoteText.bind(folderVaultAdapter)
  vi.spyOn(folderVaultAdapter, 'writeVaultNoteText').mockImplementation(async (vaultNoteRelativePath, vaultNoteText) => {
    if (vaultNoteRelativePath === 'Seeds.md') throw new PapelizVaultOperationError('File In Use')
    return writeVaultNoteTextAsBuilt(vaultNoteRelativePath, vaultNoteText)
  })
  typeIntoNote('Seeds.md', `${seedsNoteText}Basil\n`)
  await usePapelizWorkspaceStore.getState().saveVaultNoteNow('Seeds.md')
  expect(readLoadedNote('Seeds.md')?.noteSaveState).toBe('save-failed')
}

beforeEach(() => {
  recoveryDraftTestWrites.recoveryDraftTextsByNotePath.clear()
})

afterEach(async () => {
  vi.restoreAllMocks()
  usePapelizWorkspaceStore.setState({ vaultCloseQuestion: null })
  await usePapelizWorkspaceStore.getState().closeVaultInWorkspace()
})

describe('every close keeps the last typing', () => {
  it('writes the recovery copies before the notes are cleared, so typing just before the close is kept', async () => {
    const { folderVaultAdapter } = await openFieldNotesVault()
    await putGardenInSaveClash(folderVaultAdapter)
    await vi.waitFor(() => expect(recoveryDraftTestWrites.recoveryDraftTextsByNotePath.get('Garden.md')).toBe(gardenNoteTextTypedHere), { timeout: 4000 })
    // Newer typing, closed straight away, before its copy's second has passed.
    typeIntoNote('Garden.md', `${gardenNoteTextTypedHere}Peppers\n`)
    await usePapelizWorkspaceStore.getState().closeVaultInWorkspace()
    expect(recoveryDraftTestWrites.recoveryDraftTextsByNotePath.get('Garden.md')).toBe(`${gardenNoteTextTypedHere}Peppers\n`)
  })
})

describe('every way of closing asks first while a note can’t be saved', () => {
  it('Close Vault: a clashed note opens the question, naming it, instead of Close Vault’s own', async () => {
    const { folderVaultAdapter, fieldNotesOpenVault } = await openFieldNotesVault()
    await putGardenInSaveClash(folderVaultAdapter)
    usePapelizWorkspaceStore.getState().setVaultCloseConfirmationShown(true)
    await vi.waitFor(() => expect(usePapelizWorkspaceStore.getState().vaultCloseQuestion).not.toBeNull())
    expect(usePapelizWorkspaceStore.getState().isVaultCloseConfirmationShown).toBe(false)
    expect(usePapelizWorkspaceStore.getState().vaultCloseQuestion).toMatchObject({
      vaultCloseKind: 'close-vault',
      unsavedVaultNotesBeforeClose: [{ vaultNoteRelativePath: 'Garden.md', unsavedVaultNoteReason: 'changed-elsewhere', noteSaveErrorCode: null }],
      closeVaultAnyway: null,
      isUnsavedTypingKeptOnDevice: true,
    })
    expect(usePapelizWorkspaceStore.getState().openVault).toBe(fieldNotesOpenVault)
  })

  it('Close Vault with every note saved opens Close Vault’s own question, as before', async () => {
    await openFieldNotesVault()
    typeIntoNote('Seeds.md', `${seedsNoteText}Basil\n`)
    usePapelizWorkspaceStore.getState().setVaultCloseConfirmationShown(true)
    await vi.waitFor(() => expect(usePapelizWorkspaceStore.getState().isVaultCloseConfirmationShown).toBe(true))
    expect(usePapelizWorkspaceStore.getState().vaultCloseQuestion).toBeNull()
    expect(readLoadedNote('Seeds.md')?.noteSaveState).toBe('saved')
  })

  it('closing Papeliz for Windows’ window asks the same question and keeps the window open', async () => {
    const { folderVaultAdapter } = await openFieldNotesVault()
    await putGardenInSaveClash(folderVaultAdapter)
    const closeDesktopWindowAnyway = vi.fn()
    const isEveryNoteSaved = await usePapelizWorkspaceStore.getState().askBeforeVaultClose('close-desktop-window', {
      continueVaultClose: () => undefined,
      closeVaultAnyway: closeDesktopWindowAnyway,
    })
    expect(isEveryNoteSaved).toBe(false)
    expect(usePapelizWorkspaceStore.getState().vaultCloseQuestion).toMatchObject({ vaultCloseKind: 'close-desktop-window', closeVaultAnyway: null })
    expect(closeDesktopWindowAnyway).not.toHaveBeenCalled()
  })

  it('offers Close Anyway only when every note left is a failed save, and it writes the recovery copies first', async () => {
    const { folderVaultAdapter } = await openFieldNotesVault()
    await failSeedsSave(folderVaultAdapter)
    const continueVaultClose = vi.fn()
    const closeVaultAnyway = vi.fn(async () => {
      expect(recoveryDraftTestWrites.recoveryDraftTextsByNotePath.get('Seeds.md')).toBe(`${seedsNoteText}Basil\n`)
      await usePapelizWorkspaceStore.getState().closeVaultInWorkspace()
    })
    expect(await usePapelizWorkspaceStore.getState().askBeforeVaultClose('close-vault', { continueVaultClose, closeVaultAnyway })).toBe(false)
    expect(usePapelizWorkspaceStore.getState().vaultCloseQuestion).toMatchObject({
      unsavedVaultNotesBeforeClose: [{ vaultNoteRelativePath: 'Seeds.md', unsavedVaultNoteReason: 'save-failed', noteSaveErrorCode: 'File In Use' }],
    })
    expect(usePapelizWorkspaceStore.getState().vaultCloseQuestion?.closeVaultAnyway).toBeTypeOf('function')

    // A clash beside it: Settle has a way out that loses nothing, so Close Anyway goes.
    await putGardenInSaveClash(folderVaultAdapter)
    await usePapelizWorkspaceStore.getState().askBeforeVaultClose('close-vault', { continueVaultClose, closeVaultAnyway })
    expect(usePapelizWorkspaceStore.getState().vaultCloseQuestion?.unsavedVaultNotesBeforeClose.map((unsavedVaultNote) => unsavedVaultNote.vaultNoteRelativePath)).toEqual([
      'Garden.md',
      'Seeds.md',
    ])
    expect(usePapelizWorkspaceStore.getState().vaultCloseQuestion?.closeVaultAnyway).toBeNull()

    // Settled, only the failed save is left, and Close Anyway closes with its copy written first.
    await usePapelizWorkspaceStore.getState().resolveVaultNoteSaveConflict(readLoadedNote('Garden.md')!.loadedNoteSessionId, { 'conflict-1': 'both' })
    await usePapelizWorkspaceStore.getState().askBeforeVaultClose('close-vault', { continueVaultClose, closeVaultAnyway })
    usePapelizWorkspaceStore.getState().vaultCloseQuestion!.closeVaultAnyway!()
    await vi.waitFor(() => expect(usePapelizWorkspaceStore.getState().openVault).toBeNull())
    expect(closeVaultAnyway).toHaveBeenCalledTimes(1)
    expect(continueVaultClose).not.toHaveBeenCalled()
    expect(usePapelizWorkspaceStore.getState().vaultCloseQuestion).toBeNull()
  })

  it('never offers Close Anyway for an encryption change, even for a failed save', async () => {
    const { folderVaultAdapter } = await openFieldNotesVault()
    await failSeedsSave(folderVaultAdapter)
    const continueVaultClose = vi.fn()
    expect(await usePapelizWorkspaceStore.getState().askBeforeVaultClose('change-vault-encryption', { continueVaultClose })).toBe(false)
    expect(usePapelizWorkspaceStore.getState().vaultCloseQuestion).toMatchObject({ vaultCloseKind: 'change-vault-encryption', closeVaultAnyway: null })
    expect(continueVaultClose).not.toHaveBeenCalled()
  })

  it('goes on at once when every note saves', async () => {
    await openFieldNotesVault()
    typeIntoNote('Garden.md', `${gardenNoteText}Peppers\n`)
    const continueVaultClose = vi.fn()
    expect(await usePapelizWorkspaceStore.getState().askBeforeVaultClose('close-vault', { continueVaultClose })).toBe(true)
    expect(continueVaultClose).toHaveBeenCalledTimes(1)
    expect(readLoadedNote('Garden.md')?.noteSaveState).toBe('saved')
    expect(usePapelizWorkspaceStore.getState().vaultCloseQuestion).toBeNull()
  })
})

describe('Go to Note', () => {
  it('shows the clashed note and asks its clash again, so its window opens even after Not Now', async () => {
    const { folderVaultAdapter } = await openFieldNotesVault()
    await putGardenInSaveClash(folderVaultAdapter)
    await usePapelizWorkspaceStore.getState().openVaultNote('Seeds.md')
    const gardenSessionId = readLoadedNote('Garden.md')!.loadedNoteSessionId
    const clashRecordBefore = usePapelizWorkspaceStore.getState().vaultNoteSaveConflictsByLoadedNoteSessionId[gardenSessionId]
    await usePapelizWorkspaceStore.getState().askBeforeVaultClose('close-vault', { continueVaultClose: () => undefined })

    await usePapelizWorkspaceStore.getState().goToUnsavedVaultNote(gardenSessionId)
    expect(usePapelizWorkspaceStore.getState().activeVaultNoteRelativePath).toBe('Garden.md')
    expect(usePapelizWorkspaceStore.getState().vaultCloseQuestion).toBeNull()
    const clashRecordAfter = usePapelizWorkspaceStore.getState().vaultNoteSaveConflictsByLoadedNoteSessionId[gardenSessionId]
    expect(clashRecordAfter).toEqual(clashRecordBefore)
    expect(clashRecordAfter).not.toBe(clashRecordBefore)
  })
})

describe('the close after the ask', () => {
  it('saves again until no note has typing waiting, so the close that follows has nothing left to save over', async () => {
    const { folderVaultAdapter } = await openFieldNotesVault()
    typeIntoNote('Garden.md', `${gardenNoteText}Peppers\n`)
    // Typing lands while the ask's own save of Garden is writing.
    const writeVaultNoteTextAsBuilt = folderVaultAdapter.writeVaultNoteText.bind(folderVaultAdapter)
    let isTypingDuringSaveDone = false
    vi.spyOn(folderVaultAdapter, 'writeVaultNoteText').mockImplementation(async (vaultNoteRelativePath, vaultNoteText) => {
      if (vaultNoteRelativePath === 'Garden.md' && !isTypingDuringSaveDone) {
        isTypingDuringSaveDone = true
        typeIntoNote('Garden.md', `${gardenNoteText}Peppers\nChard\n`)
      }
      return writeVaultNoteTextAsBuilt(vaultNoteRelativePath, vaultNoteText)
    })
    const noteSaveStatesWhenClosing: string[] = []
    expect(
      await usePapelizWorkspaceStore.getState().askBeforeVaultClose('close-vault', {
        continueVaultClose: () => {
          for (const loadedVaultNote of Object.values(usePapelizWorkspaceStore.getState().loadedVaultNotesByRelativePath)) noteSaveStatesWhenClosing.push(loadedVaultNote.noteSaveState)
        },
      }),
    ).toBe(true)
    expect(noteSaveStatesWhenClosing).toEqual(['saved', 'saved'])
    expect(readLoadedNote('Garden.md')?.savedVaultNoteText).toBe(`${gardenNoteText}Peppers\nChard\n`)
  })
})

describe('closing Papeliz for Windows’ window', () => {
  it('asks again after a Close Anyway whose close failed, and lets the close through while Close Anyway’s close runs', async () => {
    const { folderVaultAdapter } = await openFieldNotesVault()
    await failSeedsSave(folderVaultAdapter)

    // Close Anyway's close of the window fails: the next close of the window asks again.
    const failingCloseDesktopWindow = vi.fn(async () => {
      throw new Error('The window didn’t close')
    })
    expect(await usePapelizWorkspaceStore.getState().askBeforeDesktopWindowCloses(failingCloseDesktopWindow)).toBe(false)
    usePapelizWorkspaceStore.getState().vaultCloseQuestion!.closeVaultAnyway!()
    await vi.waitFor(() => expect(failingCloseDesktopWindow).toHaveBeenCalledTimes(1))
    await new Promise((resolveLater) => setTimeout(resolveLater, 0))
    expect(await usePapelizWorkspaceStore.getState().askBeforeDesktopWindowCloses(failingCloseDesktopWindow)).toBe(false)
    expect(usePapelizWorkspaceStore.getState().vaultCloseQuestion).toMatchObject({ vaultCloseKind: 'close-desktop-window' })

    // While Close Anyway's close runs, the close request it makes is let through.
    const runningCloseDesktopWindow = vi.fn(() => new Promise<void>(() => undefined))
    expect(await usePapelizWorkspaceStore.getState().askBeforeDesktopWindowCloses(runningCloseDesktopWindow)).toBe(false)
    usePapelizWorkspaceStore.getState().vaultCloseQuestion!.closeVaultAnyway!()
    await vi.waitFor(() => expect(runningCloseDesktopWindow).toHaveBeenCalledTimes(1))
    expect(await usePapelizWorkspaceStore.getState().askBeforeDesktopWindowCloses(runningCloseDesktopWindow)).toBe(true)
  })
})

describe('a close that has something to let go', () => {
  it('lets it go when the question is put away or Go to Note is pressed, and not on Close Anyway', async () => {
    const { folderVaultAdapter } = await openFieldNotesVault()
    await failSeedsSave(folderVaultAdapter)
    const onVaultCloseQuestionLeft = vi.fn()
    await usePapelizWorkspaceStore.getState().askBeforeVaultClose('close-vault', { continueVaultClose: () => undefined, onVaultCloseQuestionLeft })
    usePapelizWorkspaceStore.getState().dismissVaultCloseQuestion()
    expect(onVaultCloseQuestionLeft).toHaveBeenCalledTimes(1)

    await usePapelizWorkspaceStore.getState().askBeforeVaultClose('close-vault', { continueVaultClose: () => undefined, onVaultCloseQuestionLeft })
    await usePapelizWorkspaceStore.getState().goToUnsavedVaultNote(readLoadedNote('Seeds.md')!.loadedNoteSessionId)
    expect(onVaultCloseQuestionLeft).toHaveBeenCalledTimes(2)

    const closeVaultAnyway = vi.fn()
    await usePapelizWorkspaceStore.getState().askBeforeVaultClose('close-vault', { continueVaultClose: () => undefined, closeVaultAnyway, onVaultCloseQuestionLeft })
    usePapelizWorkspaceStore.getState().vaultCloseQuestion!.closeVaultAnyway!()
    await vi.waitFor(() => expect(closeVaultAnyway).toHaveBeenCalledTimes(1))
    expect(onVaultCloseQuestionLeft).toHaveBeenCalledTimes(2)
  })
})

describe('typing the saves never catch up with', () => {
  it('opens the question, with no Close Anyway, and closes nothing when a note still has typing waiting after the last round of saves', async () => {
    await openFieldNotesVault()
    // Typing goes on through every save, as when someone types without stopping.
    const saveAllVaultNotesNowAsBuilt = usePapelizWorkspaceStore.getState().saveAllVaultNotesNow
    let saveRoundCount = 0
    usePapelizWorkspaceStore.setState({
      saveAllVaultNotesNow: async () => {
        await saveAllVaultNotesNowAsBuilt()
        saveRoundCount += 1
        typeIntoNote('Garden.md', `${gardenNoteText}Line ${saveRoundCount}\n`)
      },
    })
    try {
      const continueVaultClose = vi.fn()
      expect(await usePapelizWorkspaceStore.getState().askBeforeVaultClose('close-vault', { continueVaultClose })).toBe(false)
      expect(continueVaultClose).not.toHaveBeenCalled()
      expect(saveRoundCount).toBe(4)
      expect(usePapelizWorkspaceStore.getState().vaultCloseQuestion?.unsavedVaultNotesBeforeClose).toEqual([
        expect.objectContaining({ vaultNoteRelativePath: 'Garden.md', unsavedVaultNoteReason: 'still-saving', noteSaveErrorCode: null }),
      ])
      // Nothing failed: a moment later it's saved, so there's nothing to close over.
      expect(usePapelizWorkspaceStore.getState().vaultCloseQuestion?.closeVaultAnyway).toBeNull()
      expect(usePapelizWorkspaceStore.getState().openVault).not.toBeNull()
    } finally {
      usePapelizWorkspaceStore.setState({ saveAllVaultNotesNow: saveAllVaultNotesNowAsBuilt })
    }
  })
})
