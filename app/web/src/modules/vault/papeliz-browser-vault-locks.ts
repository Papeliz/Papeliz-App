// Web Locks keep the tabs of one browser out of each other's way on a browser vault. Every Papeliz
// tab of this browser sees the same locks; a tab that closes or crashes lets go of its own.
//
// Lock acquisition hierarchy (always acquired in this order to avoid deadlocks):
// 1. The catalog lock (`papeliz-browser-vault-catalog`) guards vault list reconciliation, creation,
//    renaming, and deletion.
// 2. The open lock (`papeliz-browser-vault-open:<id>`) is held shared by each tab that has the vault
//    open, and taken exclusively with `ifAvailable: true` before deleting or renaming a closed vault.
// 3. The writes lock (`papeliz-browser-vault-writes:<id>`) is held exclusively around each file
//    change so two tabs never overlap on reads, merges, and writes.

export type PapelizBrowserVaultLockMode = 'exclusive' | 'shared'

export const papelizBrowserVaultCatalogLockName = 'papeliz-browser-vault-catalog'

// The parts of the browser's LockManager that Papeliz uses (tests give a fake one).
export interface PapelizBrowserVaultLockManager {
  request<LockedTaskResult>(
    browserVaultLockName: string,
    browserVaultLockOptions: { mode: PapelizBrowserVaultLockMode; ifAvailable?: boolean },
    lockedTask: (grantedBrowserVaultLock: { name?: string } | null) => Promise<LockedTaskResult>,
  ): Promise<LockedTaskResult>
  query(): Promise<{ held?: ReadonlyArray<{ name?: string }> }>
}

export function buildPapelizBrowserVaultWritesLockName(papelizVaultId: string): string {
  return `papeliz-browser-vault-writes:${papelizVaultId}`
}

export function buildPapelizBrowserVaultOpenLockName(papelizVaultId: string): string {
  return `papeliz-browser-vault-open:${papelizVaultId}`
}

export function getPapelizBrowserLockManager(): PapelizBrowserVaultLockManager | null {
  if (typeof navigator === 'undefined' || navigator.locks === undefined) return null
  return navigator.locks as unknown as PapelizBrowserVaultLockManager
}

export function runPapelizBrowserVaultCatalogExclusively<CatalogTaskResult>(
  browserVaultLockManager: PapelizBrowserVaultLockManager | null,
  catalogTask: () => Promise<CatalogTaskResult>,
): Promise<CatalogTaskResult> {
  if (browserVaultLockManager === null) return catalogTask()
  return browserVaultLockManager.request(papelizBrowserVaultCatalogLockName, { mode: 'exclusive' }, () => catalogTask())
}

export function runPapelizBrowserVaultChangeExclusively<VaultChangeResult>(
  browserVaultLockManager: PapelizBrowserVaultLockManager | null,
  papelizVaultId: string,
  vaultChange: () => Promise<VaultChangeResult>,
): Promise<VaultChangeResult> {
  if (browserVaultLockManager === null) return vaultChange()
  return browserVaultLockManager.request(buildPapelizBrowserVaultWritesLockName(papelizVaultId), { mode: 'exclusive' }, () => vaultChange())
}

// Atomically tries to acquire the vault's open lock exclusively without blocking; returns
// `{ browserVaultExclusiveOpenLockAcquired: false }` immediately when any tab holds the open lock.
export function tryRunWithPapelizBrowserVaultExclusiveOpenLock<LockedTaskResult>(
  browserVaultLockManager: PapelizBrowserVaultLockManager | null,
  papelizVaultId: string,
  lockedTask: () => Promise<LockedTaskResult>,
): Promise<
  | { browserVaultExclusiveOpenLockAcquired: true; lockedTaskResult: LockedTaskResult }
  | { browserVaultExclusiveOpenLockAcquired: false }
> {
  if (browserVaultLockManager === null) {
    return lockedTask().then((lockedTaskResult) => ({ browserVaultExclusiveOpenLockAcquired: true as const, lockedTaskResult }))
  }
  return browserVaultLockManager.request(
    buildPapelizBrowserVaultOpenLockName(papelizVaultId),
    { mode: 'exclusive', ifAvailable: true },
    async (grantedBrowserVaultOpenLock) => {
      if (grantedBrowserVaultOpenLock === null) return { browserVaultExclusiveOpenLockAcquired: false as const }
      const lockedTaskResult = await lockedTask()
      return { browserVaultExclusiveOpenLockAcquired: true as const, lockedTaskResult }
    },
  )
}

// Takes the vault's shared open lock and resolves only after the lock callback has executed,
// returning a function that releases this tab's share.
export async function holdPapelizBrowserVaultOpenLock(
  browserVaultLockManager: PapelizBrowserVaultLockManager | null,
  papelizVaultId: string,
): Promise<() => void> {
  if (browserVaultLockManager === null) return () => undefined
  let releaseBrowserVaultOpenLock: (() => void) | null = null
  let isReleaseAsked = false
  await new Promise<void>((resolveLockGranted, rejectLockGrant) => {
    void browserVaultLockManager
      .request(
        buildPapelizBrowserVaultOpenLockName(papelizVaultId),
        { mode: 'shared' },
        () =>
          new Promise<void>((resolveHeldLock) => {
            releaseBrowserVaultOpenLock = resolveHeldLock
            resolveLockGranted()
            if (isReleaseAsked) resolveHeldLock()
          }),
      )
      .catch((openLockRequestError: unknown) => {
        rejectLockGrant(openLockRequestError)
      })
  })
  return () => {
    isReleaseAsked = true
    releaseBrowserVaultOpenLock?.()
  }
}

// Whether any tab of this browser (this one included) has the vault open.
export async function isPapelizBrowserVaultOpenInSomeTab(browserVaultLockManager: PapelizBrowserVaultLockManager | null, papelizVaultId: string): Promise<boolean> {
  return (await countPapelizBrowserVaultOpenTabs(browserVaultLockManager, papelizVaultId)) > 0
}

// How many tabs of this browser (this one included) have the vault open: each holds its own share of
// the open lock.
export async function countPapelizBrowserVaultOpenTabs(browserVaultLockManager: PapelizBrowserVaultLockManager | null, papelizVaultId: string): Promise<number> {
  if (browserVaultLockManager === null) return 0
  const browserVaultOpenLockName = buildPapelizBrowserVaultOpenLockName(papelizVaultId)
  const browserLockSnapshot = await browserVaultLockManager.query()
  return (browserLockSnapshot.held ?? []).filter((heldBrowserLock) => heldBrowserLock.name === browserVaultOpenLockName).length
}
