import { RefreshCw, ShieldCheck } from 'lucide-react'
import { createElement, Fragment } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { PapelizSyncSignInPageLinks } from './papeliz-sync-blocked-sign-in-links'
import { PapelizSyncAccountBannedStep } from './papeliz-sync-account-banned-step'
import { createPapelizSyncFakeEngine } from './papeliz-sync-fake-engine'
import { PapelizSyncFreshSignInStep } from './papeliz-sync-fresh-sign-in-step'
import { PapelizSyncDialogFrame, PapelizSyncDialogSteps, PapelizSyncPageRow } from './papeliz-sync-page-parts'
import { describePapelizSyncVaultRemovalFreshSignInLine } from './papeliz-sync-screen-words'
import { papelizSyncWhatSyncsSwitchRows, PapelizSyncWhatSyncsSection } from './papeliz-sync-page'
import { PapelizSyncCurrentPlanPill, PapelizSyncPlanCard } from './papeliz-sync-plan-offers'
import { isPapelizSyncSyncedVaultsPageFooterShown, isPapelizSyncSyncedVaultsPageSubtitleShown, PapelizSyncSyncedVaultsSignInStep } from './papeliz-sync-synced-vaults-page'
import { PapelizSyncNowButton, PapelizSyncVaultSyncModeRow } from './papeliz-sync-vault-sync-mode-and-sync-now'

// The start page's Synced Vaults before sign-in, the links a blocked sign-in tab leaves, a plan card on
// the Plans tab, and the Sync page of a closed (banned) account, as markup.

const exampleSyncSignInPageUrl = 'https://papeliz.com/account/?papeliz-sync-sign-in=example'

function renderSyncedVaultsSignInStep(
  syncedVaultsSignInStep: 'waiting-for-fetch' | 'signed-out' | 'device-removed' | 'waiting-for-sign-in',
  blockedSyncSignInPageUrl: string | null = null,
): string {
  return renderToStaticMarkup(createElement(PapelizSyncSyncedVaultsSignInStep, { syncedVaultsSignInStep, blockedSyncSignInPageUrl, onSignInClick: () => undefined }))
}

describe('Synced Vaults before sign-in', () => {
  it('has Sign In in the middle under the heading, with no extra lines, on the first step and when signed out', () => {
    for (const syncedVaultsSignInStep of ['waiting-for-fetch', 'signed-out', 'device-removed'] as const) {
      const signInStepMarkup = renderSyncedVaultsSignInStep(syncedVaultsSignInStep)
      expect(signInStepMarkup).toContain('>Sign In</button>')
      expect(signInStepMarkup).not.toContain('>Fetch</button>')
      expect(signInStepMarkup).not.toContain('in a new tab')
      expect(signInStepMarkup).not.toContain('No subscription')
    }
    expect(renderSyncedVaultsSignInStep('waiting-for-fetch')).toContain('>Synced Vaults<')
    expect(renderSyncedVaultsSignInStep('signed-out')).toContain('Sign In to See Your Synced Vaults')
    expect(renderSyncedVaultsSignInStep('device-removed')).toContain('This device was signed out of Sync.')
  })

  it('has no footer before sign-in, and the footer for a step’s action once signed in', () => {
    for (const syncedVaultsPageStep of ['waiting-for-fetch', 'signed-out', 'device-removed', 'waiting-for-sign-in'] as const) {
      expect(isPapelizSyncSyncedVaultsPageFooterShown(syncedVaultsPageStep)).toBe(false)
    }
    for (const syncedVaultsPageStep of ['engine-not-loaded', 'reading-account', 'no-subscription', 'subscription-held', 'account-banned', 'synced-vault-list'] as const) {
      expect(isPapelizSyncSyncedVaultsPageFooterShown(syncedVaultsPageStep)).toBe(true)
    }
  })

  it('shows the sign-in link and Copy Link in the middle while a blocked sign-in waits, on either step', () => {
    for (const syncedVaultsSignInStep of ['waiting-for-sign-in', 'signed-out'] as const) {
      const blockedStepMarkup = renderSyncedVaultsSignInStep(syncedVaultsSignInStep, exampleSyncSignInPageUrl)
      expect(blockedStepMarkup).toContain('Sign In to See Your Synced Vaults')
      expect(blockedStepMarkup).toContain('>Copy Link</button>')
      expect(blockedStepMarkup).not.toContain('>Sign In</button>')
    }
    // A tab that opened: the page waits for it.
    expect(renderSyncedVaultsSignInStep('waiting-for-sign-in')).toContain('Finish Signing In in the New Tab')
  })
})

