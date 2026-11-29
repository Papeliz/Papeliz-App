import { describe, expect, it } from 'vitest'
import type { PapelizSyncStatusReading, PapelizSyncVaultHistoryVersionReading } from './papeliz-sync-engine-contract'
import {
  countPapelizSyncPassphraseCharacters,
  describePapelizSyncAccountBannedText,
  describePapelizSyncActionFailure,
  describePapelizSyncCopyKeptUntilClause,
  describePapelizSyncDay,
  describePapelizSyncDayWithFullMonth,
  describePapelizSyncDeletedCopyLineDetail,
  describePapelizSyncEndedPlanNoticeDetail,
  describePapelizSyncHeldCopyPhrase,
  describePapelizSyncFileCount,
  describePapelizSyncMissingFilesNotice,
  describePapelizSyncNoteConflictsNotice,
  describePapelizSyncNoteConflictsNoticeTitle,
  describePapelizSyncNoteOldVersionDeleteConfirm,
  describePapelizSyncNoteOldVersionDeletion,
  describePapelizSyncNoteVersionDetail,
  describePapelizSyncNotJustNowFailure,
  describePapelizSyncOldVersionCount,
  describePapelizSyncPlanCardName,
  describePapelizSyncPlanDetailLines,
  describePapelizSyncPlanPriceAndStorage,
  describePapelizSyncStatusForStatusBar,
  describePapelizSyncStoragePlaceLine,
  describePapelizSyncVaultHistoryDay,
  describePapelizSyncVaultHistoryDeletion,
  describePapelizSyncVaultHistorySpace,
  describePapelizSyncVaultHistoryVersionDetail,
  describePapelizSyncVaultRestoreConfirm,
  describePapelizSyncVaultRestoreDone,
  describePapelizSyncWaitingForSyncNowTitle,
  describePapelizSyncWaitingForSyncNowWord,
  formatPapelizSyncByteSize,
  formatPapelizSyncFreePlanPrice,
  formatPapelizSyncPriceInMinorUnits,
  describePapelizSyncPlanYearlySaving,
  describePapelizSyncYearlySavingBadge,
  describePapelizSyncYearlySavingInMonths,
  describePapelizSyncYearlySavingWhyTitle,
  readPapelizSyncPlanYearlySavings,
  papelizSyncFreshSignInWords,
  papelizSyncPlanPriceDisplayLocale,
  groupPapelizSyncVaultHistoryVersionsByDay,
  introducePapelizSyncMissingFilesDialog,
  isPapelizSyncNotJustNowFailure,
  isPapelizSyncPassphraseLongEnough,
  isPapelizSyncWaitingSyncingSoon,
  papelizSyncAccountBannedWords,
  papelizSyncDeletedCopyLineTitle,
  papelizSyncChangeEncryptionWaitsWords,
  papelizSyncEndedPlanNoticeTitle,
  papelizSyncLockedNoticeWords,
  papelizSyncMissingFilesNoticeTitle,
  papelizSyncNoteConflictsNoticeWords,
  papelizSyncPaymentFailedNoticeWords,
  papelizSyncForgottenVaultPassphraseWords,
  papelizSyncMissingFilesDialogWords,
  papelizSyncNoteOldVersionsWords,
  papelizSyncSignedOutLine,
  papelizSyncStorageFullNoticeWords,
  papelizSyncStoragePlaceDescriptions,
  papelizSyncSyncingSoonTitle,
  papelizSyncSyncingSoonWord,
  papelizSyncPauseOnThisDeviceConfirmWords,
  papelizSyncPauseOnThisDeviceWords,
  papelizSyncPausedNoticeWords,
  papelizSyncOpenVaultUpToDateTitle,
  papelizSyncVaultEncryptionRowWords,
  papelizSyncVaultEncryptionKindDisplayNames,
  papelizSyncVaultEncryptionKindReaderLines,
  papelizSyncVaultHistoryAgeChoices,
  papelizSyncVaultHistoryFreeUpSpaceWords,
  papelizSyncVaultHistoryWords,
  papelizSyncVaultPassphraseChangeCurrentAskedLine,
  papelizSyncVaultPassphraseChangedElsewhereWords,
  papelizSyncVaultPassphraseChangeIntro,
  papelizSyncVaultPassphraseNotRecoverableLine,
  papelizSyncVaultSyncModeWords,
  ratePapelizSyncPassphraseStrength,
  readPapelizSyncVaultHistoryDeletedBeforeTime,
  titlePapelizSyncMissingFilesDeleteConfirm,
  titlePapelizSyncMissingFilesDialog,
  titlePapelizSyncNoteOldVersionsDialog,
  titlePapelizSyncVaultHistoryDialog,
  readPapelizSyncDeletedCopyAt,
} from './papeliz-sync-screen-words'

const testCurrentTime = new Date(2026, 9, 30, 15, 0).getTime()

describe('the Sync passphrase rule', () => {
  it('needs 12 characters, counted after NFC as the engine counts them', () => {
    expect(isPapelizSyncPassphraseLongEnough('eleven-char')).toBe(false)
    expect(isPapelizSyncPassphraseLongEnough('twelve-chars')).toBe(true)
    // "é" typed as e + a combining accent is one character once composed.
    const decomposedAccentedPassphrase = 'é'.repeat(11)
    expect(decomposedAccentedPassphrase.length).toBe(22)
    expect(countPapelizSyncPassphraseCharacters(decomposedAccentedPassphrase)).toBe(11)
    expect(isPapelizSyncPassphraseLongEnough(decomposedAccentedPassphrase)).toBe(false)
    expect(isPapelizSyncPassphraseLongEnough(`${decomposedAccentedPassphrase}x`)).toBe(true)
    // A character outside the Basic Multilingual Plane counts once, not as two UTF-16 units.
    expect(isPapelizSyncPassphraseLongEnough('🌊'.repeat(11))).toBe(false)
    expect(isPapelizSyncPassphraseLongEnough('🌊'.repeat(12))).toBe(true)
  })

  it('rates longer and more varied passphrases higher, and anything under the minimum as too short', () => {
    expect(ratePapelizSyncPassphraseStrength('short')).toBe(0)
    expect(ratePapelizSyncPassphraseStrength('aaaaaaaaaaaa')).toBe(1)
    expect(ratePapelizSyncPassphraseStrength('maple river cloud lantern')).toBe(4)
    expect(ratePapelizSyncPassphraseStrength('Maple7river!')).toBe(3)
  })
})

