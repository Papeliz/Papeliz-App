import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { createRoot } from 'react-dom/client'
import { PapelizPillButton } from '../ui/papeliz-buttons'
import { mountPapelizMermaidDiagram, unmountPapelizMermaidDiagram } from './papeliz-md-view-mermaid-diagrams'

// A diagram's Edit window in MD View: its Mermaid text beside a live drawing (one above the other on
// a phone). The note keeps the diagram it had until Done, so a half-typed diagram never shows there;
// Cancel or Esc leaves the note as it was. The same window adds a new diagram from the note's Insert
// row, starting from a small flowchart; Add Diagram puts it in, Cancel adds nothing.

// 'edit-diagram' changes a diagram in the note; 'add-diagram' puts a new one in.
export type PapelizMdViewDiagramEditWindowPurpose = 'edit-diagram' | 'add-diagram'

interface PapelizMdViewDiagramEditWindowProps {
  diagramEditWindowPurpose: PapelizMdViewDiagramEditWindowPurpose
  initialMermaidDiagramSource: string
  onDiagramEditDone: (mermaidDiagramSource: string) => void
  onDiagramEditClose: () => void
}

// The drawing waits for a short pause in typing, so it isn't redrawn on every key.
const papelizDiagramPreviewDrawDelayMilliseconds = 250

function PapelizMdViewDiagramEditWindow({ diagramEditWindowPurpose, initialMermaidDiagramSource, onDiagramEditDone, onDiagramEditClose }: PapelizMdViewDiagramEditWindowProps) {
  const isAddingDiagram = diagramEditWindowPurpose === 'add-diagram'
  const diagramEditDialogRef = useRef<HTMLDialogElement>(null)
  const diagramTextAreaRef = useRef<HTMLTextAreaElement>(null)
  const diagramPreviewRef = useRef<HTMLDivElement>(null)
  const [mermaidDiagramSource, setMermaidDiagramSource] = useState(initialMermaidDiagramSource)

  useEffect(() => {
    const diagramEditDialogElement = diagramEditDialogRef.current
    if (diagramEditDialogElement === null) return
    diagramEditDialogElement.showModal()
    diagramTextAreaRef.current?.focus()
    return () => diagramEditDialogElement.close()
  }, [])

  useEffect(() => {
    const diagramPreviewElement = diagramPreviewRef.current
    if (diagramPreviewElement === null) return
    const drawTimeout = window.setTimeout(() => mountPapelizMermaidDiagram(diagramPreviewElement, mermaidDiagramSource), papelizDiagramPreviewDrawDelayMilliseconds)
    return () => window.clearTimeout(drawTimeout)
  }, [mermaidDiagramSource])

  useEffect(() => {
    const diagramPreviewElement = diagramPreviewRef.current
    return () => {
      if (diagramPreviewElement !== null) unmountPapelizMermaidDiagram(diagramPreviewElement)
    }
  }, [])

  const finishDiagramEdit = () => {
    // A new diagram goes in as it stands, changed or not; an edited one only when it changed.
    if (isAddingDiagram ? mermaidDiagramSource.trim().length > 0 : mermaidDiagramSource !== initialMermaidDiagramSource) onDiagramEditDone(mermaidDiagramSource)
    onDiagramEditClose()
  }

  // Tab indents by two spaces, as Mermaid's nesting reads; Ctrl+Enter is Done.
  const handleDiagramTextKeyDown = (keyboardEvent: KeyboardEvent<HTMLTextAreaElement>) => {
    if (keyboardEvent.key === 'Enter' && (keyboardEvent.ctrlKey || keyboardEvent.metaKey)) {
      keyboardEvent.preventDefault()
      finishDiagramEdit()
      return
    }
    if (keyboardEvent.key !== 'Tab' || keyboardEvent.shiftKey || keyboardEvent.altKey || keyboardEvent.ctrlKey || keyboardEvent.metaKey) return
    keyboardEvent.preventDefault()
    const diagramTextArea = keyboardEvent.currentTarget
    const { selectionStart, selectionEnd, value: diagramText } = diagramTextArea
    const indentedDiagramText = `${diagramText.slice(0, selectionStart)}  ${diagramText.slice(selectionEnd)}`
    setMermaidDiagramSource(indentedDiagramText)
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
      className="papeliz-dialog-enter m-auto max-h-[calc(100dvh-32px)] open:flex w-[min(1040px,calc(100vw-32px))] flex-col overflow-hidden rounded-3xl border border-papeliz-line bg-papeliz-surface p-0 text-papeliz-ink shadow-papeliz-pop backdrop:bg-papeliz-backdrop"
    >
      <div className="flex min-h-0 flex-1 flex-col p-5 sm:p-6">
        <div className="flex items-baseline justify-between gap-3">
          <h2 id="papeliz-diagram-edit-window-title" className="text-lg font-semibold">
            {isAddingDiagram ? 'Add Diagram' : 'Edit Diagram'}
          </h2>
          <span className="text-xs text-papeliz-ink-subtle">Mermaid</span>
        </div>
        <div className="mt-4 grid min-h-0 flex-1 gap-3 md:grid-cols-2">
          <textarea
            ref={diagramTextAreaRef}
            aria-label="Diagram text"
            spellCheck={false}
            autoCapitalize="off"
            autoComplete="off"
            value={mermaidDiagramSource}
            onChange={(changeEvent) => setMermaidDiagramSource(changeEvent.target.value)}
            onKeyDown={handleDiagramTextKeyDown}
            className="min-h-[200px] w-full resize-none rounded-2xl border border-papeliz-line bg-papeliz-surface-soft p-3 font-mono text-[13.5px] leading-[1.65] text-papeliz-ink outline-none focus-visible:border-papeliz-blue md:min-h-[360px]"
          />
          <div
            role="region"
            aria-label="Preview"
            className="min-h-[200px] overflow-auto rounded-2xl border border-papeliz-line bg-papeliz-surface p-3 md:min-h-[360px]"
          >
            <div ref={diagramPreviewRef} className="papeliz-mermaid-diagram" />
          </div>
        </div>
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
}): void {
  const diagramEditHostElement = document.createElement('div')
  document.body.append(diagramEditHostElement)
  const diagramEditRoot = createRoot(diagramEditHostElement)
  let isDiagramEditWindowClosed = false
  const closeDiagramEditWindow = () => {
    if (isDiagramEditWindowClosed) return
    isDiagramEditWindowClosed = true
    // Unmounted after the event that closed it, never during a React render.
    queueMicrotask(() => {
      diagramEditRoot.unmount()
      diagramEditHostElement.remove()
      diagramEditRequest.focusAfterClose()
    })
  }
  diagramEditRoot.render(
    <PapelizMdViewDiagramEditWindow
      diagramEditWindowPurpose={diagramEditRequest.diagramEditWindowPurpose ?? 'edit-diagram'}
      initialMermaidDiagramSource={diagramEditRequest.initialMermaidDiagramSource}
      onDiagramEditDone={diagramEditRequest.onDiagramEditDone}
      onDiagramEditClose={closeDiagramEditWindow}
    />,
  )
}
