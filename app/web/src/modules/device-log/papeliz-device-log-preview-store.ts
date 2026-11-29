import { create } from 'zustand'

// The Device Log window as the eye previewer (development builds only, papeliz-workspace-eye-previewer.ts) holds it: open
// over Settings › Logs, with made-up lines, still reading, or unreadable, in place of this device's own log, which isn't
// read. Nothing else sets it, so outside development builds it stays null.
export type PapelizDeviceLogPreviewRead =
  | { deviceLogPreviewReadKind: 'read'; deviceLogPreviewText: string }
  | { deviceLogPreviewReadKind: 'reading' }
  | { deviceLogPreviewReadKind: 'unreadable' }

interface PapelizDeviceLogPreviewState {
  heldDeviceLogPreviewRead: PapelizDeviceLogPreviewRead | null
}

export const usePapelizDeviceLogPreviewStore = create<PapelizDeviceLogPreviewState>()(() => ({
  heldDeviceLogPreviewRead: null,
}))
