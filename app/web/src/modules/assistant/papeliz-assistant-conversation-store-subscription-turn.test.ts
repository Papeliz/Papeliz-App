import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PapelizDesktopPlatform } from '../desktop/papeliz-desktop-platform-contract'
import { usePapelizDesktopPlatformStore } from '../desktop/papeliz-desktop-platform-store'
import type { PapelizDesktopSubscriptions, PapelizSubscriptionTurnEvent, PapelizSubscriptionTurnRequest } from '../desktop/papeliz-desktop-subscriptions-contract'
import { PapelizInMemoryVaultAdapter } from '../vault/papeliz-in-memory-vault-adapter'
import { startPapelizVaultKnowledgeSync } from '../workspace/papeliz-vault-knowledge-store'
import { usePapelizWorkspaceStore } from '../workspace/papeliz-workspace-store'
import { usePapelizAssistantConversationStore } from './papeliz-assistant-conversation-store'
import { createDefaultPapelizAssistantSubscriptionProviderSettings, usePapelizAssistantProviderSettingsStore } from './papeliz-assistant-provider-settings-store'
import { usePapelizAssistantRunOptionsStore } from './papeliz-assistant-run-options-store'
import { usePapelizAssistantSubscriptionPlanWindowsStore } from './papeliz-assistant-subscription-turn'

// The desktop app's build, where a subscription can answer.
vi.mock('virtual:papeliz-desktop-platform-availability', () => ({ isPapelizDesktopApp: true }))

type PapelizTestSubscriptionTurnScript = (scriptTools: {
  emitTurnEvent: (subscriptionTurnEvent: PapelizSubscriptionTurnEvent) => void
  waitForNoteToolAnswer: (noteToolCallId: string) => Promise<{ noteToolOutcomeText: string; noteToolCallSucceeded: boolean }>
}) => Promise<void>

// Codex on this computer, as the desktop app's native side would drive it: each turn plays the next
// script, and a script can wait for the page's answer to a note tool call.
function useScriptedCodexOnThisComputer(subscriptionTurnScripts: PapelizTestSubscriptionTurnScript[]) {
  const startedSubscriptionTurnRequests: PapelizSubscriptionTurnRequest[] = []
  const noteToolAnswersById = new Map<string, { noteToolOutcomeText: string; noteToolCallSucceeded: boolean }>()
  const noteToolAnswerWaitersById = new Map<string, (noteToolAnswer: { noteToolOutcomeText: string; noteToolCallSucceeded: boolean }) => void>()
  const desktopSubscriptions: PapelizDesktopSubscriptions = {
    readSubscriptionProgramStatus: vi.fn(),
    chooseSubscriptionProgramFilePath: vi.fn(),
    chooseSubscriptionProfileFolderPath: vi.fn(),
    startSubscriptionTurn: (subscriptionTurnRequest, onSubscriptionTurnEvent) => {
      startedSubscriptionTurnRequests.push(subscriptionTurnRequest)
      const subscriptionTurnScript = subscriptionTurnScripts[startedSubscriptionTurnRequests.length - 1]
      void Promise.resolve().then(() =>
        subscriptionTurnScript?.({
          emitTurnEvent: onSubscriptionTurnEvent,
          waitForNoteToolAnswer: (noteToolCallId) =>
            new Promise((resolveNoteToolAnswer) => {
              const noteToolAnswer = noteToolAnswersById.get(noteToolCallId)
              if (noteToolAnswer !== undefined) resolveNoteToolAnswer(noteToolAnswer)
              else noteToolAnswerWaitersById.set(noteToolCallId, resolveNoteToolAnswer)
            }),
        }),
      )
      return { cancelSubscriptionTurn: () => onSubscriptionTurnEvent({ subscriptionTurnEventKind: 'turn-finished' }) }
    },
    answerSubscriptionNoteToolCall: async (noteToolCallId, noteToolOutcomeText, noteToolCallSucceeded) => {
      noteToolAnswersById.set(noteToolCallId, { noteToolOutcomeText, noteToolCallSucceeded })
      noteToolAnswerWaitersById.get(noteToolCallId)?.({ noteToolOutcomeText, noteToolCallSucceeded })
    },
  }
  usePapelizDesktopPlatformStore.setState({ papelizDesktopPlatform: { desktopSubscriptions } as unknown as PapelizDesktopPlatform })
  return { startedSubscriptionTurnRequests, noteToolAnswersById }
}

