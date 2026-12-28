<script setup lang="ts">
import {
  computed,
  nextTick,
  onMounted,
  onUnmounted,
  ref,
  shallowRef,
  watch,
} from 'vue'
import {
  ArrowLeftRight,
  BookmarkPlus,
  ChevronDown,
  Link2,
  RectangleHorizontal,
  RectangleVertical,
  Unlink2,
} from 'lucide-vue-next'
import {
  MAX_DIMENSION,
  type NewCanvasRequest,
} from '../../../editor/document/drawing-document'
import {
  closingHelps,
  refusalText,
  wouldFit,
} from '../../../session/memory/memory-refusal'
import type { OpenRequest } from '../../../session/documents/open-requests'
import {
  busy,
  engine,
  memoryChanges,
  notify,
  workspace,
} from '../../../session/studio-session'
import Dropdown from '../../../shared/Dropdown.vue'
import CanvasPreview from './CanvasPreview.vue'
import { resolutions, units } from '../domain/canvas-dimensions'
import {
  canLock,
  draftSettings,
  isEdited,
  orientation,
} from '../domain/canvas-draft'
import PresetChangeDialog from './PresetChangeDialog.vue'
import PresetList from './PresetList.vue'
import { catalog, type Category, type Preset } from '../presets/preset-catalog'
import type { ChangeResult } from '../presets/preset-store'
import {
  rememberRecent,
  removeRecent,
  renameRecent,
} from '../presets/recent-presets'
import { useSavedPresets } from '../composables/use-saved-presets'
import {
  useCanvasForm,
  type BackgroundMode,
} from '../composables/use-canvas-form'
import '../styles/new-canvas-dialog.css'

const props = defineProps<{
  create: (settings: NewCanvasRequest) => OpenRequest
}>()
const emit = defineEmits<{ close: []; showDocuments: [] }>()

const {
  draft,
  size,
  text,
  customDpi,
  dpiInput,
  backgroundMode,
  customColor,
  showSide,
  editSide,
  editDpi,
  chooseResolution,
  applyPreset,
  setBase,
  chooseUnit,
  toggleRatioLock,
  turn,
  swap,
} = useCanvasForm(catalog[0])
const {
  saved,
  recent,
  problem: presetProblem,
  store,
  reloadRecent,
} = useSavedPresets()

const projectName = ref('Untitled illustration')
const projectNameInput = ref<HTMLInputElement>()

const CUSTOM_RESOLUTION = 'custom'
const resolutionOptions = [...resolutions.map(String), CUSTOM_RESOLUTION]
const resolutionLabels = Object.fromEntries(
  resolutionOptions.map((option) => [
    option,
    option === CUSTOM_RESOLUTION ? 'Custom' : option + ' DPI',
  ]),
)
const backgroundModes: BackgroundMode[] = ['White', 'Transparent', 'Custom']
const swatchColor = (mode: BackgroundMode) =>
  mode === 'Custom'
    ? customColor.value
    : mode === 'White'
      ? 'white'
      : 'transparent'
const facing = computed(() => orientation(draft.value))

const CUSTOM_NAME = 'Custom size'
const base = computed(() => draft.value.base)
const edited = computed(() => isEdited(draft.value))
const displayName = computed(() => {
  const name = base.value?.name ?? CUSTOM_NAME
  return edited.value && name !== CUSTOM_NAME ? name + ', edited' : name
})
const guidance = computed(() => {
  if (base.value?.note && !edited.value) return base.value.note
  return base.value?.category === 'Comic & Manga'
    ? 'Print-safe areas, trim and bleed guides are planned.'
    : ''
})

const category = ref<Category>('Illustration')
const query = ref('')
const presetList = ref<InstanceType<typeof PresetList>>()
const expanded = ref(false)
const listToggle = ref<HTMLButtonElement>()
const saveButton = ref<HTMLButtonElement>()

