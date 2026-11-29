// A thin typed wrapper over Papeliz's one IndexedDB database. Notes never
// live here: only app data such as the folders the user opened. (A browser vault's notes live in the
// Origin Private File System; only its row in the list of browser vaults is here.)

const papelizBrowserDatabaseName = 'papeliz-browser-database'
const papelizBrowserDatabaseVersion = 7

// The folders the user opened (papeliz-remembered-vault-folders.ts). A row holds a folder handle, or
// in Papeliz for Windows the folder's path, under the same key: rows saved before paths were kept
// carry no kind and read as handles, so the store needed no new version.
export const papelizVaultFolderHandlesStoreName = 'papelizVaultFolderHandles'
export const papelizUserSettingsStoreName = 'papelizUserSettings'
export const papelizAssistantProviderKeysStoreName = 'papelizAssistantProviderKeys'
// Recovery copies of unsaved typing (papeliz-note-recovery-drafts.ts).
export const papelizNoteRecoveryDraftsStoreName = 'papelizNoteRecoveryDrafts'
// The browser vaults kept in this browser (papeliz-browser-vaults.ts).
export const papelizBrowserVaultsStoreName = 'papelizBrowserVaults'
// Each vault's open tabs on this device (papeliz-remembered-note-tabs.ts).
export const papelizWorkspaceLayoutStoreName = 'papelizWorkspaceLayout'
// Recent Files: the .md, .markdown and .txt files opened on their own, by a file handle or a path.
export const papelizRecentSingleFilesStoreName = 'papelizRecentSingleFiles'

export interface PapelizBrowserDatabaseWriteOptions {
  transactionDurability?: IDBTransactionDurability
}

const papelizBrowserDatabaseDefaultBlockedTimeoutMilliseconds = 5_000
let papelizBrowserDatabaseBlockedTimeoutMilliseconds = papelizBrowserDatabaseDefaultBlockedTimeoutMilliseconds
let papelizBrowserDatabasePromise: Promise<IDBDatabase> | null = null

export function usePapelizBrowserDatabaseBlockedTimeoutForTests(blockedTimeoutMilliseconds: number | null): void {
  papelizBrowserDatabaseBlockedTimeoutMilliseconds = blockedTimeoutMilliseconds ?? papelizBrowserDatabaseDefaultBlockedTimeoutMilliseconds
}

export function resetPapelizBrowserDatabaseConnectionForTests(): void {
  papelizBrowserDatabasePromise = null
}

export function isPapelizBrowserDatabaseAvailable(): boolean {
  return typeof indexedDB !== 'undefined'
}

