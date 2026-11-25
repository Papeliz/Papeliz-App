import type { PapelizDesktopFileSystem, PapelizDesktopPlatformLoadResult } from '../src/modules/desktop/papeliz-desktop-platform-contract'
import type {
  PapelizDesktopSubscriptions,
  PapelizSubscriptionCheckResult,
  PapelizSubscriptionProgramId,
  PapelizSubscriptionProgramSettings,
  PapelizSubscriptionProgramStatus,
  PapelizSubscriptionTurnEvent,
  PapelizSubscriptionTurnRequest,
} from '../src/modules/desktop/papeliz-desktop-subscriptions-contract'

// What a test sets before the page loads (with `page.addInitScript`) to play a subscription, and what
// the stand-in writes back for the test to read. Everything is optional; left out, the recorded
// defaults below play.
interface PapelizBrowserTestDesktopSubscriptions {
  // Each program's status, as its checks would give it back.
  subscriptionProgramStatusesByProgramId?: Partial<Record<PapelizSubscriptionProgramId, PapelizSubscriptionProgramStatus>>
  // The events each turn plays back, in order. A note-tool-call event waits until the page answers it.
  subscriptionTurnEvents?: PapelizSubscriptionTurnEvent[]
  // Written by the stand-in: each status read with the settings it was sent, each turn asked for, and
  // each note tool call's answer.
  subscriptionStatusReads?: { subscriptionProgramId: PapelizSubscriptionProgramId; subscriptionProgramSettings: PapelizSubscriptionProgramSettings }[]
  subscriptionTurnRequests?: PapelizSubscriptionTurnRequest[]
  subscriptionNoteToolAnswers?: { noteToolCallId: string; noteToolOutcomeText: string; noteToolCallSucceeded: boolean }[]
}

declare global {
  interface Window {
    papelizBrowserTestDesktopSubscriptions?: PapelizBrowserTestDesktopSubscriptions
  }
}

function readBrowserTestDesktopSubscriptions(): PapelizBrowserTestDesktopSubscriptions {
  window.papelizBrowserTestDesktopSubscriptions ??= {}
  return window.papelizBrowserTestDesktopSubscriptions
}

// A recorded status: Codex ready on a Plus plan, Muse Code installed but not signed in.
function buildBrowserTestSubscriptionProgramStatus(subscriptionProgramId: PapelizSubscriptionProgramId, chosenProgramFilePath: string | null): PapelizSubscriptionProgramStatus {
  const isMuseCode = subscriptionProgramId === 'muse'
  const buildCheckResult = (
    subscriptionCheckName: PapelizSubscriptionCheckResult['subscriptionCheckName'],
    subscriptionCheckOutcome: PapelizSubscriptionCheckResult['subscriptionCheckOutcome'],
    subscriptionCheckDetail: string,
  ): PapelizSubscriptionCheckResult => ({ subscriptionCheckName, subscriptionCheckOutcome, subscriptionCheckDetail })
  const foundProgramFilePath = chosenProgramFilePath ?? (isMuseCode ? 'C:\\Test Programs\\muse.cmd' : 'C:\\Test Programs\\codex.cmd')
  return {
    subscriptionProgramId,
    foundProgramFilePath,
    programVersion: isMuseCode ? '1.4.25' : '0.162.1',
    programVersionSupported: true,
    signInState: isMuseCode ? 'not-signed-in' : 'signed-in',
    signedInPlanName: isMuseCode ? null : 'Plus',
    signInCommandText: isMuseCode ? 'muse login' : 'codex login',
    updateCommandText: isMuseCode ? 'muse update' : 'npm install -g @openai/codex@latest',
    subscriptionCheckResults: [
      buildCheckResult('find-program', 'passed', foundProgramFilePath),
      buildCheckResult('version', 'passed', isMuseCode ? '1.4.25, tested 1.4' : '0.162.1, tested 0.162'),
      isMuseCode ? buildCheckResult('sign-in', 'failed', 'Muse Code answered: not signed in') : buildCheckResult('sign-in', 'passed', 'Plus'),
      buildCheckResult('start', isMuseCode ? 'not-run' : 'passed', isMuseCode ? '' : 'codex app-server answered'),
      buildCheckResult('tools-off', isMuseCode ? 'not-run' : 'passed', isMuseCode ? '' : 'Codex’s shell, files and web are off.'),
      buildCheckResult('turn', 'not-run', ''),
      buildCheckResult('usage', 'not-run', ''),
    ],
  }
}

