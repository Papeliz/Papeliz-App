import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPapelizFakeVaultFolder, readPapelizFakeVaultFolder } from '../vault/papeliz-fake-file-system-access.test-support'
import { PapelizFolderOnDiskVaultAdapter } from '../vault/papeliz-folder-on-disk-vault-adapter'
import { describePapelizVaultError, PapelizVaultOperationError } from '../vault/papeliz-vault-adapter'
import {
  changePapelizVaultToEndToEnd,
  changePapelizVaultToStandard,
  findPapelizLockedEndToEndVault,
  isPapelizEndToEndVaultAdapter,
  unlockPapelizEndToEndVault,
} from '../vault/papeliz-vault-encryption'
import { buildPapelizVaultEncryptionChangeLockName } from '../vault/papeliz-vault-encryption-kind-change'
import { usePapelizVaultEncryptionDeviceStoreForTests, type PapelizRecentVaultEncryptionKindRecord } from '../vault/papeliz-vault-encryption-device-store'
import { usePapelizVaultArgon2idSettingsForTests } from '../vault/papeliz-vault-encryption-passphrase-key'
import { writePapelizMediaFileToVault } from '../note-editor/papeliz-note-attachment-files'
import { describePapelizVaultEncryptionFailureMessage } from './papeliz-vault-encryption-parts'
import { buildPapelizVaultOpenInWorkspaceLockName, usePapelizWorkspaceStore } from './papeliz-workspace-store'

// A change of the open vault's encryption runs in the workspace, so it finishes there whatever happens to the window
// that started it; while it holds the vault, every write to it is refused; and a change refused after the hold gives
// the vault back as it was.

// The recovery copies the workspace keeps, here in place of the browser's database.
const recoveryDraftTestStore = vi.hoisted(() => ({
  recoveryDraftsByKey: new Map<string, import('./papeliz-note-recovery-drafts').PapelizNoteRecoveryDraft>(),
}))

vi.mock('./papeliz-note-recovery-drafts', async (importOriginal) => {
  const recoveryDraftsAsBuilt = await importOriginal<typeof import('./papeliz-note-recovery-drafts')>()
  return {
    ...recoveryDraftsAsBuilt,
    readPapelizNoteRecoveryDraft: async (papelizVaultId: string, vaultNoteRelativePath: string) =>
      recoveryDraftTestStore.recoveryDraftsByKey.get(recoveryDraftsAsBuilt.buildPapelizNoteRecoveryDraftKey(papelizVaultId, vaultNoteRelativePath)) ?? null,
    writePapelizNoteRecoveryDraft: async (
      papelizVaultId: string,
      vaultNoteRelativePath: string,
      recoveryDraftVaultNoteText: string,
      recoveryDraftBaseVaultNoteText: string,
      recoveryDraftWrittenAt = '2026-11-26T09:00:00.000Z',
    ) => {
      const noteRecoveryDraftKey = recoveryDraftsAsBuilt.buildPapelizNoteRecoveryDraftKey(papelizVaultId, vaultNoteRelativePath)
      recoveryDraftTestStore.recoveryDraftsByKey.set(noteRecoveryDraftKey, {
        noteRecoveryDraftKey,
        papelizVaultId,
        vaultNoteRelativePath,
        recoveryDraftVaultNoteText,
        recoveryDraftBaseVaultNoteText,
        recoveryDraftWrittenAt,
      })
    },
    deletePapelizNoteRecoveryDraft: async (papelizVaultId: string, vaultNoteRelativePath: string) => {
      recoveryDraftTestStore.recoveryDraftsByKey.delete(recoveryDraftsAsBuilt.buildPapelizNoteRecoveryDraftKey(papelizVaultId, vaultNoteRelativePath))
    },
    listPapelizNoteRecoveryDraftsOfVault: async (papelizVaultId: string) =>
      [...recoveryDraftTestStore.recoveryDraftsByKey.values()].filter((noteRecoveryDraft) => noteRecoveryDraft.papelizVaultId === papelizVaultId),
  }
})

// Each vault's remembered tabs, here in place of the browser's database.
const rememberedNoteTabsTestStore = vi.hoisted(() => ({ rememberedNoteTabPathsByVaultId: new Map<string, string[]>() }))

