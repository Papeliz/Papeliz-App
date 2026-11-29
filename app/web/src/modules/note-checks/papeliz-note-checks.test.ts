import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PapelizSyncLocalVaultFiles } from '../sync/papeliz-sync-engine-contract'
import { createPapelizSyncFakeEngine, type PapelizSyncFakeEngine } from '../sync/papeliz-sync-fake-engine'
import {
  dismissPapelizBroughtBackNote,
  findPapelizNoteCheck,
  findPapelizNoteCheckFileListLabelKind,
  isPapelizNoteHeldAsZeroBytes,
  listPapelizNoteChecks,
  listPapelizNotesWaitingForChoice,
  notePapelizNoteOpenedForNoteChecks,
  papelizNoteChecksFirstState,
  pickPapelizNextNoteToCheck,
  settlePapelizNoteCheckChoice,
  usePapelizNoteChecksStore,
} from './papeliz-note-checks-store'
import {
  forgetPapelizNoteChecksSyncEngineForTests,
  getPapelizHeldNoteBack,
  keepPapelizHeldNoteAsItIs,
  startPapelizNoteChecksForSyncHeldFiles,
} from './papeliz-note-checks-sync-held-files'
import {
  describePapelizNoteCheckSyncFailureReason,
  describePapelizNoteCheckVaultFailureReason,
  describePapelizNotesToCheckCount,
  papelizNoteCheckChoiceFailureTitles,
  papelizNoteCheckNoticeWords,
  papelizNoteCheckUnknownFailureReason,
} from './papeliz-note-checks-words'
import { PapelizVaultOperationError } from '../vault/papeliz-vault-adapter'
import { startPapelizNoteChecksWorkspaceWatch } from './papeliz-note-checks-workspace-watch'
import { create } from 'zustand'
import type { usePapelizWorkspaceStore } from '../workspace/papeliz-workspace-store'

const gardenVaultId = 'garden-vault'
const shoppingNoteText = '- Compost, 2 bags\n- Garden twine\n'
const planNoteText = '## Spring\n\n- Turn the beds in March\n'
const weekNoteText = '- Cover the beds before the frost\n'

// A vault's files kept in memory, as Sync reads and writes them.
function createInMemorySyncVaultFiles(vaultFileTextsByPath: Record<string, string>): { syncLocalVaultFiles: PapelizSyncLocalVaultFiles; vaultFileBytesByPath: Map<string, Uint8Array> } {
  const vaultFileBytesByPath = new Map<string, Uint8Array>(
    Object.entries(vaultFileTextsByPath).map(([vaultFileRelativePath, vaultFileText]) => [vaultFileRelativePath, new TextEncoder().encode(vaultFileText)]),
  )
  const syncLocalVaultFiles: PapelizSyncLocalVaultFiles = {
    listSyncableVaultFileStats: async () =>
      [...vaultFileBytesByPath].map(([vaultFileRelativePath, vaultFileBytes]) => ({ vaultFileRelativePath, vaultFileByteLength: vaultFileBytes.length, vaultFileModifiedAt: 0 })),
    readVaultFileBytes: async (vaultFileRelativePath) => {
      const vaultFileBytes = vaultFileBytesByPath.get(vaultFileRelativePath)
      if (vaultFileBytes === undefined) throw new Error(`No file at ${vaultFileRelativePath}`)
      return vaultFileBytes
    },
    writeVaultFileBytes: async (vaultFileRelativePath, vaultFileBytes) => {
      vaultFileBytesByPath.set(vaultFileRelativePath, vaultFileBytes)
    },
    renameVaultFile: async () => undefined,
    moveVaultFileToTrash: async (vaultFileRelativePath) => `.trash/${vaultFileRelativePath}`,
  }
  return { syncLocalVaultFiles, vaultFileBytesByPath }
}

function readVaultFileText(vaultFileBytesByPath: Map<string, Uint8Array>, vaultFileRelativePath: string): string {
  return new TextDecoder().decode(vaultFileBytesByPath.get(vaultFileRelativePath))
}

