// Automated checks verifying desktop/mobile Tauri CSP parity and hardened webapp Worker headers:
//   node --test build_tools/webapp/papeliz-webapp-content-security-policy.test.mjs
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'
import {
  buildPapelizDesktopContentSecurityPolicy,
  buildPapelizMobileContentSecurityPolicy,
  buildPapelizWebappContentSecurityPolicy,
} from './papeliz-webapp-content-security-policy.mjs'
import {
  buildPapelizWebappWorkerHeadersText,
  buildPapelizWebappWorkerRedirectsText,
} from './papeliz-webapp-worker-headers.mjs'

const repositoryRootPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')

function readTauriConfigCsp(tauriConfigRelativePath) {
  const tauriConfigJson = JSON.parse(readFileSync(path.join(repositoryRootPath, tauriConfigRelativePath), 'utf8'))
  return tauriConfigJson?.app?.security?.csp
}

describe('Tauri desktop and mobile Content-Security-Policy parity', () => {
  it('embeds the canonical production desktop CSP directly in app/desktop/tauri.conf.json', () => {
    const desktopConfiguredCsp = readTauriConfigCsp('app/desktop/tauri.conf.json')
    assert.equal(typeof desktopConfiguredCsp, 'string')
    assert.ok(desktopConfiguredCsp.length > 0)
    assert.equal(desktopConfiguredCsp, buildPapelizDesktopContentSecurityPolicy())
  })

  it('keeps app/mobile/tauri.conf.json strictly identical to buildPapelizMobileContentSecurityPolicy()', () => {
    const mobileConfiguredCsp = readTauriConfigCsp('app/mobile/tauri.conf.json')
    assert.equal(typeof mobileConfiguredCsp, 'string')
    assert.ok(mobileConfiguredCsp.length > 0)
    assert.equal(mobileConfiguredCsp, buildPapelizMobileContentSecurityPolicy())
    assert.equal(mobileConfiguredCsp, buildPapelizDesktopContentSecurityPolicy())
  })
})

describe('webapp Worker response headers and redirects', () => {
  it('emits hardened CSP frame-ancestors none, no-referrer, and HSTS headers', () => {
    const workerHeadersText = buildPapelizWebappWorkerHeadersText()
    assert.ok(workerHeadersText.includes('X-Content-Type-Options: nosniff'))
    assert.ok(workerHeadersText.includes('Referrer-Policy: no-referrer'))
    assert.ok(workerHeadersText.includes('Strict-Transport-Security: max-age=31536000; includeSubDomains'))
    assert.ok(workerHeadersText.includes(`Content-Security-Policy: ${buildPapelizWebappContentSecurityPolicy()}; frame-ancestors 'none'`))
    assert.ok(workerHeadersText.includes('Permissions-Policy: camera=(), microphone=(self), geolocation=()'))
    assert.equal(workerHeadersText.includes("frame-ancestors 'self'"), false)
    assert.equal(workerHeadersText.includes('strict-origin-when-cross-origin'), false)
  })

  it('keeps legacy /app redirects pointing to app.papeliz.com', () => {
    const workerRedirectsText = buildPapelizWebappWorkerRedirectsText()
    assert.ok(workerRedirectsText.includes('/app https://app.papeliz.com/ 301'))
    assert.ok(workerRedirectsText.includes('/app/* https://app.papeliz.com/ 301'))
  })
})
