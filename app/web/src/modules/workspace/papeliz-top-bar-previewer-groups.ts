import type { PapelizPopoverMenuItem } from '../ui/papeliz-popover-menu'

// One group of the previewer's states, as the top bar's previewer button lists it: under its section's
// heading on the first level, a row with its name and how many states it holds; opened, its heading over its
// states.
export interface PapelizTopBarPreviewerGroup {
  // As written over the group's states, and as its first state names it ("Vault · Notes").
  previewerGroupHeading: string
  // The heading the group's row sits under on the first level ("Vault", "Start Screen", "Settings").
  previewerSectionName: string
  // The group's row on the first level ("Notes").
  previewerGroupName: string
  previewerGroupMenuItems: PapelizPopoverMenuItem[]
}

// Sections whose shortened heading reads better in full on the first level.
const papelizPreviewerSectionNamesByHeadingStart: Readonly<Record<string, string>> = {
  Start: 'Start Screen',
}

// Groups that sit somewhere other than their heading says: the gear's Sync page states are listed under
// Settings, as the gear's Sync row.
const papelizPreviewerGroupPlacesByHeading: Readonly<Record<string, Pick<PapelizTopBarPreviewerGroup, 'previewerSectionName' | 'previewerGroupName'>>> = {
  'Sync · Signing In': { previewerSectionName: 'Settings', previewerGroupName: 'Sync' },
}

const papelizPreviewerHeadingSeparator = ' · '

// Where a group's heading puts it: "Templates · Gallery" is the row Gallery under Templates; a heading with no
// separator is both.
function placePapelizPreviewerGroup(previewerGroupHeading: string): Pick<PapelizTopBarPreviewerGroup, 'previewerSectionName' | 'previewerGroupName'> {
  const placeByHeading = papelizPreviewerGroupPlacesByHeading[previewerGroupHeading]
  if (placeByHeading !== undefined) return placeByHeading
  const separatorIndex = previewerGroupHeading.indexOf(papelizPreviewerHeadingSeparator)
  if (separatorIndex === -1) return { previewerSectionName: previewerGroupHeading, previewerGroupName: previewerGroupHeading }
  const headingStart = previewerGroupHeading.slice(0, separatorIndex)
  return {
    previewerSectionName: papelizPreviewerSectionNamesByHeadingStart[headingStart] ?? headingStart,
    previewerGroupName: previewerGroupHeading.slice(separatorIndex + papelizPreviewerHeadingSeparator.length),
  }
}

// Splits a previewer's flat list, where each group's first state carries the group's heading
// (`menuItemGroupHeading`), into its groups, in order. Each state keeps its own row, without the heading, which
// the opened group shows above them. States before the first heading belong to no group and are left out.
export function splitPapelizPreviewerMenuItemsIntoGroups(previewerMenuItems: readonly PapelizPopoverMenuItem[]): PapelizTopBarPreviewerGroup[] {
  const previewerGroups: PapelizTopBarPreviewerGroup[] = []
  for (const previewerMenuItem of previewerMenuItems) {
    const { menuItemGroupHeading, ...previewerStateMenuItem } = previewerMenuItem
    if (menuItemGroupHeading !== undefined) {
      previewerGroups.push({ previewerGroupHeading: menuItemGroupHeading, ...placePapelizPreviewerGroup(menuItemGroupHeading), previewerGroupMenuItems: [] })
    }
    previewerGroups.at(-1)?.previewerGroupMenuItems.push(previewerStateMenuItem)
  }
  return previewerGroups
}

// The group whose state is held now (its row checked), or null when none is.
export function findPapelizPreviewerGroupHoldingState(previewerGroups: readonly PapelizTopBarPreviewerGroup[]): PapelizTopBarPreviewerGroup | null {
  return previewerGroups.find((previewerGroup) => previewerGroup.previewerGroupMenuItems.some((previewerStateMenuItem) => previewerStateMenuItem.isMenuItemChecked === true)) ?? null
}

// The previewer's sections, in the menu's order, each a row on its first level. A group sits in the section its heading
// starts with ("Workspace · Notes" in Workspace); a section listed here with no group isn't shown, and a group whose
// section isn't listed goes last.
export const papelizPreviewerSectionNames = [
  'Start Screen',
  'Workspace',
  'Notices',
  'Encryption',
  'AI Assistant',
  'Settings',
  'Exports',
  'Templates',
  'Synced Vaults',
  'Sync Pages',
  'Sync in a Vault',
  'Stand-in Sync',
  'Updates',
  'Phone',
] as const

// One section of the menu: its name, and its groups in the order their states were listed.
export interface PapelizTopBarPreviewerSection {
  previewerSectionName: string
  previewerSectionGroups: PapelizTopBarPreviewerGroup[]
}

// Gathers the groups into their sections, in the sections' order.
export function gatherPapelizPreviewerGroupsIntoSections(previewerGroups: readonly PapelizTopBarPreviewerGroup[]): PapelizTopBarPreviewerSection[] {
  const previewerSections: PapelizTopBarPreviewerSection[] = []
  for (const previewerGroup of previewerGroups) {
    const previewerSection = previewerSections.find((listedSection) => listedSection.previewerSectionName === previewerGroup.previewerSectionName)
    if (previewerSection === undefined) previewerSections.push({ previewerSectionName: previewerGroup.previewerSectionName, previewerSectionGroups: [previewerGroup] })
    else previewerSection.previewerSectionGroups.push(previewerGroup)
  }
  const readSectionPlace = (previewerSectionName: string) => {
    const sectionPlace = (papelizPreviewerSectionNames as readonly string[]).indexOf(previewerSectionName)
    return sectionPlace === -1 ? papelizPreviewerSectionNames.length : sectionPlace
  }
  return previewerSections
    .map((previewerSection, firstSeenPlace) => ({ previewerSection, firstSeenPlace }))
    .sort((firstSection, secondSection) => readSectionPlace(firstSection.previewerSection.previewerSectionName) - readSectionPlace(secondSection.previewerSection.previewerSectionName) || firstSection.firstSeenPlace - secondSection.firstSeenPlace)
    .map(({ previewerSection }) => previewerSection)
}

// How many states a section holds, across its groups.
export function countPapelizPreviewerSectionStates(previewerSection: PapelizTopBarPreviewerSection): number {
  return previewerSection.previewerSectionGroups.reduce((stateCount, previewerGroup) => stateCount + previewerGroup.previewerGroupMenuItems.length, 0)
}
