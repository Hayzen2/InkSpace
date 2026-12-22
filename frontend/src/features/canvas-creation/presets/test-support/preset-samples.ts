import type { Preset, PresetSettings } from '../preset-catalog'

export const size: PresetSettings = {
  width: 606,
  height: 800,
  unit: 'px',
  dpi: 96,
  background: 'transparent',
}

export const preset = (
  id: string,
  name = id,
  change: Partial<Preset> = {},
): Preset => ({
  id,
  name,
  category: 'Illustration',
  ...size,
  ...change,
})

// Exactly what the version before the preset database wrote.
export const EARLIER_LIST =
  '[{"id":"0b6e1f0e-6a4f-4c43-9d0a-0d6f5c0a7a11","name":"Ink page","category":"Illustration","width":606,"height":800,"unit":"px","dpi":96,"background":"transparent"},{"id":"5a7be1c2-52cc-4f0c-8f6d-61c2e4b1f001","name":"Big print","category":"Print","width":297,"height":420,"unit":"mm","dpi":600,"background":"#ffffff"}]'
