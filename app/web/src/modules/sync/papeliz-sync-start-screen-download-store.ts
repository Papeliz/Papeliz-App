import { create } from 'zustand'
import { createPapelizDesktopFolderVaultAdapter } from '../vault/papeliz-desktop-folder-vault-adapter'
import { describePapelizFolderAccessOffReason } from '../vault/papeliz-folder-access-support'
import { PapelizFolderOnDiskVaultAdapter } from '../vault/papeliz-folder-on-disk-vault-adapter'
import {
  listPapelizRecentVaults,
  readPapelizRecentDesktopVaultFolderStates,
  reopenPapelizRecentVault,
  type PapelizStartScreenRecentVault,
} from '../vault/papeliz-recent-vaults'
import {
  openPapelizDesktopVaultFolderPath,
  openPapelizVaultFolderHandle,
  papelizDownloadSyncedVaultDesktopFolderPickerTitle,
  papelizRefusedAppFolderSentence,
  papelizRefusedAppFolderTitle,
  pickPapelizDesktopFolderPath,
  pickPapelizVaultFolderHandle,
  type PapelizOpenVault,
} from '../vault/papeliz-open-vault'
import { readDesktopVaultFolderName, waitForPapelizDesktopPlatform } from '../vault/papeliz-remembered-vault-folders'
import { isPapelizVaultKeptBeyondThisTab, type PapelizVaultAdapter } from '../vault/papeliz-vault-adapter'
import { usePapelizBrowserStorageStore } from '../workspace/papeliz-browser-storage-store'
import { startPapelizWorkspaceIssueLog } from '../workspace/papeliz-workspace-issue-log-store'
import { describePapelizSyncVaultDownloadedNotice, describePapelizVaultNotFoundNotice, describePapelizVaultOpenFailedNotice } from '../workspace/papeliz-workspace-notice-catalogue'
import { isPapelizOpenVaultHeldForEncryptionChange, usePapelizWorkspaceStore } from '../workspace/papeliz-workspace-store'
import type { PapelizSyncEngine, PapelizSyncLocalVaultReading, PapelizSyncVaultEncryptionKind } from './papeliz-sync-engine-contract'
import { usePapelizSyncEngineStore } from './papeliz-sync-engine-store'
import { forgetPapelizSyncFetchedCopy, listPapelizSyncFetchedCopies, rememberPapelizSyncFetchedCopy } from './papeliz-sync-fetched-copies'
import { createPapelizSyncLocalVaultFiles } from './papeliz-sync-local-vault-files'
import { describePapelizSyncActionFailureNow } from './papeliz-sync-screen-words'
import { doesPapelizSyncVaultLinkTargetNeedStandardConfirmation } from './papeliz-sync-standard-vault-first-link'

// The synced vaults the Synced Vaults page is downloading from the start screen, by the new vault on this
// device each goes into. The vault is attached to the engine here rather than by the workspace, so it
// goes on downloading while the start screen shows Recent Vaults or another vault is open. Once it's
// all here it's detached, a notice offers Open, and its row is an ordinary recent vault. Closing the
// tab pauses it; the next start screen picks it up (resumePapelizSyncStartScreenDownloads).

// - `downloading`: files are coming in (or about to).
// - `stopped`: it stopped partway; the files already here stay, and Try again picks up from there.
export type PapelizSyncStartScreenDownloadStage = 'downloading' | 'stopped'

export interface PapelizSyncStartScreenDownload {
  papelizVaultId: string
  papelizSyncVaultId: string
  // The new vault's name on this device (a folder's own name, or the browser vault's).
  papelizVaultDisplayName: string
  // Download a copy only: Sync is turned off for it once it's all here.
  isSyncDownloadCopyOnly: boolean
  syncStartScreenDownloadStage: PapelizSyncStartScreenDownloadStage
  // From the engine's first-download progress; null until it reports.
  syncTransferredFileCount: number | null
  syncTransferFileCount: number | null
  // Cumulative bytes downloaded and total known bytes from the engine; null or omitted until known.
  syncTransferredByteCount?: number | null
  syncTransferByteCount?: number | null
  // Why it stopped, in the screens' words.
  syncStartScreenDownloadStopWords: string | null
}

interface PapelizSyncStartScreenDownloadState {
  syncStartScreenDownloadsByVaultId: Readonly<Record<string, PapelizSyncStartScreenDownload>>
}

export const usePapelizSyncStartScreenDownloadStore = create<PapelizSyncStartScreenDownloadState>()(() => ({
  syncStartScreenDownloadsByVaultId: {},
}))

