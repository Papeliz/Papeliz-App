import { useMemo } from 'react'
import { readPapelizDesktopVaultFolderPath } from '../vault/papeliz-desktop-folder-vault-adapter'
import { describePapelizFailureCodeMessage } from '../vault/papeliz-failure-code-words'
import { isPapelizSingleFileReadOnlyVaultAdapter } from '../vault/papeliz-single-file-read-only-vault-adapter'
import type { PapelizVaultAdapter } from '../vault/papeliz-vault-adapter'
import { readPapelizEndToEndVaultStoredAdapter } from '../vault/papeliz-vault-encryption'
import { papelizVaultRootFolderRelativePath } from '../vault/papeliz-vault-relative-paths'
import type { PapelizDesktopOperatingSystem } from './papeliz-desktop-platform-contract'
import { usePapelizDesktopPlatformStore } from './papeliz-desktop-platform-store'

const papelizShowInFileManagerLabels: Record<PapelizDesktopOperatingSystem, string> = {
  windows: 'Show in Explorer',
  macos: 'Show in Finder',
  linux: 'Show in Folder',
}

// The menu row that opens the system's file manager at a note, file or folder, in each system's own words.
export function describePapelizShowInFileManagerLabel(desktopOperatingSystem: PapelizDesktopOperatingSystem): string {
  return papelizShowInFileManagerLabels[desktopOperatingSystem]
}

// The row's words in this desktop app, or null outside it (the web app, the phone app), where nothing is offered.
export function usePapelizShowInFileManagerLabel(): string | null {
  const papelizDesktopPlatform = usePapelizDesktopPlatformStore((desktopPlatformState) => desktopPlatformState.papelizDesktopPlatform)
  return papelizDesktopPlatform === null ? null : describePapelizShowInFileManagerLabel(papelizDesktopPlatform.desktopOperatingSystem)
}

export type PapelizDesktopPathShowResult = { desktopPathShowOutcome: 'shown' } | { desktopPathShowOutcome: 'failed'; desktopPathShowFailureMessage: string }

// Shows a folder or file kept by its path, such as a recent vault's folder or a recent file, in the file manager. It's
// looked for first, so one that's gone gives back the words Open uses for it ("… Folder Not Found", "… File Not
// Found") rather than leaving the system to fail. A folder the app may not read now is shown all the same.
export async function showPapelizDesktopPathInFileManager(
  desktopEntryPath: string,
  shownEntryName: string,
  shownEntryKind: 'folder' | 'file',
): Promise<PapelizDesktopPathShowResult> {
  const failureHeadline = `Couldn’t show “${shownEntryName}” in its folder`
  const papelizDesktopPlatform = usePapelizDesktopPlatformStore.getState().papelizDesktopPlatform
  if (papelizDesktopPlatform === null) return { desktopPathShowOutcome: 'failed', desktopPathShowFailureMessage: describePapelizFailureCodeMessage(failureHeadline, 'Not Supported Yet') }
  const notFoundFailure: PapelizDesktopPathShowResult = {
    desktopPathShowOutcome: 'failed',
    desktopPathShowFailureMessage: describePapelizFailureCodeMessage(failureHeadline, shownEntryKind === 'folder' ? 'Folder Not Found' : 'File Not Found'),
  }
  try {
    const shownDesktopEntry = await papelizDesktopPlatform.desktopFileSystem.readDesktopEntry(desktopEntryPath)
    if (shownDesktopEntry === null || shownDesktopEntry.isDesktopEntryFolder !== (shownEntryKind === 'folder')) return notFoundFailure
  } catch {
    // Not readable now (a folder to choose again): the file manager is asked, and says if it isn't there.
  }
  try {
    await papelizDesktopPlatform.revealDesktopEntryInFileManager(desktopEntryPath)
  } catch {
    return notFoundFailure
  }
  return { desktopPathShowOutcome: 'shown' }
}

// Where an open vault sits on disk in the desktop app, and whether its notes and folders can be shown there one by
// one. An End-to-end vault keeps every note and file as an encrypted file whose name is hidden, so the file manager
// can show its folder alone.
export interface PapelizVaultFileManagerPlace {
  desktopVaultFolderPath: string
  areVaultEntriesShownInFileManager: boolean
}

