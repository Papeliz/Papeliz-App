import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import * as papelizSyncEngineStandIn from './papeliz-sync-engine-stand-in'
import type { PapelizSyncSignInLandingFields, PapelizSyncSignInLandingOutcome } from './papeliz-sync-engine-stand-in'
import { describePapelizSyncSignInFailure } from './papeliz-sync-screen-words'
import { PapelizSyncSignInLandingCard } from './papeliz-sync-sign-in-landing-screen'
import {
  givePapelizSyncSignInLandingHashBack,
  handOverPapelizSyncSignInLanding,
  isPapelizSyncSignInLandingTabClosedAfter,
  takePapelizSyncSignInLandingHash,
  usePapelizSyncSignInLandingStore,
  type PapelizSyncSignInLandingModule,
} from './papeliz-sync-sign-in-landing-tab'

// The landing tab of a Sync sign-in: its `#` taken and cleared before the app starts, the sign-in passed
// to the waiting tab through Sync's code, and what its screen then says.

const testSignInState = 'A'.repeat(43)
const testHandOverCode = 'B'.repeat(43)

function createTestLandingAddress(landingHash: string) {
  const replacedAddresses: string[] = []
  return {
    landingAddress: { hash: landingHash, pathname: '/', search: '?papeliz-sync-fake-engine=on' },
    landingHistory: { state: null, replaceState: (_historyState: unknown, _unusedTitle: string, replacedAddress?: string | URL | null) => void replacedAddresses.push(String(replacedAddress)) },
    replacedAddresses,
  }
}

function createTestLandingModule(signInLandingFields: PapelizSyncSignInLandingFields | null, signInLandingOutcome: PapelizSyncSignInLandingOutcome) {
  const handedOverFields: PapelizSyncSignInLandingFields[] = []
  const signInLandingModule: PapelizSyncSignInLandingModule = {
    readPapelizSyncSignInLandingFields: () => signInLandingFields,
    handOverPapelizSyncSignInFromLandingTab: async (landingFields) => {
      handedOverFields.push(landingFields)
      return signInLandingOutcome
    },
  }
  return { signInLandingModule, handedOverFields }
}

describe('The landing tab’s address', () => {
  it('takes a `#` with sign-in fields and clears it from the address at once, keeping the rest', () => {
    const landingHash = `#papeliz-sync-sign-in-state=${testSignInState}&papeliz-sync-sign-in-code=${testHandOverCode}`
    const { landingAddress, landingHistory, replacedAddresses } = createTestLandingAddress(landingHash)
    expect(takePapelizSyncSignInLandingHash(landingAddress, landingHistory)).toBe(landingHash)
    expect(replacedAddresses).toEqual(['/?papeliz-sync-fake-engine=on'])
  })

  it('leaves any other address alone, and puts a `#` back when Sync says it isn’t a landing after all', () => {
    const { landingAddress, landingHistory, replacedAddresses } = createTestLandingAddress('#notes/inbox')
    expect(takePapelizSyncSignInLandingHash(landingAddress, landingHistory)).toBeNull()
    expect(takePapelizSyncSignInLandingHash({ ...landingAddress, hash: '' }, landingHistory)).toBeNull()
    expect(replacedAddresses).toEqual([])
    givePapelizSyncSignInLandingHashBack('#papeliz-sync-sign-in-elsewhere=1', landingAddress, landingHistory)
    expect(replacedAddresses).toEqual(['/?papeliz-sync-fake-engine=on#papeliz-sync-sign-in-elsewhere=1'])
  })
})