describe('encryption, vault by vault', () => {
  it('names both kinds, End-to-End capitalised, and says in one line what each does', () => {
    expect(papelizSyncVaultEncryptionKindDisplayNames).toEqual({ standard: 'Standard', 'end-to-end': 'End-to-End' })
    expect(papelizSyncVaultEncryptionKindReaderLines).toEqual({
      standard: 'Your vault syncs with encryption managed automatically, so no additional passphrase is required.',
      'end-to-end': 'Your vault is encrypted using a passphrase you create, ensuring only you can unlock and access its contents.',
    })
  })

  it('says on the Sync page only which encryption the open vault uses', () => {
    expect(papelizSyncVaultEncryptionRowWords.encryptionRowTitle).toBe('Encryption')
    expect(papelizSyncVaultEncryptionRowWords).toEqual({
      encryptionRowTitle: 'Encryption',
      encryptionRowDetail: 'Protect your vault with your preferred encryption method.',
      encryptionKindSwitchLabel: 'Encryption',
    })
    expect(papelizSyncOpenVaultUpToDateTitle).toBe('Up to Date')
  })

  it('names the one Pause/Resume button, its confirm, and the paused notice', () => {
    expect([papelizSyncPauseOnThisDeviceWords.pauseButtonLabel, papelizSyncPauseOnThisDeviceWords.resumeButtonLabel]).toEqual(['Pause Sync', 'Resume Sync'])
    expect(papelizSyncPauseOnThisDeviceConfirmWords).toEqual({
      pauseConfirmTitle: 'Pause Sync on This Device?',
      pauseConfirmLine: 'Changes you make on this device won’t sync until you resume syncing.',
      resumeConfirmTitle: 'Resume Sync on This Device?',
      resumeConfirmLine: 'Changes on this device will start syncing, along with changes from your other devices.',
      confirmButtonLabel: 'Confirm',
      cancelButtonLabel: 'Cancel',
    })
    expect(papelizSyncPausedNoticeWords).toEqual({
      pausedNoticeTitle: 'Sync Paused on This Device',
      pausedNoticeLine: 'Your changes are only available on this device until you resume sync.',
    })
  })

  it('says what Change passphrase keeps, and asks the current one, or the newer one set elsewhere, when needed', () => {
    expect(`${papelizSyncVaultPassphraseChangeCurrentAskedLine} ${papelizSyncVaultPassphraseChangeIntro}`).toBe(
      'Enter the current passphrase, then the new one twice. Devices that already have this vault keep working; nothing uploads again.',
    )
    expect(papelizSyncVaultPassphraseChangedElsewhereWords).toContain('Enter the passphrase it set as the current one')
  })

  it('says Forgot it? the same way wherever an End-to-end vault’s passphrase is asked', () => {
    const { forgottenPassphraseOpening, removeFromSyncLinkLabel, forgottenPassphraseEnding } = papelizSyncForgottenVaultPassphraseWords
    expect(`${forgottenPassphraseOpening} ${removeFromSyncLinkLabel}${forgottenPassphraseEnding}`).toBe(
      'Forgot it? Papeliz can’t recover it. Remove the vault from Sync, then turn Sync on again from a device that still has the notes.',
    )
  })

  it('says an End-to-end passphrase can’t be recovered', () => {
    expect(papelizSyncVaultPassphraseNotRecoverableLine).toMatch(/^Papeliz can’t recover it\./)
  })
})

describe('the storage place', () => {
  it('says "Stored in the EU" for Europe, as the website does, and names every other place', () => {
    expect(describePapelizSyncStoragePlaceLine('eu')).toBe('Stored in the EU')
    expect(describePapelizSyncStoragePlaceLine('apac')).toBe('Stored in Asia-Pacific')
    expect(describePapelizSyncStoragePlaceLine('enam')).toBe('Stored in Eastern North America')
    expect(describePapelizSyncStoragePlaceLine('wnam')).toBe('Stored in Western North America')
    expect(describePapelizSyncStoragePlaceLine('oc')).toBe('Stored in Oceania')
  })

  it('marks only Europe as held in the EU jurisdiction, and promises nothing more', () => {
    const storagePlacesInEuJurisdiction = papelizSyncStoragePlaceDescriptions
      .filter((storagePlaceDescription) => storagePlaceDescription.isStoragePlaceInEuJurisdiction)
      .map((storagePlaceDescription) => storagePlaceDescription.papelizSyncStoragePlace)
    expect(storagePlacesInEuJurisdiction).toEqual(['eu'])
    for (const storagePlaceDescription of papelizSyncStoragePlaceDescriptions) {
      expect(describePapelizSyncStoragePlaceLine(storagePlaceDescription.papelizSyncStoragePlace)).not.toMatch(/guarantee/i)
    }
  })
})

describe('the plans', () => {
  const examplePaidPlanLimits = {
    syncStorageByteLimit: 100e9,
    syncedVaultLimit: 5,
    syncFilesPerVaultLimit: 250_000,
    syncLargestFileByteLimit: 1e9,
    syncNoteHistoryMonthCount: 12,
    syncNoteHistoryDayCount: 360,
    syncAttachmentHistoryDayCount: 14,
    syncConnectedDeviceLimit: 'unlimited' as const,
  }
  const exampleFreePlanLimits = {
    syncStorageByteLimit: 10e6,
    syncedVaultLimit: 1,
    syncFilesPerVaultLimit: 10_000,
    syncLargestFileByteLimit: 5e6,
    syncNoteHistoryMonthCount: 0,
    syncNoteHistoryDayCount: 7,
    syncAttachmentHistoryDayCount: 7,
    syncConnectedDeviceLimit: 2,
  }

  it('puts the price for a month and the storage on the card, with "per month" and no "billed yearly"', () => {
    expect(describePapelizSyncPlanPriceAndStorage('$4', examplePaidPlanLimits)).toBe('$4 per month · 100 GB')
    expect(describePapelizSyncPlanPriceAndStorage(formatPapelizSyncFreePlanPrice('USD', 'en-US'), exampleFreePlanLimits)).toBe('$0 per month · 10 MB')
    // A build without the engine knows no price: the storage alone.
    expect(describePapelizSyncPlanPriceAndStorage(null, exampleFreePlanLimits)).toBe('10 MB')
  })

  it('names each plan on its card and in its tooltip as a Sync plan', () => {
    expect(describePapelizSyncPlanCardName('free')).toBe('Sync Free')
    expect(describePapelizSyncPlanCardName('standard')).toBe('Sync Standard')
    expect(describePapelizSyncPlanCardName('plus')).toBe('Sync Plus')
    expect(describePapelizSyncPlanCardName('pro')).toBe('Sync Pro')
  })

  it('lists the details in the plan’s tooltip, one short line each, in decimal units, as the plans count them', () => {
    expect(describePapelizSyncPlanDetailLines(examplePaidPlanLimits)).toEqual([
      '100 GB storage',
      '5 synced vaults',
      'Unlimited devices',
      '1 GB per file',
      'Notes: 12 months of history',
      'Attachments: 2 weeks of history',
    ])
    expect(describePapelizSyncPlanDetailLines(exampleFreePlanLimits)).toContain('Up to 2 devices')
    expect(describePapelizSyncPlanDetailLines({ ...exampleFreePlanLimits, syncConnectedDeviceLimit: 1 })).toEqual([
      '10 MB storage',
      '1 synced vault',
      'Up to 1 device',
      '5 MB per file',
      'Notes: 7 days of history',
      'Attachments: 7 days of history',
    ])
    expect(describePapelizSyncPlanDetailLines({ ...examplePaidPlanLimits, syncNoteHistoryMonthCount: 1, syncNoteHistoryDayCount: 30 })).toContain('Notes: 1 month of history')
    // Short enough for one line each in the 288 px tip.
    for (const planDetailLine of describePapelizSyncPlanDetailLines(examplePaidPlanLimits)) expect(planDetailLine.length).toBeLessThanOrEqual(32)
    expect(formatPapelizSyncByteSize(24.31e9)).toBe('24.3 GB')
    expect(formatPapelizSyncByteSize(512)).toBe('512 B')
  })

  it('counts files the same way everywhere: "1 file", "2 files"', () => {
    expect(describePapelizSyncFileCount(0)).toBe('0 files')
    expect(describePapelizSyncFileCount(1)).toBe('1 file')
    expect(describePapelizSyncFileCount(1482)).toBe('1,482 files')
  })

  it('shows the price exactly as the engine gives it, and Free at 0 in the same currency, without cents', () => {
    expect(describePapelizSyncPlanPriceAndStorage('0.00 XTS', examplePaidPlanLimits)).toBe('0.00 XTS per month · 100 GB')
    expect(formatPapelizSyncFreePlanPrice('USD', 'en-US')).toBe('$0')
    expect(formatPapelizSyncFreePlanPrice('EUR', 'de-DE')).toMatch(/^0\s€$/)
  })

  it('writes Free the US way with no locale given, as the engine writes the paid plans: "$0", never "US$0" or "0 $US"', () => {
    expect(papelizSyncPlanPriceDisplayLocale).toBe('en-US')
    expect(formatPapelizSyncFreePlanPrice('USD')).toBe('$0')
  })
})

