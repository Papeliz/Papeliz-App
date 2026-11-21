import { ArrowRightLeft, Check, Info } from 'lucide-react'
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type FocusEvent as ReactFocusEvent, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react'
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
  describePapelizSyncPlanDetailLines,
  describePapelizSyncPlanYearlySaving,
  describePapelizSyncUpgradeChargeRows,
  describePapelizSyncUpgradePrice,
  describePapelizSyncYearlySavingBadge,
  describePapelizSyncYearlySavingSashLabel,
  describePapelizSyncYearlySavingInMonths,
  describePapelizSyncYearlySavingWhyTitle,
  formatPapelizSyncPriceInMinorUnits,
  papelizSyncBillingPeriodDisplayNames,
  papelizSyncPlanChangeCurrentPlanWords,
  papelizSyncPlanDisplayNames,
  papelizSyncUpgradeBillingInfoWords,
  papelizSyncYearlySavingTableWords,
  readPapelizSyncPlanYearlySavings,
  type PapelizSyncPlanYearlySaving,
} from './papeliz-sync-screen-words'

// The confirm before a plan change on the Plans tab, from the service's own answer to the change asked
// unconfirmed: an upgrade says it is charged now; a downgrade says when the smaller plan starts, that
// nothing is charged, and how far the account is over the smaller plan's limits; keeping the current
// plan says the waiting change is dropped. Nothing is charged or changed until its button is pressed.
// An upgrade shows its price for one month, large, as the website's plan cards do; a year's total shows only in the
// Yearly badge's table. Under the price: the charge, kept in view (two rows on a phone, one on a computer), with an ⓘ
// on the price's line holding what happens and what is charged in full; then the plan's details as a list with green
// checks, the same on both periods, so the dialog keeps one height. Every upgrade holds Monthly | Yearly, the Plans
// tab's own sliding switch: it opens on the period pressed, and choosing the other asks the service about that period
// too. To another plan, both periods are upgrades; on the same plan, the other side is the period paid now, which shows
// its price, says it is the current plan and offers nothing to press. The website's green "Save 3 Months" badge sits in
// the switch's Yearly side on a computer; on a phone, where that side is too narrow, it is a sash across the card's top
// right corner.
// A modal <dialog> sits above the page wherever it is drawn, so it is drawn in place.

const papelizSyncBillingPeriodChoiceOrder: readonly PapelizSyncBillingPeriod[] = ['monthly', 'yearly']

// The dialog's tips (the badge's table, the billing words): hovering waits this long first, so a pointer passing over
// a mark doesn't open one; a tip keeps this far from its mark and the window's edges. The table is as wide as the
// website's; the billing words as the app's other ⓘ tips.
const papelizSyncDialogTipShowDelayMilliseconds = 380
const papelizSyncDialogTipGapPixels = 8
const papelizSyncYearlySavingTipWidthPixels = 320
const papelizSyncBillingInfoTipWidthPixels = 280

// The phone's sash: a band this wide and this tall (12 px words, 5 px above and below), turned 45° and centred where it
// crosses the card's edges this far from the corner, so its words sit in the middle of what shows; the corner it is cut
// to is this big.
const papelizSyncYearlySavingSashCornerPixels = 116
const papelizSyncYearlySavingSashReachPixels = 94
const papelizSyncYearlySavingSashWidthPixels = 186
const papelizSyncYearlySavingSashHeightPixels = 12 * 1.2 + 5 * 2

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

