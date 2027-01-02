<script setup lang="ts">
import { computed } from 'vue'
import { Brush, History, Layers, Palette, X } from 'lucide-vue-next'
import {
  documentMeta,
  engine,
  revision,
  sessionChanges,
} from '../../../session/studio-session'
import { inspectorOnLeft, inspectorWidth } from '../../../shared/preferences'
import BrushPanel from './panels/BrushPanel.vue'
import type { CanvasView } from '../composables/use-canvas-view'
import CanvasNavigator from './CanvasNavigator.vue'
import ColorPanel from './panels/ColorPanel.vue'
import LayerPanel from './panels/LayerPanel.vue'
import { stepText } from '../domain/step-text'
import ViewControls from './ViewControls.vue'

type PanelName = 'Brushes' | 'Colors' | 'Layers' | 'History'

const MIN_WIDTH = 260
const MAX_WIDTH = 420

defineProps<{
  panel: PanelName
  resizable: boolean
  view: CanvasView
  drawing: boolean
}>()
const emit = defineEmits<{ select: [panel: PanelName]; close: [] }>()

const panels = { Brushes: Brush, Colors: Palette, Layers, History }

const preview = computed(() => {
  void revision.value
  void sessionChanges.value
  return engine.value?.preview()
})
const steps = computed(() => {
  void revision.value
  void sessionChanges.value
  return (engine.value?.steps() ?? []).map(stepText)
})

function resize(width: number) {
  inspectorWidth.value = Math.max(MIN_WIDTH, Math.min(width, MAX_WIDTH))
}
function startDrag(event: PointerEvent) {
  ;(event.target as HTMLElement).setPointerCapture(event.pointerId)
}
function drag(event: PointerEvent) {
  if (!(event.target as HTMLElement).hasPointerCapture(event.pointerId)) return
  resize(inspectorOnLeft.value ? event.clientX : innerWidth - event.clientX)
}
</script>

<template>
  <aside :style="{ width: inspectorWidth + 'px' }" aria-label="Inspector">
    <div
      class="handle"
      v-if="resizable"
      role="separator"
      aria-label="Inspector width"
      aria-orientation="vertical"
      :aria-valuenow="inspectorWidth"
      :aria-valuemin="MIN_WIDTH"
      :aria-valuemax="MAX_WIDTH"
      tabindex="0"
      @keydown.left="resize(inspectorWidth + 10)"
      @keydown.right="resize(inspectorWidth - 10)"
      @pointerdown="startDrag"
      @pointermove="drag"
    />
    <nav aria-label="Panels">
      <button
        v-for="(icon, name) in panels"
        :key="name"
        :title="name + ' panel'"
        :aria-pressed="panel === name"
        @click="emit('select', name)"
      >
        <component :is="icon" /></button
      ><button class="end" title="Close inspector" @click="emit('close')">
        <X />
      </button>
    </nav>
    <div class="inspector-body">
      <h3>{{ panel }}</h3>
      <BrushPanel v-if="panel === 'Brushes'" /><LayerPanel
        v-else-if="panel === 'Layers'"
      /><ColorPanel v-else-if="panel === 'Colors'" />
      <template v-else
        ><p>Last 12 steps</p>
        <ol>
          <li v-for="(text, i) in steps" :key="i">{{ i + 1 }} · {{ text }}</li>
        </ol></template
      >
      <details open class="navigator">
        <summary>Navigator</summary>
        <CanvasNavigator
          v-if="documentMeta"
          :view="view"
          :canvas="documentMeta"
          :preview="preview"
          :disabled="drawing"
        />
        <ViewControls :view="view" :disabled="drawing" />
      </details>
    </div>
  </aside>
</template>
