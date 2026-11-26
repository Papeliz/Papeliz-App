import { ChevronRight } from 'lucide-react'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import {
  findPapelizPopoverMenuItemIndexAfterKey,
  listPapelizPopoverMenuFocusableItemIndexes,
  PapelizPopoverMenuItemButton,
  pressPapelizPopoverMenuItem,
  type PapelizPopoverMenuItem,
} from './papeliz-popover-menu'

// A menu's turned-off item: the arrow keys, Home and End pass over it, a press does nothing, and it is
// marked aria-disabled. A menu with none moves exactly as before.

function makeTestPopoverMenuItem(menuItemLabel: string, isMenuItemDisabled?: boolean): PapelizPopoverMenuItem {
  return { menuItemKey: menuItemLabel, menuItemLabel, isMenuItemDisabled, onMenuItemSelect: vi.fn() }
}

const noteTabMenuItems = [makeTestPopoverMenuItem('Close'), makeTestPopoverMenuItem('Close Others', true), makeTestPopoverMenuItem('Close All')]

describe('a turned-off menu item', () => {
  it('is never focused: not first, and not by the arrow keys, Home or End', () => {
    expect(listPapelizPopoverMenuFocusableItemIndexes(noteTabMenuItems)).toEqual([0, 2])
    expect(findPapelizPopoverMenuItemIndexAfterKey(noteTabMenuItems, 0, 'ArrowDown')).toBe(2)
    expect(findPapelizPopoverMenuItemIndexAfterKey(noteTabMenuItems, 2, 'ArrowDown')).toBe(0)
    expect(findPapelizPopoverMenuItemIndexAfterKey(noteTabMenuItems, 2, 'ArrowUp')).toBe(0)
    expect(findPapelizPopoverMenuItemIndexAfterKey(noteTabMenuItems, 0, 'ArrowUp')).toBe(2)
    expect(findPapelizPopoverMenuItemIndexAfterKey(noteTabMenuItems, 2, 'Home')).toBe(0)
    expect(findPapelizPopoverMenuItemIndexAfterKey(noteTabMenuItems, 0, 'End')).toBe(2)
    // Focus left on the turned-off item (a click puts it there) moves on to the first one.
    expect(findPapelizPopoverMenuItemIndexAfterKey(noteTabMenuItems, 1, 'ArrowDown')).toBe(0)
  })

  it('does nothing when pressed, and leaves the menu open', () => {
    const closePopoverMenu = vi.fn()
    const closeOthersMenuItem = noteTabMenuItems[1]!
    pressPapelizPopoverMenuItem(closeOthersMenuItem, closePopoverMenu)
    expect(closePopoverMenu).not.toHaveBeenCalled()
    expect(closeOthersMenuItem.onMenuItemSelect).not.toHaveBeenCalled()
  })

  it('is marked aria-disabled, and greyed out', () => {
    const renderMenuItemButton = (menuItem: PapelizPopoverMenuItem) =>
      renderToStaticMarkup(
        createElement(PapelizPopoverMenuItemButton, { menuItem, setMenuItemButtonElement: () => undefined, onMenuItemButtonClick: () => undefined }),
      )
    const closeOthersMarkup = renderMenuItemButton(noteTabMenuItems[1]!)
    expect(closeOthersMarkup).toContain('role="menuitem"')
    expect(closeOthersMarkup).toContain('aria-disabled="true"')
    expect(closeOthersMarkup).toContain('opacity-60')
    const closeMarkup = renderMenuItemButton(noteTabMenuItems[0]!)
    expect(closeMarkup).not.toContain('aria-disabled')
    expect(closeMarkup).not.toContain('opacity-60')
  })
})