function toggleList() {
  expanded.value = !expanded.value
  if (expanded.value) nextTick(() => presetList.value?.focusSearch())
}
function choosePreset(preset: Preset) {
  applyPreset(preset)
  if (!expanded.value) return
  expanded.value = false
  nextTick(() => listToggle.value?.focus())
}

type PresetOperation = 'Save' | 'Rename' | 'Delete'
const operation = ref<PresetOperation | ''>('')
const target = shallowRef<Preset>()
const changeDialog = ref<InstanceType<typeof PresetChangeDialog>>()
const refusal = ref('')
const pending = ref(false)

function startChange(kind: PresetOperation, preset?: Preset) {
  operation.value = kind
  target.value = preset
  refusal.value = ''
}
function startSaving() {
  const from = base.value
  const own = edited.value && saved.value?.some((p) => p.id === from?.id)
  startChange('Save', own ? from! : undefined)
}
function closeChangeDialog() {
  changeDialog.value?.close()
  operation.value = ''
}

// Shows a change only once it is stored.
async function applyChange(
  request: Promise<ChangeResult>,
  updateRecent: () => boolean = () => true,
) {
  const asked = operation.value
  const seen = target.value
  pending.value = true
  const result = await request
  pending.value = false
  if (result.saved) saved.value = result.saved
  const inUse = !!seen && base.value?.id === seen.id
  if (!result.ok) {
    if (operation.value === asked) refusal.value = result.message
    else presetProblem.value = result.message
    // Show the preset as it is now, so the change can be repeated knowingly.
    const now = result.saved?.find((p) => p.id === seen?.id)
    if (result.reason === 'missing') {
      target.value = undefined
      if (inUse) setBase(null)
    } else if (now) {
      target.value = now
      if (inUse && asked === 'Save') setBase(now)
    }
    return
  }
  if (asked === 'Save') setBase(result.preset)
  else if (inUse)
    // Only the name: the settings may have changed in another tab.
    setBase(result.preset ? { ...base.value!, name: result.preset.name } : null)
  presetProblem.value = updateRecent()
    ? ''
    : `Preset ${asked === 'Delete' ? 'deleted' : 'saved'}. The recent list could not be updated.`
  reloadRecent()
  if (operation.value !== asked) return
  closeChangeDialog()
  await showSavedPresets()
}
async function showSavedPresets() {
  category.value = 'Saved Presets'
  query.value = ''
  // The toggle is visible only on narrow screens, where the list is collapsed.
  expanded.value = !!listToggle.value?.offsetWidth
  await nextTick()
  if (expanded.value) {
    listToggle.value?.focus()
    listToggle.value?.scrollIntoView({ block: 'nearest' })
  } else if (saveButton.value?.disabled) presetList.value?.focusSearch()
  else saveButton.value?.focus()
}
function confirmChange(name: string) {
  const seen = target.value
  if (operation.value === 'Save') {
    const presetCategory = base.value?.category ?? 'Custom'
    void applyChange(
      store.add(name, draftSettings(draft.value), presetCategory),
    )
  } else if (seen && operation.value === 'Rename')
    void applyChange(store.rename(seen, name), () =>
      renameRecent(seen.id, name),
    )
  else if (seen)
    void applyChange(store.remove(seen), () => removeRecent(seen.id))
}
function updateTarget() {
  if (target.value && !pending.value)
    void applyChange(store.update(target.value, draftSettings(draft.value)))
}

