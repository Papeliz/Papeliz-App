import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PapelizDesktopFileSystem, PapelizDesktopPlatform } from '../desktop/papeliz-desktop-platform-contract'
import { createPapelizEyePreviewerNewerChangesStandIn } from '../workspace/papeliz-eye-previewer-desktop-file-system'
import { papelizEyePreviewerVaultIdPrefix } from '../workspace/papeliz-eye-previewer-vault-id'
import { findPapelizNoteCheck, makePapelizNoteCheckKey, papelizNoteChecksFirstState, usePapelizNoteChecksStore } from './papeliz-note-checks-store'
import { holdPapelizNoteChecksDesktopFileSystemPreviewStandIn, setAsidePapelizNewerChanges } from './papeliz-note-checks-workspace-watch'

// The desktop app's own disk and device log, watched: the eye previewer's made-up vault reaches neither.
const desktopCalls = vi.hoisted(() => ({ desktopFileCallNames: [] as string[], deviceLogLines: [] as string[] }))

vi.mock('../desktop/papeliz-desktop-platform-store', async () => {
  const { create } = await import('zustand')
  const watchedDesktopFileSystem = new Proxy({} as PapelizDesktopFileSystem, {
    get: (_desktopFileSystem, desktopFileCallName) => () => {
      desktopCalls.desktopFileCallNames.push(String(desktopFileCallName))
      return Promise.resolve(null)
    },
  })
  return {
    loadPapelizDesktopPlatformOnce: () => Promise.resolve({ desktopFileSystem: watchedDesktopFileSystem } as unknown as PapelizDesktopPlatform),
    usePapelizDesktopPlatformStore: create(() => ({ papelizDesktopPlatform: null })),
  }
})

vi.mock('../device-log/papeliz-device-log', () => ({
  writePapelizDeviceLogLine: (deviceLogKind: string) => desktopCalls.deviceLogLines.push(deviceLogKind),
}))

const madeUpVaultId = `${papelizEyePreviewerVaultIdPrefix}3`
const madeUpNotePath = 'Projects/Garden plan.md'

function askAboutNewerTyping(): PapelizDesktopFileSystem {
  const { desktopFileSystemPreviewStandIn, previewNewerLeftover } = createPapelizEyePreviewerNewerChangesStandIn(madeUpVaultId, madeUpNotePath, '# Garden plan\n\nThree raised beds.\n')
  usePapelizNoteChecksStore.setState({ newerLeftoversByNoteCheckKey: { [makePapelizNoteCheckKey(madeUpVaultId, madeUpNotePath)]: previewNewerLeftover } })
  return desktopFileSystemPreviewStandIn
}

beforeEach(() => {
  usePapelizNoteChecksStore.setState(papelizNoteChecksFirstState)
  desktopCalls.desktopFileCallNames.length = 0
  desktopCalls.deviceLogLines.length = 0
})

afterEach(() => holdPapelizNoteChecksDesktopFileSystemPreviewStandIn(null))

describe('the eye previewer’s made-up vault with newer typing', () => {
  it('asks about it, and judges and sets it aside on the stand-in, never on the disk', async () => {
    const desktopFileSystemPreviewStandIn = askAboutNewerTyping()
    holdPapelizNoteChecksDesktopFileSystemPreviewStandIn(desktopFileSystemPreviewStandIn)
    expect(findPapelizNoteCheck(usePapelizNoteChecksStore.getState(), madeUpVaultId, madeUpNotePath)?.noteCheckKind).toBe('newer-changes')

    await setAsidePapelizNewerChanges(madeUpVaultId, madeUpNotePath)

    expect(findPapelizNoteCheck(usePapelizNoteChecksStore.getState(), madeUpVaultId, madeUpNotePath)).toBeNull()
    const vaultTrashEntries = await desktopFileSystemPreviewStandIn.listDesktopFolderEntries('C:\\Users\\Preview\\Documents\\Papeliz\\Preview vault\\.trash')
    expect(vaultTrashEntries.map((vaultTrashEntry) => vaultTrashEntry.desktopEntryName)).toEqual(['Garden plan.md'])
    expect(desktopCalls.desktopFileCallNames).toEqual([])
    expect(desktopCalls.deviceLogLines).toEqual([])
  })

  it('reaches no disk once the stand-in is put away', async () => {
    askAboutNewerTyping()
    await setAsidePapelizNewerChanges(madeUpVaultId, madeUpNotePath)
    expect(desktopCalls.desktopFileCallNames).toEqual([])
    expect(desktopCalls.deviceLogLines).toEqual([])
  })
})
