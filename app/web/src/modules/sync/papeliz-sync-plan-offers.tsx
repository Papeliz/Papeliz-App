import { useEffect, useRef, useState, type ReactNode, type Ref } from 'react'
import { PapelizPillButton } from '../ui/papeliz-buttons'
import { joinPapelizClassNames } from '../ui/papeliz-class-names'
import { PapelizInfoTip } from '../ui/papeliz-info-tip'
import { PapelizSlidingChoiceGroup } from '../ui/papeliz-sliding-choice-group'
import {
  readPapelizSyncPlanChangeDirection,
  type PapelizSyncBillingPeriod,
  type PapelizSyncEngine,
  type PapelizSyncEngineSnapshot,
  type PapelizSyncPaidPlanName,
  type PapelizSyncPlanChangeReading,
  type PapelizSyncPlanOfferReading,
  type PapelizSyncWaitingPlanDowngradeReading,
} from './papeliz-sync-engine-contract'
import { choosePapelizSyncPlan, isPapelizSyncSubscriptionCurrent, startPapelizSyncSignInFromClick } from './papeliz-sync-flow-store'
import { PapelizSyncSignInFailureLine } from './papeliz-sync-sign-in-failure-line'
import { PapelizSyncChip, PapelizSyncFailureLine, PapelizSyncLoadingLine, PapelizSyncTextButton } from './papeliz-sync-page-parts'
import { PapelizSyncPlanChangeDialog } from './papeliz-sync-plan-change-dialog'
import {
  describePapelizSyncActionFailureNow,
  describePapelizSyncDay,
  describePapelizSyncPlanCardName,
  describePapelizSyncPlanDetailLines,
  describePapelizSyncPlanPriceAndStorage,
  describePapelizSyncWaitingPlanDowngrade,
  formatPapelizSyncFreePlanPrice,
  papelizSyncPlanDisplayNames,
} from './papeliz-sync-screen-words'
import { findPapelizSyncPlanOffersFirstBillingPeriod, usePapelizSyncSettingsGearRequestStore } from './papeliz-sync-settings-gear-request-store'

// The Sync page's Plans tab: Monthly | Yearly (Yearly chosen at first), then Free and each paid plan as a short card: its
// name ("Sync Plus") with Sign In, Upgrade or "Current" on one row, and under it, across the whole card, its price for a
// month and its storage ("$4 per month · 10 GB"), always on one row in any currency (cut with an ellipsis, its full
// text on hover, if it ever can't fit). Every card is the same height, with or without a button. On Free,
// Free is the blue card and every paid plan reads Upgrade. While a paid plan is live, every other card reads
// Upgrade or Downgrade, which asks the service and then confirms before anything is charged
// (papeliz-sync-plan-change-dialog.tsx); a downgrade waits for the end of the period already paid for, and the
// line over the plans says when. Upgrade is always the solid-blue main action; Downgrade, Keep Plan and Sign In are
// outlined, and Current is a soft-blue pill. The engine reads the plans from its own table, with no request, so they show
// at once, signed out or offline. The info icon by a plan's name shows its details (storage, synced vaults,
// devices, the largest file, version history) on hover and keyboard focus. A plan picked on the website's
// pricing page (in the address) is drawn picked, on its billing period, and scrolled to.

type PapelizSyncPlanOffersState =
  | { planOffersStateKind: 'loading' }
  | { planOffersStateKind: 'loaded'; syncPlanOffers: readonly PapelizSyncPlanOfferReading[] }
  | { planOffersStateKind: 'failed'; planOffersFailureWords: string }

// The plan drawn picked, in blue, when the address picked none and no paid plan is current.
const papelizSyncDefaultHighlightedPlanName = 'plus'

// The cards' pills (Current, Upgrade, Downgrade) share one width, Upgrade's own; a longer label keeps its words
// and grows to fit them.
const papelizSyncPlanCardPillWidthClassName = 'min-w-[77px]'

