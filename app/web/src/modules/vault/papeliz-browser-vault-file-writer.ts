import type { PapelizVaultFileContentsWriter } from './papeliz-directory-handle-vault-adapter'
import { writeVaultFileContentsThroughWritableStream } from './papeliz-directory-handle-vault-adapter'
import type { PapelizBrowserVaultFileWriteRequest, PapelizBrowserVaultFileWriteResponse } from './papeliz-browser-vault-file-writer-messages'
import { PapelizVaultOperationError } from './papeliz-vault-adapter'

// How a browser vault writes a file. Chrome, Edge, Firefox and Safari 26 and later use
// createWritable(), which swaps the new contents in whole on close(). Safari 16.4 to 18 have no
// createWritable(): a worker writes the file through a sync access handle instead.

export type PapelizBrowserVaultWorkerFileWriter = (vaultFileHandle: FileSystemFileHandle, vaultFileBytes: Uint8Array) => Promise<void>

// Minimal worker contract used by the OPFS write bridge (real Worker in browsers, fake in tests).
export interface PapelizBrowserVaultFileWriterWorkerLike {
  addEventListener(eventType: 'message', listener: (messageEvent: MessageEvent) => void): void
  addEventListener(eventType: 'error', listener: (errorEvent: Event) => void): void
  addEventListener(eventType: 'messageerror', listener: (messageErrorEvent: Event) => void): void
  postMessage(browserVaultFileWriteRequest: PapelizBrowserVaultFileWriteRequest, transferList?: Transferable[]): void
  terminate(): void
}

export interface PapelizBrowserVaultWorkerFileWriterOptions {
  createWorker?: () => PapelizBrowserVaultFileWriterWorkerLike
  getOriginPrivateFileSystemRoot?: () => Promise<FileSystemDirectoryHandle>
  writeTimeoutMilliseconds?: number
}

export interface PapelizBrowserVaultFileContentsWriterOptions {
  // Whether this file handle has createWritable(); tests turn it off to take the worker's path.
  isWritableStreamOnFileHandle?: (vaultFileHandle: FileSystemFileHandle) => boolean
  writeVaultFileThroughWorker?: PapelizBrowserVaultWorkerFileWriter
}

export const papelizBrowserVaultDefaultWriteTimeoutMilliseconds = 30_000

export function isWritableStreamOnPapelizFileHandle(vaultFileHandle: FileSystemFileHandle): boolean {
  return typeof (vaultFileHandle as Partial<FileSystemFileHandle>).createWritable === 'function'
}

interface PapelizPendingBrowserVaultFileWrite {
  resolveFileWrite: () => void
  rejectFileWrite: (fileWriteError: unknown) => void
  writeTimeoutHandle: ReturnType<typeof setTimeout>
}

function describeWorkerErrorEvent(workerErrorEvent: Event): Error {
  const workerErrorMessage = (workerErrorEvent as { message?: unknown } | null)?.message
  const resolvedErrorMessage =
    typeof workerErrorMessage === 'string' && workerErrorMessage.trim().length > 0
      ? workerErrorMessage
      : 'The browser storage write worker stopped unexpectedly.'
  return new DOMException(resolvedErrorMessage, 'AbortError')
}

