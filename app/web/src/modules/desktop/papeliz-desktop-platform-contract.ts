// What Papeliz for Windows gives the web app, through `virtual:papeliz-desktop-platform`. The desktop
// build resolves that module to the Tauri side in `app/desktop/`; the web build resolves it to the
// stand-in (papeliz-desktop-platform-stand-in.ts), which says there is no desktop, so the published web
// app carries none of this. Every call stays small and native: the vault adapter, the dialogs' use and
// the title bar are built from them in the web app, where they are tested.

import type { PapelizDesktopSubscriptions } from './papeliz-desktop-subscriptions-contract'

// One entry of a folder on disk, or what a path holds.
export interface PapelizDesktopFileSystemEntry {
  desktopEntryName: string
  isDesktopEntryFolder: boolean
  // A file's size in bytes, and when it last changed (milliseconds since 1970); null when not known
  // or for a folder.
  desktopFileByteCount: number | null
  desktopEntryModifiedAt: number | null
}

// A save is written beside its file under this ending, then moved over it. A crash in between could
// leave one behind, so the vault never lists such a file.
export const papelizDesktopSavingFileSuffix = '.papeliz-saving'

// Why a file call failed, carried on the Error it throws as `desktopFileSystemFailureKind`, so the app
// can say "No Permission" or "File In Use" rather than a general failure.
export type PapelizDesktopFileSystemFailureKind = 'not-found' | 'name-taken' | 'no-permission' | 'in-use' | 'disk-full' | 'other'

export interface PapelizDesktopFileSystemFailure extends Error {
  desktopFileSystemFailureKind: PapelizDesktopFileSystemFailureKind
}

// Files and folders on disk, by absolute Windows path ("C:\Users\…\Notes\Inbox.md"). Each call reaches
// only a folder the person picked in this app (and what is inside it); anything else fails.
export interface PapelizDesktopFileSystem {
  // Lists a folder's direct children, populating `desktopFileByteCount` and `desktopEntryModifiedAt`
  // on files when the native listing provides stat metadata so scans avoid reading whole files.
  listDesktopFolderEntries(desktopFolderPath: string): Promise<PapelizDesktopFileSystemEntry[]>
  // What the path holds, with a file's size and last change, or null when nothing is there: the one
  // call for both "is it there" and "how big, how new".
  readDesktopEntry(desktopEntryPath: string): Promise<PapelizDesktopFileSystemEntry | null>
  readDesktopFileText(desktopFilePath: string): Promise<string>
  readDesktopFileBytes(desktopFilePath: string): Promise<Uint8Array>
  // Replaces the file, or makes it; its folder must be there already. The replace is whole or not at
  // all (written beside it, then moved over it), so a save that fails keeps the old note.
  writeDesktopFileText(desktopFilePath: string, desktopFileText: string): Promise<void>
  writeDesktopFileBytes(desktopFilePath: string, desktopFileBytes: Uint8Array): Promise<void>
  // Makes the folder and any missing folders above it; a folder already there is fine.
  makeDesktopFolder(desktopFolderPath: string): Promise<void>
  // Renames or moves a file or a whole folder. Fails when the target is taken.
  renameDesktopEntry(fromDesktopEntryPath: string, toDesktopEntryPath: string): Promise<void>
  // Copies a file, or a folder with everything in it. Fails when the target is taken.
  copyDesktopEntry(fromDesktopEntryPath: string, toDesktopEntryPath: string): Promise<void>
  // Deletes a file, or a folder with everything in it, from the disk. A vault's own deletes move to its
  // `.trash/` folder instead; this is only for what the person asks to delete outright.
  removeDesktopEntry(desktopEntryPath: string): Promise<void>
  // Joins a folder path and names with the platform's separator.
  joinDesktopPath(desktopFolderPath: string, ...desktopPathNames: string[]): string
}

export interface PapelizDesktopSaveFileRequest {
  suggestedDesktopFileName: string
  // For the dialog's "Save as type" list, for example { name: 'PDF', extensions: ['pdf'] }.
  desktopFileTypeFilters: { desktopFileTypeName: string; desktopFileExtensions: string[] }[]
}

