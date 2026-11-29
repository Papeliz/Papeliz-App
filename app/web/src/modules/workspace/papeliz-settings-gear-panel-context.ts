import { createContext } from 'react'

// The Settings gear's panel (its list and its page together): what opens from a gear page on the start page, such as
// Sync's dialogs, shows inside it, in place of the list and the page, so nothing floats over the start card. Null
// outside the gear.
export const PapelizSettingsGearPanelContext = createContext<HTMLElement | null>(null)
