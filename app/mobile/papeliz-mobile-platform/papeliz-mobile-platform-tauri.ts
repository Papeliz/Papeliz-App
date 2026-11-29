// The Android and iOS app's side of `virtual:papeliz-mobile-platform`
// (app/web/src/modules/mobile/papeliz-mobile-platform-contract.ts). The mobile build points the
// webapp's Vite build at this file (PAPELIZ_WEBAPP_MOBILE_PLATFORM_ENTRY), so its @tauri-apps imports
// resolve from app/mobile and papeliz.com never carries them. It gives:
// - the phone layout (papeliz-mobile-layout/), drawn in place of the web's once a vault is open;
// - App Storage, the vault folders kept inside Papeliz's own data folder on the phone, through Tauri's
//   fs plugin for reads/listings and Papeliz's power-safe native commands for whole-file writes, moves,
//   and copies (src/papeliz_mobile_power_safe_saves.rs). Both the capability file
//   (app/mobile/capabilities/papeliz-mobile-main-window.json) and the native commands restrict access
//   strictly to <app data>/Vaults. Its file calls keep the desktop contract's shape
//   (PapelizDesktopFileSystem), the one native folder contract both apps share;
// - links opening in the phone's browser;
// - Android's own save screen for exports and backups, through Papeliz's save command
//   (src/papeliz_mobile_export_file_save.rs);
// - a fetch from the native side, for Papeliz's release version files on GitHub.
import { getVersion } from '@tauri-apps/api/app'
import { invoke } from '@tauri-apps/api/core'
import { appDataDir, sep } from '@tauri-apps/api/path'
import { exists, mkdir, readDir, readFile, readTextFile, remove, stat } from '@tauri-apps/plugin-fs'
import { fetch as fetchFromTauriNativeSide } from '@tauri-apps/plugin-http'
import { openUrl } from '@tauri-apps/plugin-opener'
import type {
  PapelizDesktopFileSystem,
  PapelizDesktopFileSystemEntry,
  PapelizDesktopFileSystemFailure,
  PapelizDesktopFileSystemFailureKind,
} from '../../web/src/modules/desktop/papeliz-desktop-platform-contract'
import type {
  PapelizMobilePlatformLoadResult,
  PapelizMobileSaveFileOutcome,
  PapelizMobileSaveFileRequest,
} from '../../web/src/modules/mobile/papeliz-mobile-platform-contract'

export { PapelizMobileWorkspaceLayout } from '../papeliz-mobile-layout/papeliz-mobile-workspace-layout'

const papelizMobileAppStorageFolderName = 'Vaults'

// Matches PAPELIZ_MOBILE_EXPORT_MAX_FILE_BYTES in src/papeliz_mobile_export_file_save.rs (64 MiB).
const papelizMobileExportFileMaxByteCount = 64 * 1024 * 1024
const papelizMobileExportFileMaxBase64Length = Math.ceil(papelizMobileExportFileMaxByteCount / 3) * 4

// Header naming the target file for power-safe mobile vault writes; bytes travel as the request body.
const papelizMobileVaultFilePathHeaderName = 'papeliz-mobile-vault-file-path'

const papelizMobileRustCommandNames = {
  saveExportFile: 'save_papeliz_mobile_export_file',
  writeVaultFileWhole: 'write_papeliz_mobile_vault_file_whole',
  renameVaultEntryNoOverwrite: 'rename_papeliz_mobile_vault_entry_no_overwrite',
  copyVaultEntryNoOverwrite: 'copy_papeliz_mobile_vault_entry_no_overwrite',
} as const

function mobileEntryNameFromPath(mobileEntryPath: string): string {
  return mobileEntryPath.split(/[\\/]+/).filter(Boolean).pop() ?? mobileEntryPath
}

function joinMobilePath(mobileFolderPath: string, ...mobilePathNames: string[]): string {
  const mobilePathSeparator = sep()
  const trimmedMobilePathParts = [
    mobileFolderPath.replace(/[\\/]+$/, ''),
    ...mobilePathNames.map((mobilePathName) => mobilePathName.replace(/^[\\/]+|[\\/]+$/g, '')),
  ]
  return trimmedMobilePathParts.filter((mobilePathPart) => mobilePathPart.length > 0).join(mobilePathSeparator)
}

