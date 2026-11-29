import { afterEach, describe, expect, it, vi } from 'vitest'
import { createPapelizDesktopFolderVaultAdapter } from '../vault/papeliz-desktop-folder-vault-adapter'
import { createPapelizFakeDesktopFileSystem } from '../vault/papeliz-fake-desktop-file-system.test-support'
import { PapelizInMemoryVaultAdapter } from '../vault/papeliz-in-memory-vault-adapter'
import { usePapelizWorkspaceStore } from '../workspace/papeliz-workspace-store'
import {
  findPapelizNotePictureLinkAround,
  papelizSentPictureByteLimit,
  readPapelizNotePictureForProvider,
  replacePapelizPictureLinkAltText,
  type PapelizNotePictureLink,
} from './papeliz-assistant-note-picture-links'

function buildLink(pictureAddress: string): PapelizNotePictureLink {
  return {
    pictureLinkFrom: 0,
    pictureLinkTo: pictureAddress.length + 5,
    pictureLinkMarkdown: `![](${pictureAddress})`,
    pictureAltText: '',
    pictureAddress,
    pictureLinkKind: 'markdown-image',
  }
}

const validPngBytes = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])
const validJpegBytes = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1])
const validGifBytes = Uint8Array.from([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 1, 0, 1, 0, 0, 0, 0, 0x3b])

afterEach(async () => {
  await usePapelizWorkspaceStore.getState().closeVaultInWorkspace()
})

