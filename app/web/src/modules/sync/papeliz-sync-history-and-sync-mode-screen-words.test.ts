import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { PapelizSyncVaultHistoryVersionReading } from './papeliz-sync-engine-contract-additions'
import {
  describePapelizSyncNotJustNowFailure,
  describePapelizSyncNoteOldVersionDeleteConfirm,
  describePapelizSyncNoteOldVersionDeletion,
  describePapelizSyncNoteVersionDetail,
  describePapelizSyncVaultHistoryDay,
  describePapelizSyncVaultHistoryDeletion,
  describePapelizSyncVaultHistorySpace,
  describePapelizSyncVaultHistoryVersionDetail,
  describePapelizSyncVaultRestoreConfirm,
  describePapelizSyncVaultRestoreDone,
  describePapelizSyncWaitingForSyncNowTitle,
  describePapelizSyncWaitingForSyncNowWord,
  groupPapelizSyncVaultHistoryVersionsByDay,
  isPapelizSyncNotJustNowFailure,
  isPapelizSyncWaitingSyncingSoon,
  papelizSyncSyncingSoonTitle,
  papelizSyncSyncingSoonWord,
  papelizSyncVaultHistoryAgeChoices,
  papelizSyncVaultHistoryFreeUpSpaceWords,
  papelizSyncVaultHistoryWords,
  papelizSyncVaultSyncModeWords,
  readPapelizSyncVaultHistoryDeletedBeforeTime,
  titlePapelizSyncVaultHistoryDialog,
} from './papeliz-sync-history-and-sync-mode-screen-words'
import { describePapelizSyncDay } from './papeliz-sync-screen-words'
import { PapelizSyncVaultSyncModeRow } from './papeliz-sync-vault-sync-mode-and-sync-now'

// The pack-sync screens' words: the sync mode, waiting past a hidden limit, a vault's version history and
// its restore, a note's old versions, and Free Up Space by date.

const testCurrentTime = new Date(2026, 10, 16, 15, 0).getTime()
const testHourMilliseconds = 60 * 60_000
const testDayMilliseconds = 24 * testHourMilliseconds

function exampleVaultHistoryVersion(syncVaultVersionSavedAt: number, vaultHistoryVersionFields: Partial<PapelizSyncVaultHistoryVersionReading> = {}): PapelizSyncVaultHistoryVersionReading {
  return {
    papelizSyncVaultVersionId: `example-version-${syncVaultVersionSavedAt}`,
    syncVaultVersionSavedAt,
    syncVaultVersionDeviceName: 'Phone',
    syncVaultVersionChangedFileCount: 3,
    syncVaultVersionRestoredFromSavedAt: null,
    ...vaultHistoryVersionFields,
  }
}

// Every sentence these screens can show, for the checks that cover all of them.
function listEverySyncHistoryAndModeSentence(): string[] {
  const exampleVersion = exampleVaultHistoryVersion(testCurrentTime - 2 * testDayMilliseconds)
  return [
    ...Object.values(papelizSyncVaultSyncModeWords).flatMap((syncModeWord) => (typeof syncModeWord === 'string' ? [syncModeWord] : Object.values(syncModeWord))),
    papelizSyncSyncingSoonWord,
    papelizSyncSyncingSoonTitle,
    describePapelizSyncWaitingForSyncNowWord(3),
    describePapelizSyncWaitingForSyncNowTitle(3),
    describePapelizSyncNotJustNowFailure(null, testCurrentTime),
    describePapelizSyncNotJustNowFailure(testCurrentTime + 10 * 60_000, testCurrentTime),
    ...Object.values(papelizSyncVaultHistoryWords),
    titlePapelizSyncVaultHistoryDialog('Work'),
    describePapelizSyncVaultHistoryVersionDetail(exampleVersion, testCurrentTime),
    ...describePapelizSyncVaultRestoreConfirm('Work', exampleVersion.syncVaultVersionSavedAt, testCurrentTime),
    describePapelizSyncVaultRestoreDone('Work', exampleVersion.syncVaultVersionSavedAt, testCurrentTime),
    ...Object.values(papelizSyncVaultHistoryFreeUpSpaceWords),
    describePapelizSyncVaultHistorySpace({ syncDeletedVaultVersionCount: 260, syncFreedStoredByteLength: 21.3e6 }, 'Work', testCurrentTime - 30 * testDayMilliseconds, testCurrentTime),
    describePapelizSyncVaultHistoryDeletion({ syncDeletedVaultVersionCount: 260, syncFreedStoredByteLength: 21.3e6 }),
    describePapelizSyncNoteOldVersionDeletion({ syncOldVersionCount: 2, syncFreedStoredByteLength: 3072 }),
  ]
}

