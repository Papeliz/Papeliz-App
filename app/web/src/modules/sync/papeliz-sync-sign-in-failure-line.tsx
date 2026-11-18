import { X } from 'lucide-react'
import { joinPapelizClassNames } from '../ui/papeliz-class-names'
import { dismissPapelizSyncSignInFailure, usePapelizSyncSignInFailureWords, type PapelizSyncSignInStartPlace } from './papeliz-sync-flow-store'
import { PapelizSyncFailureLine } from './papeliz-sync-page-parts'

// Why the last sign-in started here didn't finish, from the flow store, so it is still there after the
// button that started it came back. It goes when the next sign-in starts, or with its Dismiss button.
export function PapelizSyncSignInFailureLine({ syncSignInStartPlace, className }: { syncSignInStartPlace: PapelizSyncSignInStartPlace; className?: string }) {
  const syncSignInFailureWords = usePapelizSyncSignInFailureWords(syncSignInStartPlace)
  if (syncSignInFailureWords === null) return null
  return (
    <div className={joinPapelizClassNames('flex items-start gap-1', className)}>
      <PapelizSyncFailureLine className="min-w-0 flex-1">{syncSignInFailureWords}</PapelizSyncFailureLine>
      <button
        type="button"
        aria-label="Dismiss"
        title="Dismiss"
        onClick={dismissPapelizSyncSignInFailure}
        className="grid size-5 flex-none place-items-center rounded-full text-papeliz-ink-subtle hover:bg-papeliz-hover hover:text-papeliz-ink"
      >
        <X className="size-3" aria-hidden="true" />
      </button>
    </div>
  )
}
