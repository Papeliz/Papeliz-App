import { create } from 'zustand'
import { papelizWorkspaceIssueLogSettingName, readPapelizUserSetting, writePapelizUserSetting } from '../settings/papeliz-user-settings'

// Every workspace notice is one issue with its own log: the lines written as the work ran, each with the moment it
// happened, its level and the part of the app that wrote it, and, when it failed, the error as it was caught. The
// notice's More Info window shows a short part of it and every line on Show More; Settings › Logs lists the issues of
// the last 30 days. A log says what happened, never what a note says, and never a key, a passphrase or a token.
// It is kept in this browser's settings, so it stays after a reload.

export type PapelizWorkspaceNoticeTone = 'success' | 'warning' | 'error'
export type PapelizWorkspaceIssueLogLevel = 'info' | 'warn' | 'error'
// The part of the app that wrote a line, shown in the full log's Source column.
export type PapelizWorkspaceIssueLogSource = 'notes' | 'vaults' | 'backup' | 'sync' | 'locks' | 'assistant' | 'templates' | 'files' | 'notices'

export interface PapelizWorkspaceIssueLogLine {
  issueLogLineAt: number
  issueLogLineLevel: PapelizWorkspaceIssueLogLevel
  issueLogLineSource: PapelizWorkspaceIssueLogSource
  issueLogLineWords: string
  // A files line and the error line are drawn in the code face.
  issueLogLineKind: 'event' | 'files' | 'error'
  // The window's short log shows the issue's own steps; the full log adds where it ran, the files and the error.
  isIssueLogLineInShortLog: boolean
}

// The error as it was caught: a short kind ("disk-full", "not-found") and the browser's or the service's message.
export interface PapelizWorkspaceIssueFailure {
  issueFailureCode: string
  issueFailureMessage: string
  issueFailureAt: number
}

export interface PapelizWorkspaceIssueLogEntry {
  workspaceIssueLogEntryId: string
  workspaceNoticeTone: PapelizWorkspaceNoticeTone
  workspaceNoticeWords: string
  issueWindowTitle: string
  issueWindowLine: string | null
  issueFixSteps: string[]
  // A heading of the issue's own over its steps ("How to Resolve"); without one the window heads them by tone.
  issueFixStepsHeading?: string | null
  issueFailure: PapelizWorkspaceIssueFailure | null
  // The action the notice offers in its window (Try Again, Undo, Review), by its label.
  issueActionLabel: string | null
  issueLogLines: PapelizWorkspaceIssueLogLine[]
  issueShownAt: number
  // True while recorded for an End-to-end encrypted vault: kept in memory only while unlocked and purged on lock/close.
  isEndToEndVaultIssueLogEntry?: boolean
}

// Records an issue's lines as its work runs, each at the moment it is written.
export interface PapelizWorkspaceIssueLogRecorder {
  readonly issueLogSource: PapelizWorkspaceIssueLogSource
  readonly recordedIssueLogLines: PapelizWorkspaceIssueLogLine[]
  readonly recordedIssueFailure: PapelizWorkspaceIssueFailure | null
  // A step of the issue's own, in the short log and the full log.
  addIssueStep: (issueStepWords: string, issueStepLevel?: PapelizWorkspaceIssueLogLevel) => void
  // A line for the full log only, such as the files involved.
  addIssueDetail: (issueDetailWords: string, issueDetailKind?: 'event' | 'files', issueDetailLevel?: PapelizWorkspaceIssueLogLevel) => void
  // The error as caught; its line goes in the full log, and the window's short log ends with it.
  addIssueFailure: (issueFailureCode: string, issueFailureMessage: string) => void
}

