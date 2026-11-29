import { EditorState } from '@codemirror/state'
import type { EditorView } from '@codemirror/view'
import { describe, expect, it } from 'vitest'
import {
  clearPapelizEditorViewSessionIdentity,
  isPapelizEditorViewMatchingSessionIdentity,
  readPapelizEditorViewSessionIdentity,
  setPapelizEditorViewSessionIdentity,
} from './papeliz-note-editor-session-identity'
import { clearPapelizNoteEditorSessionStates, evictPapelizNoteEditorSessionStates, type PapelizNoteEditorSessionCache } from './papeliz-note-editor'

describe('editor session cache eviction and identity guards', () => {
  it('evicts closed or trashed session states and clears all states on vault close or encryption change', () => {
    const fakeSessionCache = {
      editorStatesByLoadedNoteSessionId: new Map<number, EditorState>([
        [1, EditorState.create({ doc: 'Open note secret' })],
        [2, EditorState.create({ doc: 'Closed note secret' })],
        [3, EditorState.create({ doc: 'Trashed note secret' })],
      ]),
    } as unknown as PapelizNoteEditorSessionCache

    evictPapelizNoteEditorSessionStates(fakeSessionCache, new Set([1]))
    expect([...fakeSessionCache.editorStatesByLoadedNoteSessionId.keys()]).toEqual([1])

    clearPapelizNoteEditorSessionStates(fakeSessionCache)
    expect(fakeSessionCache.editorStatesByLoadedNoteSessionId.size).toBe(0)
  })

  it('rejects stale editor dispatches after note switch, vault switch, or unmount', () => {
    const fakeEditorView = {} as EditorView
    expect(readPapelizEditorViewSessionIdentity(fakeEditorView)).toBeNull()
    expect(isPapelizEditorViewMatchingSessionIdentity(fakeEditorView, null)).toBe(true)

    const initialIdentity = { loadedNoteSessionId: 10, papelizVaultId: 'vault-a' }
    setPapelizEditorViewSessionIdentity(fakeEditorView, initialIdentity)
    expect(isPapelizEditorViewMatchingSessionIdentity(fakeEditorView, initialIdentity)).toBe(true)

    setPapelizEditorViewSessionIdentity(fakeEditorView, { loadedNoteSessionId: 11, papelizVaultId: 'vault-a' })
    expect(isPapelizEditorViewMatchingSessionIdentity(fakeEditorView, initialIdentity)).toBe(false)

    setPapelizEditorViewSessionIdentity(fakeEditorView, { loadedNoteSessionId: 10, papelizVaultId: 'vault-b' })
    expect(isPapelizEditorViewMatchingSessionIdentity(fakeEditorView, initialIdentity)).toBe(false)

    clearPapelizEditorViewSessionIdentity(fakeEditorView)
    expect(isPapelizEditorViewMatchingSessionIdentity(fakeEditorView, initialIdentity)).toBe(false)
  })

  it('distinguishes outside-change transactions from local document edits', () => {
    const initialState = EditorState.create({ doc: 'Hello' })
    const outsideTransaction = initialState.update({
      changes: { from: 0, to: 5, insert: 'Synced' },
      userEvent: 'input.papeliz-outside-change',
    })
    const localTypingTransaction = initialState.update({
      changes: { from: 5, insert: ' world' },
      userEvent: 'input.type',
    })
    expect(outsideTransaction.docChanged).toBe(true)
    expect(outsideTransaction.isUserEvent('input.papeliz-outside-change')).toBe(true)
    expect(localTypingTransaction.docChanged).toBe(true)
    expect(localTypingTransaction.isUserEvent('input.papeliz-outside-change')).toBe(false)
  })
})
