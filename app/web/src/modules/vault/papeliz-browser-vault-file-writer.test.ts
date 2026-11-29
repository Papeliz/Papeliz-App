import { describe, expect, it, vi } from 'vitest'
import {
  createPapelizBrowserVaultWorkerFileWriter,
  type PapelizBrowserVaultFileWriterWorkerLike,
} from './papeliz-browser-vault-file-writer'
import type { PapelizBrowserVaultFileWriteRequest, PapelizBrowserVaultFileWriteResponse } from './papeliz-browser-vault-file-writer-messages'
import { runPapelizBrowserVaultChangeExclusively } from './papeliz-browser-vault-locks'
import {
  writePapelizVaultFileThroughSyncAccessHandle,
  type PapelizFileHandleWithSyncAccess,
  type PapelizFileSyncAccessHandle,
  type PapelizSiblingDirectoryHandleForSyncAccessWrite,
} from './papeliz-browser-vault-sync-access-write'
import { PapelizFakeLockManager } from './papeliz-fake-browser-vault-environment.test-support'

class PapelizFakeWriteWorker implements PapelizBrowserVaultFileWriterWorkerLike {
  readonly receivedWriteRequests: PapelizBrowserVaultFileWriteRequest[] = []
  terminated = false
  private readonly messageListeners = new Set<(messageEvent: MessageEvent) => void>()
  private readonly errorListeners = new Set<(errorEvent: Event) => void>()
  private readonly messageErrorListeners = new Set<(messageErrorEvent: Event) => void>()

  addEventListener(eventType: 'message', listener: (messageEvent: MessageEvent) => void): void
  addEventListener(eventType: 'error', listener: (errorEvent: Event) => void): void
  addEventListener(eventType: 'messageerror', listener: (messageErrorEvent: Event) => void): void
  addEventListener(
    eventType: 'message' | 'error' | 'messageerror',
    listener: ((messageEvent: MessageEvent) => void) | ((event: Event) => void),
  ): void {
    if (eventType === 'message') this.messageListeners.add(listener as (messageEvent: MessageEvent) => void)
    else if (eventType === 'error') this.errorListeners.add(listener as (event: Event) => void)
    else this.messageErrorListeners.add(listener as (event: Event) => void)
  }

  postMessage(browserVaultFileWriteRequest: PapelizBrowserVaultFileWriteRequest): void {
    this.receivedWriteRequests.push(browserVaultFileWriteRequest)
  }

  terminate(): void {
    this.terminated = true
  }

  emitMessage(writeResponse: PapelizBrowserVaultFileWriteResponse): void {
    const messageEvent = { data: writeResponse } as MessageEvent
    for (const listener of this.messageListeners) listener(messageEvent)
  }

  emitError(errorMessage = 'Worker crashed'): void {
    const errorEvent = { message: errorMessage } as unknown as Event
    for (const listener of this.errorListeners) listener(errorEvent)
  }

  emitMessageError(): void {
    const messageErrorEvent = {} as Event
    for (const listener of this.messageErrorListeners) listener(messageErrorEvent)
  }
}

function createFakeOriginPrivateFileSystemRoot(resolvedSegments: string[] = ['papeliz-browser-vaults', 'vault-1', 'Inbox.md']): FileSystemDirectoryHandle {
  return {
    resolve: async () => resolvedSegments,
  } as unknown as FileSystemDirectoryHandle
}

const fakeTargetFileHandle = { name: 'Inbox.md' } as unknown as FileSystemFileHandle
const testTextEncoder = new TextEncoder()
const testTextDecoder = new TextDecoder()

