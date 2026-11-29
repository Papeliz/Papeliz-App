import { PapelizVaultSearchCore } from './papeliz-vault-search-core'
import {
  isValidPapelizVaultSearchWorkerRequest,
  readPapelizSearchRequestIdFromUnknownRequest,
  type PapelizVaultSearchWorkerResponse,
} from './papeliz-vault-search-messages'

// The search index lives in this worker, away from the page's main thread. The app's TypeScript
// setup uses the page's DOM types, so the worker's own scope is described here by what it uses.
interface PapelizVaultSearchWorkerScope {
  addEventListener(eventType: 'message', messageListener: (messageEvent: MessageEvent<unknown>) => void): void
  postMessage(searchWorkerResponse: PapelizVaultSearchWorkerResponse): void
}

export function handlePapelizVaultSearchWorkerMessage(
  papelizVaultSearchCore: PapelizVaultSearchCore,
  rawSearchWorkerRequest: unknown,
  postSearchWorkerResponse: (searchWorkerResponse: PapelizVaultSearchWorkerResponse) => void,
): void {
  if (!isValidPapelizVaultSearchWorkerRequest(rawSearchWorkerRequest)) {
    const fallbackSearchRequestId = readPapelizSearchRequestIdFromUnknownRequest(rawSearchWorkerRequest)
    if (fallbackSearchRequestId !== null) {
      postSearchWorkerResponse({ searchRequestId: fallbackSearchRequestId, vaultSearchResults: [] })
    }
    return
  }
  try {
    switch (rawSearchWorkerRequest.searchWorkerRequestKind) {
      case 'replace-all-notes':
        papelizVaultSearchCore.replaceAllVaultSearchNotes(rawSearchWorkerRequest.vaultSearchNotes)
        return
      case 'upsert-note':
        papelizVaultSearchCore.upsertVaultSearchNote(rawSearchWorkerRequest.vaultSearchNote)
        return
      case 'remove-notes':
        papelizVaultSearchCore.removeVaultSearchNotes(rawSearchWorkerRequest.vaultNoteRelativePaths)
        return
      case 'search': {
        const searchWorkerResponse: PapelizVaultSearchWorkerResponse = {
          searchRequestId: rawSearchWorkerRequest.searchRequestId,
          vaultSearchResults: papelizVaultSearchCore.searchVaultNotes(
            rawSearchWorkerRequest.searchQueryText,
            rawSearchWorkerRequest.searchResultLimit,
          ),
        }
        postSearchWorkerResponse(searchWorkerResponse)
      }
    }
  } catch {
    if (rawSearchWorkerRequest.searchWorkerRequestKind === 'search') {
      postSearchWorkerResponse({ searchRequestId: rawSearchWorkerRequest.searchRequestId, vaultSearchResults: [] })
    }
  }
}

if (typeof window === 'undefined' && typeof self !== 'undefined') {
  const papelizVaultSearchWorkerScope = self as unknown as Partial<PapelizVaultSearchWorkerScope>
  if (typeof papelizVaultSearchWorkerScope.addEventListener === 'function' && typeof papelizVaultSearchWorkerScope.postMessage === 'function') {
    const papelizVaultSearchCore = new PapelizVaultSearchCore()
    const postSearchWorkerResponse = (searchWorkerResponse: PapelizVaultSearchWorkerResponse) =>
      papelizVaultSearchWorkerScope.postMessage?.(searchWorkerResponse)
    papelizVaultSearchWorkerScope.addEventListener('message', (messageEvent) => {
      handlePapelizVaultSearchWorkerMessage(papelizVaultSearchCore, messageEvent.data, postSearchWorkerResponse)
    })
  }
}
