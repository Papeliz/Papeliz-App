import { Copy, Download, ScrollText } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { PapelizPillButton } from '../ui/papeliz-buttons'
import { joinPapelizClassNames } from '../ui/papeliz-class-names'
import { buildThenSavePapelizExportFile } from '../workspace/papeliz-export-file-save'
import { showPapelizEyePreviewerPreviewOnlyNotice } from '../workspace/papeliz-eye-previewer-notice'
import { usePapelizDeviceLogPreviewStore, type PapelizDeviceLogPreviewRead } from './papeliz-device-log-preview-store'
import { listPapelizDeviceLogLinesNewestFirst, readPapelizDeviceLogText } from './papeliz-device-log-read'

// The Device Log, at the top of Settings › Logs: a row that says what the log is, and Open Log, which opens it in a
// window of its own, newest lines first, with Copy Log and Save as File. The log stays on this device; nothing here
// sends it anywhere.

export const papelizDeviceLogSentence = 'A record of problems on this device, like power cuts and damaged notes. It stays on this device.'
export const papelizDeviceLogLinesOrderSentence = 'Newest first. Times are in UTC.'
export const papelizDeviceLogSaveFileName = 'papeliz-device-log.txt'

export function PapelizDeviceLogSettingsRow() {
  // The eye previewer (development builds only) opens the window at once, on its own made-up read.
  const heldDeviceLogPreviewRead = usePapelizDeviceLogPreviewStore((deviceLogPreviewState) => deviceLogPreviewState.heldDeviceLogPreviewRead)
  const [isDeviceLogDialogOpen, setIsDeviceLogDialogOpen] = useState(heldDeviceLogPreviewRead !== null)
  return (
    <div id="papeliz-device-log-settings-row" className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl border border-papeliz-line px-3.5 py-3">
      <ScrollText className="size-4 flex-none text-papeliz-ink-muted" aria-hidden="true" />
      <div className="min-w-[180px] flex-1">
        <p className="text-[13px] font-medium">Device Log</p>
        <p className="text-[12.5px] text-papeliz-ink-muted">{papelizDeviceLogSentence}</p>
      </div>
      <PapelizPillButton pillButtonVariant="outline" pillButtonSize="small" id="papeliz-open-device-log-button" onClick={() => setIsDeviceLogDialogOpen(true)}>
        Open Log
      </PapelizPillButton>
      {isDeviceLogDialogOpen && (
        <PapelizDeviceLogDialog deviceLogPreviewRead={heldDeviceLogPreviewRead ?? undefined} onDeviceLogDialogClose={() => setIsDeviceLogDialogOpen(false)} />
      )}
    </div>
  )
}

type PapelizDeviceLogNote = { deviceLogNoteWords: string; isDeviceLogNoteFailure: boolean } | null

