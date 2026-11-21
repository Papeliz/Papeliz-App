import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { PapelizSyncPlanChangeReading, PapelizSyncPlanOfferReading, PapelizSyncWaitingPlanDowngradeReading } from './papeliz-sync-engine-contract'
import { createPapelizSyncFakeEngine } from './papeliz-sync-fake-engine'
import { PapelizSyncPlanChangeCardAction } from './papeliz-sync-plan-offers'
import { PapelizSyncPlanChangeDialog } from './papeliz-sync-plan-change-dialog'
import {
  describePapelizSyncDay,
  describePapelizSyncDowngradeConfirmFacts,
  describePapelizSyncPlanChangeConfirm,
  describePapelizSyncPlanDetailLines,
  describePapelizSyncUpgradeChargeRows,
  describePapelizSyncUpgradePrice,
  describePapelizSyncWaitingPlanDowngrade,
} from './papeliz-sync-screen-words'

// Plan changes on the Plans tab: each card's action while a paid plan is live, the confirm's words for an
// upgrade, a downgrade over the smaller plan's limits and keeping the plan, and the fake engine following
// the service's rules.

const currentTime = new Date(2026, 10, 17).getTime()
const changeDay = new Date(2026, 11, 1).getTime()

function createTestPlanOffer(syncPlanName: PapelizSyncPlanOfferReading['syncPlanName'], syncBillingPeriod: PapelizSyncPlanOfferReading['syncBillingPeriod']): PapelizSyncPlanOfferReading {
  return {
    syncPlanName,
    syncBillingPeriod,
    syncDisplayPrice: '0.00 XTS',
    syncDisplayPricePerMonth: '0.00 XTS',
    syncPriceCurrencyCode: 'XTS',
    syncPriceInMinorUnits: 0,
    syncVisiblePlanLimits: {
      syncStorageByteLimit: 1,
      syncedVaultLimit: 1,
      syncFilesPerVaultLimit: 1,
      syncLargestFileByteLimit: 1,
      syncNoteHistoryMonthCount: 1,
      syncNoteHistoryDayCount: 30,
      syncAttachmentHistoryDayCount: 30,
      syncConnectedDeviceLimit: 'unlimited',
    },
  }
}

function renderCardAction(
  syncPlanOffer: PapelizSyncPlanOfferReading,
  { syncWaitingPlanDowngrade = null as PapelizSyncWaitingPlanDowngradeReading | null, isSyncPlanChangeOpen = true, isSyncPlanChangeAsked = false } = {},
): string {
  return renderToStaticMarkup(
    createElement(PapelizSyncPlanChangeCardAction, {
      syncPlanOffer,
      syncPlanDisplayName: syncPlanOffer.syncPlanName,
      currentPaidSyncPlanName: 'plus',
      currentSyncBillingPeriod: 'monthly',
      isCurrentPaidPlanCard: syncPlanOffer.syncPlanName === 'plus' && syncPlanOffer.syncBillingPeriod === 'monthly',
      syncWaitingPlanDowngrade,
      isSyncPlanChangeOpen,
      isSyncPlanChangeAsked,
      isAnySyncPlanChangeAsked: isSyncPlanChangeAsked,
      currentPlanPill: 'Current',
      onSyncPlanChangeAsk: () => undefined,
    }),
  )
}

