import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { PapelizSyncNoteVersionReading } from './papeliz-sync-engine-contract'
import {
  countPapelizSyncDeletableOldNoteVersions,
  PapelizSyncNoteOldVersionRow,
} from './papeliz-sync-note-old-versions-dialog'

// Note Version History rows: deletion-marker rows render no Delete button and show a non-interactive
// Deleted state label, while regular old-version rows keep Look, Restore, and Delete actions.

const testClockTime = new Date(2026, 10, 28, 15, 0).getTime()

function renderNoteVersionRow(noteVersion: PapelizSyncNoteVersionReading, noteVersionIndex: number): string {
  return renderToStaticMarkup(
    createElement(PapelizSyncNoteOldVersionRow, {
      noteVersion,
      noteVersionIndex,
      syncClockTime: testClockTime,
      isNoteVersionActionRunning: false,
      restoringVaultVersionId: null,
      restoredVaultVersionId: null,
      shownNoteVersionText: null,
      onShowNoteVersionText: () => undefined,
      onRestoreNoteVersion: () => undefined,
      onRequestDeleteNoteVersion: () => undefined,
    }),
  )
}

describe('Note Version History deletion-marker rows', () => {
  const currentNoteVersion: PapelizSyncNoteVersionReading = {
    papelizSyncVaultVersionId: 'ver-3',
    syncNoteVersionSavedAt: testClockTime - 10 * 60_000,
    syncNoteVersionDeviceName: 'Home Laptop',
    isSyncNoteVersionFromThisDevice: true,
    syncNoteVersionStoredByteLength: 2048,
    isSyncNoteDeletedInVersion: false,
  }
  const deletedNoteVersion: PapelizSyncNoteVersionReading = {
    papelizSyncVaultVersionId: 'ver-2',
    syncNoteVersionSavedAt: testClockTime - 30 * 60_000,
    syncNoteVersionDeviceName: 'Phone',
    isSyncNoteVersionFromThisDevice: false,
    syncNoteVersionStoredByteLength: 0,
    isSyncNoteDeletedInVersion: true,
  }
  const regularOldNoteVersion: PapelizSyncNoteVersionReading = {
    papelizSyncVaultVersionId: 'ver-1',
    syncNoteVersionSavedAt: testClockTime - 60 * 60_000,
    syncNoteVersionDeviceName: 'Phone',
    isSyncNoteVersionFromThisDevice: false,
    syncNoteVersionStoredByteLength: 1024,
    isSyncNoteDeletedInVersion: false,
  }

  it('hides the Delete button on deletion-marker rows and shows a non-interactive Deleted state label', () => {
    const deletionRowMarkup = renderNoteVersionRow(deletedNoteVersion, 1)
    expect(deletionRowMarkup).not.toContain('<button')
    expect(deletionRowMarkup).not.toContain('>Delete<')
    expect(deletionRowMarkup).not.toContain('>Restore<')
    expect(deletionRowMarkup).not.toContain('>Look<')
    expect(deletionRowMarkup).toMatch(/<span[^>]*>Deleted<\/span>/)
    expect(deletionRowMarkup).toContain('Deleted · 0 B')
  })

  it('keeps Look, Restore, and Delete buttons on regular old-version rows and Look only on the current row', () => {
    const oldRowMarkup = renderNoteVersionRow(regularOldNoteVersion, 2)
    expect(oldRowMarkup).toContain('>Look</button>')
    expect(oldRowMarkup).toContain('>Restore</button>')
    expect(oldRowMarkup).toContain('>Delete</button>')

    const currentRowMarkup = renderNoteVersionRow(currentNoteVersion, 0)
    expect(currentRowMarkup).toContain('>Current</span>')
    expect(currentRowMarkup).toContain('>Look</button>')
    expect(currentRowMarkup).not.toContain('>Restore</button>')
    expect(currentRowMarkup).not.toContain('>Delete</button>')
  })

  it('excludes deletion-marker rows and the current version from the deletable old version count', () => {
    expect(countPapelizSyncDeletableOldNoteVersions([currentNoteVersion, deletedNoteVersion])).toBe(0)
    expect(countPapelizSyncDeletableOldNoteVersions([currentNoteVersion, deletedNoteVersion, regularOldNoteVersion])).toBe(1)
    expect(countPapelizSyncDeletableOldNoteVersions([currentNoteVersion])).toBe(0)
  })
})
