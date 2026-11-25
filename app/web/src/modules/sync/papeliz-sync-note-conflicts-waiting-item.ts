import { getVaultNoteTitle } from '../vault/papeliz-vault-relative-paths'
import { startPapelizWorkspaceIssueLog, usePapelizWorkspaceIssueLogStore, type PapelizWorkspaceIssueLogLine } from '../workspace/papeliz-workspace-issue-log-store'
import { describePapelizSyncNoteConflictsNotice, describePapelizSyncNoteConflictsWaitingLine } from '../workspace/papeliz-workspace-notice-catalogue'
import { usePapelizWorkspaceStore } from '../workspace/papeliz-workspace-store'
import { usePapelizWorkspaceWaitingItemsStore } from '../workspace/papeliz-workspace-waiting-items-store'
import type { PapelizSyncEngine, PapelizSyncNoteClashSummary } from './papeliz-sync-engine-contract'
import { openPapelizSyncNoteConflictFlow } from './papeliz-sync-flow-store'
import { papelizSyncNoteConflictsNoticeWords } from './papeliz-sync-screen-words'

// The open vault's notes in conflict, as something that waits on the person (S09): the workspace's amber notice that
// stays until every note is resolved, and the bell's row under Waiting on You, both with Review, which opens the
// conflict flow on its list. The issue is written to the log once, when its notes first show in this tab, and changes in
// place as notes are resolved or more arrive, until none is left.

export const papelizSyncNoteConflictsWaitingItemKey = 'sync-note-conflicts'

// For as long as the tab lives, each vault's issue still waiting and the notes it was written for, so following the
// vault again (it was opened again, or the screen was drawn again) goes on with the same issue instead of a second one.
const papelizSyncNoteConflictsIssuesByVaultId = new Map<string, { workspaceIssueLogEntryId: string; shownSyncNoteClashes: readonly PapelizSyncNoteClashSummary[] }>()

function describeSyncNoteConflictCount(conflictNoteCount: number): string {
  return conflictNoteCount === 1 ? '1 note' : `${conflictNoteCount.toLocaleString('en-US')} notes`
}

function writeSyncNoteConflictsLogLine(issueLogLineWords: string, issueLogLineLevel: PapelizWorkspaceIssueLogLine['issueLogLineLevel'] = 'info'): PapelizWorkspaceIssueLogLine {
  return { issueLogLineAt: Date.now(), issueLogLineLevel, issueLogLineSource: 'sync', issueLogLineWords, issueLogLineKind: 'event', isIssueLogLineInShortLog: true }
}