// The POSIX error numbers (errno) behind each failure the app names, plus ENAMETOOLONG on Android
// and iOS and ERROR_ALREADY_EXISTS for local desktop-preview runs. Rust messages end with
// "(os error <number>)".
const papelizMobileFailureKindByErrorNumber: ReadonlyMap<number, PapelizDesktopFileSystemFailureKind> = new Map([
  [1, 'no-permission'], // EPERM
  [2, 'not-found'], // ENOENT
  [13, 'no-permission'], // EACCES
  [16, 'in-use'], // EBUSY
  [17, 'name-taken'], // EEXIST
  [28, 'disk-full'], // ENOSPC
  [36, 'other'], // ENAMETOOLONG (Android / Linux)
  [63, 'other'], // ENAMETOOLONG (iOS / macOS)
  [183, 'name-taken'], // ERROR_ALREADY_EXISTS (Windows preview)
])

function createPapelizMobileFileSystemFailure(
  failureMessage: string,
  desktopFileSystemFailureKind: PapelizDesktopFileSystemFailureKind,
): PapelizDesktopFileSystemFailure {
  return Object.assign(new Error(failureMessage), { desktopFileSystemFailureKind })
}

function papelizMobileFileSystemFailureFrom(fileCallError: unknown): PapelizDesktopFileSystemFailure {
  if (fileCallError instanceof Error && 'desktopFileSystemFailureKind' in fileCallError) {
    return fileCallError as PapelizDesktopFileSystemFailure
  }
  const failureMessage = fileCallError instanceof Error ? fileCallError.message : String(fileCallError)
  const errorNumber = /\(os error (\d+)\)/.exec(failureMessage)?.[1]
  const failureKindFromErrorNumber = errorNumber ? papelizMobileFailureKindByErrorNumber.get(Number(errorNumber)) : undefined
  // A path outside the app's Vaults folder is refused by the fs scope or mobile save commands.
  const desktopFileSystemFailureKind = failureKindFromErrorNumber ?? (failureMessage.startsWith('forbidden path') ? 'no-permission' : 'other')
  return createPapelizMobileFileSystemFailure(failureMessage, desktopFileSystemFailureKind)
}

// Every file call throws a failure the app can name ("No Permission", "Phone Full").
function withPapelizMobileFileSystemFailures<FileCallArguments extends unknown[], FileCallResult>(
  fileCall: (...fileCallArguments: FileCallArguments) => Promise<FileCallResult>,
): (...fileCallArguments: FileCallArguments) => Promise<FileCallResult> {
  return async (...fileCallArguments) => {
    try {
      return await fileCall(...fileCallArguments)
    } catch (fileCallError) {
      throw papelizMobileFileSystemFailureFrom(fileCallError)
    }
  }
}

// Writes the whole new file into a unique flushed temporary file beside the target in Rust, then
// atomically renames it over the target and syncs the parent directory
// (src/papeliz_mobile_power_safe_saves.rs).
async function replaceMobileFileWhole(mobileFilePath: string, mobileFileBytes: Uint8Array): Promise<void> {
  await invoke<void>(papelizMobileRustCommandNames.writeVaultFileWhole, mobileFileBytes, {
    headers: { [papelizMobileVaultFilePathHeaderName]: encodeURIComponent(mobileFilePath) },
  })
}

const papelizMobileFolderStatBatchSize = 16