describe('browser vault OPFS write worker recovery', () => {
  it('rejects pending writes, terminates the broken worker, releases the vault lock, and recovers on worker error', async () => {
    const createdWorkers: PapelizFakeWriteWorker[] = []
    const writeFileThroughWorker = createPapelizBrowserVaultWorkerFileWriter({
      createWorker: () => {
        const fakeWorker = new PapelizFakeWriteWorker()
        createdWorkers.push(fakeWorker)
        return fakeWorker
      },
      getOriginPrivateFileSystemRoot: async () => createFakeOriginPrivateFileSystemRoot(),
      writeTimeoutMilliseconds: 5_000,
    })
    const fakeLockManager = new PapelizFakeLockManager()

    const firstWritePromise = runPapelizBrowserVaultChangeExclusively(fakeLockManager, 'vault-1', () =>
      writeFileThroughWorker(fakeTargetFileHandle, testTextEncoder.encode('first')),
    )
    await vi.waitFor(() => expect(createdWorkers[0]?.receivedWriteRequests.length).toBe(1))
    createdWorkers[0]!.emitError('Worker out of memory')

    await expect(firstWritePromise).rejects.toThrow('Worker out of memory')
    expect(createdWorkers[0]!.terminated).toBe(true)
    expect(fakeLockManager.fakeHeldLocks).toEqual([])

    const secondWritePromise = runPapelizBrowserVaultChangeExclusively(fakeLockManager, 'vault-1', () =>
      writeFileThroughWorker(fakeTargetFileHandle, testTextEncoder.encode('second')),
    )
    await vi.waitFor(() => expect(createdWorkers[1]?.receivedWriteRequests.length).toBe(1))
    const secondRequestId = createdWorkers[1]!.receivedWriteRequests[0]!.browserVaultFileWriteRequestId
    createdWorkers[1]!.emitMessage({
      browserVaultFileWriteRequestId: secondRequestId,
      browserVaultFileWriteErrorName: null,
      browserVaultFileWriteErrorMessage: null,
    })
    await expect(secondWritePromise).resolves.toBeUndefined()
    expect(createdWorkers).toHaveLength(2)
  })

  it('rejects pending writes and recreates the worker on messageerror', async () => {
    const createdWorkers: PapelizFakeWriteWorker[] = []
    const writeFileThroughWorker = createPapelizBrowserVaultWorkerFileWriter({
      createWorker: () => {
        const fakeWorker = new PapelizFakeWriteWorker()
        createdWorkers.push(fakeWorker)
        return fakeWorker
      },
      getOriginPrivateFileSystemRoot: async () => createFakeOriginPrivateFileSystemRoot(),
      writeTimeoutMilliseconds: 5_000,
    })

    const firstWritePromise = writeFileThroughWorker(fakeTargetFileHandle, testTextEncoder.encode('first'))
    await vi.waitFor(() => expect(createdWorkers[0]?.receivedWriteRequests.length).toBe(1))
    createdWorkers[0]!.emitMessageError()

    await expect(firstWritePromise).rejects.toThrow('unreadable message')
    expect(createdWorkers[0]!.terminated).toBe(true)

    const secondWritePromise = writeFileThroughWorker(fakeTargetFileHandle, testTextEncoder.encode('second'))
    await vi.waitFor(() => expect(createdWorkers[1]?.receivedWriteRequests.length).toBe(1))
    createdWorkers[1]!.emitMessage({
      browserVaultFileWriteRequestId: createdWorkers[1]!.receivedWriteRequests[0]!.browserVaultFileWriteRequestId,
      browserVaultFileWriteErrorName: null,
      browserVaultFileWriteErrorMessage: null,
    })
    await expect(secondWritePromise).resolves.toBeUndefined()
  })

  it('rejects a hung write after the bounded timeout, terminates the hung worker, and succeeds on the next write', async () => {
    const createdWorkers: PapelizFakeWriteWorker[] = []
    const writeFileThroughWorker = createPapelizBrowserVaultWorkerFileWriter({
      createWorker: () => {
        const fakeWorker = new PapelizFakeWriteWorker()
        createdWorkers.push(fakeWorker)
        return fakeWorker
      },
      getOriginPrivateFileSystemRoot: async () => createFakeOriginPrivateFileSystemRoot(),
      writeTimeoutMilliseconds: 50,
    })

    await expect(writeFileThroughWorker(fakeTargetFileHandle, testTextEncoder.encode('hung'))).rejects.toThrow('timed out')
    expect(createdWorkers[0]!.terminated).toBe(true)

    const recoveryWritePromise = writeFileThroughWorker(fakeTargetFileHandle, testTextEncoder.encode('recovered'))
    await vi.waitFor(() => expect(createdWorkers[1]?.receivedWriteRequests.length).toBe(1), { interval: 1 })
    createdWorkers[1]!.emitMessage({
      browserVaultFileWriteRequestId: createdWorkers[1]!.receivedWriteRequests[0]!.browserVaultFileWriteRequestId,
      browserVaultFileWriteErrorName: null,
      browserVaultFileWriteErrorMessage: null,
    })
    await expect(recoveryWritePromise).resolves.toBeUndefined()
  })

  it('ignores late error and messageerror events from a retired worker so a healthy replacement write completes', async () => {
    const createdWorkers: PapelizFakeWriteWorker[] = []
    const writeFileThroughWorker = createPapelizBrowserVaultWorkerFileWriter({
      createWorker: () => {
        const fakeWorker = new PapelizFakeWriteWorker()
        createdWorkers.push(fakeWorker)
        return fakeWorker
      },
      getOriginPrivateFileSystemRoot: async () => createFakeOriginPrivateFileSystemRoot(),
      writeTimeoutMilliseconds: 50,
    })

    await expect(writeFileThroughWorker(fakeTargetFileHandle, testTextEncoder.encode('hung'))).rejects.toThrow('timed out')
    expect(createdWorkers).toHaveLength(1)
    expect(createdWorkers[0]!.terminated).toBe(true)

    const replacementWritePromise = writeFileThroughWorker(fakeTargetFileHandle, testTextEncoder.encode('healthy'))
    await vi.waitFor(() => expect(createdWorkers[1]?.receivedWriteRequests.length).toBe(1), { interval: 1 })

    // Late failure events from the retired worker must not reset or reject the replacement worker's in-flight write.
    createdWorkers[0]!.emitError('Late retired worker crash')
    createdWorkers[0]!.emitMessageError()
    expect(createdWorkers[1]!.terminated).toBe(false)

    createdWorkers[1]!.emitMessage({
      browserVaultFileWriteRequestId: createdWorkers[1]!.receivedWriteRequests[0]!.browserVaultFileWriteRequestId,
      browserVaultFileWriteErrorName: null,
      browserVaultFileWriteErrorMessage: null,
    })
    await expect(replacementWritePromise).resolves.toBeUndefined()
    expect(createdWorkers).toHaveLength(2)
  })
})

