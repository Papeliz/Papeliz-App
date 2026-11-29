import { CloudUpload, KeyRound, Lock, ShieldCheck, TriangleAlert, type LucideIcon } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { PapelizPillButton } from '../ui/papeliz-buttons'
import { isPapelizVaultKeptBeyondThisTab } from '../vault/papeliz-vault-adapter'
import { joinPapelizClassNames } from '../ui/papeliz-class-names'
import { PapelizLoadingRing } from '../ui/papeliz-loading-ring'
import { usePapelizBrowserStorageStore } from '../workspace/papeliz-browser-storage-store'
import { usePapelizWorkspaceStore } from '../workspace/papeliz-workspace-store'
import type { PapelizSyncActionOutcome, PapelizSyncEngine, PapelizSyncEngineSnapshot, PapelizSyncVaultEncryptionKind } from './papeliz-sync-engine-contract'
import { closePapelizSyncSetUpDialog, type PapelizSyncSetUpDialogRequest } from './papeliz-sync-flow-store'
import { PapelizSyncFreshSignInStep } from './papeliz-sync-fresh-sign-in-step'
import { canPapelizSyncCarryVaultAdapter, turnPapelizSyncOnForVault } from './papeliz-sync-vault-on-disk-encryption'
import { isPapelizSyncNewPassphraseReady, PapelizSyncNewPassphraseFields, PapelizSyncPassphraseField } from './papeliz-sync-passphrase-fields'
import { PapelizSyncDialogFrame, PapelizSyncDialogSteps, PapelizSyncFailureLine, PapelizSyncLoadingLine, PapelizSyncTransferReadout } from './papeliz-sync-page-parts'
import {
  describePapelizSyncActionFailureNow,
  papelizSyncFreshSignInWords,
  papelizSyncVaultEncryptedOnDiskWords,
  papelizSyncVaultEncryptionKindDisplayNames,
  papelizSyncVaultEncryptionKindReaderLines,
  papelizSyncVaultPassphraseChangeCurrentAskedLine,
  papelizSyncVaultPassphraseChangedElsewhereWords,
  papelizSyncVaultPassphraseChangeIntro,
  papelizSyncVaultPassphraseNotRecoverableLine,
} from './papeliz-sync-screen-words'
import { readPapelizHeldSyncDialogPreview } from './papeliz-sync-dialog-preview-store'

// The set-up dialog. Turn on Sync for this vault: Standard (selected) or End-to-end, the passphrase
// typed twice for End-to-end, then the first upload. Change passphrase: a new one for an End-to-end
// vault this device holds the key of. A passphrase passes straight to the engine and is kept only
// while typed.

type PapelizSyncSetUpStep =
  | { syncSetUpStepKind: 'encryption-kind' }
  | { syncSetUpStepKind: 'vault-passphrase' }
  | { syncSetUpStepKind: 'first-transfer'; transferredPapelizVaultId: string }
  | { syncSetUpStepKind: 'new-vault-passphrase' }
  | { syncSetUpStepKind: 'vault-passphrase-changed' }

type PapelizSyncSetUpActionState =
  | { setUpActionKind: 'idle' }
  | { setUpActionKind: 'running' }
  | { setUpActionKind: 'failed'; setUpFailureWords: string }
  // Changing a passphrase needs a sign-in from the last few minutes.
  | { setUpActionKind: 'fresh-sign-in-needed'; retrySetUpActionAfterSignIn: () => Promise<void> }

const papelizSyncEncryptionKindIcons: Record<PapelizSyncVaultEncryptionKind, LucideIcon> = {
  standard: ShieldCheck,
  'end-to-end': Lock,
}

function readTurnOnStepLabels(chosenSyncVaultEncryptionKind: PapelizSyncVaultEncryptionKind): readonly string[] {
  return chosenSyncVaultEncryptionKind === 'end-to-end' ? ['Encryption', 'Passphrase', 'Upload'] : ['Encryption', 'Upload']
}

