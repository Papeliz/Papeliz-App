import { create } from 'zustand'
import type {
  PapelizDesktopSubscriptions,
  PapelizSubscriptionCheckName,
  PapelizSubscriptionPlanWindowKind,
  PapelizSubscriptionProgramId,
  PapelizSubscriptionTurnRequest,
} from '../desktop/papeliz-desktop-subscriptions-contract'
import { buildPapelizAssistantUserMessageContent, type PapelizAssistantAttachment } from './papeliz-assistant-attachments'
import { findPapelizAssistantSubscriptionProviderPresetByProgramId } from './papeliz-assistant-subscription-providers'
import type { PapelizSubscriptionTurnTokenUsage } from './papeliz-assistant-token-usage'
import { estimatePapelizChatCompletionTokenUsage, type PapelizChatMessage, type PapelizChatToolCall } from './papeliz-openai-compatible-client'

// The subscription turn: in Papeliz for Windows, the assistant can answer through the person's own AI
// program (Codex, Muse Code, Grok Build, OpenCode), installed and signed in there, on the plan they
// already pay for. The desktop app's native side starts the program for each turn
// (papeliz-desktop-subscriptions-contract.ts); this file sends the turn, streams the answer back into
// the conversation (papeliz-assistant-conversation-store.ts), runs each note tool the program calls,
// and keeps what the program reports about the plan's limit windows. It also holds the words the chat
// shows for a subscription: the plan line above the box, the first-use card, "On your plan" and a
// failed answer that names its program and its check.

// The program's name as the chat shows it ("Codex", "Muse Code", "Grok Build", "OpenCode").
export function describePapelizSubscriptionProgramName(subscriptionProgramId: PapelizSubscriptionProgramId): string {
  return findPapelizAssistantSubscriptionProviderPresetByProgramId(subscriptionProgramId)?.subscriptionProviderDisplayName ?? subscriptionProgramId
}

// What each program's plan is called, and who makes the program.
const papelizSubscriptionProgramPlanWords: Readonly<
  Record<PapelizSubscriptionProgramId, { subscriptionPlanLineLeadText: string; subscriptionPlanName: string; subscriptionProgramMakerName: string }>
> = {
  codex: { subscriptionPlanLineLeadText: 'On your ChatGPT plan, through Codex', subscriptionPlanName: 'ChatGPT plan', subscriptionProgramMakerName: 'OpenAI' },
  muse: { subscriptionPlanLineLeadText: 'On your Muse Code plan', subscriptionPlanName: 'Meta plan', subscriptionProgramMakerName: 'Meta' },
  grok: { subscriptionPlanLineLeadText: 'On your xAI plan, through Grok Build', subscriptionPlanName: 'xAI plan', subscriptionProgramMakerName: 'xAI' },
  opencode: { subscriptionPlanLineLeadText: 'Through OpenCode on this computer', subscriptionPlanName: 'OpenCode provider', subscriptionProgramMakerName: 'OpenCode' },
}

// Each named check as Settings › AI Provider's Checks view lists it, so a failed answer names the same one.
export const papelizSubscriptionCheckLabels: Readonly<Record<PapelizSubscriptionCheckName, string>> = {
  'find-program': 'Program',
  version: 'Version',
  'sign-in': 'Sign-in',
  start: 'Start',
  'tools-off': 'Own tools off',
  turn: 'Turn',
  usage: 'Plan usage',
}

// ---------- the plan's limit windows ----------

// One of the plan's limit windows, as the program last reported it during a turn.
export interface PapelizSubscriptionPlanWindowReading {
  subscriptionPlanWindowKind: PapelizSubscriptionPlanWindowKind
  // 0 to 100.
  planWindowUsedPercent: number
  // Milliseconds since 1970; null when the program didn't say.
  planWindowResetsAt: number | null
  planWindowReportedAt: number
}

interface PapelizAssistantSubscriptionPlanWindowsState {
  // The latest reading of each window, by program, in the order the program first reported them.
  subscriptionPlanWindowsByProgramId: Partial<Record<PapelizSubscriptionProgramId, PapelizSubscriptionPlanWindowReading[]>>
  // The context window the program last reported (or the person's override of it), by program.
  subscriptionContextWindowTokenCountByProgramId: Partial<Record<PapelizSubscriptionProgramId, number>>
}