// "Current", on the card of the plan the account is on: a pill the size of the cards' buttons, in the plan chip's blue.
export function PapelizSyncCurrentPlanPill() {
  return (
    <span
      className={joinPapelizClassNames(
        'inline-flex h-[30px] flex-none items-center justify-center rounded-full border border-papeliz-blue-line bg-papeliz-blue-soft px-3 text-[13px] font-medium whitespace-nowrap text-papeliz-blue',
        papelizSyncPlanCardPillWidthClassName,
      )}
    >
      Current
    </span>
  )
}

export interface PapelizSyncPlanCardProps {
  syncPlanCardName: string
  syncPlanCardPriceAndStorageLine: string
  syncPlanCardDetailLines: readonly string[]
  isSyncPlanCardHighlighted: boolean
  syncPlanCardAction: ReactNode
  syncPlanCardRef?: Ref<HTMLLIElement>
  children?: ReactNode
}

export function PapelizSyncPlanCard({
  syncPlanCardName,
  syncPlanCardPriceAndStorageLine,
  syncPlanCardDetailLines,
  isSyncPlanCardHighlighted,
  syncPlanCardAction,
  syncPlanCardRef,
  children,
}: PapelizSyncPlanCardProps) {
  return (
    <li
      ref={syncPlanCardRef}
      className={joinPapelizClassNames(
        'rounded-xl border px-3 pt-1.5 pb-[7px]',
        isSyncPlanCardHighlighted ? 'border-papeliz-blue bg-papeliz-blue-soft/60' : 'border-papeliz-line bg-papeliz-surface',
      )}
    >
      {/* The name row is the buttons' height, so a card with no button is as tall as one with a button. */}
      <div className="flex min-h-[30px] items-center gap-2">
        <div className="flex min-w-0 flex-1 items-center">
          <p className="text-[13px] leading-tight font-semibold">{syncPlanCardName}</p>
          <PapelizInfoTip
            infoTipButtonLabel={`About ${syncPlanCardName}`}
            infoTipTitle={syncPlanCardName}
            infoTipLines={syncPlanCardDetailLines}
            infoTipButtonClassName="-my-0.5 ml-1"
          />
        </div>
        {syncPlanCardAction}
      </div>
      {/* One row whatever the currency: the whole card's width, and an ellipsis rather than a second row. */}
      <p className="-mt-0.5 truncate text-[12px] leading-4 text-papeliz-ink-muted" title={syncPlanCardPriceAndStorageLine}>
        {syncPlanCardPriceAndStorageLine}
      </p>
      {children}
    </li>
  )
}

interface PapelizSyncPlanOffersSectionProps {
  papelizSyncEngine: PapelizSyncEngine
  syncEngineSnapshot: PapelizSyncEngineSnapshot
  // Under the cards while a paid plan is current: how to change it.
  planOffersFooter?: ReactNode
}

