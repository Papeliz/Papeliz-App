import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import {
  findPapelizSlidingChoiceIndexAfterKey,
  findPapelizSlidingChoiceTabStopIndex,
  handlePapelizSlidingChoiceKeyDown,
  listEnabledPapelizSlidingChoiceIndexes,
  PapelizSlidingChoiceGroup,
  type PapelizSlidingChoice,
} from './papeliz-sliding-choice-group'

type TestSlidingMode = 'ask' | 'plan' | 'write' | 'imagine'

const assistantModeChoices: ReadonlyArray<PapelizSlidingChoice<TestSlidingMode>> = [
  { slidingChoiceValue: 'ask', slidingChoiceContent: 'Ask' },
  { slidingChoiceValue: 'plan', slidingChoiceContent: 'Plan' },
  { slidingChoiceValue: 'write', slidingChoiceContent: 'Write' },
  { slidingChoiceValue: 'imagine', slidingChoiceContent: 'Imagine' },
]

const choicesWithDisabledOptions: ReadonlyArray<PapelizSlidingChoice<TestSlidingMode>> = [
  { slidingChoiceValue: 'ask', slidingChoiceContent: 'Ask', isSlidingChoiceDisabled: true },
  { slidingChoiceValue: 'plan', slidingChoiceContent: 'Plan' },
  { slidingChoiceValue: 'write', slidingChoiceContent: 'Write', isSlidingChoiceDisabled: true },
  { slidingChoiceValue: 'imagine', slidingChoiceContent: 'Imagine' },
]

describe('roving tabIndex on the sliding choice group', () => {
  it('gives tabIndex 0 only to the chosen option and -1 to all other options in a radiogroup', () => {
    const renderedMarkup = renderToStaticMarkup(
      createElement(PapelizSlidingChoiceGroup<TestSlidingMode>, {
        slidingChoiceGroupLabel: 'Assistant mode',
        slidingChoiceGroupRole: 'radiogroup',
        slidingChoices: assistantModeChoices,
        chosenSlidingChoiceValue: 'write',
        onSlidingChoiceSelect: () => undefined,
      }),
    )
    const renderedButtons = [...renderedMarkup.matchAll(/<button[^>]*>([^<]+)<\/button>/g)]
    expect(renderedButtons).toHaveLength(4)
    expect(renderedButtons.map((match) => ({ label: match[1], tabIndex: /tabindex="(-?\d+)"/.exec(match[0])?.[1], ariaChecked: /aria-checked="(true|false)"/.exec(match[0])?.[1] }))).toEqual([
      { label: 'Ask', tabIndex: '-1', ariaChecked: 'false' },
      { label: 'Plan', tabIndex: '-1', ariaChecked: 'false' },
      { label: 'Write', tabIndex: '0', ariaChecked: 'true' },
      { label: 'Imagine', tabIndex: '-1', ariaChecked: 'false' },
    ])
  })

  it('gives tabIndex 0 to the first enabled option when the chosen option is disabled, and works for tablist too', () => {
    expect(findPapelizSlidingChoiceTabStopIndex(choicesWithDisabledOptions, 'ask')).toBe(1)
    expect(findPapelizSlidingChoiceTabStopIndex(choicesWithDisabledOptions, 'imagine')).toBe(3)
    expect(
      findPapelizSlidingChoiceTabStopIndex(
        assistantModeChoices.map((choice) => ({ ...choice, isSlidingChoiceDisabled: true })),
        'ask',
      ),
    ).toBe(-1)

    const renderedTablistMarkup = renderToStaticMarkup(
      createElement(PapelizSlidingChoiceGroup<TestSlidingMode>, {
        slidingChoiceGroupLabel: 'Panel tabs',
        slidingChoiceGroupRole: 'tablist',
        slidingChoices: choicesWithDisabledOptions,
        chosenSlidingChoiceValue: 'ask',
        onSlidingChoiceSelect: () => undefined,
      }),
    )
    const renderedTabButtons = [...renderedTablistMarkup.matchAll(/<button[^>]*>([^<]+)<\/button>/g)]
    expect(renderedTabButtons.map((match) => ({ label: match[1], tabIndex: /tabindex="(-?\d+)"/.exec(match[0])?.[1] }))).toEqual([
      { label: 'Ask', tabIndex: '-1' },
      { label: 'Plan', tabIndex: '0' },
      { label: 'Write', tabIndex: '-1' },
      { label: 'Imagine', tabIndex: '-1' },
    ])
  })
})

