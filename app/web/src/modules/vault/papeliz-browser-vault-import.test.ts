import { describe, expect, it } from 'vitest'
import { writePapelizExportZipFile } from '../export-zip/papeliz-export-zip-file-writer'
import {
  buildPapelizBrowserVaultBackupFileName,
  createPapelizBrowserVaultBackupZipBlob,
  notePapelizBrowserVaultBackedUp,
} from './papeliz-browser-vault-backup'
import {
  importPapelizBrowserVault,
  importPapelizEndToEndBrowserVault,
  papelizBrowserVaultImportMostEntryCount,
  papelizBrowserVaultImportMostTotalByteCount,
  planPapelizBrowserVaultImportFromFolder,
  planPapelizBrowserVaultImportFromZip,
  suggestPapelizBrowserVaultNameFromFileName,
} from './papeliz-browser-vault-import'
import { createPapelizBrowserVault, listPapelizBrowserVaults, notePapelizBrowserVaultChangedSinceBackup, openPapelizBrowserVault, readPapelizBrowserVaultRecord } from './papeliz-browser-vaults'
import { createPapelizFakeBrowserVaultEnvironment, getPapelizFakeBrowserVaultFolder } from './papeliz-fake-browser-vault-environment.test-support'
import { addPapelizFakeVaultFiles, readPapelizFakeVaultFolder } from './papeliz-fake-file-system-access.test-support'
import { findPapelizLockedEndToEndVault, papelizEncryptedVaultFilesFolderName } from './papeliz-vault-encryption'

const utf8Encoder = new TextEncoder()

async function writeTestZipBytes(zipEntryTextsByPath: Record<string, string>): Promise<Uint8Array> {
  const zipFileBlob = await writePapelizExportZipFile(
    Object.entries(zipEntryTextsByPath).map(([zipEntryPath, zipEntryText]) => ({ zipEntryPath, zipEntryBytes: utf8Encoder.encode(zipEntryText) })),
    { zipEntryModifiedDate: new Date(2026, 9, 30, 14, 41) },
  )
  return new Uint8Array(await zipFileBlob.arrayBuffer())
}

