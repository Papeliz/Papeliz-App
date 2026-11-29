import { joinPapelizClassNames } from './papeliz-class-names'

// A form's main action stays blue and pressable before the form is ready. A press then puts focus on what's missing
// and shows this line next to it, in red, in the same look as a field's own problem line.
export function PapelizFormNotReadyLine({
  formNotReadyLineId,
  formNotReadyLineWords,
  className,
}: {
  formNotReadyLineId?: string
  formNotReadyLineWords: string
  className?: string
}) {
  return (
    <p id={formNotReadyLineId} role="alert" data-papeliz-form-not-ready-line="" className={joinPapelizClassNames('mt-1 text-[12px] leading-snug font-medium text-papeliz-diff-removed-ink', className)}>
      {formNotReadyLineWords}
    </p>
  )
}
