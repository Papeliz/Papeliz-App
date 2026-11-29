import { useEffect, useId, useRef, useState } from 'react'
import { PapelizConfirmDialog } from '../ui/papeliz-confirm-dialog'
import { PapelizListboxSelect } from '../ui/papeliz-listbox-select'
import { PapelizSlidingChoiceGroup } from '../ui/papeliz-sliding-choice-group'
import type { PapelizSyncAccountVaultReading, PapelizSyncActionOutcome, PapelizSyncVaultHistoryDeletionReading } from './papeliz-sync-engine-contract'
import { readPapelizSyncActionPreviewFirstLook } from './papeliz-sync-engine-preview-store'
import {
  describePapelizSyncActionFailureNow,
  describePapelizSyncVaultHistorySpace,
  papelizSyncVaultHistoryAgeChoices,
  papelizSyncVaultHistoryFreeUpSpaceWords,
  readPapelizSyncVaultHistoryDeletedBeforeTime,
  type PapelizSyncVaultHistoryAgeChoice,
} from './papeliz-sync-screen-words'
import { PapelizSyncEscapeKeyBoundary, PapelizSyncFailureLine, PapelizSyncLoadingLine } from './papeliz-sync-page-parts'

// Free Up Space: deletes one synced vault's old versions saved before a date (30 days, 90 days or a
// year ago, each named by its date), or all of them, after showing what that frees. The vault as it is
// now stays. With more than one vault on the account, it asks which. Works for any vault on the account,
// open here or not, locked or not, since Sync deletes kept versions without opening any file.

interface PapelizSyncVaultHistoryFreeUpSpaceDialogProps {
  accountVaults: readonly PapelizSyncAccountVaultReading[]
  // The vault it starts on: the open vault's, or the one whose history it was opened from; else the first.
  initialPapelizSyncVaultId: string | null
  readVaultHistorySpace: (papelizSyncVaultId: string, syncVaultHistoryDeletedBeforeTime: number | null) => Promise<PapelizSyncActionOutcome<PapelizSyncVaultHistoryDeletionReading>>
  deleteVaultHistory: (papelizSyncVaultId: string, syncVaultHistoryDeletedBeforeTime: number | null) => Promise<PapelizSyncActionOutcome<PapelizSyncVaultHistoryDeletionReading>>
  // With the vault it deleted from, which may not be the one it started on.
  onFreeUpSpaceDone: (freeUpSpaceOutcome: PapelizSyncActionOutcome<PapelizSyncVaultHistoryDeletionReading>, freedPapelizSyncVaultId: string) => void
  onFreeUpSpaceCancel: () => void
}

function readPapelizSyncVaultHistorySpaceKey(papelizSyncVaultId: string, vaultHistoryAgeChoice: PapelizSyncVaultHistoryAgeChoice): string {
  return `${papelizSyncVaultId}:${vaultHistoryAgeChoice}`
}

