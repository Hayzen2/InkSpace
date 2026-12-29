<script setup lang="ts">
import Dropdown from '../../../../shared/Dropdown.vue'
import { ref, computed, watch } from 'vue'
import { ArrowLeftRight, Check, Plus, Pipette } from 'lucide-vue-next'
import { preference } from '../../../../shared/preferences'
import { useToolSettings } from '../../stores/tool-settings-store'
import {
  hexToRgb,
  hslToHex,
  rgbToHex,
  rgbToHsl,
  type Hsl,
} from '../../domain/color-conversion'

const settings = useToolSettings()
const saved = preference<string[]>('swatches', [])
const recent = preference<string[]>('recent-colors', [])
const palette = ref('Studio')
const studioColors = [
  '#24343b',
  '#557476',
  '#8ba59b',
  '#d8d6b7',
  '#f4e5d6',
  '#c2452a',
  '#de8941',
  '#b59963',
  '#905855',
  '#413e43',
]
const rgb = computed(() => hexToRgb(settings.color))
// Remembered while the color is grey, which has no hue of its own.
const hue = ref(0)
const hsl = computed(() => rgbToHsl(rgb.value, hue.value))
watch(hsl, ([value]) => (hue.value = value), { immediate: true })

let timer: number
watch(
  () => settings.color,
  (c) => {
    clearTimeout(timer)
    timer = window.setTimeout(
      () =>
        (recent.value = [c, ...recent.value.filter((x) => x !== c)].slice(
          0,
          5,
        )),
      300,
    )
  },
)
const channels = computed(() => [
  { model: 'HSL' as const, values: hsl.value, max: [360, 100, 100] },
  { model: 'RGB' as const, values: rgb.value, max: [255, 255, 255] },
])
function setChannel(index: number, value: number, model: 'HSL' | 'RGB') {
  if (model === 'RGB') {
    const next = [...rgb.value]
    next[index] = value
    settings.color = rgbToHex(next)
    return
  }
  const next: Hsl = [...hsl.value]
  next[index] = value
  hue.value = next[0]
  settings.color = hslToHex(next)
}

// The square shows saturation from left to right and brightness from bottom to
// top, for the current hue.
const markerPosition = computed(() => {
  const max = Math.max(...rgb.value)
  const saturation = max ? 1 - Math.min(...rgb.value) / max : 0
  return { left: 100 * saturation + '%', top: 100 - max / 2.55 + '%' }
})
const share = (value: number) => Math.max(0, Math.min(1, value))
function pickFromSquare(event: PointerEvent) {
  const square = event.currentTarget as HTMLElement
  if (event.type === 'pointerdown') square.setPointerCapture(event.pointerId)
  if (!square.hasPointerCapture(event.pointerId)) return
  const box = square.getBoundingClientRect()
  const saturation = share((event.clientX - box.left) / box.width)
  const brightness = share(1 - (event.clientY - box.top) / box.height)
  const lightness = brightness * (1 - saturation / 2)
  const hslSaturation =
    lightness === 0 || lightness === 1
      ? 0
      : (brightness - lightness) / Math.min(lightness, 1 - lightness)
  settings.color = hslToHex([hue.value, hslSaturation * 100, lightness * 100])
}

function editHex(event: Event) {
  const input = event.target as HTMLInputElement
  if (/^#[0-9a-f]{6}$/i.test(input.value)) settings.color = input.value
  input.value = settings.color
}
function saveSwatch() {
  const { color } = settings
  saved.value = [color, ...saved.value.filter((other) => other !== color)]
  palette.value = 'Saved'
}
const swatches = computed(() => {
  if (palette.value === 'Studio') return studioColors
  return palette.value === 'Saved' ? saved.value : recent.value
})
const isCurrent = (color: string) =>
  settings.color.toLowerCase() === color.toLowerCase()
</script>
<template>
  <div
    class="sv"
    aria-hidden="true"
    :style="{ backgroundColor: 'hsl(' + hue + ' 100% 50%)' }"
    @pointerdown="pickFromSquare"
    @pointermove="pickFromSquare"
  >
    <i :style="markerPosition" />
  </div>
  <header>
    <input
      type="color"
      aria-label="Foreground"
      v-model="settings.color"
    /><button
      title="Swap colors"
      @click="
        [settings.color, settings.background] = [
          settings.background,
          settings.color,
        ]
      "
    >
      <ArrowLeftRight /></button
    ><input
      type="color"
      aria-label="Background"
      v-model="settings.background"
    /><button
      title="Pick from canvas"
      :aria-pressed="settings.tool === 'picker'"
      @click="settings.tool = 'picker'"
    >
      <Pipette />
    </button>
  </header>
  <label
    >HEX<input :value="settings.color" maxlength="7" @change="editHex"
  /></label>
  <div v-for="{ model, values, max } in channels" :key="model">
    <label v-for="(letter, i) in model" :key="letter" class="channel"
      >{{ letter
      }}<input
        type="range"
        :value="values[i]"
        :max="max[i]"
        @input="
          setChannel(
            i,
            Number(($event.target as HTMLInputElement).value),
            model,
          )
        "
      />{{ values[i] }}</label
    >
  </div>
  <header>
    <Dropdown
      label="Palette"
      v-model="palette"
      :options="['Studio', 'Saved', 'Recent']"
    /><button title="Save swatch" @click="saveSwatch">
      <Plus />
    </button>
  </header>
  <div class="swatches">
    <button
      v-for="color in swatches"
      :key="color"
      :aria-label="color"
      :aria-pressed="isCurrent(color)"
      :style="{ backgroundColor: color }"
      @click="settings.color = color"
    >
      <Check v-if="isCurrent(color)" />
    </button>
  </div>
</template>
