import type {
  PapelizDesktopFileSystem,
  PapelizDesktopFileSystemEntry,
  PapelizDesktopFolderPickAnswer,
  PapelizDesktopNewerLeftoverSavingFile,
  PapelizDesktopOperatingSystem,
  PapelizDesktopOtherLeftoverSavingFile,
  PapelizDesktopPlatformLoadResult,
  PapelizDesktopSingleFilePickAnswer,
  PapelizDesktopVaultFolderState,
} from '../src/modules/desktop/papeliz-desktop-platform-contract'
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

// What a test sets before the page loads for a folder vault on a disk kept in memory: the folder Open Vault picks,
// its files by absolute path (Windows' "\\" between folders), and what the native finder of saving files a stop
// left would answer. The stand-in keeps every change here, for the test to read, and the device log's text too.
interface PapelizBrowserTestDesktopFolders {
  desktopFolderPathPicked: string
  desktopFileTextsByPath: Record<string, string>
  // When each seeded file last changed (milliseconds since 1970); a file left out, and any file written, takes now.
  desktopFileChangedAtsByPath?: Record<string, number>
  desktopFolderPaths?: string[]
  // The finder gives each one with its file's time and length as the disk holds them when the vault opens.
  newerLeftoverSavingFiles?: Omit<PapelizDesktopNewerLeftoverSavingFile, 'vaultFileModifiedAt' | 'vaultFileByteCount'>[]
  otherLeftoverSavingFiles?: PapelizDesktopOtherLeftoverSavingFile[]
  deviceLogText?: string
  // The folder window's answers, used up in order; once none are left it picks `desktopFolderPathPicked`.
  desktopFolderPickAnswers?: PapelizDesktopFolderPickAnswer[]
  // Written by the stand-in: each folder window asked for, with its title and starting folder.
  desktopFolderPickRequests?: { desktopFolderPickerTitle: string; desktopFolderPickerStartingFolderPath: string | null }[]
  // Each recent vault folder's state, by path; a folder left out is remembered.
  desktopVaultFolderStatesByPath?: Record<string, PapelizDesktopVaultFolderState>
  // The file window's answers for Open File, used up in order; once none are left it cancels.
  desktopSingleFilePickAnswers?: PapelizDesktopSingleFilePickAnswer[]
  // The file Windows opened this window for (Open with), taken once by the page.
  desktopWindowOpenedSingleFilePath?: string | null
  // The system the stand-in says it runs on (Windows when left out), which names Show in Explorer.
  desktopOperatingSystem?: PapelizDesktopOperatingSystem
  // Written by the stand-in: each path Show in Explorer asked the file manager to show.
  desktopEntryPathsRevealed?: string[]
}

// What a test sets before the page loads for the new-version check, in the desktop and the phone test builds: the version
// the copy runs, and the release version file its native side reads (null: the read fails). Left unset, every read of
// a release version file fails, so no test reaches GitHub. The stand-in writes back each address read and each link
// the copy opened in the system browser.
export interface PapelizBrowserTestReleaseVersionFile {
  runningAppSemverVersion?: string
  releaseVersionFileText?: string | null
  releaseVersionFileAddressesRead?: string[]
  systemBrowserLinksOpened?: string[]
}

declare global {
  interface Window {
    papelizBrowserTestDesktopSubscriptions?: PapelizBrowserTestDesktopSubscriptions
    papelizBrowserTestDesktopFolders?: PapelizBrowserTestDesktopFolders
    papelizBrowserTestReleaseVersionFile?: PapelizBrowserTestReleaseVersionFile
  }
}

const papelizReleaseVersionFileAddressStart = 'https://github.com/Papeliz/Papeliz-App/releases/'

// The native side's fetch in a test build: a release version file comes from the test's stand-in, and anything else
// from the browser, as the providers' tests expect.
export const fetchFromBrowserTestNativeSide: typeof fetch = async (fetchedResource, fetchInit) => {
  const fetchedAddress = fetchedResource instanceof Request ? fetchedResource.url : String(fetchedResource)
  if (!fetchedAddress.startsWith(papelizReleaseVersionFileAddressStart)) return fetch(fetchedResource, fetchInit)
  const browserTestReleaseVersionFile = window.papelizBrowserTestReleaseVersionFile
  if (browserTestReleaseVersionFile === undefined) throw new TypeError('No release version file in this test.')
  browserTestReleaseVersionFile.releaseVersionFileAddressesRead ??= []
  browserTestReleaseVersionFile.releaseVersionFileAddressesRead.push(fetchedAddress)
  const releaseVersionFileText = browserTestReleaseVersionFile.releaseVersionFileText
  if (releaseVersionFileText === undefined || releaseVersionFileText === null) throw new TypeError('The release version file could not be read.')
  return new Response(releaseVersionFileText, { status: 200, headers: { 'content-type': 'application/json' } })
}

