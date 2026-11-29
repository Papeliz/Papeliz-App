import { useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { joinPapelizClassNames } from './papeliz-class-names'

export interface PapelizSlidingChoice<SlidingChoiceValue extends string> {
  slidingChoiceValue: SlidingChoiceValue
  slidingChoiceContent: ReactNode
  slidingChoiceTitle?: string
  slidingChoiceClassName?: string
  // Greyed and not pressable, its title saying why.
  isSlidingChoiceDisabled?: boolean
}

interface PapelizSlidingChoiceGroupProps<SlidingChoiceValue extends string> {
  slidingChoiceGroupLabel: string
  // A radio group (a setting) or a tab list (which part of a panel shows).
  slidingChoiceGroupRole: 'radiogroup' | 'tablist'
  slidingChoices: ReadonlyArray<PapelizSlidingChoice<SlidingChoiceValue>>
  chosenSlidingChoiceValue: SlidingChoiceValue
  onSlidingChoiceSelect: (slidingChoiceValue: SlidingChoiceValue) => void
  slidingChoiceGroupClassName?: string
  // A white pill (settings), or a solid blue one with white words (the AI Assistant's tabs and This
  // note's tabs, which need to stand out in both themes).
  slidingChoiceGroupTone?: 'white-pill' | 'solid-blue'
}

export interface PapelizSlidingChoiceKeyDownEvent {
  key: string
  altKey?: boolean
  ctrlKey?: boolean
  metaKey?: boolean
  preventDefault: () => void
}

// Indexes of choices that can receive focus and be chosen.
export function listEnabledPapelizSlidingChoiceIndexes<SlidingChoiceValue extends string>(
  slidingChoices: ReadonlyArray<PapelizSlidingChoice<SlidingChoiceValue>>,
): number[] {
  const enabledSlidingChoiceIndexes: number[] = []
  slidingChoices.forEach((slidingChoice, slidingChoiceIndex) => {
    if (slidingChoice.isSlidingChoiceDisabled !== true) enabledSlidingChoiceIndexes.push(slidingChoiceIndex)
  })
  return enabledSlidingChoiceIndexes
}

// Only one choice in the group is a Tab stop: the chosen choice when enabled, otherwise the first
// enabled choice. Returns -1 when every choice is disabled.
export function findPapelizSlidingChoiceTabStopIndex<SlidingChoiceValue extends string>(
  slidingChoices: ReadonlyArray<PapelizSlidingChoice<SlidingChoiceValue>>,
  chosenSlidingChoiceValue: SlidingChoiceValue,
): number {
  const chosenSlidingChoiceIndex = slidingChoices.findIndex(
    (slidingChoice) => slidingChoice.slidingChoiceValue === chosenSlidingChoiceValue && slidingChoice.isSlidingChoiceDisabled !== true,
  )
  if (chosenSlidingChoiceIndex !== -1) return chosenSlidingChoiceIndex
  return slidingChoices.findIndex((slidingChoice) => slidingChoice.isSlidingChoiceDisabled !== true)
}

// Computes the next enabled choice index for arrow, Home, and End navigation keys, wrapping around
// both ends and skipping disabled choices. Returns null for unhandled keys.
export function findPapelizSlidingChoiceIndexAfterKey<SlidingChoiceValue extends string>(
  slidingChoices: ReadonlyArray<PapelizSlidingChoice<SlidingChoiceValue>>,
  currentSlidingChoiceIndex: number,
  pressedKey: string,
): number | null {
  const enabledSlidingChoiceIndexes = listEnabledPapelizSlidingChoiceIndexes(slidingChoices)
  if (enabledSlidingChoiceIndexes.length === 0) return null
  if (pressedKey === 'Home') return enabledSlidingChoiceIndexes[0] ?? null
  if (pressedKey === 'End') return enabledSlidingChoiceIndexes[enabledSlidingChoiceIndexes.length - 1] ?? null
  if (pressedKey === 'ArrowRight' || pressedKey === 'ArrowDown') {
    return enabledSlidingChoiceIndexes.find((enabledChoiceIndex) => enabledChoiceIndex > currentSlidingChoiceIndex) ?? enabledSlidingChoiceIndexes[0] ?? null
  }
  if (pressedKey === 'ArrowLeft' || pressedKey === 'ArrowUp') {
    for (let enabledIndexPosition = enabledSlidingChoiceIndexes.length - 1; enabledIndexPosition >= 0; enabledIndexPosition -= 1) {
      const enabledChoiceIndex = enabledSlidingChoiceIndexes[enabledIndexPosition]!
      if (enabledChoiceIndex < currentSlidingChoiceIndex) return enabledChoiceIndex
    }
    return enabledSlidingChoiceIndexes[enabledSlidingChoiceIndexes.length - 1] ?? null
  }
  return null
}

// Applies roving keyboard navigation on a sliding choice button: prevents default scrolling on
// navigation keys, focuses the destination choice, and updates selection when it changes.
export function handlePapelizSlidingChoiceKeyDown<SlidingChoiceValue extends string>({
  keyboardEvent,
  slidingChoices,
  currentSlidingChoiceIndex,
  chosenSlidingChoiceValue,
  onSlidingChoiceSelect,
  focusSlidingChoiceAtIndex,
}: {
  keyboardEvent: PapelizSlidingChoiceKeyDownEvent
  slidingChoices: ReadonlyArray<PapelizSlidingChoice<SlidingChoiceValue>>
  currentSlidingChoiceIndex: number
  chosenSlidingChoiceValue: SlidingChoiceValue
  onSlidingChoiceSelect: (slidingChoiceValue: SlidingChoiceValue) => void
  focusSlidingChoiceAtIndex: (slidingChoiceIndex: number) => void
}): boolean {
  if (keyboardEvent.altKey === true || keyboardEvent.ctrlKey === true || keyboardEvent.metaKey === true) return false
  const nextSlidingChoiceIndex = findPapelizSlidingChoiceIndexAfterKey(slidingChoices, currentSlidingChoiceIndex, keyboardEvent.key)
  if (nextSlidingChoiceIndex === null) return false
  const nextSlidingChoice = slidingChoices[nextSlidingChoiceIndex]
  if (nextSlidingChoice === undefined) return false
  keyboardEvent.preventDefault()
  focusSlidingChoiceAtIndex(nextSlidingChoiceIndex)
  if (nextSlidingChoice.slidingChoiceValue !== chosenSlidingChoiceValue) {
    onSlidingChoiceSelect(nextSlidingChoice.slidingChoiceValue)
  }
  return true
}

// Equal choices side by side on a gray track, with a pill under the chosen one. The pill
// slides to a new choice the way the MD Code | MD View switch does: its leading edge first, so it
// stretches and settles, and pressing another choice leans it that way. The motion lives in
// papeliz-webapp.css (.papeliz-sliding-choice-group).
export function PapelizSlidingChoiceGroup<SlidingChoiceValue extends string>({
  slidingChoiceGroupLabel,
  slidingChoiceGroupRole,
  slidingChoices,
  chosenSlidingChoiceValue,
  onSlidingChoiceSelect,
  slidingChoiceGroupClassName,
  slidingChoiceGroupTone = 'white-pill',
}: PapelizSlidingChoiceGroupProps<SlidingChoiceValue>) {
  const slidingChoiceButtonElementsByIndexRef = useRef<Map<number, HTMLButtonElement>>(new Map())
  const chosenSlidingChoiceIndex = Math.max(
    0,
    slidingChoices.findIndex((slidingChoice) => slidingChoice.slidingChoiceValue === chosenSlidingChoiceValue),
  )
  const tabStopSlidingChoiceIndex = findPapelizSlidingChoiceTabStopIndex(slidingChoices, chosenSlidingChoiceValue)
  // Which way the pill last moved, so its leading edge goes first.
  const [shownSlidingChoiceIndex, setShownSlidingChoiceIndex] = useState(chosenSlidingChoiceIndex)
  const [slidingChoiceMoveDirection, setSlidingChoiceMoveDirection] = useState<'forward' | 'backward'>('forward')
  if (shownSlidingChoiceIndex !== chosenSlidingChoiceIndex) {
    setSlidingChoiceMoveDirection(chosenSlidingChoiceIndex > shownSlidingChoiceIndex ? 'forward' : 'backward')
    setShownSlidingChoiceIndex(chosenSlidingChoiceIndex)
  }

  return (
    <div
      role={slidingChoiceGroupRole}
      aria-label={slidingChoiceGroupLabel}
      data-papeliz-sliding-choice-move={slidingChoiceMoveDirection}
      data-papeliz-sliding-choice-tone={slidingChoiceGroupTone}
      className={joinPapelizClassNames('papeliz-sliding-choice-group', slidingChoiceGroupClassName)}
      style={
        {
          '--papeliz-sliding-choice-count': slidingChoices.length,
          '--papeliz-chosen-sliding-choice-index': chosenSlidingChoiceIndex,
        } as CSSProperties
      }
    >
      <span aria-hidden="true" className="papeliz-sliding-choice-pill" />
      {/* Solid blue: the words again, in white, cut to the pill as it slides (papeliz-webapp.css). */}
      {slidingChoiceGroupTone === 'solid-blue' && (
        <span aria-hidden="true" className="papeliz-sliding-choice-pill-words-left-edge">
          <span className="papeliz-sliding-choice-pill-words-right-edge">
            {slidingChoices.map((slidingChoice) => (
              <span
                key={slidingChoice.slidingChoiceValue}
                data-papeliz-sliding-choice-chosen={slidingChoice.slidingChoiceValue === chosenSlidingChoiceValue}
                className={joinPapelizClassNames('papeliz-sliding-choice-pill-word', slidingChoice.slidingChoiceClassName)}
              >
                {slidingChoice.slidingChoiceContent}
              </span>
            ))}
          </span>
        </span>
      )}
      {slidingChoices.map((slidingChoice, slidingChoiceIndex) => {
        const isSlidingChoiceChosen = slidingChoice.slidingChoiceValue === chosenSlidingChoiceValue
        return (
          <button
            key={slidingChoice.slidingChoiceValue}
            ref={(choiceButtonElement) => {
              if (choiceButtonElement === null) slidingChoiceButtonElementsByIndexRef.current.delete(slidingChoiceIndex)
              else slidingChoiceButtonElementsByIndexRef.current.set(slidingChoiceIndex, choiceButtonElement)
            }}
            type="button"
            role={slidingChoiceGroupRole === 'radiogroup' ? 'radio' : 'tab'}
            aria-checked={slidingChoiceGroupRole === 'radiogroup' ? isSlidingChoiceChosen : undefined}
            aria-selected={slidingChoiceGroupRole === 'tablist' ? isSlidingChoiceChosen : undefined}
            tabIndex={slidingChoiceIndex === tabStopSlidingChoiceIndex ? 0 : -1}
            title={slidingChoice.slidingChoiceTitle}
            disabled={slidingChoice.isSlidingChoiceDisabled === true}
            data-papeliz-sliding-choice-chosen={isSlidingChoiceChosen}
            onClick={() => onSlidingChoiceSelect(slidingChoice.slidingChoiceValue)}
            onKeyDown={(keyboardEvent) => {
              handlePapelizSlidingChoiceKeyDown({
                keyboardEvent,
                slidingChoices,
                currentSlidingChoiceIndex: slidingChoiceIndex,
                chosenSlidingChoiceValue,
                onSlidingChoiceSelect,
                focusSlidingChoiceAtIndex: (targetSlidingChoiceIndex) => {
                  slidingChoiceButtonElementsByIndexRef.current.get(targetSlidingChoiceIndex)?.focus()
                },
              })
            }}
            className={joinPapelizClassNames('papeliz-sliding-choice disabled:cursor-not-allowed disabled:opacity-45', slidingChoice.slidingChoiceClassName)}
          >
            {slidingChoice.slidingChoiceContent}
          </button>
        )
      })}
    </div>
  )
}
