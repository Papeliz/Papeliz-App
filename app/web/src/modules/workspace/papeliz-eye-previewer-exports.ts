import type { PapelizDeviceLogPreviewRead } from '../device-log/papeliz-device-log-preview-store'
import { describePapelizExportErrorSentence } from './papeliz-export-file-save'
import type { PapelizTopbarExportPanelPreview } from './papeliz-topbar-export-panel-preview-store'
import { PapelizVaultOperationError } from '../vault/papeliz-vault-adapter'

// The eye previewer's Exports section (development builds only, papeliz-workspace-eye-previewer.ts): the Export panel
// under its button in each of its looks, an export's run and results, and the Device Log window. Nothing is built, saved
// or downloaded, and this device's own log isn't read.

export type PapelizEyePreviewerExportLook =
  | 'one-note'
  | 'no-notes'
  | 'every-note'
  | 'several-notes'
  | 'search'
  | 'search-no-match'
  | 'empty-vault'
  | 'pdf'
  | 'html'
  | 'template'
  | 'paper-settings'
  | 'custom-paper'
  | 'html-settings'
  | 'template-settings'
  | 'exporting-one'
  | 'exporting-several'
  | 'fonts-question'
  | 'downloaded'
  | 'saved'
  | 'saved-with-notices'
  | 'cancelled'
  | 'failed'

type PapelizEyePreviewerExportPagePreview = PapelizTopbarExportPanelPreview['exportPagePreview']

const papelizEyePreviewerOneNoteExportPagePreview: PapelizEyePreviewerExportPagePreview = {
  firstTickedExportNotes: 'open-note',
  firstExportNoteSearchText: '',
  firstChosenExportFormat: 'word',
  firstOpenedExportFormatSettings: null,
  firstExportCustomPaper: null,
  firstExportRunState: { exportRunKind: 'idle' },
  firstComputerFontsQuestionNoteName: null,
}

// The words the Word export gives when a note's pictures or diagrams couldn't be put in.
const papelizEyePreviewerExportNotices = [
  'Couldn’t load 2 pictures from the web for “Garden plan”; they show as their address.',
  'Couldn’t read “seed-tray.jpg” for “Garden plan”; it shows as a line.',
  'Couldn’t draw a diagram in “Writing in MD View”; it shows as its source.',
  'Couldn’t load a picture from the web for “Reading list”; it shows as its address.',
  'Couldn’t draw 2 diagrams in “Callouts”; they show as their source.',
]

export function describePapelizEyePreviewerExportPagePreview(exportLook: PapelizEyePreviewerExportLook): PapelizEyePreviewerExportPagePreview {
  const oneNote = papelizEyePreviewerOneNoteExportPagePreview
  switch (exportLook) {
    case 'one-note':
    case 'empty-vault':
      return oneNote
    case 'no-notes':
      return { ...oneNote, firstTickedExportNotes: 'none' }
    case 'every-note':
      return { ...oneNote, firstTickedExportNotes: 'every' }
    case 'several-notes':
      return { ...oneNote, firstTickedExportNotes: 'three' }
    case 'search':
      return { ...oneNote, firstExportNoteSearchText: 'garden' }
    case 'search-no-match':
      return { ...oneNote, firstExportNoteSearchText: 'Taxes' }
    case 'pdf':
      return { ...oneNote, firstChosenExportFormat: 'pdf' }
    case 'html':
      return { ...oneNote, firstChosenExportFormat: 'html' }
    case 'template':
      return { ...oneNote, firstTickedExportNotes: 'three', firstChosenExportFormat: 'template' }
    case 'paper-settings':
      return { ...oneNote, firstOpenedExportFormatSettings: 'word' }
    // A width too narrow for a page: the range line turns red and Export is off.
    case 'custom-paper':
      return { ...oneNote, firstOpenedExportFormatSettings: 'word', firstExportCustomPaper: { customPaperWidthText: '2', customPaperHeightText: '11', customPaperUnit: 'in' } }
    case 'html-settings':
      return { ...oneNote, firstChosenExportFormat: 'html', firstOpenedExportFormatSettings: 'html' }
    case 'template-settings':
      return { ...oneNote, firstTickedExportNotes: 'three', firstChosenExportFormat: 'template', firstOpenedExportFormatSettings: 'template' }
    case 'exporting-one':
      return { ...oneNote, firstExportRunState: { exportRunKind: 'running', exportedNoteCount: 0, exportNoteCount: 1 } }
    case 'exporting-several':
      return { ...oneNote, firstTickedExportNotes: 'every', firstExportRunState: { exportRunKind: 'running', exportedNoteCount: 3, exportNoteCount: 9 } }
    case 'fonts-question':
      return {
        ...oneNote,
        firstChosenExportFormat: 'pdf',
        firstExportRunState: { exportRunKind: 'running', exportedNoteCount: 0, exportNoteCount: 1 },
        firstComputerFontsQuestionNoteName: 'Garden plan',
      }
    case 'downloaded':
      return { ...oneNote, firstExportRunState: { exportRunKind: 'saved', savedExportFileName: 'Garden plan.docx', exportFileSaveOutcome: 'downloaded', exportNotices: [] } }
    case 'saved':
      return { ...oneNote, firstExportRunState: { exportRunKind: 'saved', savedExportFileName: 'Garden plan.docx', exportFileSaveOutcome: 'saved-to-chosen-file', exportNotices: [] } }
    case 'saved-with-notices':
      return {
        ...oneNote,
        firstTickedExportNotes: 'every',
        firstExportRunState: { exportRunKind: 'saved', savedExportFileName: 'Preview vault.zip', exportFileSaveOutcome: 'saved-to-chosen-file', exportNotices: papelizEyePreviewerExportNotices },
      }
    case 'cancelled':
      return { ...oneNote, firstExportRunState: { exportRunKind: 'cancelled' } }
    // The words an export uses when a note goes while it is exported.
    case 'failed':
      return { ...oneNote, firstExportRunState: { exportRunKind: 'failed', exportFailureMessage: describePapelizExportErrorSentence(new PapelizVaultOperationError('File Not Found')) } }
  }
}

export type PapelizEyePreviewerDeviceLogLook = 'lines' | 'reading' | 'empty' | 'unreadable'

// A few lines as this device's log keeps them: a time in UTC, a kind and its words, oldest first.
const papelizEyePreviewerDeviceLogText = [
  "2026-11-25T08:14:03.512Z unclean-stop Papeliz in this browser didn't close cleanly. Last seen running 2026-11-25T07:58:40.120Z.",
  "2026-11-25T08:14:05.004Z leftover-save-used Vault “Preview vault”, Projects/Garden plan.md: the newer typing a stopped save kept was used; the note as it was went to the vault's trash as “Garden plan.md”, and its saving file as “Garden plan.md.papeliz-saving”.",
  '2026-11-26T19:42:11.230Z save-failed Vault “Preview vault”, Inbox.md: File In Use',
].join('\n')

export function describePapelizEyePreviewerDeviceLogRead(deviceLogLook: PapelizEyePreviewerDeviceLogLook): PapelizDeviceLogPreviewRead {
  switch (deviceLogLook) {
    case 'lines':
      return { deviceLogPreviewReadKind: 'read', deviceLogPreviewText: papelizEyePreviewerDeviceLogText }
    case 'reading':
      return { deviceLogPreviewReadKind: 'reading' }
    case 'empty':
      return { deviceLogPreviewReadKind: 'read', deviceLogPreviewText: '' }
    case 'unreadable':
      return { deviceLogPreviewReadKind: 'unreadable' }
  }
}
