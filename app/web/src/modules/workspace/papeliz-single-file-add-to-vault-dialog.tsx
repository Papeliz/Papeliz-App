import { FolderOpen, FolderPlus, Library, type LucideIcon } from 'lucide-react'
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { isPapelizDesktopApp } from 'virtual:papeliz-desktop-platform-availability'
import { isPapelizMobileApp } from 'virtual:papeliz-mobile-platform-availability'
import { PapelizPillButton } from '../ui/papeliz-buttons'
import { joinPapelizClassNames } from '../ui/papeliz-class-names'
import { detectPapelizBrowserVaultSupport } from '../vault/papeliz-browser-vault-support'
import { isPapelizRecentVaultHidden, listPapelizRecentVaults, type PapelizStartScreenRecentVault } from '../vault/papeliz-recent-vaults'
import {
  canPapelizSingleFileBeEditedWhereItIs,
  copyPapelizSingleFileIntoNewVault,
  copyPapelizSingleFileIntoRecentVault,
  editPapelizSingleFileWhereItIs,
  isPapelizSingleFileFolderCatchAll,
  readPapelizSingleFileFolderName,
  suggestPapelizSingleFileNewVaultName,
  type PapelizSingleFileAddToVaultResult,
} from '../vault/papeliz-single-file-add-to-vault'
import { isPapelizSingleFileReadOnlyVaultAdapter, type PapelizSingleFileReadOnlyVaultAdapter } from '../vault/papeliz-single-file-read-only-vault-adapter'
import { usePapelizSingleFileAddToVaultRequestStore } from './papeliz-single-file-add-to-vault-request-store'
import { showPapelizEyePreviewerPreviewOnlyNotice } from './papeliz-eye-previewer-notice'
import { isPapelizEyePreviewerVaultId } from './papeliz-eye-previewer-vault-id'
import { usePapelizVaultSwitcherPreviewStore } from './papeliz-vault-switcher-preview-store'
import { usePapelizWorkspaceStore } from './papeliz-workspace-store'

// Add to a Vault…, for a file opened on its own, read only: three ways to edit it, each saying where edits go
// (papeliz-single-file-add-to-vault.ts). The first one offered is Edit It Where It Is, unless the file's folder
// holds everything (Downloads, Desktop, Documents, a drive's root) or can't be picked here (a phone's browser);
// then a copy. Continue opens the vault on the note, ready to edit, and says where edits go.

type PapelizSingleFileAddToVaultWay = 'edit-where-it-is' | 'copy-into-recent-vault' | 'copy-into-new-vault'

interface PapelizSingleFileAddToVaultChoiceProps {
  addToVaultWay: PapelizSingleFileAddToVaultWay
  chosenAddToVaultWay: PapelizSingleFileAddToVaultWay
  AddToVaultWayIcon: LucideIcon
  addToVaultWayTitle: string
  addToVaultWayLine: string
  isAddToVaultWayOffered: boolean
  addToVaultRadioGroupName: string
  onAddToVaultWayChoose: (addToVaultWay: PapelizSingleFileAddToVaultWay) => void
  children?: ReactNode
}

function PapelizSingleFileAddToVaultChoice({
  addToVaultWay,
  chosenAddToVaultWay,
  AddToVaultWayIcon,
  addToVaultWayTitle,
  addToVaultWayLine,
  isAddToVaultWayOffered,
  addToVaultRadioGroupName,
  onAddToVaultWayChoose,
  children,
}: PapelizSingleFileAddToVaultChoiceProps) {
  const isAddToVaultWayChosen = addToVaultWay === chosenAddToVaultWay
  return (
    <label
      className={joinPapelizClassNames(
        'flex cursor-pointer gap-3 rounded-2xl border px-3.5 py-3 transition-colors',
        isAddToVaultWayChosen ? 'border-papeliz-blue bg-papeliz-blue-soft' : 'border-papeliz-line hover:bg-papeliz-hover',
        !isAddToVaultWayOffered && 'cursor-not-allowed opacity-50 hover:bg-transparent',
      )}
    >
      <input
        type="radio"
        name={addToVaultRadioGroupName}
        value={addToVaultWay}
        checked={isAddToVaultWayChosen}
        disabled={!isAddToVaultWayOffered}
        onChange={() => onAddToVaultWayChoose(addToVaultWay)}
        className="mt-0.5 size-4 flex-none accent-papeliz-blue"
      />
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="flex items-center gap-2 text-[14.5px] font-semibold text-papeliz-ink">
          <AddToVaultWayIcon className="size-4 flex-none text-papeliz-ink-muted" aria-hidden="true" />
          {addToVaultWayTitle}
        </span>
        <span className="text-[13px] text-papeliz-ink-muted">{addToVaultWayLine}</span>
        {children}
      </span>
    </label>
  )
}

