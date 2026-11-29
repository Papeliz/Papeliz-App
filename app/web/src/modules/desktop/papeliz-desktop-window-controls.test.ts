import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { pressPapelizDesktopWindowBar } from './papeliz-desktop-window-controls'

// The tests run without a page: an element on the bar is a stand-in that says whether it sits inside
// something that keeps its own presses (a button, the note view switch).
class TestBarElement {
  constructor(readonly isInsideInteractiveElement: boolean) {}

  closest(): TestBarElement | null {
    return this.isInsideInteractiveElement ? this : null
  }
}

const testBarPressClientX = 400
const testBarPressClientY = 20

function createTestBarPress(barPressButton: number, barPressDetail: number, isInsideInteractiveElement: boolean) {
  const testBarPress = {
    button: barPressButton,
    detail: barPressDetail,
    target: new TestBarElement(isInsideInteractiveElement) as unknown as EventTarget,
    clientX: testBarPressClientX,
    clientY: testBarPressClientY,
    isDefaultPrevented: false,
    preventDefault: () => {
      testBarPress.isDefaultPrevented = true
    },
  }
  return testBarPress
}

describe('a press on the blue bar in Papeliz for Windows', () => {
  const desktopWindowCalls: string[] = []
  const testDesktopWindow = {
    startDesktopWindowDragging: async () => {
      desktopWindowCalls.push('drag')
    },
    toggleDesktopWindowMaximized: async () => {
      desktopWindowCalls.push('maximize or restore')
    },
  }
  // Stands in for the page's window, where the rest of a held press arrives.
  let testHeldBarPressEventTarget = new EventTarget()

  function moveTestPointerBy(pointerTravelX: number, pointerTravelY: number, heldMouseButtons = 1) {
    testHeldBarPressEventTarget.dispatchEvent(
      Object.assign(new Event('mousemove'), {
        clientX: testBarPressClientX + pointerTravelX,
        clientY: testBarPressClientY + pointerTravelY,
        buttons: heldMouseButtons,
      }),
    )
  }

  function releaseTestMouseButton(releasedMouseButton = 0) {
    testHeldBarPressEventTarget.dispatchEvent(Object.assign(new Event('mouseup'), { button: releasedMouseButton }))
  }

  function pressTestBar(barPressButton: number, barPressDetail: number, isInsideInteractiveElement = false) {
    const testBarPress = createTestBarPress(barPressButton, barPressDetail, isInsideInteractiveElement)
    pressPapelizDesktopWindowBar(testBarPress, testDesktopWindow, testHeldBarPressEventTarget)
    return testBarPress
  }

  beforeEach(() => {
    vi.stubGlobal('Element', TestBarElement)
    testHeldBarPressEventTarget = new EventTarget()
  })

  afterEach(() => {
    // Ends any press a test left held, so the next test starts clean.
    releaseTestMouseButton()
    vi.unstubAllGlobals()
    desktopWindowCalls.length = 0
  })

  it('leaves the window alone on a click that doesn’t move', () => {
    const barPress = pressTestBar(0, 1)
    releaseTestMouseButton()
    moveTestPointerBy(40, 0)
    expect(desktopWindowCalls).toEqual([])
    expect(barPress.isDefaultPrevented).toBe(true)
  })

  it('leaves the window alone while a held press stays within a couple of pixels', () => {
    pressTestBar(0, 1)
    moveTestPointerBy(2, 0)
    moveTestPointerBy(-2, 2)
    moveTestPointerBy(0, -2)
    releaseTestMouseButton()
    expect(desktopWindowCalls).toEqual([])
  })

  it('moves the window once a held press travels past the drag distance, along either axis', () => {
    pressTestBar(0, 1)
    moveTestPointerBy(1, 0)
    moveTestPointerBy(3, 0)
    moveTestPointerBy(30, 10)
    expect(desktopWindowCalls).toEqual(['drag'])
    releaseTestMouseButton()

    pressTestBar(0, 1)
    moveTestPointerBy(0, -3)
    expect(desktopWindowCalls).toEqual(['drag', 'drag'])
  })

  it('maximizes or restores the window on a double-click, without moving it', () => {
    pressTestBar(0, 1)
    releaseTestMouseButton()
    const secondBarPress = pressTestBar(0, 2)
    moveTestPointerBy(30, 0)
    releaseTestMouseButton()
    expect(desktopWindowCalls).toEqual(['maximize or restore'])
    expect(secondBarPress.isDefaultPrevented).toBe(true)
  })

  it('forgets a held press once its button is up, even when the page didn’t hear the release', () => {
    pressTestBar(0, 1)
    moveTestPointerBy(1, 0, 0)
    moveTestPointerBy(30, 0)
    expect(desktopWindowCalls).toEqual([])
  })

  it('forgets a held press when the window loses focus', () => {
    pressTestBar(0, 1)
    testHeldBarPressEventTarget.dispatchEvent(new Event('blur'))
    moveTestPointerBy(30, 0)
    expect(desktopWindowCalls).toEqual([])
  })

  it('keeps watching a held press when another mouse button comes up', () => {
    pressTestBar(0, 1)
    releaseTestMouseButton(2)
    moveTestPointerBy(30, 0)
    expect(desktopWindowCalls).toEqual(['drag'])
  })

  it('watches only the newest press', () => {
    pressTestBar(0, 1)
    // The first press's release never reached the page, then a second press started elsewhere on the bar.
    pressTestBar(0, 1)
    moveTestPointerBy(30, 0)
    expect(desktopWindowCalls).toEqual(['drag'])
  })

  it('leaves presses on the bar’s buttons and switch, and other mouse buttons, to themselves', () => {
    const buttonPress = pressTestBar(0, 1, true)
    moveTestPointerBy(30, 0)
    pressTestBar(0, 2, true)
    const rightButtonPress = pressTestBar(2, 1)
    moveTestPointerBy(30, 0, 2)
    pressTestBar(1, 1)
    moveTestPointerBy(30, 0, 4)
    expect(desktopWindowCalls).toEqual([])
    expect(buttonPress.isDefaultPrevented).toBe(false)
    expect(rightButtonPress.isDefaultPrevented).toBe(false)
  })
})
