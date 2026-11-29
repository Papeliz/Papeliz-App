import { describePapelizFolderAccessOffReason } from '../vault/papeliz-folder-access-support'
import { describePapelizFailureCodeMessage } from '../vault/papeliz-failure-code-words'
import { startPapelizWorkspaceIssueLog, type PapelizWorkspaceIssueLogSource } from './papeliz-workspace-issue-log-store'
import {
  addPapelizWorkspaceNoticeFailureToIssueLog,
  describePapelizBackupFailedNotice,
  describePapelizBackupSavedNotice,
  describePapelizBrowserStorageOffNotice,
  describePapelizFilesImportedNotice,
  describePapelizFolderCreateFailedNotice,
  describePapelizFolderOpenFailedNotice,
  describePapelizImportFailedNotice,
  describePapelizNoFilesToImportNotice,
  describePapelizNoFolderOpenedNotice,
  describePapelizNoteCloseFailedNotice,
  describePapelizNoteCopyFailedNotice,
  describePapelizNoteCreateFailedNotice,
  describePapelizNoteMoveFailedNotice,
  describePapelizNoteOpenFailedNotice,
  describePapelizNotePasteFailedNotice,
  describePapelizNoteRestoreFailedNotice,
  describePapelizNotesLoadFailedNotice,
  describePapelizNoteTabClosedElsewhereNotice,
  describePapelizNoteTrashFailedNotice,
  describePapelizSingleFileOpenFailedNotice,
  describePapelizSyncBothVersionsKeptNotice,
  describePapelizSyncEditKeptOverDeleteNotice,
  describePapelizSyncFileTooLargeNotice,
  describePapelizSyncMovedToTrashElsewhereNotice,
  describePapelizSyncTurnOnFailedNotice,
  describePapelizSyncVaultDownloadedNotice,
  describePapelizSyncVaultRemovedNotice,
  describePapelizSyncVaultRemoveFailedNotice,
  describePapelizSyncVaultUnlockedNotice,
  describePapelizTemplateImportedNotice,
  describePapelizVaultOpenedAsItIsNotice,
  describePapelizVaultOpenFailedNotice,
  describePapelizVaultRenameFailedNotice,
  readPapelizWorkspaceNoticeFailureReason,
  type PapelizWorkspaceNoticeContent,
} from './papeliz-workspace-notice-catalogue'
import { usePapelizWorkspaceStore } from './papeliz-workspace-store'

// The eye previewer's notices in the catalogue's own words (development builds only, papeliz-workspace-eye-previewer.ts):
// each look shows the notice the app shows for that outcome, with a short issue log behind More Info, as if the action had
// run on the made-up vault. Nothing runs; only the notice shows.

export type PapelizEyePreviewerNoticeLook =
  | 'note-create-failed'
  | 'note-open-failed'
  | 'note-link-missing'
  | 'note-copy-failed'
  | 'note-paste-failed'
  | 'note-move-failed'
  | 'note-trash-failed'
  | 'note-restore-failed'
  | 'note-close-failed'
  | 'note-tab-closed-elsewhere'
  | 'notes-load-failed'
  | 'folder-create-failed'
  | 'files-imported'
  | 'files-imported-some-skipped'
  | 'no-files-to-import'
  | 'import-failed'
  | 'template-imported'
  | 'three-at-once'
  | 'show-in-folder-failed'
  | 'copy-added-to-vault'
  | 'no-folder-picked'
  | 'folder-window-failed'
  | 'vault-open-failed'
  | 'browser-storage-off'
  | 'backup-saved'
  | 'backup-failed'
  | 'vault-rename-failed'
  | 'vault-opened-as-it-is'
  | 'single-file-open-failed'
  | 'sync-vault-downloaded'
  | 'sync-turn-on-failed'
  | 'sync-both-versions-kept'
  | 'sync-edit-kept-over-delete'
  | 'sync-moved-to-trash-elsewhere'
  | 'sync-file-too-large'
  | 'sync-vault-removed'
  | 'sync-vault-remove-failed'
  | 'sync-vault-unlocked'

// The made-up vault the notices name, and Sync's words when it can't be reached.
const papelizEyePreviewerNoticeVaultName = 'Field Notes'
const papelizEyePreviewerSyncOfflineWords = 'Papeliz Sync couldn’t be reached. Check your connection, then try again.'

