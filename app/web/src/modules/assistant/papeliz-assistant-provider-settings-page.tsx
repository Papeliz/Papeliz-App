import { Plus, Settings } from 'lucide-react'
import { useEffect, useId, useState } from 'react'
import { PapelizIconButton, PapelizPillButton } from '../ui/papeliz-buttons'
import { joinPapelizClassNames } from '../ui/papeliz-class-names'
import {
  describePapelizProviderHost,
  PapelizAssistantProviderEditorDialog,
  type PapelizAssistantProviderEditorRequest,
} from './papeliz-assistant-provider-editor-dialog'
import { PapelizAssistantModelsForEachTaskSection } from './papeliz-assistant-models-for-each-task-section'
import { findPapelizAssistantProviderPreset } from './papeliz-assistant-provider-presets'
import {
  isPapelizAssistantSubscriptionAvailable,
  listPapelizEnabledProviderModelNames,
  listPapelizSavedAssistantProviderIds,
  normalizePapelizSubscriptionProgramSettings,
  readPapelizAssistantProviderKind,
  usePapelizAssistantProviderSettingsStore,
  type PapelizAssistantProviderSettingsRecord,
} from './papeliz-assistant-provider-settings-store'
import {
  clearPapelizSubscriptionChecksOpenRequest,
  readPapelizSubscriptionProgramStatusOnce,
  usePapelizAssistantSubscriptionStatusStore,
  type PapelizSubscriptionChecksOpenRequest,
} from './papeliz-assistant-subscription-status-store'
import {
  describePapelizSubscriptionSavedProviderDot,
  describePapelizSubscriptionSavedProviderLine,
  type PapelizSubscriptionStatusCardTone,
} from './papeliz-assistant-subscription-status-words'
import { usePapelizAssistantProviderEditorPreviewStore } from './papeliz-assistant-provider-editor-preview-store'
import { papelizAssistantCallsFromPlaceName } from './papeliz-assistant-calls-from-place-name'

const papelizSubscriptionSavedProviderDotClassNames: Record<PapelizSubscriptionStatusCardTone, string> = {
  ok: 'bg-papeliz-ok',
  wait: 'bg-papeliz-ink-subtle',
  warn: 'bg-papeliz-warning-ink',
  bad: 'bg-papeliz-diff-removed-ink',
}

// A saved subscription's second line: a dot and its plan, or the check that failed, from the last check.
function PapelizSubscriptionSavedProviderLine({ savedProviderSettings }: { savedProviderSettings: PapelizAssistantProviderSettingsRecord }) {
  const subscriptionProgramId = savedProviderSettings.subscriptionProgramId
  const subscriptionProgramStatus = usePapelizAssistantSubscriptionStatusStore((subscriptionStatusState) =>
    subscriptionProgramId === undefined ? null : (subscriptionStatusState.subscriptionProgramStatusByProgramId[subscriptionProgramId]?.subscriptionProgramStatus ?? null),
  )
  // Each saved program is checked once while the app runs, so its row can say how it stands.
  useEffect(() => {
    if (subscriptionProgramId === undefined) return
    readPapelizSubscriptionProgramStatusOnce(subscriptionProgramId, normalizePapelizSubscriptionProgramSettings(savedProviderSettings.subscriptionProgramSettings))
  }, [subscriptionProgramId, savedProviderSettings.subscriptionProgramSettings])
  const enabledModelCount = listPapelizEnabledProviderModelNames(savedProviderSettings).length
  return (
    <span className="flex min-w-0 items-center gap-1.5 text-[12px] text-papeliz-ink-muted">
      <span
        aria-hidden="true"
        className={joinPapelizClassNames('size-2 flex-none rounded-full', papelizSubscriptionSavedProviderDotClassNames[describePapelizSubscriptionSavedProviderDot(subscriptionProgramStatus)])}
      />
      <span className="truncate">{describePapelizSubscriptionSavedProviderLine(subscriptionProgramStatus, enabledModelCount)}</span>
    </span>
  )
}

