import { ProjectFileError } from '../project-files/project-archive'

// Dexie wraps the browser's error, so the cause can be some levels down.
export function hasCause(error: unknown, name: string): boolean {
  const e = error as { name?: string; inner?: unknown } | undefined
  return !!e && (e.name === name || hasCause(e.inner, name))
}

// The database was written by a later version of the app, so it must not be changed.
export class NewerDatabaseError extends Error {
  // Not "VersionError": Dexie would answer that name by opening again.
  override name = 'NewerDatabaseError'
}

const MESSAGES = {
  full: 'Browser storage full. Your last saved version is kept. Export this project to keep your changes.',
  unavailable:
    'This browser does not let Inkspace store projects right now. You can draw and export.',
  failed: 'The change could not be stored. Your last saved version is kept.',
  newer:
    'Inkspace was updated in another tab. Reload this page to save here. You can still export.',
  'too-large':
    'This project is too large to save here. Your last saved version is kept.',
}

export class StorageError extends Error {
  constructor(
    readonly kind: keyof typeof MESSAGES,
    cause?: unknown,
  ) {
    super(MESSAGES[kind], { cause })
  }
}

// Turns any failure into an error whose message is meant for the user.
export function toStorageError(
  error: unknown,
  during: 'open' | 'change',
): Error {
  if (error instanceof StorageError || error instanceof ProjectFileError)
    return error
  if (hasCause(error, 'NewerDatabaseError'))
    return new StorageError('newer', error)
  if (hasCause(error, 'QuotaExceededError'))
    return new StorageError('full', error)
  return new StorageError(during === 'open' ? 'unavailable' : 'failed', error)
}
