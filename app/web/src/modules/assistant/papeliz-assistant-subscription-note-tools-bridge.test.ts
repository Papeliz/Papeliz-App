import { describe, expect, it, vi } from 'vitest'
import {
  isPapelizSubscriptionNoteToolCallSucceeded,
  runPapelizSubscriptionNoteToolCall,
  type PapelizSubscriptionNoteToolCallEvent,
} from './papeliz-assistant-subscription-note-tools-bridge'
import type { PapelizAssistantToolOutcome } from './papeliz-assistant-vault-tools'

function noteToolCallEvent(noteToolName: string, noteToolArguments: Record<string, unknown>): PapelizSubscriptionNoteToolCallEvent {
  return { subscriptionTurnEventKind: 'note-tool-call', noteToolCallId: 'note-tool-call-1', noteToolName, noteToolArgumentsJson: JSON.stringify(noteToolArguments) }
}

const readGardenOutcome: PapelizAssistantToolOutcome = {
  toolResultText: JSON.stringify({ vaultNoteRelativePath: 'Garden.md', noteText: 'Water twice a week.', isTruncated: false }),
  toolActivityKind: 'read',
  toolActivityLabel: 'Read',
  toolActivityVaultNoteRelativePaths: ['Garden.md'],
  proposalDraft: null,
}

const proposeCompostOutcome: PapelizAssistantToolOutcome = {
  toolResultText: JSON.stringify({ proposed: true, vaultNoteRelativePath: 'Compost.md', note: 'The user will decide whether to create it.' }),
  toolActivityKind: 'proposed',
  toolActivityLabel: 'Proposed a new note',
  toolActivityVaultNoteRelativePaths: [],
  proposalDraft: {
    assistantProposalKind: 'create-note',
    vaultNoteRelativePath: 'Compost.md',
    proposalReason: 'A note for the compost plan.',
    vaultNoteTextEdits: [],
    newVaultNoteText: 'Leaves and coffee grounds.',
    originalVaultNoteText: '',
    trashedVaultEntryRelativePaths: [],
  },
}

describe('the note tools bridge', () => {
  it('runs the event as the assistant’s own tool call and gives back its outcome', async () => {
    const runNoteToolCall = vi.fn(async () => readGardenOutcome)
    await expect(runPapelizSubscriptionNoteToolCall(noteToolCallEvent('readVaultNote', { vaultNoteRelativePath: 'Garden.md' }), runNoteToolCall)).resolves.toBe(readGardenOutcome)
    expect(runNoteToolCall).toHaveBeenCalledWith({ id: 'note-tool-call-1', type: 'function', function: { name: 'readVaultNote', arguments: '{"vaultNoteRelativePath":"Garden.md"}' } })
    expect(isPapelizSubscriptionNoteToolCallSucceeded(readGardenOutcome)).toBe(true)
  })

  it('gives back a proposal at once, as a call that succeeded and waits on its card', async () => {
    const proposeOutcome = await runPapelizSubscriptionNoteToolCall(noteToolCallEvent('proposeVaultNoteCreate', { vaultNoteRelativePath: 'Compost.md' }), async () => proposeCompostOutcome)
    expect(proposeOutcome.proposalDraft?.vaultNoteRelativePath).toBe('Compost.md')
    expect(JSON.parse(proposeOutcome.toolResultText)).toMatchObject({ proposed: true, vaultNoteRelativePath: 'Compost.md' })
    expect(isPapelizSubscriptionNoteToolCallSucceeded(proposeOutcome)).toBe(true)
  })

  it('runs the assistant’s own vault tools by default', async () => {
    // No vault is open in this test, which the vault tool says itself.
    const noVaultOutcome = await runPapelizSubscriptionNoteToolCall(noteToolCallEvent('listVaultNotes', {}))
    expect(noVaultOutcome.toolResultText).toBe(JSON.stringify({ error: 'No vault is open.' }))
    expect(isPapelizSubscriptionNoteToolCallSucceeded(noVaultOutcome)).toBe(false)
  })

  it('gives back a failed outcome when the tool throws', async () => {
    const thrownOutcome = await runPapelizSubscriptionNoteToolCall(noteToolCallEvent('searchVaultNotes', { query: 'garden' }), async () => {
      throw new Error('made-up failure')
    })
    expect(thrownOutcome.toolActivityKind).toBe('failed')
    expect(thrownOutcome.toolActivityLabel.startsWith('searchVaultNotes: ')).toBe(true)
    expect(thrownOutcome.proposalDraft).toBeNull()
    expect(JSON.parse(thrownOutcome.toolResultText)).toHaveProperty('error')
    expect(isPapelizSubscriptionNoteToolCallSucceeded(thrownOutcome)).toBe(false)
  })
})
