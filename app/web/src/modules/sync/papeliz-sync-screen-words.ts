import type {
  PapelizSyncAccountReading,
  PapelizSyncSignInFailureReason,
  PapelizSyncActionFailureKind,
  PapelizSyncActionOutcome,
  PapelizSyncBillingPeriod,
  PapelizSyncOldVersionDeletionReading,
  PapelizSyncPaidPlanName,
  PapelizSyncPlanChangeReading,
  PapelizSyncPlanName,
  PapelizSyncPlanOfferReading,
  PapelizSyncSignInMethod,
  PapelizSyncStatusReading,
  PapelizSyncStoragePlace,
  PapelizSyncVaultEncryptionKind,
  PapelizSyncVaultHistoryDeletionReading,
  PapelizSyncVaultHistoryVersionReading,
  PapelizSyncVisiblePlanLimits,
  PapelizSyncWaitingReason,
} from './papeliz-sync-engine-contract'
import { papelizSyncUnlimitedConnectedDeviceLimit } from './papeliz-sync-engine-contract'

// The words Papeliz Sync's screens use, kept apart from the screens so tests can read them.

export const papelizSyncPlanDisplayNames: Record<PapelizSyncPlanName, string> = {
  free: 'Free',
  standard: 'Standard',
  plus: 'Plus',
  pro: 'Pro',
}

// A plan's name on its card on the Plans tab and as its info tip's title: "Sync Pro".
export function describePapelizSyncPlanCardName(syncPlanName: PapelizSyncPlanName): string {
  return `Sync ${papelizSyncPlanDisplayNames[syncPlanName]}`
}

// A synced vault's kind, as each screen names it, and set-up's one line under each choice on what it does.
export const papelizSyncVaultEncryptionKindDisplayNames: Record<PapelizSyncVaultEncryptionKind, string> = {
  standard: 'Standard',
  'end-to-end': 'End-to-End',
}

export const papelizSyncVaultEncryptionKindReaderLines: Record<PapelizSyncVaultEncryptionKind, string> = {
  standard: 'Your vault syncs with encryption managed automatically, so no additional passphrase is required.',
  'end-to-end': 'Your vault is encrypted using a passphrase you create, ensuring only you can unlock and access its contents.',
}

// The open vault's Encryption row: what it is for, then a Standard / End-to-End switch that says which one the vault
// uses. Choosing the other opens the same change as Change Encryption… in the vault's Manage menu.
export const papelizSyncVaultEncryptionRowWords = {
  encryptionRowTitle: 'Encryption',
  encryptionRowDetail: 'Protect your vault with your preferred encryption method.',
  encryptionKindSwitchLabel: 'Encryption',
} as const

// The open vault's status row, first in its box, once it is up to date: this title over when it last synced.
export const papelizSyncOpenVaultUpToDateTitle = 'Up to Date'

// The Sync page's foot: one button that pauses Sync on this device while it syncs and resumes it while paused. Its
// title says the rest.
export const papelizSyncPauseOnThisDeviceWords = {
  pauseButtonLabel: 'Pause Sync',
  pauseButtonTitle: 'Pause Sync on this device. Your other devices go on syncing.',
  resumeButtonLabel: 'Resume Sync',
  resumeButtonTitle: 'Resume Sync on this device.',
} as const

// Pressing Pause Sync or Resume Sync asks first.
export const papelizSyncPauseOnThisDeviceConfirmWords = {
  pauseConfirmTitle: 'Pause Sync on This Device?',
  pauseConfirmLine: 'Changes you make on this device won’t sync until you resume syncing.',
  resumeConfirmTitle: 'Resume Sync on This Device?',
  resumeConfirmLine: 'Changes on this device will start syncing, along with changes from your other devices.',
  confirmButtonLabel: 'Confirm',
  cancelButtonLabel: 'Cancel',
} as const

// The notice while Sync is paused on this device: a title line, a thin line, then what that means.
export const papelizSyncPausedNoticeWords = {
  pausedNoticeTitle: 'Sync Paused on This Device',
  pausedNoticeLine: 'Your changes are only available on this device until you resume sync.',
} as const

// An End-to-end vault's passphrase can't be recovered: forgetting it means Remove from Sync.
export const papelizSyncVaultPassphraseNotRecoverableLine =
  'Papeliz can’t recover it. If you forget it, the vault can only be removed from Sync and synced again from a device that still has the notes.'

// Where an End-to-end vault's passphrase is asked, one "Forgot it?" line: its middle is the link to Remove from Sync.
export const papelizSyncForgottenVaultPassphraseWords = {
  forgottenPassphraseOpening: 'Forgot it? Papeliz can’t recover it.',
  removeFromSyncLinkLabel: 'Remove the vault from Sync',
  forgottenPassphraseEnding: ', then turn Sync on again from a device that still has the notes.',
} as const

// Change passphrase, for any End-to-end vault: the vault's key stays the same, only its wrap changes.
// Without the key on this device, the current passphrase opens it first.
export const papelizSyncVaultPassphraseChangeIntro =
  'Devices that already have this vault keep working; nothing uploads again.'
export const papelizSyncVaultPassphraseChangeCurrentAskedLine = 'Enter the current passphrase, then the new one twice.'

// Another device changed the passphrase after this one read the vault: the next try reads it again,
// so a current passphrase typed here has to be the one that device set.
export const papelizSyncVaultPassphraseChangedElsewhereWords =
  'Another device changed this vault’s passphrase just now. Enter the passphrase it set as the current one, then try again.'

export const papelizSyncSignInMethodDisplayNames: Record<PapelizSyncSignInMethod, string> = {
  'email-code': 'Signed in with an email code',
  google: 'Signed in with Google',
  apple: 'Signed in with Apple',
}

export interface PapelizSyncStoragePlaceDescription {
  papelizSyncStoragePlace: PapelizSyncStoragePlace
  storagePlaceDisplayName: string
  // Europe's account and vault objects, its files bucket and its account database are each made in the EU
  // jurisdiction. The other places are where the data is made and stays, by location, with no jurisdiction.
  isStoragePlaceInEuJurisdiction: boolean
}

export const papelizSyncStoragePlaceDescriptions: readonly PapelizSyncStoragePlaceDescription[] = [
  { papelizSyncStoragePlace: 'enam', storagePlaceDisplayName: 'Eastern North America', isStoragePlaceInEuJurisdiction: false },
  { papelizSyncStoragePlace: 'wnam', storagePlaceDisplayName: 'Western North America', isStoragePlaceInEuJurisdiction: false },
  { papelizSyncStoragePlace: 'eu', storagePlaceDisplayName: 'Europe', isStoragePlaceInEuJurisdiction: true },
  { papelizSyncStoragePlace: 'apac', storagePlaceDisplayName: 'Asia-Pacific', isStoragePlaceInEuJurisdiction: false },
  { papelizSyncStoragePlace: 'oc', storagePlaceDisplayName: 'Oceania', isStoragePlaceInEuJurisdiction: false },
]

export function describePapelizSyncStoragePlace(papelizSyncStoragePlace: PapelizSyncStoragePlace): PapelizSyncStoragePlaceDescription {
  return (
    papelizSyncStoragePlaceDescriptions.find((storagePlaceDescription) => storagePlaceDescription.papelizSyncStoragePlace === papelizSyncStoragePlace) ?? {
      papelizSyncStoragePlace,
      storagePlaceDisplayName: papelizSyncStoragePlace,
      isStoragePlaceInEuJurisdiction: false,
    }
  )
}

// "Stored in Asia-Pacific"; Europe, held in the EU jurisdiction, reads "Stored in the EU", as the website says.
export function describePapelizSyncStoragePlaceLine(papelizSyncStoragePlace: PapelizSyncStoragePlace): string {
  const storagePlaceDescription = describePapelizSyncStoragePlace(papelizSyncStoragePlace)
  return storagePlaceDescription.isStoragePlaceInEuJurisdiction ? 'Stored in the EU' : `Stored in ${storagePlaceDescription.storagePlaceDisplayName}`
}

// Sizes in decimal units, as the plans count them: "10 GB", "24.3 GB", "512 KB".
export function formatPapelizSyncByteSize(syncByteLength: number): string {
  const byteSizeUnits = ['B', 'KB', 'MB', 'GB', 'TB'] as const
  let byteSizeValue = Math.max(0, syncByteLength)
  let byteSizeUnitIndex = 0
  while (byteSizeValue >= 1000 && byteSizeUnitIndex < byteSizeUnits.length - 1) {
    byteSizeValue /= 1000
    byteSizeUnitIndex += 1
  }
  const roundedByteSizeValue = byteSizeUnitIndex === 0 || byteSizeValue >= 100 ? Math.round(byteSizeValue) : Math.round(byteSizeValue * 10) / 10
  return `${roundedByteSizeValue.toLocaleString('en-US')} ${byteSizeUnits[byteSizeUnitIndex]}`
}

// "1 file", "1,482 files": one wording for every file count Sync shows.
export function describePapelizSyncFileCount(syncFileCount: number): string {
  return `${syncFileCount.toLocaleString('en-US')} ${syncFileCount === 1 ? 'file' : 'files'}`
}

// "1 old version", "260 old versions".
export function describePapelizSyncOldVersionCount(syncOldVersionCount: number): string {
  return `${syncOldVersionCount.toLocaleString('en-US')} old ${syncOldVersionCount === 1 ? 'version' : 'versions'}`
}

// A plan card's one line: its price for a month and its storage, what differs most between the plans:
// "$4 per month · 10 GB". With no price known (a build without the engine), the storage alone. The rest is
// in the plan's tooltip. The size keeps its number and unit together ("10 GB" never breaks between them) when a
// long price wraps the line.
export function describePapelizSyncPlanPriceAndStorage(syncDisplayPricePerMonth: string | null, syncVisiblePlanLimits: PapelizSyncVisiblePlanLimits): string {
  const syncStorageWords = formatPapelizSyncByteSize(syncVisiblePlanLimits.syncStorageByteLimit).replace(' ', ' ')
  return syncDisplayPricePerMonth === null ? syncStorageWords : `${syncDisplayPricePerMonth} per month · ${syncStorageWords}`
}

// Plan prices are written the US way in every browser ("$16", never "US$16" or "16 $US"), as the engine writes the
// paid plans' (papelizSyncPriceDisplayLocale in the sync protocol's plan prices).
export const papelizSyncPlanPriceDisplayLocale = 'en-US'