export function readBrowserTestRunningAppSemverVersion(): string {
  return window.papelizBrowserTestReleaseVersionFile?.runningAppSemverVersion ?? '0.0.0-browser-test'
}

export async function openLinkInBrowserTestSystemBrowser(externalLinkUrl: string): Promise<void> {
  const browserTestReleaseVersionFile = window.papelizBrowserTestReleaseVersionFile
  if (browserTestReleaseVersionFile === undefined) return
  browserTestReleaseVersionFile.systemBrowserLinksOpened ??= []
  browserTestReleaseVersionFile.systemBrowserLinksOpened.push(externalLinkUrl)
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

// A disk kept in memory, for a test that seeded `window.papelizBrowserTestDesktopFolders`: files hold text, a
// folder is there when it was seeded or made, or holds a file; a whole-file write replaces the file at once.
function createBrowserTestDesktopFileSystemInMemory(browserTestDesktopFolders: PapelizBrowserTestDesktopFolders): PapelizDesktopFileSystem {
  const desktopPathSeparator = String.fromCharCode(92)
  const desktopFileTextsByPath = browserTestDesktopFolders.desktopFileTextsByPath
  const desktopFileChangedAtsByPath = new Map<string, number>(Object.entries(browserTestDesktopFolders.desktopFileChangedAtsByPath ?? {}))
  browserTestDesktopFolders.desktopFolderPaths ??= []
  const desktopFolderPaths = browserTestDesktopFolders.desktopFolderPaths
  const readParentFolderPath = (desktopEntryPath: string) => desktopEntryPath.slice(0, desktopEntryPath.lastIndexOf(desktopPathSeparator))
  const isDesktopFolderThere = (desktopFolderPath: string) =>
    desktopFolderPaths.includes(desktopFolderPath) ||
    Object.keys(desktopFileTextsByPath).some((desktopFilePath) => desktopFilePath.startsWith(`${desktopFolderPath}${desktopPathSeparator}`))
  const failDesktopFileCall = (failureWords: string, desktopFileSystemFailureKind: string): never => {
    throw Object.assign(new Error(failureWords), { desktopFileSystemFailureKind })
  }
  const readDesktopFileTextOrFail = (desktopFilePath: string): string => desktopFileTextsByPath[desktopFilePath] ?? failDesktopFileCall(`Not found: ${desktopFilePath}`, 'not-found')
  const writeDesktopFileWhole = (desktopFilePath: string, desktopFileText: string) => {
    if (!isDesktopFolderThere(readParentFolderPath(desktopFilePath))) failDesktopFileCall(`No folder for ${desktopFilePath}`, 'not-found')
    desktopFileTextsByPath[desktopFilePath] = desktopFileText
    desktopFileChangedAtsByPath.set(desktopFilePath, Date.now())
  }
  return {
    listDesktopFolderEntries: async (desktopFolderPath) => {
      if (!isDesktopFolderThere(desktopFolderPath)) failDesktopFileCall(`Not found: ${desktopFolderPath}`, 'not-found')
      const desktopEntriesByName = new Map<string, PapelizDesktopFileSystemEntry>()
      for (const desktopEntryPath of [...desktopFolderPaths, ...Object.keys(desktopFileTextsByPath)]) {
        if (!desktopEntryPath.startsWith(`${desktopFolderPath}${desktopPathSeparator}`)) continue
        const [desktopEntryName, ...deeperNames] = desktopEntryPath.slice(desktopFolderPath.length + 1).split(desktopPathSeparator)
        const isDesktopEntryFolder = deeperNames.length > 0 || desktopFolderPaths.includes(desktopEntryPath)
        desktopEntriesByName.set(desktopEntryName!, { desktopEntryName: desktopEntryName!, isDesktopEntryFolder, desktopFileByteCount: null, desktopEntryModifiedAt: null })
      }
      return [...desktopEntriesByName.values()]
    },
    readDesktopEntry: async (desktopEntryPath) => {
      const desktopEntryName = desktopEntryPath.slice(desktopEntryPath.lastIndexOf(desktopPathSeparator) + 1)
      const desktopFileText = desktopFileTextsByPath[desktopEntryPath]
      if (desktopFileText !== undefined) {
        return {
          desktopEntryName,
          isDesktopEntryFolder: false,
          desktopFileByteCount: new TextEncoder().encode(desktopFileText).length,
          desktopEntryModifiedAt: desktopFileChangedAtsByPath.get(desktopEntryPath) ?? 0,
        }
      }
      return isDesktopFolderThere(desktopEntryPath) ? { desktopEntryName, isDesktopEntryFolder: true, desktopFileByteCount: null, desktopEntryModifiedAt: null } : null
    },
    readDesktopFileText: async (desktopFilePath) => readDesktopFileTextOrFail(desktopFilePath),
    readDesktopFileBytes: async (desktopFilePath) => new TextEncoder().encode(readDesktopFileTextOrFail(desktopFilePath)),
    writeDesktopFileText: async (desktopFilePath, desktopFileText) => writeDesktopFileWhole(desktopFilePath, desktopFileText),
    writeDesktopFileBytes: async (desktopFilePath, desktopFileBytes) => writeDesktopFileWhole(desktopFilePath, new TextDecoder().decode(desktopFileBytes)),
    makeDesktopFolder: async (desktopFolderPath) => {
      if (!desktopFolderPaths.includes(desktopFolderPath)) desktopFolderPaths.push(desktopFolderPath)
    },
    // A rename keeps each file's last change, as the desktop's does.
    renameDesktopEntry: async (fromDesktopEntryPath, toDesktopEntryPath) => {
      if (desktopFileTextsByPath[toDesktopEntryPath] !== undefined || isDesktopFolderThere(toDesktopEntryPath)) failDesktopFileCall(`Taken: ${toDesktopEntryPath}`, 'name-taken')
      for (const desktopFilePath of Object.keys(desktopFileTextsByPath)) {
        if (desktopFilePath !== fromDesktopEntryPath && !desktopFilePath.startsWith(`${fromDesktopEntryPath}${desktopPathSeparator}`)) continue
        const renamedDesktopFilePath = `${toDesktopEntryPath}${desktopFilePath.slice(fromDesktopEntryPath.length)}`
        desktopFileTextsByPath[renamedDesktopFilePath] = desktopFileTextsByPath[desktopFilePath]!
        delete desktopFileTextsByPath[desktopFilePath]
        const desktopFileChangedAt = desktopFileChangedAtsByPath.get(desktopFilePath)
        if (desktopFileChangedAt !== undefined) desktopFileChangedAtsByPath.set(renamedDesktopFilePath, desktopFileChangedAt)
        desktopFileChangedAtsByPath.delete(desktopFilePath)
      }
    },
    copyDesktopEntry: async (fromDesktopEntryPath, toDesktopEntryPath) => {
      if (desktopFileTextsByPath[toDesktopEntryPath] !== undefined) failDesktopFileCall(`Taken: ${toDesktopEntryPath}`, 'name-taken')
      desktopFileTextsByPath[toDesktopEntryPath] = readDesktopFileTextOrFail(fromDesktopEntryPath)
      desktopFileChangedAtsByPath.set(toDesktopEntryPath, Date.now())
    },
    removeDesktopEntry: async (desktopEntryPath) => {
      delete desktopFileTextsByPath[desktopEntryPath]
    },
    joinDesktopPath: (desktopFolderPath, ...desktopPathNames) => [desktopFolderPath, ...desktopPathNames].join(desktopPathSeparator),
  }
}

export async function loadPapelizDesktopPlatform(): Promise<PapelizDesktopPlatformLoadResult> {
  const browserTestDesktopFolders = window.papelizBrowserTestDesktopFolders
  const createdBrowserTestDesktopFileSystem = browserTestDesktopFolders === undefined ? null : createBrowserTestDesktopFileSystemInMemory(browserTestDesktopFolders)
  return {
    papelizDesktopPlatformAvailability: 'in-the-desktop-app',
    papelizDesktopPlatform: {
      desktopAppVersion: '0.0.0-browser-test',
      desktopAppSemverVersion: readBrowserTestRunningAppSemverVersion(),
      desktopAppDistribution: 'microsoft-store',
      desktopOperatingSystem: browserTestDesktopFolders?.desktopOperatingSystem ?? 'windows',
      desktopFileSystem: createdBrowserTestDesktopFileSystem ?? browserTestDesktopFileSystem,
      pickDesktopFolder: async (desktopFolderPickerTitle, desktopFolderPickerStartingFolderPath) => {
        if (browserTestDesktopFolders === undefined) return { desktopFolderPickAnswer: 'cancelled' }
        browserTestDesktopFolders.desktopFolderPickRequests ??= []
        browserTestDesktopFolders.desktopFolderPickRequests.push({ desktopFolderPickerTitle, desktopFolderPickerStartingFolderPath: desktopFolderPickerStartingFolderPath ?? null })
        return (
          browserTestDesktopFolders.desktopFolderPickAnswers?.shift() ?? { desktopFolderPickAnswer: 'picked', pickedDesktopFolderPath: browserTestDesktopFolders.desktopFolderPathPicked }
        )
      },
      readDesktopVaultFolderStates: async (desktopVaultFolderPaths) =>
        desktopVaultFolderPaths.map((desktopVaultFolderPath) => browserTestDesktopFolders?.desktopVaultFolderStatesByPath?.[desktopVaultFolderPath] ?? 'remembered'),
      pickDesktopSingleFile: async () => browserTestDesktopFolders?.desktopSingleFilePickAnswers?.shift() ?? { desktopSingleFilePickAnswer: 'cancelled' },
      takeDesktopWindowOpenedSingleFilePath: async () => {
        const windowOpenedSingleFilePath = browserTestDesktopFolders?.desktopWindowOpenedSingleFilePath ?? null
        if (browserTestDesktopFolders !== undefined) browserTestDesktopFolders.desktopWindowOpenedSingleFilePath = null
        return windowOpenedSingleFilePath
      },
      readDesktopNewVaultDefaultParentFolderPath: async () => null,
      rememberDesktopVaultFolderPath: async () => undefined,
      forgetDesktopVaultFolderPath: async () => undefined,
      rememberDesktopVaultEncryptionKey: async () => undefined,
      readRememberedDesktopVaultEncryptionKey: async () => null,
      forgetRememberedDesktopVaultEncryptionKey: async () => undefined,
      pickDesktopSaveFilePath: async () => null,
      openLinkInSystemBrowser: openLinkInBrowserTestSystemBrowser,
      revealDesktopEntryInFileManager: async (desktopEntryPath) => {
        if (browserTestDesktopFolders === undefined) return
        browserTestDesktopFolders.desktopEntryPathsRevealed ??= []
        browserTestDesktopFolders.desktopEntryPathsRevealed.push(desktopEntryPath)
      },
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
      fetchFromDesktopNativeSide: fetchFromBrowserTestNativeSide,
      // A Sync sign-in's return to the app: a listener that starts on a made-up port and hears nothing, so a sign-in waits
      // as it would for the system browser.
      startDesktopSyncSignInReturnListener: async () => 49152,
      stopDesktopSyncSignInReturnListener: async () => undefined,
      subscribeToDesktopSyncSignInReturn: () => () => undefined,
      // A seeded test's device log and saving files a stop left (see PapelizBrowserTestDesktopFolders).
      ...(browserTestDesktopFolders === undefined
        ? {}
        : {
            appendDesktopDeviceLogLine: async (deviceLogKind: string, deviceLogWords: string) => {
              browserTestDesktopFolders.deviceLogText = `${browserTestDesktopFolders.deviceLogText ?? ''}${new Date().toISOString()} ${deviceLogKind} ${deviceLogWords}\n`
            },
            readDesktopDeviceLogText: async () => browserTestDesktopFolders.deviceLogText ?? '',
            findDesktopVaultLeftoverSavingFiles: async (desktopVaultFolderPath: string) => {
              const desktopPathSeparator = String.fromCharCode(92)
              const isSavingFileOfVaultThere = (leftoverSavingFilePath: string) =>
                leftoverSavingFilePath.startsWith(`${desktopVaultFolderPath}${desktopPathSeparator}`) &&
                browserTestDesktopFolders.desktopFileTextsByPath[leftoverSavingFilePath] !== undefined
              const browserTestDesktopFileSystem = createdBrowserTestDesktopFileSystem!
              const newerLeftoverSavingFiles: PapelizDesktopNewerLeftoverSavingFile[] = []
              for (const newerLeftoverSeed of browserTestDesktopFolders.newerLeftoverSavingFiles ?? []) {
                if (!isSavingFileOfVaultThere(newerLeftoverSeed.leftoverSavingFilePath)) continue
                const vaultFileEntry = await browserTestDesktopFileSystem.readDesktopEntry(
                  [desktopVaultFolderPath, ...newerLeftoverSeed.vaultFileRelativePath.split('/')].join(desktopPathSeparator),
                )
                newerLeftoverSavingFiles.push({
                  ...newerLeftoverSeed,
                  vaultFileModifiedAt: vaultFileEntry?.desktopEntryModifiedAt ?? 0,
                  vaultFileByteCount: vaultFileEntry?.desktopFileByteCount ?? 0,
                })
              }
              return {
                newerLeftoverSavingFiles,
                otherLeftoverSavingFiles: (browserTestDesktopFolders.otherLeftoverSavingFiles ?? []).filter((otherLeftoverSavingFile) =>
                  isSavingFileOfVaultThere(otherLeftoverSavingFile.leftoverSavingFilePath),
                ),
              }
            },
          }),
      desktopSubscriptions: browserTestDesktopSubscriptions,
    },
  }
}