describe('the Yearly badge’s sums', () => {
  const testPlanLimits = {
    syncStorageByteLimit: 1,
    syncedVaultLimit: 1,
    syncFilesPerVaultLimit: 1,
    syncLargestFileByteLimit: 1,
    syncNoteHistoryMonthCount: 1,
    syncNoteHistoryDayCount: 30,
    syncAttachmentHistoryDayCount: 30,
    syncConnectedDeviceLimit: 'unlimited' as const,
  }
  // Today's prices in US cents, as the price table holds them (Standard, Plus, Pro; monthly, then a year).
  const todaysUsdPlanOffers = (
    [
      ['standard', 500, 4800],
      ['plus', 1000, 9600],
      ['pro', 2000, 19_200],
    ] as const
  ).flatMap(([syncPlanName, monthlyPriceInCents, yearlyPriceInCents]) =>
    (['monthly', 'yearly'] as const).map((syncBillingPeriod) => ({
      syncPlanName,
      syncBillingPeriod,
      syncDisplayPrice: '',
      syncDisplayPricePerMonth: '',
      syncPriceCurrencyCode: 'USD',
      syncPriceInMinorUnits: syncBillingPeriod === 'monthly' ? monthlyPriceInCents : yearlyPriceInCents,
      syncVisiblePlanLimits: testPlanLimits,
    })),
  )

  it('writes a price from its number the US way: whole dollars without cents, otherwise two decimals', () => {
    expect(formatPapelizSyncPriceInMinorUnits(1600, 'USD')).toBe('$16')
    expect(formatPapelizSyncPriceInMinorUnits(19_200, 'USD')).toBe('$192')
    expect(formatPapelizSyncPriceInMinorUnits(450, 'USD')).toBe('$4.50')
    expect(formatPapelizSyncPriceInMinorUnits(1600, 'XTS')).toBe('XTS 16')
  })

  it('makes the website’s sums from today’s prices, so the badge and the table read as the pricing page does', () => {
    const syncPlanYearlySavings = readPapelizSyncPlanYearlySavings(todaysUsdPlanOffers)
    const formatted = syncPlanYearlySavings.map((syncPlanYearlySaving) => [
      syncPlanYearlySaving.syncPlanName,
      formatPapelizSyncPriceInMinorUnits(syncPlanYearlySaving.monthlyBilledPriceForMonth, 'USD'),
      formatPapelizSyncPriceInMinorUnits(syncPlanYearlySaving.monthlyBilledPriceForTwelveMonths, 'USD'),
      formatPapelizSyncPriceInMinorUnits(syncPlanYearlySaving.yearlyBilledPriceForMonth, 'USD'),
      formatPapelizSyncPriceInMinorUnits(syncPlanYearlySaving.yearlyBilledPriceForTwelveMonths, 'USD'),
      formatPapelizSyncPriceInMinorUnits(syncPlanYearlySaving.yearlySaving, 'USD'),
      describePapelizSyncYearlySavingInMonths(syncPlanYearlySaving),
    ])
    // The website's What You Pay Monthly, What You Pay Yearly and Why Yearly Saves You 3 Months, row by row.
    expect(formatted).toEqual([
      ['standard', '$5', '$60', '$4', '$48', '$12', '3 months at $4'],
      ['plus', '$10', '$120', '$8', '$96', '$24', '3 months at $8'],
      ['pro', '$20', '$240', '$16', '$192', '$48', '3 months at $16'],
    ])
    expect(describePapelizSyncYearlySavingBadge(syncPlanYearlySavings[2]!.yearlyMonthsSaved)).toBe('Save 3 Months')
    expect(describePapelizSyncYearlySavingWhyTitle(3)).toBe('Why Yearly Saves You 3 Months?')
    // The website's plain-text twin of the table, for one plan.
    expect(describePapelizSyncPlanYearlySaving(syncPlanYearlySavings[2]!)).toBe('Pro: $20 a month billed monthly, $16 a month billed yearly. You save $48 a year, which is 3 months at $16.')
  })

  it('counts the months saved to a tenth, and leaves out a plan not offered on both periods', () => {
    const [unevenSaving] = readPapelizSyncPlanYearlySavings([
      { ...todaysUsdPlanOffers[0]!, syncPriceInMinorUnits: 500 },
      { ...todaysUsdPlanOffers[1]!, syncPriceInMinorUnits: 5000 },
    ])
    // $60 less $50 is $10, at $4.1666… a month: 2.4 months.
    expect(unevenSaving?.yearlyMonthsSaved).toBe(2.4)
    expect(readPapelizSyncPlanYearlySavings([todaysUsdPlanOffers[0]!])).toEqual([])
    expect(describePapelizSyncYearlySavingBadge(1)).toBe('Save 1 Month')
  })
})

