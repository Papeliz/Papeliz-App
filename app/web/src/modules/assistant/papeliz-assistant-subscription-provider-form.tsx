import { ChevronDown, ChevronRight, CircleAlert, CircleCheck, CircleMinus, Clock, Copy, ExternalLink, LoaderCircle, Lock, Power, RefreshCw, Terminal } from 'lucide-react'
import { Fragment, useEffect, useId, useState, type ReactNode } from 'react'
import type { PapelizSubscriptionCheckName, PapelizSubscriptionProgramSettings } from '../desktop/papeliz-desktop-subscriptions-contract'
import { PapelizPillButton } from '../ui/papeliz-buttons'
import { joinPapelizClassNames } from '../ui/papeliz-class-names'
import { PapelizConfirmDialog } from '../ui/papeliz-confirm-dialog'
import type { PapelizAssistantProviderEditorPreview } from './papeliz-assistant-provider-editor-preview-store'
import {
  createDefaultPapelizAssistantSubscriptionProviderSettings,
  normalizePapelizSubscriptionProgramSettings,
  readPapelizProviderTokenCount,
  usePapelizAssistantProviderSettingsStore,
} from './papeliz-assistant-provider-settings-store'
import {
  describePapelizAssistantSubscriptionOwnModelName,
  findPapelizAssistantSubscriptionProviderPreset,
  type PapelizAssistantSubscriptionProviderPreset,
} from './papeliz-assistant-subscription-providers'
import {
  choosePapelizSubscriptionProfileFolderPath,
  choosePapelizSubscriptionProgramFilePath,
  readPapelizSubscriptionProgramStatus,
  usePapelizAssistantSubscriptionStatusStore,
  type PapelizSubscriptionProgramStatusEntry,
} from './papeliz-assistant-subscription-status-store'
import {
  describePapelizSubscriptionStatusCard,
  describePapelizSubscriptionStatusUnreadCard,
  formatPapelizSubscriptionCheckDetailsForCopy,
  isPapelizSubscriptionProgramReady,
  listPapelizSubscriptionCheckResultsInRunOrder,
  papelizSubscriptionCheckLabels,
  readPapelizSubscriptionCommandText,
  splitPapelizSubscriptionPathAfterSeparators,
  summarizePapelizSubscriptionChecks,
  type PapelizSubscriptionStatusCard,
  type PapelizSubscriptionStatusCardTone,
} from './papeliz-assistant-subscription-status-words'

// The same sides, labels and help lines as the API key form (papeliz-assistant-provider-editor-dialog.tsx).
const papelizSubscriptionDialogSidesClassName = 'px-[18px] sm:px-6'
const papelizSubscriptionFieldLabelClassName = 'block text-sm font-medium'
const papelizSubscriptionFieldHelpClassName = 'mt-1.5 text-[12.5px] leading-snug text-papeliz-ink-muted'
const papelizSubscriptionFieldBoxClassName = 'flex h-10 min-w-0 items-center gap-2 rounded-full border border-papeliz-line-strong bg-papeliz-surface px-4 text-[13px]'
const papelizSubscriptionFoldButtonClassName = 'mt-5 flex h-10 w-full items-center justify-between gap-3 border-t border-papeliz-line text-left text-sm font-semibold'

const papelizSubscriptionStatusCardToneClassNames: Record<PapelizSubscriptionStatusCardTone, string> = {
  ok: 'bg-papeliz-diff-added text-papeliz-diff-added-ink',
  wait: 'bg-papeliz-surface-gray text-papeliz-ink-muted',
  warn: 'bg-papeliz-warning text-papeliz-warning-ink',
  bad: 'bg-papeliz-diff-removed text-papeliz-diff-removed-ink',
}

// How long a copy button says Copied.
const papelizSubscriptionCopiedShownMilliseconds = 1600

async function copyPapelizSubscriptionText(copiedText: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(copiedText)
    return true
  } catch {
    return false
  }
}

// A small outlined button that copies its text and says Copied for a moment.
function PapelizSubscriptionCopyButton({ copiedText, copyButtonLabel }: { copiedText: string; copyButtonLabel: string }) {
  const [isCopiedShown, setIsCopiedShown] = useState(false)
  useEffect(() => {
    if (!isCopiedShown) return
    const copiedTimer = window.setTimeout(() => setIsCopiedShown(false), papelizSubscriptionCopiedShownMilliseconds)
    return () => window.clearTimeout(copiedTimer)
  }, [isCopiedShown])
  return (
    <PapelizPillButton
      pillButtonVariant="outline"
      pillButtonSize="small"
      className="flex-none"
      onClick={() => void copyPapelizSubscriptionText(copiedText).then((isCopied) => setIsCopiedShown(isCopied))}
    >
      <Copy className="size-3.5" aria-hidden="true" />
      {isCopiedShown ? 'Copied' : copyButtonLabel}
    </PapelizPillButton>
  )
}

