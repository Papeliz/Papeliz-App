import type { PapelizSyncDevicePlatform, PapelizSyncNoteClashVersionReading } from './papeliz-sync-engine-contract'
import { describePapelizSyncDay } from './papeliz-sync-screen-words'

// The conflict flow's words: the list of the open vault's notes in conflict, each note's versions, and the notes
// resolved. A name in a line is in curly quotes, which the screens draw as a highlighted name; a row's bold title is
// the file's name alone.

export const papelizSyncNoteConflictFlowWords = {
  conflictFlowTitle: 'Resolve Conflict',
  conflictListLine:
    'Your vault kept changes to different lines automatically, but some lines were changed on multiple devices, so you need to choose which version to keep for each note.',
  reviewButtonLabel: 'Review',
  notNowButtonLabel: 'Not Now',
  keepNewestForAllButtonLabel: 'Keep Newest for All',
  newestChipLabel: 'Newest',
  versionsKeptElsewhereLine: 'Versions you don’t keep will remain available in this note’s Version History.',
  backButtonLabel: 'Back',
  nextButtonLabel: 'Next',
  keepButtonLabel: 'Keep',
  versionsReadingWords: 'Reading the versions…',
  resolvedTitle: 'Note Conflicts Resolved',
  resolvedLine: 'Each note now uses your selected version, while the other versions remain available in Version History.',
  versionHistoryButtonLabel: 'Version History',
  doneButtonLabel: 'Done',
} as const

// "Changed on 3 devices · Newest on Phone, 5 min ago", under a note's name in the list.
export function describePapelizSyncNoteConflictListRow(syncNoteClashVersions: readonly PapelizSyncNoteClashVersionReading[], currentTime: number): string {
  const newestVersion = syncNoteClashVersions.reduce<PapelizSyncNoteClashVersionReading | null>(
    (newestSoFar, noteClashVersion) => (newestSoFar === null || noteClashVersion.syncNoteClashVersionMadeAt > newestSoFar.syncNoteClashVersionMadeAt ? noteClashVersion : newestSoFar),
    null,
  )
  const changedWords = `Changed on ${syncNoteClashVersions.length.toLocaleString('en-US')} devices`
  if (newestVersion === null) return changedWords
  return `${changedWords} · Newest on ${namePapelizSyncNoteClashVersionDevice(newestVersion)}, ${describePapelizSyncNoteConflictTime(newestVersion.syncNoteClashVersionMadeAt, currentTime)}`
}

// The conflict flow's own short time words, as its final wording has them: "just now", "5 min ago", "1 hr ago",
// "yesterday", then the day ("Nov 20"). The rest of the app keeps its longer clock words.
export function describePapelizSyncNoteConflictTime(syncTime: number, currentTime: number): string {
  const elapsedMilliseconds = Math.max(0, currentTime - syncTime)
  if (elapsedMilliseconds < 60_000) return 'just now'
  const elapsedMinutes = Math.floor(elapsedMilliseconds / 60_000)
  if (elapsedMinutes < 60) return `${elapsedMinutes.toLocaleString('en-US')} min ago`
  const elapsedHours = Math.floor(elapsedMinutes / 60)
  if (elapsedHours < 24 && new Date(syncTime).toDateString() === new Date(currentTime).toDateString()) return `${elapsedHours.toLocaleString('en-US')} hr ago`
  const yesterdayAtThisTime = new Date(currentTime)
  yesterdayAtThisTime.setDate(yesterdayAtThisTime.getDate() - 1)
  if (new Date(syncTime).toDateString() === yesterdayAtThisTime.toDateString()) return 'yesterday'
  return describePapelizSyncDay(syncTime, currentTime)
}

// The same at the start of a Version History row: "Now" for a version from the last minute, "Yesterday" capitalized.
export function describePapelizSyncNoteVersionRowTime(syncNoteVersionSavedAt: number, currentTime: number): string {
  if (Math.max(0, currentTime - syncNoteVersionSavedAt) < 60_000) return 'Now'
  const conflictTimeWords = describePapelizSyncNoteConflictTime(syncNoteVersionSavedAt, currentTime)
  return conflictTimeWords === 'yesterday' ? 'Yesterday' : conflictTimeWords
}

// One note's line: its name, how many devices changed it, and what to do.
export function describePapelizSyncNoteConflictNoteLine(vaultNoteFileName: string, syncNoteClashVersionCount: number): string {
  return `“${vaultNoteFileName}” was changed on ${syncNoteClashVersionCount.toLocaleString('en-US')} devices, and your vault kept changes to different lines, so choose which version to keep where the same lines were changed.`
}

// "2 of 3", beside the title.
export function describePapelizSyncNoteConflictCounter(noteNumber: number, noteCount: number): string {
  return `${noteNumber.toLocaleString('en-US')} of ${noteCount.toLocaleString('en-US')}`
}

// Where a version differs: "Line 4: Launch the beta next month.", or "Line 4: Removed" when it took the lines out.
export function describePapelizSyncNoteConflictPlace(syncNoteClashPlaceLineNumber: number, syncNoteClashPlaceLineText: string | null): string {
  return `Line ${syncNoteClashPlaceLineNumber.toLocaleString('en-US')}: ${syncNoteClashPlaceLineText === null ? 'Removed' : syncNoteClashPlaceLineText}`
}

export function describePapelizSyncNoteConflictMorePlaces(syncNoteClashMorePlaceCount: number): string {
  return syncNoteClashMorePlaceCount === 1 ? '1 more place' : `${syncNoteClashMorePlaceCount.toLocaleString('en-US')} more places`
}

// Each kind of device's name for a device that has none of its own, as the account page names it. Papeliz can't tell a
// tablet from a phone.
const papelizSyncNoteConflictDeviceKindNames: Record<PapelizSyncDevicePlatform, string> = {
  web: 'Browser',
  desktop: 'Computer',
  mobile: 'Phone or tablet',
}

export const papelizSyncThisDeviceName = 'This Device'
export const papelizSyncRemovedDeviceName = 'Another Device'

// This device is "This Device"; another is its own name, its kind when it has none, or "Another Device" when it is no
// longer on the account.
export function namePapelizSyncNoteClashVersionDevice(noteClashVersion: PapelizSyncNoteClashVersionReading): string {
  if (noteClashVersion.isSyncNoteClashVersionFromThisDevice) return papelizSyncThisDeviceName
  if (noteClashVersion.syncNoteClashVersionDeviceName !== null) return noteClashVersion.syncNoteClashVersionDeviceName
  const devicePlatform = noteClashVersion.syncNoteClashVersionDevicePlatform
  return devicePlatform !== null && Object.hasOwn(papelizSyncNoteConflictDeviceKindNames, devicePlatform)
    ? papelizSyncNoteConflictDeviceKindNames[devicePlatform]
    : papelizSyncRemovedDeviceName
}
