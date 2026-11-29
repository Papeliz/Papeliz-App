import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { PapelizBrowserVaultRecord } from '../vault/papeliz-browser-vaults'
import type { PapelizBrowserStorageKeptState } from '../vault/papeliz-browser-vault-storage'
import { readPapelizMarkupReadableWords } from './papeliz-phone-words-markup.test-support'
import { PapelizSettingsGearReminderTab } from './papeliz-settings-gear-reminder-tab'

// Settings › Reminder in Papeliz for Android and iOS, as markup: the vault is kept in App Storage on this phone, and
// this phone keeps it or may clear it. No word people read names a browser. A server render reads each store's first
// state, so the vault's record and the storage's state come from stand-ins for the two stores.
vi.mock('virtual:papeliz-mobile-platform-availability', () => ({ isPapelizMobileApp: true }))

const reminderTabTestStores = vi.hoisted(() => ({
  openBrowserVaultRecord: null as PapelizBrowserVaultRecord | null,
  browserStorageKeptState: 'unknown' as PapelizBrowserStorageKeptState,
}))

vi.mock('./papeliz-browser-vault-backup-reminder-store', () => ({
  usePapelizBrowserVaultBackupReminderStore: (selectReminderState: (reminderState: object) => unknown) =>
    selectReminderState({
      openBrowserVaultRecord: reminderTabTestStores.openBrowserVaultRecord,
      isBrowserVaultBackupDownloading: false,
      setBrowserVaultBackupReminder: async () => undefined,
      downloadOpenBrowserVaultBackup: async () => null,
    }),
}))
vi.mock('./papeliz-browser-storage-store', () => ({
  usePapelizBrowserStorageStore: Object.assign(
    (selectBrowserStorageState: (browserStorageState: object) => unknown) =>
      selectBrowserStorageState({ browserStorageKeptState: reminderTabTestStores.browserStorageKeptState, browserStorageEstimate: null }),
    { getState: () => ({ refreshBrowserStorageState: async () => undefined }) },
  ),
}))

const papelizBrowserWordPattern = /browser/i

describe('Settings › Reminder in the phone app', () => {
  it('says the vault is kept in App Storage on this phone, and that this phone keeps it or may clear it', () => {
    reminderTabTestStores.openBrowserVaultRecord = {
      papelizVaultId: 'phone-words-test-vault',
      papelizVaultDisplayName: 'Field Notes',
      papelizBrowserVaultCreatedAt: 0,
      papelizVaultLastOpenedAt: 0,
      papelizVaultHiddenAt: null,
      papelizBrowserVaultLastBackupAt: null,
      papelizBrowserVaultFirstChangeSinceBackupAt: null,
      papelizBrowserVaultBackupReminderOn: true,
      papelizBrowserVaultBackupReminderIntervalMinutes: 30,
      papelizBrowserVaultBackupReminderShownAt: null,
    }
    reminderTabTestStores.browserStorageKeptState = 'unknown'
    const notKeptReminderTabMarkup = renderToStaticMarkup(createElement(PapelizSettingsGearReminderTab))
    expect(notKeptReminderTabMarkup).toContain('This vault is kept in App Storage on this phone. Uninstalling Papeliz deletes it, so download a backup now and then.')
    expect(notKeptReminderTabMarkup).toContain('This phone may clear it when its storage runs low.')
    expect(readPapelizMarkupReadableWords(notKeptReminderTabMarkup)).not.toMatch(papelizBrowserWordPattern)

    reminderTabTestStores.browserStorageKeptState = 'kept'
    const keptReminderTabMarkup = renderToStaticMarkup(createElement(PapelizSettingsGearReminderTab))
    expect(keptReminderTabMarkup).toContain('This phone won’t clear it to make room.')
    expect(readPapelizMarkupReadableWords(keptReminderTabMarkup)).not.toMatch(papelizBrowserWordPattern)
  })
})
