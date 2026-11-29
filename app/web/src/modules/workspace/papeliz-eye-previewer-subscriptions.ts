import type { StoreApi } from 'zustand'
import { usePapelizAssistantChatPreviewStore } from '../assistant/papeliz-assistant-chat-preview-store'
import { requestPapelizComposerModelMenu } from '../assistant/papeliz-assistant-composer'
import { usePapelizAssistantConversationStore, type PapelizAssistantChatEntry } from '../assistant/papeliz-assistant-conversation-store'
import { usePapelizAssistantPanelUiStore } from '../assistant/papeliz-assistant-panel-ui-store'
import { usePapelizAssistantProviderEditorPreviewStore } from '../assistant/papeliz-assistant-provider-editor-preview-store'
import { usePapelizAssistantProviderSettingsStore, type PapelizAssistantProviderSettingsRecord } from '../assistant/papeliz-assistant-provider-settings-store'
import { usePapelizAssistantSubscriptionStatusStore, type PapelizSubscriptionProgramStatusEntry } from '../assistant/papeliz-assistant-subscription-status-store'
import { usePapelizAssistantSubscriptionPlanWindowsStore, type PapelizSubscriptionPlanWindowReading } from '../assistant/papeliz-assistant-subscription-turn'
import { buildPapelizSubscriptionModelTallyName, type PapelizChatSessionTokenUsage } from '../assistant/papeliz-assistant-token-usage'
import type { PapelizSubscriptionCheckName, PapelizSubscriptionProgramId } from '../desktop/papeliz-desktop-subscriptions-contract'
import { takeNextPapelizEyePreviewerProviderEditorPreviewNumber } from './papeliz-eye-previewer-assistant'
import {
  buildPapelizEyePreviewerSubscriptionProgramStatus,
  papelizEyePreviewerChosenProgramFilePaths,
  papelizEyePreviewerSubscriptionCheckFailureText,
  setPapelizEyePreviewerSubscriptionProgramLooks,
  type PapelizEyePreviewerSubscriptionProgramLook,
} from './papeliz-eye-previewer-subscription-programs'

// The eye previewer's subscription looks in Papeliz for Windows (development builds only, papeliz-workspace-eye-previewer.ts):
// Settings › AI Provider's subscription settings, Saved Providers' rows, and the chat answering through Codex or Muse Code.
// Every check and answer goes to the stand-in programs (papeliz-eye-previewer-subscription-programs.ts), never a real
// one, and every send from the chat only says it's a preview.

export type PapelizEyePreviewerSubscriptionLook =
  | 'status-checking'
  | 'status-ready'
  | 'status-not-found'
  | 'status-not-found-at-chosen-location'
  | 'status-not-signed-in'
  | 'status-version-not-supported'
  | 'status-did-not-start'
  | 'status-plan-limit-reached'
  | 'status-own-tools-off-failed'
  | 'status-could-not-check'
  | 'checks-from-failed-answer'
  | 'advanced'
  | 'advanced-chosen-places'
  | 'remove-question'
  | 'add-checking'
  | 'add-not-ready'
  | 'add-ready'
  | 'saved-rows-ready'
  | 'saved-rows-problems'
  | 'saved-rows-not-checked'
  | 'first-use'
  | 'first-use-muse-code'
  | 'plan-line'
  | 'plan-line-limit-reached'
  | 'answering'
  | 'answer-failed'
  | 'answer-plan-limit'
  | 'ring-card'
  | 'model-menu'
  | 'usage-plan'
  | 'inline-edit'

export interface PapelizEyePreviewerSubscriptionContext {
  createPreviewChatEntryId: () => string
  setOutsideStoreStateForPreview: <OutsideStoreState extends object>(outsideStore: StoreApi<OutsideStoreState>, previewStoreState: Partial<OutsideStoreState>) => void
}

