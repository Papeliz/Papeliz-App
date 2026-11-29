import { useMemo } from 'react'
import { isPapelizMobileApp } from 'virtual:papeliz-mobile-platform-availability'
import { create } from 'zustand'
import { papelizHiddenVaultEntriesShownSettingName, readPapelizUserSetting, writePapelizUserSetting } from '../settings/papeliz-user-settings'
import { createPapelizWikilinkTargetResolver, getVaultNoteRelativePathForNewWikilinkTarget } from '../links/papeliz-wikilink-targets'
import { rewritePapelizVaultNoteWikilinksForRenames, type PapelizVaultNotePathRename } from '../links/papeliz-wikilink-rename-rewrite'
import type { PapelizNoteViewMode } from '../note-editor/papeliz-note-editor'
import type { PapelizOpenVault } from '../vault/papeliz-open-vault'
import {
  describePapelizVaultError,
  isPapelizVaultEntryMissingError,
  isPapelizVaultKeptBeyondThisTab,
  PapelizVaultOperationError,
  type PapelizVaultAdapter,
  type PapelizVaultEntryKind,
  type PapelizVaultTreeEntry,
} from '../vault/papeliz-vault-adapter'
import {
  describePapelizErrorSentence,
  describePapelizFailureCode,
  describePapelizFailureMessage,
  papelizUnknownFailureSentence,
} from '../vault/papeliz-failure-code-words'
import {
  describeVaultEntryNameProblem,
  getVaultEntryName,
  getVaultEntryParentFolderRelativePath,
  getVaultNoteTitle,
  isVaultFileRelativePathSyncable,
  isVaultNoteFileName,
  isVaultRelativePathHidden,
  isVaultRelativePathInsideFolder,
  isVaultRelativePathInTrash,
  joinVaultRelativePath,
  papelizVaultChatSessionFolderName,
  papelizVaultEarlierChatSessionFolderName,
  papelizVaultNoteFileExtension,
  papelizVaultRootFolderRelativePath,
  papelizVaultSettingsFolderName,
  pickFreeVaultEntryName,
  replaceVaultRelativePathPrefix,
  splitVaultFileNameAtExtension,
  splitVaultRelativePath,
} from '../vault/papeliz-vault-relative-paths'
import { readPapelizBrowserStorageEstimate } from '../vault/papeliz-browser-vault-storage'
import {
  changePapelizEndToEndVaultPassphrase,
  changePapelizVaultToEndToEnd,
  changePapelizVaultToStandard,
  isPapelizEndToEndVaultAdapter,
  readPapelizEndToEndVaultStoredAdapter,
  readPapelizOpenVaultEncryptionStateOnceNoChangeRuns,
  type PapelizVaultEncryptionKindChangeDirection,
  type PapelizVaultEncryptionKindChangeProgressListener,
  type PapelizVaultEncryptionKindChangeResult,
  type PapelizVaultPassphraseChangeResult,
} from '../vault/papeliz-vault-encryption'
import type { PapelizVaultFolderImportOptions, PapelizVaultFolderImportPlan, PapelizVaultFolderImportResult } from '../vault/papeliz-vault-folder-import'
import { addPapelizImportedTemplateFolder, papelizImportedTemplateFoldersFileName } from '../template-gallery/papeliz-template-gallery-imported-folders'
import {
  reportPapelizSyncVaultEntryMovedToTrash,
  reportPapelizSyncVaultEntryRenamed,
  reportPapelizSyncVaultFileSaved,
  reportPapelizSyncVaultFolderCopied,
} from '../sync/papeliz-sync-workspace-reports'
import {
  carryVaultEntryOrderThroughMove,
  formatPapelizFileListOrderFile,
  listVaultFolderEntryNamesInOrder,
  papelizFileListOrderFileName,
  parsePapelizFileListOrderFile,
  placeVaultEntryName,
  type PapelizVaultEntryOrder,
  type PapelizVaultEntryPlacement,
} from './papeliz-vault-entry-order'
import { readPapelizBrowserVaultPreviewStandIn } from './papeliz-browser-vault-backup-reminder-store'
import { isPapelizEyePreviewerVaultId } from './papeliz-eye-previewer-vault-id'
import { usePapelizWorkspacePanelWidthsStore } from './papeliz-workspace-panel-widths-store'
import { runPapelizWorkspaceVaultCloseResetListeners } from './papeliz-workspace-vault-close-reset-listeners'
import {
  reindexPapelizVaultKnowledgeNotes,
  usePapelizVaultKnowledgeStore,
  type PapelizReindexedVaultNote,
} from './papeliz-vault-knowledge-store'
import {
  findVaultTrashEntryRestorePath,
  formatPapelizTrashOriginsFile,
  papelizTrashOriginsFileName,
  parsePapelizTrashOriginsFile,
  recordVaultEntryMovedToTrash,
  takeVaultEntryRestoredFromTrash,
  type PapelizVaultTrashRecord,
} from './papeliz-vault-trash-origins'
import {
  carryVaultEntryLocksThroughMove,
  findLockingVaultEntry,
  findVaultNoteEditingLock,
  formatPapelizLockedEntriesFile,
  papelizLockedEntriesFileName,
  parsePapelizLockedEntriesFile,
  parsePapelizWholeVaultEditingLock,
  type PapelizVaultNoteEditingLock,
  removeVaultEntryLocksInside,
} from './papeliz-vault-entry-locks'
import {
  carryVaultEntryLooksThroughMove,
  formatPapelizFileListLooksFile,
  papelizFileListLooksFileName,
  parsePapelizFileListLooksFile,
  removeVaultEntryLooksInside,
  setPapelizVaultEntryLook,
  type PapelizVaultEntryLook,
  type PapelizVaultEntryLooks,
} from './papeliz-vault-entry-looks'
import { mergePapelizVaultNoteText, resolvePapelizVaultNoteMerge, type PapelizVaultNoteMergeChoice, type PapelizVaultNoteMergeResult } from '../vault/papeliz-vault-note-merge'
import {
  carryPapelizNoteRecoveryDraftsThroughMove,
  deletePapelizNoteRecoveryDraft,
  deletePapelizNoteRecoveryDraftsInside,
  listPapelizNoteRecoveryDraftsOfVault,
  papelizNoteRecoveryDraftAfterTypingStopsMilliseconds,
  papelizNoteRecoveryDraftWhileTypingMilliseconds,
  readPapelizNoteRecoveryDraft,
  writePapelizNoteRecoveryDraft,
} from './papeliz-note-recovery-drafts'
import {
  deletePapelizRememberedNoteTabs,
  pickPapelizRememberedNoteTabsStillInVault,
  readPapelizRememberedNoteTabs,
  writePapelizRememberedNoteTabs,
} from '../vault/papeliz-remembered-note-tabs'
import { carryPapelizOwnNoteSavesAfterRename, notePapelizOwnNoteSave, readPapelizOwnNoteSavesBeforeRename } from '../device-log/papeliz-own-note-saves'
import { startPapelizDeviceLogWorkspaceWatch } from '../device-log/papeliz-device-log-workspace-watch'
import { startPapelizNoteChecksWorkspaceWatch } from '../note-checks/papeliz-note-checks-workspace-watch'
import { isPapelizNoteHeldAsZeroBytes, notePapelizNoteCheckSaveTookInOutsideChange, usePapelizNoteChecksStore } from '../note-checks/papeliz-note-checks-store'
import {
  announcePapelizVaultChange,
  createPapelizVaultChangeReloadScheduler,
  papelizVaultChangePollMilliseconds,
  subscribeToPapelizVaultChanges,
} from './papeliz-vault-change-channel'
import {
  startPapelizWorkspaceIssueLog,
  usePapelizWorkspaceIssueLogStore,
  type PapelizWorkspaceIssueLogLine,
  type PapelizWorkspaceIssueLogRecorder,
  type PapelizWorkspaceNoticeTone,
} from './papeliz-workspace-issue-log-store'
import {
  addPapelizWorkspaceNoticeFailureToIssueLog,
  describePapelizNoteCloseFailedNotice,
  describePapelizNoteCopiedNotice,
  describePapelizNoteCopyFailedNotice,
  describePapelizNoteCreatedNotice,
  describePapelizNoteCreateFailedNotice,
  describePapelizNoteDuplicatedNotice,
  describePapelizNoteMovedNotice,
  describePapelizNoteMoveFailedNotice,
  describePapelizNotePastedNotice,
  describePapelizNotePasteFailedNotice,
  describePapelizNoteRecoveryFoundNotice,
  describePapelizNoteRestoredNotice,
  describePapelizNoteRestoreFailedNotice,
  describePapelizNotesLoadFailedNotice,
  describePapelizNotesTrashedNotice,
  describePapelizNoteTabClosedElsewhereNotice,
  describePapelizNoteTrashedNotice,
  describePapelizNoteTrashFailedNotice,
  describePapelizUncataloguedWorkspaceNotice,
  describePapelizVaultSettingsSaveFailedNotice,
  readPapelizWorkspaceNoticeFailureReason,
  type PapelizWorkspaceNoticeContent,
} from './papeliz-workspace-notice-catalogue'

export type { PapelizNoteViewMode }
export type { PapelizVaultEntryPlacement }

// A text file is in front: an open tab that isn't a `.md` note (JSON, `.gitignore`, a script).
export function selectIsVaultTextFileTabInFront(workspaceState: Pick<PapelizWorkspaceState, 'activeVaultNoteRelativePath'>): boolean {
  return workspaceState.activeVaultNoteRelativePath !== null && !isVaultNoteFileName(getVaultEntryName(workspaceState.activeVaultNoteRelativePath))
}

// The tab in front when it is a `.md` note, or null when no tab or a text file is in front: the
// note the AI Assistant sees, so a text file never goes to the provider as the open note.
export function selectActiveVaultMarkdownNoteRelativePath(workspaceState: Pick<PapelizWorkspaceState, 'activeVaultNoteRelativePath'>): string | null {
  return selectIsVaultTextFileTabInFront(workspaceState) ? null : workspaceState.activeVaultNoteRelativePath
}

// The view the tab in front shows: a text file has only MD Code, while the view picked for notes
// stays as it was and comes back on a note's tab.
export function selectShownNoteViewMode(workspaceState: Pick<PapelizWorkspaceState, 'activeVaultNoteRelativePath' | 'noteViewMode'>): PapelizNoteViewMode {
  return selectIsVaultTextFileTabInFront(workspaceState) ? 'md-code' : workspaceState.noteViewMode
}

// The locked note or folder that keeps the open note from being edited, or null.
export function selectActiveVaultNoteLockingEntry(workspaceState: Pick<PapelizWorkspaceState, 'lockedVaultEntryRelativePaths' | 'activeVaultNoteRelativePath'>): string | null {
  return findLockingVaultEntry(workspaceState.lockedVaultEntryRelativePaths, workspaceState.activeVaultNoteRelativePath)
}
// Maps an editing lock into the workspace failure code used across note and media writes.
export function describePapelizVaultNoteEditingLockFailureCode(
  vaultNoteEditingLock: PapelizVaultNoteEditingLock,
  vaultEntryRelativePath: string,
): string {
  switch (vaultNoteEditingLock.vaultNoteEditingLockKind) {
    case 'single-file-read-only':
      return 'Read Only File'
    case 'hidden-folder':
      return 'Hidden Folder'
    case 'whole-vault':
      return 'All Notes Locked'
    case 'vault-entry':
      return vaultNoteEditingLock.lockingVaultEntryRelativePath === vaultEntryRelativePath && isVaultNoteFileName(vaultEntryRelativePath)
        ? 'Note Locked'
        : 'Folder Locked'
  }
}

// What keeps the open note from being edited, or null: a hidden folder, the whole vault's lock, or
// its own or a folder's lock.
export function usePapelizActiveVaultNoteEditingLock(): PapelizVaultNoteEditingLock | null {
  const isWholeVaultEditingLocked = usePapelizWorkspaceStore((workspaceState) => workspaceState.isWholeVaultEditingLocked)
  const lockedVaultEntryRelativePaths = usePapelizWorkspaceStore((workspaceState) => workspaceState.lockedVaultEntryRelativePaths)
  const activeVaultNoteRelativePath = usePapelizWorkspaceStore((workspaceState) => workspaceState.activeVaultNoteRelativePath)
  const isOpenVaultSingleFileReadOnly = usePapelizWorkspaceStore((workspaceState) => workspaceState.openVault?.papelizVaultAdapter.papelizVaultKind === 'single-file-read-only')
  return useMemo(
    () => findVaultNoteEditingLock(isWholeVaultEditingLocked, lockedVaultEntryRelativePaths, activeVaultNoteRelativePath, isOpenVaultSingleFileReadOnly),
    [isWholeVaultEditingLocked, lockedVaultEntryRelativePaths, activeVaultNoteRelativePath, isOpenVaultSingleFileReadOnly],
  )
}

// 'save-conflict': the note was saved elsewhere (another tab, another app) while this tab had changes
// to it, and the two touch the same lines; the save waits for the user to settle them.
export type PapelizNoteSaveState = 'saved' | 'unsaved' | 'saving' | 'save-failed' | 'save-conflict'

// A note saved elsewhere while this tab had changes to it, where the two edits touch the same lines.
// A save that can't go ahead by itself: both changed the same lines, or the note was moved or
// trashed elsewhere while this tab had changes to it.
export type PapelizVaultNoteSaveConflict =
  | {
      vaultNoteSaveConflictKind: 'same-lines-changed'
      vaultNoteRelativePath: string
      // The version this tab's changes were made on, the version saved since, and this tab's.
      baseVaultNoteText: string
      savedElsewhereVaultNoteText: string
      myVaultNoteText: string
      vaultNoteMergeResult: PapelizVaultNoteMergeResult
    }
  | {
      vaultNoteSaveConflictKind: 'deleted-elsewhere'
      vaultNoteRelativePath: string
    }

// What to do with a note moved or trashed elsewhere: write this tab's copy back, or close it.
export type PapelizVaultNoteDeletedElsewhereChoice = 'keep-my-copy' | 'close-note'

// One note that has been opened in a tab. `loadedNoteSessionId` stays the same across renames, so
// the MD Code keeps its undo history and autosave keeps writing to the right file.
export interface PapelizLoadedVaultNote {
  loadedNoteSessionId: number
  noteLoadState: 'loading' | 'loaded' | 'load-failed'
  noteLoadErrorMessage: string | null
  savedVaultNoteText: string
  draftVaultNoteText: string
  noteSaveState: PapelizNoteSaveState
  noteSaveErrorMessage: string | null
}

export interface PapelizWorkspaceNoticeAction {
  workspaceNoticeActionLabel: string
  onWorkspaceNoticeAction: () => void
}

export interface PapelizWorkspaceNotice {
  workspaceNoticeId: number
  // Green for something done, amber for a warning, red for a failure.
  workspaceNoticeKind: PapelizWorkspaceNoticeTone
  workspaceNoticeMessage: string
  // The action its More Info window offers, such as Try Again or Undo.
  workspaceNoticeAction: PapelizWorkspaceNoticeAction | null
  // Its issue in the log (papeliz-workspace-issue-log-store.ts), which More Info opens.
  workspaceIssueLogEntryId: string
}

// A notice the catalogue doesn't word yet takes "info" as green, as before.
export type PapelizWorkspaceNoticeKindAsked = PapelizWorkspaceNoticeTone | 'info'

// An AI Assistant proposal shown whole, read-only, in a tab of its own in place of the open note,
// until it is accepted, rejected or closed. It is held in memory: nothing is written for it.
export interface PapelizAssistantProposalPreview {
  previewedAssistantProposalId: string
  previewedVaultNoteRelativePath: string
  previewedVaultNoteText: string
}

export type PapelizVaultEntryRenameResult =
  | { vaultEntryRenameOutcome: 'renamed' | 'unchanged'; renamedVaultEntryRelativePath: string }
  // The failure behind the problem: its code ("Name Taken"), the caught error, or null when only its sentence is known.
  | { vaultEntryRenameOutcome: 'refused'; vaultEntryRenameProblem: string; vaultEntryRenameFailure: unknown }

export type PapelizNewVaultFolderNamingResult =
  | { newVaultFolderNamingOutcome: 'created'; newVaultFolderRelativePath: string }
  | { newVaultFolderNamingOutcome: 'refused'; newVaultFolderNameProblem: string; newVaultFolderNameFailure: unknown }

interface PapelizWorkspaceState {
  openVault: PapelizOpenVault | null
  vaultTreeEntries: PapelizVaultTreeEntry[]
  vaultTreeLoadState: 'loading' | 'loaded' | 'load-failed'
  openNoteTabRelativePaths: string[]
  activeVaultNoteRelativePath: string | null
  loadedVaultNotesByRelativePath: Record<string, PapelizLoadedVaultNote>
  noteViewMode: PapelizNoteViewMode
  // Lock: the note can be read, selected and searched, but not changed, in both views.
  // The note or folder Copy picked up, waiting for Paste.
  copiedVaultEntry: PapelizVaultTreeEntry | null
  // Notes and folders locked against editing in the open vault (papeliz-vault-entry-locks.ts).
  lockedVaultEntryRelativePaths: readonly string[]
  // Each note's or folder's color and icon in the file list (papeliz-vault-entry-looks.ts).
  vaultEntryLooks: PapelizVaultEntryLooks
  // Lock All Notes: every note is read-only, the per-note and per-folder locks above kept as they are.
  isWholeVaultEditingLocked: boolean
  // Show Hidden: the file list also lists hidden folders and notes (`.csessions`, `.trash`, …).
  areHiddenVaultEntriesShown: boolean
  expandedVaultFolderRelativePaths: Record<string, true>
  vaultEntryBeingRenamedRelativePath: string | null
  // New note: the note just made whose name box is open. Escape on that name box takes it back
  // while it is still empty (cancelRenamingVaultEntry); any other way out keeps it.
  newVaultNoteBeingNamedRelativePath: string | null
  // New folder: the folder ('' is the top of the vault) where a new folder's name is being typed.
  // Nothing is made until the name is confirmed, so Escape leaves no folder behind.
  newVaultFolderParentRelativePath: string | null
  isExplorerPanelOpen: boolean
  isAssistantPanelOpen: boolean
  // Which of the two side panels opened last: it stays when the window gets too narrow for both.
  lastOpenedWorkspaceSidePanel: PapelizWorkspaceSidePanel
  // The docked file list closed only to make room for the Assistant: it opens again when the
  // Assistant closes. Closing or opening the file list yourself clears it.
  isExplorerPanelClosedForAssistant: boolean
  isFocusModeOn: boolean
  // The "Close vault?" question is open. Every button that leaves the vault asks it first.
  isVaultCloseConfirmationShown: boolean
  // A close asked while a note can't be saved: the window that names the note, with Go to Note (papeliz-workspace.tsx).
  vaultCloseQuestion: PapelizVaultCloseQuestion | null
  // The End-to-end vault Lock Now just locked: the start screen shows its Unlock, saying it's locked,
  // and takes this back.
  lockedEndToEndVaultForUnlock: PapelizLockedEndToEndVaultForUnlock | null
  // A change of the open vault's encryption is running (Settings › Vault › Encryption), from the press until it gives the
  // vault back (or, when it stopped part-way, until the vault closes): its notes are saved and closed, nothing reads or
  // watches the vault, and every write to it is refused. The Settings panel stays up meanwhile.
  isOpenVaultEncryptionChanging: boolean
  // A window of Settings › Vault › Encryption is up (a change of kind, or Change Passphrase), whatever it shows: running,
  // Done or a failure. The Settings panel it's drawn in stays up meanwhile, so Done's window can't be taken away. Set by
  // the window's card while it shows, and cleared on every way it goes.
  isVaultEncryptionChangeWindowShown: boolean
  // The file list's chosen order in the open vault (see papeliz-vault-entry-order.ts).
  vaultEntryOrder: PapelizVaultEntryOrder
  // The notices showing, oldest first, each counting down on its own. They stack, newest on top, at most three at once:
  // a fourth lets the oldest go.
  workspaceNotices: PapelizWorkspaceNotice[]
  assistantProposalPreview: PapelizAssistantProposalPreview | null
  // Saves waiting on the user to settle a clash with a version saved elsewhere, by loaded note.
  vaultNoteSaveConflictsByLoadedNoteSessionId: Record<number, PapelizVaultNoteSaveConflict>

  openVaultInWorkspace: (papelizOpenVault: PapelizOpenVault, openVaultOptions: PapelizOpenVaultInWorkspaceOptions) => Promise<void>
  closeVaultInWorkspace: () => Promise<void>
  refreshVaultTree: () => Promise<void>
  openVaultNote: (vaultNoteRelativePath: string) => Promise<void>
  openOrCreateVaultNoteForWikilinkTarget: (wikilinkTargetVaultNoteRelativePath: string | null, wikilinkTargetNoteName: string) => Promise<void>
  closeVaultNoteTab: (vaultNoteRelativePath: string) => Promise<void>
  // A tab's menu: every other tab, or every tab, closes as its × would (saved first; one that can't
  // be saved stays open). Close Others brings the kept tab to the front.
  closeOtherVaultNoteTabs: (keptVaultNoteRelativePath: string) => Promise<void>
  closeAllVaultNoteTabs: () => Promise<void>
  // Puts an open note's tab at `targetNoteTabIndex` among the open tabs (a drag in the tab strip).
  moveVaultNoteTab: (vaultNoteRelativePath: string, targetNoteTabIndex: number) => void
  updateVaultNoteDraftText: (loadedNoteSessionId: number, draftVaultNoteText: string) => void
  saveVaultNoteNow: (vaultNoteRelativePath: string) => Promise<void>
  saveAllVaultNotesNow: () => Promise<void>
  createVaultNoteInFolder: (vaultFolderRelativePath: string) => Promise<void>
  // Opens a name box for a new folder in the file list (see newVaultFolderParentRelativePath).
  createVaultFolderInFolder: (vaultFolderRelativePath: string) => Promise<void>
  // Makes the new folder under the typed name, or says what is wrong with the name.
  finishNamingNewVaultFolder: (typedVaultFolderName: string) => Promise<PapelizNewVaultFolderNamingResult>
  cancelNamingNewVaultFolder: () => void
  renameVaultEntry: (vaultEntryRelativePath: string, typedVaultEntryName: string) => Promise<PapelizVaultEntryRenameResult>
  moveVaultEntryToTrash: (vaultEntryRelativePath: string) => Promise<void>
  // Restore: moves a note or folder from `.trash/` back where it was (papeliz-vault-trash-origins.ts),
  // under a free name, making its folders again when they are gone. Gives back where it went.
  restoreVaultEntryFromTrash: (vaultTrashEntryRelativePath: string, vaultTrashEntryKind: PapelizVaultEntryKind) => Promise<string | null>
  // Moves a note or folder into another folder ('' is the top of the vault), as a drag in the file
  // list does. Refused, with a notice, when the name is taken there or a folder would go into itself.
  moveVaultEntryIntoFolder: (vaultEntryRelativePath: string, targetVaultFolderRelativePath: string) => Promise<void>
  // For accepted assistant proposals. An open note changes in its tab (so Undo can take it back)
  // and is saved right away; a closed note is written straight to the vault. Both throw on failure.
  // `assistantVaultNoteWritePurpose` 'saved-chat-session' marks the Assistant's own saved chat, which
  // is kept up to date whatever is locked.
  // An open note with nothing unsaved takes its file's text again, after something in this tab (Sync bringing a
  // note back, say) changed the file without the workspace: other tabs hear of such a change, this one doesn't.
  readVaultNoteAgainAfterChangeHere: (vaultNoteRelativePath: string) => Promise<void>
  // Use Newer Changes (note-checks/): the note's own typing is saved first, and must be; then, in the vault's order,
  // `readStoppedSaveTypingKeepingReplacedNote` judges the note as saved, keeps it (copies it to the trash) and gives
  // the stopped save's typing, which is written, and the editor shows it. Throws, with nothing changed, when the note
  // is locked, its typing can't be saved first, or that call throws.
  replaceVaultNoteWithStoppedSaveTyping: (vaultNoteRelativePath: string, readStoppedSaveTypingKeepingReplacedNote: () => Promise<string>) => Promise<void>
  writeVaultNoteTextFromAssistant: (
    vaultNoteRelativePath: string,
    newVaultNoteText: string,
    assistantVaultNoteWritePurpose?: PapelizAssistantVaultNoteWritePurpose,
    expectedPapelizVaultId?: string,
  ) => Promise<void>
  // Computes and writes an accepted assistant edit atomically against the latest text of an open or closed note.
  editVaultNoteTextFromAssistant: (
    vaultNoteRelativePath: string,
    computeEditedVaultNoteText: (currentVaultNoteText: string) => string,
    expectedPapelizVaultId?: string,
  ) => Promise<void>
  createVaultNoteFromAssistant: (
    vaultNoteRelativePath: string,
    vaultNoteText: string,
    assistantVaultNoteWritePurpose?: PapelizAssistantVaultNoteWritePurpose,
    expectedPapelizVaultId?: string,
  ) => Promise<void>
  // For an accepted AI Assistant proposal to move notes and folders into `.trash`: validated together
  // inside the vault's exclusive turn before moving any entry, with one notice for all.
  moveVaultEntriesToTrashFromAssistant: (vaultEntryRelativePaths: readonly string[], expectedPapelizVaultId?: string) => Promise<void>
  // Saves a picture added to an AI Assistant chat beside the chats, in `.csessions/attachments/`,
  // under a free name made from `preferredAttachmentFileName`. Gives back where it went.
  createChatAttachmentFileFromAssistant: (preferredAttachmentFileName: string, attachmentFileBlob: Blob) => Promise<string>
  // The Assistant's own files, written outside a note's tab, so Sync hears of them at once. Each acts on
  // the vault `papelizVaultAdapter` belongs to: one that closed since is still written, and Sync hears of
  // it at that vault's next open. Both throw on failure.
  // One of Papeliz's files in `.papeliz/`, such as the inline edits' token use, in turn with the
  // store's own `.papeliz/` writes.
  writePapelizVaultSettingsFileFromAssistant: (
    papelizVaultAdapter: PapelizVaultAdapter,
    papelizVaultSettingsFileName: string,
    papelizVaultSettingsFileText: string,
  ) => Promise<void>
  // A rename or move to an exact path, such as a saved chat's into `.csessions/`, in turn with the
  // store's other vault operations. Open tabs aren't carried along.
  moveVaultEntryFromAssistant: (
    papelizVaultAdapter: PapelizVaultAdapter,
    vaultEntryKind: PapelizVaultEntryKind,
    fromVaultEntryRelativePath: string,
    toVaultEntryRelativePath: string,
  ) => Promise<void>
  // A note's or folder's color and icon in the file list; an empty look puts back the default.
  setVaultEntryLook: (vaultEntryRelativePath: string, vaultEntryLook: PapelizVaultEntryLook) => void
  setNoteViewMode: (noteViewMode: PapelizNoteViewMode) => void
  toggleNoteViewMode: () => void
  // Makes a copy beside the original ("Plan copy.md"), right after it in the file list.
  duplicateVaultEntry: (vaultEntryRelativePath: string) => Promise<void>
  // Copy picks a note or folder up; Paste puts a copy of it into a folder (its own name when free).
  copyVaultEntryForPaste: (copiedVaultEntry: PapelizVaultTreeEntry) => void
  pasteCopiedVaultEntry: (targetVaultFolderRelativePath: string) => Promise<void>
  // Import from Files, Zip or Template: the planned files go into a new folder at the vault's top
  // (papeliz-vault-folder-import.ts), which then shows, open, last in the file list. A template's
  // folder is recorded in `.papeliz/imported-template-folders.json`. The caller says what was done.
  importIntoNewVaultFolder: (vaultFolderImportPlan: PapelizVaultFolderImportPlan, vaultFolderImportOptions?: PapelizVaultFolderImportOptions) => Promise<PapelizVaultFolderImportResult>
  // Locks or unlocks a note or a folder (and so every note in it).
  setVaultEntryEditingLocked: (vaultEntryRelativePath: string, isVaultEntryEditingLocked: boolean) => void
  // Locks every note, or lifts that, leaving each note's and folder's own lock as it was.
  setWholeVaultEditingLocked: (isWholeVaultEditingLocked: boolean) => void
  // Shows or hides hidden folders and notes in the file list; remembered in this browser.
  setHiddenVaultEntriesShown: (areHiddenVaultEntriesShown: boolean) => void
  toggleVaultFolderExpanded: (vaultFolderRelativePath: string) => void
  // Opens the file list with `vaultEntryRelativePath` in sight: its folders (and itself, when it is
  // a folder) expanded. The breadcrumbs above a note use it.
  revealVaultEntryInFileList: (vaultEntryRelativePath: string, vaultEntryKind: PapelizVaultEntryKind) => void
  startRenamingVaultEntry: (vaultEntryRelativePath: string) => void
  stopRenamingVaultEntry: () => void
  // Escape on a name box: stops renaming. A new note still being named and still empty isn't kept:
  // its tab closes and the empty file New Note made goes. Gives back whether it went.
  cancelRenamingVaultEntry: () => Promise<boolean>
  // After Settings renames the vault open here: the top bar, the file list and the status bar show the
  // new name.
  setOpenVaultDisplayName: (papelizVaultDisplayName: string) => void
  // Opening the file list or the Assistant closes the other when both won't fit beside the note.
  setExplorerPanelOpen: (isExplorerPanelOpen: boolean) => void
  setAssistantPanelOpen: (isAssistantPanelOpen: boolean) => void
  // After the window is resized or the saved widths load: when both side panels are open and no
  // longer fit, the one opened first closes. After a panel is dragged wider, the dragged one stays.
  fitWorkspaceSidePanelsToWindow: (keptWorkspaceSidePanel?: PapelizWorkspaceSidePanel) => void
  setFocusModeOn: (isFocusModeOn: boolean) => void
  // Showing Close Vault's question saves every note first; while one can't be saved, the unsaved-notes question opens
  // in its place.
  setVaultCloseConfirmationShown: (isVaultCloseConfirmationShown: boolean) => void
  // Before any close: every note saved, then the close goes on, or, while a note can't be saved, the question opens and
  // nothing closes. Gives back whether the close went on.
  askBeforeVaultClose: (vaultCloseKind: PapelizVaultCloseKind, vaultCloseSteps: PapelizVaultCloseSteps) => Promise<boolean>
  // Closing Papeliz for Windows' window: true lets the close go on. While a note can't be saved it asks, and gives back
  // false; Close Anyway then closes the window with closeDesktopWindow, and the close request that makes is let through.
  askBeforeDesktopWindowCloses: (closeDesktopWindow: () => Promise<void>) => Promise<boolean>
  dismissVaultCloseQuestion: () => void
  // Go to Note: the note shows, and a clash's window opens again even if Not Now put it away.
  goToUnsavedVaultNote: (loadedNoteSessionId: number) => Promise<void>
  // Lock Now, for an unlocked End-to-end vault: every note saved, the vault's tabs closed, its notes
  // and key cleared from memory, then the start screen's Unlock. While a note can't be saved, it asks first.
  lockOpenEndToEndVault: () => Promise<void>
  takeLockedEndToEndVaultForUnlock: () => PapelizLockedEndToEndVaultForUnlock | null
  // A change of the open vault to End-to-end or to Standard, run here, so it always finishes in the workspace, whatever
  // happens to the window that started it: every note saved first (the question opens instead while one can't be), the
  // vault held, the change, then the vault open again on what the change gave back. A change refused or a wrong
  // passphrase gives the vault back as it was. One that stopped part-way keeps it held until it closes.
  runOpenVaultEncryptionKindChange: (openVaultEncryptionKindChangeRequest: PapelizOpenVaultEncryptionKindChangeRequest) => Promise<PapelizOpenVaultEncryptionKindChangeRunResult>
  // Change Passphrase for the open End-to-end vault, run here like a change of kind: the Settings panel stays up while it
  // runs, and it takes the vault's lock. Nothing is rewritten, so the vault isn't held.
  runOpenVaultPassphraseChange: (openVaultPassphraseChangeRequest: PapelizOpenVaultPassphraseChangeRequest) => Promise<PapelizVaultPassphraseChangeResult>
  // A write of the vault's own that isn't one of the store's, such as a picture's file: run in the store's order, after
  // every write queued before it, and refused while a change of encryption holds the vault.
  runVaultWriteInWorkspaceOrder: <VaultWriteResult>(vaultWrite: () => Promise<VaultWriteResult>) => Promise<VaultWriteResult>
  setVaultEncryptionChangeWindowShown: (isVaultEncryptionChangeWindowShown: boolean) => void
  // Before a change of encryption: every note saved and closed, the vault no longer watched, and every write to it
  // refused from then on.
  holdOpenVaultForEncryptionChange: () => Promise<void>
  // After it: the vault opens again on the adapter the change gave back (or the one it had, when the
  // change didn't happen).
  finishOpenVaultEncryptionChange: (changedVaultAdapter: PapelizOpenVault['papelizVaultAdapter'] | null) => Promise<void>
  // Puts a note or folder at a place in a folder's order: a drag in the file list. Moves it into
  // that folder first when it is somewhere else.
  placeVaultEntryInFolder: (
    vaultEntryRelativePath: string,
    targetVaultFolderRelativePath: string,
    vaultEntryPlacement: PapelizVaultEntryPlacement,
  ) => Promise<void>
  // Swaps an entry with the one above or below it in its folder (Move up / Move down).
  moveVaultEntryUpOrDown: (vaultEntryRelativePath: string, vaultEntryMoveDirection: 'up' | 'down') => void
  showWorkspaceNotice: (workspaceNoticeKind: PapelizWorkspaceNoticeKindAsked, workspaceNoticeMessage: string, workspaceNoticeAction?: PapelizWorkspaceNoticeAction) => void
  // A notice in the catalogue's words, with the log its work recorded as it ran.
  showWorkspaceIssueNotice: (
    workspaceNoticeContent: PapelizWorkspaceNoticeContent,
    issueLogRecorder: PapelizWorkspaceIssueLogRecorder,
    workspaceNoticeAction?: PapelizWorkspaceNoticeAction,
  ) => void
  // An issue in the log with no notice that counts down, for something that waits on the person (notes in conflict),
  // which shows its own notice until it is dealt with. Gives back the issue's id in the log.
  recordWorkspaceWaitingIssue: (
    workspaceNoticeContent: PapelizWorkspaceNoticeContent,
    issueLogRecorder: PapelizWorkspaceIssueLogRecorder,
    workspaceNoticeAction?: PapelizWorkspaceNoticeAction,
  ) => string
  dismissWorkspaceNotice: (workspaceNoticeId: number) => void
  showAssistantProposalPreview: (assistantProposalPreview: PapelizAssistantProposalPreview) => void
  // Writes the note with each clash settled (Keep both, Keep saved or Keep mine).
  resolveVaultNoteSaveConflict: (
    loadedNoteSessionId: number,
    mergeChoicesByConflictId: Readonly<Record<string, PapelizVaultNoteMergeChoice>>,
  ) => Promise<void>
  // Writes the note back as this tab has it, or closes it and lets its changes go.
  resolveVaultNoteDeletedElsewhere: (loadedNoteSessionId: number, deletedElsewhereChoice: PapelizVaultNoteDeletedElsewhereChoice) => Promise<void>
  closeAssistantProposalPreview: () => void
}

