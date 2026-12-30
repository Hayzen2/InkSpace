export function verdict(
  metric: string,
  current: number,
  reference: number,
  noise: number,
): 'worse beyond noise' | 'better beyond noise' | 'within noise'
