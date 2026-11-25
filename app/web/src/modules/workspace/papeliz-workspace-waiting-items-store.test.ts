import { beforeEach, describe, expect, it } from 'vitest'
import { selectWorkspaceWaitingCount, usePapelizWorkspaceWaitingItemsStore, type PapelizWorkspaceWaitingItemReport } from './papeliz-workspace-waiting-items-store'

function makeWaitingItemReport(workspaceWaitingItemKey: string, workspaceWaitingItemCount: number): PapelizWorkspaceWaitingItemReport {
  return {
    workspaceWaitingItemKey,
    workspaceWaitingItemTone: 'warning',
    workspaceWaitingItemCount,
    workspaceWaitingItemTitle: 'Multiple Notes Need Review',
    workspaceWaitingItemLine: 'Changed in the same places on two devices',
    workspaceWaitingItemNoticeWords: `${workspaceWaitingItemCount} notes were changed in the same places on two devices and need your review.`,
    workspaceWaitingItemActionLabel: 'Review',
    onWorkspaceWaitingItemAction: () => undefined,
    workspaceIssueLogEntryId: 'issue-1',
  }
}

describe('what waits on the person', () => {
  beforeEach(() => {
    usePapelizWorkspaceWaitingItemsStore.setState({ workspaceWaitingItems: [] })
  })

  it('adds up for the bell’s count, keeps one row per kind, and goes when taken away', () => {
    const waitingItemsState = usePapelizWorkspaceWaitingItemsStore.getState()
    waitingItemsState.putWorkspaceWaitingItem(makeWaitingItemReport('sync-note-conflicts', 3))
    waitingItemsState.putWorkspaceWaitingItem(makeWaitingItemReport('sync-note-conflicts', 2))
    waitingItemsState.putWorkspaceWaitingItem(makeWaitingItemReport('another-kind', 1))
    expect(usePapelizWorkspaceWaitingItemsStore.getState().workspaceWaitingItems).toHaveLength(2)
    expect(selectWorkspaceWaitingCount(usePapelizWorkspaceWaitingItemsStore.getState())).toBe(3)
    waitingItemsState.removeWorkspaceWaitingItem('another-kind')
    expect(selectWorkspaceWaitingCount(usePapelizWorkspaceWaitingItemsStore.getState())).toBe(2)
  })

  it('keeps a notice set aside while no more waits, and shows it again when more does', () => {
    const waitingItemsState = usePapelizWorkspaceWaitingItemsStore.getState()
    waitingItemsState.putWorkspaceWaitingItem(makeWaitingItemReport('sync-note-conflicts', 3))
    waitingItemsState.setWorkspaceWaitingNoticeAside('sync-note-conflicts')
    waitingItemsState.putWorkspaceWaitingItem(makeWaitingItemReport('sync-note-conflicts', 2))
    expect(usePapelizWorkspaceWaitingItemsStore.getState().workspaceWaitingItems[0]?.isWorkspaceWaitingNoticeSetAside).toBe(true)
    waitingItemsState.putWorkspaceWaitingItem(makeWaitingItemReport('sync-note-conflicts', 4))
    expect(usePapelizWorkspaceWaitingItemsStore.getState().workspaceWaitingItems[0]?.isWorkspaceWaitingNoticeSetAside).toBe(false)
  })
})
