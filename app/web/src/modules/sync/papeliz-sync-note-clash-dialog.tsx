import { Check, ChevronLeft, FileText, Globe, History, Laptop, MonitorSmartphone, Smartphone } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { PapelizPillButton } from '../ui/papeliz-buttons'
import { joinPapelizClassNames } from '../ui/papeliz-class-names'
import { PapelizNameHighlightedWords } from '../ui/papeliz-name-highlighted-words'
import { getVaultEntryName } from '../vault/papeliz-vault-relative-paths'
import { usePapelizSyncClockTime } from './papeliz-sync-clock'
import type { PapelizSyncEngine, PapelizSyncNoteClashSettlement, PapelizSyncNoteClashSummary, PapelizSyncNoteClashTexts, PapelizSyncNoteClashVersionReading } from './papeliz-sync-engine-contract'
import {
  closePapelizSyncNoteConflictFlow,
  recordPapelizSyncNoteConflictsResolved,
  showPapelizSyncNoteConflictFlowStep,
  showPapelizSyncOldVersions,
  type PapelizSyncNoteConflictFlow,
  type PapelizSyncResolvedNoteConflict,
} from './papeliz-sync-flow-store'
import {
  buildPapelizSyncKeptNoteClashText,
  findPapelizSyncNewestNoteClashVersion,
  findPapelizSyncNoteClashVersionPlaces,
  type PapelizSyncNoteClashVersionForKeeping,
  type PapelizSyncNoteClashVersionPlace,
} from './papeliz-sync-note-clash-versions'
import {
  describePapelizSyncNoteConflictCounter,
  describePapelizSyncNoteConflictListRow,
  describePapelizSyncNoteConflictMorePlaces,
  describePapelizSyncNoteConflictNoteLine,
  describePapelizSyncNoteConflictPlace,
  describePapelizSyncNoteConflictTime,
  namePapelizSyncNoteClashVersionDevice,
  papelizSyncNoteConflictFlowWords,
} from './papeliz-sync-note-conflict-flow-words'
import { readPapelizSyncActionPreviewFirstLook } from './papeliz-sync-engine-preview-store'
import { describePapelizSyncActionFailureNow } from './papeliz-sync-screen-words'
import { PapelizSyncFailureLine, PapelizSyncLoadingLine } from './papeliz-sync-page-parts'

// The conflict flow, one dialog whose screens follow each other:
// - The list: every note in conflict in the open vault, each with how many devices changed it and the newest, and
//   Review. Not Now closes the flow; Keep Newest for All keeps each note's newest version at once.
// - One note: its versions, one per device, the newest chosen first, each with where it differs. Back goes to the
//   list; Next keeps the chosen version and goes on to the next note, and on the last note Keep does, then shows what
//   was resolved. Each note is kept as soon as it is chosen, so leaving halfway loses no choice.
// - Resolved: each note with the device whose version it kept, and Version History, which opens over it. Done closes.
// Keeping one version wins every place it overlaps another; changes that don't overlap are combined from every version
// (papeliz-sync-note-clash-versions.ts). The others stay in the note's Version History.

interface PapelizSyncNoteConflictFlowDialogProps {
  papelizSyncEngine: PapelizSyncEngine
  syncNoteConflictFlow: PapelizSyncNoteConflictFlow
  syncNoteClashesToSettle: readonly PapelizSyncNoteClashSummary[]
}

function listPapelizSyncNoteClashVersionsForKeeping(syncNoteClash: PapelizSyncNoteClashSummary, noteClashTexts: PapelizSyncNoteClashTexts): PapelizSyncNoteClashVersionForKeeping[] {
  return syncNoteClash.syncNoteClashVersions.map((noteClashVersion) => ({
    papelizSyncNoteClashVersionId: noteClashVersion.papelizSyncNoteClashVersionId,
    syncNoteClashVersionMadeAt: noteClashVersion.syncNoteClashVersionMadeAt,
    syncNoteClashVersionText:
      noteClashTexts.syncNoteClashVersionTexts.find((versionText) => versionText.papelizSyncNoteClashVersionId === noteClashVersion.papelizSyncNoteClashVersionId)
        ?.syncNoteClashVersionText ?? '',
  }))
}