// Follows the engine for one open vault until stopped, which takes its row and notice away (the vault closed, or Sync
// stopped here).
export function followPapelizSyncNoteConflictsWaitingOnYou(papelizSyncEngine: PapelizSyncEngine, papelizVaultId: string): () => void {
  const rememberedNoteConflictsIssue = papelizSyncNoteConflictsIssuesByVaultId.get(papelizVaultId)
  const isRememberedIssueStillLogged =
    rememberedNoteConflictsIssue !== undefined &&
    usePapelizWorkspaceIssueLogStore
      .getState()
      .workspaceIssueLogEntries.some((issueLogEntry) => issueLogEntry.workspaceIssueLogEntryId === rememberedNoteConflictsIssue.workspaceIssueLogEntryId)
  let shownSyncNoteClashes: readonly PapelizSyncNoteClashSummary[] = isRememberedIssueStillLogged ? rememberedNoteConflictsIssue.shownSyncNoteClashes : []
  let workspaceIssueLogEntryId: string | null = isRememberedIssueStillLogged ? rememberedNoteConflictsIssue.workspaceIssueLogEntryId : null
  let isWaitingItemPut = false

  // Review opens the conflict flow on the vault's notes in conflict as they are when pressed.
  const reviewSyncNoteConflicts = () => {
    const vaultSyncClashIds = papelizSyncEngine
      .getSyncEngineSnapshot()
      .syncNoteClashesToSettle.filter((syncNoteClash) => syncNoteClash.papelizVaultId === papelizVaultId)
      .map((syncNoteClash) => syncNoteClash.papelizSyncClashId)
    if (vaultSyncClashIds.length > 0) openPapelizSyncNoteConflictFlow(papelizVaultId, vaultSyncClashIds)
  }

  const followSyncEngineSnapshot = () => {
    const vaultSyncNoteClashes = papelizSyncEngine.getSyncEngineSnapshot().syncNoteClashesToSettle.filter((syncNoteClash) => syncNoteClash.papelizVaultId === papelizVaultId)
    const shownSyncClashIds = new Set(shownSyncNoteClashes.map((syncNoteClash) => syncNoteClash.papelizSyncClashId))
    const vaultSyncClashIds = new Set(vaultSyncNoteClashes.map((syncNoteClash) => syncNoteClash.papelizSyncClashId))
    const arrivedSyncNoteClashes = vaultSyncNoteClashes.filter((syncNoteClash) => !shownSyncClashIds.has(syncNoteClash.papelizSyncClashId))
    const resolvedSyncNoteClashes = shownSyncNoteClashes.filter((syncNoteClash) => !vaultSyncClashIds.has(syncNoteClash.papelizSyncClashId))
    const hasNoteConflictsChanged = arrivedSyncNoteClashes.length > 0 || resolvedSyncNoteClashes.length > 0
    if (!hasNoteConflictsChanged && (isWaitingItemPut || vaultSyncNoteClashes.length === 0)) return
    shownSyncNoteClashes = vaultSyncNoteClashes
    const conflictNoteCount = vaultSyncNoteClashes.length
    const issueLogState = usePapelizWorkspaceIssueLogStore.getState()

    if (conflictNoteCount === 0) {
      if (workspaceIssueLogEntryId !== null) {
        issueLogState.reviseWorkspaceIssueLogEntry(workspaceIssueLogEntryId, (issueLogEntry) => ({
          ...issueLogEntry,
          issueLogLines: [
            ...issueLogEntry.issueLogLines,
            ...resolvedSyncNoteClashes.map((syncNoteClash) => writeSyncNoteConflictsLogLine(`Resolved “${getVaultNoteTitle(syncNoteClash.vaultNoteRelativePath)}”`)),
            writeSyncNoteConflictsLogLine('Every note in conflict is resolved'),
          ],
        }))
      }
      workspaceIssueLogEntryId = null
      papelizSyncNoteConflictsIssuesByVaultId.delete(papelizVaultId)
      isWaitingItemPut = false
      usePapelizWorkspaceWaitingItemsStore.getState().removeWorkspaceWaitingItem(papelizSyncNoteConflictsWaitingItemKey)
      return
    }

    const noteConflictsNoticeContent = describePapelizSyncNoteConflictsNotice(conflictNoteCount)
    if (workspaceIssueLogEntryId === null) {
      const noteConflictsIssueLog = startPapelizWorkspaceIssueLog('sync')
      noteConflictsIssueLog.addIssueStep(`Found changes to the same lines in ${describeSyncNoteConflictCount(conflictNoteCount)}`, 'warn')
      noteConflictsIssueLog.addIssueDetail(vaultSyncNoteClashes.map((syncNoteClash) => syncNoteClash.vaultNoteRelativePath).join(', '), 'files')
      for (const syncNoteClash of vaultSyncNoteClashes) {
        noteConflictsIssueLog.addIssueDetail(`“${getVaultNoteTitle(syncNoteClash.vaultNoteRelativePath)}” was changed on ${syncNoteClash.syncNoteClashVersions.length} devices`)
      }
      const isEveryClashBetweenTwoVersions = vaultSyncNoteClashes.every((syncNoteClash) => syncNoteClash.syncNoteClashVersions.length === 2)
      noteConflictsIssueLog.addIssueStep(
        `Saved ${isEveryClashBetweenTwoVersions ? 'both versions' : 'every version'} of ${conflictNoteCount === 1 ? 'that note' : `those ${describeSyncNoteConflictCount(conflictNoteCount)}`}`,
      )
      noteConflictsIssueLog.addIssueStep('Waiting for your review')
      workspaceIssueLogEntryId = usePapelizWorkspaceStore.getState().recordWorkspaceWaitingIssue(noteConflictsNoticeContent, noteConflictsIssueLog, {
        workspaceNoticeActionLabel: papelizSyncNoteConflictsNoticeWords.reviewButtonLabel,
        onWorkspaceNoticeAction: reviewSyncNoteConflicts,
      })
    } else if (hasNoteConflictsChanged) {
      issueLogState.reviseWorkspaceIssueLogEntry(workspaceIssueLogEntryId, (issueLogEntry) => ({
        ...issueLogEntry,
        workspaceNoticeWords: noteConflictsNoticeContent.workspaceNoticeWords,
        issueWindowTitle: noteConflictsNoticeContent.issueWindowTitle,
        issueWindowLine: noteConflictsNoticeContent.issueWindowLine,
        issueFixSteps: noteConflictsNoticeContent.issueFixSteps,
        issueLogLines: [
          ...issueLogEntry.issueLogLines,
          ...resolvedSyncNoteClashes.map((syncNoteClash) => writeSyncNoteConflictsLogLine(`Resolved “${getVaultNoteTitle(syncNoteClash.vaultNoteRelativePath)}”`)),
          ...arrivedSyncNoteClashes.map((syncNoteClash) =>
            writeSyncNoteConflictsLogLine(`Found changes to the same lines in “${getVaultNoteTitle(syncNoteClash.vaultNoteRelativePath)}” too`, 'warn'),
          ),
          writeSyncNoteConflictsLogLine(`${describeSyncNoteConflictCount(conflictNoteCount)} still waiting for your review`),
        ],
      }))
    }
    papelizSyncNoteConflictsIssuesByVaultId.set(papelizVaultId, { workspaceIssueLogEntryId, shownSyncNoteClashes: vaultSyncNoteClashes })
    isWaitingItemPut = true
    usePapelizWorkspaceWaitingItemsStore.getState().putWorkspaceWaitingItem({
      workspaceWaitingItemKey: papelizSyncNoteConflictsWaitingItemKey,
      workspaceWaitingItemTone: 'warning',
      workspaceWaitingItemCount: conflictNoteCount,
      workspaceWaitingItemTitle: noteConflictsNoticeContent.issueWindowTitle,
      workspaceWaitingItemLine: describePapelizSyncNoteConflictsWaitingLine(conflictNoteCount),
      workspaceWaitingItemNoticeWords: noteConflictsNoticeContent.workspaceNoticeWords,
      workspaceWaitingItemActionLabel: papelizSyncNoteConflictsNoticeWords.reviewButtonLabel,
      onWorkspaceWaitingItemAction: reviewSyncNoteConflicts,
      workspaceIssueLogEntryId,
    })
  }

  followSyncEngineSnapshot()
  const stopFollowingSyncEngineSnapshot = papelizSyncEngine.subscribeToSyncEngineSnapshot(followSyncEngineSnapshot)
  return () => {
    stopFollowingSyncEngineSnapshot()
    usePapelizWorkspaceWaitingItemsStore.getState().removeWorkspaceWaitingItem(papelizSyncNoteConflictsWaitingItemKey)
  }
}