describe('each plan card’s action while Plus monthly is live', () => {
  it('reads Current on Plus monthly, Upgrade above it and Downgrade below it, at the cards’ one pill size', () => {
    expect(renderCardAction(createTestPlanOffer('plus', 'monthly'))).toBe('Current')
    for (const planOfferCardAction of [renderCardAction(createTestPlanOffer('standard', 'yearly')), renderCardAction(createTestPlanOffer('pro', 'monthly'))]) {
      expect(planOfferCardAction).toContain('h-[34px]')
      expect(planOfferCardAction).toContain('w-[94px]')
    }
    // Downgrade, the longest word, is a step smaller so it fits the one width; Upgrade keeps 14 px.
    expect(renderCardAction(createTestPlanOffer('standard', 'yearly'))).toMatch(/class="[^"]*\btext-\[13px\][^"]*"[^>]*>Downgrade<\/button>/)
    expect(renderCardAction(createTestPlanOffer('pro', 'monthly'))).toMatch(/class="[^"]*\btext-\[14px\][^"]*"[^>]*>Upgrade<\/button>/)
    expect(renderCardAction(createTestPlanOffer('plus', 'yearly'))).toContain('>Upgrade</button>')
    expect(renderCardAction(createTestPlanOffer('pro', 'monthly'))).toContain('>Upgrade</button>')
    expect(renderCardAction(createTestPlanOffer('standard', 'yearly'))).toContain('>Downgrade</button>')
    expect(renderCardAction(createTestPlanOffer('pro', 'yearly'), { isSyncPlanChangeAsked: true })).toContain('>Checking…</button>')
  })

  it('draws Upgrade as the solid-blue main action, Downgrade as a soft-red pill built as Current is, and Keep Plan outlined', () => {
    expect(renderCardAction(createTestPlanOffer('pro', 'monthly'))).toMatch(/class="[^"]*bg-papeliz-gradient-start[^"]*"[^>]*>Upgrade<\/button>/)
    const [, downgradeClassName] = /class="([^"]*)"[^>]*>Downgrade<\/button>/.exec(renderCardAction(createTestPlanOffer('standard', 'yearly'))) ?? []
    const downgradeClassNames = downgradeClassName?.split(' ') ?? []
    // A soft red ground, red text and a soft red edge, in place of the outline's grey edge and ink.
    expect(downgradeClassNames).toContain('bg-papeliz-diff-removed')
    expect(downgradeClassNames).toContain('text-papeliz-diff-removed-ink')
    expect(downgradeClassNames).toContain('border-[color:color-mix(in_srgb,var(--color-papeliz-diff-removed-ink)_30%,var(--color-papeliz-surface))]')
    expect(downgradeClassNames).not.toContain('border-papeliz-line-strong')
    expect(downgradeClassNames).not.toContain('text-papeliz-ink')
    expect(downgradeClassNames).not.toContain('hover:bg-papeliz-hover')
    expect(renderCardAction(createTestPlanOffer('standard', 'yearly'))).not.toContain('bg-papeliz-gradient-start')
    const syncWaitingPlanDowngrade = { nextSyncPlanName: 'standard', nextSyncBillingPeriod: 'monthly', syncPlanDowngradeAt: changeDay } as const
    const keepPlanCardAction = renderCardAction(createTestPlanOffer('plus', 'monthly'), { syncWaitingPlanDowngrade })
    expect(keepPlanCardAction).toMatch(/class="[^"]*border-papeliz-line-strong[^"]*"[^>]*>Keep Plan<\/button>/)
    expect(keepPlanCardAction).not.toContain('bg-papeliz-gradient-start')
    expect(keepPlanCardAction).not.toContain('bg-papeliz-diff-removed-ink')
  })

  it('marks the waiting downgrade’s card with its day, and offers Keep Plan on the current card', () => {
    const syncWaitingPlanDowngrade = { nextSyncPlanName: 'standard', nextSyncBillingPeriod: 'monthly', syncPlanDowngradeAt: changeDay } as const
    expect(renderCardAction(createTestPlanOffer('standard', 'monthly'), { syncWaitingPlanDowngrade })).toMatch(/>From [^<]+</)
    expect(renderCardAction(createTestPlanOffer('plus', 'monthly'), { syncWaitingPlanDowngrade })).toContain('>Keep Plan</button>')
  })

  it('offers no change while the subscription ends at its period’s end or retries a payment', () => {
    expect(renderCardAction(createTestPlanOffer('pro', 'monthly'), { isSyncPlanChangeOpen: false })).toBe('')
    expect(renderCardAction(createTestPlanOffer('plus', 'monthly'), { isSyncPlanChangeOpen: false })).toBe('Current')
  })
})

