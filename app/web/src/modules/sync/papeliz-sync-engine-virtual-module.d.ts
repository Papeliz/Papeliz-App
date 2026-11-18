// The Sync engine, from the build (build_tools/webapp/papeliz-sync-engine-vite-plugin.mjs): the
// engine itself when the build has it, otherwise the stand-in (papeliz-sync-engine-stand-in.ts),
// which reports Sync as not part of this build. Import it with `import('virtual:papeliz-sync-engine')`,
// so it loads as its own chunk only when the screens need it.
declare module 'virtual:papeliz-sync-engine' {
  export type PapelizSyncEngineLoadResult = import('./papeliz-sync-engine-stand-in').PapelizSyncEngineLoadResult

  export function loadPapelizSyncEngine(): Promise<PapelizSyncEngineLoadResult>

  // The sign-in hand-over's landing tab, which needs no engine: the website's sign-in page sends its tab
  // to the app with the sign-in after `#`, and this tab passes it to the app tab waiting for it.
  export type PapelizSyncSignInLandingFields = import('./papeliz-sync-engine-stand-in').PapelizSyncSignInLandingFields
  export type PapelizSyncSignInLandingOutcome = import('./papeliz-sync-engine-stand-in').PapelizSyncSignInLandingOutcome

  export function hasPapelizSyncSignInLandingFields(appLocationHash: string): boolean
  export function readPapelizSyncSignInLandingFields(appLocationHash: string): PapelizSyncSignInLandingFields | null
  export function handOverPapelizSyncSignInFromLandingTab(signInLandingFields: PapelizSyncSignInLandingFields): Promise<PapelizSyncSignInLandingOutcome>
}

// Whether this build has the Sync engine, switched on, read at build time without loading the
// engine (the same plugin). The start screen shows Synced Vaults only then.
declare module 'virtual:papeliz-sync-engine-availability' {
  export const isPapelizSyncEngineInThisBuild: boolean
}