describe('Sync mode and Sync Now', () => {
  it('names the switch Sync Automatically, and says when each mode syncs', () => {
    expect(papelizSyncVaultSyncModeWords.syncModeSwitchTitle).toBe('Sync Automatically')
    expect(papelizSyncVaultSyncModeWords.syncModeDetailLines.automatic).toContain('when you leave a note or close Papeliz')
    expect(papelizSyncVaultSyncModeWords.syncModeDetailLines['when-pressed']).toMatch(/^Only when you press Sync Now\./)
    expect(papelizSyncVaultSyncModeWords.syncNowButtonLabel).toBe('Sync Now')
  })

  it('draws the switch on for automatic and off for only when pressed, with the vault in its label', () => {
    const renderSyncModeRow = (syncVaultSyncMode: 'automatic' | 'when-pressed') =>
      renderToStaticMarkup(createElement(PapelizSyncVaultSyncModeRow, { papelizVaultDisplayName: 'Work', syncVaultSyncMode, onSyncVaultSyncModeChoose: async () => null }))
    expect(renderSyncModeRow('automatic')).toContain('aria-checked="true"')
    expect(renderSyncModeRow('automatic')).toContain('aria-label="Sync “Work” automatically"')
    expect(renderSyncModeRow('when-pressed')).toContain('aria-checked="false"')
    expect(renderSyncModeRow('when-pressed')).toContain('Only when you press Sync Now.')
  })

  it('counts the changes waiting for Sync Now', () => {
    expect(describePapelizSyncWaitingForSyncNowWord(1)).toBe('1 to sync')
    expect(describePapelizSyncWaitingForSyncNowWord(1482)).toBe('1,482 to sync')
    expect(describePapelizSyncWaitingForSyncNowTitle(1)).toBe('1 change waits on this device until you press Sync Now.')
    expect(describePapelizSyncWaitingForSyncNowTitle(4)).toBe('4 changes wait on this device until you press Sync Now.')
  })
})

describe('Waiting past a hidden limit', () => {
  it('reads both hidden-limit reasons as syncing soon, and no other reason', () => {
    expect(isPapelizSyncWaitingSyncingSoon('pacing-to-allowance')).toBe(true)
    expect(isPapelizSyncWaitingSyncingSoon('limit-reached')).toBe(true)
    for (const otherWaitingReason of ['over-storage', 'paused-for-maintenance', 'account-paused', 'vault-file-list-full', 'waiting-for-sync-now'] as const) {
      expect(isPapelizSyncWaitingSyncingSoon(otherWaitingReason)).toBe(false)
    }
    expect(papelizSyncSyncingSoonWord).toBe('Syncing soon')
  })

  it('says when to try again, never that a limit was reached', () => {
    expect(isPapelizSyncNotJustNowFailure('limit-reached')).toBe(true)
    expect(isPapelizSyncNotJustNowFailure('offline')).toBe(false)
    expect(describePapelizSyncNotJustNowFailure(null, testCurrentTime)).toBe('Not just now. Try again in a moment.')
    expect(describePapelizSyncNotJustNowFailure(testCurrentTime + 10 * 60_000, testCurrentTime)).toMatch(/^Not just now\. Try again at .+\.$/)
  })

  it('never says limit, allowance or reached anywhere in these screens', () => {
    for (const syncHistoryAndModeSentence of listEverySyncHistoryAndModeSentence()) {
      expect(syncHistoryAndModeSentence).not.toMatch(/limit|allowance|reached/i)
    }
  })
})

