import MiniSearch from 'minisearch'
import { buildVaultSearchSnippet, convertVaultNoteTextToSearchSnippetText, splitVaultSearchTextIntoWords } from './papeliz-vault-search-snippets'

// Full-text search over a vault's notes (MiniSearch). It runs inside a Web Worker in the app
// (papeliz-vault-search-worker.ts) so a large vault never slows typing; it is a plain class here so
// tests can use it directly.

export interface PapelizVaultSearchNote {
  vaultNoteRelativePath: string
  vaultNoteTitle: string
  vaultNoteText: string
}

export interface PapelizVaultSearchResult {
  vaultNoteRelativePath: string
  vaultNoteTitle: string
  searchResultScore: number
  // A short passage of the note's plain text, starting just before the first match, for the result
  // list and the assistant.
  searchResultSnippet: string
  // The note's words that matched (lower case), for the result list to bold them.
  searchResultMatchedWords: string[]
}

export const papelizVaultSearchMaxResultLimit = 200

function clampVaultSearchResultLimit(requestedSearchResultLimit: number): number {
  if (Number.isNaN(requestedSearchResultLimit) || requestedSearchResultLimit <= 0) return 0
  if (!Number.isFinite(requestedSearchResultLimit)) return papelizVaultSearchMaxResultLimit
  return Math.min(papelizVaultSearchMaxResultLimit, Math.floor(requestedSearchResultLimit))
}

function createPapelizMiniSearch() {
  return new MiniSearch<PapelizVaultSearchNote>({
    idField: 'vaultNoteRelativePath',
    fields: ['vaultNoteTitle', 'vaultNoteText'],
    storeFields: ['vaultNoteTitle'],
    tokenize: splitVaultSearchTextIntoWords,
    searchOptions: { boost: { vaultNoteTitle: 3 }, prefix: true, fuzzy: 0.15, combineWith: 'AND' },
  })
}

export class PapelizVaultSearchCore {
  private papelizMiniSearch = createPapelizMiniSearch()
  // Each note's plain text, for snippets.
  private readonly vaultNoteSnippetTextsByRelativePath = new Map<string, string>()

  replaceAllVaultSearchNotes(vaultSearchNotes: readonly PapelizVaultSearchNote[]): void {
    this.papelizMiniSearch = createPapelizMiniSearch()
    this.vaultNoteSnippetTextsByRelativePath.clear()
    const uniqueVaultSearchNotesByRelativePath = new Map<string, PapelizVaultSearchNote>()
    for (const vaultSearchNote of vaultSearchNotes) {
      uniqueVaultSearchNotesByRelativePath.set(vaultSearchNote.vaultNoteRelativePath, vaultSearchNote)
    }
    const deduplicatedVaultSearchNotes = [...uniqueVaultSearchNotesByRelativePath.values()]
    this.papelizMiniSearch.addAll(deduplicatedVaultSearchNotes)
    for (const vaultSearchNote of deduplicatedVaultSearchNotes) this.rememberVaultNoteSnippetText(vaultSearchNote)
  }

  upsertVaultSearchNote(vaultSearchNote: PapelizVaultSearchNote): void {
    if (this.papelizMiniSearch.has(vaultSearchNote.vaultNoteRelativePath)) this.papelizMiniSearch.discard(vaultSearchNote.vaultNoteRelativePath)
    this.papelizMiniSearch.add(vaultSearchNote)
    this.rememberVaultNoteSnippetText(vaultSearchNote)
  }

  removeVaultSearchNotes(vaultNoteRelativePaths: readonly string[]): void {
    for (const vaultNoteRelativePath of vaultNoteRelativePaths) {
      if (this.papelizMiniSearch.has(vaultNoteRelativePath)) this.papelizMiniSearch.discard(vaultNoteRelativePath)
      this.vaultNoteSnippetTextsByRelativePath.delete(vaultNoteRelativePath)
    }
  }

  searchVaultNotes(searchQueryText: string, searchResultLimit: number): PapelizVaultSearchResult[] {
    const clampedSearchResultLimit = clampVaultSearchResultLimit(searchResultLimit)
    if (clampedSearchResultLimit === 0 || searchQueryText.trim().length === 0) return []
    return this.papelizMiniSearch
      .search(searchQueryText)
      .slice(0, clampedSearchResultLimit)
      .map((miniSearchResult) => {
        const vaultNoteRelativePath = String(miniSearchResult.id)
        return {
          vaultNoteRelativePath,
          vaultNoteTitle: String(miniSearchResult['vaultNoteTitle'] ?? vaultNoteRelativePath),
          searchResultScore: Math.round(miniSearchResult.score * 100) / 100,
          searchResultSnippet: buildVaultSearchSnippet(this.vaultNoteSnippetTextsByRelativePath.get(vaultNoteRelativePath) ?? '', miniSearchResult.terms),
          searchResultMatchedWords: miniSearchResult.terms,
        }
      })
  }

  private rememberVaultNoteSnippetText(vaultSearchNote: PapelizVaultSearchNote): void {
    this.vaultNoteSnippetTextsByRelativePath.set(vaultSearchNote.vaultNoteRelativePath, convertVaultNoteTextToSearchSnippetText(vaultSearchNote.vaultNoteText))
  }
}
