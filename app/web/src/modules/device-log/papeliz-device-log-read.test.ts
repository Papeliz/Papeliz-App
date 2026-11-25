import { describe, expect, it, vi } from 'vitest'
import { listPapelizDeviceLogLinesNewestFirst, readPapelizDeviceLogText } from './papeliz-device-log-read'

const desktopLogTestHolder = vi.hoisted(() => ({ desktopDeviceLogText: null as string | null }))
vi.mock('../desktop/papeliz-desktop-platform-store', () => ({
  loadPapelizDesktopPlatformOnce: () =>
    Promise.resolve(desktopLogTestHolder.desktopDeviceLogText === null ? null : { readDesktopDeviceLogText: async () => desktopLogTestHolder.desktopDeviceLogText }),
}))

describe('reading the device log for its window', () => {
  it('lists its lines newest first, leaving out blank ones', () => {
    expect(
      listPapelizDeviceLogLinesNewestFirst(
        '2026-11-23T10:40:12.004Z sync-problem A live connection closed (1006).\n2026-11-25T07:16:02.481Z unclean-stop Papeliz didn’t stop cleanly.\r\n\n',
      ),
    ).toEqual(['2026-11-25T07:16:02.481Z unclean-stop Papeliz didn’t stop cleanly.', '2026-11-23T10:40:12.004Z sync-problem A live connection closed (1006).'])
    expect(listPapelizDeviceLogLinesNewestFirst('')).toEqual([])
  })

  it('reads the desktop app’s log file through its native side', async () => {
    desktopLogTestHolder.desktopDeviceLogText = '2026-11-25T07:16:09.102Z sync-file-held Vault “Garden”, Plan.md: held, not uploaded.\n'
    expect(await readPapelizDeviceLogText()).toBe('2026-11-25T07:16:09.102Z sync-file-held Vault “Garden”, Plan.md: held, not uploaded.\n')
  })

  it('reads nothing in a browser that keeps no log', async () => {
    desktopLogTestHolder.desktopDeviceLogText = null
    expect(await readPapelizDeviceLogText()).toBe('')
  })
})
