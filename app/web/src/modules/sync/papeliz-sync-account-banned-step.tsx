import { Ban, LogOut } from 'lucide-react'
import { useState } from 'react'
import { PapelizPillButton } from '../ui/papeliz-buttons'
import { joinPapelizClassNames } from '../ui/papeliz-class-names'
import type { PapelizSyncEngine } from './papeliz-sync-engine-contract'
import { readPapelizSyncActionPreviewFirstLook } from './papeliz-sync-engine-preview-store'
import { rememberPapelizSyncUsedOnThisDevice } from './papeliz-sync-engine-store'
import { PapelizSyncFailureLine, PapelizSyncPageText } from './papeliz-sync-page-parts'
import { describePapelizSyncActionFailureNow, papelizSyncAccountBannedWords } from './papeliz-sync-screen-words'

// A closed (banned) account, wherever Sync would otherwise go on: the gear's Sync page, in place of both
// tabs, and the start screen's Synced Vaults page, in place of the vault list. Why, with Terms opening
// the Terms' Chargebacks section, and Sign Out. No plans, no Subscribe, no Sign In Again, no download
// and nothing to retry.
export function PapelizSyncAccountBannedStep({
  isSignOutRunning,
  signOutFailureWords,
  onSignOutClick,
  accountBannedStepClassName = 'py-5',
}: {
  isSignOutRunning: boolean
  signOutFailureWords: string | null
  onSignOutClick: () => void
  // Where it sits: padded on the gear's Sync page, centered in the Synced Vaults page's body.
  accountBannedStepClassName?: string
}) {
  const accountBannedWords = papelizSyncAccountBannedWords
  return (
    <div className={joinPapelizClassNames('flex flex-col items-center gap-2 text-center', accountBannedStepClassName)}>
      <span className="grid size-[52px] place-items-center rounded-full bg-papeliz-blue-soft text-papeliz-blue">
        <Ban className="size-6" aria-hidden="true" />
      </span>
      <p className="text-[15px] font-semibold">{accountBannedWords.bannedHeading}</p>
      <PapelizSyncPageText className="max-w-[280px]">
        {accountBannedWords.bannedReasonBeforeTermsLink}
        <a href={accountBannedWords.bannedTermsChargebacksUrl} target="_blank" rel="noopener noreferrer" className="font-semibold text-papeliz-blue hover:underline">
          {accountBannedWords.bannedTermsLinkLabel}
        </a>
        {`${accountBannedWords.bannedReasonAfterTermsLink} ${accountBannedWords.bannedSyncedCopyDeletedSentence} ${accountBannedWords.bannedNotesStaySentence}`}
      </PapelizSyncPageText>
      <PapelizPillButton pillButtonVariant="primary" pillButtonSize="small" disabled={isSignOutRunning} onClick={onSignOutClick}>
        <LogOut className="size-3.5" aria-hidden="true" />
        {accountBannedWords.signOutButtonLabel}
      </PapelizPillButton>
      {signOutFailureWords !== null && <PapelizSyncFailureLine className="max-w-[280px]">{signOutFailureWords}</PapelizSyncFailureLine>}
    </div>
  )
}

// The closed account's step with Sign Out working: what Sync kept on this device goes, the notes stay,
// and the next start no longer loads Sync.
export function PapelizSyncAccountBannedPage({ papelizSyncEngine, accountBannedStepClassName }: { papelizSyncEngine: PapelizSyncEngine; accountBannedStepClassName?: string }) {
  // A held preview (development builds only) can start Sign Out running or failed.
  const [isSignOutRunning, setIsSignOutRunning] = useState(() => readPapelizSyncActionPreviewFirstLook('closed-account-sign-out').isSyncActionRunningFirst)
  const [signOutFailureWords, setSignOutFailureWords] = useState<string | null>(() => readPapelizSyncActionPreviewFirstLook('closed-account-sign-out').firstSyncActionFailureWords)
  return (
    <PapelizSyncAccountBannedStep
      isSignOutRunning={isSignOutRunning}
      signOutFailureWords={signOutFailureWords}
      accountBannedStepClassName={accountBannedStepClassName}
      onSignOutClick={() => {
        setIsSignOutRunning(true)
        setSignOutFailureWords(null)
        void papelizSyncEngine.signOutOfSync().then((signOutOutcome) => {
          setIsSignOutRunning(false)
          if (signOutOutcome.syncActionOutcome === 'done') rememberPapelizSyncUsedOnThisDevice(false)
          else setSignOutFailureWords(describePapelizSyncActionFailureNow(signOutOutcome))
        })
      }}
    />
  )
}
