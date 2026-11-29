import type {
  PapelizDesktopSubscriptions,
  PapelizSubscriptionCheckName,
  PapelizSubscriptionCheckResult,
  PapelizSubscriptionProgramId,
  PapelizSubscriptionProgramStatus,
  PapelizSubscriptionTurnEvent,
} from '../desktop/papeliz-desktop-subscriptions-contract'
import { showPapelizEyePreviewerPreviewOnlyNotice } from './papeliz-eye-previewer-notice'

// The eye previewer's stand-in for Papeliz for Windows' subscription programs, Codex and Muse Code (development builds
// only): papeliz-eye-previewer-session.ts holds it in the desktop build while any previewer holds a state. It starts,
// finds and asks nothing. A check answers with a made-up status for the look a state set, Choose Location and Choose
// Folder only say it's a preview, and an answer plays a few made-up events.

export type PapelizEyePreviewerSubscriptionProgramLook =
  | 'ready'
  | 'checking'
  | 'not-found'
  | 'not-found-at-chosen-location'
  | 'not-signed-in'
  | 'sign-in-not-confirmed'
  | 'version-not-supported'
  | 'did-not-start'
  | 'plan-limit-reached'
  | 'own-tools-off-failed'
  | 'turn-failed'
  | 'could-not-check'

// Why a check gave no status at all, in the look that has none.
export const papelizEyePreviewerSubscriptionCheckFailureText = 'The checks didn’t answer within 30 seconds.'

// Where each made-up program is found, and the place a person chose for it.
const papelizEyePreviewerFoundProgramFilePaths: Readonly<Record<PapelizSubscriptionProgramId, string>> = {
  codex: 'C:\\Users\\Preview\\AppData\\Roaming\\npm\\codex.cmd',
  muse: 'C:\\Users\\Preview\\AppData\\Roaming\\npm\\muse.cmd',
  grok: 'C:\\Users\\Preview\\AppData\\Roaming\\npm\\grok.cmd',
  opencode: 'C:\\Users\\Preview\\AppData\\Roaming\\npm\\opencode.cmd',
}
export const papelizEyePreviewerChosenProgramFilePaths: Readonly<Record<PapelizSubscriptionProgramId, string>> = {
  codex: 'D:\\Tools\\Codex\\codex.exe',
  muse: 'D:\\Tools\\Muse Code\\muse.exe',
  grok: 'D:\\Tools\\Grok Build\\grok.exe',
  opencode: 'D:\\Tools\\OpenCode\\opencode.exe',
}

// Each program's own words: its version, its plan, and its sign-in and update commands.
const papelizEyePreviewerSubscriptionProgramWords: Readonly<
  Record<PapelizSubscriptionProgramId, { programName: string; programVersion: string; testedVersion: string; signedInPlanName: string; signInCommandText: string; updateCommandText: string }>
> = {
  codex: { programName: 'Codex', programVersion: '0.162.1', testedVersion: '0.162', signedInPlanName: 'Plus', signInCommandText: 'codex login', updateCommandText: 'npm install -g @openai/codex@latest' },
  muse: { programName: 'Muse Code', programVersion: '1.4.25', testedVersion: '1.4', signedInPlanName: 'Pro', signInCommandText: 'muse login', updateCommandText: 'muse update' },
  grok: { programName: 'Grok Build', programVersion: '1.0.52', testedVersion: '1.0', signedInPlanName: 'SuperGrok', signInCommandText: 'grok login', updateCommandText: 'grok update' },
  opencode: { programName: 'OpenCode', programVersion: '1.18.31', testedVersion: '1.18', signedInPlanName: 'Configured provider', signInCommandText: 'opencode auth login', updateCommandText: 'opencode upgrade' },
}

let subscriptionProgramLookByProgramId: Partial<Record<PapelizSubscriptionProgramId, PapelizEyePreviewerSubscriptionProgramLook>> = {}

// The look each program's checks answer with from now on; a program left out answers as ready.
export function setPapelizEyePreviewerSubscriptionProgramLooks(
  heldSubscriptionProgramLookByProgramId: Partial<Record<PapelizSubscriptionProgramId, PapelizEyePreviewerSubscriptionProgramLook>>,
): void {
  subscriptionProgramLookByProgramId = heldSubscriptionProgramLookByProgramId
}

function readSubscriptionProgramLook(subscriptionProgramId: PapelizSubscriptionProgramId): PapelizEyePreviewerSubscriptionProgramLook {
  return subscriptionProgramLookByProgramId[subscriptionProgramId] ?? 'ready'
}

