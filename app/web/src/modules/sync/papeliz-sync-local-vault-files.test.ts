import { afterEach, describe, expect, it, vi } from 'vitest'
import { createPapelizDesktopFolderVaultAdapter } from '../vault/papeliz-desktop-folder-vault-adapter'
import { createPapelizFakeDesktopFileSystem } from '../vault/papeliz-fake-desktop-file-system.test-support'
import { PapelizVaultOperationError } from '../vault/papeliz-vault-adapter'
import { buildPapelizVaultEncryptionChangeLockName } from '../vault/papeliz-vault-encryption-kind-change'
import { createPapelizSyncLocalVaultFiles, hasPapelizSyncVaultAdapterWholeFileAccess, setPapelizSyncWorkspaceEncryptionHoldReader } from './papeliz-sync-local-vault-files'

interface PapelizTestHeldWebLock {
  lockName: string
  lockMode: 'exclusive' | 'shared'
}

// Minimal in-memory Web Locks implementation supporting exclusive and shared modes with ifAvailable.
function createPapelizTestWebLockManager() {
  const heldLocksByName = new Map<string, PapelizTestHeldWebLock[]>()
  const lockWaitersByName = new Map<string, Array<() => void>>()

  const canGrantLock = (lockName: string, lockMode: 'exclusive' | 'shared'): boolean => {
    const heldLocks = heldLocksByName.get(lockName) ?? []
    if (heldLocks.length === 0) return true
    if (lockMode === 'shared') return heldLocks.every((heldLock) => heldLock.lockMode === 'shared')
    return false
  }

  const wakeWaiters = (lockName: string) => {
    const waiters = lockWaitersByName.get(lockName)
    if (!waiters || waiters.length === 0) return
    const nextWaiter = waiters.shift()
    if (waiters.length === 0) lockWaitersByName.delete(lockName)
    nextWaiter?.()
  }

  const request = async <LockResult>(
    lockName: string,
    lockOptionsOrCallback: { mode?: 'exclusive' | 'shared'; ifAvailable?: boolean } | ((heldLock: { name: string; mode: 'exclusive' | 'shared' } | null) => Promise<LockResult> | LockResult),
    maybeCallback?: (heldLock: { name: string; mode: 'exclusive' | 'shared' } | null) => Promise<LockResult> | LockResult,
  ): Promise<LockResult> => {
    const lockOptions = typeof lockOptionsOrCallback === 'function' ? {} : lockOptionsOrCallback
    const lockCallback = typeof lockOptionsOrCallback === 'function' ? lockOptionsOrCallback : maybeCallback!
    const lockMode = lockOptions.mode ?? 'exclusive'
    if (!canGrantLock(lockName, lockMode)) {
      if (lockOptions.ifAvailable) return lockCallback(null)
      while (!canGrantLock(lockName, lockMode)) {
        await new Promise<void>((resolveWaiter) => {
          const waiters = lockWaitersByName.get(lockName) ?? []
          waiters.push(resolveWaiter)
          lockWaitersByName.set(lockName, waiters)
        })
      }
    }
    const heldLockRecord: PapelizTestHeldWebLock = { lockName, lockMode }
    const heldLocks = heldLocksByName.get(lockName) ?? []
    heldLocks.push(heldLockRecord)
    heldLocksByName.set(lockName, heldLocks)
    try {
      return await lockCallback({ name: lockName, mode: lockMode })
    } finally {
      const remainingHeldLocks = (heldLocksByName.get(lockName) ?? []).filter((candidateLock) => candidateLock !== heldLockRecord)
      if (remainingHeldLocks.length === 0) heldLocksByName.delete(lockName)
      else heldLocksByName.set(lockName, remainingHeldLocks)
      wakeWaiters(lockName)
    }
  }

  return {
    request,
    query: async () => ({
      held: [...heldLocksByName.values()].flat().map((heldLock) => ({ name: heldLock.lockName, mode: heldLock.lockMode })),
    }),
  }
}

const desktopTestVaultFolderPath = 'C:\\Users\\Ada\\Synced Vault'
const testVaultId = 'vault-encryption-hold-test'
const textEncoder = new TextEncoder()

