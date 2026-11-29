import { describe, expect, it } from 'vitest'
import type {
  PapelizSubscriptionCheckName,
  PapelizSubscriptionCheckResult,
  PapelizSubscriptionProgramSettings,
  PapelizSubscriptionProgramStatus,
} from '../desktop/papeliz-desktop-subscriptions-contract'
import { findPapelizAssistantSubscriptionProviderPreset } from './papeliz-assistant-subscription-providers'
import {
  describePapelizSubscriptionSavedProviderDot,
  describePapelizSubscriptionSavedProviderLine,
  describePapelizSubscriptionStatusCard,
  describePapelizSubscriptionStatusUnreadCard,
  formatPapelizSubscriptionCheckDetailsForCopy,
  isPapelizSubscriptionProgramReady,
  splitPapelizSubscriptionPathAfterSeparators,
  summarizePapelizSubscriptionChecks,
} from './papeliz-assistant-subscription-status-words'

const codexSubscriptionPreset = findPapelizAssistantSubscriptionProviderPreset('codex-subscription')!
const museSubscriptionPreset = findPapelizAssistantSubscriptionProviderPreset('muse-code-subscription')!
const grokSubscriptionPreset = findPapelizAssistantSubscriptionProviderPreset('grok-build-subscription')!
const opencodeSubscriptionPreset = findPapelizAssistantSubscriptionProviderPreset('opencode-subscription')!

const defaultProgramSettings: PapelizSubscriptionProgramSettings = {
  chosenProgramFilePath: null,
  programProfileFolderPath: null,
  answerTimeLimitSeconds: null,
  contextWindowTokenCountOverride: null,
}

// A status as the runner gives it back, every check passed unless a test says otherwise.
function buildTestProgramStatus(
  programStatusChanges: Partial<PapelizSubscriptionProgramStatus>,
  checkOutcomes: Partial<Record<PapelizSubscriptionCheckName, Pick<PapelizSubscriptionCheckResult, 'subscriptionCheckOutcome' | 'subscriptionCheckDetail'>>> = {},
): PapelizSubscriptionProgramStatus {
  const passedCheckDetails: Record<PapelizSubscriptionCheckName, string> = {
    'find-program': 'Found on the PATH',
    version: '0.162.1 · tested 0.162',
    'sign-in': 'From Codex’s own status',
    start: 'codex app-server answered',
    'tools-off': 'Shell, file writes and web off',
    turn: '',
    usage: '',
  }
  return {
    subscriptionProgramId: 'codex',
    foundProgramFilePath: 'C:/Test Programs/codex.cmd',
    programVersion: '0.162.1',
    programVersionSupported: true,
    signInState: 'signed-in',
    signedInPlanName: 'Plus',
    signInCommandText: 'codex login',
    updateCommandText: 'npm install -g @openai/codex@latest',
    subscriptionCheckResults: (Object.keys(passedCheckDetails) as PapelizSubscriptionCheckName[]).map((subscriptionCheckName) => ({
      subscriptionCheckName,
      subscriptionCheckOutcome: subscriptionCheckName === 'turn' || subscriptionCheckName === 'usage' ? 'not-run' : 'passed',
      subscriptionCheckDetail: passedCheckDetails[subscriptionCheckName],
      ...checkOutcomes[subscriptionCheckName],
    })),
    ...programStatusChanges,
  }
}

