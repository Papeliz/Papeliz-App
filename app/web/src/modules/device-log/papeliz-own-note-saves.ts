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
const papelizOwnNoteSaveHashedKeyPrefix = 'sha256:'

let papelizOwnNoteSavesDatabasePromise: Promise<IDBDatabase> | null = null

const papelizOwnNoteSaveTextEncoder = new TextEncoder()

function buildPapelizOwnNoteSaveKey(papelizVaultId: string, vaultNoteRelativePath: string): string {
  return `${papelizVaultId}/${vaultNoteRelativePath}`
}

const papelizSha256RoundConstants = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
])

function computePureSha256Hex(inputBytes: Uint8Array): string {
  const rotateRight32 = (wordValue: number, shiftBits: number) => (wordValue >>> shiftBits) | (wordValue << (32 - shiftBits))
  const paddedByteLength = Math.ceil((inputBytes.length + 9) / 64) * 64
  const paddedMessageBytes = new Uint8Array(paddedByteLength)
  paddedMessageBytes.set(inputBytes)
  paddedMessageBytes[inputBytes.length] = 0x80
  const paddedMessageView = new DataView(paddedMessageBytes.buffer)
  const bitLengthHigh = Math.floor(inputBytes.length / 0x20000000)
  const bitLengthLow = (inputBytes.length << 3) >>> 0
  paddedMessageView.setUint32(paddedByteLength - 8, bitLengthHigh, false)
  paddedMessageView.setUint32(paddedByteLength - 4, bitLengthLow, false)

  let hashWord0 = 0x6a09e667
  let hashWord1 = 0xbb67ae85
  let hashWord2 = 0x3c6ef372
  let hashWord3 = 0xa54ff53a
  let hashWord4 = 0x510e527f
  let hashWord5 = 0x9b05688c
  let hashWord6 = 0x1f83d9ab
  let hashWord7 = 0x5be0cd19
  const messageScheduleWords = new Uint32Array(64)

  for (let blockByteOffset = 0; blockByteOffset < paddedByteLength; blockByteOffset += 64) {
    for (let scheduleWordIndex = 0; scheduleWordIndex < 16; scheduleWordIndex += 1) {
      messageScheduleWords[scheduleWordIndex] = paddedMessageView.getUint32(blockByteOffset + scheduleWordIndex * 4, false)
    }
    for (let scheduleWordIndex = 16; scheduleWordIndex < 64; scheduleWordIndex += 1) {
      const wordMinus15 = messageScheduleWords[scheduleWordIndex - 15]!
      const wordMinus2 = messageScheduleWords[scheduleWordIndex - 2]!
      const smallSigma0 = rotateRight32(wordMinus15, 7) ^ rotateRight32(wordMinus15, 18) ^ (wordMinus15 >>> 3)
      const smallSigma1 = rotateRight32(wordMinus2, 17) ^ rotateRight32(wordMinus2, 19) ^ (wordMinus2 >>> 10)
      messageScheduleWords[scheduleWordIndex] = (messageScheduleWords[scheduleWordIndex - 16]! + smallSigma0 + messageScheduleWords[scheduleWordIndex - 7]! + smallSigma1) >>> 0
    }
    let stateWordA = hashWord0
    let stateWordB = hashWord1
    let stateWordC = hashWord2
    let stateWordD = hashWord3
    let stateWordE = hashWord4
    let stateWordF = hashWord5
    let stateWordG = hashWord6
    let stateWordH = hashWord7
    for (let roundIndex = 0; roundIndex < 64; roundIndex += 1) {
      const bigSigma1 = rotateRight32(stateWordE, 6) ^ rotateRight32(stateWordE, 11) ^ rotateRight32(stateWordE, 25)
      const choiceWord = (stateWordE & stateWordF) ^ (~stateWordE & stateWordG)
      const tempWord1 = (stateWordH + bigSigma1 + choiceWord + papelizSha256RoundConstants[roundIndex]! + messageScheduleWords[roundIndex]!) >>> 0
      const bigSigma0 = rotateRight32(stateWordA, 2) ^ rotateRight32(stateWordA, 13) ^ rotateRight32(stateWordA, 22)
      const majorityWord = (stateWordA & stateWordB) ^ (stateWordA & stateWordC) ^ (stateWordB & stateWordC)
      const tempWord2 = (bigSigma0 + majorityWord) >>> 0
      stateWordH = stateWordG
      stateWordG = stateWordF
      stateWordF = stateWordE
      stateWordE = (stateWordD + tempWord1) >>> 0
      stateWordD = stateWordC
      stateWordC = stateWordB
      stateWordB = stateWordA
      stateWordA = (tempWord1 + tempWord2) >>> 0
    }
    hashWord0 = (hashWord0 + stateWordA) >>> 0
    hashWord1 = (hashWord1 + stateWordB) >>> 0
    hashWord2 = (hashWord2 + stateWordC) >>> 0
    hashWord3 = (hashWord3 + stateWordD) >>> 0
    hashWord4 = (hashWord4 + stateWordE) >>> 0
    hashWord5 = (hashWord5 + stateWordF) >>> 0
    hashWord6 = (hashWord6 + stateWordG) >>> 0
    hashWord7 = (hashWord7 + stateWordH) >>> 0
  }
  return [hashWord0, hashWord1, hashWord2, hashWord3, hashWord4, hashWord5, hashWord6, hashWord7]
    .map((hashWord) => hashWord.toString(16).padStart(8, '0'))
    .join('')
}

