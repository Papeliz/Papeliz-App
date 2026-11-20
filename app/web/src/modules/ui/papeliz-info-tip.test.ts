import { describe, expect, it } from 'vitest'
import { describePapelizInfoTipForScreenReaders } from './papeliz-info-tip'

describe('what screen readers hear from an ⓘ tip', () => {
  it('ends the title and every line in a full stop, so a reader pauses between lines that have none', () => {
    expect(describePapelizInfoTipForScreenReaders('Sync Pro', ['250 GB storage', '100 synced vaults', 'Notes: 12 months of history'])).toBe(
      'Sync Pro. 250 GB storage. 100 synced vaults. Notes: 12 months of history.',
    )
  })

  it('adds no second stop to a line that already ends a sentence', () => {
    expect(describePapelizInfoTipForScreenReaders('Temporary', ['Kept in this browser only.', 'Gone if site data is cleared!'])).toBe(
      'Temporary. Kept in this browser only. Gone if site data is cleared!',
    )
  })

  it('reads the line alone when the words beside the icon already name it', () => {
    expect(describePapelizInfoTipForScreenReaders(undefined, ['To remove “Work”, confirm it’s you by signing in again. The sign-in page opens in a new tab.'])).toBe(
      'To remove “Work”, confirm it’s you by signing in again. The sign-in page opens in a new tab.',
    )
  })
})
