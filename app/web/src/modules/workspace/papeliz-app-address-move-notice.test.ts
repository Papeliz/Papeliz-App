import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it } from 'vitest'
import { PapelizAppAddressMoveNotice, PapelizAppAddressMoveNoticeCard } from './papeliz-app-address-move-notice'
import {
  isPapelizAppAddressMoveNoticeShownAt,
  papelizAppAddressMoveNoticeWords,
  usePapelizAppAddressMoveNoticeStore,
  type PapelizAppAddressMoveNoticePlace,
} from './papeliz-app-address-move-notice-rules'

// The notice that the web app moves to app.papeliz.com: where it shows, what it says, and closing it.

const webAppOnOldAddress: PapelizAppAddressMoveNoticePlace = { appHostName: 'papeliz.com', isDesktopApp: false, isMobileApp: false, isDevSwitchOn: false }

describe('Where the move notice shows', () => {
  it('shows only for the web app on papeliz.com', () => {
    expect(isPapelizAppAddressMoveNoticeShownAt(webAppOnOldAddress)).toBe(true)
    expect(isPapelizAppAddressMoveNoticeShownAt({ ...webAppOnOldAddress, appHostName: 'app.papeliz.com' })).toBe(false)
    expect(isPapelizAppAddressMoveNoticeShownAt({ ...webAppOnOldAddress, appHostName: 'www.papeliz.com' })).toBe(false)
    expect(isPapelizAppAddressMoveNoticeShownAt({ ...webAppOnOldAddress, appHostName: 'localhost' })).toBe(false)
  })

  it('never shows in the desktop or mobile apps, even with the local switch on', () => {
    expect(isPapelizAppAddressMoveNoticeShownAt({ ...webAppOnOldAddress, isDesktopApp: true })).toBe(false)
    expect(isPapelizAppAddressMoveNoticeShownAt({ ...webAppOnOldAddress, isMobileApp: true })).toBe(false)
    expect(isPapelizAppAddressMoveNoticeShownAt({ appHostName: 'tauri.localhost', isDesktopApp: true, isMobileApp: false, isDevSwitchOn: true })).toBe(false)
  })

  it('shows on a local address only with the development switch on', () => {
    expect(isPapelizAppAddressMoveNoticeShownAt({ ...webAppOnOldAddress, appHostName: 'localhost', isDevSwitchOn: true })).toBe(true)
  })
})

describe('What the move notice says', () => {
  it('names the new address with no day, then what to do for each kind of vault and the keys', () => {
    expect(papelizAppAddressMoveNoticeWords.appAddressMoveHeadline).toBe('Papeliz is moving to app.papeliz.com soon.')
    expect(papelizAppAddressMoveNoticeWords.appAddressMoveDetailLines).toEqual([
      'Vaults kept in this browser don’t move. Download a backup of each now (Download Backup, in its menu under Recent Vaults).',
      'To bring one back there: in Chrome or Edge, unzip it and open the folder with Open Vault. In other browsers, make a new vault, then Import from Zip; its notes come in as a folder.',
      'Vaults in a folder on your computer: open the folder there.',
      'Your AI keys and settings: enter them again there.',
    ])
  })
})

describe('The move notice on screen', () => {
  const startingNoticeState = usePapelizAppAddressMoveNoticeStore.getState()
  afterEach(() => usePapelizAppAddressMoveNoticeStore.setState(startingNoticeState, true))

  it('isn’t there off papeliz.com', () => {
    expect(startingNoticeState.isAppAddressMoveNoticeShownHere).toBe(false)
    expect(renderToStaticMarkup(createElement(PapelizAppAddressMoveNotice))).toBe('')
  })

  function renderNoticeCard(isAppAddressMoveDetailShown: boolean): string {
    return renderToStaticMarkup(
      createElement(PapelizAppAddressMoveNoticeCard, {
        appAddressMoveNoticeWords: papelizAppAddressMoveNoticeWords,
        isAppAddressMoveDetailShown,
        onAppAddressMoveDetailToggle: () => undefined,
        onAppAddressMoveNoticeDismiss: () => undefined,
      }),
    )
  }

  it('is one line, the headline with What to Do and Dismiss, its lines kept closed', () => {
    const closedNoticeMarkup = renderNoticeCard(false)
    expect(closedNoticeMarkup).toContain('aria-label="Papeliz is moving"')
    expect(closedNoticeMarkup).toContain('Papeliz is moving to app.papeliz.com soon.')
    expect(closedNoticeMarkup).toMatch(/aria-expanded="false"[^>]*>What to Do</)
    expect(closedNoticeMarkup).toContain('aria-label="Dismiss"')
    expect(closedNoticeMarkup).toMatch(/<ul[^>]*hidden=""/)
  })

  it('opens what to do for each kind of vault and the keys', () => {
    const openNoticeMarkup = renderNoticeCard(true)
    expect(openNoticeMarkup).toMatch(/aria-expanded="true"[^>]*>Hide</)
    expect(openNoticeMarkup).not.toMatch(/<ul[^>]*hidden=""/)
    expect(openNoticeMarkup).toContain('unzip it and open the folder with Open Vault')
    expect(openNoticeMarkup).toContain('Vaults in a folder on your computer: open the folder there.')
  })

  it('stays closed once dismissed', () => {
    usePapelizAppAddressMoveNoticeStore.setState({ isAppAddressMoveNoticeShownHere: true, isAppAddressMoveNoticeDismissed: false })
    usePapelizAppAddressMoveNoticeStore.getState().dismissAppAddressMoveNotice()
    expect(usePapelizAppAddressMoveNoticeStore.getState().isAppAddressMoveNoticeDismissed).toBe(true)
  })
})
