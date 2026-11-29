import type { PapelizDesktopPlatform } from '../desktop/papeliz-desktop-platform-contract'
import { openPapelizVaultEncryptionSealedValue, papelizVaultEncryptionSymmetricKeyByteLength, sealPapelizVaultEncryptionValue, toPapelizVaultEncryptionWebCryptoBytes } from './papeliz-vault-encryption-primitives'
import type { PapelizVaultEncryptionKind } from './papeliz-vault-encryption'
import { waitForPapelizDesktopPlatform } from './papeliz-remembered-vault-folders'

// What vault encryption keeps on this device, outside any vault:
//
// - Keep the Key on This Device. On the web, an End-to-end vault's key is sealed (AES-256-GCM) by a key of
//   its own that WebCrypto made non-extractable, and both sit in this browser's IndexedDB: page code can
//   use the sealing key but never read it out, as Sync's device key. Anyone using this browser profile
//   can open the vault. In Papeliz for Windows the key goes to Windows Credential Manager through the
//   desktop platform instead (papeliz-desktop-platform-contract.ts).
// - Each Recent Vaults row's kind, so the start screen shows the End-to-end badge and Unlock before the
//   folder is reached again.
//
// Both live in a database of their own, `papeliz-vault-encryption-database`, so the app's main database
// (papeliz-browser-database.ts) needs no new version for them.

const papelizVaultEncryptionDatabaseName = 'papeliz-vault-encryption-database'
const papelizVaultEncryptionDatabaseVersion = 1
const papelizRememberedVaultEncryptionKeysStoreName = 'papelizRememberedVaultEncryptionKeys'
const papelizRecentVaultEncryptionKindsStoreName = 'papelizRecentVaultEncryptionKinds'
const papelizRememberedVaultKeySealLabel = 'papeliz-vault-encryption-remembered-key-v1'

export interface PapelizRememberedVaultEncryptionKeyRecord {
  papelizEncryptedVaultId: string
  // Non-extractable AES-GCM; IndexedDB keeps the CryptoKey as it is.
  rememberingDeviceKey: CryptoKey
  sealedVaultEncryptionKey: Uint8Array<ArrayBuffer>
}

export interface PapelizRecentVaultEncryptionKindRecord {
  // The Recent Vaults row's own ID (papeliz-remembered-vault-folders.ts, papeliz-browser-vaults.ts).
  papelizVaultId: string
  papelizVaultEncryptionKind: PapelizVaultEncryptionKind
  papelizEncryptedVaultId: string | null
}

// Where the web's records go: IndexedDB in the app, a map in tests.
export interface PapelizVaultEncryptionDeviceRecordStore {
  readRememberedVaultEncryptionKeyRecord(papelizEncryptedVaultId: string): Promise<PapelizRememberedVaultEncryptionKeyRecord | undefined>
  putRememberedVaultEncryptionKeyRecord(rememberedVaultEncryptionKeyRecord: PapelizRememberedVaultEncryptionKeyRecord): Promise<void>
  deleteRememberedVaultEncryptionKeyRecord(papelizEncryptedVaultId: string): Promise<void>
  readAllRecentVaultEncryptionKindRecords(): Promise<PapelizRecentVaultEncryptionKindRecord[]>
  putRecentVaultEncryptionKindRecord(recentVaultEncryptionKindRecord: PapelizRecentVaultEncryptionKindRecord): Promise<void>
  deleteRecentVaultEncryptionKindRecord?(papelizVaultId: string): Promise<void>
}

type PapelizDesktopPlatformWithVaultEncryptionKeyCheck = PapelizDesktopPlatform & {
  hasRememberedDesktopVaultEncryptionKey?: (papelizEncryptedVaultId: string) => Promise<boolean>
}

const papelizVaultEncryptionDatabaseDefaultBlockedTimeoutMilliseconds = 5_000
let papelizVaultEncryptionDatabaseBlockedTimeoutMilliseconds = papelizVaultEncryptionDatabaseDefaultBlockedTimeoutMilliseconds
let papelizVaultEncryptionDatabasePromise: Promise<IDBDatabase> | null = null

