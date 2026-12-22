<script setup lang="ts">
import Dropdown from './Dropdown.vue'
import {
  computed,
  ref,
  reactive,
  shallowRef,
  watch,
  nextTick,
  onMounted,
  onUnmounted,
} from 'vue'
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
  inspect,
  ratio,
  sizeText,
  type Category,
  type Preset,
  type CanvasSetup,
} from './editor/canvas'
import {
  canLock,
  check,
  edited,
  fromPreset,
  orient,
  orientation,
  printSize,
  sameSettings,
  setDpi,
  setSide,
  setUnit,
  settings,
  shownText,
  swap,
  toggleLock,
  type Axis,
  type CanvasDraft,
} from './editor/canvas-draft'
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
const draft = shallowRef(fromPreset(catalog[0]))
// What the number fields contain. While someone types, their text is left
// alone: writing the parsed number back would turn "1.0" into "1" before
// they reach "1.05".
const text = reactive({ width: '', height: '', dpi: '' })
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
watch(bg, (background) => (draft.value = { ...draft.value, background }), {
  flush: 'sync',
})
const metrics = computed(() => check(draft.value))
const invalid = computed(
  () =>
    metrics.value.error || (!name.value.trim() ? 'Enter a project name.' : ''),
)
// Links the field at fault to the message in the footer.
const fault = (field: 'name' | 'width' | 'height' | 'dpi') =>
  (metrics.value.error ? metrics.value.field : 'name') === field &&
  invalid.value
    ? { 'aria-invalid': true, 'aria-describedby': 'canvas-problem' }
    : {}
const facing = computed(() => orientation(draft.value))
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
      sizeText(p),
      p.heightUnit ? '' : ratio(p.width, p.height),
    ]
      .join(' ')
      .toLowerCase()
      .includes(term),
  )
})
const rows = computed(() =>
  list.value.map((p, i) => ({ p, i, size: inspect(p) })),
)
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
const base = computed(() => draft.value.base)
const changed = computed(() => edited(draft.value))
// Entries of the recent list can share an id, so the settings count too.
const active = (p: Preset) =>
  !changed.value && base.value?.id === p.id && sameSettings(p, base.value)
