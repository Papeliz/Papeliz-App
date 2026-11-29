import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PapelizDesktopFolderPickAnswer, PapelizDesktopPlatform, PapelizDesktopVaultFolderState } from '../desktop/papeliz-desktop-platform-contract'
import { usePapelizDesktopPlatformStore } from '../desktop/papeliz-desktop-platform-store'
import { createPapelizDesktopFolderVaultAdapter } from '../vault/papeliz-desktop-folder-vault-adapter'
import { PapelizFakeDesktopFileSystem } from '../vault/papeliz-fake-desktop-file-system.test-support'
import { createPapelizFakeVaultFolder, readPapelizFakeVaultFolder, type PapelizFakeDirectoryHandle } from '../vault/papeliz-fake-file-system-access.test-support'
import { PapelizFolderOnDiskVaultAdapter } from '../vault/papeliz-folder-on-disk-vault-adapter'
import { PapelizInMemoryVaultAdapter } from '../vault/papeliz-in-memory-vault-adapter'
import {
  papelizDownloadSyncedVaultDesktopFolderPickerTitle,
  papelizRefusedAppFolderSentence,
  papelizRefusedAppFolderTitle,
  type PapelizOpenVault,
} from '../vault/papeliz-open-vault'
import type { PapelizRecentDesktopFolderVault, PapelizRecentVault } from '../vault/papeliz-recent-vaults'
import { selectNewestWorkspaceNotice, usePapelizWorkspaceStore } from '../workspace/papeliz-workspace-store'
import { usePapelizSyncEngineStore } from './papeliz-sync-engine-store'
import { createPapelizSyncFakeEngine, papelizSyncFakeEngineVaultPassphrase, type PapelizSyncFakeEngine } from './papeliz-sync-fake-engine'
import { listPapelizSyncFetchedCopies, listPapelizSyncVaultIdsCopiedHere, rememberPapelizSyncFetchedCopy } from './papeliz-sync-fetched-copies'
import { createPapelizSyncLocalVaultFiles } from './papeliz-sync-local-vault-files'
import {
  forgetPapelizSyncLinksOfDeletedVault,
  isPapelizVaultEmptyForSyncDownload,
  pickEmptyPapelizVaultFolderForSyncDownload,
  resetPapelizSyncStartScreenDownloadsForTests,
  resumePapelizSyncStartScreenDownloads,
  retryPapelizSyncStartScreenDownload,
  startPapelizSyncStartScreenDownload,
  usePapelizSyncStartScreenDownloadStore,
} from './papeliz-sync-start-screen-download-store'

// Which folders are remembered for Recent Vaults, by name or path: the real remembering, watched.
const rememberedTestVaultFolderNames = vi.hoisted((): string[] => [])
const rememberedTestDesktopVaultFolderPaths = vi.hoisted((): string[] => [])
vi.mock('../vault/papeliz-remembered-vault-folders', async (importOriginal) => {
  const rememberedVaultFoldersModule = await importOriginal<typeof import('../vault/papeliz-remembered-vault-folders')>()
  return {
    ...rememberedVaultFoldersModule,
    rememberVaultFolder: (papelizVaultFolderHandle: FileSystemDirectoryHandle) => {
      rememberedTestVaultFolderNames.push(papelizVaultFolderHandle.name)
      return rememberedVaultFoldersModule.rememberVaultFolder(papelizVaultFolderHandle)
    },
    rememberDesktopVaultFolderPath: (desktopVaultFolderPath: string) => {
      rememberedTestDesktopVaultFolderPaths.push(desktopVaultFolderPath)
      return rememberedVaultFoldersModule.rememberDesktopVaultFolderPath(desktopVaultFolderPath)
    },
  }
})

// The Synced Vaults page's downloads from the start screen, against the fake engine's new-device scenarios.

// "Research notes" is End-to-end: its passphrase opens it on this device before it downloads.
const researchNotesSyncVaultId = 'pzvault_dddddddddddddddddddddddddd'

async function unlockTestResearchNotes(papelizSyncFakeEngine: PapelizSyncFakeEngine): Promise<void> {
  const unlockOutcome = await papelizSyncFakeEngine.unlockSyncedVaultWithPassphrase(researchNotesSyncVaultId, papelizSyncFakeEngineVaultPassphrase)
  if (unlockOutcome.syncActionOutcome !== 'done') throw new Error('The fake didn’t unlock Research notes')
}

// A new, empty folder on this device for a download to fill (in the fake file system), which the
// fake engine writes the synced vault's notes into.
async function createEmptyTestVault(papelizVaultId: string) {
  const fakeVaultRootHandle = await createPapelizFakeVaultFolder('Research notes', {})
  const papelizOpenVault: PapelizOpenVault = {
    papelizVaultId,
    papelizVaultDisplayName: 'Research notes',
    papelizVaultAdapter: new PapelizFolderOnDiskVaultAdapter(fakeVaultRootHandle.asFileSystemDirectoryHandle()),
  }
  return { fakeVaultRootHandle, papelizOpenVault }
}

function readStartScreenDownload(papelizVaultId: string) {
  return usePapelizSyncStartScreenDownloadStore.getState().syncStartScreenDownloadsByVaultId[papelizVaultId]
}

beforeEach(() => {
  resetPapelizSyncStartScreenDownloadsForTests()
  usePapelizWorkspaceStore.setState({ workspaceNotices: [] })
})

afterEach(() => {
  vi.useRealTimers()
})

