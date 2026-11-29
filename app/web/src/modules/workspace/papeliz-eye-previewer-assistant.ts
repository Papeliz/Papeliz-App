import type { StoreApi } from 'zustand'
import type { PapelizAssistantChatEntry, PapelizAssistantProposal } from '../assistant/papeliz-assistant-conversation-store'
import { usePapelizAssistantConversationStore } from '../assistant/papeliz-assistant-conversation-store'
import { usePapelizImagineAskStore, type PapelizImagineAskEntry } from '../assistant/papeliz-assistant-imagine-ask-store'
import { usePapelizImagineSectionStore, type PapelizImagineSection } from '../assistant/papeliz-assistant-imagine-sections'
import { usePapelizImagineStore, type PapelizImaginePicture, type PapelizImagineThreadEntry } from '../assistant/papeliz-assistant-imagine-store'
import { usePapelizAssistantPanelUiStore } from '../assistant/papeliz-assistant-panel-ui-store'
import {
  createPapelizAssistantPlanStep,
  formatPapelizAssistantPlanMarkdown,
  formatPapelizAssistantPlanNote,
  type PapelizAssistantPlanBuildPhase,
  type PapelizAssistantPlanDocument,
  type PapelizAssistantPlanStep,
  type PapelizAssistantPlanStepStatus,
} from '../assistant/papeliz-assistant-plan-document'
import type { PapelizAssistantProviderEditorPreview } from '../assistant/papeliz-assistant-provider-editor-preview-store'
import { usePapelizAssistantProviderEditorPreviewStore } from '../assistant/papeliz-assistant-provider-editor-preview-store'
import { listPapelizOfferedAssistantProviderPresets } from '../assistant/papeliz-assistant-provider-presets'
import { usePapelizAssistantProviderSettingsStore } from '../assistant/papeliz-assistant-provider-settings-store'
import { usePapelizAssistantRunOptionsStore } from '../assistant/papeliz-assistant-run-options-store'

// The eye previewer's rest of the AI Assistant (development builds only, papeliz-workspace-eye-previewer.ts): Plan's card
// at each stage of a build, Imagine's Ask, Draw and Gallery with made-up pictures, and Settings › AI Provider's provider
// window. Every send, build step and provider check from a held state only says it's a preview, and the pictures are a
// few pixels made here, never fetched.

export type PapelizEyePreviewerPlanLook =
  | 'plan-empty'
  | 'plan-in-progress'
  | 'plan-draft'
  | 'plan-draft-details'
  | 'plan-every-step-ticked'
  | 'plan-saved'
  | 'plan-step-running'
  | 'plan-step-needs-review'
  | 'plan-step-failed'
  | 'plan-stopped'
  | 'plan-done'
  | 'plan-full-height'
  | 'plan-step-running-scrolled'
  | 'plan-focus-answer'

export type PapelizEyePreviewerImagineLook =
  | 'imagine-draw-empty'
  | 'imagine-draw-no-picture-provider'
  | 'imagine-draw-prompt-typed'
  | 'imagine-draw-making'
  | 'imagine-draw-made'
  | 'imagine-draw-failed'
  | 'imagine-draw-stopped'
  | 'imagine-brought-in'
  | 'imagine-gallery-empty'
  | 'imagine-gallery'
  | 'imagine-ask-empty'
  | 'imagine-ask-not-set-up'
  | 'imagine-ask-answering'
  | 'imagine-ask-answer'
  | 'imagine-ask-stopped'
  | 'imagine-put-in-note'
  | 'imagine-lightbox'

export type PapelizEyePreviewerProviderLook =
  | 'provider-add'
  | 'provider-add-list'
  | 'provider-add-every-saved'
  | 'provider-testing'
  | 'provider-test-passed'
  | 'provider-test-failed'
  | 'provider-test-waiting'
  | 'provider-models-loaded'
  | 'provider-advanced'
  | 'provider-saved-gear'
  | 'provider-remove-question'

