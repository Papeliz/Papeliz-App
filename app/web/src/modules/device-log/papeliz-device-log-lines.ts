// The lines of Papeliz's log on this device: a time, a kind and a few words, one line each. A file is
// named by its vault and its path in the vault. Never in a line: note text, keys, tokens, grants, email
// addresses or account IDs; the words are scrubbed of anything shaped like one before they're kept. The
// log stays on the device: on desktop a file in the app's local data folder (written by
// app/desktop/src/papeliz_desktop_device_log.rs), in a browser this browser's storage
// (papeliz-device-log-browser-store.ts). Both are capped at 1 MB, with one older part kept.

export const papelizDeviceLogByteCap = 1024 * 1024
// A line's words are cut here.
const papelizDeviceLogWordsLongestCharacterCount = 600

export type PapelizDeviceLogKind =
  // Papeliz didn't stop cleanly last time, and why when the system says.
  | 'unclean-stop'
  // Sync held a file that looked damaged or emptied, instead of uploading it.
  | 'sync-file-held'
  // The person brought back the synced version of a held file, or kept the file as it is; or the hold
  // ended otherwise (changed again, or settled by another device).
  | 'sync-file-restored'
  | 'sync-file-kept'
  | 'sync-file-let-go'
  // A save Papeliz couldn't make.
  | 'save-failed'
  // A save a stop cut off left newer typing beside its note: the person used it, or set it aside. Either way the
  // saving file went to the vault's trash.
  | 'leftover-save-used'
  | 'leftover-save-set-aside'
  // A saving file a stop left that wasn't offered, or whose offer ended, moved to the vault's trash, with why: the
  // same as its note, older, holding no typing or bytes that aren't text, matching no file or two, unreadable, for
  // a file that isn't a listed note, or its note changed outside Papeliz since.
  | 'leftover-save-moved-to-trash'
  // A saving file a stop left that stays where it is for now, with why: it or its note can't be read, or it couldn't
  // move to the trash. The next opening of the vault judges it again.
  | 'leftover-save-left-in-place'
  // Something Sync didn't expect (the engine's own problem report).
  | 'sync-problem'

// Anything in the words shaped like something private, replaced before the line is kept.
const papelizDeviceLogScrubRules: readonly { scrubbedPattern: RegExp; scrubbedReplacement: string }[] = [
  // A home folder inside an absolute path, as a raw error may carry it: it would name the account.
  { scrubbedPattern: /\b[A-Za-z]:[\\/]+Users[\\/]+[^\\/\s"'”]+/gi, scrubbedReplacement: '<home>' },
  { scrubbedPattern: /(^|[\s"'“(])\/(?:Users|home)\/[^/\s"'”]+/g, scrubbedReplacement: '$1<home>' },
  // Email addresses.
  { scrubbedPattern: /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, scrubbedReplacement: '[email]' },
  // A link keeps its address but not its query or fragment, where tokens and grants travel.
  { scrubbedPattern: /\b((?:https?|wss?):\/\/[^\s?#]+)[?#]\S*/gi, scrubbedReplacement: '$1?[…]' },
  // An authorization header's value.
  { scrubbedPattern: /\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]+/gi, scrubbedReplacement: '$1 [hidden]' },
  // A signed token (three base64url parts, the first a JSON header).
  { scrubbedPattern: /\beyJ[A-Za-z0-9_-]*\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*/g, scrubbedReplacement: '[hidden]' },
  // An API key's usual shape ("sk-…", "pk_…").
  { scrubbedPattern: /\b(?:sk|pk|rk|ak)[-_][A-Za-z0-9_-]{8,}/g, scrubbedReplacement: '[hidden]' },
  // Sync's own IDs (accounts, devices, vaults, uploads), and any UUID.
  { scrubbedPattern: /\bpz[a-z]+_[A-Za-z0-9_-]+/g, scrubbedReplacement: '[id]' },
  { scrubbedPattern: /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, scrubbedReplacement: '[id]' },
  // A long run of letters and digits together: a key, a grant or a hash.
  { scrubbedPattern: /\b(?=[A-Za-z0-9_-]*\d)(?=[A-Za-z0-9_-]*[A-Za-z])[A-Za-z0-9_-]{32,}\b/g, scrubbedReplacement: '[hidden]' },
]

// Line breaks, tabs and other control characters become spaces, so a line stays one line.
function flattenPapelizDeviceLogWordsToOneLine(deviceLogWords: string): string {
  return [...deviceLogWords].map((wordsCharacter) => (wordsCharacter.charCodeAt(0) < 32 || wordsCharacter.charCodeAt(0) === 127 ? ' ' : wordsCharacter)).join('')
}

export function scrubPapelizDeviceLogWords(deviceLogWords: string): string {
  let scrubbedDeviceLogWords = flattenPapelizDeviceLogWordsToOneLine(deviceLogWords)
  for (const { scrubbedPattern, scrubbedReplacement } of papelizDeviceLogScrubRules) {
    scrubbedDeviceLogWords = scrubbedDeviceLogWords.replace(scrubbedPattern, scrubbedReplacement)
  }
  return [...scrubbedDeviceLogWords.trim()].slice(0, papelizDeviceLogWordsLongestCharacterCount).join('')
}

// "2026-11-25T04:31:02.123Z save-failed Vault “Garden”, notes/Plan.md: Disk Full", ending in a newline.
export function formatPapelizDeviceLogLine(deviceLogKind: PapelizDeviceLogKind, scrubbedDeviceLogWords: string, deviceLogLineAt: number): string {
  return `${new Date(deviceLogLineAt).toISOString()} ${deviceLogKind} ${scrubbedDeviceLogWords}\n`
}

// A file as a line names it: its vault's name and its path in the vault.
export function describePapelizVaultFileForDeviceLog(vaultDisplayName: string, vaultFileRelativePath: string): string {
  return `Vault “${vaultDisplayName}”, ${vaultFileRelativePath}`
}

// The log as kept in a browser: the current part and the one older part.
export interface PapelizDeviceLogParts {
  currentDeviceLogText: string
  olderDeviceLogText: string
}

const papelizDeviceLogTextEncoder = new TextEncoder()

// Adds a line; when it would take the current part past the cap, the current part becomes the older one
// (the one before it is dropped) and a new part starts with the line.
export function appendPapelizDeviceLogLineToParts(deviceLogParts: PapelizDeviceLogParts, deviceLogLine: string, deviceLogByteCap = papelizDeviceLogByteCap): PapelizDeviceLogParts {
  const currentDeviceLogByteCount = papelizDeviceLogTextEncoder.encode(deviceLogParts.currentDeviceLogText).length
  const deviceLogLineByteCount = papelizDeviceLogTextEncoder.encode(deviceLogLine).length
  if (currentDeviceLogByteCount > 0 && currentDeviceLogByteCount + deviceLogLineByteCount > deviceLogByteCap) {
    return { currentDeviceLogText: deviceLogLine, olderDeviceLogText: deviceLogParts.currentDeviceLogText }
  }
  return { currentDeviceLogText: deviceLogParts.currentDeviceLogText + deviceLogLine, olderDeviceLogText: deviceLogParts.olderDeviceLogText }
}
