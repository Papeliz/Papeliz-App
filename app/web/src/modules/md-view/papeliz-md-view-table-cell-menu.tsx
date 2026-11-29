import {
  BetweenHorizontalEnd,
  BetweenHorizontalStart,
  BetweenVerticalEnd,
  BetweenVerticalStart,
  Copy,
  TextAlignCenter,
  TextAlignEnd,
  TextAlignStart,
  Trash2,
  type LucideIcon,
} from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { createRoot } from 'react-dom/client'
import { joinPapelizClassNames } from '../ui/papeliz-class-names'
import type { PapelizMdViewTableColumnAlignment } from './papeliz-md-view-table-model'

// A table cell's right-click menu in MD View: rows and columns in and out, a column's alignment,
// Copy Table and Delete Table. The table itself carries no buttons; everything is here. It looks like
// the note's own menu (papeliz-note-context-menu.tsx), and arrow keys move through it.

export type PapelizMdViewTableCellMenuAction =
  | 'insert-row-above'
  | 'insert-row-below'
  | 'insert-column-left'
  | 'insert-column-right'
  | 'align-column-left'
  | 'align-column-center'
  | 'align-column-right'
  | 'copy-table'
  | 'delete-row'
  | 'delete-column'
  | 'delete-table'

export interface PapelizMdViewTableCellMenuRequest {
  menuAnchorLeft: number
  menuAnchorTop: number
  // The header row stays the table's first row: nothing goes above it, and it can't be deleted.
  isHeaderRowCell: boolean
  canDeleteColumn: boolean
  currentColumnAlignment: PapelizMdViewTableColumnAlignment
  onTableCellMenuAction: (tableCellMenuAction: PapelizMdViewTableCellMenuAction) => void
  // After a choice or Esc; `isActionChosen` is false when the menu closed with nothing chosen.
  onTableCellMenuClose: (isActionChosen: boolean) => void
}

const papelizMdViewTableCellMenuViewportMargin = 8

function PapelizMdViewTableCellMenuItem({
  menuItemLabel,
  MenuItemIcon,
  isMenuItemDisabled = false,
  isMenuItemDangerous = false,
  onMenuItemSelect,
}: {
  menuItemLabel: string
  MenuItemIcon: LucideIcon
  isMenuItemDisabled?: boolean
  isMenuItemDangerous?: boolean
  onMenuItemSelect: () => void
}) {
  return (
    <button
      type="button"
      role="menuitem"
      tabIndex={-1}
      disabled={isMenuItemDisabled}
      data-papeliz-table-cell-menu-item=""
      onClick={onMenuItemSelect}
      className={joinPapelizClassNames(
        'flex h-8 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-[13.5px] transition-colors hover:bg-papeliz-hover focus-visible:bg-papeliz-hover focus-visible:outline-none disabled:pointer-events-none disabled:opacity-40',
        isMenuItemDangerous ? 'text-papeliz-diff-removed-ink' : 'text-papeliz-ink',
      )}
    >
      <MenuItemIcon className={joinPapelizClassNames('size-4 flex-none', isMenuItemDangerous ? 'text-papeliz-diff-removed-ink' : 'text-papeliz-ink-muted')} aria-hidden="true" />
      <span className="flex-1">{menuItemLabel}</span>
    </button>
  )
}

function PapelizMdViewTableCellMenuDivider() {
  return <div role="separator" className="mx-1 my-1 h-px bg-papeliz-line" />
}

const papelizMdViewTableColumnAlignmentButtons: ReadonlyArray<{
  tableCellMenuAction: PapelizMdViewTableCellMenuAction
  tableColumnAlignment: Exclude<PapelizMdViewTableColumnAlignment, null>
  alignmentLabel: string
  AlignmentIcon: LucideIcon
}> = [
  { tableCellMenuAction: 'align-column-left', tableColumnAlignment: 'left', alignmentLabel: 'Align Column Left', AlignmentIcon: TextAlignStart },
  { tableCellMenuAction: 'align-column-center', tableColumnAlignment: 'center', alignmentLabel: 'Align Column Center', AlignmentIcon: TextAlignCenter },
  { tableCellMenuAction: 'align-column-right', tableColumnAlignment: 'right', alignmentLabel: 'Align Column Right', AlignmentIcon: TextAlignEnd },
]

