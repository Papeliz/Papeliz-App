import { useEffect, useState } from 'react'
import { isPapelizDesktopApp } from 'virtual:papeliz-desktop-platform-availability'
import { PapelizMobileWorkspaceLayout } from 'virtual:papeliz-mobile-platform'
import { isPapelizMobileApp } from 'virtual:papeliz-mobile-platform-availability'
import { movePapelizEarlierChatSessionsIntoChatSessionsFolder } from '../assistant/papeliz-assistant-chat-session-folder-move'
import { usePapelizAssistantConversationStore } from '../assistant/papeliz-assistant-conversation-store'
import { PapelizAssistantPanel } from '../assistant/papeliz-assistant-panel'
import { PapelizAssistantProposalPreview } from '../assistant/papeliz-assistant-proposal-preview'
import { usePapelizAssistantModelPricesStore } from '../assistant/papeliz-assistant-model-prices'
import { usePapelizAssistantProviderSettingsStore } from '../assistant/papeliz-assistant-provider-settings-store'
import { usePapelizAssistantRunOptionsStore } from '../assistant/papeliz-assistant-run-options-store'
import { PapelizFocusModeAssistant } from '../assistant/papeliz-focus-mode-assistant'
import { createPapelizNoteEditorSessionCache } from '../note-editor/papeliz-note-editor'
import { PapelizConfirmDialog } from '../ui/papeliz-confirm-dialog'
import { usePapelizMediaQuery } from '../ui/papeliz-media-query'
import { PapelizPanelResizeHandle } from '../ui/papeliz-panel-resize-handle'
import { getVaultEntryName, getVaultNoteTitle } from '../vault/papeliz-vault-relative-paths'
import { PapelizBrowserVaultChangesSinceBackupLine } from './papeliz-browser-vault-backup-status'
import { PapelizFileExplorer } from './papeliz-file-explorer'
import { PapelizFileListThisNoteSection } from './papeliz-file-list-this-note-section'
import { usePapelizFileListThisNoteStore } from './papeliz-file-list-this-note-store'
import { isPapelizKeyBindingPressed, usePapelizKeyBindingsStore } from './papeliz-key-bindings-store'
import { PapelizNoteArea } from './papeliz-note-area'
import { describePapelizNoteSaveFailure } from './papeliz-note-save-failure-words'
import { startPapelizWorkspaceIssueLog } from './papeliz-workspace-issue-log-store'
import { addPapelizWorkspaceNoticeFailureToIssueLog, describePapelizNoteSaveFailedNotice, readPapelizWorkspaceNoticeFailureReason } from './papeliz-workspace-notice-catalogue'
import { PapelizNoteTabsBar } from './papeliz-note-tabs-bar'
import { PapelizSlidingSidePanel } from './papeliz-sliding-side-panel'
import { PapelizStatusBar } from './papeliz-status-bar'
import { startPapelizVaultKnowledgeSync } from './papeliz-vault-knowledge-store'
import { usePapelizNoteTabsLayoutStore } from './papeliz-note-tabs-layout-store'
import { usePapelizNoteTypographyStore } from './papeliz-note-typography-store'
import { PapelizWorkspaceNotice } from './papeliz-workspace-notice'
import {
  papelizAssistantPanelWidthLimits,
  papelizExplorerPanelWidthLimits,
  usePapelizWorkspacePanelWidthsStore,
} from './papeliz-workspace-panel-widths-store'
import { PapelizSingleFileAddToVaultDialog } from './papeliz-single-file-add-to-vault-dialog'
import { PapelizWorkspaceTopbar } from './papeliz-workspace-topbar'
import {
  usePapelizWorkspaceStore,
  type PapelizUnsavedVaultNoteBeforeClose,
  type PapelizVaultCloseKind,
  type PapelizVaultCloseQuestion,
  type PapelizWorkspaceSidePanel,
} from './papeliz-workspace-store'