export function usePapelizVaultEncryptionDatabaseBlockedTimeoutForTests(blockedTimeoutMilliseconds: number | null): void {
  papelizVaultEncryptionDatabaseBlockedTimeoutMilliseconds =
    blockedTimeoutMilliseconds ?? papelizVaultEncryptionDatabaseDefaultBlockedTimeoutMilliseconds
}

export function resetPapelizVaultEncryptionDatabaseConnectionForTests(): void {
  papelizVaultEncryptionDatabasePromise = null
}

function openPapelizVaultEncryptionDatabase(): Promise<IDBDatabase> {
  papelizVaultEncryptionDatabasePromise ??= new Promise<IDBDatabase>((resolveDatabase, rejectDatabase) => {
    const databaseOpenRequest = indexedDB.open(papelizVaultEncryptionDatabaseName, papelizVaultEncryptionDatabaseVersion)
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
      const vaultEncryptionDatabase = databaseOpenRequest.result
      // Each version only adds what is missing. Version 1: remembered keys and the rows' kinds.
      if (!vaultEncryptionDatabase.objectStoreNames.contains(papelizRememberedVaultEncryptionKeysStoreName)) {
        vaultEncryptionDatabase.createObjectStore(papelizRememberedVaultEncryptionKeysStoreName, { keyPath: 'papelizEncryptedVaultId' })
      }
      if (!vaultEncryptionDatabase.objectStoreNames.contains(papelizRecentVaultEncryptionKindsStoreName)) {
        vaultEncryptionDatabase.createObjectStore(papelizRecentVaultEncryptionKindsStoreName, { keyPath: 'papelizVaultId' })
      }
    }
    databaseOpenRequest.onblocked = () => {
      if (isDatabaseOpenSettled || blockedOpenTimeoutHandle !== null) return
      blockedOpenTimeoutHandle = setTimeout(() => {
        if (isDatabaseOpenSettled) return
        isDatabaseOpenSettled = true
        blockedOpenTimeoutHandle = null
        papelizVaultEncryptionDatabasePromise = null
        rejectDatabase(new DOMException('Opening the vault encryption database was blocked by another tab.', 'AbortError'))
      }, papelizVaultEncryptionDatabaseBlockedTimeoutMilliseconds)
    }
    databaseOpenRequest.onsuccess = () => {
      clearBlockedOpenTimer()
      const vaultEncryptionDatabase = databaseOpenRequest.result
      if (isDatabaseOpenSettled) {
        vaultEncryptionDatabase.close()
        return
      }
      isDatabaseOpenSettled = true
      vaultEncryptionDatabase.onversionchange = () => {
        vaultEncryptionDatabase.close()
        papelizVaultEncryptionDatabasePromise = null
      }
      resolveDatabase(vaultEncryptionDatabase)
    }
    databaseOpenRequest.onerror = () => {
      clearBlockedOpenTimer()
      if (isDatabaseOpenSettled) return
      isDatabaseOpenSettled = true
      papelizVaultEncryptionDatabasePromise = null
      rejectDatabase(databaseOpenRequest.error ?? new Error('The vault encryption database could not be opened.'))
    }
  })
  return papelizVaultEncryptionDatabasePromise
}

function openVaultEncryptionDatabaseTransaction(
  vaultEncryptionDatabase: IDBDatabase,
  objectStoreName: string,
  transactionMode: IDBTransactionMode,
  transactionDurability?: IDBTransactionDurability,
): IDBTransaction {
  if (transactionDurability === undefined) return vaultEncryptionDatabase.transaction(objectStoreName, transactionMode)
  try {
    return vaultEncryptionDatabase.transaction(objectStoreName, transactionMode, { durability: transactionDurability })
  } catch {
    return vaultEncryptionDatabase.transaction(objectStoreName, transactionMode)
  }
}

async function runPapelizVaultEncryptionDatabaseReadRequest<RequestResult>(
  objectStoreName: string,
  makeDatabaseRequest: (objectStore: IDBObjectStore) => IDBRequest<RequestResult>,
): Promise<RequestResult> {
  const vaultEncryptionDatabase = await openPapelizVaultEncryptionDatabase()
  const readTransaction = openVaultEncryptionDatabaseTransaction(vaultEncryptionDatabase, objectStoreName, 'readonly')
  const databaseRequest = makeDatabaseRequest(readTransaction.objectStore(objectStoreName))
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
    databaseRequest.onerror = () => settleReject(databaseRequest.error ?? new Error('A vault encryption database read failed.'))
    readTransaction.onerror = () => settleReject(readTransaction.error ?? databaseRequest.error ?? new Error('A vault encryption database read transaction failed.'))
    readTransaction.onabort = () => settleReject(readTransaction.error ?? databaseRequest.error ?? new Error('A vault encryption database read transaction was aborted.'))
  })
}

