import { FilePlus, RotateCw, X } from 'lucide-react'
import type { EditorView } from '@codemirror/view'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPapelizWikilinkTargetResolver } from '../links/papeliz-wikilink-targets'
import { usePapelizAssistantConversationStore } from '../assistant/papeliz-assistant-conversation-store'
import { canOfferPapelizInlineEdit, openPapelizInlineEditForSelection } from '../assistant/papeliz-assistant-inline-edit-extension'
import { PapelizAssistantInlineEditCard } from '../assistant/papeliz-assistant-inline-edit-card'
import { usePapelizInlineEditStore } from '../assistant/papeliz-assistant-inline-edit-store'
import { usePapelizAssistantPanelUiStore } from '../assistant/papeliz-assistant-panel-ui-store'
import { PapelizMdViewRenderedPage } from '../md-view/papeliz-md-view-rendered-page'
import { PapelizNoteCheckStrip } from '../note-checks/papeliz-note-check-strip'
import { PapelizSingleFileReadOnlyStrip } from './papeliz-single-file-read-only-strip'
import { isPapelizNoteHeldAsZeroBytes, usePapelizIsNoteHeldAsZeroBytes, usePapelizNoteChecksStore } from '../note-checks/papeliz-note-checks-store'
import { papelizDamagedNoteWords } from '../note-checks/papeliz-note-checks-words'
import { PapelizNoteContextMenu } from '../note-editor/papeliz-note-context-menu'
import {
  clearPapelizNoteEditorSessionStates,
  evictPapelizNoteEditorSessionStates,
  PapelizNoteEditor,
  setPapelizNoteEditorContextMenuHandlers,
  setPapelizNoteEditorInlineEditHandlers,
  setPapelizNoteEditorMdViewWikilinkHandlers,
  setPapelizNoteEditorStateRetentionCheck,
  setPapelizNoteEditorWikilinkCompletionTitles,
  type PapelizNoteEditorSessionCache,
  type PapelizNoteViewMode,
} from '../note-editor/papeliz-note-editor'
import { PapelizPillButton } from '../ui/papeliz-buttons'
import { PapelizLoadingCoverCard } from '../ui/papeliz-loading-cover-card'
import {
  getVaultEntryName,
  getVaultEntryParentFolderRelativePath,
  getVaultNoteTitle,
  isVaultNoteFileName,
  isVaultRelativePathHidden,
  isVaultRelativePathInTrash,
  splitVaultRelativePath,
} from '../vault/papeliz-vault-relative-paths'
import { PapelizVaultTextFileEditor } from '../text-file-view/papeliz-vault-text-file-editor'
import { isVaultJsonFileName } from '../vault/papeliz-vault-text-files'
import { usePapelizNoteTypographyStore } from './papeliz-note-typography-store'
import { findVaultNoteEditingLock, type PapelizVaultNoteEditingLock } from './papeliz-vault-entry-locks'
import { startPapelizWorkspaceIssueLog } from './papeliz-workspace-issue-log-store'
import {
  describePapelizAllNotesLockedNotice,
  describePapelizHiddenFileReadOnlyNotice,
  describePapelizSingleFileReadOnlyNotice,
  describePapelizHiddenFolderNoteReadOnlyNotice,
  describePapelizNoteFolderLockedNotice,
  describePapelizNoteLockedNotice,
  describePapelizNoteOpenFailedNotice,
  readPapelizWorkspaceNoticeFailureReason,
  type PapelizWorkspaceNoticeContent,
} from './papeliz-workspace-notice-catalogue'
import { requestPapelizSingleFileAddToVault } from './papeliz-single-file-add-to-vault-request-store'
import { selectIsVaultTextFileTabInFront, selectShownNoteViewMode, usePapelizActiveVaultNoteEditingLock, usePapelizWorkspaceStore } from './papeliz-workspace-store'
import { registerPapelizWorkspaceVaultCloseResetListener } from './papeliz-workspace-vault-close-reset-listeners'

// "Guides/Links.md" + "../Start here.md" -> "Start here.md"; null when the link leaves the vault.
function resolveRelativeNoteLinkHref(fromVaultNoteRelativePath: string, linkHref: string): string | null {
  let decodedLinkHref: string
  try {
    decodedLinkHref = decodeURIComponent(linkHref.split('#')[0] ?? '')
  } catch {
    return null
  }
  const startingVaultPathSegments = decodedLinkHref.startsWith('/') ? [] : splitVaultRelativePath(getVaultEntryParentFolderRelativePath(fromVaultNoteRelativePath))
  const resolvedVaultPathSegments = [...startingVaultPathSegments]
  for (const linkPathSegment of splitVaultRelativePath(decodedLinkHref)) {
    if (linkPathSegment === '.') continue
    if (linkPathSegment === '..') {
      if (resolvedVaultPathSegments.length === 0) return null
      resolvedVaultPathSegments.pop()
      continue
    }
    resolvedVaultPathSegments.push(linkPathSegment)
  }
  return resolvedVaultPathSegments.length === 0 ? null : resolvedVaultPathSegments.join('/')
}