// Where Close Vault leads, in the Close dialog's words: the web app's start page, the desktop and phone
// apps' start screen.
const papelizCloseVaultStartPlaceName = isPapelizDesktopApp || isPapelizMobileApp ? 'start screen' : 'start page'
// Where the sample vault lives, in the Close dialog's words: a browser tab, or the desktop or phone app's memory.
const papelizCloseVaultSampleVaultPlaceWords = isPapelizDesktopApp || isPapelizMobileApp ? 'in memory' : 'in this browser tab'
// Where a browser vault's notes stay: this browser on the web, App Storage in the phone app.
const papelizCloseVaultBrowserVaultPlaceWords = isPapelizMobileApp ? 'in App Storage' : 'in this browser'

// The words of the window a close opens while a note can't be saved, all in one place.
const papelizVaultCloseQuestionWords = {
  // Who else changed a note, inside a sentence: the desktop app has no other tabs.
  elsewhereWords: isPapelizDesktopApp ? 'another app' : 'another tab or app',
  goToNoteLabel: 'Go to Note',
  // Close Anyway's own words for each close it's offered on; an encryption change never offers it.
  closeAnywayLabels: {
    'close-vault': 'Close Anyway',
    'lock-vault': 'Lock Anyway',
    'close-desktop-window': 'Close Anyway',
    'change-vault-encryption': 'Close Anyway',
  } satisfies Record<PapelizVaultCloseKind, string>,
  clashedNoteTitle: 'Changes Need Review',
  failedNoteTitle: 'Note Not Saved',
  stillSavingNoteTitle: 'Note Still Saving',
  severalClashedNotesTitle: (unsavedVaultNoteCount: number) => `${unsavedVaultNoteCount.toLocaleString()} Notes Need Review`,
  severalFailedNotesTitle: (unsavedVaultNoteCount: number) => `${unsavedVaultNoteCount.toLocaleString()} Notes Not Saved`,
  severalStillSavingNotesTitle: (unsavedVaultNoteCount: number) => `${unsavedVaultNoteCount.toLocaleString()} Notes Still Saving`,
  // What the close was, after "before": "… before closing “Garden”."
  describeCloseAction: (vaultCloseKind: PapelizVaultCloseKind, vaultDisplayName: string): string =>
    vaultCloseKind === 'lock-vault'
      ? `locking “${vaultDisplayName}”`
      : vaultCloseKind === 'close-desktop-window'
        ? 'closing Papeliz'
        : vaultCloseKind === 'change-vault-encryption'
          ? `changing the encryption of “${vaultDisplayName}”`
          : `closing “${vaultDisplayName}”`,
  changedElsewhereSentence: (vaultNoteTitle: string, elsewhereWords: string, closeActionWords: string) =>
    `“${vaultNoteTitle}” was also changed in ${elsewhereWords} while you were editing, so choose which version to keep before ${closeActionWords}.`,
  movedElsewhereSentence: (vaultNoteTitle: string, elsewhereWords: string, closeActionWords: string) =>
    `“${vaultNoteTitle}” was moved or deleted in ${elsewhereWords} while you were editing, so choose whether to keep your copy before ${closeActionWords}.`,
  // A file another program holds has its own sentence; any other failure gives its reason's sentence after the first.
  fileInUseSentence: (vaultNoteTitle: string) => `“${vaultNoteTitle}” couldn’t be saved because another program is using the file, so close it there and try again.`,
  failedSaveSentence: (vaultNoteTitle: string, noteSaveFailureAdvice: string) => `“${vaultNoteTitle}” couldn’t be saved. ${noteSaveFailureAdvice}`,
  // Typing the saves before the close didn't catch up with: nothing failed, and a moment later it's saved.
  stillSavingSentence: (vaultNoteTitle: string) => `“${vaultNoteTitle}” is still saving your latest changes, so wait a moment and try again.`,
  severalClashedNotesSentence: (closeActionWords: string) => `Review these notes before ${closeActionWords}.`,
  severalFailedNotesSentence: (closeActionWords: string) => `These notes couldn’t be saved. Review them before ${closeActionWords}.`,
  severalStillSavingNotesSentence: 'These notes are still saving your latest changes, so wait a moment and try again.',
  // Why a note in the list of several isn't saved, in a few words; a failed save gives its own.
  changedElsewhereReason: (elsewhereWords: string) => `Also changed in ${elsewhereWords}`,
  movedElsewhereReason: (elsewhereWords: string) => `Moved or deleted in ${elsewhereWords}`,
  stillSavingReason: 'Still saving',
  // Close Anyway's line, for a vault that keeps recovery copies and for one that keeps none. Locking has its own words;
  // closing Papeliz for Windows' window takes the closing ones.
  closeAnywayKeptSentence: (vaultCloseKind: PapelizVaultCloseKind, reopenedNotesWords: string) =>
    `You can ${vaultCloseKind === 'lock-vault' ? 'lock' : 'close'} anyway, and your changes will remain on this device until you reopen ${reopenedNotesWords} and restore them.`,
  closeAnywayLostSentence: (vaultCloseKind: PapelizVaultCloseKind) =>
    `${vaultCloseKind === 'lock-vault' ? 'Locking' : 'Closing'} anyway will discard your changes because this vault doesn’t keep a recovery copy on this device.`,
  eachNoteWords: 'each note',
} as const