// What a look needs from the previewer: the made-up vault's ID, the chat's entry IDs, its made-up changes, and a way to
// set a store so Live puts it back.
export interface PapelizEyePreviewerAssistantContext {
  previewVaultId: string
  createPreviewChatEntryId: () => string
  previewAssistantProposals: readonly PapelizAssistantProposal[]
  activePreviewProviderId: string
  activePreviewProviderModelName: string
  setOutsideStoreStateForPreview: <OutsideStoreState extends object>(outsideStore: StoreApi<OutsideStoreState>, previewStoreState: Partial<OutsideStoreState>) => void
}

// The made-up plan, and the note it keeps in Plans/ once saved.
const papelizEyePreviewerPlanTitle = 'Weekly watering'
export const papelizEyePreviewerPlanNoteRelativePath = `Plans/${papelizEyePreviewerPlanTitle}.md`

const papelizEyePreviewerPlanStepWords = [
  'Create [[Watering]] with a row for each bed and how often it needs water.',
  'Add a Watering section to [[Garden plan]] that links to it.',
  'Add a Friday check to [[Inbox]]: what was watered, and what looked dry.',
]

export function createPapelizEyePreviewerPlanDocument(
  planStepStatuses: readonly PapelizAssistantPlanStepStatus[],
  planBuildPhase: PapelizAssistantPlanBuildPhase,
): PapelizAssistantPlanDocument {
  return {
    planTitle: papelizEyePreviewerPlanTitle,
    planGoalText: 'Each week, one note says what to water and when, and the Garden plan points to it.',
    planAssumedText: null,
    planSteps: papelizEyePreviewerPlanStepWords.map((planStepWords, planStepIndex) =>
      createPapelizAssistantPlanStep(planStepWords, planStepStatuses[planStepIndex] ?? 'to-do'),
    ),
    planBuildPhase,
  }
}

function describePreviewPlanDocument(planLook: PapelizEyePreviewerPlanLook): PapelizAssistantPlanDocument {
  switch (planLook) {
    case 'plan-empty':
    case 'plan-in-progress':
    case 'plan-draft':
    case 'plan-saved':
    case 'plan-full-height':
    case 'plan-focus-answer':
      return createPapelizEyePreviewerPlanDocument([], 'draft')
    // The questions skipped (Assumed), one step ticked, no goal yet, and a step with no words yet.
    case 'plan-draft-details': {
      const draftPlanDocument = createPapelizEyePreviewerPlanDocument(['to-do', 'ticked', 'to-do'], 'draft')
      return {
        ...draftPlanDocument,
        planGoalText: '',
        planAssumedText: 'Twice a week · the middle bed first · a Garden folder',
        planSteps: [...draftPlanDocument.planSteps, createPapelizAssistantPlanStep('')],
      }
    }
    case 'plan-every-step-ticked':
      return createPapelizEyePreviewerPlanDocument(['ticked', 'ticked', 'ticked'], 'draft')
    case 'plan-step-running':
    case 'plan-step-running-scrolled':
      return createPapelizEyePreviewerPlanDocument(['done', 'running', 'to-do'], 'building')
    case 'plan-step-needs-review':
      return createPapelizEyePreviewerPlanDocument(['done', 'needs-review', 'to-do'], 'building')
    case 'plan-step-failed': {
      const failedPlanDocument = createPapelizEyePreviewerPlanDocument(['done', 'failed', 'to-do'], 'building')
      return {
        ...failedPlanDocument,
        planSteps: failedPlanDocument.planSteps.map(
          (planStep): PapelizAssistantPlanStep =>
            planStep.planStepStatus === 'failed' ? { ...planStep, planStepProblem: 'The provider refused the API key (401).' } : planStep,
        ),
      }
    }
    case 'plan-stopped':
      return createPapelizEyePreviewerPlanDocument(['done', 'stopped', 'to-do'], 'stopped')
    case 'plan-done':
      return createPapelizEyePreviewerPlanDocument(['done', 'ticked', 'skipped'], 'done')
  }
}

