import { describe, expect, it } from 'vitest'
import { writePapelizExportZipFile } from '../export-zip/papeliz-export-zip-file-writer'
import { createPngPictureWithMetadata, createPngPictureWithoutMetadata } from '../template-gallery/papeliz-template-gallery-fixtures.test-support'
import { createPapelizDesktopFolderVaultAdapter } from './papeliz-desktop-folder-vault-adapter'
import { createPapelizFakeDesktopFileSystem } from './papeliz-fake-desktop-file-system.test-support'
import { createPapelizFakeVaultFolder, readPapelizFakeVaultFolder } from './papeliz-fake-file-system-access.test-support'
import { PapelizInMemoryVaultAdapter } from './papeliz-in-memory-vault-adapter'
import {
  makePapelizImportVaultFolderName,
  papelizVaultFolderImportMostFileCount,
  planPapelizVaultFolderImport,
  planPapelizVaultFolderImportFromFiles,
  planPapelizVaultFolderImportFromZip,
  writePapelizVaultImportFiles,
  writePapelizVaultImportFilesThroughFolderWriter,
  type PapelizVaultImportFile,
} from './papeliz-vault-folder-import'

// A file as the browser's picker gives it: a picked folder's files carry their path from the folder.
function createPickedFile(pickedFileContents: string | Uint8Array, pickedFileName: string, pickedFileRelativePath = ''): File {
  const pickedFile = new File([pickedFileContents as BlobPart], pickedFileName)
  Object.defineProperty(pickedFile, 'webkitRelativePath', { value: pickedFileRelativePath })
  return pickedFile
}

function createImportFile(importFileRelativePath: string, importFileText = ''): PapelizVaultImportFile {
  return { importFileRelativePath, isImportFileFolder: false, importFileByteCount: importFileText.length, readImportFileBytes: async () => new TextEncoder().encode(importFileText) }
}