// What a download holds besides its row: the engine, the vault it fills and its attachment.
interface PapelizSyncStartScreenDownloadAttachment {
  papelizSyncEngine: PapelizSyncEngine
  papelizOpenVault: PapelizOpenVault
  detachSyncFromDownloadedVault: () => void
  // The engine took the download (`downloadSyncedVaultInto` answered done). Until then Try again asks
  // for it again; after, it attaches the vault again and the engine picks up.
  isSyncDownloadTaken: boolean
}

const syncStartScreenDownloadAttachmentsByVaultId = new Map<string, PapelizSyncStartScreenDownloadAttachment>()
let stopFollowingSyncEngineSnapshot: (() => void) | null = null

// A download that closing the tab or app left unfinished, in a vault that couldn't be opened again by itself
// (a folder the browser asks about again, or a desktop folder no longer remembered): Try again opens it from its click.
const syncStartScreenDownloadsWaitingToReopenByVaultId = new Map<string, { papelizSyncEngine: PapelizSyncEngine; waitingRecentVault: PapelizStartScreenRecentVault }>()

// Why a download that closing the tab left unfinished waits, before its folder is opened again.
const papelizSyncDownloadPausedByClosingWords = 'Papeliz closed before it finished.'
// Why retrying an unfinished desktop folder download waits until the folder is chosen again from Recent Vaults.
const papelizSyncDownloadDesktopFolderNotRememberedWords = 'Papeliz needs you to choose this folder again from Recent Vaults before the download can continue.'

function changeSyncStartScreenDownload(papelizVaultId: string, syncStartScreenDownloadChange: Partial<PapelizSyncStartScreenDownload>): void {
  const syncStartScreenDownloadsByVaultId = usePapelizSyncStartScreenDownloadStore.getState().syncStartScreenDownloadsByVaultId
  const syncStartScreenDownload = syncStartScreenDownloadsByVaultId[papelizVaultId]
  if (syncStartScreenDownload === undefined) return
  usePapelizSyncStartScreenDownloadStore.setState({
    syncStartScreenDownloadsByVaultId: { ...syncStartScreenDownloadsByVaultId, [papelizVaultId]: { ...syncStartScreenDownload, ...syncStartScreenDownloadChange } },
  })
}

function forgetSyncStartScreenDownload(papelizVaultId: string): void {
  const { [papelizVaultId]: _forgottenSyncStartScreenDownload, ...otherSyncStartScreenDownloadsByVaultId } =
    usePapelizSyncStartScreenDownloadStore.getState().syncStartScreenDownloadsByVaultId
  usePapelizSyncStartScreenDownloadStore.setState({ syncStartScreenDownloadsByVaultId: otherSyncStartScreenDownloadsByVaultId })
  syncStartScreenDownloadsWaitingToReopenByVaultId.delete(papelizVaultId)
  const syncStartScreenDownloadAttachment = syncStartScreenDownloadAttachmentsByVaultId.get(papelizVaultId)
  syncStartScreenDownloadAttachmentsByVaultId.delete(papelizVaultId)
  if (syncStartScreenDownloadAttachment !== undefined) {
    syncStartScreenDownloadAttachment.detachSyncFromDownloadedVault()
    // A browser vault holds this tab's open lock until its adapter closes; opening it later takes it again.
    syncStartScreenDownloadAttachment.papelizOpenVault.papelizVaultAdapter.closeVaultAdapter?.()
  }
  if (syncStartScreenDownloadAttachmentsByVaultId.size === 0) {
    stopFollowingSyncEngineSnapshot?.()
    stopFollowingSyncEngineSnapshot = null
  }
}

function attachSyncToDownloadedVault(papelizSyncEngine: PapelizSyncEngine, papelizOpenVault: PapelizOpenVault): () => void {
  const papelizVaultKind = papelizOpenVault.papelizVaultAdapter.papelizVaultKind
  if (!isPapelizVaultKeptBeyondThisTab(papelizVaultKind)) return () => undefined
  return papelizSyncEngine.attachSyncToOpenVault({
    papelizVaultId: papelizOpenVault.papelizVaultId,
    papelizVaultKind,
    papelizVaultDisplayName: papelizOpenVault.papelizVaultDisplayName,
    syncLocalVaultFiles: createPapelizSyncLocalVaultFiles(papelizOpenVault.papelizVaultAdapter, {
      papelizVaultId: papelizOpenVault.papelizVaultId,
      isVaultHeldForEncryptionChange: () =>
        isPapelizOpenVaultHeldForEncryptionChange() && usePapelizWorkspaceStore.getState().openVault?.papelizVaultId === papelizOpenVault.papelizVaultId,
    }),
  })
}

