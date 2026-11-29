// The resets other stores register to clear their vault state whenever the open vault closes, locks or switches.
//
// This module imports nothing on purpose. A store registers its reset while its own module loads, and the phone
// layout's build reaches those stores from inside the workspace store's own imports (through the mobile platform's
// module), before the workspace store's body has run. Kept here, the set always exists before any store registers,
// whatever order a build loads the modules in.
const papelizWorkspaceVaultCloseResetListeners = new Set<() => void>()

// Registers a store reset callback invoked immediately whenever the open vault closes, locks, or switches.
export function registerPapelizWorkspaceVaultCloseResetListener(onWorkspaceVaultClosingOrChanged: () => void): () => void {
  papelizWorkspaceVaultCloseResetListeners.add(onWorkspaceVaultClosingOrChanged)
  return () => papelizWorkspaceVaultCloseResetListeners.delete(onWorkspaceVaultClosingOrChanged)
}

// Runs every registered reset; the workspace store calls it as the open vault closes, locks or switches.
export function runPapelizWorkspaceVaultCloseResetListeners(): void {
  for (const onWorkspaceVaultClosingOrChanged of papelizWorkspaceVaultCloseResetListeners) {
    try {
      onWorkspaceVaultClosingOrChanged()
    } catch {
      // One listener's error never prevents other stores from clearing vault state.
    }
  }
}
