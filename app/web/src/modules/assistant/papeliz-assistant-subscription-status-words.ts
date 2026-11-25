import {
  papelizSubscriptionCheckNamesInOrder,
  type PapelizSubscriptionCheckName,
  type PapelizSubscriptionCheckResult,
  type PapelizSubscriptionProgramSettings,
  type PapelizSubscriptionProgramStatus,
} from '../desktop/papeliz-desktop-subscriptions-contract'
import type { PapelizAssistantSubscriptionProviderPreset } from './papeliz-assistant-subscription-providers'

// A program's own command from its status (sign-in or update), or null when it gave none.
export function readPapelizSubscriptionCommandText(programCommandText: string | undefined): string | null {
  const trimmedProgramCommandText = programCommandText?.trim() ?? ''
  return trimmedProgramCommandText.length > 0 ? trimmedProgramCommandText : null
}

// A path in pieces, each ending after a folder separator (\ or /), so a long path wraps between
// folders and never inside a name ("cod / ex.exe").
export function splitPapelizSubscriptionPathAfterSeparators(subscriptionPathText: string): string[] {
  return subscriptionPathText.match(/[^\\/]*[\\/]|[^\\/]+$/g) ?? [subscriptionPathText]
}

// The name the Checks list shows for each named check. A failure anywhere in the app names its program
// and one of these.
export const papelizSubscriptionCheckLabels: Readonly<Record<PapelizSubscriptionCheckName, string>> = {
  'find-program': 'Program',
  version: 'Version',
  'sign-in': 'Sign-in',
  start: 'Start',
  'tools-off': 'Own tools off',
  turn: 'Turn',
  usage: 'Plan usage',
}

// A plan's limit and a failed answer don't stop a subscription from being added or kept: the limit
// resets, and the next answer may work.
const papelizSubscriptionChecksThatAllowUse: readonly PapelizSubscriptionCheckName[] = ['usage', 'turn']

// The checks in run order, each once: those the runner gave back, in its words.
export function listPapelizSubscriptionCheckResultsInRunOrder(subscriptionProgramStatus: PapelizSubscriptionProgramStatus): PapelizSubscriptionCheckResult[] {
  return papelizSubscriptionCheckNamesInOrder.flatMap((subscriptionCheckName) => {
    const subscriptionCheckResult = subscriptionProgramStatus.subscriptionCheckResults.find(
      (givenCheckResult) => givenCheckResult.subscriptionCheckName === subscriptionCheckName,
    )
    return subscriptionCheckResult === undefined ? [] : [subscriptionCheckResult]
  })
}

export function findFirstFailedPapelizSubscriptionCheck(subscriptionProgramStatus: PapelizSubscriptionProgramStatus): PapelizSubscriptionCheckResult | null {
  return listPapelizSubscriptionCheckResultsInRunOrder(subscriptionProgramStatus).find((subscriptionCheckResult) => subscriptionCheckResult.subscriptionCheckOutcome === 'failed') ?? null
}

// Whether the program can answer: found, a supported version, signed in, and no check failed that
// would stop a turn.
export function isPapelizSubscriptionProgramReady(subscriptionProgramStatus: PapelizSubscriptionProgramStatus | null): boolean {
  if (subscriptionProgramStatus === null) return false
  if (subscriptionProgramStatus.foundProgramFilePath === null || !subscriptionProgramStatus.programVersionSupported) return false
  if (subscriptionProgramStatus.signInState !== 'signed-in') return false
  return listPapelizSubscriptionCheckResultsInRunOrder(subscriptionProgramStatus).every(
    (subscriptionCheckResult) =>
      subscriptionCheckResult.subscriptionCheckOutcome !== 'failed' || papelizSubscriptionChecksThatAllowUse.includes(subscriptionCheckResult.subscriptionCheckName),
  )
}

// A runner's detail as one sentence, so the card's own words can follow it.
function endPapelizSubscriptionSentence(subscriptionSentenceText: string): string {
  const trimmedSentenceText = subscriptionSentenceText.trim()
  if (trimmedSentenceText.length === 0) return ''
  return /[.!?]$/.test(trimmedSentenceText) ? trimmedSentenceText : `${trimmedSentenceText}.`
}

export type PapelizSubscriptionStatusCardTone = 'ok' | 'wait' | 'warn' | 'bad'

export type PapelizSubscriptionStatusCardKind =
  | 'ready'
  | 'not-installed'
  | 'not-signed-in'
  | 'version-not-supported'
  | 'start-failed'
  | 'plan-limit-reached'
  | 'check-failed'
  | 'status-unread'

