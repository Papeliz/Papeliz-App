import { Lock } from 'lucide-react'
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { PapelizSyncPassphraseField } from '../sync/papeliz-sync-passphrase-fields'
import { joinPapelizClassNames } from '../ui/papeliz-class-names'
import { PapelizFormNotReadyLine } from '../ui/papeliz-form-not-ready-line'
import { PapelizLoadingWords } from '../ui/papeliz-loading-dots'
import { PapelizLoadingRing } from '../ui/papeliz-loading-ring'
import { usePapelizFooterEqualButtonWidthRef } from '../ui/papeliz-footer-equal-button-width'
import type { PapelizOpenVault } from '../vault/papeliz-open-vault'
import type { PapelizVaultAdapter } from '../vault/papeliz-vault-adapter'
import {
  describePapelizWrongVaultPassphrase,
  finishPapelizVaultEncryptionKindChange,
  unlockPapelizEndToEndVault,
  type PapelizEndToEndVaultUnlockResult,
  type PapelizLockedEndToEndVault,
  type PapelizVaultEncryptionKindChangeProgress,
} from '../vault/papeliz-vault-encryption'
import { newVaultFormFooterActionButtonColorClassName, newVaultFormFooterButtonClassName, newVaultFormFooterCancelButtonColorClassName } from './papeliz-new-vault-form'
import { PapelizStartCardPanelMessage } from './papeliz-start-card-panel-message'
import {
  describePapelizVaultEncryptionFailureMessage,
  PapelizEndToEndVaultBadge,
  PapelizVaultEncryptionChangeProgressBlock,
  PapelizVaultLetterTile,
  readPapelizRememberEndToEndVaultLine,
} from './papeliz-vault-encryption-parts'
import {
  describePapelizEndToEndVaultLockedLine,
  papelizEndToEndVaultForgottenPassphraseLine,
  papelizEndToEndVaultFoundByOpenVaultLine,
  papelizEndToEndVaultWrongPassphraseHintLine,
  papelizRememberEndToEndVaultSwitchLabel,
  papelizVaultEncryptionChangeKeepOpenLine,
} from './papeliz-vault-encryption-screen-words'

// The help guide on End-to-end vaults: the passphrase, unlocking, and what a forgotten one means.
const papelizEndToEndVaultUnlockHelpArticleUrl = 'https://papeliz.com/help/end-to-end-vaults/'
const papelizEndToEndVaultUnlockHelpLinkLabel = 'Help: End-to-end vaults'

// How Unlock came to show, for the line at its top: a Recent Vaults row says nothing more; Open Vault
// says the folder it found is an End-to-end vault; Lock Now says the vault was locked.
export type PapelizEndToEndVaultUnlockReason = 'opened-from-recent-vaults' | 'found-by-open-vault' | 'locked-now'

// An End-to-end vault once its key is open, as unlocking gives it back.
export type PapelizUnlockedEndToEndOpenVault = Extract<PapelizEndToEndVaultUnlockResult, { endToEndVaultUnlockOutcome: 'unlocked' }>['papelizOpenVault']

interface PapelizEndToEndVaultUnlockPanelProps {
  endToEndVaultUnlockPanelHeadingId: string
  papelizLockedEndToEndVault: PapelizLockedEndToEndVault
  // Where the vault is: its whole path in Papeliz for Windows, its storage on the web.
  endToEndVaultPlaceLine: string
  endToEndVaultUnlockReason: PapelizEndToEndVaultUnlockReason
  // Why the vault didn't open without its passphrase (the key this device remembered no longer opens
  // it), or null.
  endToEndVaultUnlockNoticeLine: string | null
  // A vault the key this device remembers has already unlocked, with a change of kind left unfinished: Unlock carries
  // the change on at once, with its progress, and the vault opens only once it's done. Null otherwise.
  rememberedKeyUnlockedOpenVault: PapelizUnlockedEndToEndOpenVault | null
  // The vault, unlocked (and, when a change of kind had stopped part-way, changed): the start screen
  // opens it.
  onEndToEndVaultUnlocked: (unlockedOpenVault: PapelizOpenVault) => void
  onEndToEndVaultUnlockCancel: () => void
  // The eye previewer's first look (development builds only): the stage Unlock starts in, what's typed and ticked. Unlock
  // then reaches no vault and no key: it only says it's a preview.
  endToEndVaultUnlockPreview?: PapelizEndToEndVaultUnlockPanelPreview
}

