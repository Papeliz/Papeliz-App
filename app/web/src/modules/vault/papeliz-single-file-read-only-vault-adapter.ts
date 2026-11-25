import { PapelizVaultOperationError, type PapelizVaultAdapter, type PapelizVaultKind, type PapelizVaultTreeEntry } from './papeliz-vault-adapter'
import { isVaultNoteFileName, papelizVaultNoteFileExtension } from './papeliz-vault-relative-paths'

// One .md, .markdown or .txt file opened on its own: a vault of that one note, read only. It is read and
// shown, never written: every change fails with "Read Only File", until the file is added to a vault.
// A .md or .markdown file is a note (MD View and MD Code); a .txt file is a text file (MD Code only). A
// .markdown file is held under the note name ending in .md, so the app treats it as the note it is; what
// people see is always the file's own name (singleFileName).

// The file opened, from wherever it came: a file handle in a browser, a path in Papeliz for Windows.
export interface PapelizSingleFileSource {
  // Its name on disk, as people see it: "meeting-notes.md".
  singleFileName: string
  // Where it is, for people: its whole path in Papeliz for Windows; null in a browser, which doesn't say.
  singleFileWholePath: string | null
  // Its text, read again each time it's asked for, so a change made in another app shows.
  readSingleFileText(): Promise<string>
  // A browser's file handle, when the browser gave one: Edit It Where It Is finds the file's folder from it.
  singleFileHandle?: FileSystemFileHandle
}

// File extensions that open on their own, lower case, with their dot.
export const papelizSingleFileExtensions = ['.md', '.markdown', '.txt'] as const

export function isPapelizSingleFileName(singleFileName: string): boolean {
  const lowerCaseSingleFileName = singleFileName.toLowerCase()
  return papelizSingleFileExtensions.some((singleFileExtension) => lowerCaseSingleFileName.endsWith(singleFileExtension) && lowerCaseSingleFileName.length > singleFileExtension.length)
}

// The note name the workspace knows the file by: its own name, except a .markdown file's, which ends in .md.
export function readPapelizSingleFileVaultNoteRelativePath(singleFileName: string): string {
  return singleFileName.toLowerCase().endsWith('.markdown') ? `${singleFileName.slice(0, -'.markdown'.length)}${papelizVaultNoteFileExtension}` : singleFileName
}

const papelizReadOnlyFileFailureCode = 'Read Only File'

export class PapelizSingleFileReadOnlyVaultAdapter implements PapelizVaultAdapter {
  readonly papelizVaultKind: PapelizVaultKind = 'single-file-read-only'
  readonly singleFileSource: PapelizSingleFileSource
  readonly singleFileVaultNoteRelativePath: string
  // Papeliz's own settings for this window (the open tab, say), kept in memory: nothing is written beside the file.
  private readonly papelizVaultSettingsFileTextsByName = new Map<string, string>()

  constructor(singleFileSource: PapelizSingleFileSource) {
    this.singleFileSource = singleFileSource
    this.singleFileVaultNoteRelativePath = readPapelizSingleFileVaultNoteRelativePath(singleFileSource.singleFileName)
  }

  async listVaultTreeEntries(): Promise<PapelizVaultTreeEntry[]> {
    return [{ vaultEntryRelativePath: this.singleFileVaultNoteRelativePath, vaultEntryKind: isVaultNoteFileName(this.singleFileVaultNoteRelativePath) ? 'note' : 'text-file' }]
  }

  async readVaultNoteText(vaultNoteRelativePath: string): Promise<string> {
    if (vaultNoteRelativePath !== this.singleFileVaultNoteRelativePath) throw new PapelizVaultOperationError('Not In Vault')
    return this.singleFileSource.readSingleFileText()
  }

  async writeVaultNoteText(): Promise<void> {
    throw new PapelizVaultOperationError(papelizReadOnlyFileFailureCode)
  }

  async createVaultNote(): Promise<void> {
    throw new PapelizVaultOperationError(papelizReadOnlyFileFailureCode)
  }

  async createVaultFolder(): Promise<void> {
    throw new PapelizVaultOperationError(papelizReadOnlyFileFailureCode)
  }

  async createVaultAttachmentFile(): Promise<void> {
    throw new PapelizVaultOperationError(papelizReadOnlyFileFailureCode)
  }

  async listVaultAttachmentFileRelativePaths(): Promise<string[]> {
    return []
  }

  async readVaultAttachmentFileBlob(): Promise<Blob> {
    throw new PapelizVaultOperationError('Not In Vault')
  }

  async renameVaultEntry(): Promise<void> {
    throw new PapelizVaultOperationError(papelizReadOnlyFileFailureCode)
  }

  async copyVaultEntry(): Promise<void> {
    throw new PapelizVaultOperationError(papelizReadOnlyFileFailureCode)
  }

  async importVaultFilesIntoNewFolder(): Promise<string> {
    throw new PapelizVaultOperationError(papelizReadOnlyFileFailureCode)
  }

  async moveVaultEntryToTrash(): Promise<string> {
    throw new PapelizVaultOperationError(papelizReadOnlyFileFailureCode)
  }

  async restoreVaultEntryFromTrash(): Promise<void> {
    throw new PapelizVaultOperationError(papelizReadOnlyFileFailureCode)
  }

  async readPapelizVaultSettingsFile(papelizVaultSettingsFileName: string): Promise<string | null> {
    return this.papelizVaultSettingsFileTextsByName.get(papelizVaultSettingsFileName) ?? null
  }

  async writePapelizVaultSettingsFile(papelizVaultSettingsFileName: string, papelizVaultSettingsFileText: string): Promise<void> {
    this.papelizVaultSettingsFileTextsByName.set(papelizVaultSettingsFileName, papelizVaultSettingsFileText)
  }
}

export function isPapelizSingleFileReadOnlyVaultAdapter(papelizVaultAdapter: PapelizVaultAdapter): papelizVaultAdapter is PapelizSingleFileReadOnlyVaultAdapter {
  return papelizVaultAdapter instanceof PapelizSingleFileReadOnlyVaultAdapter
}