export interface PapelizDesktopMaximizeButtonBounds {
  desktopMaximizeButtonLeft: number
  desktopMaximizeButtonTop: number
  desktopMaximizeButtonWidth: number
  desktopMaximizeButtonHeight: number
}

export type PapelizDesktopMaximizeButtonPointerState = 'idle' | 'hovered' | 'pressed'

// The window's own buttons and its drag area, for the blue bar that stands in for Windows' title bar.
export interface PapelizDesktopWindow {
  minimizeDesktopWindow(): Promise<void>
  toggleDesktopWindowMaximized(): Promise<void>
  isDesktopWindowMaximized(): Promise<boolean>
  // Called whenever the window is maximized or restored, by a button, a double-click or Windows
  // itself. Gives back the call that stops listening.
  subscribeToDesktopWindowMaximized(onDesktopWindowMaximizedChange: (isDesktopWindowMaximized: boolean) => void): () => void
  // Hands the window to Windows to move from where the pointer is. The bar calls it once a held press
  // on its empty space has moved a few pixels, never on a plain click.
  startDesktopWindowDragging(): Promise<void>
  // Where the bar's maximize button is drawn, in CSS pixels from the window's top left, or null while
  // it isn't shown. The native side answers Windows' hit-test there, so Windows 11 shows Snap Layouts
  // when the pointer rests on it.
  setDesktopMaximizeButtonBounds(desktopMaximizeButtonBounds: PapelizDesktopMaximizeButtonBounds | null): Promise<void>
  // Since Windows, not the page, handles the pointer over the maximize button, its hover and pressed
  // looks come from here rather than from CSS. Gives back the call that stops listening.
  subscribeToDesktopMaximizeButtonPointerState(
    onDesktopMaximizeButtonPointerStateChange: (desktopMaximizeButtonPointerState: PapelizDesktopMaximizeButtonPointerState) => void,
  ): () => void
  // The close button, Alt+F4 and Windows' own close call this first and close the window once it
  // settles, so unsaved text is written before the window goes. If it throws, the window stays open
  // (a note couldn't be saved, and the app says why). Gives back the call that removes it.
  setDesktopWindowCloseRequestHandler(beforeDesktopWindowCloses: () => Promise<void>): () => void
  // The bar's close button: asks Windows to close the window, the same way Alt+F4 does, so the handler
  // above runs first.
  closeDesktopWindow(): Promise<void>
  // Papeliz for Windows opens several windows, one vault each. New Window (and Ctrl+Shift+N) opens
  // another window on the start screen.
  openNewDesktopWindow(): Promise<void>
  // This window now shows that folder vault, by its id. False when another window already shows it:
  // that window comes forward, and this one closes the vault again.
  claimDesktopWindowVault(papelizVaultId: string): Promise<boolean>
  // This window shows no folder vault now.
  releaseDesktopWindowVault(): Promise<void>
  // Before a vault opens: true when another window already shows it, which then comes forward, so
  // nothing opens twice.
  bringForwardDesktopWindowWithVault(papelizVaultId: string): Promise<boolean>
}

// What the folder picker gave back (pickDesktopFolder).
export type PapelizDesktopFolderPickAnswer =
  | { desktopFolderPickAnswer: 'picked'; pickedDesktopFolderPath: string }
  | { desktopFolderPickAnswer: 'inside-papeliz-app-folders'; refusedDesktopFolderPath: string }
  | { desktopFolderPickAnswer: 'cancelled' }

// What the file picker gave back (pickDesktopSingleFile): one .md, .markdown or .txt file, a file refused
// because it is inside the folders where Papeliz keeps its own settings and data or has an unsupported
// extension, or nothing.
export type PapelizDesktopSingleFilePickAnswer =
  | { desktopSingleFilePickAnswer: 'picked'; pickedDesktopSingleFilePath: string }
  | { desktopSingleFilePickAnswer: 'inside-papeliz-app-folders'; refusedDesktopSingleFilePath: string }
  | { desktopSingleFilePickAnswer: 'unsupported-file-type'; refusedDesktopSingleFilePath: string }
  | { desktopSingleFilePickAnswer: 'cancelled' }