function readTurnOnStepIndex(syncSetUpStep: PapelizSyncSetUpStep, chosenSyncVaultEncryptionKind: PapelizSyncVaultEncryptionKind): number {
  if (syncSetUpStep.syncSetUpStepKind === 'encryption-kind') return 0
  if (syncSetUpStep.syncSetUpStepKind === 'vault-passphrase') return 1
  return readTurnOnStepLabels(chosenSyncVaultEncryptionKind).length - 1
}

// The warning under every new End-to-end passphrase.
function PapelizSyncPassphraseNotRecoverableNote() {
  return (
    <p className="mt-3 flex items-start gap-2 rounded-xl bg-papeliz-warning px-3 py-2.5 text-[12.5px] leading-[1.45] text-papeliz-warning-ink">
      <TriangleAlert className="mt-0.5 size-[15px] flex-none" aria-hidden="true" />
      <span>{papelizSyncVaultPassphraseNotRecoverableLine}</span>
    </p>
  )
}

interface PapelizSyncSetUpDialogProps {
  papelizSyncEngine: PapelizSyncEngine
  syncEngineSnapshot: PapelizSyncEngineSnapshot
  syncSetUpDialogRequest: PapelizSyncSetUpDialogRequest
  isSyncDialogDrawnInPlace: boolean
}

