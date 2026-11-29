import { CircleCheck, RefreshCw, TriangleAlert } from 'lucide-react'
import { useState } from 'react'
import { PapelizPillButton } from '../ui/papeliz-buttons'
import { PapelizLoadingWords } from '../ui/papeliz-loading-dots'
import { PapelizLoadingRing } from '../ui/papeliz-loading-ring'
import { usePapelizWorkspaceStore } from '../workspace/papeliz-workspace-store'
import type {
  PapelizSyncActionFailureKind,
  PapelizSyncEngine,
  PapelizSyncEngineSnapshot,
  PapelizSyncVaultEncryptionChoice,
  PapelizSyncVaultEncryptionKind,
} from './papeliz-sync-engine-contract'
import { closePapelizSyncSetUpDialog } from './papeliz-sync-flow-store'
import { PapelizSyncFreshSignInStep } from './papeliz-sync-fresh-sign-in-step'
import { isPapelizSyncNewPassphraseReady, PapelizSyncNewPassphraseFields } from './papeliz-sync-passphrase-fields'
import { PapelizSyncDialogFrame, PapelizSyncDialogSteps, PapelizSyncFailureLine, PapelizSyncTransferReadout } from './papeliz-sync-page-parts'
import {
  describePapelizSyncActionFailureNow,
  papelizSyncFreshSignInWords,
  papelizSyncVaultEncryptionKindDisplayNames,
  papelizSyncVaultPassphraseNotRecoverableLine,
} from './papeliz-sync-screen-words'
import {
  changePapelizSyncVaultEncryption,
  readPapelizSyncVaultOtherEncryptionKind,
  turnPapelizSyncOnAgainWithOtherEncryption,
  type PapelizSyncVaultEncryptionChangeOutcome,
  type PapelizSyncVaultEncryptionChangeStep,
} from './papeliz-sync-vault-encryption-change'
import { readPapelizHeldSyncDialogPreview } from './papeliz-sync-dialog-preview-store'

// Change Encryption, from Settings › Sync for the open vault that syncs: what happens, then the
// passphrase when it goes End-to-end, then the synced copy deleted and the vault uploaded again with
// the other kind, its progress read from the engine's snapshot. Going to Standard has no passphrase
// step. A passphrase passes straight to the engine and is kept only while typed. Deleting the synced
// copy needs a sign-in from the last 10 minutes: when the service asks one, "Confirm It's You" shows,
// and the change starts again once signed in.

type PapelizSyncChangeEncryptionDialogStep = 'what-happens' | 'passphrase' | 'syncing-again'

type PapelizSyncChangeEncryptionRunState =
  | { changeEncryptionRunKind: 'not-started' }
  | { changeEncryptionRunKind: 'running'; runningSyncVaultEncryptionChangeStep: PapelizSyncVaultEncryptionChangeStep }
  | { changeEncryptionRunKind: 'changed' }
  // Deleting the synced copy was refused for want of a recent sign-in; nothing changed yet.
  | { changeEncryptionRunKind: 'fresh-sign-in-needed' }
  | {
      changeEncryptionRunKind: 'failed'
      failedSyncVaultEncryptionChangeStep: PapelizSyncVaultEncryptionChangeStep
      // The engine's reason, when there was one; a vault encrypted on disk is refused before anything is tried.
      changeEncryptionFailureKind: PapelizSyncActionFailureKind | null
      changeEncryptionFailureWords: string
    }

interface PapelizSyncChangeEncryptionDialogProps {
  papelizSyncEngine: PapelizSyncEngine
  syncEngineSnapshot: PapelizSyncEngineSnapshot
  papelizVaultId: string
  papelizSyncVaultId: string
  syncVaultName: string
  currentSyncVaultEncryptionKind: PapelizSyncVaultEncryptionKind
  isSyncDialogDrawnInPlace: boolean
}