// Why a download that is still underway can't go on, or null while it can.
function describeSyncStartScreenDownloadStop(syncLocalVault: PapelizSyncLocalVaultReading): string | null {
  switch (syncLocalVault.syncVaultStatus.syncStatusKind) {
    case 'offline':
      return 'Can’t reach Sync.'
    case 'signed-out':
      return 'Signed out of Sync.'
    case 'account-banned':
      return 'This Sync account is closed.'
    // Unlock is in the gear's Synced vaults; the start page has the gear.
    case 'locked':
      return 'Locked. Unlock it in Settings › Sync.'
    default:
      return null
  }
}

// Opens a downloaded vault from the notice's Open, the way Recent Vaults does. Runs from its click, so
// a folder can be asked for again.
export async function openPapelizSyncDownloadedVaultFromClick(papelizVaultId: string): Promise<void> {
  const { openVaultInWorkspace, showWorkspaceIssueNotice } = usePapelizWorkspaceStore.getState()
  const openDownloadedIssueLog = startPapelizWorkspaceIssueLog('vaults')
  openDownloadedIssueLog.addIssueStep('Opening the downloaded vault')
  const downloadedRecentVault = (await listPapelizRecentVaults(true)).find((recentVault) => recentVault.papelizVaultId === papelizVaultId)
  if (downloadedRecentVault === undefined) {
    openDownloadedIssueLog.addIssueStep('It’s no longer among the recent vaults', 'error')
    showWorkspaceIssueNotice(describePapelizVaultNotFoundNotice(null), openDownloadedIssueLog)
    return
  }
  if (downloadedRecentVault.papelizRecentVaultKind === 'browser-vault-in-opfs') usePapelizBrowserStorageStore.getState().askBrowserToKeepStorage()
  const openVaultResult = await reopenPapelizRecentVault(downloadedRecentVault)
  if (openVaultResult.openVaultOutcome === 'failed') {
    openDownloadedIssueLog.addIssueStep('It didn’t open', 'error')
    showWorkspaceIssueNotice(describePapelizVaultOpenFailedNotice(openVaultResult.openVaultFailureMessage), openDownloadedIssueLog)
  }
  if (openVaultResult.openVaultOutcome !== 'opened') return
  await openVaultInWorkspace(openVaultResult.papelizOpenVault, { firstVaultNoteRelativePathToOpen: null, firstNoteViewMode: 'md-view', expandAllTopLevelFolders: false })
}

async function finishSyncStartScreenDownload(papelizVaultId: string): Promise<void> {
  const syncStartScreenDownload = usePapelizSyncStartScreenDownloadStore.getState().syncStartScreenDownloadsByVaultId[papelizVaultId]
  const syncStartScreenDownloadAttachment = syncStartScreenDownloadAttachmentsByVaultId.get(papelizVaultId)
  if (syncStartScreenDownload === undefined || syncStartScreenDownloadAttachment === undefined) return
  if (syncStartScreenDownload.isSyncDownloadCopyOnly) await syncStartScreenDownloadAttachment.papelizSyncEngine.turnSyncOffForVault(papelizVaultId)
  forgetSyncStartScreenDownload(papelizVaultId)
  const downloadIssueLog = startPapelizWorkspaceIssueLog('sync')
  downloadIssueLog.addIssueStep(`Downloaded “${syncStartScreenDownload.papelizVaultDisplayName}” from Sync`)
  if (syncStartScreenDownload.isSyncDownloadCopyOnly) downloadIssueLog.addIssueStep('Turned Sync off for this copy')
  downloadIssueLog.addIssueStep('Ready on this device')
  usePapelizWorkspaceStore
    .getState()
    .showWorkspaceIssueNotice(describePapelizSyncVaultDownloadedNotice(syncStartScreenDownload.papelizVaultDisplayName, syncStartScreenDownload.isSyncDownloadCopyOnly), downloadIssueLog, {
      workspaceNoticeActionLabel: 'Open',
      onWorkspaceNoticeAction: () => void openPapelizSyncDownloadedVaultFromClick(papelizVaultId),
    })
}