// A tip of the dialog's own, with its mark: shown in the browser's top layer, over the modal dialog (a tip drawn on the
// page would sit under it), and drawn inside the dialog, so it stays out of the switch's buttons. Hovering the mark opens
// it after a moment; keyboard focus on a button mark opens it; a press pins it, and a second press, a press elsewhere or
// Esc (which leaves the dialog open) closes it. It sits under its mark, or above it when there's no room below.
// The mark is a button, read out with its name and description, or, inside another control (the Yearly radio), a
// mark only a pointer reaches, whose words are read out elsewhere.
interface PapelizSyncDialogTipMarkProps {
  isTipMarkButton: boolean
  tipMarkClassName: string
  tipMarkStyle?: CSSProperties
  tipMarkAriaLabel?: string
  tipMarkAriaDescribedBy?: string
  tipMarkContent: ReactNode
  tipClassName: string
  tipWidthPixels: number
  tipContent: ReactNode
}

function PapelizSyncDialogTipMark({
  isTipMarkButton,
  tipMarkClassName,
  tipMarkStyle,
  tipMarkAriaLabel,
  tipMarkAriaDescribedBy,
  tipMarkContent,
  tipClassName,
  tipWidthPixels,
  tipContent,
}: PapelizSyncDialogTipMarkProps) {
  const tipMarkButtonRef = useRef<HTMLButtonElement>(null)
  const tipMarkSpanRef = useRef<HTMLSpanElement>(null)
  const tipRef = useRef<HTMLDivElement>(null)
  const tipShowTimerRef = useRef<number | null>(null)
  const isTipPinnedRef = useRef(false)
  // Where the open tip is drawn: inside the dialog, so it stays in its top layer.
  const [tipPlace, setTipPlace] = useState<HTMLElement | null>(null)
  const isTipOpen = tipPlace !== null

  const cancelTipShow = () => {
    if (tipShowTimerRef.current === null) return
    window.clearTimeout(tipShowTimerRef.current)
    tipShowTimerRef.current = null
  }
  const openTip = () => setTipPlace((tipMarkButtonRef.current ?? tipMarkSpanRef.current)?.closest('dialog') ?? document.body)
  const closeTip = useCallback(() => {
    if (tipShowTimerRef.current !== null) window.clearTimeout(tipShowTimerRef.current)
    tipShowTimerRef.current = null
    isTipPinnedRef.current = false
    setTipPlace(null)
  }, [])

  useLayoutEffect(() => {
    const shownTip = tipRef.current
    if (!isTipOpen || shownTip === null) return
    const placeTip = () => {
      const tipMark = tipMarkButtonRef.current ?? tipMarkSpanRef.current
      if (tipMark === null) return
      const tipMarkRect = tipMark.getBoundingClientRect()
      const tipLeft = Math.max(papelizSyncDialogTipGapPixels, Math.min(tipMarkRect.left + tipMarkRect.width / 2 - shownTip.offsetWidth / 2, window.innerWidth - shownTip.offsetWidth - papelizSyncDialogTipGapPixels))
      const isTipAbove = window.innerHeight - tipMarkRect.bottom - papelizSyncDialogTipGapPixels < shownTip.offsetHeight && tipMarkRect.top > shownTip.offsetHeight
      shownTip.style.left = `${tipLeft}px`
      shownTip.style.top = `${
        isTipAbove
          ? tipMarkRect.top - papelizSyncDialogTipGapPixels - shownTip.offsetHeight
          : Math.min(tipMarkRect.bottom + papelizSyncDialogTipGapPixels, Math.max(papelizSyncDialogTipGapPixels, window.innerHeight - shownTip.offsetHeight - papelizSyncDialogTipGapPixels))
      }px`
      shownTip.style.visibility = 'visible'
    }
    const closeOnPressElsewhere = (pointerEvent: PointerEvent) => {
      if (!(tipMarkButtonRef.current ?? tipMarkSpanRef.current)?.contains(pointerEvent.target as Node)) closeTip()
    }
    // Esc closes the tip first, and the dialog only on the next Esc.
    const closeOnEscape = (keyboardEvent: KeyboardEvent) => {
      if (keyboardEvent.key !== 'Escape') return
      keyboardEvent.preventDefault()
      keyboardEvent.stopPropagation()
      closeTip()
    }
    shownTip.showPopover()
    placeTip()
    document.addEventListener('pointerdown', closeOnPressElsewhere, true)
    document.addEventListener('keydown', closeOnEscape, true)
    window.addEventListener('scroll', placeTip, true)
    window.addEventListener('resize', placeTip)
    return () => {
      document.removeEventListener('pointerdown', closeOnPressElsewhere, true)
      document.removeEventListener('keydown', closeOnEscape, true)
      window.removeEventListener('scroll', placeTip, true)
      window.removeEventListener('resize', placeTip)
      if (shownTip.matches(':popover-open')) shownTip.hidePopover()
    }
  }, [isTipOpen, closeTip])

  useEffect(() => cancelTipShow, [])

  const showTipAfterHover = () => {
    cancelTipShow()
    tipShowTimerRef.current = window.setTimeout(() => {
      tipShowTimerRef.current = null
      openTip()
    }, papelizSyncDialogTipShowDelayMilliseconds)
  }
  const closeUnpinnedTip = () => {
    if (!isTipPinnedRef.current) closeTip()
  }
  // A pinning press belongs to the mark alone: inside the switch's Yearly side, it doesn't choose Yearly.
  const toggleTipPin = (clickEvent: ReactMouseEvent) => {
    clickEvent.stopPropagation()
    clickEvent.preventDefault()
    if (isTipPinnedRef.current) {
      closeTip()
      return
    }
    cancelTipShow()
    isTipPinnedRef.current = true
    openTip()
  }

  return (
    <>
      {isTipMarkButton ? (
        <button
          type="button"
          ref={tipMarkButtonRef}
          aria-label={tipMarkAriaLabel}
          aria-describedby={tipMarkAriaDescribedBy}
          aria-expanded={isTipOpen}
          className={tipMarkClassName}
          style={tipMarkStyle}
          onMouseEnter={showTipAfterHover}
          onMouseLeave={closeUnpinnedTip}
          onClick={toggleTipPin}
          // A keyboard's focus opens the tip; a pointer's press decides for itself.
          onFocus={(focusEvent: ReactFocusEvent<HTMLButtonElement>) => {
            if (focusEvent.currentTarget.matches(':focus-visible')) openTip()
          }}
          onBlur={closeTip}
        >
          {tipMarkContent}
        </button>
      ) : (
        <span ref={tipMarkSpanRef} aria-hidden="true" className={tipMarkClassName} style={tipMarkStyle} onMouseEnter={showTipAfterHover} onMouseLeave={closeUnpinnedTip} onClick={toggleTipPin}>
          {tipMarkContent}
        </span>
      )}
      {tipPlace !== null &&
        createPortal(
          // Hidden until placed, so it never shows at the corner first; read out through its mark instead.
          <div
            ref={tipRef}
            popover="manual"
            aria-hidden="true"
            className={joinPapelizClassNames('pointer-events-none invisible fixed inset-auto m-0 overflow-visible rounded-xl px-3.5 py-3 text-left shadow-papeliz-pop', tipClassName)}
            style={{ width: `min(${tipWidthPixels}px, calc(100vw - ${papelizSyncDialogTipGapPixels * 2}px))` }}
          >
            {tipContent}
          </div>,
          tipPlace,
        )}
    </>
  )
}

