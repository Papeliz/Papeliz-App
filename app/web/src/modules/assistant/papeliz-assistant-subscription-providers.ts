import type { PapelizSubscriptionProgramId } from '../desktop/papeliz-desktop-subscriptions-contract'

// The subscriptions Settings › AI Provider lists in the desktop app: a plan the person already pays
// for, answered by the provider's own program on this computer, which the person installs and signs in
// to there. Papeliz starts the program and never touches its sign-in. Only the programs the desktop
// app has a driver for can be added; the others show as "Not supported yet".
export type PapelizAssistantSubscriptionProviderSupport =
  | { subscriptionProviderSupportKind: 'supported'; subscriptionProgramId: PapelizSubscriptionProgramId }
  | { subscriptionProviderSupportKind: 'not-supported-yet' }

export interface PapelizAssistantSubscriptionProviderPreset {
  papelizAssistantProviderId: string
  subscriptionProviderDisplayName: string
  // Who makes the program, for "Install it from …".
  subscriptionProgramMakerName: string
  // The line under its name in Add Provider's list.
  subscriptionProviderListDescription: string
  // The line under the dialog's title, and under the Provider field once it is chosen.
  subscriptionProviderSummary: string
  // Two letters for its tile in the web app's pointer to the desktop app.
  subscriptionProviderTileLetters: string
  // The program's command name, as the person types it in a terminal.
  subscriptionProgramCommandName: string
  // The maker's own page for installing the program.
  subscriptionProgramInstallUrl: string
  subscriptionProviderSupport: PapelizAssistantSubscriptionProviderSupport
}

export const papelizAssistantSubscriptionProviderPresets: readonly PapelizAssistantSubscriptionProviderPreset[] = [
  {
    papelizAssistantProviderId: 'codex-subscription',
    subscriptionProviderDisplayName: 'Codex',
    subscriptionProgramMakerName: 'OpenAI',
    subscriptionProviderListDescription: 'Your ChatGPT plan · needs Codex on this computer',
    subscriptionProviderSummary: 'Your ChatGPT plan, through Codex on this computer.',
    subscriptionProviderTileLetters: 'Cx',
    subscriptionProgramCommandName: 'codex',
    subscriptionProgramInstallUrl: 'https://developers.openai.com/codex',
    subscriptionProviderSupport: { subscriptionProviderSupportKind: 'supported', subscriptionProgramId: 'codex' },
  },
  {
    papelizAssistantProviderId: 'muse-code-subscription',
    subscriptionProviderDisplayName: 'Muse Code',
    subscriptionProgramMakerName: 'Meta',
    subscriptionProviderListDescription: 'Your Meta plan · needs Muse Code on this computer',
    subscriptionProviderSummary: 'Your Meta plan, through Muse Code on this computer.',
    subscriptionProviderTileLetters: 'MC',
    subscriptionProgramCommandName: 'muse',
    subscriptionProgramInstallUrl: 'https://dev.meta.ai/docs/muse-code',
    subscriptionProviderSupport: { subscriptionProviderSupportKind: 'supported', subscriptionProgramId: 'muse' },
  },
  {
    papelizAssistantProviderId: 'grok-build-subscription',
    subscriptionProviderDisplayName: 'Grok Build',
    subscriptionProgramMakerName: 'xAI',
    subscriptionProviderListDescription: 'Your xAI plan · needs Grok Build on this computer',
    subscriptionProviderSummary: 'Your xAI plan, through Grok Build on this computer.',
    subscriptionProviderTileLetters: 'GB',
    subscriptionProgramCommandName: 'grok',
    subscriptionProgramInstallUrl: 'https://docs.x.ai/build/overview',
    subscriptionProviderSupport: { subscriptionProviderSupportKind: 'supported', subscriptionProgramId: 'grok' },
  },
  {
    papelizAssistantProviderId: 'opencode-subscription',
    subscriptionProviderDisplayName: 'OpenCode',
    subscriptionProgramMakerName: 'OpenCode',
    subscriptionProviderListDescription: 'What you set up in OpenCode · needs OpenCode on this computer',
    subscriptionProviderSummary: 'The providers you set up in OpenCode, through OpenCode on this computer.',
    subscriptionProviderTileLetters: 'OC',
    subscriptionProgramCommandName: 'opencode',
    subscriptionProgramInstallUrl: 'https://opencode.ai/docs',
    subscriptionProviderSupport: { subscriptionProviderSupportKind: 'supported', subscriptionProgramId: 'opencode' },
  },
]

export function findPapelizAssistantSubscriptionProviderPreset(papelizAssistantProviderId: string): PapelizAssistantSubscriptionProviderPreset | undefined {
  return papelizAssistantSubscriptionProviderPresets.find(
    (subscriptionProviderPreset) => subscriptionProviderPreset.papelizAssistantProviderId === papelizAssistantProviderId,
  )
}

export function findPapelizAssistantSubscriptionProviderPresetByProgramId(
  subscriptionProgramId: PapelizSubscriptionProgramId,
): PapelizAssistantSubscriptionProviderPreset | undefined {
  return papelizAssistantSubscriptionProviderPresets.find(
    (subscriptionProviderPreset) =>
      subscriptionProviderPreset.subscriptionProviderSupport.subscriptionProviderSupportKind === 'supported' &&
      subscriptionProviderPreset.subscriptionProviderSupport.subscriptionProgramId === subscriptionProgramId,
  )
}

export function isPapelizAssistantSubscriptionProviderId(papelizAssistantProviderId: string): boolean {
  return findPapelizAssistantSubscriptionProviderPreset(papelizAssistantProviderId) !== undefined
}

// A subscription answers with the model its program picks: Papeliz has no list of the program's models,
// so the model chip offers the program itself, under its own name, and the turn asks for no model.
export function describePapelizAssistantSubscriptionOwnModelName(subscriptionProviderPreset: PapelizAssistantSubscriptionProviderPreset): string {
  return subscriptionProviderPreset.subscriptionProviderDisplayName
}