describe('the plan change confirm’s words', () => {
  const createTestReading = (planChangeReadingChanges: Partial<PapelizSyncPlanChangeReading>): PapelizSyncPlanChangeReading => ({
    syncPlanChangeKind: 'downgrade',
    nextSyncPlanName: 'standard',
    nextSyncBillingPeriod: 'monthly',
    syncPlanChangeTakesEffectAt: changeDay,
    syncStorageOverByteLength: 0,
    syncedVaultOverCount: 0,
    isSyncPlanChanged: false,
    ...planChangeReadingChanges,
  })

  // The renewal day as the lines write it, kept on one line.
  const changeDayWords = describePapelizSyncDay(changeDay, currentTime).replaceAll(' ', '\u00a0')
  const plusMonthlyRenewingOnChangeDay = { syncSubscriptionRenewsAt: changeDay, currentSyncBillingPeriod: 'monthly' } as const

  it('says an upgrade starts right away and charges only the difference today, naming the renewal day when it can’t move', () => {
    const upgradeReading = createTestReading({ syncPlanChangeKind: 'upgrade', nextSyncPlanName: 'pro', nextSyncBillingPeriod: 'monthly', syncPlanChangeTakesEffectAt: null })
    expect(describePapelizSyncPlanChangeConfirm(upgradeReading, 'plus', currentTime, plusMonthlyRenewingOnChangeDay)).toEqual({
      planChangeConfirmTitle: 'Upgrade to Pro',
      planChangeConfirmLines: [
        'Pro starts right away, with its higher limits.',
        `Today you’re charged only the difference for the days left until ${changeDayWords}. From ${changeDayWords}, you pay the price above.`,
      ],
      planChangeConfirmButtonLabel: 'Upgrade',
    })
    // A change of billing period may move the billing day, and an unknown day isn't named: no day in either.
    const undatedChargeLine = 'Today you’re charged only the difference for the rest of your current billing period. After that, you pay the price above at each renewal.'
    expect(
      describePapelizSyncPlanChangeConfirm({ ...upgradeReading, nextSyncBillingPeriod: 'yearly' }, 'plus', currentTime, plusMonthlyRenewingOnChangeDay).planChangeConfirmLines[1],
    ).toBe(undatedChargeLine)
    expect(describePapelizSyncPlanChangeConfirm(upgradeReading, 'plus', currentTime).planChangeConfirmLines[1]).toBe(undatedChargeLine)
  })

  it('says the same plan on the other period only changes how it is billed', () => {
    const switchConfirm = describePapelizSyncPlanChangeConfirm(
      createTestReading({ syncPlanChangeKind: 'upgrade', nextSyncPlanName: 'plus', nextSyncBillingPeriod: 'yearly', syncPlanChangeTakesEffectAt: null }),
      'plus',
      currentTime,
      plusMonthlyRenewingOnChangeDay,
    )
    expect(switchConfirm).toEqual({
      planChangeConfirmTitle: 'Switch Plus to Yearly',
      planChangeConfirmLines: [
        'You keep Plus, now billed yearly.',
        'Today you’re charged only the difference for the rest of your current billing period. After that, you pay the price above at each renewal.',
      ],
      planChangeConfirmButtonLabel: 'Switch',
    })
  })

  it('keeps the charge in view in two parts: the difference, then today until the renewal day, or for this period', () => {
    const upgradeReadingForWords = createTestReading({ syncPlanChangeKind: 'upgrade', nextSyncPlanName: 'pro', nextSyncBillingPeriod: 'monthly', syncPlanChangeTakesEffectAt: null })
    expect(describePapelizSyncUpgradeChargeRows(upgradeReadingForWords, currentTime, plusMonthlyRenewingOnChangeDay, false)).toEqual(['You’re charged only the difference', `today, until ${changeDayWords}.`])
    expect(describePapelizSyncUpgradeChargeRows({ ...upgradeReadingForWords, nextSyncBillingPeriod: 'yearly' }, currentTime, plusMonthlyRenewingOnChangeDay, false)).toEqual([
      'You’re charged only the difference',
      'today, for this billing period.',
    ])
    expect(describePapelizSyncUpgradeChargeRows(upgradeReadingForWords, currentTime, plusMonthlyRenewingOnChangeDay, true)).toEqual(['This is your current plan.', 'Nothing is charged today.'])
  })

  it('prices an upgrade for one month, with its currency and how it is billed, never the year’s total', () => {
    expect(describePapelizSyncUpgradePrice('$16', 'USD', 'yearly')).toEqual({
      upgradePriceForMonth: '$16',
      upgradePriceCurrencyCode: 'USD',
      upgradePriceBillingLine: 'Per month, billed yearly',
    })
    expect(describePapelizSyncUpgradePrice('$20', 'USD', 'monthly').upgradePriceBillingLine).toBe('Billed monthly')
    // A price that already names its currency doesn't name it twice.
    expect(describePapelizSyncUpgradePrice('0.00 XTS', 'XTS', 'monthly').upgradePriceCurrencyCode).toBeNull()
  })

  it('says when a downgrade starts, that nothing is charged, and how far the account is over', () => {
    const downgradeConfirm = describePapelizSyncPlanChangeConfirm(createTestReading({ syncStorageOverByteLength: 2_400_000_000, syncedVaultOverCount: 2 }), 'plus', currentTime)
    expect(downgradeConfirm.planChangeConfirmTitle).toBe('Downgrade to Standard?')
    expect(downgradeConfirm.planChangeConfirmButtonLabel).toBe('Downgrade')
    expect(downgradeConfirm.planChangeConfirmLines).toEqual([
      `You keep Plus until ${changeDayWords}. Then Standard starts.`,
      `Nothing is charged today. From ${changeDayWords}, you pay the Standard price.`,
      `You’re using 2.4 GB more than Standard allows. From ${changeDayWords}, your changes won’t sync until you free up space.`,
      'You have 2 more synced vaults than Standard allows. They keep syncing, but you can’t add another until you’re under the limit.',
    ])
    expect(describePapelizSyncPlanChangeConfirm(createTestReading({}), 'plus', currentTime).planChangeConfirmLines).toHaveLength(2)
    // No line speaks of refunds.
    expect(downgradeConfirm.planChangeConfirmLines.join(' ')).not.toMatch(/refund/i)
  })

  it('lays a downgrade out fact by fact: when it starts, what is charged, then what is over, with the risk of data loss', () => {
    const downgradeFacts = describePapelizSyncDowngradeConfirmFacts(createTestReading({ syncStorageOverByteLength: 14_000_000_000, syncedVaultOverCount: 1 }), 'plus', currentTime, {
      nextSyncDisplayPricePerMonth: '$4',
      nextSyncStorageByteLimit: 10_000_000_000,
    })
    expect(downgradeFacts).toEqual([
      { downgradeFactKind: 'plan-change-day', downgradeFactTitle: `Standard from ${changeDayWords}`, downgradeFactLine: 'You keep Plus until then. Billed monthly.', downgradeFactRiskLine: null },
      { downgradeFactKind: 'charge', downgradeFactTitle: 'Nothing charged today', downgradeFactLine: 'Then $4 a month.', downgradeFactRiskLine: null },
      {
        downgradeFactKind: 'storage-over',
        downgradeFactTitle: '14 GB over Standard’s 10 GB',
        downgradeFactLine: `From ${changeDayWords}, your changes won’t sync until you free up space.`,
        downgradeFactRiskLine: 'Risk of data loss: changes that don’t sync are only on this device.',
      },
      {
        downgradeFactKind: 'vaults-over',
        downgradeFactTitle: '1 synced vault over Standard’s limit',
        downgradeFactLine: 'They keep syncing, but you can’t add another until you’re under the limit.',
        downgradeFactRiskLine: null,
      },
    ])
    // Within the smaller plan's limits, and with no price from the offers: only when it starts and the charge.
    expect(describePapelizSyncDowngradeConfirmFacts(createTestReading({}), 'plus', currentTime, { nextSyncDisplayPricePerMonth: null, nextSyncStorageByteLimit: null }).map((downgradeFact) => downgradeFact.downgradeFactLine)).toEqual([
      'You keep Plus until then. Billed monthly.',
      'Then the Standard price.',
    ])
  })

  it('says keeping the plan drops the waiting change', () => {
    const keepConfirm = describePapelizSyncPlanChangeConfirm(
      createTestReading({ syncPlanChangeKind: 'downgrade-withdrawn', nextSyncPlanName: 'plus', syncPlanChangeTakesEffectAt: null }),
      'plus',
      currentTime,
    )
    expect(keepConfirm).toEqual({
      planChangeConfirmTitle: 'Keep Plus?',
      planChangeConfirmLines: ['Your waiting plan change is cancelled, and nothing is charged.'],
      planChangeConfirmButtonLabel: 'Keep Plus',
    })
  })

  it('names the waiting change and its day over the plans', () => {
    expect(describePapelizSyncWaitingPlanDowngrade('standard', 'monthly', changeDay, currentTime)).toMatch(/^Changes to Standard, billed monthly, on .+\.$/)
  })
})

