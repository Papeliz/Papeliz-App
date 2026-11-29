import { lazy, Suspense, useEffect } from 'react'
import { joinPapelizClassNames } from '../ui/papeliz-class-names'
import { getVaultEntryName, isVaultNoteFileName } from '../vault/papeliz-vault-relative-paths'
import { startPapelizWorkspaceIssueLog, type PapelizWorkspaceIssueLogRecorder } from '../workspace/papeliz-workspace-issue-log-store'
import {
  addPapelizWorkspaceNoticeFailureToIssueLog,
  describePapelizSyncBothVersionsKeptNotice,
  describePapelizSyncEditKeptOverDeleteNotice,
  describePapelizSyncFileTooLargeNotice,
  describePapelizSyncMovedToTrashElsewhereNotice,
  describePapelizSyncTurnOnFailedNotice,
  readPapelizSyncNoticeFailureReason,
  type PapelizWorkspaceNoticeContent,
} from '../workspace/papeliz-workspace-notice-catalogue'
import { usePapelizWorkspaceStore } from '../workspace/papeliz-workspace-store'
import { usePapelizSyncClockTime } from './papeliz-sync-clock'
import { isPapelizSyncUsedOnThisDevice, readPapelizSyncDevFakeEngineScenarioText, usePapelizSyncEngineSnapshot, usePapelizSyncEngineStore } from './papeliz-sync-engine-store'
import type { PapelizSyncEngineEvent } from './papeliz-sync-engine-contract'
import { showPapelizSyncMissingFiles } from './papeliz-sync-flow-store'
import { createPapelizSyncLocalVaultFiles } from './papeliz-sync-local-vault-files'
import { turnPapelizSyncOnForNewVaultWhenWaiting } from './papeliz-sync-new-vault-turn-on'
import { followPapelizSyncNoteConflictsWaitingOnYou } from './papeliz-sync-note-conflicts-waiting-item'
import { canPapelizSyncCarryVaultAdapter } from './papeliz-sync-vault-on-disk-encryption'
import { describePapelizSyncActionFailureNow, describePapelizSyncStatusForStatusBar } from './papeliz-sync-screen-words'
import { requestPapelizSettingsGearSyncPage } from './papeliz-sync-settings-gear-request-store'
import { papelizSyncStatusIcons } from './papeliz-sync-status-icons'
import { PapelizSyncNowButton } from './papeliz-sync-vault-sync-mode-and-sync-now'
import { reportPapelizSyncVaultFileSaved, reportPapelizSyncVaultNoteLeft, sendWaitingPapelizSyncChangesNow } from './papeliz-sync-workspace-reports'
import { isPapelizVaultKeptBeyondThisTab } from '../vault/papeliz-vault-adapter'
import { isPapelizEyePreviewerVaultId } from '../workspace/papeliz-eye-previewer-vault-id'
import { usePapelizSyncEnginePreviewStore } from './papeliz-sync-engine-preview-store'

// Sync in the workspace's status bar: the open vault's sync state beside the note's save state (A:
// an icon and a word, the icon alone below 640 px) with Sync Now beside it, and the connection between
// the workspace and the engine. Nothing shows, and nothing of Sync loads, until this device has used Sync.

// Sync's dialogs load with the rest of Sync's screens, only once the engine has.
const PapelizSyncDialogHost = lazy(() => import('./papeliz-sync-dialog-host').then((syncDialogHostModule) => ({ default: syncDialogHostModule.PapelizSyncDialogHost })))

