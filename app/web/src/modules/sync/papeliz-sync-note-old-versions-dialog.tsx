import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { PapelizPillButton } from '../ui/papeliz-buttons'
import { PapelizConfirmDialog } from '../ui/papeliz-confirm-dialog'
import { PapelizLoadingRing } from '../ui/papeliz-loading-ring'
import { usePapelizSyncClockTime } from './papeliz-sync-clock'
import type { PapelizSyncActionOutcome, PapelizSyncNoteVersionReading, PapelizSyncOldVersionDeletionReading } from './papeliz-sync-engine-contract'
import {
  describePapelizSyncActionFailure,
  describePapelizSyncActionFailureNow,
  describePapelizSyncClockTime,
  describePapelizSyncNoteOldVersionDeleteConfirm,
  describePapelizSyncNoteOldVersionDeletion,
  describePapelizSyncNoteVersionDetail,
  papelizSyncNoteOldVersionsWords,
  titlePapelizSyncNoteOldVersionsDialog,
} from './papeliz-sync-screen-words'
import { describePapelizSyncNoteVersionRowTime } from './papeliz-sync-note-conflict-flow-words'
import { PapelizSyncDialogFrame, PapelizSyncFailureLine, PapelizSyncLoadingLine, PapelizSyncPageSmallText } from './papeliz-sync-page-parts'

// A note's old versions, newest first: each is the note as it was in one kept version of its vault.
// Look at one, restore it, which makes it the newest version on every device, or delete it. Old versions
// count toward storage, so deleting one, or all of them, frees room; the newest version always stays.
// Each delete is confirmed.

interface PapelizSyncNoteOldVersionsDialogProps {
  vaultNoteTitle: string
  // Read when the dialog opens and again after each delete, so the list shows what is left. The host
  // keys the dialog by its note, so another note opens a new one.
  readNoteVersions: () => Promise<PapelizSyncActionOutcome<PapelizSyncNoteVersionReading[]>>
  readNoteVersionBytes: (papelizSyncVaultVersionId: string) => Promise<PapelizSyncActionOutcome<Uint8Array>>
  restoreNoteVersion: (papelizSyncVaultVersionId: string) => Promise<PapelizSyncActionOutcome>
  deleteNoteOldVersion: (papelizSyncVaultVersionId: string) => Promise<PapelizSyncActionOutcome<PapelizSyncOldVersionDeletionReading>>
  deleteNoteOldVersions: () => Promise<PapelizSyncActionOutcome<PapelizSyncOldVersionDeletionReading>>
  onNoteOldVersionsClose: () => void
  isSyncDialogDrawnInPlace: boolean
}

type PapelizSyncShownNoteVersionText = { papelizSyncVaultVersionId: string; shownNoteVersionText: string | null; shownNoteVersionFailureWords: string | null }

// Which delete waits for its confirm: one version, or every old one.
type PapelizSyncNoteOldVersionDeleteRequest =
  | { noteOldVersionDeleteKind: 'one-version'; deletedNoteVersion: PapelizSyncNoteVersionReading }
  | { noteOldVersionDeleteKind: 'every-old-version' }

// Counts old versions that hold stored content and can be deleted; the newest version and
// deletion-marker rows are excluded.
export function countPapelizSyncDeletableOldNoteVersions(listedNoteVersions: readonly PapelizSyncNoteVersionReading[]): number {
  return listedNoteVersions.slice(1).filter((noteVersion) => !noteVersion.isSyncNoteDeletedInVersion).length
}

export interface PapelizSyncNoteOldVersionRowProps {
  noteVersion: PapelizSyncNoteVersionReading
  noteVersionIndex: number
  syncClockTime: number
  isNoteVersionActionRunning: boolean
  restoringVaultVersionId: string | null
  restoredVaultVersionId: string | null
  shownNoteVersionText: PapelizSyncShownNoteVersionText | null
  onShowNoteVersionText: (papelizSyncVaultVersionId: string) => void
  onRestoreNoteVersion: (papelizSyncVaultVersionId: string) => void
  onRequestDeleteNoteVersion: (noteVersion: PapelizSyncNoteVersionReading) => void
}

