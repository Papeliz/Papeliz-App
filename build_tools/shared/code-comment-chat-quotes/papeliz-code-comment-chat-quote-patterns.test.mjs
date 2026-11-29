// The chat quote check's patterns, run with Node's own test runner:
//   node --test build_tools/shared/code-comment-chat-quotes/papeliz-code-comment-chat-quote-patterns.test.mjs
// Each line the check catches is written here with a split mark (¦) inside a word, so this file holds
// no caught line itself and passes the check it tests. The mark comes out before a line is checked.
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'
import {
  findPapelizAddedCodeChatQuotesBetweenTexts,
  findPapelizCodeChatQuoteKind,
  findPapelizCodeChatQuotesInText,
  isPapelizCodeChatQuoteCheckedPath,
} from './papeliz-code-comment-chat-quote-patterns.mjs'

const papelizChatQuoteExampleSplitMark = '¦'
const joinPapelizChatQuoteExampleLine = (splitExampleLine) => splitExampleLine.replaceAll(papelizChatQuoteExampleSplitMark, '')

// Lines the check catches, each with the kind it reports.
const caughtProcessLabelExamples = [
  { expectedCodeChatQuoteKind: 'review finding code', splitExampleLine: '// P¦2-1: a note held as zero bytes takes no change.' },
  { expectedCodeChatQuoteKind: 'review finding code', splitExampleLine: "it('keeps the read-only mark (P¦10-3)', () => {" },
  { expectedCodeChatQuoteKind: 'round of fixes or reviews', splitExampleLine: '// Fix¦es 4, the read after the copy is compared with the note.' },
  { expectedCodeChatQuoteKind: 'round of fixes or reviews', splitExampleLine: '// pa¦ss 7: the trash keeps the file.' },
  { expectedCodeChatQuoteKind: 'round of fixes or reviews', splitExampleLine: '// The copy waits for the lock (rou¦nd 9).' },
  { expectedCodeChatQuoteKind: 'round of fixes or reviews', splitExampleLine: "// Found on the review¦er's pass over the save code." },
  { expectedCodeChatQuoteKind: 'round of fixes or reviews', splitExampleLine: '// A fi¦x round for the trash.' },
  { expectedCodeChatQuoteKind: 'lane name', splitExampleLine: '// Drawn for la¦ne PS.' },
  { expectedCodeChatQuoteKind: 'lane name', splitExampleLine: '// The PS la¦ne keeps this file.' },
  { expectedCodeChatQuoteKind: 'lane name', splitExampleLine: `#[ignore = "run by name after the la¦ne's go"]` },
  { expectedCodeChatQuoteKind: 'coordinator', splitExampleLine: "// Dark too, for the coordin¦ator's take." },
  { expectedCodeChatQuoteKind: 'coordinator', splitExampleLine: '// Ask the coordin¦ator before the change.' },
  { expectedCodeChatQuoteKind: 'hand-over record', splitExampleLine: '// See the hand-ov¦er section on saves.' },
  { expectedCodeChatQuoteKind: 'hand-over record', splitExampleLine: '// From the P¦S hand-over.' },
  { expectedCodeChatQuoteKind: 'hand-over record', splitExampleLine: '// Listed in section 40 of the hand-ov¦er.' },
  { expectedCodeChatQuoteKind: 'packet label', splitExampleLine: "it('titles the confirm with the pack¦et’s words', () => {" },
  { expectedCodeChatQuoteKind: 'packet label', splitExampleLine: '// The button reads Not Now since the pack¦et Update.' },
  { expectedCodeChatQuoteKind: 'packet label', splitExampleLine: '// Named in the ta¦sk packet.' },
  { expectedCodeChatQuoteKind: 'planning record', splitExampleLine: '// See work¦flow/tasks/0.3/the-record.md.' },
  { expectedCodeChatQuoteKind: 'planning record', splitExampleLine: '// Kept in work¦flow/ with the other records.' },
  { expectedCodeChatQuoteKind: 'planning record', splitExampleLine: '// As DECI¦SIONS 2026-11-15 says, nothing is backed up.' },
  { expectedCodeChatQuoteKind: 'planning record', splitExampleLine: '// Logged in CHANGE¦LOG_AI.' },
  { expectedCodeChatQuoteKind: 'planning record', splitExampleLine: '// Its plan is in PROD¦UCT.md.' },
  { expectedCodeChatQuoteKind: 'planning record', splitExampleLine: '// Task PAPE¦LIZ-CODE-COMMENTS-PROFESSIONAL.' },
  { expectedCodeChatQuoteKind: 'planning record', splitExampleLine: '// TAS¦KS 2026-11-26 lists the follow-up.' },
  { expectedCodeChatQuoteKind: 'planning record', splitExampleLine: '// Pasted from adam-com¦mand.txt.' },
  { expectedCodeChatQuoteKind: 'picked design option', splitExampleLine: '// The hanging card, as pick¦ed H2.' },
  { expectedCodeChatQuoteKind: 'picked design option', splitExampleLine: '// Built from opt¦ion V3.' },
  { expectedCodeChatQuoteKind: 'picked design option', splitExampleLine: '// Built as the cho¦sen layout B.' },
  { expectedCodeChatQuoteKind: 'request told in code', splitExampleLine: '// Rounded corners, as the us¦er asked.' },
  { expectedCodeChatQuoteKind: 'request told in code', splitExampleLine: '// Kept short, as request¦ed.' },
  { expectedCodeChatQuoteKind: 'request told in code', splitExampleLine: '// Per the pro¦mpt, the list is sorted by name.' },
  { expectedCodeChatQuoteKind: 'request told in code', splitExampleLine: "// Added at the us¦er's request." },
  { expectedCodeChatQuoteKind: 'owner pick or request, by role', splitExampleLine: "// The menu order is the own¦er's pick." },
  { expectedCodeChatQuoteKind: 'owner attribution', splitExampleLine: '// Kept blue (ad¦am, 2026-11-03).' },
  { expectedCodeChatQuoteKind: 'owner attribution', splitExampleLine: '// Default open (AD¦AM).' },
  { expectedCodeChatQuoteKind: 'owner attribution with a date', splitExampleLine: '// ad¦am approved on 2026-11-03.' },
  { expectedCodeChatQuoteKind: 'owner quote', splitExampleLine: "// ad¦am: 'keep it flat'" },
  { expectedCodeChatQuoteKind: 'owner quote', splitExampleLine: '// AD¦AM: `no border`' },
  { expectedCodeChatQuoteKind: 'dated quote', splitExampleLine: "// 20¦26-11-03: 'keep it short'" },
  { expectedCodeChatQuoteKind: 'owner pick or request', splitExampleLine: '// Uses AD¦AM’s pick for the bar.' },
  { expectedCodeChatQuoteKind: 'owner pick or request', splitExampleLine: '// As ad¦am asked for the menu.' },
  { expectedCodeChatQuoteKind: 'review finding code', splitExampleLine: '// Harden parser (SE¦C-04).' },
  { expectedCodeChatQuoteKind: 'review finding code', splitExampleLine: '// SE¦C-11: tighten response headers.' },
  { expectedCodeChatQuoteKind: 'review finding code', splitExampleLine: '// Fixes find¦ing REV-15 in header writer.' },
  { expectedCodeChatQuoteKind: 'round of fixes or reviews', splitExampleLine: '// Shipped in Wa¦ve 1B.' },
  { expectedCodeChatQuoteKind: 'lane name', splitExampleLine: '// Owned by la¦ne core-web.' },
  { expectedCodeChatQuoteKind: 'lane name', splitExampleLine: '// site-auth la¦ne owns this file.' },
  { expectedCodeChatQuoteKind: 'lane name', splitExampleLine: '// Assigned to sw¦arm lane checks.' },
]

