<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, shallowRef } from 'vue'
import {
  Brush, Eraser, Undo2, Redo2, Download, Upload, CloudUpload, CloudDownload,
  Layers3, Plus, Trash2, Eye, EyeOff, ChevronDown, HardDriveDownload,
  LogIn, LogOut, X, FolderOpen, CheckCircle2, AlertTriangle, CircleHelp,
  ZoomIn, ZoomOut, RotateCcw, PencilLine, Wifi, WifiOff,
} from 'lucide-vue-next'
import { useEditorStore } from './stores/editor'
import { DrawingEngine } from './editor/engine'
import { loadWasmBrush } from './editor/wasm-brush'
import { blankDocument, type DrawingDocument, type LayerInfo } from './editor/model'
import { loadLatest, packDocument, saveLocal, unpackDocument } from './lib/projects'
import { authenticate, cloudProjects, currentSessionEmail, downloadCloud, setSession, uploadCloud, type CloudProject } from './lib/cloud'

const controls = useEditorStore()
const surface = ref<HTMLCanvasElement | null>(null)
const inputFile = ref<HTMLInputElement | null>(null)
const engine = shallowRef<DrawingEngine | null>(null)
const project = ref<DrawingDocument>(blankDocument())
const layers = ref<LayerInfo[]>([])
const activeLayer = ref('')
const ready = ref(false)
const apiOnline = ref(false)
const brushMode = ref('Canvas 2D fallback')
const saveLabel = ref('Opening studio...')
const notice = ref('')
const authOpen = ref(false)
const cloudOpen = ref(false)
const accountEmail = ref(currentSessionEmail())
const authMode = ref<'login' | 'register'>('login')
const emailInput = ref('')
const passwordInput = ref('')
const busy = ref(false)
const cloudItems = ref<CloudProject[]>([])
const isDrawing = ref(false)
let autosaveTimer: number | undefined
let savedRevision = 0
let revision = 0
let flushing: Promise<void> | null = null
let notificationTimer: number | undefined
let activePointerId: number | null = null

const selectedLayer = computed(() => layers.value.find(layer => layer.id === activeLayer.value))
const zoomStyle = computed(() => ({
  width: `${project.value.width * controls.zoom / 100}px`,
  height: `${project.value.height * controls.zoom / 100}px`,
}))

function message(value: string) {
  notice.value = value
  window.clearTimeout(notificationTimer)
  notificationTimer = window.setTimeout(() => { notice.value = '' }, 4500)
}
function errorMessage(error: unknown) {
  message(error instanceof Error ? error.message : 'Something went wrong')
}
function refreshLayers() {
  layers.value = engine.value?.list() ?? []
  activeLayer.value = engine.value?.activeLayerId() ?? ''
}
function markDirty() {
  revision++
  saveLabel.value = 'Unsaved changes'
  window.clearTimeout(autosaveTimer)
  autosaveTimer = window.setTimeout(() => { void flushLocal() }, 1400)
}
async function flushLocal() {
  window.clearTimeout(autosaveTimer)
  if (!engine.value || !ready.value) return
  if (flushing) return flushing
  flushing = (async () => {
    try {
      while (savedRevision < revision) {
        const target = revision
        const snapshot = engine.value!.serialize({ id: project.value.id, cloudId: project.value.cloudId, title: project.value.title })
        await saveLocal(snapshot, packDocument(snapshot))
        savedRevision = target
      }
      saveLabel.value = 'Saved on this device'
    } catch (error) {
      saveLabel.value = 'Local save failed'
      errorMessage(error)
    }
  })().finally(() => {
    flushing = null
    if (savedRevision < revision && ready.value) {
      // Preserve dirty state; next manual save or edit will retry.
      saveLabel.value = 'Unsaved changes'
    }
  })
  return flushing
}
async function openDocument(doc: DrawingDocument, fromLocal = false) {
  if (!engine.value) return
  await engine.value.open(doc)
  project.value = doc
  refreshLayers()
  revision = fromLocal ? 0 : 1
  savedRevision = 0
  ready.value = true
  if (!fromLocal) await flushLocal()
  else saveLabel.value = 'Recovered from this device'
}
async function startProject() {
  await flushLocal()
  try {
    await openDocument(blankDocument())
    message('Created a new illustration')
  } catch (error) { errorMessage(error) }
}

