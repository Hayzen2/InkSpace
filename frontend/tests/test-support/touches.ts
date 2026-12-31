import type { Page } from '@playwright/test'
import { middleOf } from './canvas-view'
import { canvas } from './studio-actions'

export type Touch = [
  type: 'down' | 'move' | 'up' | 'cancel' | 'lost',
  id: number,
  x: number,
  y: number,
]
// Sends touches, relative to the middle of the viewport.
export async function touch(
  p: Page,
  events: Touch[],
  pointerType: 'touch' | 'pen' = 'touch',
  target = canvas(p),
) {
  const middle = await middleOf(p)
  await target.evaluate(
    (c, { events, middle, pointerType }) => {
      for (const [type, pointerId, x, y] of events) {
        const lost = type === 'lost'
        // The viewport captures pointers, so only it can lose them.
        const target = lost ? c.closest('.viewport')! : c
        target.dispatchEvent(
          new PointerEvent(lost ? 'lostpointercapture' : `pointer${type}`, {
            bubbles: true,
            pointerId,
            pointerType,
            button: 0,
            pressure: 0.5,
            clientX: middle.x + x,
            clientY: middle.y + y,
          }),
        )
      }
    },
    { events, middle, pointerType },
  )
}