// A recorded turn: the answer in three pieces, its tokens, the 5-hour window, then the end.
const browserTestSubscriptionTurnEvents: PapelizSubscriptionTurnEvent[] = [
  { subscriptionTurnEventKind: 'answer-text-delta', answerTextDelta: 'The garden note says ' },
  { subscriptionTurnEventKind: 'answer-text-delta', answerTextDelta: 'to water twice a week, ' },
  { subscriptionTurnEventKind: 'answer-text-delta', answerTextDelta: 'deep rather than a little every day.' },
  { subscriptionTurnEventKind: 'token-usage', inputTokenCount: 1200, outputTokenCount: 40, contextWindowTokenCount: 475000 },
  { subscriptionTurnEventKind: 'plan-window', planWindowKind: 'five-hour', planWindowUsedPercent: 21, planWindowResetsAt: null },
  { subscriptionTurnEventKind: 'turn-finished' },
]

// How long between two played events, so the answer streams as a program's would.
const browserTestSubscriptionTurnEventGapMilliseconds = 20

// The note tool calls a turn is waiting on, by call id: each continues the turn once answered.
const waitingBrowserTestNoteToolCalls = new Map<string, () => void>()

// Papeliz for Windows' subscriptions, stood in: nothing is started. Checks answer with the recorded
// status (or the one the test set), Choose Location and Choose Folder give back fixed paths, and a turn
// plays back the recorded events (or the test's).
const browserTestDesktopSubscriptions: PapelizDesktopSubscriptions = {
  readSubscriptionProgramStatus: async (subscriptionProgramId, subscriptionProgramSettings) => {
    const browserTestDesktopSubscriptionsState = readBrowserTestDesktopSubscriptions()
    browserTestDesktopSubscriptionsState.subscriptionStatusReads = [
      ...(browserTestDesktopSubscriptionsState.subscriptionStatusReads ?? []),
      { subscriptionProgramId, subscriptionProgramSettings },
    ]
    return (
      browserTestDesktopSubscriptionsState.subscriptionProgramStatusesByProgramId?.[subscriptionProgramId] ??
      buildBrowserTestSubscriptionProgramStatus(subscriptionProgramId, subscriptionProgramSettings.chosenProgramFilePath)
    )
  },
  chooseSubscriptionProgramFilePath: async (subscriptionProgramId) => `D:\\Test Tools\\${subscriptionProgramId}.exe`,
  chooseSubscriptionProfileFolderPath: async (subscriptionProgramId) => `D:\\Test Profiles\\${subscriptionProgramId}-second`,
  startSubscriptionTurn: (subscriptionTurnRequest, onSubscriptionTurnEvent) => {
    const browserTestDesktopSubscriptionsState = readBrowserTestDesktopSubscriptions()
    browserTestDesktopSubscriptionsState.subscriptionTurnRequests = [...(browserTestDesktopSubscriptionsState.subscriptionTurnRequests ?? []), subscriptionTurnRequest]
    const playedTurnEvents = browserTestDesktopSubscriptionsState.subscriptionTurnEvents ?? browserTestSubscriptionTurnEvents
    let isTurnOver = false
    let nextTurnEventIndex = 0
    const playNextTurnEvent = () => {
      if (isTurnOver) return
      const playedTurnEvent = playedTurnEvents[nextTurnEventIndex]
      nextTurnEventIndex += 1
      if (playedTurnEvent === undefined) {
        isTurnOver = true
        onSubscriptionTurnEvent({ subscriptionTurnEventKind: 'turn-finished' })
        return
      }
      onSubscriptionTurnEvent(playedTurnEvent)
      if (playedTurnEvent.subscriptionTurnEventKind === 'turn-finished' || playedTurnEvent.subscriptionTurnEventKind === 'turn-failed') {
        isTurnOver = true
        return
      }
      if (playedTurnEvent.subscriptionTurnEventKind === 'note-tool-call') {
        waitingBrowserTestNoteToolCalls.set(playedTurnEvent.noteToolCallId, () => window.setTimeout(playNextTurnEvent, browserTestSubscriptionTurnEventGapMilliseconds))
        return
      }
      window.setTimeout(playNextTurnEvent, browserTestSubscriptionTurnEventGapMilliseconds)
    }
    window.setTimeout(playNextTurnEvent, browserTestSubscriptionTurnEventGapMilliseconds)
    return {
      // As the native side does: the program stops, and the turn ends with turn-finished.
      cancelSubscriptionTurn: () => {
        if (isTurnOver) return
        isTurnOver = true
        onSubscriptionTurnEvent({ subscriptionTurnEventKind: 'turn-finished' })
      },
    }
  },
  answerSubscriptionNoteToolCall: async (noteToolCallId, noteToolOutcomeText, noteToolCallSucceeded) => {
    const browserTestDesktopSubscriptionsState = readBrowserTestDesktopSubscriptions()
    browserTestDesktopSubscriptionsState.subscriptionNoteToolAnswers = [
      ...(browserTestDesktopSubscriptionsState.subscriptionNoteToolAnswers ?? []),
      { noteToolCallId, noteToolOutcomeText, noteToolCallSucceeded },
    ]
    const continueWaitingTurn = waitingBrowserTestNoteToolCalls.get(noteToolCallId)
    waitingBrowserTestNoteToolCalls.delete(noteToolCallId)
    continueWaitingTurn?.()
  },
}

