import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react'

// One highlight behind a list's chosen row (the gear panel's pages) or tab (Outline | Backlinks). It
// slides to the next chosen one with its leading edge first, and pressing another one leans it 4 px
// that way, as the sliding switches do. The list (class `papeliz-sliding-highlight-list`) holds the
// highlight (`papeliz-sliding-highlight`) as its own element and marks its items with
// `data-papeliz-sliding-highlight-item`, the chosen one with `data-papeliz-sliding-highlight-chosen="true"`.
// This places the highlight there, measured inside the list, and says which way it moved; the motion
// itself is in papeliz-webapp.css.

export type PapelizSlidingHighlightAxis = 'vertical' | 'horizontal'

const papelizSlidingHighlightLeanPixels = 4

// The item's offset inside the list, which the list's own position makes its offset parent. A
// transform (a pressed row sinks) doesn't change it.
function measureSlidingHighlightItemOffset(slidingHighlightItemElement: HTMLElement, slidingHighlightListElement: HTMLElement) {
  let itemOffsetTop = 0
  let itemOffsetLeft = 0
  let offsetElement: HTMLElement | null = slidingHighlightItemElement
  while (offsetElement !== null && offsetElement !== slidingHighlightListElement) {
    itemOffsetTop += offsetElement.offsetTop
    itemOffsetLeft += offsetElement.offsetLeft
    offsetElement = offsetElement.offsetParent instanceof HTMLElement ? offsetElement.offsetParent : null
  }
  return { itemOffsetTop, itemOffsetLeft }
}

function listSlidingHighlightItems(slidingHighlightListElement: HTMLElement): HTMLElement[] {
  return [...slidingHighlightListElement.querySelectorAll<HTMLElement>('[data-papeliz-sliding-highlight-item]')]
}

function findChosenSlidingHighlightItem(slidingHighlightListElement: HTMLElement): HTMLElement | null {
  return slidingHighlightListElement.querySelector<HTMLElement>('[data-papeliz-sliding-highlight-item][data-papeliz-sliding-highlight-chosen="true"]')
}

// Puts the highlight behind the chosen item, or hides it when none is chosen.
function placeSlidingHighlight(slidingHighlightListElement: HTMLElement, slidingHighlightAxis: PapelizSlidingHighlightAxis) {
  const chosenItemElement = findChosenSlidingHighlightItem(slidingHighlightListElement)
  slidingHighlightListElement.dataset.papelizSlidingHighlightShown = String(chosenItemElement !== null)
  if (chosenItemElement === null) return
  const { itemOffsetTop, itemOffsetLeft } = measureSlidingHighlightItemOffset(chosenItemElement, slidingHighlightListElement)
  const listStyle = slidingHighlightListElement.style
  if (slidingHighlightAxis === 'vertical') {
    listStyle.setProperty('--papeliz-sliding-highlight-start', `${itemOffsetTop}px`)
    listStyle.setProperty('--papeliz-sliding-highlight-end', `${slidingHighlightListElement.clientHeight - itemOffsetTop - chosenItemElement.offsetHeight}px`)
    return
  }
  listStyle.setProperty('--papeliz-sliding-highlight-start', `${itemOffsetLeft}px`)
  listStyle.setProperty('--papeliz-sliding-highlight-end', `${slidingHighlightListElement.clientWidth - itemOffsetLeft - chosenItemElement.offsetWidth}px`)
  listStyle.setProperty('--papeliz-sliding-highlight-cross-start', `${itemOffsetTop}px`)
  listStyle.setProperty('--papeliz-sliding-highlight-cross-size', `${chosenItemElement.offsetHeight}px`)
}