describe('Pictures in a note, for Describe Picture and Edit Picture', () => {
  const noteText = 'Intro line\nHere: ![Old fox](../Attachments/fox.png) and text\n![[map.webp|Map]]\nLast'

  it('finds the picture link the cursor is in, or the one on the cursor’s line', () => {
    const linkInside = findPapelizNotePictureLinkAround(noteText, noteText.indexOf('Old'), noteText.indexOf('Old'))
    expect(linkInside).toMatchObject({ pictureAltText: 'Old fox', pictureAddress: '../Attachments/fox.png', pictureLinkKind: 'markdown-image' })
    expect(noteText.slice(linkInside?.pictureLinkFrom, linkInside?.pictureLinkTo)).toBe('![Old fox](../Attachments/fox.png)')
    expect(findPapelizNotePictureLinkAround(noteText, noteText.indexOf('Here'), noteText.indexOf('Here'))?.pictureAltText).toBe('Old fox')
    expect(findPapelizNotePictureLinkAround(noteText, noteText.indexOf('map'), noteText.indexOf('map'))).toMatchObject({ pictureAddress: 'map.webp', pictureLinkKind: 'wikilink-embed' })
    expect(findPapelizNotePictureLinkAround(noteText, 0, 0)).toBeNull()
  })

  it('finds a picture inside a selected passage', () => {
    const passageText = 'See ![Chart](<My Pictures/chart 1.png> "Q3") below'
    expect(findPapelizNotePictureLinkAround(passageText, 0, passageText.length)).toMatchObject({ pictureAltText: 'Chart', pictureAddress: 'My Pictures/chart 1.png' })
  })

  it('gives a picture new alt text and keeps its address', () => {
    const markdownLink = findPapelizNotePictureLinkAround(noteText, noteText.indexOf('Old'), noteText.indexOf('Old'))!
    expect(replacePapelizPictureLinkAltText(markdownLink, 'A red fox [asleep]\nin snow')).toBe('![A red fox asleep in snow](../Attachments/fox.png)')
    const embedLink = findPapelizNotePictureLinkAround(noteText, noteText.indexOf('map'), noteText.indexOf('map'))!
    expect(replacePapelizPictureLinkAltText(embedLink, 'Trail map')).toBe('![[map.webp|Trail map]]')
  })

  it('allows public https picture URLs and rejects credentials, loopback, and private hosts', async () => {
    expect(await readPapelizNotePictureForProvider(buildLink('https://cdn.example.com/fox.png?w=600'), 'Note.md')).toBe('https://cdn.example.com/fox.png?w=600')
    for (const blockedAddress of [
      'http://cdn.example.com/fox.png',
      'https://user:pass@cdn.example.com/fox.png',
      'https://localhost/fox.png',
      'https://127.0.0.1/fox.png',
      'https://169.254.169.254/latest/meta-data/',
      'https://10.0.0.1/fox.png',
      'https://192.168.1.5/fox.png',
      'https://[::1]/fox.png',
    ]) {
      await expect(readPapelizNotePictureForProvider(buildLink(blockedAddress), 'Note.md'), blockedAddress).rejects.toThrow()
    }
  })

  it('verifies local vault picture magic bytes instead of trusting extension-only MIME', async () => {
    const vaultAdapter = new PapelizInMemoryVaultAdapter([{ vaultNoteRelativePath: 'Note.md', vaultNoteText: '# Note' }])
    await vaultAdapter.createVaultAttachmentFile('Attachments/real.png', new Blob([validPngBytes], { type: 'image/png' }))
    await vaultAdapter.createVaultAttachmentFile('Attachments/mislabeled.png', new Blob([validJpegBytes], { type: 'image/png' }))
    await vaultAdapter.createVaultAttachmentFile('Attachments/wave.gif', new Blob([validGifBytes], { type: 'image/gif' }))
    await vaultAdapter.createVaultAttachmentFile('Attachments/spoofed.png', new Blob(['<html>not an image</html>'], { type: 'image/png' }))
    await usePapelizWorkspaceStore.getState().openVaultInWorkspace(
      { papelizVaultId: 'picture-magic-test', papelizVaultDisplayName: 'Test Vault', papelizVaultAdapter: vaultAdapter },
      { firstVaultNoteRelativePathToOpen: null, firstNoteViewMode: 'md-view', expandAllTopLevelFolders: false },
    )

    expect(await readPapelizNotePictureForProvider(buildLink('Attachments/real.png'), 'Note.md')).toMatch(/^data:image\/png;base64,/)
    expect(await readPapelizNotePictureForProvider(buildLink('Attachments/mislabeled.png'), 'Note.md')).toMatch(/^data:image\/jpeg;base64,/)
    expect(await readPapelizNotePictureForProvider(buildLink('Attachments/wave.gif'), 'Note.md')).toMatch(/^data:image\/gif;base64,/)
    await expect(readPapelizNotePictureForProvider(buildLink('Attachments/spoofed.png'), 'Note.md')).rejects.toThrow(/Only PNG, JPEG, WebP and GIF/)
  })

  it('checks the 20 MB limit via desktop entry stat before reading file bytes into RAM', async () => {
    const desktopVaultFolderPath = 'C:\\Users\\Ada\\PicturesVault'
    const fakeDesktopFileSystem = createPapelizFakeDesktopFileSystem(desktopVaultFolderPath, {
      'Note.md': '# Note',
      'Attachments/huge.png': 'placeholder',
    })
    const originalReadDesktopEntry = fakeDesktopFileSystem.readDesktopEntry.bind(fakeDesktopFileSystem)
    const readDesktopFileBytesSpy = vi.spyOn(fakeDesktopFileSystem, 'readDesktopFileBytes')
    vi.spyOn(fakeDesktopFileSystem, 'readDesktopEntry').mockImplementation(async (desktopEntryPath) => {
      const desktopEntry = await originalReadDesktopEntry(desktopEntryPath)
      if (desktopEntry !== null && desktopEntryPath.endsWith('huge.png')) {
        return { ...desktopEntry, desktopFileByteCount: papelizSentPictureByteLimit + 1 }
      }
      return desktopEntry
    })
    const desktopVaultAdapter = createPapelizDesktopFolderVaultAdapter(desktopVaultFolderPath, fakeDesktopFileSystem)
    await usePapelizWorkspaceStore.getState().openVaultInWorkspace(
      { papelizVaultId: 'desktop-stat-picture-test', papelizVaultDisplayName: 'Desktop Vault', papelizVaultAdapter: desktopVaultAdapter },
      { firstVaultNoteRelativePathToOpen: null, firstNoteViewMode: 'md-view', expandAllTopLevelFolders: false },
    )

    await expect(readPapelizNotePictureForProvider(buildLink('Attachments/huge.png'), 'Note.md')).rejects.toThrow(/over 20 MB/)
    expect(readDesktopFileBytesSpy).not.toHaveBeenCalled()
  })
})
