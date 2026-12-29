<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, useId, watch } from 'vue'
import { TriangleAlert, X } from 'lucide-vue-next'
import { activeDocument, workspace } from '../../../session/studio-session'
import {
  markerOf,
  stateText,
  type WorkspaceDocument,
} from '../../../session/documents/workspace-document'
import { shownTitle } from '../../../shared/shown-title'

const props = defineProps<{ visible: boolean }>()
const emit = defineEmits<{
  activate: [document: WorkspaceDocument]
  close: [document: WorkspaceDocument]
}>()

const strip = ref<HTMLElement>()
const id = useId()
const tabs = computed(() =>
  workspace.documents.value.map((document, index, all) => ({
    document,
    title: shownTitle(document.meta.title),
    marker: markerOf(document),
    active: document === activeDocument.value,
    description: `${index + 1} of ${all.length}, ${stateText(document)}`,
  })),
)

// The titles are one stop for the Tab key. It is the one last focused, or else the
// active one.
const focusedKey = ref<number>()
const stop = computed(() => {
  const all = workspace.documents.value
  const focused = all.find(({ key }) => key === focusedKey.value)
  return (focused ?? activeDocument.value)?.key
})
const titles = () => [
  ...(strip.value?.querySelectorAll<HTMLElement>('.tab-title') ?? []),
]

// Closing moves the next tab to the same place at once, and its undo steps would be lost
// too. So the second half of a double click and a key that is held close nothing.
function closeByClick(event: MouseEvent, document: WorkspaceDocument) {
  if (event.detail < 2) emit('close', document)
}

function onKeydown(event: KeyboardEvent) {
  if (event.ctrlKey || event.metaKey || event.altKey) return
  const all = titles()
  const at = all.indexOf(event.target as HTMLElement)
  if (at < 0) return
  const targets: Record<string, number> = {
    ArrowLeft: Math.max(0, at - 1),
    ArrowRight: Math.min(all.length - 1, at + 1),
    Home: 0,
    End: all.length - 1,
  }
  if (event.key in targets) {
    all[targets[event.key]].focus()
    all[targets[event.key]].scrollIntoView(NEAREST)
  } else if (event.key === 'Delete') {
    if (!event.repeat) emit('close', tabs.value[at].document)
  } else return
  event.preventDefault()
  event.stopPropagation()
}
function onFocusOut(event: FocusEvent) {
  if (!strip.value?.contains(event.relatedTarget as Node | null))
    focusedKey.value = undefined
}

const NEAREST = { block: 'nearest', inline: 'nearest' } as const
const showActive = () =>
  strip.value?.querySelector('.current')?.scrollIntoView(NEAREST)
watch(
  () => [
    activeDocument.value?.key,
    props.visible,
    workspace.documents.value.length,
  ],
  showActive,
  { flush: 'post' },
)
const observer = new ResizeObserver(showActive)
onMounted(() => observer.observe(strip.value!))
onUnmounted(() => observer.disconnect())

defineExpose({
  focusActive() {
    strip.value?.querySelector<HTMLElement>('.current .tab-title')?.focus()
  },
})
</script>

<template>
  <nav
    ref="strip"
    class="tabs"
    aria-label="Open documents"
    @keydown="onKeydown"
    @focusout="onFocusOut"
  >
    <div
      v-for="{ document, title, marker, active, description } in tabs"
      :key="document.key"
      :class="{ current: active }"
      @focusin="focusedKey = document.key"
    >
      <button
        class="tab-title"
        :title="title"
        :aria-pressed="active"
        :aria-describedby="`${id}-${document.key}`"
        :tabindex="document.key === stop ? 0 : -1"
        @click="emit('activate', document)"
      >
        <i v-if="marker === 'unsaved'" class="marker" aria-hidden="true" />
        <TriangleAlert
          v-else-if="marker"
          class="marker attention"
          aria-hidden="true"
        />
        <span>{{ title }}</span></button
      ><button
        class="tab-close"
        :aria-label="'Close ' + title"
        :title="'Close ' + title"
        :tabindex="document.key === stop ? 0 : -1"
        @click="closeByClick($event, document)"
      >
        <X />
      </button>
      <!-- A label, so the hidden text is not found as text of the page. -->
      <span :id="`${id}-${document.key}`" :aria-label="description" hidden />
    </div>
  </nav>
</template>