// Each new snapshot moves the downloads on: their progress, a stop, or the end.
function followSyncEngineSnapshotForDownloads(papelizSyncEngine: PapelizSyncEngine): void {
  const syncLocalVaults = papelizSyncEngine.getSyncEngineSnapshot().syncLocalVaults
  for (const syncStartScreenDownload of Object.values(usePapelizSyncStartScreenDownloadStore.getState().syncStartScreenDownloadsByVaultId)) {
    const syncStartScreenDownloadAttachment = syncStartScreenDownloadAttachmentsByVaultId.get(syncStartScreenDownload.papelizVaultId)
    if (syncStartScreenDownloadAttachment?.papelizSyncEngine !== papelizSyncEngine || !syncStartScreenDownloadAttachment.isSyncDownloadTaken) continue
    const downloadedSyncLocalVault = syncLocalVaults.find((syncLocalVault) => syncLocalVault.papelizVaultId === syncStartScreenDownload.papelizVaultId)
    if (downloadedSyncLocalVault === undefined) continue
    const syncVaultTransferProgress = downloadedSyncLocalVault.syncVaultTransferProgress
    if (syncVaultTransferProgress === null) {
      if (downloadedSyncLocalVault.syncVaultStatus.syncStatusKind === 'synced') void finishSyncStartScreenDownload(syncStartScreenDownload.papelizVaultId)
      continue
    }
    const syncStartScreenDownloadStopWords = describeSyncStartScreenDownloadStop(downloadedSyncLocalVault)
    changeSyncStartScreenDownload(syncStartScreenDownload.papelizVaultId, {
      syncStartScreenDownloadStage: syncStartScreenDownloadStopWords === null ? 'downloading' : 'stopped',
      syncStartScreenDownloadStopWords,
      syncTransferredFileCount: syncVaultTransferProgress.syncTransferredFileCount,
      syncTransferFileCount: syncVaultTransferProgress.syncTransferFileCount,
      syncTransferredByteCount: syncVaultTransferProgress.syncTransferredByteCount ?? null,
      syncTransferByteCount: syncVaultTransferProgress.syncTransferByteCount ?? null,
    })
  }
}

// Asks the engine for the download; a refusal stops it with the reason.
async function askSyncEngineForStartScreenDownload(papelizVaultId: string): Promise<void> {
  const syncStartScreenDownload = usePapelizSyncStartScreenDownloadStore.getState().syncStartScreenDownloadsByVaultId[papelizVaultId]
  const syncStartScreenDownloadAttachment = syncStartScreenDownloadAttachmentsByVaultId.get(papelizVaultId)
  if (syncStartScreenDownload === undefined || syncStartScreenDownloadAttachment === undefined) return
  changeSyncStartScreenDownload(papelizVaultId, { syncStartScreenDownloadStage: 'downloading', syncStartScreenDownloadStopWords: null })
  const syncDownloadOutcome = await syncStartScreenDownloadAttachment.papelizSyncEngine.downloadSyncedVaultInto(syncStartScreenDownload.papelizSyncVaultId, papelizVaultId)
  if (syncDownloadOutcome.syncActionOutcome === 'failed') {
    changeSyncStartScreenDownload(papelizVaultId, { syncStartScreenDownloadStage: 'stopped', syncStartScreenDownloadStopWords: describePapelizSyncActionFailureNow(syncDownloadOutcome) })
    return
  }
  syncStartScreenDownloadAttachment.isSyncDownloadTaken = true
  followSyncEngineSnapshotForDownloads(syncStartScreenDownloadAttachment.papelizSyncEngine)
}

export interface PapelizSyncStartScreenDownloadRequest {
  papelizSyncEngine: PapelizSyncEngine
  // The new, empty vault on this device: a folder just picked, or a browser vault just made.
  papelizOpenVault: PapelizOpenVault
  papelizSyncVaultId: string
  isSyncDownloadCopyOnly: boolean
  // When known, a first link to a Standard vault requires explicit confirmation before starting.
  syncVaultEncryptionKind?: PapelizSyncVaultEncryptionKind
  isStandardVaultFirstLinkConfirmed?: boolean
}

function addSyncStartScreenDownloadRow(syncStartScreenDownload: Pick<PapelizSyncStartScreenDownload, 'papelizVaultId' | 'papelizSyncVaultId' | 'papelizVaultDisplayName' | 'isSyncDownloadCopyOnly'>): void {
  usePapelizSyncStartScreenDownloadStore.setState((syncStartScreenDownloadState) => ({
    syncStartScreenDownloadsByVaultId: {
      ...syncStartScreenDownloadState.syncStartScreenDownloadsByVaultId,
      [syncStartScreenDownload.papelizVaultId]: {
        ...syncStartScreenDownload,
        syncStartScreenDownloadStage: 'downloading',
        syncTransferredFileCount: null,
        syncTransferFileCount: null,
        syncTransferredByteCount: null,
        syncTransferByteCount: null,
        syncStartScreenDownloadStopWords: null,
      },
    },
  }))
}

