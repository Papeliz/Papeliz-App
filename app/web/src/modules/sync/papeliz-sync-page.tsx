import { BrushCleaning, CalendarClock, Check, CirclePause, CloudOff, CreditCard, FileQuestionMark, FileSearch, FolderOpen, Gem, GitMerge, Lock, LockOpen, Play, ShieldCheck, type LucideIcon } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { PapelizSlidingChoiceGroup } from '../ui/papeliz-sliding-choice-group'
import { PapelizPillButton } from '../ui/papeliz-buttons'
import { joinPapelizClassNames } from '../ui/papeliz-class-names'
import { usePapelizWorkspaceStore } from '../workspace/papeliz-workspace-store'
import type {
  PapelizSyncAccountReading,
  PapelizSyncAccountVaultReading,
  PapelizSyncActionOutcome,
  PapelizSyncEngine,
  PapelizSyncEngineSnapshot,
  PapelizSyncVaultEncryptionKind,
  PapelizSyncVaultHistoryDeletionReading,
  PapelizSyncWhatSyncsChoices,
} from './papeliz-sync-engine-contract'
import { readPapelizSyncActionPreviewFirstLook, usePapelizSyncEnginePreviewStore } from './papeliz-sync-engine-preview-store'
import { PapelizSyncEngineGate } from './papeliz-sync-engine-gate'
import { PapelizSyncAccountBannedPage } from './papeliz-sync-account-banned-step'
import { PapelizSyncChangeEncryptionWaitsDialog } from './papeliz-sync-change-encryption-waits-dialog'
import { usePapelizSyncOverStorageNoticeShown } from './papeliz-sync-over-storage-notice'
import { readPapelizSyncOpenVaultEncryptedOnDiskLine } from './papeliz-sync-vault-on-disk-encryption'
import { PapelizSyncDeviceLimitStep, PapelizSyncDeviceSwapSignedInLine } from './papeliz-sync-device-limit-step'
import {
  cancelPapelizSyncSignIn,
  canPapelizSyncAccountSync,
  dismissPapelizSyncDeviceSwapSignedInLine,
  openPapelizSyncSetUpDialog,
  showPapelizSyncMissingFiles,
  openPapelizSyncNoteConflictFlow,
  startPapelizSyncSignInFromClick,
  usePapelizSyncFlowStore,
} from './papeliz-sync-flow-store'
import { PapelizSyncWaitingSignInLinks } from './papeliz-sync-blocked-sign-in-links'
import {
  PapelizSyncSignInCopyLinkButton,
  PapelizSyncSignInLinkCopiedLine,
  papelizSyncSignInWaitingWords,
  usePapelizSyncSignInLinkCopy,
  usePapelizSyncWaitingSignInPageUrl,
} from './papeliz-sync-sign-in-copy-link'
import { PapelizSyncSignInFailureLine } from './papeliz-sync-sign-in-failure-line'
import { openPapelizSyncNewTabWhenAddressIsReady, papelizSyncBlockedNewTabWords } from './papeliz-sync-new-tab'
import {
  PapelizSyncFailureLine,
  PapelizSyncLoadingLine,
  PapelizSyncPageBox,
  PapelizSyncPageLabel,
  PapelizSyncPageNotice,
  PapelizSyncPageRow,
  PapelizSyncPageSmallText,
  PapelizSyncPageText,
  PapelizSyncProgressBar,
  PapelizSyncSwitch,
  PapelizSyncTextButton,
  PapelizSyncTransferReadout,
} from './papeliz-sync-page-parts'
import { PapelizSyncPlanOffersSection } from './papeliz-sync-plan-offers'
import {
  describePapelizSyncActionFailureNow,
  describePapelizSyncDay,
  describePapelizSyncDeletedCopyLineDetail,
  describePapelizSyncEndedPlanNoticeDetail,
  describePapelizSyncMissingFilesNotice,
  describePapelizSyncNoteConflictsNotice,
  describePapelizSyncNoteConflictsNoticeTitle,
  describePapelizSyncStatusForStatusBar,
  papelizSyncDeletedCopyLineTitle,
  papelizSyncEndedPlanNoticeTitle,
  papelizSyncLockedNoticeWords,
  papelizSyncMissingFilesNoticeTitle,
  papelizSyncNoteConflictsNoticeWords,
  papelizSyncPaymentFailedNoticeWords,
  papelizSyncSignedOutLine,
  papelizSyncStorageFullNoticeWords,
  readPapelizSyncDeletedCopyAt,
  describePapelizSyncTimeAgo,
  describePapelizSyncVaultHistoryDeletion,
  formatPapelizSyncByteSize,
  papelizSyncMissingFilesDialogWords,
  papelizSyncOpenVaultUpToDateTitle,
  papelizSyncVaultEncryptionKindDisplayNames,
  papelizSyncPausedNoticeWords,
  papelizSyncPauseOnThisDeviceWords,
  papelizSyncVaultEncryptionRowWords,
} from './papeliz-sync-screen-words'
import { PapelizSyncPauseOnThisDeviceDialog } from './papeliz-sync-pause-on-this-device-dialog'
import { papelizSyncStatusIcons } from './papeliz-sync-status-icons'
import { PapelizSyncSyncedVaultsSection, type PapelizSyncAccountVaultDialogRequest } from './papeliz-sync-synced-vaults-section'
import { usePapelizSyncClockTime } from './papeliz-sync-clock'
import { usePapelizSyncSettingsGearRequestStore } from './papeliz-sync-settings-gear-request-store'
import { PapelizSyncVaultHistoryDialog } from './papeliz-sync-vault-history-dialog'
import { PapelizSyncVaultHistoryFreeUpSpaceDialog } from './papeliz-sync-vault-history-free-up-space-dialog'
import { PapelizSyncNowButton, PapelizSyncVaultSyncModeRow } from './papeliz-sync-vault-sync-mode-and-sync-now'
import { isPapelizVaultKeptBeyondThisTab } from '../vault/papeliz-vault-adapter'

// The gear's Sync page, in two tabs. Plans: Free and the paid plans, with Sign In, Choose or Current
// Plan. Settings: signed out, Sign In; signed in on Free or a plan, the open vault's box. A vault that doesn't sync yet
// has its switch, which opens Turn on Sync (Standard or End-to-End). A synced vault's box starts with its status and
// Sync Now, then its Encryption switch and whether it syncs automatically. Then the synced vaults with their kinds, Version History and
// Change Encryption, what syncs, storage with Free Up Space and one button that pauses or resumes Sync on this
// device, after a confirm, sharing a row. Notices say what to do when storage is full
// (See Plans, then Free Up Space), a payment failed, the subscription ended (See Plans), Sync is paused here or an
// End-to-End vault is locked here, with an ended plan's day (read-only until a day, or kept until a day, and once
// deleted, the day it was). A note's own Version History opens from its menu in the
// file explorer, so the page has no button for it. It opens on Settings once signed in, on Plans otherwise, or when a plan
// in the address asks. A closed (banned) account has no tabs: only why, and Sign Out.

// The blue main action in a notice; the outlined button on the Plans tab, under its line. Full width either way, with
// a failed opening's words under it.
// A notice's "go on" action, Unlock: the main action's button in the app's ok green leaned toward the ink
// colour, its words in the surface colour. In light that is white on a deep green; in dark, near-black on a bright
// green. Both read at 4.5:1 or more; full width.
const papelizSyncGoActionButtonClassName =
  'w-full border-[color-mix(in_srgb,var(--color-papeliz-ok)_70%,var(--color-papeliz-ink))] bg-[color-mix(in_srgb,var(--color-papeliz-ok)_85%,var(--color-papeliz-ink))] text-papeliz-surface'
