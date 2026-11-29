import { create } from 'zustand'

// The Settings gear's pages, each a row in its list.
export type PapelizSettingsGearPage = 'account' | 'sync' | 'settings' | 'accessibility' | 'ai-assistant' | 'logs'

// Asks the Settings gear to open on one of its pages: the eye previewer's Settings states (development builds only).
// The request waits until a gear that lists the page is on screen, which takes it.
interface PapelizSettingsGearPageRequestState {
  requestedSettingsGearPage: PapelizSettingsGearPage | null
}

export const usePapelizSettingsGearPageRequestStore = create<PapelizSettingsGearPageRequestState>()(() => ({
  requestedSettingsGearPage: null,
}))

export function requestPapelizSettingsGearPage(requestedSettingsGearPage: PapelizSettingsGearPage | null): void {
  usePapelizSettingsGearPageRequestStore.setState({ requestedSettingsGearPage })
}
