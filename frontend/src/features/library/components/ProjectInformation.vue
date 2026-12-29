<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import type { Item } from '../../../services'
import {
  cleanTitle,
  isNewTitle,
  MAX_TITLE_LENGTH,
} from '../domain/project-title'
import { shownTitle } from '../../../shared/shown-title'
import ProjectThumbnail from './ProjectThumbnail.vue'

const props = defineProps<{
  item: Item
  busy: boolean
  // A change of this project has no result yet, so no other one can start.
  locked: boolean
  // The open document shows something else than the library.
  openDiffers: boolean
}>()
const emit = defineEmits<{
  rename: [title: string]
  duplicate: []
  export: []
  delete: []
}>()

const isLocal = computed(() => props.item.source === 'Local')
const blocked = computed(() => props.busy || props.locked)
const name = ref(props.item.title)
const field = ref<HTMLInputElement>()
// Another tab renamed it while the dialog was open.
watch(
  () => props.item.title,
  async (title) => {
    name.value = title
    await nextTick()
    // The button that had the focus is not available for an unchanged name.
    field.value?.focus()
  },
)

function rename() {
  if (!blocked.value && isNewTitle(name.value, props.item.title))
    emit('rename', cleanTitle(name.value))
}
function duplicate() {
  if (!blocked.value) emit('duplicate')
}
function exportProject() {
  if (!props.busy) emit('export')
}
function askToDelete() {
  if (!blocked.value) emit('delete')
}
</script>

<template>
  <ProjectThumbnail v-if="isLocal" class="info-thumbnail" :item="item" />
  <img v-else-if="item.preview" class="info" :src="item.preview" alt="" />
  <p>
    {{ item.source }} · {{ item.width || '?' }} × {{ item.height || '?' }} px
    <template v-if="isLocal"
      ><br />Modified {{ new Date(item.updatedAt).toLocaleString() }}</template
    >
  </p>
  <!-- While an action runs, the buttons stay focusable, so the focus is not lost. -->
  <form @submit.prevent="rename">
    <label v-if="isLocal"
      >Project name<input
        ref="field"
        v-model="name"
        :maxlength="MAX_TITLE_LENGTH"
        :readonly="blocked"
        :placeholder="shownTitle('')"
    /></label>
    <h3 v-else>{{ name }}</h3>
    <nav>
      <button
        v-if="isLocal"
        type="submit"
        :disabled="!isNewTitle(name, item.title)"
        :aria-disabled="blocked"
      >
        Rename
      </button>
      <button type="button" :aria-disabled="blocked" @click="duplicate">
        Duplicate
      </button>
      <button type="button" :aria-disabled="busy" @click="exportProject">
        Export
      </button>
      <button
        v-if="isLocal"
        type="button"
        :aria-disabled="blocked"
        @click="askToDelete"
      >
        Delete
      </button>
    </nav>
    <p v-if="openDiffers" class="hint">
      Duplicate and Export use the last saved version.
    </p>
  </form>
</template>
