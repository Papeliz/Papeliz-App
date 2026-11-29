import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { papelizEraseActionButtonColorClassName } from './papeliz-buttons'
import { handlePapelizConfirmDialogKeyDown, PapelizConfirmDialog } from './papeliz-confirm-dialog'

// The app's confirm window as markup: without the red second button asked for, it is exactly as it has always been (one
// action and Cancel, or a quiet outlined second action); with it asked for, the second action wears the erase red.

// The window reads what had focus as it opens; with nothing focused, it gives focus back to nothing in particular.
beforeEach(() => {
  vi.stubGlobal('HTMLElement', class {})
  vi.stubGlobal('document', { activeElement: null, body: null })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

function renderConfirmDialog(confirmDialogSecondaryAction?: Parameters<typeof PapelizConfirmDialog>[0]['confirmDialogSecondaryAction']): string {
  return renderToStaticMarkup(
    createElement(PapelizConfirmDialog, {
      confirmDialogTitle: 'Close “Garden”?',
      confirmDialogBody: createElement('p', null, 'Your notes are saved.'),
      confirmButtonLabel: 'Close Vault',
      confirmDialogSecondaryAction,
      onConfirm: () => undefined,
      onCancel: () => undefined,
    }),
  )
}

describe('the confirm window', () => {
  it('is unchanged with one action and Cancel', () => {
    expect(renderConfirmDialog()).toMatchInlineSnapshot(`"<dialog aria-labelledby="papeliz-confirm-dialog-title" class="papeliz-dialog-enter m-auto w-[min(440px,calc(100vw-32px))] rounded-3xl border border-papeliz-line bg-papeliz-surface p-0 text-papeliz-ink shadow-papeliz-pop backdrop:bg-papeliz-backdrop"><div class="p-6"><h2 id="papeliz-confirm-dialog-title" class="text-lg font-semibold">Close “Garden”?</h2><div class="mt-2 text-[15px] text-papeliz-ink-muted"><p>Your notes are saved.</p></div><div class="mt-6 flex items-center justify-between gap-2"><button type="button" class="inline-flex flex-none items-center justify-center rounded-full font-medium whitespace-nowrap transition-[background-color,filter,transform] duration-150 ease-out active:scale-[.99] disabled:opacity-50 border border-papeliz-ink/35 bg-papeliz-surface text-papeliz-ink shadow-[0_1px_2px_rgb(16_24_40/0.14)] enabled:hover:border-papeliz-blue-line enabled:hover:bg-papeliz-blue-soft enabled:hover:text-papeliz-blue h-9 px-4 text-sm gap-[7px] min-w-28">Cancel</button><span class="flex flex-wrap items-center justify-end gap-2"><button type="button" class="inline-flex flex-none items-center justify-center rounded-full font-medium whitespace-nowrap transition-[background-color,filter,transform] duration-150 ease-out active:scale-[.99] disabled:opacity-50 border border-[color-mix(in_srgb,var(--color-papeliz-gradient-start)_72%,black)] bg-papeliz-gradient-start text-white shadow-[0_1px_2px_rgb(16_24_40/0.14)] enabled:hover:brightness-110 h-9 px-4 text-sm gap-[7px] min-w-28">Close Vault</button></span></div></div></dialog>"`)
  })

  it('draws the second action in the erase red, as wide as the main one, when asked for', () => {
    const redSecondActionMarkup = renderConfirmDialog({ secondaryActionLabel: 'Close Anyway', isSecondaryActionDangerous: true, onSecondaryActionSelect: () => undefined })
    const closeAnywayButtonMarkup = /<button[^>]*>Close Anyway<\/button>/.exec(redSecondActionMarkup)![0]
    expect(closeAnywayButtonMarkup).toContain(papelizEraseActionButtonColorClassName)
    expect(closeAnywayButtonMarkup).toContain('min-w-28')
    expect(closeAnywayButtonMarkup).not.toContain('border-papeliz-line-strong')
  })

  it('is unchanged with a quiet second action, when red isn’t asked for', () => {
    expect(renderConfirmDialog({ secondaryActionLabel: 'Download Backup', onSecondaryActionSelect: () => undefined })).toMatchInlineSnapshot(`"<dialog aria-labelledby="papeliz-confirm-dialog-title" class="papeliz-dialog-enter m-auto w-[min(440px,calc(100vw-32px))] rounded-3xl border border-papeliz-line bg-papeliz-surface p-0 text-papeliz-ink shadow-papeliz-pop backdrop:bg-papeliz-backdrop"><div class="p-6"><h2 id="papeliz-confirm-dialog-title" class="text-lg font-semibold">Close “Garden”?</h2><div class="mt-2 text-[15px] text-papeliz-ink-muted"><p>Your notes are saved.</p></div><div class="mt-6 flex items-center justify-between gap-2"><button type="button" class="inline-flex flex-none items-center justify-center rounded-full font-medium whitespace-nowrap transition-[background-color,filter,transform] duration-150 ease-out active:scale-[.99] disabled:opacity-50 border border-papeliz-ink/35 bg-papeliz-surface text-papeliz-ink shadow-[0_1px_2px_rgb(16_24_40/0.14)] enabled:hover:border-papeliz-blue-line enabled:hover:bg-papeliz-blue-soft enabled:hover:text-papeliz-blue h-9 px-4 text-sm gap-[7px] min-w-28">Cancel</button><span class="flex flex-wrap items-center justify-end gap-2"><button type="button" class="inline-flex flex-none items-center justify-center rounded-full font-medium whitespace-nowrap transition-[background-color,filter,transform] duration-150 ease-out active:scale-[.99] disabled:opacity-50 border border-papeliz-line-strong text-papeliz-ink hover:bg-papeliz-hover h-9 px-4 text-sm gap-[7px]">Download Backup</button><button type="button" class="inline-flex flex-none items-center justify-center rounded-full font-medium whitespace-nowrap transition-[background-color,filter,transform] duration-150 ease-out active:scale-[.99] disabled:opacity-50 border border-[color-mix(in_srgb,var(--color-papeliz-gradient-start)_72%,black)] bg-papeliz-gradient-start text-white shadow-[0_1px_2px_rgb(16_24_40/0.14)] enabled:hover:brightness-110 h-9 px-4 text-sm gap-[7px] min-w-28">Close Vault</button></span></div></div></dialog>"`)
  })

  it('prevents default and stops propagation on Escape so an underlying panel stays open and onCancel runs once', () => {
    const onConfirmDialogCancel = vi.fn()
    const onUnderlyingPanelClose = vi.fn()
    let isDefaultPrevented = false
    let isPropagationStopped = false
    const escapeKeyEvent = {
      key: 'Escape',
      get defaultPrevented() {
        return isDefaultPrevented
      },
      preventDefault: vi.fn(() => {
        isDefaultPrevented = true
      }),
      stopPropagation: vi.fn(() => {
        isPropagationStopped = true
      }),
    }

    // Simulates a window- or document-level Escape listener on an underlying panel such as Settings.
    const underlyingPanelEscapeListener = (keyboardEvent: { key: string; defaultPrevented: boolean }) => {
      if (keyboardEvent.key === 'Escape' && !keyboardEvent.defaultPrevented) onUnderlyingPanelClose()
    }

    handlePapelizConfirmDialogKeyDown(escapeKeyEvent, onConfirmDialogCancel)
    underlyingPanelEscapeListener(escapeKeyEvent)

    expect(escapeKeyEvent.preventDefault).toHaveBeenCalledOnce()
    expect(escapeKeyEvent.stopPropagation).toHaveBeenCalledOnce()
    expect(isDefaultPrevented).toBe(true)
    expect(isPropagationStopped).toBe(true)
    expect(onConfirmDialogCancel).toHaveBeenCalledOnce()
    expect(onUnderlyingPanelClose).not.toHaveBeenCalled()
  })

  it('ignores non-Escape keys, already-handled Escape events, and IME composition Escape events', () => {
    const onConfirmDialogCancel = vi.fn()
    const createKeyEvent = (overrides: Partial<{ key: string; defaultPrevented: boolean; isComposing: boolean; nativeEvent: { isComposing: boolean } }>) => ({
      key: 'Escape',
      defaultPrevented: false,
      isComposing: false,
      preventDefault: vi.fn(),
      stopPropagation: vi.fn(),
      ...overrides,
    })

    for (const ignoredEvent of [
      createKeyEvent({ key: 'Enter' }),
      createKeyEvent({ key: 'Tab' }),
      createKeyEvent({ key: 'Escape', defaultPrevented: true }),
      createKeyEvent({ key: 'Escape', isComposing: true }),
      createKeyEvent({ key: 'Escape', nativeEvent: { isComposing: true } }),
    ]) {
      handlePapelizConfirmDialogKeyDown(ignoredEvent, onConfirmDialogCancel)
      expect(ignoredEvent.preventDefault).not.toHaveBeenCalled()
      expect(ignoredEvent.stopPropagation).not.toHaveBeenCalled()
    }
    expect(onConfirmDialogCancel).not.toHaveBeenCalled()
  })
})