// Builds a resilient worker-backed OPFS file writer: any worker error, messageerror, postMessage
// failure, or timeout terminates and resets the worker and rejects every pending write so the
// vault's exclusive write lock can never deadlock across tabs.
export function createPapelizBrowserVaultWorkerFileWriter(
  workerFileWriterOptions: PapelizBrowserVaultWorkerFileWriterOptions = {},
): PapelizBrowserVaultWorkerFileWriter {
  const createBrowserVaultFileWriterWorker: () => PapelizBrowserVaultFileWriterWorkerLike =
    workerFileWriterOptions.createWorker ??
    (() => new Worker(new URL('./papeliz-browser-vault-file-writer-worker.ts', import.meta.url), { type: 'module' }))
  const getOriginPrivateFileSystemRoot = workerFileWriterOptions.getOriginPrivateFileSystemRoot ?? (() => navigator.storage.getDirectory())
  const writeTimeoutMilliseconds = workerFileWriterOptions.writeTimeoutMilliseconds ?? papelizBrowserVaultDefaultWriteTimeoutMilliseconds

  let activeBrowserVaultFileWriterWorker: PapelizBrowserVaultFileWriterWorkerLike | null = null
  let nextBrowserVaultFileWriteRequestId = 1
  const pendingBrowserVaultFileWritesByRequestId = new Map<number, PapelizPendingBrowserVaultFileWrite>()

  const resetWorkerAndRejectPendingWrites = (
    failedWorker: PapelizBrowserVaultFileWriterWorkerLike,
    workerFailureError: unknown,
  ): void => {
    if (activeBrowserVaultFileWriterWorker !== failedWorker) return
    activeBrowserVaultFileWriterWorker = null
    try {
      failedWorker.terminate()
    } catch {
      // Ignore errors from terminating an already stopped worker.
    }
    const rejectedPendingWrites = [...pendingBrowserVaultFileWritesByRequestId.values()]
    pendingBrowserVaultFileWritesByRequestId.clear()
    for (const pendingBrowserVaultFileWrite of rejectedPendingWrites) {
      clearTimeout(pendingBrowserVaultFileWrite.writeTimeoutHandle)
      pendingBrowserVaultFileWrite.rejectFileWrite(workerFailureError)
    }
  }

  const getOrCreateBrowserVaultFileWriterWorker = (): PapelizBrowserVaultFileWriterWorkerLike => {
    if (activeBrowserVaultFileWriterWorker !== null) return activeBrowserVaultFileWriterWorker
    const createdWorker = createBrowserVaultFileWriterWorker()
    createdWorker.addEventListener('message', (messageEvent: MessageEvent) => {
      if (activeBrowserVaultFileWriterWorker !== createdWorker) return
      const browserVaultFileWriteResponse = messageEvent.data as Partial<PapelizBrowserVaultFileWriteResponse> | null
      if (
        typeof browserVaultFileWriteResponse !== 'object' ||
        browserVaultFileWriteResponse === null ||
        typeof browserVaultFileWriteResponse.browserVaultFileWriteRequestId !== 'number'
      ) {
        return
      }
      const pendingBrowserVaultFileWrite = pendingBrowserVaultFileWritesByRequestId.get(browserVaultFileWriteResponse.browserVaultFileWriteRequestId)
      pendingBrowserVaultFileWritesByRequestId.delete(browserVaultFileWriteResponse.browserVaultFileWriteRequestId)
      if (pendingBrowserVaultFileWrite === undefined) return
      clearTimeout(pendingBrowserVaultFileWrite.writeTimeoutHandle)
      if (browserVaultFileWriteResponse.browserVaultFileWriteErrorName === null) pendingBrowserVaultFileWrite.resolveFileWrite()
      else {
        pendingBrowserVaultFileWrite.rejectFileWrite(
          new DOMException(
            typeof browserVaultFileWriteResponse.browserVaultFileWriteErrorMessage === 'string'
              ? browserVaultFileWriteResponse.browserVaultFileWriteErrorMessage
              : '',
            typeof browserVaultFileWriteResponse.browserVaultFileWriteErrorName === 'string'
              ? browserVaultFileWriteResponse.browserVaultFileWriteErrorName
              : 'UnknownError',
          ),
        )
      }
    })
    createdWorker.addEventListener('error', (workerErrorEvent: Event) => {
      resetWorkerAndRejectPendingWrites(createdWorker, describeWorkerErrorEvent(workerErrorEvent))
    })
    createdWorker.addEventListener('messageerror', () => {
      resetWorkerAndRejectPendingWrites(
        createdWorker,
        new DOMException('The browser storage write worker returned an unreadable message.', 'DataCloneError'),
      )
    })
    activeBrowserVaultFileWriterWorker = createdWorker
    return createdWorker
  }

  // The worker finds the file again from the Origin Private File System's root, by the path
  // `resolve()` gives.
  return async (vaultFileHandle, vaultFileBytes) => {
    const originPrivateFileSystemRoot = await getOriginPrivateFileSystemRoot()
    const browserVaultFilePathSegments = await originPrivateFileSystemRoot.resolve(vaultFileHandle)
    if (browserVaultFilePathSegments === null) throw new PapelizVaultOperationError('File Not Found')
    const browserVaultFileBytes = vaultFileBytes.slice().buffer
    await new Promise<void>((resolveFileWrite, rejectFileWrite) => {
      let dispatchedWorker: PapelizBrowserVaultFileWriterWorkerLike
      try {
        dispatchedWorker = getOrCreateBrowserVaultFileWriterWorker()
      } catch (workerCreationError) {
        rejectFileWrite(workerCreationError)
        return
      }
      const browserVaultFileWriteRequestId = nextBrowserVaultFileWriteRequestId++
      const writeTimeoutHandle = setTimeout(() => {
        resetWorkerAndRejectPendingWrites(dispatchedWorker, new DOMException('The browser storage write timed out.', 'TimeoutError'))
      }, writeTimeoutMilliseconds)
      pendingBrowserVaultFileWritesByRequestId.set(browserVaultFileWriteRequestId, {
        resolveFileWrite,
        rejectFileWrite,
        writeTimeoutHandle,
      })
      const browserVaultFileWriteRequest: PapelizBrowserVaultFileWriteRequest = {
        browserVaultFileWriteRequestId,
        browserVaultFilePathSegments,
        browserVaultFileBytes,
      }
      try {
        dispatchedWorker.postMessage(browserVaultFileWriteRequest, [browserVaultFileBytes])
      } catch (workerPostMessageError) {
        resetWorkerAndRejectPendingWrites(dispatchedWorker, workerPostMessageError)
      }
    })
  }
}