// The week's garden jobs, a long answer under a plan that is building.
const papelizEyePreviewerWeekJobs = [
  'Water the middle bed deeply on Monday and Thursday mornings.',
  'Tie the tomatoes to their canes as they grow.',
  'Pick the courgettes before they get too big.',
  'Weed the paths between the beds.',
  'Sow a second row of lettuce in the shady corner.',
  'Check the beans for blackfly under the leaves.',
  'Turn the compost and add the grass cuttings.',
  'Feed the tomatoes once the first flowers set.',
  'Cut back the mint before it spreads.',
  'Net the strawberries against the birds.',
  'Top up the water butt if it hasn’t rained.',
  'Note what’s ripe in the Garden plan.',
]

// Plan mode, with its empty page or a plan card at `planLook`'s stage. Build, Retry Step, Skip Step and Continue only say
// it's a preview (the previewer sets them aside while a state is held).
export function holdPapelizEyePreviewerPlan(planLook: PapelizEyePreviewerPlanLook, previewContext: PapelizEyePreviewerAssistantContext): void {
  const { createPreviewChatEntryId, setOutsideStoreStateForPreview } = previewContext
  setOutsideStoreStateForPreview(usePapelizAssistantRunOptionsStore, { assistantMode: 'plan' })
  if (planLook === 'plan-empty' || planLook === 'plan-in-progress') return
  const previewPlanDocument = describePreviewPlanDocument(planLook)
  const planChatEntryId = createPreviewChatEntryId()
  const runningPlanStep = previewPlanDocument.planSteps.find((planStep) => ['running', 'needs-review', 'failed', 'stopped'].includes(planStep.planStepStatus))
  const isPlanSaved = planLook === 'plan-saved' || previewPlanDocument.planBuildPhase !== 'draft'
  const planChatEntries: PapelizAssistantChatEntry[] = [
    { chatEntryId: createPreviewChatEntryId(), chatEntryKind: 'user-message', chatEntryText: 'Plan a weekly watering routine for the garden.', chatEntryContextLabel: 'Garden plan' },
    {
      chatEntryId: planChatEntryId,
      chatEntryKind: 'assistant-message',
      chatEntryText: formatPapelizAssistantPlanMarkdown(previewPlanDocument),
      isChatEntryStreaming: false,
      assistantMessageMode: 'plan',
      assistantPlanDocument: previewPlanDocument,
      savedPlanVaultNoteRelativePath: isPlanSaved ? papelizEyePreviewerPlanNoteRelativePath : null,
      assistantReplyProviderModelName: previewContext.activePreviewProviderModelName,
    },
  ]
  // The running step's look-ups, and the change it waits on, drawn under that step.
  const stepReviewProposal = previewContext.previewAssistantProposals[0]
  if (runningPlanStep !== undefined) {
    const assistantPlanStepRun = { planChatEntryId, planStepId: runningPlanStep.planStepId }
    planChatEntries.push({
      chatEntryId: createPreviewChatEntryId(),
      chatEntryKind: 'tool-activity',
      toolActivityKind: 'read',
      toolActivityLabel: 'Read',
      toolActivityVaultNoteRelativePaths: ['Projects/Garden plan.md'],
      assistantPlanStepRun,
    })
    if (runningPlanStep.planStepStatus === 'needs-review' && stepReviewProposal !== undefined) {
      runningPlanStep.planStepProposalIds = [stepReviewProposal.assistantProposalId]
      planChatEntries.push({ chatEntryId: createPreviewChatEntryId(), chatEntryKind: 'proposal', assistantProposalId: stepReviewProposal.assistantProposalId, assistantPlanStepRun })
    }
  }
  // A question and a long answer after the plan, so the plan building above scrolls out of sight and its strip shows.
  if (planLook === 'plan-step-running-scrolled') {
    planChatEntries.push(
      { chatEntryId: createPreviewChatEntryId(), chatEntryKind: 'user-message', chatEntryText: 'While that builds: what else needs doing this week?', chatEntryContextLabel: 'Garden plan' },
      {
        chatEntryId: createPreviewChatEntryId(),
        chatEntryKind: 'assistant-message',
        chatEntryText: papelizEyePreviewerWeekJobs.map((weekJob) => `- ${weekJob}`).join('\n'),
        isChatEntryStreaming: false,
        assistantReplyProviderModelName: previewContext.activePreviewProviderModelName,
      },
    )
  }
  usePapelizAssistantConversationStore.setState({
    chatEntries: planChatEntries,
    isAssistantRunning: planLook === 'plan-step-running' || planLook === 'plan-step-running-scrolled',
    assistantProposalsById:
      planLook === 'plan-step-needs-review' && stepReviewProposal !== undefined ? { [stepReviewProposal.assistantProposalId]: stepReviewProposal } : {},
    fullHeightAssistantPlanChatEntryId: planLook === 'plan-full-height' ? planChatEntryId : null,
  })
}

