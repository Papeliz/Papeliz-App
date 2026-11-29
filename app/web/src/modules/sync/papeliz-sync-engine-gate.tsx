import { CloudOff } from 'lucide-react'
import { useCallback, useEffect, useId, useSyncExternalStore, type ReactNode } from 'react'
import { isPapelizMobileApp } from 'virtual:papeliz-mobile-platform-availability'
import { PapelizPillButton } from '../ui/papeliz-buttons'
import { usePapelizWorkspaceStore } from '../workspace/papeliz-workspace-store'
import type { PapelizSyncEngine, PapelizSyncEngineSnapshot } from './papeliz-sync-engine-contract'
import { usePapelizSyncEnginePreviewStore } from './papeliz-sync-engine-preview-store'
import { usePapelizSyncEngineSnapshot, usePapelizSyncEngineStore } from './papeliz-sync-engine-store'
import { PapelizSyncDialogHost } from './papeliz-sync-dialog-host'
import { PapelizSyncLoadingLine, PapelizSyncPageEmptyState, PapelizSyncPageText } from './papeliz-sync-page-parts'
import { showPapelizEyePreviewerPreviewOnlyNotice } from '../workspace/papeliz-eye-previewer-notice'

// The gear's Account and Sync pages when the engine didn't load, in the empty-state look, with Try Again.
function PapelizSyncEngineLoadFailedState({ onSyncEngineLoadRetry }: { onSyncEngineLoadRetry: () => void }) {
  return (
    <PapelizSyncPageEmptyState SyncPageEmptyStateIcon={CloudOff} syncPageEmptyStateTitle="Papeliz Sync Didn’t Load" syncPageEmptyStateLine="Check your connection, then try again.">
      <PapelizPillButton pillButtonVariant="primary" className="mt-2 pointer-coarse:h-10" onClick={onSyncEngineLoadRetry}>
        Try Again
      </PapelizPillButton>
    </PapelizSyncPageEmptyState>
  )
}

interface PapelizSyncEngineGateProps {
  renderSyncEnginePage: (papelizSyncEngine: PapelizSyncEngine, syncEngineSnapshot: PapelizSyncEngineSnapshot) => ReactNode
}

// The page on the previewer's made-up engine (development builds only, papeliz-sync-engine-preview-store.ts),
// read as the live one is.
function PapelizSyncPreviewEnginePage({
  previewPapelizSyncEngine,
  renderSyncEnginePage,
}: { previewPapelizSyncEngine: PapelizSyncEngine } & PapelizSyncEngineGateProps) {
  const subscribeToPreviewSnapshot = useCallback(
    (onPreviewSnapshotChange: () => void) => previewPapelizSyncEngine.subscribeToSyncEngineSnapshot(onPreviewSnapshotChange),
    [previewPapelizSyncEngine],
  )
  const previewSyncEngineSnapshot = useSyncExternalStore(subscribeToPreviewSnapshot, () => previewPapelizSyncEngine.getSyncEngineSnapshot())
  return renderSyncEnginePage(previewPapelizSyncEngine, previewSyncEngineSnapshot)
}

// The gear's Account and Sync pages load the engine when they open. A build without it, such as the
// free app deployed before Sync, shows a short note that Sync is coming, with nothing to press. On the
// start page (no vault, so no status bar) Sync's dialogs are drawn from here. While the previewer holds a
// state, the pages show the made-up engine's instead.
export function PapelizSyncEngineGate({ renderSyncEnginePage }: PapelizSyncEngineGateProps) {
  const syncEngineLoadState = usePapelizSyncEngineStore((syncEngineState) => syncEngineState.syncEngineLoadState)
  const loadPapelizSyncEngine = usePapelizSyncEngineStore((syncEngineState) => syncEngineState.loadPapelizSyncEngine)
  const syncEngineReading = usePapelizSyncEngineSnapshot()
  const isStartPage = usePapelizWorkspaceStore((workspaceState) => workspaceState.openVault === null)
  const syncComingNoteHeadingId = useId()
  const heldSyncEnginePreview = usePapelizSyncEnginePreviewStore((syncEnginePreviewState) => syncEnginePreviewState.heldSyncEnginePreview)

  useEffect(() => {
    void loadPapelizSyncEngine()
  }, [loadPapelizSyncEngine])

  if (heldSyncEnginePreview !== null) {
    // The previewer's loading and didn't-load looks, in the words the live gate uses; Try Again only says it's a preview.
    if (heldSyncEnginePreview.previewSyncEngineGateLook === 'loading') return <PapelizSyncLoadingLine>Loading Sync…</PapelizSyncLoadingLine>
    if (heldSyncEnginePreview.previewSyncEngineGateLook === 'failed-to-load') {
      return <PapelizSyncEngineLoadFailedState onSyncEngineLoadRetry={() => showPapelizEyePreviewerPreviewOnlyNotice('Nothing loaded: this is only a preview.')} />
    }
    return (
      <>
        <PapelizSyncPreviewEnginePage
          key={heldSyncEnginePreview.syncEnginePreviewNumber}
          previewPapelizSyncEngine={heldSyncEnginePreview.previewPapelizSyncEngine}
          renderSyncEnginePage={renderSyncEnginePage}
        />
        {isStartPage && <PapelizSyncDialogHost isSyncDialogDrawnInPlace />}
      </>
    )
  }
  if (syncEngineLoadState === 'not-in-this-build') {
    return (
      <section aria-labelledby={syncComingNoteHeadingId} className="py-2">
        <h3 id={syncComingNoteHeadingId} className="text-sm font-semibold text-papeliz-ink">
          Papeliz Sync is coming
        </h3>
        <PapelizSyncPageText className="mt-1">
          {isPapelizMobileApp
            ? 'Your vaults on every device, kept in step, with an account. Until then, your vaults stay in App Storage on this phone.'
            : 'Your vaults on every device, kept in step, with an account. Until then, your vaults stay in this browser or in your folders.'}
        </PapelizSyncPageText>
      </section>
    )
  }
  if (syncEngineLoadState === 'failed-to-load') {
    return <PapelizSyncEngineLoadFailedState onSyncEngineLoadRetry={() => void loadPapelizSyncEngine()} />
  }
  if (syncEngineReading === null) return <PapelizSyncLoadingLine>Loading Sync…</PapelizSyncLoadingLine>
  return (
    <>
      {renderSyncEnginePage(syncEngineReading.papelizSyncEngine, syncEngineReading.syncEngineSnapshot)}
      {isStartPage && <PapelizSyncDialogHost isSyncDialogDrawnInPlace />}
    </>
  )
}
