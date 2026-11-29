import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  deletePapelizBrowserDatabaseRecord,
  papelizNoteRecoveryDraftsStoreName,
  putPapelizBrowserDatabaseRecord,
  resetPapelizBrowserDatabaseConnectionForTests,
  usePapelizBrowserDatabaseBlockedTimeoutForTests,
} from './papeliz-browser-database'
import {
  forgetRememberedPapelizVaultEncryptionKey,
  rememberPapelizVaultEncryptionKeyBytes,
  resetPapelizVaultEncryptionDatabaseConnectionForTests,
  usePapelizVaultEncryptionDatabaseBlockedTimeoutForTests,
  usePapelizVaultEncryptionDeviceStoreForTests,
} from '../vault/papeliz-vault-encryption-device-store'
import { deletePapelizNoteRecoveryDraft, writePapelizNoteRecoveryDraft } from '../workspace/papeliz-note-recovery-drafts'

interface FakeIndexedDbWriteRecord {
  objectStoreName: string
  transactionMode: IDBTransactionMode
  transactionOptions: IDBTransactionOptions | undefined
  request: {
    result: unknown
    error: DOMException | null
    onsuccess: (() => void) | null
    onerror: (() => void) | null
  }
  transaction: {
    error: DOMException | null
    oncomplete: (() => void) | null
    onerror: (() => void) | null
    onabort: (() => void) | null
  }
}

function createFakeIndexedDbEnvironment(options: { throwOnTransactionOptions?: boolean } = {}) {
  const capturedTransactions: FakeIndexedDbWriteRecord[] = []
  const openedDatabases: Array<{ closed: boolean; onversionchange: (() => void) | null }> = []
  const openRequests: Array<{
    databaseName: string
    result: IDBDatabase
    error: DOMException | null
    onupgradeneeded: (() => void) | null
    onblocked: (() => void) | null
    onsuccess: (() => void) | null
    onerror: (() => void) | null
  }> = []

  const fakeIndexedDb = {
    open(databaseName: string) {
      const databaseState = { closed: false, onversionchange: null as (() => void) | null }
      openedDatabases.push(databaseState)
      const fakeDatabase = {
        objectStoreNames: { contains: () => true },
        createObjectStore: () => undefined,
        close: () => {
          databaseState.closed = true
        },
        get onversionchange() {
          return databaseState.onversionchange
        },
        set onversionchange(listener: (() => void) | null) {
          databaseState.onversionchange = listener
        },
        transaction(objectStoreName: string, transactionMode: IDBTransactionMode, transactionOptions?: IDBTransactionOptions) {
          if (options.throwOnTransactionOptions === true && transactionOptions !== undefined) {
            throw new TypeError('Transaction options not supported')
          }
          const fakeRequest = {
            result: undefined as unknown,
            error: null as DOMException | null,
            onsuccess: null as (() => void) | null,
            onerror: null as (() => void) | null,
          }
          const fakeTransaction = {
            error: null as DOMException | null,
            oncomplete: null as (() => void) | null,
            onerror: null as (() => void) | null,
            onabort: null as (() => void) | null,
            objectStore: () => ({
              put: () => fakeRequest,
              delete: () => fakeRequest,
              get: () => fakeRequest,
              getAll: () => fakeRequest,
            }),
          }
          capturedTransactions.push({
            objectStoreName,
            transactionMode,
            transactionOptions,
            request: fakeRequest,
            transaction: fakeTransaction,
          })
          return fakeTransaction
        },
      } as unknown as IDBDatabase

      const fakeOpenRequest = {
        databaseName,
        result: fakeDatabase,
        error: null as DOMException | null,
        onupgradeneeded: null as (() => void) | null,
        onblocked: null as (() => void) | null,
        onsuccess: null as (() => void) | null,
        onerror: null as (() => void) | null,
      }
      openRequests.push(fakeOpenRequest)
      return fakeOpenRequest
    },
  }

  return { fakeIndexedDb, capturedTransactions, openRequests, openedDatabases }
}

const originalIndexedDb = globalThis.indexedDB

afterEach(() => {
  Object.defineProperty(globalThis, 'indexedDB', { value: originalIndexedDb, configurable: true, writable: true })
  usePapelizBrowserDatabaseBlockedTimeoutForTests(null)
  resetPapelizBrowserDatabaseConnectionForTests()
  usePapelizVaultEncryptionDatabaseBlockedTimeoutForTests(null)
  resetPapelizVaultEncryptionDatabaseConnectionForTests()
  usePapelizVaultEncryptionDeviceStoreForTests(null)
})

function installFakeIndexedDb(fakeIndexedDb: unknown): void {
  Object.defineProperty(globalThis, 'indexedDB', { value: fakeIndexedDb, configurable: true, writable: true })
}

