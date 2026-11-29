import { CircleCheck, CloudOff, TriangleAlert } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { isPapelizMobileApp } from 'virtual:papeliz-mobile-platform-availability'
import { usePapelizSyncEngineSnapshot } from '../sync/papeliz-sync-engine-store'
import { isPapelizSyncNewPassphraseReady, PapelizSyncNewPassphraseFields, PapelizSyncPassphraseField } from '../sync/papeliz-sync-passphrase-fields'
import {
  isPapelizVaultLinkedToSync,
  papelizSyncTurnOffBeforeOnDiskEncryptionNoticeWords,
  turnPapelizSyncOffBeforeEncryptingVaultOnDisk,
  type PapelizSyncTurnOffBeforeOnDiskEncryptionOutcome,
} from '../sync/papeliz-sync-vault-on-disk-encryption'
import { PapelizPillButton } from '../ui/papeliz-buttons'
import type { PapelizOpenVault } from '../vault/papeliz-open-vault'
import { describePapelizWrongVaultPassphrase, type PapelizVaultEncryptionKindChangeProgress } from '../vault/papeliz-vault-encryption'
import { isPapelizEyePreviewerVaultId } from './papeliz-eye-previewer-vault-id'
import { showPapelizEyePreviewerPreviewOnlyNotice } from './papeliz-eye-previewer-notice'
import { describePapelizVaultEncryptionFailureMessage, PapelizVaultEncryptionChangeProgressBlock } from './papeliz-vault-encryption-parts'
import {
  formatPapelizVaultFileCount,
  formatPapelizVaultFileCountTitle,
  papelizBrowserStandardVaultReadableLine,
  papelizEarlierPlainCopiesStayReadableLine,
  papelizEndToEndVaultPassphraseNotRecoverableLine,
  papelizNewEndToEndVaultPassphraseFieldLabel,
  papelizStandardVaultReadableByOtherAppsLine,
  papelizVaultEncryptionChangeEachFileLine,
  papelizVaultEncryptionChangeKeepOpenLine,
} from './papeliz-vault-encryption-screen-words'
import { usePapelizWorkspaceStore } from './papeliz-workspace-store'

// Where a browser vault's plain copies were removed from: this browser on the web, App Storage in the phone app.
const papelizBrowserVaultPlainCopiesPlaceWords = isPapelizMobileApp ? 'App Storage' : 'this browser'

// Settings › Vault › Encryption's three changes, each in its own dialog:
// - Change to End-to-end: the passphrase twice, with both warnings (it can't be recovered; copies made
//   before stay readable), then every file encrypted with its progress, then Done.
// - Change to Standard: the passphrase again, so nobody at an unlocked vault can undo it in two
//   clicks, with the warning, then every file decrypted, then Done.
// - Change Passphrase: the current one and the new one twice. Only the key's wrap changes, so no file is
//   rewritten.
// A change of kind runs in the workspace (runOpenVaultEncryptionKindChange), which finishes it whatever happens to this
// window: while it rewrites the files the vault's notes are saved and closed, nothing else reads it and every write to
// it is refused, and when it's done the vault opens again as its new kind. A change that stops part-way carries on the
// next time the vault opens, so the vault closes then.

export type PapelizVaultEncryptionChange = 'to-end-to-end' | 'to-standard' | 'change-passphrase'

export type PapelizVaultEncryptionChangeStage =
  | { encryptionChangeStageKind: 'asking' }
  | { encryptionChangeStageKind: 'checking-passphrase' }
  | { encryptionChangeStageKind: 'wrong-passphrase' }
  | { encryptionChangeStageKind: 'refused'; encryptionChangeFailureMessage: string }
  | { encryptionChangeStageKind: 'rewriting-files'; vaultEncryptionKindChangeProgress: PapelizVaultEncryptionKindChangeProgress | null }
  | { encryptionChangeStageKind: 'done'; changedVaultFileCount: number | null }
  // It stopped part-way: the vault closes, and the change carries on the next time it opens.
  | { encryptionChangeStageKind: 'stopped'; encryptionChangeFailureMessage: string }

