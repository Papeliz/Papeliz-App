import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { usePapelizWorkspaceStore } from '../workspace/papeliz-workspace-store'
import { isPapelizChatSessionNotePath } from './papeliz-assistant-chat-session-files'
import { usePapelizAssistantConversationStore } from './papeliz-assistant-conversation-store'
import { usePapelizAssistantInlineEditUsageFileWriteStore } from './papeliz-assistant-inline-edit-usage-file'
import {
  addUpPapelizAssistantModelCosts,
  describePapelizAssistantAddedUpCost,
  findPapelizAssistantModelPrice,
  formatPapelizAssistantCostUsd,
  papelizAssistantBuiltInModelPricesCheckedOnLabel,
  splitPapelizAssistantModelTalliesBySubscriptionPlan,
  usePapelizAssistantModelPricesStore,
  workOutPapelizAssistantModelCost,
  type PapelizAssistantModelCost,
} from './papeliz-assistant-model-prices'
import type { PapelizSubscriptionProgramId } from '../desktop/papeliz-desktop-subscriptions-contract'
import {
  describePapelizSubscriptionPlanWindowKind,
  describePapelizSubscriptionPlanWindowResetsAtShort,
  describePapelizSubscriptionProgramName,
  findPapelizSubscriptionLeadPlanWindow,
  readPapelizSubscriptionPlanWindowUsedPercent,
  usePapelizAssistantSubscriptionPlanWindowsStore,
  type PapelizSubscriptionPlanWindowReading,
} from './papeliz-assistant-subscription-turn'
import {
  formatPapelizAssistantTokenCountInFull,
  readPapelizSubscriptionModelTallyName,
  type PapelizAssistantModelTokenUsageTally,
  type PapelizAssistantTokenUsageTally,
} from './papeliz-assistant-token-usage'
import {
  readPapelizAssistantVaultTokenUsageRecords,
  summarizePapelizAssistantVaultTokenUsage,
  type PapelizAssistantVaultTokenUsageRecords,
} from './papeliz-assistant-vault-token-usage'

// "12,034 in · 2,210 out · 6 requests", with "about" in front when any figure is estimated.
function describeAssistantTokenUsageTally(assistantTokenUsageTally: PapelizAssistantTokenUsageTally, isAtLineStart: boolean): string {
  const tokenUsageDescription = [
    `${formatPapelizAssistantTokenCountInFull(assistantTokenUsageTally.assistantInputTokenCount)} in`,
    `${formatPapelizAssistantTokenCountInFull(assistantTokenUsageTally.assistantOutputTokenCount)} out`,
    `${formatPapelizAssistantTokenCountInFull(assistantTokenUsageTally.assistantRequestCount)} ${assistantTokenUsageTally.assistantRequestCount === 1 ? 'request' : 'requests'}`,
  ].join(' · ')
  if (!assistantTokenUsageTally.isAssistantTokenCountEstimated) return tokenUsageDescription
  return `${isAtLineStart ? 'About' : 'about'} ${tokenUsageDescription}`
}

// Where a model's cost came from, in a few words.
function describeModelCostSource(modelCost: PapelizAssistantModelCost | null): string {
  if (modelCost === null) return 'No price'
  if (modelCost.modelCostSource === 'provider-reported') return 'Provider’s figure'
  if (modelCost.modelCostSource === 'typed-by-user') return 'Your price'
  return 'Listed price'
}

