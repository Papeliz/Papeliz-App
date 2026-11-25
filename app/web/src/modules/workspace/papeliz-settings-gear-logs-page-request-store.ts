import { create } from 'zustand'

// Asks the Settings gear on screen to open on its Logs page: the bell's See All in Logs. The count rises with each
// request, and the gear follows it.

interface PapelizSettingsGearLogsPageRequestState {
  settingsGearLogsPageRequestCount: number
}

export const usePapelizSettingsGearLogsPageRequestStore = create<PapelizSettingsGearLogsPageRequestState>()(() => ({
  settingsGearLogsPageRequestCount: 0,
}))

export function requestPapelizSettingsGearLogsPage(): void {
  usePapelizSettingsGearLogsPageRequestStore.setState((requestState) => ({ settingsGearLogsPageRequestCount: requestState.settingsGearLogsPageRequestCount + 1 }))
}
