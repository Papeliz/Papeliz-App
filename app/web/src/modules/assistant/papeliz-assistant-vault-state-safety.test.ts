import { EditorState } from '@codemirror/state'
import type { EditorView } from '@codemirror/view'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { usePapelizNoteChecksStore } from '../note-checks/papeliz-note-checks-store'
import { writePapelizMediaFileToVault } from '../note-editor/papeliz-note-attachment-files'
import { createPapelizFakeVaultFolder } from '../vault/papeliz-fake-file-system-access.test-support'
import { PapelizFolderOnDiskVaultAdapter } from '../vault/papeliz-folder-on-disk-vault-adapter'
import { PapelizInMemoryVaultAdapter } from '../vault/papeliz-in-memory-vault-adapter'
import { PapelizSingleFileReadOnlyVaultAdapter } from '../vault/papeliz-single-file-read-only-vault-adapter'
import { PapelizVaultOperationError } from '../vault/papeliz-vault-adapter'
import { makePapelizEndToEndVault } from '../vault/papeliz-vault-encryption'
import { usePapelizVaultEncryptionDeviceStoreForTests } from '../vault/papeliz-vault-encryption-device-store'
import { usePapelizVaultArgon2idSettingsForTests } from '../vault/papeliz-vault-encryption-passphrase-key'
import { startPapelizVaultKnowledgeSync, usePapelizVaultKnowledgeStore } from '../workspace/papeliz-vault-knowledge-store'
import { sanitizePapelizChatAttachmentFileName, usePapelizWorkspaceStore } from '../workspace/papeliz-workspace-store'
import { usePapelizChatImagineStore } from './papeliz-assistant-chat-imagine-store'
import { PapelizAssistantChatView } from './papeliz-assistant-chat-view'
import { usePapelizAssistantConversationStore } from './papeliz-assistant-conversation-store'
import { usePapelizImagineAskStore } from './papeliz-assistant-imagine-ask-store'
import { savePapelizImaginePictureAt, usePapelizImagineStore } from './papeliz-assistant-imagine-store'
import { createPapelizInlineEditExtension, setPapelizInlineEditRangeEffect } from './papeliz-assistant-inline-edit-extension'
import { usePapelizInlineEditStore } from './papeliz-assistant-inline-edit-store'
import { requestPapelizInlineMediaActionForNextCard, takePapelizPendingInlineMediaAction } from './papeliz-assistant-inline-media-request'
import { papelizInlineAudioFileMaximumByteCount, usePapelizInlineMediaStore } from './papeliz-assistant-inline-media-store'
import { PapelizAssistantProposalCard } from './papeliz-assistant-proposal-card'
import { usePapelizAssistantProviderSettingsStore } from './papeliz-assistant-provider-settings-store'
import { usePapelizAssistantRunOptionsStore } from './papeliz-assistant-run-options-store'
import { executePapelizAssistantVaultTool } from './papeliz-assistant-vault-tools'
import { applyPapelizVaultNoteTextEdits } from './papeliz-vault-note-text-edits'

// During renderToStaticMarkup, React's useSyncExternalStore reads getInitialState instead of live
// state; bind the conversation store selector hook to live getState so card/chat snapshots render live state.
vi.mock('./papeliz-assistant-conversation-store', async (importOriginal) => {
  const actualStoreModule = await importOriginal<typeof import('./papeliz-assistant-conversation-store')>()
  const originalStore = actualStoreModule.usePapelizAssistantConversationStore
  const ssrAwareConversationStore = Object.assign(
    <SelectedValue,>(selector?: (state: ReturnType<typeof originalStore.getState>) => SelectedValue) => {
      const currentState = originalStore.getState()
      return selector === undefined ? currentState : selector(currentState)
    },
    originalStore,
  )
  return { ...actualStoreModule, usePapelizAssistantConversationStore: ssrAwareConversationStore }
})

const cleanOneByOnePngBytes = Uint8Array.from(
  Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==', 'base64'),
)

function makeCleanTestPngBlob(): Blob {
  return new Blob([cleanOneByOnePngBytes], { type: 'image/png' })
}

async function openInMemoryTestVault(
  papelizVaultId: string,
  vaultAdapter: PapelizInMemoryVaultAdapter,
  firstVaultNoteRelativePathToOpen: string | null = null,
) {
  await usePapelizWorkspaceStore.getState().openVaultInWorkspace(
    { papelizVaultId, papelizVaultDisplayName: papelizVaultId, papelizVaultAdapter: vaultAdapter },
    { firstVaultNoteRelativePathToOpen, firstNoteViewMode: 'md-code', expandAllTopLevelFolders: false },
  )
}

function configureTestApiKeyProvider() {
  usePapelizAssistantProviderSettingsStore.setState({
    activeAssistantProviderId: 'openai',
    providerSettingsByProviderId: {
      openai: {
        papelizAssistantProviderId: 'openai',
        providerApiKey: 'papeliz-test-key-not-a-real-key',
        providerBaseUrl: 'https://papeliz-test-provider.invalid/v1',
        providerModelName: 'gpt-test',
      },
    },
  })
}

function createFakeInlineEditorView(initialDocumentText: string, inlineEditFrom: number, inlineEditTo: number): EditorView {
  let editorState = EditorState.create({
    doc: initialDocumentText,
    extensions: [createPapelizInlineEditExtension({} as HTMLElement, { current: { openInlineEdit: () => undefined } })],
  })
  editorState = editorState.update({ effects: setPapelizInlineEditRangeEffect.of({ inlineEditFrom, inlineEditTo }) }).state
  const fakeEditorView = {
    get state() {
      return editorState
    },
    dispatch(transactionSpec: Parameters<EditorState['update']>[0]) {
      editorState = editorState.update(transactionSpec).state
    },
    focus() {
      return undefined
    },
  }
  return fakeEditorView as unknown as EditorView
}

beforeEach(() => {
  configureTestApiKeyProvider()
  usePapelizAssistantRunOptionsStore.setState({ assistantMode: 'write', assistantChangePermission: 'review-changes' })
  usePapelizNoteChecksStore.setState({ syncHeldFilesByVaultId: {} })
})