// Kept for this run of the app only: a program reports its windows again with each turn.
export const usePapelizAssistantSubscriptionPlanWindowsStore = create<PapelizAssistantSubscriptionPlanWindowsState>()(() => ({
  subscriptionPlanWindowsByProgramId: {},
  subscriptionContextWindowTokenCountByProgramId: {},
}))

export function rememberPapelizSubscriptionPlanWindow(
  subscriptionProgramId: PapelizSubscriptionProgramId,
  subscriptionPlanWindowReading: PapelizSubscriptionPlanWindowReading,
): void {
  usePapelizAssistantSubscriptionPlanWindowsStore.setState((planWindowsState) => {
    const knownPlanWindows = planWindowsState.subscriptionPlanWindowsByProgramId[subscriptionProgramId] ?? []
    const isPlanWindowKnown = knownPlanWindows.some(
      (knownPlanWindow) => knownPlanWindow.subscriptionPlanWindowKind === subscriptionPlanWindowReading.subscriptionPlanWindowKind,
    )
    return {
      subscriptionPlanWindowsByProgramId: {
        ...planWindowsState.subscriptionPlanWindowsByProgramId,
        [subscriptionProgramId]: isPlanWindowKnown
          ? knownPlanWindows.map((knownPlanWindow) =>
              knownPlanWindow.subscriptionPlanWindowKind === subscriptionPlanWindowReading.subscriptionPlanWindowKind ? subscriptionPlanWindowReading : knownPlanWindow,
            )
          : [...knownPlanWindows, subscriptionPlanWindowReading],
      },
    }
  })
}

export function rememberPapelizSubscriptionContextWindowTokenCount(subscriptionProgramId: PapelizSubscriptionProgramId, contextWindowTokenCount: number): void {
  if (!Number.isInteger(contextWindowTokenCount) || contextWindowTokenCount < 1) return
  if (usePapelizAssistantSubscriptionPlanWindowsStore.getState().subscriptionContextWindowTokenCountByProgramId[subscriptionProgramId] === contextWindowTokenCount) return
  usePapelizAssistantSubscriptionPlanWindowsStore.setState((planWindowsState) => ({
    subscriptionContextWindowTokenCountByProgramId: { ...planWindowsState.subscriptionContextWindowTokenCountByProgramId, [subscriptionProgramId]: contextWindowTokenCount },
  }))
}

// The window's name on its row: "5-hour window", "This week".
export function describePapelizSubscriptionPlanWindowKind(subscriptionPlanWindowKind: PapelizSubscriptionPlanWindowKind): string {
  if (subscriptionPlanWindowKind === 'five-hour') return '5-hour window'
  if (subscriptionPlanWindowKind === 'weekly') return 'This week'
  return '7-day window'
}

// The window inside a sentence: "the 5-hour window", "this week's window".
function describePapelizSubscriptionPlanWindowKindInSentence(subscriptionPlanWindowKind: PapelizSubscriptionPlanWindowKind): string {
  if (subscriptionPlanWindowKind === 'five-hour') return 'the 5-hour window'
  if (subscriptionPlanWindowKind === 'weekly') return 'this week’s window'
  return 'the 7-day window'
}

// The limit's short name: "5-hour", "weekly", "7-day".
function describePapelizSubscriptionPlanLimitKind(subscriptionPlanWindowKind: PapelizSubscriptionPlanWindowKind): string {
  if (subscriptionPlanWindowKind === 'five-hour') return '5-hour'
  if (subscriptionPlanWindowKind === 'weekly') return 'weekly'
  return '7-day'
}

export function readPapelizSubscriptionPlanWindowUsedPercent(subscriptionPlanWindowReading: PapelizSubscriptionPlanWindowReading): number {
  return Math.min(100, Math.max(0, Math.round(subscriptionPlanWindowReading.planWindowUsedPercent)))
}

const papelizOneDayMilliseconds = 24 * 60 * 60 * 1000

