import { CirclePause, Play } from 'lucide-react'
import { useState } from 'react'
import { PapelizPillButton } from '../ui/papeliz-buttons'
import { PapelizSyncDialogFrame } from './papeliz-sync-page-parts'
import { papelizSyncPauseOnThisDeviceConfirmWords } from './papeliz-sync-screen-words'

interface PapelizSyncPauseOnThisDeviceDialogProps {
  // What pressing Confirm does: pause Sync on this device, or resume it.
  isSyncResumeAsked: boolean
  onSyncPauseConfirm: () => Promise<void>
  onSyncPauseCancel: () => void
  isSyncDialogDrawnInPlace: boolean
}

// The confirm before the Sync page's one Pause/Resume button pauses or resumes Sync on this device: Sync's action
// dialog on one surface, Cancel at the left and a blue Confirm at the right. Esc and Cancel leave Sync as it was.
export function PapelizSyncPauseOnThisDeviceDialog({ isSyncResumeAsked, onSyncPauseConfirm, onSyncPauseCancel, isSyncDialogDrawnInPlace }: PapelizSyncPauseOnThisDeviceDialogProps) {
  const [isSyncPauseConfirmBusy, setIsSyncPauseConfirmBusy] = useState(false)
  return (
    <PapelizSyncDialogFrame
      syncDialogTitleId="papeliz-sync-pause-on-this-device-dialog-title"
      SyncDialogIcon={isSyncResumeAsked ? Play : CirclePause}
      isSyncDialogDrawnOnOneSurface
      isSyncDialogDrawnInPlace={isSyncDialogDrawnInPlace}
      syncDialogWidthClassName="w-[min(440px,calc(100vw-32px))]"
      onSyncDialogCancel={onSyncPauseCancel}
      syncDialogTitle={isSyncResumeAsked ? papelizSyncPauseOnThisDeviceConfirmWords.resumeConfirmTitle : papelizSyncPauseOnThisDeviceConfirmWords.pauseConfirmTitle}
      syncDialogIntro={isSyncResumeAsked ? papelizSyncPauseOnThisDeviceConfirmWords.resumeConfirmLine : papelizSyncPauseOnThisDeviceConfirmWords.pauseConfirmLine}
      syncDialogFooter={
        <>
          <PapelizPillButton pillButtonVariant="dialog-cancel" onClick={onSyncPauseCancel}>
            {papelizSyncPauseOnThisDeviceConfirmWords.cancelButtonLabel}
          </PapelizPillButton>
          <PapelizPillButton
            pillButtonVariant="primary"
            disabled={isSyncPauseConfirmBusy}
            onClick={() => {
              setIsSyncPauseConfirmBusy(true)
              void onSyncPauseConfirm().finally(() => setIsSyncPauseConfirmBusy(false))
            }}
          >
            {papelizSyncPauseOnThisDeviceConfirmWords.confirmButtonLabel}
          </PapelizPillButton>
        </>
      }
    />
  )
}
