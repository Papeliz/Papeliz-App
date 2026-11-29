import { describe, expect, it } from 'vitest'
import { shouldRestorePapelizFlowchartCanvasFocus } from './papeliz-md-view-flowchart-drawing-editor'

describe('flowchart drawing editor history focus restoration', () => {
  it('returns focus to the drawing canvas after pointer clicks on Undo or Redo', () => {
    expect(
      shouldRestorePapelizFlowchartCanvasFocus({
        wasHistoryButtonClickedByPointer: true,
        isActivatedHistoryButtonNowDisabled: false,
        isActiveElementInsideEditor: true,
        isActiveElementTheDisabledHistoryButton: false,
      }),
    ).toBe(true)
  })

  it('keeps focus on a keyboard-activated Undo or Redo button while more steps remain', () => {
    expect(
      shouldRestorePapelizFlowchartCanvasFocus({
        wasHistoryButtonClickedByPointer: false,
        isActivatedHistoryButtonNowDisabled: false,
        isActiveElementInsideEditor: true,
        isActiveElementTheDisabledHistoryButton: false,
      }),
    ).toBe(false)
  })

  it('returns focus to the drawing canvas when keyboard Undo or Redo disables its button', () => {
    expect(
      shouldRestorePapelizFlowchartCanvasFocus({
        wasHistoryButtonClickedByPointer: false,
        isActivatedHistoryButtonNowDisabled: true,
        isActiveElementInsideEditor: false,
        isActiveElementTheDisabledHistoryButton: false,
      }),
    ).toBe(true)
    expect(
      shouldRestorePapelizFlowchartCanvasFocus({
        wasHistoryButtonClickedByPointer: false,
        isActivatedHistoryButtonNowDisabled: true,
        isActiveElementInsideEditor: true,
        isActiveElementTheDisabledHistoryButton: true,
      }),
    ).toBe(true)
  })

  it('leaves focus untouched when another control inside the editor already holds focus', () => {
    expect(
      shouldRestorePapelizFlowchartCanvasFocus({
        wasHistoryButtonClickedByPointer: false,
        isActivatedHistoryButtonNowDisabled: true,
        isActiveElementInsideEditor: true,
        isActiveElementTheDisabledHistoryButton: false,
      }),
    ).toBe(false)
  })
})
