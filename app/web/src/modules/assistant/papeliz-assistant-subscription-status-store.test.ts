import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { PapelizDesktopPlatform } from '../desktop/papeliz-desktop-platform-contract'
import { usePapelizDesktopPlatformStore } from '../desktop/papeliz-desktop-platform-store'
import type {
  PapelizDesktopSubscriptions,
  PapelizSubscriptionProgramSettings,
  PapelizSubscriptionProgramStatus,
} from '../desktop/papeliz-desktop-subscriptions-contract'
import { usePapelizAssistantPanelUiStore } from './papeliz-assistant-panel-ui-store'
import {
  choosePapelizSubscriptionProfileFolderPath,
  choosePapelizSubscriptionProgramFilePath,
  clearPapelizSubscriptionChecksOpenRequest,
  readPapelizSubscriptionProgramStatus,
  requestPapelizSubscriptionChecksOpen,
  usePapelizAssistantSubscriptionStatusStore,
} from './papeliz-assistant-subscription-status-store'

const defaultProgramSettings: PapelizSubscriptionProgramSettings = {
  chosenProgramFilePath: null,
  programProfileFolderPath: null,
  answerTimeLimitSeconds: null,
  contextWindowTokenCountOverride: null,
}

function buildTestProgramStatus(programVersion: string): PapelizSubscriptionProgramStatus {
  return {
    subscriptionProgramId: 'codex',
    foundProgramFilePath: 'C:/Test Programs/codex.cmd',
    programVersion,
    programVersionSupported: true,
    signInState: 'signed-in',
    signedInPlanName: null,
    signInCommandText: 'codex login',
    updateCommandText: 'codex update',
    subscriptionCheckResults: [],
  }
}

// The native side's subscriptions, stood in: each status read waits until the test answers it.
function standInDesktopSubscriptions(): {
  testDesktopSubscriptions: PapelizDesktopSubscriptions
  answerStatusReads: Array<(subscriptionProgramStatus: PapelizSubscriptionProgramStatus | Error) => void>
} {
  const answerStatusReads: Array<(subscriptionProgramStatus: PapelizSubscriptionProgramStatus | Error) => void> = []
  const testDesktopSubscriptions: PapelizDesktopSubscriptions = {
    readSubscriptionProgramStatus: vi.fn(
      () =>
        new Promise<PapelizSubscriptionProgramStatus>((resolveStatusRead, rejectStatusRead) =>
          answerStatusReads.push((statusReadAnswer) => (statusReadAnswer instanceof Error ? rejectStatusRead(statusReadAnswer) : resolveStatusRead(statusReadAnswer))),
        ),
    ),
    chooseSubscriptionProgramFilePath: vi.fn(async () => 'D:/Test Tools/codex.exe'),
    chooseSubscriptionProfileFolderPath: vi.fn(async () => 'D:/Test Profiles/codex-second'),
    startSubscriptionTurn: vi.fn(() => ({ cancelSubscriptionTurn: () => undefined })),
    answerSubscriptionNoteToolCall: vi.fn(async () => undefined),
  }
  return { testDesktopSubscriptions, answerStatusReads }
}

beforeEach(() => {
  usePapelizAssistantSubscriptionStatusStore.setState({ subscriptionProgramStatusByProgramId: {}, subscriptionChecksOpenRequest: null })
  usePapelizDesktopPlatformStore.setState({ papelizDesktopPlatform: null })
  usePapelizAssistantPanelUiStore.getState().clearAssistantProviderSettingsPageRequest()
})