describe('Passing the sign-in on', () => {
  it('says signed in once the waiting tab took the code, and closes itself after', async () => {
    const codeFields = { papelizSyncSignInState: testSignInState, papelizSyncSignInHandOverCode: testHandOverCode }
    const { signInLandingModule, handedOverFields } = createTestLandingModule(codeFields, 'acknowledged')
    expect(await handOverPapelizSyncSignInLanding('#landing', signInLandingModule)).toBe('signed-in')
    expect(handedOverFields).toEqual([codeFields])
    expect(usePapelizSyncSignInLandingStore.getState().signInLandingStep).toBe('signed-in')
    expect(isPapelizSyncSignInLandingTabClosedAfter('signed-in')).toBe(true)
  })

  it('says the sign-in didn’t finish once the waiting tab took a failure, and closes itself after', async () => {
    const { signInLandingModule } = createTestLandingModule({ papelizSyncSignInState: testSignInState, syncSignInFailureReason: 'cancelled' }, 'acknowledged')
    expect(await handOverPapelizSyncSignInLanding('#landing', signInLandingModule)).toBe('sign-in-not-finished')
    expect(isPapelizSyncSignInLandingTabClosedAfter('sign-in-not-finished')).toBe(true)
  })

  it('sends the person back to Papeliz when the sign-in goes on in the waiting tab, and closes itself after', async () => {
    const { signInLandingModule } = createTestLandingModule({ papelizSyncSignInState: testSignInState, papelizSyncSignInHandOverCode: testHandOverCode }, 'continues-in-app')
    expect(await handOverPapelizSyncSignInLanding('#landing', signInLandingModule)).toBe('continues-in-papeliz')
    expect(usePapelizSyncSignInLandingStore.getState().signInLandingStep).toBe('continues-in-papeliz')
    expect(isPapelizSyncSignInLandingTabClosedAfter('continues-in-papeliz')).toBe(true)
  })

  it('says to sign in again when no tab answered, or when the fields aren’t a sign-in, and stays open', async () => {
    const { signInLandingModule } = createTestLandingModule({ papelizSyncSignInState: testSignInState, papelizSyncSignInHandOverCode: testHandOverCode }, 'not-acknowledged')
    expect(await handOverPapelizSyncSignInLanding('#landing', signInLandingModule)).toBe('not-acknowledged')
    const { signInLandingModule: malformedLandingModule, handedOverFields } = createTestLandingModule(null, 'acknowledged')
    expect(await handOverPapelizSyncSignInLanding('#landing', malformedLandingModule)).toBe('not-usable')
    expect(handedOverFields).toEqual([])
    expect(isPapelizSyncSignInLandingTabClosedAfter('not-acknowledged')).toBe(false)
    expect(isPapelizSyncSignInLandingTabClosedAfter('not-usable')).toBe(false)
  })

  it('in a build without Sync, clears the fields but reads none, so it says to sign in again', async () => {
    const landingHash = `#papeliz-sync-sign-in-state=${testSignInState}&papeliz-sync-sign-in-code=${testHandOverCode}`
    expect(papelizSyncEngineStandIn.hasPapelizSyncSignInLandingFields(landingHash)).toBe(true)
    expect(papelizSyncEngineStandIn.hasPapelizSyncSignInLandingFields('#papeliz-sync-sign-in-failure=cancelled')).toBe(true)
    expect(papelizSyncEngineStandIn.hasPapelizSyncSignInLandingFields('#notes')).toBe(false)
    expect(await handOverPapelizSyncSignInLanding(landingHash, papelizSyncEngineStandIn)).toBe('not-usable')
  })
})

describe('The landing tab’s screen', () => {
  function renderLandingCard(signInLandingStep: Parameters<typeof PapelizSyncSignInLandingCard>[0]['signInLandingStep']): string {
    return renderToStaticMarkup(createElement(PapelizSyncSignInLandingCard, { signInLandingStep, onOpenPapeliz: () => undefined }))
  }

  it('says what became of the sign-in, with Open Papeliz only when it has to be done again', () => {
    expect(renderLandingCard('handing-over')).toContain('Finishing Your Sign-In')
    expect(renderLandingCard('signed-in')).toContain('Your Papeliz tab is signed in to Papeliz Sync. You can close this tab.')
    expect(renderLandingCard('sign-in-not-finished')).toContain('Signing In Didn’t Finish')
    expect(renderLandingCard('not-acknowledged')).toContain('No Papeliz tab took this sign-in, so it didn’t finish.')
    expect(renderLandingCard('not-usable')).toContain('This sign-in can’t be used here.')
    // Not a failure: no "sign in again", and the sign-in finishes in the Papeliz tab.
    const continuesInPapelizCard = renderLandingCard('continues-in-papeliz')
    expect(continuesInPapelizCard).toContain('Finish in Papeliz')
    expect(continuesInPapelizCard).toContain('Your Papeliz tab has one more step to sign you in. You can close this tab.')
    expect(continuesInPapelizCard).not.toContain('Sign In Again')
    expect(continuesInPapelizCard).not.toContain('sign in again')
    for (const signInLandingStep of ['handing-over', 'signed-in', 'sign-in-not-finished', 'continues-in-papeliz'] as const) expect(renderLandingCard(signInLandingStep)).not.toContain('Open Papeliz')
    for (const signInLandingStep of ['not-acknowledged', 'not-usable'] as const) expect(renderLandingCard(signInLandingStep)).toContain('Open Papeliz')
  })
})

describe('The waiting tab’s words for a sign-in that didn’t finish', () => {
  it('uses its own words for each reason, and the engine’s message when there is none', () => {
    expect(describePapelizSyncSignInFailure('The sign-in page refused the sign-in.', 'refused')).toBe('Signing in didn’t finish: Papeliz Sync refused it. Try again in a moment.')
    expect(describePapelizSyncSignInFailure('x', 'service-error')).toBe('Signing in didn’t finish: the sign-in page couldn’t reach Papeliz Sync. Try again in a moment.')
    expect(describePapelizSyncSignInFailure('x', 'hand-over-code-refused')).toBe('Signing in didn’t finish: it had ended or was used already. Sign in again.')
    expect(describePapelizSyncSignInFailure('You’re offline.', undefined)).toBe('Signing in didn’t finish: You’re offline.')
  })
})
