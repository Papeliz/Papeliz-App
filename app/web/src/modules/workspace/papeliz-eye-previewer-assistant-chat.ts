import type { StoreApi } from 'zustand'
import { formatPapelizChatSessionFile, papelizChatSessionsFolderName, type PapelizChatSession } from '../assistant/papeliz-assistant-chat-session-files'
import { usePapelizChatImagineStore } from '../assistant/papeliz-assistant-chat-imagine-store'
import { usePapelizAssistantChatPreviewStore } from '../assistant/papeliz-assistant-chat-preview-store'
import { describePapelizAssistantContextChoiceAboutLabel, type PapelizAssistantContextChoice } from '../assistant/papeliz-assistant-context-choice'
import { usePapelizImagineStore } from '../assistant/papeliz-assistant-imagine-store'
import { requestPapelizComposerModelMenu } from '../assistant/papeliz-assistant-composer'
import { usePapelizAssistantConversationStore, type PapelizAssistantChatEntry, type PapelizAssistantProposal } from '../assistant/papeliz-assistant-conversation-store'
import { usePapelizAssistantPanelUiStore } from '../assistant/papeliz-assistant-panel-ui-store'
import { usePapelizAssistantProviderSettingsStore } from '../assistant/papeliz-assistant-provider-settings-store'
import { usePapelizAssistantRunOptionsStore } from '../assistant/papeliz-assistant-run-options-store'
import type { PapelizChatSessionTokenUsage } from '../assistant/papeliz-assistant-token-usage'
import { createPapelizEyePreviewerDrawnPictures, createPapelizEyePreviewerPlanDocument } from './papeliz-eye-previewer-assistant'
import { usePapelizWorkspaceStore } from './papeliz-workspace-store'

// The eye previewer's chat box, conversation, ring, Focus mode, Sessions and Usage looks (development builds only,
// papeliz-workspace-eye-previewer.ts). Every send from them only says it's a preview, and the saved chats Sessions and
// Usage list are made-up notes in the made-up vault.

export type PapelizEyePreviewerAssistantChatLook =
  | 'no-note-open'
  | 'half-set-up'
  | 'mode-write'
  | 'write-bypass'
  | 'sees-whole-vault'
  | 'sees-open-notes'
  | 'typed'
  | 'steer-or-queue'
  | 'queued'
  | 'files-waiting'
  | 'selection'
  | 'model-menu'
  | 'no-model-on'
  | 'imagine-tab-plan-building'
  | 'imagine-tab-plan-waiting'
  | 'waiting-for-reply'
  | 'message-kinds'
  | 'look-ups-failed'
  | 'not-a-plan'
  | 'stopped-after-many-steps'
  | 'stopped'
  | 'error-retry'
  | 'error-not-found'
  | 'error-cannot-reach'
  | 'question'
  | 'questions-several'
  | 'question-in-plan'
  | 'question-answered'
  | 'questions-answered'
  | 'questions-skipped'
  | 'delete-proposal'
  | 'proposals-decided'
  | 'proposal-shown-whole'
  | 'ring-roomy'
  | 'ring-filling'
  | 'ring-nearly-full'
  | 'ring-card-open'
  | 'ring-window-unknown'
  | 'focus-answer'
  | 'focus-waiting'
  | 'sessions-empty'
  | 'sessions-listed'
  | 'sessions-reply-running'
  | 'usage-empty'
  | 'usage-figures'
  | 'context-labels'
  | 'chat-picture-making'
  | 'chat-picture-failed'
  | 'chat-picture-made'
  | 'chat-picture-older'
  | 'answer-web-picture'
  | 'model-chip-contributor'
  | 'sessions-reading'
  | 'usage-reading'

export interface PapelizEyePreviewerAssistantChatContext {
  createPreviewChatEntryId: () => string
  previewAssistantProposals: readonly PapelizAssistantProposal[]
  activePreviewProviderId: string
  activePreviewProviderModelName: string
  activeNoteRelativePath: string
  setOutsideStoreStateForPreview: <OutsideStoreState extends object>(outsideStore: StoreApi<OutsideStoreState>, previewStoreState: Partial<OutsideStoreState>) => void
}