// A program's own command, to run in a terminal: shown as code, with Copy.
function PapelizSubscriptionCommandLine({ programCommandText, programCommandLabel }: { programCommandText: string; programCommandLabel: string }) {
  return (
    <span className="mt-1 flex min-w-0 items-center gap-2 rounded-full border border-papeliz-line-strong bg-papeliz-surface py-1 pr-1 pl-3.5 text-papeliz-ink">
      <code aria-label={programCommandLabel} className="min-w-0 flex-1 truncate font-mono text-[13px]">
        {programCommandText}
      </code>
      <PapelizSubscriptionCopyButton copiedText={programCommandText} copyButtonLabel="Copy" />
    </span>
  )
}

function PapelizSubscriptionStatusCardIcon({ subscriptionStatusCard }: { subscriptionStatusCard: PapelizSubscriptionStatusCard }) {
  const statusCardIconClassName = 'mt-0.5 size-4 flex-none'
  switch (subscriptionStatusCard.statusCardKind) {
    case 'ready':
      return <CircleCheck className={statusCardIconClassName} aria-hidden="true" />
    case 'not-signed-in':
      return <Terminal className={statusCardIconClassName} aria-hidden="true" />
    case 'start-failed':
      return <Power className={statusCardIconClassName} aria-hidden="true" />
    case 'plan-limit-reached':
      return <Clock className={statusCardIconClassName} aria-hidden="true" />
    default:
      return <CircleAlert className={statusCardIconClassName} aria-hidden="true" />
  }
}