function PapelizMdViewTableCellMenu({
  menuAnchorLeft,
  menuAnchorTop,
  isHeaderRowCell,
  canDeleteColumn,
  currentColumnAlignment,
  onTableCellMenuAction,
  onTableCellMenuClose,
}: PapelizMdViewTableCellMenuRequest) {
  const tableCellMenuRef = useRef<HTMLDivElement>(null)
  const [clampedMenuPosition, setClampedMenuPosition] = useState({ menuLeft: menuAnchorLeft, menuTop: menuAnchorTop })
  const onTableCellMenuCloseRef = useRef(onTableCellMenuClose)

  useEffect(() => {
    onTableCellMenuCloseRef.current = onTableCellMenuClose
  })

  useLayoutEffect(() => {
    const tableCellMenuElement = tableCellMenuRef.current
    if (tableCellMenuElement === null) return
    const tableCellMenuRect = tableCellMenuElement.getBoundingClientRect()
    // Below and right of the pointer; left of it near the window's right side, and up only as far as
    // it must near the bottom.
    const menuLeft =
      menuAnchorLeft + tableCellMenuRect.width + papelizMdViewTableCellMenuViewportMargin > window.innerWidth
        ? Math.max(papelizMdViewTableCellMenuViewportMargin, menuAnchorLeft - tableCellMenuRect.width)
        : menuAnchorLeft
    const menuTop = Math.max(
      papelizMdViewTableCellMenuViewportMargin,
      Math.min(menuAnchorTop, window.innerHeight - tableCellMenuRect.height - papelizMdViewTableCellMenuViewportMargin),
    )
    setClampedMenuPosition({ menuLeft, menuTop })
    tableCellMenuElement.querySelector<HTMLButtonElement>('[data-papeliz-table-cell-menu-item]:not(:disabled)')?.focus({ preventScroll: true })
  }, [menuAnchorLeft, menuAnchorTop])

  useEffect(() => {
    const closeOnOutsidePointer = (pointerEvent: PointerEvent) => {
      if (!tableCellMenuRef.current?.contains(pointerEvent.target as Node)) onTableCellMenuCloseRef.current(false)
    }
    const closeOnWindowChange = () => onTableCellMenuCloseRef.current(false)
    const closeOnScrollOutside = (scrollEvent: Event) => {
      if (!tableCellMenuRef.current?.contains(scrollEvent.target as Node)) onTableCellMenuCloseRef.current(false)
    }
    document.addEventListener('pointerdown', closeOnOutsidePointer, true)
    document.addEventListener('scroll', closeOnScrollOutside, true)
    window.addEventListener('blur', closeOnWindowChange)
    window.addEventListener('resize', closeOnWindowChange)
    return () => {
      document.removeEventListener('pointerdown', closeOnOutsidePointer, true)
      document.removeEventListener('scroll', closeOnScrollOutside, true)
      window.removeEventListener('blur', closeOnWindowChange)
      window.removeEventListener('resize', closeOnWindowChange)
    }
  }, [])

  const chooseAction = (tableCellMenuAction: PapelizMdViewTableCellMenuAction) => () => {
    onTableCellMenuClose(true)
    onTableCellMenuAction(tableCellMenuAction)
  }

  const moveMenuFocus = (keyboardEvent: KeyboardEvent<HTMLDivElement>) => {
    const tableCellMenuButtons = [...(tableCellMenuRef.current?.querySelectorAll<HTMLButtonElement>('[data-papeliz-table-cell-menu-item]:not(:disabled)') ?? [])]
    const focusedButtonIndex = tableCellMenuButtons.findIndex((tableCellMenuButton) => tableCellMenuButton === document.activeElement)
    let nextButtonIndex: number | null = null
    if (keyboardEvent.key === 'ArrowDown' || keyboardEvent.key === 'ArrowRight') nextButtonIndex = (focusedButtonIndex + 1) % tableCellMenuButtons.length
    if (keyboardEvent.key === 'ArrowUp' || keyboardEvent.key === 'ArrowLeft') {
      nextButtonIndex = (Math.max(focusedButtonIndex, 0) - 1 + tableCellMenuButtons.length) % tableCellMenuButtons.length
    }
    if (keyboardEvent.key === 'Home') nextButtonIndex = 0
    if (keyboardEvent.key === 'End') nextButtonIndex = tableCellMenuButtons.length - 1
    if (nextButtonIndex !== null) {
      keyboardEvent.preventDefault()
      tableCellMenuButtons[nextButtonIndex]?.focus()
      return
    }
    if (keyboardEvent.key === 'Escape' || keyboardEvent.key === 'Tab') {
      keyboardEvent.preventDefault()
      keyboardEvent.stopPropagation()
      onTableCellMenuClose(false)
    }
  }

  return (
    <div
      ref={tableCellMenuRef}
      role="menu"
      aria-label="Table actions"
      tabIndex={-1}
      data-papeliz-table-cell-menu=""
      onKeyDown={moveMenuFocus}
      onContextMenu={(contextMenuEvent) => contextMenuEvent.preventDefault()}
      className="papeliz-pop-enter fixed z-50 max-h-[calc(100dvh-16px)] w-[248px] overflow-y-auto overscroll-contain rounded-2xl border border-papeliz-line bg-papeliz-surface p-1.5 shadow-papeliz-pop outline-none [scrollbar-width:thin]"
      style={{ left: clampedMenuPosition.menuLeft, top: clampedMenuPosition.menuTop }}
    >
      <PapelizMdViewTableCellMenuItem
        menuItemLabel="Insert Row Above"
        MenuItemIcon={BetweenHorizontalStart}
        isMenuItemDisabled={isHeaderRowCell}
        onMenuItemSelect={chooseAction('insert-row-above')}
      />
      <PapelizMdViewTableCellMenuItem menuItemLabel="Insert Row Below" MenuItemIcon={BetweenHorizontalEnd} onMenuItemSelect={chooseAction('insert-row-below')} />
      <PapelizMdViewTableCellMenuItem menuItemLabel="Insert Column Left" MenuItemIcon={BetweenVerticalStart} onMenuItemSelect={chooseAction('insert-column-left')} />
      <PapelizMdViewTableCellMenuItem menuItemLabel="Insert Column Right" MenuItemIcon={BetweenVerticalEnd} onMenuItemSelect={chooseAction('insert-column-right')} />
      <PapelizMdViewTableCellMenuDivider />
      <div role="group" aria-label="Align Column" className="flex items-center gap-1 px-1.5 py-0.5">
        <span className="flex-1 text-[13.5px] text-papeliz-ink-muted">Align Column</span>
        {papelizMdViewTableColumnAlignmentButtons.map(({ tableCellMenuAction, tableColumnAlignment, alignmentLabel, AlignmentIcon }) => {
          const isAlignmentCurrent = (currentColumnAlignment ?? 'left') === tableColumnAlignment
          return (
            <button
              key={tableCellMenuAction}
              type="button"
              role="menuitemradio"
              aria-checked={isAlignmentCurrent}
              aria-label={alignmentLabel}
              title={alignmentLabel}
              tabIndex={-1}
              data-papeliz-table-cell-menu-item=""
              onClick={chooseAction(tableCellMenuAction)}
              className={joinPapelizClassNames(
                'grid size-8 place-items-center rounded-lg transition-colors focus-visible:outline-none',
                isAlignmentCurrent ? 'bg-papeliz-blue-soft text-papeliz-blue' : 'text-papeliz-ink-muted hover:bg-papeliz-hover focus-visible:bg-papeliz-hover',
              )}
            >
              <AlignmentIcon className="size-4" aria-hidden="true" />
            </button>
          )
        })}
      </div>
      <PapelizMdViewTableCellMenuDivider />
      <PapelizMdViewTableCellMenuItem menuItemLabel="Copy Table" MenuItemIcon={Copy} onMenuItemSelect={chooseAction('copy-table')} />
      <PapelizMdViewTableCellMenuDivider />
      <PapelizMdViewTableCellMenuItem menuItemLabel="Delete Row" MenuItemIcon={Trash2} isMenuItemDisabled={isHeaderRowCell} onMenuItemSelect={chooseAction('delete-row')} />
      <PapelizMdViewTableCellMenuItem menuItemLabel="Delete Column" MenuItemIcon={Trash2} isMenuItemDisabled={!canDeleteColumn} onMenuItemSelect={chooseAction('delete-column')} />
      <PapelizMdViewTableCellMenuItem menuItemLabel="Delete Table" MenuItemIcon={Trash2} isMenuItemDangerous onMenuItemSelect={chooseAction('delete-table')} />
    </div>
  )
}

