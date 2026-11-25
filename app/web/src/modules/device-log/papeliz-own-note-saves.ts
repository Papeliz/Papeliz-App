import { hasPapelizSyncVaultAdapterWholeFileAccess } from '../sync/papeliz-sync-local-vault-files'
import type { PapelizVaultAdapter } from '../vault/papeliz-vault-adapter'

// Papeliz's own last save of each note: its length in bytes and when, by vault and path. Kept in this
// browser's (or the desktop app's) storage whether or not Sync is loaded, so Sync can tell a note the person
// cleared in Papeliz from one another program emptied, even when its save was never reported to Sync
// (papeliz-sync-held-files.ts in the sync client). Sync counts a save only while the file is still as it
// left it (no later change on the disk). Written where Papeliz writes a note's text, against the vault the
// save was made in, and moved with renames and moves made in Papeliz. Its own IndexedDB database, written
// with strict durability, so the app's main database keeps its version.

export interface PapelizOwnNoteSave {
  savedByteLength: number
  savedAt: number
}

interface PapelizOwnNoteSaveRecord extends PapelizOwnNoteSave {
  ownNoteSaveKey: string
}

const papelizOwnNoteSavesDatabaseName = 'papeliz-own-note-saves'
const papelizOwnNoteSavesDatabaseVersion = 1
const papelizOwnNoteSavesStoreName = 'papelizOwnNoteSaves'

let papelizOwnNoteSavesDatabasePromise: Promise<IDBDatabase> | null = null

function buildPapelizOwnNoteSaveKey(papelizVaultId: string, vaultNoteRelativePath: string): string {
  return `${papelizVaultId}/${vaultNoteRelativePath}`
}

// The records a rename or move made in Papeliz carries along: the entry itself, or everything inside it when
// it's a folder. Each pair is a record's key now and its key after the move.
export function planPapelizOwnNoteSaveMoves(
  ownNoteSaveKeys: readonly string[],
  papelizVaultId: string,
  fromVaultEntryRelativePath: string,
  toVaultEntryRelativePath: string,
): [fromOwnNoteSaveKey: string, toOwnNoteSaveKey: string][] {
  const fromEntryKey = buildPapelizOwnNoteSaveKey(papelizVaultId, fromVaultEntryRelativePath)
  const toEntryKey = buildPapelizOwnNoteSaveKey(papelizVaultId, toVaultEntryRelativePath)
  return ownNoteSaveKeys.flatMap((ownNoteSaveKey): [string, string][] => {
    if (ownNoteSaveKey === fromEntryKey) return [[ownNoteSaveKey, toEntryKey]]
    if (ownNoteSaveKey.startsWith(`${fromEntryKey}/`)) return [[ownNoteSaveKey, `${toEntryKey}${ownNoteSaveKey.slice(fromEntryKey.length)}`]]
    return []
  })
}

function openPapelizOwnNoteSavesDatabase(): Promise<IDBDatabase> {
  papelizOwnNoteSavesDatabasePromise ??= new Promise<IDBDatabase>((resolveDatabase, rejectDatabase) => {
    const databaseOpenRequest = indexedDB.open(papelizOwnNoteSavesDatabaseName, papelizOwnNoteSavesDatabaseVersion)
    databaseOpenRequest.onupgradeneeded = () => {
      const ownNoteSavesDatabase = databaseOpenRequest.result
      if (!ownNoteSavesDatabase.objectStoreNames.contains(papelizOwnNoteSavesStoreName)) {
        ownNoteSavesDatabase.createObjectStore(papelizOwnNoteSavesStoreName, { keyPath: 'ownNoteSaveKey' })
      }
    }
    databaseOpenRequest.onsuccess = () => {
      const ownNoteSavesDatabase = databaseOpenRequest.result
      ownNoteSavesDatabase.onversionchange = () => {
        ownNoteSavesDatabase.close()
        papelizOwnNoteSavesDatabasePromise = null
      }
      resolveDatabase(ownNoteSavesDatabase)
    }
    databaseOpenRequest.onerror = () => {
      papelizOwnNoteSavesDatabasePromise = null
      rejectDatabase(databaseOpenRequest.error ?? new Error('The own note saves could not be opened.'))
    }
  })
  return papelizOwnNoteSavesDatabasePromise
}

