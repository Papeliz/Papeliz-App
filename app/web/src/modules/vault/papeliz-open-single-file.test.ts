import { afterEach, describe, expect, it, vi } from 'vitest'
import type { PapelizDesktopFileSystem, PapelizDesktopPlatform, PapelizDesktopSingleFilePickAnswer } from '../desktop/papeliz-desktop-platform-contract'
import { usePapelizDesktopPlatformStore } from '../desktop/papeliz-desktop-platform-store'
import { pickPapelizSingleFile, reopenPapelizRecentSingleFile } from './papeliz-open-single-file'
import { papelizVaultTextFileOpenByteLimit } from './papeliz-vault-text-files'

vi.mock('../browser-database/papeliz-browser-database', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../browser-database/papeliz-browser-database')>()),
  isPapelizBrowserDatabaseAvailable: () => false,
}))

function createSpyDesktopFileSystem(): PapelizDesktopFileSystem {
  return {
    listDesktopFolderEntries: vi.fn(async () => []),
    readDesktopEntry: vi.fn(async () => null),
    readDesktopFileText: vi.fn(async () => ''),
    readDesktopFileBytes: vi.fn(async () => new Uint8Array()),
    writeDesktopFileText: vi.fn(async () => undefined),
    writeDesktopFileBytes: vi.fn(async () => undefined),
    makeDesktopFolder: vi.fn(async () => undefined),
    renameDesktopEntry: vi.fn(async () => undefined),
    copyDesktopEntry: vi.fn(async () => undefined),
    removeDesktopEntry: vi.fn(async () => undefined),
    joinDesktopPath: (desktopFolderPath, ...desktopPathNames) => [desktopFolderPath, ...desktopPathNames].join('\\'),
  }
}

afterEach(() => {
  usePapelizDesktopPlatformStore.setState({ papelizDesktopPlatform: null })
})

