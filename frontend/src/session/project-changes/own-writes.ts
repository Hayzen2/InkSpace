import { sameContent, type Owner } from '../documents/document-owner'

// Enough for a long session with one project. Without the oldest ones, a change is
// refused that would have been allowed, never the other way round.
const KEPT_PER_PROJECT = 500

interface OwnWrite {
  from: string
  to: string
  // The session and content that were stored. Only numbers, so nothing keeps a closed
  // document in memory.
  session?: number
  content?: number
}

// Remembers which revision each confirmed write of this tab replaced. So a change can
// tell that only this tab touched the project since the user looked at it.
export function createOwnWrites() {
  const writes = new Map<string, OwnWrite[]>()

  // The writes that lead from one revision to the other without a gap.
  function between(id: string, from: string, to: string): OwnWrite[] | null {
    const own = writes.get(id) ?? []
    let at = to
    const chain: OwnWrite[] = []
    for (let i = own.length - 1; i >= 0 && at !== from; i--) {
      if (own[i].to !== at) continue
      chain.unshift(own[i])
      at = own[i].from
    }
    return at === from ? chain : null
  }

  return {
    confirmed(id: string, from: string | undefined, to: string, owner?: Owner) {
      if (from === undefined) return
      const own = [
        ...(writes.get(id) ?? []),
        {
          from,
          to,
          session: owner?.session,
          content: owner?.revision,
        },
      ]
      writes.set(id, own.slice(-KEPT_PER_PROJECT))
    },

    ledTo: (id: string, from: string, to: string) => !!between(id, from, to),

    // Whether the last of these writes also stored exactly the content that `owner`
    // describes, and the document still has it.
    storedExactly(id: string, from: string, to: string, owner: Owner) {
      const last = between(id, from, to)?.at(-1)
      return (
        last?.session === owner.session &&
        last.content === owner.revision &&
        owner.binding.projectId === id &&
        sameContent(owner)
      )
    },
  }
}
export type OwnWrites = ReturnType<typeof createOwnWrites>

export const ownWrites = createOwnWrites()