export interface PapelizEndToEndVaultUnlockPanelPreview {
  firstEndToEndVaultUnlockStage: PapelizEndToEndVaultUnlockStage
  firstTypedVaultPassphrase: string
  isVaultPassphraseShownFirst: boolean
  isRememberOnThisDeviceTickedFirst: boolean
  onEndToEndVaultUnlockPressedInPreview: () => void
}

export type PapelizEndToEndVaultUnlockStage =
  | { endToEndVaultUnlockStageKind: 'typing' }
  // Unlock pressed with nothing typed: the field says so until something is.
  | { endToEndVaultUnlockStageKind: 'passphrase-not-typed' }
  | { endToEndVaultUnlockStageKind: 'unlocking' }
  | { endToEndVaultUnlockStageKind: 'wrong-passphrase' }
  | { endToEndVaultUnlockStageKind: 'failed'; endToEndVaultUnlockFailureMessage: string }
  // A change of kind that had stopped part-way carries on before the vault opens.
  | { endToEndVaultUnlockStageKind: 'finishing-kind-change'; vaultEncryptionKindChangeProgress: PapelizVaultEncryptionKindChangeProgress | null }

// Unlock, in the start card in place of Recent Vaults: the vault's name, place and badge, its
// passphrase, Keep the Key on This Device (off at first, with what it means here) and the line about a
// forgotten passphrase. Unlock shows "Unlocking…" while the passphrase becomes its key (about a
// second, on purpose); a wrong one says so under the box, with no lockout. A change of kind that had
// stopped part-way carries on, with its progress, before the vault opens. Esc cancels.
export function PapelizEndToEndVaultUnlockPanel({
  endToEndVaultUnlockPanelHeadingId,
  papelizLockedEndToEndVault,
  endToEndVaultPlaceLine,
  endToEndVaultUnlockReason,
  endToEndVaultUnlockNoticeLine,
  rememberedKeyUnlockedOpenVault,
  onEndToEndVaultUnlocked,
  onEndToEndVaultUnlockCancel,
  endToEndVaultUnlockPreview,
}: PapelizEndToEndVaultUnlockPanelProps) {
  const endToEndVaultUnlockIdPrefix = useId()
  const endToEndVaultUnlockFooterRef = usePapelizFooterEqualButtonWidthRef(128)
  const [typedVaultPassphrase, setTypedVaultPassphrase] = useState(endToEndVaultUnlockPreview?.firstTypedVaultPassphrase ?? '')
  const [isVaultPassphraseShown, setIsVaultPassphraseShown] = useState(endToEndVaultUnlockPreview?.isVaultPassphraseShownFirst ?? false)
  const [isRememberOnThisDeviceTicked, setIsRememberOnThisDeviceTicked] = useState(endToEndVaultUnlockPreview?.isRememberOnThisDeviceTickedFirst ?? false)
  const [endToEndVaultUnlockStage, setEndToEndVaultUnlockStage] = useState<PapelizEndToEndVaultUnlockStage>(
    endToEndVaultUnlockPreview?.firstEndToEndVaultUnlockStage ?? { endToEndVaultUnlockStageKind: 'typing' },
  )
  const { papelizVaultDisplayName } = papelizLockedEndToEndVault
  const isEndToEndVaultUnlockRunning =
    endToEndVaultUnlockStage.endToEndVaultUnlockStageKind === 'unlocking' || endToEndVaultUnlockStage.endToEndVaultUnlockStageKind === 'finishing-kind-change'
  const vaultPassphraseProblemId = `${endToEndVaultUnlockIdPrefix}-passphrase-problem`
  const isVaultPassphraseProblemShown =
    endToEndVaultUnlockStage.endToEndVaultUnlockStageKind === 'wrong-passphrase' || endToEndVaultUnlockStage.endToEndVaultUnlockStageKind === 'passphrase-not-typed'
  const endToEndVaultUnlockFormRef = useRef<HTMLFormElement>(null)

  // While Unlock shows, its vault is open as far as Unlock: a browser vault holds its open lock from then on
  // (papeliz-browser-vaults.ts). Unlock that goes without opening the vault (cancelled, replaced by another vault's, or
  // the start card showing another panel or closing) lets the vault go, so the lock isn't held for the rest of the tab's
  // life. A press still unlocking, or a change of kind still carrying on, lets it go once it ends, in place of opening it.
  const shownLockedEndToEndVaultRef = useRef<PapelizLockedEndToEndVault | null>(null)
  const openedLockedEndToEndVaultRef = useRef<PapelizLockedEndToEndVault | null>(null)
  const runningLockedEndToEndVaultsRef = useRef(new Set<PapelizLockedEndToEndVault>())
  const letGoOfLeftEndToEndVault = (leftLockedEndToEndVault: PapelizLockedEndToEndVault, heldVaultAdapter: PapelizVaultAdapter) => {
    if (endToEndVaultUnlockPreview !== undefined) return
    if (shownLockedEndToEndVaultRef.current === leftLockedEndToEndVault || openedLockedEndToEndVaultRef.current === leftLockedEndToEndVault) return
    if (runningLockedEndToEndVaultsRef.current.has(leftLockedEndToEndVault)) return
    heldVaultAdapter.closeVaultAdapter?.()
  }
  useEffect(() => {
    const shownLockedEndToEndVault = papelizLockedEndToEndVault
    shownLockedEndToEndVaultRef.current = shownLockedEndToEndVault
    return () => {
      shownLockedEndToEndVaultRef.current = null
      // Looked at once this commit is done: React's second run of effects in development, or the same vault shown again,
      // has shown it again by then.
      queueMicrotask(() => letGoOfLeftEndToEndVault(shownLockedEndToEndVault, shownLockedEndToEndVault.lockedStoredVaultAdapter))
    }
    // Only a new vault to unlock moves the vault held.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [papelizLockedEndToEndVault])

  // The vault, unlocked, goes to the start screen to open, unless Unlock has gone meanwhile: then the step that unlocked it
  // lets it go.
  const openEndToEndVaultFromUnlock = (unlockedOpenVault: PapelizOpenVault, unlockedLockedEndToEndVault: PapelizLockedEndToEndVault) => {
    if (shownLockedEndToEndVaultRef.current !== unlockedLockedEndToEndVault) return
    openedLockedEndToEndVaultRef.current = unlockedLockedEndToEndVault
    onEndToEndVaultUnlocked(unlockedOpenVault)
  }

  const unlockEndToEndVault = async () => {
    if (isEndToEndVaultUnlockRunning) return
    // Unlock stays blue with nothing typed: a press says so under the field, and puts focus there.
    if (typedVaultPassphrase === '') {
      setEndToEndVaultUnlockStage({ endToEndVaultUnlockStageKind: 'passphrase-not-typed' })
      endToEndVaultUnlockFormRef.current?.querySelector<HTMLInputElement>('input[autocomplete="current-password"]')?.focus()
      return
    }
    if (endToEndVaultUnlockPreview !== undefined) {
      endToEndVaultUnlockPreview.onEndToEndVaultUnlockPressedInPreview()
      return
    }
    setEndToEndVaultUnlockStage({ endToEndVaultUnlockStageKind: 'unlocking' })
    const unlockingLockedEndToEndVault = papelizLockedEndToEndVault
    runningLockedEndToEndVaultsRef.current.add(unlockingLockedEndToEndVault)
    let heldVaultAdapter: PapelizVaultAdapter = unlockingLockedEndToEndVault.lockedStoredVaultAdapter
    try {
      heldVaultAdapter = await unlockAndOpenEndToEndVault(unlockingLockedEndToEndVault)
    } finally {
      runningLockedEndToEndVaultsRef.current.delete(unlockingLockedEndToEndVault)
      letGoOfLeftEndToEndVault(unlockingLockedEndToEndVault, heldVaultAdapter)
    }
  }

  // Unlock's press, once something is typed: the passphrase becomes the key, then the vault opens. Gives back the adapter
  // that holds the vault by the end, for letting it go when Unlock has gone meanwhile.
  const unlockAndOpenEndToEndVault = async (unlockingLockedEndToEndVault: PapelizLockedEndToEndVault): Promise<PapelizVaultAdapter> => {
    const endToEndVaultUnlockResult = await unlockPapelizEndToEndVault(unlockingLockedEndToEndVault, {
      vaultPassphrase: typedVaultPassphrase,
      isVaultKeyRememberedOnThisDevice: isRememberOnThisDeviceTicked,
    })
    if (endToEndVaultUnlockResult.endToEndVaultUnlockOutcome === 'unlocked' && shownLockedEndToEndVaultRef.current !== unlockingLockedEndToEndVault) {
      return endToEndVaultUnlockResult.papelizOpenVault.papelizVaultAdapter
    }
    if (endToEndVaultUnlockResult.endToEndVaultUnlockOutcome === 'wrong-passphrase') {
      setEndToEndVaultUnlockStage({ endToEndVaultUnlockStageKind: 'wrong-passphrase' })
      return unlockingLockedEndToEndVault.lockedStoredVaultAdapter
    }
    if (endToEndVaultUnlockResult.endToEndVaultUnlockOutcome !== 'unlocked') {
      setEndToEndVaultUnlockStage({
        endToEndVaultUnlockStageKind: 'failed',
        endToEndVaultUnlockFailureMessage:
          endToEndVaultUnlockResult.endToEndVaultUnlockOutcome === 'failed'
            ? describePapelizVaultEncryptionFailureMessage(`Couldn’t unlock “${papelizVaultDisplayName}”`, endToEndVaultUnlockResult.vaultEncryptionFailureCode)
            : `Couldn’t unlock “${papelizVaultDisplayName}”.`,
      })
      return unlockingLockedEndToEndVault.lockedStoredVaultAdapter
    }
    setTypedVaultPassphrase('')
    return carryOnUnfinishedKindChangeThenOpen(endToEndVaultUnlockResult.papelizOpenVault, unlockingLockedEndToEndVault)
  }

  // A change of kind that had stopped part-way carries on, with its progress, before the vault opens. It takes the
  // vault's lock, so while another tab's change of this vault runs it's refused: nothing opens, and the key is dropped.
  // Gives back the adapter that holds the vault by the end.
  const carryOnUnfinishedKindChangeThenOpen = async (
    unlockedOpenVault: PapelizUnlockedEndToEndOpenVault,
    unlockedLockedEndToEndVault: PapelizLockedEndToEndVault,
  ): Promise<PapelizVaultAdapter> => {
    if (unlockedOpenVault.papelizVaultAdapter.unfinishedVaultEncryptionKindChange === null) {
      openEndToEndVaultFromUnlock(unlockedOpenVault, unlockedLockedEndToEndVault)
      return unlockedOpenVault.papelizVaultAdapter
    }
    setEndToEndVaultUnlockStage({ endToEndVaultUnlockStageKind: 'finishing-kind-change', vaultEncryptionKindChangeProgress: null })
    const vaultEncryptionKindChangeResult = await finishPapelizVaultEncryptionKindChange(unlockedOpenVault.papelizVaultAdapter, unlockedOpenVault.papelizVaultId, (vaultEncryptionKindChangeProgress) =>
      setEndToEndVaultUnlockStage({ endToEndVaultUnlockStageKind: 'finishing-kind-change', vaultEncryptionKindChangeProgress }),
    )
    if (vaultEncryptionKindChangeResult.vaultEncryptionKindChangeOutcome === 'changed') {
      openEndToEndVaultFromUnlock({ ...unlockedOpenVault, papelizVaultAdapter: vaultEncryptionKindChangeResult.changedVaultAdapter }, unlockedLockedEndToEndVault)
      return vaultEncryptionKindChangeResult.changedVaultAdapter
    }
    unlockedOpenVault.papelizVaultAdapter.lockEndToEndVault()
    setEndToEndVaultUnlockStage({
      endToEndVaultUnlockStageKind: 'failed',
      endToEndVaultUnlockFailureMessage:
        vaultEncryptionKindChangeResult.vaultEncryptionKindChangeOutcome === 'failed'
          ? describePapelizVaultEncryptionFailureMessage(`Couldn’t finish changing “${papelizVaultDisplayName}”`, vaultEncryptionKindChangeResult.vaultEncryptionFailureCode)
          : `Couldn’t finish changing “${papelizVaultDisplayName}”.`,
    })
    return unlockedOpenVault.papelizVaultAdapter
  }

  const isRememberedKeyCarryOnStartedRef = useRef(false)
  useEffect(() => {
    if (rememberedKeyUnlockedOpenVault === null || isRememberedKeyCarryOnStartedRef.current) return
    isRememberedKeyCarryOnStartedRef.current = true
    const carryingLockedEndToEndVault = papelizLockedEndToEndVault
    runningLockedEndToEndVaultsRef.current.add(carryingLockedEndToEndVault)
    let heldVaultAdapter: PapelizVaultAdapter = rememberedKeyUnlockedOpenVault.papelizVaultAdapter
    void carryOnUnfinishedKindChangeThenOpen(rememberedKeyUnlockedOpenVault, carryingLockedEndToEndVault)
      .then((carriedOnVaultAdapter) => {
        heldVaultAdapter = carriedOnVaultAdapter
      })
      .finally(() => {
        runningLockedEndToEndVaultsRef.current.delete(carryingLockedEndToEndVault)
        letGoOfLeftEndToEndVault(carryingLockedEndToEndVault, heldVaultAdapter)
      })
    // Once, as Unlock shows.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const endToEndVaultUnlockTopLine: ReactNode =
    endToEndVaultUnlockNoticeLine ??
    (endToEndVaultUnlockReason === 'locked-now'
      ? describePapelizEndToEndVaultLockedLine(papelizVaultDisplayName)
      : endToEndVaultUnlockReason === 'found-by-open-vault'
        ? papelizEndToEndVaultFoundByOpenVaultLine
        : null)

  return (
    <div
      onKeyDown={(keyDownEvent) => {
        if (keyDownEvent.key !== 'Escape' || keyDownEvent.defaultPrevented || isEndToEndVaultUnlockRunning) return
        keyDownEvent.preventDefault()
        onEndToEndVaultUnlockCancel()
      }}
      className="papeliz-welcome-enter flex min-h-0 flex-1 flex-col"
    >
      <div className="px-3 pt-[11px] pb-1">
        <div className="flex items-center gap-2">
          <h2 id={endToEndVaultUnlockPanelHeadingId} className="min-w-0 truncate text-[18px] font-semibold tracking-[-0.01em]">
            Unlock {papelizVaultDisplayName}
          </h2>
          <a
            href={papelizEndToEndVaultUnlockHelpArticleUrl}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={papelizEndToEndVaultUnlockHelpLinkLabel}
            title={papelizEndToEndVaultUnlockHelpLinkLabel}
            className="grid size-[22px] flex-none place-items-center rounded-full border border-papeliz-line text-[12.5px] leading-none font-bold text-papeliz-ink-muted transition-colors hover:border-papeliz-blue-line hover:bg-papeliz-blue-soft hover:text-papeliz-blue"
          >
            ?
          </a>
        </div>
      </div>

      <form
        ref={endToEndVaultUnlockFormRef}
        onSubmit={(submitEvent) => {
          submitEvent.preventDefault()
          void unlockEndToEndVault()
        }}
        className="relative flex min-h-0 flex-1 flex-col"
      >
        {endToEndVaultUnlockStage.endToEndVaultUnlockStageKind === 'unlocking' ? (
          <PapelizStartCardPanelMessage
            startCardPanelMessageTone="waiting"
            startCardPanelMessageTitle={`Unlocking ${papelizVaultDisplayName}`}
            startCardPanelMessageLine="Every try takes about a second."
            onStartCardPanelMessageCancel={null}
          />
        ) : endToEndVaultUnlockStage.endToEndVaultUnlockStageKind === 'failed' ? (
          <PapelizStartCardPanelMessage
            startCardPanelMessageTone="error"
            startCardPanelMessageTitle="Couldn’t Unlock"
            startCardPanelMessageLine={endToEndVaultUnlockStage.endToEndVaultUnlockFailureMessage}
            startCardPanelMessageActions={
              typedVaultPassphrase === ''
                ? []
                : [{ startCardPanelMessageActionLabel: 'Try Again', startCardPanelMessageActionVariant: 'primary', onStartCardPanelMessageAction: () => void unlockEndToEndVault() }]
            }
            onStartCardPanelMessageCancel={() => setEndToEndVaultUnlockStage({ endToEndVaultUnlockStageKind: 'typing' })}
          />
        ) : (
          // The passphrase and its footer; while it unlocks, or once it couldn't, the panel says so in their place.
          <>
            <div className="papeliz-start-card-panel-scroller flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-3 pt-2 pb-3">
              {endToEndVaultUnlockTopLine !== null && <p className="text-[12.5px] leading-snug text-papeliz-ink-muted">{endToEndVaultUnlockTopLine}</p>}

              <div className="flex items-center gap-3 rounded-xl border border-papeliz-line px-2.5 py-2">
                <PapelizVaultLetterTile papelizVaultDisplayName={papelizVaultDisplayName} isEndToEndVault />
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="truncate text-[13.5px] font-semibold">{papelizVaultDisplayName}</span>
                  <span className="truncate text-[11.5px] text-papeliz-ink-subtle" dir="ltr">
                    {endToEndVaultPlaceLine}
                  </span>
                </span>
                <PapelizEndToEndVaultBadge className="max-sm:hidden" />
              </div>

              {endToEndVaultUnlockStage.endToEndVaultUnlockStageKind === 'finishing-kind-change' ? (
                <PapelizVaultEncryptionChangeProgressBlock
                  papelizVaultDisplayName={papelizVaultDisplayName}
                  vaultEncryptionKindChangeDirection={papelizLockedEndToEndVault.unfinishedVaultEncryptionKindChange ?? 'to-end-to-end'}
                  vaultEncryptionKindChangeProgress={endToEndVaultUnlockStage.vaultEncryptionKindChangeProgress}
                >
                  <p className="text-[12px] leading-snug text-papeliz-ink-subtle">{papelizVaultEncryptionChangeKeepOpenLine}</p>
                </PapelizVaultEncryptionChangeProgressBlock>
              ) : (
                <>
                  <div>
                    <PapelizSyncPassphraseField
                      syncPassphraseFieldLabel="Passphrase"
                      syncPassphrase={typedVaultPassphrase}
                      onSyncPassphraseChange={(changedVaultPassphrase) => {
                        setTypedVaultPassphrase(changedVaultPassphrase)
                        setEndToEndVaultUnlockStage({ endToEndVaultUnlockStageKind: 'typing' })
                      }}
                      isSyncPassphraseShown={isVaultPassphraseShown}
                      onSyncPassphraseShownToggle={() => setIsVaultPassphraseShown(!isVaultPassphraseShown)}
                      syncPassphraseAutoComplete="current-password"
                      isSyncPassphraseFieldFocusedFirst
                    />
                    {endToEndVaultUnlockStage.endToEndVaultUnlockStageKind === 'wrong-passphrase' && (
                      <div id={vaultPassphraseProblemId} role="alert">
                        <p className="mt-1.5 text-[12px] leading-snug font-medium text-papeliz-diff-removed-ink">{describePapelizWrongVaultPassphrase(papelizVaultDisplayName)}</p>
                        <p className="mt-0.5 text-[12px] leading-snug text-papeliz-ink-subtle">{papelizEndToEndVaultWrongPassphraseHintLine}</p>
                      </div>
                    )}
                    {endToEndVaultUnlockStage.endToEndVaultUnlockStageKind === 'passphrase-not-typed' && (
                      <PapelizFormNotReadyLine formNotReadyLineId={vaultPassphraseProblemId} formNotReadyLineWords="Type the vault’s passphrase first." className="mt-1.5" />
                    )}
                  </div>

                  <label className="flex cursor-pointer items-start gap-2.5">
                    <input
                      type="checkbox"
                      checked={isRememberOnThisDeviceTicked}
                      disabled={isEndToEndVaultUnlockRunning}
                      onChange={(changeEvent) => setIsRememberOnThisDeviceTicked(changeEvent.target.checked)}
                      className="mt-0.5 size-4 flex-none cursor-pointer accent-papeliz-blue"
                    />
                    <span className="flex min-w-0 flex-col gap-0.5">
                      <span className="text-[13px] leading-tight font-semibold text-papeliz-ink">{papelizRememberEndToEndVaultSwitchLabel}</span>
                      <span className="text-[12px] leading-snug text-papeliz-ink-subtle">{readPapelizRememberEndToEndVaultLine()}</span>
                    </span>
                  </label>

                  <p className="text-[12px] leading-snug text-papeliz-ink-subtle">{papelizEndToEndVaultForgottenPassphraseLine}</p>
                </>
              )}
            </div>

            <div ref={endToEndVaultUnlockFooterRef} className="flex items-center justify-between gap-2 border-t border-papeliz-line p-3">
              <button
                type="button"
                disabled={isEndToEndVaultUnlockRunning}
                onClick={onEndToEndVaultUnlockCancel}
                className={joinPapelizClassNames(newVaultFormFooterButtonClassName, newVaultFormFooterCancelButtonColorClassName)}
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isEndToEndVaultUnlockRunning}
                aria-describedby={isVaultPassphraseProblemShown ? vaultPassphraseProblemId : undefined}
                className={joinPapelizClassNames(newVaultFormFooterButtonClassName, newVaultFormFooterActionButtonColorClassName)}
              >
                {isEndToEndVaultUnlockRunning ? <PapelizLoadingRing loadingRingTone="on-blue" /> : <Lock className="size-3.5" aria-hidden="true" />}
                {endToEndVaultUnlockStage.endToEndVaultUnlockStageKind === 'finishing-kind-change' ? (
                  <PapelizLoadingWords loadingWords="Changing…" />
                ) : (
                  'Unlock'
                )}
              </button>
            </div>
          </>
        )}
      </form>
    </div>
  )
}