function isPapelizOwnNoteSavesStoreAvailable(): boolean {
  return typeof indexedDB !== 'undefined'
}

export async function keepPapelizOwnNoteSave(papelizVaultId: string, vaultNoteRelativePath: string, ownNoteSave: PapelizOwnNoteSave): Promise<void> {
  if (!isPapelizOwnNoteSavesStoreAvailable()) return
  const ownNoteSavesDatabase = await openPapelizOwnNoteSavesDatabase()
  await new Promise<void>((resolveKeep, rejectKeep) => {
    const ownNoteSaveTransaction = ownNoteSavesDatabase.transaction(papelizOwnNoteSavesStoreName, 'readwrite', { durability: 'strict' })
    const ownNoteSaveRecord: PapelizOwnNoteSaveRecord = { ownNoteSaveKey: buildPapelizOwnNoteSaveKey(papelizVaultId, vaultNoteRelativePath), ...ownNoteSave }
    ownNoteSaveTransaction.objectStore(papelizOwnNoteSavesStoreName).put(ownNoteSaveRecord)
    ownNoteSaveTransaction.oncomplete = () => resolveKeep()
    ownNoteSaveTransaction.onerror = () => rejectKeep(ownNoteSaveTransaction.error ?? new Error('An own note save could not be kept.'))
    ownNoteSaveTransaction.onabort = () => rejectKeep(ownNoteSaveTransaction.error ?? new Error('An own note save could not be kept.'))
  })
}

// Null when Papeliz has no save of that note kept here.
export async function readPapelizOwnNoteSave(papelizVaultId: string, vaultNoteRelativePath: string): Promise<PapelizOwnNoteSave | null> {
  if (!isPapelizOwnNoteSavesStoreAvailable()) return null
  const ownNoteSavesDatabase = await openPapelizOwnNoteSavesDatabase()
  const ownNoteSaveRecord = await new Promise<PapelizOwnNoteSaveRecord | undefined>((resolveRead, rejectRead) => {
    const readRequest = ownNoteSavesDatabase
      .transaction(papelizOwnNoteSavesStoreName, 'readonly')
      .objectStore(papelizOwnNoteSavesStoreName)
      .get(buildPapelizOwnNoteSaveKey(papelizVaultId, vaultNoteRelativePath))
    readRequest.onsuccess = () => resolveRead(readRequest.result as PapelizOwnNoteSaveRecord | undefined)
    readRequest.onerror = () => rejectRead(readRequest.error ?? new Error('An own note save could not be read.'))
  })
  return ownNoteSaveRecord ? { savedByteLength: ownNoteSaveRecord.savedByteLength, savedAt: ownNoteSaveRecord.savedAt } : null
}

// A file as the vault's listing gives it.
export interface PapelizOwnNoteSaveFileStat {
  vaultFileByteLength: number
  vaultFileModifiedAt: number
}

// Whether a record counts for its file: an empty save, with the file still empty and nothing written to it since.
// The rule Sync applies (findPapelizSyncFileDamage in the sync client).
export function isPapelizOwnNoteSaveCountingFor(ownNoteSave: PapelizOwnNoteSave, fileStat: PapelizOwnNoteSaveFileStat | null): boolean {
  return ownNoteSave.savedByteLength === 0 && fileStat !== null && fileStat.vaultFileByteLength === 0 && fileStat.vaultFileModifiedAt <= ownNoteSave.savedAt
}

