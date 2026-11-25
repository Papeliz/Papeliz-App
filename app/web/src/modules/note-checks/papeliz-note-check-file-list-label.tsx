import { joinPapelizClassNames } from '../ui/papeliz-class-names'
import { usePapelizWorkspaceStore } from '../workspace/papeliz-workspace-store'
import { findPapelizNoteCheckFileListLabelKind, usePapelizNoteChecksStore } from './papeliz-note-checks-store'
import { papelizNoteCheckBroughtBackLabel, papelizNoteCheckWaitingLabel } from './papeliz-note-checks-words'

// Beside a note in the file list: Check while it waits for a choice, in amber; Brought Back, quieter, for a note
// brought back by itself that hasn't been opened since. Neither for any other note.
export function PapelizNoteCheckFileListLabel({ vaultNoteRelativePath }: { vaultNoteRelativePath: string }) {
  const papelizVaultId = usePapelizWorkspaceStore((workspaceState) => workspaceState.openVault?.papelizVaultId ?? null)
  const fileListLabelKind = usePapelizNoteChecksStore((noteChecksState) =>
    papelizVaultId === null ? null : findPapelizNoteCheckFileListLabelKind(noteChecksState, papelizVaultId, vaultNoteRelativePath),
  )
  if (fileListLabelKind === null) return null
  const isWaitingForChoice = fileListLabelKind === 'waiting-for-choice'
  return (
    <span
      data-papeliz-note-check-label={fileListLabelKind}
      className={joinPapelizClassNames(
        'ml-auto flex-none rounded-full border px-1.5 text-[10.5px] leading-4 font-semibold',
        isWaitingForChoice ? 'border-papeliz-warning-ink/30 bg-papeliz-warning text-papeliz-warning-ink' : 'border-papeliz-blue-line bg-papeliz-blue-soft text-papeliz-blue',
      )}
    >
      {isWaitingForChoice ? papelizNoteCheckWaitingLabel : papelizNoteCheckBroughtBackLabel}
    </span>
  )
}
