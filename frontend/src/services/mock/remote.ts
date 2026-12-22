import type { Item } from '../contracts'

/** Session-only store behind the mock cloud: uploads live in memory and vanish on sign-out or reload. */
export const remote = new Map<string, Item>()