// The card at the top: ready, or the one thing to do next, with the program's own command to copy
// and Check Again.
function PapelizSubscriptionStatusCardView({
  subscriptionProviderPreset,
  subscriptionStatusCard,
  onCheckAgain,
  onChooseLocation,
}: {
  subscriptionProviderPreset: PapelizAssistantSubscriptionProviderPreset
  subscriptionStatusCard: PapelizSubscriptionStatusCard
  onCheckAgain: () => void
  onChooseLocation: () => void
}) {
  const subscriptionProviderName = subscriptionProviderPreset.subscriptionProviderDisplayName
  const programCommandName = subscriptionStatusCard.statusCardProgramCommandName
  // The program's name shows as code inside the line, where the words name it.
  const [statusTextBeforeCommandName, statusTextAfterCommandName] =
    programCommandName === null ? [subscriptionStatusCard.statusCardText, null] : splitPapelizSubscriptionTextAtCommandName(subscriptionStatusCard.statusCardText, programCommandName)
  return (
    <div
      role={subscriptionStatusCard.statusCardTone === 'bad' ? 'alert' : 'status'}
      className={joinPapelizClassNames('flex items-start gap-2.5 rounded-2xl px-4 py-3 text-[13px]', papelizSubscriptionStatusCardToneClassNames[subscriptionStatusCard.statusCardTone])}
    >
      <PapelizSubscriptionStatusCardIcon subscriptionStatusCard={subscriptionStatusCard} />
      <div className="grid min-w-0 flex-1 gap-1.5">
        <p className="text-sm font-semibold">{subscriptionStatusCard.statusCardTitle}</p>
        <p className="leading-snug">
          {statusTextBeforeCommandName}
          {statusTextAfterCommandName !== null && (
            <>
              <code className="font-mono text-[12.5px]">{programCommandName}</code>
              {statusTextAfterCommandName}
            </>
          )}
        </p>
        {subscriptionStatusCard.statusCardCommandText !== null && (
          <PapelizSubscriptionCommandLine programCommandText={subscriptionStatusCard.statusCardCommandText} programCommandLabel={`${subscriptionProviderName}'s sign-in command`} />
        )}
        {subscriptionStatusCard.statusCardKind !== 'plan-limit-reached' && (
          <span className="mt-0.5 flex flex-wrap gap-2">
            {subscriptionStatusCard.isInstallOffered && (
              <a
                href={subscriptionProviderPreset.subscriptionProgramInstallUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-[30px] items-center gap-1.5 rounded-full bg-papeliz-blue px-3 text-[13px] font-semibold text-white hover:bg-papeliz-blue-hover"
              >
                Install {subscriptionProviderName}
                <ExternalLink className="size-3" aria-hidden="true" />
              </a>
            )}
            {subscriptionStatusCard.isChooseLocationOffered && (
              <PapelizPillButton pillButtonVariant="outline" pillButtonSize="small" onClick={onChooseLocation}>
                Choose Location
              </PapelizPillButton>
            )}
            <PapelizPillButton pillButtonVariant="outline" pillButtonSize="small" onClick={onCheckAgain}>
              <RefreshCw className="size-3.5" aria-hidden="true" />
              Check Again
            </PapelizPillButton>
          </span>
        )}
      </div>
    </div>
  )
}

function splitPapelizSubscriptionTextAtCommandName(statusCardText: string, programCommandName: string): [string, string | null] {
  const commandNameIndex = statusCardText.indexOf(` ${programCommandName} `)
  if (commandNameIndex < 0) return [statusCardText, null]
  return [statusCardText.slice(0, commandNameIndex + 1), statusCardText.slice(commandNameIndex + 1 + programCommandName.length)]
}

// While a check runs, before it answers.
function PapelizSubscriptionCheckingCard({ subscriptionProviderName }: { subscriptionProviderName: string }) {
  return (
    <div role="status" className={`flex items-start gap-2.5 rounded-2xl px-4 py-3 text-[13px] ${papelizSubscriptionStatusCardToneClassNames.wait}`}>
      <LoaderCircle className="mt-0.5 size-4 flex-none animate-spin motion-reduce:animate-none" aria-hidden="true" />
      <div className="grid min-w-0 flex-1 gap-0.5">
        <p className="text-sm font-semibold">Checking {subscriptionProviderName}</p>
        <p>Finding the program, its version and its sign-in.</p>
      </div>
    </div>
  )
}

// Checks: each named check with its result, in the order they ran. The one a failed answer pointed at
// is marked.
function PapelizSubscriptionChecksList({
  subscriptionProgramStatusEntry,
  highlightedSubscriptionCheckName,
}: {
  subscriptionProgramStatusEntry: PapelizSubscriptionProgramStatusEntry | undefined
  highlightedSubscriptionCheckName: PapelizSubscriptionCheckName | null
}) {
  const subscriptionProgramStatus = subscriptionProgramStatusEntry?.subscriptionProgramStatus ?? null
  if (subscriptionProgramStatus === null) {
    return (
      <p className={papelizSubscriptionFieldHelpClassName}>
        {subscriptionProgramStatusEntry?.isSubscriptionStatusReading === true ? 'Checking…' : 'Not checked yet.'}
      </p>
    )
  }
  return (
    <ul aria-label="Checks" className={joinPapelizClassNames('grid', subscriptionProgramStatusEntry?.isSubscriptionStatusReading === true && 'opacity-60')}>
      {listPapelizSubscriptionCheckResultsInRunOrder(subscriptionProgramStatus).map((subscriptionCheckResult) => {
        const subscriptionCheckName = subscriptionCheckResult.subscriptionCheckName
        const isCheckFailed = subscriptionCheckResult.subscriptionCheckOutcome === 'failed'
        const isCheckHighlighted = isCheckFailed && subscriptionCheckName === highlightedSubscriptionCheckName
        const subscriptionCheckDetail =
          subscriptionCheckResult.subscriptionCheckOutcome === 'not-run' ? 'Not run' : subscriptionCheckResult.subscriptionCheckDetail.trim() || 'Passed'
        return (
          <li
            key={subscriptionCheckName}
            className={joinPapelizClassNames(
              'grid grid-cols-[18px_minmax(0,1fr)] items-start gap-2.5 border-t border-papeliz-line py-2 text-[13px] first:border-t-0',
              isCheckHighlighted && '-mx-2 rounded-xl border-t-transparent bg-papeliz-diff-removed px-2',
            )}
          >
            {subscriptionCheckResult.subscriptionCheckOutcome === 'passed' && <CircleCheck className="mt-0.5 size-4 text-papeliz-ok" aria-hidden="true" />}
            {isCheckFailed && (
              <CircleAlert
                className={joinPapelizClassNames('mt-0.5 size-4', subscriptionCheckName === 'usage' ? 'text-papeliz-warning-ink' : 'text-papeliz-diff-removed-ink')}
                aria-hidden="true"
              />
            )}
            {subscriptionCheckResult.subscriptionCheckOutcome === 'not-run' && <CircleMinus className="mt-0.5 size-4 text-papeliz-ink-subtle" aria-hidden="true" />}
            <span className="grid min-w-0">
              <span className="font-medium">
                {papelizSubscriptionCheckLabels[subscriptionCheckName]}
                <span className="sr-only">: {subscriptionCheckResult.subscriptionCheckOutcome === 'not-run' ? 'not run' : subscriptionCheckResult.subscriptionCheckOutcome}</span>
              </span>
              {subscriptionCheckName === 'find-program' ? (
                // The program's path wraps only between folders.
                <span className="text-[12.5px] [overflow-wrap:break-word] text-papeliz-ink-muted">
                  {splitPapelizSubscriptionPathAfterSeparators(subscriptionCheckDetail).map((subscriptionPathPiece, subscriptionPathPieceIndex) => (
                    <Fragment key={subscriptionPathPieceIndex}>
                      {subscriptionPathPiece}
                      <wbr />
                    </Fragment>
                  ))}
                </span>
              ) : (
                <span className="text-[12.5px] [overflow-wrap:anywhere] text-papeliz-ink-muted">{subscriptionCheckDetail}</span>
              )}
            </span>
          </li>
        )
      })}
    </ul>
  )
}

// A typed Advanced number: empty is the default (null), anything else must be a whole number of at
// least 1.
function readTypedSubscriptionCount(typedCountText: string): { isTypedCountValid: boolean; typedCount: number | null } {
  const trimmedTypedCountText = typedCountText.trim()
  if (trimmedTypedCountText.length === 0) return { isTypedCountValid: true, typedCount: null }
  const typedCount = readPapelizProviderTokenCount(Number(trimmedTypedCountText)) ?? null
  return { isTypedCountValid: typedCount !== null, typedCount }
}

function PapelizSubscriptionLocationTag({ locationTagKind }: { locationTagKind: 'found' | 'chosen' }) {
  return (
    <span
      className={joinPapelizClassNames(
        'rounded-full px-2 py-px text-[11.5px] font-semibold',
        locationTagKind === 'found' ? 'bg-papeliz-diff-added text-papeliz-diff-added-ink' : 'bg-papeliz-chosen-row-ground text-papeliz-chosen-row-ink',
      )}
    >
      {locationTagKind === 'found' ? 'Found' : 'Your location'}
    </span>
  )
}

// Add Provider for a subscription, or a saved subscription's gear: one page in sections. The status
// card, the line about the program's own copy of each chat, the model (once ready), Checks and
// Advanced: the program's location, a profile folder, its version with its own update command, and
// overrides. Add Provider adds it only once the program is ready.
export function PapelizAssistantSubscriptionProviderForm({
  papelizAssistantProviderId,
  providerEditorKind,
  providerDialogTopSlot,
  highlightedSubscriptionCheckName,
  isSubscriptionChecksOpenAtStart,
  onProviderDialogClose,
  providerEditorPreview,
}: {
  papelizAssistantProviderId: string
  providerEditorKind: 'add' | 'edit'
  // The dialog's header, and for Add Provider the Provider field, from the provider modal.
  providerDialogTopSlot: ReactNode
  highlightedSubscriptionCheckName: PapelizSubscriptionCheckName | null
  isSubscriptionChecksOpenAtStart: boolean
  onProviderDialogClose: () => void
  // The eye previewer's first look (development builds only): Advanced or the remove question open.
  providerEditorPreview?: PapelizAssistantProviderEditorPreview
}) {
  const subscriptionFieldIdPrefix = useId()
  const subscriptionProviderPreset = findPapelizAssistantSubscriptionProviderPreset(papelizAssistantProviderId)
  const savedProviderSettings = usePapelizAssistantProviderSettingsStore((settingsState) => settingsState.providerSettingsByProviderId[papelizAssistantProviderId])
  const saveAssistantProviderSettings = usePapelizAssistantProviderSettingsStore((settingsState) => settingsState.saveAssistantProviderSettings)
  const forgetAssistantProviderSettings = usePapelizAssistantProviderSettingsStore((settingsState) => settingsState.forgetAssistantProviderSettings)
  const [startingProviderSettings] = useState(() => savedProviderSettings ?? createDefaultPapelizAssistantSubscriptionProviderSettings(papelizAssistantProviderId))
  const subscriptionProgramId = startingProviderSettings.subscriptionProgramId ?? null
  const [savedProgramSettings] = useState(() => normalizePapelizSubscriptionProgramSettings(startingProviderSettings.subscriptionProgramSettings))
  const [chosenProgramFilePath, setChosenProgramFilePath] = useState(savedProgramSettings.chosenProgramFilePath)
  const [programProfileFolderPath, setProgramProfileFolderPath] = useState(savedProgramSettings.programProfileFolderPath)
  const [typedContextWindowText, setTypedContextWindowText] = useState(String(savedProgramSettings.contextWindowTokenCountOverride ?? ''))
  const [typedAnswerTimeLimitText, setTypedAnswerTimeLimitText] = useState(String(savedProgramSettings.answerTimeLimitSeconds ?? ''))
  const [isChecksOpen, setIsChecksOpen] = useState(providerEditorKind === 'add' || isSubscriptionChecksOpenAtStart)
  const [isAdvancedOpen, setIsAdvancedOpen] = useState(providerEditorPreview?.isAdvancedOpenFirst ?? false)
  const [isUpdateCommandShown, setIsUpdateCommandShown] = useState(false)
  const [isRemovalQuestionOpen, setIsRemovalQuestionOpen] = useState(providerEditorPreview?.isRemovalQuestionOpenFirst ?? false)
  const subscriptionProgramStatusEntry = usePapelizAssistantSubscriptionStatusStore((subscriptionStatusState) =>
    subscriptionProgramId === null ? undefined : subscriptionStatusState.subscriptionProgramStatusByProgramId[subscriptionProgramId],
  )

  const typedContextWindow = readTypedSubscriptionCount(typedContextWindowText)
  const typedAnswerTimeLimit = readTypedSubscriptionCount(typedAnswerTimeLimitText)
  const isAdvancedTypingValid = typedContextWindow.isTypedCountValid && typedAnswerTimeLimit.isTypedCountValid
  const editedProgramSettings: PapelizSubscriptionProgramSettings = {
    chosenProgramFilePath,
    programProfileFolderPath,
    answerTimeLimitSeconds: typedAnswerTimeLimit.typedCount,
    contextWindowTokenCountOverride: typedContextWindow.typedCount,
  }

  // The checks run on the program's location and profile as they stand in this dialog, saved or not.
  const runSubscriptionChecks = (checkedProgramSettings: PapelizSubscriptionProgramSettings) => {
    if (subscriptionProgramId === null) return
    void readPapelizSubscriptionProgramStatus(subscriptionProgramId, checkedProgramSettings)
  }

  // Add Provider checks the program as soon as it is chosen; a gear checks it when it has no result yet.
  // Its result stays for the Saved Providers row; Check Again and Run Checks check it again.
  const isStatusMissingAtStart = subscriptionProgramStatusEntry?.subscriptionProgramStatus == null
  useEffect(() => {
    if (subscriptionProgramId === null) return
    if (providerEditorKind === 'edit' && !isStatusMissingAtStart) return
    void readPapelizSubscriptionProgramStatus(subscriptionProgramId, savedProgramSettings)
    // Only when the dialog opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  if (subscriptionProviderPreset === undefined || subscriptionProgramId === null) {
    return (
      <>
        {providerDialogTopSlot}
        <p className={`pt-2 pb-5 text-sm text-papeliz-ink-muted ${papelizSubscriptionDialogSidesClassName}`}>This subscription isn't supported yet.</p>
      </>
    )
  }

  const subscriptionProviderName = subscriptionProviderPreset.subscriptionProviderDisplayName
  const subscriptionProgramStatus = subscriptionProgramStatusEntry?.subscriptionProgramStatus ?? null
  const isSubscriptionStatusReading = subscriptionProgramStatusEntry?.isSubscriptionStatusReading === true
  const subscriptionStatusCard =
    subscriptionProgramStatus !== null
      ? describePapelizSubscriptionStatusCard(subscriptionProviderPreset, editedProgramSettings, subscriptionProgramStatus)
      : subscriptionProgramStatusEntry?.subscriptionStatusReadFailureText != null
        ? describePapelizSubscriptionStatusUnreadCard(subscriptionProviderPreset, subscriptionProgramStatusEntry.subscriptionStatusReadFailureText)
        : null
  const isProgramReady = isPapelizSubscriptionProgramReady(subscriptionProgramStatus)
  const programOwnModelName = describePapelizAssistantSubscriptionOwnModelName(subscriptionProviderPreset)

  const chooseProgramLocation = () =>
    void choosePapelizSubscriptionProgramFilePath(subscriptionProgramId).then((pickedProgramFilePath) => {
      if (pickedProgramFilePath === null) return
      setChosenProgramFilePath(pickedProgramFilePath)
      setIsChecksOpen(true)
      runSubscriptionChecks({ ...editedProgramSettings, chosenProgramFilePath: pickedProgramFilePath })
    })
  const useFoundProgramLocation = () => {
    setChosenProgramFilePath(null)
    runSubscriptionChecks({ ...editedProgramSettings, chosenProgramFilePath: null })
  }
  const chooseProfileFolder = () =>
    void choosePapelizSubscriptionProfileFolderPath(subscriptionProgramId).then((pickedProfileFolderPath) => {
      if (pickedProfileFolderPath === null) return
      setProgramProfileFolderPath(pickedProfileFolderPath)
      runSubscriptionChecks({ ...editedProgramSettings, programProfileFolderPath: pickedProfileFolderPath })
    })
  const useDefaultProfileFolder = () => {
    setProgramProfileFolderPath(null)
    runSubscriptionChecks({ ...editedProgramSettings, programProfileFolderPath: null })
  }

  // Leaving a gear without saving, after a location or profile was tried, checks the saved one again so
  // its row says how the saved one stands.
  const isCheckedPlaceChanged = chosenProgramFilePath !== savedProgramSettings.chosenProgramFilePath || programProfileFolderPath !== savedProgramSettings.programProfileFolderPath
  const closeWithoutSaving = () => {
    if (providerEditorKind === 'edit' && isCheckedPlaceChanged) runSubscriptionChecks(savedProgramSettings)
    onProviderDialogClose()
  }

  const providerSaveProblem = !isAdvancedTypingValid
    ? 'Fix the Advanced settings first'
    : providerEditorKind === 'add' && isSubscriptionStatusReading
      ? 'Wait for the checks'
      : providerEditorKind === 'add' && !isProgramReady
        ? `${subscriptionProviderName} isn't ready yet`
        : null

  const saveSubscriptionProviderSettings = () => {
    if (providerSaveProblem !== null) return
    void saveAssistantProviderSettings([
      {
        papelizAssistantProviderId,
        papelizAssistantProviderKind: 'subscription',
        providerBaseUrl: '',
        providerApiKey: '',
        enabledProviderModelNames: [programOwnModelName],
        subscriptionProgramId,
        subscriptionProgramSettings: editedProgramSettings,
      },
    ]).then(onProviderDialogClose)
  }

  const programLocationTagKind = chosenProgramFilePath !== null ? 'chosen' : subscriptionProgramStatus?.foundProgramFilePath != null ? 'found' : null
  const shownProgramFilePath = chosenProgramFilePath ?? subscriptionProgramStatus?.foundProgramFilePath ?? null
  const signInCommandText = readPapelizSubscriptionCommandText(subscriptionProgramStatus?.signInCommandText)
  const updateCommandText = readPapelizSubscriptionCommandText(subscriptionProgramStatus?.updateCommandText)

  return (
    <>
      {providerDialogTopSlot}
      <div className={`min-h-0 flex-1 overflow-y-auto pb-5 ${providerEditorKind === 'add' ? 'pt-4' : 'pt-2'} ${papelizSubscriptionDialogSidesClassName}`}>
        {isSubscriptionStatusReading || subscriptionStatusCard === null ? (
          <PapelizSubscriptionCheckingCard subscriptionProviderName={subscriptionProviderName} />
        ) : (
          <PapelizSubscriptionStatusCardView
            subscriptionProviderPreset={subscriptionProviderPreset}
            subscriptionStatusCard={subscriptionStatusCard}
            onCheckAgain={() => runSubscriptionChecks(editedProgramSettings)}
            onChooseLocation={chooseProgramLocation}
          />
        )}
        <p role="note" aria-label={`Where ${subscriptionProviderName} runs`} className="mt-2 flex items-start gap-1.5 text-[12.5px] leading-snug text-papeliz-ink-muted">
          <Lock className="mt-0.5 size-3.5 flex-none" aria-hidden="true" />
          <span>{subscriptionProviderName} runs on this computer and keeps its own copy of each chat here.</span>
        </p>

        {/* The model: the program picks it, and the plan covers it. */}
        {isProgramReady && (
          <>
            <p id={`${subscriptionFieldIdPrefix}-models-label`} className="mt-5 flex min-h-5 items-center gap-1.5 text-sm font-semibold">
              Models <span className="font-normal text-papeliz-ink-subtle">1 on</span>
            </p>
            <ul aria-labelledby={`${subscriptionFieldIdPrefix}-models-label`} className="mt-2.5 rounded-2xl border border-papeliz-line p-1">
              <li className="flex min-h-9 items-center gap-2 px-3 py-1">
                <span className="min-w-0 flex-1 truncate text-[13px] font-medium">{programOwnModelName}</span>
                <span className="flex-none text-[12px] text-papeliz-ink-subtle">The model {subscriptionProviderName} picks · On your plan</span>
              </li>
            </ul>
          </>
        )}

        {/* Checks, folded once a provider is saved. */}
        <button type="button" aria-expanded={isChecksOpen} onClick={() => setIsChecksOpen(!isChecksOpen)} className={papelizSubscriptionFoldButtonClassName}>
          Checks
          <span className="flex items-center gap-1 text-[12.5px] font-normal text-papeliz-ink-subtle">
            {isSubscriptionStatusReading ? (
              <>
                <LoaderCircle className="size-3.5 animate-spin motion-reduce:animate-none" aria-hidden="true" />
                Running
              </>
            ) : subscriptionProgramStatus !== null ? (
              summarizePapelizSubscriptionChecks(subscriptionProgramStatus)
            ) : null}
            {isChecksOpen ? <ChevronDown className="size-4" aria-hidden="true" /> : <ChevronRight className="size-4" aria-hidden="true" />}
          </span>
        </button>
        {isChecksOpen && (
          <div className="pb-1">
            <PapelizSubscriptionChecksList subscriptionProgramStatusEntry={subscriptionProgramStatusEntry} highlightedSubscriptionCheckName={highlightedSubscriptionCheckName} />
            <span className="mt-2 flex flex-wrap gap-2">
              <PapelizPillButton pillButtonVariant="outline" pillButtonSize="small" disabled={isSubscriptionStatusReading} onClick={() => runSubscriptionChecks(editedProgramSettings)}>
                <RefreshCw className={joinPapelizClassNames('size-3.5', isSubscriptionStatusReading && 'animate-spin motion-reduce:animate-none')} aria-hidden="true" />
                Run Checks
              </PapelizPillButton>
              {subscriptionProgramStatus !== null && (
                <PapelizSubscriptionCopyButton
                  copiedText={formatPapelizSubscriptionCheckDetailsForCopy(subscriptionProviderPreset, subscriptionProgramStatus)}
                  copyButtonLabel="Copy Details"
                />
              )}
            </span>
          </div>
        )}

        {/* Advanced, folded: where the program is, a profile folder, updates and overrides. */}
        <button type="button" aria-expanded={isAdvancedOpen} onClick={() => setIsAdvancedOpen(!isAdvancedOpen)} className={papelizSubscriptionFoldButtonClassName}>
          Advanced
          <span className="flex items-center gap-1 text-[12.5px] font-normal text-papeliz-ink-subtle">
            {!isAdvancedOpen && (chosenProgramFilePath !== null ? 'Your program location, overrides' : 'Program location, update, overrides')}
            {isAdvancedOpen ? <ChevronDown className="size-4" aria-hidden="true" /> : <ChevronRight className="size-4" aria-hidden="true" />}
          </span>
        </button>
        {isAdvancedOpen && (
          <div className="grid gap-4 pt-1 pb-1">
            <div>
              <p id={`${subscriptionFieldIdPrefix}-location-label`} className={`flex flex-wrap items-center gap-2 ${papelizSubscriptionFieldLabelClassName}`}>
                Program Location
                {programLocationTagKind !== null && <PapelizSubscriptionLocationTag locationTagKind={programLocationTagKind} />}
              </p>
              <p aria-labelledby={`${subscriptionFieldIdPrefix}-location-label`} className={`mt-1.5 ${papelizSubscriptionFieldBoxClassName}`}>
                <span className={joinPapelizClassNames('min-w-0 flex-1 truncate font-mono text-[12.5px]', shownProgramFilePath === null && 'text-papeliz-ink-subtle')}>
                  {shownProgramFilePath ?? 'Not found'}
                </span>
              </p>
              <p className={papelizSubscriptionFieldHelpClassName}>
                {chosenProgramFilePath !== null
                  ? `Papeliz runs ${subscriptionProviderName} from here and checks it before each start.`
                  : `Found where ${subscriptionProviderName} installs itself. Installed somewhere else? Choose its location.`}
              </p>
              <span className="mt-2 flex flex-wrap gap-2">
                <PapelizPillButton pillButtonVariant="outline" pillButtonSize="small" onClick={chooseProgramLocation}>
                  Choose Location
                </PapelizPillButton>
                {chosenProgramFilePath !== null && (
                  <PapelizPillButton pillButtonVariant="outline" pillButtonSize="small" onClick={useFoundProgramLocation}>
                    Use Found Location
                  </PapelizPillButton>
                )}
              </span>
            </div>

            <div>
              <p id={`${subscriptionFieldIdPrefix}-profile-label`} className={papelizSubscriptionFieldLabelClassName}>
                Profile Folder <span className="font-normal text-papeliz-ink-subtle">optional</span>
              </p>
              <p aria-labelledby={`${subscriptionFieldIdPrefix}-profile-label`} className={`mt-1.5 ${papelizSubscriptionFieldBoxClassName}`}>
                <span className={joinPapelizClassNames('min-w-0 flex-1 truncate font-mono text-[12.5px]', programProfileFolderPath === null && 'text-papeliz-ink-subtle')}>
                  {programProfileFolderPath ?? `${subscriptionProviderName}'s own default`}
                </span>
              </p>
              <p className={papelizSubscriptionFieldHelpClassName}>
                Optional custom settings folder (for example, a separate work profile) where {subscriptionProviderName} keeps its sign-in and settings.
                {signInCommandText !== null && (
                  <>
                    {' '}
                    Sign in again there with <code className="font-mono text-papeliz-ink">{signInCommandText}</code>.
                  </>
                )}
              </p>
              <span className="mt-2 flex flex-wrap gap-2">
                <PapelizPillButton pillButtonVariant="outline" pillButtonSize="small" onClick={chooseProfileFolder}>
                  Choose Folder
                </PapelizPillButton>
                {programProfileFolderPath !== null && (
                  <PapelizPillButton pillButtonVariant="outline" pillButtonSize="small" onClick={useDefaultProfileFolder}>
                    Use Default
                  </PapelizPillButton>
                )}
              </span>
            </div>

            <div>
              <p id={`${subscriptionFieldIdPrefix}-version-label`} className={papelizSubscriptionFieldLabelClassName}>
                Version
              </p>
              <p aria-labelledby={`${subscriptionFieldIdPrefix}-version-label`} className={`mt-1.5 ${papelizSubscriptionFieldBoxClassName}`}>
                <span className={joinPapelizClassNames('min-w-0 flex-1 truncate', subscriptionProgramStatus?.programVersion == null && 'text-papeliz-ink-subtle')}>
                  {subscriptionProgramStatus?.programVersion ?? 'Not read yet'}
                </span>
                {subscriptionProgramStatus?.programVersion != null && (
                  <span
                    className={joinPapelizClassNames(
                      'flex-none rounded-full px-2 py-px text-[11.5px] font-semibold',
                      subscriptionProgramStatus.programVersionSupported ? 'bg-papeliz-diff-added text-papeliz-diff-added-ink' : 'bg-papeliz-warning text-papeliz-warning-ink',
                    )}
                  >
                    {subscriptionProgramStatus.programVersionSupported ? 'Supported' : 'Not supported yet'}
                  </span>
                )}
              </p>
              <span className="mt-2 flex flex-wrap gap-2">
                {updateCommandText !== null && (
                  <PapelizPillButton pillButtonVariant="outline" pillButtonSize="small" aria-expanded={isUpdateCommandShown} onClick={() => setIsUpdateCommandShown(!isUpdateCommandShown)}>
                    Update {subscriptionProviderName}
                  </PapelizPillButton>
                )}
                <PapelizPillButton pillButtonVariant="outline" pillButtonSize="small" disabled={isSubscriptionStatusReading} onClick={() => runSubscriptionChecks(editedProgramSettings)}>
                  <RefreshCw className="size-3.5" aria-hidden="true" />
                  Check Again
                </PapelizPillButton>
              </span>
              {isUpdateCommandShown && updateCommandText !== null && (
                <>
                  <p className={papelizSubscriptionFieldHelpClassName}>Run {subscriptionProviderName}'s own update in a terminal, then check again:</p>
                  <PapelizSubscriptionCommandLine programCommandText={updateCommandText} programCommandLabel={`${subscriptionProviderName}'s update command`} />
                </>
              )}
            </div>

            <div>
              <div className="grid grid-cols-2 gap-x-3 gap-y-2.5">
                {(
                  [
                    ['Context Window', 'tokens', typedContextWindowText, setTypedContextWindowText, 'Model’s own', typedContextWindow.isTypedCountValid],
                    ['Answer Time Limit', 'seconds', typedAnswerTimeLimitText, setTypedAnswerTimeLimitText, 'Papeliz’s default', typedAnswerTimeLimit.isTypedCountValid],
                  ] as const
                ).map(([advancedFieldLabel, advancedFieldUnit, typedAdvancedText, setTypedAdvancedText, advancedFieldPlaceholder, isAdvancedFieldValid]) => (
                  <label key={advancedFieldLabel} className="flex min-w-0 flex-col gap-1 text-[12.5px] font-medium">
                    <span>
                      {advancedFieldLabel} <span className="font-normal text-papeliz-ink-muted">{advancedFieldUnit}</span>
                    </span>
                    <input
                      inputMode="numeric"
                      aria-invalid={!isAdvancedFieldValid}
                      placeholder={advancedFieldPlaceholder}
                      value={typedAdvancedText}
                      onChange={(changeEvent) => setTypedAdvancedText(changeEvent.target.value)}
                      className={joinPapelizClassNames(
                        'h-9 w-full rounded-full border bg-papeliz-surface px-3.5 text-[13px] text-papeliz-ink tabular-nums',
                        isAdvancedFieldValid ? 'border-papeliz-line-strong' : 'border-papeliz-diff-removed-ink',
                      )}
                    />
                  </label>
                ))}
              </div>
              <p
                role={isAdvancedTypingValid ? undefined : 'alert'}
                className={isAdvancedTypingValid ? papelizSubscriptionFieldHelpClassName : 'mt-1.5 text-[12.5px] leading-snug text-papeliz-diff-removed-ink'}
              >
                {isAdvancedTypingValid ? 'Only for this subscription. Empty boxes keep the defaults.' : 'Use whole numbers of at least 1.'}
              </p>
            </div>
          </div>
        )}
      </div>

      <div className={`flex flex-none flex-wrap items-center gap-2 border-t border-papeliz-line py-3.5 ${papelizSubscriptionDialogSidesClassName}`}>
        {providerEditorKind === 'edit' && (
          <PapelizPillButton pillButtonVariant="gray" className="text-papeliz-diff-removed-ink" onClick={() => setIsRemovalQuestionOpen(true)}>
            Remove Provider
          </PapelizPillButton>
        )}
        <PapelizPillButton pillButtonVariant="dialog-cancel" className="ml-auto min-w-28" onClick={closeWithoutSaving}>
          Cancel
        </PapelizPillButton>
        <PapelizPillButton
          pillButtonVariant="dialog-confirm"
          className="min-w-28"
          disabled={providerSaveProblem !== null}
          title={providerSaveProblem ?? undefined}
          onClick={saveSubscriptionProviderSettings}
        >
          {providerEditorKind === 'add' ? 'Add Provider' : 'Save'}
        </PapelizPillButton>
      </div>

      {isRemovalQuestionOpen && (
        // Esc cancels only the question, and the modal under it stays open.
        <div
          onKeyDown={(keyboardEvent) => {
            if (keyboardEvent.key !== 'Escape') return
            keyboardEvent.preventDefault()
            setIsRemovalQuestionOpen(false)
          }}
        >
          <PapelizConfirmDialog
            confirmDialogTitle={`Remove ${subscriptionProviderName}?`}
            confirmDialogBody={
              <p>
                The assistant stops offering it, and its Advanced settings are erased from Papeliz. {subscriptionProviderName} itself, its sign-in and its own copy of
                your chats stay on this computer. Your chats, notes and Usage in Papeliz stay as they are.
              </p>
            }
            confirmButtonLabel="Remove Provider"
            isConfirmActionDangerous
            onCancel={() => setIsRemovalQuestionOpen(false)}
            onConfirm={() => {
              setIsRemovalQuestionOpen(false)
              void forgetAssistantProviderSettings(papelizAssistantProviderId)
              onProviderDialogClose()
            }}
          />
        </div>
      )}
    </>
  )
}
