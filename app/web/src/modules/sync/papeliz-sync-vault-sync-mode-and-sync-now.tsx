import { RefreshCw, Timer } from 'lucide-react'
import { useState } from 'react'
import { PapelizIconButton } from '../ui/papeliz-buttons'
import { joinPapelizClassNames } from '../ui/papeliz-class-names'
import type { PapelizSyncVaultSyncMode } from './papeliz-sync-engine-contract'
import { readPapelizSyncActionPreviewFirstLook } from './papeliz-sync-engine-preview-store'
import { PapelizSyncFailureLine, PapelizSyncPageRow, PapelizSyncSwitch } from './papeliz-sync-page-parts'
import { labelPapelizSyncNowButton, labelPapelizSyncVaultSyncModeSwitch, papelizSyncVaultSyncModeWords } from './papeliz-sync-screen-words'

// A synced vault's sync mode and its Sync Now button. The mode is one switch in the vault's own rows on
// the Sync page: on (the default) syncs automatically; off syncs only when Sync Now is pressed. Sync Now
// sits beside the sync status, in the open vault's status row on the Sync page and in the status bar, in both modes.

interface PapelizSyncVaultSyncModeRowProps {
  papelizVaultDisplayName: string
  syncVaultSyncMode: PapelizSyncVaultSyncMode
  isSyncModeRowDisabled?: boolean
  // The open vault's own rows have more room (papeliz-sync-page-parts.tsx).
  isSyncModeRowSpacious?: boolean
  // Resolves to failure words, or null once the mode changed.
  onSyncVaultSyncModeChoose: (chosenSyncVaultSyncMode: PapelizSyncVaultSyncMode) => Promise<string | null>
}

export function PapelizSyncVaultSyncModeRow({
  papelizVaultDisplayName,
  syncVaultSyncMode,
  isSyncModeRowDisabled = false,
  isSyncModeRowSpacious = false,
  onSyncVaultSyncModeChoose,
}: PapelizSyncVaultSyncModeRowProps) {
  // A held preview (development builds only) can start it running or failed.
  const [isSyncModeChangeRunning, setIsSyncModeChangeRunning] = useState(() => readPapelizSyncActionPreviewFirstLook('sync-mode-change').isSyncActionRunningFirst)
  const [syncModeFailureWords, setSyncModeFailureWords] = useState<string | null>(() => readPapelizSyncActionPreviewFirstLook('sync-mode-change').firstSyncActionFailureWords)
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
        syncPageRowDetail={papelizSyncVaultSyncModeWords.syncModeDetail}
        isSyncPageRowSpacious={isSyncModeRowSpacious}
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
  // The open vault's status row shows a round outlined icon button named Sync Now, its name in its tooltip; the status
  // bar, white on blue, only the icon.
  syncNowButtonPlace: 'vault-status-row' | 'status-bar'
  className?: string
}

export function PapelizSyncNowButton({ papelizVaultDisplayName, isVaultSyncing, isSyncNowDisabled = false, onSyncNowPress, syncNowButtonPlace, className }: PapelizSyncNowButtonProps) {
  // A held preview (development builds only) can start it running or failed.
  const [isSyncNowRunning, setIsSyncNowRunning] = useState(() => readPapelizSyncActionPreviewFirstLook('sync-now').isSyncActionRunningFirst)
  const [syncNowFailureWords, setSyncNowFailureWords] = useState<string | null>(() => readPapelizSyncActionPreviewFirstLook('sync-now').firstSyncActionFailureWords)
  const isSyncNowBusy = isSyncNowRunning || isVaultSyncing
  const pressSyncNow = async () => {
    setIsSyncNowRunning(true)
    setSyncNowFailureWords(null)
    setSyncNowFailureWords(await onSyncNowPress())
    setIsSyncNowRunning(false)
  }
  const syncNowSpinClassName = isSyncNowBusy && 'animate-spin [animation-duration:2s]'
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
        <RefreshCw className={joinPapelizClassNames('size-3.5', syncNowSpinClassName)} aria-hidden="true" />
      </PapelizIconButton>
    )
  }
  // A failure shows under the open vault's box, where the page's other failures show (onSyncNowPress says it there).
  return (
    <button
      type="button"
      aria-label={papelizSyncVaultSyncModeWords.syncNowButtonLabel}
      title={syncNowFailureWords ?? papelizSyncVaultSyncModeWords.syncNowButtonLabel}
      disabled={isSyncNowDisabled || isSyncNowBusy}
      onClick={() => void pressSyncNow()}
      className={joinPapelizClassNames(
        'grid size-[34px] flex-none place-items-center rounded-full border border-papeliz-line-strong text-papeliz-ink transition-colors enabled:hover:bg-papeliz-hover disabled:opacity-50',
        className,
      )}
    >
      <RefreshCw className={joinPapelizClassNames('size-[15px]', syncNowSpinClassName)} aria-hidden="true" />
    </button>
  )
}
