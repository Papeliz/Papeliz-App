import { afterEach, describe, expect, it, vi } from 'vitest'
import type {
  PapelizDesktopSubscriptions,
  PapelizSubscriptionTurnEvent,
  PapelizSubscriptionTurnRequest,
} from '../desktop/papeliz-desktop-subscriptions-contract'
import {
  buildPapelizSubscriptionTurnMessage,
  describePapelizSubscriptionFirstUseNotice,
  describePapelizSubscriptionPlanLine,
  describePapelizSubscriptionPlanWindowResetsAtShort,
  describePapelizSubscriptionRunningProgram,
  describePapelizSubscriptionTurnFailure,
  formatPapelizSubscriptionEarlierConversationText,
  papelizSubscriptionEarlierConversationCharacterLimit,
  PapelizSubscriptionTurnFailure,
  runPapelizSubscriptionTurn,
  usePapelizAssistantSubscriptionPlanWindowsStore,
  type PapelizSubscriptionPlanWindowReading,
} from './papeliz-assistant-subscription-turn'
import type { PapelizChatToolCall } from './papeliz-openai-compatible-client'

const testReportedAt = Date.UTC(2026, 10, 25, 12, 0, 0)

function createPlanWindow(planWindowReading: Partial<PapelizSubscriptionPlanWindowReading>): PapelizSubscriptionPlanWindowReading {
  return { subscriptionPlanWindowKind: 'five-hour', planWindowUsedPercent: 0, planWindowResetsAt: null, planWindowReportedAt: testReportedAt, ...planWindowReading }
}

// A program on this computer, as the desktop app's native side would drive it: each turn plays a script
// of events, and a script can wait for the page's answer to a note tool call.
function createScriptedDesktopSubscriptions(
  playSubscriptionTurnScript: (scriptTools: {
    emitTurnEvent: (subscriptionTurnEvent: PapelizSubscriptionTurnEvent) => void
    waitForNoteToolAnswer: (noteToolCallId: string) => Promise<{ noteToolOutcomeText: string; noteToolCallSucceeded: boolean }>
    subscriptionTurnRequest: PapelizSubscriptionTurnRequest
  }) => Promise<void>,
) {
  const noteToolAnswersById = new Map<string, { noteToolOutcomeText: string; noteToolCallSucceeded: boolean }>()
  const noteToolAnswerWaitersById = new Map<string, (noteToolAnswer: { noteToolOutcomeText: string; noteToolCallSucceeded: boolean }) => void>()
  const startedSubscriptionTurnRequests: PapelizSubscriptionTurnRequest[] = []
  let cancelledSubscriptionTurnCount = 0
  const desktopSubscriptions: PapelizDesktopSubscriptions = {
    readSubscriptionProgramStatus: vi.fn(),
    chooseSubscriptionProgramFilePath: vi.fn(),
    chooseSubscriptionProfileFolderPath: vi.fn(),
    startSubscriptionTurn: (subscriptionTurnRequest, onSubscriptionTurnEvent) => {
      startedSubscriptionTurnRequests.push(subscriptionTurnRequest)
      void Promise.resolve().then(() =>
        playSubscriptionTurnScript({
          emitTurnEvent: onSubscriptionTurnEvent,
          subscriptionTurnRequest,
          waitForNoteToolAnswer: (noteToolCallId) =>
            new Promise((resolveNoteToolAnswer) => {
              const noteToolAnswer = noteToolAnswersById.get(noteToolCallId)
              if (noteToolAnswer !== undefined) resolveNoteToolAnswer(noteToolAnswer)
              else noteToolAnswerWaitersById.set(noteToolCallId, resolveNoteToolAnswer)
            }),
        }),
      )
      return {
        // Stopping ends the program, and the turn ends with turn-finished.
        cancelSubscriptionTurn: () => {
          cancelledSubscriptionTurnCount += 1
          onSubscriptionTurnEvent({ subscriptionTurnEventKind: 'turn-finished' })
        },
      }
    },
    answerSubscriptionNoteToolCall: async (noteToolCallId, noteToolOutcomeText, noteToolCallSucceeded) => {
      const noteToolAnswer = { noteToolOutcomeText, noteToolCallSucceeded }
      noteToolAnswersById.set(noteToolCallId, noteToolAnswer)
      noteToolAnswerWaitersById.get(noteToolCallId)?.(noteToolAnswer)
    },
  }
  return { desktopSubscriptions, noteToolAnswersById, startedSubscriptionTurnRequests, readCancelledSubscriptionTurnCount: () => cancelledSubscriptionTurnCount }
}

