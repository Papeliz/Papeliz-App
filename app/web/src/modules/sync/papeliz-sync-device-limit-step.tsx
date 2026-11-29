import { useEffect, useId, useRef, useState } from 'react'
import { isPapelizDesktopApp } from 'virtual:papeliz-desktop-platform-availability'
import { PapelizPillButton } from '../ui/papeliz-buttons'
import { readPapelizSyncDevicePlatformLabel } from './papeliz-sync-account-page'
import { usePapelizSyncClockTime } from './papeliz-sync-clock'
import type { PapelizSyncDeviceLimitReading, PapelizSyncDeviceLimitSignedInDeviceReading, PapelizSyncEngine } from './papeliz-sync-engine-contract'
import { readPapelizSyncActionPreviewFirstLook, usePapelizSyncEnginePreviewStore } from './papeliz-sync-engine-preview-store'
import { swapPapelizSyncDeviceForSignIn } from './papeliz-sync-flow-store'
import {
  describePapelizSyncDeviceLimitDeviceSeen,
  describePapelizSyncDeviceLimitStepLine,
  describePapelizSyncDeviceLimitStepTitle,
  describePapelizSyncDeviceSwapConfirmLine,
  describePapelizSyncDeviceSwapSignedInLine,
  papelizSyncDeviceLimitStepWords,
} from './papeliz-sync-screen-words'

// What a sign-in refused at the plan's devices shows in the Sync page's Settings tab: the devices signed in,
// each with Remove on its row, and See Plans for More Devices. Remove puts a short confirm in the step's
// place, inside the panel; Remove Device there removes that device and signs this one in, in one step,
// while Cancel or Esc brings the list back. The Sync page centers either one in the room under its Plans |
// Settings switch.

// How the step's lines name the device the person is on.
export const papelizSyncThisDeviceWord = isPapelizDesktopApp ? 'computer' : 'browser'

// A listed device's own name, or its kind when it has none.
function namePapelizSyncDeviceLimitDevice(signedInDevice: PapelizSyncDeviceLimitSignedInDeviceReading): string {
  return signedInDevice.syncDeviceName ?? readPapelizSyncDevicePlatformLabel(signedInDevice.syncDevicePlatform).syncDevicePlatformName
}

interface PapelizSyncDeviceLimitStepProps {
  papelizSyncEngine: PapelizSyncEngine
  syncDeviceLimit: PapelizSyncDeviceLimitReading
  onSyncPlansTabShow: () => void
}

