import { beforeEach, describe, expect, it } from 'vitest'
import { readPapelizWorkspaceIssueAction, usePapelizWorkspaceIssueLogStore } from '../workspace/papeliz-workspace-issue-log-store'
import { selectWorkspaceWaitingCount, usePapelizWorkspaceWaitingItemsStore } from '../workspace/papeliz-workspace-waiting-items-store'
import { createPapelizSyncFakeEngine } from './papeliz-sync-fake-engine'
import { resetPapelizSyncFlowsForTests, usePapelizSyncFlowStore } from './papeliz-sync-flow-store'
import { followPapelizSyncNoteConflictsWaitingOnYou, papelizSyncNoteConflictsWaitingItemKey } from './papeliz-sync-note-conflicts-waiting-item'

// The open vault's notes in conflict, as what waits on the person: the notice that stays and the bell's row, with one
// issue in the log that changes in place until every note is resolved.

const settleFakeCalls = () => new Promise((resolveSettled) => setTimeout(resolveSettled, 0))

function readNoteConflictsWaitingItem() {
  return usePapelizWorkspaceWaitingItemsStore.getState().workspaceWaitingItems.find((waitingItem) => waitingItem.workspaceWaitingItemKey === papelizSyncNoteConflictsWaitingItemKey)
}

function readIssueLogEntry(workspaceIssueLogEntryId: string | undefined) {
  return usePapelizWorkspaceIssueLogStore.getState().workspaceIssueLogEntries.find((issueLogEntry) => issueLogEntry.workspaceIssueLogEntryId === workspaceIssueLogEntryId)
}