// The looks Settings › AI Provider shows, with its page open; the rest are the chat's, inline edit's and Usage's.
export function isPapelizEyePreviewerSubscriptionSettingsLook(subscriptionLook: PapelizEyePreviewerSubscriptionLook): boolean {
  return subscriptionLook.startsWith('status-') || subscriptionLook.startsWith('add-') || subscriptionLook.startsWith('saved-rows-') || ['checks-from-failed-answer', 'advanced', 'advanced-chosen-places', 'remove-question'].includes(subscriptionLook)
}

const papelizEyePreviewerSubscriptionProviderIds: Readonly<Record<PapelizSubscriptionProgramId, string>> = {
  codex: 'codex-subscription',
  muse: 'muse-code-subscription',
  grok: 'grok-build-subscription',
  opencode: 'opencode-subscription',
}
const papelizEyePreviewerSubscriptionProgramNames: Readonly<Record<PapelizSubscriptionProgramId, string>> = {
  codex: 'Codex',
  muse: 'Muse Code',
  grok: 'Grok Build',
  opencode: 'OpenCode',
}
const papelizEyePreviewerQuestionText = 'How often should I water the tomatoes?'
// The context window Codex reports, so the ring has a size to fill.
const papelizEyePreviewerSubscriptionContextWindowTokenCount = 272_000

// A saved subscription, as Add Provider saves it: its program picks the model.
function createPreviewSubscriptionRecord(
  subscriptionProgramId: PapelizSubscriptionProgramId,
  subscriptionProgramPlaces: { chosenProgramFilePath: string | null; programProfileFolderPath: string | null } = { chosenProgramFilePath: null, programProfileFolderPath: null },
): PapelizAssistantProviderSettingsRecord {
  return {
    papelizAssistantProviderId: papelizEyePreviewerSubscriptionProviderIds[subscriptionProgramId],
    papelizAssistantProviderKind: 'subscription',
    providerBaseUrl: '',
    providerApiKey: '',
    enabledProviderModelNames: [papelizEyePreviewerSubscriptionProgramNames[subscriptionProgramId]],
    subscriptionProgramId,
    subscriptionProgramSettings: { ...subscriptionProgramPlaces, answerTimeLimitSeconds: null, contextWindowTokenCountOverride: null },
  }
}

// A program's status entry in a look, as a check that ran would leave it.
function createPreviewStatusEntry(subscriptionProgramId: PapelizSubscriptionProgramId, subscriptionProgramLook: PapelizEyePreviewerSubscriptionProgramLook): PapelizSubscriptionProgramStatusEntry {
  return {
    isSubscriptionStatusReading: subscriptionProgramLook === 'checking',
    subscriptionProgramStatus: buildPapelizEyePreviewerSubscriptionProgramStatus(subscriptionProgramId, subscriptionProgramLook),
    subscriptionStatusReadFailureText: subscriptionProgramLook === 'could-not-check' ? papelizEyePreviewerSubscriptionCheckFailureText : null,
  }
}

// One limit window as Codex reports it: how much is used, and a reset two hours away (this week's, three days away).
function createPreviewPlanWindow(subscriptionPlanWindowKind: PapelizSubscriptionPlanWindowReading['subscriptionPlanWindowKind'], planWindowUsedPercent: number): PapelizSubscriptionPlanWindowReading {
  const previewNow = Date.now()
  return {
    subscriptionPlanWindowKind,
    planWindowUsedPercent,
    planWindowResetsAt: previewNow + (subscriptionPlanWindowKind === 'five-hour' ? 2 * 60 * 60_000 : 3 * 24 * 60 * 60_000),
    planWindowReportedAt: previewNow,
  }
}

// What a chat answered on the plan has used: the requests kept under the program's plan, and how full the context is.
function createPreviewSubscriptionTokenUsage(subscriptionProgramId: PapelizSubscriptionProgramId, contextTokenCount: number): PapelizChatSessionTokenUsage {
  const tokenUsageTally = { assistantInputTokenCount: Math.round(contextTokenCount * 2.4), assistantOutputTokenCount: 2_600, assistantRequestCount: 4, isAssistantTokenCountEstimated: false }
  return {
    chatSessionTokenUsageTally: tokenUsageTally,
    chatSessionModelTokenUsageTallies: [{ ...tokenUsageTally, providerModelName: buildPapelizSubscriptionModelTallyName(subscriptionProgramId, null) }],
    chatSessionContextTokenCount: contextTokenCount,
    isChatSessionContextTokenCountEstimated: false,
  }
}

