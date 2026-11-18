// The local Workers' front door for `webapp start sync-local` (papeliz-launcher.mjs). One `wrangler dev`
// runs this Worker first, beside the real Account Worker and Sync Worker; only the first Worker of a
// `wrangler dev` answers on its port, so this one hands each request on:
// - `/api/account/*` to the Account Worker, `/api/sync/*` (the live connection and the pack transfers
//   included) to the Sync Worker and `/api/templates/*` to the Templates Worker, by service binding;
// - `/papeliz-sync-local-workers/account-plan`: GET lists the local accounts and their plans; POST
//   gives them a plan, Free as a sign-in does and a paid one as the payment provider's webhook does.
// It never runs on Cloudflare. The webapp's dev server proxies these paths here
// (papeliz-sync-engine-vite-plugin.mjs).

const papelizSyncLocalAccountPlanPath = '/papeliz-sync-local-workers/account-plan'
const papelizSyncLocalPlanNames = ['free', 'standard', 'plus', 'pro']
const papelizSyncLocalFreePlanName = 'free'
const papelizSyncLocalBillingPeriodDayCounts = { monthly: 30, yearly: 365 }
// Each place's account databases, as the Account Worker binds them (its wrangler.jsonc).
const papelizSyncPlaceAccountDatabaseBindingPattern = /^PAPELIZ_ACCOUNT_D1_[A-Z]+_S\d{4}$/

// The local accounts, from every place's account databases (the same local D1 databases, each bound here
// under the Account Worker's own binding name), oldest first.
async function listPapelizSyncLocalAccounts(routerBindings) {
  const localAccountRows = []
  for (const [routerBindingName, placeAccountDatabase] of Object.entries(routerBindings)) {
    if (!papelizSyncPlaceAccountDatabaseBindingPattern.test(routerBindingName)) continue
    const { results: databaseAccountRows } = await placeAccountDatabase
      .prepare('SELECT papeliz_sync_account_id, sync_plan_name, sync_subscription_state, sync_account_created_at FROM papeliz_account_entries')
      .all()
    localAccountRows.push(...databaseAccountRows)
  }
  localAccountRows.sort((olderAccountRow, newerAccountRow) => olderAccountRow.sync_account_created_at - newerAccountRow.sync_account_created_at)
  return localAccountRows.map((localAccountRow) => ({
    papelizSyncAccountId: localAccountRow.papeliz_sync_account_id,
    syncPlanName: localAccountRow.sync_plan_name,
    syncSubscriptionState: localAccountRow.sync_subscription_state,
  }))
}

// A paid plan, active in its billing period and renewing at the period's end, set at once. The account then
// follows a subscription, as one bought through checkout does, so the plan-change dialog and the account
// page's billing read it as they would a real one: an event that changes nothing names a local
// subscription, which the account takes only while it follows none (a test-mode purchase's subscription
// stays followed). A confirmed plan change still asks the payment provider, which has no local
// subscription: only the test-mode run, with real webhooks, completes one.
async function setPapelizSyncLocalPaidPlan(accountStub, papelizSyncLocalAccountId, syncPlanName, syncBillingPeriod, nowAt) {
  const subscriptionChangeOutcome = await accountStub.applyPapelizSyncSubscriptionChange({
    syncPlanName,
    syncBillingPeriod,
    syncSubscriptionState: 'active',
    syncSubscriptionRenewsAt: nowAt + papelizSyncLocalBillingPeriodDayCounts[syncBillingPeriod] * 86_400_000,
    syncSubscriptionEndsAt: null,
    syncReadOnlyUntil: null,
    syncSyncedCopyDeletedAt: null,
    papelizSyncRequestedAt: nowAt,
  })
  if (subscriptionChangeOutcome.syncAccountRpcOutcome !== 'done') return subscriptionChangeOutcome
  await accountStub.applyPapelizSyncBillingEvent({
    paymentEventId: `papeliz-sync-local-plan-switch-${crypto.randomUUID()}`,
    paymentEventCreatedAt: nowAt,
    paymentSubscriptionId: `sub_papeliz_local_${papelizSyncLocalAccountId.split('_').at(-1)}`,
    paymentCustomerId: null,
    syncBillingEffect: { syncBillingEffectKind: 'no-change' },
    papelizSyncRequestedAt: nowAt,
  })
  return subscriptionChangeOutcome
}

