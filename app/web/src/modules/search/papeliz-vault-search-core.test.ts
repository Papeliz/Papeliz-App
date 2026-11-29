import { describe, expect, it, vi } from 'vitest'
import { createWorkerVaultSearchClient, type PapelizVaultSearchWorkerPort } from './papeliz-vault-search-client'
import { papelizVaultSearchMaxResultLimit, PapelizVaultSearchCore } from './papeliz-vault-search-core'
import type { PapelizVaultSearchWorkerRequest, PapelizVaultSearchWorkerResponse } from './papeliz-vault-search-messages'
import {
  convertVaultNoteTextToSearchSnippetText,
  papelizSearchSnippetSourceMaxCharacters,
  splitVaultSearchSnippetAtMatchedWords,
  splitVaultSearchTextIntoWords,
} from './papeliz-vault-search-snippets'
import { handlePapelizVaultSearchWorkerMessage } from './papeliz-vault-search-worker'

function createTestSearch() {
  const papelizVaultSearchCore = new PapelizVaultSearchCore()
  papelizVaultSearchCore.replaceAllVaultSearchNotes([
    { vaultNoteRelativePath: 'Projects/Garden plan.md', vaultNoteTitle: 'Garden plan', vaultNoteText: 'Three raised beds along the south fence. Tomatoes want deep watering.' },
    { vaultNoteRelativePath: 'Inbox.md', vaultNoteTitle: 'Inbox', vaultNoteText: 'Ask about the shared tool shed.' },
    { vaultNoteRelativePath: 'Watering.md', vaultNoteTitle: 'Watering', vaultNoteText: 'Mornings only.' },
  ])
  return papelizVaultSearchCore
}