// A plan note in progress, as Plan's empty page lists it under "Plans in progress".
export function createPapelizEyePreviewerPlanNoteInProgress(): { vaultNoteRelativePath: string; vaultNoteText: string } {
  return {
    vaultNoteRelativePath: papelizEyePreviewerPlanNoteRelativePath,
    vaultNoteText: formatPapelizAssistantPlanNote(createPapelizEyePreviewerPlanDocument(['done', 'to-do', 'to-do'], 'stopped'), null),
  }
}

// A picture of a few pixels, made here: a sky over green, never fetched.
async function createPreviewPictureBlob(pictureColors: readonly [string, string]): Promise<Blob> {
  const previewPictureCanvas = document.createElement('canvas')
  previewPictureCanvas.width = 64
  previewPictureCanvas.height = 36
  const previewPictureContext = previewPictureCanvas.getContext('2d')
  if (previewPictureContext !== null) {
    previewPictureContext.fillStyle = pictureColors[0]
    previewPictureContext.fillRect(0, 0, 64, 20)
    previewPictureContext.fillStyle = pictureColors[1]
    previewPictureContext.fillRect(0, 20, 64, 16)
  }
  return new Promise((resolvePictureBlob) => previewPictureCanvas.toBlob((pictureBlob) => resolvePictureBlob(pictureBlob ?? new Blob([], { type: 'image/png' })), 'image/png'))
}

const papelizEyePreviewerImaginePromptText = 'Three raised garden beds at sunrise, watercolour'
const papelizEyePreviewerImageModelLabel = 'muse-image-1 · Meta Model API'

async function createPreviewImaginePicture(
  imaginePictureId: string,
  imaginePictureOrigin: PapelizImaginePicture['imaginePictureOrigin'],
  pictureColors: readonly [string, string],
  previewObjectUrls: string[],
): Promise<PapelizImaginePicture> {
  const imaginePictureBlob = await createPreviewPictureBlob(pictureColors)
  const imaginePicturePreviewUrl = URL.createObjectURL(imaginePictureBlob)
  previewObjectUrls.push(imaginePicturePreviewUrl)
  return {
    imaginePictureId,
    imaginePictureOrigin,
    imaginePictureBlob,
    imaginePicturePreviewUrl,
    imaginePictureFormat: 'png',
    imaginePictureMetadataNames: [],
    isRemoveMetadataOn: true,
    imaginePictureDescriptionText: imaginePictureOrigin === 'generated' ? papelizEyePreviewerImaginePromptText : 'seed-tray.png',
    imaginePictureModelLabel: imaginePictureOrigin === 'generated' ? papelizEyePreviewerImageModelLabel : null,
    savedVaultFileRelativePath: null,
    removedMetadataNamesWhenSaved: null,
    imaginePictureProblem: null,
  }
}

