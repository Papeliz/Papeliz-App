import { describe, expect, it } from 'vitest'
import { papelizEraseActionButtonColorClassName, papelizMainActionButtonColorClassName, papelizOutlineButtonColorClassName } from './papeliz-buttons'

describe('a dialog’s two buttons', () => {
  const dialogButtonColorClassNames = [papelizOutlineButtonColorClassName, papelizMainActionButtonColorClassName, papelizEraseActionButtonColorClassName]

  it('wear one outline as a pair: a 1 px edge of their own color and the same soft shadow', () => {
    for (const dialogButtonColorClassName of dialogButtonColorClassNames) {
      expect(dialogButtonColorClassName.split(' ')).toContain('border')
      expect(dialogButtonColorClassName.split(' ')).toContain('shadow-[0_1px_2px_rgb(16_24_40/0.14)]')
    }
  })

  it('edge Cancel in the ink color at 35%, and the blue and red actions in their own color mixed 72% with black', () => {
    expect(papelizOutlineButtonColorClassName.split(' ')).toContain('border-papeliz-ink/35')
    expect(papelizMainActionButtonColorClassName.split(' ')).toContain('border-[color-mix(in_srgb,var(--color-papeliz-gradient-start)_72%,black)]')
    expect(papelizEraseActionButtonColorClassName.split(' ')).toContain('border-[color-mix(in_srgb,var(--color-papeliz-diff-removed-ink)_72%,black)]')
  })
})