function createAtomicFakeSyncDirectory(initialFiles: Record<string, Uint8Array>) {
  const fileBytesByName = new Map<string, Uint8Array>(Object.entries(initialFiles).map(([fileName, fileBytes]) => [fileName, fileBytes.slice()]))
  const syncAccessOperations: string[] = []
  let failNextTemporaryWrite = false

  const makeFileHandle = (fileName: string): PapelizFileHandleWithSyncAccess => {
    let currentFileName = fileName
    return {
      get name() {
        return currentFileName
      },
      async createSyncAccessHandle(): Promise<PapelizFileSyncAccessHandle> {
        syncAccessOperations.push(`open:${currentFileName}`)
        let buffer = (fileBytesByName.get(currentFileName) ?? new Uint8Array()).slice()
        return {
          getSize: () => buffer.length,
          read: (readIntoBytes, readOptions = {}) => {
            const slice = buffer.subarray(readOptions.at ?? 0, (readOptions.at ?? 0) + readIntoBytes.length)
            readIntoBytes.set(slice)
            return slice.length
          },
          truncate: (newByteCount) => {
            syncAccessOperations.push(`truncate:${currentFileName}:${newByteCount}`)
            const resized = new Uint8Array(newByteCount)
            resized.set(buffer.subarray(0, newByteCount))
            buffer = resized
            fileBytesByName.set(currentFileName, buffer.slice())
          },
          write: (writtenBytes, writeOptions = {}) => {
            if (failNextTemporaryWrite && currentFileName.endsWith('.papeliz-saving')) {
              failNextTemporaryWrite = false
              throw new DOMException('Quota exceeded', 'QuotaExceededError')
            }
            const writeOffset = writeOptions.at ?? 0
            if (writeOffset + writtenBytes.length > buffer.length) {
              const grown = new Uint8Array(writeOffset + writtenBytes.length)
              grown.set(buffer)
              buffer = grown
            }
            buffer.set(writtenBytes, writeOffset)
            fileBytesByName.set(currentFileName, buffer.slice())
            return writtenBytes.length
          },
          flush: () => {
            syncAccessOperations.push(`flush:${currentFileName}`)
            fileBytesByName.set(currentFileName, buffer.slice())
          },
          close: () => {
            syncAccessOperations.push(`close:${currentFileName}`)
            fileBytesByName.set(currentFileName, buffer.slice())
          },
        }
      },
      async move(destinationFileName: string): Promise<void> {
        syncAccessOperations.push(`move:${currentFileName}->${destinationFileName}`)
        const movedBytes = fileBytesByName.get(currentFileName)
        if (movedBytes === undefined) throw new DOMException('Not found', 'NotFoundError')
        fileBytesByName.delete(currentFileName)
        fileBytesByName.set(destinationFileName, movedBytes)
        currentFileName = destinationFileName
      },
    }
  }

  const parentFolderHandle: PapelizSiblingDirectoryHandleForSyncAccessWrite = {
    async getFileHandle(requestedFileName, handleOptions = {}) {
      if (!fileBytesByName.has(requestedFileName)) {
        if (!handleOptions.create) throw new DOMException('Not found', 'NotFoundError')
        fileBytesByName.set(requestedFileName, new Uint8Array())
      }
      return makeFileHandle(requestedFileName)
    },
    async removeEntry(removedEntryName) {
      syncAccessOperations.push(`remove:${removedEntryName}`)
      fileBytesByName.delete(removedEntryName)
    },
    async *keys() {
      for (const entryName of [...fileBytesByName.keys()]) yield entryName
    },
  }

  return {
    fileBytesByName,
    syncAccessOperations,
    parentFolderHandle,
    makeFileHandle,
    setFailNextTemporaryWrite: (shouldFail: boolean) => {
      failNextTemporaryWrite = shouldFail
    },
  }
}

