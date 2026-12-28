<script setup lang="ts">
import Dropdown from '../../../../shared/Dropdown.vue'
import { ref, computed } from 'vue'
import { Star, Trash2 } from 'lucide-vue-next'
import { useToolSettings } from '../../stores/tool-settings-store'
import { preference } from '../../../../shared/preferences'
import { activeDialog } from '../../../../session/studio-session'
const settings = useToolSettings()
function brushPreset(
  name: string,
  size: number,
  hardness: number,
  flow: number,
  spacing = 18,
  opacity = 100,
  stabilize = 28,
) {
  return { name, size, hardness, flow, spacing, opacity, stabilize }
}
const builtIn = [
  brushPreset('Ink round', 14, 100, 100),
  brushPreset('Fine liner', 4, 100, 100),
  brushPreset('Graphite', 7, 82, 35),
  brushPreset('Soft wash', 94, 0, 8),
  brushPreset('Stipple', 20, 100, 100, 130),
]
const custom = preference<typeof builtIn>('brushes', [])
const favorites = preference<string[]>('stars', [])
const recent = preference<string[]>('brush-recents', [])
const search = ref('')
const group = ref('All')
const newName = ref('')
const activePreset = computed(() => {
  if (settings.tool !== 'brush') return
  const matches = [...builtIn, ...custom.value].filter((brush) =>
    (
      ['size', 'hardness', 'flow', 'spacing', 'opacity', 'stabilize'] as const
    ).every((key) => brush[key] === settings[key]),
  )
  return matches.find((brush) => brush.name === recent.value[0]) ?? matches[0]
})
const presets = computed(() =>
  [...builtIn, ...custom.value].filter(
    (b) =>
      b.name.toLowerCase().includes(search.value.toLowerCase()) &&
      (group.value === 'All' ||
        (group.value === 'Custom'
          ? custom.value.includes(b)
          : (group.value === 'Favorites' ? favorites : recent).value.includes(
              b.name,
            ))),
  ),
)
function select(b: (typeof builtIn)[number]) {
  const { name, ...brush } = b
  settings.$patch({ ...brush, tool: 'brush' })
  recent.value = [name, ...recent.value.filter((n) => n !== name)].slice(0, 5)
}
function save() {
  custom.value.push(
    brushPreset(
      newName.value.trim(),
      settings.size,
      settings.hardness,
      settings.flow,
      settings.spacing,
      settings.opacity,
      settings.stabilize,
    ),
  )
  newName.value = ''
  group.value = 'Custom'
  search.value = ''
}
</script>
<template>
  <header>
    <input
      type="search"
      placeholder="Find brush"
      aria-label="Find brush"
      v-model="search"
    /><Dropdown
      label="Brush category"
      v-model="group"
      :options="['All', 'Favorites', 'Recent', 'Custom']"
    />
  </header>
  <p v-if="!presets.length">No matching brushes</p>
  <header v-for="b in presets" :key="b.name">
    <button
      class="preset"
      :aria-pressed="b === activePreset"
      @click="select(b)"
    >
      {{ b.name
      }}<svg
        viewBox="0 0 100 30"
        :style="{
          opacity: Math.max(0.45, b.flow / 100),
          filter: 'blur(' + (100 - b.hardness) / 38 + 'px)',
        }"
      >
        <path
          d="M3 21 Q31 -3 55 15 T97 7"
          fill="none"
          stroke="currentColor"
          :stroke-dasharray="b.spacing > 100 ? '2 8' : 'none'"
          stroke-linecap="round"
          :stroke-width="Math.min(12, b.size / 2)"
        />
      </svg>
    </button>
    <button
      :aria-label="'Favorite ' + b.name"
      :aria-pressed="favorites.includes(b.name)"
      @click="
        favorites = favorites.includes(b.name)
          ? favorites.filter((n) => n !== b.name)
          : [...favorites, b.name]
      "
    >
      <Star />
    </button>
    <button
      v-if="custom.includes(b)"
      :aria-label="'Remove ' + b.name"
      @click="custom = custom.filter((x) => x !== b)"
    >
      <Trash2 />
    </button>
  </header>
  <details>
    <summary>Brush settings</summary>
    <label
      v-for="key in ['flow', 'hardness', 'spacing', 'stabilize'] as const"
      :key="key"
      >{{ key }} {{ settings[key]
      }}<input
        type="range"
        :min="key === 'spacing' ? 5 : 0"
        :max="key === 'spacing' ? 160 : 100"
        v-model.number="settings[key]"
    /></label>
    <button @click="activeDialog = 'Tablet diagnostics'">
      Pressure & calibration
    </button>
    <p>Texture uses engine defaults. Custom textures unavailable.</p>
    <form @submit.prevent="save">
      <input
        placeholder="Preset name"
        aria-label="Preset name"
        maxlength="28"
        required
        v-model="newName"
      /><button
        :disabled="
          !newName.trim() ||
          [...builtIn, ...custom].some((b) => b.name === newName.trim())
        "
      >
        Save preset
      </button>
    </form>
  </details>
</template>
