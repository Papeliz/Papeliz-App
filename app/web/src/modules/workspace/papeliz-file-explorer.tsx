import {
  ArrowDown,
  ArrowUp,
  ChevronRight,
  Eye,
  EyeOff,
  ClipboardPaste,
  Copy,
  CopyPlus,
  Ellipsis,
  FileBraces,
  FileCode,
  FilePlus,
  FileText,
  Folder,
  FolderPlus,
  FolderSearch,
  GripVertical,
  Lock,
  LockOpen,
  Palette,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Trash2,
} from 'lucide-react'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type DragEvent, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react'
import type { PapelizVaultSearchResult } from '../search/papeliz-vault-search-core'
import { splitVaultSearchSnippetAtMatchedWords } from '../search/papeliz-vault-search-snippets'
import { usePapelizShowInFileManager } from '../desktop/papeliz-desktop-show-in-file-manager'
import { PapelizIconButton } from '../ui/papeliz-buttons'
import { joinPapelizClassNames } from '../ui/papeliz-class-names'
import { papelizCutNameAttributeName, usePapelizCutNameTooltip } from '../ui/papeliz-cut-name-tooltip'
import { PapelizNoteCheckFileListLabel } from '../note-checks/papeliz-note-check-file-list-label'
import { PapelizConfirmDialog } from '../ui/papeliz-confirm-dialog'
import { PapelizLoadingCoverCard } from '../ui/papeliz-loading-cover-card'
import { listPapelizSyncNoteVersionHistoryMenuItems, usePapelizSyncNoteVersionHistoryOffered } from '../sync/papeliz-sync-note-version-history-menu-item'
import { PapelizPopoverMenu, type PapelizPopoverMenuItem, type PapelizPopoverMenuItemLabelPart, type PapelizPopoverMenuPosition } from '../ui/papeliz-popover-menu'
import type { PapelizVaultEntryKind, PapelizVaultTreeEntry } from '../vault/papeliz-vault-adapter'
import {
  getVaultEntryName,
  getVaultEntryParentFolderRelativePath,
  getVaultNoteTitle,
  isVaultNoteFileName,
  isVaultRelativePathHidden,
  isVaultRelativePathInTrash,
  papelizVaultRootFolderRelativePath,
  papelizVaultTrashFolderName,
  pickFreeVaultEntryName,
} from '../vault/papeliz-vault-relative-paths'
import { isVaultJsonFileName } from '../vault/papeliz-vault-text-files'
import { usePapelizFileExplorerSearchRequestStore } from './papeliz-file-explorer-search-request-store'
import { PapelizFileListHeaderSolidButton } from './papeliz-file-list-header-solid-button'
import { getPapelizVaultSearchClient, usePapelizVaultKnowledgeStore } from './papeliz-vault-knowledge-store'
import { listVaultFolderEntryNamesInOrder, sortVaultFolderEntries, type PapelizVaultEntryOrder, type PapelizVaultEntryPlacement } from './papeliz-vault-entry-order'
import { PapelizVaultEntryLookPanel } from './papeliz-vault-entry-look-panel'
import { PapelizVaultImportButton } from './papeliz-vault-import-button'
import { PapelizVaultSwitcher } from './papeliz-vault-switcher'
import { describePapelizVaultEntryLookColor, papelizVaultEntryLookIcons } from './papeliz-vault-entry-looks'
import { startPapelizWorkspaceIssueLog } from './papeliz-workspace-issue-log-store'
import {
  describePapelizFolderCreateFailedNotice,
  describePapelizNoteRenameFailedNotice,
  readPapelizWorkspaceNoticeFailureReason,
  readPapelizWorkspaceNoticeFailureReasonFromSentence,
} from './papeliz-workspace-notice-catalogue'
import { usePapelizWorkspaceStore } from './papeliz-workspace-store'

interface PapelizFileExplorerTreeNode {
  vaultEntryRelativePath: string
  vaultEntryKind: PapelizVaultEntryKind
  childTreeNodes: PapelizFileExplorerTreeNode[]
}

function buildFileExplorerTree(vaultTreeEntries: readonly PapelizVaultTreeEntry[], vaultEntryOrder: PapelizVaultEntryOrder): PapelizFileExplorerTreeNode[] {
  const rootTreeNodes: PapelizFileExplorerTreeNode[] = []
  const folderTreeNodesByRelativePath = new Map<string, PapelizFileExplorerTreeNode>()
  // Parents sort before their children, so every folder exists before its entries arrive.
  const vaultTreeEntriesByDepth = [...vaultTreeEntries].sort(
    (firstEntry, secondEntry) => firstEntry.vaultEntryRelativePath.split('/').length - secondEntry.vaultEntryRelativePath.split('/').length,
  )
  for (const vaultTreeEntry of vaultTreeEntriesByDepth) {
    const treeNode: PapelizFileExplorerTreeNode = { ...vaultTreeEntry, childTreeNodes: [] }
    if (vaultTreeEntry.vaultEntryKind === 'folder') folderTreeNodesByRelativePath.set(vaultTreeEntry.vaultEntryRelativePath, treeNode)
    const parentFolderRelativePath = getVaultEntryParentFolderRelativePath(vaultTreeEntry.vaultEntryRelativePath)
    const parentTreeNode = folderTreeNodesByRelativePath.get(parentFolderRelativePath)
    if (parentFolderRelativePath !== papelizVaultRootFolderRelativePath && parentTreeNode !== undefined) parentTreeNode.childTreeNodes.push(treeNode)
    else rootTreeNodes.push(treeNode)
  }
  // Each folder in the order the file list keeps for it (folders first, then by name, by default).
  const sortTreeNodes = (treeNodes: PapelizFileExplorerTreeNode[], vaultFolderRelativePath: string): PapelizFileExplorerTreeNode[] =>
    sortVaultFolderEntries(treeNodes, vaultFolderRelativePath, vaultEntryOrder).map((treeNode) => ({
      ...treeNode,
      childTreeNodes: sortTreeNodes(treeNode.childTreeNodes, treeNode.vaultEntryRelativePath),
    }))
  return sortTreeNodes(rootTreeNodes, papelizVaultRootFolderRelativePath)
}

function getVaultEntryDisplayName(vaultEntryRelativePath: string, vaultEntryKind: PapelizVaultEntryKind): string {
  return vaultEntryKind === 'note' ? getVaultNoteTitle(vaultEntryRelativePath) : getVaultEntryName(vaultEntryRelativePath)
}

// Paste's label, "Paste “<name>” Here", with the copied note's or folder's name cut to fit the menu.
function buildPasteHereMenuItemLabelParts(copiedVaultEntryDisplayName: string): PapelizPopoverMenuItemLabelPart[] {
  return [
    { labelPartText: 'Paste “', isLabelPartName: false },
    { labelPartText: copiedVaultEntryDisplayName, isLabelPartName: true },
    { labelPartText: '” Here', isLabelPartName: false },
  ]
}
function focusNoteEditorText(): void {
  requestAnimationFrame(() => document.querySelector<HTMLElement>('.papeliz-note-editor .cm-content')?.focus())
}

function focusFileExplorerRow(vaultEntryRelativePath: string): void {
  requestAnimationFrame(() =>
    document.querySelector<HTMLElement>(`[data-papeliz-vault-entry-path="${CSS.escape(vaultEntryRelativePath)}"]`)?.focus(),
  )
}

// The drag data of a note or folder moved inside the file list.
const papelizVaultEntryDragDataType = 'application/x-papeliz-vault-entry'
// How long a drag rests on a closed folder before it opens.
const papelizFolderAutoExpandDelayMilliseconds = 700
// How long a folder's rows take to slide open or shut.
const papelizFolderChildrenSlideMilliseconds = 280
// How long the open note's highlight glides to a newly opened note (as in papeliz-webapp.css).
const papelizActiveNoteHighlightGlideMilliseconds = 320

// Where a dragged entry would land, and how the list shows it: a line before or after a row, a
// folder lit up, or (no row) the whole list for the top of the vault.
interface PapelizVaultEntryDropTarget {
  targetVaultFolderRelativePath: string
  vaultEntryPlacement: PapelizVaultEntryPlacement
  dropIndicatorVaultEntryRelativePath: string | null
  dropIndicatorKind: 'line-before' | 'line-after' | 'into-folder'
}

interface PapelizFileExplorerMenuState {
  menuPosition: PapelizPopoverMenuPosition
  menuVaultEntry: PapelizVaultTreeEntry
}

interface PapelizFileExplorerProps {
  // Shown between the notes and the vault switcher: Outline and Backlinks (papeliz-file-list-this-note-section.tsx).
  fileListFootSection?: ReactNode
}