afterEach(async () => {
  await usePapelizWorkspaceStore.getState().closeVaultInWorkspace()
  usePapelizWorkspaceStore.getState().takeLockedEndToEndVaultForUnlock()
  usePapelizVaultArgon2idSettingsForTests(null)
  usePapelizVaultEncryptionDeviceStoreForTests(null)
  usePapelizNoteChecksStore.setState({ syncHeldFilesByVaultId: {} })
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('cross-vault binding and vault-close memory cleanup', () => {
  it('refuses applying a proposal or saving an Imagine picture created for another vault', async () => {
    const vaultAAdapter = new PapelizInMemoryVaultAdapter([{ vaultNoteRelativePath: 'Plan.md', vaultNoteText: 'Alpha' }])
    const vaultBAdapter = new PapelizInMemoryVaultAdapter([{ vaultNoteRelativePath: 'Plan.md', vaultNoteText: 'Alpha' }])
    await openInMemoryTestVault('vault-a', vaultAAdapter, 'Plan.md')
    const stopVaultKnowledgeSync = startPapelizVaultKnowledgeSync()
    await vi.waitFor(() => expect(usePapelizVaultKnowledgeStore.getState().vaultNoteIndexEntriesByRelativePath['Plan.md']).toBeDefined())

    const editOutcome = await executePapelizAssistantVaultTool({
      id: 'call_edit',
      type: 'function',
      function: {
        name: 'proposeVaultNoteEdit',
        arguments: JSON.stringify({
          vaultNoteRelativePath: 'Plan.md',
          edits: [{ findText: 'Alpha', replaceWithText: 'Beta' }],
          reason: 'Update wording.',
        }),
      },
    })
    expect(editOutcome.proposalDraft?.papelizVaultId).toBe('vault-a')

    await usePapelizImagineStore.getState().bringInImaginePictureFiles([new File([cleanOneByOnePngBytes], 'fox.png', { type: 'image/png' })])
    const pictureFromVaultA = usePapelizImagineStore.getState().imaginePictures[0]!
    expect(pictureFromVaultA.papelizVaultId).toBe('vault-a')

    await openInMemoryTestVault('vault-b', vaultBAdapter, 'Plan.md')
    // Switching vaults already wiped both stores.
    expect(usePapelizAssistantConversationStore.getState().assistantProposalsById).toEqual({})
    expect(usePapelizImagineStore.getState().imaginePictures).toEqual([])

    // Even if a stale vault-A proposal or picture is re-injected while vault B is open, cross-vault apply fails closed.
    usePapelizAssistantConversationStore.setState({
      chatVaultId: 'vault-b',
      assistantProposalsById: {
        'stale-proposal': {
          ...editOutcome.proposalDraft!,
          assistantProposalId: 'stale-proposal',
          proposalStatus: 'pending',
          proposalProblem: null,
        },
      },
    })
    await usePapelizAssistantConversationStore.getState().acceptAssistantProposal('stale-proposal')
    expect(usePapelizAssistantConversationStore.getState().assistantProposalsById['stale-proposal']).toMatchObject({
      proposalStatus: 'failed',
      proposalProblem: 'This proposal belongs to another vault.',
    })
    expect(await vaultBAdapter.readVaultNoteText('Plan.md')).toBe('Alpha')

    usePapelizImagineStore.setState({
      imaginePictures: [pictureFromVaultA],
      imaginePictureInsertion: {
        imaginePictureId: pictureFromVaultA.imaginePictureId,
        papelizVaultId: 'vault-a',
        vaultNoteRelativePath: 'Plan.md',
        vaultNoteTextWhenProposed: 'Alpha',
        plannedPictureVaultFileRelativePath: 'Attachments/fox.png',
        pictureNoteTextInsertion: { insertedAtTextOffset: 5, insertedNoteText: '\n\n![fox](Attachments/fox.png)', editedVaultNoteText: 'Alpha\n\n![fox](Attachments/fox.png)' },
        insertionStage: 'proposed',
        insertionProblem: null,
      },
    })
    await usePapelizImagineStore.getState().saveImaginePictureToVault(pictureFromVaultA.imaginePictureId)
    expect(usePapelizImagineStore.getState().imaginePictures[0]?.imaginePictureProblem).toBe('This picture belongs to another vault.')
    await expect(savePapelizImaginePictureAt(pictureFromVaultA.imaginePictureId, 'Attachments/fox.png')).rejects.toThrow('This picture belongs to another vault.')
    await usePapelizImagineStore.getState().acceptImaginePictureInsertion()
    expect(usePapelizImagineStore.getState().imaginePictureInsertion).toMatchObject({
      insertionStage: 'failed',
      insertionProblem: 'This picture belongs to another vault.',
    })
    expect(vaultBAdapter.readVaultAttachmentFile('Attachments/fox.png')).toBeNull()
    stopVaultKnowledgeSync()
  })

  it('aborts in-flight work, revokes preview URLs, and wipes all assistant/media stores on End-to-end vault lock and inline-edit close', async () => {
    usePapelizVaultArgon2idSettingsForTests({ argon2idMemoryKibibytes: 64, argon2idPassCount: 1, argon2idParallelism: 1 })
    const fakeVaultRootHandle = await createPapelizFakeVaultFolder('Secret E2E Vault', {})
    const endToEndMakeResult = await makePapelizEndToEndVault({
      newVaultOpenVault: {
        papelizVaultId: 'e2e-wipe-vault',
        papelizVaultDisplayName: 'Secret E2E Vault',
        papelizVaultAdapter: new PapelizFolderOnDiskVaultAdapter(fakeVaultRootHandle.asFileSystemDirectoryHandle()),
      },
      vaultPassphrase: 'secret-passphrase-for-wipe-test',
    })
    if (endToEndMakeResult.endToEndVaultUnlockOutcome !== 'unlocked') throw new Error('Expected unlocked End-to-end vault')
    await endToEndMakeResult.papelizOpenVault.papelizVaultAdapter.createVaultNote('Secret.md', '# Top Secret\nSensitive line.')
    await usePapelizWorkspaceStore.getState().openVaultInWorkspace(
      endToEndMakeResult.papelizOpenVault,
      { firstVaultNoteRelativePathToOpen: 'Secret.md', firstNoteViewMode: 'md-code', expandAllTopLevelFolders: false },
    )

    const revokedPreviewUrls: string[] = []
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation((previewUrl) => {
      revokedPreviewUrls.push(previewUrl)
    })

    const observedAbortSignals: AbortSignal[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_requestUrl: string, requestInit?: RequestInit) => {
        if (requestInit?.signal !== undefined && requestInit.signal !== null) observedAbortSignals.push(requestInit.signal)
        return new Promise<Response>((_resolve, reject) => {
          requestInit?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')))
        })
      }),
    )

    // Populate all six stores with sensitive E2E plaintext and start in-flight requests.
    usePapelizAssistantConversationStore.setState({
      composerDraftText: 'Sensitive draft prompt',
      queuedAssistantMessages: [{ queuedMessageId: 'q-1', queuedMessageText: 'Sensitive queued message' }],
      pendingSelectionContext: { vaultNoteRelativePath: 'Secret.md', selectedText: 'Sensitive line.' },
    })
    const pendingConversationRun = usePapelizAssistantConversationStore.getState().sendAssistantMessage('Tell me about Sensitive line.')

    await usePapelizImagineStore.getState().bringInImaginePictureFiles([new File([cleanOneByOnePngBytes], 'secret-scan.png', { type: 'image/png' })])
    const createdPreviewUrl = usePapelizImagineStore.getState().imaginePictures[0]!.imaginePicturePreviewUrl
    usePapelizImagineStore.getState().setImaginePromptText('Secret visual prompt')

    usePapelizChatImagineStore.setState({
      chatImagineRunsById: {
        'run-1': {
          chatImagineRunId: 'run-1',
          imaginePromptText: 'Secret chat picture',
          chatImagineRunStage: 'making',
          imaginePictureIds: [],
          chatImagineRunProblem: null,
          imageModelLabel: 'test-model',
        },
      },
    })

    usePapelizImagineAskStore.setState({ imagineAskDraftText: 'Ask about secret diagram' })
    const pendingImagineAskRun = usePapelizImagineAskStore.getState().sendImagineAskQuestion()

    const fakeEditorView = createFakeInlineEditorView('Sensitive line.', 0, 15)
    usePapelizInlineEditStore.getState().openInlineEdit(fakeEditorView, 'Sensitive line.', 'Secret')
    usePapelizInlineEditStore.getState().setInlineEditInstruction('Rewrite sensitive line')
    usePapelizInlineEditStore.setState({ replacementPassageText: 'Rewritten secret line', inlineEditStage: 'review' })
    requestPapelizInlineMediaActionForNextCard('imagine')
    usePapelizInlineMediaStore.setState({ inlineImaginePromptText: 'Inline secret prompt', inlineTranscriptText: 'Spoken secret' })

    // Verify closeInlineEdit wipes plaintext fields immediately too.
    usePapelizInlineEditStore.getState().closeInlineEdit()
    expect(usePapelizInlineEditStore.getState()).toMatchObject({
      inlineEditEditorView: null,
      inlineEditVaultId: null,
      selectedPassageText: '',
      vaultNoteTitle: '',
      inlineEditInstruction: '',
      replacementPassageText: '',
      inlineEditProblem: null,
    })

    // Re-open inline edit so locking the E2E vault also proves inline-edit wipe on vault lock.
    usePapelizInlineEditStore.getState().openInlineEdit(fakeEditorView, 'Sensitive line.', 'Secret')
    usePapelizInlineEditStore.setState({ inlineEditInstruction: 'Secret edit', replacementPassageText: 'Secret output' })
    requestPapelizInlineMediaActionForNextCard('transcribe')

    await vi.waitFor(() => expect(observedAbortSignals.length).toBeGreaterThanOrEqual(2))

    await usePapelizWorkspaceStore.getState().lockOpenEndToEndVault()
    await Promise.allSettled([pendingConversationRun, pendingImagineAskRun])

    expect(observedAbortSignals.every((signal) => signal.aborted)).toBe(true)
    expect(revokedPreviewUrls).toContain(createdPreviewUrl)

    const conversationAfterLock = usePapelizAssistantConversationStore.getState()
    expect(conversationAfterLock.chatVaultId).toBeNull()
    expect(conversationAfterLock.chatEntries).toEqual([])
    expect(conversationAfterLock.providerChatMessages).toEqual([])
    expect(conversationAfterLock.assistantProposalsById).toEqual({})
    expect(conversationAfterLock.composerDraftText).toBe('')
    expect(conversationAfterLock.queuedAssistantMessages).toEqual([])
    expect(conversationAfterLock.pendingAssistantAttachments).toEqual([])
    expect(conversationAfterLock.pendingSelectionContext).toBeNull()
    expect(conversationAfterLock.isAssistantRunning).toBe(false)

    const imagineAfterLock = usePapelizImagineStore.getState()
    expect(imagineAfterLock.imaginePromptText).toBe('')
    expect(imagineAfterLock.imaginePictures).toEqual([])
    expect(imagineAfterLock.imagineThreadEntries).toEqual([])
    expect(imagineAfterLock.imaginePictureInsertion).toBeNull()

    expect(usePapelizChatImagineStore.getState().chatImagineRunsById).toEqual({})

    const imagineAskAfterLock = usePapelizImagineAskStore.getState()
    expect(imagineAskAfterLock.imagineAskDraftText).toBe('')
    expect(imagineAskAfterLock.imagineAskEntries).toEqual([])

    const inlineEditAfterLock = usePapelizInlineEditStore.getState()
    expect(inlineEditAfterLock.selectedPassageText).toBe('')
    expect(inlineEditAfterLock.vaultNoteTitle).toBe('')
    expect(inlineEditAfterLock.inlineEditInstruction).toBe('')
    expect(inlineEditAfterLock.replacementPassageText).toBe('')

    const inlineMediaAfterLock = usePapelizInlineMediaStore.getState()
    expect(inlineMediaAfterLock.inlineImaginePromptText).toBe('')
    expect(inlineMediaAfterLock.inlineTranscriptText).toBe('')
    expect(takePapelizPendingInlineMediaAction()).toBeNull()
  })
})

