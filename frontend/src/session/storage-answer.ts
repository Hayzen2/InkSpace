// A request to browser storage can stay without an answer and cannot be cancelled. It
// may still succeed later, so its result is unknown, never failed.
export const ANSWER_LIMIT_MS = 10_000

export const RESULT_UNKNOWN =
  'Your browser’s storage is not responding. Inkspace does not know yet whether this worked.'

// For requests that only read: whatever arrives later is not used.
export const NOTHING_DONE =
  'Your browser’s storage is not responding, so nothing was done. Please try again.'

export const delay = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms))

// Stops waiting after a while, so the interface is not held. `late` runs when the
// answer arrives after that. The work itself continues and is not repeated.
export async function answerInTime<T>(
  work: Promise<T>,
  late: () => void,
  message = RESULT_UNKNOWN,
): Promise<T> {
  const silent = Symbol()
  const answer = await Promise.race([
    work,
    delay(ANSWER_LIMIT_MS).then(() => silent),
  ])
  if (answer !== silent) return answer as T
  work.then(late, late)
  throw new Error(message)
}
