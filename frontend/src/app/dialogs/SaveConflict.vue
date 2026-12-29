<script setup lang="ts">
import { computed, ref } from 'vue'
import type { LeaveChoice } from '../../session/documents/leave-document'
import type { CopyOutcome } from '../../session/saving/save-as-copy'
import { answerInTime } from '../../session/saving/storage-answer'
import { busy, notice, notify } from '../../session/studio-session'
import type { WorkspaceDocument } from '../../session/documents/workspace-document'
import { shownTitle } from '../../shared/shown-title'

const props = defineProps<{
  document: WorkspaceDocument
  // Whether the user is closing the document, rather than only looking at the
  // conflict.
  leaving: boolean
}>()
const emit = defineEmits<{
  choose: [choice: LeaveChoice]
  export: []
  openNewer: []
}>()

// The notice that led here says the same.
notice.value = ''

// A stored copy gives the document another binding, which has no conflict.
const { binding } = props.document
const newer = computed(() => binding.current)
const damaged = computed(() => props.document.damaged)
const failure = ref('')
const copying = ref(false)

let finished = false
function finish(outcome: CopyOutcome) {
  // Repeated attempts share one copy and end together.
  if (finished || outcome === 'damaged') return
  finished = true
  if (outcome === 'copied') notify('Saved as a copy.')
  emit('choose', 'again')
}
async function saveCopy() {
  failure.value = ''
  copying.value = true
  const copy = props.document.saveAsCopy()
  try {
    finish(await answerInTime(copy, () => void copy.then(finish, () => {})))
  } catch (error) {
    failure.value = (error as Error).message
  } finally {
    copying.value = false
  }
}

function discard(event: MouseEvent) {
  // The question about the next document appears at once in the same place. The second
  // half of a double click must not answer it.
  if (event.detail < 2) emit('choose', 'discard')
}
</script>

<template>
  <p v-if="newer && document.dirty">
    Another tab saved “{{ shownTitle(newer.title) }}” on
    {{ new Date(newer.updatedAt).toLocaleString() }}. Your changes here are not
    saved, and that version is untouched.
  </p>
  <p v-else-if="newer">
    Another tab saved a newer version of “{{ shownTitle(newer.title) }}” on
    {{ new Date(newer.updatedAt).toLocaleString() }}. What you see here is the
    earlier version with your undo steps.
  </p>
  <p v-else>
    “{{ shownTitle(document.meta.title) }}” was deleted from the library. What
    you see here is no longer stored.
    <template v-if="document.dirty"
      >Your unsaved changes exist only here.</template
    >
  </p>
  <p v-if="binding.unanswered">
    Your browser’s storage has not answered the last request yet.
  </p>
  <p v-if="damaged">
    A layer may also be damaged, so this document cannot be saved as a copy. You
    can still download it.
  </p>
  <p role="alert" v-if="failure">{{ failure }}</p>
  <p role="status" v-if="notice && notice !== failure">{{ notice }}</p>
  <nav>
    <button
      v-if="!damaged"
      class="primary"
      autofocus
      :disabled="copying || busy"
      @click="saveCopy"
    >
      {{ copying ? 'Saving…' : 'Save as a copy' }}
    </button>
    <button :autofocus="damaged" @click="emit('choose', 'stay')">
      Keep drawing
    </button>
    <button @click="emit('export')">Download project</button>
    <button
      v-if="newer && !leaving"
      :disabled="copying || busy"
      @click="emit('openNewer')"
    >
      Open the newer version
    </button>
    <button v-if="leaving || !newer" :disabled="copying" @click="discard">
      {{ document.dirty && newer ? 'Discard changes' : 'Close document' }}
    </button>
  </nav>
</template>