const testSubscriptionTurnRequest: PapelizSubscriptionTurnRequest = {
  subscriptionProgramId: 'codex',
  subscriptionProgramSettings: { chosenProgramFilePath: null, programProfileFolderPath: null, answerTimeLimitSeconds: null, contextWindowTokenCountOverride: null },
  papelizChatSessionId: 'subscription-turn-test-chat',
  subscriptionTurnText: 'Sum up this note',
  subscriptionTurnPictureDataUrls: [],
  papelizAssistantInstructionsText: 'You are the assistant inside Papeliz.',
  earlierConversationText: null,
  chosenModelName: null,
  noteToolDefinitions: [],
}

afterEach(() => {
  usePapelizAssistantSubscriptionPlanWindowsStore.setState({ subscriptionPlanWindowsByProgramId: {}, subscriptionContextWindowTokenCountByProgramId: {} })
})

describe('the plan line above the chat box', () => {
  it('says whose plan answers, then how much of the 5-hour window is used once the program reports it', () => {
    expect(describePapelizSubscriptionPlanLine('codex', undefined)).toEqual({
      planLineLeadText: 'On your ChatGPT plan, through Codex',
      planLineWindowText: null,
      isPlanLimitReached: false,
    })
    const museWindows = [createPlanWindow({ subscriptionPlanWindowKind: 'weekly', planWindowUsedPercent: 12 }), createPlanWindow({ planWindowUsedPercent: 37.6 })]
    expect(describePapelizSubscriptionPlanLine('muse', museWindows)).toEqual({
      planLineLeadText: 'On your Muse Code plan',
      planLineWindowText: '38% of the 5-hour window',
      isPlanLimitReached: false,
    })
    expect(describePapelizSubscriptionPlanLine('grok', undefined)).toEqual({
      planLineLeadText: 'On your xAI plan, through Grok Build',
      planLineWindowText: null,
      isPlanLimitReached: false,
    })
    expect(describePapelizSubscriptionPlanLine('opencode', undefined)).toEqual({
      planLineLeadText: 'Through OpenCode on this computer',
      planLineWindowText: null,
      isPlanLimitReached: false,
    })
  })

  it('says the limit is reached when a window is used up', () => {
    const usedUpWindows = [createPlanWindow({ planWindowUsedPercent: 100 }), createPlanWindow({ subscriptionPlanWindowKind: 'seven-day', planWindowUsedPercent: 40 })]
    expect(describePapelizSubscriptionPlanLine('codex', usedUpWindows)).toMatchObject({ planLineWindowText: '5-hour limit reached', isPlanLimitReached: true })
  })
})

