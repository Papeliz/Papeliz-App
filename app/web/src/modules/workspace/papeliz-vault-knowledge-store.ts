import { create } from 'zustand'
import { readPapelizVaultNoteIndexEntry, type PapelizVaultNoteIndexEntry } from '../links/papeliz-vault-note-index'
import { createPapelizVaultSearchClient, type PapelizVaultSearchClient } from '../search/papeliz-vault-search-client'
import type { PapelizOpenVault } from '../vault/papeliz-open-vault'
import { getVaultNoteTitle } from '../vault/papeliz-vault-relative-paths'
import { usePapelizWorkspaceStore } from './papeliz-workspace-store'
import { registerPapelizWorkspaceVaultCloseResetListener } from './papeliz-workspace-vault-close-reset-listeners'

// What Papeliz knows across the whole open vault: every note's links, tags and headings (for
// Backlinks, Outline and the assistant), and the full-text search index. It follows the workspace:
// notes appearing, disappearing or being typed in are indexed again shortly after.

interface PapelizVaultKnowledgeState {
  indexedOpenVault: PapelizOpenVault | null
  vaultNoteIndexEntriesByRelativePath: Record<string, PapelizVaultNoteIndexEntry>
  vaultKnowledgeBuildState: 'idle' | 'building' | 'ready'
  // Goes up each time the search index changes (a note typed in, added or removed, a vault opened),
  // once per change or batch, so a search on screen runs again instead of showing old results.
  vaultSearchIndexVersion: number
}

export const usePapelizVaultKnowledgeStore = create<PapelizVaultKnowledgeState>()(() => ({
  indexedOpenVault: null,
  vaultNoteIndexEntriesByRelativePath: {},
  vaultKnowledgeBuildState: 'idle',
  vaultSearchIndexVersion: 0,
}))

const papelizDraftReindexDelayMilliseconds = 400

let papelizVaultSearchClient: PapelizVaultSearchClient | null = null
let activeVaultKnowledgeReindexScheduler: ((papelizOpenVault: PapelizOpenVault, reindexedVaultNotes: readonly PapelizReindexedVaultNote[]) => void) | null = null
let activeVaultKnowledgeSyncResetHandler: (() => void) | null = null
let vaultKnowledgeResetGeneration = 0

function resetPapelizVaultKnowledgeStateAndSearchClient(): void {
  vaultKnowledgeResetGeneration += 1
  activeVaultKnowledgeSyncResetHandler?.()
  papelizVaultSearchClient?.resetAndTerminate()
  usePapelizVaultKnowledgeStore.setState((knowledgeState) => ({
    indexedOpenVault: null,
    vaultNoteIndexEntriesByRelativePath: {},
    vaultKnowledgeBuildState: 'idle',
    vaultSearchIndexVersion: knowledgeState.vaultSearchIndexVersion + 1,
  }))
}

registerPapelizWorkspaceVaultCloseResetListener(resetPapelizVaultKnowledgeStateAndSearchClient)

export interface PapelizReindexedVaultNote {
  vaultNoteRelativePath: string
  vaultNoteText: string
}

export function getPapelizVaultSearchClient(): PapelizVaultSearchClient {
  papelizVaultSearchClient ??= createPapelizVaultSearchClient()
  return papelizVaultSearchClient
}