export function PapelizSingleFileAddToVaultDialog() {
  const isSingleFileAddToVaultDialogShown = usePapelizSingleFileAddToVaultRequestStore((requestState) => requestState.isSingleFileAddToVaultDialogShown)
  const openVaultAdapter = usePapelizWorkspaceStore((workspaceState) => workspaceState.openVault?.papelizVaultAdapter ?? null)
  if (!isSingleFileAddToVaultDialogShown || openVaultAdapter === null || !isPapelizSingleFileReadOnlyVaultAdapter(openVaultAdapter)) return null
  return <PapelizSingleFileAddToVaultDialogWindow singleFileAdapter={openVaultAdapter} />
}

function PapelizSingleFileAddToVaultDialogWindow({ singleFileAdapter }: { singleFileAdapter: PapelizSingleFileReadOnlyVaultAdapter }) {
  const setSingleFileAddToVaultDialogShown = usePapelizSingleFileAddToVaultRequestStore((requestState) => requestState.setSingleFileAddToVaultDialogShown)
  const openVaultInWorkspace = usePapelizWorkspaceStore((workspaceState) => workspaceState.openVaultInWorkspace)
  const showWorkspaceNotice = usePapelizWorkspaceStore((workspaceState) => workspaceState.showWorkspaceNotice)
  const addToVaultDialogRef = useRef<HTMLDialogElement>(null)
  const addToVaultDialogIdPrefix = useId()
  const { singleFileName } = singleFileAdapter.singleFileSource
  const isEditWhereItIsOffered = canPapelizSingleFileBeEditedWhereItIs(singleFileAdapter, isPapelizDesktopApp)
  const [chosenAddToVaultWay, setChosenAddToVaultWay] = useState<PapelizSingleFileAddToVaultWay>(() =>
    isEditWhereItIsOffered && !isPapelizSingleFileFolderCatchAll(singleFileAdapter) ? 'edit-where-it-is' : 'copy-into-new-vault',
  )
  // The vaults a copy can go into: every recent vault not hidden, but an End-to-end one, which asks for its passphrase.
  const [copyRecentVaults, setCopyRecentVaults] = useState<PapelizStartScreenRecentVault[]>([])
  const [chosenCopyRecentVaultId, setChosenCopyRecentVaultId] = useState<string | null>(null)
  const [isAddingToVault, setIsAddingToVault] = useState(false)
  const [addToVaultFailureMessage, setAddToVaultFailureMessage] = useState<string | null>(null)

  useEffect(() => {
    addToVaultDialogRef.current?.showModal()
    let isRecentVaultReadingWanted = true
    const isBrowserVaultListRead = !isPapelizDesktopApp && detectPapelizBrowserVaultSupport().browserVaultOffReason === null
    // The eye previewer's made-up file (development builds only) offers the made-up vaults the previewer holds, or none,
    // and never reads this device's vaults.
    const listedRecentVaults = isPapelizEyePreviewerVaultId(usePapelizWorkspaceStore.getState().openVault?.papelizVaultId ?? '')
      ? Promise.resolve(usePapelizVaultSwitcherPreviewStore.getState().heldVaultSwitcherPreview?.previewRecentVaults ?? [])
      : listPapelizRecentVaults(isBrowserVaultListRead)
    void listedRecentVaults
      .catch((): PapelizStartScreenRecentVault[] => [])
      .then((listedRecentVaults) => {
        if (!isRecentVaultReadingWanted) return
        const offeredRecentVaults = listedRecentVaults.filter(
          (listedRecentVault) => !isPapelizRecentVaultHidden(listedRecentVault) && listedRecentVault.papelizRecentVaultEncryption?.papelizVaultEncryptionKind !== 'end-to-end',
        )
        setCopyRecentVaults(offeredRecentVaults)
        setChosenCopyRecentVaultId(offeredRecentVaults[0]?.papelizVaultId ?? null)
      })
    return () => {
      isRecentVaultReadingWanted = false
    }
  }, [])

  const closeAddToVaultDialog = () => setSingleFileAddToVaultDialogShown(false)

  // Runs from Continue's click: a folder window may open, and a folder may ask for permission.
  const continueAddingToVault = async () => {
    if (isPapelizEyePreviewerVaultId(usePapelizWorkspaceStore.getState().openVault?.papelizVaultId ?? '')) {
      showPapelizEyePreviewerPreviewOnlyNotice('Nothing added: this is only a preview.')
      return
    }
    setAddToVaultFailureMessage(null)
    setIsAddingToVault(true)
    let addToVaultResult: PapelizSingleFileAddToVaultResult
    try {
      if (chosenAddToVaultWay === 'edit-where-it-is') addToVaultResult = await editPapelizSingleFileWhereItIs(singleFileAdapter)
      else if (chosenAddToVaultWay === 'copy-into-new-vault') addToVaultResult = await copyPapelizSingleFileIntoNewVault(singleFileAdapter)
      else {
        const chosenCopyRecentVault = copyRecentVaults.find((copyRecentVault) => copyRecentVault.papelizVaultId === chosenCopyRecentVaultId)
        if (chosenCopyRecentVault === undefined) return
        addToVaultResult = await copyPapelizSingleFileIntoRecentVault(singleFileAdapter, chosenCopyRecentVault)
      }
    } finally {
      setIsAddingToVault(false)
    }
    if (!('singleFileAddToVaultOutcome' in addToVaultResult)) {
      if (addToVaultResult.openVaultOutcome === 'failed') setAddToVaultFailureMessage(addToVaultResult.openVaultFailureMessage)
      if (addToVaultResult.openVaultOutcome === 'chooser-unavailable') setAddToVaultFailureMessage('The folder window couldn’t open. Try again.')
      return
    }
    closeAddToVaultDialog()
    await openVaultInWorkspace(addToVaultResult.papelizOpenVault, {
      firstVaultNoteRelativePathToOpen: addToVaultResult.vaultNoteRelativePath,
      firstNoteViewMode: 'md-view',
      expandAllTopLevelFolders: false,
    })
    showWorkspaceNotice('success', addToVaultResult.addedToVaultWords)
  }

  const singleFileFolderName = readPapelizSingleFileFolderName(singleFileAdapter)
  const newVaultName = suggestPapelizSingleFileNewVaultName(singleFileAdapter)
  const addToVaultRadioGroupName = `${addToVaultDialogIdPrefix}-way`
  const isContinueOffered = chosenAddToVaultWay !== 'copy-into-recent-vault' || chosenCopyRecentVaultId !== null

  return (
    <dialog
      ref={addToVaultDialogRef}
      aria-labelledby={`${addToVaultDialogIdPrefix}-title`}
      onCancel={(cancelEvent) => {
        cancelEvent.preventDefault()
        closeAddToVaultDialog()
      }}
      className="papeliz-dialog-enter m-auto w-[min(560px,calc(100vw-32px))] rounded-3xl border border-papeliz-line bg-papeliz-surface p-0 text-papeliz-ink shadow-papeliz-pop backdrop:bg-papeliz-backdrop"
    >
      <div className="p-6">
        <h2 id={`${addToVaultDialogIdPrefix}-title`} className="text-lg font-semibold">
          Add {singleFileName} to a Vault
        </h2>
        <p className="mt-1.5 text-[15px] text-papeliz-ink-muted">Then you can edit it. Pick where your edits go.</p>
        <div role="radiogroup" aria-label="Where Your Edits Go" className="mt-4 flex flex-col gap-2.5">
          <PapelizSingleFileAddToVaultChoice
            addToVaultWay="edit-where-it-is"
            chosenAddToVaultWay={chosenAddToVaultWay}
            AddToVaultWayIcon={FolderOpen}
            addToVaultWayTitle="Edit It Where It Is"
            addToVaultWayLine={singleFileFolderName === null ? 'Its folder becomes a vault. Edits save to this file.' : `Its folder, ${singleFileFolderName}, becomes a vault. Edits save to this file.`}
            isAddToVaultWayOffered={isEditWhereItIsOffered}
            addToVaultRadioGroupName={addToVaultRadioGroupName}
            onAddToVaultWayChoose={setChosenAddToVaultWay}
          />
          <PapelizSingleFileAddToVaultChoice
            addToVaultWay="copy-into-recent-vault"
            chosenAddToVaultWay={chosenAddToVaultWay}
            AddToVaultWayIcon={Library}
            addToVaultWayTitle="Add a Copy to a Vault You Have"
            addToVaultWayLine={copyRecentVaults.length === 0 ? 'No vault yet. The original file stays as it is.' : 'The original file stays as it is.'}
            isAddToVaultWayOffered={copyRecentVaults.length > 0}
            addToVaultRadioGroupName={addToVaultRadioGroupName}
            onAddToVaultWayChoose={setChosenAddToVaultWay}
          >
            {copyRecentVaults.length > 0 && (
              <select
                aria-label="Vault for the Copy"
                value={chosenCopyRecentVaultId ?? ''}
                onChange={(changeEvent) => {
                  setChosenCopyRecentVaultId(changeEvent.target.value)
                  setChosenAddToVaultWay('copy-into-recent-vault')
                }}
                className="mt-1 h-9 w-fit max-w-full rounded-full border border-papeliz-line-strong bg-papeliz-surface px-3.5 text-[13.5px] font-medium text-papeliz-ink"
              >
                {copyRecentVaults.map((copyRecentVault) => (
                  <option key={copyRecentVault.papelizVaultId} value={copyRecentVault.papelizVaultId}>
                    {copyRecentVault.papelizVaultDisplayName}
                  </option>
                ))}
              </select>
            )}
          </PapelizSingleFileAddToVaultChoice>
          <PapelizSingleFileAddToVaultChoice
            addToVaultWay="copy-into-new-vault"
            chosenAddToVaultWay={chosenAddToVaultWay}
            AddToVaultWayIcon={FolderPlus}
            addToVaultWayTitle="Copy It into a New Vault"
            addToVaultWayLine={
              isPapelizDesktopApp
                ? `A new vault named ${newVaultName}, in Documents › Papeliz. The original stays as it is.`
                : `A new vault named ${newVaultName}, ${isPapelizMobileApp ? 'in App Storage' : 'in this browser'}. The original stays as it is.`
            }
            isAddToVaultWayOffered
            addToVaultRadioGroupName={addToVaultRadioGroupName}
            onAddToVaultWayChoose={setChosenAddToVaultWay}
          />
        </div>
        {addToVaultFailureMessage !== null && (
          <p role="alert" className="mt-3 text-[13.5px] text-papeliz-diff-removed-ink">
            {addToVaultFailureMessage}
          </p>
        )}
        <div className="mt-6 flex items-center justify-between gap-2">
          <PapelizPillButton pillButtonVariant="dialog-cancel" className="min-w-28" onClick={closeAddToVaultDialog}>
            Cancel
          </PapelizPillButton>
          <PapelizPillButton pillButtonVariant="dialog-confirm" className="min-w-28" disabled={isAddingToVault || !isContinueOffered} onClick={() => void continueAddingToVault()}>
            Continue
          </PapelizPillButton>
        </div>
      </div>
    </dialog>
  )
}