describe('the first-use card', () => {
  it('says where messages go, that the person’s own instructions go too, and that the program keeps its own copy', () => {
    const { firstUseNoticeTitle, firstUseNoticeParagraphs } = describePapelizSubscriptionFirstUseNotice('codex')
    expect(firstUseNoticeTitle).toBe('Codex answers this chat')
    expect(firstUseNoticeParagraphs[0]).toBe('Your messages and the notes the assistant reads go to OpenAI through Codex on this computer, on your ChatGPT plan.')
    expect(firstUseNoticeParagraphs.some((firstUseNoticeParagraph) => firstUseNoticeParagraph.startsWith('Your own instructions for Codex go with each message too, to your own account'))).toBe(true)
    expect(firstUseNoticeParagraphs.at(-1)).toBe('Codex also keeps its own copy of each chat on this computer.')
    expect(firstUseNoticeParagraphs.join(' ')).not.toMatch(/much more of your plan/)
  })

  it('adds, for Muse Code, Contributor mode off, the person’s skills and how much more of the plan it uses', () => {
    const museFirstUseText = describePapelizSubscriptionFirstUseNotice('muse').firstUseNoticeParagraphs.join(' ')
    expect(museFirstUseText).toMatch(/to Meta through Muse Code on this computer, on your Meta plan\. Contributor mode stays off\./)
    expect(museFirstUseText).toMatch(/Your own instructions and skills for Muse Code go with each message too/)
    expect(museFirstUseText).toMatch(/uses much more of your plan/)
  })

  it('discloses xAI plan, /privacy training consent and local chat copy for Grok Build', () => {
    const { firstUseNoticeTitle, firstUseNoticeParagraphs } = describePapelizSubscriptionFirstUseNotice('grok')
    expect(firstUseNoticeTitle).toBe('Grok Build answers this chat')
    expect(firstUseNoticeParagraphs).toEqual([
      'Your messages and the notes the assistant reads go to xAI through Grok Build on this computer, on your xAI plan.',
      'Grok Build’s own /privacy setting controls model-training consent on consumer plans.',
      'Grok Build also keeps its own copy of each chat on this computer.',
    ])
    expect(describePapelizSubscriptionRunningProgram('grok', null)).toContain('You run inside Grok Build, on the user’s own xAI plan, with the model Grok Build picks.')
  })

  it('discloses user-configured provider terms and local chat copy for OpenCode', () => {
    const { firstUseNoticeTitle, firstUseNoticeParagraphs } = describePapelizSubscriptionFirstUseNotice('opencode')
    expect(firstUseNoticeTitle).toBe('OpenCode answers this chat')
    expect(firstUseNoticeParagraphs).toEqual([
      'Your messages and the notes the assistant reads go to whichever AI provider you configured inside OpenCode on this computer, under that provider’s own terms.',
      'OpenCode also keeps its own copy of each chat on this computer.',
    ])
    expect(describePapelizSubscriptionRunningProgram('opencode', null)).toContain(
      'You run inside OpenCode, using whichever AI provider the user configured inside OpenCode, with the model OpenCode picks.',
    )
  })
})

describe('a failed answer', () => {
  it('names its program and its check, and says when no note was changed', () => {
    const turnFailureWords = describePapelizSubscriptionTurnFailure(
      { subscriptionProgramId: 'muse', subscriptionCheckName: 'turn', turnFailureDetail: 'Muse Code closed with exit code 2 before answering', wereVaultNotesChangedInTurn: false },
      undefined,
    )
    expect(turnFailureWords).toEqual({
      turnFailureTitle: 'Muse Code stopped',
      turnFailureSentences: ['Turn check: Muse Code closed with exit code 2 before answering.', 'Your notes weren’t changed.'],
      isPlanLimitFailure: false,
    })
    const startFailureWords = describePapelizSubscriptionTurnFailure(
      { subscriptionProgramId: 'muse', subscriptionCheckName: 'start', turnFailureDetail: 'Meta has switched this version off.', wereVaultNotesChangedInTurn: true },
      undefined,
    )
    expect(startFailureWords.turnFailureSentences).toEqual(['Start check: Meta has switched this version off.'])
  })

  it('says when a used-up window resets, and that other providers still work', () => {
    const resetsAt = testReportedAt + 2 * 60 * 60 * 1000
    const turnFailureWords = describePapelizSubscriptionTurnFailure(
      { subscriptionProgramId: 'codex', subscriptionCheckName: 'usage', turnFailureDetail: 'The plan’s limit is reached.', wereVaultNotesChangedInTurn: false },
      [createPlanWindow({ planWindowUsedPercent: 100, planWindowResetsAt: resetsAt })],
    )
    const resetsAtTime = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(new Date(resetsAt))
    expect(turnFailureWords).toEqual({
      turnFailureTitle: 'Your Codex plan’s 5-hour limit is reached',
      turnFailureSentences: [`It resets at ${resetsAtTime}.`, 'Models from your other providers still work.'],
      isPlanLimitFailure: true,
    })
  })

  it('says when a window resets: a time within a day, a weekday within a week', () => {
    const withinADay = testReportedAt + 3 * 60 * 60 * 1000
    const withinAWeek = testReportedAt + 4 * 24 * 60 * 60 * 1000
    expect(describePapelizSubscriptionPlanWindowResetsAtShort(createPlanWindow({ planWindowResetsAt: withinADay }))).toBe(
      `Resets ${new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(new Date(withinADay))}`,
    )
    expect(describePapelizSubscriptionPlanWindowResetsAtShort(createPlanWindow({ planWindowResetsAt: withinAWeek }))).toBe(
      `Resets ${new Intl.DateTimeFormat(undefined, { weekday: 'long' }).format(new Date(withinAWeek))}`,
    )
    expect(describePapelizSubscriptionPlanWindowResetsAtShort(createPlanWindow({ planWindowResetsAt: null }))).toBeNull()
  })
})

