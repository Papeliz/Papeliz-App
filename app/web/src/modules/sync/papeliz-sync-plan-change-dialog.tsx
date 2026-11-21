import { ArrowRightLeft, Info } from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react'
import { createPortal } from 'react-dom'
import { PapelizPillButton } from '../ui/papeliz-buttons'
import { joinPapelizClassNames } from '../ui/papeliz-class-names'
import { PapelizLoadingWords } from '../ui/papeliz-loading-dots'
import { PapelizLoadingRing } from '../ui/papeliz-loading-ring'
import { PapelizSlidingChoiceGroup } from '../ui/papeliz-sliding-choice-group'
import type { PapelizSyncBillingPeriod, PapelizSyncEngine, PapelizSyncPaidPlanName, PapelizSyncPlanChangeReading, PapelizSyncPlanOfferReading } from './papeliz-sync-engine-contract'
import { PapelizSyncDialogFrame, PapelizSyncFailureLine } from './papeliz-sync-page-parts'
import {
  describePapelizSyncActionFailureNow,
  describePapelizSyncPlanChangeConfirm,
  describePapelizSyncPlanYearlySaving,
  describePapelizSyncUpgradePrice,
  describePapelizSyncYearlySavingBadge,
  describePapelizSyncYearlySavingInMonths,
  describePapelizSyncYearlySavingWhyTitle,
  formatPapelizSyncPriceInMinorUnits,
  papelizSyncBillingPeriodDisplayNames,
  papelizSyncPlanChangeCurrentPlanWords,
  papelizSyncPlanDisplayNames,
  papelizSyncYearlySavingTableWords,
  readPapelizSyncPlanYearlySavings,
  type PapelizSyncPlanYearlySaving,
} from './papeliz-sync-screen-words'

// The confirm before a plan change on the Plans tab, from the service's own answer to the change asked
// unconfirmed: an upgrade says it is charged now; a downgrade says when the smaller plan starts, that
// nothing is charged, and how far the account is over the smaller plan's limits; keeping the current
// plan says the waiting change is dropped. Nothing is charged or changed until its button is pressed.
// An upgrade shows its price for one month, large, as the website's plan cards do; a year's total shows only in the
// Yearly badge's table. Every upgrade holds Monthly | Yearly, the Plans tab's own sliding switch: it opens on the
// period pressed, and choosing the other asks the service about that period too. To another plan, both periods are
// upgrades; on the same plan, the other side is the period paid now, which shows its price, says it is the current plan
// and offers nothing to press. The Yearly side carries the website's green "Save 3 Months" badge; where the side is
// too narrow (a phone), the badge sits beside the price's line instead.
// A modal <dialog> sits above the page wherever it is drawn, so it is drawn in place.

const papelizSyncBillingPeriodChoiceOrder: readonly PapelizSyncBillingPeriod[] = ['monthly', 'yearly']

// The badge's table, as the website's: hovering waits this long first, so a pointer passing over the mark doesn't
// open it; it is this wide, and this far from the mark and the window's edges.
const papelizSyncYearlySavingTipShowDelayMilliseconds = 380
const papelizSyncYearlySavingTipWidthPixels = 320
const papelizSyncYearlySavingTipGapPixels = 8

const papelizSyncYearlySavingTableCellClassName = 'border-b border-white/15 px-1.5 py-[3px] text-right whitespace-nowrap first:pl-0 first:text-left last:pr-0'