const invalid = computed(
  () =>
    size.value.error ||
    (projectName.value.trim() ? '' : 'Enter a project name.'),
)
const openCount = computed(() => workspace.documents.value.length)
// Only a forecast: the engine checks again before it creates anything.
const estimate = computed(() => {
  void memoryChanges.value
  if (!engine.value || size.value.error) return null
  return engine.value.estimateNew(size.value)
})
const fitsAfterClosing = computed(
  () => !!openCount.value && !!estimate.value && wouldFit(estimate.value, 0),
)
const memoryLimit = computed(() => {
  if (!estimate.value?.over) return ''
  if (fitsAfterClosing.value)
    return refusalText(estimate.value, openCount.value)
  const { peak, budget } = estimate.value
  const mib = 1024 ** 2
  return `Needs about ${Math.ceil(peak / mib)} MiB. The limit here is ${Math.floor(budget / mib)} MiB. Choose a smaller size.`
})
const failure = ref('')
const refusedForMemory = ref(false)
watch([draft, projectName], () => (failure.value = ''), { flush: 'sync' })
// One message at a time, the most pressing first.
const alert = computed(
  () =>
    invalid.value || memoryLimit.value || failure.value || presetProblem.value,
)
// Closing documents is another way out than a smaller canvas.
const offersDocuments = computed(
  () =>
    !invalid.value &&
    (memoryLimit.value
      ? fitsAfterClosing.value
      : !!failure.value && refusedForMemory.value),
)
// Links the field at fault to the message in the footer.
function errorAttributes(field: 'name' | 'width' | 'height' | 'dpi') {
  const invalidField = size.value.error ? size.value.field : 'name'
  return invalid.value && invalidField === field
    ? { 'aria-invalid': true, 'aria-describedby': 'canvas-problem' }
    : {}
}

// Only the creation this dialog started, so it can never cancel another one.
let creation: OpenRequest | null = null
let closing = false

function recentEntry(): Preset {
  const from = edited.value ? null : base.value
  return {
    ...draftSettings(draft.value),
    id: from?.id ?? 'custom',
    name: from?.name ?? CUSTOM_NAME,
    category: base.value?.category ?? 'Custom',
  }
}
async function submit() {
  if (invalid.value || memoryLimit.value || busy.value) return
  if (operation.value || closing) return
  failure.value = ''
  const used = recentEntry()
  creation = props.create({
    title: projectName.value.trim(),
    width: size.value.width,
    height: size.value.height,
    dpi: draft.value.dpi,
    background: draft.value.background,
  })
  const outcome = await creation.done
  creation = null
  if (outcome.kind === 'opened') {
    if (!rememberRecent(used))
      notify('Canvas created. The recent list could not be updated.')
  } else if (outcome.kind === 'failed') {
    const { error } = outcome
    failure.value = error instanceof Error ? error.message : String(error)
    refusedForMemory.value = closingHelps(error)
  }
}
// Called as soon as the dialog starts to close. Does nothing once the new canvas
// is open.
function cancel() {
  stop()
}
function stop() {
  closing = true
  creation?.cancel()
}
defineExpose({ cancel })

const touch = matchMedia('(pointer:coarse)').matches
// Keeps the dialog above an on-screen keyboard.
function fitKeyboard() {
  const viewport = window.visualViewport
  const host = projectNameInput.value?.closest('dialog')
  if (!host || !viewport || viewport.scale !== 1) return
  host.style.setProperty('--visible-height', viewport.height + 'px')
}
onMounted(() => {
  if (!touch) projectNameInput.value?.select()
  fitKeyboard()
  window.visualViewport?.addEventListener('resize', fitKeyboard)
})
onUnmounted(() => {
  stop()
  window.visualViewport?.removeEventListener('resize', fitKeyboard)
})
</script>