// The foot's Pause Sync: soft red, its words and edge red, so pausing reads as a stop. Resume Sync is its twin in soft
// green. Both read at 4.5:1 or more in both themes (Resume 6.2:1 in light, 8.1:1 in dark).
const papelizSyncPauseActionButtonClassName =
  'w-full border-[color-mix(in_srgb,var(--color-papeliz-diff-removed-ink)_45%,var(--color-papeliz-surface))] bg-papeliz-diff-removed text-papeliz-diff-removed-ink'
const papelizSyncResumeActionButtonClassName =
  'w-full border-[color-mix(in_srgb,var(--color-papeliz-diff-added-ink)_45%,var(--color-papeliz-surface))] bg-papeliz-diff-added text-papeliz-diff-added-ink'

function PapelizSyncManageSubscriptionButton({
  papelizSyncEngine,
  manageButtonLabel = 'Manage Subscription',
  manageButtonVariant,
  ManageButtonIcon,
}: {
  papelizSyncEngine: PapelizSyncEngine
  manageButtonLabel?: string
  manageButtonVariant: 'primary' | 'line'
  // Before its words, as Update Payment's card.
  ManageButtonIcon?: LucideIcon
}) {
  const [manageFailureWords, setManageFailureWords] = useState<string | null>(() => readPapelizSyncActionPreviewFirstLook('manage-subscription').firstSyncActionFailureWords)
  return (
    <div className="flex flex-col gap-1.5">
      <PapelizPillButton
        pillButtonVariant={manageButtonVariant}
        pillButtonSize="small"
        className="w-full"
        onClick={() => {
          setManageFailureWords(null)
          void openPapelizSyncNewTabWhenAddressIsReady(() => papelizSyncEngine.createSyncBillingPortalUrl()).then((billingTabOutcome) => {
            if (billingTabOutcome.syncNewTabOutcome === 'blocked') setManageFailureWords(papelizSyncBlockedNewTabWords)
            if (billingTabOutcome.syncNewTabOutcome === 'failed') setManageFailureWords(describePapelizSyncActionFailureNow(billingTabOutcome.syncNewTabFailedOutcome))
          })
        }}
      >
        {ManageButtonIcon !== undefined && <ManageButtonIcon className="size-3.5" aria-hidden="true" />}
        {manageButtonLabel}
      </PapelizPillButton>
      {manageFailureWords !== null && <PapelizSyncFailureLine>{manageFailureWords}</PapelizSyncFailureLine>}
    </div>
  )
}

// The open vault's Encryption switch: Standard and End-to-End side by side on a round gray track, the vault's own in
// solid blue. Choosing the other opens the change, so the switch moves only once the change is done.
function PapelizSyncVaultEncryptionKindSwitch({
  chosenSyncVaultEncryptionKind,
  isEncryptionKindSwitchDisabled,
  onOtherEncryptionKindChoose,
}: {
  chosenSyncVaultEncryptionKind: PapelizSyncVaultEncryptionKind
  isEncryptionKindSwitchDisabled: boolean
  onOtherEncryptionKindChoose: () => void
}) {
  return (
    <div
      role="radiogroup"
      aria-label={papelizSyncVaultEncryptionRowWords.encryptionKindSwitchLabel}
      aria-disabled={isEncryptionKindSwitchDisabled || undefined}
      className={joinPapelizClassNames('flex gap-0.5 rounded-full border border-papeliz-line bg-papeliz-surface-gray p-0.5', isEncryptionKindSwitchDisabled && 'opacity-60')}
    >
      {(['standard', 'end-to-end'] as const).map((syncVaultEncryptionKind) => {
        const isEncryptionKindChosen = syncVaultEncryptionKind === chosenSyncVaultEncryptionKind
        return (
          <button
            key={syncVaultEncryptionKind}
            type="button"
            role="radio"
            aria-checked={isEncryptionKindChosen}
            disabled={isEncryptionKindSwitchDisabled}
            onClick={() => {
              if (!isEncryptionKindChosen) onOtherEncryptionKindChoose()
            }}
            className={joinPapelizClassNames(
              'flex-1 rounded-full px-2.5 py-[5px] text-[12px] whitespace-nowrap transition-colors',
              isEncryptionKindChosen ? 'bg-papeliz-blue font-semibold text-white' : 'font-medium text-papeliz-ink-muted enabled:hover:text-papeliz-ink',
            )}
          >
            {papelizSyncVaultEncryptionKindDisplayNames[syncVaultEncryptionKind]}
          </button>
        )
      })}
    </div>
  )
}

// While a sign-in waits: on the tab that opened, with Copy Link to paste it elsewhere, or, when the browser
// blocked it, on its Sign In link and Copy Link. Cancel lets it go either way.
function PapelizSyncSignInWaitingLine({ className }: { className?: string }) {
  const isSyncSignInTabBlocked = usePapelizSyncFlowStore((syncFlowState) => syncFlowState.blockedSyncSignInPageUrl !== null)
  const waitingSyncSignInPageUrl = usePapelizSyncWaitingSignInPageUrl()
  const signInLinkCopy = usePapelizSyncSignInLinkCopy(waitingSyncSignInPageUrl)
  if (!isSyncSignInTabBlocked) {
    return (
      <div className={className}>
        <PapelizSyncPageSmallText>
          {papelizSyncSignInWaitingWords.syncPageWaitingLead}{' '}
          {waitingSyncSignInPageUrl !== null && (
            <>
              <PapelizSyncSignInCopyLinkButton signInLinkCopy={signInLinkCopy} />
              {' · '}
            </>
          )}
          <PapelizSyncTextButton onClick={cancelPapelizSyncSignIn}>Cancel</PapelizSyncTextButton>
        </PapelizSyncPageSmallText>
        <PapelizSyncSignInLinkCopiedLine signInLinkCopy={signInLinkCopy} className="mt-1" />
      </div>
    )
  }
  return (
    <div className={className}>
      <PapelizSyncWaitingSignInLinks signInLinksAlignment="from-left-edge" />
      <PapelizSyncPageSmallText className="mt-1.5">
        <PapelizSyncTextButton onClick={cancelPapelizSyncSignIn}>Cancel</PapelizSyncTextButton>
      </PapelizSyncPageSmallText>
    </div>
  )
}

// The Plans tab: the plan cards, and, while a sign-in started from Free's card waits, how to cancel it.
// A paid plan being paid for changes plan on its cards; the subscription's own page (Manage
// Subscription) is for cancelling and the payment method.
function PapelizSyncPlansTab({ papelizSyncEngine, syncEngineSnapshot }: { papelizSyncEngine: PapelizSyncEngine; syncEngineSnapshot: PapelizSyncEngineSnapshot }) {
  return (
    <div>
      <PapelizSyncPlanOffersSection
        papelizSyncEngine={papelizSyncEngine}
        syncEngineSnapshot={syncEngineSnapshot}
        planOffersFooter={
          // Its line, then Manage Subscription the full width under it.
          <div className="mt-2 flex flex-col gap-1.5">
            <span className="text-[11.5px] text-papeliz-ink-subtle">Cancel or update your payment method there.</span>
            <PapelizSyncManageSubscriptionButton papelizSyncEngine={papelizSyncEngine} manageButtonLabel="Manage Subscription" manageButtonVariant="line" />
          </div>
        }
      />
      {syncEngineSnapshot.syncSignIn.syncSignInKind === 'waiting-for-sign-in-page' && <PapelizSyncSignInWaitingLine className="mt-1.5" />}
    </div>
  )
}

function PapelizSyncCenteredStep({ SyncStepIcon, syncStepTitle, children }: { SyncStepIcon: LucideIcon; syncStepTitle: string; children: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 py-5 text-center">
      <span className="grid size-[52px] place-items-center rounded-full bg-papeliz-blue-soft text-papeliz-blue">
        <SyncStepIcon className="size-6" aria-hidden="true" />
      </span>
      <p className="text-[15px] font-semibold">{syncStepTitle}</p>
      {children}
    </div>
  )
}

