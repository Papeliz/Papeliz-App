import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { createRoot } from 'react-dom/client'
import { PapelizPillButton } from '../ui/papeliz-buttons'
import { registerPapelizWorkspaceVaultCloseResetListener } from '../workspace/papeliz-workspace-vault-close-reset-listeners'
import { PapelizMdViewFlowchartDrawingEditor } from './papeliz-md-view-flowchart-drawing-editor'
import { readPapelizFlowchart } from './papeliz-md-view-flowchart-source'
import { mountPapelizMermaidDiagram, unmountPapelizMermaidDiagram } from './papeliz-md-view-mermaid-diagrams'

// A diagram's Edit window in MD View. A flowchart opens on its drawing, changed with Shape and Arrow
// (papeliz-md-view-flowchart-drawing-editor.tsx); Text shows its Mermaid text beside a live drawing (one
// above the other on a phone), which is how every other kind of diagram opens. The note keeps the diagram
// it had until Done, so a half-made diagram never shows there; Cancel or Esc leaves the note as it was.
// The same window adds a new diagram from the note's Insert row, starting from a small flowchart; Add
// Diagram puts it in, Cancel adds nothing.

// 'edit-diagram' changes a diagram in the note; 'add-diagram' puts a new one in.
export type PapelizMdViewDiagramEditWindowPurpose = 'edit-diagram' | 'add-diagram'

type PapelizDiagramEditWindowView = 'drawing' | 'text'

interface PapelizMdViewDiagramEditWindowProps {
  diagramEditWindowPurpose: PapelizMdViewDiagramEditWindowPurpose
  initialMermaidDiagramSource: string
  onDiagramEditDone: (mermaidDiagramSource: string) => void
  onDiagramEditClose: () => void
}

// The drawing beside the text waits for a short pause in typing, so it isn't redrawn on every key.
const papelizDiagramPreviewDrawDelayMilliseconds = 250

