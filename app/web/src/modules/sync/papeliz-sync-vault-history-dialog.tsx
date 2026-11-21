import { History } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { PapelizPillButton } from '../ui/papeliz-buttons'
import { PapelizConfirmDialog } from '../ui/papeliz-confirm-dialog'
import { PapelizLoadingRing } from '../ui/papeliz-loading-ring'
import { usePapelizSyncClockTime } from './papeliz-sync-clock'
import { PapelizSyncDialogInfoButton } from './papeliz-sync-dialog-tip-mark'
import type { PapelizSyncActionOutcome, PapelizSyncVaultHistoryDeletionReading, PapelizSyncVaultHistoryVersionReading } from './papeliz-sync-engine-contract'
import {
  describePapelizSyncActionFailure,
  describePapelizSyncActionFailureNow,
  describePapelizSyncClockTime,
  describePapelizSyncVaultHistoryDeletion,
  describePapelizSyncVaultHistoryVersionDetail,
  describePapelizSyncVaultRestoreConfirm,
  describePapelizSyncVaultRestoreDone,
  groupPapelizSyncVaultHistoryVersionsByDay,
  papelizSyncVaultHistoryWords,
  titlePapelizSyncVaultHistoryDialog,
} from './papeliz-sync-screen-words'
import { PapelizSyncDialogFrame, PapelizSyncEscapeKeyBoundary, PapelizSyncFailureLine, PapelizSyncLoadingLine, PapelizSyncPageSmallText } from './papeliz-sync-page-parts'

// A synced vault's version history: every kept version of the whole vault, newest first, grouped by
// the day it was saved. Restore puts the vault back as it was then, on every device, after a confirm
// that says the vault as it is now is kept and can be restored too. The newest version is the vault as
// it is, so it has no Restore. Free Up Space, for this vault, is in the footer; once it has deleted, Version History
// opens again with what was freed in a soft blue line above its buttons.

interface PapelizSyncVaultHistoryDialogProps {
  syncVaultName: string
  // Read when the dialog opens and again after a restore, so the restore shows as the newest version.
  // The page keys the dialog by its vault, so another vault opens a new one.
  readVaultHistoryVersions: () => Promise<PapelizSyncActionOutcome<PapelizSyncVaultHistoryVersionReading[]>>
  restoreVaultHistoryVersion: (papelizSyncVaultVersionId: string) => Promise<PapelizSyncActionOutcome>
  // Restoring changes the synced copy: a read-only or paused account can only look.
  isVaultRestoreAllowed: boolean
  // Free Up Space for this vault; left out where it isn't offered.
  onVaultFreeUpSpaceOpen?: () => void
  // What Free Up Space did, when it was opened from here and has just deleted; null otherwise.
  vaultFreeUpSpaceOutcome?: PapelizSyncActionOutcome<PapelizSyncVaultHistoryDeletionReading> | null
  onVaultHistoryClose: () => void
  isSyncDialogDrawnInPlace: boolean
}