describe('the status bar', () => {
  const describeStatus = (syncVaultStatus: PapelizSyncStatusReading) => describePapelizSyncStatusForStatusBar(syncVaultStatus, null, null, testCurrentTime)

  it('has a word for every sync state', () => {
    expect(describeStatus({ syncStatusKind: 'synced', syncLastSyncedAt: testCurrentTime - 5 * 60_000 })).toMatchObject({
      syncStatusWord: 'Synced',
      syncStatusTitle: 'Synced 5 minutes ago',
      isSyncStatusAttention: false,
    })
    expect(describeStatus({ syncStatusKind: 'syncing', syncingFileCount: 3 }).syncStatusWord).toBe('Syncing 3…')
    expect(describeStatus({ syncStatusKind: 'offline', syncWaitingFileCount: 2 }).syncStatusWord).toBe('Offline · 2 waiting')
    expect(describeStatus({ syncStatusKind: 'offline', syncWaitingFileCount: 0 }).syncStatusWord).toBe('Offline')
    expect(describeStatus({ syncStatusKind: 'to-settle', syncClashToSettleCount: 1 })).toMatchObject({
      syncStatusWord: 'Sync: 1 to Review',
      syncStatusTitle: '1 note has changes to the same lines on different devices. Open Sync to review it.',
      isSyncStatusAttention: true,
    })
    expect(describeStatus({ syncStatusKind: 'to-settle', syncClashToSettleCount: 3 })).toMatchObject({
      syncStatusWord: 'Sync: 3 to Review',
      syncStatusTitle: '3 notes have changes to the same lines on different devices. Open Sync to review them.',
    })
    expect(describeStatus({ syncStatusKind: 'paused-on-this-device', syncWaitingFileCount: 4 })).toMatchObject({
      syncStatusWord: 'Sync Paused',
      syncStatusTitle: 'Sync is paused on this device. 4 changes won’t sync until you resume syncing.',
    })
    expect(describeStatus({ syncStatusKind: 'subscription-ended', syncReadOnlyUntil: testCurrentTime + 86_400_000 })).toMatchObject({
      syncStatusWord: 'Sync ended',
      isSyncStatusAttention: true,
    })
    expect(describeStatus({ syncStatusKind: 'locked' })).toMatchObject({ syncStatusWord: 'Sync locked', isSyncStatusAttention: true })
    expect(describeStatus({ syncStatusKind: 'signed-out' })).toMatchObject({ syncStatusWord: 'Sync signed out', isSyncStatusAttention: true })
    expect(describeStatus({ syncStatusKind: 'account-banned' })).toMatchObject({ syncStatusIconKind: 'closed', syncStatusWord: 'Sync Closed', isSyncStatusAttention: true })
  })

  it('says an ended plan’s days: read until, then kept until and deleted; held, only kept until and deleted', () => {
    const readOnlyEndDay = describePapelizSyncDay(testCurrentTime + 28 * 86_400_000, testCurrentTime)
    const deletionDay = describePapelizSyncDay(testCurrentTime + 88 * 86_400_000, testCurrentTime)
    const readOnlyStatus: PapelizSyncStatusReading = { syncStatusKind: 'subscription-ended', syncReadOnlyUntil: testCurrentTime + 28 * 86_400_000 }
    expect(
      describePapelizSyncStatusForStatusBar(readOnlyStatus, null, null, testCurrentTime, {
        syncSubscriptionState: 'ended-read-only',
        syncSyncedCopyDeletedAt: testCurrentTime + 88 * 86_400_000,
      }).syncStatusTitle,
    ).toBe(`Your Sync subscription ended. The synced copy can be read until ${readOnlyEndDay}, and kept until ${deletionDay}, then deleted; your notes on this device are untouched.`)
    // Before the account is read, only the read-only end.
    expect(describeStatus(readOnlyStatus).syncStatusTitle).toBe(`Your Sync subscription ended. The synced copy can be read until ${readOnlyEndDay}; your notes on this device are untouched.`)

    // Held: its read-only end is past, so the title says when it's deleted rather than that day.
    const heldStatus: PapelizSyncStatusReading = { syncStatusKind: 'subscription-ended', syncReadOnlyUntil: testCurrentTime - 2 * 86_400_000 }
    const heldDeletionDay = describePapelizSyncDay(testCurrentTime + 58 * 86_400_000, testCurrentTime)
    const heldTitle = describePapelizSyncStatusForStatusBar(heldStatus, null, null, testCurrentTime, {
      syncSubscriptionState: 'ended-held',
      syncSyncedCopyDeletedAt: testCurrentTime + 58 * 86_400_000,
    }).syncStatusTitle
    expect(heldTitle).toBe(`Your Sync subscription ended. The synced copy is kept until ${heldDeletionDay}, then deleted; your notes on this device are untouched.`)
    expect(heldTitle).not.toContain('can be read')
    expect(describeStatus(heldStatus).syncStatusTitle).toBe('Your Sync subscription ended. The synced copy is kept for a while, then deleted; your notes on this device are untouched.')
  })

  it('names why changes wait, and promises none are lost', () => {
    const waitingStatus = (syncWaitingReason: Extract<PapelizSyncStatusReading, { syncStatusKind: 'waiting' }>['syncWaitingReason'], syncResumesAt: number | null = null) =>
      describeStatus({ syncStatusKind: 'waiting', syncWaitingFileCount: 12, syncWaitingReason, syncResumesAt })
    // Past a hidden limit it only syncs soon: no word says a limit was reached.
    for (const hiddenLimitWaitingReason of ['pacing-to-allowance', 'limit-reached'] as const) {
      expect(waitingStatus(hiddenLimitWaitingReason, testCurrentTime + 10 * 60_000)).toEqual({
        syncStatusIconKind: 'waiting',
        syncStatusWord: 'Syncing soon',
        syncStatusTitle: 'Syncing soon. Your changes are saved on this device; none are lost.',
        isSyncStatusAttention: false,
      })
    }
    expect(waitingStatus('waiting-for-sync-now')).toMatchObject({
      syncStatusWord: '12 to sync',
      syncStatusTitle: '12 changes wait on this device until you press Sync Now.',
      isSyncStatusAttention: false,
    })
    expect(waitingStatus('over-storage')).toMatchObject({ syncStatusWord: 'Sync: storage full', isSyncStatusAttention: true })
    expect(waitingStatus('paused-for-maintenance')).toMatchObject({ syncStatusWord: 'Sync paused', isSyncStatusAttention: false })
    expect(waitingStatus('account-paused')).toMatchObject({ syncStatusWord: 'Sync paused', isSyncStatusAttention: true })
    expect(waitingStatus('vault-file-list-full')).toMatchObject({ syncStatusWord: 'Sync: file list full', isSyncStatusAttention: true })
    expect(waitingStatus('vault-file-list-full').syncStatusTitle).toContain('This vault’s file list is full')
    for (const syncWaitingReason of ['pacing-to-allowance', 'limit-reached', 'over-storage', 'paused-for-maintenance', 'account-paused', 'vault-file-list-full'] as const) {
      expect(waitingStatus(syncWaitingReason).syncStatusTitle).toContain('none are lost')
    }
  })

  it('says how many synced files are missing here, and that they are still on Sync', () => {
    expect(describeStatus({ syncStatusKind: 'files-missing', syncMissingFileCount: 14 })).toEqual({
      syncStatusIconKind: 'files-missing',
      syncStatusWord: 'Sync: 14 missing',
      syncStatusTitle: '14 synced files are missing from this device. They’re still on Sync, and nothing is deleted until you choose what to do.',
      isSyncStatusAttention: true,
    })
    expect(describeStatus({ syncStatusKind: 'files-missing', syncMissingFileCount: 1 }).syncStatusTitle).toMatch(/^1 synced file is missing/)
  })

  it('counts a first upload as it goes', () => {
    expect(describePapelizSyncStatusForStatusBar({ syncStatusKind: 'syncing', syncingFileCount: 1362 }, 120, 1482, testCurrentTime).syncStatusWord).toBe('Syncing 120 of 1,482…')
  })
})

describe('Confirm It’s You', () => {
  it('asks for a recent sign-in in one professional sentence, with "sign-in" kept whole on one line', () => {
    expect(papelizSyncFreshSignInWords.freshSignInLine).toBe('To finalize this change, we need a recent sign‑in to confirm it’s you.')
    expect(papelizSyncFreshSignInWords.freshSignInTurnOnSyncLine).toBe('To turn on Sync for this vault, we need a recent sign‑in to confirm it’s you.')
    // A non-breaking hyphen (U+2011), never the plain one a line may break at.
    for (const freshSignInSentence of [papelizSyncFreshSignInWords.freshSignInLine, papelizSyncFreshSignInWords.freshSignInTurnOnSyncLine]) {
      expect(freshSignInSentence).not.toContain('sign-in')
    }
  })
})