// A key that would type into the note: a character (not a space, which also scrolls a page), Enter,
// Backspace or Delete, with no Ctrl, Cmd or Alt.
function isNoteTypingKey(keyboardEvent: KeyboardEvent): boolean {
  if (keyboardEvent.ctrlKey || keyboardEvent.metaKey || keyboardEvent.altKey || keyboardEvent.isComposing) return false
  return (keyboardEvent.key.length === 1 && keyboardEvent.key !== ' ') || ['Enter', 'Backspace', 'Delete'].includes(keyboardEvent.key)
}

// What typing into a note that can't be changed says, and how to change it. The top bar's Locked chip shows it too.
export function describeLockedNoteTyping(vaultNoteEditingLock: PapelizVaultNoteEditingLock, vaultNoteRelativePath: string): PapelizWorkspaceNoticeContent {
  if (vaultNoteEditingLock.vaultNoteEditingLockKind === 'single-file-read-only') return describePapelizSingleFileReadOnlyNotice()
  if (vaultNoteEditingLock.vaultNoteEditingLockKind === 'hidden-folder') {
    return isVaultNoteFileName(getVaultEntryName(vaultNoteRelativePath)) ? describePapelizHiddenFolderNoteReadOnlyNotice() : describePapelizHiddenFileReadOnlyNotice()
  }
  if (vaultNoteEditingLock.vaultNoteEditingLockKind === 'whole-vault') return describePapelizAllNotesLockedNotice()
  const vaultNoteFileName = getVaultEntryName(vaultNoteRelativePath)
  if (vaultNoteEditingLock.lockingVaultEntryRelativePath === vaultNoteRelativePath) return describePapelizNoteLockedNotice(vaultNoteFileName)
  return describePapelizNoteFolderLockedNotice(vaultNoteFileName, getVaultEntryName(vaultNoteEditingLock.lockingVaultEntryRelativePath))
}

// Why the note can't be typed into, as its log says it.
function describeLockedNoteTypingLogLine(vaultNoteEditingLock: PapelizVaultNoteEditingLock, vaultNoteRelativePath: string): string {
  if (vaultNoteEditingLock.vaultNoteEditingLockKind === 'single-file-read-only') return 'It’s a file opened on its own, read only'
  if (vaultNoteEditingLock.vaultNoteEditingLockKind === 'hidden-folder') return isVaultNoteFileName(getVaultEntryName(vaultNoteRelativePath)) ? 'It’s in a hidden folder' : 'It’s a hidden file'
  if (vaultNoteEditingLock.vaultNoteEditingLockKind === 'whole-vault') return 'Lock All Notes is on'
  if (vaultNoteEditingLock.lockingVaultEntryRelativePath === vaultNoteRelativePath) return 'The note is locked'
  return `Its folder “${getVaultEntryName(vaultNoteEditingLock.lockingVaultEntryRelativePath)}” is locked`
}

// How long after one "locked" message typing may show it again.
const papelizLockedNoteTypingNoticeGapMilliseconds = 4000

interface PapelizNoteAreaProps {
  noteEditorSessionCache: PapelizNoteEditorSessionCache
}

// The note column: the note's card when it has one, then the note itself; where the note is shows in the top bar
// (papeliz-workspace-topbar.tsx). MD Code and MD View both edit the Markdown in place; MD View with the lock on is
// the clean rendered page.
// How much Ctrl+scroll adds up to one zoom step: one notch of a mouse wheel, or a short pinch.
const papelizNoteZoomWheelStepDelta = 50

// The space above the note, under the tabs, where its first line starts: 22 px, so 110 px from the window's top under
// the top bar's 48 px and the tab row's 40 px. Smaller screens keep 24 px. A note's card (note-checks/) takes this space
// back to hang from the tab row's line, and leaves the same space under it.
const papelizNotePanelTopSpaceClassName = 'pt-6 sm:pt-[22px]'

