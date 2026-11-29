import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { describePapelizDownloadPageAddress, describePapelizReleaseVersionFileAddress, type PapelizDownloadPagePlatform, type PapelizReleaseChannel } from './papeliz-new-version-check'
import {
  papelizReleaseVersionFileReadTimeoutMilliseconds,
  reloadPapelizWebAppIntoNewerVersion,
  usePapelizNewVersionStore,
  type PapelizNewVersionCheckCopy,
} from './papeliz-new-version-store'
import { usePapelizWorkspaceStore, type PapelizLoadedVaultNote } from './papeliz-workspace-store'

const initialNewVersionState = usePapelizNewVersionStore.getState()
const initialWorkspaceState = usePapelizWorkspaceStore.getState()

interface TestNewVersionCheckCopy extends PapelizNewVersionCheckCopy {
  releaseVersionFileAddressesRead: string[]
  newVersionActionsTaken: string[]
}

type TestVersionFileAnswer = string | Error | Promise<string>

function createTestVersionFileReader(releaseVersionFileAddressesRead: string[], releaseVersionFileAnswer: TestVersionFileAnswer) {
  return async (versionFileAddress: string) => {
    releaseVersionFileAddressesRead.push(versionFileAddress)
    if (releaseVersionFileAnswer instanceof Error) throw releaseVersionFileAnswer
    return releaseVersionFileAnswer
  }
}

// An app's copy: it reads its channel's file on GitHub, and Download opens its own page.
function createTestAppCopy(
  downloadPagePlatform: PapelizDownloadPagePlatform,
  papelizReleaseChannel: PapelizReleaseChannel,
  runningAppReleaseVersionText: string,
  releaseVersionFileAnswer: TestVersionFileAnswer,
): TestNewVersionCheckCopy {
  const releaseVersionFileAddressesRead: string[] = []
  const newVersionActionsTaken: string[] = []
  return {
    papelizReleasePlatform: downloadPagePlatform,
    papelizReleaseChannel,
    runningAppReleaseVersionText,
    releaseVersionFileAddress: describePapelizReleaseVersionFileAddress(papelizReleaseChannel),
    readReleaseVersionFileText: createTestVersionFileReader(releaseVersionFileAddressesRead, releaseVersionFileAnswer),
    newVersionAction: {
      newVersionActionKind: 'download',
      downloadPageAddress: describePapelizDownloadPageAddress(downloadPagePlatform, papelizReleaseChannel),
      openLinkInSystemBrowser: async (externalLinkUrl) => {
        newVersionActionsTaken.push(`open ${externalLinkUrl}`)
      },
    },
    releaseVersionFileAddressesRead,
    newVersionActionsTaken,
  }
}

// The web app's copy: it reads its own file, and Reload reloads the page.
function createTestWebAppCopy(runningAppReleaseVersionText: string, releaseVersionFileAnswer: TestVersionFileAnswer): TestNewVersionCheckCopy {
  const releaseVersionFileAddressesRead: string[] = []
  const newVersionActionsTaken: string[] = []
  return {
    papelizReleasePlatform: 'web',
    papelizReleaseChannel: 'stable',
    runningAppReleaseVersionText,
    releaseVersionFileAddress: '/papeliz-web-app-version.json',
    readReleaseVersionFileText: createTestVersionFileReader(releaseVersionFileAddressesRead, releaseVersionFileAnswer),
    newVersionAction: {
      newVersionActionKind: 'reload',
      reloadIntoNewerVersion: async () => {
        newVersionActionsTaken.push('reload')
      },
    },
    releaseVersionFileAddressesRead,
    newVersionActionsTaken,
  }
}

const stableVersionFileText = JSON.stringify({ windows: '1.1.0', android: '1.1.0' })
const nightlyVersionFileText = JSON.stringify({ windows: '1.1.0-nightly.20261127', android: '1.1.0-nightly.20261127' })

const appCopyCases: {
  downloadPagePlatform: PapelizDownloadPagePlatform
  papelizReleaseChannel: PapelizReleaseChannel
  versionFileText: string
  olderRunningVersionText: string
  newestRunningVersionText: string
  versionFileAddress: string
  downloadPageAddress: string
}[] = [
  {
    downloadPagePlatform: 'windows',
    papelizReleaseChannel: 'stable',
    versionFileText: stableVersionFileText,
    olderRunningVersionText: '1.0.0',
    newestRunningVersionText: '1.1.0',
    versionFileAddress: 'https://github.com/Papeliz/Papeliz-App/releases/latest/download/stable.json',
    downloadPageAddress: 'https://papeliz.com/download/windows/stable/',
  },
  {
    downloadPagePlatform: 'windows',
    papelizReleaseChannel: 'nightly',
    versionFileText: nightlyVersionFileText,
    olderRunningVersionText: '1.1.0-nightly.20261126',
    newestRunningVersionText: '1.1.0-nightly.20261127',
    versionFileAddress: 'https://github.com/Papeliz/Papeliz-App/releases/download/nightly/nightly.json',
    downloadPageAddress: 'https://papeliz.com/download/windows/nightly/',
  },
  {
    downloadPagePlatform: 'android',
    papelizReleaseChannel: 'stable',
    versionFileText: stableVersionFileText,
    olderRunningVersionText: '1.0.0',
    newestRunningVersionText: '1.1.0',
    versionFileAddress: 'https://github.com/Papeliz/Papeliz-App/releases/latest/download/stable.json',
    downloadPageAddress: 'https://papeliz.com/download/android/stable/',
  },
  {
    downloadPagePlatform: 'android',
    papelizReleaseChannel: 'nightly',
    versionFileText: nightlyVersionFileText,
    olderRunningVersionText: '1.1.0-nightly.20261126',
    newestRunningVersionText: '1.1.0-nightly.20261127',
    versionFileAddress: 'https://github.com/Papeliz/Papeliz-App/releases/download/nightly/nightly.json',
    downloadPageAddress: 'https://papeliz.com/download/android/nightly/',
  },
]

