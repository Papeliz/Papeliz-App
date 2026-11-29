import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import {
  describePapelizSyncDownloadSecondsLeft,
  describePapelizSyncStartScreenDownloadByteProgress,
  describePapelizSyncStartScreenDownloadFileCount,
  describePapelizSyncStartScreenDownloadTimeLeft,
  notePapelizSyncStartScreenDownloadFirstByteSample,
  PapelizSyncStartScreenDownloadProgressLines,
  readPapelizSyncStartScreenDownloadPercent,
} from './papeliz-sync-start-screen-download-progress'
import type { PapelizSyncStartScreenDownload } from './papeliz-sync-start-screen-download-store'

function createTestSyncStartScreenDownload(
  syncTransferredFileCount: number | null,
  syncTransferFileCount: number | null,
  syncByteProgress: { syncTransferredByteCount?: number | null; syncTransferByteCount?: number | null } = {},
  syncStartScreenDownloadStage: PapelizSyncStartScreenDownload['syncStartScreenDownloadStage'] = 'downloading',
  syncStartScreenDownloadStopWords: string | null = null,
): PapelizSyncStartScreenDownload {
  return {
    papelizVaultId: 'travel-journal-vault',
    papelizSyncVaultId: 'pzvault_travel',
    papelizVaultDisplayName: 'Travel journal',
    isSyncDownloadCopyOnly: false,
    syncStartScreenDownloadStage,
    syncTransferredFileCount,
    syncTransferFileCount,
    ...syncByteProgress,
    syncStartScreenDownloadStopWords,
  }
}

