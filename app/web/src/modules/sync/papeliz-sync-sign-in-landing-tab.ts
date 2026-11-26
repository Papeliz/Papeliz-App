import { create } from 'zustand'
import type { PapelizSyncSignInLandingFields, PapelizSyncSignInLandingOutcome } from './papeliz-sync-engine-stand-in'

// The landing tab of a Sync sign-in. The app tab that starts a sign-in opens the website's sign-in page
// in a new tab, which ends by sending that tab to the app's address with the sign-in after `#`: the
// state and a one-time code, or why there is none. That tab is the landing tab:
// - before anything else of the app starts, it takes the fields and clears them from its address at
//   once, so the code isn't kept in its history (papeliz-webapp-entry.tsx);
// - it opens no vault and draws only its own screen (papeliz-sync-sign-in-landing-screen.tsx);
// - it passes the fields to the waiting app tab, which swaps the code, and says how that went.
// The fields' format and the passing belong to Sync (`virtual:papeliz-sync-engine`); a build without
// Sync clears them and says to sign in again.

// Every landing field's name starts with this. The quick check below runs before Sync's own code has
// loaded, so it looks only for this prefix; Sync's `hasPapelizSyncSignInLandingFields` then decides.
const papelizSyncSignInLandingFieldNamePrefix = 'papeliz-sync-sign-in-'

type PapelizSyncSignInLandingAddress = Pick<Location, 'hash' | 'pathname' | 'search'>
type PapelizSyncSignInLandingHistory = Pick<History, 'replaceState' | 'state'>

// The address's `#` when it may carry landing fields, cleared from the address at once; otherwise null,
// and the address is left alone.
export function takePapelizSyncSignInLandingHash(
  landingAddress: PapelizSyncSignInLandingAddress = window.location,
  landingHistory: PapelizSyncSignInLandingHistory = window.history,
): string | null {
  const landingHash = landingAddress.hash
  if (!landingHash.includes(papelizSyncSignInLandingFieldNamePrefix)) return null
  landingHistory.replaceState(landingHistory.state, '', `${landingAddress.pathname}${landingAddress.search}`)
  return landingHash
}

// Puts a `#` taken by mistake back, when Sync says it holds no landing field after all.
export function givePapelizSyncSignInLandingHashBack(
  landingHash: string,
  landingAddress: PapelizSyncSignInLandingAddress = window.location,
  landingHistory: PapelizSyncSignInLandingHistory = window.history,
): void {
  landingHistory.replaceState(landingHistory.state, '', `${landingAddress.pathname}${landingAddress.search}${landingHash}`)
}

// Where the landing tab is:
// - `handing-over`: passing the sign-in to the waiting app tab;
// - `signed-in`: that tab took the code and is signed in;
// - `sign-in-not-finished`: that tab took word that the sign-in didn't finish;
// - `continues-in-papeliz`: that tab took the code, and the sign-in goes on there (the plan's devices are all
//   signed in, and it asks which one to remove);
// - `not-acknowledged`: no Papeliz tab answered within 30 seconds;
// - `not-usable`: the fields aren't a sign-in this app can take (malformed, or no Sync in this build).
export type PapelizSyncSignInLandingStep = 'handing-over' | 'signed-in' | 'sign-in-not-finished' | 'continues-in-papeliz' | 'not-acknowledged' | 'not-usable'

// What the landing tab needs from Sync: `virtual:papeliz-sync-engine`, or a test's stand-in.
export interface PapelizSyncSignInLandingModule {
  readPapelizSyncSignInLandingFields(appLocationHash: string): PapelizSyncSignInLandingFields | null
  handOverPapelizSyncSignInFromLandingTab(signInLandingFields: PapelizSyncSignInLandingFields): Promise<PapelizSyncSignInLandingOutcome>
}

interface PapelizSyncSignInLandingState {
  signInLandingStep: PapelizSyncSignInLandingStep
}

export const usePapelizSyncSignInLandingStore = create<PapelizSyncSignInLandingState>()(() => ({ signInLandingStep: 'handing-over' }))

// Passes the sign-in on, once, and keeps the store's step up to date. Resolves with the last step.
export async function handOverPapelizSyncSignInLanding(landingHash: string, signInLandingModule: PapelizSyncSignInLandingModule): Promise<PapelizSyncSignInLandingStep> {
  const finishSignInLanding = (signInLandingStep: PapelizSyncSignInLandingStep): PapelizSyncSignInLandingStep => {
    usePapelizSyncSignInLandingStore.setState({ signInLandingStep })
    return signInLandingStep
  }
  const signInLandingFields = signInLandingModule.readPapelizSyncSignInLandingFields(landingHash)
  if (signInLandingFields === null) return finishSignInLanding('not-usable')
  usePapelizSyncSignInLandingStore.setState({ signInLandingStep: 'handing-over' })
  const signInLandingOutcome = await signInLandingModule.handOverPapelizSyncSignInFromLandingTab(signInLandingFields)
  if (signInLandingOutcome === 'not-acknowledged') return finishSignInLanding('not-acknowledged')
  if (signInLandingOutcome === 'continues-in-app') return finishSignInLanding('continues-in-papeliz')
  return finishSignInLanding('papelizSyncSignInHandOverCode' in signInLandingFields ? 'signed-in' : 'sign-in-not-finished')
}

// The steps after which the tab has nothing left to do and closes itself, where the browser allows it.
export function isPapelizSyncSignInLandingTabClosedAfter(signInLandingStep: PapelizSyncSignInLandingStep): boolean {
  return signInLandingStep === 'signed-in' || signInLandingStep === 'sign-in-not-finished' || signInLandingStep === 'continues-in-papeliz'
}