describe('what a turn sends', () => {
  it('sends the message with its text files in the text and its pictures apart', () => {
    expect(
      buildPapelizSubscriptionTurnMessage('Look at these', [
        {
          assistantAttachmentId: 'attachment-1',
          attachmentKind: 'text-file',
          attachmentFileName: 'list.txt',
          attachmentFileText: 'eggs',
          attachmentImageDataUrl: null,
          attachmentFileBlob: new Blob(['eggs']),
          savedAttachmentVaultFileRelativePath: null,
        },
        {
          assistantAttachmentId: 'attachment-2',
          attachmentKind: 'image',
          attachmentFileName: 'garden.png',
          attachmentFileText: null,
          attachmentImageDataUrl: 'data:image/png;base64,AAAA',
          attachmentFileBlob: new Blob(['AAAA']),
          savedAttachmentVaultFileRelativePath: null,
        },
      ]),
    ).toEqual({ subscriptionTurnText: 'Look at these\n\n<attached-file name="list.txt">\neggs\n</attached-file>', subscriptionTurnPictureDataUrls: ['data:image/png;base64,AAAA'] })
  })

  it('carries the chat so far as text: the person’s messages and the answers, not what tools returned', () => {
    expect(formatPapelizSubscriptionEarlierConversationText([])).toBeNull()
    expect(
      formatPapelizSubscriptionEarlierConversationText([
        { role: 'user', content: 'Which notes mention watering?' },
        { role: 'assistant', content: null, tool_calls: [{ id: 'call-1', type: 'function', function: { name: 'searchVaultNotes', arguments: '{}' } }] },
        { role: 'tool', tool_call_id: 'call-1', content: '{"results":[]}' },
        { role: 'assistant', content: 'Two notes: [[Garden plan]] and [[Inbox]].' },
        { role: 'user', content: [{ type: 'text', text: 'And this one?' }, { type: 'image_url', image_url: { url: 'data:image/png;base64,AAAA' } }] },
      ]),
    ).toBe('User: Which notes mention watering?\n\nAssistant: Two notes: [[Garden plan]] and [[Inbox]].\n\nUser: And this one?\n[A picture]')
  })

  it('ends the chat so far with each proposal’s card as it stands, so the program learns the decision', () => {
    const proposalOutcomes = [
      { proposalDescription: 'the proposal for Projects/Garden plan.md', proposalStatus: 'accepted' as const, proposalProblem: null },
      { proposalDescription: 'the proposal for Inbox.md', proposalStatus: 'rejected' as const, proposalProblem: null },
      { proposalDescription: 'moving Old to the trash', proposalStatus: 'pending' as const, proposalProblem: null },
      { proposalDescription: 'the proposal for Ideas.md', proposalStatus: 'failed' as const, proposalProblem: 'The note is locked.' },
    ]
    expect(formatPapelizSubscriptionEarlierConversationText([{ role: 'user', content: 'Tidy my notes' }, { role: 'assistant', content: 'I proposed four changes.' }], proposalOutcomes)).toBe(
      [
        'User: Tidy my notes',
        '',
        'Assistant: I proposed four changes.',
        '',
        'The changes proposed in this chat, and what the user decided on each card:',
        '- The proposal for Projects/Garden plan.md: accepted, so the change is in the vault now.',
        '- The proposal for Inbox.md: rejected, so nothing changed.',
        '- Moving Old to the trash: still waiting for the user’s decision, so nothing has changed yet.',
        '- The proposal for Ideas.md: accepted, but it couldn’t be applied: The note is locked.',
      ].join('\n'),
    )
    expect(formatPapelizSubscriptionEarlierConversationText([], [])).toBeNull()
  })

  it('leaves the oldest messages out past its limit', () => {
    const longMessageText = 'a'.repeat(papelizSubscriptionEarlierConversationCharacterLimit / 2)
    const earlierConversationText = formatPapelizSubscriptionEarlierConversationText([
      { role: 'user', content: `first ${longMessageText}` },
      { role: 'assistant', content: `second ${longMessageText}` },
      { role: 'user', content: 'third' },
    ])
    expect(earlierConversationText?.startsWith('(Earlier messages left out.)')).toBe(true)
    expect(earlierConversationText).not.toMatch(/first/)
    expect(earlierConversationText).toMatch(/Assistant: second a+\n\nUser: third$/)
  })
})