// Reindexes notes whose text was updated outside direct typing (for example, when renaming a note
// updates wikilinks across closed notes), so Backlinks and search see the new links right away.
export function reindexPapelizVaultKnowledgeNotes(
  papelizOpenVault: PapelizOpenVault,
  reindexedVaultNotes: readonly PapelizReindexedVaultNote[],
): void {
  if (reindexedVaultNotes.length === 0) return
  if (usePapelizWorkspaceStore.getState().openVault !== papelizOpenVault) return
  const knowledgeState = usePapelizVaultKnowledgeStore.getState()
  if (knowledgeState.indexedOpenVault !== papelizOpenVault || knowledgeState.vaultKnowledgeBuildState === 'idle') return

  const papelizSearchClient = getPapelizVaultSearchClient()
  const updatedIndexEntriesByRelativePath: Record<string, PapelizVaultNoteIndexEntry> = {}
  for (const { vaultNoteRelativePath, vaultNoteText } of reindexedVaultNotes) {
    const loadedVaultNote = usePapelizWorkspaceStore.getState().loadedVaultNotesByRelativePath[vaultNoteRelativePath]
    const latestVaultNoteText = loadedVaultNote?.noteLoadState === 'loaded' ? loadedVaultNote.draftVaultNoteText : vaultNoteText
    updatedIndexEntriesByRelativePath[vaultNoteRelativePath] = readPapelizVaultNoteIndexEntry(vaultNoteRelativePath, latestVaultNoteText)
    papelizSearchClient.upsertVaultSearchNote({
      vaultNoteRelativePath,
      vaultNoteTitle: getVaultNoteTitle(vaultNoteRelativePath),
      vaultNoteText: latestVaultNoteText,
    })
  }
  usePapelizVaultKnowledgeStore.setState((currentKnowledgeState) => {
    if (currentKnowledgeState.indexedOpenVault !== papelizOpenVault) return currentKnowledgeState
    return {
      vaultNoteIndexEntriesByRelativePath: {
        ...currentKnowledgeState.vaultNoteIndexEntriesByRelativePath,
        ...updatedIndexEntriesByRelativePath,
      },
      vaultSearchIndexVersion: currentKnowledgeState.vaultSearchIndexVersion + 1,
    }
  })
  activeVaultKnowledgeReindexScheduler?.(papelizOpenVault, reindexedVaultNotes)
}

// A note's latest text: what is typed in an open tab, otherwise what is on disk.
export async function readLatestPapelizVaultNoteText(papelizOpenVault: PapelizOpenVault, vaultNoteRelativePath: string): Promise<string> {
  const loadedVaultNote = usePapelizWorkspaceStore.getState().loadedVaultNotesByRelativePath[vaultNoteRelativePath]
  if (loadedVaultNote?.noteLoadState === 'loaded') return loadedVaultNote.draftVaultNoteText
  return papelizOpenVault.papelizVaultAdapter.readVaultNoteText(vaultNoteRelativePath)
}

