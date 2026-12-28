<script setup lang="ts">
import type { LibraryWait } from '../features/library/composables/use-library'
import { busy, notice, noticeLeadsToDocuments } from '../session/studio-session'

defineProps<{
  inStudio: boolean
  // Why projects are missing from the library, and whether it shows some already.
  wait: LibraryWait | null
  listShown: boolean
  // Another tab runs a newer version of the app.
  newer: boolean
  // Projects that a tab with an older version saved.
  lateCount: number
  // A project is opened, or changes are saved, for longer than usual.
  slowOpen: boolean
  saving: boolean
  offline: boolean
}>()
const emit = defineEmits<{
  reload: []
  recover: []
  cancelOpening: []
  cancelSaving: []
  showDocuments: []
}>()
</script>

<template>
  <div class="toasts">
    <template v-if="!inStudio">
      <div v-if="wait && listShown" class="toast patient" role="status">
        <template v-if="wait === 'opening'"
          >Still loading your projects…</template
        >
        <template v-else-if="wait === 'blocked'"
          >Close other Inkspace tabs to see all projects.</template
        >
        <template v-else>
          Your browser’s storage is slow. More projects appear when it is ready.
          <button @click="emit('reload')">Reload</button>
        </template>
      </div>
      <div v-if="newer" class="toast" role="status">
        Inkspace was updated in another tab. Reload to save projects here.
        <button @click="emit('reload')">Reload</button>
      </div>
      <div v-if="lateCount" class="toast" role="status">
        <span
          >An older Inkspace tab saved changes to
          {{ lateCount === 1 ? 'a project' : `${lateCount} projects` }}. Close
          or reload that tab, then recover them.</span
        >
        <button @click="emit('recover')">Recover as copies</button>
      </div>
    </template>
    <div v-if="slowOpen" class="toast" role="status">
      Storage is slow…
      <button @click="emit('cancelOpening')">Cancel</button>
    </div>
    <div v-else-if="saving" class="toast" role="status">
      Saving your changes…
      <button @click="emit('cancelSaving')">Cancel</button>
    </div>
    <div v-else-if="notice || offline || busy" class="toast" role="status">
      {{ notice || (busy ? 'Working…' : 'Offline') }}
      <button
        v-if="notice && noticeLeadsToDocuments && !inStudio"
        @click="emit('showDocuments')"
      >
        Show open documents
      </button>
    </div>
  </div>
</template>
