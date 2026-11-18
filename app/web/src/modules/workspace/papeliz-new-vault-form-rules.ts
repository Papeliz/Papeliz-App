import type { PapelizSyncEngineSnapshot, PapelizSyncVaultEncryptionChoice } from '../sync/papeliz-sync-engine-contract'
import { isPapelizSyncNewPassphraseReady } from '../sync/papeliz-sync-passphrase-fields'
import { papelizSyncAccountBannedWords, papelizSyncSubscriptionEndedWords } from '../sync/papeliz-sync-screen-words'
import { canPapelizSyncCarryVaultEncryptionKind } from '../sync/papeliz-sync-vault-on-disk-encryption'
import { makePapelizNewVaultFolderNameFromVaultName, type PapelizNewVaultFolderNameTaken, type PapelizNewVaultParentFolder } from '../vault/papeliz-open-vault'
import type { PapelizVaultEncryptionKind } from '../vault/papeliz-vault-encryption'

// New Vault's rules, apart from its screen so tests can read them: which parts it shows, what keeps
// Create Vault off, and the encryption and Sync it asks for.

// What sits under Location:
// - `none`: nothing (Use Template's form, which always makes a Standard vault);
// - `encryption`: Standard or End-to-end, in every build;
// - `encryption-and-sync-switch`: a build with Sync adds "Sync This Vault", which syncs the vault with
//   the kind picked above it.
export type PapelizNewVaultPartsKind = 'none' | 'encryption' | 'encryption-and-sync-switch'

export function readPapelizNewVaultPartsKind(areNewVaultEncryptionAndSyncPartsShown: boolean, isPapelizSyncInThisBuild: boolean): PapelizNewVaultPartsKind {
  if (!areNewVaultEncryptionAndSyncPartsShown) return 'none'
  return isPapelizSyncInThisBuild ? 'encryption-and-sync-switch' : 'encryption'
}

// The Encryption part as it stands. Standard is picked first; End-to-end asks its passphrase in place.
export interface PapelizNewVaultEncryptionPick {
  chosenNewVaultEncryptionKind: PapelizVaultEncryptionKind
  typedNewVaultPassphrase: string
  repeatedNewVaultPassphrase: string
}

// What Create Vault makes: a Standard vault, or an End-to-end one with its passphrase.
export type PapelizNewVaultEncryptionChoice =
  | { newVaultEncryptionKind: 'standard' }
  | { newVaultEncryptionKind: 'end-to-end'; newEndToEndVaultPassphrase: string }

export function readPapelizNewVaultEncryptionChoice(newVaultEncryptionPick: PapelizNewVaultEncryptionPick | null): PapelizNewVaultEncryptionChoice {
  if (newVaultEncryptionPick === null || newVaultEncryptionPick.chosenNewVaultEncryptionKind === 'standard') return { newVaultEncryptionKind: 'standard' }
  return { newVaultEncryptionKind: 'end-to-end', newEndToEndVaultPassphrase: newVaultEncryptionPick.typedNewVaultPassphrase }
}

// Where this device stands with Sync, for "Sync This Vault":
// - `signed-in`: signed in to an account that can sync the new vault;
// - `account-closed`: signed in to an account that was closed (a ban), which syncs nothing new, so the
//   switch stays off and no Sign In is offered;
// - `plan-ended`: signed in to an account whose paid plan ended (read-only, or held until its copy is
//   deleted), which can't turn Sync on for a new vault either. Once the copy is deleted the account is
//   on Free with no subscription, and syncs a new vault again;
// - `not-signed-in`: signed out, waiting on the sign-in page, or this device was removed.
export type PapelizNewVaultSyncSignInState = 'signed-in' | 'account-closed' | 'plan-ended' | 'not-signed-in'

export function readPapelizNewVaultSyncSignInState(syncEngineSnapshot: PapelizSyncEngineSnapshot): PapelizNewVaultSyncSignInState {
  if (syncEngineSnapshot.syncSignIn.syncSignInKind !== 'signed-in') return 'not-signed-in'
  if ((syncEngineSnapshot.syncAccountBan ?? null) !== null) return 'account-closed'
  const syncSubscriptionState = syncEngineSnapshot.syncAccount?.syncSubscriptionState
  return syncSubscriptionState === 'ended-read-only' || syncSubscriptionState === 'ended-held' ? 'plan-ended' : 'signed-in'
}

// "Sync This Vault"'s line on a closed account: the Sync page's title for it, and where the vault stays.
export function describePapelizNewVaultSyncAccountClosedLine(newVaultKeptPlaceWords: string): string {
  return `${papelizSyncAccountBannedWords.bannedTitle}, so it stays ${newVaultKeptPlaceWords}.`
}

// The line once the plan has ended: the status bar's words for it, and where the vault stays.
export function describePapelizNewVaultSyncPlanEndedLine(newVaultKeptPlaceWords: string): string {
  return `${papelizSyncSubscriptionEndedWords}, so it stays ${newVaultKeptPlaceWords}.`
}