// A record carried across a rename made in Papeliz. One that counted just before the rename, whose file the rename
// gave a later last change (a browser folder vault renames by copying), takes the renamed file's own last change,
// so it still counts. Anything else goes across as it was: a record that didn't count never comes to count by a
// rename (a change from outside before it stays one), and a rename that kept the file's time (the desktop's) needs
// nothing.
export function carryPapelizOwnNoteSave(
  ownNoteSave: PapelizOwnNoteSave,
  fileStatBeforeRename: PapelizOwnNoteSaveFileStat | null,
  fileStatAfterRename: PapelizOwnNoteSaveFileStat | null,
): PapelizOwnNoteSave {
  if (!isPapelizOwnNoteSaveCountingFor(ownNoteSave, fileStatBeforeRename) || fileStatAfterRename === null) return ownNoteSave
  if (fileStatAfterRename.vaultFileByteLength !== 0 || fileStatAfterRename.vaultFileModifiedAt <= ownNoteSave.savedAt) return ownNoteSave
  return { savedByteLength: ownNoteSave.savedByteLength, savedAt: fileStatAfterRename.vaultFileModifiedAt }
}

// Told of each save Papeliz makes of a note in this run, as it's kept: the notes to check after a stop use it to tell
// the person's own saves from changes made outside Papeliz (note-checks/papeliz-note-checks-workspace-watch.ts).
export type PapelizOwnNoteSaveListener = (papelizVaultId: string, vaultNoteRelativePath: string, ownNoteSave: PapelizOwnNoteSave) => void

const papelizOwnNoteSaveListeners = new Set<PapelizOwnNoteSaveListener>()

// Gives back the call that stops listening.
export function listenToPapelizOwnNoteSaves(ownNoteSaveListener: PapelizOwnNoteSaveListener): () => void {
  papelizOwnNoteSaveListeners.add(ownNoteSaveListener)
  return () => papelizOwnNoteSaveListeners.delete(ownNoteSaveListener)
}

// Kept right after Papeliz wrote a note's text: never waits, never fails the save.
export function notePapelizOwnNoteSave(papelizVaultId: string, vaultNoteRelativePath: string, savedVaultNoteText: string): void {
  const ownNoteSave: PapelizOwnNoteSave = { savedByteLength: papelizOwnNoteSaveTextEncoder.encode(savedVaultNoteText).length, savedAt: Date.now() }
  for (const ownNoteSaveListener of papelizOwnNoteSaveListeners) {
    try {
      ownNoteSaveListener(papelizVaultId, vaultNoteRelativePath, ownNoteSave)
    } catch {
      // A listener's trouble never fails the save.
    }
  }
  void keepPapelizOwnNoteSave(papelizVaultId, vaultNoteRelativePath, ownNoteSave).catch(() => undefined)
}

const papelizOwnNoteSaveTextEncoder = new TextEncoder()

// A rename or move made in Papeliz, read just before the vault renames: the records it carries (the note's own,
// or every note's inside a folder), and the vault's files then, when one of them is an empty save that may count.
export interface PapelizOwnNoteSavesBeforeRename {
  papelizVaultId: string
  papelizVaultAdapter: PapelizVaultAdapter
  fromVaultEntryRelativePath: string
  ownNoteSavesByKey: ReadonlyMap<string, PapelizOwnNoteSave>
  fileStatsByPathBeforeRename: ReadonlyMap<string, PapelizOwnNoteSaveFileStat> | null
}

