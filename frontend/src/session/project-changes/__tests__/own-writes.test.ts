import { describe, expect, it } from 'vitest'
import { bindDocument } from '../../documents/document-binding'
import { noteOwner, type SavedDocument } from '../../documents/document-owner'
import { createOwnWrites } from '../own-writes'

function document(): SavedDocument {
  const editor = { session: 1, closed: false } as SavedDocument['editor']
  const binding = bindDocument('p', 1, { id: 'p', revision: 'r1' })
  return {
    editor,
    binding,
    revision: 4,
    dirty: true,
    progress: '',
    failure: '',
  }
}

describe('confirmed writes of this tab', () => {
  it('lead from one revision to a later one without a gap', () => {
    const own = createOwnWrites()
    own.confirmed('p', 'r1', 'r2')
    own.confirmed('p', 'r2', 'r3')
    own.confirmed('p', 'r3', 'r4')
    expect(own.ledTo('p', 'r1', 'r4')).toBe(true)
    expect(own.ledTo('p', 'r2', 'r3')).toBe(true)
    expect(own.ledTo('p', 'r4', 'r4')).toBe(true)
    expect(own.ledTo('p', 'r4', 'r1')).toBe(false)
    expect(own.ledTo('q', 'r1', 'r4')).toBe(false)
  })

  it.each([1, 2, 3])('do not hide a foreign change at place %i', (place) => {
    const own = createOwnWrites()
    let at = 'r1'
    for (let i = 1; i <= 3; i++) {
      // Another tab stored something, which was opened here afterwards.
      if (i === place) at = 'foreign'
      own.confirmed('p', at, `own${i}`)
      at = `own${i}`
    }
    expect(own.ledTo('p', 'r1', 'own3')).toBe(false)
  })

  it('that created the project start no chain', () => {
    const own = createOwnWrites()
    own.confirmed('p', undefined, 'r1')
    expect(own.ledTo('p', 'r0', 'r1')).toBe(false)
  })

  it('stored exactly the confirmed content only if nothing differs', () => {
    const own = createOwnWrites()
    const a = document()
    const confirmed = noteOwner(a)
    own.confirmed('p', 'r1', 'r2', { ...confirmed, revision: 3 })
    expect(own.storedExactly('p', 'r1', 'r2', confirmed)).toBe(false)
    own.confirmed('p', 'r2', 'r3', noteOwner(a))
    expect(own.storedExactly('p', 'r1', 'r3', confirmed)).toBe(true)
    expect(own.storedExactly('p', 'r0', 'r3', confirmed)).toBe(false)
    a.revision++
    expect(own.storedExactly('p', 'r1', 'r3', confirmed)).toBe(false)
    a.revision--
    a.binding.open = false
    expect(own.storedExactly('p', 'r1', 'r3', confirmed)).toBe(false)
  })
})
