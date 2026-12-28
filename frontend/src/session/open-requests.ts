// Tells a request's action whether it is still the latest one and the engine has
// not been closed.
export interface Current {
  (): boolean
  // The engine now shows this request's document, so the request can no longer be
  // cancelled.
  committed(): void
}

export type RequestOutcome =
  | { kind: 'opened' }
  // Stopped by its owner, replaced by a newer request, or declined.
  | { kind: 'cancelled' }
  // Not started, because another kind of action is running.
  | { kind: 'busy' }
  | { kind: 'failed'; error: unknown }

export interface OpenRequest {
  // Never rejects.
  readonly done: Promise<RequestOutcome>
  // Resolves when it ended, was cancelled or was replaced. Its work can still wait for
  // storage then.
  readonly left: Promise<void>
  // Stops this request and no other. Returns false when it is too late.
  cancel(): boolean
}

export interface OpenRequestHooks {
  engine(): { cancelPendingOpen(): void; disposed: boolean } | undefined
  // Open requests replace each other, but never interrupt another kind of action.
  busy(): boolean
  setBusy(on: boolean): void
  report(error: unknown): void
}

// The latest request wins. An older one stops at its next check, without changing
// the editor.
export function createOpenRequests(hooks: OpenRequestHooks) {
  let latest = 0
  let leaveLatest = () => {}
  let running = 0
  // The interface steps of a request whose document is already open.
  let finishing: Promise<unknown> | null = null
  const waiters: (() => void)[] = []

  function stopWork() {
    running = 0
    hooks.setBusy(false)
    for (const resolve of waiters.splice(0)) resolve()
  }

  function start(
    action: (current: Current) => Promise<unknown>,
    // For documents in memory: it runs beside other actions and is not shown as work.
    options: { switching?: boolean } = {},
  ): OpenRequest {
    if (hooks.busy() && !running && !options.switching)
      return {
        done: Promise.resolve({ kind: 'busy' }),
        left: Promise.resolve(),
        cancel: () => false,
      }
    const token = ++latest
    leaveLatest()
    const left = new Promise<void>((resolve) => (leaveLatest = resolve))
    // Whether requests, and not another action, are what the app is busy with.
    const isWork = !options.switching || !!running
    if (isWork) running = token
    let committed = false
    let finished = () => {}
    // Stop an older open before awaiting anything, so it cannot complete later,
    // even if this request fails.
    hooks.engine()?.cancelPendingOpen()
    if (isWork) hooks.setBusy(true)
    const alive = () => !hooks.engine()?.disposed
    const current = Object.assign(() => token === latest && alive(), {
      committed() {
        committed = true
        finishing = new Promise<void>((resolve) => (finished = resolve))
      },
    })
    async function perform(): Promise<RequestOutcome> {
      try {
        // Lets the interface catch up with a document that was just opened.
        if (finishing) await finishing
        if (current()) await action(current)
        return { kind: committed ? 'opened' : 'cancelled' }
      } catch (error) {
        if (committed) {
          // The document is open; only a later step failed.
          if (alive()) hooks.report(error)
          return { kind: 'opened' }
        }
        return current() ? { kind: 'failed', error } : { kind: 'cancelled' }
      } finally {
        if (committed) {
          finishing = null
          finished()
        }
        if (token === latest) {
          leaveLatest()
          if (isWork) stopWork()
        }
      }
    }
    return {
      done: perform(),
      left,
      cancel() {
        if (token !== latest || running !== token || committed) return false
        latest++
        leaveLatest()
        hooks.engine()?.cancelPendingOpen()
        stopWork()
        return true
      },
    }
  }

  return {
    start,
    // For callers without a place of their own to show a failure.
    async run(...request: Parameters<typeof start>): Promise<void> {
      const outcome = await start(...request).done
      if (outcome.kind === 'failed') hooks.report(outcome.error)
    },
    // Stops the latest request, if that is still possible.
    replace() {
      void start(async () => {}, { switching: true })
    },
    // Resolves when no document is being opened. Does not wait for a request that was
    // stopped, because storage may never answer it.
    async settled() {
      while (running)
        await new Promise<void>((resolve) => waiters.push(resolve))
    },
  }
}