vi.mock('../vault/papeliz-remembered-note-tabs', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../vault/papeliz-remembered-note-tabs')>()),
  readPapelizRememberedNoteTabs: async () => null,
  writePapelizRememberedNoteTabs: async (papelizVaultId: string, rememberedNoteTabRelativePaths: readonly string[]) => {
    rememberedNoteTabsTestStore.rememberedNoteTabPathsByVaultId.set(papelizVaultId, [...rememberedNoteTabRelativePaths])
  },
  deletePapelizRememberedNoteTabs: async (papelizVaultId: string) => {
    rememberedNoteTabsTestStore.rememberedNoteTabPathsByVaultId.delete(papelizVaultId)
  },
}))

const testVaultPassphrase = 'maple river cloud lantern'
const testVaultId = 'encryption-change-in-workspace-vault'
const fieldNoteTexts: Record<string, string> = { 'Garden.md': '# Garden\n\nKale\n', 'Seeds.md': '# Seeds\n\nTomato\n' }

beforeEach(() => {
  recoveryDraftTestStore.recoveryDraftsByKey.clear()
  rememberedNoteTabsTestStore.rememberedNoteTabPathsByVaultId.clear()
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

// Holds a share of the vault's open lock, as another tab with the vault open does, until the returned function is called.
async function openVaultInAnotherTab(papelizVaultId: string): Promise<() => void> {
  let closeVaultInOtherTab: () => void = () => undefined
  await new Promise<void>((resolveOpenInOtherTab) => {
    void navigator.locks.request(buildPapelizVaultOpenInWorkspaceLockName(papelizVaultId), { mode: 'shared' }, () => {
      resolveOpenInOtherTab()
      return new Promise<void>((resolveOtherTabClose) => {
        closeVaultInOtherTab = resolveOtherTabClose
      })
    })
  })
  return closeVaultInOtherTab
}

async function countVaultOpenLockHolders(papelizVaultId: string): Promise<number> {
  return ((await navigator.locks.query()).held ?? []).filter((heldLock) => heldLock.name === buildPapelizVaultOpenInWorkspaceLockName(papelizVaultId)).length
}

describe('the change running from the press', () => {
  it('is set in the press itself, before the other tabs are counted, so the Settings panel holds from the start', async () => {
    await openFieldNotesVault()
    const openVaultEncryptionKindChange = usePapelizWorkspaceStore
      .getState()
      .runOpenVaultEncryptionKindChange({ vaultEncryptionKindChangeDirection: 'to-end-to-end', vaultPassphrase: testVaultPassphrase })
    const isChangeRunningInThePress = usePapelizWorkspaceStore.getState().isOpenVaultEncryptionChanging
    // The change runs to its end before anything is checked, so nothing of it is left for the next test.
    expect(await openVaultEncryptionKindChange).toEqual({ openVaultEncryptionKindChangeOutcome: 'changed' })
    expect(isChangeRunningInThePress).toBe(true)
  })
})

describe('another tab or window with the vault open', () => {
  it('holds the vault’s open lock from the open to the close, one share for this tab', async () => {
    await openFieldNotesVault()
    await vi.waitFor(async () => expect(await countVaultOpenLockHolders(testVaultId)).toBe(1))
    await usePapelizWorkspaceStore.getState().closeVaultInWorkspace()
    await vi.waitFor(async () => expect(await countVaultOpenLockHolders(testVaultId)).toBe(0))
  })

  it('refuses a change while another tab has the vault open, with Open In Another Tab, and holds nothing', async () => {
    const { fakeVaultRootHandle } = await openFieldNotesVault()
    const vaultFilesBeforeChange = await readPapelizFakeVaultFolder(fakeVaultRootHandle)
    const closeVaultInOtherTab = await openVaultInAnotherTab(testVaultId)
    try {
      const openVaultEncryptionKindChangeResult = await usePapelizWorkspaceStore
        .getState()
        .runOpenVaultEncryptionKindChange({ vaultEncryptionKindChangeDirection: 'to-end-to-end', vaultPassphrase: testVaultPassphrase })
      expect(openVaultEncryptionKindChangeResult).toEqual({ openVaultEncryptionKindChangeOutcome: 'refused', vaultEncryptionFailureCode: 'Open In Another Tab' })
    } finally {
      closeVaultInOtherTab()
    }
    const workspaceStateAfterRefusal = usePapelizWorkspaceStore.getState()
    expect(workspaceStateAfterRefusal.isOpenVaultEncryptionChanging).toBe(false)
    expect(isPapelizEndToEndVaultAdapter(workspaceStateAfterRefusal.openVault!.papelizVaultAdapter)).toBe(false)
    expect(await readPapelizFakeVaultFolder(fakeVaultRootHandle)).toEqual(vaultFilesBeforeChange)
    expect(await readWriteOutcome(workspaceStateAfterRefusal.createVaultNoteFromAssistant('After.md', '# After\n'))).toBe('written')
  })

  it('refuses it too when another tab opens the vault while the notes are saved, and gives the vault back', async () => {
    const { fakeVaultRootHandle } = await openFieldNotesVault()
    const vaultFilesBeforeChange = await readPapelizFakeVaultFolder(fakeVaultRootHandle)
    const saveAllVaultNotesNowAsBuilt = usePapelizWorkspaceStore.getState().saveAllVaultNotesNow
    let closeVaultInOtherTab: (() => void) | null = null
    usePapelizWorkspaceStore.setState({
      saveAllVaultNotesNow: async () => {
        closeVaultInOtherTab ??= await openVaultInAnotherTab(testVaultId)
        await saveAllVaultNotesNowAsBuilt()
      },
    })
    try {
      const openVaultEncryptionKindChangeResult = await usePapelizWorkspaceStore
        .getState()
        .runOpenVaultEncryptionKindChange({ vaultEncryptionKindChangeDirection: 'to-end-to-end', vaultPassphrase: testVaultPassphrase })
      expect(openVaultEncryptionKindChangeResult).toEqual({ openVaultEncryptionKindChangeOutcome: 'refused', vaultEncryptionFailureCode: 'Open In Another Tab' })
    } finally {
      usePapelizWorkspaceStore.setState({ saveAllVaultNotesNow: saveAllVaultNotesNowAsBuilt })
      ;(closeVaultInOtherTab as (() => void) | null)?.()
    }
    const workspaceStateAfterRefusal = usePapelizWorkspaceStore.getState()
    expect(workspaceStateAfterRefusal.isOpenVaultEncryptionChanging).toBe(false)
    expect(await readPapelizFakeVaultFolder(fakeVaultRootHandle)).toEqual(vaultFilesBeforeChange)
    expect(await readWriteOutcome(workspaceStateAfterRefusal.createVaultNoteFromAssistant('After.md', '# After\n'))).toBe('written')
  })
})

describe('Change Passphrase, run in the workspace', () => {
  it('holds the Settings panel up while it runs, and lets it go when it’s done', async () => {
    await openFieldNotesVault()
    expect(
      await usePapelizWorkspaceStore.getState().runOpenVaultEncryptionKindChange({ vaultEncryptionKindChangeDirection: 'to-end-to-end', vaultPassphrase: testVaultPassphrase }),
    ).toEqual({ openVaultEncryptionKindChangeOutcome: 'changed' })
    const openVaultPassphraseChange = usePapelizWorkspaceStore
      .getState()
      .runOpenVaultPassphraseChange({ currentVaultPassphrase: testVaultPassphrase, newVaultPassphrase: 'quiet harbor paper kite' })
    expect(usePapelizWorkspaceStore.getState().isOpenVaultEncryptionChanging).toBe(true)
    expect(await openVaultPassphraseChange).toEqual({ vaultPassphraseChangeOutcome: 'changed' })
    expect(usePapelizWorkspaceStore.getState().isOpenVaultEncryptionChanging).toBe(false)
  })
})

describe('a picture’s file while the vault is held', () => {
  it('is refused with the change’s words, and neither the picture nor its folder is written', async () => {
    const { fakeVaultRootHandle } = await openFieldNotesVault()
    const vaultFilesBeforeHold = await readPapelizFakeVaultFolder(fakeVaultRootHandle)
    await usePapelizWorkspaceStore.getState().holdOpenVaultForEncryptionChange()
    expect(await readWriteOutcome(writePapelizMediaFileToVault('Attachments/fox.png', new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' })))).toBe(
      'Encryption Change Running',
    )
    expect(await readPapelizFakeVaultFolder(fakeVaultRootHandle)).toEqual(vaultFilesBeforeHold)
    await usePapelizWorkspaceStore.getState().finishOpenVaultEncryptionChange(null)
    expect(await readWriteOutcome(writePapelizMediaFileToVault('Attachments/fox.png', new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' })))).toBe('written')
  })
})

// A copy left from an earlier visit: typing in a note that was never saved, as after Close Anyway or a crash.
function leaveRecoveryDraftFromEarlierVisit(vaultNoteRelativePath: string, recoveryDraftVaultNoteText: string, recoveryDraftBaseVaultNoteText: string) {
  const noteRecoveryDraftKey = `${testVaultId}\n${vaultNoteRelativePath}`
  recoveryDraftTestStore.recoveryDraftsByKey.set(noteRecoveryDraftKey, {
    noteRecoveryDraftKey,
    papelizVaultId: testVaultId,
    vaultNoteRelativePath,
    recoveryDraftVaultNoteText,
    recoveryDraftBaseVaultNoteText,
    recoveryDraftWrittenAt: '2026-11-25T18:00:00.000Z',
  })
}

describe('recovery copies before a change to End-to-end', () => {
  it('takes a copy left from an earlier visit into its note before the change, so no plain copy is left and the typing is kept', async () => {
    await openFieldNotesVault()
    leaveRecoveryDraftFromEarlierVisit('Seeds.md', '# Seeds\n\nTomato, cherry\n', fieldNoteTexts['Seeds.md']!)
    expect(
      await usePapelizWorkspaceStore.getState().runOpenVaultEncryptionKindChange({ vaultEncryptionKindChangeDirection: 'to-end-to-end', vaultPassphrase: testVaultPassphrase }),
    ).toEqual({ openVaultEncryptionKindChangeOutcome: 'changed' })
    await vi.waitFor(() => expect([...recoveryDraftTestStore.recoveryDraftsByKey.keys()]).toEqual([]))
    expect(await usePapelizWorkspaceStore.getState().openVault!.papelizVaultAdapter.readVaultNoteText('Seeds.md')).toBe('# Seeds\n\nTomato, cherry\n')
  })

  it('merges a copy with what was saved since, and drops a copy its note already holds', async () => {
    const { folderVaultAdapter } = await openFieldNotesVault()
    // Garden was saved elsewhere since the copy's typing, on another line: both changes are kept.
    leaveRecoveryDraftFromEarlierVisit('Garden.md', '# Garden\n\nKale\nBeans, broad\n', fieldNoteTexts['Garden.md']!)
    await folderVaultAdapter.writeVaultNoteText('Garden.md', '# Garden\n\nKale, curly\n')
    await usePapelizWorkspaceStore.getState().closeAllVaultNoteTabs()
    // Seeds already holds its copy's typing.
    leaveRecoveryDraftFromEarlierVisit('Seeds.md', fieldNoteTexts['Seeds.md']!, '# Seeds\n')
    expect(
      await usePapelizWorkspaceStore.getState().runOpenVaultEncryptionKindChange({ vaultEncryptionKindChangeDirection: 'to-end-to-end', vaultPassphrase: testVaultPassphrase }),
    ).toEqual({ openVaultEncryptionKindChangeOutcome: 'changed' })
    await vi.waitFor(() => expect([...recoveryDraftTestStore.recoveryDraftsByKey.keys()]).toEqual([]))
    const changedVaultAdapter = usePapelizWorkspaceStore.getState().openVault!.papelizVaultAdapter
    expect(await changedVaultAdapter.readVaultNoteText('Garden.md')).toBe('# Garden\n\nKale, curly\nBeans, broad\n')
    expect(await changedVaultAdapter.readVaultNoteText('Seeds.md')).toBe(fieldNoteTexts['Seeds.md'])
  })

  it('starts nothing while a copy clashes with what was saved since: the question names its note, and the copy is kept', async () => {
    const { folderVaultAdapter } = await openFieldNotesVault()
    leaveRecoveryDraftFromEarlierVisit('Seeds.md', '# Seeds\n\nTomato, cherry\n', fieldNoteTexts['Seeds.md']!)
    await folderVaultAdapter.writeVaultNoteText('Seeds.md', '# Seeds\n\nTomato, plum\n')
    expect(
      await usePapelizWorkspaceStore.getState().runOpenVaultEncryptionKindChange({ vaultEncryptionKindChangeDirection: 'to-end-to-end', vaultPassphrase: testVaultPassphrase }),
    ).toEqual({ openVaultEncryptionKindChangeOutcome: 'not-started' })
    const workspaceStateAfterAsk = usePapelizWorkspaceStore.getState()
    expect(workspaceStateAfterAsk.vaultCloseQuestion?.unsavedVaultNotesBeforeClose.map((unsavedVaultNote) => unsavedVaultNote.vaultNoteRelativePath)).toEqual(['Seeds.md'])
    expect(isPapelizEndToEndVaultAdapter(workspaceStateAfterAsk.openVault!.papelizVaultAdapter)).toBe(false)
    expect([...recoveryDraftTestStore.recoveryDraftsByKey.values()].map((noteRecoveryDraft) => noteRecoveryDraft.vaultNoteRelativePath)).toEqual(['Seeds.md'])
  })

  it('removes the vault’s remembered tabs once it’s End-to-end, as they hold its notes’ names in plain', async () => {
    await openFieldNotesVault()
    await usePapelizWorkspaceStore.getState().openVaultNote('Seeds.md')
    await vi.waitFor(() => expect(rememberedNoteTabsTestStore.rememberedNoteTabPathsByVaultId.get(testVaultId)).toEqual(['Garden.md', 'Seeds.md']))
    expect(
      await usePapelizWorkspaceStore.getState().runOpenVaultEncryptionKindChange({ vaultEncryptionKindChangeDirection: 'to-end-to-end', vaultPassphrase: testVaultPassphrase }),
    ).toEqual({ openVaultEncryptionKindChangeOutcome: 'changed' })
    expect(rememberedNoteTabsTestStore.rememberedNoteTabPathsByVaultId.has(testVaultId)).toBe(false)
  })

  it('starts nothing while a copy can’t be taken in, so the copy isn’t left behind in plain: the change is refused with the read’s failure', async () => {
    const { folderVaultAdapter } = await openFieldNotesVault()
    leaveRecoveryDraftFromEarlierVisit('Seeds.md', '# Seeds\n\nTomato, cherry\n', fieldNoteTexts['Seeds.md']!)
    // The folder's permission lapsed for that note.
    const readVaultNoteTextAsBuilt = folderVaultAdapter.readVaultNoteText.bind(folderVaultAdapter)
    vi.spyOn(folderVaultAdapter, 'readVaultNoteText').mockImplementation(async (vaultNoteRelativePath) => {
      if (vaultNoteRelativePath === 'Seeds.md') throw new PapelizVaultOperationError('Permission Not Given')
      return readVaultNoteTextAsBuilt(vaultNoteRelativePath)
    })
    expect(
      await usePapelizWorkspaceStore.getState().runOpenVaultEncryptionKindChange({ vaultEncryptionKindChangeDirection: 'to-end-to-end', vaultPassphrase: testVaultPassphrase }),
    ).toEqual({ openVaultEncryptionKindChangeOutcome: 'refused', vaultEncryptionFailureCode: 'Permission Not Given' })
    const workspaceStateAfterRefusal = usePapelizWorkspaceStore.getState()
    expect(workspaceStateAfterRefusal.isOpenVaultEncryptionChanging).toBe(false)
    expect(isPapelizEndToEndVaultAdapter(workspaceStateAfterRefusal.openVault!.papelizVaultAdapter)).toBe(false)
    expect([...recoveryDraftTestStore.recoveryDraftsByKey.values()].map((noteRecoveryDraft) => noteRecoveryDraft.vaultNoteRelativePath)).toEqual(['Seeds.md'])
  })

  it('makes the note again from a copy whose note is gone, so its typing isn’t left behind in plain', async () => {
    await openFieldNotesVault()
    leaveRecoveryDraftFromEarlierVisit('Plans/Pond.md', '# Pond\n\nLilies\n', '# Pond\n')
    expect(
      await usePapelizWorkspaceStore.getState().runOpenVaultEncryptionKindChange({ vaultEncryptionKindChangeDirection: 'to-end-to-end', vaultPassphrase: testVaultPassphrase }),
    ).toEqual({ openVaultEncryptionKindChangeOutcome: 'changed' })
    await vi.waitFor(() => expect([...recoveryDraftTestStore.recoveryDraftsByKey.keys()]).toEqual([]))
    expect(await usePapelizWorkspaceStore.getState().openVault!.papelizVaultAdapter.readVaultNoteText('Plans/Pond.md')).toBe('# Pond\n\nLilies\n')
  })

  it('carries a closed note’s recovery copy across a rename and folder move so an encryption change never resurrects the old path', async () => {
    await openFieldNotesVault()
    await usePapelizWorkspaceStore.getState().createVaultNoteFromAssistant('Plans/Pond.md', '# Pond\n\nReeds\n')
    leaveRecoveryDraftFromEarlierVisit('Seeds.md', '# Seeds\n\nTomato, heirloom\n', fieldNoteTexts['Seeds.md']!)
    leaveRecoveryDraftFromEarlierVisit('Plans/Pond.md', '# Pond\n\nReeds and lilies\n', '# Pond\n\nReeds\n')

    expect(await usePapelizWorkspaceStore.getState().renameVaultEntry('Seeds.md', 'Heirloom Seeds')).toEqual({
      vaultEntryRenameOutcome: 'renamed',
      renamedVaultEntryRelativePath: 'Heirloom Seeds.md',
    })
    expect(await usePapelizWorkspaceStore.getState().renameVaultEntry('Plans', 'Projects')).toEqual({
      vaultEntryRenameOutcome: 'renamed',
      renamedVaultEntryRelativePath: 'Projects',
    })
    expect([...recoveryDraftTestStore.recoveryDraftsByKey.values()].map((draft) => draft.vaultNoteRelativePath).sort()).toEqual([
      'Heirloom Seeds.md',
      'Projects/Pond.md',
    ])

    expect(
      await usePapelizWorkspaceStore.getState().runOpenVaultEncryptionKindChange({ vaultEncryptionKindChangeDirection: 'to-end-to-end', vaultPassphrase: testVaultPassphrase }),
    ).toEqual({ openVaultEncryptionKindChangeOutcome: 'changed' })
    expect([...recoveryDraftTestStore.recoveryDraftsByKey.keys()]).toEqual([])
    const changedVaultAdapter = usePapelizWorkspaceStore.getState().openVault!.papelizVaultAdapter
    expect(await changedVaultAdapter.readVaultNoteText('Heirloom Seeds.md')).toBe('# Seeds\n\nTomato, heirloom\n')
    expect(await changedVaultAdapter.readVaultNoteText('Projects/Pond.md')).toBe('# Pond\n\nReeds and lilies\n')
    expect(await readWriteOutcome(changedVaultAdapter.readVaultNoteText('Seeds.md'))).not.toBe('written')
    expect(await readWriteOutcome(changedVaultAdapter.readVaultNoteText('Plans/Pond.md'))).not.toBe('written')
  })

  it('removes recovery copies when a closed note or folder is moved to the trash so an encryption change never resurrects them', async () => {
    await openFieldNotesVault()
    await usePapelizWorkspaceStore.getState().createVaultNoteFromAssistant('Plans/Pond.md', '# Pond\n\nReeds\n')
    await usePapelizWorkspaceStore.getState().createVaultNoteFromAssistant('Archive/Old.md', '# Old\n')
    leaveRecoveryDraftFromEarlierVisit('Seeds.md', '# Seeds\n\nTomato, discarded\n', fieldNoteTexts['Seeds.md']!)
    leaveRecoveryDraftFromEarlierVisit('Plans/Pond.md', '# Pond\n\nLilies\n', '# Pond\n\nReeds\n')
    leaveRecoveryDraftFromEarlierVisit('Archive/Old.md', '# Old\n\nDraft\n', '# Old\n')

    await usePapelizWorkspaceStore.getState().moveVaultEntryToTrash('Seeds.md')
    await usePapelizWorkspaceStore.getState().moveVaultEntryToTrash('Plans')
    await usePapelizWorkspaceStore.getState().moveVaultEntriesToTrashFromAssistant(['Archive'], testVaultId)
    expect([...recoveryDraftTestStore.recoveryDraftsByKey.keys()]).toEqual([])

    expect(
      await usePapelizWorkspaceStore.getState().runOpenVaultEncryptionKindChange({ vaultEncryptionKindChangeDirection: 'to-end-to-end', vaultPassphrase: testVaultPassphrase }),
    ).toEqual({ openVaultEncryptionKindChangeOutcome: 'changed' })
    const changedVaultAdapter = usePapelizWorkspaceStore.getState().openVault!.papelizVaultAdapter
    expect(await readWriteOutcome(changedVaultAdapter.readVaultNoteText('Seeds.md'))).not.toBe('written')
    expect(await readWriteOutcome(changedVaultAdapter.readVaultNoteText('Plans/Pond.md'))).not.toBe('written')
    expect(await readWriteOutcome(changedVaultAdapter.readVaultNoteText('Archive/Old.md'))).not.toBe('written')
  })

  it('names the note when opening it to take in its recovery copy fails to load, and keeps the vault unheld', async () => {
    const { folderVaultAdapter } = await openFieldNotesVault()
    leaveRecoveryDraftFromEarlierVisit('Seeds.md', '# Seeds\n\nTomato, cherry\n', fieldNoteTexts['Seeds.md']!)
    const readVaultNoteTextAsBuilt = folderVaultAdapter.readVaultNoteText.bind(folderVaultAdapter)
    let seedsReadCount = 0
    vi.spyOn(folderVaultAdapter, 'readVaultNoteText').mockImplementation(async (vaultNoteRelativePath) => {
      if (vaultNoteRelativePath === 'Seeds.md') {
        seedsReadCount += 1
        // Pre-read succeeds, then openVaultNote's read fails with an unexpected error.
        if (seedsReadCount === 2) throw new Error('Transient read failure')
      }
      return readVaultNoteTextAsBuilt(vaultNoteRelativePath)
    })
    const consoleWarnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    try {
      const refusalResult = await usePapelizWorkspaceStore
        .getState()
        .runOpenVaultEncryptionKindChange({ vaultEncryptionKindChangeDirection: 'to-end-to-end', vaultPassphrase: testVaultPassphrase })
      expect(refusalResult.openVaultEncryptionKindChangeOutcome).toBe('refused')
      if (refusalResult.openVaultEncryptionKindChangeOutcome !== 'refused') throw new Error('expected refusal')
      expect(refusalResult.vaultEncryptionFailureCode).toContain('“Seeds”')
      expect(refusalResult.vaultEncryptionFailureCode).not.toBe('Unknown Error')
      const displayedFailureMessage = describePapelizVaultEncryptionFailureMessage('Couldn’t change “Field Notes” to End-to-end', refusalResult.vaultEncryptionFailureCode)
      expect(displayedFailureMessage).toContain('“Seeds”')
    } finally {
      consoleWarnSpy.mockRestore()
    }
    const workspaceStateAfterRefusal = usePapelizWorkspaceStore.getState()
    expect(workspaceStateAfterRefusal.isOpenVaultEncryptionChanging).toBe(false)
    expect(isPapelizEndToEndVaultAdapter(workspaceStateAfterRefusal.openVault!.papelizVaultAdapter)).toBe(false)
    expect([...recoveryDraftTestStore.recoveryDraftsByKey.values()].map((noteRecoveryDraft) => noteRecoveryDraft.vaultNoteRelativePath)).toEqual(['Seeds.md'])
  })
})

describe('an open whose read of the vault ended before another tab’s change', () => {
  // The vault as an open read it: Standard, on its own adapter, not yet in the workspace.
  async function readFieldNotesVaultAsAnOpenDoes() {
    const fakeVaultRootHandle = await createPapelizFakeVaultFolder('Field Notes', fieldNoteTexts)
    const openFolderVaultAdapter = () => new PapelizFolderOnDiskVaultAdapter(fakeVaultRootHandle.asFileSystemDirectoryHandle())
    const readOpenVault = { papelizVaultId: testVaultId, papelizVaultDisplayName: 'Field Notes', papelizVaultAdapter: openFolderVaultAdapter() }
    return { fakeVaultRootHandle, openFolderVaultAdapter, readOpenVault }
  }
  const openInWorkspace = (papelizOpenVault: Parameters<ReturnType<typeof usePapelizWorkspaceStore.getState>['openVaultInWorkspace']>[0]) =>
    usePapelizWorkspaceStore.getState().openVaultInWorkspace(papelizOpenVault, { firstVaultNoteRelativePathToOpen: null, firstNoteViewMode: 'md-code', expandAllTopLevelFolders: false })

  it('opens nothing when that change made the vault End-to-end, so nothing is written to it as plain', async () => {
    const { openFolderVaultAdapter, readOpenVault } = await readFieldNotesVaultAsAnOpenDoes()
    // Another tab's whole change runs after this open read the vault, before its workspace held its share.
    const otherTabKindChange = await changePapelizVaultToEndToEnd({ standardVaultAdapter: openFolderVaultAdapter(), papelizVaultId: testVaultId, vaultPassphrase: testVaultPassphrase })
    expect(otherTabKindChange.vaultEncryptionKindChangeOutcome).toBe('changed')
    await openInWorkspace(readOpenVault)
    expect(usePapelizWorkspaceStore.getState().openVault).toBeNull()
  })

  it('waits while that change runs, then opens the vault as the change left it', async () => {
    const { readOpenVault } = await readFieldNotesVaultAsAnOpenDoes()
    let endOtherTabChange: () => void = () => undefined
    await new Promise<void>((resolveLockHeld) => {
      void navigator.locks.request(buildPapelizVaultEncryptionChangeLockName(testVaultId), () => {
        resolveLockHeld()
        return new Promise<void>((resolveOtherTabChange) => {
          endOtherTabChange = resolveOtherTabChange
        })
      })
    })
    const workspaceOpen = openInWorkspace(readOpenVault)
    try {
      const workspaceOpenSoon = await Promise.race([workspaceOpen.then(() => 'opened'), new Promise((resolveLater) => setTimeout(() => resolveLater('still waiting'), 100))])
      expect(workspaceOpenSoon).toBe('still waiting')
      expect(usePapelizWorkspaceStore.getState().openVault).toBeNull()
    } finally {
      endOtherTabChange()
    }
    await workspaceOpen
    expect(usePapelizWorkspaceStore.getState().openVault?.papelizVaultId).toBe(testVaultId)
  })

  it('opens on the plain storage when that change made an End-to-end vault Standard', async () => {
    const { openFolderVaultAdapter } = await readFieldNotesVaultAsAnOpenDoes()
    const toEndToEnd = await changePapelizVaultToEndToEnd({ standardVaultAdapter: openFolderVaultAdapter(), papelizVaultId: testVaultId, vaultPassphrase: testVaultPassphrase })
    if (toEndToEnd.vaultEncryptionKindChangeOutcome !== 'changed') throw new Error(JSON.stringify(toEndToEnd))
    // This tab unlocked it; another tab then changes it to Standard.
    const thisTabEndToEndVaultAdapter = toEndToEnd.changedVaultAdapter
    const otherTabLockedVault = await findPapelizLockedEndToEndVault({
      openVaultOutcome: 'opened',
      papelizOpenVault: { papelizVaultId: testVaultId, papelizVaultDisplayName: 'Field Notes', papelizVaultAdapter: openFolderVaultAdapter() },
    })
    if (otherTabLockedVault.openVaultOutcome !== 'needs-unlock') throw new Error('The vault isn’t locked.')
    const otherTabUnlock = await unlockPapelizEndToEndVault(otherTabLockedVault.papelizLockedEndToEndVault, { vaultPassphrase: testVaultPassphrase, isVaultKeyRememberedOnThisDevice: false })
    if (otherTabUnlock.endToEndVaultUnlockOutcome !== 'unlocked') throw new Error(JSON.stringify(otherTabUnlock))
    expect(
      (await changePapelizVaultToStandard({ endToEndVaultAdapter: otherTabUnlock.papelizOpenVault.papelizVaultAdapter, papelizVaultId: testVaultId, vaultPassphrase: testVaultPassphrase }))
        .vaultEncryptionKindChangeOutcome,
    ).toBe('changed')
    await openInWorkspace({ papelizVaultId: testVaultId, papelizVaultDisplayName: 'Field Notes', papelizVaultAdapter: thisTabEndToEndVaultAdapter })
    const openedVaultAdapter = usePapelizWorkspaceStore.getState().openVault!.papelizVaultAdapter
    expect(isPapelizEndToEndVaultAdapter(openedVaultAdapter)).toBe(false)
    expect(await openedVaultAdapter.readVaultNoteText('Garden.md')).toBe(fieldNoteTexts['Garden.md'])
  })
})
