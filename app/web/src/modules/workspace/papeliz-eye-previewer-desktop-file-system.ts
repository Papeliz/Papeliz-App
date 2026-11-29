import type { PapelizDesktopFileSystem, PapelizDesktopFileSystemEntry } from '../desktop/papeliz-desktop-platform-contract'
import type { PapelizNoteCheckNewerLeftover } from '../note-checks/papeliz-note-checks-store'
import { computePapelizDesktopSavingFileNameHash } from '../note-checks/papeliz-note-checks-workspace-watch'
import { getVaultEntryName } from '../vault/papeliz-vault-relative-paths'

// The eye previewer's stand-in for Papeliz for Windows' file system (development builds only,
// papeliz-workspace-eye-previewer.ts), for Newer Changes Found: the made-up vault's folder in memory, holding its note
// as saved and the saving file a stop left beside it with newer typing. The note's card judges the newer typing on it,
// as it would on the disk, and a file the question sends to the vault's trash moves there in memory. It never reads or
// writes the real disk.

const papelizEyePreviewerDesktopVaultFolderPath = 'C:\\Users\\Preview\\Documents\\Papeliz\\Preview vault'
const papelizDesktopPathSeparator = '\\'

interface PapelizEyePreviewerDesktopFileInMemory {
  desktopFileBytes: Uint8Array
  desktopEntryModifiedAt: number
}

function readParentDesktopFolderPath(desktopEntryPath: string): string {
  return desktopEntryPath.slice(0, Math.max(0, desktopEntryPath.lastIndexOf(papelizDesktopPathSeparator)))
}

function failDesktopFileCall(desktopFileSystemFailureKind: 'not-found' | 'name-taken'): never {
  throw Object.assign(new Error(desktopFileSystemFailureKind === 'not-found' ? 'File Not Found' : 'Name Taken'), { desktopFileSystemFailureKind })
}

// A file system in memory: files by their path, and the folders made or holding a file.
function createPapelizEyePreviewerDesktopFileSystemInMemory(desktopFilesByPath: Map<string, PapelizEyePreviewerDesktopFileInMemory>): PapelizDesktopFileSystem {
  const desktopFolderPaths = new Set<string>()
  const noteFolderPath = (desktopFilePath: string) => {
    for (let parentFolderPath = readParentDesktopFolderPath(desktopFilePath); parentFolderPath.length > 0; parentFolderPath = readParentDesktopFolderPath(parentFolderPath)) {
      desktopFolderPaths.add(parentFolderPath)
    }
  }
  for (const desktopFilePath of desktopFilesByPath.keys()) noteFolderPath(desktopFilePath)
  const readFile = (desktopFilePath: string) => desktopFilesByPath.get(desktopFilePath) ?? failDesktopFileCall('not-found')
  const writeFile = (desktopFilePath: string, desktopFileBytes: Uint8Array) => {
    desktopFilesByPath.set(desktopFilePath, { desktopFileBytes, desktopEntryModifiedAt: Date.now() })
    noteFolderPath(desktopFilePath)
  }
  const describeEntry = (desktopEntryPath: string): PapelizDesktopFileSystemEntry | null => {
    const desktopEntryName = desktopEntryPath.slice(desktopEntryPath.lastIndexOf(papelizDesktopPathSeparator) + 1)
    const desktopFile = desktopFilesByPath.get(desktopEntryPath)
    if (desktopFile !== undefined) {
      return { desktopEntryName, isDesktopEntryFolder: false, desktopFileByteCount: desktopFile.desktopFileBytes.byteLength, desktopEntryModifiedAt: desktopFile.desktopEntryModifiedAt }
    }
    return desktopFolderPaths.has(desktopEntryPath) ? { desktopEntryName, isDesktopEntryFolder: true, desktopFileByteCount: null, desktopEntryModifiedAt: null } : null
  }
  const isEntryThere = (desktopEntryPath: string) => desktopFilesByPath.has(desktopEntryPath) || desktopFolderPaths.has(desktopEntryPath)
  return {
    listDesktopFolderEntries: async (desktopFolderPath) =>
      [...new Set([...desktopFilesByPath.keys(), ...desktopFolderPaths])]
        .filter((desktopEntryPath) => readParentDesktopFolderPath(desktopEntryPath) === desktopFolderPath)
        .flatMap((desktopEntryPath) => describeEntry(desktopEntryPath) ?? []),
    readDesktopEntry: async (desktopEntryPath) => describeEntry(desktopEntryPath),
    readDesktopFileText: async (desktopFilePath) => new TextDecoder().decode(readFile(desktopFilePath).desktopFileBytes),
    readDesktopFileBytes: async (desktopFilePath) => readFile(desktopFilePath).desktopFileBytes,
    writeDesktopFileText: async (desktopFilePath, desktopFileText) => writeFile(desktopFilePath, new TextEncoder().encode(desktopFileText)),
    writeDesktopFileBytes: async (desktopFilePath, desktopFileBytes) => writeFile(desktopFilePath, desktopFileBytes),
    makeDesktopFolder: async (desktopFolderPath) => {
      desktopFolderPaths.add(desktopFolderPath)
      noteFolderPath(desktopFolderPath)
    },
    renameDesktopEntry: async (fromDesktopEntryPath, toDesktopEntryPath) => {
      if (isEntryThere(toDesktopEntryPath)) failDesktopFileCall('name-taken')
      writeFile(toDesktopEntryPath, readFile(fromDesktopEntryPath).desktopFileBytes)
      desktopFilesByPath.delete(fromDesktopEntryPath)
    },
    copyDesktopEntry: async (fromDesktopEntryPath, toDesktopEntryPath) => {
      if (isEntryThere(toDesktopEntryPath)) failDesktopFileCall('name-taken')
      writeFile(toDesktopEntryPath, readFile(fromDesktopEntryPath).desktopFileBytes)
    },
    removeDesktopEntry: async (desktopEntryPath) => {
      desktopFilesByPath.delete(desktopEntryPath)
      desktopFolderPaths.delete(desktopEntryPath)
    },
    joinDesktopPath: (desktopFolderPath, ...desktopPathNames) => [desktopFolderPath, ...desktopPathNames].join(papelizDesktopPathSeparator),
  }
}

