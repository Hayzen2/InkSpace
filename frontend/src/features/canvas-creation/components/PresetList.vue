<script setup lang="ts">
import { computed, ref } from 'vue'
import { Check, Pencil, Search, Trash2, TriangleAlert } from 'lucide-vue-next'
import Dropdown from '../../../shared/Dropdown.vue'
import { inspect, ratio, sizeText } from '../../../shared/canvas-dimensions'
import { sameSettings } from '../domain/canvas-draft'
import {
  catalog,
  categories,
  type Category,
  type Preset,
} from '../presets/preset-catalog'

const props = defineProps<{
  // Null while the saved presets are loading.
  saved: Preset[] | null
  recent: Preset[]
  // The preset whose settings are in use, or null once they were edited.
  chosen: Preset | null
  pending: boolean
}>()
const emit = defineEmits<{
  choose: [preset: Preset]
  rename: [preset: Preset]
  delete: [preset: Preset]
}>()
const category = defineModel<Category>('category', { required: true })
const query = defineModel<string>('query', { required: true })

const search = ref<HTMLInputElement>()
defineExpose({ focusSearch: () => search.value?.focus() })

function searchText(p: Preset) {
  const proportions = p.heightUnit ? '' : ratio(p.width, p.height)
  return [p.name, p.category, sizeText(p), proportions].join(' ').toLowerCase()
}

const list = computed(() => {
  const term = query.value.trim().toLowerCase()
  if (term)
    return [...catalog, ...(props.saved ?? [])].filter((p) =>
      searchText(p).includes(term),
    )
  if (category.value === 'Recent') return props.recent
  if (category.value === 'Saved Presets') return props.saved ?? []
  return catalog.filter((p) => p.category === category.value)
})

const rows = computed(() =>
  list.value.map((preset, i) => ({
    preset,
    i,
    size: inspect(preset),
    own: !!props.saved?.includes(preset),
  })),
)

const emptyText = computed(() => {
  if (query.value) return 'No matching presets.'
  if (category.value === 'Recent')
    return 'Create a canvas to see recent settings here.'
  return props.saved
    ? 'Use Save preset to keep your settings on this device.'
    : ''
})

// Entries of the recent list can share an id, so the settings count too.
const isActive = (p: Preset) =>
  props.chosen?.id === p.id && sameSettings(p, props.chosen)
</script>

<template>
  <div class="preset-library">
    <div class="preset-search">
      <Search /><input
        ref="search"
        v-model="query"
        type="search"
        aria-label="Search presets"
        placeholder="Search all presets"
      />
    </div>
    <Dropdown
      label="Preset category"
      :options="categories"
      v-model="category"
      @update:model-value="query = ''"
    />
    <p class="found" role="status">
      {{ query.trim() ? `Presets found: ${list.length}` : '' }}
    </p>
    <div class="preset-rows" role="group" aria-label="Canvas presets">
      <div
        v-for="{ preset, i, size, own } in rows"
        :key="preset.id + i"
        class="preset-line"
      >
        <button
          type="button"
          :aria-label="preset.name"
          :aria-pressed="isActive(preset)"
          :aria-describedby="'dimensions-' + i"
          @click="emit('choose', preset)"
        >
          <span class="shape"
            ><i
              :style="{
                aspectRatio: size.width + '/' + size.height,
                width: size.width >= size.height ? '100%' : 'auto',
                height: size.width < size.height ? '100%' : 'auto',
              }"
          /></span>
          <span
            ><strong>{{ preset.name }}</strong
            ><small :id="'dimensions-' + i"
              >{{ sizeText(preset) }} · {{ preset.dpi }} DPI</small
            >
            <small v-if="size.error" class="warn">Over size limit</small></span
          >
          <TriangleAlert v-if="size.error" class="warn" /><Check
            v-else-if="isActive(preset)"
          />
        </button>
        <template v-if="own"
          ><button
            :aria-label="'Rename ' + preset.name"
            :disabled="pending"
            @click="emit('rename', preset)"
          >
            <Pencil /></button
          ><button
            :aria-label="'Delete ' + preset.name"
            :disabled="pending"
            @click="emit('delete', preset)"
          >
            <Trash2 /></button
        ></template>
      </div>
      <p v-if="!list.length">{{ emptyText }}</p>
    </div>
  </div>
</template>