describe('a menu with no turned-off item', () => {
  const fileListNewMenuItems = [makeTestPopoverMenuItem('New Note'), makeTestPopoverMenuItem('New Folder'), makeTestPopoverMenuItem('Paste')]

  it('moves focus through every item, wrapping at the ends', () => {
    expect(findPapelizPopoverMenuItemIndexAfterKey(fileListNewMenuItems, 0, 'ArrowDown')).toBe(1)
    expect(findPapelizPopoverMenuItemIndexAfterKey(fileListNewMenuItems, 2, 'ArrowDown')).toBe(0)
    expect(findPapelizPopoverMenuItemIndexAfterKey(fileListNewMenuItems, 0, 'ArrowUp')).toBe(2)
    expect(findPapelizPopoverMenuItemIndexAfterKey(fileListNewMenuItems, 1, 'Home')).toBe(0)
    expect(findPapelizPopoverMenuItemIndexAfterKey(fileListNewMenuItems, 1, 'End')).toBe(2)
    expect(findPapelizPopoverMenuItemIndexAfterKey(fileListNewMenuItems, 1, 'Enter')).toBeNull()
  })

  it('closes the menu, then runs the item, when one is pressed', () => {
    const menuEventOrder: string[] = []
    const newNoteMenuItem = { ...fileListNewMenuItems[0]!, onMenuItemSelect: () => menuEventOrder.push('item ran') }
    pressPapelizPopoverMenuItem(newNoteMenuItem, () => menuEventOrder.push('menu closed'))
    expect(menuEventOrder).toEqual(['menu closed', 'item ran'])
  })
})

describe('a menu item that opens more rows in the menu', () => {
  const renderMenuItemButton = (menuItem: PapelizPopoverMenuItem) =>
    renderToStaticMarkup(createElement(PapelizPopoverMenuItemButton, { menuItem, setMenuItemButtonElement: () => undefined, onMenuItemButtonClick: () => undefined }))

  it('runs without closing the menu when it keeps the menu open', () => {
    const closePopoverMenu = vi.fn()
    const notesGroupMenuItem = { ...makeTestPopoverMenuItem('Notes'), isMenuItemKeepingMenuOpen: true }
    pressPapelizPopoverMenuItem(notesGroupMenuItem, closePopoverMenu)
    expect(closePopoverMenu).not.toHaveBeenCalled()
    expect(notesGroupMenuItem.onMenuItemSelect).toHaveBeenCalledOnce()
  })

  it('shows its count, then its end icon, and the amber mark before the count only when marked', () => {
    const notesGroupMenuItem: PapelizPopoverMenuItem = { ...makeTestPopoverMenuItem('Notes'), menuItemTrailingText: '11', MenuItemEndIcon: ChevronRight }
    const plainMarkup = renderMenuItemButton(notesGroupMenuItem)
    expect(plainMarkup).toMatch(/>Notes<\/span><span class="[^"]*ml-auto[^"]*">11<\/span><svg[^>]*class="[^"]*ml-1[^"]*"/)
    expect(plainMarkup).not.toContain('data-papeliz-popover-menu-item-mark')
    const markedMarkup = renderMenuItemButton({ ...notesGroupMenuItem, isMenuItemMarked: true })
    expect(markedMarkup).toMatch(/>Notes<\/span><span aria-hidden="true" data-papeliz-popover-menu-item-mark="" class="[^"]*ml-auto[^"]*"><\/span><span class="[^"]*pl-2[^"]*">11<\/span>/)
    // A row with no count keeps its end icon at the far end.
    expect(renderMenuItemButton({ ...makeTestPopoverMenuItem('Back'), MenuItemEndIcon: ChevronRight })).toMatch(/<svg[^>]*class="[^"]*ml-auto[^"]*"/)
  })
})

describe('a menu item with a second line', () => {
  it('shows the quieter line under its label, and an item without one stays one line tall', () => {
    const renderMenuItemButton = (menuItem: PapelizPopoverMenuItem) =>
      renderToStaticMarkup(createElement(PapelizPopoverMenuItemButton, { menuItem, setMenuItemButtonElement: () => undefined, onMenuItemButtonClick: () => undefined }))
    const automaticMarkup = renderMenuItemButton({ ...makeTestPopoverMenuItem('Automatic'), isMenuItemChecked: true, menuItemDetailText: 'muse-voice-transcribe-1.0 now' })
    expect(automaticMarkup).toContain('role="menuitemradio"')
    expect(automaticMarkup).toMatch(/>Automatic<\/span><span class="[^"]*text-papeliz-ink-subtle[^"]*">muse-voice-transcribe-1\.0 now<\/span>/)
    expect(automaticMarkup).toContain('min-h-11')
    const plainMarkup = renderMenuItemButton(makeTestPopoverMenuItem('Other Model'))
    expect(plainMarkup).toContain('h-9')
    expect(plainMarkup).not.toContain('min-h-11')
  })
})
