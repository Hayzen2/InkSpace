import type { SyncService } from '../contracts'
import { remote } from './remote'

/** Simulated upload: nothing leaves the browser. Results are labelled "Mock ·" in the UI. */
export const mockSync: SyncService = {
  async upload(item, replace) {
    if (!navigator.onLine) return 'Pending'
    if (remote.has(item.id) && !replace) return 'Conflict'
    remote.set(item.id, { ...item, source: 'Mock cloud' })
    return 'Simulated'
  },
}
