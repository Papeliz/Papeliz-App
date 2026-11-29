import { describe, expect, it } from 'vitest'
import { placePapelizGroupTooltip } from './papeliz-hover-tooltip'

// A group's tooltip keeps the place it had inside its group, now that it's drawn at the page's end.
describe('a group’s tooltip', () => {
  const tooltipGroupRect = { left: 960, right: 992, bottom: 190, width: 32 }

  it('sits under its group with their right edges lined up, at its own width', () => {
    expect(placePapelizGroupTooltip(tooltipGroupRect, 'under-right-edge', 6, 220)).toEqual({ tooltipLeftPx: 772, tooltipTopPx: 196, tooltipWidthPx: 220 })
  })

  it('sits under its group across the group’s full width', () => {
    expect(placePapelizGroupTooltip({ left: 278, right: 444, bottom: 525, width: 166 }, 'under-full-width', 4, undefined)).toEqual({
      tooltipLeftPx: 278,
      tooltipTopPx: 529,
      tooltipWidthPx: 166,
    })
  })
})