// The settlement that keeps one version of a note, built from the texts read for it.
function buildPapelizSyncNoteClashSettlement(
  syncNoteClash: PapelizSyncNoteClashSummary,
  noteClashTexts: PapelizSyncNoteClashTexts,
  keptSyncNoteClashVersionId: string,
): PapelizSyncNoteClashSettlement | null {
  const versionsForKeeping = listPapelizSyncNoteClashVersionsForKeeping(syncNoteClash, noteClashTexts)
  const settledNoteText = buildPapelizSyncKeptNoteClashText(noteClashTexts.baseNoteText, versionsForKeeping, keptSyncNoteClashVersionId)
  if (settledNoteText === null) return null
  return {
    papelizSyncClashId: syncNoteClash.papelizSyncClashId,
    keptSyncNoteClashVersionId,
    settledNoteText,
    settledFromSyncNoteClashVersionIds: versionsForKeeping.map((versionForKeeping) => versionForKeeping.papelizSyncNoteClashVersionId),
  }
}

// A globe for a browser, a laptop for a computer, a phone for a phone or tablet (This Device takes its own kind's), and
// a plain device for one no longer on the account.
function PapelizSyncNoteClashDeviceIcon({ noteClashVersion }: { noteClashVersion: PapelizSyncNoteClashVersionReading }) {
  const deviceIconClassName = 'size-[14px] flex-none'
  switch (noteClashVersion.syncNoteClashVersionDevicePlatform) {
    case 'web':
      return <Globe className={deviceIconClassName} aria-hidden="true" />
    case 'desktop':
      return <Laptop className={deviceIconClassName} aria-hidden="true" />
    case 'mobile':
      return <Smartphone className={deviceIconClassName} aria-hidden="true" />
    default:
      return <MonitorSmartphone className={deviceIconClassName} aria-hidden="true" />
  }
}

function PapelizSyncNoteClashDeviceName({ noteClashVersion, isDeviceNameBold }: { noteClashVersion: PapelizSyncNoteClashVersionReading; isDeviceNameBold: boolean }) {
  return (
    <>
      <PapelizSyncNoteClashDeviceIcon noteClashVersion={noteClashVersion} />
      <span className={joinPapelizClassNames('whitespace-nowrap', isDeviceNameBold && 'font-semibold text-papeliz-ink')}>{namePapelizSyncNoteClashVersionDevice(noteClashVersion)}</span>
    </>
  )
}