// Two made-up pictures, as Draw makes them, for the chat's own Imagine looks; their object URLs go into the list given.
export async function createPapelizEyePreviewerDrawnPictures(previewObjectUrls: string[]): Promise<PapelizImaginePicture[]> {
  return Promise.all([
    createPreviewImaginePicture('papeliz-eye-previewer-chat-picture-1', 'generated', ['#8ecae6', '#52b788'], previewObjectUrls),
    createPreviewImaginePicture('papeliz-eye-previewer-chat-picture-2', 'generated', ['#ffb703', '#40916c'], previewObjectUrls),
  ])
}

function readImagineSection(imagineLook: PapelizEyePreviewerImagineLook): PapelizImagineSection {
  if (imagineLook.startsWith('imagine-ask-')) return 'ask'
  if (imagineLook.startsWith('imagine-gallery')) return 'gallery'
  return 'draw'
}

// Imagine's tab, on Ask, Draw or Gallery, with made-up prompts, answers and pictures. Gives back a function that lets go
// of the pictures' object URLs.
export async function holdPapelizEyePreviewerImagine(imagineLook: PapelizEyePreviewerImagineLook, previewContext: PapelizEyePreviewerAssistantContext): Promise<() => void> {
  const { setOutsideStoreStateForPreview } = previewContext
  const previewObjectUrls: string[] = []
  const letGoOfPreviewPictures = () => {
    for (const previewObjectUrl of previewObjectUrls) URL.revokeObjectURL(previewObjectUrl)
  }
  setOutsideStoreStateForPreview(usePapelizAssistantPanelUiStore, { assistantPanelTab: 'imagine' })
  setOutsideStoreStateForPreview(usePapelizImagineSectionStore, { chosenImagineSection: readImagineSection(imagineLook), drawThreadEntryIdToShow: null })

  const isPicturesShown = ['imagine-draw-made', 'imagine-brought-in', 'imagine-gallery', 'imagine-put-in-note', 'imagine-lightbox'].includes(imagineLook)
  const generatedPictures = isPicturesShown
    ? [
        await createPreviewImaginePicture('papeliz-eye-previewer-picture-1', 'generated', ['#9cc7f0', '#5c9a4c'], previewObjectUrls),
        await createPreviewImaginePicture('papeliz-eye-previewer-picture-2', 'generated', ['#f2c48d', '#6aa35a'], previewObjectUrls),
      ]
    : []
  const broughtInPictures =
    imagineLook === 'imagine-brought-in' || imagineLook === 'imagine-gallery'
      ? [await createPreviewImaginePicture('papeliz-eye-previewer-picture-brought-in', 'brought-in', ['#d9d4c7', '#8a6d4f'], previewObjectUrls)]
      : []
  const promptStage: Extract<PapelizImagineThreadEntry, { imagineThreadEntryKind: 'prompt' }>['imaginePromptStage'] =
    imagineLook === 'imagine-draw-making' ? 'making' : imagineLook === 'imagine-draw-failed' ? 'failed' : imagineLook === 'imagine-draw-stopped' ? 'stopped' : 'made'
  const promptThreadEntry: PapelizImagineThreadEntry = {
    imagineThreadEntryId: 'papeliz-eye-previewer-imagine-prompt',
    imagineThreadEntryKind: 'prompt',
    imaginePromptText: papelizEyePreviewerImaginePromptText,
    imaginePromptPlace: 'imagine',
    imageModelLabel: papelizEyePreviewerImageModelLabel,
    requestedPictureCount: 2,
    imaginePromptStage: promptStage,
    // The words a picture provider's refused key gives.
    imaginePromptProblem: promptStage === 'failed' ? 'The provider refused the API key (401).' : null,
    imaginePictureIds: generatedPictures.map((generatedPicture) => generatedPicture.imaginePictureId),
  }
  const imagineThreadEntries: PapelizImagineThreadEntry[] = [
    'imagine-draw-making',
    'imagine-draw-made',
    'imagine-draw-failed',
    'imagine-draw-stopped',
    'imagine-gallery',
    'imagine-put-in-note',
    'imagine-lightbox',
  ].includes(imagineLook)
    ? [promptThreadEntry]
    : imagineLook === 'imagine-brought-in'
      ? [
          promptThreadEntry,
          {
            imagineThreadEntryId: 'papeliz-eye-previewer-imagine-brought-in',
            imagineThreadEntryKind: 'brought-in',
            broughtInPictureFileName: 'seed-tray.png',
            broughtInPictureProblem: null,
            imaginePictureIds: broughtInPictures.map((broughtInPicture) => broughtInPicture.imaginePictureId),
          },
          // The words Imagine uses for a file that isn't a picture it takes.
          {
            imagineThreadEntryId: 'papeliz-eye-previewer-imagine-refused',
            imagineThreadEntryKind: 'brought-in',
            broughtInPictureFileName: 'garden-map.heic',
            broughtInPictureProblem: 'garden-map.heic isn’t a PNG, JPEG or WebP picture.',
            imaginePictureIds: [],
          },
        ]
      : []
  setOutsideStoreStateForPreview(usePapelizImagineStore, {
    imaginePromptText: imagineLook === 'imagine-draw-prompt-typed' ? papelizEyePreviewerImaginePromptText : '',
    imagineImageAspectRatio: imagineLook === 'imagine-draw-prompt-typed' ? '16:9' : null,
    imagineGeneratedPictureCount: imagineLook === 'imagine-draw-prompt-typed' ? 2 : 1,
    imaginePictures: [...generatedPictures, ...broughtInPictures],
    imagineThreadEntries,
    imaginePictureInsertion: null,
  })

  const askQuestionEntry: PapelizImagineAskEntry = {
    imagineAskEntryId: 'papeliz-eye-previewer-ask-question',
    imagineAskEntryKind: 'question',
    askQuestionText: 'How should I draw the garden plan’s three beds for the front of the note?',
  }
  const askAnswerText =
    'A soft watercolour at sunrise suits the plan: the three beds in a row, the fence behind them.\n\n```draw\nThree raised garden beds along a wooden fence at sunrise, soft watercolour, seen from slightly above\n```\n'
  const askEntries: PapelizImagineAskEntry[] =
    imagineLook === 'imagine-ask-answering' || imagineLook === 'imagine-ask-answer' || imagineLook === 'imagine-ask-stopped'
      ? [
          askQuestionEntry,
          {
            imagineAskEntryId: 'papeliz-eye-previewer-ask-answer',
            imagineAskEntryKind: 'answer',
            askAnswerText: imagineLook === 'imagine-ask-answer' ? askAnswerText : askAnswerText.slice(0, 120),
            isAskAnswerStreaming: imagineLook === 'imagine-ask-answering',
            askAnswerModelName: previewContext.activePreviewProviderModelName,
            askAnswerProblem: null,
            isAskAnswerStopped: imagineLook === 'imagine-ask-stopped',
          },
        ]
      : []
  setOutsideStoreStateForPreview(usePapelizImagineAskStore, { imagineAskDraftText: '', imagineAskEntries: askEntries })
  return letGoOfPreviewPictures
}

