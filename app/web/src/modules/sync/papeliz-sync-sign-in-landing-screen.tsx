import { useEffect } from 'react'
import { PapelizPillButton } from '../ui/papeliz-buttons'
import { PapelizLoadingRing } from '../ui/papeliz-loading-ring'
import { PapelizMark } from '../ui/papeliz-mark'
import { papelizSyncSignInLandingOpenPapelizLabel, papelizSyncSignInLandingWords } from './papeliz-sync-screen-words'
import { isPapelizSyncSignInLandingTabClosedAfter, usePapelizSyncSignInLandingStore, type PapelizSyncSignInLandingStep } from './papeliz-sync-sign-in-landing-tab'

// How long a finished landing tab shows its words before it closes itself, where the browser allows it.
const papelizSyncSignInLandingTabCloseDelayMilliseconds = 1500

// The landing tab's own screen, in place of the app: the opening screen's Papeliz tile and name, then
// what became of the sign-in. It opens no vault. Once the waiting tab has the sign-in, it closes itself
// where the browser allows; otherwise it says this tab can be closed. When nothing took the sign-in, Open
// Papeliz starts the app here, to sign in again from.
export function PapelizSyncSignInLandingScreen() {
  const signInLandingStep = usePapelizSyncSignInLandingStore((signInLandingState) => signInLandingState.signInLandingStep)

  useEffect(() => {
    if (!isPapelizSyncSignInLandingTabClosedAfter(signInLandingStep)) return
    const landingTabCloseTimeout = window.setTimeout(() => window.close(), papelizSyncSignInLandingTabCloseDelayMilliseconds)
    return () => window.clearTimeout(landingTabCloseTimeout)
  }, [signInLandingStep])

  return <PapelizSyncSignInLandingCard signInLandingStep={signInLandingStep} onOpenPapeliz={() => window.location.assign('/')} />
}

interface PapelizSyncSignInLandingCardProps {
  signInLandingStep: PapelizSyncSignInLandingStep
  onOpenPapeliz: () => void
}

export function PapelizSyncSignInLandingCard({ signInLandingStep, onOpenPapeliz }: PapelizSyncSignInLandingCardProps) {
  const { signInLandingTitle, signInLandingLine } = papelizSyncSignInLandingWords[signInLandingStep]
  const isOpenPapelizShown = signInLandingStep === 'not-acknowledged' || signInLandingStep === 'not-usable'
  return (
    <main className="papeliz-loading-opening-screen" aria-busy={signInLandingStep === 'handing-over'}>
      <div className="papeliz-loading-opening-screen-group text-center">
        <span className="papeliz-loading-opening-screen-tile" aria-hidden="true">
          <PapelizMark papelizMarkSize={30} papelizMarkTone="on-blue" />
        </span>
        <p className="papeliz-loading-opening-screen-name">Papeliz</p>
        <h1 className="mt-2 text-[16px] font-semibold text-papeliz-ink">{signInLandingTitle}</h1>
        <p role="status" className="mt-1.5 text-[13.5px] leading-snug text-papeliz-ink-muted">
          {signInLandingLine}
        </p>
        {signInLandingStep === 'handing-over' && <PapelizLoadingRing className="mt-4" />}
        {isOpenPapelizShown && (
          <PapelizPillButton pillButtonVariant="primary" className="mt-5" onClick={onOpenPapeliz}>
            {papelizSyncSignInLandingOpenPapelizLabel}
          </PapelizPillButton>
        )}
      </div>
    </main>
  )
}
