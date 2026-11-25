import { EditorView } from '@codemirror/view'
import { ChevronDown, FileText, Link2, List } from 'lucide-react'
import { useMemo, useRef, useSyncExternalStore, type ReactNode } from 'react'
import { findPapelizVaultNoteBacklinks } from '../links/papeliz-vault-note-index'
import type { PapelizNoteEditorSessionCache } from '../note-editor/papeliz-note-editor'
import { joinPapelizClassNames } from '../ui/papeliz-class-names'
import { usePapelizSlidingChosenHighlight } from '../ui/papeliz-sliding-chosen-highlight'
import { getVaultEntryParentFolderRelativePath, getVaultNoteTitle } from '../vault/papeliz-vault-relative-paths'
import { usePapelizFileListThisNoteStore, type PapelizFileListThisNoteView } from './papeliz-file-list-this-note-store'
import { usePapelizVaultKnowledgeStore } from './papeliz-vault-knowledge-store'
import { usePapelizWorkspaceStore } from './papeliz-workspace-store'

interface PapelizFileListThisNoteSectionProps {
  noteEditorSessionCache: PapelizNoteEditorSessionCache
}

function subscribeToDocumentSelectionChange(onDocumentSelectionChange: () => void): () => void {
  document.addEventListener('selectionchange', onDocumentSelectionChange)
  return () => document.removeEventListener('selectionchange', onDocumentSelectionChange)
}