// A program's made-up status in a look: every check in run order, the one the look is about failed and those after it
// not run. Null for the looks that have no status (still checking, or the checks didn't answer).
export function buildPapelizEyePreviewerSubscriptionProgramStatus(
  subscriptionProgramId: PapelizSubscriptionProgramId,
  subscriptionProgramLook: PapelizEyePreviewerSubscriptionProgramLook,
): PapelizSubscriptionProgramStatus | null {
  if (subscriptionProgramLook === 'checking' || subscriptionProgramLook === 'could-not-check') return null
  const programWords = papelizEyePreviewerSubscriptionProgramWords[subscriptionProgramId]
  const isProgramFound = subscriptionProgramLook !== 'not-found' && subscriptionProgramLook !== 'not-found-at-chosen-location'
  const foundProgramFilePath = isProgramFound ? papelizEyePreviewerFoundProgramFilePaths[subscriptionProgramId] : null
  const programVersion = !isProgramFound ? null : subscriptionProgramLook === 'version-not-supported' ? '0.99.0' : programWords.programVersion
  const failedCheckDetails: Partial<Record<PapelizSubscriptionCheckName, string>> = {
    'find-program':
      subscriptionProgramLook === 'not-found-at-chosen-location'
        ? `nothing at ${papelizEyePreviewerChosenProgramFilePaths[subscriptionProgramId]}`
        : `no ${subscriptionProgramId} in the usual places on this computer`,
    version: `found 0.99.0, tested ${programWords.testedVersion}`,
    'sign-in': `${programWords.programName} answered: not signed in`,
    start: `${programWords.programName} closed before it answered (exit code 1)`,
    'tools-off': `${programWords.programName}’s shell could still be turned on`,
    turn: 'the test turn ended without an answer',
    usage: 'the 5-hour window is at 100%',
  }
  const failedCheckName: PapelizSubscriptionCheckName | null = (() => {
    switch (subscriptionProgramLook) {
      case 'not-found':
      case 'not-found-at-chosen-location':
        return 'find-program'
      case 'version-not-supported':
        return 'version'
      case 'not-signed-in':
        return 'sign-in'
      case 'did-not-start':
        return 'start'
      case 'own-tools-off-failed':
        return 'tools-off'
      case 'turn-failed':
        return 'turn'
      case 'plan-limit-reached':
        return 'usage'
      default:
        return null
    }
  })()
  const passedCheckDetails: Record<PapelizSubscriptionCheckName, string> = {
    'find-program': foundProgramFilePath ?? '',
    version: `${programWords.programVersion}, tested ${programWords.testedVersion}`,
    'sign-in': programWords.signedInPlanName,
    start: `${subscriptionProgramId} answered`,
    'tools-off': `${programWords.programName}’s shell, files and web are off.`,
    turn: 'answered in 2.4 seconds',
    usage: 'the 5-hour window is at 40%',
  }
  // The answer and the plan's usage are checked last, and only where the look is about them.
  const checksRunInLook: PapelizSubscriptionCheckName[] =
    failedCheckName === 'turn' || failedCheckName === 'usage' ? ['find-program', 'version', 'sign-in', 'start', 'tools-off', 'turn', 'usage'] : ['find-program', 'version', 'sign-in', 'start', 'tools-off', 'usage']
  let isAfterFailedCheck = false
  const subscriptionCheckResults = (['find-program', 'version', 'sign-in', 'start', 'tools-off', 'turn', 'usage'] as const).map((subscriptionCheckName): PapelizSubscriptionCheckResult => {
    const isSignInNotConfirmed = subscriptionProgramLook === 'sign-in-not-confirmed' && subscriptionCheckName === 'sign-in'
    if (isAfterFailedCheck || !checksRunInLook.includes(subscriptionCheckName) || isSignInNotConfirmed) {
      return { subscriptionCheckName, subscriptionCheckOutcome: 'not-run', subscriptionCheckDetail: '' }
    }
    if (subscriptionCheckName === failedCheckName) {
      // A failed answer or plan limit still lets the other checks run.
      isAfterFailedCheck = failedCheckName !== 'turn' && failedCheckName !== 'usage'
      return { subscriptionCheckName, subscriptionCheckOutcome: 'failed', subscriptionCheckDetail: failedCheckDetails[subscriptionCheckName] ?? '' }
    }
    return { subscriptionCheckName, subscriptionCheckOutcome: 'passed', subscriptionCheckDetail: passedCheckDetails[subscriptionCheckName] }
  })
  const signInState: PapelizSubscriptionProgramStatus['signInState'] =
    subscriptionProgramLook === 'not-signed-in'
      ? 'not-signed-in'
      : subscriptionProgramLook === 'sign-in-not-confirmed' || !isProgramFound || subscriptionProgramLook === 'version-not-supported'
        ? 'unknown'
        : 'signed-in'
  return {
    subscriptionProgramId,
    foundProgramFilePath,
    programVersion,
    programVersionSupported: isProgramFound && subscriptionProgramLook !== 'version-not-supported',
    signInState,
    signedInPlanName: signInState === 'signed-in' ? programWords.signedInPlanName : null,
    signInCommandText: programWords.signInCommandText,
    updateCommandText: programWords.updateCommandText,
    subscriptionCheckResults,
  }
}

