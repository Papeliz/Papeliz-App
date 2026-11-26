import {
  AppWindow,
  Ban,
  BellRing,
  BookOpen,
  Check,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  CircleUserRound,
  Cloud,
  Code,
  CopyPlus,
  Eye,
  EyeOff,
  FileText,
  FileWarning,
  FileX,
  Files,
  Folder,
  FolderLock,
  FolderOpen,
  FolderSearch,
  FolderTree,
  FolderX,
  Frame,
  Globe,
  History,
  Hourglass,
  KeyRound,
  Layers,
  LayoutTemplate,
  ListChecks,
  ListX,
  Lock,
  LogIn,
  LogOut,
  Maximize2,
  MessageSquare,
  NotebookText,
  PenLine,
  RefreshCw,
  RotateCw,
  Save,
  SearchX,
  ShieldOff,
  Sparkles,
  Trash2,
  Upload,
  type LucideIcon,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { returnPapelizSyncEnginePreviewToLive, usePapelizSyncEnginePreviewStore } from '../sync/papeliz-sync-engine-preview-store'
import { usePapelizSyncPagePreviewerMenuItems } from '../sync/papeliz-sync-page-previewer-menu-items'
import { returnPapelizSyncSyncedVaultsPageToLive, usePapelizSyncSyncedVaultsPagePreviewStore } from '../sync/papeliz-sync-synced-vaults-page-preview-store'
import { usePapelizSyncSyncedVaultsPagePreviewerMenuItems } from '../sync/papeliz-sync-synced-vaults-page-previewer-menu-items'
import { usePapelizTemplateGalleryPagePreviewerMenuItems } from '../template-gallery/papeliz-template-gallery-page-previewer-menu-items'
import { returnPapelizTemplateGalleryPageToLive, usePapelizTemplateGalleryPagePreviewStore } from '../template-gallery/papeliz-template-gallery-page-preview-store'
import { PapelizPopoverMenu, type PapelizPopoverMenuItem, type PapelizPopoverMenuPosition } from '../ui/papeliz-popover-menu'
import { findPapelizPreviewerGroupHoldingState, splitPapelizPreviewerMenuItemsIntoGroups, type PapelizTopBarPreviewerGroup } from './papeliz-top-bar-previewer-groups'
import {
  holdPapelizWorkspaceEyePreviewerState,
  returnPapelizWorkspaceEyePreviewerToLive,
  usePapelizWorkspaceEyePreviewerStore,
  type PapelizWorkspaceEyePreviewerState,
} from './papeliz-workspace-eye-previewer'

// Where the button stands: the start screen's top bar, or a vault's (a real vault or the eye's made-up one).
export type PapelizTopBarPreviewerPlace = 'start-screen' | 'vault'

// The eye previewer's own states (papeliz-workspace-eye-previewer.ts), each with its group, words and icon.
const papelizWorkspaceEyePreviewerChoices: ReadonlyArray<{
  workspaceEyePreviewerState: PapelizWorkspaceEyePreviewerState
  eyePreviewerChoiceLabel: string
  EyePreviewerChoiceIcon: LucideIcon
  eyePreviewerGroupHeading?: string
}> = [
  {
    workspaceEyePreviewerState: 'start-folder-access-unsupported',
    eyePreviewerChoiceLabel: 'No Folder Access (Firefox, Safari)',
    EyePreviewerChoiceIcon: Globe,
    eyePreviewerGroupHeading: 'Start · Folders',
  },
  { workspaceEyePreviewerState: 'start-folder-access-writes-blocked', eyePreviewerChoiceLabel: 'Folder Saving Blocked', EyePreviewerChoiceIcon: ShieldOff },
  { workspaceEyePreviewerState: 'start-folder-access-chooser-unavailable', eyePreviewerChoiceLabel: 'Folder Window Won’t Open', EyePreviewerChoiceIcon: Frame },
  { workspaceEyePreviewerState: 'start-open-vault-permission-refused', eyePreviewerChoiceLabel: 'Open Vault · Permission Refused', EyePreviewerChoiceIcon: FolderLock },
  { workspaceEyePreviewerState: 'start-open-vault-folder-gone', eyePreviewerChoiceLabel: 'Open Vault · Folder Gone', EyePreviewerChoiceIcon: FolderX },
  { workspaceEyePreviewerState: 'start-recent-vaults-empty', eyePreviewerChoiceLabel: 'No Recent Vaults', EyePreviewerChoiceIcon: FolderOpen, eyePreviewerGroupHeading: 'Start · Recent Vaults' },
  { workspaceEyePreviewerState: 'start-recent-vaults-all-hidden', eyePreviewerChoiceLabel: 'Every Vault Hidden', EyePreviewerChoiceIcon: EyeOff },
  { workspaceEyePreviewerState: 'start-recent-vaults-listed', eyePreviewerChoiceLabel: 'A Few Vaults', EyePreviewerChoiceIcon: Files },
  { workspaceEyePreviewerState: 'start-recent-vaults-many', eyePreviewerChoiceLabel: 'Many Vaults', EyePreviewerChoiceIcon: ListChecks },
  { workspaceEyePreviewerState: 'start-recent-vaults-search-no-match', eyePreviewerChoiceLabel: 'Search Finds Nothing', EyePreviewerChoiceIcon: SearchX },
  { workspaceEyePreviewerState: 'start-recent-vaults-reloading', eyePreviewerChoiceLabel: 'Reloading', EyePreviewerChoiceIcon: RefreshCw },
  { workspaceEyePreviewerState: 'start-hidden-vaults-empty', eyePreviewerChoiceLabel: 'Nothing Hidden', EyePreviewerChoiceIcon: EyeOff, eyePreviewerGroupHeading: 'Start · Hidden Vaults' },
  { workspaceEyePreviewerState: 'start-hidden-vaults-listed', eyePreviewerChoiceLabel: 'Hidden Vaults', EyePreviewerChoiceIcon: EyeOff },
  { workspaceEyePreviewerState: 'start-hidden-vault-delete-one', eyePreviewerChoiceLabel: 'Delete One: Type Its Name', EyePreviewerChoiceIcon: Trash2 },
  { workspaceEyePreviewerState: 'start-hidden-vaults-delete-all', eyePreviewerChoiceLabel: 'Delete All: Type the Count', EyePreviewerChoiceIcon: Trash2 },
  { workspaceEyePreviewerState: 'start-hidden-vaults-deleting', eyePreviewerChoiceLabel: 'Deleting', EyePreviewerChoiceIcon: Hourglass },
  { workspaceEyePreviewerState: 'start-hidden-vault-deleted', eyePreviewerChoiceLabel: 'Deleted', EyePreviewerChoiceIcon: Check },
  { workspaceEyePreviewerState: 'start-hidden-vaults-delete-partly-failed', eyePreviewerChoiceLabel: 'Some Couldn’t Be Deleted', EyePreviewerChoiceIcon: ListX },
  { workspaceEyePreviewerState: 'note-md-code', eyePreviewerChoiceLabel: 'Note Open · MD Code', EyePreviewerChoiceIcon: Code, eyePreviewerGroupHeading: 'Vault · Notes' },
  { workspaceEyePreviewerState: 'note-md-view', eyePreviewerChoiceLabel: 'Note Open · MD View', EyePreviewerChoiceIcon: Eye },
  { workspaceEyePreviewerState: 'note-loading', eyePreviewerChoiceLabel: 'Note Opening', EyePreviewerChoiceIcon: Hourglass },
  { workspaceEyePreviewerState: 'note-load-failed', eyePreviewerChoiceLabel: 'Note Couldn’t Be Opened', EyePreviewerChoiceIcon: FileX },
  { workspaceEyePreviewerState: 'note-unsaved', eyePreviewerChoiceLabel: 'Unsaved Changes', EyePreviewerChoiceIcon: PenLine },
  { workspaceEyePreviewerState: 'note-saving', eyePreviewerChoiceLabel: 'Saving', EyePreviewerChoiceIcon: Save },
  { workspaceEyePreviewerState: 'note-save-failed', eyePreviewerChoiceLabel: 'Not Saved · Try Again', EyePreviewerChoiceIcon: FileWarning },
  { workspaceEyePreviewerState: 'note-locked', eyePreviewerChoiceLabel: 'Note Locked', EyePreviewerChoiceIcon: Lock },
  { workspaceEyePreviewerState: 'note-locked-by-folder', eyePreviewerChoiceLabel: 'Locked with Its Folder', EyePreviewerChoiceIcon: FolderLock },
  { workspaceEyePreviewerState: 'no-note-open', eyePreviewerChoiceLabel: 'No Note Open', EyePreviewerChoiceIcon: BookOpen },
  { workspaceEyePreviewerState: 'many-notes-open', eyePreviewerChoiceLabel: 'Many Notes Open', EyePreviewerChoiceIcon: Files },
  { workspaceEyePreviewerState: 'file-list-reading', eyePreviewerChoiceLabel: 'Reading the Folder', EyePreviewerChoiceIcon: FolderSearch, eyePreviewerGroupHeading: 'Vault · File List' },
  { workspaceEyePreviewerState: 'file-list-failed', eyePreviewerChoiceLabel: 'Notes Couldn’t Be Listed', EyePreviewerChoiceIcon: FolderX },
  { workspaceEyePreviewerState: 'vault-empty', eyePreviewerChoiceLabel: 'Empty Vault', EyePreviewerChoiceIcon: FolderOpen },
  { workspaceEyePreviewerState: 'assistant-not-set-up', eyePreviewerChoiceLabel: 'Not Set Up', EyePreviewerChoiceIcon: KeyRound, eyePreviewerGroupHeading: 'Vault · Assistant' },
  { workspaceEyePreviewerState: 'assistant-ready', eyePreviewerChoiceLabel: 'Ready, No Chat Yet', EyePreviewerChoiceIcon: Sparkles },
  { workspaceEyePreviewerState: 'assistant-answered', eyePreviewerChoiceLabel: 'Answer, with Notes It Read', EyePreviewerChoiceIcon: MessageSquare },
  { workspaceEyePreviewerState: 'assistant-writing', eyePreviewerChoiceLabel: 'Writing an Answer', EyePreviewerChoiceIcon: RotateCw },
  { workspaceEyePreviewerState: 'assistant-changes-waiting', eyePreviewerChoiceLabel: 'Changes Waiting', EyePreviewerChoiceIcon: ListChecks },
  { workspaceEyePreviewerState: 'assistant-provider-error', eyePreviewerChoiceLabel: 'Provider Refused the Key', EyePreviewerChoiceIcon: Ban },
  { workspaceEyePreviewerState: 'toast-info', eyePreviewerChoiceLabel: 'Info Toast', EyePreviewerChoiceIcon: BellRing, eyePreviewerGroupHeading: 'Vault · Toasts' },
  { workspaceEyePreviewerState: 'toast-error', eyePreviewerChoiceLabel: 'Error Toast', EyePreviewerChoiceIcon: CircleAlert },
  { workspaceEyePreviewerState: 'toast-error-try-again', eyePreviewerChoiceLabel: 'Error Toast · Try Again', EyePreviewerChoiceIcon: RotateCw },
  { workspaceEyePreviewerState: 'focus-mode', eyePreviewerChoiceLabel: 'Focus Mode', EyePreviewerChoiceIcon: Maximize2, eyePreviewerGroupHeading: 'Vault · Window' },
  { workspaceEyePreviewerState: 'close-vault-question', eyePreviewerChoiceLabel: 'Close Vault Question', EyePreviewerChoiceIcon: LogOut },
]

// Each group's row icon, by its heading.
const papelizTopBarPreviewerGroupIconsByHeading: Readonly<Record<string, LucideIcon>> = {
  'Start · Folders': Folder,
  'Start · Recent Vaults': History,
  'Start · Hidden Vaults': EyeOff,
  'Templates · Gallery': LayoutTemplate,
  'Templates · A Template': FileText,
  'Templates · Use Template': CopyPlus,
  'Templates · Submit': Upload,
  'Synced Vaults · Signing In': LogIn,
  'Synced Vaults · Account': CircleUserRound,
  'Synced Vaults · Vault List': Cloud,
  'Vault · Notes': NotebookText,
  'Vault · File List': FolderTree,
  'Vault · Assistant': Sparkles,
  'Vault · Toasts': BellRing,
  'Vault · Window': AppWindow,
  'Sync · Signing In': RefreshCw,
}

// The eye previewer's state is a start screen's when its group's heading starts so.
const isStartScreenEyePreviewerChoice = (eyePreviewerChoice: (typeof papelizWorkspaceEyePreviewerChoices)[number]) =>
  eyePreviewerChoice.workspaceEyePreviewerState.startsWith('start-')

// The menu's first width, before it is measured and placed with its right edge under the button's.
const papelizTopBarPreviewerMenuWidth = 192

// Puts the eye previewer back to live only while it holds a state: its Live also closes its made-up vault and
// clears the Assistant's made-up chat, which nothing else should do.
function returnPapelizWorkspaceEyePreviewerToLiveWhenHeld(): void {
  if (usePapelizWorkspaceEyePreviewerStore.getState().heldWorkspaceEyePreviewerState !== null) void returnPapelizWorkspaceEyePreviewerToLive()
}

// The previewer, in the top bar's right-hand group, development builds only
// (papeliz-top-bar-previewer-slot.tsx): one dark eye whose menu lists the screen's groups first, each with how
// many states it holds. A group opens its states in the menu's place, with Back. It holds:
// - the eye previewer's states: the start screen's, and a vault's (papeliz-workspace-eye-previewer.ts);
// - on the start screen, the Templates pages', the Synced Vaults page's and the gear's Sync page's.
// One state is held at a time: a pick first puts every other previewer back to live, and Live puts all four
// back. A dot on the eye, and on the group's row, says a state is held, and the menu opens on that group.
export function PapelizTopBarPreviewerButton({ topBarPreviewerPlace }: { topBarPreviewerPlace: PapelizTopBarPreviewerPlace }) {
  const heldWorkspaceEyePreviewerState = usePapelizWorkspaceEyePreviewerStore((eyePreviewerState) => eyePreviewerState.heldWorkspaceEyePreviewerState)
  const isTemplateGalleryPagePreviewHeld = usePapelizTemplateGalleryPagePreviewStore((templateGalleryPagePreviewState) => templateGalleryPagePreviewState.heldTemplateGalleryPagePreview !== null)
  const isSyncedVaultsPagePreviewHeld = usePapelizSyncSyncedVaultsPagePreviewStore((syncedVaultsPagePreviewState) => syncedVaultsPagePreviewState.heldSyncedVaultsPagePreview !== null)
  const isSyncEnginePreviewHeld = usePapelizSyncEnginePreviewStore((syncEnginePreviewState) => syncEnginePreviewState.heldSyncEnginePreview !== null)
  const [previewerMenuPosition, setPreviewerMenuPosition] = useState<PapelizPopoverMenuPosition | null>(null)
  // The group whose states the menu shows; null for the first level.
  const [shownPreviewerGroupHeading, setShownPreviewerGroupHeading] = useState<string | null>(null)

  const templateGalleryPagePreviewerMenuItems = usePapelizTemplateGalleryPagePreviewerMenuItems(() => {
    returnPapelizWorkspaceEyePreviewerToLiveWhenHeld()
    returnPapelizSyncSyncedVaultsPageToLive()
    returnPapelizSyncEnginePreviewToLive()
  })
  // The Synced Vaults page's rows put the gear's Sync page to live themselves, or hold it beside the page.
  const syncedVaultsPagePreviewerMenuItems = usePapelizSyncSyncedVaultsPagePreviewerMenuItems(() => {
    returnPapelizWorkspaceEyePreviewerToLiveWhenHeld()
    returnPapelizTemplateGalleryPageToLive()
  })
  const syncPagePreviewerMenuItems = usePapelizSyncPagePreviewerMenuItems(() => {
    returnPapelizWorkspaceEyePreviewerToLiveWhenHeld()
    returnPapelizTemplateGalleryPageToLive()
    returnPapelizSyncSyncedVaultsPageToLive()
  })

  // The made-up Sync engine stays on the start screen: a vault opened from here gets the live one.
  useEffect(() => (topBarPreviewerPlace === 'start-screen' ? returnPapelizSyncEnginePreviewToLive : undefined), [topBarPreviewerPlace])

  const makeEyePreviewerMenuItems = (isStartScreenChoice: boolean): PapelizPopoverMenuItem[] =>
    papelizWorkspaceEyePreviewerChoices
      .filter((eyePreviewerChoice) => isStartScreenEyePreviewerChoice(eyePreviewerChoice) === isStartScreenChoice)
      .map(
        (eyePreviewerChoice): PapelizPopoverMenuItem => ({
          menuItemKey: eyePreviewerChoice.workspaceEyePreviewerState,
          menuItemLabel: eyePreviewerChoice.eyePreviewerChoiceLabel,
          MenuItemIcon: eyePreviewerChoice.EyePreviewerChoiceIcon,
          menuItemGroupHeading: eyePreviewerChoice.eyePreviewerGroupHeading,
          isMenuItemChecked: heldWorkspaceEyePreviewerState === eyePreviewerChoice.workspaceEyePreviewerState,
          onMenuItemSelect: () => {
            returnPapelizTemplateGalleryPageToLive()
            returnPapelizSyncSyncedVaultsPageToLive()
            returnPapelizSyncEnginePreviewToLive()
            void holdPapelizWorkspaceEyePreviewerState(eyePreviewerChoice.workspaceEyePreviewerState)
          },
        }),
      )

  // A vault lists its own groups first, then the start screen's, which close it first as they always have.
  const previewerGroups = splitPapelizPreviewerMenuItemsIntoGroups(
    topBarPreviewerPlace === 'vault'
      ? [...makeEyePreviewerMenuItems(false), ...makeEyePreviewerMenuItems(true)]
      : [...makeEyePreviewerMenuItems(true), ...templateGalleryPagePreviewerMenuItems, ...syncedVaultsPagePreviewerMenuItems, ...syncPagePreviewerMenuItems],
  )
  const previewerGroupHoldingState = findPapelizPreviewerGroupHoldingState(previewerGroups)
  const isPreviewerStateHeld = heldWorkspaceEyePreviewerState !== null || isTemplateGalleryPagePreviewHeld || isSyncedVaultsPagePreviewHeld || isSyncEnginePreviewHeld
  const shownPreviewerGroup = previewerGroups.find((previewerGroup) => previewerGroup.previewerGroupHeading === shownPreviewerGroupHeading) ?? null

  const returnEveryPreviewerToLive = () => {
    returnPapelizWorkspaceEyePreviewerToLiveWhenHeld()
    returnPapelizTemplateGalleryPageToLive()
    returnPapelizSyncSyncedVaultsPageToLive()
    returnPapelizSyncEnginePreviewToLive()
  }

  const makePreviewerGroupMenuItem = (previewerGroup: PapelizTopBarPreviewerGroup, previewerGroupIndex: number): PapelizPopoverMenuItem => ({
    menuItemKey: `group ${previewerGroup.previewerGroupHeading}`,
    menuItemLabel: previewerGroup.previewerGroupName,
    MenuItemIcon: papelizTopBarPreviewerGroupIconsByHeading[previewerGroup.previewerGroupHeading] ?? Layers,
    menuItemGroupHeading: previewerGroups[previewerGroupIndex - 1]?.previewerSectionName === previewerGroup.previewerSectionName ? undefined : previewerGroup.previewerSectionName,
    menuItemTrailingText: String(previewerGroup.previewerGroupMenuItems.length),
    MenuItemEndIcon: ChevronRight,
    isMenuItemMarked: previewerGroup === previewerGroupHoldingState,
    isMenuItemKeepingMenuOpen: true,
    onMenuItemSelect: () => setShownPreviewerGroupHeading(previewerGroup.previewerGroupHeading),
  })

  const previewerMenuItems: PapelizPopoverMenuItem[] =
    shownPreviewerGroup === null
      ? [
          { menuItemKey: 'live', menuItemLabel: 'Live', MenuItemIcon: Eye, isMenuItemChecked: !isPreviewerStateHeld, onMenuItemSelect: returnEveryPreviewerToLive },
          ...previewerGroups.map(makePreviewerGroupMenuItem),
        ]
      : [
          { menuItemKey: 'back', menuItemLabel: 'Back', MenuItemIcon: ChevronLeft, isMenuItemKeepingMenuOpen: true, onMenuItemSelect: () => setShownPreviewerGroupHeading(null) },
          ...shownPreviewerGroup.previewerGroupMenuItems.map((previewerStateMenuItem, previewerStateIndex) => ({
            ...previewerStateMenuItem,
            menuItemGroupHeading: previewerStateIndex === 0 ? shownPreviewerGroup.previewerGroupHeading : undefined,
          })),
        ]

  return (
    <>
      <button
        type="button"
        aria-label="Preview States"
        title="Preview States (development builds only)"
        aria-haspopup="menu"
        aria-expanded={previewerMenuPosition !== null}
        data-papeliz-top-bar-previewer-held-group={previewerGroupHoldingState?.previewerGroupHeading ?? (isPreviewerStateHeld ? 'elsewhere' : 'live')}
        onClick={(clickEvent) => {
          // Under the button, its right edge under the button's, on the held state's group when this screen has it.
          const previewerButtonRect = clickEvent.currentTarget.getBoundingClientRect()
          setShownPreviewerGroupHeading(previewerGroupHoldingState?.previewerGroupHeading ?? null)
          setPreviewerMenuPosition({
            menuAnchorLeft: previewerButtonRect.right - papelizTopBarPreviewerMenuWidth,
            menuAnchorTop: previewerButtonRect.bottom + 6,
            menuAnchorRight: previewerButtonRect.right,
          })
        }}
        className="relative grid size-8 flex-none place-items-center rounded-[7px] border border-[#0A2552] bg-[#0E3270] text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.14)] transition-[background-color,transform] duration-150 hover:bg-[#123C85] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white active:scale-[0.94]"
      >
        <Eye className="size-[17px]" aria-hidden="true" />
        {isPreviewerStateHeld && <span aria-hidden="true" className="absolute -top-1 -right-1 size-2.5 rounded-full border-2 border-papeliz-surface bg-[#F2B53A]" />}
      </button>
      {previewerMenuPosition !== null && (
        <PapelizPopoverMenu
          menuLabel="Preview States"
          menuPosition={previewerMenuPosition}
          menuItems={previewerMenuItems}
          menuContentKey={shownPreviewerGroup?.previewerGroupHeading ?? 'groups'}
          onMenuClose={() => setPreviewerMenuPosition(null)}
        />
      )}
    </>
  )
}