export function PapelizSyncVaultHistoryFreeUpSpaceDialog({
  accountVaults,
  initialPapelizSyncVaultId,
  readVaultHistorySpace,
  deleteVaultHistory,
  onFreeUpSpaceDone,
  onFreeUpSpaceCancel,
}: PapelizSyncVaultHistoryFreeUpSpaceDialogProps) {
  const vaultFieldId = useId()
  // Each choice's date is counted from when the dialog opened, so what it read is what it deletes.
  const [freeUpSpaceOpenedAt] = useState(() => Date.now())
  const [chosenPapelizSyncVaultId, setChosenPapelizSyncVaultId] = useState(
    () => accountVaults.find((accountVault) => accountVault.papelizSyncVaultId === initialPapelizSyncVaultId)?.papelizSyncVaultId ?? accountVaults[0]?.papelizSyncVaultId ?? '',
  )
  const [chosenVaultHistoryAgeChoice, setChosenVaultHistoryAgeChoice] = useState<PapelizSyncVaultHistoryAgeChoice>('30-days')
  // What each vault and age would free, read once each.
  const [vaultHistorySpaceOutcomesByKey, setVaultHistorySpaceOutcomesByKey] = useState<ReadonlyMap<string, PapelizSyncActionOutcome<PapelizSyncVaultHistoryDeletionReading>>>(new Map())
  // A held preview (development builds only) can start it deleting.
  const [isFreeUpSpaceRunning, setIsFreeUpSpaceRunning] = useState(() => readPapelizSyncActionPreviewFirstLook('free-up-space').isSyncActionRunningFirst)
  // Held deleting in a preview, it still puts away, so the previewer stays in reach.
  const [isFreeUpSpaceRunningHeldInPreview] = useState(() => readPapelizSyncActionPreviewFirstLook('free-up-space').isSyncActionRunningFirst)
  const chosenAgeChoice =
    papelizSyncVaultHistoryAgeChoices.find((vaultHistoryAgeChoice) => vaultHistoryAgeChoice.vaultHistoryAgeChoice === chosenVaultHistoryAgeChoice) ?? papelizSyncVaultHistoryAgeChoices[0]!
  const syncVaultHistoryDeletedBeforeTime = readPapelizSyncVaultHistoryDeletedBeforeTime(chosenAgeChoice.vaultHistoryAgeDayCount, freeUpSpaceOpenedAt)
  const chosenVaultHistorySpaceKey = readPapelizSyncVaultHistorySpaceKey(chosenPapelizSyncVaultId, chosenVaultHistoryAgeChoice)
  const chosenVaultHistorySpaceOutcome = vaultHistorySpaceOutcomesByKey.get(chosenVaultHistorySpaceKey)
  const chosenAccountVaultName = accountVaults.find((accountVault) => accountVault.papelizSyncVaultId === chosenPapelizSyncVaultId)?.syncVaultName ?? ''

  // The latest reader, so a new function from each of the page's renders doesn't read again.
  const readVaultHistorySpaceRef = useRef(readVaultHistorySpace)
  useEffect(() => {
    readVaultHistorySpaceRef.current = readVaultHistorySpace
  })
  useEffect(() => {
    if (chosenPapelizSyncVaultId === '' || vaultHistorySpaceOutcomesByKey.has(chosenVaultHistorySpaceKey)) return
    let isFreeUpSpaceDialogLeft = false
    void readVaultHistorySpaceRef.current(chosenPapelizSyncVaultId, syncVaultHistoryDeletedBeforeTime).then((vaultHistorySpaceOutcome) => {
      if (!isFreeUpSpaceDialogLeft) setVaultHistorySpaceOutcomesByKey((readOutcomesByKey) => new Map(readOutcomesByKey).set(chosenVaultHistorySpaceKey, vaultHistorySpaceOutcome))
    })
    return () => {
      isFreeUpSpaceDialogLeft = true
    }
  }, [chosenPapelizSyncVaultId, syncVaultHistoryDeletedBeforeTime, chosenVaultHistorySpaceKey, vaultHistorySpaceOutcomesByKey])

  const freeUpSpace = async () => {
    setIsFreeUpSpaceRunning(true)
    const freeUpSpaceOutcome = await deleteVaultHistory(chosenPapelizSyncVaultId, syncVaultHistoryDeletedBeforeTime)
    setIsFreeUpSpaceRunning(false)
    onFreeUpSpaceDone(freeUpSpaceOutcome, chosenPapelizSyncVaultId)
  }

  const isNothingToDelete = chosenVaultHistorySpaceOutcome?.syncActionOutcome !== 'done' || chosenVaultHistorySpaceOutcome.syncActionDoneValue.syncDeletedVaultVersionCount === 0

  return (
    <PapelizSyncEscapeKeyBoundary
      onEscapeKey={() => {
        if (!isFreeUpSpaceRunning || isFreeUpSpaceRunningHeldInPreview) onFreeUpSpaceCancel()
      }}
    >
      <PapelizConfirmDialog
        confirmDialogTitle={papelizSyncVaultHistoryFreeUpSpaceWords.freeUpSpaceTitle}
        confirmDialogBody={
          <>
            <p>{papelizSyncVaultHistoryFreeUpSpaceWords.freeUpSpaceIntro}</p>
            {accountVaults.length > 1 && (
              <>
                <label id={`${vaultFieldId}-label`} htmlFor={vaultFieldId} className="mt-4 mb-1.5 block text-[13px] font-medium text-papeliz-ink">
                  {papelizSyncVaultHistoryFreeUpSpaceWords.vaultFieldLabel}
                </label>
                <PapelizListboxSelect
                  listboxSelectTriggerId={vaultFieldId}
                  listboxSelectLabelId={`${vaultFieldId}-label`}
                  listboxSelectOptions={accountVaults.map((accountVault) => ({ listboxOptionValue: accountVault.papelizSyncVaultId, listboxOptionLabel: accountVault.syncVaultName }))}
                  chosenListboxOptionValue={chosenPapelizSyncVaultId}
                  isListboxSelectDisabled={isFreeUpSpaceRunning}
                  onListboxOptionChoose={setChosenPapelizSyncVaultId}
                />
              </>
            )}
            <p className="mt-4 mb-1.5 text-[13px] font-medium text-papeliz-ink">{papelizSyncVaultHistoryFreeUpSpaceWords.ageChoiceGroupTitle}</p>
            <PapelizSlidingChoiceGroup<PapelizSyncVaultHistoryAgeChoice>
              slidingChoiceGroupLabel={papelizSyncVaultHistoryFreeUpSpaceWords.ageChoiceGroupLabel}
              slidingChoiceGroupRole="radiogroup"
              slidingChoices={papelizSyncVaultHistoryAgeChoices.map((vaultHistoryAgeChoice) => ({
                slidingChoiceValue: vaultHistoryAgeChoice.vaultHistoryAgeChoice,
                // The short label below 640 px, where four long ones overflow the dialog.
                slidingChoiceContent: (
                  <>
                    <span className="max-sm:hidden">{vaultHistoryAgeChoice.vaultHistoryAgeChoiceLabel}</span>
                    <span className="sm:hidden">{vaultHistoryAgeChoice.vaultHistoryAgeChoiceShortLabel}</span>
                  </>
                ),
                slidingChoiceTitle: vaultHistoryAgeChoice.vaultHistoryAgeChoiceLabel,
              }))}
              chosenSlidingChoiceValue={chosenVaultHistoryAgeChoice}
              onSlidingChoiceSelect={(vaultHistoryAgeChoice) => {
                if (!isFreeUpSpaceRunning) setChosenVaultHistoryAgeChoice(vaultHistoryAgeChoice)
              }}
            />
            <div className="mt-3 min-h-[2.9em] text-[13px] leading-[1.45]" aria-live="polite">
              {chosenVaultHistorySpaceOutcome === undefined ? (
                <PapelizSyncLoadingLine>{papelizSyncVaultHistoryFreeUpSpaceWords.readingWords}</PapelizSyncLoadingLine>
              ) : chosenVaultHistorySpaceOutcome.syncActionOutcome === 'failed' ? (
                <PapelizSyncFailureLine>{describePapelizSyncActionFailureNow(chosenVaultHistorySpaceOutcome)}</PapelizSyncFailureLine>
              ) : (
                <p>
                  {describePapelizSyncVaultHistorySpace(chosenVaultHistorySpaceOutcome.syncActionDoneValue, chosenAccountVaultName, syncVaultHistoryDeletedBeforeTime, freeUpSpaceOpenedAt)}
                  {chosenVaultHistorySpaceOutcome.syncActionDoneValue.syncDeletedVaultVersionCount > 0 && ` ${papelizSyncVaultHistoryFreeUpSpaceWords.cannotBeUndoneLine}`}
                </p>
              )}
            </div>
          </>
        }
        confirmButtonLabel={isFreeUpSpaceRunning ? papelizSyncVaultHistoryFreeUpSpaceWords.runningButtonLabel : papelizSyncVaultHistoryFreeUpSpaceWords.confirmButtonLabel}
        isConfirmActionDangerous
        isConfirmButtonDisabled={isFreeUpSpaceRunning || isNothingToDelete}
        onConfirm={() => void freeUpSpace()}
        onCancel={() => {
          if (!isFreeUpSpaceRunning || isFreeUpSpaceRunningHeldInPreview) onFreeUpSpaceCancel()
        }}
      />
    </PapelizSyncEscapeKeyBoundary>
  )
}
