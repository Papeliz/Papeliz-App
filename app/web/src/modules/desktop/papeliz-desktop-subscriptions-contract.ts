// Subscriptions in Papeliz for Windows: the assistant through the person's own AI program (Codex, Muse
// Code, Grok Build, OpenCode), installed and signed in there by the person. The desktop app's native
// side starts the program, sends each message and streams the answer back. The names match the Rust
// side (app/desktop/src/papeliz_desktop_subscription_driver_contract.rs) in camelCase.
//
// The web app and the mobile app have none of this: `desktopSubscriptions` is only on the desktop
// platform, and the stand-in platform has no desktop at all.

// The known programs. The native side refuses any other.
export type PapelizSubscriptionProgramId = 'codex' | 'muse' | 'grok' | 'opencode'

// The known programs in the order Settings lists them.
export const papelizSubscriptionProgramIdsInOrder: readonly PapelizSubscriptionProgramId[] = ['codex', 'muse', 'grok', 'opencode']

// One note tool the program may call: the same shape as a PapelizChatToolDefinition, so the existing
// papelizAssistantVaultToolDefinitions pass as they are. Kept here, apart from the assistant's client,
// so the desktop app's own build reads this file alone.
export interface PapelizSubscriptionNoteToolDefinition {
  type: 'function'
  function: { name: string; description: string; parameters: Record<string, unknown> }
}

// Every control is a named check, so a failure names its program and its check.
// - find-program: the program is on the PATH, or at the location picked with Choose Location.
// - version: its version is inside the tested range.
// - sign-in: the program's own sign-in status says someone is signed in.
// - start: the program started in Papeliz's own empty folder and answered.
// - tools-off: the program's own shell, file and web tools are off for the run.
// - turn: the turn ran to its end.
// - usage: the program reported tokens or a plan window.
export type PapelizSubscriptionCheckName = 'find-program' | 'version' | 'sign-in' | 'start' | 'tools-off' | 'turn' | 'usage'

// The order the Checks view lists them in.
export const papelizSubscriptionCheckNamesInOrder: readonly PapelizSubscriptionCheckName[] = [
  'find-program',
  'version',
  'sign-in',
  'start',
  'tools-off',
  'turn',
  'usage',
]

export interface PapelizSubscriptionCheckResult {
  subscriptionCheckName: PapelizSubscriptionCheckName
  subscriptionCheckOutcome: 'passed' | 'failed' | 'not-run'
  // What the page shows beside the check; empty when there is nothing to add.
  subscriptionCheckDetail: string
}

// The person's choices behind a subscription's gear (Advanced). Each is null until set.
export interface PapelizSubscriptionProgramSettings {
  // A location picked with Choose Location (chooseSubscriptionProgramFilePath). The native side accepts
  // only a path its own file dialog gave back for this program; any other fails the find-program check.
  chosenProgramFilePath: string | null
  // Optional custom settings folder (for example, a separate work profile), never a token (Codex:
  // CODEX_HOME, Grok Build: GROK_HOME). Papeliz never switches it by itself, and never offers another
  // one when a plan's limit is reached. Null: no profile folder, which always works. Otherwise the
  // native side accepts only the folder its own dialog gave back for this program
  // (chooseSubscriptionProfileFolderPath); any other fails the start check, since the program would
  // load whatever settings that folder holds.
  programProfileFolderPath: string | null
  // The longest the native side waits for any message from the program during a turn.
  answerTimeLimitSeconds: number | null
  // Replaces the context window the program reports. The native side applies it to each token-usage
  // event, so the page uses the event's figure as it comes.
  contextWindowTokenCountOverride: number | null
}

// What the Settings status card and its Checks view show for one program.
export interface PapelizSubscriptionProgramStatus {
  subscriptionProgramId: PapelizSubscriptionProgramId
  // Where the program was found (the PATH or the chosen location), or null when it wasn't.
  foundProgramFilePath: string | null
  // As the program reports it, for example "0.162.1"; null when it couldn't be read.
  programVersion: string | null
  programVersionSupported: boolean
  signInState: 'signed-in' | 'not-signed-in' | 'unknown'
  // The plan's name where the program reports it.
  signedInPlanName: string | null
  // The program's own sign-in command, for the person to copy, for example "codex login".
  signInCommandText: string
  // The program's own update command, for the person to copy. Papeliz never updates a program itself.
  updateCommandText: string
  // Every check, in papelizSubscriptionCheckNamesInOrder. Reading the status runs find-program, version,
  // sign-in, start and, where the program shows it before a turn, tools-off; the others carry the last
  // turn's results since the app started, or not-run.
  subscriptionCheckResults: PapelizSubscriptionCheckResult[]
}