describe('a closed (banned) account', () => {
  it('says it is closed, why, when the synced copy goes and that the notes stay, with Terms linking to its Chargebacks section', () => {
    expect(describePapelizSyncAccountBannedText()).toBe(
      'This Sync account is closed. A payment was charged back, which breaks the Terms. Its synced copy is deleted 30 days after it was closed. The notes on this device stay, and Papeliz keeps working without Sync.',
    )
    expect(papelizSyncAccountBannedWords.bannedTermsLinkLabel).toBe('Terms')
    expect(papelizSyncAccountBannedWords.bannedTermsChargebacksUrl).toBe('https://papeliz.com/terms/#chargebacks')
    expect(papelizSyncAccountBannedWords.signOutButtonLabel).toBe('Sign Out')
  })

  it('offers nothing to buy, sign in to again or retry, and names no price', () => {
    const accountBannedSentences = [
      ...Object.values(papelizSyncAccountBannedWords),
      describePapelizSyncAccountBannedText(),
      describePapelizSyncStatusForStatusBar({ syncStatusKind: 'account-banned' }, null, null, testCurrentTime).syncStatusTitle,
    ]
    for (const accountBannedSentence of accountBannedSentences) {
      expect(accountBannedSentence).not.toMatch(/subscribe|sign in|try again|retry|sync now|\bplans?\b|\bprice|\$|€|£/i)
    }
  })

  it('shows Sync closed in the status bar and says the notes stay', () => {
    expect(describePapelizSyncStatusForStatusBar({ syncStatusKind: 'account-banned' }, null, null, testCurrentTime)).toEqual({
      syncStatusIconKind: 'closed',
      syncStatusWord: 'Sync Closed',
      syncStatusTitle: 'This Sync account is closed. The notes on this device stay; open Sync to see why.',
      isSyncStatusAttention: true,
    })
  })

  it('names an action refused for a closed account, with no time to try again', () => {
    expect(
      describePapelizSyncActionFailure({ syncActionOutcome: 'failed', syncActionFailureKind: 'account-banned', syncActionFailureMessage: 'closed', syncRetryAt: null }, testCurrentTime),
    ).toBe('This Sync account is closed. The notes on this device stay.')
  })

  it('names an action that needs a plan', () => {
    expect(
      describePapelizSyncActionFailure({ syncActionOutcome: 'failed', syncActionFailureKind: 'subscription-required', syncActionFailureMessage: 'no plan', syncRetryAt: null }, testCurrentTime),
    ).toBe('This needs a Sync plan.')
  })
})

describe('the note conflicts notice', () => {
  it('says how many notes changed in the same lines, as a title, a count and Review', () => {
    expect(describePapelizSyncNoteConflictsNoticeTitle(1)).toBe('Conflict Found')
    expect(describePapelizSyncNoteConflictsNoticeTitle(3)).toBe('Conflicts Found')
    expect(papelizSyncNoteConflictsNoticeWords.reviewButtonLabel).toBe('Review')
    expect(describePapelizSyncNoteConflictsNotice(1)).toBe('1 note has changes to the same lines on different devices, so you need to review it and choose which version to keep.')
    expect(describePapelizSyncNoteConflictsNotice(3)).toBe('3 notes have changes to the same lines on different devices, so you need to review them and choose which version to keep.')
    expect(describePapelizSyncNoteConflictsNotice(1200)).toMatch(/^1,200 notes have /)
  })
})

describe('the missing-files dialog', () => {
  it('says the files are still on Sync and what each choice does', () => {
    expect(titlePapelizSyncMissingFilesDialog(14)).toBe('14 Synced Files Are Missing Here')
    expect(titlePapelizSyncMissingFilesDialog(1)).toBe('1 Synced File Is Missing Here')
    expect(introducePapelizSyncMissingFilesDialog(14, 'Field Notes')).toBe('They were gone from “Field Notes” when it opened on this device. They’re still on Sync, and nothing has been deleted.')
    expect(introducePapelizSyncMissingFilesDialog(1, 'Field Notes')).toBe('It was gone from “Field Notes” when it opened on this device. It’s still on Sync, and nothing has been deleted.')
    expect(papelizSyncMissingFilesDialogWords.downloadAgainChoiceText).toBe('puts them back on this device, from Sync.')
    expect(papelizSyncMissingFilesDialogWords.deletedChoiceText).toBe('removes them from Sync and from your other devices, which move them to their trash.')
    expect(titlePapelizSyncMissingFilesDeleteConfirm(14)).toBe('Delete 14 Files from Sync?')
    expect(papelizSyncMissingFilesNoticeTitle).toBe('Missing Files Detected')
    expect(describePapelizSyncMissingFilesNotice(14)).toBe('14 synced files from this vault are missing on this device but remain safely stored in Sync.')
    expect(describePapelizSyncMissingFilesNotice(1)).toBe('1 synced file from this vault is missing on this device but remains safely stored in Sync.')
    expect(describePapelizSyncMissingFilesNotice(1200)).toBe('1,200 synced files from this vault are missing on this device but remain safely stored in Sync.')
    expect(papelizSyncMissingFilesDialogWords.noticeButtonLabel).toBe('Review Missing Files…')
  })
})

describe('counting old versions', () => {
  it('says one old version or many', () => {
    expect(describePapelizSyncOldVersionCount(1)).toBe('1 old version')
    expect(describePapelizSyncOldVersionCount(260)).toBe('260 old versions')
  })
})

// Pack sync's screens: the sync mode, waiting past a hidden limit, a vault's version history and its
// restore, a note's old versions, and Free Up Space by date.

const packSyncTestCurrentTime = new Date(2026, 10, 16, 15, 0).getTime()
const testHourMilliseconds = 60 * 60_000
const testDayMilliseconds = 24 * testHourMilliseconds

function exampleVaultHistoryVersion(syncVaultVersionSavedAt: number, vaultHistoryVersionFields: Partial<PapelizSyncVaultHistoryVersionReading> = {}): PapelizSyncVaultHistoryVersionReading {
  return {
    papelizSyncVaultVersionId: `example-version-${syncVaultVersionSavedAt}`,
    syncVaultVersionSavedAt,
    syncVaultVersionDeviceName: 'Phone',
    isSyncVaultVersionFromThisDevice: false,
    syncVaultVersionChangedFileCount: 3,
    syncVaultVersionRestoredFromSavedAt: null,
    ...vaultHistoryVersionFields,
  }
}

