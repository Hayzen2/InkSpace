import type { AuthService } from '../contracts'
import { remote } from './remote'

/** Mock account: no password, no server. Labelled as a demo in the UI. */
export const mockAuth: AuthService = {
  async login(email, register) {
    if (!navigator.onLine) throw Error('Offline. Use the local studio.')
    if (email === 'error@example.com')
      throw Error(
        register ? 'Demo account already exists' : 'Demo sign-in failed',
      )
    return email
  },
  logout() {
    remote.clear()
  },
}