export function usePapelizSlidingChosenHighlight(
  slidingHighlightListRef: RefObject<HTMLElement | null>,
  slidingHighlightAxis: PapelizSlidingHighlightAxis,
  // What is chosen now (null for nothing); the highlight moves when it changes.
  chosenSlidingHighlightKey: string | null,
  // Whether the list is on screen now: a list that comes and goes (the gear's panel) is measured as it
  // comes.
  isSlidingHighlightListShown: boolean,
) {
  const shownChosenItemIndexRef = useRef<number | null>(null)

  // Every later change of the chosen item slides the highlight, its leading edge first.
  useLayoutEffect(() => {
    const slidingHighlightListElement = slidingHighlightListRef.current
    if (slidingHighlightListElement === null) return
    const chosenItemElement = findChosenSlidingHighlightItem(slidingHighlightListElement)
    const chosenItemIndex = chosenItemElement === null ? null : listSlidingHighlightItems(slidingHighlightListElement).indexOf(chosenItemElement)
    const shownChosenItemIndex = shownChosenItemIndexRef.current
    if (chosenItemIndex !== null && shownChosenItemIndex !== null && chosenItemIndex !== shownChosenItemIndex) {
      slidingHighlightListElement.dataset.papelizSlidingHighlightMove = chosenItemIndex > shownChosenItemIndex ? 'forward' : 'backward'
    }
    // Coming back from nothing chosen (a folded section opening), it appears in place.
    if (shownChosenItemIndex === null && chosenItemIndex !== null) delete slidingHighlightListElement.dataset.papelizSlidingHighlightReady
    shownChosenItemIndexRef.current = chosenItemIndex
    placeSlidingHighlight(slidingHighlightListElement, slidingHighlightAxis)
    if (slidingHighlightListElement.dataset.papelizSlidingHighlightReady === undefined) {
      const readyFrame = requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          slidingHighlightListElement.dataset.papelizSlidingHighlightReady = ''
        }),
      )
      return () => cancelAnimationFrame(readyFrame)
    }
  }, [slidingHighlightListRef, slidingHighlightAxis, chosenSlidingHighlightKey, isSlidingHighlightListShown])

  // A change of size (a count arriving on a tab, the chosen tab's words turning semibold, a taller window)
  // moves the highlight to fit, mid-slide too.
  useEffect(() => {
    const slidingHighlightListElement = slidingHighlightListRef.current
    if (slidingHighlightListElement === null || typeof ResizeObserver === 'undefined') return
    const slidingHighlightResizeObserver = new ResizeObserver(() => placeSlidingHighlight(slidingHighlightListElement, slidingHighlightAxis))
    slidingHighlightResizeObserver.observe(slidingHighlightListElement)
    for (const slidingHighlightItemElement of listSlidingHighlightItems(slidingHighlightListElement)) slidingHighlightResizeObserver.observe(slidingHighlightItemElement)
    return () => slidingHighlightResizeObserver.disconnect()
  }, [slidingHighlightListRef, slidingHighlightAxis, isSlidingHighlightListShown])

  // Pressing another item leans the highlight toward it until the press ends; pressing the chosen one
  // sinks the highlight with it. Reduce Motion leaves both out.
  useEffect(() => {
    const slidingHighlightListElement = slidingHighlightListRef.current
    if (slidingHighlightListElement === null) return
    const listStyle = slidingHighlightListElement.style
    const endSlidingHighlightPress = () => {
      delete slidingHighlightListElement.dataset.papelizSlidingHighlightLeaning
      delete slidingHighlightListElement.dataset.papelizSlidingHighlightPressingChosen
      listStyle.setProperty('--papeliz-sliding-highlight-lean-start', '0px')
      listStyle.setProperty('--papeliz-sliding-highlight-lean-end', '0px')
    }
    const startSlidingHighlightPress = (pointerEvent: PointerEvent) => {
      if (pointerEvent.button !== 0) return
      const pressedItemElement = pointerEvent.target instanceof Element ? pointerEvent.target.closest<HTMLElement>('[data-papeliz-sliding-highlight-item]') : null
      if (pressedItemElement === null || !slidingHighlightListElement.contains(pressedItemElement)) return
      if (pressedItemElement.dataset.papelizSlidingHighlightChosen === 'true') {
        slidingHighlightListElement.dataset.papelizSlidingHighlightPressingChosen = ''
        return
      }
      const chosenItemElement = findChosenSlidingHighlightItem(slidingHighlightListElement)
      if (chosenItemElement === null || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
      const slidingHighlightItems = listSlidingHighlightItems(slidingHighlightListElement)
      const isPressedItemAfterChosen = slidingHighlightItems.indexOf(pressedItemElement) > slidingHighlightItems.indexOf(chosenItemElement)
      slidingHighlightListElement.dataset.papelizSlidingHighlightLeaning = ''
      listStyle.setProperty(isPressedItemAfterChosen ? '--papeliz-sliding-highlight-lean-end' : '--papeliz-sliding-highlight-lean-start', `${papelizSlidingHighlightLeanPixels}px`)
    }
    slidingHighlightListElement.addEventListener('pointerdown', startSlidingHighlightPress)
    const pressEndEventNames = ['pointerup', 'pointercancel', 'pointerleave'] as const
    for (const pressEndEventName of pressEndEventNames) slidingHighlightListElement.addEventListener(pressEndEventName, endSlidingHighlightPress)
    return () => {
      slidingHighlightListElement.removeEventListener('pointerdown', startSlidingHighlightPress)
      for (const pressEndEventName of pressEndEventNames) slidingHighlightListElement.removeEventListener(pressEndEventName, endSlidingHighlightPress)
    }
  }, [slidingHighlightListRef, isSlidingHighlightListShown])
}
