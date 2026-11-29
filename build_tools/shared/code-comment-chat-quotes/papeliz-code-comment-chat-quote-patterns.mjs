// The patterns of the Papeliz chat quote check. Code, its comments, strings and test names say what
// the code does and why, never who asked for it, when, in what words, or which option was picked,
// and they carry no process labels from the planning behind the code. These patterns find such chat
// quotes and labels in a line of code; papeliz-check-code-comment-chat-quotes.mjs runs them on files
// and on the lines a commit adds, and agent or editor hooks import them to check text before it is
// written. The project's own credits ("by Adam Natad", GitHub ids like AdamNatad/Papeliz) and its
// product words (Sync's sign-in hand-over, Mermaid's packet diagram, CSS's round keyword) match none
// of them. papeliz-code-comment-chat-quote-patterns.test.mjs shows each one at work:
//   node --test build_tools/shared/code-comment-chat-quotes/papeliz-code-comment-chat-quote-patterns.test.mjs
// Node.js only, no packages.

import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'

// Each pattern with what it catches. A quote split over two comment lines is caught on either line:
// the name and date on one, the quoted words on the next.
export const papelizCodeChatQuotePatterns = [
  // An attribution in parentheses: an opening parenthesis and the owner's name, then a comma, a
  // colon, a closing parenthesis or the end of the line.
  { codeChatQuoteKind: 'owner attribution', codeChatQuotePattern: /\(\s*Adam\s*(?:[,;:)]|$)/i },
  // The owner's name with a date close after it, in the same sentence. Full credit names stay exempt.
  { codeChatQuoteKind: 'owner attribution with a date', codeChatQuotePattern: /\bAdam\b(?!\s+Natad\b)[^.;]{0,40}?\b20\d\d-\d\d-\d\d\b/i },
  // A quote introduced by the owner's name and a colon.
  { codeChatQuoteKind: 'owner quote', codeChatQuotePattern: /\bAdam:\s*["“'‘`]/i },
  // A date, then a colon or comma and quoted words: the second line of an attribution whose name
  // ends the line before. A record cited by its upper-case name and date, with its title, is not chat.
  { codeChatQuoteKind: 'dated quote', codeChatQuotePattern: /(?<![A-Z]{3,} )\b20\d\d-\d\d-\d\d\)?\s*[:,]\s*["“'‘]/ },
  // A design option named by a capital letter and a middle dot, as offered in a list of choices.
  { codeChatQuoteKind: 'picked design option', codeChatQuotePattern: /["“][A-H] · \S/ },
  // A pick, a request or a saying told with the owner's name.
  {
    codeChatQuoteKind: 'owner pick or request',
    codeChatQuotePattern: /\bAdam(?:'s|’s)?\s+(?:own\s+)?(?:pick|picks|picked|asks|asked|said|says|wants|wanted|chose|choice|request|requested|words|wording|casing)\b/i,
  },
  // The same told with "his" or "he".
  { codeChatQuoteKind: 'owner pick or words, unnamed', codeChatQuotePattern: /\bhis\s+(?:own\s+)?(?:pick|picks|words|wording|choice|casing|request)\b/i },
  { codeChatQuoteKind: 'owner request, unnamed', codeChatQuotePattern: /\bhe\s+(?:asked|picked|chose|said|wanted|requested)\b/i },
  // The same told with the owner's role in place of the name.
  {
    codeChatQuoteKind: 'owner pick or request, by role',
    codeChatQuotePattern: /\bthe\s+owner(?:'s|’s)?\s+(?:own\s+)?(?:pick|picks|picked|asks|asked|said|says|wants|wanted|chose|choice|request|requested|words|wording)\b/i,
  },
  // A request retold in code: the user's ask, want or words, a thing done because it was requested, or
  // done per a prompt or a request. A rate per request ("once per request") passes, as does a choice
  // the user makes while the app runs.
  {
    codeChatQuoteKind: 'request told in code',
    codeChatQuotePattern:
      /\bthe\s+user\s+(?:asked|requested|wanted|said)\b|\bas\s+(?:you\s+|the\s+user\s+)?requested\b|\bper\s+(?:the|your|this|that)\s+(?:prompt|request|ask)\b|\bat\s+the\s+user(?:'s|’s)\s+request\b/i,
  },

  // Process labels: names from the planning and review behind the code, which mean nothing to a reader
  // of the code. Where one carries a reason, the reason stays and the label goes.

  // A review finding's code: P-severity codes, zero-padded audit IDs, finding codes introduced by a
  // review word, or audit-style labels in parentheses / before a colon (excluding common technical
  // standards like UTF-16, CRC-32, SHA-256).
  {
    codeChatQuoteKind: 'review finding code',
    codeChatQuotePattern:
      /(?<![\w-])P\d{1,2}-\d{1,3}(?![\w-])|(?<![\w-])[A-Z]{2,4}-0\d{1,2}(?![\w-])|\b(?:[Ff]inding|[Aa]udit|[Ii]ssue|[Rr]eview|[Ii]tem)\s+[A-Z]{1,4}-\d{1,3}\b|(?<![\w-])(?!UTF|CRC|SHA|AES|RSA|ISO|RFC|TLS|SSL|DNS|TCP|UDP|CSS|SVG|PNG|JPG|BMP|ICO|PDF|XML|RGB|HSL|API|SDK|CLI|URL|URI|DOM|JSX|TSX|E2E|JWT|JWK|WIN|ARM|X86|AMD|CPU|GPU|RAM|SQL|CSV|TSV|ZIP)[A-Z]{2,4}-\d{2,3}\s*:|\(\s*(?!UTF|CRC|SHA|AES|RSA|ISO|RFC|TLS|SSL|DNS|TCP|UDP|CSS|SVG|PNG|JPG|BMP|ICO|PDF|XML|RGB|HSL|API|SDK|CLI|URL|URI|DOM|JSX|TSX|E2E|JWT|JWK|WIN|ARM|X86|AMD|CPU|GPU|RAM|SQL|CSV|TSV|ZIP)[A-Z]{2,4}-\d{2,3}\s*\)/,
  },
  // A numbered round of fixes, numbered review, or numbered batch wave. CSS's round keyword
  // takes a length after it, and "pass" followed by a size or count reads on, so both pass.
  { codeChatQuoteKind: 'round of fixes or reviews', codeChatQuotePattern: /\b(?:[Ff]ix(?:es)?|[Rr]ound|[Pp]ass)\s+\d+\s*(?:[:,)]|$)|\b[Ww]ave\s+\d+[A-Za-z]?\b/ },
  // A review or a round of fixes named as such, with or without its number.
  { codeChatQuoteKind: 'round of fixes or reviews', codeChatQuotePattern: /\b(?:[Rr]eview(?:er(?:'s|’s)?)?|[Ff]ix(?:es)?)\s+(?:pass|passes|round|rounds)\b/ },
  // A working session's name: letter codes, numbered tracks, kebab-case worker names paired with
  // the session word, swarm-prefixed tracks, or the session word spoken of as a party.
  {
    codeChatQuoteKind: 'lane name',
    codeChatQuotePattern:
      /\b[Ll]anes?\s+[A-Z]{1,3}\b|\b[A-Z]{2,3}\s+[Ll]anes?\b|\b(?:[Tt]he|[Tt]his|[Tt]hat|[Ii]ts|[Oo]wn|[Aa]|[Ee]ach|[Ee]very|[Aa]nother)\s+[Ll]ane(?:'s|’s|s)?\b|\b[Ll]anes?(?:\s*:\s*|\s+)[a-z][a-z0-9]*(?:-[a-z0-9]+)+\b|\b[a-z][a-z0-9]*(?:-[a-z0-9]+)+\s+[Ll]anes?\b|\b[Ll]anes?\s+\d+[A-Za-z]?\b|\b[Ss]warm\s+[Ll]anes?\b/,
  },
  // The session that coordinates the others.
  { codeChatQuoteKind: 'coordinator', codeChatQuotePattern: /\bthe\s+coordinator\b|\bcoordinator(?:'s|’s)\b|\bcoordinator\s+sessions?\b/i },
  // A hand-over record: one of its sections, or a hand-over named for a session's capital letters.
  // Sync's sign-in hand-over, its channel, codes and swap pass.
  {
    codeChatQuoteKind: 'hand-over record',
    codeChatQuotePattern: /\b[Hh]and-?overs?(?:'s|’s)?\s+(?:[Ss]ections?|§)|\b[A-Z]{2,3}(?:'s|’s)?\s+hand-?overs?\b|\b[Ss]ection\s+\d+\s+of\s+(?:the|its)\s+(?:[A-Z]{2,3}\s+)?hand-?over\b/,
  },
  // A packet named for the session or task it hands out, an update to one, or its wording. Mermaid's
  // packet diagram, network packets and a PDF's metadata packet pass.
  {
    codeChatQuoteKind: 'packet label',
    codeChatQuotePattern: /\b(?:[Ll]ane|[Tt]ask|[Ee]xecution)\s+packets?\b|\bpackets?(?:'s|’s)?\s+(?:[Uu]pdates?|words|wording)\b/,
  },
  // The project's planning records: a path into their folder written as prose, a record cited by its
  // name, a record cited with a date, or a task's ID. A template's own start note and task list,
  // written as string paths, pass.
  {
    codeChatQuoteKind: 'planning record',
    codeChatQuotePattern:
      /\bworkflow\/(?:tasks|notes|publish|archive)\b|(?<![\w'"`/.@-])workflow\/|\b(?:DECISION[S]|CHANGELOG[_]AI|TECH[_]STACK|FOLDER[_]STRUCTURE)\b|\b(?:PLANNING|PRODUCT|ACCEPTANCE|DATABASE|ENVIRONMENT|DEPLOYMENT|LAUNCHER|BUGS|HISTORY)\.md\b/,
  },
  {
    codeChatQuoteKind: 'planning record',
    codeChatQuotePattern: /\b(?:TASKS|START|BUGS|HISTORY|PRODUCT|PLANNING|ACCEPTANCE)(?:\.md)?\s+20\d\d-\d\d-\d\d\b|(?<![\w-])PAPELIZ(?:-[A-Z0-9]+)+\b|\badam\-command\b/,
  },
  // A design option's pick: a pick of an option named by a letter and a number, a pick of a lettered
  // option, or a numbered option named.
  {
    codeChatQuoteKind: 'picked design option',
    codeChatQuotePattern:
      /\b(?:[Pp]ick(?:ed|s)?|[Cc]hose|[Cc]hosen)\s+(?:(?:option|drawing|variant|layout|design|mockup)\s+)?[A-Z]\d{1,2}\b|\b(?:[Pp]icked|[Cc]hose|[Cc]hosen)\s+(?:option|drawing|variant|layout|design|mockup)\s+[A-Z]\b|\b(?:[Oo]ption|[Dd]rawing|[Vv]ariant|[Mm]ockup)\s+[A-Z]\d{1,2}\b/,
  },
]

// File kinds that hold code or configuration with comments. Markdown and plain text are documents,
// never read.
const papelizCodeChatQuoteCheckedFileExtensions = new Set([
  '.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs', '.mdx',
  '.css', '.scss', '.sass', '.less', '.html', '.htm', '.astro', '.vue', '.svelte', '.svg', '.xml',
  '.sh', '.bash', '.zsh', '.bat', '.cmd', '.ps1', '.psm1',
  '.py', '.rs', '.go', '.java', '.kt', '.swift', '.c', '.h', '.cc', '.cpp', '.hpp', '.cs', '.sql',
  '.json', '.jsonc', '.json5', '.yml', '.yaml', '.toml', '.ini',
])
const papelizCodeChatQuoteCheckedFileNames = new Set(['.gitignore', '.gitattributes', '.editorconfig', '.npmrc', 'Dockerfile', 'Makefile', '_headers', '_redirects'])
const papelizCodeChatQuoteSkippedFileNames = new Set(['pnpm-lock.yaml', 'package-lock.json', 'yarn.lock'])
// Generated output, dependencies and caches, at any depth.
const papelizCodeChatQuoteSkippedFolderNames = new Set([
  'node_modules', '.git', '.next', 'out', 'dist', 'build', 'coverage', '.turbo', '.wrangler', '.vite', '.cache',
  'playwright-report', 'test-results', 'blob-report',
])
// Scratch work and assembled output at the repository root.
const papelizCodeChatQuoteSkippedRootFolders = ['test_trash/', 'deploy/', '.papeliz-sync-local-workers/']

// A repository may list more paths to skip in this file at its root, one per line: a folder ends in
// "/", anything else is one file, and "#" starts a comment. A missing file skips nothing more.
export const papelizCodeChatQuoteIgnoreFileName = '.papeliz-code-comment-chat-quotes-ignore'

export function readPapelizCodeChatQuoteIgnoredPaths(repositoryRootPath) {
  const ignoreFilePath = path.join(repositoryRootPath, papelizCodeChatQuoteIgnoreFileName)
  if (!existsSync(ignoreFilePath)) return []
  return readFileSync(ignoreFilePath, 'utf8')
    .split(/\r?\n/)
    .map((ignoreFileLine) => ignoreFileLine.replace(/#.*$/, '').trim().replace(/\\/g, '/').replace(/^\.\//, ''))
    .filter(Boolean)
}

// Whether the check reads this file, by its repository-relative path, given the paths the
// repository's ignore file lists.
export function isPapelizCodeChatQuoteCheckedPath(repositoryRelativePath, ignoredRepositoryPaths = []) {
  const forwardSlashPath = repositoryRelativePath.replace(/\\/g, '/')
  if (papelizCodeChatQuoteSkippedRootFolders.some((skippedRootFolder) => forwardSlashPath.startsWith(skippedRootFolder))) return false
  const isIgnoredPath = ignoredRepositoryPaths.some((ignoredRepositoryPath) =>
    ignoredRepositoryPath.endsWith('/') ? forwardSlashPath.startsWith(ignoredRepositoryPath) : forwardSlashPath === ignoredRepositoryPath,
  )
  if (isIgnoredPath) return false
  const pathSegments = forwardSlashPath.split('/')
  const fileName = pathSegments.pop() ?? ''
  if (pathSegments.some((folderName) => papelizCodeChatQuoteSkippedFolderNames.has(folderName))) return false
  if (papelizCodeChatQuoteSkippedFileNames.has(fileName)) return false
  if (papelizCodeChatQuoteCheckedFileNames.has(fileName)) return true
  const extensionStart = fileName.lastIndexOf('.')
  return extensionStart > 0 && papelizCodeChatQuoteCheckedFileExtensions.has(fileName.slice(extensionStart).toLowerCase())
}

// The kind of chat quote a line holds, or null for a clean line.
export function findPapelizCodeChatQuoteKind(codeLineText) {
  for (const { codeChatQuoteKind, codeChatQuotePattern } of papelizCodeChatQuotePatterns) {
    if (codeChatQuotePattern.test(codeLineText)) return codeChatQuoteKind
  }
  return null
}

// Every chat quote in a text, with its 1-based line number.
export function findPapelizCodeChatQuotesInText(codeText) {
  const codeChatQuotes = []
  codeText.split(/\r?\n/).forEach((codeLineText, codeLineIndex) => {
    const codeChatQuoteKind = findPapelizCodeChatQuoteKind(codeLineText)
    if (codeChatQuoteKind) codeChatQuotes.push({ codeLineNumber: codeLineIndex + 1, codeLineText, codeChatQuoteKind })
  })
  return codeChatQuotes
}

const papelizChatQuoteWeightedLcsCellLimit = 400_000

// Chat quotes newly added, duplicated, or relocated between replacedText and writtenText. Unchanged
// lines carried over in place (common prefix/suffix, or preserved by an order-preserving LCS that
// prefers matching clean lines over moving violating lines) pass; duplicating or relocating an
// existing violating line is reported as added.
export function findPapelizAddedCodeChatQuotesBetweenTexts(replacedText, writtenText) {
  const writtenQuotes = findPapelizCodeChatQuotesInText(writtenText)
  if (writtenQuotes.length === 0) return []
  const oldLines = replacedText === '' ? [] : replacedText.split(/\r?\n/)
  const newLines = writtenText.split(/\r?\n/)
  if (oldLines.length === 0) return writtenQuotes

  const writtenQuoteByLineIndex = new Map(writtenQuotes.map((codeChatQuote) => [codeChatQuote.codeLineNumber - 1, codeChatQuote]))
  let commonPrefixLength = 0
  while (commonPrefixLength < oldLines.length && commonPrefixLength < newLines.length && oldLines[commonPrefixLength] === newLines[commonPrefixLength]) {
    commonPrefixLength++
  }
  let commonSuffixLength = 0
  while (
    commonSuffixLength < oldLines.length - commonPrefixLength &&
    commonSuffixLength < newLines.length - commonPrefixLength &&
    oldLines[oldLines.length - 1 - commonSuffixLength] === newLines[newLines.length - 1 - commonSuffixLength]
  ) {
    commonSuffixLength++
  }

  const oldMiddleLines = oldLines.slice(commonPrefixLength, oldLines.length - commonSuffixLength)
  const newMiddleStart = commonPrefixLength
  const newMiddleEnd = newLines.length - commonSuffixLength
  const newMiddleLines = newLines.slice(newMiddleStart, newMiddleEnd)
  if (newMiddleLines.length === 0) return []

  const middleQuotes = writtenQuotes.filter(({ codeLineNumber }) => codeLineNumber - 1 >= newMiddleStart && codeLineNumber - 1 < newMiddleEnd)
  if (middleQuotes.length === 0) return []
  if (oldMiddleLines.length === 0) return middleQuotes

  const matchedNewMiddleIndices = new Set()
  if (oldMiddleLines.length * newMiddleLines.length <= papelizChatQuoteWeightedLcsCellLimit) {
    const oldCount = oldMiddleLines.length
    const newCount = newMiddleLines.length
    const rowWidth = newCount + 1
    const dpScores = new Int32Array((oldCount + 1) * rowWidth)
    for (let oldIndex = oldCount - 1; oldIndex >= 0; oldIndex--) {
      for (let newIndex = newCount - 1; newIndex >= 0; newIndex--) {
        let bestScore = Math.max(dpScores[(oldIndex + 1) * rowWidth + newIndex], dpScores[oldIndex * rowWidth + (newIndex + 1)])
        if (oldMiddleLines[oldIndex] === newMiddleLines[newIndex]) {
          const matchWeight = writtenQuoteByLineIndex.has(newMiddleStart + newIndex) ? 1 : 2
          const matchedScore = matchWeight + dpScores[(oldIndex + 1) * rowWidth + (newIndex + 1)]
          if (matchedScore > bestScore) bestScore = matchedScore
        }
        dpScores[oldIndex * rowWidth + newIndex] = bestScore
      }
    }
    let oldCursor = 0
    let newCursor = 0
    while (oldCursor < oldCount && newCursor < newCount) {
      const matchWeight = writtenQuoteByLineIndex.has(newMiddleStart + newCursor) ? 1 : 2
      if (
        oldMiddleLines[oldCursor] === newMiddleLines[newCursor] &&
        dpScores[oldCursor * rowWidth + newCursor] === matchWeight + dpScores[(oldCursor + 1) * rowWidth + (newCursor + 1)]
      ) {
        matchedNewMiddleIndices.add(newCursor)
        oldCursor++
        newCursor++
      } else if (dpScores[(oldCursor + 1) * rowWidth + newCursor] >= dpScores[oldCursor * rowWidth + (newCursor + 1)]) {
        oldCursor++
      } else {
        newCursor++
      }
    }
  } else {
    // Large rewrite fallback: exact-line occurrence counts (never permits duplicating violating lines).
    const remainingOldLineCounts = new Map()
    for (const oldMiddleLine of oldMiddleLines) {
      remainingOldLineCounts.set(oldMiddleLine, (remainingOldLineCounts.get(oldMiddleLine) ?? 0) + 1)
    }
    for (let newIndex = 0; newIndex < newMiddleLines.length; newIndex++) {
      const candidateLine = newMiddleLines[newIndex]
      const remainingCount = remainingOldLineCounts.get(candidateLine) ?? 0
      if (remainingCount > 0) {
        matchedNewMiddleIndices.add(newIndex)
        remainingOldLineCounts.set(candidateLine, remainingCount - 1)
      }
    }
  }

  return middleQuotes.filter(({ codeLineNumber }) => !matchedNewMiddleIndices.has(codeLineNumber - 1 - newMiddleStart))
}