// Settings › AI Provider: the saved providers, all in use at once, each with the models switched on
// for it. A row per provider: its name, where its key goes and how many of its models are on (for a
// subscription, its plan or the check that failed), and the gear that opens its modal. Add Provider
// opens one modal: a Provider dropdown, Subscription or API Key, over the chosen provider's settings.
// A key provider is saved only once its test passes (papeliz-assistant-provider-editor-dialog.tsx), a
// subscription only once its program is ready (papeliz-assistant-subscription-provider-form.tsx).
// Once there is one, Models for Transcribe and Draw sits under them.
// The page fits the Settings panel without scrolling. The providers sit in a box four rows tall (three
// below 768 px, under the panel's Back bar) whatever the number saved, and more scroll inside it, so the
// rows under it never move. The panel's page is a flex column (papeliz-settings-gear-button.tsx), so in
// a shorter window the box gives up its room first, down to one row.
export function PapelizAssistantProviderSettingsPage() {
  const savedProvidersHeadingId = useId()
  const providerSettingsByProviderId = usePapelizAssistantProviderSettingsStore((settingsState) => settingsState.providerSettingsByProviderId)
  // The eye previewer (development builds only) may hold the provider window open, in a first look.
  const heldProviderEditorPreview = usePapelizAssistantProviderEditorPreviewStore((providerEditorPreviewState) => providerEditorPreviewState.heldProviderEditorPreview)
  const [providerEditorRequest, setProviderEditorRequest] = useState<PapelizAssistantProviderEditorRequest | null>(
    () => heldProviderEditorPreview?.previewProviderEditorRequest ?? null,
  )
  const [shownProviderEditorPreview, setShownProviderEditorPreview] = useState(heldProviderEditorPreview)
  if (shownProviderEditorPreview !== heldProviderEditorPreview) {
    setShownProviderEditorPreview(heldProviderEditorPreview)
    setProviderEditorRequest(heldProviderEditorPreview?.previewProviderEditorRequest ?? null)
  }
  const savedProviderIds = listPapelizSavedAssistantProviderIds(providerSettingsByProviderId)

  // A failed answer's Open Checks: that subscription's settings, with Checks open and the check marked.
  useEffect(() => {
    const openSubscriptionChecks = (subscriptionChecksOpenRequest: PapelizSubscriptionChecksOpenRequest) => {
      clearPapelizSubscriptionChecksOpenRequest()
      const { providerSettingsByProviderId: currentProviderSettingsByProviderId } = usePapelizAssistantProviderSettingsStore.getState()
      const subscriptionProviderId = listPapelizSavedAssistantProviderIds(currentProviderSettingsByProviderId).find(
        (savedProviderId) => currentProviderSettingsByProviderId[savedProviderId]?.subscriptionProgramId === subscriptionChecksOpenRequest.subscriptionProgramId,
      )
      if (subscriptionProviderId === undefined) return
      setProviderEditorRequest({
        providerEditorKind: 'edit',
        papelizAssistantProviderId: subscriptionProviderId,
        isSubscriptionChecksOpenAtStart: true,
        highlightedSubscriptionCheckName: subscriptionChecksOpenRequest.highlightedSubscriptionCheckName,
      })
    }
    const waitingChecksOpenRequest = usePapelizAssistantSubscriptionStatusStore.getState().subscriptionChecksOpenRequest
    if (waitingChecksOpenRequest !== null) queueMicrotask(() => openSubscriptionChecks(waitingChecksOpenRequest))
    return usePapelizAssistantSubscriptionStatusStore.subscribe((subscriptionStatusState) => {
      if (subscriptionStatusState.subscriptionChecksOpenRequest !== null) openSubscriptionChecks(subscriptionStatusState.subscriptionChecksOpenRequest)
    })
  }, [])

  return (
    <>
      <h3 id={savedProvidersHeadingId} className="text-sm font-semibold">
        Saved Providers
      </h3>
      {savedProviderIds.length === 0 ? (
        <p className="mt-1.5 text-[12.5px] leading-snug text-papeliz-ink-muted">
          {isPapelizAssistantSubscriptionAvailable
            ? 'No providers yet. Add a plan you already pay for, or your own API key.'
            : `No providers yet. Add one with your own API key: the assistant talks straight from ${papelizAssistantCallsFromPlaceName} to that provider.`}
        </p>
      ) : (
        <>
          <p className="mt-0.5 text-[12.5px] leading-[1.35] text-papeliz-ink-muted">
            {isPapelizAssistantSubscriptionAvailable ? 'Manage your configured API Keys and subscriptions.' : 'Manage your configured API Keys.'}
          </p>
          {/* Four 54 px rows and their lines (three below 768 px), inside the border. */}
          <ul
            aria-labelledby={savedProvidersHeadingId}
            className="papeliz-settings-gear-scroller mt-2 h-[166px] min-h-14 divide-y divide-papeliz-line overflow-y-auto overscroll-contain rounded-2xl border border-papeliz-line md:h-[221px]"
          >
            {savedProviderIds.map((savedProviderId) => {
              const savedProviderSettings = providerSettingsByProviderId[savedProviderId]!
              const savedProviderDisplayName = findPapelizAssistantProviderPreset(savedProviderId).providerPresetDisplayName
              const enabledModelCount = listPapelizEnabledProviderModelNames(savedProviderSettings).length
              return (
                <li key={savedProviderId} className="flex items-center gap-2 py-2 pr-1.5 pl-3.5">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{savedProviderDisplayName}</span>
                    {readPapelizAssistantProviderKind(savedProviderSettings) === 'subscription' ? (
                      <PapelizSubscriptionSavedProviderLine savedProviderSettings={savedProviderSettings} />
                    ) : (
                      <span className="block truncate text-[12px] text-papeliz-ink-muted">
                        <span className="font-mono">{describePapelizProviderHost(savedProviderSettings.providerBaseUrl)}</span>
                        {' · '}
                        {enabledModelCount === 0 ? 'No models on' : `${enabledModelCount} ${enabledModelCount === 1 ? 'model' : 'models'} on`}
                      </span>
                    )}
                  </span>
                  <PapelizIconButton
                    iconButtonLabel={`${savedProviderDisplayName} Settings`}
                    iconButtonSize="small"
                    onClick={() => setProviderEditorRequest({ providerEditorKind: 'edit', papelizAssistantProviderId: savedProviderId })}
                  >
                    <Settings className="size-4" aria-hidden="true" />
                  </PapelizIconButton>
                </li>
              )
            })}
          </ul>
        </>
      )}
      <PapelizPillButton pillButtonVariant="primary" pillButtonSize="small" className="mt-2.5 w-full" onClick={() => setProviderEditorRequest({ providerEditorKind: 'add' })}>
        <Plus className="size-3.5" aria-hidden="true" />
        Add Provider
      </PapelizPillButton>
      {savedProviderIds.length > 0 && <PapelizAssistantModelsForEachTaskSection onAddProvider={() => setProviderEditorRequest({ providerEditorKind: 'add' })} />}
      {providerEditorRequest !== null && (
        <PapelizAssistantProviderEditorDialog
          key={`${providerEditorRequest.providerEditorKind === 'edit' ? providerEditorRequest.papelizAssistantProviderId : 'add'} ${heldProviderEditorPreview?.providerEditorPreviewNumber ?? 'live'}`}
          providerEditorRequest={providerEditorRequest}
          onProviderEditorClose={() => setProviderEditorRequest(null)}
          providerEditorPreview={
            heldProviderEditorPreview !== null && providerEditorRequest === heldProviderEditorPreview.previewProviderEditorRequest ? heldProviderEditorPreview : undefined
          }
        />
      )}
    </>
  )
}
