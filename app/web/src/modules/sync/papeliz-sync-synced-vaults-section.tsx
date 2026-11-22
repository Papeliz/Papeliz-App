import { Cloud, CloudCheck, Ellipsis, History, KeyRound, Lock, LockOpen, ShieldCheck, Trash2, TriangleAlert, type LucideIcon } from 'lucide-react'
import { useState } from 'react'
import { joinPapelizClassNames } from '../ui/papeliz-class-names'
import { PapelizConfirmDialog } from '../ui/papeliz-confirm-dialog'
import { PapelizHoverTooltip } from '../ui/papeliz-hover-tooltip'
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
} from './papeliz-sync-screen-words'

// The Sync page's "Synced Vaults": every vault on the account in two lines, its name, then its files and its size. The
// open vault's row is tinted green, with "Active Vault" over its name. A round mark says a row's state, with a tooltip:
// the open vault, a vault locked on this device, or one only in Sync. Each row has a quiet ⋯ Manage menu, as on the
// account page: its Version History and Remove from Sync ("Remove" rather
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

// A row's state mark: the open vault, a vault locked on this device, or one that isn't on this device. A vault on this
// device that isn't open and isn't locked has no mark.
export type PapelizSyncAccountVaultStateMarkKind = 'active-vault' | 'locked-vault' | 'available-in-sync'

export function readPapelizSyncAccountVaultStateMarkKind(
  accountVault: PapelizSyncAccountVaultReading,
  accountVaultPlace: PapelizSyncAccountVaultPlace,
): PapelizSyncAccountVaultStateMarkKind | null {
  if (isPapelizSyncVaultLockedHere(accountVault)) return 'locked-vault'
  if (accountVaultPlace === 'this-vault') return 'active-vault'
  if (accountVaultPlace === 'not-on-this-device') return 'available-in-sync'
  return null
}

// Each state mark's tooltip, a title and a line.
export const papelizSyncAccountVaultStateMarkTooltips: Record<PapelizSyncAccountVaultStateMarkKind, { stateMarkTooltipTitle: string; stateMarkTooltipText: string }> = {
  'active-vault': { stateMarkTooltipTitle: 'Active Vault', stateMarkTooltipText: 'This vault is currently open and up to date on this device.' },
  'locked-vault': {
    stateMarkTooltipTitle: 'Locked Vault',
    stateMarkTooltipText: 'This vault uses End-to-End Encryption and requires your passphrase to unlock and resume syncing.',
  },
  'available-in-sync': { stateMarkTooltipTitle: 'Available in Sync', stateMarkTooltipText: 'This vault is stored in Sync but hasn’t been downloaded to this device yet.' },
}

// The words over the open vault's name.
export const papelizSyncActiveVaultLabel = 'Active Vault'

// Each state mark's look: a round mark in its colour, outlined in a stronger shade of it.
const papelizSyncAccountVaultStateMarkLooks: Record<PapelizSyncAccountVaultStateMarkKind, { StateMarkIcon: LucideIcon; stateMarkClassName: string }> = {
  'active-vault': { StateMarkIcon: CloudCheck, stateMarkClassName: 'border-papeliz-diff-added-ink/45 bg-papeliz-diff-added text-papeliz-diff-added-ink' },
  'locked-vault': { StateMarkIcon: Lock, stateMarkClassName: 'border-papeliz-diff-removed-ink/45 bg-papeliz-diff-removed text-papeliz-diff-removed-ink' },
  'available-in-sync': { StateMarkIcon: Cloud, stateMarkClassName: 'border-papeliz-blue/45 bg-papeliz-blue-soft text-papeliz-blue' },
}

// A row's state mark, with its tooltip on hover. Screen readers read its title and line from the mark itself.
function PapelizSyncAccountVaultStateMark({ stateMarkKind }: { stateMarkKind: PapelizSyncAccountVaultStateMarkKind }) {
  const { stateMarkTooltipTitle, stateMarkTooltipText } = papelizSyncAccountVaultStateMarkTooltips[stateMarkKind]
  const { StateMarkIcon, stateMarkClassName } = papelizSyncAccountVaultStateMarkLooks[stateMarkKind]
  return (
    <PapelizHoverTooltip tooltipLineTitle={stateMarkTooltipTitle} tooltipLineText={stateMarkTooltipText} className="flex-none">
      <span role="img" aria-label={`${stateMarkTooltipTitle}. ${stateMarkTooltipText}`} className={joinPapelizClassNames('grid size-6 place-items-center rounded-full border', stateMarkClassName)}>
        <StateMarkIcon className="size-3" aria-hidden="true" />
      </span>
    </PapelizHoverTooltip>
  )
}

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
          const isAccountVaultActive = accountVaultPlace === 'this-vault'
          const accountVaultStateMarkKind = readPapelizSyncAccountVaultStateMarkKind(accountVault, accountVaultPlace)
          return (
            // Two lines that never wrap in the gear's narrow panel: the name, then its files and its size. The open vault
            // is tinted green with a green edge, "Active Vault" over its name. Its state mark and a quiet ⋯ Manage menu
            // sit at the end.
            <div
              key={accountVault.papelizSyncVaultId}
              className={joinPapelizClassNames(
                'flex min-h-11 items-center gap-2.5 py-2 pr-1.5 pl-3',
                isAccountVaultActive &&
                  'bg-[color-mix(in_srgb,var(--color-papeliz-diff-added)_65%,var(--color-papeliz-surface))] shadow-[inset_3px_0_0_var(--color-papeliz-diff-added-ink)]',
              )}
            >
              <div className="min-w-0 flex-1">
                {isAccountVaultActive && <span className="mb-px block text-[10.5px] font-bold tracking-[.02em] text-papeliz-diff-added-ink">{papelizSyncActiveVaultLabel}</span>}
                <span className="block truncate text-[12.5px] leading-[1.3] font-medium" title={accountVaultName}>
                  {accountVaultName}
                </span>
                <div className="flex flex-wrap items-center gap-x-1 text-[11.5px] leading-[1.35] text-papeliz-ink-subtle tabular-nums">
                  <PapelizSyncDetailPieces
                    syncDetailPieces={[
                      { syncDetailPieceKey: 'file-count', syncDetailPieceContent: describePapelizSyncFileCount(accountVault.syncVaultFileCount) },
                      { syncDetailPieceKey: 'stored-size', syncDetailPieceContent: formatPapelizSyncByteSize(accountVault.syncVaultStoredByteLength) },
                    ]}
                  />
                </div>
              </div>
              {accountVaultStateMarkKind !== null && <PapelizSyncAccountVaultStateMark stateMarkKind={accountVaultStateMarkKind} />}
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
              <p>It’s End-to-End. Enter its passphrase once on this device, and it syncs here again without asking.</p>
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
