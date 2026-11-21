import { ArrowRightLeft } from 'lucide-react'
import { useState } from 'react'
import { PapelizPillButton } from '../ui/papeliz-buttons'
import { PapelizLoadingWords } from '../ui/papeliz-loading-dots'
import { PapelizLoadingRing } from '../ui/papeliz-loading-ring'
import type { PapelizSyncEngine, PapelizSyncPaidPlanName, PapelizSyncPlanChangeReading } from './papeliz-sync-engine-contract'
import { PapelizSyncDialogFrame, PapelizSyncFailureLine } from './papeliz-sync-page-parts'
import { describePapelizSyncActionFailureNow, describePapelizSyncPlanChangeConfirm } from './papeliz-sync-screen-words'

// The confirm before a plan change on the Plans tab, from the service's own answer to the change asked
// unconfirmed: an upgrade says it is charged now; a downgrade says when the smaller plan starts, that
// nothing is charged, and how far the account is over the smaller plan's limits; keeping the current
// plan says the waiting change is dropped. Nothing is charged or changed until its button is pressed.
// A modal <dialog> sits above the page wherever it is drawn, so it is drawn in place.

interface PapelizSyncPlanChangeDialogProps {
  papelizSyncEngine: PapelizSyncEngine
  planChangeReading: PapelizSyncPlanChangeReading
  currentSyncPlanName: PapelizSyncPaidPlanName
  onPlanChangeDialogClose: () => void
}

export function PapelizSyncPlanChangeDialog({ papelizSyncEngine, planChangeReading, currentSyncPlanName, onPlanChangeDialogClose }: PapelizSyncPlanChangeDialogProps) {
  const [isPlanChangeConfirming, setIsPlanChangeConfirming] = useState(false)
  const [planChangeFailureWords, setPlanChangeFailureWords] = useState<string | null>(null)
  const [currentTime] = useState(() => Date.now())
  const { planChangeConfirmTitle, planChangeConfirmLines, planChangeConfirmButtonLabel } = describePapelizSyncPlanChangeConfirm(planChangeReading, currentSyncPlanName, currentTime)

  const confirmPlanChange = async () => {
    setIsPlanChangeConfirming(true)
    setPlanChangeFailureWords(null)
    const planChangeOutcome = await papelizSyncEngine.changeSyncPlan(planChangeReading.nextSyncPlanName, planChangeReading.nextSyncBillingPeriod, true)
    if (planChangeOutcome.syncActionOutcome === 'done') {
      onPlanChangeDialogClose()
      return
    }
    setPlanChangeFailureWords(describePapelizSyncActionFailureNow(planChangeOutcome))
    setIsPlanChangeConfirming(false)
  }

  return (
    <PapelizSyncDialogFrame
      syncDialogTitleId="papeliz-sync-plan-change-dialog-title"
      SyncDialogIcon={ArrowRightLeft}
      isSyncDialogDrawnInBlueBox
      isSyncDialogDrawnInPlace
      onSyncDialogCancel={() => {
        if (!isPlanChangeConfirming) onPlanChangeDialogClose()
      }}
      syncDialogTitle={planChangeConfirmTitle}
      syncDialogFooter={
        <>
          <PapelizPillButton pillButtonVariant="dialog-cancel" disabled={isPlanChangeConfirming} onClick={onPlanChangeDialogClose}>
            Cancel
          </PapelizPillButton>
          <PapelizPillButton pillButtonVariant="primary" disabled={isPlanChangeConfirming} onClick={() => void confirmPlanChange()}>
            {isPlanChangeConfirming && <PapelizLoadingRing loadingRingTone="on-blue" />}
            {isPlanChangeConfirming ? <PapelizLoadingWords loadingWords="Changing your plan…" /> : planChangeConfirmButtonLabel}
          </PapelizPillButton>
        </>
      }
    >
      <div className="mt-3 flex flex-col gap-2 text-[13px] leading-[1.5] text-papeliz-ink-muted">
        {planChangeConfirmLines.map((planChangeConfirmLine) => (
          <p key={planChangeConfirmLine}>{planChangeConfirmLine}</p>
        ))}
      </div>
      {planChangeFailureWords !== null && <PapelizSyncFailureLine className="mt-3">{planChangeFailureWords}</PapelizSyncFailureLine>}
    </PapelizSyncDialogFrame>
  )
}
