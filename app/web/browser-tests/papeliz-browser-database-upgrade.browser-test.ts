import { expect, test, type Page } from '@playwright/test'

// The browser database's upgrade in a real browser. Version 6 adds each vault's remembered tabs
// (`papelizWorkspaceLayout`), version 7 the files opened on their own (`papelizRecentSingleFiles`). A
// browser that has version 5 or 6 from an earlier visit keeps every store and every record it had, and
// gains the stores added since, empty.

const papelizBrowserDatabaseVersion = 7

const papelizBrowserDatabaseVersion5StoreKeyPaths: Record<string, string> = {
  papelizVaultFolderHandles: 'papelizVaultId',
  papelizUserSettings: 'papelizUserSettingName',
  papelizAssistantProviderKeys: 'papelizAssistantProviderId',
  papelizNoteRecoveryDrafts: 'noteRecoveryDraftKey',
  papelizBrowserVaults: 'papelizVaultId',
}
const papelizBrowserDatabaseVersion6StoreKeyPaths: Record<string, string> = {
  ...papelizBrowserDatabaseVersion5StoreKeyPaths,
  papelizWorkspaceLayout: 'papelizVaultId',
}
const papelizBrowserDatabaseVersion7StoreKeyPaths: Record<string, string> = {
  ...papelizBrowserDatabaseVersion6StoreKeyPaths,
  papelizRecentSingleFiles: 'papelizSingleFileId',
}

const papelizUpgradeTestVaultId = 'papeliz-upgrade-test-vault'

// One record in each store that holds data the app reads at start; the folder handles stay empty,
// since a stored handle can only come from the folder picker.
const papelizBrowserDatabaseVersion5Records: Record<string, unknown[]> = {
  papelizUserSettings: [{ papelizUserSettingName: 'papelizUpgradeTestSetting', papelizUserSettingValue: 'kept' }],
  papelizAssistantProviderKeys: [{ papelizAssistantProviderId: 'papeliz-upgrade-test-provider' }],
  papelizNoteRecoveryDrafts: [
    {
      noteRecoveryDraftKey: `${papelizUpgradeTestVaultId}\nInbox.md`,
      papelizVaultId: papelizUpgradeTestVaultId,
      vaultNoteRelativePath: 'Inbox.md',
      recoveryDraftVaultNoteText: '# Inbox\n\ntyped before the upgrade',
      recoveryDraftBaseVaultNoteText: '# Inbox',
      recoveryDraftWrittenAt: '2026-10-31T09:00:00.000Z',
    },
  ],
  papelizBrowserVaults: [
    {
      papelizVaultId: papelizUpgradeTestVaultId,
      papelizVaultDisplayName: 'Kept Through The Upgrade',
      papelizBrowserVaultCreatedAt: 1793440800000,
      papelizVaultLastOpenedAt: 1793440800000,
      papelizVaultHiddenAt: null,
      papelizBrowserVaultLastBackupAt: null,
      papelizBrowserVaultFirstChangeSinceBackupAt: null,
      papelizBrowserVaultBackupReminderOn: true,
      papelizBrowserVaultBackupReminderIntervalMinutes: 1440,
      papelizBrowserVaultBackupReminderShownAt: null,
    },
  ],
}
// Version 6 adds the vault's remembered tabs.
const papelizBrowserDatabaseVersion6Records: Record<string, unknown[]> = {
  ...papelizBrowserDatabaseVersion5Records,
  papelizWorkspaceLayout: [
    {
      papelizVaultId: papelizUpgradeTestVaultId,
      rememberedNoteTabRelativePaths: ['Inbox.md', 'Plans/Garden.md'],
      rememberedActiveVaultNoteRelativePath: 'Inbox.md',
      rememberedNoteTabsWrittenAt: '2026-11-18T09:00:00.000Z',
    },
  ],
}

interface PapelizUpgradedBrowserDatabase {
  databaseVersion: number
  objectStoreNames: string[]
  recordsByStoreName: Record<string, unknown[]>
}