// Every sentence these screens can show, for the checks that cover all of them.
function listEverySyncHistoryAndModeSentence(): string[] {
  const exampleVersion = exampleVaultHistoryVersion(packSyncTestCurrentTime - 2 * testDayMilliseconds)
  return [
    ...Object.values(papelizSyncVaultSyncModeWords),
    papelizSyncSyncingSoonWord,
    papelizSyncSyncingSoonTitle,
    describePapelizSyncWaitingForSyncNowWord(3),
    describePapelizSyncWaitingForSyncNowTitle(3),
    describePapelizSyncNotJustNowFailure(null, packSyncTestCurrentTime),
    describePapelizSyncNotJustNowFailure(packSyncTestCurrentTime + 10 * 60_000, packSyncTestCurrentTime),
    ...Object.values(papelizSyncVaultHistoryWords).flatMap((vaultHistoryWord) => (typeof vaultHistoryWord === 'string' ? [vaultHistoryWord] : vaultHistoryWord)),
    titlePapelizSyncVaultHistoryDialog('Work'),
    describePapelizSyncVaultHistoryVersionDetail(exampleVersion, packSyncTestCurrentTime),
    ...describePapelizSyncVaultRestoreConfirm('Work', exampleVersion.syncVaultVersionSavedAt, packSyncTestCurrentTime),
    describePapelizSyncVaultRestoreDone('Work', exampleVersion.syncVaultVersionSavedAt, packSyncTestCurrentTime),
    ...Object.values(papelizSyncVaultHistoryFreeUpSpaceWords),
    describePapelizSyncVaultHistorySpace({ syncDeletedVaultVersionCount: 260, syncFreedStoredByteLength: 21.3e6 }, 'Work', packSyncTestCurrentTime - 30 * testDayMilliseconds, packSyncTestCurrentTime),
    describePapelizSyncVaultHistoryDeletion({ syncDeletedVaultVersionCount: 260, syncFreedStoredByteLength: 21.3e6 }),
    describePapelizSyncNoteOldVersionDeletion({ syncOldVersionCount: 2, syncFreedStoredByteLength: 3072 }),
  ]
}

describe('Sync mode and Sync Now', () => {
  it('names the switch Sync Automatically, with one line for both modes, since the switch says which is on', () => {
    expect(papelizSyncVaultSyncModeWords.syncModeSwitchTitle).toBe('Sync Automatically')
    expect(papelizSyncVaultSyncModeWords.syncModeDetail).toBe('Automatically sync your vault as you make changes.')
    expect(papelizSyncVaultSyncModeWords.syncNowButtonLabel).toBe('Sync Now')
  })

  it('counts the changes waiting for Sync Now', () => {
    expect(describePapelizSyncWaitingForSyncNowWord(1)).toBe('1 to sync')
    expect(describePapelizSyncWaitingForSyncNowWord(1482)).toBe('1,482 to sync')
    expect(describePapelizSyncWaitingForSyncNowTitle(1)).toBe('1 change waits on this device until you press Sync Now.')
    expect(describePapelizSyncWaitingForSyncNowTitle(4)).toBe('4 changes wait on this device until you press Sync Now.')
  })
})

describe('Waiting past a hidden limit', () => {
  it('reads both hidden-limit reasons as syncing soon, and no other reason', () => {
    expect(isPapelizSyncWaitingSyncingSoon('pacing-to-allowance')).toBe(true)
    expect(isPapelizSyncWaitingSyncingSoon('limit-reached')).toBe(true)
    for (const otherWaitingReason of ['over-storage', 'paused-for-maintenance', 'account-paused', 'vault-file-list-full', 'waiting-for-sync-now'] as const) {
      expect(isPapelizSyncWaitingSyncingSoon(otherWaitingReason)).toBe(false)
    }
    expect(papelizSyncSyncingSoonWord).toBe('Syncing soon')
  })

  it('says when to try again, never that a limit was reached', () => {
    expect(isPapelizSyncNotJustNowFailure('limit-reached')).toBe(true)
    expect(isPapelizSyncNotJustNowFailure('offline')).toBe(false)
    expect(describePapelizSyncNotJustNowFailure(null, packSyncTestCurrentTime)).toBe('Not just now. Try again in a moment.')
    expect(describePapelizSyncNotJustNowFailure(packSyncTestCurrentTime + 10 * 60_000, packSyncTestCurrentTime)).toMatch(/^Not just now\. Try again at .+\.$/)
  })

  it('never says limit, allowance or reached anywhere in these screens', () => {
    for (const syncHistoryAndModeSentence of listEverySyncHistoryAndModeSentence()) {
      expect(syncHistoryAndModeSentence).not.toMatch(/limit|allowance|reached/i)
    }
  })
})

describe('Vault version history', () => {
  it('titles the dialog with the vault, and the restore confirm asks to bring the vault back as it was then', () => {
    expect(titlePapelizSyncVaultHistoryDialog('Work')).toBe('Version History of “Work”')
    expect(papelizSyncVaultHistoryWords.restoreConfirmTitle).toBe('Restore This Vault as It Was Then?')
  })

  it('says what Restore does, and keeps what is kept in the intro’s ⓘ', () => {
    expect(papelizSyncVaultHistoryWords.vaultHistoryIntro).toBe('Restore puts the whole vault back as it was then, on every device.')
    expect(papelizSyncVaultHistoryWords.vaultHistoryKeptInfoTitle).toBe('What’s kept')
    expect(papelizSyncVaultHistoryWords.vaultHistoryKeptInfoLines).toEqual(['Every sync for the last hour', 'Then one an hour for a week', 'Then one a day'])
  })

  it('groups the versions by day, newest first: Today, Yesterday, then dates', () => {
    const vaultHistoryVersions = [
      exampleVaultHistoryVersion(packSyncTestCurrentTime - 10 * 60_000),
      exampleVaultHistoryVersion(packSyncTestCurrentTime - 2 * testHourMilliseconds),
      exampleVaultHistoryVersion(packSyncTestCurrentTime - testDayMilliseconds),
      exampleVaultHistoryVersion(packSyncTestCurrentTime - 3 * testDayMilliseconds),
      exampleVaultHistoryVersion(packSyncTestCurrentTime - 400 * testDayMilliseconds),
    ]
    const vaultHistoryDayGroups = groupPapelizSyncVaultHistoryVersionsByDay(vaultHistoryVersions, packSyncTestCurrentTime)
    expect(vaultHistoryDayGroups.map((vaultHistoryDayGroup) => vaultHistoryDayGroup.vaultHistoryDayLabel)).toEqual([
      'Today',
      'Yesterday',
      describePapelizSyncVaultHistoryDay(packSyncTestCurrentTime - 3 * testDayMilliseconds, packSyncTestCurrentTime),
      describePapelizSyncVaultHistoryDay(packSyncTestCurrentTime - 400 * testDayMilliseconds, packSyncTestCurrentTime),
    ])
    expect(vaultHistoryDayGroups[0]?.vaultHistoryDayVersions).toHaveLength(2)
    expect(vaultHistoryDayGroups[3]?.vaultHistoryDayLabel).toBe(describePapelizSyncDay(packSyncTestCurrentTime - 400 * testDayMilliseconds, packSyncTestCurrentTime))
  })

  it('says where each version came from and what it changed, or what it restored', () => {
    expect(describePapelizSyncVaultHistoryVersionDetail(exampleVaultHistoryVersion(packSyncTestCurrentTime), packSyncTestCurrentTime)).toBe('On Phone · 3 files changed')
    expect(describePapelizSyncVaultHistoryVersionDetail(exampleVaultHistoryVersion(packSyncTestCurrentTime, { syncVaultVersionChangedFileCount: 1, syncVaultVersionDeviceName: null }), packSyncTestCurrentTime)).toBe(
      'On a device · 1 file changed',
    )
    expect(describePapelizSyncVaultHistoryVersionDetail(exampleVaultHistoryVersion(packSyncTestCurrentTime, { syncVaultVersionChangedFileCount: null }), packSyncTestCurrentTime)).toBe('On Phone')
    expect(
      describePapelizSyncVaultHistoryVersionDetail(exampleVaultHistoryVersion(packSyncTestCurrentTime, { syncVaultVersionRestoredFromSavedAt: packSyncTestCurrentTime - 3 * testDayMilliseconds }), packSyncTestCurrentTime),
    ).toMatch(/^Restored from .+ · On Phone$/)
    expect(describePapelizSyncVaultHistoryVersionDetail(exampleVaultHistoryVersion(packSyncTestCurrentTime, { isSyncVaultVersionFromThisDevice: true }), packSyncTestCurrentTime)).toBe(
      'On this device · 3 files changed',
    )
  })

  it('confirms a restore by saying what goes back, on every device, and that the vault as it is now is kept', () => {
    const [vaultRestoreLine, vaultKeptLine] = describePapelizSyncVaultRestoreConfirm('Work', packSyncTestCurrentTime - 3 * testDayMilliseconds, packSyncTestCurrentTime)
    expect(vaultRestoreLine).toMatch(/^Every file in “Work” goes back to how it was on .+ at .+, on every device\. Files added since then move to the trash\.$/)
    expect(vaultKeptLine).toBe('The vault as it is now is kept in its history, so you can restore it too.')
    expect(describePapelizSyncVaultRestoreConfirm('Work', packSyncTestCurrentTime - testHourMilliseconds, packSyncTestCurrentTime)[0]).toContain('how it was today at ')
    expect(describePapelizSyncVaultRestoreDone('Work', packSyncTestCurrentTime - testHourMilliseconds, packSyncTestCurrentTime)).toMatch(/^Restored “Work” as it was today at .+\.$/)
  })
})