describe('IndexedDB transaction durability and onblocked handling', () => {
  it('resolves put/delete only on transaction.oncomplete and rejects if the transaction aborts after request.onsuccess', async () => {
    const fakeEnvironment = createFakeIndexedDbEnvironment()
    installFakeIndexedDb(fakeEnvironment.fakeIndexedDb)

    let putResolved = false
    const putPromise = putPapelizBrowserDatabaseRecord(
      papelizNoteRecoveryDraftsStoreName,
      { noteRecoveryDraftKey: 'v1\nInbox.md' },
      { transactionDurability: 'strict' },
    ).then(() => {
      putResolved = true
    })
    fakeEnvironment.openRequests[0]!.onsuccess?.()
    await vi.waitFor(() => expect(fakeEnvironment.capturedTransactions).toHaveLength(1))
    const putTx = fakeEnvironment.capturedTransactions[0]!
    expect(putTx.transactionOptions).toEqual({ durability: 'strict' })

    // Firing request.onsuccess alone must not resolve before disk commit (transaction.oncomplete).
    putTx.request.onsuccess?.()
    await new Promise((resolveWait) => setTimeout(resolveWait, 15))
    expect(putResolved).toBe(false)

    putTx.transaction.oncomplete?.()
    await putPromise
    expect(putResolved).toBe(true)

    // If the transaction aborts after request.onsuccess, the mutation must reject.
    const abortingDeletePromise = deletePapelizBrowserDatabaseRecord(papelizNoteRecoveryDraftsStoreName, 'v1\nInbox.md', {
      transactionDurability: 'strict',
    })
    await vi.waitFor(() => expect(fakeEnvironment.capturedTransactions).toHaveLength(2))
    const deleteTx = fakeEnvironment.capturedTransactions[1]!
    deleteTx.request.onsuccess?.()
    deleteTx.transaction.error = new DOMException('Quota exceeded at commit', 'QuotaExceededError')
    deleteTx.transaction.onabort?.()
    await expect(abortingDeletePromise).rejects.toThrow('Quota exceeded at commit')
  })

  it('passes strict durability for recovery drafts and falls back cleanly when a mock rejects transaction options', async () => {
    const strictEnvironment = createFakeIndexedDbEnvironment()
    installFakeIndexedDb(strictEnvironment.fakeIndexedDb)

    const writePromise = writePapelizNoteRecoveryDraft('vault-1', 'Inbox.md', 'draft', 'base')
    strictEnvironment.openRequests[0]!.onsuccess?.()
    await vi.waitFor(() => expect(strictEnvironment.capturedTransactions).toHaveLength(1))
    expect(strictEnvironment.capturedTransactions[0]!.transactionOptions).toEqual({ durability: 'strict' })
    strictEnvironment.capturedTransactions[0]!.transaction.oncomplete?.()
    await writePromise

    const deletePromise = deletePapelizNoteRecoveryDraft('vault-1', 'Inbox.md')
    await vi.waitFor(() => expect(strictEnvironment.capturedTransactions).toHaveLength(2))
    expect(strictEnvironment.capturedTransactions[1]!.transactionOptions).toEqual({ durability: 'strict' })
    strictEnvironment.capturedTransactions[1]!.transaction.oncomplete?.()
    await deletePromise

    resetPapelizBrowserDatabaseConnectionForTests()
    const fallbackEnvironment = createFakeIndexedDbEnvironment({ throwOnTransactionOptions: true })
    installFakeIndexedDb(fallbackEnvironment.fakeIndexedDb)
    const fallbackWritePromise = writePapelizNoteRecoveryDraft('vault-1', 'Inbox.md', 'draft', 'base')
    fallbackEnvironment.openRequests[0]!.onsuccess?.()
    await vi.waitFor(() => expect(fallbackEnvironment.capturedTransactions).toHaveLength(1))
    expect(fallbackEnvironment.capturedTransactions[0]!.transactionOptions).toBeUndefined()
    fallbackEnvironment.capturedTransactions[0]!.transaction.oncomplete?.()
    await fallbackWritePromise
  })

  it('uses strict durability and waits for transaction.oncomplete for remembered vault encryption keys', async () => {
    const fakeEnvironment = createFakeIndexedDbEnvironment()
    installFakeIndexedDb(fakeEnvironment.fakeIndexedDb)
    usePapelizVaultEncryptionDeviceStoreForTests(null, null)

    let rememberSettled = false
    const rememberPromise = rememberPapelizVaultEncryptionKeyBytes('pzvault_abcdefghijklmnopqrstuvwxyz', new Uint8Array(32).fill(5)).then(() => {
      rememberSettled = true
    })
    await vi.waitFor(() => expect(fakeEnvironment.openRequests).toHaveLength(1))
    fakeEnvironment.openRequests[0]!.onsuccess?.()
    await vi.waitFor(() => expect(fakeEnvironment.capturedTransactions).toHaveLength(1))
    const rememberTx = fakeEnvironment.capturedTransactions[0]!
    expect(rememberTx.transactionOptions).toEqual({ durability: 'strict' })
    rememberTx.request.onsuccess?.()
    await new Promise((resolveWait) => setTimeout(resolveWait, 15))
    expect(rememberSettled).toBe(false)
    rememberTx.transaction.oncomplete?.()
    await rememberPromise
    expect(rememberSettled).toBe(true)

    const forgetPromise = forgetRememberedPapelizVaultEncryptionKey('pzvault_abcdefghijklmnopqrstuvwxyz')
    await vi.waitFor(() => expect(fakeEnvironment.capturedTransactions).toHaveLength(2))
    const forgetTx = fakeEnvironment.capturedTransactions[1]!
    expect(forgetTx.transactionOptions).toEqual({ durability: 'strict' })
    forgetTx.request.onsuccess?.()
    forgetTx.transaction.error = new DOMException('Commit aborted', 'AbortError')
    forgetTx.transaction.onabort?.()
    await expect(forgetPromise).rejects.toThrow('Commit aborted')
  })

  it('rejects cleanly when opening the browser database or vault encryption database stays blocked and closes late connections', async () => {
    const mainDbEnvironment = createFakeIndexedDbEnvironment()
    installFakeIndexedDb(mainDbEnvironment.fakeIndexedDb)
    usePapelizBrowserDatabaseBlockedTimeoutForTests(20)

    const blockedMainWrite = putPapelizBrowserDatabaseRecord(papelizNoteRecoveryDraftsStoreName, { noteRecoveryDraftKey: 'v1\nA.md' })
    mainDbEnvironment.openRequests[0]!.onblocked?.()
    await expect(blockedMainWrite).rejects.toThrow('blocked by another tab')
    // A late onsuccess after timeout must immediately close the database handle so it cannot leak.
    mainDbEnvironment.openRequests[0]!.onsuccess?.()
    expect(mainDbEnvironment.openedDatabases[0]!.closed).toBe(true)

    const encryptionDbEnvironment = createFakeIndexedDbEnvironment()
    installFakeIndexedDb(encryptionDbEnvironment.fakeIndexedDb)
    usePapelizVaultEncryptionDatabaseBlockedTimeoutForTests(20)
    usePapelizVaultEncryptionDeviceStoreForTests(null, null)

    const blockedKeyWrite = forgetRememberedPapelizVaultEncryptionKey('pzvault_abcdefghijklmnopqrstuvwxyz')
    await vi.waitFor(() => expect(encryptionDbEnvironment.openRequests).toHaveLength(1))
    encryptionDbEnvironment.openRequests[0]!.onblocked?.()
    await expect(blockedKeyWrite).rejects.toThrow('blocked by another tab')
    encryptionDbEnvironment.openRequests[0]!.onsuccess?.()
    expect(encryptionDbEnvironment.openedDatabases[0]!.closed).toBe(true)
  })

  it('clears the blocked-open timeout once onupgradeneeded begins so an unblocked upgrade completes cleanly', async () => {
    const mainDbEnvironment = createFakeIndexedDbEnvironment()
    installFakeIndexedDb(mainDbEnvironment.fakeIndexedDb)
    usePapelizBrowserDatabaseBlockedTimeoutForTests(20)

    const mainWritePromise = putPapelizBrowserDatabaseRecord(papelizNoteRecoveryDraftsStoreName, { noteRecoveryDraftKey: 'v1\nUpgraded.md' })
    mainDbEnvironment.openRequests[0]!.onblocked?.()
    mainDbEnvironment.openRequests[0]!.onupgradeneeded?.()
    await new Promise((resolveWait) => setTimeout(resolveWait, 40))
    mainDbEnvironment.openRequests[0]!.onsuccess?.()
    await vi.waitFor(() => expect(mainDbEnvironment.capturedTransactions).toHaveLength(1))
    expect(mainDbEnvironment.openedDatabases[0]!.closed).toBe(false)
    mainDbEnvironment.capturedTransactions[0]!.request.onsuccess?.()
    mainDbEnvironment.capturedTransactions[0]!.transaction.oncomplete?.()
    await mainWritePromise

    const encryptionDbEnvironment = createFakeIndexedDbEnvironment()
    installFakeIndexedDb(encryptionDbEnvironment.fakeIndexedDb)
    usePapelizVaultEncryptionDatabaseBlockedTimeoutForTests(20)
    usePapelizVaultEncryptionDeviceStoreForTests(null, null)

    const encryptionWritePromise = forgetRememberedPapelizVaultEncryptionKey('pzvault_abcdefghijklmnopqrstuvwxyz')
    await vi.waitFor(() => expect(encryptionDbEnvironment.openRequests).toHaveLength(1))
    encryptionDbEnvironment.openRequests[0]!.onblocked?.()
    encryptionDbEnvironment.openRequests[0]!.onupgradeneeded?.()
    await new Promise((resolveWait) => setTimeout(resolveWait, 40))
    encryptionDbEnvironment.openRequests[0]!.onsuccess?.()
    await vi.waitFor(() => expect(encryptionDbEnvironment.capturedTransactions).toHaveLength(1))
    expect(encryptionDbEnvironment.openedDatabases[0]!.closed).toBe(false)
    encryptionDbEnvironment.capturedTransactions[0]!.request.onsuccess?.()
    encryptionDbEnvironment.capturedTransactions[0]!.transaction.oncomplete?.()
    await encryptionWritePromise
  })
})
