import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { joinPapelizClassNames } from './papeliz-class-names'

// The app's tooltip layer: a tooltip is drawn above everything on the page, a window opened over the page included, and
// never under the content beside it. Where the browser has a top layer for popovers, a shown tooltip goes there as a
// manual popover; elsewhere it sits at the page's end above the app's other layers (menus and panels are z-50). The
// classes undo a popover's own browser look (its border, margin, scrolling and place), so the tooltip keeps its own.
export const papelizTooltipLayerClassName = 'fixed inset-auto z-[60] m-0 overflow-visible border-0'

// Puts a tooltip on the top layer, shown again when it's there already, so it goes above anything that took the top
// layer since it last showed. Nothing happens where the browser has no popovers.
export function putPapelizTooltipOnTopLayer(tooltipElement: HTMLElement): void {
  if (typeof tooltipElement.showPopover !== 'function') return
  if (tooltipElement.getAttribute('popover') !== 'manual') tooltipElement.setAttribute('popover', 'manual')
  if (tooltipElement.matches(':popover-open')) tooltipElement.hidePopover()
  tooltipElement.showPopover()
}

export function takePapelizTooltipOffTopLayer(tooltipElement: HTMLElement): void {
  if (typeof tooltipElement.hidePopover === 'function' && tooltipElement.matches(':popover-open')) tooltipElement.hidePopover()
}

// A tooltip that is on the page only while it shows: on the top layer from the moment it's drawn, before anything
// measures it, until it goes.
export function usePapelizTooltipOnTopLayer(tooltipElementRef: RefObject<HTMLElement | null>): void {
  useLayoutEffect(() => {
    const tooltipElement = tooltipElementRef.current
    if (tooltipElement === null) return
    putPapelizTooltipOnTopLayer(tooltipElement)
    return () => takePapelizTooltipOffTopLayer(tooltipElement)
  }, [tooltipElementRef])
}

const papelizTooltipBubbleWidthPx = 240
const papelizTooltipBubbleEdgeGapPx = 8
const papelizTooltipBubbleAnchorGapPx = 6
// Under the anchor when this much room is left below it, above it otherwise.
const papelizTooltipBubbleRoomNeededBelowPx = 120

type PapelizTooltipBubblePlacement = { tooltipBubbleLeftPx: number } & ({ tooltipBubbleTopPx: number } | { tooltipBubbleBottomPx: number })

function placeTooltipBubbleBeside(tooltipAnchorElement: HTMLElement): PapelizTooltipBubblePlacement {
  const tooltipAnchorRect = tooltipAnchorElement.getBoundingClientRect()
  const tooltipBubbleLeftPx = Math.min(
    Math.max(tooltipAnchorRect.left, papelizTooltipBubbleEdgeGapPx),
    window.innerWidth - papelizTooltipBubbleWidthPx - papelizTooltipBubbleEdgeGapPx,
  )
  return window.innerHeight - tooltipAnchorRect.bottom >= papelizTooltipBubbleRoomNeededBelowPx
    ? { tooltipBubbleLeftPx, tooltipBubbleTopPx: tooltipAnchorRect.bottom + papelizTooltipBubbleAnchorGapPx }
    : { tooltipBubbleLeftPx, tooltipBubbleBottomPx: window.innerHeight - tooltipAnchorRect.top + papelizTooltipBubbleAnchorGapPx }
}

interface PapelizTooltipBubbleProps {
  tooltipAnchorElement: HTMLElement
  tooltipBubbleContent: ReactNode
  // A scroll or a resize would leave the bubble behind, so it asks to close.
  onTooltipBubbleLeftBehind: () => void
}

// The dark tooltip bubble, the Sync Options tooltip's look, drawn over the whole page under its anchor
// (above it when the window has no room below), so a scrolling list never cuts it off. Screen readers
// get its words from the element that takes focus, so the bubble itself is hidden from them.
export function PapelizTooltipBubble({ tooltipAnchorElement, tooltipBubbleContent, onTooltipBubbleLeftBehind }: PapelizTooltipBubbleProps) {
  const tooltipBubbleRef = useRef<HTMLDivElement>(null)
  usePapelizTooltipOnTopLayer(tooltipBubbleRef)
  const [tooltipBubblePlacement] = useState(() => placeTooltipBubbleBeside(tooltipAnchorElement))
  useEffect(() => {
    window.addEventListener('scroll', onTooltipBubbleLeftBehind, { capture: true, passive: true })
    window.addEventListener('resize', onTooltipBubbleLeftBehind)
    return () => {
      window.removeEventListener('scroll', onTooltipBubbleLeftBehind, { capture: true })
      window.removeEventListener('resize', onTooltipBubbleLeftBehind)
    }
  }, [onTooltipBubbleLeftBehind])
  return createPortal(
    <div
      ref={tooltipBubbleRef}
      aria-hidden="true"
      style={{
        left: tooltipBubblePlacement.tooltipBubbleLeftPx,
        top: 'tooltipBubbleTopPx' in tooltipBubblePlacement ? tooltipBubblePlacement.tooltipBubbleTopPx : undefined,
        bottom: 'tooltipBubbleBottomPx' in tooltipBubblePlacement ? tooltipBubblePlacement.tooltipBubbleBottomPx : undefined,
        maxWidth: papelizTooltipBubbleWidthPx,
      }}
      className={joinPapelizClassNames(
        papelizTooltipLayerClassName,
        'papeliz-pop-enter pointer-events-none flex flex-col gap-1.5 rounded-lg bg-papeliz-ink px-2.5 py-1.5 text-left text-[11.5px] leading-snug font-normal whitespace-normal text-papeliz-surface shadow-papeliz-pop',
      )}
    >
      {tooltipBubbleContent}
    </div>,
    document.body,
  )
}