async function runPapelizVaultEncryptionDatabaseWriteTransaction<RequestResult>(
  objectStoreName: string,
  makeDatabaseRequest: (objectStore: IDBObjectStore) => IDBRequest<RequestResult>,
  transactionDurability?: IDBTransactionDurability,
): Promise<void> {
  const vaultEncryptionDatabase = await openPapelizVaultEncryptionDatabase()
  const writeTransaction = openVaultEncryptionDatabaseTransaction(vaultEncryptionDatabase, objectStoreName, 'readwrite', transactionDurability)
  const databaseRequest = makeDatabaseRequest(writeTransaction.objectStore(objectStoreName))
  return new Promise((resolveTransaction, rejectTransaction) => {
    let isTransactionSettled = false
    let requestFailureError: unknown = null
    const settleReject = (databaseError: unknown) => {
      if (isTransactionSettled) return
      isTransactionSettled = true
      rejectTransaction(databaseError)
    }
    databaseRequest.onerror = () => {
      requestFailureError = databaseRequest.error ?? new Error('A vault encryption database write failed.')
      settleReject(requestFailureError)
    }
    writeTransaction.oncomplete = () => {
      if (isTransactionSettled) return
      isTransactionSettled = true
      resolveTransaction()
    }
    writeTransaction.onerror = () => settleReject(writeTransaction.error ?? requestFailureError ?? new Error('A vault encryption database write transaction failed.'))
    writeTransaction.onabort = () => settleReject(writeTransaction.error ?? requestFailureError ?? new Error('A vault encryption database write transaction was aborted.'))
  })
}

const papelizIndexedDbVaultEncryptionDeviceRecordStore: PapelizVaultEncryptionDeviceRecordStore = {
  readRememberedVaultEncryptionKeyRecord: (papelizEncryptedVaultId) =>
    runPapelizVaultEncryptionDatabaseReadRequest(papelizRememberedVaultEncryptionKeysStoreName, (objectStore) =>
      objectStore.get(papelizEncryptedVaultId) as IDBRequest<PapelizRememberedVaultEncryptionKeyRecord | undefined>,
    ),
  putRememberedVaultEncryptionKeyRecord: (rememberedVaultEncryptionKeyRecord) =>
    runPapelizVaultEncryptionDatabaseWriteTransaction(
      papelizRememberedVaultEncryptionKeysStoreName,
      (objectStore) => objectStore.put(rememberedVaultEncryptionKeyRecord),
      'strict',
    ),
  deleteRememberedVaultEncryptionKeyRecord: (papelizEncryptedVaultId) =>
    runPapelizVaultEncryptionDatabaseWriteTransaction(
      papelizRememberedVaultEncryptionKeysStoreName,
      (objectStore) => objectStore.delete(papelizEncryptedVaultId),
      'strict',
    ),
  readAllRecentVaultEncryptionKindRecords: () =>
    runPapelizVaultEncryptionDatabaseReadRequest(
      papelizRecentVaultEncryptionKindsStoreName,
      (objectStore) => objectStore.getAll() as IDBRequest<PapelizRecentVaultEncryptionKindRecord[]>,
    ),
  putRecentVaultEncryptionKindRecord: (recentVaultEncryptionKindRecord) =>
    runPapelizVaultEncryptionDatabaseWriteTransaction(papelizRecentVaultEncryptionKindsStoreName, (objectStore) => objectStore.put(recentVaultEncryptionKindRecord)),
  deleteRecentVaultEncryptionKindRecord: (papelizVaultId) =>
    runPapelizVaultEncryptionDatabaseWriteTransaction(papelizRecentVaultEncryptionKindsStoreName, (objectStore) => objectStore.delete(papelizVaultId)),
}

