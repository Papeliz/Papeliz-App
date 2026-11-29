import { ArrowUpRight, Check, ChevronDown, RectangleHorizontal, Redo2, Trash2, Undo2 } from 'lucide-react'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { joinPapelizClassNames } from '../ui/papeliz-class-names'
import {
  addPapelizFlowchartArrow,
  addPapelizFlowchartShape,
  changePapelizFlowchartArrowKind,
  changePapelizFlowchartArrowWords,
  changePapelizFlowchartBoxShape,
  changePapelizFlowchartBoxWords,
  deletePapelizFlowchartArrow,
  deletePapelizFlowchartBox,
  findPapelizFlowchartBoxIdForDrawnElementId,
  papelizFlowchartNewShapeWords,
  papelizFlowchartNewTextWords,
  readPapelizFlowchart,
  type PapelizFlowchart,
  type PapelizFlowchartArrowKind,
  type PapelizFlowchartShapeKind,
} from './papeliz-md-view-flowchart-source'
import { drawPapelizMermaidDiagramForEditor, showPapelizMermaidDrawResult } from './papeliz-md-view-mermaid-diagrams'

// The diagram window's way of changing a flowchart on its drawing: Shape and Arrow add boxes and arrows
// from short lists, a click picks a box or an arrow, a double-click types on it, and the trash icon
// deletes it after asking. Every change is an edit to the Mermaid text (papeliz-md-view-flowchart-source.ts),
// and the drawing is drawn again from it: Mermaid places every box itself.

type PapelizFlowchartPickedItem = { pickedItemKind: 'box'; flowchartBoxId: string } | { pickedItemKind: 'arrow'; flowchartArrowIndex: number }

interface PapelizMdViewFlowchartDrawingEditorProps {
  mermaidDiagramSource: string
  // A change made on the drawing, one step for Undo.
  onFlowchartSourceChange: (changedMermaidDiagramSource: string) => void
  canUndoFlowchartChange: boolean
  canRedoFlowchartChange: boolean
  onFlowchartUndo: () => void
  onFlowchartRedo: () => void
}

interface PapelizFlowchartKindListItem<FlowchartKind extends string> {
  flowchartKind: FlowchartKind
  flowchartKindLabel: string
  flowchartKindUseText: string
  flowchartKindIcon: ReactNode
}

const papelizFlowchartShapeListItems: ReadonlyArray<PapelizFlowchartKindListItem<PapelizFlowchartShapeKind>> = [
  { flowchartKind: 'box', flowchartKindLabel: 'Box', flowchartKindUseText: 'a step', flowchartKindIcon: <rect x="6" y="2" width="20" height="12" rx="1" /> },
  { flowchartKind: 'round', flowchartKindLabel: 'Round', flowchartKindUseText: 'start or end', flowchartKindIcon: <rect x="5" y="2" width="22" height="12" rx="6" /> },
  { flowchartKind: 'choice', flowchartKindLabel: 'Choice', flowchartKindUseText: 'yes or no', flowchartKindIcon: <path d="M16 1 25 8 16 15 7 8Z" /> },
  { flowchartKind: 'circle', flowchartKindLabel: 'Circle', flowchartKindUseText: 'a meeting point', flowchartKindIcon: <circle cx="16" cy="8" r="6.5" /> },
  {
    flowchartKind: 'database',
    flowchartKindLabel: 'Database',
    flowchartKindUseText: 'stored data',
    flowchartKindIcon: <path d="M8 4a8 2.5 0 0 0 16 0a8 2.5 0 0 0-16 0v8a8 2.5 0 0 0 16 0V4" />,
  },
  { flowchartKind: 'in-or-out', flowchartKindLabel: 'In or Out', flowchartKindUseText: 'input or output', flowchartKindIcon: <path d="M10 2h17l-5 12H5Z" /> },
  { flowchartKind: 'text', flowchartKindLabel: 'Text', flowchartKindUseText: 'words, no box', flowchartKindIcon: <path d="M10 3h12M16 3v10" /> },
]

const papelizFlowchartArrowListItems: ReadonlyArray<PapelizFlowchartKindListItem<PapelizFlowchartArrowKind>> = [
  {
    flowchartKind: 'arrow',
    flowchartKindLabel: 'Arrow',
    flowchartKindUseText: 'goes to',
    flowchartKindIcon: (
      <>
        <path d="M3 8h22" />
        <path d="M23 4l6 4-6 4Z" fill="currentColor" />
      </>
    ),
  },
  { flowchartKind: 'line', flowchartKindLabel: 'Line', flowchartKindUseText: 'linked, no direction', flowchartKindIcon: <path d="M3 8h26" /> },
  {
    flowchartKind: 'dotted',
    flowchartKindLabel: 'Dotted',
    flowchartKindUseText: 'maybe, or later',
    flowchartKindIcon: (
      <>
        <path d="M3 8h21" strokeDasharray="3 3" />
        <path d="M23 4l6 4-6 4Z" fill="currentColor" />
      </>
    ),
  },
  {
    flowchartKind: 'thick',
    flowchartKindLabel: 'Thick',
    flowchartKindUseText: 'the main path',
    flowchartKindIcon: (
      <>
        <path d="M3 8h20" strokeWidth="3" />
        <path d="M22 3.5l7 4.5-7 4.5Z" fill="currentColor" />
      </>
    ),
  },
  {
    flowchartKind: 'both-ways',
    flowchartKindLabel: 'Both Ways',
    flowchartKindUseText: 'back and forth',
    flowchartKindIcon: (
      <>
        <path d="M8 8h16" />
        <path d="M9 4 3 8l6 4Z M23 4l6 4-6 4Z" fill="currentColor" />
      </>
    ),
  },
]

type PapelizFlowchartShapeListAction = 'add-after' | 'change'

const papelizSvgNamespace = 'http://www.w3.org/2000/svg'
// How long the bar offering Undo stays after a delete.
const papelizFlowchartUndoNoticeMilliseconds = 8000