describe('the new-version check at launch', () => {
  beforeEach(() => {
    usePapelizNewVersionStore.setState(initialNewVersionState, true)
    usePapelizWorkspaceStore.setState(initialWorkspaceState, true)
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  for (const appCopyCase of appCopyCases) {
    const copyName = `${appCopyCase.downloadPagePlatform} ${appCopyCase.papelizReleaseChannel}`

    it(`finds a newer version for ${copyName}, from its channel’s file, and Download opens its own page`, async () => {
      const testCopy = createTestAppCopy(appCopyCase.downloadPagePlatform, appCopyCase.papelizReleaseChannel, appCopyCase.olderRunningVersionText, appCopyCase.versionFileText)
      await usePapelizNewVersionStore.getState().checkForNewerPapelizVersionOnce(testCopy)
      const { newVersionCheckState, newerPapelizVersionFound } = usePapelizNewVersionStore.getState()
      expect(newVersionCheckState).toBe('checked')
      expect(testCopy.releaseVersionFileAddressesRead).toEqual([appCopyCase.versionFileAddress])
      expect(newerPapelizVersionFound).toMatchObject({
        papelizReleasePlatform: appCopyCase.downloadPagePlatform,
        papelizReleaseChannel: appCopyCase.papelizReleaseChannel,
        newVersionActionKind: 'download',
      })

      await usePapelizNewVersionStore.getState().takeNewerPapelizVersion()
      expect(testCopy.newVersionActionsTaken).toEqual([`open ${appCopyCase.downloadPageAddress}`])
      expect(usePapelizNewVersionStore.getState().isNewVersionBottomNoticeClosedThisLaunch).toBe(true)
      expect(usePapelizNewVersionStore.getState().newerPapelizVersionFound).not.toBeNull()
    })

    it(`shows nothing for ${copyName} when it already runs the newest version`, async () => {
      const testCopy = createTestAppCopy(appCopyCase.downloadPagePlatform, appCopyCase.papelizReleaseChannel, appCopyCase.newestRunningVersionText, appCopyCase.versionFileText)
      await usePapelizNewVersionStore.getState().checkForNewerPapelizVersionOnce(testCopy)
      expect(usePapelizNewVersionStore.getState()).toMatchObject({ newVersionCheckState: 'checked', newerPapelizVersionFound: null })
    })

    it(`shows nothing for ${copyName} when the file can’t be read`, async () => {
      const testCopy = createTestAppCopy(appCopyCase.downloadPagePlatform, appCopyCase.papelizReleaseChannel, appCopyCase.olderRunningVersionText, new Error('Offline'))
      await usePapelizNewVersionStore.getState().checkForNewerPapelizVersionOnce(testCopy)
      expect(usePapelizNewVersionStore.getState()).toMatchObject({ newVersionCheckState: 'checked', newerPapelizVersionFound: null })
    })
  }

  it('finds a newer web app from its own file, and Reload reloads without closing the notice first', async () => {
    const webAppCopy = createTestWebAppCopy('1.0.0', JSON.stringify({ web: '1.1.0' }))
    await usePapelizNewVersionStore.getState().checkForNewerPapelizVersionOnce(webAppCopy)
    expect(webAppCopy.releaseVersionFileAddressesRead).toEqual(['/papeliz-web-app-version.json'])
    expect(usePapelizNewVersionStore.getState().newerPapelizVersionFound).toMatchObject({ papelizReleasePlatform: 'web', newVersionActionKind: 'reload' })
    await usePapelizNewVersionStore.getState().takeNewerPapelizVersion()
    expect(webAppCopy.newVersionActionsTaken).toEqual(['reload'])
    expect(usePapelizNewVersionStore.getState().isNewVersionBottomNoticeClosedThisLaunch).toBe(false)
  })

  it('shows the web app nothing when its deployed version is the same, or its file can’t be read', async () => {
    await usePapelizNewVersionStore.getState().checkForNewerPapelizVersionOnce(createTestWebAppCopy('1.1.0', JSON.stringify({ web: '1.1.0' })))
    expect(usePapelizNewVersionStore.getState().newerPapelizVersionFound).toBeNull()
    usePapelizNewVersionStore.setState(initialNewVersionState, true)
    await usePapelizNewVersionStore.getState().checkForNewerPapelizVersionOnce(createTestWebAppCopy('1.0.0', new Error('Offline')))
    expect(usePapelizNewVersionStore.getState()).toMatchObject({ newVersionCheckState: 'checked', newerPapelizVersionFound: null })
  })

  it('saves every note before the web app reloads, and keeps the page when a note won’t save', async () => {
    const webAppReloadSteps: string[] = []
    usePapelizWorkspaceStore.setState({
      saveAllVaultNotesNow: async () => {
        webAppReloadSteps.push('save')
      },
    })
    await reloadPapelizWebAppIntoNewerVersion(() => webAppReloadSteps.push('reload'))
    expect(webAppReloadSteps).toEqual(['save', 'reload'])

    webAppReloadSteps.length = 0
    usePapelizWorkspaceStore.setState({
      loadedVaultNotesByRelativePath: { 'Start here.md': { noteSaveState: 'save-failed' } as unknown as PapelizLoadedVaultNote },
    })
    await reloadPapelizWebAppIntoNewerVersion(() => webAppReloadSteps.push('reload'))
    expect(webAppReloadSteps).toEqual(['save'])
  })

  it('shows nothing when a newer copy runs than the file names, or the file won’t parse', async () => {
    const newerRunningCopy = createTestAppCopy('windows', 'stable', '1.2.0', stableVersionFileText)
    await usePapelizNewVersionStore.getState().checkForNewerPapelizVersionOnce(newerRunningCopy)
    expect(usePapelizNewVersionStore.getState().newerPapelizVersionFound).toBeNull()

    usePapelizNewVersionStore.setState(initialNewVersionState, true)
    const brokenFileCopy = createTestAppCopy('android', 'nightly', '1.1.0-nightly.20261126', '<!DOCTYPE html><title>Not Found</title>')
    await usePapelizNewVersionStore.getState().checkForNewerPapelizVersionOnce(brokenFileCopy)
    expect(usePapelizNewVersionStore.getState()).toMatchObject({ newVersionCheckState: 'checked', newerPapelizVersionFound: null })

    usePapelizNewVersionStore.setState(initialNewVersionState, true)
    const unreadableRunningVersionCopy = createTestAppCopy('windows', 'stable', '1.0.0 Preview 1', stableVersionFileText)
    await usePapelizNewVersionStore.getState().checkForNewerPapelizVersionOnce(unreadableRunningVersionCopy)
    expect(usePapelizNewVersionStore.getState().newerPapelizVersionFound).toBeNull()
    expect(unreadableRunningVersionCopy.releaseVersionFileAddressesRead).toEqual([])
  })

  it('gives up on a read that takes too long, and shows nothing', async () => {
    vi.useFakeTimers()
    const neverAnsweringCopy = createTestAppCopy('windows', 'nightly', '1.1.0-nightly.20261126', new Promise<string>(() => undefined))
    const runningCheck = usePapelizNewVersionStore.getState().checkForNewerPapelizVersionOnce(neverAnsweringCopy)
    expect(usePapelizNewVersionStore.getState().newVersionCheckState).toBe('checking')
    await vi.advanceTimersByTimeAsync(papelizReleaseVersionFileReadTimeoutMilliseconds)
    await runningCheck
    expect(usePapelizNewVersionStore.getState()).toMatchObject({ newVersionCheckState: 'checked', newerPapelizVersionFound: null })
  })

  it('checks once per launch', async () => {
    const firstCopy = createTestAppCopy('windows', 'stable', '1.0.0', stableVersionFileText)
    const secondCopy = createTestAppCopy('windows', 'stable', '1.0.0', stableVersionFileText)
    await Promise.all([
      usePapelizNewVersionStore.getState().checkForNewerPapelizVersionOnce(firstCopy),
      usePapelizNewVersionStore.getState().checkForNewerPapelizVersionOnce(secondCopy),
    ])
    await usePapelizNewVersionStore.getState().checkForNewerPapelizVersionOnce(secondCopy)
    expect(firstCopy.releaseVersionFileAddressesRead).toHaveLength(1)
    expect(secondCopy.releaseVersionFileAddressesRead).toHaveLength(0)
  })

  it('closes the bottom notice for this launch on Not Now, while the newer version stays for the bell', async () => {
    const testCopy = createTestAppCopy('android', 'stable', '1.0.0', stableVersionFileText)
    await usePapelizNewVersionStore.getState().checkForNewerPapelizVersionOnce(testCopy)
    usePapelizNewVersionStore.getState().closeNewVersionBottomNoticeThisLaunch()
    expect(usePapelizNewVersionStore.getState().isNewVersionBottomNoticeClosedThisLaunch).toBe(true)
    expect(usePapelizNewVersionStore.getState().newerPapelizVersionFound).not.toBeNull()
    expect(testCopy.newVersionActionsTaken).toEqual([])
  })
})