describe('sync access handle atomic sibling-file replacement', () => {
  it('writes to a sibling .papeliz-saving file, flushes, closes, and atomically moves over the target without truncating the live file', async () => {
    const fakeSyncDirectory = createAtomicFakeSyncDirectory({ 'Inbox.md': testTextEncoder.encode('original') })
    const liveInboxHandle = fakeSyncDirectory.makeFileHandle('Inbox.md')

    await writePapelizVaultFileThroughSyncAccessHandle(liveInboxHandle, testTextEncoder.encode('updated atomically'), {
      parentFolderHandle: fakeSyncDirectory.parentFolderHandle,
      targetFileName: 'Inbox.md',
    })

    expect(testTextDecoder.decode(fakeSyncDirectory.fileBytesByName.get('Inbox.md'))).toBe('updated atomically')
    expect([...fakeSyncDirectory.fileBytesByName.keys()]).toEqual(['Inbox.md'])
    expect(fakeSyncDirectory.syncAccessOperations.some((operation) => operation.startsWith('open:Inbox.md'))).toBe(false)
    expect(fakeSyncDirectory.syncAccessOperations.some((operation) => operation.startsWith('truncate:Inbox.md'))).toBe(false)
    const flushIndex = fakeSyncDirectory.syncAccessOperations.findIndex((operation) => operation.startsWith('flush:.'))
    const closeIndex = fakeSyncDirectory.syncAccessOperations.findIndex((operation) => operation.startsWith('close:.'))
    const moveIndex = fakeSyncDirectory.syncAccessOperations.findIndex((operation) => operation.endsWith('->Inbox.md'))
    expect(flushIndex).toBeGreaterThan(-1)
    expect(closeIndex).toBeGreaterThan(flushIndex)
    expect(moveIndex).toBeGreaterThan(closeIndex)
  })

  it('removes the temporary sibling file and leaves the live file untouched when writing fails', async () => {
    const fakeSyncDirectory = createAtomicFakeSyncDirectory({ 'Inbox.md': testTextEncoder.encode('original') })
    fakeSyncDirectory.setFailNextTemporaryWrite(true)
    const liveInboxHandle = fakeSyncDirectory.makeFileHandle('Inbox.md')

    await expect(
      writePapelizVaultFileThroughSyncAccessHandle(liveInboxHandle, testTextEncoder.encode('too large'), {
        parentFolderHandle: fakeSyncDirectory.parentFolderHandle,
        targetFileName: 'Inbox.md',
      }),
    ).rejects.toThrow('Quota exceeded')

    expect(testTextDecoder.decode(fakeSyncDirectory.fileBytesByName.get('Inbox.md'))).toBe('original')
    expect([...fakeSyncDirectory.fileBytesByName.keys()]).toEqual(['Inbox.md'])
  })

  it('caps in-place rollback buffering and surfaces rollback failures when move() is unavailable', async () => {
    let readCalled = false
    const largeFileWithoutMove: PapelizFileHandleWithSyncAccess = {
      name: 'Large.bin',
      async createSyncAccessHandle() {
        return {
          getSize: () => 1024,
          read: () => {
            readCalled = true
            return 1024
          },
          truncate: () => undefined,
          write: () => {
            throw new DOMException('Quota exceeded', 'QuotaExceededError')
          },
          flush: () => undefined,
          close: () => undefined,
        }
      },
    }
    await expect(
      writePapelizVaultFileThroughSyncAccessHandle(largeFileWithoutMove, testTextEncoder.encode('new'), {
        maximumInPlaceRollbackByteLength: 128,
      }),
    ).rejects.toThrow('Quota exceeded')
    expect(readCalled).toBe(false)

    let writeAttempts = 0
    const rollbackFailingFileHandle: PapelizFileHandleWithSyncAccess = {
      name: 'Small.md',
      async createSyncAccessHandle() {
        const previousBytes = testTextEncoder.encode('kept')
        return {
          getSize: () => previousBytes.length,
          read: (readIntoBytes) => {
            readIntoBytes.set(previousBytes)
            return previousBytes.length
          },
          truncate: () => undefined,
          write: () => {
            writeAttempts += 1
            throw new DOMException(writeAttempts === 1 ? 'Write full' : 'Rollback failed', 'QuotaExceededError')
          },
          flush: () => undefined,
          close: () => undefined,
        }
      },
    }
    let caughtRollbackFailure: unknown = null
    try {
      await writePapelizVaultFileThroughSyncAccessHandle(rollbackFailingFileHandle, testTextEncoder.encode('new'))
    } catch (caughtError) {
      caughtRollbackFailure = caughtError
    }
    expect(caughtRollbackFailure).toBeInstanceOf(AggregateError)
    expect((caughtRollbackFailure as AggregateError).errors).toHaveLength(2)
  })
})
