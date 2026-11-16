import { RefreshCw, Timer } from 'lucide-react'
import { useState } from 'react'
import { PapelizIconButton, PapelizPillButton } from '../ui/papeliz-buttons'
import { joinPapelizClassNames } from '../ui/papeliz-class-names'
import type { PapelizSyncVaultSyncMode } from './papeliz-sync-engine-contract-additions'
import { PapelizSyncFailureLine, PapelizSyncPageRow, PapelizSyncSwitch } from './papeliz-sync-page-parts'
import { labelPapelizSyncNowButton, labelPapelizSyncVaultSyncModeSwitch, papelizSyncVaultSyncModeWords } from './papeliz-sync-history-and-sync-mode-screen-words'

// A synced vault's sync mode and its Sync Now button. The mode is one switch in the vault's own rows on
// the Sync page: on (the default) syncs automatically; off syncs only when Sync Now is pressed. Sync Now
// sits beside the sync status, on the Sync page and in the status bar, in both modes.

interface PapelizSyncVaultSyncModeRowProps {
  papelizVaultDisplayName: string
  syncVaultSyncMode: PapelizSyncVaultSyncMode
  isSyncModeRowDisabled?: boolean
  // Resolves to failure words, or null once the mode changed.
  onSyncVaultSyncModeChoose: (chosenSyncVaultSyncMode: PapelizSyncVaultSyncMode) => Promise<string | null>
}

export function PapelizSyncVaultSyncModeRow({ papelizVaultDisplayName, syncVaultSyncMode, isSyncModeRowDisabled = false, onSyncVaultSyncModeChoose }: PapelizSyncVaultSyncModeRowProps) {
  const [isSyncModeChangeRunning, setIsSyncModeChangeRunning] = useState(false)
  const [syncModeFailureWords, setSyncModeFailureWords] = useState<string | null>(null)
  const isSyncAutomatic = syncVaultSyncMode === 'automatic'
  const toggleSyncVaultSyncMode = async () => {
    setIsSyncModeChangeRunning(true)
    setSyncModeFailureWords(null)
    setSyncModeFailureWords(await onSyncVaultSyncModeChoose(isSyncAutomatic ? 'when-pressed' : 'automatic'))
    setIsSyncModeChangeRunning(false)
  }
  return (
    <div>
      <PapelizSyncPageRow
        SyncPageRowIcon={Timer}
        syncPageRowTitle={papelizSyncVaultSyncModeWords.syncModeSwitchTitle}
        syncPageRowDetail={papelizSyncVaultSyncModeWords.syncModeDetailLines[syncVaultSyncMode]}
        syncPageRowEnd={
          <PapelizSyncSwitch
            syncSwitchLabel={labelPapelizSyncVaultSyncModeSwitch(papelizVaultDisplayName)}
            isSyncSwitchOn={isSyncAutomatic}
            isSyncSwitchDisabled={isSyncModeRowDisabled || isSyncModeChangeRunning}
            onSyncSwitchToggle={() => void toggleSyncVaultSyncMode()}
          />
        }
      />
      {syncModeFailureWords !== null && <PapelizSyncFailureLine className="px-3 pb-2">{syncModeFailureWords}</PapelizSyncFailureLine>}
    </div>
  )
}

interface PapelizSyncNowButtonProps {
  papelizVaultDisplayName: string
  // While the vault syncs, the button waits; a press would only join that sync.
  isVaultSyncing: boolean
  isSyncNowDisabled?: boolean
  // Resolves to failure words, or null once the sync went or is queued.
  onSyncNowPress: () => Promise<string | null>
  // The Sync page shows a pill with its words; the status bar, white on blue, only the icon.
  syncNowButtonPlace: 'sync-page' | 'status-bar'
  className?: string
}

export function PapelizSyncNowButton({ papelizVaultDisplayName, isVaultSyncing, isSyncNowDisabled = false, onSyncNowPress, syncNowButtonPlace, className }: PapelizSyncNowButtonProps) {
  const [isSyncNowRunning, setIsSyncNowRunning] = useState(false)
  const [syncNowFailureWords, setSyncNowFailureWords] = useState<string | null>(null)
  const isSyncNowBusy = isSyncNowRunning || isVaultSyncing
  const pressSyncNow = async () => {
    setIsSyncNowRunning(true)
    setSyncNowFailureWords(null)
    setSyncNowFailureWords(await onSyncNowPress())
    setIsSyncNowRunning(false)
  }
  const syncNowIcon = <RefreshCw className={joinPapelizClassNames('size-3.5', isSyncNowBusy && 'animate-spin [animation-duration:2s]')} aria-hidden="true" />
  if (syncNowButtonPlace === 'status-bar') {
    return (
      <PapelizIconButton
        iconButtonLabel={syncNowFailureWords ?? labelPapelizSyncNowButton(papelizVaultDisplayName)}
        iconButtonSize="extra-small"
        iconButtonTone="topbar"
        disabled={isSyncNowDisabled || isSyncNowBusy}
        onClick={() => void pressSyncNow()}
        className={joinPapelizClassNames('disabled:opacity-60', className)}
      >
        {syncNowIcon}
      </PapelizIconButton>
    )
  }
  return (
    <>
      <PapelizPillButton
        pillButtonVariant="line"
        pillButtonSize="small"
        aria-label={labelPapelizSyncNowButton(papelizVaultDisplayName)}
        disabled={isSyncNowDisabled || isSyncNowBusy}
        onClick={() => void pressSyncNow()}
        className={className}
      >
        {syncNowIcon}
        {isSyncNowBusy ? papelizSyncVaultSyncModeWords.syncNowRunningButtonLabel : papelizSyncVaultSyncModeWords.syncNowButtonLabel}
      </PapelizPillButton>
      {syncNowFailureWords !== null && <PapelizSyncFailureLine className="w-full">{syncNowFailureWords}</PapelizSyncFailureLine>}
    </>
  )
}
