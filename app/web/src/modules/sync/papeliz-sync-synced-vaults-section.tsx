import { Ellipsis, History, KeyRound, Lock, LockOpen, ShieldCheck, Trash2, TriangleAlert } from 'lucide-react'
import { useState } from 'react'
import { PapelizConfirmDialog } from '../ui/papeliz-confirm-dialog'
import { PapelizLoadingRing } from '../ui/papeliz-loading-ring'
import { PapelizPopoverMenu, type PapelizPopoverMenuItem, type PapelizPopoverMenuPosition } from '../ui/papeliz-popover-menu'
import { usePapelizWorkspaceStore } from '../workspace/papeliz-workspace-store'
import type { PapelizSyncAccountVaultReading, PapelizSyncActionOutcome, PapelizSyncEngine } from './papeliz-sync-engine-contract'
import { openPapelizSyncSetUpDialog } from './papeliz-sync-flow-store'
import { PapelizSyncFreshSignInStep } from './papeliz-sync-fresh-sign-in-step'
import { PapelizSyncDetailPieces, PapelizSyncFailureLine, PapelizSyncLoadingLine, PapelizSyncPageBox, PapelizSyncPageLabel, PapelizSyncPageSmallText, PapelizSyncTextButton } from './papeliz-sync-page-parts'
import { PapelizSyncPassphraseField } from './papeliz-sync-passphrase-fields'
import {
  describePapelizSyncActionFailureNow,
  describePapelizSyncFileCount,
  describePapelizSyncVaultRemovalFreshSignInLine,
  formatPapelizSyncByteSize,
  papelizSyncForgottenVaultPassphraseWords,
  papelizSyncVaultEncryptionKindDisplayNames,
} from './papeliz-sync-screen-words'

// The Sync page's "Synced vaults": every vault on the account in two lines, its name with a lock if End-to-end and
// whether it's this vault or on this device, then its files, its size and whether it's locked here or only in Sync,
// each with a quiet ⋯ Manage menu, as on the account page: its Version History and Remove from Sync ("Remove" rather
// than "Delete", as on the account page), Unlock or Change Passphrase where they apply, and for the open vault Change
// Encryption…. Removing takes the synced copy and its old versions off the account; every device keeps its files and
// stops syncing that vault. The confirmation asks for the vault's name, as Delete in the Hidden list
// does. Removing needs a sign-in from the last 10 minutes: when the service asks one, "Confirm It's You"
// shows under the list, and the vault is removed once signed in again. Every End-to-end vault has Change passphrase, which also asks the current passphrase when
// this device doesn't hold the vault's key; one here that is locked has Unlock too, whose "Forgot
// it?" leads to Remove from Sync, since its passphrase can't be recovered.

export type PapelizSyncAccountVaultPlace = 'this-vault' | 'on-this-device' | 'not-on-this-device'

export function readPapelizSyncAccountVaultPlace(accountVault: PapelizSyncAccountVaultReading, openPapelizVaultId: string | null): PapelizSyncAccountVaultPlace {
  if (accountVault.papelizVaultIdOnThisDevice === null) return 'not-on-this-device'
  return accountVault.papelizVaultIdOnThisDevice === openPapelizVaultId ? 'this-vault' : 'on-this-device'
}

// The name typed in the confirmation matches the vault's (spaces around it aside).
export function isPapelizSyncVaultDeleteConfirmationTyped(typedSyncVaultName: string, accountVault: PapelizSyncAccountVaultReading): boolean {
  return typedSyncVaultName.trim() === accountVault.syncVaultName.trim()
}

// Change passphrase works for every End-to-end vault on the account, and always asks its current
// passphrase first. Unlock is for a vault on this device that lost its key.
export function canPapelizSyncVaultPassphraseChange(accountVault: PapelizSyncAccountVaultReading): boolean {
  return accountVault.syncVaultEncryptionKind === 'end-to-end'
}

export function isPapelizSyncVaultLockedHere(accountVault: PapelizSyncAccountVaultReading): boolean {
  return accountVault.syncVaultEncryptionKind === 'end-to-end' && accountVault.syncVaultLockState === 'locked' && accountVault.papelizVaultIdOnThisDevice !== null
}

// Which of a synced vault's dialogs is open; the page opens Unlock too, from its locked notice.
export type PapelizSyncAccountVaultDialogRequest = { accountVaultDialogKind: 'unlock' | 'delete'; papelizSyncVaultId: string }

