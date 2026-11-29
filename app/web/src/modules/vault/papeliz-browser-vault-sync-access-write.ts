// Writing a file through a sync access handle, the only way Safari before 26 writes into the Origin
// Private File System. Only a dedicated worker has these handles
// (papeliz-browser-vault-file-writer-worker.ts). The app's TypeScript setup uses the page's DOM
// types, so the handle is described here by what Papeliz uses. Safari before 16.4 returned promises
// from truncate, flush and close; awaiting each covers both.

export const papelizBrowserVaultSyncAccessSavingSuffix = '.papeliz-saving'
// Largest existing file buffered in memory for fallback rollback when `FileSystemFileHandle.move()`
// is unavailable, preventing large binary attachments from exhausting worker memory.
export const papelizBrowserVaultSyncAccessMaximumRollbackByteLength = 16 * 1024 * 1024

export interface PapelizFileSyncAccessHandle {
  getSize(): number | Promise<number>
  read(readIntoBytes: Uint8Array, readOptions?: { at?: number }): number
  truncate(newFileByteCount: number): void | Promise<void>
  write(writtenBytes: Uint8Array, writeOptions?: { at?: number }): number
  flush(): void | Promise<void>
  close(): void | Promise<void>
}

export interface PapelizFileHandleWithSyncAccess {
  readonly name?: string
  createSyncAccessHandle(): Promise<PapelizFileSyncAccessHandle>
  // Supported in Safari 16.4+, Chrome, and Firefox OPFS for atomic same-directory replacement.
  move?(destinationFileName: string): Promise<void>
}

export interface PapelizSiblingDirectoryHandleForSyncAccessWrite {
  getFileHandle(fileName: string, handleOptions?: { create?: boolean }): Promise<PapelizFileHandleWithSyncAccess>
  removeEntry(entryName: string): Promise<void>
  keys?(): AsyncIterable<string>
}

export interface PapelizSyncAccessWriteOptions {
  parentFolderHandle?: PapelizSiblingDirectoryHandleForSyncAccessWrite
  targetFileName?: string
  maximumInPlaceRollbackByteLength?: number
}

function createRandomSavingTemporaryToken(): string {
  const randomTokenBytes = crypto.getRandomValues(new Uint8Array(8))
  return Array.from(randomTokenBytes, (tokenByte) => tokenByte.toString(16).padStart(2, '0')).join('')
}

async function pickFreeSiblingSavingFileName(
  parentFolderHandle: PapelizSiblingDirectoryHandleForSyncAccessWrite,
  targetFileName: string,
): Promise<string> {
  const lowerCaseTargetFileName = targetFileName.toLowerCase()
  if (typeof parentFolderHandle.keys === 'function') {
    const existingLowerCaseEntryNames = new Set<string>([lowerCaseTargetFileName])
    for await (const existingEntryName of parentFolderHandle.keys()) {
      existingLowerCaseEntryNames.add(existingEntryName.toLowerCase())
    }
    for (let candidateAttempt = 0; candidateAttempt < 64; candidateAttempt += 1) {
      const candidateSavingFileName = `.${createRandomSavingTemporaryToken()}${papelizBrowserVaultSyncAccessSavingSuffix}`
      if (!existingLowerCaseEntryNames.has(candidateSavingFileName.toLowerCase())) return candidateSavingFileName
    }
    throw new DOMException('Could not pick a free temporary saving file name.', 'NoModificationAllowedError')
  }
  for (let candidateAttempt = 0; candidateAttempt < 64; candidateAttempt += 1) {
    const candidateSavingFileName = `.${createRandomSavingTemporaryToken()}${papelizBrowserVaultSyncAccessSavingSuffix}`
    if (candidateSavingFileName.toLowerCase() === lowerCaseTargetFileName) continue
    try {
      await parentFolderHandle.getFileHandle(candidateSavingFileName, { create: false })
    } catch (lookupError) {
      if ((lookupError as { name?: unknown } | null)?.name === 'NotFoundError') return candidateSavingFileName
      throw lookupError
    }
  }
  throw new DOMException('Could not pick a free temporary saving file name.', 'NoModificationAllowedError')
}

async function resolveSiblingWriteLocation(
  vaultFileHandle: PapelizFileHandleWithSyncAccess,
  syncAccessWriteOptions?: PapelizSyncAccessWriteOptions,
): Promise<{ parentFolderHandle: PapelizSiblingDirectoryHandleForSyncAccessWrite; targetFileName: string } | null> {
  if (syncAccessWriteOptions?.parentFolderHandle !== undefined) {
    const targetFileName = syncAccessWriteOptions.targetFileName ?? vaultFileHandle.name
    return typeof targetFileName === 'string' && targetFileName.length > 0
      ? { parentFolderHandle: syncAccessWriteOptions.parentFolderHandle, targetFileName }
      : null
  }
  if (typeof navigator === 'undefined' || typeof navigator.storage?.getDirectory !== 'function') return null
  try {
    const originPrivateFileSystemRoot = await navigator.storage.getDirectory()
    if (typeof originPrivateFileSystemRoot.resolve !== 'function') return null
    const filePathSegments = await originPrivateFileSystemRoot.resolve(vaultFileHandle as unknown as FileSystemHandle)
    if (filePathSegments === null || filePathSegments.length === 0) return null
    const targetFileName = filePathSegments.at(-1)
    if (targetFileName === undefined || targetFileName.length === 0) return null
    let parentFolderHandle: FileSystemDirectoryHandle = originPrivateFileSystemRoot
    for (const parentFolderSegment of filePathSegments.slice(0, -1)) {
      parentFolderHandle = await parentFolderHandle.getDirectoryHandle(parentFolderSegment)
    }
    return {
      parentFolderHandle: parentFolderHandle as unknown as PapelizSiblingDirectoryHandleForSyncAccessWrite,
      targetFileName,
    }
  } catch {
    return null
  }
}