interface PapelizVaultEncryptionChangeDialogProps {
  // The open vault the change is for.
  changedOpenVault: PapelizOpenVault
  vaultEncryptionChange: PapelizVaultEncryptionChange
  // The notes and files listed in the vault, for the dialog's words; the progress counts them exactly.
  listedVaultFileCount: number
  onVaultEncryptionChangeDialogClose: () => void
  // The eye previewer's first look (development builds only): the stage the window starts in and what's typed.
  vaultEncryptionChangePreview?: PapelizVaultEncryptionChangePreview
}

export interface PapelizVaultEncryptionChangePreview {
  firstEncryptionChangeStage: PapelizVaultEncryptionChangeStage
  firstTypedVaultPassphrase: string
}

export interface PapelizVaultEncryptionKindChangeWithSyncTurnOffDependencies {
  turnSyncOffBeforeEncryptingVaultOnDisk: (papelizVaultId: string) => Promise<PapelizSyncTurnOffBeforeOnDiskEncryptionOutcome>
  runOpenVaultEncryptionKindChange: ReturnType<typeof usePapelizWorkspaceStore.getState>['runOpenVaultEncryptionKindChange']
}

export type PapelizVaultEncryptionKindChangeWithSyncTurnOffResult =
  | {
      kindChangeFlowOutcome: 'sync-turn-off-failed'
      encryptionChangeFailureMessage: string
    }
  | {
      kindChangeFlowOutcome: 'workspace-result'
      wasSyncTurnedOffForVault: boolean
      openVaultEncryptionKindChangeResult: Awaited<ReturnType<ReturnType<typeof usePapelizWorkspaceStore.getState>['runOpenVaultEncryptionKindChange']>>
    }

// Turns Sync off for a synced vault before encrypting it on disk so local IndexedDB Sync state
// is cleared first; refuses to run encryption if turning Sync off fails.
export async function runPapelizVaultEncryptionKindChangeWithSyncTurnOff(
  {
    papelizVaultId,
    papelizVaultDisplayName,
    vaultEncryptionKindChangeDirection,
    vaultPassphrase,
    onVaultEncryptionKindChangeProgress,
  }: {
    papelizVaultId: string
    papelizVaultDisplayName: string
    vaultEncryptionKindChangeDirection: 'to-end-to-end' | 'to-standard'
    vaultPassphrase: string
    onVaultEncryptionKindChangeProgress?: (vaultEncryptionKindChangeProgress: PapelizVaultEncryptionKindChangeProgress) => void
  },
  kindChangeDependencies?: PapelizVaultEncryptionKindChangeWithSyncTurnOffDependencies,
): Promise<PapelizVaultEncryptionKindChangeWithSyncTurnOffResult> {
  const resolvedKindChangeDependencies: PapelizVaultEncryptionKindChangeWithSyncTurnOffDependencies = kindChangeDependencies ?? {
    turnSyncOffBeforeEncryptingVaultOnDisk: turnPapelizSyncOffBeforeEncryptingVaultOnDisk,
    runOpenVaultEncryptionKindChange: usePapelizWorkspaceStore.getState().runOpenVaultEncryptionKindChange,
  }
  let wasSyncTurnedOffForVault = false
  if (vaultEncryptionKindChangeDirection === 'to-end-to-end') {
    const syncTurnOffOutcome = await resolvedKindChangeDependencies.turnSyncOffBeforeEncryptingVaultOnDisk(papelizVaultId)
    if (syncTurnOffOutcome.syncTurnOffOutcome === 'failed') {
      return {
        kindChangeFlowOutcome: 'sync-turn-off-failed',
        encryptionChangeFailureMessage: `Couldn’t turn Sync off for “${papelizVaultDisplayName}” before encrypting. ${syncTurnOffOutcome.syncTurnOffFailureMessage}`,
      }
    }
    wasSyncTurnedOffForVault = syncTurnOffOutcome.syncTurnOffOutcome === 'turned-off'
  }
  const openVaultEncryptionKindChangeResult = await resolvedKindChangeDependencies.runOpenVaultEncryptionKindChange({
    vaultEncryptionKindChangeDirection,
    vaultPassphrase,
    onVaultEncryptionKindChangeProgress,
  })
  return {
    kindChangeFlowOutcome: 'workspace-result',
    wasSyncTurnedOffForVault,
    openVaultEncryptionKindChangeResult,
  }
}

