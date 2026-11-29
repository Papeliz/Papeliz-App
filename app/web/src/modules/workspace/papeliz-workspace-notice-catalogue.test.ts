import { describe, expect, it } from 'vitest'
import { PapelizVaultOperationError } from '../vault/papeliz-vault-adapter'
import {
  describePapelizNoteCreateFailedNotice,
  describePapelizNoteMoveFailedNotice,
  describePapelizNoteRenameFailedNotice,
  describePapelizNoteSaveFailedNotice,
  describePapelizNoteTrashedNotice,
  describePapelizSyncNoteConflictsNotice,
  describePapelizSyncTurnOnFailedNotice,
  describePapelizUncataloguedWorkspaceNotice,
  describePapelizVaultDeletedNotice,
  describePapelizVaultsDeletedNotice,
  describePapelizVaultsDeleteFailedNotice,
  describePapelizWorkspaceNoticeFixHeading,
  fillPapelizWorkspaceNoticeWindowTitle,
  papelizWorkspaceNoticeWindowTitles,
  readPapelizSyncNoticeFailureReason,
  readPapelizWorkspaceNoticeFailureReason,
  readPapelizWorkspaceNoticeFailureReasonFromSentence,
} from './papeliz-workspace-notice-catalogue'

describe('the notice catalogue', () => {
  it('titles all 70 notices in Title Case, with numbers filled in', () => {
    expect(Object.keys(papelizWorkspaceNoticeWindowTitles)).toHaveLength(70)
    expect(fillPapelizWorkspaceNoticeWindowTitle('N06')).toBe('Couldn’t Save Your Note')
    expect(fillPapelizWorkspaceNoticeWindowTitle('F09', { count: 2 })).toBe('2 Vaults Were Deleted')
    expect(fillPapelizWorkspaceNoticeWindowTitle('F10', { failed: 1, count: 3 })).toBe('Couldn’t Delete 1 of 3 Vaults')
  })

  it('says why a failure happened in one sentence, and the steps that fix it', () => {
    const diskFullReason = readPapelizWorkspaceNoticeFailureReason(new DOMException('The quota has been exceeded.', 'QuotaExceededError'))
    expect(diskFullReason).toMatchObject({ noticeFailureCode: 'Disk Full', issueFailureCode: 'disk-full', issueFailureMessage: 'QuotaExceededError: The quota has been exceeded.' })
    expect(describePapelizNoteSaveFailedNotice('Welcome', diskFullReason)).toEqual({
      workspaceNoticeTone: 'error',
      workspaceNoticeWords: 'Couldn’t save “Welcome” because the disk is full.',
      issueWindowTitle: 'Couldn’t Save Your Note',
      issueWindowLine: 'Your changes are still open in the editor.',
      issueFixSteps: ['Free up space on the disk.', 'Press Try Again.'],
    })
    expect(describePapelizNoteCreateFailedNotice(diskFullReason).issueFixSteps).toEqual(['Free up space on the disk.', 'Create the note again.'])
  })

  it('puts copying the changes first where a failed save could lose them', () => {
    const noPermissionReason = readPapelizWorkspaceNoticeFailureReason(new PapelizVaultOperationError('No Permission'))
    expect(describePapelizNoteSaveFailedNotice('Welcome', noPermissionReason).issueFixSteps[0]).toBe('Copy your changes somewhere safe.')
  })

  it('names a taken name in the notice and its window', () => {
    const nameTakenReason = readPapelizWorkspaceNoticeFailureReason('Name Taken', { failedEntryName: 'Ideas', failedEntryKind: 'note' })
    expect(nameTakenReason.issueFailureCode).toBe('name-taken')
    expect(describePapelizNoteRenameFailedNotice('Welcome', 'Ideas', nameTakenReason, 'note')).toMatchObject({
      workspaceNoticeWords: 'Couldn’t rename “Welcome” because “Ideas” is already in use.',
      issueFixSteps: ['Pick another name, or rename the other “Ideas” first.'],
    })
    expect(describePapelizNoteMoveFailedNotice('Welcome', 'Projects', nameTakenReason, 'note').workspaceNoticeWords).toBe(
      'Couldn’t move “Welcome” because “Projects” already contains a note with that name.',
    )
  })

  it('keeps the failure’s own sentence when it has no short reason', () => {
    const refusedReason = readPapelizWorkspaceNoticeFailureReasonFromSentence('The folder was renamed in another app.')
    expect(describePapelizNoteMoveFailedNotice('Welcome', null, refusedReason, 'note').workspaceNoticeWords).toBe('Couldn’t move “Welcome”. The folder was renamed in another app.')
    const limitReason = readPapelizSyncNoticeFailureReason('limit-reached', 'Too many requests.')
    expect(describePapelizSyncTurnOnFailedNotice('Field Notes', limitReason, 'Sync is busy. Try again in a minute.').workspaceNoticeWords).toBe(
      'Couldn’t enable Sync for “Field Notes”. Sync is busy. Try again in a minute.',
    )
    const offlineReason = readPapelizSyncNoticeFailureReason('offline', 'Failed to fetch')
    expect(describePapelizSyncTurnOnFailedNotice('Field Notes', offlineReason, '').workspaceNoticeWords).toBe('Couldn’t enable Sync for “Field Notes” because you’re offline.')
  })

  it('says what a folder is, in a title written for a note', () => {
    expect(describePapelizNoteTrashedNotice('Projects', 'folder').issueWindowTitle).toBe('Your Folder Was Moved to the Trash')
    expect(describePapelizNoteTrashedNotice('Inbox', 'note').workspaceNoticeWords).toBe('Moved “Inbox” to the trash. You can restore it from there.')
  })

  it('words S09 plainly, one note or several', () => {
    expect(describePapelizSyncNoteConflictsNotice(3)).toMatchObject({
      workspaceNoticeTone: 'warning',
      workspaceNoticeWords: '3 notes were changed in the same places on two devices and need your review.',
      issueWindowTitle: 'Multiple Notes Need Review',
      issueWindowLine: 'The same lines were changed on two devices in these 3 notes, so your vault saved both versions of each for you to review.',
      issueFixSteps: ['Select Review.', 'Choose which version to keep for each note.'],
      issueFixStepsHeading: 'How to Resolve',
    })
    expect(describePapelizSyncNoteConflictsNotice(1)).toMatchObject({
      workspaceNoticeWords: '1 note was changed in the same place on two devices and needs your review.',
      issueWindowTitle: 'Note Needs Review',
      issueWindowLine: 'The same lines were changed on two devices, so your vault saved both versions for you to review.',
    })
  })

  it('heads the steps by tone and count', () => {
    expect(describePapelizWorkspaceNoticeFixHeading('error', 2)).toBe('Try These Fixes')
    expect(describePapelizWorkspaceNoticeFixHeading('error', 1)).toBe('Try This Fix')
    expect(describePapelizWorkspaceNoticeFixHeading('warning', 2)).toBe('Try These Steps')
    expect(describePapelizWorkspaceNoticeFixHeading('warning', 1)).toBe('Try This Step')
  })

  it('titles a notice the catalogue doesn’t word yet by its first sentence, up to its reason', () => {
    expect(describePapelizUncataloguedWorkspaceNotice('error', 'Couldn’t save the chat. The disk is full.').issueWindowTitle).toBe('Couldn’t save the chat')
    expect(describePapelizUncataloguedWorkspaceNotice('success', 'Created “Plan”.').issueWindowTitle).toBe('Created “Plan”')
  })

  it('names two deleted vaults, and counts more', () => {
    const browserVault = (deletedVaultName: string) => ({ deletedVaultName, deletedVaultPlace: 'browser' as const })
    expect(describePapelizVaultsDeletedNotice([browserVault('Drafts'), browserVault('Scratch')]).workspaceNoticeWords).toBe('Deleted “Drafts” and “Scratch” successfully.')
    expect(describePapelizVaultsDeletedNotice([browserVault('A'), browserVault('B'), browserVault('C')])).toMatchObject({
      workspaceNoticeWords: 'Deleted 3 vaults successfully.',
      issueWindowTitle: '3 Vaults Were Deleted',
      issueWindowLine: '“A”, “B” and “C” were deleted from this browser.',
    })
  })

  it('says where a deleted vault went from: the disk for a folder, this browser for a browser vault', () => {
    expect(describePapelizVaultDeletedNotice({ deletedVaultName: 'Old drafts', deletedVaultPlace: 'disk' })).toMatchObject({
      workspaceNoticeWords: 'Deleted “Old drafts” successfully.',
      issueWindowLine: '“Old drafts” and its notes were deleted from your disk.',
    })
    expect(describePapelizVaultDeletedNotice({ deletedVaultName: 'Trip 2025', deletedVaultPlace: 'browser' }).issueWindowLine).toBe(
      '“Trip 2025” and its notes were deleted from this browser.',
    )
    expect(
      describePapelizVaultsDeletedNotice([
        { deletedVaultName: 'Old drafts', deletedVaultPlace: 'disk' },
        { deletedVaultName: 'Trip 2025', deletedVaultPlace: 'browser' },
      ]).issueWindowLine,
    ).toBe('“Old drafts” and “Trip 2025” were deleted from your disk and this browser.')
  })

  it('starts a partly failed Delete All with what was deleted, then names the vault still in Hidden Vaults', () => {
    expect(describePapelizVaultsDeleteFailedNotice(2, ['Class notes'], 'The folder is in use.')).toMatchObject({
      workspaceNoticeWords: 'Deleted 2 of 3 vaults. “Class notes” couldn’t be deleted and is still in Hidden Vaults.',
      issueWindowTitle: 'Couldn’t Delete 1 of 3 Vaults',
      issueFixSteps: ['Delete it again from Hidden Vaults.'],
    })
    expect(describePapelizVaultsDeleteFailedNotice(1, ['A', 'B'], '').workspaceNoticeWords).toBe(
      'Deleted 1 of 3 vaults. 2 couldn’t be deleted and are still in Hidden Vaults.',
    )
    expect(describePapelizVaultsDeleteFailedNotice(0, ['A', 'B'], '').workspaceNoticeWords).toBe('None of the 2 vaults could be deleted. They’re still in Hidden Vaults.')
  })
})