function followSyncEngineSnapshotWhileDownloading(papelizSyncEngine: PapelizSyncEngine): void {
  if (stopFollowingSyncEngineSnapshot === null) {
    stopFollowingSyncEngineSnapshot = papelizSyncEngine.subscribeToSyncEngineSnapshot(() => followSyncEngineSnapshotForDownloads(papelizSyncEngine))
  }
}

export async function startPapelizSyncStartScreenDownload({
  papelizSyncEngine,
  papelizOpenVault,
  papelizSyncVaultId,
  isSyncDownloadCopyOnly,
  syncVaultEncryptionKind,
  isStandardVaultFirstLinkConfirmed,
}: PapelizSyncStartScreenDownloadRequest): Promise<void> {
  if (
    doesPapelizSyncVaultLinkTargetNeedStandardConfirmation(
      papelizSyncVaultId,
      syncVaultEncryptionKind,
      papelizSyncEngine.getSyncEngineSnapshot().syncLinkedLocalVaults,
      isStandardVaultFirstLinkConfirmed,
    )
  ) {
    return
  }
  const { papelizVaultId } = papelizOpenVault
  addSyncStartScreenDownloadRow({ papelizVaultId, papelizSyncVaultId, papelizVaultDisplayName: papelizOpenVault.papelizVaultDisplayName, isSyncDownloadCopyOnly })
  // Kept from the start, so a copy whose download picks up after the tab closed stays a copy.
  if (isSyncDownloadCopyOnly) rememberPapelizSyncFetchedCopy({ papelizVaultId, papelizSyncVaultId })
  syncStartScreenDownloadAttachmentsByVaultId.set(papelizVaultId, {
    papelizSyncEngine,
    papelizOpenVault,
    detachSyncFromDownloadedVault: attachSyncToDownloadedVault(papelizSyncEngine, papelizOpenVault),
    isSyncDownloadTaken: false,
  })
  followSyncEngineSnapshotWhileDownloading(papelizSyncEngine)
  await askSyncEngineForStartScreenDownload(papelizVaultId)
}

// Opens a vault whose first download closing the tab or app left unfinished, and attaches it, so the engine
// picks up where it was. A vault that doesn't open waits for Try again.
async function reopenSyncStartScreenDownloadVault(papelizSyncEngine: PapelizSyncEngine, unfinishedRecentVault: PapelizStartScreenRecentVault): Promise<void> {
  const { papelizVaultId } = unfinishedRecentVault
  const openVaultResult = await reopenPapelizRecentVault(unfinishedRecentVault)
  if (usePapelizSyncStartScreenDownloadStore.getState().syncStartScreenDownloadsByVaultId[papelizVaultId] === undefined) {
    if (openVaultResult.openVaultOutcome === 'opened') openVaultResult.papelizOpenVault.papelizVaultAdapter.closeVaultAdapter?.()
    return
  }
  if (openVaultResult.openVaultOutcome !== 'opened') {
    syncStartScreenDownloadsWaitingToReopenByVaultId.set(papelizVaultId, { papelizSyncEngine, waitingRecentVault: unfinishedRecentVault })
    changeSyncStartScreenDownload(papelizVaultId, {
      syncStartScreenDownloadStage: 'stopped',
      syncStartScreenDownloadStopWords: openVaultResult.openVaultOutcome === 'failed' ? openVaultResult.openVaultFailureMessage : papelizSyncDownloadPausedByClosingWords,
    })
    return
  }
  syncStartScreenDownloadsWaitingToReopenByVaultId.delete(papelizVaultId)
  // Attached under the id its link has, whatever the folder's remembering gave back.
  const papelizOpenVault: PapelizOpenVault = { ...openVaultResult.papelizOpenVault, papelizVaultId }
  syncStartScreenDownloadAttachmentsByVaultId.set(papelizVaultId, {
    papelizSyncEngine,
    papelizOpenVault,
    detachSyncFromDownloadedVault: attachSyncToDownloadedVault(papelizSyncEngine, papelizOpenVault),
    isSyncDownloadTaken: true,
  })
  followSyncEngineSnapshotWhileDownloading(papelizSyncEngine)
  followSyncEngineSnapshotForDownloads(papelizSyncEngine)
}

