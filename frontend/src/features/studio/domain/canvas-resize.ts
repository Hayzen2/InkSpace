import type { Rect, Size } from '../../../editor/geometry'

// Which part of the artwork stays in place, for each direction: start, centre or end.
export type Anchor = { x: 0 | 1 | 2; y: 0 | 1 | 2 }

// How far the artwork moves in one direction. Rounding towards 0 makes growing and
// shrinking by the same odd number cancel out.
function offset(before: number, after: number, anchor: 0 | 1 | 2) {
  const added = after - before
  return [0, Math.trunc(added / 2), added][anchor]
}

// The new canvas in pixels of the present one.
export function anchoredBounds(canvas: Size, next: Size, anchor: Anchor): Rect {
  return {
    x: 0 - offset(canvas.width, next.width, anchor.x),
    y: 0 - offset(canvas.height, next.height, anchor.y),
    width: next.width,
    height: next.height,
  }
}

// The size with the ratio of `ratio` and one given side. Always calculated from the same
// ratio and never from an earlier result, so rounding does not add up.
export function lockedSize(
  ratio: Size,
  given: 'width' | 'height',
  value: number,
): Size {
  const other = (from: number, to: number) =>
    Math.max(1, Math.round((value * to) / from))
  return given === 'width'
    ? { width: value, height: other(ratio.width, ratio.height) }
    : { width: other(ratio.height, ratio.width), height: value }
}

// Pixels that each side gains, or loses if negative.
export function sideChanges(canvas: Size, bounds: Rect) {
  return {
    left: 0 - bounds.x,
    top: 0 - bounds.y,
    right: bounds.x + bounds.width - canvas.width,
    bottom: bounds.y + bounds.height - canvas.height,
  }
}

export type SideChanges = ReturnType<typeof sideChanges>

function amounts(
  { left, top, right, bottom }: SideChanges,
  direction: 1 | -1,
): string {
  const parts: string[] = []
  const say = (first: number, second: number, names: readonly string[]) => {
    const [a, b] = [first * direction, second * direction]
    if (a > 0 && a === b) parts.push(`${a} px ${names[2]}`)
    else {
      if (a > 0) parts.push(`${a} px ${names[0]}`)
      if (b > 0) parts.push(`${b} px ${names[1]}`)
    }
  }
  say(left, right, ['on the left', 'on the right', 'left and right'])
  say(top, bottom, ['above', 'below', 'above and below'])
  return parts.join(', ')
}

export const UNDO_ENDS =
  'Undo brings them back for 12 steps, until you delete or merge a layer or close the document.'

// What the change does to the edges of the canvas, in words.
export function changeText(changes: SideChanges): string {
  const added = amounts(changes, 1)
  const removed = amounts(changes, -1)
  const sentences = [
    added && `Adds ${added}.`,
    removed && `Removes ${removed}. ${UNDO_ENDS}`,
  ]
  return sentences.filter(Boolean).join(' ') || 'The size stays as it is.'
}
