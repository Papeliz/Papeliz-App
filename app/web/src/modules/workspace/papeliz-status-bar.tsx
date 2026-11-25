import { AppWindow, FileText, FolderOpen, Lock, Minus, Plus } from 'lucide-react'
import { isPapelizDesktopApp } from 'virtual:papeliz-desktop-platform-availability'
import { useDeferredValue, useMemo, useState } from 'react'
import { PapelizDesktopAppUpdateStatusBarLine } from '../desktop/papeliz-desktop-app-update-parts'
import { joinPapelizClassNames } from '../ui/papeliz-class-names'
import { PapelizNoteChecksStatusBarCount } from '../note-checks/papeliz-note-checks-status-bar-count'
import { PapelizLoadingWords } from '../ui/papeliz-loading-dots'
import { PapelizLoadingRing } from '../ui/papeliz-loading-ring'
import { PapelizPopoverMenu, type PapelizPopoverMenuPosition } from '../ui/papeliz-popover-menu'
import { isPapelizSingleFileReadOnlyVaultAdapter } from '../vault/papeliz-single-file-read-only-vault-adapter'
import type { PapelizVaultKind } from '../vault/papeliz-vault-adapter'
import { isPapelizEndToEndVaultAdapter } from '../vault/papeliz-vault-encryption'
import { getVaultEntryName } from '../vault/papeliz-vault-relative-paths'
import { PapelizSyncStatusBarIndicator, PapelizSyncWorkspaceConnection } from '../sync/papeliz-sync-status-bar-indicator'
import { PapelizBrowserVaultBackupStatus } from './papeliz-browser-vault-backup-status'
import { PapelizNoteSaveConflictDialog } from './papeliz-note-save-conflict-dialog'
import { describePapelizNoteSaveFailure } from './papeliz-note-save-failure-words'
import { papelizNoteZoomPercentChoices, papelizNoteZoomPercentLimits, usePapelizNoteTypographyStore } from './papeliz-note-typography-store'
import {
  papelizEndToEndVaultLockPillTooltipText,
  papelizEndToEndVaultLockPillWords,
  papelizLockEndToEndVaultNowLabel,
  papelizLockEndToEndVaultNowTooltipText,
} from './papeliz-vault-encryption-screen-words'
import type { PapelizVaultNoteEditingLock } from './papeliz-vault-entry-locks'
import {
  selectIsVaultTextFileTabInFront,
  selectShownNoteViewMode,
  usePapelizActiveVaultNoteEditingLock,
  usePapelizWorkspaceStore,
  type PapelizNoteSaveState,
  type PapelizVaultNoteSaveConflict,
} from './papeliz-workspace-store'

const papelizWordSegmenter = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter(undefined, { granularity: 'word' }) : null
const papelizFrontmatterBlockPattern = /^---\r?\n[\s\S]*?\r?\n(---|\.\.\.)\s*(\r?\n|$)/

export function countVaultNoteWords(vaultNoteText: string): number {
  const noteTextWithoutFrontmatter = vaultNoteText.replace(papelizFrontmatterBlockPattern, '')
  if (papelizWordSegmenter === null) return noteTextWithoutFrontmatter.split(/\s+/).filter((noteWord) => /\w/.test(noteWord)).length
  let vaultNoteWordCount = 0
  for (const wordSegment of papelizWordSegmenter.segment(noteTextWithoutFrontmatter)) {
    if (wordSegment.isWordLike) vaultNoteWordCount += 1
  }
  return vaultNoteWordCount
}

function describeNoteSaveState(noteSaveState: PapelizNoteSaveState, papelizVaultKind: PapelizVaultKind, isVaultNoteDeletedElsewhere: boolean): string {
  if (noteSaveState === 'saving') return 'Saving…'
  if (noteSaveState === 'unsaved') return 'Unsaved changes'
  if (noteSaveState === 'save-failed') return 'Not saved'
  if (noteSaveState === 'save-conflict') return isVaultNoteDeletedElsewhere ? 'Moved or deleted elsewhere' : 'Changed elsewhere too'
  // The sample vault lives in memory, so its notes are Temporary: they last until the tab is reloaded or
  // closed, or, in the desktop app, until the vault is closed. Its tooltip says which.
  if (papelizVaultKind === 'folder-on-disk') return 'Saved to disk'
  if (papelizVaultKind === 'browser-vault-in-opfs') return 'Saved in browser'
  if (papelizVaultKind === 'single-file-read-only') return 'Read only'
  return 'Temporary'
}