async function waitUntil(isConditionMet: () => boolean) {
  for (let attempt = 0; attempt < 200 && !isConditionMet(); attempt += 1) await new Promise((resolveWait) => setTimeout(resolveWait, 10))
}

let stopVaultKnowledgeSync: () => void = () => undefined
let testVaultAdapter: PapelizInMemoryVaultAdapter

beforeEach(async () => {
  stopVaultKnowledgeSync = startPapelizVaultKnowledgeSync()
  testVaultAdapter = new PapelizInMemoryVaultAdapter([{ vaultNoteRelativePath: 'Projects/Garden plan.md', vaultNoteText: '# Garden plan\n\nThree raised beds.' }])
  await usePapelizWorkspaceStore.getState().openVaultInWorkspace(
    { papelizVaultId: 'subscription-turn-test-vault', papelizVaultDisplayName: 'Test vault', papelizVaultAdapter: testVaultAdapter },
    { firstVaultNoteRelativePathToOpen: null, firstNoteViewMode: 'md-view', expandAllTopLevelFolders: false },
  )
  usePapelizAssistantProviderSettingsStore.setState({
    activeAssistantProviderId: 'codex-subscription',
    activeAssistantProviderModelName: 'Codex',
    providerSettingsByProviderId: { 'codex-subscription': createDefaultPapelizAssistantSubscriptionProviderSettings('codex-subscription') },
  })
  await waitUntil(() => usePapelizWorkspaceStore.getState().vaultTreeEntries.length > 0)
})

afterEach(async () => {
  stopVaultKnowledgeSync()
  usePapelizAssistantConversationStore.getState().startNewAssistantChat()
  usePapelizDesktopPlatformStore.setState({ papelizDesktopPlatform: null })
  usePapelizAssistantRunOptionsStore.setState({ assistantMode: 'ask', assistantChangePermission: 'review-changes' })
  usePapelizAssistantSubscriptionPlanWindowsStore.setState({ subscriptionPlanWindowsByProgramId: {}, subscriptionContextWindowTokenCountByProgramId: {} })
  await usePapelizWorkspaceStore.getState().closeVaultInWorkspace()
})

