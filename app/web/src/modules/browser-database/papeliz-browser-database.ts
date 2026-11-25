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

let papelizBrowserDatabasePromise: Promise<IDBDatabase> | null = null

export function isPapelizBrowserDatabaseAvailable(): boolean {
  return typeof indexedDB !== 'undefined'
}

function openPapelizBrowserDatabase(): Promise<IDBDatabase> {
  papelizBrowserDatabasePromise ??= new Promise<IDBDatabase>((resolveDatabase, rejectDatabase) => {
    const databaseOpenRequest = indexedDB.open(papelizBrowserDatabaseName, papelizBrowserDatabaseVersion)
    databaseOpenRequest.onupgradeneeded = () => {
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
    databaseOpenRequest.onsuccess = () => {
      const papelizBrowserDatabase = databaseOpenRequest.result
      // A newer Papeliz in another tab needs a newer version: let go, so its upgrade isn't blocked
      // until this tab closes.
      papelizBrowserDatabase.onversionchange = () => {
        papelizBrowserDatabase.close()
        papelizBrowserDatabasePromise = null
      }
      resolveDatabase(papelizBrowserDatabase)
    }
    databaseOpenRequest.onerror = () => {
      papelizBrowserDatabasePromise = null
      rejectDatabase(databaseOpenRequest.error ?? new Error('The browser database could not be opened.'))
    }
  })
  return papelizBrowserDatabasePromise
}

function waitForDatabaseRequest<RequestResult>(databaseRequest: IDBRequest<RequestResult>): Promise<RequestResult> {
  return new Promise((resolveRequest, rejectRequest) => {
    databaseRequest.onsuccess = () => resolveRequest(databaseRequest.result)
    databaseRequest.onerror = () => rejectRequest(databaseRequest.error ?? new Error('A browser database request failed.'))
  })
}

export async function readPapelizBrowserDatabaseRecord<StoredRecord>(objectStoreName: string, storedRecordKey: IDBValidKey): Promise<StoredRecord | undefined> {
  const papelizBrowserDatabase = await openPapelizBrowserDatabase()
  const readTransaction = papelizBrowserDatabase.transaction(objectStoreName, 'readonly')
  return waitForDatabaseRequest(readTransaction.objectStore(objectStoreName).get(storedRecordKey) as IDBRequest<StoredRecord | undefined>)
}

export async function readAllPapelizBrowserDatabaseRecords<StoredRecord>(objectStoreName: string): Promise<StoredRecord[]> {
  const papelizBrowserDatabase = await openPapelizBrowserDatabase()
  const readTransaction = papelizBrowserDatabase.transaction(objectStoreName, 'readonly')
  return waitForDatabaseRequest(readTransaction.objectStore(objectStoreName).getAll() as IDBRequest<StoredRecord[]>)
}

export async function putPapelizBrowserDatabaseRecord<StoredRecord>(objectStoreName: string, storedRecord: StoredRecord): Promise<void> {
  const papelizBrowserDatabase = await openPapelizBrowserDatabase()
  const writeTransaction = papelizBrowserDatabase.transaction(objectStoreName, 'readwrite')
  await waitForDatabaseRequest(writeTransaction.objectStore(objectStoreName).put(storedRecord))
}

export async function deletePapelizBrowserDatabaseRecord(objectStoreName: string, storedRecordKey: IDBValidKey): Promise<void> {
  const papelizBrowserDatabase = await openPapelizBrowserDatabase()
  const writeTransaction = papelizBrowserDatabase.transaction(objectStoreName, 'readwrite')
  await waitForDatabaseRequest(writeTransaction.objectStore(objectStoreName).delete(storedRecordKey))
}
