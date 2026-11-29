import type { PapelizVaultSearchNote, PapelizVaultSearchResult } from './papeliz-vault-search-core'

// The messages between the page and the search worker.

export type PapelizVaultSearchWorkerRequest =
  | { searchWorkerRequestKind: 'replace-all-notes'; vaultSearchNotes: PapelizVaultSearchNote[] }
  | { searchWorkerRequestKind: 'upsert-note'; vaultSearchNote: PapelizVaultSearchNote }
  | { searchWorkerRequestKind: 'remove-notes'; vaultNoteRelativePaths: string[] }
  | { searchWorkerRequestKind: 'search'; searchRequestId: number; searchQueryText: string; searchResultLimit: number }

export interface PapelizVaultSearchWorkerResponse {
  searchRequestId: number
  vaultSearchResults: PapelizVaultSearchResult[]
}

function isPlainRecord(rawValue: unknown): rawValue is Record<string, unknown> {
  return typeof rawValue === 'object' && rawValue !== null && !Array.isArray(rawValue)
}

export function isValidPapelizVaultSearchNote(rawValue: unknown): rawValue is PapelizVaultSearchNote {
  return (
    isPlainRecord(rawValue) &&
    typeof rawValue['vaultNoteRelativePath'] === 'string' &&
    typeof rawValue['vaultNoteTitle'] === 'string' &&
    typeof rawValue['vaultNoteText'] === 'string'
  )
}

export function isValidPapelizVaultSearchWorkerRequest(rawValue: unknown): rawValue is PapelizVaultSearchWorkerRequest {
  if (!isPlainRecord(rawValue)) return false
  switch (rawValue['searchWorkerRequestKind']) {
    case 'replace-all-notes':
      return Array.isArray(rawValue['vaultSearchNotes']) && rawValue['vaultSearchNotes'].every(isValidPapelizVaultSearchNote)
    case 'upsert-note':
      return isValidPapelizVaultSearchNote(rawValue['vaultSearchNote'])
    case 'remove-notes':
      return (
        Array.isArray(rawValue['vaultNoteRelativePaths']) &&
        rawValue['vaultNoteRelativePaths'].every((vaultNoteRelativePath) => typeof vaultNoteRelativePath === 'string')
      )
    case 'search':
      return (
        typeof rawValue['searchRequestId'] === 'number' &&
        Number.isSafeInteger(rawValue['searchRequestId']) &&
        typeof rawValue['searchQueryText'] === 'string' &&
        typeof rawValue['searchResultLimit'] === 'number'
      )
    default:
      return false
  }
}

export function readPapelizSearchRequestIdFromUnknownRequest(rawValue: unknown): number | null {
  if (!isPlainRecord(rawValue) || rawValue['searchWorkerRequestKind'] !== 'search') return null
  const candidateSearchRequestId = rawValue['searchRequestId']
  return typeof candidateSearchRequestId === 'number' && Number.isSafeInteger(candidateSearchRequestId) ? candidateSearchRequestId : null
}

function isValidPapelizVaultSearchResult(rawValue: unknown): rawValue is PapelizVaultSearchResult {
  return (
    isPlainRecord(rawValue) &&
    typeof rawValue['vaultNoteRelativePath'] === 'string' &&
    typeof rawValue['vaultNoteTitle'] === 'string' &&
    typeof rawValue['searchResultScore'] === 'number' &&
    typeof rawValue['searchResultSnippet'] === 'string' &&
    Array.isArray(rawValue['searchResultMatchedWords']) &&
    rawValue['searchResultMatchedWords'].every((matchedWord) => typeof matchedWord === 'string')
  )
}

export function isValidPapelizVaultSearchWorkerResponse(rawValue: unknown): rawValue is PapelizVaultSearchWorkerResponse {
  return (
    isPlainRecord(rawValue) &&
    typeof rawValue['searchRequestId'] === 'number' &&
    Number.isSafeInteger(rawValue['searchRequestId']) &&
    Array.isArray(rawValue['vaultSearchResults']) &&
    rawValue['vaultSearchResults'].every(isValidPapelizVaultSearchResult)
  )
}
