// A stand-in for the sign-in provider, for the browser test of a sign-in across the app's and the site's
// local addresses (papeliz-sync-sign-in-across-addresses.browser-test.ts). The real provider's sign-in
// page needs a person (an email code), so the test signs its own session tokens here, shaped as the
// provider's, and `webapp start sync-local` points the local Workers at this address instead
// (PAPELIZ_SYNC_LOCAL_BROWSER_TEST_SIGN_IN_PROVIDER_ORIGIN, build_tools/shared/launcher/papeliz-launcher.mjs).
//
// It listens on the loopback address only, with a key pair made at start and never written anywhere:
// - GET /.well-known/jwks.json: the public key, as the provider publishes its keys;
// - POST /papeliz-browser-test-sign-in-provider/session-tokens with `{ syncSignInSubject, syncSignInSessionId,
//   authorizedPartyOrigin }`: a session token for that user, signed in a minute ago, on that page's address.
//
// Usage: node browser-tests/papeliz-sync-sign-in-provider-browser-test-stand-in.mjs (port 14211)
import { Buffer } from 'node:buffer'
import { generateKeyPairSync, randomUUID, sign } from 'node:crypto'
import { createServer } from 'node:http'
import process from 'node:process'

const signInProviderStandInHost = '127.0.0.1'
const signInProviderStandInPort = 14211
const signInProviderStandInOrigin = `http://${signInProviderStandInHost}:${signInProviderStandInPort}`
const sessionTokensPath = '/papeliz-browser-test-sign-in-provider/session-tokens'
// The provider's session tokens last a minute.
const sessionTokenLifetimeSeconds = 60

const { publicKey: standInPublicKey, privateKey: standInPrivateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
const standInSigningKeyId = `papeliz-browser-test-${randomUUID()}`
const standInPublicKeySetText = JSON.stringify({ keys: [{ ...standInPublicKey.export({ format: 'jwk' }), kid: standInSigningKeyId, alg: 'RS256', use: 'sig' }] })

const encodeBase64Url = (jsonValue) => Buffer.from(JSON.stringify(jsonValue)).toString('base64url')

// Signed with RS256, as the provider does, carrying what the Account Worker checks: the issuer, the user,
// the session and that it's active, the page's address, the time the first factor was proved, and a
// lifetime within the provider's.
function signStandInSessionToken({ syncSignInSubject, syncSignInSessionId, authorizedPartyOrigin }) {
  const issuedAtSeconds = Math.floor(Date.now() / 1000)
  const sessionTokenHeader = { alg: 'RS256', typ: 'JWT', kid: standInSigningKeyId }
  const sessionTokenPayload = {
    iss: signInProviderStandInOrigin,
    sub: syncSignInSubject,
    sid: syncSignInSessionId,
    azp: authorizedPartyOrigin,
    sts: 'active',
    fva: [1, -1],
    iat: issuedAtSeconds,
    nbf: issuedAtSeconds,
    exp: issuedAtSeconds + sessionTokenLifetimeSeconds,
  }
  const sessionTokenSigningInput = `${encodeBase64Url(sessionTokenHeader)}.${encodeBase64Url(sessionTokenPayload)}`
  const sessionTokenSignature = sign('sha256', Buffer.from(sessionTokenSigningInput), standInPrivateKey).toString('base64url')
  return `${sessionTokenSigningInput}.${sessionTokenSignature}`
}

function readRequestBodyText(standInRequest) {
  return new Promise((resolve, reject) => {
    const bodyChunks = []
    standInRequest.on('data', (bodyChunk) => bodyChunks.push(bodyChunk))
    standInRequest.on('end', () => resolve(Buffer.concat(bodyChunks).toString('utf8')))
    standInRequest.on('error', reject)
  })
}

const isNonEmptyText = (candidateValue) => typeof candidateValue === 'string' && candidateValue.length > 0 && candidateValue.length <= 256

const signInProviderStandInServer = createServer(async (standInRequest, standInResponse) => {
  const standInRequestPath = new URL(standInRequest.url ?? '/', signInProviderStandInOrigin).pathname
  if (standInRequest.method === 'GET' && standInRequestPath === '/.well-known/jwks.json') {
    standInResponse.writeHead(200, { 'Content-Type': 'application/json' }).end(standInPublicKeySetText)
    return
  }
  if (standInRequest.method === 'POST' && standInRequestPath === sessionTokensPath) {
    let sessionTokenRequest = null
    try {
      sessionTokenRequest = JSON.parse(await readRequestBodyText(standInRequest))
    } catch {
      // Answered just below.
    }
    if (!isNonEmptyText(sessionTokenRequest?.syncSignInSubject) || !isNonEmptyText(sessionTokenRequest?.syncSignInSessionId) || !isNonEmptyText(sessionTokenRequest?.authorizedPartyOrigin)) {
      standInResponse.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Needs syncSignInSubject, syncSignInSessionId and authorizedPartyOrigin.')
      return
    }
    standInResponse.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ signInSessionToken: signStandInSessionToken(sessionTokenRequest) }))
    return
  }
  if (standInRequest.method === 'GET' && standInRequestPath === '/') {
    standInResponse.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' }).end('The browser test sign-in provider stand-in.')
    return
  }
  standInResponse.writeHead(404).end()
})

signInProviderStandInServer.listen(signInProviderStandInPort, signInProviderStandInHost, () => {
  console.log(`The browser test sign-in provider stand-in answers at ${signInProviderStandInOrigin}`)
})
const stopSignInProviderStandIn = () => signInProviderStandInServer.close(() => process.exit(0))
process.once('SIGINT', stopSignInProviderStandIn)
process.once('SIGTERM', stopSignInProviderStandIn)