// On the start screen, once the engine has loaded and Recent Vaults are read: each vault whose first
// download closing the tab or app left unfinished gets its row back and picks up where it was. A browser
// vault, a browser folder still permitted, or a remembered desktop folder goes on by itself; any other
// folder waits for Try again. A vault open in the workspace is left to the workspace, and a vault no
// longer in Recent Vaults is left alone.
export async function resumePapelizSyncStartScreenDownloads(papelizSyncEngine: PapelizSyncEngine, recentVaults: readonly PapelizStartScreenRecentVault[]): Promise<void> {
  const fetchedCopyVaultIds = new Set(listPapelizSyncFetchedCopies().map((fetchedCopy) => fetchedCopy.papelizVaultId))
  const workspaceOpenVaultId = usePapelizWorkspaceStore.getState().openVault?.papelizVaultId ?? null
  const unfinishedDownloadEntries: Array<{ papelizVaultId: string; papelizSyncVaultId: string; unfinishedRecentVault: PapelizStartScreenRecentVault }> = []
  for (const syncLinkedLocalVault of papelizSyncEngine.getSyncEngineSnapshot().syncLinkedLocalVaults) {
    const { papelizVaultId, papelizSyncVaultId } = syncLinkedLocalVault
    if (!syncLinkedLocalVault.isFirstDownloadUnfinished || papelizVaultId === workspaceOpenVaultId) continue
    if (usePapelizSyncStartScreenDownloadStore.getState().syncStartScreenDownloadsByVaultId[papelizVaultId] !== undefined) continue
    const unfinishedRecentVault = recentVaults.find((recentVault) => recentVault.papelizVaultId === papelizVaultId)
    if (unfinishedRecentVault === undefined) continue
    unfinishedDownloadEntries.push({ papelizVaultId, papelizSyncVaultId, unfinishedRecentVault })
  }
  const unfinishedDesktopRecentVaults = unfinishedDownloadEntries
    .map((unfinishedDownloadEntry) => unfinishedDownloadEntry.unfinishedRecentVault)
    .filter((recentVault) => recentVault.papelizRecentVaultKind === 'desktop-folder-on-disk')
  const desktopVaultFolderStatesByVaultId =
    unfinishedDesktopRecentVaults.length > 0 ? await readPapelizRecentDesktopVaultFolderStates(unfinishedDesktopRecentVaults) : new Map()
  for (const { papelizVaultId, papelizSyncVaultId, unfinishedRecentVault } of unfinishedDownloadEntries) {
    if (usePapelizSyncStartScreenDownloadStore.getState().syncStartScreenDownloadsByVaultId[papelizVaultId] !== undefined) continue
    addSyncStartScreenDownloadRow({
      papelizVaultId,
      papelizSyncVaultId,
      papelizVaultDisplayName: unfinishedRecentVault.papelizVaultDisplayName,
      isSyncDownloadCopyOnly: fetchedCopyVaultIds.has(papelizVaultId),
    })
    if (unfinishedRecentVault.papelizRecentVaultKind === 'desktop-folder-on-disk') {
      const desktopVaultFolderState = desktopVaultFolderStatesByVaultId.get(papelizVaultId)
      if (desktopVaultFolderState === 'remembered') {
        await reopenSyncStartScreenDownloadVault(papelizSyncEngine, unfinishedRecentVault)
        continue
      }
      syncStartScreenDownloadsWaitingToReopenByVaultId.set(papelizVaultId, { papelizSyncEngine, waitingRecentVault: unfinishedRecentVault })
      changeSyncStartScreenDownload(papelizVaultId, {
        syncStartScreenDownloadStage: 'stopped',
        syncStartScreenDownloadStopWords:
          desktopVaultFolderState === 'inside-papeliz-app-folders'
            ? `${papelizRefusedAppFolderTitle}. ${papelizRefusedAppFolderSentence}`
            : papelizSyncDownloadPausedByClosingWords,
      })
      continue
    }
    const isFolderStillAllowed =
      unfinishedRecentVault.papelizRecentVaultKind === 'browser-vault-in-opfs' ||
      (await unfinishedRecentVault.papelizVaultFolderHandle.queryPermission({ mode: 'readwrite' }).catch(() => 'denied')) === 'granted'
    if (!isFolderStillAllowed) {
      syncStartScreenDownloadsWaitingToReopenByVaultId.set(papelizVaultId, { papelizSyncEngine, waitingRecentVault: unfinishedRecentVault })
      changeSyncStartScreenDownload(papelizVaultId, { syncStartScreenDownloadStage: 'stopped', syncStartScreenDownloadStopWords: papelizSyncDownloadPausedByClosingWords })
      continue
    }
    await reopenSyncStartScreenDownloadVault(papelizSyncEngine, unfinishedRecentVault)
  }
}

