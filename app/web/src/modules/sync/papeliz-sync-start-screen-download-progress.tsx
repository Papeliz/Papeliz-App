import { CloudDownload, TriangleAlert } from 'lucide-react'
import { useEffect } from 'react'
import { PapelizLoadingBar } from '../ui/papeliz-loading-bar'
import { PapelizLoadingWords } from '../ui/papeliz-loading-dots'
import { describePapelizSyncFileCount, formatPapelizSyncByteSize } from './papeliz-sync-screen-words'
import type { PapelizSyncStartScreenDownload } from './papeliz-sync-start-screen-download-store'

// How far a download from the start screen is, the same on its Recent Vaults row and its Synced Vaults row.

// "12 of 318 files", or null until the engine reports.
export function describePapelizSyncStartScreenDownloadFileCount(syncStartScreenDownload: PapelizSyncStartScreenDownload): string | null {
  const { syncTransferredFileCount, syncTransferFileCount } = syncStartScreenDownload
  if (syncTransferredFileCount === null || syncTransferFileCount === null) return null
  return `${syncTransferredFileCount.toLocaleString('en-US')} of ${describePapelizSyncFileCount(syncTransferFileCount)}`
}

// "12.4 MB of 40.2 MB", or null until the engine reports real byte totals.
export function describePapelizSyncStartScreenDownloadByteProgress(syncStartScreenDownload: PapelizSyncStartScreenDownload): string | null {
  const syncTransferredByteCount = syncStartScreenDownload.syncTransferredByteCount ?? null
  const syncTransferByteCount = syncStartScreenDownload.syncTransferByteCount ?? null
  if (syncTransferredByteCount === null || syncTransferByteCount === null || syncTransferByteCount <= 0) return null
  const clampedTransferredByteCount = Math.min(Math.max(0, syncTransferredByteCount), syncTransferByteCount)
  return `${formatPapelizSyncByteSize(clampedTransferredByteCount)} of ${formatPapelizSyncByteSize(syncTransferByteCount)}`
}

// Whole percent done from bytes when known, otherwise from file count; null until the engine reports
// (or when there's nothing to download).
export function readPapelizSyncStartScreenDownloadPercent(syncStartScreenDownload: PapelizSyncStartScreenDownload): number | null {
  const syncTransferredByteCount = syncStartScreenDownload.syncTransferredByteCount ?? null
  const syncTransferByteCount = syncStartScreenDownload.syncTransferByteCount ?? null
  if (syncTransferredByteCount !== null && syncTransferByteCount !== null && syncTransferByteCount > 0) {
    return Math.min(100, Math.floor((100 * Math.max(0, syncTransferredByteCount)) / syncTransferByteCount))
  }
  const { syncTransferredFileCount, syncTransferFileCount } = syncStartScreenDownload
  if (syncTransferredFileCount === null || !syncTransferFileCount) return null
  return Math.min(100, Math.floor((100 * Math.max(0, syncTransferredFileCount)) / syncTransferFileCount))
}

// The first bytes this device saw of each download, by vault ID: its time left is worked out from the speed since then.
// A stop forgets it, so the time left after Try Again counts from the new start.
interface PapelizSyncStartScreenDownloadFirstByteSample {
  firstByteSampleAt: number
  firstByteSampleCount: number
}
const papelizSyncStartScreenDownloadFirstByteSamples = new Map<string, PapelizSyncStartScreenDownloadFirstByteSample>()

// Sets where a download's speed is counted from. The eye previewer gives its made-up download one a minute old.
export function notePapelizSyncStartScreenDownloadFirstByteSample(papelizVaultId: string, firstByteSample: PapelizSyncStartScreenDownloadFirstByteSample): void {
  papelizSyncStartScreenDownloadFirstByteSamples.set(papelizVaultId, firstByteSample)
}

// "Under a Minute Left", "About 2 Min Left", "About 1 Hr 20 Min Left".
export function describePapelizSyncDownloadSecondsLeft(syncDownloadSecondsLeft: number): string {
  if (syncDownloadSecondsLeft < 45) return 'Under a Minute Left'
  const syncDownloadMinutesLeft = Math.max(1, Math.round(syncDownloadSecondsLeft / 60))
  if (syncDownloadMinutesLeft < 60) return `About ${syncDownloadMinutesLeft} Min Left`
  const syncDownloadHoursLeft = Math.floor(syncDownloadMinutesLeft / 60)
  const syncDownloadMinutesPastHours = syncDownloadMinutesLeft % 60
  return syncDownloadMinutesPastHours === 0
    ? `About ${syncDownloadHoursLeft} Hr Left`
    : `About ${syncDownloadHoursLeft} Hr ${syncDownloadMinutesPastHours} Min Left`
}

