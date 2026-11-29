import type { EditorView } from '@codemirror/view'
import { create } from 'zustand'
import { usePapelizWorkspaceStore } from '../workspace/papeliz-workspace-store'
import { registerPapelizWorkspaceVaultCloseResetListener } from '../workspace/papeliz-workspace-vault-close-reset-listeners'
import { readPapelizInlineEditRange, setPapelizInlineEditRangeEffect } from './papeliz-assistant-inline-edit-extension'
import { runPapelizInlineEdit } from './papeliz-assistant-inline-edit-run'

// The inline edit that is open, if any: which passage, what was asked, and the assistant's answer.
export type PapelizInlineEditStage = 'composing' | 'running' | 'review' | 'failed'

interface PapelizInlineEditState {
  inlineEditEditorView: EditorView | null
  inlineEditVaultId: string | null
  selectedPassageText: string
  vaultNoteTitle: string
  inlineEditStage: PapelizInlineEditStage
  inlineEditInstruction: string
  replacementPassageText: string
  inlineEditProblem: string | null
  // Goes up each time a card opens, for what follows the card (papeliz-assistant-inline-media-store.ts).
  inlineEditOpenCount: number
  openInlineEdit: (inlineEditEditorView: EditorView, selectedPassageText: string, vaultNoteTitle: string) => void
  setInlineEditInstruction: (inlineEditInstruction: string) => void
  runInlineEdit: (inlineEditInstruction: string) => Promise<void>
  acceptInlineEdit: () => void
  closeInlineEdit: () => void
}

const papelizEmptyInlineEditFields = {
  inlineEditEditorView: null,
  inlineEditVaultId: null,
  selectedPassageText: '',
  vaultNoteTitle: '',
  inlineEditStage: 'composing' as PapelizInlineEditStage,
  inlineEditInstruction: '',
  replacementPassageText: '',
  inlineEditProblem: null,
}

let activeInlineEditAbortController: AbortController | null = null
let inlineEditVaultResetGeneration = 0

export const usePapelizInlineEditStore = create<PapelizInlineEditState>()((setInlineEditState, getInlineEditState) => ({
  ...papelizEmptyInlineEditFields,
  inlineEditOpenCount: 0,

  openInlineEdit: (inlineEditEditorView, selectedPassageText, vaultNoteTitle) => {
    activeInlineEditAbortController?.abort()
    activeInlineEditAbortController = null
    const openPapelizVaultId = usePapelizWorkspaceStore.getState().openVault?.papelizVaultId ?? null
    setInlineEditState((inlineEditState) => ({
      ...papelizEmptyInlineEditFields,
      inlineEditOpenCount: inlineEditState.inlineEditOpenCount + 1,
      inlineEditEditorView,
      inlineEditVaultId: openPapelizVaultId,
      selectedPassageText,
      vaultNoteTitle,
    }))
  },

  setInlineEditInstruction: (inlineEditInstruction) => setInlineEditState({ inlineEditInstruction }),

  runInlineEdit: async (inlineEditInstruction) => {
    const { selectedPassageText, vaultNoteTitle } = getInlineEditState()
    if (inlineEditInstruction.trim().length === 0) return
    activeInlineEditAbortController?.abort()
    const inlineEditAbortController = new AbortController()
    activeInlineEditAbortController = inlineEditAbortController
    const runVaultResetGeneration = inlineEditVaultResetGeneration
    setInlineEditState({ inlineEditInstruction, inlineEditStage: 'running', replacementPassageText: '', inlineEditProblem: null })
    try {
      const replacementPassageText = await runPapelizInlineEdit({
        inlineEditInstruction,
        selectedPassageText,
        vaultNoteTitle,
        abortSignal: inlineEditAbortController.signal,
        onReplacementTextDelta: (replacementTextDelta) => {
          if (inlineEditVaultResetGeneration !== runVaultResetGeneration || activeInlineEditAbortController !== inlineEditAbortController) return
          setInlineEditState((inlineEditState) => ({ replacementPassageText: inlineEditState.replacementPassageText + replacementTextDelta }))
        },
      })
      if (inlineEditVaultResetGeneration === runVaultResetGeneration && activeInlineEditAbortController === inlineEditAbortController) {
        setInlineEditState({ replacementPassageText, inlineEditStage: 'review' })
      }
    } catch (inlineEditError) {
      if (inlineEditVaultResetGeneration !== runVaultResetGeneration) return
      if (inlineEditError instanceof DOMException && inlineEditError.name === 'AbortError') return
      if (activeInlineEditAbortController === inlineEditAbortController) {
        setInlineEditState({
          inlineEditStage: 'failed',
          inlineEditProblem: inlineEditError instanceof Error ? inlineEditError.message : 'The assistant could not edit the passage.',
        })
      }
    }
  },

  acceptInlineEdit: () => {
    const { inlineEditEditorView, inlineEditVaultId, selectedPassageText, replacementPassageText } = getInlineEditState()
    if (inlineEditEditorView === null) return
    const openPapelizVaultId = usePapelizWorkspaceStore.getState().openVault?.papelizVaultId ?? null
    if (inlineEditVaultId !== null && openPapelizVaultId !== inlineEditVaultId) {
      getInlineEditState().closeInlineEdit()
      return
    }
    const inlineEditRange = readPapelizInlineEditRange(inlineEditEditorView.state)
    if (inlineEditRange === null || inlineEditEditorView.state.sliceDoc(inlineEditRange.inlineEditFrom, inlineEditRange.inlineEditTo) !== selectedPassageText) {
      setInlineEditState({ inlineEditStage: 'failed', inlineEditProblem: 'The passage changed while the assistant worked. Select it again.' })
      return
    }
    // One change in the editor, so Undo puts the old passage back.
    inlineEditEditorView.dispatch({
      changes: { from: inlineEditRange.inlineEditFrom, to: inlineEditRange.inlineEditTo, insert: replacementPassageText },
      selection: { anchor: inlineEditRange.inlineEditFrom + replacementPassageText.length },
      effects: setPapelizInlineEditRangeEffect.of(null),
      userEvent: 'input.papeliz-inline-edit',
    })
    inlineEditEditorView.focus()
    setInlineEditState({ ...papelizEmptyInlineEditFields })
  },

  closeInlineEdit: () => {
    activeInlineEditAbortController?.abort()
    activeInlineEditAbortController = null
    const { inlineEditEditorView } = getInlineEditState()
    if (inlineEditEditorView !== null && readPapelizInlineEditRange(inlineEditEditorView.state) !== null) {
      inlineEditEditorView.dispatch({ effects: setPapelizInlineEditRangeEffect.of(null) })
      inlineEditEditorView.focus()
    }
    setInlineEditState({ ...papelizEmptyInlineEditFields })
  },
}))

registerPapelizWorkspaceVaultCloseResetListener(() => {
  inlineEditVaultResetGeneration += 1
  activeInlineEditAbortController?.abort()
  activeInlineEditAbortController = null
  usePapelizInlineEditStore.setState({ ...papelizEmptyInlineEditFields })
})