// How long a check takes, so Check Again and Run Checks show their running look for a moment.
const papelizEyePreviewerSubscriptionCheckMilliseconds = 400
// The gap between two made-up answer events, so the answer streams as a program's would.
const papelizEyePreviewerSubscriptionTurnEventGapMilliseconds = 120

// A made-up answer: a few pieces of text, its tokens, the 5-hour window, then the end.
function createPreviewSubscriptionTurnEvents(): PapelizSubscriptionTurnEvent[] {
  return [
    { subscriptionTurnEventKind: 'answer-text-delta', answerTextDelta: 'Your Garden plan says ' },
    { subscriptionTurnEventKind: 'answer-text-delta', answerTextDelta: 'to water deeply twice a week, ' },
    { subscriptionTurnEventKind: 'answer-text-delta', answerTextDelta: 'early in the morning.' },
    { subscriptionTurnEventKind: 'token-usage', inputTokenCount: 4_200, outputTokenCount: 60, contextWindowTokenCount: 272_000 },
    { subscriptionTurnEventKind: 'plan-window', planWindowKind: 'five-hour', planWindowUsedPercent: 40, planWindowResetsAt: Date.now() + 2 * 60 * 60_000 },
    { subscriptionTurnEventKind: 'turn-finished' },
  ]
}

export const papelizEyePreviewerDesktopSubscriptions: PapelizDesktopSubscriptions = {
  readSubscriptionProgramStatus: async (subscriptionProgramId) => {
    const subscriptionProgramLook = readSubscriptionProgramLook(subscriptionProgramId)
    // Still checking: the check never answers while the look is held.
    if (subscriptionProgramLook === 'checking') return new Promise<PapelizSubscriptionProgramStatus>(() => undefined)
    await new Promise((resolveWait) => setTimeout(resolveWait, papelizEyePreviewerSubscriptionCheckMilliseconds))
    const subscriptionProgramStatus = buildPapelizEyePreviewerSubscriptionProgramStatus(subscriptionProgramId, subscriptionProgramLook)
    if (subscriptionProgramStatus === null) throw new Error(papelizEyePreviewerSubscriptionCheckFailureText)
    return subscriptionProgramStatus
  },
  chooseSubscriptionProgramFilePath: async () => {
    showPapelizEyePreviewerPreviewOnlyNotice('Nothing chosen: this is only a preview.')
    return null
  },
  chooseSubscriptionProfileFolderPath: async () => {
    showPapelizEyePreviewerPreviewOnlyNotice('Nothing chosen: this is only a preview.')
    return null
  },
  startSubscriptionTurn: (_subscriptionTurnRequest, onSubscriptionTurnEvent) => {
    const playedTurnEvents = createPreviewSubscriptionTurnEvents()
    let isTurnOver = false
    let nextTurnEventTimer: ReturnType<typeof setTimeout> | null = null
    const playNextTurnEvent = (nextTurnEventIndex: number) => {
      nextTurnEventTimer = null
      if (isTurnOver) return
      const playedTurnEvent = playedTurnEvents[nextTurnEventIndex] ?? { subscriptionTurnEventKind: 'turn-finished' }
      if (playedTurnEvent.subscriptionTurnEventKind === 'turn-finished') isTurnOver = true
      onSubscriptionTurnEvent(playedTurnEvent)
      if (!isTurnOver) nextTurnEventTimer = setTimeout(() => playNextTurnEvent(nextTurnEventIndex + 1), papelizEyePreviewerSubscriptionTurnEventGapMilliseconds)
    }
    nextTurnEventTimer = setTimeout(() => playNextTurnEvent(0), papelizEyePreviewerSubscriptionTurnEventGapMilliseconds)
    return {
      // As the native side does: the program stops, and the turn ends with turn-finished.
      cancelSubscriptionTurn: () => {
        if (isTurnOver) return
        isTurnOver = true
        if (nextTurnEventTimer !== null) clearTimeout(nextTurnEventTimer)
        onSubscriptionTurnEvent({ subscriptionTurnEventKind: 'turn-finished' })
      },
    }
  },
  // The made-up answer calls no note tool, so there is nothing to answer.
  answerSubscriptionNoteToolCall: async () => undefined,
}