function PapelizMdViewDiagramEditWindow({ diagramEditWindowPurpose, initialMermaidDiagramSource, onDiagramEditDone, onDiagramEditClose }: PapelizMdViewDiagramEditWindowProps) {
  const isAddingDiagram = diagramEditWindowPurpose === 'add-diagram'
  const diagramEditDialogRef = useRef<HTMLDialogElement>(null)
  const diagramTextAreaRef = useRef<HTMLTextAreaElement>(null)
  const diagramPreviewRef = useRef<HTMLDivElement>(null)
  const [mermaidDiagramSource, setMermaidDiagramSource] = useState(initialMermaidDiagramSource)
  // The newest text, for Done pressed in the same moment a change is made.
  const latestMermaidDiagramSourceRef = useRef(initialMermaidDiagramSource)
  const [diagramWindowView, setDiagramWindowView] = useState<PapelizDiagramEditWindowView>(() => (readPapelizFlowchart(initialMermaidDiagramSource) === null ? 'text' : 'drawing'))
  // Undo and Redo across every change made in the window. Typing in Text counts as one change, made when
  // the drawing shows again.
  const [earlierMermaidDiagramSources, setEarlierMermaidDiagramSources] = useState<string[]>([])
  const [laterMermaidDiagramSources, setLaterMermaidDiagramSources] = useState<string[]>([])
  const sourceWhenTextOpenedRef = useRef(initialMermaidDiagramSource)
  const isFlowchartSource = useMemo(() => readPapelizFlowchart(mermaidDiagramSource) !== null, [mermaidDiagramSource])

  const showMermaidDiagramSource = (shownMermaidDiagramSource: string) => {
    latestMermaidDiagramSourceRef.current = shownMermaidDiagramSource
    setMermaidDiagramSource(shownMermaidDiagramSource)
  }

  useEffect(() => {
    const diagramEditDialogElement = diagramEditDialogRef.current
    if (diagramEditDialogElement === null) return
    diagramEditDialogElement.showModal()
    // Opening the window focuses its first button; the drawing takes focus instead, for Delete and Esc.
    diagramEditDialogElement.querySelector<HTMLElement>('[data-papeliz-flowchart-drawing-canvas]')?.focus({ preventScroll: true })
    return () => diagramEditDialogElement.close()
  }, [])

  // The drawing beside the text, in the Text view.
  useEffect(() => {
    const diagramPreviewElement = diagramPreviewRef.current
    if (diagramWindowView !== 'text' || diagramPreviewElement === null) return
    const drawTimeout = window.setTimeout(() => mountPapelizMermaidDiagram(diagramPreviewElement, mermaidDiagramSource), papelizDiagramPreviewDrawDelayMilliseconds)
    return () => window.clearTimeout(drawTimeout)
  }, [mermaidDiagramSource, diagramWindowView])

  useEffect(() => {
    const diagramPreviewElement = diagramPreviewRef.current
    if (diagramWindowView !== 'text') return
    diagramTextAreaRef.current?.focus()
    return () => {
      if (diagramPreviewElement !== null) unmountPapelizMermaidDiagram(diagramPreviewElement)
    }
  }, [diagramWindowView])

  const changeDiagramOnDrawing = (changedMermaidDiagramSource: string) => {
    const currentMermaidDiagramSource = latestMermaidDiagramSourceRef.current
    if (changedMermaidDiagramSource === currentMermaidDiagramSource) return
    setEarlierMermaidDiagramSources((earlierSources) => [...earlierSources, currentMermaidDiagramSource])
    setLaterMermaidDiagramSources([])
    showMermaidDiagramSource(changedMermaidDiagramSource)
  }

  const undoDiagramChange = () => {
    const undoneToMermaidDiagramSource = earlierMermaidDiagramSources.at(-1)
    if (undoneToMermaidDiagramSource === undefined) return
    const currentMermaidDiagramSource = latestMermaidDiagramSourceRef.current
    setEarlierMermaidDiagramSources((earlierSources) => earlierSources.slice(0, -1))
    setLaterMermaidDiagramSources((laterSources) => [currentMermaidDiagramSource, ...laterSources])
    showMermaidDiagramSource(undoneToMermaidDiagramSource)
  }

  const redoDiagramChange = () => {
    const redoneToMermaidDiagramSource = laterMermaidDiagramSources[0]
    if (redoneToMermaidDiagramSource === undefined) return
    const currentMermaidDiagramSource = latestMermaidDiagramSourceRef.current
    setLaterMermaidDiagramSources((laterSources) => laterSources.slice(1))
    setEarlierMermaidDiagramSources((earlierSources) => [...earlierSources, currentMermaidDiagramSource])
    showMermaidDiagramSource(redoneToMermaidDiagramSource)
  }

  const switchDiagramWindowView = () => {
    if (diagramWindowView === 'drawing') {
      sourceWhenTextOpenedRef.current = latestMermaidDiagramSourceRef.current
      setDiagramWindowView('text')
      return
    }
    const sourceWhenTextOpened = sourceWhenTextOpenedRef.current
    if (latestMermaidDiagramSourceRef.current !== sourceWhenTextOpened) {
      setEarlierMermaidDiagramSources((earlierSources) => [...earlierSources, sourceWhenTextOpened])
      setLaterMermaidDiagramSources([])
    }
    setDiagramWindowView('drawing')
  }

  const finishDiagramEdit = () => {
    const finishedMermaidDiagramSource = latestMermaidDiagramSourceRef.current
    // A new diagram goes in as it stands, changed or not; an edited one only when it changed.
    if (isAddingDiagram ? finishedMermaidDiagramSource.trim().length > 0 : finishedMermaidDiagramSource !== initialMermaidDiagramSource) onDiagramEditDone(finishedMermaidDiagramSource)
    onDiagramEditClose()
  }

  // Tab indents by two spaces, as Mermaid's nesting reads.
  const handleDiagramTextKeyDown = (keyboardEvent: KeyboardEvent<HTMLTextAreaElement>) => {
    if (keyboardEvent.key !== 'Tab' || keyboardEvent.shiftKey || keyboardEvent.altKey || keyboardEvent.ctrlKey || keyboardEvent.metaKey) return
    keyboardEvent.preventDefault()
    const diagramTextArea = keyboardEvent.currentTarget
    const { selectionStart, selectionEnd, value: diagramText } = diagramTextArea
    const indentedDiagramText = `${diagramText.slice(0, selectionStart)}  ${diagramText.slice(selectionEnd)}`
    showMermaidDiagramSource(indentedDiagramText)
    requestAnimationFrame(() => diagramTextArea.setSelectionRange(selectionStart + 2, selectionStart + 2))
  }

  return (
    <dialog
      ref={diagramEditDialogRef}
      aria-labelledby="papeliz-diagram-edit-window-title"
      onCancel={(cancelEvent) => {
        cancelEvent.preventDefault()
        onDiagramEditClose()
      }}
      onClick={(clickEvent) => {
        if (clickEvent.target === diagramEditDialogRef.current) onDiagramEditClose()
      }}
      // Ctrl+Enter is Done, from anywhere in the window.
      onKeyDown={(keyboardEvent) => {
        if (keyboardEvent.key !== 'Enter' || !(keyboardEvent.ctrlKey || keyboardEvent.metaKey)) return
        keyboardEvent.preventDefault()
        finishDiagramEdit()
      }}
      className="papeliz-dialog-enter m-auto max-h-[calc(100dvh-32px)] open:flex w-[min(1040px,calc(100vw-32px))] flex-col overflow-hidden rounded-3xl border border-papeliz-line bg-papeliz-surface p-0 text-papeliz-ink shadow-papeliz-pop backdrop:bg-papeliz-backdrop"
    >
      <div className="flex min-h-0 flex-1 flex-col p-5 sm:p-6">
        <div className="flex items-center justify-between gap-3">
          <h2 id="papeliz-diagram-edit-window-title" className="text-lg font-semibold">
            {isAddingDiagram ? 'Add Diagram' : 'Edit Diagram'}
          </h2>
          {diagramWindowView === 'drawing' || isFlowchartSource ? (
            <button
              type="button"
              onClick={switchDiagramWindowView}
              title={diagramWindowView === 'drawing' ? 'Show the diagram’s Mermaid text' : 'Change the flowchart on its drawing'}
              className="h-7 rounded-full border border-papeliz-line px-3 text-[13px] font-medium text-papeliz-ink-muted transition-colors duration-150 hover:bg-papeliz-hover hover:text-papeliz-ink"
            >
              {diagramWindowView === 'drawing' ? 'Text' : 'Drawing'}
            </button>
          ) : (
            <span className="text-xs text-papeliz-ink-subtle">Mermaid</span>
          )}
        </div>
        {diagramWindowView === 'drawing' ? (
          <div className="mt-4 flex min-h-0 flex-1 flex-col">
            <PapelizMdViewFlowchartDrawingEditor
              mermaidDiagramSource={mermaidDiagramSource}
              onFlowchartSourceChange={changeDiagramOnDrawing}
              canUndoFlowchartChange={earlierMermaidDiagramSources.length > 0}
              canRedoFlowchartChange={laterMermaidDiagramSources.length > 0}
              onFlowchartUndo={undoDiagramChange}
              onFlowchartRedo={redoDiagramChange}
            />
          </div>
        ) : (
          <div className="mt-4 grid min-h-0 flex-1 gap-3 md:grid-cols-2">
            <textarea
              ref={diagramTextAreaRef}
              aria-label="Diagram text"
              spellCheck={false}
              autoCapitalize="off"
              autoComplete="off"
              value={mermaidDiagramSource}
              onChange={(changeEvent) => showMermaidDiagramSource(changeEvent.target.value)}
              onKeyDown={handleDiagramTextKeyDown}
              // The code font joins `-->` into one long arrow by default; Mermaid's text shows as typed.
              className="min-h-[200px] w-full resize-none rounded-2xl border border-papeliz-line bg-papeliz-surface-soft p-3 font-mono text-[13.5px] leading-[1.65] text-papeliz-ink outline-none [font-variant-ligatures:none] focus-visible:border-papeliz-blue md:min-h-[360px]"
            />
            <div
              role="region"
              aria-label="Preview"
              className="min-h-[200px] overflow-auto rounded-2xl border border-papeliz-line bg-papeliz-surface p-3 md:min-h-[360px]"
            >
              <div ref={diagramPreviewRef} className="papeliz-mermaid-diagram" />
            </div>
          </div>
        )}
        {/* Cancel at the left edge, Done at the right, as in every Papeliz dialog. */}
        <div className="mt-5 flex items-center justify-between gap-2">
          <PapelizPillButton pillButtonVariant="dialog-cancel" className="min-w-28" onClick={onDiagramEditClose}>
            Cancel
          </PapelizPillButton>
          <PapelizPillButton pillButtonVariant="dialog-confirm" className="min-w-28" onClick={finishDiagramEdit}>
            {isAddingDiagram ? 'Add Diagram' : 'Done'}
          </PapelizPillButton>
        </div>
      </div>
    </dialog>
  )
}

