import { isPapelizSingleFileReadOnlyVaultAdapter } from '../vault/papeliz-single-file-read-only-vault-adapter'
import { usePapelizWorkspaceStore } from '../workspace/papeliz-workspace-store'
import { isPapelizDesktopNewWindowShortcut } from './papeliz-desktop-new-window-shortcut'
import type { PapelizDesktopPlatform } from './papeliz-desktop-platform-contract'

// Papeliz for Windows opens several windows, one folder vault each. Each window tells the native side
// which folder vault it shows, so a vault shown here is never opened in another window too (the native
// side brings this window forward instead). The sample vault is each window's own, so it is never
// claimed. Ctrl+Shift+N opens a new window from any screen.

// Starts once, when the desktop platform loads; gives back the call that stops it.
export function startPapelizDesktopWindowVaultClaims(
  papelizDesktopPlatform: PapelizDesktopPlatform,
  newWindowShortcutTarget: Pick<EventTarget, 'addEventListener' | 'removeEventListener'> = window,
): () => void {
  const { desktopWindow } = papelizDesktopPlatform
  let claimedFolderVaultId: string | null = null
  // One claim at a time, in the order the open vault changes.
  let windowVaultClaimQueue: Promise<void> = Promise.resolve()

  const followShownFolderVault = () => {
    windowVaultClaimQueue = windowVaultClaimQueue
      .then(async () => {
        const shownOpenVault = usePapelizWorkspaceStore.getState().openVault
        const shownOpenVaultAdapter = shownOpenVault?.papelizVaultAdapter
        // A folder vault by its id; a file opened on its own by its path, as the native side names it when Windows
        // opens the file again (papeliz_desktop_single_files.rs), so that window comes forward.
        const shownSingleFileWholePath =
          shownOpenVaultAdapter !== undefined && isPapelizSingleFileReadOnlyVaultAdapter(shownOpenVaultAdapter) ? shownOpenVaultAdapter.singleFileSource.singleFileWholePath : null
        const shownFolderVaultId =
          shownOpenVaultAdapter?.papelizVaultKind === 'folder-on-disk' && shownOpenVault !== null
            ? shownOpenVault.papelizVaultId
            : shownSingleFileWholePath !== null
              ? `single-file:${shownSingleFileWholePath.replaceAll('/', '\\').toLowerCase()}`
              : null
        if (shownFolderVaultId === claimedFolderVaultId) return
        if (shownFolderVaultId === null) {
          claimedFolderVaultId = null
          await desktopWindow.releaseDesktopWindowVault()
          return
        }
        if (await desktopWindow.claimDesktopWindowVault(shownFolderVaultId)) {
          claimedFolderVaultId = shownFolderVaultId
          return
        }
        // Another window opened it a moment sooner and has come forward, so this window lets it go.
        if (usePapelizWorkspaceStore.getState().openVault?.papelizVaultId === shownFolderVaultId) await usePapelizWorkspaceStore.getState().closeVaultInWorkspace()
      })
      .catch(() => undefined)
  }
  const stopFollowingOpenVault = usePapelizWorkspaceStore.subscribe((workspaceState, previousWorkspaceState) => {
    if (workspaceState.openVault !== previousWorkspaceState.openVault) followShownFolderVault()
  })
  followShownFolderVault()

  const openNewWindowOnShortcut = (shortcutEvent: Event) => {
    if (!isPapelizDesktopNewWindowShortcut(shortcutEvent as KeyboardEvent)) return
    shortcutEvent.preventDefault()
    void desktopWindow.openNewDesktopWindow()
  }
  newWindowShortcutTarget.addEventListener('keydown', openNewWindowOnShortcut)

  return () => {
    stopFollowingOpenVault()
    newWindowShortcutTarget.removeEventListener('keydown', openNewWindowOnShortcut)
  }
}