export function PapelizSyncNoteClashDialog({ papelizSyncEngine, syncNoteConflictFlow, syncNoteClashesToSettle }: PapelizSyncNoteConflictFlowDialogProps) {
  const conflictFlowDialogRef = useRef<HTMLDialogElement>(null)
  const syncClockTime = usePapelizSyncClockTime()
  // Each note's texts, as read when its screen opened.
  const [noteClashTextsByClashId, setNoteClashTextsByClashId] = useState<Record<string, PapelizSyncNoteClashTexts>>({})
  // The note whose Keep runs: it leaves the engine's list before the flow moves on, and stays shown meanwhile.
  const [keepingNoteClash, setKeepingNoteClash] = useState<PapelizSyncNoteClashSummary | null>(null)
  const [chosenVersionIdsByClashId, setChosenVersionIdsByClashId] = useState<Record<string, string>>({})
  // A held preview (development builds only) can start with Keep running, or with it failed.
  const [isConflictFlowActionRunning, setIsConflictFlowActionRunning] = useState(() => readPapelizSyncActionPreviewFirstLook('note-clash-keeping').isSyncActionRunningFirst)
  const [conflictFlowFailureWords, setConflictFlowFailureWords] = useState<string | null>(() => readPapelizSyncActionPreviewFirstLook('note-clash-keeping').firstSyncActionFailureWords)
  // Held keeping in a preview, the window still closes, so the previewer stays in reach.
  const [isConflictFlowActionRunningHeldInPreview] = useState(() => readPapelizSyncActionPreviewFirstLook('note-clash-keeping').isSyncActionRunningFirst)
  const { conflictFlowStep, conflictFlowSyncClashIds, resolvedSyncNoteConflicts, papelizVaultId } = syncNoteConflictFlow

  useEffect(() => {
    const conflictFlowDialogElement = conflictFlowDialogRef.current
    if (conflictFlowDialogElement === null) return
    const focusedBeforeDialog = document.activeElement instanceof HTMLElement ? document.activeElement : null
    conflictFlowDialogElement.showModal()
    return () => {
      conflictFlowDialogElement.close()
      if (focusedBeforeDialog?.isConnected && (document.activeElement === null || document.activeElement === document.body)) focusedBeforeDialog.focus({ preventScroll: true })
    }
  }, [])

  const resolvedSyncClashIds = new Set(resolvedSyncNoteConflicts.map((resolvedNoteConflict) => resolvedNoteConflict.papelizSyncClashId))
  // The flow's notes still in conflict, in the flow's order.
  const openFlowNoteClashes = conflictFlowSyncClashIds.flatMap((papelizSyncClashId) => {
    if (resolvedSyncClashIds.has(papelizSyncClashId)) return []
    const syncNoteClash = syncNoteClashesToSettle.find((settledNoteClash) => settledNoteClash.papelizSyncClashId === papelizSyncClashId)
    return syncNoteClash === undefined || syncNoteClash.papelizVaultId !== papelizVaultId ? [] : [syncNoteClash]
  })
  const shownNoteClash =
    conflictFlowStep.conflictFlowStepKind === 'note'
      ? (openFlowNoteClashes.find((syncNoteClash) => syncNoteClash.papelizSyncClashId === conflictFlowStep.papelizSyncClashId) ??
        (keepingNoteClash?.papelizSyncClashId === conflictFlowStep.papelizSyncClashId ? keepingNoteClash : undefined))
      : undefined
  // The list with nothing left on it shows what was resolved, or closes when nothing was.
  const shownStepKind =
    conflictFlowStep.conflictFlowStepKind === 'resolved' || (openFlowNoteClashes.length === 0 && resolvedSyncNoteConflicts.length > 0 && keepingNoteClash === null)
      ? 'resolved'
      : shownNoteClash !== undefined
        ? 'note'
        : 'list'
  const isFlowFinishedWithNothingResolved = shownStepKind === 'list' && openFlowNoteClashes.length === 0 && !isConflictFlowActionRunning
  useEffect(() => {
    if (isFlowFinishedWithNothingResolved) closePapelizSyncNoteConflictFlow()
  }, [isFlowFinishedWithNothingResolved])

  // A note's texts are read as its screen opens, once.
  const shownNoteClashId = shownNoteClash?.papelizSyncClashId ?? null
  const isShownNoteClashTextsRead = shownNoteClashId !== null && noteClashTextsByClashId[shownNoteClashId] !== undefined
  useEffect(() => {
    if (shownNoteClashId === null || isShownNoteClashTextsRead) return
    let isNoteScreenLeft = false
    void papelizSyncEngine.readSyncNoteClashTexts(shownNoteClashId).then((noteClashTexts) => {
      if (isNoteScreenLeft || noteClashTexts === null) return
      setNoteClashTextsByClashId((textsByClashId) => ({ ...textsByClashId, [shownNoteClashId]: noteClashTexts }))
    })
    return () => {
      isNoteScreenLeft = true
    }
  }, [papelizSyncEngine, shownNoteClashId, isShownNoteClashTextsRead])

  const readNoteClashTexts = async (syncNoteClash: PapelizSyncNoteClashSummary): Promise<PapelizSyncNoteClashTexts | null> => {
    return noteClashTextsByClashId[syncNoteClash.papelizSyncClashId] ?? papelizSyncEngine.readSyncNoteClashTexts(syncNoteClash.papelizSyncClashId)
  }

  const chooseNoteClashVersion = (syncNoteClash: PapelizSyncNoteClashSummary): PapelizSyncNoteClashVersionReading | null => {
    const chosenVersionId = chosenVersionIdsByClashId[syncNoteClash.papelizSyncClashId]
    return (
      syncNoteClash.syncNoteClashVersions.find((noteClashVersion) => noteClashVersion.papelizSyncNoteClashVersionId === chosenVersionId) ??
      findPapelizSyncNewestNoteClashVersion(syncNoteClash.syncNoteClashVersions)
    )
  }

  // Keeps each note's version in one sync, then records them as resolved and shows the next screen.
  const settleNoteClashes = async (
    keptNoteClashes: ReadonlyArray<{ syncNoteClash: PapelizSyncNoteClashSummary; keptNoteClashVersion: PapelizSyncNoteClashVersionReading }>,
    findNextStep: (justResolvedClashIds: ReadonlySet<string>) => PapelizSyncNoteConflictFlow['conflictFlowStep'],
  ) => {
    setIsConflictFlowActionRunning(true)
    setKeepingNoteClash(keptNoteClashes.length === 1 ? (keptNoteClashes[0]?.syncNoteClash ?? null) : null)
    setConflictFlowFailureWords(null)
    const noteClashSettlements: PapelizSyncNoteClashSettlement[] = []
    for (const { syncNoteClash, keptNoteClashVersion } of keptNoteClashes) {
      const noteClashTexts = await readNoteClashTexts(syncNoteClash)
      // Resolved on another device meanwhile: nothing to keep here.
      if (noteClashTexts === null) continue
      const noteClashSettlement = buildPapelizSyncNoteClashSettlement(syncNoteClash, noteClashTexts, keptNoteClashVersion.papelizSyncNoteClashVersionId)
      if (noteClashSettlement !== null) noteClashSettlements.push(noteClashSettlement)
    }
    const settleOutcome = noteClashSettlements.length === 0 ? null : await papelizSyncEngine.settleSyncNoteClashes(noteClashSettlements)
    setIsConflictFlowActionRunning(false)
    setKeepingNoteClash(null)
    if (settleOutcome !== null && settleOutcome.syncActionOutcome === 'failed') {
      setConflictFlowFailureWords(describePapelizSyncActionFailureNow(settleOutcome))
      return
    }
    const settledSyncClashIds = new Set(settleOutcome === null ? [] : settleOutcome.syncActionDoneValue.settledSyncClashIds)
    const justResolvedNoteConflicts: PapelizSyncResolvedNoteConflict[] = keptNoteClashes
      .filter(({ syncNoteClash }) => settledSyncClashIds.has(syncNoteClash.papelizSyncClashId))
      .map(({ syncNoteClash, keptNoteClashVersion }) => ({
        papelizSyncClashId: syncNoteClash.papelizSyncClashId,
        vaultNoteRelativePath: syncNoteClash.vaultNoteRelativePath,
        keptSyncNoteClashVersion: keptNoteClashVersion,
      }))
    recordPapelizSyncNoteConflictsResolved(justResolvedNoteConflicts, findNextStep(settledSyncClashIds))
  }

  const keepNewestForAll = () =>
    void settleNoteClashes(
      openFlowNoteClashes.flatMap((syncNoteClash) => {
        const newestVersion = findPapelizSyncNewestNoteClashVersion(syncNoteClash.syncNoteClashVersions)
        return newestVersion === null ? [] : [{ syncNoteClash, keptNoteClashVersion: newestVersion }]
      }),
      () => ({ conflictFlowStepKind: 'resolved' }),
    )

  // The next note still open after this one, round the flow's order; null on the last.
  const findNextOpenNoteClash = (currentSyncClashId: string): PapelizSyncNoteClashSummary | null => {
    const currentIndex = openFlowNoteClashes.findIndex((syncNoteClash) => syncNoteClash.papelizSyncClashId === currentSyncClashId)
    for (let stepCount = 1; stepCount < openFlowNoteClashes.length; stepCount += 1) {
      const candidateNoteClash = openFlowNoteClashes[(currentIndex + stepCount) % openFlowNoteClashes.length]
      if (candidateNoteClash !== undefined && candidateNoteClash.papelizSyncClashId !== currentSyncClashId) return candidateNoteClash
    }
    return null
  }

  const closeConflictFlow = () => {
    if (!isConflictFlowActionRunning || isConflictFlowActionRunningHeldInPreview) closePapelizSyncNoteConflictFlow()
  }

  const conflictFlowBox = 'mt-3 overflow-hidden rounded-xl border border-papeliz-line bg-papeliz-surface'
  const smallInkSubtle = 'text-[11.5px] text-papeliz-ink-subtle'

  const renderListScreen = () => (
    <>
      <h2 id="papeliz-sync-note-conflict-flow-title" className="text-lg leading-snug font-semibold">
        {papelizSyncNoteConflictFlowWords.conflictFlowTitle}
      </h2>
      <p className="mt-1 text-sm leading-[1.45] text-pretty text-papeliz-ink-muted">{papelizSyncNoteConflictFlowWords.conflictListLine}</p>
      <ul className={conflictFlowBox} aria-label="Notes in conflict">
        {openFlowNoteClashes.map((syncNoteClash, noteClashIndex) => {
          const vaultNoteFileName = getVaultEntryName(syncNoteClash.vaultNoteRelativePath)
          return (
            <li key={syncNoteClash.papelizSyncClashId} className={joinPapelizClassNames('flex items-center gap-2.5 px-3 py-2.5', noteClashIndex > 0 && 'border-t border-papeliz-line')}>
              <FileText className="size-4 flex-none text-papeliz-ink-muted" aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13px] font-semibold text-papeliz-ink" title={vaultNoteFileName}>
                  {vaultNoteFileName}
                </p>
                <p className={joinPapelizClassNames('mt-px', smallInkSubtle)}>{describePapelizSyncNoteConflictListRow(syncNoteClash.syncNoteClashVersions, syncClockTime)}</p>
              </div>
              <PapelizPillButton
                pillButtonVariant="line"
                pillButtonSize="small"
                className="flex-none"
                aria-label={`${papelizSyncNoteConflictFlowWords.reviewButtonLabel} ${vaultNoteFileName}`}
                disabled={isConflictFlowActionRunning}
                onClick={() => {
                  setConflictFlowFailureWords(null)
                  showPapelizSyncNoteConflictFlowStep({ conflictFlowStepKind: 'note', papelizSyncClashId: syncNoteClash.papelizSyncClashId })
                }}
              >
                {papelizSyncNoteConflictFlowWords.reviewButtonLabel}
              </PapelizPillButton>
            </li>
          )
        })}
      </ul>
      {conflictFlowFailureWords !== null && <PapelizSyncFailureLine className="mt-3">{conflictFlowFailureWords}</PapelizSyncFailureLine>}
      <div className="mt-6 flex items-center justify-between gap-2">
        <PapelizPillButton pillButtonVariant="dialog-cancel" className="min-w-28" disabled={isConflictFlowActionRunning} onClick={closeConflictFlow}>
          {papelizSyncNoteConflictFlowWords.notNowButtonLabel}
        </PapelizPillButton>
        <PapelizPillButton pillButtonVariant="dialog-confirm" className="min-w-28" disabled={isConflictFlowActionRunning || openFlowNoteClashes.length === 0} onClick={keepNewestForAll}>
          {papelizSyncNoteConflictFlowWords.keepNewestForAllButtonLabel}
        </PapelizPillButton>
      </div>
    </>
  )

  const renderNoteScreen = (syncNoteClash: PapelizSyncNoteClashSummary) => {
    const vaultNoteFileName = getVaultEntryName(syncNoteClash.vaultNoteRelativePath)
    const noteClashTexts = noteClashTextsByClashId[syncNoteClash.papelizSyncClashId] ?? null
    const versionPlaces: PapelizSyncNoteClashVersionPlace[] =
      noteClashTexts === null ? [] : findPapelizSyncNoteClashVersionPlaces(noteClashTexts.baseNoteText, listPapelizSyncNoteClashVersionsForKeeping(syncNoteClash, noteClashTexts))
    const newestVersion = findPapelizSyncNewestNoteClashVersion(syncNoteClash.syncNoteClashVersions)
    const chosenVersion = chooseNoteClashVersion(syncNoteClash)
    const nextOpenNoteClash = findNextOpenNoteClash(syncNoteClash.papelizSyncClashId)
    const noteNumber = conflictFlowSyncClashIds.indexOf(syncNoteClash.papelizSyncClashId) + 1
    return (
      <>
        <div className="flex min-w-0 items-baseline gap-2.5">
          <h2 id="papeliz-sync-note-conflict-flow-title" className="min-w-0 truncate text-lg leading-snug font-semibold">
            {papelizSyncNoteConflictFlowWords.conflictFlowTitle}
          </h2>
          <span className="ml-auto flex-none text-[12.5px] whitespace-nowrap text-papeliz-ink-subtle">
            {describePapelizSyncNoteConflictCounter(noteNumber, conflictFlowSyncClashIds.length)}
          </span>
        </div>
        <p className="mt-1 text-sm leading-[1.45] text-pretty text-papeliz-ink-muted">
          <PapelizNameHighlightedWords highlightedWords={describePapelizSyncNoteConflictNoteLine(vaultNoteFileName, syncNoteClash.syncNoteClashVersions.length)} />
        </p>
        <div role="radiogroup" aria-label={`Versions of ${vaultNoteFileName}`} className={conflictFlowBox}>
          {syncNoteClash.syncNoteClashVersions.map((noteClashVersion, noteClashVersionIndex) => {
            const isVersionChosen = noteClashVersion.papelizSyncNoteClashVersionId === chosenVersion?.papelizSyncNoteClashVersionId
            const versionPlace = versionPlaces.find((place) => place.papelizSyncNoteClashVersionId === noteClashVersion.papelizSyncNoteClashVersionId)
            return (
              <label
                key={noteClashVersion.papelizSyncNoteClashVersionId}
                className={joinPapelizClassNames(
                  'flex cursor-pointer gap-2.5 px-3 py-[11px] transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:-outline-offset-2 has-[:focus-visible]:outline-papeliz-blue',
                  noteClashVersionIndex > 0 && 'border-t border-papeliz-line',
                  isVersionChosen ? 'bg-papeliz-blue-soft' : 'hover:bg-papeliz-hover',
                )}
              >
                <input
                  type="radio"
                  name={`papeliz-sync-note-conflict-versions-${syncNoteClash.papelizSyncClashId}`}
                  className="sr-only"
                  checked={isVersionChosen}
                  disabled={isConflictFlowActionRunning}
                  onChange={() => setChosenVersionIdsByClashId((chosenIds) => ({ ...chosenIds, [syncNoteClash.papelizSyncClashId]: noteClashVersion.papelizSyncNoteClashVersionId }))}
                />
                <span
                  aria-hidden="true"
                  className={joinPapelizClassNames(
                    'mt-px grid size-4 flex-none place-items-center rounded-full border-[1.5px]',
                    isVersionChosen ? 'border-papeliz-blue' : 'border-papeliz-line-strong',
                  )}
                >
                  {isVersionChosen && <span className="size-2 rounded-full bg-papeliz-blue" />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[13px] text-papeliz-ink">
                    <PapelizSyncNoteClashDeviceName noteClashVersion={noteClashVersion} isDeviceNameBold />
                    <span className={joinPapelizClassNames('whitespace-nowrap', smallInkSubtle)}>
                      · {describePapelizSyncNoteConflictTime(noteClashVersion.syncNoteClashVersionMadeAt, syncClockTime)}
                    </span>
                    {noteClashVersion.papelizSyncNoteClashVersionId === newestVersion?.papelizSyncNoteClashVersionId && (
                      <span className="flex-none rounded-full bg-papeliz-diff-added px-[7px] py-px text-[10.5px] font-bold text-papeliz-diff-added-ink">
                        {papelizSyncNoteConflictFlowWords.newestChipLabel}
                      </span>
                    )}
                  </span>
                  {versionPlace !== undefined && (
                    <span className="mt-1 flex min-w-0 items-baseline gap-[5px]">
                      <span className="min-w-0 truncate font-mono text-[12px] text-papeliz-ink-muted">
                        {describePapelizSyncNoteConflictPlace(versionPlace.syncNoteClashPlaceLineNumber, versionPlace.syncNoteClashPlaceLineText)}
                      </span>
                      {versionPlace.syncNoteClashMorePlaceCount > 0 && (
                        <span className={joinPapelizClassNames('flex-none whitespace-nowrap', smallInkSubtle)}>
                          · {describePapelizSyncNoteConflictMorePlaces(versionPlace.syncNoteClashMorePlaceCount)}
                        </span>
                      )}
                    </span>
                  )}
                </span>
              </label>
            )
          })}
        </div>
        {noteClashTexts === null && <PapelizSyncLoadingLine>{papelizSyncNoteConflictFlowWords.versionsReadingWords}</PapelizSyncLoadingLine>}
        <p className={joinPapelizClassNames('mt-2', smallInkSubtle)}>{papelizSyncNoteConflictFlowWords.versionsKeptElsewhereLine}</p>
        {conflictFlowFailureWords !== null && <PapelizSyncFailureLine className="mt-3">{conflictFlowFailureWords}</PapelizSyncFailureLine>}
        <div className="mt-6 flex items-center justify-between gap-2">
          {/* A plain Back, its arrow's stroke on the text's edge above. */}
          <button
            type="button"
            disabled={isConflictFlowActionRunning}
            onClick={() => {
              setConflictFlowFailureWords(null)
              showPapelizSyncNoteConflictFlowStep({ conflictFlowStepKind: 'list' })
            }}
            className="-ml-3 inline-flex h-9 items-center gap-0.5 rounded-full pr-3 pl-1.5 text-sm font-medium text-papeliz-ink transition-colors hover:bg-papeliz-hover disabled:opacity-40"
          >
            <ChevronLeft className="size-[18px]" aria-hidden="true" />
            {papelizSyncNoteConflictFlowWords.backButtonLabel}
          </button>
          <PapelizPillButton
            pillButtonVariant="dialog-confirm"
            className="min-w-28"
            disabled={isConflictFlowActionRunning || noteClashTexts === null || chosenVersion === null}
            onClick={() => {
              if (chosenVersion === null) return
              void settleNoteClashes([{ syncNoteClash, keptNoteClashVersion: chosenVersion }], () =>
                nextOpenNoteClash === null ? { conflictFlowStepKind: 'resolved' } : { conflictFlowStepKind: 'note', papelizSyncClashId: nextOpenNoteClash.papelizSyncClashId },
              )
            }}
          >
            {nextOpenNoteClash === null ? papelizSyncNoteConflictFlowWords.keepButtonLabel : papelizSyncNoteConflictFlowWords.nextButtonLabel}
          </PapelizPillButton>
        </div>
      </>
    )
  }

  const renderResolvedScreen = () => (
    <>
      <h2 id="papeliz-sync-note-conflict-flow-title" className="text-lg leading-snug font-semibold">
        {papelizSyncNoteConflictFlowWords.resolvedTitle}
      </h2>
      <p className="mt-1 text-sm leading-[1.45] text-pretty text-papeliz-ink-muted">{papelizSyncNoteConflictFlowWords.resolvedLine}</p>
      <ul className={conflictFlowBox} aria-label="Notes resolved">
        {resolvedSyncNoteConflicts.map((resolvedNoteConflict, resolvedIndex) => {
          const vaultNoteFileName = getVaultEntryName(resolvedNoteConflict.vaultNoteRelativePath)
          return (
            // On a phone Version History takes its own line under the name, so the name never ends in "…".
            <li
              key={resolvedNoteConflict.papelizSyncClashId}
              className={joinPapelizClassNames('flex flex-wrap items-center gap-x-2.5 gap-y-2 px-3 py-2.5 sm:flex-nowrap', resolvedIndex > 0 && 'border-t border-papeliz-line')}
            >
              <span className="grid size-6 flex-none place-items-center rounded-full border border-[color-mix(in_srgb,var(--color-papeliz-diff-added-ink)_45%,transparent)] bg-papeliz-diff-added text-papeliz-diff-added-ink">
                <Check className="size-[13px]" aria-hidden="true" />
              </span>
              <div className="min-w-0 flex-[1_1_calc(100%-34px)] sm:flex-1">
                <p className="truncate text-[13px] font-semibold text-papeliz-ink" title={vaultNoteFileName}>
                  {vaultNoteFileName}
                </p>
                <p className={joinPapelizClassNames('mt-px flex items-center gap-1', smallInkSubtle)}>
                  <PapelizSyncNoteClashDeviceName noteClashVersion={resolvedNoteConflict.keptSyncNoteClashVersion} isDeviceNameBold={false} />
                </p>
              </div>
              <PapelizPillButton
                pillButtonVariant="line"
                pillButtonSize="small"
                className="ml-[34px] flex-none sm:ml-0"
                aria-label={`${papelizSyncNoteConflictFlowWords.versionHistoryButtonLabel} of ${vaultNoteFileName}`}
                onClick={() => showPapelizSyncOldVersions(papelizVaultId, resolvedNoteConflict.vaultNoteRelativePath)}
              >
                <History className="size-[13px]" aria-hidden="true" />
                {papelizSyncNoteConflictFlowWords.versionHistoryButtonLabel}
              </PapelizPillButton>
            </li>
          )
        })}
      </ul>
      <div className="mt-6 flex items-center justify-end gap-2">
        <PapelizPillButton pillButtonVariant="dialog-confirm" className="min-w-28" onClick={closeConflictFlow}>
          {papelizSyncNoteConflictFlowWords.doneButtonLabel}
        </PapelizPillButton>
      </div>
    </>
  )

  // Drawn on the page body, so it takes nothing from the status bar it is opened from.
  return createPortal(
    <dialog
      ref={conflictFlowDialogRef}
      aria-labelledby="papeliz-sync-note-conflict-flow-title"
      data-papeliz-sync-note-conflict-flow={shownStepKind}
      onCancel={(cancelEvent) => {
        cancelEvent.preventDefault()
        closeConflictFlow()
      }}
      className="papeliz-dialog-enter m-auto max-h-[calc(100dvh-32px)] w-[min(620px,calc(100vw-32px))] overflow-y-auto rounded-3xl border border-papeliz-line bg-papeliz-surface p-6 text-papeliz-ink shadow-papeliz-pop backdrop:bg-papeliz-backdrop max-sm:p-5"
    >
      {shownStepKind === 'resolved' ? renderResolvedScreen() : shownStepKind === 'note' && shownNoteClash !== undefined ? renderNoteScreen(shownNoteClash) : renderListScreen()}
    </dialog>,
    document.body,
  )
}