// Try again on a stopped row: opens the vault again if closing the tab left it shut, asks for the
// download again if the engine never took it, otherwise attaches the vault again so the engine picks
// up where it stopped. Runs from its click, so a folder can be asked for again.
export async function retryPapelizSyncStartScreenDownload(papelizVaultId: string): Promise<void> {
  const syncStartScreenDownloadWaitingToReopen = syncStartScreenDownloadsWaitingToReopenByVaultId.get(papelizVaultId)
  if (syncStartScreenDownloadWaitingToReopen !== undefined) {
    if (syncStartScreenDownloadWaitingToReopen.waitingRecentVault.papelizRecentVaultKind === 'desktop-folder-on-disk') {
      const desktopVaultFolderState = (
        await readPapelizRecentDesktopVaultFolderStates([syncStartScreenDownloadWaitingToReopen.waitingRecentVault])
      ).get(papelizVaultId)
      if (desktopVaultFolderState === 'inside-papeliz-app-folders') {
        changeSyncStartScreenDownload(papelizVaultId, {
          syncStartScreenDownloadStage: 'stopped',
          syncStartScreenDownloadStopWords: `${papelizRefusedAppFolderTitle}. ${papelizRefusedAppFolderSentence}`,
        })
        return
      }
      if (desktopVaultFolderState === 'not-remembered') {
        changeSyncStartScreenDownload(papelizVaultId, {
          syncStartScreenDownloadStage: 'stopped',
          syncStartScreenDownloadStopWords: papelizSyncDownloadDesktopFolderNotRememberedWords,
        })
        return
      }
    }
    changeSyncStartScreenDownload(papelizVaultId, { syncStartScreenDownloadStage: 'downloading', syncStartScreenDownloadStopWords: null })
    await reopenSyncStartScreenDownloadVault(syncStartScreenDownloadWaitingToReopen.papelizSyncEngine, syncStartScreenDownloadWaitingToReopen.waitingRecentVault)
    return
  }
  const syncStartScreenDownloadAttachment = syncStartScreenDownloadAttachmentsByVaultId.get(papelizVaultId)
  if (syncStartScreenDownloadAttachment === undefined) return
  if (!syncStartScreenDownloadAttachment.isSyncDownloadTaken) {
    await askSyncEngineForStartScreenDownload(papelizVaultId)
    return
  }
  changeSyncStartScreenDownload(papelizVaultId, { syncStartScreenDownloadStage: 'downloading', syncStartScreenDownloadStopWords: null })
  syncStartScreenDownloadAttachment.detachSyncFromDownloadedVault()
  syncStartScreenDownloadAttachment.detachSyncFromDownloadedVault = attachSyncToDownloadedVault(
    syncStartScreenDownloadAttachment.papelizSyncEngine,
    syncStartScreenDownloadAttachment.papelizOpenVault,
  )
  followSyncEngineSnapshotForDownloads(syncStartScreenDownloadAttachment.papelizSyncEngine)
}

// A synced vault downloads only into a vault with nothing in it yet: no notes, folders or other files
// (Papeliz's own `.papeliz/` aside). A vault with notes joins a synced vault through Connect instead.
export async function isPapelizVaultEmptyForSyncDownload(papelizVaultAdapter: PapelizVaultAdapter): Promise<boolean> {
  const [vaultTreeEntries, vaultAttachmentFileRelativePaths] = await Promise.all([
    papelizVaultAdapter.listVaultTreeEntries({ isEveryHiddenVaultEntryListed: true }),
    papelizVaultAdapter.listVaultAttachmentFileRelativePaths(),
  ])
  const isPapelizOwnVaultEntry = (vaultEntryRelativePath: string) => vaultEntryRelativePath === '.papeliz' || vaultEntryRelativePath.startsWith('.papeliz/')
  return vaultTreeEntries.every((vaultTreeEntry) => isPapelizOwnVaultEntry(vaultTreeEntry.vaultEntryRelativePath)) && vaultAttachmentFileRelativePaths.length === 0
}

