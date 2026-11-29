import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PapelizDesktopPlatform } from '../desktop/papeliz-desktop-platform-contract'
import { usePapelizDesktopPlatformStore } from '../desktop/papeliz-desktop-platform-store'
import type {
  PapelizDesktopSubscriptions,
  PapelizSubscriptionProgramSettings,
  PapelizSubscriptionProgramStatus,
} from '../desktop/papeliz-desktop-subscriptions-contract'
import {
  choosePapelizSubscriptionProgramFilePath,
  holdPapelizDesktopSubscriptionsForPreview,
  readPapelizDesktopSubscriptionsNow,
  readPapelizSubscriptionProgramStatus,
  readPapelizSubscriptionProgramStatusOnce,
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

// Subscriptions whose status reads each wait until the test answers them.
function createTestDesktopSubscriptions(chosenProgramFilePath: string): {
  testDesktopSubscriptions: PapelizDesktopSubscriptions
  answerStatusReads: Array<(subscriptionProgramStatus: PapelizSubscriptionProgramStatus) => void>
} {
  const answerStatusReads: Array<(subscriptionProgramStatus: PapelizSubscriptionProgramStatus) => void> = []
  const testDesktopSubscriptions: PapelizDesktopSubscriptions = {
    readSubscriptionProgramStatus: vi.fn(() => new Promise<PapelizSubscriptionProgramStatus>((resolveStatusRead) => answerStatusReads.push(resolveStatusRead))),
    chooseSubscriptionProgramFilePath: vi.fn(async () => chosenProgramFilePath),
    chooseSubscriptionProfileFolderPath: vi.fn(async () => null),
    startSubscriptionTurn: vi.fn(() => ({ cancelSubscriptionTurn: () => undefined })),
    answerSubscriptionNoteToolCall: vi.fn(async () => undefined),
  }
  return { testDesktopSubscriptions, answerStatusReads }
}

beforeEach(() => {
  usePapelizAssistantSubscriptionStatusStore.setState({ subscriptionProgramStatusByProgramId: {}, subscriptionChecksOpenRequest: null })
  usePapelizDesktopPlatformStore.setState({ papelizDesktopPlatform: null })
})

afterEach(() => holdPapelizDesktopSubscriptionsForPreview(null))

describe('the eye previewer’s stand-in for the subscription programs', () => {
  it('sends every check and pick to the stand-in while it is held, never to the desktop app’s programs', async () => {
    const desktopAppSubscriptions = createTestDesktopSubscriptions('D:/Real Tools/codex.exe')
    const previewSubscriptions = createTestDesktopSubscriptions('D:/Preview Tools/codex.exe')
    usePapelizDesktopPlatformStore.setState({ papelizDesktopPlatform: { desktopSubscriptions: desktopAppSubscriptions.testDesktopSubscriptions } as unknown as PapelizDesktopPlatform })

    holdPapelizDesktopSubscriptionsForPreview(previewSubscriptions.testDesktopSubscriptions)
    expect(readPapelizDesktopSubscriptionsNow()).toBe(previewSubscriptions.testDesktopSubscriptions)
    const previewStatusRead = readPapelizSubscriptionProgramStatus('codex', defaultProgramSettings)
    await vi.waitFor(() => expect(previewSubscriptions.answerStatusReads).toHaveLength(1))
    previewSubscriptions.answerStatusReads[0]!(buildTestProgramStatus('9.9.9'))
    await previewStatusRead
    expect(await choosePapelizSubscriptionProgramFilePath('codex')).toBe('D:/Preview Tools/codex.exe')
    expect(desktopAppSubscriptions.testDesktopSubscriptions.readSubscriptionProgramStatus).not.toHaveBeenCalled()
    expect(desktopAppSubscriptions.testDesktopSubscriptions.chooseSubscriptionProgramFilePath).not.toHaveBeenCalled()

    holdPapelizDesktopSubscriptionsForPreview(null)
    expect(readPapelizDesktopSubscriptionsNow()).toBe(desktopAppSubscriptions.testDesktopSubscriptions)
  })

  it('brings back what Settings knew once it is put away, and checks a program first checked in a preview again', async () => {
    const desktopAppSubscriptions = createTestDesktopSubscriptions('D:/Real Tools/codex.exe')
    const previewSubscriptions = createTestDesktopSubscriptions('D:/Preview Tools/codex.exe')
    usePapelizDesktopPlatformStore.setState({ papelizDesktopPlatform: { desktopSubscriptions: desktopAppSubscriptions.testDesktopSubscriptions } as unknown as PapelizDesktopPlatform })

    holdPapelizDesktopSubscriptionsForPreview(previewSubscriptions.testDesktopSubscriptions)
    readPapelizSubscriptionProgramStatusOnce('muse', defaultProgramSettings)
    await vi.waitFor(() => expect(previewSubscriptions.answerStatusReads).toHaveLength(1))
    previewSubscriptions.answerStatusReads[0]!({ ...buildTestProgramStatus('9.9.9'), subscriptionProgramId: 'muse' })
    await vi.waitFor(() => expect(usePapelizAssistantSubscriptionStatusStore.getState().subscriptionProgramStatusByProgramId.muse?.subscriptionProgramStatus?.programVersion).toBe('9.9.9'))

    holdPapelizDesktopSubscriptionsForPreview(null)
    expect(usePapelizAssistantSubscriptionStatusStore.getState().subscriptionProgramStatusByProgramId).toEqual({})
    readPapelizSubscriptionProgramStatusOnce('muse', defaultProgramSettings)
    await vi.waitFor(() => expect(desktopAppSubscriptions.answerStatusReads).toHaveLength(1))
  })

  it('keeps no answer that comes back across a hold or a put-away', async () => {
    const desktopAppSubscriptions = createTestDesktopSubscriptions('D:/Real Tools/codex.exe')
    const previewSubscriptions = createTestDesktopSubscriptions('D:/Preview Tools/codex.exe')
    usePapelizDesktopPlatformStore.setState({ papelizDesktopPlatform: { desktopSubscriptions: desktopAppSubscriptions.testDesktopSubscriptions } as unknown as PapelizDesktopPlatform })

    // A real check still running when a preview starts: its answer never lands in the preview.
    const realStatusRead = readPapelizSubscriptionProgramStatus('codex', defaultProgramSettings)
    await vi.waitFor(() => expect(desktopAppSubscriptions.answerStatusReads).toHaveLength(1))
    holdPapelizDesktopSubscriptionsForPreview(previewSubscriptions.testDesktopSubscriptions)
    desktopAppSubscriptions.answerStatusReads[0]!(buildTestProgramStatus('0.162.1'))
    await realStatusRead
    expect(usePapelizAssistantSubscriptionStatusStore.getState().subscriptionProgramStatusByProgramId.codex?.subscriptionProgramStatus ?? null).toBeNull()

    // A preview's check still running when the preview ends: its answer never lands once it's put away.
    const previewStatusRead = readPapelizSubscriptionProgramStatus('codex', defaultProgramSettings)
    await vi.waitFor(() => expect(previewSubscriptions.answerStatusReads).toHaveLength(1))
    holdPapelizDesktopSubscriptionsForPreview(null)
    previewSubscriptions.answerStatusReads[0]!(buildTestProgramStatus('9.9.9'))
    await previewStatusRead
    const codexEntryAfterPreview = usePapelizAssistantSubscriptionStatusStore.getState().subscriptionProgramStatusByProgramId.codex
    expect(codexEntryAfterPreview?.subscriptionProgramStatus ?? null).toBeNull()
    expect(codexEntryAfterPreview?.isSubscriptionStatusReading ?? false).toBe(false)
  })
})