const papelizSyncYearlySavingTipClassName = 'border border-white/15 bg-papeliz-topbar text-xs leading-snug font-normal text-white'

interface PapelizSyncYearlySavingProps {
  syncPlanYearlySavings: readonly PapelizSyncPlanYearlySaving[]
  yearlyMonthsSaved: number
}

// The green "Save 3 Months" badge and its ⓘ, as the website's Yearly badge, in the switch's Yearly side on a computer.
// Its mark isn't a button of its own, since it sits inside the Yearly radio; the plan's saving is read out with the
// price instead.
function PapelizSyncYearlySavingBadge({ syncPlanYearlySavings, yearlyMonthsSaved, className }: PapelizSyncYearlySavingProps & { className?: string }) {
  return (
    <span
      className={joinPapelizClassNames(
        'inline-flex items-center gap-[3px] rounded-full bg-papeliz-diff-added px-1.5 py-0.5 text-[10.5px] leading-4 font-semibold whitespace-nowrap text-papeliz-diff-added-ink',
        className,
      )}
    >
      {describePapelizSyncYearlySavingBadge(yearlyMonthsSaved)}
      <PapelizSyncDialogTipMark
        isTipMarkButton={false}
        tipMarkClassName="-mr-0.5 inline-grid size-3.5 cursor-help place-items-center rounded-full hover:bg-papeliz-diff-added-ink/15"
        tipMarkContent={<Info className="size-3" strokeWidth={2.25} />}
        tipClassName={papelizSyncYearlySavingTipClassName}
        tipWidthPixels={papelizSyncYearlySavingTipWidthPixels}
        tipContent={<PapelizSyncYearlySavingTables syncPlanYearlySavings={syncPlanYearlySavings} yearlyMonthsSaved={yearlyMonthsSaved} />}
      />
    </span>
  )
}

