// Whether a measured value differs from the reference by more than the noise.

// One pause of the garbage collector must not decide a comparison, so this many slow
// frames more than the reference are always allowed.
const SLOW_FRAMES_ALLOWED = 3

export function verdict(metric, current, reference, noise) {
  const allowed =
    metric === 'framesOver33'
      ? Math.max(SLOW_FRAMES_ALLOWED, noise * reference)
      : noise * reference
  if (current > reference + allowed) return 'worse beyond noise'
  if (current < reference - allowed) return 'better beyond noise'
  return 'within noise'
}