// Papeliz for Windows' native side, stood in for the desktop Edge project (playwright.config.ts's
// `msedge-desktop`): the app builds as the desktop app, so its window buttons and desktop words show,
// but nothing here reaches a disk, a window or the network. Folders are empty and every call does
// nothing; the sample vault, which lives in memory, is what the tests open. Subscriptions start no
// program: they answer with recorded statuses and turns (above).
const browserTestDesktopFileSystem: PapelizDesktopFileSystem = {
  listDesktopFolderEntries: async () => [],
  readDesktopEntry: async () => null,
  readDesktopFileText: async () => '',
  readDesktopFileBytes: async () => new Uint8Array(),
  writeDesktopFileText: async () => undefined,
  writeDesktopFileBytes: async () => undefined,
  makeDesktopFolder: async () => undefined,
  renameDesktopEntry: async () => undefined,
  copyDesktopEntry: async () => undefined,
  removeDesktopEntry: async () => undefined,
  joinDesktopPath: (desktopFolderPath, ...desktopPathNames) => [desktopFolderPath, ...desktopPathNames].join(String.fromCharCode(92)),
}

export async function loadPapelizDesktopPlatform(): Promise<PapelizDesktopPlatformLoadResult> {
  return {
    papelizDesktopPlatformAvailability: 'in-the-desktop-app',
    papelizDesktopPlatform: {
      desktopAppVersion: '0.0.0-browser-test',
      desktopAppDistribution: 'microsoft-store',
      desktopFileSystem: browserTestDesktopFileSystem,
      pickDesktopFolderPath: async () => null,
      readDesktopNewVaultDefaultParentFolderPath: async () => null,
      rememberDesktopVaultFolderPath: async () => undefined,
      forgetDesktopVaultFolderPath: async () => undefined,
      rememberDesktopVaultEncryptionKey: async () => undefined,
      readRememberedDesktopVaultEncryptionKey: async () => null,
      forgetRememberedDesktopVaultEncryptionKey: async () => undefined,
      pickDesktopSaveFilePath: async () => null,
      openLinkInSystemBrowser: async () => undefined,
      desktopWindow: {
        minimizeDesktopWindow: async () => undefined,
        toggleDesktopWindowMaximized: async () => undefined,
        isDesktopWindowMaximized: async () => false,
        subscribeToDesktopWindowMaximized: () => () => undefined,
        startDesktopWindowDragging: async () => undefined,
        setDesktopMaximizeButtonBounds: async () => undefined,
        subscribeToDesktopMaximizeButtonPointerState: () => () => undefined,
        setDesktopWindowCloseRequestHandler: () => () => undefined,
        closeDesktopWindow: async () => undefined,
        openNewDesktopWindow: async () => undefined,
        claimDesktopWindowVault: async () => true,
        releaseDesktopWindowVault: async () => undefined,
        bringForwardDesktopWindowWithVault: async () => false,
      },
      fetchFromDesktopNativeSide: fetch,
      checkForDesktopAppUpdate: async () => null,
      desktopSubscriptions: browserTestDesktopSubscriptions,
    },
  }
}
