import {
  Accessibility,
  AppWindow,
  Ban,
  BellRing,
  BookOpen,
  ChartNoAxesColumn,
  Check,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  CircleArrowDown,
  CircleUserRound,
  ClipboardCheck,
  Cloud,
  CloudCog,
  CloudDownload,
  CloudOff,
  Code,
  CopyPlus,
  Download,
  Eye,
  EyeOff,
  FileKey,
  FileLock,
  FileText,
  FileType,
  FileWarning,
  FileX,
  Files,
  Folder,
  FolderLock,
  FolderOpen,
  FolderPlus,
  FolderSearch,
  FolderTree,
  FolderX,
  Frame,
  GitMerge,
  Globe,
  HardDrive,
  History,
  Image,
  Home,
  Hourglass,
  Keyboard,
  KeyRound,
  Link2,
  Link2Off,
  Layers,
  Palette,
  LayoutTemplate,
  ListChecks,
  ListX,
  Lock,
  LockKeyhole,
  LockOpen,
  LogIn,
  LogOut,
  Maximize2,
  MessageSquare,
  NotebookText,
  PanelBottom,
  PenLine,
  RefreshCw,
  RotateCw,
  Ruler,
  Save,
  ScrollText,
  Search,
  SearchX,
  Settings,
  Share,
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  Table,
  Terminal,
  TextCursorInput,
  Trash2,
  Type,
  Upload,
  Workflow,
  type LucideIcon,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { isPapelizDesktopApp } from 'virtual:papeliz-desktop-platform-availability'
import { isPapelizMobileApp } from 'virtual:papeliz-mobile-platform-availability'
import { returnPapelizSyncEnginePreviewToLive, usePapelizSyncEnginePreviewStore } from '../sync/papeliz-sync-engine-preview-store'
import { pickPapelizSyncDevFakeEngineScenario, readPapelizSyncDevFakeEngineScenarioText } from '../sync/papeliz-sync-engine-store'
import { papelizSyncFakeEngineScenarios } from '../sync/papeliz-sync-fake-engine'
import { usePapelizSyncPagePreviewerMenuItems, usePapelizSyncPagesPreviewerMenuItems } from '../sync/papeliz-sync-page-previewer-menu-items'
import { returnPapelizSyncSyncedVaultsPageToLive, usePapelizSyncSyncedVaultsPagePreviewStore } from '../sync/papeliz-sync-synced-vaults-page-preview-store'
import { usePapelizSyncSyncedVaultsPagePreviewerMenuItems } from '../sync/papeliz-sync-synced-vaults-page-previewer-menu-items'
import { usePapelizTemplateGalleryPagePreviewerMenuItems } from '../template-gallery/papeliz-template-gallery-page-previewer-menu-items'
import { returnPapelizTemplateGalleryPageToLive, usePapelizTemplateGalleryPagePreviewStore } from '../template-gallery/papeliz-template-gallery-page-preview-store'
import { PapelizPopoverMenu, type PapelizPopoverMenuItem, type PapelizPopoverMenuPosition } from '../ui/papeliz-popover-menu'
import { startFollowingPapelizEyePreviewers } from './papeliz-eye-previewer-session'
import {
  countPapelizPreviewerSectionStates,
  findPapelizPreviewerGroupHoldingState,
  gatherPapelizPreviewerGroupsIntoSections,
  splitPapelizPreviewerMenuItemsIntoGroups,
  type PapelizTopBarPreviewerGroup,
  type PapelizTopBarPreviewerSection,
} from './papeliz-top-bar-previewer-groups'
import {
  holdPapelizWorkspaceEyePreviewerState,
  isPapelizWorkspaceEyePreviewerVault,
  returnPapelizWorkspaceEyePreviewerToLive,
  usePapelizWorkspaceEyePreviewerStore,
  type PapelizWorkspaceEyePreviewerState,
} from './papeliz-workspace-eye-previewer'
import { usePapelizWorkspaceStore } from './papeliz-workspace-store'

// Where the button stands: the start screen's top bar, or a vault's (a real vault or the eye's made-up one).
export type PapelizTopBarPreviewerPlace = 'start-screen' | 'vault'

// The eye previewer's own states (papeliz-workspace-eye-previewer.ts), each with its group, words and icon.
const papelizWorkspaceEyePreviewerChoices: ReadonlyArray<{
  workspaceEyePreviewerState: PapelizWorkspaceEyePreviewerState
  eyePreviewerChoiceLabel: string
  EyePreviewerChoiceIcon: LucideIcon
  eyePreviewerGroupHeading?: string
  // Listed only in the desktop app's build, where the state shows.
  isEyePreviewerChoiceForDesktopAppOnly?: true
  // Listed only in the web app's builds: the state is a browser's own.
  isEyePreviewerChoiceForWebAppOnly?: true
  // Listed only in the phone app's build, whose phone layout the state holds.
  isEyePreviewerChoiceForPhoneLayoutOnly?: true
}> = [
  {
    workspaceEyePreviewerState: 'start-folder-access-unsupported',
    eyePreviewerChoiceLabel: 'No Folder Access (Firefox, Safari)',
    EyePreviewerChoiceIcon: Globe,
    eyePreviewerGroupHeading: 'Start · Folders',
  },
  { workspaceEyePreviewerState: 'start-folder-access-unsupported-panel-error', eyePreviewerChoiceLabel: 'Folder Access Unavailable · Error', EyePreviewerChoiceIcon: CircleAlert },
  { workspaceEyePreviewerState: 'start-folder-access-writes-blocked', eyePreviewerChoiceLabel: 'Folder Saving Blocked', EyePreviewerChoiceIcon: ShieldOff },
  { workspaceEyePreviewerState: 'start-folder-access-writes-blocked-panel-error', eyePreviewerChoiceLabel: 'Folder Saving Unavailable · Error', EyePreviewerChoiceIcon: CircleAlert },
  { workspaceEyePreviewerState: 'start-folder-access-chooser-unavailable', eyePreviewerChoiceLabel: 'Folder Window Won’t Open', EyePreviewerChoiceIcon: Frame },
  { workspaceEyePreviewerState: 'start-folder-access-chooser-unavailable-panel-error', eyePreviewerChoiceLabel: 'Folder Window Didn’t Open · Error', EyePreviewerChoiceIcon: CircleAlert },
  { workspaceEyePreviewerState: 'start-open-vault-permission-refused', eyePreviewerChoiceLabel: 'Open Vault · Folder Permission Required', EyePreviewerChoiceIcon: FolderLock },
  { workspaceEyePreviewerState: 'start-open-vault-folder-gone', eyePreviewerChoiceLabel: 'Open Vault · Vault Folder Not Found', EyePreviewerChoiceIcon: FolderX },
  { workspaceEyePreviewerState: 'start-browser-storage-off', eyePreviewerChoiceLabel: 'Browser Storage Off', EyePreviewerChoiceIcon: HardDrive },
  { workspaceEyePreviewerState: 'start-browser-storage-off-panel-error', eyePreviewerChoiceLabel: 'Browser Storage Unavailable · Error', EyePreviewerChoiceIcon: CircleAlert },
  { workspaceEyePreviewerState: 'start-no-vault-storage', eyePreviewerChoiceLabel: 'Nowhere to Keep a Vault', EyePreviewerChoiceIcon: Ban },
  { workspaceEyePreviewerState: 'start-no-vault-storage-panel-error', eyePreviewerChoiceLabel: 'Vault Storage Unavailable · Error', EyePreviewerChoiceIcon: CircleAlert },
  { workspaceEyePreviewerState: 'start-folder-question-app-folder', eyePreviewerChoiceLabel: 'Windows: Papeliz’s Own Folder', EyePreviewerChoiceIcon: FolderX, isEyePreviewerChoiceForDesktopAppOnly: true },
  { workspaceEyePreviewerState: 'start-folder-question-different-folder', eyePreviewerChoiceLabel: 'Windows: A Different Folder', EyePreviewerChoiceIcon: FolderSearch, isEyePreviewerChoiceForDesktopAppOnly: true },
  { workspaceEyePreviewerState: 'start-recent-vaults-empty', eyePreviewerChoiceLabel: 'No Recent Vaults', EyePreviewerChoiceIcon: FolderOpen, eyePreviewerGroupHeading: 'Start · Recent Vaults' },
  { workspaceEyePreviewerState: 'start-recent-vaults-all-hidden', eyePreviewerChoiceLabel: 'Every Vault Hidden', EyePreviewerChoiceIcon: EyeOff },
  { workspaceEyePreviewerState: 'start-recent-vaults-listed', eyePreviewerChoiceLabel: 'A Few Vaults', EyePreviewerChoiceIcon: Files },
  { workspaceEyePreviewerState: 'start-recent-vaults-many', eyePreviewerChoiceLabel: 'Many Vaults', EyePreviewerChoiceIcon: ListChecks },
  { workspaceEyePreviewerState: 'start-recent-vaults-search-no-match', eyePreviewerChoiceLabel: 'Search Finds Nothing', EyePreviewerChoiceIcon: SearchX },
  { workspaceEyePreviewerState: 'start-recent-vaults-search-hidden-match', eyePreviewerChoiceLabel: 'Search Finds a Hidden Vault', EyePreviewerChoiceIcon: EyeOff },
  { workspaceEyePreviewerState: 'start-recent-vaults-reloading', eyePreviewerChoiceLabel: 'Reloading', EyePreviewerChoiceIcon: RefreshCw },
  { workspaceEyePreviewerState: 'start-recent-vaults-encrypted', eyePreviewerChoiceLabel: 'End-to-End and Key on This Device', EyePreviewerChoiceIcon: Lock },
  { workspaceEyePreviewerState: 'start-recent-vaults-with-files', eyePreviewerChoiceLabel: 'Open File’s Recent Files', EyePreviewerChoiceIcon: FileText },
  { workspaceEyePreviewerState: 'start-recent-files-only', eyePreviewerChoiceLabel: 'Recent Files Only', EyePreviewerChoiceIcon: FileText },
  { workspaceEyePreviewerState: 'start-recent-vaults-opening-vault', eyePreviewerChoiceLabel: 'Opening a Vault', EyePreviewerChoiceIcon: Hourglass },
  { workspaceEyePreviewerState: 'start-recent-vaults-opening-file', eyePreviewerChoiceLabel: 'Opening a File', EyePreviewerChoiceIcon: Hourglass },
  { workspaceEyePreviewerState: 'start-recent-vaults-folder-window-open', eyePreviewerChoiceLabel: 'Folder Window Open', EyePreviewerChoiceIcon: Frame },
  { workspaceEyePreviewerState: 'start-recent-vaults-sync-downloading', eyePreviewerChoiceLabel: 'Sync Downloading', EyePreviewerChoiceIcon: CloudDownload },
  { workspaceEyePreviewerState: 'start-recent-vaults-sync-download-stopped', eyePreviewerChoiceLabel: 'Sync Download Stopped', EyePreviewerChoiceIcon: CloudOff },
  { workspaceEyePreviewerState: 'start-recent-vaults-sync-badges', eyePreviewerChoiceLabel: 'Sync and Local Badges', EyePreviewerChoiceIcon: Cloud },
  { workspaceEyePreviewerState: 'start-recent-vaults-sync-closed', eyePreviewerChoiceLabel: 'Sync Closed Badges', EyePreviewerChoiceIcon: CloudOff },
  { workspaceEyePreviewerState: 'start-recent-vaults-choose-again', eyePreviewerChoiceLabel: 'Needs Access and Missing', EyePreviewerChoiceIcon: FolderSearch, isEyePreviewerChoiceForDesktopAppOnly: true },
  { workspaceEyePreviewerState: 'start-recent-vault-menu', eyePreviewerChoiceLabel: 'A Folder’s Menu', EyePreviewerChoiceIcon: Folder },
  { workspaceEyePreviewerState: 'start-recent-browser-vault-menu', eyePreviewerChoiceLabel: 'A Browser Vault’s Menu', EyePreviewerChoiceIcon: HardDrive, isEyePreviewerChoiceForWebAppOnly: true },
  { workspaceEyePreviewerState: 'start-recent-file-menu', eyePreviewerChoiceLabel: 'A Recent File’s Menu', EyePreviewerChoiceIcon: FileText, isEyePreviewerChoiceForDesktopAppOnly: true },
  { workspaceEyePreviewerState: 'start-hidden-vaults-empty', eyePreviewerChoiceLabel: 'Nothing Hidden', EyePreviewerChoiceIcon: EyeOff, eyePreviewerGroupHeading: 'Start · Hidden Vaults' },
  { workspaceEyePreviewerState: 'start-hidden-vaults-listed', eyePreviewerChoiceLabel: 'Hidden Vaults', EyePreviewerChoiceIcon: EyeOff },
  { workspaceEyePreviewerState: 'start-hidden-vault-delete-one', eyePreviewerChoiceLabel: 'Delete One: Type Its Name', EyePreviewerChoiceIcon: Trash2 },
  { workspaceEyePreviewerState: 'start-hidden-vaults-delete-all', eyePreviewerChoiceLabel: 'Delete All: Type the Count', EyePreviewerChoiceIcon: Trash2 },
  { workspaceEyePreviewerState: 'start-hidden-vaults-deleting', eyePreviewerChoiceLabel: 'Deleting', EyePreviewerChoiceIcon: Hourglass },
  { workspaceEyePreviewerState: 'start-hidden-vault-deleted', eyePreviewerChoiceLabel: 'Deleted', EyePreviewerChoiceIcon: Check },
  { workspaceEyePreviewerState: 'start-hidden-vaults-delete-partly-failed', eyePreviewerChoiceLabel: 'Some Couldn’t Be Deleted', EyePreviewerChoiceIcon: ListX },
  { workspaceEyePreviewerState: 'start-hidden-vaults-search-no-match', eyePreviewerChoiceLabel: 'Search Finds Nothing', EyePreviewerChoiceIcon: SearchX },
  { workspaceEyePreviewerState: 'start-hidden-vault-delete-one-typed', eyePreviewerChoiceLabel: 'Delete One: Name Typed', EyePreviewerChoiceIcon: TextCursorInput },
  { workspaceEyePreviewerState: 'start-hidden-browser-vault-delete-one', eyePreviewerChoiceLabel: 'Delete a Browser Vault', EyePreviewerChoiceIcon: Trash2 },
  { workspaceEyePreviewerState: 'start-hidden-vaults-delete-all-folders', eyePreviewerChoiceLabel: 'Delete All: Folders Only', EyePreviewerChoiceIcon: Trash2 },
  { workspaceEyePreviewerState: 'start-hidden-vaults-delete-off', eyePreviewerChoiceLabel: 'Delete Off in This Browser', EyePreviewerChoiceIcon: Ban, isEyePreviewerChoiceForWebAppOnly: true },
  {
    workspaceEyePreviewerState: 'start-recent-vaults-folders-only',
    eyePreviewerChoiceLabel: 'Folders Only',
    EyePreviewerChoiceIcon: Folder,
    eyePreviewerGroupHeading: 'Start · One Kind of Vault',
    isEyePreviewerChoiceForWebAppOnly: true,
  },
  { workspaceEyePreviewerState: 'start-recent-vaults-browser-only', eyePreviewerChoiceLabel: 'Browser Vaults Only', EyePreviewerChoiceIcon: HardDrive, isEyePreviewerChoiceForWebAppOnly: true },
  { workspaceEyePreviewerState: 'start-folder-access-unsupported-browser-vaults', eyePreviewerChoiceLabel: 'No Folder Access, Browser Vaults', EyePreviewerChoiceIcon: HardDrive, isEyePreviewerChoiceForWebAppOnly: true },
  { workspaceEyePreviewerState: 'start-new-vault-form', eyePreviewerChoiceLabel: 'Form', EyePreviewerChoiceIcon: FolderPlus, eyePreviewerGroupHeading: 'Start · New Vault' },
  { workspaceEyePreviewerState: 'start-new-vault-browser-storage', eyePreviewerChoiceLabel: 'Browser Storage Chosen', EyePreviewerChoiceIcon: HardDrive },
  { workspaceEyePreviewerState: 'start-new-vault-browser-storage-only', eyePreviewerChoiceLabel: 'Only Browser Storage', EyePreviewerChoiceIcon: HardDrive },
  { workspaceEyePreviewerState: 'start-new-vault-folder-storage-only', eyePreviewerChoiceLabel: 'Only Folder Storage', EyePreviewerChoiceIcon: Folder },
  { workspaceEyePreviewerState: 'start-new-vault-no-storage', eyePreviewerChoiceLabel: 'Neither Place Works', EyePreviewerChoiceIcon: Ban },
  { workspaceEyePreviewerState: 'start-new-vault-create-failed', eyePreviewerChoiceLabel: 'Create Failed', EyePreviewerChoiceIcon: CircleAlert },
  { workspaceEyePreviewerState: 'start-new-vault-making', eyePreviewerChoiceLabel: 'Making the Vault', EyePreviewerChoiceIcon: Hourglass },
  { workspaceEyePreviewerState: 'start-new-vault-folder-picked', eyePreviewerChoiceLabel: 'A Folder Picked', EyePreviewerChoiceIcon: FolderOpen },
  { workspaceEyePreviewerState: 'start-new-vault-name-empty', eyePreviewerChoiceLabel: 'Name Empty', EyePreviewerChoiceIcon: TextCursorInput },
  { workspaceEyePreviewerState: 'start-new-vault-name-problem', eyePreviewerChoiceLabel: 'Name Too Long', EyePreviewerChoiceIcon: TextCursorInput },
  { workspaceEyePreviewerState: 'start-new-vault-name-taken-by-a-vault', eyePreviewerChoiceLabel: 'Name Taken by a Vault', EyePreviewerChoiceIcon: FolderX },
  { workspaceEyePreviewerState: 'start-new-vault-name-taken-by-a-folder', eyePreviewerChoiceLabel: 'Name Taken by a Folder', EyePreviewerChoiceIcon: FolderX },
  { workspaceEyePreviewerState: 'start-new-vault-folder-name-field', eyePreviewerChoiceLabel: 'Folder Name Open', EyePreviewerChoiceIcon: Folder },
  { workspaceEyePreviewerState: 'start-new-vault-folder-name-typed', eyePreviewerChoiceLabel: 'Folder Name Typed', EyePreviewerChoiceIcon: PenLine },
  { workspaceEyePreviewerState: 'start-new-vault-compare', eyePreviewerChoiceLabel: 'Compare Open', EyePreviewerChoiceIcon: Table, isEyePreviewerChoiceForWebAppOnly: true },
  { workspaceEyePreviewerState: 'start-new-vault-end-to-end', eyePreviewerChoiceLabel: 'End-to-End Chosen', EyePreviewerChoiceIcon: Lock },
  { workspaceEyePreviewerState: 'start-new-vault-passphrases-differ', eyePreviewerChoiceLabel: 'Passphrases Differ', EyePreviewerChoiceIcon: ShieldAlert },
  { workspaceEyePreviewerState: 'start-new-vault-create-pressed-name-empty', eyePreviewerChoiceLabel: 'Create Vault Pressed With No Name', EyePreviewerChoiceIcon: TextCursorInput },
  { workspaceEyePreviewerState: 'start-new-vault-create-pressed-passphrase-empty', eyePreviewerChoiceLabel: 'Create Vault Pressed With No Passphrase', EyePreviewerChoiceIcon: Lock },
  {
    workspaceEyePreviewerState: 'start-new-vault-sync-signed-out',
    eyePreviewerChoiceLabel: 'Not Signed In',
    EyePreviewerChoiceIcon: LogIn,
    eyePreviewerGroupHeading: 'Start · New Vault with Sync',
  },
  { workspaceEyePreviewerState: 'start-new-vault-sync-sign-in-failed', eyePreviewerChoiceLabel: 'Sign-In Failed', EyePreviewerChoiceIcon: CircleAlert },
  { workspaceEyePreviewerState: 'start-new-vault-sync-signed-in', eyePreviewerChoiceLabel: 'Signed In', EyePreviewerChoiceIcon: Cloud },
  { workspaceEyePreviewerState: 'start-new-vault-sync-switched-off', eyePreviewerChoiceLabel: 'Switched Off', EyePreviewerChoiceIcon: CloudOff },
  { workspaceEyePreviewerState: 'start-new-vault-sync-end-to-end', eyePreviewerChoiceLabel: 'End-to-End Chosen', EyePreviewerChoiceIcon: Lock },
  { workspaceEyePreviewerState: 'start-new-vault-sync-account-closed', eyePreviewerChoiceLabel: 'Account Closed', EyePreviewerChoiceIcon: Ban },
  { workspaceEyePreviewerState: 'start-new-vault-sync-plan-ended', eyePreviewerChoiceLabel: 'Plan Ended', EyePreviewerChoiceIcon: Ban },
  {
    workspaceEyePreviewerState: 'start-unlock-from-recent-vaults',
    eyePreviewerChoiceLabel: 'From Recent Vaults',
    EyePreviewerChoiceIcon: History,
    eyePreviewerGroupHeading: 'Encryption · Unlock',
  },
  { workspaceEyePreviewerState: 'start-unlock-browser-vault', eyePreviewerChoiceLabel: 'A Browser Vault', EyePreviewerChoiceIcon: HardDrive, isEyePreviewerChoiceForWebAppOnly: true },
  { workspaceEyePreviewerState: 'start-unlock-found-by-open-vault', eyePreviewerChoiceLabel: 'Found by Open Vault', EyePreviewerChoiceIcon: FolderSearch },
  { workspaceEyePreviewerState: 'start-unlock-after-lock-now', eyePreviewerChoiceLabel: 'After Lock Now', EyePreviewerChoiceIcon: Lock },
  { workspaceEyePreviewerState: 'start-unlock-remembered-key-wrong', eyePreviewerChoiceLabel: 'Remembered Key No Longer Opens', EyePreviewerChoiceIcon: KeyRound },
  { workspaceEyePreviewerState: 'start-unlock-unlocking', eyePreviewerChoiceLabel: 'Unlocking', EyePreviewerChoiceIcon: Hourglass },
  { workspaceEyePreviewerState: 'start-unlock-wrong-passphrase', eyePreviewerChoiceLabel: 'Wrong Passphrase', EyePreviewerChoiceIcon: ShieldAlert },
  { workspaceEyePreviewerState: 'start-unlock-failed', eyePreviewerChoiceLabel: 'Couldn’t Unlock', EyePreviewerChoiceIcon: CircleAlert },
  { workspaceEyePreviewerState: 'start-unlock-finishing-change', eyePreviewerChoiceLabel: 'Finishing a Change', EyePreviewerChoiceIcon: RotateCw },
  { workspaceEyePreviewerState: 'start-unlock-passphrase-shown', eyePreviewerChoiceLabel: 'Passphrase Shown, Keep the Key Ticked', EyePreviewerChoiceIcon: Eye },
  { workspaceEyePreviewerState: 'start-unlock-pressed-without-passphrase', eyePreviewerChoiceLabel: 'Unlock Pressed With No Passphrase', EyePreviewerChoiceIcon: Lock },
  {
    workspaceEyePreviewerState: 'encryption-vault-standard',
    eyePreviewerChoiceLabel: 'Standard',
    EyePreviewerChoiceIcon: FileText,
    eyePreviewerGroupHeading: 'Encryption · This Vault',
  },
  { workspaceEyePreviewerState: 'encryption-vault-end-to-end', eyePreviewerChoiceLabel: 'End-to-End', EyePreviewerChoiceIcon: Lock },
  { workspaceEyePreviewerState: 'encryption-vault-end-to-end-remembered', eyePreviewerChoiceLabel: 'End-to-End, Remembered', EyePreviewerChoiceIcon: LockKeyhole },
  {
    workspaceEyePreviewerState: 'encryption-change-to-end-to-end',
    eyePreviewerChoiceLabel: 'To End-to-End',
    EyePreviewerChoiceIcon: Lock,
    eyePreviewerGroupHeading: 'Encryption · Change',
  },
  { workspaceEyePreviewerState: 'encryption-change-to-standard', eyePreviewerChoiceLabel: 'To Standard', EyePreviewerChoiceIcon: LockOpen },
  { workspaceEyePreviewerState: 'encryption-change-passphrase', eyePreviewerChoiceLabel: 'Change Passphrase', EyePreviewerChoiceIcon: KeyRound },
  { workspaceEyePreviewerState: 'encryption-change-checking-passphrase', eyePreviewerChoiceLabel: 'Checking the Passphrase', EyePreviewerChoiceIcon: Hourglass },
  { workspaceEyePreviewerState: 'encryption-change-wrong-passphrase', eyePreviewerChoiceLabel: 'Wrong Passphrase', EyePreviewerChoiceIcon: ShieldAlert },
  { workspaceEyePreviewerState: 'encryption-change-refused', eyePreviewerChoiceLabel: 'Change Refused', EyePreviewerChoiceIcon: Ban },
  { workspaceEyePreviewerState: 'encryption-change-counting-files', eyePreviewerChoiceLabel: 'Counting Files', EyePreviewerChoiceIcon: Hourglass },
  { workspaceEyePreviewerState: 'encryption-change-encrypting', eyePreviewerChoiceLabel: 'Encrypting Files', EyePreviewerChoiceIcon: FileLock },
  { workspaceEyePreviewerState: 'encryption-change-decrypting', eyePreviewerChoiceLabel: 'Decrypting Files', EyePreviewerChoiceIcon: FileKey },
  { workspaceEyePreviewerState: 'encryption-change-done-end-to-end', eyePreviewerChoiceLabel: 'Now End-to-End', EyePreviewerChoiceIcon: ShieldCheck },
  { workspaceEyePreviewerState: 'encryption-change-done-standard', eyePreviewerChoiceLabel: 'Now Standard', EyePreviewerChoiceIcon: Check },
  { workspaceEyePreviewerState: 'encryption-change-passphrase-changed', eyePreviewerChoiceLabel: 'Passphrase Changed', EyePreviewerChoiceIcon: Check },
  { workspaceEyePreviewerState: 'encryption-change-stopped', eyePreviewerChoiceLabel: 'Stopped Part-Way', EyePreviewerChoiceIcon: CircleAlert },
  { workspaceEyePreviewerState: 'export-one-note', eyePreviewerChoiceLabel: 'One Note Ticked', EyePreviewerChoiceIcon: FileText, eyePreviewerGroupHeading: 'Exports · Export Panel' },
  { workspaceEyePreviewerState: 'export-no-notes', eyePreviewerChoiceLabel: 'No Notes Ticked', EyePreviewerChoiceIcon: ListX },
  { workspaceEyePreviewerState: 'export-every-note', eyePreviewerChoiceLabel: 'Every Note Ticked', EyePreviewerChoiceIcon: ListChecks },
  { workspaceEyePreviewerState: 'export-several-notes', eyePreviewerChoiceLabel: 'Several Notes Ticked', EyePreviewerChoiceIcon: Files },
  { workspaceEyePreviewerState: 'export-search', eyePreviewerChoiceLabel: 'Search Finds Notes', EyePreviewerChoiceIcon: Search },
  { workspaceEyePreviewerState: 'export-search-no-match', eyePreviewerChoiceLabel: 'Search Finds Nothing', EyePreviewerChoiceIcon: SearchX },
  { workspaceEyePreviewerState: 'export-empty-vault', eyePreviewerChoiceLabel: 'Empty Vault', EyePreviewerChoiceIcon: FolderOpen },
  { workspaceEyePreviewerState: 'export-pdf', eyePreviewerChoiceLabel: 'PDF Chosen', EyePreviewerChoiceIcon: FileType },
  { workspaceEyePreviewerState: 'export-html', eyePreviewerChoiceLabel: 'HTML Chosen', EyePreviewerChoiceIcon: Globe },
  { workspaceEyePreviewerState: 'export-template', eyePreviewerChoiceLabel: 'Template Chosen', EyePreviewerChoiceIcon: LayoutTemplate },
  { workspaceEyePreviewerState: 'export-paper-settings', eyePreviewerChoiceLabel: 'Word Settings: Paper', EyePreviewerChoiceIcon: Ruler },
  { workspaceEyePreviewerState: 'export-custom-paper', eyePreviewerChoiceLabel: 'Custom Paper Out of Range', EyePreviewerChoiceIcon: Ruler },
  { workspaceEyePreviewerState: 'export-html-settings', eyePreviewerChoiceLabel: 'HTML Settings', EyePreviewerChoiceIcon: Palette },
  { workspaceEyePreviewerState: 'export-template-settings', eyePreviewerChoiceLabel: 'Template Settings', EyePreviewerChoiceIcon: SlidersHorizontal },
  { workspaceEyePreviewerState: 'export-exporting-one', eyePreviewerChoiceLabel: 'Exporting One Note', EyePreviewerChoiceIcon: Hourglass, eyePreviewerGroupHeading: 'Exports · Results' },
  { workspaceEyePreviewerState: 'export-exporting-several', eyePreviewerChoiceLabel: 'Exporting 3 of 9', EyePreviewerChoiceIcon: Hourglass },
  { workspaceEyePreviewerState: 'export-fonts-question', eyePreviewerChoiceLabel: 'PDF Asks About Fonts', EyePreviewerChoiceIcon: FileType },
  { workspaceEyePreviewerState: 'export-downloaded', eyePreviewerChoiceLabel: 'Downloaded', EyePreviewerChoiceIcon: Download },
  { workspaceEyePreviewerState: 'export-saved', eyePreviewerChoiceLabel: 'Saved', EyePreviewerChoiceIcon: Save },
  { workspaceEyePreviewerState: 'export-saved-with-notices', eyePreviewerChoiceLabel: 'Saved, with Notices', EyePreviewerChoiceIcon: ListChecks },
  { workspaceEyePreviewerState: 'export-cancelled', eyePreviewerChoiceLabel: 'Export Cancelled', EyePreviewerChoiceIcon: Ban },
  { workspaceEyePreviewerState: 'export-failed', eyePreviewerChoiceLabel: 'Export Stopped', EyePreviewerChoiceIcon: CircleAlert },
  { workspaceEyePreviewerState: 'device-log-lines', eyePreviewerChoiceLabel: 'Lines, Newest First', EyePreviewerChoiceIcon: ScrollText, eyePreviewerGroupHeading: 'Exports · Device Log' },
  { workspaceEyePreviewerState: 'device-log-reading', eyePreviewerChoiceLabel: 'Reading the Log', EyePreviewerChoiceIcon: Hourglass },
  { workspaceEyePreviewerState: 'device-log-empty', eyePreviewerChoiceLabel: 'Nothing Written Yet', EyePreviewerChoiceIcon: FileText },
  { workspaceEyePreviewerState: 'device-log-unreadable', eyePreviewerChoiceLabel: 'Couldn’t Be Read', EyePreviewerChoiceIcon: CircleAlert },
  { workspaceEyePreviewerState: 'vault-sync-synced', eyePreviewerChoiceLabel: 'Synced', EyePreviewerChoiceIcon: Cloud, eyePreviewerGroupHeading: 'Sync in a Vault · Status Bar' },
  { workspaceEyePreviewerState: 'vault-sync-syncing-soon', eyePreviewerChoiceLabel: 'Syncing Soon', EyePreviewerChoiceIcon: Hourglass },
  { workspaceEyePreviewerState: 'vault-sync-waiting-for-sync-now', eyePreviewerChoiceLabel: 'Waiting for Sync Now', EyePreviewerChoiceIcon: RefreshCw },
  { workspaceEyePreviewerState: 'vault-sync-storage-full', eyePreviewerChoiceLabel: 'Storage Full', EyePreviewerChoiceIcon: HardDrive },
  { workspaceEyePreviewerState: 'vault-sync-paused-here', eyePreviewerChoiceLabel: 'Paused on This Device', EyePreviewerChoiceIcon: CloudOff },
  { workspaceEyePreviewerState: 'vault-sync-to-review', eyePreviewerChoiceLabel: 'Notes to Review', EyePreviewerChoiceIcon: GitMerge },
  { workspaceEyePreviewerState: 'vault-sync-subscription-ended', eyePreviewerChoiceLabel: 'Plan Ended', EyePreviewerChoiceIcon: Ban },
  { workspaceEyePreviewerState: 'vault-sync-account-closed', eyePreviewerChoiceLabel: 'Account Closed', EyePreviewerChoiceIcon: Ban },
  { workspaceEyePreviewerState: 'vault-sync-locked', eyePreviewerChoiceLabel: 'Locked', EyePreviewerChoiceIcon: Lock },
  { workspaceEyePreviewerState: 'vault-sync-syncing', eyePreviewerChoiceLabel: 'Syncing', EyePreviewerChoiceIcon: RefreshCw },
  { workspaceEyePreviewerState: 'vault-sync-offline', eyePreviewerChoiceLabel: 'Offline', EyePreviewerChoiceIcon: CloudOff },
  { workspaceEyePreviewerState: 'vault-sync-signed-out', eyePreviewerChoiceLabel: 'Signed Out', EyePreviewerChoiceIcon: LogOut },
  { workspaceEyePreviewerState: 'vault-sync-file-list-full', eyePreviewerChoiceLabel: 'File List Full', EyePreviewerChoiceIcon: ListX },
  { workspaceEyePreviewerState: 'vault-sync-paused-for-maintenance', eyePreviewerChoiceLabel: 'Paused for Maintenance', EyePreviewerChoiceIcon: Hourglass },
  { workspaceEyePreviewerState: 'vault-sync-files-missing', eyePreviewerChoiceLabel: 'Files Missing Here', EyePreviewerChoiceIcon: FileX, eyePreviewerGroupHeading: 'Sync in a Vault · Dialogs' },
  { workspaceEyePreviewerState: 'vault-sync-turn-on', eyePreviewerChoiceLabel: 'Turn On Sync', EyePreviewerChoiceIcon: CloudCog },
  { workspaceEyePreviewerState: 'vault-sync-conflicts', eyePreviewerChoiceLabel: 'Notes in Conflict', EyePreviewerChoiceIcon: GitMerge },
  { workspaceEyePreviewerState: 'vault-sync-conflict-note', eyePreviewerChoiceLabel: 'One Note’s Versions', EyePreviewerChoiceIcon: GitMerge },
  { workspaceEyePreviewerState: 'vault-sync-version-history', eyePreviewerChoiceLabel: 'Version History', EyePreviewerChoiceIcon: History },
  { workspaceEyePreviewerState: 'vault-sync-change-encryption', eyePreviewerChoiceLabel: 'Change Encryption', EyePreviewerChoiceIcon: KeyRound },
  { workspaceEyePreviewerState: 'vault-sync-files-missing-confirm', eyePreviewerChoiceLabel: 'Missing: Deleted Everywhere?', EyePreviewerChoiceIcon: Trash2 },
  { workspaceEyePreviewerState: 'vault-sync-files-missing-running', eyePreviewerChoiceLabel: 'Missing: Running', EyePreviewerChoiceIcon: Hourglass },
  { workspaceEyePreviewerState: 'vault-sync-files-missing-failed', eyePreviewerChoiceLabel: 'Missing: Failed', EyePreviewerChoiceIcon: CircleAlert },
  { workspaceEyePreviewerState: 'vault-sync-turn-on-end-to-end', eyePreviewerChoiceLabel: 'End-to-End Chosen', EyePreviewerChoiceIcon: Lock, eyePreviewerGroupHeading: 'Sync in a Vault · Turn On' },
  { workspaceEyePreviewerState: 'vault-sync-turn-on-passphrase', eyePreviewerChoiceLabel: 'Choose a Passphrase', EyePreviewerChoiceIcon: KeyRound },
  { workspaceEyePreviewerState: 'vault-sync-turn-on-running', eyePreviewerChoiceLabel: 'Start Syncing Running', EyePreviewerChoiceIcon: Hourglass },
  { workspaceEyePreviewerState: 'vault-sync-turn-on-failed', eyePreviewerChoiceLabel: 'Start Syncing Failed', EyePreviewerChoiceIcon: CircleAlert },
  { workspaceEyePreviewerState: 'vault-sync-turn-on-confirm', eyePreviewerChoiceLabel: 'Confirm It’s You', EyePreviewerChoiceIcon: KeyRound },
  { workspaceEyePreviewerState: 'vault-sync-turn-on-end-to-end-on-disk', eyePreviewerChoiceLabel: 'A Vault End-to-End on Disk', EyePreviewerChoiceIcon: Lock },
  { workspaceEyePreviewerState: 'vault-sync-end-to-end-sync-page', eyePreviewerChoiceLabel: 'Sync Page, End-to-End on Disk', EyePreviewerChoiceIcon: Lock },
  { workspaceEyePreviewerState: 'vault-sync-turn-on-uploading', eyePreviewerChoiceLabel: 'Uploading 12 of 40', EyePreviewerChoiceIcon: CloudDownload },
  { workspaceEyePreviewerState: 'vault-sync-turn-on-up-to-date', eyePreviewerChoiceLabel: 'Up to Date', EyePreviewerChoiceIcon: Check },
  { workspaceEyePreviewerState: 'vault-sync-change-passphrase', eyePreviewerChoiceLabel: 'Change the Passphrase', EyePreviewerChoiceIcon: KeyRound, eyePreviewerGroupHeading: 'Sync in a Vault · Passphrase and Kind' },
  { workspaceEyePreviewerState: 'vault-sync-change-passphrase-wrong', eyePreviewerChoiceLabel: 'Wrong Current Passphrase', EyePreviewerChoiceIcon: ShieldAlert },
  { workspaceEyePreviewerState: 'vault-sync-change-passphrase-confirm', eyePreviewerChoiceLabel: 'Confirm It’s You', EyePreviewerChoiceIcon: LogIn },
  { workspaceEyePreviewerState: 'vault-sync-change-passphrase-done', eyePreviewerChoiceLabel: 'Passphrase Changed', EyePreviewerChoiceIcon: Check },
  { workspaceEyePreviewerState: 'vault-sync-change-encryption-passphrase', eyePreviewerChoiceLabel: 'Kind: Choose a Passphrase', EyePreviewerChoiceIcon: KeyRound },
  { workspaceEyePreviewerState: 'vault-sync-change-encryption-confirm', eyePreviewerChoiceLabel: 'Kind: Confirm It’s You', EyePreviewerChoiceIcon: LogIn },
  { workspaceEyePreviewerState: 'vault-sync-change-encryption-running', eyePreviewerChoiceLabel: 'Kind: Changing', EyePreviewerChoiceIcon: Hourglass },
  { workspaceEyePreviewerState: 'vault-sync-change-encryption-done', eyePreviewerChoiceLabel: 'Kind: Changed', EyePreviewerChoiceIcon: Check },
  { workspaceEyePreviewerState: 'vault-sync-change-encryption-failed', eyePreviewerChoiceLabel: 'Kind: Failed', EyePreviewerChoiceIcon: CircleAlert },
  { workspaceEyePreviewerState: 'vault-sync-change-encryption-refused-on-disk', eyePreviewerChoiceLabel: 'Kind: Refused, Encrypted on Disk', EyePreviewerChoiceIcon: Ban },
  { workspaceEyePreviewerState: 'vault-sync-page-sync-now-running', eyePreviewerChoiceLabel: 'Sync Now Running', EyePreviewerChoiceIcon: RefreshCw, eyePreviewerGroupHeading: 'Sync in a Vault · Page Actions' },
  { workspaceEyePreviewerState: 'vault-sync-page-sync-now-failed', eyePreviewerChoiceLabel: 'Sync Now Failed', EyePreviewerChoiceIcon: CircleAlert },
  { workspaceEyePreviewerState: 'vault-sync-page-sync-mode-changing', eyePreviewerChoiceLabel: 'Sync Automatically Changing', EyePreviewerChoiceIcon: Hourglass },
  { workspaceEyePreviewerState: 'vault-sync-page-sync-mode-failed', eyePreviewerChoiceLabel: 'Sync Automatically Failed', EyePreviewerChoiceIcon: CircleAlert },
  { workspaceEyePreviewerState: 'vault-sync-page-vaults-reading', eyePreviewerChoiceLabel: 'Reading Synced Vaults', EyePreviewerChoiceIcon: Hourglass },
  { workspaceEyePreviewerState: 'vault-sync-page-vaults-failed', eyePreviewerChoiceLabel: 'Synced Vaults Not Read', EyePreviewerChoiceIcon: CloudOff },
  { workspaceEyePreviewerState: 'vault-sync-page-vault-removing', eyePreviewerChoiceLabel: 'A Vault Being Removed', EyePreviewerChoiceIcon: Hourglass },
  { workspaceEyePreviewerState: 'vault-sync-page-vault-remove-confirm', eyePreviewerChoiceLabel: 'Remove from Sync?', EyePreviewerChoiceIcon: Trash2 },
  { workspaceEyePreviewerState: 'vault-sync-page-vault-remove-sign-in-waiting', eyePreviewerChoiceLabel: 'Removal: Waiting for Sign-In', EyePreviewerChoiceIcon: LogIn },
  { workspaceEyePreviewerState: 'vault-sync-page-vault-remove-sign-in-tab-blocked', eyePreviewerChoiceLabel: 'Removal: Sign-In Tab Blocked', EyePreviewerChoiceIcon: Ban },
  { workspaceEyePreviewerState: 'vault-sync-page-vault-remove-failed', eyePreviewerChoiceLabel: 'Removal Failed', EyePreviewerChoiceIcon: CircleAlert },
  { workspaceEyePreviewerState: 'vault-sync-page-free-up-space-deleting', eyePreviewerChoiceLabel: 'Free Up Space Deleting', EyePreviewerChoiceIcon: Trash2 },
  { workspaceEyePreviewerState: 'vault-sync-account-closed-sign-out-running', eyePreviewerChoiceLabel: 'Account Closed: Signing Out', EyePreviewerChoiceIcon: LogOut },
  { workspaceEyePreviewerState: 'vault-sync-account-closed-sign-out-failed', eyePreviewerChoiceLabel: 'Account Closed: Sign Out Failed', EyePreviewerChoiceIcon: CircleAlert },
  { workspaceEyePreviewerState: 'vault-sync-conflict-note-reading', eyePreviewerChoiceLabel: 'Reading the Versions', EyePreviewerChoiceIcon: Hourglass, eyePreviewerGroupHeading: 'Sync in a Vault · Conflict Window' },
  { workspaceEyePreviewerState: 'vault-sync-conflict-note-keeping', eyePreviewerChoiceLabel: 'Keeping a Version', EyePreviewerChoiceIcon: GitMerge },
  { workspaceEyePreviewerState: 'vault-sync-conflict-note-keep-failed', eyePreviewerChoiceLabel: 'Keeping Failed', EyePreviewerChoiceIcon: CircleAlert },
  { workspaceEyePreviewerState: 'phone-files-place', eyePreviewerChoiceLabel: 'Files', EyePreviewerChoiceIcon: FolderTree, eyePreviewerGroupHeading: 'Phone · Places', isEyePreviewerChoiceForPhoneLayoutOnly: true },
  { workspaceEyePreviewerState: 'phone-files-empty-vault', eyePreviewerChoiceLabel: 'Files: Empty Vault', EyePreviewerChoiceIcon: FolderOpen, isEyePreviewerChoiceForPhoneLayoutOnly: true },
  { workspaceEyePreviewerState: 'phone-note-no-note-open', eyePreviewerChoiceLabel: 'Note: No Note Open', EyePreviewerChoiceIcon: BookOpen, isEyePreviewerChoiceForPhoneLayoutOnly: true },
  { workspaceEyePreviewerState: 'phone-note-changes-waiting', eyePreviewerChoiceLabel: 'Note: Changes Waiting', EyePreviewerChoiceIcon: ListChecks, isEyePreviewerChoiceForPhoneLayoutOnly: true },
  { workspaceEyePreviewerState: 'phone-assistant-place', eyePreviewerChoiceLabel: 'Assistant', EyePreviewerChoiceIcon: Sparkles, isEyePreviewerChoiceForPhoneLayoutOnly: true },
  { workspaceEyePreviewerState: 'phone-assistant-sessions', eyePreviewerChoiceLabel: 'Assistant: Sessions', EyePreviewerChoiceIcon: History, isEyePreviewerChoiceForPhoneLayoutOnly: true },
  { workspaceEyePreviewerState: 'phone-assistant-usage', eyePreviewerChoiceLabel: 'Assistant: Usage', EyePreviewerChoiceIcon: ChartNoAxesColumn, isEyePreviewerChoiceForPhoneLayoutOnly: true },
  { workspaceEyePreviewerState: 'phone-more-menu', eyePreviewerChoiceLabel: 'Note: More Menu', EyePreviewerChoiceIcon: ListChecks, isEyePreviewerChoiceForPhoneLayoutOnly: true },
  { workspaceEyePreviewerState: 'phone-more-menu-note-locked', eyePreviewerChoiceLabel: 'Note: More Menu, Note Locked', EyePreviewerChoiceIcon: Lock, isEyePreviewerChoiceForPhoneLayoutOnly: true },
  { workspaceEyePreviewerState: 'phone-export-sheet', eyePreviewerChoiceLabel: 'Note: Export Sheet', EyePreviewerChoiceIcon: Share, isEyePreviewerChoiceForPhoneLayoutOnly: true },
  { workspaceEyePreviewerState: 'phone-move-to-trash', eyePreviewerChoiceLabel: 'Note: Move to Trash?', EyePreviewerChoiceIcon: Trash2, isEyePreviewerChoiceForPhoneLayoutOnly: true },
  { workspaceEyePreviewerState: 'phone-rename-from-more', eyePreviewerChoiceLabel: 'Rename from More', EyePreviewerChoiceIcon: PenLine, isEyePreviewerChoiceForPhoneLayoutOnly: true },
  { workspaceEyePreviewerState: 'phone-more-menu-folder-locked', eyePreviewerChoiceLabel: 'Note: More, Folder Locked', EyePreviewerChoiceIcon: Lock, isEyePreviewerChoiceForPhoneLayoutOnly: true },
  { workspaceEyePreviewerState: 'phone-close-question', eyePreviewerChoiceLabel: 'Close Vault? from Files', EyePreviewerChoiceIcon: LogOut, isEyePreviewerChoiceForPhoneLayoutOnly: true },
  { workspaceEyePreviewerState: 'phone-settings-place', eyePreviewerChoiceLabel: 'Settings List', EyePreviewerChoiceIcon: Settings, eyePreviewerGroupHeading: 'Phone · Settings Place', isEyePreviewerChoiceForPhoneLayoutOnly: true },
  { workspaceEyePreviewerState: 'phone-settings-place-end-to-end', eyePreviewerChoiceLabel: 'Settings List with Lock Now', EyePreviewerChoiceIcon: Lock, isEyePreviewerChoiceForPhoneLayoutOnly: true },
  { workspaceEyePreviewerState: 'phone-settings-page-settings', eyePreviewerChoiceLabel: 'Settings Page', EyePreviewerChoiceIcon: Settings, isEyePreviewerChoiceForPhoneLayoutOnly: true },
  { workspaceEyePreviewerState: 'phone-settings-page-accessibility', eyePreviewerChoiceLabel: 'Accessibility Page', EyePreviewerChoiceIcon: Accessibility, isEyePreviewerChoiceForPhoneLayoutOnly: true },
  { workspaceEyePreviewerState: 'phone-settings-page-ai-provider', eyePreviewerChoiceLabel: 'AI Provider Page', EyePreviewerChoiceIcon: Sparkles, isEyePreviewerChoiceForPhoneLayoutOnly: true },
  { workspaceEyePreviewerState: 'note-md-code', eyePreviewerChoiceLabel: 'Note Open · MD Code', EyePreviewerChoiceIcon: Code, eyePreviewerGroupHeading: 'Workspace · Notes' },
  { workspaceEyePreviewerState: 'note-md-view', eyePreviewerChoiceLabel: 'Note Open · MD View', EyePreviewerChoiceIcon: Eye },
  { workspaceEyePreviewerState: 'note-loading', eyePreviewerChoiceLabel: 'Note Opening', EyePreviewerChoiceIcon: Hourglass },
  { workspaceEyePreviewerState: 'note-load-failed', eyePreviewerChoiceLabel: 'Note Couldn’t Be Opened', EyePreviewerChoiceIcon: FileX },
  { workspaceEyePreviewerState: 'note-unsaved', eyePreviewerChoiceLabel: 'Unsaved Changes', EyePreviewerChoiceIcon: PenLine },
  { workspaceEyePreviewerState: 'note-saving', eyePreviewerChoiceLabel: 'Saving', EyePreviewerChoiceIcon: Save },
  { workspaceEyePreviewerState: 'note-save-failed', eyePreviewerChoiceLabel: 'Not Saved · Try Again', EyePreviewerChoiceIcon: FileWarning },
  { workspaceEyePreviewerState: 'note-locked', eyePreviewerChoiceLabel: 'Note Locked · MD View', EyePreviewerChoiceIcon: Lock },
  { workspaceEyePreviewerState: 'note-md-code-locked', eyePreviewerChoiceLabel: 'Note Locked · MD Code', EyePreviewerChoiceIcon: Lock },
  { workspaceEyePreviewerState: 'note-locked-by-folder', eyePreviewerChoiceLabel: 'Locked with Its Folder', EyePreviewerChoiceIcon: FolderLock },
  { workspaceEyePreviewerState: 'no-note-open', eyePreviewerChoiceLabel: 'No Note Open', EyePreviewerChoiceIcon: BookOpen },
  { workspaceEyePreviewerState: 'many-notes-open', eyePreviewerChoiceLabel: 'Many Notes Open', EyePreviewerChoiceIcon: Files },
  { workspaceEyePreviewerState: 'note-tabs-stacked', eyePreviewerChoiceLabel: 'Stacked Tabs', EyePreviewerChoiceIcon: Layers },
  { workspaceEyePreviewerState: 'note-open-failed-gone', eyePreviewerChoiceLabel: 'Couldn’t Open, Gone from the List', EyePreviewerChoiceIcon: FileX },
  { workspaceEyePreviewerState: 'tabs-same-title', eyePreviewerChoiceLabel: 'Two Tabs Named Inbox', EyePreviewerChoiceIcon: Files },
  {
    workspaceEyePreviewerState: 'note-save-clash-changed-elsewhere',
    eyePreviewerChoiceLabel: 'Changed Elsewhere Too',
    EyePreviewerChoiceIcon: GitMerge,
    eyePreviewerGroupHeading: 'Workspace · Save Clash',
  },
  { workspaceEyePreviewerState: 'note-save-clash-deleted-elsewhere', eyePreviewerChoiceLabel: 'Moved or Deleted Elsewhere', EyePreviewerChoiceIcon: FileX },
  { workspaceEyePreviewerState: 'note-save-clash-several', eyePreviewerChoiceLabel: 'Several Clashes', EyePreviewerChoiceIcon: GitMerge },
  { workspaceEyePreviewerState: 'note-save-clash-put-away', eyePreviewerChoiceLabel: 'Put Away with Not Now', EyePreviewerChoiceIcon: EyeOff },
  { workspaceEyePreviewerState: 'note-check-emptied', eyePreviewerChoiceLabel: 'Emptied by Another App', EyePreviewerChoiceIcon: FileWarning, eyePreviewerGroupHeading: 'Workspace · Note Checks' },
  { workspaceEyePreviewerState: 'note-check-damaged', eyePreviewerChoiceLabel: 'Damaged by a Power Cut', EyePreviewerChoiceIcon: FileX },
  { workspaceEyePreviewerState: 'note-check-bringing-back', eyePreviewerChoiceLabel: 'Being Brought Back', EyePreviewerChoiceIcon: Hourglass },
  { workspaceEyePreviewerState: 'note-check-restored', eyePreviewerChoiceLabel: 'Restored After a Power Cut', EyePreviewerChoiceIcon: Check },
  { workspaceEyePreviewerState: 'note-check-choice-running', eyePreviewerChoiceLabel: 'A Choice Running', EyePreviewerChoiceIcon: RotateCw },
  { workspaceEyePreviewerState: 'note-check-choice-failed', eyePreviewerChoiceLabel: 'A Choice Failed', EyePreviewerChoiceIcon: CircleAlert },
  { workspaceEyePreviewerState: 'note-check-several-notes', eyePreviewerChoiceLabel: 'Several Notes to Review', EyePreviewerChoiceIcon: Files },
  { workspaceEyePreviewerState: 'note-check-put-away', eyePreviewerChoiceLabel: 'A Card Put Away', EyePreviewerChoiceIcon: EyeOff },
  { workspaceEyePreviewerState: 'note-check-recovery-copy-found', eyePreviewerChoiceLabel: 'Unsaved Changes Found', EyePreviewerChoiceIcon: History },
  {
    workspaceEyePreviewerState: 'note-check-newer-changes',
    eyePreviewerChoiceLabel: 'Newer Changes Found',
    EyePreviewerChoiceIcon: FileText,
    isEyePreviewerChoiceForDesktopAppOnly: true,
  },
  { workspaceEyePreviewerState: 'file-list-reading', eyePreviewerChoiceLabel: 'Reading the Folder', EyePreviewerChoiceIcon: FolderSearch, eyePreviewerGroupHeading: 'Workspace · File List' },
  { workspaceEyePreviewerState: 'file-list-failed', eyePreviewerChoiceLabel: 'Notes Couldn’t Be Listed', EyePreviewerChoiceIcon: FolderX },
  { workspaceEyePreviewerState: 'vault-empty', eyePreviewerChoiceLabel: 'Empty Vault', EyePreviewerChoiceIcon: FolderOpen },
  { workspaceEyePreviewerState: 'file-list-search-by-name', eyePreviewerChoiceLabel: 'Search by Name', EyePreviewerChoiceIcon: Search },
  { workspaceEyePreviewerState: 'file-list-search-no-match', eyePreviewerChoiceLabel: 'Search Finds Nothing', EyePreviewerChoiceIcon: SearchX },
  { workspaceEyePreviewerState: 'file-list-search-in-note-text', eyePreviewerChoiceLabel: 'Search in Note Text', EyePreviewerChoiceIcon: Search },
  { workspaceEyePreviewerState: 'file-list-backlinks', eyePreviewerChoiceLabel: 'Backlinks', EyePreviewerChoiceIcon: Link2 },
  { workspaceEyePreviewerState: 'file-list-no-backlinks', eyePreviewerChoiceLabel: 'No Backlinks', EyePreviewerChoiceIcon: Link2Off },
  { workspaceEyePreviewerState: 'file-list-this-note-folded', eyePreviewerChoiceLabel: 'This Note Folded', EyePreviewerChoiceIcon: ChevronRight },
  { workspaceEyePreviewerState: 'file-list-import-running', eyePreviewerChoiceLabel: 'Import Running', EyePreviewerChoiceIcon: Hourglass },
  { workspaceEyePreviewerState: 'vault-templates-gallery', eyePreviewerChoiceLabel: 'Templates', EyePreviewerChoiceIcon: LayoutTemplate, eyePreviewerGroupHeading: 'Workspace · Import from Template' },
  { workspaceEyePreviewerState: 'vault-templates-import-into-vault', eyePreviewerChoiceLabel: 'Import into This Vault', EyePreviewerChoiceIcon: Download },
  { workspaceEyePreviewerState: 'vault-templates-import-failed', eyePreviewerChoiceLabel: 'Import Failed', EyePreviewerChoiceIcon: CircleAlert },
  { workspaceEyePreviewerState: 'vault-templates-importing', eyePreviewerChoiceLabel: 'Writing the Files', EyePreviewerChoiceIcon: Hourglass },
  { workspaceEyePreviewerState: 'vault-templates-imported', eyePreviewerChoiceLabel: 'Imported, Opening Its Note', EyePreviewerChoiceIcon: Check },
  { workspaceEyePreviewerState: 'window-media', eyePreviewerChoiceLabel: 'Media Window', EyePreviewerChoiceIcon: Image, eyePreviewerGroupHeading: 'Workspace · Note Windows' },
  { workspaceEyePreviewerState: 'window-media-pictures', eyePreviewerChoiceLabel: 'Media Window · Pictures', EyePreviewerChoiceIcon: Image },
  { workspaceEyePreviewerState: 'window-media-adding', eyePreviewerChoiceLabel: 'Media Window · Adding', EyePreviewerChoiceIcon: Hourglass },
  { workspaceEyePreviewerState: 'window-diagram-add', eyePreviewerChoiceLabel: 'Add Diagram', EyePreviewerChoiceIcon: Workflow },
  { workspaceEyePreviewerState: 'window-diagram-edit', eyePreviewerChoiceLabel: 'Edit Diagram', EyePreviewerChoiceIcon: Workflow },
  { workspaceEyePreviewerState: 'window-table-cell-menu', eyePreviewerChoiceLabel: 'Table Cell Menu', EyePreviewerChoiceIcon: Table },
  { workspaceEyePreviewerState: 'focus-mode', eyePreviewerChoiceLabel: 'Focus Mode', EyePreviewerChoiceIcon: Maximize2, eyePreviewerGroupHeading: 'Workspace · Window' },
  { workspaceEyePreviewerState: 'opening-screen-starting', eyePreviewerChoiceLabel: 'Opening Screen · Starting', EyePreviewerChoiceIcon: Hourglass },
  { workspaceEyePreviewerState: 'opening-screen-vault', eyePreviewerChoiceLabel: 'Opening Screen · A Vault', EyePreviewerChoiceIcon: FolderOpen },
  {
    workspaceEyePreviewerState: 'close-vault-question',
    eyePreviewerChoiceLabel: 'Close Vault?',
    EyePreviewerChoiceIcon: LogOut,
    eyePreviewerGroupHeading: 'Workspace · Close Question',
  },
  { workspaceEyePreviewerState: 'close-question-changed-elsewhere', eyePreviewerChoiceLabel: 'Changes Need Review', EyePreviewerChoiceIcon: GitMerge },
  { workspaceEyePreviewerState: 'close-question-moved-elsewhere', eyePreviewerChoiceLabel: 'Moved or Deleted Elsewhere', EyePreviewerChoiceIcon: FileX },
  { workspaceEyePreviewerState: 'close-question-not-saved', eyePreviewerChoiceLabel: 'Note Not Saved', EyePreviewerChoiceIcon: FileWarning },
  { workspaceEyePreviewerState: 'close-question-not-saved-no-recovery-copy', eyePreviewerChoiceLabel: 'Not Saved, No Recovery Copy', EyePreviewerChoiceIcon: FileWarning },
  { workspaceEyePreviewerState: 'close-question-still-saving', eyePreviewerChoiceLabel: 'Note Still Saving', EyePreviewerChoiceIcon: Save },
  { workspaceEyePreviewerState: 'close-question-several-notes', eyePreviewerChoiceLabel: 'Several Notes', EyePreviewerChoiceIcon: Files },
  { workspaceEyePreviewerState: 'close-question-before-locking', eyePreviewerChoiceLabel: 'Before Locking', EyePreviewerChoiceIcon: Lock },
  {
    workspaceEyePreviewerState: 'close-question-before-closing-papeliz',
    eyePreviewerChoiceLabel: 'Before Closing Papeliz',
    EyePreviewerChoiceIcon: AppWindow,
    isEyePreviewerChoiceForDesktopAppOnly: true,
  },
  { workspaceEyePreviewerState: 'close-question-before-encryption-change', eyePreviewerChoiceLabel: 'Before Changing Encryption', EyePreviewerChoiceIcon: KeyRound },
  {
    workspaceEyePreviewerState: 'sample-vault-open',
    eyePreviewerChoiceLabel: 'Sample Vault Open',
    EyePreviewerChoiceIcon: FileText,
    eyePreviewerGroupHeading: 'Workspace · Sample Vault',
  },
  { workspaceEyePreviewerState: 'sample-vault-close-question', eyePreviewerChoiceLabel: 'Close the Sample?', EyePreviewerChoiceIcon: LogOut },
  { workspaceEyePreviewerState: 'sample-vault-settings', eyePreviewerChoiceLabel: 'Its Fixed Name', EyePreviewerChoiceIcon: Settings },
  { workspaceEyePreviewerState: 'sample-vault-switch-question', eyePreviewerChoiceLabel: 'Leaving It from the Switcher', EyePreviewerChoiceIcon: LogOut },
  { workspaceEyePreviewerState: 'sample-vault-sync-page', eyePreviewerChoiceLabel: 'On the Sync Page', EyePreviewerChoiceIcon: RefreshCw },
  {
    workspaceEyePreviewerState: 'single-file-open',
    eyePreviewerChoiceLabel: 'A File Open on Its Own',
    EyePreviewerChoiceIcon: FileText,
    eyePreviewerGroupHeading: 'Workspace · File on Its Own',
  },
  { workspaceEyePreviewerState: 'single-file-chip-menu', eyePreviewerChoiceLabel: 'The File Menu', EyePreviewerChoiceIcon: Files },
  { workspaceEyePreviewerState: 'single-file-close-question', eyePreviewerChoiceLabel: 'Close File?', EyePreviewerChoiceIcon: LogOut },
  { workspaceEyePreviewerState: 'single-file-add-to-vault', eyePreviewerChoiceLabel: 'Add to a Vault', EyePreviewerChoiceIcon: FolderPlus },
  { workspaceEyePreviewerState: 'single-file-add-to-vault-no-vault', eyePreviewerChoiceLabel: 'Add to a Vault, No Vault Yet', EyePreviewerChoiceIcon: FolderPlus },
  {
    workspaceEyePreviewerState: 'text-file-json',
    eyePreviewerChoiceLabel: 'JSON File in Front',
    EyePreviewerChoiceIcon: Code,
    eyePreviewerGroupHeading: 'Workspace · Text Files',
  },
  { workspaceEyePreviewerState: 'text-file-json-broken', eyePreviewerChoiceLabel: 'JSON with a Mistake', EyePreviewerChoiceIcon: CircleAlert },
  { workspaceEyePreviewerState: 'text-file-plain', eyePreviewerChoiceLabel: 'Plain Text File', EyePreviewerChoiceIcon: FileType },
  { workspaceEyePreviewerState: 'text-file-opening', eyePreviewerChoiceLabel: 'Text File Opening', EyePreviewerChoiceIcon: Hourglass },
  { workspaceEyePreviewerState: 'text-file-open-failed', eyePreviewerChoiceLabel: 'Text File Gone', EyePreviewerChoiceIcon: FileX },
  {
    workspaceEyePreviewerState: 'switcher-menu',
    eyePreviewerChoiceLabel: 'Recent Vaults',
    EyePreviewerChoiceIcon: FolderOpen,
    eyePreviewerGroupHeading: 'Workspace · Vault Switcher',
  },
  { workspaceEyePreviewerState: 'switcher-menu-reading', eyePreviewerChoiceLabel: 'While It Reads', EyePreviewerChoiceIcon: Hourglass },
  { workspaceEyePreviewerState: 'switcher-menu-badges', eyePreviewerChoiceLabel: 'Every Badge', EyePreviewerChoiceIcon: Layers },
  { workspaceEyePreviewerState: 'switcher-show-in-explorer', eyePreviewerChoiceLabel: 'Show in Explorer', EyePreviewerChoiceIcon: FolderSearch, isEyePreviewerChoiceForDesktopAppOnly: true },
  { workspaceEyePreviewerState: 'assistant-not-set-up', eyePreviewerChoiceLabel: 'Not Set Up', EyePreviewerChoiceIcon: KeyRound, eyePreviewerGroupHeading: 'AI Assistant · Chat' },
  { workspaceEyePreviewerState: 'assistant-ready', eyePreviewerChoiceLabel: 'Ready, No Chat Yet', EyePreviewerChoiceIcon: Sparkles },
  { workspaceEyePreviewerState: 'assistant-answered', eyePreviewerChoiceLabel: 'Answer, with Notes It Read', EyePreviewerChoiceIcon: MessageSquare },
  { workspaceEyePreviewerState: 'assistant-writing', eyePreviewerChoiceLabel: 'Writing an Answer', EyePreviewerChoiceIcon: RotateCw },
  { workspaceEyePreviewerState: 'assistant-changes-waiting', eyePreviewerChoiceLabel: 'Changes Waiting', EyePreviewerChoiceIcon: ListChecks },
  { workspaceEyePreviewerState: 'assistant-provider-error', eyePreviewerChoiceLabel: 'Provider Refused the Key', EyePreviewerChoiceIcon: Ban },
  { workspaceEyePreviewerState: 'assistant-chat-no-note-open', eyePreviewerChoiceLabel: 'No Note Open', EyePreviewerChoiceIcon: BookOpen, eyePreviewerGroupHeading: 'AI Assistant · Chat Box' },
  { workspaceEyePreviewerState: 'assistant-chat-half-set-up', eyePreviewerChoiceLabel: 'Half Set Up', EyePreviewerChoiceIcon: KeyRound },
  { workspaceEyePreviewerState: 'assistant-chat-mode-write', eyePreviewerChoiceLabel: 'Write Mode', EyePreviewerChoiceIcon: PenLine },
  { workspaceEyePreviewerState: 'assistant-chat-write-bypass', eyePreviewerChoiceLabel: 'Write with Bypass', EyePreviewerChoiceIcon: ShieldAlert },
  { workspaceEyePreviewerState: 'assistant-chat-sees-whole-vault', eyePreviewerChoiceLabel: 'Sees the Whole Vault', EyePreviewerChoiceIcon: FolderTree },
  { workspaceEyePreviewerState: 'assistant-chat-sees-open-notes', eyePreviewerChoiceLabel: 'Sees Open Notes', EyePreviewerChoiceIcon: Files },
  { workspaceEyePreviewerState: 'assistant-chat-typed', eyePreviewerChoiceLabel: 'Something Typed', EyePreviewerChoiceIcon: TextCursorInput },
  { workspaceEyePreviewerState: 'assistant-chat-steer-or-queue', eyePreviewerChoiceLabel: 'Steer or Queue', EyePreviewerChoiceIcon: RotateCw },
  { workspaceEyePreviewerState: 'assistant-chat-queued', eyePreviewerChoiceLabel: 'Messages Queued', EyePreviewerChoiceIcon: ListChecks },
  { workspaceEyePreviewerState: 'assistant-chat-files-waiting', eyePreviewerChoiceLabel: 'Files Waiting', EyePreviewerChoiceIcon: Upload },
  { workspaceEyePreviewerState: 'assistant-chat-selection', eyePreviewerChoiceLabel: 'A Selection', EyePreviewerChoiceIcon: TextCursorInput },
  { workspaceEyePreviewerState: 'assistant-chat-model-menu', eyePreviewerChoiceLabel: 'Model Menu', EyePreviewerChoiceIcon: SlidersHorizontal },
  { workspaceEyePreviewerState: 'assistant-chat-no-model-on', eyePreviewerChoiceLabel: 'No Model On', EyePreviewerChoiceIcon: Ban },
  { workspaceEyePreviewerState: 'assistant-chat-model-chip-contributor', eyePreviewerChoiceLabel: 'A Contributor Model', EyePreviewerChoiceIcon: SlidersHorizontal },
  { workspaceEyePreviewerState: 'assistant-chat-imagine-tab-plan-building', eyePreviewerChoiceLabel: 'Imagine Tab, a Plan Building', EyePreviewerChoiceIcon: Image },
  { workspaceEyePreviewerState: 'assistant-chat-imagine-tab-plan-waiting', eyePreviewerChoiceLabel: 'Imagine Tab, a Plan Waiting', EyePreviewerChoiceIcon: Image },
  { workspaceEyePreviewerState: 'assistant-chat-waiting-for-reply', eyePreviewerChoiceLabel: 'Waiting for the Reply', EyePreviewerChoiceIcon: Hourglass, eyePreviewerGroupHeading: 'AI Assistant · Conversation' },
  { workspaceEyePreviewerState: 'assistant-chat-message-kinds', eyePreviewerChoiceLabel: 'Selection, Files and Steered', EyePreviewerChoiceIcon: MessageSquare },
  { workspaceEyePreviewerState: 'assistant-chat-look-ups-failed', eyePreviewerChoiceLabel: 'A Look-Up Failed', EyePreviewerChoiceIcon: CircleAlert },
  { workspaceEyePreviewerState: 'assistant-chat-not-a-plan', eyePreviewerChoiceLabel: 'A Plan Answer, Not a Plan', EyePreviewerChoiceIcon: ListX },
  { workspaceEyePreviewerState: 'assistant-chat-stopped-after-many-steps', eyePreviewerChoiceLabel: 'Stopped After Many Steps', EyePreviewerChoiceIcon: Ban },
  { workspaceEyePreviewerState: 'assistant-chat-stopped', eyePreviewerChoiceLabel: 'Stopped', EyePreviewerChoiceIcon: Ban },
  { workspaceEyePreviewerState: 'assistant-chat-error-retry', eyePreviewerChoiceLabel: 'Error with Retry', EyePreviewerChoiceIcon: RotateCw },
  { workspaceEyePreviewerState: 'assistant-chat-error-not-found', eyePreviewerChoiceLabel: 'Model Not Found', EyePreviewerChoiceIcon: SearchX },
  { workspaceEyePreviewerState: 'assistant-chat-error-cannot-reach', eyePreviewerChoiceLabel: 'Provider Can’t Be Reached', EyePreviewerChoiceIcon: CloudOff },
  { workspaceEyePreviewerState: 'assistant-chat-question', eyePreviewerChoiceLabel: 'A Question', EyePreviewerChoiceIcon: MessageSquare },
  { workspaceEyePreviewerState: 'assistant-chat-questions-several', eyePreviewerChoiceLabel: 'Several Questions', EyePreviewerChoiceIcon: ListChecks },
  { workspaceEyePreviewerState: 'assistant-chat-question-in-plan', eyePreviewerChoiceLabel: 'Questions in Plan', EyePreviewerChoiceIcon: ListChecks },
  { workspaceEyePreviewerState: 'assistant-chat-question-answered', eyePreviewerChoiceLabel: 'A Question Answered', EyePreviewerChoiceIcon: Check },
  { workspaceEyePreviewerState: 'assistant-chat-questions-answered', eyePreviewerChoiceLabel: 'Questions Answered', EyePreviewerChoiceIcon: Check },
  { workspaceEyePreviewerState: 'assistant-chat-questions-skipped', eyePreviewerChoiceLabel: 'Questions Skipped', EyePreviewerChoiceIcon: Ban },
  { workspaceEyePreviewerState: 'assistant-chat-delete-proposal', eyePreviewerChoiceLabel: 'A Change to Delete', EyePreviewerChoiceIcon: Trash2 },
  { workspaceEyePreviewerState: 'assistant-chat-proposals-decided', eyePreviewerChoiceLabel: 'Changes Decided', EyePreviewerChoiceIcon: ListChecks },
  { workspaceEyePreviewerState: 'assistant-chat-proposal-shown-whole', eyePreviewerChoiceLabel: 'A Change Shown Whole', EyePreviewerChoiceIcon: Eye },
  { workspaceEyePreviewerState: 'assistant-chat-context-labels', eyePreviewerChoiceLabel: 'About Labels', EyePreviewerChoiceIcon: MessageSquare, eyePreviewerGroupHeading: 'AI Assistant · Messages and Pictures' },
  { workspaceEyePreviewerState: 'assistant-chat-chat-picture-making', eyePreviewerChoiceLabel: 'A Picture Being Made', EyePreviewerChoiceIcon: Hourglass },
  { workspaceEyePreviewerState: 'assistant-chat-chat-picture-failed', eyePreviewerChoiceLabel: 'A Picture That Failed', EyePreviewerChoiceIcon: CircleAlert },
  { workspaceEyePreviewerState: 'assistant-chat-chat-picture-made', eyePreviewerChoiceLabel: 'A Picture Made', EyePreviewerChoiceIcon: Image },
  { workspaceEyePreviewerState: 'assistant-chat-chat-picture-older', eyePreviewerChoiceLabel: 'A Picture from an Older Chat', EyePreviewerChoiceIcon: History },
  { workspaceEyePreviewerState: 'assistant-chat-answer-web-picture', eyePreviewerChoiceLabel: 'A Web Picture Behind Show', EyePreviewerChoiceIcon: Globe },
  { workspaceEyePreviewerState: 'assistant-chat-ring-roomy', eyePreviewerChoiceLabel: 'Ring, Roomy', EyePreviewerChoiceIcon: Frame, eyePreviewerGroupHeading: 'AI Assistant · Ring and Focus' },
  { workspaceEyePreviewerState: 'assistant-chat-ring-filling', eyePreviewerChoiceLabel: 'Ring, Filling', EyePreviewerChoiceIcon: Frame },
  { workspaceEyePreviewerState: 'assistant-chat-ring-nearly-full', eyePreviewerChoiceLabel: 'Ring, Nearly Full', EyePreviewerChoiceIcon: CircleAlert },
  { workspaceEyePreviewerState: 'assistant-chat-ring-card-open', eyePreviewerChoiceLabel: 'Ring Card Open', EyePreviewerChoiceIcon: Frame },
  { workspaceEyePreviewerState: 'assistant-chat-ring-window-unknown', eyePreviewerChoiceLabel: 'Window Size Unknown', EyePreviewerChoiceIcon: Frame },
  { workspaceEyePreviewerState: 'assistant-chat-focus-answer', eyePreviewerChoiceLabel: 'Focus Mode Answer', EyePreviewerChoiceIcon: Maximize2 },
  { workspaceEyePreviewerState: 'assistant-chat-focus-waiting', eyePreviewerChoiceLabel: 'Focus Mode Waiting', EyePreviewerChoiceIcon: Hourglass },
  { workspaceEyePreviewerState: 'assistant-chat-sessions-empty', eyePreviewerChoiceLabel: 'No Sessions Yet', EyePreviewerChoiceIcon: History, eyePreviewerGroupHeading: 'AI Assistant · Sessions and Usage' },
  { workspaceEyePreviewerState: 'assistant-chat-sessions-listed', eyePreviewerChoiceLabel: 'Sessions by Day', EyePreviewerChoiceIcon: History },
  { workspaceEyePreviewerState: 'assistant-chat-sessions-reply-running', eyePreviewerChoiceLabel: 'Sessions While a Reply Runs', EyePreviewerChoiceIcon: RotateCw },
  { workspaceEyePreviewerState: 'assistant-chat-usage-empty', eyePreviewerChoiceLabel: 'No Usage Yet', EyePreviewerChoiceIcon: ChartNoAxesColumn },
  { workspaceEyePreviewerState: 'assistant-chat-usage-figures', eyePreviewerChoiceLabel: 'Usage Figures', EyePreviewerChoiceIcon: ChartNoAxesColumn },
  { workspaceEyePreviewerState: 'assistant-chat-sessions-reading', eyePreviewerChoiceLabel: 'Sessions Being Read', EyePreviewerChoiceIcon: Hourglass },
  { workspaceEyePreviewerState: 'assistant-chat-usage-reading', eyePreviewerChoiceLabel: 'Usage Being Read', EyePreviewerChoiceIcon: Hourglass },
  { workspaceEyePreviewerState: 'assistant-inline-edit-composing', eyePreviewerChoiceLabel: 'Ctrl+K Card', EyePreviewerChoiceIcon: PenLine, eyePreviewerGroupHeading: 'AI Assistant · Inside a Note' },
  { workspaceEyePreviewerState: 'assistant-inline-edit-running', eyePreviewerChoiceLabel: 'Ctrl+K Writing', EyePreviewerChoiceIcon: RotateCw },
  { workspaceEyePreviewerState: 'assistant-inline-edit-review', eyePreviewerChoiceLabel: 'Ctrl+K Change to Review', EyePreviewerChoiceIcon: GitMerge },
  { workspaceEyePreviewerState: 'assistant-inline-edit-failed', eyePreviewerChoiceLabel: 'Ctrl+K Failed', EyePreviewerChoiceIcon: CircleAlert },
  { workspaceEyePreviewerState: 'assistant-plan-empty', eyePreviewerChoiceLabel: 'Plan’s Empty Page', EyePreviewerChoiceIcon: NotebookText, eyePreviewerGroupHeading: 'AI Assistant · Plan' },
  { workspaceEyePreviewerState: 'assistant-plan-in-progress', eyePreviewerChoiceLabel: 'Plans in Progress', EyePreviewerChoiceIcon: History },
  { workspaceEyePreviewerState: 'assistant-plan-draft', eyePreviewerChoiceLabel: 'A Plan, Not Built Yet', EyePreviewerChoiceIcon: ListChecks },
  { workspaceEyePreviewerState: 'assistant-plan-draft-details', eyePreviewerChoiceLabel: 'Assumed, Ticked and Unwritten', EyePreviewerChoiceIcon: PenLine },
  { workspaceEyePreviewerState: 'assistant-plan-every-step-ticked', eyePreviewerChoiceLabel: 'Every Step Ticked', EyePreviewerChoiceIcon: Check },
  { workspaceEyePreviewerState: 'assistant-plan-saved', eyePreviewerChoiceLabel: 'Saved as a Note', EyePreviewerChoiceIcon: Save },
  { workspaceEyePreviewerState: 'assistant-plan-step-running', eyePreviewerChoiceLabel: 'A Step Running', EyePreviewerChoiceIcon: RotateCw },
  { workspaceEyePreviewerState: 'assistant-plan-step-running-scrolled', eyePreviewerChoiceLabel: 'Building Out of Sight', EyePreviewerChoiceIcon: ScrollText },
  { workspaceEyePreviewerState: 'assistant-plan-step-needs-review', eyePreviewerChoiceLabel: 'A Step Needs Review', EyePreviewerChoiceIcon: GitMerge },
  { workspaceEyePreviewerState: 'assistant-plan-step-failed', eyePreviewerChoiceLabel: 'A Step Failed', EyePreviewerChoiceIcon: CircleAlert },
  { workspaceEyePreviewerState: 'assistant-plan-stopped', eyePreviewerChoiceLabel: 'Build Stopped', EyePreviewerChoiceIcon: Ban },
  { workspaceEyePreviewerState: 'assistant-plan-done', eyePreviewerChoiceLabel: 'Build Done', EyePreviewerChoiceIcon: Check },
  { workspaceEyePreviewerState: 'assistant-plan-full-height', eyePreviewerChoiceLabel: 'Opened Full Height', EyePreviewerChoiceIcon: Maximize2 },
  { workspaceEyePreviewerState: 'assistant-plan-focus-answer', eyePreviewerChoiceLabel: 'A Plan in Focus Mode', EyePreviewerChoiceIcon: Maximize2 },
  { workspaceEyePreviewerState: 'assistant-imagine-draw-empty', eyePreviewerChoiceLabel: 'Draw, Empty', EyePreviewerChoiceIcon: Image, eyePreviewerGroupHeading: 'AI Assistant · Imagine' },
  { workspaceEyePreviewerState: 'assistant-imagine-draw-no-picture-provider', eyePreviewerChoiceLabel: 'No Provider That Draws', EyePreviewerChoiceIcon: KeyRound },
  { workspaceEyePreviewerState: 'assistant-imagine-draw-prompt-typed', eyePreviewerChoiceLabel: 'Prompt Typed', EyePreviewerChoiceIcon: PenLine },
  { workspaceEyePreviewerState: 'assistant-imagine-draw-making', eyePreviewerChoiceLabel: 'Making Pictures', EyePreviewerChoiceIcon: Hourglass },
  { workspaceEyePreviewerState: 'assistant-imagine-draw-made', eyePreviewerChoiceLabel: 'Pictures Made', EyePreviewerChoiceIcon: Image },
  { workspaceEyePreviewerState: 'assistant-imagine-draw-failed', eyePreviewerChoiceLabel: 'Couldn’t Make Them', EyePreviewerChoiceIcon: CircleAlert },
  { workspaceEyePreviewerState: 'assistant-imagine-draw-stopped', eyePreviewerChoiceLabel: 'Making Stopped', EyePreviewerChoiceIcon: Ban },
  { workspaceEyePreviewerState: 'assistant-imagine-brought-in', eyePreviewerChoiceLabel: 'Pictures Brought In', EyePreviewerChoiceIcon: Upload },
  { workspaceEyePreviewerState: 'assistant-imagine-gallery-empty', eyePreviewerChoiceLabel: 'Gallery, Empty', EyePreviewerChoiceIcon: Layers },
  { workspaceEyePreviewerState: 'assistant-imagine-gallery', eyePreviewerChoiceLabel: 'Gallery', EyePreviewerChoiceIcon: Layers },
  { workspaceEyePreviewerState: 'assistant-imagine-ask-empty', eyePreviewerChoiceLabel: 'Ask, Empty', EyePreviewerChoiceIcon: MessageSquare },
  { workspaceEyePreviewerState: 'assistant-imagine-ask-not-set-up', eyePreviewerChoiceLabel: 'Ask, Not Set Up', EyePreviewerChoiceIcon: KeyRound },
  { workspaceEyePreviewerState: 'assistant-imagine-ask-answering', eyePreviewerChoiceLabel: 'Ask Answering', EyePreviewerChoiceIcon: RotateCw },
  { workspaceEyePreviewerState: 'assistant-imagine-ask-answer', eyePreviewerChoiceLabel: 'Ask’s Prompt to Draw', EyePreviewerChoiceIcon: Sparkles },
  { workspaceEyePreviewerState: 'assistant-imagine-ask-stopped', eyePreviewerChoiceLabel: 'Ask Stopped', EyePreviewerChoiceIcon: Ban },
  { workspaceEyePreviewerState: 'assistant-imagine-put-in-note', eyePreviewerChoiceLabel: 'Put in Note’s Change', EyePreviewerChoiceIcon: GitMerge },
  { workspaceEyePreviewerState: 'assistant-imagine-lightbox', eyePreviewerChoiceLabel: 'A Picture Opened Larger', EyePreviewerChoiceIcon: Maximize2 },
  { workspaceEyePreviewerState: 'assistant-provider-add', eyePreviewerChoiceLabel: 'Add Provider', EyePreviewerChoiceIcon: KeyRound, eyePreviewerGroupHeading: 'AI Assistant · Provider Setup' },
  { workspaceEyePreviewerState: 'assistant-provider-add-list', eyePreviewerChoiceLabel: 'The Provider List', EyePreviewerChoiceIcon: ListChecks },
  { workspaceEyePreviewerState: 'assistant-provider-add-every-saved', eyePreviewerChoiceLabel: 'Every Provider Saved', EyePreviewerChoiceIcon: Check },
  { workspaceEyePreviewerState: 'assistant-provider-testing', eyePreviewerChoiceLabel: 'Testing the Connection', EyePreviewerChoiceIcon: Hourglass },
  { workspaceEyePreviewerState: 'assistant-provider-test-passed', eyePreviewerChoiceLabel: 'Connected', EyePreviewerChoiceIcon: Check },
  { workspaceEyePreviewerState: 'assistant-provider-test-failed', eyePreviewerChoiceLabel: 'Key Refused', EyePreviewerChoiceIcon: CircleAlert },
  { workspaceEyePreviewerState: 'assistant-provider-test-waiting', eyePreviewerChoiceLabel: 'Switch On a Model', EyePreviewerChoiceIcon: SlidersHorizontal },
  { workspaceEyePreviewerState: 'assistant-provider-models-loaded', eyePreviewerChoiceLabel: 'Models Loaded', EyePreviewerChoiceIcon: ListChecks },
  { workspaceEyePreviewerState: 'assistant-provider-advanced', eyePreviewerChoiceLabel: 'Advanced Open', EyePreviewerChoiceIcon: Settings },
  { workspaceEyePreviewerState: 'assistant-provider-saved-gear', eyePreviewerChoiceLabel: 'A Saved Provider', EyePreviewerChoiceIcon: Settings },
  { workspaceEyePreviewerState: 'assistant-provider-remove-question', eyePreviewerChoiceLabel: 'Remove Provider?', EyePreviewerChoiceIcon: Trash2 },
  {
    workspaceEyePreviewerState: 'assistant-subscription-status-checking',
    eyePreviewerChoiceLabel: 'Checking Codex',
    EyePreviewerChoiceIcon: Hourglass,
    eyePreviewerGroupHeading: 'AI Assistant · Subscription Settings',
    isEyePreviewerChoiceForDesktopAppOnly: true,
  },
  { workspaceEyePreviewerState: 'assistant-subscription-status-ready', eyePreviewerChoiceLabel: 'Codex Is Ready', EyePreviewerChoiceIcon: Check, isEyePreviewerChoiceForDesktopAppOnly: true },
  { workspaceEyePreviewerState: 'assistant-subscription-status-not-found', eyePreviewerChoiceLabel: 'Codex Not Found', EyePreviewerChoiceIcon: SearchX, isEyePreviewerChoiceForDesktopAppOnly: true },
  { workspaceEyePreviewerState: 'assistant-subscription-status-not-found-at-chosen-location', eyePreviewerChoiceLabel: 'Not Found at Its Location', EyePreviewerChoiceIcon: FolderSearch, isEyePreviewerChoiceForDesktopAppOnly: true },
  { workspaceEyePreviewerState: 'assistant-subscription-status-not-signed-in', eyePreviewerChoiceLabel: 'Not Signed In', EyePreviewerChoiceIcon: LogIn, isEyePreviewerChoiceForDesktopAppOnly: true },
  { workspaceEyePreviewerState: 'assistant-subscription-status-version-not-supported', eyePreviewerChoiceLabel: 'Version Not Supported', EyePreviewerChoiceIcon: CircleAlert, isEyePreviewerChoiceForDesktopAppOnly: true },
  { workspaceEyePreviewerState: 'assistant-subscription-status-did-not-start', eyePreviewerChoiceLabel: 'Didn’t Start', EyePreviewerChoiceIcon: Ban, isEyePreviewerChoiceForDesktopAppOnly: true },
  { workspaceEyePreviewerState: 'assistant-subscription-status-plan-limit-reached', eyePreviewerChoiceLabel: 'Plan Limit Reached', EyePreviewerChoiceIcon: CircleAlert, isEyePreviewerChoiceForDesktopAppOnly: true },
  { workspaceEyePreviewerState: 'assistant-subscription-status-own-tools-off-failed', eyePreviewerChoiceLabel: 'Own Tools Off Check Failed', EyePreviewerChoiceIcon: ShieldAlert, isEyePreviewerChoiceForDesktopAppOnly: true },
  { workspaceEyePreviewerState: 'assistant-subscription-status-could-not-check', eyePreviewerChoiceLabel: 'Couldn’t Check', EyePreviewerChoiceIcon: CloudOff, isEyePreviewerChoiceForDesktopAppOnly: true },
  { workspaceEyePreviewerState: 'assistant-subscription-checks-from-failed-answer', eyePreviewerChoiceLabel: 'Checks from a Failed Answer', EyePreviewerChoiceIcon: ListChecks, isEyePreviewerChoiceForDesktopAppOnly: true },
  { workspaceEyePreviewerState: 'assistant-subscription-advanced', eyePreviewerChoiceLabel: 'Advanced Open', EyePreviewerChoiceIcon: Settings, isEyePreviewerChoiceForDesktopAppOnly: true },
  { workspaceEyePreviewerState: 'assistant-subscription-advanced-chosen-places', eyePreviewerChoiceLabel: 'Advanced, Own Location and Profile', EyePreviewerChoiceIcon: FolderSearch, isEyePreviewerChoiceForDesktopAppOnly: true },
  { workspaceEyePreviewerState: 'assistant-subscription-remove-question', eyePreviewerChoiceLabel: 'Remove Codex?', EyePreviewerChoiceIcon: Trash2, isEyePreviewerChoiceForDesktopAppOnly: true },
  { workspaceEyePreviewerState: 'assistant-subscription-add-checking', eyePreviewerChoiceLabel: 'Add: Checks Running', EyePreviewerChoiceIcon: Hourglass, isEyePreviewerChoiceForDesktopAppOnly: true },
  { workspaceEyePreviewerState: 'assistant-subscription-add-not-ready', eyePreviewerChoiceLabel: 'Add: Not Ready Yet', EyePreviewerChoiceIcon: KeyRound, isEyePreviewerChoiceForDesktopAppOnly: true },
  { workspaceEyePreviewerState: 'assistant-subscription-add-ready', eyePreviewerChoiceLabel: 'Add: Ready to Add', EyePreviewerChoiceIcon: Check, isEyePreviewerChoiceForDesktopAppOnly: true },
  { workspaceEyePreviewerState: 'assistant-subscription-saved-rows-ready', eyePreviewerChoiceLabel: 'Saved Rows: Ready, Not Signed In', EyePreviewerChoiceIcon: ListChecks, isEyePreviewerChoiceForDesktopAppOnly: true },
  { workspaceEyePreviewerState: 'assistant-subscription-saved-rows-problems', eyePreviewerChoiceLabel: 'Saved Rows: Limit, Failed Check', EyePreviewerChoiceIcon: CircleAlert, isEyePreviewerChoiceForDesktopAppOnly: true },
  { workspaceEyePreviewerState: 'assistant-subscription-saved-rows-not-checked', eyePreviewerChoiceLabel: 'Saved Rows: Not Checked, Not Ready', EyePreviewerChoiceIcon: Hourglass, isEyePreviewerChoiceForDesktopAppOnly: true },
  {
    workspaceEyePreviewerState: 'assistant-subscription-first-use',
    eyePreviewerChoiceLabel: 'Codex’s First-Use Card',
    EyePreviewerChoiceIcon: Sparkles,
    eyePreviewerGroupHeading: 'AI Assistant · Subscription Chat',
    isEyePreviewerChoiceForDesktopAppOnly: true,
  },
  { workspaceEyePreviewerState: 'assistant-subscription-first-use-muse-code', eyePreviewerChoiceLabel: 'Muse Code’s First-Use Card', EyePreviewerChoiceIcon: Sparkles, isEyePreviewerChoiceForDesktopAppOnly: true },
  { workspaceEyePreviewerState: 'assistant-subscription-plan-line', eyePreviewerChoiceLabel: 'Plan Line', EyePreviewerChoiceIcon: Frame, isEyePreviewerChoiceForDesktopAppOnly: true },
  { workspaceEyePreviewerState: 'assistant-subscription-plan-line-limit-reached', eyePreviewerChoiceLabel: 'Plan Line, Limit Reached', EyePreviewerChoiceIcon: CircleAlert, isEyePreviewerChoiceForDesktopAppOnly: true },
  { workspaceEyePreviewerState: 'assistant-subscription-answering', eyePreviewerChoiceLabel: 'Codex Answering', EyePreviewerChoiceIcon: RotateCw, isEyePreviewerChoiceForDesktopAppOnly: true },
  { workspaceEyePreviewerState: 'assistant-subscription-answer-failed', eyePreviewerChoiceLabel: 'Codex Stopped', EyePreviewerChoiceIcon: Ban, isEyePreviewerChoiceForDesktopAppOnly: true },
  { workspaceEyePreviewerState: 'assistant-subscription-answer-plan-limit', eyePreviewerChoiceLabel: 'Answer at the Plan’s Limit', EyePreviewerChoiceIcon: CircleAlert, isEyePreviewerChoiceForDesktopAppOnly: true },
  { workspaceEyePreviewerState: 'assistant-subscription-ring-card', eyePreviewerChoiceLabel: 'Ring Card on the Plan', EyePreviewerChoiceIcon: Frame, isEyePreviewerChoiceForDesktopAppOnly: true },
  { workspaceEyePreviewerState: 'assistant-subscription-model-menu', eyePreviewerChoiceLabel: 'Model Menu, Codex at Its Limit', EyePreviewerChoiceIcon: SlidersHorizontal, isEyePreviewerChoiceForDesktopAppOnly: true },
  { workspaceEyePreviewerState: 'assistant-subscription-usage-plan', eyePreviewerChoiceLabel: 'Usage with the Plan', EyePreviewerChoiceIcon: ChartNoAxesColumn, isEyePreviewerChoiceForDesktopAppOnly: true },
  { workspaceEyePreviewerState: 'assistant-subscription-inline-edit', eyePreviewerChoiceLabel: 'Ctrl+K with Codex Picked', EyePreviewerChoiceIcon: PenLine, isEyePreviewerChoiceForDesktopAppOnly: true },
  { workspaceEyePreviewerState: 'toast-info', eyePreviewerChoiceLabel: 'Info Toast', EyePreviewerChoiceIcon: BellRing, eyePreviewerGroupHeading: 'Notices · Toasts' },
  { workspaceEyePreviewerState: 'toast-error', eyePreviewerChoiceLabel: 'Error Toast', EyePreviewerChoiceIcon: CircleAlert },
  { workspaceEyePreviewerState: 'toast-error-try-again', eyePreviewerChoiceLabel: 'Error Toast · Try Again', EyePreviewerChoiceIcon: RotateCw },
  { workspaceEyePreviewerState: 'toast-copy-blocked', eyePreviewerChoiceLabel: 'Copy Blocked', EyePreviewerChoiceIcon: CircleAlert },
  {
    workspaceEyePreviewerState: 'notice-note-create-failed',
    eyePreviewerChoiceLabel: 'Couldn’t Create a Note',
    EyePreviewerChoiceIcon: CircleAlert,
    eyePreviewerGroupHeading: 'Notices · Notes',
  },
  { workspaceEyePreviewerState: 'notice-note-open-failed', eyePreviewerChoiceLabel: 'Couldn’t Open a Note', EyePreviewerChoiceIcon: CircleAlert },
  { workspaceEyePreviewerState: 'notice-note-link-missing', eyePreviewerChoiceLabel: 'A Link’s Note Is Gone', EyePreviewerChoiceIcon: FileX },
  { workspaceEyePreviewerState: 'notice-note-copy-failed', eyePreviewerChoiceLabel: 'Couldn’t Copy a Note', EyePreviewerChoiceIcon: CircleAlert },
  { workspaceEyePreviewerState: 'notice-note-paste-failed', eyePreviewerChoiceLabel: 'Couldn’t Paste a Note', EyePreviewerChoiceIcon: CircleAlert },
  { workspaceEyePreviewerState: 'notice-note-move-failed', eyePreviewerChoiceLabel: 'Couldn’t Move a Note', EyePreviewerChoiceIcon: CircleAlert },
  { workspaceEyePreviewerState: 'notice-note-trash-failed', eyePreviewerChoiceLabel: 'Couldn’t Move to Trash', EyePreviewerChoiceIcon: Trash2 },
  { workspaceEyePreviewerState: 'notice-note-restore-failed', eyePreviewerChoiceLabel: 'Couldn’t Restore a Note', EyePreviewerChoiceIcon: CircleAlert },
  { workspaceEyePreviewerState: 'notice-note-close-failed', eyePreviewerChoiceLabel: 'Couldn’t Close a Note', EyePreviewerChoiceIcon: CircleAlert },
  { workspaceEyePreviewerState: 'notice-note-tab-closed-elsewhere', eyePreviewerChoiceLabel: 'A Tab Closed by Itself', EyePreviewerChoiceIcon: FileWarning },
  { workspaceEyePreviewerState: 'notice-notes-load-failed', eyePreviewerChoiceLabel: 'Couldn’t Load the Notes', EyePreviewerChoiceIcon: CircleAlert },
  { workspaceEyePreviewerState: 'notice-folder-create-failed', eyePreviewerChoiceLabel: 'Couldn’t Create a Folder', EyePreviewerChoiceIcon: FolderX },
  {
    workspaceEyePreviewerState: 'notice-files-imported',
    eyePreviewerChoiceLabel: 'Files Imported',
    EyePreviewerChoiceIcon: Upload,
    eyePreviewerGroupHeading: 'Notices · Import',
  },
  { workspaceEyePreviewerState: 'notice-files-imported-some-skipped', eyePreviewerChoiceLabel: 'Some Files Skipped', EyePreviewerChoiceIcon: Upload },
  { workspaceEyePreviewerState: 'notice-no-files-to-import', eyePreviewerChoiceLabel: 'No Files to Import', EyePreviewerChoiceIcon: FileWarning },
  { workspaceEyePreviewerState: 'notice-import-failed', eyePreviewerChoiceLabel: 'Import Failed', EyePreviewerChoiceIcon: CircleAlert },
  { workspaceEyePreviewerState: 'notice-template-imported', eyePreviewerChoiceLabel: 'Template Imported', EyePreviewerChoiceIcon: LayoutTemplate },
  {
    workspaceEyePreviewerState: 'notice-three-at-once',
    eyePreviewerChoiceLabel: 'Three at Once',
    EyePreviewerChoiceIcon: Layers,
    eyePreviewerGroupHeading: 'Notices · Vaults and Files',
  },
  { workspaceEyePreviewerState: 'notice-show-in-folder-failed', eyePreviewerChoiceLabel: 'Couldn’t Show in Its Folder', EyePreviewerChoiceIcon: FolderX, isEyePreviewerChoiceForDesktopAppOnly: true },
  { workspaceEyePreviewerState: 'notice-copy-added-to-vault', eyePreviewerChoiceLabel: 'A Copy Added to a Vault', EyePreviewerChoiceIcon: Check },
  { workspaceEyePreviewerState: 'notice-no-folder-picked', eyePreviewerChoiceLabel: 'No Folder Picked', EyePreviewerChoiceIcon: FolderSearch },
  { workspaceEyePreviewerState: 'notice-folder-window-failed', eyePreviewerChoiceLabel: 'Folder Window Didn’t Open', EyePreviewerChoiceIcon: Frame },
  { workspaceEyePreviewerState: 'notice-vault-open-failed', eyePreviewerChoiceLabel: 'Vault Didn’t Open', EyePreviewerChoiceIcon: CircleAlert },
  {
    workspaceEyePreviewerState: 'notice-sync-vault-downloaded',
    eyePreviewerChoiceLabel: 'Vault Downloaded',
    EyePreviewerChoiceIcon: CloudDownload,
    eyePreviewerGroupHeading: 'Notices · Sync',
  },
  { workspaceEyePreviewerState: 'notice-sync-turn-on-failed', eyePreviewerChoiceLabel: 'Couldn’t Turn On Sync', EyePreviewerChoiceIcon: CircleAlert },
  { workspaceEyePreviewerState: 'notice-sync-both-versions-kept', eyePreviewerChoiceLabel: 'Both Versions Kept', EyePreviewerChoiceIcon: GitMerge },
  { workspaceEyePreviewerState: 'notice-sync-edit-kept-over-delete', eyePreviewerChoiceLabel: 'Edit Kept over a Delete', EyePreviewerChoiceIcon: FileWarning },
  { workspaceEyePreviewerState: 'notice-sync-moved-to-trash-elsewhere', eyePreviewerChoiceLabel: 'Moved to Trash Elsewhere', EyePreviewerChoiceIcon: Trash2 },
  { workspaceEyePreviewerState: 'notice-sync-file-too-large', eyePreviewerChoiceLabel: 'File Too Large to Sync', EyePreviewerChoiceIcon: FileX },
  { workspaceEyePreviewerState: 'notice-sync-vault-removed', eyePreviewerChoiceLabel: 'Removed from Sync', EyePreviewerChoiceIcon: CloudOff },
  { workspaceEyePreviewerState: 'notice-sync-vault-remove-failed', eyePreviewerChoiceLabel: 'Couldn’t Remove from Sync', EyePreviewerChoiceIcon: CircleAlert },
  { workspaceEyePreviewerState: 'notice-sync-vault-unlocked', eyePreviewerChoiceLabel: 'Vault Unlocked', EyePreviewerChoiceIcon: LockOpen },
  {
    workspaceEyePreviewerState: 'start-notice-no-folder-picked',
    eyePreviewerChoiceLabel: 'No Folder Picked',
    EyePreviewerChoiceIcon: FolderSearch,
    eyePreviewerGroupHeading: 'Notices · Start Screen',
  },
  { workspaceEyePreviewerState: 'start-notice-browser-storage-off', eyePreviewerChoiceLabel: 'Browser Storage Off', EyePreviewerChoiceIcon: HardDrive, isEyePreviewerChoiceForWebAppOnly: true },
  { workspaceEyePreviewerState: 'start-notice-backup-saved', eyePreviewerChoiceLabel: 'Backup Saved', EyePreviewerChoiceIcon: Check, isEyePreviewerChoiceForWebAppOnly: true },
  { workspaceEyePreviewerState: 'start-notice-backup-failed', eyePreviewerChoiceLabel: 'Backup Failed', EyePreviewerChoiceIcon: CircleAlert, isEyePreviewerChoiceForWebAppOnly: true },
  { workspaceEyePreviewerState: 'start-notice-vault-rename-failed', eyePreviewerChoiceLabel: 'Rename Failed', EyePreviewerChoiceIcon: CircleAlert, isEyePreviewerChoiceForWebAppOnly: true },
  { workspaceEyePreviewerState: 'start-notice-vault-opened-as-it-is', eyePreviewerChoiceLabel: 'Opened as It Is', EyePreviewerChoiceIcon: FolderOpen },
  { workspaceEyePreviewerState: 'start-notice-single-file-open-failed', eyePreviewerChoiceLabel: 'A File Didn’t Open', EyePreviewerChoiceIcon: FileX },
  {
    workspaceEyePreviewerState: 'update-new-version-web-reload',
    eyePreviewerChoiceLabel: 'Web App · Reload',
    EyePreviewerChoiceIcon: Globe,
    eyePreviewerGroupHeading: 'Updates · New Version',
  },
  { workspaceEyePreviewerState: 'update-new-version-app-download', eyePreviewerChoiceLabel: 'App · Download Page', EyePreviewerChoiceIcon: Download },
  { workspaceEyePreviewerState: 'settings-page-account', eyePreviewerChoiceLabel: 'Account', EyePreviewerChoiceIcon: CircleUserRound, eyePreviewerGroupHeading: 'Settings · Pages' },
  { workspaceEyePreviewerState: 'settings-page-sync', eyePreviewerChoiceLabel: 'Sync', EyePreviewerChoiceIcon: RefreshCw },
  { workspaceEyePreviewerState: 'settings-page-settings', eyePreviewerChoiceLabel: 'Settings', EyePreviewerChoiceIcon: Settings },
  { workspaceEyePreviewerState: 'settings-page-accessibility', eyePreviewerChoiceLabel: 'Accessibility', EyePreviewerChoiceIcon: Accessibility },
  { workspaceEyePreviewerState: 'settings-page-ai-provider', eyePreviewerChoiceLabel: 'AI Provider', EyePreviewerChoiceIcon: Sparkles },
  { workspaceEyePreviewerState: 'settings-page-logs', eyePreviewerChoiceLabel: 'Logs', EyePreviewerChoiceIcon: ScrollText },
  {
    workspaceEyePreviewerState: 'settings-text-settings-changed',
    eyePreviewerChoiceLabel: 'Text Settings Changed',
    EyePreviewerChoiceIcon: Type,
    eyePreviewerGroupHeading: 'Settings · Inside the Pages',
  },
  { workspaceEyePreviewerState: 'settings-all-notes-locked', eyePreviewerChoiceLabel: 'Every Note Locked', EyePreviewerChoiceIcon: Lock },
  { workspaceEyePreviewerState: 'settings-key-bindings-changed', eyePreviewerChoiceLabel: 'A Key Binding Changed', EyePreviewerChoiceIcon: Keyboard },
  { workspaceEyePreviewerState: 'settings-key-bindings-recording', eyePreviewerChoiceLabel: 'Waiting for New Keys', EyePreviewerChoiceIcon: Keyboard },
  { workspaceEyePreviewerState: 'settings-key-bindings-refused', eyePreviewerChoiceLabel: 'Keys Already Used', EyePreviewerChoiceIcon: Ban },
  { workspaceEyePreviewerState: 'settings-vault-rename-failed', eyePreviewerChoiceLabel: 'Vault Rename Failed', EyePreviewerChoiceIcon: CircleAlert },
  { workspaceEyePreviewerState: 'settings-logs-reading', eyePreviewerChoiceLabel: 'Logs · Reading', EyePreviewerChoiceIcon: Hourglass },
  { workspaceEyePreviewerState: 'settings-logs-empty', eyePreviewerChoiceLabel: 'Logs · Empty', EyePreviewerChoiceIcon: ScrollText },
  { workspaceEyePreviewerState: 'bell-nothing-today', eyePreviewerChoiceLabel: 'Bell · Nothing Today', EyePreviewerChoiceIcon: BellRing },
  {
    workspaceEyePreviewerState: 'settings-browser-vault-vault-tab',
    eyePreviewerChoiceLabel: 'Vault Tab',
    EyePreviewerChoiceIcon: AppWindow,
    eyePreviewerGroupHeading: 'Settings · Browser Vault',
    isEyePreviewerChoiceForWebAppOnly: true,
  },
  { workspaceEyePreviewerState: 'settings-browser-vault-name-taken', eyePreviewerChoiceLabel: 'Name Taken', EyePreviewerChoiceIcon: CircleAlert, isEyePreviewerChoiceForWebAppOnly: true },
  { workspaceEyePreviewerState: 'settings-browser-vault-reminder-backup-due', eyePreviewerChoiceLabel: 'Reminder, Backup Due', EyePreviewerChoiceIcon: BellRing, isEyePreviewerChoiceForWebAppOnly: true },
  { workspaceEyePreviewerState: 'settings-browser-vault-reminder-off', eyePreviewerChoiceLabel: 'Reminder Off', EyePreviewerChoiceIcon: Ban, isEyePreviewerChoiceForWebAppOnly: true },
  { workspaceEyePreviewerState: 'settings-browser-vault-backed-up-today', eyePreviewerChoiceLabel: 'Backed Up Today', EyePreviewerChoiceIcon: Check, isEyePreviewerChoiceForWebAppOnly: true },
  { workspaceEyePreviewerState: 'settings-browser-vault-backing-up', eyePreviewerChoiceLabel: 'Backing Up', EyePreviewerChoiceIcon: Hourglass, isEyePreviewerChoiceForWebAppOnly: true },
  { workspaceEyePreviewerState: 'settings-browser-vault-storage-kept', eyePreviewerChoiceLabel: 'Storage Kept', EyePreviewerChoiceIcon: ShieldCheck, isEyePreviewerChoiceForWebAppOnly: true },
  { workspaceEyePreviewerState: 'settings-browser-vault-storage-nearly-full', eyePreviewerChoiceLabel: 'Storage Nearly Full', EyePreviewerChoiceIcon: CircleAlert, isEyePreviewerChoiceForWebAppOnly: true },
  { workspaceEyePreviewerState: 'settings-browser-vault-reminder-toast', eyePreviewerChoiceLabel: 'Backup Reminder Toast', EyePreviewerChoiceIcon: BellRing, isEyePreviewerChoiceForWebAppOnly: true },
  { workspaceEyePreviewerState: 'settings-browser-vault-storage-full-save', eyePreviewerChoiceLabel: 'Storage Full, Not Saved', EyePreviewerChoiceIcon: FileWarning, isEyePreviewerChoiceForWebAppOnly: true },
  {
    workspaceEyePreviewerState: 'start-sync-landing-handing-over',
    eyePreviewerChoiceLabel: 'Sign-In Tab: Handing Over',
    EyePreviewerChoiceIcon: Hourglass,
    eyePreviewerGroupHeading: 'Sync Pages · Sign-In Tab',
  },
  { workspaceEyePreviewerState: 'start-sync-landing-signed-in', eyePreviewerChoiceLabel: 'Sign-In Tab: You’re Signed In', EyePreviewerChoiceIcon: Check },
  { workspaceEyePreviewerState: 'start-sync-landing-sign-in-not-finished', eyePreviewerChoiceLabel: 'Sign-In Tab: Didn’t Finish', EyePreviewerChoiceIcon: CircleAlert },
  { workspaceEyePreviewerState: 'start-sync-landing-continues-in-papeliz', eyePreviewerChoiceLabel: 'Sign-In Tab: Finish in Papeliz', EyePreviewerChoiceIcon: AppWindow },
  { workspaceEyePreviewerState: 'start-sync-landing-not-acknowledged', eyePreviewerChoiceLabel: 'Sign-In Tab: Open Papeliz', EyePreviewerChoiceIcon: AppWindow },
  { workspaceEyePreviewerState: 'start-sync-landing-not-usable', eyePreviewerChoiceLabel: 'Sign-In Tab: Sign In Again', EyePreviewerChoiceIcon: CircleAlert },
]

// The heading of Sync's stand-in engine's group in the previewer's menu.
const papelizSyncStandInGroupHeading = 'Stand-in Sync'

// Each section's row icon on the menu's first level, by its name.
const papelizTopBarPreviewerSectionIconsByName: Readonly<Record<string, LucideIcon>> = {
  'Start Screen': Home,
  Workspace: NotebookText,
  Notices: BellRing,
  Encryption: Lock,
  'AI Assistant': Sparkles,
  Settings: Settings,
  Exports: Share,
  Templates: LayoutTemplate,
  'Synced Vaults': Cloud,
  'Sync Pages': RefreshCw,
  'Sync in a Vault': RefreshCw,
  [papelizSyncStandInGroupHeading]: CloudCog,
  Updates: CircleArrowDown,
  Phone: Smartphone,
}

// Each group's row icon, by its heading.
const papelizTopBarPreviewerGroupIconsByHeading: Readonly<Record<string, LucideIcon>> = {
  'Start · Folders': Folder,
  'Start · Recent Vaults': History,
  'Start · Hidden Vaults': EyeOff,
  'Start · New Vault': FolderPlus,
  'Start · New Vault with Sync': CloudCog,
  'Settings · Pages': Settings,
  'Settings · Inside the Pages': SlidersHorizontal,
  'Settings · Browser Vault': AppWindow,
  'Encryption · Unlock': LockOpen,
  'Encryption · This Vault': ShieldCheck,
  'Encryption · Change': KeyRound,
  'Exports · Export Panel': Share,
  'Exports · Results': Download,
  'Exports · Device Log': ScrollText,
  'Phone · Places': Smartphone,
  'Phone · Settings Place': Settings,
  'Sync in a Vault · Status Bar': PanelBottom,
  'Sync in a Vault · Dialogs': CloudCog,
  'Sync in a Vault · Turn On': Cloud,
  'Sync in a Vault · Passphrase and Kind': KeyRound,
  'Sync in a Vault · Page Actions': RefreshCw,
  'Sync in a Vault · Conflict Window': GitMerge,
  'Templates · Gallery': LayoutTemplate,
  'Templates · A Template': FileText,
  'Templates · Use Template': CopyPlus,
  'Templates · Submit': Upload,
  'Templates · Reading and Checks': ListChecks,
  'Synced Vaults · Signing In': LogIn,
  'Synced Vaults · Account': CircleUserRound,
  'Synced Vaults · Vault List': Cloud,
  'Synced Vaults · Rows and Actions': CloudDownload,
  'Workspace · Notes': NotebookText,
  'Workspace · Save Clash': GitMerge,
  'Workspace · Note Checks': ClipboardCheck,
  'Workspace · File List': FolderTree,
  'Workspace · Note Windows': Image,
  'Workspace · Window': AppWindow,
  'Workspace · Close Question': LogOut,
  'Workspace · Sample Vault': FileText,
  'Start · One Kind of Vault': HardDrive,
  'Workspace · File on Its Own': FileText,
  'Workspace · Text Files': Code,
  'Workspace · Vault Switcher': FolderOpen,
  'Workspace · Import from Template': LayoutTemplate,
  'AI Assistant · Chat': Sparkles,
  'AI Assistant · Chat Box': TextCursorInput,
  'AI Assistant · Conversation': MessageSquare,
  'AI Assistant · Messages and Pictures': Image,
  'AI Assistant · Ring and Focus': Frame,
  'AI Assistant · Sessions and Usage': ChartNoAxesColumn,
  'AI Assistant · Inside a Note': PenLine,
  'AI Assistant · Plan': ListChecks,
  'AI Assistant · Imagine': Image,
  'AI Assistant · Provider Setup': KeyRound,
  'AI Assistant · Subscription Settings': Terminal,
  'AI Assistant · Subscription Chat': Terminal,
  'Notices · Toasts': BellRing,
  'Notices · Notes': FileWarning,
  'Notices · Import': Upload,
  'Notices · Vaults and Files': FolderOpen,
  'Notices · Start Screen': Home,
  'Notices · Sync': RefreshCw,
  'Updates · New Version': Download,
  'Sync · Signing In': RefreshCw,
  'Sync Pages · Loading': Hourglass,
  'Sync Pages · Signing In': LogIn,
  'Sync Pages · Account and Plan': CircleUserRound,
  'Sync Pages · Subscribe': Check,
  'Sync Pages · Sign-In Tab': AppWindow,
  'Sync Pages · Actions': RefreshCw,
  [papelizSyncStandInGroupHeading]: CloudCog,
}

// Sync's stand-in engine (papeliz-sync-fake-engine.ts), picked here as the address's `?papeliz-sync-fake-engine=` picks
// it: a group of its own (papelizSyncStandInGroupHeading), Off and every scenario.
const papelizSyncStandInScenarioLabelSmallWords = new Set(['a', 'an', 'and', 'at', 'for', 'in', 'of', 'on', 'or', 'the', 'to'])

// A scenario's name in Title Case: "paused-on-this-device" reads "Paused on This Device", and a sign-in keeps its
// hyphen, as the app writes it ("Sign-In Refused").
export function describePapelizSyncStandInScenarioLabel(fakeEngineScenarioText: string): string {
  return fakeEngineScenarioText
    .replace('sign-in', 'sign_in')
    .split('-')
    .map((scenarioWord, scenarioWordIndex) =>
      scenarioWordIndex > 0 && papelizSyncStandInScenarioLabelSmallWords.has(scenarioWord) ? scenarioWord : `${scenarioWord.charAt(0).toUpperCase()}${scenarioWord.slice(1)}`,
    )
    .join(' ')
    .replace('Sign_in', 'Sign-In')
}

// The eye previewer's states this build shows: the desktop app's own only in its build, a browser's own only in the web
// app's, and the phone layout's only in the phone app's.
const papelizListedWorkspaceEyePreviewerChoices = papelizWorkspaceEyePreviewerChoices.filter(
  (eyePreviewerChoice) =>
    (isPapelizDesktopApp ? eyePreviewerChoice.isEyePreviewerChoiceForWebAppOnly !== true : eyePreviewerChoice.isEyePreviewerChoiceForDesktopAppOnly !== true) &&
    (isPapelizMobileApp || eyePreviewerChoice.isEyePreviewerChoiceForPhoneLayoutOnly !== true),
)

// A pick, in a vault, of a state the start screen shows (a Templates page, the Synced Vaults page, the gear's Sync
// page): the vault closes first, the usual way (its notes are saved), or the made-up vault goes back to live.
async function leaveVaultForStartScreenPreview(): Promise<void> {
  if (usePapelizWorkspaceEyePreviewerStore.getState().heldWorkspaceEyePreviewerState !== null) {
    await returnPapelizWorkspaceEyePreviewerToLive()
    return
  }
  if (usePapelizWorkspaceStore.getState().openVault !== null) await usePapelizWorkspaceStore.getState().closeVaultInWorkspace()
}

// The menu's first width, before it is measured and placed with its right edge under the button's.
const papelizTopBarPreviewerMenuWidth = 192

// Puts the eye previewer back to live only while it holds a state: its Live also closes its made-up vault and
// clears the Assistant's made-up chat, which nothing else should do.
function returnPapelizWorkspaceEyePreviewerToLiveWhenHeld(): void {
  if (usePapelizWorkspaceEyePreviewerStore.getState().heldWorkspaceEyePreviewerState !== null) void returnPapelizWorkspaceEyePreviewerToLive()
}

// The previewer, in the top bar's right-hand group, development builds only
// (papeliz-top-bar-previewer-slot.tsx): one dark eye whose menu lists Live and the sections, each with how many
// states it holds. A section opens its groups in the menu's place, with Back, and a group its states; a section with
// one group opens its states straight away. The list is the same on the start screen and in a vault. It holds:
// - the eye previewer's states: the start screen's, and a vault's (papeliz-workspace-eye-previewer.ts);
// - the Templates pages', the Synced Vaults page's and the gear's Sync page's, which the start screen shows;
// - Sync's stand-in engine, a switch that loads the page again with the scenario picked.
// One state is held at a time: a pick first puts every other previewer back to live, and Live puts all four
// back. A dot on the eye, and on the group's row, says a state is held, and the menu opens on that group.
export function PapelizTopBarPreviewerButton({ topBarPreviewerPlace }: { topBarPreviewerPlace: PapelizTopBarPreviewerPlace }) {
  const heldWorkspaceEyePreviewerState = usePapelizWorkspaceEyePreviewerStore((eyePreviewerState) => eyePreviewerState.heldWorkspaceEyePreviewerState)
  const isWorkspaceEyePreviewerStateSettingUp = usePapelizWorkspaceEyePreviewerStore((eyePreviewerState) => eyePreviewerState.isWorkspaceEyePreviewerStateSettingUp)
  const isTemplateGalleryPagePreviewHeld = usePapelizTemplateGalleryPagePreviewStore((templateGalleryPagePreviewState) => templateGalleryPagePreviewState.heldTemplateGalleryPagePreview !== null)
  const isSyncedVaultsPagePreviewHeld = usePapelizSyncSyncedVaultsPagePreviewStore((syncedVaultsPagePreviewState) => syncedVaultsPagePreviewState.heldSyncedVaultsPagePreview !== null)
  const isSyncEnginePreviewHeld = usePapelizSyncEnginePreviewStore((syncEnginePreviewState) => syncEnginePreviewState.heldSyncEnginePreview !== null)
  const [previewerMenuPosition, setPreviewerMenuPosition] = useState<PapelizPopoverMenuPosition | null>(null)
  // The section whose groups the menu shows, and the group whose states it shows; both null for the first level.
  const [shownPreviewerSectionName, setShownPreviewerSectionName] = useState<string | null>(null)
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
  const syncPagesPreviewerMenuItems = usePapelizSyncPagesPreviewerMenuItems(() => {
    returnPapelizWorkspaceEyePreviewerToLiveWhenHeld()
    returnPapelizTemplateGalleryPageToLive()
    returnPapelizSyncSyncedVaultsPageToLive()
  })

  // While any previewer holds a state, nothing the app does is kept (papeliz-eye-previewer-session.ts).
  useEffect(() => startFollowingPapelizEyePreviewers(), [])
  // The made-up Sync engine stays on the start screen: a vault opened from here gets the live one. The eye previewer's
  // made-up vault keeps the made-up engine its state attached it to.
  useEffect(
    () =>
      topBarPreviewerPlace === 'start-screen'
        ? () => {
            if (!isPapelizWorkspaceEyePreviewerVault(usePapelizWorkspaceStore.getState().openVault)) returnPapelizSyncEnginePreviewToLive()
          }
        : undefined,
    [topBarPreviewerPlace],
  )

  const eyePreviewerMenuItems = papelizListedWorkspaceEyePreviewerChoices.map(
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
  // The start screen's pages, listed in a vault too: there a pick closes the vault first.
  const startScreenPageMenuItems = [...templateGalleryPagePreviewerMenuItems, ...syncedVaultsPagePreviewerMenuItems, ...syncPagePreviewerMenuItems, ...syncPagesPreviewerMenuItems].map(
    (startScreenPageMenuItem): PapelizPopoverMenuItem =>
      topBarPreviewerPlace === 'start-screen'
        ? startScreenPageMenuItem
        : { ...startScreenPageMenuItem, onMenuItemSelect: () => void leaveVaultForStartScreenPreview().then(() => startScreenPageMenuItem.onMenuItemSelect()) },
  )

  const previewerGroups = splitPapelizPreviewerMenuItemsIntoGroups([...eyePreviewerMenuItems, ...startScreenPageMenuItems])
  const previewerGroupHoldingState = findPapelizPreviewerGroupHoldingState(previewerGroups)
  // The stand-in engine is a switch rather than a held state: its tick is on the one running, Off included, so it never
  // counts as a held state. Its row's dot says a stand-in runs.
  const runningSyncStandInScenarioText = readPapelizSyncDevFakeEngineScenarioText()
  const syncStandInPreviewerGroup = splitPapelizPreviewerMenuItemsIntoGroups([
    {
      menuItemKey: 'stand-in-sync-off',
      menuItemLabel: 'Off',
      MenuItemIcon: CloudOff,
      menuItemGroupHeading: papelizSyncStandInGroupHeading,
      isMenuItemChecked: runningSyncStandInScenarioText === null,
      onMenuItemSelect: () => pickPapelizSyncDevFakeEngineScenario(null),
    },
    ...papelizSyncFakeEngineScenarios.map(
      (fakeEngineScenario): PapelizPopoverMenuItem => ({
        menuItemKey: `stand-in-sync-${fakeEngineScenario}`,
        menuItemLabel: describePapelizSyncStandInScenarioLabel(fakeEngineScenario),
        MenuItemIcon: Cloud,
        isMenuItemChecked: runningSyncStandInScenarioText === fakeEngineScenario,
        onMenuItemSelect: () => pickPapelizSyncDevFakeEngineScenario(fakeEngineScenario),
      }),
    ),
  ])[0]!
  const previewerSections = gatherPapelizPreviewerGroupsIntoSections([...previewerGroups, syncStandInPreviewerGroup])
  const isPreviewerStateHeld = heldWorkspaceEyePreviewerState !== null || isTemplateGalleryPagePreviewHeld || isSyncedVaultsPagePreviewHeld || isSyncEnginePreviewHeld
  const isPreviewerGroupMarked = (previewerGroup: PapelizTopBarPreviewerGroup) =>
    previewerGroup === previewerGroupHoldingState || (previewerGroup === syncStandInPreviewerGroup && runningSyncStandInScenarioText !== null)
  const shownPreviewerSection = previewerSections.find((previewerSection) => previewerSection.previewerSectionName === shownPreviewerSectionName) ?? null
  const shownPreviewerGroup = shownPreviewerSection?.previewerSectionGroups.find((previewerGroup) => previewerGroup.previewerGroupHeading === shownPreviewerGroupHeading) ?? null

  const returnEveryPreviewerToLive = () => {
    returnPapelizWorkspaceEyePreviewerToLiveWhenHeld()
    returnPapelizTemplateGalleryPageToLive()
    returnPapelizSyncSyncedVaultsPageToLive()
    returnPapelizSyncEnginePreviewToLive()
  }

  // Opens a section: its groups, or straight away the states of its one group.
  const showPreviewerSection = (previewerSection: PapelizTopBarPreviewerSection) => {
    setShownPreviewerSectionName(previewerSection.previewerSectionName)
    setShownPreviewerGroupHeading(previewerSection.previewerSectionGroups.length === 1 ? previewerSection.previewerSectionGroups[0]!.previewerGroupHeading : null)
  }

  const makePreviewerSectionMenuItem = (previewerSection: PapelizTopBarPreviewerSection): PapelizPopoverMenuItem => ({
    menuItemKey: `section ${previewerSection.previewerSectionName}`,
    menuItemLabel: previewerSection.previewerSectionName,
    MenuItemIcon: papelizTopBarPreviewerSectionIconsByName[previewerSection.previewerSectionName] ?? Layers,
    menuItemTrailingText: String(countPapelizPreviewerSectionStates(previewerSection)),
    MenuItemEndIcon: ChevronRight,
    isMenuItemMarked: previewerSection.previewerSectionGroups.some(isPreviewerGroupMarked),
    isMenuItemKeepingMenuOpen: true,
    onMenuItemSelect: () => showPreviewerSection(previewerSection),
  })

  const makePreviewerGroupMenuItem = (previewerGroup: PapelizTopBarPreviewerGroup, previewerGroupIndex: number): PapelizPopoverMenuItem => ({
    menuItemKey: `group ${previewerGroup.previewerGroupHeading}`,
    menuItemLabel: previewerGroup.previewerGroupName,
    MenuItemIcon: papelizTopBarPreviewerGroupIconsByHeading[previewerGroup.previewerGroupHeading] ?? Layers,
    menuItemGroupHeading: previewerGroupIndex === 0 ? previewerGroup.previewerSectionName : undefined,
    menuItemTrailingText: String(previewerGroup.previewerGroupMenuItems.length),
    MenuItemEndIcon: ChevronRight,
    isMenuItemMarked: isPreviewerGroupMarked(previewerGroup),
    isMenuItemKeepingMenuOpen: true,
    onMenuItemSelect: () => setShownPreviewerGroupHeading(previewerGroup.previewerGroupHeading),
  })

  // Back from a group goes to its section's groups, or to the sections when the section has only that group.
  const goBackFromPreviewerGroup = () => {
    if ((shownPreviewerSection?.previewerSectionGroups.length ?? 0) > 1) setShownPreviewerGroupHeading(null)
    else setShownPreviewerSectionName(null)
  }

  const previewerMenuItems: PapelizPopoverMenuItem[] =
    shownPreviewerSection === null
      ? [
          { menuItemKey: 'live', menuItemLabel: 'Live', MenuItemIcon: Eye, isMenuItemChecked: !isPreviewerStateHeld, onMenuItemSelect: returnEveryPreviewerToLive },
          ...previewerSections.map(makePreviewerSectionMenuItem),
        ]
      : shownPreviewerGroup === null
        ? [
            { menuItemKey: 'back', menuItemLabel: 'Back', MenuItemIcon: ChevronLeft, isMenuItemKeepingMenuOpen: true, onMenuItemSelect: () => setShownPreviewerSectionName(null) },
            ...shownPreviewerSection.previewerSectionGroups.map(makePreviewerGroupMenuItem),
          ]
        : [
            { menuItemKey: 'back', menuItemLabel: 'Back', MenuItemIcon: ChevronLeft, isMenuItemKeepingMenuOpen: true, onMenuItemSelect: goBackFromPreviewerGroup },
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
        aria-busy={isWorkspaceEyePreviewerStateSettingUp || undefined}
        data-papeliz-top-bar-previewer-held-group={previewerGroupHoldingState?.previewerGroupHeading ?? (isPreviewerStateHeld ? 'elsewhere' : 'live')}
        onClick={(clickEvent) => {
          // Under the button, its right edge under the button's, on the held state's group when this screen has it.
          const previewerButtonRect = clickEvent.currentTarget.getBoundingClientRect()
          setShownPreviewerSectionName(previewerGroupHoldingState?.previewerSectionName ?? null)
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
          menuContentKey={shownPreviewerGroup?.previewerGroupHeading ?? shownPreviewerSection?.previewerSectionName ?? 'sections'}
          onMenuClose={() => setPreviewerMenuPosition(null)}
        />
      )}
    </>
  )
}