// The time left from the speed since the first bytes this device saw, or null until it can be told: no byte totals yet,
// under 3 seconds of downloading, or nothing downloaded since.
export function describePapelizSyncStartScreenDownloadTimeLeft(
  syncStartScreenDownload: PapelizSyncStartScreenDownload,
  nowMilliseconds: number = Date.now(),
): string | null {
  const syncTransferredByteCount = syncStartScreenDownload.syncTransferredByteCount ?? null
  const syncTransferByteCount = syncStartScreenDownload.syncTransferByteCount ?? null
  if (syncTransferredByteCount === null || syncTransferByteCount === null || syncTransferByteCount <= 0) return null
  const firstByteSample = papelizSyncStartScreenDownloadFirstByteSamples.get(syncStartScreenDownload.papelizVaultId)
  if (firstByteSample === undefined) return null
  const downloadingMilliseconds = nowMilliseconds - firstByteSample.firstByteSampleAt
  const bytesSinceFirstSample = syncTransferredByteCount - firstByteSample.firstByteSampleCount
  if (downloadingMilliseconds < 3000 || bytesSinceFirstSample <= 0) return null
  const bytesLeft = Math.max(0, syncTransferByteCount - syncTransferredByteCount)
  return describePapelizSyncDownloadSecondsLeft(bytesLeft / (bytesSinceFirstSample / downloadingMilliseconds) / 1000)
}

// The line beside the turning icon: the file count, which the engine reports first.
function describeSyncStartScreenDownloadActiveProgressWords(syncDownloadFileCountWords: string | null, syncDownloadByteProgressWords: string | null): string {
  if (syncDownloadFileCountWords !== null) return `Downloading ${syncDownloadFileCountWords}`
  return syncDownloadByteProgressWords === null ? 'Getting ready to download…' : 'Downloading'
}

function describeSyncStartScreenDownloadStoppedPrefix(
  syncDownloadFileCountWords: string | null,
  syncDownloadByteProgressWords: string | null,
): string {
  if (syncDownloadFileCountWords !== null && syncDownloadByteProgressWords !== null) {
    return `Stopped at ${syncDownloadFileCountWords} (${syncDownloadByteProgressWords}). `
  }
  if (syncDownloadFileCountWords !== null) return `Stopped at ${syncDownloadFileCountWords}. `
  if (syncDownloadByteProgressWords !== null) return `Stopped at ${syncDownloadByteProgressWords}. `
  return ''
}

// The lines under the vault's name: how far it is, with the loading bar and, once the engine knows the byte totals, a
// small line under the bar with the size so far and the time left; or where it stopped and why.
export function PapelizSyncStartScreenDownloadProgressLines({ syncStartScreenDownload }: { syncStartScreenDownload: PapelizSyncStartScreenDownload }) {
  const syncDownloadFileCountWords = describePapelizSyncStartScreenDownloadFileCount(syncStartScreenDownload)
  const syncDownloadByteProgressWords = describePapelizSyncStartScreenDownloadByteProgress(syncStartScreenDownload)
  const { papelizVaultId, syncStartScreenDownloadStage } = syncStartScreenDownload
  const syncTransferredByteCount = syncStartScreenDownload.syncTransferredByteCount ?? null
  // The first bytes seen are where the speed is counted from; a stop, or fewer bytes than then, starts it again.
  useEffect(() => {
    if (syncStartScreenDownloadStage === 'stopped') {
      papelizSyncStartScreenDownloadFirstByteSamples.delete(papelizVaultId)
      return
    }
    if (syncTransferredByteCount === null) return
    const firstByteSample = papelizSyncStartScreenDownloadFirstByteSamples.get(papelizVaultId)
    if (firstByteSample === undefined || syncTransferredByteCount < firstByteSample.firstByteSampleCount) {
      papelizSyncStartScreenDownloadFirstByteSamples.set(papelizVaultId, { firstByteSampleAt: Date.now(), firstByteSampleCount: syncTransferredByteCount })
    }
  }, [papelizVaultId, syncStartScreenDownloadStage, syncTransferredByteCount])
  if (syncStartScreenDownloadStage === 'stopped') {
    return (
      <span role="status" className="flex min-w-0 items-center gap-1 text-[11.5px] text-papeliz-diff-removed-ink">
        <TriangleAlert className="size-3 flex-none" aria-hidden="true" />
        <span className="truncate">
          {describeSyncStartScreenDownloadStoppedPrefix(syncDownloadFileCountWords, syncDownloadByteProgressWords)}
          {syncStartScreenDownload.syncStartScreenDownloadStopWords}
        </span>
      </span>
    )
  }
  const syncDownloadTimeLeftWords = describePapelizSyncStartScreenDownloadTimeLeft(syncStartScreenDownload)
  return (
    <>
      <span role="status" className="flex items-center gap-1 text-[11.5px] text-papeliz-ink-subtle tabular-nums">
        <CloudDownload className="size-3 flex-none" aria-hidden="true" />
        <PapelizLoadingWords loadingWords={describeSyncStartScreenDownloadActiveProgressWords(syncDownloadFileCountWords, syncDownloadByteProgressWords)} />
      </span>
      {/* Until the engine reports real totals the bar slides, then it fills by bytes or files. */}
      <PapelizLoadingBar className="mt-1" loadingBarPercent={readPapelizSyncStartScreenDownloadPercent(syncStartScreenDownload)} loadingBarLabel="Downloading" />
      {syncDownloadByteProgressWords !== null && (
        <span className="mt-1 flex items-center justify-between gap-3 text-[11px] text-papeliz-ink-subtle tabular-nums">
          <span>{syncDownloadByteProgressWords}</span>
          {syncDownloadTimeLeftWords !== null && <span className="whitespace-nowrap">{syncDownloadTimeLeftWords}</span>}
        </span>
      )}
    </>
  )
}