describe('Vault version history', () => {
  it('titles the dialog with the vault, and the restore confirm asks to bring the vault back as it was then', () => {
    expect(titlePapelizSyncVaultHistoryDialog('Work')).toBe('Version History of “Work”')
    expect(papelizSyncVaultHistoryWords.restoreConfirmTitle).toBe('Restore This Vault as It Was Then?')
  })

  it('groups the versions by day, newest first: Today, Yesterday, then dates', () => {
    const vaultHistoryVersions = [
      exampleVaultHistoryVersion(testCurrentTime - 10 * 60_000),
      exampleVaultHistoryVersion(testCurrentTime - 2 * testHourMilliseconds),
      exampleVaultHistoryVersion(testCurrentTime - testDayMilliseconds),
      exampleVaultHistoryVersion(testCurrentTime - 3 * testDayMilliseconds),
      exampleVaultHistoryVersion(testCurrentTime - 400 * testDayMilliseconds),
    ]
    const vaultHistoryDayGroups = groupPapelizSyncVaultHistoryVersionsByDay(vaultHistoryVersions, testCurrentTime)
    expect(vaultHistoryDayGroups.map((vaultHistoryDayGroup) => vaultHistoryDayGroup.vaultHistoryDayLabel)).toEqual([
      'Today',
      'Yesterday',
      describePapelizSyncVaultHistoryDay(testCurrentTime - 3 * testDayMilliseconds, testCurrentTime),
      describePapelizSyncVaultHistoryDay(testCurrentTime - 400 * testDayMilliseconds, testCurrentTime),
    ])
    expect(vaultHistoryDayGroups[0]?.vaultHistoryDayVersions).toHaveLength(2)
    expect(vaultHistoryDayGroups[3]?.vaultHistoryDayLabel).toBe(describePapelizSyncDay(testCurrentTime - 400 * testDayMilliseconds, testCurrentTime))
  })

  it('says where each version came from and what it changed, or what it restored', () => {
    expect(describePapelizSyncVaultHistoryVersionDetail(exampleVaultHistoryVersion(testCurrentTime), testCurrentTime)).toBe('On Phone · 3 files changed')
    expect(describePapelizSyncVaultHistoryVersionDetail(exampleVaultHistoryVersion(testCurrentTime, { syncVaultVersionChangedFileCount: 1, syncVaultVersionDeviceName: null }), testCurrentTime)).toBe(
      'On a device · 1 file changed',
    )
    expect(describePapelizSyncVaultHistoryVersionDetail(exampleVaultHistoryVersion(testCurrentTime, { syncVaultVersionChangedFileCount: null }), testCurrentTime)).toBe('On Phone')
    expect(
      describePapelizSyncVaultHistoryVersionDetail(exampleVaultHistoryVersion(testCurrentTime, { syncVaultVersionRestoredFromSavedAt: testCurrentTime - 3 * testDayMilliseconds }), testCurrentTime),
    ).toMatch(/^Restored from .+ · On Phone$/)
  })

  it('confirms a restore by saying what goes back, on every device, and that the vault as it is now is kept', () => {
    const [vaultRestoreLine, vaultKeptLine] = describePapelizSyncVaultRestoreConfirm('Work', testCurrentTime - 3 * testDayMilliseconds, testCurrentTime)
    expect(vaultRestoreLine).toMatch(/^Every file in “Work” goes back to how it was on .+ at .+, on every device\. Files added since then move to the trash\.$/)
    expect(vaultKeptLine).toBe('The vault as it is now is kept in its history, so you can restore it too.')
    expect(describePapelizSyncVaultRestoreConfirm('Work', testCurrentTime - testHourMilliseconds, testCurrentTime)[0]).toContain('how it was today at ')
    expect(describePapelizSyncVaultRestoreDone('Work', testCurrentTime - testHourMilliseconds, testCurrentTime)).toMatch(/^Restored “Work” as it was today at .+\.$/)
  })
})