// The notice and its log's steps: what was asked, then the step that failed with its reason, if one did.
interface PapelizEyePreviewerNotice {
  noticeContent: PapelizWorkspaceNoticeContent
  issueLogSource: PapelizWorkspaceIssueLogSource
  issueLogSteps: string[]
  failedStep: { failedStepNoun: string; failureCode: string } | null
}

// The looks shown through the catalogue (the other two use the app's own uncatalogued words).
type PapelizEyePreviewerCataloguedNoticeLook = Exclude<PapelizEyePreviewerNoticeLook, 'show-in-folder-failed' | 'copy-added-to-vault'>

function describePreviewNotice(noticeLook: PapelizEyePreviewerCataloguedNoticeLook): PapelizEyePreviewerNotice {
  const failedWith = (failureCode: string, failureContext?: Parameters<typeof readPapelizWorkspaceNoticeFailureReason>[1]) =>
    readPapelizWorkspaceNoticeFailureReason(failureCode, failureContext)
  const noteNotice = (noticeContent: PapelizWorkspaceNoticeContent, issueLogStep: string, failedStepNoun: string, failureCode: string): PapelizEyePreviewerNotice => ({
    noticeContent,
    issueLogSource: 'notes',
    issueLogSteps: [issueLogStep],
    failedStep: { failedStepNoun, failureCode },
  })
  switch (noticeLook) {
    case 'note-create-failed':
      return noteNotice(describePapelizNoteCreateFailedNotice(failedWith('No Permission')), 'Making “Untitled.md” in Projects', 'write', 'No Permission')
    case 'note-open-failed':
      return noteNotice(describePapelizNoteOpenFailedNotice('Reading list', failedWith('File In Use')), 'Opening “Reading list”', 'read', 'File In Use')
    // A link to a note that isn't in the vault any more.
    case 'note-link-missing':
      return noteNotice(describePapelizNoteOpenFailedNotice('Seed order', failedWith('Note Not Found')), 'Following a link to “Seed order”', 'read', 'Note Not Found')
    case 'note-copy-failed':
      return noteNotice(describePapelizNoteCopyFailedNotice('Garden plan', failedWith('Disk Full'), 'note'), 'Copying “Garden plan”', 'write', 'Disk Full')
    case 'note-paste-failed':
      return noteNotice(
        describePapelizNotePasteFailedNotice('Garden plan', failedWith('Name Taken', { failedEntryName: 'Garden plan.md', failedEntryKind: 'note' }), 'note'),
        'Pasting “Garden plan” into Projects',
        'write',
        'Name Taken',
      )
    case 'note-move-failed':
      return noteNotice(
        describePapelizNoteMoveFailedNotice('Inbox', 'Projects', failedWith('Name Taken', { failedEntryName: 'Inbox.md', failedEntryKind: 'note' }), 'note'),
        'Moving “Inbox” into Projects',
        'move',
        'Name Taken',
      )
    case 'note-trash-failed':
      return noteNotice(describePapelizNoteTrashFailedNotice('Inbox', failedWith('File In Use'), 'note'), 'Moving “Inbox” to the trash', 'move', 'File In Use')
    case 'note-restore-failed':
      return noteNotice(describePapelizNoteRestoreFailedNotice('Old ideas', failedWith('File Not Found'), 'note'), 'Restoring “Old ideas” from the trash', 'move', 'File Not Found')
    case 'note-close-failed':
      return noteNotice(describePapelizNoteCloseFailedNotice('Garden plan', failedWith('No Permission')), 'Saving “Garden plan” before closing it', 'write', 'No Permission')
    case 'note-tab-closed-elsewhere':
      return { noticeContent: describePapelizNoteTabClosedElsewhereNotice('Reading list', 'Reading list.md'), issueLogSource: 'notes', issueLogSteps: ['“Reading list.md” was gone from the folder'], failedStep: null }
    case 'notes-load-failed':
      return noteNotice(describePapelizNotesLoadFailedNotice(failedWith('No Permission')), 'Listing the vault’s notes', 'read', 'No Permission')
    case 'folder-create-failed':
      return noteNotice(
        describePapelizFolderCreateFailedNotice('Projects', failedWith('Name Taken', { failedEntryName: 'Projects', failedEntryKind: 'folder' })),
        'Making the folder “Projects”',
        'write',
        'Name Taken',
      )
    case 'files-imported':
      return { noticeContent: describePapelizFilesImportedNotice(14, 'Recipes', 0), issueLogSource: 'files', issueLogSteps: ['Imported 14 files into Recipes'], failedStep: null }
    case 'files-imported-some-skipped':
      return { noticeContent: describePapelizFilesImportedNotice(12, 'Recipes', 2), issueLogSource: 'files', issueLogSteps: ['Imported 12 files into Recipes', 'Skipped 2 files'], failedStep: null }
    case 'no-files-to-import':
      return { noticeContent: describePapelizNoFilesToImportNotice('Recipes.zip'), issueLogSource: 'files', issueLogSteps: ['Read “Recipes.zip”: no files to import'], failedStep: null }
    case 'import-failed':
      return {
        noticeContent: describePapelizImportFailedNotice('Recipes.zip', failedWith('Zip Too Large')),
        issueLogSource: 'files',
        issueLogSteps: ['Importing “Recipes.zip”'],
        failedStep: { failedStepNoun: 'read', failureCode: 'Zip Too Large' },
      }
    case 'template-imported':
      return { noticeContent: describePapelizTemplateImportedNotice('Project Starter'), issueLogSource: 'templates', issueLogSteps: ['Imported the template into Project Starter'], failedStep: null }
    // The first of three; the other two are shown with it (showPapelizEyePreviewerNotice).
    case 'three-at-once':
      return describePreviewNotice('note-copy-failed')
    case 'no-folder-picked':
      return { noticeContent: describePapelizNoFolderOpenedNotice(), issueLogSource: 'vaults', issueLogSteps: ['The folder window closed with no folder picked'], failedStep: null }
    case 'folder-window-failed':
      return {
        noticeContent: describePapelizFolderOpenFailedNotice(describePapelizFolderAccessOffReason('chooser-unavailable')),
        issueLogSource: 'vaults',
        issueLogSteps: ['Opening the folder window'],
        failedStep: null,
      }
    case 'vault-open-failed':
      return {
        noticeContent: describePapelizVaultOpenFailedNotice(describePapelizFailureCodeMessage('Couldn’t open “Field Notes”', 'Folder Not Found')),
        issueLogSource: 'vaults',
        issueLogSteps: ['Opening “Field Notes”'],
        failedStep: null,
      }
    case 'browser-storage-off':
      return {
        noticeContent: describePapelizBrowserStorageOffNotice(describePapelizFailureCodeMessage('Couldn’t make the vault', 'Storage Off')),
        issueLogSource: 'vaults',
        issueLogSteps: ['Making a vault in this browser'],
        failedStep: null,
      }
    case 'backup-saved':
      return { noticeContent: describePapelizBackupSavedNotice('Field Notes 2026-11-28.zip', 'Field Notes'), issueLogSource: 'backup', issueLogSteps: ['Saved “Field Notes 2026-11-28.zip”'], failedStep: null }
    case 'backup-failed':
      return {
        noticeContent: describePapelizBackupFailedNotice(describePapelizFailureCodeMessage('Couldn’t back up “Field Notes”', 'Not Enough Browser Storage')),
        issueLogSource: 'backup',
        issueLogSteps: ['Packing “Field Notes”'],
        failedStep: null,
      }
    case 'vault-rename-failed':
      return {
        noticeContent: describePapelizVaultRenameFailedNotice('Field Notes', 'Recipes', failedWith('Name Taken', { failedEntryName: 'Recipes', failedEntryKind: 'vault' })),
        issueLogSource: 'vaults',
        issueLogSteps: ['Renaming “Field Notes” to “Recipes”'],
        failedStep: { failedStepNoun: 'rename', failureCode: 'Name Taken' },
      }
    case 'vault-opened-as-it-is':
      return { noticeContent: describePapelizVaultOpenedAsItIsNotice('Field Notes'), issueLogSource: 'vaults', issueLogSteps: ['The folder already held notes, so it opened as it is'], failedStep: null }
    // Sync's own notices, in the words it uses.
    case 'sync-vault-downloaded':
      return { noticeContent: describePapelizSyncVaultDownloadedNotice('Work', false), issueLogSource: 'sync', issueLogSteps: ['Downloaded “Work”'], failedStep: null }
    case 'sync-turn-on-failed':
      return {
        noticeContent: describePapelizSyncTurnOnFailedNotice(papelizEyePreviewerNoticeVaultName, failedWith('Offline'), papelizEyePreviewerSyncOfflineWords),
        issueLogSource: 'sync',
        issueLogSteps: ['Turning on Sync for “Field Notes”'],
        failedStep: null,
      }
    case 'sync-both-versions-kept':
      return { noticeContent: describePapelizSyncBothVersionsKeptNotice('Garden plan.md', 'Garden plan (Work Laptop).md', 'note'), issueLogSource: 'sync', issueLogSteps: ['“Garden plan.md” changed on two devices'], failedStep: null }
    case 'sync-edit-kept-over-delete':
      return { noticeContent: describePapelizSyncEditKeptOverDeleteNotice('Inbox.md', 'note'), issueLogSource: 'sync', issueLogSteps: ['“Inbox.md” was deleted elsewhere after it changed here'], failedStep: null }
    case 'sync-moved-to-trash-elsewhere':
      return { noticeContent: describePapelizSyncMovedToTrashElsewhereNotice('Old ideas.md', 'note'), issueLogSource: 'sync', issueLogSteps: ['“Old ideas.md” went to the trash on another device'], failedStep: null }
    case 'sync-file-too-large':
      return { noticeContent: describePapelizSyncFileTooLargeNotice('Garden video.mp4'), issueLogSource: 'sync', issueLogSteps: ['“Garden video.mp4” is over the size Sync carries'], failedStep: null }
    case 'sync-vault-removed':
      return { noticeContent: describePapelizSyncVaultRemovedNotice('Recipes'), issueLogSource: 'sync', issueLogSteps: ['Removed “Recipes” from Sync'], failedStep: null }
    case 'sync-vault-remove-failed':
      return {
        noticeContent: describePapelizSyncVaultRemoveFailedNotice('Recipes', failedWith('Offline'), papelizEyePreviewerSyncOfflineWords),
        issueLogSource: 'sync',
        issueLogSteps: ['Removing “Recipes” from Sync'],
        failedStep: null,
      }
    case 'sync-vault-unlocked':
      return { noticeContent: describePapelizSyncVaultUnlockedNotice('Research notes'), issueLogSource: 'sync', issueLogSteps: ['Unlocked “Research notes” with its passphrase'], failedStep: null }
    case 'single-file-open-failed':
      return {
        noticeContent: describePapelizSingleFileOpenFailedNotice(describePapelizFailureCodeMessage('Couldn’t open “Recipe.md”', 'File In Use')),
        issueLogSource: 'files',
        issueLogSteps: ['Opening “Recipe.md” on its own'],
        failedStep: null,
      }
  }
}