describe('a download from the start screen', () => {
  it('fills the new vault, keeps it syncing and offers Open', async () => {
    const papelizSyncFakeEngine = createPapelizSyncFakeEngine({ fakeEngineScenario: 'download-stops' })
    await unlockTestResearchNotes(papelizSyncFakeEngine)
    const { fakeVaultRootHandle, papelizOpenVault } = await createEmptyTestVault('downloaded-vault')
    await startPapelizSyncStartScreenDownload({
      papelizSyncEngine: papelizSyncFakeEngine,
      papelizOpenVault,
      papelizSyncVaultId: researchNotesSyncVaultId,
      isSyncDownloadCopyOnly: false,
    })
    expect(papelizSyncFakeEngine.fakeEngineCallNames).toContain('downloadSyncedVaultInto')
    await vi.waitFor(() => expect(readStartScreenDownload('downloaded-vault')).toBeUndefined())
    const downloadedVaultFolderContents = await readPapelizFakeVaultFolder(fakeVaultRootHandle)
    expect(downloadedVaultFolderContents['Reading list.md']).toContain('# Reading list')
    expect(downloadedVaultFolderContents['Sources/Interviews.md']).toContain('# Interviews')
    expect(papelizSyncFakeEngine.fakeEngineCallNames).not.toContain('turnSyncOffForVault')
    const workspaceNotice = selectNewestWorkspaceNotice(usePapelizWorkspaceStore.getState())
    expect(workspaceNotice?.workspaceNoticeMessage).toBe('Downloaded “Research notes” to this device.')
    expect(workspaceNotice?.workspaceNoticeAction?.workspaceNoticeActionLabel).toBe('Open')
    // The account now lists it as on this device, so the Synced Vaults page won't offer it again.
    const accountVaultsOutcome = await papelizSyncFakeEngine.listSyncedVaultsOnAccount()
    expect(accountVaultsOutcome.syncActionOutcome === 'done' && accountVaultsOutcome.syncActionDoneValue.find((accountVault) => accountVault.papelizSyncVaultId === researchNotesSyncVaultId)?.papelizVaultIdOnThisDevice).toBe(
      'downloaded-vault',
    )
  })

  it('turns Sync off once a copy is all here', async () => {
    const papelizSyncFakeEngine = createPapelizSyncFakeEngine({ fakeEngineScenario: 'download-stops' })
    await unlockTestResearchNotes(papelizSyncFakeEngine)
    await startPapelizSyncStartScreenDownload({
      papelizSyncEngine: papelizSyncFakeEngine,
      papelizOpenVault: (await createEmptyTestVault('copied-vault')).papelizOpenVault,
      papelizSyncVaultId: researchNotesSyncVaultId,
      isSyncDownloadCopyOnly: true,
    })
    await vi.waitFor(() => expect(selectNewestWorkspaceNotice(usePapelizWorkspaceStore.getState())).not.toBeNull())
    expect(papelizSyncFakeEngine.fakeEngineCallNames).toContain('turnSyncOffForVault')
    expect(selectNewestWorkspaceNotice(usePapelizWorkspaceStore.getState())?.workspaceNoticeMessage).toBe('Downloaded “Research notes” to this device, as a copy that won’t sync.')
  })

  it('stops where the connection dropped, and picks up from there on Try again', async () => {
    vi.useFakeTimers()
    const papelizSyncFakeEngine = createPapelizSyncFakeEngine({ fakeEngineScenario: 'download-stops', fakeCallDelayMilliseconds: 10 })
    const unlock = unlockTestResearchNotes(papelizSyncFakeEngine)
    await vi.advanceTimersByTimeAsync(10)
    await unlock
    const { fakeVaultRootHandle, papelizOpenVault } = await createEmptyTestVault('stopped-vault')
    const startedDownload = startPapelizSyncStartScreenDownload({
      papelizSyncEngine: papelizSyncFakeEngine,
      papelizOpenVault,
      papelizSyncVaultId: researchNotesSyncVaultId,
      isSyncDownloadCopyOnly: false,
    })
    await vi.advanceTimersByTimeAsync(10)
    await startedDownload
    expect(readStartScreenDownload('stopped-vault')?.syncStartScreenDownloadStage).toBe('downloading')
    await vi.advanceTimersByTimeAsync(400 * 5)
    const stoppedDownload = readStartScreenDownload('stopped-vault')
    expect(stoppedDownload?.syncStartScreenDownloadStage).toBe('stopped')
    expect(stoppedDownload?.syncStartScreenDownloadStopWords).toBe('Can’t reach Sync.')
    expect(stoppedDownload?.syncTransferredFileCount).toBe(745)
    expect(stoppedDownload?.syncTransferFileCount).toBe(1482)
    expect(stoppedDownload?.syncTransferByteCount).toBe(310e6)
    expect(stoppedDownload?.syncTransferredByteCount).toBe(Math.round((310e6 * 745) / 1482))
    expect(await readPapelizFakeVaultFolder(fakeVaultRootHandle)).toEqual({})

    await retryPapelizSyncStartScreenDownload('stopped-vault')
    expect(readStartScreenDownload('stopped-vault')?.syncStartScreenDownloadStage).toBe('downloading')
    await vi.advanceTimersByTimeAsync(400 * 6)
    expect(readStartScreenDownload('stopped-vault')).toBeUndefined()
    expect(Object.keys(await readPapelizFakeVaultFolder(fakeVaultRootHandle))).toContain('Sources/Interviews.md')
    expect(selectNewestWorkspaceNotice(usePapelizWorkspaceStore.getState())?.workspaceNoticeMessage).toBe('Downloaded “Research notes” to this device.')
  })

  it('says where to unlock a download that stops locked', async () => {
    vi.useFakeTimers()
    const papelizSyncFakeEngine = createPapelizSyncFakeEngine({ fakeEngineScenario: 'download-stops', fakeCallDelayMilliseconds: 10 })
    const unlock = unlockTestResearchNotes(papelizSyncFakeEngine)
    await vi.advanceTimersByTimeAsync(10)
    await unlock
    const startedDownload = startPapelizSyncStartScreenDownload({
      papelizSyncEngine: papelizSyncFakeEngine,
      papelizOpenVault: (await createEmptyTestVault('locked-vault')).papelizOpenVault,
      papelizSyncVaultId: researchNotesSyncVaultId,
      isSyncDownloadCopyOnly: false,
    })
    await vi.advanceTimersByTimeAsync(10)
    await startedDownload
    papelizSyncFakeEngine.setFakeSyncVaultStatus('locked-vault', { syncStatusKind: 'locked' }, { syncVaultTransferKind: 'first-download', syncTransferredFileCount: 12, syncTransferFileCount: 1482 })
    expect(readStartScreenDownload('locked-vault')).toMatchObject({ syncStartScreenDownloadStage: 'stopped', syncStartScreenDownloadStopWords: 'Locked. Unlock it in Settings › Sync.' })
  })

  it('stops with the reason when the engine refuses it', async () => {
    const papelizSyncFakeEngine = createPapelizSyncFakeEngine({ fakeEngineScenario: 'new-device' })
    await startPapelizSyncStartScreenDownload({
      papelizSyncEngine: papelizSyncFakeEngine,
      papelizOpenVault: (await createEmptyTestVault('refused-vault')).papelizOpenVault,
      papelizSyncVaultId: researchNotesSyncVaultId,
      isSyncDownloadCopyOnly: false,
    })
    expect(readStartScreenDownload('refused-vault')?.syncStartScreenDownloadStage).toBe('stopped')
    expect(readStartScreenDownload('refused-vault')?.syncStartScreenDownloadStopWords).not.toBeNull()
  })

  it('requires explicit confirmation before linking and downloading an unlinked Standard vault', async () => {
    const papelizSyncFakeEngine = createPapelizSyncFakeEngine({ fakeEngineScenario: 'new-device' })
    papelizSyncFakeEngine.startSyncSignIn({ papelizSyncStoragePlaceForNewAccount: null })
    papelizSyncFakeEngine.finishFakeSyncSignIn()
    const accountVaultsOutcome = await papelizSyncFakeEngine.listSyncedVaultsOnAccount()
    if (accountVaultsOutcome.syncActionOutcome !== 'done') throw new Error('The fake didn’t list account vaults')
    const standardAccountVault = accountVaultsOutcome.syncActionDoneValue.find((accountVault) => accountVault.syncVaultEncryptionKind === 'standard')
    if (standardAccountVault === undefined) throw new Error('The fake has no Standard vault')

    const { papelizOpenVault } = await createEmptyTestVault('standard-vault')
    await startPapelizSyncStartScreenDownload({
      papelizSyncEngine: papelizSyncFakeEngine,
      papelizOpenVault,
      papelizSyncVaultId: standardAccountVault.papelizSyncVaultId,
      isSyncDownloadCopyOnly: false,
      syncVaultEncryptionKind: 'standard',
      isStandardVaultFirstLinkConfirmed: false,
    })
    expect(papelizSyncFakeEngine.fakeEngineCallNames).not.toContain('downloadSyncedVaultInto')
    expect(readStartScreenDownload('standard-vault')).toBeUndefined()
    expect(papelizSyncFakeEngine.getSyncEngineSnapshot().syncLinkedLocalVaults).toEqual([])

    await startPapelizSyncStartScreenDownload({
      papelizSyncEngine: papelizSyncFakeEngine,
      papelizOpenVault,
      papelizSyncVaultId: standardAccountVault.papelizSyncVaultId,
      isSyncDownloadCopyOnly: false,
      syncVaultEncryptionKind: 'standard',
      isStandardVaultFirstLinkConfirmed: true,
    })
    expect(papelizSyncFakeEngine.fakeEngineCallNames).toContain('downloadSyncedVaultInto')
    await vi.waitFor(() => expect(readStartScreenDownload('standard-vault')).toBeUndefined())
    expect(
      papelizSyncFakeEngine
        .getSyncEngineSnapshot()
        .syncLinkedLocalVaults.some((syncLinkedLocalVault) => syncLinkedLocalVault.papelizSyncVaultId === standardAccountVault.papelizSyncVaultId),
    ).toBe(true)
  })
})

