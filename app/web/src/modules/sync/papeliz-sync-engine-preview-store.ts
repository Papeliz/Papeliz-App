import { create } from 'zustand'
import type { PapelizSyncEngine } from './papeliz-sync-engine-contract'
import { usePapelizSyncFlowStore } from './papeliz-sync-flow-store'

// What the gear's Sync and Account pages read while the start screen's previewer (development builds only,
// papeliz-sync-page-previewer-menu-items.ts) holds one of the Sync page's states: a made-up engine, read in
// place of the live one (papeliz-sync-engine-gate.tsx), and the device whose Remove Device? confirm shows at
// first. Nothing else sets it, so outside development builds it stays null and the pages are always live.
export interface PapelizSyncEnginePreview {
  // Each pick starts the pages over.
  syncEnginePreviewNumber: number
  syncEnginePreviewChoiceKey: string
  previewPapelizSyncEngine: PapelizSyncEngine
  // The signed-in device, by its swap handle, whose Remove Device? confirm the device-limit step opens on;
  // null for the step's list.
  previewSyncDeviceSwapHandleToConfirm: string | null
}

interface PapelizSyncEnginePreviewState {
  heldSyncEnginePreview: PapelizSyncEnginePreview | null
}

export const usePapelizSyncEnginePreviewStore = create<PapelizSyncEnginePreviewState>()(() => ({
  heldSyncEnginePreview: null,
}))

// The pages read the live engine again. The device-limit step and the signed-in line a preview showed go
// with it, so the live Sync page doesn't show them.
export function returnPapelizSyncEnginePreviewToLive(): void {
  const { heldSyncEnginePreview } = usePapelizSyncEnginePreviewStore.getState()
  if (heldSyncEnginePreview === null) return
  usePapelizSyncEnginePreviewStore.setState({ heldSyncEnginePreview: null })
  usePapelizSyncFlowStore.setState({ syncDeviceLimit: null, syncDeviceSwapRemovedDeviceName: null })
  heldSyncEnginePreview.previewPapelizSyncEngine.stopSyncEngine()
}
