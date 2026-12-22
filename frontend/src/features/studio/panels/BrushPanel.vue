<script setup lang="ts">
import Dropdown from '../../../shared/Dropdown.vue'
import { ref, computed } from 'vue'
import { Star, Trash2 } from 'lucide-vue-next'
import { useEditorStore } from '../tool-settings-store'
import { preference } from '../../../shared/preferences'
import { modal } from '../../../session/studio-session'
const s = useEditorStore()
function preset(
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
const built = [
  preset('Ink round', 14, 100, 100),
  preset('Fine liner', 4, 100, 100),
  preset('Graphite', 7, 82, 35),
  preset('Soft wash', 94, 0, 8),
  preset('Stipple', 20, 100, 100, 130),
]
const custom = preference<typeof built>('brushes', []),
  favorites = preference<string[]>('stars', []),
  recent = preference<string[]>('brush-recents', [])
const search = ref(''),
  group = ref('All'),
  name = ref('')
const activePreset = computed(() => {
  if (s.tool !== 'brush') return
  const matches = [...built, ...custom.value].filter((brush) =>
    (
      ['size', 'hardness', 'flow', 'spacing', 'opacity', 'stabilize'] as const
    ).every((key) => brush[key] === s[key]),
  )
  return matches.find((brush) => brush.name === recent.value[0]) ?? matches[0]
})
const presets = computed(() =>
  [...built, ...custom.value].filter(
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
function select(b: (typeof built)[number]) {
  const { name, ...settings } = b
  s.$patch({ ...settings, tool: 'brush' })
  recent.value = [name, ...recent.value.filter((n) => n !== name)].slice(0, 5)
}
function save() {
  custom.value.push(
    preset(
      name.value.trim(),
      s.size,
      s.hardness,
      s.flow,
      s.spacing,
      s.opacity,
      s.stabilize,
    ),
  )
  name.value = ''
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
      >{{ key }} {{ s[key]
      }}<input
        type="range"
        :min="key === 'spacing' ? 5 : 0"
        :max="key === 'spacing' ? 160 : 100"
        v-model.number="s[key]"
    /></label>
    <button @click="modal = 'Tablet diagnostics'">
      Pressure & calibration
    </button>
    <p>Texture uses engine defaults. Custom textures unavailable.</p>
    <form @submit.prevent="save">
      <input
        placeholder="Preset name"
        aria-label="Preset name"
        maxlength="28"
        required
        v-model="name"
      /><button
        :disabled="
          !name.trim() ||
          [...built, ...custom].some((b) => b.name === name.trim())
        "
      >
        Save preset
      </button>
    </form>
  </details>
</template>