describe('the new-device scenario', () => {
  it('signs in to three vaults with readable names, the End-to-end one locked until its passphrase', async () => {
    const papelizSyncFakeEngine = createPapelizSyncFakeEngine({ fakeEngineScenario: 'new-device' })
    expect(papelizSyncFakeEngine.getSyncEngineSnapshot().syncSignIn.syncSignInKind).toBe('signed-out')
    papelizSyncFakeEngine.startSyncSignIn({ papelizSyncStoragePlaceForNewAccount: null })
    papelizSyncFakeEngine.finishFakeSyncSignIn()
    expect(papelizSyncFakeEngine.getSyncEngineSnapshot().syncAccount?.syncSubscriptionState).toBe('active')
    const readAccountVaultLocks = async () => {
      const accountVaultsOutcome = await papelizSyncFakeEngine.listSyncedVaultsOnAccount()
      return accountVaultsOutcome.syncActionOutcome === 'done' && accountVaultsOutcome.syncActionDoneValue.map((accountVault) => [accountVault.syncVaultName, accountVault.syncVaultLockState])
    }
    expect(await readAccountVaultLocks()).toEqual([
      ['Research notes', 'locked'],
      ['Work', 'unlocked'],
      ['Recipes', 'unlocked'],
    ])
    await unlockTestResearchNotes(papelizSyncFakeEngine)
    expect(await readAccountVaultLocks()).toEqual([
      ['Research notes', 'unlocked'],
      ['Work', 'unlocked'],
      ['Recipes', 'unlocked'],
    ])
  })
})

