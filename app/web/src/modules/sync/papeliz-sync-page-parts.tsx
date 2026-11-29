import { ArrowRight, type LucideIcon } from 'lucide-react'
import { useContext, useEffect, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { joinPapelizClassNames } from '../ui/papeliz-class-names'
import { usePapelizLoadingStartedAtMilliseconds } from '../ui/papeliz-loading-clock'
import { PapelizLoadingWords } from '../ui/papeliz-loading-dots'
import { PapelizLoadingReadout } from '../ui/papeliz-loading-readout'
import { PapelizLoadingRing } from '../ui/papeliz-loading-ring'
import { PapelizSettingsGearPanelContext } from '../workspace/papeliz-settings-gear-panel-context'
import { usePapelizWorkspaceStore } from '../workspace/papeliz-workspace-store'

// The small pieces the gear's Account and Sync pages and Sync's dialogs share, in the gear's look.

export function PapelizSyncPageLabel({ children, isFirstLabel = false }: { children: ReactNode; isFirstLabel?: boolean }) {
  return <p className={`${isFirstLabel ? '' : 'mt-3.5 '}mb-1.5 text-[12px] font-medium text-papeliz-ink-subtle`}>{children}</p>
}

export function PapelizSyncPageText({ children, className }: { children: ReactNode; className?: string }) {
  return <p className={joinPapelizClassNames('text-[12.5px] leading-[1.45] text-papeliz-ink-muted', className)}>{children}</p>
}

export function PapelizSyncPageSmallText({ children, className }: { children: ReactNode; className?: string }) {
  return <p className={joinPapelizClassNames('text-[11.5px] leading-[1.4] text-papeliz-ink-subtle', className)}>{children}</p>
}

// A page that has nothing to show yet, or couldn't load, in the start card's empty-state look: the icon in its soft
// blue tile, the title, the line, and its one button under them.
export function PapelizSyncPageEmptyState({
  SyncPageEmptyStateIcon,
  syncPageEmptyStateTitle,
  syncPageEmptyStateLine,
  children,
}: {
  SyncPageEmptyStateIcon: LucideIcon
  syncPageEmptyStateTitle: string
  syncPageEmptyStateLine: ReactNode
  children?: ReactNode
}) {
  return (
    <div data-papeliz-sync-page-empty-state="" className="flex min-h-full flex-col items-center justify-center gap-1.5 px-2 py-3 text-center">
      <span className="grid size-11 flex-none place-items-center rounded-xl bg-papeliz-blue-soft text-papeliz-blue">
        <SyncPageEmptyStateIcon className="size-5" aria-hidden="true" />
      </span>
      <p className="mt-1.5 text-[14px] font-semibold text-papeliz-ink">{syncPageEmptyStateTitle}</p>
      <p className="max-w-[280px] text-[12.5px] leading-[1.5] text-papeliz-ink-muted">{syncPageEmptyStateLine}</p>
      {children}
    </div>
  )
}

// Paid Add-on in green, a plan in blue: the chips of the gear's earlier Sync page.
export function PapelizSyncChip({ syncChipTone, children }: { syncChipTone: 'paid' | 'plan'; children: ReactNode }) {
  return (
    <span
      className={joinPapelizClassNames(
        'inline-flex h-[22px] flex-none items-center rounded-full border px-2.5 text-[11.5px] font-semibold',
        syncChipTone === 'paid' ? 'border-papeliz-ok/45 bg-papeliz-ok/12 text-papeliz-ok' : 'border-papeliz-blue-line bg-papeliz-blue-soft text-papeliz-blue',
      )}
    >
      {children}
    </span>
  )
}

export function PapelizSyncPageBox({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={joinPapelizClassNames('divide-y divide-papeliz-line overflow-hidden rounded-xl border border-papeliz-line bg-papeliz-surface', className)}>{children}</div>
}

interface PapelizSyncPageRowProps {
  SyncPageRowIcon?: LucideIcon
  syncPageRowTitle: ReactNode
  syncPageRowDetail?: ReactNode
  syncPageRowEnd?: ReactNode
  // A title that can be long (a device's name) takes up to two lines, breaking anywhere, rather than
  // being cut short on one.
  isSyncPageRowTitleTwoLines?: boolean
  // More room above and below, and between the title and its detail: the open vault's own rows.
  isSyncPageRowSpacious?: boolean
  // The icon turns while something runs (the open vault syncing).
  isSyncPageRowIconSpinning?: boolean
  // A control on a line of its own under the title and detail, lined up with them (the Encryption switch). The icon
  // stays centred on the title and detail.
  syncPageRowBelow?: ReactNode
  className?: string
}

export function PapelizSyncPageRow({
  SyncPageRowIcon,
  syncPageRowTitle,
  syncPageRowDetail,
  syncPageRowEnd,
  isSyncPageRowTitleTwoLines = false,
  isSyncPageRowSpacious = false,
  isSyncPageRowIconSpinning = false,
  syncPageRowBelow,
  className,
}: PapelizSyncPageRowProps) {
  return (
    <div
      className={joinPapelizClassNames(
        'flex min-h-11 items-center gap-x-2.5 px-3',
        isSyncPageRowSpacious ? 'py-3.5' : 'py-2',
        syncPageRowBelow !== undefined && 'flex-wrap gap-y-2',
        className,
      )}
    >
      {SyncPageRowIcon !== undefined && (
        <SyncPageRowIcon
          className={joinPapelizClassNames('size-4 flex-none text-papeliz-ink-muted', isSyncPageRowIconSpinning && 'animate-spin [animation-duration:2s]')}
          aria-hidden="true"
        />
      )}
      <div className="min-w-0 flex-1">
        <div className={joinPapelizClassNames('text-[12.5px] font-medium', isSyncPageRowTitleTwoLines ? 'line-clamp-2 [overflow-wrap:anywhere]' : 'truncate')}>{syncPageRowTitle}</div>
        {syncPageRowDetail !== undefined && (
          <div className={joinPapelizClassNames('text-[11.5px] leading-[1.35] text-papeliz-ink-subtle', isSyncPageRowSpacious && 'mt-0.5')}>{syncPageRowDetail}</div>
        )}
      </div>
      {syncPageRowEnd}
      {/* Past the icon and its gap, so it lines up with the words. */}
      {syncPageRowBelow !== undefined && <div className={joinPapelizClassNames('basis-full', SyncPageRowIcon !== undefined && 'pl-[26px]')}>{syncPageRowBelow}</div>}
    </div>
  )
}

export interface PapelizSyncDetailPiece {
  syncDetailPieceKey: string
  syncDetailPieceContent: ReactNode
  syncDetailPieceClassName?: string
}

// A vault's detail line, "End-to-end · 128 files · 4.2 MB": each piece kept whole, with its dot at its
// end, so a narrow line breaks only between pieces and never starts with a dot. Goes in a flex-wrap line.
export function PapelizSyncDetailPieces({ syncDetailPieces }: { syncDetailPieces: readonly PapelizSyncDetailPiece[] }) {
  return syncDetailPieces.map((syncDetailPiece, syncDetailPieceIndex) => (
    <span key={syncDetailPiece.syncDetailPieceKey} className="inline-flex items-center gap-1 whitespace-nowrap">
      <span className={joinPapelizClassNames('inline-flex items-center gap-1', syncDetailPiece.syncDetailPieceClassName)}>{syncDetailPiece.syncDetailPieceContent}</span>
      {syncDetailPieceIndex < syncDetailPieces.length - 1 && <span>·</span>}
    </span>
  ))
}

interface PapelizSyncSwitchProps {
  syncSwitchLabel: string
  isSyncSwitchOn: boolean
  isSyncSwitchDisabled?: boolean
  onSyncSwitchToggle: () => void
}

// The gear's switch (Lock All Notes, Focus Mode), for one setting.
export function PapelizSyncSwitch({ syncSwitchLabel, isSyncSwitchOn, isSyncSwitchDisabled = false, onSyncSwitchToggle }: PapelizSyncSwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={isSyncSwitchOn}
      aria-label={syncSwitchLabel}
      disabled={isSyncSwitchDisabled}
      onClick={onSyncSwitchToggle}
      className="grid h-6 flex-none place-items-center rounded-full px-0.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-papeliz-blue disabled:opacity-50"
    >
      <span
        aria-hidden="true"
        className={joinPapelizClassNames(
          'relative h-4 w-7 rounded-full transition-colors after:absolute after:top-0.5 after:size-3 after:rounded-full after:bg-white after:shadow-[0_1px_2px_rgb(17_17_18/0.25)] after:transition-[left] after:duration-150',
          isSyncSwitchOn ? 'bg-papeliz-blue after:left-3.5' : 'bg-papeliz-line-strong after:left-0.5',
        )}
      />
    </button>
  )
}

export function PapelizSyncFailureLine({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <p role="alert" className={joinPapelizClassNames('text-[12px] leading-[1.4] text-papeliz-diff-removed-ink', className)}>
      {children}
    </p>
  )
}

// A note in the page about something to act on: storage full, a payment, a pause.
interface PapelizSyncPageNoticeProps {
  children: ReactNode
  syncPageNoticeAction?: ReactNode
  // A title on a line of its own, with its icon; the words follow on the next line.
  syncPageNoticeTitle?: ReactNode
  SyncPageNoticeTitleIcon?: LucideIcon
  // A thin line in the notice's own ink between the title and the words.
  isSyncPageNoticeTitleRuled?: boolean
  // Amber for what to know; red for what needs doing (storage full, paused here).
  syncPageNoticeTone?: 'warning' | 'alert'
  // Its buttons on rows of their own, each full width, the main action first; otherwise they share one row.
  isSyncPageNoticeActionStacked?: boolean
}

export function PapelizSyncPageNotice({
  children,
  syncPageNoticeAction,
  syncPageNoticeTitle,
  SyncPageNoticeTitleIcon,
  isSyncPageNoticeTitleRuled = false,
  syncPageNoticeTone = 'warning',
  isSyncPageNoticeActionStacked = false,
}: PapelizSyncPageNoticeProps) {
  return (
    <div
      className={joinPapelizClassNames(
        // At the top of the page, with no status line above it, it takes the status line's place.
        'mt-3 rounded-xl border px-3 py-2.5 text-[12px] leading-[1.45] first:mt-0',
        syncPageNoticeTone === 'alert'
          ? 'border-papeliz-diff-removed-ink/30 bg-papeliz-diff-removed text-papeliz-diff-removed-ink'
          : 'border-papeliz-warning-ink/25 bg-papeliz-warning text-papeliz-warning-ink',
      )}
    >
      {syncPageNoticeTitle !== undefined && (
        <p className={joinPapelizClassNames('flex items-center gap-1.5 text-[13px] leading-[1.35] font-semibold', isSyncPageNoticeTitleRuled ? 'mb-0' : 'mb-0.5')}>
          {SyncPageNoticeTitleIcon !== undefined && <SyncPageNoticeTitleIcon className="size-4 flex-none" aria-hidden="true" />}
          {syncPageNoticeTitle}
        </p>
      )}
      {syncPageNoticeTitle !== undefined && isSyncPageNoticeTitleRuled && <hr className="my-[7px] border-0 border-t border-current opacity-20" />}
      <div>{children}</div>
      {/* Its buttons take the notice's full width: one fills it, two share it half each with the main action last, or
          each has a row of its own with the main action first. */}
      {syncPageNoticeAction !== undefined && (
        <div className={joinPapelizClassNames('mt-2.5', isSyncPageNoticeActionStacked ? 'flex flex-col gap-2' : 'grid auto-cols-fr grid-flow-col gap-2')}>{syncPageNoticeAction}</div>
      )}
    </div>
  )
}

// Around a confirm drawn inside the Settings gear: Esc closes only the confirm, not the gear or a
// dialog under it. A key something inside already handled (an open list) is left alone.
export function PapelizSyncEscapeKeyBoundary({ onEscapeKey, children }: { onEscapeKey: () => void; children: ReactNode }) {
  return (
    <div
      onKeyDown={(keyboardEvent) => {
        if (keyboardEvent.key !== 'Escape' || keyboardEvent.defaultPrevented) return
        keyboardEvent.preventDefault()
        keyboardEvent.stopPropagation()
        onEscapeKey()
      }}
    >
      {children}
    </div>
  )
}

// A wait in the gear's pages and Sync's dialogs: the small ring, and words whose "…" steps as dots.
export function PapelizSyncLoadingLine({ children }: { children: ReactNode }) {
  return (
    <p role="status" className="flex items-center gap-2 py-2 text-[12.5px] text-papeliz-ink-subtle">
      <PapelizLoadingRing />
      {typeof children === 'string' ? <PapelizLoadingWords loadingWords={children} /> : children}
    </p>
  )
}

// A link-like button inside a sentence, as Reset Text Settings and Select all are.
export function PapelizSyncTextButton({ children, onClick, disabled = false, className }: { children: ReactNode; onClick: () => void; disabled?: boolean; className?: string }) {
  return (
    <button type="button" disabled={disabled} onClick={onClick} className={joinPapelizClassNames('font-semibold text-papeliz-blue hover:underline disabled:opacity-40', className)}>
      {children}
    </button>
  )
}

interface PapelizSyncDialogFrameProps {
  syncDialogTitleId: string
  // The soft blue disc beside the title; left out, the title stands alone (Version History, as the conflict flow's
  // screens have it).
  SyncDialogIcon?: LucideIcon
  syncDialogTitle: ReactNode
  syncDialogIntro?: ReactNode
  // Above the title: the set-up dialog's steps.
  syncDialogSteps?: ReactNode
  children?: ReactNode
  // Left out (null) while the body holds the dialog's own buttons, such as Confirm It's You's.
  syncDialogFooter: ReactNode
  // Where the icon, the steps and the title show: above the body, or, while a step stands in for them (Confirm It's
  // You), inside the body, which draws the steps itself. In the body, the title stays only as the dialog's name for
  // screen readers.
  syncDialogHeaderPlace?: 'above-body' | 'in-body'
  // An action dialog's look: everything sits on the dialog's own white surface, with no box inside it. The title with a
  // soft blue icon beside it, a thin line, the words, the body, the steps under a thin line, then the buttons sharing
  // the row equally. While a step stands in for the header ('in-body'), that step's own box is drawn instead.
  isSyncDialogDrawnOnOneSurface?: boolean
  // Drawn over the dialog's top right corner (the upgrade confirm's sash on a phone): it positions itself against the
  // dialog, which clips it to its rounded corner. Only with the one-surface look.
  syncDialogCornerContent?: ReactNode
  // Esc. A click on the backdrop never closes these dialogs, so a stray click loses nothing.
  onSyncDialogCancel: () => void
  // Inside the Settings gear on the start page the dialog stays in the gear's own tree, so a click in
  // it doesn't count as a click outside the gear. Everywhere else it is drawn on the page body.
  isSyncDialogDrawnInPlace: boolean
  syncDialogWidthClassName?: string
}

// Sync's dialogs, on the browser's own <dialog> like the app's other dialogs. On the start page nothing floats over the
// start card: with the Settings gear open, the dialog shows inside the gear's panel, in place of its list and page, with
// its icon in a tile, its title and its words over the rest, and Cancel on the left of its action. The panel grows to
// hold it, up to the room the window has (papeliz-webapp.css).
export function PapelizSyncDialogFrame({
  syncDialogTitleId,
  SyncDialogIcon,
  syncDialogTitle,
  syncDialogIntro,
  syncDialogSteps,
  children,
  syncDialogFooter,
  syncDialogHeaderPlace = 'above-body',
  isSyncDialogDrawnOnOneSurface = false,
  syncDialogCornerContent,
  onSyncDialogCancel,
  isSyncDialogDrawnInPlace,
  syncDialogWidthClassName = 'w-[min(520px,calc(100vw-32px))]',
}: PapelizSyncDialogFrameProps) {
  const syncDialogRef = useRef<HTMLDialogElement>(null)
  const isSyncDialogOneSurfaceShown = isSyncDialogDrawnOnOneSurface && syncDialogHeaderPlace === 'above-body'
  const isStartPage = usePapelizWorkspaceStore((workspaceState) => workspaceState.openVault === null)
  // A dialog drawn in place inside the gear, on the start page, shows in the gear's panel.
  const settingsGearPanel = useContext(PapelizSettingsGearPanelContext)
  const syncDialogSettingsGearPanel = isStartPage && isSyncDialogDrawnInPlace ? settingsGearPanel : null
  const syncDialogInPanelTitleRef = useRef<HTMLHeadingElement>(null)
  const syncDialogInPanelRef = useRef<HTMLDivElement>(null)
  const isSyncDialogInPanel = syncDialogSettingsGearPanel !== null
  useEffect(() => {
    if (!isSyncDialogInPanel) return
    const focusedBeforeDialog = document.activeElement instanceof HTMLElement ? document.activeElement : null
    // A field the dialog focuses first (a passphrase) keeps the focus, as in the <dialog>; otherwise the title takes it.
    if (!syncDialogInPanelRef.current?.contains(document.activeElement)) syncDialogInPanelTitleRef.current?.focus({ preventScroll: true })
    return () => {
      if (focusedBeforeDialog?.isConnected && (document.activeElement === null || document.activeElement === document.body)) focusedBeforeDialog.focus()
    }
  }, [isSyncDialogInPanel])

  // The <dialog> opens once it is drawn: at once, or on the start page once no gear was found to hold it.
  const isSyncDialogElementDrawn = syncDialogSettingsGearPanel === null
  useEffect(() => {
    const syncDialogElement = syncDialogRef.current
    if (!isSyncDialogElementDrawn || syncDialogElement === null) return
    const focusedBeforeDialog = document.activeElement instanceof HTMLElement ? document.activeElement : null
    syncDialogElement.showModal()
    return () => {
      syncDialogElement.close()
      if (focusedBeforeDialog?.isConnected && (document.activeElement === null || document.activeElement === document.body)) focusedBeforeDialog.focus()
    }
  }, [isSyncDialogElementDrawn])

  if (syncDialogSettingsGearPanel !== null) {
    return createPortal(
      <div
        ref={syncDialogInPanelRef}
        role="dialog"
        aria-labelledby={syncDialogTitleId}
        data-papeliz-sync-dialog-in-panel=""
        onKeyDown={(keyboardEvent) => {
          if (keyboardEvent.key !== 'Escape') return
          // Handled here, so the gear doesn't close on the same Esc.
          keyboardEvent.preventDefault()
          keyboardEvent.stopPropagation()
          onSyncDialogCancel()
        }}
        className="papeliz-welcome-enter papeliz-settings-gear-scroller absolute inset-0 z-10 flex flex-col overflow-y-auto overscroll-contain bg-papeliz-surface p-3.5 text-left text-papeliz-ink"
      >
        {syncDialogCornerContent}
        {syncDialogHeaderPlace === 'in-body' ? (
          <h2 id={syncDialogTitleId} ref={syncDialogInPanelTitleRef} tabIndex={-1} className="sr-only">
            {syncDialogTitle}
          </h2>
        ) : (
          <div className="flex flex-col items-center gap-1.5 pt-1 text-center">
            {syncDialogSteps}
            {SyncDialogIcon !== undefined && (
              <span className="grid size-11 flex-none place-items-center rounded-xl bg-papeliz-blue-soft text-papeliz-blue">
                <SyncDialogIcon className="size-5" aria-hidden="true" />
              </span>
            )}
            <h2 id={syncDialogTitleId} ref={syncDialogInPanelTitleRef} tabIndex={-1} className="mt-1 text-[14px] leading-snug font-semibold focus:outline-none">
              {syncDialogTitle}
            </h2>
            {syncDialogIntro !== undefined && <div className="text-[12.5px] leading-[1.5] text-papeliz-ink-muted">{syncDialogIntro}</div>}
          </div>
        )}
        {children}
        {/* Cancel on the left and the action on the right, under everything; an action alone keeps to the right. */}
        {syncDialogFooter !== null && <div className="mt-auto flex flex-wrap items-center justify-between gap-2 pt-4 [&>*:only-child]:ml-auto">{syncDialogFooter}</div>}
      </div>,
      syncDialogSettingsGearPanel,
    )
  }

  const syncDialog = (
    <dialog
      ref={syncDialogRef}
      aria-labelledby={syncDialogTitleId}
      onKeyDown={(keyboardEvent) => {
        if (keyboardEvent.key !== 'Escape') return
        // Handled here, so the gear behind doesn't close on the same Esc.
        keyboardEvent.preventDefault()
        keyboardEvent.stopPropagation()
        onSyncDialogCancel()
      }}
      onCancel={(cancelEvent) => {
        cancelEvent.preventDefault()
        onSyncDialogCancel()
      }}
      className={joinPapelizClassNames(
        'papeliz-dialog-enter m-auto max-h-[calc(100dvh-32px)] overflow-y-auto rounded-3xl border border-papeliz-line bg-papeliz-surface p-6 text-left text-papeliz-ink shadow-papeliz-pop backdrop:bg-papeliz-backdrop max-sm:p-5',
        syncDialogHeaderPlace === 'in-body' && 'py-4 max-sm:py-4',
        syncDialogWidthClassName,
      )}
    >
      {isSyncDialogOneSurfaceShown ? (
        <>
          {syncDialogCornerContent}
          <div className="flex items-center gap-2.5">
            {SyncDialogIcon !== undefined && (
              <span className="grid size-[34px] flex-none place-items-center rounded-full bg-papeliz-blue-soft text-papeliz-blue">
                <SyncDialogIcon className="size-[17px]" aria-hidden="true" />
              </span>
            )}
            <h2 id={syncDialogTitleId} className="min-w-0 text-[17px] leading-[1.3] font-semibold">
              {syncDialogTitle}
            </h2>
          </div>
          <hr className="my-3 border-0 border-t border-current opacity-[.16]" />
          {syncDialogIntro !== undefined && <div className="text-sm leading-normal">{syncDialogIntro}</div>}
          {children}
          {syncDialogSteps !== undefined && <div className="mt-3 border-t border-papeliz-line pt-2.5">{syncDialogSteps}</div>}
          {/* One column per button, so two share the row equally and a lone one takes all of it. */}
          {syncDialogFooter !== null && <div className="mt-5 grid auto-cols-fr grid-flow-col gap-2">{syncDialogFooter}</div>}
        </>
      ) : syncDialogHeaderPlace === 'in-body' ? (
        <h2 id={syncDialogTitleId} className="sr-only">
          {syncDialogTitle}
        </h2>
      ) : (
        <div className="flex items-start gap-3">
          {SyncDialogIcon !== undefined && (
            <span className="grid size-9 flex-none place-items-center rounded-full bg-papeliz-blue-soft text-papeliz-blue">
              <SyncDialogIcon className="size-4" aria-hidden="true" />
            </span>
          )}
          <div className="min-w-0 flex-1">
            {syncDialogSteps}
            <h2 id={syncDialogTitleId} className={joinPapelizClassNames('text-lg leading-snug font-semibold', syncDialogSteps !== undefined && 'mt-1.5')}>
              {syncDialogTitle}
            </h2>
            {syncDialogIntro !== undefined && <div className="mt-1 text-sm leading-[1.45] text-papeliz-ink-muted">{syncDialogIntro}</div>}
          </div>
        </div>
      )}
      {!isSyncDialogOneSurfaceShown && children}
      {!isSyncDialogOneSurfaceShown && syncDialogFooter !== null && <div className="mt-6 flex flex-wrap items-center justify-end gap-2">{syncDialogFooter}</div>}
    </dialog>
  )
  return isSyncDialogDrawnInPlace ? syncDialog : createPortal(syncDialog, document.body)
}

// The set-up dialog's steps: done, this one, still to come. A done step's green leans toward the text color, so it
// reads at 4.5:1 or more on the blue box and on the dialog's own ground in both themes (darker in light, lighter in
// dark).
export function PapelizSyncDialogSteps({ syncDialogStepLabels, currentSyncDialogStepIndex }: { syncDialogStepLabels: readonly string[]; currentSyncDialogStepIndex: number }) {
  return (
    // Centered, with an arrow between each step.
    <ol className="flex flex-wrap items-center justify-center gap-x-1.5 gap-y-1 text-[11.5px] font-semibold text-papeliz-ink-subtle" aria-label="Steps">
      {syncDialogStepLabels.map((syncDialogStepLabel, syncDialogStepIndex) => (
        <li key={syncDialogStepLabel} className="flex items-center gap-1.5" aria-current={syncDialogStepIndex === currentSyncDialogStepIndex ? 'step' : undefined}>
          {syncDialogStepIndex > 0 && <ArrowRight className="size-3.5 flex-none text-papeliz-ink-subtle" aria-hidden="true" />}
          <span
            className={joinPapelizClassNames(
              syncDialogStepIndex < currentSyncDialogStepIndex && 'text-[color-mix(in_srgb,var(--color-papeliz-ok)_85%,var(--color-papeliz-ink))]',
              syncDialogStepIndex === currentSyncDialogStepIndex && 'text-papeliz-blue',
            )}
          >
            {syncDialogStepIndex < currentSyncDialogStepIndex ? '✓' : syncDialogStepIndex + 1} {syncDialogStepLabel}
          </span>
        </li>
      ))}
    </ol>
  )
}

interface PapelizSyncTransferReadoutProps {
  // What is moving: "Uploading", "Downloading", "Merging".
  syncTransferWords: string
  syncTransferredFileCount: number
  syncTransferFileCount: number
  className?: string
}

// A first upload, download or Connect while it runs: the bar fills file by file, with the readout and
// its step open under it.
export function PapelizSyncTransferReadout({ syncTransferWords, syncTransferredFileCount, syncTransferFileCount, className }: PapelizSyncTransferReadoutProps) {
  const syncTransferStartedAtMilliseconds = usePapelizLoadingStartedAtMilliseconds()
  return (
    <PapelizLoadingReadout
      className={className}
      loadingWords={syncTransferWords}
      loadingStartedAtMilliseconds={syncTransferStartedAtMilliseconds}
      loadingSteps={[
        {
          loadingStepLabel: syncTransferWords,
          loadingStepState: syncTransferFileCount > 0 && syncTransferredFileCount >= syncTransferFileCount ? 'done' : 'running',
          loadingStepDoneUnitCount: syncTransferredFileCount,
          loadingStepUnitCount: syncTransferFileCount,
          loadingStepUnitWord: syncTransferFileCount === 1 ? 'file' : 'files',
        },
      ]}
    />
  )
}

// How far a first upload, download or Connect has come, and how much storage is used.
export function PapelizSyncProgressBar({ syncProgressFraction, syncProgressLabel }: { syncProgressFraction: number; syncProgressLabel: string }) {
  const syncProgressPercent = Math.round(Math.min(1, Math.max(0, syncProgressFraction)) * 100)
  return (
    <div role="progressbar" aria-label={syncProgressLabel} aria-valuemin={0} aria-valuemax={100} aria-valuenow={syncProgressPercent} className="h-1.5 overflow-hidden rounded-full bg-papeliz-surface-gray">
      <span className="block h-full rounded-full bg-papeliz-blue transition-[width] duration-300" style={{ width: `${syncProgressPercent}%` }} />
    </div>
  )
}