export function PapelizVaultEncryptionChangeDialog({
  changedOpenVault,
  vaultEncryptionChange,
  listedVaultFileCount,
  onVaultEncryptionChangeDialogClose,
  vaultEncryptionChangePreview,
}: PapelizVaultEncryptionChangeDialogProps) {
  const isBrowserVault = changedOpenVault.papelizVaultAdapter.papelizVaultKind === 'browser-vault-in-opfs'
  const { papelizVaultDisplayName } = changedOpenVault
  // The eye previewer's made-up vault (development builds only): no change runs on it and it isn't closed from here;
  // each press only says it's a preview.
  const isChangedVaultMadeUpForPreview = isPapelizEyePreviewerVaultId(changedOpenVault.papelizVaultId)
  const syncEngineReading = usePapelizSyncEngineSnapshot()
  const isChangedVaultLinkedToSync =
    !isChangedVaultMadeUpForPreview && isPapelizVaultLinkedToSync(syncEngineReading?.syncEngineSnapshot ?? null, changedOpenVault.papelizVaultId)
  const [wasSyncTurnedOffForVault, setWasSyncTurnedOffForVault] = useState(false)
  const vaultEncryptionChangeDialogRef = useRef<HTMLDialogElement>(null)
  const [encryptionChangeStage, setEncryptionChangeStage] = useState<PapelizVaultEncryptionChangeStage>(
    vaultEncryptionChangePreview?.firstEncryptionChangeStage ?? { encryptionChangeStageKind: 'asking' },
  )
  const firstTypedVaultPassphrase = vaultEncryptionChangePreview?.firstTypedVaultPassphrase ?? ''
  const [typedCurrentVaultPassphrase, setTypedCurrentVaultPassphrase] = useState(vaultEncryptionChange === 'to-end-to-end' ? '' : firstTypedVaultPassphrase)
  const [isCurrentVaultPassphraseShown, setIsCurrentVaultPassphraseShown] = useState(false)
  const [typedNewVaultPassphrase, setTypedNewVaultPassphrase] = useState(vaultEncryptionChange === 'to-standard' ? '' : firstTypedVaultPassphrase)
  const [repeatedNewVaultPassphrase, setRepeatedNewVaultPassphrase] = useState(vaultEncryptionChange === 'to-standard' ? '' : firstTypedVaultPassphrase)
  const isEncryptionChangeRunning = encryptionChangeStage.encryptionChangeStageKind === 'checking-passphrase' || encryptionChangeStage.encryptionChangeStageKind === 'rewriting-files'
  // Set in the press itself, before anything waits, so a second press in the same moment (before the window shows it
  // running) starts nothing.
  const isEncryptionChangeStartedRef = useRef(false)
  const listedVaultFileCountWords = formatPapelizVaultFileCount(listedVaultFileCount)

  useEffect(() => {
    const vaultEncryptionChangeDialogElement = vaultEncryptionChangeDialogRef.current
    if (vaultEncryptionChangeDialogElement === null) return
    vaultEncryptionChangeDialogElement.showModal()
    return () => vaultEncryptionChangeDialogElement.close()
  }, [])

  // While the change runs, Esc does nothing anywhere: the Settings panel this window opens from closes on Esc and would
  // take the window with it, leaving the change running unseen and never finished in the workspace. A preview's window
  // runs nothing, so Esc closes it.
  useEffect(() => {
    if (!isEncryptionChangeRunning || isChangedVaultMadeUpForPreview) return
    const holdEscapeWhileChangeRuns = (keyboardEvent: KeyboardEvent) => {
      if (keyboardEvent.key === 'Escape') keyboardEvent.preventDefault()
    }
    document.addEventListener('keydown', holdEscapeWhileChangeRuns, true)
    return () => document.removeEventListener('keydown', holdEscapeWhileChangeRuns, true)
  }, [isEncryptionChangeRunning, isChangedVaultMadeUpForPreview])

  // Esc and a click outside close it, except while it is changing the vault. A preview's window just closes.
  const cancelVaultEncryptionChange = () => {
    if (isChangedVaultMadeUpForPreview) {
      onVaultEncryptionChangeDialogClose()
      return
    }
    if (isEncryptionChangeRunning) return
    if (encryptionChangeStage.encryptionChangeStageKind === 'done') {
      finishVaultEncryptionChange()
      return
    }
    if (encryptionChangeStage.encryptionChangeStageKind === 'stopped') {
      closeVaultAfterStoppedChange()
      return
    }
    onVaultEncryptionChangeDialogClose()
  }

  // The workspace has already opened the vault again as its new kind: Done only closes this window.
  const finishVaultEncryptionChange = () => {
    if (encryptionChangeStage.encryptionChangeStageKind !== 'done') return
    onVaultEncryptionChangeDialogClose()
  }

  const closeVaultAfterStoppedChange = () => {
    onVaultEncryptionChangeDialogClose()
    if (isChangedVaultMadeUpForPreview) {
      showPapelizEyePreviewerPreviewOnlyNotice('Nothing closed: this is only a preview.')
      return
    }
    void usePapelizWorkspaceStore.getState().closeVaultInWorkspace()
  }

  // A change that stopped part-way keeps the vault held until it closes. If this window goes some other way than its
  // Close Vault, the vault closes with it.
  const isStoppedChangeWaitingForCloseRef = useRef(false)
  useEffect(() => {
    isStoppedChangeWaitingForCloseRef.current = encryptionChangeStage.encryptionChangeStageKind === 'stopped' && !isChangedVaultMadeUpForPreview
  }, [encryptionChangeStage, isChangedVaultMadeUpForPreview])
  useEffect(
    () => () => {
      if (isStoppedChangeWaitingForCloseRef.current) void usePapelizWorkspaceStore.getState().closeVaultInWorkspace()
    },
    [],
  )

  // A change of kind, run by the workspace: every note saved and checked, the vault held, then rewritten file by file.
  // The window shows it running from the press, before the notes are saved and checked, so neither button can be pressed
  // again meanwhile. While a note can't be saved, nothing starts: this window gives way to the one that names the note,
  // which has no Close Anyway.
  const runVaultEncryptionKindChange = async () => {
    if (isEncryptionChangeStartedRef.current || vaultEncryptionChange === 'change-passphrase') return
    if (isChangedVaultMadeUpForPreview) {
      showPapelizEyePreviewerPreviewOnlyNotice('Nothing changed: this is only a preview.')
      return
    }
    isEncryptionChangeStartedRef.current = true
    setEncryptionChangeStage({ encryptionChangeStageKind: 'checking-passphrase' })
    let changedVaultFileCount: number | null = null
    const kindChangeFlowResult = await runPapelizVaultEncryptionKindChangeWithSyncTurnOff({
      papelizVaultId: changedOpenVault.papelizVaultId,
      papelizVaultDisplayName,
      vaultEncryptionKindChangeDirection: vaultEncryptionChange,
      vaultPassphrase: vaultEncryptionChange === 'to-end-to-end' ? typedNewVaultPassphrase : typedCurrentVaultPassphrase,
      onVaultEncryptionKindChangeProgress: (vaultEncryptionKindChangeProgress: PapelizVaultEncryptionKindChangeProgress) => {
        changedVaultFileCount = vaultEncryptionKindChangeProgress.vaultEncryptionChangeFilesInAll
        setEncryptionChangeStage({ encryptionChangeStageKind: 'rewriting-files', vaultEncryptionKindChangeProgress })
      },
    })
    if (kindChangeFlowResult.kindChangeFlowOutcome === 'sync-turn-off-failed') {
      isEncryptionChangeStartedRef.current = false
      setEncryptionChangeStage({ encryptionChangeStageKind: 'refused', encryptionChangeFailureMessage: kindChangeFlowResult.encryptionChangeFailureMessage })
      return
    }
    const { openVaultEncryptionKindChangeResult } = kindChangeFlowResult
    if (openVaultEncryptionKindChangeResult.openVaultEncryptionKindChangeOutcome === 'not-started') {
      isEncryptionChangeStartedRef.current = false
      setEncryptionChangeStage({ encryptionChangeStageKind: 'asking' })
      onVaultEncryptionChangeDialogClose()
      return
    }
    setTypedCurrentVaultPassphrase('')
    setTypedNewVaultPassphrase('')
    setRepeatedNewVaultPassphrase('')
    if (openVaultEncryptionKindChangeResult.openVaultEncryptionKindChangeOutcome === 'changed') {
      setWasSyncTurnedOffForVault(kindChangeFlowResult.wasSyncTurnedOffForVault)
      setEncryptionChangeStage({ encryptionChangeStageKind: 'done', changedVaultFileCount })
      return
    }
    isEncryptionChangeStartedRef.current = false
    if (openVaultEncryptionKindChangeResult.openVaultEncryptionKindChangeOutcome === 'wrong-passphrase') {
      // Nothing was changed: the vault is open again as it was, and the passphrase can be typed again.
      setEncryptionChangeStage({ encryptionChangeStageKind: 'wrong-passphrase' })
      return
    }
    const encryptionChangeFailureMessage = describePapelizVaultEncryptionFailureMessage(
      `Couldn’t change “${papelizVaultDisplayName}” to ${vaultEncryptionChange === 'to-end-to-end' ? 'End-to-end' : 'Standard'}`,
      openVaultEncryptionKindChangeResult.vaultEncryptionFailureCode,
    )
    setEncryptionChangeStage(
      openVaultEncryptionKindChangeResult.openVaultEncryptionKindChangeOutcome === 'stopped'
        ? { encryptionChangeStageKind: 'stopped', encryptionChangeFailureMessage }
        : { encryptionChangeStageKind: 'refused', encryptionChangeFailureMessage },
    )
  }

  // Change Passphrase, run by the workspace like a change of kind, so the Settings panel stays up while it runs: nothing
  // is rewritten, so the vault stays open.
  const runVaultPassphraseChange = async () => {
    if (isEncryptionChangeStartedRef.current) return
    if (isChangedVaultMadeUpForPreview) {
      showPapelizEyePreviewerPreviewOnlyNotice('Nothing changed: this is only a preview.')
      return
    }
    isEncryptionChangeStartedRef.current = true
    setEncryptionChangeStage({ encryptionChangeStageKind: 'checking-passphrase' })
    const vaultPassphraseChangeResult = await usePapelizWorkspaceStore.getState().runOpenVaultPassphraseChange({
      currentVaultPassphrase: typedCurrentVaultPassphrase,
      newVaultPassphrase: typedNewVaultPassphrase,
    })
    if (vaultPassphraseChangeResult.vaultPassphraseChangeOutcome === 'changed') {
      setTypedCurrentVaultPassphrase('')
      setTypedNewVaultPassphrase('')
      setRepeatedNewVaultPassphrase('')
      setEncryptionChangeStage({ encryptionChangeStageKind: 'done', changedVaultFileCount: null })
      return
    }
    isEncryptionChangeStartedRef.current = false
    setEncryptionChangeStage(
      vaultPassphraseChangeResult.vaultPassphraseChangeOutcome === 'wrong-passphrase'
        ? { encryptionChangeStageKind: 'wrong-passphrase' }
        : {
            encryptionChangeStageKind: 'refused',
            encryptionChangeFailureMessage: describePapelizVaultEncryptionFailureMessage(`Couldn’t change the passphrase of “${papelizVaultDisplayName}”`, vaultPassphraseChangeResult.vaultEncryptionFailureCode),
          },
    )
  }

  const isNewVaultPassphraseReady = isPapelizSyncNewPassphraseReady(typedNewVaultPassphrase, repeatedNewVaultPassphrase)
  const isEncryptionChangeActionReady =
    vaultEncryptionChange === 'to-end-to-end'
      ? isNewVaultPassphraseReady
      : vaultEncryptionChange === 'to-standard'
        ? typedCurrentVaultPassphrase !== ''
        : typedCurrentVaultPassphrase !== '' && isNewVaultPassphraseReady

  const currentVaultPassphraseField = (currentVaultPassphraseFieldLabel: string) => (
    <div>
      <PapelizSyncPassphraseField
        syncPassphraseFieldLabel={currentVaultPassphraseFieldLabel}
        syncPassphrase={typedCurrentVaultPassphrase}
        onSyncPassphraseChange={(changedVaultPassphrase) => {
          setTypedCurrentVaultPassphrase(changedVaultPassphrase)
          if (encryptionChangeStage.encryptionChangeStageKind === 'wrong-passphrase') setEncryptionChangeStage({ encryptionChangeStageKind: 'asking' })
        }}
        isSyncPassphraseShown={isCurrentVaultPassphraseShown}
        onSyncPassphraseShownToggle={() => setIsCurrentVaultPassphraseShown(!isCurrentVaultPassphraseShown)}
        syncPassphraseAutoComplete="current-password"
        isSyncPassphraseFieldFocusedFirst
      />
      {encryptionChangeStage.encryptionChangeStageKind === 'wrong-passphrase' && (
        <p role="alert" className="mt-1.5 text-[12px] leading-snug font-medium text-papeliz-diff-removed-ink">
          {describePapelizWrongVaultPassphrase(papelizVaultDisplayName)}
        </p>
      )}
    </div>
  )

  let vaultEncryptionChangeDialogTitle: string
  let vaultEncryptionChangeDialogBody: ReactNode
  let vaultEncryptionChangeDialogFoot: ReactNode
  if (encryptionChangeStage.encryptionChangeStageKind === 'done') {
    const changedVaultFileCountWords = formatPapelizVaultFileCount(encryptionChangeStage.changedVaultFileCount ?? listedVaultFileCount)
    vaultEncryptionChangeDialogTitle =
      vaultEncryptionChange === 'change-passphrase'
        ? 'Passphrase Changed'
        : `${papelizVaultDisplayName} is ${vaultEncryptionChange === 'to-end-to-end' ? 'End-to-end' : 'Standard'}`
    vaultEncryptionChangeDialogBody = (
      <div className="flex flex-col gap-2.5">
        <p className="flex items-start gap-2">
          <CircleCheck className="mt-0.5 size-4 flex-none text-papeliz-ok" aria-hidden="true" />
          <span>
            {vaultEncryptionChange === 'to-end-to-end'
              ? `${changedVaultFileCountWords} encrypted, and their plain copies removed from ${isBrowserVault ? papelizBrowserVaultPlainCopiesPlaceWords : 'this folder'}. Papeliz asks for the passphrase the next time the vault opens.`
              : vaultEncryptionChange === 'to-standard'
                ? `${changedVaultFileCountWords} are plain Markdown again, and the encrypted copies are removed. No passphrase is asked now.`
                : `Use the new passphrase the next time ${papelizVaultDisplayName} opens. No file was rewritten, and devices that remembered it keep opening it.`}
          </span>
        </p>
        {vaultEncryptionChange === 'to-end-to-end' && wasSyncTurnedOffForVault && (
          <p className="text-[13px] leading-snug text-papeliz-ink-subtle">{papelizSyncTurnOffBeforeOnDiskEncryptionNoticeWords.doneSyncTurnedOffNoteLine}</p>
        )}
      </div>
    )
    vaultEncryptionChangeDialogFoot = (
      <span className="ml-auto">
        <PapelizPillButton pillButtonVariant="primary" className="min-w-28" onClick={finishVaultEncryptionChange} autoFocus>
          Done
        </PapelizPillButton>
      </span>
    )
  } else if (encryptionChangeStage.encryptionChangeStageKind === 'rewriting-files' || (encryptionChangeStage.encryptionChangeStageKind === 'checking-passphrase' && vaultEncryptionChange !== 'change-passphrase')) {
    const isEncrypting = vaultEncryptionChange === 'to-end-to-end'
    vaultEncryptionChangeDialogTitle = `${isEncrypting ? 'Encrypting' : 'Decrypting'} ${papelizVaultDisplayName}`
    vaultEncryptionChangeDialogBody = (
      <PapelizVaultEncryptionChangeProgressBlock
        papelizVaultDisplayName={papelizVaultDisplayName}
        vaultEncryptionKindChangeDirection={isEncrypting ? 'to-end-to-end' : 'to-standard'}
        vaultEncryptionKindChangeProgress={encryptionChangeStage.encryptionChangeStageKind === 'rewriting-files' ? encryptionChangeStage.vaultEncryptionKindChangeProgress : null}
      >
        <p className="text-[13px] leading-snug">{papelizVaultEncryptionChangeKeepOpenLine}</p>
        {isEncrypting && <p className="text-[12px] leading-snug text-papeliz-ink-subtle">{papelizVaultEncryptionChangeEachFileLine}</p>}
      </PapelizVaultEncryptionChangeProgressBlock>
    )
    vaultEncryptionChangeDialogFoot = null
  } else if (encryptionChangeStage.encryptionChangeStageKind === 'stopped') {
    vaultEncryptionChangeDialogTitle = `${papelizVaultDisplayName} Stopped Part-way`
    vaultEncryptionChangeDialogBody = (
      <p role="alert" className="flex items-start gap-2 rounded-xl bg-papeliz-diff-removed px-3 py-2.5 text-[13px] leading-snug font-medium text-papeliz-diff-removed-ink">
        <TriangleAlert className="mt-0.5 size-4 flex-none" aria-hidden="true" />
        <span>{encryptionChangeStage.encryptionChangeFailureMessage} The vault closes now, and the change carries on the next time it opens.</span>
      </p>
    )
    vaultEncryptionChangeDialogFoot = (
      <span className="ml-auto">
        <PapelizPillButton pillButtonVariant="primary" className="min-w-28" onClick={closeVaultAfterStoppedChange} autoFocus>
          Close Vault
        </PapelizPillButton>
      </span>
    )
  } else {
    const isCheckingPassphrase = encryptionChangeStage.encryptionChangeStageKind === 'checking-passphrase'
    vaultEncryptionChangeDialogTitle =
      vaultEncryptionChange === 'change-passphrase'
        ? 'Change Passphrase'
        : `Change ${papelizVaultDisplayName} to ${vaultEncryptionChange === 'to-end-to-end' ? 'End-to-end' : 'Standard'}`
    vaultEncryptionChangeDialogBody = (
      <div className="flex flex-col gap-3">
        <p>
          {vaultEncryptionChange === 'to-end-to-end'
            ? `Papeliz encrypts all ${listedVaultFileCountWords} in this vault on this device, with a passphrase you choose. Other apps won’t be able to read them.`
            : vaultEncryptionChange === 'to-standard'
              ? `Papeliz decrypts all ${listedVaultFileCountWords} back to plain Markdown, so any app on this device can read them.`
              : 'The vault’s key stays the same and only its wrap changes, so no file is rewritten. Devices that remembered this vault keep opening it.'}
        </p>
        {vaultEncryptionChange !== 'to-end-to-end' &&
          currentVaultPassphraseField(vaultEncryptionChange === 'to-standard' ? 'Enter the passphrase to go on' : 'Current passphrase')}
        {vaultEncryptionChange !== 'to-standard' && (
          <div className="-mt-4">
            <PapelizSyncNewPassphraseFields
              newSyncPassphrase={typedNewVaultPassphrase}
              onNewSyncPassphraseChange={setTypedNewVaultPassphrase}
              repeatedSyncPassphrase={repeatedNewVaultPassphrase}
              onRepeatedSyncPassphraseChange={setRepeatedNewVaultPassphrase}
              newSyncPassphraseFieldLabel={vaultEncryptionChange === 'to-end-to-end' ? papelizNewEndToEndVaultPassphraseFieldLabel : 'New passphrase'}
              isNewSyncPassphraseFieldFocusedFirst={vaultEncryptionChange === 'to-end-to-end'}
            />
          </div>
        )}
        <PapelizVaultEncryptionChangeWarning>
          {vaultEncryptionChange === 'to-standard'
            ? isBrowserVault
              ? papelizBrowserStandardVaultReadableLine
              : papelizStandardVaultReadableByOtherAppsLine
            : papelizEndToEndVaultPassphraseNotRecoverableLine}
        </PapelizVaultEncryptionChangeWarning>
        {vaultEncryptionChange === 'to-end-to-end' && <PapelizVaultEncryptionChangeWarning>{papelizEarlierPlainCopiesStayReadableLine}</PapelizVaultEncryptionChangeWarning>}
        {vaultEncryptionChange === 'to-end-to-end' && isChangedVaultLinkedToSync && (
          <p className="flex items-start gap-2 rounded-xl border border-papeliz-blue-line bg-papeliz-blue-soft px-3 py-2.5 text-[12.5px] leading-[1.45] text-pretty text-papeliz-ink">
            <CloudOff className="mt-0.5 size-[15px] flex-none text-papeliz-blue" aria-hidden="true" />
            <span>{papelizSyncTurnOffBeforeOnDiskEncryptionNoticeWords.askingSyncTurnOffNoticeLine}</span>
          </p>
        )}
        {encryptionChangeStage.encryptionChangeStageKind === 'refused' && (
          <p role="alert" className="text-[13px] leading-snug font-medium text-papeliz-diff-removed-ink">
            {encryptionChangeStage.encryptionChangeFailureMessage}
          </p>
        )}
      </div>
    )
    vaultEncryptionChangeDialogFoot = (
      <>
        <PapelizPillButton pillButtonVariant="dialog-cancel" className="min-w-28" disabled={isCheckingPassphrase} onClick={onVaultEncryptionChangeDialogClose}>
          Cancel
        </PapelizPillButton>
        <PapelizPillButton
          pillButtonVariant={vaultEncryptionChange === 'to-standard' ? 'danger' : 'primary'}
          disabled={!isEncryptionChangeActionReady || isCheckingPassphrase}
          onClick={() => void (vaultEncryptionChange === 'change-passphrase' ? runVaultPassphraseChange() : runVaultEncryptionKindChange())}
        >
          {isCheckingPassphrase
            ? 'Checking…'
            : vaultEncryptionChange === 'to-end-to-end'
              ? `Encrypt ${formatPapelizVaultFileCountTitle(listedVaultFileCount)}`
              : vaultEncryptionChange === 'to-standard'
                ? `Decrypt ${formatPapelizVaultFileCountTitle(listedVaultFileCount)}`
                : 'Change Passphrase'}
        </PapelizPillButton>
      </>
    )
  }

  return (
    <dialog
      ref={vaultEncryptionChangeDialogRef}
      aria-labelledby="papeliz-vault-encryption-change-dialog-title"
      aria-busy={isEncryptionChangeRunning || undefined}
      onCancel={(cancelEvent) => {
        cancelEvent.preventDefault()
        cancelVaultEncryptionChange()
      }}
      onClick={(clickEvent) => {
        if (clickEvent.target === vaultEncryptionChangeDialogRef.current) cancelVaultEncryptionChange()
      }}
      className="papeliz-dialog-enter m-auto max-h-[calc(100dvh-32px)] w-[min(460px,calc(100vw-32px))] rounded-3xl border border-papeliz-line bg-papeliz-surface p-0 text-papeliz-ink shadow-papeliz-pop backdrop:bg-papeliz-backdrop"
    >
      <div className="p-6">
        <h2 id="papeliz-vault-encryption-change-dialog-title" className="text-lg font-semibold">
          {vaultEncryptionChangeDialogTitle}
        </h2>
        <div className="mt-2 text-[14px] leading-snug text-papeliz-ink-muted">{vaultEncryptionChangeDialogBody}</div>
        {vaultEncryptionChangeDialogFoot !== null && <div className="mt-6 flex items-center justify-between gap-2">{vaultEncryptionChangeDialogFoot}</div>}
      </div>
    </dialog>
  )
}

function PapelizVaultEncryptionChangeWarning({ children }: { children: ReactNode }) {
  return (
    <p className="flex items-start gap-2 rounded-xl bg-papeliz-warning px-3 py-2.5 text-[12.5px] leading-[1.45] text-pretty text-papeliz-warning-ink">
      <TriangleAlert className="mt-0.5 size-[15px] flex-none" aria-hidden="true" />
      <span>{children}</span>
    </p>
  )
}
