import { describe, expect, it } from 'vitest'
import { cloudServices, resolveCloudAdapter, services } from './index'
import { mockAuth } from './mock/auth'
import { mockProjects } from './mock/projects'
import { mockSync } from './mock/sync'
import { httpHealth } from './http/health'

describe('adapter selection', () => {
  it('defaults to the mock adapters when unset or empty', () => {
    expect(resolveCloudAdapter(undefined)).toBe('mock')
    expect(resolveCloudAdapter('')).toBe('mock')
  })

  it('accepts mock', () => {
    expect(resolveCloudAdapter('mock')).toBe('mock')
  })

  it('rejects any other value, including the reserved http', () => {
    expect(() => resolveCloudAdapter('http')).toThrow(/VITE_CLOUD_ADAPTER/)
    expect(() => resolveCloudAdapter('foo')).toThrow(/VITE_CLOUD_ADAPTER/)
  })

  it('maps mock to the mock auth, projects and sync adapters', () => {
    expect(cloudServices('mock')).toEqual({
      auth: mockAuth,
      projects: mockProjects,
      sync: mockSync,
    })
  })

  it('uses the mock cloud adapters with the default configuration', () => {
    expect(services.auth).toBe(mockAuth)
    expect(services.projects).toBe(mockProjects)
    expect(services.sync).toBe(mockSync)
  })

  it('always uses the real health adapter', () => {
    expect(services.health).toBe(httpHealth)
  })
})