// An ended plan: read-only, then only kept, until the synced copy is deleted. Its title over a thin line, then the day
// that matters now. See Plans picks a plan again.
function readSyncEndedNotice(syncAccount: PapelizSyncAccountReading, currentTime: number, onSyncPlansTabShow: () => void): ReactNode {
  if (syncAccount.syncSubscriptionState !== 'ended-read-only' && syncAccount.syncSubscriptionState !== 'ended-held') return undefined
  return (
    <PapelizSyncPageNotice
      syncPageNoticeTitle={papelizSyncEndedPlanNoticeTitle}
      SyncPageNoticeTitleIcon={CalendarClock}
      isSyncPageNoticeTitleRuled
      syncPageNoticeAction={
        <PapelizPillButton pillButtonVariant="primary" pillButtonSize="small" className="w-full" onClick={onSyncPlansTabShow}>
          <Gem className="size-3.5" aria-hidden="true" />
          See Plans
        </PapelizPillButton>
      }
    >
      {describePapelizSyncEndedPlanNoticeDetail(syncAccount, currentTime)}
    </PapelizSyncPageNotice>
  )
}

// Each follows its vault's kind. AI provider keys never sync; they're pasted on each device.
// Notes always sync; Attachments are every other file in the vault.
export const papelizSyncWhatSyncsSwitchRows: ReadonlyArray<{ whatSyncsChoiceName: keyof PapelizSyncWhatSyncsChoices; whatSyncsTitle: string; whatSyncsDetail?: string }> = [
  { whatSyncsChoiceName: 'isAttachmentSyncOn', whatSyncsTitle: 'Attachments', whatSyncsDetail: 'Images, PDFs, Audio and Videos' },
  { whatSyncsChoiceName: 'isAssistantChatSyncOn', whatSyncsTitle: 'Assistant Chats' },
]

export function PapelizSyncWhatSyncsSection({
  syncWhatSyncsChoices,
  onSyncWhatSyncsChoiceToggle,
}: {
  syncWhatSyncsChoices: PapelizSyncWhatSyncsChoices
  onSyncWhatSyncsChoiceToggle: (whatSyncsChoiceName: keyof PapelizSyncWhatSyncsChoices) => void
}) {
  return (
    <>
      <PapelizSyncPageLabel>What Syncs</PapelizSyncPageLabel>
      <PapelizSyncPageBox>
        <PapelizSyncPageRow syncPageRowTitle="Notes" syncPageRowDetail="Always" syncPageRowEnd={<Check className="size-4 flex-none text-papeliz-ok" aria-label="Always on" />} />
        {papelizSyncWhatSyncsSwitchRows.map((whatSyncsSwitchRow) => (
          <PapelizSyncPageRow
            key={whatSyncsSwitchRow.whatSyncsChoiceName}
            syncPageRowTitle={whatSyncsSwitchRow.whatSyncsTitle}
            syncPageRowDetail={whatSyncsSwitchRow.whatSyncsDetail}
            syncPageRowEnd={
              <PapelizSyncSwitch
                syncSwitchLabel={whatSyncsSwitchRow.whatSyncsTitle}
                isSyncSwitchOn={syncWhatSyncsChoices[whatSyncsSwitchRow.whatSyncsChoiceName]}
                onSyncSwitchToggle={() => onSyncWhatSyncsChoiceToggle(whatSyncsSwitchRow.whatSyncsChoiceName)}
              />
            }
          />
        ))}
      </PapelizSyncPageBox>
    </>
  )
}

