import { Info } from 'lucide-react'
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type FocusEvent as ReactFocusEvent, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { joinPapelizClassNames } from '../ui/papeliz-class-names'
import { describePapelizInfoTipForScreenReaders } from '../ui/papeliz-info-tip'

// A Sync dialog's tips: hovering waits this long first, so a pointer passing over a mark doesn't open one; a tip keeps
// this far from its mark and the window's edges.
const papelizSyncDialogTipShowDelayMilliseconds = 380
const papelizSyncDialogTipGapPixels = 8
// As wide as the app's other ⓘ tips (papeliz-info-tip.tsx).
const papelizSyncDialogInfoTipWidthPixels = 288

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
  // Kept between the dialog's edges as well as the window's, where the tip is wide and its mark sits near an edge.
  isTipKeptInDialog?: boolean
}

export function PapelizSyncDialogTipMark({
  isTipMarkButton,
  tipMarkClassName,
  tipMarkStyle,
  tipMarkAriaLabel,
  tipMarkAriaDescribedBy,
  tipMarkContent,
  tipClassName,
  tipWidthPixels,
  tipContent,
  isTipKeptInDialog = false,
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
      const tipBoundRect = isTipKeptInDialog ? (shownTip.closest('dialog')?.getBoundingClientRect() ?? null) : null
      const lowestTipLeft = Math.max(0, tipBoundRect?.left ?? 0) + papelizSyncDialogTipGapPixels
      const highestTipLeft = Math.min(window.innerWidth, tipBoundRect?.right ?? window.innerWidth) - shownTip.offsetWidth - papelizSyncDialogTipGapPixels
      const tipLeft = Math.max(lowestTipLeft, Math.min(tipMarkRect.left + tipMarkRect.width / 2 - shownTip.offsetWidth / 2, highestTipLeft))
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
  }, [isTipOpen, closeTip, isTipKeptInDialog])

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

interface PapelizSyncDialogInfoButtonProps {
  // The ⓘ's accessible name, such as "What Version History keeps".
  infoButtonLabel: string
  infoTipTitle?: string
  // One short line each, shown as points under the title; a lone line shows as a sentence, with no point.
  infoTipLines: readonly string[]
  infoButtonClassName?: string
}

// The app's ⓘ for a Sync dialog: the same mark, and the same tip (a title and a few points), drawn in the dialog's top
// layer so the modal dialog doesn't hide it, and kept inside the dialog. Screen readers get the tip's words as the
// mark's description.
export function PapelizSyncDialogInfoButton({ infoButtonLabel, infoTipTitle, infoTipLines, infoButtonClassName }: PapelizSyncDialogInfoButtonProps) {
  const infoTipTextId = useId()
  return (
    <>
      <PapelizSyncDialogTipMark
        isTipMarkButton
        tipMarkClassName={joinPapelizClassNames(
          'inline-grid size-[18px] flex-none place-items-center rounded-full align-middle text-papeliz-ink-subtle transition-colors hover:bg-papeliz-blue-soft hover:text-papeliz-blue aria-expanded:bg-papeliz-blue-soft aria-expanded:text-papeliz-blue',
          infoButtonClassName,
        )}
        tipMarkAriaLabel={infoButtonLabel}
        tipMarkAriaDescribedBy={infoTipTextId}
        tipMarkContent={<Info className="size-[13px]" aria-hidden="true" />}
        tipClassName="bg-papeliz-ink font-normal whitespace-normal text-papeliz-surface"
        tipWidthPixels={papelizSyncDialogInfoTipWidthPixels}
        isTipKeptInDialog
        tipContent={
          <>
            {infoTipTitle !== undefined && <p className="mb-2 text-[12.5px] leading-snug font-semibold">{infoTipTitle}</p>}
            {infoTipLines.length === 1 ? (
              <p className="text-[12px] leading-[1.45] text-papeliz-surface/90">{infoTipLines[0]}</p>
            ) : (
              <ul className="flex list-disc flex-col gap-1.5 pl-4 text-[12px] leading-[1.45] marker:text-papeliz-surface/50">
                {infoTipLines.map((infoTipLine) => (
                  <li key={infoTipLine} className="pl-0.5 text-papeliz-surface/90">
                    {infoTipLine}
                  </li>
                ))}
              </ul>
            )}
          </>
        }
      />
      <span id={infoTipTextId} className="sr-only">
        {describePapelizInfoTipForScreenReaders(infoTipTitle, infoTipLines)}
      </span>
    </>
  )
}
