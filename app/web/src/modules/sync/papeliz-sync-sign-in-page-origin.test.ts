import { describe, expect, it } from 'vitest'
import { readPapelizSyncServiceOrigin, readPapelizSyncSignInPageOrigin } from './papeliz-sync-sign-in-page-origin'

// The sign-in page's address: the website's, or the local site's when the launcher names one.

describe('The Sync sign-in page’s address', () => {
  it('is the website without a configured address', () => {
    expect(readPapelizSyncSignInPageOrigin(undefined)).toBe('https://papeliz.com')
    expect(readPapelizSyncSignInPageOrigin('')).toBe('https://papeliz.com')
    expect(readPapelizSyncSignInPageOrigin('   ')).toBe('https://papeliz.com')
  })

  it('takes the local site’s origin, without a path or a trailing slash', () => {
    expect(readPapelizSyncSignInPageOrigin('http://127.0.0.1:14202')).toBe('http://127.0.0.1:14202')
    expect(readPapelizSyncSignInPageOrigin('http://localhost:14202/account/')).toBe('http://localhost:14202')
    expect(readPapelizSyncSignInPageOrigin('https://papeliz.com/')).toBe('https://papeliz.com')
  })

  it('falls back to the website for anything that isn’t an http or https address', () => {
    expect(readPapelizSyncSignInPageOrigin('papeliz.com')).toBe('https://papeliz.com')
    expect(readPapelizSyncSignInPageOrigin('javascript:alert(1)')).toBe('https://papeliz.com')
    expect(readPapelizSyncSignInPageOrigin(14202)).toBe('https://papeliz.com')
  })
})

describe('The desktop Sync service origin', () => {
  it('prefers a valid configured service origin override', () => {
    expect(readPapelizSyncServiceOrigin('http://127.0.0.1:14301/api/', 'http://127.0.0.1:14202')).toBe('http://127.0.0.1:14301')
    expect(readPapelizSyncServiceOrigin('https://app.papeliz.com/', 'https://papeliz.com')).toBe('https://app.papeliz.com')
  })

  it('falls back to the sign-in page origin when the service override is unset or invalid', () => {
    expect(readPapelizSyncServiceOrigin(undefined, 'http://127.0.0.1:14202')).toBe('http://127.0.0.1:14202')
    expect(readPapelizSyncServiceOrigin('', undefined)).toBe('https://papeliz.com')
    expect(readPapelizSyncServiceOrigin('javascript:alert(1)', 'http://127.0.0.1:14202')).toBe('http://127.0.0.1:14202')
    expect(readPapelizSyncServiceOrigin('not-a-url', undefined)).toBe('https://papeliz.com')
  })
})