// When a window resets, as short as it reads well: a time within a day ("4:20 PM"), a weekday within a
// week ("Monday"), else a date ("Dec 3"). Null when the program didn't say.
export function describePapelizSubscriptionPlanWindowResetsAt(
  planWindowResetsAt: number | null,
  nowMilliseconds: number,
): { planWindowResetsAtText: string; planWindowResetsAtKind: 'time' | 'day' } | null {
  if (planWindowResetsAt === null || !Number.isFinite(planWindowResetsAt)) return null
  const millisecondsUntilReset = planWindowResetsAt - nowMilliseconds
  const resetsAtDate = new Date(planWindowResetsAt)
  if (millisecondsUntilReset < papelizOneDayMilliseconds) {
    return { planWindowResetsAtText: new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(resetsAtDate), planWindowResetsAtKind: 'time' }
  }
  if (millisecondsUntilReset < 7 * papelizOneDayMilliseconds) {
    return { planWindowResetsAtText: new Intl.DateTimeFormat(undefined, { weekday: 'long' }).format(resetsAtDate), planWindowResetsAtKind: 'day' }
  }
  return { planWindowResetsAtText: new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' }).format(resetsAtDate), planWindowResetsAtKind: 'day' }
}

// "Resets 4:20 PM", "Resets Monday"; null when not known. Read from when the window was reported, so
// a window that resets within a day of it shows the time.
export function describePapelizSubscriptionPlanWindowResetsAtShort(subscriptionPlanWindowReading: PapelizSubscriptionPlanWindowReading): string | null {
  const planWindowResetsAtWords = describePapelizSubscriptionPlanWindowResetsAt(subscriptionPlanWindowReading.planWindowResetsAt, subscriptionPlanWindowReading.planWindowReportedAt)
  return planWindowResetsAtWords === null ? null : `Resets ${planWindowResetsAtWords.planWindowResetsAtText}`
}

// "It resets at 4:20 PM.", "It resets on Monday."; null when not known.
function describePapelizSubscriptionPlanWindowResetsAtSentence(subscriptionPlanWindowReading: PapelizSubscriptionPlanWindowReading): string | null {
  const planWindowResetsAtWords = describePapelizSubscriptionPlanWindowResetsAt(subscriptionPlanWindowReading.planWindowResetsAt, subscriptionPlanWindowReading.planWindowReportedAt)
  if (planWindowResetsAtWords === null) return null
  return `It resets ${planWindowResetsAtWords.planWindowResetsAtKind === 'time' ? 'at' : 'on'} ${planWindowResetsAtWords.planWindowResetsAtText}.`
}

// The window the plan line and the ring's card lead with: the 5-hour one where the program reports it.
export function findPapelizSubscriptionLeadPlanWindow(
  subscriptionPlanWindows: readonly PapelizSubscriptionPlanWindowReading[] | undefined,
): PapelizSubscriptionPlanWindowReading | null {
  if (subscriptionPlanWindows === undefined || subscriptionPlanWindows.length === 0) return null
  return subscriptionPlanWindows.find((subscriptionPlanWindow) => subscriptionPlanWindow.subscriptionPlanWindowKind === 'five-hour') ?? subscriptionPlanWindows[0] ?? null
}

// A window that is used up, where there is one: the one that resets last, since it holds the plan back longest.
export function findPapelizSubscriptionUsedUpPlanWindow(
  subscriptionPlanWindows: readonly PapelizSubscriptionPlanWindowReading[] | undefined,
): PapelizSubscriptionPlanWindowReading | null {
  const usedUpPlanWindows = (subscriptionPlanWindows ?? []).filter((subscriptionPlanWindow) => readPapelizSubscriptionPlanWindowUsedPercent(subscriptionPlanWindow) >= 100)
  if (usedUpPlanWindows.length === 0) return null
  return usedUpPlanWindows.reduce((latestResettingPlanWindow, usedUpPlanWindow) =>
    (usedUpPlanWindow.planWindowResetsAt ?? Infinity) > (latestResettingPlanWindow.planWindowResetsAt ?? Infinity) ? usedUpPlanWindow : latestResettingPlanWindow,
  )
}

// The plan line above the chat box (3A): whose plan answers, and how much of its window is used.
export interface PapelizSubscriptionPlanLineWords {
  planLineLeadText: string
  // "38% of the 5-hour window", "5-hour limit reached"; null before the program has reported a window.
  planLineWindowText: string | null
  isPlanLimitReached: boolean
}

export function describePapelizSubscriptionPlanLine(
  subscriptionProgramId: PapelizSubscriptionProgramId,
  subscriptionPlanWindows: readonly PapelizSubscriptionPlanWindowReading[] | undefined,
): PapelizSubscriptionPlanLineWords {
  const usedUpPlanWindow = findPapelizSubscriptionUsedUpPlanWindow(subscriptionPlanWindows)
  const leadPlanWindow = findPapelizSubscriptionLeadPlanWindow(subscriptionPlanWindows)
  return {
    planLineLeadText: papelizSubscriptionProgramPlanWords[subscriptionProgramId].subscriptionPlanLineLeadText,
    planLineWindowText:
      usedUpPlanWindow !== null
        ? `${describePapelizSubscriptionPlanLimitKind(usedUpPlanWindow.subscriptionPlanWindowKind)} limit reached`
        : leadPlanWindow === null
          ? null
          : `${readPapelizSubscriptionPlanWindowUsedPercent(leadPlanWindow)}% of ${describePapelizSubscriptionPlanWindowKindInSentence(leadPlanWindow.subscriptionPlanWindowKind)}`,
    isPlanLimitReached: usedUpPlanWindow !== null,
  }
}

// ---------- the first-use card and the chat-copy line ----------

// The card the chat shows once for each program, until "Got It".
export function describePapelizSubscriptionFirstUseNotice(subscriptionProgramId: PapelizSubscriptionProgramId): {
  firstUseNoticeTitle: string
  firstUseNoticeParagraphs: string[]
} {
  const subscriptionProgramName = describePapelizSubscriptionProgramName(subscriptionProgramId)
  const { subscriptionPlanName, subscriptionProgramMakerName } = papelizSubscriptionProgramPlanWords[subscriptionProgramId]
  if (subscriptionProgramId === 'grok') {
    return {
      firstUseNoticeTitle: `${subscriptionProgramName} answers this chat`,
      firstUseNoticeParagraphs: [
        `Your messages and the notes the assistant reads go to ${subscriptionProgramMakerName} through ${subscriptionProgramName} on this computer, on your ${subscriptionPlanName}.`,
        'Grok Build’s own /privacy setting controls model-training consent on consumer plans.',
        describePapelizSubscriptionChatCopyLine(subscriptionProgramId),
      ],
    }
  }
  if (subscriptionProgramId === 'opencode') {
    return {
      firstUseNoticeTitle: `${subscriptionProgramName} answers this chat`,
      firstUseNoticeParagraphs: [
        'Your messages and the notes the assistant reads go to whichever AI provider you configured inside OpenCode on this computer, under that provider’s own terms.',
        describePapelizSubscriptionChatCopyLine(subscriptionProgramId),
      ],
    }
  }
  const isMuse = subscriptionProgramId === 'muse'
  return {
    firstUseNoticeTitle: `${subscriptionProgramName} answers this chat`,
    firstUseNoticeParagraphs: [
      `Your messages and the notes the assistant reads go to ${subscriptionProgramMakerName} through ${subscriptionProgramName} on this computer, on your ${subscriptionPlanName}.${isMuse ? ' Contributor mode stays off.' : ''}`,
      // The person's own instruction files and skills reach the program on every run; they go to the
      // person's own account, as when they use the program themselves.
      `Your own instructions${isMuse ? ' and skills' : ''} for ${subscriptionProgramName} go with each message too, to your own account, as when you use ${subscriptionProgramName} yourself.`,
      ...(isMuse ? ['Muse Code adds its own long instructions to every message, so each answer uses much more of your plan than the message alone would.'] : []),
      describePapelizSubscriptionChatCopyLine(subscriptionProgramId),
    ],
  }
}

// The program keeps its own copy of each chat, on this computer.
export function describePapelizSubscriptionChatCopyLine(subscriptionProgramId: PapelizSubscriptionProgramId): string {
  const subscriptionProgramName = describePapelizSubscriptionProgramName(subscriptionProgramId)
  return `${subscriptionProgramName} also keeps its own copy of each chat on this computer.`
}

// ---------- a failed answer ----------

// What ended a subscription turn: the program, the check that failed, and what happened.
export interface PapelizSubscriptionTurnFailureDetails {
  subscriptionProgramId: PapelizSubscriptionProgramId
  subscriptionCheckName: PapelizSubscriptionCheckName
  turnFailureDetail: string
  // True when a change was written into the vault during the turn (a card accepted, or Bypass permission).
  wereVaultNotesChangedInTurn: boolean
}

export class PapelizSubscriptionTurnFailure extends Error {
  override readonly name = 'PapelizSubscriptionTurnFailure'
  constructor(readonly subscriptionTurnFailureDetails: PapelizSubscriptionTurnFailureDetails) {
    super(subscriptionTurnFailureDetails.turnFailureDetail)
  }
}

function endWithPeriod(sentenceText: string): string {
  const trimmedSentenceText = sentenceText.trim()
  if (trimmedSentenceText.length === 0) return trimmedSentenceText
  return /[.!?…)]$/.test(trimmedSentenceText) ? trimmedSentenceText : `${trimmedSentenceText}.`
}