describe('the Synced Vaults page of a closed (banned) account', () => {
  it('drops the line about downloading for a closed account, and keeps it on every other step', () => {
    expect(isPapelizSyncSyncedVaultsPageSubtitleShown('account-banned')).toBe(false)
    for (const syncedVaultsPageStep of ['reading-account', 'no-subscription', 'subscription-held', 'synced-vault-list'] as const) {
      expect(isPapelizSyncSyncedVaultsPageSubtitleShown(syncedVaultsPageStep)).toBe(true)
    }
  })

  it('shows the closed step in the page’s middle, with Sign Out and no other action', () => {
    const accountBannedStepMarkup = renderToStaticMarkup(
      createElement(PapelizSyncAccountBannedStep, { isSignOutRunning: false, signOutFailureWords: null, onSignOutClick: () => undefined, accountBannedStepClassName: 'flex-1 justify-center px-2 pb-3' }),
    )
    expect(accountBannedStepMarkup).toContain('class="flex flex-col items-center gap-2 text-center flex-1 justify-center px-2 pb-3"')
    expect(accountBannedStepMarkup).toContain('>This Sync Account Is Closed</p>')
    expect(accountBannedStepMarkup).not.toContain('Download a vault')
    expect(accountBannedStepMarkup.match(/<button/g)).toHaveLength(1)
  })
})

describe('"Confirm It’s You" before an action that needs a recent sign-in', () => {
  const renderFreshSignInStep = (freshSignInStepProps: {
    freshSignInLine?: string
    freshSignInLinePlace?: 'under-title' | 'in-info-tip'
    freshSignInDialogContext?: ReturnType<typeof createElement>
    onFreshSignInNotNow?: () => void
  }) =>
    renderToStaticMarkup(
      createElement(PapelizSyncFreshSignInStep, {
        papelizSyncEngine: createPapelizSyncFakeEngine({ fakeEngineScenario: 'on' }),
        onSignedInAgain: () => undefined,
        onFreshSignInStopped: () => undefined,
        ...freshSignInStepProps,
      }),
    )

  it('stands in for a dialog’s header and footer: the title, the line, what the dialog is doing under a thin line, then Not Now and Sign In Again at the dialog’s size', () => {
    const dialogStepMarkup = renderFreshSignInStep({
      freshSignInDialogContext: createElement('span', null, '✓ End-to-end — ✓ Passphrase — 3 Re-Sync'),
      onFreshSignInNotNow: () => undefined,
    })
    expect(dialogStepMarkup).toMatch(
      /^<div class="[^"]*bg-papeliz-blue-soft[^"]*"><p class="text-\[15px\] leading-snug font-semibold">Confirm It’s You<\/p><p class="mt-1 text-\[13px\] leading-\[1\.45\]">To finalize this change, we need a recent sign‑in to confirm it’s you\.<\/p><div class="mt-2\.5 border-t border-papeliz-blue-line pt-2\.5"><span>✓ End-to-end — ✓ Passphrase — 3 Re-Sync<\/span><\/div><div class="mt-3 grid grid-cols-2 gap-2"><button[^>]*>Not Now<\/button><button[^>]*>Sign In Again<\/button><\/div><\/div>$/,
    )
    // The dialog's own button size (36 px), not the page box's small pills, in the matched pair.
    expect(dialogStepMarkup).toMatch(/<button[^>]*class="[^"]*\bh-9\b[^"]*border-papeliz-ink\/35|<button[^>]*class="[^"]*border-papeliz-ink\/35[^"]*\bh-9\b/)
    expect(dialogStepMarkup).not.toContain('h-[30px]')
  })

  it('says why in general, with Sign In Again at the right edge, where no dialog hands it its header', () => {
    const freshSignInStepMarkup = renderFreshSignInStep({})
    expect(freshSignInStepMarkup).toContain('>Confirm It’s You</p>')
    expect(freshSignInStepMarkup).toContain('To finalize this change, we need a recent sign‑in to confirm it’s you.')
    expect(freshSignInStepMarkup.match(/<button/g)).toHaveLength(1)
    // The confirming action on the right, even alone.
    expect(freshSignInStepMarkup).toMatch(/<div class="mt-2 flex justify-end"><button[^>]*>Sign In Again<\/button><\/div>/)
  })

  it('keeps Remove from Sync’s box compact: the title with an ⓘ holding the vault’s line, then Not Now on the left and Sign In Again on the right, half the row each', () => {
    const vaultRemovalStepMarkup = renderFreshSignInStep({
      freshSignInLine: describePapelizSyncVaultRemovalFreshSignInLine('Work'),
      freshSignInLinePlace: 'in-info-tip',
      onFreshSignInNotNow: () => undefined,
    })
    expect(vaultRemovalStepMarkup).toMatch(/<p class="flex items-center font-semibold">Confirm It’s You<button[^>]*aria-label="About Confirm It’s You"/)
    // The line is the ⓘ's words for screen readers, not a line of its own in the box.
    expect(vaultRemovalStepMarkup).toContain('class="sr-only">To remove “Work” from Sync, confirm it’s you by signing in again. The sign-in page opens in a new tab.</span>')
    expect(vaultRemovalStepMarkup.match(/To remove “Work” from Sync/g)).toHaveLength(1)
    // Two pills (the ⓘ is the third button), Not Now first, each half the row.
    expect(vaultRemovalStepMarkup).toMatch(/<div class="mt-2 grid grid-cols-2 gap-2"><button[^>]*>Not Now<\/button><button[^>]*>Sign In Again<\/button><\/div>/)
    // Not Now and Sign In Again wear the matched pair: an outline in the ink color at 35%, and the darker-blue edge.
    expect(vaultRemovalStepMarkup).toMatch(/<button[^>]*class="[^"]*border-papeliz-ink\/35[^"]*"[^>]*>Not Now<\/button>/)
    expect(vaultRemovalStepMarkup).toMatch(/<button[^>]*class="[^"]*border-\[color-mix\(in_srgb,var\(--color-papeliz-gradient-start\)_72%,black\)\][^"]*"[^>]*>Sign In Again<\/button>/)
  })
})