// The made-up vault's note with newer typing a stop left: the note as saved an hour ago, the saving file ten minutes
// ago with a line more. Gives back the stand-in file system and the question it asks, for the note checks' store.
export function createPapelizEyePreviewerNewerChangesStandIn(
  papelizVaultId: string,
  vaultNoteRelativePath: string,
  savedVaultNoteText: string,
): { desktopFileSystemPreviewStandIn: PapelizDesktopFileSystem; previewNewerLeftover: PapelizNoteCheckNewerLeftover } {
  const previewNow = Date.now()
  const vaultNoteDesktopPath = [papelizEyePreviewerDesktopVaultFolderPath, ...vaultNoteRelativePath.split('/')].join(papelizDesktopPathSeparator)
  // Named as the desktop app names a saving file: a hash of the note's name, then a stamp.
  const savingFileNameHashText = computePapelizDesktopSavingFileNameHash(getVaultEntryName(vaultNoteRelativePath)).toString(16).padStart(8, '0')
  const leftoverSavingFilePath = [readParentDesktopFolderPath(vaultNoteDesktopPath), `.${savingFileNameHashText}-0a1b2c3d4e5f.papeliz-saving`].join(papelizDesktopPathSeparator)
  const savedVaultNoteBytes = new TextEncoder().encode(savedVaultNoteText)
  const vaultFileModifiedAt = previewNow - 60 * 60_000
  const desktopFilesByPath = new Map<string, PapelizEyePreviewerDesktopFileInMemory>([
    [vaultNoteDesktopPath, { desktopFileBytes: savedVaultNoteBytes, desktopEntryModifiedAt: vaultFileModifiedAt }],
    [
      leftoverSavingFilePath,
      {
        desktopFileBytes: new TextEncoder().encode(`${savedVaultNoteText.trimEnd()}\n\nThe south bed gets the new kale seedlings on Saturday.\n`),
        desktopEntryModifiedAt: previewNow - 10 * 60_000,
      },
    ],
  ])
  return {
    desktopFileSystemPreviewStandIn: createPapelizEyePreviewerDesktopFileSystemInMemory(desktopFilesByPath),
    previewNewerLeftover: {
      leftoverSavingFilePath,
      vaultFileRelativePath: vaultNoteRelativePath,
      leftoverSavedAt: previewNow - 10 * 60_000,
      vaultFileModifiedAt,
      vaultFileByteCount: savedVaultNoteBytes.byteLength,
      everyLeftoverSavingFilePath: [leftoverSavingFilePath],
      papelizVaultId,
      desktopVaultFolderPath: papelizEyePreviewerDesktopVaultFolderPath,
      vaultFileRelativePathAtFind: vaultNoteRelativePath,
      noteCheckFindStartedAt: previewNow,
      latestOwnNoteSave: null,
      hasSaveTakenInOutsideChange: false,
    },
  }
}