export function PapelizSyncStatusBarIndicator({ papelizVaultId }: { papelizVaultId: string }) {
  const syncEngineReading = usePapelizSyncEngineSnapshot()
  const syncClockTime = usePapelizSyncClockTime()
  const openVaultDisplayName = usePapelizWorkspaceStore((workspaceState) => workspaceState.openVault?.papelizVaultDisplayName ?? '')
  const openVaultSyncReading = syncEngineReading?.syncEngineSnapshot.syncLocalVaults.find((syncLocalVault) => syncLocalVault.papelizVaultId === papelizVaultId)
  if (openVaultSyncReading === undefined || syncEngineReading === null) return null
  const syncStatusDescription = describePapelizSyncStatusForStatusBar(
    openVaultSyncReading.syncVaultStatus,
    openVaultSyncReading.syncVaultTransferProgress?.syncTransferredFileCount ?? null,
    openVaultSyncReading.syncVaultTransferProgress?.syncTransferFileCount ?? null,
    syncClockTime,
    syncEngineReading.syncEngineSnapshot.syncAccount,
  )
  const SyncStatusIcon = papelizSyncStatusIcons[syncStatusDescription.syncStatusIconKind]
  // Files missing here open their dialog; every other state opens the Sync page.
  const isMissingFilesStatus = openVaultSyncReading.syncVaultStatus.syncStatusKind === 'files-missing'
  // Sync Now, in either sync mode, wherever a press can sync or fetch: not while paused here, locked,
  // offline, ended or with files missing; waiting while the account is paused or a first transfer runs.
  const openVaultSyncStatus = openVaultSyncReading.syncVaultStatus
  const isSyncNowShown =
    openVaultSyncStatus.syncStatusKind === 'synced' ||
    openVaultSyncStatus.syncStatusKind === 'syncing' ||
    openVaultSyncStatus.syncStatusKind === 'to-settle' ||
    openVaultSyncStatus.syncStatusKind === 'waiting'
  const isSyncNowWaiting = openVaultSyncReading.syncVaultTransferProgress !== null || syncEngineReading.syncEngineSnapshot.syncAccount?.isSyncAccountPaused === true
  const { papelizSyncEngine } = syncEngineReading
  return (
    <>
      <button
        type="button"
        title={syncStatusDescription.syncStatusTitle}
        aria-label={`${syncStatusDescription.syncStatusWord}. ${isMissingFilesStatus ? 'Choose what to do' : 'Open Sync settings'}`}
        onClick={isMissingFilesStatus ? () => showPapelizSyncMissingFiles(papelizVaultId) : requestPapelizSettingsGearSyncPage}
        className={joinPapelizClassNames(
          'flex flex-none items-center gap-1.5 rounded-full underline-offset-2 hover:underline focus-visible:outline-white',
          syncStatusDescription.isSyncStatusAttention && 'font-semibold text-white underline',
        )}
      >
        <SyncStatusIcon
          className={joinPapelizClassNames('size-[13px] flex-none', syncStatusDescription.syncStatusIconKind === 'syncing' && 'animate-spin [animation-duration:2s]')}
          aria-hidden="true"
        />
        <span className="max-sm:hidden">{syncStatusDescription.syncStatusWord}</span>
      </button>
      {isSyncNowShown && (
        <PapelizSyncNowButton
          papelizVaultDisplayName={openVaultDisplayName}
          isVaultSyncing={openVaultSyncStatus.syncStatusKind === 'syncing'}
          isSyncNowDisabled={isSyncNowWaiting}
          syncNowButtonPlace="status-bar"
          className="-ml-1"
          onSyncNowPress={async () => {
            const syncNowOutcome = await papelizSyncEngine.syncVaultNow(papelizVaultId)
            return syncNowOutcome.syncActionOutcome === 'failed' ? describePapelizSyncActionFailureNow(syncNowOutcome) : null
          }}
        />
      )}
    </>
  )
}

// A note or another file, as the notice names it.
function readSyncEventNoticeEntryKind(vaultFileRelativePath: string): 'note' | 'file' {
  return isVaultNoteFileName(getVaultEntryName(vaultFileRelativePath)) ? 'note' : 'file'
}