function beginStroke(event: PointerEvent) {
  if (!engine.value || activePointerId !== null) return
  // The initial editor intentionally ignores touch input to avoid palm-induced strokes.
  if (event.pointerType === 'touch') return
  const eraserButton = event.pointerType === 'pen' && (event.button === 5 || (event.buttons & 32) !== 0)
  const started = engine.value.begin(event, {
    color: controls.color,
    size: controls.size,
    opacity: controls.opacity,
    stabilize: controls.stabilize,
    eraser: eraserButton || controls.tool === 'eraser',
  })
  if (!started) return
  activePointerId = event.pointerId
  isDrawing.value = true
  try { (event.target as HTMLElement).setPointerCapture(event.pointerId) } catch { /* may fail after blur */ }
}
function moveStroke(event: PointerEvent) {
  if (activePointerId === event.pointerId) engine.value?.move(event)
}
function finishStroke(event?: PointerEvent | Event) {
  if (event instanceof PointerEvent && activePointerId !== event.pointerId) return
  if (!isDrawing.value) return
  engine.value?.end()
  activePointerId = null
  isDrawing.value = false
}
function onEngineChange() { refreshLayers(); markDirty() }

async function undo() { try { await engine.value?.undo() } catch (e) { errorMessage(e) } }
async function redo() { try { await engine.value?.redo() } catch (e) { errorMessage(e) } }
function addLayer() { try { engine.value?.addLayer() } catch (e) { errorMessage(e) } }
function removeLayer() { try { engine.value?.removeLayer(activeLayer.value) } catch (e) { errorMessage(e) } }
function changeActive(id: string) { engine.value?.setActive(id); refreshLayers() }
function changeVisibility(layer: LayerInfo) { engine.value?.setVisibility(layer.id, !layer.visible) }
function onOpacityInput(event: Event) {
  engine.value?.setOpacity(activeLayer.value, Number((event.target as HTMLInputElement).value) / 100)
}
function setZoom(delta: number) { controls.zoom = Math.max(25, Math.min(250, controls.zoom + delta)) }
function download(data: Blob | string, filename: string) {
  const url = typeof data === 'string' ? data : URL.createObjectURL(data)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  if (typeof data !== 'string') window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}
function fileBase() { return (project.value.title.trim() || 'untitled').replace(/[^a-z0-9_-]+/gi, '-').slice(0, 55) }
function exportPNG() {
  try { if (engine.value) download(engine.value.exportDataURL(), `${fileBase()}.png`) }
  catch (e) { errorMessage(e) }
}
async function exportProject() {
  try {
    if (!engine.value) return
    await flushLocal()
    download(packDocument(engine.value.serialize(project.value)), `${fileBase()}.inkproj`)
  } catch (e) { errorMessage(e) }
}
async function importProject(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  try {
    await flushLocal()
    const doc = await unpackDocument(file)
    // Import creates a separate local project rather than overwriting an existing one.
    doc.id = crypto.randomUUID()
    delete doc.cloudId
    await openDocument(doc)
    message('Editable project imported')
  } catch (e) { errorMessage(e) }
}
function keyDown(event: KeyboardEvent) {
  const target = event.target as HTMLElement
  if (['INPUT', 'TEXTAREA'].includes(target.tagName) || target.isContentEditable) return
  const ctrl = event.ctrlKey || event.metaKey
  if (ctrl && event.key.toLowerCase() === 'z') {
    event.preventDefault()
    void (event.shiftKey ? redo() : undo())
  } else if (ctrl && event.key.toLowerCase() === 'y') {
    event.preventDefault(); void redo()
  } else if (ctrl && event.key.toLowerCase() === 's') {
    event.preventDefault(); void exportProject()
  } else if (!ctrl && event.key.toLowerCase() === 'b') controls.tool = 'brush'
  else if (!ctrl && event.key.toLowerCase() === 'e') controls.tool = 'eraser'
}