describe('A note’s old versions', () => {
  it('says where each version came from and its size', () => {
    expect(describePapelizSyncNoteVersionDetail('Phone', false, 2048)).toBe('On Phone · 2 KB')
    expect(describePapelizSyncNoteVersionDetail(null, false, 1024)).toBe('On a device · 1 KB')
    expect(describePapelizSyncNoteVersionDetail('Phone', true, 0)).toBe('Deleted · 0 B')
  })

  it('confirms deleting one version or all of them, keeping the newest', () => {
    expect(describePapelizSyncNoteOldVersionDeleteConfirm('one-version', testCurrentTime - testHourMilliseconds, 2, 'Welcome', testCurrentTime)).toMatch(
      /^The version from .+ is deleted from Sync on every device\. The newest version stays/,
    )
    expect(describePapelizSyncNoteOldVersionDeleteConfirm('every-old-version', null, 1, 'Welcome', testCurrentTime)).toMatch(/^Its one old version is deleted/)
    expect(describePapelizSyncNoteOldVersionDeleteConfirm('every-old-version', null, 2, 'Welcome', testCurrentTime)).toMatch(/^All 2 old versions of “Welcome” are deleted/)
  })

  it('says what a delete freed, and that storage drops once Sync clears it', () => {
    expect(describePapelizSyncNoteOldVersionDeletion({ syncOldVersionCount: 0, syncFreedStoredByteLength: 0 })).toBe('There were no old versions to delete.')
    expect(describePapelizSyncNoteOldVersionDeletion({ syncOldVersionCount: 2, syncFreedStoredByteLength: 3072 })).toBe(
      'Deleted 2 old versions, freeing 3.1 KB. Storage used goes down once Sync has cleared them.',
    )
    expect(describePapelizSyncNoteOldVersionDeletion({ syncOldVersionCount: 1, syncFreedStoredByteLength: 0 })).toMatch(/no storage was freed\.$/)
  })
})

describe('Free Up Space by date', () => {
  it('offers 30 days, 90 days, a year and all', () => {
    expect(papelizSyncVaultHistoryAgeChoices.map((vaultHistoryAgeChoice) => vaultHistoryAgeChoice.vaultHistoryAgeChoiceLabel)).toEqual(['Over 30 Days', 'Over 90 Days', 'Over a Year', 'All'])
  })

  it('counts each choice’s date from the start of that day, and All has none', () => {
    const thirtyDaysBefore = readPapelizSyncVaultHistoryDeletedBeforeTime(30, testCurrentTime)
    expect(thirtyDaysBefore).toBe(new Date(2026, 9, 17).getTime())
    expect(readPapelizSyncVaultHistoryDeletedBeforeTime(30, testCurrentTime + 5 * testHourMilliseconds)).toBe(thirtyDaysBefore)
    expect(readPapelizSyncVaultHistoryDeletedBeforeTime(365, testCurrentTime)).toBe(new Date(2025, 10, 16).getTime())
    expect(readPapelizSyncVaultHistoryDeletedBeforeTime(null, testCurrentTime)).toBeNull()
  })

  it('says what a choice deletes and frees, naming the vault and the date', () => {
    const thirtyDaysBefore = readPapelizSyncVaultHistoryDeletedBeforeTime(30, testCurrentTime)
    const thirtyDaysBeforeDay = describePapelizSyncDay(thirtyDaysBefore ?? 0, testCurrentTime)
    expect(describePapelizSyncVaultHistorySpace({ syncDeletedVaultVersionCount: 260, syncFreedStoredByteLength: 21.3e6 }, 'Work', thirtyDaysBefore, testCurrentTime)).toBe(
      `Deletes 260 old versions of “Work” saved before ${thirtyDaysBeforeDay} and frees 21.3 MB.`,
    )
    expect(describePapelizSyncVaultHistorySpace({ syncDeletedVaultVersionCount: 412, syncFreedStoredByteLength: 38.4e6 }, 'Work', null, testCurrentTime)).toBe(
      'Deletes all 412 old versions of “Work” and frees 38.4 MB.',
    )
    expect(describePapelizSyncVaultHistorySpace({ syncDeletedVaultVersionCount: 0, syncFreedStoredByteLength: 0 }, 'Work', thirtyDaysBefore, testCurrentTime)).toBe(
      `“Work” has no old versions saved before ${thirtyDaysBeforeDay} to delete.`,
    )
    expect(describePapelizSyncVaultHistorySpace({ syncDeletedVaultVersionCount: 3, syncFreedStoredByteLength: 0 }, 'Work', null, testCurrentTime)).toMatch(/frees no storage\.$/)
  })

  it('says what it deleted, and that storage drops once Sync clears it', () => {
    expect(describePapelizSyncVaultHistoryDeletion({ syncDeletedVaultVersionCount: 260, syncFreedStoredByteLength: 21.3e6 })).toBe(
      'Deleted 260 old versions, freeing 21.3 MB. Storage used goes down once Sync has cleared them.',
    )
    expect(describePapelizSyncVaultHistoryDeletion({ syncDeletedVaultVersionCount: 0, syncFreedStoredByteLength: 0 })).toBe('There were no old versions to delete.')
  })
})
