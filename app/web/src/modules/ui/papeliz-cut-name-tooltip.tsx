import { useEffect, useLayoutEffect, useRef, useState, type FocusEvent, type PointerEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { joinPapelizClassNames } from './papeliz-class-names'
import { papelizTooltipLayerClassName, usePapelizTooltipOnTopLayer } from './papeliz-hover-tooltip'

// A name a label cuts with "…" (CSS `truncate`) carries this attribute; the tooltip shows when one of them is cut.
export const papelizCutNameAttributeName = 'data-papeliz-cut-name'

// How long the mouse rests on a cut name before its tooltip shows, so moving across a list doesn't flash one per row.
const papelizCutNameTooltipHoverDelayMilliseconds = 400
const papelizCutNameTooltipViewportMargin = 8
// The tooltip's gap from its row, and how far left of the name it starts, so its words line up with the name's.
const papelizCutNameTooltipRowGap = 4
const papelizCutNameTooltipTextInset = 10

// Where the row with the cut name is: the tooltip starts where the name starts, under the row.
export interface PapelizCutNameTooltipAnchor {
  cutNameLeft: number
  rowTop: number
  rowBottom: number
}

// The tooltip under its row, or above it when there's no room below, kept inside the window.
export function placePapelizCutNameTooltip(
  cutNameTooltipAnchor: PapelizCutNameTooltipAnchor,
  tooltipSize: { tooltipWidth: number; tooltipHeight: number },
  windowSize: { windowWidth: number; windowHeight: number },
): { tooltipLeft: number; tooltipTop: number } {
  const tooltipLeft = Math.max(
    papelizCutNameTooltipViewportMargin,
    Math.min(cutNameTooltipAnchor.cutNameLeft - papelizCutNameTooltipTextInset, windowSize.windowWidth - tooltipSize.tooltipWidth - papelizCutNameTooltipViewportMargin),
  )
  const tooltipTopUnder = cutNameTooltipAnchor.rowBottom + papelizCutNameTooltipRowGap
  const doesTooltipFitUnder = tooltipTopUnder + tooltipSize.tooltipHeight <= windowSize.windowHeight - papelizCutNameTooltipViewportMargin
  const tooltipTop = doesTooltipFitUnder
    ? tooltipTopUnder
    : Math.max(papelizCutNameTooltipViewportMargin, cutNameTooltipAnchor.rowTop - papelizCutNameTooltipRowGap - tooltipSize.tooltipHeight)
  return { tooltipLeft, tooltipTop }
}

// The names inside a row that are cut short right now. A name that fits isn't, and needs no tooltip.
function listPapelizCutNameElementsShownCut(cutNameRowElement: HTMLElement): HTMLElement[] {
  const cutNameElements = cutNameRowElement.hasAttribute(papelizCutNameAttributeName)
    ? [cutNameRowElement]
    : [...cutNameRowElement.querySelectorAll<HTMLElement>(`[${papelizCutNameAttributeName}]`)]
  return cutNameElements.filter((cutNameElement) => cutNameElement.scrollWidth > cutNameElement.clientWidth + 0.5)
}

function PapelizCutNameTooltipBubble({ cutNameTooltipAnchor, cutNameTooltipText }: { cutNameTooltipAnchor: PapelizCutNameTooltipAnchor; cutNameTooltipText: string }) {
  const tooltipRef = useRef<HTMLDivElement>(null)
  // On the app's tooltip layer before it's measured, so the measuring sees it as it's drawn.
  usePapelizTooltipOnTopLayer(tooltipRef)
  const [tooltipPlace, setTooltipPlace] = useState<{ tooltipLeft: number; tooltipTop: number } | null>(null)
  useLayoutEffect(() => {
    const tooltipElement = tooltipRef.current
    if (tooltipElement === null) return
    const tooltipRect = tooltipElement.getBoundingClientRect()
    setTooltipPlace(
      placePapelizCutNameTooltip(
        cutNameTooltipAnchor,
        { tooltipWidth: tooltipRect.width, tooltipHeight: tooltipRect.height },
        { windowWidth: window.innerWidth, windowHeight: window.innerHeight },
      ),
    )
  }, [cutNameTooltipAnchor])
  return (
    <div
      ref={tooltipRef}
      role="tooltip"
      className={joinPapelizClassNames(
        papelizTooltipLayerClassName,
        'pointer-events-none w-max max-w-[min(300px,calc(100vw-16px))] rounded-lg bg-papeliz-ink px-2.5 py-1.5 text-[11.5px] leading-snug font-normal wrap-anywhere text-papeliz-surface shadow-papeliz-pop',
      )}
      style={{ left: tooltipPlace?.tooltipLeft ?? 0, top: tooltipPlace?.tooltipTop ?? 0, visibility: tooltipPlace === null ? 'hidden' : 'visible' }}
    >
      {cutNameTooltipText}
    </div>
  )
}

export interface PapelizCutNameTooltipTriggerHandlers {
  onPointerEnter: (pointerEvent: PointerEvent<HTMLElement>) => void
  onPointerLeave: () => void
  onPointerDown: () => void
  onFocus: (focusEvent: FocusEvent<HTMLElement>) => void
  onBlur: () => void
}

// The full name of a row whose name is cut with "…", in the app's own tooltip: after the mouse rests on the row, and
// at once when the row takes keyboard focus. The row spreads the handlers on itself and marks its name, or each of its
// names, with `papelizCutNameAttributeName`; it renders `cutNameTooltip` anywhere, as it goes to the page's end.
export function usePapelizCutNameTooltip(cutNameTooltipText: string): {
  cutNameTooltipTriggerHandlers: PapelizCutNameTooltipTriggerHandlers
  cutNameTooltip: ReactNode
  isCutNameTooltipShown: boolean
} {
  const [cutNameTooltipAnchor, setCutNameTooltipAnchor] = useState<PapelizCutNameTooltipAnchor | null>(null)
  const hoverTimerRef = useRef<number | undefined>(undefined)

  const hideCutNameTooltip = () => {
    window.clearTimeout(hoverTimerRef.current)
    setCutNameTooltipAnchor(null)
  }
  const showCutNameTooltipIfCut = (cutNameRowElement: HTMLElement) => {
    if (!cutNameRowElement.isConnected) return
    const cutNameElementsShownCut = listPapelizCutNameElementsShownCut(cutNameRowElement)
    if (cutNameElementsShownCut.length === 0) return
    const firstNameElement = cutNameRowElement.hasAttribute(papelizCutNameAttributeName)
      ? cutNameRowElement
      : (cutNameRowElement.querySelector<HTMLElement>(`[${papelizCutNameAttributeName}]`) ?? cutNameRowElement)
    const cutNameRowRect = cutNameRowElement.getBoundingClientRect()
    setCutNameTooltipAnchor({ cutNameLeft: firstNameElement.getBoundingClientRect().left, rowTop: cutNameRowRect.top, rowBottom: cutNameRowRect.bottom })
  }

  useEffect(() => () => window.clearTimeout(hoverTimerRef.current), [])
  // A list or page that scrolls carries the row away from the tooltip, so it goes.
  useEffect(() => {
    if (cutNameTooltipAnchor === null) return
    const hideOnScroll = () => setCutNameTooltipAnchor(null)
    window.addEventListener('scroll', hideOnScroll, true)
    window.addEventListener('resize', hideOnScroll)
    return () => {
      window.removeEventListener('scroll', hideOnScroll, true)
      window.removeEventListener('resize', hideOnScroll)
    }
  }, [cutNameTooltipAnchor])

  return {
    cutNameTooltipTriggerHandlers: {
      onPointerEnter: (pointerEvent) => {
        if (pointerEvent.pointerType !== 'mouse') return
        const cutNameRowElement = pointerEvent.currentTarget
        window.clearTimeout(hoverTimerRef.current)
        hoverTimerRef.current = window.setTimeout(() => showCutNameTooltipIfCut(cutNameRowElement), papelizCutNameTooltipHoverDelayMilliseconds)
      },
      onPointerLeave: hideCutNameTooltip,
      onPointerDown: hideCutNameTooltip,
      onFocus: (focusEvent) => {
        if (focusEvent.currentTarget.matches(':focus-visible')) showCutNameTooltipIfCut(focusEvent.currentTarget)
      },
      onBlur: hideCutNameTooltip,
    },
    cutNameTooltip:
      cutNameTooltipAnchor === null
        ? null
        : createPortal(<PapelizCutNameTooltipBubble cutNameTooltipAnchor={cutNameTooltipAnchor} cutNameTooltipText={cutNameTooltipText} />, document.body),
    isCutNameTooltipShown: cutNameTooltipAnchor !== null,
  }
}