// Tests give a store of their own, and say whether a desktop platform is there.
let papelizVaultEncryptionDeviceRecordStoreForTests: PapelizVaultEncryptionDeviceRecordStore | null = null
let papelizVaultEncryptionDesktopPlatformForTests: PapelizDesktopPlatform | null | undefined

export function usePapelizVaultEncryptionDeviceStoreForTests(
  deviceRecordStoreForTests: PapelizVaultEncryptionDeviceRecordStore | null,
  desktopPlatformForTests?: PapelizDesktopPlatform | null,
): void {
  papelizVaultEncryptionDeviceRecordStoreForTests = deviceRecordStoreForTests
  papelizVaultEncryptionDesktopPlatformForTests = desktopPlatformForTests
}

// The eye previewer's stand-in (development builds only): while it holds a state, every remembered key and every
// row's kind is kept in this map instead, so a preview never reaches this browser's database or Windows Credential
// Manager. Let go, the map is dropped with whatever the previews put in it.
let papelizVaultEncryptionDeviceRecordStoreHeldInMemory: PapelizVaultEncryptionDeviceRecordStore | null = null

function createPapelizInMemoryVaultEncryptionDeviceRecordStore(): PapelizVaultEncryptionDeviceRecordStore {
  const rememberedKeyRecordsByEncryptedVaultId = new Map<string, PapelizRememberedVaultEncryptionKeyRecord>()
  const recentVaultKindRecordsByVaultId = new Map<string, PapelizRecentVaultEncryptionKindRecord>()
  return {
    readRememberedVaultEncryptionKeyRecord: async (papelizEncryptedVaultId) => rememberedKeyRecordsByEncryptedVaultId.get(papelizEncryptedVaultId),
    putRememberedVaultEncryptionKeyRecord: async (rememberedKeyRecord) => {
      rememberedKeyRecordsByEncryptedVaultId.set(rememberedKeyRecord.papelizEncryptedVaultId, rememberedKeyRecord)
    },
    deleteRememberedVaultEncryptionKeyRecord: async (papelizEncryptedVaultId) => {
      rememberedKeyRecordsByEncryptedVaultId.delete(papelizEncryptedVaultId)
    },
    readAllRecentVaultEncryptionKindRecords: async () => [...recentVaultKindRecordsByVaultId.values()],
    putRecentVaultEncryptionKindRecord: async (recentVaultKindRecord) => {
      recentVaultKindRecordsByVaultId.set(recentVaultKindRecord.papelizVaultId, recentVaultKindRecord)
    },
    deleteRecentVaultEncryptionKindRecord: async (papelizVaultId) => {
      recentVaultKindRecordsByVaultId.delete(papelizVaultId)
    },
  }
}

// Called by the eye previewer's session as a state is held (true) and once every previewer is Live again (false).
export function holdPapelizVaultEncryptionDeviceStoreInMemoryForPreview(isHeldInMemory: boolean): void {
  if (isHeldInMemory) papelizVaultEncryptionDeviceRecordStoreHeldInMemory ??= createPapelizInMemoryVaultEncryptionDeviceRecordStore()
  else papelizVaultEncryptionDeviceRecordStoreHeldInMemory = null
}

function readPapelizVaultEncryptionDeviceRecordStore(): PapelizVaultEncryptionDeviceRecordStore | null {
  if (papelizVaultEncryptionDeviceRecordStoreHeldInMemory !== null) return papelizVaultEncryptionDeviceRecordStoreHeldInMemory
  if (papelizVaultEncryptionDeviceRecordStoreForTests !== null) return papelizVaultEncryptionDeviceRecordStoreForTests
  return typeof indexedDB === 'undefined' ? null : papelizIndexedDbVaultEncryptionDeviceRecordStore
}

async function readPapelizVaultEncryptionDesktopPlatform(): Promise<PapelizDesktopPlatform | null> {
  if (papelizVaultEncryptionDeviceRecordStoreHeldInMemory !== null) return null
  if (papelizVaultEncryptionDesktopPlatformForTests !== undefined) return papelizVaultEncryptionDesktopPlatformForTests
  if (papelizVaultEncryptionDeviceRecordStoreForTests !== null) return null
  return waitForPapelizDesktopPlatform()
}

// Remembered keys ------------------------------------------------------------------------------------------