// Sync on: this account is subscribed (or its subscription ended with vaults syncing here).
function PapelizSyncOnState({
  papelizSyncEngine,
  syncEngineSnapshot,
  syncAccount,
  onSyncPlansTabShow,
}: {
  papelizSyncEngine: PapelizSyncEngine
  syncEngineSnapshot: PapelizSyncEngineSnapshot
  syncAccount: PapelizSyncAccountReading
  onSyncPlansTabShow: () => void
}) {
  const openVault = usePapelizWorkspaceStore((workspaceState) => workspaceState.openVault)
  // A held preview (development builds only) can start with Sync Now's failure under the open vault's box, a synced
  // vault's Remove from Sync? confirm, or Free Up Space deleting.
  const [syncPageActionFailureWords, setSyncPageActionFailureWords] = useState<string | null>(() => readPapelizSyncActionPreviewFirstLook('sync-now').firstSyncActionFailureWords)
  const [accountVaultsOutcome, setAccountVaultsOutcome] = useState<PapelizSyncActionOutcome<PapelizSyncAccountVaultReading[]> | null>(null)
  const [accountVaultDialogRequest, setAccountVaultDialogRequest] = useState<PapelizSyncAccountVaultDialogRequest | null>(() => {
    const previewSyncAccountVault = readPapelizSyncActionPreviewFirstLook('account-vault-removal-confirm').previewSyncActionLook?.previewSyncAccountVault
    return previewSyncAccountVault === undefined ? null : { accountVaultDialogKind: 'delete', papelizSyncVaultId: previewSyncAccountVault.papelizSyncVaultId }
  })
  // Free Up Space starts on the open vault's, or on the vault whose Version History opened it. Opened from Version
  // History, it goes back there when it closes, and its result shows there; otherwise under Storage.
  const [freeUpSpaceDialogRequest, setFreeUpSpaceDialogRequest] = useState<{ initialPapelizSyncVaultId: string | null; isOpenedFromVaultHistory: boolean } | null>(() => {
    const previewSyncAccountVault = readPapelizSyncActionPreviewFirstLook('free-up-space').previewSyncActionLook?.previewSyncAccountVault
    return previewSyncAccountVault === undefined ? null : { initialPapelizSyncVaultId: previewSyncAccountVault.papelizSyncVaultId, isOpenedFromVaultHistory: false }
  })
  const [freeUpSpaceOutcome, setFreeUpSpaceOutcome] = useState<PapelizSyncActionOutcome<PapelizSyncVaultHistoryDeletionReading> | null>(null)
  const [vaultHistoryFreeUpSpaceOutcome, setVaultHistoryFreeUpSpaceOutcome] = useState<PapelizSyncActionOutcome<PapelizSyncVaultHistoryDeletionReading> | null>(null)
  const [vaultHistoryPapelizSyncVaultId, setVaultHistoryPapelizSyncVaultId] = useState<string | null>(null)
  // The foot's Pause/Resume button asks first: what Confirm will do, while its dialog is open.
  const [syncPauseConfirmRequest, setSyncPauseConfirmRequest] = useState<{ isSyncResumeAsked: boolean } | null>(null)
  // Change Encryption… while the open vault isn't up to date here: the dialog that says it must sync first.
  const [isChangeEncryptionWaitsDialogOpen, setIsChangeEncryptionWaitsDialogOpen] = useState(false)
  const currentTime = usePapelizSyncClockTime()
  const isOpenVaultSyncable = openVault !== null && isPapelizVaultKeptBeyondThisTab(openVault.papelizVaultAdapter.papelizVaultKind)
  // A vault encrypted on disk is never attached to the engine (papeliz-sync-vault-on-disk-encryption.ts):
  // its switch stays off, with a line saying why.
  const openVaultEncryptedOnDiskLine = openVault === null ? null : readPapelizSyncOpenVaultEncryptedOnDiskLine(openVault, syncEngineSnapshot.syncLinkedLocalVaults)
  const openVaultSyncReading = openVault === null ? undefined : syncEngineSnapshot.syncLocalVaults.find((syncLocalVault) => syncLocalVault.papelizVaultId === openVault.papelizVaultId)
  const openVaultSyncedVaultId = openVaultSyncReading?.papelizSyncVaultId ?? null
  const isReadOnly = syncAccount.syncSubscriptionState === 'ended-read-only' || syncAccount.syncSubscriptionState === 'ended-held'

  // The account's vaults: the open vault's size for its row, and the Synced vaults list. Read when the
  // page opens, again when this device's synced vaults change, when the open vault's first upload or
  // download ends, and after a delete. The account is read again with them, so Storage used counts what
  // was uploaded since it was last read (at sign-in, say, before the first upload).
  const [accountVaultsReadCount, setAccountVaultsReadCount] = useState(0)
  const linkedSyncVaultIdsText = syncEngineSnapshot.syncLinkedLocalVaults.map((syncLinkedLocalVault) => syncLinkedLocalVault.papelizSyncVaultId).join('\n')
  const isOpenVaultTransferUnderway = openVaultSyncReading?.syncVaultTransferProgress != null
  useEffect(() => {
    let isSyncPageLeft = false
    void papelizSyncEngine.listSyncedVaultsOnAccount().then((listedAccountVaultsOutcome) => {
      if (!isSyncPageLeft) setAccountVaultsOutcome(listedAccountVaultsOutcome)
    })
    void papelizSyncEngine.refreshSyncAccountReading()
    return () => {
      isSyncPageLeft = true
    }
  }, [papelizSyncEngine, openVaultSyncedVaultId, linkedSyncVaultIdsText, isOpenVaultTransferUnderway, accountVaultsReadCount])

  const syncVisiblePlanLimits = syncAccount.syncVisiblePlanLimits
  // From the account's storage numbers, so it stays up after a delete lands at full storage.
  const isOverStorage = usePapelizSyncOverStorageNoticeShown(papelizSyncEngine, syncAccount, syncEngineSnapshot.syncLocalVaults)
  // An ended plan's synced copy deleted at its day: the account is back on Free, and its vaults no longer
  // link to Sync, so only this line says what happened.
  const syncDeletedCopyAt = readPapelizSyncDeletedCopyAt(syncAccount, (syncEngineSnapshot.syncAccountBan ?? null) !== null, currentTime)
  const openVaultStatusDescription =
    openVaultSyncReading === undefined
      ? null
      : describePapelizSyncStatusForStatusBar(
          openVaultSyncReading.syncVaultStatus,
          openVaultSyncReading.syncVaultTransferProgress?.syncTransferredFileCount ?? null,
          openVaultSyncReading.syncVaultTransferProgress?.syncTransferFileCount ?? null,
          currentTime,
          syncAccount,
        )
  const OpenVaultStatusIcon = openVaultStatusDescription === null ? null : papelizSyncStatusIcons[openVaultStatusDescription.syncStatusIconKind]
  const openVaultClashes = openVault === null ? [] : syncEngineSnapshot.syncNoteClashesToSettle.filter((syncNoteClash) => syncNoteClash.papelizVaultId === openVault.papelizVaultId)

  const reportSyncPageActionOutcome = (syncPageActionOutcome: PapelizSyncActionOutcome<unknown>) =>
    setSyncPageActionFailureWords(syncPageActionOutcome.syncActionOutcome === 'failed' ? describePapelizSyncActionFailureNow(syncPageActionOutcome) : null)

  // A vault that doesn't sync yet: its switch opens Turn on Sync, which asks Standard or End-to-End. A synced vault has
  // no switch: it stops syncing by Remove from Sync, in its ⋯ menu under Synced Vaults.
  const turnOpenVaultSyncOn = () => {
    if (openVault === null || openVaultEncryptedOnDiskLine !== null || openVaultSyncReading !== undefined) return
    setSyncPageActionFailureWords(null)
    openPapelizSyncSetUpDialog({ syncSetUpDialogKind: 'turn-on-vault-sync' })
  }
  const isOpenVaultLockedHere = openVaultSyncReading?.syncVaultLockState === 'locked'
  // Switching encryption waits until this vault is up to date here (a read-only account can't switch at all).
  const isOpenVaultEncryptionChangeWaiting = openVaultSyncReading !== undefined && openVaultSyncReading.syncVaultStatus.syncStatusKind !== 'synced' && !isReadOnly
  // The open vault's encryption change, from its Encryption switch or Change Encryption… in its Manage menu. It deletes
  // the synced copy and uploads this device's notes again, so a read-only or paused account can't change it.
  const canOpenVaultEncryptionChange = openVaultSyncReading !== undefined && openVault !== null && !isReadOnly && !syncAccount.isSyncAccountPaused
  // Until this vault is up to date here, the dialog that says it must sync first opens instead.
  const openOpenVaultEncryptionChange = () => {
    if (!canOpenVaultEncryptionChange || openVault === null || openVaultSyncReading === undefined) return
    if (isOpenVaultEncryptionChangeWaiting) {
      setIsChangeEncryptionWaitsDialogOpen(true)
      return
    }
    openPapelizSyncSetUpDialog({
      syncSetUpDialogKind: 'change-vault-encryption',
      papelizVaultId: openVault.papelizVaultId,
      papelizSyncVaultId: openVaultSyncReading.papelizSyncVaultId,
      syncVaultName: openVault.papelizVaultDisplayName,
      currentSyncVaultEncryptionKind: openVaultSyncReading.syncVaultEncryptionKind,
    })
  }
  // Deleting old versions is a change to the synced copy, so a read-only or paused account can't.
  const accountVaultsForFreeUpSpace = accountVaultsOutcome?.syncActionOutcome === 'done' ? accountVaultsOutcome.syncActionDoneValue : []
  const isFreeUpSpaceOffered = !isReadOnly && !syncAccount.isSyncAccountPaused && accountVaultsForFreeUpSpace.length > 0
  const openFreeUpSpaceDialog = (initialPapelizSyncVaultId: string | null, isOpenedFromVaultHistory = false) => {
    setFreeUpSpaceOutcome(null)
    setVaultHistoryFreeUpSpaceOutcome(null)
    setFreeUpSpaceDialogRequest({ initialPapelizSyncVaultId, isOpenedFromVaultHistory })
  }
  // Outlined under the storage-full notice's See Plans; in the foot row beside Pause Sync. Full width either way.
  const freeUpSpaceButton = (freeUpSpaceButtonVariant: 'outline' | 'line') => (
    <PapelizPillButton pillButtonVariant={freeUpSpaceButtonVariant} pillButtonSize="small" className="w-full" onClick={() => openFreeUpSpaceDialog(openVaultSyncedVaultId)}>
      <BrushCleaning className="size-3.5" aria-hidden="true" />
      Free Up Space
    </PapelizPillButton>
  )
  const vaultHistoryAccountVault = accountVaultsForFreeUpSpace.find((accountVault) => accountVault.papelizSyncVaultId === vaultHistoryPapelizSyncVaultId)
  // Restoring or deleting history changes the synced copy, as Free Up Space does.
  const canSyncedCopyChange = !isReadOnly && !syncAccount.isSyncAccountPaused
  // Sync Now shows where the status bar shows it, wherever a press can sync or fetch: not while paused here, locked,
  // offline, ended or with files missing. It waits, greyed, while the account is paused, read-only or a first transfer
  // runs.
  const openVaultStatusKind = openVaultSyncReading?.syncVaultStatus.syncStatusKind
  const isSyncNowShown =
    !syncEngineSnapshot.isSyncPausedOnThisDevice &&
    (openVaultStatusKind === 'synced' || openVaultStatusKind === 'syncing' || openVaultStatusKind === 'to-settle' || openVaultStatusKind === 'waiting')
  const isSyncNowWaiting = !canSyncedCopyChange || isOpenVaultTransferUnderway
  // A titled notice's title says what the open vault's status row would, so the row steps aside for it, and the box starts
  // with Encryption: storage full, paused here, a failed payment, an ended plan, a vault locked here, files missing here
  // and notes in conflict.
  const isStorageFullNoticeShown = isOverStorage && !isReadOnly
  const isPausedNoticeShown = syncEngineSnapshot.isSyncPausedOnThisDevice
  const isPaymentFailedNoticeShown = syncAccount.syncSubscriptionState === 'payment-past-due'
  const isLockedNoticeShown = isOpenVaultLockedHere && openVaultSyncReading !== undefined && openVault !== null
  const isFilesMissingNoticeShown = openVaultStatusKind === 'files-missing' && openVault !== null
  // The notice's Review opens the conflict flow on its list of the vault's notes in conflict.
  const firstOpenVaultClash = openVaultClashes.at(0)
  const isNoteConflictsNoticeShown = firstOpenVaultClash !== undefined
  const isStatusLineSteppedAside =
    isStorageFullNoticeShown || isPausedNoticeShown || isPaymentFailedNoticeShown || isReadOnly || isLockedNoticeShown || isFilesMissingNoticeShown || isNoteConflictsNoticeShown

  return (
    <div>

      {isPaymentFailedNoticeShown && (
        <PapelizSyncPageNotice
          syncPageNoticeTitle={papelizSyncPaymentFailedNoticeWords.paymentFailedNoticeTitle}
          SyncPageNoticeTitleIcon={CreditCard}
          isSyncPageNoticeTitleRuled
          syncPageNoticeAction={
            <PapelizSyncManageSubscriptionButton
              papelizSyncEngine={papelizSyncEngine}
              manageButtonLabel={papelizSyncPaymentFailedNoticeWords.updatePaymentButtonLabel}
              manageButtonVariant="primary"
              ManageButtonIcon={CreditCard}
            />
          }
        >
          {papelizSyncPaymentFailedNoticeWords.paymentFailedNoticeLine}
        </PapelizSyncPageNotice>
      )}
      {syncAccount.syncSubscriptionState === 'ends-at-period-end' && syncAccount.syncSubscriptionEndsAt !== null && (
        <PapelizSyncPageNotice syncPageNoticeAction={<PapelizSyncManageSubscriptionButton papelizSyncEngine={papelizSyncEngine} manageButtonVariant="primary" />}>
          Your subscription ends on {describePapelizSyncDay(syncAccount.syncSubscriptionEndsAt, currentTime)}. After that the synced copy stays readable for a while.
        </PapelizSyncPageNotice>
      )}
      {isReadOnly && readSyncEndedNotice(syncAccount, currentTime, onSyncPlansTabShow)}
      {syncDeletedCopyAt !== null && (
        <PapelizSyncPageNotice>
          <b>{papelizSyncDeletedCopyLineTitle}</b>
          {describePapelizSyncDeletedCopyLineDetail(syncDeletedCopyAt, currentTime)}
        </PapelizSyncPageNotice>
      )}
      {isStorageFullNoticeShown && (
        <PapelizSyncPageNotice
          syncPageNoticeTone="alert"
          syncPageNoticeTitle={papelizSyncStorageFullNoticeWords.storageFullTitle}
          SyncPageNoticeTitleIcon={CloudOff}
          isSyncPageNoticeTitleRuled
          isSyncPageNoticeActionStacked
          syncPageNoticeAction={
            <>
              {/* Every plan's bigger plans are on the Plans tab, where a paid plan changes plan too. */}
              <PapelizPillButton pillButtonVariant="primary" pillButtonSize="small" className="w-full" onClick={onSyncPlansTabShow}>
                <Gem className="size-3.5" aria-hidden="true" />
                See Plans
              </PapelizPillButton>
              {isFreeUpSpaceOffered && freeUpSpaceButton('outline')}
            </>
          }
        >
          {papelizSyncStorageFullNoticeWords.storageFullDetail}
        </PapelizSyncPageNotice>
      )}
      {syncAccount.isSyncAccountPaused && (
        <PapelizSyncPageNotice>Papeliz paused uploads for this account. Your changes are saved here and go up once it’s lifted.</PapelizSyncPageNotice>
      )}
      {/* Paused here: the notice says so, its title over a thin line, with no button of its own; the foot's one button
          resumes. */}
      {isPausedNoticeShown && (
        <PapelizSyncPageNotice
          syncPageNoticeTone="alert"
          syncPageNoticeTitle={papelizSyncPausedNoticeWords.pausedNoticeTitle}
          SyncPageNoticeTitleIcon={CirclePause}
          isSyncPageNoticeTitleRuled
        >
          {papelizSyncPausedNoticeWords.pausedNoticeLine}
        </PapelizSyncPageNotice>
      )}
      {isLockedNoticeShown && (
        <PapelizSyncPageNotice
          syncPageNoticeTitle={papelizSyncLockedNoticeWords.lockedNoticeTitle}
          SyncPageNoticeTitleIcon={Lock}
          isSyncPageNoticeTitleRuled
          syncPageNoticeAction={
            <PapelizPillButton
              pillButtonVariant="primary"
              pillButtonSize="small"
              className={papelizSyncGoActionButtonClassName}
              onClick={() => setAccountVaultDialogRequest({ accountVaultDialogKind: 'unlock', papelizSyncVaultId: openVaultSyncReading.papelizSyncVaultId })}
            >
              <LockOpen className="size-3.5" aria-hidden="true" />
              Unlock
            </PapelizPillButton>
          }
        >
          {papelizSyncLockedNoticeWords.lockedNoticeLine}
        </PapelizSyncPageNotice>
      )}
      {isFilesMissingNoticeShown && openVaultSyncReading?.syncVaultStatus.syncStatusKind === 'files-missing' && (
        <PapelizSyncPageNotice
          syncPageNoticeTitle={papelizSyncMissingFilesNoticeTitle}
          SyncPageNoticeTitleIcon={FileQuestionMark}
          isSyncPageNoticeTitleRuled
          syncPageNoticeAction={
            <PapelizPillButton pillButtonVariant="primary" pillButtonSize="small" className="w-full" onClick={() => showPapelizSyncMissingFiles(openVault.papelizVaultId)}>
              <FileSearch className="size-3.5" aria-hidden="true" />
              {papelizSyncMissingFilesDialogWords.noticeButtonLabel}
            </PapelizPillButton>
          }
        >
          {describePapelizSyncMissingFilesNotice(openVaultSyncReading.syncVaultStatus.syncMissingFileCount)}
        </PapelizSyncPageNotice>
      )}

      {/* Notes in conflict: how many, and Review, which opens the first. */}
      {firstOpenVaultClash !== undefined && (
        <PapelizSyncPageNotice
          syncPageNoticeTone="alert"
          syncPageNoticeTitle={describePapelizSyncNoteConflictsNoticeTitle(openVaultClashes.length)}
          SyncPageNoticeTitleIcon={GitMerge}
          isSyncPageNoticeTitleRuled
          syncPageNoticeAction={
            <PapelizPillButton pillButtonVariant="primary" pillButtonSize="small" className="w-full" onClick={() => openPapelizSyncNoteConflictFlow(firstOpenVaultClash.papelizVaultId, openVaultClashes.map((syncNoteClash) => syncNoteClash.papelizSyncClashId))}>
              {papelizSyncNoteConflictsNoticeWords.reviewButtonLabel}
            </PapelizPillButton>
          }
        >
          {describePapelizSyncNoteConflictsNotice(openVaultClashes.length)}
        </PapelizSyncPageNotice>
      )}

      <PapelizSyncPageBox className="mt-3">
        {openVaultSyncReading !== undefined && openVault !== null ? (
          // A synced vault: its status first, unless a titled notice above already says it. The status word ("Up to
          // Date" once synced) over when it last synced, its full words in a tooltip, and Sync Now where a press can
          // sync, greyed while it waits.
          !isStatusLineSteppedAside &&
          openVaultStatusDescription !== null &&
          OpenVaultStatusIcon !== null && (
            <PapelizSyncPageRow
              SyncPageRowIcon={OpenVaultStatusIcon}
              isSyncPageRowIconSpinning={openVaultStatusDescription.syncStatusIconKind === 'syncing'}
              isSyncPageRowSpacious
              syncPageRowTitle={
                <span title={openVaultStatusDescription.syncStatusTitle}>
                  {openVaultStatusDescription.syncStatusIconKind === 'synced' ? papelizSyncOpenVaultUpToDateTitle : openVaultStatusDescription.syncStatusWord}
                </span>
              }
              syncPageRowDetail={
                openVaultSyncReading.syncVaultStatus.syncStatusKind === 'synced' && openVaultSyncReading.syncVaultStatus.syncLastSyncedAt !== null
                  ? `Synced ${describePapelizSyncTimeAgo(openVaultSyncReading.syncVaultStatus.syncLastSyncedAt, currentTime)}`
                  : undefined
              }
              syncPageRowEnd={
                isSyncNowShown && (
                  <PapelizSyncNowButton
                    papelizVaultDisplayName={openVault.papelizVaultDisplayName}
                    isVaultSyncing={openVaultStatusKind === 'syncing'}
                    isSyncNowDisabled={isSyncNowWaiting}
                    syncNowButtonPlace="vault-status-row"
                    onSyncNowPress={async () => {
                      reportSyncPageActionOutcome(await papelizSyncEngine.syncVaultNow(openVault.papelizVaultId))
                      return null
                    }}
                  />
                )
              }
            />
          )
        ) : isOpenVaultSyncable && openVault !== null ? (
          <PapelizSyncPageRow
            SyncPageRowIcon={FolderOpen}
            syncPageRowTitle="Sync This Vault"
            syncPageRowDetail={
              openVaultEncryptedOnDiskLine !== null ? (
                <>
                  {openVault.papelizVaultDisplayName}
                  <span className="block">{openVaultEncryptedOnDiskLine}</span>
                </>
              ) : (
                openVault.papelizVaultDisplayName
              )
            }
            syncPageRowEnd={
              <PapelizSyncSwitch
                syncSwitchLabel={`Sync “${openVault.papelizVaultDisplayName}”`}
                isSyncSwitchOn={false}
                isSyncSwitchDisabled={openVaultEncryptedOnDiskLine !== null || isReadOnly}
                onSyncSwitchToggle={turnOpenVaultSyncOn}
              />
            }
          />
        ) : (
          <PapelizSyncPageRow
            SyncPageRowIcon={FolderOpen}
            syncPageRowTitle={openVault === null ? 'No vault open' : 'The sample vault never syncs'}
            syncPageRowDetail="Open a folder or a browser vault to sync it."
          />
        )}
        {openVaultSyncReading !== undefined && (
          // What encryption is for, then the switch that says which one the vault uses. Choosing the other opens the same
          // change as Change Encryption… in the vault's Manage menu under Synced Vaults.
          <PapelizSyncPageRow
            SyncPageRowIcon={openVaultSyncReading.syncVaultEncryptionKind === 'end-to-end' ? Lock : ShieldCheck}
            isSyncPageRowSpacious
            syncPageRowTitle={papelizSyncVaultEncryptionRowWords.encryptionRowTitle}
            syncPageRowDetail={papelizSyncVaultEncryptionRowWords.encryptionRowDetail}
            syncPageRowBelow={
              <PapelizSyncVaultEncryptionKindSwitch
                chosenSyncVaultEncryptionKind={openVaultSyncReading.syncVaultEncryptionKind}
                isEncryptionKindSwitchDisabled={!canOpenVaultEncryptionChange}
                onOtherEncryptionKindChoose={openOpenVaultEncryptionChange}
              />
            }
          />
        )}
        {openVaultSyncReading !== undefined && openVault !== null && (
          <PapelizSyncVaultSyncModeRow
            papelizVaultDisplayName={openVault.papelizVaultDisplayName}
            syncVaultSyncMode={openVaultSyncReading.syncVaultSyncMode}
            isSyncModeRowDisabled={isReadOnly}
            isSyncModeRowSpacious
            onSyncVaultSyncModeChoose={async (chosenSyncVaultSyncMode) => {
              const syncModeOutcome = await papelizSyncEngine.setSyncVaultSyncMode(openVault.papelizVaultId, chosenSyncVaultSyncMode)
              return syncModeOutcome.syncActionOutcome === 'failed' ? describePapelizSyncActionFailureNow(syncModeOutcome) : null
            }}
          />
        )}
        {openVaultSyncReading?.syncVaultTransferProgress != null && (
          <div className="px-3 py-2.5">
            <PapelizSyncTransferReadout
              syncTransferWords={
                openVaultSyncReading.syncVaultTransferProgress.syncVaultTransferKind === 'first-upload'
                  ? 'Uploading'
                  : openVaultSyncReading.syncVaultTransferProgress.syncVaultTransferKind === 'first-download'
                    ? 'Downloading'
                    : 'Merging'
              }
              syncTransferredFileCount={openVaultSyncReading.syncVaultTransferProgress.syncTransferredFileCount}
              syncTransferFileCount={openVaultSyncReading.syncVaultTransferProgress.syncTransferFileCount}
            />
          </div>
        )}
      </PapelizSyncPageBox>
      {syncPageActionFailureWords !== null && <PapelizSyncFailureLine className="mt-2">{syncPageActionFailureWords}</PapelizSyncFailureLine>}

      <PapelizSyncSyncedVaultsSection
        papelizSyncEngine={papelizSyncEngine}
        accountVaultsOutcome={accountVaultsOutcome}
        openPapelizVaultId={openVault?.papelizVaultId ?? null}
        onAccountVaultsReadAgain={() => setAccountVaultsReadCount((readCount) => readCount + 1)}
        accountVaultDialogRequest={accountVaultDialogRequest}
        onAccountVaultDialogRequest={setAccountVaultDialogRequest}
        onAccountVaultHistoryOpen={(accountVault) => setVaultHistoryPapelizSyncVaultId(accountVault.papelizSyncVaultId)}
        openVaultEncryptionChange={
          // Change Encryption… for the open vault only, as its Encryption switch.
          canOpenVaultEncryptionChange && openVaultSyncReading !== undefined
            ? { papelizSyncVaultId: openVaultSyncReading.papelizSyncVaultId, onOpenVaultEncryptionChangeOpen: openOpenVaultEncryptionChange }
            : null
        }
      />
      {isChangeEncryptionWaitsDialogOpen && openVault !== null && (
        <PapelizSyncChangeEncryptionWaitsDialog
          isSyncNowDisabled={!isSyncNowShown || isSyncNowWaiting}
          onSyncNowPress={async () => {
            const syncNowOutcome = await papelizSyncEngine.syncVaultNow(openVault.papelizVaultId)
            return syncNowOutcome.syncActionOutcome === 'failed' ? describePapelizSyncActionFailureNow(syncNowOutcome) : null
          }}
          onChangeEncryptionWaitsClose={() => setIsChangeEncryptionWaitsDialogOpen(false)}
          isSyncDialogDrawnInPlace
        />
      )}
      {vaultHistoryAccountVault !== undefined && (
        <PapelizSyncVaultHistoryDialog
          key={vaultHistoryAccountVault.papelizSyncVaultId}
          syncVaultName={vaultHistoryAccountVault.syncVaultName}
          readVaultHistoryVersions={() => papelizSyncEngine.listSyncVaultHistoryVersions(vaultHistoryAccountVault.papelizSyncVaultId)}
          restoreVaultHistoryVersion={(papelizSyncVaultVersionId) => papelizSyncEngine.restoreSyncVaultHistoryVersion(vaultHistoryAccountVault.papelizSyncVaultId, papelizSyncVaultVersionId)}
          isVaultRestoreAllowed={canSyncedCopyChange}
          onVaultFreeUpSpaceOpen={
            isFreeUpSpaceOffered
              ? () => {
                  setVaultHistoryPapelizSyncVaultId(null)
                  openFreeUpSpaceDialog(vaultHistoryAccountVault.papelizSyncVaultId, true)
                }
              : undefined
          }
          vaultFreeUpSpaceOutcome={vaultHistoryFreeUpSpaceOutcome}
          onVaultHistoryClose={() => {
            setVaultHistoryPapelizSyncVaultId(null)
            setVaultHistoryFreeUpSpaceOutcome(null)
          }}
          isSyncDialogDrawnInPlace
        />
      )}

      <PapelizSyncWhatSyncsSection
        syncWhatSyncsChoices={syncEngineSnapshot.syncWhatSyncsChoices}
        onSyncWhatSyncsChoiceToggle={(whatSyncsChoiceName) =>
          void papelizSyncEngine
            .setSyncWhatSyncsChoices({
              ...syncEngineSnapshot.syncWhatSyncsChoices,
              [whatSyncsChoiceName]: !syncEngineSnapshot.syncWhatSyncsChoices[whatSyncsChoiceName],
            })
            .then(reportSyncPageActionOutcome)
        }
      />

      {syncVisiblePlanLimits !== null && (
        <>
          <PapelizSyncPageLabel>Storage</PapelizSyncPageLabel>
          <PapelizSyncProgressBar syncProgressLabel="Storage used" syncProgressFraction={syncAccount.syncStorageUsedByteLength / syncVisiblePlanLimits.syncStorageByteLimit} />
          <PapelizSyncPageSmallText className="mt-1">
            {formatPapelizSyncByteSize(syncAccount.syncStorageUsedByteLength)} of {formatPapelizSyncByteSize(syncVisiblePlanLimits.syncStorageByteLimit)}
          </PapelizSyncPageSmallText>
        </>
      )}
      {/* Free Up Space (with storage shown) and the one button that pauses Sync on this device while it syncs (in red)
          and resumes it while paused (in green), sharing one row half each; alone, that button fills the row. It asks
          first. */}
      <div className={joinPapelizClassNames(syncVisiblePlanLimits === null ? 'mt-3' : 'mt-2', 'grid auto-cols-fr grid-flow-col gap-1.5')}>
        {syncVisiblePlanLimits !== null && isFreeUpSpaceOffered && freeUpSpaceButton('line')}
        <PapelizPillButton
          pillButtonVariant="primary"
          pillButtonSize="small"
          className={syncEngineSnapshot.isSyncPausedOnThisDevice ? papelizSyncResumeActionButtonClassName : papelizSyncPauseActionButtonClassName}
          title={syncEngineSnapshot.isSyncPausedOnThisDevice ? papelizSyncPauseOnThisDeviceWords.resumeButtonTitle : papelizSyncPauseOnThisDeviceWords.pauseButtonTitle}
          onClick={() => setSyncPauseConfirmRequest({ isSyncResumeAsked: syncEngineSnapshot.isSyncPausedOnThisDevice })}
        >
          {syncEngineSnapshot.isSyncPausedOnThisDevice ? <Play className="size-3.5" aria-hidden="true" /> : <CirclePause className="size-3.5" aria-hidden="true" />}
          {syncEngineSnapshot.isSyncPausedOnThisDevice ? papelizSyncPauseOnThisDeviceWords.resumeButtonLabel : papelizSyncPauseOnThisDeviceWords.pauseButtonLabel}
        </PapelizPillButton>
      </div>
      {syncPauseConfirmRequest !== null && (
        <PapelizSyncPauseOnThisDeviceDialog
          isSyncResumeAsked={syncPauseConfirmRequest.isSyncResumeAsked}
          isSyncDialogDrawnInPlace
          onSyncPauseCancel={() => setSyncPauseConfirmRequest(null)}
          onSyncPauseConfirm={async () => {
            await papelizSyncEngine.setSyncPausedOnThisDevice(!syncPauseConfirmRequest.isSyncResumeAsked)
            setSyncPauseConfirmRequest(null)
          }}
        />
      )}
      {freeUpSpaceOutcome !== null &&
        (freeUpSpaceOutcome.syncActionOutcome === 'done' ? (
          <PapelizSyncPageSmallText className="mt-1.5">{describePapelizSyncVaultHistoryDeletion(freeUpSpaceOutcome.syncActionDoneValue)}</PapelizSyncPageSmallText>
        ) : (
          <PapelizSyncFailureLine className="mt-1.5">{describePapelizSyncActionFailureNow(freeUpSpaceOutcome)}</PapelizSyncFailureLine>
        ))}
      {freeUpSpaceDialogRequest !== null && (
        <PapelizSyncVaultHistoryFreeUpSpaceDialog
          accountVaults={accountVaultsForFreeUpSpace}
          initialPapelizSyncVaultId={freeUpSpaceDialogRequest.initialPapelizSyncVaultId}
          readVaultHistorySpace={(papelizSyncVaultId, syncVaultHistoryDeletedBeforeTime) => papelizSyncEngine.readSyncVaultHistorySpace(papelizSyncVaultId, syncVaultHistoryDeletedBeforeTime)}
          deleteVaultHistory={(papelizSyncVaultId, syncVaultHistoryDeletedBeforeTime) => papelizSyncEngine.deleteSyncVaultHistory(papelizSyncVaultId, syncVaultHistoryDeletedBeforeTime)}
          onFreeUpSpaceDone={(doneFreeUpSpaceOutcome, freedPapelizSyncVaultId) => {
            setFreeUpSpaceDialogRequest(null)
            // Back in the Version History of the vault it deleted from, with what was freed; otherwise under Storage.
            if (freeUpSpaceDialogRequest.isOpenedFromVaultHistory) {
              setVaultHistoryFreeUpSpaceOutcome(doneFreeUpSpaceOutcome)
              setVaultHistoryPapelizSyncVaultId(freedPapelizSyncVaultId)
            } else {
              setFreeUpSpaceOutcome(doneFreeUpSpaceOutcome)
            }
            // Each vault's size changed with it.
            setAccountVaultsReadCount((readCount) => readCount + 1)
          }}
          onFreeUpSpaceCancel={() => {
            setFreeUpSpaceDialogRequest(null)
            if (freeUpSpaceDialogRequest.isOpenedFromVaultHistory) setVaultHistoryPapelizSyncVaultId(freeUpSpaceDialogRequest.initialPapelizSyncVaultId)
          }}
        />
      )}
    </div>
  )
}