export function PapelizSyncNoteOldVersionRow({
  noteVersion,
  noteVersionIndex,
  syncClockTime,
  isNoteVersionActionRunning,
  restoringVaultVersionId,
  restoredVaultVersionId,
  shownNoteVersionText,
  onShowNoteVersionText,
  onRestoreNoteVersion,
  onRequestDeleteNoteVersion,
}: PapelizSyncNoteOldVersionRowProps) {
  // Shown in the conflict flow's short words ("20 min ago"), with the exact time in its tooltip and the Delete's name.
  const noteVersionClockTime = describePapelizSyncClockTime(noteVersion.syncNoteVersionSavedAt, syncClockTime)
  return (
    <li className="px-3 py-2.5">
      {/* On a phone the buttons go under the time together, at the right, rather than squeezing it. */}
      <div className="flex flex-wrap items-center justify-end gap-2">
        <div className="min-w-[9rem] flex-1">
          <p className="text-[13px] font-medium">
            <time dateTime={new Date(noteVersion.syncNoteVersionSavedAt).toISOString()} title={noteVersionClockTime}>
              {describePapelizSyncNoteVersionRowTime(noteVersion.syncNoteVersionSavedAt, syncClockTime)}
            </time>
            {noteVersionIndex === 0 && <span className="ml-1.5 text-[11.5px] font-semibold text-papeliz-blue">{papelizSyncNoteOldVersionsWords.currentVersionBadge}</span>}
          </p>
          <p className="text-[12px] text-papeliz-ink-subtle">
            {describePapelizSyncNoteVersionDetail(noteVersion.syncNoteVersionDeviceName, noteVersion.isSyncNoteVersionFromThisDevice === true, noteVersion.isSyncNoteDeletedInVersion, noteVersion.syncNoteVersionStoredByteLength)}
          </p>
        </div>
        <div className="flex flex-none items-center gap-2">
          {noteVersion.isSyncNoteDeletedInVersion ? (
            <span className="inline-flex h-7 items-center rounded-full bg-papeliz-surface-gray px-2.5 text-[11.5px] font-medium text-papeliz-ink-subtle">
              {papelizSyncNoteOldVersionsWords.deletedVersionLine}
            </span>
          ) : (
            <>
              <PapelizPillButton pillButtonVariant="gray" pillButtonSize="small" onClick={() => onShowNoteVersionText(noteVersion.papelizSyncVaultVersionId)}>
                {papelizSyncNoteOldVersionsWords.lookButtonLabel}
              </PapelizPillButton>
              {noteVersionIndex > 0 && (
                <PapelizPillButton
                  pillButtonVariant="line"
                  pillButtonSize="small"
                  disabled={isNoteVersionActionRunning}
                  onClick={() => onRestoreNoteVersion(noteVersion.papelizSyncVaultVersionId)}
                >
                  {restoringVaultVersionId === noteVersion.papelizSyncVaultVersionId && <PapelizLoadingRing />}
                  {restoredVaultVersionId === noteVersion.papelizSyncVaultVersionId ? papelizSyncNoteOldVersionsWords.restoredButtonLabel : papelizSyncNoteOldVersionsWords.restoreButtonLabel}
                </PapelizPillButton>
              )}
              {noteVersionIndex > 0 && (
                <PapelizPillButton
                  pillButtonVariant="line"
                  pillButtonSize="small"
                  aria-label={`Delete the version from ${noteVersionClockTime}`}
                  disabled={isNoteVersionActionRunning}
                  onClick={() => onRequestDeleteNoteVersion(noteVersion)}
                >
                  {papelizSyncNoteOldVersionsWords.deleteButtonLabel}
                </PapelizPillButton>
              )}
            </>
          )}
        </div>
      </div>
      {shownNoteVersionText?.papelizSyncVaultVersionId === noteVersion.papelizSyncVaultVersionId &&
        (shownNoteVersionText.shownNoteVersionFailureWords !== null ? (
          <PapelizSyncFailureLine className="mt-2">{shownNoteVersionText.shownNoteVersionFailureWords}</PapelizSyncFailureLine>
        ) : shownNoteVersionText.shownNoteVersionText === null ? (
          <PapelizSyncLoadingLine>{papelizSyncNoteOldVersionsWords.noteVersionOpeningWords}</PapelizSyncLoadingLine>
        ) : (
          <pre className="papeliz-selectable-text mt-2 max-h-56 overflow-y-auto rounded-xl bg-papeliz-surface-soft px-3 py-2 font-mono text-[12.5px] leading-relaxed whitespace-pre-wrap">
            {shownNoteVersionText.shownNoteVersionText}
          </pre>
        ))}
    </li>
  )
}