// Why a note in the window's list isn't saved, in a few words.
function describeUnsavedVaultNoteReason(unsavedVaultNote: PapelizUnsavedVaultNoteBeforeClose): string {
  const vaultCloseWords = papelizVaultCloseQuestionWords
  if (unsavedVaultNote.unsavedVaultNoteReason === 'changed-elsewhere') return vaultCloseWords.changedElsewhereReason(vaultCloseWords.elsewhereWords)
  if (unsavedVaultNote.unsavedVaultNoteReason === 'moved-or-deleted-elsewhere') return vaultCloseWords.movedElsewhereReason(vaultCloseWords.elsewhereWords)
  if (unsavedVaultNote.unsavedVaultNoteReason === 'still-saving') return vaultCloseWords.stillSavingReason
  return describePapelizNoteSaveFailure(unsavedVaultNote.noteSaveErrorCode).noteSaveFailureShortReason
}

// The window's first sentence for one note.
function describeOneUnsavedVaultNote(unsavedVaultNote: PapelizUnsavedVaultNoteBeforeClose, closeActionWords: string): string {
  const vaultCloseWords = papelizVaultCloseQuestionWords
  const vaultNoteTitle = getVaultNoteTitle(unsavedVaultNote.vaultNoteRelativePath)
  if (unsavedVaultNote.unsavedVaultNoteReason === 'changed-elsewhere') return vaultCloseWords.changedElsewhereSentence(vaultNoteTitle, vaultCloseWords.elsewhereWords, closeActionWords)
  if (unsavedVaultNote.unsavedVaultNoteReason === 'moved-or-deleted-elsewhere') return vaultCloseWords.movedElsewhereSentence(vaultNoteTitle, vaultCloseWords.elsewhereWords, closeActionWords)
  if (unsavedVaultNote.unsavedVaultNoteReason === 'still-saving') return vaultCloseWords.stillSavingSentence(vaultNoteTitle)
  if (unsavedVaultNote.noteSaveErrorCode === 'File In Use') return vaultCloseWords.fileInUseSentence(vaultNoteTitle)
  return vaultCloseWords.failedSaveSentence(vaultNoteTitle, describePapelizNoteSaveFailure(unsavedVaultNote.noteSaveErrorCode).noteSaveFailureAdvice)
}

