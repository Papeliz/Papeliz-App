import { describe, expect, it, vi } from 'vitest'
import { PapelizVaultOperationError } from '../vault/papeliz-vault-adapter'
import { describePapelizNoteSaveFailure } from './papeliz-note-save-failure-words'
import { readPapelizRememberEndToEndVaultLine } from './papeliz-vault-encryption-parts'
import { papelizBrowserStandardVaultReadableLine } from './papeliz-vault-encryption-screen-words'
import {
  describePapelizBackupReminderNotice,
  describePapelizBackupSavedNotice,
  describePapelizBrowserStorageFullSaveNotice,
  describePapelizNoteSaveFailedNotice,
  describePapelizVaultDeletedNotice,
  describePapelizVaultsDeletedNotice,
  readPapelizWorkspaceNoticeFailureReason,
} from './papeliz-workspace-notice-catalogue'

// This file runs as Papeliz for Android and iOS does: a vault there is kept in App Storage, inside the app on the
// phone, so the notices, a save's words and the encryption lines name App Storage or this phone, never a browser. The
// web build's words stay checked in papeliz-workspace-notice-catalogue.test.ts and the workspace's other tests.
vi.mock('virtual:papeliz-mobile-platform-availability', () => ({ isPapelizMobileApp: true }))

const papelizBrowserWordPattern = /browser/i

function joinPapelizNoticeWords(noticeContent: { workspaceNoticeWords: string; issueWindowTitle: string; issueWindowLine: string | null; issueFixSteps: string[] }) {
  return [noticeContent.workspaceNoticeWords, noticeContent.issueWindowTitle, noticeContent.issueWindowLine ?? '', ...noticeContent.issueFixSteps].join('\n')
}

describe('the workspace’s notices in the phone app', () => {
  it('says App Storage is full when a save can’t be kept', () => {
    expect(describePapelizBrowserStorageFullSaveNotice()).toMatchObject({
      workspaceNoticeWords: 'Couldn’t save your changes because App Storage is full.',
      issueWindowLine: 'This vault is kept in App Storage on this phone, and its storage is full.',
    })
    const storageFullReason = readPapelizWorkspaceNoticeFailureReason(new PapelizVaultOperationError('Browser Storage Full'))
    expect(describePapelizNoteSaveFailedNotice('Welcome', storageFullReason).workspaceNoticeWords).toBe('Couldn’t save “Welcome” because App Storage is full.')
    const notEnoughStorageReason = readPapelizWorkspaceNoticeFailureReason(new PapelizVaultOperationError('Not Enough Browser Storage'))
    expect(notEnoughStorageReason.noticeReasonClause).toBe('App Storage is full')
  })

  it('says a vault gone or storage off in App Storage’s words', () => {
    expect(readPapelizWorkspaceNoticeFailureReason(new PapelizVaultOperationError('Vault Not Found')).noticeReasonClause).toBe('it’s no longer in App Storage')
    const storageOffReason = readPapelizWorkspaceNoticeFailureReason(new PapelizVaultOperationError('Storage Off'))
    expect(storageOffReason.noticeReasonClause).toBe('App Storage is turned off')
    expect(storageOffReason.noticeReasonFixStep).toBe('Restart Papeliz.')
  })

  it('says a deleted vault went from App Storage', () => {
    expect(describePapelizVaultDeletedNotice({ deletedVaultName: 'Drafts', deletedVaultPlace: 'browser' }).issueWindowLine).toBe(
      '“Drafts” and its notes were deleted from App Storage.',
    )
    expect(
      describePapelizVaultsDeletedNotice([
        { deletedVaultName: 'A', deletedVaultPlace: 'browser' },
        { deletedVaultName: 'B', deletedVaultPlace: 'browser' },
      ]).issueWindowLine,
    ).toBe('“A” and “B” were deleted from App Storage.')
  })

  it('says a backup is where it was saved, and what a backup keeps', () => {
    expect(describePapelizBackupSavedNotice('Field Notes backup.zip', 'Field Notes').issueWindowLine).toBe(
      'The backup is where you saved it, with every note and attachment in “Field Notes”.',
    )
    expect(describePapelizBackupReminderNotice('Field Notes', 'yesterday').issueWindowLine).toBe(
      'This vault is kept in App Storage on this phone, and a backup keeps a copy of it outside the app.',
    )
  })

  it('has no browser word in those notices', () => {
    const phoneNoticeWords = [
      describePapelizBrowserStorageFullSaveNotice(),
      describePapelizVaultDeletedNotice({ deletedVaultName: 'Drafts', deletedVaultPlace: 'browser' }),
      describePapelizBackupSavedNotice('Field Notes backup.zip', 'Field Notes'),
      describePapelizBackupReminderNotice('Field Notes', null),
      describePapelizNoteSaveFailedNotice('Welcome', readPapelizWorkspaceNoticeFailureReason(new PapelizVaultOperationError('Storage Off'))),
    ].map(joinPapelizNoticeWords)
    for (const phoneNoticeWordsText of phoneNoticeWords) expect(phoneNoticeWordsText).not.toMatch(papelizBrowserWordPattern)
  })
})

describe('a save’s words and the encryption lines in the phone app', () => {
  it('shows App Storage full on the note’s tab', () => {
    expect(describePapelizNoteSaveFailure('Browser Storage Full')).toEqual({
      noteSaveFailureShortReason: 'App Storage full',
      noteSaveFailureAdvice: 'App Storage is full. Delete a vault you no longer need, then try again.',
    })
  })

  it('says what keeping the key and turning Standard mean on this phone', () => {
    expect(readPapelizRememberEndToEndVaultLine()).toBe(
      'Papeliz on this phone then opens it without the passphrase, for anyone who uses the phone. The files stay encrypted to other apps.',
    )
    expect(papelizBrowserStandardVaultReadableLine).toBe('Anything that can read Papeliz’s App Storage will see the notes. The key remembered on this device is dropped.')
  })
})