describe('an empty vault for a download', () => {
  it('has no notes or files', async () => {
    expect(await isPapelizVaultEmptyForSyncDownload(new PapelizInMemoryVaultAdapter([]))).toBe(true)
    expect(await isPapelizVaultEmptyForSyncDownload(new PapelizInMemoryVaultAdapter([{ vaultNoteRelativePath: 'Inbox.md', vaultNoteText: 'Hello' }]))).toBe(false)
  })
})

// A browser's storage in memory: the page's local storage, or the fake engine's kept device state.
function createTestBrowserStorage(): Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> {
  const storedTextsByKey = new Map<string, string>()
  return {
    getItem: (storageKey) => storedTextsByKey.get(storageKey) ?? null,
    setItem: (storageKey, storedText) => void storedTextsByKey.set(storageKey, storedText),
    removeItem: (storageKey) => void storedTextsByKey.delete(storageKey),
  }
}

function createTestRecentFolderVault(papelizVaultId: string, fakeVaultRootHandle: PapelizFakeDirectoryHandle): PapelizRecentVault {
  return {
    papelizRecentVaultKind: 'folder-on-disk',
    papelizVaultId,
    papelizVaultDisplayName: fakeVaultRootHandle.name,
    papelizVaultFolderHandle: fakeVaultRootHandle.asFileSystemDirectoryHandle(),
    papelizVaultLastOpenedAt: 0,
  }
}

describe('a download that closing the tab left unfinished', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', createTestBrowserStorage())
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  // Signs a new device in and unlocks Research notes, starts its download into an empty folder, lets
  // a few files come, then closes the tab: the timers stop, and the next page load starts a new fake
  // engine from what the device kept (its key included).
  async function closeTabPartwayThroughTestDownload(isSyncDownloadCopyOnly: boolean) {
    vi.useFakeTimers()
    const fakeEngineKeptStateStorage = createTestBrowserStorage()
    const firstPageFakeEngine = createPapelizSyncFakeEngine({ fakeEngineScenario: 'new-device', fakeCallDelayMilliseconds: 10, fakeEngineKeptStateStorage })
    firstPageFakeEngine.startSyncSignIn({ papelizSyncStoragePlaceForNewAccount: null })
    firstPageFakeEngine.finishFakeSyncSignIn()
    const unlock = unlockTestResearchNotes(firstPageFakeEngine)
    await vi.advanceTimersByTimeAsync(10)
    await unlock
    const { fakeVaultRootHandle, papelizOpenVault } = await createEmptyTestVault('closed-tab-vault')
    const startedDownload = startPapelizSyncStartScreenDownload({ papelizSyncEngine: firstPageFakeEngine, papelizOpenVault, papelizSyncVaultId: researchNotesSyncVaultId, isSyncDownloadCopyOnly })
    await vi.advanceTimersByTimeAsync(10)
    await startedDownload
    await vi.advanceTimersByTimeAsync(400 * 2)
    expect(readStartScreenDownload('closed-tab-vault')?.syncTransferredFileCount).toBe(298)
    vi.clearAllTimers()
    resetPapelizSyncStartScreenDownloadsForTests()
    const nextPageFakeEngine = createPapelizSyncFakeEngine({ fakeEngineScenario: 'new-device', fakeCallDelayMilliseconds: 10, fakeEngineKeptStateStorage })
    return { fakeVaultRootHandle, nextPageFakeEngine }
  }

  it('picks up on the next start screen, still a copy, and finishes as one', async () => {
    const { fakeVaultRootHandle, nextPageFakeEngine } = await closeTabPartwayThroughTestDownload(true)
    // The vault's key stayed on this device, so it goes on without asking for the passphrase again.
    expect(nextPageFakeEngine.getSyncEngineSnapshot().syncLinkedLocalVaults).toEqual([
      {
        papelizVaultId: 'closed-tab-vault',
        papelizSyncVaultId: researchNotesSyncVaultId,
        syncVaultEncryptionKind: 'end-to-end',
        syncVaultLockState: 'unlocked',
        isFirstDownloadUnfinished: true,
      },
    ])
    await resumePapelizSyncStartScreenDownloads(nextPageFakeEngine, [createTestRecentFolderVault('closed-tab-vault', fakeVaultRootHandle)])
    expect(readStartScreenDownload('closed-tab-vault')).toMatchObject({ syncStartScreenDownloadStage: 'downloading', isSyncDownloadCopyOnly: true })
    expect(readStartScreenDownload('closed-tab-vault')?.syncTransferredFileCount).toBe(298)
    expect(readStartScreenDownload('closed-tab-vault')?.syncTransferByteCount).toBe(310e6)
    expect(readStartScreenDownload('closed-tab-vault')?.syncTransferredByteCount).toBe(Math.round((310e6 * 298) / 1482))
    await vi.advanceTimersByTimeAsync(400 * 9)
    await vi.waitFor(() => expect(readStartScreenDownload('closed-tab-vault')).toBeUndefined())
    expect(Object.keys(await readPapelizFakeVaultFolder(fakeVaultRootHandle))).toContain('Sources/Interviews.md')
    expect(nextPageFakeEngine.fakeEngineCallNames).toContain('turnSyncOffForVault')
    expect(selectNewestWorkspaceNotice(usePapelizWorkspaceStore.getState())?.workspaceNoticeMessage).toBe('Downloaded “Research notes” to this device, as a copy that won’t sync.')
    // Not linked, yet not offered again: the Synced Vaults page calls it a copy on this device.
    expect(nextPageFakeEngine.getSyncEngineSnapshot().syncLinkedLocalVaults).toEqual([])
    expect(listPapelizSyncVaultIdsCopiedHere(new Set(['closed-tab-vault']))).toEqual(new Set([researchNotesSyncVaultId]))
    expect(listPapelizSyncVaultIdsCopiedHere(new Set(['another-vault']))).toEqual(new Set())
  })

  it('waits for Try again when the browser has to ask about the folder again', async () => {
    const { fakeVaultRootHandle, nextPageFakeEngine } = await closeTabPartwayThroughTestDownload(false)
    fakeVaultRootHandle.fakePermissionStates = { queryPermissionState: 'prompt', requestPermissionState: 'granted' }
    await resumePapelizSyncStartScreenDownloads(nextPageFakeEngine, [createTestRecentFolderVault('closed-tab-vault', fakeVaultRootHandle)])
    expect(readStartScreenDownload('closed-tab-vault')).toMatchObject({ syncStartScreenDownloadStage: 'stopped', syncStartScreenDownloadStopWords: 'Papeliz closed before it finished.' })
    expect(fakeVaultRootHandle.requestPermissionCallCount).toBe(0)
    await retryPapelizSyncStartScreenDownload('closed-tab-vault')
    expect(fakeVaultRootHandle.requestPermissionCallCount).toBe(1)
    expect(readStartScreenDownload('closed-tab-vault')?.syncStartScreenDownloadStage).toBe('downloading')
    await vi.advanceTimersByTimeAsync(400 * 9)
    await vi.waitFor(() => expect(readStartScreenDownload('closed-tab-vault')).toBeUndefined())
    expect(nextPageFakeEngine.fakeEngineCallNames).not.toContain('turnSyncOffForVault')
    expect(selectNewestWorkspaceNotice(usePapelizWorkspaceStore.getState())?.workspaceNoticeMessage).toBe('Downloaded “Research notes” to this device.')
  })

  it('leaves alone a vault that is open in the workspace, or gone from Recent Vaults', async () => {
    const { fakeVaultRootHandle, nextPageFakeEngine } = await closeTabPartwayThroughTestDownload(false)
    await resumePapelizSyncStartScreenDownloads(nextPageFakeEngine, [])
    expect(readStartScreenDownload('closed-tab-vault')).toBeUndefined()
    usePapelizWorkspaceStore.setState({
      openVault: { papelizVaultId: 'closed-tab-vault', papelizVaultDisplayName: 'Research notes', papelizVaultAdapter: new PapelizInMemoryVaultAdapter([]) },
    })
    await resumePapelizSyncStartScreenDownloads(nextPageFakeEngine, [createTestRecentFolderVault('closed-tab-vault', fakeVaultRootHandle)])
    expect(readStartScreenDownload('closed-tab-vault')).toBeUndefined()
    usePapelizWorkspaceStore.setState({ openVault: null })
  })
})