// On a phone, the same badge as a sash across the card's top right corner: a solid green band turned 45°, its words
// centred where it shows, cut to the card's rounded corner. It sits outside the switch, so the whole sash is a button
// that opens the savings table. The green is darkened, so its white words read in both themes.
function PapelizSyncYearlySavingSash({ syncPlanYearlySavings, yearlyMonthsSaved, yearlySavingDescriptionId }: PapelizSyncYearlySavingProps & { yearlySavingDescriptionId: string }) {
  // Its centre where it crosses the edges a reach from the corner: (corner − reach / 2) across, reach / 2 down.
  const sashPlace: CSSProperties = {
    top: papelizSyncYearlySavingSashReachPixels / 2 - papelizSyncYearlySavingSashHeightPixels / 2,
    right: papelizSyncYearlySavingSashReachPixels / 2 - papelizSyncYearlySavingSashWidthPixels / 2,
    width: papelizSyncYearlySavingSashWidthPixels,
  }
  return (
    <span
      className="pointer-events-none absolute -top-px -right-px z-[3] overflow-hidden rounded-tr-xl sm:hidden"
      style={{ width: papelizSyncYearlySavingSashCornerPixels, height: papelizSyncYearlySavingSashCornerPixels }}
    >
      <PapelizSyncDialogTipMark
        isTipMarkButton
        tipMarkClassName="pointer-events-auto absolute flex rotate-45 items-center justify-center gap-[3px] bg-[color-mix(in_srgb,var(--color-papeliz-ok)_72%,black)] py-[5px] text-[12px] leading-[1.2] font-bold tracking-[.01em] text-white shadow-[0_1px_4px_rgb(16_24_40/0.3)] [text-shadow:0_1px_1px_rgb(0_0_0/0.15)] focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-white"
        tipMarkStyle={sashPlace}
        tipMarkAriaLabel={describePapelizSyncYearlySavingSashLabel(yearlyMonthsSaved)}
        tipMarkAriaDescribedBy={yearlySavingDescriptionId}
        tipMarkContent={
          <>
            {describePapelizSyncYearlySavingBadge(yearlyMonthsSaved)}
            <Info className="size-[11px]" strokeWidth={2.25} aria-hidden="true" />
          </>
        }
        tipClassName={papelizSyncYearlySavingTipClassName}
        tipWidthPixels={papelizSyncYearlySavingTipWidthPixels}
        tipContent={<PapelizSyncYearlySavingTables syncPlanYearlySavings={syncPlanYearlySavings} yearlyMonthsSaved={yearlyMonthsSaved} />}
      />
    </span>
  )
}