// Opens the window over the page. When editing, `onDiagramEditDone` runs only when the text changed
// and Done was pressed; when adding, whenever Add Diagram is pressed with some text. Focus goes back
// to `focusAfterClose` either way.
export function openPapelizMdViewDiagramEditWindow(diagramEditRequest: {
  diagramEditWindowPurpose?: PapelizMdViewDiagramEditWindowPurpose
  initialMermaidDiagramSource: string
  onDiagramEditDone: (mermaidDiagramSource: string) => void
  focusAfterClose: () => void
}): () => void {
  const diagramEditHostElement = document.createElement('div')
  document.body.append(diagramEditHostElement)
  const diagramEditRoot = createRoot(diagramEditHostElement)
  let isDiagramEditWindowClosed = false
  let unregisterVaultCloseResetListener: (() => void) | null = null

  const closeDiagramEditWindowSynchronouslyForVaultClose = () => {
    if (isDiagramEditWindowClosed) return
    isDiagramEditWindowClosed = true
    unregisterVaultCloseResetListener?.()
    unregisterVaultCloseResetListener = null
    const openDialogElement = diagramEditHostElement.querySelector('dialog')
    if (openDialogElement !== null && openDialogElement.open) openDialogElement.close()
    diagramEditRoot.unmount()
    diagramEditHostElement.remove()
  }

  const closeDiagramEditWindow = () => {
    if (isDiagramEditWindowClosed) return
    isDiagramEditWindowClosed = true
    unregisterVaultCloseResetListener?.()
    unregisterVaultCloseResetListener = null
    // Unmounted after the event that closed it, never during a React render.
    queueMicrotask(() => {
      diagramEditRoot.unmount()
      diagramEditHostElement.remove()
      diagramEditRequest.focusAfterClose()
    })
  }

  unregisterVaultCloseResetListener = registerPapelizWorkspaceVaultCloseResetListener(closeDiagramEditWindowSynchronouslyForVaultClose)

  diagramEditRoot.render(
    <PapelizMdViewDiagramEditWindow
      diagramEditWindowPurpose={diagramEditRequest.diagramEditWindowPurpose ?? 'edit-diagram'}
      initialMermaidDiagramSource={diagramEditRequest.initialMermaidDiagramSource}
      onDiagramEditDone={(mermaidDiagramSource) => {
        if (!isDiagramEditWindowClosed) diagramEditRequest.onDiagramEditDone(mermaidDiagramSource)
      }}
      onDiagramEditClose={closeDiagramEditWindow}
    />,
  )
  // Closes it from outside, as Cancel would.
  return closeDiagramEditWindow
}
