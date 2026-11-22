import { RefreshCw } from 'lucide-react'
import { useState } from 'react'
import { PapelizPillButton } from '../ui/papeliz-buttons'
import { PapelizLoadingRing } from '../ui/papeliz-loading-ring'
import { PapelizSyncDialogFrame, PapelizSyncFailureLine } from './papeliz-sync-page-parts'
import { papelizSyncChangeEncryptionWaitsWords } from './papeliz-sync-screen-words'

interface PapelizSyncChangeEncryptionWaitsDialogProps {
  // Off where the page's own Sync Now can't run now: paused here, offline, locked, or while a first transfer runs.
  isSyncNowDisabled: boolean
  // Syncs the open vault, as the page's Sync Now does: null when done, or what went wrong.
  onSyncNowPress: () => Promise<string | null>
  onChangeEncryptionWaitsClose: () => void
  isSyncDialogDrawnInPlace: boolean
}

// Change Encryption… while the open vault isn't up to date on this device: Sync's action dialog on one surface says it
// must sync first, with Cancel at the left and Sync Now at the right. Sync Now syncs the vault and closes the dialog;
// if it can't, its words show here and the dialog stays.
export function PapelizSyncChangeEncryptionWaitsDialog({ isSyncNowDisabled, onSyncNowPress, onChangeEncryptionWaitsClose, isSyncDialogDrawnInPlace }: PapelizSyncChangeEncryptionWaitsDialogProps) {
  const [isSyncNowRunning, setIsSyncNowRunning] = useState(false)
  const [syncNowFailureWords, setSyncNowFailureWords] = useState<string | null>(null)
  const pressSyncNow = async () => {
    setIsSyncNowRunning(true)
    setSyncNowFailureWords(null)
    const syncNowFailure = await onSyncNowPress()
    setIsSyncNowRunning(false)
    if (syncNowFailure === null) {
      onChangeEncryptionWaitsClose()
      return
    }
    setSyncNowFailureWords(syncNowFailure)
  }
  return (
    <PapelizSyncDialogFrame
      syncDialogTitleId="papeliz-sync-change-encryption-waits-dialog-title"
      SyncDialogIcon={RefreshCw}
      isSyncDialogDrawnOnOneSurface
      isSyncDialogDrawnInPlace={isSyncDialogDrawnInPlace}
      syncDialogWidthClassName="w-[min(440px,calc(100vw-32px))]"
      onSyncDialogCancel={() => {
        if (!isSyncNowRunning) onChangeEncryptionWaitsClose()
      }}
      syncDialogTitle={papelizSyncChangeEncryptionWaitsWords.changeEncryptionWaitsTitle}
      syncDialogIntro={papelizSyncChangeEncryptionWaitsWords.changeEncryptionWaitsLine}
      syncDialogFooter={
        <>
          <PapelizPillButton pillButtonVariant="dialog-cancel" disabled={isSyncNowRunning} onClick={onChangeEncryptionWaitsClose}>
            {papelizSyncChangeEncryptionWaitsWords.cancelButtonLabel}
          </PapelizPillButton>
          <PapelizPillButton pillButtonVariant="primary" disabled={isSyncNowDisabled || isSyncNowRunning} onClick={() => void pressSyncNow()}>
            {isSyncNowRunning && <PapelizLoadingRing loadingRingTone="on-blue" />}
            {papelizSyncChangeEncryptionWaitsWords.syncNowButtonLabel}
          </PapelizPillButton>
        </>
      }
    >
      {syncNowFailureWords !== null && <PapelizSyncFailureLine className="mt-3">{syncNowFailureWords}</PapelizSyncFailureLine>}
    </PapelizSyncDialogFrame>
  )
}