describe('a Sync dialog’s steps line', () => {
  it('draws a done step in the green leaned toward the text color, so it reads in both themes, and the current one in blue', () => {
    const stepsMarkup = renderToStaticMarkup(createElement(PapelizSyncDialogSteps, { syncDialogStepLabels: ['End-to-end', 'Passphrase', 'Re-Sync'], currentSyncDialogStepIndex: 1 }))
    expect(stepsMarkup).toContain('<span class="text-[color-mix(in_srgb,var(--color-papeliz-ok)_85%,var(--color-papeliz-ink))]">✓ End-to-end</span>')
    expect(stepsMarkup).toContain('<span class="text-papeliz-blue">2 Passphrase</span>')
    expect(stepsMarkup).not.toContain('text-papeliz-ok')
  })
})

describe('a Sync dialog’s frame', () => {
  const renderDialogFrame = (
    syncDialogHeaderPlace: 'above-body' | 'in-body' | undefined,
    syncDialogFooter: ReturnType<typeof createElement> | null,
    isSyncDialogDrawnOnOneSurface?: boolean,
  ) =>
    renderToStaticMarkup(
      createElement(
        PapelizSyncDialogFrame,
        {
          syncDialogTitleId: 'example-dialog-title',
          SyncDialogIcon: RefreshCw,
          syncDialogTitle: 'Changing “Work” to End-to-end',
          syncDialogIntro: 'Example words',
          syncDialogSteps: createElement('span', null, 'Example steps'),
          syncDialogFooter,
          syncDialogHeaderPlace,
          isSyncDialogDrawnOnOneSurface,
          isSyncDialogDrawnInPlace: true,
          onSyncDialogCancel: () => undefined,
        },
        createElement('p', null, 'Example body'),
      ),
    )

  it('draws its icon, steps and title above the body, and its footer, as every dialog does by default', () => {
    const dialogFrameMarkup = renderDialogFrame(undefined, createElement('button', null, 'Close'))
    expect(dialogFrameMarkup).toContain('Example steps')
    expect(dialogFrameMarkup).toMatch(/<h2 id="example-dialog-title" class="text-lg[^"]*">Changing “Work” to End-to-end<\/h2>/)
    expect(dialogFrameMarkup).toContain('<div class="mt-6 flex flex-wrap items-center justify-end gap-2"><button>Close</button></div>')
  })

  it('keeps the title only as the dialog’s name for screen readers when its header is in the body, and draws no footer it isn’t given', () => {
    const dialogFrameMarkup = renderDialogFrame('in-body', null)
    expect(dialogFrameMarkup).toContain('<h2 id="example-dialog-title" class="sr-only">Changing “Work” to End-to-end</h2>')
    expect(dialogFrameMarkup).not.toContain('Example steps')
    expect(dialogFrameMarkup).not.toContain('mt-6 flex')
    expect(dialogFrameMarkup).toContain('<p>Example body</p>')
  })

  it('draws an action dialog on one surface: the title with its soft blue icon, a thin line, the words, the body, the steps under a thin line, then the buttons sharing the row', () => {
    const dialogFrameMarkup = renderDialogFrame(undefined, createElement(Fragment, null, createElement('button', null, 'Back'), createElement('button', null, 'Re-Sync')), true)
    expect(dialogFrameMarkup).toMatch(/<div class="flex items-center gap-2\.5"><span class="grid size-\[34px\] flex-none place-items-center rounded-full bg-papeliz-blue-soft text-papeliz-blue"><svg[^>]*lucide-refresh-cw/)
    expect(dialogFrameMarkup).toContain(
      '<h2 id="example-dialog-title" class="min-w-0 text-[17px] leading-[1.3] font-semibold">Changing “Work” to End-to-end</h2></div><hr class="my-3 border-0 border-t border-current opacity-[.16]"/><div class="text-sm leading-normal">Example words</div><p>Example body</p><div class="mt-3 border-t border-papeliz-line pt-2.5"><span>Example steps</span></div><div class="mt-5 grid auto-cols-fr grid-flow-col gap-2"><button>Back</button><button>Re-Sync</button></div></dialog>',
    )
    // No box inside the dialog, the dialog keeps its own padding, and nothing is drawn twice.
    expect(dialogFrameMarkup).not.toContain('rounded-xl')
    expect(dialogFrameMarkup).not.toContain('border-papeliz-blue-line')
    expect(dialogFrameMarkup).not.toContain('py-4')
    expect(dialogFrameMarkup.match(/Example body/g)).toHaveLength(1)
    expect(dialogFrameMarkup).not.toContain('mt-6 flex')
  })

  it('draws corner content at the dialog’s top right corner only when given', () => {
    const renderOneSurfaceWithCorner = (syncDialogCornerContent: ReturnType<typeof createElement> | undefined) =>
      renderToStaticMarkup(
        createElement(PapelizSyncDialogFrame, {
          syncDialogTitleId: 'example-dialog-title',
          SyncDialogIcon: RefreshCw,
          syncDialogTitle: 'Upgrade to Pro',
          syncDialogFooter: null,
          isSyncDialogDrawnOnOneSurface: true,
          syncDialogCornerContent,
          isSyncDialogDrawnInPlace: true,
          onSyncDialogCancel: () => undefined,
        }),
      )
    expect(renderOneSurfaceWithCorner(createElement('span', null, 'Example sash'))).toMatch(/<dialog[^>]*><span>Example sash<\/span><div class="flex items-center gap-2\.5">/)
    expect(renderOneSurfaceWithCorner(undefined)).toMatch(/<dialog[^>]*><div class="flex items-center gap-2\.5">/)
  })

  it('draws the step’s own box, not the one-surface header, while a step stands in for the header', () => {
    const dialogFrameMarkup = renderDialogFrame('in-body', null, true)
    expect(dialogFrameMarkup).toContain('<h2 id="example-dialog-title" class="sr-only">Changing “Work” to End-to-end</h2>')
    expect(dialogFrameMarkup).not.toContain('bg-papeliz-blue-soft')
    expect(dialogFrameMarkup).toContain('<p>Example body</p>')
  })
})