describe('notes in conflict, waiting on the person', () => {
  beforeEach(() => {
    usePapelizWorkspaceWaitingItemsStore.setState({ workspaceWaitingItems: [] })
    usePapelizWorkspaceIssueLogStore.setState({ workspaceIssueLogEntries: [] })
    resetPapelizSyncFlowsForTests()
  })

  it('wait under the bell with Review, in S09’s words, and log what was found once', () => {
    const papelizSyncFakeEngine = createPapelizSyncFakeEngine({ fakeEngineScenario: 'on' })
    papelizSyncFakeEngine.addFakeSyncNoteClash('vault-b', 'Elsewhere.md')
    const stopFollowingEmptyVault = followPapelizSyncNoteConflictsWaitingOnYou(papelizSyncFakeEngine, 'vault-a')
    expect(readNoteConflictsWaitingItem()).toBeUndefined()
    stopFollowingEmptyVault()

    // Opened with two notes in conflict already.
    papelizSyncFakeEngine.addFakeSyncNoteClash('vault-a', 'Welcome.md')
    papelizSyncFakeEngine.addFakeSyncNoteClash('vault-a', 'Launch Plan.md')
    const stopFollowing = followPapelizSyncNoteConflictsWaitingOnYou(papelizSyncFakeEngine, 'vault-a')
    expect(readNoteConflictsWaitingItem()).toMatchObject({
      workspaceWaitingItemTone: 'warning',
      workspaceWaitingItemCount: 2,
      workspaceWaitingItemTitle: 'Multiple Notes Need Review',
      workspaceWaitingItemLine: 'Changed in the same places on two devices',
      workspaceWaitingItemNoticeWords: '2 notes were changed in the same places on two devices and need your review.',
      workspaceWaitingItemActionLabel: 'Review',
      isWorkspaceWaitingNoticeSetAside: false,
    })
    expect(selectWorkspaceWaitingCount(usePapelizWorkspaceWaitingItemsStore.getState())).toBe(2)
    expect(usePapelizWorkspaceIssueLogStore.getState().workspaceIssueLogEntries).toHaveLength(1)

    const noteConflictsIssue = readIssueLogEntry(readNoteConflictsWaitingItem()?.workspaceIssueLogEntryId)
    expect(noteConflictsIssue).toMatchObject({
      workspaceNoticeTone: 'warning',
      issueWindowTitle: 'Multiple Notes Need Review',
      issueFixStepsHeading: 'How to Resolve',
      issueFixSteps: ['Select Review.', 'Choose which version to keep for each note.'],
      issueActionLabel: 'Review',
    })
    expect(noteConflictsIssue?.issueLogLines.filter((issueLogLine) => issueLogLine.isIssueLogLineInShortLog).map((issueLogLine) => issueLogLine.issueLogLineWords)).toEqual([
      'Found changes to the same lines in 2 notes',
      'Saved every version of those 2 notes',
      'Waiting for your review',
    ])
    expect(noteConflictsIssue?.issueLogLines.every((issueLogLine) => !issueLogLine.issueLogLineWords.endsWith('.') || issueLogLine.issueLogLineWords.startsWith('Showed the notice'))).toBe(true)

    // Review, in the window or under the bell, opens the conflict flow on the vault's notes in conflict.
    readPapelizWorkspaceIssueAction(noteConflictsIssue?.workspaceIssueLogEntryId ?? '')?.()
    expect(usePapelizSyncFlowStore.getState().syncNoteConflictFlow).toMatchObject({
      papelizVaultId: 'vault-a',
      conflictFlowStep: { conflictFlowStepKind: 'list' },
      conflictFlowSyncClashIds: ['pzclash-fake-2', 'pzclash-fake-3'],
    })
    stopFollowing()
    expect(readNoteConflictsWaitingItem()).toBeUndefined()

    // Followed again in the same tab (the vault opened again, or the screen drawn again): the same issue goes on.
    const stopFollowingAgain = followPapelizSyncNoteConflictsWaitingOnYou(papelizSyncFakeEngine, 'vault-a')
    expect(readNoteConflictsWaitingItem()?.workspaceIssueLogEntryId).toBe(noteConflictsIssue?.workspaceIssueLogEntryId)
    expect(usePapelizWorkspaceIssueLogStore.getState().workspaceIssueLogEntries).toHaveLength(1)
    stopFollowingAgain()
  })

  it('stay set aside while fewer wait, come back when more arrive, and go once every note is resolved', async () => {
    const papelizSyncFakeEngine = createPapelizSyncFakeEngine({ fakeEngineScenario: 'on' })
    const stopFollowing = followPapelizSyncNoteConflictsWaitingOnYou(papelizSyncFakeEngine, 'vault-a')
    const welcomeClash = papelizSyncFakeEngine.addFakeSyncNoteClash('vault-a', 'Welcome.md')
    papelizSyncFakeEngine.addFakeSyncNoteClash('vault-a', 'Launch Plan.md')
    const noteConflictsIssueId = readNoteConflictsWaitingItem()?.workspaceIssueLogEntryId
    usePapelizWorkspaceWaitingItemsStore.getState().setWorkspaceWaitingNoticeAside(papelizSyncNoteConflictsWaitingItemKey)

    void papelizSyncFakeEngine.settleSyncNoteClash(welcomeClash.papelizSyncClashId, 'settled')
    await settleFakeCalls()
    expect(readNoteConflictsWaitingItem()).toMatchObject({
      workspaceWaitingItemCount: 1,
      workspaceWaitingItemTitle: 'Note Needs Review',
      workspaceWaitingItemLine: 'Changed in the same place on two devices',
      isWorkspaceWaitingNoticeSetAside: true,
      workspaceIssueLogEntryId: noteConflictsIssueId,
    })
    expect(readIssueLogEntry(noteConflictsIssueId)).toMatchObject({ issueWindowTitle: 'Note Needs Review', issueFixSteps: ['Select Review.', 'Choose which version to keep.'] })
    expect(readIssueLogEntry(noteConflictsIssueId)?.issueLogLines.map((issueLogLine) => issueLogLine.issueLogLineWords)).toContain('Resolved “Welcome”')

    papelizSyncFakeEngine.addFakeSyncNoteClash('vault-a', 'Reading List.md')
    expect(readNoteConflictsWaitingItem()).toMatchObject({ workspaceWaitingItemCount: 2, isWorkspaceWaitingNoticeSetAside: false })
    expect(usePapelizWorkspaceIssueLogStore.getState().workspaceIssueLogEntries).toHaveLength(1)
    expect(readIssueLogEntry(noteConflictsIssueId)?.issueLogLines.map((issueLogLine) => issueLogLine.issueLogLineWords).slice(-2)).toEqual([
      'Found changes to the same lines in “Reading List” too',
      '2 notes still waiting for your review',
    ])

    const openSyncClashIds = papelizSyncFakeEngine.getSyncEngineSnapshot().syncNoteClashesToSettle.map((syncNoteClash) => syncNoteClash.papelizSyncClashId)
    void papelizSyncFakeEngine.settleSyncNoteClashes(openSyncClashIds.map((papelizSyncClashId) => ({ papelizSyncClashId, keptSyncNoteClashVersionId: 'kept', settledNoteText: 'settled' })))
    await settleFakeCalls()
    expect(readNoteConflictsWaitingItem()).toBeUndefined()
    expect(readIssueLogEntry(noteConflictsIssueId)?.issueLogLines.at(-1)?.issueLogLineWords).toBe('Every note in conflict is resolved')
    stopFollowing()
  })
})
