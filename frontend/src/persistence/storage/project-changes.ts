// Tells the other tabs of this browser which project changed. A message is only a
// reason to look: it can be late, doubled or lost, so it holds nothing but the id.
const CHANNEL = 'inkspace-projects'

const channel =
  typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(CHANNEL)

// Call it once the transaction is complete, or the others would read the old state.
export function announceChange(id: string) {
  channel?.postMessage(id)
}

export function onChangeElsewhere(listener: (id: string) => void) {
  channel?.addEventListener('message', ({ data }) => {
    if (typeof data === 'string') listener(data)
  })
}