describe('one subscription turn', () => {
  it('streams the answer, runs each note tool and answers it, and adds up the tokens and plan windows', async () => {
    const { desktopSubscriptions, noteToolAnswersById } = createScriptedDesktopSubscriptions(async ({ emitTurnEvent, waitForNoteToolAnswer }) => {
      emitTurnEvent({ subscriptionTurnEventKind: 'note-tool-call', noteToolCallId: 'tool-call-1', noteToolName: 'readVaultNote', noteToolArgumentsJson: '{"vaultNoteRelativePath":"Garden.md"}' })
      await waitForNoteToolAnswer('tool-call-1')
      emitTurnEvent({ subscriptionTurnEventKind: 'token-usage', inputTokenCount: 1000, outputTokenCount: 50, contextWindowTokenCount: 272_000 })
      emitTurnEvent({ subscriptionTurnEventKind: 'answer-text-delta', answerTextDelta: 'Three raised ' })
      emitTurnEvent({ subscriptionTurnEventKind: 'answer-text-delta', answerTextDelta: 'beds.' })
      emitTurnEvent({ subscriptionTurnEventKind: 'token-usage', inputTokenCount: 1200, outputTokenCount: 30, contextWindowTokenCount: 272_000 })
      emitTurnEvent({ subscriptionTurnEventKind: 'plan-window', planWindowKind: 'five-hour', planWindowUsedPercent: 21, planWindowResetsAt: null })
      emitTurnEvent({ subscriptionTurnEventKind: 'turn-finished' })
    })
    const streamedAnswerTextDeltas: string[] = []
    const runNoteToolCalls: PapelizChatToolCall[] = []
    const subscriptionTurnResult = await runPapelizSubscriptionTurn({
      desktopSubscriptions,
      subscriptionTurnRequest: testSubscriptionTurnRequest,
      abortSignal: new AbortController().signal,
      onAnswerTextDelta: (answerTextDelta) => streamedAnswerTextDeltas.push(answerTextDelta),
      runSubscriptionNoteToolCall: async (noteToolCall) => {
        runNoteToolCalls.push(noteToolCall)
        return { noteToolOutcomeText: '{"noteText":"Three raised beds."}', noteToolCallSucceeded: true }
      },
    })
    expect(runNoteToolCalls).toEqual([{ id: 'tool-call-1', type: 'function', function: { name: 'readVaultNote', arguments: '{"vaultNoteRelativePath":"Garden.md"}' } }])
    expect(noteToolAnswersById.get('tool-call-1')).toEqual({ noteToolOutcomeText: '{"noteText":"Three raised beds."}', noteToolCallSucceeded: true })
    expect(streamedAnswerTextDeltas).toEqual(['Three raised ', 'beds.'])
    expect(subscriptionTurnResult).toEqual({
      subscriptionAnswerText: 'Three raised beds.',
      subscriptionTurnTokenUsage: { turnInputTokenCount: 2200, turnOutputTokenCount: 80, turnModelCallCount: 2, turnContextTokenCount: 1230, isTurnTokenUsageEstimated: false },
      wasSubscriptionTurnStopped: false,
    })
    const { subscriptionPlanWindowsByProgramId, subscriptionContextWindowTokenCountByProgramId } = usePapelizAssistantSubscriptionPlanWindowsStore.getState()
    expect(subscriptionPlanWindowsByProgramId.codex).toEqual([expect.objectContaining({ subscriptionPlanWindowKind: 'five-hour', planWindowUsedPercent: 21 })])
    expect(subscriptionContextWindowTokenCountByProgramId.codex).toBe(272_000)
  })

  it('estimates the tokens when the program reports none', async () => {
    const { desktopSubscriptions } = createScriptedDesktopSubscriptions(async ({ emitTurnEvent }) => {
      emitTurnEvent({ subscriptionTurnEventKind: 'answer-text-delta', answerTextDelta: 'Done.' })
      emitTurnEvent({ subscriptionTurnEventKind: 'turn-finished' })
    })
    const subscriptionTurnResult = await runPapelizSubscriptionTurn({
      desktopSubscriptions,
      subscriptionTurnRequest: testSubscriptionTurnRequest,
      abortSignal: new AbortController().signal,
      onAnswerTextDelta: () => undefined,
      runSubscriptionNoteToolCall: vi.fn(),
    })
    expect(subscriptionTurnResult.subscriptionTurnTokenUsage).toMatchObject({ turnModelCallCount: 1, isTurnTokenUsageEstimated: true })
    expect(subscriptionTurnResult.subscriptionTurnTokenUsage.turnInputTokenCount).toBeGreaterThan(0)
  })

  it('fails naming the check the program failed', async () => {
    const { desktopSubscriptions } = createScriptedDesktopSubscriptions(async ({ emitTurnEvent }) => {
      emitTurnEvent({ subscriptionTurnEventKind: 'turn-failed', subscriptionCheckName: 'sign-in', turnFailureDetail: 'Codex says no one is signed in.' })
    })
    const subscriptionTurnPromise = runPapelizSubscriptionTurn({
      desktopSubscriptions,
      subscriptionTurnRequest: testSubscriptionTurnRequest,
      abortSignal: new AbortController().signal,
      onAnswerTextDelta: () => undefined,
      runSubscriptionNoteToolCall: vi.fn(),
    })
    await expect(subscriptionTurnPromise).rejects.toBeInstanceOf(PapelizSubscriptionTurnFailure)
    await expect(subscriptionTurnPromise).rejects.toMatchObject({
      subscriptionTurnFailureDetails: { subscriptionProgramId: 'codex', subscriptionCheckName: 'sign-in', turnFailureDetail: 'Codex says no one is signed in.' },
    })
  })

  it('stops the program on Stop, even while a note tool waits, and keeps what was answered', async () => {
    const { desktopSubscriptions, noteToolAnswersById, readCancelledSubscriptionTurnCount } = createScriptedDesktopSubscriptions(async ({ emitTurnEvent }) => {
      emitTurnEvent({ subscriptionTurnEventKind: 'answer-text-delta', answerTextDelta: 'I propose ' })
      emitTurnEvent({ subscriptionTurnEventKind: 'note-tool-call', noteToolCallId: 'tool-call-2', noteToolName: 'proposeVaultNoteEdit', noteToolArgumentsJson: '{}' })
    })
    const assistantAbortController = new AbortController()
    let reportNoteToolCallStarted = () => undefined as void
    const noteToolCallStarted = new Promise<void>((resolveNoteToolCallStarted) => (reportNoteToolCallStarted = resolveNoteToolCallStarted))
    const subscriptionTurnPromise = runPapelizSubscriptionTurn({
      desktopSubscriptions,
      subscriptionTurnRequest: testSubscriptionTurnRequest,
      abortSignal: assistantAbortController.signal,
      onAnswerTextDelta: () => undefined,
      // A card the person never decides on.
      runSubscriptionNoteToolCall: () => {
        reportNoteToolCallStarted()
        return new Promise(() => undefined)
      },
    })
    await noteToolCallStarted
    assistantAbortController.abort()
    await expect(subscriptionTurnPromise).resolves.toMatchObject({ subscriptionAnswerText: 'I propose ', wasSubscriptionTurnStopped: true })
    expect(readCancelledSubscriptionTurnCount()).toBe(1)
    expect(noteToolAnswersById.has('tool-call-2')).toBe(false)
  })
})
