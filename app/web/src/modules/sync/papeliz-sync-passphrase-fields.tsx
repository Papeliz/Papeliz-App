import { Eye, EyeOff } from 'lucide-react'
import { useId, useState } from 'react'
import { joinPapelizClassNames } from '../ui/papeliz-class-names'
import { isPapelizSyncPassphraseLongEnough, papelizSyncPassphraseStrengthWords, ratePapelizSyncPassphraseStrength } from './papeliz-sync-screen-words'

export const papelizSyncTextFieldClassName =
  'h-10 w-full min-w-0 rounded-xl border border-papeliz-line-strong bg-papeliz-surface px-3 text-[14px] text-papeliz-ink outline-none placeholder:text-papeliz-ink-subtle focus:border-papeliz-blue focus:ring-2 focus:ring-papeliz-blue/20'

interface PapelizSyncPassphraseFieldProps {
  syncPassphraseFieldLabel: string
  syncPassphrase: string
  onSyncPassphraseChange: (syncPassphrase: string) => void
  isSyncPassphraseShown: boolean
  onSyncPassphraseShownToggle?: () => void
  syncPassphraseAutoComplete: 'new-password' | 'current-password'
  isSyncPassphraseFieldFocusedFirst?: boolean
}

export function PapelizSyncPassphraseField({
  syncPassphraseFieldLabel,
  syncPassphrase,
  onSyncPassphraseChange,
  isSyncPassphraseShown,
  onSyncPassphraseShownToggle,
  syncPassphraseAutoComplete,
  isSyncPassphraseFieldFocusedFirst = false,
}: PapelizSyncPassphraseFieldProps) {
  const syncPassphraseFieldId = useId()
  return (
    <div>
      <label htmlFor={syncPassphraseFieldId} className="mb-1 block text-[12px] font-medium text-papeliz-ink-subtle">
        {syncPassphraseFieldLabel}
      </label>
      <div className="relative">
        <input
          id={syncPassphraseFieldId}
          type={isSyncPassphraseShown ? 'text' : 'password'}
          value={syncPassphrase}
          onChange={(changeEvent) => onSyncPassphraseChange(changeEvent.target.value)}
          autoComplete={syncPassphraseAutoComplete}
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          // The first field of a step; the dialog has just opened from a click.
          autoFocus={isSyncPassphraseFieldFocusedFirst}
          className={joinPapelizClassNames(papelizSyncTextFieldClassName, onSyncPassphraseShownToggle !== undefined && 'pr-10')}
        />
        {onSyncPassphraseShownToggle !== undefined && (
          <button
            type="button"
            aria-label={isSyncPassphraseShown ? 'Hide Passphrase' : 'Show Passphrase'}
            title={isSyncPassphraseShown ? 'Hide Passphrase' : 'Show Passphrase'}
            aria-pressed={isSyncPassphraseShown}
            onClick={onSyncPassphraseShownToggle}
            className="absolute top-1/2 right-1.5 grid size-7 -translate-y-1/2 place-items-center rounded-full text-papeliz-ink-subtle hover:bg-papeliz-hover hover:text-papeliz-ink"
          >
            {isSyncPassphraseShown ? <EyeOff className="size-4" aria-hidden="true" /> : <Eye className="size-4" aria-hidden="true" />}
          </button>
        )}
      </div>
    </div>
  )
}

interface PapelizSyncNewPassphraseFieldsProps {
  newSyncPassphrase: string
  onNewSyncPassphraseChange: (newSyncPassphrase: string) => void
  repeatedSyncPassphrase: string
  onRepeatedSyncPassphraseChange: (repeatedSyncPassphrase: string) => void
  newSyncPassphraseFieldLabel?: string
  // False when a field above it (the current passphrase) takes the focus first.
  isNewSyncPassphraseFieldFocusedFirst?: boolean
  // The form's action was pressed before the passphrase was ready: the field that isn't says why, in red.
  newSyncPassphraseNotReadyField?: 'new-passphrase' | 'repeated-passphrase' | null
}