// Whether a recent vault's folder opens with one click (readDesktopVaultFolderStates); 'missing' when no folder is at its
// path any more.
export type PapelizDesktopVaultFolderState = 'remembered' | 'not-remembered' | 'inside-papeliz-app-folders' | 'missing'

// What the system browser hands back to the desktop app's loopback HTTP listener after Sync sign-in.
export type PapelizDesktopSyncSignInReturnMessage =
  | {
      desktopSyncSignInReturnKind: 'sign-in-code'
      papelizSyncSignInState: string
      papelizSyncSignInHandOverCode: string
    }
  | {
      desktopSyncSignInReturnKind: 'sign-in-failed'
      papelizSyncSignInState: string
      syncSignInFailureReason: 'cancelled' | 'refused' | 'service-error'
    }

// The system the desktop app runs on, which names its file manager: Explorer, Finder, or the Linux desktop's own.
export type PapelizDesktopOperatingSystem = 'windows' | 'macos' | 'linux'

export interface PapelizDesktopPlatform {
  desktopAppVersion: string
  desktopOperatingSystem: PapelizDesktopOperatingSystem
  // The same version as semver writes it (`1.1.0-nightly.20261127`), for comparing with a newer one.
  desktopAppSemverVersion: string
  // How this copy reached the computer: a direct download (the installer), or the Microsoft Store package, which
  // the Store updates. Neither updates itself.
  desktopAppDistribution: 'direct-download' | 'microsoft-store'
  desktopFileSystem: PapelizDesktopFileSystem
  // The folder picker, for a vault or the place for a new one, with the title asked for, opened at the
  // folder asked for (or the nearest one still there): the folder's absolute path, a folder refused
  // because it is inside the folders where Papeliz keeps its own settings and data, or nothing when the
  // person cancels. The app may reach a folder picked, and what is inside it, for this session only; a
  // refused one never.
  pickDesktopFolder(desktopFolderPickerTitle: string, desktopFolderPickerStartingFolderPath?: string): Promise<PapelizDesktopFolderPickAnswer>
  // Whether each recent vault's folder opens with one click, in the order asked: remembered (or picked
  // in this session), not remembered (it needs picking again once), or inside Papeliz's own folders (it
  // can never be a vault). The native side keeps the list itself.
  readDesktopVaultFolderStates(desktopVaultFolderPaths: readonly string[]): Promise<PapelizDesktopVaultFolderState[]>
  // Open File: the file picker, for one .md, .markdown or .txt file to read on its own. The app may then read
  // that file alone via the dedicated read-only commands, never its folder, and Recent Files may read it again
  // at every later start.
  pickDesktopSingleFile(desktopSingleFilePickerTitle: string): Promise<PapelizDesktopSingleFilePickAnswer>
  // Reads metadata for a single file on the native read-only allowlist, or null when an allowed file is gone.
  readDesktopSingleFileEntry?(desktopSingleFilePath: string): Promise<PapelizDesktopFileSystemEntry | null>
  // Reads UTF-8 text for a single file on the native read-only allowlist without writable fs scope access.
  readDesktopSingleFileText?(desktopSingleFilePath: string): Promise<string>
  // The file Windows opened this window for (Open with, or a double-click once Papeliz is the app for it), given
  // once, as the window's page loads; null when it was opened for none. The app may read that file alone.
  takeDesktopWindowOpenedSingleFilePath(): Promise<string | null>
  // Where New Vault makes a vault until another place is picked: the absolute `<Documents>\Papeliz`
  // path, which the app may then reach, and what is inside it, for this session, as a folder picked.
  // Nothing is made here; the vault's folder is made inside it with `makeDesktopFolder`. Null when the
  // Documents folder can't be found.
  readDesktopNewVaultDefaultParentFolderPath(): Promise<string | null>
  // A vault's own folder, once it opens: the folder picked, or one made inside a folder picked in this
  // session. The native side then lets the app reach it at every later start, until it is forgotten;
  // any other path fails as 'no-permission'. So the place picked for New Vault (Documents, say) is
  // never reachable again, only the vault made inside it.
  rememberDesktopVaultFolderPath(desktopVaultFolderPath: string): Promise<void>
  // A recent vault removed from the list: the app stops reaching its folder. The folder itself stays.
  forgetDesktopVaultFolderPath(desktopVaultFolderPath: string): Promise<void>
  // The Save dialog: the chosen file's absolute path, or null when the person cancels.
  pickDesktopSaveFilePath(desktopSaveFileRequest: PapelizDesktopSaveFileRequest): Promise<string | null>
  // Opens an http or https link in the person's own browser, never in a Papeliz window.
  openLinkInSystemBrowser(externalLinkUrl: string): Promise<void>
  // Opens the system's file manager at a file's or folder's own folder, with it selected (Show in Explorer). The
  // path is absolute, inside a vault's folder.
  revealDesktopEntryInFileManager(desktopEntryPath: string): Promise<void>
  desktopWindow: PapelizDesktopWindow
  // A fetch made from the app's native side, which no browser rule applies to, for the providers a
  // web page can't reach and Papeliz's own release version files on GitHub. It answers only for those
  // hosts; any other address fails.
  fetchFromDesktopNativeSide: typeof fetch
  // How Papeliz stopped last time on this computer, found once per start from its running mark and, after
  // an unclean stop, the system's own log. Left out where the native side doesn't keep a mark.
  readDesktopPreviousRunStop?(): Promise<PapelizDesktopPreviousRunStop>
  // A line in Papeliz's log on this device, a file in the app's own local data folder capped at 1 MB with
  // one older file kept. The words never hold note text, a key, a token, a grant, an email address or an
  // account ID (papeliz-device-log.ts leaves them out first).
  appendDesktopDeviceLogLine?(deviceLogKind: string, deviceLogWords: string): Promise<void>
  // The whole device log, its older file first, for the Device Log window.
  readDesktopDeviceLogText?(): Promise<string>
  // Every saving file a stop left in a vault's folders, found when the vault opens
  // (app/desktop/src/papeliz_desktop_leftover_saving_files.rs): those holding newer typing than their files, and
  // every other one with what it is, for the page to move to the vault's trash.
  findDesktopVaultLeftoverSavingFiles?(desktopVaultFolderPath: string): Promise<PapelizDesktopVaultLeftoverSavingFiles>
  // Keep the Key on This Device for an End-to-end vault (papeliz-vault-encryption.ts): its 32-byte key,
  // kept in Windows Credential Manager for this Windows account, under the vault's own encrypted-vault
  // ID (`pzvault_…`, from its `.papeliz/vault-encryption.json`). Remembering again replaces the key.
  rememberDesktopVaultEncryptionKey(papelizVaultId: string, vaultEncryptionKeyBytes: Uint8Array): Promise<void>
  // True when this device holds a 32-byte key for that vault, without transmitting key bytes over IPC.
  hasRememberedDesktopVaultEncryptionKey?(papelizEncryptedVaultId: string): Promise<boolean>
  // The key kept for that vault, or null when none is.
  readRememberedDesktopVaultEncryptionKey(papelizVaultId: string): Promise<Uint8Array | null>
  // Removes the key kept for that vault; nothing when none is.
  forgetRememberedDesktopVaultEncryptionKey(papelizVaultId: string): Promise<void>
  // The assistant through the person's own AI program (Codex, Muse Code), signed in there by the person
  // (papeliz-desktop-subscriptions-contract.ts).
  desktopSubscriptions: PapelizDesktopSubscriptions
  // Starts a loopback HTTP listener on 127.0.0.1 for one Sync sign-in hand-over, returning its ephemeral port.
  startDesktopSyncSignInReturnListener(papelizSyncSignInState: string): Promise<number>
  // Stops the loopback HTTP listener if still waiting for this sign-in state.
  stopDesktopSyncSignInReturnListener(papelizSyncSignInState: string): Promise<void>
  // Receives the validated hand-over code or failure returned by the system browser to the loopback listener.
  subscribeToDesktopSyncSignInReturn(
    onDesktopSyncSignInReturn: (desktopSyncSignInReturnMessage: PapelizDesktopSyncSignInReturnMessage) => void,
  ): () => void
}

