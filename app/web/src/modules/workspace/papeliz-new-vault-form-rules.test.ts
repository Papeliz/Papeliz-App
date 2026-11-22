import { describe, expect, it } from 'vitest'
import type { PapelizSyncAccountReading, PapelizSyncEngineSnapshot, PapelizSyncSignInReading, PapelizSyncSubscriptionState } from '../sync/papeliz-sync-engine-contract'
import {
  canPapelizSyncCarryNewVault,
  describePapelizNewVaultParentFolderPlace,
  describePapelizNewVaultSyncAccountClosedLine,
  describePapelizNewVaultSyncPlanEndedLine,
  findPapelizNewVaultCreateBlock,
  isPapelizNewVaultSyncThisVaultOn,
  readPapelizNewVaultEncryptionChoice,
  readPapelizNewVaultFolderName,
  readPapelizNewVaultParentFolderName,
  readPapelizNewVaultPartsKind,
  readPapelizNewVaultSyncSignInState,
  readPapelizNewVaultSyncVaultEncryptionChoice,
  type PapelizNewVaultCreateState,
  type PapelizNewVaultEncryptionPick,
} from './papeliz-new-vault-form-rules'

// New Vault's rules: the parts each build shows (Encryption in every build, "Sync This Vault" where
// Sync is), Create Vault's gate (the name, the folder's name and whether the place picked has it, End-to-end's
// passphrase), what the vault is made with and Sync turned on with, and how the place reads.

const standardEncryptionPick: PapelizNewVaultEncryptionPick = {
  chosenNewVaultEncryptionKind: 'standard',
  typedNewVaultPassphrase: '',
  repeatedNewVaultPassphrase: '',
}
const endToEndEncryptionPick: PapelizNewVaultEncryptionPick = {
  chosenNewVaultEncryptionKind: 'end-to-end',
  typedNewVaultPassphrase: 'correct horse battery',
  repeatedNewVaultPassphrase: 'correct horse battery',
}

function createTestSyncEngineSnapshot(syncSignIn: PapelizSyncSignInReading, isSyncAccountBanned = false): PapelizSyncEngineSnapshot {
  return {
    syncSignIn,
    syncAccount: null,
    isSyncPausedOnThisDevice: false,
    syncWhatSyncsChoices: { isAttachmentSyncOn: true, isAssistantChatSyncOn: true, isAppSettingSyncOn: true },
    syncLocalVaults: [],
    syncLinkedLocalVaults: [],
    syncNoteClashesToSettle: [],
    syncAccountBan: isSyncAccountBanned ? { syncAccountBannedAt: null } : null,
  }
}

// An account on a plan in the given state, with the days an ended plan's copy is read and deleted.
function createTestSyncAccount(syncPlanName: PapelizSyncAccountReading['syncPlanName'], syncSubscriptionState: PapelizSyncSubscriptionState): PapelizSyncAccountReading {
  return {
    papelizSyncAccountId: 'pzacct_test',
    papelizSyncStoragePlace: 'apac',
    syncPlanName,
    syncSubscriptionState,
    syncSubscriptionRenewsAt: null,
    syncSubscriptionEndsAt: null,
    syncReadOnlyUntil: null,
    syncSyncedCopyDeletedAt: syncSubscriptionState === 'active' ? null : 1_800_000_000_000,
    syncVisiblePlanLimits: null,
    syncStorageUsedByteLength: 0,
    syncedVaultCount: 0,
    isSyncAccountPaused: false,
    syncAccountReadAt: 1_700_000_000_000,
  }
}

const testSignedInReading: PapelizSyncSignInReading = {
  syncSignInKind: 'signed-in',
  papelizSyncAccountId: 'pzacct_test',
  papelizSyncDeviceId: 'pzdev_test',
  syncSignInEmailAddress: null,
  syncSignInMethod: null,
}

const readyCreateState: PapelizNewVaultCreateState = {
  newVaultNameProblem: null,
  newVaultFolderNameTaken: null,
  newVaultEncryptionPick: null,
  isNewVaultConfirmHeld: false,
}

