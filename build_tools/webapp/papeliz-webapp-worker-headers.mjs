#!/usr/bin/env node
// Writes the two rule files for the webapp's own Cloudflare Worker (app/web/wrangler.jsonc), beside
// the built app at the root of app/web/dist/: the response headers (_headers) and the redirects
// (_redirects). The host reads both only at the top of what it serves, and serves neither as a file.
//
// The app's Content-Security-Policy goes out as a header on every file. The page also carries it as
// a `<meta>` tag, but a dedicated worker (the sync thread, search, PDF export, the browser vault's
// file writer) takes its policy only from its own script's response, never from the page, so without
// the header those workers would run with no policy at all. A script loaded by a page or a worker
// ignores a policy header on its own response, so the header changes nothing else. It adds
// frame-ancestors, which a `<meta>` policy can't set.
//
// The Permissions-Policy lets only the app's own page ask for the microphone, which it does when
// the assistant's Record is pressed, to transcribe speech. No frame may use it, and the camera and
// location stay off.
//
// The redirects: the app used to be served at papeliz.com/app/. While a route from that address still
// reaches this Worker, `/app` and everything under it go to the root of app.papeliz.com, as the
// website's own redirects send them once that route is gone. On app.papeliz.com itself they only send a
// stray /app/ address to the app. A redirect is answered before any header or file.
//
// Run after the webapp build; the root `webapp:build` script does.
// Usage: node build_tools/webapp/papeliz-webapp-worker-headers.mjs

import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildPapelizWebappContentSecurityPolicy } from './papeliz-webapp-content-security-policy.mjs'
import { papelizWebappSiteOriginVariableName } from './papeliz-sync-engine-vite-plugin.mjs'

const papelizRepositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const webappWorkerAssetsDirectory = path.join(papelizRepositoryRoot, 'app', 'web', 'dist')
const papelizWebappProductionOrigin = 'https://app.papeliz.com'
const papelizSiteProductionOrigin = 'https://papeliz.com'

export function buildPapelizWebappWorkerHeadersText() {
  return `# Response headers for the webapp's Worker (app/web/wrangler.jsonc). Written by
# build_tools/webapp/papeliz-webapp-worker-headers.mjs after each build.

/*
  X-Content-Type-Options: nosniff
  Referrer-Policy: no-referrer
  Strict-Transport-Security: max-age=31536000; includeSubDomains
  Content-Security-Policy: ${buildPapelizWebappContentSecurityPolicy()}; frame-ancestors 'none'
  Permissions-Policy: camera=(), microphone=(self), geolocation=()

/assets/*
  Cache-Control: public, max-age=31536000, immutable

/papeliz-web-app-version.json
  Cache-Control: no-cache
`
}

export function buildPapelizWebappWorkerRedirectsText() {
  return `# Redirects for the webapp's Worker (app/web/wrangler.jsonc). Written by
# build_tools/webapp/papeliz-webapp-worker-headers.mjs after each build.
/app ${papelizWebappProductionOrigin}/ 301
/app/* ${papelizWebappProductionOrigin}/ 301
`
}

export function writePapelizWebappWorkerHeadersAndRedirects({
  assetsDirectory = webappWorkerAssetsDirectory,
  builtSiteOrigin = process.env[papelizWebappSiteOriginVariableName],
} = {}) {
  const indexHtmlPath = path.join(assetsDirectory, 'index.html')
  // The web build loads its files from the root (/assets/), never from /app/assets/, which is the desktop
  // and mobile builds' layout (app/web/vite.config.ts).
  if (!existsSync(indexHtmlPath) || !readFileSync(indexHtmlPath, 'utf8').includes('"/assets/')) {
    console.error(' [error] app/web/dist/index.html is missing or does not load its files from /assets/; build the webapp first (pnpm run webapp:build).')
    process.exit(1)
  }
  // The build just made ran with this script's environment, and Vite builds any VITE_ variable into the
  // app. This build is for app.papeliz.com, which signs in on papeliz.com, so a local site address (the
  // launcher hands one only to its dev servers) must not be in it.
  if (builtSiteOrigin !== undefined && builtSiteOrigin !== '' && builtSiteOrigin !== papelizSiteProductionOrigin) {
    console.error(` [error] ${papelizWebappSiteOriginVariableName} is set to another address than ${papelizSiteProductionOrigin}, so this build would sign in there. Clear it and build again.`)
    process.exit(1)
  }
  writeFileSync(path.join(assetsDirectory, '_headers'), buildPapelizWebappWorkerHeadersText())
  writeFileSync(path.join(assetsDirectory, '_redirects'), buildPapelizWebappWorkerRedirectsText())
  console.log(' [ready] app/web/dist/_headers and _redirects written for the webapp Worker.')
}

const isDirectWorkerHeadersScriptExecution =
  process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)

if (isDirectWorkerHeadersScriptExecution) {
  writePapelizWebappWorkerHeadersAndRedirects()
}
