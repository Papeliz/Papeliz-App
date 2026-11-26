import { Eye, RotateCcw } from 'lucide-react'
import { joinPapelizClassNames } from '../ui/papeliz-class-names'
import { usePapelizWorkspaceStore } from '../workspace/papeliz-workspace-store'
import { findPapelizNoteCheckFileListLabelKind, usePapelizNoteChecksStore } from './papeliz-note-checks-store'
import { papelizNoteCheckBroughtBackLabel, papelizNoteCheckWaitingLabel } from './papeliz-note-checks-words'

// The icons before the labels, at their size and in their color: an eye for a note to review (the status bar's count
// wears it too), a turning-back arrow for a note restored by itself.
export function PapelizNoteCheckWaitingIcon({ className }: { className?: string }) {
  return <Eye className={className} strokeWidth={2.4} aria-hidden="true" />
}
function PapelizNoteCheckRestoredIcon({ className }: { className?: string }) {
  return <RotateCcw className={className} strokeWidth={2.4} aria-hidden="true" />
}

// Beside a note in the file list: Review while it waits for a choice, in amber; Restored, quieter, for a note brought
// back by itself that hasn't been opened since. Neither for any other note.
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
        'ml-auto flex flex-none items-center gap-[3px] rounded-full border px-1.5 text-[10.5px] leading-4 font-semibold',
        isWaitingForChoice ? 'border-papeliz-warning-ink/30 bg-papeliz-warning text-papeliz-warning-ink' : 'border-papeliz-blue-line bg-papeliz-blue-soft text-papeliz-blue',
      )}
    >
      {isWaitingForChoice ? <PapelizNoteCheckWaitingIcon className="size-[11px] flex-none" /> : <PapelizNoteCheckRestoredIcon className="size-[11px] flex-none" />}
      {isWaitingForChoice ? papelizNoteCheckWaitingLabel : papelizNoteCheckBroughtBackLabel}
    </span>
  )
}
