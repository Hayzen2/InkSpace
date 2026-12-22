// Accepted VITE_CLOUD_ADAPTER values. This file has no imports, because
// vite.config.ts also uses it to refuse an unknown value at build time.
export const CLOUD_ADAPTERS = ['mock'] as const
export type CloudAdapter = (typeof CLOUD_ADAPTERS)[number]

export function resolveCloudAdapter(value: string | undefined): CloudAdapter {
  if (!value) return 'mock'
  if ((CLOUD_ADAPTERS as readonly string[]).includes(value))
    return value as CloudAdapter
  throw Error(
    `VITE_CLOUD_ADAPTER must be one of: ${CLOUD_ADAPTERS.join(', ')} (got "${value}")`,
  )
}