// The window a close opens while a note can't be saved, in the app's confirm window: it names the note and why, with
// Cancel and Go to Note, and Close Anyway in red when every note left is a failed save. Nothing closes until a note is
// settled, or Close Anyway.
function PapelizVaultCloseQuestionDialog({ vaultCloseQuestion, vaultDisplayName }: { vaultCloseQuestion: PapelizVaultCloseQuestion; vaultDisplayName: string }) {
  const dismissVaultCloseQuestion = usePapelizWorkspaceStore((workspaceState) => workspaceState.dismissVaultCloseQuestion)
  const goToUnsavedVaultNote = usePapelizWorkspaceStore((workspaceState) => workspaceState.goToUnsavedVaultNote)
  const { vaultCloseKind, unsavedVaultNotesBeforeClose, closeVaultAnyway, isUnsavedTypingKeptOnDevice } = vaultCloseQuestion
  const firstUnsavedVaultNote = unsavedVaultNotesBeforeClose[0]
  if (firstUnsavedVaultNote === undefined) return null
  const vaultCloseWords = papelizVaultCloseQuestionWords
  const isOneUnsavedVaultNote = unsavedVaultNotesBeforeClose.length === 1
  // Notes still saving take their own words; with a failed save among them, the failed ones' words; with a clash, a
  // clash's.
  const isEveryUnsavedVaultNoteStillSaving = unsavedVaultNotesBeforeClose.every((unsavedVaultNote) => unsavedVaultNote.unsavedVaultNoteReason === 'still-saving')
  const isEveryUnsavedVaultNoteFailed = unsavedVaultNotesBeforeClose.every(
    (unsavedVaultNote) => unsavedVaultNote.unsavedVaultNoteReason === 'save-failed' || unsavedVaultNote.unsavedVaultNoteReason === 'still-saving',
  )
  const vaultCloseActionWords = vaultCloseWords.describeCloseAction(vaultCloseKind, vaultDisplayName)

  const vaultCloseQuestionTitle = isOneUnsavedVaultNote
    ? isEveryUnsavedVaultNoteStillSaving
      ? vaultCloseWords.stillSavingNoteTitle
      : isEveryUnsavedVaultNoteFailed
        ? vaultCloseWords.failedNoteTitle
        : vaultCloseWords.clashedNoteTitle
    : isEveryUnsavedVaultNoteStillSaving
      ? vaultCloseWords.severalStillSavingNotesTitle(unsavedVaultNotesBeforeClose.length)
      : isEveryUnsavedVaultNoteFailed
        ? vaultCloseWords.severalFailedNotesTitle(unsavedVaultNotesBeforeClose.length)
        : vaultCloseWords.severalClashedNotesTitle(unsavedVaultNotesBeforeClose.length)
  const vaultCloseQuestionSentence = isOneUnsavedVaultNote
    ? describeOneUnsavedVaultNote(firstUnsavedVaultNote, vaultCloseActionWords)
    : isEveryUnsavedVaultNoteStillSaving
      ? vaultCloseWords.severalStillSavingNotesSentence
      : isEveryUnsavedVaultNoteFailed
        ? vaultCloseWords.severalFailedNotesSentence(vaultCloseActionWords)
        : vaultCloseWords.severalClashedNotesSentence(vaultCloseActionWords)
  const vaultCloseAnywaySentence = isUnsavedTypingKeptOnDevice
    ? vaultCloseWords.closeAnywayKeptSentence(
        vaultCloseKind,
        isOneUnsavedVaultNote ? `“${getVaultNoteTitle(firstUnsavedVaultNote.vaultNoteRelativePath)}”` : vaultCloseWords.eachNoteWords,
      )
    : vaultCloseWords.closeAnywayLostSentence(vaultCloseKind)

  return (
    <PapelizConfirmDialog
      confirmDialogTitle={vaultCloseQuestionTitle}
      confirmDialogBody={
        <>
          <p>{vaultCloseQuestionSentence}</p>
          {!isOneUnsavedVaultNote && (
            <ul className="mt-2 flex flex-col gap-1" data-papeliz-unsaved-vault-notes="">
              {unsavedVaultNotesBeforeClose.map((unsavedVaultNote) => (
                <li key={unsavedVaultNote.loadedNoteSessionId}>
                  <span className="font-semibold text-papeliz-ink">{getVaultNoteTitle(unsavedVaultNote.vaultNoteRelativePath)}</span>
                  {': '}
                  {describeUnsavedVaultNoteReason(unsavedVaultNote)}
                </li>
              ))}
            </ul>
          )}
          {closeVaultAnyway !== null && <p className="mt-2">{vaultCloseAnywaySentence}</p>}
        </>
      }
      confirmButtonLabel={vaultCloseWords.goToNoteLabel}
      confirmDialogSecondaryAction={
        closeVaultAnyway === null
          ? undefined
          : { secondaryActionLabel: vaultCloseWords.closeAnywayLabels[vaultCloseKind], isSecondaryActionDangerous: true, onSecondaryActionSelect: closeVaultAnyway }
      }
      onConfirm={() => void goToUnsavedVaultNote(firstUnsavedVaultNote.loadedNoteSessionId)}
      onCancel={dismissVaultCloseQuestion}
    />
  )
}

