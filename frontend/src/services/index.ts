// Components import services only from here, so adapters are chosen in one place.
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
  // Always the real API. Without a backend it reports `unavailable`.
  health: httpHealth,
}
