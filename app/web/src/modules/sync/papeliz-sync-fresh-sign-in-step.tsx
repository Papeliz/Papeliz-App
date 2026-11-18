import { useState } from 'react'
import { PapelizPillButton } from '../ui/papeliz-buttons'
import { joinPapelizClassNames } from '../ui/papeliz-class-names'
import { PapelizSyncBlockedSignInLinks } from './papeliz-sync-blocked-sign-in-links'
import type { PapelizSyncEngine } from './papeliz-sync-engine-contract'
import { describePapelizSyncSignInFromClickFailure, startPapelizSyncSignInFromClick } from './papeliz-sync-flow-store'
import { papelizSyncFreshSignInWords } from './papeliz-sync-screen-words'

// "Confirm It's You", for an action the service refused as `fresh-sign-in-required` (deleting a synced
// vault, changing a vault's passphrase, Start over, Delete account): Sign In Again opens the sign-in page
// in a new tab, and once it hands the sign-in back the screen runs its action again. While it waits, a
// tab the browser blocked leaves its link here. Not Now, where a screen offers it, lets the action go.
export function PapelizSyncFreshSignInStep({
  papelizSyncEngine,
  freshSignInLine = papelizSyncFreshSignInWords.freshSignInLine,
  signInCancelledWords = papelizSyncFreshSignInWords.signInCancelledWords,
  onFreshSignInStarted,
  onSignedInAgain,
  onFreshSignInStopped,
  onFreshSignInNotNow,
  className,
}: {
  papelizSyncEngine: PapelizSyncEngine
  // What needs it and what follows; the general line when left out.
  freshSignInLine?: string
  // What a cancelled sign-in says, for a screen whose own line already says that nothing changed.
  signInCancelledWords?: string
  onFreshSignInStarted?: () => void
  onSignedInAgain: () => void
  // Signing in failed or was cancelled: why, in words for the screen to show.
  onFreshSignInStopped: (freshSignInStopWords: string) => void
  onFreshSignInNotNow?: () => void
  className?: string
}) {
  const [isFreshSignInWaiting, setFreshSignInWaiting] = useState(false)
  const signInAgain = () => {
    setFreshSignInWaiting(true)
    onFreshSignInStarted?.()
    void startPapelizSyncSignInFromClick(papelizSyncEngine, null).then((signInFromClickOutcome) => {
      setFreshSignInWaiting(false)
      if (signInFromClickOutcome.syncSignInOutcome === 'signed-in') onSignedInAgain()
      else onFreshSignInStopped(describePapelizSyncSignInFromClickFailure(signInFromClickOutcome) ?? signInCancelledWords)
    })
  }
  return (
    <div className={joinPapelizClassNames('rounded-xl border border-papeliz-blue-line bg-papeliz-blue-soft px-3 py-2.5 text-[12.5px] leading-[1.45]', className)}>
      <p className="font-semibold">{papelizSyncFreshSignInWords.freshSignInTitle}</p>
      <p className="mt-0.5">{freshSignInLine}</p>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <PapelizPillButton pillButtonVariant="primary" pillButtonSize="small" disabled={isFreshSignInWaiting} onClick={signInAgain}>
          {isFreshSignInWaiting ? papelizSyncFreshSignInWords.signInWaitingButtonLabel : papelizSyncFreshSignInWords.signInAgainButtonLabel}
        </PapelizPillButton>
        {onFreshSignInNotNow !== undefined && (
          <PapelizPillButton pillButtonVariant="gray" pillButtonSize="small" disabled={isFreshSignInWaiting} onClick={onFreshSignInNotNow}>
            {papelizSyncFreshSignInWords.notNowButtonLabel}
          </PapelizPillButton>
        )}
      </div>
      {isFreshSignInWaiting && <PapelizSyncBlockedSignInLinks signInLinksAlignment="from-left-edge" className="mt-2" />}
    </div>
  )
}
