<script setup lang="ts">
import { ref, onMounted, onUnmounted, computed, nextTick, watch } from 'vue'
import {
  Menu,
  Undo2,
  Redo2,
  Maximize,
  Minimize,
  Download,
  PenTool,
  Pencil,
  Brush,
  Wind,
  Eraser,
  Pipette,
  Hand,
  ZoomIn,
  ZoomOut,
  PanelRight,
  Layers as LayersIcon,
  Palette,
  History,
  Ellipsis,
  X,
  Plus,
  Scan,
} from 'lucide-vue-next'
import { DrawingEngine } from '../../editor/engine/drawing-engine'
import { loadWasmBrush } from '../../editor/brush/wasm-brush'
import { ENGINE_MISSING_MESSAGE } from '../../session/open-requests'
import { useInput } from './canvas-input'
import { useEditorStore } from './tool-settings-store'
import { side, left } from '../../shared/preferences'
import {
  engine,
  doc,
  documentChanged,
  sessionChanged,
  session,
  modal,
  status,
  cloudStatus,
  revision,
  tell,
  busy,
  memoryChanges,
} from '../../session/studio-session'
import BrushPanel from './panels/BrushPanel.vue'
import Layers from './panels/LayerPanel.vue'
import Colors from './panels/ColorPanel.vue'
const props = defineProps<{
  tabs: { id: string; title: string }[]
  visible: boolean
}>()
const emit = defineEmits<{
  switch: [id: string]
  export: []
  close: [id: string]
}>()
const s = useEditorStore(),
  area = ref<HTMLElement>(),
  canvas = ref<HTMLCanvasElement>(),
  focus = ref(false),
  mode = ref('Canvas 2D')
const input = useInput(area)
const tabStrip = ref<HTMLElement>()
watch(
  () => [doc.value?.id, props.visible, props.tabs.length],
  () =>
    tabStrip.value
      ?.querySelector('.current')
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest' }),
  { flush: 'post' },
)
const tools = {
  brush: Brush,
  eraser: Eraser,
  picker: Pipette,
  hand: Hand,
  zoom: ZoomIn,
  pen: PenTool,
  pencil: Pencil,
  airbrush: Wind,
}
const panels = { Brushes: Brush, Colors: Palette, Layers: LayersIcon, History }
const panel = ref<keyof typeof panels>('Layers')
const preview = computed(() => {
  void revision.value
  void session.value
  return engine.value?.preview()
})
const media = matchMedia('(max-width: 1050px)')
const narrow = ref(media.matches),
  show = ref(!narrow.value)