// Free's price, "$0", in the paid plans' currency, without cents, as the engine writes a whole-dollar price; the US way
// unless a caller passes other locales.
export function formatPapelizSyncFreePlanPrice(syncPriceCurrencyCode: string, displayLocales: string | readonly string[] = papelizSyncPlanPriceDisplayLocale): string {
  return new Intl.NumberFormat(displayLocales as string | string[], {
    style: 'currency',
    currency: syncPriceCurrencyCode,
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(0)
}

// "7 days", "2 weeks", "1 month", "12 months", as the help guide words a plan's version history.
function describePapelizSyncPlanHistoryLength(syncHistoryMonthCount: number, syncHistoryDayCount: number): string {
  if (syncHistoryMonthCount > 0) return `${syncHistoryMonthCount} ${syncHistoryMonthCount === 1 ? 'month' : 'months'}`
  if (syncHistoryDayCount > 7 && syncHistoryDayCount % 7 === 0) return `${syncHistoryDayCount / 7} weeks`
  return `${syncHistoryDayCount} ${syncHistoryDayCount === 1 ? 'day' : 'days'}`
}

// A plan's tooltip, one short point each, none wrapping: storage, synced vaults, devices, the largest file,
// and how long notes and attachments keep their old versions, all from the plan's own limits.
export function describePapelizSyncPlanDetailLines(syncVisiblePlanLimits: PapelizSyncVisiblePlanLimits): string[] {
  const { syncStorageByteLimit, syncedVaultLimit, syncConnectedDeviceLimit, syncLargestFileByteLimit } = syncVisiblePlanLimits
  return [
    `${formatPapelizSyncByteSize(syncStorageByteLimit)} storage`,
    `${syncedVaultLimit.toLocaleString('en-US')} synced ${syncedVaultLimit === 1 ? 'vault' : 'vaults'}`,
    syncConnectedDeviceLimit === papelizSyncUnlimitedConnectedDeviceLimit
      ? 'Unlimited devices'
      : `Up to ${syncConnectedDeviceLimit.toLocaleString('en-US')} ${syncConnectedDeviceLimit === 1 ? 'device' : 'devices'}`,
    `${formatPapelizSyncByteSize(syncLargestFileByteLimit)} per file`,
    `Notes: ${describePapelizSyncPlanHistoryLength(syncVisiblePlanLimits.syncNoteHistoryMonthCount, syncVisiblePlanLimits.syncNoteHistoryDayCount)} of history`,
    `Attachments: ${describePapelizSyncPlanHistoryLength(0, syncVisiblePlanLimits.syncAttachmentHistoryDayCount)} of history`,
  ]
}

// Plan changes for a live paid plan -------------------------------------------------------------------

export const papelizSyncBillingPeriodDisplayNames: Record<PapelizSyncBillingPeriod, string> = {
  monthly: 'Monthly',
  yearly: 'Yearly',
}

// An upgrade's price, as the website's plan cards show it: always the price for one month, large, with its currency
// ("$16" and "USD", unless the price already names it), then how it is billed. A year's total is never shown here.
export function describePapelizSyncUpgradePrice(
  syncDisplayPricePerMonth: string,
  syncPriceCurrencyCode: string,
  syncBillingPeriod: PapelizSyncBillingPeriod,
): { upgradePriceForMonth: string; upgradePriceCurrencyCode: string | null; upgradePriceBillingLine: string } {
  return {
    upgradePriceForMonth: syncDisplayPricePerMonth,
    upgradePriceCurrencyCode: syncDisplayPricePerMonth.includes(syncPriceCurrencyCode) ? null : syncPriceCurrencyCode,
    upgradePriceBillingLine: syncBillingPeriod === 'yearly' ? 'Per month, billed yearly' : 'Billed monthly',
  }
}

// A price from its number, as the engine writes the plans' prices: whole units without decimals ("$16", "$192"),
// otherwise the currency's own decimals ("$4.50"), the US way unless a caller passes other locales.
export function formatPapelizSyncPriceInMinorUnits(
  syncPriceInMinorUnits: number,
  syncPriceCurrencyCode: string,
  displayLocales: string | readonly string[] = papelizSyncPlanPriceDisplayLocale,
): string {
  const currencyFractionDigitCount = new Intl.NumberFormat(displayLocales as string | string[], { style: 'currency', currency: syncPriceCurrencyCode }).resolvedOptions().maximumFractionDigits ?? 2
  const minorUnitsPerUnit = 10 ** currencyFractionDigitCount
  const shownFractionDigitCount = syncPriceInMinorUnits % minorUnitsPerUnit === 0 ? 0 : currencyFractionDigitCount
  return new Intl.NumberFormat(displayLocales as string | string[], {
    style: 'currency',
    currency: syncPriceCurrencyCode,
    minimumFractionDigits: shownFractionDigitCount,
    maximumFractionDigits: shownFractionDigitCount,
  }).format(syncPriceInMinorUnits / minorUnitsPerUnit)
}

// What one paid plan costs billed monthly and billed yearly, and what yearly saves: the sums the website's pricing page
// makes, from the same prices. All amounts are in the currency's minor units.
export interface PapelizSyncPlanYearlySaving {
  syncPlanName: PapelizSyncPaidPlanName
  syncPriceCurrencyCode: string
  monthlyBilledPriceForMonth: number
  monthlyBilledPriceForTwelveMonths: number
  // The year spread over its 12 months, to the minor unit, as the plan list shows it.
  yearlyBilledPriceForMonth: number
  yearlyBilledPriceForTwelveMonths: number
  // Twelve months billed monthly, less a year billed yearly.
  yearlySaving: number
  // The saving counted in months at the yearly rate, to a tenth: $12 saved at $4 a month is 3 months.
  yearlyMonthsSaved: number
}

// Each paid plan offered on both billing periods, in the offers' order.
export function readPapelizSyncPlanYearlySavings(syncPlanOffers: readonly PapelizSyncPlanOfferReading[]): PapelizSyncPlanYearlySaving[] {
  const syncPlanYearlySavings: PapelizSyncPlanYearlySaving[] = []
  for (const monthlySyncPlanOffer of syncPlanOffers) {
    if (monthlySyncPlanOffer.syncBillingPeriod !== 'monthly') continue
    const yearlySyncPlanOffer = syncPlanOffers.find((syncPlanOffer) => syncPlanOffer.syncPlanName === monthlySyncPlanOffer.syncPlanName && syncPlanOffer.syncBillingPeriod === 'yearly')
    if (yearlySyncPlanOffer === undefined || yearlySyncPlanOffer.syncPriceInMinorUnits <= 0) continue
    const monthlyBilledPriceForTwelveMonths = monthlySyncPlanOffer.syncPriceInMinorUnits * 12
    const yearlySaving = monthlyBilledPriceForTwelveMonths - yearlySyncPlanOffer.syncPriceInMinorUnits
    syncPlanYearlySavings.push({
      syncPlanName: monthlySyncPlanOffer.syncPlanName,
      syncPriceCurrencyCode: monthlySyncPlanOffer.syncPriceCurrencyCode,
      monthlyBilledPriceForMonth: monthlySyncPlanOffer.syncPriceInMinorUnits,
      monthlyBilledPriceForTwelveMonths,
      yearlyBilledPriceForMonth: Math.round(yearlySyncPlanOffer.syncPriceInMinorUnits / 12),
      yearlyBilledPriceForTwelveMonths: yearlySyncPlanOffer.syncPriceInMinorUnits,
      yearlySaving,
      yearlyMonthsSaved: Math.round((yearlySaving / (yearlySyncPlanOffer.syncPriceInMinorUnits / 12)) * 10) / 10,
    })
  }
  return syncPlanYearlySavings
}

// The Yearly choice's badge and the table behind its ⓘ, in the website's words.
export function describePapelizSyncYearlySavingBadge(yearlyMonthsSaved: number): string {
  return `Save ${yearlyMonthsSaved} ${yearlyMonthsSaved === 1 ? 'Month' : 'Months'}`
}

export const papelizSyncYearlySavingTableWords = {
  monthlyTableTitle: 'What You Pay Monthly',
  monthlyTablePlanHeading: 'Plan: Monthly',
  yearlyTableTitle: 'What You Pay Yearly',
  yearlyTablePlanHeading: 'Plan: Yearly',
  forMonthHeading: 'Monthly',
  forTwelveMonthsHeading: '12 Months',
  savingHeading: 'You save',
  savingInMonthsHeading: 'Same as',
}

export function describePapelizSyncYearlySavingWhyTitle(yearlyMonthsSaved: number): string {
  return `Why Yearly Saves You ${yearlyMonthsSaved} ${yearlyMonthsSaved === 1 ? 'Month' : 'Months'}?`
}

// "3 months at $16".
export function describePapelizSyncYearlySavingInMonths(syncPlanYearlySaving: PapelizSyncPlanYearlySaving): string {
  const { yearlyMonthsSaved, yearlyBilledPriceForMonth, syncPriceCurrencyCode } = syncPlanYearlySaving
  return `${yearlyMonthsSaved} ${yearlyMonthsSaved === 1 ? 'month' : 'months'} at ${formatPapelizSyncPriceInMinorUnits(yearlyBilledPriceForMonth, syncPriceCurrencyCode)}`
}

// The table's plain-text twin for one plan, read with the price: "Pro: $20 a month billed monthly, $16 a month billed
// yearly. You save $48 a year, which is 3 months at $16."
export function describePapelizSyncPlanYearlySaving(syncPlanYearlySaving: PapelizSyncPlanYearlySaving): string {
  const formatPrice = (syncPriceInMinorUnits: number) => formatPapelizSyncPriceInMinorUnits(syncPriceInMinorUnits, syncPlanYearlySaving.syncPriceCurrencyCode)
  return `${papelizSyncPlanDisplayNames[syncPlanYearlySaving.syncPlanName]}: ${formatPrice(syncPlanYearlySaving.monthlyBilledPriceForMonth)} a month billed monthly, ${formatPrice(syncPlanYearlySaving.yearlyBilledPriceForMonth)} a month billed yearly. You save ${formatPrice(syncPlanYearlySaving.yearlySaving)} a year, which is ${describePapelizSyncYearlySavingInMonths(syncPlanYearlySaving)}.`
}

// "Plus, billed yearly".
export function describePapelizSyncPlanAndPeriod(syncPlanName: PapelizSyncPaidPlanName, syncBillingPeriod: PapelizSyncBillingPeriod): string {
  return `${papelizSyncPlanDisplayNames[syncPlanName]}, billed ${syncBillingPeriod}`
}

// The line over the plans while a downgrade waits: "Changes to Standard, billed monthly, on Dec 1."
export function describePapelizSyncWaitingPlanDowngrade(
  nextSyncPlanName: PapelizSyncPaidPlanName,
  nextSyncBillingPeriod: PapelizSyncBillingPeriod,
  syncPlanDowngradeAt: number,
  currentTime: number,
): string {
  return `Changes to ${describePapelizSyncPlanAndPeriod(nextSyncPlanName, nextSyncBillingPeriod)}, on ${describePapelizSyncDay(syncPlanDowngradeAt, currentTime)}.`
}

// A day in a sentence, kept on one line: its spaces become no-break spaces (U+00A0).
function keepPapelizSyncDayTogether(syncDayWords: string): string {
  return syncDayWords.replaceAll(' ', '\u00a0')
}

// What the plan change confirm knows of the account beyond the service's answer: the next billing day and the period
// paid now. Unknown, the lines don't name a day.
export interface PapelizSyncPlanChangeConfirmAccount {
  syncSubscriptionRenewsAt: number | null
  currentSyncBillingPeriod: PapelizSyncBillingPeriod | null
}

// The upgrade confirm on the current plan and period (the same plan's switch on its own period): nothing to change.
export const papelizSyncPlanChangeCurrentPlanWords = {
  currentPlanLine: 'This is your current plan.',
  currentPlanButtonLabel: 'Current Plan',
}

// The ⓘ beside an upgrade's billing line, which holds what happens and what is charged in full.
export const papelizSyncUpgradeBillingInfoWords = {
  billingInfoButtonLabel: 'How you’re charged',
  currentPlanBillingInfoLines: ['This is your current plan.', 'Nothing is charged or changed.'],
}

// The charge kept in view under an upgrade's price, in two parts: on a phone each takes its own row, so the line always
// takes two; on a computer they read as one row. The day is named only where the confirm's own lines name it.
export function describePapelizSyncUpgradeChargeRows(
  planChangeReading: PapelizSyncPlanChangeReading,
  currentTime: number,
  planChangeConfirmAccount: PapelizSyncPlanChangeConfirmAccount,
  isCurrentPlanChosen: boolean,
): readonly [string, string] {
  if (isCurrentPlanChosen) return [papelizSyncPlanChangeCurrentPlanWords.currentPlanLine, 'Nothing is charged today.']
  const { syncSubscriptionRenewsAt, currentSyncBillingPeriod } = planChangeConfirmAccount
  const isBillingPeriodKept = currentSyncBillingPeriod !== null && planChangeReading.nextSyncBillingPeriod === currentSyncBillingPeriod
  return [
    'You’re charged only the difference',
    isBillingPeriodKept && syncSubscriptionRenewsAt !== null
      ? `today, until ${keepPapelizSyncDayTogether(describePapelizSyncDay(syncSubscriptionRenewsAt, currentTime))}.`
      : 'today, for this billing period.',
  ]
}

// The green sash on a phone's upgrade confirm, which opens the savings table: its name for screen readers.
export function describePapelizSyncYearlySavingSashLabel(yearlyMonthsSaved: number): string {
  return `${describePapelizSyncYearlySavingBadge(yearlyMonthsSaved)}: what each plan costs monthly and yearly`
}

// The confirm's title, its lines and its button, before anything is charged or changed. They follow how the service
// bills a change: an upgrade starts at once and charges only the prorated difference today, then the new price from
// the next billing day, which doesn't move; a downgrade waits for the end of the period paid for and charges nothing.
// No line speaks of refunds. A change of billing period may move the billing day, so its line names none.
export function describePapelizSyncPlanChangeConfirm(
  planChangeReading: PapelizSyncPlanChangeReading,
  currentSyncPlanName: PapelizSyncPaidPlanName,
  currentTime: number,
  planChangeConfirmAccount: PapelizSyncPlanChangeConfirmAccount = { syncSubscriptionRenewsAt: null, currentSyncBillingPeriod: null },
): { planChangeConfirmTitle: string; planChangeConfirmLines: string[]; planChangeConfirmButtonLabel: string } {
  const nextPlanName = papelizSyncPlanDisplayNames[planChangeReading.nextSyncPlanName]
  const currentPlanName = papelizSyncPlanDisplayNames[currentSyncPlanName]
  switch (planChangeReading.syncPlanChangeKind) {
    case 'upgrade': {
      const { syncSubscriptionRenewsAt, currentSyncBillingPeriod } = planChangeConfirmAccount
      const isBillingPeriodKept = currentSyncBillingPeriod !== null && planChangeReading.nextSyncBillingPeriod === currentSyncBillingPeriod
      const upgradeChargeLine =
        isBillingPeriodKept && syncSubscriptionRenewsAt !== null
          ? (() => {
              const renewalDay = keepPapelizSyncDayTogether(describePapelizSyncDay(syncSubscriptionRenewsAt, currentTime))
              return `Today you’re charged only the difference for the days left until ${renewalDay}. From ${renewalDay}, you pay the price above.`
            })()
          : 'Today you’re charged only the difference for the rest of your current billing period. After that, you pay the price above at each renewal.'
      // The same plan on the other period: only how it is billed changes.
      if (planChangeReading.nextSyncPlanName === currentSyncPlanName) {
        return {
          planChangeConfirmTitle: `Switch ${nextPlanName} to ${papelizSyncBillingPeriodDisplayNames[planChangeReading.nextSyncBillingPeriod]}`,
          planChangeConfirmLines: [`You keep ${nextPlanName}, now billed ${planChangeReading.nextSyncBillingPeriod}.`, upgradeChargeLine],
          planChangeConfirmButtonLabel: 'Switch',
        }
      }
      return {
        planChangeConfirmTitle: `Upgrade to ${nextPlanName}`,
        planChangeConfirmLines: [`${nextPlanName} starts right away, with its higher limits.`, upgradeChargeLine],
        planChangeConfirmButtonLabel: 'Upgrade',
      }
    }
    case 'downgrade': {
      const changeDay =
        planChangeReading.syncPlanChangeTakesEffectAt === null ? null : keepPapelizSyncDayTogether(describePapelizSyncDay(planChangeReading.syncPlanChangeTakesEffectAt, currentTime))
      const planChangeConfirmLines = [
        changeDay === null ? `You keep ${currentPlanName} until the end of this billing period. Then ${nextPlanName} starts.` : `You keep ${currentPlanName} until ${changeDay}. Then ${nextPlanName} starts.`,
        changeDay === null ? `Nothing is charged today. Your next renewal is at the ${nextPlanName} price.` : `Nothing is charged today. From ${changeDay}, you pay the ${nextPlanName} price.`,
      ]
      if (planChangeReading.syncStorageOverByteLength > 0) {
        planChangeConfirmLines.push(
          `You’re using ${formatPapelizSyncByteSize(planChangeReading.syncStorageOverByteLength)} more than ${nextPlanName} allows. From ${changeDay ?? 'the end of this billing period'}, your changes won’t sync until you free enough space.`,
        )
      }
      if (planChangeReading.syncedVaultOverCount > 0) {
        const overVaultWords = planChangeReading.syncedVaultOverCount === 1 ? '1 more synced vault' : `${planChangeReading.syncedVaultOverCount.toLocaleString('en-US')} more synced vaults`
        planChangeConfirmLines.push(`You have ${overVaultWords} than ${nextPlanName} allows. They keep syncing, but you can’t add another until you’re under the limit.`)
      }
      return { planChangeConfirmTitle: `Downgrade to ${nextPlanName}?`, planChangeConfirmLines, planChangeConfirmButtonLabel: 'Downgrade' }
    }
    case 'downgrade-withdrawn':
      return {
        planChangeConfirmTitle: `Keep ${currentPlanName}?`,
        planChangeConfirmLines: ['Your waiting plan change is cancelled, and nothing is charged.'],
        planChangeConfirmButtonLabel: `Keep ${currentPlanName}`,
      }
  }
}

// A downgrade's confirm, fact by fact, each a short title and a line: when the smaller plan starts, what is charged,
// then how far over its limits the account is, in red. Past its storage, a change made here waits on this device and
// isn't backed up until it syncs, which the risk line says.
export type PapelizSyncDowngradeConfirmFactKind = 'plan-change-day' | 'charge' | 'storage-over' | 'vaults-over'

export interface PapelizSyncDowngradeConfirmFact {
  downgradeFactKind: PapelizSyncDowngradeConfirmFactKind
  downgradeFactTitle: string
  downgradeFactLine: string
}

export function describePapelizSyncDowngradeConfirmFacts(
  planChangeReading: Pick<PapelizSyncPlanChangeReading, 'nextSyncPlanName' | 'nextSyncBillingPeriod' | 'syncPlanChangeTakesEffectAt' | 'syncStorageOverByteLength' | 'syncedVaultOverCount'>,
  currentSyncPlanName: PapelizSyncPaidPlanName,
  currentTime: number,
  // From the plan offers: the smaller plan's price for one month and its storage; null where the offers don't say.
  nextSyncPlanFacts: { nextSyncDisplayPricePerMonth: string | null; nextSyncStorageByteLimit: number | null },
): PapelizSyncDowngradeConfirmFact[] {
  const nextPlanName = papelizSyncPlanDisplayNames[planChangeReading.nextSyncPlanName]
  const currentPlanName = papelizSyncPlanDisplayNames[currentSyncPlanName]
  const changeDay = planChangeReading.syncPlanChangeTakesEffectAt === null ? null : keepPapelizSyncDayTogether(describePapelizSyncDay(planChangeReading.syncPlanChangeTakesEffectAt, currentTime))
  const isBilledYearly = planChangeReading.nextSyncBillingPeriod === 'yearly'
  const downgradeConfirmFacts: PapelizSyncDowngradeConfirmFact[] = [
    {
      downgradeFactKind: 'plan-change-day',
      downgradeFactTitle: changeDay === null ? `${nextPlanName} from your next renewal` : `${nextPlanName} from ${changeDay}`,
      downgradeFactLine: `You keep ${currentPlanName} until then. Billed ${isBilledYearly ? 'yearly' : 'monthly'}.`,
    },
    {
      downgradeFactKind: 'charge',
      downgradeFactTitle: 'Nothing charged today',
      downgradeFactLine:
        nextSyncPlanFacts.nextSyncDisplayPricePerMonth === null
          ? `Then the ${nextPlanName} price.`
          : `Then ${nextSyncPlanFacts.nextSyncDisplayPricePerMonth} a month${isBilledYearly ? ', billed yearly' : ''}.`,
    },
  ]
  if (planChangeReading.syncStorageOverByteLength > 0) {
    const overSizeWords = formatPapelizSyncByteSize(planChangeReading.syncStorageOverByteLength)
    downgradeConfirmFacts.push({
      downgradeFactKind: 'storage-over',
      downgradeFactTitle:
        nextSyncPlanFacts.nextSyncStorageByteLimit === null
          ? `${overSizeWords} over ${nextPlanName}’s storage`
          : `${overSizeWords} over ${nextPlanName}’s ${formatPapelizSyncByteSize(nextSyncPlanFacts.nextSyncStorageByteLimit)}`,
      downgradeFactLine: `From ${changeDay ?? 'your next renewal'}, your changes won’t sync until you free enough space.`,
    })
  }
  if (planChangeReading.syncedVaultOverCount > 0) {
    const overVaultWords = planChangeReading.syncedVaultOverCount === 1 ? '1 synced vault' : `${planChangeReading.syncedVaultOverCount.toLocaleString('en-US')} synced vaults`
    downgradeConfirmFacts.push({
      downgradeFactKind: 'vaults-over',
      downgradeFactTitle: `${overVaultWords} over ${nextPlanName}’s limit`,
      downgradeFactLine: 'They keep syncing, but you can’t add another until you’re under the limit.',
    })
  }
  return downgradeConfirmFacts
}

const papelizSyncDayFormat = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' })
const papelizSyncDayWithYearFormat = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
const papelizSyncClockFormat = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' })

// "Nov 30", or "Nov 30, 2027" in another year.
export function describePapelizSyncDay(syncTime: number, currentTime: number): string {
  return new Date(syncTime).getFullYear() === new Date(currentTime).getFullYear() ? papelizSyncDayFormat.format(syncTime) : papelizSyncDayWithYearFormat.format(syncTime)
}

const papelizSyncDayWithFullMonthFormat = new Intl.DateTimeFormat(undefined, { month: 'long', day: 'numeric' })
const papelizSyncDayWithFullMonthAndYearFormat = new Intl.DateTimeFormat(undefined, { month: 'long', day: 'numeric', year: 'numeric' })

// "November 30", or "November 30, 2027" in another year: a day in a notice's sentence.
export function describePapelizSyncDayWithFullMonth(syncTime: number, currentTime: number): string {
  return new Date(syncTime).getFullYear() === new Date(currentTime).getFullYear()
    ? papelizSyncDayWithFullMonthFormat.format(syncTime)
    : papelizSyncDayWithFullMonthAndYearFormat.format(syncTime)
}

// An ended plan's synced copy, in the dates the website's account page uses: read-only for a while,
// then kept until its deletion day, then deleted; after that, the day it was deleted.

// "Confirm It's You" (papeliz-sync-fresh-sign-in-step.tsx): what an action the service refused for want of
// a sign-in from the last 10 minutes says, and its button.
export const papelizSyncFreshSignInWords = {
  freshSignInTitle: 'Confirm It’s You',
  // "sign‑in" carries a non-breaking hyphen (U+2011), so it never splits across two lines on a narrow screen.
  freshSignInLine: 'To finalize this change, we need a recent sign‑in to confirm it’s you.',
  // Turn On Sync's own line, since turning Sync on isn't a change to finalize.
  freshSignInTurnOnSyncLine: 'To turn on Sync for this vault, we need a recent sign‑in to confirm it’s you.',
  signInAgainButtonLabel: 'Sign In Again',
  signInWaitingButtonLabel: 'Waiting for the sign-in…',
  signInCancelledWords: 'Signing in was cancelled, so nothing changed.',
  // After a line that already says nothing changed.
  signInCancelledShortWords: 'Signing in was cancelled.',
  notNowButtonLabel: 'Not Now',
} as const

// The landing tab of a sign-in (papeliz-sync-sign-in-landing-screen.tsx): the tab the website's sign-in
// page sends back to the app, which passes the sign-in to the Papeliz tab waiting for it.
export const papelizSyncSignInLandingWords = {
  'handing-over': { signInLandingTitle: 'Finishing Your Sign-In', signInLandingLine: 'Passing it to your Papeliz tab…' },
  'signed-in': { signInLandingTitle: 'You’re Signed In', signInLandingLine: 'Your Papeliz tab is signed in to Papeliz Sync. You can close this tab.' },
  'sign-in-not-finished': { signInLandingTitle: 'Signing In Didn’t Finish', signInLandingLine: 'Your Papeliz tab says why. You can close this tab.' },
  'continues-in-papeliz': { signInLandingTitle: 'Finish in Papeliz', signInLandingLine: 'Your Papeliz tab has one more step to sign you in. You can close this tab.' },
  'not-acknowledged': {
    signInLandingTitle: 'Sign In Again',
    signInLandingLine: 'No Papeliz tab took this sign-in, so it didn’t finish. Go back to Papeliz and sign in again from there.',
  },
  'not-usable': { signInLandingTitle: 'Sign In Again', signInLandingLine: 'This sign-in can’t be used here. Go back to Papeliz and sign in again from there.' },
} as const

export const papelizSyncSignInLandingOpenPapelizLabel = 'Open Papeliz'

// The waiting tab's own words for a sign-in that didn't finish, by its reason when the engine gives one.
const papelizSyncSignInFailureReasonWords: Record<PapelizSyncSignInFailureReason, string> = {
  refused: 'Papeliz Sync refused it. Try again in a moment.',
  'service-error': 'the sign-in page couldn’t reach Papeliz Sync. Try again in a moment.',
  'hand-over-code-refused': 'it had ended or was used already. Sign in again.',
  'device-swap-refused': 'it had ended or was used already. Sign in again.',
}

// A sign-in refused at the plan's devices: the step naming the devices signed in, each with Remove, and the
// confirm Remove opens in the step's place.
export const papelizSyncDeviceLimitStepWords = {
  seePlansButtonLabel: 'See Plans for More Devices',
  removeButtonLabel: 'Remove',
  confirmTitle: 'Remove Device?',
  cancelButtonLabel: 'Cancel',
  confirmButtonLabel: 'Remove Device',
  signedInLineLead: 'Signed in.',
} as const

const papelizSyncSmallCountWords = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten']

// "Free Syncs 2 Devices": the plan's devices are as many as are signed in when a sign-in is refused.
export function describePapelizSyncDeviceLimitStepTitle(signedInDeviceCount: number): string {
  return `Free Syncs ${signedInDeviceCount} ${signedInDeviceCount === 1 ? 'Device' : 'Devices'}`
}

// "These two are signed in. Remove one to sign in on this browser."
export function describePapelizSyncDeviceLimitStepLine(signedInDeviceCount: number, thisDeviceWord: string): string {
  const signedInCountWords = signedInDeviceCount === 1 ? 'This one is' : `These ${papelizSyncSmallCountWords[signedInDeviceCount] ?? String(signedInDeviceCount)} are`
  return `${signedInCountWords} signed in. Remove one to sign in on this ${thisDeviceWord}.`
}

// A listed device's line under its name: when it last synced.
export function describePapelizSyncDeviceLimitDeviceSeen(syncDeviceLastSeenAt: number | null, currentTime: number): string {
  return syncDeviceLastSeenAt === null ? 'Not seen yet' : `Synced ${describePapelizSyncTimeAgo(syncDeviceLastSeenAt, currentTime)}`
}

export function describePapelizSyncDeviceSwapConfirmLine(removedSyncDeviceName: string): string {
  return `This will remove “${removedSyncDeviceName}” from Sync.`
}

// The line over the signed-in Settings tab once the swap signed this device in, after `signedInLineLead`.
export function describePapelizSyncDeviceSwapSignedInLine(removedSyncDeviceName: string, thisDeviceWord: string): string {
  return `${removedSyncDeviceName} was removed, and this ${thisDeviceWord} syncs in its place.`
}

export function describePapelizSyncSignInFailure(syncSignInFailureMessage: string, syncSignInFailureReason: PapelizSyncSignInFailureReason | undefined): string {
  return `Signing in didn’t finish: ${syncSignInFailureReason === undefined ? syncSignInFailureMessage : papelizSyncSignInFailureReasonWords[syncSignInFailureReason]}`
}

// Remove from Sync's own line, in the ⓘ of its Confirm It's You box after its confirmation closed: which vault, and
// that signing in again confirms it.
export function describePapelizSyncVaultRemovalFreshSignInLine(syncVaultName: string): string {
  return `To remove “${syncVaultName}” from Sync, confirm it’s you by signing in again. The sign-in page opens in a new tab.`
}

// Settings › Sync for an open vault encrypted on disk (papeliz-sync-vault-on-disk-encryption.ts): New
// Vault's words for it, and for one that synced before it was encrypted, what became of it.
export const papelizSyncVaultEncryptedOnDiskWords = {
  notCarriedLine: 'Sync doesn’t carry vaults encrypted on this device yet.',
  stoppedSyncingLine: 'Sync doesn’t carry vaults encrypted on this device yet, so it no longer syncs here. Its synced copy stays as it was.',
} as const

// What the status bar's title and New Vault's "Sync This Vault" start with once the plan has ended.
export const papelizSyncSubscriptionEndedWords = 'Your Sync subscription ended'

// After a read-only end: ", and kept until May 16, then deleted", or nothing while Sync hasn't said when.
export function describePapelizSyncCopyKeptUntilClause(syncSyncedCopyDeletedAt: number | null, currentTime: number): string {
  return syncSyncedCopyDeletedAt === null ? '' : `, and kept until ${describePapelizSyncDay(syncSyncedCopyDeletedAt, currentTime)}, then deleted`
}

// Once it can no longer be read (held): when it's deleted, with no full stop, for a sentence to end.
export function describePapelizSyncHeldCopyPhrase(syncSyncedCopyDeletedAt: number | null, currentTime: number): string {
  return syncSyncedCopyDeletedAt === null
    ? 'The synced copy is kept for a while, then deleted'
    : `The synced copy is kept until ${describePapelizSyncDay(syncSyncedCopyDeletedAt, currentTime)}, then deleted`
}

// When an ended plan's synced copy was deleted, for an account back on Free with no subscription whose
// deletion day has passed; null otherwise. A closed (banned) account says so on its own page instead.
export function readPapelizSyncDeletedCopyAt(
  syncAccount: Pick<PapelizSyncAccountReading, 'syncSubscriptionState' | 'syncSyncedCopyDeletedAt'>,
  isSyncAccountBanned: boolean,
  currentTime: number,
): number | null {
  if (syncAccount.syncSubscriptionState !== 'not-subscribed' || isSyncAccountBanned) return null
  const syncSyncedCopyDeletedAt = syncAccount.syncSyncedCopyDeletedAt
  return syncSyncedCopyDeletedAt !== null && syncSyncedCopyDeletedAt <= currentTime ? syncSyncedCopyDeletedAt : null
}

// The Sync page's notice once a plan has ended: a title line, a thin line, then one sentence with the day that matters
// now, read-only until a day, or kept until a day once past it. The deletion day isn't in the app. See Plans is its
// button.
export const papelizSyncEndedPlanNoticeTitle = 'Your Subscription Has Ended'

export function describePapelizSyncEndedPlanNoticeDetail(
  syncAccount: Pick<PapelizSyncAccountReading, 'syncSubscriptionState' | 'syncReadOnlyUntil' | 'syncSyncedCopyDeletedAt'>,
  currentTime: number,
): string {
  if (syncAccount.syncSubscriptionState === 'ended-held') {
    const keptUntilPiece = syncAccount.syncSyncedCopyDeletedAt === null ? 'for now' : `until ${describePapelizSyncDayWithFullMonth(syncAccount.syncSyncedCopyDeletedAt, currentTime)}`
    return `Your synced data will be retained ${keptUntilPiece}.`
  }
  const readOnlyUntilPiece = syncAccount.syncReadOnlyUntil === null ? '' : ` until ${describePapelizSyncDayWithFullMonth(syncAccount.syncReadOnlyUntil, currentTime)}`
  return `Your synced data will remain accessible in read-only mode${readOnlyUntilPiece}.`
}

// The Sync page's notice while the open vault is End-to-End and locked on this device: a title line, a thin line,
// then what it needs. Unlock is its button.
export const papelizSyncLockedNoticeWords = {
  lockedNoticeTitle: 'Vault Is Locked on This Device',
  lockedNoticeLine: 'This vault uses End-to-End Encryption and requires your passphrase to unlock and resume syncing.',
} as const

// The Sync page's notice when a payment failed: a title line, a thin line, then what to do. Update Payment is its
// button.
export const papelizSyncPaymentFailedNoticeWords = {
  paymentFailedNoticeTitle: 'Your Payment Was Unsuccessful',
  paymentFailedNoticeLine: 'Your recent payment could not be processed. Please update your payment method to continue syncing.',
  updatePaymentButtonLabel: 'Update Payment',
} as const

// Change Encryption… while the open vault isn't up to date here: a dialog that says why it waits, with Sync Now.
export const papelizSyncChangeEncryptionWaitsWords = {
  changeEncryptionWaitsTitle: 'Sync Vault Before Changing Encryption',
  changeEncryptionWaitsLine: 'This vault has unsynced changes that must be synced before you can modify its encryption settings.',
  cancelButtonLabel: 'Cancel',
  syncNowButtonLabel: 'Sync Now',
} as const

// The Sync page's notice when storage is full, in red: its title, a thin line, then what happens to changes meanwhile.
export const papelizSyncStorageFullNoticeWords = {
  storageFullTitle: 'Your Sync Storage Is Full',
  storageFullDetail: 'Changes you make will remain on this device and start syncing automatically once you free up enough storage or upgrade your current plan.',
} as const

// The Sync page's line while signed out of Sync, over its Sign In button.
export const papelizSyncSignedOutLine = 'Sign in to your account to start syncing your vaults across your devices.'

// The Sync page's line once it was deleted: the title in bold, then the rest of its sentence.
export const papelizSyncDeletedCopyLineTitle = 'Your synced copy was deleted'

export function describePapelizSyncDeletedCopyLineDetail(syncDeletedCopyAt: number, currentTime: number): string {
  return ` on ${describePapelizSyncDay(syncDeletedCopyAt, currentTime)}, after your subscription ended. The notes on your devices are untouched.`
}

// "3:10 PM" today, otherwise "Nov 30, 3:10 PM".
export function describePapelizSyncClockTime(syncTime: number, currentTime: number): string {
  const syncClockTime = papelizSyncClockFormat.format(syncTime)
  return new Date(syncTime).toDateString() === new Date(currentTime).toDateString() ? syncClockTime : `${describePapelizSyncDay(syncTime, currentTime)}, ${syncClockTime}`
}

// "just now", "5 minutes ago", "3 hours ago", "Yesterday", "Oct 29".
export function describePapelizSyncTimeAgo(syncTime: number, currentTime: number): string {
  const elapsedMilliseconds = Math.max(0, currentTime - syncTime)
  if (elapsedMilliseconds < 60_000) return 'just now'
  const elapsedMinutes = Math.floor(elapsedMilliseconds / 60_000)
  if (elapsedMinutes < 60) return elapsedMinutes === 1 ? '1 minute ago' : `${elapsedMinutes} minutes ago`
  const elapsedHours = Math.floor(elapsedMinutes / 60)
  if (elapsedHours < 24 && new Date(syncTime).toDateString() === new Date(currentTime).toDateString()) return elapsedHours === 1 ? '1 hour ago' : `${elapsedHours} hours ago`
  const yesterdayAtThisTime = new Date(currentTime)
  yesterdayAtThisTime.setDate(yesterdayAtThisTime.getDate() - 1)
  if (new Date(syncTime).toDateString() === yesterdayAtThisTime.toDateString()) return 'Yesterday'
  return describePapelizSyncDay(syncTime, currentTime)
}

function countWithNoun(itemCount: number, singularNoun: string, pluralNoun: string): string {
  return `${itemCount.toLocaleString('en-US')} ${itemCount === 1 ? singularNoun : pluralNoun}`
}

// What the status bar shows for the open vault: an icon, one word (icon only below 640 px) and a
// longer title. The attention states are underlined, like the save state's Settle.
export type PapelizSyncStatusIconKind = 'synced' | 'syncing' | 'offline' | 'waiting' | 'attention' | 'files-missing' | 'paused' | 'locked' | 'closed'

export interface PapelizSyncStatusBarDescription {
  syncStatusIconKind: PapelizSyncStatusIconKind
  syncStatusWord: string
  syncStatusTitle: string
  isSyncStatusAttention: boolean
}

// A Sync account closed because a payment was charged back (a ban). The Sync page shows the title and
// the line under it, with Terms linking to the Terms' Chargebacks section, and only Sign Out; the
// status bar shows the closed word with no Sync Now. The line names no day: the copy goes 30 days after
// the closing, whenever this device learnt of it.
export const papelizSyncAccountBannedWords = {
  // As a sentence, in other lines and in the whole text below.
  bannedTitle: 'This Sync account is closed',
  // As the step's own title, in Title Case.
  bannedHeading: 'This Sync Account Is Closed',
  bannedReasonBeforeTermsLink: 'A payment was charged back, which breaks the ',
  bannedTermsLinkLabel: 'Terms',
  bannedReasonAfterTermsLink: '.',
  bannedSyncedCopyDeletedSentence: 'Its synced copy is deleted 30 days after it was closed.',
  bannedNotesStaySentence: 'The notes on this device stay, and Papeliz keeps working without Sync.',
  bannedTermsChargebacksUrl: 'https://papeliz.com/terms/#chargebacks',
  signOutButtonLabel: 'Sign Out',
  statusBarWord: 'Sync Closed',
  statusBarTitle: 'This Sync account is closed. The notes on this device stay; open Sync to see why.',
} as const

// The whole of what the Sync page says, as one text: the title as its first sentence, then the line.
export function describePapelizSyncAccountBannedText(): string {
  const bannedWords = papelizSyncAccountBannedWords
  return `${bannedWords.bannedTitle}. ${bannedWords.bannedReasonBeforeTermsLink}${bannedWords.bannedTermsLinkLabel}${bannedWords.bannedReasonAfterTermsLink} ${bannedWords.bannedSyncedCopyDeletedSentence} ${bannedWords.bannedNotesStaySentence}`
}

// The missing-files dialog (papeliz-sync-missing-files-dialog.tsx): the files are still on Sync, Download
// them again puts them back here, and They were deleted removes them everywhere, after a second step.
export const papelizSyncMissingFilesDialogWords = {
  downloadAgainButtonLabel: 'Download Them Again',
  downloadAgainChoiceText: 'puts them back on this device, from Sync.',
  deletedButtonLabel: 'They Were Deleted',
  deletedChoiceText: 'removes them from Sync and from your other devices, which move them to their trash.',
  notNowButtonLabel: 'Not Now',
  deleteConfirmIntro: 'They’ll be removed from Sync, and your other devices will move them to their trash.',
  deleteConfirmButtonLabel: 'Delete from Sync',
  deleteConfirmBackButtonLabel: 'Back',
  noticeButtonLabel: 'Review Missing Files…',
} as const

export function titlePapelizSyncMissingFilesDialog(syncMissingFileCount: number): string {
  return `${countWithNoun(syncMissingFileCount, 'Synced File Is', 'Synced Files Are')} Missing Here`
}

export function introducePapelizSyncMissingFilesDialog(syncMissingFileCount: number, papelizVaultDisplayName: string): string {
  return `${syncMissingFileCount === 1 ? 'It was' : 'They were'} gone from “${papelizVaultDisplayName}” when it opened on this device. ${syncMissingFileCount === 1 ? 'It’s' : 'They’re'} still on Sync, and nothing has been deleted.`
}

// Settings › Sync's notice for the open vault: a title line, a thin line, then the count. Review Missing Files… opens
// the dialog.
export const papelizSyncMissingFilesNoticeTitle = 'Missing Files Detected'

export function describePapelizSyncMissingFilesNotice(syncMissingFileCount: number): string {
  return syncMissingFileCount === 1
    ? '1 synced file from this vault is missing on this device but remains safely stored in Sync.'
    : `${countWithNoun(syncMissingFileCount, 'synced file', 'synced files')} from this vault are missing on this device but remain safely stored in Sync.`
}

// The open vault's notes in conflict: a red notice at the top of the Sync page, titled "Conflicts Found" ("Conflict
// Found" for one note), with a thin line, then how many and what to do. Review opens them. The status bar's title
// starts with the same words.
export const papelizSyncNoteConflictsNoticeWords = {
  reviewButtonLabel: 'Review',
} as const

export function describePapelizSyncNoteConflictsNoticeTitle(syncNoteConflictCount: number): string {
  return syncNoteConflictCount === 1 ? 'Conflict Found' : 'Conflicts Found'
}

function describePapelizSyncNoteConflictsSameLines(syncNoteConflictCount: number): string {
  return `${countWithNoun(syncNoteConflictCount, 'note has', 'notes have')} changes to the same lines on different devices`
}

export function describePapelizSyncNoteConflictsNotice(syncNoteConflictCount: number): string {
  return `${describePapelizSyncNoteConflictsSameLines(syncNoteConflictCount)}, so you need to review ${syncNoteConflictCount === 1 ? 'it' : 'them'} and choose which version to keep.`
}

export function titlePapelizSyncMissingFilesDeleteConfirm(syncMissingFileCount: number): string {
  return `Delete ${countWithNoun(syncMissingFileCount, 'File', 'Files')} from Sync?`
}

// Why changes wait, for the reasons the status title explains; syncing soon and Sync Now have their
// own titles.
function describeSyncWaitingReason(syncWaitingReason: Exclude<PapelizSyncWaitingReason, 'pacing-to-allowance' | 'limit-reached' | 'waiting-for-sync-now'>): string {
  if (syncWaitingReason === 'over-storage') return 'Your Sync storage is full, so uploads are paused. Downloads go on.'
  if (syncWaitingReason === 'vault-file-list-full') return 'This vault’s file list is full, so new files and changes wait. Delete old versions to make room. Downloads go on.'
  if (syncWaitingReason === 'paused-for-maintenance') return 'Papeliz paused uploads for maintenance for a while.'
  return 'Papeliz paused uploads for this account.'
}

export function describePapelizSyncStatusForStatusBar(
  syncVaultStatus: PapelizSyncStatusReading,
  syncTransferredFileCount: number | null,
  syncTransferFileCount: number | null,
  currentTime: number,
  // The account's ended plan, for when its synced copy is deleted; null when it isn't read yet.
  syncAccountEndedPlan: Pick<PapelizSyncAccountReading, 'syncSubscriptionState' | 'syncSyncedCopyDeletedAt'> | null = null,
): PapelizSyncStatusBarDescription {
  const savedHereLine = 'Your changes are saved on this device and go up later; none are lost.'
  switch (syncVaultStatus.syncStatusKind) {
    case 'synced':
      return {
        syncStatusIconKind: 'synced',
        syncStatusWord: 'Synced',
        syncStatusTitle:
          syncVaultStatus.syncLastSyncedAt === null ? 'Synced' : `Synced ${describePapelizSyncTimeAgo(syncVaultStatus.syncLastSyncedAt, currentTime)}`,
        isSyncStatusAttention: false,
      }
    case 'syncing': {
      const isFirstTransferShown = syncTransferredFileCount !== null && syncTransferFileCount !== null && syncTransferFileCount > 0
      return {
        syncStatusIconKind: 'syncing',
        syncStatusWord: isFirstTransferShown
          ? `Syncing ${syncTransferredFileCount.toLocaleString('en-US')} of ${syncTransferFileCount.toLocaleString('en-US')}…`
          : `Syncing ${syncVaultStatus.syncingFileCount.toLocaleString('en-US')}…`,
        syncStatusTitle: isFirstTransferShown
          ? `Syncing: ${syncTransferredFileCount.toLocaleString('en-US')} of ${countWithNoun(syncTransferFileCount, 'file', 'files')}`
          : `Syncing ${countWithNoun(syncVaultStatus.syncingFileCount, 'file', 'files')}`,
        isSyncStatusAttention: false,
      }
    }
    case 'offline':
      return {
        syncStatusIconKind: 'offline',
        syncStatusWord: syncVaultStatus.syncWaitingFileCount > 0 ? `Offline · ${syncVaultStatus.syncWaitingFileCount.toLocaleString('en-US')} waiting` : 'Offline',
        syncStatusTitle: syncVaultStatus.syncWaitingFileCount > 0 ? `Offline. ${savedHereLine}` : 'Offline. Sync goes on when this device is back online.',
        isSyncStatusAttention: false,
      }
    case 'waiting': {
      const syncWaitingReason = syncVaultStatus.syncWaitingReason
      if (syncWaitingReason === 'pacing-to-allowance' || syncWaitingReason === 'limit-reached') {
        return { syncStatusIconKind: 'waiting', syncStatusWord: papelizSyncSyncingSoonWord, syncStatusTitle: papelizSyncSyncingSoonTitle, isSyncStatusAttention: false }
      }
      if (syncWaitingReason === 'waiting-for-sync-now') {
        return {
          syncStatusIconKind: 'waiting',
          syncStatusWord: describePapelizSyncWaitingForSyncNowWord(syncVaultStatus.syncWaitingFileCount),
          syncStatusTitle: describePapelizSyncWaitingForSyncNowTitle(syncVaultStatus.syncWaitingFileCount),
          isSyncStatusAttention: false,
        }
      }
      const isWaitingForAttention =
        syncVaultStatus.syncWaitingReason === 'over-storage' || syncVaultStatus.syncWaitingReason === 'account-paused' || syncVaultStatus.syncWaitingReason === 'vault-file-list-full'
      const syncWaitingWord =
        syncVaultStatus.syncWaitingReason === 'over-storage'
          ? 'Sync: storage full'
          : syncVaultStatus.syncWaitingReason === 'vault-file-list-full'
            ? 'Sync: file list full'
            : 'Sync paused'
      return {
        syncStatusIconKind: isWaitingForAttention ? 'attention' : 'waiting',
        syncStatusWord: syncWaitingWord,
        syncStatusTitle: `${describeSyncWaitingReason(syncWaitingReason)} ${savedHereLine}`,
        isSyncStatusAttention: isWaitingForAttention,
      }
    }
    case 'to-settle':
      return {
        syncStatusIconKind: 'attention',
        syncStatusWord: `Sync: ${syncVaultStatus.syncClashToSettleCount.toLocaleString('en-US')} to Review`,
        syncStatusTitle: `${describePapelizSyncNoteConflictsSameLines(syncVaultStatus.syncClashToSettleCount)}. Open Sync to review ${syncVaultStatus.syncClashToSettleCount === 1 ? 'it' : 'them'}.`,
        isSyncStatusAttention: true,
      }
    case 'files-missing':
      return {
        syncStatusIconKind: 'files-missing',
        syncStatusWord: `Sync: ${syncVaultStatus.syncMissingFileCount.toLocaleString('en-US')} missing`,
        syncStatusTitle: `${countWithNoun(syncVaultStatus.syncMissingFileCount, 'synced file is', 'synced files are')} missing from this device. They’re still on Sync, and nothing is deleted until you choose what to do.`,
        isSyncStatusAttention: true,
      }
    case 'paused-on-this-device':
      return {
        syncStatusIconKind: 'paused',
        syncStatusWord: 'Sync Paused',
        syncStatusTitle:
          syncVaultStatus.syncWaitingFileCount > 0
            ? `Sync is paused on this device. ${countWithNoun(syncVaultStatus.syncWaitingFileCount, 'change', 'changes')} won’t sync until you resume syncing.`
            : 'Sync is paused on this device.',
        isSyncStatusAttention: false,
      }
    case 'subscription-ended': {
      // Past its read-only end (held), it says when it's deleted rather than a day already gone.
      const syncSyncedCopyDeletedAt = syncAccountEndedPlan?.syncSyncedCopyDeletedAt ?? null
      const isSyncedCopyHeld =
        syncAccountEndedPlan?.syncSubscriptionState === 'ended-held' || (syncVaultStatus.syncReadOnlyUntil !== null && syncVaultStatus.syncReadOnlyUntil <= currentTime)
      return {
        syncStatusIconKind: 'attention',
        syncStatusWord: 'Sync ended',
        syncStatusTitle: isSyncedCopyHeld
          ? `${papelizSyncSubscriptionEndedWords}. ${describePapelizSyncHeldCopyPhrase(syncSyncedCopyDeletedAt, currentTime)}; your notes on this device are untouched.`
          : syncVaultStatus.syncReadOnlyUntil === null
            ? `${papelizSyncSubscriptionEndedWords}. Your notes on this device are untouched.`
            : `${papelizSyncSubscriptionEndedWords}. The synced copy can be read until ${describePapelizSyncDay(syncVaultStatus.syncReadOnlyUntil, currentTime)}${describePapelizSyncCopyKeptUntilClause(syncSyncedCopyDeletedAt, currentTime)}; your notes on this device are untouched.`,
        isSyncStatusAttention: true,
      }
    }
    // Nothing to retry and no Sync Now: the Sync page says why and offers Sign out.
    case 'account-banned':
      return {
        syncStatusIconKind: 'closed',
        syncStatusWord: papelizSyncAccountBannedWords.statusBarWord,
        syncStatusTitle: papelizSyncAccountBannedWords.statusBarTitle,
        isSyncStatusAttention: true,
      }
    case 'locked':
      return {
        syncStatusIconKind: 'locked',
        syncStatusWord: 'Sync locked',
        syncStatusTitle: 'This vault is End-to-End. Enter its passphrase on this device to sync it.',
        isSyncStatusAttention: true,
      }
    case 'signed-out':
      return {
        syncStatusIconKind: 'offline',
        syncStatusWord: 'Sync signed out',
        syncStatusTitle: 'This device is signed out of Sync. Sign in again to sync; your notes here are untouched.',
        isSyncStatusAttention: true,
      }
  }
}

// Each failure in the screen's own words.
const papelizSyncActionFailureWords: Record<PapelizSyncActionFailureKind, string> = {
  offline: 'You’re offline. Try again once you’re back online.',
  'signed-out': 'Sign in to Papeliz Sync first.',
  'account-banned': 'This Sync account is closed. The notes on this device stay.',
  'fresh-sign-in-required': 'Confirm it’s you: this needs a sign-in from the last 10 minutes.',
  locked: 'Enter this vault’s passphrase on this device first.',
  'subscription-required': 'This needs a Sync plan.',
  'read-only': 'Your subscription ended, so Sync can only be read.',
  'limit-reached': 'Not just now. Try again in a moment.',
  'wrong-passphrase': 'That passphrase doesn’t open this vault.',
  'passphrase-too-short': 'Use at least 12 characters.',
  'changed-elsewhere': 'Another device changed this first. Try again.',
  'standard-vaults-unavailable': 'This Sync service keeps only End-to-End vaults. Choose End-to-End.',
  'not-found': 'That isn’t there any more.',
  'service-error': 'Papeliz Sync didn’t answer. Try again in a moment.',
  'vault-encrypted-on-disk': 'Sync doesn’t carry vaults encrypted on this device yet.',
}

export function describePapelizSyncActionFailure(failedOutcome: Extract<PapelizSyncActionOutcome<unknown>, { syncActionOutcome: 'failed' }>, currentTime: number): string {
  if (isPapelizSyncNotJustNowFailure(failedOutcome.syncActionFailureKind)) return describePapelizSyncNotJustNowFailure(failedOutcome.syncRetryAt, currentTime)
  const failureWords = papelizSyncActionFailureWords[failedOutcome.syncActionFailureKind]
  return failedOutcome.syncRetryAt === null ? failureWords : `${failureWords} Try again at ${describePapelizSyncClockTime(failedOutcome.syncRetryAt, currentTime)}.`
}

// The same, at the moment it failed: for a click's or a call's outcome, not for drawing.
export function describePapelizSyncActionFailureNow(failedOutcome: Extract<PapelizSyncActionOutcome<unknown>, { syncActionOutcome: 'failed' }>): string {
  return describePapelizSyncActionFailure(failedOutcome, Date.now())
}

// The passphrase rule, for an End-to-end vault: at least 12 characters, counted after NFC, as the
// engine counts them.
export const papelizSyncMinimumPassphraseCharacterCount = 12

export function countPapelizSyncPassphraseCharacters(syncPassphrase: string): number {
  return [...syncPassphrase.normalize('NFC')].length
}

export function isPapelizSyncPassphraseLongEnough(syncPassphrase: string): boolean {
  return countPapelizSyncPassphraseCharacters(syncPassphrase) >= papelizSyncMinimumPassphraseCharacterCount
}

// A rough strength for the meter: 0 under the minimum, then 1 to 4 for length and variety. It only
// guides; the minimum is the one rule.
export function ratePapelizSyncPassphraseStrength(syncPassphrase: string): 0 | 1 | 2 | 3 | 4 {
  const passphraseCharacterCount = countPapelizSyncPassphraseCharacters(syncPassphrase)
  if (passphraseCharacterCount < papelizSyncMinimumPassphraseCharacterCount) return 0
  const passphraseCharacterKindCount = [/\p{Ll}/u, /\p{Lu}/u, /\p{N}/u, /[^\p{L}\p{N}]/u].filter((characterKindPattern) => characterKindPattern.test(syncPassphrase)).length
  const hasSeveralWords = syncPassphrase.trim().split(/\s+/).length >= 4
  if (passphraseCharacterCount >= 24 || (passphraseCharacterCount >= 18 && (hasSeveralWords || passphraseCharacterKindCount >= 3))) return 4
  if (passphraseCharacterCount >= 16 || passphraseCharacterKindCount >= 3) return 3
  return passphraseCharacterKindCount >= 2 ? 2 : 1
}

export const papelizSyncPassphraseStrengthWords = ['Too short. Use 12 characters or more.', 'Weak', 'Fair', 'Good', 'Strong'] as const

// Pack sync's screens: the sync mode and Sync Now, waiting past a hidden limit, a vault's version
// history and its restore, a note's old versions, and Free Up Space by date.

// Sync mode: one switch per synced vault, on by default. Off, the vault syncs only when Sync Now is
// pressed.
export const papelizSyncVaultSyncModeWords = {
  syncModeSwitchTitle: 'Sync Automatically',
  // The same line in both modes: the switch says which one is on.
  syncModeDetail: 'Automatically sync your vault as you make changes.',
  syncNowButtonLabel: 'Sync Now',
} as const

export function labelPapelizSyncVaultSyncModeSwitch(papelizVaultDisplayName: string): string {
  return `Sync “${papelizVaultDisplayName}” automatically`
}

export function labelPapelizSyncNowButton(papelizVaultDisplayName: string): string {
  return `Sync “${papelizVaultDisplayName}” now`
}

// Past a hidden limit nothing says a limit was reached: the changes just sync soon. Both hidden-limit
// reasons read the same.
export function isPapelizSyncWaitingSyncingSoon(syncWaitingReason: PapelizSyncWaitingReason): boolean {
  return syncWaitingReason === 'pacing-to-allowance' || syncWaitingReason === 'limit-reached'
}

export const papelizSyncSyncingSoonWord = 'Syncing soon'
export const papelizSyncSyncingSoonTitle = 'Syncing soon. Your changes are saved on this device; none are lost.'

// A vault in "only when pressed" mode with changes not sent yet: "3 to sync".
export function describePapelizSyncWaitingForSyncNowWord(syncWaitingFileCount: number): string {
  return `${syncWaitingFileCount.toLocaleString('en-US')} to sync`
}

export function describePapelizSyncWaitingForSyncNowTitle(syncWaitingFileCount: number): string {
  return `${syncWaitingFileCount.toLocaleString('en-US')} ${syncWaitingFileCount === 1 ? 'change waits' : 'changes wait'} on this device until you press Sync Now.`
}

// The action failure words for a hidden limit: never "limit", just when to try again.
export function describePapelizSyncNotJustNowFailure(syncRetryAt: number | null, currentTime: number): string {
  return syncRetryAt === null ? 'Not just now. Try again in a moment.' : `Not just now. Try again at ${describePapelizSyncClockTime(syncRetryAt, currentTime)}.`
}

// Which failure kinds read as "not just now" rather than as their own words.
export function isPapelizSyncNotJustNowFailure(syncActionFailureKind: PapelizSyncActionFailureKind): boolean {
  return syncActionFailureKind === 'limit-reached'
}

// Vault history: a synced vault's kept versions, by day, each restorable.
export const papelizSyncVaultHistoryWords = {
  vaultHistoryIntro: 'Restore puts the whole vault back as it was then, on every device.',
  vaultHistoryKeptInfoButtonLabel: 'What Version History keeps',
  vaultHistoryKeptInfoTitle: 'What’s kept',
  vaultHistoryKeptInfoLines: ['Every sync for the last hour', 'Then one an hour for a week', 'Then one a day'],
  vaultHistoryReadingWords: 'Reading this vault’s history…',
  vaultHistoryEmptyLine: 'No history yet. It starts with this vault’s next sync.',
  currentVersionBadge: 'Current',
  restoreButtonLabel: 'Restore',
  restoredButtonLabel: 'Restored',
  restoreConfirmTitle: 'Restore This Vault as It Was Then?',
  restoreConfirmButtonLabel: 'Restore',
  restoreRunningButtonLabel: 'Restoring…',
  freeUpSpaceButtonLabel: 'Free Up Space',
  closeButtonLabel: 'Close',
  restoreUnavailableTitle: 'Restoring needs Sync to be able to change this vault.',
} as const

export function titlePapelizSyncVaultHistoryDialog(syncVaultName: string): string {
  return `Version History of “${syncVaultName}”`
}

// "Today", "Yesterday", "Nov 14", or "Nov 14, 2025" in another year: the day each group of versions
// was saved.
export function describePapelizSyncVaultHistoryDay(syncVaultVersionSavedAt: number, currentTime: number): string {
  const savedDay = new Date(syncVaultVersionSavedAt).toDateString()
  if (savedDay === new Date(currentTime).toDateString()) return 'Today'
  const yesterdayAtThisTime = new Date(currentTime)
  yesterdayAtThisTime.setDate(yesterdayAtThisTime.getDate() - 1)
  if (savedDay === yesterdayAtThisTime.toDateString()) return 'Yesterday'
  return describePapelizSyncDay(syncVaultVersionSavedAt, currentTime)
}

export interface PapelizSyncVaultHistoryDayGroup {
  vaultHistoryDayLabel: string
  vaultHistoryDayVersions: PapelizSyncVaultHistoryVersionReading[]
}

// The versions, newest first, in groups by the day they were saved.
export function groupPapelizSyncVaultHistoryVersionsByDay(vaultHistoryVersions: readonly PapelizSyncVaultHistoryVersionReading[], currentTime: number): PapelizSyncVaultHistoryDayGroup[] {
  const vaultHistoryDayGroups: PapelizSyncVaultHistoryDayGroup[] = []
  for (const vaultHistoryVersion of vaultHistoryVersions) {
    const vaultHistoryDayLabel = describePapelizSyncVaultHistoryDay(vaultHistoryVersion.syncVaultVersionSavedAt, currentTime)
    const lastDayGroup = vaultHistoryDayGroups.at(-1)
    if (lastDayGroup?.vaultHistoryDayLabel === vaultHistoryDayLabel) lastDayGroup.vaultHistoryDayVersions.push(vaultHistoryVersion)
    else vaultHistoryDayGroups.push({ vaultHistoryDayLabel, vaultHistoryDayVersions: [vaultHistoryVersion] })
  }
  return vaultHistoryDayGroups
}

// A version's line under its time: "On Phone · 3 files changed", or "Restored from Nov 12, 9:41 AM".
export function describePapelizSyncVaultHistoryVersionDetail(vaultHistoryVersion: PapelizSyncVaultHistoryVersionReading, currentTime: number): string {
  const vaultVersionDevicePiece = vaultHistoryVersion.isSyncVaultVersionFromThisDevice
    ? 'On this device'
    : vaultHistoryVersion.syncVaultVersionDeviceName === null
      ? 'On a device'
      : `On ${vaultHistoryVersion.syncVaultVersionDeviceName}`
  if (vaultHistoryVersion.syncVaultVersionRestoredFromSavedAt !== null) {
    return `Restored from ${describePapelizSyncClockTime(vaultHistoryVersion.syncVaultVersionRestoredFromSavedAt, currentTime)} · ${vaultVersionDevicePiece}`
  }
  const changedFileCount = vaultHistoryVersion.syncVaultVersionChangedFileCount
  if (changedFileCount === null) return vaultVersionDevicePiece
  return `${vaultVersionDevicePiece} · ${changedFileCount.toLocaleString('en-US')} ${changedFileCount === 1 ? 'file' : 'files'} changed`
}

// When a version was saved, inside a sentence: "today at 3:10 PM", "on Nov 14 at 3:10 PM".
export function describePapelizSyncVaultVersionMoment(syncVaultVersionSavedAt: number, currentTime: number): string {
  const savedClockTime = describePapelizSyncClockTime(syncVaultVersionSavedAt, syncVaultVersionSavedAt)
  return new Date(syncVaultVersionSavedAt).toDateString() === new Date(currentTime).toDateString()
    ? `today at ${savedClockTime}`
    : `on ${describePapelizSyncDay(syncVaultVersionSavedAt, currentTime)} at ${savedClockTime}`
}

// The restore's confirm: what goes back, on every device, and that the vault as it is now is kept.
export function describePapelizSyncVaultRestoreConfirm(syncVaultName: string, syncVaultVersionSavedAt: number, currentTime: number): string[] {
  return [
    `Every file in “${syncVaultName}” goes back to how it was ${describePapelizSyncVaultVersionMoment(syncVaultVersionSavedAt, currentTime)}, on every device. Files added since then move to the trash.`,
    'The vault as it is now is kept in its history, so you can restore it too.',
  ]
}

export function describePapelizSyncVaultRestoreDone(syncVaultName: string, syncVaultVersionSavedAt: number, currentTime: number): string {
  return `Restored “${syncVaultName}” as it was ${describePapelizSyncVaultVersionMoment(syncVaultVersionSavedAt, currentTime)}.`
}

// A note's old versions: the window's words, kept as they were for the per-file versions.
export const papelizSyncNoteOldVersionsWords = {
  noteOldVersionsIntro:
    'Restoring one makes it the newest version on every device. The version it replaces stays in this list. Old versions count toward storage, and deleting them frees it.',
  noteOldVersionsReadingWords: 'Reading old versions…',
  noteOldVersionsEmptyLine: 'This note has no old versions yet.',
  noteVersionOpeningWords: 'Opening this version…',
  currentVersionBadge: 'Current',
  deletedVersionLine: 'Deleted',
  lookButtonLabel: 'Look',
  restoreButtonLabel: 'Restore',
  restoredButtonLabel: 'Restored',
  deleteButtonLabel: 'Delete',
  deleteRunningButtonLabel: 'Deleting…',
  deleteAllButtonLabel: 'Delete All Old Versions',
  closeButtonLabel: 'Close',
  deleteOneConfirmTitle: 'Delete This Old Version?',
  deleteAllConfirmTitle: 'Delete All Old Versions?',
  deleteConfirmClosingLine: 'The newest version stays, and so does the note on your devices. This can’t be undone.',
} as const

// A note's menu in the file explorer (right-click, or its ⋯ button) opens its Version History under this name.
export const papelizSyncNoteVersionHistoryMenuItemLabel = 'Version History'

// A note's Version History is titled alone, as the conflict flow's screens are; the note is the one its row was opened
// from.
export function titlePapelizSyncNoteOldVersionsDialog(): string {
  return 'Version History'
}

// "On Phone · 2 KB", "On This Device · 2 KB" for a version this device synced, "Deleted · 0 B".
export function describePapelizSyncNoteVersionDetail(
  syncNoteVersionDeviceName: string | null,
  isSyncNoteVersionFromThisDevice: boolean,
  isSyncNoteDeletedInVersion: boolean,
  syncNoteVersionStoredByteLength: number,
): string {
  const noteVersionPlace = isSyncNoteDeletedInVersion
    ? papelizSyncNoteOldVersionsWords.deletedVersionLine
    : isSyncNoteVersionFromThisDevice
      ? 'On This Device'
      : syncNoteVersionDeviceName === null
        ? 'On a device'
        : `On ${syncNoteVersionDeviceName}`
  return `${noteVersionPlace} · ${formatPapelizSyncByteSize(syncNoteVersionStoredByteLength)}`
}

export function describePapelizSyncNoteOldVersionDeleteConfirm(
  noteOldVersionDeleteKind: 'one-version' | 'every-old-version',
  deletedVersionSavedAt: number | null,
  oldNoteVersionCount: number,
  vaultNoteTitle: string,
  currentTime: number,
): string {
  const deletedOldVersions =
    noteOldVersionDeleteKind === 'one-version' && deletedVersionSavedAt !== null
      ? `The version from ${describePapelizSyncClockTime(deletedVersionSavedAt, currentTime)} is deleted`
      : oldNoteVersionCount === 1
        ? 'Its one old version is deleted'
        : `All ${describePapelizSyncOldVersionCount(oldNoteVersionCount)} of “${vaultNoteTitle}” are deleted`
  return `${deletedOldVersions} from Sync on every device. ${papelizSyncNoteOldVersionsWords.deleteConfirmClosingLine}`
}

// What deleting a note's old versions did.
export function describePapelizSyncNoteOldVersionDeletion(oldVersionDeletion: PapelizSyncOldVersionDeletionReading): string {
  if (oldVersionDeletion.syncOldVersionCount === 0) return 'There were no old versions to delete.'
  const deletedOldVersions = `Deleted ${describePapelizSyncOldVersionCount(oldVersionDeletion.syncOldVersionCount)}`
  if (oldVersionDeletion.syncFreedStoredByteLength === 0) return `${deletedOldVersions}. Other versions still hold the same contents, so no storage was freed.`
  return `${deletedOldVersions}, freeing ${formatPapelizSyncByteSize(oldVersionDeletion.syncFreedStoredByteLength)}. Storage used goes down once Sync has cleared them.`
}

// Free Up Space: a vault's history saved before a date. Each choice names its date.
export type PapelizSyncVaultHistoryAgeChoice = '30-days' | '90-days' | 'a-year' | 'all'

export const papelizSyncVaultHistoryAgeChoices: ReadonlyArray<{
  vaultHistoryAgeChoice: PapelizSyncVaultHistoryAgeChoice
  vaultHistoryAgeChoiceLabel: string
  // The same, short enough for four side by side on a phone.
  vaultHistoryAgeChoiceShortLabel: string
  // How long ago the cut-off is; null deletes every old version.
  vaultHistoryAgeDayCount: number | null
}> = [
  { vaultHistoryAgeChoice: '30-days', vaultHistoryAgeChoiceLabel: 'Over 30 Days', vaultHistoryAgeChoiceShortLabel: '30 Days', vaultHistoryAgeDayCount: 30 },
  { vaultHistoryAgeChoice: '90-days', vaultHistoryAgeChoiceLabel: 'Over 90 Days', vaultHistoryAgeChoiceShortLabel: '90 Days', vaultHistoryAgeDayCount: 90 },
  { vaultHistoryAgeChoice: 'a-year', vaultHistoryAgeChoiceLabel: 'Over a Year', vaultHistoryAgeChoiceShortLabel: 'A Year', vaultHistoryAgeDayCount: 365 },
  { vaultHistoryAgeChoice: 'all', vaultHistoryAgeChoiceLabel: 'All', vaultHistoryAgeChoiceShortLabel: 'All', vaultHistoryAgeDayCount: null },
]

// The cut-off for a choice: the start of the day that many days ago, so a choice made twice in one day
// deletes the same versions. Null for All.
export function readPapelizSyncVaultHistoryDeletedBeforeTime(vaultHistoryAgeDayCount: number | null, currentTime: number): number | null {
  if (vaultHistoryAgeDayCount === null) return null
  const cutOffDay = new Date(currentTime)
  cutOffDay.setHours(0, 0, 0, 0)
  cutOffDay.setDate(cutOffDay.getDate() - vaultHistoryAgeDayCount)
  return cutOffDay.getTime()
}

export const papelizSyncVaultHistoryFreeUpSpaceWords = {
  freeUpSpaceTitle: 'Free Up Space',
  freeUpSpaceIntro: 'Delete a vault’s old versions from Sync, on every device. The vault as it is now stays, and so do the files on your devices.',
  vaultFieldLabel: 'Vault',
  ageChoiceGroupTitle: 'Old Versions to Delete',
  ageChoiceGroupLabel: 'Old versions to delete',
  readingWords: 'Reading what this frees…',
  cannotBeUndoneLine: 'This can’t be undone.',
  confirmButtonLabel: 'Delete Old Versions',
  runningButtonLabel: 'Deleting…',
} as const

// What Free Up Space would do for one vault, before it's confirmed.
export function describePapelizSyncVaultHistorySpace(
  vaultHistorySpace: PapelizSyncVaultHistoryDeletionReading,
  syncVaultName: string,
  syncVaultHistoryDeletedBeforeTime: number | null,
  currentTime: number,
): string {
  const savedBeforePiece = syncVaultHistoryDeletedBeforeTime === null ? '' : ` saved before ${describePapelizSyncDay(syncVaultHistoryDeletedBeforeTime, currentTime)}`
  if (vaultHistorySpace.syncDeletedVaultVersionCount === 0) return `“${syncVaultName}” has no old versions${savedBeforePiece} to delete.`
  const deletedOldVersions = `${syncVaultHistoryDeletedBeforeTime === null ? 'all ' : ''}${describePapelizSyncOldVersionCount(vaultHistorySpace.syncDeletedVaultVersionCount)} of “${syncVaultName}”${savedBeforePiece}`
  if (vaultHistorySpace.syncFreedStoredByteLength === 0) return `Deletes ${deletedOldVersions}. Newer versions still hold the same contents, so this frees no storage.`
  return `Deletes ${deletedOldVersions} and frees ${formatPapelizSyncByteSize(vaultHistorySpace.syncFreedStoredByteLength)}.`
}

// What Free Up Space did.
export function describePapelizSyncVaultHistoryDeletion(vaultHistoryDeletion: PapelizSyncVaultHistoryDeletionReading): string {
  if (vaultHistoryDeletion.syncDeletedVaultVersionCount === 0) return 'There were no old versions to delete.'
  const deletedOldVersions = `Deleted ${describePapelizSyncOldVersionCount(vaultHistoryDeletion.syncDeletedVaultVersionCount)}`
  if (vaultHistoryDeletion.syncFreedStoredByteLength === 0) return `${deletedOldVersions}. Newer versions still hold the same contents, so no storage was freed.`
  return `${deletedOldVersions}, freeing ${formatPapelizSyncByteSize(vaultHistoryDeletion.syncFreedStoredByteLength)}. Storage used goes down once Sync has cleared them.`
}