// One tooltip's words: a bold name, then a sentence.
export function PapelizTooltipLine({ tooltipLineTitle, tooltipLineText }: { tooltipLineTitle: string; tooltipLineText: string }) {
  return (
    <span className="block">
      <b className="block font-semibold">{tooltipLineTitle}</b>
      {tooltipLineText}
    </span>
  )
}

interface PapelizHoverTooltipProps {
  tooltipLineTitle: string
  tooltipLineText: string
  className?: string
  children: ReactNode
}

// Something that shows information but takes no focus of its own, such as a badge inside a row's
// button: its tooltip shows while the pointer is over it. The element that takes focus says the same
// words to screen readers, and shows them on keyboard focus.
export function PapelizHoverTooltip({ tooltipLineTitle, tooltipLineText, className, children }: PapelizHoverTooltipProps) {
  const [hoveredTooltipAnchorElement, setHoveredTooltipAnchorElement] = useState<HTMLElement | null>(null)
  return (
    <span
      onMouseEnter={(mouseEnterEvent) => setHoveredTooltipAnchorElement(mouseEnterEvent.currentTarget)}
      onMouseLeave={() => setHoveredTooltipAnchorElement(null)}
      className={joinPapelizClassNames('cursor-help', className)}
    >
      {children}
      {hoveredTooltipAnchorElement !== null && (
        <PapelizTooltipBubble
          tooltipAnchorElement={hoveredTooltipAnchorElement}
          tooltipBubbleContent={<PapelizTooltipLine tooltipLineTitle={tooltipLineTitle} tooltipLineText={tooltipLineText} />}
          onTooltipBubbleLeftBehind={() => setHoveredTooltipAnchorElement(null)}
        />
      )}
    </span>
  )
}

// Where a group's tooltip goes: under the group with their right edges lined up, or under it across its full width.
export type PapelizGroupTooltipPlacement = 'under-right-edge' | 'under-full-width'

// A group's tooltip, left and top on the page, and its width for one across the group's full width.
export function placePapelizGroupTooltip(
  tooltipGroupRect: { left: number; right: number; bottom: number; width: number },
  tooltipGroupPlacement: PapelizGroupTooltipPlacement,
  tooltipGapPx: number,
  tooltipWidthPx: number | undefined,
): { tooltipLeftPx: number; tooltipTopPx: number; tooltipWidthPx: number | undefined } {
  const tooltipTopPx = tooltipGroupRect.bottom + tooltipGapPx
  if (tooltipGroupPlacement === 'under-full-width') return { tooltipLeftPx: tooltipGroupRect.left, tooltipTopPx, tooltipWidthPx: tooltipGroupRect.width }
  return { tooltipLeftPx: tooltipGroupRect.right - (tooltipWidthPx ?? 0), tooltipTopPx, tooltipWidthPx }
}

// How long a group's tooltip fades in and out.
const papelizGroupTooltipFadeMilliseconds = 150

type PapelizGroupTooltipPhase = 'hidden' | 'placed' | 'shown' | 'fading'

interface PapelizGroupTooltipProps {
  // The group the tooltip belongs to: it shows while the pointer is over the group or focus is inside it.
  tooltipGroupRef: RefObject<HTMLElement | null>
  tooltipGroupPlacement: PapelizGroupTooltipPlacement
  tooltipGapPx: number
  // Its width under the group's right edge; across the group's full width it takes the group's.
  tooltipWidthPx?: number
  // For a control's aria-describedby: the words stay on the page while the tooltip is hidden.
  tooltipId?: string
  // The tooltip's look, without its place.
  className: string
  children: ReactNode
}