describe('atomic proposal application, double-apply locking, append guard, and rollback', () => {
  it('marks proposals applying synchronously, blocks concurrent double-apply and Accept All races, and disables UI buttons while applying', async () => {
    let releaseDiskWrite: (() => void) | null = null
    const flushPendingDiskWrite = () => {
      const pendingRelease = releaseDiskWrite
      releaseDiskWrite = null
      pendingRelease?.()
    }
    let diskWriteCount = 0
    class PapelizSlowWriteVaultAdapter extends PapelizInMemoryVaultAdapter {
      override async writeVaultNoteText(vaultNoteRelativePath: string, vaultNoteText: string): Promise<void> {
        diskWriteCount += 1
        await new Promise<void>((resolve) => {
          releaseDiskWrite = resolve
        })
        return super.writeVaultNoteText(vaultNoteRelativePath, vaultNoteText)
      }
    }

    const vaultAdapter = new PapelizSlowWriteVaultAdapter([
      { vaultNoteRelativePath: 'One.md', vaultNoteText: 'Line A' },
      { vaultNoteRelativePath: 'Two.md', vaultNoteText: 'Line B' },
    ])
    await openInMemoryTestVault('double-apply-vault', vaultAdapter)

    usePapelizAssistantConversationStore.setState({
      chatVaultId: 'double-apply-vault',
      assistantProposalsById: {
        'prop-1': {
          assistantProposalId: 'prop-1',
          assistantProposalKind: 'edit-note',
          papelizVaultId: 'double-apply-vault',
          vaultNoteRelativePath: 'One.md',
          proposalReason: 'Update One',
          vaultNoteTextEdits: [{ findText: 'Line A', replaceWithText: 'Line A2' }],
          newVaultNoteText: 'Line A2',
          originalVaultNoteText: 'Line A',
          trashedVaultEntryRelativePaths: [],
          proposalStatus: 'pending',
          proposalProblem: null,
        },
        'prop-2': {
          assistantProposalId: 'prop-2',
          assistantProposalKind: 'edit-note',
          papelizVaultId: 'double-apply-vault',
          vaultNoteRelativePath: 'Two.md',
          proposalReason: 'Update Two',
          vaultNoteTextEdits: [{ findText: 'Line B', replaceWithText: 'Line B2' }],
          newVaultNoteText: 'Line B2',
          originalVaultNoteText: 'Line B',
          trashedVaultEntryRelativePaths: [],
          proposalStatus: 'pending',
          proposalProblem: null,
        },
      },
    })

    const firstAcceptAll = usePapelizAssistantConversationStore.getState().acceptAllPendingAssistantProposals()
    try {
      // Synchronously transitions to 'applying' before any await completes.
      expect(usePapelizAssistantConversationStore.getState().assistantProposalsById['prop-1']?.proposalStatus).toBe('applying')

      // Render card and chat view while 'applying' to verify Accept, Reject, and Accept All are disabled.
      const renderedCardMarkup = renderToStaticMarkup(createElement(PapelizAssistantProposalCard, { assistantProposalId: 'prop-1' }))
      expect(renderedCardMarkup).toMatch(/<button[^>]*disabled=""[^>]*>.*?Accept<\/button>/)
      expect(renderedCardMarkup).toMatch(/<button[^>]*disabled=""[^>]*>Reject<\/button>/)
      const renderedChatMarkup = renderToStaticMarkup(createElement(PapelizAssistantChatView))
      expect(renderedChatMarkup).toMatch(/<button[^>]*disabled=""[^>]*>Accept All<\/button>/)

      // Second concurrent clicks on Accept and Accept All are ignored.
      const duplicateSingleAccept = usePapelizAssistantConversationStore.getState().acceptAssistantProposal('prop-1')
      const duplicateAcceptAll = usePapelizAssistantConversationStore.getState().acceptAllPendingAssistantProposals()
      await duplicateSingleAccept
      await duplicateAcceptAll

      await vi.waitFor(() => expect(releaseDiskWrite).not.toBeNull())
      expect(diskWriteCount).toBe(1)
      flushPendingDiskWrite()

      await vi.waitFor(() => expect(releaseDiskWrite).not.toBeNull())
      expect(diskWriteCount).toBe(2)
      flushPendingDiskWrite()
      await firstAcceptAll
    } finally {
      flushPendingDiskWrite()
    }

    expect(diskWriteCount).toBe(2)
    expect(usePapelizAssistantConversationStore.getState().assistantProposalsById['prop-1']?.proposalStatus).toBe('accepted')
    expect(usePapelizAssistantConversationStore.getState().assistantProposalsById['prop-2']?.proposalStatus).toBe('accepted')
    expect(await vaultAdapter.readVaultNoteText('One.md')).toBe('Line A2')
    expect(await vaultAdapter.readVaultNoteText('Two.md')).toBe('Line B2')
  })

  it('refuses stale append edits when the note changed since the proposal was built', async () => {
    expect(
      applyPapelizVaultNoteTextEdits('Original\nNew line', [{ findText: '', replaceWithText: 'Appended' }], {
        expectedBaseVaultNoteTextForAppend: 'Original',
      }),
    ).toEqual({
      vaultNoteTextEditsOutcome: 'refused',
      vaultNoteTextEditsProblem: 'the note changed since this addition was proposed.',
    })

    const vaultAdapter = new PapelizInMemoryVaultAdapter([{ vaultNoteRelativePath: 'Log.md', vaultNoteText: 'Original' }])
    await openInMemoryTestVault('append-guard-vault', vaultAdapter)
    usePapelizAssistantConversationStore.setState({
      chatVaultId: 'append-guard-vault',
      assistantProposalsById: {
        'append-prop': {
          assistantProposalId: 'append-prop',
          assistantProposalKind: 'edit-note',
          papelizVaultId: 'append-guard-vault',
          vaultNoteRelativePath: 'Log.md',
          proposalReason: 'Add a summary line.',
          vaultNoteTextEdits: [{ findText: '', replaceWithText: 'Summary' }],
          newVaultNoteText: 'Original\n\nSummary',
          originalVaultNoteText: 'Original',
          trashedVaultEntryRelativePaths: [],
          proposalStatus: 'pending',
          proposalProblem: null,
        },
      },
    })
    await vaultAdapter.writeVaultNoteText('Log.md', 'Original\nManual edit')
    await usePapelizAssistantConversationStore.getState().acceptAssistantProposal('append-prop')
    expect(usePapelizAssistantConversationStore.getState().assistantProposalsById['append-prop']).toMatchObject({
      proposalStatus: 'failed',
      proposalProblem: 'the note changed since this addition was proposed.',
    })
    expect(await vaultAdapter.readVaultNoteText('Log.md')).toBe('Original\nManual edit')
  })

  it('applies closed-note edits atomically over concurrent queued writes, reindexes knowledge, and announces cross-tab changes', async () => {
    const fakeVaultRootHandle = await createPapelizFakeVaultFolder('Atomic Vault', { 'Garden.md': '# Garden\n\nAlpha\nBeta\n' })
    const folderVaultAdapter = new PapelizFolderOnDiskVaultAdapter(fakeVaultRootHandle.asFileSystemDirectoryHandle())
    const stopVaultKnowledgeSync = startPapelizVaultKnowledgeSync()
    await usePapelizWorkspaceStore.getState().openVaultInWorkspace(
      { papelizVaultId: 'atomic-closed-vault', papelizVaultDisplayName: 'Atomic Vault', papelizVaultAdapter: folderVaultAdapter },
      { firstVaultNoteRelativePathToOpen: null, firstNoteViewMode: 'md-code', expandAllTopLevelFolders: false },
    )
    await vi.waitFor(() => expect(usePapelizVaultKnowledgeStore.getState().vaultNoteIndexEntriesByRelativePath['Garden.md']).toBeDefined())

    const announcedChanges: Array<string[] | null> = []
    const peerTabVaultChangeChannel = new BroadcastChannel('papeliz:vault-changes:v1')
    ;(peerTabVaultChangeChannel as BroadcastChannel & { unref?: () => void }).unref?.()
    peerTabVaultChangeChannel.onmessage = (messageEvent: MessageEvent<{ papelizVaultId?: string; changedVaultNoteRelativePaths?: string[] | null }>) => {
      if (messageEvent.data?.papelizVaultId === 'atomic-closed-vault') {
        announcedChanges.push(messageEvent.data.changedVaultNoteRelativePaths ?? null)
      }
    }

    try {
      // Queue a concurrent write that runs ahead of the assistant edit inside the workspace queue.
      let releaseFirstWrite: (() => void) | null = null
      const firstWritePromise = usePapelizWorkspaceStore.getState().runVaultWriteInWorkspaceOrder(async () => {
        await new Promise<void>((resolve) => {
          releaseFirstWrite = resolve
        })
        await folderVaultAdapter.writeVaultNoteText('Garden.md', '# Garden\n\nAlpha concurrent\nBeta\n')
      })

      const queuedAssistantEdit = usePapelizWorkspaceStore.getState().editVaultNoteTextFromAssistant(
        'Garden.md',
        (latestText) => latestText.replace('Beta', 'Beta updated #fresh'),
        'atomic-closed-vault',
      )

      await vi.waitFor(() => expect(releaseFirstWrite).not.toBeNull())
      releaseFirstWrite!()
      await Promise.all([firstWritePromise, queuedAssistantEdit])

      expect(await folderVaultAdapter.readVaultNoteText('Garden.md')).toBe('# Garden\n\nAlpha concurrent\nBeta updated #fresh\n')
      expect(usePapelizVaultKnowledgeStore.getState().vaultNoteIndexEntriesByRelativePath['Garden.md']?.vaultNoteTags).toContain('fresh')
      await vi.waitFor(() => expect(announcedChanges).toContainEqual(['Garden.md']))
    } finally {
      peerTabVaultChangeChannel.close()
      stopVaultKnowledgeSync()
    }
  })

  it('refuses open-note apply on save-failed and rolls back draft text when disk save fails or triggers a clash', async () => {
    let shouldFailNextDiskWrite = false
    const fakeVaultRootHandle = await createPapelizFakeVaultFolder('Rollback Vault', { 'Draft.md': '# Draft\n\nLine one\nLine two\n' })
    class PapelizFailingWriteFolderAdapter extends PapelizFolderOnDiskVaultAdapter {
      override async writeVaultNoteText(vaultNoteRelativePath: string, vaultNoteText: string): Promise<void> {
        if (shouldFailNextDiskWrite) throw new PapelizVaultOperationError('Disk Full')
        return super.writeVaultNoteText(vaultNoteRelativePath, vaultNoteText)
      }
    }
    const folderVaultAdapter = new PapelizFailingWriteFolderAdapter(fakeVaultRootHandle.asFileSystemDirectoryHandle())
    await usePapelizWorkspaceStore.getState().openVaultInWorkspace(
      { papelizVaultId: 'rollback-vault', papelizVaultDisplayName: 'Rollback Vault', papelizVaultAdapter: folderVaultAdapter },
      { firstVaultNoteRelativePathToOpen: 'Draft.md', firstNoteViewMode: 'md-code', expandAllTopLevelFolders: false },
    )

    // 1. Standing save-failed refuses without mutating the draft.
    const loadedDraft = usePapelizWorkspaceStore.getState().loadedVaultNotesByRelativePath['Draft.md']!
    usePapelizWorkspaceStore.setState((state) => ({
      loadedVaultNotesByRelativePath: {
        ...state.loadedVaultNotesByRelativePath,
        'Draft.md': { ...loadedDraft, draftVaultNoteText: '# Draft\n\nUnsaved user text\n', noteSaveState: 'save-failed', noteSaveErrorMessage: 'Disk Full' },
      },
    }))
    await expect(
      usePapelizWorkspaceStore.getState().writeVaultNoteTextFromAssistant('Draft.md', '# Draft\n\nAssistant text\n', 'accepted-change', 'rollback-vault'),
    ).rejects.toThrow('Disk Full')
    expect(usePapelizWorkspaceStore.getState().loadedVaultNotesByRelativePath['Draft.md']?.draftVaultNoteText).toBe('# Draft\n\nUnsaved user text\n')

    // Restore clean saved state, then fail the disk write during assistant apply and verify rollback.
    usePapelizWorkspaceStore.setState((state) => ({
      loadedVaultNotesByRelativePath: {
        ...state.loadedVaultNotesByRelativePath,
        'Draft.md': { ...loadedDraft, draftVaultNoteText: '# Draft\n\nLine one\nLine two\n', noteSaveState: 'saved', noteSaveErrorMessage: null },
      },
    }))
    shouldFailNextDiskWrite = true
    await expect(
      usePapelizWorkspaceStore.getState().writeVaultNoteTextFromAssistant('Draft.md', '# Draft\n\nLine one edited\nLine two\n', 'accepted-change', 'rollback-vault'),
    ).rejects.toThrow('Disk Full')
    shouldFailNextDiskWrite = false
    expect(usePapelizWorkspaceStore.getState().loadedVaultNotesByRelativePath['Draft.md']).toMatchObject({
      draftVaultNoteText: '# Draft\n\nLine one\nLine two\n',
      noteSaveState: 'saved',
    })

    // 2. Newly triggered save-conflict on same line rolls back draftVaultNoteText and clears the triggered conflict.
    await folderVaultAdapter.writeVaultNoteText('Draft.md', '# Draft\n\nLine one changed elsewhere\nLine two\n')
    await expect(
      usePapelizWorkspaceStore.getState().writeVaultNoteTextFromAssistant('Draft.md', '# Draft\n\nLine one assistant\nLine two\n', 'accepted-change', 'rollback-vault'),
    ).rejects.toThrow('Changed Elsewhere Too')
    const noteAfterConflictRollback = usePapelizWorkspaceStore.getState().loadedVaultNotesByRelativePath['Draft.md']!
    expect(noteAfterConflictRollback.draftVaultNoteText).toBe('# Draft\n\nLine one\nLine two\n')
    expect(usePapelizWorkspaceStore.getState().vaultNoteSaveConflictsByLoadedNoteSessionId[noteAfterConflictRollback.loadedNoteSessionId]).toBeUndefined()
  })
})