// The file list on the left: Notes with its count, Show Hidden, New and Import; then folders and notes,
// with create, rename and move-to-trash; at the foot the open note's Outline and Backlinks, and the
// vault switcher with the vault's name (papeliz-vault-switcher.tsx).
export function PapelizFileExplorer({ fileListFootSection }: PapelizFileExplorerProps) {
  const openVault = usePapelizWorkspaceStore((workspaceState) => workspaceState.openVault)
  // A synced vault's notes have Version History in their menu.
  const openPapelizVaultId = openVault?.papelizVaultId ?? null
  const isNoteVersionHistoryOffered = usePapelizSyncNoteVersionHistoryOffered(openPapelizVaultId)
  const listedVaultTreeEntries = usePapelizWorkspaceStore((workspaceState) => workspaceState.vaultTreeEntries)
  const areHiddenVaultEntriesShown = usePapelizWorkspaceStore((workspaceState) => workspaceState.areHiddenVaultEntriesShown)
  const setHiddenVaultEntriesShown = usePapelizWorkspaceStore((workspaceState) => workspaceState.setHiddenVaultEntriesShown)
  // Hidden folders and notes (the AI Assistant's `.csessions`, `.trash`, …) show only with Show Hidden.
  const vaultTreeEntries = useMemo(
    () =>
      areHiddenVaultEntriesShown
        ? listedVaultTreeEntries
        : listedVaultTreeEntries.filter((listedVaultTreeEntry) => !isVaultRelativePathHidden(listedVaultTreeEntry.vaultEntryRelativePath)),
    [areHiddenVaultEntriesShown, listedVaultTreeEntries],
  )
  const vaultTreeLoadState = usePapelizWorkspaceStore((workspaceState) => workspaceState.vaultTreeLoadState)
  const activeVaultNoteRelativePath = usePapelizWorkspaceStore((workspaceState) => workspaceState.activeVaultNoteRelativePath)
  const openVaultNote = usePapelizWorkspaceStore((workspaceState) => workspaceState.openVaultNote)
  const createVaultNoteInFolder = usePapelizWorkspaceStore((workspaceState) => workspaceState.createVaultNoteInFolder)
  const createVaultFolderInFolder = usePapelizWorkspaceStore((workspaceState) => workspaceState.createVaultFolderInFolder)
  const moveVaultEntryToTrash = usePapelizWorkspaceStore((workspaceState) => workspaceState.moveVaultEntryToTrash)
  const startRenamingVaultEntry = usePapelizWorkspaceStore((workspaceState) => workspaceState.startRenamingVaultEntry)
  const showWorkspaceNotice = usePapelizWorkspaceStore((workspaceState) => workspaceState.showWorkspaceNotice)
  // Show in Explorer (Finder, or Folder on Linux): only in the desktop app, for a vault kept in a folder on disk.
  const showInFileManager = usePapelizShowInFileManager(openVault?.papelizVaultAdapter ?? null)

  const [noteNameFilterText, setNoteNameFilterText] = useState('')
  const noteSearchInputRef = useRef<HTMLInputElement>(null)
  // A search asked for from elsewhere (a #tag clicked in MD View) fills the box and gives it focus. A
  // finger's tap leaves focus where it was, so the phone's keyboard doesn't cover the results.
  const pendingFileExplorerSearchRequest = usePapelizFileExplorerSearchRequestStore((searchRequestState) => searchRequestState.pendingFileExplorerSearchRequest)
  const clearPendingFileExplorerSearchRequest = usePapelizFileExplorerSearchRequestStore((searchRequestState) => searchRequestState.clearPendingFileExplorerSearchRequest)
  const [takenFileExplorerSearchRequestNumber, setTakenFileExplorerSearchRequestNumber] = useState(0)
  if (pendingFileExplorerSearchRequest !== null && pendingFileExplorerSearchRequest.fileExplorerSearchRequestNumber !== takenFileExplorerSearchRequestNumber) {
    setTakenFileExplorerSearchRequestNumber(pendingFileExplorerSearchRequest.fileExplorerSearchRequestNumber)
    setNoteNameFilterText(pendingFileExplorerSearchRequest.fileExplorerSearchQueryText)
  }
  useEffect(() => {
    if (pendingFileExplorerSearchRequest === null) return
    if (!window.matchMedia('(pointer: coarse)').matches) noteSearchInputRef.current?.focus()
    clearPendingFileExplorerSearchRequest()
  }, [pendingFileExplorerSearchRequest, clearPendingFileExplorerSearchRequest])
  const [fileExplorerMenuState, setFileExplorerMenuState] = useState<PapelizFileExplorerMenuState | null>(null)
  // Color and Icon, opened from a row's menu where the menu was.
  const [vaultEntryLookPanelState, setVaultEntryLookPanelState] = useState<PapelizFileExplorerMenuState | null>(null)
  const [vaultEntryAwaitingTrash, setVaultEntryAwaitingTrash] = useState<PapelizVaultTreeEntry | null>(null)
  // A note or folder being dragged, and the folder it would land in ('' is the top of the vault).
  const [draggedVaultEntry, setDraggedVaultEntry] = useState<PapelizVaultTreeEntry | null>(null)
  const [vaultEntryDropTarget, setVaultEntryDropTarget] = useState<PapelizVaultEntryDropTarget | null>(null)
  const vaultEntryOrder = usePapelizWorkspaceStore((workspaceState) => workspaceState.vaultEntryOrder)
  const placeVaultEntryInFolder = usePapelizWorkspaceStore((workspaceState) => workspaceState.placeVaultEntryInFolder)
  const lockedVaultEntryRelativePaths = usePapelizWorkspaceStore((workspaceState) => workspaceState.lockedVaultEntryRelativePaths)
  const setVaultEntryEditingLocked = usePapelizWorkspaceStore((workspaceState) => workspaceState.setVaultEntryEditingLocked)
  const copiedVaultEntry = usePapelizWorkspaceStore((workspaceState) => workspaceState.copiedVaultEntry)
  const duplicateVaultEntry = usePapelizWorkspaceStore((workspaceState) => workspaceState.duplicateVaultEntry)
  const copyVaultEntryForPaste = usePapelizWorkspaceStore((workspaceState) => workspaceState.copyVaultEntryForPaste)
  const pasteCopiedVaultEntry = usePapelizWorkspaceStore((workspaceState) => workspaceState.pasteCopiedVaultEntry)
  const moveVaultEntryUpOrDown = usePapelizWorkspaceStore((workspaceState) => workspaceState.moveVaultEntryUpOrDown)
  const restoreVaultEntryFromTrash = usePapelizWorkspaceStore((workspaceState) => workspaceState.restoreVaultEntryFromTrash)
  const newVaultFolderParentRelativePath = usePapelizWorkspaceStore((workspaceState) => workspaceState.newVaultFolderParentRelativePath)
  // The menu of the list's empty space, for the top of the vault.
  const [vaultTopMenuPosition, setVaultTopMenuPosition] = useState<PapelizPopoverMenuPosition | null>(null)
  const fileListNewButtonRef = useRef<HTMLButtonElement>(null)
  const [fileListNewMenuPosition, setFileListNewMenuPosition] = useState<PapelizPopoverMenuPosition | null>(null)
  const folderAutoExpandRef = useRef<{ autoExpandVaultFolderRelativePath: string; autoExpandTimer: ReturnType<typeof setTimeout> } | null>(null)
  const fileExplorerNotesNavRef = useRef<HTMLElement>(null)
  const activeNoteHighlightRef = useRef<HTMLSpanElement>(null)
  const highlightedVaultNoteRelativePathRef = useRef<string | null>(null)
  // When the pill's glide to the note opened last ends (`performance.now()` time).
  const activeNoteHighlightGlideEndsAtRef = useRef(0)

  useEffect(() => () => clearTimeout(folderAutoExpandRef.current?.autoExpandTimer), [])

  // A new folder's name box shows in the tree, so a search in progress gives way to it.
  const [shownNewVaultFolderParentRelativePath, setShownNewVaultFolderParentRelativePath] = useState(newVaultFolderParentRelativePath)
  if (shownNewVaultFolderParentRelativePath !== newVaultFolderParentRelativePath) {
    setShownNewVaultFolderParentRelativePath(newVaultFolderParentRelativePath)
    if (newVaultFolderParentRelativePath !== null) setNoteNameFilterText('')
  }

  const fileExplorerTreeNodes = useMemo(() => buildFileExplorerTree(vaultTreeEntries, vaultEntryOrder), [vaultTreeEntries, vaultEntryOrder])
  const vaultNoteCount = useMemo(() => vaultTreeEntries.filter((vaultTreeEntry) => vaultTreeEntry.vaultEntryKind === 'note').length, [vaultTreeEntries])
  // Notes and text files whose name matches; only notes are searched by their text.
  const filteredVaultNoteEntries = useMemo(() => {
    const lowerCaseFilterText = noteNameFilterText.trim().toLowerCase()
    if (lowerCaseFilterText.length === 0) return null
    return vaultTreeEntries.filter(
      (vaultTreeEntry) =>
        vaultTreeEntry.vaultEntryKind !== 'folder' &&
        getVaultEntryDisplayName(vaultTreeEntry.vaultEntryRelativePath, vaultTreeEntry.vaultEntryKind).toLowerCase().includes(lowerCaseFilterText),
    )
  }, [noteNameFilterText, vaultTreeEntries])
  const [noteTextSearchResults, setNoteTextSearchResults] = useState<PapelizVaultSearchResult[]>([])
  const vaultSearchIndexVersion = usePapelizVaultKnowledgeStore((knowledgeState) => knowledgeState.vaultSearchIndexVersion)

  useEffect(() => {
    // Full-text search runs a moment after typing stops, and again when the index changes (a note
    // edited, added or removed), so results never show text a note no longer has. A newer run
    // cancels the older one's timer and drops its answer. Notes already matched by name are left out.
    const searchQueryText = noteNameFilterText.trim()
    if (searchQueryText.length < 2) return
    let isSearchStillWanted = true
    const searchTimer = setTimeout(() => {
      void getPapelizVaultSearchClient()
        .searchVaultNotes(searchQueryText, 20)
        .then((vaultSearchResults) => {
          if (isSearchStillWanted) setNoteTextSearchResults(vaultSearchResults)
        })
    }, 150)
    return () => {
      isSearchStillWanted = false
      clearTimeout(searchTimer)
    }
  }, [noteNameFilterText, vaultSearchIndexVersion])

  // The open note's highlight: one pill behind the rows that glides to the note opened next. When
  // the note's own row moves (a folder above sliding open or shut, the panel resized) the pill
  // follows it at once, and it hides while the note's folder slides shut. Placed straight on the
  // element, so a move never re-renders the list; it shows without gliding the first time.
  useLayoutEffect(() => {
    const notesNavElement = fileExplorerNotesNavRef.current
    const activeNoteHighlightElement = activeNoteHighlightRef.current
    if (notesNavElement === null || activeNoteHighlightElement === null) return
    const placeActiveNoteHighlight = () => {
      const activeNoteRowButton = notesNavElement.querySelector<HTMLElement>('button[aria-current="page"][data-papeliz-vault-entry-path]')
      const activeNoteRowElement = activeNoteRowButton?.parentElement
      if (
        activeNoteRowButton === null ||
        activeNoteRowElement === null ||
        activeNoteRowElement === undefined ||
        activeNoteRowElement.closest('[data-papeliz-folder-children-drawn-shut="true"]') !== null
      ) {
        activeNoteHighlightElement.dataset.papelizActiveNoteHighlightShown = 'false'
        activeNoteHighlightElement.dataset.papelizActiveNoteHighlightGliding = 'false'
        highlightedVaultNoteRelativePathRef.current = null
        return
      }
      const activeNoteRowRelativePath = activeNoteRowButton.dataset.papelizVaultEntryPath ?? null
      const isSameNoteHighlighted = highlightedVaultNoteRelativePathRef.current === activeNoteRowRelativePath
      const notesNavRect = notesNavElement.getBoundingClientRect()
      const activeNoteRowRect = activeNoteRowElement.getBoundingClientRect()
      const highlightLeft = activeNoteRowRect.left - notesNavRect.left + notesNavElement.scrollLeft
      const highlightTop = activeNoteRowRect.top - notesNavRect.top + notesNavElement.scrollTop
      const highlightTransform = `translate(${highlightLeft}px, ${highlightTop}px)`
      const highlightWidth = `${activeNoteRowRect.width}px`
      const highlightHeight = `${activeNoteRowRect.height}px`
      // Nothing moved (an observer firing again just after a note opened): leave the pill as it is,
      // so a glide on its way isn't cut short.
      if (
        isSameNoteHighlighted &&
        activeNoteHighlightElement.style.transform === highlightTransform &&
        activeNoteHighlightElement.style.width === highlightWidth &&
        activeNoteHighlightElement.style.height === highlightHeight
      ) {
        return
      }
      if (activeNoteHighlightElement.dataset.papelizActiveNoteHighlightShown === 'true') {
        // A new note glides; the same note's row moving follows at once, unless its glide is still on
        // its way, which then carries on to the row's new place.
        const isGlideUnderway = performance.now() < activeNoteHighlightGlideEndsAtRef.current
        activeNoteHighlightElement.dataset.papelizActiveNoteHighlightGliding = isSameNoteHighlighted && !isGlideUnderway ? 'false' : 'true'
        if (!isSameNoteHighlighted) activeNoteHighlightGlideEndsAtRef.current = performance.now() + papelizActiveNoteHighlightGlideMilliseconds
      }
      highlightedVaultNoteRelativePathRef.current = activeNoteRowRelativePath
      activeNoteHighlightElement.style.transform = highlightTransform
      activeNoteHighlightElement.style.width = highlightWidth
      activeNoteHighlightElement.style.height = highlightHeight
      if (activeNoteHighlightElement.dataset.papelizActiveNoteHighlightShown !== 'true') {
        activeNoteHighlightElement.dataset.papelizActiveNoteHighlightShown = 'true'
        // The first place is set without gliding; reading the size makes the browser take it as the
        // start before gliding is turned on.
        void activeNoteHighlightElement.offsetWidth
        activeNoteHighlightElement.dataset.papelizActiveNoteHighlightGliding = 'true'
      }
    }
    placeActiveNoteHighlight()
    // Rows move while a folder slides open or shut (the list's height changes on every frame), when
    // rows come and go, and when the panel is resized.
    const notesListResizeObserver = new ResizeObserver(placeActiveNoteHighlight)
    notesListResizeObserver.observe(notesNavElement)
    for (const notesListElement of notesNavElement.querySelectorAll('ul')) notesListResizeObserver.observe(notesListElement)
    const notesListMutationObserver = new MutationObserver(placeActiveNoteHighlight)
    notesListMutationObserver.observe(notesNavElement, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['data-papeliz-folder-children-drawn-shut'],
    })
    return () => {
      notesListResizeObserver.disconnect()
      notesListMutationObserver.disconnect()
    }
  }, [activeVaultNoteRelativePath, fileExplorerTreeNodes, filteredVaultNoteEntries])

  if (openVault === null) return null
  const noteNameMatchRelativePaths = new Set(filteredVaultNoteEntries?.map((filteredVaultNoteEntry) => filteredVaultNoteEntry.vaultEntryRelativePath))
  const noteTextOnlySearchResults =
    noteNameFilterText.trim().length < 2
      ? []
      : noteTextSearchResults.filter(
          (vaultSearchResult) =>
            !noteNameMatchRelativePaths.has(vaultSearchResult.vaultNoteRelativePath) &&
            (areHiddenVaultEntriesShown || !isVaultRelativePathHidden(vaultSearchResult.vaultNoteRelativePath)),
        )

  const folderForNewEntries =
    activeVaultNoteRelativePath === null ? papelizVaultRootFolderRelativePath : getVaultEntryParentFolderRelativePath(activeVaultNoteRelativePath)

  // Opens the file manager at a note, file or folder ('' is the vault's own folder), or says it couldn't.
  const showVaultEntryInFileManager = (vaultEntryRelativePath: string, vaultEntryDisplayName: string) => {
    showInFileManager?.showVaultEntryInFileManager(vaultEntryRelativePath).catch(() => {
      showWorkspaceNotice('error', `Couldn’t show “${vaultEntryDisplayName}” in its folder.`)
    })
  }

  const openVaultEntryMenu = (menuVaultEntry: PapelizVaultTreeEntry, menuPosition: PapelizPopoverMenuPosition) => {
    if (menuVaultEntry.vaultEntryRelativePath === papelizVaultTrashFolderName) return
    setFileExplorerMenuState({ menuPosition, menuVaultEntry })
  }

  const getVaultEntryMenuItems = (menuVaultEntry: PapelizVaultTreeEntry): PapelizPopoverMenuItem[] => {
    // In the trash, a note or folder can only go back; Papeliz changes nothing else there.
    if (isVaultRelativePathInTrash(menuVaultEntry.vaultEntryRelativePath)) {
      if (menuVaultEntry.vaultEntryRelativePath === papelizVaultTrashFolderName) return []
      return [
        {
          menuItemKey: 'restore-from-trash',
          menuItemLabel: 'Restore',
          MenuItemIcon: RotateCcw,
          onMenuItemSelect: () => void restoreVaultEntryFromTrash(menuVaultEntry.vaultEntryRelativePath, menuVaultEntry.vaultEntryKind),
        },
      ]
    }
    const vaultEntryMenuItems: PapelizPopoverMenuItem[] = []
    if (menuVaultEntry.vaultEntryKind === 'folder') {
      vaultEntryMenuItems.push(
        {
          menuItemKey: 'new-note-here',
          menuItemLabel: 'New Note Here',
          MenuItemIcon: FilePlus,
          onMenuItemSelect: () => void createVaultNoteInFolder(menuVaultEntry.vaultEntryRelativePath),
        },
        {
          menuItemKey: 'new-folder-here',
          menuItemLabel: 'New Folder Here',
          MenuItemIcon: FolderPlus,
          onMenuItemSelect: () => void createVaultFolderInFolder(menuVaultEntry.vaultEntryRelativePath),
        },
      )
    }
    // Rename, Color and Icon, the lock, then Show in Explorer and Version History; the order, the copies, and the trash
    // last.
    vaultEntryMenuItems.push({
      menuItemKey: 'rename',
      menuItemLabel: 'Rename',
      MenuItemIcon: Pencil,
      onMenuItemSelect: () => startRenamingVaultEntry(menuVaultEntry.vaultEntryRelativePath),
    })
    vaultEntryMenuItems.push({
      menuItemKey: 'color-and-icon',
      menuItemLabel: 'Color and Icon',
      MenuItemIcon: Palette,
      onMenuItemSelect: () =>
        setVaultEntryLookPanelState({ menuVaultEntry, menuPosition: fileExplorerMenuState?.menuPosition ?? { menuAnchorLeft: 16, menuAnchorTop: 120 } }),
    })
    // A locked note can be read but not changed; a locked folder locks every note in it.
    const isMenuVaultEntryLocked = lockedVaultEntryRelativePaths.includes(menuVaultEntry.vaultEntryRelativePath)
    vaultEntryMenuItems.push({
      menuItemKey: 'editing-lock',
      menuItemLabel: isMenuVaultEntryLocked ? 'Unlock Editing' : menuVaultEntry.vaultEntryKind === 'folder' ? 'Lock Editing of Its Notes' : 'Lock Editing',
      MenuItemIcon: isMenuVaultEntryLocked ? LockOpen : Lock,
      onMenuItemSelect: () => setVaultEntryEditingLocked(menuVaultEntry.vaultEntryRelativePath, !isMenuVaultEntryLocked),
    })
    // An End-to-end vault's notes are encrypted files with hidden names on disk, so they have none.
    if (showInFileManager?.areVaultEntriesShownInFileManager === true) {
      vaultEntryMenuItems.push({
        menuItemKey: 'show-in-file-manager',
        menuItemLabel: showInFileManager.showInFileManagerLabel,
        MenuItemIcon: FolderSearch,
        onMenuItemSelect: () =>
          showVaultEntryInFileManager(menuVaultEntry.vaultEntryRelativePath, getVaultEntryDisplayName(menuVaultEntry.vaultEntryRelativePath, menuVaultEntry.vaultEntryKind)),
      })
    }
    vaultEntryMenuItems.push(...listPapelizSyncNoteVersionHistoryMenuItems(isNoteVersionHistoryOffered, openPapelizVaultId, menuVaultEntry))
    const siblingVaultEntryNames = listVaultFolderEntryNamesInOrder(
      vaultTreeEntries,
      getVaultEntryParentFolderRelativePath(menuVaultEntry.vaultEntryRelativePath),
      vaultEntryOrder,
    )
    const menuVaultEntryIndex = siblingVaultEntryNames.indexOf(getVaultEntryName(menuVaultEntry.vaultEntryRelativePath))
    if (menuVaultEntryIndex > 0) {
      vaultEntryMenuItems.push({
        menuItemKey: 'move-up',
        menuItemLabel: 'Move Up',
        MenuItemIcon: ArrowUp,
        menuItemGroupHeading: 'Order',
        onMenuItemSelect: () => moveVaultEntryUpOrDown(menuVaultEntry.vaultEntryRelativePath, 'up'),
      })
    }
    if (menuVaultEntryIndex !== -1 && menuVaultEntryIndex < siblingVaultEntryNames.length - 1) {
      vaultEntryMenuItems.push({
        menuItemKey: 'move-down',
        menuItemLabel: 'Move Down',
        MenuItemIcon: ArrowDown,
        menuItemGroupHeading: menuVaultEntryIndex > 0 ? undefined : 'Order',
        onMenuItemSelect: () => moveVaultEntryUpOrDown(menuVaultEntry.vaultEntryRelativePath, 'down'),
      })
    }
    // A paste goes into the folder, or beside the note.
    const pasteTargetVaultFolderRelativePath =
      menuVaultEntry.vaultEntryKind === 'folder' ? menuVaultEntry.vaultEntryRelativePath : getVaultEntryParentFolderRelativePath(menuVaultEntry.vaultEntryRelativePath)
    vaultEntryMenuItems.push(
      {
        menuItemKey: 'duplicate',
        menuItemLabel: 'Duplicate',
        MenuItemIcon: CopyPlus,
        menuItemGroupHeading: 'Copies',
        onMenuItemSelect: () => void duplicateVaultEntry(menuVaultEntry.vaultEntryRelativePath),
      },
      {
        menuItemKey: 'copy',
        // Beside Duplicate, "Copy" alone could mean the note's text.
        menuItemLabel: menuVaultEntry.vaultEntryKind === 'folder' ? 'Copy Folder' : menuVaultEntry.vaultEntryKind === 'note' ? 'Copy Note' : 'Copy File',
        MenuItemIcon: Copy,
        onMenuItemSelect: () => copyVaultEntryForPaste(menuVaultEntry),
      },
    )
    if (copiedVaultEntry !== null) {
      const copiedVaultEntryDisplayName = getVaultEntryDisplayName(copiedVaultEntry.vaultEntryRelativePath, copiedVaultEntry.vaultEntryKind)
      vaultEntryMenuItems.push({
        menuItemKey: 'paste',
        menuItemLabel: `Paste “${copiedVaultEntryDisplayName}” Here`,
        menuItemLabelParts: buildPasteHereMenuItemLabelParts(copiedVaultEntryDisplayName),
        MenuItemIcon: ClipboardPaste,
        onMenuItemSelect: () => void pasteCopiedVaultEntry(pasteTargetVaultFolderRelativePath),
      })
    }
    vaultEntryMenuItems.push({
      menuItemKey: 'move-to-trash',
      menuItemLabel: 'Move to Trash',
      MenuItemIcon: Trash2,
      isDangerousMenuItem: true,
      menuItemGroupHeading: ' ',
      onMenuItemSelect: () => setVaultEntryAwaitingTrash(menuVaultEntry),
    })
    return vaultEntryMenuItems
  }

  // The header's New: a note or a folder beside the open note, or at the vault's top when none is open.
  const fileListNewMenuItems: PapelizPopoverMenuItem[] = [
    {
      menuItemKey: 'new-note-from-file-list-header',
      menuItemLabel: 'New Note',
      MenuItemIcon: FilePlus,
      onMenuItemSelect: () => void createVaultNoteInFolder(folderForNewEntries),
    },
    {
      menuItemKey: 'new-folder-from-file-list-header',
      menuItemLabel: 'New Folder',
      MenuItemIcon: FolderPlus,
      onMenuItemSelect: () => void createVaultFolderInFolder(folderForNewEntries),
    },
  ]

  // The top of the vault: what the header's New does, at the top, Paste when a note or folder is copied, and Show in
  // Explorer for the vault's own folder, in a group of its own.
  const getVaultTopMenuItems = (): PapelizPopoverMenuItem[] => [
    {
      menuItemKey: 'new-note-at-top',
      menuItemLabel: 'New Note',
      MenuItemIcon: FilePlus,
      onMenuItemSelect: () => void createVaultNoteInFolder(papelizVaultRootFolderRelativePath),
    },
    {
      menuItemKey: 'new-folder-at-top',
      menuItemLabel: 'New Folder',
      MenuItemIcon: FolderPlus,
      onMenuItemSelect: () => void createVaultFolderInFolder(papelizVaultRootFolderRelativePath),
    },
    ...(copiedVaultEntry === null
      ? []
      : [
          {
            menuItemKey: 'paste-at-top',
            menuItemLabel: `Paste “${getVaultEntryDisplayName(copiedVaultEntry.vaultEntryRelativePath, copiedVaultEntry.vaultEntryKind)}” Here`,
            menuItemLabelParts: buildPasteHereMenuItemLabelParts(getVaultEntryDisplayName(copiedVaultEntry.vaultEntryRelativePath, copiedVaultEntry.vaultEntryKind)),
            MenuItemIcon: ClipboardPaste,
            onMenuItemSelect: () => void pasteCopiedVaultEntry(papelizVaultRootFolderRelativePath),
          },
        ]),
    ...(showInFileManager === null
      ? []
      : [
          {
            menuItemKey: 'show-vault-folder-in-file-manager',
            menuItemLabel: showInFileManager.showInFileManagerLabel,
            MenuItemIcon: FolderSearch,
            menuItemGroupHeading: ' ',
            onMenuItemSelect: () => showVaultEntryInFileManager(papelizVaultRootFolderRelativePath, openVault.papelizVaultDisplayName),
          },
        ]),
  ]

  // A folder never goes into itself, and an entry is never placed against itself.
  const canDropAtTarget = (proposedDropTarget: PapelizVaultEntryDropTarget): boolean => {
    if (draggedVaultEntry === null) return false
    const { vaultEntryRelativePath: draggedVaultEntryRelativePath, vaultEntryKind: draggedVaultEntryKind } = draggedVaultEntry
    const { targetVaultFolderRelativePath, dropIndicatorVaultEntryRelativePath } = proposedDropTarget
    if (dropIndicatorVaultEntryRelativePath === draggedVaultEntryRelativePath) return false
    return !(
      draggedVaultEntryKind === 'folder' &&
      (targetVaultFolderRelativePath === draggedVaultEntryRelativePath || targetVaultFolderRelativePath.startsWith(`${draggedVaultEntryRelativePath}/`))
    )
  }

  const showVaultEntryDropTarget = (proposedDropTarget: PapelizVaultEntryDropTarget | null) => {
    setVaultEntryDropTarget(proposedDropTarget)
    // A drag resting on a closed folder opens it.
    const autoExpandVaultFolderRelativePath =
      proposedDropTarget?.dropIndicatorKind === 'into-folder' ? proposedDropTarget.dropIndicatorVaultEntryRelativePath : null
    if (folderAutoExpandRef.current?.autoExpandVaultFolderRelativePath === autoExpandVaultFolderRelativePath) return
    clearTimeout(folderAutoExpandRef.current?.autoExpandTimer)
    folderAutoExpandRef.current = null
    if (autoExpandVaultFolderRelativePath === null) return
    folderAutoExpandRef.current = {
      autoExpandVaultFolderRelativePath,
      autoExpandTimer: setTimeout(() => {
        const workspaceState = usePapelizWorkspaceStore.getState()
        if (workspaceState.expandedVaultFolderRelativePaths[autoExpandVaultFolderRelativePath] !== true) {
          workspaceState.toggleVaultFolderExpanded(autoExpandVaultFolderRelativePath)
        }
      }, papelizFolderAutoExpandDelayMilliseconds),
    }
  }

  const finishVaultEntryDrag = () => {
    setDraggedVaultEntry(null)
    showVaultEntryDropTarget(null)
  }

  const dropDraggedVaultEntry = (proposedDropTarget: PapelizVaultEntryDropTarget) => {
    const droppedVaultEntry = draggedVaultEntry
    const isDropAllowed = canDropAtTarget(proposedDropTarget)
    finishVaultEntryDrag()
    if (droppedVaultEntry === null || !isDropAllowed) return
    void placeVaultEntryInFolder(droppedVaultEntry.vaultEntryRelativePath, proposedDropTarget.targetVaultFolderRelativePath, proposedDropTarget.vaultEntryPlacement)
  }

  const vaultRootDropTarget: PapelizVaultEntryDropTarget = {
    targetVaultFolderRelativePath: papelizVaultRootFolderRelativePath,
    vaultEntryPlacement: { vaultEntryPlacementKind: 'last' },
    dropIndicatorVaultEntryRelativePath: null,
    dropIndicatorKind: 'into-folder',
  }

  const fileExplorerRowActions: PapelizFileExplorerRowActions = {
    openVaultEntryMenu,
    requestVaultEntryTrash: setVaultEntryAwaitingTrash,
    draggedVaultEntryRelativePath: draggedVaultEntry?.vaultEntryRelativePath ?? null,
    vaultEntryDropTarget,
    startVaultEntryDrag: setDraggedVaultEntry,
    canDropAtTarget,
    showVaultEntryDropTarget,
    dropDraggedVaultEntry,
    finishVaultEntryDrag,
  }

  return (
    <aside aria-label="Files" className="flex h-full min-h-0 flex-col bg-papeliz-surface-soft">
      {/* The same 40 px band as the open-notes tabs and the Assistant's header, its content on the tabs' center line. */}
      <div className="flex h-10 flex-none items-center gap-1 bg-papeliz-tab-strip pt-1.5 pr-1.5 pl-4 shadow-[inset_0_-1px_0_var(--color-papeliz-line)]">
        <h2 className="flex min-w-0 items-baseline gap-1.5 text-[14px] font-semibold">
          Notes <span className="text-[12.5px] font-medium text-papeliz-ink-subtle tabular-nums">{vaultNoteCount}</span>
        </h2>
        <span className="ml-auto" />
        {/* Show Hidden: hidden folders and notes, such as the Assistant's saved chats in `.csessions`, the
            trash and other apps' folders. Notes in a hidden folder open read-only, except Papeliz's own
            saved chats. */}
        <button
          type="button"
          aria-label="Show Hidden"
          aria-pressed={areHiddenVaultEntriesShown}
          title={areHiddenVaultEntriesShown ? 'Hide hidden folders and notes again' : 'Show hidden folders and notes, such as saved chats and the trash'}
          onClick={() => setHiddenVaultEntriesShown(!areHiddenVaultEntriesShown)}
          className="grid size-7 flex-none place-items-center rounded-md text-papeliz-ink-muted transition-[background-color,color,transform] duration-150 hover:bg-papeliz-hover hover:text-papeliz-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-papeliz-blue active:scale-[0.94] aria-pressed:bg-papeliz-blue-soft aria-pressed:text-papeliz-blue"
        >
          {areHiddenVaultEntriesShown ? <Eye className="size-4" aria-hidden="true" /> : <EyeOff className="size-4" aria-hidden="true" />}
        </button>
        <PapelizFileListHeaderSolidButton
          ref={fileListNewButtonRef}
          fileListHeaderSolidButtonLabel="New"
          aria-haspopup="menu"
          aria-expanded={fileListNewMenuPosition !== null}
          onClick={() => {
            const fileListNewButtonRect = fileListNewButtonRef.current?.getBoundingClientRect()
            setFileListNewMenuPosition({ menuAnchorLeft: fileListNewButtonRect?.left ?? 16, menuAnchorTop: (fileListNewButtonRect?.bottom ?? 48) + 4 })
          }}
        >
          <Plus className="size-4" strokeWidth={2.25} aria-hidden="true" />
        </PapelizFileListHeaderSolidButton>
        <PapelizVaultImportButton />
      </div>

      <div className="flex min-h-0 flex-1 flex-col px-2.5 pt-2.5 pb-2.5">

      <label className="mb-3 flex h-[38px] items-center gap-2 rounded-full border border-papeliz-line bg-papeliz-surface px-3.5 text-papeliz-ink-subtle focus-within:border-papeliz-blue-line focus-within:shadow-[0_0_0_3px_var(--color-papeliz-blue-soft)]">
        <Search className="size-[15px] flex-none" aria-hidden="true" />
        <span className="sr-only">Find a note by name or text</span>
        <input
          ref={noteSearchInputRef}
          type="search"
          value={noteNameFilterText}
          onChange={(changeEvent) => setNoteNameFilterText(changeEvent.target.value)}
          placeholder="Search notes"
          className="min-w-0 flex-1 bg-transparent text-sm text-papeliz-ink placeholder:text-papeliz-ink-subtle focus:outline-none"
        />
      </label>

      <nav
        ref={fileExplorerNotesNavRef}
        aria-label="Notes"
        className={joinPapelizClassNames(
          'relative -mx-1 min-h-0 flex-1 overflow-y-auto rounded-2xl px-1 pb-2 transition-[background-color,box-shadow] duration-150',
          vaultEntryDropTarget !== null &&
            vaultEntryDropTarget.dropIndicatorVaultEntryRelativePath === null &&
            'bg-papeliz-blue-soft/60 shadow-[inset_0_0_0_2px_var(--color-papeliz-blue-line)]',
        )}
        // Space outside the rows is the top of the vault.
        onDragOver={(dragEvent) => {
          if (!canDropAtTarget(vaultRootDropTarget)) return
          dragEvent.preventDefault()
          dragEvent.dataTransfer.dropEffect = 'move'
          showVaultEntryDropTarget(vaultRootDropTarget)
        }}
        onDragLeave={(dragEvent) => {
          if (!dragEvent.currentTarget.contains(dragEvent.relatedTarget as Node | null)) showVaultEntryDropTarget(null)
        }}
        onDrop={(dragEvent) => {
          if (draggedVaultEntry === null) return
          dragEvent.preventDefault()
          dropDraggedVaultEntry(vaultRootDropTarget)
        }}
        // A right-click on the space around the rows is the top of the vault.
        onContextMenu={(contextMenuEvent) => {
          if (contextMenuEvent.defaultPrevented || (contextMenuEvent.target as Element).closest('li, input') !== null) return
          contextMenuEvent.preventDefault()
          setVaultTopMenuPosition({ menuAnchorLeft: contextMenuEvent.clientX, menuAnchorTop: contextMenuEvent.clientY })
        }}
      >
        <span aria-hidden="true" ref={activeNoteHighlightRef} className="papeliz-file-explorer-active-note-highlight" />
        {vaultTreeLoadState === 'loading' && <PapelizLoadingCoverCard loadingWords="Reading the folder" loadingCoverPlacement="in-place" />}
        {vaultTreeLoadState === 'load-failed' && <p className="px-2.5 py-2 text-[13px] text-papeliz-diff-removed-ink">The notes could not be listed.</p>}
        {vaultTreeLoadState === 'loaded' && vaultTreeEntries.length === 0 && (
          <div className="px-2.5 py-2 text-[13px] text-papeliz-ink-subtle">
            <p>No Markdown notes here yet.</p>
            <button type="button" className="mt-1 font-medium text-papeliz-blue hover:underline" onClick={() => void createVaultNoteInFolder('')}>
              Create the First Note
            </button>
          </div>
        )}
        {filteredVaultNoteEntries !== null ? (
          filteredVaultNoteEntries.length === 0 && noteTextOnlySearchResults.length === 0 ? (
            <p className="px-2.5 py-2 text-[13px] text-papeliz-ink-subtle">No notes match “{noteNameFilterText.trim()}”.</p>
          ) : (
            <>
            <ul className="flex flex-col gap-px">
              {filteredVaultNoteEntries.map((filteredVaultNoteEntry) => (
                <PapelizFileExplorerRow
                  key={filteredVaultNoteEntry.vaultEntryRelativePath}
                  fileExplorerTreeNode={{ ...filteredVaultNoteEntry, childTreeNodes: [] }}
                  fileExplorerRowDepth={0}
                  treeGuideAncestorContinuations={noTreeGuideAncestorContinuations}
                  isLastTreeSibling
                  fileExplorerRowSecondaryText={getVaultEntryParentFolderRelativePath(filteredVaultNoteEntry.vaultEntryRelativePath)}
                  fileExplorerRowActions={fileExplorerRowActions}
                />
              ))}
            </ul>
            {noteTextOnlySearchResults.length > 0 && (
              <section aria-label="Notes whose text matches" className="mt-3">
                <h3 className="px-2.5 pb-1 text-[12px] font-semibold text-papeliz-ink-subtle">In Note Text</h3>
                <ul className="flex flex-col gap-px">
                  {noteTextOnlySearchResults.map((vaultSearchResult) => (
                    <li key={vaultSearchResult.vaultNoteRelativePath} className="papeliz-pop-enter">
                      <button
                        type="button"
                        onClick={() => void openVaultNote(vaultSearchResult.vaultNoteRelativePath)}
                        className="block w-full rounded-2xl px-2.5 py-1.5 text-left transition-colors hover:bg-papeliz-hover"
                      >
                        <span className="flex items-center gap-2 text-sm text-papeliz-ink">
                          <FileText className="size-[15px] flex-none text-papeliz-ink-subtle" aria-hidden="true" />
                          <span className="truncate">{vaultSearchResult.vaultNoteTitle}</span>
                        </span>
                        <span className="line-clamp-2 pl-[23px] text-xs text-papeliz-ink-subtle">
                          {splitVaultSearchSnippetAtMatchedWords(vaultSearchResult.searchResultSnippet, vaultSearchResult.searchResultMatchedWords).map(
                            (snippetPart, snippetPartIndex) =>
                              snippetPart.isMatchedWord ? (
                                <strong key={snippetPartIndex} className="font-semibold text-papeliz-ink-muted">
                                  {snippetPart.snippetPartText}
                                </strong>
                              ) : (
                                snippetPart.snippetPartText
                              ),
                          )}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            </>
          )
        ) : (
          <ul className="flex flex-col">
            {newVaultFolderParentRelativePath === papelizVaultRootFolderRelativePath && (
              <li>
                <PapelizFileExplorerNewFolderNameField
                  newVaultFolderParentRelativePath={papelizVaultRootFolderRelativePath}
                  rowIndentStyle={{ paddingLeft: getFileExplorerRowIndent(0) }}
                />
              </li>
            )}
            {fileExplorerTreeNodes.map((fileExplorerTreeNode, treeNodeIndex) => (
              <PapelizFileExplorerRow
                key={fileExplorerTreeNode.vaultEntryRelativePath}
                fileExplorerTreeNode={fileExplorerTreeNode}
                fileExplorerRowDepth={0}
                treeGuideAncestorContinuations={noTreeGuideAncestorContinuations}
                isLastTreeSibling={treeNodeIndex === fileExplorerTreeNodes.length - 1}
                fileExplorerRowActions={fileExplorerRowActions}
              />
            ))}
          </ul>
        )}
      </nav>

      {/* This note's outline and links are a note's alone, not a text file's. */}
      {(activeVaultNoteRelativePath === null || isVaultNoteFileName(getVaultEntryName(activeVaultNoteRelativePath))) && fileListFootSection}

      {/* The vault switcher: the vault's name, and a menu of the other vaults. */}
      <PapelizVaultSwitcher />

      </div>

      {fileListNewMenuPosition !== null && (
        <PapelizPopoverMenu menuLabel="New" menuPosition={fileListNewMenuPosition} menuItems={fileListNewMenuItems} onMenuClose={() => setFileListNewMenuPosition(null)} />
      )}

      {vaultTopMenuPosition !== null && (
        <PapelizPopoverMenu
          menuLabel={openVault.papelizVaultDisplayName}
          menuPosition={vaultTopMenuPosition}
          menuItems={getVaultTopMenuItems()}
          onMenuClose={() => setVaultTopMenuPosition(null)}
        />
      )}

      {fileExplorerMenuState !== null && (
        <PapelizPopoverMenu
          menuLabel={getVaultEntryDisplayName(fileExplorerMenuState.menuVaultEntry.vaultEntryRelativePath, fileExplorerMenuState.menuVaultEntry.vaultEntryKind)}
          menuPosition={fileExplorerMenuState.menuPosition}
          menuItems={getVaultEntryMenuItems(fileExplorerMenuState.menuVaultEntry)}
          onMenuClose={() => setFileExplorerMenuState(null)}
        />
      )}

      {vaultEntryLookPanelState !== null && (
        <PapelizVaultEntryLookPanel
          vaultEntryRelativePath={vaultEntryLookPanelState.menuVaultEntry.vaultEntryRelativePath}
          vaultEntryKind={vaultEntryLookPanelState.menuVaultEntry.vaultEntryKind}
          vaultEntryDisplayName={getVaultEntryDisplayName(vaultEntryLookPanelState.menuVaultEntry.vaultEntryRelativePath, vaultEntryLookPanelState.menuVaultEntry.vaultEntryKind)}
          lookPanelPosition={vaultEntryLookPanelState.menuPosition}
          onLookPanelClose={() => setVaultEntryLookPanelState(null)}
        />
      )}

      {vaultEntryAwaitingTrash !== null && (
        <PapelizConfirmDialog
          confirmDialogTitle="Move to Trash?"
          confirmDialogBody={
            <p>
              “{getVaultEntryDisplayName(vaultEntryAwaitingTrash.vaultEntryRelativePath, vaultEntryAwaitingTrash.vaultEntryKind)}”
              {vaultEntryAwaitingTrash.vaultEntryKind === 'folder' ? ' and everything in it move' : ' moves'} into this vault’s{' '}
              <code className="rounded-md bg-papeliz-surface-gray px-1.5 font-mono text-[13px]">.trash</code> folder. Nothing is erased.
            </p>
          }
          confirmButtonLabel="Move to Trash"
          onCancel={() => setVaultEntryAwaitingTrash(null)}
          onConfirm={() => {
            const vaultEntryToTrash = vaultEntryAwaitingTrash
            setVaultEntryAwaitingTrash(null)
            void moveVaultEntryToTrash(vaultEntryToTrash.vaultEntryRelativePath)
          }}
        />
      )}
    </aside>
  )
}

interface PapelizFileExplorerRowActions {
  openVaultEntryMenu: (menuVaultEntry: PapelizVaultTreeEntry, menuPosition: PapelizPopoverMenuPosition) => void
  requestVaultEntryTrash: (vaultEntry: PapelizVaultTreeEntry) => void
  draggedVaultEntryRelativePath: string | null
  vaultEntryDropTarget: PapelizVaultEntryDropTarget | null
  startVaultEntryDrag: (draggedVaultEntry: PapelizVaultTreeEntry) => void
  canDropAtTarget: (proposedDropTarget: PapelizVaultEntryDropTarget) => boolean
  showVaultEntryDropTarget: (proposedDropTarget: PapelizVaultEntryDropTarget | null) => void
  dropDraggedVaultEntry: (proposedDropTarget: PapelizVaultEntryDropTarget) => void
  finishVaultEntryDrag: () => void
}

interface PapelizFileExplorerRowProps {
  fileExplorerTreeNode: PapelizFileExplorerTreeNode
  fileExplorerRowDepth: number
  // One entry per ancestor level above the parent: whether that level's guide line runs on past
  // this row (its folder still has siblings below).
  treeGuideAncestorContinuations: readonly boolean[]
  isLastTreeSibling: boolean
  fileExplorerRowSecondaryText?: string
  fileExplorerRowActions: PapelizFileExplorerRowActions
}

const noTreeGuideAncestorContinuations: readonly boolean[] = []
const fileExplorerTreeIndentBase = 10
const fileExplorerTreeIndentStep = 16
// Half the 32 px row: where a row's elbow meets it.
const fileExplorerRowMidline = 16

function getFileExplorerRowIndent(fileExplorerRowDepth: number): number {
  return fileExplorerTreeIndentBase + fileExplorerRowDepth * fileExplorerTreeIndentStep
}

// The guide line under a folder's chevron, which its children's elbows hang from.
function getFileExplorerTreeGuideLeft(treeGuideLevel: number): number {
  return getFileExplorerRowIndent(treeGuideLevel) + 7
}

interface PapelizFileExplorerTreeGuidesProps {
  fileExplorerRowDepth: number
  treeGuideAncestorContinuations: readonly boolean[]
  isLastTreeSibling: boolean
  isActiveNote: boolean
}

// The tree lines of one row: the guides of ancestors that carry on below, and this row's own
// elbow from its folder's guide. The last child's guide stops at its elbow. The open note's elbow
// is blue.
function PapelizFileExplorerTreeGuides({ fileExplorerRowDepth, treeGuideAncestorContinuations, isLastTreeSibling, isActiveNote }: PapelizFileExplorerTreeGuidesProps) {
  if (fileExplorerRowDepth === 0) return null
  const parentTreeGuideLeft = getFileExplorerTreeGuideLeft(fileExplorerRowDepth - 1)
  const ownGuideColorClassName = isActiveNote ? 'bg-papeliz-blue' : 'bg-papeliz-line-strong'
  return (
    <>
      {treeGuideAncestorContinuations.map((isAncestorGuideContinuing, treeGuideLevel) =>
        isAncestorGuideContinuing ? (
          <span
            key={treeGuideLevel}
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 w-px bg-papeliz-line-strong"
            style={{ left: getFileExplorerTreeGuideLeft(treeGuideLevel) }}
          />
        ) : null,
      )}
      {!isLastTreeSibling && (
        <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 w-px bg-papeliz-line-strong" style={{ left: parentTreeGuideLeft }} />
      )}
      <span
        aria-hidden="true"
        className={joinPapelizClassNames('pointer-events-none absolute top-0 w-px transition-colors duration-300', ownGuideColorClassName)}
        style={{ left: parentTreeGuideLeft, height: fileExplorerRowMidline }}
      />
      <span
        aria-hidden="true"
        className={joinPapelizClassNames('pointer-events-none absolute h-px transition-colors duration-300', ownGuideColorClassName)}
        style={{
          left: parentTreeGuideLeft,
          top: fileExplorerRowMidline,
          width: getFileExplorerRowIndent(fileExplorerRowDepth) - 3 - parentTreeGuideLeft,
        }}
      />
    </>
  )
}

function PapelizFileExplorerRow({
  fileExplorerTreeNode,
  fileExplorerRowDepth,
  treeGuideAncestorContinuations,
  isLastTreeSibling,
  fileExplorerRowSecondaryText,
  fileExplorerRowActions,
}: PapelizFileExplorerRowProps) {
  const { vaultEntryRelativePath, vaultEntryKind } = fileExplorerTreeNode
  const isExpandedFolder = usePapelizWorkspaceStore((workspaceState) => workspaceState.expandedVaultFolderRelativePaths[vaultEntryRelativePath] === true)
  const isActiveNote = usePapelizWorkspaceStore((workspaceState) => workspaceState.activeVaultNoteRelativePath === vaultEntryRelativePath)
  const isBeingRenamed = usePapelizWorkspaceStore((workspaceState) => workspaceState.vaultEntryBeingRenamedRelativePath === vaultEntryRelativePath)
  const openVaultNote = usePapelizWorkspaceStore((workspaceState) => workspaceState.openVaultNote)
  const toggleVaultFolderExpanded = usePapelizWorkspaceStore((workspaceState) => workspaceState.toggleVaultFolderExpanded)
  const startRenamingVaultEntry = usePapelizWorkspaceStore((workspaceState) => workspaceState.startRenamingVaultEntry)
  const moveVaultEntryUpOrDown = usePapelizWorkspaceStore((workspaceState) => workspaceState.moveVaultEntryUpOrDown)

  const vaultEntryDisplayName = getVaultEntryDisplayName(vaultEntryRelativePath, vaultEntryKind)
  // A name cut with "…" shows whole in a tooltip, on hover and on keyboard focus.
  const { cutNameTooltipTriggerHandlers, cutNameTooltip } = usePapelizCutNameTooltip(vaultEntryDisplayName)
  const rowIndentStyle = { paddingLeft: getFileExplorerRowIndent(fileExplorerRowDepth) }
  const childTreeGuideAncestorContinuations = useMemo(
    () => (fileExplorerRowDepth === 0 ? noTreeGuideAncestorContinuations : [...treeGuideAncestorContinuations, !isLastTreeSibling]),
    [fileExplorerRowDepth, treeGuideAncestorContinuations, isLastTreeSibling],
  )
  const vaultTreeEntry: PapelizVaultTreeEntry = { vaultEntryRelativePath, vaultEntryKind }
  const isDraggedRow = fileExplorerRowActions.draggedVaultEntryRelativePath === vaultEntryRelativePath
  const isVaultEntryLocked = usePapelizWorkspaceStore((workspaceState) => workspaceState.lockedVaultEntryRelativePaths.includes(vaultEntryRelativePath))
  const isVaultEntryInTrash = isVaultRelativePathInTrash(vaultEntryRelativePath)
  const isNewFolderNamedInHere = usePapelizWorkspaceStore(
    (workspaceState) => vaultEntryKind === 'folder' && workspaceState.newVaultFolderParentRelativePath === vaultEntryRelativePath,
  )
  const vaultEntryLook = usePapelizWorkspaceStore((workspaceState) => workspaceState.vaultEntryLooks[vaultEntryRelativePath])
  const rowDropIndicatorKind =
    fileExplorerRowActions.vaultEntryDropTarget?.dropIndicatorVaultEntryRelativePath === vaultEntryRelativePath
      ? fileExplorerRowActions.vaultEntryDropTarget.dropIndicatorKind
      : null

  // The top of a row puts the dragged entry before it and the bottom after it; the middle of a
  // folder puts it inside. Below an open folder's row is the top of that folder.
  const readRowDropTarget = (dragEvent: DragEvent<HTMLDivElement>): PapelizVaultEntryDropTarget => {
    const rowRect = dragEvent.currentTarget.getBoundingClientRect()
    const pointerShareDown = (dragEvent.clientY - rowRect.top) / Math.max(1, rowRect.height)
    const vaultParentFolderRelativePath = getVaultEntryParentFolderRelativePath(vaultEntryRelativePath)
    const vaultEntryName = getVaultEntryName(vaultEntryRelativePath)
    if (vaultEntryKind === 'folder' && pointerShareDown > 0.25 && pointerShareDown < 0.75) {
      return {
        targetVaultFolderRelativePath: vaultEntryRelativePath,
        vaultEntryPlacement: { vaultEntryPlacementKind: 'last' },
        dropIndicatorVaultEntryRelativePath: vaultEntryRelativePath,
        dropIndicatorKind: 'into-folder',
      }
    }
    if (pointerShareDown < 0.5) {
      return {
        targetVaultFolderRelativePath: vaultParentFolderRelativePath,
        vaultEntryPlacement: { vaultEntryPlacementKind: 'before', anchorVaultEntryName: vaultEntryName },
        dropIndicatorVaultEntryRelativePath: vaultEntryRelativePath,
        dropIndicatorKind: 'line-before',
      }
    }
    if (vaultEntryKind === 'folder' && isExpandedFolder) {
      return {
        targetVaultFolderRelativePath: vaultEntryRelativePath,
        vaultEntryPlacement: { vaultEntryPlacementKind: 'first' },
        dropIndicatorVaultEntryRelativePath: vaultEntryRelativePath,
        dropIndicatorKind: 'line-after',
      }
    }
    return {
      targetVaultFolderRelativePath: vaultParentFolderRelativePath,
      vaultEntryPlacement: { vaultEntryPlacementKind: 'after', anchorVaultEntryName: vaultEntryName },
      dropIndicatorVaultEntryRelativePath: vaultEntryRelativePath,
      dropIndicatorKind: 'line-after',
    }
  }

  const openRowMenuAtPointer = (contextMenuEvent: MouseEvent) => {
    contextMenuEvent.preventDefault()
    fileExplorerRowActions.openVaultEntryMenu(vaultTreeEntry, { menuAnchorLeft: contextMenuEvent.clientX, menuAnchorTop: contextMenuEvent.clientY })
  }

  const handleRowKeyDown = (keyboardEvent: KeyboardEvent<HTMLButtonElement>) => {
    if (isVaultEntryInTrash) {
      if (vaultEntryKind === 'folder' && (keyboardEvent.key === 'ArrowRight' || keyboardEvent.key === 'ArrowLeft') && isExpandedFolder === (keyboardEvent.key === 'ArrowLeft')) {
        keyboardEvent.preventDefault()
        toggleVaultFolderExpanded(vaultEntryRelativePath)
      }
      return
    }
    if (keyboardEvent.key === 'F2') {
      keyboardEvent.preventDefault()
      startRenamingVaultEntry(vaultEntryRelativePath)
    } else if (keyboardEvent.key === 'Delete') {
      keyboardEvent.preventDefault()
      fileExplorerRowActions.requestVaultEntryTrash(vaultTreeEntry)
    } else if (vaultEntryKind === 'folder' && keyboardEvent.key === 'ArrowRight' && !isExpandedFolder) {
      keyboardEvent.preventDefault()
      toggleVaultFolderExpanded(vaultEntryRelativePath)
    } else if ((keyboardEvent.ctrlKey || keyboardEvent.metaKey) && !keyboardEvent.shiftKey && keyboardEvent.key.toLowerCase() === 'c') {
      keyboardEvent.preventDefault()
      usePapelizWorkspaceStore.getState().copyVaultEntryForPaste(vaultTreeEntry)
    } else if ((keyboardEvent.ctrlKey || keyboardEvent.metaKey) && !keyboardEvent.shiftKey && keyboardEvent.key.toLowerCase() === 'v') {
      keyboardEvent.preventDefault()
      void usePapelizWorkspaceStore
        .getState()
        .pasteCopiedVaultEntry(vaultEntryKind === 'folder' ? vaultEntryRelativePath : getVaultEntryParentFolderRelativePath(vaultEntryRelativePath))
    } else if (keyboardEvent.altKey && (keyboardEvent.key === 'ArrowUp' || keyboardEvent.key === 'ArrowDown')) {
      keyboardEvent.preventDefault()
      moveVaultEntryUpOrDown(vaultEntryRelativePath, keyboardEvent.key === 'ArrowUp' ? 'up' : 'down')
      focusFileExplorerRow(vaultEntryRelativePath)
    } else if (vaultEntryKind === 'folder' && keyboardEvent.key === 'ArrowLeft' && isExpandedFolder) {
      keyboardEvent.preventDefault()
      toggleVaultFolderExpanded(vaultEntryRelativePath)
    }
  }

  // A folder shows its arrow, then its icon; a note or text file its icon. All take the color and icon
  // picked in Color and Icon (papeliz-vault-entry-looks.ts), the color on the name too.
  // A JSON file shows braces and another text file code.
  const isJsonTextFile = vaultEntryKind === 'text-file' && isVaultJsonFileName(getVaultEntryName(vaultEntryRelativePath))
  const VaultEntryLookIcon =
    vaultEntryLook?.lookIconName !== undefined
      ? papelizVaultEntryLookIcons[vaultEntryLook.lookIconName]
      : vaultEntryKind === 'folder'
        ? Folder
        : vaultEntryKind === 'note'
          ? FileText
          : isJsonTextFile
            ? FileBraces
            : FileCode
  const vaultEntryLookColorStyle = vaultEntryLook?.lookColor === undefined ? undefined : { color: describePapelizVaultEntryLookColor(vaultEntryLook.lookColor) }

  return (
    <li>
      {isBeingRenamed ? (
        <PapelizFileExplorerRenameField
          vaultEntryRelativePath={vaultEntryRelativePath}
          vaultEntryKind={vaultEntryKind}
          vaultEntryDisplayName={vaultEntryDisplayName}
          rowIndentStyle={rowIndentStyle}
        />
      ) : (
        <div
          className={joinPapelizClassNames(
            'group relative flex h-8 items-center rounded-full text-sm text-papeliz-ink-muted transition-[background-color,color,opacity,box-shadow] duration-150 hover:bg-papeliz-hover hover:text-papeliz-ink',
            vaultEntryKind === 'folder' && 'font-medium text-papeliz-ink',
            // The open note's background is the list's gliding highlight, drawn behind the rows.
            isActiveNote && 'font-medium text-papeliz-chosen-row-ink hover:text-papeliz-chosen-row-ink',
            isDraggedRow && 'opacity-45',
            rowDropIndicatorKind === 'into-folder' &&
              'bg-papeliz-blue-soft text-papeliz-blue shadow-[inset_0_0_0_1.5px_var(--color-papeliz-blue)] hover:bg-papeliz-blue-soft',
          )}
          onContextMenu={openRowMenuAtPointer}
          // Dragged to reorder it or move it into another folder; a note dropped into a note's text
          // becomes a link. What is in the trash stays put until it is restored.
          draggable={!isVaultEntryInTrash}
          onDragStart={(dragEvent) => {
            dragEvent.dataTransfer.effectAllowed = 'copyMove'
            dragEvent.dataTransfer.setData(papelizVaultEntryDragDataType, vaultEntryRelativePath)
            if (vaultEntryKind === 'note') dragEvent.dataTransfer.setData('text/plain', `[[${vaultEntryDisplayName}]]`)
            fileExplorerRowActions.startVaultEntryDrag(vaultTreeEntry)
          }}
          onDragEnd={fileExplorerRowActions.finishVaultEntryDrag}
          onDragOver={(dragEvent) => {
            if (fileExplorerRowActions.draggedVaultEntryRelativePath === null) return
            dragEvent.stopPropagation()
            const rowDropTarget = readRowDropTarget(dragEvent)
            if (!fileExplorerRowActions.canDropAtTarget(rowDropTarget)) {
              fileExplorerRowActions.showVaultEntryDropTarget(null)
              return
            }
            dragEvent.preventDefault()
            dragEvent.dataTransfer.dropEffect = 'move'
            const shownDropTarget = fileExplorerRowActions.vaultEntryDropTarget
            if (
              shownDropTarget?.dropIndicatorVaultEntryRelativePath !== rowDropTarget.dropIndicatorVaultEntryRelativePath ||
              shownDropTarget.dropIndicatorKind !== rowDropTarget.dropIndicatorKind
            ) {
              fileExplorerRowActions.showVaultEntryDropTarget(rowDropTarget)
            }
          }}
          onDrop={(dragEvent) => {
            if (fileExplorerRowActions.draggedVaultEntryRelativePath === null) return
            dragEvent.preventDefault()
            dragEvent.stopPropagation()
            fileExplorerRowActions.dropDraggedVaultEntry(readRowDropTarget(dragEvent))
          }}
        >
          {(rowDropIndicatorKind === 'line-before' || rowDropIndicatorKind === 'line-after') && (
            <span
              aria-hidden="true"
              className={joinPapelizClassNames(
                'pointer-events-none absolute right-2 z-10 h-0.5 rounded-full bg-papeliz-blue before:absolute before:top-1/2 before:-left-1 before:size-2 before:-translate-y-1/2 before:rounded-full before:border-2 before:border-papeliz-blue before:bg-papeliz-surface',
                rowDropIndicatorKind === 'line-before' ? '-top-px' : '-bottom-px',
              )}
              style={{
                left:
                  rowDropIndicatorKind === 'line-after' && vaultEntryKind === 'folder' && isExpandedFolder
                    ? getFileExplorerRowIndent(fileExplorerRowDepth + 1)
                    : getFileExplorerRowIndent(fileExplorerRowDepth),
              }}
            />
          )}
          <PapelizFileExplorerTreeGuides
            fileExplorerRowDepth={fileExplorerRowDepth}
            treeGuideAncestorContinuations={treeGuideAncestorContinuations}
            isLastTreeSibling={isLastTreeSibling}
            isActiveNote={isActiveNote}
          />
          <button
            {...cutNameTooltipTriggerHandlers}
            type="button"
            data-papeliz-vault-entry-path={vaultEntryRelativePath}
            aria-expanded={vaultEntryKind === 'folder' ? isExpandedFolder : undefined}
            aria-current={isActiveNote ? 'page' : undefined}
            onClick={() => (vaultEntryKind === 'folder' ? toggleVaultFolderExpanded(vaultEntryRelativePath) : void openVaultNote(vaultEntryRelativePath))}
            onKeyDown={handleRowKeyDown}
            className="flex h-full min-w-0 flex-1 items-center gap-2 rounded-full pr-1 text-left focus-visible:outline-offset-[-2px]"
            style={rowIndentStyle}
          >
            {vaultEntryKind === 'folder' && (
              <ChevronRight
                className={joinPapelizClassNames(
                  '-mr-1 size-[13px] flex-none text-papeliz-ink-subtle transition-transform duration-200 ease-[var(--ease-papeliz-out)]',
                  isExpandedFolder && 'rotate-90',
                )}
                aria-hidden="true"
              />
            )}
            <VaultEntryLookIcon
              className={joinPapelizClassNames('size-[15px] flex-none', isActiveNote ? 'text-papeliz-chosen-row-ink' : 'text-papeliz-ink-subtle')}
              style={vaultEntryLookColorStyle}
              aria-hidden="true"
            />
            {/* The open note's name keeps the highlight's ink, so it reads on the blue; its icon keeps the color. */}
            <span {...{ [papelizCutNameAttributeName]: '' }} className="truncate" style={isActiveNote ? undefined : vaultEntryLookColorStyle}>
              {vaultEntryDisplayName}
            </span>
            {isVaultEntryLocked && (
              <Lock
                className="size-3 flex-none text-papeliz-ink-subtle"
                aria-label={vaultEntryKind === 'folder' ? 'Its notes are locked' : 'Locked'}
              />
            )}
            {vaultEntryKind !== 'folder' && <PapelizNoteCheckFileListLabel vaultNoteRelativePath={vaultEntryRelativePath} />}
            {fileExplorerRowSecondaryText !== undefined && fileExplorerRowSecondaryText.length > 0 && (
              <span className="truncate text-xs font-normal text-papeliz-ink-subtle">{fileExplorerRowSecondaryText}</span>
            )}
          </button>
          {vaultEntryRelativePath !== papelizVaultTrashFolderName && <PapelizIconButton
            iconButtonLabel={`More for ${vaultEntryDisplayName}`}
            iconButtonSize="extra-small"
            aria-haspopup="menu"
            className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100 max-md:opacity-100"
            onClick={(clickEvent) => {
              const moreButtonRect = clickEvent.currentTarget.getBoundingClientRect()
              fileExplorerRowActions.openVaultEntryMenu(vaultTreeEntry, { menuAnchorLeft: moreButtonRect.left, menuAnchorTop: moreButtonRect.bottom + 4 })
            }}
          >
            <Ellipsis className="size-[14px]" aria-hidden="true" />
          </PapelizIconButton>}
          {/* The drag grip, at the row's right end on hover; the whole row drags, the grip shows where to hold. */}
          <span
            aria-hidden="true"
            title="Drag to move"
            className="mr-1 grid h-[22px] w-4 flex-none cursor-grab place-items-center rounded-md text-papeliz-ink-subtle opacity-0 transition-opacity duration-150 group-hover:opacity-80 hover:bg-papeliz-hover active:cursor-grabbing max-md:hidden"
          >
            <GripVertical className="size-3.5" />
          </span>
          {cutNameTooltip}
        </div>
      )}
      {vaultEntryKind === 'folder' && (fileExplorerTreeNode.childTreeNodes.length > 0 || isNewFolderNamedInHere) && (
        <PapelizFileExplorerFolderChildrenSlide isFolderExpanded={isExpandedFolder}>
          <ul className="flex flex-col">
            {isNewFolderNamedInHere && (
              <li>
                <PapelizFileExplorerNewFolderNameField
                  newVaultFolderParentRelativePath={vaultEntryRelativePath}
                  rowIndentStyle={{ paddingLeft: getFileExplorerRowIndent(fileExplorerRowDepth + 1) }}
                />
              </li>
            )}
            {fileExplorerTreeNode.childTreeNodes.map((childTreeNode, childTreeNodeIndex) => (
              <PapelizFileExplorerRow
                key={childTreeNode.vaultEntryRelativePath}
                fileExplorerTreeNode={childTreeNode}
                fileExplorerRowDepth={fileExplorerRowDepth + 1}
                treeGuideAncestorContinuations={childTreeGuideAncestorContinuations}
                isLastTreeSibling={childTreeNodeIndex === fileExplorerTreeNode.childTreeNodes.length - 1}
                fileExplorerRowActions={fileExplorerRowActions}
              />
            ))}
          </ul>
        </PapelizFileExplorerFolderChildrenSlide>
      )}
    </li>
  )
}

// A folder's rows: off, sliding open, open, sliding shut. Opening plays a keyframe from shut, so it
// needs no frame drawn shut first; shutting slides to shut, then the rows go.
type PapelizFolderChildrenSlidePhase = 'hidden' | 'opening' | 'shown' | 'closing'

// A folder's rows slide down out of it when it opens and back up into it when it closes, and the
// rows below move with them. The slide grows one grid row from nothing to the rows' height (0fr to
// 1fr), so no height is measured and a row added while the folder is open is never cut off.
function PapelizFileExplorerFolderChildrenSlide({ isFolderExpanded, children }: { isFolderExpanded: boolean; children: ReactNode }) {
  const [folderChildrenSlidePhase, setFolderChildrenSlidePhase] = useState<PapelizFolderChildrenSlidePhase>(isFolderExpanded ? 'shown' : 'hidden')
  const [wasFolderExpanded, setWasFolderExpanded] = useState(isFolderExpanded)
  if (wasFolderExpanded !== isFolderExpanded) {
    setWasFolderExpanded(isFolderExpanded)
    setFolderChildrenSlidePhase(isFolderExpanded ? 'opening' : 'closing')
  }

  useEffect(() => {
    if (folderChildrenSlidePhase === 'opening' || folderChildrenSlidePhase === 'closing') {
      const slideEndTimer = window.setTimeout(
        () => setFolderChildrenSlidePhase(folderChildrenSlidePhase === 'opening' ? 'shown' : 'hidden'),
        papelizFolderChildrenSlideMilliseconds,
      )
      return () => window.clearTimeout(slideEndTimer)
    }
  }, [folderChildrenSlidePhase])

  if (folderChildrenSlidePhase === 'hidden') return null
  const areFolderChildrenDrawnShut = folderChildrenSlidePhase === 'closing'
  return (
    // Its one column may be narrower than its rows' names, so a long name inside a folder is cut with "…" at the
    // list's edge, as a name at the vault's top is, rather than running past it.
    <div
      className={joinPapelizClassNames(
        'papeliz-file-explorer-folder-children grid-cols-[minmax(0,1fr)]',
        folderChildrenSlidePhase === 'opening' && 'papeliz-file-explorer-folder-children-opening',
      )}
      data-papeliz-folder-children-drawn-shut={areFolderChildrenDrawnShut}
      inert={areFolderChildrenDrawnShut}
    >
      {children}
    </div>
  )
}

interface PapelizFileExplorerRenameFieldProps {
  vaultEntryRelativePath: string
  vaultEntryKind: PapelizVaultEntryKind
  vaultEntryDisplayName: string
  rowIndentStyle: { paddingLeft: number }
}

function PapelizFileExplorerRenameField({ vaultEntryRelativePath, vaultEntryKind, vaultEntryDisplayName, rowIndentStyle }: PapelizFileExplorerRenameFieldProps) {
  const renameVaultEntry = usePapelizWorkspaceStore((workspaceState) => workspaceState.renameVaultEntry)
  const stopRenamingVaultEntry = usePapelizWorkspaceStore((workspaceState) => workspaceState.stopRenamingVaultEntry)
  const cancelRenamingVaultEntry = usePapelizWorkspaceStore((workspaceState) => workspaceState.cancelRenamingVaultEntry)
  const showWorkspaceIssueNotice = usePapelizWorkspaceStore((workspaceState) => workspaceState.showWorkspaceIssueNotice)
  const [typedVaultEntryName, setTypedVaultEntryName] = useState(vaultEntryDisplayName)
  const [renameProblemMessage, setRenameProblemMessage] = useState<string | null>(null)
  const isRenameSubmittingRef = useRef(false)
  const renameProblemMessageId = `papeliz-rename-problem-${vaultEntryRelativePath}`

  const finishRename = async (renameTrigger: 'enter' | 'blur') => {
    if (isRenameSubmittingRef.current) return
    isRenameSubmittingRef.current = true
    const renameIssueLog = startPapelizWorkspaceIssueLog('notes')
    const renameNoticeEntryKind = vaultEntryKind === 'folder' ? 'folder' : vaultEntryKind === 'text-file' ? 'file' : 'note'
    const formerTitle = getVaultNoteTitle(vaultEntryRelativePath)
    // The notice names a note or file with its extension, the name typed with the note's own.
    const formerEntryName = getVaultEntryName(vaultEntryRelativePath)
    const wantedEntryName = renameNoticeEntryKind === 'note' && !/\.md$/i.test(typedVaultEntryName.trim()) ? `${typedVaultEntryName.trim()}.md` : typedVaultEntryName.trim()
    renameIssueLog.addIssueStep(`Asked to rename “${formerTitle}” to “${typedVaultEntryName.trim()}”`)
    const vaultEntryRenameResult = await renameVaultEntry(vaultEntryRelativePath, typedVaultEntryName)
    isRenameSubmittingRef.current = false
    if (vaultEntryRenameResult.vaultEntryRenameOutcome === 'refused') {
      if (renameTrigger === 'enter') {
        setRenameProblemMessage(vaultEntryRenameResult.vaultEntryRenameProblem)
        return
      }
      const renameFailureReason =
        vaultEntryRenameResult.vaultEntryRenameFailure === null
          ? readPapelizWorkspaceNoticeFailureReasonFromSentence(vaultEntryRenameResult.vaultEntryRenameProblem)
          : readPapelizWorkspaceNoticeFailureReason(vaultEntryRenameResult.vaultEntryRenameFailure, { failedEntryName: wantedEntryName, failedEntryKind: renameNoticeEntryKind })
      renameIssueLog.addIssueStep(
        renameFailureReason.noticeFailureCode === 'Name Taken' ? `“${typedVaultEntryName.trim()}” is already in this folder` : 'The rename was refused',
        'error',
      )
      renameIssueLog.addIssueFailure(renameFailureReason.issueFailureCode, renameFailureReason.issueFailureMessage)
      renameIssueLog.addIssueStep('Stopped without renaming anything')
      showWorkspaceIssueNotice(describePapelizNoteRenameFailedNotice(formerEntryName, wantedEntryName, renameFailureReason, renameNoticeEntryKind), renameIssueLog)
    }
    stopRenamingVaultEntry()
    if (renameTrigger === 'blur' || vaultEntryRenameResult.vaultEntryRenameOutcome === 'refused') return
    const workspaceState = usePapelizWorkspaceStore.getState()
    const renamedVaultEntryRelativePath = vaultEntryRenameResult.renamedVaultEntryRelativePath
    const renamedLoadedVaultNote = workspaceState.loadedVaultNotesByRelativePath[renamedVaultEntryRelativePath]
    // A brand-new, empty note: go straight to writing it, in MD Code or MD View.
    if (
      workspaceState.activeVaultNoteRelativePath === renamedVaultEntryRelativePath &&
      renamedLoadedVaultNote?.draftVaultNoteText.length === 0
    ) {
      focusNoteEditorText()
    } else {
      focusFileExplorerRow(renamedVaultEntryRelativePath)
    }
  }

  return (
    <div className="py-0.5" style={{ paddingLeft: rowIndentStyle.paddingLeft - 6 }}>
      <input
        autoFocus
        aria-label={vaultEntryKind === 'folder' ? 'Folder name' : vaultEntryKind === 'note' ? 'Note name' : 'File name'}
        aria-invalid={renameProblemMessage !== null}
        aria-describedby={renameProblemMessage !== null ? renameProblemMessageId : undefined}
        value={typedVaultEntryName}
        onFocus={(focusEvent) => focusEvent.currentTarget.select()}
        onChange={(changeEvent) => {
          setTypedVaultEntryName(changeEvent.target.value)
          setRenameProblemMessage(null)
        }}
        onKeyDown={(keyboardEvent) => {
          if (keyboardEvent.key === 'Enter') {
            keyboardEvent.preventDefault()
            void finishRename('enter')
          } else if (keyboardEvent.key === 'Escape') {
            keyboardEvent.preventDefault()
            keyboardEvent.stopPropagation()
            isRenameSubmittingRef.current = true
            // A new note still empty isn't kept; focus goes back to the note open before it.
            void cancelRenamingVaultEntry().then((isNewVaultNoteTakenBack) => {
              const activeVaultNoteRelativePath = usePapelizWorkspaceStore.getState().activeVaultNoteRelativePath
              if (!isNewVaultNoteTakenBack) focusFileExplorerRow(vaultEntryRelativePath)
              else if (activeVaultNoteRelativePath !== null) focusFileExplorerRow(activeVaultNoteRelativePath)
            })
          }
        }}
        onBlur={() => void finishRename('blur')}
        className="h-8 w-full rounded-full border border-papeliz-blue-line bg-papeliz-surface px-3 text-sm text-papeliz-ink shadow-[0_0_0_3px_var(--color-papeliz-blue-soft)] outline-none"
      />
      {renameProblemMessage !== null && (
        <p id={renameProblemMessageId} role="alert" className="px-3 pt-1 text-xs text-papeliz-diff-removed-ink">
          {renameProblemMessage}
        </p>
      )}
    </div>
  )
}

interface PapelizFileExplorerNewFolderNameFieldProps {
  newVaultFolderParentRelativePath: string
  rowIndentStyle: { paddingLeft: number }
}

// New folder's name box, at the top of the folder it goes in. Enter (or clicking away) makes the
// folder; Escape leaves without making one.
function PapelizFileExplorerNewFolderNameField({ newVaultFolderParentRelativePath, rowIndentStyle }: PapelizFileExplorerNewFolderNameFieldProps) {
  const vaultTreeEntries = usePapelizWorkspaceStore((workspaceState) => workspaceState.vaultTreeEntries)
  const finishNamingNewVaultFolder = usePapelizWorkspaceStore((workspaceState) => workspaceState.finishNamingNewVaultFolder)
  const cancelNamingNewVaultFolder = usePapelizWorkspaceStore((workspaceState) => workspaceState.cancelNamingNewVaultFolder)
  const showWorkspaceIssueNotice = usePapelizWorkspaceStore((workspaceState) => workspaceState.showWorkspaceIssueNotice)
  // "New folder", or "New folder 2" when that is taken.
  const [typedVaultFolderName, setTypedVaultFolderName] = useState(() =>
    pickFreeVaultEntryName('New folder', '', (candidateName) =>
      vaultTreeEntries.some(
        (vaultTreeEntry) =>
          getVaultEntryParentFolderRelativePath(vaultTreeEntry.vaultEntryRelativePath) === newVaultFolderParentRelativePath &&
          getVaultEntryName(vaultTreeEntry.vaultEntryRelativePath).toLowerCase() === candidateName.toLowerCase(),
      ),
    ),
  )
  const [newFolderNameProblemMessage, setNewFolderNameProblemMessage] = useState<string | null>(null)
  const isNamingSettledRef = useRef(false)
  const newFolderNameProblemMessageId = `papeliz-new-folder-name-problem-${newVaultFolderParentRelativePath}`

  const finishNaming = async (namingTrigger: 'enter' | 'blur') => {
    if (isNamingSettledRef.current) return
    isNamingSettledRef.current = true
    const newVaultFolderNamingResult = await finishNamingNewVaultFolder(typedVaultFolderName)
    if (newVaultFolderNamingResult.newVaultFolderNamingOutcome === 'created') {
      focusFileExplorerRow(newVaultFolderNamingResult.newVaultFolderRelativePath)
      return
    }
    if (namingTrigger === 'enter') {
      isNamingSettledRef.current = false
      setNewFolderNameProblemMessage(newVaultFolderNamingResult.newVaultFolderNameProblem)
      return
    }
    const folderCreateIssueLog = startPapelizWorkspaceIssueLog('vaults')
    const folderCreateFailureReason = readPapelizWorkspaceNoticeFailureReason(newVaultFolderNamingResult.newVaultFolderNameFailure, { failedEntryName: typedVaultFolderName.trim(), failedEntryKind: 'folder' })
    folderCreateIssueLog.addIssueStep(`Asked to create the folder “${typedVaultFolderName.trim()}”`)
    folderCreateIssueLog.addIssueStep(folderCreateFailureReason.noticeFailureCode === 'Name Taken' ? `“${typedVaultFolderName.trim()}” already exists` : 'The folder wasn’t created', 'error')
    folderCreateIssueLog.addIssueFailure(folderCreateFailureReason.issueFailureCode, folderCreateFailureReason.issueFailureMessage)
    folderCreateIssueLog.addIssueStep('Stopped without creating anything')
    showWorkspaceIssueNotice(describePapelizFolderCreateFailedNotice(typedVaultFolderName.trim(), folderCreateFailureReason), folderCreateIssueLog)
    cancelNamingNewVaultFolder()
  }

  return (
    <div className="py-0.5" style={{ paddingLeft: rowIndentStyle.paddingLeft - 6 }}>
      <input
        autoFocus
        aria-label="New folder name"
        aria-invalid={newFolderNameProblemMessage !== null}
        aria-describedby={newFolderNameProblemMessage !== null ? newFolderNameProblemMessageId : undefined}
        value={typedVaultFolderName}
        onFocus={(focusEvent) => focusEvent.currentTarget.select()}
        onChange={(changeEvent) => {
          setTypedVaultFolderName(changeEvent.target.value)
          setNewFolderNameProblemMessage(null)
        }}
        onKeyDown={(keyboardEvent) => {
          if (keyboardEvent.key === 'Enter') {
            keyboardEvent.preventDefault()
            void finishNaming('enter')
          } else if (keyboardEvent.key === 'Escape') {
            keyboardEvent.preventDefault()
            keyboardEvent.stopPropagation()
            isNamingSettledRef.current = true
            cancelNamingNewVaultFolder()
          }
        }}
        onBlur={() => void finishNaming('blur')}
        className="h-8 w-full rounded-full border border-papeliz-blue-line bg-papeliz-surface px-3 text-sm text-papeliz-ink shadow-[0_0_0_3px_var(--color-papeliz-blue-soft)] outline-none"
      />
      {newFolderNameProblemMessage !== null && (
        <p id={newFolderNameProblemMessageId} role="alert" className="px-3 pt-1 text-xs text-papeliz-diff-removed-ink">
          {newFolderNameProblemMessage}
        </p>
      )}
    </div>
  )
}