// The notice for one engine event, with its log written as the event arrives.
function describeSyncEngineEventForNotice(syncEngineEvent: PapelizSyncEngineEvent): { syncEventNoticeContent: PapelizWorkspaceNoticeContent; syncEventIssueLog: PapelizWorkspaceIssueLogRecorder } | null {
  if (syncEngineEvent.syncEngineEventKind === 'signed-in') return null
  const syncEventIssueLog = startPapelizWorkspaceIssueLog('sync')
  const syncEventFileName = getVaultEntryName(syncEngineEvent.vaultFileRelativePath)
  const syncEventEntryKind = readSyncEventNoticeEntryKind(syncEngineEvent.vaultFileRelativePath)
  switch (syncEngineEvent.syncEngineEventKind) {
    case 'attachment-kept-both':
      syncEventIssueLog.addIssueStep(`Got changes to “${syncEventFileName}” from another device`)
      syncEventIssueLog.addIssueDetail(`${syncEngineEvent.vaultFileRelativePath}, ${syncEngineEvent.keptOtherCopyRelativePath}`, 'files')
      syncEventIssueLog.addIssueStep('This device changed it too')
      syncEventIssueLog.addIssueStep(`Saved the other version as “${getVaultEntryName(syncEngineEvent.keptOtherCopyRelativePath)}”`, 'warn')
      return {
        syncEventNoticeContent: describePapelizSyncBothVersionsKeptNotice(syncEventFileName, getVaultEntryName(syncEngineEvent.keptOtherCopyRelativePath), syncEventEntryKind),
        syncEventIssueLog,
      }
    case 'edit-kept-over-delete':
      syncEventIssueLog.addIssueStep(`Another device deleted “${syncEventFileName}”`)
      syncEventIssueLog.addIssueDetail(syncEngineEvent.vaultFileRelativePath, 'files')
      syncEventIssueLog.addIssueStep('This device had changed it since')
      syncEventIssueLog.addIssueStep(`Kept “${syncEventFileName}”`, 'warn')
      return { syncEventNoticeContent: describePapelizSyncEditKeptOverDeleteNotice(syncEventFileName, syncEventEntryKind), syncEventIssueLog }
    case 'moved-to-trash-by-other-device':
      syncEventIssueLog.addIssueStep('Got a change from another device')
      syncEventIssueLog.addIssueDetail(`${syncEngineEvent.vaultFileRelativePath} → ${syncEngineEvent.vaultTrashRelativePath}`, 'files')
      syncEventIssueLog.addIssueStep(`Moved “${syncEventFileName}” to this vault’s trash`, 'warn')
      return { syncEventNoticeContent: describePapelizSyncMovedToTrashElsewhereNotice(syncEventFileName, syncEventEntryKind), syncEventIssueLog }
    case 'file-too-large-to-sync':
      syncEventIssueLog.addIssueStep(`Syncing “${syncEventFileName}”`)
      syncEventIssueLog.addIssueDetail(syncEngineEvent.vaultFileRelativePath, 'files')
      syncEventIssueLog.addIssueStep('It’s larger than your plan allows')
      syncEventIssueLog.addIssueStep('Kept it on this device only', 'warn')
      return { syncEventNoticeContent: describePapelizSyncFileTooLargeNotice(syncEventFileName), syncEventIssueLog }
  }
}