describe('importing into a new vault folder', () => {
  it('names the folder after what was imported, as a vault folder can be named', () => {
    expect(makePapelizImportVaultFolderName('Field Notes')).toBe('Field Notes')
    expect(makePapelizImportVaultFolderName('.hidden: notes?. ')).toBe('hidden notes')
    expect(makePapelizImportVaultFolderName('...')).toBe('Imported Files')
    expect(makePapelizImportVaultFolderName('a'.repeat(150))).toHaveLength(100)
    expect(makePapelizImportVaultFolderName('CON')).toBe('CON_')
    expect(makePapelizImportVaultFolderName('nul.txt')).toBe('nul_.txt')
    expect(makePapelizImportVaultFolderName('bad\x7fname')).toBe('bad name')
  })

  it('brings loose files in under “Imported Files”, and a picked folder under its own name', () => {
    const looseFilesPlan = planPapelizVaultFolderImportFromFiles([createPickedFile('# One', 'One.md'), createPickedFile('two', 'Two.txt')])
    expect(looseFilesPlan.suggestedVaultFolderName).toBe('Imported Files')
    expect(looseFilesPlan.vaultFolderImportFiles.map((importFile) => importFile.importFileRelativePath)).toEqual(['One.md', 'Two.txt'])

    const pickedFolderPlan = planPapelizVaultFolderImportFromFiles([
      createPickedFile('# Start', 'Start.md', 'Field Notes/Start.md'),
      createPickedFile('# Beans', 'Beans.md', 'Field Notes/Crops/Beans.md'),
      createPickedFile('[core]', 'config', 'Field Notes/.git/config'),
      createPickedFile('{}', 'file-list-order.json', 'Field Notes/.papeliz/file-list-order.json'),
      createPickedFile('# Old', 'Old.md', 'Field Notes/.trash/Old.md'),
      createPickedFile('', '.DS_Store', 'Field Notes/.DS_Store'),
      createPickedFile('*.log', '.gitignore', 'Field Notes/.gitignore'),
    ])
    expect(pickedFolderPlan).toMatchObject({ suggestedVaultFolderName: 'Field Notes', skippedImportFileCount: 4, importFileCount: 3 })
    expect(pickedFolderPlan.vaultFolderImportFiles.map((importFile) => importFile.importFileRelativePath)).toEqual(['Start.md', 'Crops/Beans.md', '.gitignore'])
  })

  it('brings a zip in under its name without “.zip”, taking what is inside its one top folder', async () => {
    const zipFileBlob = await writePapelizExportZipFile(
      [
        { zipEntryPath: 'Field Notes/Start.md', zipEntryBytes: new TextEncoder().encode('# Start') },
        { zipEntryPath: 'Field Notes/Crops/Beans.md', zipEntryBytes: new TextEncoder().encode('# Beans') },
        { zipEntryPath: '__MACOSX/Field Notes/._Start.md', zipEntryBytes: new Uint8Array([0]) },
      ],
      { zipEntryModifiedDate: new Date(2026, 10, 2) },
    )
    const zipPlan = planPapelizVaultFolderImportFromZip('Garden Backup.zip', new Uint8Array(await zipFileBlob.arrayBuffer()))
    expect(zipPlan.suggestedVaultFolderName).toBe('Garden Backup')
    expect(zipPlan.vaultFolderImportFiles.map((importFile) => importFile.importFileRelativePath)).toEqual(['Start.md', 'Crops/Beans.md'])
    expect(zipPlan.skippedImportFileCount).toBe(1)
  })

  it('strips a picture’s metadata as it is read, and keeps one that doesn’t read as its type', async () => {
    const picturePlan = planPapelizVaultFolderImport('Pictures', [
      { ...createImportFile('beds.png'), readImportFileBytes: async () => createPngPictureWithMetadata() },
      createImportFile('not-really.png', 'just text'),
    ])
    const [strippedPicture, notAPicture] = picturePlan.vaultFolderImportFiles
    expect(await strippedPicture?.readImportFileBytes()).toEqual(createPngPictureWithoutMetadata())
    expect(new TextDecoder().decode(await notAPicture?.readImportFileBytes())).toBe('just text')
  })

  it('refuses more than 20,000 files, or more than 2 GB', () => {
    const manyImportFiles = Array.from({ length: papelizVaultFolderImportMostFileCount + 1 }, (_unused, importFileIndex) => createImportFile(`${importFileIndex}.md`))
    expect(() => planPapelizVaultFolderImport('Many', manyImportFiles)).toThrow('Too Many Files')
    expect(() => planPapelizVaultFolderImport('Large', [{ ...createImportFile('big.bin'), importFileByteCount: 3 * 1024 * 1024 * 1024 }])).toThrow('Import Too Large')
  })

  it('imports into the sample vault: a new folder under the next free name, notes and text listed, the rest kept, nothing else changed', async () => {
    const inMemoryVaultAdapter = new PapelizInMemoryVaultAdapter([
      { vaultNoteRelativePath: 'Inbox.md', vaultNoteText: '# Inbox' },
      { vaultNoteRelativePath: 'Imported Files/Old.md', vaultNoteText: '# Old' },
    ])
    const importedVaultFolderName = await inMemoryVaultAdapter.importVaultFilesIntoNewFolder('imported files', [
      createImportFile('One.md', '# One'),
      createImportFile('one.md', '# one again'),
      createImportFile('notes.txt', 'plain'),
      { ...createImportFile('beds.png'), readImportFileBytes: async () => createPngPictureWithoutMetadata() },
    ])
    expect(importedVaultFolderName).toBe('imported files 2')
    const listedVaultTreeEntries = await inMemoryVaultAdapter.listVaultTreeEntries()
    expect(listedVaultTreeEntries.map((vaultTreeEntry) => `${vaultTreeEntry.vaultEntryKind}:${vaultTreeEntry.vaultEntryRelativePath}`).sort()).toEqual([
      'folder:Imported Files',
      'folder:imported files 2',
      'note:Imported Files/Old.md',
      'note:Inbox.md',
      'note:imported files 2/One.md',
      'note:imported files 2/one 2.md',
      'text-file:imported files 2/notes.txt',
    ])
    expect(inMemoryVaultAdapter.readVaultAttachmentFile('imported files 2/beds.png')).not.toBeNull()
    expect(await inMemoryVaultAdapter.readVaultNoteText('Inbox.md')).toBe('# Inbox')
    await inMemoryVaultAdapter.renameVaultEntry('imported files 2', 'Garden')
    expect(await inMemoryVaultAdapter.readVaultNoteText('Garden/One.md')).toBe('# One')
  })

  it('sanitizes illegal Windows path segments upfront and still excludes spoofed hidden folders', () => {
    const sanitizedPlan = planPapelizVaultFolderImport('Cross Platform', [
      createImportFile('sub/a:b.md', '# Colon'),
      createImportFile('sub/note.', '# Trailing dot'),
      createImportFile('CON.md', '# Reserved'),
      createImportFile('nul.txt', '# Reserved text'),
      createImportFile('sub/bad\x01name.md', '# Control char'),
      createImportFile('sub /spaced.md ', '# Spaces'),
      createImportFile('../escape.md', '# Traversal'),
      createImportFile('.git./config', '# Spoofed git'),
      createImportFile('.papeliz./vault-name.json', '# Spoofed settings'),
      createImportFile('.DS_Store.', '# Spoofed leftover'),
    ])
    expect(sanitizedPlan.vaultFolderImportFiles.map((importFile) => importFile.importFileRelativePath)).toEqual([
      'sub/a-b.md',
      'sub/note',
      'CON_.md',
      'nul_.txt',
      'sub/bad-name.md',
      'sub/spaced.md',
    ])
    expect(sanitizedPlan.skippedImportFileCount).toBe(4)
  })

  it('disambiguates case-folded file-vs-folder collisions cleanly in both arrival orders', async () => {
    const folderThenFileRoot = await createPapelizFakeVaultFolder('FolderFirst', {})
    await writePapelizVaultImportFiles(
      folderThenFileRoot.asFileSystemDirectoryHandle(),
      [createImportFile('Notes/a.md', '# A'), createImportFile('notes', 'plain file')],
      {},
      async (fileHandle, fileContents) => {
        const writableStream = await fileHandle.createWritable()
        await writableStream.write(fileContents)
        await writableStream.close()
      },
    )
    expect(await readPapelizFakeVaultFolder(folderThenFileRoot)).toEqual({
      'Notes/': '',
      'Notes/a.md': '# A',
      'notes 2': 'plain file',
    })

    const fileThenFolderRoot = await createPapelizFakeVaultFolder('FileFirst', {})
    await writePapelizVaultImportFiles(
      fileThenFolderRoot.asFileSystemDirectoryHandle(),
      [
        createImportFile('notes', 'plain file'),
        createImportFile('Notes/a.md', '# A'),
        createImportFile('NOTES/b.md', '# B'),
        createImportFile('Notes 2/c.md', '# C'),
        createImportFile('Sub/item', 'nested file'),
        createImportFile('sub/Item/leaf.md', '# Leaf'),
      ],
      {},
      async (fileHandle, fileContents) => {
        const writableStream = await fileHandle.createWritable()
        await writableStream.write(fileContents)
        await writableStream.close()
      },
    )
    expect(await readPapelizFakeVaultFolder(fileThenFolderRoot)).toEqual({
      notes: 'plain file',
      'Notes 2/': '',
      'Notes 2/a.md': '# A',
      'Notes 2/b.md': '# B',
      'Notes 2 2/': '',
      'Notes 2 2/c.md': '# C',
      'Sub/': '',
      'Sub/item': 'nested file',
      'Sub/Item 2/': '',
      'Sub/Item 2/leaf.md': '# Leaf',
    })

    // Direct calls to the writer helper also track folders and files together without throwing on collisions.
    const createdPaths: string[] = []
    await writePapelizVaultImportFilesThroughFolderWriter(
      '',
      [createImportFile('Report/summary.md', '# Summary'), createImportFile('REPORT', 'raw')],
      {},
      {
        makeVaultImportSubfolder: async (parentPath, subfolderName) => {
          const nextFolderPath = parentPath === '' ? subfolderName : `${parentPath}/${subfolderName}`
          createdPaths.push(`dir:${nextFolderPath}`)
          return nextFolderPath
        },
        writeVaultImportFile: async (folderPath, fileName) => {
          createdPaths.push(`file:${folderPath === '' ? fileName : `${folderPath}/${fileName}`}`)
        },
      },
    )
    expect(createdPaths).toEqual(['dir:Report', 'file:Report/summary.md', 'file:REPORT 2'])
  })

  it('imports a cross-platform zip with collisions and illegal Windows segment characters into a desktop folder vault without failing mid-write', async () => {
    const crossPlatformZipBlob = await writePapelizExportZipFile(
      [
        { zipEntryPath: 'Archive/Notes/a.md', zipEntryBytes: new TextEncoder().encode('# A') },
        { zipEntryPath: 'Archive/notes', zipEntryBytes: new TextEncoder().encode('file beside folder') },
        { zipEntryPath: 'Archive/sub/a:b.md', zipEntryBytes: new TextEncoder().encode('# Colon') },
        { zipEntryPath: 'Archive/sub/note.', zipEntryBytes: new TextEncoder().encode('# Trailing dot') },
        { zipEntryPath: 'Archive/CON.md', zipEntryBytes: new TextEncoder().encode('# Reserved') },
        { zipEntryPath: 'Archive/sub/bad\x01name.md', zipEntryBytes: new TextEncoder().encode('# Control') },
      ],
      { zipEntryModifiedDate: new Date(2026, 10, 2) },
    )
    const zipImportPlan = planPapelizVaultFolderImportFromZip('CON.zip', new Uint8Array(await crossPlatformZipBlob.arrayBuffer()))
    expect(zipImportPlan.suggestedVaultFolderName).toBe('CON_')
    const desktopVaultFolderPath = 'C:\\Users\\Ada\\Field Notes'
    const fakeDesktopFileSystem = createPapelizFakeDesktopFileSystem(desktopVaultFolderPath, { 'Inbox.md': '# Inbox' })
    const desktopFolderVaultAdapter = createPapelizDesktopFolderVaultAdapter(desktopVaultFolderPath, fakeDesktopFileSystem)
    const importedVaultFolderName = await desktopFolderVaultAdapter.importVaultFilesIntoNewFolder(
      zipImportPlan.suggestedVaultFolderName,
      zipImportPlan.vaultFolderImportFiles,
    )
    expect(importedVaultFolderName).toBe('CON_')
    expect(fakeDesktopFileSystem.readFakeDesktopFolder(desktopVaultFolderPath)).toEqual({
      'Inbox.md': '# Inbox',
      'CON_/': '',
      'CON_/Notes/': '',
      'CON_/Notes/a.md': '# A',
      'CON_/notes 2': 'file beside folder',
      'CON_/sub/': '',
      'CON_/sub/a-b.md': '# Colon',
      'CON_/sub/note': '# Trailing dot',
      'CON_/CON_.md': '# Reserved',
      'CON_/sub/bad-name.md': '# Control',
    })
  })
})
