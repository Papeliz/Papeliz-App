import { Check, ChevronRight, Copy, Download, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { PapelizSlidingChoiceGroup } from '../ui/papeliz-sliding-choice-group'
import { joinPapelizClassNames } from '../ui/papeliz-class-names'
import {
  papelizWorkspaceIssueLogKeptDays,
  usePapelizWorkspaceIssueLogStore,
  writePapelizWorkspaceIssueLogText,
  type PapelizWorkspaceIssueLogEntry,
} from './papeliz-workspace-issue-log-store'
import { PapelizNameHighlightedWords } from '../ui/papeliz-name-highlighted-words'
import { PapelizWorkspaceNoticeFilledIcon } from './papeliz-workspace-notice'
import { describePapelizWorkspaceIssueNameLine } from './papeliz-workspace-notice-catalogue'
import { PapelizDeviceLogSettingsRow } from '../device-log/papeliz-device-log-settings-row'
import { copyPapelizWorkspaceIssueText, PapelizWorkspaceNoticeMoreInfoDialog, usePapelizWorkspaceIssueCopyFeedback } from './papeliz-workspace-notice-more-info-dialog'

// Settings › Logs: every notice of the last 30 days, newest first, by day. All, Errors and Warnings filter it; Copy and
// Download, quiet at the right of "Last 30 days", give every shown issue's lines as text; Clear Log empties it. A row
// opens that notice's own More Info window, in place inside the gear. Like the window, the log holds what happened,
// never a note's text, a key, a passphrase or a token.

type PapelizSettingsGearLogsFilter = 'all' | 'errors' | 'warnings'

const papelizSettingsGearLogsFilterChoices: ReadonlyArray<{ slidingChoiceValue: PapelizSettingsGearLogsFilter; slidingChoiceContent: string }> = [
  { slidingChoiceValue: 'all', slidingChoiceContent: 'All' },
  { slidingChoiceValue: 'errors', slidingChoiceContent: 'Errors' },
  { slidingChoiceValue: 'warnings', slidingChoiceContent: 'Warnings' },
]

// "Today", "Yesterday", then the date ("Nov 22").
function describePapelizSettingsGearLogsDay(issueShownAt: number, currentTime: number): string {
  const startOfDay = (dayMoment: number) => new Date(new Date(dayMoment).toDateString()).getTime()
  const dayDifference = Math.round((startOfDay(currentTime) - startOfDay(issueShownAt)) / (24 * 60 * 60 * 1000))
  if (dayDifference === 0) return 'Today'
  if (dayDifference === 1) return 'Yesterday'
  return new Date(issueShownAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
}

function describePapelizSettingsGearLogsClock(issueShownAt: number): string {
  const issueDate = new Date(issueShownAt)
  return `${String(issueDate.getHours()).padStart(2, '0')}:${String(issueDate.getMinutes()).padStart(2, '0')}`
}

// Saves text as a file through the browser's download.
function downloadPapelizSettingsGearLogsText(logFileName: string, logText: string): void {
  const logFileUrl = URL.createObjectURL(new Blob([logText], { type: 'text/plain;charset=utf-8' }))
  const logDownloadLink = document.createElement('a')
  logDownloadLink.href = logFileUrl
  logDownloadLink.download = logFileName
  document.body.append(logDownloadLink)
  logDownloadLink.click()
  logDownloadLink.remove()
  setTimeout(() => URL.revokeObjectURL(logFileUrl), 1000)
}

export function PapelizSettingsGearLogsPage() {
  const workspaceIssueLogEntries = usePapelizWorkspaceIssueLogStore((issueLogState) => issueLogState.workspaceIssueLogEntries)
  const isWorkspaceIssueLogLoaded = usePapelizWorkspaceIssueLogStore((issueLogState) => issueLogState.isWorkspaceIssueLogLoaded)
  const clearWorkspaceIssueLog = usePapelizWorkspaceIssueLogStore((issueLogState) => issueLogState.clearWorkspaceIssueLog)
  const [chosenLogsFilter, setChosenLogsFilter] = useState<PapelizSettingsGearLogsFilter>('all')
  const [openedWorkspaceIssueLogEntryId, setOpenedWorkspaceIssueLogEntryId] = useState<string | null>(null)
  const { copyOutcome, showCopyOutcome } = usePapelizWorkspaceIssueCopyFeedback()
  // Read when the page opens: "Today" and "Yesterday" follow the day it was opened on.
  const [currentTime] = useState(() => Date.now())

  useEffect(() => {
    void usePapelizWorkspaceIssueLogStore.getState().loadWorkspaceIssueLog()
  }, [])

  const shownIssueLogEntries = workspaceIssueLogEntries.filter(
    (issueLogEntry) =>
      chosenLogsFilter === 'all' ||
      (chosenLogsFilter === 'errors' && issueLogEntry.workspaceNoticeTone === 'error') ||
      (chosenLogsFilter === 'warnings' && issueLogEntry.workspaceNoticeTone === 'warning'),
  )
  const issueLogDays: Array<{ issueLogDayWords: string; dayIssueLogEntries: PapelizWorkspaceIssueLogEntry[] }> = []
  for (const issueLogEntry of shownIssueLogEntries) {
    const issueLogDayWords = describePapelizSettingsGearLogsDay(issueLogEntry.issueShownAt, currentTime)
    const lastIssueLogDay = issueLogDays.at(-1)
    if (lastIssueLogDay?.issueLogDayWords === issueLogDayWords) lastIssueLogDay.dayIssueLogEntries.push(issueLogEntry)
    else issueLogDays.push({ issueLogDayWords, dayIssueLogEntries: [issueLogEntry] })
  }
  const shownLogText = shownIssueLogEntries.map(writePapelizWorkspaceIssueLogText).join('\n\n')
  const emptyLogWords =
    chosenLogsFilter === 'errors' ? 'No errors in the last 30 days.' : chosenLogsFilter === 'warnings' ? 'No warnings in the last 30 days.' : 'No notices in the last 30 days.'

  return (
    <div className="papeliz-settings-gear-logs-page">
      <PapelizDeviceLogSettingsRow />
      <PapelizSlidingChoiceGroup<PapelizSettingsGearLogsFilter>
        slidingChoiceGroupLabel="Show"
        slidingChoiceGroupRole="tablist"
        slidingChoiceGroupTone="solid-blue"
        slidingChoices={papelizSettingsGearLogsFilterChoices}
        chosenSlidingChoiceValue={chosenLogsFilter}
        onSlidingChoiceSelect={setChosenLogsFilter}
      />
      <div className="papeliz-settings-gear-logs-bar">
        <span className="text-[12.5px] leading-[1.45] text-papeliz-ink-muted">Last {papelizWorkspaceIssueLogKeptDays} days</span>
        <span className="papeliz-settings-gear-logs-tools">
          <button
            type="button"
            aria-label={copyOutcome === 'copied' ? 'Copied' : 'Copy log'}
            className={joinPapelizClassNames('papeliz-settings-gear-logs-tool', copyOutcome !== 'idle' && 'papeliz-issue-copy-done')}
            disabled={shownIssueLogEntries.length === 0}
            onClick={(clickEvent) => {
              const copyButton = clickEvent.currentTarget
              void copyPapelizWorkspaceIssueText(shownLogText, copyButton).then(showCopyOutcome)
            }}
          >
            {copyOutcome === 'copied' ? <Check key="copied" aria-hidden="true" /> : <Copy key="copy" aria-hidden="true" />}
            {copyOutcome === 'copied' ? 'Copied' : copyOutcome === 'failed' ? 'Couldn’t copy' : 'Copy'}
          </button>
          <button
            type="button"
            aria-label="Download log"
            className="papeliz-settings-gear-logs-tool"
            disabled={shownIssueLogEntries.length === 0}
            onClick={() => downloadPapelizSettingsGearLogsText(`papeliz-log-${new Date(currentTime).toISOString().slice(0, 10)}.txt`, shownLogText)}
          >
            <Download aria-hidden="true" />
            Download
          </button>
        </span>
      </div>
      <div role="tabpanel" aria-label={papelizSettingsGearLogsFilterChoices.find((filterChoice) => filterChoice.slidingChoiceValue === chosenLogsFilter)?.slidingChoiceContent}>
        {issueLogDays.length === 0 ? (
          <p className="mt-3 text-[12.5px] leading-[1.45] text-papeliz-ink-subtle">{isWorkspaceIssueLogLoaded ? emptyLogWords : 'Reading the log…'}</p>
        ) : (
          issueLogDays.map(({ issueLogDayWords, dayIssueLogEntries }) => (
            <section key={issueLogDayWords} aria-label={issueLogDayWords}>
              <p className="mt-3.5 mb-1.5 text-[12px] font-medium text-papeliz-ink-subtle">{issueLogDayWords}</p>
              <div className="overflow-hidden rounded-xl border border-papeliz-line bg-papeliz-surface">
                {dayIssueLogEntries.map((issueLogEntry) => {
                  const issueNameLine = describePapelizWorkspaceIssueNameLine(issueLogEntry.workspaceNoticeWords)
                  return (
                  <button
                    key={issueLogEntry.workspaceIssueLogEntryId}
                    type="button"
                    data-papeliz-notice-tone={issueLogEntry.workspaceNoticeTone}
                    className="papeliz-settings-gear-logs-row"
                    onClick={() => setOpenedWorkspaceIssueLogEntryId(issueLogEntry.workspaceIssueLogEntryId)}
                  >
                    <PapelizWorkspaceNoticeFilledIcon workspaceNoticeTone={issueLogEntry.workspaceNoticeTone} className="papeliz-settings-gear-logs-row-icon" />
                    <span className="min-w-0 flex-1 text-[13px] leading-[1.35] font-medium [text-wrap:pretty]">
                      {issueLogEntry.issueWindowTitle}
                      {issueNameLine !== null && (
                        <span className="papeliz-workspace-issue-name-line">
                          <PapelizNameHighlightedWords highlightedWords={issueNameLine} />
                        </span>
                      )}
                    </span>
                    <span className="flex-none text-[12px] text-papeliz-ink-subtle tabular-nums">{describePapelizSettingsGearLogsClock(issueLogEntry.issueShownAt)}</span>
                    <ChevronRight className="size-[15px] flex-none text-papeliz-ink-subtle" aria-hidden="true" />
                  </button>
                  )
                })}
              </div>
            </section>
          ))
        )}
      </div>
      {workspaceIssueLogEntries.length > 0 && (
        <div className="mt-3 flex justify-center">
          <button
            type="button"
            onClick={clearWorkspaceIssueLog}
            className="inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[13px] font-medium text-papeliz-error-notice-ink transition-colors hover:bg-papeliz-error-notice-ground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-papeliz-blue"
          >
            <Trash2 className="size-3.5" aria-hidden="true" />
            Clear Log
          </button>
        </div>
      )}
      {openedWorkspaceIssueLogEntryId !== null && (
        <PapelizWorkspaceNoticeMoreInfoDialog
          key={openedWorkspaceIssueLogEntryId}
          workspaceIssueLogEntryId={openedWorkspaceIssueLogEntryId}
          isIssueActionOffered={false}
          isNoticeDialogDrawnInPlace
          onNoticeDialogClose={() => setOpenedWorkspaceIssueLogEntryId(null)}
        />
      )}
    </div>
  )
}
