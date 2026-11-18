import '@fontsource/figtree/400.css'
import '@fontsource/figtree/500.css'
import '@fontsource/figtree/600.css'
import '@fontsource/figtree/700.css'
import '@fontsource/jetbrains-mono/400.css'
import '@fontsource/jetbrains-mono/700.css'
import './papeliz-webapp.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { givePapelizSyncSignInLandingHashBack, handOverPapelizSyncSignInLanding, takePapelizSyncSignInLandingHash, usePapelizSyncSignInLandingStore } from './modules/sync/papeliz-sync-sign-in-landing-tab'
import { showPapelizConsoleWarning } from './modules/ui/papeliz-console-warning'
import { applyPapelizThemePreference, followPapelizThemePreferenceFromOtherTabs, loadPapelizThemePreference, usePapelizThemeStore } from './modules/ui/papeliz-theme'
import { PapelizWebappStart } from './papeliz-webapp'

const papelizWebappRootElement = document.getElementById('papeliz-webapp-root')
if (papelizWebappRootElement === null) throw new Error('The page is missing #papeliz-webapp-root.')
const papelizWebappReactRoot = createRoot(papelizWebappRootElement)
const papelizWebappStartedAtMilliseconds = performance.now()

function drawPapelizWebappStart(isPapelizThemePreferenceRead: boolean) {
  papelizWebappReactRoot.render(
    <StrictMode>
      <PapelizWebappStart isPapelizThemePreferenceRead={isPapelizThemePreferenceRead} papelizWebappStartedAtMilliseconds={papelizWebappStartedAtMilliseconds} />
    </StrictMode>,
  )
}

// The opening screen shows at once, so the page is never blank while the app starts. The saved theme
// is applied before the app draws under it (public/papeliz-theme-boot.js already set the theme shared
// with the website before the first paint), and a choice made in another tab, of the app or of the
// website, follows.
async function startPapelizWebapp() {
  drawPapelizWebappStart(false)
  const papelizThemePreference = await loadPapelizThemePreference()
  applyPapelizThemePreference(papelizThemePreference)
  usePapelizThemeStore.setState({ papelizThemePreference })
  followPapelizThemePreferenceFromOtherTabs()
  // "Match this device" follows the device when it switches between light and dark.
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    applyPapelizThemePreference(usePapelizThemeStore.getState().papelizThemePreference)
  })
  drawPapelizWebappStart(true)
}

// A tab the website's sign-in page sent back with a Sync sign-in after `#` is that sign-in's landing tab.
// Its `#` is taken from the address before anything else runs, so the one-time code isn't kept there.
// It opens no vault: it draws only its own screen, passes the sign-in to the Papeliz tab waiting for it,
// and says how that went. Sync's code decides whether the fields are a landing at all; if not, the `#`
// goes back and the app starts as usual.
async function startPapelizSyncSignInLandingTab(papelizSyncSignInLandingHash: string) {
  let signInLandingModule: typeof import('virtual:papeliz-sync-engine') | null = null
  try {
    signInLandingModule = await import('virtual:papeliz-sync-engine')
  } catch {
    // Sync's code didn't load (offline, say): the screen says to sign in again from Papeliz.
  }
  if (signInLandingModule !== null && !signInLandingModule.hasPapelizSyncSignInLandingFields(papelizSyncSignInLandingHash)) {
    givePapelizSyncSignInLandingHashBack(papelizSyncSignInLandingHash)
    await startPapelizWebapp()
    return
  }
  applyPapelizThemePreference(await loadPapelizThemePreference())
  const { PapelizSyncSignInLandingScreen } = await import('./modules/sync/papeliz-sync-sign-in-landing-screen')
  papelizWebappReactRoot.render(
    <StrictMode>
      <PapelizSyncSignInLandingScreen />
    </StrictMode>,
  )
  if (signInLandingModule === null) usePapelizSyncSignInLandingStore.setState({ signInLandingStep: 'not-usable' })
  else await handOverPapelizSyncSignInLanding(papelizSyncSignInLandingHash, signInLandingModule)
}

showPapelizConsoleWarning()
const papelizSyncSignInLandingHash = takePapelizSyncSignInLandingHash()
if (papelizSyncSignInLandingHash === null) void startPapelizWebapp()
else void startPapelizSyncSignInLandingTab(papelizSyncSignInLandingHash)
