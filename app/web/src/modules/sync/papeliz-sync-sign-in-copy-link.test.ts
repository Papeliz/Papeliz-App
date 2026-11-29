import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PapelizSyncSignInPageLinks, PapelizSyncWaitingSignInLinks } from './papeliz-sync-blocked-sign-in-links'
import { createPapelizSyncFakeEngine } from './papeliz-sync-fake-engine'
import { cancelPapelizSyncSignIn, resetPapelizSyncFlowsForTests, startPapelizSyncSignInFromClick, usePapelizSyncFlowStore } from './papeliz-sync-flow-store'
import { openPapelizSyncNewTabFromClick } from './papeliz-sync-new-tab'
import { papelizSyncSignInCopyLinkWords, papelizSyncSignInWaitingWords, PapelizSyncSignInCopyLinkLine } from './papeliz-sync-sign-in-copy-link'
import { PapelizSyncSyncedVaultsSignInStep } from './papeliz-sync-synced-vaults-page'

// Copy Link while a sign-in waits, on the web: the waiting sign-in's address is kept for it, every place a
// sign-in waits offers it, and its copied line says the link works only in another tab of this browser.

const exampleSyncSignInPageUrl = 'https://papeliz.com/account/?papeliz-sync-sign-in=example'
let isTestTabBlocked = false

beforeEach(() => {
  resetPapelizSyncFlowsForTests()
  isTestTabBlocked = false
  vi.stubGlobal('window', {
    open: () => (isTestTabBlocked ? null : { set opener(_newOpener: unknown) {}, location: { replace: () => undefined }, close: () => undefined }),
  })
})

afterEach(() => {
  resetPapelizSyncFlowsForTests()
  vi.unstubAllGlobals()
})

describe('the waiting sign-in’s address', () => {
  it('is kept while a sign-in waits, its tab blocked or not, and goes when it ends or is cancelled', async () => {
    const papelizSyncFakeEngine = createPapelizSyncFakeEngine({ fakeEngineScenario: 'signed-out' })
    const finishedSignIn = startPapelizSyncSignInFromClick(papelizSyncFakeEngine, null, 'sync-page')
    expect(usePapelizSyncFlowStore.getState().waitingSyncSignInPageUrl).toBe('about:blank#papeliz-sync-fake-sign-in')
    expect(usePapelizSyncFlowStore.getState().blockedSyncSignInPageUrl).toBeNull()
    papelizSyncFakeEngine.finishFakeSyncSignIn()
    await finishedSignIn
    expect(usePapelizSyncFlowStore.getState().waitingSyncSignInPageUrl).toBeNull()

    isTestTabBlocked = true
    const blockedSignIn = startPapelizSyncSignInFromClick(papelizSyncFakeEngine, null, 'sync-page')
    expect(usePapelizSyncFlowStore.getState().waitingSyncSignInPageUrl).toBe('about:blank#papeliz-sync-fake-sign-in')
    expect(usePapelizSyncFlowStore.getState().blockedSyncSignInPageUrl).toBe('about:blank#papeliz-sync-fake-sign-in')
    cancelPapelizSyncSignIn()
    await blockedSignIn
    expect(usePapelizSyncFlowStore.getState().waitingSyncSignInPageUrl).toBeNull()
  })

  it('opens the sign-in page from the click, and says when the browser blocked it', () => {
    expect(openPapelizSyncNewTabFromClick(exampleSyncSignInPageUrl)).toBe(true)
    isTestTabBlocked = true
    expect(openPapelizSyncNewTabFromClick(exampleSyncSignInPageUrl)).toBe(false)
  })
})

describe('Copy Link where a sign-in waits', () => {
  it('sits beside Open the Sign-In Page on the Synced Vaults page while a sign-in waits, and not before', () => {
    const renderWaitingStep = (waitingSyncSignInPageUrl: string | null) =>
      renderToStaticMarkup(
        createElement(PapelizSyncSyncedVaultsSignInStep, { syncedVaultsSignInStep: 'waiting-for-sign-in', blockedSyncSignInPageUrl: null, waitingSyncSignInPageUrl, onSignInClick: () => undefined }),
      )
    expect(renderWaitingStep(null)).not.toContain('>Copy Link</button>')
    const waitingStepMarkup = renderWaitingStep(exampleSyncSignInPageUrl)
    expect(waitingStepMarkup).toContain('Finish Signing In in the New Tab')
    expect(waitingStepMarkup).toContain('Tab didn’t open? <button')
    expect(waitingStepMarkup.indexOf('>Open the Sign-In Page</button>')).toBeLessThan(waitingStepMarkup.indexOf('>Copy Link</button>'))
  })

  // The opened tab's line and the store's waiting address are checked in a real browser
  // (browser-tests/papeliz-sync-sign-in-copy-link.browser-test.ts): server markup reads a store as it started.
  it('shows nothing while no sign-in waits, and the blocked tab’s links with Copy Link when the browser blocked it', () => {
    expect(renderToStaticMarkup(createElement(PapelizSyncWaitingSignInLinks, { signInLinksAlignment: 'from-left-edge' }))).toBe('')
    const blockedTabMarkup = renderToStaticMarkup(createElement(PapelizSyncSignInPageLinks, { syncSignInPageUrl: exampleSyncSignInPageUrl }))
    expect(blockedTabMarkup).toContain('Your browser blocked the sign-in tab.')
    expect(blockedTabMarkup).toContain('>Copy Link</button>')
    expect(blockedTabMarkup).toContain('>Sign In</a>')
  })

  it('shows nothing in the line while no sign-in waits', () => {
    expect(renderToStaticMarkup(createElement(PapelizSyncSignInCopyLinkLine, {}))).toBe('')
  })
})

describe('Copy Link’s words on the web', () => {
  it('says the link works only in another tab of this browser, in Title Case labels', () => {
    expect(papelizSyncSignInCopyLinkWords.copyLinkButtonLabel).toBe('Copy Link')
    expect(papelizSyncSignInWaitingWords.signInPageDidNotOpenLead).toBe('Tab didn’t open?')
    expect(papelizSyncSignInWaitingWords.linkCopiedLine).toBe('Paste it into another tab in this browser to sign in. It won’t work in another browser or on another device.')
    expect(papelizSyncSignInWaitingWords.accountWaitingTitle).toBe('Finish in the New Tab')
  })
})
