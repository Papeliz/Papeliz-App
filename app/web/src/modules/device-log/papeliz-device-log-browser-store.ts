import { appendPapelizDeviceLogLineToParts, type PapelizDeviceLogParts } from './papeliz-device-log-lines'

// Papeliz's log in a browser: its own IndexedDB database, so adding it never changes the version of the
// app's main database. Two records, the current part and the older one, each up to 1 MB; a line is added
// in one transaction, so two tabs adding at once both land.

const papelizDeviceLogDatabaseName = 'papeliz-device-log'
const papelizDeviceLogDatabaseVersion = 1
const papelizDeviceLogPartsStoreName = 'papelizDeviceLogParts'
const papelizDeviceLogPartsRecordKey = 'papeliz-device-log-parts'

interface PapelizDeviceLogPartsRecord extends PapelizDeviceLogParts {
  deviceLogPartsRecordKey: string
}

let papelizDeviceLogDatabasePromise: Promise<IDBDatabase> | null = null

export function isPapelizDeviceLogBrowserStoreAvailable(): boolean {
  return typeof indexedDB !== 'undefined'
}

function openPapelizDeviceLogDatabase(): Promise<IDBDatabase> {
  papelizDeviceLogDatabasePromise ??= new Promise<IDBDatabase>((resolveDatabase, rejectDatabase) => {
    const databaseOpenRequest = indexedDB.open(papelizDeviceLogDatabaseName, papelizDeviceLogDatabaseVersion)
    databaseOpenRequest.onupgradeneeded = () => {
      const deviceLogDatabase = databaseOpenRequest.result
      if (!deviceLogDatabase.objectStoreNames.contains(papelizDeviceLogPartsStoreName)) {
        deviceLogDatabase.createObjectStore(papelizDeviceLogPartsStoreName, { keyPath: 'deviceLogPartsRecordKey' })
      }
    }
    databaseOpenRequest.onsuccess = () => {
      const deviceLogDatabase = databaseOpenRequest.result
      deviceLogDatabase.onversionchange = () => {
        deviceLogDatabase.close()
        papelizDeviceLogDatabasePromise = null
      }
      resolveDatabase(deviceLogDatabase)
    }
    databaseOpenRequest.onerror = () => {
      papelizDeviceLogDatabasePromise = null
      rejectDatabase(databaseOpenRequest.error ?? new Error('The device log could not be opened.'))
    }
  })
  return papelizDeviceLogDatabasePromise
}

export async function appendPapelizBrowserDeviceLogLine(deviceLogLine: string): Promise<void> {
  const deviceLogDatabase = await openPapelizDeviceLogDatabase()
  await new Promise<void>((resolveAppend, rejectAppend) => {
    const deviceLogTransaction = deviceLogDatabase.transaction(papelizDeviceLogPartsStoreName, 'readwrite')
    const deviceLogPartsStore = deviceLogTransaction.objectStore(papelizDeviceLogPartsStoreName)
    const readPartsRequest = deviceLogPartsStore.get(papelizDeviceLogPartsRecordKey)
    readPartsRequest.onsuccess = () => {
      const storedDeviceLogParts = readPartsRequest.result as PapelizDeviceLogPartsRecord | undefined
      const appendedDeviceLogParts = appendPapelizDeviceLogLineToParts(
        { currentDeviceLogText: storedDeviceLogParts?.currentDeviceLogText ?? '', olderDeviceLogText: storedDeviceLogParts?.olderDeviceLogText ?? '' },
        deviceLogLine,
      )
      const appendedPartsRecord: PapelizDeviceLogPartsRecord = { deviceLogPartsRecordKey: papelizDeviceLogPartsRecordKey, ...appendedDeviceLogParts }
      deviceLogPartsStore.put(appendedPartsRecord)
    }
    deviceLogTransaction.oncomplete = () => resolveAppend()
    deviceLogTransaction.onerror = () => rejectAppend(deviceLogTransaction.error ?? new Error('A device log line could not be kept.'))
    deviceLogTransaction.onabort = () => rejectAppend(deviceLogTransaction.error ?? new Error('A device log line could not be kept.'))
  })
}

// The whole log, older part first, for the screen that will show or copy it.
export async function readPapelizBrowserDeviceLogText(): Promise<string> {
  const deviceLogDatabase = await openPapelizDeviceLogDatabase()
  const storedDeviceLogParts = await new Promise<PapelizDeviceLogPartsRecord | undefined>((resolveRead, rejectRead) => {
    const readPartsRequest = deviceLogDatabase.transaction(papelizDeviceLogPartsStoreName, 'readonly').objectStore(papelizDeviceLogPartsStoreName).get(papelizDeviceLogPartsRecordKey)
    readPartsRequest.onsuccess = () => resolveRead(readPartsRequest.result as PapelizDeviceLogPartsRecord | undefined)
    readPartsRequest.onerror = () => rejectRead(readPartsRequest.error ?? new Error('The device log could not be read.'))
  })
  return `${storedDeviceLogParts?.olderDeviceLogText ?? ''}${storedDeviceLogParts?.currentDeviceLogText ?? ''}`
}