// A new passphrase, typed twice, with the strength meter. Each field has its own eye button, which shows only that
// field. The rule is the engine's: 12 characters or more, counted after NFC.
export function PapelizSyncNewPassphraseFields({
  newSyncPassphrase,
  onNewSyncPassphraseChange,
  repeatedSyncPassphrase,
  onRepeatedSyncPassphraseChange,
  newSyncPassphraseFieldLabel = 'Sync passphrase',
  isNewSyncPassphraseFieldFocusedFirst = true,
  newSyncPassphraseNotReadyField = null,
}: PapelizSyncNewPassphraseFieldsProps) {
  const [isNewSyncPassphraseShown, setIsNewSyncPassphraseShown] = useState(false)
  const [isRepeatedSyncPassphraseShown, setIsRepeatedSyncPassphraseShown] = useState(false)
  const syncPassphraseStrength = ratePapelizSyncPassphraseStrength(newSyncPassphrase)
  const isRepeatedPassphraseDifferent = repeatedSyncPassphrase !== '' && repeatedSyncPassphrase.normalize('NFC') !== newSyncPassphrase.normalize('NFC')
  const isNewSyncPassphraseMissingShown = newSyncPassphraseNotReadyField === 'new-passphrase' && newSyncPassphrase === ''
  const isRepeatedSyncPassphraseMissingShown = newSyncPassphraseNotReadyField === 'repeated-passphrase' && repeatedSyncPassphrase === ''
  return (
    <div className="mt-4 flex flex-col gap-3">
      <div>
        <PapelizSyncPassphraseField
          syncPassphraseFieldLabel={newSyncPassphraseFieldLabel}
          syncPassphrase={newSyncPassphrase}
          onSyncPassphraseChange={onNewSyncPassphraseChange}
          isSyncPassphraseShown={isNewSyncPassphraseShown}
          onSyncPassphraseShownToggle={() => setIsNewSyncPassphraseShown(!isNewSyncPassphraseShown)}
          syncPassphraseAutoComplete="new-password"
          isSyncPassphraseFieldFocusedFirst={isNewSyncPassphraseFieldFocusedFirst}
        />
        <div className="mt-2 flex gap-1" aria-hidden="true">
          {[1, 2, 3, 4].map((strengthBarNumber) => (
            <span
              key={strengthBarNumber}
              className={joinPapelizClassNames(
                'h-1 flex-1 rounded-full',
                syncPassphraseStrength >= strengthBarNumber ? (syncPassphraseStrength <= 1 ? 'bg-papeliz-warning-ink' : 'bg-papeliz-ok') : 'bg-papeliz-surface-gray',
              )}
            />
          ))}
        </div>
        {/* Empty, a hint (in red once the form's action was pressed); typed but under the minimum, the minimum in red, as
            the mismatch below is; then the strength. */}
        <p
          className={joinPapelizClassNames(
            'mt-1 text-[11.5px]',
            isNewSyncPassphraseMissingShown ? 'font-medium text-papeliz-diff-removed-ink' : newSyncPassphrase !== '' && syncPassphraseStrength === 0 ? 'text-papeliz-diff-removed-ink' : 'text-papeliz-ink-subtle',
          )}
          aria-live="polite"
        >
          {isNewSyncPassphraseMissingShown
            ? 'Type a passphrase first.'
            : newSyncPassphrase === ''
              ? 'A few unrelated words make a strong passphrase.'
              : papelizSyncPassphraseStrengthWords[syncPassphraseStrength]}
        </p>
      </div>
      <div>
        <PapelizSyncPassphraseField
          syncPassphraseFieldLabel="Type It Again"
          syncPassphrase={repeatedSyncPassphrase}
          onSyncPassphraseChange={onRepeatedSyncPassphraseChange}
          isSyncPassphraseShown={isRepeatedSyncPassphraseShown}
          onSyncPassphraseShownToggle={() => setIsRepeatedSyncPassphraseShown(!isRepeatedSyncPassphraseShown)}
          syncPassphraseAutoComplete="new-password"
        />
        {isRepeatedPassphraseDifferent && <p className="mt-1 text-[11.5px] text-papeliz-diff-removed-ink">The two don’t match yet.</p>}
        {isRepeatedSyncPassphraseMissingShown && (
          <p role="alert" className="mt-1 text-[11.5px] font-medium text-papeliz-diff-removed-ink">
            Type it again here.
          </p>
        )}
      </div>
    </div>
  )
}

export function isPapelizSyncNewPassphraseReady(newSyncPassphrase: string, repeatedSyncPassphrase: string): boolean {
  return isPapelizSyncPassphraseLongEnough(newSyncPassphrase) && newSyncPassphrase.normalize('NFC') === repeatedSyncPassphrase.normalize('NFC')
}