export function startPapelizVaultKnowledgeSync(): () => void {
  let syncedOpenVault: PapelizOpenVault | null = null
  let knownVaultNoteRelativePaths = new Set<string>()
  let vaultKnowledgeSyncQueue: Promise<void> = Promise.resolve()
  const draftReindexTimersByRelativePath = new Map<string, ReturnType<typeof setTimeout>>()
  const papelizSearchClient = getPapelizVaultSearchClient()

  const clearDraftReindexTimers = () => {
    for (const draftReindexTimer of draftReindexTimersByRelativePath.values()) clearTimeout(draftReindexTimer)
    draftReindexTimersByRelativePath.clear()
  }

  const resetLocalSyncState = () => {
    clearDraftReindexTimers()
    syncedOpenVault = null
    knownVaultNoteRelativePaths = new Set()
  }
  activeVaultKnowledgeSyncResetHandler = resetLocalSyncState

  // The note goes to the search index before the version goes up, so a search that the new version
  // starts is answered after the note is in. A batch announces the change once, at its end.
  const indexVaultNote = (vaultNoteRelativePath: string, vaultNoteText: string, shouldAnnounceSearchIndexChange: boolean) => {
    const vaultNoteIndexEntry = readPapelizVaultNoteIndexEntry(vaultNoteRelativePath, vaultNoteText)
    papelizSearchClient.upsertVaultSearchNote({ vaultNoteRelativePath, vaultNoteTitle: getVaultNoteTitle(vaultNoteRelativePath), vaultNoteText })
    usePapelizVaultKnowledgeStore.setState((knowledgeState) => ({
      vaultNoteIndexEntriesByRelativePath: { ...knowledgeState.vaultNoteIndexEntriesByRelativePath, [vaultNoteRelativePath]: vaultNoteIndexEntry },
      ...(shouldAnnounceSearchIndexChange ? { vaultSearchIndexVersion: knowledgeState.vaultSearchIndexVersion + 1 } : {}),
    }))
  }

  const syncVaultNotePaths = async () => {
    const syncStartResetGeneration = vaultKnowledgeResetGeneration
    const workspaceState = usePapelizWorkspaceStore.getState()
    const openVault = workspaceState.openVault
    if (openVault !== syncedOpenVault) {
      clearDraftReindexTimers()
      syncedOpenVault = openVault
      knownVaultNoteRelativePaths = new Set()
      papelizSearchClient.resetAndTerminate()
      usePapelizVaultKnowledgeStore.setState((knowledgeState) => ({
        indexedOpenVault: openVault,
        vaultNoteIndexEntriesByRelativePath: {},
        vaultKnowledgeBuildState: openVault === null ? 'idle' : 'building',
        vaultSearchIndexVersion: knowledgeState.vaultSearchIndexVersion + 1,
      }))
    }
    if (openVault === null || workspaceState.vaultTreeLoadState !== 'loaded') return

    const currentVaultNoteRelativePaths = new Set(
      workspaceState.vaultTreeEntries.filter((vaultTreeEntry) => vaultTreeEntry.vaultEntryKind === 'note').map((vaultTreeEntry) => vaultTreeEntry.vaultEntryRelativePath),
    )
    const removedVaultNoteRelativePaths = [...knownVaultNoteRelativePaths].filter((vaultNoteRelativePath) => !currentVaultNoteRelativePaths.has(vaultNoteRelativePath))
    const addedVaultNoteRelativePaths = [...currentVaultNoteRelativePaths].filter((vaultNoteRelativePath) => !knownVaultNoteRelativePaths.has(vaultNoteRelativePath))
    knownVaultNoteRelativePaths = currentVaultNoteRelativePaths

    if (removedVaultNoteRelativePaths.length > 0) {
      papelizSearchClient.removeVaultSearchNotes(removedVaultNoteRelativePaths)
      usePapelizVaultKnowledgeStore.setState((knowledgeState) => {
        const vaultNoteIndexEntriesByRelativePath = { ...knowledgeState.vaultNoteIndexEntriesByRelativePath }
        for (const removedVaultNoteRelativePath of removedVaultNoteRelativePaths) delete vaultNoteIndexEntriesByRelativePath[removedVaultNoteRelativePath]
        return { vaultNoteIndexEntriesByRelativePath }
      })
    }
    for (const addedVaultNoteRelativePath of addedVaultNoteRelativePaths) {
      try {
        const vaultNoteText = await readLatestPapelizVaultNoteText(openVault, addedVaultNoteRelativePath)
        if (vaultKnowledgeResetGeneration !== syncStartResetGeneration || usePapelizWorkspaceStore.getState().openVault !== openVault) return
        indexVaultNote(addedVaultNoteRelativePath, vaultNoteText, false)
      } catch {
        // A note that can't be read now is indexed when it is next opened or saved.
      }
    }
    if (vaultKnowledgeResetGeneration !== syncStartResetGeneration || usePapelizWorkspaceStore.getState().openVault !== openVault) return
    const hasSearchIndexChanged = removedVaultNoteRelativePaths.length > 0 || addedVaultNoteRelativePaths.length > 0
    usePapelizVaultKnowledgeStore.setState((knowledgeState) => ({
      vaultKnowledgeBuildState: 'ready',
      ...(hasSearchIndexChanged ? { vaultSearchIndexVersion: knowledgeState.vaultSearchIndexVersion + 1 } : {}),
    }))
  }

  const queueVaultNotePathSync = () => {
    vaultKnowledgeSyncQueue = vaultKnowledgeSyncQueue.then(syncVaultNotePaths, syncVaultNotePaths)
  }

  const unsubscribeFromWorkspace = usePapelizWorkspaceStore.subscribe((workspaceState, previousWorkspaceState) => {
    if (
      workspaceState.openVault !== previousWorkspaceState.openVault ||
      workspaceState.vaultTreeEntries !== previousWorkspaceState.vaultTreeEntries ||
      workspaceState.vaultTreeLoadState !== previousWorkspaceState.vaultTreeLoadState
    ) {
      queueVaultNotePathSync()
    }
    if (workspaceState.loadedVaultNotesByRelativePath === previousWorkspaceState.loadedVaultNotesByRelativePath) return
    const scheduledOpenVault = workspaceState.openVault
    if (scheduledOpenVault === null) return
    const scheduledResetGeneration = vaultKnowledgeResetGeneration
    for (const [vaultNoteRelativePath, loadedVaultNote] of Object.entries(workspaceState.loadedVaultNotesByRelativePath)) {
      const previousLoadedVaultNote = previousWorkspaceState.loadedVaultNotesByRelativePath[vaultNoteRelativePath]
      if (loadedVaultNote.noteLoadState !== 'loaded' || previousLoadedVaultNote?.draftVaultNoteText === loadedVaultNote.draftVaultNoteText) continue
      const pendingReindexTimer = draftReindexTimersByRelativePath.get(vaultNoteRelativePath)
      if (pendingReindexTimer !== undefined) clearTimeout(pendingReindexTimer)
      draftReindexTimersByRelativePath.set(
        vaultNoteRelativePath,
        setTimeout(() => {
          draftReindexTimersByRelativePath.delete(vaultNoteRelativePath)
          if (vaultKnowledgeResetGeneration !== scheduledResetGeneration) return
          const latestWorkspaceState = usePapelizWorkspaceStore.getState()
          if (latestWorkspaceState.openVault !== scheduledOpenVault) return
          const latestLoadedVaultNote = latestWorkspaceState.loadedVaultNotesByRelativePath[vaultNoteRelativePath]
          if (latestLoadedVaultNote?.noteLoadState === 'loaded' && knownVaultNoteRelativePaths.has(vaultNoteRelativePath)) {
            indexVaultNote(vaultNoteRelativePath, latestLoadedVaultNote.draftVaultNoteText, true)
          }
        }, papelizDraftReindexDelayMilliseconds),
      )
    }
  })

  const scheduleExternalReindexAfterPathSync = (papelizOpenVault: PapelizOpenVault, reindexedVaultNotes: readonly PapelizReindexedVaultNote[]) => {
    const scheduledResetGeneration = vaultKnowledgeResetGeneration
    vaultKnowledgeSyncQueue = vaultKnowledgeSyncQueue.then(() => {
      if (
        vaultKnowledgeResetGeneration !== scheduledResetGeneration ||
        syncedOpenVault !== papelizOpenVault ||
        usePapelizWorkspaceStore.getState().openVault !== papelizOpenVault
      ) {
        return
      }
      let hasReindexedKnownNote = false
      for (const { vaultNoteRelativePath, vaultNoteText } of reindexedVaultNotes) {
        if (!knownVaultNoteRelativePaths.has(vaultNoteRelativePath)) continue
        const loadedVaultNote = usePapelizWorkspaceStore.getState().loadedVaultNotesByRelativePath[vaultNoteRelativePath]
        const latestVaultNoteText = loadedVaultNote?.noteLoadState === 'loaded' ? loadedVaultNote.draftVaultNoteText : vaultNoteText
        indexVaultNote(vaultNoteRelativePath, latestVaultNoteText, false)
        hasReindexedKnownNote = true
      }
      if (hasReindexedKnownNote) {
        usePapelizVaultKnowledgeStore.setState((knowledgeState) => ({
          vaultSearchIndexVersion: knowledgeState.vaultSearchIndexVersion + 1,
        }))
      }
    })
  }
  activeVaultKnowledgeReindexScheduler = scheduleExternalReindexAfterPathSync

  queueVaultNotePathSync()
  return () => {
    if (activeVaultKnowledgeReindexScheduler === scheduleExternalReindexAfterPathSync) activeVaultKnowledgeReindexScheduler = null
    if (activeVaultKnowledgeSyncResetHandler === resetLocalSyncState) activeVaultKnowledgeSyncResetHandler = null
    unsubscribeFromWorkspace()
    clearDraftReindexTimers()
    resetPapelizVaultKnowledgeStateAndSearchClient()
  }
}
