import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  formatPapelizWorkspaceIssueClock,
  readPapelizWorkspaceIssueAction,
  startPapelizWorkspaceIssueLog,
  usePapelizWorkspaceIssueLogStore,
  writePapelizWorkspaceIssueLogText,
  type PapelizWorkspaceIssueLogEntry,
} from './papeliz-workspace-issue-log-store'

function makeIssueLogEntry(workspaceIssueLogEntryId: string, issueShownAt: number): PapelizWorkspaceIssueLogEntry {
  return {
    workspaceIssueLogEntryId,
    workspaceNoticeTone: 'success',
    workspaceNoticeWords: 'Created “Plan” successfully.',
    issueWindowTitle: 'Your Note Was Created',
    issueWindowLine: null,
    issueFixSteps: [],
    issueFailure: null,
    issueActionLabel: null,
    issueLogLines: [],
    issueShownAt,
  }
}

describe('an issue’s log', () => {
  beforeEach(() => {
    usePapelizWorkspaceIssueLogStore.setState({ workspaceIssueLogEntries: [] })
  })

  it('writes each line at the moment it happens, the steps in the short log and the rest in the full log only', () => {
    vi.useFakeTimers({ now: new Date(2026, 10, 24, 9, 41, 7, 120) })
    try {
      const issueLogRecorder = startPapelizWorkspaceIssueLog('notes')
      issueLogRecorder.addIssueStep('Saving “Welcome”')
      vi.advanceTimersByTime(250)
      issueLogRecorder.addIssueDetail('Projects/Welcome.md', 'files')
      issueLogRecorder.addIssueStep('The write failed because the disk is full', 'error')
      issueLogRecorder.addIssueFailure('disk-full', 'QuotaExceededError: The quota has been exceeded.')
      expect(issueLogRecorder.recordedIssueLogLines.map((issueLogLine) => [issueLogLine.issueLogLineSource, issueLogLine.issueLogLineKind, issueLogLine.isIssueLogLineInShortLog])).toEqual([
        ['notes', 'event', true],
        ['files', 'files', false],
        ['notes', 'event', true],
        ['notes', 'error', false],
      ])
      expect(formatPapelizWorkspaceIssueClock(issueLogRecorder.recordedIssueLogLines[1]?.issueLogLineAt ?? 0, true)).toBe('09:41:07.370')
      expect(issueLogRecorder.recordedIssueFailure).toEqual({ issueFailureCode: 'disk-full', issueFailureMessage: 'QuotaExceededError: The quota has been exceeded.', issueFailureAt: Date.now() })
    } finally {
      vi.useRealTimers()
    }
  })

  it('keeps the newest first, drops what is older than 30 days, and holds each action for this tab', () => {
    const currentTime = Date.now()
    const issueAction = vi.fn()
    usePapelizWorkspaceIssueLogStore.getState().addWorkspaceIssueLogEntry(makeIssueLogEntry('older', currentTime - 31 * 24 * 60 * 60 * 1000), null)
    usePapelizWorkspaceIssueLogStore.getState().addWorkspaceIssueLogEntry(makeIssueLogEntry('earlier', currentTime - 60_000), null)
    usePapelizWorkspaceIssueLogStore.getState().addWorkspaceIssueLogEntry(makeIssueLogEntry('newest', currentTime), issueAction)
    expect(usePapelizWorkspaceIssueLogStore.getState().workspaceIssueLogEntries.map((issueLogEntry) => issueLogEntry.workspaceIssueLogEntryId)).toEqual(['newest', 'earlier'])
    readPapelizWorkspaceIssueAction('newest')?.()
    expect(issueAction).toHaveBeenCalledOnce()
    expect(readPapelizWorkspaceIssueAction('earlier')).toBeNull()
    usePapelizWorkspaceIssueLogStore.getState().clearWorkspaceIssueLog()
    expect(usePapelizWorkspaceIssueLogStore.getState().workspaceIssueLogEntries).toEqual([])
    expect(readPapelizWorkspaceIssueAction('newest')).toBeNull()
  })

  it('writes an issue as text for Copy and Download, every line with its time, level and source', () => {
    const issueShownAt = new Date(2026, 10, 24, 22, 59, 53, 0).getTime()
    const issueLogText = writePapelizWorkspaceIssueLogText({
      ...makeIssueLogEntry('removal', issueShownAt),
      issueWindowTitle: 'Couldn’t Remove Vault from Sync',
      issueLogLines: [
        {
          issueLogLineAt: issueShownAt - 1000,
          issueLogLineLevel: 'info',
          issueLogLineSource: 'sync',
          issueLogLineWords: 'Asked to remove “Field Notes” from Sync',
          issueLogLineKind: 'event',
          isIssueLogLineInShortLog: true,
        },
        {
          issueLogLineAt: issueShownAt,
          issueLogLineLevel: 'error',
          issueLogLineSource: 'sync',
          issueLogLineWords: 'offline  Failed to fetch',
          issueLogLineKind: 'error',
          isIssueLogLineInShortLog: false,
        },
      ],
    })
    expect(issueLogText.split('\n')).toEqual([
      'Couldn’t Remove Vault from Sync (Nov 24, 2026)',
      '22:59:52.000  INFO   sync       Asked to remove “Field Notes” from Sync',
      '22:59:53.000  ERROR  sync       offline  Failed to fetch',
    ])
  })
})