// The log in a window of its own, on the browser's own <dialog> (focus stays inside, Esc closes).
// In a preview the log isn't read: the made-up read shows, and Copy Log and Save as File only say it's a preview.
function PapelizDeviceLogDialog({ deviceLogPreviewRead, onDeviceLogDialogClose }: { deviceLogPreviewRead?: PapelizDeviceLogPreviewRead; onDeviceLogDialogClose: () => void }) {
  const deviceLogDialogRef = useRef<HTMLDialogElement>(null)
  const [deviceLogText, setDeviceLogText] = useState<string | null>(deviceLogPreviewRead?.deviceLogPreviewReadKind === 'read' ? deviceLogPreviewRead.deviceLogPreviewText : null)
  const [isDeviceLogUnreadable, setIsDeviceLogUnreadable] = useState(deviceLogPreviewRead?.deviceLogPreviewReadKind === 'unreadable')
  const isDeviceLogPreview = deviceLogPreviewRead !== undefined
  const [deviceLogNote, setDeviceLogNote] = useState<PapelizDeviceLogNote>(null)

  useEffect(() => {
    const deviceLogDialogElement = deviceLogDialogRef.current
    if (deviceLogDialogElement === null) return
    deviceLogDialogElement.showModal()
    return () => deviceLogDialogElement.close()
  }, [])

  useEffect(() => {
    if (isDeviceLogPreview) return
    let isDialogStillOpen = true
    readPapelizDeviceLogText().then(
      (readDeviceLogText) => {
        if (isDialogStillOpen) setDeviceLogText(readDeviceLogText)
      },
      () => {
        if (isDialogStillOpen) setIsDeviceLogUnreadable(true)
      },
    )
    return () => {
      isDialogStillOpen = false
    }
  }, [isDeviceLogPreview])

  useEffect(() => {
    if (deviceLogNote === null) return
    const deviceLogNoteTimer = window.setTimeout(() => setDeviceLogNote(null), 5000)
    return () => window.clearTimeout(deviceLogNoteTimer)
  }, [deviceLogNote])

  const deviceLogLinesNewestFirst = deviceLogText === null ? [] : listPapelizDeviceLogLinesNewestFirst(deviceLogText)

  const copyDeviceLog = async () => {
    if (isDeviceLogPreview) {
      showPapelizEyePreviewerPreviewOnlyNotice('Nothing copied: this is only a preview.')
      return
    }
    try {
      await navigator.clipboard.writeText(deviceLogText ?? '')
      setDeviceLogNote({ deviceLogNoteWords: 'Copied', isDeviceLogNoteFailure: false })
    } catch {
      setDeviceLogNote({ deviceLogNoteWords: 'Couldn’t Copy', isDeviceLogNoteFailure: true })
    }
  }

  const saveDeviceLogAsFile = async () => {
    if (isDeviceLogPreview) {
      showPapelizEyePreviewerPreviewOnlyNotice('Nothing saved: this is only a preview.')
      return
    }
    try {
      const { exportFileSaveOutcome } = await buildThenSavePapelizExportFile(
        papelizDeviceLogSaveFileName,
        { exportFileDescription: 'Text', exportFileMediaType: 'text/plain', exportFileExtension: '.txt' },
        async () => ({ exportFileBlob: new Blob([deviceLogText ?? ''], { type: 'text/plain' }) }),
      )
      if (exportFileSaveOutcome !== 'save-dialog-closed') setDeviceLogNote({ deviceLogNoteWords: `Saved as ${papelizDeviceLogSaveFileName}`, isDeviceLogNoteFailure: false })
    } catch {
      setDeviceLogNote({ deviceLogNoteWords: 'Couldn’t Save', isDeviceLogNoteFailure: true })
    }
  }

  return (
    <dialog
      ref={deviceLogDialogRef}
      id="papeliz-device-log-dialog"
      aria-labelledby="papeliz-device-log-dialog-title"
      onCancel={(cancelEvent) => {
        cancelEvent.preventDefault()
        onDeviceLogDialogClose()
      }}
      // Esc closes this window only: handled here first, Settings behind it stays open.
      onKeyDown={(keyDownEvent) => {
        if (keyDownEvent.key !== 'Escape') return
        keyDownEvent.preventDefault()
        onDeviceLogDialogClose()
      }}
      onClick={(clickEvent) => {
        if (clickEvent.target === deviceLogDialogRef.current) onDeviceLogDialogClose()
      }}
      className="papeliz-dialog-enter m-auto w-[min(680px,calc(100vw-32px))] rounded-3xl border border-papeliz-line bg-papeliz-surface p-0 text-papeliz-ink shadow-papeliz-pop backdrop:bg-papeliz-backdrop"
    >
      <div className="flex max-h-[min(640px,calc(100vh-48px))] flex-col p-6">
        <h2 id="papeliz-device-log-dialog-title" className="text-lg font-semibold">
          Device Log
        </h2>
        <p className="mt-1 text-[14px]">{papelizDeviceLogSentence}</p>
        <p className="mt-1 text-[13px] text-papeliz-ink-muted">{papelizDeviceLogLinesOrderSentence}</p>
        <div
          role="log"
          aria-label="Device Log Lines"
          id="papeliz-device-log-lines"
          className="mt-3 min-h-[120px] flex-1 overflow-auto rounded-2xl border border-papeliz-line bg-papeliz-surface-soft px-3 py-2 font-mono text-[11.5px] leading-[1.55] text-papeliz-ink-muted"
        >
          {isDeviceLogUnreadable ? (
            <p className="py-1">The log couldn’t be read right now.</p>
          ) : deviceLogText === null ? null : deviceLogLinesNewestFirst.length === 0 ? (
            <p className="py-1">Nothing has been written to the log yet.</p>
          ) : (
            deviceLogLinesNewestFirst.map((deviceLogLine, deviceLogLineIndex) => (
              <p
                key={`${deviceLogLineIndex}-${deviceLogLine}`}
                data-papeliz-device-log-line=""
                className="border-papeliz-line py-0.5 break-words whitespace-pre-wrap [&+&]:border-t [&+&]:border-dashed"
              >
                {deviceLogLine}
              </p>
            ))
          )}
        </div>
        <div className="mt-5 flex flex-wrap items-center justify-between gap-2">
          <PapelizPillButton pillButtonVariant="dialog-cancel" className="min-w-24" onClick={onDeviceLogDialogClose}>
            Close
          </PapelizPillButton>
          <span className="flex flex-wrap items-center justify-end gap-2">
            <span
              role="status"
              id="papeliz-device-log-note"
              className={joinPapelizClassNames('text-[12.5px] font-semibold', deviceLogNote?.isDeviceLogNoteFailure === true ? 'text-papeliz-warning-ink' : 'text-papeliz-ok')}
            >
              {deviceLogNote?.deviceLogNoteWords ?? ''}
            </span>
            <PapelizPillButton pillButtonVariant="outline" pillButtonSize="medium" disabled={deviceLogText === null} onClick={() => void saveDeviceLogAsFile()}>
              <Download className="size-[15px]" aria-hidden="true" />
              Save as File
            </PapelizPillButton>
            <PapelizPillButton pillButtonVariant="dialog-confirm" pillButtonSize="medium" disabled={deviceLogText === null} onClick={() => void copyDeviceLog()}>
              <Copy className="size-[15px]" aria-hidden="true" />
              Copy Log
            </PapelizPillButton>
          </span>
        </div>
      </div>
    </dialog>
  )
}
