import { isPapelizDesktopApp } from 'virtual:papeliz-desktop-platform-availability'
import { isPapelizMobileApp } from 'virtual:papeliz-mobile-platform-availability'
import { create } from 'zustand'

// The web app moves from papeliz.com/app to its own address, app.papeliz.com, and the old address
// stops running it on that day. Until then the app at papeliz.com tells people before they lose track
// of what this browser keeps there: vaults kept in the browser, folder vaults, AI keys and settings.

// The new address, as the notice writes it.
export const papelizAppAddressMoveNewHostName = 'app.papeliz.com'

// The only address the notice shows on: the web app at papeliz.com/app. Never on app.papeliz.com, in
// Papeliz for Windows, or on Android and iOS.
const papelizAppAddressMoveOldHostName = 'papeliz.com'

// The notice's words, line by line. It names no day. A backup comes back there the ways the app has
// today: in Chrome or Edge, unzipped and opened as a folder; elsewhere, imported into a new vault
// (Import from Zip), where the notes come in as a folder without the vault's own settings.
export interface PapelizAppAddressMoveNoticeWords {
  appAddressMoveHeadline: string
  appAddressMoveDetailLines: readonly string[]
}

export const papelizAppAddressMoveNoticeWords: PapelizAppAddressMoveNoticeWords = {
  appAddressMoveHeadline: `Papeliz is moving to ${papelizAppAddressMoveNewHostName} soon.`,
  appAddressMoveDetailLines: [
    'Vaults kept in this browser don’t move. Download a backup of each now (Download Backup, in its menu under Recent Vaults).',
    'To bring one back there: in Chrome or Edge, unzip it and open the folder with Open Vault. In other browsers, make a new vault, then Import from Zip; its notes come in as a folder.',
    'Vaults in a folder on your computer: open the folder there.',
    'Your AI keys and settings: enter them again there.',
  ],
}

// The development server's switch to show the notice on a local address:
// `?papeliz-app-address-move-notice=shown` shows it for this tab, `=off` stops. A build has no such
// switch: `import.meta.env.DEV` is false there.
const papelizAppAddressMoveNoticeDevSwitchParameterName = 'papeliz-app-address-move-notice'
const papelizAppAddressMoveNoticeDevSwitchStorageKey = 'papeliz:app-address-move-notice-dev-switch:v1'

function isPapelizAppAddressMoveNoticeDevSwitchOn(): boolean {
  if (!import.meta.env.DEV) return false
  try {
    const devSwitchParameter = new URLSearchParams(window.location.search).get(papelizAppAddressMoveNoticeDevSwitchParameterName)
    if (devSwitchParameter === 'off') sessionStorage.removeItem(papelizAppAddressMoveNoticeDevSwitchStorageKey)
    else if (devSwitchParameter === 'shown') sessionStorage.setItem(papelizAppAddressMoveNoticeDevSwitchStorageKey, 'shown')
    return sessionStorage.getItem(papelizAppAddressMoveNoticeDevSwitchStorageKey) === 'shown'
  } catch {
    return false
  }
}

export interface PapelizAppAddressMoveNoticePlace {
  appHostName: string
  isDesktopApp: boolean
  isMobileApp: boolean
  isDevSwitchOn: boolean
}

// Whether the notice belongs where the app runs: the web app on papeliz.com, or a local preview with
// the switch on. Never in the desktop or mobile apps.
export function isPapelizAppAddressMoveNoticeShownAt(appAddressMoveNoticePlace: PapelizAppAddressMoveNoticePlace): boolean {
  if (appAddressMoveNoticePlace.isDesktopApp || appAddressMoveNoticePlace.isMobileApp) return false
  return appAddressMoveNoticePlace.appHostName === papelizAppAddressMoveOldHostName || appAddressMoveNoticePlace.isDevSwitchOn
}

function readPapelizAppAddressMoveNoticePlace(): PapelizAppAddressMoveNoticePlace {
  return {
    appHostName: typeof window === 'undefined' ? '' : window.location.hostname,
    isDesktopApp: isPapelizDesktopApp,
    isMobileApp: isPapelizMobileApp,
    isDevSwitchOn: typeof window !== 'undefined' && isPapelizAppAddressMoveNoticeDevSwitchOn(),
  }
}

// Closing the notice keeps it closed for this tab's session, on the start screen and in every vault
// opened in it, reloads included. A new tab shows it again.
const papelizAppAddressMoveNoticeDismissedStorageKey = 'papeliz:app-address-move-notice-dismissed:v1'

function readPapelizAppAddressMoveNoticeDismissed(): boolean {
  try {
    return sessionStorage.getItem(papelizAppAddressMoveNoticeDismissedStorageKey) === 'dismissed'
  } catch {
    return false
  }
}

interface PapelizAppAddressMoveNoticeState {
  isAppAddressMoveNoticeShownHere: boolean
  isAppAddressMoveNoticeDismissed: boolean
  dismissAppAddressMoveNotice: () => void
}

export const usePapelizAppAddressMoveNoticeStore = create<PapelizAppAddressMoveNoticeState>()((setAppAddressMoveNoticeState) => {
  const isAppAddressMoveNoticeShownHere = isPapelizAppAddressMoveNoticeShownAt(readPapelizAppAddressMoveNoticePlace())
  return {
    isAppAddressMoveNoticeShownHere,
    isAppAddressMoveNoticeDismissed: isAppAddressMoveNoticeShownHere && readPapelizAppAddressMoveNoticeDismissed(),
    dismissAppAddressMoveNotice: () => {
      try {
        sessionStorage.setItem(papelizAppAddressMoveNoticeDismissedStorageKey, 'dismissed')
      } catch {
        // Storage blocked: it stays closed until the page reloads.
      }
      setAppAddressMoveNoticeState({ isAppAddressMoveNoticeDismissed: true })
    },
  }
})