// A tooltip that belongs to a group of controls, as a button's hover words do: it fades in while the pointer is over
// the group or focus is inside it, and out when both leave. It's drawn at the page's end on the app's tooltip layer, at
// the place the group gives it, so the content beside the group never covers it.
export function PapelizGroupTooltip({ tooltipGroupRef, tooltipGroupPlacement, tooltipGapPx, tooltipWidthPx, tooltipId, className, children }: PapelizGroupTooltipProps) {
  const tooltipRef = useRef<HTMLSpanElement>(null)
  const [groupTooltipPhase, setGroupTooltipPhase] = useState<PapelizGroupTooltipPhase>('hidden')
  const [groupTooltipPlace, setGroupTooltipPlace] = useState<ReturnType<typeof placePapelizGroupTooltip> | null>(null)

  useEffect(() => {
    const tooltipGroupElement = tooltipGroupRef.current
    if (tooltipGroupElement === null) return
    let isPointerOverGroup = false
    const followGroup = () => {
      const isTooltipWanted = isPointerOverGroup || tooltipGroupElement.contains(document.activeElement)
      if (isTooltipWanted) {
        setGroupTooltipPlace(placePapelizGroupTooltip(tooltipGroupElement.getBoundingClientRect(), tooltipGroupPlacement, tooltipGapPx, tooltipWidthPx))
        setGroupTooltipPhase((shownPhase) => (shownPhase === 'shown' ? 'shown' : 'placed'))
      } else {
        setGroupTooltipPhase((shownPhase) => (shownPhase === 'hidden' ? 'hidden' : 'fading'))
      }
    }
    const takePointerIn = () => {
      isPointerOverGroup = true
      followGroup()
    }
    const takePointerOut = () => {
      isPointerOverGroup = false
      followGroup()
    }
    // Focus moving inside the group keeps the tooltip; it goes once focus has left the group.
    const followFocusOut = () => window.setTimeout(followGroup, 0)
    tooltipGroupElement.addEventListener('pointerenter', takePointerIn)
    tooltipGroupElement.addEventListener('pointerleave', takePointerOut)
    tooltipGroupElement.addEventListener('focusin', followGroup)
    tooltipGroupElement.addEventListener('focusout', followFocusOut)
    if (tooltipGroupElement.contains(document.activeElement)) followGroup()
    return () => {
      tooltipGroupElement.removeEventListener('pointerenter', takePointerIn)
      tooltipGroupElement.removeEventListener('pointerleave', takePointerOut)
      tooltipGroupElement.removeEventListener('focusin', followGroup)
      tooltipGroupElement.removeEventListener('focusout', followFocusOut)
    }
  }, [tooltipGroupRef, tooltipGroupPlacement, tooltipGapPx, tooltipWidthPx])

  // Placed: on the top layer, still clear, then faded in on the next frame. Fading: faded out, then off the top layer.
  useLayoutEffect(() => {
    const tooltipElement = tooltipRef.current
    if (tooltipElement === null) return
    if (groupTooltipPhase === 'placed') {
      putPapelizTooltipOnTopLayer(tooltipElement)
      const fadeInFrame = window.requestAnimationFrame(() => setGroupTooltipPhase((shownPhase) => (shownPhase === 'placed' ? 'shown' : shownPhase)))
      return () => window.cancelAnimationFrame(fadeInFrame)
    }
    if (groupTooltipPhase === 'fading') {
      const fadeOutTimer = window.setTimeout(() => {
        takePapelizTooltipOffTopLayer(tooltipElement)
        setGroupTooltipPhase((shownPhase) => (shownPhase === 'fading' ? 'hidden' : shownPhase))
      }, papelizGroupTooltipFadeMilliseconds)
      return () => window.clearTimeout(fadeOutTimer)
    }
  }, [groupTooltipPhase])
  useEffect(() => {
    const tooltipElement = tooltipRef.current
    return () => {
      if (tooltipElement !== null) takePapelizTooltipOffTopLayer(tooltipElement)
    }
  }, [])

  return createPortal(
    <span
      ref={tooltipRef}
      id={tooltipId}
      role="tooltip"
      data-papeliz-group-tooltip-shown={groupTooltipPhase === 'shown' || undefined}
      style={{
        left: groupTooltipPlace?.tooltipLeftPx ?? 0,
        top: groupTooltipPlace?.tooltipTopPx ?? 0,
        width: groupTooltipPlace?.tooltipWidthPx ?? tooltipWidthPx,
      }}
      className={joinPapelizClassNames(
        papelizTooltipLayerClassName,
        'pointer-events-none transition-opacity duration-150',
        groupTooltipPhase === 'shown' ? 'opacity-100' : 'opacity-0',
        // Off the top layer while hidden, where the browser has none, it stays clear and out of the way.
        groupTooltipPhase === 'hidden' && 'invisible',
        className,
      )}
    >
      {children}
    </span>,
    document.body,
  )
}
