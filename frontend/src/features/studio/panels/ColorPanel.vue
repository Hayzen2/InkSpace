<script setup lang="ts">
import Dropdown from '../../../shared/Dropdown.vue'
import { ref, computed, watch } from 'vue'
import { ArrowLeftRight, Check, Plus, Pipette } from 'lucide-vue-next'
import { preference } from '../../../shared/preferences'
import { useEditorStore } from '../tool-settings-store'
const s = useEditorStore(),
  saved = preference<string[]>('swatches', []),
  recent = preference<string[]>('recent-colors', []),
  palette = ref('Studio')
const colors = [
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
const rgb = computed(() =>
  [1, 3, 5].map((i) => parseInt(s.color.slice(i, i + 2), 16)),
)
const hue = ref(0)
const hsl = computed(() => {
  const [r, g, b] = rgb.value.map((x) => x / 255),
    m = Math.max(r, g, b),
    d = m - Math.min(r, g, b),
    l = m - d / 2
  const h = d
    ? (60 *
        ((m === r ? (g - b) / d : m === g ? 2 + (b - r) / d : 4 + (r - g) / d) +
          6)) %
      360
    : hue.value
  return [h, d ? (100 * d) / (1 - Math.abs(2 * l - 1)) : 0, l * 100].map(
    Math.round,
  )
})
watch(hsl, (v) => (hue.value = v[0]), { immediate: true })
let timer: number
watch(
  () => s.color,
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
function set(channel: number, value: number, isHsl: boolean) {
  const values = [...(isHsl ? hsl : rgb).value]
  values[channel] = value
  if (!isHsl) {
    s.color = '#' + values.map((x) => x.toString(16).padStart(2, '0')).join('')
    return
  }
  const [h, sat, l] = values
  hue.value = h
  const ctx = document.createElement('canvas').getContext('2d')!
  ctx.fillStyle = 'hsl(' + h + ',' + sat + '%,' + l + '%)'
  s.color = ctx.fillStyle
}
const position = computed(() => {
  const max = Math.max(...rgb.value)
  return {
    left: (max ? 100 * (1 - Math.min(...rgb.value) / max) : 0) + '%',
    top: 100 - max / 2.55 + '%',
  }
})
function choose(e: PointerEvent) {
  const el = e.currentTarget as HTMLElement
  if (e.type === 'pointerdown') el.setPointerCapture(e.pointerId)
  if (!el.hasPointerCapture(e.pointerId)) return
  const r = el.getBoundingClientRect()
  const sat = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width))
  const value = Math.max(0, Math.min(1, 1 - (e.clientY - r.top) / r.height))
  const light = value * (1 - sat / 2)
  const saturation =
    light === 0 || light === 1
      ? 0
      : (value - light) / Math.min(light, 1 - light)
  const ctx = document.createElement('canvas').getContext('2d')!
  ctx.fillStyle =
    'hsl(' + hue.value + ',' + saturation * 100 + '%,' + light * 100 + '%)'
  s.color = ctx.fillStyle
}
</script>
<template>
  <div
    class="sv"
    aria-hidden="true"
    :style="{ backgroundColor: 'hsl(' + hue + ' 100% 50%)' }"
    @pointerdown="choose"
    @pointermove="choose"
  >
    <i :style="position" />
  </div>
  <header>
    <input type="color" aria-label="Foreground" v-model="s.color" /><button
      title="Swap colors"
      @click="[s.color, s.background] = [s.background, s.color]"
    >
      <ArrowLeftRight /></button
    ><input
      type="color"
      aria-label="Background"
      v-model="s.background"
    /><button
      title="Pick from canvas"
      :aria-pressed="s.tool === 'picker'"
      @click="s.tool = 'picker'"
    >
      <Pipette />
    </button>
  </header>
  <label
    >HEX<input
      :value="s.color"
      maxlength="7"
      @change="
        (e) => {
          const el = e.target as HTMLInputElement
          if (/^#[0-9a-f]{6}$/i.test(el.value)) s.color = el.value
          el.value = s.color
        }
      "
  /></label>
  <div v-for="(group, i) in ['HSL', 'RGB']" :key="group">
    <label v-for="(letter, j) in group" :key="letter" class="channel"
      >{{ letter
      }}<input
        type="range"
        :value="(i ? rgb : hsl)[j]"
        :max="i ? 255 : j ? 100 : 360"
        @input="set(j, Number(($event.target as HTMLInputElement).value), !i)"
      />{{ (i ? rgb : hsl)[j] }}</label
    >
  </div>
  <header>
    <Dropdown
      label="Palette"
      v-model="palette"
      :options="['Studio', 'Saved', 'Recent']"
    /><button
      title="Save swatch"
      @click="
        () => {
          saved = [s.color, ...saved.filter((x) => x !== s.color)]
          palette = 'Saved'
        }
      "
    >
      <Plus />
    </button>
  </header>
  <div class="swatches">
    <button
      v-for="color in palette === 'Studio'
        ? colors
        : palette === 'Saved'
          ? saved
          : recent"
      :key="color"
      :aria-label="color"
      :aria-pressed="s.color.toLowerCase() === color.toLowerCase()"
      :style="{ backgroundColor: color }"
      @click="s.color = color"
    >
      <Check v-if="s.color.toLowerCase() === color.toLowerCase()" />
    </button>
  </div>
</template>