function focusNoteEditorTextSoon(): void {
  requestAnimationFrame(() => document.querySelector<HTMLElement>('.papeliz-note-editor .cm-content')?.focus())
}

// Vaults whose earlier chat folders were already checked while this page has been open.
const papelizChatSessionMoveCheckedVaultIds = new Set<string>()

// The workspace: the blue topbar across the top and the blue status bar across the bottom; between
// them the files on the left, the note (with its open-notes strip on top) in the middle and the
// Assistant on the right, both docked beside the note. They work as an accordion: the note keeps
// at least 480 px, so opening one closes the other when both won't fit (and when the window gets too
// narrow, the one opened first closes). Below 768 px both open as drawers, one at a time; the file list's opens under
// the top bar, whose button closes it as it closes the docked list. Docked or as drawers, both are resized by dragging
// their inner edge, and share one width each.
export function PapelizWorkspace() {
  const isExplorerPanelOpen = usePapelizWorkspaceStore((workspaceState) => workspaceState.isExplorerPanelOpen)
  const isAssistantPanelOpen = usePapelizWorkspaceStore((workspaceState) => workspaceState.isAssistantPanelOpen)
  const isFocusModeOn = usePapelizWorkspaceStore((workspaceState) => workspaceState.isFocusModeOn)
  const isAssistantProposalPreviewShown = usePapelizWorkspaceStore((workspaceState) => workspaceState.assistantProposalPreview !== null)
  const openVault = usePapelizWorkspaceStore((workspaceState) => workspaceState.openVault)
  const isVaultCloseConfirmationShown = usePapelizWorkspaceStore((workspaceState) => workspaceState.isVaultCloseConfirmationShown)
  const vaultCloseQuestion = usePapelizWorkspaceStore((workspaceState) => workspaceState.vaultCloseQuestion)
  const setVaultCloseConfirmationShown = usePapelizWorkspaceStore((workspaceState) => workspaceState.setVaultCloseConfirmationShown)
  const closeVaultInWorkspace = usePapelizWorkspaceStore((workspaceState) => workspaceState.closeVaultInWorkspace)
  const setExplorerPanelOpen = usePapelizWorkspaceStore((workspaceState) => workspaceState.setExplorerPanelOpen)
  const setAssistantPanelOpen = usePapelizWorkspaceStore((workspaceState) => workspaceState.setAssistantPanelOpen)
  const isWideScreen = usePapelizMediaQuery('(min-width: 768px)')
  const explorerPanelWidth = usePapelizWorkspacePanelWidthsStore((panelWidthsState) => panelWidthsState.explorerPanelWidth)
  const assistantPanelWidth = usePapelizWorkspacePanelWidthsStore((panelWidthsState) => panelWidthsState.assistantPanelWidth)
  const setExplorerPanelWidth = usePapelizWorkspacePanelWidthsStore((panelWidthsState) => panelWidthsState.setExplorerPanelWidth)
  const setAssistantPanelWidth = usePapelizWorkspacePanelWidthsStore((panelWidthsState) => panelWidthsState.setAssistantPanelWidth)
  const saveWorkspacePanelWidths = usePapelizWorkspacePanelWidthsStore((panelWidthsState) => panelWidthsState.saveWorkspacePanelWidths)

  // The workspace is keyed by vault, so this cache (undo history and cursors) lasts one vault.
  const [noteEditorSessionCache] = useState(createPapelizNoteEditorSessionCache)

  // Links, tags, headings and search for the whole vault; the assistant's saved provider.
  useEffect(() => startPapelizVaultKnowledgeSync(), [])
  // Saved chats in the folders Papeliz used before move into `.csessions`, out of the file list:
  // once per vault while the page is open. The open chat follows its note.
  useEffect(() => {
    const openVault = usePapelizWorkspaceStore.getState().openVault
    if (openVault === null || papelizChatSessionMoveCheckedVaultIds.has(openVault.papelizVaultId)) return
    papelizChatSessionMoveCheckedVaultIds.add(openVault.papelizVaultId)
    void movePapelizEarlierChatSessionsIntoChatSessionsFolder(openVault.papelizVaultAdapter)
      .then((movedChatSessionPaths) => {
        if (movedChatSessionPaths.size === 0) return
        const movedLiveChatSessionPath = movedChatSessionPaths.get(usePapelizAssistantConversationStore.getState().chatSessionVaultNoteRelativePath ?? '')
        if (movedLiveChatSessionPath !== undefined) usePapelizAssistantConversationStore.setState({ chatSessionVaultNoteRelativePath: movedLiveChatSessionPath })
        return usePapelizWorkspaceStore.getState().refreshVaultTree()
      })
      .catch(() => undefined)
  }, [])
  useEffect(() => {
    void usePapelizAssistantProviderSettingsStore.getState().loadAssistantProviderSettings()
    // Saved widths can be wider than the defaults the vault opened with: check the fit again.
    void usePapelizWorkspacePanelWidthsStore
      .getState()
      .loadWorkspacePanelWidths()
      .then(() => usePapelizWorkspaceStore.getState().fitWorkspaceSidePanelsToWindow())
    void usePapelizNoteTypographyStore.getState().loadNoteTypography()
    void usePapelizNoteTabsLayoutStore.getState().loadNoteTabsLayout()
    void usePapelizFileListThisNoteStore.getState().loadFileListThisNoteSection()
    void usePapelizKeyBindingsStore.getState().loadKeyBindings()
    void usePapelizAssistantRunOptionsStore.getState().loadAssistantRunOptions()
    void usePapelizAssistantModelPricesStore.getState().loadUserModelPrices()
  }, [])

  useEffect(() => {
    // The three shortcuts follow Settings > Key Bindings (Ctrl+E, Ctrl+S and Ctrl+Shift+F by
    // default); Esc stays Esc.
    const handleWorkspaceShortcut = (keyboardEvent: KeyboardEvent) => {
      const workspaceState = usePapelizWorkspaceStore.getState()
      if (isPapelizKeyBindingPressed(keyboardEvent, 'note-view-switch')) {
        keyboardEvent.preventDefault()
        workspaceState.toggleNoteViewMode()
        focusNoteEditorTextSoon()
      } else if (isPapelizKeyBindingPressed(keyboardEvent, 'vault-notes-save-all')) {
        keyboardEvent.preventDefault()
        void workspaceState.saveAllVaultNotesNow()
      } else if (isPapelizKeyBindingPressed(keyboardEvent, 'focus-mode-toggle')) {
        keyboardEvent.preventDefault()
        workspaceState.setFocusModeOn(!workspaceState.isFocusModeOn)
      } else if (keyboardEvent.key === 'Escape' && !keyboardEvent.defaultPrevented) {
        if (workspaceState.isFocusModeOn) workspaceState.setFocusModeOn(false)
        else if (!window.matchMedia('(min-width: 768px)').matches && workspaceState.isExplorerPanelOpen) workspaceState.setExplorerPanelOpen(false)
        else if (!window.matchMedia('(min-width: 768px)').matches && workspaceState.isAssistantPanelOpen) workspaceState.setAssistantPanelOpen(false)
      }
    }
    window.addEventListener('keydown', handleWorkspaceShortcut)
    return () => window.removeEventListener('keydown', handleWorkspaceShortcut)
  }, [])

  useEffect(() => {
    // A note whose save fails says so once, in plain words with what to do and Try again, until it
    // saves again; its tab keeps a red dot (papeliz-note-tabs-bar.tsx) and the status bar its reason.
    const noteSaveErrorCodesShownByRelativePath = new Map<string, string | null>()
    return usePapelizWorkspaceStore.subscribe((workspaceState) => {
      for (const [vaultNoteRelativePath, loadedVaultNote] of Object.entries(workspaceState.loadedVaultNotesByRelativePath)) {
        if (loadedVaultNote.noteSaveState === 'saved') noteSaveErrorCodesShownByRelativePath.delete(vaultNoteRelativePath)
        if (loadedVaultNote.noteSaveState !== 'save-failed') continue
        const noteSaveErrorCode = loadedVaultNote.noteSaveErrorMessage
        if (noteSaveErrorCodesShownByRelativePath.has(vaultNoteRelativePath) && noteSaveErrorCodesShownByRelativePath.get(vaultNoteRelativePath) === noteSaveErrorCode) continue
        noteSaveErrorCodesShownByRelativePath.set(vaultNoteRelativePath, noteSaveErrorCode)
        const noteSaveIssueLog = startPapelizWorkspaceIssueLog('notes')
        const noteSaveFailureReason = {
          ...readPapelizWorkspaceNoticeFailureReason(noteSaveErrorCode ?? 'Unknown Error'),
          noticeFailureSentence: describePapelizNoteSaveFailure(noteSaveErrorCode).noteSaveFailureAdvice,
        }
        noteSaveIssueLog.addIssueStep(`Saving “${getVaultNoteTitle(vaultNoteRelativePath)}”`)
        noteSaveIssueLog.addIssueStep(`Writing “${getVaultEntryName(vaultNoteRelativePath)}”`)
        noteSaveIssueLog.addIssueDetail(vaultNoteRelativePath, 'files')
        addPapelizWorkspaceNoticeFailureToIssueLog(noteSaveIssueLog, 'write', noteSaveFailureReason)
        noteSaveIssueLog.addIssueStep('Kept your changes in the editor')
        workspaceState.showWorkspaceIssueNotice(describePapelizNoteSaveFailedNotice(getVaultEntryName(vaultNoteRelativePath), noteSaveFailureReason), noteSaveIssueLog, {
          workspaceNoticeActionLabel: 'Try Again',
          onWorkspaceNoticeAction: () => void usePapelizWorkspaceStore.getState().saveVaultNoteNow(vaultNoteRelativePath),
        })
      }
    })
  }, [])

  useEffect(() => {
    const fitSidePanelsToWindow = () => usePapelizWorkspaceStore.getState().fitWorkspaceSidePanelsToWindow()
    fitSidePanelsToWindow()
    window.addEventListener('resize', fitSidePanelsToWindow)
    return () => window.removeEventListener('resize', fitSidePanelsToWindow)
  }, [])

  // A panel dragged wider keeps its place; the other one hides if the note would get too narrow.
  const finishSidePanelResize = (resizedWorkspaceSidePanel: PapelizWorkspaceSidePanel) => {
    saveWorkspacePanelWidths()
    usePapelizWorkspaceStore.getState().fitWorkspaceSidePanelsToWindow(resizedWorkspaceSidePanel)
  }

  // A file opened on its own is the only note there is, so it has no file list.
  const isExplorerShown = !isFocusModeOn && isExplorerPanelOpen && openVault?.papelizVaultAdapter.papelizVaultKind !== 'single-file-read-only'
  const isAssistantShown = !isFocusModeOn && isAssistantPanelOpen

  // What every layout shows over itself: the workspace's notices, the Close Vault dialog, and the window a close opens
  // while a note can't be saved.
  const workspaceOverlays = (
    <>
      <PapelizWorkspaceNotice dockedAssistantPanelWidth={isAssistantShown && isWideScreen ? assistantPanelWidth : null} />
      {/* A file opened on its own: Add to a Vault…, asked for by its strip, its tab's lock, the File chip or its notice. */}
      <PapelizSingleFileAddToVaultDialog />
      {vaultCloseQuestion !== null && openVault !== null && (
        <PapelizVaultCloseQuestionDialog vaultCloseQuestion={vaultCloseQuestion} vaultDisplayName={openVault.papelizVaultDisplayName} />
      )}
      {isVaultCloseConfirmationShown && openVault !== null && (
        <PapelizConfirmDialog
          confirmDialogTitle={`Close “${openVault.papelizVaultDisplayName}”?`}
          confirmDialogBody={
            openVault.papelizVaultAdapter.papelizVaultKind === 'folder-on-disk' ? (
              <p>Your notes are saved and stay in the folder. You go back to the {papelizCloseVaultStartPlaceName}, where you can open it again.</p>
            ) : openVault.papelizVaultAdapter.papelizVaultKind === 'single-file-read-only' ? (
              <p>The file stays as it is. You go back to the {papelizCloseVaultStartPlaceName}, where Recent Files opens it again.</p>
            ) : openVault.papelizVaultAdapter.papelizVaultKind === 'browser-vault-in-opfs' ? (
              <>
                <p>
                  Your notes are saved and stay {papelizCloseVaultBrowserVaultPlaceWords}. You go back to the {papelizCloseVaultStartPlaceName}, where you can open it
                  again.
                </p>
                <PapelizBrowserVaultChangesSinceBackupLine />
              </>
            ) : (
              <p>
                This vault lives only {papelizCloseVaultSampleVaultPlaceWords}, so changes to its notes are lost when it closes. You go back to the{' '}
                {papelizCloseVaultStartPlaceName}.
              </p>
            )
          }
          confirmButtonLabel="Close Vault"
          onCancel={() => setVaultCloseConfirmationShown(false)}
          onConfirm={() => {
            setVaultCloseConfirmationShown(false)
            void closeVaultInWorkspace()
          }}
        />
      )}
    </>
  )

  // The Android and iOS app draws its own phone layout (app/mobile/); the web build has none, so
  // papeliz.com keeps this one everywhere, its phone view included.
  if (PapelizMobileWorkspaceLayout !== null) {
    return <PapelizMobileWorkspaceLayout noteEditorSessionCache={noteEditorSessionCache}>{workspaceOverlays}</PapelizMobileWorkspaceLayout>
  }

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-papeliz-surface">
      <PapelizWorkspaceTopbar />

      <div className="flex min-h-0 flex-1">
        <PapelizSlidingSidePanel
          isSidePanelShown={isExplorerShown}
          sidePanelSide="left"
          sidePanelPlacement={isWideScreen ? 'docked' : 'drawer'}
          sidePanelWidth={explorerPanelWidth}
          sidePanelMaximumWidth={isWideScreen ? '40vw' : '86vw'}
          onSidePanelBackdropClick={() => setExplorerPanelOpen(false)}
          isSidePanelDrawerUnderTopBar
        >
          <PapelizFileExplorer fileListFootSection={<PapelizFileListThisNoteSection noteEditorSessionCache={noteEditorSessionCache} />} />
          <PapelizPanelResizeHandle
            resizeHandleLabel="Resize the file list"
            resizedPanelSide="left"
            panelWidth={explorerPanelWidth}
            {...papelizExplorerPanelWidthLimits}
            onPanelWidthChange={setExplorerPanelWidth}
            onPanelResizeEnd={() => finishSidePanelResize('explorer')}
          />
        </PapelizSlidingSidePanel>

        <main className="relative flex min-w-0 flex-1 flex-col">
          <PapelizNoteTabsBar />
          {/* An AI Assistant proposal's preview stands in for the note, which stays as it was. */}
          {isAssistantProposalPreviewShown && <PapelizAssistantProposalPreview />}
          <div className={isAssistantProposalPreviewShown ? 'hidden' : 'contents'}>
            <PapelizNoteArea noteEditorSessionCache={noteEditorSessionCache} />
          </div>
          {isFocusModeOn && <PapelizFocusModeAssistant />}
        </main>

        <PapelizSlidingSidePanel
          isSidePanelShown={isAssistantShown}
          sidePanelSide="right"
          sidePanelPlacement={isWideScreen ? 'docked' : 'drawer'}
          sidePanelWidth={assistantPanelWidth}
          sidePanelMaximumWidth={isWideScreen ? '45vw' : '100vw'}
          onSidePanelBackdropClick={() => setAssistantPanelOpen(false)}
        >
          <PapelizAssistantPanel onAssistantPanelClose={() => setAssistantPanelOpen(false)} />
          <PapelizPanelResizeHandle
            resizeHandleLabel="Resize the Assistant panel"
            resizedPanelSide="right"
            panelWidth={assistantPanelWidth}
            {...papelizAssistantPanelWidthLimits}
            onPanelWidthChange={setAssistantPanelWidth}
            onPanelResizeEnd={() => finishSidePanelResize('assistant')}
          />
        </PapelizSlidingSidePanel>
      </div>

      <PapelizStatusBar />
      {workspaceOverlays}
    </div>
  )
}