// The failed answer's words (4G): "Codex stopped" and "Turn check: …". A used-up plan window says when it
// resets instead, and that the person's other providers still work.
export function describePapelizSubscriptionTurnFailure(
  subscriptionTurnFailureDetails: PapelizSubscriptionTurnFailureDetails,
  subscriptionPlanWindows: readonly PapelizSubscriptionPlanWindowReading[] | undefined,
): { turnFailureTitle: string; turnFailureSentences: string[]; isPlanLimitFailure: boolean } {
  const subscriptionProgramName = describePapelizSubscriptionProgramName(subscriptionTurnFailureDetails.subscriptionProgramId)
  const usedUpPlanWindow = subscriptionTurnFailureDetails.subscriptionCheckName === 'usage' ? findPapelizSubscriptionUsedUpPlanWindow(subscriptionPlanWindows) : null
  if (usedUpPlanWindow !== null) {
    return {
      turnFailureTitle: `Your ${subscriptionProgramName} plan’s ${describePapelizSubscriptionPlanLimitKind(usedUpPlanWindow.subscriptionPlanWindowKind)} limit is reached`,
      turnFailureSentences: [
        ...[describePapelizSubscriptionPlanWindowResetsAtSentence(usedUpPlanWindow)].filter(
          (resetsAtSentence): resetsAtSentence is string => resetsAtSentence !== null,
        ),
        'Models from your other providers still work.',
      ],
      isPlanLimitFailure: true,
    }
  }
  const turnFailureDetail = endWithPeriod(subscriptionTurnFailureDetails.turnFailureDetail) || 'It ended without saying why.'
  return {
    turnFailureTitle: `${subscriptionProgramName} stopped`,
    turnFailureSentences: [
      `${papelizSubscriptionCheckLabels[subscriptionTurnFailureDetails.subscriptionCheckName]} check: ${turnFailureDetail}`,
      ...(subscriptionTurnFailureDetails.wereVaultNotesChangedInTurn ? [] : ['Your notes weren’t changed.']),
    ],
    isPlanLimitFailure: false,
  }
}

