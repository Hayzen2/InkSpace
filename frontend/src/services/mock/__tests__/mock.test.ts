import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { LocalProject } from '../../../persistence/project-storage'
import { mockAuth } from '../auth'
import { mockProjects } from '../projects'
import { mockSync } from '../sync'

const project = (id: string): LocalProject => ({
  id,
  title: 'Sketch ' + id,
  updatedAt: 1,
  file: new Blob(['PK']),
})

function online(value: boolean) {
  vi.stubGlobal('navigator', { onLine: value })
}

beforeEach(() => online(true))
afterEach(() => {
  mockAuth.logout()
  vi.unstubAllGlobals()
})

describe('mock auth', () => {
  it('signs in any address and returns it', async () => {
    await expect(mockAuth.login('artist@example.com', false)).resolves.toBe(
      'artist@example.com',
    )
  })

  it('refuses offline', async () => {
    online(false)
    await expect(mockAuth.login('a@example.com', false)).rejects.toThrow(
      'Offline. Use the local studio.',
    )
  })

  it('fails for error@example.com, with register and sign-in messages', async () => {
    await expect(mockAuth.login('error@example.com', true)).rejects.toThrow(
      'Demo account already exists',
    )
    await expect(mockAuth.login('error@example.com', false)).rejects.toThrow(
      'Demo sign-in failed',
    )
  })
})

describe('mock projects and sync', () => {
  it('lists nothing without an account', async () => {
    await expect(mockProjects.list('')).resolves.toEqual([])
  })

  it('lists two demo items labelled Mock cloud', async () => {
    const items = await mockProjects.list('a@example.com')
    expect(items).toHaveLength(2)
    expect(items.every((i) => i.source === 'Mock cloud')).toBe(true)
    expect(items.map((i) => i.id)).toEqual(['demo-1', 'demo-6'])
  })

  it('refuses to list offline', async () => {
    online(false)
    await expect(mockProjects.list('a@example.com')).rejects.toThrow(
      'Mock cloud unavailable offline',
    )
  })

  it('simulates an upload, then reports a conflict, then replaces', async () => {
    await expect(mockSync.upload(project('p1'), false)).resolves.toBe(
      'Simulated',
    )
    await expect(mockSync.upload(project('p1'), false)).resolves.toBe(
      'Conflict',
    )
    await expect(mockSync.upload(project('p1'), true)).resolves.toBe(
      'Simulated',
    )
    const items = await mockProjects.list('a@example.com')
    expect(items.map((i) => i.id)).toContain('p1')
  })

  it('queues as Pending offline', async () => {
    online(false)
    await expect(mockSync.upload(project('p2'), false)).resolves.toBe('Pending')
  })

  it('clears the mock uploads on sign-out', async () => {
    await mockSync.upload(project('p3'), false)
    mockAuth.logout()
    const items = await mockProjects.list('a@example.com')
    expect(items.map((i) => i.id)).not.toContain('p3')
    await expect(mockSync.upload(project('p3'), false)).resolves.toBe(
      'Simulated',
    )
  })
})