async function submitAuth() {
  busy.value = true
  try {
    const response = await authenticate(authMode.value, emailInput.value, passwordInput.value)
    setSession(response)
    accountEmail.value = response.email
    authOpen.value = false
    passwordInput.value = ''
    message('Signed in. Cloud saving is now available.')
  } catch (error) { errorMessage(error) }
  finally { busy.value = false }
}
function signOut() {
  setSession(null)
  accountEmail.value = null
  cloudOpen.value = false
  message('Signed out. Local editing remains available.')
}
async function saveCloud() {
  if (!accountEmail.value) { authOpen.value = true; return }
  if (!engine.value) return
  busy.value = true
  try {
    await flushLocal()
    const file = packDocument(engine.value.serialize(project.value))
    const saved = await uploadCloud(project.value.title, file, project.value.cloudId)
    project.value.cloudId = saved.id
    markDirty()
    await flushLocal()
    message('Project saved to the cloud')
  } catch (error) { errorMessage(error) }
  finally { busy.value = false }
}
async function showCloud() {
  if (!accountEmail.value) { authOpen.value = true; return }
  busy.value = true
  try {
    cloudItems.value = await cloudProjects()
    cloudOpen.value = true
  } catch (error) { errorMessage(error) }
  finally { busy.value = false }
}
async function loadCloud(entry: CloudProject) {
  busy.value = true
  try {
    await flushLocal()
    const blob = await downloadCloud(entry.id)
    const doc = await unpackDocument(blob)
    doc.cloudId = entry.id
    await openDocument(doc)
    cloudOpen.value = false
    message(`Opened ${entry.title}`)
  } catch (error) { errorMessage(error) }
  finally { busy.value = false }
}

onMounted(async () => {
  if (!surface.value) return
  try {
    engine.value = new DrawingEngine(surface.value)
    const recent = await loadLatest().catch(() => null)
    await openDocument(recent ?? blankDocument(), Boolean(recent))
    engine.value.onChange = onEngineChange
    refreshLayers()
    const wasmBrush = await loadWasmBrush()
    if (wasmBrush) {
      engine.value.setRasterBrush(wasmBrush)
      brushMode.value = 'Rust / WebAssembly'
    }
  } catch (error) {
    ready.value = true
    saveLabel.value = 'Could not initialize canvas'
    errorMessage(error)
  }
  void fetch('/api/health').then(r => { apiOnline.value = r.ok }).catch(() => { apiOnline.value = false })
  window.addEventListener('keydown', keyDown)
  window.addEventListener('blur', finishStroke)
})
onUnmounted(() => {
  window.removeEventListener('keydown', keyDown)
  window.removeEventListener('blur', finishStroke)
  window.clearTimeout(autosaveTimer)
  window.clearTimeout(notificationTimer)
})
</script>