describe('the assistant on a subscription', () => {
  it('sends the turn to the program, runs its note tools, streams its answer, and counts it as on the plan', async () => {
    const { startedSubscriptionTurnRequests, noteToolAnswersById } = useScriptedCodexOnThisComputer([
      async ({ emitTurnEvent, waitForNoteToolAnswer }) => {
        emitTurnEvent({
          subscriptionTurnEventKind: 'note-tool-call',
          noteToolCallId: 'codex-tool-call-1',
          noteToolName: 'papeliz__readVaultNote',
          noteToolArgumentsJson: '{"vaultNoteRelativePath":"Projects/Garden plan.md"}',
        })
        await waitForNoteToolAnswer('codex-tool-call-1')
        emitTurnEvent({ subscriptionTurnEventKind: 'answer-text-delta', answerTextDelta: 'The garden has three raised beds.' })
        emitTurnEvent({ subscriptionTurnEventKind: 'token-usage', inputTokenCount: 900, outputTokenCount: 40, contextWindowTokenCount: 272_000 })
        emitTurnEvent({ subscriptionTurnEventKind: 'plan-window', planWindowKind: 'five-hour', planWindowUsedPercent: 21, planWindowResetsAt: null })
        emitTurnEvent({ subscriptionTurnEventKind: 'turn-finished' })
      },
      async ({ emitTurnEvent }) => {
        emitTurnEvent({ subscriptionTurnEventKind: 'answer-text-delta', answerTextDelta: 'Tomatoes, then spinach.' })
        emitTurnEvent({ subscriptionTurnEventKind: 'turn-finished' })
      },
    ])

    await usePapelizAssistantConversationStore.getState().sendAssistantMessage('Sum up the garden')

    const [firstSubscriptionTurnRequest] = startedSubscriptionTurnRequests
    expect(firstSubscriptionTurnRequest).toMatchObject({
      subscriptionProgramId: 'codex',
      subscriptionTurnText: 'Sum up the garden',
      subscriptionTurnPictureDataUrls: [],
      earlierConversationText: null,
      chosenModelName: null,
    })
    // Ask only looks things up, and a program's turn has no question to ask with.
    expect(firstSubscriptionTurnRequest?.noteToolDefinitions.map((noteToolDefinition) => noteToolDefinition.function.name)).toEqual([
      'searchVaultNotes',
      'readVaultNote',
      'listVaultNoteLinks',
      'listVaultNotes',
    ])
    expect(firstSubscriptionTurnRequest?.papelizAssistantInstructionsText).toContain('You run inside Codex, on the user’s own ChatGPT plan, with the model Codex picks.')
    expect(firstSubscriptionTurnRequest?.papelizAssistantInstructionsText).not.toContain('askUserQuestion')
    expect(JSON.parse(noteToolAnswersById.get('codex-tool-call-1')?.noteToolOutcomeText ?? '{}')).toMatchObject({ noteText: '# Garden plan\n\nThree raised beds.' })

    const conversationState = usePapelizAssistantConversationStore.getState()
    expect(conversationState.isAssistantRunning).toBe(false)
    expect(conversationState.chatEntries.map((chatEntry) => chatEntry.chatEntryKind)).toEqual(['user-message', 'assistant-message', 'tool-activity'])
    expect(conversationState.chatEntries[1]).toMatchObject({
      chatEntryText: 'The garden has three raised beds.',
      isChatEntryStreaming: false,
      assistantReplyProviderModelName: 'Codex',
      assistantReplyProviderDisplayName: 'Codex',
    })
    expect(conversationState.chatSessionTokenUsage).toEqual({
      chatSessionTokenUsageTally: { assistantInputTokenCount: 900, assistantOutputTokenCount: 40, assistantRequestCount: 1, isAssistantTokenCountEstimated: false },
      chatSessionModelTokenUsageTallies: [
        { providerModelName: 'Codex (codex plan)', assistantInputTokenCount: 900, assistantOutputTokenCount: 40, assistantRequestCount: 1, isAssistantTokenCountEstimated: false },
      ],
      chatSessionContextTokenCount: 940,
      isChatSessionContextTokenCountEstimated: false,
    })
    expect(usePapelizAssistantSubscriptionPlanWindowsStore.getState().subscriptionPlanWindowsByProgramId.codex?.[0]).toMatchObject({ planWindowUsedPercent: 21 })

    // Every program session starts fresh, so the next turn carries the chat so far.
    await usePapelizAssistantConversationStore.getState().sendAssistantMessage('What grows in the middle bed?')
    expect(startedSubscriptionTurnRequests[1]?.earlierConversationText).toBe('User: Sum up the garden\n\nAssistant: The garden has three raised beds.')
    expect(startedSubscriptionTurnRequests[1]?.subscriptionTurnText).toBe('What grows in the middle bed?')
  })

  it('answers a proposed change at once as waiting on its card, and tells the next turns what the person decided', async () => {
    const { noteToolAnswersById, startedSubscriptionTurnRequests } = useScriptedCodexOnThisComputer([
      async ({ emitTurnEvent, waitForNoteToolAnswer }) => {
        emitTurnEvent({
          subscriptionTurnEventKind: 'note-tool-call',
          noteToolCallId: 'codex-tool-call-2',
          noteToolName: 'proposeVaultNoteEdit',
          noteToolArgumentsJson: JSON.stringify({
            vaultNoteRelativePath: 'Projects/Garden plan.md',
            edits: [{ findText: 'Three raised beds.', replaceWithText: 'Three sunny raised beds.' }],
            reason: 'More precise.',
          }),
        })
        await waitForNoteToolAnswer('codex-tool-call-2')
        emitTurnEvent({ subscriptionTurnEventKind: 'answer-text-delta', answerTextDelta: 'I proposed an edit for you to review.' })
        emitTurnEvent({ subscriptionTurnEventKind: 'turn-finished' })
      },
      async ({ emitTurnEvent }) => {
        emitTurnEvent({ subscriptionTurnEventKind: 'answer-text-delta', answerTextDelta: 'It waits for you.' })
        emitTurnEvent({ subscriptionTurnEventKind: 'turn-finished' })
      },
      async ({ emitTurnEvent }) => {
        emitTurnEvent({ subscriptionTurnEventKind: 'answer-text-delta', answerTextDelta: 'Glad it’s in.' })
        emitTurnEvent({ subscriptionTurnEventKind: 'turn-finished' })
      },
    ])
    usePapelizAssistantRunOptionsStore.setState({ assistantMode: 'write' })

    // The program hears at once, as an API key's model would, that the change waits on its card; the
    // turn ends, and nothing is written.
    await usePapelizAssistantConversationStore.getState().sendAssistantMessage('Improve my garden plan')
    expect(usePapelizAssistantConversationStore.getState().isAssistantRunning).toBe(false)
    expect(noteToolAnswersById.get('codex-tool-call-2')).toEqual({
      noteToolOutcomeText: JSON.stringify({ proposed: true, vaultNoteRelativePath: 'Projects/Garden plan.md', note: 'The user will review this diff; it is not applied yet.' }),
      noteToolCallSucceeded: true,
    })
    const [assistantProposal] = Object.values(usePapelizAssistantConversationStore.getState().assistantProposalsById)
    expect(assistantProposal?.proposalStatus).toBe('pending')
    expect(await testVaultAdapter.readVaultNoteText('Projects/Garden plan.md')).toBe('# Garden plan\n\nThree raised beds.')

    // The next turn says the card still waits.
    await usePapelizAssistantConversationStore.getState().sendAssistantMessage('Is it done?')
    expect(startedSubscriptionTurnRequests[1]?.earlierConversationText).toContain(
      '- The proposal for Projects/Garden plan.md: still waiting for the user’s decision, so nothing has changed yet.',
    )

    // Accepted, and the turn after that says so.
    await usePapelizAssistantConversationStore.getState().acceptAssistantProposal(assistantProposal!.assistantProposalId)
    expect(await testVaultAdapter.readVaultNoteText('Projects/Garden plan.md')).toBe('# Garden plan\n\nThree sunny raised beds.')
    await usePapelizAssistantConversationStore.getState().sendAssistantMessage('I accepted it.')
    const thirdEarlierConversationText = startedSubscriptionTurnRequests[2]?.earlierConversationText ?? ''
    expect(thirdEarlierConversationText).toContain('User: (I accepted the proposal for Projects/Garden plan.md.)')
    expect(thirdEarlierConversationText).toContain('- The proposal for Projects/Garden plan.md: accepted, so the change is in the vault now.')
  })

  it('applies a proposed change at once with Bypass permission on, and tells the program it applied', async () => {
    const { noteToolAnswersById } = useScriptedCodexOnThisComputer([
      async ({ emitTurnEvent, waitForNoteToolAnswer }) => {
        emitTurnEvent({
          subscriptionTurnEventKind: 'note-tool-call',
          noteToolCallId: 'codex-tool-call-3',
          noteToolName: 'proposeVaultNoteEdit',
          noteToolArgumentsJson: JSON.stringify({
            vaultNoteRelativePath: 'Projects/Garden plan.md',
            edits: [{ findText: 'Three raised beds.', replaceWithText: 'Three sunny raised beds.' }],
            reason: 'More precise.',
          }),
        })
        await waitForNoteToolAnswer('codex-tool-call-3')
        emitTurnEvent({ subscriptionTurnEventKind: 'turn-finished' })
      },
    ])
    usePapelizAssistantRunOptionsStore.setState({ assistantMode: 'write', assistantChangePermission: 'bypass-permission' })
    await usePapelizAssistantConversationStore.getState().sendAssistantMessage('Improve my garden plan')
    expect(await testVaultAdapter.readVaultNoteText('Projects/Garden plan.md')).toBe('# Garden plan\n\nThree sunny raised beds.')
    expect(JSON.parse(noteToolAnswersById.get('codex-tool-call-3')?.noteToolOutcomeText ?? '{}')).toMatchObject({
      proposed: true,
      note: 'Bypass permission is on, so it applied at once.',
      applied: true,
    })
  })

  it('shows a failed answer with its program and its check, and lets it be tried again', async () => {
    useScriptedCodexOnThisComputer([
      async ({ emitTurnEvent }) => {
        emitTurnEvent({ subscriptionTurnEventKind: 'turn-failed', subscriptionCheckName: 'turn', turnFailureDetail: 'Codex closed with exit code 2 before answering' })
      },
    ])

    await usePapelizAssistantConversationStore.getState().sendAssistantMessage('Sum up the garden')

    const conversationState = usePapelizAssistantConversationStore.getState()
    const failureNotice = conversationState.chatEntries.at(-1)
    expect(failureNotice).toMatchObject({
      chatEntryKind: 'notice',
      isChatEntryError: true,
      chatEntryText: 'Codex stopped. Turn check: Codex closed with exit code 2 before answering. Your notes weren’t changed.',
      subscriptionTurnFailure: { subscriptionProgramId: 'codex', subscriptionCheckName: 'turn', wereVaultNotesChangedInTurn: false },
    })
    expect(conversationState.retryableAssistantErrorChatEntryId).toBe(failureNotice?.chatEntryId)
  })

  it('says a subscription answers only in the desktop app when the desktop side isn’t there', async () => {
    usePapelizDesktopPlatformStore.setState({ papelizDesktopPlatform: null })
    await usePapelizAssistantConversationStore.getState().sendAssistantMessage('Sum up the garden')
    expect(usePapelizAssistantConversationStore.getState().chatEntries.at(-1)).toMatchObject({
      chatEntryKind: 'notice',
      chatEntryText: 'A subscription answers in the Papeliz desktop app only. Pick a model with an API key.',
    })
  })

  it('routes Grok Build and OpenCode turns with their own instructions and plan tally names', async () => {
    const { startedSubscriptionTurnRequests } = useScriptedCodexOnThisComputer([
      async ({ emitTurnEvent }) => {
        emitTurnEvent({ subscriptionTurnEventKind: 'answer-text-delta', answerTextDelta: 'Answered via Grok Build.' })
        emitTurnEvent({ subscriptionTurnEventKind: 'token-usage', inputTokenCount: 400, outputTokenCount: 25, contextWindowTokenCount: 131_072 })
        emitTurnEvent({ subscriptionTurnEventKind: 'turn-finished' })
      },
      async ({ emitTurnEvent }) => {
        emitTurnEvent({ subscriptionTurnEventKind: 'answer-text-delta', answerTextDelta: 'Answered via OpenCode.' })
        emitTurnEvent({ subscriptionTurnEventKind: 'token-usage', inputTokenCount: 500, outputTokenCount: 30, contextWindowTokenCount: 200_000 })
        emitTurnEvent({ subscriptionTurnEventKind: 'turn-finished' })
      },
    ])

    usePapelizAssistantProviderSettingsStore.setState({
      activeAssistantProviderId: 'grok-build-subscription',
      activeAssistantProviderModelName: 'Grok Build',
      providerSettingsByProviderId: {
        'grok-build-subscription': createDefaultPapelizAssistantSubscriptionProviderSettings('grok-build-subscription'),
        'opencode-subscription': createDefaultPapelizAssistantSubscriptionProviderSettings('opencode-subscription'),
      },
    })
    await usePapelizAssistantConversationStore.getState().sendAssistantMessage('Check garden')
    expect(startedSubscriptionTurnRequests[0]?.subscriptionProgramId).toBe('grok')
    expect(startedSubscriptionTurnRequests[0]?.papelizAssistantInstructionsText).toContain(
      'You run inside Grok Build, on the user’s own xAI plan, with the model Grok Build picks.',
    )
    expect(usePapelizAssistantConversationStore.getState().chatSessionTokenUsage.chatSessionModelTokenUsageTallies[0]?.providerModelName).toBe('Grok Build (grok plan)')

    usePapelizAssistantConversationStore.getState().startNewAssistantChat()
    usePapelizAssistantProviderSettingsStore.setState({
      activeAssistantProviderId: 'opencode-subscription',
      activeAssistantProviderModelName: 'OpenCode',
    })
    await usePapelizAssistantConversationStore.getState().sendAssistantMessage('Check garden again')
    expect(startedSubscriptionTurnRequests[1]?.subscriptionProgramId).toBe('opencode')
    expect(startedSubscriptionTurnRequests[1]?.papelizAssistantInstructionsText).toContain(
      'You run inside OpenCode, using whichever AI provider the user configured inside OpenCode, with the model OpenCode picks.',
    )
    expect(usePapelizAssistantConversationStore.getState().chatSessionTokenUsage.chatSessionModelTokenUsageTallies[0]?.providerModelName).toBe('OpenCode (opencode plan)')
  })
})