// The open note's headings. The heading the cursor is under is marked, and a click moves there.
function PapelizThisNoteOutlineList({ noteEditorSessionCache }: PapelizFileListThisNoteSectionProps) {
  const activeVaultNoteRelativePath = usePapelizWorkspaceStore((workspaceState) => workspaceState.activeVaultNoteRelativePath)
  const vaultNoteHeadings = usePapelizVaultKnowledgeStore((knowledgeState) =>
    activeVaultNoteRelativePath === null ? undefined : knowledgeState.vaultNoteIndexEntriesByRelativePath[activeVaultNoteRelativePath]?.vaultNoteHeadings,
  )
  // The cursor's line in the note being edited; none on the locked page.
  const cursorLineNumber = useSyncExternalStore(subscribeToDocumentSelectionChange, () => {
    const activeNoteEditorView = noteEditorSessionCache.activeNoteEditorView.current
    return activeNoteEditorView === null ? null : activeNoteEditorView.state.doc.lineAt(activeNoteEditorView.state.selection.main.head).number
  })

  const goToNoteHeading = (noteHeadingIndex: number, noteHeadingLineNumber: number) => {
    const activeNoteEditorView = noteEditorSessionCache.activeNoteEditorView.current
    if (activeNoteEditorView !== null && noteHeadingLineNumber <= activeNoteEditorView.state.doc.lines) {
      const headingLineStart = activeNoteEditorView.state.doc.line(noteHeadingLineNumber).from
      activeNoteEditorView.dispatch({ selection: { anchor: headingLineStart }, effects: EditorView.scrollIntoView(headingLineStart, { y: 'start', yMargin: 32 }) })
      activeNoteEditorView.focus()
      return
    }
    // MD View with the lock on: the page's headings, in the same order.
    const renderedPageHeadings = document.querySelectorAll<HTMLElement>(
      '.papeliz-md-view-article h1, .papeliz-md-view-article h2, .papeliz-md-view-article h3, .papeliz-md-view-article h4, .papeliz-md-view-article h5, .papeliz-md-view-article h6',
    )
    renderedPageHeadings[noteHeadingIndex]?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  if (vaultNoteHeadings === undefined || vaultNoteHeadings.length === 0) {
    return <p className="px-2.5 py-1.5 text-[13px] text-papeliz-ink-subtle">No headings yet. Lines starting with # become the outline.</p>
  }
  const shallowestHeadingDepth = Math.min(...vaultNoteHeadings.map((noteHeading) => noteHeading.noteHeadingDepth))
  let headingIndexAtCursor = -1
  if (cursorLineNumber !== null) {
    vaultNoteHeadings.forEach((noteHeading, noteHeadingIndex) => {
      if (noteHeading.noteHeadingLineNumber <= cursorLineNumber) headingIndexAtCursor = noteHeadingIndex
    })
  }
  return (
    <nav aria-label="Outline">
      <ul className="flex flex-col gap-px">
        {vaultNoteHeadings.map((noteHeading, noteHeadingIndex) => {
          const isHeadingAtCursor = noteHeadingIndex === headingIndexAtCursor
          return (
            <li key={`${noteHeading.noteHeadingLineNumber}-${noteHeading.noteHeadingText}`}>
              <button
                type="button"
                aria-current={isHeadingAtCursor ? 'location' : undefined}
                onClick={() => goToNoteHeading(noteHeadingIndex, noteHeading.noteHeadingLineNumber)}
                className={joinPapelizClassNames(
                  'block w-full truncate rounded-full py-1 pr-3 text-left text-[13.5px] transition-colors',
                  isHeadingAtCursor ? 'bg-papeliz-chosen-row-ground text-papeliz-chosen-row-ink' : 'hover:bg-papeliz-hover',
                )}
                style={{ paddingLeft: 10 + (noteHeading.noteHeadingDepth - shallowestHeadingDepth) * 14 }}
              >
                <span
                  className={joinPapelizClassNames(
                    noteHeading.noteHeadingDepth === shallowestHeadingDepth && 'font-semibold',
                    noteHeading.noteHeadingDepth !== shallowestHeadingDepth && !isHeadingAtCursor && 'text-papeliz-ink-muted',
                  )}
                >
                  {noteHeading.noteHeadingText || '(untitled heading)'}
                </span>
              </button>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}

// Every note that links to the open one. A click opens it.
function PapelizThisNoteBacklinksList({ vaultNoteBacklinks }: { vaultNoteBacklinks: ReturnType<typeof findPapelizVaultNoteBacklinks> }) {
  const activeVaultNoteRelativePath = usePapelizWorkspaceStore((workspaceState) => workspaceState.activeVaultNoteRelativePath)
  const openVaultNote = usePapelizWorkspaceStore((workspaceState) => workspaceState.openVaultNote)
  if (vaultNoteBacklinks.length === 0) {
    return (
      <p className="px-2.5 py-1.5 text-[13px] text-papeliz-ink-subtle">
        No notes link to {activeVaultNoteRelativePath === null ? 'this note' : getVaultNoteTitle(activeVaultNoteRelativePath)} yet.
      </p>
    )
  }
  return (
    <ul className="flex flex-col gap-px">
      {vaultNoteBacklinks.map((vaultNoteBacklink) => (
        <li key={vaultNoteBacklink.linkingVaultNoteRelativePath}>
          <button
            type="button"
            onClick={() => void openVaultNote(vaultNoteBacklink.linkingVaultNoteRelativePath)}
            className="flex w-full items-center gap-2.5 rounded-2xl px-2.5 py-1.5 text-left transition-colors hover:bg-papeliz-hover"
          >
            <FileText className="size-4 flex-none text-papeliz-ink-subtle" aria-hidden="true" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13.5px] font-medium">{getVaultNoteTitle(vaultNoteBacklink.linkingVaultNoteRelativePath)}</span>
              <span className="block truncate text-xs text-papeliz-ink-subtle">
                {getVaultEntryParentFolderRelativePath(vaultNoteBacklink.linkingVaultNoteRelativePath) || 'Vault'}
              </span>
            </span>
            {vaultNoteBacklink.linkCount > 1 && <span className="text-xs text-papeliz-ink-subtle">{vaultNoteBacklink.linkCount} links</span>}
          </button>
        </li>
      ))}
    </ul>
  )
}

// Outline and Backlinks, at the foot of the file list: the open note's headings and the notes that link
// to it, which are about the note rather than the AI. Its two tabs are the section's own header, the
// chosen one on a sliding highlight (papeliz-webapp.css), with the fold at the row's right end. Folded,
// the row stays with both tabs plain, so one press on a tab opens straight to it. The fold and the tab
// are remembered.
export function PapelizFileListThisNoteSection({ noteEditorSessionCache }: PapelizFileListThisNoteSectionProps) {
  const activeVaultNoteRelativePath = usePapelizWorkspaceStore((workspaceState) => workspaceState.activeVaultNoteRelativePath)
  const vaultNoteIndexEntriesByRelativePath = usePapelizVaultKnowledgeStore((knowledgeState) => knowledgeState.vaultNoteIndexEntriesByRelativePath)
  const isThisNoteSectionFolded = usePapelizFileListThisNoteStore((thisNoteState) => thisNoteState.isThisNoteSectionFolded)
  const thisNoteSectionView = usePapelizFileListThisNoteStore((thisNoteState) => thisNoteState.thisNoteSectionView)
  const setThisNoteSectionFolded = usePapelizFileListThisNoteStore((thisNoteState) => thisNoteState.setThisNoteSectionFolded)
  const setThisNoteSectionView = usePapelizFileListThisNoteStore((thisNoteState) => thisNoteState.setThisNoteSectionView)
  const vaultNoteBacklinks = useMemo(
    () =>
      activeVaultNoteRelativePath === null ? [] : findPapelizVaultNoteBacklinks(Object.values(vaultNoteIndexEntriesByRelativePath), activeVaultNoteRelativePath),
    [activeVaultNoteRelativePath, vaultNoteIndexEntriesByRelativePath],
  )
  const outlineBacklinksTabListRef = useRef<HTMLDivElement>(null)
  // Folded, no tab is chosen, so the highlight goes.
  const chosenOutlineBacklinksTab: PapelizFileListThisNoteView | null = isThisNoteSectionFolded ? null : thisNoteSectionView
  usePapelizSlidingChosenHighlight(outlineBacklinksTabListRef, 'horizontal', chosenOutlineBacklinksTab, activeVaultNoteRelativePath !== null)

  if (activeVaultNoteRelativePath === null) return null
  const vaultNoteBacklinkCount = vaultNoteBacklinks.length
  // A tab shows its list, opening the section first when it is folded.
  const showOutlineBacklinksTab = (outlineBacklinksTab: PapelizFileListThisNoteView) => {
    setThisNoteSectionView(outlineBacklinksTab)
    if (isThisNoteSectionFolded) setThisNoteSectionFolded(false)
  }
  const outlineBacklinksTabs: ReadonlyArray<{ outlineBacklinksTab: PapelizFileListThisNoteView; outlineBacklinksTabContent: ReactNode }> = [
    {
      outlineBacklinksTab: 'outline',
      outlineBacklinksTabContent: (
        <>
          <List className="size-3.5 flex-none" aria-hidden="true" />
          Outline
        </>
      ),
    },
    {
      outlineBacklinksTab: 'backlinks',
      outlineBacklinksTabContent: (
        <>
          <Link2 className="size-3.5 flex-none" aria-hidden="true" />
          Backlinks
          {vaultNoteBacklinkCount > 0 && <span className="tabular-nums">{vaultNoteBacklinkCount}</span>}
        </>
      ),
    },
  ]
  return (
    <section aria-label="Outline and Backlinks" className="-mx-2.5 flex-none border-t border-papeliz-line px-2.5 pt-1.5 pb-0.5">
      <div className="flex h-9 items-center gap-0.5 pointer-coarse:h-[42px]">
        <div
          ref={outlineBacklinksTabListRef}
          role="tablist"
          aria-label="Outline and Backlinks"
          data-papeliz-sliding-highlight-axis="horizontal"
          className="papeliz-sliding-highlight-list flex min-w-0 items-center gap-0.5"
        >
          <span aria-hidden="true" className="papeliz-sliding-highlight" />
          {outlineBacklinksTabs.map(({ outlineBacklinksTab, outlineBacklinksTabContent }) => {
            const isOutlineBacklinksTabChosen = outlineBacklinksTab === chosenOutlineBacklinksTab
            return (
              <button
                key={outlineBacklinksTab}
                type="button"
                role="tab"
                aria-selected={isOutlineBacklinksTabChosen}
                data-papeliz-sliding-highlight-item=""
                data-papeliz-sliding-highlight-chosen={String(isOutlineBacklinksTabChosen)}
                onClick={() => showOutlineBacklinksTab(outlineBacklinksTab)}
                className="papeliz-outline-backlinks-tab"
              >
                {outlineBacklinksTabContent}
              </button>
            )
          })}
        </div>
        <button
          type="button"
          aria-expanded={!isThisNoteSectionFolded}
          aria-label={isThisNoteSectionFolded ? 'Open Outline and Backlinks' : 'Fold Outline and Backlinks'}
          title={isThisNoteSectionFolded ? 'Open Outline and Backlinks' : 'Fold Outline and Backlinks'}
          onClick={() => setThisNoteSectionFolded(!isThisNoteSectionFolded)}
          className="papeliz-outline-backlinks-fold"
        >
          <ChevronDown className="size-4" aria-hidden="true" />
        </button>
      </div>
      <div className="papeliz-file-list-this-note-body" data-papeliz-this-note-folded={isThisNoteSectionFolded} inert={isThisNoteSectionFolded}>
        <div>
          <div className="max-h-[min(240px,30vh)] overflow-y-auto pt-0.5 pb-1.5">
            {thisNoteSectionView === 'outline' ? (
              <PapelizThisNoteOutlineList noteEditorSessionCache={noteEditorSessionCache} />
            ) : (
              <PapelizThisNoteBacklinksList vaultNoteBacklinks={vaultNoteBacklinks} />
            )}
          </div>
        </div>
      </div>
    </section>
  )
}