// ---------- what a turn sends ----------

// The message as the program gets it: its text (with any text files added to it) and its pictures.
export function buildPapelizSubscriptionTurnMessage(
  userMessageText: string,
  assistantAttachments: readonly PapelizAssistantAttachment[],
): { subscriptionTurnText: string; subscriptionTurnPictureDataUrls: string[] } {
  const userMessageContent = buildPapelizAssistantUserMessageContent(userMessageText, assistantAttachments)
  if (typeof userMessageContent === 'string') return { subscriptionTurnText: userMessageContent, subscriptionTurnPictureDataUrls: [] }
  return {
    subscriptionTurnText: userMessageContent
      .flatMap((userContentPart) => (userContentPart.type === 'text' ? [userContentPart.text] : []))
      .join('\n\n'),
    subscriptionTurnPictureDataUrls: userMessageContent.flatMap((userContentPart) => (userContentPart.type === 'image_url' ? [userContentPart.image_url.url] : [])),
  }
}

// The most of the chat so far a turn sends: past it, the oldest messages are left out.
export const papelizSubscriptionEarlierConversationCharacterLimit = 60_000

// A change proposed in the chat, and what the person has decided on its card so far.
export interface PapelizSubscriptionProposalOutcome {
  // As the assistant is told about it: "the proposal for Ideas.md", "moving Old/ to the trash".
  proposalDescription: string
  proposalStatus: 'pending' | 'accepted' | 'rejected' | 'failed'
  proposalProblem: string | null
}

// The most proposals the earlier conversation lists: the latest ones.
const papelizSubscriptionProposalOutcomeLimit = 30

