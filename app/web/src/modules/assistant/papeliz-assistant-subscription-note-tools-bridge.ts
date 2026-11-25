import type { PapelizSubscriptionTurnEvent } from '../desktop/papeliz-desktop-subscriptions-contract'
import { describePapelizErrorSentence } from '../vault/papeliz-failure-code-words'
import type { PapelizChatToolCall } from './papeliz-openai-compatible-client'
import { executePapelizAssistantVaultTool, type PapelizAssistantToolOutcome } from './papeliz-assistant-vault-tools'

// The note tools on a subscription, on the page's side. In Papeliz for Windows the person's own AI
// program (Codex, Muse Code) calls Papeliz's note tools through a small server the desktop app gives it;
// each call reaches the page as a `note-tool-call` turn event (papeliz-desktop-subscriptions-contract.ts).
// This bridge runs the call through the assistant's own executePapelizAssistantVaultTool; the conversation
// shows its line and any card, and the subscription turn sends the answer
// (papeliz-assistant-subscription-turn.ts).
//
// A write tool only proposes, and its call is answered at once, as an API key's is: the proposal waits on
// its card, which alone decides whether the note changes (at once under Bypass permission). A program may
// approve its own tool calls by itself, so the card is the one place a change is approved. The call is
// never held open for the person's decision, since a program may drop a tool server whose call waits too
// long; the program hears the card's outcome in the next turn.

export type PapelizSubscriptionNoteToolCallEvent = Extract<PapelizSubscriptionTurnEvent, { subscriptionTurnEventKind: 'note-tool-call' }>

// Runs one call and gives back its outcome, without answering it. Never rejects: a tool that throws
// comes back as a failed outcome, shown in the chat like any other.
export async function runPapelizSubscriptionNoteToolCall(
  noteToolCallEvent: PapelizSubscriptionNoteToolCallEvent,
  runNoteToolCall: (noteToolCall: PapelizChatToolCall) => Promise<PapelizAssistantToolOutcome> = executePapelizAssistantVaultTool,
): Promise<PapelizAssistantToolOutcome> {
  const noteToolCall: PapelizChatToolCall = {
    id: noteToolCallEvent.noteToolCallId,
    type: 'function',
    function: { name: noteToolCallEvent.noteToolName, arguments: noteToolCallEvent.noteToolArgumentsJson },
  }
  try {
    return await runNoteToolCall(noteToolCall)
  } catch (noteToolError) {
    const noteToolProblem = describePapelizErrorSentence(noteToolError)
    return {
      toolResultText: JSON.stringify({ error: noteToolProblem }),
      toolActivityKind: 'failed',
      toolActivityLabel: `${noteToolCall.function.name}: ${noteToolProblem}`,
      toolActivityVaultNoteRelativePaths: [],
      proposalDraft: null,
    }
  }
}

// Whether the program hears the call as succeeded: a failed outcome is an error for the program. A
// proposal succeeds: it is made, and waits on its card.
export function isPapelizSubscriptionNoteToolCallSucceeded(noteToolOutcome: PapelizAssistantToolOutcome): boolean {
  return noteToolOutcome.toolActivityKind !== 'failed'
}
