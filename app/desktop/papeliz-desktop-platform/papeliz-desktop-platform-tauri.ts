// The desktop app's side of `virtual:papeliz-desktop-platform`: the web app's desktop contract
// (app/web/src/modules/desktop/papeliz-desktop-platform-contract.ts) mapped to Tauri's plugins and to
// this app's own Rust commands (app/desktop/src). The desktop build points the webapp's Vite build at
// this file (PAPELIZ_WEBAPP_DESKTOP_PLATFORM_ENTRY), so its @tauri-apps imports resolve from
// app/desktop and the web build never carries them.
import { getVersion } from '@tauri-apps/api/app'
import { Channel, invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { sep } from '@tauri-apps/api/path'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { exists, mkdir, readDir, readFile, readTextFile, remove, rename, stat } from '@tauri-apps/plugin-fs'
import { fetch as fetchFromTauriNativeSide } from '@tauri-apps/plugin-http'
import { openUrl, revealItemInDir } from '@tauri-apps/plugin-opener'
import type {
  PapelizDesktopFileSystem,
  PapelizDesktopFileSystemEntry,
  PapelizDesktopFileSystemFailure,
  PapelizDesktopFileSystemFailureKind,
  PapelizDesktopFolderPickAnswer,
  PapelizDesktopMaximizeButtonBounds,
  PapelizDesktopMaximizeButtonPointerState,
  PapelizDesktopOperatingSystem,
  PapelizDesktopPlatform,
  PapelizDesktopPlatformLoadResult,
  PapelizDesktopPreviousRunStop,
  PapelizDesktopSingleFilePickAnswer,
  PapelizDesktopSyncSignInReturnMessage,
  PapelizDesktopVaultFolderState,
  PapelizDesktopVaultLeftoverSavingFiles,
  PapelizDesktopWindow,
} from '../../web/src/modules/desktop/papeliz-desktop-platform-contract'
import type {
  PapelizDesktopSubscriptions,
  PapelizSubscriptionProgramStatus,
  PapelizSubscriptionTurnEvent,
} from '../../web/src/modules/desktop/papeliz-desktop-subscriptions-contract'

type PapelizDesktopAppDistribution = PapelizDesktopPlatform['desktopAppDistribution']

// The Rust side's names (app/desktop/src). Its commands take their arguments in camelCase here.
const papelizDesktopRustCommandNames = {
  getAppDistribution: 'get_papeliz_desktop_app_distribution',
  saveFileWholeFlushed: 'save_papeliz_desktop_file_whole_flushed',
  copyFileFlushed: 'copy_papeliz_desktop_file_flushed_command',
  readPreviousRunStop: 'read_papeliz_desktop_previous_run_stop',
  appendDeviceLogLine: 'append_papeliz_desktop_device_log_line',
  readDeviceLogText: 'read_papeliz_desktop_device_log_text',
  findVaultLeftoverSavingFiles: 'find_papeliz_desktop_vault_leftover_saving_files',
  pickVaultFolder: 'pick_papeliz_desktop_vault_folder',
  rememberVaultFolder: 'remember_papeliz_desktop_vault_folder',
  forgetVaultFolder: 'forget_papeliz_desktop_vault_folder',
  readNewVaultDefaultParentFolder: 'read_papeliz_desktop_new_vault_default_parent_folder_path',
  readVaultFolderStates: 'read_papeliz_desktop_vault_folder_states',
  listFolderEntriesWithStats: 'list_papeliz_desktop_folder_entries_with_stats',
  pickSingleFile: 'pick_papeliz_desktop_single_file',
  readSingleFileEntry: 'read_papeliz_desktop_single_file_entry',
  readSingleFileText: 'read_papeliz_desktop_single_file_text',
  takeWindowOpenedSingleFile: 'take_papeliz_desktop_window_opened_single_file',
  pickSaveFilePath: 'pick_papeliz_desktop_save_file_path',
  setMaximizeButtonBounds: 'set_papeliz_desktop_maximize_button_bounds',
  rememberVaultEncryptionKey: 'remember_papeliz_desktop_vault_encryption_key',
  hasRememberedVaultEncryptionKey: 'has_remembered_papeliz_desktop_vault_encryption_key',
  readRememberedVaultEncryptionKey: 'read_remembered_papeliz_desktop_vault_encryption_key',
  forgetRememberedVaultEncryptionKey: 'forget_remembered_papeliz_desktop_vault_encryption_key',
  openNewWindow: 'open_papeliz_desktop_new_window_from_page',
  claimWindowVault: 'claim_papeliz_desktop_window_vault',
  releaseWindowVault: 'release_papeliz_desktop_window_vault',
  bringForwardWindowWithVault: 'bring_forward_papeliz_desktop_window_with_vault',
  readSubscriptionProgramStatus: 'read_papeliz_desktop_subscription_program_status',
  chooseSubscriptionProgramFilePath: 'choose_papeliz_desktop_subscription_program_file_path',
  chooseSubscriptionProfileFolderPath: 'choose_papeliz_desktop_subscription_profile_folder_path',
  startSubscriptionTurn: 'start_papeliz_desktop_subscription_turn',
  cancelSubscriptionTurn: 'cancel_papeliz_desktop_subscription_turn',
  answerSubscriptionNoteToolCall: 'answer_papeliz_desktop_subscription_note_tool_call',
  startSyncSignInReturnListener: 'start_papeliz_desktop_sync_sign_in_return_listener',
  stopSyncSignInReturnListener: 'stop_papeliz_desktop_sync_sign_in_return_listener',
} as const
const papelizDesktopMaximizeButtonPointerStateEventName = 'papeliz-desktop-maximize-button-pointer-state'
const papelizDesktopSyncSignInReturnEventName = 'papeliz-desktop-sync-sign-in-return'

function desktopEntryNameFromPath(desktopEntryPath: string): string {
  return desktopEntryPath.split(/[\\/]+/).filter(Boolean).pop() ?? desktopEntryPath
}

function joinDesktopPath(desktopFolderPath: string, ...desktopPathNames: string[]): string {
  const desktopPathSeparator = sep()
  const trimmedDesktopPathParts = [desktopFolderPath.replace(/[\\/]+$/, ''), ...desktopPathNames.map((desktopPathName) => desktopPathName.replace(/^[\\/]+|[\\/]+$/g, ''))]
  return trimmedDesktopPathParts.filter((desktopPathPart) => desktopPathPart.length > 0).join(desktopPathSeparator)
}

// The Windows error codes (winerror.h) behind each failure the app names. The fs plugin passes on
// Rust's message, which ends with "(os error <code>)".
const papelizDesktopFailureKindByWindowsErrorCode: ReadonlyMap<number, PapelizDesktopFileSystemFailureKind> = new Map([
  [2, 'not-found'], // ERROR_FILE_NOT_FOUND
  [3, 'not-found'], // ERROR_PATH_NOT_FOUND
  [5, 'no-permission'], // ERROR_ACCESS_DENIED
  [32, 'in-use'], // ERROR_SHARING_VIOLATION
  [33, 'in-use'], // ERROR_LOCK_VIOLATION
  [39, 'disk-full'], // ERROR_HANDLE_DISK_FULL
  [80, 'name-taken'], // ERROR_FILE_EXISTS
  [112, 'disk-full'], // ERROR_DISK_FULL
  [183, 'name-taken'], // ERROR_ALREADY_EXISTS
])

function createPapelizDesktopFileSystemFailure(
  failureMessage: string,
  desktopFileSystemFailureKind: PapelizDesktopFileSystemFailureKind,
): PapelizDesktopFileSystemFailure {
  return Object.assign(new Error(failureMessage), { desktopFileSystemFailureKind })
}

function papelizDesktopFileSystemFailureFrom(fileCallError: unknown): PapelizDesktopFileSystemFailure {
  if (fileCallError instanceof Error && 'desktopFileSystemFailureKind' in fileCallError) {
    return fileCallError as PapelizDesktopFileSystemFailure
  }
  const failureMessage = fileCallError instanceof Error ? fileCallError.message : String(fileCallError)
  const windowsErrorCode = /\(os error (\d+)\)/.exec(failureMessage)?.[1]
  const failureKindFromWindows = windowsErrorCode ? papelizDesktopFailureKindByWindowsErrorCode.get(Number(windowsErrorCode)) : undefined
  // A path outside every folder the person picked is refused by the fs plugin's scope.
  const desktopFileSystemFailureKind = failureKindFromWindows ?? (failureMessage.startsWith('forbidden path') ? 'no-permission' : 'other')
  return createPapelizDesktopFileSystemFailure(failureMessage, desktopFileSystemFailureKind)
}

// Every file call throws a failure the app can name ("No Permission", "File In Use").
function withPapelizDesktopFileSystemFailures<FileCallArguments extends unknown[], FileCallResult>(
  fileCall: (...fileCallArguments: FileCallArguments) => Promise<FileCallResult>,
): (...fileCallArguments: FileCallArguments) => Promise<FileCallResult> {
  return async (...fileCallArguments) => {
    try {
      return await fileCall(...fileCallArguments)
    } catch (fileCallError) {
      throw papelizDesktopFileSystemFailureFrom(fileCallError)
    }
  }
}

async function failWhenDesktopEntryIsTaken(toDesktopEntryPath: string): Promise<void> {
  if (await exists(toDesktopEntryPath)) {
    throw createPapelizDesktopFileSystemFailure(`Something is already at ${toDesktopEntryPath}.`, 'name-taken')
  }
}

// The header that names the file of a whole-file save; the bytes go as the request's raw body.
const papelizDesktopSaveFilePathHeaderName = 'papeliz-desktop-file-path'

// A save writes the whole new file beside the old one, in a saving file of its own, flushes it to the disk,
// then moves it over the old one with the move written through
// (app/desktop/src/papeliz_desktop_power_safe_saves.rs). A save that fails leaves the old note as it was,
// and the native side clears its saving file; a power cut just after a save leaves the new one whole. The
// vault adapter never lists a saving file (papelizDesktopSavingFileSuffix in the contract).
async function replaceDesktopFileWhole(desktopFilePath: string, desktopFileBytes: Uint8Array): Promise<void> {
  await invoke<void>(papelizDesktopRustCommandNames.saveFileWholeFlushed, desktopFileBytes, {
    headers: { [papelizDesktopSaveFilePathHeaderName]: encodeURIComponent(desktopFilePath) },
  })
}

// A file copied to a free name the same way: whole and flushed, through a saving file of its own.
async function copyDesktopFileFlushed(fromDesktopFilePath: string, toDesktopFilePath: string): Promise<void> {
  await invoke<void>(papelizDesktopRustCommandNames.copyFileFlushed, { fromDesktopFilePath, toDesktopFilePath })
}

async function copyDesktopEntryWithin(fromDesktopEntryPath: string, toDesktopEntryPath: string): Promise<void> {
  const fromDesktopEntryInfo = await stat(fromDesktopEntryPath)
  if (!fromDesktopEntryInfo.isDirectory) {
    await copyDesktopFileFlushed(fromDesktopEntryPath, toDesktopEntryPath)
    return
  }
  await mkdir(toDesktopEntryPath)
  for (const desktopFolderChild of await readDir(fromDesktopEntryPath)) {
    await copyDesktopEntryWithin(joinDesktopPath(fromDesktopEntryPath, desktopFolderChild.name), joinDesktopPath(toDesktopEntryPath, desktopFolderChild.name))
  }
}

const papelizTauriDesktopFileSystem: PapelizDesktopFileSystem = {
  // Returns each child's name, kind, byte size, and modification time in a single scoped Rust call,
  // avoiding per-file stat IPC calls and full file reads during Sync scans.
  listDesktopFolderEntries: withPapelizDesktopFileSystemFailures((desktopFolderPath: string) =>
    invoke<PapelizDesktopFileSystemEntry[]>(papelizDesktopRustCommandNames.listFolderEntriesWithStats, {
      desktopFolderPath,
    }),
  ),
  readDesktopEntry: withPapelizDesktopFileSystemFailures(async (desktopEntryPath: string): Promise<PapelizDesktopFileSystemEntry | null> => {
    if (!(await exists(desktopEntryPath))) return null
    const desktopEntryInfo = await stat(desktopEntryPath)
    return {
      desktopEntryName: desktopEntryNameFromPath(desktopEntryPath),
      isDesktopEntryFolder: desktopEntryInfo.isDirectory,
      desktopFileByteCount: desktopEntryInfo.isDirectory ? null : desktopEntryInfo.size,
      desktopEntryModifiedAt: desktopEntryInfo.isDirectory ? null : (desktopEntryInfo.mtime?.getTime() ?? null),
    }
  }),
  readDesktopFileText: withPapelizDesktopFileSystemFailures((desktopFilePath: string) => readTextFile(desktopFilePath)),
  readDesktopFileBytes: withPapelizDesktopFileSystemFailures((desktopFilePath: string) => readFile(desktopFilePath)),
  // UTF-8 with no byte-order mark, as the fs plugin's text write wrote it.
  writeDesktopFileText: withPapelizDesktopFileSystemFailures((desktopFilePath: string, desktopFileText: string) =>
    replaceDesktopFileWhole(desktopFilePath, new TextEncoder().encode(desktopFileText)),
  ),
  writeDesktopFileBytes: withPapelizDesktopFileSystemFailures((desktopFilePath: string, desktopFileBytes: Uint8Array) =>
    replaceDesktopFileWhole(desktopFilePath, desktopFileBytes),
  ),
  makeDesktopFolder: withPapelizDesktopFileSystemFailures((desktopFolderPath: string) => mkdir(desktopFolderPath, { recursive: true })),
  renameDesktopEntry: withPapelizDesktopFileSystemFailures(async (fromDesktopEntryPath: string, toDesktopEntryPath: string) => {
    await failWhenDesktopEntryIsTaken(toDesktopEntryPath)
    await rename(fromDesktopEntryPath, toDesktopEntryPath)
  }),
  copyDesktopEntry: withPapelizDesktopFileSystemFailures(async (fromDesktopEntryPath: string, toDesktopEntryPath: string) => {
    await failWhenDesktopEntryIsTaken(toDesktopEntryPath)
    await copyDesktopEntryWithin(fromDesktopEntryPath, toDesktopEntryPath)
  }),
  removeDesktopEntry: withPapelizDesktopFileSystemFailures((desktopEntryPath: string) => remove(desktopEntryPath, { recursive: true })),
  joinDesktopPath,
}

// A listener that Tauri hands back as a promise, as the contract's plain stop call.
function stopListeningLater(desktopListenerStart: Promise<() => void>): () => void {
  let stopDesktopListener: (() => void) | null = null
  let isDesktopListenerStopped = false
  void desktopListenerStart.then((stopStartedDesktopListener) => {
    if (isDesktopListenerStopped) stopStartedDesktopListener()
    else stopDesktopListener = stopStartedDesktopListener
  })
  return () => {
    isDesktopListenerStopped = true
    stopDesktopListener?.()
  }
}

function createPapelizTauriDesktopWindow(): PapelizDesktopWindow {
  const papelizDesktopThisWindow = getCurrentWindow()
  return {
    minimizeDesktopWindow: () => papelizDesktopThisWindow.minimize(),
    toggleDesktopWindowMaximized: () => papelizDesktopThisWindow.toggleMaximize(),
    isDesktopWindowMaximized: () => papelizDesktopThisWindow.isMaximized(),
    subscribeToDesktopWindowMaximized(onDesktopWindowMaximizedChange) {
      let lastKnownDesktopWindowMaximized: boolean | null = null
      return stopListeningLater(
        papelizDesktopThisWindow.onResized(async () => {
          const isDesktopWindowMaximized = await papelizDesktopThisWindow.isMaximized()
          if (isDesktopWindowMaximized === lastKnownDesktopWindowMaximized) return
          lastKnownDesktopWindowMaximized = isDesktopWindowMaximized
          onDesktopWindowMaximizedChange(isDesktopWindowMaximized)
        }),
      )
    },
    startDesktopWindowDragging: () => papelizDesktopThisWindow.startDragging(),
    setDesktopMaximizeButtonBounds: (desktopMaximizeButtonBounds: PapelizDesktopMaximizeButtonBounds | null) =>
      invoke(papelizDesktopRustCommandNames.setMaximizeButtonBounds, { desktopMaximizeButtonBounds }),
    subscribeToDesktopMaximizeButtonPointerState(onDesktopMaximizeButtonPointerStateChange) {
      return stopListeningLater(
        // This window's own events only: with several windows open, each one's button hears only itself.
        papelizDesktopThisWindow.listen<PapelizDesktopMaximizeButtonPointerState>(papelizDesktopMaximizeButtonPointerStateEventName, (pointerStateEvent) =>
          onDesktopMaximizeButtonPointerStateChange(pointerStateEvent.payload),
        ),
      )
    },
    // Tauri closes the window once the handler settles, unless it asks to keep it open: when a note
    // couldn't be saved the handler throws, and the window stays open while the app says why.
    setDesktopWindowCloseRequestHandler(beforeDesktopWindowCloses) {
      return stopListeningLater(
        papelizDesktopThisWindow.onCloseRequested(async (desktopWindowCloseRequest) => {
          try {
            await beforeDesktopWindowCloses()
          } catch {
            desktopWindowCloseRequest.preventDefault()
          }
        }),
      )
    },
    // The same request Alt+F4 makes, so the close request handler above runs first.
    closeDesktopWindow: () => papelizDesktopThisWindow.close(),
    // The native side keeps which folder vault each window shows (papeliz_desktop_windows.rs).
    openNewDesktopWindow: () => invoke<void>(papelizDesktopRustCommandNames.openNewWindow),
    claimDesktopWindowVault: (papelizVaultId) => invoke<boolean>(papelizDesktopRustCommandNames.claimWindowVault, { papelizVaultId }),
    releaseDesktopWindowVault: () => invoke<void>(papelizDesktopRustCommandNames.releaseWindowVault),
    bringForwardDesktopWindowWithVault: (papelizVaultId) => invoke<boolean>(papelizDesktopRustCommandNames.bringForwardWindowWithVault, { papelizVaultId }),
  }
}

// Subscriptions run on the native side (app/desktop/src/papeliz_desktop_subscription_runner.rs): the page
// names a known program and the turn's words, never a command line. A turn's events stream back over a
// Tauri channel; the page gives each turn its own ID, so a stop can follow a start that is still on its way.
function isPapelizSubscriptionTurnEndEvent(subscriptionTurnEvent: PapelizSubscriptionTurnEvent): boolean {
  return subscriptionTurnEvent.subscriptionTurnEventKind === 'turn-finished' || subscriptionTurnEvent.subscriptionTurnEventKind === 'turn-failed'
}

function createPapelizTauriDesktopSubscriptions(): PapelizDesktopSubscriptions {
  return {
    readSubscriptionProgramStatus: (subscriptionProgramId, subscriptionProgramSettings) =>
      invoke<PapelizSubscriptionProgramStatus>(papelizDesktopRustCommandNames.readSubscriptionProgramStatus, {
        subscriptionProgramId,
        subscriptionProgramSettings,
      }),
    // The system's own file dialog opens from Rust, which remembers the file for this program.
    chooseSubscriptionProgramFilePath: (subscriptionProgramId) =>
      invoke<string | null>(papelizDesktopRustCommandNames.chooseSubscriptionProgramFilePath, { subscriptionProgramId }),
    // The folder dialog opens from Rust too, which remembers the folder for this program; a start accepts
    // only that folder.
    chooseSubscriptionProfileFolderPath: (subscriptionProgramId) =>
      invoke<string | null>(papelizDesktopRustCommandNames.chooseSubscriptionProfileFolderPath, { subscriptionProgramId }),
    startSubscriptionTurn(subscriptionTurnRequest, onSubscriptionTurnEvent) {
      const subscriptionTurnRunId = crypto.randomUUID()
      let hasSubscriptionTurnEnded = false
      // Exactly one last event reaches the page, whichever side gives it.
      const deliverSubscriptionTurnEvent = (subscriptionTurnEvent: PapelizSubscriptionTurnEvent) => {
        if (hasSubscriptionTurnEnded) return
        if (isPapelizSubscriptionTurnEndEvent(subscriptionTurnEvent)) hasSubscriptionTurnEnded = true
        onSubscriptionTurnEvent(subscriptionTurnEvent)
      }
      const subscriptionTurnEventChannel = new Channel<PapelizSubscriptionTurnEvent>()
      subscriptionTurnEventChannel.onmessage = deliverSubscriptionTurnEvent
      const { noteToolDefinitions, ...subscriptionTurnRequestFields } = subscriptionTurnRequest
      const subscriptionTurnStart = invoke<void>(papelizDesktopRustCommandNames.startSubscriptionTurn, {
        subscriptionTurnRunId,
        // The native side takes the note tools as JSON text.
        subscriptionTurnRequest: { ...subscriptionTurnRequestFields, noteToolDefinitionsJson: JSON.stringify(noteToolDefinitions) },
        onSubscriptionTurnEvent: subscriptionTurnEventChannel,
      }).then(
        () => true,
        (subscriptionTurnStartError: unknown) => {
          deliverSubscriptionTurnEvent({
            subscriptionTurnEventKind: 'turn-failed',
            subscriptionCheckName: 'start',
            turnFailureDetail: subscriptionTurnStartError instanceof Error ? subscriptionTurnStartError.message : String(subscriptionTurnStartError),
          })
          return false
        },
      )
      return {
        cancelSubscriptionTurn() {
          if (hasSubscriptionTurnEnded) return
          void subscriptionTurnStart.then((hasSubscriptionTurnStarted) => {
            if (!hasSubscriptionTurnStarted || hasSubscriptionTurnEnded) return
            return invoke<void>(papelizDesktopRustCommandNames.cancelSubscriptionTurn, { subscriptionTurnRunId }).catch(() => {})
          })
        },
      }
    },
    answerSubscriptionNoteToolCall: (noteToolCallId, noteToolOutcomeText, noteToolCallSucceeded) =>
      invoke<void>(papelizDesktopRustCommandNames.answerSubscriptionNoteToolCall, { noteToolCallId, noteToolOutcomeText, noteToolCallSucceeded }),
  }
}

// The version as people read it: a pre-release's `1.0.0-preview.1` reads "1.0.0 Preview 1". A version with
// no pre-release part reads as it is. The new-version check compares the semver itself.
function describePapelizDesktopAppVersionForPeople(desktopAppSemverVersion: string): string {
  return desktopAppSemverVersion.replace(
    /^(\d+\.\d+\.\d+)-([a-z]+)\.(\d+)$/,
    (_desktopAppSemverVersion, desktopAppReleaseNumbers: string, desktopAppPreReleaseName: string, desktopAppPreReleaseNumber: string) =>
      `${desktopAppReleaseNumbers} ${desktopAppPreReleaseName.charAt(0).toUpperCase()}${desktopAppPreReleaseName.slice(1)} ${desktopAppPreReleaseNumber}`,
  )
}

// The system the window's web view reports: WebView2 on Windows, WKWebView on macOS, WebKitGTK on Linux.
function readPapelizDesktopOperatingSystem(): PapelizDesktopOperatingSystem {
  const webViewUserAgent = navigator.userAgent
  if (/Windows/i.test(webViewUserAgent)) return 'windows'
  if (/Macintosh|Mac OS X/i.test(webViewUserAgent)) return 'macos'
  return 'linux'
}

export async function loadPapelizDesktopPlatform(): Promise<PapelizDesktopPlatformLoadResult> {
  const [desktopAppSemverVersion, desktopAppDistribution] = await Promise.all([
    getVersion(),
    invoke<PapelizDesktopAppDistribution>(papelizDesktopRustCommandNames.getAppDistribution),
  ])
  const papelizDesktopPlatform: PapelizDesktopPlatform = {
    desktopAppVersion: describePapelizDesktopAppVersionForPeople(desktopAppSemverVersion),
    desktopAppSemverVersion,
    desktopAppDistribution,
    desktopOperatingSystem: readPapelizDesktopOperatingSystem(),
    desktopFileSystem: papelizTauriDesktopFileSystem,
    // Rust opens the folder window, refuses a folder inside the app's own folders, and lets the app reach
    // a folder picked for this session.
    pickDesktopFolder: (desktopFolderPickerTitle, desktopFolderPickerStartingFolderPath) =>
      invoke<PapelizDesktopFolderPickAnswer>(papelizDesktopRustCommandNames.pickVaultFolder, {
        folderPickerTitle: desktopFolderPickerTitle,
        folderPickerStartingFolderPath: desktopFolderPickerStartingFolderPath ?? null,
      }),
    // One answer per path; the list of remembered folders stays in Rust.
    readDesktopVaultFolderStates: (desktopVaultFolderPaths) =>
      invoke<PapelizDesktopVaultFolderState[]>(papelizDesktopRustCommandNames.readVaultFolderStates, { vaultFolderPaths: [...desktopVaultFolderPaths] }),
    // Rust opens the file window and lets the app read the file picked through dedicated read-only IPC
    // commands, alone, now and at later starts without adding it to writable fs_scope.
    pickDesktopSingleFile: (desktopSingleFilePickerTitle) =>
      invoke<PapelizDesktopSingleFilePickAnswer>(papelizDesktopRustCommandNames.pickSingleFile, { filePickerTitle: desktopSingleFilePickerTitle }),
    readDesktopSingleFileEntry: withPapelizDesktopFileSystemFailures((desktopSingleFilePath: string) =>
      invoke<PapelizDesktopFileSystemEntry | null>(papelizDesktopRustCommandNames.readSingleFileEntry, { desktopSingleFilePath }),
    ),
    readDesktopSingleFileText: withPapelizDesktopFileSystemFailures((desktopSingleFilePath: string) =>
      invoke<string>(papelizDesktopRustCommandNames.readSingleFileText, { desktopSingleFilePath }),
    ),
    // The file Windows opened this window for, once.
    takeDesktopWindowOpenedSingleFilePath: () => invoke<string | null>(papelizDesktopRustCommandNames.takeWindowOpenedSingleFile),
    // Refused as a forbidden path, so a no-permission failure, unless the folder is at or inside one
    // picked in this session, or already remembered.
    rememberDesktopVaultFolderPath: withPapelizDesktopFileSystemFailures((desktopVaultFolderPath: string) =>
      invoke<void>(papelizDesktopRustCommandNames.rememberVaultFolder, { vaultFolderPath: desktopVaultFolderPath }),
    ),
    forgetDesktopVaultFolderPath: (desktopVaultFolderPath) =>
      invoke(papelizDesktopRustCommandNames.forgetVaultFolder, { vaultFolderPath: desktopVaultFolderPath }),
    // <Documents>\Papeliz in Windows' own Documents folder, wherever it was moved. Rust lets the app
    // reach only that folder for this session, as if it were picked, and makes nothing.
    readDesktopNewVaultDefaultParentFolderPath: () =>
      invoke<string | null>(papelizDesktopRustCommandNames.readNewVaultDefaultParentFolder),
    // The Save dialog opens from Rust, refuses app/updater folders, and lets the app write only that one file.
    pickDesktopSaveFilePath: withPapelizDesktopFileSystemFailures((desktopSaveFileRequest) =>
      invoke<string | null>(papelizDesktopRustCommandNames.pickSaveFilePath, {
        suggestedDesktopFileName: desktopSaveFileRequest.suggestedDesktopFileName,
        desktopFileTypeFilters: desktopSaveFileRequest.desktopFileTypeFilters,
      }),
    ),
    async openLinkInSystemBrowser(externalLinkUrl) {
      const externalLinkProtocol = new URL(externalLinkUrl).protocol
      if (externalLinkProtocol !== 'https:' && externalLinkProtocol !== 'http:') return
      await openUrl(externalLinkUrl)
    },
    // The opener plugin opens Explorer, Finder or the Linux file manager with the entry selected
    // (opener:default in capabilities/papeliz-desktop-main-window.json allows it).
    revealDesktopEntryInFileManager: (desktopEntryPath) => revealItemInDir(desktopEntryPath),
    desktopWindow: createPapelizTauriDesktopWindow(),
    // The http plugin's allowed hosts are only the providers a web page can't reach and Papeliz's own
    // release version files on GitHub, with the host GitHub sends their download to
    // (capabilities/papeliz-desktop-main-window.json); any other address fails there.
    fetchFromDesktopNativeSide: fetchFromTauriNativeSide as typeof fetch,
    // How Papeliz stopped last time, from its running mark and the system's log
    // (app/desktop/src/papeliz_desktop_running_mark.rs); found once per start.
    readDesktopPreviousRunStop: () => invoke<PapelizDesktopPreviousRunStop>(papelizDesktopRustCommandNames.readPreviousRunStop),
    // A line in Papeliz's log on this device (app/desktop/src/papeliz_desktop_device_log.rs).
    appendDesktopDeviceLogLine: (deviceLogKind, deviceLogWords) =>
      invoke<void>(papelizDesktopRustCommandNames.appendDeviceLogLine, { deviceLogKind, deviceLogWords }),
    readDesktopDeviceLogText: () => invoke<string>(papelizDesktopRustCommandNames.readDeviceLogText),
    // Every saving file a stop left in a vault (app/desktop/src/papeliz_desktop_leftover_saving_files.rs).
    findDesktopVaultLeftoverSavingFiles: (desktopVaultFolderPath) =>
      invoke<PapelizDesktopVaultLeftoverSavingFiles>(papelizDesktopRustCommandNames.findVaultLeftoverSavingFiles, { desktopVaultFolderPath }),
    // An End-to-end vault's key in Windows Credential Manager, for this user on this computer. The bytes
    // cross to Rust and back as a list of numbers.
    rememberDesktopVaultEncryptionKey: (papelizVaultId, vaultEncryptionKeyBytes) =>
      invoke<void>(papelizDesktopRustCommandNames.rememberVaultEncryptionKey, { papelizVaultId, vaultEncryptionKeyBytes }),
    hasRememberedDesktopVaultEncryptionKey: (papelizEncryptedVaultId) =>
      invoke<boolean>(papelizDesktopRustCommandNames.hasRememberedVaultEncryptionKey, { papelizVaultId: papelizEncryptedVaultId }),
    async readRememberedDesktopVaultEncryptionKey(papelizVaultId) {
      const rememberedVaultEncryptionKeyByteValues = await invoke<number[] | null>(
        papelizDesktopRustCommandNames.readRememberedVaultEncryptionKey,
        { papelizVaultId },
      )
      return rememberedVaultEncryptionKeyByteValues ? Uint8Array.from(rememberedVaultEncryptionKeyByteValues) : null
    },
    forgetRememberedDesktopVaultEncryptionKey: (papelizVaultId) =>
      invoke<void>(papelizDesktopRustCommandNames.forgetRememberedVaultEncryptionKey, { papelizVaultId }),
    startDesktopSyncSignInReturnListener: (papelizSyncSignInState) =>
      invoke<number>(papelizDesktopRustCommandNames.startSyncSignInReturnListener, { papelizSyncSignInState }),
    stopDesktopSyncSignInReturnListener: (papelizSyncSignInState) =>
      invoke<void>(papelizDesktopRustCommandNames.stopSyncSignInReturnListener, { papelizSyncSignInState }),
    subscribeToDesktopSyncSignInReturn(onDesktopSyncSignInReturn) {
      return stopListeningLater(
        listen<PapelizDesktopSyncSignInReturnMessage>(papelizDesktopSyncSignInReturnEventName, (syncSignInReturnEvent) =>
          onDesktopSyncSignInReturn(syncSignInReturnEvent.payload),
        ),
      )
    },
    desktopSubscriptions: createPapelizTauriDesktopSubscriptions(),
  }
  return { papelizDesktopPlatformAvailability: 'in-the-desktop-app', papelizDesktopPlatform }
}