// Which vault Lock Now locked, for the start screen to open its Unlock.
export interface PapelizLockedEndToEndVaultForUnlock {
  papelizVaultId: string
  papelizVaultDisplayName: string
}

// What was asked of the open vault: closing it (Close Vault, or a pick in the vault switcher), Lock Now, closing Papeliz
// for Windows' window, or changing its encryption.
export type PapelizVaultCloseKind = 'close-vault' | 'lock-vault' | 'close-desktop-window' | 'change-vault-encryption'

// Why an open note can't be saved: its save meets a clash (changed, or moved or deleted, elsewhere), it failed, or it was
// still being typed in after the ask's last round of saves.
export type PapelizUnsavedVaultNoteReason = 'changed-elsewhere' | 'moved-or-deleted-elsewhere' | 'save-failed' | 'still-saving'

export interface PapelizUnsavedVaultNoteBeforeClose {
  loadedNoteSessionId: number
  vaultNoteRelativePath: string
  unsavedVaultNoteReason: PapelizUnsavedVaultNoteReason
  // The failed save's code ('File In Use', …); null for a clash or a note still saving.
  noteSaveErrorCode: string | null
}

// The question a close asks while a note can't be saved. Close Anyway is offered only when every note left is a failed
// save (a clash always has a way out that loses nothing, Keep Both), and never for an encryption change; null when
// it isn't.
export interface PapelizVaultCloseQuestion {
  vaultCloseKind: PapelizVaultCloseKind
  unsavedVaultNotesBeforeClose: readonly PapelizUnsavedVaultNoteBeforeClose[]
  closeVaultAnyway: (() => void) | null
  // Whether unsaved typing stays on this device in a recovery copy, for Restore: not in an End-to-end vault, which keeps
  // none, nor in the sample vault.
  isUnsavedTypingKeptOnDevice: boolean
}

// A change of the open vault to End-to-end or to Standard, from Settings › Vault › Encryption.
export interface PapelizOpenVaultEncryptionKindChangeRequest {
  vaultEncryptionKindChangeDirection: PapelizVaultEncryptionKindChangeDirection
  // The new passphrase for End-to-end, typed twice; the current one for Standard.
  vaultPassphrase: string
  onVaultEncryptionKindChangeProgress?: PapelizVaultEncryptionKindChangeProgressListener
}

export type PapelizOpenVaultEncryptionKindChangeRunResult =
  // Nothing started: a note couldn't be saved, and the question that names it is open.
  | { openVaultEncryptionKindChangeOutcome: 'not-started' }
  // Done, and the vault is open again as its new kind.
  | { openVaultEncryptionKindChangeOutcome: 'changed' }
  // Nothing changed, and the vault is open again as it was.
  | { openVaultEncryptionKindChangeOutcome: 'wrong-passphrase' }
  | { openVaultEncryptionKindChangeOutcome: 'refused'; vaultEncryptionFailureCode: string }
  // It stopped part-way: the vault stays held, every write refused, until it closes, and the change carries on the next
  // time it opens.
  | { openVaultEncryptionKindChangeOutcome: 'stopped'; vaultEncryptionFailureCode: string }

// Change Passphrase for the open End-to-end vault.
export interface PapelizOpenVaultPassphraseChangeRequest {
  currentVaultPassphrase: string
  newVaultPassphrase: string
}

export interface PapelizVaultCloseSteps {
  // What the close does once every note is saved.
  continueVaultClose: () => void | Promise<void>
  // What Close Anyway does, after the recovery copies are written; continueVaultClose when not given.
  closeVaultAnyway?: () => void | Promise<void>
  // What lets go of anything the close held ready (a vault picked to open in its place) when the question is left
  // without closing: put away, answered with Go to Note, or replaced by another.
  onVaultCloseQuestionLeft?: () => void
}

export interface PapelizOpenVaultInWorkspaceOptions {
  firstVaultNoteRelativePathToOpen: string | null
  firstNoteViewMode: PapelizNoteViewMode
  expandAllTopLevelFolders: boolean
}

export type PapelizWorkspaceSidePanel = 'explorer' | 'assistant'

// Why the Assistant writes a note: a change the user accepted, or its own saved chat.
export type PapelizAssistantVaultNoteWritePurpose = 'accepted-change' | 'saved-chat-session'

const papelizAutosaveDelayMilliseconds = 700
const papelizWideScreenMediaQuery = '(min-width: 768px)'
// The Assistant starts open only in a window wide enough for it, the file list and the note.
const papelizAssistantOpenAtStartMediaQuery = '(min-width: 1280px)'
// The note keeps at least this much width beside the docked file list and Assistant.
export const papelizNoteAreaMinimumWidth = 480

let nextLoadedNoteSessionId = 1
let nextWorkspaceNoticeId = 1
// At most this many notices show at once, the notice that waits on the person among them.
export const papelizWorkspaceShownNoticeLimit = 3

// The newest notice showing, or null.
export function selectNewestWorkspaceNotice(workspaceState: { workspaceNotices: readonly PapelizWorkspaceNotice[] }): PapelizWorkspaceNotice | null {
  return workspaceState.workspaceNotices.at(-1) ?? null
}
const autosaveTimersByLoadedNoteSessionId = new Map<number, ReturnType<typeof setTimeout>>()

// Saves, creates, renames and moves run one at a time, in order. A rename therefore never races an
// autosave of the same note, and an autosave queued during a rename writes to the new name. A browser
// vault also runs each under its writes lock, so this browser's other tabs wait their turn.
let vaultOperationQueueTail: Promise<unknown> = Promise.resolve()

// While a change of the open vault's encryption holds it, every save, create, rename, move, trash and Assistant write is
// refused, with the code the change's own refusal uses. The change rewrites the vault's files under the workspace: a note
// written now would go in plain beside the encrypted ones, or be removed with the folder the change empties. The hold
// sets it from inside the queue, so whatever was queued before it still runs first.
let isOpenVaultHeldForEncryptionChange = false
const papelizVaultHeldForEncryptionChangeFailureCode = 'Encryption Change Running'
export function isPapelizOpenVaultHeldForEncryptionChange(): boolean {
  return isOpenVaultHeldForEncryptionChange
}
function refuseVaultWriteWhileHeldForEncryptionChange(): Promise<never> {
  return Promise.reject(new PapelizVaultOperationError(papelizVaultHeldForEncryptionChangeFailureCode))
}

// Every tab or window with a vault open in its workspace holds a share of this Web Lock, named for the vault, from the
// open to the close, so a change of the vault's encryption can see another one that has it open. Another tab's
// page, store and adapter can't be held by this one: a note made there during the change, or after it until that tab
// reloads, would be written as the vault's old kind and lost. Every Papeliz tab of this browser, and every window of
// Papeliz for Windows (one web profile), sees the same locks.
export function buildPapelizVaultOpenInWorkspaceLockName(papelizVaultId: string): string {
  return `papeliz-vault-open-in-workspace:${papelizVaultId}`
}

interface PapelizHeldVaultOpenInWorkspaceLock {
  papelizVaultId: string
  // Set once the browser grants it: until then, this tab isn't among its holders.
  isVaultOpenInWorkspaceLockGranted: boolean
  // Settles once it's granted, or let go before that.
  vaultOpenInWorkspaceLockGrant: Promise<void>
  releaseVaultOpenInWorkspaceLock: () => void
}

let heldVaultOpenInWorkspaceLock: PapelizHeldVaultOpenInWorkspaceLock | null = null

// Gives back once this tab's share is granted (at once when it's held already, or with no Web Locks).
function holdVaultOpenInWorkspaceLock(papelizVaultId: string): Promise<void> {
  if (heldVaultOpenInWorkspaceLock?.papelizVaultId === papelizVaultId) return heldVaultOpenInWorkspaceLock.vaultOpenInWorkspaceLockGrant
  letGoOfVaultOpenInWorkspaceLock()
  const browserLockManager = typeof navigator === 'undefined' ? undefined : navigator.locks
  if (browserLockManager === undefined) return Promise.resolve()
  let isReleaseAsked = false
  let resolveHeldVaultOpenLock: (() => void) | null = null
  let settleVaultOpenLockGrant: () => void = () => undefined
  const newlyHeldVaultOpenLock: PapelizHeldVaultOpenInWorkspaceLock = {
    papelizVaultId,
    isVaultOpenInWorkspaceLockGranted: false,
    vaultOpenInWorkspaceLockGrant: new Promise<void>((resolveGrant) => {
      settleVaultOpenLockGrant = resolveGrant
    }),
    releaseVaultOpenInWorkspaceLock: () => {
      isReleaseAsked = true
      newlyHeldVaultOpenLock.isVaultOpenInWorkspaceLockGranted = false
      resolveHeldVaultOpenLock?.()
      settleVaultOpenLockGrant()
    },
  }
  heldVaultOpenInWorkspaceLock = newlyHeldVaultOpenLock
  void browserLockManager
    .request(
      buildPapelizVaultOpenInWorkspaceLockName(papelizVaultId),
      { mode: 'shared' },
      () =>
        new Promise<void>((resolveHeldLock) => {
          resolveHeldVaultOpenLock = resolveHeldLock
          if (isReleaseAsked) resolveHeldLock()
          else newlyHeldVaultOpenLock.isVaultOpenInWorkspaceLockGranted = true
          settleVaultOpenLockGrant()
        }),
    )
    .catch(() => settleVaultOpenLockGrant())
  return newlyHeldVaultOpenLock.vaultOpenInWorkspaceLockGrant
}

function letGoOfVaultOpenInWorkspaceLock(): void {
  heldVaultOpenInWorkspaceLock?.releaseVaultOpenInWorkspaceLock()
  heldVaultOpenInWorkspaceLock = null
}

// How many other tabs or windows have the vault open in their workspace.
async function countOtherTabsWithVaultOpen(papelizVaultId: string): Promise<number> {
  const browserLockManager = typeof navigator === 'undefined' ? undefined : navigator.locks
  if (browserLockManager === undefined) return 0
  const vaultOpenInWorkspaceLockName = buildPapelizVaultOpenInWorkspaceLockName(papelizVaultId)
  const vaultOpenLockHolderCount = ((await browserLockManager.query()).held ?? []).filter((heldBrowserLock) => heldBrowserLock.name === vaultOpenInWorkspaceLockName).length
  const isHeldInThisTab = heldVaultOpenInWorkspaceLock?.papelizVaultId === papelizVaultId && heldVaultOpenInWorkspaceLock.isVaultOpenInWorkspaceLockGranted
  return vaultOpenLockHolderCount - (isHeldInThisTab ? 1 : 0)
}

const papelizVaultOpenInAnotherTabFailureCode = 'Open In Another Tab'

