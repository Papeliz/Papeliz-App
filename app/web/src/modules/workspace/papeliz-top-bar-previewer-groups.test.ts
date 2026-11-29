import { describe, expect, it, vi } from 'vitest'
import type { PapelizPopoverMenuItem } from '../ui/papeliz-popover-menu'
import {
  countPapelizPreviewerSectionStates,
  findPapelizPreviewerGroupHoldingState,
  gatherPapelizPreviewerGroupsIntoSections,
  splitPapelizPreviewerMenuItemsIntoGroups,
} from './papeliz-top-bar-previewer-groups'

// The top bar's previewer lists its sections first, then a section's groups, then a group's states. Each previewer's flat list marks a group's start with its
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
      ['Workspace · Notes', 12],
      ['Workspace · File List', 5],
      ['AI Assistant · Chat', 6],
      ['Notices · Toasts', 3],
      ['Workspace · Window', 1],
    ])
    expect(summarizePreviewerGroups(vaultStates)).toEqual([
      ['Workspace', 'Notes', 12],
      ['Workspace', 'File List', 5],
      ['AI Assistant', 'Chat', 6],
      ['Notices', 'Toasts', 3],
      ['Workspace', 'Window', 1],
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
    const [notesGroup] = splitPapelizPreviewerMenuItemsIntoGroups(makeFlatPreviewerList([['Workspace · Notes', 2]]))
    expect(notesGroup?.previewerGroupHeading).toBe('Workspace · Notes')
    expect(notesGroup?.previewerGroupMenuItems.map((previewerStateMenuItem) => previewerStateMenuItem.menuItemGroupHeading)).toEqual([undefined, undefined])
    expect(notesGroup?.previewerGroupMenuItems.map((previewerStateMenuItem) => previewerStateMenuItem.menuItemLabel)).toEqual([
      'Workspace · Notes state 1',
      'Workspace · Notes state 2',
    ])
  })

  it('leaves out states before the first heading, and makes nothing of an empty list', () => {
    const headlessState: PapelizPopoverMenuItem = { menuItemKey: 'loose', menuItemLabel: 'Loose', onMenuItemSelect: vi.fn() }
    expect(summarizePreviewerGroups([headlessState, ...makeFlatPreviewerList([['Workspace · Window', 2]])])).toEqual([['Workspace', 'Window', 2]])
    expect(splitPapelizPreviewerMenuItemsIntoGroups([])).toEqual([])
  })
})

describe('finding the group that holds the state', () => {
  it('is the group whose state is checked, or none while nothing is held', () => {
    const heldGroups = splitPapelizPreviewerMenuItemsIntoGroups(
      makeFlatPreviewerList(
        [
          ['Workspace · Notes', 3],
          ['Workspace · Toasts', 3],
        ],
        'Workspace · Toasts state 2',
      ),
    )
    expect(findPapelizPreviewerGroupHoldingState(heldGroups)?.previewerGroupName).toBe('Toasts')
    expect(findPapelizPreviewerGroupHoldingState(splitPapelizPreviewerMenuItemsIntoGroups(makeFlatPreviewerList([['Workspace · Notes', 3]])))).toBeNull()
  })
})

describe('gathering the groups into their sections', () => {
  const summarizePreviewerSections = (previewerMenuItems: PapelizPopoverMenuItem[]) =>
    gatherPapelizPreviewerGroupsIntoSections(splitPapelizPreviewerMenuItemsIntoGroups(previewerMenuItems)).map((previewerSection) => [
      previewerSection.previewerSectionName,
      previewerSection.previewerSectionGroups.map((previewerGroup) => previewerGroup.previewerGroupName),
      countPapelizPreviewerSectionStates(previewerSection),
    ])

  it('puts the sections in the menu’s order, whatever order the groups come in', () => {
    const listedStates = makeFlatPreviewerList([
      ['Updates · New Version', 2],
      ['Workspace · Notes', 12],
      ['Templates · Gallery', 6],
      ['Start · Folders', 5],
      ['Notices · Toasts', 3],
      ['Stand-in Sync', 9],
      ['Sync · Signing In', 3],
      ['AI Assistant · Chat', 6],
      ['Synced Vaults · Account', 4],
    ])
    expect(summarizePreviewerSections(listedStates)).toEqual([
      ['Start Screen', ['Folders'], 5],
      ['Workspace', ['Notes'], 12],
      ['Notices', ['Toasts'], 3],
      ['AI Assistant', ['Chat'], 6],
      ['Settings', ['Sync'], 3],
      ['Templates', ['Gallery'], 6],
      ['Synced Vaults', ['Account'], 4],
      ['Stand-in Sync', ['Stand-in Sync'], 9],
      ['Updates', ['New Version'], 2],
    ])
  })

  it('keeps a section’s groups in the order they were listed, and counts every state across them', () => {
    const workspaceStates = makeFlatPreviewerList([
      ['Workspace · Notes', 12],
      ['Workspace · Save Clash', 2],
      ['AI Assistant · Chat', 6],
      ['Workspace · File List', 5],
    ])
    expect(summarizePreviewerSections(workspaceStates)).toEqual([
      ['Workspace', ['Notes', 'Save Clash', 'File List'], 19],
      ['AI Assistant', ['Chat'], 6],
    ])
  })

  it('lists a section it doesn’t know last, and makes nothing of no groups', () => {
    expect(summarizePreviewerSections(makeFlatPreviewerList([['Elsewhere · Odd', 1], ['Workspace · Notes', 2]]))).toEqual([
      ['Workspace', ['Notes'], 2],
      ['Elsewhere', ['Odd'], 1],
    ])
    expect(gatherPapelizPreviewerGroupsIntoSections([])).toEqual([])
  })
})
