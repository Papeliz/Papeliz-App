import { describe, expect, it } from 'vitest'
import {
  appendPapelizDeviceLogLineToParts,
  describePapelizVaultFileForDeviceLog,
  formatPapelizDeviceLogLine,
  papelizDeviceLogByteCap,
  scrubPapelizDeviceLogWords,
} from './papeliz-device-log-lines'

describe('Papeliz device log lines', () => {
  it('writes a time, a kind and the words on one line, naming a file by its vault and path', () => {
    const failedSaveWords = `${describePapelizVaultFileForDeviceLog('Garden', 'notes/Plan.md')}: Disk Full`
    expect(formatPapelizDeviceLogLine('save-failed', scrubPapelizDeviceLogWords(failedSaveWords), Date.UTC(2026, 10, 25, 4, 31, 2, 123))).toBe(
      '2026-11-25T04:31:02.123Z save-failed Vault “Garden”, notes/Plan.md: Disk Full\n',
    )
  })

  it('keeps out email addresses, tokens, grants, keys and account IDs', () => {
    const scrubbedWords = scrubPapelizDeviceLogWords(
      'Signed in as someone@example.com with Bearer abc.def-123 for pzacct_us_8f3kd92jf02kd and pzdev_k29dk2k ' +
        'via https://sync.papeliz.com/api/sync/v1/vaults/live?grant=eyJhbGciOi.eyJzdWIi.c2lnbmF0dXJl#frag ' +
        'key sk-proj-AbCdEf123456 token eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.c2ln id 123e4567-e89b-12d3-a456-426614174000 ' +
        'hash 9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08',
    )
    expect(scrubbedWords).not.toMatch(/someone@example\.com|abc\.def|pzacct_|pzdev_|grant=|eyJ|sk-proj|123e4567|9f86d081/)
    expect(scrubbedWords).toContain('[email]')
    expect(scrubbedWords).toContain('Bearer [hidden]')
    expect(scrubbedWords).toContain('https://sync.papeliz.com/api/sync/v1/vaults/live?[…]')
  })

  it('writes a home folder inside an absolute path as <home>', () => {
    expect(scrubPapelizDeviceLogWords('forbidden path: C:\\Users\\Someone\\Documents\\Garden\\Plan.md')).toBe('forbidden path: <home>\\Documents\\Garden\\Plan.md')
    expect(scrubPapelizDeviceLogWords('could not open c:/users/someone/Notes/a.md')).toBe('could not open <home>/Notes/a.md')
    expect(scrubPapelizDeviceLogWords('ENOENT: /home/someone/vault/x.md and /Users/someone/y.md')).toBe('ENOENT: <home>/vault/x.md and <home>/y.md')
  })

  it('leaves a vault path and a failure’s words as they are, on one line', () => {
    expect(scrubPapelizDeviceLogWords('Vault “Garden”, Projects/2026 plan/Week 48.md: File In Use\nsecond line')).toBe(
      'Vault “Garden”, Projects/2026 plan/Week 48.md: File In Use second line',
    )
  })

  it('starts an older part when a line would take the current one past 1 MB, keeping only one older part', () => {
    const nearlyFullText = 'x'.repeat(papelizDeviceLogByteCap - 10)
    const rotatedParts = appendPapelizDeviceLogLineToParts({ currentDeviceLogText: nearlyFullText, olderDeviceLogText: 'oldest part\n' }, 'a line longer than ten bytes\n')
    expect(rotatedParts).toEqual({ currentDeviceLogText: 'a line longer than ten bytes\n', olderDeviceLogText: nearlyFullText })
    const appendedParts = appendPapelizDeviceLogLineToParts({ currentDeviceLogText: 'first\n', olderDeviceLogText: '' }, 'second\n')
    expect(appendedParts).toEqual({ currentDeviceLogText: 'first\nsecond\n', olderDeviceLogText: '' })
  })
})