export function PapelizSyncDeviceLimitStep({ papelizSyncEngine, syncDeviceLimit, onSyncPlansTabShow }: PapelizSyncDeviceLimitStepProps) {
  const currentTime = usePapelizSyncClockTime()
  const confirmTitleId = useId()
  // The previewer (development builds only) can open the step on a device's confirm; otherwise it opens on the list.
  const [syncDeviceToRemove, setSyncDeviceToRemove] = useState<PapelizSyncDeviceLimitSignedInDeviceReading | null>(() => {
    const previewSyncDeviceSwapHandleToConfirm = usePapelizSyncEnginePreviewStore.getState().heldSyncEnginePreview?.previewSyncDeviceSwapHandleToConfirm ?? null
    return syncDeviceLimit.syncDeviceLimitSignedInDevices.find((signedInDevice) => signedInDevice.papelizSyncDeviceSwapHandle === previewSyncDeviceSwapHandleToConfirm) ?? null
  })
  // A held preview can start the swap running.
  const [isSyncDeviceSwapBusy, setIsSyncDeviceSwapBusy] = useState(() => readPapelizSyncActionPreviewFirstLook('device-swap').isSyncActionRunningFirst)
  const removeButtonsByHandle = useRef(new Map<string, HTMLButtonElement>())
  const cancelButtonRef = useRef<HTMLButtonElement>(null)
  // The row whose Remove gets the focus back when its confirm is cancelled.
  const handleToFocusAfterCancel = useRef<string | null>(null)
  // A new list (the swap was refused again) closes the confirm.
  const [shownSyncDeviceLimit, setShownSyncDeviceLimit] = useState(syncDeviceLimit)
  if (shownSyncDeviceLimit !== syncDeviceLimit) {
    setShownSyncDeviceLimit(syncDeviceLimit)
    setSyncDeviceToRemove(null)
  }

  useEffect(() => {
    if (syncDeviceToRemove !== null) {
      cancelButtonRef.current?.focus()
      return
    }
    const papelizSyncDeviceSwapHandle = handleToFocusAfterCancel.current
    handleToFocusAfterCancel.current = null
    if (papelizSyncDeviceSwapHandle !== null) removeButtonsByHandle.current.get(papelizSyncDeviceSwapHandle)?.focus()
  }, [syncDeviceToRemove])

  const cancelRemoveConfirm = (): void => {
    if (isSyncDeviceSwapBusy) return
    handleToFocusAfterCancel.current = syncDeviceToRemove?.papelizSyncDeviceSwapHandle ?? null
    setSyncDeviceToRemove(null)
  }

  if (syncDeviceToRemove !== null) {
    const removedSyncDeviceName = namePapelizSyncDeviceLimitDevice(syncDeviceToRemove)
    return (
      <div
        role="group"
        aria-labelledby={confirmTitleId}
        data-papeliz-sync-device-swap-confirm=""
        className="flex flex-col items-center gap-2 text-center"
        onKeyDown={(keyboardEvent) => {
          if (keyboardEvent.key !== 'Escape') return
          // Handled here, so the gear behind doesn't close on the same Esc.
          keyboardEvent.preventDefault()
          keyboardEvent.stopPropagation()
          cancelRemoveConfirm()
        }}
      >
        <p id={confirmTitleId} className="text-[15px] font-semibold">
          {papelizSyncDeviceLimitStepWords.confirmTitle}
        </p>
        <p className="max-w-[280px] text-[13px] leading-[1.45]">{describePapelizSyncDeviceSwapConfirmLine(removedSyncDeviceName)}</p>
        {/* One column per button, so the two share the row equally, as in Sync's dialogs. */}
        <div className="mt-2 grid w-full auto-cols-fr grid-flow-col gap-2">
          <PapelizPillButton
            ref={cancelButtonRef}
            pillButtonVariant="dialog-cancel"
            pillButtonSize="small"
            className="pointer-coarse:h-9 pointer-coarse:px-4 pointer-coarse:text-sm"
            disabled={isSyncDeviceSwapBusy}
            onClick={cancelRemoveConfirm}
          >
            {papelizSyncDeviceLimitStepWords.cancelButtonLabel}
          </PapelizPillButton>
          <PapelizPillButton
            pillButtonVariant="dialog-confirm-danger"
            pillButtonSize="small"
            className="pointer-coarse:h-9 pointer-coarse:px-4 pointer-coarse:text-sm"
            disabled={isSyncDeviceSwapBusy}
            onClick={() => {
              setIsSyncDeviceSwapBusy(true)
              void swapPapelizSyncDeviceForSignIn(papelizSyncEngine, syncDeviceToRemove.papelizSyncDeviceSwapHandle, removedSyncDeviceName).finally(() => setIsSyncDeviceSwapBusy(false))
            }}
          >
            {papelizSyncDeviceLimitStepWords.confirmButtonLabel}
          </PapelizPillButton>
        </div>
      </div>
    )
  }

  const signedInDevices = syncDeviceLimit.syncDeviceLimitSignedInDevices
  return (
    <div data-papeliz-sync-device-limit-step="" className="flex flex-col items-center gap-2 text-center">
      <p className="text-[15px] font-semibold">{describePapelizSyncDeviceLimitStepTitle(signedInDevices.length)}</p>
      <p className="max-w-[260px] text-[13px] leading-[1.45] text-papeliz-ink-muted">{describePapelizSyncDeviceLimitStepLine(signedInDevices.length, papelizSyncThisDeviceWord)}</p>
      <ul className="mt-0.5 w-full overflow-hidden rounded-xl border border-papeliz-line">
        {signedInDevices.map((signedInDevice) => {
          const syncDeviceShownName = namePapelizSyncDeviceLimitDevice(signedInDevice)
          const { SyncDevicePlatformIcon } = readPapelizSyncDevicePlatformLabel(signedInDevice.syncDevicePlatform)
          return (
            <li key={signedInDevice.papelizSyncDeviceSwapHandle} className="flex min-h-[50px] items-center gap-2.5 border-papeliz-line px-2.5 not-first:border-t pointer-coarse:min-h-14">
              <span className="grid size-7 flex-none place-items-center rounded-lg bg-papeliz-surface-soft text-papeliz-ink-muted">
                <SyncDevicePlatformIcon className="size-[15px]" aria-hidden="true" />
              </span>
              <span className="min-w-0 flex-1 text-left">
                <span className="block truncate text-[13px] leading-[1.3] font-semibold" title={syncDeviceShownName}>
                  {syncDeviceShownName}
                </span>
                <span className="block text-[12px] leading-[1.3] text-papeliz-ink-subtle">{describePapelizSyncDeviceLimitDeviceSeen(signedInDevice.syncDeviceLastSeenAt, currentTime)}</span>
              </span>
              <button
                type="button"
                ref={(removeButton) => {
                  if (removeButton === null) removeButtonsByHandle.current.delete(signedInDevice.papelizSyncDeviceSwapHandle)
                  else removeButtonsByHandle.current.set(signedInDevice.papelizSyncDeviceSwapHandle, removeButton)
                }}
                aria-label={`${papelizSyncDeviceLimitStepWords.removeButtonLabel} ${syncDeviceShownName}`}
                className="inline-flex h-7 flex-none items-center rounded-full border border-[color-mix(in_srgb,var(--color-papeliz-diff-removed-ink)_42%,var(--color-papeliz-surface))] bg-papeliz-surface px-[11px] text-[12.5px] font-semibold text-papeliz-diff-removed-ink transition-[background-color,filter,transform] duration-150 ease-out hover:bg-papeliz-diff-removed active:scale-[.99] pointer-coarse:h-[34px]"
                onClick={() => setSyncDeviceToRemove(signedInDevice)}
              >
                {papelizSyncDeviceLimitStepWords.removeButtonLabel}
              </button>
            </li>
          )
        })}
      </ul>
      <button type="button" className="mt-0.5 text-[12.5px] font-semibold text-papeliz-blue hover:underline" onClick={onSyncPlansTabShow}>
        {papelizSyncDeviceLimitStepWords.seePlansButtonLabel}
      </button>
    </div>
  )
}

// The line over the signed-in Settings tab once a swap signed this device in: which device it replaced.
export function PapelizSyncDeviceSwapSignedInLine({ removedSyncDeviceName }: { removedSyncDeviceName: string }) {
  return (
    <p role="status" className="mb-2.5 rounded-xl border border-papeliz-blue-line bg-papeliz-blue-soft px-[11px] py-[9px] text-[12.5px] leading-[1.45] text-papeliz-ink">
      <b className="font-semibold">{papelizSyncDeviceLimitStepWords.signedInLineLead}</b> {describePapelizSyncDeviceSwapSignedInLine(removedSyncDeviceName, papelizSyncThisDeviceWord)}
    </p>
  )
}