describe('the plan change confirm', () => {
  const pricedTestPlanOffers: PapelizSyncPlanOfferReading[] = [
    { ...createTestPlanOffer('plus', 'monthly'), syncDisplayPrice: '$10', syncDisplayPricePerMonth: '$10', syncPriceCurrencyCode: 'USD', syncPriceInMinorUnits: 1000 },
    { ...createTestPlanOffer('plus', 'yearly'), syncDisplayPrice: '$96', syncDisplayPricePerMonth: '$8', syncPriceCurrencyCode: 'USD', syncPriceInMinorUnits: 9600 },
    { ...createTestPlanOffer('pro', 'monthly'), syncDisplayPrice: '$20', syncDisplayPricePerMonth: '$20', syncPriceCurrencyCode: 'USD', syncPriceInMinorUnits: 2000 },
    { ...createTestPlanOffer('pro', 'yearly'), syncDisplayPrice: '$192', syncDisplayPricePerMonth: '$16', syncPriceCurrencyCode: 'USD', syncPriceInMinorUnits: 19_200 },
  ]
  const renderPlanChangeDialog = (planChangeReading: PapelizSyncPlanChangeReading) =>
    renderToStaticMarkup(
      createElement(PapelizSyncPlanChangeDialog, {
        papelizSyncEngine: createPapelizSyncFakeEngine({ fakeEngineScenario: 'on' }),
        planChangeReading,
        currentSyncPlanName: 'plus',
        currentSyncBillingPeriod: 'monthly',
        syncSubscriptionRenewsAt: changeDay,
        syncPlanOffers: pricedTestPlanOffers,
        onPlanChangeDialogClose: () => undefined,
      }),
    )
  const upgradeReading = (nextSyncPlanName: PapelizSyncPlanChangeReading['nextSyncPlanName'], nextSyncBillingPeriod: PapelizSyncPlanChangeReading['nextSyncBillingPeriod']): PapelizSyncPlanChangeReading => ({
    syncPlanChangeKind: 'upgrade',
    nextSyncPlanName,
    nextSyncBillingPeriod,
    syncPlanChangeTakesEffectAt: null,
    syncStorageOverByteLength: 0,
    syncedVaultOverCount: 0,
    isSyncPlanChanged: false,
  })

  it('holds Monthly | Yearly for an upgrade to another plan, on the period pressed, with that period’s price for one month', () => {
    const upgradeMarkup = renderPlanChangeDialog(upgradeReading('pro', 'yearly'))
    expect(upgradeMarkup).toMatch(/<div role="radiogroup" aria-label="Billing period"[^>]*>/)
    expect(upgradeMarkup).toMatch(/<button[^>]*role="radio" aria-checked="true"[^>]*><span class="inline-flex items-center gap-1.5">Yearly<span/)
    expect(upgradeMarkup).toContain('>$16</span><span class="ml-1 text-[14px] text-papeliz-ink-muted">USD</span>')
    expect(upgradeMarkup).toContain('>Per month, billed yearly<')
    // The year's total isn't shown: it's only in the badge's table, which opens from its ⓘ.
    expect(upgradeMarkup).not.toContain('$192')
    expect(upgradeMarkup).toContain('>Upgrade to Pro</h2>')
    expect(renderPlanChangeDialog(upgradeReading('pro', 'monthly'))).toContain('>Billed monthly<')
  })

  it('puts the website’s “Save 3 Months” badge in the switch’s Yearly side on a computer, and a sash across the card’s corner on a phone', () => {
    const upgradeMarkup = renderPlanChangeDialog(upgradeReading('pro', 'monthly'))
    // In the switch (twice: the side itself, and the words the sliding pill shows over it), hidden on a phone.
    expect(upgradeMarkup.match(/class="inline-flex items-center gap-\[3px\][^"]*max-sm:hidden"[^>]*>Save 3 Months</g)).toHaveLength(2)
    // On a phone: the sash, a button of its own in the card's corner, named and described for screen readers.
    expect(upgradeMarkup).toMatch(/<span class="pointer-events-none absolute -top-px -right-px[^"]*sm:hidden"[^>]*><button type="button" aria-label="Save 3 Months: what each plan costs monthly and yearly" aria-describedby="([^"]+)"/)
    const [, sashDescriptionId] = /aria-label="Save 3 Months: what each plan costs monthly and yearly" aria-describedby="([^"]+)"/.exec(upgradeMarkup) ?? []
    expect(upgradeMarkup).toContain(`<p id="${sashDescriptionId}" class="sr-only">Pro: $20 a month billed monthly, $16 a month billed yearly. You save $48 a year, which is 3 months at $16.</p>`)
    // Nothing beside the price's line any more.
    expect(upgradeMarkup).not.toContain('ml-2 align-[1px] sm:hidden')
  })

  it('keeps the charge in view under the price, two rows on a phone, with the rest behind a real ⓘ button, then the plan’s details', () => {
    const upgradeMarkup = renderPlanChangeDialog(upgradeReading('pro', 'monthly'))
    const changeDayWords = describePapelizSyncDay(changeDay, currentTime).replaceAll(' ', '\u00a0')
    expect(upgradeMarkup).toContain(`<span class="max-sm:block">You’re charged only the difference</span> <span class="max-sm:block">today, until ${changeDayWords}.</span>`)
    // The ⓘ on the billing line is a button, read out with the confirm's lines.
    expect(upgradeMarkup).toMatch(/>Billed monthly<button type="button" aria-label="How you’re charged" aria-describedby="([^"]+)"/)
    const [, billingInfoTextId] = /aria-label="How you’re charged" aria-describedby="([^"]+)"/.exec(upgradeMarkup) ?? []
    expect(upgradeMarkup).toContain(`<span id="${billingInfoTextId}" class="sr-only">Pro starts right away, with its higher limits. Today you’re charged only the difference for the days left until ${changeDayWords}. From ${changeDayWords}, you pay the price above.</span>`)
    // The plan's details, with green checks, the same list on both periods.
    const planDetailLines = describePapelizSyncPlanDetailLines(pricedTestPlanOffers[2]!.syncVisiblePlanLimits)
    for (const planDetailLine of planDetailLines) expect(upgradeMarkup).toMatch(new RegExp(`<li class="flex items-center[^"]*"><svg[^>]*text-papeliz-ok[^>]*>.*?</svg>${planDetailLine}</li>`))
    expect(renderPlanChangeDialog(upgradeReading('pro', 'yearly')).match(/<li class="flex items-center/g)).toHaveLength(planDetailLines.length)
    // A change of period names no day.
    expect(renderPlanChangeDialog(upgradeReading('pro', 'yearly'))).toContain('<span class="max-sm:block">today, for this billing period.</span>')
  })

  it('holds the switch for the same plan too, as Upgrade does, and on the period paid now offers nothing to press', () => {
    const switchMarkup = renderPlanChangeDialog(upgradeReading('plus', 'yearly'))
    expect(switchMarkup).toMatch(/<div role="radiogroup" aria-label="Billing period"[^>]*>/)
    expect(switchMarkup).toMatch(/<button[^>]*role="radio" aria-checked="true"[^>]*><span class="inline-flex items-center gap-1.5">Yearly<span/)
    expect(switchMarkup).toContain('>$8</span>')
    expect(switchMarkup).toContain('>Switch Plus to Yearly</h2>')
    // On Monthly, the period paid now: its price, the current plan in the charge's two rows, and a Current Plan that
    // can't be pressed.
    const currentPeriodMarkup = renderPlanChangeDialog(upgradeReading('plus', 'monthly'))
    expect(currentPeriodMarkup).toContain('>$10</span>')
    expect(currentPeriodMarkup).toContain('<span class="max-sm:block">This is your current plan.</span> <span class="max-sm:block">Nothing is charged today.</span>')
    expect(currentPeriodMarkup).toMatch(/<button type="button"[^>]*disabled=""[^>]*>Current Plan<\/button>/)
  })

  it('has no switch and no large price for a downgrade, only its facts with their icons and a Downgrade button', () => {
    const downgradeMarkup = renderPlanChangeDialog({ ...upgradeReading('standard', 'monthly'), syncPlanChangeKind: 'downgrade', syncPlanChangeTakesEffectAt: changeDay })
    expect(downgradeMarkup).not.toContain('role="radiogroup"')
    expect(downgradeMarkup).not.toContain('text-[30px]')
    expect(downgradeMarkup).not.toContain('How you’re charged')
    expect(downgradeMarkup).toContain('>Downgrade to Standard?</h2>')
    expect(downgradeMarkup).toMatch(/<p class="[^"]*font-semibold">Standard from .+<\/p><p class="[^"]*">You keep Plus until then\. Billed monthly\.<\/p>/)
    expect(downgradeMarkup).toContain('>Nothing charged today</p>')
    expect(downgradeMarkup).toContain('lucide-calendar-clock')
    expect(downgradeMarkup).toContain('lucide-credit-card')
    expect(downgradeMarkup).toMatch(/<button type="button"[^>]*>Downgrade<\/button>/)
  })
})

