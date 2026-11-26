import { useMemo } from 'react'
import { usePapelizWorkspaceStore } from '../workspace/papeliz-workspace-store'
import { PapelizNoteCheckWaitingIcon } from './papeliz-note-check-file-list-label'
import { listPapelizNotesWaitingForChoice, pickPapelizNextNoteToCheck, showPapelizNoteCheckCardsAgain, usePapelizNoteChecksStore } from './papeliz-note-checks-store'
import { describePapelizNotesToCheckCount, papelizNotesToCheckCountTooltip } from './papeliz-note-checks-words'
import { openPapelizNoteToCheck } from './papeliz-note-checks-workspace-watch'

// In the status bar: how many notes wait for a choice ("1 Note to Review"), after the file list label's icon. Pressing it
// opens the next one, and brings back a card put away with Not Now. A note brought back by itself isn't counted: nothing waits on it. Only what the file list shows (its
// notes and text files) is counted, so the press never opens a hidden file or an attachment as text.
export function PapelizNoteChecksStatusBarCount({ papelizVaultId }: { papelizVaultId: string }) {
  const activeVaultNoteRelativePath = usePapelizWorkspaceStore((workspaceState) => workspaceState.activeVaultNoteRelativePath)
  const vaultTreeEntries = usePapelizWorkspaceStore((workspaceState) => workspaceState.vaultTreeEntries)
  const listedVaultFileRelativePaths = useMemo(
    () => new Set(vaultTreeEntries.filter((vaultTreeEntry) => vaultTreeEntry.vaultEntryKind !== 'folder').map((vaultTreeEntry) => vaultTreeEntry.vaultEntryRelativePath)),
    [vaultTreeEntries],
  )
  // A joined list, so the store gives back the same value until a note joins or leaves it.
  const notesWaitingForChoiceText = usePapelizNoteChecksStore((noteChecksState) =>
    listPapelizNotesWaitingForChoice(noteChecksState, papelizVaultId, listedVaultFileRelativePaths).join('\n'),
  )
  const notesWaitingForChoice = useMemo(() => (notesWaitingForChoiceText === '' ? [] : notesWaitingForChoiceText.split('\n')), [notesWaitingForChoiceText])
  if (notesWaitingForChoice.length === 0) return null
  return (
    <button
      type="button"
      id="papeliz-notes-to-check-count"
      title={papelizNotesToCheckCountTooltip}
      onClick={() => {
        showPapelizNoteCheckCardsAgain()
        const nextNoteToCheck = pickPapelizNextNoteToCheck(notesWaitingForChoice, activeVaultNoteRelativePath)
        if (nextNoteToCheck !== null) openPapelizNoteToCheck(nextNoteToCheck)
      }}
      className="flex flex-none items-center gap-[5px] rounded-full border border-white/45 bg-white/10 px-2 text-[11px] leading-[17px] font-semibold text-white transition-colors hover:border-white/70 hover:bg-white/18 focus-visible:outline-white"
    >
      <PapelizNoteCheckWaitingIcon className="size-3 flex-none" />
      {describePapelizNotesToCheckCount(notesWaitingForChoice.length)}
    </button>
  )
}