// Marks what a click on the drawing can pick: each box with its id, and each arrow with its place among
// the arrows, on a wide unseen line laid over it so a thin arrow is easy to hit.
function markClickableFlowchartParts(drawingHostElement: HTMLElement, flowchart: PapelizFlowchart): void {
  const drawingSvgElement = drawingHostElement.querySelector('svg')
  if (drawingSvgElement === null) return
  for (const drawnBoxElement of drawingSvgElement.querySelectorAll<SVGGElement>('g.node')) {
    const flowchartBoxId = findPapelizFlowchartBoxIdForDrawnElementId(drawnBoxElement.id, drawingSvgElement.id)
    if (flowchartBoxId !== null) drawnBoxElement.dataset['papelizFlowchartBoxId'] = flowchartBoxId
  }
  const arrowIndexesByEdgeId = new Map(
    flowchart.flowchartArrows.filter((flowchartArrow) => !flowchartArrow.isUnseenFlowchartLink).map((flowchartArrow) => [flowchartArrow.mermaidFlowchartEdgeId, flowchartArrow.flowchartArrowIndex]),
  )
  const hitAreaGroupsByEdgeGroup = new Map<Element, SVGGElement>()
  for (const drawnArrowElement of drawingSvgElement.querySelectorAll<SVGPathElement>('path[data-edge="true"][data-id]')) {
    const flowchartArrowIndex = arrowIndexesByEdgeId.get(drawnArrowElement.dataset['id'] ?? '')
    const drawnArrowGroupElement = drawnArrowElement.parentElement
    if (flowchartArrowIndex === undefined || drawnArrowGroupElement === null) continue
    drawnArrowElement.dataset['papelizFlowchartArrowIndex'] = String(flowchartArrowIndex)
    // Laid over the arrows but under the boxes and the arrows' words, in the same group's coordinates.
    let hitAreaGroupElement = hitAreaGroupsByEdgeGroup.get(drawnArrowGroupElement)
    if (hitAreaGroupElement === undefined) {
      hitAreaGroupElement = document.createElementNS(papelizSvgNamespace, 'g')
      drawnArrowGroupElement.after(hitAreaGroupElement)
      hitAreaGroupsByEdgeGroup.set(drawnArrowGroupElement, hitAreaGroupElement)
    }
    const arrowHitAreaElement = document.createElementNS(papelizSvgNamespace, 'path')
    arrowHitAreaElement.setAttribute('d', drawnArrowElement.getAttribute('d') ?? '')
    arrowHitAreaElement.setAttribute('class', 'papeliz-flowchart-arrow-hit-area')
    arrowHitAreaElement.dataset['papelizFlowchartArrowIndex'] = String(flowchartArrowIndex)
    hitAreaGroupElement.append(arrowHitAreaElement)
  }
  for (const drawnArrowWordsElement of drawingSvgElement.querySelectorAll<SVGGElement>('.edgeLabel .label[data-id]')) {
    const flowchartArrowIndex = arrowIndexesByEdgeId.get(drawnArrowWordsElement.dataset['id'] ?? '')
    const arrowWordsGroupElement = drawnArrowWordsElement.closest<SVGGElement>('g.edgeLabel')
    if (flowchartArrowIndex !== undefined && arrowWordsGroupElement !== null) arrowWordsGroupElement.dataset['papelizFlowchartArrowIndex'] = String(flowchartArrowIndex)
  }
}

function findFlowchartItemUnder(eventTarget: EventTarget | null): PapelizFlowchartPickedItem | null {
  if (!(eventTarget instanceof Element)) return null
  const drawnBoxElement = eventTarget.closest<SVGElement>('[data-papeliz-flowchart-box-id]')
  const flowchartBoxId = drawnBoxElement?.dataset['papelizFlowchartBoxId']
  if (flowchartBoxId !== undefined) return { pickedItemKind: 'box', flowchartBoxId }
  const drawnArrowElement = eventTarget.closest<SVGElement>('[data-papeliz-flowchart-arrow-index]')
  const flowchartArrowIndexText = drawnArrowElement?.dataset['papelizFlowchartArrowIndex']
  return flowchartArrowIndexText === undefined ? null : { pickedItemKind: 'arrow', flowchartArrowIndex: Number(flowchartArrowIndexText) }
}

function isSameFlowchartItem(firstItem: PapelizFlowchartPickedItem | null, secondItem: PapelizFlowchartPickedItem | null): boolean {
  if (firstItem === null || secondItem === null) return firstItem === secondItem
  if (firstItem.pickedItemKind === 'box') return secondItem.pickedItemKind === 'box' && secondItem.flowchartBoxId === firstItem.flowchartBoxId
  return secondItem.pickedItemKind === 'arrow' && secondItem.flowchartArrowIndex === firstItem.flowchartArrowIndex
}

// The elements on the drawing that show an item: a box's group, or an arrow's line and its words.
function findDrawnFlowchartItemElements(drawingHostElement: HTMLElement, flowchartItem: PapelizFlowchartPickedItem): Element[] {
  if (flowchartItem.pickedItemKind === 'box') {
    return [...drawingHostElement.querySelectorAll(`g.node[data-papeliz-flowchart-box-id="${CSS.escape(flowchartItem.flowchartBoxId)}"]`)]
  }
  return [...drawingHostElement.querySelectorAll(`path[data-edge="true"][data-papeliz-flowchart-arrow-index="${flowchartItem.flowchartArrowIndex}"], g.edgeLabel[data-papeliz-flowchart-arrow-index="${flowchartItem.flowchartArrowIndex}"]`)]
}

interface PapelizFlowchartItemPlace {
  itemCenterLeftPx: number
  itemCenterTopPx: number
  itemTopPx: number
  itemBottomPx: number
  itemWidthPx: number
  drawingCanvasWidthPx: number
}

// Where an item sits inside the scrolling drawing area, in the area's own pixels. An arrow without words
// is placed at its middle.
function measureFlowchartItemPlace(drawingCanvasElement: HTMLElement, drawingHostElement: HTMLElement, flowchartItem: PapelizFlowchartPickedItem): PapelizFlowchartItemPlace | null {
  const canvasRect = drawingCanvasElement.getBoundingClientRect()
  const toCanvasPixels = (viewportLeft: number, viewportTop: number) => ({
    canvasLeftPx: viewportLeft - canvasRect.left + drawingCanvasElement.scrollLeft,
    canvasTopPx: viewportTop - canvasRect.top + drawingCanvasElement.scrollTop,
  })
  const drawnItemElements = findDrawnFlowchartItemElements(drawingHostElement, flowchartItem)
  const measuredElement =
    flowchartItem.pickedItemKind === 'box'
      ? drawnItemElements[0]
      : drawnItemElements.find((drawnItemElement) => drawnItemElement.matches('g.edgeLabel') && drawnItemElement.getBoundingClientRect().width > 1)
  if (measuredElement !== undefined) {
    const measuredRect = measuredElement.getBoundingClientRect()
    const { canvasLeftPx, canvasTopPx } = toCanvasPixels(measuredRect.left, measuredRect.top)
    return {
      itemCenterLeftPx: canvasLeftPx + measuredRect.width / 2,
      itemCenterTopPx: canvasTopPx + measuredRect.height / 2,
      itemTopPx: canvasTopPx,
      itemBottomPx: canvasTopPx + measuredRect.height,
      itemWidthPx: measuredRect.width,
      drawingCanvasWidthPx: drawingCanvasElement.scrollWidth,
    }
  }
  const drawnArrowPathElement = drawnItemElements.find((drawnItemElement): drawnItemElement is SVGPathElement => drawnItemElement instanceof SVGPathElement)
  const arrowScreenMatrix = drawnArrowPathElement?.getScreenCTM()
  if (drawnArrowPathElement === undefined || arrowScreenMatrix === null || arrowScreenMatrix === undefined) return null
  const arrowMiddlePoint = drawnArrowPathElement.getPointAtLength(drawnArrowPathElement.getTotalLength() / 2)
  const arrowMiddleOnScreen = new DOMPoint(arrowMiddlePoint.x, arrowMiddlePoint.y).matrixTransform(arrowScreenMatrix)
  const { canvasLeftPx, canvasTopPx } = toCanvasPixels(arrowMiddleOnScreen.x, arrowMiddleOnScreen.y)
  return { itemCenterLeftPx: canvasLeftPx, itemCenterTopPx: canvasTopPx, itemTopPx: canvasTopPx - 10, itemBottomPx: canvasTopPx + 10, itemWidthPx: 0, drawingCanvasWidthPx: drawingCanvasElement.scrollWidth }
}