export function startPapelizWorkspaceIssueLog(issueLogSource: PapelizWorkspaceIssueLogSource): PapelizWorkspaceIssueLogRecorder {
  const recordedIssueLogLines: PapelizWorkspaceIssueLogLine[] = []
  let recordedIssueFailure: PapelizWorkspaceIssueFailure | null = null
  return {
    issueLogSource,
    recordedIssueLogLines,
    get recordedIssueFailure() {
      return recordedIssueFailure
    },
    addIssueStep: (issueStepWords, issueStepLevel = 'info') => {
      recordedIssueLogLines.push({
        issueLogLineAt: Date.now(),
        issueLogLineLevel: issueStepLevel,
        issueLogLineSource: issueLogSource,
        issueLogLineWords: issueStepWords,
        issueLogLineKind: 'event',
        isIssueLogLineInShortLog: true,
      })
    },
    addIssueDetail: (issueDetailWords, issueDetailKind = 'event', issueDetailLevel = 'info') => {
      recordedIssueLogLines.push({
        issueLogLineAt: Date.now(),
        issueLogLineLevel: issueDetailLevel,
        issueLogLineSource: issueDetailKind === 'files' ? 'files' : issueLogSource,
        issueLogLineWords: issueDetailWords,
        issueLogLineKind: issueDetailKind,
        isIssueLogLineInShortLog: false,
      })
    },
    addIssueFailure: (issueFailureCode, issueFailureMessage) => {
      const issueFailureAt = Date.now()
      recordedIssueFailure = { issueFailureCode, issueFailureMessage, issueFailureAt }
      recordedIssueLogLines.push({
        issueLogLineAt: issueFailureAt,
        issueLogLineLevel: 'error',
        issueLogLineSource: issueLogSource,
        issueLogLineWords: `${issueFailureCode}  ${issueFailureMessage}`,
        issueLogLineKind: 'error',
        isIssueLogLineInShortLog: false,
      })
    },
  }
}

// Settings › Logs keeps the last 30 days, and at most this many issues.
export const papelizWorkspaceIssueLogKeptDays = 30
const papelizWorkspaceIssueLogKeptEntryLimit = 300
const papelizWorkspaceIssueLogKeptMilliseconds = papelizWorkspaceIssueLogKeptDays * 24 * 60 * 60 * 1000

function keepRecentPapelizWorkspaceIssueLogEntries(issueLogEntries: PapelizWorkspaceIssueLogEntry[], currentTime: number): PapelizWorkspaceIssueLogEntry[] {
  return issueLogEntries
    .filter((issueLogEntry) => currentTime - issueLogEntry.issueShownAt <= papelizWorkspaceIssueLogKeptMilliseconds)
    .sort((firstIssueLogEntry, secondIssueLogEntry) => secondIssueLogEntry.issueShownAt - firstIssueLogEntry.issueShownAt)
    .slice(0, papelizWorkspaceIssueLogKeptEntryLimit)
}

function isPapelizWorkspaceIssueLogEntryShaped(storedValue: unknown): storedValue is PapelizWorkspaceIssueLogEntry {
  if (typeof storedValue !== 'object' || storedValue === null) return false
  const storedEntry = storedValue as Partial<PapelizWorkspaceIssueLogEntry>
  return (
    typeof storedEntry.workspaceIssueLogEntryId === 'string' &&
    (storedEntry.workspaceNoticeTone === 'success' || storedEntry.workspaceNoticeTone === 'warning' || storedEntry.workspaceNoticeTone === 'error') &&
    typeof storedEntry.workspaceNoticeWords === 'string' &&
    typeof storedEntry.issueWindowTitle === 'string' &&
    typeof storedEntry.issueShownAt === 'number' &&
    Array.isArray(storedEntry.issueFixSteps) &&
    Array.isArray(storedEntry.issueLogLines)
  )
}

// The actions are functions of this tab, so they are kept apart from the stored log, for as long as the tab lives.
const papelizWorkspaceIssueActions = new Map<string, () => void>()

export function readPapelizWorkspaceIssueAction(workspaceIssueLogEntryId: string): (() => void) | null {
  return papelizWorkspaceIssueActions.get(workspaceIssueLogEntryId) ?? null
}

