import { describe, expect, it } from 'vitest'
import type { PapelizSyncNoteClashVersionReading } from './papeliz-sync-engine-contract'
import {
  describePapelizSyncNoteConflictCounter,
  describePapelizSyncNoteConflictListRow,
  describePapelizSyncNoteConflictMorePlaces,
  describePapelizSyncNoteConflictNoteLine,
  describePapelizSyncNoteConflictPlace,
  describePapelizSyncNoteConflictTime,
  describePapelizSyncNoteVersionRowTime,
  namePapelizSyncNoteClashVersionDevice,
} from './papeliz-sync-note-conflict-flow-words'

const testCurrentTime = new Date(2026, 10, 25, 9, 41).getTime()

function makeNoteClashVersion(versionChanges: Partial<PapelizSyncNoteClashVersionReading>): PapelizSyncNoteClashVersionReading {
  return {
    papelizSyncNoteClashVersionId: 'version-a',
    syncNoteClashVersionDeviceName: 'Phone',
    syncNoteClashVersionDevicePlatform: 'mobile',
    isSyncNoteClashVersionFromThisDevice: false,
    syncNoteClashVersionMadeAt: testCurrentTime - 5 * 60_000,
    ...versionChanges,
  }
}

describe('the conflict flow’s words', () => {
  it('names each version’s device: this one, its own name, its kind, or another device', () => {
    expect(namePapelizSyncNoteClashVersionDevice(makeNoteClashVersion({ isSyncNoteClashVersionFromThisDevice: true, syncNoteClashVersionDeviceName: 'Home Laptop' }))).toBe('This Device')
    expect(namePapelizSyncNoteClashVersionDevice(makeNoteClashVersion({}))).toBe('Phone')
    expect(namePapelizSyncNoteClashVersionDevice(makeNoteClashVersion({ syncNoteClashVersionDeviceName: null, syncNoteClashVersionDevicePlatform: 'web' }))).toBe('Browser')
    expect(namePapelizSyncNoteClashVersionDevice(makeNoteClashVersion({ syncNoteClashVersionDeviceName: null, syncNoteClashVersionDevicePlatform: 'desktop' }))).toBe('Computer')
    expect(namePapelizSyncNoteClashVersionDevice(makeNoteClashVersion({ syncNoteClashVersionDeviceName: null, syncNoteClashVersionDevicePlatform: 'mobile' }))).toBe('Phone or tablet')
    expect(namePapelizSyncNoteClashVersionDevice(makeNoteClashVersion({ syncNoteClashVersionDeviceName: null, syncNoteClashVersionDevicePlatform: null }))).toBe('Another Device')
  })

  it('words the list’s rows with the newest version, in the app’s clock words', () => {
    const noteClashVersions = [
      makeNoteClashVersion({}),
      makeNoteClashVersion({ papelizSyncNoteClashVersionId: 'version-b', syncNoteClashVersionDeviceName: 'Work Laptop', syncNoteClashVersionMadeAt: testCurrentTime - 60 * 60_000 }),
    ]
    expect(describePapelizSyncNoteConflictListRow(noteClashVersions, testCurrentTime)).toBe('Changed on 2 devices · Newest on Phone, 5 min ago')
    const yesterdayVersions = [
      makeNoteClashVersion({ syncNoteClashVersionDeviceName: 'Tablet', syncNoteClashVersionMadeAt: testCurrentTime - 24 * 60 * 60_000 }),
      makeNoteClashVersion({ papelizSyncNoteClashVersionId: 'version-b', syncNoteClashVersionMadeAt: testCurrentTime - 30 * 60 * 60_000 }),
    ]
    expect(describePapelizSyncNoteConflictListRow(yesterdayVersions, testCurrentTime)).toBe('Changed on 2 devices · Newest on Tablet, yesterday')
  })

  it('gives times in its own short words, and Version History rows the same with Now', () => {
    expect(describePapelizSyncNoteConflictTime(testCurrentTime - 20_000, testCurrentTime)).toBe('just now')
    expect(describePapelizSyncNoteConflictTime(testCurrentTime - 5 * 60_000, testCurrentTime)).toBe('5 min ago')
    expect(describePapelizSyncNoteConflictTime(testCurrentTime - 60 * 60_000, testCurrentTime)).toBe('1 hr ago')
    expect(describePapelizSyncNoteConflictTime(testCurrentTime - 24 * 60 * 60_000, testCurrentTime)).toBe('yesterday')
    expect(describePapelizSyncNoteConflictTime(new Date(2026, 10, 20, 15, 0).getTime(), testCurrentTime)).toBe('Nov 20')
    expect(describePapelizSyncNoteVersionRowTime(testCurrentTime - 20_000, testCurrentTime)).toBe('Now')
    expect(describePapelizSyncNoteVersionRowTime(testCurrentTime - 20 * 60_000, testCurrentTime)).toBe('20 min ago')
    expect(describePapelizSyncNoteVersionRowTime(testCurrentTime - 24 * 60 * 60_000, testCurrentTime)).toBe('Yesterday')
  })

  it('words a note’s line, its number, and where a version differs', () => {
    expect(describePapelizSyncNoteConflictNoteLine('Welcome.md', 3)).toBe(
      '“Welcome.md” was changed on 3 devices, and your vault kept changes to different lines, so choose which version to keep where the same lines were changed.',
    )
    expect(describePapelizSyncNoteConflictCounter(1, 3)).toBe('1 of 3')
    expect(describePapelizSyncNoteConflictPlace(4, 'Launch the beta next month.')).toBe('Line 4: Launch the beta next month.')
    expect(describePapelizSyncNoteConflictPlace(4, null)).toBe('Line 4: Removed')
    expect(describePapelizSyncNoteConflictMorePlaces(2)).toBe('2 more places')
    expect(describePapelizSyncNoteConflictMorePlaces(1)).toBe('1 more place')
  })
})