describe('unified locks, attachment sanitization, media pre-checks, audio cap, single-file guards, and atomic trash', () => {
  it('enforces whole-vault, single-file, hidden-folder, and folder locks on media and chat attachments, and sanitizes filenames', async () => {
    expect(sanitizePapelizChatAttachmentFileName('CON.png')).toEqual({ attachmentBaseName: 'attachment-CON', attachmentExtension: '.png' })
    expect(sanitizePapelizChatAttachmentFileName('nul .png')).toEqual({ attachmentBaseName: 'attachment-nul', attachmentExtension: '.png' })
    expect(sanitizePapelizChatAttachmentFileName('bad\u0007name..png')).toEqual({ attachmentBaseName: 'bad-name', attachmentExtension: '.png' })

    const vaultAdapter = new PapelizInMemoryVaultAdapter([{ vaultNoteRelativePath: 'Notes.md', vaultNoteText: '# Notes' }])
    await openInMemoryTestVault('locks-media-vault', vaultAdapter, 'Notes.md')

    // Hidden folder refused for media writes.
    await expect(writePapelizMediaFileToVault('.git/hooks/pic.png', makeCleanTestPngBlob(), 'locks-media-vault')).rejects.toThrow('Hidden Folder')
    // Locked Attachments folder refused.
    usePapelizWorkspaceStore.setState({ lockedVaultEntryRelativePaths: ['Attachments'] })
    await expect(writePapelizMediaFileToVault('Attachments/fox.png', makeCleanTestPngBlob(), 'locks-media-vault')).rejects.toThrow('Folder Locked')
    // Whole-vault lock refused on both media and chat attachments.
    usePapelizWorkspaceStore.setState({ isWholeVaultEditingLocked: true, lockedVaultEntryRelativePaths: [] })
    await expect(writePapelizMediaFileToVault('Attachments/fox.png', makeCleanTestPngBlob(), 'locks-media-vault')).rejects.toThrow('All Notes Locked')
    await expect(usePapelizWorkspaceStore.getState().createChatAttachmentFileFromAssistant('leaf.png', makeCleanTestPngBlob())).rejects.toThrow('All Notes Locked')

    // Unlocking allows sanitized reserved-name chat attachment save.
    usePapelizWorkspaceStore.setState({ isWholeVaultEditingLocked: false })
    const savedChatAttachmentPath = await usePapelizWorkspaceStore.getState().createChatAttachmentFileFromAssistant('CON.png', makeCleanTestPngBlob())
    expect(savedChatAttachmentPath).toBe('.csessions/attachments/attachment-CON.png')

    // Single-file read-only vault refuses media writes, chat attachments, and plan build actions.
    const singleFileAdapter = new PapelizSingleFileReadOnlyVaultAdapter({
      singleFileName: 'OnlyNote.md',
      singleFileWholePath: null,
      readSingleFileText: async () => '# Only Note',
    })
    await usePapelizWorkspaceStore.getState().openVaultInWorkspace(
      { papelizVaultId: 'single-file-vault', papelizVaultDisplayName: 'OnlyNote.md', papelizVaultAdapter: singleFileAdapter },
      { firstVaultNoteRelativePathToOpen: 'OnlyNote.md', firstNoteViewMode: 'md-code', expandAllTopLevelFolders: false },
    )
    await expect(writePapelizMediaFileToVault('Attachments/fox.png', makeCleanTestPngBlob(), 'single-file-vault')).rejects.toThrow('Read Only File')
    await expect(usePapelizWorkspaceStore.getState().createChatAttachmentFileFromAssistant('leaf.png', makeCleanTestPngBlob())).rejects.toThrow('Read Only File')

    usePapelizAssistantRunOptionsStore.setState({ assistantMode: 'plan' })
    usePapelizAssistantConversationStore.setState({
      chatVaultId: 'single-file-vault',
      chatEntries: [
        {
          chatEntryId: 'plan-entry-1',
          chatEntryKind: 'assistant-message',
          chatEntryText: '# Plan\nGoal: Test\n- [ ] Step 1',
          isChatEntryStreaming: false,
          assistantMessageMode: 'plan',
          assistantPlanDocument: {
            planTitle: 'Plan',
            planGoalText: 'Test',
            planAssumedText: null,
            planBuildPhase: 'draft',
            planSteps: [{ planStepId: 'step-1', planStepWords: 'Step 1', planStepStatus: 'to-do', planStepProblem: null, planStepProposalIds: [] }],
          },
          savedPlanVaultNoteRelativePath: null,
        },
      ],
    })
    await usePapelizAssistantConversationStore.getState().buildAssistantPlan('plan-entry-1')
    expect(usePapelizAssistantRunOptionsStore.getState().assistantMode).toBe('plan')
    expect(usePapelizAssistantConversationStore.getState().chatEntries[0]).toMatchObject({
      savedPlanVaultNoteRelativePath: null,
    })
  })

  it('pre-checks locks and save state before saving Imagine or inline pictures, cleans up orphans on late write failure, and enforces the 100 MB audio cap', async () => {
    vi.stubGlobal('document', {
      querySelectorAll: () => [],
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    })
    const fakeVaultRootHandle = await createPapelizFakeVaultFolder('Media Precheck Vault', { 'Story.md': '# Story\n\nParagraph' })
    const vaultAdapter = new PapelizFolderOnDiskVaultAdapter(fakeVaultRootHandle.asFileSystemDirectoryHandle())
    await usePapelizWorkspaceStore.getState().openVaultInWorkspace(
      { papelizVaultId: 'media-precheck-vault', papelizVaultDisplayName: 'Media Precheck Vault', papelizVaultAdapter: vaultAdapter },
      { firstVaultNoteRelativePathToOpen: 'Story.md', firstNoteViewMode: 'md-code', expandAllTopLevelFolders: false },
    )
    await usePapelizImagineStore.getState().bringInImaginePictureFiles([new File([cleanOneByOnePngBytes], 'fox.png', { type: 'image/png' })])
    const imaginePicture = usePapelizImagineStore.getState().imaginePictures[0]!

    // Whole-vault lock refuses proposeImaginePictureInNote.
    usePapelizWorkspaceStore.setState({ isWholeVaultEditingLocked: true })
    await usePapelizImagineStore.getState().proposeImaginePictureInNote(imaginePicture.imaginePictureId)
    expect(usePapelizImagineStore.getState().imaginePictureInsertion).toBeNull()
    expect(usePapelizImagineStore.getState().imaginePictures[0]?.imaginePictureProblem).toContain('Every note is locked')
    usePapelizWorkspaceStore.setState({ isWholeVaultEditingLocked: false })

    // Propose normally, then put the target note in save-failed before Accept -> zero orphan attachment written.
    await usePapelizImagineStore.getState().proposeImaginePictureInNote(imaginePicture.imaginePictureId)
    const insertion = usePapelizImagineStore.getState().imaginePictureInsertion!
    expect(insertion).not.toBeNull()
    const loadedStory = usePapelizWorkspaceStore.getState().loadedVaultNotesByRelativePath['Story.md']!
    usePapelizWorkspaceStore.setState((state) => ({
      loadedVaultNotesByRelativePath: {
        ...state.loadedVaultNotesByRelativePath,
        'Story.md': { ...loadedStory, noteSaveState: 'save-failed', noteSaveErrorMessage: 'Disk Full' },
      },
    }))
    await usePapelizImagineStore.getState().acceptImaginePictureInsertion()
    expect(usePapelizImagineStore.getState().imaginePictureInsertion?.insertionStage).toBe('failed')
    expect(await vaultAdapter.listVaultAttachmentFileRelativePaths()).toEqual([])

    // Restore clean note state, fail writeVaultNoteText after attachment write -> freshly saved orphan is moved to .trash/.
    usePapelizWorkspaceStore.setState((state) => ({
      loadedVaultNotesByRelativePath: {
        ...state.loadedVaultNotesByRelativePath,
        'Story.md': { ...loadedStory, noteSaveState: 'saved', noteSaveErrorMessage: null },
      },
    }))
    usePapelizImagineStore.setState({ imaginePictureInsertion: { ...insertion, insertionStage: 'proposed', insertionProblem: null } })
    const writeSpy = vi.spyOn(vaultAdapter, 'writeVaultNoteText').mockRejectedValueOnce(new PapelizVaultOperationError('Disk Full'))
    await usePapelizImagineStore.getState().acceptImaginePictureInsertion()
    writeSpy.mockRestore()
    expect(usePapelizImagineStore.getState().imaginePictureInsertion?.insertionStage).toBe('failed')
    expect(await vaultAdapter.listVaultAttachmentFileRelativePaths()).toEqual([])
    expect(usePapelizImagineStore.getState().imaginePictures[0]?.savedVaultFileRelativePath).toBeNull()

    // Early 100 MiB audio cap refuses oversized audio before model lookup or transcription.
    const oversizedAudioFile = new File([new Uint8Array([0])], 'huge.wav', { type: 'audio/wav' })
    Object.defineProperty(oversizedAudioFile, 'size', { value: papelizInlineAudioFileMaximumByteCount + 1 })
    await usePapelizInlineMediaStore.getState().transcribeInlineAudioFile(oversizedAudioFile)
    expect(usePapelizInlineMediaStore.getState()).toMatchObject({
      inlineMediaStage: 'failed',
      inlineMediaProblem: 'Audio files must be 100 MB or smaller.',
    })

    // acceptInlineMedia pre-checks note lock before writing any picture file.
    const fakeEditorView = createFakeInlineEditorView('# Story\n\nParagraph', 9, 18)
    usePapelizInlineEditStore.getState().openInlineEdit(fakeEditorView, 'Paragraph', 'Story')
    usePapelizWorkspaceStore.setState({ lockedVaultEntryRelativePaths: ['Story.md'] })
    usePapelizInlineMediaStore.setState({
      inlineMediaAction: 'imagine',
      inlineMediaStage: 'review',
      inlineImaginePictureId: imaginePicture.imaginePictureId,
      inlineInsertedBlockText: '![fox](Attachments/inline-fox.png)',
    })
    await usePapelizInlineMediaStore.getState().acceptInlineMedia()
    expect(usePapelizInlineMediaStore.getState().inlineMediaStage).toBe('failed')
    expect(await vaultAdapter.listVaultAttachmentFileRelativePaths()).toEqual([])
  })

  it('validates all entries upfront in moveVaultEntriesToTrashFromAssistant so partial moves never occur', async () => {
    const vaultAdapter = new PapelizInMemoryVaultAdapter([
      { vaultNoteRelativePath: 'KeepSafe.md', vaultNoteText: 'safe' },
      { vaultNoteRelativePath: 'Locked.md', vaultNoteText: 'locked' },
      { vaultNoteRelativePath: 'Folder/LockedChild.md', vaultNoteText: 'child' },
      { vaultNoteRelativePath: '.csessions/2026-10-28 0900 Chat.md', vaultNoteText: 'chat' },
    ])
    await openInMemoryTestVault('atomic-trash-vault', vaultAdapter)
    usePapelizWorkspaceStore.setState({ lockedVaultEntryRelativePaths: ['Locked.md', 'Folder/LockedChild.md'] })

    await expect(
      usePapelizWorkspaceStore.getState().moveVaultEntriesToTrashFromAssistant(['KeepSafe.md', 'Locked.md'], 'atomic-trash-vault'),
    ).rejects.toThrow('Note Locked')
    expect(await vaultAdapter.readVaultNoteText('KeepSafe.md')).toBe('safe')

    await expect(
      usePapelizWorkspaceStore.getState().moveVaultEntriesToTrashFromAssistant(['KeepSafe.md', 'Folder'], 'atomic-trash-vault'),
    ).rejects.toThrow('A note inside this folder is locked')
    expect(await vaultAdapter.readVaultNoteText('KeepSafe.md')).toBe('safe')

    await expect(
      usePapelizWorkspaceStore.getState().moveVaultEntriesToTrashFromAssistant(['KeepSafe.md', '.csessions/2026-10-28 0900 Chat.md'], 'atomic-trash-vault'),
    ).rejects.toThrow('Saved chats cannot be moved to the trash.')
    expect(await vaultAdapter.readVaultNoteText('KeepSafe.md')).toBe('safe')
  })
})

