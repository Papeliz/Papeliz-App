import { TriangleAlert } from 'lucide-react'
import { PapelizConfirmDialog } from '../ui/papeliz-confirm-dialog'
import type {
  PapelizSyncAccountVaultReading,
  PapelizSyncActionOutcome,
  PapelizSyncEngine,
  PapelizSyncLinkedLocalVaultReading,
  PapelizSyncVaultEncryptionKind,
} from './papeliz-sync-engine-contract'

// A device's first link to a remote Standard vault asks for confirmation before downloading or
// connecting, stating plainly that Papeliz keeps a recovery copy of the vault's key. End-to-End
// vaults prompt for a passphrase instead, and vaults already linked on this device keep their link.

export const papelizSyncStandardVaultFirstLinkConfirmWords = {
  confirmDialogTitle: 'Continue with Standard Encryption?',
  recoveryKeyWarningLine:
    'Papeliz keeps a recovery copy of this vault’s key, so Papeliz could read its synced copy. If you expected End-to-End encryption with a passphrase, cancel instead.',
  confirmButtonLabel: 'Continue',
} as const

export function describePapelizSyncStandardVaultFirstLinkLead(syncVaultName: string): string {
  return `“${syncVaultName}” uses Standard encryption on Papeliz Sync.`
}

// True only when linking this device for the first time to a remote Standard vault.
export function doesPapelizSyncVaultFirstLinkNeedStandardConfirmation(
  accountVault: Pick<PapelizSyncAccountVaultReading, 'papelizSyncVaultId' | 'syncVaultEncryptionKind' | 'papelizVaultIdOnThisDevice'>,
  syncLinkedLocalVaults: readonly Pick<PapelizSyncLinkedLocalVaultReading, 'papelizSyncVaultId'>[],
): boolean {
  if (accountVault.syncVaultEncryptionKind !== 'standard') return false
  if (accountVault.papelizVaultIdOnThisDevice !== null) return false
  return !syncLinkedLocalVaults.some((syncLinkedLocalVault) => syncLinkedLocalVault.papelizSyncVaultId === accountVault.papelizSyncVaultId)
}

// Whether starting a download or connect to a remote vault requires Standard confirmation first.
export function doesPapelizSyncVaultLinkTargetNeedStandardConfirmation(
  papelizSyncVaultId: string,
  syncVaultEncryptionKind: PapelizSyncVaultEncryptionKind | undefined,
  syncLinkedLocalVaults: readonly Pick<PapelizSyncLinkedLocalVaultReading, 'papelizSyncVaultId'>[],
  isStandardVaultFirstLinkConfirmed: boolean | undefined,
): boolean {
  if (syncVaultEncryptionKind !== 'standard' || isStandardVaultFirstLinkConfirmed === true) return false
  return !syncLinkedLocalVaults.some((syncLinkedLocalVault) => syncLinkedLocalVault.papelizSyncVaultId === papelizSyncVaultId)
}

export interface PapelizSyncStandardVaultFirstLinkConfirmDialogProps {
  syncVaultName: string
  onConfirm: () => void
  onCancel: () => void
}

export function PapelizSyncStandardVaultFirstLinkConfirmDialog({
  syncVaultName,
  onConfirm,
  onCancel,
}: PapelizSyncStandardVaultFirstLinkConfirmDialogProps) {
  return (
    <PapelizConfirmDialog
      confirmDialogTitle={papelizSyncStandardVaultFirstLinkConfirmWords.confirmDialogTitle}
      confirmDialogBody={
        <>
          <p>{describePapelizSyncStandardVaultFirstLinkLead(syncVaultName)}</p>
          <p className="mt-3 flex items-start gap-2 rounded-xl bg-papeliz-warning px-3 py-2.5 text-[13px] leading-[1.45] text-papeliz-warning-ink">
            <TriangleAlert className="mt-0.5 size-[15px] flex-none" aria-hidden="true" />
            <span>{papelizSyncStandardVaultFirstLinkConfirmWords.recoveryKeyWarningLine}</span>
          </p>
        </>
      }
      confirmButtonLabel={papelizSyncStandardVaultFirstLinkConfirmWords.confirmButtonLabel}
      onConfirm={onConfirm}
      onCancel={onCancel}
    />
  )
}

export type PapelizSyncConfirmedVaultLinkOutcome =
  | { syncConfirmedVaultLinkOutcome: 'cancelled' }
  | { syncConfirmedVaultLinkOutcome: 'completed'; syncActionOutcome: PapelizSyncActionOutcome }

// Runs a vault first-link action (download or connect), asking for confirmation first when linking
// this device to a remote Standard vault for the first time.
export async function runPapelizSyncVaultFirstLinkWithStandardConfirmation(
  accountVault: Pick<PapelizSyncAccountVaultReading, 'papelizSyncVaultId' | 'syncVaultName' | 'syncVaultEncryptionKind' | 'papelizVaultIdOnThisDevice'>,
  syncLinkedLocalVaults: readonly Pick<PapelizSyncLinkedLocalVaultReading, 'papelizSyncVaultId'>[],
  confirmStandardVaultFirstLink: (syncVaultName: string) => Promise<boolean>,
  runSyncVaultLinkAction: () => Promise<PapelizSyncActionOutcome>,
): Promise<PapelizSyncConfirmedVaultLinkOutcome> {
  if (doesPapelizSyncVaultFirstLinkNeedStandardConfirmation(accountVault, syncLinkedLocalVaults)) {
    const isStandardVaultFirstLinkConfirmed = await confirmStandardVaultFirstLink(accountVault.syncVaultName)
    if (!isStandardVaultFirstLinkConfirmed) return { syncConfirmedVaultLinkOutcome: 'cancelled' }
  }
  const syncActionOutcome = await runSyncVaultLinkAction()
  return { syncConfirmedVaultLinkOutcome: 'completed', syncActionOutcome }
}

// Connects an attached local vault to a remote synced vault after confirming Standard first-links.
export function connectPapelizVaultToSyncedVaultWithStandardConfirmation(
  papelizSyncEngine: PapelizSyncEngine,
  papelizVaultId: string,
  accountVault: Pick<PapelizSyncAccountVaultReading, 'papelizSyncVaultId' | 'syncVaultName' | 'syncVaultEncryptionKind' | 'papelizVaultIdOnThisDevice'>,
  confirmStandardVaultFirstLink: (syncVaultName: string) => Promise<boolean>,
): Promise<PapelizSyncConfirmedVaultLinkOutcome> {
  return runPapelizSyncVaultFirstLinkWithStandardConfirmation(
    accountVault,
    papelizSyncEngine.getSyncEngineSnapshot().syncLinkedLocalVaults,
    confirmStandardVaultFirstLink,
    () => papelizSyncEngine.connectVaultToSyncedVault(papelizVaultId, accountVault.papelizSyncVaultId),
  )
}
