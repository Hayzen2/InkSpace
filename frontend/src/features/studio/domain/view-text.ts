import {
  shownAngle,
  type ViewState,
} from '../../../editor/viewport/view-transform'

// The angle on the screen, as exact as it is shown.
export const shownDegrees = (view: ViewState) =>
  Math.round(shownAngle(view) * 10) / 10 || 0

// How the view differs from an upright one. Empty if it does not.
export function viewText(view: ViewState): string {
  const degrees = shownDegrees(view)
  return [
    degrees ? `${degrees}°` : '',
    view.mirrorX || view.mirrorY ? 'mirrored' : '',
  ]
    .filter(Boolean)
    .join(' · ')
}
