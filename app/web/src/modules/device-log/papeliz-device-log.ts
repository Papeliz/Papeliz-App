import { loadPapelizDesktopPlatformOnce } from '../desktop/papeliz-desktop-platform-store'
import { appendPapelizBrowserDeviceLogLine, isPapelizDeviceLogBrowserStoreAvailable } from './papeliz-device-log-browser-store'
import { formatPapelizDeviceLogLine, scrubPapelizDeviceLogWords, type PapelizDeviceLogKind } from './papeliz-device-log-lines'

// Writes a line to Papeliz's log on this device: the desktop app's log file, or this browser's storage.
// It never throws and never waits on the caller: a log that can't be written is left unwritten. Nothing
// is sent anywhere. The same line again within a minute is written once, so a problem that repeats
// doesn't fill the log.

const papelizDeviceLogRepeatQuietMilliseconds = 60_000
const recentDeviceLogLineAtByKey = new Map<string, number>()

export function writePapelizDeviceLogLine(deviceLogKind: PapelizDeviceLogKind, deviceLogWords: string): void {
  void writePapelizDeviceLogLineNow(deviceLogKind, deviceLogWords).catch(() => undefined)
}

export async function writePapelizDeviceLogLineNow(deviceLogKind: PapelizDeviceLogKind, deviceLogWords: string, deviceLogLineAt = Date.now()): Promise<void> {
  const scrubbedDeviceLogWords = scrubPapelizDeviceLogWords(deviceLogWords)
  const deviceLogLineKey = `${deviceLogKind} ${scrubbedDeviceLogWords}`
  const lastWrittenAt = recentDeviceLogLineAtByKey.get(deviceLogLineKey)
  if (lastWrittenAt !== undefined && deviceLogLineAt - lastWrittenAt < papelizDeviceLogRepeatQuietMilliseconds) return
  recentDeviceLogLineAtByKey.set(deviceLogLineKey, deviceLogLineAt)
  for (const [recentLineKey, recentLineAt] of recentDeviceLogLineAtByKey) {
    if (deviceLogLineAt - recentLineAt >= papelizDeviceLogRepeatQuietMilliseconds) recentDeviceLogLineAtByKey.delete(recentLineKey)
  }

  const papelizDesktopPlatform = await loadPapelizDesktopPlatformOnce()
  if (papelizDesktopPlatform?.appendDesktopDeviceLogLine) {
    // The desktop app writes its own time; the words are already scrubbed.
    await papelizDesktopPlatform.appendDesktopDeviceLogLine(deviceLogKind, scrubbedDeviceLogWords)
    return
  }
  if (!isPapelizDeviceLogBrowserStoreAvailable()) return
  await appendPapelizBrowserDeviceLogLine(formatPapelizDeviceLogLine(deviceLogKind, scrubbedDeviceLogWords, deviceLogLineAt))
}