// Makes the browser database as the older version with these stores and records, as an earlier
// Papeliz left it; opens the start page, which upgrades it; and reads every store back.
async function upgradeBrowserDatabaseFrom(
  page: Page,
  olderDatabaseVersion: number,
  olderStoreKeyPaths: Record<string, string>,
  olderRecords: Record<string, unknown[]>,
): Promise<PapelizUpgradedBrowserDatabase> {
  // A file of the same site that runs none of Papeliz, so nothing opens the database before it is
  // made as the older version.
  await page.goto('/papeliz-favicon.svg')
  const isBrowserStorageOn = await page.evaluate(() => navigator.storage.getDirectory().then(() => true, () => false))
  test.skip(!isBrowserStorageOn, 'This browser refuses its private storage (Playwright’s WebKit for Windows does), so it keeps no browser vaults.')
  // The browser vault's own folder, without which the start page takes its row off the list.
  await page.evaluate(async (browserVaultId) => {
    const browserVaultsFolder = await (await navigator.storage.getDirectory()).getDirectoryHandle('papeliz-browser-vaults', { create: true })
    await browserVaultsFolder.getDirectoryHandle(browserVaultId, { create: true })
  }, papelizUpgradeTestVaultId)
  await page.evaluate(
    ({ olderVersion, storeKeyPaths, storedRecordsByStoreName }) =>
      new Promise<void>((resolveOlder, rejectOlder) => {
        const olderOpenRequest = indexedDB.open('papeliz-browser-database', olderVersion)
        olderOpenRequest.onupgradeneeded = () => {
          for (const [objectStoreName, objectStoreKeyPath] of Object.entries(storeKeyPaths)) {
            olderOpenRequest.result.createObjectStore(objectStoreName, { keyPath: objectStoreKeyPath })
          }
          const olderTransaction = olderOpenRequest.transaction!
          for (const [objectStoreName, storedRecords] of Object.entries(storedRecordsByStoreName)) {
            for (const storedRecord of storedRecords) olderTransaction.objectStore(objectStoreName).put(storedRecord)
          }
        }
        olderOpenRequest.onsuccess = () => {
          olderOpenRequest.result.close()
          resolveOlder()
        }
        olderOpenRequest.onerror = () => rejectOlder(olderOpenRequest.error)
      }),
    { olderVersion: olderDatabaseVersion, storeKeyPaths: olderStoreKeyPaths, storedRecordsByStoreName: olderRecords },
  )

  // The start page lists the browser vaults and Recent Files, which opens the database and so
  // upgrades it.
  await page.goto('/')
  await expect(page.getByText('Kept Through The Upgrade')).toBeVisible()

  return page.evaluate(
    (upgradedStoreNames) =>
      new Promise<PapelizUpgradedBrowserDatabase>((resolveUpgraded, rejectUpgraded) => {
        const upgradedOpenRequest = indexedDB.open('papeliz-browser-database')
        upgradedOpenRequest.onerror = () => rejectUpgraded(upgradedOpenRequest.error)
        upgradedOpenRequest.onsuccess = () => {
          const upgradedPapelizDatabase = upgradedOpenRequest.result
          const objectStoreNames = [...upgradedPapelizDatabase.objectStoreNames].sort()
          const readTransaction = upgradedPapelizDatabase.transaction(upgradedStoreNames, 'readonly')
          const recordsByStoreName: Record<string, unknown[]> = {}
          for (const objectStoreName of upgradedStoreNames) {
            const readAllRequest = readTransaction.objectStore(objectStoreName).getAll()
            readAllRequest.onsuccess = () => (recordsByStoreName[objectStoreName] = readAllRequest.result)
          }
          readTransaction.oncomplete = () => {
            upgradedPapelizDatabase.close()
            resolveUpgraded({ databaseVersion: upgradedPapelizDatabase.version, objectStoreNames, recordsByStoreName })
          }
          readTransaction.onerror = () => rejectUpgraded(readTransaction.error)
        }
      }),
    Object.keys(papelizBrowserDatabaseVersion7StoreKeyPaths),
  )
}

// Every store of the current version, each record kept as it was, and the stores the older version
// lacked empty.
function expectEveryStoreAndRecordKept(upgradedDatabase: PapelizUpgradedBrowserDatabase, olderRecords: Record<string, unknown[]>): void {
  expect(upgradedDatabase.databaseVersion).toBe(papelizBrowserDatabaseVersion)
  expect(upgradedDatabase.objectStoreNames).toEqual(Object.keys(papelizBrowserDatabaseVersion7StoreKeyPaths).sort())
  for (const objectStoreName of Object.keys(papelizBrowserDatabaseVersion7StoreKeyPaths)) {
    expect(upgradedDatabase.recordsByStoreName[objectStoreName], objectStoreName).toEqual(olderRecords[objectStoreName] ?? [])
  }
}

test('upgrading the browser database from version 5 keeps every store and record', async ({ page }) => {
  const upgradedDatabase = await upgradeBrowserDatabaseFrom(page, 5, papelizBrowserDatabaseVersion5StoreKeyPaths, papelizBrowserDatabaseVersion5Records)
  expectEveryStoreAndRecordKept(upgradedDatabase, papelizBrowserDatabaseVersion5Records)
})

test('upgrading the browser database from version 6 keeps every store and record, the remembered tabs included', async ({ page }) => {
  const upgradedDatabase = await upgradeBrowserDatabaseFrom(page, 6, papelizBrowserDatabaseVersion6StoreKeyPaths, papelizBrowserDatabaseVersion6Records)
  expectEveryStoreAndRecordKept(upgradedDatabase, papelizBrowserDatabaseVersion6Records)
})