function startFakeEngineWithGardenVault(): { papelizSyncFakeEngine: PapelizSyncFakeEngine; vaultFileBytesByPath: Map<string, Uint8Array> } {
  const papelizSyncFakeEngine = createPapelizSyncFakeEngine({ fakeEngineScenario: 'on', fakeCallDelayMilliseconds: 0 })
  const { syncLocalVaultFiles, vaultFileBytesByPath } = createInMemorySyncVaultFiles({ 'Shopping.md': shoppingNoteText, 'Plan.md': planNoteText, 'Week 48.md': weekNoteText })
  papelizSyncFakeEngine.attachSyncToOpenVault({ papelizVaultId: gardenVaultId, papelizVaultKind: 'browser-vault-in-opfs', papelizVaultDisplayName: 'Garden', syncLocalVaultFiles })
  startPapelizNoteChecksForSyncHeldFiles(papelizSyncFakeEngine)
  return { papelizSyncFakeEngine, vaultFileBytesByPath }
}

function readNoteChecksState() {
  return usePapelizNoteChecksStore.getState()
}

beforeEach(() => {
  usePapelizNoteChecksStore.setState(papelizNoteChecksFirstState, true)
  forgetPapelizNoteChecksSyncEngineForTests()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('the notes to check, from Sync’s held files', () => {
  it('asks about a note another app emptied, with its Review label and the count, and Keep Empty settles it', async () => {
    const { papelizSyncFakeEngine, vaultFileBytesByPath } = startFakeEngineWithGardenVault()
    await papelizSyncFakeEngine.holdFakeSyncFile(gardenVaultId, 'Shopping.md', 'emptied')
    expect(listPapelizNoteChecks(readNoteChecksState(), gardenVaultId)).toEqual([
      { papelizVaultId: gardenVaultId, vaultFileRelativePath: 'Shopping.md', noteCheckKind: 'emptied', isNoteCheckWaitingForChoice: true },
    ])
    expect(findPapelizNoteCheckFileListLabelKind(readNoteChecksState(), gardenVaultId, 'Shopping.md')).toBe('waiting-for-choice')
    expect(describePapelizNotesToCheckCount(listPapelizNotesWaitingForChoice(readNoteChecksState(), gardenVaultId).length)).toBe('1 Note to Review')
    expect(findPapelizNoteCheck(readNoteChecksState(), gardenVaultId, 'Week 48.md')).toBeNull()

    await keepPapelizHeldNoteAsItIs(gardenVaultId, 'Shopping.md')
    expect(listPapelizNoteChecks(readNoteChecksState(), gardenVaultId)).toEqual([])
    expect(findPapelizNoteCheckFileListLabelKind(readNoteChecksState(), gardenVaultId, 'Shopping.md')).toBeNull()
    expect(listPapelizNotesWaitingForChoice(readNoteChecksState(), gardenVaultId)).toEqual([])
    expect(readVaultFileText(vaultFileBytesByPath, 'Shopping.md')).toBe('')
  })

  it('Restore Note brings an emptied note back as the other devices have it', async () => {
    const { papelizSyncFakeEngine, vaultFileBytesByPath } = startFakeEngineWithGardenVault()
    await papelizSyncFakeEngine.holdFakeSyncFile(gardenVaultId, 'Shopping.md', 'emptied')
    expect(readVaultFileText(vaultFileBytesByPath, 'Shopping.md')).toBe('')
    await getPapelizHeldNoteBack(gardenVaultId, 'Shopping.md')
    expect(readVaultFileText(vaultFileBytesByPath, 'Shopping.md')).toBe(shoppingNoteText)
    expect(listPapelizNoteChecks(readNoteChecksState(), gardenVaultId)).toEqual([])
  })

  it('brings a note that turned to zero bytes back without asking; it tells, isn’t counted, and its label goes once opened', async () => {
    const { papelizSyncFakeEngine, vaultFileBytesByPath } = startFakeEngineWithGardenVault()
    await papelizSyncFakeEngine.holdFakeSyncFile(gardenVaultId, 'Plan.md', 'zero-filled')
    await vi.waitFor(() => expect(readVaultFileText(vaultFileBytesByPath, 'Plan.md')).toBe(planNoteText))
    await vi.waitFor(() =>
      expect(listPapelizNoteChecks(readNoteChecksState(), gardenVaultId)).toEqual([
        { papelizVaultId: gardenVaultId, vaultFileRelativePath: 'Plan.md', noteCheckKind: 'brought-back-after-power-cut', isNoteCheckWaitingForChoice: false },
      ]),
    )
    expect(papelizSyncFakeEngine.fakeEngineCallNames.filter((fakeEngineCallName) => fakeEngineCallName === 'restoreSyncHeldFile')).toHaveLength(1)
    expect(listPapelizNotesWaitingForChoice(readNoteChecksState(), gardenVaultId)).toEqual([])
    expect(findPapelizNoteCheckFileListLabelKind(readNoteChecksState(), gardenVaultId, 'Plan.md')).toBe('brought-back')

    // Opened: the label goes, the strip stays until Got It.
    notePapelizNoteOpenedForNoteChecks(gardenVaultId, 'Plan.md')
    expect(findPapelizNoteCheckFileListLabelKind(readNoteChecksState(), gardenVaultId, 'Plan.md')).toBeNull()
    expect(findPapelizNoteCheck(readNoteChecksState(), gardenVaultId, 'Plan.md')?.noteCheckKind).toBe('brought-back-after-power-cut')
    dismissPapelizBroughtBackNote(gardenVaultId, 'Plan.md')
    expect(listPapelizNoteChecks(readNoteChecksState(), gardenVaultId)).toEqual([])
  })

  it('asks as a damaged note when bringing it back fails, and Restore Note works once it can', async () => {
    const { papelizSyncFakeEngine, vaultFileBytesByPath } = startFakeEngineWithGardenVault()
    papelizSyncFakeEngine.isFakeHeldFileRestoreRefused = true
    await papelizSyncFakeEngine.holdFakeSyncFile(gardenVaultId, 'Plan.md', 'zero-filled')
    await vi.waitFor(() => expect(findPapelizNoteCheck(readNoteChecksState(), gardenVaultId, 'Plan.md')?.noteCheckKind).toBe('damaged-by-power-cut'))
    expect(findPapelizNoteCheckFileListLabelKind(readNoteChecksState(), gardenVaultId, 'Plan.md')).toBe('waiting-for-choice')
    expect(listPapelizNotesWaitingForChoice(readNoteChecksState(), gardenVaultId)).toEqual(['Plan.md'])
    expect([...(vaultFileBytesByPath.get('Plan.md') ?? [])].every((planNoteByte) => planNoteByte === 0)).toBe(true)

    // Still offline: the card says why in Sync's own words, and only that; nothing changes. It never suggests editing
    // or deleting the note, which would send its zero bytes on.
    await getPapelizHeldNoteBack(gardenVaultId, 'Plan.md')
    const damagedNoteChoiceFailure = readNoteChecksState().noteCheckChoiceFailuresByNoteCheckKey[`${gardenVaultId}\nPlan.md`]
    expect(damagedNoteChoiceFailure).toEqual({
      papelizVaultId: gardenVaultId,
      vaultFileRelativePath: 'Plan.md',
      failedNoteCheckChoiceName: 'get-it-back',
      noteCheckFailureReason: 'You’re offline. Try again once you’re back online.',
    })
    expect(papelizNoteCheckChoiceFailureTitles['get-it-back']).toBe('Couldn’t Restore Note')
    expect(damagedNoteChoiceFailure?.noteCheckFailureReason).not.toMatch(/edit|delet/i)
    expect(findPapelizNoteCheck(readNoteChecksState(), gardenVaultId, 'Plan.md')?.noteCheckKind).toBe('damaged-by-power-cut')

    // Back online.
    papelizSyncFakeEngine.isFakeHeldFileRestoreRefused = false
    await getPapelizHeldNoteBack(gardenVaultId, 'Plan.md')
    expect(readVaultFileText(vaultFileBytesByPath, 'Plan.md')).toBe(planNoteText)
    expect(listPapelizNoteChecks(readNoteChecksState(), gardenVaultId)).toEqual([])
    expect(readNoteChecksState().noteCheckChoiceFailuresByNoteCheckKey).toEqual({})
  })

  it('keeps a failure while the next try runs, then shows that try’s own reason, and drops it when the try works', async () => {
    const { papelizSyncFakeEngine } = startFakeEngineWithGardenVault()
    papelizSyncFakeEngine.isFakeHeldFileRestoreRefused = true
    await papelizSyncFakeEngine.holdFakeSyncFile(gardenVaultId, 'Plan.md', 'zero-filled')
    await vi.waitFor(() => expect(findPapelizNoteCheck(readNoteChecksState(), gardenVaultId, 'Plan.md')?.noteCheckKind).toBe('damaged-by-power-cut'))
    const planNoteCheckKey = `${gardenVaultId}\nPlan.md`
    await settlePapelizNoteCheckChoice(gardenVaultId, 'Plan.md', 'get-it-back', async () => ({ noteCheckFailureReason: 'First reason.' }))
    expect(readNoteChecksState().noteCheckChoiceFailuresByNoteCheckKey[planNoteCheckKey]?.noteCheckFailureReason).toBe('First reason.')

    let finishSecondTry: (secondTryFailure: { noteCheckFailureReason: string } | null) => void = () => undefined
    const secondTrySettling = settlePapelizNoteCheckChoice(
      gardenVaultId,
      'Plan.md',
      'get-it-back',
      () => new Promise((resolveSecondTry) => (finishSecondTry = resolveSecondTry)),
    )
    expect(readNoteChecksState().noteCheckKeysBeingSettled).toEqual([planNoteCheckKey])
    expect(readNoteChecksState().noteCheckChoiceFailuresByNoteCheckKey[planNoteCheckKey]?.noteCheckFailureReason).toBe('First reason.')
    finishSecondTry({ noteCheckFailureReason: 'Second reason.' })
    await secondTrySettling
    expect(readNoteChecksState().noteCheckKeysBeingSettled).toEqual([])
    expect(readNoteChecksState().noteCheckChoiceFailuresByNoteCheckKey[planNoteCheckKey]?.noteCheckFailureReason).toBe('Second reason.')

    await settlePapelizNoteCheckChoice(gardenVaultId, 'Plan.md', 'get-it-back', async () => null)
    expect(readNoteChecksState().noteCheckChoiceFailuresByNoteCheckKey).toEqual({})
  })

  it('drops a failure once its note’s check ends another way, so a later check of the note starts without it', async () => {
    const { papelizSyncFakeEngine } = startFakeEngineWithGardenVault()
    papelizSyncFakeEngine.isFakeHeldFileRestoreRefused = true
    await papelizSyncFakeEngine.holdFakeSyncFile(gardenVaultId, 'Shopping.md', 'emptied')
    await getPapelizHeldNoteBack(gardenVaultId, 'Shopping.md')
    expect(readNoteChecksState().noteCheckChoiceFailuresByNoteCheckKey[`${gardenVaultId}\nShopping.md`]?.failedNoteCheckChoiceName).toBe('get-it-back')

    // Sync lets the note go by itself, as when it comes back online: the check ends, and its failure with it.
    papelizSyncFakeEngine.isFakeHeldFileRestoreRefused = false
    await papelizSyncFakeEngine.restoreSyncHeldFile(gardenVaultId, 'Shopping.md')
    await vi.waitFor(() => expect(findPapelizNoteCheck(readNoteChecksState(), gardenVaultId, 'Shopping.md')).toBeNull())
    expect(readNoteChecksState().noteCheckChoiceFailuresByNoteCheckKey).toEqual({})

    await papelizSyncFakeEngine.holdFakeSyncFile(gardenVaultId, 'Shopping.md', 'emptied')
    expect(findPapelizNoteCheck(readNoteChecksState(), gardenVaultId, 'Shopping.md')?.noteCheckKind).toBe('emptied')
    expect(readNoteChecksState().noteCheckChoiceFailuresByNoteCheckKey).toEqual({})
  })

  it('says why a choice failed in true words: Sync’s own for its failures, the vault’s for the disk’s, and a plain line when the cause isn’t known', () => {
    const failedSyncOutcome = (syncActionFailureKind: 'offline' | 'service-error' | 'signed-out' | 'locked') =>
      ({ syncActionOutcome: 'failed', syncActionFailureKind, syncActionFailureMessage: 'For the log', syncRetryAt: null }) as const
    expect(describePapelizNoteCheckSyncFailureReason(failedSyncOutcome('offline'))).toBe('You’re offline. Try again once you’re back online.')
    expect(describePapelizNoteCheckSyncFailureReason(failedSyncOutcome('service-error'))).toBe('Papeliz Sync didn’t answer. Try again in a moment.')
    expect(describePapelizNoteCheckSyncFailureReason(failedSyncOutcome('signed-out'))).toBe('Sign in to Papeliz Sync first.')
    expect(describePapelizNoteCheckSyncFailureReason(failedSyncOutcome('locked'))).toBe('Enter this vault’s passphrase on this device first.')
    expect(describePapelizNoteCheckSyncFailureReason(null)).toBe(papelizNoteCheckUnknownFailureReason)
    expect(papelizNoteCheckUnknownFailureReason).toBe('Please try again in a moment.')

    expect(describePapelizNoteCheckVaultFailureReason(new PapelizVaultOperationError('Note Locked'))).toBe('This note is locked. Unlock it, then try again.')
    expect(describePapelizNoteCheckVaultFailureReason(new DOMException('In use', 'NoModificationAllowedError'))).toBe(
      'Another program has this file open. Close it there, then try again.',
    )
    expect(describePapelizNoteCheckVaultFailureReason(new DOMException('Full', 'QuotaExceededError'))).toBe('The disk is full. Free some space, then try again.')
    const consoleWarnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    expect(describePapelizNoteCheckVaultFailureReason(new Error('Something unexpected'))).toBe(papelizNoteCheckUnknownFailureReason)
    consoleWarnSpy.mockRestore()

    expect(papelizNoteCheckChoiceFailureTitles).toEqual({
      'get-it-back': 'Couldn’t Restore Note',
      'keep-as-it-is': 'Couldn’t Keep Empty',
      'use-newer-changes': 'Couldn’t Use Newer Changes',
      'keep-this-one': 'Couldn’t Keep Saved Version',
    })
  })

  // Held as zero bytes and not brought back yet, a note is read-only in the editor.
  it('takes a note held as zero bytes for read-only until it comes back, and no other held note', async () => {
    const { papelizSyncFakeEngine } = startFakeEngineWithGardenVault()
    papelizSyncFakeEngine.isFakeHeldFileRestoreRefused = true
    await papelizSyncFakeEngine.holdFakeSyncFile(gardenVaultId, 'Plan.md', 'zero-filled')
    await papelizSyncFakeEngine.holdFakeSyncFile(gardenVaultId, 'Shopping.md', 'emptied')
    await vi.waitFor(() => expect(findPapelizNoteCheck(readNoteChecksState(), gardenVaultId, 'Plan.md')?.noteCheckKind).toBe('damaged-by-power-cut'))
    expect(isPapelizNoteHeldAsZeroBytes(readNoteChecksState(), gardenVaultId, 'Plan.md')).toBe(true)
    expect(isPapelizNoteHeldAsZeroBytes(readNoteChecksState(), gardenVaultId, 'Shopping.md')).toBe(false)
    expect(isPapelizNoteHeldAsZeroBytes(readNoteChecksState(), gardenVaultId, 'Week 48.md')).toBe(false)
    papelizSyncFakeEngine.isFakeHeldFileRestoreRefused = false
    await getPapelizHeldNoteBack(gardenVaultId, 'Plan.md')
    expect(isPapelizNoteHeldAsZeroBytes(readNoteChecksState(), gardenVaultId, 'Plan.md')).toBe(false)
  })

  // Sync holds a note cleared in Papeliz just before an unclean stop as emptied, as it does one another app emptied
  // (papeliz-sync-held-files.ts in the sync client). The card's words name another app all the same.
  it('asks about an emptied note in the card’s words, whatever emptied it', async () => {
    const { papelizSyncFakeEngine } = startFakeEngineWithGardenVault()
    await papelizSyncFakeEngine.holdFakeSyncFile(gardenVaultId, 'Shopping.md', 'emptied')
    expect(findPapelizNoteCheck(readNoteChecksState(), gardenVaultId, 'Shopping.md')?.noteCheckKind).toBe('emptied')
    const emptiedNoteWords = papelizNoteCheckNoticeWords.emptied
    expect(emptiedNoteWords.noteCheckTitle).toBe('Note Emptied by Another App')
    expect(emptiedNoteWords.noteCheckSentence).toBe('Restore the copy from your other devices or keep the note empty everywhere.')
    expect([emptiedNoteWords.primaryChoiceLabel, emptiedNoteWords.secondaryChoiceLabel]).toEqual(['Restore Note', 'Keep Empty'])
  })

  it('offers Restore Note, and Not Now beside it, for a damaged note, which stays held so nothing uploads until it comes back', async () => {
    const { papelizSyncFakeEngine } = startFakeEngineWithGardenVault()
    papelizSyncFakeEngine.isFakeHeldFileRestoreRefused = true
    await papelizSyncFakeEngine.holdFakeSyncFile(gardenVaultId, 'Plan.md', 'zero-filled')
    await vi.waitFor(() => expect(findPapelizNoteCheck(readNoteChecksState(), gardenVaultId, 'Plan.md')?.noteCheckKind).toBe('damaged-by-power-cut'))
    expect(papelizNoteCheckNoticeWords['damaged-by-power-cut']).toMatchObject({
      primaryChoiceName: 'get-it-back',
      primaryChoiceLabel: 'Restore Note',
      secondaryChoiceName: 'not-now',
      secondaryChoiceLabel: 'Not Now',
    })
    expect(papelizSyncFakeEngine.fakeEngineCallNames).not.toContain('keepSyncHeldFileAsItIs')
    expect(papelizSyncFakeEngine.getSyncEngineSnapshot().syncLocalVaults[0]?.syncHeldFiles).toEqual([expect.objectContaining({ vaultFileRelativePath: 'Plan.md' })])
  })

  it('counts two notes and opens the next one after the open one, round again', async () => {
    const { papelizSyncFakeEngine } = startFakeEngineWithGardenVault()
    papelizSyncFakeEngine.isFakeHeldFileRestoreRefused = true
    await papelizSyncFakeEngine.holdFakeSyncFile(gardenVaultId, 'Shopping.md', 'emptied')
    await papelizSyncFakeEngine.holdFakeSyncFile(gardenVaultId, 'Plan.md', 'zero-filled')
    await vi.waitFor(() => expect(listPapelizNotesWaitingForChoice(readNoteChecksState(), gardenVaultId)).toEqual(['Plan.md', 'Shopping.md']))
    expect(describePapelizNotesToCheckCount(2)).toBe('2 Notes to Review')
    expect(pickPapelizNextNoteToCheck(['Plan.md', 'Shopping.md'], 'Week 48.md')).toBe('Plan.md')
    expect(pickPapelizNextNoteToCheck(['Plan.md', 'Shopping.md'], 'Plan.md')).toBe('Shopping.md')
    expect(pickPapelizNextNoteToCheck(['Plan.md', 'Shopping.md'], 'Shopping.md')).toBe('Plan.md')
    expect(pickPapelizNextNoteToCheck([], 'Plan.md')).toBeNull()
  })

  // A note cleared in Papeliz isn't held, so it shows nothing: Sync decides that, and the fake engine holds only what a
  // test tells it to. The real engine's test is in sync/papeliz-sync-desktop-folder-vault-held-files.sync-client.test.ts
  // ("the notes to check, from the real Sync engine on a desktop folder vault").

  it('counts and opens only what the file list shows: a held file in a hidden folder, or a picture, isn’t counted', async () => {
    const { papelizSyncFakeEngine, vaultFileBytesByPath } = startFakeEngineWithGardenVault()
    papelizSyncFakeEngine.isFakeHeldFileRestoreRefused = true
    vaultFileBytesByPath.set('.papeliz/vault.json', new TextEncoder().encode('{"name":"Garden"}'))
    vaultFileBytesByPath.set('pictures/bench.png', Uint8Array.from([137, 80, 78, 71]))
    for (const heldVaultFileRelativePath of ['Shopping.md', '.papeliz/vault.json', 'pictures/bench.png']) {
      await papelizSyncFakeEngine.holdFakeSyncFile(gardenVaultId, heldVaultFileRelativePath, 'emptied')
    }
    const listedVaultFileRelativePaths = new Set(['Shopping.md', 'Plan.md', 'Week 48.md'])
    expect(listPapelizNotesWaitingForChoice(readNoteChecksState(), gardenVaultId, listedVaultFileRelativePaths)).toEqual(['Shopping.md'])
  })
})

describe('a note brought back while it’s open here', () => {
  it('reads its file again, after Restore Note and after a bring-back by itself, so it shows the text that came back', async () => {
    vi.stubGlobal('window', globalThis)
    const notesReadAgain: string[] = []
    const noteChecksTestWorkspaceStore = create(() => ({
      openVault: { papelizVaultId: gardenVaultId, papelizVaultDisplayName: 'Garden', papelizVaultAdapter: {} },
      activeVaultNoteRelativePath: 'Shopping.md',
      openVaultNote: async () => undefined,
      readVaultNoteAgainAfterChangeHere: async (vaultNoteRelativePath: string) => {
        notesReadAgain.push(vaultNoteRelativePath)
      },
    }))
    startPapelizNoteChecksWorkspaceWatch(noteChecksTestWorkspaceStore as unknown as typeof usePapelizWorkspaceStore)
    const { papelizSyncFakeEngine } = startFakeEngineWithGardenVault()
    await papelizSyncFakeEngine.holdFakeSyncFile(gardenVaultId, 'Shopping.md', 'emptied')
    expect(notesReadAgain).toEqual([])
    await getPapelizHeldNoteBack(gardenVaultId, 'Shopping.md')
    expect(notesReadAgain).toEqual(['Shopping.md'])
    await papelizSyncFakeEngine.holdFakeSyncFile(gardenVaultId, 'Plan.md', 'zero-filled')
    await vi.waitFor(() => expect(notesReadAgain).toEqual(['Shopping.md', 'Plan.md']))
    vi.unstubAllGlobals()
  })
})

describe('the notes to check’s words', () => {
  const papelizCodeWordPatterns = [/\bheld\b/i, /\bzero[- ]?filled\b/i, /\bsynced versions?\b/i, /\bunclean[- ]?stops?\b/i]
  const titleCaseSmallWords = new Set(['a', 'an', 'and', 'as', 'at', 'but', 'by', 'for', 'in', 'nor', 'of', 'on', 'or', 'the', 'to'])
  const isTitleCase = (titleWords: string) =>
    titleWords.split(/\s+/).every((titleWord, titleWordIndex) => {
      const bareWord = titleWord.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')
      return bareWord === '' || !/^\p{Ll}/u.test(bareWord) || (titleWordIndex > 0 && titleCaseSmallWords.has(bareWord))
    })

  it('say each notice in its final words, in Title Case and at most two sentences, with none of Papeliz’s own terms', () => {
    expect(papelizNoteCheckNoticeWords.emptied.noteCheckTitle).toBe('Note Emptied by Another App')
    expect(papelizNoteCheckNoticeWords['damaged-by-power-cut'].noteCheckTitle).toBe('Note Damaged by Power Cut')
    expect(papelizNoteCheckNoticeWords['damaged-by-power-cut'].noteCheckSentence).toBe('A working copy is available on your other devices.')
    expect(papelizNoteCheckNoticeWords['brought-back-after-power-cut'].noteCheckTitle).toBe('Note Restored After Power Cut')
    expect(papelizNoteCheckNoticeWords['brought-back-after-power-cut'].noteCheckSentence).toBe('Sync restored this note using the copy from your other devices.')
    expect(papelizNoteCheckNoticeWords['newer-changes']).toMatchObject({
      noteCheckTitle: 'Newer Changes Found',
      noteCheckSentence: 'Papeliz stopped while saving, so choose which version to keep.',
      primaryChoiceLabel: 'Use Newer Changes',
      secondaryChoiceLabel: 'Keep Saved Version',
    })
    for (const noticeWords of Object.values(papelizNoteCheckNoticeWords)) {
      for (const shownWords of [noticeWords.noteCheckTitle, noticeWords.noteCheckSentence, noticeWords.primaryChoiceLabel, noticeWords.secondaryChoiceLabel ?? '']) {
        for (const papelizCodeWordPattern of papelizCodeWordPatterns) expect(shownWords).not.toMatch(papelizCodeWordPattern)
      }
      for (const titledWords of [noticeWords.noteCheckTitle, noticeWords.primaryChoiceLabel, noticeWords.secondaryChoiceLabel ?? '']) expect(isTitleCase(titledWords), titledWords).toBe(true)
      expect(noticeWords.noteCheckSentence.split(/(?<=[.!?])\s+/).length).toBeLessThanOrEqual(2)
      expect(isTitleCase(noticeWords.noteCheckSentence), noticeWords.noteCheckSentence).toBe(false)
    }
  })
})