// The status look each look has Codex in: the settings looks are about it, and a failed answer's Open Checks shows the
// check that failed.
const papelizEyePreviewerCodexLooksBySubscriptionLook: Partial<Record<PapelizEyePreviewerSubscriptionLook, PapelizEyePreviewerSubscriptionProgramLook>> = {
  'status-checking': 'checking',
  'status-ready': 'ready',
  'status-not-found': 'not-found',
  'status-not-found-at-chosen-location': 'not-found-at-chosen-location',
  'status-not-signed-in': 'not-signed-in',
  'status-version-not-supported': 'version-not-supported',
  'status-did-not-start': 'did-not-start',
  'status-plan-limit-reached': 'plan-limit-reached',
  'status-own-tools-off-failed': 'own-tools-off-failed',
  'status-could-not-check': 'could-not-check',
  'checks-from-failed-answer': 'turn-failed',
  advanced: 'ready',
  'advanced-chosen-places': 'ready',
  'remove-question': 'ready',
  'add-checking': 'checking',
  'add-not-ready': 'not-signed-in',
  'add-ready': 'ready',
  'saved-rows-ready': 'ready',
  'saved-rows-problems': 'plan-limit-reached',
  'saved-rows-not-checked': 'checking',
  'plan-line-limit-reached': 'plan-limit-reached',
  'answer-failed': 'turn-failed',
  'answer-plan-limit': 'plan-limit-reached',
  'model-menu': 'plan-limit-reached',
}
// Muse Code's look beside Codex in Saved Providers' rows.
const papelizEyePreviewerMuseCodeLooksBySavedRowsLook: Partial<Record<PapelizEyePreviewerSubscriptionLook, PapelizEyePreviewerSubscriptionProgramLook>> = {
  'saved-rows-ready': 'not-signed-in',
  'saved-rows-problems': 'did-not-start',
  'saved-rows-not-checked': 'sign-in-not-confirmed',
}

