import type { EditorView } from '@codemirror/view'

// Tracks which vault and loaded note session a reused CodeMirror EditorView is currently showing,
// so deferred actions (modals, clipboard reads, menus) never dispatch into another note or vault.

export interface PapelizEditorViewSessionIdentity {
  loadedNoteSessionId: number
  papelizVaultId: string | null
}

const sessionIdentityByEditorView = new WeakMap<EditorView, PapelizEditorViewSessionIdentity>()

export function setPapelizEditorViewSessionIdentity(editorView: EditorView, editorSessionIdentity: PapelizEditorViewSessionIdentity): void {
  sessionIdentityByEditorView.set(editorView, editorSessionIdentity)
}

export function clearPapelizEditorViewSessionIdentity(editorView: EditorView): void {
  sessionIdentityByEditorView.delete(editorView)
}

export function readPapelizEditorViewSessionIdentity(editorView: EditorView): PapelizEditorViewSessionIdentity | null {
  return sessionIdentityByEditorView.get(editorView) ?? null
}

export function isPapelizEditorViewMatchingSessionIdentity(
  editorView: EditorView,
  expectedSessionIdentity: PapelizEditorViewSessionIdentity | null,
): boolean {
  if (expectedSessionIdentity === null) return true
  const currentSessionIdentity = sessionIdentityByEditorView.get(editorView)
  return (
    currentSessionIdentity !== undefined &&
    currentSessionIdentity.loadedNoteSessionId === expectedSessionIdentity.loadedNoteSessionId &&
    currentSessionIdentity.papelizVaultId === expectedSessionIdentity.papelizVaultId
  )
}