describe('a subscription’s status card and Checks', () => {
  it('says the program is ready, with its plan and version, and counts the checks that passed', () => {
    const readyProgramStatus = buildTestProgramStatus({})
    expect(describePapelizSubscriptionStatusCard(codexSubscriptionPreset, defaultProgramSettings, readyProgramStatus)).toMatchObject({
      statusCardKind: 'ready',
      statusCardTone: 'ok',
      statusCardTitle: 'Codex is ready',
      statusCardText: 'Signed in · Plus plan · version 0.162.1',
    })
    expect(isPapelizSubscriptionProgramReady(readyProgramStatus)).toBe(true)
    expect(summarizePapelizSubscriptionChecks(readyProgramStatus)).toBe('5 passed')
    expect(describePapelizSubscriptionSavedProviderLine(readyProgramStatus, 1)).toBe('Subscription · Plus · 1 model on')
    expect(describePapelizSubscriptionSavedProviderDot(readyProgramStatus)).toBe('ok')
  })

  it('offers Install and Choose Location when the program isn’t found, and says what a chosen location held', () => {
    const notFoundProgramStatus = buildTestProgramStatus(
      { foundProgramFilePath: null, programVersion: null, signInState: 'unknown' },
      {
        'find-program': { subscriptionCheckOutcome: 'failed', subscriptionCheckDetail: 'No codex found' },
        version: { subscriptionCheckOutcome: 'not-run', subscriptionCheckDetail: '' },
        'sign-in': { subscriptionCheckOutcome: 'not-run', subscriptionCheckDetail: '' },
        start: { subscriptionCheckOutcome: 'not-run', subscriptionCheckDetail: '' },
        'tools-off': { subscriptionCheckOutcome: 'not-run', subscriptionCheckDetail: '' },
      },
    )
    expect(describePapelizSubscriptionStatusCard(codexSubscriptionPreset, defaultProgramSettings, notFoundProgramStatus)).toEqual({
      statusCardKind: 'not-installed',
      statusCardTone: 'wait',
      statusCardTitle: 'Codex wasn\'t found',
      statusCardText: 'Program check: no codex in the usual places on this computer. Install it from OpenAI, or choose where you installed it.',
      statusCardProgramCommandName: 'codex',
      statusCardCommandText: null,
      isInstallOffered: true,
      isChooseLocationOffered: true,
    })
    expect(
      describePapelizSubscriptionStatusCard(codexSubscriptionPreset, { ...defaultProgramSettings, chosenProgramFilePath: 'D:/Test Tools/codex.exe' }, notFoundProgramStatus),
    ).toMatchObject({
      statusCardTitle: 'Codex wasn\'t found there',
      statusCardText: 'Program check: No codex found. Choose its location again, or use the found location.',
      isInstallOffered: false,
      isChooseLocationOffered: true,
    })
    expect(isPapelizSubscriptionProgramReady(notFoundProgramStatus)).toBe(false)
    expect(summarizePapelizSubscriptionChecks(notFoundProgramStatus)).toBe('Program check failed')
    expect(describePapelizSubscriptionSavedProviderLine(notFoundProgramStatus, 1)).toBe('Subscription · Program check failed')
    expect(describePapelizSubscriptionSavedProviderDot(notFoundProgramStatus)).toBe('bad')
  })

  it('shows the program’s own sign-in command to copy when no one is signed in', () => {
    const notSignedInProgramStatus = buildTestProgramStatus(
      { signInState: 'not-signed-in', signedInPlanName: null },
      { 'sign-in': { subscriptionCheckOutcome: 'failed', subscriptionCheckDetail: 'Codex answered: not signed in' } },
    )
    expect(describePapelizSubscriptionStatusCard(codexSubscriptionPreset, defaultProgramSettings, notSignedInProgramStatus)).toMatchObject({
      statusCardKind: 'not-signed-in',
      statusCardTitle: 'Sign in to Codex',
      statusCardText: 'Sign-in check: Codex says no one is signed in. Run this in a terminal, then check again.',
      statusCardCommandText: 'codex login',
    })
    expect(isPapelizSubscriptionProgramReady(notSignedInProgramStatus)).toBe(false)
  })

  it('says a version isn’t supported yet, from the Version check', () => {
    const unsupportedVersionProgramStatus = buildTestProgramStatus(
      { programVersion: '0.190.0', programVersionSupported: false },
      { version: { subscriptionCheckOutcome: 'failed', subscriptionCheckDetail: 'Found 0.190.0, tested 0.162' } },
    )
    expect(describePapelizSubscriptionStatusCard(codexSubscriptionPreset, defaultProgramSettings, unsupportedVersionProgramStatus)).toMatchObject({
      statusCardKind: 'version-not-supported',
      statusCardTone: 'warn',
      statusCardTitle: 'This Codex version isn\'t supported yet',
      statusCardText: 'Version check: Found 0.190.0, tested 0.162. An update to Papeliz will add it.',
    })
  })

  it('names the Start check when the provider switched a version off', () => {
    const switchedOffProgramStatus = buildTestProgramStatus(
      { subscriptionProgramId: 'muse' },
      { start: { subscriptionCheckOutcome: 'failed', subscriptionCheckDetail: 'Meta has switched this version off for apps (exit code 5)' } },
    )
    expect(describePapelizSubscriptionStatusCard(museSubscriptionPreset, defaultProgramSettings, switchedOffProgramStatus)).toMatchObject({
      statusCardKind: 'start-failed',
      statusCardTone: 'bad',
      statusCardTitle: 'Muse Code didn\'t start',
      statusCardText: 'Start check: Meta has switched this version off for apps (exit code 5).',
    })
  })

  it('keeps a subscription usable at its plan’s limit or after a failed answer, and says which', () => {
    const planLimitProgramStatus = buildTestProgramStatus({}, { usage: { subscriptionCheckOutcome: 'failed', subscriptionCheckDetail: 'The 5-hour window resets at 4:20 PM' } })
    expect(isPapelizSubscriptionProgramReady(planLimitProgramStatus)).toBe(true)
    expect(describePapelizSubscriptionStatusCard(codexSubscriptionPreset, defaultProgramSettings, planLimitProgramStatus)).toMatchObject({
      statusCardKind: 'plan-limit-reached',
      statusCardTone: 'warn',
      statusCardText: 'Plan usage check: The 5-hour window resets at 4:20 PM. Models from your other providers still work.',
    })
    expect(describePapelizSubscriptionSavedProviderLine(planLimitProgramStatus, 1)).toBe('Subscription · Plan limit reached')
    expect(describePapelizSubscriptionSavedProviderDot(planLimitProgramStatus)).toBe('warn')

    const failedTurnProgramStatus = buildTestProgramStatus({}, { turn: { subscriptionCheckOutcome: 'failed', subscriptionCheckDetail: 'Codex closed with exit code 2 before answering' } })
    expect(isPapelizSubscriptionProgramReady(failedTurnProgramStatus)).toBe(true)
    expect(describePapelizSubscriptionStatusCard(codexSubscriptionPreset, defaultProgramSettings, failedTurnProgramStatus)).toMatchObject({
      statusCardKind: 'check-failed',
      statusCardTitle: 'Codex\'s Turn check failed',
      statusCardText: 'Turn check: Codex closed with exit code 2 before answering.',
    })
  })

  it('stops a program whose own tools couldn’t be turned off', () => {
    const toolsOnProgramStatus = buildTestProgramStatus({}, { 'tools-off': { subscriptionCheckOutcome: 'failed', subscriptionCheckDetail: 'The shell tool stayed on' } })
    expect(isPapelizSubscriptionProgramReady(toolsOnProgramStatus)).toBe(false)
    expect(describePapelizSubscriptionStatusCard(codexSubscriptionPreset, defaultProgramSettings, toolsOnProgramStatus)).toMatchObject({
      statusCardKind: 'check-failed',
      statusCardTitle: 'Codex\'s Own tools off check failed',
      statusCardText: 'Own tools off check: The shell tool stayed on.',
    })
  })

  it('says when the checks couldn’t run at all', () => {
    expect(describePapelizSubscriptionStatusUnreadCard(codexSubscriptionPreset, 'Subscriptions run only in the desktop app.')).toMatchObject({
      statusCardKind: 'status-unread',
      statusCardTitle: 'Papeliz couldn\'t check Codex',
      statusCardText: 'Subscriptions run only in the desktop app.',
    })
    expect(describePapelizSubscriptionSavedProviderLine(null, 1)).toBe('Subscription · Not checked yet')
    expect(describePapelizSubscriptionSavedProviderDot(null)).toBe('wait')
  })

  it('splits a program’s path after each folder separator, so it never wraps inside a name', () => {
    expect(splitPapelizSubscriptionPathAfterSeparators('C:\\Test Programs\\npm\\codex.exe')).toEqual(['C:\\', 'Test Programs\\', 'npm\\', 'codex.exe'])
    expect(splitPapelizSubscriptionPathAfterSeparators('/home/test-person/.local/bin/muse')).toEqual(['/', 'home/', 'test-person/', '.local/', 'bin/', 'muse'])
    expect(splitPapelizSubscriptionPathAfterSeparators('D:\\Test Tools\\')).toEqual(['D:\\', 'Test Tools\\'])
    expect(splitPapelizSubscriptionPathAfterSeparators('Found on the PATH')).toEqual(['Found on the PATH'])
    expect(splitPapelizSubscriptionPathAfterSeparators('')).toEqual([''])
    // Nothing is lost or added: the pieces put back together are the path.
    const longProgramPath = 'C:\\Users\\test-person\\AppData\\Roaming\\npm\\node_modules\\@openai\\codex\\vendor\\codex.exe'
    expect(splitPapelizSubscriptionPathAfterSeparators(longProgramPath).join('')).toBe(longProgramPath)
  })

  it('copies the program, its version and every check’s result, one per line', () => {
    const notSignedInProgramStatus = buildTestProgramStatus(
      { signInState: 'not-signed-in' },
      {
        'sign-in': { subscriptionCheckOutcome: 'failed', subscriptionCheckDetail: 'Codex answered: not signed in' },
        start: { subscriptionCheckOutcome: 'not-run', subscriptionCheckDetail: '' },
        'tools-off': { subscriptionCheckOutcome: 'not-run', subscriptionCheckDetail: '' },
      },
    )
    expect(formatPapelizSubscriptionCheckDetailsForCopy(codexSubscriptionPreset, notSignedInProgramStatus)).toBe(
      [
        'Codex 0.162.1',
        'Program: passed, Found on the PATH',
        'Version: passed, 0.162.1 · tested 0.162',
        'Sign-in: failed, Codex answered: not signed in',
        'Start: not run',
        'Own tools off: not run',
        'Turn: not run',
        'Plan usage: not run',
      ].join('\n'),
    )
  })

  it('describes Grok Build and OpenCode status cards with their own commands', () => {
    const grokNotSignedInStatus = buildTestProgramStatus(
      {
        subscriptionProgramId: 'grok',
        foundProgramFilePath: 'C:/Test Programs/grok.exe',
        programVersion: '1.0.52',
        signInState: 'not-signed-in',
        signedInPlanName: null,
        signInCommandText: 'grok login',
        updateCommandText: 'grok update',
      },
      { 'sign-in': { subscriptionCheckOutcome: 'failed', subscriptionCheckDetail: 'Grok Build answered: not signed in' } },
    )
    expect(describePapelizSubscriptionStatusCard(grokSubscriptionPreset, defaultProgramSettings, grokNotSignedInStatus)).toMatchObject({
      statusCardKind: 'not-signed-in',
      statusCardTitle: 'Sign in to Grok Build',
      statusCardCommandText: 'grok login',
    })

    const opencodeReadyStatus = buildTestProgramStatus({
      subscriptionProgramId: 'opencode',
      foundProgramFilePath: 'C:/Test Programs/opencode.exe',
      programVersion: '1.18.31',
      signInState: 'signed-in',
      signedInPlanName: null,
      signInCommandText: 'opencode auth login',
      updateCommandText: 'opencode upgrade',
    })
    expect(describePapelizSubscriptionStatusCard(opencodeSubscriptionPreset, defaultProgramSettings, opencodeReadyStatus)).toMatchObject({
      statusCardKind: 'ready',
      statusCardTitle: 'OpenCode is ready',
      statusCardText: 'Signed in · version 1.18.31',
    })
  })
})