async function readMobileFolderEntriesWithStats(mobileFolderPath: string): Promise<PapelizDesktopFileSystemEntry[]> {
  const mobileFolderChildren = await readDir(mobileFolderPath)
  const mobileFolderEntries: PapelizDesktopFileSystemEntry[] = []
  for (let childBatchStart = 0; childBatchStart < mobileFolderChildren.length; childBatchStart += papelizMobileFolderStatBatchSize) {
    const mobileFolderChildBatch = mobileFolderChildren.slice(childBatchStart, childBatchStart + papelizMobileFolderStatBatchSize)
    const batchEntriesWithStats = await Promise.all(
      mobileFolderChildBatch.map(async (mobileFolderChild): Promise<PapelizDesktopFileSystemEntry> => {
        if (mobileFolderChild.isDirectory) {
          return {
            desktopEntryName: mobileFolderChild.name,
            isDesktopEntryFolder: true,
            desktopFileByteCount: null,
            desktopEntryModifiedAt: null,
          }
        }
        try {
          const mobileChildStat = await stat(joinMobilePath(mobileFolderPath, mobileFolderChild.name))
          return {
            desktopEntryName: mobileFolderChild.name,
            isDesktopEntryFolder: mobileChildStat.isDirectory,
            desktopFileByteCount: mobileChildStat.isDirectory ? null : mobileChildStat.size,
            desktopEntryModifiedAt: mobileChildStat.isDirectory ? null : (mobileChildStat.mtime?.getTime() ?? null),
          }
        } catch {
          return {
            desktopEntryName: mobileFolderChild.name,
            isDesktopEntryFolder: false,
            desktopFileByteCount: null,
            desktopEntryModifiedAt: null,
          }
        }
      }),
    )
    mobileFolderEntries.push(...batchEntriesWithStats)
  }
  return mobileFolderEntries
}

const papelizTauriMobileAppStorageFileSystem: PapelizDesktopFileSystem = {
  // Returns each child's name, kind, and file size/modified time when available so Sync scans skip
  // reading unchanged files whole.
  listDesktopFolderEntries: withPapelizMobileFileSystemFailures(readMobileFolderEntriesWithStats),
  readDesktopEntry: withPapelizMobileFileSystemFailures(async (mobileEntryPath: string): Promise<PapelizDesktopFileSystemEntry | null> => {
    if (!(await exists(mobileEntryPath))) return null
    const mobileEntryInfo = await stat(mobileEntryPath)
    return {
      desktopEntryName: mobileEntryNameFromPath(mobileEntryPath),
      isDesktopEntryFolder: mobileEntryInfo.isDirectory,
      desktopFileByteCount: mobileEntryInfo.isDirectory ? null : mobileEntryInfo.size,
      desktopEntryModifiedAt: mobileEntryInfo.isDirectory ? null : (mobileEntryInfo.mtime?.getTime() ?? null),
    }
  }),
  readDesktopFileText: withPapelizMobileFileSystemFailures((mobileFilePath: string) => readTextFile(mobileFilePath)),
  readDesktopFileBytes: withPapelizMobileFileSystemFailures((mobileFilePath: string) => readFile(mobileFilePath)),
  writeDesktopFileText: withPapelizMobileFileSystemFailures((mobileFilePath: string, mobileFileText: string) =>
    replaceMobileFileWhole(mobileFilePath, new TextEncoder().encode(mobileFileText)),
  ),
  writeDesktopFileBytes: withPapelizMobileFileSystemFailures((mobileFilePath: string, mobileFileBytes: Uint8Array) =>
    replaceMobileFileWhole(mobileFilePath, mobileFileBytes),
  ),
  makeDesktopFolder: withPapelizMobileFileSystemFailures((mobileFolderPath: string) => mkdir(mobileFolderPath, { recursive: true })),
  renameDesktopEntry: withPapelizMobileFileSystemFailures((fromMobileEntryPath: string, toMobileEntryPath: string) =>
    invoke<void>(papelizMobileRustCommandNames.renameVaultEntryNoOverwrite, {
      fromMobileVaultEntryPath: fromMobileEntryPath,
      toMobileVaultEntryPath: toMobileEntryPath,
    }),
  ),
  copyDesktopEntry: withPapelizMobileFileSystemFailures((fromMobileEntryPath: string, toMobileEntryPath: string) =>
    invoke<void>(papelizMobileRustCommandNames.copyVaultEntryNoOverwrite, {
      fromMobileVaultEntryPath: fromMobileEntryPath,
      toMobileVaultEntryPath: toMobileEntryPath,
    }),
  ),
  removeDesktopEntry: withPapelizMobileFileSystemFailures((mobileEntryPath: string) => remove(mobileEntryPath, { recursive: true })),
  joinDesktopPath: joinMobilePath,
}