// One of the table's three parts: a title, then a row a plan under three headings.
function PapelizSyncYearlySavingTable({
  yearlySavingTableTitle,
  yearlySavingTableHeadings,
  yearlySavingTableRows,
  isYearlySavingTableBold = false,
}: {
  yearlySavingTableTitle: string
  yearlySavingTableHeadings: readonly [string, string, string]
  yearlySavingTableRows: ReadonlyArray<readonly [string, string, string]>
  isYearlySavingTableBold?: boolean
}) {
  return (
    <section className="grid gap-1.5">
      <strong className="block border-b border-white/25 pb-[7px] text-center text-xs font-semibold">{yearlySavingTableTitle}</strong>
      <table className="w-full table-fixed border-collapse tabular-nums">
        <thead>
          <tr>
            <th scope="col" className={`${papelizSyncYearlySavingTableCellClassName} w-[34%] font-semibold text-white`}>
              {yearlySavingTableHeadings[0]}
            </th>
            <th scope="col" className={`${papelizSyncYearlySavingTableCellClassName} w-[28%] font-semibold text-white/75`}>
              {yearlySavingTableHeadings[1]}
            </th>
            <th scope="col" className={`${papelizSyncYearlySavingTableCellClassName} w-[38%] font-semibold text-white/75`}>
              {yearlySavingTableHeadings[2]}
            </th>
          </tr>
        </thead>
        <tbody>
          {yearlySavingTableRows.map(([planCell, firstAmountCell, secondAmountCell]) => (
            <tr key={planCell}>
              <th scope="row" className={`${papelizSyncYearlySavingTableCellClassName} font-normal`}>
                {planCell}
              </th>
              <td className={joinPapelizClassNames(papelizSyncYearlySavingTableCellClassName, isYearlySavingTableBold && 'font-bold')}>{firstAmountCell}</td>
              <td className={joinPapelizClassNames(papelizSyncYearlySavingTableCellClassName, isYearlySavingTableBold && 'font-bold')}>{secondAmountCell}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  )
}

// What each plan costs billed monthly and billed yearly, and why yearly saves its months: the website's table.
export function PapelizSyncYearlySavingTables({ syncPlanYearlySavings, yearlyMonthsSaved }: { syncPlanYearlySavings: readonly PapelizSyncPlanYearlySaving[]; yearlyMonthsSaved: number }) {
  const formatPrice = (syncPlanYearlySaving: PapelizSyncPlanYearlySaving, syncPriceInMinorUnits: number) =>
    formatPapelizSyncPriceInMinorUnits(syncPriceInMinorUnits, syncPlanYearlySaving.syncPriceCurrencyCode)
  const tableWords = papelizSyncYearlySavingTableWords
  return (
    <div className="grid gap-[22px]">
      <PapelizSyncYearlySavingTable
        yearlySavingTableTitle={tableWords.monthlyTableTitle}
        yearlySavingTableHeadings={[tableWords.monthlyTablePlanHeading, tableWords.forMonthHeading, tableWords.forTwelveMonthsHeading]}
        yearlySavingTableRows={syncPlanYearlySavings.map((syncPlanYearlySaving) => [
          papelizSyncPlanDisplayNames[syncPlanYearlySaving.syncPlanName],
          formatPrice(syncPlanYearlySaving, syncPlanYearlySaving.monthlyBilledPriceForMonth),
          formatPrice(syncPlanYearlySaving, syncPlanYearlySaving.monthlyBilledPriceForTwelveMonths),
        ])}
      />
      <PapelizSyncYearlySavingTable
        yearlySavingTableTitle={tableWords.yearlyTableTitle}
        yearlySavingTableHeadings={[tableWords.yearlyTablePlanHeading, tableWords.forMonthHeading, tableWords.forTwelveMonthsHeading]}
        yearlySavingTableRows={syncPlanYearlySavings.map((syncPlanYearlySaving) => [
          papelizSyncPlanDisplayNames[syncPlanYearlySaving.syncPlanName],
          formatPrice(syncPlanYearlySaving, syncPlanYearlySaving.yearlyBilledPriceForMonth),
          formatPrice(syncPlanYearlySaving, syncPlanYearlySaving.yearlyBilledPriceForTwelveMonths),
        ])}
      />
      <PapelizSyncYearlySavingTable
        yearlySavingTableTitle={describePapelizSyncYearlySavingWhyTitle(yearlyMonthsSaved)}
        yearlySavingTableHeadings={[tableWords.yearlyTablePlanHeading, tableWords.savingHeading, tableWords.savingInMonthsHeading]}
        yearlySavingTableRows={syncPlanYearlySavings.map((syncPlanYearlySaving) => [
          papelizSyncPlanDisplayNames[syncPlanYearlySaving.syncPlanName],
          formatPrice(syncPlanYearlySaving, syncPlanYearlySaving.yearlySaving),
          describePapelizSyncYearlySavingInMonths(syncPlanYearlySaving),
        ])}
        isYearlySavingTableBold
      />
    </div>
  )
}

// The green "Save 3 Months" badge and its ⓘ, as the website's Yearly badge. Hovering the mark opens the table; a press
// pins it open without choosing Yearly, and a second press, a press elsewhere or Esc (which leaves the dialog open)
// closes it. The table is shown in the top layer, over the dialog, under the mark or above it when there's no room.
// The mark isn't a button of its own, since it sits inside the switch's Yearly side; the plan's saving is read out with
// the price instead.
function PapelizSyncYearlySavingBadge({
  yearlySavingBadgeWords,
  syncPlanYearlySavings,
  yearlyMonthsSaved,
  className,
}: {
  yearlySavingBadgeWords: string
  syncPlanYearlySavings: readonly PapelizSyncPlanYearlySaving[]
  yearlyMonthsSaved: number
  className?: string
}) {
  const yearlySavingMarkRef = useRef<HTMLSpanElement>(null)
  const yearlySavingTipRef = useRef<HTMLDivElement>(null)
  const yearlySavingShowTimerRef = useRef<number | null>(null)
  const isYearlySavingTipPinnedRef = useRef(false)
  // Where the open table is drawn: inside the dialog, so it stays in its top layer and outside the switch's button.
  const [yearlySavingTipPlace, setYearlySavingTipPlace] = useState<HTMLElement | null>(null)
  const isYearlySavingTipOpen = yearlySavingTipPlace !== null

  const cancelYearlySavingTipShow = () => {
    if (yearlySavingShowTimerRef.current === null) return
    window.clearTimeout(yearlySavingShowTimerRef.current)
    yearlySavingShowTimerRef.current = null
  }
  const openYearlySavingTip = () => setYearlySavingTipPlace(yearlySavingMarkRef.current?.closest('dialog') ?? document.body)
  const closeYearlySavingTip = useCallback(() => {
    if (yearlySavingShowTimerRef.current !== null) window.clearTimeout(yearlySavingShowTimerRef.current)
    yearlySavingShowTimerRef.current = null
    isYearlySavingTipPinnedRef.current = false
    setYearlySavingTipPlace(null)
  }, [])

  useLayoutEffect(() => {
    const yearlySavingTip = yearlySavingTipRef.current
    if (!isYearlySavingTipOpen || yearlySavingTip === null) return
    const placeYearlySavingTip = () => {
      const yearlySavingMark = yearlySavingMarkRef.current
      if (yearlySavingMark === null) return
      const yearlySavingMarkRect = yearlySavingMark.getBoundingClientRect()
      const yearlySavingTipLeft = Math.max(
        papelizSyncYearlySavingTipGapPixels,
        Math.min(
          yearlySavingMarkRect.left + yearlySavingMarkRect.width / 2 - yearlySavingTip.offsetWidth / 2,
          window.innerWidth - yearlySavingTip.offsetWidth - papelizSyncYearlySavingTipGapPixels,
        ),
      )
      const isYearlySavingTipAbove =
        window.innerHeight - yearlySavingMarkRect.bottom - papelizSyncYearlySavingTipGapPixels < yearlySavingTip.offsetHeight && yearlySavingMarkRect.top > yearlySavingTip.offsetHeight
      yearlySavingTip.style.left = `${yearlySavingTipLeft}px`
      yearlySavingTip.style.top = `${
        isYearlySavingTipAbove
          ? yearlySavingMarkRect.top - papelizSyncYearlySavingTipGapPixels - yearlySavingTip.offsetHeight
          : Math.min(yearlySavingMarkRect.bottom + papelizSyncYearlySavingTipGapPixels, Math.max(papelizSyncYearlySavingTipGapPixels, window.innerHeight - yearlySavingTip.offsetHeight - papelizSyncYearlySavingTipGapPixels))
      }px`
      yearlySavingTip.style.visibility = 'visible'
    }
    const closeOnPressElsewhere = (pointerEvent: PointerEvent) => {
      if (!yearlySavingMarkRef.current?.contains(pointerEvent.target as Node)) closeYearlySavingTip()
    }
    // Esc closes the table first, and the dialog only on the next Esc.
    const closeOnEscape = (keyboardEvent: KeyboardEvent) => {
      if (keyboardEvent.key !== 'Escape') return
      keyboardEvent.preventDefault()
      keyboardEvent.stopPropagation()
      closeYearlySavingTip()
    }
    yearlySavingTip.showPopover()
    placeYearlySavingTip()
    document.addEventListener('pointerdown', closeOnPressElsewhere, true)
    document.addEventListener('keydown', closeOnEscape, true)
    window.addEventListener('scroll', placeYearlySavingTip, true)
    window.addEventListener('resize', placeYearlySavingTip)
    return () => {
      document.removeEventListener('pointerdown', closeOnPressElsewhere, true)
      document.removeEventListener('keydown', closeOnEscape, true)
      window.removeEventListener('scroll', placeYearlySavingTip, true)
      window.removeEventListener('resize', placeYearlySavingTip)
      if (yearlySavingTip.matches(':popover-open')) yearlySavingTip.hidePopover()
    }
  }, [isYearlySavingTipOpen, closeYearlySavingTip])

  useEffect(() => cancelYearlySavingTipShow, [])

  return (
    <span
      className={joinPapelizClassNames(
        'inline-flex items-center gap-[3px] rounded-full bg-papeliz-diff-added px-1.5 py-0.5 text-[10.5px] leading-4 font-semibold whitespace-nowrap text-papeliz-diff-added-ink',
        className,
      )}
    >
      {yearlySavingBadgeWords}
      <span
        ref={yearlySavingMarkRef}
        aria-hidden="true"
        className="-mr-0.5 inline-grid size-3.5 cursor-help place-items-center rounded-full hover:bg-papeliz-diff-added-ink/15"
        onMouseEnter={() => {
          cancelYearlySavingTipShow()
          yearlySavingShowTimerRef.current = window.setTimeout(() => {
            yearlySavingShowTimerRef.current = null
            openYearlySavingTip()
          }, papelizSyncYearlySavingTipShowDelayMilliseconds)
        }}
        onMouseLeave={() => {
          if (!isYearlySavingTipPinnedRef.current) closeYearlySavingTip()
        }}
        // A pinning press belongs to the mark alone: it doesn't choose Yearly.
        onClick={(clickEvent: ReactMouseEvent) => {
          clickEvent.stopPropagation()
          clickEvent.preventDefault()
          if (isYearlySavingTipPinnedRef.current) {
            closeYearlySavingTip()
            return
          }
          cancelYearlySavingTipShow()
          isYearlySavingTipPinnedRef.current = true
          openYearlySavingTip()
        }}
      >
        <Info className="size-3" strokeWidth={2.25} />
      </span>
      {yearlySavingTipPlace !== null &&
        createPortal(
          // Hidden until placed, so it never shows at the corner first.
          <div
            ref={yearlySavingTipRef}
            popover="manual"
            aria-hidden="true"
            className="pointer-events-none invisible fixed inset-auto m-0 overflow-visible rounded-xl border border-white/15 bg-papeliz-topbar px-3.5 py-3 text-left text-xs leading-snug font-normal text-white shadow-papeliz-pop"
            style={{ width: `min(${papelizSyncYearlySavingTipWidthPixels}px, calc(100vw - ${papelizSyncYearlySavingTipGapPixels * 2}px))` }}
          >
            <PapelizSyncYearlySavingTables syncPlanYearlySavings={syncPlanYearlySavings} yearlyMonthsSaved={yearlyMonthsSaved} />
          </div>,
          yearlySavingTipPlace,
        )}
    </span>
  )
}

interface PapelizSyncPlanChangeDialogProps {
  papelizSyncEngine: PapelizSyncEngine
  planChangeReading: PapelizSyncPlanChangeReading
  currentSyncPlanName: PapelizSyncPaidPlanName
  // The period paid now (null when Sync doesn't know it, counted as monthly, as the cards count it) and the next billing
  // day, for the lines.
  currentSyncBillingPeriod: PapelizSyncBillingPeriod | null
  syncSubscriptionRenewsAt: number | null
  // Every plan on both periods, for the price of the period chosen.
  syncPlanOffers: readonly PapelizSyncPlanOfferReading[]
  onPlanChangeDialogClose: () => void
}

export function PapelizSyncPlanChangeDialog({
  papelizSyncEngine,
  planChangeReading,
  currentSyncPlanName,
  currentSyncBillingPeriod,
  syncSubscriptionRenewsAt,
  syncPlanOffers,
  onPlanChangeDialogClose,
}: PapelizSyncPlanChangeDialogProps) {
  const [isPlanChangeConfirming, setIsPlanChangeConfirming] = useState(false)
  const [planChangeFailureWords, setPlanChangeFailureWords] = useState<string | null>(null)
  const [currentTime] = useState(() => Date.now())
  const nextSyncPlanName = planChangeReading.nextSyncPlanName
  // Every upgrade holds the switch: to another plan, both periods are upgrades; on the same plan, one period is the
  // one paid now.
  const isUpgradeSwitchShown = planChangeReading.syncPlanChangeKind === 'upgrade'
  const isCurrentPlanPeriod = (syncBillingPeriod: PapelizSyncBillingPeriod) => nextSyncPlanName === currentSyncPlanName && syncBillingPeriod === (currentSyncBillingPeriod ?? 'monthly')
  // The service's answer for each period asked so far, and the period being asked about.
  const [chosenSyncBillingPeriod, setChosenSyncBillingPeriod] = useState<PapelizSyncBillingPeriod>(planChangeReading.nextSyncBillingPeriod)
  const [planChangeReadingsByPeriod, setPlanChangeReadingsByPeriod] = useState<Partial<Record<PapelizSyncBillingPeriod, PapelizSyncPlanChangeReading>>>({
    [planChangeReading.nextSyncBillingPeriod]: planChangeReading,
  })
  const [askingSyncBillingPeriod, setAskingSyncBillingPeriod] = useState<PapelizSyncBillingPeriod | null>(null)
  const isCurrentPlanChosen = isUpgradeSwitchShown && isCurrentPlanPeriod(chosenSyncBillingPeriod)
  const chosenPlanChangeReading = isCurrentPlanChosen ? null : (planChangeReadingsByPeriod[chosenSyncBillingPeriod] ?? null)
  const describedPlanChangeConfirm = describePapelizSyncPlanChangeConfirm(
    // While the chosen period is being asked about, its words come from the first answer, on the chosen period.
    { ...(chosenPlanChangeReading ?? planChangeReading), nextSyncBillingPeriod: isUpgradeSwitchShown ? chosenSyncBillingPeriod : planChangeReading.nextSyncBillingPeriod },
    currentSyncPlanName,
    currentTime,
    { syncSubscriptionRenewsAt, currentSyncBillingPeriod },
  )
  // On the period paid now, the title stays the dialog's own (the first answer's); nothing is offered to change.
  const planChangeConfirmTitle = isCurrentPlanChosen
    ? describePapelizSyncPlanChangeConfirm(planChangeReading, currentSyncPlanName, currentTime).planChangeConfirmTitle
    : describedPlanChangeConfirm.planChangeConfirmTitle
  const planChangeConfirmLines = isCurrentPlanChosen ? [papelizSyncPlanChangeCurrentPlanWords.currentPlanLine] : describedPlanChangeConfirm.planChangeConfirmLines
  const planChangeConfirmButtonLabel = isCurrentPlanChosen ? papelizSyncPlanChangeCurrentPlanWords.currentPlanButtonLabel : describedPlanChangeConfirm.planChangeConfirmButtonLabel
  const chosenSyncPlanOffer =
    planChangeReading.syncPlanChangeKind === 'upgrade'
      ? (syncPlanOffers.find((syncPlanOffer) => syncPlanOffer.syncPlanName === nextSyncPlanName && syncPlanOffer.syncBillingPeriod === chosenSyncBillingPeriod) ?? null)
      : null
  const upgradePrice =
    chosenSyncPlanOffer === null ? null : describePapelizSyncUpgradePrice(chosenSyncPlanOffer.syncDisplayPricePerMonth, chosenSyncPlanOffer.syncPriceCurrencyCode, chosenSyncBillingPeriod)
  // The Yearly badge, for an upgrade whose plan saves something billed yearly.
  const syncPlanYearlySavings = planChangeReading.syncPlanChangeKind === 'upgrade' ? readPapelizSyncPlanYearlySavings(syncPlanOffers) : []
  const nextSyncPlanYearlySaving = syncPlanYearlySavings.find((syncPlanYearlySaving) => syncPlanYearlySaving.syncPlanName === nextSyncPlanName && syncPlanYearlySaving.yearlySaving > 0) ?? null
  const drawYearlySavingBadge = (yearlySavingBadgeClassName: string) =>
    nextSyncPlanYearlySaving === null ? null : (
      <PapelizSyncYearlySavingBadge
        yearlySavingBadgeWords={describePapelizSyncYearlySavingBadge(nextSyncPlanYearlySaving.yearlyMonthsSaved)}
        syncPlanYearlySavings={syncPlanYearlySavings}
        yearlyMonthsSaved={nextSyncPlanYearlySaving.yearlyMonthsSaved}
        className={yearlySavingBadgeClassName}
      />
    )
  // The badge is in the switch's Yearly side, or beside the price's line on a phone, where that side is too narrow.
  const priceLineYearlySavingBadge = isUpgradeSwitchShown ? drawYearlySavingBadge('ml-2 align-[1px] sm:hidden') : null

  const chooseUpgradeBillingPeriod = async (nextSyncBillingPeriod: PapelizSyncBillingPeriod) => {
    setChosenSyncBillingPeriod(nextSyncBillingPeriod)
    setPlanChangeFailureWords(null)
    // The period paid now has nothing to ask about.
    if (isCurrentPlanPeriod(nextSyncBillingPeriod) || planChangeReadingsByPeriod[nextSyncBillingPeriod] !== undefined) return
    setAskingSyncBillingPeriod(nextSyncBillingPeriod)
    const planChangeOutcome = await papelizSyncEngine.changeSyncPlan(nextSyncPlanName, nextSyncBillingPeriod, false)
    setAskingSyncBillingPeriod((askedSyncBillingPeriod) => (askedSyncBillingPeriod === nextSyncBillingPeriod ? null : askedSyncBillingPeriod))
    if (planChangeOutcome.syncActionOutcome === 'done') {
      const askedPlanChangeReading = planChangeOutcome.syncActionDoneValue
      setPlanChangeReadingsByPeriod((knownPlanChangeReadings) => ({ ...knownPlanChangeReadings, [nextSyncBillingPeriod]: askedPlanChangeReading }))
      return
    }
    setPlanChangeFailureWords(describePapelizSyncActionFailureNow(planChangeOutcome))
  }

  const confirmPlanChange = async () => {
    if (chosenPlanChangeReading === null) return
    setIsPlanChangeConfirming(true)
    setPlanChangeFailureWords(null)
    const planChangeOutcome = await papelizSyncEngine.changeSyncPlan(chosenPlanChangeReading.nextSyncPlanName, chosenPlanChangeReading.nextSyncBillingPeriod, true)
    if (planChangeOutcome.syncActionOutcome === 'done') {
      onPlanChangeDialogClose()
      return
    }
    setPlanChangeFailureWords(describePapelizSyncActionFailureNow(planChangeOutcome))
    setIsPlanChangeConfirming(false)
  }

  const isChosenPeriodAsked = askingSyncBillingPeriod === chosenSyncBillingPeriod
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
          <PapelizPillButton pillButtonVariant="primary" disabled={isPlanChangeConfirming || chosenPlanChangeReading === null} onClick={() => void confirmPlanChange()}>
            {(isPlanChangeConfirming || isChosenPeriodAsked) && <PapelizLoadingRing loadingRingTone="on-blue" />}
            {isPlanChangeConfirming ? <PapelizLoadingWords loadingWords="Changing your plan…" /> : planChangeConfirmButtonLabel}
          </PapelizPillButton>
        </>
      }
    >
      {isUpgradeSwitchShown && (
        <PapelizSlidingChoiceGroup<PapelizSyncBillingPeriod>
          slidingChoiceGroupLabel="Billing period"
          slidingChoiceGroupRole="radiogroup"
          slidingChoiceGroupTone="solid-blue"
          slidingChoiceGroupClassName="mt-3"
          chosenSlidingChoiceValue={chosenSyncBillingPeriod}
          onSlidingChoiceSelect={(nextSyncBillingPeriod) => {
            if (!isPlanChangeConfirming) void chooseUpgradeBillingPeriod(nextSyncBillingPeriod)
          }}
          slidingChoices={papelizSyncBillingPeriodChoiceOrder.map((syncBillingPeriod) => ({
            slidingChoiceValue: syncBillingPeriod,
            slidingChoiceContent:
              syncBillingPeriod === 'yearly' && nextSyncPlanYearlySaving !== null ? (
                <span className="inline-flex items-center gap-1.5">
                  {papelizSyncBillingPeriodDisplayNames[syncBillingPeriod]}
                  {drawYearlySavingBadge('max-sm:hidden')}
                </span>
              ) : (
                papelizSyncBillingPeriodDisplayNames[syncBillingPeriod]
              ),
          }))}
        />
      )}
      {upgradePrice !== null && (
        <div className="mt-3">
          <div aria-live="polite">
            <p className="leading-[1.1]">
              <span className="text-[30px] font-semibold tracking-[-0.03em] tabular-nums">{upgradePrice.upgradePriceForMonth}</span>
              {upgradePrice.upgradePriceCurrencyCode !== null && <span className="ml-1 text-[14px] text-papeliz-ink-muted">{upgradePrice.upgradePriceCurrencyCode}</span>}
            </p>
            <p className="mt-1 text-[13px] leading-[1.45] text-papeliz-ink-muted">
              {upgradePrice.upgradePriceBillingLine}
              {priceLineYearlySavingBadge}
            </p>
          </div>
          {/* The badge's table, for this plan, read out in words. */}
          {nextSyncPlanYearlySaving !== null && <p className="sr-only">{describePapelizSyncPlanYearlySaving(nextSyncPlanYearlySaving)}</p>}
        </div>
      )}
      <div className="mt-3 flex flex-col gap-2 text-[13px] leading-[1.5] text-papeliz-ink-muted">
        {planChangeConfirmLines.map((planChangeConfirmLine) => (
          <p key={planChangeConfirmLine}>{planChangeConfirmLine}</p>
        ))}
      </div>
      {planChangeFailureWords !== null && <PapelizSyncFailureLine className="mt-3">{planChangeFailureWords}</PapelizSyncFailureLine>}
    </PapelizSyncDialogFrame>
  )
}