// `{ "syncPlanName": "free" | "standard" | "plus" | "pro" | null, "syncBillingPeriod"?: "monthly" | "yearly",
// "papelizSyncAccountId"?: "pzacct_…" }`: an active subscription to a paid plan in that period (monthly
// unless named), Free with no subscription, or no plan at all (until the next sign-in gives Free), for the
// one account or else every local account.
async function setPapelizSyncLocalAccountPlan(localAccountPlanRequest, routerBindings) {
  const { papelizSyncAccountId, syncPlanName, syncBillingPeriod = 'monthly' } = await localAccountPlanRequest.json().catch(() => ({}))
  if (syncPlanName !== null && !papelizSyncLocalPlanNames.includes(syncPlanName)) {
    return Response.json({ localAccountPlanError: `syncPlanName must be one of ${papelizSyncLocalPlanNames.join(', ')}, or null` }, { status: 400 })
  }
  if (!Object.hasOwn(papelizSyncLocalBillingPeriodDayCounts, syncBillingPeriod)) {
    return Response.json({ localAccountPlanError: 'syncBillingPeriod, when given, must be monthly or yearly' }, { status: 400 })
  }
  if (papelizSyncAccountId !== undefined && (typeof papelizSyncAccountId !== 'string' || !/^pzacct_[a-z]+_[a-z2-7]{26}$/.test(papelizSyncAccountId))) {
    return Response.json({ localAccountPlanError: 'papelizSyncAccountId, when given, must be an account ID (pzacct_…)' }, { status: 400 })
  }
  const papelizSyncAccountIds =
    papelizSyncAccountId === undefined ? (await listPapelizSyncLocalAccounts(routerBindings)).map((localAccount) => localAccount.papelizSyncAccountId) : [papelizSyncAccountId]
  // The local runtime has no jurisdictions, so every Account Durable Object is named by its account ID.
  const accountDurableObjectNamespace = routerBindings.PAPELIZ_SYNC_ACCOUNT_DURABLE_OBJECT
  const nowAt = Date.now()
  const isPaidPlan = syncPlanName !== null && syncPlanName !== papelizSyncLocalFreePlanName
  const localAccountPlanOutcomes = {}
  for (const papelizSyncLocalAccountId of papelizSyncAccountIds) {
    const accountStub = accountDurableObjectNamespace.get(accountDurableObjectNamespace.idFromName(papelizSyncLocalAccountId))
    localAccountPlanOutcomes[papelizSyncLocalAccountId] = isPaidPlan
      ? await setPapelizSyncLocalPaidPlan(accountStub, papelizSyncLocalAccountId, syncPlanName, syncBillingPeriod, nowAt)
      : await accountStub.applyPapelizSyncSubscriptionChange({
          syncPlanName,
          syncBillingPeriod: null,
          syncSubscriptionState: 'not-subscribed',
          syncSubscriptionRenewsAt: null,
          syncSubscriptionEndsAt: null,
          syncReadOnlyUntil: null,
          syncSyncedCopyDeletedAt: null,
          papelizSyncRequestedAt: nowAt,
        })
  }
  return Response.json(localAccountPlanOutcomes)
}

export default {
  async fetch(routerRequest, routerBindings) {
    const routerRequestPath = new URL(routerRequest.url).pathname
    if (routerRequestPath.startsWith('/api/account/')) return routerBindings.PAPELIZ_SYNC_ACCOUNT_WORKER.fetch(routerRequest)
    if (routerRequestPath.startsWith('/api/templates/')) return routerBindings.PAPELIZ_TEMPLATE_GALLERY_WORKER.fetch(routerRequest)
    if (routerRequestPath.startsWith('/api/sync/')) return routerBindings.PAPELIZ_SYNC_VAULT_WORKER.fetch(routerRequest)
    if (routerRequestPath === papelizSyncLocalAccountPlanPath && routerRequest.method === 'GET') return Response.json(await listPapelizSyncLocalAccounts(routerBindings))
    if (routerRequestPath === papelizSyncLocalAccountPlanPath && routerRequest.method === 'POST') return setPapelizSyncLocalAccountPlan(routerRequest, routerBindings)
    return new Response('Not a Papeliz Sync path', { status: 404 })
  },
}