// What the status card at the top of a subscription's settings says: its look, its title and line,
// the program's own command to copy if there is one, and which buttons it offers.
export interface PapelizSubscriptionStatusCard {
  statusCardKind: PapelizSubscriptionStatusCardKind
  statusCardTone: PapelizSubscriptionStatusCardTone
  statusCardTitle: string
  statusCardText: string
  // The program's name in the line, shown as code.
  statusCardProgramCommandName: string | null
  statusCardCommandText: string | null
  isInstallOffered: boolean
  isChooseLocationOffered: boolean
}

function buildPapelizSubscriptionStatusCard(
  statusCard: Pick<PapelizSubscriptionStatusCard, 'statusCardKind' | 'statusCardTone' | 'statusCardTitle' | 'statusCardText'> & Partial<PapelizSubscriptionStatusCard>,
): PapelizSubscriptionStatusCard {
  return { statusCardProgramCommandName: null, statusCardCommandText: null, isInstallOffered: false, isChooseLocationOffered: false, ...statusCard }
}

function describePapelizSubscriptionNotInstalledCard(
  subscriptionProviderPreset: PapelizAssistantSubscriptionProviderPreset,
  subscriptionProgramSettings: PapelizSubscriptionProgramSettings,
  findProgramCheckDetail: string,
): PapelizSubscriptionStatusCard {
  const subscriptionProviderName = subscriptionProviderPreset.subscriptionProviderDisplayName
  // A location the person chose that holds no program says what the check found there.
  if (subscriptionProgramSettings.chosenProgramFilePath !== null) {
    return buildPapelizSubscriptionStatusCard({
      statusCardKind: 'not-installed',
      statusCardTone: 'wait',
      statusCardTitle: `${subscriptionProviderName} wasn't found there`,
      statusCardText: `Program check: ${endPapelizSubscriptionSentence(findProgramCheckDetail || `no ${subscriptionProviderName} at the location you chose`)} Choose its location again, or use the found location.`,
      isChooseLocationOffered: true,
    })
  }
  return buildPapelizSubscriptionStatusCard({
    statusCardKind: 'not-installed',
    statusCardTone: 'wait',
    statusCardTitle: `${subscriptionProviderName} wasn't found`,
    statusCardText: `Program check: no ${subscriptionProviderPreset.subscriptionProgramCommandName} in the usual places on this computer. Install it from ${subscriptionProviderPreset.subscriptionProgramMakerName}, or choose where you installed it.`,
    statusCardProgramCommandName: subscriptionProviderPreset.subscriptionProgramCommandName,
    isInstallOffered: true,
    isChooseLocationOffered: true,
  })
}

function describePapelizSubscriptionNotSignedInCard(
  subscriptionProviderPreset: PapelizAssistantSubscriptionProviderPreset,
  subscriptionProgramStatus: PapelizSubscriptionProgramStatus,
): PapelizSubscriptionStatusCard {
  const subscriptionProviderName = subscriptionProviderPreset.subscriptionProviderDisplayName
  const signInCommandText = readPapelizSubscriptionCommandText(subscriptionProgramStatus.signInCommandText)
  return buildPapelizSubscriptionStatusCard({
    statusCardKind: 'not-signed-in',
    statusCardTone: 'wait',
    statusCardTitle: `Sign in to ${subscriptionProviderName}`,
    statusCardText:
      signInCommandText === null
        ? `Sign-in check: ${subscriptionProviderName} says no one is signed in. Sign in there, then check again.`
        : `Sign-in check: ${subscriptionProviderName} says no one is signed in. Run this in a terminal, then check again.`,
    statusCardCommandText: signInCommandText,
  })
}

function describePapelizSubscriptionVersionCard(
  subscriptionProviderPreset: PapelizAssistantSubscriptionProviderPreset,
  subscriptionProgramStatus: PapelizSubscriptionProgramStatus,
  versionCheckDetail: string,
): PapelizSubscriptionStatusCard {
  const foundVersionSentence = subscriptionProgramStatus.programVersion === null ? 'its version couldn’t be read' : `found ${subscriptionProgramStatus.programVersion}`
  return buildPapelizSubscriptionStatusCard({
    statusCardKind: 'version-not-supported',
    statusCardTone: 'warn',
    statusCardTitle: `This ${subscriptionProviderPreset.subscriptionProviderDisplayName} version isn't supported yet`,
    statusCardText: `Version check: ${endPapelizSubscriptionSentence(versionCheckDetail || foundVersionSentence)} An update to Papeliz will add it.`,
  })
}

