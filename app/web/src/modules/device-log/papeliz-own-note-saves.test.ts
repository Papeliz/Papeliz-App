import { describe, expect, it } from 'vitest'
import { carryPapelizOwnNoteSave, isPapelizOwnNoteSaveCountingFor, planPapelizOwnNoteSaveCarries, planPapelizOwnNoteSaveMoves } from './papeliz-own-note-saves'

describe('Papeliz’s own note saves: renames and moves', () => {
  const storedKeys = ['garden/Draft.md', 'garden/Projects/A.md', 'garden/Projects/Sub/B.md', 'garden/Projects 2/C.md', 'other-vault/Draft.md']

  it('moves a note’s record with the note', () => {
    expect(planPapelizOwnNoteSaveMoves(storedKeys, 'garden', 'Draft.md', 'Done.md')).toEqual([['garden/Draft.md', 'garden/Done.md']])
  })

  it('moves every record inside a folder with the folder, and nothing beside it or in another vault', () => {
    expect(planPapelizOwnNoteSaveMoves(storedKeys, 'garden', 'Projects', 'Archive/Projects')).toEqual([
      ['garden/Projects/A.md', 'garden/Archive/Projects/A.md'],
      ['garden/Projects/Sub/B.md', 'garden/Archive/Projects/Sub/B.md'],
    ])
  })
})

describe('Papeliz’s own note saves: carried with a rename', () => {
  const mondayAt = 1_000
  const wednesdayAt = 3_000
  const thursdayAt = 4_000
  const clearedOnMonday = { savedByteLength: 0, savedAt: mondayAt }

  // Cleared in Papeliz on Monday, the phone's text came down on Tuesday, another program emptied it on Wednesday,
  // and the person renames it in a browser folder vault on Thursday, before Sync Now.
  it('never lets a rename turn a change from outside into Papeliz’s own', () => {
    const emptiedByAnotherProgram = { vaultFileByteLength: 0, vaultFileModifiedAt: wednesdayAt }
    const renamedByCopying = { vaultFileByteLength: 0, vaultFileModifiedAt: thursdayAt }
    expect(isPapelizOwnNoteSaveCountingFor(clearedOnMonday, emptiedByAnotherProgram)).toBe(false)
    const carriedSave = carryPapelizOwnNoteSave(clearedOnMonday, emptiedByAnotherProgram, renamedByCopying)
    expect(carriedSave).toEqual(clearedOnMonday)
    expect(isPapelizOwnNoteSaveCountingFor(carriedSave, renamedByCopying)).toBe(false)
  })

  it('takes the renamed file’s own last change when the rename copied a file still as Papeliz left it', () => {
    const clearedAndUnwritten = { vaultFileByteLength: 0, vaultFileModifiedAt: mondayAt }
    const renamedByCopying = { vaultFileByteLength: 0, vaultFileModifiedAt: thursdayAt }
    const carriedSave = carryPapelizOwnNoteSave(clearedOnMonday, clearedAndUnwritten, renamedByCopying)
    expect(carriedSave).toEqual({ savedByteLength: 0, savedAt: thursdayAt })
    expect(isPapelizOwnNoteSaveCountingFor(carriedSave, renamedByCopying)).toBe(true)
  })

  it('moves no time when the rename kept the file’s time, as the desktop’s does', () => {
    const clearedAndUnwritten = { vaultFileByteLength: 0, vaultFileModifiedAt: mondayAt }
    expect(carryPapelizOwnNoteSave(clearedOnMonday, clearedAndUnwritten, clearedAndUnwritten)).toEqual(clearedOnMonday)
  })

  it('moves no time when the files can’t be listed, nor for a save that wasn’t empty', () => {
    const renamedByCopying = { vaultFileByteLength: 0, vaultFileModifiedAt: thursdayAt }
    expect(carryPapelizOwnNoteSave(clearedOnMonday, null, renamedByCopying)).toEqual(clearedOnMonday)
    const savedWithText = { savedByteLength: 12, savedAt: mondayAt }
    expect(carryPapelizOwnNoteSave(savedWithText, { vaultFileByteLength: 12, vaultFileModifiedAt: mondayAt }, { vaultFileByteLength: 12, vaultFileModifiedAt: thursdayAt })).toEqual(savedWithText)
  })

  it('carries every record inside a renamed folder by its own file, before and after', () => {
    const plannedCarries = planPapelizOwnNoteSaveCarries(
      {
        papelizVaultId: 'garden',
        fromVaultEntryRelativePath: 'Projects',
        ownNoteSavesByKey: new Map([
          ['garden/Projects/A.md', clearedOnMonday],
          ['garden/Projects/B.md', clearedOnMonday],
          ['garden/Draft.md', clearedOnMonday],
        ]),
        fileStatsByPathBeforeRename: new Map([
          ['Projects/A.md', { vaultFileByteLength: 0, vaultFileModifiedAt: mondayAt }],
          ['Projects/B.md', { vaultFileByteLength: 0, vaultFileModifiedAt: wednesdayAt }],
        ]),
      },
      'Archive/Projects',
      new Map([
        ['Archive/Projects/A.md', { vaultFileByteLength: 0, vaultFileModifiedAt: thursdayAt }],
        ['Archive/Projects/B.md', { vaultFileByteLength: 0, vaultFileModifiedAt: thursdayAt }],
      ]),
    )
    expect(plannedCarries).toEqual([
      ['garden/Projects/A.md', 'garden/Archive/Projects/A.md', { savedByteLength: 0, savedAt: thursdayAt }],
      ['garden/Projects/B.md', 'garden/Archive/Projects/B.md', clearedOnMonday],
    ])
  })
})