// The product's own words and the project's credits, which the check passes.
const passingProductWordLines = [
  // Sync's sign-in hand-over.
  '// The landing tab passes the sign-in on the hand-over channel to the waiting tab.',
  "it('signs in through the hand-over, turns Sync on End-to-end', async () => {",
  "'hand-over-code-refused': 'it had ended or was used already. Sign in again.',",
  "// The hand-over's PKCE pair (RFC 7636, S256): the verifier is 32 random bytes.",
  // Mermaid's packet diagram, and a PDF's metadata packet.
  '// unreadable in the dark theme (notes, Gantt, railroad, packet, tree view),',
  '  packet: {',
  'title UDP Packet',
  '// Adds raw XML to the XMP metadata packet.',
  // CSS's round keyword, and rounding.
  'clip-path: inset(0 0 10% 0 round 9999px);',
  '  var(--papeliz-sliding-choice-inset) 0 round 0 9px 9px 0',
  '// A tag: 13px text, 500, in a round 24px chip with 9px sides.',
  'const roundedPixelCount = Math.round(pixelWidth * 2)',
  // The project's credits.
  '<meta name="author" content="Adam Natad" />',
  '// Made with love by Adam Natad.',
  '// Copyright (c) 2026-11-01 Adam Natad.',
  '// Credit: Adam Natad, 2026-11-01.',
  "'https://github.com/AdamNatad/Papeliz'",
  "'/templates/p1-work¦flow/ /templates/AdamNatad/P1-Workflow/ 301',",
  // Technical standard codes that must not trigger finding-code patterns.
  '// Computes CRC-32 and UTF-16 lengths (SHA-256) with AES-256.',
  '// Standard (UTF-16) and (CRC-32) checks.',
  't1[Check every diagram type]@{ ticket: PZ-12, priority: "High" }',
  // Other product words close to a pattern.
  '// A sync whose packs pass 64 MiB counts once per 64 MiB.',
  '// and saves it with its counters, never a row per request.',
  '// The notes the user chose for the assistant to see, each in full up to its limit.',
  "const fakeOpenAiApiKey = 'sk-proj-PAPELIZ-FAKE-TEST-KEY-0000000000'",
  "importFile('README.md', '# P1-Workflow')",
  "'work¦flow/START.md': '# Start\\n',",
  "templateFirstNotePath: 'START.md',",
  '<category android:name="android.intent.category.LAUNCHER" />',
  '// Every tab of this browser session reads the same finding; the tab that made it logs it.',
]