export function showPapelizEyePreviewerNotice(noticeLook: PapelizEyePreviewerNoticeLook): void {
  const workspaceState = usePapelizWorkspaceStore.getState()
  // The words the app shows with no catalogue entry: Show in Explorer that failed, and a file on its own added to a vault.
  if (noticeLook === 'show-in-folder-failed') {
    workspaceState.showWorkspaceNotice('error', 'Couldn’t show “Garden plan” in its folder.')
    return
  }
  if (noticeLook === 'copy-added-to-vault') {
    workspaceState.showWorkspaceNotice('success', 'A copy is in Field Notes. The original file isn’t changed.')
    return
  }
  const shownNoticeLooks: PapelizEyePreviewerCataloguedNoticeLook[] = noticeLook === 'three-at-once' ? ['files-imported', 'note-tab-closed-elsewhere', 'note-copy-failed'] : [noticeLook]
  for (const shownNoticeLook of shownNoticeLooks) {
    const { noticeContent, issueLogSource, issueLogSteps, failedStep } = describePreviewNotice(shownNoticeLook)
    const previewIssueLog = startPapelizWorkspaceIssueLog(issueLogSource)
    for (const issueLogStep of issueLogSteps) previewIssueLog.addIssueStep(issueLogStep)
    if (failedStep !== null) addPapelizWorkspaceNoticeFailureToIssueLog(previewIssueLog, failedStep.failedStepNoun, readPapelizWorkspaceNoticeFailureReason(failedStep.failureCode))
    workspaceState.showWorkspaceIssueNotice(noticeContent, previewIssueLog)
  }
}
