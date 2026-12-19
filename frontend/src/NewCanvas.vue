<script setup lang="ts">
import { computed, ref, reactive, nextTick, onMounted, onUnmounted } from 'vue'
import {
  Search,
  Check,
  TriangleAlert,
  RectangleHorizontal,
  RectangleVertical,
  ArrowLeftRight,
  Link2,
  Unlink2,
  BookmarkPlus,
  Pencil,
  Trash2,
  ChevronDown,
} from 'lucide-vue-next'
import { MAX_DIMENSION } from './editor/model'
import {
  catalog,
  categories,
  resolutions,
  units,
  convert,
  inspect,
  ratio,
  type Unit,
  type Category,
  type Preset,
  type CanvasSetup,
} from './editor/canvas'
import { busy, tell } from './lib/studio'
import './creation.css'

const emit = defineEmits<{
  submit: [
    title: string,
    width: number,
    height: number,
    setup: CanvasSetup,
    used: () => void,
  ]
  close: []
}>()
const name = ref('Untitled illustration'),
  category = ref<Category>('Illustration'),
  query = ref('')
const draft = reactive({ ...catalog[0] }),
  selected = ref(draft.id),
  lock = ref(0)
const projectName = ref<HTMLInputElement>(),
  search = ref<HTMLInputElement>(),
  presetName = ref<HTMLInputElement>()
const expanded = ref(false),
  picker = ref<HTMLButtonElement>()
const mode = ref<'White' | 'Transparent' | 'Custom'>('White'),
  color = ref('#f7f4ee')