// Each row's Manage menu, as on the account page: the row's own actions by name, and Remove from Sync last, in red.
export const papelizSyncAccountVaultManageWords = {
  manageButtonLabel: 'Manage',
  unlockMenuItemLabel: 'Unlock on This Device',
  versionHistoryMenuItemLabel: 'Version History',
  changePassphraseMenuItemLabel: 'Change Passphrase',
  changeEncryptionMenuItemLabel: 'Change Encryption…',
  changeEncryptionWaitingDetail: 'Waits until this vault is up to date here',
  removeMenuItemLabel: 'Remove from Sync',
} as const

// A row's state, after its files and size: a vault locked on this device, or one that isn't on it.
export const papelizSyncAccountVaultStateWords = {
  lockedHereWords: 'Locked here',
  notOnThisDeviceWords: 'Only in Sync',
} as const

// Change Encryption… in the open vault's Manage menu; the page says whether it can open now or waits.
export interface PapelizSyncOpenVaultEncryptionChange {
  papelizSyncVaultId: string
  isOpenVaultEncryptionChangeWaiting: boolean
  onOpenVaultEncryptionChangeOpen: () => void
}

// The Manage button's name, and its menu's, for one vault.
export function describePapelizSyncAccountVaultManageButtonLabel(syncVaultName: string): string {
  return `Manage “${syncVaultName}”`
}

// The menu hangs below its Manage button, its right edge near the button's: the shared menu's narrowest width.
const papelizSyncManageMenuWidthPixels = 192

interface PapelizSyncSyncedVaultsSectionProps {
  papelizSyncEngine: PapelizSyncEngine
  // The page's read of the account's vaults; null while it reads.
  accountVaultsOutcome: PapelizSyncActionOutcome<PapelizSyncAccountVaultReading[]> | null
  openPapelizVaultId: string | null
  onAccountVaultsReadAgain: () => void
  accountVaultDialogRequest: PapelizSyncAccountVaultDialogRequest | null
  onAccountVaultDialogRequest: (accountVaultDialogRequest: PapelizSyncAccountVaultDialogRequest | null) => void
  // The page opens a vault's Version History, here or not.
  onAccountVaultHistoryOpen: (accountVault: PapelizSyncAccountVaultReading) => void
  // The open vault's Change Encryption…; null where it can't be changed from here.
  openVaultEncryptionChange?: PapelizSyncOpenVaultEncryptionChange | null
}

