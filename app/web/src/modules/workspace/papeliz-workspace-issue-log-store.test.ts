import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPapelizFakeVaultFolder } from '../vault/papeliz-fake-file-system-access.test-support'
import { PapelizFolderOnDiskVaultAdapter } from '../vault/papeliz-folder-on-disk-vault-adapter'
import { makePapelizEndToEndVault } from '../vault/papeliz-vault-encryption'
import { usePapelizVaultEncryptionDeviceStoreForTests } from '../vault/papeliz-vault-encryption-device-store'
import { usePapelizVaultArgon2idSettingsForTests } from '../vault/papeliz-vault-encryption-passphrase-key'
import {
  formatPapelizWorkspaceIssueClock,
  readPapelizWorkspaceIssueAction,
  startPapelizWorkspaceIssueLog,
  usePapelizWorkspaceIssueLogStore,
  writePapelizWorkspaceIssueLogText,
  type PapelizWorkspaceIssueLogEntry,
} from './papeliz-workspace-issue-log-store'
import { usePapelizWorkspaceStore } from './papeliz-workspace-store'

const persistedUserSettingWrites = vi.hoisted(() => [] as Array<{ settingKey: string; settingValue: unknown }>)

vi.mock('../settings/papeliz-user-settings', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../settings/papeliz-user-settings')>()),
  readPapelizUserSetting: async () => null,
  writePapelizUserSetting: async (settingKey: string, settingValue: unknown) => {
    persistedUserSettingWrites.push({ settingKey, settingValue })
  },
}))

function makeIssueLogEntry(workspaceIssueLogEntryId: string, issueShownAt: number): PapelizWorkspaceIssueLogEntry {
  return {
    workspaceIssueLogEntryId,
    workspaceNoticeTone: 'success',
    workspaceNoticeWords: 'Created “Plan” successfully.',
    issueWindowTitle: 'Your Note Was Created',
    issueWindowLine: null,
    issueFixSteps: [],
    issueFailure: null,
    issueActionLabel: null,
    issueLogLines: [],
    issueShownAt,
  }
}