const writePapelizBrowserVaultFileThroughWorker: PapelizBrowserVaultWorkerFileWriter = createPapelizBrowserVaultWorkerFileWriter()

// A full browser storage says so in the browser's own words ("Browser Storage Full"), not a full disk.
function describeBrowserVaultWriteError(browserVaultWriteError: unknown): unknown {
  const browserVaultWriteErrorName = (browserVaultWriteError as { name?: unknown } | null)?.name
  return browserVaultWriteErrorName === 'QuotaExceededError' ? new PapelizVaultOperationError('Browser Storage Full') : browserVaultWriteError
}

export function createPapelizBrowserVaultFileContentsWriter(writerOptions: PapelizBrowserVaultFileContentsWriterOptions = {}): PapelizVaultFileContentsWriter {
  const isWritableStreamOnFileHandle = writerOptions.isWritableStreamOnFileHandle ?? isWritableStreamOnPapelizFileHandle
  const writeVaultFileThroughWorker = writerOptions.writeVaultFileThroughWorker ?? writePapelizBrowserVaultFileThroughWorker
  return async (vaultFileHandle, vaultFileContents) => {
    try {
      if (isWritableStreamOnFileHandle(vaultFileHandle)) {
        await writeVaultFileContentsThroughWritableStream(vaultFileHandle, vaultFileContents)
        return
      }
      const vaultFileBytes =
        typeof vaultFileContents === 'string' ? new TextEncoder().encode(vaultFileContents) : new Uint8Array(await vaultFileContents.arrayBuffer())
      await writeVaultFileThroughWorker(vaultFileHandle, vaultFileBytes)
    } catch (browserVaultWriteError) {
      throw describeBrowserVaultWriteError(browserVaultWriteError)
    }
  }
}