const papelizEyePreviewerQuestionText = 'How often should I water the tomatoes?'
// The context window the made-up provider's model is given, so the ring has a size to fill.
const papelizEyePreviewerContextWindowTokenCount = 128_000

function createPreviewTokenUsage(contextTokenCount: number, providerModelName: string): PapelizChatSessionTokenUsage {
  const tokenUsageTally = { assistantInputTokenCount: Math.round(contextTokenCount * 2.6), assistantOutputTokenCount: 4_180, assistantRequestCount: 6, isAssistantTokenCountEstimated: false }
  return {
    chatSessionTokenUsageTally: tokenUsageTally,
    chatSessionModelTokenUsageTallies: [{ ...tokenUsageTally, providerModelName }],
    chatSessionContextTokenCount: contextTokenCount,
    isChatSessionContextTokenCountEstimated: false,
  }
}

// Two saved chats in the made-up vault's `.csessions/`, for Sessions and Usage: one from today, one from yesterday.
export function createPapelizEyePreviewerChatSessionNotes(providerModelName: string): Array<{ vaultNoteRelativePath: string; vaultNoteText: string }> {
  const previewNow = Date.now()
  const previewChatSessions: PapelizChatSession[] = [
    {
      papelizChatSessionId: 'papeliz-eye-previewer-chat-session-watering',
      chatSessionTitle: 'Watering the tomatoes',
      chatSessionCreatedAt: new Date(previewNow - 40 * 60_000).toISOString(),
      chatSessionUpdatedAt: new Date(previewNow - 30 * 60_000).toISOString(),
      chatSessionModelName: providerModelName,
      chatSessionMessages: [
        { chatSessionMessageRole: 'user', chatSessionMessageText: papelizEyePreviewerQuestionText },
        { chatSessionMessageRole: 'assistant', chatSessionMessageText: 'Deeply, twice a week, early in the morning.', assistantReplyProviderModelName: providerModelName },
      ],
      chatSessionTokenUsage: createPreviewTokenUsage(3_100, providerModelName),
    },
    {
      papelizChatSessionId: 'papeliz-eye-previewer-chat-session-reading',
      chatSessionTitle: 'Books for the winter',
      chatSessionCreatedAt: new Date(previewNow - 26 * 60 * 60_000).toISOString(),
      chatSessionUpdatedAt: new Date(previewNow - 25 * 60 * 60_000).toISOString(),
      chatSessionModelName: providerModelName,
      chatSessionMessages: [
        { chatSessionMessageRole: 'user', chatSessionMessageText: 'What should I read next from my Reading list?' },
        { chatSessionMessageRole: 'assistant', chatSessionMessageText: 'Start with the gardening book, then the novel.', assistantReplyProviderModelName: providerModelName },
      ],
      chatSessionTokenUsage: createPreviewTokenUsage(8_400, providerModelName),
    },
  ]
  return previewChatSessions.map((previewChatSession) => ({
    vaultNoteRelativePath: `${papelizChatSessionsFolderName}/${previewChatSession.chatSessionTitle}.md`,
    vaultNoteText: formatPapelizChatSessionFile(previewChatSession),
  }))
}

// A tiny picture for a file waiting to go: a blue square, as a `data:` URL.
const papelizEyePreviewerAttachmentPictureDataUrl =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEUlEQVR4nGNgYGD4z4AJsAsCAEh8AQe8lTj8AAAAAElFTkSuQmCC'

function waitForNextFrame(): Promise<void> {
  return new Promise((resolveFrame) => requestAnimationFrame(() => resolveFrame()))
}

