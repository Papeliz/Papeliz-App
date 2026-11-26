import { Check, CreditCard, LogIn } from 'lucide-react'
import { useEffect } from 'react'
import { PapelizPillButton } from '../ui/papeliz-buttons'
import { PapelizLoadingWords } from '../ui/papeliz-loading-dots'
import { PapelizLoadingRing } from '../ui/papeliz-loading-ring'
import type { PapelizSyncEngine, PapelizSyncEngineSnapshot } from './papeliz-sync-engine-contract'
import { closePapelizSyncSubscribeFlow, continuePapelizSyncSubscribeToCheckout, continuePapelizSyncSubscribeToSignIn, type PapelizSyncSubscribeStep } from './papeliz-sync-flow-store'
import { PapelizSyncWaitingSignInLinks } from './papeliz-sync-blocked-sign-in-links'
import { PapelizSyncDialogFrame, PapelizSyncFailureLine } from './papeliz-sync-page-parts'
import { papelizSyncPlanDisplayNames } from './papeliz-sync-screen-words'

// The subscribe flow after Upgrade: signing in in a new tab when signed out (a new account picks its
// server location on the sign-up card there; the app never asks for one), then checkout in a new tab.
// Set-up follows once the subscription is on (papeliz-sync-set-up-dialog.tsx).

interface PapelizSyncSubscribeDialogProps {
  papelizSyncEngine: PapelizSyncEngine
  syncEngineSnapshot: PapelizSyncEngineSnapshot
  syncSubscribeStep: PapelizSyncSubscribeStep
  syncSubscribeFailureWords: string | null
  isSyncDialogDrawnInPlace: boolean
}

export function PapelizSyncSubscribeDialog({ papelizSyncEngine, syncEngineSnapshot, syncSubscribeStep, syncSubscribeFailureWords, isSyncDialogDrawnInPlace }: PapelizSyncSubscribeDialogProps) {
  const isCheckingOut = syncSubscribeStep.syncSubscribeStepKind === 'checking-out'

  // Back from checkout's tab: read the account again, so a finished checkout shows at once.
  useEffect(() => {
    if (!isCheckingOut) return
    const readAccountOnReturn = () => {
      if (document.visibilityState === 'visible') void papelizSyncEngine.refreshSyncAccountReading()
    }
    document.addEventListener('visibilitychange', readAccountOnReturn)
    window.addEventListener('focus', readAccountOnReturn)
    return () => {
      document.removeEventListener('visibilitychange', readAccountOnReturn)
      window.removeEventListener('focus', readAccountOnReturn)
    }
  }, [isCheckingOut, papelizSyncEngine])

  const chosenPlanName = papelizSyncPlanDisplayNames[syncSubscribeStep.syncChosenPlan.syncPlanName]
  const chosenPlanLine = `${chosenPlanName}, billed ${syncSubscribeStep.syncChosenPlan.syncBillingPeriod === 'yearly' ? 'yearly' : 'monthly'}`
  const failureLine = syncSubscribeFailureWords === null ? null : <PapelizSyncFailureLine className="mt-3">{syncSubscribeFailureWords}</PapelizSyncFailureLine>

  if (syncSubscribeStep.syncSubscribeStepKind === 'sign-in' || syncSubscribeStep.syncSubscribeStepKind === 'signing-in') {
    const isSigningIn = syncSubscribeStep.syncSubscribeStepKind === 'signing-in'
    return (
      <PapelizSyncDialogFrame
        syncDialogTitleId="papeliz-sync-subscribe-dialog-title"
        SyncDialogIcon={LogIn}
        isSyncDialogDrawnOnOneSurface
        isSyncDialogDrawnInPlace={isSyncDialogDrawnInPlace}
        onSyncDialogCancel={closePapelizSyncSubscribeFlow}
        syncDialogTitle="Sign In to Subscribe"
        syncDialogIntro={
          isSigningIn
            ? 'Finish signing in, or create your account, on the page that opened in a new tab. It comes back here by itself.'
            : 'Sign in, or create your account, in a new tab. Then check out.'
        }
        syncDialogFooter={
          <>
            <PapelizPillButton pillButtonVariant="dialog-cancel" onClick={closePapelizSyncSubscribeFlow}>
              Cancel
            </PapelizPillButton>
            <PapelizPillButton pillButtonVariant="primary" disabled={isSigningIn} onClick={() => void continuePapelizSyncSubscribeToSignIn(papelizSyncEngine)}>
              {isSigningIn && <PapelizLoadingRing loadingRingTone="on-blue" />}
              {isSigningIn ? <PapelizLoadingWords loadingWords="Waiting for sign-in…" /> : 'Continue to Sign In'}
            </PapelizPillButton>
          </>
        }
      >
        <p className="mt-4 flex items-center gap-2 rounded-xl bg-papeliz-surface-soft px-3 py-2.5 text-[13px]">
          <Check className="size-4 flex-none text-papeliz-ok" aria-hidden="true" />
          <span className="min-w-0 flex-1">{chosenPlanLine}</span>
        </p>
        {isSigningIn && <PapelizSyncWaitingSignInLinks signInLinksAlignment="from-left-edge" className="mt-3" />}
        {failureLine}
      </PapelizSyncDialogFrame>
    )
  }

  const signInEmailAddress = syncEngineSnapshot.syncSignIn.syncSignInKind === 'signed-in' ? syncEngineSnapshot.syncSignIn.syncSignInEmailAddress : null
  return (
    <PapelizSyncDialogFrame
      syncDialogTitleId="papeliz-sync-subscribe-dialog-title"
      SyncDialogIcon={CreditCard}
      isSyncDialogDrawnOnOneSurface
      isSyncDialogDrawnInPlace={isSyncDialogDrawnInPlace}
      onSyncDialogCancel={closePapelizSyncSubscribeFlow}
      syncDialogTitle={isCheckingOut ? 'Finish Checkout in the New Tab' : 'Signed In. Now Check Out'}
      syncDialogIntro={
        isCheckingOut
          ? 'Checkout runs on the payment provider’s own page. When it’s done, come back here: Papeliz sets up Sync on this device next.'
          : `${signInEmailAddress === null ? 'You’re signed in.' : `You’re signed in as ${signInEmailAddress}.`} Checkout opens in a new tab, on the payment provider’s own page.`
      }
      syncDialogFooter={
        <>
          <PapelizPillButton pillButtonVariant="dialog-cancel" onClick={closePapelizSyncSubscribeFlow}>
            Cancel
          </PapelizPillButton>
          <PapelizPillButton pillButtonVariant={isCheckingOut ? 'line' : 'primary'} onClick={() => continuePapelizSyncSubscribeToCheckout(papelizSyncEngine)}>
            {isCheckingOut ? 'Open Checkout Again' : 'Continue to Checkout'}
          </PapelizPillButton>
        </>
      }
    >
      <p className="mt-4 flex items-center gap-2 rounded-xl bg-papeliz-surface-soft px-3 py-2.5 text-[13px]">
        <Check className="size-4 flex-none text-papeliz-ok" aria-hidden="true" />
        <span className="min-w-0 flex-1">{chosenPlanLine}</span>
      </p>
      {isCheckingOut && (
        <p className="mt-3 flex items-center gap-2 text-[12px] text-papeliz-ink-subtle" role="status">
          <PapelizLoadingRing />
          <PapelizLoadingWords loadingWords="Waiting for checkout to finish…" />
        </p>
      )}
      {failureLine}
    </PapelizSyncDialogFrame>
  )
}