describe('desktop single-file read-only opening', () => {
  it('reads picked and reopened desktop single files through dedicated read-only IPC methods without calling writable fs methods', async () => {
    const meetingNotesPath = 'C:\\Users\\Ada\\Desktop\\Meeting.md'
    const spyDesktopFileSystem = createSpyDesktopFileSystem()
    const readDesktopSingleFileEntry = vi.fn(async () => ({
      desktopEntryName: 'Meeting.md',
      isDesktopEntryFolder: false,
      desktopFileByteCount: 16,
      desktopEntryModifiedAt: 1_700_000_000_000,
    }))
    const readDesktopSingleFileText = vi.fn(async () => '# Meeting Notes\n')
    const pickDesktopSingleFile = vi.fn(
      async (): Promise<PapelizDesktopSingleFilePickAnswer> => ({
        desktopSingleFilePickAnswer: 'picked',
        pickedDesktopSingleFilePath: meetingNotesPath,
      }),
    )
    usePapelizDesktopPlatformStore.setState({
      papelizDesktopPlatform: {
        desktopFileSystem: spyDesktopFileSystem,
        pickDesktopSingleFile,
        readDesktopSingleFileEntry,
        readDesktopSingleFileText,
      } as unknown as PapelizDesktopPlatform,
    })

    const pickResult = await pickPapelizSingleFile()
    expect('singleFilePickOutcome' in pickResult && pickResult.singleFilePickOutcome === 'picked').toBe(true)
    if (!('singleFilePickOutcome' in pickResult)) throw new Error('Expected picked single file')
    expect(await pickResult.pickedSingleFile.singleFileSource.readSingleFileText()).toBe('# Meeting Notes\n')
    expect(readDesktopSingleFileEntry).toHaveBeenCalledWith(meetingNotesPath)
    expect(readDesktopSingleFileText).toHaveBeenCalledWith(meetingNotesPath)
    expect(spyDesktopFileSystem.readDesktopEntry).not.toHaveBeenCalled()
    expect(spyDesktopFileSystem.readDesktopFileText).not.toHaveBeenCalled()

    const reopenResult = await reopenPapelizRecentSingleFile({
      papelizSingleFileId: 'single-1',
      recentSingleFileKind: 'desktop-file-path',
      desktopSingleFilePath: meetingNotesPath,
      singleFileName: 'Meeting.md',
      singleFileLastOpenedAt: 1_700_000_000_000,
    })
    expect('singleFilePickOutcome' in reopenResult && reopenResult.singleFilePickOutcome === 'picked').toBe(true)
    expect(spyDesktopFileSystem.readDesktopEntry).not.toHaveBeenCalled()
    expect(spyDesktopFileSystem.readDesktopFileText).not.toHaveBeenCalled()
  })

  it('refuses unsupported file extensions reported by the native desktop picker', async () => {
    const spyDesktopFileSystem = createSpyDesktopFileSystem()
    usePapelizDesktopPlatformStore.setState({
      papelizDesktopPlatform: {
        desktopFileSystem: spyDesktopFileSystem,
        pickDesktopSingleFile: async (): Promise<PapelizDesktopSingleFilePickAnswer> => ({
          desktopSingleFilePickAnswer: 'unsupported-file-type',
          refusedDesktopSingleFilePath: 'C:\\Users\\Ada\\Downloads\\script.ps1',
        }),
      } as unknown as PapelizDesktopPlatform,
    })

    expect(await pickPapelizSingleFile()).toEqual({
      openVaultOutcome: 'failed',
      openVaultFailureMessage: 'Couldn’t open “script.ps1”. Papeliz opens .md, .markdown and .txt files on their own.',
    })
  })

  it('rejects oversized single files before calling readDesktopSingleFileText', async () => {
    const spyDesktopFileSystem = createSpyDesktopFileSystem()
    const readDesktopSingleFileText = vi.fn(async () => '')
    usePapelizDesktopPlatformStore.setState({
      papelizDesktopPlatform: {
        desktopFileSystem: spyDesktopFileSystem,
        pickDesktopSingleFile: async (): Promise<PapelizDesktopSingleFilePickAnswer> => ({
          desktopSingleFilePickAnswer: 'picked',
          pickedDesktopSingleFilePath: 'C:\\Users\\Ada\\Desktop\\Huge.txt',
        }),
        readDesktopSingleFileEntry: async () => ({
          desktopEntryName: 'Huge.txt',
          isDesktopEntryFolder: false,
          desktopFileByteCount: papelizVaultTextFileOpenByteLimit + 1,
          desktopEntryModifiedAt: 1_700_000_000_000,
        }),
        readDesktopSingleFileText,
      } as unknown as PapelizDesktopPlatform,
    })

    const pickResult = await pickPapelizSingleFile()
    expect(pickResult).toMatchObject({ openVaultOutcome: 'failed' })
    expect(readDesktopSingleFileText).not.toHaveBeenCalled()
  })

  it('falls back to desktopFileSystem when optional read-only single-file methods are omitted in stand-in platforms', async () => {
    const meetingNotesPath = 'C:\\Users\\Ada\\Desktop\\Fallback.md'
    const spyDesktopFileSystem = createSpyDesktopFileSystem()
    vi.mocked(spyDesktopFileSystem.readDesktopEntry).mockResolvedValue({
      desktopEntryName: 'Fallback.md',
      isDesktopEntryFolder: false,
      desktopFileByteCount: 11,
      desktopEntryModifiedAt: 1_700_000_000_000,
    })
    vi.mocked(spyDesktopFileSystem.readDesktopFileText).mockResolvedValue('# Fallback\n')
    usePapelizDesktopPlatformStore.setState({
      papelizDesktopPlatform: {
        desktopFileSystem: spyDesktopFileSystem,
        pickDesktopSingleFile: async (): Promise<PapelizDesktopSingleFilePickAnswer> => ({
          desktopSingleFilePickAnswer: 'picked',
          pickedDesktopSingleFilePath: meetingNotesPath,
        }),
      } as unknown as PapelizDesktopPlatform,
    })

    const pickResult = await pickPapelizSingleFile()
    expect('singleFilePickOutcome' in pickResult && pickResult.singleFilePickOutcome === 'picked').toBe(true)
    expect(spyDesktopFileSystem.readDesktopEntry).toHaveBeenCalledWith(meetingNotesPath)
    expect(spyDesktopFileSystem.readDesktopFileText).toHaveBeenCalledWith(meetingNotesPath)
  })
})
