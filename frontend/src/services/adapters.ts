/**
 * Accepted VITE_CLOUD_ADAPTER values. No imports, so vite.config.ts can validate the setting at build time.
 * `http` is rejected until real account and cloud-project adapters exist, so a build can never select them early.
 */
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