// Each proposal's card as it stands, for the next turn: a program's call is answered as soon as the card
// shows, so the program learns the person's decision only from the turn after it.
export function describePapelizSubscriptionProposalOutcomes(proposalOutcomes: readonly PapelizSubscriptionProposalOutcome[]): string | null {
  if (proposalOutcomes.length === 0) return null
  const proposalOutcomeWords: Record<PapelizSubscriptionProposalOutcome['proposalStatus'], string> = {
    accepted: 'accepted, so the change is in the vault now',
    rejected: 'rejected, so nothing changed',
    pending: 'still waiting for the user’s decision, so nothing has changed yet',
    failed: 'accepted, but it couldn’t be applied',
  }
  return [
    'The changes proposed in this chat, and what the user decided on each card:',
    ...proposalOutcomes.slice(-papelizSubscriptionProposalOutcomeLimit).map((proposalOutcome) => {
      const proposalDescription = proposalOutcome.proposalDescription.charAt(0).toUpperCase() + proposalOutcome.proposalDescription.slice(1)
      const proposalProblem =
        proposalOutcome.proposalStatus === 'failed' && proposalOutcome.proposalProblem !== null ? `: ${proposalOutcome.proposalProblem.trim().replace(/[.\s]+$/, '')}` : ''
      return `- ${proposalDescription}: ${proposalOutcomeWords[proposalOutcome.proposalStatus]}${proposalProblem}.`
    }),
  ].join('\n')
}

// The chat so far as text, for a turn: every program session starts fresh, so each turn carries the
// conversation before it. The person's messages and the assistant's answers only; what a tool returned
// stays out, since it can be whole notes. After them, each proposal's card as it stands. Null when
// nothing came before.
export function formatPapelizSubscriptionEarlierConversationText(
  earlierProviderChatMessages: readonly PapelizChatMessage[],
  proposalOutcomes: readonly PapelizSubscriptionProposalOutcome[] = [],
): string | null {
  const earlierMessagesText = formatPapelizSubscriptionEarlierMessagesText(earlierProviderChatMessages)
  const proposalOutcomesText = describePapelizSubscriptionProposalOutcomes(proposalOutcomes)
  if (earlierMessagesText === null && proposalOutcomesText === null) return null
  return [earlierMessagesText, proposalOutcomesText].filter((earlierConversationPart) => earlierConversationPart !== null).join('\n\n')
}

function formatPapelizSubscriptionEarlierMessagesText(earlierProviderChatMessages: readonly PapelizChatMessage[]): string | null {
  const earlierConversationBlocks: string[] = []
  for (const earlierProviderChatMessage of earlierProviderChatMessages) {
    if (earlierProviderChatMessage.role === 'user') {
      const userMessageText =
        typeof earlierProviderChatMessage.content === 'string'
          ? earlierProviderChatMessage.content
          : earlierProviderChatMessage.content.map((userContentPart) => (userContentPart.type === 'text' ? userContentPart.text : '[A picture]')).join('\n')
      if (userMessageText.trim().length > 0) earlierConversationBlocks.push(`User: ${userMessageText.trim()}`)
    } else if (earlierProviderChatMessage.role === 'assistant' && earlierProviderChatMessage.content !== null && earlierProviderChatMessage.content.trim().length > 0) {
      earlierConversationBlocks.push(`Assistant: ${earlierProviderChatMessage.content.trim()}`)
    }
  }
  if (earlierConversationBlocks.length === 0) return null
  let earlierConversationCharacterCount = 0
  let firstKeptBlockIndex = earlierConversationBlocks.length
  while (firstKeptBlockIndex > 0) {
    const nextBlockCharacterCount = (earlierConversationBlocks[firstKeptBlockIndex - 1]?.length ?? 0) + 2
    // The latest message always goes, cut to the limit when it alone is longer.
    if (firstKeptBlockIndex < earlierConversationBlocks.length && earlierConversationCharacterCount + nextBlockCharacterCount > papelizSubscriptionEarlierConversationCharacterLimit) break
    earlierConversationCharacterCount += nextBlockCharacterCount
    firstKeptBlockIndex -= 1
  }
  const keptBlocks = earlierConversationBlocks.slice(firstKeptBlockIndex)
  const earlierConversationText = keptBlocks.join('\n\n').slice(-papelizSubscriptionEarlierConversationCharacterLimit)
  return firstKeptBlockIndex > 0 ? `(Earlier messages left out.)\n\n${earlierConversationText}` : earlierConversationText
}

// What Papeliz's instructions say the assistant runs on, for a subscription. The conversation adds who
// the assistant is after it, as for an API key.
export function describePapelizSubscriptionRunningProgram(subscriptionProgramId: PapelizSubscriptionProgramId, chosenModelName: string | null): string {
  const subscriptionProgramName = describePapelizSubscriptionProgramName(subscriptionProgramId)
  const chosenModelPhrase = chosenModelName === null ? `with the model ${subscriptionProgramName} picks` : `with the model “${chosenModelName}”`
  if (subscriptionProgramId === 'opencode') {
    return `You run inside ${subscriptionProgramName}, using whichever AI provider the user configured inside ${subscriptionProgramName}, ${chosenModelPhrase}. When asked which model or provider you are, say that, and never guess beyond it.`
  }
  const { subscriptionPlanName } = papelizSubscriptionProgramPlanWords[subscriptionProgramId]
  return `You run inside ${subscriptionProgramName}, on the user’s own ${subscriptionPlanName}, ${chosenModelPhrase}. When asked which model or provider you are, say that, and never guess beyond it.`
}