describe('New Vault’s parts under Location', () => {
  it('asks Standard or End-to-end in every build, adds "Sync This Vault" where Sync is, and shows neither in Use Template’s form', () => {
    expect(readPapelizNewVaultPartsKind(true, false)).toBe('encryption')
    expect(readPapelizNewVaultPartsKind(true, true)).toBe('encryption-and-sync-switch')
    expect(readPapelizNewVaultPartsKind(false, true)).toBe('none')
    expect(readPapelizNewVaultPartsKind(false, false)).toBe('none')
  })

  it('makes a Standard vault, or an End-to-end one with its passphrase; Use Template’s form makes a Standard one', () => {
    expect(readPapelizNewVaultEncryptionChoice(standardEncryptionPick)).toEqual({ newVaultEncryptionKind: 'standard' })
    expect(readPapelizNewVaultEncryptionChoice(endToEndEncryptionPick)).toEqual({ newVaultEncryptionKind: 'end-to-end', newEndToEndVaultPassphrase: 'correct horse battery' })
    expect(readPapelizNewVaultEncryptionChoice(null)).toEqual({ newVaultEncryptionKind: 'standard' })
  })

  it('has "Sync This Vault" off while signed out, on once signed in, and off when switched off', () => {
    expect(isPapelizNewVaultSyncThisVaultOn('not-signed-in', null, 'standard')).toBe(false)
    expect(isPapelizNewVaultSyncThisVaultOn('not-signed-in', true, 'standard')).toBe(false)
    expect(isPapelizNewVaultSyncThisVaultOn('signed-in', null, 'standard')).toBe(true)
    expect(isPapelizNewVaultSyncThisVaultOn('signed-in', false, 'standard')).toBe(false)
  })

  it('reads a closed (banned) account apart from signed in and signed out', () => {
    expect(readPapelizNewVaultSyncSignInState(createTestSyncEngineSnapshot(testSignedInReading))).toBe('signed-in')
    expect(readPapelizNewVaultSyncSignInState(createTestSyncEngineSnapshot(testSignedInReading, true))).toBe('account-closed')
    expect(readPapelizNewVaultSyncSignInState(createTestSyncEngineSnapshot({ syncSignInKind: 'signed-out' }))).toBe('not-signed-in')
    expect(readPapelizNewVaultSyncSignInState(createTestSyncEngineSnapshot({ syncSignInKind: 'device-removed' }))).toBe('not-signed-in')
    // A snapshot made outside the engine leaves the ban out, and reads as not closed.
    const { syncAccountBan: _leftOutSyncAccountBan, ...snapshotWithoutBan } = createTestSyncEngineSnapshot(testSignedInReading, true)
    expect(readPapelizNewVaultSyncSignInState(snapshotWithoutBan)).toBe('signed-in')
  })

  it('reads a plan that ended, read-only or held, as unable to sync a new vault, and every live plan and Free as able', () => {
    const readStateFor = (syncAccount: PapelizSyncAccountReading | null, isSyncAccountBanned = false) =>
      readPapelizNewVaultSyncSignInState({ ...createTestSyncEngineSnapshot(testSignedInReading, isSyncAccountBanned), syncAccount })
    expect(readStateFor(createTestSyncAccount('plus', 'ended-read-only'))).toBe('plan-ended')
    expect(readStateFor(createTestSyncAccount('plus', 'ended-held'))).toBe('plan-ended')
    // A closed account says so first, whatever its plan.
    expect(readStateFor(createTestSyncAccount('plus', 'ended-held'), true)).toBe('account-closed')
    // Once an ended plan's copy is deleted the account is on Free with no subscription, and syncs again.
    expect(readStateFor(createTestSyncAccount('free', 'not-subscribed'))).toBe('signed-in')
    for (const liveSyncSubscriptionState of ['active', 'ends-at-period-end', 'payment-past-due'] as const) {
      expect(readStateFor(createTestSyncAccount('plus', liveSyncSubscriptionState))).toBe('signed-in')
    }
    // The account not read yet: as before.
    expect(readStateFor(null)).toBe('signed-in')
    // Signed out, an ended plan isn't read.
    expect(readPapelizNewVaultSyncSignInState({ ...createTestSyncEngineSnapshot({ syncSignInKind: 'signed-out' }), syncAccount: createTestSyncAccount('plus', 'ended-held') })).toBe(
      'not-signed-in',
    )
  })

  it('keeps "Sync This Vault" off once the plan ended, even switched on, and says so', () => {
    expect(isPapelizNewVaultSyncThisVaultOn('plan-ended', null, 'standard')).toBe(false)
    expect(isPapelizNewVaultSyncThisVaultOn('plan-ended', true, 'standard')).toBe(false)
    expect(readPapelizNewVaultSyncVaultEncryptionChoice(isPapelizNewVaultSyncThisVaultOn('plan-ended', true, 'standard'), { newVaultEncryptionKind: 'standard' })).toBeNull()
    expect(describePapelizNewVaultSyncPlanEndedLine('in this browser')).toBe('Your Sync subscription ended, so it stays in this browser.')
  })

  it('keeps "Sync This Vault" off on a closed account, even switched on, and says the account is closed', () => {
    expect(isPapelizNewVaultSyncThisVaultOn('account-closed', null, 'standard')).toBe(false)
    expect(isPapelizNewVaultSyncThisVaultOn('account-closed', true, 'standard')).toBe(false)
    expect(readPapelizNewVaultSyncVaultEncryptionChoice(isPapelizNewVaultSyncThisVaultOn('account-closed', true, 'standard'), { newVaultEncryptionKind: 'standard' })).toBeNull()
    expect(describePapelizNewVaultSyncAccountClosedLine('in this browser')).toBe('This Sync account is closed, so it stays in this browser.')
  })

  it('keeps "Sync This Vault" off for End-to-end, which Sync doesn’t carry yet', () => {
    expect(canPapelizSyncCarryNewVault('standard')).toBe(true)
    expect(canPapelizSyncCarryNewVault('end-to-end')).toBe(false)
    expect(isPapelizNewVaultSyncThisVaultOn('signed-in', null, 'end-to-end')).toBe(false)
    expect(isPapelizNewVaultSyncThisVaultOn('signed-in', true, 'end-to-end')).toBe(false)
  })

  it('turns Sync on with the kind picked under Encryption, End-to-end with the vault’s passphrase, or not at all', () => {
    expect(readPapelizNewVaultSyncVaultEncryptionChoice(true, { newVaultEncryptionKind: 'standard' })).toEqual({ syncVaultEncryptionKind: 'standard' })
    expect(readPapelizNewVaultSyncVaultEncryptionChoice(true, { newVaultEncryptionKind: 'end-to-end', newEndToEndVaultPassphrase: 'correct horse battery' })).toEqual({
      syncVaultEncryptionKind: 'end-to-end',
      syncVaultPassphrase: 'correct horse battery',
    })
    expect(readPapelizNewVaultSyncVaultEncryptionChoice(false, { newVaultEncryptionKind: 'end-to-end', newEndToEndVaultPassphrase: 'correct horse battery' })).toBeNull()
  })
})