// The same labels on every step: the kind the vault changes to, its passphrase when it's End-to-end, then Re-Sync.
function readChangeEncryptionStepLabels(newSyncVaultEncryptionKind: PapelizSyncVaultEncryptionKind): readonly string[] {
  const newSyncVaultEncryptionKindName = papelizSyncVaultEncryptionKindDisplayNames[newSyncVaultEncryptionKind]
  return newSyncVaultEncryptionKind === 'end-to-end' ? [newSyncVaultEncryptionKindName, 'Passphrase', 'Re-Sync'] : [newSyncVaultEncryptionKindName, 'Re-Sync']
}

export function PapelizSyncChangeEncryptionDialog({
  papelizSyncEngine,
  syncEngineSnapshot,
  papelizVaultId,
  papelizSyncVaultId,
  syncVaultName,
  currentSyncVaultEncryptionKind,
  isSyncDialogDrawnInPlace,
}: PapelizSyncChangeEncryptionDialogProps) {
  const newSyncVaultEncryptionKind = readPapelizSyncVaultOtherEncryptionKind(currentSyncVaultEncryptionKind)
  const newSyncVaultEncryptionKindName = papelizSyncVaultEncryptionKindDisplayNames[newSyncVaultEncryptionKind]
  const isGoingEndToEnd = newSyncVaultEncryptionKind === 'end-to-end'
  // The eye previewer (development builds only) may open the dialog on a later step, its change running, done or failed.
  const [heldSyncDialogPreview] = useState(readPapelizHeldSyncDialogPreview)
  const [changeEncryptionDialogStep, setChangeEncryptionDialogStep] = useState<PapelizSyncChangeEncryptionDialogStep>(
    heldSyncDialogPreview?.firstChangeEncryptionDialogStep ?? 'what-happens',
  )
  const [changeEncryptionRunState, setChangeEncryptionRunState] = useState<PapelizSyncChangeEncryptionRunState>(() => {
    const firstChangeEncryptionRunLook = heldSyncDialogPreview?.firstChangeEncryptionRunLook ?? null
    if (firstChangeEncryptionRunLook === 'deleting-synced-copy' || firstChangeEncryptionRunLook === 'turning-sync-on') {
      return { changeEncryptionRunKind: 'running', runningSyncVaultEncryptionChangeStep: firstChangeEncryptionRunLook }
    }
    if (firstChangeEncryptionRunLook === 'changed' || firstChangeEncryptionRunLook === 'fresh-sign-in-needed') return { changeEncryptionRunKind: firstChangeEncryptionRunLook }
    if (firstChangeEncryptionRunLook === 'failed') {
      return {
        changeEncryptionRunKind: 'failed',
        failedSyncVaultEncryptionChangeStep: 'turning-sync-on',
        changeEncryptionFailureKind: heldSyncDialogPreview?.firstChangeEncryptionFailureKind ?? null,
        changeEncryptionFailureWords: heldSyncDialogPreview?.firstChangeEncryptionFailureWords ?? '',
      }
    }
    return { changeEncryptionRunKind: 'not-started' }
  })
  const [typedSyncVaultPassphrase, setTypedSyncVaultPassphrase] = useState('')
  const [repeatedSyncVaultPassphrase, setRepeatedSyncVaultPassphrase] = useState('')
  // Kept for Try Again after the synced copy was deleted, until the dialog closes.
  const [newSyncVaultEncryptionChoice, setNewSyncVaultEncryptionChoice] = useState<PapelizSyncVaultEncryptionChoice | null>(null)
  const isChangeEncryptionRunning = changeEncryptionRunState.changeEncryptionRunKind === 'running'
  // The vault whose Sync changes kind is the open one; its adapter says whether it's encrypted on disk.
  const workspaceOpenVault = usePapelizWorkspaceStore((workspaceState) => workspaceState.openVault)
  const syncedOpenVault = workspaceOpenVault?.papelizVaultId === papelizVaultId ? workspaceOpenVault : null
  const isEncryptedOnDiskRefusal =
    changeEncryptionRunState.changeEncryptionRunKind === 'failed' && changeEncryptionRunState.changeEncryptionFailureKind === 'vault-encrypted-on-disk'

  const followChangeEncryptionOutcome = (syncVaultEncryptionChangeOutcome: PapelizSyncVaultEncryptionChangeOutcome) => {
    if (syncVaultEncryptionChangeOutcome.syncVaultEncryptionChangeOutcome === 'changed') {
      setChangeEncryptionRunState({ changeEncryptionRunKind: 'changed' })
      // The passphrase isn't needed again: the engine now holds the vault's key.
      setTypedSyncVaultPassphrase('')
      setRepeatedSyncVaultPassphrase('')
      setNewSyncVaultEncryptionChoice(null)
      return
    }
    if (
      syncVaultEncryptionChangeOutcome.failedSyncVaultEncryptionChangeStep === 'deleting-synced-copy' &&
      syncVaultEncryptionChangeOutcome.failedSyncActionOutcome.syncActionFailureKind === 'fresh-sign-in-required'
    ) {
      setChangeEncryptionRunState({ changeEncryptionRunKind: 'fresh-sign-in-needed' })
      return
    }
    setChangeEncryptionRunState({
      changeEncryptionRunKind: 'failed',
      failedSyncVaultEncryptionChangeStep: syncVaultEncryptionChangeOutcome.failedSyncVaultEncryptionChangeStep,
      changeEncryptionFailureKind: syncVaultEncryptionChangeOutcome.failedSyncActionOutcome.syncActionFailureKind,
      changeEncryptionFailureWords: describePapelizSyncActionFailureNow(syncVaultEncryptionChangeOutcome.failedSyncActionOutcome),
    })
  }
  const followChangeEncryptionStep = (runningSyncVaultEncryptionChangeStep: PapelizSyncVaultEncryptionChangeStep) =>
    setChangeEncryptionRunState({ changeEncryptionRunKind: 'running', runningSyncVaultEncryptionChangeStep })

  const startChangingEncryption = () => {
    const chosenSyncVaultEncryptionChoice: PapelizSyncVaultEncryptionChoice = isGoingEndToEnd
      ? { syncVaultEncryptionKind: 'end-to-end', syncVaultPassphrase: typedSyncVaultPassphrase }
      : { syncVaultEncryptionKind: 'standard' }
    setNewSyncVaultEncryptionChoice(chosenSyncVaultEncryptionChoice)
    setChangeEncryptionDialogStep('syncing-again')
    // The vault closed meanwhile: nothing is deleted.
    if (syncedOpenVault === null) {
      setChangeEncryptionRunState({
        changeEncryptionRunKind: 'failed',
        failedSyncVaultEncryptionChangeStep: 'deleting-synced-copy',
        changeEncryptionFailureKind: 'not-found',
        changeEncryptionFailureWords: describePapelizSyncActionFailureNow({ syncActionOutcome: 'failed', syncActionFailureKind: 'not-found', syncActionFailureMessage: 'The vault isn’t open any more.', syncRetryAt: null }),
      })
      return
    }
    void changePapelizSyncVaultEncryption(
      papelizSyncEngine,
      { syncedOpenVault, papelizSyncVaultId, newSyncVaultEncryptionChoice: chosenSyncVaultEncryptionChoice },
      followChangeEncryptionStep,
    ).then(followChangeEncryptionOutcome)
  }
  const tryChangingEncryptionAgain = () => {
    if (changeEncryptionRunState.changeEncryptionRunKind !== 'failed') return
    if (changeEncryptionRunState.failedSyncVaultEncryptionChangeStep === 'turning-sync-on' && newSyncVaultEncryptionChoice !== null && syncedOpenVault !== null) {
      void turnPapelizSyncOnAgainWithOtherEncryption(papelizSyncEngine, syncedOpenVault, newSyncVaultEncryptionChoice, followChangeEncryptionStep).then(followChangeEncryptionOutcome)
      return
    }
    startChangingEncryption()
  }

  const dialogFrameProps = {
    syncDialogTitleId: 'papeliz-sync-change-encryption-dialog-title',
    SyncDialogIcon: RefreshCw,
    syncDialogSteps: (
      <PapelizSyncDialogSteps
        syncDialogStepLabels={readChangeEncryptionStepLabels(newSyncVaultEncryptionKind)}
        currentSyncDialogStepIndex={
          changeEncryptionDialogStep === 'what-happens' ? 0 : changeEncryptionDialogStep === 'passphrase' ? 1 : readChangeEncryptionStepLabels(newSyncVaultEncryptionKind).length - 1
        }
      />
    ),
    isSyncDialogDrawnOnOneSurface: true,
    isSyncDialogDrawnInPlace,
    // A preview's dialog runs nothing, so Esc closes it whatever its step shows.
    onSyncDialogCancel: () => {
      if (!isChangeEncryptionRunning || heldSyncDialogPreview !== null) closePapelizSyncSetUpDialog()
    },
  }
  // Step 1's list says the synced copy is deleted first, so the button only names the step.
  const changeEncryptionReSyncButton = (isChangeEncryptionReSyncReady: boolean) => (
    <PapelizPillButton pillButtonVariant="primary" disabled={!isChangeEncryptionReSyncReady} onClick={startChangingEncryption}>
      Re-Sync
    </PapelizPillButton>
  )

  // 1. What happens, before anything changes.
  if (changeEncryptionDialogStep === 'what-happens') {
    return (
      <PapelizSyncDialogFrame
        {...dialogFrameProps}
        syncDialogTitle={`Change “${syncVaultName}” to ${newSyncVaultEncryptionKindName}?`}
        syncDialogFooter={
          <>
            <PapelizPillButton pillButtonVariant="dialog-cancel" onClick={closePapelizSyncSetUpDialog}>
              Cancel
            </PapelizPillButton>
            {isGoingEndToEnd ? (
              <PapelizPillButton pillButtonVariant="primary" onClick={() => setChangeEncryptionDialogStep('passphrase')}>
                Continue
              </PapelizPillButton>
            ) : (
              changeEncryptionReSyncButton(true)
            )}
          </>
        }
      >
        <ul className="mt-4 flex list-disc flex-col gap-1.5 pl-5 text-[13px] leading-[1.45] text-papeliz-ink-muted">
          <li>
            Its synced copy and its old versions are deleted from Sync, then it uploads again,{' '}
            {isGoingEndToEnd ? 'locked with a passphrase only you know.' : 'with a key Papeliz keeps, so it needs no passphrase.'}
          </li>
          <li>The notes on this device don’t change.</li>
          <li>Your other devices stop syncing it. On each, download it again from Synced Vaults{isGoingEndToEnd ? ' and type the passphrase' : ''}.</li>
        </ul>
      </PapelizSyncDialogFrame>
    )
  }

  // 2. End-to-end: its passphrase, twice.
  if (changeEncryptionDialogStep === 'passphrase') {
    const isNewPassphraseReady = isPapelizSyncNewPassphraseReady(typedSyncVaultPassphrase, repeatedSyncVaultPassphrase)
    return (
      <PapelizSyncDialogFrame
        {...dialogFrameProps}
        syncDialogTitle={`Choose a Passphrase for “${syncVaultName}”`}
        syncDialogIntro="It locks this vault before anything leaves this device. You type it once on each device that downloads it."
        syncDialogFooter={
          <>
            <PapelizPillButton
              pillButtonVariant="dialog-cancel"
              onClick={() => {
                setTypedSyncVaultPassphrase('')
                setRepeatedSyncVaultPassphrase('')
                setChangeEncryptionDialogStep('what-happens')
              }}
            >
              Back
            </PapelizPillButton>
            {changeEncryptionReSyncButton(isNewPassphraseReady)}
          </>
        }
      >
        <form
          onSubmit={(submitEvent) => {
            submitEvent.preventDefault()
            if (isNewPassphraseReady) startChangingEncryption()
          }}
        >
          <PapelizSyncNewPassphraseFields
            newSyncPassphrase={typedSyncVaultPassphrase}
            onNewSyncPassphraseChange={setTypedSyncVaultPassphrase}
            repeatedSyncPassphrase={repeatedSyncVaultPassphrase}
            onRepeatedSyncPassphraseChange={setRepeatedSyncVaultPassphrase}
            newSyncPassphraseFieldLabel="Passphrase"
          />
          <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
        </form>
        <p className="mt-3 flex items-start gap-2 rounded-xl bg-papeliz-warning px-3 py-2.5 text-[12.5px] leading-[1.45] text-papeliz-warning-ink">
          <TriangleAlert className="mt-0.5 size-[15px] flex-none" aria-hidden="true" />
          <span>{papelizSyncVaultPassphraseNotRecoverableLine}</span>
        </p>
      </PapelizSyncDialogFrame>
    )
  }

  // 3. Syncing again: the synced copy deleted, Sync on again, then the upload's progress.
  const vaultSyncReading = syncEngineSnapshot.syncLocalVaults.find((syncLocalVault) => syncLocalVault.papelizVaultId === papelizVaultId)
  const syncVaultTransferProgress = vaultSyncReading?.syncVaultTransferProgress ?? null
  const isChanged = changeEncryptionRunState.changeEncryptionRunKind === 'changed'
  const isUploadDone = isChanged && vaultSyncReading !== undefined && syncVaultTransferProgress === null && vaultSyncReading.syncVaultStatus.syncStatusKind !== 'syncing'
  const isSyncedCopyDeleted =
    isChanged ||
    (changeEncryptionRunState.changeEncryptionRunKind === 'running' && changeEncryptionRunState.runningSyncVaultEncryptionChangeStep === 'turning-sync-on') ||
    (changeEncryptionRunState.changeEncryptionRunKind === 'failed' && changeEncryptionRunState.failedSyncVaultEncryptionChangeStep === 'turning-sync-on')
  const changeEncryptionFailureLine =
    changeEncryptionRunState.changeEncryptionRunKind !== 'failed'
      ? null
      : isEncryptedOnDiskRefusal
        ? `Nothing changed. ${changeEncryptionRunState.changeEncryptionFailureWords}`
        : changeEncryptionRunState.failedSyncVaultEncryptionChangeStep === 'deleting-synced-copy'
          ? `Nothing changed: the synced copy couldn’t be deleted. ${changeEncryptionRunState.changeEncryptionFailureWords}`
        : `The synced copy was deleted, but Sync didn’t turn on again, so “${syncVaultName}” doesn’t sync for now. ${changeEncryptionRunState.changeEncryptionFailureWords}`
  const isFreshSignInNeeded = changeEncryptionRunState.changeEncryptionRunKind === 'fresh-sign-in-needed'
  return (
    <PapelizSyncDialogFrame
      {...dialogFrameProps}
      syncDialogTitle={isUploadDone ? `“${syncVaultName}” Is ${newSyncVaultEncryptionKindName} Now` : `Changing “${syncVaultName}” to ${newSyncVaultEncryptionKindName}`}
      // Done: every step checked, the last one too.
      syncDialogSteps={
        isUploadDone ? (
          <PapelizSyncDialogSteps
            syncDialogStepLabels={readChangeEncryptionStepLabels(newSyncVaultEncryptionKind)}
            currentSyncDialogStepIndex={readChangeEncryptionStepLabels(newSyncVaultEncryptionKind).length}
          />
        ) : (
          dialogFrameProps.syncDialogSteps
        )
      }
      syncDialogIntro={
        isUploadDone
          ? `It synced again${isGoingEndToEnd ? ', locked with your passphrase' : ''}. On your other devices, download it again from Synced Vaults.`
          : isChanged
            ? 'You can close this: it goes on in the background, and the status bar shows how far it is.'
            : undefined
      }
      // While Confirm It's You shows, its box holds the steps and the buttons in place of the header and footer.
      syncDialogHeaderPlace={isFreshSignInNeeded ? 'in-body' : 'above-body'}
      syncDialogFooter={
        isFreshSignInNeeded ? null : changeEncryptionRunState.changeEncryptionRunKind === 'failed' ? (
          <>
            <PapelizPillButton pillButtonVariant="dialog-cancel" onClick={closePapelizSyncSetUpDialog}>
              Close
            </PapelizPillButton>
            {/* Trying again can't change how the vault is kept on disk. */}
            {!isEncryptedOnDiskRefusal && (
              <PapelizPillButton pillButtonVariant="primary" onClick={tryChangingEncryptionAgain}>
                Try Again
              </PapelizPillButton>
            )}
          </>
        ) : (
          <PapelizPillButton pillButtonVariant={isUploadDone ? 'primary' : 'dialog-cancel'} disabled={isChangeEncryptionRunning} onClick={closePapelizSyncSetUpDialog}>
            {isUploadDone ? 'Done' : 'Close'}
          </PapelizPillButton>
        )
      }
    >
      {isFreshSignInNeeded && (
        <PapelizSyncFreshSignInStep
          papelizSyncEngine={papelizSyncEngine}
          freshSignInDialogContext={dialogFrameProps.syncDialogSteps}
          signInCancelledWords={papelizSyncFreshSignInWords.signInCancelledShortWords}
          onFreshSignInNotNow={closePapelizSyncSetUpDialog}
          onSignedInAgain={startChangingEncryption}
          onFreshSignInStopped={(freshSignInStopWords) =>
            setChangeEncryptionRunState({
            changeEncryptionRunKind: 'failed',
            failedSyncVaultEncryptionChangeStep: 'deleting-synced-copy',
            changeEncryptionFailureKind: null,
            changeEncryptionFailureWords: freshSignInStopWords,
          })
          }
        />
      )}
      {!isUploadDone && !isFreshSignInNeeded && !isEncryptedOnDiskRefusal && (
        <div className="mt-4 flex flex-col gap-2.5 text-[13px]" role="status">
          <p className="flex items-center gap-2">
            {isSyncedCopyDeleted ? (
              <CircleCheck className="size-4 flex-none text-papeliz-ok" aria-hidden="true" />
            ) : (
              <PapelizLoadingRing />
            )}
            {isSyncedCopyDeleted ? 'Synced copy deleted' : <PapelizLoadingWords loadingWords="Deleting the synced copy…" />}
          </p>
          {isSyncedCopyDeleted && changeEncryptionRunState.changeEncryptionRunKind !== 'failed' && (
            <div>
              {syncVaultTransferProgress === null ? (
                <p className="flex items-center gap-2">
                  <PapelizLoadingRing />
                  <PapelizLoadingWords loadingWords={`Turning Sync on again, ${newSyncVaultEncryptionKindName}…`} />
                </p>
              ) : (
                <PapelizSyncTransferReadout
                  syncTransferWords={`Uploading${isGoingEndToEnd ? ', locked with the passphrase' : ''}`}
                  syncTransferredFileCount={syncVaultTransferProgress.syncTransferredFileCount}
                  syncTransferFileCount={syncVaultTransferProgress.syncTransferFileCount}
                />
              )}
            </div>
          )}
        </div>
      )}
      {changeEncryptionFailureLine !== null && <PapelizSyncFailureLine className="mt-3">{changeEncryptionFailureLine}</PapelizSyncFailureLine>}
    </PapelizSyncDialogFrame>
  )
}
