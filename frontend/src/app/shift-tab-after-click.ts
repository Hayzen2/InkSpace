// WebKit on Linux starts Shift+Tab at the text that was clicked. The control before the
// text of a button is the button itself, so the focus would stay there. Focusing the
// button again makes the button the start.
export function keepShiftTabWorkingAfterClick() {
  // Weak, because a removed button can still hold a closed document.
  let clicked: WeakRef<HTMLButtonElement> | undefined

  document.addEventListener(
    'mousedown',
    ({ target }) => {
      const button = target instanceof Element && target.closest('button')
      clicked = button ? new WeakRef(button) : undefined
    },
    true,
  )
  document.addEventListener(
    'keydown',
    ({ key, shiftKey }) => {
      if (key !== 'Tab' || !shiftKey) return
      const button = clicked?.deref()
      clicked = undefined
      if (!button || button !== document.activeElement) return
      button.blur()
      button.focus({ preventScroll: true })
    },
    true,
  )
}