describe('a blocked sign-in tab', () => {
  it('leaves a Sign In link the person presses, and Copy Link, in place of asking to allow pop-ups', () => {
    const signInLinksMarkup = renderToStaticMarkup(createElement(PapelizSyncSignInPageLinks, { syncSignInPageUrl: exampleSyncSignInPageUrl }))
    expect(signInLinksMarkup).toMatch(/<a href="https:\/\/papeliz\.com\/account\/\?papeliz-sync-sign-in=example" target="_blank" rel="noopener"[^>]*>Sign In<\/a>/)
    expect(signInLinksMarkup).toContain('>Copy Link</button>')
    expect(signInLinksMarkup).not.toContain('Allow pop-ups')
    // The copy button on the left, Sign In on the right, as in every footer.
    expect(signInLinksMarkup.indexOf('>Copy Link</button>')).toBeLessThan(signInLinksMarkup.indexOf('>Sign In</a>'))
  })
})

describe('a plan card', () => {
  const renderPlanCard = (syncPlanCardAction: ReturnType<typeof createElement> | null) =>
    renderToStaticMarkup(
      createElement(PapelizSyncPlanCard, {
        syncPlanCardName: 'Sync Plus',
        syncPlanCardPriceAndStorageLine: '$8 per month · 100 GB',
        syncPlanCardDetailLines: ['100 GB storage', '20 synced vaults', 'Unlimited devices'],
        isSyncPlanCardHighlighted: true,
        syncPlanCardAction,
      }),
    )

  it('has an info icon by the plan’s name whose details screen readers get too, and one line of price and storage', () => {
    const planCardMarkup = renderPlanCard(null)
    expect(planCardMarkup).toContain('aria-label="About Sync Plus"')
    // A full stop after each line, so a reader pauses between them.
    expect(planCardMarkup).toContain('Sync Plus. 100 GB storage. 20 synced vaults. Unlimited devices.')
    expect(planCardMarkup).toContain('>$8 per month · 100 GB</p>')
    // The one line under the name: no "billed yearly" and no line of perks.
    expect(planCardMarkup.match(/<p /g)).toHaveLength(2)
    expect(planCardMarkup).not.toContain('billed yearly')
  })

  it('keeps the price and storage line on one row under the name, cut with an ellipsis and whole on hover if it can’t fit', () => {
    const planCardMarkup = renderPlanCard(createElement(PapelizSyncCurrentPlanPill))
    const [, planCardLineClassName, planCardLineTitle] = /<p class="([^"]*)" title="([^"]*)">\$8 per month · 100 GB<\/p>/.exec(planCardMarkup) ?? []
    // truncate is nowrap, hidden overflow and an ellipsis: the line never takes a second row.
    expect(planCardLineClassName?.split(' ')).toContain('truncate')
    expect(planCardLineClassName?.split(' ')).toContain('text-[12px]')
    expect(planCardLineTitle).toBe('$8 per month · 100 GB')
  })

  it('puts the name over its line as one block on the left, with the pill centered beside the block', () => {
    const planCardMarkup = renderPlanCard(createElement(PapelizSyncCurrentPlanPill))
    expect(planCardMarkup).toMatch(
      /<div class="flex items-center gap-2\.5"><div class="min-w-0 flex-1"><div class="flex items-center"><p [^>]*>Sync Plus<\/p>.*<p class="mt-0\.5 truncate[^"]*" title="[^"]*">\$8 per month · 100 GB<\/p><\/div><span [^>]*>Current<\/span><\/div>/,
    )
  })

  it('reads Current in a pill of the cards’ buttons’ one size, as tall as the name and its line', () => {
    const currentPlanPillMarkup = renderToStaticMarkup(createElement(PapelizSyncCurrentPlanPill))
    expect(currentPlanPillMarkup).toMatch(/^<span[^>]*>Current<\/span>$/)
    expect(currentPlanPillMarkup).toContain('h-[34px]')
    expect(currentPlanPillMarkup).toContain('w-[94px]')
    expect(currentPlanPillMarkup).toContain('text-[14px]')
  })
})