// The file's bytes as standard RFC 4648 base64 text, the form the save command takes them in.
function readMobileFileBlobAsBase64Text(mobileFileBlob: Blob): Promise<string> {
  return new Promise((resolveBase64Text, rejectBase64Text) => {
    const mobileFileReader = new FileReader()
    mobileFileReader.onload = () => {
      const mobileFileDataUrl = String(mobileFileReader.result)
      const base64TextStart = mobileFileDataUrl.indexOf(',') + 1
      resolveBase64Text(base64TextStart === 0 ? '' : mobileFileDataUrl.slice(base64TextStart))
    }
    mobileFileReader.onerror = () => rejectBase64Text(mobileFileReader.error)
    mobileFileReader.readAsDataURL(mobileFileBlob)
  })
}

const saveFileWithMobileSaveScreen = withPapelizMobileFileSystemFailures(
  async (mobileSaveFileRequest: PapelizMobileSaveFileRequest): Promise<PapelizMobileSaveFileOutcome> => {
    if (mobileSaveFileRequest.mobileFileBlob.size > papelizMobileExportFileMaxByteCount) {
      throw createPapelizMobileFileSystemFailure('This export is too large to save through the phone save screen.', 'other')
    }
    const mobileFileBase64Text = await readMobileFileBlobAsBase64Text(mobileSaveFileRequest.mobileFileBlob)
    if (mobileFileBase64Text.length > papelizMobileExportFileMaxBase64Length) {
      throw createPapelizMobileFileSystemFailure('This export is too large to save through the phone save screen.', 'other')
    }
    const isMobileFileSaved = await invoke<boolean>(papelizMobileRustCommandNames.saveExportFile, {
      mobileExportFileSaveRequest: {
        suggestedMobileFileName: mobileSaveFileRequest.suggestedMobileFileName,
        mobileFileMediaType: mobileSaveFileRequest.mobileFileMediaType,
        mobileFileBase64Text,
      },
    })
    return isMobileFileSaved ? 'saved-to-chosen-file' : 'save-screen-closed'
  },
)

async function loadPapelizMobilePlatformFromTheApp(): Promise<PapelizMobilePlatformLoadResult> {
  const mobileAppStorageFolderPath = joinMobilePath(await appDataDir(), papelizMobileAppStorageFolderName)
  await papelizTauriMobileAppStorageFileSystem.makeDesktopFolder(mobileAppStorageFolderPath)
  return {
    papelizMobilePlatformAvailability: 'in-the-mobile-app',
    papelizMobilePlatform: {
      mobileAppVersion: await getVersion(),
      mobileAppStorageFolderPath,
      mobileAppStorageFileSystem: papelizTauriMobileAppStorageFileSystem,
      async openLinkInSystemBrowser(externalLinkUrl: string) {
        let externalLinkProtocol: string
        try {
          externalLinkProtocol = new URL(externalLinkUrl).protocol
        } catch {
          return
        }
        if (externalLinkProtocol !== 'https:' && externalLinkProtocol !== 'http:') return
        await openUrl(externalLinkUrl)
      },
      saveFileWithMobileSaveScreen,
      // The http plugin's allowed addresses are only Papeliz's release version files on GitHub and the host
      // GitHub sends their download to (capabilities/papeliz-mobile-main-window.json); any other address fails.
      fetchFromMobileNativeSide: fetchFromTauriNativeSide as typeof fetch,
    },
  }
}

// Loaded once and shared by every caller; a load that failed is tried again the next time.
let papelizMobilePlatformLoad: Promise<PapelizMobilePlatformLoadResult> | null = null

export function loadPapelizMobilePlatform(): Promise<PapelizMobilePlatformLoadResult> {
  papelizMobilePlatformLoad ??= loadPapelizMobilePlatformFromTheApp().catch((mobilePlatformLoadError: unknown) => {
    papelizMobilePlatformLoad = null
    throw mobilePlatformLoadError
  })
  return papelizMobilePlatformLoad
}
