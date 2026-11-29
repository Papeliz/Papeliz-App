import { fileURLToPath } from 'node:url'
import { createServer, type ViteDevServer } from 'vite'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

// The phone layout's build names the Android app's side as `virtual:papeliz-mobile-platform`, and that module brings
// in the phone layout and, through it, the assistant stores. The workspace store reaches it through its own imports
// (the browser vault backup reminder, then the export file save), so in that build every assistant store loads, and
// registers its vault close reset, while the workspace store is still loading.
//
// The web app's tests always get the web build's stand-in for that module, so these tests load the modules through a
// Vite server of their own, set up as the phone build is. The workspace store is loaded first, as the app loads it.
const papelizWebAppFolderPath = fileURLToPath(new URL('../../../', import.meta.url))
const papelizMobilePlatformAndroidEntryFilePath = fileURLToPath(
  new URL('../../../../mobile/papeliz-mobile-platform/papeliz-mobile-platform-tauri.ts', import.meta.url),
)

let phoneBuildOrderViteServer: ViteDevServer | null = null

function getPhoneBuildOrderViteServer(): ViteDevServer {
  if (phoneBuildOrderViteServer === null) throw new Error('The phone build order Vite server has not started.')
  return phoneBuildOrderViteServer
}

async function loadModuleInPhoneBuildOrder<LoadedModule>(webAppModuleUrl: string): Promise<LoadedModule> {
  return (await getPhoneBuildOrderViteServer().ssrLoadModule(webAppModuleUrl)) as LoadedModule
}

beforeAll(async () => {
  vi.stubEnv('PAPELIZ_WEBAPP_MOBILE_PLATFORM_ENTRY', papelizMobilePlatformAndroidEntryFilePath)
  phoneBuildOrderViteServer = await createServer({
    root: papelizWebAppFolderPath,
    configFile: fileURLToPath(new URL('../../../vite.config.ts', import.meta.url)),
    cacheDir: 'node_modules/.vite-vault-close-reset-phone-build-order-test',
    logLevel: 'error',
    appType: 'custom',
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
    optimizeDeps: { noDiscovery: true, include: [] },
  })
}, 120_000)

afterAll(async () => {
  await phoneBuildOrderViteServer?.close()
  phoneBuildOrderViteServer = null
  vi.unstubAllEnvs()
})

describe('vault close resets in the phone layout build', () => {
  it('loads the workspace store first, with the phone layout and the assistant stores loading inside its imports', async () => {
    const { usePapelizWorkspaceStore } = await loadModuleInPhoneBuildOrder<typeof import('./papeliz-workspace-store')>(
      '/src/modules/workspace/papeliz-workspace-store.ts',
    )
    expect(usePapelizWorkspaceStore.getState().openVault).toBeNull()
    const phoneBuildModuleIds = [...getPhoneBuildOrderViteServer().moduleGraph.idToModuleMap.keys()].map((moduleId) => moduleId.replaceAll('\\', '/'))
    expect(phoneBuildModuleIds.some((moduleId) => moduleId.endsWith('/papeliz-mobile-layout/papeliz-mobile-workspace-layout.tsx'))).toBe(true)
  }, 120_000)

  it('still clears every assistant store when the vault closes', async () => {
    const { usePapelizWorkspaceStore } = await loadModuleInPhoneBuildOrder<typeof import('./papeliz-workspace-store')>(
      '/src/modules/workspace/papeliz-workspace-store.ts',
    )
    const { PapelizInMemoryVaultAdapter } = await loadModuleInPhoneBuildOrder<typeof import('../vault/papeliz-in-memory-vault-adapter')>(
      '/src/modules/vault/papeliz-in-memory-vault-adapter.ts',
    )
    const { usePapelizAssistantConversationStore } = await loadModuleInPhoneBuildOrder<typeof import('../assistant/papeliz-assistant-conversation-store')>(
      '/src/modules/assistant/papeliz-assistant-conversation-store.ts',
    )
    const { usePapelizChatImagineStore } = await loadModuleInPhoneBuildOrder<typeof import('../assistant/papeliz-assistant-chat-imagine-store')>(
      '/src/modules/assistant/papeliz-assistant-chat-imagine-store.ts',
    )
    const { usePapelizImagineAskStore } = await loadModuleInPhoneBuildOrder<typeof import('../assistant/papeliz-assistant-imagine-ask-store')>(
      '/src/modules/assistant/papeliz-assistant-imagine-ask-store.ts',
    )
    const { usePapelizImagineStore } = await loadModuleInPhoneBuildOrder<typeof import('../assistant/papeliz-assistant-imagine-store')>(
      '/src/modules/assistant/papeliz-assistant-imagine-store.ts',
    )
    const { usePapelizInlineEditStore } = await loadModuleInPhoneBuildOrder<typeof import('../assistant/papeliz-assistant-inline-edit-store')>(
      '/src/modules/assistant/papeliz-assistant-inline-edit-store.ts',
    )
    const { usePapelizInlineMediaStore } = await loadModuleInPhoneBuildOrder<typeof import('../assistant/papeliz-assistant-inline-media-store')>(
      '/src/modules/assistant/papeliz-assistant-inline-media-store.ts',
    )

    await usePapelizWorkspaceStore.getState().openVaultInWorkspace(
      {
        papelizVaultId: 'phone-build-order-reset-vault',
        papelizVaultDisplayName: 'Phone Build Order Reset Vault',
        papelizVaultAdapter: new PapelizInMemoryVaultAdapter([{ vaultNoteRelativePath: 'Plan.md', vaultNoteText: '# Plan' }]),
      },
      { firstVaultNoteRelativePathToOpen: null, firstNoteViewMode: 'md-code', expandAllTopLevelFolders: false },
    )
    usePapelizAssistantConversationStore.setState({ composerDraftText: 'Draft about the plan' })
    usePapelizChatImagineStore.setState({
      chatImagineRunsById: {
        'phone-build-order-run': {
          chatImagineRunId: 'phone-build-order-run',
          imaginePromptText: 'A picture of the plan',
          chatImagineRunStage: 'making',
          imaginePictureIds: [],
          chatImagineRunProblem: null,
          imageModelLabel: 'test-model',
        },
      },
    })
    usePapelizImagineAskStore.setState({ imagineAskDraftText: 'Ask about the plan' })
    usePapelizImagineStore.setState({ imaginePromptText: 'Draw the plan' })
    usePapelizInlineEditStore.setState({ selectedPassageText: 'The plan', inlineEditInstruction: 'Shorten it' })
    usePapelizInlineMediaStore.setState({ inlineImaginePromptText: 'Inline plan picture', inlineTranscriptText: 'Spoken plan' })

    await usePapelizWorkspaceStore.getState().closeVaultInWorkspace()

    expect(usePapelizAssistantConversationStore.getState().composerDraftText).toBe('')
    expect(usePapelizChatImagineStore.getState().chatImagineRunsById).toEqual({})
    expect(usePapelizImagineAskStore.getState().imagineAskDraftText).toBe('')
    expect(usePapelizImagineStore.getState().imaginePromptText).toBe('')
    expect(usePapelizInlineEditStore.getState()).toMatchObject({ selectedPassageText: '', inlineEditInstruction: '' })
    expect(usePapelizInlineMediaStore.getState()).toMatchObject({ inlineImaginePromptText: '', inlineTranscriptText: '' })
  }, 120_000)
})