describe('importing a browser vault', () => {
  it('drops a single top folder, names the vault after it, and leaves out leftovers and .git', async () => {
    const browserVaultImportPlan = await planPapelizBrowserVaultImportFromZip(
      'whatever.zip',
      await writeTestZipBytes({
        'Field Notes/Inbox.md': '# Inbox',
        'Field Notes/Ideas/Plan.md': '# Plan',
        'Field Notes/.trash/Old.md': '# Old',
        'Field Notes/.git/HEAD': 'ref',
        'Field Notes/.DS_Store': 'x',
        '__MACOSX/Field Notes/._Inbox.md': 'x',
      }),
    )
    expect(browserVaultImportPlan.suggestedBrowserVaultName).toBe('Field Notes')
    expect(browserVaultImportPlan.browserVaultImportFiles.map((importFile) => importFile.importFileRelativePath)).toEqual(['Inbox.md', 'Ideas/Plan.md', '.trash/Old.md'])
    expect(browserVaultImportPlan.skippedImportFileCount).toBe(3)
  })

  it('names a vault from a zip with no top folder after the zip, without a backup’s time', async () => {
    expect(suggestPapelizBrowserVaultNameFromFileName('Field Notes 2026-10-30 1441.zip')).toBe('Field Notes')
    const browserVaultImportPlan = await planPapelizBrowserVaultImportFromZip('Recipes.ZIP', await writeTestZipBytes({ 'Soup.md': '# Soup', 'Bread/Rye.md': '# Rye' }))
    expect(browserVaultImportPlan.suggestedBrowserVaultName).toBe('Recipes')
    expect(browserVaultImportPlan.browserVaultImportFiles.map((importFile) => importFile.importFileRelativePath)).toEqual(['Soup.md', 'Bread/Rye.md'])
  })

  it('refuses what isn’t a zip', async () => {
    await expect(planPapelizBrowserVaultImportFromZip('notes.zip', utf8Encoder.encode('not a zip, only words'))).rejects.toThrow('Not A Zip')
  })

  it('imports a picked folder, named after it', async () => {
    const pickedFolderFiles = ['Field Notes/Inbox.md', 'Field Notes/Ideas/Plan.md'].map((pickedFilePath) => {
      const pickedFolderFile = new File([`# ${pickedFilePath}`], pickedFilePath.split('/').at(-1) ?? '')
      Object.defineProperty(pickedFolderFile, 'webkitRelativePath', { value: pickedFilePath })
      return pickedFolderFile
    })
    const browserVaultImportPlan = await planPapelizBrowserVaultImportFromFolder(pickedFolderFiles)
    expect(browserVaultImportPlan.suggestedBrowserVaultName).toBe('Field Notes')
    expect(browserVaultImportPlan.browserVaultImportFiles.map((importFile) => importFile.importFileRelativePath)).toEqual(['Inbox.md', 'Ideas/Plan.md'])
    await expect(planPapelizBrowserVaultImportFromFolder([])).rejects.toThrow('Browser Sent No Files')
  })

  it('writes every file into a new vault, telling how far it got, and keeps names that differ only in case apart', async () => {
    const { browserVaultEnvironment, fakeOriginPrivateFileSystemRoot } = createPapelizFakeBrowserVaultEnvironment()
    const browserVaultImportPlan = await planPapelizBrowserVaultImportFromZip(
      'Notes.zip',
      await writeTestZipBytes({ 'Inbox.md': '# Inbox', 'inbox.md': '# second inbox', 'Ideas/Plan.md': '# Plan' }),
    )
    const importProgressSteps: string[] = []
    const importedBrowserVaultRecord = await importPapelizBrowserVault(
      'Notes',
      browserVaultImportPlan,
      { onBrowserVaultImportProgress: (importedFileCount, importFileCount) => importProgressSteps.push(`${importedFileCount}/${importFileCount}`) },
      browserVaultEnvironment,
    )
    expect(importProgressSteps).toEqual(['1/3', '2/3', '3/3'])
    const importedVaultFolder = await getPapelizFakeBrowserVaultFolder(fakeOriginPrivateFileSystemRoot, importedBrowserVaultRecord.papelizVaultId)
    const importedVaultContents = await readPapelizFakeVaultFolder(importedVaultFolder)
    expect(importedVaultContents['Inbox.md']).toBe('# Inbox')
    expect(importedVaultContents['inbox 2.md']).toBe('# second inbox')
    expect(importedVaultContents['Ideas/Plan.md']).toBe('# Plan')
  })

  it('takes back a vault whose import was stopped', async () => {
    const { browserVaultEnvironment } = createPapelizFakeBrowserVaultEnvironment()
    const browserVaultImportPlan = await planPapelizBrowserVaultImportFromZip('Notes.zip', await writeTestZipBytes({ 'A.md': 'a', 'B.md': 'b' }))
    const importAbortController = new AbortController()
    await expect(
      importPapelizBrowserVault(
        'Notes',
        browserVaultImportPlan,
        { browserVaultImportAbortSignal: importAbortController.signal, onBrowserVaultImportProgress: () => importAbortController.abort() },
        browserVaultEnvironment,
      ),
    ).rejects.toThrow('Import Stopped')
    expect(await listPapelizBrowserVaults(browserVaultEnvironment)).toEqual([])
  })

  it('normalizes folder upload paths, skips traversal and empty segments, and enforces entry and byte caps', async () => {
    const makePickedFolderFile = (pickedRelativePath: string, fileText = 'x', overrideByteSize?: number): File => {
      const pickedFolderFile = new File([fileText], pickedRelativePath.split('/').at(-1) ?? 'file.md')
      Object.defineProperty(pickedFolderFile, 'webkitRelativePath', { value: pickedRelativePath })
      if (overrideByteSize !== undefined) Object.defineProperty(pickedFolderFile, 'size', { value: overrideByteSize })
      return pickedFolderFile
    }
    const normalizedFolderPlan = await planPapelizBrowserVaultImportFromFolder([
      makePickedFolderFile('Field Notes/Inbox.md', '# Inbox'),
      makePickedFolderFile('Field Notes\\Ideas/Plan.md', '# Plan'),
      makePickedFolderFile('../escape.md', 'bad'),
      makePickedFolderFile('Field Notes/../escape.md', 'bad'),
      makePickedFolderFile('Field Notes/./dot.md', 'bad'),
      makePickedFolderFile('/etc/passwd', 'bad'),
      makePickedFolderFile('C:/Windows/note.md', 'bad'),
      makePickedFolderFile('Field Notes//empty-segment.md', 'bad'),
      makePickedFolderFile('Field Notes/', 'bad'),
    ])
    expect(normalizedFolderPlan.suggestedBrowserVaultName).toBe('Field Notes')
    expect(normalizedFolderPlan.browserVaultImportFiles.map((importFile) => importFile.importFileRelativePath)).toEqual(['Inbox.md', 'Ideas/Plan.md'])
    expect(normalizedFolderPlan.skippedImportFileCount).toBe(7)

    const tooManyPickedFiles = Array.from({ length: papelizBrowserVaultImportMostEntryCount + 1 }, (_unused, fileIndex) =>
      makePickedFolderFile(`Many/note-${fileIndex}.md`, 'a'),
    )
    await expect(planPapelizBrowserVaultImportFromFolder(tooManyPickedFiles)).rejects.toThrow('Too Many Files')

    const tooLargePickedFiles = [
      makePickedFolderFile('Large/one.bin', 'a', papelizBrowserVaultImportMostTotalByteCount),
      makePickedFolderFile('Large/two.bin', 'b', 1),
    ]
    await expect(planPapelizBrowserVaultImportFromFolder(tooLargePickedFiles)).rejects.toThrow('Import Too Large')
  })

  it('filters nested .git case-insensitively, ignores browser-vault.json in any case, and strips untrusted encryption control files', async () => {
    const craftedVaultZipBytes = await writeTestZipBytes({
      'Field Notes/Inbox.md': '# Inbox',
      'Field Notes/.papeliz/file-list-order.json': '{"order":[]}',
      'Field Notes/.PAPELIZ/Browser-Vault.json': JSON.stringify({ papelizBrowserVaultName: 'Restored Name' }),
      'Field Notes/.GIT/HEAD': 'ref: refs/heads/main',
      'Field Notes/Sub/.git/config': '[core]',
      'Field Notes/Sub/Deep/.GiT/objects/00': 'obj',
      'Field Notes/.git./HEAD': 'trailing-dot-git',
      'Field Notes/.papeliz/vault-encryption.json': '{"papelizVaultEncryptionFormatVersion":1,"papelizVaultEncryptionKind":"end-to-end"}',
      'Field Notes/.PAPELIZ/Vault-Encryption.JSON': '{"malformed":true}',
      'Field Notes/.papeliz/vault-encryption.json.': '{"spoofed":true}',
      'Field Notes/papeliz-encrypted-files/pzentry_aaaaaaaaaaaaaaaaaaaaaaaaaa.papeliz-encrypted': 'ciphertext',
      [`Field Notes/${papelizEncryptedVaultFilesFolderName.toUpperCase()}/ghost.bin`]: 'ciphertext',
      'Field Notes/papeliz-encrypted-files./ghost2.bin': 'ciphertext',
    })
    const browserVaultImportPlan = await planPapelizBrowserVaultImportFromZip('crafted.zip', craftedVaultZipBytes)
    expect(browserVaultImportPlan.suggestedBrowserVaultName).toBe('Restored Name')
    expect(browserVaultImportPlan.browserVaultImportFiles.map((importFile) => importFile.importFileRelativePath)).toEqual(['Inbox.md', '.papeliz/file-list-order.json'])
    expect(browserVaultImportPlan.skippedImportFileCount).toBe(10)

    // Standard browser vault stays Standard (never poisoned into a locked End-to-End vault).
    const { browserVaultEnvironment, fakeOriginPrivateFileSystemRoot } = createPapelizFakeBrowserVaultEnvironment()
    const importedStandardRecord = await importPapelizBrowserVault('Standard Copy', browserVaultImportPlan, {}, browserVaultEnvironment)
    const importedStandardFolder = await getPapelizFakeBrowserVaultFolder(fakeOriginPrivateFileSystemRoot, importedStandardRecord.papelizVaultId)
    const importedStandardContents = await readPapelizFakeVaultFolder(importedStandardFolder)
    expect(importedStandardContents['Inbox.md']).toBe('# Inbox')
    expect(importedStandardContents['.papeliz/file-list-order.json']).toBe('{"order":[]}')
    expect(importedStandardContents['.papeliz/vault-encryption.json']).toBeUndefined()
    expect(Object.keys(importedStandardContents).some((storedKey) => storedKey.toLowerCase().includes('papeliz-encrypted-files'))).toBe(false)
    const standardOpenResult = await findPapelizLockedEndToEndVault(await openPapelizBrowserVault(importedStandardRecord, browserVaultEnvironment))
    expect(standardOpenResult.openVaultOutcome).toBe('opened')
    if (standardOpenResult.openVaultOutcome === 'opened') standardOpenResult.papelizOpenVault.papelizVaultAdapter.closeVaultAdapter?.()

    // Freshly-encrypted End-to-End browser vault never double-encrypts untrusted control files even if handed directly.
    const directCraftedPlan = {
      ...browserVaultImportPlan,
      browserVaultImportFiles: [
        ...browserVaultImportPlan.browserVaultImportFiles,
        {
          importFileRelativePath: '.papeliz/vault-encryption.json',
          isImportFileFolder: false,
          importFileByteCount: 2,
          readImportFileBytes: async () => utf8Encoder.encode('{}'),
        },
        {
          importFileRelativePath: 'papeliz-encrypted-files/pzentry_aaaaaaaaaaaaaaaaaaaaaaaaaa.papeliz-encrypted',
          isImportFileFolder: false,
          importFileByteCount: 4,
          readImportFileBytes: async () => utf8Encoder.encode('blob'),
        },
      ],
    }
    const importedEndToEndVault = await importPapelizEndToEndBrowserVault(
      'Encrypted Copy',
      directCraftedPlan,
      { vaultPassphrase: 'correct horse battery staple' },
      {},
      browserVaultEnvironment,
    )
    const listedEndToEndEntries = await importedEndToEndVault.papelizVaultAdapter.listVaultTreeEntries({ isEveryHiddenVaultEntryListed: true })
    expect(listedEndToEndEntries.map((vaultTreeEntry) => vaultTreeEntry.vaultEntryRelativePath)).not.toContain('papeliz-encrypted-files')
    expect(listedEndToEndEntries.some((vaultTreeEntry) => vaultTreeEntry.vaultEntryRelativePath.includes('vault-encryption.json'))).toBe(false)
    expect(await importedEndToEndVault.papelizVaultAdapter.readVaultNoteText('Inbox.md')).toBe('# Inbox')
    importedEndToEndVault.papelizVaultAdapter.closeVaultAdapter?.()
  })

  it('sanitizes illegal path segments upfront and does not unwrap a standalone control folder during browser vault import', async () => {
    const crossPlatformZipBytes = await writeTestZipBytes({
      'Vault/sub/a:b.md': '# Colon',
      'Vault/sub/note.': '# Trailing dot',
      'Vault/CON.md': '# Reserved',
      'Vault/sub/bad\x01name.md': '# Control',
    })
    const browserVaultImportPlan = await planPapelizBrowserVaultImportFromZip('cross-platform.zip', crossPlatformZipBytes)
    expect(browserVaultImportPlan.browserVaultImportFiles.map((importFile) => importFile.importFileRelativePath)).toEqual([
      'sub/a-b.md',
      'sub/note',
      'CON_.md',
      'sub/bad-name.md',
    ])

    const controlFolderOnlyZipBytes = await writeTestZipBytes({
      'papeliz-encrypted-files/pzentry_aaaaaaaaaaaaaaaaaaaaaaaaaa.papeliz-encrypted': 'ciphertext',
    })
    const controlFolderOnlyPlan = await planPapelizBrowserVaultImportFromZip('encrypted-only.zip', controlFolderOnlyZipBytes)
    expect(controlFolderOnlyPlan.browserVaultImportFiles).toEqual([])
    expect(controlFolderOnlyPlan.skippedImportFileCount).toBe(1)

    const gitOnlyZipBytes = await writeTestZipBytes({ '.git/HEAD': 'ref: refs/heads/main' })
    const gitOnlyPlan = await planPapelizBrowserVaultImportFromZip('git-only.zip', gitOnlyZipBytes)
    expect(gitOnlyPlan.browserVaultImportFiles).toEqual([])
    expect(gitOnlyPlan.skippedImportFileCount).toBe(1)
  })
})