describe('the chat quote check: process labels and retold requests', () => {
  for (const { expectedCodeChatQuoteKind, splitExampleLine } of caughtProcessLabelExamples) {
    const joinedExampleLine = joinPapelizChatQuoteExampleLine(splitExampleLine)
    it(`catches ${expectedCodeChatQuoteKind}: ${joinedExampleLine}`, () => {
      assert.equal(findPapelizCodeChatQuoteKind(joinedExampleLine), expectedCodeChatQuoteKind)
    })
  }

  it('reports each caught line with its line number', () => {
    const exampleCodeText = ['// The copy is read again before the write.', joinPapelizChatQuoteExampleLine('// P¦2-1: the copy is read again.')].join('\n')
    const reportedChatQuotes = findPapelizCodeChatQuotesInText(exampleCodeText)
    assert.deepEqual(
      reportedChatQuotes.map(({ codeLineNumber, codeChatQuoteKind }) => ({ codeLineNumber, codeChatQuoteKind })),
      [{ codeLineNumber: 2, codeChatQuoteKind: 'review finding code' }],
    )
  })
})

describe('the chat quote check: product words and credits', () => {
  for (const passingLine of passingProductWordLines) {
    const joinedPassingLine = joinPapelizChatQuoteExampleLine(passingLine)
    it(`passes: ${joinedPassingLine}`, () => {
      assert.equal(findPapelizCodeChatQuoteKind(joinedPassingLine), null)
    })
  }

  it("finds nothing in the check's own files", () => {
    const checkFolderPath = path.dirname(fileURLToPath(import.meta.url))
    for (const checkFileName of readdirSync(checkFolderPath).filter((folderEntryName) => folderEntryName.endsWith('.mjs'))) {
      const checkFileText = readFileSync(path.join(checkFolderPath, checkFileName), 'utf8')
      assert.deepEqual(findPapelizCodeChatQuotesInText(checkFileText), [], checkFileName)
    }
  })

  it('includes _headers, _redirects, and .mdx in checked file paths', () => {
    assert.equal(isPapelizCodeChatQuoteCheckedPath('public/_headers'), true)
    assert.equal(isPapelizCodeChatQuoteCheckedPath('public/_redirects'), true)
    assert.equal(isPapelizCodeChatQuoteCheckedPath('content/guide.mdx'), true)
    assert.equal(isPapelizCodeChatQuoteCheckedPath('docs/guide.md'), false)
  })
})

describe('the chat quote check: added lines diff', () => {
  it('allows unchanged legacy context lines in place but refuses duplicating or relocating them', () => {
    const legacyBadLine = joinPapelizChatQuoteExampleLine("// ad¦am: 'keep it'")
    const unchangedInPlace = findPapelizAddedCodeChatQuotesBetweenTexts(
      ['const a = 1', legacyBadLine, 'const b = 2'].join('\n'),
      ['const a = 1', legacyBadLine, 'const b = 3'].join('\n'),
    )
    assert.deepEqual(unchangedInPlace, [])

    const duplicatedOccurrence = findPapelizAddedCodeChatQuotesBetweenTexts(
      ['const a = 1', legacyBadLine, 'const b = 2'].join('\n'),
      ['const a = 1', legacyBadLine, 'const b = 2', legacyBadLine].join('\n'),
    )
    assert.equal(duplicatedOccurrence.length, 1)
    assert.equal(duplicatedOccurrence[0].codeLineNumber, 4)

    const relocatedOccurrence = findPapelizAddedCodeChatQuotesBetweenTexts(
      [legacyBadLine, 'const a = 1', 'const b = 2'].join('\n'),
      ['const a = 1', 'const b = 2', legacyBadLine].join('\n'),
    )
    assert.equal(relocatedOccurrence.length, 1)
    assert.equal(relocatedOccurrence[0].codeLineNumber, 3)

    const swappedAdjacentOccurrence = findPapelizAddedCodeChatQuotesBetweenTexts(
      [legacyBadLine, 'const a = 1'].join('\n'),
      ['const a = 1', legacyBadLine].join('\n'),
    )
    assert.equal(swappedAdjacentOccurrence.length, 1)
    assert.equal(swappedAdjacentOccurrence[0].codeLineNumber, 2)
  })
})
