import type { PapelizSyncEngine } from './papeliz-sync-engine-contract'

// What `loadPapelizSyncEngine()` from `virtual:papeliz-sync-engine` returns, in every build: the
// engine when the build has it. The type lives here, in a checked file, and the module's
// declaration (papeliz-sync-engine-virtual-module.d.ts) points to it.
export type PapelizSyncEngineLoadResult =
  | { papelizSyncEngineAvailability: 'not-in-this-build' }
  | { papelizSyncEngineAvailability: 'in-this-build'; papelizSyncEngine: PapelizSyncEngine }

// The sign-in hand-over's landing tab (papeliz-sync-sign-in-landing-tab.ts): what the website's sign-in
// page puts after `#` when it sends its tab to the app, the state with a one-time code or with why there
// is none, and what handing it to the waiting app tab came to.
export type PapelizSyncSignInLandingFailureReason = 'cancelled' | 'refused' | 'service-error'
export type PapelizSyncSignInLandingFields =
  | { papelizSyncSignInState: string; papelizSyncSignInHandOverCode: string }
  | { papelizSyncSignInState: string; syncSignInFailureReason: PapelizSyncSignInLandingFailureReason }
export type PapelizSyncSignInLandingOutcome = 'acknowledged' | 'continues-in-app' | 'not-acknowledged'

// `virtual:papeliz-sync-engine` in a build without the Sync engine: the screens then say Sync isn't
// part of this build, and nothing is sent to any Papeliz server.
export async function loadPapelizSyncEngine(): Promise<PapelizSyncEngineLoadResult> {
  return { papelizSyncEngineAvailability: 'not-in-this-build' }
}

// The `#` names the sign-in page uses, as the Sync protocol has them.
const papelizSyncSignInLandingFieldNamesForStandIn = ['papeliz-sync-sign-in-state', 'papeliz-sync-sign-in-code', 'papeliz-sync-sign-in-failure'] as const

// A build without Sync still clears a landing tab's fields, but has no sign-in waiting to take them: it
// reads none, and the landing tab says to sign in again from Papeliz.
export function hasPapelizSyncSignInLandingFields(appLocationHash: string): boolean {
  const landingFieldParameters = new URLSearchParams(appLocationHash.startsWith('#') ? appLocationHash.slice(1) : appLocationHash)
  return papelizSyncSignInLandingFieldNamesForStandIn.some((landingFieldName) => landingFieldParameters.has(landingFieldName))
}

export function readPapelizSyncSignInLandingFields(appLocationHash: string): PapelizSyncSignInLandingFields | null {
  void appLocationHash
  return null
}

export async function handOverPapelizSyncSignInFromLandingTab(signInLandingFields: PapelizSyncSignInLandingFields): Promise<PapelizSyncSignInLandingOutcome> {
  void signInLandingFields
  return 'not-acknowledged'
}