// One turn. The page sends no command line and no program path of its own.
export interface PapelizSubscriptionTurnRequest {
  subscriptionProgramId: PapelizSubscriptionProgramId
  subscriptionProgramSettings: PapelizSubscriptionProgramSettings
  papelizChatSessionId: string
  // The person's new message.
  subscriptionTurnText: string
  // Pictures sent with the message, as `data:image/...;base64,...` URLs.
  subscriptionTurnPictureDataUrls: string[]
  // Papeliz's own instructions for the assistant, added to the program's own prompt.
  papelizAssistantInstructionsText: string
  // The chat so far, as text, since every turn starts a fresh program session. Null on a first message.
  earlierConversationText: string | null
  // A model the person picked; null keeps the program's own choice.
  chosenModelName: string | null
  // The note tools the program may call: the existing papelizAssistantVaultToolDefinitions. The
  // platform passes them to the native side as JSON text (`noteToolDefinitionsJson` there).
  noteToolDefinitions: PapelizSubscriptionNoteToolDefinition[]
}

export type PapelizSubscriptionPlanWindowKind = 'five-hour' | 'weekly' | 'seven-day'

// What streams back during a turn, in order. A turn ends with exactly one turn-finished or turn-failed.
export type PapelizSubscriptionTurnEvent =
  // More of the answer's text.
  | { subscriptionTurnEventKind: 'answer-text-delta'; answerTextDelta: string }
  // The program called one of Papeliz's note tools. Run it (executePapelizAssistantVaultTool) and answer
  // with answerSubscriptionNoteToolCall. IDs are unique across turns.
  | {
      subscriptionTurnEventKind: 'note-tool-call'
      noteToolCallId: string
      noteToolName: string
      // The tool's arguments as JSON text, for example `{"vaultNoteRelativePath":"Garden.md"}`: the
      // `function.arguments` of a PapelizChatToolCall.
      noteToolArgumentsJson: string
    }
  // One model call's tokens. A turn can hold several: add them up for the turn, and the latest input
  // count is how full the context is.
  | {
      subscriptionTurnEventKind: 'token-usage'
      inputTokenCount: number
      outputTokenCount: number
      // The context window, or the person's override of it; null when neither is known.
      contextWindowTokenCount: number | null
    }
  // One of the plan's limit windows, as the program reports it.
  | {
      subscriptionTurnEventKind: 'plan-window'
      planWindowKind: PapelizSubscriptionPlanWindowKind
      planWindowUsedPercent: number
      // When the window resets, in milliseconds since 1970; null when not reported.
      planWindowResetsAt: number | null
    }
  | { subscriptionTurnEventKind: 'turn-finished' }
  // The check that failed, and what happened, in words the page can show.
  | { subscriptionTurnEventKind: 'turn-failed'; subscriptionCheckName: PapelizSubscriptionCheckName; turnFailureDetail: string }

// A turn that has started. Stopping ends the program, and the turn then ends with turn-finished.
export interface PapelizSubscriptionTurnHandle {
  cancelSubscriptionTurn(): void
}

// `desktopSubscriptions` on the desktop platform (papeliz-desktop-platform-contract.ts).
export interface PapelizDesktopSubscriptions {
  // Runs the program's checks now: find-program, version, sign-in, start and, where shown before a turn,
  // tools-off. Never fails: a check that can't run says so in its result.
  readSubscriptionProgramStatus(
    subscriptionProgramId: PapelizSubscriptionProgramId,
    subscriptionProgramSettings: PapelizSubscriptionProgramSettings,
  ): Promise<PapelizSubscriptionProgramStatus>
  // Choose Location: the system's own file dialog, on the native side. The chosen file's path, or null
  // when the person cancels or picks a file that isn't this program.
  chooseSubscriptionProgramFilePath(subscriptionProgramId: PapelizSubscriptionProgramId): Promise<string | null>
  // Choose Profile Folder: the system's own folder dialog, on the native side, which remembers the pick
  // for this program. The chosen folder's path, for the settings and for display, or null when the
  // person cancels.
  chooseSubscriptionProfileFolderPath(subscriptionProgramId: PapelizSubscriptionProgramId): Promise<string | null>
  // Starts one turn. Every outcome arrives as an event, a failure to start included.
  startSubscriptionTurn(
    subscriptionTurnRequest: PapelizSubscriptionTurnRequest,
    onSubscriptionTurnEvent: (subscriptionTurnEvent: PapelizSubscriptionTurnEvent) => void,
  ): PapelizSubscriptionTurnHandle
  // The answer to a note-tool-call event: the tool's result text, and whether it succeeded. Every call
  // gets exactly one answer, or the program waits for it. A write tool may answer at once, saying its
  // proposal waits for the person, or once the person has decided; the native side waits either way.
  answerSubscriptionNoteToolCall(noteToolCallId: string, noteToolOutcomeText: string, noteToolCallSucceeded: boolean): Promise<void>
}
