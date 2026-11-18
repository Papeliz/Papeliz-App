import { Info, X } from 'lucide-react'
import { useId, useState } from 'react'
import { PapelizIconButton, PapelizPillButton } from '../ui/papeliz-buttons'
import { joinPapelizClassNames } from '../ui/papeliz-class-names'
import { papelizAppAddressMoveNoticeWords, usePapelizAppAddressMoveNoticeStore, type PapelizAppAddressMoveNoticeWords } from './papeliz-app-address-move-notice-rules'

// The notice that the app is moving to app.papeliz.com (papeliz-app-address-move-notice-rules.ts), in
// the toasts' place at the bottom right, on the start screen and in an open vault. It is one line, as
// the other toasts are, so it covers no more than they do; What to Do opens what to do with each kind
// of vault and the keys. It stays until closed.
export function PapelizAppAddressMoveNotice() {
  const isAppAddressMoveNoticeShownHere = usePapelizAppAddressMoveNoticeStore((noticeState) => noticeState.isAppAddressMoveNoticeShownHere)
  const isAppAddressMoveNoticeDismissed = usePapelizAppAddressMoveNoticeStore((noticeState) => noticeState.isAppAddressMoveNoticeDismissed)
  const dismissAppAddressMoveNotice = usePapelizAppAddressMoveNoticeStore((noticeState) => noticeState.dismissAppAddressMoveNotice)
  const [isAppAddressMoveDetailShown, setAppAddressMoveDetailShown] = useState(false)
  if (!isAppAddressMoveNoticeShownHere || isAppAddressMoveNoticeDismissed) return null
  return (
    <PapelizAppAddressMoveNoticeCard
      appAddressMoveNoticeWords={papelizAppAddressMoveNoticeWords}
      isAppAddressMoveDetailShown={isAppAddressMoveDetailShown}
      onAppAddressMoveDetailToggle={() => setAppAddressMoveDetailShown(!isAppAddressMoveDetailShown)}
      onAppAddressMoveNoticeDismiss={dismissAppAddressMoveNotice}
    />
  )
}

interface PapelizAppAddressMoveNoticeCardProps {
  appAddressMoveNoticeWords: PapelizAppAddressMoveNoticeWords
  isAppAddressMoveDetailShown: boolean
  onAppAddressMoveDetailToggle: () => void
  onAppAddressMoveNoticeDismiss: () => void
}

// The card itself: the headline with What to Do and Dismiss, in the info toast's look, and when opened,
// a short line for each kind of vault and for the keys under it.
export function PapelizAppAddressMoveNoticeCard({
  appAddressMoveNoticeWords,
  isAppAddressMoveDetailShown,
  onAppAddressMoveDetailToggle,
  onAppAddressMoveNoticeDismiss,
}: PapelizAppAddressMoveNoticeCardProps) {
  const appAddressMoveDetailListId = useId()
  return (
    <section
      aria-label="Papeliz is moving"
      className={joinPapelizClassNames(
        'papeliz-notice-enter pointer-events-auto flex max-w-[min(420px,calc(100vw-32px))] flex-col rounded-[12px] border border-papeliz-line bg-papeliz-surface py-1.5 pr-1.5 pl-3.5 text-[13px] leading-snug text-papeliz-ink shadow-papeliz-pop max-sm:w-full max-sm:max-w-none',
        isAppAddressMoveDetailShown ? 'w-[min(420px,calc(100vw-32px))]' : 'w-max',
      )}
    >
      <div className="flex items-center gap-2.5">
        <Info className="size-4 flex-none text-papeliz-blue" aria-hidden="true" />
        <span className="min-w-0 flex-1">{appAddressMoveNoticeWords.appAddressMoveHeadline}</span>
        <PapelizPillButton
          pillButtonVariant="line"
          pillButtonSize="small"
          aria-expanded={isAppAddressMoveDetailShown}
          aria-controls={appAddressMoveDetailListId}
          onClick={onAppAddressMoveDetailToggle}
        >
          {isAppAddressMoveDetailShown ? 'Hide' : 'What to Do'}
        </PapelizPillButton>
        <PapelizIconButton iconButtonLabel="Dismiss" iconButtonSize="small" iconButtonTone="surface" onClick={onAppAddressMoveNoticeDismiss}>
          <X className="size-[14px]" aria-hidden="true" />
        </PapelizIconButton>
      </div>
      <ul
        id={appAddressMoveDetailListId}
        hidden={!isAppAddressMoveDetailShown}
        className="mt-1 mr-2 mb-1.5 ml-[26px] flex flex-col gap-1 text-[12.5px] text-papeliz-ink-muted"
      >
        {appAddressMoveNoticeWords.appAddressMoveDetailLines.map((appAddressMoveDetailLine) => (
          <li key={appAddressMoveDetailLine}>{appAddressMoveDetailLine}</li>
        ))}
      </ul>
    </section>
  )
}