function describeVaultNoteEditingLock(vaultNoteEditingLock: PapelizVaultNoteEditingLock | null, vaultNoteRelativePath: string | null): string {
  if (vaultNoteEditingLock === null) return ''
  // A file opened on its own says Read only where the save state shows.
  if (vaultNoteEditingLock.vaultNoteEditingLockKind === 'single-file-read-only') return ''
  if (vaultNoteEditingLock.vaultNoteEditingLockKind === 'hidden-folder') return ' · Read-only (hidden folder)'
  if (vaultNoteEditingLock.vaultNoteEditingLockKind === 'whole-vault') return ' · All notes locked'
  return vaultNoteEditingLock.lockingVaultEntryRelativePath === vaultNoteRelativePath
    ? ' · Locked'
    : ` · Locked with “${getVaultEntryName(vaultNoteEditingLock.lockingVaultEntryRelativePath)}”`
}

// The note's zoom, at the status bar's right end: - 100% +, and a click on the percentage lists the
// usual sizes. Ctrl+scroll over the note zooms too (papeliz-note-area.tsx). Phones leave it out: its
// buttons can't be big enough for a finger in the bar, and pinching zooms there.
function PapelizNoteZoomControl() {
  const noteZoomPercent = usePapelizNoteTypographyStore((typographyState) => typographyState.noteZoomPercent)
  const setNoteZoomPercent = usePapelizNoteTypographyStore((typographyState) => typographyState.setNoteZoomPercent)
  const stepNoteZoomPercent = usePapelizNoteTypographyStore((typographyState) => typographyState.stepNoteZoomPercent)
  const [noteZoomMenuPosition, setNoteZoomMenuPosition] = useState<PapelizPopoverMenuPosition | null>(null)
  return (
    <span className="flex flex-none items-center gap-0.5 max-sm:hidden" role="group" aria-label="Zoom">
      <button
        type="button"
        aria-label="Zoom Out"
        title="Zoom Out (Ctrl+scroll down)"
        disabled={noteZoomPercent <= papelizNoteZoomPercentLimits.minimumNoteZoomPercent}
        onClick={() => stepNoteZoomPercent('out')}
        className="papeliz-note-zoom-button"
      >
        <Minus className="size-3" aria-hidden="true" />
      </button>
      <button
        type="button"
        aria-label={`Zoom ${noteZoomPercent}%. Choose a size`}
        title="Zoom (Ctrl+scroll)"
        aria-haspopup="menu"
        aria-expanded={noteZoomMenuPosition !== null}
        onClick={(clickEvent) => {
          const zoomPercentButtonRect = clickEvent.currentTarget.getBoundingClientRect()
          setNoteZoomMenuPosition({ menuAnchorLeft: zoomPercentButtonRect.left - 40, menuAnchorTop: zoomPercentButtonRect.top - 6 - 9 * 36 - 8 })
        }}
        className="min-w-[42px] rounded-full px-1.5 text-center font-medium text-white tabular-nums hover:bg-white/18"
      >
        {noteZoomPercent}%
      </button>
      <button
        type="button"
        aria-label="Zoom In"
        title="Zoom In (Ctrl+scroll up)"
        disabled={noteZoomPercent >= papelizNoteZoomPercentLimits.maximumNoteZoomPercent}
        onClick={() => stepNoteZoomPercent('in')}
        className="papeliz-note-zoom-button"
      >
        <Plus className="size-3" aria-hidden="true" />
      </button>
      {noteZoomMenuPosition !== null && (
        <PapelizPopoverMenu
          menuLabel="Zoom"
          menuPosition={noteZoomMenuPosition}
          onMenuClose={() => setNoteZoomMenuPosition(null)}
          menuItems={papelizNoteZoomPercentChoices.map((noteZoomPercentChoice) => ({
            menuItemKey: `note-zoom-${noteZoomPercentChoice}`,
            menuItemLabel: `${noteZoomPercentChoice}%`,
            isMenuItemChecked: noteZoomPercentChoice === noteZoomPercent,
            onMenuItemSelect: () => setNoteZoomPercent(noteZoomPercentChoice),
          }))}
        />
      )}
    </span>
  )
}

