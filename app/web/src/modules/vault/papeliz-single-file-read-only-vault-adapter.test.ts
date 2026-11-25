import { describe, expect, it } from 'vitest'
import { findVaultNoteEditingLock } from '../workspace/papeliz-vault-entry-locks'
import { isPapelizSingleFileFolderCatchAll, readPapelizSingleFileFolderName, suggestPapelizSingleFileNewVaultName } from './papeliz-single-file-add-to-vault'
import {
  isPapelizSingleFileName,
  isPapelizSingleFileReadOnlyVaultAdapter,
  PapelizSingleFileReadOnlyVaultAdapter,
  readPapelizSingleFileVaultNoteRelativePath,
} from './papeliz-single-file-read-only-vault-adapter'
import { describePapelizFailureCode } from './papeliz-failure-code-words'
import { isPapelizVaultKeptBeyondThisTab } from './papeliz-vault-adapter'

// One .md, .markdown or .txt file opened on its own: a vault of that one note, read only, never written.

function createSingleFileAdapter(singleFileName: string, singleFileWholePath: string | null = null) {
  const readSingleFileTexts: string[] = []
  let singleFileText = '# Launch review\n'
  const singleFileAdapter = new PapelizSingleFileReadOnlyVaultAdapter({
    singleFileName,
    singleFileWholePath,
    readSingleFileText: async () => {
      readSingleFileTexts.push(singleFileText)
      return singleFileText
    },
  })
  return { singleFileAdapter, readSingleFileTexts, changeSingleFileText: (changedText: string) => (singleFileText = changedText) }
}

describe('a file opened on its own', () => {
  it('opens .md, .markdown and .txt files only, in any letter case', () => {
    for (const singleFileName of ['meeting-notes.md', 'README.MARKDOWN', 'todo.Txt']) expect(isPapelizSingleFileName(singleFileName)).toBe(true)
    for (const otherFileName of ['photo.png', 'notes.md.bak', '.md', 'README']) expect(isPapelizSingleFileName(otherFileName)).toBe(false)
  })

  it('is one note (a .markdown file under its .md name) or one text file', async () => {
    expect(await createSingleFileAdapter('meeting-notes.md').singleFileAdapter.listVaultTreeEntries()).toEqual([{ vaultEntryRelativePath: 'meeting-notes.md', vaultEntryKind: 'note' }])
    expect(readPapelizSingleFileVaultNoteRelativePath('Read Me.markdown')).toBe('Read Me.md')
    expect(await createSingleFileAdapter('Read Me.markdown').singleFileAdapter.listVaultTreeEntries()).toEqual([{ vaultEntryRelativePath: 'Read Me.md', vaultEntryKind: 'note' }])
    expect(await createSingleFileAdapter('todo.txt').singleFileAdapter.listVaultTreeEntries()).toEqual([{ vaultEntryRelativePath: 'todo.txt', vaultEntryKind: 'text-file' }])
  })

  it('reads the file again each time, so a change made elsewhere shows', async () => {
    const { singleFileAdapter, changeSingleFileText } = createSingleFileAdapter('meeting-notes.md')
    expect(await singleFileAdapter.readVaultNoteText('meeting-notes.md')).toBe('# Launch review\n')
    changeSingleFileText('# Launch review\n\nShipped.\n')
    expect(await singleFileAdapter.readVaultNoteText('meeting-notes.md')).toBe('# Launch review\n\nShipped.\n')
    await expect(singleFileAdapter.readVaultNoteText('other.md')).rejects.toThrow('Not In Vault')
  })

  it('refuses every change as Read Only File, and keeps its own settings in memory only', async () => {
    const { singleFileAdapter } = createSingleFileAdapter('meeting-notes.md')
    await expect(singleFileAdapter.writeVaultNoteText()).rejects.toThrow('Read Only File')
    await expect(singleFileAdapter.createVaultNote()).rejects.toThrow('Read Only File')
    await expect(singleFileAdapter.renameVaultEntry()).rejects.toThrow('Read Only File')
    await expect(singleFileAdapter.moveVaultEntryToTrash()).rejects.toThrow('Read Only File')
    expect(describePapelizFailureCode('Read Only File')).toBe('This file is open on its own, read only. Add it to a vault to change it.')
    expect(await singleFileAdapter.readPapelizVaultSettingsFile('note-tabs.json')).toBeNull()
    await singleFileAdapter.writePapelizVaultSettingsFile('note-tabs.json', '[]')
    expect(await singleFileAdapter.readPapelizVaultSettingsFile('note-tabs.json')).toBe('[]')
    expect(isPapelizSingleFileReadOnlyVaultAdapter(singleFileAdapter)).toBe(true)
    // Nothing of it is kept beyond the window: no recovery copies, no Sync.
    expect(isPapelizVaultKeptBeyondThisTab(singleFileAdapter.papelizVaultKind)).toBe(false)
  })

  it('locks its note read only before any other lock', () => {
    expect(findVaultNoteEditingLock(false, [], 'meeting-notes.md', true)).toEqual({ vaultNoteEditingLockKind: 'single-file-read-only' })
    expect(findVaultNoteEditingLock(true, [], 'meeting-notes.md', true)).toEqual({ vaultNoteEditingLockKind: 'single-file-read-only' })
    expect(findVaultNoteEditingLock(false, [], 'meeting-notes.md')).toBeNull()
  })
})

describe('Add to a Vault…, for a file opened on its own', () => {
  it('names its folder in Papeliz for Windows, and nothing in a browser', () => {
    expect(readPapelizSingleFileFolderName(createSingleFileAdapter('meeting-notes.md', 'D:\\Work\\Launch\\meeting-notes.md').singleFileAdapter)).toBe('Launch')
    expect(readPapelizSingleFileFolderName(createSingleFileAdapter('meeting-notes.md').singleFileAdapter)).toBeNull()
  })

  it('offers a copy first from a folder that holds everything', () => {
    for (const catchAllFilePath of ['C:\\Users\\Ada\\Downloads\\notes.md', 'C:\\Users\\Ada\\Desktop\\notes.md', 'C:\\Users\\Ada\\Documents\\notes.md', 'D:\\notes.md']) {
      expect(isPapelizSingleFileFolderCatchAll(createSingleFileAdapter('notes.md', catchAllFilePath).singleFileAdapter), catchAllFilePath).toBe(true)
    }
    expect(isPapelizSingleFileFolderCatchAll(createSingleFileAdapter('notes.md', 'D:\\Work\\Launch\\notes.md').singleFileAdapter)).toBe(false)
  })

  it('names a new vault after the file’s folder, or after the file when the folder holds everything or isn’t known', () => {
    expect(suggestPapelizSingleFileNewVaultName(createSingleFileAdapter('meeting-notes.md', 'D:\\Work\\Launch\\meeting-notes.md').singleFileAdapter)).toBe('Launch')
    expect(suggestPapelizSingleFileNewVaultName(createSingleFileAdapter('meeting-notes.md', 'C:\\Users\\Ada\\Downloads\\meeting-notes.md').singleFileAdapter)).toBe('meeting-notes')
    expect(suggestPapelizSingleFileNewVaultName(createSingleFileAdapter('todo.txt').singleFileAdapter)).toBe('todo')
  })
})