export function PapelizNoteArea({ noteEditorSessionCache }: PapelizNoteAreaProps) {
  const openVault = usePapelizWorkspaceStore((workspaceState) => workspaceState.openVault)
  const vaultTreeEntries = usePapelizWorkspaceStore((workspaceState) => workspaceState.vaultTreeEntries)
  const openNoteTabRelativePaths = usePapelizWorkspaceStore((workspaceState) => workspaceState.openNoteTabRelativePaths)
  const loadedVaultNotesByRelativePath = usePapelizWorkspaceStore((workspaceState) => workspaceState.loadedVaultNotesByRelativePath)
  const activeVaultNoteRelativePath = usePapelizWorkspaceStore((workspaceState) => workspaceState.activeVaultNoteRelativePath)
  const activeLoadedVaultNote = activeVaultNoteRelativePath === null ? undefined : loadedVaultNotesByRelativePath[activeVaultNoteRelativePath]
  // A text file in front is always in MD Code; notes show the view picked for them.
  const noteViewMode = usePapelizWorkspaceStore(selectShownNoteViewMode)
  // The open note is locked by itself or by a folder it is in.
  const activeVaultNoteEditingLock = usePapelizActiveVaultNoteEditingLock()
  // A note Sync holds as zero bytes stays read-only until it comes back, as a locked note is (note-checks/): typing on
  // its zero bytes would send them to every device.
  const isActiveNoteHeldAsZeroBytes = usePapelizIsNoteHeldAsZeroBytes(openVault?.papelizVaultId ?? null, activeVaultNoteRelativePath)
  const isNoteEditingLocked = activeVaultNoteEditingLock !== null || isActiveNoteHeldAsZeroBytes
  const isNoteEditingLockedRef = useRef(isNoteEditingLocked)
  const isFocusModeOn = usePapelizWorkspaceStore((workspaceState) => workspaceState.isFocusModeOn)
  const inlineEditEditorView = usePapelizInlineEditStore((inlineEditState) => inlineEditState.inlineEditEditorView)
  const openVaultNote = usePapelizWorkspaceStore((workspaceState) => workspaceState.openVaultNote)
  const openOrCreateVaultNoteForWikilinkTarget = usePapelizWorkspaceStore((workspaceState) => workspaceState.openOrCreateVaultNoteForWikilinkTarget)
  const updateVaultNoteDraftText = usePapelizWorkspaceStore((workspaceState) => workspaceState.updateVaultNoteDraftText)
  const createVaultNoteInFolder = usePapelizWorkspaceStore((workspaceState) => workspaceState.createVaultNoteInFolder)
  const closeVaultNoteTab = usePapelizWorkspaceStore((workspaceState) => workspaceState.closeVaultNoteTab)
  const vaultTreeLoadState = usePapelizWorkspaceStore((workspaceState) => workspaceState.vaultTreeLoadState)
  const showWorkspaceNotice = usePapelizWorkspaceStore((workspaceState) => workspaceState.showWorkspaceNotice)
  const showWorkspaceIssueNotice = usePapelizWorkspaceStore((workspaceState) => workspaceState.showWorkspaceIssueNotice)
  // The open context menu, tied to the note, view and lock state it opened on, so it is gone after a switch or lock change.
  const [noteContextMenuRequest, setNoteContextMenuRequest] = useState<{
    noteEditorView: EditorView
    menuAnchorLeft: number
    menuAnchorTop: number
    requestedVaultNoteRelativePath: string | null
    requestedNoteViewMode: PapelizNoteViewMode
    requestedWhileNoteEditingLocked: boolean
  } | null>(null)

  const openVaultAdapter = openVault?.papelizVaultAdapter ?? null
  const shouldRetainEditorStateForSession = useCallback(
    (candidateLoadedNoteSessionId: number): boolean => {
      const workspaceState = usePapelizWorkspaceStore.getState()
      if (workspaceState.openVault === null || workspaceState.openVault.papelizVaultAdapter !== openVaultAdapter) return false
      for (const [vaultNoteRelativePath, loadedVaultNote] of Object.entries(workspaceState.loadedVaultNotesByRelativePath)) {
        if (loadedVaultNote.loadedNoteSessionId === candidateLoadedNoteSessionId) {
          return !isVaultRelativePathInTrash(vaultNoteRelativePath) && workspaceState.openNoteTabRelativePaths.includes(vaultNoteRelativePath)
        }
      }
      return false
    },
    [openVaultAdapter],
  )

  useEffect(() => {
    isNoteEditingLockedRef.current = isNoteEditingLocked
  })

  useEffect(() => {
    setPapelizNoteEditorStateRetentionCheck(noteEditorSessionCache, shouldRetainEditorStateForSession)
    return registerPapelizWorkspaceVaultCloseResetListener(() => {
      clearPapelizNoteEditorSessionStates(noteEditorSessionCache)
    })
  }, [noteEditorSessionCache, shouldRetainEditorStateForSession])

  useEffect(() => {
    if (openVault === null) {
      clearPapelizNoteEditorSessionStates(noteEditorSessionCache)
      return
    }
    const openTabRelativePathSet = new Set(openNoteTabRelativePaths)
    const retainedLoadedNoteSessionIds = new Set<number>()
    for (const [vaultNoteRelativePath, loadedVaultNote] of Object.entries(loadedVaultNotesByRelativePath)) {
      if (!isVaultRelativePathInTrash(vaultNoteRelativePath) && openTabRelativePathSet.has(vaultNoteRelativePath)) {
        retainedLoadedNoteSessionIds.add(loadedVaultNote.loadedNoteSessionId)
      }
    }
    evictPapelizNoteEditorSessionStates(noteEditorSessionCache, retainedLoadedNoteSessionIds)
  }, [loadedVaultNotesByRelativePath, noteEditorSessionCache, openNoteTabRelativePaths, openVault])

  useEffect(() => {
    const closeUnlockedContextMenuIfNoteLocked = () => {
      const workspaceState = usePapelizWorkspaceStore.getState()
      const currentOpenVault = workspaceState.openVault
      const currentNotePath = workspaceState.activeVaultNoteRelativePath
      const isCurrentNoteLocked =
        currentOpenVault === null ||
        currentNotePath === null ||
        findVaultNoteEditingLock(
          workspaceState.isWholeVaultEditingLocked,
          workspaceState.lockedVaultEntryRelativePaths,
          currentNotePath,
          currentOpenVault.papelizVaultAdapter.papelizVaultKind === 'single-file-read-only',
        ) !== null ||
        isPapelizNoteHeldAsZeroBytes(usePapelizNoteChecksStore.getState(), currentOpenVault.papelizVaultId, currentNotePath)
      if (!isCurrentNoteLocked) return
      setNoteContextMenuRequest((currentRequest) =>
        currentRequest !== null && !currentRequest.requestedWhileNoteEditingLocked ? null : currentRequest,
      )
    }
    const unsubscribeWorkspaceLockWatch = usePapelizWorkspaceStore.subscribe(closeUnlockedContextMenuIfNoteLocked)
    const unsubscribeNoteChecksLockWatch = usePapelizNoteChecksStore.subscribe(closeUnlockedContextMenuIfNoteLocked)
    return () => {
      unsubscribeWorkspaceLockWatch()
      unsubscribeNoteChecksLockWatch()
    }
  }, [])

  // The notes a link can point to and `[[` offers: never one in the trash.
  const vaultNoteRelativePaths = useMemo(
    () =>
      vaultTreeEntries
        .filter((vaultTreeEntry) => vaultTreeEntry.vaultEntryKind === 'note' && !isVaultRelativePathInTrash(vaultTreeEntry.vaultEntryRelativePath))
        .map((vaultTreeEntry) => vaultTreeEntry.vaultEntryRelativePath),
    [vaultTreeEntries],
  )
  const resolveWikilinkTarget = useMemo(() => createPapelizWikilinkTargetResolver(vaultNoteRelativePaths), [vaultNoteRelativePaths])

  useEffect(() => {
    // The `[[` list offers each note once, by title; notes that share a title also offer their path.
    const vaultNoteTitleCounts = new Map<string, number>()
    for (const vaultNoteRelativePath of vaultNoteRelativePaths) {
      const vaultNoteTitle = getVaultNoteTitle(vaultNoteRelativePath)
      vaultNoteTitleCounts.set(vaultNoteTitle, (vaultNoteTitleCounts.get(vaultNoteTitle) ?? 0) + 1)
    }
    setPapelizNoteEditorWikilinkCompletionTitles(
      noteEditorSessionCache,
      vaultNoteRelativePaths
        .map((vaultNoteRelativePath) => {
          const vaultNoteTitle = getVaultNoteTitle(vaultNoteRelativePath)
          return (vaultNoteTitleCounts.get(vaultNoteTitle) ?? 0) > 1 ? vaultNoteRelativePath.replace(/\.md$/i, '') : vaultNoteTitle
        })
        .sort((firstTitle, secondTitle) => firstTitle.localeCompare(secondTitle, undefined, { sensitivity: 'base', numeric: true })),
    )
  }, [noteEditorSessionCache, vaultNoteRelativePaths])

  const activateWikilink = useCallback(
    (wikilinkTargetNoteName: string) => {
      void openOrCreateVaultNoteForWikilinkTarget(resolveWikilinkTarget(wikilinkTargetNoteName, activeVaultNoteRelativePath), wikilinkTargetNoteName)
    },
    [activeVaultNoteRelativePath, openOrCreateVaultNoteForWikilinkTarget, resolveWikilinkTarget],
  )

  useEffect(() => {
    // MD View draws wikilinks itself; it asks here whether a link's note exists and what a click does.
    setPapelizNoteEditorMdViewWikilinkHandlers(noteEditorSessionCache, {
      isWikilinkTargetResolved: (wikilinkTargetNoteName) => resolveWikilinkTarget(wikilinkTargetNoteName, activeVaultNoteRelativePath) !== null,
      activateWikilinkTarget: activateWikilink,
    })
  }, [activateWikilink, activeVaultNoteRelativePath, noteEditorSessionCache, resolveWikilinkTarget])

  useEffect(() => {
    // Opening an inline edit from the editor: remember the passage and the note it is in.
    setPapelizNoteEditorInlineEditHandlers(noteEditorSessionCache, {
      openInlineEdit: (editorView, inlineEditRange) =>
        usePapelizInlineEditStore
          .getState()
          .openInlineEdit(
            editorView,
            editorView.state.sliceDoc(inlineEditRange.inlineEditFrom, inlineEditRange.inlineEditTo),
            activeVaultNoteRelativePath === null ? '' : getVaultNoteTitle(activeVaultNoteRelativePath),
          ),
    })
  }, [activeVaultNoteRelativePath, noteEditorSessionCache])

  useEffect(() => {
    // A right-click in the note opens its context menu here.
    setPapelizNoteEditorContextMenuHandlers(noteEditorSessionCache, {
      openNoteContextMenu: (noteEditorView, menuAnchorLeft, menuAnchorTop) => {
        const workspaceState = usePapelizWorkspaceStore.getState()
        setNoteContextMenuRequest({
          noteEditorView,
          menuAnchorLeft,
          menuAnchorTop,
          requestedVaultNoteRelativePath: workspaceState.activeVaultNoteRelativePath,
          requestedNoteViewMode: workspaceState.noteViewMode,
          requestedWhileNoteEditingLocked: isNoteEditingLockedRef.current,
        })
      },
    })
  }, [noteEditorSessionCache])

  const askAssistantAboutSelectionInPanel = useCallback(
    (selectedText: string) => {
      if (activeVaultNoteRelativePath === null) return
      // With text selected, the question is about that text; otherwise about the note.
      if (selectedText.trim().length > 0) {
        usePapelizAssistantConversationStore.getState().setPendingSelectionContext({ vaultNoteRelativePath: activeVaultNoteRelativePath, selectedText })
      }
      usePapelizWorkspaceStore.getState().setAssistantPanelOpen(true)
      usePapelizAssistantPanelUiStore.getState().setAssistantPanelTab('chat')
      usePapelizAssistantPanelUiStore.getState().requestComposerFocus()
    },
    [activeVaultNoteRelativePath],
  )

  useEffect(() => {
    // An inline edit belongs to one note in one view; switching away closes it.
    return () => usePapelizInlineEditStore.getState().closeInlineEdit()
  }, [activeVaultNoteRelativePath, noteViewMode, isNoteEditingLocked])

  const activateRelativeNoteLink = useCallback(
    (linkHref: string) => {
      if (activeVaultNoteRelativePath === null) return
      const linkedVaultEntryRelativePath = resolveRelativeNoteLinkHref(activeVaultNoteRelativePath, linkHref)
      const linkedVaultNoteRelativePath =
        linkedVaultEntryRelativePath === null
          ? undefined
          : vaultNoteRelativePaths.find(
              (vaultNoteRelativePath) =>
                vaultNoteRelativePath.toLowerCase() === linkedVaultEntryRelativePath.toLowerCase() ||
                vaultNoteRelativePath.toLowerCase() === `${linkedVaultEntryRelativePath.toLowerCase()}.md`,
            )
      if (linkedVaultNoteRelativePath === undefined) {
        const linkOpenIssueLog = startPapelizWorkspaceIssueLog('notes')
        const linkOpenFailureReason = readPapelizWorkspaceNoticeFailureReason('Note Not Found')
        linkOpenIssueLog.addIssueStep(`Asked to open “${linkHref.replace(/\.md$/i, '')}” from a link`)
        linkOpenIssueLog.addIssueStep('No note in this vault has that name', 'error')
        linkOpenIssueLog.addIssueFailure('not-found', linkOpenFailureReason.issueFailureMessage)
        showWorkspaceIssueNotice(describePapelizNoteOpenFailedNotice(linkHref.replace(/\.md$/i, ''), linkOpenFailureReason), linkOpenIssueLog)
        return
      }
      void openVaultNote(linkedVaultNoteRelativePath)
    },
    [activeVaultNoteRelativePath, openVaultNote, showWorkspaceIssueNotice, vaultNoteRelativePaths],
  )

  // Ctrl+scroll over the note zooms it, as in a document editor, instead of zooming the whole page
  // (Cmd+scroll on a Mac; a trackpad pinch arrives as Ctrl+scroll). A pinch sends many small steps,
  // added up into whole zoom steps.
  useEffect(() => {
    let accumulatedNoteZoomWheelDelta = 0
    const zoomNoteOnModifiedWheel = (wheelEvent: WheelEvent) => {
      if (!(wheelEvent.ctrlKey || wheelEvent.metaKey)) return
      if (!(wheelEvent.target instanceof Element) || wheelEvent.target.closest('#papeliz-note-panel') === null) return
      wheelEvent.preventDefault()
      accumulatedNoteZoomWheelDelta += wheelEvent.deltaY
      if (Math.abs(accumulatedNoteZoomWheelDelta) < papelizNoteZoomWheelStepDelta) return
      usePapelizNoteTypographyStore.getState().stepNoteZoomPercent(accumulatedNoteZoomWheelDelta < 0 ? 'in' : 'out')
      accumulatedNoteZoomWheelDelta = 0
    }
    window.addEventListener('wheel', zoomNoteOnModifiedWheel, { passive: false })
    return () => window.removeEventListener('wheel', zoomNoteOnModifiedWheel)
  }, [])

  // A text file (anything open that isn't a `.md` note) has only MD Code, in an editor of its own.
  const isActiveVaultTabTextFile = usePapelizWorkspaceStore(selectIsVaultTextFileTabInFront)
  const readOnlyNoteTypingNotice =
    activeVaultNoteRelativePath === null || activeVaultNoteEditingLock === null ? null : describeLockedNoteTyping(activeVaultNoteEditingLock, activeVaultNoteRelativePath)
  const readOnlyNoteTypingMessage = readOnlyNoteTypingNotice?.workspaceNoticeWords ?? null
  const readOnlyNoteTypingLogLine =
    activeVaultNoteRelativePath === null || activeVaultNoteEditingLock === null ? null : describeLockedNoteTypingLogLine(activeVaultNoteEditingLock, activeVaultNoteRelativePath)
  const readOnlyNoteTypingNoticeRef = useRef({ readOnlyNoteTypingNotice, readOnlyNoteTypingLogLine, activeVaultNoteRelativePath })
  useEffect(() => {
    readOnlyNoteTypingNoticeRef.current = { readOnlyNoteTypingNotice, readOnlyNoteTypingLogLine, activeVaultNoteRelativePath }
  })

  // Typing into a note that can't be changed says why, at most every few seconds: in MD Code's
  // read-only editor, or after a click in MD View's locked page, which takes no focus.
  useEffect(() => {
    if (readOnlyNoteTypingMessage === null) return
    let wasLastPointerDownInNote = false
    let lockedNoteTypingNoticeShownAt = Number.NEGATIVE_INFINITY
    const rememberPointerDownPlace = (pointerEvent: PointerEvent) => {
      wasLastPointerDownInNote = pointerEvent.target instanceof Element && pointerEvent.target.closest('#papeliz-note-panel') !== null
    }
    const explainLockedNoteTyping = (keyboardEvent: KeyboardEvent) => {
      if (!isNoteTypingKey(keyboardEvent)) return
      const keyTarget = keyboardEvent.target
      const isTypingIntoNote =
        keyTarget instanceof Element && keyTarget.closest('#papeliz-note-panel') !== null && keyTarget.closest('input, textarea, select, button, a') === null
      if (!isTypingIntoNote && !(keyTarget === document.body && wasLastPointerDownInNote)) return
      if (performance.now() - lockedNoteTypingNoticeShownAt < papelizLockedNoteTypingNoticeGapMilliseconds) return
      lockedNoteTypingNoticeShownAt = performance.now()
      const lockedTypingNotice = readOnlyNoteTypingNoticeRef.current
      if (lockedTypingNotice.readOnlyNoteTypingNotice === null || lockedTypingNotice.activeVaultNoteRelativePath === null) return
      const lockedTypingIssueLog = startPapelizWorkspaceIssueLog('locks')
      lockedTypingIssueLog.addIssueStep(`Asked to edit “${getVaultNoteTitle(lockedTypingNotice.activeVaultNoteRelativePath)}”`)
      lockedTypingIssueLog.addIssueStep(lockedTypingNotice.readOnlyNoteTypingLogLine ?? 'It can’t be changed', 'warn')
      // A file opened on its own offers Add to a Vault…, which makes it editable.
      showWorkspaceIssueNotice(
        lockedTypingNotice.readOnlyNoteTypingNotice,
        lockedTypingIssueLog,
        usePapelizWorkspaceStore.getState().openVault?.papelizVaultAdapter.papelizVaultKind === 'single-file-read-only'
          ? { workspaceNoticeActionLabel: 'Add to a Vault…', onWorkspaceNoticeAction: requestPapelizSingleFileAddToVault }
          : undefined,
      )
    }
    window.addEventListener('pointerdown', rememberPointerDownPlace, true)
    window.addEventListener('keydown', explainLockedNoteTyping, true)
    return () => {
      window.removeEventListener('pointerdown', rememberPointerDownPlace, true)
      window.removeEventListener('keydown', explainLockedNoteTyping, true)
    }
  }, [readOnlyNoteTypingMessage, showWorkspaceIssueNotice])

  if (openVault === null) return null

  if (activeVaultNoteRelativePath === null || activeLoadedVaultNote === undefined) {
    // An empty vault has nothing in the list to pick.
    const isVaultWithoutNotes =
      vaultTreeLoadState === 'loaded' &&
      !vaultTreeEntries.some((vaultTreeEntry) => vaultTreeEntry.vaultEntryKind === 'note' && !isVaultRelativePathHidden(vaultTreeEntry.vaultEntryRelativePath))
    return (
      <div id="papeliz-note-panel" className="grid flex-1 place-items-center overflow-auto px-6 py-10 text-center">
        <div className="max-w-sm">
          <h2 className="text-[22px] font-medium tracking-[-0.01em]">{isVaultWithoutNotes ? 'This vault has no notes yet' : 'No note open'}</h2>
          <p className="mt-2 text-papeliz-ink-muted">{isVaultWithoutNotes ? 'Start the first one here.' : 'Pick a note from the list, or start a new one.'}</p>
          <PapelizPillButton pillButtonVariant="primary" className="mt-5" onClick={() => void createVaultNoteInFolder('')}>
            <FilePlus className="size-4" aria-hidden="true" />
            New Note
          </PapelizPillButton>
        </div>
      </div>
    )
  }

  // The note's text column (the "Aa" button's text width); MD Code adds room for its line numbers.
  const noteColumnMaxWidth = noteViewMode === 'md-code' ? 'calc(var(--papeliz-note-column-width) + 60px)' : 'var(--papeliz-note-column-width)'
  const openedThingWord = isActiveVaultTabTextFile ? 'file' : 'note'
  // A note gone from the folder can't be read again; any other failure may pass.
  const isFailedNoteStillListed = vaultTreeEntries.some((vaultTreeEntry) => vaultTreeEntry.vaultEntryRelativePath === activeVaultNoteRelativePath)

  return (
    // Keyed by note, so each note opens scrolled to its top.
    <div
      key={activeLoadedVaultNote.loadedNoteSessionId}
      id="papeliz-note-panel"
      className={`min-h-0 flex-1 overflow-y-auto px-4 sm:px-10 ${papelizNotePanelTopSpaceClassName} ${isFocusModeOn ? 'pb-64' : 'pb-24'}`}
    >
      {/* What happened to this note after a stop or in another app, with its choices (note-checks/). */}
      {/* A file opened on its own: read only, with Add to a Vault…. */}
      <PapelizSingleFileReadOnlyStrip />
      <PapelizNoteCheckStrip papelizVaultId={openVault.papelizVaultId} vaultNoteRelativePath={activeVaultNoteRelativePath} />

      {activeLoadedVaultNote.noteLoadState === 'loading' && <PapelizLoadingCoverCard loadingWords={`Opening the ${openedThingWord}`} loadingCoverPlacement="in-place" />}

      {activeLoadedVaultNote.noteLoadState === 'load-failed' && (
        <div role="alert" className="mx-auto max-w-[720px] rounded-2xl bg-papeliz-diff-removed px-5 py-4 text-papeliz-diff-removed-ink">
          <p className="font-semibold">This {openedThingWord} couldn’t be opened.</p>
          <p className="mt-1 text-sm">{activeLoadedVaultNote.noteLoadErrorMessage}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            {isFailedNoteStillListed && (
              <PapelizPillButton pillButtonSize="small" className="bg-papeliz-surface" onClick={() => void openVaultNote(activeVaultNoteRelativePath)}>
                <RotateCw className="size-[13px]" aria-hidden="true" />
                Try Again
              </PapelizPillButton>
            )}
            <PapelizPillButton pillButtonSize="small" className="bg-papeliz-surface" onClick={() => void closeVaultNoteTab(activeVaultNoteRelativePath)}>
              <X className="size-[13px]" aria-hidden="true" />
              Close Tab
            </PapelizPillButton>
          </div>
        </div>
      )}

      {/* A note Sync holds as zero bytes: its broken bytes aren't shown, only a quiet line until it's back. It stays
          read-only all the same. */}
      {activeLoadedVaultNote.noteLoadState === 'loaded' && isActiveNoteHeldAsZeroBytes && (
        <p data-papeliz-damaged-note-text-placeholder="" className="mx-auto mt-1.5 text-[15px] text-papeliz-ink-subtle" style={{ maxWidth: noteColumnMaxWidth }}>
          {papelizDamagedNoteWords.textPlaceholder}
        </p>
      )}

      {activeLoadedVaultNote.noteLoadState === 'loaded' && !isActiveNoteHeldAsZeroBytes && isActiveVaultTabTextFile && (
        <div className="papeliz-note-view-enter mx-auto" style={{ maxWidth: noteColumnMaxWidth }}>
          <PapelizVaultTextFileEditor
            key={activeLoadedVaultNote.loadedNoteSessionId}
            loadedNoteSessionId={activeLoadedVaultNote.loadedNoteSessionId}
            vaultTextFileText={activeLoadedVaultNote.draftVaultNoteText}
            vaultTextFileLanguage={isVaultJsonFileName(getVaultEntryName(activeVaultNoteRelativePath)) ? 'json' : 'plain-text'}
            editorStatesByLoadedNoteSessionId={noteEditorSessionCache.editorStatesByLoadedNoteSessionId}
            isVaultTextFileEditingLocked={isNoteEditingLocked}
            shouldRetainEditorStateForSession={shouldRetainEditorStateForSession}
            onVaultTextFileTextChange={updateVaultNoteDraftText}
          />
        </div>
      )}

      {activeLoadedVaultNote.noteLoadState === 'loaded' &&
        !isActiveNoteHeldAsZeroBytes &&
        !isActiveVaultTabTextFile &&
        (noteViewMode === 'md-view' && isNoteEditingLocked ? (
          <div className="papeliz-note-view-enter">
            <PapelizMdViewRenderedPage
              vaultNoteText={activeLoadedVaultNote.draftVaultNoteText}
              vaultNoteRelativePath={activeVaultNoteRelativePath}
              resolveWikilinkTarget={resolveWikilinkTarget}
              onWikilinkActivate={activateWikilink}
              onRelativeNoteLinkActivate={activateRelativeNoteLink}
            />
          </div>
        ) : (
          <div
            key={noteViewMode}
            className="papeliz-note-view-enter mx-auto"
            style={{ maxWidth: noteColumnMaxWidth }}
          >
            <PapelizNoteEditor
              loadedNoteSessionId={activeLoadedVaultNote.loadedNoteSessionId}
              papelizVaultId={openVault.papelizVaultId}
              vaultNoteText={activeLoadedVaultNote.draftVaultNoteText}
              noteEditorSessionCache={noteEditorSessionCache}
              noteViewMode={noteViewMode}
              isNoteEditingLocked={isNoteEditingLocked}
              onVaultNoteTextChange={updateVaultNoteDraftText}
            />
            {inlineEditEditorView !== null && inlineEditEditorView === noteEditorSessionCache.activeNoteEditorView.current && (
              <PapelizAssistantInlineEditCard
                inlineEditHostElement={noteEditorSessionCache.inlineEditHostElement}
                vaultNoteRelativePath={activeVaultNoteRelativePath}
              />
            )}
            {noteContextMenuRequest !== null &&
              noteContextMenuRequest.requestedVaultNoteRelativePath === activeVaultNoteRelativePath &&
              noteContextMenuRequest.requestedNoteViewMode === noteViewMode &&
              !(isNoteEditingLocked && !noteContextMenuRequest.requestedWhileNoteEditingLocked) && (
              <PapelizNoteContextMenu
                noteEditorView={noteContextMenuRequest.noteEditorView}
                menuAnchorLeft={noteContextMenuRequest.menuAnchorLeft}
                menuAnchorTop={noteContextMenuRequest.menuAnchorTop}
                isEditWithAssistantAvailable={canOfferPapelizInlineEdit(noteContextMenuRequest.noteEditorView.state)}
                onEditWithAssistant={() =>
                  void openPapelizInlineEditForSelection(noteContextMenuRequest.noteEditorView, noteEditorSessionCache.inlineEditHandlers)
                }
                onAskAssistantInPanel={askAssistantAboutSelectionInPanel}
                onNoteContextMenuProblem={(problemMessage) => showWorkspaceNotice('error', problemMessage)}
                onNoteContextMenuClose={() => setNoteContextMenuRequest(null)}
              />
            )}
          </div>
        ))}
    </div>
  )
}
