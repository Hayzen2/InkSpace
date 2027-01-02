<script setup lang="ts">
import Dropdown from '../../../../shared/Dropdown.vue'
import { computed, ref } from 'vue'
import {
  Plus,
  Copy,
  Trash2,
  Lock,
  Unlock,
  Eye,
  EyeOff,
  ArrowUp,
  ArrowDown,
  Merge,
} from 'lucide-vue-next'
import {
  engine,
  revision,
  sessionChanges,
  notify,
} from '../../../../session/studio-session'
const blendModes = ['source-over', 'multiply', 'screen', 'overlay'] as const
const e = engine.value!
const dropTarget = ref('')
const layers = computed(() => {
  void revision.value
  void sessionChanges.value
  return e.list()
})
// The engine reports a session change when the active layer changes.
const active = computed(() => {
  void sessionChanges.value
  return layers.value.find((l) => l.id === e.activeLayerId())!
})
const index = computed(() => layers.value.indexOf(active.value))
function select(id: string) {
  e.setActive(id)
}
function attempt(action: () => void) {
  try {
    action()
  } catch (err) {
    notify(err)
  }
}
const CLEARS_STEPS =
  'This clears all undo steps, so resizing and cropping cannot be undone.'
function remove() {
  if (confirm(`Delete this layer? ${CLEARS_STEPS}`))
    e.removeLayer(active.value.id)
}
function merge() {
  if (confirm(`Merge down? ${CLEARS_STEPS}`)) attempt(() => e.merge())
}
</script>
<template>
  <template v-if="active">
    <header>
      <Dropdown
        label="Blend mode"
        :options="blendModes"
        :labels="{
          'source-over': 'Normal',
          multiply: 'Multiply',
          screen: 'Screen',
          overlay: 'Overlay',
        }"
        :model-value="active.blend || 'source-over'"
        @update:model-value="(blend) => e.edit({ blend })"
      />
      <button
        title="Lock layer"
        :aria-pressed="!!active.locked"
        @click="e.edit({ locked: !active.locked })"
      >
        <Lock v-if="active.locked" /><Unlock v-else />
      </button>
    </header>
    <label
      >Layer opacity {{ Math.round(active.opacity * 100) }}%<input
        type="range"
        :value="active.opacity * 100"
        @input="
          e.setOpacity(
            active.id,
            Number(($event.target as HTMLInputElement).value) / 100,
          )
        "
    /></label>
    <header
      class="layer"
      v-for="layer in [...layers].reverse()"
      :key="layer.id"
      :class="{ current: layer === active, over: dropTarget === layer.id }"
      draggable="true"
      @dragstart="select(layer.id)"
      @dragover.prevent="dropTarget = layer.id"
      @dragend="dropTarget = ''"
      @drop.prevent="
        () => {
          e.reorder(layers.indexOf(layer))
          dropTarget = ''
        }
      "
    >
      <button
        :aria-label="'Visibility ' + layer.name"
        :aria-pressed="layer.visible"
        @click="e.setVisibility(layer.id, !layer.visible)"
      >
        <Eye v-if="layer.visible" /><EyeOff v-else />
      </button>
      <button :aria-pressed="layer === active" @click="select(layer.id)">
        <img alt="" :src="e.preview(layer.id, 48)" /><span>{{
          layer.name
        }}</span
        ><Lock v-if="layer.locked" />
      </button>
    </header>
    <label
      >Layer name<input
        :key="`${e.session()}-${active.id}`"
        :value="active.name"
        maxlength="100"
        @change="
          e.rename(active.id, ($event.target as HTMLInputElement).value)
        "
    /></label>
    <nav>
      <button title="Add layer" @click="attempt(() => e.addLayer())">
        <Plus /></button
      ><button title="Duplicate layer" @click="attempt(() => e.duplicate())">
        <Copy /></button
      ><button
        title="Move up"
        :disabled="index === layers.length - 1"
        @click="e.reorder(index + 1)"
      >
        <ArrowUp /></button
      ><button
        title="Move down"
        :disabled="!index"
        @click="e.reorder(index - 1)"
      >
        <ArrowDown /></button
      ><button title="Merge down" :disabled="!index" @click="merge">
        <Merge /></button
      ><button
        title="Delete layer"
        :disabled="layers.length === 1 || active.locked"
        @click="remove"
      >
        <Trash2 />
      </button>
    </nav>
    <details>
      <summary>Unavailable</summary>
      <button disabled v-for="t in ['Group', 'Mask', 'Clip']" :key="t">
        {{ t }}
      </button>
    </details></template
  >
</template>