describe('Create Vault', () => {
  it('can be pressed with a usable name and nothing else in the way', () => {
    expect(findPapelizNewVaultCreateBlock(readyCreateState)).toBeNull()
    expect(findPapelizNewVaultCreateBlock({ ...readyCreateState, newVaultEncryptionPick: standardEncryptionPick })).toBeNull()
  })

  it('stays off for an empty or unusable name', () => {
    expect(findPapelizNewVaultCreateBlock({ ...readyCreateState, newVaultNameProblem: 'Name Empty' })).toBe('name-problem')
  })

  it('stays off when the place picked already has a vault or a folder of that name with notes, or a file of that name', () => {
    expect(findPapelizNewVaultCreateBlock({ ...readyCreateState, newVaultFolderNameTaken: 'folder-is-a-vault' })).toBe('folder-name-taken')
    expect(findPapelizNewVaultCreateBlock({ ...readyCreateState, newVaultFolderNameTaken: 'folder-not-empty' })).toBe('folder-name-taken')
    expect(findPapelizNewVaultCreateBlock({ ...readyCreateState, newVaultFolderNameTaken: 'file-has-the-name' })).toBe('folder-name-taken')
  })

  it('stays off for a folder name typed by hand that can’t be a folder’s', () => {
    expect(findPapelizNewVaultCreateBlock({ ...readyCreateState, newVaultFolderNameProblem: 'Has A Blocked Character' })).toBe('folder-name-problem')
    expect(findPapelizNewVaultCreateBlock({ ...readyCreateState, newVaultFolderNameProblem: null })).toBeNull()
  })

  it('waits for End-to-end’s passphrase, with or without Sync: 12 characters or more, typed the same twice', () => {
    const withEndToEndPick = (typedNewVaultPassphrase: string, repeatedNewVaultPassphrase: string) =>
      findPapelizNewVaultCreateBlock({ ...readyCreateState, newVaultEncryptionPick: { ...endToEndEncryptionPick, typedNewVaultPassphrase, repeatedNewVaultPassphrase } })
    expect(withEndToEndPick('', '')).toBe('passphrase-not-ready')
    expect(withEndToEndPick('too short', 'too short')).toBe('passphrase-not-ready')
    expect(withEndToEndPick('correct horse battery', 'correct horse batter')).toBe('passphrase-not-ready')
    expect(withEndToEndPick('correct horse battery', 'correct horse battery')).toBeNull()
    // Standard asks no passphrase.
    expect(findPapelizNewVaultCreateBlock({ ...readyCreateState, newVaultEncryptionPick: { ...standardEncryptionPick, typedNewVaultPassphrase: 'short' } })).toBeNull()
  })

  it('stays off while the vault is being made', () => {
    expect(findPapelizNewVaultCreateBlock({ ...readyCreateState, isNewVaultConfirmHeld: true })).toBe('held')
  })
})