function buildRememberedVaultKeySealAssociatedDataFields(papelizEncryptedVaultId: string): string[] {
  return [papelizRememberedVaultKeySealLabel, papelizEncryptedVaultId]
}

// Throws when this device can keep no keys.
export async function rememberPapelizVaultEncryptionKeyBytes(papelizEncryptedVaultId: string, vaultEncryptionKeyBytes: Uint8Array): Promise<void> {
  const papelizDesktopPlatform = await readPapelizVaultEncryptionDesktopPlatform()
  if (papelizDesktopPlatform !== null) {
    await papelizDesktopPlatform.rememberDesktopVaultEncryptionKey(papelizEncryptedVaultId, vaultEncryptionKeyBytes)
    return
  }
  const deviceRecordStore = readPapelizVaultEncryptionDeviceRecordStore()
  if (deviceRecordStore === null) throw new Error('This browser keeps no storage')
  const rememberingDeviceKey = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
  if ('privateKey' in rememberingDeviceKey) throw new Error('AES-GCM made a key pair')
  await deviceRecordStore.putRememberedVaultEncryptionKeyRecord({
    papelizEncryptedVaultId,
    rememberingDeviceKey,
    sealedVaultEncryptionKey: await sealPapelizVaultEncryptionValue(
      rememberingDeviceKey,
      vaultEncryptionKeyBytes,
      buildRememberedVaultKeySealAssociatedDataFields(papelizEncryptedVaultId),
    ),
  })
}

// The remembered key's 32 bytes, or null when none is kept (or the one kept no longer opens: it is
// then forgotten).
export async function readRememberedPapelizVaultEncryptionKeyBytes(papelizEncryptedVaultId: string): Promise<Uint8Array<ArrayBuffer> | null> {
  const papelizDesktopPlatform = await readPapelizVaultEncryptionDesktopPlatform()
  if (papelizDesktopPlatform !== null) {
    const rememberedDesktopKeyBytes = await papelizDesktopPlatform.readRememberedDesktopVaultEncryptionKey(papelizEncryptedVaultId)
    if (rememberedDesktopKeyBytes === null) return null
    if (rememberedDesktopKeyBytes.length !== papelizVaultEncryptionSymmetricKeyByteLength) {
      await papelizDesktopPlatform.forgetRememberedDesktopVaultEncryptionKey(papelizEncryptedVaultId)
      return null
    }
    return toPapelizVaultEncryptionWebCryptoBytes(rememberedDesktopKeyBytes)
  }
  const deviceRecordStore = readPapelizVaultEncryptionDeviceRecordStore()
  if (deviceRecordStore === null) return null
  const rememberedKeyRecord = await deviceRecordStore.readRememberedVaultEncryptionKeyRecord(papelizEncryptedVaultId)
  if (rememberedKeyRecord === undefined) return null
  try {
    const vaultEncryptionKeyBytes = await openPapelizVaultEncryptionSealedValue(
      rememberedKeyRecord.rememberingDeviceKey,
      rememberedKeyRecord.sealedVaultEncryptionKey,
      buildRememberedVaultKeySealAssociatedDataFields(papelizEncryptedVaultId),
    )
    if (vaultEncryptionKeyBytes.length !== papelizVaultEncryptionSymmetricKeyByteLength) throw new Error('A vault key is 32 bytes')
    return vaultEncryptionKeyBytes
  } catch {
    await deviceRecordStore.deleteRememberedVaultEncryptionKeyRecord(papelizEncryptedVaultId)
    return null
  }
}

export async function forgetRememberedPapelizVaultEncryptionKey(papelizEncryptedVaultId: string): Promise<void> {
  const papelizDesktopPlatform = await readPapelizVaultEncryptionDesktopPlatform()
  if (papelizDesktopPlatform !== null) {
    if (typeof papelizDesktopPlatform.forgetRememberedDesktopVaultEncryptionKey === 'function') {
      await papelizDesktopPlatform.forgetRememberedDesktopVaultEncryptionKey(papelizEncryptedVaultId)
    }
    return
  }
  await readPapelizVaultEncryptionDeviceRecordStore()?.deleteRememberedVaultEncryptionKeyRecord(papelizEncryptedVaultId)
}