// One model under By model: its tokens, its cost and where the cost came from. Its price is set with
// the model's Price in Settings › AI Provider. A subscription's model reads "On your plan" instead.
function PapelizUsageViewModelRow({ modelTokenUsageTally }: { modelTokenUsageTally: PapelizAssistantModelTokenUsageTally }) {
  const userModelPrices = usePapelizAssistantModelPricesStore((modelPricesState) => modelPricesState.userModelPrices)
  const subscriptionModelTally = readPapelizSubscriptionModelTallyName(modelTokenUsageTally.providerModelName)
  if (subscriptionModelTally !== null) {
    const subscriptionProgramName = describePapelizSubscriptionProgramName(subscriptionModelTally.subscriptionProgramId)
    return (
      <li className="flex items-start gap-2 px-2 py-1.5">
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium">{subscriptionModelTally.subscriptionModelName}</span>
          <span className="block text-xs text-papeliz-ink-subtle tabular-nums">
            {subscriptionModelTally.subscriptionModelName === subscriptionProgramName ? '' : `${subscriptionProgramName} · `}
            {describeAssistantTokenUsageTally(modelTokenUsageTally, subscriptionModelTally.subscriptionModelName === subscriptionProgramName)}
          </span>
        </span>
        <span className="flex-none text-right">
          <span className="block text-sm font-semibold">On your plan</span>
          <span className="block text-[11px] text-papeliz-ink-subtle">{subscriptionProgramName}</span>
        </span>
      </li>
    )
  }
  const modelCost = workOutPapelizAssistantModelCost(modelTokenUsageTally, findPapelizAssistantModelPrice(modelTokenUsageTally.providerModelName, userModelPrices))
  return (
    <li className="flex items-start gap-2 px-2 py-1.5">
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium">{modelTokenUsageTally.providerModelName}</span>
        <span className="block text-xs text-papeliz-ink-subtle tabular-nums">{describeAssistantTokenUsageTally(modelTokenUsageTally, true)}</span>
      </span>
      <span className="flex-none text-right">
        <span className="block text-sm font-semibold tabular-nums">
          {modelCost === null ? '—' : `${modelCost.modelCostSource === 'provider-reported' ? '' : 'about '}${formatPapelizAssistantCostUsd(modelCost.modelCostUsd)}`}
        </span>
        <span className="block text-[11px] text-papeliz-ink-subtle">{describeModelCostSource(modelCost)}</span>
      </span>
    </li>
  )
}

function PapelizUsageViewSectionHeading({ children }: { children: ReactNode }) {
  return <h3 className="px-2 pb-1 text-[12px] font-semibold text-papeliz-ink-subtle">{children}</h3>
}

// Each subscription's plan windows, as its program last reported them in this run of the app: how much
// of each is used, and when it resets.
function PapelizUsageViewSubscriptionPlanSections() {
  const subscriptionPlanWindowsByProgramId = usePapelizAssistantSubscriptionPlanWindowsStore((planWindowsState) => planWindowsState.subscriptionPlanWindowsByProgramId)
  return (Object.entries(subscriptionPlanWindowsByProgramId) as Array<[PapelizSubscriptionProgramId, PapelizSubscriptionPlanWindowReading[] | undefined]>).map(
    ([subscriptionProgramId, subscriptionPlanWindows]) => {
      const leadSubscriptionPlanWindow = findPapelizSubscriptionLeadPlanWindow(subscriptionPlanWindows)
      if (leadSubscriptionPlanWindow === null) return null
      const subscriptionProgramName = describePapelizSubscriptionProgramName(subscriptionProgramId)
      return (
        <section key={subscriptionProgramId} aria-label={`${subscriptionProgramName} Plan`}>
          <PapelizUsageViewSectionHeading>{subscriptionProgramName} Plan</PapelizUsageViewSectionHeading>
          <div className="mx-2 mt-0.5 mb-1.5 h-[5px] overflow-hidden rounded-full bg-papeliz-surface-gray text-papeliz-warning-ink">
            <i className="block h-full rounded-[inherit] bg-current" style={{ width: `${readPapelizSubscriptionPlanWindowUsedPercent(leadSubscriptionPlanWindow)}%` }} />
          </div>
          <dl>
            {(subscriptionPlanWindows ?? []).map((subscriptionPlanWindow) => {
              const planWindowUsedPercent = readPapelizSubscriptionPlanWindowUsedPercent(subscriptionPlanWindow)
              const planWindowResetsAtShort = describePapelizSubscriptionPlanWindowResetsAtShort(subscriptionPlanWindow)
              return (
                <div key={subscriptionPlanWindow.subscriptionPlanWindowKind} className="flex items-baseline justify-between gap-3 px-2 py-1 text-sm">
                  <dt className="text-papeliz-ink-muted">{describePapelizSubscriptionPlanWindowKind(subscriptionPlanWindow.subscriptionPlanWindowKind)}</dt>
                  <dd className="text-right font-semibold tabular-nums">
                    {planWindowUsedPercent >= 100 ? 'Limit reached' : `${planWindowUsedPercent}% used`}
                    {planWindowResetsAtShort !== null && <small className="block text-[11px] font-normal text-papeliz-ink-subtle">{planWindowResetsAtShort}</small>}
                  </dd>
                </div>
              )
            })}
          </dl>
        </section>
      )
    },
  )
}

