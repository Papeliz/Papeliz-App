import { describe, expect, it } from 'vitest'
import {
  describeVaultEntryNameProblem,
  getVaultEntryParentFolderRelativePath,
  getVaultNoteTitle,
  isImportedVaultPathSegmentSafeForDisk,
  isVaultRelativePathInsideFolder,
  isVaultRelativePathWritableByPapeliz,
  pickFreeVaultEntryName,
  replaceVaultRelativePathPrefix,
} from './papeliz-vault-relative-paths'

describe('vault-relative paths', () => {
  it('reads titles and parent folders', () => {
    expect(getVaultNoteTitle('Ideas/Offline-first apps.md')).toBe('Offline-first apps')
    expect(getVaultEntryParentFolderRelativePath('Ideas/Offline-first apps.md')).toBe('Ideas')
    expect(getVaultEntryParentFolderRelativePath('Inbox.md')).toBe('')
  })

  it('moves paths from one folder to another without touching look-alike names', () => {
    expect(replaceVaultRelativePathPrefix('Guides/Callouts.md', 'Guides', 'Help')).toBe('Help/Callouts.md')
    expect(replaceVaultRelativePathPrefix('Guides', 'Guides', 'Help')).toBe('Help')
    expect(replaceVaultRelativePathPrefix('Guides 2/Callouts.md', 'Guides', 'Help')).toBe('Guides 2/Callouts.md')
    expect(isVaultRelativePathInsideFolder('Guides 2/Callouts.md', 'Guides')).toBe(false)
  })

  it('never lets Papeliz write inside hidden folders such as .other-app', () => {
    expect(isVaultRelativePathWritableByPapeliz('.other-app/workspace.json')).toBe(false)
    expect(isVaultRelativePathWritableByPapeliz('Notes/.git/config')).toBe(false)
    expect(isVaultRelativePathWritableByPapeliz('Notes/Inbox.md')).toBe(true)
  })

  it('explains names that a folder on disk would refuse', () => {
    expect(describeVaultEntryNameProblem('')).toBe('Name Empty')
    expect(describeVaultEntryNameProblem('   ')).toBe('Name Empty')
    expect(describeVaultEntryNameProblem('\t\n')).toBe('Name Empty')
    expect(describeVaultEntryNameProblem(' Leading space')).toBe('Has A Blocked Character')
    expect(describeVaultEntryNameProblem('Trailing space ')).toBe('Has A Blocked Character')
    expect(describeVaultEntryNameProblem(' Both spaces ')).toBe('Has A Blocked Character')
    expect(describeVaultEntryNameProblem('Plan: week 1')).toBe('Has A Blocked Character')
    expect(describeVaultEntryNameProblem('Work/Home')).toBe('Has A Blocked Character')
    expect(describeVaultEntryNameProblem('Work\\Home')).toBe('Has A Blocked Character')
    expect(describeVaultEntryNameProblem('a*b?c"d<e>f|g')).toBe('Has A Blocked Character')
    expect(describeVaultEntryNameProblem('bad\x00name')).toBe('Has A Blocked Character')
    expect(describeVaultEntryNameProblem('bad\x1fname')).toBe('Has A Blocked Character')
    expect(describeVaultEntryNameProblem('bad\x7fname')).toBe('Has A Blocked Character')
    expect(describeVaultEntryNameProblem('.hidden')).toBe('Starts With A Dot')
    expect(describeVaultEntryNameProblem('.')).toBe('Starts With A Dot')
    expect(describeVaultEntryNameProblem('..')).toBe('Starts With A Dot')
    expect(describeVaultEntryNameProblem('note.')).toBe('Ends With A Dot')
    expect(describeVaultEntryNameProblem('x'.repeat(201))).toBe('Name Too Long')
    expect(describeVaultEntryNameProblem('x'.repeat(200))).toBeNull()
    expect(describeVaultEntryNameProblem('Week 1 plan')).toBeNull()
  })

  it('refuses Windows reserved device names bare or with extensions, while allowing ordinary look-alikes', () => {
    for (const reservedEntryName of [
      'CON',
      'con',
      'PRN',
      'AUX',
      'NUL',
      'COM1',
      'COM9',
      'LPT1',
      'LPT9',
      'CON.md',
      'nul.txt',
      'Lpt1.tar.gz',
      'aux .md',
    ]) {
      expect(describeVaultEntryNameProblem(reservedEntryName), reservedEntryName).toBe('Has A Blocked Character')
    }
    for (const allowedEntryName of ['CONSOLE.md', 'Nullify.md', 'COM0', 'COM10', 'LPT0', 'LPT10.md', 'CON 2.md']) {
      expect(describeVaultEntryNameProblem(allowedEntryName), allowedEntryName).toBeNull()
    }
  })

  it('checks imported path segments on disk while keeping dot-prefixed hidden entries', () => {
    expect(isImportedVaultPathSegmentSafeForDisk('.gitignore')).toBe(true)
    expect(isImportedVaultPathSegmentSafeForDisk('.trash')).toBe(true)
    expect(isImportedVaultPathSegmentSafeForDisk('.papeliz')).toBe(true)
    expect(isImportedVaultPathSegmentSafeForDisk('Week 1 plan.md')).toBe(true)
    expect(isImportedVaultPathSegmentSafeForDisk('.')).toBe(false)
    expect(isImportedVaultPathSegmentSafeForDisk('..')).toBe(false)
    expect(isImportedVaultPathSegmentSafeForDisk('note.')).toBe(false)
    expect(isImportedVaultPathSegmentSafeForDisk('.hidden.')).toBe(false)
    expect(isImportedVaultPathSegmentSafeForDisk(' note')).toBe(false)
    expect(isImportedVaultPathSegmentSafeForDisk('note ')).toBe(false)
    expect(isImportedVaultPathSegmentSafeForDisk('a:b.md')).toBe(false)
    expect(isImportedVaultPathSegmentSafeForDisk('bad\x01name.md')).toBe(false)
    expect(isImportedVaultPathSegmentSafeForDisk('CON.md')).toBe(false)
    expect(isImportedVaultPathSegmentSafeForDisk('nul')).toBe(false)
  })

  it('picks the next free "Untitled" name', () => {
    const takenNames = new Set(['untitled.md', 'untitled 2.md'])
    expect(pickFreeVaultEntryName('Untitled', '.md', (candidateName) => takenNames.has(candidateName.toLowerCase()))).toBe('Untitled 3.md')
  })
})