describe('the folder for a download', () => {
  function stubTestFolderWindow(pickedVaultRootHandle: PapelizFakeDirectoryHandle) {
    vi.stubGlobal('window', { isSecureContext: true, showDirectoryPicker: async () => pickedVaultRootHandle.asFileSystemDirectoryHandle() })
  }

  beforeEach(() => {
    rememberedTestVaultFolderNames.length = 0
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('is turned down when it has notes, before it joins Recent Vaults', async () => {
    stubTestFolderWindow(await createPapelizFakeVaultFolder('Old notes', { 'Inbox.md': '# Inbox' }))
    expect(await pickEmptyPapelizVaultFolderForSyncDownload()).toEqual({
      syncDownloadFolderRefusalWords: '“Old notes” isn’t empty. Pick an empty folder, or make a new one in the folder window.',
    })
    expect(rememberedTestVaultFolderNames).toEqual([])
  })

  it('opens and is remembered when it’s empty', async () => {
    stubTestFolderWindow(await createPapelizFakeVaultFolder('New place', {}))
    const syncDownloadFolderPickResult = await pickEmptyPapelizVaultFolderForSyncDownload()
    expect('papelizOpenVault' in syncDownloadFolderPickResult && syncDownloadFolderPickResult.papelizOpenVault.papelizVaultDisplayName).toBe('New place')
    expect(rememberedTestVaultFolderNames).toEqual(['New place'])
  })
})

describe('desktop folder vaults for start-screen Sync downloads', () => {
  const desktopTestHomeFolderPath = 'C:\\Users\\Ada'
  const desktopTestEmptyFolderPath = 'C:\\Users\\Ada\\Synced Research'
  const desktopTestFilledFolderPath = 'C:\\Users\\Ada\\Old Notes'
  const desktopTestAppFolderPath = 'C:\\Users\\Ada\\AppData\\Roaming\\com.papeliz.desktop\\Notes'

  function createTestDesktopDownloadPlatform(initialDesktopPickAnswer: PapelizDesktopFolderPickAnswer = { desktopFolderPickAnswer: 'cancelled' }) {
    const fakeDesktopFileSystem = new PapelizFakeDesktopFileSystem([desktopTestHomeFolderPath])
    fakeDesktopFileSystem.addFakeDesktopFiles(desktopTestEmptyFolderPath, {})
    fakeDesktopFileSystem.addFakeDesktopFiles(desktopTestFilledFolderPath, { 'Inbox.md': '# Existing note' })
    const desktopDownloadState = {
      fakeDesktopFileSystem,
      nextDesktopPickAnswer: initialDesktopPickAnswer,
      shownPickerTitles: [] as string[],
      nativelyRememberedDesktopFolderPaths: [] as string[],
      desktopVaultFolderStatesByPath: {} as Record<string, PapelizDesktopVaultFolderState>,
    }
    const desktopPlatform = {
      desktopFileSystem: fakeDesktopFileSystem,
      pickDesktopFolder: async (desktopFolderPickerTitle: string) => {
        desktopDownloadState.shownPickerTitles.push(desktopFolderPickerTitle)
        return desktopDownloadState.nextDesktopPickAnswer
      },
      readDesktopVaultFolderStates: async (desktopVaultFolderPaths: readonly string[]) =>
        desktopVaultFolderPaths.map((desktopVaultFolderPath) => desktopDownloadState.desktopVaultFolderStatesByPath[desktopVaultFolderPath] ?? 'remembered'),
      rememberDesktopVaultFolderPath: async (desktopVaultFolderPath: string) => {
        desktopDownloadState.nativelyRememberedDesktopFolderPaths.push(desktopVaultFolderPath)
      },
      desktopWindow: { bringForwardDesktopWindowWithVault: async () => false },
    } as unknown as PapelizDesktopPlatform
    usePapelizDesktopPlatformStore.setState({ papelizDesktopPlatform: desktopPlatform })
    return { desktopDownloadState, desktopPlatform }
  }

  function createTestRecentDesktopFolderVault(papelizVaultId: string, desktopVaultFolderPath: string, papelizVaultDisplayName: string): PapelizRecentDesktopFolderVault {
    return {
      papelizRecentVaultKind: 'desktop-folder-on-disk',
      papelizRememberedVaultFolderKind: 'desktop-folder-path',
      papelizVaultId,
      papelizVaultDisplayName,
      desktopVaultFolderPath,
      papelizVaultLastOpenedAt: 0,
    }
  }

  beforeEach(() => {
    rememberedTestDesktopVaultFolderPaths.length = 0
    vi.stubGlobal('localStorage', createTestBrowserStorage())
  })

  afterEach(() => {
    usePapelizDesktopPlatformStore.setState({ papelizDesktopPlatform: null })
    vi.unstubAllGlobals()
  })

  it('picks an empty desktop folder, opens it, and remembers it natively and in Recent Vaults', async () => {
    const { desktopDownloadState } = createTestDesktopDownloadPlatform({
      desktopFolderPickAnswer: 'picked',
      pickedDesktopFolderPath: desktopTestEmptyFolderPath,
    })
    const pickResult = await pickEmptyPapelizVaultFolderForSyncDownload()
    expect(desktopDownloadState.shownPickerTitles).toEqual([papelizDownloadSyncedVaultDesktopFolderPickerTitle])
    expect('papelizOpenVault' in pickResult && pickResult.papelizOpenVault.papelizVaultDisplayName).toBe('Synced Research')
    expect(desktopDownloadState.nativelyRememberedDesktopFolderPaths).toEqual([desktopTestEmptyFolderPath])
    expect(rememberedTestDesktopVaultFolderPaths).toEqual([desktopTestEmptyFolderPath])
  })

  it('refuses a non-empty desktop folder without calling rememberDesktopVaultFolderPath or adding to Recent Vaults', async () => {
    const { desktopDownloadState } = createTestDesktopDownloadPlatform({
      desktopFolderPickAnswer: 'picked',
      pickedDesktopFolderPath: desktopTestFilledFolderPath,
    })
    expect(await pickEmptyPapelizVaultFolderForSyncDownload()).toEqual({
      syncDownloadFolderRefusalWords: '“Old Notes” isn’t empty. Pick an empty folder, or make a new one in the folder window.',
    })
    expect(desktopDownloadState.nativelyRememberedDesktopFolderPaths).toEqual([])
    expect(rememberedTestDesktopVaultFolderPaths).toEqual([])
  })

  it('refuses a folder inside Papeliz’s own folders cleanly without remembering it', async () => {
    const { desktopDownloadState } = createTestDesktopDownloadPlatform({
      desktopFolderPickAnswer: 'inside-papeliz-app-folders',
      refusedDesktopFolderPath: desktopTestAppFolderPath,
    })
    expect(await pickEmptyPapelizVaultFolderForSyncDownload()).toEqual({
      syncDownloadFolderRefusalWords: `${papelizRefusedAppFolderTitle}. ${papelizRefusedAppFolderSentence}`,
    })
    expect(desktopDownloadState.nativelyRememberedDesktopFolderPaths).toEqual([])
    expect(rememberedTestDesktopVaultFolderPaths).toEqual([])
  })

  it('automatically resumes an unfinished download into a remembered desktop folder vault', async () => {
    vi.useFakeTimers()
    const { desktopDownloadState } = createTestDesktopDownloadPlatform()
    const fakeEngineKeptStateStorage = createTestBrowserStorage()
    const firstRunFakeEngine = createPapelizSyncFakeEngine({ fakeEngineScenario: 'new-device', fakeCallDelayMilliseconds: 10, fakeEngineKeptStateStorage })
    firstRunFakeEngine.startSyncSignIn({ papelizSyncStoragePlaceForNewAccount: null })
    firstRunFakeEngine.finishFakeSyncSignIn()
    const unlockPromise = unlockTestResearchNotes(firstRunFakeEngine)
    await vi.advanceTimersByTimeAsync(10)
    await unlockPromise
    const desktopOpenVault: PapelizOpenVault = {
      papelizVaultId: 'desktop-closed-vault',
      papelizVaultDisplayName: 'Synced Research',
      papelizVaultAdapter: createPapelizDesktopFolderVaultAdapter(desktopTestEmptyFolderPath, desktopDownloadState.fakeDesktopFileSystem),
    }
    const startedDownload = startPapelizSyncStartScreenDownload({
      papelizSyncEngine: firstRunFakeEngine,
      papelizOpenVault: desktopOpenVault,
      papelizSyncVaultId: researchNotesSyncVaultId,
      isSyncDownloadCopyOnly: false,
    })
    await vi.advanceTimersByTimeAsync(10)
    await startedDownload
    await vi.advanceTimersByTimeAsync(400 * 2)
    expect(readStartScreenDownload('desktop-closed-vault')?.syncTransferredFileCount).toBe(298)
    vi.clearAllTimers()
    resetPapelizSyncStartScreenDownloadsForTests()

    const nextRunFakeEngine = createPapelizSyncFakeEngine({ fakeEngineScenario: 'new-device', fakeCallDelayMilliseconds: 10, fakeEngineKeptStateStorage })
    desktopDownloadState.desktopVaultFolderStatesByPath[desktopTestEmptyFolderPath] = 'remembered'
    await resumePapelizSyncStartScreenDownloads(nextRunFakeEngine, [
      createTestRecentDesktopFolderVault('desktop-closed-vault', desktopTestEmptyFolderPath, 'Synced Research'),
    ])
    expect(readStartScreenDownload('desktop-closed-vault')?.syncStartScreenDownloadStage).toBe('downloading')
    await vi.advanceTimersByTimeAsync(400 * 9)
    await vi.waitFor(() => expect(readStartScreenDownload('desktop-closed-vault')).toBeUndefined())
    expect(desktopDownloadState.fakeDesktopFileSystem.readFakeDesktopFolder(desktopTestEmptyFolderPath)['Sources/Interviews.md']).toContain('# Interviews')
  })

  it('marks an unfinished desktop folder download stopped waiting to reopen when not-remembered or inside-papeliz-app-folders', async () => {
    vi.useFakeTimers()
    const { desktopDownloadState } = createTestDesktopDownloadPlatform()
    const fakeEngineKeptStateStorage = createTestBrowserStorage()
    const firstRunFakeEngine = createPapelizSyncFakeEngine({ fakeEngineScenario: 'new-device', fakeCallDelayMilliseconds: 10, fakeEngineKeptStateStorage })
    firstRunFakeEngine.startSyncSignIn({ papelizSyncStoragePlaceForNewAccount: null })
    firstRunFakeEngine.finishFakeSyncSignIn()
    const unlockPromise = unlockTestResearchNotes(firstRunFakeEngine)
    await vi.advanceTimersByTimeAsync(10)
    await unlockPromise
    const desktopOpenVault: PapelizOpenVault = {
      papelizVaultId: 'desktop-unremembered-vault',
      papelizVaultDisplayName: 'Synced Research',
      papelizVaultAdapter: createPapelizDesktopFolderVaultAdapter(desktopTestEmptyFolderPath, desktopDownloadState.fakeDesktopFileSystem),
    }
    const startedDownload = startPapelizSyncStartScreenDownload({
      papelizSyncEngine: firstRunFakeEngine,
      papelizOpenVault: desktopOpenVault,
      papelizSyncVaultId: researchNotesSyncVaultId,
      isSyncDownloadCopyOnly: false,
    })
    await vi.advanceTimersByTimeAsync(10)
    await startedDownload
    await vi.advanceTimersByTimeAsync(400 * 2)
    vi.clearAllTimers()
    resetPapelizSyncStartScreenDownloadsForTests()

    const notRememberedEngine = createPapelizSyncFakeEngine({ fakeEngineScenario: 'new-device', fakeCallDelayMilliseconds: 10, fakeEngineKeptStateStorage })
    desktopDownloadState.desktopVaultFolderStatesByPath[desktopTestEmptyFolderPath] = 'not-remembered'
    await resumePapelizSyncStartScreenDownloads(notRememberedEngine, [
      createTestRecentDesktopFolderVault('desktop-unremembered-vault', desktopTestEmptyFolderPath, 'Synced Research'),
    ])
    expect(readStartScreenDownload('desktop-unremembered-vault')).toMatchObject({
      syncStartScreenDownloadStage: 'stopped',
      syncStartScreenDownloadStopWords: 'Papeliz closed before it finished.',
    })

    resetPapelizSyncStartScreenDownloadsForTests()
    const refusedAppFolderEngine = createPapelizSyncFakeEngine({ fakeEngineScenario: 'new-device', fakeCallDelayMilliseconds: 10, fakeEngineKeptStateStorage })
    desktopDownloadState.desktopVaultFolderStatesByPath[desktopTestEmptyFolderPath] = 'inside-papeliz-app-folders'
    await resumePapelizSyncStartScreenDownloads(refusedAppFolderEngine, [
      createTestRecentDesktopFolderVault('desktop-unremembered-vault', desktopTestEmptyFolderPath, 'Synced Research'),
    ])
    expect(readStartScreenDownload('desktop-unremembered-vault')).toMatchObject({
      syncStartScreenDownloadStage: 'stopped',
      syncStartScreenDownloadStopWords: `${papelizRefusedAppFolderTitle}. ${papelizRefusedAppFolderSentence}`,
    })
  })

  it('guides the user on Try again for not-remembered and app-folder desktop downloads without reopening, then resumes once remembered', async () => {
    vi.useFakeTimers()
    const { desktopDownloadState } = createTestDesktopDownloadPlatform()
    const fakeEngineKeptStateStorage = createTestBrowserStorage()
    const firstRunFakeEngine = createPapelizSyncFakeEngine({ fakeEngineScenario: 'new-device', fakeCallDelayMilliseconds: 10, fakeEngineKeptStateStorage })
    firstRunFakeEngine.startSyncSignIn({ papelizSyncStoragePlaceForNewAccount: null })
    firstRunFakeEngine.finishFakeSyncSignIn()
    const unlockPromise = unlockTestResearchNotes(firstRunFakeEngine)
    await vi.advanceTimersByTimeAsync(10)
    await unlockPromise
    const desktopOpenVault: PapelizOpenVault = {
      papelizVaultId: 'desktop-retry-vault',
      papelizVaultDisplayName: 'Synced Research',
      papelizVaultAdapter: createPapelizDesktopFolderVaultAdapter(desktopTestEmptyFolderPath, desktopDownloadState.fakeDesktopFileSystem),
    }
    const startedDownload = startPapelizSyncStartScreenDownload({
      papelizSyncEngine: firstRunFakeEngine,
      papelizOpenVault: desktopOpenVault,
      papelizSyncVaultId: researchNotesSyncVaultId,
      isSyncDownloadCopyOnly: false,
    })
    await vi.advanceTimersByTimeAsync(10)
    await startedDownload
    await vi.advanceTimersByTimeAsync(400 * 2)
    vi.clearAllTimers()
    resetPapelizSyncStartScreenDownloadsForTests()

    const recentDesktopVault = createTestRecentDesktopFolderVault('desktop-retry-vault', desktopTestEmptyFolderPath, 'Synced Research')
    const nextRunFakeEngine = createPapelizSyncFakeEngine({ fakeEngineScenario: 'new-device', fakeCallDelayMilliseconds: 10, fakeEngineKeptStateStorage })
    desktopDownloadState.desktopVaultFolderStatesByPath[desktopTestEmptyFolderPath] = 'not-remembered'
    await resumePapelizSyncStartScreenDownloads(nextRunFakeEngine, [recentDesktopVault])

    // Retrying while still not-remembered shows calm guidance and makes zero filesystem reopen calls.
    const desktopCallsBeforeNotRememberedRetry = desktopDownloadState.fakeDesktopFileSystem.fakeDesktopCalls.length
    await retryPapelizSyncStartScreenDownload('desktop-retry-vault')
    expect(desktopDownloadState.fakeDesktopFileSystem.fakeDesktopCalls).toHaveLength(desktopCallsBeforeNotRememberedRetry)
    expect(readStartScreenDownload('desktop-retry-vault')).toMatchObject({
      syncStartScreenDownloadStage: 'stopped',
      syncStartScreenDownloadStopWords: 'Papeliz needs you to choose this folder again from Recent Vaults before the download can continue.',
    })

    // Retrying when inside Papeliz's own folders keeps the refused-app-folder message with zero filesystem calls.
    desktopDownloadState.desktopVaultFolderStatesByPath[desktopTestEmptyFolderPath] = 'inside-papeliz-app-folders'
    await retryPapelizSyncStartScreenDownload('desktop-retry-vault')
    expect(desktopDownloadState.fakeDesktopFileSystem.fakeDesktopCalls).toHaveLength(desktopCallsBeforeNotRememberedRetry)
    expect(readStartScreenDownload('desktop-retry-vault')).toMatchObject({
      syncStartScreenDownloadStage: 'stopped',
      syncStartScreenDownloadStopWords: `${papelizRefusedAppFolderTitle}. ${papelizRefusedAppFolderSentence}`,
    })

    // Once the user chooses the folder again (state becomes 'remembered'), Try again reopens and finishes cleanly.
    desktopDownloadState.desktopVaultFolderStatesByPath[desktopTestEmptyFolderPath] = 'remembered'
    await retryPapelizSyncStartScreenDownload('desktop-retry-vault')
    expect(desktopDownloadState.fakeDesktopFileSystem.fakeDesktopCalls.length).toBeGreaterThan(desktopCallsBeforeNotRememberedRetry)
    expect(readStartScreenDownload('desktop-retry-vault')?.syncStartScreenDownloadStage).toBe('downloading')
    await vi.advanceTimersByTimeAsync(400 * 9)
    await vi.waitFor(() => expect(readStartScreenDownload('desktop-retry-vault')).toBeUndefined())
    expect(desktopDownloadState.fakeDesktopFileSystem.readFakeDesktopFolder(desktopTestEmptyFolderPath)['Sources/Interviews.md']).toContain('# Interviews')
  })
})

describe('a vault deleted from this device', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', createTestBrowserStorage())
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    usePapelizSyncEngineStore.setState({ papelizSyncEngine: null })
  })

  it('stops syncing here and is no longer counted as a copy', async () => {
    const papelizSyncFakeEngine = createPapelizSyncFakeEngine({ fakeEngineScenario: 'on' })
    usePapelizSyncEngineStore.setState({ papelizSyncEngine: papelizSyncFakeEngine })
    papelizSyncFakeEngine.attachSyncToOpenVault({
      papelizVaultId: 'deleted-vault',
      papelizVaultKind: 'browser-vault-in-opfs',
      papelizVaultDisplayName: 'Deleted',
      syncLocalVaultFiles: createPapelizSyncLocalVaultFiles(new PapelizInMemoryVaultAdapter([])),
    })
    rememberPapelizSyncFetchedCopy({ papelizVaultId: 'deleted-vault', papelizSyncVaultId: researchNotesSyncVaultId })
    forgetPapelizSyncLinksOfDeletedVault('deleted-vault')
    await vi.waitFor(() => expect(papelizSyncFakeEngine.getSyncEngineSnapshot().syncLinkedLocalVaults).toEqual([]))
    expect(listPapelizSyncFetchedCopies()).toEqual([])
    // A vault that never synced asks nothing of the engine.
    forgetPapelizSyncLinksOfDeletedVault('never-synced-vault')
    expect(papelizSyncFakeEngine.fakeEngineCallNames.filter((fakeEngineCallName) => fakeEngineCallName === 'turnSyncOffForVault')).toHaveLength(1)
  })
})
