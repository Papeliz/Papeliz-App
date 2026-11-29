import { create } from 'zustand'
import {
  comparePapelizReleaseVersions,
  parsePapelizReleaseVersion,
  readPapelizPlatformVersionFromVersionFile,
  type PapelizReleaseChannel,
  type PapelizReleasePlatform,
  type PapelizReleaseVersion,
} from './papeliz-new-version-check'
import { hasUnsavedPapelizVaultNotes, usePapelizWorkspaceStore } from './papeliz-workspace-store'

// The new-version check, once per launch: this copy reads its version file and, when its platform has a newer
// version, the bottom notice and the bell say so. The bottom notice's Not Now closes it for this launch only, so it
// shows again at every launch until the newer copy runs; the bell keeps its row the whole time. A read that fails,
// takes too long or gives a file that won't parse shows nothing.

// What the newer version's button does: an app opens its own download page in the system browser; the web app saves
// every note and reloads into the newer version.
export type PapelizNewVersionAction =
  | {
      newVersionActionKind: 'download'
      downloadPageAddress: string
      openLinkInSystemBrowser(externalLinkUrl: string): Promise<void>
    }
  | {
      newVersionActionKind: 'reload'
      reloadIntoNewerVersion(): Promise<void>
    }

// What a copy tells the check: which copy it is, the version it runs, where its version file is and how to read it,
// and what its button does. An app reads its channel's file on GitHub through its native side, since a page can't
// (GitHub sends no cross-site header); the web app reads its own file from its own address.
export interface PapelizNewVersionCheckCopy {
  papelizReleasePlatform: PapelizReleasePlatform
  papelizReleaseChannel: PapelizReleaseChannel
  runningAppReleaseVersionText: string
  releaseVersionFileAddress: string
  readReleaseVersionFileText(versionFileAddress: string): Promise<string>
  newVersionAction: PapelizNewVersionAction
}

export interface PapelizNewerVersionFound {
  papelizReleasePlatform: PapelizReleasePlatform
  papelizReleaseChannel: PapelizReleaseChannel
  newerReleaseVersion: PapelizReleaseVersion
  runningAppReleaseVersion: PapelizReleaseVersion
  newVersionActionKind: PapelizNewVersionAction['newVersionActionKind']
}

export type PapelizNewVersionCheckState = 'not-checked' | 'checking' | 'checked'

// A read still running after this long counts as failed.
export const papelizReleaseVersionFileReadTimeoutMilliseconds = 15_000

interface PapelizNewVersionStoreState {
  newVersionCheckState: PapelizNewVersionCheckState
  newerPapelizVersionFound: PapelizNewerVersionFound | null
  isNewVersionBottomNoticeClosedThisLaunch: boolean
  newVersionCheckCopy: PapelizNewVersionCheckCopy | null
  checkForNewerPapelizVersionOnce: (newVersionCheckCopy: PapelizNewVersionCheckCopy) => Promise<void>
  closeNewVersionBottomNoticeThisLaunch: () => void
  takeNewerPapelizVersion: () => Promise<void>
}

function readReleaseVersionFileTextWithinTimeLimit(newVersionCheckCopy: PapelizNewVersionCheckCopy): Promise<string> {
  return new Promise((resolveVersionFileText, rejectVersionFileText) => {
    const readTimeout = setTimeout(() => rejectVersionFileText(new Error('The version file took too long.')), papelizReleaseVersionFileReadTimeoutMilliseconds)
    newVersionCheckCopy.readReleaseVersionFileText(newVersionCheckCopy.releaseVersionFileAddress).then(
      (versionFileText) => {
        clearTimeout(readTimeout)
        resolveVersionFileText(versionFileText)
      },
      (versionFileReadError: unknown) => {
        clearTimeout(readTimeout)
        rejectVersionFileText(versionFileReadError)
      },
    )
  })
}

// The newer version on this copy's platform and channel, or null when there is none or it can't be told.
async function findNewerPapelizVersion(newVersionCheckCopy: PapelizNewVersionCheckCopy): Promise<PapelizNewerVersionFound | null> {
  const runningAppReleaseVersion = parsePapelizReleaseVersion(newVersionCheckCopy.runningAppReleaseVersionText)
  if (runningAppReleaseVersion === null) return null
  const versionFileText = await readReleaseVersionFileTextWithinTimeLimit(newVersionCheckCopy)
  const newerReleaseVersion = readPapelizPlatformVersionFromVersionFile(versionFileText, newVersionCheckCopy.papelizReleasePlatform)
  if (newerReleaseVersion === null || comparePapelizReleaseVersions(newerReleaseVersion, runningAppReleaseVersion) <= 0) return null
  return {
    papelizReleasePlatform: newVersionCheckCopy.papelizReleasePlatform,
    papelizReleaseChannel: newVersionCheckCopy.papelizReleaseChannel,
    newerReleaseVersion,
    runningAppReleaseVersion,
    newVersionActionKind: newVersionCheckCopy.newVersionAction.newVersionActionKind,
  }
}

// The web app's Reload: every note is saved first, and the page reloads into the newer version. A note that won't
// save keeps the page as it is, with that save's own failure showing.
export async function reloadPapelizWebAppIntoNewerVersion(reloadPapelizWebAppPage: () => void = () => window.location.reload()): Promise<void> {
  await usePapelizWorkspaceStore.getState().saveAllVaultNotesNow()
  if (hasUnsavedPapelizVaultNotes()) return
  reloadPapelizWebAppPage()
}

export const usePapelizNewVersionStore = create<PapelizNewVersionStoreState>()((setNewVersionState, getNewVersionState) => ({
  newVersionCheckState: 'not-checked',
  newerPapelizVersionFound: null,
  isNewVersionBottomNoticeClosedThisLaunch: false,
  newVersionCheckCopy: null,
  checkForNewerPapelizVersionOnce: async (newVersionCheckCopy) => {
    if (getNewVersionState().newVersionCheckState !== 'not-checked') return
    setNewVersionState({ newVersionCheckState: 'checking', newVersionCheckCopy })
    let newerPapelizVersionFound: PapelizNewerVersionFound | null = null
    try {
      newerPapelizVersionFound = await findNewerPapelizVersion(newVersionCheckCopy)
    } catch {
      // Offline, refused, too slow or a file that won't read: nothing shows, and the next launch checks again.
    }
    setNewVersionState({ newVersionCheckState: 'checked', newerPapelizVersionFound })
  },
  closeNewVersionBottomNoticeThisLaunch: () => setNewVersionState({ isNewVersionBottomNoticeClosedThisLaunch: true }),
  // Download opens the copy's own page in the system browser, and the bottom notice has done its part for this launch;
  // the bell keeps the row until the newer copy runs. Reload saves every note and reloads into the newer version.
  takeNewerPapelizVersion: async () => {
    const { newerPapelizVersionFound, newVersionCheckCopy } = getNewVersionState()
    if (newerPapelizVersionFound === null || newVersionCheckCopy === null) return
    const { newVersionAction } = newVersionCheckCopy
    if (newVersionAction.newVersionActionKind === 'reload') {
      await newVersionAction.reloadIntoNewerVersion()
      return
    }
    setNewVersionState({ isNewVersionBottomNoticeClosedThisLaunch: true })
    await newVersionAction.openLinkInSystemBrowser(newVersionAction.downloadPageAddress)
  },
}))