// What the sample vault's "Temporary" means, in its tooltip.
const papelizSampleVaultTemporaryTooltipText = isPapelizDesktopApp
  ? 'The sample vault lives in memory. Closing it starts it fresh; open a folder to keep your notes.'
  : 'The sample vault lives only in this tab. Reloading or closing the tab starts it fresh; open a folder to keep your notes.'

// The blue bar across the bottom of the workspace: the vault (with a lock pill when it's End-to-end)
// and the open note's path on the left; an End-to-end vault's Lock Now, a browser vault's backup
// state, whether the note is saved, the vault's Sync state, how many words it has, which view is
// showing, and the zoom on the right. The sample vault always says Temporary there, a note open or
// not, so nobody mistakes it for storage that lasts; while a note is saving or unsaved, that state
// takes its place.
export function PapelizStatusBar() {
  const openVault = usePapelizWorkspaceStore((workspaceState) => workspaceState.openVault)
  const activeVaultNoteRelativePath = usePapelizWorkspaceStore((workspaceState) => workspaceState.activeVaultNoteRelativePath)
  const activeLoadedVaultNote = usePapelizWorkspaceStore((workspaceState) =>
    workspaceState.activeVaultNoteRelativePath === null ? undefined : workspaceState.loadedVaultNotesByRelativePath[workspaceState.activeVaultNoteRelativePath],
  )
  // A text file in front shows MD Code whatever view notes have.
  const noteViewMode = usePapelizWorkspaceStore(selectShownNoteViewMode)
  // A text file's words aren't counted: JSON and code have no words worth a count.
  const isVaultTextFileTabInFront = usePapelizWorkspaceStore(selectIsVaultTextFileTabInFront)
  const activeVaultNoteEditingLock = usePapelizActiveVaultNoteEditingLock()
  const saveVaultNoteNow = usePapelizWorkspaceStore((workspaceState) => workspaceState.saveVaultNoteNow)
  const lockOpenEndToEndVault = usePapelizWorkspaceStore((workspaceState) => workspaceState.lockOpenEndToEndVault)
  const activeVaultNoteSaveConflict = usePapelizWorkspaceStore((workspaceState) =>
    activeLoadedVaultNote === undefined ? undefined : workspaceState.vaultNoteSaveConflictsByLoadedNoteSessionId[activeLoadedVaultNote.loadedNoteSessionId],
  )
  // The clash dialog opens by itself for each new clash; Not Now hides that one until Settle.
  const [dismissedVaultNoteSaveConflict, setDismissedVaultNoteSaveConflict] = useState<PapelizVaultNoteSaveConflict | null>(null)

  const deferredVaultNoteText = useDeferredValue(isVaultTextFileTabInFront ? '' : (activeLoadedVaultNote?.draftVaultNoteText ?? ''))
  const vaultNoteWordCount = useMemo(() => countVaultNoteWords(deferredVaultNoteText), [deferredVaultNoteText])

  if (openVault === null) return null
  const openVaultKind = openVault.papelizVaultAdapter.papelizVaultKind
  const isSampleVaultInMemory = openVaultKind === 'sample-vault-in-memory'
  const openSingleFileWholePath = isPapelizSingleFileReadOnlyVaultAdapter(openVault.papelizVaultAdapter) ? openVault.papelizVaultAdapter.singleFileSource.singleFileWholePath : null
  const isOpenVaultEndToEnd = isPapelizEndToEndVaultAdapter(openVault.papelizVaultAdapter)
  const isNoteReady = activeLoadedVaultNote !== undefined && activeLoadedVaultNote.noteLoadState === 'loaded'

  return (
    // Text is white at 95% or more, which reaches 4.5:1 on the light theme's blue; only the "/" before
    // the path and the icons stay fainter.
    <footer className="flex h-7 flex-none items-center gap-4 overflow-hidden bg-papeliz-topbar px-3 text-[12px] whitespace-nowrap text-white/95 sm:px-4">
      <span
        className="flex min-w-0 items-center gap-1.5"
        title={
          openVaultKind === 'folder-on-disk'
            ? 'A folder on this device'
            : openVaultKind === 'browser-vault-in-opfs'
              ? 'Kept in this browser'
              : isPapelizDesktopApp
                ? 'Kept in memory only'
                : 'Kept in this browser tab only'
        }
      >
        {openVaultKind === 'browser-vault-in-opfs' ? (
          <AppWindow className="size-[13px] flex-none opacity-80" aria-hidden="true" />
        ) : openVaultKind === 'single-file-read-only' ? (
          <FileText className="size-[13px] flex-none opacity-80" aria-hidden="true" />
        ) : (
          <FolderOpen className="size-[13px] flex-none opacity-80" aria-hidden="true" />
        )}
        {/* A file opened on its own: its whole path in Papeliz for Windows, its name in a browser. */}
        <span className="truncate font-medium text-white">{openSingleFileWholePath ?? openVault.papelizVaultDisplayName}</span>
        {/* An End-to-end vault, unlocked: the lock, and its kind (the lock alone on a phone). */}
        {isOpenVaultEndToEnd && (
          <span
            className="flex flex-none items-center gap-1 rounded-full bg-white/20 pr-[7px] pl-1.5 text-[11px] leading-[17px] font-semibold text-white max-sm:pr-1.5"
            title={papelizEndToEndVaultLockPillTooltipText}
          >
            <Lock className="size-3" aria-hidden="true" />
            <span className="max-sm:sr-only">{papelizEndToEndVaultLockPillWords}</span>
          </span>
        )}
        {activeVaultNoteRelativePath !== null && openVaultKind !== 'single-file-read-only' && (
          <span className="truncate text-white/95 max-sm:hidden">
            <span className="text-white/60" aria-hidden="true">
              /
            </span>{' '}
            {activeVaultNoteRelativePath}
          </span>
        )}
      </span>
      <span className="ml-auto flex flex-none items-center gap-4">
        {isOpenVaultEndToEnd && (
          <button
            type="button"
            title={papelizLockEndToEndVaultNowTooltipText}
            className="font-semibold text-white underline-offset-2 hover:underline focus-visible:outline-white"
            onClick={() => void lockOpenEndToEndVault()}
          >
            {papelizLockEndToEndVaultNowLabel}
          </button>
        )}
        {/* Papeliz for Windows: a newer version ready, pressed to restart into it. */}
        <PapelizDesktopAppUpdateStatusBarLine />
        {/* Notes that wait for a choice after a stop or another app, "1 Note to Check" (note-checks/). */}
        <PapelizNoteChecksStatusBarCount papelizVaultId={openVault.papelizVaultId} />
        {openVaultKind === 'browser-vault-in-opfs' && <PapelizBrowserVaultBackupStatus papelizVaultId={openVault.papelizVaultId} />}
        {isNoteReady && activeVaultNoteRelativePath !== null && (
          <>
            <span
              className="flex items-center gap-1.5"
              title={isSampleVaultInMemory && activeLoadedVaultNote.noteSaveState === 'saved' ? papelizSampleVaultTemporaryTooltipText : undefined}
            >
              {/* Saving shows the small ring; every other state its dot. */}
              {activeLoadedVaultNote.noteSaveState === 'saving' ? (
                <PapelizLoadingRing loadingRingTone="on-blue" className="papeliz-loading-ring-small" />
              ) : (
                <span
                  aria-hidden="true"
                  className={joinPapelizClassNames(
                    'size-[7px] rounded-full',
                    activeLoadedVaultNote.noteSaveState === 'saved' && 'bg-white/85',
                    activeLoadedVaultNote.noteSaveState === 'unsaved' && 'bg-white/40',
                    (activeLoadedVaultNote.noteSaveState === 'save-failed' || activeLoadedVaultNote.noteSaveState === 'save-conflict') && 'bg-red-300',
                  )}
                />
              )}
              <span className={activeLoadedVaultNote.noteSaveState === 'save-failed' ? 'font-medium text-white' : undefined}>
                {activeLoadedVaultNote.noteSaveState === 'saving' ? (
                  <PapelizLoadingWords loadingWords="Saving…" />
                ) : (
                  describeNoteSaveState(activeLoadedVaultNote.noteSaveState, openVaultKind, activeVaultNoteSaveConflict?.vaultNoteSaveConflictKind === 'deleted-elsewhere')
                )}
              </span>
            </span>
            {activeLoadedVaultNote.noteSaveState === 'save-conflict' && activeVaultNoteSaveConflict !== undefined && (
              <>
                <button
                  type="button"
                  className="font-semibold text-white underline-offset-2 hover:underline focus-visible:outline-white"
                  onClick={() => setDismissedVaultNoteSaveConflict(null)}
                >
                  Settle
                </button>
                {dismissedVaultNoteSaveConflict !== activeVaultNoteSaveConflict && (
                  <PapelizNoteSaveConflictDialog
                    key={activeLoadedVaultNote.loadedNoteSessionId}
                    loadedNoteSessionId={activeLoadedVaultNote.loadedNoteSessionId}
                    vaultNoteSaveConflict={activeVaultNoteSaveConflict}
                    onSaveConflictDialogClose={() => setDismissedVaultNoteSaveConflict(activeVaultNoteSaveConflict)}
                  />
                )}
              </>
            )}
            {activeLoadedVaultNote.noteSaveState === 'save-failed' && (
              <>
                {/* A few plain words here; what to do is in their tooltip and in the message that
                    appeared when the save failed (papeliz-workspace.tsx). */}
                <span
                  className="max-w-[40vw] truncate text-white"
                  title={describePapelizNoteSaveFailure(activeLoadedVaultNote.noteSaveErrorMessage).noteSaveFailureAdvice}
                >
                  {describePapelizNoteSaveFailure(activeLoadedVaultNote.noteSaveErrorMessage).noteSaveFailureShortReason}
                </span>
                <button
                  type="button"
                  className="font-semibold text-white underline-offset-2 hover:underline focus-visible:outline-white"
                  onClick={() => void saveVaultNoteNow(activeVaultNoteRelativePath)}
                >
                  Try Again
                </button>
              </>
            )}
            <PapelizSyncStatusBarIndicator papelizVaultId={openVault.papelizVaultId} />
            {!isVaultTextFileTabInFront && (
              <span className="max-sm:hidden">
                {vaultNoteWordCount.toLocaleString()} {vaultNoteWordCount === 1 ? 'word' : 'words'}
              </span>
            )}
          </>
        )}
        {isSampleVaultInMemory && !(isNoteReady && activeVaultNoteRelativePath !== null) && (
          <span className="flex items-center gap-1.5" title={papelizSampleVaultTemporaryTooltipText}>
            <span aria-hidden="true" className="size-[7px] rounded-full bg-white/85" />
            Temporary
          </span>
        )}
        {!(isNoteReady && activeVaultNoteRelativePath !== null) && <PapelizSyncStatusBarIndicator papelizVaultId={openVault.papelizVaultId} />}
        <span className="max-sm:hidden">
          {noteViewMode === 'md-code' ? 'MD Code' : 'MD View'}
          {describeVaultNoteEditingLock(activeVaultNoteEditingLock, activeVaultNoteRelativePath)}
        </span>
        <PapelizNoteZoomControl />
      </span>
      <PapelizSyncWorkspaceConnection />
    </footer>
  )
}