// The card for a program's status: the first failed check decides it, in run order; with none, a
// missing program, an unsupported version or no sign-in still shows; otherwise it is ready.
export function describePapelizSubscriptionStatusCard(
  subscriptionProviderPreset: PapelizAssistantSubscriptionProviderPreset,
  subscriptionProgramSettings: PapelizSubscriptionProgramSettings,
  subscriptionProgramStatus: PapelizSubscriptionProgramStatus,
): PapelizSubscriptionStatusCard {
  const subscriptionProviderName = subscriptionProviderPreset.subscriptionProviderDisplayName
  const firstFailedCheck = findFirstFailedPapelizSubscriptionCheck(subscriptionProgramStatus)
  if (firstFailedCheck !== null) {
    const failedCheckDetail = firstFailedCheck.subscriptionCheckDetail.trim()
    const failedCheckLabel = papelizSubscriptionCheckLabels[firstFailedCheck.subscriptionCheckName]
    switch (firstFailedCheck.subscriptionCheckName) {
      case 'find-program':
        return describePapelizSubscriptionNotInstalledCard(subscriptionProviderPreset, subscriptionProgramSettings, failedCheckDetail)
      case 'version':
        return describePapelizSubscriptionVersionCard(subscriptionProviderPreset, subscriptionProgramStatus, failedCheckDetail)
      case 'sign-in':
        if (subscriptionProgramStatus.signInState === 'not-signed-in') return describePapelizSubscriptionNotSignedInCard(subscriptionProviderPreset, subscriptionProgramStatus)
        break
      case 'start':
        return buildPapelizSubscriptionStatusCard({
          statusCardKind: 'start-failed',
          statusCardTone: 'bad',
          statusCardTitle: `${subscriptionProviderName} didn't start`,
          statusCardText: `Start check: ${endPapelizSubscriptionSentence(failedCheckDetail || `${subscriptionProviderName} closed before it answered`)}`,
        })
      case 'usage':
        return buildPapelizSubscriptionStatusCard({
          statusCardKind: 'plan-limit-reached',
          statusCardTone: 'warn',
          statusCardTitle: `Your ${subscriptionProviderName} plan's limit is reached`,
          statusCardText: `Plan usage check: ${endPapelizSubscriptionSentence(failedCheckDetail || 'the plan’s window is used up')} Models from your other providers still work.`,
        })
    }
    return buildPapelizSubscriptionStatusCard({
      statusCardKind: 'check-failed',
      statusCardTone: 'bad',
      statusCardTitle: `${subscriptionProviderName}'s ${failedCheckLabel} check failed`,
      statusCardText: `${failedCheckLabel} check: ${endPapelizSubscriptionSentence(failedCheckDetail || 'no detail was given')}`,
    })
  }
  if (subscriptionProgramStatus.foundProgramFilePath === null) return describePapelizSubscriptionNotInstalledCard(subscriptionProviderPreset, subscriptionProgramSettings, '')
  if (!subscriptionProgramStatus.programVersionSupported) return describePapelizSubscriptionVersionCard(subscriptionProviderPreset, subscriptionProgramStatus, '')
  if (subscriptionProgramStatus.signInState === 'not-signed-in') return describePapelizSubscriptionNotSignedInCard(subscriptionProviderPreset, subscriptionProgramStatus)
  const readyLineParts = [
    subscriptionProgramStatus.signInState === 'signed-in' ? 'Signed in' : 'Sign-in not confirmed',
    subscriptionProgramStatus.signedInPlanName === null ? null : `${subscriptionProgramStatus.signedInPlanName} plan`,
    subscriptionProgramStatus.programVersion === null ? null : `version ${subscriptionProgramStatus.programVersion}`,
  ]
  return buildPapelizSubscriptionStatusCard({
    statusCardKind: 'ready',
    statusCardTone: 'ok',
    statusCardTitle: `${subscriptionProviderName} is ready`,
    statusCardText: readyLineParts.filter((readyLinePart) => readyLinePart !== null).join(' · '),
  })
}

// The card when the status couldn't be read at all, with the reason.
export function describePapelizSubscriptionStatusUnreadCard(
  subscriptionProviderPreset: PapelizAssistantSubscriptionProviderPreset,
  statusReadFailureText: string,
): PapelizSubscriptionStatusCard {
  return buildPapelizSubscriptionStatusCard({
    statusCardKind: 'status-unread',
    statusCardTone: 'bad',
    statusCardTitle: `Papeliz couldn't check ${subscriptionProviderPreset.subscriptionProviderDisplayName}`,
    statusCardText: endPapelizSubscriptionSentence(statusReadFailureText || 'The checks didn’t answer'),
  })
}