describe('a start-screen download’s progress', () => {
  it('says how many files are here, in the one file-count wording', () => {
    expect(describePapelizSyncStartScreenDownloadFileCount(createTestSyncStartScreenDownload(12, 1482))).toBe('12 of 1,482 files')
    expect(describePapelizSyncStartScreenDownloadFileCount(createTestSyncStartScreenDownload(0, 1))).toBe('0 of 1 file')
  })

  it('says nothing until the engine reports', () => {
    expect(describePapelizSyncStartScreenDownloadFileCount(createTestSyncStartScreenDownload(null, null))).toBeNull()
    expect(describePapelizSyncStartScreenDownloadByteProgress(createTestSyncStartScreenDownload(null, null))).toBeNull()
    expect(readPapelizSyncStartScreenDownloadPercent(createTestSyncStartScreenDownload(null, null))).toBeNull()
  })

  it('rounds the percent down, and has none for an empty vault', () => {
    expect(readPapelizSyncStartScreenDownloadPercent(createTestSyncStartScreenDownload(2, 3))).toBe(66)
    expect(readPapelizSyncStartScreenDownloadPercent(createTestSyncStartScreenDownload(0, 0))).toBeNull()
  })

  it('formats real byte progress and computes byte-accurate percent when byte totals are known', () => {
    const downloadingWithBytes = createTestSyncStartScreenDownload(12, 100, {
      syncTransferredByteCount: 12_400_000,
      syncTransferByteCount: 40_200_000,
    })
    expect(describePapelizSyncStartScreenDownloadByteProgress(downloadingWithBytes)).toBe('12.4 MB of 40.2 MB')
    expect(readPapelizSyncStartScreenDownloadPercent(downloadingWithBytes)).toBe(30)

    const zeroByteVaultDownload = createTestSyncStartScreenDownload(0, 1, {
      syncTransferredByteCount: 0,
      syncTransferByteCount: 0,
    })
    expect(describePapelizSyncStartScreenDownloadByteProgress(zeroByteVaultDownload)).toBeNull()
    expect(readPapelizSyncStartScreenDownloadPercent(zeroByteVaultDownload)).toBe(0)
  })

  it('renders both file and byte progress cleanly while downloading and when stopped, falling back when bytes are unknown', () => {
    const downloadingMarkupWithBytes = renderToStaticMarkup(
      createElement(PapelizSyncStartScreenDownloadProgressLines, {
        syncStartScreenDownload: createTestSyncStartScreenDownload(37, 120, {
          syncTransferredByteCount: 12_400_000,
          syncTransferByteCount: 40_200_000,
        }),
      }),
    )
    // The file count beside the icon; the size so far on its own small line under the bar.
    expect(downloadingMarkupWithBytes).toContain('Downloading 37 of 120 files')
    expect(downloadingMarkupWithBytes).not.toContain('files · ')
    expect(downloadingMarkupWithBytes).toContain('<span>12.4 MB of 40.2 MB</span>')

    const downloadingMarkupWithoutBytes = renderToStaticMarkup(
      createElement(PapelizSyncStartScreenDownloadProgressLines, {
        syncStartScreenDownload: createTestSyncStartScreenDownload(37, 120),
      }),
    )
    expect(downloadingMarkupWithoutBytes).toContain('Downloading 37 of 120 files')
    expect(downloadingMarkupWithoutBytes).not.toContain('MB')

    const stoppedMarkupWithBytes = renderToStaticMarkup(
      createElement(PapelizSyncStartScreenDownloadProgressLines, {
        syncStartScreenDownload: createTestSyncStartScreenDownload(
          37,
          120,
          { syncTransferredByteCount: 12_400_000, syncTransferByteCount: 40_200_000 },
          'stopped',
          'Can’t reach Sync.',
        ),
      }),
    )
    expect(stoppedMarkupWithBytes).toContain('Stopped at 37 of 120 files (12.4 MB of 40.2 MB). Can’t reach Sync.')
  })

  it('words the time left in short Title Case steps', () => {
    expect(describePapelizSyncDownloadSecondsLeft(20)).toBe('Under a Minute Left')
    expect(describePapelizSyncDownloadSecondsLeft(50)).toBe('About 1 Min Left')
    expect(describePapelizSyncDownloadSecondsLeft(134)).toBe('About 2 Min Left')
    expect(describePapelizSyncDownloadSecondsLeft(3600)).toBe('About 1 Hr Left')
    expect(describePapelizSyncDownloadSecondsLeft(4800)).toBe('About 1 Hr 20 Min Left')
  })

  it('works the time left out from the speed since the first bytes seen, once it has 3 seconds of it', () => {
    const downloadingWithBytes = { ...createTestSyncStartScreenDownload(37, 120, { syncTransferredByteCount: 12_400_000, syncTransferByteCount: 40_200_000 }), papelizVaultId: 'time-left-vault' }
    expect(describePapelizSyncStartScreenDownloadTimeLeft(downloadingWithBytes, 1_000_000)).toBeNull()
    // 12.4 MB in a minute: the 27.8 MB left take about 2 minutes more.
    notePapelizSyncStartScreenDownloadFirstByteSample('time-left-vault', { firstByteSampleAt: 1_000_000 - 60_000, firstByteSampleCount: 0 })
    expect(describePapelizSyncStartScreenDownloadTimeLeft(downloadingWithBytes, 1_000_000)).toBe('About 2 Min Left')
    // Under 3 seconds since the first bytes, or nothing since: no time yet.
    notePapelizSyncStartScreenDownloadFirstByteSample('time-left-vault', { firstByteSampleAt: 1_000_000 - 2_000, firstByteSampleCount: 0 })
    expect(describePapelizSyncStartScreenDownloadTimeLeft(downloadingWithBytes, 1_000_000)).toBeNull()
    notePapelizSyncStartScreenDownloadFirstByteSample('time-left-vault', { firstByteSampleAt: 1_000_000 - 60_000, firstByteSampleCount: 12_400_000 })
    expect(describePapelizSyncStartScreenDownloadTimeLeft(downloadingWithBytes, 1_000_000)).toBeNull()
    // No byte totals: no time left, and no line under the bar.
    expect(describePapelizSyncStartScreenDownloadTimeLeft({ ...createTestSyncStartScreenDownload(37, 120), papelizVaultId: 'time-left-vault' }, 1_000_000)).toBeNull()
  })

  it('shows the time left beside the size under the bar, once the speed is known', () => {
    notePapelizSyncStartScreenDownloadFirstByteSample('travel-journal-vault', { firstByteSampleAt: Date.now() - 60_000, firstByteSampleCount: 0 })
    const downloadingMarkup = renderToStaticMarkup(
      createElement(PapelizSyncStartScreenDownloadProgressLines, {
        syncStartScreenDownload: createTestSyncStartScreenDownload(37, 120, { syncTransferredByteCount: 12_400_000, syncTransferByteCount: 40_200_000 }),
      }),
    )
    expect(downloadingMarkup).toContain('12.4 MB of 40.2 MB')
    expect(downloadingMarkup).toContain('About 2 Min Left')
  })
})