let closeOpenPapelizMdViewTableCellMenu: ((isActionChosen: boolean) => void) | null = null

// Opens the menu over the page; a second right-click replaces the first menu.
export function openPapelizMdViewTableCellMenu(tableCellMenuRequest: PapelizMdViewTableCellMenuRequest): () => void {
  closeOpenPapelizMdViewTableCellMenu?.(false)
  const tableCellMenuHostElement = document.createElement('div')
  document.body.append(tableCellMenuHostElement)
  const tableCellMenuRoot = createRoot(tableCellMenuHostElement)
  let isTableCellMenuClosed = false
  const closeTableCellMenu = (isActionChosen: boolean) => {
    if (isTableCellMenuClosed) return
    isTableCellMenuClosed = true
    if (closeOpenPapelizMdViewTableCellMenu === closeTableCellMenu) closeOpenPapelizMdViewTableCellMenu = null
    // Unmounted after the event that closed it, never during a React render.
    queueMicrotask(() => {
      tableCellMenuRoot.unmount()
      tableCellMenuHostElement.remove()
    })
    tableCellMenuRequest.onTableCellMenuClose(isActionChosen)
  }
  closeOpenPapelizMdViewTableCellMenu = closeTableCellMenu
  tableCellMenuRoot.render(<PapelizMdViewTableCellMenu {...tableCellMenuRequest} onTableCellMenuClose={closeTableCellMenu} />)
  // Closes it from outside with nothing chosen, as Esc would.
  return () => closeTableCellMenu(false)
}