describe('vault search', () => {
  it('finds notes by their words, titles first, with a snippet around the match', () => {
    const vaultSearchResults = createTestSearch().searchVaultNotes('watering', 5)
    expect(vaultSearchResults.map((vaultSearchResult) => vaultSearchResult.vaultNoteRelativePath)).toEqual(['Watering.md', 'Projects/Garden plan.md'])
    expect(vaultSearchResults[1]?.searchResultSnippet).toContain('deep watering')
  })

  it('finds word beginnings and tolerates a small typo', () => {
    expect(createTestSearch().searchVaultNotes('toma', 5).map((vaultSearchResult) => vaultSearchResult.vaultNoteTitle)).toEqual(['Garden plan'])
    expect(createTestSearch().searchVaultNotes('shedd', 5).map((vaultSearchResult) => vaultSearchResult.vaultNoteTitle)).toEqual(['Inbox'])
  })

  it('follows changes to notes', () => {
    const papelizVaultSearchCore = createTestSearch()
    papelizVaultSearchCore.upsertVaultSearchNote({ vaultNoteRelativePath: 'Inbox.md', vaultNoteTitle: 'Inbox', vaultNoteText: 'Buy compost.' })
    papelizVaultSearchCore.removeVaultSearchNotes(['Watering.md'])
    expect(papelizVaultSearchCore.searchVaultNotes('shed', 5)).toEqual([])
    expect(papelizVaultSearchCore.searchVaultNotes('compost', 5).map((vaultSearchResult) => vaultSearchResult.vaultNoteTitle)).toEqual(['Inbox'])
    expect(papelizVaultSearchCore.searchVaultNotes('mornings', 5)).toEqual([])
  })

  it('finds words written in code, as in `mermaid` or Ctrl+E', () => {
    const papelizVaultSearchCore = new PapelizVaultSearchCore()
    papelizVaultSearchCore.replaceAllVaultSearchNotes([
      {
        vaultNoteRelativePath: 'Writing.md',
        vaultNoteTitle: 'Writing',
        vaultNoteText: 'Draw a diagram in a `mermaid` block.\n\n```mermaid\nflowchart LR\n  A-->B\n```\n\nSwitch views with `Ctrl+E`, send with Ctrl+Enter.',
      },
    ])
    expect(papelizVaultSearchCore.searchVaultNotes('mermaid', 5).map((vaultSearchResult) => vaultSearchResult.vaultNoteTitle)).toEqual(['Writing'])
    expect(papelizVaultSearchCore.searchVaultNotes('ctrl', 5).map((vaultSearchResult) => vaultSearchResult.vaultNoteTitle)).toEqual(['Writing'])
    expect(papelizVaultSearchCore.searchVaultNotes('flowchart', 5)[0]?.searchResultMatchedWords).toEqual(['flowchart'])
  })

  it('shows a result as plain text that starts just before the matched word', () => {
    const papelizVaultSearchCore = new PapelizVaultSearchCore()
    papelizVaultSearchCore.replaceAllVaultSearchNotes([
      {
        vaultNoteRelativePath: 'Projects/Garden plan.md',
        vaultNoteTitle: 'Garden plan',
        vaultNoteText: [
          '---',
          'tags: [project, garden]',
          'status: planning',
          '---',
          '# Garden plan',
          '',
          'Three raised beds along the south fence, with room for a path between them so the wheelbarrow fits.',
          '',
          '> [!note] Water',
          '> Tomatoes want **deep** watering, see [[Watering|the watering note]] and [the guide](https://example.com/guide).',
          '',
          '| Bed | Crop |',
          '| --- | --- |',
          '| 1 | `Beans` |',
        ].join('\n'),
      },
    ])
    const [tomatoesResult] = papelizVaultSearchCore.searchVaultNotes('tomatoes', 5)
    expect(tomatoesResult?.searchResultSnippet).toMatch(/^…/)
    expect(tomatoesResult?.searchResultSnippet).toContain('Water Tomatoes want deep watering, see the watering note and the guide. Bed Crop 1 Beans')
    expect(tomatoesResult?.searchResultSnippet).not.toMatch(/[#*`>|[\]]|tags:|https/)
    // The matched word sits near the start, so a two-line result shows it.
    expect(tomatoesResult?.searchResultSnippet.indexOf('Tomatoes')).toBeLessThan(40)

    const [beansResult] = papelizVaultSearchCore.searchVaultNotes('beans', 5)
    expect(beansResult?.searchResultSnippet.endsWith('1 Beans')).toBe(true)
    const [firstLineResult] = papelizVaultSearchCore.searchVaultNotes('raised', 5)
    expect(firstLineResult?.searchResultSnippet).toMatch(/^Garden plan Three raised beds/)
  })
})

describe('search snippets', () => {
  it('cuts a snippet at its matched words, whole words only, ignoring case', () => {
    expect(splitVaultSearchSnippetAtMatchedWords('Plan the plan, then planting.', ['plan'])).toEqual([
      { snippetPartText: 'Plan', isMatchedWord: true },
      { snippetPartText: ' the ', isMatchedWord: false },
      { snippetPartText: 'plan', isMatchedWord: true },
      { snippetPartText: ', then planting.', isMatchedWord: false },
    ])
    expect(splitVaultSearchSnippetAtMatchedWords('Nothing here', [])).toEqual([{ snippetPartText: 'Nothing here', isMatchedWord: false }])
  })

  it('splits words on code marks and symbols but keeps words with letters from any language', () => {
    expect(splitVaultSearchTextIntoWords('`mermaid` Ctrl+E a=b x|y <tag> ~strike~ café naïve')).toEqual(['mermaid', 'Ctrl', 'E', 'a', 'b', 'x', 'y', 'tag', 'strike', 'café', 'naïve'])
    expect(convertVaultNoteTextToSearchSnippetText('- [x] Read __snake_case__ and ~~old~~ ==marked== <u>text</u>\n***\n## Done')).toBe(
      'Read snake_case and old marked text Done',
    )
  })

  it('stays linear on repeated hyphens, unclosed delimiters, and long underscore runs', () => {
    convertVaultNoteTextToSearchSnippetText('warmup')
    const hyphenLineStartMilliseconds = performance.now()
    expect(convertVaultNoteTextToSearchSnippetText(`${'-'.repeat(100)}a`)).toBe(`${'-'.repeat(100)}a`)
    expect(performance.now() - hyphenLineStartMilliseconds).toBeLessThan(20)

    expect(convertVaultNoteTextToSearchSnippetText('| :--- | ---: |\n--- | ---\n| keep | row |')).toBe('keep row')

    const delimiterStartMilliseconds = performance.now()
    convertVaultNoteTextToSearchSnippetText('[['.repeat(30_000))
    convertVaultNoteTextToSearchSnippetText('['.repeat(30_000))
    convertVaultNoteTextToSearchSnippetText('<a'.repeat(30_000))
    convertVaultNoteTextToSearchSnippetText('[]('.repeat(30_000))
    convertVaultNoteTextToSearchSnippetText(`a${'_'.repeat(30_000)}a`)
    expect(performance.now() - delimiterStartMilliseconds).toBeLessThan(250)
  })

  it('caps stored snippet source length and matched word counts', () => {
    const oversizedVaultNoteText = `${'garden '.repeat(15_000)}tailword`
    expect(oversizedVaultNoteText.length).toBeGreaterThan(papelizSearchSnippetSourceMaxCharacters)
    const snippetSourceText = convertVaultNoteTextToSearchSnippetText(oversizedVaultNoteText)
    expect(snippetSourceText.length).toBeLessThanOrEqual(papelizSearchSnippetSourceMaxCharacters)
    expect(snippetSourceText).not.toContain('tailword')

    const manyMatchedWords = Array.from({ length: 200 }, (_unused, wordIndex) => `word${wordIndex}`)
    const snippetParts = splitVaultSearchSnippetAtMatchedWords('word0 middle word50', manyMatchedWords)
    expect(snippetParts[0]).toEqual({ snippetPartText: 'word0', isMatchedWord: true })
  })
})

describe('vault search limit clamping and worker resilience', () => {
  it('clamps search result limits to the allowed range', () => {
    const papelizVaultSearchCore = new PapelizVaultSearchCore()
    const indexedVaultNotes = Array.from({ length: 230 }, (_unused, noteIndex) => ({
      vaultNoteRelativePath: `Note-${noteIndex}.md`,
      vaultNoteTitle: `Note ${noteIndex}`,
      vaultNoteText: 'garden harvest plan',
    }))
    papelizVaultSearchCore.replaceAllVaultSearchNotes(indexedVaultNotes)

    expect(papelizVaultSearchCore.searchVaultNotes('garden', -5)).toEqual([])
    expect(papelizVaultSearchCore.searchVaultNotes('garden', Number.NaN)).toEqual([])
    expect(papelizVaultSearchCore.searchVaultNotes('garden', 0)).toEqual([])
    expect(papelizVaultSearchCore.searchVaultNotes('garden', 500)).toHaveLength(papelizVaultSearchMaxResultLimit)
    expect(papelizVaultSearchCore.searchVaultNotes('garden', Number.POSITIVE_INFINITY)).toHaveLength(papelizVaultSearchMaxResultLimit)
  })

  it('validates worker messages and always answers search requests even when search throws', () => {
    const papelizVaultSearchCore = new PapelizVaultSearchCore()
    const postedResponses: PapelizVaultSearchWorkerResponse[] = []

    handlePapelizVaultSearchWorkerMessage(papelizVaultSearchCore, null, (response) => postedResponses.push(response))
    handlePapelizVaultSearchWorkerMessage(papelizVaultSearchCore, { searchWorkerRequestKind: 'unknown' }, (response) => postedResponses.push(response))
    handlePapelizVaultSearchWorkerMessage(
      papelizVaultSearchCore,
      { searchWorkerRequestKind: 'upsert-note', vaultSearchNote: { vaultNoteRelativePath: 123 } },
      (response) => postedResponses.push(response),
    )
    expect(postedResponses).toEqual([])

    handlePapelizVaultSearchWorkerMessage(
      papelizVaultSearchCore,
      { searchWorkerRequestKind: 'search', searchRequestId: 7, searchQueryText: 42, searchResultLimit: 10 },
      (response) => postedResponses.push(response),
    )
    expect(postedResponses).toEqual([{ searchRequestId: 7, vaultSearchResults: [] }])

    const searchSpy = vi.spyOn(papelizVaultSearchCore, 'searchVaultNotes').mockImplementation(() => {
      throw new Error('synthetic search failure')
    })
    handlePapelizVaultSearchWorkerMessage(
      papelizVaultSearchCore,
      { searchWorkerRequestKind: 'search', searchRequestId: 8, searchQueryText: 'garden', searchResultLimit: 10 },
      (response) => postedResponses.push(response),
    )
    searchSpy.mockRestore()
    expect(postedResponses).toEqual([
      { searchRequestId: 7, vaultSearchResults: [] },
      { searchRequestId: 8, vaultSearchResults: [] },
    ])
  })

  it('terminates the worker on reset, rejects pending searches on crash, and respawns lazily', async () => {
    interface FakeSearchWorker {
      port: PapelizVaultSearchWorkerPort
      postedRequests: PapelizVaultSearchWorkerRequest[]
      terminatedCount: number
      emitMessage: (responseData: unknown) => void
      emitError: () => void
      emitMessageError: () => void
    }

    const spawnedFakeWorkers: FakeSearchWorker[] = []
    const createFakeSearchWorker = (): PapelizVaultSearchWorkerPort => {
      const messageListeners: Array<(messageEvent: MessageEvent<unknown>) => void> = []
      const errorListeners: Array<() => void> = []
      const messageErrorListeners: Array<() => void> = []
      const fakeWorkerRecord: FakeSearchWorker = {
        postedRequests: [],
        terminatedCount: 0,
        emitMessage: (responseData) => {
          for (const listener of messageListeners) listener({ data: responseData } as MessageEvent<unknown>)
        },
        emitError: () => {
          for (const listener of errorListeners) listener()
        },
        emitMessageError: () => {
          for (const listener of messageErrorListeners) listener()
        },
        port: {
          addEventListener: ((eventType: 'message' | 'error' | 'messageerror', listener: ((messageEvent: MessageEvent<unknown>) => void) | (() => void)) => {
            if (eventType === 'message') messageListeners.push(listener as (messageEvent: MessageEvent<unknown>) => void)
            else if (eventType === 'error') errorListeners.push(listener as () => void)
            else messageErrorListeners.push(listener as () => void)
          }) as PapelizVaultSearchWorkerPort['addEventListener'],
          postMessage: (searchWorkerRequest) => {
            fakeWorkerRecord.postedRequests.push(searchWorkerRequest)
          },
          terminate: () => {
            fakeWorkerRecord.terminatedCount += 1
          },
        },
      }
      spawnedFakeWorkers.push(fakeWorkerRecord)
      return fakeWorkerRecord.port
    }

    const workerSearchClient = createWorkerVaultSearchClient(createFakeSearchWorker)
    workerSearchClient.replaceAllVaultSearchNotes([])
    expect(spawnedFakeWorkers).toHaveLength(0)

    const pendingResetSearch = workerSearchClient.searchVaultNotes('garden', 5)
    expect(spawnedFakeWorkers).toHaveLength(1)
    workerSearchClient.resetAndTerminate()
    expect(spawnedFakeWorkers[0]?.terminatedCount).toBe(1)
    await expect(pendingResetSearch).rejects.toThrow(/reset/i)

    const pendingErrorSearch = workerSearchClient.searchVaultNotes('garden', 5)
    expect(spawnedFakeWorkers).toHaveLength(2)
    spawnedFakeWorkers[1]?.emitError()
    expect(spawnedFakeWorkers[1]?.terminatedCount).toBe(1)
    await expect(pendingErrorSearch).rejects.toThrow(/failed/i)

    const pendingMessageErrorSearch = workerSearchClient.searchVaultNotes('garden', 5)
    expect(spawnedFakeWorkers).toHaveLength(3)
    spawnedFakeWorkers[2]?.emitMessageError()
    expect(spawnedFakeWorkers[2]?.terminatedCount).toBe(1)
    await expect(pendingMessageErrorSearch).rejects.toThrow(/unreadable/i)

    const recoveredSearch = workerSearchClient.searchVaultNotes('garden', 5)
    expect(spawnedFakeWorkers).toHaveLength(4)
    const lastRequest = spawnedFakeWorkers[3]?.postedRequests[0]
    expect(lastRequest?.searchWorkerRequestKind).toBe('search')
    if (lastRequest?.searchWorkerRequestKind === 'search') {
      spawnedFakeWorkers[3]?.emitMessage({ invalid: true })
      spawnedFakeWorkers[3]?.emitMessage({
        searchRequestId: lastRequest.searchRequestId,
        vaultSearchResults: [
          {
            vaultNoteRelativePath: 'Garden.md',
            vaultNoteTitle: 'Garden',
            searchResultScore: 1,
            searchResultSnippet: 'Garden',
            searchResultMatchedWords: ['garden'],
          },
        ],
      })
    }
    await expect(recoveredSearch).resolves.toHaveLength(1)
  })
})
