import { Check } from 'lucide-react'
import { useState } from 'react'
import { isPapelizDesktopApp } from 'virtual:papeliz-desktop-platform-availability'
import { joinPapelizClassNames } from '../ui/papeliz-class-names'
import { usePapelizSyncFlowStore } from './papeliz-sync-flow-store'
import { PapelizSyncFailureLine, PapelizSyncTextButton } from './papeliz-sync-page-parts'

// Copy Link while a sign-in waits: the sign-in page's address, for the person to paste where the tab
// didn't open. The sign-in comes back to Papeliz only where its landing can reach the waiting Papeliz:
// - on the web, through the browser's own channel between tabs of the same site, so only another tab of this
//   browser (a private window or another browser counts as elsewhere);
// - in Papeliz for Windows, through the computer, so any browser on this computer.
// The copied line says where, so a link pasted elsewhere isn't expected to sign in here.

// The words that depend on where the sign-in opens: a new tab on the web, the computer's own browser in
// Papeliz for Windows.
export const papelizSyncSignInWaitingWords = isPapelizDesktopApp
  ? {
      syncedVaultsWaitingTitle: 'Finish Signing In in Your Browser',
      syncPageWaitingLead: 'Finish signing in in your browser.',
      accountWaitingTitle: 'Finish in Your Browser',
      signInPageDidNotOpenLead: 'Browser didn’t open?',
      linkCopiedLine: 'Paste it into a browser on this computer to sign in. It won’t work on another device.',
    }
  : {
      syncedVaultsWaitingTitle: 'Finish Signing In in the New Tab',
      syncPageWaitingLead: 'Finish signing in in the new tab.',
      accountWaitingTitle: 'Finish in the New Tab',
      signInPageDidNotOpenLead: 'Tab didn’t open?',
      linkCopiedLine: 'Paste it into another tab in this browser to sign in. It won’t work in another browser or on another device.',
    }

export const papelizSyncSignInCopyLinkWords = {
  copyLinkButtonLabel: 'Copy Link',
  linkCopiedLabel: 'Copied',
  linkCopyFailedLine: 'Papeliz couldn’t copy the link here. Try again, or open the sign-in page instead.',
} as const

type PapelizSyncSignInLinkCopyState = 'not-copied' | 'copied' | 'copy-failed'

export interface PapelizSyncSignInLinkCopy {
  signInLinkCopyState: PapelizSyncSignInLinkCopyState
  copySyncSignInLink: () => void
}

// Copies a sign-in page's address. The state is kept with the address it is about, so a newer sign-in starts
// uncopied.
export function usePapelizSyncSignInLinkCopy(syncSignInPageUrl: string | null): PapelizSyncSignInLinkCopy {
  const [signInLinkCopy, setSignInLinkCopy] = useState<{ copiedSyncSignInPageUrl: string; signInLinkCopyState: PapelizSyncSignInLinkCopyState } | null>(null)
  const signInLinkCopyState = syncSignInPageUrl !== null && signInLinkCopy?.copiedSyncSignInPageUrl === syncSignInPageUrl ? signInLinkCopy.signInLinkCopyState : 'not-copied'
  const copySyncSignInLink = () => {
    if (syncSignInPageUrl === null) return
    void navigator.clipboard
      .writeText(syncSignInPageUrl)
      .then(
        () => 'copied' as const,
        () => 'copy-failed' as const,
      )
      .then((nextSignInLinkCopyState) => setSignInLinkCopy({ copiedSyncSignInPageUrl: syncSignInPageUrl, signInLinkCopyState: nextSignInLinkCopyState }))
  }
  return { signInLinkCopyState, copySyncSignInLink }
}

// The waiting sign-in's address, while one waits.
export function usePapelizSyncWaitingSignInPageUrl(): string | null {
  return usePapelizSyncFlowStore((syncFlowState) => syncFlowState.waitingSyncSignInPageUrl)
}

// Copy Link inside a line of text, or a green Copied once it has been copied.
export function PapelizSyncSignInCopyLinkButton({ signInLinkCopy }: { signInLinkCopy: PapelizSyncSignInLinkCopy }) {
  if (signInLinkCopy.signInLinkCopyState === 'copied') {
    return (
      <span className="inline-flex items-center gap-1 font-semibold text-papeliz-ok">
        <Check className="size-3" aria-hidden="true" />
        {papelizSyncSignInCopyLinkWords.linkCopiedLabel}
      </span>
    )
  }
  return <PapelizSyncTextButton onClick={signInLinkCopy.copySyncSignInLink}>{papelizSyncSignInCopyLinkWords.copyLinkButtonLabel}</PapelizSyncTextButton>
}

// Under the line once Copy Link was pressed: where the copied link works, or that it couldn't be copied.
export function PapelizSyncSignInLinkCopiedLine({ signInLinkCopy, className }: { signInLinkCopy: PapelizSyncSignInLinkCopy; className?: string }) {
  if (signInLinkCopy.signInLinkCopyState === 'copied') {
    return (
      <p role="status" className={joinPapelizClassNames('text-[12px] leading-[1.45] text-papeliz-ink-subtle', className)}>
        {papelizSyncSignInWaitingWords.linkCopiedLine}
      </p>
    )
  }
  if (signInLinkCopy.signInLinkCopyState === 'copy-failed') return <PapelizSyncFailureLine className={className}>{papelizSyncSignInCopyLinkWords.linkCopyFailedLine}</PapelizSyncFailureLine>
  return null
}

// "Tab didn’t open? Copy Link", and once copied, where to paste it: for a waiting sign-in whose tab opened.
// Nothing shows while no sign-in waits.
export function PapelizSyncSignInCopyLinkLine({ isCentered = false, className }: { isCentered?: boolean; className?: string }) {
  const waitingSyncSignInPageUrl = usePapelizSyncWaitingSignInPageUrl()
  const signInLinkCopy = usePapelizSyncSignInLinkCopy(waitingSyncSignInPageUrl)
  if (waitingSyncSignInPageUrl === null) return null
  return (
    <div className={joinPapelizClassNames('flex flex-col gap-1', isCentered ? 'items-center text-center' : 'items-start text-left', className)}>
      <p className="text-[12px] text-papeliz-ink-subtle">
        {papelizSyncSignInWaitingWords.signInPageDidNotOpenLead} <PapelizSyncSignInCopyLinkButton signInLinkCopy={signInLinkCopy} />
      </p>
      <PapelizSyncSignInLinkCopiedLine signInLinkCopy={signInLinkCopy} className={isCentered ? 'max-w-[260px]' : undefined} />
    </div>
  )
}
