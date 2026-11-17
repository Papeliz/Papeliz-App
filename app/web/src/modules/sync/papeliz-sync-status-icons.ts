import { Ban, CirclePause, CloudCheck, CloudOff, CloudUpload, FileQuestionMark, Lock, RefreshCw, TriangleAlert, type LucideIcon } from 'lucide-react'
import type { PapelizSyncStatusIconKind } from './papeliz-sync-screen-words'

// The icon for each sync state, in the status bar and on the Sync page.
export const papelizSyncStatusIcons: Record<PapelizSyncStatusIconKind, LucideIcon> = {
  synced: CloudCheck,
  syncing: RefreshCw,
  offline: CloudOff,
  // Changes saved here that go up soon, or when Sync Now is pressed.
  waiting: CloudUpload,
  attention: TriangleAlert,
  'files-missing': FileQuestionMark,
  paused: CirclePause,
  locked: Lock,
  // The account was closed: nothing syncs here any more.
  closed: Ban,
}
