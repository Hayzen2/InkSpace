// Which element has the focus decides what a key does. Text keeps every key, other
// controls keep Space and the arrows, and the rest belongs to the canvas.
export function keyTarget(
  target: EventTarget | null,
): 'canvas' | 'control' | 'text' {
  if (!(target instanceof Element) || target.matches('html,body,.viewport'))
    return 'canvas'
  const writes = target.closest(
    'textarea,[contenteditable],[role=combobox],[role=listbox]',
  )
  const chooses = target.closest(
    'input[type=range],input[type=checkbox],input[type=radio]',
  )
  return writes || (target.closest('input') && !chooses) ? 'text' : 'control'
}

// Whether the focused element does something of its own with Enter.
export const usesEnter = (target: EventTarget | null) =>
  target instanceof Element && !!target.closest('button,summary,a')