describe('A note’s old versions', () => {
  it('titles its window Version History, as the vault’s, with Current on the newest version', () => {
    expect(titlePapelizSyncNoteOldVersionsDialog()).toBe('Version History')
    expect(papelizSyncNoteOldVersionsWords.currentVersionBadge).toBe('Current')
  })

  it('says where each version came from and its size', () => {
    expect(describePapelizSyncNoteVersionDetail('Phone', false, false, 2048)).toBe('On Phone · 2 KB')
    expect(describePapelizSyncNoteVersionDetail('Home Laptop', true, false, 2048)).toBe('On This Device · 2 KB')
    expect(describePapelizSyncNoteVersionDetail(null, false, false, 1024)).toBe('On a device · 1 KB')
    expect(describePapelizSyncNoteVersionDetail('Phone', false, true, 0)).toBe('Deleted · 0 B')
  })

  it('confirms deleting one version or all of them, keeping the newest', () => {
    expect(describePapelizSyncNoteOldVersionDeleteConfirm('one-version', packSyncTestCurrentTime - testHourMilliseconds, 2, 'Welcome', packSyncTestCurrentTime)).toMatch(
      /^The version from .+ is deleted from Sync on every device\. The newest version stays/,
    )
    expect(describePapelizSyncNoteOldVersionDeleteConfirm('every-old-version', null, 1, 'Welcome', packSyncTestCurrentTime)).toMatch(/^Its one old version is deleted/)
    expect(describePapelizSyncNoteOldVersionDeleteConfirm('every-old-version', null, 2, 'Welcome', packSyncTestCurrentTime)).toMatch(/^All 2 old versions of “Welcome” are deleted/)
  })

  it('says what a delete freed, and that storage drops once Sync clears it', () => {
    expect(describePapelizSyncNoteOldVersionDeletion({ syncOldVersionCount: 0, syncFreedStoredByteLength: 0 })).toBe('There were no old versions to delete.')
    expect(describePapelizSyncNoteOldVersionDeletion({ syncOldVersionCount: 2, syncFreedStoredByteLength: 3072 })).toBe(
      'Deleted 2 old versions, freeing 3.1 KB. Storage used goes down once Sync has cleared them.',
    )
    expect(describePapelizSyncNoteOldVersionDeletion({ syncOldVersionCount: 1, syncFreedStoredByteLength: 0 })).toMatch(/no storage was freed\.$/)
  })
})

describe('Free Up Space by date', () => {
  it('offers 30 days, 90 days, a year and all', () => {
    expect(papelizSyncVaultHistoryAgeChoices.map((vaultHistoryAgeChoice) => vaultHistoryAgeChoice.vaultHistoryAgeChoiceLabel)).toEqual(['Over 30 Days', 'Over 90 Days', 'Over a Year', 'All'])
  })

  it('counts each choice’s date from the start of that day, and All has none', () => {
    const thirtyDaysBefore = readPapelizSyncVaultHistoryDeletedBeforeTime(30, packSyncTestCurrentTime)
    expect(thirtyDaysBefore).toBe(new Date(2026, 9, 17).getTime())
    expect(readPapelizSyncVaultHistoryDeletedBeforeTime(30, packSyncTestCurrentTime + 5 * testHourMilliseconds)).toBe(thirtyDaysBefore)
    expect(readPapelizSyncVaultHistoryDeletedBeforeTime(365, packSyncTestCurrentTime)).toBe(new Date(2025, 10, 16).getTime())
    expect(readPapelizSyncVaultHistoryDeletedBeforeTime(null, packSyncTestCurrentTime)).toBeNull()
  })

  it('says what a choice deletes and frees, naming the vault and the date', () => {
    const thirtyDaysBefore = readPapelizSyncVaultHistoryDeletedBeforeTime(30, packSyncTestCurrentTime)
    const thirtyDaysBeforeDay = describePapelizSyncDay(thirtyDaysBefore ?? 0, packSyncTestCurrentTime)
    expect(describePapelizSyncVaultHistorySpace({ syncDeletedVaultVersionCount: 260, syncFreedStoredByteLength: 21.3e6 }, 'Work', thirtyDaysBefore, packSyncTestCurrentTime)).toBe(
      `Deletes 260 old versions of “Work” saved before ${thirtyDaysBeforeDay} and frees 21.3 MB.`,
    )
    expect(describePapelizSyncVaultHistorySpace({ syncDeletedVaultVersionCount: 412, syncFreedStoredByteLength: 38.4e6 }, 'Work', null, packSyncTestCurrentTime)).toBe(
      'Deletes all 412 old versions of “Work” and frees 38.4 MB.',
    )
    expect(describePapelizSyncVaultHistorySpace({ syncDeletedVaultVersionCount: 0, syncFreedStoredByteLength: 0 }, 'Work', thirtyDaysBefore, packSyncTestCurrentTime)).toBe(
      `“Work” has no old versions saved before ${thirtyDaysBeforeDay} to delete.`,
    )
    expect(describePapelizSyncVaultHistorySpace({ syncDeletedVaultVersionCount: 3, syncFreedStoredByteLength: 0 }, 'Work', null, packSyncTestCurrentTime)).toMatch(/frees no storage\.$/)
  })

  it('says what it deleted, and that storage drops once Sync clears it', () => {
    expect(describePapelizSyncVaultHistoryDeletion({ syncDeletedVaultVersionCount: 260, syncFreedStoredByteLength: 21.3e6 })).toBe(
      'Deleted 260 old versions, freeing 21.3 MB. Storage used goes down once Sync has cleared them.',
    )
    expect(describePapelizSyncVaultHistoryDeletion({ syncDeletedVaultVersionCount: 0, syncFreedStoredByteLength: 0 })).toBe('There were no old versions to delete.')
  })
})