// "Sync This Vault": off until the person is signed in to an account that can sync, then on unless they
// switched it off. Sync carries only a Standard vault in this version, so End-to-end keeps it off.
export function isPapelizNewVaultSyncThisVaultOn(
  newVaultSyncSignInState: PapelizNewVaultSyncSignInState,
  syncThisVaultSwitchPick: boolean | null,
  chosenNewVaultEncryptionKind: PapelizVaultEncryptionKind,
): boolean {
  return canPapelizSyncCarryNewVault(chosenNewVaultEncryptionKind) && newVaultSyncSignInState === 'signed-in' && (syncThisVaultSwitchPick ?? true)
}

// Settings › Sync's rule for a vault encrypted on disk, the same for a new one.
export function canPapelizSyncCarryNewVault(chosenNewVaultEncryptionKind: PapelizVaultEncryptionKind): boolean {
  return canPapelizSyncCarryVaultEncryptionKind(chosenNewVaultEncryptionKind)
}

// What Create Vault turns Sync on with once the vault opens, or null when it doesn't sync: the kind
// picked under Encryption, End-to-end with the vault's own passphrase.
export function readPapelizNewVaultSyncVaultEncryptionChoice(isSyncThisVaultOn: boolean, newVaultEncryptionChoice: PapelizNewVaultEncryptionChoice): PapelizSyncVaultEncryptionChoice | null {
  if (!isSyncThisVaultOn) return null
  if (newVaultEncryptionChoice.newVaultEncryptionKind === 'standard') return { syncVaultEncryptionKind: 'standard' }
  return { syncVaultEncryptionKind: 'end-to-end', syncVaultPassphrase: newVaultEncryptionChoice.newEndToEndVaultPassphrase }
}

// Why Create Vault is off, or null when it can be pressed:
// - `name-problem`: the name can't be the vault's (empty, a blocked character, taken in this browser);
// - `folder-name-problem`: the folder's name, typed by hand, can't be a folder's;
// - `folder-name-taken`: the place picked already has a Papeliz vault or another folder of that name
//   with something in it, or a file of that name;
// - `passphrase-not-ready`: End-to-end, with its passphrase too short or not typed the same twice;
// - `held`: the vault is being made, or Use Template's files aren't read yet.
export type PapelizNewVaultCreateBlock = 'name-problem' | 'folder-name-problem' | 'folder-name-taken' | 'passphrase-not-ready' | 'held'

export interface PapelizNewVaultCreateState {
  newVaultNameProblem: string | null
  // New Vault's own form, where the folder has a name of its own; null elsewhere.
  newVaultFolderNameProblem?: string | null
  newVaultFolderNameTaken: PapelizNewVaultFolderNameTaken | null
  newVaultEncryptionPick: PapelizNewVaultEncryptionPick | null
  isNewVaultConfirmHeld: boolean
}

export function findPapelizNewVaultCreateBlock(newVaultCreateState: PapelizNewVaultCreateState): PapelizNewVaultCreateBlock | null {
  if (newVaultCreateState.newVaultNameProblem !== null) return 'name-problem'
  if ((newVaultCreateState.newVaultFolderNameProblem ?? null) !== null) return 'folder-name-problem'
  if (newVaultCreateState.newVaultFolderNameTaken !== null) return 'folder-name-taken'
  const { newVaultEncryptionPick } = newVaultCreateState
  if (
    newVaultEncryptionPick !== null &&
    newVaultEncryptionPick.chosenNewVaultEncryptionKind === 'end-to-end' &&
    !isPapelizSyncNewPassphraseReady(newVaultEncryptionPick.typedNewVaultPassphrase, newVaultEncryptionPick.repeatedNewVaultPassphrase)
  ) {
    return 'passphrase-not-ready'
  }
  return newVaultCreateState.isNewVaultConfirmHeld ? 'held' : null
}

// New Vault's folder name: the vault's name made a folder's (papeliz-open-vault.ts says how) while it
// follows, or the name typed by hand once it has been, which it keeps.
export function readPapelizNewVaultFolderName(typedNewVaultName: string, handTypedNewVaultFolderName: string | null): string {
  return handTypedNewVaultFolderName ?? makePapelizNewVaultFolderNameFromVaultName(typedNewVaultName)
}

// Where the vault's folder will be, as the Location row shows it: the place, then the folder's name.
// In Papeliz for Windows the place is its whole path; a browser tells Papeliz only the folder's name.
export function describePapelizNewVaultParentFolderPlace(newVaultParentFolder: PapelizNewVaultParentFolder): string {
  if (newVaultParentFolder.newVaultParentFolderKind === 'browser-folder-handle') return `${newVaultParentFolder.browserParentFolderHandle.name} › `
  const desktopParentFolderPath = newVaultParentFolder.desktopParentFolderPath
  return /[\\/]$/.test(desktopParentFolderPath) ? desktopParentFolderPath : `${desktopParentFolderPath}\\`
}

// The folder's name the line under Location names: the place picked's last part.
export function readPapelizNewVaultParentFolderName(newVaultParentFolder: PapelizNewVaultParentFolder): string {
  if (newVaultParentFolder.newVaultParentFolderKind === 'browser-folder-handle') return newVaultParentFolder.browserParentFolderHandle.name
  const desktopParentFolderPath = newVaultParentFolder.desktopParentFolderPath
  return desktopParentFolderPath.split(/[\\/]+/).filter((desktopPathName) => desktopPathName.length > 0).at(-1) ?? desktopParentFolderPath
}