let nextProviderEditorPreviewNumber = 1

// A new number for each first look at the provider window, so each pick opens it over again.
export function takeNextPapelizEyePreviewerProviderEditorPreviewNumber(): number {
  return nextProviderEditorPreviewNumber++
}

// Settings › AI Provider's provider window, in a first look. Test Connection and Load Models send nothing from the
// made-up vault (papeliz-assistant-provider-editor-dialog.tsx); Save and Remove Provider are set aside as every
// provider setting is while a state is held.
export function holdPapelizEyePreviewerProviderEditor(providerLook: PapelizEyePreviewerProviderLook, previewContext: PapelizEyePreviewerAssistantContext): void {
  const isSavedProviderLook = providerLook === 'provider-saved-gear' || providerLook === 'provider-remove-question'
  const providerModelName = previewContext.activePreviewProviderModelName
  const firstProviderCheckState: PapelizAssistantProviderEditorPreview['firstProviderCheckState'] = (() => {
    switch (providerLook) {
      case 'provider-testing':
        return { providerCheckKind: 'running', providerCheckSubject: 'connection-test', providerCheckLabel: 'Testing the connection…' }
      // The words Test Connection gives.
      case 'provider-test-passed':
        return { providerCheckKind: 'passed', providerCheckSubject: 'connection-test', providerCheckMessage: `Connected. ${providerModelName} answered: “Hello! How can I help with your notes?”` }
      case 'provider-test-failed':
        return { providerCheckKind: 'failed', providerCheckSubject: 'connection-test', providerCheckMessage: 'The provider refused the API key (401).' }
      case 'provider-test-waiting':
        return { providerCheckKind: 'waiting', providerCheckSubject: 'connection-test', providerCheckMessage: '12 models found. Switch on the ones you want under Models, then test again.' }
      // The words Load Models gives.
      case 'provider-models-loaded':
        return { providerCheckKind: 'passed', providerCheckSubject: 'model-list', providerCheckMessage: '12 models loaded. Switch on the ones you want.' }
      default:
        return { providerCheckKind: 'idle' }
    }
  })()
  // A made-up record for every provider with an API key, so Add Provider's list shows each as Saved. Subscriptions stay
  // unsaved: a saved one would have the desktop app check its program on this computer.
  if (providerLook === 'provider-add-every-saved') {
    const { providerSettingsByProviderId } = usePapelizAssistantProviderSettingsStore.getState()
    usePapelizAssistantProviderSettingsStore.setState({
      providerSettingsByProviderId: {
        ...Object.fromEntries(
          listPapelizOfferedAssistantProviderPresets('')
            .filter((offeredProviderPreset) => offeredProviderPreset.providerPresetPlace !== 'subscription')
            .map((offeredProviderPreset) => [
              offeredProviderPreset.papelizAssistantProviderId,
              {
                papelizAssistantProviderId: offeredProviderPreset.papelizAssistantProviderId,
                providerBaseUrl: offeredProviderPreset.providerBaseUrl,
                providerApiKey: offeredProviderPreset.isProviderApiKeyRequired ? 'sk-preview-0000000000000000' : '',
                providerModelName: offeredProviderPreset.suggestedProviderModelNames[0] ?? 'preview-model',
              },
            ]),
        ),
        ...providerSettingsByProviderId,
      },
    })
  }
  previewContext.setOutsideStoreStateForPreview(usePapelizAssistantProviderEditorPreviewStore, {
    heldProviderEditorPreview: {
      providerEditorPreviewNumber: takeNextPapelizEyePreviewerProviderEditorPreviewNumber(),
      previewProviderEditorRequest: isSavedProviderLook ? { providerEditorKind: 'edit', papelizAssistantProviderId: previewContext.activePreviewProviderId } : { providerEditorKind: 'add' },
      isProviderPickerShownFirst: providerLook === 'provider-add-list',
      // A made-up key, only ever shown in the field.
      firstProviderApiKey: ['provider-add', 'provider-add-list', 'provider-advanced'].includes(providerLook) ? '' : 'sk-preview-0000000000000000',
      firstProviderCheckState,
      isAdvancedOpenFirst: providerLook === 'provider-advanced',
      isRemovalQuestionOpenFirst: providerLook === 'provider-remove-question',
    },
  })
}
