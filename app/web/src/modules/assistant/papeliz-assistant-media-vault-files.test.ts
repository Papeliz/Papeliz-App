import { describe, expect, it } from 'vitest'
import {
  buildPapelizMediaFileBaseName,
  buildPapelizPictureLinkMarkdown,
  buildPapelizVaultFileLinkPathFromNote,
  slugifyPapelizMediaFileWords,
} from './papeliz-assistant-media-vault-files'

describe('Imagine and Transcribe files in the vault', () => {
  it('names a file by its kind, time and words', () => {
    expect(slugifyPapelizMediaFileWords('A red fox, in the snow! Café')).toBe('a-red-fox-in-the-snow-cafe')
    expect(buildPapelizMediaFileBaseName('imagine', new Date(2026, 10, 3, 6, 12), 'A red fox in snow')).toBe('imagine-2026-11-03-0612-a-red-fox-in-snow')
    expect(buildPapelizMediaFileBaseName('recording', new Date(2026, 0, 9, 18, 5), '')).toBe('recording-2026-01-09-1805')
  })

  it('links a file from the note’s own folder', () => {
    expect(buildPapelizVaultFileLinkPathFromNote('Plan.md', 'Attachments/fox.png')).toBe('Attachments/fox.png')
    expect(buildPapelizVaultFileLinkPathFromNote('Projects/2026/Plan.md', 'Attachments/fox.png')).toBe('../../Attachments/fox.png')
    expect(buildPapelizVaultFileLinkPathFromNote('Attachments/About.md', 'Attachments/fox.png')).toBe('fox.png')
  })

  it('writes a picture link that any Markdown app reads', () => {
    expect(buildPapelizPictureLinkMarkdown('A red fox [in snow]', 'Attachments/fox.png')).toBe('![A red fox in snow](Attachments/fox.png)')
    expect(buildPapelizPictureLinkMarkdown('Fox', 'My Pictures/fox (1).png')).toBe('![Fox](<My Pictures/fox (1).png>)')
  })
})