// How Papeliz stopped last time, as the desktop app's running mark found it at this start:
// - first-run: no mark (the first start, or its data folder made anew);
// - clean: stopped cleanly; updated: ended by the updater to install a newer version;
// - unclean: no stopped stamp, and `uncleanStop` says what is known.
export type PapelizDesktopPreviousRunStopKind = 'first-run' | 'clean' | 'updated' | 'unclean'

// Why, from the system's log: a power cut or hard reset (Kernel-Power 41 with bugcheck 0), a system crash
// (a crash's bugcheck, or BugCheck 1001), an unexpected shutdown and nothing more (EventLog 6008), the
// computer shut down before Papeliz closed (a clean shutdown first), Papeliz itself stopped (the
// computer kept running), or unknown (the log can't say).
export type PapelizDesktopUncleanStopReason =
  | 'power-cut-or-hard-reset'
  | 'system-crash'
  | 'unexpected-shutdown'
  | 'computer-shut-down'
  | 'papeliz-stopped'
  | 'unknown'

export interface PapelizDesktopUncleanStop {
  // Times in milliseconds since 1970; null when not known.
  papelizLastSeenAt: number | null
  computerStartedAt: number | null
  isComputerRestartedSince: boolean | null
  uncleanStopReason: PapelizDesktopUncleanStopReason
  systemBugcheckCode: number | null
}