describe('an issue’s log', () => {
  beforeEach(() => {
    persistedUserSettingWrites.length = 0
    usePapelizWorkspaceIssueLogStore.setState({ workspaceIssueLogEntries: [] })
  })

  afterEach(async () => {
    await usePapelizWorkspaceStore.getState().closeVaultInWorkspace()
    usePapelizWorkspaceStore.getState().takeLockedEndToEndVaultForUnlock()
    usePapelizVaultArgon2idSettingsForTests(null)
    usePapelizVaultEncryptionDeviceStoreForTests(null)
  })

  it('writes each line at the moment it happens, the steps in the short log and the rest in the full log only', () => {
    vi.useFakeTimers({ now: new Date(2026, 10, 24, 9, 41, 7, 120) })
    try {
      const issueLogRecorder = startPapelizWorkspaceIssueLog('notes')
      issueLogRecorder.addIssueStep('Saving “Welcome”')
      vi.advanceTimersByTime(250)
      issueLogRecorder.addIssueDetail('Projects/Welcome.md', 'files')
      issueLogRecorder.addIssueStep('The write failed because the disk is full', 'error')
      issueLogRecorder.addIssueFailure('disk-full', 'QuotaExceededError: The quota has been exceeded.')
      expect(issueLogRecorder.recordedIssueLogLines.map((issueLogLine) => [issueLogLine.issueLogLineSource, issueLogLine.issueLogLineKind, issueLogLine.isIssueLogLineInShortLog])).toEqual([
        ['notes', 'event', true],
        ['files', 'files', false],
        ['notes', 'event', true],
        ['notes', 'error', false],
      ])
      expect(formatPapelizWorkspaceIssueClock(issueLogRecorder.recordedIssueLogLines[1]?.issueLogLineAt ?? 0, true)).toBe('09:41:07.370')
      expect(issueLogRecorder.recordedIssueFailure).toEqual({ issueFailureCode: 'disk-full', issueFailureMessage: 'QuotaExceededError: The quota has been exceeded.', issueFailureAt: Date.now() })
    } finally {
      vi.useRealTimers()
    }
  })

  it('keeps the newest first, drops what is older than 30 days, and holds each action for this tab', () => {
    const currentTime = Date.now()
    const issueAction = vi.fn()
    usePapelizWorkspaceIssueLogStore.getState().addWorkspaceIssueLogEntry(makeIssueLogEntry('older', currentTime - 31 * 24 * 60 * 60 * 1000), null)
    usePapelizWorkspaceIssueLogStore.getState().addWorkspaceIssueLogEntry(makeIssueLogEntry('earlier', currentTime - 60_000), null)
    usePapelizWorkspaceIssueLogStore.getState().addWorkspaceIssueLogEntry(makeIssueLogEntry('newest', currentTime), issueAction)
    expect(usePapelizWorkspaceIssueLogStore.getState().workspaceIssueLogEntries.map((issueLogEntry) => issueLogEntry.workspaceIssueLogEntryId)).toEqual(['newest', 'earlier'])
    readPapelizWorkspaceIssueAction('newest')?.()
    expect(issueAction).toHaveBeenCalledOnce()
    expect(readPapelizWorkspaceIssueAction('earlier')).toBeNull()
    usePapelizWorkspaceIssueLogStore.getState().clearWorkspaceIssueLog()
    expect(usePapelizWorkspaceIssueLogStore.getState().workspaceIssueLogEntries).toEqual([])
    expect(readPapelizWorkspaceIssueAction('newest')).toBeNull()
  })

  it('writes an issue as text for Copy and Download, every line with its time, level and source', () => {
    const issueShownAt = new Date(2026, 10, 24, 22, 59, 53, 0).getTime()
    const issueLogText = writePapelizWorkspaceIssueLogText({
      ...makeIssueLogEntry('removal', issueShownAt),
      issueWindowTitle: 'Couldn’t Remove Vault from Sync',
      issueLogLines: [
        {
          issueLogLineAt: issueShownAt - 1000,
          issueLogLineLevel: 'info',
          issueLogLineSource: 'sync',
          issueLogLineWords: 'Asked to remove “Field Notes” from Sync',
          issueLogLineKind: 'event',
          isIssueLogLineInShortLog: true,
        },
        {
          issueLogLineAt: issueShownAt,
          issueLogLineLevel: 'error',
          issueLogLineSource: 'sync',
          issueLogLineWords: 'offline  Failed to fetch',
          issueLogLineKind: 'error',
          isIssueLogLineInShortLog: false,
        },
      ],
    })
    expect(issueLogText.split('\n')).toEqual([
      'Couldn’t Remove Vault from Sync (Nov 24, 2026)',
      '22:59:52.000  INFO   sync       Asked to remove “Field Notes” from Sync',
      '22:59:53.000  ERROR  sync       offline  Failed to fetch',
    ])
  })

  it('keeps End-to-end vault issue entries unpersisted, redacts vault name and file paths, and purges them on lock or close', async () => {
    usePapelizVaultArgon2idSettingsForTests({ argon2idMemoryKibibytes: 64, argon2idPassCount: 1, argon2idParallelism: 1 })
    const fakeVaultRootHandle = await createPapelizFakeVaultFolder('Confidential Journal', {})
    const endToEndMakeResult = await makePapelizEndToEndVault({
      newVaultOpenVault: {
        papelizVaultId: 'confidential-e2e-vault',
        papelizVaultDisplayName: 'Confidential Journal',
        papelizVaultAdapter: new PapelizFolderOnDiskVaultAdapter(fakeVaultRootHandle.asFileSystemDirectoryHandle()),
      },
      vaultPassphrase: 'journal-passphrase-for-issue-log-test',
    })
    if (endToEndMakeResult.endToEndVaultUnlockOutcome !== 'unlocked') throw new Error('Expected unlocked End-to-end vault')
    await endToEndMakeResult.papelizOpenVault.papelizVaultAdapter.createVaultFolder('Secrets')
    await endToEndMakeResult.papelizOpenVault.papelizVaultAdapter.createVaultNote('Secrets/Entry.md', '# Secret')
    await usePapelizWorkspaceStore.getState().openVaultInWorkspace(
      endToEndMakeResult.papelizOpenVault,
      { firstVaultNoteRelativePathToOpen: 'Secrets/Entry.md', firstNoteViewMode: 'md-code', expandAllTopLevelFolders: false },
    )

    // Add a regular non-E2E entry alongside the E2E entry to ensure only E2E entries are excluded/purged.
    const standardEntry = makeIssueLogEntry('standard-entry', Date.now())
    usePapelizWorkspaceIssueLogStore.getState().addWorkspaceIssueLogEntry(standardEntry, null)

    // Trigger a workspace issue while the E2E vault is open (moving a note into its own folder triggers a file-detail issue).
    await usePapelizWorkspaceStore.getState().moveVaultEntryToTrash('Secrets/Entry.md')

    const allEntries = usePapelizWorkspaceIssueLogStore.getState().workspaceIssueLogEntries
    const endToEndEntries = allEntries.filter((issueLogEntry) => issueLogEntry.isEndToEndVaultIssueLogEntry === true)
    expect(endToEndEntries.length).toBeGreaterThan(0)
    const endToEndLogJson = JSON.stringify(endToEndEntries)
    expect(endToEndLogJson).not.toContain('Confidential Journal')
    expect(endToEndLogJson).not.toContain('Secrets/Entry.md')
    expect(endToEndLogJson).toContain('[End-to-end vault path omitted]')

    const lastPersistedIssueLogWrite = [...persistedUserSettingWrites].reverse().find((settingWrite) => settingWrite.settingKey === 'papelizWorkspaceIssueLog')
    const persistedEntries = (lastPersistedIssueLogWrite?.settingValue ?? []) as PapelizWorkspaceIssueLogEntry[]
    expect(persistedEntries.some((issueLogEntry) => issueLogEntry.isEndToEndVaultIssueLogEntry === true)).toBe(false)
    expect(persistedEntries.map((issueLogEntry) => issueLogEntry.workspaceIssueLogEntryId)).toContain('standard-entry')

    await usePapelizWorkspaceStore.getState().lockOpenEndToEndVault()
    expect(
      usePapelizWorkspaceIssueLogStore.getState().workspaceIssueLogEntries.some((issueLogEntry) => issueLogEntry.isEndToEndVaultIssueLogEntry === true),
    ).toBe(false)
    expect(usePapelizWorkspaceIssueLogStore.getState().workspaceIssueLogEntries.map((issueLogEntry) => issueLogEntry.workspaceIssueLogEntryId)).toContain('standard-entry')
  })
})