function PapelizUsageViewTotalRow({ usageTotalLabel, usageTotalCount, isUsageTotalEstimated }: { usageTotalLabel: string; usageTotalCount: number; isUsageTotalEstimated: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3 px-2 py-1 text-sm">
      <dt className="text-papeliz-ink-muted">{usageTotalLabel}</dt>
      <dd className="font-semibold tabular-nums">
        {isUsageTotalEstimated && <span className="font-normal text-papeliz-ink-subtle">about </span>}
        {formatPapelizAssistantTokenCountInFull(usageTotalCount)}
      </dd>
    </div>
  )
}

// Usage: the tokens the assistant used in this vault and what they cost, added up from the chat
// session notes and the inline edits' file: the totals, then per model. Usage only, so the chats
// themselves are listed in Sessions, not here.
export function PapelizAssistantUsageView() {
  const openVault = usePapelizWorkspaceStore((workspaceState) => workspaceState.openVault)
  const vaultTreeEntries = usePapelizWorkspaceStore((workspaceState) => workspaceState.vaultTreeEntries)
  const chatVaultId = usePapelizAssistantConversationStore((conversationState) => conversationState.chatVaultId)
  const liveChatSessionVaultNoteRelativePath = usePapelizAssistantConversationStore((conversationState) => conversationState.chatSessionVaultNoteRelativePath)
  const liveChatSessionTokenUsage = usePapelizAssistantConversationStore((conversationState) => conversationState.chatSessionTokenUsage)
  const inlineEditUsageFileWriteCount = usePapelizAssistantInlineEditUsageFileWriteStore((writeState) => writeState.inlineEditUsageFileWriteCount)
  const userModelPrices = usePapelizAssistantModelPricesStore((modelPricesState) => modelPricesState.userModelPrices)
  // What a list of model rows cost together, at today's prices. A subscription's rows are on the
  // person's plan, so they are left out of it.
  const addUpModelTokenUsageCosts = (modelTokenUsageTallies: readonly PapelizAssistantModelTokenUsageTally[]) =>
    addUpPapelizAssistantModelCosts(
      splitPapelizAssistantModelTalliesBySubscriptionPlan(modelTokenUsageTallies).pricedModelTokenUsageTallies.map((modelTokenUsageTally) =>
        workOutPapelizAssistantModelCost(modelTokenUsageTally, findPapelizAssistantModelPrice(modelTokenUsageTally.providerModelName, userModelPrices)),
      ),
    )
  const [vaultTokenUsageRecords, setVaultTokenUsageRecords] = useState<PapelizAssistantVaultTokenUsageRecords | null>(null)

  // One string, so the notes are read again only when a chat note comes or goes.
  const chatSessionVaultNoteRelativePathsKey = useMemo(
    () =>
      vaultTreeEntries
        .filter((vaultTreeEntry) => vaultTreeEntry.vaultEntryKind === 'note' && isPapelizChatSessionNotePath(vaultTreeEntry.vaultEntryRelativePath))
        .map((vaultTreeEntry) => vaultTreeEntry.vaultEntryRelativePath)
        .sort()
        .join('\n'),
    [vaultTreeEntries],
  )

  // Read again when another chat becomes the open one too, so the one left behind shows its last save.
  useEffect(() => {
    if (openVault === null) return
    let isTokenUsageReadStale = false
    const chatSessionVaultNoteRelativePaths = chatSessionVaultNoteRelativePathsKey.length === 0 ? [] : chatSessionVaultNoteRelativePathsKey.split('\n')
    void readPapelizAssistantVaultTokenUsageRecords(openVault, chatSessionVaultNoteRelativePaths).then((readVaultTokenUsageRecords) => {
      if (!isTokenUsageReadStale) setVaultTokenUsageRecords(readVaultTokenUsageRecords)
    })
    return () => {
      isTokenUsageReadStale = true
    }
  }, [openVault, chatSessionVaultNoteRelativePathsKey, liveChatSessionVaultNoteRelativePath, inlineEditUsageFileWriteCount])

  // The open chat's figures come from the conversation itself, which may be ahead of its note.
  const vaultTokenUsageSummary = useMemo(() => {
    if (vaultTokenUsageRecords === null || vaultTokenUsageRecords.papelizVaultId !== openVault?.papelizVaultId) return null
    const isLiveChatInThisVault = chatVaultId === vaultTokenUsageRecords.papelizVaultId && liveChatSessionVaultNoteRelativePath !== null
    return summarizePapelizAssistantVaultTokenUsage(
      vaultTokenUsageRecords.assistantUsageViewSessionRows.map((assistantUsageViewSessionRow) =>
        isLiveChatInThisVault && assistantUsageViewSessionRow.chatSessionVaultNoteRelativePath === liveChatSessionVaultNoteRelativePath
          ? { ...assistantUsageViewSessionRow, chatSessionTokenUsage: liveChatSessionTokenUsage }
          : assistantUsageViewSessionRow,
      ),
      vaultTokenUsageRecords.inlineEditModelTokenUsageTallies,
    )
  }, [vaultTokenUsageRecords, openVault, chatVaultId, liveChatSessionVaultNoteRelativePath, liveChatSessionTokenUsage])

  if (openVault === null) return <p className="px-[18px] py-4 text-sm text-papeliz-ink-subtle">Open a vault to see the assistant’s usage in it.</p>
  if (vaultTokenUsageSummary === null) return <p className="px-[18px] py-4 text-sm text-papeliz-ink-subtle">Reading usage…</p>

  const olderChatSessionsNotice =
    vaultTokenUsageSummary.chatSessionWithoutTokenUsageCount > 0 ? (
      <p className="px-2 pt-1 text-xs text-papeliz-ink-subtle">
        {vaultTokenUsageSummary.chatSessionWithoutTokenUsageCount === 1
          ? '1 saved chat has no usage recorded (saved before usage was kept), so it isn’t counted.'
          : `${vaultTokenUsageSummary.chatSessionWithoutTokenUsageCount} saved chats have no usage recorded (saved before usage was kept), so they aren’t counted.`}
      </p>
    ) : null
  const usageFiguresNotice = (
    <p className="px-2 text-xs leading-relaxed text-papeliz-ink-subtle">
      Tokens are your provider’s own counts, or estimates (marked “about”) where it gave none. Cost is the provider’s own figure where it reports one;
      otherwise it is the tokens at the model’s price: the listed price (checked {papelizAssistantBuiltInModelPricesCheckedOnLabel}), or yours, from
      the model’s Price in Settings › AI Provider. It is an estimate, so your provider’s bill is what counts.
    </p>
  )

  if (vaultTokenUsageSummary.vaultTokenUsageTally.assistantRequestCount === 0) {
    return (
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-3 py-3">
        <p className="px-2 pt-1 text-sm text-papeliz-ink-subtle">No assistant usage in this vault yet.</p>
        {olderChatSessionsNotice}
        {usageFiguresNotice}
      </div>
    )
  }

  const { vaultTokenUsageTally, vaultModelTokenUsageTallies, inlineEditsTokenUsageTally, inlineEditModelTokenUsageTallies } = vaultTokenUsageSummary
  const vaultAddedUpCost = addUpModelTokenUsageCosts(vaultModelTokenUsageTallies)
  const inlineEditsAddedUpCost = addUpModelTokenUsageCosts(inlineEditModelTokenUsageTallies)
  const { pricedModelTokenUsageTallies: vaultPricedModelTokenUsageTallies, subscriptionPlanModelTokenUsageTallies: vaultSubscriptionPlanModelTokenUsageTallies } =
    splitPapelizAssistantModelTalliesBySubscriptionPlan(vaultModelTokenUsageTallies)
  // The programs whose plans covered some of the vault's requests.
  const vaultSubscriptionProgramNames = [
    ...new Set(
      vaultSubscriptionPlanModelTokenUsageTallies.flatMap((modelTokenUsageTally) => {
        const subscriptionModelTally = readPapelizSubscriptionModelTallyName(modelTokenUsageTally.providerModelName)
        return subscriptionModelTally === null ? [] : [describePapelizSubscriptionProgramName(subscriptionModelTally.subscriptionProgramId)]
      }),
    ),
  ]
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-3 py-3">
      <section aria-label="This Vault">
        <PapelizUsageViewSectionHeading>This Vault</PapelizUsageViewSectionHeading>
        <dl>
          <PapelizUsageViewTotalRow
            usageTotalLabel="Input tokens"
            usageTotalCount={vaultTokenUsageTally.assistantInputTokenCount}
            isUsageTotalEstimated={vaultTokenUsageTally.isAssistantTokenCountEstimated}
          />
          <PapelizUsageViewTotalRow
            usageTotalLabel="Output tokens"
            usageTotalCount={vaultTokenUsageTally.assistantOutputTokenCount}
            isUsageTotalEstimated={vaultTokenUsageTally.isAssistantTokenCountEstimated}
          />
          <PapelizUsageViewTotalRow usageTotalLabel="Requests" usageTotalCount={vaultTokenUsageTally.assistantRequestCount} isUsageTotalEstimated={false} />
          <div className="flex items-baseline justify-between gap-3 px-2 py-1 text-sm">
            <dt className="text-papeliz-ink-muted">Cost</dt>
            <dd className="text-right font-semibold tabular-nums">
              {/* A subscription's requests are on the person's plan; the rest are priced as before. */}
              {vaultSubscriptionProgramNames.length > 0 && (
                <span className="block">
                  On your plan
                  <small className="block text-[11px] font-normal text-papeliz-ink-subtle">{vaultSubscriptionProgramNames.join(', ')}</small>
                </span>
              )}
              {vaultAddedUpCost !== null ? (
                <span className="block">{describePapelizAssistantAddedUpCost(vaultAddedUpCost)}</span>
              ) : (
                (vaultSubscriptionProgramNames.length === 0 || vaultPricedModelTokenUsageTallies.length > 0) && (
                  <span className="block font-normal text-papeliz-ink-subtle">No prices yet</span>
                )
              )}
            </dd>
          </div>
        </dl>
      </section>

      <section aria-label="By Model">
        <PapelizUsageViewSectionHeading>By Model</PapelizUsageViewSectionHeading>
        <ul className="flex flex-col">
          {vaultModelTokenUsageTallies.map((modelTokenUsageTally) => (
            <PapelizUsageViewModelRow key={modelTokenUsageTally.providerModelName} modelTokenUsageTally={modelTokenUsageTally} />
          ))}
        </ul>
      </section>

      <PapelizUsageViewSubscriptionPlanSections />

      {inlineEditsTokenUsageTally.assistantRequestCount > 0 && (
        <section aria-label="Inline Edits">
          <PapelizUsageViewSectionHeading>Inline Edits</PapelizUsageViewSectionHeading>
          <p className="px-2 py-1 text-sm text-papeliz-ink-muted tabular-nums">
            {describeAssistantTokenUsageTally(inlineEditsTokenUsageTally, true)}
            {inlineEditsAddedUpCost !== null && ` · ${describePapelizAssistantAddedUpCost(inlineEditsAddedUpCost)}`}
          </p>
        </section>
      )}

      {olderChatSessionsNotice}
      {usageFiguresNotice}
      {vaultSubscriptionProgramNames.length > 0 && (
        <p className="px-2 text-xs leading-relaxed text-papeliz-ink-subtle">
          On a subscription, tokens are the program’s own counts where it reports them. There’s no price per token, because your plan covers them.
        </p>
      )}
    </div>
  )
}