describe('proposeVaultNoteCreate path and collision validation', () => {
  it('rejects reserved chat-session folders, empty or whitespace-padded segments, control characters, trailing dots, Windows reserved stems, and tree collisions', async () => {
    const vaultAdapter = new PapelizInMemoryVaultAdapter([
      { vaultNoteRelativePath: 'Existing.md', vaultNoteText: '# Existing' },
      { vaultNoteRelativePath: 'Archive.md/Child.md', vaultNoteText: '# Child' },
    ])
    await openInMemoryTestVault('create-validation-vault', vaultAdapter)
    const stopVaultKnowledgeSync = startPapelizVaultKnowledgeSync()
    await vi.waitFor(() => expect(usePapelizVaultKnowledgeStore.getState().vaultNoteIndexEntriesByRelativePath['Existing.md']).toBeDefined())
    usePapelizWorkspaceStore.setState((state) => ({
      vaultTreeEntries: [
        ...state.vaultTreeEntries,
        { vaultEntryRelativePath: 'PlainFile', vaultEntryKind: 'text-file', vaultEntryName: 'PlainFile' },
        { vaultEntryRelativePath: 'Data.md', vaultEntryKind: 'folder', vaultEntryName: 'Data.md' },
      ],
    }))

    const rejectedPaths = [
      'Chat Sessions/Note.md',
      'chat sessions/Note.md',
      '.csessions/Note.md',
      '.chatsession/Note.md',
      'Ideas//Note.md',
      '/Ideas/Note.md',
      'Ideas/Note.md/',
      'Ideas/ Note.md',
      'Ideas/Note ',
      ' Ideas/Note.md',
      'Ideas/Bad\u0007.md',
      'Ideas/Note.',
      'CON',
      'CON.md',
      'Ideas/lpt1.md',
      'existing.md',
      'data.md',
      'PlainFile/Nested.md',
      'Archive.md',
    ]

    for (const candidatePath of rejectedPaths) {
      const toolOutcome = await executePapelizAssistantVaultTool({
        id: `call_${candidatePath}`,
        type: 'function',
        function: {
          name: 'proposeVaultNoteCreate',
          arguments: JSON.stringify({ vaultNoteRelativePath: candidatePath, noteText: '# Test', reason: 'Test validation.' }),
        },
      })
      expect(toolOutcome.toolActivityKind, `Expected "${candidatePath}" to be rejected`).toBe('failed')
      expect(toolOutcome.proposalDraft, `Expected no proposalDraft for "${candidatePath}"`).toBeNull()
    }

    const validOutcome = await executePapelizAssistantVaultTool({
      id: 'call_valid',
      type: 'function',
      function: {
        name: 'proposeVaultNoteCreate',
        arguments: JSON.stringify({ vaultNoteRelativePath: 'Ideas/Clean Note.md', noteText: '# Clean', reason: 'Valid note.' }),
      },
    })
    expect(validOutcome.toolActivityKind).toBe('proposed')
    expect(validOutcome.proposalDraft).toMatchObject({
      assistantProposalKind: 'create-note',
      papelizVaultId: 'create-validation-vault',
      vaultNoteRelativePath: 'Ideas/Clean Note.md',
    })
    stopVaultKnowledgeSync()
  })
})