function openPapelizBrowserDatabase(): Promise<IDBDatabase> {
  papelizBrowserDatabasePromise ??= new Promise<IDBDatabase>((resolveDatabase, rejectDatabase) => {
    const databaseOpenRequest = indexedDB.open(papelizBrowserDatabaseName, papelizBrowserDatabaseVersion)
    let isDatabaseOpenSettled = false
    let blockedOpenTimeoutHandle: ReturnType<typeof setTimeout> | null = null

    const clearBlockedOpenTimer = () => {
      if (blockedOpenTimeoutHandle !== null) {
        clearTimeout(blockedOpenTimeoutHandle)
        blockedOpenTimeoutHandle = null
      }
    }

    databaseOpenRequest.onupgradeneeded = () => {
      clearBlockedOpenTimer()
      const papelizBrowserDatabase = databaseOpenRequest.result
      // Each version only adds what is missing and never wipes what is already stored.
      // Version 1: the folders the user opened. Version 2: the user's settings (the theme).
      // Version 3: each assistant provider's base URL, model and API key. Version 4: recovery copies
      // of unsaved typing. Version 5: the list of browser vaults. Version 6: each vault's open tabs.
      // Version 7: the files opened on their own (Recent Files).
      if (!papelizBrowserDatabase.objectStoreNames.contains(papelizVaultFolderHandlesStoreName)) {
        papelizBrowserDatabase.createObjectStore(papelizVaultFolderHandlesStoreName, { keyPath: 'papelizVaultId' })
      }
      if (!papelizBrowserDatabase.objectStoreNames.contains(papelizUserSettingsStoreName)) {
        papelizBrowserDatabase.createObjectStore(papelizUserSettingsStoreName, { keyPath: 'papelizUserSettingName' })
      }
      if (!papelizBrowserDatabase.objectStoreNames.contains(papelizAssistantProviderKeysStoreName)) {
        papelizBrowserDatabase.createObjectStore(papelizAssistantProviderKeysStoreName, { keyPath: 'papelizAssistantProviderId' })
      }
      if (!papelizBrowserDatabase.objectStoreNames.contains(papelizNoteRecoveryDraftsStoreName)) {
        papelizBrowserDatabase.createObjectStore(papelizNoteRecoveryDraftsStoreName, { keyPath: 'noteRecoveryDraftKey' })
      }
      if (!papelizBrowserDatabase.objectStoreNames.contains(papelizBrowserVaultsStoreName)) {
        papelizBrowserDatabase.createObjectStore(papelizBrowserVaultsStoreName, { keyPath: 'papelizVaultId' })
      }
      if (!papelizBrowserDatabase.objectStoreNames.contains(papelizWorkspaceLayoutStoreName)) {
        papelizBrowserDatabase.createObjectStore(papelizWorkspaceLayoutStoreName, { keyPath: 'papelizVaultId' })
      }
      if (!papelizBrowserDatabase.objectStoreNames.contains(papelizRecentSingleFilesStoreName)) {
        papelizBrowserDatabase.createObjectStore(papelizRecentSingleFilesStoreName, { keyPath: 'papelizSingleFileId' })
      }
    }
    databaseOpenRequest.onblocked = () => {
      if (isDatabaseOpenSettled || blockedOpenTimeoutHandle !== null) return
      blockedOpenTimeoutHandle = setTimeout(() => {
        if (isDatabaseOpenSettled) return
        isDatabaseOpenSettled = true
        blockedOpenTimeoutHandle = null
        papelizBrowserDatabasePromise = null
        rejectDatabase(new DOMException('Opening the browser database was blocked by another tab.', 'AbortError'))
      }, papelizBrowserDatabaseBlockedTimeoutMilliseconds)
    }
    databaseOpenRequest.onsuccess = () => {
      clearBlockedOpenTimer()
      const papelizBrowserDatabase = databaseOpenRequest.result
      if (isDatabaseOpenSettled) {
        papelizBrowserDatabase.close()
        return
      }
      isDatabaseOpenSettled = true
      // A newer Papeliz in another tab needs a newer version: let go, so its upgrade isn't blocked
      // until this tab closes.
      papelizBrowserDatabase.onversionchange = () => {
        papelizBrowserDatabase.close()
        papelizBrowserDatabasePromise = null
      }
      resolveDatabase(papelizBrowserDatabase)
    }
    databaseOpenRequest.onerror = () => {
      clearBlockedOpenTimer()
      if (isDatabaseOpenSettled) return
      isDatabaseOpenSettled = true
      papelizBrowserDatabasePromise = null
      rejectDatabase(databaseOpenRequest.error ?? new Error('The browser database could not be opened.'))
    }
  })
  return papelizBrowserDatabasePromise
}

function openPapelizBrowserDatabaseTransaction(
  papelizBrowserDatabase: IDBDatabase,
  objectStoreName: string,
  transactionMode: IDBTransactionMode,
  transactionDurability?: IDBTransactionDurability,
): IDBTransaction {
  if (transactionDurability === undefined) return papelizBrowserDatabase.transaction(objectStoreName, transactionMode)
  try {
    return papelizBrowserDatabase.transaction(objectStoreName, transactionMode, { durability: transactionDurability })
  } catch {
    return papelizBrowserDatabase.transaction(objectStoreName, transactionMode)
  }
}

