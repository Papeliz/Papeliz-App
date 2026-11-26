import { describe, expect, it, vi } from 'vitest'
import type { PapelizPopoverMenuItem } from '../ui/papeliz-popover-menu'
import { findPapelizPreviewerGroupHoldingState, splitPapelizPreviewerMenuItemsIntoGroups } from './papeliz-top-bar-previewer-groups'

// The top bar's previewer lists a screen's groups first. Each previewer's flat list marks a group's start with its
// heading on its first state; the helper splits it there, names each group's row and section, and counts its states.

// A flat list in the previewers' shape: for each heading, that many states, the first carrying the heading.
function makeFlatPreviewerList(statesPerHeading: ReadonlyArray<[string, number]>, checkedStateLabel?: string): PapelizPopoverMenuItem[] {
  return statesPerHeading.flatMap(([previewerGroupHeading, stateCount]) =>
    Array.from({ length: stateCount }, (_, stateIndex): PapelizPopoverMenuItem => {
      const menuItemLabel = `${previewerGroupHeading} state ${stateIndex + 1}`
      return {
        menuItemKey: menuItemLabel,
        menuItemLabel,
        menuItemGroupHeading: stateIndex === 0 ? previewerGroupHeading : undefined,
        isMenuItemChecked: menuItemLabel === checkedStateLabel,
        onMenuItemSelect: vi.fn(),
      }
    }),
  )
}

const summarizePreviewerGroups = (previewerMenuItems: PapelizPopoverMenuItem[]) =>
  splitPapelizPreviewerMenuItemsIntoGroups(previewerMenuItems).map((previewerGroup) => [
    previewerGroup.previewerSectionName,
    previewerGroup.previewerGroupName,
    previewerGroup.previewerGroupMenuItems.length,
  ])

describe('splitting a previewer list into its groups', () => {
  it('names a vault’s groups by their headings and counts their states', () => {
    const vaultStates = makeFlatPreviewerList([
      ['Vault · Notes', 11],
      ['Vault · File List', 3],
      ['Vault · Assistant', 6],
      ['Vault · Toasts', 3],
      ['Vault · Window', 2],
    ])
    expect(summarizePreviewerGroups(vaultStates)).toEqual([
      ['Vault', 'Notes', 11],
      ['Vault', 'File List', 3],
      ['Vault', 'Assistant', 6],
      ['Vault', 'Toasts', 3],
      ['Vault', 'Window', 2],
    ])
  })

  it('shows Start as Start Screen, and the gear’s Sync page states as Sync under Settings', () => {
    const startScreenStates = makeFlatPreviewerList([
      ['Start · Folders', 5],
      ['Start · Recent Vaults', 6],
      ['Start · Hidden Vaults', 7],
      ['Templates · Gallery', 6],
      ['Synced Vaults · Signing In', 7],
      ['Sync · Signing In', 3],
    ])
    expect(summarizePreviewerGroups(startScreenStates)).toEqual([
      ['Start Screen', 'Folders', 5],
      ['Start Screen', 'Recent Vaults', 6],
      ['Start Screen', 'Hidden Vaults', 7],
      ['Templates', 'Gallery', 6],
      ['Synced Vaults', 'Signing In', 7],
      ['Settings', 'Sync', 3],
    ])
  })

  it('keeps each group’s heading for its opened list, and takes the heading off its first state', () => {
    const [notesGroup] = splitPapelizPreviewerMenuItemsIntoGroups(makeFlatPreviewerList([['Vault · Notes', 2]]))
    expect(notesGroup?.previewerGroupHeading).toBe('Vault · Notes')
    expect(notesGroup?.previewerGroupMenuItems.map((previewerStateMenuItem) => previewerStateMenuItem.menuItemGroupHeading)).toEqual([undefined, undefined])
    expect(notesGroup?.previewerGroupMenuItems.map((previewerStateMenuItem) => previewerStateMenuItem.menuItemLabel)).toEqual([
      'Vault · Notes state 1',
      'Vault · Notes state 2',
    ])
  })

  it('leaves out states before the first heading, and makes nothing of an empty list', () => {
    const headlessState: PapelizPopoverMenuItem = { menuItemKey: 'loose', menuItemLabel: 'Loose', onMenuItemSelect: vi.fn() }
    expect(summarizePreviewerGroups([headlessState, ...makeFlatPreviewerList([['Vault · Window', 2]])])).toEqual([['Vault', 'Window', 2]])
    expect(splitPapelizPreviewerMenuItemsIntoGroups([])).toEqual([])
  })
})

describe('finding the group that holds the state', () => {
  it('is the group whose state is checked, or none while nothing is held', () => {
    const heldGroups = splitPapelizPreviewerMenuItemsIntoGroups(
      makeFlatPreviewerList(
        [
          ['Vault · Notes', 3],
          ['Vault · Toasts', 3],
        ],
        'Vault · Toasts state 2',
      ),
    )
    expect(findPapelizPreviewerGroupHoldingState(heldGroups)?.previewerGroupName).toBe('Toasts')
    expect(findPapelizPreviewerGroupHoldingState(splitPapelizPreviewerMenuItemsIntoGroups(makeFlatPreviewerList([['Vault · Notes', 3]])))).toBeNull()
  })
})