const papelizWindowsReservedDeviceStemPattern = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i
// eslint-disable-next-line no-control-regex
const papelizChatAttachmentControlAndBlockedCharactersPattern = /[\u0000-\u001f\u007f\\/:*?"<>|]+/g
const papelizAssistantLegacyChatSessionFolderNames: readonly string[] = [
  papelizVaultChatSessionFolderName.toLowerCase(),
  papelizVaultEarlierChatSessionFolderName.toLowerCase(),
  'chat sessions',
]

// Turns a user- or provider-supplied attachment name into a cross-platform safe base name and extension.
export function sanitizePapelizChatAttachmentFileName(preferredAttachmentFileName: string): {
  attachmentBaseName: string
  attachmentExtension: string
} {
  const cleanedAttachmentFileName = preferredAttachmentFileName
    .replace(papelizChatAttachmentControlAndBlockedCharactersPattern, '-')
    .replace(/^[\s.]+/, '')
    .replace(/[\s.]+$/, '')
  const attachmentExtensionMatch = /(\.[a-z0-9]{1,8})$/i.exec(cleanedAttachmentFileName)
  const attachmentExtension = attachmentExtensionMatch?.[1] ?? ''
  let attachmentBaseName = cleanedAttachmentFileName
    .slice(0, cleanedAttachmentFileName.length - attachmentExtension.length)
    .replace(/^[\s.]+/, '')
    .replace(/[\s.]+$/, '')
    .slice(0, 120)
    .replace(/[\s.]+$/, '')
  if (attachmentBaseName.length === 0) attachmentBaseName = 'attachment'
  if (papelizWindowsReservedDeviceStemPattern.test(attachmentBaseName)) {
    attachmentBaseName = `attachment-${attachmentBaseName}`.slice(0, 120).replace(/[\s.]+$/, '')
  }
  if (describeVaultEntryNameProblem(`${attachmentBaseName}${attachmentExtension}`) !== null) {
    attachmentBaseName = 'attachment'
  }
  return { attachmentBaseName, attachmentExtension }
}

function isVaultEntryPathInSavedChatSessionFolder(vaultEntryRelativePath: string): boolean {
  const firstPathSegment = splitVaultRelativePath(vaultEntryRelativePath)[0]?.toLowerCase() ?? ''
  return papelizAssistantLegacyChatSessionFolderNames.includes(firstPathSegment)
}

function runVaultOperationInOrder<VaultOperationResult>(
  vaultOperation: () => Promise<VaultOperationResult>,
  targetVaultAdapter?: PapelizVaultAdapter,
): Promise<VaultOperationResult> {
  const runVaultOperationExclusively = () => {
    const openVaultAdapter = usePapelizWorkspaceStore.getState().openVault?.papelizVaultAdapter
    const isTargetOpenVault = targetVaultAdapter === undefined || openVaultAdapter === targetVaultAdapter
    if (isOpenVaultHeldForEncryptionChange && isTargetOpenVault) return refuseVaultWriteWhileHeldForEncryptionChange()
    const exclusiveVaultAdapter = targetVaultAdapter ?? openVaultAdapter
    return exclusiveVaultAdapter?.runVaultChangeExclusively === undefined ? vaultOperation() : exclusiveVaultAdapter.runVaultChangeExclusively(vaultOperation)
  }
  const vaultOperationResult = vaultOperationQueueTail.then(runVaultOperationExclusively, runVaultOperationExclusively)
  vaultOperationQueueTail = vaultOperationResult.catch(() => undefined)
  return vaultOperationResult
}

function matchesMediaQuery(mediaQueryText: string): boolean {
  return typeof window !== 'undefined' && window.matchMedia(mediaQueryText).matches
}

// A new note made with the file list closed: the cursor goes into its text as soon as its editor shows,
// trying for up to a third of a second.
const papelizNewVaultNoteFocusFrameCount = 20
function focusNewVaultNoteText(focusFramesLeft = papelizNewVaultNoteFocusFrameCount): void {
  if (typeof document === 'undefined') return
  requestAnimationFrame(() => {
    const newVaultNoteTextElement = document.querySelector<HTMLElement>('.papeliz-note-editor .cm-content')
    if (newVaultNoteTextElement !== null) newVaultNoteTextElement.focus()
    else if (focusFramesLeft > 0) focusNewVaultNoteText(focusFramesLeft - 1)
  })
}

// Whether this device keeps the open vault's tabs and recovery copies of unsaved typing in its browser
// database (papeliz-remembered-note-tabs.ts, papeliz-note-recovery-drafts.ts). Both are note names and
// text in plain, so an End-to-end vault keeps neither there; the sample vault starts afresh anyway.
function isOpenVaultRememberedInBrowserDatabase(papelizOpenVault: PapelizOpenVault): boolean {
  return isPapelizVaultKeptBeyondThisTab(papelizOpenVault.papelizVaultAdapter.papelizVaultKind) && !isPapelizEndToEndVaultAdapter(papelizOpenVault.papelizVaultAdapter)
}

export function isWideScreenForPapelizWorkspace(): boolean {
  return matchesMediaQuery(papelizWideScreenMediaQuery)
}

// Whether the file list and the Assistant both fit docked beside the note in this window, at their
// widths (each capped as the workspace caps it). On a phone they are drawers, one at a time.
function doWorkspaceSidePanelsFitBesideNote(): boolean {
  if (typeof window === 'undefined') return true
  if (!isWideScreenForPapelizWorkspace()) return false
  const { explorerPanelWidth, assistantPanelWidth } = usePapelizWorkspacePanelWidthsStore.getState()
  const dockedExplorerPanelWidth = Math.min(explorerPanelWidth, window.innerWidth * 0.4)
  const dockedAssistantPanelWidth = Math.min(assistantPanelWidth, window.innerWidth * 0.45)
  return dockedExplorerPanelWidth + dockedAssistantPanelWidth + papelizNoteAreaMinimumWidth <= window.innerWidth
}

function cancelAutosaveTimer(loadedNoteSessionId: number): void {
  const autosaveTimer = autosaveTimersByLoadedNoteSessionId.get(loadedNoteSessionId)
  if (autosaveTimer !== undefined) clearTimeout(autosaveTimer)
  autosaveTimersByLoadedNoteSessionId.delete(loadedNoteSessionId)
}

function findVaultNoteRelativePathForSession(
  loadedVaultNotesByRelativePath: Record<string, PapelizLoadedVaultNote>,
  loadedNoteSessionId: number,
): string | null {
  for (const [vaultNoteRelativePath, loadedVaultNote] of Object.entries(loadedVaultNotesByRelativePath)) {
    if (loadedVaultNote.loadedNoteSessionId === loadedNoteSessionId) return vaultNoteRelativePath
  }
  return null
}

function sortVaultTreeEntries(vaultTreeEntries: PapelizVaultTreeEntry[]): PapelizVaultTreeEntry[] {
  return [...vaultTreeEntries].sort((firstEntry, secondEntry) =>
    firstEntry.vaultEntryRelativePath.localeCompare(secondEntry.vaultEntryRelativePath, undefined, { numeric: true, sensitivity: 'base' }),
  )
}

function isVaultEntryNameTakenInFolder(
  vaultTreeEntries: readonly PapelizVaultTreeEntry[],
  vaultFolderRelativePath: string,
  candidateVaultEntryName: string,
  ignoredVaultEntryRelativePath: string | null = null,
): boolean {
  const lowerCaseCandidatePath = joinVaultRelativePath(vaultFolderRelativePath, candidateVaultEntryName).toLowerCase()
  return vaultTreeEntries.some(
    (vaultTreeEntry) =>
      vaultTreeEntry.vaultEntryRelativePath.toLowerCase() === lowerCaseCandidatePath &&
      vaultTreeEntry.vaultEntryRelativePath !== ignoredVaultEntryRelativePath,
  )
}

function createInitialWorkspaceLayout() {
  return {
    isExplorerPanelOpen: matchesMediaQuery(papelizWideScreenMediaQuery),
    isAssistantPanelOpen: matchesMediaQuery(papelizAssistantOpenAtStartMediaQuery) && doWorkspaceSidePanelsFitBesideNote(),
    lastOpenedWorkspaceSidePanel: 'explorer' as PapelizWorkspaceSidePanel,
    isExplorerPanelClosedForAssistant: false,
    isFocusModeOn: false,
    isVaultCloseConfirmationShown: false,
    vaultEntryOrder: {},
  }
}

export const usePapelizWorkspaceStore = create<PapelizWorkspaceState>()((setWorkspaceState, getWorkspaceState) => {
  const updateLoadedVaultNoteForSession = (
    loadedNoteSessionId: number,
    updateLoadedVaultNote: (loadedVaultNote: PapelizLoadedVaultNote) => PapelizLoadedVaultNote,
  ) => {
    setWorkspaceState((workspaceState) => {
      const vaultNoteRelativePath = findVaultNoteRelativePathForSession(workspaceState.loadedVaultNotesByRelativePath, loadedNoteSessionId)
      if (vaultNoteRelativePath === null) return workspaceState
      const loadedVaultNote = workspaceState.loadedVaultNotesByRelativePath[vaultNoteRelativePath]
      if (loadedVaultNote === undefined) return workspaceState
      return {
        loadedVaultNotesByRelativePath: {
          ...workspaceState.loadedVaultNotesByRelativePath,
          [vaultNoteRelativePath]: updateLoadedVaultNote(loadedVaultNote),
        },
      }
    })
  }

  // Recovery copies of unsaved typing (papeliz-note-recovery-drafts.ts): 1 s after typing stops, at
  // least every 2 s while it goes on, at once when the tab is hidden; a folder's or a browser vault's
  // notes, not the sample's.
  const noteRecoveryDraftStorage = {
    listPapelizNoteRecoveryDraftsOfVault,
    writePapelizNoteRecoveryDraft,
    deletePapelizNoteRecoveryDraft,
  }
  const noteRecoveryDraftTimersByLoadedNoteSessionId = new Map<number, { recoveryDraftTimer: ReturnType<typeof setTimeout>; firstUnwrittenChangeAt: number }>()
  const cancelNoteRecoveryDraftTimer = (loadedNoteSessionId: number) => {
    const pendingRecoveryDraft = noteRecoveryDraftTimersByLoadedNoteSessionId.get(loadedNoteSessionId)
    if (pendingRecoveryDraft !== undefined) clearTimeout(pendingRecoveryDraft.recoveryDraftTimer)
    noteRecoveryDraftTimersByLoadedNoteSessionId.delete(loadedNoteSessionId)
  }
  // The copy is read from the note as it is at the call, so its write may finish after the note is gone; the promise
  // gives back when it has.
  const writeNoteRecoveryDraftNow = (loadedNoteSessionId: number): Promise<void> => {
    cancelNoteRecoveryDraftTimer(loadedNoteSessionId)
    const { openVault, loadedVaultNotesByRelativePath } = getWorkspaceState()
    if (openVault === null || !isOpenVaultRememberedInBrowserDatabase(openVault)) return Promise.resolve()
    const vaultNoteRelativePath = findVaultNoteRelativePathForSession(loadedVaultNotesByRelativePath, loadedNoteSessionId)
    const loadedVaultNote = vaultNoteRelativePath === null ? undefined : loadedVaultNotesByRelativePath[vaultNoteRelativePath]
    if (vaultNoteRelativePath === null || loadedVaultNote?.noteLoadState !== 'loaded') return Promise.resolve()
    if (loadedVaultNote.draftVaultNoteText === loadedVaultNote.savedVaultNoteText) return Promise.resolve()
    return writePapelizNoteRecoveryDraft(openVault.papelizVaultId, vaultNoteRelativePath, loadedVaultNote.draftVaultNoteText, loadedVaultNote.savedVaultNoteText).catch(
      () => undefined,
    )
  }
  const scheduleNoteRecoveryDraft = (loadedNoteSessionId: number) => {
    const typedAt = Date.now()
    const pendingRecoveryDraft = noteRecoveryDraftTimersByLoadedNoteSessionId.get(loadedNoteSessionId)
    const firstUnwrittenChangeAt = pendingRecoveryDraft?.firstUnwrittenChangeAt ?? typedAt
    if (pendingRecoveryDraft !== undefined) clearTimeout(pendingRecoveryDraft.recoveryDraftTimer)
    const waitedWhileTypingMilliseconds = typedAt - firstUnwrittenChangeAt
    if (waitedWhileTypingMilliseconds >= papelizNoteRecoveryDraftWhileTypingMilliseconds) {
      void writeNoteRecoveryDraftNow(loadedNoteSessionId)
      return
    }
    noteRecoveryDraftTimersByLoadedNoteSessionId.set(loadedNoteSessionId, {
      recoveryDraftTimer: setTimeout(
        () => void writeNoteRecoveryDraftNow(loadedNoteSessionId),
        Math.min(papelizNoteRecoveryDraftAfterTypingStopsMilliseconds, papelizNoteRecoveryDraftWhileTypingMilliseconds - waitedWhileTypingMilliseconds),
      ),
      firstUnwrittenChangeAt,
    })
  }
  const writeEveryNoteRecoveryDraftNow = async (): Promise<void> => {
    await Promise.all(Object.values(getWorkspaceState().loadedVaultNotesByRelativePath).map((loadedVaultNote) => writeNoteRecoveryDraftNow(loadedVaultNote.loadedNoteSessionId)))
  }

  // A note just opened that has a recovery copy different from what is on disk offers it back. The
  // copy goes in as unsaved changes made on its own base, so saving merges it with anything saved
  // since rather than writing over it.
  const offerNoteRecoveryDraft = async (openVault: PapelizOpenVault, vaultNoteRelativePath: string, loadedNoteSessionId: number, vaultNoteTextOnDisk: string) => {
    if (!isOpenVaultRememberedInBrowserDatabase(openVault) || vaultNoteRelativePathsTakingInRecoveryDraft.has(vaultNoteRelativePath)) return
    const noteRecoveryDraft = await readPapelizNoteRecoveryDraft(openVault.papelizVaultId, vaultNoteRelativePath)
    if (noteRecoveryDraft === null || getWorkspaceState().openVault !== openVault) return
    if (noteRecoveryDraft.recoveryDraftVaultNoteText === vaultNoteTextOnDisk) {
      void deletePapelizNoteRecoveryDraft(openVault.papelizVaultId, vaultNoteRelativePath).catch(() => undefined)
      return
    }
    const recoveryIssueLog = startPapelizWorkspaceIssueLog('notes')
    recoveryIssueLog.addIssueStep(`Opened “${getVaultNoteTitle(vaultNoteRelativePath)}”`)
    recoveryIssueLog.addIssueDetail(vaultNoteRelativePath, 'files')
    recoveryIssueLog.addIssueStep(`Found unsaved changes from ${describeIssueLogMoment(noteRecoveryDraft.recoveryDraftWrittenAt)}`, 'warn')
    showWorkspaceIssueNotice(describePapelizNoteRecoveryFoundNotice(getVaultEntryName(vaultNoteRelativePath)), recoveryIssueLog, {
      workspaceNoticeActionLabel: 'Restore',
      onWorkspaceNoticeAction: () => {
        updateLoadedVaultNoteForSession(loadedNoteSessionId, (note) => ({
          ...note,
          savedVaultNoteText: noteRecoveryDraft.recoveryDraftBaseVaultNoteText,
          draftVaultNoteText: noteRecoveryDraft.recoveryDraftVaultNoteText,
          noteSaveState: 'unsaved',
        }))
        scheduleAutosave(loadedNoteSessionId)
      },
    })
  }

  // Before a change to End-to-end: every recovery copy this device keeps for the vault is taken into its note. The vault
  // keeps none once it's End-to-end, so a copy left behind would stay in this browser in plain, never offered again.
  // - A copy its note already holds is dropped.
  // - Any other goes in as the note's unsaved typing, on the version it was typed on, as Restore does. The saves before
  //   the change then merge it with anything saved since, and a clash opens the question instead, keeping the copy.
  // - A copy whose note is gone makes the note again, so its typing isn't lost.
  // - A note open now with typing of its own keeps that typing: it's newer, its copy is that typing, and it's saved first.
  // - A copy that can't be taken in (its note can't be read, the copies can't be listed) stops the change, with its
  //   failure code: changing the vault with the copy left behind would leave it in plain, never offered again.
  const vaultNoteRelativePathsTakingInRecoveryDraft = new Set<string>()
  const takeInVaultNoteRecoveryDraftsBeforeEndToEnd = async (changedOpenVault: PapelizOpenVault): Promise<string | null> => {
    if (!isOpenVaultRememberedInBrowserDatabase(changedOpenVault)) return null
    let noteRecoveryDrafts: Awaited<ReturnType<typeof listPapelizNoteRecoveryDraftsOfVault>>
    try {
      noteRecoveryDrafts = await listPapelizNoteRecoveryDraftsOfVault(changedOpenVault.papelizVaultId)
    } catch (recoveryDraftsListError) {
      return describePapelizVaultError(recoveryDraftsListError)
    }
    for (const noteRecoveryDraft of noteRecoveryDrafts) {
      if (getWorkspaceState().openVault !== changedOpenVault) return null
      const { vaultNoteRelativePath } = noteRecoveryDraft
      const openVaultNote = getWorkspaceState().loadedVaultNotesByRelativePath[vaultNoteRelativePath]
      if (openVaultNote?.noteLoadState === 'loaded' && openVaultNote.draftVaultNoteText !== openVaultNote.savedVaultNoteText) continue
      vaultNoteRelativePathsTakingInRecoveryDraft.add(vaultNoteRelativePath)
      try {
        // Read first, so a note that's gone, or one that can't be read, is known before it's opened.
        const vaultNoteReadFailure = await changedOpenVault.papelizVaultAdapter.readVaultNoteText(vaultNoteRelativePath).then(
          () => null,
          (vaultNoteReadError: unknown) => (isPapelizVaultEntryMissingError(vaultNoteReadError) ? 'gone' : describePapelizVaultError(vaultNoteReadError)),
        )
        if (vaultNoteReadFailure === 'gone') {
          await createVaultNoteWithItsFolders(changedOpenVault, vaultNoteRelativePath, noteRecoveryDraft.recoveryDraftVaultNoteText)
          await deletePapelizNoteRecoveryDraft(changedOpenVault.papelizVaultId, vaultNoteRelativePath)
          continue
        }
        if (vaultNoteReadFailure !== null) return vaultNoteReadFailure
        await getWorkspaceState().openVaultNote(vaultNoteRelativePath)
        const takenInVaultNote = getWorkspaceState().loadedVaultNotesByRelativePath[vaultNoteRelativePath]
        if (takenInVaultNote?.noteLoadState !== 'loaded') {
          const noteLoadFailureDetail =
            takenInVaultNote?.noteLoadErrorMessage !== undefined && takenInVaultNote.noteLoadErrorMessage !== null && takenInVaultNote.noteLoadErrorMessage.length > 0
              ? takenInVaultNote.noteLoadErrorMessage
              : papelizUnknownFailureSentence
          return `“${getVaultNoteTitle(vaultNoteRelativePath)}” couldn’t be loaded to bring in its unsaved changes. ${noteLoadFailureDetail}`
        }
        if (takenInVaultNote.savedVaultNoteText === noteRecoveryDraft.recoveryDraftVaultNoteText) {
          await deletePapelizNoteRecoveryDraft(changedOpenVault.papelizVaultId, vaultNoteRelativePath)
          continue
        }
        updateLoadedVaultNoteForSession(takenInVaultNote.loadedNoteSessionId, (note) => ({
          ...note,
          savedVaultNoteText: noteRecoveryDraft.recoveryDraftBaseVaultNoteText,
          draftVaultNoteText: noteRecoveryDraft.recoveryDraftVaultNoteText,
          noteSaveState: 'unsaved',
        }))
        // Saved even if the change then stops before its own saves, as Restore's typing is.
        scheduleAutosave(takenInVaultNote.loadedNoteSessionId)
      } catch (recoveryDraftTakeInError) {
        return describePapelizVaultError(recoveryDraftTakeInError)
      } finally {
        vaultNoteRelativePathsTakingInRecoveryDraft.delete(vaultNoteRelativePath)
      }
    }
    return null
  }

  // The failure code of the clash a note's save waits on, by its kind, as the status bar names it; null with none.
  const readVaultNoteSaveConflictCode = (loadedNoteSessionId: number): 'Changed Elsewhere Too' | 'Moved Or Deleted Elsewhere' | null => {
    const vaultNoteSaveConflict = getWorkspaceState().vaultNoteSaveConflictsByLoadedNoteSessionId[loadedNoteSessionId]
    if (vaultNoteSaveConflict === undefined) return null
    return vaultNoteSaveConflict.vaultNoteSaveConflictKind === 'deleted-elsewhere' ? 'Moved Or Deleted Elsewhere' : 'Changed Elsewhere Too'
  }

  // A note's save state once its text changes: still in its clash while one stands, so Settle stays offered.
  const readNoteSaveStateAfterTyping = (loadedNoteSessionId: number, loadedVaultNote: PapelizLoadedVaultNote, typedVaultNoteText: string): PapelizNoteSaveState => {
    if (getWorkspaceState().vaultNoteSaveConflictsByLoadedNoteSessionId[loadedNoteSessionId] !== undefined) return 'save-conflict'
    if (loadedVaultNote.noteSaveState === 'saving') return 'saving'
    return typedVaultNoteText === loadedVaultNote.savedVaultNoteText ? 'saved' : 'unsaved'
  }

  const scheduleAutosave = (loadedNoteSessionId: number) => {
    cancelAutosaveTimer(loadedNoteSessionId)
    autosaveTimersByLoadedNoteSessionId.set(
      loadedNoteSessionId,
      setTimeout(() => {
        autosaveTimersByLoadedNoteSessionId.delete(loadedNoteSessionId)
        void saveLoadedVaultNote(loadedNoteSessionId)
      }, papelizAutosaveDelayMilliseconds),
    )
  }

  const isLoadedVaultNoteEditingProtected = (
    workspaceState: Pick<PapelizWorkspaceState, 'openVault' | 'isWholeVaultEditingLocked' | 'lockedVaultEntryRelativePaths'>,
    vaultNoteRelativePath: string,
  ): boolean => {
    const openVault = workspaceState.openVault
    if (openVault === null) return true
    const vaultNoteEditingLock = findVaultNoteEditingLock(
      workspaceState.isWholeVaultEditingLocked,
      workspaceState.lockedVaultEntryRelativePaths,
      vaultNoteRelativePath,
      openVault.papelizVaultAdapter.papelizVaultKind === 'single-file-read-only',
    )
    if (vaultNoteEditingLock !== null) return true
    return isPapelizNoteHeldAsZeroBytes(usePapelizNoteChecksStore.getState(), openVault.papelizVaultId, vaultNoteRelativePath)
  }

  const saveLoadedVaultNote = (
    loadedNoteSessionId: number,
    saveLoadedNoteOptions?: { bypassEditingLockForSavedChatSession?: boolean },
  ): Promise<void> => {
    cancelAutosaveTimer(loadedNoteSessionId)
    return runVaultOperationInOrder(async () => {
      const workspaceState = getWorkspaceState()
      const openVault = workspaceState.openVault
      const vaultNoteRelativePath = findVaultNoteRelativePathForSession(workspaceState.loadedVaultNotesByRelativePath, loadedNoteSessionId)
      if (openVault === null || vaultNoteRelativePath === null) return
      const loadedVaultNote = workspaceState.loadedVaultNotesByRelativePath[vaultNoteRelativePath]
      if (loadedVaultNote === undefined || loadedVaultNote.noteLoadState !== 'loaded') return
      if (!saveLoadedNoteOptions?.bypassEditingLockForSavedChatSession && isLoadedVaultNoteEditingProtected(workspaceState, vaultNoteRelativePath)) {
        return
      }
      // A clash stands until it's settled: nothing is written over the other version meanwhile, and the note stays in the
      // clash, with Settle in the status bar, however it's typed on. Its typing waits in the editor and its recovery copy.
      if (getWorkspaceState().vaultNoteSaveConflictsByLoadedNoteSessionId[loadedNoteSessionId] !== undefined) {
        if (loadedVaultNote.noteSaveState !== 'save-conflict') {
          updateLoadedVaultNoteForSession(loadedNoteSessionId, (note) => ({ ...note, noteSaveState: 'save-conflict', noteSaveErrorMessage: null }))
        }
        return
      }
      if (loadedVaultNote.draftVaultNoteText === loadedVaultNote.savedVaultNoteText) {
        if (loadedVaultNote.noteSaveState !== 'saved') {
          updateLoadedVaultNoteForSession(loadedNoteSessionId, (note) => ({ ...note, noteSaveState: 'saved', noteSaveErrorMessage: null }))
        }
        return
      }
      const draftVaultNoteTextAtSave = loadedVaultNote.draftVaultNoteText
      updateLoadedVaultNoteForSession(loadedNoteSessionId, (note) => ({ ...note, noteSaveState: 'saving' }))
      try {
        // Saved elsewhere (another tab, another app) since this tab read it: merge the two, so neither
        // side's changes are lost. A clash of the same lines waits for the user.
        let vaultNoteTextBeingSaved = draftVaultNoteTextAtSave
        const vaultNoteDiskRead = await openVault.papelizVaultAdapter.readVaultNoteText(vaultNoteRelativePath).then(
          (vaultNoteText) => ({ vaultNoteTextOnDisk: vaultNoteText, isVaultNoteGoneFromDisk: false }),
          (vaultNoteReadError: unknown) => ({ vaultNoteTextOnDisk: null, isVaultNoteGoneFromDisk: isPapelizVaultEntryMissingError(vaultNoteReadError) }),
        )
        // Moved or trashed elsewhere: writing it would bring it back unasked, so the user chooses.
        if (vaultNoteDiskRead.isVaultNoteGoneFromDisk && isPapelizVaultKeptBeyondThisTab(openVault.papelizVaultAdapter.papelizVaultKind)) {
          setWorkspaceState((workspaceState) => ({
            vaultNoteSaveConflictsByLoadedNoteSessionId: {
              ...workspaceState.vaultNoteSaveConflictsByLoadedNoteSessionId,
              [loadedNoteSessionId]: { vaultNoteSaveConflictKind: 'deleted-elsewhere', vaultNoteRelativePath },
            },
          }))
          updateLoadedVaultNoteForSession(loadedNoteSessionId, (note) => ({ ...note, noteSaveState: 'save-conflict', noteSaveErrorMessage: null }))
          return
        }
        const vaultNoteTextOnDisk = vaultNoteDiskRead.vaultNoteTextOnDisk
        if (vaultNoteTextOnDisk !== null && vaultNoteTextOnDisk !== loadedVaultNote.savedVaultNoteText && vaultNoteTextOnDisk !== draftVaultNoteTextAtSave) {
          const vaultNoteMergeResult = mergePapelizVaultNoteText(loadedVaultNote.savedVaultNoteText, vaultNoteTextOnDisk, draftVaultNoteTextAtSave)
          if (vaultNoteMergeResult.mergeOutcome === 'conflict') {
            setWorkspaceState((workspaceState) => ({
              vaultNoteSaveConflictsByLoadedNoteSessionId: {
                ...workspaceState.vaultNoteSaveConflictsByLoadedNoteSessionId,
                [loadedNoteSessionId]: {
                  vaultNoteSaveConflictKind: 'same-lines-changed',
                  vaultNoteRelativePath,
                  baseVaultNoteText: loadedVaultNote.savedVaultNoteText,
                  savedElsewhereVaultNoteText: vaultNoteTextOnDisk,
                  myVaultNoteText: draftVaultNoteTextAtSave,
                  vaultNoteMergeResult,
                },
              },
            }))
            updateLoadedVaultNoteForSession(loadedNoteSessionId, (note) => ({ ...note, noteSaveState: 'save-conflict', noteSaveErrorMessage: null }))
            return
          }
          vaultNoteTextBeingSaved = vaultNoteMergeResult.mergedVaultNoteText
        }
        if (!saveLoadedNoteOptions?.bypassEditingLockForSavedChatSession && isLoadedVaultNoteEditingProtected(getWorkspaceState(), vaultNoteRelativePath)) {
          return
        }
        await openVault.papelizVaultAdapter.writeVaultNoteText(vaultNoteRelativePath, vaultNoteTextBeingSaved)
        // A save that took in another app's change (merged above) is no save of Papeliz's own alone: a note asking
        // about newer typing a stop kept ends its question at its next judging (note-checks/).
        if (vaultNoteTextBeingSaved !== draftVaultNoteTextAtSave) notePapelizNoteCheckSaveTookInOutsideChange(openVault.papelizVaultId, vaultNoteRelativePath)
        // Kept as Papeliz's own save of the note, against this vault, whether or not Sync is loaded
        // (papeliz-own-note-saves.ts).
        notePapelizOwnNoteSave(openVault.papelizVaultId, vaultNoteRelativePath, vaultNoteTextBeingSaved)
        announceVaultChangeHere([vaultNoteRelativePath])
        let needsAnotherSave = false
        updateLoadedVaultNoteForSession(loadedNoteSessionId, (note) => {
          // Typed on while it saved: the newer typing is folded onto what was written.
          let nextDraftVaultNoteText = vaultNoteTextBeingSaved
          if (note.draftVaultNoteText !== draftVaultNoteTextAtSave) {
            const typedOnMergeResult = mergePapelizVaultNoteText(draftVaultNoteTextAtSave, vaultNoteTextBeingSaved, note.draftVaultNoteText)
            nextDraftVaultNoteText = typedOnMergeResult.mergeOutcome === 'clean' ? typedOnMergeResult.mergedVaultNoteText : note.draftVaultNoteText
          }
          needsAnotherSave = nextDraftVaultNoteText !== vaultNoteTextBeingSaved
          return {
            ...note,
            savedVaultNoteText: vaultNoteTextBeingSaved,
            draftVaultNoteText: nextDraftVaultNoteText,
            noteSaveState: needsAnotherSave ? 'unsaved' : 'saved',
            noteSaveErrorMessage: null,
          }
        })
        if (needsAnotherSave) scheduleAutosave(loadedNoteSessionId)
        // Saved as typed: its recovery copy is no longer needed.
        else {
          cancelNoteRecoveryDraftTimer(loadedNoteSessionId)
          if (isPapelizVaultKeptBeyondThisTab(openVault.papelizVaultAdapter.papelizVaultKind)) {
            await deletePapelizNoteRecoveryDraft(openVault.papelizVaultId, vaultNoteRelativePath).catch(() => undefined)
          }
        }
      } catch (vaultSaveError) {
        updateLoadedVaultNoteForSession(loadedNoteSessionId, (note) => ({
          ...note,
          noteSaveState: 'save-failed',
          noteSaveErrorMessage: describePapelizVaultError(vaultSaveError),
        }))
      }
    })
  }

  // Saves every changed note inside a folder (or the one note) before it is renamed or moved.
  const saveVaultNotesInside = async (vaultEntryRelativePath: string) => {
    const loadedVaultNotes = Object.entries(getWorkspaceState().loadedVaultNotesByRelativePath)
    await Promise.all(
      loadedVaultNotes
        .filter(([vaultNoteRelativePath]) => isVaultRelativePathInsideFolder(vaultNoteRelativePath, vaultEntryRelativePath))
        .map(([, loadedVaultNote]) => saveLoadedVaultNote(loadedVaultNote.loadedNoteSessionId)),
    )
  }

  // A moment a log line names ("Nov 21, 6:40 PM"), from a stored time.
  const describeIssueLogMoment = (storedMoment: string) =>
    new Date(storedMoment).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })

  // Where the issue ran, for the start of its full log: the vault open in this tab, if any.
  // For an End-to-end vault, the plaintext display name is omitted from log lines.
  const describeIssueLogVaultLines = (issueShownAt: number): PapelizWorkspaceIssueLogLine[] => {
    const openVault = getWorkspaceState().openVault
    if (openVault === null) return []
    const vaultKindWords =
      openVault.papelizVaultAdapter.papelizVaultKind === 'folder-on-disk'
        ? ', from a folder on this computer'
        : openVault.papelizVaultAdapter.papelizVaultKind === 'browser-vault-in-opfs'
          ? isPapelizMobileApp
            ? ', kept in App Storage'
            : ', kept in this browser'
          : openVault.papelizVaultAdapter.papelizVaultKind === 'single-file-read-only'
            ? ', a file opened on its own, read only'
            : ', the sample vault'
    const openVaultDescriptionWords = isPapelizEndToEndVaultAdapter(openVault.papelizVaultAdapter)
      ? `An End-to-end vault is open in this tab${vaultKindWords}`
      : `Vault “${openVault.papelizVaultDisplayName}” is open in this tab${vaultKindWords}`
    return [
      {
        issueLogLineAt: issueShownAt,
        issueLogLineLevel: 'info',
        issueLogLineSource: 'vaults',
        issueLogLineWords: openVaultDescriptionWords,
        issueLogLineKind: 'event',
        isIssueLogLineInShortLog: false,
      },
    ]
  }

  // Writes the issue to the log, with where it ran first and how it was offered last; gives back its id.
  const recordWorkspaceIssue = (
    workspaceNoticeContent: PapelizWorkspaceNoticeContent,
    issueLogRecorder: PapelizWorkspaceIssueLogRecorder,
    workspaceNoticeAction: PapelizWorkspaceNoticeAction | undefined,
    workspaceNoticeId: number,
  ): string => {
    const openVault = getWorkspaceState().openVault
    const isOpenVaultEndToEnd = openVault !== null && isPapelizEndToEndVaultAdapter(openVault.papelizVaultAdapter)
    const redactEndToEndIssueText = (issueText: string): string => {
      if (!isOpenVaultEndToEnd || openVault === null) return issueText
      if (openVault.papelizVaultDisplayName.length === 0) return issueText
      return issueText.split(openVault.papelizVaultDisplayName).join('End-to-end vault')
    }
    const issueShownAt = Date.now()
    const workspaceIssueLogEntryId = `${issueShownAt.toString(36)}-${workspaceNoticeId}`
    const recordedIssueLogLines = isOpenVaultEndToEnd
      ? issueLogRecorder.recordedIssueLogLines.map((issueLogLine) =>
          issueLogLine.issueLogLineKind === 'files'
            ? { ...issueLogLine, issueLogLineWords: '[End-to-end vault path omitted]' }
            : { ...issueLogLine, issueLogLineWords: redactEndToEndIssueText(issueLogLine.issueLogLineWords) },
        )
      : issueLogRecorder.recordedIssueLogLines
    const firstRecordedAt = recordedIssueLogLines[0]?.issueLogLineAt ?? issueShownAt
    const closingIssueLogLine = (issueLogLineWords: string): PapelizWorkspaceIssueLogLine => ({
      issueLogLineAt: issueShownAt,
      issueLogLineLevel: 'info',
      issueLogLineSource: 'notices',
      issueLogLineWords,
      issueLogLineKind: 'event',
      isIssueLogLineInShortLog: false,
    })
    const loggedWorkspaceNoticeWords = redactEndToEndIssueText(workspaceNoticeContent.workspaceNoticeWords)
    usePapelizWorkspaceIssueLogStore.getState().addWorkspaceIssueLogEntry(
      {
        workspaceIssueLogEntryId,
        workspaceNoticeTone: workspaceNoticeContent.workspaceNoticeTone,
        workspaceNoticeWords: loggedWorkspaceNoticeWords,
        issueWindowTitle: redactEndToEndIssueText(workspaceNoticeContent.issueWindowTitle),
        issueWindowLine: workspaceNoticeContent.issueWindowLine === null ? null : redactEndToEndIssueText(workspaceNoticeContent.issueWindowLine),
        issueFixSteps: workspaceNoticeContent.issueFixSteps.map(redactEndToEndIssueText),
        ...(workspaceNoticeContent.issueFixStepsHeading === undefined ? {} : { issueFixStepsHeading: workspaceNoticeContent.issueFixStepsHeading }),
        issueFailure: issueLogRecorder.recordedIssueFailure,
        issueActionLabel: workspaceNoticeAction?.workspaceNoticeActionLabel ?? null,
        issueLogLines: [
          ...describeIssueLogVaultLines(firstRecordedAt),
          ...recordedIssueLogLines,
          closingIssueLogLine(`Showed the notice: ${loggedWorkspaceNoticeWords}`),
          closingIssueLogLine(workspaceNoticeAction === undefined ? 'Nothing else is waiting on this issue' : `Offered ${workspaceNoticeAction.workspaceNoticeActionLabel} in the window`),
        ],
        issueShownAt,
        ...(isOpenVaultEndToEnd ? { isEndToEndVaultIssueLogEntry: true } : {}),
      },
      workspaceNoticeAction?.onWorkspaceNoticeAction ?? null,
    )
    return workspaceIssueLogEntryId
  }

  const showWorkspaceIssueNotice = (
    workspaceNoticeContent: PapelizWorkspaceNoticeContent,
    issueLogRecorder: PapelizWorkspaceIssueLogRecorder,
    workspaceNoticeAction?: PapelizWorkspaceNoticeAction,
  ) => {
    const workspaceNoticeId = nextWorkspaceNoticeId++
    const workspaceIssueLogEntryId = recordWorkspaceIssue(workspaceNoticeContent, issueLogRecorder, workspaceNoticeAction, workspaceNoticeId)
    const shownWorkspaceNotice: PapelizWorkspaceNotice = {
      workspaceNoticeId,
      workspaceNoticeKind: workspaceNoticeContent.workspaceNoticeTone,
      workspaceNoticeMessage: workspaceNoticeContent.workspaceNoticeWords,
      workspaceNoticeAction: workspaceNoticeAction ?? null,
      workspaceIssueLogEntryId,
    }
    setWorkspaceState((workspaceState) => ({ workspaceNotices: [...workspaceState.workspaceNotices, shownWorkspaceNotice].slice(-papelizWorkspaceShownNoticeLimit) }))
  }

  const recordWorkspaceWaitingIssue = (
    workspaceNoticeContent: PapelizWorkspaceNoticeContent,
    issueLogRecorder: PapelizWorkspaceIssueLogRecorder,
    workspaceNoticeAction?: PapelizWorkspaceNoticeAction,
  ) => recordWorkspaceIssue(workspaceNoticeContent, issueLogRecorder, workspaceNoticeAction, nextWorkspaceNoticeId++)

  // A notice from its words alone, for a place the catalogue doesn't word yet: its log is the notice's own line.
  const showWorkspaceNotice = (workspaceNoticeKind: PapelizWorkspaceNoticeKindAsked, workspaceNoticeMessage: string, workspaceNoticeAction?: PapelizWorkspaceNoticeAction) => {
    const workspaceNoticeTone: PapelizWorkspaceNoticeTone = workspaceNoticeKind === 'info' ? 'success' : workspaceNoticeKind
    const uncataloguedIssueLog = startPapelizWorkspaceIssueLog('notices')
    uncataloguedIssueLog.addIssueStep(workspaceNoticeMessage, workspaceNoticeTone === 'error' ? 'error' : workspaceNoticeTone === 'warning' ? 'warn' : 'info')
    showWorkspaceIssueNotice(describePapelizUncataloguedWorkspaceNotice(workspaceNoticeTone, workspaceNoticeMessage), uncataloguedIssueLog, workspaceNoticeAction)
  }

  // A lock keeps the Assistant's accepted changes out too, and nothing it writes goes into a hidden
  // folder other than `.csessions/`. Its own saved chats are kept up to date whatever is locked.
  const assertAssistantMayWriteVaultNote = (vaultNoteRelativePath: string, assistantVaultNoteWritePurpose: PapelizAssistantVaultNoteWritePurpose) => {
    const workspaceState = getWorkspaceState()
    const isOpenVaultSingleFileReadOnly = workspaceState.openVault?.papelizVaultAdapter.papelizVaultKind === 'single-file-read-only'
    const vaultNoteEditingLock = findVaultNoteEditingLock(
      workspaceState.isWholeVaultEditingLocked,
      workspaceState.lockedVaultEntryRelativePaths,
      vaultNoteRelativePath,
      isOpenVaultSingleFileReadOnly,
    )
    if (vaultNoteEditingLock?.vaultNoteEditingLockKind === 'single-file-read-only') {
      throw new PapelizVaultOperationError('Read Only File')
    }
    if (vaultNoteEditingLock?.vaultNoteEditingLockKind === 'hidden-folder') {
      throw new PapelizVaultOperationError('Hidden Folder')
    }
    if (assistantVaultNoteWritePurpose === 'saved-chat-session') return
    // A note Sync holds as zero bytes, not brought back yet, takes no change: its zero bytes would go up with it to
    // every device. The editor shows it read-only for the same reason (note-checks/).
    const openVaultOfNote = workspaceState.openVault
    if (openVaultOfNote !== null && isPapelizNoteHeldAsZeroBytes(usePapelizNoteChecksStore.getState(), openVaultOfNote.papelizVaultId, vaultNoteRelativePath)) {
      throw new PapelizVaultOperationError('Note Damaged')
    }
    if (vaultNoteEditingLock !== null) {
      throw new PapelizVaultOperationError(describePapelizVaultNoteEditingLockFailureCode(vaultNoteEditingLock, vaultNoteRelativePath))
    }
  }

  // Applies an accepted assistant write or computed edit to either an open tab or a closed note.
  // Closed notes execute read, edit, lock/tab re-checks, and write inside one exclusive vault turn;
  // open notes compute edits against the latest draft and roll back if the disk save fails or clashes.
  const applyVaultNoteWriteFromAssistant = async ({
    vaultNoteRelativePath,
    computeNextVaultNoteText,
    shouldReadCurrentDiskTextForClosedNote,
    assistantVaultNoteWritePurpose,
    expectedPapelizVaultId,
  }: {
    vaultNoteRelativePath: string
    computeNextVaultNoteText: (currentVaultNoteText: string) => string
    shouldReadCurrentDiskTextForClosedNote: boolean
    assistantVaultNoteWritePurpose: PapelizAssistantVaultNoteWritePurpose
    expectedPapelizVaultId?: string
  }): Promise<void> => {
    const openVault = getWorkspaceState().openVault
    if (openVault === null) throw new PapelizVaultOperationError('No Vault Open')
    if (expectedPapelizVaultId !== undefined && openVault.papelizVaultId !== expectedPapelizVaultId) {
      throw new PapelizVaultOperationError('This proposal belongs to another vault.')
    }
    if (isOpenVaultHeldForEncryptionChange) throw new PapelizVaultOperationError(papelizVaultHeldForEncryptionChangeFailureCode)
    assertAssistantMayWriteVaultNote(vaultNoteRelativePath, assistantVaultNoteWritePurpose)

    const applyToOpenLoadedNote = async (loadedVaultNoteAtStart: PapelizLoadedVaultNote): Promise<void> => {
      const loadedNoteSessionId = loadedVaultNoteAtStart.loadedNoteSessionId
      if (loadedVaultNoteAtStart.noteSaveState === 'saving') {
        await runVaultOperationInOrder(async () => undefined, openVault.papelizVaultAdapter)
      }
      const currentWorkspaceState = getWorkspaceState()
      if (currentWorkspaceState.openVault !== openVault) throw new PapelizVaultOperationError('No Vault Open')
      if (expectedPapelizVaultId !== undefined && currentWorkspaceState.openVault.papelizVaultId !== expectedPapelizVaultId) {
        throw new PapelizVaultOperationError('This proposal belongs to another vault.')
      }
      if (isOpenVaultHeldForEncryptionChange) throw new PapelizVaultOperationError(papelizVaultHeldForEncryptionChangeFailureCode)
      assertAssistantMayWriteVaultNote(vaultNoteRelativePath, assistantVaultNoteWritePurpose)
      const currentVaultNoteRelativePath = findVaultNoteRelativePathForSession(currentWorkspaceState.loadedVaultNotesByRelativePath, loadedNoteSessionId)
      const latestLoadedVaultNote =
        currentVaultNoteRelativePath === null ? undefined : currentWorkspaceState.loadedVaultNotesByRelativePath[currentVaultNoteRelativePath]
      if (latestLoadedVaultNote === undefined || latestLoadedVaultNote.noteLoadState !== 'loaded') {
        throw new PapelizVaultOperationError('Not In Vault')
      }
      // A note waiting on a clash or failed save is left untouched so unsaved user edits are never overwritten.
      const standingVaultNoteSaveConflictCode = readVaultNoteSaveConflictCode(loadedNoteSessionId)
      if (standingVaultNoteSaveConflictCode !== null) throw new PapelizVaultOperationError(standingVaultNoteSaveConflictCode)
      if (latestLoadedVaultNote.noteSaveState === 'save-failed') {
        throw new PapelizVaultOperationError(latestLoadedVaultNote.noteSaveErrorMessage ?? 'Not Saved')
      }

      const preApplyDraftVaultNoteText = latestLoadedVaultNote.draftVaultNoteText
      const preApplyNoteSaveErrorMessage = latestLoadedVaultNote.noteSaveErrorMessage
      const nextVaultNoteText = computeNextVaultNoteText(preApplyDraftVaultNoteText)

      const rollBackOpenNoteDraftBeforeDiskWrite = () => {
        setWorkspaceState((workspaceState) => {
          if (workspaceState.vaultNoteSaveConflictsByLoadedNoteSessionId[loadedNoteSessionId] === undefined) return workspaceState
          const nextSaveConflicts = { ...workspaceState.vaultNoteSaveConflictsByLoadedNoteSessionId }
          delete nextSaveConflicts[loadedNoteSessionId]
          return { vaultNoteSaveConflictsByLoadedNoteSessionId: nextSaveConflicts }
        })
        updateLoadedVaultNoteForSession(loadedNoteSessionId, (note) => {
          if (note.draftVaultNoteText !== nextVaultNoteText) return note
          return {
            ...note,
            draftVaultNoteText: preApplyDraftVaultNoteText,
            noteSaveState: preApplyDraftVaultNoteText === note.savedVaultNoteText ? 'saved' : 'unsaved',
            noteSaveErrorMessage: preApplyNoteSaveErrorMessage,
          }
        })
      }

      updateLoadedVaultNoteForSession(loadedNoteSessionId, (note) => ({
        ...note,
        draftVaultNoteText: nextVaultNoteText,
        noteSaveState: readNoteSaveStateAfterTyping(loadedNoteSessionId, note, nextVaultNoteText),
      }))

      try {
        await saveLoadedVaultNote(loadedNoteSessionId, {
          bypassEditingLockForSavedChatSession: assistantVaultNoteWritePurpose === 'saved-chat-session',
        })
      } catch (saveRejectedError) {
        rollBackOpenNoteDraftBeforeDiskWrite()
        throw saveRejectedError
      }

      const savedVaultNoteRelativePath = findVaultNoteRelativePathForSession(getWorkspaceState().loadedVaultNotesByRelativePath, loadedNoteSessionId)
      const savedLoadedVaultNote = savedVaultNoteRelativePath === null ? undefined : getWorkspaceState().loadedVaultNotesByRelativePath[savedVaultNoteRelativePath]
      if (savedLoadedVaultNote?.noteSaveState === 'save-failed') {
        const failedSaveErrorCode = savedLoadedVaultNote.noteSaveErrorMessage ?? 'Not Saved'
        rollBackOpenNoteDraftBeforeDiskWrite()
        throw new PapelizVaultOperationError(failedSaveErrorCode)
      }
      const vaultNoteSaveConflictCode = readVaultNoteSaveConflictCode(loadedNoteSessionId)
      if (vaultNoteSaveConflictCode !== null) {
        rollBackOpenNoteDraftBeforeDiskWrite()
        throw new PapelizVaultOperationError(vaultNoteSaveConflictCode)
      }
    }

    const loadedVaultNoteNow = getWorkspaceState().loadedVaultNotesByRelativePath[vaultNoteRelativePath]
    if (loadedVaultNoteNow?.noteLoadState === 'loaded') {
      await applyToOpenLoadedNote(loadedVaultNoteNow)
      return
    }
    if (loadedVaultNoteNow?.noteLoadState === 'loading') {
      throw new PapelizVaultOperationError('The note is still opening. Try again in a moment.')
    }

    let openedLoadedNoteDuringQueue: PapelizLoadedVaultNote | null = null
    let writtenClosedVaultNoteText: string | null = null
    await runVaultOperationInOrder(async () => {
      const stateAtTurnStart = getWorkspaceState()
      if (stateAtTurnStart.openVault !== openVault) throw new PapelizVaultOperationError('No Vault Open')
      if (expectedPapelizVaultId !== undefined && stateAtTurnStart.openVault.papelizVaultId !== expectedPapelizVaultId) {
        throw new PapelizVaultOperationError('This proposal belongs to another vault.')
      }
      assertAssistantMayWriteVaultNote(vaultNoteRelativePath, assistantVaultNoteWritePurpose)
      const loadedNoteAtTurnStart = stateAtTurnStart.loadedVaultNotesByRelativePath[vaultNoteRelativePath]
      if (loadedNoteAtTurnStart?.noteLoadState === 'loaded') {
        openedLoadedNoteDuringQueue = loadedNoteAtTurnStart
        return
      }
      if (loadedNoteAtTurnStart?.noteLoadState === 'loading') {
        throw new PapelizVaultOperationError('The note is still opening. Try again in a moment.')
      }
      const currentDiskVaultNoteText = shouldReadCurrentDiskTextForClosedNote
        ? await openVault.papelizVaultAdapter.readVaultNoteText(vaultNoteRelativePath)
        : ''
      const stateAfterDiskRead = getWorkspaceState()
      if (stateAfterDiskRead.openVault !== openVault) throw new PapelizVaultOperationError('No Vault Open')
      if (expectedPapelizVaultId !== undefined && stateAfterDiskRead.openVault.papelizVaultId !== expectedPapelizVaultId) {
        throw new PapelizVaultOperationError('This proposal belongs to another vault.')
      }
      assertAssistantMayWriteVaultNote(vaultNoteRelativePath, assistantVaultNoteWritePurpose)
      const loadedNoteAfterDiskRead = stateAfterDiskRead.loadedVaultNotesByRelativePath[vaultNoteRelativePath]
      if (loadedNoteAfterDiskRead?.noteLoadState === 'loaded') {
        openedLoadedNoteDuringQueue = loadedNoteAfterDiskRead
        return
      }
      if (loadedNoteAfterDiskRead?.noteLoadState === 'loading') {
        throw new PapelizVaultOperationError('The note is still opening. Try again in a moment.')
      }
      const nextVaultNoteText = computeNextVaultNoteText(currentDiskVaultNoteText)
      await openVault.papelizVaultAdapter.writeVaultNoteText(vaultNoteRelativePath, nextVaultNoteText)
      notePapelizOwnNoteSave(openVault.papelizVaultId, vaultNoteRelativePath, nextVaultNoteText)
      reportPapelizSyncVaultFileSaved(openVault.papelizVaultId, vaultNoteRelativePath)
      announceVaultChangeHere([vaultNoteRelativePath])
      writtenClosedVaultNoteText = nextVaultNoteText
    }, openVault.papelizVaultAdapter)

    if (openedLoadedNoteDuringQueue !== null) {
      await applyToOpenLoadedNote(openedLoadedNoteDuringQueue)
      return
    }
    if (
      writtenClosedVaultNoteText !== null &&
      assistantVaultNoteWritePurpose !== 'saved-chat-session' &&
      !isVaultRelativePathHidden(vaultNoteRelativePath) &&
      isVaultNoteFileName(getVaultEntryName(vaultNoteRelativePath)) &&
      getWorkspaceState().openVault === openVault
    ) {
      reindexPapelizVaultKnowledgeNotes(openVault, [{ vaultNoteRelativePath, vaultNoteText: writtenClosedVaultNoteText }])
    }
  }

  // Tells the vault's other tabs that this tab changed it: the notes saved, or null for the list of
  // notes and folders. A vault in memory (the sample) is this tab's alone.
  const announceVaultChangeHere = (changedVaultNoteRelativePaths: string[] | null) => {
    const openVault = getWorkspaceState().openVault
    if (openVault === null || !isPapelizVaultKeptBeyondThisTab(openVault.papelizVaultAdapter.papelizVaultKind)) return
    announcePapelizVaultChange(openVault.papelizVaultId, changedVaultNoteRelativePaths)
  }

  // After a change made here: the list is read again, and the vault's other tabs hear of it.
  const loadVaultTreeEntriesAfterChange = async () => {
    await loadVaultTreeEntries()
    announceVaultChangeHere(null)
  }

  // A note saved elsewhere: an open note with no changes of its own takes the new text; one with
  // changes keeps them, and its next save merges the two.
  // A note moved or trashed elsewhere closes here too when it has nothing unsaved; one with changes
  // stays open, and its next save asks what to do.
  const adoptVaultNoteSavedElsewhere = async (openVault: PapelizOpenVault, vaultNoteRelativePath: string) => {
    const { vaultNoteTextOnDisk, isVaultNoteGoneFromDisk } = await runVaultOperationInOrder(() =>
      openVault.papelizVaultAdapter.readVaultNoteText(vaultNoteRelativePath),
    ).then(
      (vaultNoteText) => ({ vaultNoteTextOnDisk: vaultNoteText, isVaultNoteGoneFromDisk: false }),
      (vaultNoteReadError: unknown) => ({ vaultNoteTextOnDisk: null, isVaultNoteGoneFromDisk: isPapelizVaultEntryMissingError(vaultNoteReadError) }),
    )
    if (getWorkspaceState().openVault !== openVault) return
    const loadedVaultNote = getWorkspaceState().loadedVaultNotesByRelativePath[vaultNoteRelativePath]
    if (loadedVaultNote?.noteLoadState !== 'loaded') return
    const hasNothingUnsaved = loadedVaultNote.noteSaveState === 'saved' && loadedVaultNote.draftVaultNoteText === loadedVaultNote.savedVaultNoteText
    if (vaultNoteTextOnDisk === null) {
      if (!isVaultNoteGoneFromDisk) return
      // Another app's change that no tab announced: the list stops showing the note too.
      if (getWorkspaceState().vaultTreeEntries.some((vaultTreeEntry) => vaultTreeEntry.vaultEntryRelativePath === vaultNoteRelativePath)) {
        void loadVaultTreeEntries()
      }
      if (hasNothingUnsaved) {
        const closedElsewhereIssueLog = startPapelizWorkspaceIssueLog('notes')
        closedElsewhereIssueLog.addIssueStep(`“${getVaultEntryName(vaultNoteRelativePath)}” changed outside this tab`)
        closedElsewhereIssueLog.addIssueDetail(vaultNoteRelativePath, 'files')
        closedElsewhereIssueLog.addIssueStep('The file is no longer there')
        closeTabsInside(vaultNoteRelativePath)
        closedElsewhereIssueLog.addIssueStep('Closed its tab', 'warn')
        showWorkspaceIssueNotice(
          describePapelizNoteTabClosedElsewhereNotice(getVaultEntryName(vaultNoteRelativePath), getVaultEntryName(vaultNoteRelativePath)),
          closedElsewhereIssueLog,
        )
      }
      return
    }
    if (vaultNoteTextOnDisk === loadedVaultNote.savedVaultNoteText || !hasNothingUnsaved) return
    updateLoadedVaultNoteForSession(loadedVaultNote.loadedNoteSessionId, (note) => ({
      ...note,
      savedVaultNoteText: vaultNoteTextOnDisk,
      draftVaultNoteText: vaultNoteTextOnDisk,
    }))
  }

  // Reads again what changed elsewhere: the notes named, or, for null, the list of notes and folders,
  // Papeliz's own files (order, locks, colors) and every open note.
  const reloadVaultChangedElsewhere = async (changedVaultNoteRelativePaths: string[] | null) => {
    const openVault = getWorkspaceState().openVault
    if (openVault === null) return
    if (changedVaultNoteRelativePaths === null) {
      await loadVaultTreeEntries()
      const [savedFileListOrderText, savedLockedEntriesText, savedFileListLooksText] = await Promise.all([
        openVault.papelizVaultAdapter.readPapelizVaultSettingsFile(papelizFileListOrderFileName).catch(() => null),
        openVault.papelizVaultAdapter.readPapelizVaultSettingsFile(papelizLockedEntriesFileName).catch(() => null),
        openVault.papelizVaultAdapter.readPapelizVaultSettingsFile(papelizFileListLooksFileName).catch(() => null),
      ])
      if (getWorkspaceState().openVault !== openVault) return
      setWorkspaceState({
        vaultEntryOrder: parsePapelizFileListOrderFile(savedFileListOrderText),
        lockedVaultEntryRelativePaths: parsePapelizLockedEntriesFile(savedLockedEntriesText),
        isWholeVaultEditingLocked: parsePapelizWholeVaultEditingLock(savedLockedEntriesText),
        vaultEntryLooks: parsePapelizFileListLooksFile(savedFileListLooksText),
      })
    }
    for (const vaultNoteRelativePath of Object.keys(getWorkspaceState().loadedVaultNotesByRelativePath)) {
      if (changedVaultNoteRelativePaths !== null && !changedVaultNoteRelativePaths.includes(vaultNoteRelativePath)) continue
      await adoptVaultNoteSavedElsewhere(openVault, vaultNoteRelativePath)
    }
  }

  // While a folder or browser vault is open: the other tabs' changes are heard and read again; another
  // browser's or app's are looked for when the tab comes back into view (everything) and, for a
  // folder, every few seconds while it is in view (the open notes). Only this browser's Papeliz tabs
  // change a browser vault, and they always announce it, so it needs no polling.
  let stopWatchingVaultChangesElsewhere: (() => void) | null = null
  const startWatchingVaultChangesElsewhere = (openVault: PapelizOpenVault) => {
    stopWatchingVaultChangesElsewhere?.()
    stopWatchingVaultChangesElsewhere = null
    // The eye previewer's made-up vault is held as it is: nothing on disk to look at, nothing to keep.
    if (!isPapelizVaultKeptBeyondThisTab(openVault.papelizVaultAdapter.papelizVaultKind) || isPapelizEyePreviewerVaultId(openVault.papelizVaultId)) return
    const vaultReloadScheduler = createPapelizVaultChangeReloadScheduler((changedVaultNoteRelativePaths) => void reloadVaultChangedElsewhere(changedVaultNoteRelativePaths))
    const stopListeningToVaultChanges = subscribeToPapelizVaultChanges((vaultChangeMessage) => {
      if (vaultChangeMessage.papelizVaultId === getWorkspaceState().openVault?.papelizVaultId) {
        vaultReloadScheduler.scheduleVaultReload(vaultChangeMessage.changedVaultNoteRelativePaths)
      }
    })
    const isPageInView = () => typeof document === 'undefined' || document.visibilityState === 'visible'
    // Coming back into view: look for changes made meanwhile. Going out of view, or the page being put
    // away: every unsaved note's recovery copy is written now.
    const lookAgainOnReturn = () => {
      if (isPageInView()) vaultReloadScheduler.scheduleVaultReload(null)
      else void writeEveryNoteRecoveryDraftNow()
    }
    const writeEveryNoteRecoveryDraftOnPageHide = () => void writeEveryNoteRecoveryDraftNow()
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', lookAgainOnReturn)
    if (typeof window !== 'undefined') window.addEventListener('pagehide', writeEveryNoteRecoveryDraftOnPageHide)
    const vaultChangePollTimer =
      openVault.papelizVaultAdapter.papelizVaultKind === 'folder-on-disk'
        ? setInterval(() => {
            const openVaultNoteRelativePaths = Object.keys(getWorkspaceState().loadedVaultNotesByRelativePath)
            if (isPageInView() && openVaultNoteRelativePaths.length > 0) vaultReloadScheduler.scheduleVaultReload(openVaultNoteRelativePaths)
          }, papelizVaultChangePollMilliseconds)
        : null
    stopWatchingVaultChangesElsewhere = () => {
      stopListeningToVaultChanges()
      vaultReloadScheduler.cancelVaultReload()
      if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', lookAgainOnReturn)
      if (typeof window !== 'undefined') window.removeEventListener('pagehide', writeEveryNoteRecoveryDraftOnPageHide)
      if (vaultChangePollTimer !== null) clearInterval(vaultChangePollTimer)
    }
  }

  const loadVaultTreeEntries = async () => {
    const openVault = getWorkspaceState().openVault
    if (openVault === null) return
    try {
      const vaultTreeEntries = await openVault.papelizVaultAdapter.listVaultTreeEntries({
        isEveryHiddenVaultEntryListed: getWorkspaceState().areHiddenVaultEntriesShown,
      })
      if (getWorkspaceState().openVault !== openVault) return
      setWorkspaceState({ vaultTreeEntries: sortVaultTreeEntries(vaultTreeEntries), vaultTreeLoadState: 'loaded' })
    } catch (vaultTreeError) {
      if (getWorkspaceState().openVault !== openVault) return
      setWorkspaceState({ vaultTreeLoadState: 'load-failed' })
      const notesLoadIssueLog = startPapelizWorkspaceIssueLog('notes')
      const notesLoadFailureReason = readPapelizWorkspaceNoticeFailureReason(vaultTreeError)
      notesLoadIssueLog.addIssueStep('Reading the vault’s folder')
      addPapelizWorkspaceNoticeFailureToIssueLog(notesLoadIssueLog, 'read', notesLoadFailureReason)
      showWorkspaceIssueNotice(describePapelizNotesLoadFailedNotice(notesLoadFailureReason), notesLoadIssueLog)
    }
  }

  const canRewriteWikilinksInVaultNote = (openVault: PapelizOpenVault, vaultNoteRelativePath: string): boolean => {
    if (isVaultRelativePathInTrash(vaultNoteRelativePath) || isVaultRelativePathHidden(vaultNoteRelativePath)) return false
    const workspaceState = getWorkspaceState()
    const isOpenVaultSingleFileReadOnly = openVault.papelizVaultAdapter.papelizVaultKind === 'single-file-read-only'
    if (
      findVaultNoteEditingLock(
        workspaceState.isWholeVaultEditingLocked,
        workspaceState.lockedVaultEntryRelativePaths,
        vaultNoteRelativePath,
        isOpenVaultSingleFileReadOnly,
      ) !== null
    ) {
      return false
    }
    if (isPapelizNoteHeldAsZeroBytes(usePapelizNoteChecksStore.getState(), openVault.papelizVaultId, vaultNoteRelativePath)) {
      return false
    }
    return true
  }

  // Updates wikilinks across the open vault after a note or folder rename or move. Clean open tabs
  // save immediately; dirty open tabs keep their unsaved edits for autosave; closed notes rewrite in
  // vault operation order and report to Sync, other tabs and the vault knowledge index.
  const rewriteVaultWikilinksAfterRename = async (
    openVault: PapelizOpenVault,
    vaultNoteRelativePathsBeforeRename: readonly string[],
    vaultNoteRelativePathsAfterRename: readonly string[],
    renamedVaultNotePaths: readonly PapelizVaultNotePathRename[],
  ): Promise<void> => {
    if (renamedVaultNotePaths.length === 0) return
    if (getWorkspaceState().openVault !== openVault || isOpenVaultHeldForEncryptionChange) return

    const resolveWikilinkTargetBeforeRename = createPapelizWikilinkTargetResolver(vaultNoteRelativePathsBeforeRename)
    const resolveWikilinkTargetAfterRename = createPapelizWikilinkTargetResolver(vaultNoteRelativePathsAfterRename)
    const beforePathByAfterPath = new Map<string, string>()
    for (const { fromVaultNoteRelativePath, toVaultNoteRelativePath } of renamedVaultNotePaths) {
      beforePathByAfterPath.set(toVaultNoteRelativePath, fromVaultNoteRelativePath)
    }

    const workspaceStateAtStart = getWorkspaceState()
    const knowledgeStateAtStart = usePapelizVaultKnowledgeStore.getState()
    const isVaultKnowledgeIndexReady =
      knowledgeStateAtStart.indexedOpenVault === openVault && knowledgeStateAtStart.vaultKnowledgeBuildState === 'ready'

    const candidateVaultNoteRelativePaths = vaultNoteRelativePathsAfterRename.filter((candidateVaultNoteRelativePath) => {
      if (!canRewriteWikilinksInVaultNote(openVault, candidateVaultNoteRelativePath)) return false
      if (!isVaultKnowledgeIndexReady) return true
      if (beforePathByAfterPath.has(candidateVaultNoteRelativePath)) return true
      if (workspaceStateAtStart.loadedVaultNotesByRelativePath[candidateVaultNoteRelativePath] !== undefined) return true
      const vaultNoteIndexEntry = knowledgeStateAtStart.vaultNoteIndexEntriesByRelativePath[candidateVaultNoteRelativePath]
      if (vaultNoteIndexEntry === undefined) return true
      return vaultNoteIndexEntry.outgoingWikilinkTargetNames.length > 0
    })

    const reindexedVaultNotes: PapelizReindexedVaultNote[] = []

    const rewriteLoadedVaultNoteTab = async (candidateVaultNoteRelativePath: string, sourceVaultNoteRelativePathBeforeRename: string): Promise<boolean> => {
      const workspaceState = getWorkspaceState()
      if (workspaceState.openVault !== openVault || isOpenVaultHeldForEncryptionChange) return true
      if (!canRewriteWikilinksInVaultNote(openVault, candidateVaultNoteRelativePath)) return true
      const loadedVaultNote = workspaceState.loadedVaultNotesByRelativePath[candidateVaultNoteRelativePath]
      if (loadedVaultNote === undefined) return false
      if (loadedVaultNote.noteLoadState !== 'loaded') return true
      if (
        loadedVaultNote.noteSaveState === 'save-conflict' ||
        loadedVaultNote.noteSaveState === 'save-failed' ||
        readVaultNoteSaveConflictCode(loadedVaultNote.loadedNoteSessionId) !== null
      ) {
        return true
      }

      const { rewrittenVaultNoteText, updatedWikilinkCount } = rewritePapelizVaultNoteWikilinksForRenames({
        vaultNoteText: loadedVaultNote.draftVaultNoteText,
        sourceVaultNoteRelativePathBeforeRename,
        sourceVaultNoteRelativePathAfterRename: candidateVaultNoteRelativePath,
        vaultNoteRelativePathsBeforeRename,
        vaultNoteRelativePathsAfterRename,
        renamedVaultNotePaths,
        resolveWikilinkTargetBeforeRename,
        resolveWikilinkTargetAfterRename,
      })
      if (updatedWikilinkCount === 0) return true

      const hadNoUnsavedUserEdits =
        loadedVaultNote.noteSaveState === 'saved' && loadedVaultNote.draftVaultNoteText === loadedVaultNote.savedVaultNoteText

      updateLoadedVaultNoteForSession(loadedVaultNote.loadedNoteSessionId, (note) => ({
        ...note,
        draftVaultNoteText: rewrittenVaultNoteText,
        noteSaveState: readNoteSaveStateAfterTyping(loadedVaultNote.loadedNoteSessionId, note, rewrittenVaultNoteText),
      }))
      reindexedVaultNotes.push({ vaultNoteRelativePath: candidateVaultNoteRelativePath, vaultNoteText: rewrittenVaultNoteText })

      if (hadNoUnsavedUserEdits) {
        await saveLoadedVaultNote(loadedVaultNote.loadedNoteSessionId)
      } else {
        scheduleAutosave(loadedVaultNote.loadedNoteSessionId)
        scheduleNoteRecoveryDraft(loadedVaultNote.loadedNoteSessionId)
      }
      return true
    }

    for (const candidateVaultNoteRelativePath of candidateVaultNoteRelativePaths) {
      if (getWorkspaceState().openVault !== openVault || isOpenVaultHeldForEncryptionChange) break
      if (!canRewriteWikilinksInVaultNote(openVault, candidateVaultNoteRelativePath)) continue
      const sourceVaultNoteRelativePathBeforeRename = beforePathByAfterPath.get(candidateVaultNoteRelativePath) ?? candidateVaultNoteRelativePath
      try {
        if (await rewriteLoadedVaultNoteTab(candidateVaultNoteRelativePath, sourceVaultNoteRelativePathBeforeRename)) continue

        let openedWhileWaitingForTurn = false
        await runVaultOperationInOrder(async () => {
          const currentWorkspaceState = getWorkspaceState()
          if (currentWorkspaceState.openVault !== openVault) return
          if (!canRewriteWikilinksInVaultNote(openVault, candidateVaultNoteRelativePath)) return
          if (currentWorkspaceState.loadedVaultNotesByRelativePath[candidateVaultNoteRelativePath] !== undefined) {
            openedWhileWaitingForTurn = true
            return
          }
          const diskVaultNoteText = await openVault.papelizVaultAdapter.readVaultNoteText(candidateVaultNoteRelativePath)
          if (getWorkspaceState().openVault !== openVault) return
          if (getWorkspaceState().loadedVaultNotesByRelativePath[candidateVaultNoteRelativePath] !== undefined) {
            openedWhileWaitingForTurn = true
            return
          }
          const { rewrittenVaultNoteText, updatedWikilinkCount } = rewritePapelizVaultNoteWikilinksForRenames({
            vaultNoteText: diskVaultNoteText,
            sourceVaultNoteRelativePathBeforeRename,
            sourceVaultNoteRelativePathAfterRename: candidateVaultNoteRelativePath,
            vaultNoteRelativePathsBeforeRename,
            vaultNoteRelativePathsAfterRename,
            renamedVaultNotePaths,
            resolveWikilinkTargetBeforeRename,
            resolveWikilinkTargetAfterRename,
          })
          if (updatedWikilinkCount === 0) return
          await openVault.papelizVaultAdapter.writeVaultNoteText(candidateVaultNoteRelativePath, rewrittenVaultNoteText)
          notePapelizOwnNoteSave(openVault.papelizVaultId, candidateVaultNoteRelativePath, rewrittenVaultNoteText)
          reportPapelizSyncVaultFileSaved(openVault.papelizVaultId, candidateVaultNoteRelativePath)
          announceVaultChangeHere([candidateVaultNoteRelativePath])
          reindexedVaultNotes.push({ vaultNoteRelativePath: candidateVaultNoteRelativePath, vaultNoteText: rewrittenVaultNoteText })
        })

        if (openedWhileWaitingForTurn) {
          await rewriteLoadedVaultNoteTab(candidateVaultNoteRelativePath, sourceVaultNoteRelativePathBeforeRename)
        }
      } catch {
        // One unreadable or unwritable note never fails an already-completed rename or stops the rest.
      }
    }

    if (reindexedVaultNotes.length > 0 && getWorkspaceState().openVault === openVault) {
      reindexPapelizVaultKnowledgeNotes(openVault, reindexedVaultNotes)
    }
  }

  // Moves or renames an entry in the vault and carries along every open tab, loaded note and
  // expanded folder inside it; changes waiting inside it are saved first. Gives back what went wrong,
  // or null.
  const moveVaultEntryWithItsNotes = async (
    openVault: PapelizOpenVault,
    fromVaultEntryRelativePath: string,
    toVaultEntryRelativePath: string,
  ): Promise<string | null> => {
    await saveVaultNotesInside(fromVaultEntryRelativePath)
    let vaultNoteRelativePathsBeforeRename: string[] = []
    let vaultNoteRelativePathsAfterRename: string[] = []
    let renamedVaultNotePaths: PapelizVaultNotePathRename[] = []
    try {
      await runVaultOperationInOrder(async () => {
        const workspaceStateBeforeRename = getWorkspaceState()
        vaultNoteRelativePathsBeforeRename = workspaceStateBeforeRename.vaultTreeEntries
          .filter(
            (vaultTreeEntry) =>
              vaultTreeEntry.vaultEntryKind === 'note' &&
              !isVaultRelativePathInTrash(vaultTreeEntry.vaultEntryRelativePath) &&
              !isVaultRelativePathHidden(vaultTreeEntry.vaultEntryRelativePath),
          )
          .map((vaultTreeEntry) => vaultTreeEntry.vaultEntryRelativePath)
        vaultNoteRelativePathsAfterRename = []
        renamedVaultNotePaths = []
        for (const vaultNoteRelativePath of vaultNoteRelativePathsBeforeRename) {
          const movedVaultNoteRelativePath = replaceVaultRelativePathPrefix(
            vaultNoteRelativePath,
            fromVaultEntryRelativePath,
            toVaultEntryRelativePath,
          )
          vaultNoteRelativePathsAfterRename.push(movedVaultNoteRelativePath)
          if (movedVaultNoteRelativePath !== vaultNoteRelativePath) {
            renamedVaultNotePaths.push({
              fromVaultNoteRelativePath: vaultNoteRelativePath,
              toVaultNoteRelativePath: movedVaultNoteRelativePath,
            })
          }
        }
        // Papeliz's own saves of the notes it carries, read before the vault renames and carried after it
        // (papeliz-own-note-saves.ts).
        const ownNoteSavesBeforeRename = await readPapelizOwnNoteSavesBeforeRename(openVault.papelizVaultId, openVault.papelizVaultAdapter, fromVaultEntryRelativePath)
        await openVault.papelizVaultAdapter.renameVaultEntry(fromVaultEntryRelativePath, toVaultEntryRelativePath)
        reportPapelizSyncVaultEntryRenamed(openVault.papelizVaultId, fromVaultEntryRelativePath, toVaultEntryRelativePath)
        await carryPapelizOwnNoteSavesAfterRename(ownNoteSavesBeforeRename, toVaultEntryRelativePath).catch(() => undefined)
        if (isOpenVaultRememberedInBrowserDatabase(openVault)) {
          await carryPapelizNoteRecoveryDraftsThroughMove(
            openVault.papelizVaultId,
            fromVaultEntryRelativePath,
            toVaultEntryRelativePath,
            noteRecoveryDraftStorage,
          ).catch(() => undefined)
        }
        // Every path inside the moved entry changes in the same step, before the next queued save
        // looks up its note's path.
        setWorkspaceState((workspaceState) => {
          const moveVaultPath = (vaultPath: string) => replaceVaultRelativePathPrefix(vaultPath, fromVaultEntryRelativePath, toVaultEntryRelativePath)
          return {
            vaultTreeEntries: sortVaultTreeEntries(
              workspaceState.vaultTreeEntries.map((vaultTreeEntry) => ({
                ...vaultTreeEntry,
                vaultEntryRelativePath: moveVaultPath(vaultTreeEntry.vaultEntryRelativePath),
              })),
            ),
            openNoteTabRelativePaths: workspaceState.openNoteTabRelativePaths.map(moveVaultPath),
            activeVaultNoteRelativePath: workspaceState.activeVaultNoteRelativePath === null ? null : moveVaultPath(workspaceState.activeVaultNoteRelativePath),
            loadedVaultNotesByRelativePath: Object.fromEntries(
              Object.entries(workspaceState.loadedVaultNotesByRelativePath).map(([vaultNoteRelativePath, loadedVaultNote]) => [
                moveVaultPath(vaultNoteRelativePath),
                loadedVaultNote,
              ]),
            ),
            expandedVaultFolderRelativePaths: Object.fromEntries(
              Object.keys(workspaceState.expandedVaultFolderRelativePaths).map((vaultFolderRelativePath) => [moveVaultPath(vaultFolderRelativePath), true as const]),
            ),
            vaultEntryOrder: carryVaultEntryOrderThroughMove(workspaceState.vaultEntryOrder, fromVaultEntryRelativePath, toVaultEntryRelativePath),
            copiedVaultEntry:
              workspaceState.copiedVaultEntry === null
                ? null
                : { ...workspaceState.copiedVaultEntry, vaultEntryRelativePath: moveVaultPath(workspaceState.copiedVaultEntry.vaultEntryRelativePath) },
            lockedVaultEntryRelativePaths: carryVaultEntryLocksThroughMove(
              workspaceState.lockedVaultEntryRelativePaths,
              fromVaultEntryRelativePath,
              toVaultEntryRelativePath,
            ),
            vaultEntryLooks: carryVaultEntryLooksThroughMove(workspaceState.vaultEntryLooks, fromVaultEntryRelativePath, toVaultEntryRelativePath),
          }
        })
      })
      saveVaultEntryOrder()
      if (getWorkspaceState().lockedVaultEntryRelativePaths.length > 0) saveLockedVaultEntries()
      if (Object.keys(getWorkspaceState().vaultEntryLooks).length > 0) saveVaultEntryLooks()
    } catch (vaultMoveError) {
      await loadVaultTreeEntriesAfterChange()
      return describePapelizErrorSentence(vaultMoveError)
    }
    if (renamedVaultNotePaths.length > 0) {
      await rewriteVaultWikilinksAfterRename(
        openVault,
        vaultNoteRelativePathsBeforeRename,
        vaultNoteRelativePathsAfterRename,
        renamedVaultNotePaths,
      )
    }
    await loadVaultTreeEntriesAfterChange()
    return null
  }

  // Writes one of Papeliz's files to the vault's `.papeliz/` folder through the vault's exclusive
  // operation queue, so workspace settings writes stay serialized with note saves and Sync writes.
  let papelizVaultSettingsFileWrites: Promise<void> = Promise.resolve()
  const writePapelizVaultSettingsFileInOrder = (papelizVaultSettingsFileName: string, papelizVaultSettingsFileText: string, savedThingDescription: string) => {
    const openVault = getWorkspaceState().openVault
    if (openVault === null) return
    const vaultSettingsWrite = runVaultOperationInOrder(async () => {
      await openVault.papelizVaultAdapter.writePapelizVaultSettingsFile(papelizVaultSettingsFileName, papelizVaultSettingsFileText)
      reportPapelizSyncVaultFileSaved(openVault.papelizVaultId, `${papelizVaultSettingsFolderName}/${papelizVaultSettingsFileName}`)
      announceVaultChangeHere(null)
    }, openVault.papelizVaultAdapter).catch((vaultSettingsWriteError: unknown) => {
      if (getWorkspaceState().openVault === openVault) {
        const vaultSettingsIssueLog = startPapelizWorkspaceIssueLog('vaults')
        const vaultSettingsFailureReason = readPapelizWorkspaceNoticeFailureReason(vaultSettingsWriteError)
        vaultSettingsIssueLog.addIssueStep(`Saving ${savedThingDescription}`)
        vaultSettingsIssueLog.addIssueDetail(`${papelizVaultSettingsFolderName}/${papelizVaultSettingsFileName}`, 'files')
        addPapelizWorkspaceNoticeFailureToIssueLog(vaultSettingsIssueLog, 'write', vaultSettingsFailureReason)
        showWorkspaceIssueNotice(describePapelizVaultSettingsSaveFailedNotice(savedThingDescription, vaultSettingsFailureReason), vaultSettingsIssueLog)
      }
    })
    papelizVaultSettingsFileWrites = papelizVaultSettingsFileWrites.then(() => vaultSettingsWrite)
  }

  // The open vault when `papelizVaultAdapter` is its adapter, or null for a vault closed since.
  const findOpenVaultWithAdapter = (papelizVaultAdapter: PapelizVaultAdapter): PapelizOpenVault | null => {
    const openVault = getWorkspaceState().openVault
    return openVault?.papelizVaultAdapter === papelizVaultAdapter ? openVault : null
  }

  const saveVaultEntryOrder = () =>
    writePapelizVaultSettingsFileInOrder(papelizFileListOrderFileName, formatPapelizFileListOrderFile(getWorkspaceState().vaultEntryOrder), 'the file order')

  const saveVaultEntryLooks = () =>
    writePapelizVaultSettingsFileInOrder(papelizFileListLooksFileName, formatPapelizFileListLooksFile(getWorkspaceState().vaultEntryLooks), 'the colors and icons')

  const saveLockedVaultEntries = () =>
    writePapelizVaultSettingsFileInOrder(
      papelizLockedEntriesFileName,
      formatPapelizLockedEntriesFile(getWorkspaceState().lockedVaultEntryRelativePaths, getWorkspaceState().isWholeVaultEditingLocked),
      'the locks',
    )

  const setVaultFolderEntryOrder = (vaultFolderRelativePath: string, orderedVaultEntryNames: readonly string[]) => {
    setWorkspaceState((workspaceState) => ({ vaultEntryOrder: { ...workspaceState.vaultEntryOrder, [vaultFolderRelativePath]: orderedVaultEntryNames } }))
    saveVaultEntryOrder()
  }

  // A note or file is named with its extension in a notice (“Welcome.md”), a folder by its name.
  const describeVaultEntryForNotice = (vaultEntryRelativePath: string) => getVaultEntryName(vaultEntryRelativePath)

  // What a failure calls the entry: a note, a text file or a folder.
  const describeVaultEntryKindForFailure = (vaultEntryRelativePath: string): 'note' | 'file' | 'folder' => {
    const listedVaultEntryKind = getWorkspaceState().vaultTreeEntries.find((vaultTreeEntry) => vaultTreeEntry.vaultEntryRelativePath === vaultEntryRelativePath)?.vaultEntryKind
    if (listedVaultEntryKind === 'text-file') return 'file'
    if (listedVaultEntryKind !== undefined) return listedVaultEntryKind
    return isVaultNoteFileName(getVaultEntryName(vaultEntryRelativePath)) ? 'note' : 'folder'
  }

  // Copies a note or folder into a folder under a free name: "Plan copy.md" for a duplicate, or its
  // own name when free for a paste. The copy comes right after the original when both share a folder
  // with a chosen order, and its folder opens so it can be seen.
  const copyVaultEntryIntoFolder = async (
    sourceVaultEntry: PapelizVaultTreeEntry,
    targetVaultFolderRelativePath: string,
    copyNaming: 'always-add-copy' | 'add-copy-when-taken',
  ) => {
    const openVault = getWorkspaceState().openVault
    if (openVault === null) return
    const sourceVaultEntryRelativePath = sourceVaultEntry.vaultEntryRelativePath
    const copyIssueLog = startPapelizWorkspaceIssueLog('notes')
    const copyNoticeEntryKind = describeVaultEntryKindForFailure(sourceVaultEntryRelativePath)
    const targetFolderNameForNotice = targetVaultFolderRelativePath === papelizVaultRootFolderRelativePath ? null : getVaultEntryName(targetVaultFolderRelativePath)
    copyIssueLog.addIssueStep(
      copyNaming === 'always-add-copy'
        ? `Asked to duplicate “${describeVaultEntryForNotice(sourceVaultEntryRelativePath)}”`
        : `Asked to paste “${describeVaultEntryForNotice(sourceVaultEntryRelativePath)}” into ${targetFolderNameForNotice === null ? 'the top of the vault' : `“${targetFolderNameForNotice}”`}`,
    )
    if (sourceVaultEntry.vaultEntryKind === 'folder' && isVaultRelativePathInsideFolder(targetVaultFolderRelativePath, sourceVaultEntryRelativePath)) {
      const intoItselfFailureReason = readPapelizWorkspaceNoticeFailureReason('Into Itself')
      addPapelizWorkspaceNoticeFailureToIssueLog(copyIssueLog, 'paste', intoItselfFailureReason)
      showWorkspaceIssueNotice(describePapelizNotePasteFailedNotice(getVaultEntryName(sourceVaultEntryRelativePath), intoItselfFailureReason, copyNoticeEntryKind), copyIssueLog)
      return
    }
    const sourceVaultEntryName = getVaultEntryName(sourceVaultEntryRelativePath)
    const isSourceFile = sourceVaultEntry.vaultEntryKind !== 'folder'
    const { vaultFileBaseName: sourceBaseName, vaultFileExtension: sourceExtension } = isSourceFile
      ? splitVaultFileNameAtExtension(sourceVaultEntryName)
      : { vaultFileBaseName: sourceVaultEntryName, vaultFileExtension: '' }
    const isNameTaken = (candidateVaultEntryName: string) =>
      isVaultEntryNameTakenInFolder(getWorkspaceState().vaultTreeEntries, targetVaultFolderRelativePath, candidateVaultEntryName, '')
    const copyVaultEntryName =
      copyNaming === 'add-copy-when-taken' && !isNameTaken(sourceVaultEntryName)
        ? sourceVaultEntryName
        : pickFreeVaultEntryName(`${sourceBaseName} copy`, sourceExtension, isNameTaken)
    const copyVaultEntryRelativePath = joinVaultRelativePath(targetVaultFolderRelativePath, copyVaultEntryName)
    copyIssueLog.addIssueDetail(`${sourceVaultEntryRelativePath} → ${copyVaultEntryRelativePath}`, 'files')
    await saveVaultNotesInside(sourceVaultEntryRelativePath)
    try {
      await runVaultOperationInOrder(() => openVault.papelizVaultAdapter.copyVaultEntry(sourceVaultEntryRelativePath, copyVaultEntryRelativePath))
      if (isSourceFile) reportPapelizSyncVaultFileSaved(openVault.papelizVaultId, copyVaultEntryRelativePath)
      else reportPapelizSyncVaultFolderCopied(openVault.papelizVaultId, openVault.papelizVaultAdapter, copyVaultEntryRelativePath)
    } catch (vaultCopyError) {
      const copyFailureReason = readPapelizWorkspaceNoticeFailureReason(vaultCopyError)
      addPapelizWorkspaceNoticeFailureToIssueLog(copyIssueLog, 'copy', copyFailureReason)
      showWorkspaceIssueNotice(
        copyNaming === 'always-add-copy'
          ? describePapelizNoteCopyFailedNotice(describeVaultEntryForNotice(sourceVaultEntryRelativePath), copyFailureReason, copyNoticeEntryKind)
          : describePapelizNotePasteFailedNotice(describeVaultEntryForNotice(sourceVaultEntryRelativePath), copyFailureReason, copyNoticeEntryKind),
        copyIssueLog,
      )
      await loadVaultTreeEntriesAfterChange()
      return
    }
    copyIssueLog.addIssueStep(`Created “${copyVaultEntryRelativePath}”`)
    await loadVaultTreeEntriesAfterChange()
    expandParentFoldersOf(copyVaultEntryRelativePath)
    const { vaultTreeEntries, vaultEntryOrder } = getWorkspaceState()
    if (vaultEntryOrder[targetVaultFolderRelativePath] !== undefined) {
      const isBesideSource = getVaultEntryParentFolderRelativePath(sourceVaultEntryRelativePath) === targetVaultFolderRelativePath
      setVaultFolderEntryOrder(
        targetVaultFolderRelativePath,
        placeVaultEntryName(
          listVaultFolderEntryNamesInOrder(vaultTreeEntries, targetVaultFolderRelativePath, vaultEntryOrder),
          copyVaultEntryName,
          isBesideSource ? { vaultEntryPlacementKind: 'after', anchorVaultEntryName: sourceVaultEntryName } : { vaultEntryPlacementKind: 'last' },
        ),
      )
    }
    showWorkspaceIssueNotice(
      copyNaming === 'always-add-copy'
        ? describePapelizNoteDuplicatedNotice(describeVaultEntryForNotice(sourceVaultEntryRelativePath), describeVaultEntryForNotice(copyVaultEntryRelativePath), copyNoticeEntryKind)
        : describePapelizNotePastedNotice(describeVaultEntryForNotice(copyVaultEntryRelativePath), copyVaultEntryName, targetFolderNameForNotice, copyNoticeEntryKind),
      copyIssueLog,
    )
  }

  const expandParentFoldersOf = (vaultEntryRelativePath: string) => {
    const vaultPathSegments = splitVaultRelativePath(getVaultEntryParentFolderRelativePath(vaultEntryRelativePath))
    if (vaultPathSegments.length === 0) return
    setWorkspaceState((workspaceState) => {
      const expandedVaultFolderRelativePaths = { ...workspaceState.expandedVaultFolderRelativePaths }
      vaultPathSegments.forEach((_vaultPathSegment, segmentIndex) => {
        expandedVaultFolderRelativePaths[vaultPathSegments.slice(0, segmentIndex + 1).join('/')] = true
      })
      return { expandedVaultFolderRelativePaths }
    })
  }

  // The trash's record of where each entry came from and the locks and looks it had
  // (papeliz-vault-trash-origins.ts), read and changed one update after another so two quick
  // changes never drop each other's entries.
  let vaultTrashRecordUpdates: Promise<unknown> = Promise.resolve()
  const updateVaultTrashRecord = (
    openVault: PapelizOpenVault,
    changeVaultTrashRecord: (vaultTrashRecord: PapelizVaultTrashRecord) => PapelizVaultTrashRecord,
  ): Promise<PapelizVaultTrashRecord> => {
    const vaultTrashRecordUpdate = vaultTrashRecordUpdates.then(async () => {
      const savedTrashRecord = parsePapelizTrashOriginsFile(
        await openVault.papelizVaultAdapter.readPapelizVaultSettingsFile(papelizTrashOriginsFileName).catch(() => null),
      )
      const changedTrashRecord = changeVaultTrashRecord(savedTrashRecord)
      if (changedTrashRecord !== savedTrashRecord) {
        writePapelizVaultSettingsFileInOrder(papelizTrashOriginsFileName, formatPapelizTrashOriginsFile(changedTrashRecord), 'where the trash’s notes came from')
        await papelizVaultSettingsFileWrites
      }
      return savedTrashRecord
    })
    vaultTrashRecordUpdates = vaultTrashRecordUpdate.catch(() => undefined)
    return vaultTrashRecordUpdate
  }

  // Why an open note at a path, or inside a folder there, can't be closed yet: its save waits on a clash, or failed. Null
  // when every one is saved or on its way.
  const readUnsavedVaultNoteCodeInside = (vaultEntryRelativePath: string): string | null => {
    for (const [loadedVaultNoteRelativePath, loadedVaultNote] of Object.entries(getWorkspaceState().loadedVaultNotesByRelativePath)) {
      if (!isVaultRelativePathInsideFolder(loadedVaultNoteRelativePath, vaultEntryRelativePath)) continue
      const vaultNoteSaveConflictCode = readVaultNoteSaveConflictCode(loadedVaultNote.loadedNoteSessionId)
      if (vaultNoteSaveConflictCode !== null) return vaultNoteSaveConflictCode
      if (loadedVaultNote.noteSaveState === 'save-failed') return 'Not Saved'
    }
    return null
  }

  // A note with typing its saves haven't caught up with yet.
  const isVaultNoteTypingWaiting = (loadedVaultNote: PapelizLoadedVaultNote) => loadedVaultNote.noteSaveState === 'unsaved' || loadedVaultNote.noteSaveState === 'saving'

  // Saves every note, and again while typing done during those saves still waits, so a close that follows has nothing
  // left to save that could meet a clash or fail unasked. A few rounds at most: a note still being typed in after the
  // last is listed as not saved, and the question opens instead of the close.
  const saveVaultNotesUntilNoTypingWaits = async () => {
    for (let saveRound = 0; saveRound < 4; saveRound += 1) {
      await getWorkspaceState().saveAllVaultNotesNow()
      if (!Object.values(getWorkspaceState().loadedVaultNotesByRelativePath).some(isVaultNoteTypingWaiting)) return
    }
  }

  // The open question's way to let go of what its close held ready; null when there's nothing, or no question.
  let vaultCloseQuestionLeftCallback: (() => void) | null = null
  const leaveVaultCloseQuestion = () => {
    const leftCallback = vaultCloseQuestionLeftCallback
    vaultCloseQuestionLeftCallback = null
    if (getWorkspaceState().vaultCloseQuestion !== null) setWorkspaceState({ vaultCloseQuestion: null })
    leftCallback?.()
  }

  // Close Anyway on Papeliz for Windows' window: its own close request is let through while that close runs.
  let isDesktopWindowClosingAnyway = false

  // Every open note the vault can't close over: a clash first, as it needs a choice, then a failed save or typing the saves
  // before the close didn't catch up with, each in the tab row's order, so Go to Note goes to the first one along that
  // needs a choice.
  const listUnsavedVaultNotesBeforeClose = (): PapelizUnsavedVaultNoteBeforeClose[] => {
    const { openNoteTabRelativePaths, loadedVaultNotesByRelativePath } = getWorkspaceState()
    const orderedVaultNoteRelativePaths = [
      ...openNoteTabRelativePaths.filter((openNoteTabRelativePath) => loadedVaultNotesByRelativePath[openNoteTabRelativePath] !== undefined),
      ...Object.keys(loadedVaultNotesByRelativePath).filter((loadedVaultNoteRelativePath) => !openNoteTabRelativePaths.includes(loadedVaultNoteRelativePath)),
    ]
    const clashedVaultNotes: PapelizUnsavedVaultNoteBeforeClose[] = []
    const failedVaultNotes: PapelizUnsavedVaultNoteBeforeClose[] = []
    for (const vaultNoteRelativePath of orderedVaultNoteRelativePaths) {
      const loadedVaultNote = loadedVaultNotesByRelativePath[vaultNoteRelativePath]!
      const vaultNoteSaveConflictCode = readVaultNoteSaveConflictCode(loadedVaultNote.loadedNoteSessionId)
      if (vaultNoteSaveConflictCode !== null) {
        clashedVaultNotes.push({
          loadedNoteSessionId: loadedVaultNote.loadedNoteSessionId,
          vaultNoteRelativePath,
          unsavedVaultNoteReason: vaultNoteSaveConflictCode === 'Changed Elsewhere Too' ? 'changed-elsewhere' : 'moved-or-deleted-elsewhere',
          noteSaveErrorCode: null,
        })
      } else if (loadedVaultNote.noteSaveState === 'save-failed') {
        failedVaultNotes.push({
          loadedNoteSessionId: loadedVaultNote.loadedNoteSessionId,
          vaultNoteRelativePath,
          unsavedVaultNoteReason: 'save-failed',
          noteSaveErrorCode: loadedVaultNote.noteSaveErrorMessage,
        })
      } else if (isVaultNoteTypingWaiting(loadedVaultNote)) {
        failedVaultNotes.push({ loadedNoteSessionId: loadedVaultNote.loadedNoteSessionId, vaultNoteRelativePath, unsavedVaultNoteReason: 'still-saving', noteSaveErrorCode: null })
      }
    }
    return [...clashedVaultNotes, ...failedVaultNotes]
  }

  // Moves a note or folder into `.trash` after saving what is open inside it, and tidies up after it:
  // its tabs close, a copy waiting to be pasted is forgotten, and its locks and looks go. The trash
  // notes down where it was and those locks and looks, for Restore. Gives back where it went; throws
  // on failure.
  const trashVaultEntryAndTidyUp = async (openVault: PapelizOpenVault, vaultEntryRelativePath: string): Promise<string> => {
    await saveVaultNotesInside(vaultEntryRelativePath)
    // A note there whose save failed or waits on a clash keeps its tab and its changes: the trash would close it with
    // them unsaved, and take the version on the disk instead.
    const unsavedVaultNoteCode = readUnsavedVaultNoteCodeInside(vaultEntryRelativePath)
    if (unsavedVaultNoteCode !== null) throw new PapelizVaultOperationError(unsavedVaultNoteCode)
    return runVaultOperationInOrder(async () => {
      // Again in its own turn: a save queued during the trash's own saves (typing's autosave) runs first, and may meet a
      // clash or fail there.
      const unsavedVaultNoteCodeInTurn = readUnsavedVaultNoteCodeInside(vaultEntryRelativePath)
      if (unsavedVaultNoteCodeInTurn !== null) throw new PapelizVaultOperationError(unsavedVaultNoteCodeInTurn)
      const vaultTrashRelativePath = await openVault.papelizVaultAdapter.moveVaultEntryToTrash(vaultEntryRelativePath)
      reportPapelizSyncVaultEntryMovedToTrash(openVault.papelizVaultId, vaultEntryRelativePath, vaultTrashRelativePath)
      const { lockedVaultEntryRelativePaths: lockedPathsWhenTrashed, vaultEntryLooks: looksWhenTrashed } = getWorkspaceState()
      void updateVaultTrashRecord(openVault, (vaultTrashRecord) =>
        recordVaultEntryMovedToTrash(vaultTrashRecord, vaultEntryRelativePath, vaultTrashRelativePath, lockedPathsWhenTrashed, looksWhenTrashed),
      )
      closeTabsInside(vaultEntryRelativePath)
      if (isPapelizVaultKeptBeyondThisTab(openVault.papelizVaultAdapter.papelizVaultKind)) {
        await deletePapelizNoteRecoveryDraftsInside(openVault.papelizVaultId, vaultEntryRelativePath, noteRecoveryDraftStorage).catch(() => undefined)
      }
      const copiedVaultEntryBeforeTrash = getWorkspaceState().copiedVaultEntry
      if (copiedVaultEntryBeforeTrash !== null && isVaultRelativePathInsideFolder(copiedVaultEntryBeforeTrash.vaultEntryRelativePath, vaultEntryRelativePath)) {
        setWorkspaceState({ copiedVaultEntry: null })
      }
      const lockedPathsBeforeTrash = getWorkspaceState().lockedVaultEntryRelativePaths
      const lockedPathsAfterTrash = removeVaultEntryLocksInside(lockedPathsBeforeTrash, vaultEntryRelativePath)
      if (lockedPathsAfterTrash.length !== lockedPathsBeforeTrash.length) {
        setWorkspaceState({ lockedVaultEntryRelativePaths: lockedPathsAfterTrash })
        saveLockedVaultEntries()
      }
      const looksBeforeTrash = getWorkspaceState().vaultEntryLooks
      const looksAfterTrash = removeVaultEntryLooksInside(looksBeforeTrash, vaultEntryRelativePath)
      if (Object.keys(looksAfterTrash).length !== Object.keys(looksBeforeTrash).length) {
        setWorkspaceState({ vaultEntryLooks: looksAfterTrash })
        saveVaultEntryLooks()
      }
      return vaultTrashRelativePath
    })
  }

  const closeTabsInside = (vaultEntryRelativePath: string) => {
    setWorkspaceState((workspaceState) => {
      const openNoteTabRelativePaths = workspaceState.openNoteTabRelativePaths.filter(
        (vaultNoteRelativePath) => !isVaultRelativePathInsideFolder(vaultNoteRelativePath, vaultEntryRelativePath),
      )
      const loadedVaultNotesByRelativePath = Object.fromEntries(
        Object.entries(workspaceState.loadedVaultNotesByRelativePath).filter(([vaultNoteRelativePath, loadedVaultNote]) => {
          const isInside = isVaultRelativePathInsideFolder(vaultNoteRelativePath, vaultEntryRelativePath)
          if (isInside) {
            cancelAutosaveTimer(loadedVaultNote.loadedNoteSessionId)
            cancelNoteRecoveryDraftTimer(loadedVaultNote.loadedNoteSessionId)
          }
          return !isInside
        }),
      )
      let activeVaultNoteRelativePath = workspaceState.activeVaultNoteRelativePath
      if (activeVaultNoteRelativePath !== null && isVaultRelativePathInsideFolder(activeVaultNoteRelativePath, vaultEntryRelativePath)) {
        const closedTabIndex = workspaceState.openNoteTabRelativePaths.indexOf(activeVaultNoteRelativePath)
        activeVaultNoteRelativePath =
          openNoteTabRelativePaths[Math.min(Math.max(closedTabIndex, 0), openNoteTabRelativePaths.length - 1)] ?? null
      }
      return { openNoteTabRelativePaths, loadedVaultNotesByRelativePath, activeVaultNoteRelativePath }
    })
  }

  // Creates any folders a new note's path names, then the note itself.
  const createVaultNoteWithItsFolders = async (
    papelizOpenVault: PapelizOpenVault,
    newVaultNoteRelativePath: string,
    newVaultNoteText: string,
    createNoteOptions?: { enforceEditingLock?: boolean; disallowDotPrefixedSegments?: boolean },
  ) => {
    // Papeliz's own `.csessions` folder is the one name here that may start with a dot when allowed.
    const rawVaultPathSegments = newVaultNoteRelativePath.split('/')
    const hasEmptyVaultPathSegment = newVaultNoteRelativePath.length === 0 || rawVaultPathSegments.some((vaultPathSegment) => vaultPathSegment.length === 0)
    if (createNoteOptions?.disallowDotPrefixedSegments && rawVaultPathSegments.some((vaultPathSegment) => vaultPathSegment.startsWith('.'))) {
      throw new PapelizVaultOperationError('Hidden Folder')
    }
    const vaultPathProblem = hasEmptyVaultPathSegment
      ? 'Has A Blocked Character'
      : rawVaultPathSegments
          .filter(
            (vaultPathSegment, vaultPathSegmentIndex) =>
              !(createNoteOptions?.disallowDotPrefixedSegments !== true && vaultPathSegmentIndex === 0 && vaultPathSegment === papelizVaultChatSessionFolderName),
          )
          .map((vaultPathSegment) => describeVaultEntryNameProblem(vaultPathSegment))
          .find((vaultPathSegmentProblem) => vaultPathSegmentProblem !== null)
    if (vaultPathProblem !== undefined) throw new PapelizVaultOperationError(vaultPathProblem)
    await runVaultOperationInOrder(async () => {
      const currentWorkspaceState = getWorkspaceState()
      if (currentWorkspaceState.openVault !== papelizOpenVault) throw new PapelizVaultOperationError('No Vault Open')
      if (createNoteOptions?.enforceEditingLock) {
        const newNoteEditingLock = findVaultNoteEditingLock(
          currentWorkspaceState.isWholeVaultEditingLocked,
          currentWorkspaceState.lockedVaultEntryRelativePaths,
          newVaultNoteRelativePath,
          papelizOpenVault.papelizVaultAdapter.papelizVaultKind === 'single-file-read-only',
        )
        if (newNoteEditingLock !== null) {
          throw new PapelizVaultOperationError(describePapelizVaultNoteEditingLockFailureCode(newNoteEditingLock, newVaultNoteRelativePath))
        }
      }
      await createMissingVaultFolders(papelizOpenVault, getVaultEntryParentFolderRelativePath(newVaultNoteRelativePath))
      await papelizOpenVault.papelizVaultAdapter.createVaultNote(newVaultNoteRelativePath, newVaultNoteText)
      notePapelizOwnNoteSave(papelizOpenVault.papelizVaultId, newVaultNoteRelativePath, newVaultNoteText)
      reportPapelizSyncVaultFileSaved(papelizOpenVault.papelizVaultId, newVaultNoteRelativePath)
    }, papelizOpenVault.papelizVaultAdapter)
    await loadVaultTreeEntriesAfterChange()
  }

  // Opening a folder or browser vault brings back its tabs from last time on this device
  // (papeliz-remembered-note-tabs.ts), leaving out notes that are gone. Only the note in front is read
  // now; the others load when their tab is picked.
  const restoreRememberedNoteTabs = async (papelizOpenVault: PapelizOpenVault) => {
    if (!isOpenVaultRememberedInBrowserDatabase(papelizOpenVault)) return
    const rememberedNoteTabs = await readPapelizRememberedNoteTabs(papelizOpenVault.papelizVaultId)
    const workspaceState = getWorkspaceState()
    if (rememberedNoteTabs === null || workspaceState.openVault !== papelizOpenVault || workspaceState.vaultTreeLoadState !== 'loaded') return
    // A note opened meanwhile (a click in the file list) is kept as it is.
    if (workspaceState.openNoteTabRelativePaths.length > 0) return
    // Text files open in tabs too.
    const vaultNoteRelativePathsInVault = new Set(
      workspaceState.vaultTreeEntries.filter((vaultTreeEntry) => vaultTreeEntry.vaultEntryKind !== 'folder').map((vaultTreeEntry) => vaultTreeEntry.vaultEntryRelativePath),
    )
    const noteTabsToRestore = pickPapelizRememberedNoteTabsStillInVault(rememberedNoteTabs, (vaultNoteRelativePath) => vaultNoteRelativePathsInVault.has(vaultNoteRelativePath))
    if (noteTabsToRestore.activeVaultNoteRelativePath === null) return
    setWorkspaceState({
      openNoteTabRelativePaths: noteTabsToRestore.noteTabRelativePaths,
      activeVaultNoteRelativePath: noteTabsToRestore.activeVaultNoteRelativePath,
    })
    await getWorkspaceState().openVaultNote(noteTabsToRestore.activeVaultNoteRelativePath)
  }

  // Creates each folder on the way to `vaultFolderRelativePath` that isn't there yet.
  const createMissingVaultFolders = async (papelizOpenVault: PapelizOpenVault, vaultFolderRelativePath: string) => {
    const vaultFolderSegments = splitVaultRelativePath(vaultFolderRelativePath)
    for (let segmentIndex = 0; segmentIndex < vaultFolderSegments.length; segmentIndex += 1) {
      const vaultSubfolderRelativePath = vaultFolderSegments.slice(0, segmentIndex + 1).join('/')
      const isExistingFolder = getWorkspaceState().vaultTreeEntries.some(
        (vaultTreeEntry) => vaultTreeEntry.vaultEntryKind === 'folder' && vaultTreeEntry.vaultEntryRelativePath.toLowerCase() === vaultSubfolderRelativePath.toLowerCase(),
      )
      if (isExistingFolder) continue
      try {
        await papelizOpenVault.papelizVaultAdapter.createVaultFolder(vaultSubfolderRelativePath)
      } catch (vaultFolderCreateError) {
        // Made since the list was last read (by another step, or another tab): it is there, as wanted.
        if (!(vaultFolderCreateError instanceof PapelizVaultOperationError && vaultFolderCreateError.message === 'Name Taken')) throw vaultFolderCreateError
      }
    }
  }

  // Opens a vault into the workspace once nothing is open there: its file list, its settings from its
  // own `.papeliz/` folder, and its tabs. A change of encryption reopens the vault on its new adapter
  // this way too, without closing the old one, which stands on the same storage.
  // Opening a vault: this tab's share of the vault's open lock is held first, then the vault's kind is read again, once no
  // change of it runs. The open read the vault before, and a change in another tab that started after that read, but
  // before this share was held, couldn't count this tab: it may have changed the vault since.
  // - The same kind as it was opened: it opens as it is.
  // - Changed to Standard, from End-to-end: it opens on its plain storage.
  // - Anything else (changed to End-to-end, a change left unfinished, or unreadable): nothing opens, so nothing is
  //   written as the vault's old kind. Opened again, it shows Unlock, or what's wrong.
  const readVaultToOpenAsItIsNow = async (papelizOpenVault: PapelizOpenVault): Promise<PapelizOpenVault | null> => {
    await holdVaultOpenInWorkspaceLock(papelizOpenVault.papelizVaultId)
    const vaultEncryptionStateNow = await readPapelizOpenVaultEncryptionStateOnceNoChangeRuns(papelizOpenVault)
    if (vaultEncryptionStateNow === null) return papelizOpenVault
    const openedVaultAdapter = papelizOpenVault.papelizVaultAdapter
    if (vaultEncryptionStateNow.vaultEncryptionStateReadOutcome === 'read') {
      const { vaultEncryptionKind, unfinishedVaultEncryptionKindChange } = vaultEncryptionStateNow.papelizVaultEncryptionState
      if (!isPapelizEndToEndVaultAdapter(openedVaultAdapter) && vaultEncryptionKind === 'standard') return papelizOpenVault
      if (isPapelizEndToEndVaultAdapter(openedVaultAdapter)) {
        if (vaultEncryptionKind === 'end-to-end' && unfinishedVaultEncryptionKindChange === openedVaultAdapter.unfinishedVaultEncryptionKindChange) return papelizOpenVault
        const plainStoredVaultAdapter = readPapelizEndToEndVaultStoredAdapter(openedVaultAdapter)
        if (vaultEncryptionKind === 'standard' && plainStoredVaultAdapter !== null) {
          openedVaultAdapter.lockEndToEndVault()
          return { ...papelizOpenVault, papelizVaultAdapter: plainStoredVaultAdapter }
        }
      }
    }
    letGoOfVaultOpenInWorkspaceLock()
    openedVaultAdapter.closeVaultAdapter?.()
    return null
  }

  const openVaultIntoEmptyWorkspace = async (papelizOpenVault: PapelizOpenVault, openVaultOptions: PapelizOpenVaultInWorkspaceOptions) => {
    void holdVaultOpenInWorkspaceLock(papelizOpenVault.papelizVaultId)
    setWorkspaceState({
      openVault: papelizOpenVault,
      vaultTreeEntries: [],
      vaultTreeLoadState: 'loading',
      openNoteTabRelativePaths: [],
      activeVaultNoteRelativePath: null,
      loadedVaultNotesByRelativePath: {},
      noteViewMode: openVaultOptions.firstNoteViewMode,
      expandedVaultFolderRelativePaths: {},
      vaultEntryBeingRenamedRelativePath: null,
      newVaultNoteBeingNamedRelativePath: null,
      newVaultFolderParentRelativePath: null,
      ...createInitialWorkspaceLayout(),
      workspaceNotices: [],
      assistantProposalPreview: null,
      vaultNoteSaveConflictsByLoadedNoteSessionId: {},
      vaultEntryOrder: {},
      lockedVaultEntryRelativePaths: [],
      vaultEntryLooks: {},
      isWholeVaultEditingLocked: false,
      copiedVaultEntry: null,
    })
    // The file list's order and the editing locks, from the vault's own `.papeliz/` folder, and
    // whether this browser shows hidden entries.
    const [savedFileListOrderText, savedLockedEntriesText, savedFileListLooksText, areHiddenVaultEntriesShown] = await Promise.all([
      papelizOpenVault.papelizVaultAdapter.readPapelizVaultSettingsFile(papelizFileListOrderFileName).catch(() => null),
      papelizOpenVault.papelizVaultAdapter.readPapelizVaultSettingsFile(papelizLockedEntriesFileName).catch(() => null),
      papelizOpenVault.papelizVaultAdapter.readPapelizVaultSettingsFile(papelizFileListLooksFileName).catch(() => null),
      readPapelizUserSetting<unknown>(papelizHiddenVaultEntriesShownSettingName, false).then((savedSettingValue) => savedSettingValue === true),
    ])
    if (getWorkspaceState().openVault === papelizOpenVault) {
      setWorkspaceState({
        vaultEntryOrder: parsePapelizFileListOrderFile(savedFileListOrderText),
        lockedVaultEntryRelativePaths: parsePapelizLockedEntriesFile(savedLockedEntriesText),
        vaultEntryLooks: parsePapelizFileListLooksFile(savedFileListLooksText),
        isWholeVaultEditingLocked: parsePapelizWholeVaultEditingLock(savedLockedEntriesText),
        areHiddenVaultEntriesShown,
      })
    }
    await loadVaultTreeEntries()
    startWatchingVaultChangesElsewhere(papelizOpenVault)
    if (openVaultOptions.expandAllTopLevelFolders) {
      const expandedVaultFolderRelativePaths: Record<string, true> = {}
      for (const vaultTreeEntry of getWorkspaceState().vaultTreeEntries) {
        if (vaultTreeEntry.vaultEntryKind === 'folder' && !vaultTreeEntry.vaultEntryRelativePath.includes('/')) {
          expandedVaultFolderRelativePaths[vaultTreeEntry.vaultEntryRelativePath] = true
        }
      }
      setWorkspaceState({ expandedVaultFolderRelativePaths })
    }
    if (openVaultOptions.firstVaultNoteRelativePathToOpen !== null) {
      await getWorkspaceState().openVaultNote(openVaultOptions.firstVaultNoteRelativePathToOpen)
    } else {
      await restoreRememberedNoteTabs(papelizOpenVault)
    }
  }

  return {
    openVault: null,
    vaultTreeEntries: [],
    vaultTreeLoadState: 'loading',
    openNoteTabRelativePaths: [],
    activeVaultNoteRelativePath: null,
    loadedVaultNotesByRelativePath: {},
    // A vault opens in MD View; MD Code is a press away, and stays chosen while the vault is open.
    noteViewMode: 'md-view',
    lockedVaultEntryRelativePaths: [],
    vaultEntryLooks: {},
    isWholeVaultEditingLocked: false,
    areHiddenVaultEntriesShown: false,
    copiedVaultEntry: null,
    expandedVaultFolderRelativePaths: {},
    vaultEntryBeingRenamedRelativePath: null,
    newVaultNoteBeingNamedRelativePath: null,
    newVaultFolderParentRelativePath: null,
    ...createInitialWorkspaceLayout(),
    workspaceNotices: [],
    assistantProposalPreview: null,
    vaultNoteSaveConflictsByLoadedNoteSessionId: {},
    lockedEndToEndVaultForUnlock: null,
    isOpenVaultEncryptionChanging: false,
    isVaultEncryptionChangeWindowShown: false,
    vaultCloseQuestion: null,

    openVaultInWorkspace: async (papelizOpenVault, openVaultOptions) => {
      await getWorkspaceState().closeVaultInWorkspace()
      const vaultToOpenAsItIsNow = await readVaultToOpenAsItIsNow(papelizOpenVault)
      if (vaultToOpenAsItIsNow === null) return
      await openVaultIntoEmptyWorkspace(vaultToOpenAsItIsNow, openVaultOptions)
    },

    closeVaultInWorkspace: async () => {
      const closingOpenVault = getWorkspaceState().openVault
      if (closingOpenVault === null) return
      const isClosingEndToEndVault = isPapelizEndToEndVaultAdapter(closingOpenVault.papelizVaultAdapter)
      // Abort any in-flight assistant, imagine, or inline runs and clear their vault state immediately.
      runPapelizWorkspaceVaultCloseResetListeners()
      stopWatchingVaultChangesElsewhere?.()
      stopWatchingVaultChangesElsewhere = null
      await getWorkspaceState().saveAllVaultNotesNow()
      for (const autosaveTimer of autosaveTimersByLoadedNoteSessionId.values()) clearTimeout(autosaveTimer)
      autosaveTimersByLoadedNoteSessionId.clear()
      // A browser vault lets go of its open lock once its last save is done.
      await runVaultOperationInOrder(async () => undefined).catch(() => undefined)
      // A note still unsaved (a clash, a failed save) keeps its newest typing in its recovery copy, written now rather
      // than on its timer, which would find the vault gone.
      await writeEveryNoteRecoveryDraftNow()
      leaveVaultCloseQuestion()
      closingOpenVault.papelizVaultAdapter.closeVaultAdapter?.()
      letGoOfVaultOpenInWorkspaceLock()
      isOpenVaultHeldForEncryptionChange = false
      if (isClosingEndToEndVault) usePapelizWorkspaceIssueLogStore.getState().purgeEndToEndVaultWorkspaceIssueLogEntries()
      setWorkspaceState({
        isOpenVaultEncryptionChanging: false,
        openVault: null,
        vaultTreeEntries: [],
        openNoteTabRelativePaths: [],
        activeVaultNoteRelativePath: null,
        loadedVaultNotesByRelativePath: {},
        vaultEntryBeingRenamedRelativePath: null,
        newVaultNoteBeingNamedRelativePath: null,
        newVaultFolderParentRelativePath: null,
        workspaceNotices: [],
        assistantProposalPreview: null,
        vaultNoteSaveConflictsByLoadedNoteSessionId: {},
        isVaultCloseConfirmationShown: false,
        vaultCloseQuestion: null,
        vaultEntryOrder: {},
        lockedVaultEntryRelativePaths: [],
        vaultEntryLooks: {},
        isWholeVaultEditingLocked: false,
        copiedVaultEntry: null,
      })
      runPapelizWorkspaceVaultCloseResetListeners()
    },

    lockOpenEndToEndVault: async () => {
      const lockingOpenVault = getWorkspaceState().openVault
      if (lockingOpenVault === null) return
      const lockingVaultAdapter = lockingOpenVault.papelizVaultAdapter
      if (!isPapelizEndToEndVaultAdapter(lockingVaultAdapter)) return
      const lockOpenVaultNow = async () => {
        if (getWorkspaceState().openVault !== lockingOpenVault) return
        // Kept before closing: the start screen reads it as it appears, the moment the vault closes.
        setWorkspaceState({
          lockedEndToEndVaultForUnlock: { papelizVaultId: lockingOpenVault.papelizVaultId, papelizVaultDisplayName: lockingOpenVault.papelizVaultDisplayName },
        })
        // Closing saves every note, closes the tabs and closes the adapter, which locks it; locking here
        // too drops the key even where closing an adapter does nothing more.
        await getWorkspaceState().closeVaultInWorkspace()
        lockingVaultAdapter.lockEndToEndVault()
        usePapelizWorkspaceIssueLogStore.getState().purgeEndToEndVaultWorkspaceIssueLogEntries()
        runPapelizWorkspaceVaultCloseResetListeners()
      }
      // An End-to-end vault keeps no recovery copy, so a note that can't be saved would be lost: Lock Now asks first.
      await getWorkspaceState().askBeforeVaultClose('lock-vault', { continueVaultClose: lockOpenVaultNow })
    },

    takeLockedEndToEndVaultForUnlock: () => {
      const { lockedEndToEndVaultForUnlock } = getWorkspaceState()
      if (lockedEndToEndVaultForUnlock !== null) setWorkspaceState({ lockedEndToEndVaultForUnlock: null })
      return lockedEndToEndVaultForUnlock
    },

    askBeforeVaultClose: async (vaultCloseKind, { continueVaultClose, closeVaultAnyway = continueVaultClose, onVaultCloseQuestionLeft }) => {
      const askedOpenVault = getWorkspaceState().openVault
      if (askedOpenVault !== null) await saveVaultNotesUntilNoTypingWaits()
      const unsavedVaultNotesBeforeClose = askedOpenVault === null ? [] : listUnsavedVaultNotesBeforeClose()
      if (unsavedVaultNotesBeforeClose.length === 0) {
        await continueVaultClose()
        return true
      }
      leaveVaultCloseQuestion()
      vaultCloseQuestionLeftCallback = onVaultCloseQuestionLeft ?? null
      const isCloseAnywayOffered =
        vaultCloseKind !== 'change-vault-encryption' && unsavedVaultNotesBeforeClose.every((unsavedVaultNote) => unsavedVaultNote.unsavedVaultNoteReason === 'save-failed')
      setWorkspaceState({
        vaultCloseQuestion: {
          vaultCloseKind,
          unsavedVaultNotesBeforeClose,
          isUnsavedTypingKeptOnDevice: askedOpenVault !== null && isOpenVaultRememberedInBrowserDatabase(askedOpenVault),
          closeVaultAnyway: isCloseAnywayOffered
            ? () => {
                // Nothing is let go: the close goes on with what it held ready.
                vaultCloseQuestionLeftCallback = null
                setWorkspaceState({ vaultCloseQuestion: null })
                if (getWorkspaceState().openVault !== askedOpenVault) return
                // The newest typing goes to the recovery copies before anything closes.
                void writeEveryNoteRecoveryDraftNow().then(() => closeVaultAnyway())
              }
            : null,
        },
      })
      return false
    },

    askBeforeDesktopWindowCloses: async (closeDesktopWindow) => {
      if (isDesktopWindowClosingAnyway) return true
      const isEveryNoteSaved = await getWorkspaceState().askBeforeVaultClose('close-desktop-window', {
        continueVaultClose: () => undefined,
        closeVaultAnyway: () => {
          isDesktopWindowClosingAnyway = true
          // A close that fails leaves the window open: its next close asks again.
          void closeDesktopWindow().catch(() => {
            isDesktopWindowClosingAnyway = false
          })
        },
      })
      return isEveryNoteSaved && !hasUnsavedPapelizVaultNotes()
    },

    dismissVaultCloseQuestion: () => leaveVaultCloseQuestion(),

    goToUnsavedVaultNote: async (loadedNoteSessionId) => {
      leaveVaultCloseQuestion()
      const unsavedVaultNoteRelativePath = findVaultNoteRelativePathForSession(getWorkspaceState().loadedVaultNotesByRelativePath, loadedNoteSessionId)
      if (unsavedVaultNoteRelativePath === null) return
      await getWorkspaceState().openVaultNote(unsavedVaultNoteRelativePath)
      // The status bar opens a clash's window for each clash it hasn't seen put away: the record, asked anew, opens it
      // again even after Not Now. Its picks start afresh, at Keep Both.
      const vaultNoteSaveConflict = getWorkspaceState().vaultNoteSaveConflictsByLoadedNoteSessionId[loadedNoteSessionId]
      if (vaultNoteSaveConflict === undefined) return
      setWorkspaceState((workspaceState) => ({
        vaultNoteSaveConflictsByLoadedNoteSessionId: { ...workspaceState.vaultNoteSaveConflictsByLoadedNoteSessionId, [loadedNoteSessionId]: { ...vaultNoteSaveConflict } },
      }))
    },

    runOpenVaultEncryptionKindChange: async ({ vaultEncryptionKindChangeDirection, vaultPassphrase, onVaultEncryptionKindChangeProgress }) => {
      const changedOpenVault = getWorkspaceState().openVault
      if (changedOpenVault === null) return { openVaultEncryptionKindChangeOutcome: 'not-started' }
      if (getWorkspaceState().isOpenVaultEncryptionChanging) {
        return { openVaultEncryptionKindChangeOutcome: 'refused', vaultEncryptionFailureCode: papelizVaultHeldForEncryptionChangeFailureCode }
      }
      // Set before anything waits: the window shows the change running from the press, and the Settings panel holds
      // only while this is set.
      setWorkspaceState({ isOpenVaultEncryptionChanging: true })
      if ((await countOtherTabsWithVaultOpen(changedOpenVault.papelizVaultId)) > 0) {
        if (getWorkspaceState().openVault === changedOpenVault) setWorkspaceState({ isOpenVaultEncryptionChanging: false })
        return { openVaultEncryptionKindChangeOutcome: 'refused', vaultEncryptionFailureCode: papelizVaultOpenInAnotherTabFailureCode }
      }
      const recoveryDraftTakeInFailureCode = vaultEncryptionKindChangeDirection === 'to-end-to-end' ? await takeInVaultNoteRecoveryDraftsBeforeEndToEnd(changedOpenVault) : null
      if (recoveryDraftTakeInFailureCode !== null) {
        if (getWorkspaceState().openVault === changedOpenVault) setWorkspaceState({ isOpenVaultEncryptionChanging: false })
        return { openVaultEncryptionKindChangeOutcome: 'refused', vaultEncryptionFailureCode: recoveryDraftTakeInFailureCode }
      }
      const isEveryNoteSaved = await getWorkspaceState().askBeforeVaultClose('change-vault-encryption', { continueVaultClose: () => undefined })
      if (!isEveryNoteSaved || getWorkspaceState().openVault !== changedOpenVault) {
        if (getWorkspaceState().openVault === changedOpenVault) setWorkspaceState({ isOpenVaultEncryptionChanging: false })
        return { openVaultEncryptionKindChangeOutcome: 'not-started' }
      }
      await getWorkspaceState().holdOpenVaultForEncryptionChange()
      // Another tab may have opened it while the notes were saved. Counted again inside the change's lock, which every open
      // waits on, so none can open it after this count: a refusal there gives the vault back, as nothing was written.
      const findOpenInAnotherTabRefusalWhileLocked = async () =>
        (await countOtherTabsWithVaultOpen(changedOpenVault.papelizVaultId)) > 0 ? papelizVaultOpenInAnotherTabFailureCode : null
      const changedOpenVaultAdapter = changedOpenVault.papelizVaultAdapter
      let vaultEncryptionKindChangeResult: PapelizVaultEncryptionKindChangeResult
      try {
        if (vaultEncryptionKindChangeDirection === 'to-end-to-end') {
          vaultEncryptionKindChangeResult = await changePapelizVaultToEndToEnd({
            standardVaultAdapter: changedOpenVaultAdapter,
            papelizVaultId: changedOpenVault.papelizVaultId,
            vaultPassphrase,
            onVaultEncryptionKindChangeProgress,
            findVaultEncryptionChangeRefusalWhileLocked: findOpenInAnotherTabRefusalWhileLocked,
          })
        } else if (isPapelizEndToEndVaultAdapter(changedOpenVaultAdapter)) {
          vaultEncryptionKindChangeResult = await changePapelizVaultToStandard({
            endToEndVaultAdapter: changedOpenVaultAdapter,
            papelizVaultId: changedOpenVault.papelizVaultId,
            vaultPassphrase,
            onVaultEncryptionKindChangeProgress,
            findVaultEncryptionChangeRefusalWhileLocked: findOpenInAnotherTabRefusalWhileLocked,
          })
        } else {
          vaultEncryptionKindChangeResult = { vaultEncryptionKindChangeOutcome: 'failed', vaultEncryptionFailureCode: 'Already Standard' }
        }
      } catch (unexpectedKindChangeError) {
        // Each change gives back what happened rather than throwing; anything thrown anyway is taken as a change that
        // stopped part-way, so the vault stays held until it closes, and is read as it is the next time it opens.
        return { openVaultEncryptionKindChangeOutcome: 'stopped', vaultEncryptionFailureCode: describePapelizVaultError(unexpectedKindChangeError) }
      }
      // End-to-end now, finished or not: the vault keeps no tabs in this browser's database, which would hold its notes'
      // names in plain, never read again.
      const isVaultEndToEndNow =
        vaultEncryptionKindChangeDirection === 'to-end-to-end' &&
        (vaultEncryptionKindChangeResult.vaultEncryptionKindChangeOutcome === 'changed' || vaultEncryptionKindChangeResult.vaultEncryptionKindChangeOutcome === 'stopped')
      if (isVaultEndToEndNow) await deletePapelizRememberedNoteTabs(changedOpenVault.papelizVaultId).catch(() => undefined)
      if (vaultEncryptionKindChangeResult.vaultEncryptionKindChangeOutcome === 'changed') {
        await getWorkspaceState().finishOpenVaultEncryptionChange(vaultEncryptionKindChangeResult.changedVaultAdapter)
        return { openVaultEncryptionKindChangeOutcome: 'changed' }
      }
      if (vaultEncryptionKindChangeResult.vaultEncryptionKindChangeOutcome === 'stopped') {
        return { openVaultEncryptionKindChangeOutcome: 'stopped', vaultEncryptionFailureCode: vaultEncryptionKindChangeResult.vaultEncryptionFailureCode }
      }
      // Nothing on disk changed: the vault is given back as it was, watched again.
      await getWorkspaceState().finishOpenVaultEncryptionChange(null)
      return vaultEncryptionKindChangeResult.vaultEncryptionKindChangeOutcome === 'wrong-passphrase'
        ? { openVaultEncryptionKindChangeOutcome: 'wrong-passphrase' }
        : { openVaultEncryptionKindChangeOutcome: 'refused', vaultEncryptionFailureCode: vaultEncryptionKindChangeResult.vaultEncryptionFailureCode }
    },

    runOpenVaultPassphraseChange: async ({ currentVaultPassphrase, newVaultPassphrase }) => {
      const changedOpenVault = getWorkspaceState().openVault
      const endToEndVaultAdapter = changedOpenVault?.papelizVaultAdapter
      if (changedOpenVault === null || endToEndVaultAdapter === undefined || !isPapelizEndToEndVaultAdapter(endToEndVaultAdapter)) {
        return { vaultPassphraseChangeOutcome: 'failed', vaultEncryptionFailureCode: 'Already Standard' }
      }
      if (getWorkspaceState().isOpenVaultEncryptionChanging) {
        return { vaultPassphraseChangeOutcome: 'failed', vaultEncryptionFailureCode: papelizVaultHeldForEncryptionChangeFailureCode }
      }
      setWorkspaceState({ isOpenVaultEncryptionChanging: true })
      try {
        return await changePapelizEndToEndVaultPassphrase({ endToEndVaultAdapter, papelizVaultId: changedOpenVault.papelizVaultId, currentVaultPassphrase, newVaultPassphrase })
      } catch (unexpectedPassphraseChangeError) {
        return { vaultPassphraseChangeOutcome: 'failed', vaultEncryptionFailureCode: describePapelizVaultError(unexpectedPassphraseChangeError) }
      } finally {
        if (getWorkspaceState().openVault === changedOpenVault) setWorkspaceState({ isOpenVaultEncryptionChanging: false })
      }
    },

    runVaultWriteInWorkspaceOrder: (vaultWrite) => runVaultOperationInOrder(vaultWrite),

    setVaultEncryptionChangeWindowShown: (isVaultEncryptionChangeWindowShown) => setWorkspaceState({ isVaultEncryptionChangeWindowShown }),

    holdOpenVaultForEncryptionChange: async () => {
      if (getWorkspaceState().openVault === null) return
      setWorkspaceState({ isOpenVaultEncryptionChanging: true })
      stopWatchingVaultChangesElsewhere?.()
      stopWatchingVaultChangesElsewhere = null
      await getWorkspaceState().saveAllVaultNotesNow()
      await getWorkspaceState().closeAllVaultNoteTabs()
      // Set in the queue, after everything queued before it: from here on every write is refused.
      await runVaultOperationInOrder(async () => {
        isOpenVaultHeldForEncryptionChange = true
      }).catch(() => undefined)
    },

    finishOpenVaultEncryptionChange: async (changedVaultAdapter) => {
      const changedOpenVault = getWorkspaceState().openVault
      isOpenVaultHeldForEncryptionChange = false
      setWorkspaceState({ isOpenVaultEncryptionChanging: false })
      if (changedOpenVault === null) return
      if (changedVaultAdapter === null || changedVaultAdapter === changedOpenVault.papelizVaultAdapter) {
        startWatchingVaultChangesElsewhere(changedOpenVault)
        await loadVaultTreeEntries()
        return
      }
      // The vault again, on the new adapter. The old one stands on the same storage, so closing it would
      // close the new one's too: an End-to-end one is only locked, dropping its key.
      const changedFromVaultAdapter = changedOpenVault.papelizVaultAdapter
      if (isPapelizEndToEndVaultAdapter(changedFromVaultAdapter)) changedFromVaultAdapter.lockEndToEndVault()
      await openVaultIntoEmptyWorkspace(
        { papelizVaultId: changedOpenVault.papelizVaultId, papelizVaultDisplayName: changedOpenVault.papelizVaultDisplayName, papelizVaultAdapter: changedVaultAdapter },
        { firstVaultNoteRelativePathToOpen: null, firstNoteViewMode: getWorkspaceState().noteViewMode, expandAllTopLevelFolders: false },
      )
    },

    refreshVaultTree: loadVaultTreeEntries,

    openVaultNote: async (vaultNoteRelativePath) => {
      const openVault = getWorkspaceState().openVault
      if (openVault === null) return
      // Going to a note leaves a proposal's preview.
      if (getWorkspaceState().assistantProposalPreview !== null) setWorkspaceState({ assistantProposalPreview: null })
      expandParentFoldersOf(vaultNoteRelativePath)
      setWorkspaceState((workspaceState) => ({
        openNoteTabRelativePaths: workspaceState.openNoteTabRelativePaths.includes(vaultNoteRelativePath)
          ? workspaceState.openNoteTabRelativePaths
          : [...workspaceState.openNoteTabRelativePaths, vaultNoteRelativePath],
        activeVaultNoteRelativePath: vaultNoteRelativePath,
        isExplorerPanelOpen: isWideScreenForPapelizWorkspace() ? workspaceState.isExplorerPanelOpen : false,
      }))
      const alreadyLoadedVaultNote = getWorkspaceState().loadedVaultNotesByRelativePath[vaultNoteRelativePath]
      if (alreadyLoadedVaultNote !== undefined && alreadyLoadedVaultNote.noteLoadState !== 'load-failed') return

      const loadedNoteSessionId = alreadyLoadedVaultNote?.loadedNoteSessionId ?? nextLoadedNoteSessionId++
      setWorkspaceState((workspaceState) => ({
        loadedVaultNotesByRelativePath: {
          ...workspaceState.loadedVaultNotesByRelativePath,
          [vaultNoteRelativePath]: {
            loadedNoteSessionId,
            noteLoadState: 'loading',
            noteLoadErrorMessage: null,
            savedVaultNoteText: '',
            draftVaultNoteText: '',
            noteSaveState: 'saved',
            noteSaveErrorMessage: null,
          },
        },
      }))
      try {
        const vaultNoteText = await openVault.papelizVaultAdapter.readVaultNoteText(vaultNoteRelativePath)
        updateLoadedVaultNoteForSession(loadedNoteSessionId, (note) => ({
          ...note,
          noteLoadState: 'loaded',
          savedVaultNoteText: vaultNoteText,
          draftVaultNoteText: vaultNoteText,
        }))
        void offerNoteRecoveryDraft(openVault, vaultNoteRelativePath, loadedNoteSessionId, vaultNoteText)
      } catch (vaultReadError) {
        updateLoadedVaultNoteForSession(loadedNoteSessionId, (note) => ({
          ...note,
          noteLoadState: 'load-failed',
          noteLoadErrorMessage: describePapelizErrorSentence(vaultReadError),
        }))
        // Gone from the folder: the file list stops showing it, and the note's tab offers Close tab.
        if (isPapelizVaultEntryMissingError(vaultReadError)) await loadVaultTreeEntriesAfterChange()
      }
    },

    openOrCreateVaultNoteForWikilinkTarget: async (wikilinkTargetVaultNoteRelativePath, wikilinkTargetNoteName) => {
      if (wikilinkTargetVaultNoteRelativePath !== null) {
        await getWorkspaceState().openVaultNote(wikilinkTargetVaultNoteRelativePath)
        return
      }
      const workspaceState = getWorkspaceState()
      const openVault = workspaceState.openVault
      if (openVault === null) return
      const newVaultNoteRelativePath = getVaultNoteRelativePathForNewWikilinkTarget(wikilinkTargetNoteName)
      const newVaultNoteFolderRelativePath = getVaultEntryParentFolderRelativePath(newVaultNoteRelativePath)
      const newVaultNoteFolderName = newVaultNoteFolderRelativePath === papelizVaultRootFolderRelativePath ? null : getVaultEntryName(newVaultNoteFolderRelativePath)
      const createIssueLog = startPapelizWorkspaceIssueLog('notes')
      createIssueLog.addIssueStep(`Asked to create “${getVaultNoteTitle(newVaultNoteRelativePath)}” from a link`)
      createIssueLog.addIssueDetail(newVaultNoteRelativePath, 'files')
      try {
        if (newVaultNoteRelativePath.split('/').some((vaultPathSegment) => vaultPathSegment.startsWith('.'))) {
          throw new PapelizVaultOperationError('Hidden Folder')
        }
        const wikilinkNoteEditingLock = findVaultNoteEditingLock(
          workspaceState.isWholeVaultEditingLocked,
          workspaceState.lockedVaultEntryRelativePaths,
          newVaultNoteRelativePath,
          openVault.papelizVaultAdapter.papelizVaultKind === 'single-file-read-only',
        )
        if (wikilinkNoteEditingLock !== null) {
          throw new PapelizVaultOperationError(describePapelizVaultNoteEditingLockFailureCode(wikilinkNoteEditingLock, newVaultNoteRelativePath))
        }
        await createVaultNoteWithItsFolders(openVault, newVaultNoteRelativePath, '', {
          enforceEditingLock: true,
          disallowDotPrefixedSegments: true,
        })
      } catch (vaultCreateError) {
        const createFailureReason = readPapelizWorkspaceNoticeFailureReason(vaultCreateError)
        addPapelizWorkspaceNoticeFailureToIssueLog(createIssueLog, 'write', createFailureReason)
        showWorkspaceIssueNotice(describePapelizNoteCreateFailedNotice(createFailureReason), createIssueLog)
        return
      }
      createIssueLog.addIssueStep(`Created “${getVaultEntryName(newVaultNoteRelativePath)}”`)
      await getWorkspaceState().openVaultNote(newVaultNoteRelativePath)
      createIssueLog.addIssueStep('Opened it in a new tab')
      showWorkspaceIssueNotice(
        describePapelizNoteCreatedNotice(getVaultEntryName(newVaultNoteRelativePath), getVaultEntryName(newVaultNoteRelativePath), newVaultNoteFolderName),
        createIssueLog,
      )
    },

    moveVaultNoteTab: (vaultNoteRelativePath, targetNoteTabIndex) => {
      setWorkspaceState((workspaceState) => {
        const currentNoteTabIndex = workspaceState.openNoteTabRelativePaths.indexOf(vaultNoteRelativePath)
        if (currentNoteTabIndex === -1) return {}
        const clampedTargetNoteTabIndex = Math.max(0, Math.min(workspaceState.openNoteTabRelativePaths.length - 1, Math.round(targetNoteTabIndex)))
        if (clampedTargetNoteTabIndex === currentNoteTabIndex) return {}
        const reorderedNoteTabRelativePaths = workspaceState.openNoteTabRelativePaths.filter((openNoteTabRelativePath) => openNoteTabRelativePath !== vaultNoteRelativePath)
        reorderedNoteTabRelativePaths.splice(clampedTargetNoteTabIndex, 0, vaultNoteRelativePath)
        return { openNoteTabRelativePaths: reorderedNoteTabRelativePaths }
      })
    },

    closeVaultNoteTab: async (vaultNoteRelativePath) => {
      const loadedVaultNote = getWorkspaceState().loadedVaultNotesByRelativePath[vaultNoteRelativePath]
      if (loadedVaultNote !== undefined) await saveLoadedVaultNote(loadedVaultNote.loadedNoteSessionId)
      const currentVaultNoteRelativePath =
        loadedVaultNote === undefined
          ? vaultNoteRelativePath
          : (findVaultNoteRelativePathForSession(getWorkspaceState().loadedVaultNotesByRelativePath, loadedVaultNote.loadedNoteSessionId) ??
            vaultNoteRelativePath)
      // A note whose save failed, or waits on a clash, keeps its tab open with its changes, and says why.
      const vaultNoteSaveConflictCode = loadedVaultNote === undefined ? null : readVaultNoteSaveConflictCode(loadedVaultNote.loadedNoteSessionId)
      if (getWorkspaceState().loadedVaultNotesByRelativePath[currentVaultNoteRelativePath]?.noteSaveState === 'save-failed' || vaultNoteSaveConflictCode !== null) {
        const closeIssueLog = startPapelizWorkspaceIssueLog('notes')
        const closeFailureReason = readPapelizWorkspaceNoticeFailureReason(vaultNoteSaveConflictCode ?? 'Not Saved')
        closeIssueLog.addIssueStep(`Closing “${getVaultNoteTitle(currentVaultNoteRelativePath)}”`)
        closeIssueLog.addIssueStep('Saving its changes first')
        closeIssueLog.addIssueDetail(currentVaultNoteRelativePath, 'files')
        addPapelizWorkspaceNoticeFailureToIssueLog(closeIssueLog, 'save', closeFailureReason)
        closeIssueLog.addIssueStep('Kept the tab open')
        showWorkspaceIssueNotice(describePapelizNoteCloseFailedNotice(getVaultEntryName(currentVaultNoteRelativePath), closeFailureReason), closeIssueLog)
        return
      }
      closeTabsInside(currentVaultNoteRelativePath)
    },

    closeOtherVaultNoteTabs: async (keptVaultNoteRelativePath) => {
      if (!getWorkspaceState().openNoteTabRelativePaths.includes(keptVaultNoteRelativePath)) return
      await getWorkspaceState().openVaultNote(keptVaultNoteRelativePath)
      const otherVaultNoteTabRelativePaths = getWorkspaceState().openNoteTabRelativePaths.filter(
        (openNoteTabRelativePath) => openNoteTabRelativePath !== keptVaultNoteRelativePath,
      )
      await Promise.all(otherVaultNoteTabRelativePaths.map((otherVaultNoteTabRelativePath) => getWorkspaceState().closeVaultNoteTab(otherVaultNoteTabRelativePath)))
    },

    closeAllVaultNoteTabs: async () => {
      if (getWorkspaceState().assistantProposalPreview !== null) setWorkspaceState({ assistantProposalPreview: null })
      const openVaultNoteTabRelativePaths = getWorkspaceState().openNoteTabRelativePaths
      await Promise.all(openVaultNoteTabRelativePaths.map((openVaultNoteTabRelativePath) => getWorkspaceState().closeVaultNoteTab(openVaultNoteTabRelativePath)))
    },

    updateVaultNoteDraftText: (loadedNoteSessionId, draftVaultNoteText) => {
      const workspaceState = getWorkspaceState()
      const vaultNoteRelativePath = findVaultNoteRelativePathForSession(workspaceState.loadedVaultNotesByRelativePath, loadedNoteSessionId)
      if (vaultNoteRelativePath === null || isLoadedVaultNoteEditingProtected(workspaceState, vaultNoteRelativePath)) return
      updateLoadedVaultNoteForSession(loadedNoteSessionId, (note) => ({
        ...note,
        draftVaultNoteText,
        noteSaveState: readNoteSaveStateAfterTyping(loadedNoteSessionId, note, draftVaultNoteText),
      }))
      scheduleAutosave(loadedNoteSessionId)
      scheduleNoteRecoveryDraft(loadedNoteSessionId)
    },

    saveVaultNoteNow: async (vaultNoteRelativePath) => {
      const loadedVaultNote = getWorkspaceState().loadedVaultNotesByRelativePath[vaultNoteRelativePath]
      if (loadedVaultNote !== undefined) await saveLoadedVaultNote(loadedVaultNote.loadedNoteSessionId)
    },

    saveAllVaultNotesNow: async () => {
      await Promise.all(
        Object.values(getWorkspaceState().loadedVaultNotesByRelativePath).map((loadedVaultNote) =>
          saveLoadedVaultNote(loadedVaultNote.loadedNoteSessionId),
        ),
      )
    },

    createVaultNoteInFolder: async (vaultFolderRelativePath) => {
      const openVault = getWorkspaceState().openVault
      if (openVault === null) return
      const newVaultNoteName = pickFreeVaultEntryName('Untitled', papelizVaultNoteFileExtension, (candidateName) =>
        isVaultEntryNameTakenInFolder(getWorkspaceState().vaultTreeEntries, vaultFolderRelativePath, candidateName),
      )
      const newVaultNoteRelativePath = joinVaultRelativePath(vaultFolderRelativePath, newVaultNoteName)
      try {
        await runVaultOperationInOrder(() => openVault.papelizVaultAdapter.createVaultNote(newVaultNoteRelativePath, ''))
        reportPapelizSyncVaultFileSaved(openVault.papelizVaultId, newVaultNoteRelativePath)
      } catch (vaultCreateError) {
        const createIssueLog = startPapelizWorkspaceIssueLog('notes')
        const createFailureReason = readPapelizWorkspaceNoticeFailureReason(vaultCreateError)
        createIssueLog.addIssueStep(
          `Asked to create a note in ${vaultFolderRelativePath === papelizVaultRootFolderRelativePath ? 'the top of the vault' : `“${getVaultEntryName(vaultFolderRelativePath)}”`}`,
        )
        createIssueLog.addIssueStep(`Writing “${newVaultNoteName}”`)
        createIssueLog.addIssueDetail(newVaultNoteRelativePath, 'files')
        addPapelizWorkspaceNoticeFailureToIssueLog(createIssueLog, 'write', createFailureReason)
        showWorkspaceIssueNotice(describePapelizNoteCreateFailedNotice(createFailureReason), createIssueLog)
        return
      }
      await loadVaultTreeEntriesAfterChange()
      // A new note never opens the file list, which in a narrow window is a drawer over the note. With the list
      // showing (read before the note opens, since opening a note shuts the drawer), the list stays and the note's
      // name box shows there; otherwise the note keeps its "Untitled" name, with the cursor in it, ready to type,
      // and is renamed later the usual way.
      const workspaceStateBeforeNewNote = getWorkspaceState()
      const isFileListShownForNewNote = workspaceStateBeforeNewNote.isExplorerPanelOpen && !workspaceStateBeforeNewNote.isFocusModeOn
      // A new note opens in the view already showing (MD Code or MD View); both are for writing.
      await getWorkspaceState().openVaultNote(newVaultNoteRelativePath)
      if (isFileListShownForNewNote) {
        getWorkspaceState().setExplorerPanelOpen(true)
        setWorkspaceState({ vaultEntryBeingRenamedRelativePath: newVaultNoteRelativePath, newVaultNoteBeingNamedRelativePath: newVaultNoteRelativePath })
        return
      }
      focusNewVaultNoteText()
    },

    createVaultFolderInFolder: async (vaultFolderRelativePath) => {
      if (getWorkspaceState().openVault === null) return
      // The folder it goes in opens, so the name box shows at the top of it.
      if (vaultFolderRelativePath !== papelizVaultRootFolderRelativePath) expandParentFoldersOf(joinVaultRelativePath(vaultFolderRelativePath, 'New folder'))
      getWorkspaceState().setExplorerPanelOpen(true)
      setWorkspaceState({ vaultEntryBeingRenamedRelativePath: null, newVaultNoteBeingNamedRelativePath: null, newVaultFolderParentRelativePath: vaultFolderRelativePath })
    },

    finishNamingNewVaultFolder: async (typedVaultFolderName) => {
      const openVault = getWorkspaceState().openVault
      const newVaultFolderParentRelativePath = getWorkspaceState().newVaultFolderParentRelativePath
      if (openVault === null || newVaultFolderParentRelativePath === null) {
        return { newVaultFolderNamingOutcome: 'refused', newVaultFolderNameProblem: describePapelizFailureCode('No Vault Open'), newVaultFolderNameFailure: 'No Vault Open' }
      }
      const newVaultFolderName = typedVaultFolderName.trim()
      const vaultFolderNameProblem = describeVaultEntryNameProblem(newVaultFolderName)
      if (vaultFolderNameProblem !== null) {
        return { newVaultFolderNamingOutcome: 'refused', newVaultFolderNameProblem: describePapelizFailureCode(vaultFolderNameProblem), newVaultFolderNameFailure: vaultFolderNameProblem }
      }
      if (isVaultEntryNameTakenInFolder(getWorkspaceState().vaultTreeEntries, newVaultFolderParentRelativePath, newVaultFolderName)) {
        return {
          newVaultFolderNamingOutcome: 'refused',
          newVaultFolderNameProblem: describePapelizFailureCode('Name Taken', { failedEntryName: newVaultFolderName }),
          newVaultFolderNameFailure: 'Name Taken',
        }
      }
      const newVaultFolderRelativePath = joinVaultRelativePath(newVaultFolderParentRelativePath, newVaultFolderName)
      try {
        await runVaultOperationInOrder(() => openVault.papelizVaultAdapter.createVaultFolder(newVaultFolderRelativePath))
      } catch (vaultCreateError) {
        return {
          newVaultFolderNamingOutcome: 'refused',
          newVaultFolderNameProblem: describePapelizErrorSentence(vaultCreateError, { failedEntryName: newVaultFolderName }),
          newVaultFolderNameFailure: vaultCreateError,
        }
      }
      setWorkspaceState({ newVaultFolderParentRelativePath: null })
      await loadVaultTreeEntriesAfterChange()
      expandParentFoldersOf(newVaultFolderRelativePath)
      return { newVaultFolderNamingOutcome: 'created', newVaultFolderRelativePath }
    },

    cancelNamingNewVaultFolder: () => setWorkspaceState({ newVaultFolderParentRelativePath: null }),

    renameVaultEntry: async (vaultEntryRelativePath, typedVaultEntryName) => {
      const openVault = getWorkspaceState().openVault
      if (openVault === null) return { vaultEntryRenameOutcome: 'unchanged', renamedVaultEntryRelativePath: vaultEntryRelativePath }
      const trimmedVaultEntryName = typedVaultEntryName.trim()
      const vaultEntryNameProblem = describeVaultEntryNameProblem(trimmedVaultEntryName)
      if (vaultEntryNameProblem !== null) {
        return { vaultEntryRenameOutcome: 'refused', vaultEntryRenameProblem: describePapelizFailureCode(vaultEntryNameProblem), vaultEntryRenameFailure: vaultEntryNameProblem }
      }

      const isRenamingNote = isVaultNoteFileName(getVaultEntryName(vaultEntryRelativePath))
      // The note list shows names without ".md"; the extension is added back here.
      const newVaultEntryName =
        isRenamingNote && !isVaultNoteFileName(trimmedVaultEntryName) ? `${trimmedVaultEntryName}${papelizVaultNoteFileExtension}` : trimmedVaultEntryName
      const vaultParentFolderRelativePath = getVaultEntryParentFolderRelativePath(vaultEntryRelativePath)
      const newVaultEntryRelativePath = joinVaultRelativePath(vaultParentFolderRelativePath, newVaultEntryName)
      if (newVaultEntryRelativePath === vaultEntryRelativePath) {
        return { vaultEntryRenameOutcome: 'unchanged', renamedVaultEntryRelativePath: vaultEntryRelativePath }
      }
      if (isVaultEntryNameTakenInFolder(getWorkspaceState().vaultTreeEntries, vaultParentFolderRelativePath, newVaultEntryName, vaultEntryRelativePath)) {
        return {
          vaultEntryRenameOutcome: 'refused',
          vaultEntryRenameProblem: describePapelizFailureCode('Name Taken', {
            failedEntryName: isRenamingNote ? getVaultNoteTitle(newVaultEntryRelativePath) : newVaultEntryName,
            failedEntryKind: describeVaultEntryKindForFailure(vaultEntryRelativePath),
          }),
          vaultEntryRenameFailure: 'Name Taken',
        }
      }

      const vaultEntryMoveProblem = await moveVaultEntryWithItsNotes(openVault, vaultEntryRelativePath, newVaultEntryRelativePath)
      if (vaultEntryMoveProblem !== null) return { vaultEntryRenameOutcome: 'refused', vaultEntryRenameProblem: vaultEntryMoveProblem, vaultEntryRenameFailure: null }
      return { vaultEntryRenameOutcome: 'renamed', renamedVaultEntryRelativePath: newVaultEntryRelativePath }
    },

    moveVaultEntryIntoFolder: (vaultEntryRelativePath, targetVaultFolderRelativePath) =>
      getWorkspaceState().placeVaultEntryInFolder(vaultEntryRelativePath, targetVaultFolderRelativePath, { vaultEntryPlacementKind: 'last' }),

    placeVaultEntryInFolder: async (vaultEntryRelativePath, targetVaultFolderRelativePath, vaultEntryPlacement) => {
      const openVault = getWorkspaceState().openVault
      if (openVault === null) return
      const vaultEntryName = getVaultEntryName(vaultEntryRelativePath)
      const placeNameInTargetFolder = () =>
        setVaultFolderEntryOrder(
          targetVaultFolderRelativePath,
          placeVaultEntryName(
            listVaultFolderEntryNamesInOrder(getWorkspaceState().vaultTreeEntries, targetVaultFolderRelativePath, getWorkspaceState().vaultEntryOrder),
            vaultEntryName,
            vaultEntryPlacement,
          ),
        )
      if (getVaultEntryParentFolderRelativePath(vaultEntryRelativePath) === targetVaultFolderRelativePath) {
        // Only the order changes; a plain move into the same folder changes nothing.
        if (vaultEntryPlacement.vaultEntryPlacementKind !== 'last' || getWorkspaceState().vaultEntryOrder[targetVaultFolderRelativePath] !== undefined) {
          placeNameInTargetFolder()
        }
        return
      }
      const moveNoticeEntryKind = describeVaultEntryKindForFailure(vaultEntryRelativePath)
      const moveTargetFolderName = targetVaultFolderRelativePath === papelizVaultRootFolderRelativePath ? null : getVaultEntryName(targetVaultFolderRelativePath)
      const moveIssueLog = startPapelizWorkspaceIssueLog('notes')
      moveIssueLog.addIssueStep(`Asked to move “${getVaultNoteTitle(vaultEntryRelativePath)}” to ${moveTargetFolderName === null ? 'the top' : `“${moveTargetFolderName}”`}`)
      const showMoveFailedNotice = (moveFailure: unknown, failedStepWords: string) => {
        const moveFailureReason = readPapelizWorkspaceNoticeFailureReason(moveFailure, {
          failedEntryName: getVaultNoteTitle(vaultEntryRelativePath),
          failedEntryKind: moveNoticeEntryKind,
          failedEntryAction: 'move',
        })
        moveIssueLog.addIssueStep(failedStepWords, 'error')
        moveIssueLog.addIssueFailure(moveFailureReason.issueFailureCode, moveFailureReason.issueFailureMessage)
        moveIssueLog.addIssueStep('Stopped without moving anything')
        showWorkspaceIssueNotice(describePapelizNoteMoveFailedNotice(getVaultEntryName(vaultEntryRelativePath), moveTargetFolderName, moveFailureReason, moveNoticeEntryKind), moveIssueLog)
      }
      if (targetVaultFolderRelativePath === vaultEntryRelativePath || targetVaultFolderRelativePath.startsWith(`${vaultEntryRelativePath}/`)) {
        showMoveFailedNotice('Into Itself', 'A folder can’t go inside itself')
        return
      }
      const movedVaultEntryRelativePath = joinVaultRelativePath(targetVaultFolderRelativePath, vaultEntryName)
      moveIssueLog.addIssueDetail(`${vaultEntryRelativePath} → ${movedVaultEntryRelativePath}`, 'files')
      if (isVaultEntryNameTakenInFolder(getWorkspaceState().vaultTreeEntries, targetVaultFolderRelativePath, vaultEntryName, vaultEntryRelativePath)) {
        showMoveFailedNotice('Name Taken', `“${movedVaultEntryRelativePath}” already exists`)
        return
      }
      const vaultEntryMoveProblem = await moveVaultEntryWithItsNotes(openVault, vaultEntryRelativePath, movedVaultEntryRelativePath)
      if (vaultEntryMoveProblem !== null) {
        moveIssueLog.addIssueStep('The move failed', 'error')
        moveIssueLog.addIssueFailure('other', vaultEntryMoveProblem)
        moveIssueLog.addIssueStep('Stopped without moving anything')
        showWorkspaceIssueNotice(
          {
            ...describePapelizNoteMoveFailedNotice(getVaultEntryName(vaultEntryRelativePath), moveTargetFolderName, readPapelizWorkspaceNoticeFailureReason('Unknown Error'), moveNoticeEntryKind),
            workspaceNoticeWords: `Couldn’t move “${getVaultNoteTitle(vaultEntryRelativePath)}”. ${vaultEntryMoveProblem}`,
            issueFixSteps: [],
          },
          moveIssueLog,
        )
        return
      }
      moveIssueLog.addIssueStep(`Moved “${vaultEntryName}” to ${moveTargetFolderName === null ? 'the top' : `“${moveTargetFolderName}”`}`)
      // The moved entry stays in sight: its new folder (and that folder's folders) open.
      expandParentFoldersOf(movedVaultEntryRelativePath)
      if (vaultEntryPlacement.vaultEntryPlacementKind !== 'last' || getWorkspaceState().vaultEntryOrder[targetVaultFolderRelativePath] !== undefined) {
        placeNameInTargetFolder()
      }
      showWorkspaceIssueNotice(describePapelizNoteMovedNotice(getVaultEntryName(movedVaultEntryRelativePath), moveTargetFolderName, moveNoticeEntryKind, vaultEntryName), moveIssueLog)
    },

    moveVaultEntryToTrash: async (vaultEntryRelativePath) => {
      const openVault = getWorkspaceState().openVault
      if (openVault === null) return
      const trashedVaultEntryKind: PapelizVaultEntryKind =
        getWorkspaceState().vaultTreeEntries.find((vaultTreeEntry) => vaultTreeEntry.vaultEntryRelativePath === vaultEntryRelativePath)?.vaultEntryKind ??
        (isVaultNoteFileName(getVaultEntryName(vaultEntryRelativePath)) ? 'note' : 'folder')
      // Undo opens the note again when it was open.
      const wasTrashedNoteOpenInTab = getWorkspaceState().openNoteTabRelativePaths.includes(vaultEntryRelativePath)
      const trashNoticeEntryKind = describeVaultEntryKindForFailure(vaultEntryRelativePath)
      const trashIssueLog = startPapelizWorkspaceIssueLog('notes')
      trashIssueLog.addIssueStep(`Asked to move “${getVaultNoteTitle(vaultEntryRelativePath)}” to the trash`)
      let vaultTrashRelativePath: string
      try {
        vaultTrashRelativePath = await trashVaultEntryAndTidyUp(openVault, vaultEntryRelativePath)
      } catch (vaultTrashError) {
        const trashFailureReason = readPapelizWorkspaceNoticeFailureReason(vaultTrashError)
        trashIssueLog.addIssueDetail(vaultEntryRelativePath, 'files')
        addPapelizWorkspaceNoticeFailureToIssueLog(trashIssueLog, 'move', trashFailureReason)
        showWorkspaceIssueNotice(describePapelizNoteTrashFailedNotice(getVaultEntryName(vaultEntryRelativePath), trashFailureReason, trashNoticeEntryKind), trashIssueLog)
        await loadVaultTreeEntriesAfterChange()
        return
      }
      trashIssueLog.addIssueDetail(`${vaultEntryRelativePath} → ${vaultTrashRelativePath}`, 'files')
      trashIssueLog.addIssueStep(`Moved “${getVaultEntryName(vaultEntryRelativePath)}” to this vault’s trash`)
      await loadVaultTreeEntriesAfterChange()
      showWorkspaceIssueNotice(describePapelizNoteTrashedNotice(getVaultEntryName(vaultEntryRelativePath), trashNoticeEntryKind), trashIssueLog, {
        workspaceNoticeActionLabel: 'Undo',
        onWorkspaceNoticeAction: () => {
          if (getWorkspaceState().openVault !== openVault) return
          void getWorkspaceState()
            .restoreVaultEntryFromTrash(vaultTrashRelativePath, trashedVaultEntryKind)
            .then((restoredVaultEntryRelativePath) => {
              if (restoredVaultEntryRelativePath !== null && wasTrashedNoteOpenInTab && getWorkspaceState().openVault === openVault) {
                void getWorkspaceState().openVaultNote(restoredVaultEntryRelativePath)
              }
            })
        },
      })
    },

    restoreVaultEntryFromTrash: async (vaultTrashEntryRelativePath, vaultTrashEntryKind) => {
      const openVault = getWorkspaceState().openVault
      if (openVault === null) return null
      const vaultTrashEntryName = getVaultEntryName(vaultTrashEntryRelativePath)
      const vaultTrashEntryTitle = vaultTrashEntryName
      const restoreNoticeEntryKind = vaultTrashEntryKind === 'note' ? 'note' : vaultTrashEntryKind === 'folder' ? 'folder' : 'file'
      const restoreIssueLog = startPapelizWorkspaceIssueLog('notes')
      restoreIssueLog.addIssueStep(`Asked to restore “${vaultTrashEntryTitle}”`)
      let restoredVaultEntryRelativePath: string
      let vaultTrashRecordBeforeRestore: PapelizVaultTrashRecord
      try {
        vaultTrashRecordBeforeRestore = await updateVaultTrashRecord(openVault, (savedTrashRecord) => savedTrashRecord)
        const preferredRestorePath = findVaultTrashEntryRestorePath(vaultTrashEntryRelativePath, vaultTrashRecordBeforeRestore.vaultTrashOrigins)
        const restoreFolderRelativePath = getVaultEntryParentFolderRelativePath(preferredRestorePath)
        const preferredRestoreName = getVaultEntryName(preferredRestorePath)
        const { vaultFileBaseName: preferredRestoreBaseName, vaultFileExtension: preferredRestoreExtension } =
          vaultTrashEntryKind === 'folder' ? { vaultFileBaseName: preferredRestoreName, vaultFileExtension: '' } : splitVaultFileNameAtExtension(preferredRestoreName)
        // Something else took its name meanwhile: "Inbox 2.md".
        const restoredVaultEntryName = pickFreeVaultEntryName(preferredRestoreBaseName, preferredRestoreExtension, (candidateName) =>
          isVaultEntryNameTakenInFolder(getWorkspaceState().vaultTreeEntries, restoreFolderRelativePath, candidateName),
        )
        restoredVaultEntryRelativePath = joinVaultRelativePath(restoreFolderRelativePath, restoredVaultEntryName)
        await runVaultOperationInOrder(async () => {
          await createMissingVaultFolders(openVault, restoreFolderRelativePath)
          await openVault.papelizVaultAdapter.restoreVaultEntryFromTrash(vaultTrashEntryRelativePath, restoredVaultEntryRelativePath)
          // Sync never carries `.trash/`, so what comes back is new to it.
          if (vaultTrashEntryKind !== 'folder') reportPapelizSyncVaultFileSaved(openVault.papelizVaultId, restoredVaultEntryRelativePath)
          else reportPapelizSyncVaultFolderCopied(openVault.papelizVaultId, openVault.papelizVaultAdapter, restoredVaultEntryRelativePath)
        })
      } catch (vaultRestoreError) {
        const restoreFailureReason = readPapelizWorkspaceNoticeFailureReason(vaultRestoreError)
        restoreIssueLog.addIssueDetail(vaultTrashEntryRelativePath, 'files')
        addPapelizWorkspaceNoticeFailureToIssueLog(restoreIssueLog, 'restore', restoreFailureReason)
        restoreIssueLog.addIssueStep('Stopped without restoring anything')
        showWorkspaceIssueNotice(describePapelizNoteRestoreFailedNotice(vaultTrashEntryTitle, restoreFailureReason, restoreNoticeEntryKind), restoreIssueLog)
        await loadVaultTreeEntriesAfterChange()
        return null
      }
      restoreIssueLog.addIssueDetail(`${vaultTrashEntryRelativePath} → ${restoredVaultEntryRelativePath}`, 'files')
      // Its locks and looks come back with it, at the path it came back to.
      const { restoredVaultEntryLocks, restoredVaultEntryLooks } = takeVaultEntryRestoredFromTrash(
        vaultTrashRecordBeforeRestore,
        vaultTrashEntryRelativePath,
        restoredVaultEntryRelativePath,
      )
      void updateVaultTrashRecord(
        openVault,
        (savedTrashRecord) => takeVaultEntryRestoredFromTrash(savedTrashRecord, vaultTrashEntryRelativePath, restoredVaultEntryRelativePath).vaultTrashRecord,
      )
      if (restoredVaultEntryLocks.length > 0) {
        setWorkspaceState((workspaceState) => ({
          lockedVaultEntryRelativePaths: [
            ...removeVaultEntryLocksInside(workspaceState.lockedVaultEntryRelativePaths, restoredVaultEntryRelativePath),
            ...restoredVaultEntryLocks,
          ],
        }))
        saveLockedVaultEntries()
      }
      if (Object.keys(restoredVaultEntryLooks).length > 0) {
        setWorkspaceState((workspaceState) => ({
          vaultEntryLooks: { ...removeVaultEntryLooksInside(workspaceState.vaultEntryLooks, restoredVaultEntryRelativePath), ...restoredVaultEntryLooks },
        }))
        saveVaultEntryLooks()
      }
      await loadVaultTreeEntriesAfterChange()
      expandParentFoldersOf(restoredVaultEntryRelativePath)
      const restoredIntoFolderRelativePath = getVaultEntryParentFolderRelativePath(restoredVaultEntryRelativePath)
      const restoredVaultEntryTitle = describeVaultEntryForNotice(restoredVaultEntryRelativePath)
      const restoredIntoFolderName = restoredIntoFolderRelativePath === papelizVaultRootFolderRelativePath ? null : getVaultEntryName(restoredIntoFolderRelativePath)
      restoreIssueLog.addIssueStep(`Moved “${getVaultEntryName(restoredVaultEntryRelativePath)}” from the trash to ${restoredIntoFolderName === null ? 'the top' : `“${restoredIntoFolderName}”`}`)
      showWorkspaceIssueNotice(
        describePapelizNoteRestoredNotice(restoredVaultEntryTitle, getVaultEntryName(restoredVaultEntryRelativePath), restoredIntoFolderName, restoreNoticeEntryKind),
        restoreIssueLog,
      )
      return restoredVaultEntryRelativePath
    },

    readVaultNoteAgainAfterChangeHere: async (vaultNoteRelativePath) => {
      const openVault = getWorkspaceState().openVault
      if (openVault !== null) await adoptVaultNoteSavedElsewhere(openVault, vaultNoteRelativePath)
    },

    replaceVaultNoteWithStoppedSaveTyping: async (vaultNoteRelativePath, readStoppedSaveTypingKeepingReplacedNote) => {
      const openVault = getWorkspaceState().openVault
      if (openVault === null) throw new PapelizVaultOperationError('No Vault Open')
      // A locked note isn't changed, and nothing is copied or written for it.
      const refuseLockedVaultNote = () => {
        const workspaceState = getWorkspaceState()
        const vaultNoteEditingLock = findVaultNoteEditingLock(workspaceState.isWholeVaultEditingLocked, workspaceState.lockedVaultEntryRelativePaths, vaultNoteRelativePath)
        if (vaultNoteEditingLock?.vaultNoteEditingLockKind === 'hidden-folder') throw new PapelizVaultOperationError('Hidden Folder')
        if (vaultNoteEditingLock?.vaultNoteEditingLockKind === 'whole-vault') throw new PapelizVaultOperationError('All Notes Locked')
        if (vaultNoteEditingLock?.vaultNoteEditingLockKind === 'vault-entry') {
          throw new PapelizVaultOperationError(vaultNoteEditingLock.lockingVaultEntryRelativePath === vaultNoteRelativePath ? 'Note Locked' : 'Folder Locked')
        }
      }
      refuseLockedVaultNote()
      // The note's own typing reaches the disk first, through its own save (after any save already running), and must
      // get there: a save that fails or meets a clash stops this, with nothing changed.
      const loadedVaultNoteAtStart = getWorkspaceState().loadedVaultNotesByRelativePath[vaultNoteRelativePath]
      const loadedNoteSessionId = loadedVaultNoteAtStart?.noteLoadState === 'loaded' ? loadedVaultNoteAtStart.loadedNoteSessionId : null
      const readLoadedVaultNoteForSession = (sessionId: number) => {
        const sessionVaultNoteRelativePath = findVaultNoteRelativePathForSession(getWorkspaceState().loadedVaultNotesByRelativePath, sessionId)
        return sessionVaultNoteRelativePath === null ? undefined : getWorkspaceState().loadedVaultNotesByRelativePath[sessionVaultNoteRelativePath]
      }
      if (loadedNoteSessionId !== null) {
        await saveLoadedVaultNote(loadedNoteSessionId)
        const savedVaultNote = readLoadedVaultNoteForSession(loadedNoteSessionId)
        // A save held by a clash waits until the clash is settled, so trying again alone can't help: it says so, in the
        // words of the clash's kind.
        const vaultNoteSaveConflictCode = readVaultNoteSaveConflictCode(loadedNoteSessionId)
        if (vaultNoteSaveConflictCode !== null) throw new PapelizVaultOperationError(vaultNoteSaveConflictCode)
        if (savedVaultNote?.noteSaveState === 'save-conflict') throw new PapelizVaultOperationError('Changed Elsewhere Too')
        if (
          savedVaultNote === undefined ||
          savedVaultNote.noteSaveState !== 'saved' ||
          savedVaultNote.draftVaultNoteText !== savedVaultNote.savedVaultNoteText ||
          getWorkspaceState().vaultNoteSaveConflictsByLoadedNoteSessionId[loadedNoteSessionId] !== undefined
        ) {
          throw new PapelizVaultOperationError(savedVaultNote?.noteSaveErrorMessage ?? 'Not Saved')
        }
      }
      // Then, in the vault's own order, so no save runs in between: the caller judges the note as saved, keeps it
      // (copies it to the trash) and gives the stopped save's typing, which is written; only then does the editor show it.
      await runVaultOperationInOrder(async () => {
        if (getWorkspaceState().openVault !== openVault) throw new PapelizVaultOperationError('No Vault Open')
        refuseLockedVaultNote()
        const savedVaultNoteTextBeforeReplace = loadedNoteSessionId === null ? null : (readLoadedVaultNoteForSession(loadedNoteSessionId)?.savedVaultNoteText ?? null)
        const stoppedSaveVaultNoteText = await readStoppedSaveTypingKeepingReplacedNote()
        await openVault.papelizVaultAdapter.writeVaultNoteText(vaultNoteRelativePath, stoppedSaveVaultNoteText)
        notePapelizOwnNoteSave(openVault.papelizVaultId, vaultNoteRelativePath, stoppedSaveVaultNoteText)
        announceVaultChangeHere([vaultNoteRelativePath])
        reportPapelizSyncVaultFileSaved(openVault.papelizVaultId, vaultNoteRelativePath)
        if (loadedNoteSessionId === null || savedVaultNoteTextBeforeReplace === null) return
        let needsAnotherSave = false
        updateLoadedVaultNoteForSession(loadedNoteSessionId, (note) => {
          // Typed on meanwhile: that typing is folded onto the stopped save's text, or kept as it is when the two clash.
          let nextDraftVaultNoteText = stoppedSaveVaultNoteText
          if (note.draftVaultNoteText !== savedVaultNoteTextBeforeReplace) {
            const typedOnMergeResult = mergePapelizVaultNoteText(savedVaultNoteTextBeforeReplace, stoppedSaveVaultNoteText, note.draftVaultNoteText)
            nextDraftVaultNoteText = typedOnMergeResult.mergeOutcome === 'clean' ? typedOnMergeResult.mergedVaultNoteText : note.draftVaultNoteText
          }
          needsAnotherSave = nextDraftVaultNoteText !== stoppedSaveVaultNoteText
          return {
            ...note,
            savedVaultNoteText: stoppedSaveVaultNoteText,
            draftVaultNoteText: nextDraftVaultNoteText,
            noteSaveState: needsAnotherSave ? 'unsaved' : 'saved',
            noteSaveErrorMessage: null,
          }
        })
        if (needsAnotherSave) scheduleAutosave(loadedNoteSessionId)
      })
    },

    writeVaultNoteTextFromAssistant: async (
      vaultNoteRelativePath,
      newVaultNoteText,
      assistantVaultNoteWritePurpose = 'accepted-change',
      expectedPapelizVaultId,
    ) => {
      await applyVaultNoteWriteFromAssistant({
        vaultNoteRelativePath,
        computeNextVaultNoteText: () => newVaultNoteText,
        shouldReadCurrentDiskTextForClosedNote: false,
        assistantVaultNoteWritePurpose,
        expectedPapelizVaultId,
      })
    },

    editVaultNoteTextFromAssistant: async (vaultNoteRelativePath, computeEditedVaultNoteText, expectedPapelizVaultId) => {
      await applyVaultNoteWriteFromAssistant({
        vaultNoteRelativePath,
        computeNextVaultNoteText: computeEditedVaultNoteText,
        shouldReadCurrentDiskTextForClosedNote: true,
        assistantVaultNoteWritePurpose: 'accepted-change',
        expectedPapelizVaultId,
      })
    },

    createVaultNoteFromAssistant: async (vaultNoteRelativePath, vaultNoteText, assistantVaultNoteWritePurpose = 'accepted-change', expectedPapelizVaultId) => {
      const openVault = getWorkspaceState().openVault
      if (openVault === null) throw new PapelizVaultOperationError('No Vault Open')
      if (expectedPapelizVaultId !== undefined && openVault.papelizVaultId !== expectedPapelizVaultId) {
        throw new PapelizVaultOperationError('This proposal belongs to another vault.')
      }
      assertAssistantMayWriteVaultNote(vaultNoteRelativePath, assistantVaultNoteWritePurpose)
      await createVaultNoteWithItsFolders(openVault, vaultNoteRelativePath, vaultNoteText)
    },

    createChatAttachmentFileFromAssistant: async (preferredAttachmentFileName, attachmentFileBlob) => {
      const openVault = getWorkspaceState().openVault
      if (openVault === null) throw new PapelizVaultOperationError('No Vault Open')
      const attachmentsFolderRelativePath = `${papelizVaultChatSessionFolderName}/attachments`
      const assertChatAttachmentsWritable = () => {
        const workspaceState = getWorkspaceState()
        const currentOpenVault = workspaceState.openVault
        if (currentOpenVault !== openVault) throw new PapelizVaultOperationError('No Vault Open')
        const attachmentEditingLock = findVaultNoteEditingLock(
          workspaceState.isWholeVaultEditingLocked,
          workspaceState.lockedVaultEntryRelativePaths,
          attachmentsFolderRelativePath,
          currentOpenVault.papelizVaultAdapter.papelizVaultKind === 'single-file-read-only',
        )
        if (attachmentEditingLock !== null) {
          throw new PapelizVaultOperationError(describePapelizVaultNoteEditingLockFailureCode(attachmentEditingLock, attachmentsFolderRelativePath))
        }
      }
      assertChatAttachmentsWritable()
      const { attachmentBaseName, attachmentExtension } = sanitizePapelizChatAttachmentFileName(preferredAttachmentFileName)
      let attachmentFileRelativePath = ''
      await runVaultOperationInOrder(async () => {
        assertChatAttachmentsWritable()
        await createMissingVaultFolders(openVault, attachmentsFolderRelativePath)
        const takenAttachmentNames = new Set(
          (await openVault.papelizVaultAdapter.listVaultTreeEntries({ isEveryHiddenVaultEntryListed: true }))
            .map((vaultTreeEntry) => vaultTreeEntry.vaultEntryRelativePath.toLowerCase()),
        )
        const attachmentFileName = pickFreeVaultEntryName(attachmentBaseName, attachmentExtension, (candidateAttachmentFileName) =>
          takenAttachmentNames.has(`${attachmentsFolderRelativePath}/${candidateAttachmentFileName}`.toLowerCase()),
        )
        attachmentFileRelativePath = `${attachmentsFolderRelativePath}/${attachmentFileName}`
        await openVault.papelizVaultAdapter.createVaultAttachmentFile(attachmentFileRelativePath, attachmentFileBlob)
        reportPapelizSyncVaultFileSaved(openVault.papelizVaultId, attachmentFileRelativePath)
      }, openVault.papelizVaultAdapter)
      // The folders it made show in the list, so the next save finds them there.
      if (getWorkspaceState().openVault === openVault) await loadVaultTreeEntriesAfterChange()
      return attachmentFileRelativePath
    },

    writePapelizVaultSettingsFileFromAssistant: (papelizVaultAdapter, papelizVaultSettingsFileName, papelizVaultSettingsFileText) => {
      const writtenOpenVault = findOpenVaultWithAdapter(papelizVaultAdapter)
      const vaultSettingsFileWrite = runVaultOperationInOrder(async () => {
        await papelizVaultAdapter.writePapelizVaultSettingsFile(papelizVaultSettingsFileName, papelizVaultSettingsFileText)
        if (writtenOpenVault !== null) {
          reportPapelizSyncVaultFileSaved(writtenOpenVault.papelizVaultId, `${papelizVaultSettingsFolderName}/${papelizVaultSettingsFileName}`)
        }
      }, papelizVaultAdapter)
      papelizVaultSettingsFileWrites = papelizVaultSettingsFileWrites.then(() => vaultSettingsFileWrite.catch(() => undefined))
      return vaultSettingsFileWrite
    },

    moveVaultEntryFromAssistant: async (papelizVaultAdapter, vaultEntryKind, fromVaultEntryRelativePath, toVaultEntryRelativePath) => {
      const movingOpenVault = findOpenVaultWithAdapter(papelizVaultAdapter)
      if (movingOpenVault === null) {
        const renameOutsideOpenVault = () => papelizVaultAdapter.renameVaultEntry(fromVaultEntryRelativePath, toVaultEntryRelativePath)
        await (papelizVaultAdapter.runVaultChangeExclusively === undefined
          ? renameOutsideOpenVault()
          : papelizVaultAdapter.runVaultChangeExclusively(renameOutsideOpenVault))
        return
      }
      await runVaultOperationInOrder(async () => {
        const ownNoteSavesBeforeRename = await readPapelizOwnNoteSavesBeforeRename(movingOpenVault.papelizVaultId, papelizVaultAdapter, fromVaultEntryRelativePath)
        await papelizVaultAdapter.renameVaultEntry(fromVaultEntryRelativePath, toVaultEntryRelativePath)
        // Papeliz's own saves of the notes it carries go along, whether or not Sync carries the path.
        await carryPapelizOwnNoteSavesAfterRename(ownNoteSavesBeforeRename, toVaultEntryRelativePath).catch(() => undefined)
        if (isOpenVaultRememberedInBrowserDatabase(movingOpenVault)) {
          await carryPapelizNoteRecoveryDraftsThroughMove(
            movingOpenVault.papelizVaultId,
            fromVaultEntryRelativePath,
            toVaultEntryRelativePath,
            noteRecoveryDraftStorage,
          ).catch(() => undefined)
        }
        if (isVaultFileRelativePathSyncable(fromVaultEntryRelativePath)) {
          reportPapelizSyncVaultEntryRenamed(movingOpenVault.papelizVaultId, fromVaultEntryRelativePath, toVaultEntryRelativePath)
          return
        }
        // Sync never carried where it was (the earlier `.chatsession/`), so what arrives is new to it.
        if (vaultEntryKind !== 'folder') reportPapelizSyncVaultFileSaved(movingOpenVault.papelizVaultId, toVaultEntryRelativePath)
        else reportPapelizSyncVaultFolderCopied(movingOpenVault.papelizVaultId, papelizVaultAdapter, toVaultEntryRelativePath)
      }, papelizVaultAdapter)
    },

    setVaultEntryLook: (vaultEntryRelativePath, vaultEntryLook) => {
      setWorkspaceState((workspaceState) => ({ vaultEntryLooks: setPapelizVaultEntryLook(workspaceState.vaultEntryLooks, vaultEntryRelativePath, vaultEntryLook) }))
      saveVaultEntryLooks()
    },

    moveVaultEntriesToTrashFromAssistant: async (vaultEntryRelativePaths, expectedPapelizVaultId) => {
      const openVault = getWorkspaceState().openVault
      if (openVault === null) throw new PapelizVaultOperationError('No Vault Open')
      if (expectedPapelizVaultId !== undefined && openVault.papelizVaultId !== expectedPapelizVaultId) {
        throw new PapelizVaultOperationError('This proposal belongs to another vault.')
      }
      const assistantTrashIssueLog = startPapelizWorkspaceIssueLog('assistant')
      assistantTrashIssueLog.addIssueStep(`The Assistant asked to move ${vaultEntryRelativePaths.length === 1 ? 'a note' : `${vaultEntryRelativePaths.length} notes and folders`} to the trash`)
      for (const vaultEntryRelativePath of vaultEntryRelativePaths) {
        await saveVaultNotesInside(vaultEntryRelativePath)
      }
      let didTrashAnyEntry = false
      try {
        await runVaultOperationInOrder(async () => {
          const currentWorkspaceState = getWorkspaceState()
          if (currentWorkspaceState.openVault !== openVault) throw new PapelizVaultOperationError('No Vault Open')
          if (expectedPapelizVaultId !== undefined && currentWorkspaceState.openVault.papelizVaultId !== expectedPapelizVaultId) {
            throw new PapelizVaultOperationError('This proposal belongs to another vault.')
          }
          const isOpenVaultSingleFileReadOnly = openVault.papelizVaultAdapter.papelizVaultKind === 'single-file-read-only'
          // Validate every target entry before moving the first one so multi-entry trash fails cleanly without partial moves.
          for (const vaultEntryRelativePath of vaultEntryRelativePaths) {
            if (isOpenVaultSingleFileReadOnly) throw new PapelizVaultOperationError('Read Only File')
            if (isVaultEntryPathInSavedChatSessionFolder(vaultEntryRelativePath)) {
              throw new PapelizVaultOperationError('Saved chats cannot be moved to the trash.')
            }
            const vaultEntryEditingLock = findVaultNoteEditingLock(
              currentWorkspaceState.isWholeVaultEditingLocked,
              currentWorkspaceState.lockedVaultEntryRelativePaths,
              vaultEntryRelativePath,
              isOpenVaultSingleFileReadOnly,
            )
            if (vaultEntryEditingLock !== null) {
              throw new PapelizVaultOperationError(describePapelizVaultNoteEditingLockFailureCode(vaultEntryEditingLock, vaultEntryRelativePath))
            }
            if (
              currentWorkspaceState.lockedVaultEntryRelativePaths.some((lockedVaultEntryRelativePath) =>
                isVaultRelativePathInsideFolder(lockedVaultEntryRelativePath, vaultEntryRelativePath),
              )
            ) {
              throw new PapelizVaultOperationError('A note inside this folder is locked. Unlock it, then try again.')
            }
            const unsavedVaultNoteCodeInTurn = readUnsavedVaultNoteCodeInside(vaultEntryRelativePath)
            if (unsavedVaultNoteCodeInTurn !== null) throw new PapelizVaultOperationError(unsavedVaultNoteCodeInTurn)
          }

          for (const vaultEntryRelativePath of vaultEntryRelativePaths) {
            const assistantTrashRelativePath = await openVault.papelizVaultAdapter.moveVaultEntryToTrash(vaultEntryRelativePath)
            didTrashAnyEntry = true
            reportPapelizSyncVaultEntryMovedToTrash(openVault.papelizVaultId, vaultEntryRelativePath, assistantTrashRelativePath)
            const { lockedVaultEntryRelativePaths: lockedPathsWhenTrashed, vaultEntryLooks: looksWhenTrashed } = getWorkspaceState()
            void updateVaultTrashRecord(openVault, (vaultTrashRecord) =>
              recordVaultEntryMovedToTrash(vaultTrashRecord, vaultEntryRelativePath, assistantTrashRelativePath, lockedPathsWhenTrashed, looksWhenTrashed),
            )
            closeTabsInside(vaultEntryRelativePath)
            if (isPapelizVaultKeptBeyondThisTab(openVault.papelizVaultAdapter.papelizVaultKind)) {
              await deletePapelizNoteRecoveryDraftsInside(openVault.papelizVaultId, vaultEntryRelativePath, noteRecoveryDraftStorage).catch(() => undefined)
            }
            const copiedVaultEntryBeforeTrash = getWorkspaceState().copiedVaultEntry
            if (copiedVaultEntryBeforeTrash !== null && isVaultRelativePathInsideFolder(copiedVaultEntryBeforeTrash.vaultEntryRelativePath, vaultEntryRelativePath)) {
              setWorkspaceState({ copiedVaultEntry: null })
            }
            const lockedPathsBeforeTrash = getWorkspaceState().lockedVaultEntryRelativePaths
            const lockedPathsAfterTrash = removeVaultEntryLocksInside(lockedPathsBeforeTrash, vaultEntryRelativePath)
            if (lockedPathsAfterTrash.length !== lockedPathsBeforeTrash.length) {
              setWorkspaceState({ lockedVaultEntryRelativePaths: lockedPathsAfterTrash })
              saveLockedVaultEntries()
            }
            const looksBeforeTrash = getWorkspaceState().vaultEntryLooks
            const looksAfterTrash = removeVaultEntryLooksInside(looksBeforeTrash, vaultEntryRelativePath)
            if (Object.keys(looksAfterTrash).length !== Object.keys(looksBeforeTrash).length) {
              setWorkspaceState({ vaultEntryLooks: looksAfterTrash })
              saveVaultEntryLooks()
            }
            assistantTrashIssueLog.addIssueDetail(`${vaultEntryRelativePath} → ${assistantTrashRelativePath}`, 'files')
          }
        }, openVault.papelizVaultAdapter)
      } finally {
        if (didTrashAnyEntry && getWorkspaceState().openVault === openVault) await loadVaultTreeEntriesAfterChange()
      }
      assistantTrashIssueLog.addIssueStep('Moved them to this vault’s trash')
      const trashedNoteCount = vaultEntryRelativePaths.filter(isVaultNoteFileName).length
      const trashedFolderCount = vaultEntryRelativePaths.length - trashedNoteCount
      const describeTrashedCount = (trashedCount: number, singularWord: string) => `${trashedCount} ${singularWord}${trashedCount === 1 ? '' : 's'}`
      showWorkspaceIssueNotice(
        vaultEntryRelativePaths.length === 1
          ? describePapelizNoteTrashedNotice(getVaultEntryName(vaultEntryRelativePaths[0] ?? ''), describeVaultEntryKindForFailure(vaultEntryRelativePaths[0] ?? ''))
          : describePapelizNotesTrashedNotice(
              [trashedNoteCount > 0 ? describeTrashedCount(trashedNoteCount, 'note') : '', trashedFolderCount > 0 ? describeTrashedCount(trashedFolderCount, 'folder') : '']
                .filter((countWords) => countWords.length > 0)
                .join(' and '),
            ),
        assistantTrashIssueLog,
      )
    },

    setNoteViewMode: (noteViewMode) => setWorkspaceState({ noteViewMode }),
    // The switch's shortcut does nothing while a text file, which has only MD Code, is in front.
    toggleNoteViewMode: () =>
      setWorkspaceState((workspaceState) =>
        selectIsVaultTextFileTabInFront(workspaceState) ? {} : { noteViewMode: workspaceState.noteViewMode === 'md-code' ? 'md-view' : 'md-code' },
      ),
    importIntoNewVaultFolder: async (vaultFolderImportPlan, vaultFolderImportOptions = {}) => {
      const openVault = getWorkspaceState().openVault
      const importFailure = (failureHeadline: string, importError: unknown): PapelizVaultFolderImportResult => ({
        vaultFolderImportOutcome: 'failed',
        vaultFolderImportFailureMessage: describePapelizFailureMessage(failureHeadline, importError, { failedEntryKind: 'folder' }),
      })
      const failureHeadline = `Couldn’t import into “${vaultFolderImportPlan.suggestedVaultFolderName}”`
      if (openVault === null) return importFailure(failureHeadline, new PapelizVaultOperationError('No Vault Open'))
      if (openVault.papelizVaultAdapter.papelizVaultKind === 'browser-vault-in-opfs') {
        // The eye previewer's made-up browser vault measures the stand-in's storage, never the browser's.
        const browserVaultPreviewStandIn = readPapelizBrowserVaultPreviewStandIn()
        const browserStorageEstimate =
          browserVaultPreviewStandIn !== null ? browserVaultPreviewStandIn.readStandInBrowserStorageState().browserStorageEstimate : await readPapelizBrowserStorageEstimate()
        if (
          browserStorageEstimate !== null &&
          browserStorageEstimate.browserStorageQuotaByteCount - browserStorageEstimate.browserStorageUsedByteCount < vaultFolderImportPlan.importTotalByteCount
        ) {
          return importFailure(failureHeadline, new PapelizVaultOperationError('Not Enough Browser Storage'))
        }
      }
      let importedFileCount = 0
      let importedVaultFolderName: string
      try {
        importedVaultFolderName = await runVaultOperationInOrder(() =>
          openVault.papelizVaultAdapter.importVaultFilesIntoNewFolder(vaultFolderImportPlan.suggestedVaultFolderName, vaultFolderImportPlan.vaultFolderImportFiles, {
            onBrowserVaultImportProgress: (writtenFileCount, importFileCount) => {
              importedFileCount = writtenFileCount
              vaultFolderImportOptions.onVaultFolderImportProgress?.(writtenFileCount, importFileCount)
            },
          }),
        )
      } catch (vaultFolderImportError) {
        await loadVaultTreeEntriesAfterChange()
        const importFailureResult = importFailure(failureHeadline, vaultFolderImportError)
        if (importFailureResult.vaultFolderImportOutcome === 'failed' && importedFileCount > 0) {
          importFailureResult.vaultFolderImportFailureMessage += ` The ${importedFileCount === 1 ? 'file' : `${importedFileCount} files`} written so far stay in its folder.`
        }
        return importFailureResult
      }
      reportPapelizSyncVaultFolderCopied(openVault.papelizVaultId, openVault.papelizVaultAdapter, importedVaultFolderName)
      const { importedTemplateFolderSource } = vaultFolderImportOptions
      if (importedTemplateFolderSource !== undefined) {
        // Read after every earlier write of Papeliz's own files, then written in their order.
        const importedTemplateFoldersFileText = await papelizVaultSettingsFileWrites
          .then(() => openVault.papelizVaultAdapter.readPapelizVaultSettingsFile(papelizImportedTemplateFoldersFileName))
          .catch(() => null)
        writePapelizVaultSettingsFileInOrder(
          papelizImportedTemplateFoldersFileName,
          addPapelizImportedTemplateFolder(importedTemplateFoldersFileText, {
            ...importedTemplateFolderSource,
            importedTemplateFolderRelativePath: importedVaultFolderName,
            templateFolderImportedAt: new Date().toISOString(),
          }),
          'where the template’s folder came from',
        )
      }
      await loadVaultTreeEntriesAfterChange()
      const { vaultTreeEntries, vaultEntryOrder } = getWorkspaceState()
      if (vaultEntryOrder[papelizVaultRootFolderRelativePath] !== undefined) {
        setVaultFolderEntryOrder(
          papelizVaultRootFolderRelativePath,
          placeVaultEntryName(listVaultFolderEntryNamesInOrder(vaultTreeEntries, papelizVaultRootFolderRelativePath, vaultEntryOrder), importedVaultFolderName, {
            vaultEntryPlacementKind: 'last',
          }),
        )
      }
      getWorkspaceState().revealVaultEntryInFileList(importedVaultFolderName, 'folder')
      return {
        vaultFolderImportOutcome: 'imported',
        importedVaultFolderRelativePath: importedVaultFolderName,
        importedFileCount: vaultFolderImportPlan.importFileCount,
      }
    },

    duplicateVaultEntry: async (vaultEntryRelativePath) => {
      const duplicatedVaultEntry = getWorkspaceState().vaultTreeEntries.find((vaultTreeEntry) => vaultTreeEntry.vaultEntryRelativePath === vaultEntryRelativePath)
      if (duplicatedVaultEntry === undefined) return
      await copyVaultEntryIntoFolder(duplicatedVaultEntry, getVaultEntryParentFolderRelativePath(vaultEntryRelativePath), 'always-add-copy')
    },

    copyVaultEntryForPaste: (copiedVaultEntry) => {
      setWorkspaceState({ copiedVaultEntry })
      const copiedIssueLog = startPapelizWorkspaceIssueLog('notes')
      copiedIssueLog.addIssueStep(`Asked to copy “${describeVaultEntryForNotice(copiedVaultEntry.vaultEntryRelativePath)}”`)
      copiedIssueLog.addIssueDetail(copiedVaultEntry.vaultEntryRelativePath, 'files')
      copiedIssueLog.addIssueStep('Ready to paste')
      showWorkspaceIssueNotice(
        describePapelizNoteCopiedNotice(describeVaultEntryForNotice(copiedVaultEntry.vaultEntryRelativePath), describeVaultEntryKindForFailure(copiedVaultEntry.vaultEntryRelativePath)),
        copiedIssueLog,
      )
    },

    pasteCopiedVaultEntry: async (targetVaultFolderRelativePath) => {
      const { copiedVaultEntry, vaultTreeEntries } = getWorkspaceState()
      if (copiedVaultEntry === null) return
      if (!vaultTreeEntries.some((vaultTreeEntry) => vaultTreeEntry.vaultEntryRelativePath === copiedVaultEntry.vaultEntryRelativePath)) {
        setWorkspaceState({ copiedVaultEntry: null })
        const pasteIssueLog = startPapelizWorkspaceIssueLog('notes')
        const pasteFailureReason = readPapelizWorkspaceNoticeFailureReason('File Not Found')
        pasteIssueLog.addIssueStep(`Asked to paste “${describeVaultEntryForNotice(copiedVaultEntry.vaultEntryRelativePath)}”`)
        pasteIssueLog.addIssueDetail(copiedVaultEntry.vaultEntryRelativePath, 'files')
        pasteIssueLog.addIssueStep('The copied file is no longer there', 'error')
        pasteIssueLog.addIssueFailure(pasteFailureReason.issueFailureCode, pasteFailureReason.issueFailureMessage)
        showWorkspaceIssueNotice(
          describePapelizNotePasteFailedNotice(describeVaultEntryForNotice(copiedVaultEntry.vaultEntryRelativePath), pasteFailureReason, describeVaultEntryKindForFailure(copiedVaultEntry.vaultEntryRelativePath)),
          pasteIssueLog,
        )
        return
      }
      await copyVaultEntryIntoFolder(copiedVaultEntry, targetVaultFolderRelativePath, 'add-copy-when-taken')
    },

    setWholeVaultEditingLocked: (isWholeVaultEditingLocked) => {
      setWorkspaceState({ isWholeVaultEditingLocked })
      saveLockedVaultEntries()
    },
    setHiddenVaultEntriesShown: (areHiddenVaultEntriesShown) => {
      setWorkspaceState({ areHiddenVaultEntriesShown })
      void writePapelizUserSetting(papelizHiddenVaultEntriesShownSettingName, areHiddenVaultEntriesShown).catch(() => undefined)
      void loadVaultTreeEntries()
    },
    setVaultEntryEditingLocked: (vaultEntryRelativePath, isVaultEntryEditingLocked) => {
      setWorkspaceState((workspaceState) => ({
        lockedVaultEntryRelativePaths: isVaultEntryEditingLocked
          ? [...workspaceState.lockedVaultEntryRelativePaths.filter((lockedPath) => lockedPath !== vaultEntryRelativePath), vaultEntryRelativePath]
          : workspaceState.lockedVaultEntryRelativePaths.filter((lockedPath) => lockedPath !== vaultEntryRelativePath),
      }))
      saveLockedVaultEntries()
    },
    revealVaultEntryInFileList: (vaultEntryRelativePath, vaultEntryKind) => {
      expandParentFoldersOf(vaultEntryRelativePath)
      getWorkspaceState().setExplorerPanelOpen(true)
      setWorkspaceState((workspaceState) => ({
        expandedVaultFolderRelativePaths:
          vaultEntryKind === 'folder'
            ? { ...workspaceState.expandedVaultFolderRelativePaths, [vaultEntryRelativePath]: true }
            : workspaceState.expandedVaultFolderRelativePaths,
      }))
    },

    toggleVaultFolderExpanded: (vaultFolderRelativePath) =>
      setWorkspaceState((workspaceState) => {
        const expandedVaultFolderRelativePaths = { ...workspaceState.expandedVaultFolderRelativePaths }
        if (expandedVaultFolderRelativePaths[vaultFolderRelativePath]) delete expandedVaultFolderRelativePaths[vaultFolderRelativePath]
        else expandedVaultFolderRelativePaths[vaultFolderRelativePath] = true
        return { expandedVaultFolderRelativePaths }
      }),
    startRenamingVaultEntry: (vaultEntryRelativePath) =>
      setWorkspaceState({ vaultEntryBeingRenamedRelativePath: vaultEntryRelativePath, newVaultNoteBeingNamedRelativePath: null }),
    stopRenamingVaultEntry: () => setWorkspaceState({ vaultEntryBeingRenamedRelativePath: null, newVaultNoteBeingNamedRelativePath: null }),
    cancelRenamingVaultEntry: async () => {
      const { openVault, vaultEntryBeingRenamedRelativePath, newVaultNoteBeingNamedRelativePath } = getWorkspaceState()
      setWorkspaceState({ vaultEntryBeingRenamedRelativePath: null, newVaultNoteBeingNamedRelativePath: null })
      const takeBackEmptyNewVaultNote = openVault?.papelizVaultAdapter.takeBackEmptyNewVaultNote?.bind(openVault.papelizVaultAdapter)
      if (takeBackEmptyNewVaultNote === undefined || newVaultNoteBeingNamedRelativePath === null || vaultEntryBeingRenamedRelativePath !== newVaultNoteBeingNamedRelativePath) {
        return false
      }
      // Written in meanwhile: it stays. Papeliz never removes a note with anything in it.
      const loadedNewVaultNote = getWorkspaceState().loadedVaultNotesByRelativePath[newVaultNoteBeingNamedRelativePath]
      if (loadedNewVaultNote !== undefined && (loadedNewVaultNote.noteLoadState !== 'loaded' || loadedNewVaultNote.draftVaultNoteText.length > 0)) return false
      await getWorkspaceState().closeVaultNoteTab(newVaultNoteBeingNamedRelativePath)
      if (getWorkspaceState().openNoteTabRelativePaths.includes(newVaultNoteBeingNamedRelativePath)) return false
      // The adapter checks again that the file is empty, and keeps it otherwise. Sync forgets a new
      // file that is gone before it goes up.
      const isNewVaultNoteTakenBack = await runVaultOperationInOrder(() => takeBackEmptyNewVaultNote(newVaultNoteBeingNamedRelativePath)).catch(() => false)
      await loadVaultTreeEntriesAfterChange()
      return isNewVaultNoteTakenBack
    },
    setOpenVaultDisplayName: (papelizVaultDisplayName) =>
      setWorkspaceState((workspaceState) => (workspaceState.openVault === null ? {} : { openVault: { ...workspaceState.openVault, papelizVaultDisplayName } })),
    setExplorerPanelOpen: (isExplorerPanelOpen) =>
      setWorkspaceState((workspaceState) =>
        isExplorerPanelOpen
          ? {
              isExplorerPanelOpen,
              isAssistantPanelOpen: workspaceState.isAssistantPanelOpen && doWorkspaceSidePanelsFitBesideNote(),
              lastOpenedWorkspaceSidePanel: 'explorer',
              isExplorerPanelClosedForAssistant: false,
            }
          : { isExplorerPanelOpen, isExplorerPanelClosedForAssistant: false },
      ),
    setAssistantPanelOpen: (isAssistantPanelOpen) =>
      setWorkspaceState((workspaceState) => {
        if (!isAssistantPanelOpen) {
          return {
            isAssistantPanelOpen,
            isExplorerPanelOpen: workspaceState.isExplorerPanelOpen || (workspaceState.isExplorerPanelClosedForAssistant && isWideScreenForPapelizWorkspace()),
            isExplorerPanelClosedForAssistant: false,
          }
        }
        const doesExplorerPanelStayOpen = workspaceState.isExplorerPanelOpen && doWorkspaceSidePanelsFitBesideNote()
        return {
          isAssistantPanelOpen,
          isExplorerPanelOpen: doesExplorerPanelStayOpen,
          lastOpenedWorkspaceSidePanel: 'assistant',
          isExplorerPanelClosedForAssistant:
            workspaceState.isExplorerPanelClosedForAssistant || (workspaceState.isExplorerPanelOpen && !doesExplorerPanelStayOpen && isWideScreenForPapelizWorkspace()),
        }
      }),
    fitWorkspaceSidePanelsToWindow: (keptWorkspaceSidePanel) => {
      const workspaceState = getWorkspaceState()
      if (!workspaceState.isExplorerPanelOpen || !workspaceState.isAssistantPanelOpen || doWorkspaceSidePanelsFitBesideNote()) return
      const stayingWorkspaceSidePanel = keptWorkspaceSidePanel ?? workspaceState.lastOpenedWorkspaceSidePanel
      setWorkspaceState(
        stayingWorkspaceSidePanel === 'assistant'
          ? { isExplorerPanelOpen: false, isExplorerPanelClosedForAssistant: isWideScreenForPapelizWorkspace() }
          : { isAssistantPanelOpen: false },
      )
    },
    setFocusModeOn: (isFocusModeOn) => setWorkspaceState({ isFocusModeOn }),
    setVaultCloseConfirmationShown: (isVaultCloseConfirmationShown) => {
      if (!isVaultCloseConfirmationShown) {
        setWorkspaceState({ isVaultCloseConfirmationShown: false })
        return
      }
      // Close Vault, Close File and the phone's vault name all come here: each asks about unsaved notes first. Close
      // Anyway closes at once, since its window has already said what closing does.
      void getWorkspaceState().askBeforeVaultClose('close-vault', {
        continueVaultClose: () => setWorkspaceState({ isVaultCloseConfirmationShown: true }),
        closeVaultAnyway: () => getWorkspaceState().closeVaultInWorkspace(),
      })
    },

    moveVaultEntryUpOrDown: (vaultEntryRelativePath, vaultEntryMoveDirection) => {
      const { vaultTreeEntries, vaultEntryOrder } = getWorkspaceState()
      const vaultFolderRelativePath = getVaultEntryParentFolderRelativePath(vaultEntryRelativePath)
      const shownVaultEntryNames = listVaultFolderEntryNamesInOrder(vaultTreeEntries, vaultFolderRelativePath, vaultEntryOrder)
      const vaultEntryIndex = shownVaultEntryNames.indexOf(getVaultEntryName(vaultEntryRelativePath))
      const neighbourIndex = vaultEntryMoveDirection === 'up' ? vaultEntryIndex - 1 : vaultEntryIndex + 1
      if (vaultEntryIndex === -1 || neighbourIndex < 0 || neighbourIndex >= shownVaultEntryNames.length) return
      const reorderedVaultEntryNames = [...shownVaultEntryNames]
      reorderedVaultEntryNames[vaultEntryIndex] = shownVaultEntryNames[neighbourIndex] ?? ''
      reorderedVaultEntryNames[neighbourIndex] = shownVaultEntryNames[vaultEntryIndex] ?? ''
      setVaultFolderEntryOrder(vaultFolderRelativePath, reorderedVaultEntryNames)
    },
    showWorkspaceNotice,
    showWorkspaceIssueNotice,
    recordWorkspaceWaitingIssue,
    dismissWorkspaceNotice: (workspaceNoticeId) =>
      setWorkspaceState((workspaceState) => ({ workspaceNotices: workspaceState.workspaceNotices.filter((shownNotice) => shownNotice.workspaceNoticeId !== workspaceNoticeId) })),
    showAssistantProposalPreview: (assistantProposalPreview) => setWorkspaceState({ assistantProposalPreview }),
    closeAssistantProposalPreview: () => setWorkspaceState({ assistantProposalPreview: null }),

    resolveVaultNoteSaveConflict: async (loadedNoteSessionId, mergeChoicesByConflictId) => {
      const vaultNoteSaveConflict = getWorkspaceState().vaultNoteSaveConflictsByLoadedNoteSessionId[loadedNoteSessionId]
      if (vaultNoteSaveConflict?.vaultNoteSaveConflictKind !== 'same-lines-changed') return
      const settledVaultNoteRelativePath = findVaultNoteRelativePathForSession(getWorkspaceState().loadedVaultNotesByRelativePath, loadedNoteSessionId)
      const loadedVaultNoteAtSettle = settledVaultNoteRelativePath === null ? undefined : getWorkspaceState().loadedVaultNotesByRelativePath[settledVaultNoteRelativePath]
      if (settledVaultNoteRelativePath === null || loadedVaultNoteAtSettle === undefined) return
      // The settled text, then the typing done since the clash was shown laid onto it. Typing on other lines is merged
      // in. Typing that changed the lines that clashed asks again: the clash is shown anew, with that typing as this
      // tab's side, unless it now merges cleanly with the version saved elsewhere.
      let settledDraftVaultNoteText = resolvePapelizVaultNoteMerge(vaultNoteSaveConflict.vaultNoteMergeResult, mergeChoicesByConflictId)
      if (loadedVaultNoteAtSettle.draftVaultNoteText !== vaultNoteSaveConflict.myVaultNoteText) {
        const typedSinceClashMergeResult = mergePapelizVaultNoteText(vaultNoteSaveConflict.myVaultNoteText, settledDraftVaultNoteText, loadedVaultNoteAtSettle.draftVaultNoteText)
        if (typedSinceClashMergeResult.mergeOutcome === 'clean') {
          settledDraftVaultNoteText = typedSinceClashMergeResult.mergedVaultNoteText
        } else {
          const askedAgainMergeResult = mergePapelizVaultNoteText(
            vaultNoteSaveConflict.baseVaultNoteText,
            vaultNoteSaveConflict.savedElsewhereVaultNoteText,
            loadedVaultNoteAtSettle.draftVaultNoteText,
          )
          if (askedAgainMergeResult.mergeOutcome === 'conflict') {
            setWorkspaceState((workspaceState) => ({
              vaultNoteSaveConflictsByLoadedNoteSessionId: {
                ...workspaceState.vaultNoteSaveConflictsByLoadedNoteSessionId,
                [loadedNoteSessionId]: { ...vaultNoteSaveConflict, myVaultNoteText: loadedVaultNoteAtSettle.draftVaultNoteText, vaultNoteMergeResult: askedAgainMergeResult },
              },
            }))
            updateLoadedVaultNoteForSession(loadedNoteSessionId, (note) => ({ ...note, noteSaveState: 'save-conflict', noteSaveErrorMessage: null }))
            return
          }
          settledDraftVaultNoteText = askedAgainMergeResult.mergedVaultNoteText
        }
      }
      const remainingSaveConflicts = { ...getWorkspaceState().vaultNoteSaveConflictsByLoadedNoteSessionId }
      delete remainingSaveConflicts[loadedNoteSessionId]
      setWorkspaceState({ vaultNoteSaveConflictsByLoadedNoteSessionId: remainingSaveConflicts })
      // The settled text is now this tab's, made on the version saved elsewhere; saving it merges again if yet another
      // save landed meanwhile.
      updateLoadedVaultNoteForSession(loadedNoteSessionId, (note) => ({
        ...note,
        savedVaultNoteText: vaultNoteSaveConflict.savedElsewhereVaultNoteText,
        draftVaultNoteText: settledDraftVaultNoteText,
        noteSaveState: 'unsaved',
      }))
      // Built on the other version, what's written next is no save of Papeliz's own alone: a note asking about newer
      // typing a stop kept ends its question at its next judging, however soon the write lands (note-checks/).
      const settlingOpenVault = getWorkspaceState().openVault
      if (settlingOpenVault !== null) notePapelizNoteCheckSaveTookInOutsideChange(settlingOpenVault.papelizVaultId, settledVaultNoteRelativePath)
      await saveLoadedVaultNote(loadedNoteSessionId)
    },

    resolveVaultNoteDeletedElsewhere: async (loadedNoteSessionId, deletedElsewhereChoice) => {
      const openVault = getWorkspaceState().openVault
      const vaultNoteSaveConflict = getWorkspaceState().vaultNoteSaveConflictsByLoadedNoteSessionId[loadedNoteSessionId]
      if (openVault === null || vaultNoteSaveConflict?.vaultNoteSaveConflictKind !== 'deleted-elsewhere') return
      const remainingSaveConflicts = { ...getWorkspaceState().vaultNoteSaveConflictsByLoadedNoteSessionId }
      delete remainingSaveConflicts[loadedNoteSessionId]
      setWorkspaceState({ vaultNoteSaveConflictsByLoadedNoteSessionId: remainingSaveConflicts })
      const vaultNoteRelativePath = findVaultNoteRelativePathForSession(getWorkspaceState().loadedVaultNotesByRelativePath, loadedNoteSessionId)
      if (vaultNoteRelativePath === null) return
      if (deletedElsewhereChoice === 'close-note') {
        closeTabsInside(vaultNoteRelativePath)
        void deletePapelizNoteRecoveryDraft(openVault.papelizVaultId, vaultNoteRelativePath).catch(() => undefined)
        return
      }
      // Written back where it was, with any folders on the way made again; typing since the question
      // was shown is kept.
      await loadVaultTreeEntries()
      try {
        let writtenVaultNoteText = ''
        await runVaultOperationInOrder(async () => {
          await createMissingVaultFolders(openVault, getVaultEntryParentFolderRelativePath(vaultNoteRelativePath))
          writtenVaultNoteText = getWorkspaceState().loadedVaultNotesByRelativePath[vaultNoteRelativePath]?.draftVaultNoteText ?? ''
          await openVault.papelizVaultAdapter.writeVaultNoteText(vaultNoteRelativePath, writtenVaultNoteText)
          notePapelizOwnNoteSave(openVault.papelizVaultId, vaultNoteRelativePath, writtenVaultNoteText)
          reportPapelizSyncVaultFileSaved(openVault.papelizVaultId, vaultNoteRelativePath)
        })
        updateLoadedVaultNoteForSession(loadedNoteSessionId, (note) => ({
          ...note,
          savedVaultNoteText: writtenVaultNoteText,
          noteSaveState: note.draftVaultNoteText === writtenVaultNoteText ? 'saved' : 'unsaved',
          noteSaveErrorMessage: null,
        }))
        void deletePapelizNoteRecoveryDraft(openVault.papelizVaultId, vaultNoteRelativePath).catch(() => undefined)
      } catch (vaultSaveError) {
        updateLoadedVaultNoteForSession(loadedNoteSessionId, (note) => ({
          ...note,
          noteSaveState: 'save-failed',
          noteSaveErrorMessage: describePapelizVaultError(vaultSaveError),
        }))
      }
      await loadVaultTreeEntriesAfterChange()
    },
  }
})