interface PapelizWorkspaceIssueLogState {
  workspaceIssueLogEntries: PapelizWorkspaceIssueLogEntry[]
  isWorkspaceIssueLogLoaded: boolean
  loadWorkspaceIssueLog: () => Promise<void>
  addWorkspaceIssueLogEntry: (issueLogEntry: PapelizWorkspaceIssueLogEntry, onIssueAction: (() => void) | null) => void
  // An issue that is still waiting on the person changes in place as it changes (fewer notes left to review, say):
  // its words, and the lines added since.
  reviseWorkspaceIssueLogEntry: (workspaceIssueLogEntryId: string, reviseIssueLogEntry: (issueLogEntry: PapelizWorkspaceIssueLogEntry) => PapelizWorkspaceIssueLogEntry) => void
  purgeEndToEndVaultWorkspaceIssueLogEntries: () => void
  clearWorkspaceIssueLog: () => void
}

let papelizWorkspaceIssueLogLoad: Promise<void> | null = null

export const usePapelizWorkspaceIssueLogStore = create<PapelizWorkspaceIssueLogState>()((setIssueLogState, getIssueLogState) => {
  const saveWorkspaceIssueLog = () => {
    const persistedIssueLogEntries = getIssueLogState().workspaceIssueLogEntries.filter((issueLogEntry) => issueLogEntry.isEndToEndVaultIssueLogEntry !== true)
    void writePapelizUserSetting(papelizWorkspaceIssueLogSettingName, persistedIssueLogEntries).catch(() => undefined)
  }
  return {
    workspaceIssueLogEntries: [],
    isWorkspaceIssueLogLoaded: false,
    // Read once; issues recorded before it finishes are kept alongside what was stored.
    loadWorkspaceIssueLog: () => {
      papelizWorkspaceIssueLogLoad ??= readPapelizUserSetting<unknown>(papelizWorkspaceIssueLogSettingName, []).then((storedIssueLog) => {
        const storedIssueLogEntries = Array.isArray(storedIssueLog)
          ? storedIssueLog.filter(isPapelizWorkspaceIssueLogEntryShaped).filter((storedEntry) => storedEntry.isEndToEndVaultIssueLogEntry !== true)
          : []
        const recordedIssueLogEntryIds = new Set(getIssueLogState().workspaceIssueLogEntries.map((issueLogEntry) => issueLogEntry.workspaceIssueLogEntryId))
        setIssueLogState({
          workspaceIssueLogEntries: keepRecentPapelizWorkspaceIssueLogEntries(
            [...getIssueLogState().workspaceIssueLogEntries, ...storedIssueLogEntries.filter((storedEntry) => !recordedIssueLogEntryIds.has(storedEntry.workspaceIssueLogEntryId))],
            Date.now(),
          ),
          isWorkspaceIssueLogLoaded: true,
        })
      })
      return papelizWorkspaceIssueLogLoad
    },
    addWorkspaceIssueLogEntry: (issueLogEntry, onIssueAction) => {
      if (onIssueAction !== null) papelizWorkspaceIssueActions.set(issueLogEntry.workspaceIssueLogEntryId, onIssueAction)
      setIssueLogState((issueLogState) => ({ workspaceIssueLogEntries: keepRecentPapelizWorkspaceIssueLogEntries([issueLogEntry, ...issueLogState.workspaceIssueLogEntries], Date.now()) }))
      if (issueLogEntry.isEndToEndVaultIssueLogEntry !== true) {
        void getIssueLogState().loadWorkspaceIssueLog().then(saveWorkspaceIssueLog)
      }
    },
    reviseWorkspaceIssueLogEntry: (workspaceIssueLogEntryId, reviseIssueLogEntry) => {
      const issueLogEntries = getIssueLogState().workspaceIssueLogEntries
      const revisedTargetEntry = issueLogEntries.find((issueLogEntry) => issueLogEntry.workspaceIssueLogEntryId === workspaceIssueLogEntryId)
      if (revisedTargetEntry === undefined) return
      setIssueLogState({
        workspaceIssueLogEntries: issueLogEntries.map((issueLogEntry) => (issueLogEntry.workspaceIssueLogEntryId === workspaceIssueLogEntryId ? reviseIssueLogEntry(issueLogEntry) : issueLogEntry)),
      })
      if (revisedTargetEntry.isEndToEndVaultIssueLogEntry !== true) {
        void getIssueLogState().loadWorkspaceIssueLog().then(saveWorkspaceIssueLog)
      }
    },
    purgeEndToEndVaultWorkspaceIssueLogEntries: () => {
      const currentIssueLogEntries = getIssueLogState().workspaceIssueLogEntries
      const keptIssueLogEntries: PapelizWorkspaceIssueLogEntry[] = []
      let hasPurgedEndToEndEntry = false
      for (const issueLogEntry of currentIssueLogEntries) {
        if (issueLogEntry.isEndToEndVaultIssueLogEntry === true) {
          papelizWorkspaceIssueActions.delete(issueLogEntry.workspaceIssueLogEntryId)
          hasPurgedEndToEndEntry = true
        } else {
          keptIssueLogEntries.push(issueLogEntry)
        }
      }
      if (!hasPurgedEndToEndEntry) return
      setIssueLogState({ workspaceIssueLogEntries: keptIssueLogEntries })
      void getIssueLogState().loadWorkspaceIssueLog().then(saveWorkspaceIssueLog)
    },
    clearWorkspaceIssueLog: () => {
      papelizWorkspaceIssueActions.clear()
      setIssueLogState({ workspaceIssueLogEntries: [] })
      void getIssueLogState().loadWorkspaceIssueLog().then(saveWorkspaceIssueLog)
    },
  }
})