// The fold's summary beside Checks: the failed check, or how many passed.
export function summarizePapelizSubscriptionChecks(subscriptionProgramStatus: PapelizSubscriptionProgramStatus): string {
  const firstFailedCheck = findFirstFailedPapelizSubscriptionCheck(subscriptionProgramStatus)
  if (firstFailedCheck !== null) return `${papelizSubscriptionCheckLabels[firstFailedCheck.subscriptionCheckName]} check failed`
  const passedCheckCount = listPapelizSubscriptionCheckResultsInRunOrder(subscriptionProgramStatus).filter(
    (subscriptionCheckResult) => subscriptionCheckResult.subscriptionCheckOutcome === 'passed',
  ).length
  return `${passedCheckCount} passed`
}

// The second line of a saved subscription's row in Saved Providers: its plan and model, or the
// check that failed.
export function describePapelizSubscriptionSavedProviderLine(subscriptionProgramStatus: PapelizSubscriptionProgramStatus | null, enabledModelCount: number): string {
  if (subscriptionProgramStatus === null) return 'Subscription · Not checked yet'
  const firstFailedCheck = findFirstFailedPapelizSubscriptionCheck(subscriptionProgramStatus)
  if (firstFailedCheck?.subscriptionCheckName === 'usage') return 'Subscription · Plan limit reached'
  if (firstFailedCheck !== null) return `Subscription · ${papelizSubscriptionCheckLabels[firstFailedCheck.subscriptionCheckName]} check failed`
  if (subscriptionProgramStatus.signInState === 'not-signed-in') return 'Subscription · Not signed in'
  if (!isPapelizSubscriptionProgramReady(subscriptionProgramStatus)) return 'Subscription · Not ready'
  const modelCountText = `${enabledModelCount} ${enabledModelCount === 1 ? 'model' : 'models'} on`
  return subscriptionProgramStatus.signedInPlanName === null ? `Subscription · ${modelCountText}` : `Subscription · ${subscriptionProgramStatus.signedInPlanName} · ${modelCountText}`
}

// Which dot the row shows: green when ready, amber at a plan's limit, gray before a check or for a
// sign-in, red for a failed check.
export function describePapelizSubscriptionSavedProviderDot(subscriptionProgramStatus: PapelizSubscriptionProgramStatus | null): PapelizSubscriptionStatusCardTone {
  if (subscriptionProgramStatus === null) return 'wait'
  const firstFailedCheck = findFirstFailedPapelizSubscriptionCheck(subscriptionProgramStatus)
  if (firstFailedCheck?.subscriptionCheckName === 'usage') return 'warn'
  if (firstFailedCheck !== null) return 'bad'
  if (subscriptionProgramStatus.signInState === 'not-signed-in') return 'wait'
  return isPapelizSubscriptionProgramReady(subscriptionProgramStatus) ? 'ok' : 'bad'
}

// Copy Details: the program, its version and each check's result, one per line, for a bug report.
export function formatPapelizSubscriptionCheckDetailsForCopy(
  subscriptionProviderPreset: PapelizAssistantSubscriptionProviderPreset,
  subscriptionProgramStatus: PapelizSubscriptionProgramStatus,
): string {
  const checkLines = listPapelizSubscriptionCheckResultsInRunOrder(subscriptionProgramStatus).map((subscriptionCheckResult) => {
    const subscriptionCheckLabel = papelizSubscriptionCheckLabels[subscriptionCheckResult.subscriptionCheckName]
    const subscriptionCheckDetail = subscriptionCheckResult.subscriptionCheckDetail.trim()
    if (subscriptionCheckResult.subscriptionCheckOutcome === 'not-run') return `${subscriptionCheckLabel}: not run`
    return `${subscriptionCheckLabel}: ${subscriptionCheckResult.subscriptionCheckOutcome}${subscriptionCheckDetail.length > 0 ? `, ${subscriptionCheckDetail}` : ''}`
  })
  const programHeading = [subscriptionProviderPreset.subscriptionProviderDisplayName, subscriptionProgramStatus.programVersion].filter((headingPart) => headingPart !== null).join(' ')
  return [programHeading, ...checkLines].join('\n')
}