describe('subscription status in Settings', () => {
  it('keeps the newest check’s status, even when an older one answers later', async () => {
    const { testDesktopSubscriptions, answerStatusReads } = standInDesktopSubscriptions()
    usePapelizDesktopPlatformStore.setState({ papelizDesktopPlatform: { desktopSubscriptions: testDesktopSubscriptions } as unknown as PapelizDesktopPlatform })

    const olderStatusRead = readPapelizSubscriptionProgramStatus('codex', defaultProgramSettings)
    const newerStatusRead = readPapelizSubscriptionProgramStatus('codex', { ...defaultProgramSettings, chosenProgramFilePath: 'D:/Test Tools/codex.exe' })
    await vi.waitFor(() => expect(answerStatusReads).toHaveLength(2))
    expect(usePapelizAssistantSubscriptionStatusStore.getState().subscriptionProgramStatusByProgramId.codex?.isSubscriptionStatusReading).toBe(true)

    answerStatusReads[1]!(buildTestProgramStatus('0.162.1'))
    await newerStatusRead
    answerStatusReads[0]!(buildTestProgramStatus('0.100.0'))
    await olderStatusRead

    expect(usePapelizAssistantSubscriptionStatusStore.getState().subscriptionProgramStatusByProgramId.codex).toEqual({
      isSubscriptionStatusReading: false,
      subscriptionProgramStatus: buildTestProgramStatus('0.162.1'),
      subscriptionStatusReadFailureText: null,
    })
    expect(testDesktopSubscriptions.readSubscriptionProgramStatus).toHaveBeenLastCalledWith('codex', { ...defaultProgramSettings, chosenProgramFilePath: 'D:/Test Tools/codex.exe' })
  })

  it('keeps the last status and says why when a check gives none', async () => {
    const { testDesktopSubscriptions, answerStatusReads } = standInDesktopSubscriptions()
    usePapelizDesktopPlatformStore.setState({ papelizDesktopPlatform: { desktopSubscriptions: testDesktopSubscriptions } as unknown as PapelizDesktopPlatform })

    const firstStatusRead = readPapelizSubscriptionProgramStatus('codex', defaultProgramSettings)
    await vi.waitFor(() => expect(answerStatusReads).toHaveLength(1))
    answerStatusReads[0]!(buildTestProgramStatus('0.162.1'))
    await firstStatusRead
    const failedStatusRead = readPapelizSubscriptionProgramStatus('codex', defaultProgramSettings)
    await vi.waitFor(() => expect(answerStatusReads).toHaveLength(2))
    answerStatusReads[1]!(new Error('The native side stopped answering.'))
    await failedStatusRead

    expect(usePapelizAssistantSubscriptionStatusStore.getState().subscriptionProgramStatusByProgramId.codex).toEqual({
      isSubscriptionStatusReading: false,
      subscriptionProgramStatus: buildTestProgramStatus('0.162.1'),
      subscriptionStatusReadFailureText: 'The native side stopped answering.',
    })
  })

  it('picks a profile folder in the native side’s own dialog, for that program, never from a path the page names', async () => {
    const { testDesktopSubscriptions } = standInDesktopSubscriptions()
    const pickDesktopFolderPath = vi.fn(async () => 'D:/Test Pages/a-folder-the-page-could-reach')
    usePapelizDesktopPlatformStore.setState({
      papelizDesktopPlatform: { desktopSubscriptions: testDesktopSubscriptions, pickDesktopFolderPath } as unknown as PapelizDesktopPlatform,
    })
    expect(await choosePapelizSubscriptionProfileFolderPath('codex')).toBe('D:/Test Profiles/codex-second')
    expect(testDesktopSubscriptions.chooseSubscriptionProfileFolderPath).toHaveBeenCalledWith('codex')
    expect(pickDesktopFolderPath).not.toHaveBeenCalled()
  })

  it('reaches no program outside the desktop app', async () => {
    await readPapelizSubscriptionProgramStatus('muse', defaultProgramSettings)
    expect(usePapelizAssistantSubscriptionStatusStore.getState().subscriptionProgramStatusByProgramId.muse).toEqual({
      isSubscriptionStatusReading: false,
      subscriptionProgramStatus: null,
      subscriptionStatusReadFailureText: 'Subscriptions run only in the desktop app.',
    })
    expect(await choosePapelizSubscriptionProgramFilePath('muse')).toBeNull()
    expect(await choosePapelizSubscriptionProfileFolderPath('muse')).toBeNull()
  })

  it('opens Settings on AI Provider for a failed answer’s Open Checks, naming the program and the check', () => {
    requestPapelizSubscriptionChecksOpen('muse', 'turn')
    expect(usePapelizAssistantSubscriptionStatusStore.getState().subscriptionChecksOpenRequest).toEqual({ subscriptionProgramId: 'muse', highlightedSubscriptionCheckName: 'turn' })
    expect(usePapelizAssistantPanelUiStore.getState().isAssistantProviderSettingsPageRequested).toBe(true)
    clearPapelizSubscriptionChecksOpenRequest()
    expect(usePapelizAssistantSubscriptionStatusStore.getState().subscriptionChecksOpenRequest).toBeNull()
  })

  it('reads status and opens native pickers for Grok Build and OpenCode', async () => {
    const { testDesktopSubscriptions, answerStatusReads } = standInDesktopSubscriptions()
    usePapelizDesktopPlatformStore.setState({ papelizDesktopPlatform: { desktopSubscriptions: testDesktopSubscriptions } as unknown as PapelizDesktopPlatform })

    const grokStatusRead = readPapelizSubscriptionProgramStatus('grok', defaultProgramSettings)
    const opencodeStatusRead = readPapelizSubscriptionProgramStatus('opencode', defaultProgramSettings)
    await vi.waitFor(() => expect(answerStatusReads).toHaveLength(2))
    answerStatusReads[0]!({ ...buildTestProgramStatus('1.0.52'), subscriptionProgramId: 'grok', signInCommandText: 'grok login', updateCommandText: 'grok update' })
    answerStatusReads[1]!({ ...buildTestProgramStatus('1.18.31'), subscriptionProgramId: 'opencode', signInCommandText: 'opencode auth login', updateCommandText: 'opencode upgrade' })
    await Promise.all([grokStatusRead, opencodeStatusRead])

    expect(usePapelizAssistantSubscriptionStatusStore.getState().subscriptionProgramStatusByProgramId.grok?.subscriptionProgramStatus?.programVersion).toBe('1.0.52')
    expect(usePapelizAssistantSubscriptionStatusStore.getState().subscriptionProgramStatusByProgramId.opencode?.subscriptionProgramStatus?.programVersion).toBe('1.18.31')
    expect(await choosePapelizSubscriptionProgramFilePath('grok')).toBe('D:/Test Tools/codex.exe')
    expect(await choosePapelizSubscriptionProfileFolderPath('opencode')).toBe('D:/Test Profiles/codex-second')
    expect(testDesktopSubscriptions.chooseSubscriptionProgramFilePath).toHaveBeenCalledWith('grok')
    expect(testDesktopSubscriptions.chooseSubscriptionProfileFolderPath).toHaveBeenCalledWith('opencode')
  })
})