// Gives back what lets go of a look's made-up pictures, for the looks that have some.
export async function holdPapelizEyePreviewerAssistantChat(chatLook: PapelizEyePreviewerAssistantChatLook, chatContext: PapelizEyePreviewerAssistantChatContext): Promise<(() => void) | void> {
  const { createPreviewChatEntryId, setOutsideStoreStateForPreview, activePreviewProviderModelName } = chatContext
  const questionEntries = (): PapelizAssistantChatEntry[] => [
    { chatEntryId: createPreviewChatEntryId(), chatEntryKind: 'user-message', chatEntryText: papelizEyePreviewerQuestionText, chatEntryContextLabel: 'Garden plan' },
  ]
  const answerEntry = (chatEntryText: string, isChatEntryStreaming = false): PapelizAssistantChatEntry => ({
    chatEntryId: createPreviewChatEntryId(),
    chatEntryKind: 'assistant-message',
    chatEntryText,
    isChatEntryStreaming,
    assistantReplyProviderModelName: activePreviewProviderModelName,
  })
  const noticeEntry = (chatEntryText: string, isChatEntryError: boolean): PapelizAssistantChatEntry => ({
    chatEntryId: createPreviewChatEntryId(),
    chatEntryKind: 'notice',
    chatEntryText,
    isChatEntryError,
  })
  const setChat = (chatState: Partial<ReturnType<typeof usePapelizAssistantConversationStore.getState>>) => usePapelizAssistantConversationStore.setState(chatState)
  const setActiveProviderRecord = (providerRecordChanges: Record<string, unknown>) => {
    const providerSettingsState = usePapelizAssistantProviderSettingsStore.getState()
    const activeProviderRecord = providerSettingsState.providerSettingsByProviderId[chatContext.activePreviewProviderId]
    if (activeProviderRecord === undefined) return
    usePapelizAssistantProviderSettingsStore.setState({
      providerSettingsByProviderId: { ...providerSettingsState.providerSettingsByProviderId, [chatContext.activePreviewProviderId]: { ...activeProviderRecord, ...providerRecordChanges } },
    })
  }
  const showRing = (contextTokenCount: number) => {
    setActiveProviderRecord({ providerContextWindowTokenCount: papelizEyePreviewerContextWindowTokenCount })
    setChat({ chatEntries: [...questionEntries(), answerEntry('Deeply, twice a week, early in the morning.')], chatSessionTokenUsage: createPreviewTokenUsage(contextTokenCount, activePreviewProviderModelName) })
  }
  const questionCard = (questionCount: number, questionAnswerTexts: string[] | null, extraFields: Record<string, unknown> = {}): PapelizAssistantChatEntry => {
    const previewQuestions = [
      { questionText: 'Which bed should the plan start with?', questionTopic: 'First bed', answerOptionTexts: ['The middle bed', 'The north bed', 'The south bed'] },
      { questionText: 'How often can you water?', questionTopic: 'How often', answerOptionTexts: ['Every day', 'Twice a week', 'Once a week'] },
      { questionText: 'Where should the plan be kept?', questionTopic: 'Where', answerOptionTexts: ['In Projects', 'In a Garden folder'] },
    ].slice(0, questionCount)
    return {
      chatEntryId: createPreviewChatEntryId(),
      chatEntryKind: 'question',
      assistantQuestions: previewQuestions,
      questionAnswerTexts,
      questionAnswerText: questionAnswerTexts === null ? null : questionAnswerTexts.join('\n'),
      ...extraFields,
    } as PapelizAssistantChatEntry
  }

  switch (chatLook) {
    // Messages about open notes, a folder and some chosen notes, each labelled as the chat labels it; the last is about
    // the whole vault, which has no label.
    case 'context-labels': {
      const contextLabelEntries = (
        [
          [{ assistantContextMode: 'open-notes', contextSelectedNoteRelativePaths: [], contextFolderRelativePath: null }, ['Projects/Garden plan.md', 'Inbox.md', 'Start here.md'], 'Which of these open notes mention tomatoes?'],
          [{ assistantContextMode: 'folder', contextSelectedNoteRelativePaths: [], contextFolderRelativePath: 'Projects' }, ['Projects/Garden plan.md', 'Projects/Reading list.md'], 'What’s left to do in Projects?'],
          [{ assistantContextMode: 'selected-notes', contextSelectedNoteRelativePaths: ['Projects/Garden plan.md', 'Inbox.md'], contextFolderRelativePath: null }, ['Projects/Garden plan.md', 'Inbox.md'], 'Compare these two notes.'],
          [{ assistantContextMode: 'whole-vault', contextSelectedNoteRelativePaths: [], contextFolderRelativePath: null }, [], 'Where do I keep my seed list?'],
        ] satisfies Array<readonly [PapelizAssistantContextChoice, readonly string[], string]>
      ).flatMap(([contextChoice, contextNoteRelativePaths, questionText]: readonly [PapelizAssistantContextChoice, readonly string[], string]): PapelizAssistantChatEntry[] => [
        {
          chatEntryId: createPreviewChatEntryId(),
          chatEntryKind: 'user-message',
          chatEntryText: questionText,
          chatEntryContextLabel: describePapelizAssistantContextChoiceAboutLabel(contextChoice, contextNoteRelativePaths),
        } as PapelizAssistantChatEntry,
        answerEntry('Here’s what I found in your notes.'),
      ])
      setChat({ chatEntries: contextLabelEntries })
      break
    }
    // A picture asked for from the chat box: being made, failed, made, and one from an earlier chat this page no longer
    // holds. Nothing is drawn by a model: the made pictures are a few pixels made here.
    case 'chat-picture-making':
    case 'chat-picture-failed':
    case 'chat-picture-made':
    case 'chat-picture-older': {
      const chatImagineRunId = 'papeliz-eye-previewer-chat-imagine-run'
      const chatImaginePromptText = 'A watercolour of the middle bed in July'
      const previewObjectUrls: string[] = []
      const drawnPictures = chatLook === 'chat-picture-made' ? await createPapelizEyePreviewerDrawnPictures(previewObjectUrls) : []
      if (drawnPictures.length > 0) setOutsideStoreStateForPreview(usePapelizImagineStore, { imaginePictures: drawnPictures })
      setOutsideStoreStateForPreview(usePapelizChatImagineStore, {
        chatImagineRunsById:
          chatLook === 'chat-picture-older'
            ? {}
            : {
                [chatImagineRunId]: {
                  chatImagineRunId,
                  imaginePromptText: chatImaginePromptText,
                  chatImagineRunStage: chatLook === 'chat-picture-making' ? 'making' : chatLook === 'chat-picture-failed' ? 'failed' : 'made',
                  imaginePictureIds: drawnPictures.map((drawnPicture) => drawnPicture.imaginePictureId),
                  chatImagineRunProblem: chatLook === 'chat-picture-failed' ? 'The provider refused the API key (401).' : null,
                  imageModelLabel: 'muse-image-1 · Meta Model API',
                },
              },
      })
      setChat({ chatEntries: [{ chatEntryId: createPreviewChatEntryId(), chatEntryKind: 'imagine-pictures', chatImagineRunId, imaginePromptText: chatImaginePromptText }] })
      return () => {
        for (const previewObjectUrl of previewObjectUrls) URL.revokeObjectURL(previewObjectUrl)
      }
    }
    // An answer with a picture from the web: it waits behind Show. Its address is on this computer, on a port nothing
    // answers, so a press on Show reaches nothing outside.
    case 'answer-web-picture':
      setChat({
        chatEntries: [...questionEntries(), answerEntry('Here’s how the beds looked last year:\n\n![The middle bed in July](https://127.0.0.1:1/papeliz-eye-previewer/middle-bed-july.png)')],
      })
      break
    // A Contributor model with a long name: the chip's short name and its C tag.
    case 'model-chip-contributor': {
      const contributorModelName = 'muse-spark-1.3-contributor'
      setActiveProviderRecord({ enabledProviderModelNames: [contributorModelName, 'muse-spark-1.3'], providerModelName: contributorModelName })
      setOutsideStoreStateForPreview(usePapelizAssistantProviderSettingsStore, { activeAssistantProviderModelName: contributorModelName })
      break
    }
    // Sessions and Usage while the saved chats are still being read (the made-up vault never finishes reading them).
    case 'sessions-reading':
      setOutsideStoreStateForPreview(usePapelizAssistantPanelUiStore, { assistantPanelTab: 'sessions' })
      break
    case 'usage-reading':
      setOutsideStoreStateForPreview(usePapelizAssistantPanelUiStore, { assistantPanelTab: 'usage' })
      break
    case 'no-note-open':
    case 'sessions-empty':
    case 'usage-empty':
      break
    // A provider saved without its key: the card says what's missing.
    case 'half-set-up':
      setActiveProviderRecord({ providerApiKey: '' })
      break
    case 'mode-write':
      setOutsideStoreStateForPreview(usePapelizAssistantRunOptionsStore, { assistantMode: 'write' })
      break
    case 'write-bypass':
      setOutsideStoreStateForPreview(usePapelizAssistantRunOptionsStore, { assistantMode: 'write', assistantChangePermission: 'bypass-permission' })
      break
    case 'sees-whole-vault':
      setChat({ assistantContextMode: 'whole-vault' })
      break
    case 'sees-open-notes':
      setChat({ assistantContextMode: 'open-notes' })
      break
    case 'typed':
      setChat({ composerDraftText: 'Write down when to water each bed.' })
      break
    // Answering, with words typed: Queue and Steer.
    case 'steer-or-queue':
      setChat({ isAssistantRunning: true, chatEntries: [...questionEntries(), answerEntry('Your **Garden plan** says', true)], composerDraftText: 'And the beans?' })
      break
    case 'queued':
      setChat({
        isAssistantRunning: true,
        chatEntries: [...questionEntries(), answerEntry('Your **Garden plan** says', true)],
        queuedAssistantMessages: [
          { queuedMessageId: 'papeliz-eye-previewer-queued-1', queuedMessageText: 'And the beans?' },
          { queuedMessageId: 'papeliz-eye-previewer-queued-2', queuedMessageText: 'Add it to the plan.' },
        ],
      })
      break
    case 'files-waiting':
      setChat({
        pendingAssistantAttachments: [
          {
            assistantAttachmentId: 'papeliz-eye-previewer-attachment-picture',
            attachmentFileName: 'seed-tray.png',
            attachmentKind: 'image',
            attachmentImageDataUrl: papelizEyePreviewerAttachmentPictureDataUrl,
            attachmentFileText: null,
            attachmentFileBlob: new Blob([], { type: 'image/png' }),
            savedAttachmentVaultFileRelativePath: null,
          },
          {
            assistantAttachmentId: 'papeliz-eye-previewer-attachment-file',
            attachmentFileName: 'watering-times.txt',
            attachmentKind: 'text-file',
            attachmentImageDataUrl: null,
            attachmentFileText: 'Tomatoes: twice a week',
            attachmentFileBlob: new Blob(['Tomatoes: twice a week'], { type: 'text/plain' }),
            savedAttachmentVaultFileRelativePath: null,
          },
        ],
      })
      break
    case 'selection':
      setChat({ pendingSelectionContext: { vaultNoteRelativePath: chatContext.activeNoteRelativePath, selectedText: 'Three raised beds along the south fence.' } })
      break
    case 'model-menu':
      requestPapelizComposerModelMenu()
      break
    // A provider with every model switched off: the chip opens Settings › AI Provider.
    case 'no-model-on':
      setActiveProviderRecord({ enabledProviderModelNames: [] })
      break
    // Imagine's tab chosen while a plan builds out of sight: the Notes tab's dot.
    case 'imagine-tab-plan-building':
    case 'imagine-tab-plan-waiting': {
      const buildingPlanDocument = createPapelizEyePreviewerPlanDocument(['done', chatLook === 'imagine-tab-plan-building' ? 'running' : 'needs-review', 'to-do'], 'building')
      setOutsideStoreStateForPreview(usePapelizAssistantRunOptionsStore, { assistantMode: 'plan' })
      setChat({
        isAssistantRunning: chatLook === 'imagine-tab-plan-building',
        chatEntries: [
          { chatEntryId: createPreviewChatEntryId(), chatEntryKind: 'user-message', chatEntryText: 'Plan a weekly watering routine for the garden.', chatEntryContextLabel: 'Garden plan' },
          { ...answerEntry(''), assistantMessageMode: 'plan', assistantPlanDocument: buildingPlanDocument } as PapelizAssistantChatEntry,
        ],
      })
      setOutsideStoreStateForPreview(usePapelizAssistantPanelUiStore, { assistantPanelTab: 'imagine' })
      break
    }
    case 'waiting-for-reply':
      setChat({ isAssistantRunning: true, chatEntries: [...questionEntries(), answerEntry('', true)] })
      break
    // A message about a selection, one with a picture and a file, and one typed while the answer ran.
    case 'message-kinds':
      setChat({
        chatEntries: [
          { chatEntryId: createPreviewChatEntryId(), chatEntryKind: 'user-message', chatEntryText: 'Is this enough water?', chatEntryContextLabel: 'Selection in Garden plan' },
          {
            chatEntryId: createPreviewChatEntryId(),
            chatEntryKind: 'user-message',
            chatEntryText: 'Here is the seed tray.',
            chatEntryContextLabel: 'Whole vault',
            userMessageAttachments: [
              {
                assistantAttachmentId: 'papeliz-eye-previewer-sent-picture',
                attachmentFileName: 'seed-tray.png',
                attachmentKind: 'image',
                attachmentImageDataUrl: papelizEyePreviewerAttachmentPictureDataUrl,
                attachmentFileText: null,
                attachmentFileBlob: new Blob([], { type: 'image/png' }),
                savedAttachmentVaultFileRelativePath: null,
              },
            ],
          },
          { chatEntryId: createPreviewChatEntryId(), chatEntryKind: 'user-message', chatEntryText: 'Only the middle bed, please.', chatEntryContextLabel: 'Garden plan', isSteeringMessage: true },
          answerEntry('Twice a week is enough for the middle bed.'),
        ],
      })
      break
    case 'look-ups-failed':
      setChat({
        chatEntries: [
          ...questionEntries(),
          { chatEntryId: createPreviewChatEntryId(), chatEntryKind: 'tool-activity', toolActivityKind: 'read', toolActivityLabel: 'Read', toolActivityVaultNoteRelativePaths: [chatContext.activeNoteRelativePath] },
          { chatEntryId: createPreviewChatEntryId(), chatEntryKind: 'tool-activity', toolActivityKind: 'failed', toolActivityLabel: 'Couldn’t read Watering', toolActivityVaultNoteRelativePaths: ['Projects/Watering.md'] },
          answerEntry('Your **Garden plan** says twice a week; there is no Watering note yet.'),
        ],
      })
      break
    // A question asked in Plan: the answer isn't a plan.
    case 'not-a-plan':
      setOutsideStoreStateForPreview(usePapelizAssistantRunOptionsStore, { assistantMode: 'plan' })
      setChat({ chatEntries: [...questionEntries(), { ...answerEntry('Twice a week, deeply, early in the morning.'), assistantMessageMode: 'plan' } as PapelizAssistantChatEntry] })
      break
    // The words the assistant uses when it stops after too many steps, and after Stop.
    case 'stopped-after-many-steps':
      setChat({ chatEntries: [...questionEntries(), answerEntry('Your **Garden plan** says'), noticeEntry('The assistant stopped after many steps. Ask it to continue if needed.', false)] })
      break
    case 'stopped':
      setChat({ chatEntries: [...questionEntries(), answerEntry('Your **Garden plan** says'), noticeEntry('Stopped.', false)] })
      break
    case 'error-retry': {
      const errorEntry = noticeEntry('The provider refused the API key (401).', true)
      setChat({ chatEntries: [...questionEntries(), errorEntry], retryableAssistantErrorChatEntryId: errorEntry.chatEntryId })
      break
    }
    // The provider client's words for a model that isn't there, and for an address a browser can't reach.
    case 'error-not-found':
      setChat({ chatEntries: [...questionEntries(), noticeEntry('The address or the model was not found (404).', true)] })
      break
    case 'error-cannot-reach':
      setChat({ chatEntries: [...questionEntries(), noticeEntry('Could not reach 127.0.0.1:1. Check the address, and that the provider accepts calls from a browser.', true)] })
      break
    case 'question':
      setChat({ chatEntries: [...questionEntries(), questionCard(1, null)] })
      break
    case 'questions-several':
      setChat({ chatEntries: [...questionEntries(), questionCard(3, null)] })
      break
    case 'question-in-plan':
      setOutsideStoreStateForPreview(usePapelizAssistantRunOptionsStore, { assistantMode: 'plan' })
      setChat({ chatEntries: [...questionEntries(), questionCard(3, null, { questionAskedInMode: 'plan' })] })
      break
    case 'question-answered':
      setChat({ chatEntries: [...questionEntries(), questionCard(1, ['The middle bed'])] })
      break
    case 'questions-answered':
      setChat({ chatEntries: [...questionEntries(), questionCard(3, ['The middle bed', 'Twice a week', 'In a Garden folder'])] })
      break
    case 'questions-skipped':
      setOutsideStoreStateForPreview(usePapelizAssistantRunOptionsStore, { assistantMode: 'plan' })
      setChat({ chatEntries: [...questionEntries(), questionCard(3, null, { questionAskedInMode: 'plan', wereQuestionsSkippedForPlan: true, questionAnswerText: 'Just plan it.' })] })
      break
    // A change that moves notes to the trash, waiting.
    case 'delete-proposal': {
      const trashProposal: PapelizAssistantProposal = {
        assistantProposalId: 'papeliz-eye-previewer-proposal-trash',
        assistantProposalKind: 'trash-entries',
        vaultNoteRelativePath: 'Inbox.md',
        proposalReason: 'Inbox and the old guides aren’t needed any more.',
        vaultNoteTextEdits: [],
        newVaultNoteText: '',
        originalVaultNoteText: '',
        trashedVaultEntryRelativePaths: ['Inbox.md', 'Guides'],
        proposalStatus: 'pending',
        proposalProblem: null,
      }
      setChat({
        assistantProposalsById: { [trashProposal.assistantProposalId]: trashProposal },
        chatEntries: [...questionEntries(), answerEntry('Here is the change. Nothing moves until you accept it.'), { chatEntryId: createPreviewChatEntryId(), chatEntryKind: 'proposal', assistantProposalId: trashProposal.assistantProposalId }],
      })
      break
    }
    // One change accepted, one rejected, and one that couldn't be applied.
    case 'proposals-decided': {
      const [editProposal, createProposal] = chatContext.previewAssistantProposals
      if (editProposal === undefined || createProposal === undefined) break
      const decidedProposals: PapelizAssistantProposal[] = [
        { ...editProposal, proposalStatus: 'accepted' },
        { ...createProposal, proposalStatus: 'rejected' },
        { ...editProposal, assistantProposalId: 'papeliz-eye-previewer-proposal-failed', proposalStatus: 'failed', proposalProblem: 'The note changed since. Ask again.' },
      ]
      setChat({
        assistantProposalsById: Object.fromEntries(decidedProposals.map((decidedProposal) => [decidedProposal.assistantProposalId, decidedProposal])),
        chatEntries: [
          ...questionEntries(),
          answerEntry('Here are three changes.'),
          ...decidedProposals.map((decidedProposal): PapelizAssistantChatEntry => ({ chatEntryId: createPreviewChatEntryId(), chatEntryKind: 'proposal', assistantProposalId: decidedProposal.assistantProposalId })),
        ],
      })
      break
    }
    // The waiting edit shown whole in the note's place.
    case 'proposal-shown-whole': {
      const [editProposal] = chatContext.previewAssistantProposals
      if (editProposal === undefined) break
      setChat({
        assistantProposalsById: { [editProposal.assistantProposalId]: editProposal },
        chatEntries: [...questionEntries(), answerEntry('Here is the change.'), { chatEntryId: createPreviewChatEntryId(), chatEntryKind: 'proposal', assistantProposalId: editProposal.assistantProposalId }],
      })
      usePapelizWorkspaceStore.getState().showAssistantProposalPreview({
        previewedAssistantProposalId: editProposal.assistantProposalId,
        previewedVaultNoteRelativePath: editProposal.vaultNoteRelativePath,
        previewedVaultNoteText: editProposal.newVaultNoteText,
      })
      break
    }
    case 'ring-roomy':
      showRing(24_000)
      break
    case 'ring-filling':
      showRing(90_000)
      break
    case 'ring-nearly-full':
      showRing(118_000)
      break
    case 'ring-card-open':
      showRing(24_000)
      setOutsideStoreStateForPreview(usePapelizAssistantChatPreviewStore, { heldAssistantChatPreview: { isContextWindowCardPinnedFirst: true } })
      break
    // A model with no window Papeliz knows: the card asks for one.
    case 'ring-window-unknown':
      setActiveProviderRecord({ providerModelName: 'garden-helper-1', enabledProviderModelNames: ['garden-helper-1'] })
      setChat({ chatEntries: [...questionEntries(), answerEntry('Twice a week.')], chatSessionTokenUsage: createPreviewTokenUsage(3_100, 'garden-helper-1') })
      setOutsideStoreStateForPreview(usePapelizAssistantChatPreviewStore, { heldAssistantChatPreview: { isContextWindowCardPinnedFirst: true } })
      break
    // Focus mode's answer card: the answer comes after the mode is on, as an answer arriving does.
    case 'focus-answer':
    case 'focus-waiting':
      usePapelizWorkspaceStore.getState().setFocusModeOn(true)
      await waitForNextFrame()
      await waitForNextFrame()
      setChat(
        chatLook === 'focus-answer'
          ? { chatEntries: [...questionEntries(), answerEntry('Your **Garden plan** says tomatoes want deep watering **twice a week**.')] }
          : { isAssistantRunning: true, chatEntries: [...questionEntries(), answerEntry('', true)] },
      )
      break
    case 'sessions-listed':
      setOutsideStoreStateForPreview(usePapelizAssistantPanelUiStore, { assistantPanelTab: 'sessions' })
      break
    case 'sessions-reply-running':
      setChat({ isAssistantRunning: true, chatEntries: [...questionEntries(), answerEntry('Your **Garden plan** says', true)] })
      setOutsideStoreStateForPreview(usePapelizAssistantPanelUiStore, { assistantPanelTab: 'sessions' })
      break
    case 'usage-figures':
      setChat({ chatSessionTokenUsage: createPreviewTokenUsage(3_100, activePreviewProviderModelName) })
      setOutsideStoreStateForPreview(usePapelizAssistantPanelUiStore, { assistantPanelTab: 'usage' })
      break
  }
  if (chatLook === 'sessions-empty') setOutsideStoreStateForPreview(usePapelizAssistantPanelUiStore, { assistantPanelTab: 'sessions' })
  if (chatLook === 'usage-empty') setOutsideStoreStateForPreview(usePapelizAssistantPanelUiStore, { assistantPanelTab: 'usage' })
}
