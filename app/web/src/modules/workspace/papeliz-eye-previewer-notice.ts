import { startPapelizWorkspaceIssueLog } from './papeliz-workspace-issue-log-store'
import { describePapelizPreviewOnlyNotice } from './papeliz-workspace-notice-catalogue'
import { usePapelizWorkspaceStore } from './papeliz-workspace-store'

// The notice a press in a held preview state shows instead of doing what it would (development builds only): nothing
// is changed, sent or saved. Screens that a preview can reach call it from their own guard.
export function showPapelizEyePreviewerPreviewOnlyNotice(previewOnlyMessage?: string): void {
  const previewOnlyIssueLog = startPapelizWorkspaceIssueLog('templates')
  previewOnlyIssueLog.addIssueStep('Asked for a change in a preview')
  previewOnlyIssueLog.addIssueStep('Changes are off in a preview', 'warn')
  usePapelizWorkspaceStore.getState().showWorkspaceIssueNotice(describePapelizPreviewOnlyNotice(previewOnlyMessage), previewOnlyIssueLog)
}