function waitForDatabaseReadRequest<RequestResult>(
  readTransaction: IDBTransaction,
  databaseRequest: IDBRequest<RequestResult>,
): Promise<RequestResult> {
  return new Promise((resolveRequest, rejectRequest) => {
    let isRequestSettled = false
    const settleReject = (databaseError: unknown) => {
      if (isRequestSettled) return
      isRequestSettled = true
      rejectRequest(databaseError)
    }
    databaseRequest.onsuccess = () => {
      if (isRequestSettled) return
      isRequestSettled = true
      resolveRequest(databaseRequest.result)
    }
    databaseRequest.onerror = () => settleReject(databaseRequest.error ?? new Error('A browser database read failed.'))
    readTransaction.onerror = () => settleReject(readTransaction.error ?? databaseRequest.error ?? new Error('A browser database read transaction failed.'))
    readTransaction.onabort = () => settleReject(readTransaction.error ?? databaseRequest.error ?? new Error('A browser database read transaction was aborted.'))
  })
}

function waitForDatabaseWriteTransaction<RequestResult>(
  writeTransaction: IDBTransaction,
  databaseRequest: IDBRequest<RequestResult>,
): Promise<void> {
  return new Promise((resolveTransaction, rejectTransaction) => {
    let isTransactionSettled = false
    let requestFailureError: unknown = null
    const settleReject = (databaseError: unknown) => {
      if (isTransactionSettled) return
      isTransactionSettled = true
      rejectTransaction(databaseError)
    }
    databaseRequest.onerror = () => {
      requestFailureError = databaseRequest.error ?? new Error('A browser database write failed.')
      settleReject(requestFailureError)
    }
    writeTransaction.oncomplete = () => {
      if (isTransactionSettled) return
      isTransactionSettled = true
      resolveTransaction()
    }
    writeTransaction.onerror = () => settleReject(writeTransaction.error ?? requestFailureError ?? new Error('A browser database write transaction failed.'))
    writeTransaction.onabort = () => settleReject(writeTransaction.error ?? requestFailureError ?? new Error('A browser database write transaction was aborted.'))
  })
}

export async function readPapelizBrowserDatabaseRecord<StoredRecord>(objectStoreName: string, storedRecordKey: IDBValidKey): Promise<StoredRecord | undefined> {
  const papelizBrowserDatabase = await openPapelizBrowserDatabase()
  const readTransaction = openPapelizBrowserDatabaseTransaction(papelizBrowserDatabase, objectStoreName, 'readonly')
  return waitForDatabaseReadRequest(
    readTransaction,
    readTransaction.objectStore(objectStoreName).get(storedRecordKey) as IDBRequest<StoredRecord | undefined>,
  )
}

export async function readAllPapelizBrowserDatabaseRecords<StoredRecord>(objectStoreName: string): Promise<StoredRecord[]> {
  const papelizBrowserDatabase = await openPapelizBrowserDatabase()
  const readTransaction = openPapelizBrowserDatabaseTransaction(papelizBrowserDatabase, objectStoreName, 'readonly')
  return waitForDatabaseReadRequest(
    readTransaction,
    readTransaction.objectStore(objectStoreName).getAll() as IDBRequest<StoredRecord[]>,
  )
}

export async function putPapelizBrowserDatabaseRecord<StoredRecord>(
  objectStoreName: string,
  storedRecord: StoredRecord,
  writeOptions?: PapelizBrowserDatabaseWriteOptions,
): Promise<void> {
  const papelizBrowserDatabase = await openPapelizBrowserDatabase()
  const writeTransaction = openPapelizBrowserDatabaseTransaction(papelizBrowserDatabase, objectStoreName, 'readwrite', writeOptions?.transactionDurability)
  await waitForDatabaseWriteTransaction(writeTransaction, writeTransaction.objectStore(objectStoreName).put(storedRecord))
}

export async function deletePapelizBrowserDatabaseRecord(
  objectStoreName: string,
  storedRecordKey: IDBValidKey,
  writeOptions?: PapelizBrowserDatabaseWriteOptions,
): Promise<void> {
  const papelizBrowserDatabase = await openPapelizBrowserDatabase()
  const writeTransaction = openPapelizBrowserDatabaseTransaction(papelizBrowserDatabase, objectStoreName, 'readwrite', writeOptions?.transactionDurability)
  await waitForDatabaseWriteTransaction(writeTransaction, writeTransaction.objectStore(objectStoreName).delete(storedRecordKey))
}