export function PapelizSyncNoteOldVersionsDialog({
  vaultNoteTitle,
  readNoteVersions,
  readNoteVersionBytes,
  restoreNoteVersion,
  deleteNoteOldVersion,
  deleteNoteOldVersions,
  onNoteOldVersionsClose,
  isSyncDialogDrawnInPlace,
}: PapelizSyncNoteOldVersionsDialogProps) {
  const syncClockTime = usePapelizSyncClockTime()
  const [noteVersionsOutcome, setNoteVersionsOutcome] = useState<PapelizSyncActionOutcome<PapelizSyncNoteVersionReading[]> | null>(null)
  const [noteVersionsReadCount, setNoteVersionsReadCount] = useState(0)
  const [shownNoteVersionText, setShownNoteVersionText] = useState<PapelizSyncShownNoteVersionText | null>(null)
  const [restoredVaultVersionId, setRestoredVaultVersionId] = useState<string | null>(null)
  const [restoringVaultVersionId, setRestoringVaultVersionId] = useState<string | null>(null)
  const [noteRestoreFailureWords, setNoteRestoreFailureWords] = useState<string | null>(null)
  const [noteOldVersionDeleteRequest, setNoteOldVersionDeleteRequest] = useState<PapelizSyncNoteOldVersionDeleteRequest | null>(null)
  const [isNoteOldVersionDeleteRunning, setIsNoteOldVersionDeleteRunning] = useState(false)
  const [noteOldVersionDeleteWords, setNoteOldVersionDeleteWords] = useState<{ deleteResultWords: string; isDeleteFailed: boolean } | null>(null)

  // The latest reader, so a new function from each of the host's renders doesn't read again; the host
  // keys this dialog by its note.
  const readNoteVersionsRef = useRef(readNoteVersions)
  useEffect(() => {
    readNoteVersionsRef.current = readNoteVersions
  })
  useEffect(() => {
    let isNoteOldVersionsDialogLeft = false
    void readNoteVersionsRef.current().then((readNoteVersionsOutcome) => {
      if (!isNoteOldVersionsDialogLeft) setNoteVersionsOutcome(readNoteVersionsOutcome)
    })
    return () => {
      isNoteOldVersionsDialogLeft = true
    }
  }, [noteVersionsReadCount])

  const showNoteVersionText = async (papelizSyncVaultVersionId: string) => {
    setShownNoteVersionText({ papelizSyncVaultVersionId, shownNoteVersionText: null, shownNoteVersionFailureWords: null })
    const noteVersionBytesOutcome = await readNoteVersionBytes(papelizSyncVaultVersionId)
    setShownNoteVersionText(
      noteVersionBytesOutcome.syncActionOutcome === 'done'
        ? { papelizSyncVaultVersionId, shownNoteVersionText: new TextDecoder().decode(noteVersionBytesOutcome.syncActionDoneValue), shownNoteVersionFailureWords: null }
        : { papelizSyncVaultVersionId, shownNoteVersionText: null, shownNoteVersionFailureWords: describePapelizSyncActionFailureNow(noteVersionBytesOutcome) },
    )
  }

  const restoreChosenNoteVersion = async (papelizSyncVaultVersionId: string) => {
    setRestoringVaultVersionId(papelizSyncVaultVersionId)
    setNoteRestoreFailureWords(null)
    const noteRestoreOutcome = await restoreNoteVersion(papelizSyncVaultVersionId)
    setRestoringVaultVersionId(null)
    if (noteRestoreOutcome.syncActionOutcome === 'done') setRestoredVaultVersionId(papelizSyncVaultVersionId)
    else setNoteRestoreFailureWords(describePapelizSyncActionFailureNow(noteRestoreOutcome))
  }

  const deleteConfirmedNoteOldVersions = async (confirmedDeleteRequest: PapelizSyncNoteOldVersionDeleteRequest) => {
    setIsNoteOldVersionDeleteRunning(true)
    const noteOldVersionDeleteOutcome =
      confirmedDeleteRequest.noteOldVersionDeleteKind === 'one-version'
        ? await deleteNoteOldVersion(confirmedDeleteRequest.deletedNoteVersion.papelizSyncVaultVersionId)
        : await deleteNoteOldVersions()
    setIsNoteOldVersionDeleteRunning(false)
    setNoteOldVersionDeleteRequest(null)
    setNoteOldVersionDeleteWords(
      noteOldVersionDeleteOutcome.syncActionOutcome === 'done'
        ? { deleteResultWords: describePapelizSyncNoteOldVersionDeletion(noteOldVersionDeleteOutcome.syncActionDoneValue), isDeleteFailed: false }
        : { deleteResultWords: describePapelizSyncActionFailureNow(noteOldVersionDeleteOutcome), isDeleteFailed: true },
    )
    if (
      confirmedDeleteRequest.noteOldVersionDeleteKind === 'every-old-version' ||
      shownNoteVersionText?.papelizSyncVaultVersionId === confirmedDeleteRequest.deletedNoteVersion.papelizSyncVaultVersionId
    ) {
      setShownNoteVersionText(null)
    }
    setNoteVersionsReadCount((readCount) => readCount + 1)
  }

  const listedNoteVersions = noteVersionsOutcome?.syncActionOutcome === 'done' ? noteVersionsOutcome.syncActionDoneValue : []
  // The newest version always stays, and deletion-marker rows have no stored version to delete.
  const oldNoteVersionCount = countPapelizSyncDeletableOldNoteVersions(listedNoteVersions)
  const isNoteVersionActionRunning = restoringVaultVersionId !== null || isNoteOldVersionDeleteRunning

  const noteOldVersionDeleteConfirm =
    noteOldVersionDeleteRequest === null ? null : (
      <PapelizConfirmDialog
        confirmDialogTitle={
          noteOldVersionDeleteRequest.noteOldVersionDeleteKind === 'one-version' ? papelizSyncNoteOldVersionsWords.deleteOneConfirmTitle : papelizSyncNoteOldVersionsWords.deleteAllConfirmTitle
        }
        confirmDialogBody={
          <p>
            {describePapelizSyncNoteOldVersionDeleteConfirm(
              noteOldVersionDeleteRequest.noteOldVersionDeleteKind,
              noteOldVersionDeleteRequest.noteOldVersionDeleteKind === 'one-version' ? noteOldVersionDeleteRequest.deletedNoteVersion.syncNoteVersionSavedAt : null,
              oldNoteVersionCount,
              vaultNoteTitle,
              syncClockTime,
            )}
          </p>
        }
        confirmButtonLabel={isNoteOldVersionDeleteRunning ? papelizSyncNoteOldVersionsWords.deleteRunningButtonLabel : papelizSyncNoteOldVersionsWords.deleteButtonLabel}
        isConfirmActionDangerous
        isConfirmButtonDisabled={isNoteOldVersionDeleteRunning}
        onConfirm={() => void deleteConfirmedNoteOldVersions(noteOldVersionDeleteRequest)}
        onCancel={() => {
          if (!isNoteOldVersionDeleteRunning) setNoteOldVersionDeleteRequest(null)
        }}
      />
    )

  return (
    <>
      <PapelizSyncDialogFrame
        syncDialogTitleId="papeliz-sync-note-old-versions-dialog-title"
        isSyncDialogDrawnInPlace={isSyncDialogDrawnInPlace}
        onSyncDialogCancel={() => {
          if (noteOldVersionDeleteRequest === null) onNoteOldVersionsClose()
        }}
        syncDialogTitle={titlePapelizSyncNoteOldVersionsDialog()}
        syncDialogIntro={papelizSyncNoteOldVersionsWords.noteOldVersionsIntro}
        syncDialogWidthClassName="w-[min(600px,calc(100vw-32px))]"
        syncDialogFooter={
          <>
            <PapelizPillButton pillButtonVariant="dialog-cancel" className="mr-auto" onClick={onNoteOldVersionsClose}>
              {papelizSyncNoteOldVersionsWords.closeButtonLabel}
            </PapelizPillButton>
            <PapelizPillButton
              pillButtonVariant="line"
              disabled={oldNoteVersionCount === 0 || isNoteVersionActionRunning}
              onClick={() => setNoteOldVersionDeleteRequest({ noteOldVersionDeleteKind: 'every-old-version' })}
            >
              {papelizSyncNoteOldVersionsWords.deleteAllButtonLabel}
            </PapelizPillButton>
          </>
        }
      >
        <div className="mt-4">
          {noteVersionsOutcome === null ? (
            <PapelizSyncLoadingLine>{papelizSyncNoteOldVersionsWords.noteOldVersionsReadingWords}</PapelizSyncLoadingLine>
          ) : noteVersionsOutcome.syncActionOutcome === 'failed' ? (
            <PapelizSyncFailureLine>{describePapelizSyncActionFailure(noteVersionsOutcome, syncClockTime)}</PapelizSyncFailureLine>
          ) : listedNoteVersions.length === 0 ? (
            <p className="text-[13px] text-papeliz-ink-muted">{papelizSyncNoteOldVersionsWords.noteOldVersionsEmptyLine}</p>
          ) : (
            <ol className="divide-y divide-papeliz-line overflow-hidden rounded-2xl border border-papeliz-line">
              {listedNoteVersions.map((noteVersion, noteVersionIndex) => (
                <PapelizSyncNoteOldVersionRow
                  key={noteVersion.papelizSyncVaultVersionId}
                  noteVersion={noteVersion}
                  noteVersionIndex={noteVersionIndex}
                  syncClockTime={syncClockTime}
                  isNoteVersionActionRunning={isNoteVersionActionRunning}
                  restoringVaultVersionId={restoringVaultVersionId}
                  restoredVaultVersionId={restoredVaultVersionId}
                  shownNoteVersionText={shownNoteVersionText}
                  onShowNoteVersionText={(papelizSyncVaultVersionId) => void showNoteVersionText(papelizSyncVaultVersionId)}
                  onRestoreNoteVersion={(papelizSyncVaultVersionId) => void restoreChosenNoteVersion(papelizSyncVaultVersionId)}
                  onRequestDeleteNoteVersion={(deletedNoteVersion) => setNoteOldVersionDeleteRequest({ noteOldVersionDeleteKind: 'one-version', deletedNoteVersion })}
                />
              ))}
            </ol>
          )}
          {noteRestoreFailureWords !== null && <PapelizSyncFailureLine className="mt-2">{noteRestoreFailureWords}</PapelizSyncFailureLine>}
          {noteOldVersionDeleteWords !== null &&
            (noteOldVersionDeleteWords.isDeleteFailed ? (
              <PapelizSyncFailureLine className="mt-2">{noteOldVersionDeleteWords.deleteResultWords}</PapelizSyncFailureLine>
            ) : (
              <PapelizSyncPageSmallText className="mt-2">{noteOldVersionDeleteWords.deleteResultWords}</PapelizSyncPageSmallText>
            ))}
        </div>
      </PapelizSyncDialogFrame>
      {/* Beside the dialog, not inside it, so its Esc closes only the confirm; where the dialog is drawn,
          so a press in it is never a press outside the Settings gear. */}
      {noteOldVersionDeleteConfirm !== null && drawPapelizSyncNoteOldVersionsConfirmWhereDialogIs(noteOldVersionDeleteConfirm, isSyncDialogDrawnInPlace)}
    </>
  )
}

function drawPapelizSyncNoteOldVersionsConfirmWhereDialogIs(noteOldVersionDeleteConfirm: ReactNode, isSyncDialogDrawnInPlace: boolean): ReactNode {
  return isSyncDialogDrawnInPlace ? noteOldVersionDeleteConfirm : createPortal(noteOldVersionDeleteConfirm, document.body)
}