describe('workspace settings file serialization through exclusive vault turns', () => {
  it('runs settings writes inside runVaultChangeExclusively in order with note writes without deadlocking', async () => {
    const operationTimeline: string[] = []
    let activeExclusiveCount = 0
    let maxConcurrentExclusiveCount = 0

    class PapelizSerializedSettingsVaultAdapter extends PapelizInMemoryVaultAdapter {
      async runVaultChangeExclusively<VaultChangeResult>(vaultChange: () => Promise<VaultChangeResult>): Promise<VaultChangeResult> {
        activeExclusiveCount += 1
        maxConcurrentExclusiveCount = Math.max(maxConcurrentExclusiveCount, activeExclusiveCount)
        try {
          return await vaultChange()
        } finally {
          activeExclusiveCount -= 1
        }
      }

      override async writePapelizVaultSettingsFile(papelizVaultSettingsFileName: string, papelizVaultSettingsFileText: string): Promise<void> {
        operationTimeline.push(`settings:${papelizVaultSettingsFileName}:exclusive=${activeExclusiveCount > 0}`)
        await Promise.resolve()
        return super.writePapelizVaultSettingsFile(papelizVaultSettingsFileName, papelizVaultSettingsFileText)
      }

      override async writeVaultNoteText(vaultNoteRelativePath: string, vaultNoteText: string): Promise<void> {
        operationTimeline.push(`note:${vaultNoteRelativePath}:exclusive=${activeExclusiveCount > 0}`)
        await Promise.resolve()
        return super.writeVaultNoteText(vaultNoteRelativePath, vaultNoteText)
      }
    }

    const vaultAdapter = new PapelizSerializedSettingsVaultAdapter([{ vaultNoteRelativePath: 'Plan.md', vaultNoteText: '# Plan' }])
    await openInMemoryTestVault('settings-serial-vault', vaultAdapter)

    const assistantSettingsWrite = usePapelizWorkspaceStore
      .getState()
      .writePapelizVaultSettingsFileFromAssistant(vaultAdapter, 'assistant-usage.json', '{"tokens":1}')
    usePapelizWorkspaceStore.getState().setVaultEntryEditingLocked('Plan.md', true)
    const noteWrite = usePapelizWorkspaceStore.getState().runVaultWriteInWorkspaceOrder(() => vaultAdapter.writeVaultNoteText('Plan.md', '# Plan v2'))

    await Promise.all([assistantSettingsWrite, noteWrite])
    // Wait for fire-and-forget lock settings write queued right behind assistantSettingsWrite.
    await usePapelizWorkspaceStore.getState().runVaultWriteInWorkspaceOrder(async () => undefined)

    expect(maxConcurrentExclusiveCount).toBe(1)
    expect(operationTimeline).toEqual([
      'settings:assistant-usage.json:exclusive=true',
      'settings:locked-entries.json:exclusive=true',
      'note:Plan.md:exclusive=true',
    ])
  })
})
