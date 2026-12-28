// Counts and holds what the library does inside the page, so tests need no timers.
import type { Page } from '@playwright/test'

export interface Work {
  // Whole lists of entries, single entries and project files that were read.
  lists: number
  entries: number
  files: number
  // Read-write transactions.
  writes: number
  // Stored projects that were unpacked, and projects that were packed.
  unpacked: number
  packed: number
  // Pictures that were made of a canvas.
  pictures: number
}

// Counts from the next start of the page.
export function countWork(p: Page) {
  return p.addInitScript(() => {
    const work = {
      lists: 0,
      entries: 0,
      files: 0,
      writes: 0,
      unpacked: 0,
      packed: 0,
      pictures: 0,
    }
    Object.assign(window, { work })
    const store = IDBObjectStore.prototype
    for (const name of ['get', 'getAll', 'openCursor'] as const) {
      const original = store[name] as (...args: unknown[]) => IDBRequest
      Object.assign(store, {
        [name](this: IDBObjectStore, ...args: unknown[]) {
          // Reads inside a change belong to that change.
          if (this.transaction.mode === 'readonly') {
            if (this.name === 'files') work.files++
            if (this.name === 'entries')
              work[name === 'get' ? 'entries' : 'lists']++
          }
          return original.apply(this, args)
        },
      })
    }
    const transaction = IDBDatabase.prototype.transaction
    IDBDatabase.prototype.transaction = function (stores, mode, options) {
      if (mode === 'readwrite') work.writes++
      return transaction.call(this, stores, mode, options)
    }
    const seen = new WeakSet<Blob>()
    const slice = Blob.prototype.slice
    Blob.prototype.slice = function (...args) {
      if (this.type === 'application/zip' && !seen.has(this)) {
        seen.add(this)
        work.unpacked++
      }
      return slice.apply(this, args)
    }
    const { Worker } = window
    window.Worker = class extends Worker {
      constructor(...args: ConstructorParameters<typeof Worker>) {
        super(...args)
        work.packed++
      }
    }
    const { toDataURL } = HTMLCanvasElement.prototype
    HTMLCanvasElement.prototype.toDataURL = function (...args) {
      work.pictures++
      return toDataURL.apply(this, args)
    }
  })
}
// Lets everything run that the page planned for its next frames.
export const nextFrames = (p: Page) =>
  p.evaluate(async () => {
    for (let i = 0; i < 3; i++)
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => setTimeout(resolve)),
      )
  })

// Follows the timers of the page from its next start.
export async function watchTimers(p: Page) {
  await p.addInitScript(() => {
    const planned = new Map<number, number>()
    Object.assign(window, { planned })
    const { setTimeout, clearTimeout } = window
    window.setTimeout = ((work: () => void, ms = 0) => {
      const timer = setTimeout(() => {
        planned.delete(timer)
        work()
      }, ms)
      planned.set(timer, ms)
      return timer
    }) as typeof window.setTimeout
    window.clearTimeout = (timer) => {
      planned.delete(timer as number)
      clearTimeout(timer)
    }
  })
  type Watched = { planned: Map<number, number> }
  return {
    // The delays of the timers that have not run yet.
    planned: () =>
      p.evaluate(() => [...(window as unknown as Watched).planned.values()]),
    // Resolves when no timer is left that would start something by itself.
    ended: () =>
      p.waitForFunction(() => !(window as unknown as Watched).planned.size),
  }
}
const readWork = (p: Page) =>
  p.evaluate(() => ({ ...(window as unknown as { work: Work }).work }))
export const work = readWork

// The work an action causes. `done` waits until its result is visible.
export async function workOf(p: Page, act: () => Promise<unknown>) {
  const before = await readWork(p)
  await act()
  const after = await readWork(p)
  return Object.fromEntries(
    Object.entries(after)
      .map(([name, count]) => [name, count - before[name as keyof Work]])
      .filter(([, count]) => count),
  ) as Partial<Work>
}

// Holds the answer to the next read of one kind, with the state it has read. Other
// requests go on, also changes of the same project.
export async function holdNextRead(
  p: Page,
  store: 'entries' | 'files' | 'projects',
  method: 'get' | 'getAll' = 'get',
) {
  await p.evaluate(
    ({ store, method }) => {
      const held = {
        asked: false,
        released: false,
        answered: false,
        release: () => {},
      }
      Object.assign(window, { heldRead: held })
      const { prototype } = IDBObjectStore
      const { get } = prototype
      const original = prototype[method] as (...args: unknown[]) => IDBRequest
      Object.assign(prototype, {
        [method](this: IDBObjectStore, ...args: unknown[]) {
          const request = original.apply(this, args)
          if (this.name !== store || this.transaction.mode !== 'readonly')
            return request
          Object.assign(prototype, { [method]: original })
          let listener: ((event: unknown) => void) | null = null
          Object.defineProperty(request, 'onsuccess', {
            set: (given) => (listener = given),
          })
          // Other reads may follow in a transaction over several stores, so it must stay
          // open. A single read must not hold up the writes of other tabs.
          const staysOpen = this.transaction.objectStoreNames.length > 1
          const answer = () => {
            held.asked = true
            if (held.released) deliver()
            else if (staysOpen) get.call(this, 'none').onsuccess = answer
            else held.release = deliver
          }
          const deliver = () => {
            // The browser empties the event after its dispatch.
            listener?.call(request, {
              target: request,
              stopPropagation() {},
              preventDefault() {},
            })
            held.answered = true
          }
          request.addEventListener('success', answer)
          return request
        },
      })
    },
    { store, method },
  )
  type Held = {
    heldRead: {
      asked: boolean
      released: boolean
      answered: boolean
      release(): void
    }
  }
  return {
    asked: () =>
      p.waitForFunction(() => (window as unknown as Held).heldRead.asked),
    // Resolves once the page has the answer it waited for.
    async release() {
      await p.evaluate(() => {
        const { heldRead } = window as unknown as Held
        heldRead.released = true
        heldRead.release()
      })
      await p.waitForFunction(
        () => (window as unknown as Held).heldRead.answered,
      )
    },
  }
}