// The ⓘ on an upgrade's billing line: a button that shows what happens and what is charged in full, and reads it out.
function PapelizSyncBillingInfoButton({ billingInfoLines }: { billingInfoLines: readonly string[] }) {
  const billingInfoTextId = useId()
  return (
    <>
      <PapelizSyncDialogTipMark
        isTipMarkButton
        tipMarkClassName="inline-grid size-[18px] flex-none place-items-center rounded-full text-papeliz-ink-subtle transition-colors hover:bg-papeliz-blue-soft hover:text-papeliz-blue aria-expanded:bg-papeliz-blue-soft aria-expanded:text-papeliz-blue"
        tipMarkAriaLabel={papelizSyncUpgradeBillingInfoWords.billingInfoButtonLabel}
        tipMarkAriaDescribedBy={billingInfoTextId}
        tipMarkContent={<Info className="size-[13px]" aria-hidden="true" />}
        tipClassName="bg-papeliz-ink text-papeliz-surface"
        tipWidthPixels={papelizSyncBillingInfoTipWidthPixels}
        tipContent={
          <div className="flex flex-col gap-1.5 text-[12px] leading-[1.45] font-normal text-papeliz-surface/90">
            {billingInfoLines.map((billingInfoLine) => (
              <p key={billingInfoLine}>{billingInfoLine}</p>
            ))}
          </div>
        }
      />
      <span id={billingInfoTextId} className="sr-only">
        {billingInfoLines.join(' ')}
      </span>
    </>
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
  const yearlySavingDescriptionId = useId()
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
  // While the chosen period is being asked about, its words come from the first answer, on the chosen period.
  const shownPlanChangeReading = { ...(chosenPlanChangeReading ?? planChangeReading), nextSyncBillingPeriod: isUpgradeSwitchShown ? chosenSyncBillingPeriod : planChangeReading.nextSyncBillingPeriod }
  const planChangeConfirmAccount = { syncSubscriptionRenewsAt, currentSyncBillingPeriod }
  const describedPlanChangeConfirm = describePapelizSyncPlanChangeConfirm(shownPlanChangeReading, currentSyncPlanName, currentTime, planChangeConfirmAccount)
  // On the period paid now, the title stays the dialog's own (the first answer's); nothing is offered to change.
  const planChangeConfirmTitle = isCurrentPlanChosen
    ? describePapelizSyncPlanChangeConfirm(planChangeReading, currentSyncPlanName, currentTime).planChangeConfirmTitle
    : describedPlanChangeConfirm.planChangeConfirmTitle
  const planChangeConfirmButtonLabel = isCurrentPlanChosen ? papelizSyncPlanChangeCurrentPlanWords.currentPlanButtonLabel : describedPlanChangeConfirm.planChangeConfirmButtonLabel
  const chosenSyncPlanOffer = isUpgradeSwitchShown
    ? (syncPlanOffers.find((syncPlanOffer) => syncPlanOffer.syncPlanName === nextSyncPlanName && syncPlanOffer.syncBillingPeriod === chosenSyncBillingPeriod) ?? null)
    : null
  const upgradePrice =
    chosenSyncPlanOffer === null ? null : describePapelizSyncUpgradePrice(chosenSyncPlanOffer.syncDisplayPricePerMonth, chosenSyncPlanOffer.syncPriceCurrencyCode, chosenSyncBillingPeriod)
  // The charge in view, and in full behind the ⓘ.
  const upgradeChargeRows = describePapelizSyncUpgradeChargeRows(shownPlanChangeReading, currentTime, planChangeConfirmAccount, isCurrentPlanChosen)
  const billingInfoLines = isCurrentPlanChosen ? papelizSyncUpgradeBillingInfoWords.currentPlanBillingInfoLines : describedPlanChangeConfirm.planChangeConfirmLines
  // The Yearly badge, for an upgrade whose plan saves something billed yearly.
  const syncPlanYearlySavings = isUpgradeSwitchShown ? readPapelizSyncPlanYearlySavings(syncPlanOffers) : []
  const nextSyncPlanYearlySaving = syncPlanYearlySavings.find((syncPlanYearlySaving) => syncPlanYearlySaving.syncPlanName === nextSyncPlanName && syncPlanYearlySaving.yearlySaving > 0) ?? null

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
      syncDialogBlueBoxCornerContent={
        nextSyncPlanYearlySaving === null ? undefined : (
          <PapelizSyncYearlySavingSash
            syncPlanYearlySavings={syncPlanYearlySavings}
            yearlyMonthsSaved={nextSyncPlanYearlySaving.yearlyMonthsSaved}
            yearlySavingDescriptionId={yearlySavingDescriptionId}
          />
        )
      }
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
          // On a phone the sash crosses the card's corner, so the switch sits lower, clear of it.
          slidingChoiceGroupClassName={joinPapelizClassNames('mt-3', nextSyncPlanYearlySaving !== null && 'max-sm:mt-[38px]')}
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
                  <PapelizSyncYearlySavingBadge syncPlanYearlySavings={syncPlanYearlySavings} yearlyMonthsSaved={nextSyncPlanYearlySaving.yearlyMonthsSaved} className="max-sm:hidden" />
                </span>
              ) : (
                papelizSyncBillingPeriodDisplayNames[syncBillingPeriod]
              ),
          }))}
        />
      )}
      {isUpgradeSwitchShown && upgradePrice !== null && chosenSyncPlanOffer !== null ? (
        <div className="mt-3">
          <div aria-live="polite">
            <p className="leading-[1.1]">
              <span className="text-[30px] font-semibold tracking-[-0.03em] tabular-nums">{upgradePrice.upgradePriceForMonth}</span>
              {upgradePrice.upgradePriceCurrencyCode !== null && <span className="ml-1 text-[14px] text-papeliz-ink-muted">{upgradePrice.upgradePriceCurrencyCode}</span>}
            </p>
            <p className="mt-1 flex items-center gap-1 text-[13px] leading-[1.45] text-papeliz-ink-muted">
              {upgradePrice.upgradePriceBillingLine}
              <PapelizSyncBillingInfoButton billingInfoLines={billingInfoLines} />
            </p>
            {/* Two rows on a phone, so the line never wraps oddly; one on a computer. */}
            <p className="mt-1 text-[13px] leading-[1.45]">
              <span className="max-sm:block">{upgradeChargeRows[0]}</span> <span className="max-sm:block">{upgradeChargeRows[1]}</span>
            </p>
          </div>
          {/* The badge's table, for this plan, read out in words. */}
          {nextSyncPlanYearlySaving !== null && (
            <p id={yearlySavingDescriptionId} className="sr-only">
              {describePapelizSyncPlanYearlySaving(nextSyncPlanYearlySaving)}
            </p>
          )}
          <ul className="mt-3 flex flex-col gap-1.5" aria-label={`${papelizSyncPlanDisplayNames[nextSyncPlanName]} includes`}>
            {describePapelizSyncPlanDetailLines(chosenSyncPlanOffer.syncVisiblePlanLimits).map((planDetailLine) => (
              <li key={planDetailLine} className="flex items-center gap-[7px] text-[13px] leading-[1.35]">
                <Check className="size-[15px] flex-none text-papeliz-ok" strokeWidth={2.25} aria-hidden="true" />
                {planDetailLine}
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <div className="mt-3 flex flex-col gap-2 text-[13px] leading-[1.5] text-papeliz-ink-muted">
          {describedPlanChangeConfirm.planChangeConfirmLines.map((planChangeConfirmLine) => (
            <p key={planChangeConfirmLine}>{planChangeConfirmLine}</p>
          ))}
        </div>
      )}
      {planChangeFailureWords !== null && <PapelizSyncFailureLine className="mt-3">{planChangeFailureWords}</PapelizSyncFailureLine>}
    </PapelizSyncDialogFrame>
  )
}