function describeFlowchartItemName(flowchart: PapelizFlowchart, flowchartItem: PapelizFlowchartPickedItem): string {
  if (flowchartItem.pickedItemKind === 'box') return flowchart.flowchartBoxes.find((flowchartBox) => flowchartBox.flowchartBoxId === flowchartItem.flowchartBoxId)?.flowchartBoxWords.trim() || flowchartItem.flowchartBoxId
  return flowchart.flowchartArrows[flowchartItem.flowchartArrowIndex]?.flowchartArrowWords.trim() ?? ''
}

function countSeenFlowchartArrowsOf(flowchart: PapelizFlowchart, flowchartBoxId: string): number {
  return flowchart.flowchartArrows.filter(
    (flowchartArrow) => !flowchartArrow.isUnseenFlowchartLink && (flowchartArrow.fromFlowchartBoxId === flowchartBoxId || flowchartArrow.toFlowchartBoxId === flowchartBoxId),
  ).length
}

// The question the trash icon asks first.
function describeFlowchartDeleteQuestion(flowchart: PapelizFlowchart, flowchartItem: PapelizFlowchartPickedItem): ReactNode {
  const itemName = describeFlowchartItemName(flowchart, flowchartItem)
  if (flowchartItem.pickedItemKind === 'box') {
    const arrowCount = countSeenFlowchartArrowsOf(flowchart, flowchartItem.flowchartBoxId)
    const arrowsSentence = arrowCount === 0 ? '' : arrowCount === 1 ? ' Its arrow goes too.' : ` Its ${arrowCount} arrows go too.`
    return (
      <>
        Delete <b className="font-semibold">{itemName}</b>?{arrowsSentence}
      </>
    )
  }
  const flowchartArrow = flowchart.flowchartArrows[flowchartItem.flowchartArrowIndex]
  if (itemName.length > 0) {
    return (
      <>
        Delete the <b className="font-semibold">{itemName}</b> arrow? Both boxes stay.
      </>
    )
  }
  const boxWordsOf = (flowchartBoxId: string | undefined) => flowchart.flowchartBoxes.find((flowchartBox) => flowchartBox.flowchartBoxId === flowchartBoxId)?.flowchartBoxWords ?? flowchartBoxId ?? ''
  return (
    <>
      Delete the arrow from <b className="font-semibold">{boxWordsOf(flowchartArrow?.fromFlowchartBoxId)}</b> to{' '}
      <b className="font-semibold">{boxWordsOf(flowchartArrow?.toFlowchartBoxId)}</b>? Both boxes stay.
    </>
  )
}

// The words on the bar offering Undo once something is deleted.
function describeFlowchartDeletedItem(flowchart: PapelizFlowchart, flowchartItem: PapelizFlowchartPickedItem): string {
  const itemName = describeFlowchartItemName(flowchart, flowchartItem)
  if (flowchartItem.pickedItemKind === 'arrow') return itemName.length > 0 ? `Deleted the ${itemName} arrow.` : 'Deleted the arrow.'
  const arrowCount = countSeenFlowchartArrowsOf(flowchart, flowchartItem.flowchartBoxId)
  return `Deleted ${itemName}${arrowCount === 0 ? '.' : arrowCount === 1 ? ' and its arrow.' : ` and its ${arrowCount} arrows.`}`
}

const papelizFlowchartToolButtonClassName =
  'inline-flex h-9 flex-none items-center gap-[7px] rounded-[10px] border border-papeliz-line bg-papeliz-surface-soft px-3.5 text-sm font-medium text-papeliz-ink transition-colors duration-150 hover:bg-papeliz-hover aria-expanded:border-papeliz-blue aria-expanded:bg-papeliz-blue-soft aria-expanded:text-papeliz-blue aria-pressed:border-papeliz-blue aria-pressed:bg-papeliz-blue-soft aria-pressed:text-papeliz-blue'
const papelizFlowchartIconToolButtonClassName =
  'grid size-9 flex-none place-items-center rounded-[10px] border border-papeliz-line bg-papeliz-surface-soft text-papeliz-ink-muted transition-colors duration-150 enabled:hover:bg-papeliz-hover enabled:hover:text-papeliz-ink disabled:opacity-40'

interface PapelizFlowchartKindListProps<FlowchartKind extends string> {
  kindListLabel: string
  kindListItems: ReadonlyArray<PapelizFlowchartKindListItem<FlowchartKind>>
  // The kind ticked in a list that changes a picked item; null in a list that adds.
  tickedFlowchartKind: FlowchartKind | null
  kindListHeader?: ReactNode
  onFlowchartKindPick: (flowchartKind: FlowchartKind) => void
  onKindListClose: () => void
}

// The short list under Shape or Arrow. It opens inside the diagram window, which sits above the page.
function PapelizFlowchartKindList<FlowchartKind extends string>({
  kindListLabel,
  kindListItems,
  tickedFlowchartKind,
  kindListHeader,
  onFlowchartKindPick,
  onKindListClose,
}: PapelizFlowchartKindListProps<FlowchartKind>) {
  const kindListRef = useRef<HTMLDivElement>(null)
  const onKindListCloseRef = useRef(onKindListClose)
  useEffect(() => {
    onKindListCloseRef.current = onKindListClose
  })
  useEffect(() => {
    const kindListElement = kindListRef.current
    const tickedItemButton = kindListElement?.querySelector<HTMLButtonElement>('[aria-checked="true"]')
    ;(tickedItemButton ?? kindListElement?.querySelector<HTMLButtonElement>('[role^="menuitem"]'))?.focus()
    const closeOnOutsidePointer = (pointerEvent: PointerEvent) => {
      const pointerTarget = pointerEvent.target
      // The button that opened the list closes it itself.
      if (pointerTarget instanceof Element && pointerTarget.closest('[data-papeliz-flowchart-kind-list-button]') !== null) return
      if (!kindListRef.current?.contains(pointerTarget as Node)) onKindListCloseRef.current()
    }
    document.addEventListener('pointerdown', closeOnOutsidePointer, true)
    return () => document.removeEventListener('pointerdown', closeOnOutsidePointer, true)
  }, [])

  const moveKindListFocus = (keyboardEvent: KeyboardEvent<HTMLDivElement>) => {
    if (keyboardEvent.key === 'Escape' || keyboardEvent.key === 'Tab') {
      keyboardEvent.preventDefault()
      keyboardEvent.stopPropagation()
      onKindListClose()
      return
    }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(keyboardEvent.key)) return
    keyboardEvent.preventDefault()
    const itemButtons = [...(kindListRef.current?.querySelectorAll<HTMLButtonElement>('[role^="menuitem"]') ?? [])]
    const focusedItemIndex = itemButtons.findIndex((itemButton) => itemButton === document.activeElement)
    const nextItemIndex =
      keyboardEvent.key === 'Home'
        ? 0
        : keyboardEvent.key === 'End'
          ? itemButtons.length - 1
          : (focusedItemIndex + (keyboardEvent.key === 'ArrowDown' ? 1 : -1) + itemButtons.length) % itemButtons.length
    itemButtons[nextItemIndex]?.focus()
  }

  return (
    <div
      ref={kindListRef}
      role="menu"
      aria-label={kindListLabel}
      onKeyDown={moveKindListFocus}
      className="papeliz-pop-enter absolute top-[calc(100%+6px)] left-0 z-20 w-72 rounded-2xl border border-papeliz-line bg-papeliz-surface p-1 shadow-papeliz-pop"
    >
      {kindListHeader}
      {kindListItems.map((kindListItem) => (
        <button
          key={kindListItem.flowchartKind}
          type="button"
          role={tickedFlowchartKind === null ? 'menuitem' : 'menuitemradio'}
          aria-checked={tickedFlowchartKind === null ? undefined : tickedFlowchartKind === kindListItem.flowchartKind}
          tabIndex={-1}
          onClick={() => onFlowchartKindPick(kindListItem.flowchartKind)}
          className="flex h-9 w-full items-center gap-2.5 rounded-xl pr-2.5 pl-1.5 text-left text-sm font-medium text-papeliz-ink hover:bg-papeliz-hover focus-visible:bg-papeliz-hover focus-visible:outline-none aria-checked:bg-papeliz-blue-soft"
        >
          <svg viewBox="0 0 32 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true" className="h-4 w-8 flex-none text-papeliz-blue">
            {kindListItem.flowchartKindIcon}
          </svg>
          {kindListItem.flowchartKindLabel}
          <span className="ml-auto text-xs font-normal text-papeliz-ink-subtle">{kindListItem.flowchartKindUseText}</span>
          {tickedFlowchartKind === kindListItem.flowchartKind && <Check className="size-4 flex-none text-papeliz-blue" aria-hidden="true" />}
        </button>
      ))}
    </div>
  )
}