export function PapelizSyncPlanOffersSection({ papelizSyncEngine, syncEngineSnapshot, planOffersFooter }: PapelizSyncPlanOffersSectionProps) {
  const [planOffersState, setPlanOffersState] = useState<PapelizSyncPlanOffersState>({ planOffersStateKind: 'loading' })
  // Goes up with Try again, to read the plans once more.
  const [planOffersReadCount, setPlanOffersReadCount] = useState(0)
  const syncPlanPickedFromAddress = usePapelizSyncSettingsGearRequestStore((requestState) => requestState.syncPlanPickedFromAddress)
  const syncSignInKind = syncEngineSnapshot.syncSignIn.syncSignInKind
  const syncAccount = syncSignInKind === 'signed-in' ? syncEngineSnapshot.syncAccount : null
  // A paid plan being paid for: its card says so, in its own billing period.
  const currentPaidSyncPlanName =
    syncAccount !== null && syncAccount.syncPlanName !== null && syncAccount.syncPlanName !== 'free' && isPapelizSyncSubscriptionCurrent(syncAccount.syncSubscriptionState)
      ? syncAccount.syncPlanName
      : null
  const currentSyncBillingPeriod = currentPaidSyncPlanName === null ? null : (syncAccount?.syncBillingPeriod ?? null)
  const syncWaitingPlanDowngrade = currentPaidSyncPlanName === null ? null : (syncAccount?.syncWaitingPlanDowngrade ?? null)
  // Only a renewing subscription changes plan here; one ending, or retrying a payment, is set right on
  // its own page first (Manage Subscription).
  const isSyncPlanChangeOpen = currentPaidSyncPlanName !== null && syncAccount?.syncSubscriptionState === 'active'
  // The tab opens on the paid plan's own period, unless the website picked one.
  const [chosenSyncBillingPeriod, setChosenSyncBillingPeriod] = useState<PapelizSyncBillingPeriod>(() =>
    syncPlanPickedFromAddress === null && currentSyncBillingPeriod !== null ? currentSyncBillingPeriod : findPapelizSyncPlanOffersFirstBillingPeriod(syncPlanPickedFromAddress),
  )
  const pickedSyncPlanOfferRef = useRef<HTMLLIElement>(null)
  // The card whose change is being asked about, the service's answer for the confirm, and why asking failed.
  const [askingSyncPlanOfferKey, setAskingSyncPlanOfferKey] = useState<string | null>(null)
  const [syncPlanChangeReading, setSyncPlanChangeReading] = useState<PapelizSyncPlanChangeReading | null>(null)
  const [syncPlanChangeFailureWords, setSyncPlanChangeFailureWords] = useState<string | null>(null)
  const isSyncAccountOnFreePlan = syncAccount?.syncPlanName === 'free' && currentPaidSyncPlanName === null
  // The blue card: the paid plan being paid for, else a plan the website picked, else Free for an account on Free,
  // else Plus.
  const highlightedSyncPlanName =
    currentPaidSyncPlanName ?? syncPlanPickedFromAddress?.pickedSyncPlanName ?? (isSyncAccountOnFreePlan ? 'free' : papelizSyncDefaultHighlightedPlanName)

  // Asks the service what a change would do, charging and changing nothing, then shows the confirm.
  const askSyncPlanChange = async (syncPlanOffer: PapelizSyncPlanOfferReading) => {
    setSyncPlanChangeFailureWords(null)
    setAskingSyncPlanOfferKey(`${syncPlanOffer.syncPlanName}-${syncPlanOffer.syncBillingPeriod}`)
    const planChangeOutcome = await papelizSyncEngine.changeSyncPlan(syncPlanOffer.syncPlanName, syncPlanOffer.syncBillingPeriod, false)
    setAskingSyncPlanOfferKey(null)
    if (planChangeOutcome.syncActionOutcome === 'done') {
      setSyncPlanChangeReading(planChangeOutcome.syncActionDoneValue)
      return
    }
    setSyncPlanChangeFailureWords(describePapelizSyncActionFailureNow(planChangeOutcome))
  }

  useEffect(() => {
    let isPlanListLeft = false
    void papelizSyncEngine.listSyncPlanOffers().then((planOffersOutcome) => {
      if (isPlanListLeft) return
      setPlanOffersState(
        planOffersOutcome.syncActionOutcome === 'done'
          ? { planOffersStateKind: 'loaded', syncPlanOffers: planOffersOutcome.syncActionDoneValue }
          : { planOffersStateKind: 'failed', planOffersFailureWords: describePapelizSyncActionFailureNow(planOffersOutcome) },
      )
    })
    return () => {
      isPlanListLeft = true
    }
  }, [papelizSyncEngine, planOffersReadCount])

  const isPlanOffersListShown = planOffersState.planOffersStateKind === 'loaded'
  const isPlanPickedFromAddress = (syncPlanPickedFromAddress?.pickedSyncPlanName ?? null) !== null
  useEffect(() => {
    if (isPlanOffersListShown && isPlanPickedFromAddress) pickedSyncPlanOfferRef.current?.scrollIntoView({ block: 'nearest' })
  }, [isPlanOffersListShown, isPlanPickedFromAddress])

  if (planOffersState.planOffersStateKind === 'failed') {
    return (
      <PapelizSyncFailureLine className="mt-3">
        {planOffersState.planOffersFailureWords}{' '}
        <PapelizSyncTextButton
          onClick={() => {
            setPlanOffersState({ planOffersStateKind: 'loading' })
            setPlanOffersReadCount(planOffersReadCount + 1)
          }}
        >
          Try Again
        </PapelizSyncTextButton>
      </PapelizSyncFailureLine>
    )
  }
  if (planOffersState.planOffersStateKind === 'loading') return <PapelizSyncLoadingLine>Loading the plans…</PapelizSyncLoadingLine>

  const shownSyncPlanOffers = planOffersState.syncPlanOffers.filter((syncPlanOffer) => syncPlanOffer.syncBillingPeriod === chosenSyncBillingPeriod)
  // Free at $0, in the paid plans' own currency; with no paid plan listed, its storage alone.
  const syncPlanOffersCurrencyCode = planOffersState.syncPlanOffers[0]?.syncPriceCurrencyCode ?? null
  const currentPlanPill = <PapelizSyncCurrentPlanPill />
  return (
    <div>
      <PapelizSlidingChoiceGroup<PapelizSyncBillingPeriod>
        slidingChoiceGroupLabel="Billing"
        slidingChoiceGroupRole="radiogroup"
        slidingChoiceGroupTone="solid-blue"
        chosenSlidingChoiceValue={chosenSyncBillingPeriod}
        onSlidingChoiceSelect={setChosenSyncBillingPeriod}
        slidingChoices={[
          { slidingChoiceValue: 'monthly', slidingChoiceContent: 'Monthly' },
          { slidingChoiceValue: 'yearly', slidingChoiceContent: 'Yearly' },
        ]}
      />
      {syncWaitingPlanDowngrade !== null && (
        <p className="mt-2 text-[12px] text-papeliz-ink-muted">
          {describePapelizSyncWaitingPlanDowngrade(
            syncWaitingPlanDowngrade.nextSyncPlanName,
            syncWaitingPlanDowngrade.nextSyncBillingPeriod,
            syncWaitingPlanDowngrade.syncPlanDowngradeAt,
            syncEngineSnapshot.syncAccount?.syncAccountReadAt ?? syncWaitingPlanDowngrade.syncPlanDowngradeAt,
          )}{' '}
          Your current plan’s limits stay until then.
        </p>
      )}
      <ul className="mt-2 flex flex-col gap-1.5">
        {/* Free, on both billing periods: no price and no checkout, since every account gets it at sign-in. */}
        <PapelizSyncPlanCard
          syncPlanCardName={describePapelizSyncPlanCardName('free')}
          syncPlanCardPriceAndStorageLine={describePapelizSyncPlanPriceAndStorage(
            syncPlanOffersCurrencyCode === null ? null : formatPapelizSyncFreePlanPrice(syncPlanOffersCurrencyCode),
            papelizSyncEngine.readSyncFreePlanLimits(),
          )}
          syncPlanCardDetailLines={describePapelizSyncPlanDetailLines(papelizSyncEngine.readSyncFreePlanLimits())}
          isSyncPlanCardHighlighted={currentPaidSyncPlanName === null && highlightedSyncPlanName === 'free'}
          syncPlanCardAction={
            isSyncAccountOnFreePlan
              ? currentPlanPill
              : syncSignInKind !== 'signed-in' && (
                  <PapelizPillButton
                    pillButtonVariant="line"
                    pillButtonSize="small"
                    className={papelizSyncPlanCardPillWidthClassName}
                    aria-label={`Sign In for ${papelizSyncPlanDisplayNames.free}`}
                    disabled={syncSignInKind === 'waiting-for-sign-in-page'}
                    onClick={() => void startPapelizSyncSignInFromClick(papelizSyncEngine, null, 'sync-plan-offers')}
                  >
                    Sign In
                  </PapelizPillButton>
                )
          }
        >
          <PapelizSyncSignInFailureLine syncSignInStartPlace="sync-plan-offers" className="mt-1" />
        </PapelizSyncPlanCard>
        {shownSyncPlanOffers.map((syncPlanOffer) => {
          // The paid plan's own card, in its own period (in both when its period isn't known).
          const isCurrentPaidPlanCard =
            currentPaidSyncPlanName === syncPlanOffer.syncPlanName && (currentSyncBillingPeriod === null || currentSyncBillingPeriod === syncPlanOffer.syncBillingPeriod)
          const isPlanHighlighted = currentPaidSyncPlanName === null ? syncPlanOffer.syncPlanName === highlightedSyncPlanName : isCurrentPaidPlanCard
          const syncPlanDisplayName = papelizSyncPlanDisplayNames[syncPlanOffer.syncPlanName]
          return (
            <PapelizSyncPlanCard
              key={`${syncPlanOffer.syncPlanName}-${syncPlanOffer.syncBillingPeriod}`}
              syncPlanCardRef={isPlanHighlighted ? pickedSyncPlanOfferRef : undefined}
              syncPlanCardName={describePapelizSyncPlanCardName(syncPlanOffer.syncPlanName)}
              syncPlanCardPriceAndStorageLine={describePapelizSyncPlanPriceAndStorage(syncPlanOffer.syncDisplayPricePerMonth, syncPlanOffer.syncVisiblePlanLimits)}
              syncPlanCardDetailLines={describePapelizSyncPlanDetailLines(syncPlanOffer.syncVisiblePlanLimits)}
              isSyncPlanCardHighlighted={isPlanHighlighted}
              syncPlanCardAction={
                currentPaidSyncPlanName !== null ? (
                  <PapelizSyncPlanChangeCardAction
                    syncPlanOffer={syncPlanOffer}
                    syncPlanDisplayName={syncPlanDisplayName}
                    currentPaidSyncPlanName={currentPaidSyncPlanName}
                    currentSyncBillingPeriod={currentSyncBillingPeriod}
                    isCurrentPaidPlanCard={isCurrentPaidPlanCard}
                    syncWaitingPlanDowngrade={syncWaitingPlanDowngrade}
                    isSyncPlanChangeOpen={isSyncPlanChangeOpen}
                    isSyncPlanChangeAsked={askingSyncPlanOfferKey === `${syncPlanOffer.syncPlanName}-${syncPlanOffer.syncBillingPeriod}`}
                    isAnySyncPlanChangeAsked={askingSyncPlanOfferKey !== null}
                    currentPlanPill={currentPlanPill}
                    onSyncPlanChangeAsk={() => void askSyncPlanChange(syncPlanOffer)}
                  />
                ) : (
                  <PapelizPillButton
                    pillButtonVariant="primary"
                    pillButtonSize="small"
                    className={papelizSyncPlanCardPillWidthClassName}
                    aria-label={`Upgrade to ${syncPlanDisplayName}, billed ${syncPlanOffer.syncBillingPeriod}`}
                    onClick={() =>
                      choosePapelizSyncPlan(papelizSyncEngine, syncEngineSnapshot, { syncPlanName: syncPlanOffer.syncPlanName, syncBillingPeriod: syncPlanOffer.syncBillingPeriod })
                    }
                  >
                    Upgrade
                  </PapelizPillButton>
                )
              }
            />
          )
        })}
      </ul>
      {syncPlanChangeFailureWords !== null && <PapelizSyncFailureLine className="mt-1.5">{syncPlanChangeFailureWords}</PapelizSyncFailureLine>}
      {currentPaidSyncPlanName !== null && planOffersFooter}
      {currentPaidSyncPlanName !== null && syncPlanChangeReading !== null && (
        <PapelizSyncPlanChangeDialog
          papelizSyncEngine={papelizSyncEngine}
          planChangeReading={syncPlanChangeReading}
          currentSyncPlanName={currentPaidSyncPlanName}
          onPlanChangeDialogClose={() => setSyncPlanChangeReading(null)}
        />
      )}
    </div>
  )
}