const bg = computed(() =>
  mode.value === 'White'
    ? '#ffffff'
    : mode.value === 'Transparent'
      ? 'transparent'
      : color.value,
)
const metrics = computed(() => inspect(draft))
const invalid = computed(
  () =>
    metrics.value.error || (!name.value.trim() ? 'Enter a project name.' : ''),
)
const customDpi = ref(false)
const inputDpi = ref<HTMLInputElement>()
const problem = ref('')
function read(key: string): Preset[] {
  try {
    const list = JSON.parse(localStorage.getItem(key) || '[]')
    if (Array.isArray(list))
      return list.filter(
        (p) =>
          p &&
          typeof p.id === 'string' &&
          typeof p.name === 'string' &&
          units.includes(p.unit) &&
          typeof p.background === 'string' &&
          /^(transparent|#[0-9a-f]{6})$/i.test(p.background) &&
          [p.width, p.height, p.dpi].every(Number.isFinite),
      )
  } catch {
    problem.value = 'Could not load presets from this browser.'
  }
  return []
}
const savedKey = 'ink-saved-presets',
  recentKey = 'ink-recent-presets'
const saved = ref(read(savedKey)),
  recent = ref(read(recentKey))
function store(key: string, items: Preset[]) {
  try {
    localStorage.setItem(key, JSON.stringify(items))
    return true
  } catch {
    problem.value =
      'Browser storage is unavailable. Preset changes were not saved.'
    return false
  }
}
const list = computed(() => {
  const term = query.value.trim().toLowerCase()
  if (!term)
    return category.value === 'Recent'
      ? recent.value
      : category.value === 'Saved Presets'
        ? saved.value
        : catalog.filter((p) => p.category === category.value)
  return [...catalog, ...saved.value].filter((p) =>
    [
      p.name,
      p.category,
      p.width + ' × ' + p.height,
      p.unit,
      ratio(p.width, p.height),
    ]
      .join(' ')
      .toLowerCase()
      .includes(term),
  )
})
const editor = ref<HTMLDialogElement>()
const operation = ref<'Save' | 'Rename' | 'Delete' | ''>(''),
  target = ref<Preset>(),
  label = ref('')
const labelError = computed(() =>
  saved.value.some(
    (p) =>
      p.id !== target.value?.id &&
      p.name.toLowerCase() === label.value.trim().toLowerCase(),
  )
    ? 'This name is already in use.'
    : '',
)
const match = computed(() =>
  [...catalog, ...saved.value, ...recent.value].find(
    (p) => p.id === selected.value,
  ),
)
function active(p: Preset) {
  return (
    selected.value === p.id &&
    draft.width === p.width &&
    draft.height === p.height &&
    draft.dpi === p.dpi &&
    draft.unit === p.unit &&
    bg.value === p.background
  )
}
const displayName = computed(() => match.value?.name || 'Custom size')
const comic = computed(() => draft.category === 'Comic & Manga')
function choose(p: Preset) {
  Object.assign(draft, p)
  selected.value = p.id
  lock.value = 0
  mode.value =
    p.background === 'transparent'
      ? 'Transparent'
      : p.background === '#ffffff'
        ? 'White'
        : 'Custom'
  if (mode.value === 'Custom') color.value = p.background
  customDpi.value = !resolutions.includes(p.dpi)
  if (expanded.value) {
    expanded.value = false
    nextTick(() => picker.value?.focus())
  }
}
function edit(axis: 'width' | 'height', e: Event) {
  const value = (e.target as HTMLInputElement).valueAsNumber
  draft[axis] = value
  selected.value = ''
  if (lock.value && value > 0) {
    const other = axis === 'width' ? value / lock.value : value * lock.value
    draft[axis === 'width' ? 'height' : 'width'] =
      draft.unit === 'px' ? Math.round(other) : Number(other.toFixed(8))
  }
}
function changeUnit(e: Event) {
  const unit = (e.target as HTMLSelectElement).value as Unit
  for (const k of ['width', 'height'] as const)
    draft[k] = convert(draft[k], draft.unit, unit, draft.dpi)
  draft.unit = unit
}
function resolution(e: Event) {
  const value = (e.target as HTMLSelectElement).value
  customDpi.value = value === 'custom'
  if (!customDpi.value) draft.dpi = Number(value)
  else nextTick(() => inputDpi.value?.select())
}
function swap() {
  const { width, height } = draft
  draft.width = height
  draft.height = width
  if (lock.value) lock.value = 1 / lock.value
  selected.value = ''
}
function manage(action: typeof operation.value, p?: Preset) {
  operation.value = action
  target.value = p
  label.value = p?.name || ''
  problem.value = ''
  nextTick(() => {
    editor.value?.showModal()
    presetName.value?.focus()
  })
}
function closeEditor() {
  editor.value?.close()
  operation.value = ''
}
function current(): Preset {
  return {
    ...draft,
    name: displayName.value,
    background: bg.value,
    id: selected.value || 'custom',
  }
}
function update() {
  const old = target.value
  if (operation.value === 'Delete' && old) {
    if (
      !store(
        savedKey,
        saved.value.filter((p) => p.id !== old.id),
      )
    )
      return
    saved.value = saved.value.filter((p) => p.id !== old.id)
    if (selected.value === old.id) selected.value = ''
  } else {
    if (!label.value.trim() || labelError.value) return
    const preset = {
      ...(old || current()),
      id: old?.id || crypto.randomUUID(),
      name: label.value.trim(),
    }
    const updated = old
      ? saved.value.map((p) => (p.id === old.id ? preset : p))
      : [preset, ...saved.value]
    if (!store(savedKey, updated)) return
    saved.value = updated
    if (!old) selected.value = preset.id
  }
  if (old) {
    const updated =
      operation.value === 'Delete'
        ? recent.value.filter((p) => p.id !== old.id)
        : recent.value.map((p) =>
            p.id === old.id ? { ...p, name: label.value.trim() } : p,
          )
    if (store(recentKey, updated)) recent.value = updated
  }
  closeEditor()
  category.value = 'Saved Presets'
  query.value = ''
  expanded.value = !!picker.value?.offsetWidth
  nextTick(() => {
    if (expanded.value) picker.value?.scrollIntoView({ block: 'nearest' })
  })
}
function submit() {
  if (invalid.value || busy.value || operation.value) return
  const preset = current()
  const { width, height } = metrics.value
  emit(
    'submit',
    name.value.trim(),
    width,
    height,
    { dpi: draft.dpi, background: bg.value },
    () => {
      const items = [
        preset,
        ...recent.value.filter(
          (p) =>
            !(
              p.id === preset.id &&
              p.width === preset.width &&
              p.height === preset.height &&
              p.unit === preset.unit &&
              p.dpi === preset.dpi &&
              p.background === preset.background
            ),
        ),
      ].slice(0, 8)
      if (!store(recentKey, items)) tell(problem.value)
    },
  )
}
function toggleList() {
  expanded.value = !expanded.value
  if (expanded.value) nextTick(() => search.value?.focus())
}
const paper = computed(() => {
  const { width: w, height: h } = metrics.value
  if (!Number.isFinite(w / h) || w < 1 || h < 1) return {}
  return {
    width: Math.min(100, (100 * w) / h) + '%',
    height: Math.min(100, (100 * h) / w) + '%',
    backgroundColor: bg.value,
  }
})
const touch = matchMedia('(pointer:coarse)').matches
function fitKeyboard() {
  const viewport = window.visualViewport
  const host = projectName.value?.closest('dialog')
  if (!host || !viewport || viewport.scale !== 1) return
  host.style.setProperty('--visible-height', viewport.height + 'px')
}
onMounted(() => {
  if (!touch) projectName.value?.select()
  fitKeyboard()
  window.visualViewport?.addEventListener('resize', fitKeyboard)
})
onUnmounted(() =>
  window.visualViewport?.removeEventListener('resize', fitKeyboard),
)
</script>
<template>
  <div class="maker">
    <div class="creation-scroll">
      <button
        class="preset-toggle"
        ref="picker"
        :aria-expanded="expanded"
        @click="toggleList"
      >
        Presets <strong>{{ displayName }}</strong><ChevronDown />
      </button>
      <div class="preset-library" :class="{ expanded }">
        <div class="preset-search">
          <Search /><input
            ref="search"
            v-model="query"
            type="search"
            aria-label="Search presets"
            placeholder="Search all presets"
          />
        </div>
        <select
          aria-label="Preset category"
          v-model="category"
          @change="query = ''"
        >
          <option v-for="group in categories" :key="group">{{ group }}</option>
        </select>
        <div class="preset-rows" role="group" aria-label="Canvas presets">
          <div v-for="(p, i) in list" :key="p.id + i" class="preset-line">
            <button
              type="button"
              :aria-label="p.name"
              :aria-pressed="active(p)"
              :aria-describedby="'dimensions-' + i"
              @click="choose(p)"
            >
              <span class="shape"
                ><i
                  :style="{
                    aspectRatio: p.width + '/' + p.height,
                    width: p.width >= p.height ? '100%' : 'auto',
                    height: p.width < p.height ? '100%' : 'auto',
                  }"
              /></span>
              <span
                ><strong>{{ p.name }}</strong
                ><small :id="'dimensions-' + i"
                  >{{ p.width }} × {{ p.height }} {{ p.unit }} ·
                  {{ p.dpi }} DPI</small
                >
                <small v-if="inspect(p).error" class="warn"
                  >Over size limit</small
                ></span
              >
              <TriangleAlert v-if="inspect(p).error" class="warn" /><Check
                v-else-if="active(p)"
              />
            </button>
            <template v-if="saved.includes(p)"
              ><button
                :aria-label="'Rename ' + p.name"
                @click="manage('Rename', p)"
              >
                <Pencil /></button
              ><button
                :aria-label="'Delete ' + p.name"
                @click="manage('Delete', p)"
              >
                <Trash2 /></button
            ></template>
          </div>
          <p v-if="!list.length">
            {{
              query
                ? 'No matching presets.'
                : category === 'Recent'
                  ? 'Create a canvas to see recent settings here.'
                  : 'Use Save preset to keep your settings on this device.'
            }}
          </p>
        </div>
      </div>
      <form
        id="canvas-create"
        class="configuration"
        @submit.prevent="submit"
        novalidate
      >
        <label
          >Project name<input
            ref="projectName"
            :autofocus="!touch"
            required
            maxlength="100"
            v-model="name"
            aria-label="Project name"
        /></label>
        <div class="proof">
          <div class="proof-stage">
            <div>
              <i
                v-if="metrics.width > 0 && metrics.height > 0"
                class="proof-paper"
                :class="{ 'alpha-grid': mode === 'Transparent' }"
                :style="paper"
              />
            </div>
          </div>
          <div class="proof-details" aria-live="polite">
            <template
              v-if="
                metrics.width > 0 &&
                metrics.height > 0 &&
                Number.isFinite(metrics.count)
              "
            >
              <strong>{{ metrics.width }} × {{ metrics.height }} px</strong>
              <span
                >{{ ratio(metrics.width, metrics.height) }} ·
                {{ metrics.count.toLocaleString('en-US') }}
                pixels</span
              >
              <span
                >{{ metrics.mib < 0.01 ? '<0.01' : metrics.mib.toFixed(2) }} MiB
                / layer</span
              >
            </template>
            <strong v-else>Check canvas size</strong>
          </div>
        </div>
        <div class="sizing">
          <label
            >Width<input
              type="number"
              min="0"
              step="any"
              inputmode="decimal"
              :value="Number.isFinite(draft.width) ? draft.width : ''"
              @input="edit('width', $event)"
          /></label>
          <button
            type="button"
            title="Lock aspect ratio"
            :aria-pressed="!!lock"
            :disabled="!(draft.width > 0 && draft.height > 0)"
            @click="lock = lock ? 0 : draft.width / draft.height"
          >
            <Link2 v-if="lock" /><Unlink2 v-else />
          </button>
          <label
            >Height<input
              type="number"
              min="0"
              step="any"
              inputmode="decimal"
              :value="Number.isFinite(draft.height) ? draft.height : ''"
              @input="edit('height', $event)"
          /></label>
          <label
            >Units<select
              aria-label="Units"
              :value="draft.unit"
              :disabled="!(draft.dpi > 0)"
              @change="changeUnit"
            >
              <option v-for="u in units" :value="u" :key="u">
                {{ u === 'in' ? 'inches' : u }}
              </option>
            </select></label
          >
        </div>
        <div class="resolution">
          <label
            >Resolution<select
              aria-label="Resolution"
              :value="customDpi ? 'custom' : draft.dpi"
              @change="resolution"
            >
              <option v-for="d in resolutions" :key="d" :value="d">
                {{ d }} DPI
              </option>
              <option value="custom">Custom</option>
            </select></label
          >
          <label v-if="customDpi"
            >DPI<input
              ref="inputDpi"
              type="number"
              step="any"
              min="0"
              v-model.number="draft.dpi"
              aria-label="Custom DPI"
          /></label>
          <div>
            <b>Orientation</b>
            <div class="choices">
              <button
                type="button"
                title="Portrait orientation"
                :aria-pressed="draft.height > draft.width"
                @click="draft.width > draft.height && swap()"
              >
                <RectangleVertical />
              </button>
              <button
                type="button"
                title="Landscape orientation"
                :aria-pressed="draft.width > draft.height"
                @click="draft.height > draft.width && swap()"
              >
                <RectangleHorizontal />
              </button>
              <button type="button" title="Swap width and height" @click="swap">
                <ArrowLeftRight />
              </button>
            </div>
          </div>
        </div>
        <p class="dpi-hint">
          {{
            draft.unit === 'px'
              ? 'DPI changes print size. Pixel dimensions stay fixed.'
              : 'DPI changes pixel dimensions. Print size stays fixed.'
          }}
        </p>
        <div>
          <b>Background</b>
          <div class="choices backgrounds">
            <button
              v-for="choice in ['White', 'Transparent', 'Custom'] as const"
              :key="choice"
              type="button"
              :aria-pressed="mode === choice"
              @click="mode = choice"
            >
              <i
                :class="{ 'alpha-grid': choice === 'Transparent' }"
                :style="{
                  backgroundColor:
                    choice === 'Custom'
                      ? color
                      : choice === 'White'
                        ? 'white'
                        : 'transparent',
                }"
              />{{ choice }}</button
            ><input
              v-if="mode === 'Custom'"
              type="color"
              aria-label="Background color"
              v-model="color"
            />
          </div>
        </div>
        <p v-if="comic">Print-safe areas, trim and bleed guides are planned.</p>
      </form>
    </div>
    <div class="maker-bottom">
      <p role="alert" v-if="invalid || problem" class="problem">
        {{ invalid || problem }}
      </p>
      <p v-else-if="metrics.mib >= 32" class="warn" role="status">
        High memory use. Extra layers and undo history need more memory.
      </p>
      <p v-else>
        Up to {{ MAX_DIMENSION }} px per side · Memory estimate for one RGBA
        layer
      </p>
      <footer>
        <button :disabled="!!metrics.error" @click="manage('Save')">
          <BookmarkPlus />Save preset</button
        ><button class="end cancel" @click="emit('close')">Cancel</button
        ><button
          class="primary"
          form="canvas-create"
          :disabled="!!invalid || busy"
        >
          Create canvas
        </button>
      </footer>
    </div>
    <dialog
      v-if="operation"
      ref="editor"
      aria-labelledby="preset-action"
      @cancel.prevent="closeEditor"
    >
      <form @submit.prevent="update">
        <h3 id="preset-action">{{ operation }} preset</h3>
        <p v-if="operation === 'Delete'">
          Delete “{{ label }}” from this browser?
        </p>
        <label v-else
          >Preset name<input
            required
            maxlength="48"
            ref="presetName"
            v-model="label"
        /></label>
        <p role="alert" v-if="labelError || problem">
          {{ labelError || problem }}
        </p>
        <footer>
          <button type="button" @click="closeEditor">Cancel</button
          ><button
            class="primary"
            :disabled="
              operation !== 'Delete' && (!label.trim() || !!labelError)
            "
          >
            {{ operation }}
          </button>
        </footer>
      </form>
    </dialog>
  </div>
</template>