// ---------- one turn ----------

export interface PapelizSubscriptionNoteToolAnswer {
  noteToolOutcomeText: string
  noteToolCallSucceeded: boolean
}

export interface PapelizSubscriptionTurnRun {
  desktopSubscriptions: PapelizDesktopSubscriptions
  subscriptionTurnRequest: PapelizSubscriptionTurnRequest
  abortSignal: AbortSignal
  onAnswerTextDelta: (answerTextDelta: string) => void
  // Runs one note tool the program called, and gives back the answer it gets. A write tool is answered
  // as soon as its card shows: the card, not the program, decides whether the change is made.
  runSubscriptionNoteToolCall: (noteToolCall: PapelizChatToolCall) => Promise<PapelizSubscriptionNoteToolAnswer>
}

export interface PapelizSubscriptionTurnResult {
  subscriptionAnswerText: string
  subscriptionTurnTokenUsage: PapelizSubscriptionTurnTokenUsage
  // Stop was pressed: the program was ended, and the answer is what came before it.
  wasSubscriptionTurnStopped: boolean
}

// Starts one turn and follows it to its end. Resolves with the answer and its tokens when the turn
// finishes or is stopped; rejects with PapelizSubscriptionTurnFailure, naming the check, when it fails.
// Note tool calls run one at a time, in the order the program made them.
export function runPapelizSubscriptionTurn(subscriptionTurnRun: PapelizSubscriptionTurnRun): Promise<PapelizSubscriptionTurnResult> {
  const { desktopSubscriptions, subscriptionTurnRequest, abortSignal } = subscriptionTurnRun
  const subscriptionProgramId = subscriptionTurnRequest.subscriptionProgramId
  return new Promise<PapelizSubscriptionTurnResult>((resolveTurn, rejectTurn) => {
    let subscriptionAnswerText = ''
    let wasSubscriptionTurnStopped = false
    let isTurnSettled = false
    let noteToolCallQueue: Promise<void> = Promise.resolve()
    const reportedTokenUsage = { turnInputTokenCount: 0, turnOutputTokenCount: 0, turnModelCallCount: 0, turnContextTokenCount: 0 }

    // Where the program reported no counts: about four characters a token, over what was sent and received.
    const readTurnTokenUsage = (): PapelizSubscriptionTurnTokenUsage => {
      if (reportedTokenUsage.turnModelCallCount > 0) return { ...reportedTokenUsage, isTurnTokenUsageEstimated: false }
      const estimatedTokenUsage = estimatePapelizChatCompletionTokenUsage({
        sentChatMessages: [
          { role: 'system', content: subscriptionTurnRequest.papelizAssistantInstructionsText },
          {
            role: 'user',
            content: [
              { type: 'text', text: [subscriptionTurnRequest.earlierConversationText ?? '', subscriptionTurnRequest.subscriptionTurnText].join('\n\n') },
              ...subscriptionTurnRequest.subscriptionTurnPictureDataUrls.map((pictureDataUrl) => ({ type: 'image_url' as const, image_url: { url: pictureDataUrl } })),
            ],
          },
        ],
        sentChatTools: subscriptionTurnRequest.noteToolDefinitions,
        receivedAssistantText: subscriptionAnswerText,
      })
      return {
        turnInputTokenCount: estimatedTokenUsage.completionInputTokenCount,
        turnOutputTokenCount: estimatedTokenUsage.completionOutputTokenCount,
        turnModelCallCount: 1,
        turnContextTokenCount: estimatedTokenUsage.completionInputTokenCount + estimatedTokenUsage.completionOutputTokenCount,
        isTurnTokenUsageEstimated: true,
      }
    }

    const settleTurn = (settleWith: () => void) => {
      if (isTurnSettled) return
      isTurnSettled = true
      abortSignal.removeEventListener('abort', stopSubscriptionTurn)
      settleWith()
    }

    const subscriptionTurnHandle = desktopSubscriptions.startSubscriptionTurn(subscriptionTurnRequest, (subscriptionTurnEvent) => {
      if (isTurnSettled) return
      switch (subscriptionTurnEvent.subscriptionTurnEventKind) {
        case 'answer-text-delta':
          if (subscriptionTurnEvent.answerTextDelta.length === 0) return
          subscriptionAnswerText += subscriptionTurnEvent.answerTextDelta
          subscriptionTurnRun.onAnswerTextDelta(subscriptionTurnEvent.answerTextDelta)
          return
        case 'note-tool-call': {
          const noteToolCall: PapelizChatToolCall = {
            id: subscriptionTurnEvent.noteToolCallId,
            type: 'function',
            function: { name: subscriptionTurnEvent.noteToolName, arguments: subscriptionTurnEvent.noteToolArgumentsJson },
          }
          noteToolCallQueue = noteToolCallQueue.then(async () => {
            if (isTurnSettled || abortSignal.aborted) return
            const noteToolAnswer = await subscriptionTurnRun.runSubscriptionNoteToolCall(noteToolCall).catch(
              (noteToolError: unknown): PapelizSubscriptionNoteToolAnswer => ({
                noteToolOutcomeText: JSON.stringify({ error: noteToolError instanceof Error ? noteToolError.message : 'The tool couldn’t run.' }),
                noteToolCallSucceeded: false,
              }),
            )
            if (isTurnSettled || abortSignal.aborted) return
            await desktopSubscriptions
              .answerSubscriptionNoteToolCall(noteToolCall.id, noteToolAnswer.noteToolOutcomeText, noteToolAnswer.noteToolCallSucceeded)
              .catch(() => undefined)
          })
          return
        }
        case 'token-usage':
          reportedTokenUsage.turnInputTokenCount += subscriptionTurnEvent.inputTokenCount
          reportedTokenUsage.turnOutputTokenCount += subscriptionTurnEvent.outputTokenCount
          reportedTokenUsage.turnModelCallCount += 1
          reportedTokenUsage.turnContextTokenCount = subscriptionTurnEvent.inputTokenCount + subscriptionTurnEvent.outputTokenCount
          if (subscriptionTurnEvent.contextWindowTokenCount !== null) rememberPapelizSubscriptionContextWindowTokenCount(subscriptionProgramId, subscriptionTurnEvent.contextWindowTokenCount)
          return
        case 'plan-window':
          rememberPapelizSubscriptionPlanWindow(subscriptionProgramId, {
            subscriptionPlanWindowKind: subscriptionTurnEvent.planWindowKind,
            planWindowUsedPercent: subscriptionTurnEvent.planWindowUsedPercent,
            planWindowResetsAt: subscriptionTurnEvent.planWindowResetsAt,
            planWindowReportedAt: Date.now(),
          })
          return
        case 'turn-finished':
          // The answer ends once every tool call has been answered; a stopped turn doesn't wait for them.
          void (wasSubscriptionTurnStopped ? Promise.resolve() : noteToolCallQueue).then(() =>
            settleTurn(() => resolveTurn({ subscriptionAnswerText, subscriptionTurnTokenUsage: readTurnTokenUsage(), wasSubscriptionTurnStopped })),
          )
          return
        case 'turn-failed':
          void (wasSubscriptionTurnStopped ? Promise.resolve() : noteToolCallQueue).then(() =>
            settleTurn(() =>
              // A stopped turn that the program's ending made fail is still a stop.
              wasSubscriptionTurnStopped
                ? resolveTurn({ subscriptionAnswerText, subscriptionTurnTokenUsage: readTurnTokenUsage(), wasSubscriptionTurnStopped })
                : rejectTurn(
                    new PapelizSubscriptionTurnFailure({
                      subscriptionProgramId,
                      subscriptionCheckName: subscriptionTurnEvent.subscriptionCheckName,
                      turnFailureDetail: subscriptionTurnEvent.turnFailureDetail,
                      wereVaultNotesChangedInTurn: false,
                    }),
                  ),
            ),
          )
          return
      }
    })

    function stopSubscriptionTurn() {
      if (wasSubscriptionTurnStopped || isTurnSettled) return
      wasSubscriptionTurnStopped = true
      subscriptionTurnHandle.cancelSubscriptionTurn()
    }
    if (abortSignal.aborted) stopSubscriptionTurn()
    else abortSignal.addEventListener('abort', stopSubscriptionTurn, { once: true })
  })
}
