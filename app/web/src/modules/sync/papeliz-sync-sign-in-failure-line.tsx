import { joinPapelizClassNames } from '../ui/papeliz-class-names'
import { usePapelizSyncSignInFailureWords, type PapelizSyncSignInStartPlace } from './papeliz-sync-flow-store'
import { PapelizSyncFailureLine } from './papeliz-sync-page-parts'

// Why the last sign-in started here didn't finish, from the flow store, so it is still there after the
// button that started it came back. It goes when the next sign-in starts. It has no close button: the
// button above it, pressed again, is the way on.
export function PapelizSyncSignInFailureLine({ syncSignInStartPlace, className }: { syncSignInStartPlace: PapelizSyncSignInStartPlace; className?: string }) {
  const syncSignInFailureWords = usePapelizSyncSignInFailureWords(syncSignInStartPlace)
  if (syncSignInFailureWords === null) return null
  return <PapelizSyncFailureLine className={joinPapelizClassNames('min-w-0', className)}>{syncSignInFailureWords}</PapelizSyncFailureLine>
}