describe('backing up a browser vault', () => {
  it('names the backup after the vault and the time', () => {
    expect(buildPapelizBrowserVaultBackupFileName('Field Notes', new Date(2026, 9, 30, 14, 41))).toBe('Field Notes 2026-10-30 1441.zip')
  })

  it('zips every file, hidden ones and empty folders too, and imports back as it was', async () => {
    const { browserVaultEnvironment, fakeOriginPrivateFileSystemRoot } = createPapelizFakeBrowserVaultEnvironment()
    const fieldNotesRecord = await createPapelizBrowserVault('Field Notes', browserVaultEnvironment)
    const fieldNotesFolder = await getPapelizFakeBrowserVaultFolder(fakeOriginPrivateFileSystemRoot, fieldNotesRecord.papelizVaultId)
    await addPapelizFakeVaultFiles(fieldNotesFolder, {
      'Inbox.md': '# Inbox',
      'Ideas/Plan.md': '# Plan',
      'attachments/sketch.png': 'png bytes',
      '.papeliz/file-list-order.json': '{}',
      '.trash/Old.md': '# Old',
      'Empty folder/': '',
    })
    const backupZipBlob = await createPapelizBrowserVaultBackupZipBlob(fieldNotesRecord, new Date(2026, 9, 30, 14, 41), browserVaultEnvironment)
    const backupImportPlan = await planPapelizBrowserVaultImportFromZip('Field Notes 2026-10-30 1441.zip', new Uint8Array(await backupZipBlob.arrayBuffer()))
    expect(backupImportPlan.suggestedBrowserVaultName).toBe('Field Notes')
    const restoredRecord = await importPapelizBrowserVault('Field Notes 2', backupImportPlan, {}, browserVaultEnvironment)
    const restoredFolder = await getPapelizFakeBrowserVaultFolder(fakeOriginPrivateFileSystemRoot, restoredRecord.papelizVaultId)
    const restoredContents = await readPapelizFakeVaultFolder(restoredFolder)
    const { ['.papeliz/browser-vault.json']: restoredSettingsFile, ...restoredVaultFiles } = restoredContents
    const { ['.papeliz/browser-vault.json']: _originalSettingsFile, ...originalVaultFiles } = await readPapelizFakeVaultFolder(fieldNotesFolder)
    expect(restoredVaultFiles).toEqual(originalVaultFiles)
    expect(JSON.parse(restoredSettingsFile ?? '')).toMatchObject({ papelizBrowserVaultName: 'Field Notes 2' })
  })

  it('starts the reminder over once a backup is handed over', async () => {
    const { browserVaultEnvironment, fakeClock } = createPapelizFakeBrowserVaultEnvironment()
    const fieldNotesRecord = await createPapelizBrowserVault('Field Notes', browserVaultEnvironment)
    await notePapelizBrowserVaultChangedSinceBackup(fieldNotesRecord.papelizVaultId, browserVaultEnvironment)
    fakeClock.fakeCurrentTime += 3_600_000
    await notePapelizBrowserVaultBackedUp(fieldNotesRecord.papelizVaultId, browserVaultEnvironment)
    expect(await readPapelizBrowserVaultRecord(fieldNotesRecord.papelizVaultId, browserVaultEnvironment)).toMatchObject({
      papelizBrowserVaultLastBackupAt: fakeClock.fakeCurrentTime,
      papelizBrowserVaultFirstChangeSinceBackupAt: null,
      papelizBrowserVaultBackupReminderShownAt: null,
    })
  })
})