// Mounted once in the status bar, which is there while a vault is open. It loads the engine at start
// when this device has signed in to Sync before, attaches the open vault, tells the engine about
// saves and the notes left, and sends what's waiting when the tab is left.
export function PapelizSyncWorkspaceConnection() {
  const livePapelizSyncEngine = usePapelizSyncEngineStore((syncEngineState) => syncEngineState.papelizSyncEngine)
  const loadPapelizSyncEngine = usePapelizSyncEngineStore((syncEngineState) => syncEngineState.loadPapelizSyncEngine)
  const openVault = usePapelizWorkspaceStore((workspaceState) => workspaceState.openVault)
  // The eye previewer's made-up vault (development builds only) is never attached to the live engine: only to the made-up
  // engine the previewer holds for it, if any.
  const previewPapelizSyncEngine = usePapelizSyncEnginePreviewStore((syncEnginePreviewState) => syncEnginePreviewState.heldSyncEnginePreview?.previewPapelizSyncEngine ?? null)
  const papelizSyncEngine = openVault !== null && isPapelizEyePreviewerVaultId(openVault.papelizVaultId) ? previewPapelizSyncEngine : livePapelizSyncEngine
  const showWorkspaceIssueNotice = usePapelizWorkspaceStore((workspaceState) => workspaceState.showWorkspaceIssueNotice)

  useEffect(() => {
    if (isPapelizSyncUsedOnThisDevice() || readPapelizSyncDevFakeEngineScenarioText() !== null) void loadPapelizSyncEngine()
  }, [loadPapelizSyncEngine])

  useEffect(() => {
    if (papelizSyncEngine === null || openVault === null) return
    const papelizVaultKind = openVault.papelizVaultAdapter.papelizVaultKind
    // The sample vault never syncs, nor does a file opened on its own.
    if (!isPapelizVaultKeptBeyondThisTab(papelizVaultKind)) return
    const reportNewVaultSyncTurnOn = () => {
      // Written as it starts; shown only if it fails.
      const syncTurnOnIssueLog = startPapelizWorkspaceIssueLog('sync')
      syncTurnOnIssueLog.addIssueStep(`Asked to enable Sync for “${openVault.papelizVaultDisplayName}”`)
      syncTurnOnIssueLog.addIssueStep('Sending the vault to Sync')
      void turnPapelizSyncOnForNewVaultWhenWaiting(papelizSyncEngine, openVault)?.then((newVaultSyncTurnOnOutcome) => {
        if (newVaultSyncTurnOnOutcome.syncActionOutcome === 'failed') {
          const syncTurnOnFailureReason = readPapelizSyncNoticeFailureReason(newVaultSyncTurnOnOutcome.syncActionFailureKind, newVaultSyncTurnOnOutcome.syncActionFailureMessage)
          addPapelizWorkspaceNoticeFailureToIssueLog(syncTurnOnIssueLog, 'request', syncTurnOnFailureReason)
          showWorkspaceIssueNotice(
            describePapelizSyncTurnOnFailedNotice(openVault.papelizVaultDisplayName, syncTurnOnFailureReason, describePapelizSyncActionFailureNow(newVaultSyncTurnOnOutcome)),
            syncTurnOnIssueLog,
          )
        }
      })
    }
    // Nor does a vault encrypted on disk: the engine would read its files decrypted. One that synced before
    // it was encrypted stops syncing here, and its synced copy stays as it was.
    if (!canPapelizSyncCarryVaultAdapter(openVault.papelizVaultAdapter)) {
      reportNewVaultSyncTurnOn()
      return
    }
    const detachSyncFromOpenVault = papelizSyncEngine.attachSyncToOpenVault({
      papelizVaultId: openVault.papelizVaultId,
      papelizVaultKind,
      papelizVaultDisplayName: openVault.papelizVaultDisplayName,
      syncLocalVaultFiles: createPapelizSyncLocalVaultFiles(openVault.papelizVaultAdapter),
    })
    // A vault New Vault just made with "Sync This Vault" on starts syncing now that it is attached.
    reportNewVaultSyncTurnOn()
    return detachSyncFromOpenVault
  }, [papelizSyncEngine, openVault, showWorkspaceIssueNotice])

  // A note saved from its tab (it went from saving to saved), and a note left for another one.
  // Renames, moves, the trash, copies, new notes, Papeliz's own files and the Assistant's writes to
  // notes that aren't open are reported by the workspace store itself (papeliz-sync-workspace-reports.ts).
  useEffect(() => {
    if (papelizSyncEngine === null) return
    return usePapelizWorkspaceStore.subscribe((workspaceState, previousWorkspaceState) => {
      const currentOpenVault = workspaceState.openVault
      if (currentOpenVault === null || currentOpenVault !== previousWorkspaceState.openVault) return
      for (const [vaultNoteRelativePath, loadedVaultNote] of Object.entries(workspaceState.loadedVaultNotesByRelativePath)) {
        const previousLoadedVaultNote = previousWorkspaceState.loadedVaultNotesByRelativePath[vaultNoteRelativePath]
        if (previousLoadedVaultNote?.noteSaveState === 'saving' && loadedVaultNote.noteSaveState === 'saved') {
          reportPapelizSyncVaultFileSaved(currentOpenVault.papelizVaultId, vaultNoteRelativePath)
        }
      }
      const previousActiveVaultNoteRelativePath = previousWorkspaceState.activeVaultNoteRelativePath
      if (previousActiveVaultNoteRelativePath === null || previousActiveVaultNoteRelativePath === workspaceState.activeVaultNoteRelativePath) return
      // A rename moves the open note's path but keeps its session: that isn't leaving it.
      const previousActiveLoadedNote = previousWorkspaceState.loadedVaultNotesByRelativePath[previousActiveVaultNoteRelativePath]
      const currentActiveLoadedNote =
        workspaceState.activeVaultNoteRelativePath === null ? undefined : workspaceState.loadedVaultNotesByRelativePath[workspaceState.activeVaultNoteRelativePath]
      if (previousActiveLoadedNote !== undefined && previousActiveLoadedNote.loadedNoteSessionId === currentActiveLoadedNote?.loadedNoteSessionId) return
      reportPapelizSyncVaultNoteLeft(currentOpenVault.papelizVaultId, previousActiveVaultNoteRelativePath)
    })
  }, [papelizSyncEngine])

  // Leaving the tab or closing Papeliz: the open note counts as left, and what's waiting goes now.
  useEffect(() => {
    if (papelizSyncEngine === null) return
    const sendWaitingChangesOnLeaving = () => {
      const { openVault: currentOpenVault, activeVaultNoteRelativePath } = usePapelizWorkspaceStore.getState()
      if (currentOpenVault !== null && activeVaultNoteRelativePath !== null) reportPapelizSyncVaultNoteLeft(currentOpenVault.papelizVaultId, activeVaultNoteRelativePath)
      sendWaitingPapelizSyncChangesNow()
    }
    const sendWaitingChangesWhenHidden = () => {
      if (document.visibilityState === 'hidden') sendWaitingChangesOnLeaving()
    }
    document.addEventListener('visibilitychange', sendWaitingChangesWhenHidden)
    window.addEventListener('pagehide', sendWaitingChangesOnLeaving)
    return () => {
      document.removeEventListener('visibilitychange', sendWaitingChangesWhenHidden)
      window.removeEventListener('pagehide', sendWaitingChangesOnLeaving)
    }
  }, [papelizSyncEngine])

  // One-off notices about the open vault, as toasts.
  const openVaultId = openVault?.papelizVaultId ?? null
  useEffect(() => {
    if (papelizSyncEngine === null) return
    return papelizSyncEngine.subscribeToSyncEngineEvents((syncEngineEvent) => {
      if ('papelizVaultId' in syncEngineEvent && syncEngineEvent.papelizVaultId !== openVaultId) return
      const syncEngineEventNotice = describeSyncEngineEventForNotice(syncEngineEvent)
      if (syncEngineEventNotice !== null) showWorkspaceIssueNotice(syncEngineEventNotice.syncEventNoticeContent, syncEngineEventNotice.syncEventIssueLog)
    })
  }, [papelizSyncEngine, openVaultId, showWorkspaceIssueNotice])

  // The open vault's notes in conflict wait on the person: a notice that stays, and a row under the bell.
  useEffect(() => {
    if (papelizSyncEngine === null || openVaultId === null) return
    return followPapelizSyncNoteConflictsWaitingOnYou(papelizSyncEngine, openVaultId)
  }, [papelizSyncEngine, openVaultId])

  if (papelizSyncEngine === null) return null
  return (
    <Suspense fallback={null}>
      <PapelizSyncDialogHost isSyncDialogDrawnInPlace={false} />
    </Suspense>
  )
}