// Non-reversible IndexedDB key so persisted records never expose plaintext vault note relative paths.
export async function hashPapelizOwnNoteSaveKey(papelizVaultId: string, vaultNoteRelativePath: string): Promise<string> {
  const plainOwnNoteSaveKeyBytes = papelizOwnNoteSaveTextEncoder.encode(buildPapelizOwnNoteSaveKey(papelizVaultId, vaultNoteRelativePath))
  const subtleCrypto = typeof globalThis.crypto === 'undefined' ? undefined : globalThis.crypto.subtle
  if (subtleCrypto !== undefined) {
    const digestBytes = new Uint8Array(await subtleCrypto.digest('SHA-256', plainOwnNoteSaveKeyBytes))
    const digestHex = [...digestBytes].map((digestByte) => digestByte.toString(16).padStart(2, '0')).join('')
    return `${papelizOwnNoteSaveHashedKeyPrefix}${digestHex}`
  }
  return `${papelizOwnNoteSaveHashedKeyPrefix}${computePureSha256Hex(plainOwnNoteSaveKeyBytes)}`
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
  const hashedOwnNoteSaveKey = await hashPapelizOwnNoteSaveKey(papelizVaultId, vaultNoteRelativePath)
  const ownNoteSavesDatabase = await openPapelizOwnNoteSavesDatabase()
  await new Promise<void>((resolveKeep, rejectKeep) => {
    const ownNoteSaveTransaction = ownNoteSavesDatabase.transaction(papelizOwnNoteSavesStoreName, 'readwrite', { durability: 'strict' })
    const ownNoteSaveRecord: PapelizOwnNoteSaveRecord = { ownNoteSaveKey: hashedOwnNoteSaveKey, ...ownNoteSave }
    ownNoteSaveTransaction.objectStore(papelizOwnNoteSavesStoreName).put(ownNoteSaveRecord)
    ownNoteSaveTransaction.oncomplete = () => resolveKeep()
    ownNoteSaveTransaction.onerror = () => rejectKeep(ownNoteSaveTransaction.error ?? new Error('An own note save could not be kept.'))
    ownNoteSaveTransaction.onabort = () => rejectKeep(ownNoteSaveTransaction.error ?? new Error('An own note save could not be kept.'))
  })
}

