import { create } from 'zustand'
import type { PapelizSyncAccountVaultReading, PapelizSyncEngine, PapelizSyncPlanChangeReading } from './papeliz-sync-engine-contract'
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
  // The gear's pages as the engine loads, or after it didn't load, in place of the made-up engine's page; left out
  // for the page.
  previewSyncEngineGateLook?: 'loading' | 'failed-to-load'
  // What the preview changed outside the engine (the flow's sign-in waiting, a plan picked from the address), put back
  // when it ends.
  putBackAfterSyncEnginePreview?: () => void
  // One of Sync's actions held part of the way, which its own component starts from; left out for none.
  previewSyncActionLook?: PapelizSyncActionPreviewLook
}

// The Sync actions a preview can hold part of the way, each named by where it is pressed.
export type PapelizSyncActionPreviewKind =
  | 'sync-now'
  | 'sync-mode-change'
  | 'account-vault-removal'
  | 'account-vault-removal-confirm'
  | 'account-vault-removal-sign-in-again'
  | 'free-up-space'
  | 'closed-account-sign-out'
  | 'device-swap'
  | 'plan-change-asking'
  | 'plan-change-other-period-asking'
  | 'plan-change-confirming'
  | 'manage-subscription'
  | 'account-page-sign-out'
  | 'account-page-manage'
  | 'note-clash-keeping'

export interface PapelizSyncActionPreviewLook {
  syncActionPreviewKind: PapelizSyncActionPreviewKind
  // The words it failed with; null while it runs.
  syncActionPreviewFailureWords: string | null
  // The synced vault it acts on, as the account lists it, for the actions on one.
  previewSyncAccountVault?: PapelizSyncAccountVaultReading
  // The service's answer the plan change's confirm shows, for the actions on one.
  previewSyncPlanChangeReading?: PapelizSyncPlanChangeReading
}

// How `syncActionPreviewKind`'s component starts: running, or with the words it failed with. Outside a held preview of
// that action, idle.
export function readPapelizSyncActionPreviewFirstLook(syncActionPreviewKind: PapelizSyncActionPreviewKind): {
  isSyncActionRunningFirst: boolean
  firstSyncActionFailureWords: string | null
  previewSyncActionLook: PapelizSyncActionPreviewLook | null
} {
  const previewSyncActionLook = usePapelizSyncEnginePreviewStore.getState().heldSyncEnginePreview?.previewSyncActionLook
  if (previewSyncActionLook?.syncActionPreviewKind !== syncActionPreviewKind) return { isSyncActionRunningFirst: false, firstSyncActionFailureWords: null, previewSyncActionLook: null }
  return {
    isSyncActionRunningFirst: previewSyncActionLook.syncActionPreviewFailureWords === null,
    firstSyncActionFailureWords: previewSyncActionLook.syncActionPreviewFailureWords,
    previewSyncActionLook,
  }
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
  heldSyncEnginePreview.putBackAfterSyncEnginePreview?.()
  heldSyncEnginePreview.previewPapelizSyncEngine.stopSyncEngine()
}