export interface PapelizDesktopPreviousRunStop {
  previousRunStopKind: PapelizDesktopPreviousRunStopKind
  thisRunStartedAt: number
  uncleanStop: PapelizDesktopUncleanStop | null
}

// A saving file a save that never finished left beside its file, holding newer typing than the file.
export interface PapelizDesktopNewerLeftoverSavingFile {
  // The newest of its file's saving files that holds newer typing.
  leftoverSavingFilePath: string
  // Its file, in the vault, with "/" between folders.
  vaultFileRelativePath: string
  // Milliseconds since 1970.
  leftoverSavedAt: number
  // Its file as the finder saw it: when it last changed, and its length in bytes.
  vaultFileModifiedAt: number
  vaultFileByteCount: number
  // Every saving file of its file, this one included: either choice sends them all to the vault's trash.
  everyLeftoverSavingFilePath: string[]
}

// What a saving file that isn't offered is.
export type PapelizDesktopLeftoverSavingFileKind =
  | 'same-as-its-file'
  | 'older-than-its-file'
  | 'holds-no-typing'
  | 'not-text'
  | 'matches-no-file'
  | 'matches-several-files'
  | 'unreadable'

// A saving file that isn't offered, for the page to move to the vault's trash.
export interface PapelizDesktopOtherLeftoverSavingFile {
  leftoverSavingFilePath: string
  // Its file, in the vault, when it matches exactly one (an unreadable one always does); the trash names it after
  // that file. An unreadable one stays where it is, to be judged again at the next opening.
  vaultFileRelativePath: string | null
  leftoverSavingFileKind: PapelizDesktopLeftoverSavingFileKind
  // How many files in its folder share its name hash.
  matchedVaultFileCount: number
}

// Every saving file a vault's folders hold, except those the desktop app is still writing.
export interface PapelizDesktopVaultLeftoverSavingFiles {
  newerLeftoverSavingFiles: PapelizDesktopNewerLeftoverSavingFile[]
  otherLeftoverSavingFiles: PapelizDesktopOtherLeftoverSavingFile[]
}

// What `loadPapelizDesktopPlatform()` gives back: the platform in the desktop app, nothing in a browser.
export type PapelizDesktopPlatformLoadResult =
  | { papelizDesktopPlatformAvailability: 'in-the-desktop-app'; papelizDesktopPlatform: PapelizDesktopPlatform }
  | { papelizDesktopPlatformAvailability: 'not-in-this-build' }
