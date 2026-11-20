import { useState } from 'react'
import { PapelizPillButton } from '../ui/papeliz-buttons'
import { joinPapelizClassNames } from '../ui/papeliz-class-names'
import { PapelizInfoTip } from '../ui/papeliz-info-tip'
import { PapelizSyncBlockedSignInLinks } from './papeliz-sync-blocked-sign-in-links'
import type { PapelizSyncEngine } from './papeliz-sync-engine-contract'
import { describePapelizSyncSignInFromClickFailure, startPapelizSyncSignInFromClick } from './papeliz-sync-flow-store'
import { papelizSyncFreshSignInWords } from './papeliz-sync-screen-words'

// "Confirm It's You", for an action the service refused as `fresh-sign-in-required` (deleting a synced
// vault, changing a vault's passphrase, Start over, Delete account): Sign In Again opens the sign-in page
// in a new tab, and once it hands the sign-in back the screen runs its action again. While it waits, a
// tab the browser blocked leaves its link here. Not Now, where a screen offers it, lets the action go.
// The confirming action sits on the right: Not Now and Sign In Again share the row half each, and Sign In
// Again alone sits at the right edge. On the page, the box can keep its line in an ⓘ by the title instead,
// so it takes only the title and the buttons.
export function PapelizSyncFreshSignInStep({
  papelizSyncEngine,
  freshSignInLine = papelizSyncFreshSignInWords.freshSignInLine,
  freshSignInLinePlace = 'under-title',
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
  // Where the line shows: under the title, or in the ⓘ by the title for the compact box.
  freshSignInLinePlace?: 'under-title' | 'in-info-tip'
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
      {freshSignInLinePlace === 'in-info-tip' ? (
        <p className="flex items-center font-semibold">
          {papelizSyncFreshSignInWords.freshSignInTitle}
          <PapelizInfoTip
            infoTipButtonLabel={`About ${papelizSyncFreshSignInWords.freshSignInTitle}`}
            infoTipLines={[freshSignInLine]}
            infoTipButtonClassName="-my-0.5 ml-1"
          />
        </p>
      ) : (
        <>
          <p className="font-semibold">{papelizSyncFreshSignInWords.freshSignInTitle}</p>
          <p className="mt-0.5">{freshSignInLine}</p>
        </>
      )}
      <div className={onFreshSignInNotNow !== undefined ? 'mt-2 grid grid-cols-2 gap-2' : 'mt-2 flex justify-end'}>
        {onFreshSignInNotNow !== undefined && (
          <PapelizPillButton pillButtonVariant="outline" pillButtonSize="small" disabled={isFreshSignInWaiting} onClick={onFreshSignInNotNow}>
            {papelizSyncFreshSignInWords.notNowButtonLabel}
          </PapelizPillButton>
        )}
        <PapelizPillButton pillButtonVariant="primary" pillButtonSize="small" disabled={isFreshSignInWaiting} onClick={signInAgain}>
          {isFreshSignInWaiting ? papelizSyncFreshSignInWords.signInWaitingButtonLabel : papelizSyncFreshSignInWords.signInAgainButtonLabel}
        </PapelizPillButton>
      </div>
      {isFreshSignInWaiting && <PapelizSyncBlockedSignInLinks signInLinksAlignment="from-left-edge" className="mt-2" />}
    </div>
  )
}