describe('the Sync page of a closed (banned) account', () => {
  const renderAccountBannedStep = (isSignOutRunning: boolean, signOutFailureWords: string | null) =>
    renderToStaticMarkup(createElement(PapelizSyncAccountBannedStep, { isSignOutRunning, signOutFailureWords, onSignOutClick: () => undefined }))

  it('says why, with Terms opening the Chargebacks section in a new tab, and offers only Sign Out', () => {
    const accountBannedMarkup = renderAccountBannedStep(false, null)
    expect(accountBannedMarkup).toContain('>This Sync Account Is Closed</p>')
    expect(accountBannedMarkup).toMatch(
      /A payment was charged back, which breaks the <a href="https:\/\/papeliz\.com\/terms\/#chargebacks" target="_blank" rel="noopener noreferrer"[^>]*>Terms<\/a>\. Its synced copy is deleted 30 days after it was closed\. The notes on this device stay, and Papeliz keeps working without Sync\./,
    )
    // One button, Sign Out: no Subscribe, Sign In Again, Try Again, plans or Sync Now.
    expect(accountBannedMarkup.match(/<button/g)).toHaveLength(1)
    expect(accountBannedMarkup).toMatch(/<button[^>]*>(?:(?!<\/button>).)*Sign Out<\/button>/)
    expect(accountBannedMarkup).not.toMatch(/Subscribe|Sign In|Try Again|Plans|Sync Now|Manage/)
    expect(accountBannedMarkup).not.toContain('role="alert"')
  })

  it('holds Sign Out while it runs, and says why one failed', () => {
    expect(renderAccountBannedStep(true, null)).toMatch(/<button[^>]*disabled=""/)
    const failedSignOutMarkup = renderAccountBannedStep(false, 'You’re offline. Try again once you’re back online.')
    expect(failedSignOutMarkup).toContain('role="alert"')
    expect(failedSignOutMarkup).toContain('You’re offline.')
  })
})

