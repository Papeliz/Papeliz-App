import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { PapelizSyncPlanChangeReading, PapelizSyncPlanOfferReading, PapelizSyncWaitingPlanDowngradeReading } from './papeliz-sync-engine-contract'
import { createPapelizSyncFakeEngine } from './papeliz-sync-fake-engine'
import { PapelizSyncPlanChangeCardAction } from './papeliz-sync-plan-offers'
import { describePapelizSyncPlanChangeConfirm, describePapelizSyncWaitingPlanDowngrade } from './papeliz-sync-screen-words'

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

  it('says an upgrade is charged now', () => {
    const upgradeConfirm = describePapelizSyncPlanChangeConfirm(
      createTestReading({ syncPlanChangeKind: 'upgrade', nextSyncPlanName: 'pro', nextSyncBillingPeriod: 'yearly', syncPlanChangeTakesEffectAt: null }),
      'plus',
      currentTime,
    )
    expect(upgradeConfirm.planChangeConfirmTitle).toBe('Upgrade to Pro, billed yearly?')
    expect(upgradeConfirm.planChangeConfirmLines.join(' ')).toContain('charged the difference for the rest of this billing period today')
    expect(upgradeConfirm.planChangeConfirmButtonLabel).toBe('Upgrade and Pay')
  })

  it('says when a downgrade starts, that nothing is charged, and how far the account is over', () => {
    const downgradeConfirm = describePapelizSyncPlanChangeConfirm(createTestReading({ syncStorageOverByteLength: 2_400_000_000, syncedVaultOverCount: 2 }), 'plus', currentTime)
    expect(downgradeConfirm.planChangeConfirmTitle).toBe('Change to Standard, billed monthly?')
    expect(downgradeConfirm.planChangeConfirmLines).toEqual([
      expect.stringMatching(/^You keep Plus until .+, then Standard starts\.$/),
      'Nothing is charged or refunded now. Your next renewal bills the new price.',
      expect.stringMatching(/^You’re storing 2\.4 GB more than Standard holds\. From .+, uploads pause until you free up space\. Nothing is deleted\.$/),
      'You have 2 more synced vaults than Standard allows. They keep syncing, but you can’t add another until you’re under the limit.',
    ])
    expect(describePapelizSyncPlanChangeConfirm(createTestReading({}), 'plus', currentTime).planChangeConfirmLines).toHaveLength(2)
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