function describeSyncAccessWriteError(caughtError: unknown): string {
  return caughtError instanceof Error ? caughtError.message : String(caughtError)
}

// Replaces the file's contents with `vaultFileBytes`. Whenever `FileSystemFileHandle.move()` and the
// parent directory are available, writes to a sibling `.papeliz-saving` file, flushes, closes, and
// atomically moves it over the target so the live file is never truncated in place. Falls back to
// in-place writes with a size-capped rollback buffer and unswallowed rollback errors only when
// atomic `move()` is unavailable.
export async function writePapelizVaultFileThroughSyncAccessHandle(
  vaultFileHandle: PapelizFileHandleWithSyncAccess,
  vaultFileBytes: Uint8Array,
  syncAccessWriteOptions?: PapelizSyncAccessWriteOptions,
): Promise<void> {
  if (typeof vaultFileHandle.move === 'function') {
    const siblingWriteLocation = await resolveSiblingWriteLocation(vaultFileHandle, syncAccessWriteOptions)
    if (siblingWriteLocation !== null) {
      await writeVaultFileAtomicallyThroughSiblingSavingFile(siblingWriteLocation.parentFolderHandle, siblingWriteLocation.targetFileName, vaultFileBytes)
      return
    }
  }
  await writeVaultFileInPlaceThroughSyncAccessHandle(
    vaultFileHandle,
    vaultFileBytes,
    syncAccessWriteOptions?.maximumInPlaceRollbackByteLength ?? papelizBrowserVaultSyncAccessMaximumRollbackByteLength,
  )
}

async function writeVaultFileAtomicallyThroughSiblingSavingFile(
  parentFolderHandle: PapelizSiblingDirectoryHandleForSyncAccessWrite,
  targetFileName: string,
  vaultFileBytes: Uint8Array,
): Promise<void> {
  const temporarySavingFileName = await pickFreeSiblingSavingFileName(parentFolderHandle, targetFileName)
  let hasCreatedTemporarySavingFile = false
  try {
    const temporarySavingFileHandle = await parentFolderHandle.getFileHandle(temporarySavingFileName, { create: true })
    hasCreatedTemporarySavingFile = true
    if (typeof temporarySavingFileHandle.move !== 'function') {
      throw new DOMException('Atomic file replacement is unavailable on the temporary handle.', 'NotSupportedError')
    }
    const temporarySyncAccessHandle = await temporarySavingFileHandle.createSyncAccessHandle()
    try {
      await replaceVaultFileBytes(temporarySyncAccessHandle, vaultFileBytes)
    } finally {
      await temporarySyncAccessHandle.close()
    }
    await temporarySavingFileHandle.move(targetFileName)
  } catch (atomicWriteError) {
    if (hasCreatedTemporarySavingFile) {
      await parentFolderHandle.removeEntry(temporarySavingFileName).catch(() => undefined)
    }
    throw atomicWriteError
  }
}

async function writeVaultFileInPlaceThroughSyncAccessHandle(
  vaultFileHandle: PapelizFileHandleWithSyncAccess,
  vaultFileBytes: Uint8Array,
  maximumInPlaceRollbackByteLength: number,
): Promise<void> {
  const vaultFileSyncAccessHandle = await vaultFileHandle.createSyncAccessHandle()
  try {
    const previousVaultFileByteLength = await vaultFileSyncAccessHandle.getSize()
    let previousVaultFileBytes: Uint8Array | null = null
    if (previousVaultFileByteLength <= maximumInPlaceRollbackByteLength) {
      const capturedPreviousBytes = new Uint8Array(previousVaultFileByteLength)
      let readByteOffset = 0
      while (readByteOffset < previousVaultFileByteLength) {
        const justReadByteCount = vaultFileSyncAccessHandle.read(capturedPreviousBytes.subarray(readByteOffset), { at: readByteOffset })
        if (justReadByteCount <= 0) break
        readByteOffset += justReadByteCount
      }
      if (readByteOffset === previousVaultFileByteLength) previousVaultFileBytes = capturedPreviousBytes
    }
    try {
      await replaceVaultFileBytes(vaultFileSyncAccessHandle, vaultFileBytes)
    } catch (vaultFileWriteError) {
      if (previousVaultFileBytes !== null) {
        try {
          await replaceVaultFileBytes(vaultFileSyncAccessHandle, previousVaultFileBytes)
        } catch (vaultFileRollbackError) {
          throw new AggregateError(
            [vaultFileWriteError, vaultFileRollbackError],
            `Browser storage write failed and rollback also failed: ${describeSyncAccessWriteError(vaultFileWriteError)}; rollback: ${describeSyncAccessWriteError(vaultFileRollbackError)}`,
            { cause: vaultFileRollbackError },
          )
        }
      }
      throw vaultFileWriteError
    }
  } finally {
    await vaultFileSyncAccessHandle.close()
  }
}

async function replaceVaultFileBytes(vaultFileSyncAccessHandle: PapelizFileSyncAccessHandle, vaultFileBytes: Uint8Array): Promise<void> {
  await vaultFileSyncAccessHandle.truncate(0)
  let writtenByteCount = 0
  while (writtenByteCount < vaultFileBytes.length) {
    const justWrittenByteCount = vaultFileSyncAccessHandle.write(vaultFileBytes.subarray(writtenByteCount), { at: writtenByteCount })
    if (justWrittenByteCount <= 0) throw new DOMException('The file took no more bytes.', 'QuotaExceededError')
    writtenByteCount += justWrittenByteCount
  }
  await vaultFileSyncAccessHandle.flush()
}