export function PapelizSyncSyncedVaultsSection({
  papelizSyncEngine,
  accountVaultsOutcome,
  openPapelizVaultId,
  onAccountVaultsReadAgain,
  accountVaultDialogRequest,
  onAccountVaultDialogRequest,
  onAccountVaultHistoryOpen,
  openVaultEncryptionChange = null,
}: PapelizSyncSyncedVaultsSectionProps) {
  const showWorkspaceNotice = usePapelizWorkspaceStore((workspaceState) => workspaceState.showWorkspaceNotice)
  const [typedSyncVaultName, setTypedSyncVaultName] = useState('')
  const [typedSyncVaultPassphrase, setTypedSyncVaultPassphrase] = useState('')
  const [syncVaultUnlockFailureWords, setSyncVaultUnlockFailureWords] = useState<string | null>(null)
  const [isSyncVaultUnlockRunning, setSyncVaultUnlockRunning] = useState(false)
  const [deletingPapelizSyncVaultId, setDeletingPapelizSyncVaultId] = useState<string | null>(null)
  const [syncVaultDeleteFailureWords, setSyncVaultDeleteFailureWords] = useState<string | null>(null)
  // The vault whose removal waits for a sign-in from the last 10 minutes.
  const [freshSignInAccountVault, setFreshSignInAccountVault] = useState<PapelizSyncAccountVaultReading | null>(null)
  // The vault whose Manage menu is open, and where the menu hangs.
  const [manageMenuRequest, setManageMenuRequest] = useState<{ papelizSyncVaultId: string; manageMenuPosition: PapelizPopoverMenuPosition } | null>(null)

  const accountVaults = accountVaultsOutcome?.syncActionOutcome === 'done' ? accountVaultsOutcome.syncActionDoneValue : []
  const accountVaultInDialog =
    accountVaultDialogRequest === null ? undefined : accountVaults.find((accountVault) => accountVault.papelizSyncVaultId === accountVaultDialogRequest.papelizSyncVaultId)

  const openAccountVaultDialog = (accountVaultDialogKind: PapelizSyncAccountVaultDialogRequest['accountVaultDialogKind'], accountVault: PapelizSyncAccountVaultReading) => {
    setTypedSyncVaultName('')
    setTypedSyncVaultPassphrase('')
    setSyncVaultUnlockFailureWords(null)
    onAccountVaultDialogRequest({ accountVaultDialogKind, papelizSyncVaultId: accountVault.papelizSyncVaultId })
  }

  const closeAccountVaultDialog = () => {
    setTypedSyncVaultPassphrase('')
    onAccountVaultDialogRequest(null)
  }

  const deleteAccountVaultFromSync = async (confirmedAccountVault: PapelizSyncAccountVaultReading) => {
    closeAccountVaultDialog()
    setSyncVaultDeleteFailureWords(null)
    setFreshSignInAccountVault(null)
    setDeletingPapelizSyncVaultId(confirmedAccountVault.papelizSyncVaultId)
    const syncVaultDeleteOutcome = await papelizSyncEngine.deleteSyncedVaultFromAccount(confirmedAccountVault.papelizSyncVaultId)
    setDeletingPapelizSyncVaultId(null)
    if (syncVaultDeleteOutcome.syncActionOutcome === 'failed' && syncVaultDeleteOutcome.syncActionFailureKind === 'fresh-sign-in-required') {
      setFreshSignInAccountVault(confirmedAccountVault)
      return
    }
    if (syncVaultDeleteOutcome.syncActionOutcome === 'failed') {
      setSyncVaultDeleteFailureWords(`Couldn’t remove “${confirmedAccountVault.syncVaultName}” from Sync. ${describePapelizSyncActionFailureNow(syncVaultDeleteOutcome)}`)
      return
    }
    showWorkspaceNotice('info', `Removed “${confirmedAccountVault.syncVaultName}” from Sync. Your devices keep its files.`)
    onAccountVaultsReadAgain()
  }

  const unlockAccountVault = async (accountVaultToUnlock: PapelizSyncAccountVaultReading) => {
    if (typedSyncVaultPassphrase === '' || isSyncVaultUnlockRunning) return
    setSyncVaultUnlockFailureWords(null)
    setSyncVaultUnlockRunning(true)
    const syncVaultUnlockOutcome = await papelizSyncEngine.unlockSyncedVaultWithPassphrase(accountVaultToUnlock.papelizSyncVaultId, typedSyncVaultPassphrase)
    setSyncVaultUnlockRunning(false)
    if (syncVaultUnlockOutcome.syncActionOutcome === 'failed') {
      setSyncVaultUnlockFailureWords(describePapelizSyncActionFailureNow(syncVaultUnlockOutcome))
      return
    }
    closeAccountVaultDialog()
    showWorkspaceNotice('info', `Unlocked “${accountVaultToUnlock.syncVaultName}” on this device.`)
    onAccountVaultsReadAgain()
  }

  let syncedVaultsBody
  if (accountVaultsOutcome === null) {
    syncedVaultsBody = <PapelizSyncLoadingLine>Reading your synced vaults…</PapelizSyncLoadingLine>
  } else if (accountVaultsOutcome.syncActionOutcome === 'failed') {
    syncedVaultsBody = (
      <PapelizSyncFailureLine>
        {describePapelizSyncActionFailureNow(accountVaultsOutcome)} <PapelizSyncTextButton onClick={onAccountVaultsReadAgain}>Try Again</PapelizSyncTextButton>
      </PapelizSyncFailureLine>
    )
  } else if (accountVaultsOutcome.syncActionDoneValue.length === 0) {
    syncedVaultsBody = <PapelizSyncPageSmallText>None yet. Turn Sync on for a vault and it shows here.</PapelizSyncPageSmallText>
  } else {
    syncedVaultsBody = (
      <PapelizSyncPageBox>
        {accountVaultsOutcome.syncActionDoneValue.map((accountVault) => {
          const accountVaultName = accountVault.syncVaultName
          const accountVaultPlace = readPapelizSyncAccountVaultPlace(accountVault, openPapelizVaultId)
          const isAccountVaultDeleting = deletingPapelizSyncVaultId === accountVault.papelizSyncVaultId
          const isAccountVaultEndToEnd = accountVault.syncVaultEncryptionKind === 'end-to-end'
          return (
            // Two lines that never wrap in the gear's narrow panel: the name, a lock for End-to-end and where it is;
            // then its files, its size and its state in words. A quiet ⋯ opens its Manage menu.
            <div key={accountVault.papelizSyncVaultId} className="flex min-h-11 items-center gap-2.5 py-2 pr-1.5 pl-3">
              <span aria-hidden="true" className="grid size-7 flex-none place-items-center rounded-lg bg-papeliz-blue-soft text-[13px] font-semibold text-papeliz-blue">
                {accountVaultName.trim().charAt(0).toUpperCase() || '·'}
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex min-w-0 items-center gap-1.5">
                  <span className="min-w-0 truncate text-[12.5px] leading-[1.3] font-medium" title={accountVaultName}>
                    {accountVaultName}
                  </span>
                  {isAccountVaultEndToEnd && (
                    <Lock className="size-3 flex-none text-papeliz-ink-subtle" aria-label={papelizSyncVaultEncryptionKindDisplayNames[accountVault.syncVaultEncryptionKind]} />
                  )}
                  {accountVaultPlace !== 'not-on-this-device' && (
                    <span className="inline-flex h-[18px] flex-none items-center rounded-full bg-papeliz-surface-gray px-[7px] text-[10.5px] font-semibold text-papeliz-ink-muted">
                      {accountVaultPlace === 'this-vault' ? 'This vault' : 'On this device'}
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-x-1 text-[11.5px] leading-[1.35] text-papeliz-ink-subtle tabular-nums">
                  <PapelizSyncDetailPieces
                    syncDetailPieces={[
                      { syncDetailPieceKey: 'file-count', syncDetailPieceContent: describePapelizSyncFileCount(accountVault.syncVaultFileCount) },
                      { syncDetailPieceKey: 'stored-size', syncDetailPieceContent: formatPapelizSyncByteSize(accountVault.syncVaultStoredByteLength) },
                      ...(isPapelizSyncVaultLockedHere(accountVault)
                        ? [{ syncDetailPieceKey: 'locked-here', syncDetailPieceContent: papelizSyncAccountVaultStateWords.lockedHereWords, syncDetailPieceClassName: 'font-semibold text-papeliz-diff-removed-ink' }]
                        : []),
                      ...(accountVaultPlace === 'not-on-this-device' ? [{ syncDetailPieceKey: 'not-here', syncDetailPieceContent: papelizSyncAccountVaultStateWords.notOnThisDeviceWords }] : []),
                    ]}
                  />
                </div>
              </div>
              <button
                type="button"
                className="grid size-[30px] flex-none place-items-center rounded-full text-papeliz-ink-muted hover:bg-papeliz-hover hover:text-papeliz-ink disabled:opacity-50"
                aria-label={describePapelizSyncAccountVaultManageButtonLabel(accountVaultName)}
                aria-haspopup="menu"
                aria-expanded={manageMenuRequest?.papelizSyncVaultId === accountVault.papelizSyncVaultId}
                disabled={deletingPapelizSyncVaultId !== null}
                onClick={(clickEvent) => {
                  const manageButtonRect = clickEvent.currentTarget.getBoundingClientRect()
                  setManageMenuRequest({
                    papelizSyncVaultId: accountVault.papelizSyncVaultId,
                    manageMenuPosition: { menuAnchorLeft: manageButtonRect.right - papelizSyncManageMenuWidthPixels, menuAnchorTop: manageButtonRect.bottom + 4 },
                  })
                }}
              >
                {isAccountVaultDeleting ? <PapelizLoadingRing /> : <Ellipsis className="size-[18px]" aria-hidden="true" />}
              </button>
            </div>
          )
        })}
      </PapelizSyncPageBox>
    )
  }

  // A Manage menu's items: Unlock while it's locked here, Version History, Change Passphrase for an End-to-end vault,
  // then Remove from Sync, which waits while another removal asks "Confirm It's You".
  const manageMenuAccountVault = manageMenuRequest === null ? undefined : accountVaults.find((accountVault) => accountVault.papelizSyncVaultId === manageMenuRequest.papelizSyncVaultId)
  const listAccountVaultManageMenuItems = (accountVault: PapelizSyncAccountVaultReading): PapelizPopoverMenuItem[] => [
    ...(isPapelizSyncVaultLockedHere(accountVault)
      ? [
          {
            menuItemKey: 'unlock',
            menuItemLabel: papelizSyncAccountVaultManageWords.unlockMenuItemLabel,
            MenuItemIcon: LockOpen,
            onMenuItemSelect: () => openAccountVaultDialog('unlock', accountVault),
          },
        ]
      : []),
    {
      menuItemKey: 'version-history',
      menuItemLabel: papelizSyncAccountVaultManageWords.versionHistoryMenuItemLabel,
      MenuItemIcon: History,
      onMenuItemSelect: () => onAccountVaultHistoryOpen(accountVault),
    },
    ...(canPapelizSyncVaultPassphraseChange(accountVault)
      ? [
          {
            menuItemKey: 'change-passphrase',
            menuItemLabel: papelizSyncAccountVaultManageWords.changePassphraseMenuItemLabel,
            MenuItemIcon: KeyRound,
            onMenuItemSelect: () =>
              openPapelizSyncSetUpDialog({ syncSetUpDialogKind: 'change-vault-passphrase', papelizSyncVaultId: accountVault.papelizSyncVaultId, syncVaultName: accountVault.syncVaultName }),
          },
        ]
      : []),
    // The open vault's encryption, switched from here: it waits, greyed with a line saying so, until this vault is up
    // to date here.
    ...(openVaultEncryptionChange !== null && openVaultEncryptionChange.papelizSyncVaultId === accountVault.papelizSyncVaultId
      ? [
          {
            menuItemKey: 'change-encryption',
            menuItemLabel: papelizSyncAccountVaultManageWords.changeEncryptionMenuItemLabel,
            MenuItemIcon: accountVault.syncVaultEncryptionKind === 'end-to-end' ? Lock : ShieldCheck,
            isMenuItemDisabled: openVaultEncryptionChange.isOpenVaultEncryptionChangeWaiting,
            ...(openVaultEncryptionChange.isOpenVaultEncryptionChangeWaiting ? { menuItemDetailText: papelizSyncAccountVaultManageWords.changeEncryptionWaitingDetail } : {}),
            onMenuItemSelect: openVaultEncryptionChange.onOpenVaultEncryptionChangeOpen,
          },
        ]
      : []),
    {
      menuItemKey: 'remove-from-sync',
      menuItemLabel: papelizSyncAccountVaultManageWords.removeMenuItemLabel,
      MenuItemIcon: Trash2,
      isDangerousMenuItem: true,
      isMenuItemDisabled: freshSignInAccountVault !== null,
      onMenuItemSelect: () => openAccountVaultDialog('delete', accountVault),
    },
  ]

  return (
    <>
      <PapelizSyncPageLabel>Synced Vaults</PapelizSyncPageLabel>
      {syncedVaultsBody}
      {manageMenuRequest !== null && manageMenuAccountVault !== undefined && (
        <PapelizPopoverMenu
          menuLabel={describePapelizSyncAccountVaultManageButtonLabel(manageMenuAccountVault.syncVaultName)}
          menuPosition={manageMenuRequest.manageMenuPosition}
          menuItems={listAccountVaultManageMenuItems(manageMenuAccountVault)}
          onMenuClose={() => setManageMenuRequest(null)}
        />
      )}
      {syncVaultDeleteFailureWords !== null && <PapelizSyncFailureLine className="mt-2">{syncVaultDeleteFailureWords}</PapelizSyncFailureLine>}
      {freshSignInAccountVault !== null && (
        <PapelizSyncFreshSignInStep
          papelizSyncEngine={papelizSyncEngine}
          freshSignInLine={describePapelizSyncVaultRemovalFreshSignInLine(freshSignInAccountVault.syncVaultName)}
          freshSignInLinePlace="in-info-tip"
          className="mt-2"
          onSignedInAgain={() => void deleteAccountVaultFromSync(freshSignInAccountVault)}
          onFreshSignInStopped={(freshSignInStopWords) => {
            setFreshSignInAccountVault(null)
            setSyncVaultDeleteFailureWords(`Couldn’t remove “${freshSignInAccountVault.syncVaultName}” from Sync. ${freshSignInStopWords}`)
          }}
          onFreshSignInNotNow={() => setFreshSignInAccountVault(null)}
        />
      )}
      {accountVaultDialogRequest?.accountVaultDialogKind === 'unlock' && accountVaultInDialog !== undefined && (
        <PapelizConfirmDialog
          confirmDialogTitle={`Unlock “${accountVaultInDialog.syncVaultName}” on This Device`}
          confirmDialogBody={
            <>
              <p>It’s End-to-end. Enter its passphrase once on this device, and it syncs here again without asking.</p>
              <form
                className="mt-4"
                onSubmit={(submitEvent) => {
                  submitEvent.preventDefault()
                  void unlockAccountVault(accountVaultInDialog)
                }}
              >
                <PapelizSyncPassphraseField
                  syncPassphraseFieldLabel="Passphrase"
                  syncPassphrase={typedSyncVaultPassphrase}
                  onSyncPassphraseChange={setTypedSyncVaultPassphrase}
                  isSyncPassphraseShown={false}
                  syncPassphraseAutoComplete="current-password"
                />
                <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
              </form>
              {syncVaultUnlockFailureWords !== null && <PapelizSyncFailureLine className="mt-2">{syncVaultUnlockFailureWords}</PapelizSyncFailureLine>}
              <p className="mt-3 text-[13px] leading-[1.45]">
                {papelizSyncForgottenVaultPassphraseWords.forgottenPassphraseOpening}{' '}
                <PapelizSyncTextButton disabled={isSyncVaultUnlockRunning} onClick={() => openAccountVaultDialog('delete', accountVaultInDialog)}>
                  {papelizSyncForgottenVaultPassphraseWords.removeFromSyncLinkLabel}
                </PapelizSyncTextButton>
                {papelizSyncForgottenVaultPassphraseWords.forgottenPassphraseEnding}
              </p>
            </>
          }
          confirmButtonLabel={isSyncVaultUnlockRunning ? 'Unlocking…' : 'Unlock'}
          isConfirmButtonDisabled={typedSyncVaultPassphrase === '' || isSyncVaultUnlockRunning}
          onConfirm={() => void unlockAccountVault(accountVaultInDialog)}
          onCancel={closeAccountVaultDialog}
        />
      )}
      {accountVaultDialogRequest?.accountVaultDialogKind === 'delete' && accountVaultInDialog !== undefined && (
        <PapelizConfirmDialog
          confirmDialogTitle={`Remove “${accountVaultInDialog.syncVaultName}” from Sync?`}
          confirmDialogBody={
            <>
              <p>
                This deletes the synced copy of “{accountVaultInDialog.syncVaultName}” and all its old versions from your Sync account. The notes on your devices stay, but none
                of them syncs this vault any more.
              </p>
              <p className="mt-3 flex items-start gap-2 rounded-xl bg-papeliz-warning px-3 py-2.5 text-[13px] leading-[1.45] text-papeliz-warning-ink">
                <TriangleAlert className="mt-0.5 size-[15px] flex-none" aria-hidden="true" />
                <span>It can’t be undone. Turning Sync on for it again uploads it as a new synced vault.</span>
              </p>
              <label className="mt-4 block text-[13px] font-medium text-papeliz-ink">
                Type <span className="papeliz-selectable-text font-semibold">{accountVaultInDialog.syncVaultName}</span> to remove it
                <input
                  value={typedSyncVaultName}
                  onChange={(changeEvent) => setTypedSyncVaultName(changeEvent.target.value)}
                  onKeyDown={(keyDownEvent) => {
                    if (keyDownEvent.key !== 'Enter' || !isPapelizSyncVaultDeleteConfirmationTyped(typedSyncVaultName, accountVaultInDialog)) return
                    keyDownEvent.preventDefault()
                    void deleteAccountVaultFromSync(accountVaultInDialog)
                  }}
                  autoComplete="off"
                  spellCheck={false}
                  className="mt-1.5 block h-9 w-full rounded-xl border border-papeliz-line bg-papeliz-surface px-3 text-[14px] font-normal text-papeliz-ink focus:border-papeliz-blue-line focus:shadow-[0_0_0_3px_var(--color-papeliz-blue-soft)] focus:outline-none"
                />
              </label>
            </>
          }
          confirmButtonLabel="Remove from Sync"
          isConfirmActionDangerous
          isConfirmButtonDisabled={!isPapelizSyncVaultDeleteConfirmationTyped(typedSyncVaultName, accountVaultInDialog)}
          onConfirm={() => void deleteAccountVaultFromSync(accountVaultInDialog)}
          onCancel={closeAccountVaultDialog}
        />
      )}
    </>
  )
}