type PapelizSyncPageTab = 'plans' | 'settings'

// The Settings tab for each sign-in state.
function PapelizSyncSettingsTab({
  papelizSyncEngine,
  syncEngineSnapshot,
  onSyncPlansTabShow,
}: {
  papelizSyncEngine: PapelizSyncEngine
  syncEngineSnapshot: PapelizSyncEngineSnapshot
  onSyncPlansTabShow: () => void
}) {
  const currentTime = usePapelizSyncClockTime()
  const syncDeviceLimit = usePapelizSyncFlowStore((syncFlowState) => syncFlowState.syncDeviceLimit)
  const { syncSignIn, syncAccount, syncLinkedLocalVaults } = syncEngineSnapshot
  // A sign-in refused at the plan's devices: the devices to remove one of, in place of Sign In.
  if (syncSignIn.syncSignInKind !== 'signed-in' && syncDeviceLimit !== null) {
    return <PapelizSyncDeviceLimitStep papelizSyncEngine={papelizSyncEngine} syncDeviceLimit={syncDeviceLimit} onSyncPlansTabShow={onSyncPlansTabShow} />
  }
  if (syncSignIn.syncSignInKind === 'device-removed') {
    return (
      <PapelizSyncCenteredStep SyncStepIcon={CloudOff} syncStepTitle="This device is signed out of Sync">
        <PapelizSyncPageText className="max-w-[240px]">It was removed on another device, or its sign-in stopped working. Its notes are untouched.</PapelizSyncPageText>
        <PapelizPillButton pillButtonVariant="primary" pillButtonSize="small" onClick={() => void startPapelizSyncSignInFromClick(papelizSyncEngine, null, 'sync-page')}>
          Sign In Again
        </PapelizPillButton>
        <PapelizSyncSignInFailureLine syncSignInStartPlace="sync-page" className="max-w-[260px] text-left" />
      </PapelizSyncCenteredStep>
    )
  }
  if (syncSignIn.syncSignInKind !== 'signed-in') {
    return (
      <div>
        <PapelizSyncPageText>{papelizSyncSignedOutLine}</PapelizSyncPageText>
        {syncSignIn.syncSignInKind === 'waiting-for-sign-in-page' ? (
          <PapelizSyncSignInWaitingLine className="mt-2" />
        ) : (
          <div className="mt-2.5">
            <PapelizPillButton pillButtonVariant="primary" pillButtonSize="small" className="w-full" onClick={() => void startPapelizSyncSignInFromClick(papelizSyncEngine, null, 'sync-page')}>
              Sign In
            </PapelizPillButton>
          </div>
        )}
        <PapelizSyncSignInFailureLine syncSignInStartPlace="sync-page" className="mt-1.5" />
      </div>
    )
  }
  if (syncAccount === null) return <PapelizSyncLoadingLine>Reading your account…</PapelizSyncLoadingLine>
  const isSubscriptionEnded = syncAccount.syncSubscriptionState === 'ended-read-only' || syncAccount.syncSubscriptionState === 'ended-held'
  // After a subscription ended, a device that syncs vaults still shows them, read-only.
  if (!canPapelizSyncAccountSync(syncAccount) && !(isSubscriptionEnded && syncLinkedLocalVaults.length > 0)) {
    return (
      // An ended plan's notice has its own See Plans.
      <div>
        {isSubscriptionEnded ? (
          readSyncEndedNotice(syncAccount, currentTime, onSyncPlansTabShow)
        ) : (
          <PapelizSyncPageText className="mt-1">
            Choose a plan to start syncing. <PapelizSyncTextButton onClick={onSyncPlansTabShow}>See Plans</PapelizSyncTextButton>
          </PapelizSyncPageText>
        )}
      </div>
    )
  }
  return <PapelizSyncOnState papelizSyncEngine={papelizSyncEngine} syncEngineSnapshot={syncEngineSnapshot} syncAccount={syncAccount} onSyncPlansTabShow={onSyncPlansTabShow} />
}