export function PapelizSyncVaultHistoryDialog({
  syncVaultName,
  readVaultHistoryVersions,
  restoreVaultHistoryVersion,
  isVaultRestoreAllowed,
  onVaultFreeUpSpaceOpen,
  vaultFreeUpSpaceOutcome = null,
  onVaultHistoryClose,
  isSyncDialogDrawnInPlace,
}: PapelizSyncVaultHistoryDialogProps) {
  const syncClockTime = usePapelizSyncClockTime()
  const [vaultHistoryVersionsOutcome, setVaultHistoryVersionsOutcome] = useState<PapelizSyncActionOutcome<PapelizSyncVaultHistoryVersionReading[]> | null>(null)
  const [vaultHistoryReadCount, setVaultHistoryReadCount] = useState(0)
  const [vaultVersionToRestore, setVaultVersionToRestore] = useState<PapelizSyncVaultHistoryVersionReading | null>(null)
  const [isVaultRestoreRunning, setIsVaultRestoreRunning] = useState(false)
  const [vaultRestoreResultWords, setVaultRestoreResultWords] = useState<{ vaultRestoreWords: string; isVaultRestoreFailed: boolean } | null>(null)

  // The latest reader, so a new function from each of the page's renders doesn't read again; the page
  // keys this dialog by its vault.
  const readVaultHistoryVersionsRef = useRef(readVaultHistoryVersions)
  useEffect(() => {
    readVaultHistoryVersionsRef.current = readVaultHistoryVersions
  })
  useEffect(() => {
    let isVaultHistoryDialogLeft = false
    void readVaultHistoryVersionsRef.current().then((readVaultHistoryVersionsOutcome) => {
      if (!isVaultHistoryDialogLeft) setVaultHistoryVersionsOutcome(readVaultHistoryVersionsOutcome)
    })
    return () => {
      isVaultHistoryDialogLeft = true
    }
  }, [vaultHistoryReadCount])

  const restoreConfirmedVaultVersion = async (confirmedVaultVersion: PapelizSyncVaultHistoryVersionReading) => {
    setIsVaultRestoreRunning(true)
    setVaultRestoreResultWords(null)
    const vaultRestoreOutcome = await restoreVaultHistoryVersion(confirmedVaultVersion.papelizSyncVaultVersionId)
    setIsVaultRestoreRunning(false)
    setVaultVersionToRestore(null)
    setVaultRestoreResultWords(
      vaultRestoreOutcome.syncActionOutcome === 'done'
        ? { vaultRestoreWords: describePapelizSyncVaultRestoreDone(syncVaultName, confirmedVaultVersion.syncVaultVersionSavedAt, Date.now()), isVaultRestoreFailed: false }
        : { vaultRestoreWords: describePapelizSyncActionFailureNow(vaultRestoreOutcome), isVaultRestoreFailed: true },
    )
    if (vaultRestoreOutcome.syncActionOutcome === 'done') setVaultHistoryReadCount((readCount) => readCount + 1)
  }

  const listedVaultVersions = vaultHistoryVersionsOutcome?.syncActionOutcome === 'done' ? vaultHistoryVersionsOutcome.syncActionDoneValue : []
  const newestVaultVersionId = listedVaultVersions[0]?.papelizSyncVaultVersionId ?? null
  const vaultHistoryDayGroups = groupPapelizSyncVaultHistoryVersionsByDay(listedVaultVersions, syncClockTime)

  return (
    <>
      <PapelizSyncDialogFrame
        syncDialogTitleId="papeliz-sync-vault-history-dialog-title"
        SyncDialogIcon={History}
        isSyncDialogDrawnInPlace={isSyncDialogDrawnInPlace}
        onSyncDialogCancel={() => {
          if (vaultVersionToRestore === null) onVaultHistoryClose()
        }}
        syncDialogTitle={titlePapelizSyncVaultHistoryDialog(syncVaultName)}
        syncDialogIntro={
          <>
            {papelizSyncVaultHistoryWords.vaultHistoryIntro}{' '}
            <PapelizSyncDialogInfoButton
              infoButtonLabel={papelizSyncVaultHistoryWords.vaultHistoryKeptInfoButtonLabel}
              infoTipTitle={papelizSyncVaultHistoryWords.vaultHistoryKeptInfoTitle}
              infoTipLines={papelizSyncVaultHistoryWords.vaultHistoryKeptInfoLines}
              infoButtonClassName="-my-0.5"
            />
          </>
        }
        syncDialogWidthClassName="w-[min(560px,calc(100vw-32px))]"
        syncDialogFooter={
          <>
            <PapelizPillButton pillButtonVariant="dialog-cancel" className="mr-auto min-w-28" onClick={onVaultHistoryClose}>
              {papelizSyncVaultHistoryWords.closeButtonLabel}
            </PapelizPillButton>
            {onVaultFreeUpSpaceOpen !== undefined && (
              <PapelizPillButton pillButtonVariant="line" disabled={isVaultRestoreRunning} onClick={onVaultFreeUpSpaceOpen}>
                {papelizSyncVaultHistoryWords.freeUpSpaceButtonLabel}
              </PapelizPillButton>
            )}
          </>
        }
      >
        <div className="mt-4">
          {vaultHistoryVersionsOutcome === null ? (
            <PapelizSyncLoadingLine>{papelizSyncVaultHistoryWords.vaultHistoryReadingWords}</PapelizSyncLoadingLine>
          ) : vaultHistoryVersionsOutcome.syncActionOutcome === 'failed' ? (
            <PapelizSyncFailureLine>{describePapelizSyncActionFailure(vaultHistoryVersionsOutcome, syncClockTime)}</PapelizSyncFailureLine>
          ) : listedVaultVersions.length === 0 ? (
            <p className="text-[13px] text-papeliz-ink-muted">{papelizSyncVaultHistoryWords.vaultHistoryEmptyLine}</p>
          ) : (
            // Long histories scroll here, so the title and the footer stay in view.
            <div className="-mx-1 max-h-[min(420px,52dvh)] overflow-y-auto overscroll-contain px-1 [scrollbar-width:thin]">
              {vaultHistoryDayGroups.map((vaultHistoryDayGroup, vaultHistoryDayIndex) => (
                <section key={vaultHistoryDayGroup.vaultHistoryDayLabel} aria-label={vaultHistoryDayGroup.vaultHistoryDayLabel}>
                  <h3 className={`${vaultHistoryDayIndex === 0 ? '' : 'mt-3.5 '}mb-1.5 text-[12px] font-medium text-papeliz-ink-subtle`}>{vaultHistoryDayGroup.vaultHistoryDayLabel}</h3>
                  <ol className="divide-y divide-papeliz-line overflow-hidden rounded-2xl border border-papeliz-line">
                    {vaultHistoryDayGroup.vaultHistoryDayVersions.map((vaultHistoryVersion) => {
                      const isNewestVaultVersion = vaultHistoryVersion.papelizSyncVaultVersionId === newestVaultVersionId
                      const vaultVersionClockTime = describePapelizSyncClockTime(vaultHistoryVersion.syncVaultVersionSavedAt, vaultHistoryVersion.syncVaultVersionSavedAt)
                      return (
                        <li key={vaultHistoryVersion.papelizSyncVaultVersionId} className="flex min-h-12 items-center gap-2 px-3 py-2.5">
                          <div className="min-w-0 flex-1">
                            <p className="text-[13px] font-medium tabular-nums">
                              {vaultVersionClockTime}
                              {isNewestVaultVersion && <span className="ml-1.5 text-[11.5px] font-semibold text-papeliz-blue">{papelizSyncVaultHistoryWords.currentVersionBadge}</span>}
                            </p>
                            <p className="text-[12px] text-papeliz-ink-subtle">{describePapelizSyncVaultHistoryVersionDetail(vaultHistoryVersion, syncClockTime)}</p>
                          </div>
                          {!isNewestVaultVersion && (
                            <PapelizPillButton
                              pillButtonVariant="line"
                              pillButtonSize="small"
                              aria-label={`Restore “${syncVaultName}” as it was at ${describePapelizSyncClockTime(vaultHistoryVersion.syncVaultVersionSavedAt, syncClockTime)}`}
                              title={isVaultRestoreAllowed ? undefined : papelizSyncVaultHistoryWords.restoreUnavailableTitle}
                              disabled={!isVaultRestoreAllowed || isVaultRestoreRunning}
                              onClick={() => setVaultVersionToRestore(vaultHistoryVersion)}
                            >
                              {isVaultRestoreRunning && vaultVersionToRestore?.papelizSyncVaultVersionId === vaultHistoryVersion.papelizSyncVaultVersionId && <PapelizLoadingRing />}
                              {papelizSyncVaultHistoryWords.restoreButtonLabel}
                            </PapelizPillButton>
                          )}
                        </li>
                      )
                    })}
                  </ol>
                </section>
              ))}
            </div>
          )}
          <div aria-live="polite">
            {vaultFreeUpSpaceOutcome !== null &&
              (vaultFreeUpSpaceOutcome.syncActionOutcome === 'done' ? (
                <p className="mt-3 rounded-xl border border-papeliz-blue-line bg-papeliz-blue-soft px-3 py-2 text-[12.5px] leading-[1.45] text-papeliz-ink">
                  {describePapelizSyncVaultHistoryDeletion(vaultFreeUpSpaceOutcome.syncActionDoneValue)}
                </p>
              ) : (
                <PapelizSyncFailureLine className="mt-3">{describePapelizSyncActionFailureNow(vaultFreeUpSpaceOutcome)}</PapelizSyncFailureLine>
              ))}
            {vaultRestoreResultWords !== null &&
              (vaultRestoreResultWords.isVaultRestoreFailed ? (
                <PapelizSyncFailureLine className="mt-2">{vaultRestoreResultWords.vaultRestoreWords}</PapelizSyncFailureLine>
              ) : (
                <PapelizSyncPageSmallText className="mt-2">{vaultRestoreResultWords.vaultRestoreWords}</PapelizSyncPageSmallText>
              ))}
          </div>
        </div>
      </PapelizSyncDialogFrame>
      {/* Beside the dialog, not inside it, so its Esc closes only the confirm; where the dialog is drawn,
          so a press in it is never a press outside the Settings gear. */}
      {vaultVersionToRestore !== null &&
        drawPapelizSyncVaultHistoryConfirmWhereDialogIs(
          <PapelizSyncEscapeKeyBoundary
            onEscapeKey={() => {
              if (!isVaultRestoreRunning) setVaultVersionToRestore(null)
            }}
          >
            <PapelizConfirmDialog
              confirmDialogTitle={papelizSyncVaultHistoryWords.restoreConfirmTitle}
              confirmDialogBody={describePapelizSyncVaultRestoreConfirm(syncVaultName, vaultVersionToRestore.syncVaultVersionSavedAt, syncClockTime).map(
                (vaultRestoreConfirmLine, vaultRestoreConfirmLineIndex) => (
                  <p key={vaultRestoreConfirmLine} className={vaultRestoreConfirmLineIndex === 0 ? undefined : 'mt-2'}>
                    {vaultRestoreConfirmLine}
                  </p>
                ),
              )}
              confirmButtonLabel={isVaultRestoreRunning ? papelizSyncVaultHistoryWords.restoreRunningButtonLabel : papelizSyncVaultHistoryWords.restoreConfirmButtonLabel}
              isConfirmButtonDisabled={isVaultRestoreRunning}
              onConfirm={() => void restoreConfirmedVaultVersion(vaultVersionToRestore)}
              onCancel={() => {
                if (!isVaultRestoreRunning) setVaultVersionToRestore(null)
              }}
            />
          </PapelizSyncEscapeKeyBoundary>,
          isSyncDialogDrawnInPlace,
        )}
    </>
  )
}

function drawPapelizSyncVaultHistoryConfirmWhereDialogIs(vaultRestoreConfirm: ReactNode, isSyncDialogDrawnInPlace: boolean): ReactNode {
  return isSyncDialogDrawnInPlace ? vaultRestoreConfirm : createPortal(vaultRestoreConfirm, document.body)
}