interface PapelizSyncPlanChangeCardActionProps {
  syncPlanOffer: PapelizSyncPlanOfferReading
  syncPlanDisplayName: string
  currentPaidSyncPlanName: PapelizSyncPaidPlanName
  currentSyncBillingPeriod: PapelizSyncBillingPeriod | null
  isCurrentPaidPlanCard: boolean
  syncWaitingPlanDowngrade: PapelizSyncWaitingPlanDowngradeReading | null
  isSyncPlanChangeOpen: boolean
  isSyncPlanChangeAsked: boolean
  isAnySyncPlanChangeAsked: boolean
  currentPlanPill: ReactNode
  onSyncPlanChangeAsk: () => void
}

// A card's action while a paid plan is live: Current on its own card (Keep Plan while a downgrade
// waits), the waiting downgrade's own card with its day, and Upgrade or Downgrade on every other.
export function PapelizSyncPlanChangeCardAction({
  syncPlanOffer,
  syncPlanDisplayName,
  currentPaidSyncPlanName,
  currentSyncBillingPeriod,
  isCurrentPaidPlanCard,
  syncWaitingPlanDowngrade,
  isSyncPlanChangeOpen,
  isSyncPlanChangeAsked,
  isAnySyncPlanChangeAsked,
  currentPlanPill,
  onSyncPlanChangeAsk,
}: PapelizSyncPlanChangeCardActionProps) {
  const [currentTime] = useState(() => Date.now())
  const isWaitingDowngradeCard =
    syncWaitingPlanDowngrade !== null &&
    syncWaitingPlanDowngrade.nextSyncPlanName === syncPlanOffer.syncPlanName &&
    syncWaitingPlanDowngrade.nextSyncBillingPeriod === syncPlanOffer.syncBillingPeriod
  if (isWaitingDowngradeCard) return <PapelizSyncChip syncChipTone="plan">From {describePapelizSyncDay(syncWaitingPlanDowngrade.syncPlanDowngradeAt, currentTime)}</PapelizSyncChip>
  if (isCurrentPaidPlanCard && (syncWaitingPlanDowngrade === null || !isSyncPlanChangeOpen)) return currentPlanPill
  if (!isSyncPlanChangeOpen) return null
  const syncPlanChangeDirection = readPapelizSyncPlanChangeDirection(currentPaidSyncPlanName, currentSyncBillingPeriod, syncPlanOffer.syncPlanName, syncPlanOffer.syncBillingPeriod)
  const syncPlanChangeButtonLabel = isCurrentPaidPlanCard ? 'Keep Plan' : syncPlanChangeDirection === 'upgrade' ? 'Upgrade' : 'Downgrade'
  return (
    <PapelizPillButton
      pillButtonVariant={syncPlanChangeButtonLabel === 'Upgrade' ? 'primary' : 'line'}
      pillButtonSize="small"
      className={papelizSyncPlanCardPillWidthClassName}
      aria-label={`${syncPlanChangeButtonLabel}: ${syncPlanDisplayName}, billed ${syncPlanOffer.syncBillingPeriod}`}
      disabled={isAnySyncPlanChangeAsked}
      onClick={onSyncPlanChangeAsk}
    >
      {isSyncPlanChangeAsked ? 'Checking…' : syncPlanChangeButtonLabel}
    </PapelizPillButton>
  )
}