function PapelizSyncPageForSnapshot({ papelizSyncEngine, syncEngineSnapshot }: { papelizSyncEngine: PapelizSyncEngine; syncEngineSnapshot: PapelizSyncEngineSnapshot }) {
  const syncSignInKind = syncEngineSnapshot.syncSignIn.syncSignInKind
  const isPlanPickedFromAddress = usePapelizSyncSettingsGearRequestStore((requestState) => (requestState.syncPlanPickedFromAddress?.pickedSyncPlanName ?? null) !== null)
  const syncDeviceLimit = usePapelizSyncFlowStore((syncFlowState) => syncFlowState.syncDeviceLimit)
  const syncDeviceSwapRemovedDeviceName = usePapelizSyncFlowStore((syncFlowState) => syncFlowState.syncDeviceSwapRemovedDeviceName)
  const [chosenSyncPageTab, setChosenSyncPageTab] = useState<PapelizSyncPageTab>(() => {
    // A held preview (development builds only) of a plan change or Manage Subscription starts on Plans.
    const previewSyncActionPreviewKind = usePapelizSyncEnginePreviewStore.getState().heldSyncEnginePreview?.previewSyncActionLook?.syncActionPreviewKind
    if (previewSyncActionPreviewKind?.startsWith('plan-change-') === true || previewSyncActionPreviewKind === 'manage-subscription') return 'plans'
    return (syncSignInKind === 'signed-in' || syncSignInKind === 'device-removed' || syncDeviceLimit !== null) && !isPlanPickedFromAddress ? 'settings' : 'plans'
  })
  // Signing in from Free's card or Settings goes on to Settings, where the account now shows.
  const [lastSeenSyncSignInKind, setLastSeenSyncSignInKind] = useState(syncSignInKind)
  if (syncSignInKind !== lastSeenSyncSignInKind) {
    setLastSeenSyncSignInKind(syncSignInKind)
    if (syncSignInKind === 'signed-in') setChosenSyncPageTab('settings')
  }
  // A sign-in refused at the plan's devices goes on to Settings, where its step shows.
  const [lastSeenSyncDeviceLimit, setLastSeenSyncDeviceLimit] = useState(syncDeviceLimit)
  if (syncDeviceLimit !== lastSeenSyncDeviceLimit) {
    setLastSeenSyncDeviceLimit(syncDeviceLimit)
    if (syncDeviceLimit !== null) setChosenSyncPageTab('settings')
  }
  // The line naming the device a swap removed stays until the Sync page closes.
  useEffect(() => dismissPapelizSyncDeviceSwapSignedInLine, [])
  // The step, or its confirm, sits in the middle of the room under the switch: the page fills the panel's one
  // height, and the tab fills what the switch leaves. A taller step scrolls with the page.
  const isSyncDeviceLimitStepShown = chosenSyncPageTab === 'settings' && syncSignInKind !== 'signed-in' && syncDeviceLimit !== null
  return (
    <div className={isSyncDeviceLimitStepShown ? 'flex min-h-full flex-col' : undefined}>
      <PapelizSlidingChoiceGroup<PapelizSyncPageTab>
        slidingChoiceGroupLabel="Sync"
        slidingChoiceGroupRole="tablist"
        slidingChoiceGroupTone="solid-blue"
        slidingChoices={[
          { slidingChoiceValue: 'plans', slidingChoiceContent: 'Plans' },
          { slidingChoiceValue: 'settings', slidingChoiceContent: 'Settings' },
        ]}
        chosenSlidingChoiceValue={chosenSyncPageTab}
        onSlidingChoiceSelect={setChosenSyncPageTab}
        slidingChoiceGroupClassName="mb-2.5"
      />
      <div role="tabpanel" aria-label={chosenSyncPageTab === 'plans' ? 'Plans' : 'Settings'} className={isSyncDeviceLimitStepShown ? 'flex flex-1 flex-col justify-center' : undefined}>
        {chosenSyncPageTab === 'plans' ? (
          <PapelizSyncPlansTab papelizSyncEngine={papelizSyncEngine} syncEngineSnapshot={syncEngineSnapshot} />
        ) : (
          <>
            {syncSignInKind === 'signed-in' && syncDeviceSwapRemovedDeviceName !== null && <PapelizSyncDeviceSwapSignedInLine removedSyncDeviceName={syncDeviceSwapRemovedDeviceName} />}
            <PapelizSyncSettingsTab papelizSyncEngine={papelizSyncEngine} syncEngineSnapshot={syncEngineSnapshot} onSyncPlansTabShow={() => setChosenSyncPageTab('plans')} />
          </>
        )}
      </div>
    </div>
  )
}

export function PapelizSyncPage() {
  return (
    <PapelizSyncEngineGate
      renderSyncEnginePage={(papelizSyncEngine, syncEngineSnapshot) =>
        // A closed account shows only why and Sign Out, with no tabs: the plans can't be bought.
        syncEngineSnapshot.syncSignIn.syncSignInKind === 'signed-in' && syncEngineSnapshot.syncAccountBan ? (
          <PapelizSyncAccountBannedPage papelizSyncEngine={papelizSyncEngine} />
        ) : (
          <PapelizSyncPageForSnapshot papelizSyncEngine={papelizSyncEngine} syncEngineSnapshot={syncEngineSnapshot} />
        )
      }
    />
  )
}
