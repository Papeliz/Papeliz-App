import { isPapelizDesktopApp } from 'virtual:papeliz-desktop-platform-availability'
import { describePapelizSyncSignInFailure } from '../sync/papeliz-sync-screen-words'
import type { PapelizNewVaultParentFolder } from '../vault/papeliz-open-vault'
import { papelizVaultOwnNameLongestLength } from '../vault/papeliz-vault-own-name'
import type { PapelizStartScreenEyePreview } from './papeliz-start-screen-eye-preview-store'

// The eye previewer's New Vault looks past its place (development builds only, papeliz-workspace-eye-previewer.ts): a
// made-up place picked, the name's and the folder name's problems, Compare, End-to-end, and Sync's part on a made-up
// engine. The made-up place is never read, and nothing is made.

export type PapelizEyePreviewerNewVaultLook =
  | 'folder-picked'
  | 'name-empty'
  | 'name-problem'
  | 'name-taken-by-a-vault'
  | 'name-taken-by-a-folder'
  | 'folder-name-field'
  | 'folder-name-typed'
  | 'compare'
  | 'end-to-end'
  | 'passphrases-differ'
  | 'create-pressed-name-empty'
  | 'create-pressed-passphrase-empty'
  | 'sync-signed-out'
  | 'sync-sign-in-failed'
  | 'sync-signed-in'
  | 'sync-switched-off'
  | 'sync-end-to-end'
  | 'sync-account-closed'
  | 'sync-plan-ended'

// The place picked: Documents › Papeliz in Papeliz for Windows, a folder named Documents in a browser. A browser's handle
// is made up and never read.
function createPreviewNewVaultParentFolder(): PapelizNewVaultParentFolder {
  return isPapelizDesktopApp
    ? { newVaultParentFolderKind: 'desktop-folder-path', desktopParentFolderPath: 'C:\\Users\\Preview\\Documents\\Papeliz' }
    : { newVaultParentFolderKind: 'browser-folder-handle', browserParentFolderHandle: { kind: 'directory', name: 'Documents' } as unknown as FileSystemDirectoryHandle }
}

// The passphrase typed for an End-to-end vault: long enough, and once a little shorter.
const papelizEyePreviewerNewVaultPassphrase = 'tomatoes-in-the-middle-bed'

export function describePapelizEyePreviewerNewVaultForm(newVaultLook: PapelizEyePreviewerNewVaultLook): NonNullable<PapelizStartScreenEyePreview['previewNewVaultForm']> {
  const formAsItOpens: NonNullable<PapelizStartScreenEyePreview['previewNewVaultForm']> = {
    firstTypedNewVaultName: null,
    firstNewVaultParentFolder: null,
    firstNewVaultFolderNameTaken: null,
    firstNewVaultFreeFolderName: null,
    firstHandTypedNewVaultFolderName: null,
    isNewVaultFolderNameFieldShownFirst: false,
    isNewVaultPlaceComparisonShownFirst: false,
    firstNewVaultEncryptionKind: 'standard',
    firstTypedNewVaultPassphrase: '',
    firstRepeatedNewVaultPassphrase: '',
    firstSyncThisVaultSwitchPick: null,
    firstSyncSignInFailureWords: null,
    isSyncPartShownOnPreviewEngine: false,
  }
  const formWithPlacePicked = { ...formAsItOpens, firstNewVaultParentFolder: createPreviewNewVaultParentFolder() }
  const formWithSyncPart = { ...formAsItOpens, isSyncPartShownOnPreviewEngine: true }
  switch (newVaultLook) {
    case 'folder-picked':
      return formWithPlacePicked
    case 'name-empty':
      return { ...formWithPlacePicked, firstTypedNewVaultName: '' }
    // A name longer than a vault's name can be.
    case 'name-problem':
      return { ...formAsItOpens, firstTypedNewVaultName: 'Garden notes '.repeat(Math.ceil(papelizVaultOwnNameLongestLength / 13) + 1).trim() }
    case 'name-taken-by-a-vault':
      return { ...formWithPlacePicked, firstNewVaultFolderNameTaken: 'folder-is-a-vault', firstNewVaultFreeFolderName: 'Notes 2' }
    case 'name-taken-by-a-folder':
      return { ...formWithPlacePicked, firstNewVaultFolderNameTaken: 'folder-not-empty', firstNewVaultFreeFolderName: 'Notes 2' }
    case 'folder-name-field':
      return { ...formWithPlacePicked, isNewVaultFolderNameFieldShownFirst: true }
    case 'folder-name-typed':
      return { ...formWithPlacePicked, isNewVaultFolderNameFieldShownFirst: true, firstHandTypedNewVaultFolderName: 'garden-notes' }
    case 'compare':
      return { ...formAsItOpens, isNewVaultPlaceComparisonShownFirst: true }
    case 'end-to-end':
      return { ...formAsItOpens, firstNewVaultEncryptionKind: 'end-to-end' }
    case 'passphrases-differ':
      return {
        ...formAsItOpens,
        firstNewVaultEncryptionKind: 'end-to-end',
        firstTypedNewVaultPassphrase: papelizEyePreviewerNewVaultPassphrase,
        firstRepeatedNewVaultPassphrase: papelizEyePreviewerNewVaultPassphrase.slice(0, -4),
      }
    // Create Vault pressed before the form is ready: what's missing says so.
    case 'create-pressed-name-empty':
      return { ...formWithPlacePicked, firstTypedNewVaultName: '', isNewVaultCreatePressedFirst: true }
    case 'create-pressed-passphrase-empty':
      return { ...formWithPlacePicked, firstNewVaultEncryptionKind: 'end-to-end', isNewVaultCreatePressedFirst: true }
    case 'sync-signed-out':
    case 'sync-signed-in':
    case 'sync-account-closed':
    case 'sync-plan-ended':
      return formWithSyncPart
    // The words Sign In shows when the sign-in page couldn't reach Sync.
    case 'sync-sign-in-failed':
      return { ...formWithSyncPart, firstSyncSignInFailureWords: describePapelizSyncSignInFailure('', 'service-error') }
    case 'sync-switched-off':
      return { ...formWithSyncPart, firstSyncThisVaultSwitchPick: false }
    case 'sync-end-to-end':
      return { ...formWithSyncPart, firstNewVaultEncryptionKind: 'end-to-end' }
  }
}
