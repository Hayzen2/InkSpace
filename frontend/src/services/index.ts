/**
 * The only service module components import. Adapter selection happens here and nowhere else.
 *
 * VITE_CLOUD_ADAPTER selects accounts, cloud projects and upload. Until real adapters exist the only
 * valid value is `mock` (also the default); vite.config.ts fails the build for anything else, so a typo cannot
 * ship. To add a real adapter later, accept its value here and in vite.config.ts and map it in cloudServices.
 */
import { resolveCloudAdapter, type CloudAdapter } from './adapters'
import type { CloudServices } from './contracts'
import { mockAuth } from './mock/auth'
import { mockProjects } from './mock/projects'
import { mockSync } from './mock/sync'
import { httpHealth } from './http/health'

export type * from './contracts'

export { CLOUD_ADAPTERS, resolveCloudAdapter } from './adapters'
export type { CloudAdapter } from './adapters'

export function cloudServices(adapter: CloudAdapter): CloudServices {
  switch (adapter) {
    case 'mock':
      return { auth: mockAuth, projects: mockProjects, sync: mockSync }
  }
}

export const services = {
  ...cloudServices(resolveCloudAdapter(import.meta.env.VITE_CLOUD_ADAPTER)),
  /** Always the real API. Without a backend it simply reports `unavailable`. */
  health: httpHealth,
}