describe('the vault’s folder name in New Vault', () => {
  it('follows the vault’s name, made a folder’s, while it isn’t typed by hand', () => {
    expect(readPapelizNewVaultFolderName('My Notes', null)).toBe('My Notes')
    expect(readPapelizNewVaultFolderName('Work/Home', null)).toBe('Work-Home')
    expect(readPapelizNewVaultFolderName('Plans: 2026?', null)).toBe('Plans- 2026')
  })

  it('stops following once typed by hand, even emptied', () => {
    expect(readPapelizNewVaultFolderName('My Notes', 'Notes Folder')).toBe('Notes Folder')
    expect(readPapelizNewVaultFolderName('Something Else Entirely', 'Notes Folder')).toBe('Notes Folder')
    expect(readPapelizNewVaultFolderName('My Notes', '')).toBe('')
  })
})

describe('where the vault’s folder goes', () => {
  it('reads as the whole path in Papeliz for Windows, ending with a separator before the name', () => {
    const desktopParentFolder = { newVaultParentFolderKind: 'desktop-folder-path' as const, desktopParentFolderPath: 'C:\\Users\\Ada\\Documents\\Papeliz' }
    expect(describePapelizNewVaultParentFolderPlace(desktopParentFolder)).toBe('C:\\Users\\Ada\\Documents\\Papeliz\\')
    expect(describePapelizNewVaultParentFolderPlace({ ...desktopParentFolder, desktopParentFolderPath: 'D:\\' })).toBe('D:\\')
    expect(readPapelizNewVaultParentFolderName(desktopParentFolder)).toBe('Papeliz')
  })

  it('reads as the folder’s name in a browser, which gives Papeliz no path', () => {
    const browserParentFolder = { newVaultParentFolderKind: 'browser-folder-handle' as const, browserParentFolderHandle: { name: 'Vaults' } as FileSystemDirectoryHandle }
    expect(describePapelizNewVaultParentFolderPlace(browserParentFolder)).toBe('Vaults › ')
    expect(readPapelizNewVaultParentFolderName(browserParentFolder)).toBe('Vaults')
  })
})