describe('a synced vault’s sync mode', () => {
  it('draws the switch on for automatic and off for only when pressed, with the vault in its label and one line for both', () => {
    const renderSyncModeRow = (syncVaultSyncMode: 'automatic' | 'when-pressed') =>
      renderToStaticMarkup(createElement(PapelizSyncVaultSyncModeRow, { papelizVaultDisplayName: 'Work', syncVaultSyncMode, onSyncVaultSyncModeChoose: async () => null }))
    expect(renderSyncModeRow('automatic')).toContain('aria-checked="true"')
    expect(renderSyncModeRow('automatic')).toContain('aria-label="Sync “Work” automatically"')
    expect(renderSyncModeRow('when-pressed')).toContain('aria-checked="false"')
    for (const syncVaultSyncMode of ['automatic', 'when-pressed'] as const) {
      expect(renderSyncModeRow(syncVaultSyncMode)).toContain('>Automatically sync your vault as you make changes.<')
    }
  })
})

describe('the open vault’s rows', () => {
  it('draws a control under a row’s words, lined up with them, past the icon, and keeps the icon on the words’ line', () => {
    const rowMarkup = renderToStaticMarkup(
      createElement(PapelizSyncPageRow, {
        SyncPageRowIcon: ShieldCheck,
        syncPageRowTitle: 'Encryption',
        syncPageRowDetail: 'Example detail',
        isSyncPageRowSpacious: true,
        syncPageRowBelow: createElement('span', null, 'Example switch'),
      }),
    )
    expect(rowMarkup.startsWith('<div class="flex min-h-11 items-center gap-x-2.5 px-3 py-3.5 flex-wrap gap-y-2">')).toBe(true)
    expect(rowMarkup).toContain('<div class="text-[11.5px] leading-[1.35] text-papeliz-ink-subtle mt-0.5">Example detail</div>')
    expect(rowMarkup.endsWith('<div class="basis-full pl-[26px]"><span>Example switch</span></div></div>')).toBe(true)
  })

  it('draws the status row’s Sync Now as a round icon button named Sync Now, its name its tooltip, turning while it syncs', () => {
    const renderStatusRowSyncNow = (isVaultSyncing: boolean) =>
      renderToStaticMarkup(
        createElement(PapelizSyncNowButton, { papelizVaultDisplayName: 'Work', isVaultSyncing, onSyncNowPress: async () => null, syncNowButtonPlace: 'vault-status-row' }),
      )
    expect(renderStatusRowSyncNow(false).startsWith('<button type="button" aria-label="Sync Now" title="Sync Now" class="grid size-[34px] flex-none place-items-center rounded-full border')).toBe(true)
    expect(renderStatusRowSyncNow(false)).not.toContain('animate-spin')
    expect(renderStatusRowSyncNow(true)).toContain('disabled=""')
    expect(renderStatusRowSyncNow(true)).toContain('animate-spin')
  })
})

describe('What Syncs switches', () => {
  it('shows Notes, Attachments, and Assistant Chats, and omits the Settings row', () => {
    expect(papelizSyncWhatSyncsSwitchRows.map((whatSyncsSwitchRow) => whatSyncsSwitchRow.whatSyncsChoiceName)).toEqual([
      'isAttachmentSyncOn',
      'isAssistantChatSyncOn',
    ])
    const whatSyncsMarkup = renderToStaticMarkup(
      createElement(PapelizSyncWhatSyncsSection, {
        syncWhatSyncsChoices: { isAttachmentSyncOn: true, isAssistantChatSyncOn: false, isAppSettingSyncOn: true },
        onSyncWhatSyncsChoiceToggle: () => undefined,
      }),
    )
    expect(whatSyncsMarkup).toContain('>Notes<')
    expect(whatSyncsMarkup).toContain('>Always<')
    expect(whatSyncsMarkup).toContain('>Attachments<')
    expect(whatSyncsMarkup).toContain('Images, PDFs, Audio and Videos')
    expect(whatSyncsMarkup).toContain('>Assistant Chats<')
    expect(whatSyncsMarkup).not.toContain('>Settings<')
    expect(whatSyncsMarkup).not.toContain('Theme, text, key bindings')
  })
})