// Folder Storage for a download: the folder window, then the folder picked, only when it's empty. A
// folder with notes is turned down before it's remembered, so it doesn't join Recent Vaults (one that
// was there already stays as it was). Must run from a click.
export async function pickEmptyPapelizVaultFolderForSyncDownload(): Promise<{ papelizOpenVault: PapelizOpenVault } | { syncDownloadFolderRefusalWords: string }> {
  const papelizDesktopPlatform = await waitForPapelizDesktopPlatform()
  if (papelizDesktopPlatform !== null) {
    const desktopFolderPickResult = await pickPapelizDesktopFolderPath(papelizDesktopPlatform, papelizDownloadSyncedVaultDesktopFolderPickerTitle)
    if (!('desktopFolderPickOutcome' in desktopFolderPickResult)) {
      if (desktopFolderPickResult.openVaultOutcome === 'cancelled') return { syncDownloadFolderRefusalWords: 'No folder picked.' }
      if (desktopFolderPickResult.openVaultOutcome === 'failed') return { syncDownloadFolderRefusalWords: desktopFolderPickResult.openVaultFailureMessage }
      return { syncDownloadFolderRefusalWords: describePapelizFolderAccessOffReason('chooser-unavailable') }
    }
    const { pickedDesktopFolderPath } = desktopFolderPickResult
    const pickedDesktopFolderName = readDesktopVaultFolderName(pickedDesktopFolderPath)
    const desktopFolderVaultAdapter = createPapelizDesktopFolderVaultAdapter(pickedDesktopFolderPath, papelizDesktopPlatform.desktopFileSystem)
    if (!(await isPapelizVaultEmptyForSyncDownload(desktopFolderVaultAdapter).catch(() => false))) {
      return { syncDownloadFolderRefusalWords: `“${pickedDesktopFolderName}” isn’t empty. Pick an empty folder, or make a new one in the folder window.` }
    }
    const openVaultResult = await openPapelizDesktopVaultFolderPath(pickedDesktopFolderPath, papelizDesktopPlatform, { isDesktopVaultFolderJustPicked: true })
    if (openVaultResult.openVaultOutcome === 'opened') return { papelizOpenVault: openVaultResult.papelizOpenVault }
    return { syncDownloadFolderRefusalWords: openVaultResult.openVaultOutcome === 'failed' ? openVaultResult.openVaultFailureMessage : 'No folder picked.' }
  }
  const vaultFolderPickResult = await pickPapelizVaultFolderHandle()
  if (!('vaultFolderPickOutcome' in vaultFolderPickResult)) {
    if (vaultFolderPickResult.openVaultOutcome === 'cancelled') return { syncDownloadFolderRefusalWords: 'No folder picked.' }
    if (vaultFolderPickResult.openVaultOutcome === 'chooser-unavailable') return { syncDownloadFolderRefusalWords: describePapelizFolderAccessOffReason('chooser-unavailable') }
    return { syncDownloadFolderRefusalWords: vaultFolderPickResult.openVaultFailureMessage }
  }
  const { papelizVaultFolderHandle } = vaultFolderPickResult
  if (!(await isPapelizVaultEmptyForSyncDownload(new PapelizFolderOnDiskVaultAdapter(papelizVaultFolderHandle)).catch(() => false))) {
    return { syncDownloadFolderRefusalWords: `“${papelizVaultFolderHandle.name}” isn’t empty. Pick an empty folder, or make a new one in the folder window.` }
  }
  const openVaultResult = await openPapelizVaultFolderHandle(papelizVaultFolderHandle)
  if (openVaultResult.openVaultOutcome === 'opened') return { papelizOpenVault: openVaultResult.papelizOpenVault }
  return { syncDownloadFolderRefusalWords: openVaultResult.openVaultOutcome === 'failed' ? openVaultResult.openVaultFailureMessage : 'No folder picked.' }
}

// A vault deleted from this device (Delete in the Hidden list): this device stops syncing it and
// forgets it was a copy, so the Synced Vaults page offers its synced vault again rather than calling it on
// this device. The synced copy on the account is untouched.
export function forgetPapelizSyncLinksOfDeletedVault(papelizVaultId: string): void {
  forgetPapelizSyncFetchedCopy(papelizVaultId)
  const papelizSyncEngine = usePapelizSyncEngineStore.getState().papelizSyncEngine
  if (papelizSyncEngine?.getSyncEngineSnapshot().syncLinkedLocalVaults.some((syncLinkedLocalVault) => syncLinkedLocalVault.papelizVaultId === papelizVaultId)) {
    void papelizSyncEngine.turnSyncOffForVault(papelizVaultId)
  }
}

// Tests start each case from nothing.
export function resetPapelizSyncStartScreenDownloadsForTests(): void {
  for (const syncStartScreenDownloadAttachment of syncStartScreenDownloadAttachmentsByVaultId.values()) syncStartScreenDownloadAttachment.detachSyncFromDownloadedVault()
  syncStartScreenDownloadAttachmentsByVaultId.clear()
  syncStartScreenDownloadsWaitingToReopenByVaultId.clear()
  stopFollowingSyncEngineSnapshot?.()
  stopFollowingSyncEngineSnapshot = null
  usePapelizSyncStartScreenDownloadStore.setState({ syncStartScreenDownloadsByVaultId: {} })
}