export async function isPapelizVaultEncryptionKeyRemembered(papelizEncryptedVaultId: string): Promise<boolean> {
  const papelizDesktopPlatform = await readPapelizVaultEncryptionDesktopPlatform()
  if (papelizDesktopPlatform !== null) {
    const desktopPlatformWithKeyCheck: PapelizDesktopPlatformWithVaultEncryptionKeyCheck = papelizDesktopPlatform
    if (typeof desktopPlatformWithKeyCheck.hasRememberedDesktopVaultEncryptionKey === 'function') {
      return desktopPlatformWithKeyCheck.hasRememberedDesktopVaultEncryptionKey(papelizEncryptedVaultId)
    }
    if (typeof papelizDesktopPlatform.readRememberedDesktopVaultEncryptionKey !== 'function') return false
    const rememberedDesktopKeyBytes = await papelizDesktopPlatform.readRememberedDesktopVaultEncryptionKey(papelizEncryptedVaultId)
    if (rememberedDesktopKeyBytes === null) return false
    try {
      return rememberedDesktopKeyBytes.length === papelizVaultEncryptionSymmetricKeyByteLength
    } finally {
      rememberedDesktopKeyBytes.fill(0)
    }
  }
  const deviceRecordStore = readPapelizVaultEncryptionDeviceRecordStore()
  return deviceRecordStore === null ? false : (await deviceRecordStore.readRememberedVaultEncryptionKeyRecord(papelizEncryptedVaultId)) !== undefined
}

// Recent Vaults' kinds ---------------------------------------------------------------------------------------

// Keeps a row's kind as the vault was just found. Never fails: a row without it reads as Standard.
export async function recordPapelizRecentVaultEncryptionKind(recentVaultEncryptionKindRecord: PapelizRecentVaultEncryptionKindRecord): Promise<void> {
  try {
    await readPapelizVaultEncryptionDeviceRecordStore()?.putRecentVaultEncryptionKindRecord(recentVaultEncryptionKindRecord)
  } catch {
    // The start screen's badge waits for the next open.
  }
}

export async function deletePapelizRecentVaultEncryptionKindRecord(papelizVaultId: string): Promise<void> {
  try {
    await readPapelizVaultEncryptionDeviceRecordStore()?.deleteRecentVaultEncryptionKindRecord?.(papelizVaultId)
  } catch {
    // Ignore storage unavailability when clearing a deleted vault's cached kind row.
  }
}

// Removes a deleted vault's remembered encryption key (if any) and cached recent-kind row.
export async function forgetPapelizVaultEncryptionDeviceRecordsForDeletedVault(
  papelizVaultId: string,
  knownPapelizEncryptedVaultId: string | null = null,
): Promise<void> {
  const encryptedVaultIdsToForget = new Set<string>()
  if (knownPapelizEncryptedVaultId !== null && knownPapelizEncryptedVaultId.length > 0) {
    encryptedVaultIdsToForget.add(knownPapelizEncryptedVaultId)
  }
  const recentVaultEncryptionKindRecord = (await readPapelizRecentVaultEncryptionKindRecords()).get(papelizVaultId)
  if (recentVaultEncryptionKindRecord?.papelizEncryptedVaultId !== null && recentVaultEncryptionKindRecord?.papelizEncryptedVaultId !== undefined) {
    encryptedVaultIdsToForget.add(recentVaultEncryptionKindRecord.papelizEncryptedVaultId)
  }
  for (const papelizEncryptedVaultId of encryptedVaultIdsToForget) {
    await forgetRememberedPapelizVaultEncryptionKey(papelizEncryptedVaultId).catch(() => undefined)
  }
  await deletePapelizRecentVaultEncryptionKindRecord(papelizVaultId)
}

export async function readPapelizRecentVaultEncryptionKindRecords(): Promise<Map<string, PapelizRecentVaultEncryptionKindRecord>> {
  try {
    const recentVaultEncryptionKindRecords = (await readPapelizVaultEncryptionDeviceRecordStore()?.readAllRecentVaultEncryptionKindRecords()) ?? []
    return new Map(recentVaultEncryptionKindRecords.map((kindRecord) => [kindRecord.papelizVaultId, kindRecord]))
  } catch {
    return new Map()
  }
}