export function PapelizSyncSetUpDialog({ papelizSyncEngine, syncEngineSnapshot, syncSetUpDialogRequest, isSyncDialogDrawnInPlace }: PapelizSyncSetUpDialogProps) {
  const openVault = usePapelizWorkspaceStore((workspaceState) => workspaceState.openVault)
  const askBrowserToKeepStorage = usePapelizBrowserStorageStore((browserStorageState) => browserStorageState.askBrowserToKeepStorage)
  const isOpenVaultSyncable = openVault !== null && isPapelizVaultKeptBeyondThisTab(openVault.papelizVaultAdapter.papelizVaultKind)
  const openVaultSyncReading =
    openVault === null ? undefined : syncEngineSnapshot.syncLocalVaults.find((syncLocalVault) => syncLocalVault.papelizVaultId === openVault.papelizVaultId)
  // The eye previewer (development builds only) may open the dialog on a later step, its action running or failed.
  const [heldSyncDialogPreview] = useState(readPapelizHeldSyncDialogPreview)
  const [syncSetUpStep, setSyncSetUpStep] = useState<PapelizSyncSetUpStep>(() => {
    const firstSyncSetUpStepKind = heldSyncDialogPreview?.firstSyncSetUpStepKind ?? null
    if (firstSyncSetUpStepKind === 'first-transfer') return { syncSetUpStepKind: 'first-transfer', transferredPapelizVaultId: openVault?.papelizVaultId ?? '' }
    if (firstSyncSetUpStepKind !== null) return { syncSetUpStepKind: firstSyncSetUpStepKind }
    if (syncSetUpDialogRequest.syncSetUpDialogKind === 'change-vault-passphrase') return { syncSetUpStepKind: 'new-vault-passphrase' }
    // An open vault that already syncs needs no choice: its upload shows.
    if (openVault !== null && openVaultSyncReading !== undefined) return { syncSetUpStepKind: 'first-transfer', transferredPapelizVaultId: openVault.papelizVaultId }
    return { syncSetUpStepKind: 'encryption-kind' }
  })
  const [setUpActionState, setSetUpActionState] = useState<PapelizSyncSetUpActionState>(() => {
    const firstSyncSetUpActionLook = heldSyncDialogPreview?.firstSyncSetUpActionLook ?? null
    if (firstSyncSetUpActionLook === 'running') return { setUpActionKind: 'running' }
    if (firstSyncSetUpActionLook === 'failed') return { setUpActionKind: 'failed', setUpFailureWords: heldSyncDialogPreview?.firstSyncSetUpFailureWords ?? '' }
    if (firstSyncSetUpActionLook === 'fresh-sign-in-needed') return { setUpActionKind: 'fresh-sign-in-needed', retrySetUpActionAfterSignIn: async () => undefined }
    return { setUpActionKind: 'idle' }
  })
  const [chosenSyncVaultEncryptionKind, setChosenSyncVaultEncryptionKind] = useState<PapelizSyncVaultEncryptionKind>(
    heldSyncDialogPreview?.isEndToEndChosenFirst === true ? 'end-to-end' : 'standard',
  )
  const [typedSyncVaultPassphrase, setTypedSyncVaultPassphrase] = useState('')
  const [repeatedSyncVaultPassphrase, setRepeatedSyncVaultPassphrase] = useState('')
  // Change passphrase for a vault whose key this device doesn't hold: its current passphrase.
  const [typedCurrentSyncVaultPassphrase, setTypedCurrentSyncVaultPassphrase] = useState('')
  const [isCurrentSyncVaultPassphraseShown, setIsCurrentSyncVaultPassphraseShown] = useState(false)
  const isSetUpActionRunning = setUpActionState.setUpActionKind === 'running'

  const forgetTypedPassphrase = () => {
    setTypedSyncVaultPassphrase('')
    setRepeatedSyncVaultPassphrase('')
    setTypedCurrentSyncVaultPassphrase('')
  }

  // A step may say a failure in its own words (null keeps the usual ones).
  const runSetUpAction = async <SyncActionDoneValue,>(
    syncSetUpAction: () => Promise<PapelizSyncActionOutcome<SyncActionDoneValue>>,
    onSetUpActionDone: (syncActionDoneValue: SyncActionDoneValue) => void,
    readSetUpFailureWords: (failedOutcome: Extract<PapelizSyncActionOutcome<SyncActionDoneValue>, { syncActionOutcome: 'failed' }>) => string | null = () => null,
  ): Promise<void> => {
    setSetUpActionState({ setUpActionKind: 'running' })
    const setUpActionOutcome = await syncSetUpAction()
    if (setUpActionOutcome.syncActionOutcome === 'done') {
      setSetUpActionState({ setUpActionKind: 'idle' })
      onSetUpActionDone(setUpActionOutcome.syncActionDoneValue)
      return
    }
    if (setUpActionOutcome.syncActionFailureKind === 'fresh-sign-in-required') {
      setSetUpActionState({
        setUpActionKind: 'fresh-sign-in-needed',
        retrySetUpActionAfterSignIn: () => runSetUpAction(syncSetUpAction, onSetUpActionDone, readSetUpFailureWords),
      })
      return
    }
    setSetUpActionState({ setUpActionKind: 'failed', setUpFailureWords: readSetUpFailureWords(setUpActionOutcome) ?? describePapelizSyncActionFailureNow(setUpActionOutcome) })
  }

  // While Confirm It's You shows, its box is the whole dialog: the header, the fields and the footer step aside (what's
  // typed is kept for when the sign-in comes back), and the box says what the dialog is doing.
  const isFreshSignInShown = setUpActionState.setUpActionKind === 'fresh-sign-in-needed'
  const drawSetUpActionLine = (freshSignInDialogContext: ReactNode) =>
    setUpActionState.setUpActionKind === 'failed' ? (
      <PapelizSyncFailureLine className="mt-3">{setUpActionState.setUpFailureWords}</PapelizSyncFailureLine>
    ) : setUpActionState.setUpActionKind === 'fresh-sign-in-needed' ? (
      <PapelizSyncFreshSignInStep
        papelizSyncEngine={papelizSyncEngine}
        freshSignInLine={isTurnOnDialog ? papelizSyncFreshSignInWords.freshSignInTurnOnSyncLine : undefined}
        freshSignInDialogContext={freshSignInDialogContext}
        onFreshSignInStarted={() => setSetUpActionState({ setUpActionKind: 'running' })}
        onSignedInAgain={() => void setUpActionState.retrySetUpActionAfterSignIn()}
        onFreshSignInStopped={(freshSignInStopWords) => setSetUpActionState({ setUpActionKind: 'failed', setUpFailureWords: freshSignInStopWords })}
        onFreshSignInNotNow={closePapelizSyncSetUpDialog}
      />
    ) : null

  const runningButtonContent = (buttonLabel: string): ReactNode =>
    isSetUpActionRunning ? (
      <>
        <PapelizLoadingRing loadingRingTone="on-blue" />
        {buttonLabel}
      </>
    ) : (
      buttonLabel
    )

  const isTurnOnDialog = syncSetUpDialogRequest.syncSetUpDialogKind === 'turn-on-vault-sync'
  const dialogFrameProps = {
    syncDialogTitleId: 'papeliz-sync-set-up-dialog-title',
    SyncDialogIcon: isTurnOnDialog ? CloudUpload : KeyRound,
    syncDialogSteps:
      isTurnOnDialog && isOpenVaultSyncable ? (
        <PapelizSyncDialogSteps
          syncDialogStepLabels={readTurnOnStepLabels(chosenSyncVaultEncryptionKind)}
          currentSyncDialogStepIndex={readTurnOnStepIndex(syncSetUpStep, chosenSyncVaultEncryptionKind)}
        />
      ) : undefined,
    isSyncDialogDrawnOnOneSurface: true,
    isSyncDialogDrawnInPlace,
    // A preview's dialog runs nothing, so Esc closes it whatever its step shows.
    onSyncDialogCancel: () => {
      if (!isSetUpActionRunning || heldSyncDialogPreview !== null) closePapelizSyncSetUpDialog()
    },
  }
  const notNowButton = (
    <PapelizPillButton pillButtonVariant="dialog-cancel" disabled={isSetUpActionRunning} onClick={closePapelizSyncSetUpDialog}>
      Not Now
    </PapelizPillButton>
  )

  // Change passphrase, for any End-to-end vault: the current one first, always (the engine checks it
  // whether or not this device holds the key), then the new one twice.
  if (syncSetUpDialogRequest.syncSetUpDialogKind === 'change-vault-passphrase') {
    const { papelizSyncVaultId, syncVaultName } = syncSetUpDialogRequest
    if (syncSetUpStep.syncSetUpStepKind === 'vault-passphrase-changed') {
      return (
        <PapelizSyncDialogFrame
          {...dialogFrameProps}
          syncDialogTitle="The Passphrase Is Changed"
          syncDialogIntro={`Use the new one when a device asks for “${syncVaultName}”.`}
          syncDialogFooter={
            <PapelizPillButton pillButtonVariant="primary" onClick={closePapelizSyncSetUpDialog}>
              Done
            </PapelizPillButton>
          }
        />
      )
    }
    const isPassphraseChangeReady = isPapelizSyncNewPassphraseReady(typedSyncVaultPassphrase, repeatedSyncVaultPassphrase) && typedCurrentSyncVaultPassphrase !== ''
    const changeVaultPassphrase = () => {
      const newSyncVaultPassphrase = typedSyncVaultPassphrase
      const currentSyncVaultPassphrase = typedCurrentSyncVaultPassphrase
      void runSetUpAction(
        () => papelizSyncEngine.changeSyncVaultPassphrase(papelizSyncVaultId, newSyncVaultPassphrase, currentSyncVaultPassphrase),
        () => {
          forgetTypedPassphrase()
          setSyncSetUpStep({ syncSetUpStepKind: 'vault-passphrase-changed' })
        },
        (failedOutcome) => {
          // A current passphrase that doesn't open the vault is cleared, to be typed again; the usual
          // words say so.
          if (failedOutcome.syncActionFailureKind === 'wrong-passphrase') setTypedCurrentSyncVaultPassphrase('')
          if (failedOutcome.syncActionFailureKind !== 'changed-elsewhere') return null
          // The next try reads the vault again; a typed current passphrase is out of date.
          setTypedCurrentSyncVaultPassphrase('')
          return papelizSyncVaultPassphraseChangedElsewhereWords
        },
      )
    }
    const changePassphraseTitle = `Change the Passphrase for “${syncVaultName}”`
    // No steps here, so the box says the title.
    const changePassphraseActionLine = drawSetUpActionLine(<p className="text-[13px] leading-snug font-medium text-papeliz-ink-muted">{changePassphraseTitle}</p>)
    return (
      <PapelizSyncDialogFrame
        {...dialogFrameProps}
        syncDialogTitle={changePassphraseTitle}
        syncDialogIntro={`${papelizSyncVaultPassphraseChangeCurrentAskedLine} ${papelizSyncVaultPassphraseChangeIntro}`}
        syncDialogHeaderPlace={isFreshSignInShown ? 'in-body' : 'above-body'}
        syncDialogFooter={
          isFreshSignInShown ? null : (
            <>
              <PapelizPillButton pillButtonVariant="dialog-cancel" disabled={isSetUpActionRunning} onClick={closePapelizSyncSetUpDialog}>
                Cancel
              </PapelizPillButton>
              <PapelizPillButton pillButtonVariant="primary" disabled={!isPassphraseChangeReady || isSetUpActionRunning} onClick={changeVaultPassphrase}>
                {runningButtonContent('Change Passphrase')}
              </PapelizPillButton>
            </>
          )
        }
      >
        {isFreshSignInShown ? changePassphraseActionLine : (
          <>
            <form
              onSubmit={(submitEvent) => {
                submitEvent.preventDefault()
                if (isPassphraseChangeReady && !isSetUpActionRunning) changeVaultPassphrase()
              }}
            >
              <div className="mt-4">
                <PapelizSyncPassphraseField
                  syncPassphraseFieldLabel="Current passphrase"
                  syncPassphrase={typedCurrentSyncVaultPassphrase}
                  onSyncPassphraseChange={setTypedCurrentSyncVaultPassphrase}
                  isSyncPassphraseShown={isCurrentSyncVaultPassphraseShown}
                  onSyncPassphraseShownToggle={() => setIsCurrentSyncVaultPassphraseShown(!isCurrentSyncVaultPassphraseShown)}
                  syncPassphraseAutoComplete="current-password"
                  isSyncPassphraseFieldFocusedFirst
                />
              </div>
              <PapelizSyncNewPassphraseFields
                newSyncPassphrase={typedSyncVaultPassphrase}
                onNewSyncPassphraseChange={setTypedSyncVaultPassphrase}
                repeatedSyncPassphrase={repeatedSyncVaultPassphrase}
                onRepeatedSyncPassphraseChange={setRepeatedSyncVaultPassphrase}
                newSyncPassphraseFieldLabel="New passphrase"
                isNewSyncPassphraseFieldFocusedFirst={false}
              />
              <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
            </form>
            <PapelizSyncPassphraseNotRecoverableNote />
            {changePassphraseActionLine}
          </>
        )}
      </PapelizSyncDialogFrame>
    )
  }

  // No vault to turn Sync on for: the sample vault, or none open.
  if (!isOpenVaultSyncable || openVault === null) {
    return (
      <PapelizSyncDialogFrame
        {...dialogFrameProps}
        syncDialogTitle="Turn On Sync for a Vault"
        syncDialogIntro="Open a folder or a browser vault, then turn Sync on for it in Settings."
        syncDialogFooter={
          <PapelizPillButton pillButtonVariant="primary" onClick={closePapelizSyncSetUpDialog}>
            Done
          </PapelizPillButton>
        }
      />
    )
  }

  const openVaultName = openVault.papelizVaultDisplayName
  const papelizVaultId = openVault.papelizVaultId
  // A vault encrypted on disk: Sync doesn't carry one in this version (after subscribing, say, with one open).
  if (syncSetUpDialogRequest.syncSetUpDialogKind === 'turn-on-vault-sync' && !canPapelizSyncCarryVaultAdapter(openVault.papelizVaultAdapter)) {
    return (
      <PapelizSyncDialogFrame
        {...dialogFrameProps}
        syncDialogTitle="Turn On Sync for This Vault"
        syncDialogIntro={`“${openVaultName}” is End-to-End on this device. ${papelizSyncVaultEncryptedOnDiskWords.notCarriedLine}`}
        syncDialogFooter={
          <PapelizPillButton pillButtonVariant="primary" onClick={closePapelizSyncSetUpDialog}>
            Done
          </PapelizPillButton>
        }
      />
    )
  }
  // From the click: the browser is asked to keep this site's storage, so the vault and what Sync knows
  // of it aren't cleared under it (Firefox asks the user).
  const startSyncingOpenVault = () => {
    askBrowserToKeepStorage()
    const syncVaultPassphrase = typedSyncVaultPassphrase
    void runSetUpAction(
      () =>
        turnPapelizSyncOnForVault(
          papelizSyncEngine,
          openVault,
          chosenSyncVaultEncryptionKind === 'end-to-end' ? { syncVaultEncryptionKind: 'end-to-end', syncVaultPassphrase } : { syncVaultEncryptionKind: 'standard' },
        ),
      () => {
        forgetTypedPassphrase()
        setSyncSetUpStep({ syncSetUpStepKind: 'first-transfer', transferredPapelizVaultId: papelizVaultId })
      },
    )
  }

  // Turn On Sync's steps say what the dialog is doing, in Confirm It's You's box too.
  const turnOnActionLine = drawSetUpActionLine(dialogFrameProps.syncDialogSteps)

  // 1. Who can read it: Standard (selected) or End-to-end.
  if (syncSetUpStep.syncSetUpStepKind === 'encryption-kind') {
    return (
      <PapelizSyncDialogFrame
        {...dialogFrameProps}
        syncDialogTitle="Turn On Sync for This Vault"
        syncDialogIntro={`“${openVaultName}” uploads encrypted, and your other devices can download it. Choose who can read it.`}
        syncDialogHeaderPlace={isFreshSignInShown ? 'in-body' : 'above-body'}
        syncDialogFooter={
          isFreshSignInShown ? null : (
            <>
              {notNowButton}
              <PapelizPillButton
                pillButtonVariant="primary"
                disabled={isSetUpActionRunning}
                onClick={() => {
                  if (chosenSyncVaultEncryptionKind === 'standard') {
                    startSyncingOpenVault()
                    return
                  }
                  setSetUpActionState({ setUpActionKind: 'idle' })
                  setSyncSetUpStep({ syncSetUpStepKind: 'vault-passphrase' })
                }}
              >
                {runningButtonContent(chosenSyncVaultEncryptionKind === 'standard' ? 'Start Syncing' : 'Continue')}
              </PapelizPillButton>
            </>
          )
        }
      >
        {isFreshSignInShown ? turnOnActionLine : (
          <>
            <div className="mt-4 flex flex-col gap-2" role="radiogroup" aria-label={`Who can read “${openVaultName}”`}>
              {(['standard', 'end-to-end'] as const).map((syncVaultEncryptionKind) => {
                const EncryptionKindIcon = papelizSyncEncryptionKindIcons[syncVaultEncryptionKind]
                const isEncryptionKindChosen = syncVaultEncryptionKind === chosenSyncVaultEncryptionKind
                return (
                  <label
                    key={syncVaultEncryptionKind}
                    className={joinPapelizClassNames(
                      'flex cursor-pointer items-start gap-2.5 rounded-2xl border px-3 py-2.5 transition-colors',
                      // The chosen one soft blue, edged in blue.
                      isEncryptionKindChosen
                        ? 'border-papeliz-blue bg-papeliz-blue-soft shadow-[inset_0_0_0_1px_var(--color-papeliz-blue)]'
                        : 'border-papeliz-line bg-papeliz-surface hover:bg-papeliz-hover',
                    )}
                  >
                    <input
                      type="radio"
                      name="papeliz-sync-vault-encryption-kind"
                      checked={isEncryptionKindChosen}
                      disabled={isSetUpActionRunning}
                      onChange={() => setChosenSyncVaultEncryptionKind(syncVaultEncryptionKind)}
                      className="mt-[3px] size-[15px] flex-none accent-papeliz-blue"
                    />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5 text-[13.5px] font-semibold">
                        <EncryptionKindIcon className={joinPapelizClassNames('size-[15px] flex-none', isEncryptionKindChosen ? 'text-papeliz-blue' : 'text-papeliz-ink-muted')} aria-hidden="true" />
                        {papelizSyncVaultEncryptionKindDisplayNames[syncVaultEncryptionKind]}
                      </span>
                      <span className="mt-0.5 block text-[12.5px] leading-[1.45] text-papeliz-ink-muted">{papelizSyncVaultEncryptionKindReaderLines[syncVaultEncryptionKind]}</span>
                    </span>
                  </label>
                )
              })}
            </div>
            {turnOnActionLine}
          </>
        )}
      </PapelizSyncDialogFrame>
    )
  }

  // 2. End-to-end: its passphrase, twice.
  if (syncSetUpStep.syncSetUpStepKind === 'vault-passphrase') {
    const isNewPassphraseReady = isPapelizSyncNewPassphraseReady(typedSyncVaultPassphrase, repeatedSyncVaultPassphrase)
    return (
      <PapelizSyncDialogFrame
        {...dialogFrameProps}
        syncDialogTitle={`Choose a Passphrase for “${openVaultName}”`}
        syncDialogIntro="It locks this vault before anything leaves this device. You type it once on each device that downloads the vault."
        syncDialogHeaderPlace={isFreshSignInShown ? 'in-body' : 'above-body'}
        syncDialogFooter={
          isFreshSignInShown ? null : (
            <>
              <PapelizPillButton
                pillButtonVariant="dialog-cancel"
                disabled={isSetUpActionRunning}
                onClick={() => {
                  forgetTypedPassphrase()
                  setSetUpActionState({ setUpActionKind: 'idle' })
                  setSyncSetUpStep({ syncSetUpStepKind: 'encryption-kind' })
                }}
              >
                Back
              </PapelizPillButton>
              <PapelizPillButton pillButtonVariant="primary" disabled={!isNewPassphraseReady || isSetUpActionRunning} onClick={startSyncingOpenVault}>
                {runningButtonContent('Start Syncing')}
              </PapelizPillButton>
            </>
          )
        }
      >
        {isFreshSignInShown ? turnOnActionLine : (
          <>
            <form
              onSubmit={(submitEvent) => {
                submitEvent.preventDefault()
                if (isNewPassphraseReady && !isSetUpActionRunning) startSyncingOpenVault()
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
            <PapelizSyncPassphraseNotRecoverableNote />
            {turnOnActionLine}
          </>
        )}
      </PapelizSyncDialogFrame>
    )
  }

  // 3. The first upload, with its progress. It goes on with the dialog closed.
  const transferredPapelizVaultId = syncSetUpStep.syncSetUpStepKind === 'first-transfer' ? syncSetUpStep.transferredPapelizVaultId : papelizVaultId
  const transferredVaultReading = syncEngineSnapshot.syncLocalVaults.find((syncLocalVault) => syncLocalVault.papelizVaultId === transferredPapelizVaultId) ?? openVaultSyncReading
  const transferredVaultName = papelizVaultId === transferredPapelizVaultId ? openVaultName : 'This vault'
  const syncVaultTransferProgress = transferredVaultReading?.syncVaultTransferProgress ?? null
  const isTransferDone = transferredVaultReading !== undefined && syncVaultTransferProgress === null && transferredVaultReading.syncVaultStatus.syncStatusKind !== 'syncing'
  return (
    <PapelizSyncDialogFrame
      {...dialogFrameProps}
      syncDialogTitle={isTransferDone ? `“${transferredVaultName}” Syncs` : `Syncing “${transferredVaultName}”`}
      syncDialogIntro={
        isTransferDone
          ? 'It’s up to date. Changes now sync by themselves while the vault is open; the status bar shows where they stand.'
          : 'You can close this: it goes on in the background, and the status bar shows how far it is.'
      }
      syncDialogFooter={
        <PapelizPillButton pillButtonVariant={isTransferDone ? 'primary' : 'dialog-cancel'} onClick={closePapelizSyncSetUpDialog}>
          {isTransferDone ? 'Done' : 'Close'}
        </PapelizPillButton>
      }
    >
      {!isTransferDone && (
        <div className="mt-5">
          {syncVaultTransferProgress === null ? (
            <PapelizSyncLoadingLine>Getting ready…</PapelizSyncLoadingLine>
          ) : (
            <PapelizSyncTransferReadout
              syncTransferWords="Uploading"
              syncTransferredFileCount={syncVaultTransferProgress.syncTransferredFileCount}
              syncTransferFileCount={syncVaultTransferProgress.syncTransferFileCount}
            />
          )}
        </div>
      )}
    </PapelizSyncDialogFrame>
  )
}