<template>
  <div class="maker">
    <div class="creation-scroll">
      <button
        class="preset-toggle"
        ref="listToggle"
        :aria-expanded="expanded"
        @click="toggleList"
      >
        Presets <strong>{{ displayName }}</strong><ChevronDown />
      </button>
      <PresetList
        ref="presetList"
        :class="{ expanded }"
        v-model:category="category"
        v-model:query="query"
        :saved="saved"
        :recent="recent"
        :chosen="edited ? null : base"
        :pending="pending"
        @choose="choosePreset"
        @rename="startChange('Rename', $event)"
        @delete="startChange('Delete', $event)"
      />
      <form
        id="canvas-create"
        class="configuration"
        @submit.prevent="submit"
        novalidate
      >
        <label
          >Project name<input
            ref="projectNameInput"
            :autofocus="!touch"
            required
            maxlength="100"
            v-model="projectName"
            aria-label="Project name"
            v-bind="errorAttributes('name')"
        /></label>
        <CanvasPreview :draft="draft" />
        <div class="sizing">
          <label
            >Width<input
              type="number"
              min="0"
              step="any"
              inputmode="decimal"
              :value="text.width"
              v-bind="errorAttributes('width')"
              @input="editSide('width', $event)"
              @blur="showSide('width')"
          /></label>
          <button
            type="button"
            title="Lock aspect ratio"
            :aria-pressed="!!draft.ratio"
            :disabled="!canLock(draft)"
            @click="toggleRatioLock"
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
              v-bind="errorAttributes('height')"
              @input="editSide('height', $event)"
              @blur="showSide('height')"
          /></label>
          <label
            >Units<Dropdown
              label="Units"
              :options="units"
              :labels="{ in: 'inches' }"
              :model-value="draft.unit"
              :disabled="!(draft.dpi > 0)"
              @update:model-value="chooseUnit"
          /></label>
        </div>
        <div class="resolution">
          <label
            >Resolution<Dropdown
              label="Resolution"
              :model-value="customDpi ? CUSTOM_RESOLUTION : String(draft.dpi)"
              :options="resolutionOptions"
              :labels="resolutionLabels"
              @update:model-value="chooseResolution"
          /></label>
          <label v-if="customDpi"
            >DPI<input
              ref="dpiInput"
              type="number"
              step="any"
              min="0"
              :value="text.dpi"
              aria-label="Custom DPI"
              v-bind="errorAttributes('dpi')"
              @input="editDpi"
          /></label>
          <div>
            <b>Orientation</b>
            <div class="choices">
              <button
                type="button"
                title="Portrait orientation"
                :aria-pressed="facing === 'portrait'"
                @click="turn('portrait')"
              >
                <RectangleVertical />
              </button>
              <button
                type="button"
                title="Landscape orientation"
                :aria-pressed="facing === 'landscape'"
                @click="turn('landscape')"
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
              v-for="mode in backgroundModes"
              :key="mode"
              type="button"
              :aria-pressed="backgroundMode === mode"
              @click="backgroundMode = mode"
            >
              <i
                :class="{ 'alpha-grid': mode === 'Transparent' }"
                :style="{ backgroundColor: swatchColor(mode) }"
              />{{ mode }}</button
            ><input
              v-if="backgroundMode === 'Custom'"
              type="color"
              aria-label="Background color"
              v-model="customColor"
            />
          </div>
        </div>
        <p v-if="guidance">{{ guidance }}</p>
      </form>
    </div>
    <div class="maker-bottom">
      <p id="canvas-problem" role="alert" v-if="alert" class="problem">
        {{ alert }}
        <button
          v-if="offersDocuments"
          type="button"
          class="show-documents"
          @click="emit('showDocuments')"
        >
          Show open documents
        </button>
      </p>
      <p v-else-if="size.mib >= 32" class="warn" role="status">
        High memory use. Extra layers and undo history need more memory.
      </p>
      <p v-else>
        Up to {{ MAX_DIMENSION }} px per side · Memory estimate for one RGBA
        layer
      </p>
      <footer>
        <button
          ref="saveButton"
          :disabled="!!size.error || pending"
          @click="startSaving"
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
    <PresetChangeDialog
      v-if="operation"
      ref="changeDialog"
      :operation="operation"
      :target="target"
      :saved="saved ?? []"
      :pending="pending"
      :problem="refusal || (pending ? presetProblem : '')"
      @close="closeChangeDialog"
      @confirm="confirmChange"
      @update="updateTarget"
    />
  </div>
</template>