// Holds the work on whole project files until the test goes on: unpacking and packing.
export async function holdFileWork(p: Page) {
  await p.evaluate(() => {
    const read = Blob.prototype.arrayBuffer
    const slow = new Promise<void>((resolve) =>
      Object.assign(window, {
        goOn() {
          Blob.prototype.arrayBuffer = read
          resolve()
        },
      }),
    )
    Blob.prototype.arrayBuffer = async function () {
      Object.assign(window, { working: true })
      await slow
      return read.call(this)
    }
  })
  return {
    started: () => p.waitForFunction(() => 'working' in window),
    release: () =>
      p.evaluate(() => (window as unknown as { goOn(): void }).goOn()),
  }
}

// Holds decoding of the image whose address has this ending. Only images outside the page
// are held, so what is shown is not affected.
export async function holdImage(p: Page, ending: string) {
  await p.evaluate((ending) => {
    const { decode } = HTMLImageElement.prototype
    const held = { asked: 0, decoded: 0, release: () => {} }
    const released = new Promise<void>(
      (resolve) => (held.release = () => resolve()),
    )
    Object.assign(window, { heldImage: held })
    HTMLImageElement.prototype.decode = async function () {
      if (!this.src.endsWith(ending) || this.isConnected)
        return decode.call(this)
      held.asked++
      await released
      try {
        return await decode.call(this)
      } finally {
        held.decoded++
      }
    }
  }, ending)
  type Held = {
    heldImage: { asked: number; decoded: number; release(): void }
  }
  return {
    asked: () =>
      p.waitForFunction(() => (window as unknown as Held).heldImage.asked),
    // Resolves once the page has the answer it waited for.
    async release() {
      await p.evaluate(() => (window as unknown as Held).heldImage.release())
      await p.waitForFunction(() => {
        const { asked, decoded } = (window as unknown as Held).heldImage
        return decoded === asked
      })
    },
  }
}

// Remembers the name of every card that appears, even for one frame.
export async function recordCards(p: Page) {
  await p.evaluate(() => {
    const names = new Set<string>()
    Object.assign(window, { cardNames: names })
    const note = () =>
      document
        .querySelectorAll('article strong')
        .forEach((name) => names.add(name.textContent!))
    new MutationObserver(note).observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
    })
  })
  return () =>
    p.evaluate(() => [
      ...(window as unknown as { cardNames: Set<string> }).cardNames,
    ])
}

// Marks the cards that exist now, and tells later which of them are still the same.
export async function markCards(p: Page) {
  await p
    .getByRole('article')
    .evaluateAll((all) =>
      all.forEach((card) => card.setAttribute('data-kept', '')),
    )
  return () =>
    p
      .locator('article[data-kept] strong')
      .evaluateAll((all) => all.map((name) => name.textContent))
}

export function setHidden(p: Page, hidden: boolean) {
  return p.evaluate((hidden) => {
    Object.defineProperty(document, 'hidden', {
      configurable: true,
      get: () => hidden,
    })
    document.dispatchEvent(new Event('visibilitychange'))
  }, hidden)
}

// Counts listeners, object addresses and canvases that exist, from the next start.
export async function countKept(p: Page) {
  await p.addInitScript(() => {
    const kept = { listeners: 0, urls: 0 }
    Object.assign(window, { kept })
    // Code may also remove listeners that were never added.
    const active = new Map<object, Set<string>>()
    const numbers = new Map<unknown, number>()
    const keyOf = ([type, listener]: unknown[]) => {
      if (!numbers.has(listener)) numbers.set(listener, numbers.size)
      return `${type} ${numbers.get(listener)}`
    }
    const count = () =>
      (kept.listeners = [...active.values()].reduce((n, s) => n + s.size, 0))
    for (const target of [window, document, BroadcastChannel.prototype]) {
      const { addEventListener, removeEventListener } = target
      target.addEventListener = function (...args: unknown[]) {
        const owner = this ?? target
        active.set(owner, (active.get(owner) ?? new Set()).add(keyOf(args)))
        count()
        return Reflect.apply(addEventListener, owner, args)
      }
      target.removeEventListener = function (...args: unknown[]) {
        const owner = this ?? target
        active.get(owner)?.delete(keyOf(args))
        count()
        return Reflect.apply(removeEventListener, owner, args)
      }
    }
    const { createObjectURL, revokeObjectURL } = URL
    URL.createObjectURL = (...args) => {
      kept.urls++
      return createObjectURL.apply(URL, args)
    }
    URL.revokeObjectURL = (...args) => {
      kept.urls--
      return revokeObjectURL.apply(URL, args)
    }
  })
  return () =>
    p.evaluate(() => ({
      ...(window as unknown as { kept: Record<string, number> }).kept,
      canvases: document.querySelectorAll('canvas').length,
    }))
}
