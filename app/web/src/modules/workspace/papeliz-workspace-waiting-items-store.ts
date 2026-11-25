import { create } from 'zustand'
import type { PapelizWorkspaceNoticeTone } from './papeliz-workspace-issue-log-store'

// What waits on the person in the open vault: today, notes Sync found in conflict. Each one shows a notice that
// doesn't count down and stays at the bottom right until it is dealt with, under any other notices; its small X sets
// it aside. Set aside or not, it is listed under the top bar bell's Waiting on You, with its action, and the bell's
// count adds up what waits. The part of the app that knows (Sync) puts it here and takes it away once it is done.

export interface PapelizWorkspaceWaitingItem {
  // One per kind of thing waiting, such as "sync-note-conflicts".
  workspaceWaitingItemKey: string
  workspaceWaitingItemTone: PapelizWorkspaceNoticeTone
  // How many things wait under it (notes to review): the bell's count.
  workspaceWaitingItemCount: number
  // The bell's row: its title over a short line.
  workspaceWaitingItemTitle: string
  workspaceWaitingItemLine: string
  // The notice that stays.
  workspaceWaitingItemNoticeWords: string
  workspaceWaitingItemActionLabel: string
  onWorkspaceWaitingItemAction: () => void
  // Its issue in the log, which the notice's More Info opens.
  workspaceIssueLogEntryId: string
  // Set aside by the notice's X: listed under the bell only, until more comes to wait.
  isWorkspaceWaitingNoticeSetAside: boolean
}

export type PapelizWorkspaceWaitingItemReport = Omit<PapelizWorkspaceWaitingItem, 'isWorkspaceWaitingNoticeSetAside'>

interface PapelizWorkspaceWaitingItemsState {
  workspaceWaitingItems: PapelizWorkspaceWaitingItem[]
  // Adds the item or brings it up to date. A notice set aside stays aside, unless more now waits than when it was set
  // aside.
  putWorkspaceWaitingItem: (waitingItemReport: PapelizWorkspaceWaitingItemReport) => void
  removeWorkspaceWaitingItem: (workspaceWaitingItemKey: string) => void
  setWorkspaceWaitingNoticeAside: (workspaceWaitingItemKey: string) => void
}

export const usePapelizWorkspaceWaitingItemsStore = create<PapelizWorkspaceWaitingItemsState>()((setWaitingItemsState) => ({
  workspaceWaitingItems: [],
  putWorkspaceWaitingItem: (waitingItemReport) =>
    setWaitingItemsState((waitingItemsState) => {
      const earlierWaitingItem = waitingItemsState.workspaceWaitingItems.find(
        (waitingItem) => waitingItem.workspaceWaitingItemKey === waitingItemReport.workspaceWaitingItemKey,
      )
      const reportedWaitingItem: PapelizWorkspaceWaitingItem = {
        ...waitingItemReport,
        isWorkspaceWaitingNoticeSetAside:
          earlierWaitingItem !== undefined &&
          earlierWaitingItem.isWorkspaceWaitingNoticeSetAside &&
          waitingItemReport.workspaceWaitingItemCount <= earlierWaitingItem.workspaceWaitingItemCount,
      }
      return {
        workspaceWaitingItems:
          earlierWaitingItem === undefined
            ? [...waitingItemsState.workspaceWaitingItems, reportedWaitingItem]
            : waitingItemsState.workspaceWaitingItems.map((waitingItem) => (waitingItem === earlierWaitingItem ? reportedWaitingItem : waitingItem)),
      }
    }),
  removeWorkspaceWaitingItem: (workspaceWaitingItemKey) =>
    setWaitingItemsState((waitingItemsState) => ({
      workspaceWaitingItems: waitingItemsState.workspaceWaitingItems.filter((waitingItem) => waitingItem.workspaceWaitingItemKey !== workspaceWaitingItemKey),
    })),
  setWorkspaceWaitingNoticeAside: (workspaceWaitingItemKey) =>
    setWaitingItemsState((waitingItemsState) => ({
      workspaceWaitingItems: waitingItemsState.workspaceWaitingItems.map((waitingItem) =>
        waitingItem.workspaceWaitingItemKey === workspaceWaitingItemKey ? { ...waitingItem, isWorkspaceWaitingNoticeSetAside: true } : waitingItem,
      ),
    })),
}))

// The bell's count: everything that waits, added up.
export function selectWorkspaceWaitingCount(waitingItemsState: Pick<PapelizWorkspaceWaitingItemsState, 'workspaceWaitingItems'>): number {
  return waitingItemsState.workspaceWaitingItems.reduce((waitingCount, waitingItem) => waitingCount + waitingItem.workspaceWaitingItemCount, 0)
}
