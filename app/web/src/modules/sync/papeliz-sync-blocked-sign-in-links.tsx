import { PapelizPillButton, papelizMainActionButtonColorClassName } from '../ui/papeliz-buttons'
import { joinPapelizClassNames } from '../ui/papeliz-class-names'
import { usePapelizSyncFlowStore } from './papeliz-sync-flow-store'
import { PapelizSyncSignInCopyLinkLine, PapelizSyncSignInLinkCopiedLine, papelizSyncSignInCopyLinkWords, usePapelizSyncSignInLinkCopy } from './papeliz-sync-sign-in-copy-link'

// When the browser blocked the sign-in tab: Copy Link, for pasting the address into a tab of their own, and,
// on the right as in every footer, a Sign In link the person presses themselves (a browser opens a link that
// is pressed, where it blocks a tab opened for it). The sign-in waits for that page as for a tab that opened,
// and this goes once it ends.

type PapelizSyncSignInLinksAlignment = 'centered' | 'from-left-edge'

interface PapelizSyncSignInLinksProps {
  signInLinksAlignment?: PapelizSyncSignInLinksAlignment
  className?: string
}

// While a sign-in waits: the blocked tab's links when the browser blocked it, otherwise "Tab didn’t open? Copy
// Link". Nothing shows while no sign-in waits.
export function PapelizSyncWaitingSignInLinks({ signInLinksAlignment = 'centered', className }: PapelizSyncSignInLinksProps) {
  const blockedSyncSignInPageUrl = usePapelizSyncFlowStore((syncFlowState) => syncFlowState.blockedSyncSignInPageUrl)
  if (blockedSyncSignInPageUrl !== null) {
    return <PapelizSyncSignInPageLinks syncSignInPageUrl={blockedSyncSignInPageUrl} signInLinksAlignment={signInLinksAlignment} className={className} />
  }
  return <PapelizSyncSignInCopyLinkLine isCentered={signInLinksAlignment === 'centered'} className={className} />
}

export function PapelizSyncSignInPageLinks({ syncSignInPageUrl, signInLinksAlignment = 'centered', className }: PapelizSyncSignInLinksProps & { syncSignInPageUrl: string }) {
  const isSignInLinksCentered = signInLinksAlignment === 'centered'
  const signInLinkCopy = usePapelizSyncSignInLinkCopy(syncSignInPageUrl)

  return (
    <div className={joinPapelizClassNames('flex flex-col gap-2', isSignInLinksCentered ? 'items-center text-center' : 'items-start text-left', className)}>
      <p className="max-w-[300px] text-[12.5px] leading-[1.45] text-papeliz-ink-muted">Your browser blocked the sign-in tab. Open it from here, or copy its link into a new tab.</p>
      <div className={joinPapelizClassNames('flex flex-wrap gap-2', isSignInLinksCentered && 'justify-center')}>
        <PapelizPillButton pillButtonVariant="line" pillButtonSize="small" onClick={signInLinkCopy.copySyncSignInLink}>
          {signInLinkCopy.signInLinkCopyState === 'copied' ? papelizSyncSignInCopyLinkWords.linkCopiedLabel : papelizSyncSignInCopyLinkWords.copyLinkButtonLabel}
        </PapelizPillButton>
        <a
          href={syncSignInPageUrl}
          target="_blank"
          rel="noopener"
          className={joinPapelizClassNames(
            'inline-flex h-[30px] flex-none items-center justify-center rounded-full px-3 text-[13px] font-medium whitespace-nowrap transition-[filter] duration-150 hover:brightness-110',
            papelizMainActionButtonColorClassName,
          )}
        >
          Sign In
        </a>
      </div>
      <PapelizSyncSignInLinkCopiedLine signInLinkCopy={signInLinkCopy} className={isSignInLinksCentered ? 'max-w-[300px]' : undefined} />
    </div>
  )
}
