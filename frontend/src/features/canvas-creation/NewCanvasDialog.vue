<script setup lang="ts">
import Dropdown from '../../shared/Dropdown.vue'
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
import {
  MAX_DIMENSION,
  type NewCanvasRequest,
} from '../../editor/document/drawing-document'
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
} from './canvas-dimensions'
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
} from './canvas-draft'
import {
  MAX_NAME,
  cleanName,
  nameTaken,
  readRecent,
  rememberRecent,
  removeRecent,
  renameRecent,
} from './presets/preset-changes'
import {
  BLOCKED,
  createPresetStore,
  type ChangeResult,
} from './presets/preset-store'
import type { OpenRequest } from '../../session/open-requests'
import { busy, engine, memoryChanges, tell } from '../../session/studio-session'
import './new-canvas-dialog.css'

const props = defineProps<{
  create: (settings: NewCanvasRequest) => OpenRequest
}>()
const emit = defineEmits<{ close: [] }>()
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
  picker = ref<HTMLButtonElement>(),
  saver = ref<HTMLButtonElement>()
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
// Whether this device has room for the canvas next to the open project. Only
// a forecast: the engine checks again before it creates anything.
const memoryLimit = computed(() => {
  void memoryChanges.value
  const e = engine.value
  if (!e || metrics.value.error) return ''
  const { peak, budget, over } = e.estimateNew(metrics.value)
  if (!over) return ''
  const mib = 1024 ** 2
  return `Needs about ${Math.ceil(peak / mib)} MiB${e.meta() ? ' with the open project loaded' : ''}. The limit here is ${Math.floor(budget / mib)} MiB. Choose a smaller size.`
})
// One message at a time, the most pressing first.
const alert = computed(
  () => invalid.value || memoryLimit.value || failure.value || problem.value,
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
// About presets as a whole, shown in the footer.
const problem = ref('')
// Null until the first read has finished, so the dialog never claims that
// there are no presets while they are still loading.
const saved = shallowRef<Preset[] | null>(null)
const recent = shallowRef(readRecent())
const presets = createPresetStore({
  changed: () => void load(),
  blocked: () => (problem.value = BLOCKED),
})
async function load() {
  const result = await presets.read()
  if (result.saved) saved.value = result.saved
  if (result.problem || problem.value === BLOCKED)
    problem.value = result.problem
}
const list = computed(() => {
  const term = query.value.trim().toLowerCase()
  if (!term)
    return category.value === 'Recent'
      ? recent.value
      : category.value === 'Saved Presets'
        ? (saved.value ?? [])
        : catalog.filter((p) => p.category === category.value)
  return [...catalog, ...(saved.value ?? [])].filter((p) =>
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
  list.value.map((p, i) => ({
    p,
    i,
    size: inspect(p),
    own: !!saved.value?.includes(p),
  })),
)
const editor = ref<HTMLDialogElement>()
const operation = ref<'Save' | 'Rename' | 'Delete' | ''>(''),
  target = ref<Preset>(),
  label = ref('')
// Why the last change was not made, shown where it was asked for.
const refusal = ref('')
const pending = ref(false)
const labelError = computed(() =>
  operation.value !== 'Delete' &&
  nameTaken(
    saved.value ?? [],
    label.value,
    operation.value === 'Rename' ? target.value?.id : undefined,
  )
    ? 'This name is already in use.'
    : '',
)
const editorProblem = computed(
  () =>
    labelError.value || refusal.value || (pending.value ? problem.value : ''),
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
  label.value = action === 'Save' ? '' : p?.name || ''
  refusal.value = ''
  nextTick(() => {
    editor.value?.showModal()
    presetName.value?.focus()
  })
}
function savePreset() {
  const from = base.value
  const own = changed.value && saved.value?.some((p) => p.id === from?.id)
  manage('Save', own ? from! : undefined)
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
function setBase(preset: Preset | null) {
  draft.value = { ...draft.value, base: preset }
}
// Runs one preset change. The store reports success only once the change is
// stored, so nothing here is shown early.
async function apply(
  request: Promise<ChangeResult>,
  updateRecent: () => boolean = () => true,
) {
  const asked = operation.value
  const seen = target.value
  pending.value = true
  const result = await request
  pending.value = false
  if (result.saved) saved.value = result.saved
  const own = !!seen && base.value?.id === seen.id
  if (!result.ok) {
    if (operation.value === asked) refusal.value = result.message
    else problem.value = result.message
    // Show the preset as it is now, so the change can be repeated knowingly.
    const now = result.saved?.find((p) => p.id === seen?.id)
    if (result.reason === 'missing') {
      target.value = undefined
      if (own) setBase(null)
    } else if (now) {
      target.value = now
      if (own && asked === 'Save') setBase(now)
    }
    return
  }
  if (asked === 'Save') setBase(result.preset)
  else if (own)
    // Only the name: the settings may have changed in another tab.
    setBase(result.preset ? { ...base.value!, name: result.preset.name } : null)
  problem.value = updateRecent()
    ? ''
    : `Preset ${asked === 'Delete' ? 'deleted' : 'saved'}. The recent list could not be updated.`
  recent.value = readRecent()
  if (operation.value !== asked) return
  closeEditor()
  category.value = 'Saved Presets'
  query.value = ''
  expanded.value = !!picker.value?.offsetWidth
  await nextTick()
  if (expanded.value) {
    picker.value?.focus()
    picker.value?.scrollIntoView({ block: 'nearest' })
  } else if (saver.value?.disabled) search.value?.focus()
  else saver.value?.focus()
}
function confirmChange() {
  const seen = target.value
  const title = cleanName(label.value)
  if (pending.value) return
  if (operation.value === 'Delete') {
    if (seen) void apply(presets.remove(seen), () => removeRecent(seen.id))
    return
  }
  if (!title || labelError.value) return
  if (operation.value === 'Save')
    void apply(
      presets.add(
        title,
        settings(draft.value),
        base.value?.category ?? 'Custom',
      ),
    )
  else if (seen)
    void apply(presets.rename(seen, title), () => renameRecent(seen.id, title))
}
function updatePreset() {
  if (target.value && !pending.value)
    void apply(presets.update(target.value, settings(draft.value)))
}
// The creation this dialog started, if it is still running. Keeping its own
// handle means a dialog can never cancel or report another one's creation.
let creation: OpenRequest | null = null
let closing = false
const failure = ref('')
watch([draft, name], () => (failure.value = ''), { flush: 'sync' })
async function submit() {
  if (invalid.value || memoryLimit.value || busy.value) return
  if (operation.value || closing) return
  failure.value = ''
  const preset = current()
  const { width, height } = metrics.value
  const mine = props.create({
    title: name.value.trim(),
    width,
    height,
    dpi: draft.value.dpi,
    background: bg.value,
  })
  creation = mine
  const outcome = await mine.done
  creation = null
  if (outcome.kind === 'opened') {
    if (!rememberRecent(preset))
      tell('Canvas created. The recent list could not be updated.')
  } else if (outcome.kind === 'failed') {
    const { error } = outcome
    failure.value = error instanceof Error ? error.message : String(error)
  }
}
// Called as soon as the dialog starts to close. Does nothing once the new
// canvas is open.
function cancel() {
  closing = true
  creation?.cancel()
}
defineExpose({ cancel })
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
void load()
onMounted(() => {
  if (!touch) projectName.value?.select()
  fitKeyboard()
  window.visualViewport?.addEventListener('resize', fitKeyboard)
})
onUnmounted(() => {
  cancel()
  window.visualViewport?.removeEventListener('resize', fitKeyboard)
  // Lets a change that is still running finish.
  void presets.close()
})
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
            v-for="{ p, i, size, own } in rows"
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
            <template v-if="own"
              ><button
                :aria-label="'Rename ' + p.name"
                :disabled="pending"
                @click="manage('Rename', p)"
              >
                <Pencil /></button
              ><button
                :aria-label="'Delete ' + p.name"
                :disabled="pending"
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
                  : saved
                    ? 'Use Save preset to keep your settings on this device.'
                    : ''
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
      <p id="canvas-problem" role="alert" v-if="alert" class="problem">
        {{ alert }}
      </p>
      <p v-else-if="metrics.mib >= 32" class="warn" role="status">
        High memory use. Extra layers and undo history need more memory.
      </p>
      <p v-else>
        Up to {{ MAX_DIMENSION }} px per side · Memory estimate for one RGBA
        layer
      </p>
      <footer>
        <button
          ref="saver"
          :disabled="!!metrics.error || pending"
          @click="savePreset"
        >
          <BookmarkPlus />Save preset</button
        ><button class="end cancel" @click="emit('close')">Cancel</button
        ><button
          class="primary"
          form="canvas-create"
          :disabled="!!invalid || !!memoryLimit || busy"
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
      <form @submit.prevent="confirmChange">
        <h3 id="preset-action">{{ operation }} preset</h3>
        <p v-if="operation === 'Delete'">
          Delete “{{ target?.name ?? label }}” from this browser?
        </p>
        <div v-if="target" class="preset-now">
          <button
            v-if="operation === 'Save'"
            type="button"
            :disabled="pending"
            @click="updatePreset"
          >
            Update “{{ target.name }}”
          </button>
          <p>
            <template v-if="operation === 'Rename'"
              >“{{ target.name }}” · </template
            ><template v-else-if="operation === 'Save'">Saved as </template
            >{{ sizeText(target) }} · {{ target.dpi }} DPI
          </p>
        </div>
        <label v-if="operation !== 'Delete'"
          >Preset name<input
            required
            :maxlength="MAX_NAME"
            ref="presetName"
            v-model="label"
        /></label>
        <p role="alert" v-if="editorProblem" class="problem">
          {{ editorProblem }}
        </p>
        <footer>
          <button type="button" @click="closeEditor">Cancel</button
          ><button
            class="primary"
            :disabled="
              pending ||
              (operation === 'Save'
                ? !cleanName(label) || !!labelError
                : !target ||
                  (operation === 'Rename' &&
                    (!cleanName(label) || !!labelError)))
            "
          >
            {{ operation === 'Save' && target ? 'Save as new' : operation }}
          </button>
        </footer>
      </form>
    </dialog>
  </div>
</template>