// Null when Papeliz has no save of that note kept here.
export async function readPapelizOwnNoteSave(papelizVaultId: string, vaultNoteRelativePath: string): Promise<PapelizOwnNoteSave | null> {
  if (!isPapelizOwnNoteSavesStoreAvailable()) return null
  const hashedOwnNoteSaveKey = await hashPapelizOwnNoteSaveKey(papelizVaultId, vaultNoteRelativePath)
  const legacyOwnNoteSaveKey = buildPapelizOwnNoteSaveKey(papelizVaultId, vaultNoteRelativePath)
  const ownNoteSavesDatabase = await openPapelizOwnNoteSavesDatabase()
  const ownNoteSaveRecord = await new Promise<PapelizOwnNoteSaveRecord | undefined>((resolveRead, rejectRead) => {
    const ownNoteSavesStore = ownNoteSavesDatabase.transaction(papelizOwnNoteSavesStoreName, 'readonly').objectStore(papelizOwnNoteSavesStoreName)
    const hashedReadRequest = ownNoteSavesStore.get(hashedOwnNoteSaveKey)
    hashedReadRequest.onsuccess = () => {
      const hashedRecord = hashedReadRequest.result as PapelizOwnNoteSaveRecord | undefined
      if (hashedRecord !== undefined) {
        resolveRead(hashedRecord)
        return
      }
      const legacyReadRequest = ownNoteSavesStore.get(legacyOwnNoteSaveKey)
      legacyReadRequest.onsuccess = () => resolveRead(legacyReadRequest.result as PapelizOwnNoteSaveRecord | undefined)
      legacyReadRequest.onerror = () => rejectRead(legacyReadRequest.error ?? new Error('An own note save could not be read.'))
    }
    hashedReadRequest.onerror = () => rejectRead(hashedReadRequest.error ?? new Error('An own note save could not be read.'))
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

// Just before a rename or move made in Papeliz. Looks up records by each file's hashed key from the
// vault's own listing, so IndexedDB never stores plaintext relative paths. The vault's files are listed
// only when an empty save is among the records it carries. Never fails the rename: a record that can't be
// read stays where it is.
export async function readPapelizOwnNoteSavesBeforeRename(
  papelizVaultId: string,
  papelizVaultAdapter: PapelizVaultAdapter,
  fromVaultEntryRelativePath: string,
): Promise<PapelizOwnNoteSavesBeforeRename> {
  const ownNoteSavesByKey = new Map<string, PapelizOwnNoteSave>()
  if (isPapelizOwnNoteSavesStoreAvailable()) {
    try {
      const candidateVaultNoteRelativePaths = new Set<string>([fromVaultEntryRelativePath])
      const vaultTreeEntries = await papelizVaultAdapter.listVaultTreeEntries({ isEveryHiddenVaultEntryListed: true }).catch(() => [])
      for (const vaultTreeEntry of vaultTreeEntries) {
        if (vaultTreeEntry.vaultEntryKind === 'folder') continue
        if (
          vaultTreeEntry.vaultEntryRelativePath === fromVaultEntryRelativePath ||
          vaultTreeEntry.vaultEntryRelativePath.startsWith(`${fromVaultEntryRelativePath}/`)
        ) {
          candidateVaultNoteRelativePaths.add(vaultTreeEntry.vaultEntryRelativePath)
        }
      }
      for (const candidateVaultNoteRelativePath of candidateVaultNoteRelativePaths) {
        const ownNoteSave = await readPapelizOwnNoteSave(papelizVaultId, candidateVaultNoteRelativePath)
        if (ownNoteSave !== null) {
          ownNoteSavesByKey.set(buildPapelizOwnNoteSaveKey(papelizVaultId, candidateVaultNoteRelativePath), ownNoteSave)
        }
      }
    } catch {
      ownNoteSavesByKey.clear()
    }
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
  const vaultKeyPrefixLength = buildPapelizOwnNoteSaveKey(ownNoteSavesBeforeRename.papelizVaultId, '').length
  const hashedPlannedCarries = await Promise.all(
    plannedCarries.map(async ([fromOwnNoteSaveKey, toOwnNoteSaveKey, carriedOwnNoteSave]) => ({
      fromLegacyOwnNoteSaveKey: fromOwnNoteSaveKey,
      fromHashedOwnNoteSaveKey: await hashPapelizOwnNoteSaveKey(ownNoteSavesBeforeRename.papelizVaultId, fromOwnNoteSaveKey.slice(vaultKeyPrefixLength)),
      toHashedOwnNoteSaveKey: await hashPapelizOwnNoteSaveKey(ownNoteSavesBeforeRename.papelizVaultId, toOwnNoteSaveKey.slice(vaultKeyPrefixLength)),
      carriedOwnNoteSave,
    })),
  )
  const ownNoteSavesDatabase = await openPapelizOwnNoteSavesDatabase()
  await new Promise<void>((resolveCarry, rejectCarry) => {
    const ownNoteSaveTransaction = ownNoteSavesDatabase.transaction(papelizOwnNoteSavesStoreName, 'readwrite', { durability: 'strict' })
    const ownNoteSavesStore = ownNoteSaveTransaction.objectStore(papelizOwnNoteSavesStoreName)
    for (const { fromLegacyOwnNoteSaveKey, fromHashedOwnNoteSaveKey, toHashedOwnNoteSaveKey, carriedOwnNoteSave } of hashedPlannedCarries) {
      const carryFoundRecord = (ownNoteSaveRecordNow: PapelizOwnNoteSaveRecord) => {
        // A save kept since the read before the rename goes across as it is.
        const readBeforeRename = ownNoteSavesBeforeRename.ownNoteSavesByKey.get(fromLegacyOwnNoteSaveKey)
        const isReadBeforeRename = readBeforeRename?.savedAt === ownNoteSaveRecordNow.savedAt && readBeforeRename.savedByteLength === ownNoteSaveRecordNow.savedByteLength
        const carriedOwnNoteSaveRecord: PapelizOwnNoteSaveRecord = {
          ownNoteSaveKey: toHashedOwnNoteSaveKey,
          ...(isReadBeforeRename ? carriedOwnNoteSave : { savedByteLength: ownNoteSaveRecordNow.savedByteLength, savedAt: ownNoteSaveRecordNow.savedAt }),
        }
        ownNoteSavesStore.delete(fromHashedOwnNoteSaveKey)
        ownNoteSavesStore.delete(fromLegacyOwnNoteSaveKey)
        ownNoteSavesStore.put(carriedOwnNoteSaveRecord)
      }
      const hashedRecordRequest = ownNoteSavesStore.get(fromHashedOwnNoteSaveKey)
      hashedRecordRequest.onsuccess = () => {
        const hashedRecordNow = hashedRecordRequest.result as PapelizOwnNoteSaveRecord | undefined
        if (hashedRecordNow !== undefined) {
          carryFoundRecord(hashedRecordNow)
          return
        }
        const legacyRecordRequest = ownNoteSavesStore.get(fromLegacyOwnNoteSaveKey)
        legacyRecordRequest.onsuccess = () => {
          const legacyRecordNow = legacyRecordRequest.result as PapelizOwnNoteSaveRecord | undefined
          if (legacyRecordNow !== undefined) carryFoundRecord(legacyRecordNow)
        }
      }
    }
    ownNoteSaveTransaction.oncomplete = () => resolveCarry()
    ownNoteSaveTransaction.onerror = () => rejectCarry(ownNoteSaveTransaction.error ?? new Error('Own note saves could not be moved.'))
    ownNoteSaveTransaction.onabort = () => rejectCarry(ownNoteSaveTransaction.error ?? new Error('Own note saves could not be moved.'))
  })
}
