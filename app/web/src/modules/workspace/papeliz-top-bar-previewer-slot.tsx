import { lazy, Suspense } from 'react'
import type { PapelizTopBarPreviewerPlace } from './papeliz-top-bar-previewer-button'

// Where the previewer button goes: first in the top bar's right-hand group, with a thin line between it and the
// bar's own buttons. Only development builds load it: in a production build `import.meta.env.DEV` is false, so
// the button, its line and everything the button uses are left out.
const PapelizTopBarPreviewerButton = import.meta.env.DEV
  ? lazy(() =>
      import('./papeliz-top-bar-previewer-button').then((topBarPreviewerButtonModule) => ({
        default: topBarPreviewerButtonModule.PapelizTopBarPreviewerButton,
      })),
    )
  : null

// In a vault's bar, the eye and its line are the first thing given up when the bar is short of room
// (`data-papeliz-topbar-previewer-hidden`, papeliz-workspace-topbar.tsx). While the button loads, a box its size holds
// its place, so the bar measures it from the start.
export function PapelizTopBarPreviewerSlot({ topBarPreviewerPlace }: { topBarPreviewerPlace: PapelizTopBarPreviewerPlace }) {
  if (PapelizTopBarPreviewerButton === null) return null
  return (
    <span data-papeliz-top-bar-previewer="" className="contents group-data-[papeliz-topbar-previewer-hidden]/papeliz-topbar:hidden">
      <Suspense fallback={<span aria-hidden="true" className="size-8 flex-none" />}>
        <PapelizTopBarPreviewerButton topBarPreviewerPlace={topBarPreviewerPlace} />
      </Suspense>
      <span aria-hidden="true" data-papeliz-top-bar-previewer-line="" className="mx-0.5 h-5 w-px flex-none bg-white/30" />
    </span>
  )
}
