import { create } from 'zustand'
import { loadPapelizDesktopPlatformOnce, usePapelizDesktopPlatformStore } from '../desktop/papeliz-desktop-platform-store'
import type {
  PapelizDesktopSubscriptions,
  PapelizSubscriptionCheckName,
  PapelizSubscriptionProgramId,
  PapelizSubscriptionProgramSettings,
  PapelizSubscriptionProgramStatus,
} from '../desktop/papeliz-desktop-subscriptions-contract'
import { usePapelizAssistantPanelUiStore } from './papeliz-assistant-panel-ui-store'

// What Settings knows about one subscription program: its status from the last check, and whether a
// check is running now. A failed read keeps the status from before it.
export interface PapelizSubscriptionProgramStatusEntry {
  isSubscriptionStatusReading: boolean
  subscriptionProgramStatus: PapelizSubscriptionProgramStatus | null
  // Why the last check gave no status at all, or null.
  subscriptionStatusReadFailureText: string | null
}

// A failed answer's Open Checks: Settings › AI Provider opens that program's settings with Checks open
// and the named check marked.
export interface PapelizSubscriptionChecksOpenRequest {
  subscriptionProgramId: PapelizSubscriptionProgramId
  highlightedSubscriptionCheckName: PapelizSubscriptionCheckName | null
}

interface PapelizAssistantSubscriptionStatusState {
  subscriptionProgramStatusByProgramId: Partial<Record<PapelizSubscriptionProgramId, PapelizSubscriptionProgramStatusEntry>>
  subscriptionChecksOpenRequest: PapelizSubscriptionChecksOpenRequest | null
}

export const usePapelizAssistantSubscriptionStatusStore = create<PapelizAssistantSubscriptionStatusState>()(() => ({
  subscriptionProgramStatusByProgramId: {},
  subscriptionChecksOpenRequest: null,
}))

const papelizSubscriptionStatusUnreachableText = 'Subscriptions run only in the desktop app.'

// The native side's subscriptions, once the desktop app has loaded it; null in the web app.
async function loadPapelizDesktopSubscriptions(): Promise<PapelizDesktopSubscriptions | null> {
  const papelizDesktopPlatform = usePapelizDesktopPlatformStore.getState().papelizDesktopPlatform ?? (await loadPapelizDesktopPlatformOnce())
  return papelizDesktopPlatform?.desktopSubscriptions ?? null
}

// Each program's newest check, so an older one that answers late never replaces it.
const latestSubscriptionStatusReadNumberByProgramId = new Map<PapelizSubscriptionProgramId, number>()

function updatePapelizSubscriptionProgramStatusEntry(
  subscriptionProgramId: PapelizSubscriptionProgramId,
  subscriptionProgramStatusEntryChanges: Partial<PapelizSubscriptionProgramStatusEntry>,
) {
  usePapelizAssistantSubscriptionStatusStore.setState((subscriptionStatusState) => {
    const currentStatusEntry = subscriptionStatusState.subscriptionProgramStatusByProgramId[subscriptionProgramId] ?? {
      isSubscriptionStatusReading: false,
      subscriptionProgramStatus: null,
      subscriptionStatusReadFailureText: null,
    }
    return {
      subscriptionProgramStatusByProgramId: {
        ...subscriptionStatusState.subscriptionProgramStatusByProgramId,
        [subscriptionProgramId]: { ...currentStatusEntry, ...subscriptionProgramStatusEntryChanges },
      },
    }
  })
}