// Null for a vault with no folder on disk: one kept in the browser, the sample vault, or a folder opened through the
// browser's own folder access.
export function readPapelizVaultFileManagerPlace(papelizVaultAdapter: PapelizVaultAdapter): PapelizVaultFileManagerPlace | null {
  const desktopVaultFolderPath = readPapelizDesktopVaultFolderPath(papelizVaultAdapter)
  if (desktopVaultFolderPath !== null) return { desktopVaultFolderPath, areVaultEntriesShownInFileManager: true }
  let endToEndVaultStoredAdapter: PapelizVaultAdapter | null
  try {
    endToEndVaultStoredAdapter = readPapelizEndToEndVaultStoredAdapter(papelizVaultAdapter)
  } catch {
    // A locked End-to-end vault isn't open, so there is nothing to show.
    return null
  }
  const endToEndVaultFolderPath = endToEndVaultStoredAdapter === null ? null : readPapelizDesktopVaultFolderPath(endToEndVaultStoredAdapter)
  return endToEndVaultFolderPath === null ? null : { desktopVaultFolderPath: endToEndVaultFolderPath, areVaultEntriesShownInFileManager: false }
}

// A note's, file's or folder's absolute path on disk: the vault's folder, then each name of its path in the vault.
// The vault's top is the vault's folder itself.
export function resolvePapelizVaultEntryDesktopPath(
  desktopVaultFolderPath: string,
  vaultEntryRelativePath: string,
  joinDesktopPath: (desktopFolderPath: string, ...desktopPathNames: string[]) => string,
): string {
  if (vaultEntryRelativePath === papelizVaultRootFolderRelativePath) return desktopVaultFolderPath
  return joinDesktopPath(desktopVaultFolderPath, ...vaultEntryRelativePath.split('/'))
}

// Show in Explorer for the open vault's menus: its label, whether a note's or folder's menu has it, and the calls that
// open the file manager. Null wherever it can't show anything: the web app, the phone app, and a vault with no folder
// on disk.
export interface PapelizShowInFileManager {
  showInFileManagerLabel: string
  areVaultEntriesShownInFileManager: boolean
  showVaultEntryInFileManager(vaultEntryRelativePath: string): Promise<void>
}

export function usePapelizShowInFileManager(papelizVaultAdapter: PapelizVaultAdapter | null): PapelizShowInFileManager | null {
  const papelizDesktopPlatform = usePapelizDesktopPlatformStore((desktopPlatformState) => desktopPlatformState.papelizDesktopPlatform)
  return useMemo(() => {
    if (papelizDesktopPlatform === null || papelizVaultAdapter === null) return null
    const showInFileManagerLabel = describePapelizShowInFileManagerLabel(papelizDesktopPlatform.desktopOperatingSystem)
    // A file opened on its own in the desktop app: what's shown is that file, at its own path. One read from a browser
    // has no path, and nothing to show.
    if (isPapelizSingleFileReadOnlyVaultAdapter(papelizVaultAdapter)) {
      const singleFileWholePath = papelizVaultAdapter.singleFileSource.singleFileWholePath
      if (singleFileWholePath === null) return null
      return {
        showInFileManagerLabel,
        areVaultEntriesShownInFileManager: true,
        showVaultEntryInFileManager: () => papelizDesktopPlatform.revealDesktopEntryInFileManager(singleFileWholePath),
      }
    }
    const vaultFileManagerPlace = readPapelizVaultFileManagerPlace(papelizVaultAdapter)
    if (vaultFileManagerPlace === null) return null
    return {
      showInFileManagerLabel,
      areVaultEntriesShownInFileManager: vaultFileManagerPlace.areVaultEntriesShownInFileManager,
      showVaultEntryInFileManager: (vaultEntryRelativePath) =>
        papelizDesktopPlatform.revealDesktopEntryInFileManager(
          resolvePapelizVaultEntryDesktopPath(
            vaultFileManagerPlace.desktopVaultFolderPath,
            vaultEntryRelativePath,
            papelizDesktopPlatform.desktopFileSystem.joinDesktopPath,
          ),
        ),
    }
  }, [papelizDesktopPlatform, papelizVaultAdapter])
}