function createTestDesktopVaultFixture() {
  const fakeDesktopFileSystem = createPapelizFakeDesktopFileSystem(desktopTestVaultFolderPath, {
    'Inbox.md': '# Inbox\n',
    'Notes/Plan.md': '# Plan\n',
  })
  const desktopVaultAdapter = createPapelizDesktopFolderVaultAdapter(desktopTestVaultFolderPath, fakeDesktopFileSystem)
  return { fakeDesktopFileSystem, desktopVaultAdapter }
}

afterEach(() => {
  setPapelizSyncWorkspaceEncryptionHoldReader(null)
  vi.unstubAllGlobals()
})

describe('Sync local vault file writes during an encryption-change hold', () => {
  it('refuses write, rename, and move-to-trash while the exclusive encryption-change Web Lock is held, and succeeds once released', async () => {
    const testWebLockManager = createPapelizTestWebLockManager()
    vi.stubGlobal('navigator', { locks: testWebLockManager })
    const { fakeDesktopFileSystem, desktopVaultAdapter } = createTestDesktopVaultFixture()
    const syncLocalVaultFiles = createPapelizSyncLocalVaultFiles(desktopVaultAdapter, { papelizVaultId: testVaultId })

    let releaseExclusiveEncryptionLock: () => void = () => undefined
    const exclusiveLockAcquired = new Promise<void>((resolveAcquired) => {
      void testWebLockManager.request(buildPapelizVaultEncryptionChangeLockName(testVaultId), { mode: 'exclusive', ifAvailable: true }, (heldLock) => {
        expect(heldLock).not.toBeNull()
        resolveAcquired()
        return new Promise<void>((resolveRelease) => {
          releaseExclusiveEncryptionLock = resolveRelease
        })
      })
    })
    await exclusiveLockAcquired

    const desktopCallCountBeforeRefusedMutations = fakeDesktopFileSystem.fakeDesktopCalls.length
    await expect(syncLocalVaultFiles.writeVaultFileBytes('Inbox.md', textEncoder.encode('# From Sync'))).rejects.toThrow(
      new PapelizVaultOperationError('Encryption Change Running'),
    )
    await expect(syncLocalVaultFiles.renameVaultFile('Notes/Plan.md', 'Notes/Renamed.md')).rejects.toThrow(
      new PapelizVaultOperationError('Encryption Change Running'),
    )
    await expect(syncLocalVaultFiles.moveVaultFileToTrash('Inbox.md')).rejects.toThrow(
      new PapelizVaultOperationError('Encryption Change Running'),
    )

    // No mutating filesystem calls reached the vault adapter while held, and files remain untouched.
    expect(fakeDesktopFileSystem.fakeDesktopCalls).toHaveLength(desktopCallCountBeforeRefusedMutations)
    expect(fakeDesktopFileSystem.readFakeDesktopFolder(desktopTestVaultFolderPath)).toEqual({
      'Inbox.md': '# Inbox\n',
      'Notes/': '',
      'Notes/Plan.md': '# Plan\n',
    })

    // Reads continue to work while mutations are guarded.
    expect(await syncLocalVaultFiles.readVaultFileBytes('Inbox.md')).toEqual(textEncoder.encode('# Inbox\n'))

    releaseExclusiveEncryptionLock()
    await Promise.resolve()

    // Once the encryption-change lock is released, all three mutating operations succeed normally.
    await syncLocalVaultFiles.writeVaultFileBytes('Inbox.md', textEncoder.encode('# Updated From Sync\n'))
    await syncLocalVaultFiles.renameVaultFile('Notes/Plan.md', 'Notes/Renamed.md')
    const vaultTrashPath = await syncLocalVaultFiles.moveVaultFileToTrash('Inbox.md')
    expect(vaultTrashPath).toBe('.trash/Inbox.md')
    expect(fakeDesktopFileSystem.readFakeDesktopFolder(desktopTestVaultFolderPath)['Notes/Renamed.md']).toBe('# Plan\n')
    expect(fakeDesktopFileSystem.readFakeDesktopFolder(desktopTestVaultFolderPath)['.trash/Inbox.md']).toBe('# Updated From Sync\n')
  })

  it('holds a shared encryption-change Web Lock around an in-flight Sync write so an exclusive encryption change cannot start mid-write', async () => {
    const testWebLockManager = createPapelizTestWebLockManager()
    vi.stubGlobal('navigator', { locks: testWebLockManager })
    const { desktopVaultAdapter } = createTestDesktopVaultFixture()
    if (!hasPapelizSyncVaultAdapterWholeFileAccess(desktopVaultAdapter)) throw new Error('Expected whole-file access on desktop adapter')
    const syncLocalVaultFiles = createPapelizSyncLocalVaultFiles(desktopVaultAdapter, { papelizVaultId: testVaultId })

    let releaseAdapterWrite: () => void = () => undefined
    const adapterWriteStarted = new Promise<void>((resolveStarted) => {
      const originalWriteVaultFileBytes = desktopVaultAdapter.writeVaultFileBytes.bind(desktopVaultAdapter)
      desktopVaultAdapter.writeVaultFileBytes = async (vaultFileRelativePath: string, vaultFileBytes: Uint8Array) => {
        resolveStarted()
        await new Promise<void>((resolveRelease) => {
          releaseAdapterWrite = resolveRelease
        })
        return originalWriteVaultFileBytes(vaultFileRelativePath, vaultFileBytes)
      }
    })

    const syncWritePromise = syncLocalVaultFiles.writeVaultFileBytes('Inbox.md', textEncoder.encode('# In-flight Sync Write'))
    await adapterWriteStarted

    const exclusiveEncryptionLockWhileWriting = await testWebLockManager.request(
      buildPapelizVaultEncryptionChangeLockName(testVaultId),
      { mode: 'exclusive', ifAvailable: true },
      (heldLock) => heldLock,
    )
    expect(exclusiveEncryptionLockWhileWriting).toBeNull()

    releaseAdapterWrite()
    await syncWritePromise

    const exclusiveEncryptionLockAfterWrite = await testWebLockManager.request(
      buildPapelizVaultEncryptionChangeLockName(testVaultId),
      { mode: 'exclusive', ifAvailable: true },
      (heldLock) => heldLock !== null,
    )
    expect(exclusiveEncryptionLockAfterWrite).toBe(true)
  })

  it('refuses write, rename, and move-to-trash via isVaultHeldForEncryptionChange even when navigator.locks is absent', async () => {
    vi.stubGlobal('navigator', {})
    const { fakeDesktopFileSystem, desktopVaultAdapter } = createTestDesktopVaultFixture()
    let isVaultHeld = true
    const syncLocalVaultFiles = createPapelizSyncLocalVaultFiles(desktopVaultAdapter, {
      papelizVaultId: testVaultId,
      isVaultHeldForEncryptionChange: () => isVaultHeld,
    })

    const desktopCallCountBeforeRefusedMutations = fakeDesktopFileSystem.fakeDesktopCalls.length
    await expect(syncLocalVaultFiles.writeVaultFileBytes('Inbox.md', textEncoder.encode('# Blocked'))).rejects.toThrow('Encryption Change Running')
    await expect(syncLocalVaultFiles.renameVaultFile('Notes/Plan.md', 'Notes/Moved.md')).rejects.toThrow('Encryption Change Running')
    await expect(syncLocalVaultFiles.moveVaultFileToTrash('Inbox.md')).rejects.toThrow('Encryption Change Running')
    expect(fakeDesktopFileSystem.fakeDesktopCalls).toHaveLength(desktopCallCountBeforeRefusedMutations)

    isVaultHeld = false
    await syncLocalVaultFiles.writeVaultFileBytes('Inbox.md', textEncoder.encode('# Allowed\n'))
    await syncLocalVaultFiles.renameVaultFile('Notes/Plan.md', 'Notes/Moved.md')
    expect(await syncLocalVaultFiles.moveVaultFileToTrash('Inbox.md')).toBe('.trash/Inbox.md')
    expect(fakeDesktopFileSystem.readFakeDesktopFolder(desktopTestVaultFolderPath)['Notes/Moved.md']).toBe('# Plan\n')
    expect(fakeDesktopFileSystem.readFakeDesktopFolder(desktopTestVaultFolderPath)['.trash/Inbox.md']).toBe('# Allowed\n')
  })

  it('re-checks the hold inside the exclusive vault queue if the hold activates while a Sync write is waiting', async () => {
    vi.stubGlobal('navigator', {})
    const { fakeDesktopFileSystem, desktopVaultAdapter } = createTestDesktopVaultFixture()
    let isVaultHeld = false
    const syncLocalVaultFiles = createPapelizSyncLocalVaultFiles(desktopVaultAdapter, {
      isVaultHeldForEncryptionChange: () => isVaultHeld,
    })

    let releaseEarlierVaultOperation: () => void = () => undefined
    const earlierOperationEntered = new Promise<void>((resolveEntered) => {
      void desktopVaultAdapter.runVaultChangeExclusively!(async () => {
        resolveEntered()
        await new Promise<void>((resolveRelease) => {
          releaseEarlierVaultOperation = resolveRelease
        })
      })
    })
    await earlierOperationEntered

    const queuedSyncWritePromise = syncLocalVaultFiles.writeVaultFileBytes('Inbox.md', textEncoder.encode('# Queued Before Hold'))
    await Promise.resolve()
    isVaultHeld = true
    releaseEarlierVaultOperation()

    await expect(queuedSyncWritePromise).rejects.toThrow('Encryption Change Running')
    expect(fakeDesktopFileSystem.readFakeDesktopFolder(desktopTestVaultFolderPath)['Inbox.md']).toBe('# Inbox\n')
  })

  it('respects the registered workspace encryption-hold reader for single-argument callers', async () => {
    const testWebLockManager = createPapelizTestWebLockManager()
    vi.stubGlobal('navigator', { locks: testWebLockManager })
    const { fakeDesktopFileSystem, desktopVaultAdapter } = createTestDesktopVaultFixture()
    let isOpenVaultHeld = false
    setPapelizSyncWorkspaceEncryptionHoldReader(() => ({
      openWorkspaceVaultId: testVaultId,
      openWorkspaceVaultAdapter: desktopVaultAdapter,
      isOpenWorkspaceVaultHeldForEncryptionChange: isOpenVaultHeld,
    }))

    // Backward-compatible single-argument call still enforces both workspace hold and cross-tab Web Lock.
    const syncLocalVaultFiles = createPapelizSyncLocalVaultFiles(desktopVaultAdapter)

    isOpenVaultHeld = true
    const callCountBeforeHold = fakeDesktopFileSystem.fakeDesktopCalls.length
    await expect(syncLocalVaultFiles.writeVaultFileBytes('Inbox.md', textEncoder.encode('# Blocked By Workspace Hold'))).rejects.toThrow('Encryption Change Running')
    expect(fakeDesktopFileSystem.fakeDesktopCalls).toHaveLength(callCountBeforeHold)
    isOpenVaultHeld = false

    let releaseCrossTabLock: () => void = () => undefined
    const crossTabLockHeld = new Promise<void>((resolveHeld) => {
      void testWebLockManager.request(buildPapelizVaultEncryptionChangeLockName(testVaultId), { mode: 'exclusive', ifAvailable: true }, () => {
        resolveHeld()
        return new Promise<void>((resolveRelease) => {
          releaseCrossTabLock = resolveRelease
        })
      })
    })
    await crossTabLockHeld

    await expect(syncLocalVaultFiles.renameVaultFile('Notes/Plan.md', 'Notes/Blocked.md')).rejects.toThrow('Encryption Change Running')
    expect(fakeDesktopFileSystem.fakeDesktopCalls).toHaveLength(callCountBeforeHold)

    releaseCrossTabLock()
    await Promise.resolve()
    await syncLocalVaultFiles.renameVaultFile('Notes/Plan.md', 'Notes/Allowed.md')
    expect(fakeDesktopFileSystem.readFakeDesktopFolder(desktopTestVaultFolderPath)['Notes/Allowed.md']).toBe('# Plan\n')
  })
})
