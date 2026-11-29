import { describe, expect, it } from 'vitest'
import { placePapelizCutNameTooltip } from './papeliz-cut-name-tooltip'

// The tooltip of a name cut with "…": under its row, from where the name starts, kept inside the window.
describe('a cut name’s tooltip', () => {
  const windowSize = { windowWidth: 1280, windowHeight: 800 }
  const tooltipSize = { tooltipWidth: 300, tooltipHeight: 40 }

  it('sits under its row, its words lined up with the name', () => {
    expect(placePapelizCutNameTooltip({ cutNameLeft: 200, rowTop: 580, rowBottom: 616 }, tooltipSize, windowSize)).toEqual({ tooltipLeft: 190, tooltipTop: 620 })
  })

  it('goes above its row when there’s no room below', () => {
    expect(placePapelizCutNameTooltip({ cutNameLeft: 200, rowTop: 740, rowBottom: 776 }, tooltipSize, windowSize)).toEqual({ tooltipLeft: 190, tooltipTop: 696 })
  })

  it('stays inside the window at its right edge and its left edge', () => {
    expect(placePapelizCutNameTooltip({ cutNameLeft: 1100, rowTop: 100, rowBottom: 136 }, tooltipSize, windowSize).tooltipLeft).toBe(972)
    expect(placePapelizCutNameTooltip({ cutNameLeft: 4, rowTop: 100, rowBottom: 136 }, tooltipSize, windowSize).tooltipLeft).toBe(8)
  })
})