interface PapelizFlowchartWordsFieldProps {
  wordsFieldLabel: string
  wordsFieldStartWords: string
  wordsFieldPlace: PapelizFlowchartItemPlace
  // Words to click instead of typing (Yes and No on an arrow out of a Choice).
  offeredWords: readonly string[]
  onWordsKeep: (keptWords: string) => void
  onWordsLeave: () => void
}

// The small field laid over a box or an arrow to type its words. Enter or a click elsewhere keeps
// them; Esc leaves what was there.
function PapelizFlowchartWordsField({ wordsFieldLabel, wordsFieldStartWords, wordsFieldPlace, offeredWords, onWordsKeep, onWordsLeave }: PapelizFlowchartWordsFieldProps) {
  const wordsInputRef = useRef<HTMLInputElement>(null)
  const isWordsFieldDoneRef = useRef(false)
  useEffect(() => {
    wordsInputRef.current?.focus({ preventScroll: true })
    wordsInputRef.current?.select()
  }, [])
  const keepWords = (keptWords: string) => {
    if (isWordsFieldDoneRef.current) return
    isWordsFieldDoneRef.current = true
    onWordsKeep(keptWords)
  }
  const wordsFieldWidthPx = Math.max(150, Math.min(260, wordsFieldPlace.itemWidthPx - 8))
  return (
    <div
      className="absolute z-10 flex -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-1.5"
      style={{ left: wordsFieldPlace.itemCenterLeftPx, top: wordsFieldPlace.itemCenterTopPx }}
    >
      <input
        ref={wordsInputRef}
        aria-label={wordsFieldLabel}
        defaultValue={wordsFieldStartWords}
        spellCheck={false}
        autoComplete="off"
        onKeyDown={(keyboardEvent) => {
          if (keyboardEvent.key === 'Enter') {
            keyboardEvent.preventDefault()
            keyboardEvent.stopPropagation()
            keepWords(keyboardEvent.currentTarget.value)
          } else if (keyboardEvent.key === 'Escape') {
            keyboardEvent.preventDefault()
            keyboardEvent.stopPropagation()
            isWordsFieldDoneRef.current = true
            onWordsLeave()
          }
        }}
        onBlur={(blurEvent) => keepWords(blurEvent.currentTarget.value)}
        style={{ width: wordsFieldWidthPx }}
        className="h-8 rounded-lg border-[1.5px] border-papeliz-blue bg-papeliz-surface px-2 text-center text-sm text-papeliz-ink shadow-papeliz-pop outline-none"
      />
      {offeredWords.length > 0 && (
        <div className="flex gap-1.5" role="group" aria-label="Offered words">
          {offeredWords.map((offeredWord) => (
            <button
              key={offeredWord}
              type="button"
              // The field keeps focus, so a click here isn't also a click elsewhere.
              onMouseDown={(mouseDownEvent) => mouseDownEvent.preventDefault()}
              onClick={() => keepWords(offeredWord)}
              className="h-7 rounded-lg border border-papeliz-blue-line bg-papeliz-blue-soft px-2.5 text-[13px] font-medium text-papeliz-blue hover:bg-papeliz-blue-soft-hover"
            >
              {offeredWord}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

interface PapelizFlowchartDeleteQuestionProps {
  deleteQuestionWords: ReactNode
  deleteQuestionPlace: PapelizFlowchartItemPlace
  onDeleteKeep: () => void
  onDeleteConfirm: () => void
}

const papelizFlowchartDeleteQuestionWidthPx = 260

// The question the trash icon asks beside what's picked: Keep, or Delete.
function PapelizFlowchartDeleteQuestion({ deleteQuestionWords, deleteQuestionPlace, onDeleteKeep, onDeleteConfirm }: PapelizFlowchartDeleteQuestionProps) {
  const deleteButtonRef = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    deleteButtonRef.current?.focus({ preventScroll: true })
  }, [])
  const questionLeftPx = Math.max(
    8,
    Math.min(deleteQuestionPlace.itemCenterLeftPx - papelizFlowchartDeleteQuestionWidthPx / 2, deleteQuestionPlace.drawingCanvasWidthPx - papelizFlowchartDeleteQuestionWidthPx - 8),
  )
  return (
    <div
      role="alertdialog"
      aria-label="Delete"
      aria-describedby="papeliz-flowchart-delete-question-words"
      onKeyDown={(keyboardEvent) => {
        if (keyboardEvent.key !== 'Escape') return
        keyboardEvent.preventDefault()
        keyboardEvent.stopPropagation()
        onDeleteKeep()
      }}
      className="papeliz-pop-enter absolute z-20 rounded-2xl border border-papeliz-line bg-papeliz-surface px-3.5 py-3 text-left text-[13.5px] leading-snug text-papeliz-ink shadow-papeliz-pop"
      style={{ left: questionLeftPx, top: deleteQuestionPlace.itemBottomPx + 8, width: papelizFlowchartDeleteQuestionWidthPx }}
    >
      <p id="papeliz-flowchart-delete-question-words" className="m-0">
        {deleteQuestionWords}
      </p>
      <div className="mt-2.5 flex gap-2">
        <button
          type="button"
          onClick={onDeleteKeep}
          className="h-8 flex-1 rounded-full border border-papeliz-line-strong bg-papeliz-surface text-[13.5px] font-medium text-papeliz-ink hover:bg-papeliz-hover"
        >
          Keep
        </button>
        <button
          ref={deleteButtonRef}
          type="button"
          onClick={onDeleteConfirm}
          className="h-8 flex-1 rounded-full bg-papeliz-diff-removed-ink text-[13.5px] font-medium text-papeliz-surface hover:brightness-110"
        >
          Delete
        </button>
      </div>
    </div>
  )
}

// Decides whether focus should move back to the flowchart drawing canvas after an Undo or Redo toolbar
// button action. Pointer clicks always return focus to the canvas so shortcuts keep working; keyboard
// activations return focus only when the button just became disabled so focus never drops to document.body.
export function shouldRestorePapelizFlowchartCanvasFocus(focusCheckInput: {
  wasHistoryButtonClickedByPointer: boolean
  isActivatedHistoryButtonNowDisabled: boolean
  isActiveElementInsideEditor: boolean
  isActiveElementTheDisabledHistoryButton: boolean
}): boolean {
  if (focusCheckInput.wasHistoryButtonClickedByPointer) return true
  if (!focusCheckInput.isActivatedHistoryButtonNowDisabled) return false
  return focusCheckInput.isActiveElementTheDisabledHistoryButton || !focusCheckInput.isActiveElementInsideEditor
}

export function PapelizMdViewFlowchartDrawingEditor({
  mermaidDiagramSource,
  onFlowchartSourceChange,
  canUndoFlowchartChange,
  canRedoFlowchartChange,
  onFlowchartUndo,
  onFlowchartRedo,
}: PapelizMdViewFlowchartDrawingEditorProps) {
  const drawingEditorRootRef = useRef<HTMLDivElement>(null)
  const drawingCanvasRef = useRef<HTMLDivElement>(null)
  const drawingHostRef = useRef<HTMLDivElement>(null)
  const undoToolbarButtonRef = useRef<HTMLButtonElement>(null)
  const redoToolbarButtonRef = useRef<HTMLButtonElement>(null)
  const activatedHistoryToolbarButtonRef = useRef<'undo' | 'redo' | null>(null)
  const flowchart = useMemo(() => readPapelizFlowchart(mermaidDiagramSource) ?? { flowchartBoxes: [], flowchartArrows: [] }, [mermaidDiagramSource])
  const [drawnMermaidDiagramSource, setDrawnMermaidDiagramSource] = useState<string | null>(null)
  const [pickedFlowchartItemState, setPickedFlowchartItem] = useState<PapelizFlowchartPickedItem | null>(null)
  const [openFlowchartKindList, setOpenFlowchartKindList] = useState<'shape' | 'arrow' | null>(null)
  const [shapeListAction, setShapeListAction] = useState<PapelizFlowchartShapeListAction>('add-after')
  const [arrowBeingDrawn, setArrowBeingDrawn] = useState<{ flowchartArrowKind: PapelizFlowchartArrowKind; fromFlowchartBoxId: string | null } | null>(null)
  const [wordsFieldItemState, setWordsFieldItem] = useState<{ flowchartItem: PapelizFlowchartPickedItem; wordsFieldStartWords: string } | null>(null)
  const [deleteQuestionItemState, setDeleteQuestionItem] = useState<PapelizFlowchartPickedItem | null>(null)
  const [undoNotice, setUndoNotice] = useState<{ undoNoticeText: string; mermaidDiagramSourceAfterDelete: string } | null>(null)
  const [overlayItemPlace, setOverlayItemPlace] = useState<PapelizFlowchartItemPlace | null>(null)
  const isDrawingCurrent = drawnMermaidDiagramSource === mermaidDiagramSource

  // Drawn again after every change; a draw that a newer change overtook is dropped.
  useEffect(() => {
    const drawingHostElement = drawingHostRef.current
    if (drawingHostElement === null) return
    let isNewestDraw = true
    if (!drawingHostElement.hasChildNodes()) {
      const placeholderElement = document.createElement('p')
      placeholderElement.className = 'papeliz-mermaid-diagram-placeholder'
      const placeholderDotsElement = document.createElement('span')
      placeholderDotsElement.className = 'papeliz-loading-dots'
      placeholderDotsElement.setAttribute('aria-hidden', 'true')
      placeholderElement.replaceChildren('Drawing the diagram', placeholderDotsElement)
      drawingHostElement.replaceChildren(placeholderElement)
    }
    void drawPapelizMermaidDiagramForEditor(mermaidDiagramSource).then((drawResult) => {
      if (!isNewestDraw) return
      showPapelizMermaidDrawResult(drawingHostElement, mermaidDiagramSource, drawResult)
      const drawnFlowchart = readPapelizFlowchart(mermaidDiagramSource)
      if (drawnFlowchart !== null) markClickableFlowchartParts(drawingHostElement, drawnFlowchart)
      setDrawnMermaidDiagramSource(mermaidDiagramSource)
    })
    return () => {
      isNewestDraw = false
    }
  }, [mermaidDiagramSource])

  useEffect(() => {
    drawingCanvasRef.current?.focus({ preventScroll: true })
  }, [])

  // An item that a change or Undo took away is no longer picked, typed on or asked about.
  const isFlowchartItemStillThere = (flowchartItem: PapelizFlowchartPickedItem) =>
    flowchartItem.pickedItemKind === 'box'
      ? flowchart.flowchartBoxes.some((flowchartBox) => flowchartBox.flowchartBoxId === flowchartItem.flowchartBoxId)
      : flowchartItem.flowchartArrowIndex < flowchart.flowchartArrows.length
  const pickedFlowchartItem = pickedFlowchartItemState !== null && isFlowchartItemStillThere(pickedFlowchartItemState) ? pickedFlowchartItemState : null
  const wordsFieldItem = wordsFieldItemState !== null && isFlowchartItemStillThere(wordsFieldItemState.flowchartItem) ? wordsFieldItemState : null
  const deleteQuestionItem = deleteQuestionItemState !== null && isFlowchartItemStillThere(deleteQuestionItemState) ? deleteQuestionItemState : null

  // The picked item, and the box an arrow is being drawn from, are outlined on the drawing.
  useEffect(() => {
    const drawingHostElement = drawingHostRef.current
    if (drawingHostElement === null || !isDrawingCurrent) return
    for (const markedElement of drawingHostElement.querySelectorAll('.papeliz-flowchart-picked')) markedElement.classList.remove('papeliz-flowchart-picked')
    const outlinedItems: PapelizFlowchartPickedItem[] = []
    if (pickedFlowchartItem !== null) outlinedItems.push(pickedFlowchartItem)
    if (arrowBeingDrawn !== null && arrowBeingDrawn.fromFlowchartBoxId !== null) outlinedItems.push({ pickedItemKind: 'box', flowchartBoxId: arrowBeingDrawn.fromFlowchartBoxId })
    for (const outlinedItem of outlinedItems) {
      for (const drawnItemElement of findDrawnFlowchartItemElements(drawingHostElement, outlinedItem)) drawnItemElement.classList.add('papeliz-flowchart-picked')
    }
  }, [pickedFlowchartItem, arrowBeingDrawn, isDrawingCurrent, drawnMermaidDiagramSource])

  // The words field and the Delete question sit over their item, once the drawing shows it.
  const overlayFlowchartItem = wordsFieldItem?.flowchartItem ?? deleteQuestionItem
  useLayoutEffect(() => {
    const drawingCanvasElement = drawingCanvasRef.current
    const drawingHostElement = drawingHostRef.current
    if (overlayFlowchartItem === null || !isDrawingCurrent || drawingCanvasElement === null || drawingHostElement === null) {
      setOverlayItemPlace(null)
      return
    }
    setOverlayItemPlace(measureFlowchartItemPlace(drawingCanvasElement, drawingHostElement, overlayFlowchartItem))
  }, [overlayFlowchartItem, isDrawingCurrent, drawnMermaidDiagramSource])

  useEffect(() => {
    if (undoNotice === null) return
    const undoNoticeTimeout = window.setTimeout(() => setUndoNotice(null), papelizFlowchartUndoNoticeMilliseconds)
    return () => window.clearTimeout(undoNoticeTimeout)
  }, [undoNotice])

  const focusDrawingCanvas = () => drawingCanvasRef.current?.focus({ preventScroll: true })

  useEffect(() => {
    const activatedHistoryButton = activatedHistoryToolbarButtonRef.current
    const isUndoButtonDisabledAfterUse = !canUndoFlowchartChange && (activatedHistoryButton === 'undo' || document.activeElement === undoToolbarButtonRef.current)
    const isRedoButtonDisabledAfterUse = !canRedoFlowchartChange && (activatedHistoryButton === 'redo' || document.activeElement === redoToolbarButtonRef.current)
    if (!isUndoButtonDisabledAfterUse && !isRedoButtonDisabledAfterUse) return
    activatedHistoryToolbarButtonRef.current = null
    const disabledHistoryButtonElement = isUndoButtonDisabledAfterUse ? undoToolbarButtonRef.current : redoToolbarButtonRef.current
    if (
      shouldRestorePapelizFlowchartCanvasFocus({
        wasHistoryButtonClickedByPointer: false,
        isActivatedHistoryButtonNowDisabled: true,
        isActiveElementInsideEditor: drawingEditorRootRef.current?.contains(document.activeElement) === true,
        isActiveElementTheDisabledHistoryButton: document.activeElement === disabledHistoryButtonElement,
      })
    ) {
      focusDrawingCanvas()
    }
  }, [canUndoFlowchartChange, canRedoFlowchartChange])

  const changeFlowchartSource = (changedMermaidDiagramSource: string) => {
    if (changedMermaidDiagramSource !== mermaidDiagramSource) onFlowchartSourceChange(changedMermaidDiagramSource)
  }

  const pickedFlowchartBox = pickedFlowchartItem?.pickedItemKind === 'box' ? flowchart.flowchartBoxes.find((flowchartBox) => flowchartBox.flowchartBoxId === pickedFlowchartItem.flowchartBoxId) : undefined
  const pickedFlowchartArrow = pickedFlowchartItem?.pickedItemKind === 'arrow' ? flowchart.flowchartArrows[pickedFlowchartItem.flowchartArrowIndex] : undefined

  const pickShapeKind = (flowchartShapeKind: PapelizFlowchartShapeKind) => {
    setOpenFlowchartKindList(null)
    if (pickedFlowchartBox !== undefined && shapeListAction === 'change') {
      changeFlowchartSource(changePapelizFlowchartBoxShape(mermaidDiagramSource, pickedFlowchartBox.flowchartBoxId, flowchartShapeKind))
      focusDrawingCanvas()
      return
    }
    const newShapeWords = flowchartShapeKind === 'text' ? papelizFlowchartNewTextWords : papelizFlowchartNewShapeWords
    const { mermaidDiagramSource: changedMermaidDiagramSource, addedFlowchartBoxId } = addPapelizFlowchartShape(mermaidDiagramSource, {
      flowchartShapeKind,
      afterFlowchartBoxId: pickedFlowchartBox?.flowchartBoxId ?? null,
      boxWords: newShapeWords,
    })
    if (addedFlowchartBoxId === '') return
    changeFlowchartSource(changedMermaidDiagramSource)
    const addedFlowchartItem: PapelizFlowchartPickedItem = { pickedItemKind: 'box', flowchartBoxId: addedFlowchartBoxId }
    setPickedFlowchartItem(addedFlowchartItem)
    setWordsFieldItem({ flowchartItem: addedFlowchartItem, wordsFieldStartWords: newShapeWords })
  }

  const pickArrowKind = (flowchartArrowKind: PapelizFlowchartArrowKind) => {
    setOpenFlowchartKindList(null)
    if (pickedFlowchartArrow !== undefined) {
      changeFlowchartSource(changePapelizFlowchartArrowKind(mermaidDiagramSource, pickedFlowchartArrow.flowchartArrowIndex, flowchartArrowKind))
    } else {
      setArrowBeingDrawn({ flowchartArrowKind, fromFlowchartBoxId: pickedFlowchartBox?.flowchartBoxId ?? null })
    }
    focusDrawingCanvas()
  }

  const finishArrowAt = (toFlowchartBoxId: string) => {
    if (arrowBeingDrawn === null) return
    if (arrowBeingDrawn.fromFlowchartBoxId === null) {
      setArrowBeingDrawn({ ...arrowBeingDrawn, fromFlowchartBoxId: toFlowchartBoxId })
      setPickedFlowchartItem(null)
      return
    }
    if (toFlowchartBoxId === arrowBeingDrawn.fromFlowchartBoxId) return
    const { mermaidDiagramSource: changedMermaidDiagramSource, addedFlowchartArrowIndex } = addPapelizFlowchartArrow(mermaidDiagramSource, {
      fromFlowchartBoxId: arrowBeingDrawn.fromFlowchartBoxId,
      toFlowchartBoxId,
      flowchartArrowKind: arrowBeingDrawn.flowchartArrowKind,
    })
    setArrowBeingDrawn(null)
    if (addedFlowchartArrowIndex === -1) return
    changeFlowchartSource(changedMermaidDiagramSource)
    const addedFlowchartItem: PapelizFlowchartPickedItem = { pickedItemKind: 'arrow', flowchartArrowIndex: addedFlowchartArrowIndex }
    setPickedFlowchartItem(addedFlowchartItem)
    setWordsFieldItem({ flowchartItem: addedFlowchartItem, wordsFieldStartWords: '' })
  }

  const openWordsFieldFor = (flowchartItem: PapelizFlowchartPickedItem) => {
    const itemWords =
      flowchartItem.pickedItemKind === 'box'
        ? (flowchart.flowchartBoxes.find((flowchartBox) => flowchartBox.flowchartBoxId === flowchartItem.flowchartBoxId)?.flowchartBoxWords ?? '')
        : (flowchart.flowchartArrows[flowchartItem.flowchartArrowIndex]?.flowchartArrowWords ?? '')
    setPickedFlowchartItem(flowchartItem)
    setWordsFieldItem({ flowchartItem, wordsFieldStartWords: itemWords })
  }

  const keepTypedWords = (typedWords: string) => {
    const wordsFieldFlowchartItem = wordsFieldItem?.flowchartItem
    setWordsFieldItem(null)
    focusDrawingCanvas()
    if (wordsFieldFlowchartItem === undefined) return
    const keptWords = typedWords.trim()
    if (wordsFieldFlowchartItem.pickedItemKind === 'box') {
      // A box emptied of its words keeps the ones it had.
      if (keptWords.length > 0) changeFlowchartSource(changePapelizFlowchartBoxWords(mermaidDiagramSource, wordsFieldFlowchartItem.flowchartBoxId, keptWords))
      return
    }
    changeFlowchartSource(changePapelizFlowchartArrowWords(mermaidDiagramSource, wordsFieldFlowchartItem.flowchartArrowIndex, keptWords))
  }

  const askToDeletePicked = () => {
    if (pickedFlowchartItem === null) return
    setOpenFlowchartKindList(null)
    setWordsFieldItem(null)
    setDeleteQuestionItem(pickedFlowchartItem)
  }

  const deleteAskedItem = () => {
    const deletedFlowchartItem = deleteQuestionItem
    setDeleteQuestionItem(null)
    focusDrawingCanvas()
    if (deletedFlowchartItem === null) return
    const changedMermaidDiagramSource =
      deletedFlowchartItem.pickedItemKind === 'box'
        ? deletePapelizFlowchartBox(mermaidDiagramSource, deletedFlowchartItem.flowchartBoxId)
        : deletePapelizFlowchartArrow(mermaidDiagramSource, deletedFlowchartItem.flowchartArrowIndex)
    if (changedMermaidDiagramSource === mermaidDiagramSource) return
    setUndoNotice({ undoNoticeText: describeFlowchartDeletedItem(flowchart, deletedFlowchartItem), mermaidDiagramSourceAfterDelete: changedMermaidDiagramSource })
    setPickedFlowchartItem(null)
    changeFlowchartSource(changedMermaidDiagramSource)
  }

  const handleEditorKeyDown = (keyboardEvent: KeyboardEvent<HTMLDivElement>) => {
    const keyTarget = keyboardEvent.target
    if (keyTarget instanceof HTMLInputElement || keyTarget instanceof HTMLTextAreaElement) return
    const isCommandKey = keyboardEvent.ctrlKey || keyboardEvent.metaKey
    const pressedKey = keyboardEvent.key.toLowerCase()
    if (keyboardEvent.key === 'Escape') {
      // One thing at a time, before Esc closes the window.
      if (arrowBeingDrawn !== null) setArrowBeingDrawn(null)
      else if (pickedFlowchartItem !== null) setPickedFlowchartItem(null)
      else return
      keyboardEvent.preventDefault()
      return
    }
    if ((keyboardEvent.key === 'Delete' || keyboardEvent.key === 'Backspace') && pickedFlowchartItem !== null && keyTarget === drawingCanvasRef.current) {
      keyboardEvent.preventDefault()
      askToDeletePicked()
      return
    }
    if (keyboardEvent.key === 'Enter' && !isCommandKey && pickedFlowchartItem !== null && keyTarget === drawingCanvasRef.current) {
      keyboardEvent.preventDefault()
      openWordsFieldFor(pickedFlowchartItem)
      return
    }
    if (isCommandKey && pressedKey === 'z' && !keyboardEvent.shiftKey) {
      keyboardEvent.preventDefault()
      if (canUndoFlowchartChange) onFlowchartUndo()
      return
    }
    if (isCommandKey && (pressedKey === 'y' || (pressedKey === 'z' && keyboardEvent.shiftKey))) {
      keyboardEvent.preventDefault()
      if (canRedoFlowchartChange) onFlowchartRedo()
    }
  }

  const drawingHintText =
    arrowBeingDrawn !== null
      ? arrowBeingDrawn.fromFlowchartBoxId === null
        ? 'Arrow: click a box, then the box it points to. Esc stops.'
        : 'Arrow: now click the box it points to. Esc stops.'
      : pickedFlowchartItem === null
        ? 'Click a box or an arrow to pick it. Double-click to type on it.'
        : 'Double-click to type on it. The trash icon or Delete removes it.'

  const wordsFieldFlowchartArrow = wordsFieldItem?.flowchartItem.pickedItemKind === 'arrow' ? flowchart.flowchartArrows[wordsFieldItem.flowchartItem.flowchartArrowIndex] : undefined
  const isWordsFieldArrowFromChoice =
    wordsFieldFlowchartArrow !== undefined &&
    flowchart.flowchartBoxes.find((flowchartBox) => flowchartBox.flowchartBoxId === wordsFieldFlowchartArrow.fromFlowchartBoxId)?.flowchartBoxShapeKind === 'choice'
  const isUndoNoticeShown = undoNotice !== null && undoNotice.mermaidDiagramSourceAfterDelete === mermaidDiagramSource

  return (
    <div ref={drawingEditorRootRef} className="flex min-h-0 flex-1 flex-col" onKeyDown={handleEditorKeyDown}>
      <div className="flex items-center gap-1.5" role="toolbar" aria-label="Diagram tools">
        <div className="relative">
          <button
            type="button"
            data-papeliz-flowchart-kind-list-button=""
            aria-haspopup="menu"
            aria-expanded={openFlowchartKindList === 'shape'}
            onClick={() => {
              setShapeListAction('add-after')
              setArrowBeingDrawn(null)
              setOpenFlowchartKindList(openFlowchartKindList === 'shape' ? null : 'shape')
            }}
            className={papelizFlowchartToolButtonClassName}
          >
            <RectangleHorizontal className="size-4" aria-hidden="true" />
            Shape
            <ChevronDown className="-mr-1 size-3.5 opacity-60" aria-hidden="true" />
          </button>
          {openFlowchartKindList === 'shape' && (
            <PapelizFlowchartKindList
              kindListLabel="Shapes"
              kindListItems={papelizFlowchartShapeListItems}
              tickedFlowchartKind={pickedFlowchartBox !== undefined && shapeListAction === 'change' ? pickedFlowchartBox.flowchartBoxShapeKind : null}
              kindListHeader={
                pickedFlowchartBox !== undefined && (
                  <div role="radiogroup" aria-label="What a shape does" className="mx-1 mt-1 mb-1.5 grid grid-cols-2 rounded-full bg-papeliz-surface-gray p-0.5 text-[13px] font-medium">
                    {(['add-after', 'change'] as const).map((listAction) => (
                      <button
                        key={listAction}
                        type="button"
                        role="radio"
                        aria-checked={shapeListAction === listAction}
                        onClick={() => setShapeListAction(listAction)}
                        className="h-7 truncate rounded-full px-2 text-papeliz-ink-muted aria-checked:bg-papeliz-surface aria-checked:text-papeliz-ink aria-checked:shadow-[0_1px_2px_rgb(16_24_40/0.12)]"
                      >
                        {listAction === 'add-after' ? 'Add After' : 'Change'}
                      </button>
                    ))}
                  </div>
                )
              }
              onFlowchartKindPick={pickShapeKind}
              onKindListClose={() => setOpenFlowchartKindList(null)}
            />
          )}
        </div>
        <div className="relative">
          <button
            type="button"
            data-papeliz-flowchart-kind-list-button=""
            aria-haspopup="menu"
            aria-expanded={openFlowchartKindList === 'arrow'}
            aria-pressed={arrowBeingDrawn !== null && openFlowchartKindList !== 'arrow' ? true : undefined}
            onClick={() => {
              setArrowBeingDrawn(null)
              setOpenFlowchartKindList(openFlowchartKindList === 'arrow' ? null : 'arrow')
            }}
            className={papelizFlowchartToolButtonClassName}
          >
            <ArrowUpRight className="size-4" aria-hidden="true" />
            Arrow
            <ChevronDown className="-mr-1 size-3.5 opacity-60" aria-hidden="true" />
          </button>
          {openFlowchartKindList === 'arrow' && (
            <PapelizFlowchartKindList
              kindListLabel="Arrows"
              kindListItems={papelizFlowchartArrowListItems}
              tickedFlowchartKind={pickedFlowchartArrow === undefined ? null : pickedFlowchartArrow.flowchartArrowKind}
              onFlowchartKindPick={pickArrowKind}
              onKindListClose={() => setOpenFlowchartKindList(null)}
            />
          )}
        </div>
        <span className="flex-1" />
        <button
          ref={undoToolbarButtonRef}
          type="button"
          aria-label="Undo"
          title="Undo"
          disabled={!canUndoFlowchartChange}
          onClick={(clickEvent) => {
            onFlowchartUndo()
            if (
              shouldRestorePapelizFlowchartCanvasFocus({
                wasHistoryButtonClickedByPointer: clickEvent.detail !== 0,
                isActivatedHistoryButtonNowDisabled: false,
                isActiveElementInsideEditor: true,
                isActiveElementTheDisabledHistoryButton: false,
              })
            ) {
              activatedHistoryToolbarButtonRef.current = null
              focusDrawingCanvas()
              return
            }
            activatedHistoryToolbarButtonRef.current = 'undo'
          }}
          className={papelizFlowchartIconToolButtonClassName}
        >
          <Undo2 className="size-4" aria-hidden="true" />
        </button>
        <button
          ref={redoToolbarButtonRef}
          type="button"
          aria-label="Redo"
          title="Redo"
          disabled={!canRedoFlowchartChange}
          onClick={(clickEvent) => {
            onFlowchartRedo()
            if (
              shouldRestorePapelizFlowchartCanvasFocus({
                wasHistoryButtonClickedByPointer: clickEvent.detail !== 0,
                isActivatedHistoryButtonNowDisabled: false,
                isActiveElementInsideEditor: true,
                isActiveElementTheDisabledHistoryButton: false,
              })
            ) {
              activatedHistoryToolbarButtonRef.current = null
              focusDrawingCanvas()
              return
            }
            activatedHistoryToolbarButtonRef.current = 'redo'
          }}
          className={papelizFlowchartIconToolButtonClassName}
        >
          <Redo2 className="size-4" aria-hidden="true" />
        </button>
        <button
          type="button"
          aria-label="Delete"
          title="Delete"
          disabled={pickedFlowchartItem === null}
          onClick={askToDeletePicked}
          className={joinPapelizClassNames(
            papelizFlowchartIconToolButtonClassName,
            'enabled:hover:border-papeliz-diff-removed-ink/30 enabled:hover:bg-papeliz-diff-removed enabled:hover:text-papeliz-diff-removed-ink',
          )}
        >
          <Trash2 className="size-4" aria-hidden="true" />
        </button>
      </div>
      <p className="mt-2 mb-0 truncate text-[12.5px] text-papeliz-ink-subtle" aria-live="polite">
        {drawingHintText}
      </p>
      <div className="relative mt-2 flex min-h-0 flex-1 flex-col">
        <div
          ref={drawingCanvasRef}
          role="region"
          aria-label="Drawing"
          tabIndex={0}
          data-papeliz-flowchart-drawing-canvas=""
          data-papeliz-flowchart-arrow-drawing={arrowBeingDrawn === null ? undefined : 'true'}
          onClick={(clickEvent) => {
            const clickedFlowchartItem = findFlowchartItemUnder(clickEvent.target)
            if (arrowBeingDrawn !== null) {
              if (clickedFlowchartItem?.pickedItemKind === 'box') finishArrowAt(clickedFlowchartItem.flowchartBoxId)
              return
            }
            if (!isSameFlowchartItem(clickedFlowchartItem, pickedFlowchartItem)) setPickedFlowchartItem(clickedFlowchartItem)
          }}
          onDoubleClick={(doubleClickEvent) => {
            if (arrowBeingDrawn !== null) return
            const doubleClickedFlowchartItem = findFlowchartItemUnder(doubleClickEvent.target)
            if (doubleClickedFlowchartItem !== null) openWordsFieldFor(doubleClickedFlowchartItem)
          }}
          className="papeliz-flowchart-drawing-canvas relative min-h-[240px] flex-1 overflow-auto rounded-2xl border border-papeliz-line bg-papeliz-surface p-4 outline-none focus-visible:border-papeliz-blue md:min-h-[360px]"
        >
          <div ref={drawingHostRef} className="papeliz-mermaid-diagram" />
          {wordsFieldItem !== null && overlayItemPlace !== null && (
            <PapelizFlowchartWordsField
              key={JSON.stringify(wordsFieldItem.flowchartItem)}
              wordsFieldLabel={wordsFieldItem.flowchartItem.pickedItemKind === 'box' ? 'Words in the box' : 'Words on the arrow'}
              wordsFieldStartWords={wordsFieldItem.wordsFieldStartWords}
              wordsFieldPlace={overlayItemPlace}
              offeredWords={isWordsFieldArrowFromChoice ? ['Yes', 'No'] : []}
              onWordsKeep={keepTypedWords}
              onWordsLeave={() => {
                setWordsFieldItem(null)
                focusDrawingCanvas()
              }}
            />
          )}
          {deleteQuestionItem !== null && wordsFieldItem === null && overlayItemPlace !== null && (
            <PapelizFlowchartDeleteQuestion
              deleteQuestionWords={describeFlowchartDeleteQuestion(flowchart, deleteQuestionItem)}
              deleteQuestionPlace={overlayItemPlace}
              onDeleteKeep={() => {
                setDeleteQuestionItem(null)
                focusDrawingCanvas()
              }}
              onDeleteConfirm={deleteAskedItem}
            />
          )}
        </div>
        {isUndoNoticeShown && (
          <div
            role="status"
            className="papeliz-pop-enter absolute bottom-3 left-1/2 z-20 flex -translate-x-1/2 items-center gap-3.5 rounded-xl bg-papeliz-ink py-2 pr-2 pl-3.5 text-[13.5px] whitespace-nowrap text-papeliz-surface shadow-papeliz-pop"
          >
            {undoNotice.undoNoticeText}
            <button
              type="button"
              onClick={() => {
                setUndoNotice(null)
                onFlowchartUndo()
                focusDrawingCanvas()
              }}
              className="h-7 rounded-lg px-2 font-semibold text-papeliz-blue-line hover:bg-papeliz-surface/10"
            >
              Undo
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