// Back to what's stored: anything recorded only in memory meanwhile goes, such as the notices of the eye previewer's held
// states, which are never stored (papeliz-eye-previewer-session.ts).
export function reloadPapelizWorkspaceIssueLogFromStorage(): Promise<void> {
  papelizWorkspaceIssueLogLoad = null
  usePapelizWorkspaceIssueLogStore.setState({ workspaceIssueLogEntries: [], isWorkspaceIssueLogLoaded: false })
  return usePapelizWorkspaceIssueLogStore.getState().loadWorkspaceIssueLog()
}

// "09:41:07", as the short log shows a time; the full log adds the milliseconds.
export function formatPapelizWorkspaceIssueClock(issueMoment: number, isMillisecondShown = false): string {
  const issueDate = new Date(issueMoment)
  const clockWords = [issueDate.getHours(), issueDate.getMinutes(), issueDate.getSeconds()].map((clockPart) => String(clockPart).padStart(2, '0')).join(':')
  return isMillisecondShown ? `${clockWords}.${String(issueDate.getMilliseconds()).padStart(3, '0')}` : clockWords
}

const papelizWorkspaceIssueLevelLogWords: Record<PapelizWorkspaceIssueLogLevel, string> = { info: 'INFO', warn: 'WARN', error: 'ERROR' }

// One issue's lines as plain text, for Copy and Download: its title, then every line with its time, level and source.
export function writePapelizWorkspaceIssueLogText(issueLogEntry: PapelizWorkspaceIssueLogEntry): string {
  return [
    `${issueLogEntry.issueWindowTitle} (${new Date(issueLogEntry.issueShownAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })})`,
    ...issueLogEntry.issueLogLines.map(
      (issueLogLine) =>
        `${formatPapelizWorkspaceIssueClock(issueLogLine.issueLogLineAt, true)}  ${papelizWorkspaceIssueLevelLogWords[issueLogLine.issueLogLineLevel].padEnd(5)}  ${issueLogLine.issueLogLineSource.padEnd(9)}  ${issueLogLine.issueLogLineWords}`,
    ),
  ].join('\n')
}