describe('the fake engine’s plan changes', () => {
  it('asks first with nothing changed, then upgrades at once', async () => {
    const papelizSyncFakeEngine = createPapelizSyncFakeEngine({ fakeEngineScenario: 'on' })
    const askOutcome = await papelizSyncFakeEngine.changeSyncPlan('plus', 'yearly', false)
    expect(askOutcome).toEqual({ syncActionOutcome: 'done', syncActionDoneValue: expect.objectContaining({ syncPlanChangeKind: 'upgrade', isSyncPlanChanged: false }) })
    expect(papelizSyncFakeEngine.getSyncEngineSnapshot().syncAccount).toEqual(expect.objectContaining({ syncPlanName: 'plus', syncBillingPeriod: 'monthly' }))
    expect(await papelizSyncFakeEngine.changeSyncPlan('plus', 'yearly', true)).toMatchObject({ syncActionOutcome: 'done' })
    expect(papelizSyncFakeEngine.getSyncEngineSnapshot().syncAccount).toEqual(expect.objectContaining({ syncPlanName: 'plus', syncBillingPeriod: 'yearly', syncWaitingPlanDowngrade: null }))
  })

  it('keeps the plan while a downgrade waits, says how far it is over, and keeps the plan again on request', async () => {
    const papelizSyncFakeEngine = createPapelizSyncFakeEngine({ fakeEngineScenario: 'over-storage' })
    const askOutcome = await papelizSyncFakeEngine.changeSyncPlan('standard', 'monthly', false)
    if (askOutcome.syncActionOutcome !== 'done') throw new Error('The fake refused the downgrade')
    expect(askOutcome.syncActionDoneValue).toEqual(expect.objectContaining({ syncPlanChangeKind: 'downgrade', syncStorageOverByteLength: 90e9 }))
    await papelizSyncFakeEngine.changeSyncPlan('standard', 'monthly', true)
    const waitingAccount = papelizSyncFakeEngine.getSyncEngineSnapshot().syncAccount
    expect(waitingAccount).toEqual(expect.objectContaining({ syncPlanName: 'plus', syncBillingPeriod: 'monthly' }))
    expect(waitingAccount?.syncWaitingPlanDowngrade).toEqual(expect.objectContaining({ nextSyncPlanName: 'standard', nextSyncBillingPeriod: 'monthly' }))
    expect(await papelizSyncFakeEngine.changeSyncPlan('plus', 'monthly', true)).toEqual({
      syncActionOutcome: 'done',
      syncActionDoneValue: expect.objectContaining({ syncPlanChangeKind: 'downgrade-withdrawn' }),
    })
    expect(papelizSyncFakeEngine.getSyncEngineSnapshot().syncAccount?.syncWaitingPlanDowngrade).toBeNull()
  })

  it('refuses an account with no paid plan', async () => {
    const papelizSyncFakeEngine = createPapelizSyncFakeEngine({ fakeEngineScenario: 'not-subscribed' })
    expect(await papelizSyncFakeEngine.changeSyncPlan('plus', 'yearly', false)).toMatchObject({ syncActionOutcome: 'failed', syncActionFailureKind: 'subscription-required' })
  })
})
