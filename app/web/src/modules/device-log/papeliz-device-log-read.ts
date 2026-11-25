import { loadPapelizDesktopPlatformOnce } from '../desktop/papeliz-desktop-platform-store'
import { isPapelizDeviceLogBrowserStoreAvailable, readPapelizBrowserDeviceLogText } from './papeliz-device-log-browser-store'

// The whole device log, its older part first: the desktop app's log file, or this browser's storage. Empty when
// nothing was written yet.
export async function readPapelizDeviceLogText(): Promise<string> {
  const papelizDesktopPlatform = await loadPapelizDesktopPlatformOnce()
  if (papelizDesktopPlatform !== null) return (await papelizDesktopPlatform.readDesktopDeviceLogText?.()) ?? ''
  if (!isPapelizDeviceLogBrowserStoreAvailable()) return ''
  return readPapelizBrowserDeviceLogText()
}

// The log's lines, newest first, for the Device Log window. A line is `<UTC time> <kind> <words>`.
export function listPapelizDeviceLogLinesNewestFirst(deviceLogText: string): string[] {
  return deviceLogText
    .split('\n')
    .map((deviceLogLine) => deviceLogLine.trimEnd())
    .filter((deviceLogLine) => deviceLogLine !== '')
    .reverse()
}
