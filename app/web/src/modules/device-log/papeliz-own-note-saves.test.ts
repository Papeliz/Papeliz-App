import { afterEach, describe, expect, it, vi } from 'vitest'
import { PapelizInMemoryVaultAdapter } from '../vault/papeliz-in-memory-vault-adapter'
import {
  carryPapelizOwnNoteSave,
  carryPapelizOwnNoteSavesAfterRename,
  hashPapelizOwnNoteSaveKey,
  isPapelizOwnNoteSaveCountingFor,
  keepPapelizOwnNoteSave,
  planPapelizOwnNoteSaveCarries,
  planPapelizOwnNoteSaveMoves,
  readPapelizOwnNoteSave,
  readPapelizOwnNoteSavesBeforeRename,
} from './papeliz-own-note-saves'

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

describe('Papeliz’s own note saves: hashed IndexedDB keys', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  function installInMemoryIndexedDb(): Map<string, unknown> {
    const storedRecords = new Map<string, unknown>()
    const fakeObjectStore = {
      get: (key: string) => {
        const request: Record<string, unknown> = { result: undefined, onsuccess: null, onerror: null }
        queueMicrotask(() => {
          request['result'] = storedRecords.get(key)
          ;(request['onsuccess'] as (() => void) | null)?.()
        })
        return request
      },
      put: (value: { ownNoteSaveKey: string }) => {
        storedRecords.set(value.ownNoteSaveKey, value)
      },
      delete: (key: string) => {
        storedRecords.delete(key)
      },
    }
    const fakeDatabase = {
      objectStoreNames: { contains: () => true },
      createObjectStore: () => fakeObjectStore,
      transaction: () => {
        const transaction: Record<string, unknown> = {
          objectStore: () => fakeObjectStore,
          oncomplete: null,
          onerror: null,
          onabort: null,
        }
        queueMicrotask(() => {
          ;(transaction['oncomplete'] as (() => void) | null)?.()
        })
        return transaction
      },
      close: () => undefined,
    }
    vi.stubGlobal('indexedDB', {
      open: () => {
        const openRequest: Record<string, unknown> = { result: fakeDatabase, onupgradeneeded: null, onsuccess: null, onerror: null }
        queueMicrotask(() => {
          ;(openRequest['onsuccess'] as (() => void) | null)?.()
        })
        return openRequest
      },
    })
    return storedRecords
  }

  it('stores own-note-save records under non-reversible SHA-256 keys and carries them across renames', async () => {
    const storedRecords = installInMemoryIndexedDb()
    const hashedKey = await hashPapelizOwnNoteSaveKey('secret-vault', 'Private/Diary.md')
    expect(hashedKey).toMatch(/^sha256:[0-9a-f]{64}$/)
    expect(hashedKey).not.toContain('secret-vault')
    expect(hashedKey).not.toContain('Diary.md')

    await keepPapelizOwnNoteSave('secret-vault', 'Private/Diary.md', { savedByteLength: 0, savedAt: Date.now() })
    const storedKeysAfterSave = [...storedRecords.keys()]
    expect(storedKeysAfterSave).toEqual([hashedKey])
    expect(storedKeysAfterSave.join(' ')).not.toContain('Diary.md')
    expect(storedKeysAfterSave.join(' ')).not.toContain('secret-vault')

    const readRecord = await readPapelizOwnNoteSave('secret-vault', 'Private/Diary.md')
    expect(readRecord?.savedByteLength).toBe(0)

    const vaultAdapter = new PapelizInMemoryVaultAdapter([{ vaultNoteRelativePath: 'Private/Diary.md', vaultNoteText: '' }])
    const beforeRename = await readPapelizOwnNoteSavesBeforeRename('secret-vault', vaultAdapter, 'Private')
    await vaultAdapter.renameVaultEntry('Private', 'Archive')
    await carryPapelizOwnNoteSavesAfterRename(beforeRename, 'Archive')

    const expectedMovedHashedKey = await hashPapelizOwnNoteSaveKey('secret-vault', 'Archive/Diary.md')
    expect([...storedRecords.keys()]).toEqual([expectedMovedHashedKey])
    expect(await readPapelizOwnNoteSave('secret-vault', 'Archive/Diary.md')).not.toBeNull()
    expect(await readPapelizOwnNoteSave('secret-vault', 'Private/Diary.md')).toBeNull()
  })
})