// Whenever the open vault closes, locks, or switches to another vault or adapter, immediately reset
// registered ephemeral stores and purge End-to-end vault issue-log entries.
usePapelizWorkspaceStore.subscribe((workspaceState, previousWorkspaceState) => {
  const previousOpenVault = previousWorkspaceState.openVault
  const currentOpenVault = workspaceState.openVault
  if (
    previousOpenVault !== null &&
    (currentOpenVault === null ||
      currentOpenVault.papelizVaultId !== previousOpenVault.papelizVaultId ||
      currentOpenVault.papelizVaultAdapter !== previousOpenVault.papelizVaultAdapter)
  ) {
    if (isPapelizEndToEndVaultAdapter(previousOpenVault.papelizVaultAdapter)) {
      usePapelizWorkspaceIssueLogStore.getState().purgeEndToEndVaultWorkspaceIssueLogEntries()
    }
    runPapelizWorkspaceVaultCloseResetListeners()
  }
})

// Remembers the open vault's tabs and the note in front on this device whenever they change
// (papeliz-remembered-note-tabs.ts), except an End-to-end vault's, whose names stay encrypted. Opening
// and closing a vault are left out: closing empties the tabs here, not the ones remembered.
usePapelizWorkspaceStore.subscribe((workspaceState, previousWorkspaceState) => {
  const { openVault, openNoteTabRelativePaths, activeVaultNoteRelativePath } = workspaceState
  if (openVault === null || openVault !== previousWorkspaceState.openVault) return
  if (!isOpenVaultRememberedInBrowserDatabase(openVault)) return
  if (
    openNoteTabRelativePaths === previousWorkspaceState.openNoteTabRelativePaths &&
    activeVaultNoteRelativePath === previousWorkspaceState.activeVaultNoteRelativePath
  ) {
    return
  }
  void writePapelizRememberedNoteTabs(openVault.papelizVaultId, openNoteTabRelativePaths, activeVaultNoteRelativePath).catch(() => undefined)
})

export function hasUnsavedPapelizVaultNotes(): boolean {
  return Object.values(usePapelizWorkspaceStore.getState().loadedVaultNotesByRelativePath).some(
    (loadedVaultNote) => loadedVaultNote.noteSaveState !== 'saved',
  )
}

// Notices how Papeliz stopped last time as the app starts, and logs a note save that fails, on this
// device only (papeliz-device-log-workspace-watch.ts).
startPapelizDeviceLogWorkspaceWatch(usePapelizWorkspaceStore)

// The notes to check after a stop or another app: a note brought back by itself loses its label once opened, and
// on the desktop the newer typing a stopped save kept is found (note-checks/papeliz-note-checks-workspace-watch.ts).
startPapelizNoteChecksWorkspaceWatch(usePapelizWorkspaceStore)