export async function holdPapelizEyePreviewerSubscription(subscriptionLook: PapelizEyePreviewerSubscriptionLook, subscriptionContext: PapelizEyePreviewerSubscriptionContext): Promise<void> {
  const { createPreviewChatEntryId, setOutsideStoreStateForPreview } = subscriptionContext
  const providerSettingsState = usePapelizAssistantProviderSettingsStore.getState()
  const madeUpApiKeyProviderId = providerSettingsState.activeAssistantProviderId
  const isMuseCodeAnswering = subscriptionLook === 'first-use-muse-code'
  const answeringProgramId: PapelizSubscriptionProgramId = isMuseCodeAnswering ? 'muse' : 'codex'
  const answeringProgramName = papelizEyePreviewerSubscriptionProgramNames[answeringProgramId]
  const isSettingsLook = isPapelizEyePreviewerSubscriptionSettingsLook(subscriptionLook)
  const isAddLook = subscriptionLook.startsWith('add-')
  const isSavedRowsLook = subscriptionLook.startsWith('saved-rows-')

  // Each program checks as the look says, and the status Settings shows is the one that check gives.
  const codexLook = papelizEyePreviewerCodexLooksBySubscriptionLook[subscriptionLook] ?? 'ready'
  const museCodeLook = papelizEyePreviewerMuseCodeLooksBySavedRowsLook[subscriptionLook] ?? 'ready'
  setPapelizEyePreviewerSubscriptionProgramLooks({ codex: codexLook, muse: museCodeLook })
  setOutsideStoreStateForPreview(usePapelizAssistantSubscriptionStatusStore, {
    subscriptionProgramStatusByProgramId: isAddLook
      ? {}
      : subscriptionLook === 'saved-rows-not-checked'
        ? { muse: createPreviewStatusEntry('muse', museCodeLook) }
        : { codex: createPreviewStatusEntry('codex', codexLook), ...(isSavedRowsLook ? { muse: createPreviewStatusEntry('muse', museCodeLook) } : {}) },
    subscriptionChecksOpenRequest: null,
  })

  // The plan's windows Codex last reported, and its context window.
  const codexPlanWindows = (() => {
    switch (subscriptionLook) {
      case 'plan-line-limit-reached':
      case 'answer-plan-limit':
      case 'model-menu':
      case 'saved-rows-problems':
      case 'status-plan-limit-reached':
        return [createPreviewPlanWindow('five-hour', 100), createPreviewPlanWindow('weekly', 64)]
      case 'first-use':
      case 'first-use-muse-code':
        return undefined
      default:
        return [createPreviewPlanWindow('five-hour', 40), createPreviewPlanWindow('weekly', 12)]
    }
  })()
  setOutsideStoreStateForPreview(usePapelizAssistantSubscriptionPlanWindowsStore, {
    subscriptionPlanWindowsByProgramId: codexPlanWindows === undefined ? {} : { codex: codexPlanWindows },
    subscriptionContextWindowTokenCountByProgramId: { codex: papelizEyePreviewerSubscriptionContextWindowTokenCount },
  })

  // The saved providers: the made-up API key provider, with Codex (and Muse Code for Saved Providers' rows and the
  // Muse Code card) saved beside it. Add Provider's looks have Codex not saved yet.
  const savedSubscriptionRecords: Record<string, PapelizAssistantProviderSettingsRecord> = isAddLook
    ? {}
    : {
        'codex-subscription': createPreviewSubscriptionRecord(
          'codex',
          subscriptionLook === 'advanced-chosen-places' || subscriptionLook === 'status-not-found-at-chosen-location'
            ? {
                chosenProgramFilePath: papelizEyePreviewerChosenProgramFilePaths.codex,
                programProfileFolderPath: subscriptionLook === 'advanced-chosen-places' ? 'D:\\Codex Profiles\\Work' : null,
              }
            : undefined,
        ),
        ...(isSavedRowsLook || isMuseCodeAnswering || subscriptionLook === 'model-menu' ? { 'muse-code-subscription': createPreviewSubscriptionRecord('muse') } : {}),
      }
  const previewNow = Date.now()
  setOutsideStoreStateForPreview(usePapelizAssistantProviderSettingsStore, {
    providerSettingsByProviderId: { ...providerSettingsState.providerSettingsByProviderId, ...savedSubscriptionRecords },
    // The chat's looks answer through the program; Settings' keep the made-up API key provider picked.
    activeAssistantProviderId: isSettingsLook ? madeUpApiKeyProviderId : papelizEyePreviewerSubscriptionProviderIds[answeringProgramId],
    // The first-use card shows only where it's the look.
    subscriptionFirstUseNoticeSeenAtByProgramId:
      subscriptionLook === 'first-use' || isMuseCodeAnswering ? {} : { codex: previewNow, muse: previewNow, grok: previewNow, opencode: previewNow },
  })

  if (isSettingsLook) {
    if (isSavedRowsLook) return
    setOutsideStoreStateForPreview(usePapelizAssistantProviderEditorPreviewStore, {
      heldProviderEditorPreview: {
        providerEditorPreviewNumber: takeNextPapelizEyePreviewerProviderEditorPreviewNumber(),
        previewProviderEditorRequest: isAddLook
          ? { providerEditorKind: 'add' }
          : {
              providerEditorKind: 'edit',
              papelizAssistantProviderId: 'codex-subscription',
              // Checks open on every status, and from a failed answer with its check marked.
              isSubscriptionChecksOpenAtStart: subscriptionLook.startsWith('status-') || subscriptionLook === 'checks-from-failed-answer',
              highlightedSubscriptionCheckName: subscriptionLook === 'checks-from-failed-answer' ? ('turn' satisfies PapelizSubscriptionCheckName) : null,
            },
        isProviderPickerShownFirst: false,
        ...(isAddLook ? { firstChosenProviderIdForAdd: 'codex-subscription' } : {}),
        firstProviderApiKey: '',
        firstProviderCheckState: { providerCheckKind: 'idle' },
        isAdvancedOpenFirst: subscriptionLook === 'advanced' || subscriptionLook === 'advanced-chosen-places',
        isRemovalQuestionOpenFirst: subscriptionLook === 'remove-question',
      },
    })
    return
  }

  // The chat, answering through the program.
  const questionEntry = (): PapelizAssistantChatEntry => ({
    chatEntryId: createPreviewChatEntryId(),
    chatEntryKind: 'user-message',
    chatEntryText: papelizEyePreviewerQuestionText,
    chatEntryContextLabel: 'Garden plan',
  })
  const answerEntry = (chatEntryText: string, isChatEntryStreaming = false): PapelizAssistantChatEntry => ({
    chatEntryId: createPreviewChatEntryId(),
    chatEntryKind: 'assistant-message',
    chatEntryText,
    isChatEntryStreaming,
    assistantReplyProviderModelName: answeringProgramName,
  })
  const setChat = (chatState: Partial<ReturnType<typeof usePapelizAssistantConversationStore.getState>>) => usePapelizAssistantConversationStore.setState(chatState)
  // A failed answer's card: the program, the check that failed, and Try Again on it.
  const showFailedAnswer = (subscriptionCheckName: PapelizSubscriptionCheckName, turnFailureDetail: string) => {
    const failedAnswerChatEntryId = createPreviewChatEntryId()
    setChat({
      chatEntries: [
        questionEntry(),
        {
          chatEntryId: failedAnswerChatEntryId,
          chatEntryKind: 'notice',
          chatEntryText: `${answeringProgramName} stopped.`,
          isChatEntryError: true,
          subscriptionTurnFailure: { subscriptionProgramId: answeringProgramId, subscriptionCheckName, turnFailureDetail, wereVaultNotesChangedInTurn: false },
        },
      ],
      retryableAssistantErrorChatEntryId: failedAnswerChatEntryId,
    })
  }
  const answeredChat = { chatEntries: [questionEntry(), answerEntry('Your **Garden plan** says to water deeply **twice a week**, early in the morning.')], chatSessionTokenUsage: createPreviewSubscriptionTokenUsage(answeringProgramId, 18_400) }
  switch (subscriptionLook) {
    case 'first-use':
    case 'first-use-muse-code':
    case 'inline-edit':
      break
    case 'plan-line':
    case 'plan-line-limit-reached':
      setChat(answeredChat)
      break
    // The box says a message waits for the answer to end, as a program reads nothing mid-turn.
    case 'answering':
      setChat({ isAssistantRunning: true, chatEntries: [questionEntry(), answerEntry('Your **Garden plan** says to water', true)] })
      break
    case 'answer-failed':
      showFailedAnswer('turn', 'Codex ended the turn without an answer')
      break
    case 'answer-plan-limit':
      showFailedAnswer('usage', 'the 5-hour window is at 100%')
      break
    case 'ring-card':
      setChat(answeredChat)
      setOutsideStoreStateForPreview(usePapelizAssistantChatPreviewStore, { heldAssistantChatPreview: { isContextWindowCardPinnedFirst: true } })
      break
    // The model menu with Codex at its limit, greyed, beside the made-up API key provider and Muse Code.
    case 'model-menu':
      setChat(answeredChat)
      setOutsideStoreStateForPreview(usePapelizAssistantProviderSettingsStore, { activeAssistantProviderId: madeUpApiKeyProviderId })
      await new Promise((resolveFrame) => requestAnimationFrame(() => resolveFrame(undefined)))
      requestPapelizComposerModelMenu()
      break
    case 'usage-plan':
      setChat({ chatSessionTokenUsage: createPreviewSubscriptionTokenUsage('codex', 18_400) })
      setOutsideStoreStateForPreview(usePapelizAssistantPanelUiStore, { assistantPanelTab: 'usage' })
      break
  }
}
