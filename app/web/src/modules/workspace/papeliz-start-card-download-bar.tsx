import { Download } from 'lucide-react'
import { useId } from 'react'
import { papelizMainActionButtonColorClassName } from '../ui/papeliz-buttons'
import { joinPapelizClassNames } from '../ui/papeliz-class-names'
import { papelizDesktopAppDownloadPageUrl } from './papeliz-new-version-check'
import { describePapelizStartCardPanelError, type PapelizStartCardErrorPlatform, type PapelizStartCardPanelErrorRequest } from './papeliz-start-card-panel-error'

export const papelizStartCardDownloadBarLine = 'We Recommend You Use the App to get the Best Experience'
export const papelizStartCardDownloadBarLabel = 'Download the App'

// Where the start card's download bar sends Download, from where Papeliz runs: a computer's browser to the Desktop App's
// download page, an Android browser to Android's. Null, so no bar, where the system has no download page yet (iPhone
// and iPad), where Papeliz is already the app (Papeliz for Windows, Papeliz for Android and iOS), and while the panel's
// error offers that download itself, so it isn't offered twice.
export function describePapelizStartCardDownloadBarPageUrl(
  startCardErrorPlatform: PapelizStartCardErrorPlatform,
  startCardPanelErrorRequest: PapelizStartCardPanelErrorRequest | null,
): string | null {
  if (startCardPanelErrorRequest !== null && describePapelizStartCardPanelError(startCardPanelErrorRequest, startCardErrorPlatform).startCardPanelErrorDownloadLink !== null) {
    return null
  }
  switch (startCardErrorPlatform.startCardErrorPlatformKind) {
    case 'desktop-browser':
      return papelizDesktopAppDownloadPageUrl
    case 'mobile-browser':
      return startCardErrorPlatform.mobileAppDownloadPageUrl
    case 'desktop-app':
    case 'mobile-app':
      return null
  }
}

// The web app's bar at the foot of the start card's right-hand panel, under whatever the panel shows: a soft-blue card
// with the app's icon, the line, and the blue Download button, which opens the download page in a new tab so this one
// stays open. Its top margin is auto, so it keeps to the panel's foot when the page above is short.
export function PapelizStartCardDownloadBar({ startCardDownloadBarPageUrl }: { startCardDownloadBarPageUrl: string }) {
  const startCardDownloadBarLineId = useId()
  return (
    <aside aria-label={papelizStartCardDownloadBarLabel} data-papeliz-start-card-download-bar="" className="mt-auto flex-none pt-1.5">
      <div className="flex items-center gap-2.5 rounded-xl border border-papeliz-blue-line bg-papeliz-blue-soft py-2.5 pr-2.5 pl-3">
        <img src={`${import.meta.env.BASE_URL}papeliz-favicon.svg`} alt="" width={32} height={32} className="size-8 flex-none" />
        <p id={startCardDownloadBarLineId} className="min-w-0 flex-1 text-[13px] leading-[1.4] font-medium text-papeliz-ink">
          {papelizStartCardDownloadBarLine}
        </p>
        {/* A link, since it opens a page, in the main button's colors; `enabled:` matches no link, so its hover is its own. */}
        <a
          href={startCardDownloadBarPageUrl}
          target="_blank"
          rel="noopener noreferrer"
          aria-describedby={startCardDownloadBarLineId}
          className={joinPapelizClassNames(
            'inline-flex h-8 flex-none items-center justify-center gap-1.5 rounded-full px-3 text-[13px] font-medium whitespace-nowrap transition-[filter,transform] duration-150 ease-out hover:brightness-110 active:scale-[.99]',
            papelizMainActionButtonColorClassName,
          )}
        >
          <Download className="size-3.5 flex-none" aria-hidden="true" />
          Download
        </a>
      </div>
    </aside>
  )
}