const CUSTOM = 'Custom size'
const displayName = computed(() => {
  const from = base.value?.name ?? CUSTOM
  return changed.value && from !== CUSTOM ? from + ', edited' : from
})
const guidance = computed(() =>
  base.value?.note && !changed.value
    ? base.value.note
    : base.value?.category === 'Comic & Manga'
      ? 'Print-safe areas, trim and bleed guides are planned.'
      : '',
)
function show(axis?: Axis) {
  for (const a of axis ? [axis] : (['width', 'height'] as const))
    text[a] = shownText(draft.value, a)
}
function change(next: CanvasDraft) {
  draft.value = next
  show()
}
function choose(p: Preset) {
  change(fromPreset(p))
  text.dpi = String(p.dpi)
  if (p.background === 'transparent') mode.value = 'Transparent'
  else if (p.background.toLowerCase() === '#ffffff') mode.value = 'White'
  else {
    color.value = p.background
    mode.value = 'Custom'
  }
  customDpi.value = !resolutions.includes(p.dpi)
  if (expanded.value) {
    expanded.value = false
    nextTick(() => picker.value?.focus())
  }
}
function edit(axis: Axis, e: Event) {
  const input = e.target as HTMLInputElement
  text[axis] = input.value
  draft.value = setSide(draft.value, axis, input.valueAsNumber)
  show(axis === 'width' ? 'height' : 'width')
}
function editDpi(e: Event) {
  const input = e.target as HTMLInputElement
  text.dpi = input.value
  change(setDpi(draft.value, input.valueAsNumber))
}
const dpiOptions = [...resolutions.map(String), 'custom']
const dpiLabels = Object.fromEntries(
  dpiOptions.map((d) => [d, d === 'custom' ? 'Custom' : d + ' DPI']),
)
function resolution(value: string) {
  customDpi.value = value === 'custom'
  if (!customDpi.value) {
    text.dpi = value
    change(setDpi(draft.value, Number(value)))
  } else nextTick(() => inputDpi.value?.select())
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
  const from = changed.value ? null : base.value
  return {
    ...settings(draft.value),
    id: from?.id ?? 'custom',
    name: from?.name ?? CUSTOM,
    category: base.value?.category ?? 'Custom',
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
    if (base.value?.id === old.id) draft.value = { ...draft.value, base: null }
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
    if (!old || base.value?.id === old.id)
      draft.value = { ...draft.value, base: preset }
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
    { dpi: draft.value.dpi, background: bg.value },
    () => {
      const items = [
        preset,
        ...recent.value.filter(
          (p) => p.id !== preset.id || !sameSettings(p, preset),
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
choose(catalog[0])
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
            v-for="{ p, i, size } in rows"
            :key="p.id + i"
            class="preset-line"
          >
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
                    aspectRatio: size.width + '/' + size.height,
                    width: size.width >= size.height ? '100%' : 'auto',
                    height: size.width < size.height ? '100%' : 'auto',
                  }"
              /></span>
              <span
                ><strong>{{ p.name }}</strong
                ><small :id="'dimensions-' + i"
                  >{{ sizeText(p) }} · {{ p.dpi }} DPI</small
                >
                <small v-if="size.error" class="warn"
                  >Over size limit</small
                ></span
              >
              <TriangleAlert v-if="size.error" class="warn" /><Check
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
            v-bind="fault('name')"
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
              <span>{{ printSize(draft) }} at {{ draft.dpi }} DPI</span>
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
              :value="text.width"
              v-bind="fault('width')"
              @input="edit('width', $event)"
              @blur="show('width')"
          /></label>
          <button
            type="button"
            title="Lock aspect ratio"
            :aria-pressed="!!draft.ratio"
            :disabled="!canLock(draft)"
            @click="draft = toggleLock(draft)"
          >
            <Link2 v-if="draft.ratio" /><Unlink2 v-else />
          </button>
          <label
            >Height<input
              type="number"
              min="0"
              step="any"
              inputmode="decimal"
              :value="text.height"
              v-bind="fault('height')"
              @input="edit('height', $event)"
              @blur="show('height')"
          /></label>
          <label
            >Units<Dropdown
              label="Units"
              :options="units"
              :labels="{ in: 'inches' }"
              :model-value="draft.unit"
              :disabled="!(draft.dpi > 0)"
              @update:model-value="(unit) => change(setUnit(draft, unit))"
          /></label>
        </div>
        <div class="resolution">
          <label
            >Resolution<Dropdown
              label="Resolution"
              :model-value="customDpi ? 'custom' : String(draft.dpi)"
              :options="dpiOptions"
              :labels="dpiLabels"
              @update:model-value="resolution"
          /></label>
          <label v-if="customDpi"
            >DPI<input
              ref="inputDpi"
              type="number"
              step="any"
              min="0"
              :value="text.dpi"
              aria-label="Custom DPI"
              v-bind="fault('dpi')"
              @input="editDpi"
          /></label>
          <div>
            <b>Orientation</b>
            <div class="choices">
              <button
                type="button"
                title="Portrait orientation"
                :aria-pressed="facing === 'portrait'"
                @click="change(orient(draft, 'portrait'))"
              >
                <RectangleVertical />
              </button>
              <button
                type="button"
                title="Landscape orientation"
                :aria-pressed="facing === 'landscape'"
                @click="change(orient(draft, 'landscape'))"
              >
                <RectangleHorizontal />
              </button>
              <button
                type="button"
                title="Swap width and height"
                @click="change(swap(draft))"
              >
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
        <p v-if="guidance">{{ guidance }}</p>
      </form>
    </div>
    <div class="maker-bottom">
      <p
        id="canvas-problem"
        role="alert"
        v-if="invalid || problem"
        class="problem"
      >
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