function layout() {
  narrow.value = media.matches
  show.value = !narrow.value
}
function toggle(t: keyof typeof panels) {
  show.value = !show.value || panel.value !== t
  panel.value = t
}
function resize(value: number) {
  side.value = Math.max(260, Math.min(value, 420))
}
function ifDrag(ev: PointerEvent) {
  if ((ev.target as HTMLElement).hasPointerCapture(ev.pointerId))
    resize(left.value ? ev.clientX : innerWidth - ev.clientX)
}
function key(ev: KeyboardEvent) {
  if (props.visible) {
    if (ev.key === 'Escape' && narrow.value) show.value = false
    input.shortcuts(ev, focus, () => emit('export'))
  }
}
onMounted(() => {
  window.addEventListener('keydown', key)
  media.addEventListener('change', layout)
  let e: DrawingEngine
  try {
    e = new DrawingEngine(canvas.value!)
  } catch (error) {
    // The library keeps working; opening a document repeats this message.
    console.warn('Inkspace drawing engine unavailable.', error)
    tell(ENGINE_MISSING_MESSAGE)
    return
  }
  engine.value = e
  e.onDocumentChange = documentChanged
  e.onSessionChange = (change) => {
    sessionChanged(change)
    if (change === 'brush-mode')
      mode.value = e.brushMode() === 'wasm' ? 'Rust / WASM' : 'Canvas 2D'
  }
  e.onNotice = tell
  e.onMemoryChange = () => memoryChanges.value++
  void loadWasmBrush().then((brush) => {
    if (!e.disposed) e.setRasterBrush(brush)
  })
})
onUnmounted(() => {
  window.removeEventListener('keydown', key)
  media.removeEventListener('change', layout)
  engine.value?.dispose()
  engine.value = undefined
})
watch(modal, () => input.finish())
const info = computed(() => {
  void revision.value
  void session.value
  return {
    undo: engine.value?.canUndo(),
    redo: engine.value?.canRedo(),
    history: engine.value?.strokes(),
  }
})
defineExpose({
  finish: input.finish,
  async fit() {
    if (narrow.value) show.value = false
    await nextTick()
    requestAnimationFrame(() => requestAnimationFrame(input.fit))
  },
})
</script>
<template>
  <main class="studio" :class="{ focus, flipped: left }" :aria-busy="busy">
    <header class="appbar">
      <button title="Studio menu" @click="modal = 'Studio menu'">
        <img src="/ink.svg" alt="" /><Menu />
      </button>
      <nav ref="tabStrip" class="tabs" aria-label="Open documents">
        <div
          v-for="t in tabs"
          :key="t.id"
          :class="{ current: t.id === doc?.id }"
        >
          <button
            @click="emit('switch', t.id)"
            :title="t.title"
            :aria-pressed="t.id === doc?.id"
          >
            <span>{{ t.title }}</span></button
          ><button
            :aria-label="'Close ' + t.title"
            class="tab-close"
            :title="'Close ' + t.title"
            @click="emit('close', t.id)"
          >
            <X />
          </button>
        </div>
      </nav>
      <button class="desktop" title="New canvas" @click="modal = 'New canvas'">
        <Plus />
      </button>
      <button
        title="Undo"
        :disabled="!info.undo"
        @click="engine?.undo().catch(tell)"
      >
        <Undo2 /></button
      ><button
        title="Redo"
        :disabled="!info.redo"
        @click="engine?.redo().catch(tell)"
      >
        <Redo2 />
      </button>
      <button title="Canvas mode" @click="focus = true"><Maximize /></button
      ><button
        title="Export artwork"
        class="primary"
        @click="modal = 'Export artwork'"
      >
        <Download /><span class="desktop">Export</span>
      </button>
    </header>
    <header class="context">
      <button
        title="Colors"
        :aria-expanded="show && panel === 'Colors'"
        @click="toggle('Colors')"
      >
        <i :style="{ background: s.color }" /></button
      ><button
        title="Brushes"
        :aria-expanded="show && panel === 'Brushes'"
        @click="toggle('Brushes')"
      >
        <Brush />
      </button>
      <label
        >Size<input
          type="range"
          min="1"
          max="300"
          v-model.number="s.size"
        /><output>{{ s.size }}px</output></label
      >
      <label
        >Opacity<input type="range" v-model.number="s.opacity" /><output
          >{{ s.opacity }}%</output
        ></label
      >
      <label class="desktop"
        >Smoothing<input type="range" v-model.number="s.stabilize" /><output>{{
          s.stabilize
        }}</output></label
      >
      <button
        class="desktop end"
        title="Toggle inspector"
        :aria-pressed="show"
        @click="show = !show"
      >
        <PanelRight />
      </button>
      <button
        class="mobile end"
        title="Layers"
        :aria-expanded="show && panel === 'Layers'"
        @click="toggle('Layers')"
      >
        <LayersIcon />
      </button>
    </header>
    <div class="bench">
      <nav class="rail">
        <button
          v-for="(icon, key) in tools"
          :key="key"
          :title="key"
          :aria-pressed="s.tool === key"
          @click="input.choose(key)"
        >
          <component :is="icon" /></button
        ><button title="All tools" @click="modal = 'Tools'">
          <Ellipsis />
        </button>
      </nav>
      <div
        class="viewport"
        ref="area"
        @pointerdown="input.down"
        @pointermove="input.move"
        @pointerup="input.up"
        @lostpointercapture.self="input.up"
        @pointercancel="input.up"
        @wheel.prevent="input.zoom(s.zoom * ($event.deltaY > 0 ? 0.9 : 1.1))"
      >
        <canvas
          ref="canvas"
          aria-label="Artwork"
          :style="{
            width: ((doc?.width || 1) * s.zoom) / 100 + 'px',
            transform:
              'translate(' + input.x.value + 'px,' + input.y.value + 'px)',
            cursor:
              s.tool === 'hand'
                ? 'grab'
                : s.tool === 'zoom'
                  ? 'zoom-in'
                  : 'crosshair',
          }"
        />
      </div>
      <button
        class="exit"
        v-if="focus"
        title="Exit canvas mode"
        @click="focus = false"
      >
        <Minimize />
      </button>
      <Transition name="slide"
        ><aside
          v-if="show && !focus && doc"
          :style="{ width: side + 'px' }"
          aria-label="Inspector"
        >
          <div
            class="handle"
            v-if="!narrow"
            role="separator"
            aria-label="Inspector width"
            aria-orientation="vertical"
            :aria-valuenow="side"
            aria-valuemin="260"
            aria-valuemax="420"
            tabindex="0"
            @keydown.left="resize(side + 10)"
            @keydown.right="resize(side - 10)"
            @pointerdown="
              ($event.target as HTMLElement).setPointerCapture($event.pointerId)
            "
            @pointermove="ifDrag($event)"
          />
          <nav>
            <button
              v-for="(icon, t) in panels"
              :key="t"
              :title="t + ' panel'"
              :aria-pressed="panel === t"
              @click="toggle(t)"
            >
              <component :is="icon" /></button
            ><button class="end" title="Close inspector" @click="show = false">
              <X />
            </button>
          </nav>
          <div class="inspector-body">
            <h3>{{ panel }}</h3>
            <BrushPanel v-if="panel === 'Brushes'" /><Layers
              v-else-if="panel === 'Layers'"
            /><Colors v-else-if="panel === 'Colors'" />
            <template v-else
              ><p>Last 12 strokes</p>
              <ol>
                <li v-for="(name, i) in info.history" :key="i">
                  {{ i + 1 }} · Stroke on {{ name }}
                </li>
              </ol></template
            >
            <details open class="navigator">
              <summary>Navigator</summary>
              <button title="Fit artwork" @click="input.fit">
                <img alt="Canvas preview" :src="preview" />
              </button>
            </details>
          </div></aside
      ></Transition>
    </div>
    <footer class="status">
      <span class="desktop"
        >{{ doc?.width }} × {{ doc?.height }} px · {{ s.tool }} ·
        {{ mode }}</span
      ><button title="Zoom out" @click="input.zoom(s.zoom * 0.8)">
        <ZoomOut /></button
      ><output>{{ s.zoom }}%</output
      ><button title="Zoom in" @click="input.zoom(s.zoom * 1.25)">
        <ZoomIn /></button
      ><button title="Fit canvas" @click="input.fit"><Scan /></button
      ><span class="end" role="status">{{ status }}</span
      ><button @click="modal = 'Mock cloud'">{{ cloudStatus }}</button>
    </footer>
  </main>
</template>