<template>
  <div class="studio">
    <header class="topbar">
      <div class="brand"><div class="brand-mark"><PencilLine :size="19" :stroke-width="2.2" /></div><span>inkspace<span class="brand-dot">.</span></span></div>
      <div class="topbar-divider" />
      <div class="document-area">
        <input v-model="project.title" class="document-name" aria-label="Document name" maxlength="120" @input="markDirty" />
        <span class="document-dimensions">{{ project.width }} × {{ project.height }} px</span>
      </div>
      <div class="top-actions">
        <span class="save-status"><CheckCircle2 v-if="saveLabel.includes('Saved') || saveLabel.includes('Recovered')" :size="13"/><span v-else class="status-pulse"/> {{ saveLabel }}</span>
        <button class="subtle-btn" title="New project" @click="startProject"><Plus :size="16" /><span class="hide-small">New</span></button>
        <button class="subtle-btn" title="Import native project" @click="inputFile?.click()"><Upload :size="16" /><span class="hide-small">Open</span></button>
        <button class="subtle-btn" title="Download editable project" @click="exportProject"><HardDriveDownload :size="16" /><span class="hide-small">Project</span></button>
        <button class="primary-btn" :disabled="busy || !ready" @click="saveCloud"><CloudUpload :size="16"/><span class="hide-small">Save to cloud</span></button>
        <button class="account-btn" :title="accountEmail ?? 'Sign in'" @click="accountEmail ? showCloud() : (authOpen = true)"><CloudDownload v-if="accountEmail" :size="17"/><LogIn v-else :size="17" /></button>
      </div>
    </header>

    <div class="workbench">
      <aside class="tool-rail">
        <div class="rail-heading">TOOLS</div>
        <button :class="['tool-btn', { selected: controls.tool === 'brush' }]" title="Brush (B)" aria-label="Brush" @click="controls.tool = 'brush'"><Brush :size="20" /></button>
        <button :class="['tool-btn', { selected: controls.tool === 'eraser' }]" title="Eraser (E)" aria-label="Eraser" @click="controls.tool = 'eraser'"><Eraser :size="20" /></button>
        <div class="rail-separator" />
        <button class="tool-btn" title="Undo (Ctrl+Z)" :disabled="!engine?.canUndo()" @click="undo"><Undo2 :size="20" /></button>
        <button class="tool-btn" title="Redo (Ctrl+Shift+Z)" :disabled="!engine?.canRedo()" @click="redo"><Redo2 :size="20" /></button>
        <div class="rail-spacer" />
        <button class="tool-btn" title="Export flattened PNG" aria-label="Export PNG" @click="exportPNG"><Download :size="19" /></button>
      </aside>

      <main class="main-editor">
        <div class="editor-toolbar">
          <div class="toolbar-group"><span class="muted-label">BRUSH</span><span class="tool-name">{{ controls.tool === 'brush' ? 'Round pen' : 'Soft eraser' }}</span><ChevronDown :size="14" class="muted-icon" /></div>
          <div class="toolbar-divider" />
          <div class="toolbar-group brush-control"><span class="muted-label">SIZE</span><input v-model.number="controls.size" type="range" min="1" max="120" aria-label="Brush size" /><span class="number-display">{{ controls.size }} px</span></div>
          <div class="toolbar-divider" />
          <div class="toolbar-group brush-control"><span class="muted-label">OPACITY</span><input v-model.number="controls.opacity" type="range" min="1" max="100" aria-label="Brush opacity" /><span class="number-display">{{ controls.opacity }}%</span></div>
          <div class="toolbar-divider" />
          <div class="toolbar-group stabilize-control"><span class="muted-label">STABILIZE</span><input v-model.number="controls.stabilize" type="range" min="0" max="85" aria-label="Stabilization" /></div>
          <div class="toolbar-end"><input v-model="controls.color" class="color-well" type="color" aria-label="Brush color" title="Brush color"/><span class="hex-color">{{ controls.color.toUpperCase() }}</span></div>
        </div>

        <div class="canvas-stage">
          <div class="canvas-inner">
            <div class="canvas-shadow" :style="zoomStyle">
              <canvas ref="surface" class="drawing-canvas" :style="zoomStyle" aria-label="Drawing canvas" @contextmenu.prevent @pointerdown="beginStroke" @pointermove="moveStroke" @pointerup="finishStroke" @pointercancel="finishStroke" @lostpointercapture="finishStroke" />
            </div>
            <span class="canvas-label">ARTBOARD · {{ project.title }}</span>
          </div>
        </div>

        <footer class="editor-footer">
          <div class="footer-left"><span :class="['connection-dot', { offline: !apiOnline }]" />{{ apiOnline ? 'API connected' : 'Offline drawing available' }}<span class="footer-separator">·</span> {{ brushMode }} <span class="footer-separator">·</span> {{ layers.length }} {{ layers.length === 1 ? 'layer' : 'layers' }}</div>
          <div class="footer-right"><button class="zoom-btn" @click="setZoom(-25)"><ZoomOut :size="15" /></button><span class="zoom-number">{{ controls.zoom }}%</span><button class="zoom-btn" @click="setZoom(25)"><ZoomIn :size="15" /></button><button class="zoom-btn" title="Reset zoom" @click="controls.zoom = 100"><RotateCcw :size="14" /></button></div>
        </footer>
      </main>

      <aside class="right-panel">
        <div class="panel-top"><span class="panel-title"><Layers3 :size="15"/> LAYERS</span><div class="panel-actions"><button title="Add layer" @click="addLayer"><Plus :size="17" /></button><button title="Delete selected layer" :disabled="layers.length < 2" @click="removeLayer"><Trash2 :size="16" /></button></div></div>
        <div class="layer-controls"><div class="layer-blend">Normal <ChevronDown :size="13" /></div><span>Opacity</span><input type="range" min="0" max="100" :value="Math.round((selectedLayer?.opacity ?? 1) * 100)" aria-label="Layer opacity" @input="onOpacityInput" /><span class="layer-percent">{{ Math.round((selectedLayer?.opacity ?? 1) * 100) }}%</span></div>
        <div class="layer-list">
          <div v-for="layer in [...layers].reverse()" :key="layer.id" :class="['layer-item', { active: layer.id === activeLayer }]" @click="changeActive(layer.id)">
            <button class="layer-eye" :title="layer.visible ? 'Hide layer' : 'Show layer'" @click.stop="changeVisibility(layer)"><Eye v-if="layer.visible" :size="15"/><EyeOff v-else :size="15"/></button>
            <div class="layer-thumb"><span class="thumb-drawing">✎</span></div>
            <div class="layer-name"><span>{{ layer.name }}</span><small>{{ layer.visible ? 'Raster layer' : 'Hidden' }}</small></div>
          </div>
        </div>
        <div class="panel-bottom"><button class="add-layer" @click="addLayer"><Plus :size="15" /> Add raster layer</button></div>
        <div class="right-divider" />
        <div class="panel-top"><span class="panel-title">COLOR</span><span class="panel-hint">FG</span></div>
        <div class="color-panel"><input v-model="controls.color" type="color" class="color-square" aria-label="Foreground color"/><div><strong>{{ controls.color.toUpperCase() }}</strong><span>Foreground color</span></div></div>
        <div class="swatches"><button v-for="swatch in ['#e9c4ae','#333b62','#bc6b7e','#e2ae63','#77a6a0','#8d80c5','#252a33','#ffffff']" :key="swatch" :style="{background:swatch}" :aria-label="`Choose ${swatch}`" @click="controls.color = swatch"/></div>
        <div class="right-divider" />
        <div class="help-panel"><CircleHelp :size="16"/><div><strong>Tablet ready</strong><span>Use a Wacom, XP-Pen, Huion, or mouse. Pressure changes brush size when supported.</span></div></div>
      </aside>
    </div>

    <input ref="inputFile" hidden type="file" accept=".inkproj,application/zip" @change="importProject" />
    <div v-if="notice" class="toast"><AlertTriangle :size="16"/> {{ notice }} <button aria-label="Dismiss notification" @click="notice = ''"><X :size="15"/></button></div>

    <div v-if="authOpen" class="modal-backdrop" @click.self="authOpen = false">
      <form class="modal-card" @submit.prevent="submitAuth"><button type="button" class="modal-close" aria-label="Close" @click="authOpen = false"><X :size="19"/></button>
        <div class="modal-symbol"><CloudUpload :size="22"/></div>
        <h2>{{ authMode === 'login' ? 'Welcome back' : 'Create your account' }}</h2>
        <p>Sync your editable projects to your private cloud storage. Drawing works offline without an account.</p>
        <label>Email <input v-model="emailInput" type="email" required autocomplete="email" placeholder="artist@example.com" /></label>
        <label>Password <input v-model="passwordInput" type="password" required minlength="8" :autocomplete="authMode === 'login' ? 'current-password' : 'new-password'" placeholder="At least 8 characters" /></label>
        <button type="submit" class="submit-btn" :disabled="busy">{{ busy ? 'Connecting...' : authMode === 'login' ? 'Sign in' : 'Create account' }}</button>
        <button type="button" class="switch-auth" @click="authMode = authMode === 'login' ? 'register' : 'login'">{{ authMode === 'login' ? 'New here? Create an account' : 'Already have an account? Sign in' }}</button>
      </form>
    </div>

    <div v-if="cloudOpen" class="modal-backdrop" @click.self="cloudOpen = false"><div class="modal-card cloud-card"><button class="modal-close" title="Close" @click="cloudOpen = false"><X :size="19"/></button>
      <div class="modal-symbol"><FolderOpen :size="22"/></div><h2>Your cloud projects</h2><p>Signed in as {{ accountEmail }}. Select a project to open it on this device.</p>
      <div v-if="cloudItems.length" class="cloud-list"><button v-for="entry in cloudItems" :key="entry.id" :disabled="busy" @click="loadCloud(entry)"><span class="cloud-file-icon"><Layers3 :size="18"/></span><span><strong>{{ entry.title }}</strong><small>{{ new Date(entry.updatedAt).toLocaleString() }} · {{ (entry.sizeBytes / 1024).toFixed(0) }} KB</small></span><ChevronDown :size="15" class="cloud-chevron" /></button></div>
      <div v-else class="empty-cloud"><CloudUpload :size="24"/><span>No cloud projects yet. Use “Save to cloud” to upload this illustration.</span></div>
      <button class="signout-btn" @click="signOut"><LogOut :size="16"/> Sign out</button>
    </div></div>
  </div>
</template>