describe('an ended plan’s synced copy', () => {
  const deletionTime = testCurrentTime + 88 * 86_400_000

  it('says when a read-only copy is kept until and deleted, and nothing while Sync hasn’t said', () => {
    expect(describePapelizSyncCopyKeptUntilClause(deletionTime, testCurrentTime)).toBe(`, and kept until ${describePapelizSyncDay(deletionTime, testCurrentTime)}, then deleted`)
    expect(describePapelizSyncCopyKeptUntilClause(null, testCurrentTime)).toBe('')
    expect(describePapelizSyncHeldCopyPhrase(deletionTime, testCurrentTime)).toBe(`The synced copy is kept until ${describePapelizSyncDay(deletionTime, testCurrentTime)}, then deleted`)
    expect(describePapelizSyncHeldCopyPhrase(null, testCurrentTime)).toBe('The synced copy is kept for a while, then deleted')
  })

  it('says the Sync page’s ended-plan notice as one sentence with the day that matters now, its month in full, and no deletion day', () => {
    const readOnlyUntil = testCurrentTime + 28 * 86_400_000
    const readOnlyDay = describePapelizSyncDayWithFullMonth(readOnlyUntil, testCurrentTime)
    const deletionDay = describePapelizSyncDayWithFullMonth(deletionTime, testCurrentTime)
    expect(papelizSyncEndedPlanNoticeTitle).toBe('Your Subscription Has Ended')
    expect(
      describePapelizSyncEndedPlanNoticeDetail({ syncSubscriptionState: 'ended-read-only', syncReadOnlyUntil: readOnlyUntil, syncSyncedCopyDeletedAt: deletionTime }, testCurrentTime),
    ).toBe(`Your synced data will remain accessible in read-only mode until ${readOnlyDay}.`)
    expect(describePapelizSyncEndedPlanNoticeDetail({ syncSubscriptionState: 'ended-read-only', syncReadOnlyUntil: null, syncSyncedCopyDeletedAt: null }, testCurrentTime)).toBe(
      'Your synced data will remain accessible in read-only mode.',
    )
    expect(describePapelizSyncEndedPlanNoticeDetail({ syncSubscriptionState: 'ended-held', syncReadOnlyUntil: null, syncSyncedCopyDeletedAt: deletionTime }, testCurrentTime)).toBe(
      `Your synced data will be retained until ${deletionDay}.`,
    )
    expect(describePapelizSyncEndedPlanNoticeDetail({ syncSubscriptionState: 'ended-held', syncReadOnlyUntil: null, syncSyncedCopyDeletedAt: null }, testCurrentTime)).toBe(
      'Your synced data will be retained for now.',
    )
  })

  it('writes a notice’s day with the month in full, and the year only when it isn’t this one', () => {
    const sameYearDay = new Date(2026, 11, 20, 12).getTime()
    const nextYearDay = new Date(2027, 0, 19, 12).getTime()
    expect(describePapelizSyncDayWithFullMonth(sameYearDay, testCurrentTime)).toBe(new Intl.DateTimeFormat(undefined, { month: 'long', day: 'numeric' }).format(sameYearDay))
    expect(describePapelizSyncDayWithFullMonth(nextYearDay, testCurrentTime)).toBe(
      new Intl.DateTimeFormat(undefined, { month: 'long', day: 'numeric', year: 'numeric' }).format(nextYearDay),
    )
  })

  it('titles the locked and failed-payment notices, and says why Change Encryption… waits', () => {
    expect(papelizSyncLockedNoticeWords).toEqual({
      lockedNoticeTitle: 'Vault Is Locked on This Device',
      lockedNoticeLine: 'This vault uses End-to-End Encryption and requires your passphrase to unlock and resume syncing.',
    })
    expect(papelizSyncPaymentFailedNoticeWords).toEqual({
      paymentFailedNoticeTitle: 'Your Payment Was Unsuccessful',
      paymentFailedNoticeLine: 'Your recent payment could not be processed. Please update your payment method to continue syncing.',
      updatePaymentButtonLabel: 'Update Payment',
    })
    expect(papelizSyncChangeEncryptionWaitsWords).toEqual({
      changeEncryptionWaitsTitle: 'Sync Vault Before Changing Encryption',
      changeEncryptionWaitsLine: 'This vault has unsynced changes that must be synced before you can modify its encryption settings.',
      cancelButtonLabel: 'Cancel',
      syncNowButtonLabel: 'Sync Now',
    })
  })

  it('says a full storage as a title, then what happens to changes meanwhile', () => {
    expect(papelizSyncStorageFullNoticeWords).toEqual({
      storageFullTitle: 'Your Sync Storage Is Full',
      storageFullDetail: 'Changes you make will remain on this device and start syncing automatically once you free up enough storage or upgrade your current plan.',
    })
  })

  it('asks a signed-out person to sign in to start syncing', () => {
    expect(papelizSyncSignedOutLine).toBe('Sign in to your account to start syncing your vaults across your devices.')
  })

  it('reads the day it was deleted only for an account with no subscription, not closed, whose day has passed', () => {
    const deletedThreeDaysAgo = testCurrentTime - 3 * 86_400_000
    expect(readPapelizSyncDeletedCopyAt({ syncSubscriptionState: 'not-subscribed', syncSyncedCopyDeletedAt: deletedThreeDaysAgo }, false, testCurrentTime)).toBe(deletedThreeDaysAgo)
    expect(readPapelizSyncDeletedCopyAt({ syncSubscriptionState: 'not-subscribed', syncSyncedCopyDeletedAt: testCurrentTime + 86_400_000 }, false, testCurrentTime)).toBeNull()
    expect(readPapelizSyncDeletedCopyAt({ syncSubscriptionState: 'not-subscribed', syncSyncedCopyDeletedAt: null }, false, testCurrentTime)).toBeNull()
    expect(readPapelizSyncDeletedCopyAt({ syncSubscriptionState: 'ended-held', syncSyncedCopyDeletedAt: deletedThreeDaysAgo }, false, testCurrentTime)).toBeNull()
    expect(readPapelizSyncDeletedCopyAt({ syncSubscriptionState: 'active', syncSyncedCopyDeletedAt: deletedThreeDaysAgo }, false, testCurrentTime)).toBeNull()
    expect(readPapelizSyncDeletedCopyAt({ syncSubscriptionState: 'not-subscribed', syncSyncedCopyDeletedAt: deletedThreeDaysAgo }, true, testCurrentTime)).toBeNull()
  })

  it('says it was deleted on that day, and that the notes on the devices are untouched', () => {
    const deletedThreeDaysAgo = testCurrentTime - 3 * 86_400_000
    expect(`${papelizSyncDeletedCopyLineTitle}${describePapelizSyncDeletedCopyLineDetail(deletedThreeDaysAgo, testCurrentTime)}`).toBe(
      `Your synced copy was deleted on ${describePapelizSyncDay(deletedThreeDaysAgo, testCurrentTime)}, after your subscription ended. The notes on your devices are untouched.`,
    )
  })
})
