import { describe, expect, it } from 'vitest'
import { ProjectFileError } from '../../project-files/project-archive'
import {
  NewerDatabaseError,
  StorageError,
  hasCause,
  toStorageError,
} from '../storage-errors'

const dom = (name: string) => new DOMException('technical text', name)
const nested = (name: string) =>
  Object.assign(new Error('outer'), {
    name: 'AbortError',
    inner: Object.assign(new Error('middle'), { inner: dom(name) }),
  })

describe('storage errors', () => {
  it('finds a cause at any depth', () => {
    expect(hasCause(nested('QuotaExceededError'), 'QuotaExceededError')).toBe(
      true,
    )
    expect(hasCause(nested('AbortError'), 'QuotaExceededError')).toBe(false)
    expect(hasCause(undefined, 'AbortError')).toBe(false)
  })

  it.each<[unknown, 'open' | 'change', StorageError['kind'], RegExp]>([
    [dom('QuotaExceededError'), 'change', 'full', /storage full/],
    [nested('QuotaExceededError'), 'open', 'full', /storage full/],
    [dom('AbortError'), 'change', 'failed', /could not be stored/],
    [dom('InvalidStateError'), 'open', 'unavailable', /does not let Inkspace/],
    [dom('SecurityError'), 'open', 'unavailable', /does not let Inkspace/],
    [new NewerDatabaseError(), 'open', 'newer', /Reload this page/],
    [
      Object.assign(new Error(), { inner: new NewerDatabaseError() }),
      'change',
      'newer',
      /Reload this page/,
    ],
  ])('explains %s while trying to %s', (error, during, kind, message) => {
    const explained = toStorageError(error, during) as StorageError
    expect(explained).toBeInstanceOf(StorageError)
    expect(explained.kind).toBe(kind)
    expect(explained.message).toMatch(message)
    expect(explained.message).not.toContain('technical')
    expect(explained.cause).toBe(error)
  })

  it('keeps a message that is already meant for the user', () => {
    const readable = new ProjectFileError('This file is damaged.')
    expect(toStorageError(readable, 'change')).toBe(readable)
    const explained = toStorageError(dom('AbortError'), 'change')
    expect(toStorageError(explained, 'open')).toBe(explained)
  })
})
