import { afterEach, describe, expect, it, vi } from 'vitest'
import { openPapelizSyncNewTabFromClick } from './papeliz-sync-new-tab'
import { papelizSyncSignInWaitingWords } from './papeliz-sync-sign-in-copy-link'

// In Papeliz for Windows the sign-in opens in the computer's own browser: the app refuses the new window and
// hands it to that browser, so the page gets no window back, and the waiting step's words name the browser.

vi.mock('virtual:papeliz-desktop-platform-availability', () => ({ isPapelizDesktopApp: true }))

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('the sign-in waiting step in Papeliz for Windows', () => {
  it('counts the sign-in page as opened when the app gets no window back', () => {
    vi.stubGlobal('window', { open: () => null })
    expect(openPapelizSyncNewTabFromClick('https://papeliz.com/account/?papeliz-sync-sign-in=example')).toBe(true)
  })

  it('names the computer’s browser, and says a copied link works in any browser on this computer', () => {
    expect(papelizSyncSignInWaitingWords).toEqual({
      syncedVaultsWaitingTitle: 'Finish signing in in your browser',
      syncPageWaitingLead: 'Finish signing in in your browser.',
      accountWaitingTitle: 'Finish in your browser',
      signInPageDidNotOpenLead: 'Browser didn’t open?',
      linkCopiedLine: 'Paste it into a browser on this computer to sign in. It won’t work on another device.',
    })
  })
})
