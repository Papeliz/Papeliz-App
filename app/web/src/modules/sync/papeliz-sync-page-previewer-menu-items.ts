import { MonitorCheck, MonitorSmartphone, MonitorX, type LucideIcon } from 'lucide-react'
import type { PapelizPopoverMenuItem } from '../ui/papeliz-popover-menu'
import {
  buildPapelizSyncFakeEngineDeviceLimitOutcome,
  createPapelizSyncFakeEngine,
  papelizSyncFakeEngineWorkLaptopSwapHandle,
  type PapelizSyncFakeEngineScenario,
} from './papeliz-sync-fake-engine'
import { swapPapelizSyncDeviceForSignIn, usePapelizSyncFlowStore } from './papeliz-sync-flow-store'
import { returnPapelizSyncEnginePreviewToLive, usePapelizSyncEnginePreviewStore } from './papeliz-sync-engine-preview-store'
import { requestPapelizSettingsGearSyncPage } from './papeliz-sync-settings-gear-request-store'

// The gear's Sync page states the previewer can hold:
// - `signed-in-with-plan`: signed in on an account with an active Plus plan (the Synced Vaults page's Signed In
//   with a Plan holds it beside that page's own state).
// - `device-limit-step`: a sign-in refused at Free's two devices, the step listing them.
// - `device-limit-remove-confirm`: the step's Remove Device? confirm, for Work Laptop.
// - `device-limit-swapped-signed-in`: Work Laptop removed and this device signed in, with the line naming it.
export type PapelizSyncPagePreviewChoiceKey = 'signed-in-with-plan' | 'device-limit-step' | 'device-limit-remove-confirm' | 'device-limit-swapped-signed-in'

// The name the fake's device-limit sign-in gives Work Laptop's row.
const papelizSyncPreviewWorkLaptopDeviceName = 'Work Laptop'

// Each device-limit state's menu row: its words and icon, under the Sync page's own heading.
const papelizSyncPagePreviewerChoices: ReadonlyArray<{
  syncPagePreviewChoiceKey: PapelizSyncPagePreviewChoiceKey
  syncPagePreviewChoiceLabel: string
  SyncPagePreviewChoiceIcon: LucideIcon
  syncPagePreviewGroupHeading?: string
}> = [
  {
    syncPagePreviewChoiceKey: 'device-limit-step',
    syncPagePreviewChoiceLabel: 'Free Syncs 2 Devices',
    SyncPagePreviewChoiceIcon: MonitorSmartphone,
    syncPagePreviewGroupHeading: 'Sync · Signing In',
  },
  { syncPagePreviewChoiceKey: 'device-limit-remove-confirm', syncPagePreviewChoiceLabel: 'Remove Device?', SyncPagePreviewChoiceIcon: MonitorX },
  { syncPagePreviewChoiceKey: 'device-limit-swapped-signed-in', syncPagePreviewChoiceLabel: 'Signed In · Device Removed', SyncPagePreviewChoiceIcon: MonitorCheck },
]

let syncPagePreviewCount = 0

// Holds the gear's Sync page in a state, on the dev server's fake engine in the scenario that draws it. The
// fake keeps nothing between page loads here, so the live fake (`?papeliz-sync-fake-engine=`) is left as it
// was. The device-limit states end the fake's sign-in as its `device-limit-reached` scenario does, and open
// the gear on Sync, where the step shows.
export async function holdPapelizSyncPagePreview(syncPagePreviewChoiceKey: PapelizSyncPagePreviewChoiceKey): Promise<void> {
  returnPapelizSyncEnginePreviewToLive()
  const isDeviceLimitPreview = syncPagePreviewChoiceKey !== 'signed-in-with-plan'
  const previewFakeEngineScenario: PapelizSyncFakeEngineScenario = isDeviceLimitPreview ? 'device-limit-reached' : 'on'
  const previewPapelizSyncEngine = createPapelizSyncFakeEngine({
    fakeEngineScenario: previewFakeEngineScenario,
    fakeCallDelayMilliseconds: 350,
    fakeOtherTabFinishMilliseconds: null,
    fakeEngineKeptStateStorage: null,
  })
  syncPagePreviewCount += 1
  const syncEnginePreviewNumber = syncPagePreviewCount
  usePapelizSyncEnginePreviewStore.setState({
    heldSyncEnginePreview: {
      syncEnginePreviewNumber,
      syncEnginePreviewChoiceKey: syncPagePreviewChoiceKey,
      previewPapelizSyncEngine,
      previewSyncDeviceSwapHandleToConfirm: syncPagePreviewChoiceKey === 'device-limit-remove-confirm' ? papelizSyncFakeEngineWorkLaptopSwapHandle : null,
    },
  })
  if (!isDeviceLimitPreview) return
  const isThisPreviewStillHeld = () => usePapelizSyncEnginePreviewStore.getState().heldSyncEnginePreview?.syncEnginePreviewNumber === syncEnginePreviewNumber
  const previewSyncSignInAttempt = previewPapelizSyncEngine.startSyncSignIn({ papelizSyncStoragePlaceForNewAccount: null })
  previewPapelizSyncEngine.finishFakeSyncSignIn(buildPapelizSyncFakeEngineDeviceLimitOutcome(Date.now()))
  const previewSyncSignInOutcome = await previewSyncSignInAttempt.syncSignInOutcome
  if (!isThisPreviewStillHeld() || previewSyncSignInOutcome.syncSignInOutcome !== 'device-limit-reached') return
  usePapelizSyncFlowStore.setState({ syncDeviceLimit: previewSyncSignInOutcome.syncDeviceLimit, syncDeviceSwapRemovedDeviceName: null })
  requestPapelizSettingsGearSyncPage()
  if (syncPagePreviewChoiceKey !== 'device-limit-swapped-signed-in') return
  // Remove Device for Work Laptop, through the step's own swap. The fake answers after its call delay, once the
  // page is open, so the line naming it shows as it does after a real swap.
  await swapPapelizSyncDeviceForSignIn(previewPapelizSyncEngine, papelizSyncFakeEngineWorkLaptopSwapHandle, papelizSyncPreviewWorkLaptopDeviceName)
}

// The gear's Sync page's rows in the top bar's previewer on the start screen (development builds only,
// papeliz-top-bar-previewer-button.tsx): its device-limit states under "Sync · Signing In". A pick holds
// the page in that state after `onSyncPagePreviewHold` lets the previewer put the pages it holds back to live.
export function usePapelizSyncPagePreviewerMenuItems(onSyncPagePreviewHold: () => void): PapelizPopoverMenuItem[] {
  const heldSyncEnginePreviewChoiceKey = usePapelizSyncEnginePreviewStore((syncEnginePreviewState) => syncEnginePreviewState.heldSyncEnginePreview?.syncEnginePreviewChoiceKey ?? null)
  return papelizSyncPagePreviewerChoices.map(
    (previewerChoice): PapelizPopoverMenuItem => ({
      menuItemKey: `sync-page-${previewerChoice.syncPagePreviewChoiceKey}`,
      menuItemLabel: previewerChoice.syncPagePreviewChoiceLabel,
      MenuItemIcon: previewerChoice.SyncPagePreviewChoiceIcon,
      menuItemGroupHeading: previewerChoice.syncPagePreviewGroupHeading,
      isMenuItemChecked: heldSyncEnginePreviewChoiceKey === previewerChoice.syncPagePreviewChoiceKey,
      onMenuItemSelect: () => {
        onSyncPagePreviewHold()
        void holdPapelizSyncPagePreview(previewerChoice.syncPagePreviewChoiceKey)
      },
    }),
  )
}
