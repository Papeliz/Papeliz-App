import { describe, expect, it } from 'vitest'
import {
  isPapelizLoopbackHostname,
  isPapelizPrivateOrLoopbackHost,
  normalizePapelizProviderBaseUrl,
  validatePapelizProviderBaseUrl,
  validatePapelizRemoteHttpsPictureUrl,
} from './papeliz-assistant-provider-base-url'
import { papelizAssistantProviderPresets, papelizCustomAssistantProviderId } from './papeliz-assistant-provider-presets'

describe('provider base URL validation', () => {
  it('accepts every built-in API-key provider preset address', () => {
    for (const providerPreset of papelizAssistantProviderPresets) {
      if (providerPreset.papelizAssistantProviderId === papelizCustomAssistantProviderId) continue
      const validationResult = validatePapelizProviderBaseUrl(providerPreset.providerBaseUrl)
      expect(validationResult).toMatchObject({
        isProviderBaseUrlValid: true,
        normalizedProviderBaseUrl: providerPreset.providerBaseUrl,
      })
    }
  })

  it('allows https universally and http only on localhost, 127.0.0.1, or [::1]', () => {
    expect(validatePapelizProviderBaseUrl('  HTTPS://API.OpenAI.com/v1///  ')).toEqual({
      isProviderBaseUrlValid: true,
      normalizedProviderBaseUrl: 'https://api.openai.com/v1',
      providerBaseUrlHost: 'api.openai.com',
    })
    expect(normalizePapelizProviderBaseUrl('https://api.deepseek.com')).toBe('https://api.deepseek.com')
    expect(normalizePapelizProviderBaseUrl('http://localhost:11434/v1/')).toBe('http://localhost:11434/v1')
    expect(normalizePapelizProviderBaseUrl('http://LOCALHOST:1234/v1')).toBe('http://localhost:1234/v1')
    expect(normalizePapelizProviderBaseUrl('http://127.0.0.1:8080/v1')).toBe('http://127.0.0.1:8080/v1')
    expect(normalizePapelizProviderBaseUrl('http://[::1]:8080/v1/')).toBe('http://[::1]:8080/v1')
    expect(isPapelizLoopbackHostname('localhost')).toBe(true)
    expect(isPapelizLoopbackHostname('127.0.0.1')).toBe(true)
    expect(isPapelizLoopbackHostname('[::1]')).toBe(true)
    expect(isPapelizLoopbackHostname('::1')).toBe(true)
  })

  it('rejects remote cleartext http, non-http schemes, credentials, queries, fragments, and control chars', () => {
    const rejectedBaseUrls = [
      '',
      '   ',
      'not-a-url',
      'http://api.openai.com/v1',
      'http://192.168.1.25:8080/v1',
      'http://10.0.0.2/v1',
      'http://localhost.example.com/v1',
      'http://127.0.0.2:8080/v1',
      'file:///etc/passwd',
      'javascript:alert(1)',
      'data:text/plain,hello',
      'ftp://files.example.com/v1',
      'https://user:pass@api.example.com/v1',
      'https://user@api.example.com/v1',
      'https://@api.example.com/v1',
      'https://api.example.com/v1?x=1',
      'https://api.example.com/v1?',
      'https://api.example.com/v1#section',
      'https://api.example.com/v1#',
      'https://api.example.com/v1\n/extra',
      'https://api.example.com/v1\t/extra',
      'https://api.example.com/v1 with space',
    ]
    for (const rejectedBaseUrl of rejectedBaseUrls) {
      expect(validatePapelizProviderBaseUrl(rejectedBaseUrl).isProviderBaseUrlValid, rejectedBaseUrl).toBe(false)
      expect(normalizePapelizProviderBaseUrl(rejectedBaseUrl), rejectedBaseUrl).toBeNull()
    }
  })
})

describe('remote https picture URL validation', () => {
  it('allows public https picture URLs including signed query parameters', () => {
    expect(validatePapelizRemoteHttpsPictureUrl('https://cdn.example.com/images/fox.png?sig=abc123&exp=999')).toEqual({
      isRemoteHttpsPictureUrlValid: true,
      normalizedRemoteHttpsPictureUrl: 'https://cdn.example.com/images/fox.png?sig=abc123&exp=999',
      remoteHttpsPictureHost: 'cdn.example.com',
    })
    expect(validatePapelizRemoteHttpsPictureUrl('https://93.184.216.34/fox.png').isRemoteHttpsPictureUrlValid).toBe(true)
    expect(validatePapelizRemoteHttpsPictureUrl('https://172.32.0.1/fox.png').isRemoteHttpsPictureUrlValid).toBe(true)
    expect(validatePapelizRemoteHttpsPictureUrl('https://[2606:2800:220:1:248:1893:25c8:1946]/fox.png').isRemoteHttpsPictureUrlValid).toBe(true)
  })

  it('rejects non-https schemes, credentials, loopback hosts, and private or link-local IP literals', () => {
    const rejectedPictureUrls = [
      '',
      'http://cdn.example.com/fox.png',
      'http://localhost:8080/fox.png',
      'file:///C:/secret.png',
      'data:image/png;base64,AAAA',
      'https://user:pass@cdn.example.com/fox.png',
      'https://@cdn.example.com/fox.png',
      'https://localhost/fox.png',
      'https://sub.localhost/fox.png',
      'https://127.0.0.1/fox.png',
      'https://127.255.0.1/fox.png',
      'https://10.0.0.1/fox.png',
      'https://172.16.0.1/fox.png',
      'https://172.31.255.255/fox.png',
      'https://192.168.1.1/fox.png',
      'https://169.254.169.254/latest/meta-data/',
      'https://0.0.0.0/fox.png',
      'https://100.64.0.1/fox.png',
      'https://[::1]/fox.png',
      'https://[::]/fox.png',
      'https://[fc00::1]/fox.png',
      'https://[fd12:3456::1]/fox.png',
      'https://[fe80::1]/fox.png',
      'https://[::ffff:127.0.0.1]/fox.png',
      'https://[::ffff:169.254.169.254]/fox.png',
      'https://[::ffff:10.0.0.1]/fox.png',
      'https://2130706433/fox.png',
      'https://0x7f000001/fox.png',
    ]
    for (const rejectedPictureUrl of rejectedPictureUrls) {
      expect(validatePapelizRemoteHttpsPictureUrl(rejectedPictureUrl).isRemoteHttpsPictureUrlValid, rejectedPictureUrl).toBe(false)
    }
    expect(isPapelizPrivateOrLoopbackHost('::ffff:7f00:1')).toBe(true)
    expect(isPapelizPrivateOrLoopbackHost('cdn.example.com')).toBe(false)
  })
})
