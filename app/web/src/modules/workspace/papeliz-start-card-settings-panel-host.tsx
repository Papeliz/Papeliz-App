import { useCallback, useEffect, useRef } from 'react'
import { create } from 'zustand'

// Where the start page's Settings gear opens its panel: over the start card's right-hand panel, in place of what that
// panel shows, as every other press on the start card does. The blue sidebar stays in reach, and a press there closes
// Settings and shows its own panel. Without a host (the start card not drawn yet), the gear opens under itself.

interface PapelizStartCardSettingsPanelHostState {
  startCardSettingsPanelHostElement: HTMLElement | null
}

export const usePapelizStartCardSettingsPanelHostStore = create<PapelizStartCardSettingsPanelHostState>()(() => ({
  startCardSettingsPanelHostElement: null,
}))

// The host sits in the start card's right-hand panel, which is positioned, and covers it whole. Empty, it takes no
// presses; while Settings shows in it, what the panel showed stays underneath, kept as it was and out of the Tab order.
export function PapelizStartCardSettingsPanelHost() {
  const startCardSettingsPanelHostRef = useRef<HTMLDivElement | null>(null)
  const attachStartCardSettingsPanelHost = useCallback((startCardSettingsPanelHostElement: HTMLDivElement | null) => {
    startCardSettingsPanelHostRef.current = startCardSettingsPanelHostElement
    usePapelizStartCardSettingsPanelHostStore.setState({ startCardSettingsPanelHostElement })
  }, [])

  useEffect(() => {
    const startCardSettingsPanelHostElement = startCardSettingsPanelHostRef.current
    if (startCardSettingsPanelHostElement === null) return
    // Only what this host made inert is let go again.
    const coveredPanelElementsMadeInert = new Set<Element>()
    const letCoveredPanelBackIntoReach = () => {
      for (const coveredPanelElement of coveredPanelElementsMadeInert) coveredPanelElement.removeAttribute('inert')
      coveredPanelElementsMadeInert.clear()
    }
    const keepCoveredPanelOutOfReach = () => {
      if (startCardSettingsPanelHostElement.childElementCount === 0) {
        letCoveredPanelBackIntoReach()
        return
      }
      for (const coveredPanelElement of startCardSettingsPanelHostElement.parentElement?.children ?? []) {
        if (coveredPanelElement === startCardSettingsPanelHostElement || coveredPanelElement.hasAttribute('inert')) continue
        coveredPanelElement.setAttribute('inert', '')
        coveredPanelElementsMadeInert.add(coveredPanelElement)
      }
    }
    const settingsShownObserver = new MutationObserver(keepCoveredPanelOutOfReach)
    settingsShownObserver.observe(startCardSettingsPanelHostElement, { childList: true })
    return () => {
      settingsShownObserver.disconnect()
      letCoveredPanelBackIntoReach()
    }
  }, [])

  return <div ref={attachStartCardSettingsPanelHost} data-papeliz-start-card-settings-panel-host="" className="pointer-events-none absolute inset-0 z-20 empty:hidden" />
}