// Where the records go, and as what: each record's key now, its key after the move, and the record carried
// across with its file's size and last change before and after the rename.
export function planPapelizOwnNoteSaveCarries(
  ownNoteSavesBeforeRename: Omit<PapelizOwnNoteSavesBeforeRename, 'papelizVaultAdapter'>,
  toVaultEntryRelativePath: string,
  fileStatsByPathAfterRename: ReadonlyMap<string, PapelizOwnNoteSaveFileStat> | null,
): [fromOwnNoteSaveKey: string, toOwnNoteSaveKey: string, carriedOwnNoteSave: PapelizOwnNoteSave][] {
  const { papelizVaultId, fromVaultEntryRelativePath, ownNoteSavesByKey, fileStatsByPathBeforeRename } = ownNoteSavesBeforeRename
  const vaultKeyPrefixLength = buildPapelizOwnNoteSaveKey(papelizVaultId, '').length
  return planPapelizOwnNoteSaveMoves([...ownNoteSavesByKey.keys()], papelizVaultId, fromVaultEntryRelativePath, toVaultEntryRelativePath).map(
    ([fromOwnNoteSaveKey, toOwnNoteSaveKey]) => {
      const ownNoteSave = ownNoteSavesByKey.get(fromOwnNoteSaveKey)!
      const fileStatBeforeRename = fileStatsByPathBeforeRename?.get(fromOwnNoteSaveKey.slice(vaultKeyPrefixLength)) ?? null
      const fileStatAfterRename = fileStatsByPathAfterRename?.get(toOwnNoteSaveKey.slice(vaultKeyPrefixLength)) ?? null
      return [fromOwnNoteSaveKey, toOwnNoteSaveKey, carryPapelizOwnNoteSave(ownNoteSave, fileStatBeforeRename, fileStatAfterRename)]
    },
  )
}

// The vault's files with their sizes and last changes, or null where the vault can't list them.
async function listPapelizOwnNoteSaveFileStats(papelizVaultAdapter: PapelizVaultAdapter): Promise<Map<string, PapelizOwnNoteSaveFileStat> | null> {
  if (!hasPapelizSyncVaultAdapterWholeFileAccess(papelizVaultAdapter)) return null
  try {
    const vaultFileStats = await papelizVaultAdapter.listSyncableVaultFileStats()
    return new Map(vaultFileStats.map(({ vaultFileRelativePath, vaultFileByteLength, vaultFileModifiedAt }) => [vaultFileRelativePath, { vaultFileByteLength, vaultFileModifiedAt }]))
  } catch {
    return null
  }
}

async function readPapelizOwnNoteSavesOfVault(papelizVaultId: string): Promise<Map<string, PapelizOwnNoteSave>> {
  if (!isPapelizOwnNoteSavesStoreAvailable()) return new Map()
  const ownNoteSavesDatabase = await openPapelizOwnNoteSavesDatabase()
  const vaultKeyPrefix = buildPapelizOwnNoteSaveKey(papelizVaultId, '')
  const ownNoteSaveRecords = await new Promise<PapelizOwnNoteSaveRecord[]>((resolveRead, rejectRead) => {
    // Every record of this vault: their keys all start with its prefix, and sort before the prefix and U+FFFF.
    const readRequest = ownNoteSavesDatabase
      .transaction(papelizOwnNoteSavesStoreName, 'readonly')
      .objectStore(papelizOwnNoteSavesStoreName)
      .getAll(IDBKeyRange.bound(vaultKeyPrefix, `${vaultKeyPrefix}\uffff`))
    readRequest.onsuccess = () => resolveRead(readRequest.result as PapelizOwnNoteSaveRecord[])
    readRequest.onerror = () => rejectRead(readRequest.error ?? new Error('Own note saves could not be read.'))
  })
  return new Map(ownNoteSaveRecords.map((ownNoteSaveRecord) => [ownNoteSaveRecord.ownNoteSaveKey, { savedByteLength: ownNoteSaveRecord.savedByteLength, savedAt: ownNoteSaveRecord.savedAt }]))
}

