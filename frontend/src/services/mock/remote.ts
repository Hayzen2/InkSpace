import type { Item } from '../contracts'

// Uploads live only in memory, until sign-out or reload.
export const remote = new Map<string, Item>()
