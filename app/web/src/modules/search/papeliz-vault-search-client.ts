import { PapelizVaultSearchCore, type PapelizVaultSearchNote, type PapelizVaultSearchResult } from './papeliz-vault-search-core'
import {
  isValidPapelizVaultSearchWorkerResponse,
  type PapelizVaultSearchWorkerRequest,
} from './papeliz-vault-search-messages'

// The page's side of vault search. In the browser the index runs in a Web Worker; where workers
// don't exist (unit tests) the same search runs in place.

export interface PapelizVaultSearchClient {
  replaceAllVaultSearchNotes(vaultSearchNotes: PapelizVaultSearchNote[]): void
  upsertVaultSearchNote(vaultSearchNote: PapelizVaultSearchNote): void
  removeVaultSearchNotes(vaultNoteRelativePaths: string[]): void
  searchVaultNotes(searchQueryText: string, searchResultLimit: number): Promise<PapelizVaultSearchResult[]>
  resetAndTerminate(): void
}

export interface PapelizVaultSearchWorkerPort {
  addEventListener(eventType: 'message', listener: (messageEvent: MessageEvent<unknown>) => void): void
  addEventListener(eventType: 'error' | 'messageerror', listener: () => void): void
  postMessage(searchWorkerRequest: PapelizVaultSearchWorkerRequest): void
  terminate(): void
}

interface PendingVaultSearchRequest {
  resolveSearch: (vaultSearchResults: PapelizVaultSearchResult[]) => void
  rejectSearch: (searchFailureError: Error) => void
}

function createBrowserVaultSearchWorker(): PapelizVaultSearchWorkerPort {
  return new Worker(new URL('./papeliz-vault-search-worker.ts', import.meta.url), { type: 'module' })
}

export function createWorkerVaultSearchClient(
  createVaultSearchWorker: () => PapelizVaultSearchWorkerPort = createBrowserVaultSearchWorker,
): PapelizVaultSearchClient {
  let activeVaultSearchWorker: PapelizVaultSearchWorkerPort | null = null
  const pendingSearchRequestsByRequestId = new Map<number, PendingVaultSearchRequest>()
  let nextSearchRequestId = 1

  const terminateWorkerAndRejectPendingSearches = (terminationReason: string) => {
    const workerToTerminate = activeVaultSearchWorker
    activeVaultSearchWorker = null
    if (workerToTerminate !== null) {
      try {
        workerToTerminate.terminate()
      } catch {
        // Closing an already failed worker must still clear pending searches.
      }
    }
    const pendingSearchRequests = [...pendingSearchRequestsByRequestId.values()]
    pendingSearchRequestsByRequestId.clear()
    for (const pendingSearchRequest of pendingSearchRequests) {
      pendingSearchRequest.rejectSearch(new Error(terminationReason))
    }
  }

  const ensureActiveVaultSearchWorker = (): PapelizVaultSearchWorkerPort => {
    if (activeVaultSearchWorker !== null) return activeVaultSearchWorker
    const spawnedVaultSearchWorker = createVaultSearchWorker()
    activeVaultSearchWorker = spawnedVaultSearchWorker
    spawnedVaultSearchWorker.addEventListener('message', (messageEvent) => {
      if (activeVaultSearchWorker !== spawnedVaultSearchWorker) return
      if (!isValidPapelizVaultSearchWorkerResponse(messageEvent.data)) return
      const pendingSearchRequest = pendingSearchRequestsByRequestId.get(messageEvent.data.searchRequestId)
      pendingSearchRequestsByRequestId.delete(messageEvent.data.searchRequestId)
      pendingSearchRequest?.resolveSearch(messageEvent.data.vaultSearchResults)
    })
    spawnedVaultSearchWorker.addEventListener('error', () => {
      if (activeVaultSearchWorker !== spawnedVaultSearchWorker) return
      terminateWorkerAndRejectPendingSearches('Vault search worker failed.')
    })
    spawnedVaultSearchWorker.addEventListener('messageerror', () => {
      if (activeVaultSearchWorker !== spawnedVaultSearchWorker) return
      terminateWorkerAndRejectPendingSearches('Vault search worker received an unreadable message.')
    })
    return spawnedVaultSearchWorker
  }

  const postSearchWorkerRequest = (searchWorkerRequest: PapelizVaultSearchWorkerRequest) => {
    try {
      ensureActiveVaultSearchWorker().postMessage(searchWorkerRequest)
    } catch {
      terminateWorkerAndRejectPendingSearches('Vault search worker could not receive the message.')
    }
  }

  return {
    replaceAllVaultSearchNotes: (vaultSearchNotes) => {
      if (vaultSearchNotes.length === 0 && activeVaultSearchWorker === null) return
      postSearchWorkerRequest({ searchWorkerRequestKind: 'replace-all-notes', vaultSearchNotes })
    },
    upsertVaultSearchNote: (vaultSearchNote) => postSearchWorkerRequest({ searchWorkerRequestKind: 'upsert-note', vaultSearchNote }),
    removeVaultSearchNotes: (vaultNoteRelativePaths) => {
      if (activeVaultSearchWorker === null || vaultNoteRelativePaths.length === 0) return
      postSearchWorkerRequest({ searchWorkerRequestKind: 'remove-notes', vaultNoteRelativePaths })
    },
    searchVaultNotes: (searchQueryText, searchResultLimit) => {
      if (searchQueryText.trim().length === 0) return Promise.resolve([])
      return new Promise((resolveSearch, rejectSearch) => {
        const searchRequestId = nextSearchRequestId++
        pendingSearchRequestsByRequestId.set(searchRequestId, { resolveSearch, rejectSearch })
        postSearchWorkerRequest({ searchWorkerRequestKind: 'search', searchRequestId, searchQueryText, searchResultLimit })
      })
    },
    resetAndTerminate: () => {
      terminateWorkerAndRejectPendingSearches('Vault search was reset.')
    },
  }
}

function createInPlaceVaultSearchClient(): PapelizVaultSearchClient {
  let papelizVaultSearchCore = new PapelizVaultSearchCore()
  return {
    replaceAllVaultSearchNotes: (vaultSearchNotes) => papelizVaultSearchCore.replaceAllVaultSearchNotes(vaultSearchNotes),
    upsertVaultSearchNote: (vaultSearchNote) => papelizVaultSearchCore.upsertVaultSearchNote(vaultSearchNote),
    removeVaultSearchNotes: (vaultNoteRelativePaths) => papelizVaultSearchCore.removeVaultSearchNotes(vaultNoteRelativePaths),
    searchVaultNotes: async (searchQueryText, searchResultLimit) => papelizVaultSearchCore.searchVaultNotes(searchQueryText, searchResultLimit),
    resetAndTerminate: () => {
      papelizVaultSearchCore = new PapelizVaultSearchCore()
    },
  }
}

export function createPapelizVaultSearchClient(): PapelizVaultSearchClient {
  return typeof Worker === 'function' && typeof window !== 'undefined' ? createWorkerVaultSearchClient() : createInPlaceVaultSearchClient()
}
