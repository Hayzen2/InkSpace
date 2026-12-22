export type Rgb = [red: number, green: number, blue: number]
export type Hsl = [hue: number, saturation: number, lightness: number]

export const hexToRgb = (hex: string) =>
  [1, 3, 5].map((start) => parseInt(hex.slice(start, start + 2), 16)) as Rgb

export const rgbToHex = (rgb: readonly number[]) =>
  '#' + rgb.map((value) => value.toString(16).padStart(2, '0')).join('')

// Grey has no hue of its own, so `greyHue` is used for it.
export function rgbToHsl(rgb: Rgb, greyHue: number): Hsl {
  const [r, g, b] = rgb.map((value) => value / 255)
  const max = Math.max(r, g, b)
  const range = max - Math.min(r, g, b)
  const lightness = max - range / 2
  let hue = greyHue
  let saturation = 0
  if (range) {
    const sector =
      max === r
        ? (g - b) / range
        : max === g
          ? 2 + (b - r) / range
          : 4 + (r - g) / range
    hue = (60 * (sector + 6)) % 360
    saturation = range / (1 - Math.abs(2 * lightness - 1))
  }
  return [hue, 100 * saturation, lightness * 100].map(Math.round) as Hsl
}

// The browser converts, so the result matches the colors it draws.
export function hslToHex([hue, saturation, lightness]: Hsl) {
  const ctx = document.createElement('canvas').getContext('2d')!
  ctx.fillStyle = `hsl(${hue},${saturation}%,${lightness}%)`
  return ctx.fillStyle
}