describe('keyboard navigation across sliding choices', () => {
  it('wraps ArrowRight, ArrowDown, ArrowLeft, ArrowUp, Home and End across enabled choices', () => {
    expect(findPapelizSlidingChoiceIndexAfterKey(assistantModeChoices, 0, 'ArrowRight')).toBe(1)
    expect(findPapelizSlidingChoiceIndexAfterKey(assistantModeChoices, 3, 'ArrowRight')).toBe(0)
    expect(findPapelizSlidingChoiceIndexAfterKey(assistantModeChoices, 2, 'ArrowDown')).toBe(3)
    expect(findPapelizSlidingChoiceIndexAfterKey(assistantModeChoices, 3, 'ArrowDown')).toBe(0)
    expect(findPapelizSlidingChoiceIndexAfterKey(assistantModeChoices, 2, 'ArrowLeft')).toBe(1)
    expect(findPapelizSlidingChoiceIndexAfterKey(assistantModeChoices, 0, 'ArrowLeft')).toBe(3)
    expect(findPapelizSlidingChoiceIndexAfterKey(assistantModeChoices, 1, 'ArrowUp')).toBe(0)
    expect(findPapelizSlidingChoiceIndexAfterKey(assistantModeChoices, 0, 'ArrowUp')).toBe(3)
    expect(findPapelizSlidingChoiceIndexAfterKey(assistantModeChoices, 2, 'Home')).toBe(0)
    expect(findPapelizSlidingChoiceIndexAfterKey(assistantModeChoices, 1, 'End')).toBe(3)
    expect(findPapelizSlidingChoiceIndexAfterKey(assistantModeChoices, 1, 'Tab')).toBeNull()
    expect(findPapelizSlidingChoiceIndexAfterKey(assistantModeChoices, 1, 'Enter')).toBeNull()
  })

  it('skips disabled options in every direction and for Home and End', () => {
    expect(listEnabledPapelizSlidingChoiceIndexes(choicesWithDisabledOptions)).toEqual([1, 3])
    expect(findPapelizSlidingChoiceIndexAfterKey(choicesWithDisabledOptions, 1, 'ArrowRight')).toBe(3)
    expect(findPapelizSlidingChoiceIndexAfterKey(choicesWithDisabledOptions, 3, 'ArrowRight')).toBe(1)
    expect(findPapelizSlidingChoiceIndexAfterKey(choicesWithDisabledOptions, 1, 'ArrowDown')).toBe(3)
    expect(findPapelizSlidingChoiceIndexAfterKey(choicesWithDisabledOptions, 3, 'ArrowLeft')).toBe(1)
    expect(findPapelizSlidingChoiceIndexAfterKey(choicesWithDisabledOptions, 1, 'ArrowLeft')).toBe(3)
    expect(findPapelizSlidingChoiceIndexAfterKey(choicesWithDisabledOptions, 1, 'ArrowUp')).toBe(3)
    expect(findPapelizSlidingChoiceIndexAfterKey(choicesWithDisabledOptions, 3, 'Home')).toBe(1)
    expect(findPapelizSlidingChoiceIndexAfterKey(choicesWithDisabledOptions, 1, 'End')).toBe(3)
    expect(
      findPapelizSlidingChoiceIndexAfterKey(
        assistantModeChoices.map((choice) => ({ ...choice, isSlidingChoiceDisabled: true })),
        0,
        'ArrowRight',
      ),
    ).toBeNull()
  })

  it('prevents default, focuses the destination option, and selects it on handled keys while leaving unmodified non-navigation or modified keys alone', () => {
    const onSlidingChoiceSelect = vi.fn()
    const focusSlidingChoiceAtIndex = vi.fn()
    const arrowRightPreventDefault = vi.fn()
    const wasArrowRightHandled = handlePapelizSlidingChoiceKeyDown({
      keyboardEvent: { key: 'ArrowRight', preventDefault: arrowRightPreventDefault },
      slidingChoices: choicesWithDisabledOptions,
      currentSlidingChoiceIndex: 1,
      chosenSlidingChoiceValue: 'plan',
      onSlidingChoiceSelect,
      focusSlidingChoiceAtIndex,
    })
    expect(wasArrowRightHandled).toBe(true)
    expect(arrowRightPreventDefault).toHaveBeenCalledOnce()
    expect(focusSlidingChoiceAtIndex).toHaveBeenCalledWith(3)
    expect(onSlidingChoiceSelect).toHaveBeenCalledWith('imagine')

    onSlidingChoiceSelect.mockClear()
    focusSlidingChoiceAtIndex.mockClear()
    const homePreventDefault = vi.fn()
    const wasHomeHandled = handlePapelizSlidingChoiceKeyDown({
      keyboardEvent: { key: 'Home', preventDefault: homePreventDefault },
      slidingChoices: choicesWithDisabledOptions,
      currentSlidingChoiceIndex: 3,
      chosenSlidingChoiceValue: 'imagine',
      onSlidingChoiceSelect,
      focusSlidingChoiceAtIndex,
    })
    expect(wasHomeHandled).toBe(true)
    expect(homePreventDefault).toHaveBeenCalledOnce()
    expect(focusSlidingChoiceAtIndex).toHaveBeenCalledWith(1)
    expect(onSlidingChoiceSelect).toHaveBeenCalledWith('plan')

    // Pressing Home when already on the first enabled option focuses it without firing a redundant change.
    onSlidingChoiceSelect.mockClear()
    focusSlidingChoiceAtIndex.mockClear()
    const redundantHomePreventDefault = vi.fn()
    expect(
      handlePapelizSlidingChoiceKeyDown({
        keyboardEvent: { key: 'Home', preventDefault: redundantHomePreventDefault },
        slidingChoices: choicesWithDisabledOptions,
        currentSlidingChoiceIndex: 1,
        chosenSlidingChoiceValue: 'plan',
        onSlidingChoiceSelect,
        focusSlidingChoiceAtIndex,
      }),
    ).toBe(true)
    expect(redundantHomePreventDefault).toHaveBeenCalledOnce()
    expect(focusSlidingChoiceAtIndex).toHaveBeenCalledWith(1)
    expect(onSlidingChoiceSelect).not.toHaveBeenCalled()

    // Tab and modified arrow keys (such as Alt+ArrowLeft) are never intercepted.
    const tabPreventDefault = vi.fn()
    expect(
      handlePapelizSlidingChoiceKeyDown({
        keyboardEvent: { key: 'Tab', preventDefault: tabPreventDefault },
        slidingChoices: assistantModeChoices,
        currentSlidingChoiceIndex: 0,
        chosenSlidingChoiceValue: 'ask',
        onSlidingChoiceSelect,
        focusSlidingChoiceAtIndex,
      }),
    ).toBe(false)
    expect(tabPreventDefault).not.toHaveBeenCalled()

    const altArrowPreventDefault = vi.fn()
    expect(
      handlePapelizSlidingChoiceKeyDown({
        keyboardEvent: { key: 'ArrowLeft', altKey: true, preventDefault: altArrowPreventDefault },
        slidingChoices: assistantModeChoices,
        currentSlidingChoiceIndex: 1,
        chosenSlidingChoiceValue: 'plan',
        onSlidingChoiceSelect,
        focusSlidingChoiceAtIndex,
      }),
    ).toBe(false)
    expect(altArrowPreventDefault).not.toHaveBeenCalled()
  })
})