// Runs a program's checks with the settings given (saved, or still being edited) and keeps the result.
export async function readPapelizSubscriptionProgramStatus(
  subscriptionProgramId: PapelizSubscriptionProgramId,
  subscriptionProgramSettings: PapelizSubscriptionProgramSettings,
): Promise<void> {
  const subscriptionStatusReadNumber = (latestSubscriptionStatusReadNumberByProgramId.get(subscriptionProgramId) ?? 0) + 1
  latestSubscriptionStatusReadNumberByProgramId.set(subscriptionProgramId, subscriptionStatusReadNumber)
  const isLatestSubscriptionStatusRead = () => latestSubscriptionStatusReadNumberByProgramId.get(subscriptionProgramId) === subscriptionStatusReadNumber
  updatePapelizSubscriptionProgramStatusEntry(subscriptionProgramId, { isSubscriptionStatusReading: true })
  try {
    const papelizDesktopSubscriptions = await loadPapelizDesktopSubscriptions()
    if (papelizDesktopSubscriptions === null) throw new Error(papelizSubscriptionStatusUnreachableText)
    const subscriptionProgramStatus = await papelizDesktopSubscriptions.readSubscriptionProgramStatus(subscriptionProgramId, subscriptionProgramSettings)
    if (!isLatestSubscriptionStatusRead()) return
    updatePapelizSubscriptionProgramStatusEntry(subscriptionProgramId, { isSubscriptionStatusReading: false, subscriptionProgramStatus, subscriptionStatusReadFailureText: null })
  } catch (subscriptionStatusReadError) {
    if (!isLatestSubscriptionStatusRead()) return
    updatePapelizSubscriptionProgramStatusEntry(subscriptionProgramId, {
      isSubscriptionStatusReading: false,
      subscriptionStatusReadFailureText: subscriptionStatusReadError instanceof Error ? subscriptionStatusReadError.message : 'The checks didn’t answer.',
    })
  }
}

// Saved Providers' rows: each program is checked once while the app runs, the first time the page
// shows it. Its gear, Check Again and Run Checks check it again.
export function readPapelizSubscriptionProgramStatusOnce(
  subscriptionProgramId: PapelizSubscriptionProgramId,
  subscriptionProgramSettings: PapelizSubscriptionProgramSettings,
): void {
  if (latestSubscriptionStatusReadNumberByProgramId.has(subscriptionProgramId)) return
  void readPapelizSubscriptionProgramStatus(subscriptionProgramId, subscriptionProgramSettings)
}

// The system's own file dialog, on the native side, for a program installed somewhere else. Null when
// the person cancels, or outside the desktop app.
export async function choosePapelizSubscriptionProgramFilePath(subscriptionProgramId: PapelizSubscriptionProgramId): Promise<string | null> {
  const papelizDesktopSubscriptions = await loadPapelizDesktopSubscriptions()
  return papelizDesktopSubscriptions === null ? null : papelizDesktopSubscriptions.chooseSubscriptionProgramFilePath(subscriptionProgramId)
}

// The system's own folder dialog, on the native side, for a program's profile folder. The native side
// keeps the pick for that program and accepts no other folder, so a path the page names itself never
// becomes the program's settings folder. The path to show, or null when the person cancels, or outside
// the desktop app.
export async function choosePapelizSubscriptionProfileFolderPath(subscriptionProgramId: PapelizSubscriptionProgramId): Promise<string | null> {
  const papelizDesktopSubscriptions = await loadPapelizDesktopSubscriptions()
  return papelizDesktopSubscriptions === null ? null : papelizDesktopSubscriptions.chooseSubscriptionProfileFolderPath(subscriptionProgramId)
}

// Called from a failed answer's Open Checks: opens Settings on AI Provider, and the page opens that
// program's settings with Checks open.
export function requestPapelizSubscriptionChecksOpen(
  subscriptionProgramId: PapelizSubscriptionProgramId,
  highlightedSubscriptionCheckName: PapelizSubscriptionCheckName | null,
): void {
  usePapelizAssistantSubscriptionStatusStore.setState({ subscriptionChecksOpenRequest: { subscriptionProgramId, highlightedSubscriptionCheckName } })
  usePapelizAssistantPanelUiStore.getState().requestAssistantProviderSettingsPage()
}

export function clearPapelizSubscriptionChecksOpenRequest(): void {
  usePapelizAssistantSubscriptionStatusStore.setState({ subscriptionChecksOpenRequest: null })
}