// Just before a rename or move made in Papeliz. The vault's files are listed only when an empty save is among
// the records it carries. Never fails the rename: a record that can't be read stays where it is.
export async function readPapelizOwnNoteSavesBeforeRename(
  papelizVaultId: string,
  papelizVaultAdapter: PapelizVaultAdapter,
  fromVaultEntryRelativePath: string,
): Promise<PapelizOwnNoteSavesBeforeRename> {
  const ownNoteSavesByKey = new Map<string, PapelizOwnNoteSave>()
  try {
    const ownNoteSavesOfVault = await readPapelizOwnNoteSavesOfVault(papelizVaultId)
    for (const [fromOwnNoteSaveKey] of planPapelizOwnNoteSaveMoves([...ownNoteSavesOfVault.keys()], papelizVaultId, fromVaultEntryRelativePath, fromVaultEntryRelativePath)) {
      ownNoteSavesByKey.set(fromOwnNoteSaveKey, ownNoteSavesOfVault.get(fromOwnNoteSaveKey)!)
    }
  } catch {
    ownNoteSavesByKey.clear()
  }
  const isEmptySaveCarried = [...ownNoteSavesByKey.values()].some((ownNoteSave) => ownNoteSave.savedByteLength === 0)
  const fileStatsByPathBeforeRename = isEmptySaveCarried ? await listPapelizOwnNoteSaveFileStats(papelizVaultAdapter) : null
  return { papelizVaultId, papelizVaultAdapter, fromVaultEntryRelativePath, ownNoteSavesByKey, fileStatsByPathBeforeRename }
}

// Once the vault has renamed: the records go along with the note, or with every note in the folder.
export async function carryPapelizOwnNoteSavesAfterRename(ownNoteSavesBeforeRename: PapelizOwnNoteSavesBeforeRename, toVaultEntryRelativePath: string): Promise<void> {
  if (ownNoteSavesBeforeRename.ownNoteSavesByKey.size === 0 || !isPapelizOwnNoteSavesStoreAvailable()) return
  const fileStatsByPathAfterRename = ownNoteSavesBeforeRename.fileStatsByPathBeforeRename === null ? null : await listPapelizOwnNoteSaveFileStats(ownNoteSavesBeforeRename.papelizVaultAdapter)
  const plannedCarries = planPapelizOwnNoteSaveCarries(ownNoteSavesBeforeRename, toVaultEntryRelativePath, fileStatsByPathAfterRename)
  const ownNoteSavesDatabase = await openPapelizOwnNoteSavesDatabase()
  await new Promise<void>((resolveCarry, rejectCarry) => {
    const ownNoteSaveTransaction = ownNoteSavesDatabase.transaction(papelizOwnNoteSavesStoreName, 'readwrite', { durability: 'strict' })
    const ownNoteSavesStore = ownNoteSaveTransaction.objectStore(papelizOwnNoteSavesStoreName)
    for (const [fromOwnNoteSaveKey, toOwnNoteSaveKey, carriedOwnNoteSave] of plannedCarries) {
      const recordRequest = ownNoteSavesStore.get(fromOwnNoteSaveKey)
      recordRequest.onsuccess = () => {
        const ownNoteSaveRecordNow = recordRequest.result as PapelizOwnNoteSaveRecord | undefined
        if (!ownNoteSaveRecordNow) return
        // A save kept since the read before the rename goes across as it is.
        const readBeforeRename = ownNoteSavesBeforeRename.ownNoteSavesByKey.get(fromOwnNoteSaveKey)
        const isReadBeforeRename = readBeforeRename?.savedAt === ownNoteSaveRecordNow.savedAt && readBeforeRename.savedByteLength === ownNoteSaveRecordNow.savedByteLength
        const carriedOwnNoteSaveRecord: PapelizOwnNoteSaveRecord = {
          ownNoteSaveKey: toOwnNoteSaveKey,
          ...(isReadBeforeRename ? carriedOwnNoteSave : { savedByteLength: ownNoteSaveRecordNow.savedByteLength, savedAt: ownNoteSaveRecordNow.savedAt }),
        }
        ownNoteSavesStore.delete(fromOwnNoteSaveKey)
        ownNoteSavesStore.put(carriedOwnNoteSaveRecord)
      }
    }
    ownNoteSaveTransaction.oncomplete = () => resolveCarry()
    ownNoteSaveTransaction.onerror = () => rejectCarry(ownNoteSaveTransaction.error ?? new Error('Own note saves could not be moved.'))
    ownNoteSaveTransaction.onabort = () => rejectCarry(ownNoteSaveTransaction.error ?? new Error('Own note saves could not be moved.'))
  })
}
