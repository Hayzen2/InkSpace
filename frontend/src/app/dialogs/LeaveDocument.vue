<script setup lang="ts">
import { computed } from 'vue'
import type {
  LeaveChoice,
  LeaveQuestion,
} from '../../session/documents/leave-document'
import { notice } from '../../session/studio-session'
import { shownTitle } from '../../shared/shown-title'

// For every reason except a stored project that was changed or deleted elsewhere.
const props = defineProps<{ question: LeaveQuestion }>()
const emit = defineEmits<{ choose: [choice: LeaveChoice]; export: [] }>()

const has = (reason: LeaveQuestion['reasons'][number]) =>
  props.question.reasons.includes(reason)
const project = computed(() =>
  props.question.document
    ? `“${shownTitle(props.question.document.meta.title)}”`
    : 'a project you closed',
)
const reloading = computed(() => props.question.leaving === 'reloading')
const onlyUnsaved = computed(() => has('unsaved'))
const waits = computed(() => !has('damaged') && has('unanswered'))
const messages = computed(() =>
  [
    has('damaged') &&
      'A layer may be damaged, so your last changes are not saved.',
    has('unanswered') &&
      `Inkspace started to save ${project.value}, but your browser’s storage has not answered. The save may still succeed.`,
    has('failed') && props.question.document!.failure,
    onlyUnsaved.value && `${project.value} has unsaved changes.`,
  ].filter((text) => text !== false),
)
const consequence = computed(() =>
  waits.value
    ? 'If you do not wait, your last changes may be lost.'
    : 'If you discard them, your last changes here are lost.',
)

function discard(event: MouseEvent) {
  // The question about the next document appears at once in the same place. The second
  // half of a double click must not answer it.
  if (event.detail < 2) emit('choose', 'discard')
}
</script>

<template>
  <p v-for="message in messages" :key="message" role="alert">{{ message }}</p>
  <p>
    {{ consequence }}
    <template v-if="question.several">
      Documents saved before stay saved if you keep drawing.</template
    >
  </p>
  <p role="status" v-if="notice && !messages.includes(notice)">{{ notice }}</p>
  <nav>
    <template v-if="onlyUnsaved">
      <button class="primary" autofocus @click="emit('choose', 'save')">
        {{ reloading ? 'Save and reload' : 'Save and close' }}
      </button>
      <button @click="emit('choose', 'stay')">Keep drawing</button>
    </template>
    <template v-else>
      <button class="primary" autofocus @click="emit('choose', 'stay')">
        Keep drawing
      </button>
      <button v-if="waits" @click="emit('choose', 'again')">
        Keep waiting
      </button>
      <button
        v-else-if="has('failed') && !has('damaged')"
        @click="emit('choose', 'save')"
      >
        Try again
      </button>
      <button v-if="question.document" @click="emit('export')">
        Download project
      </button>
    </template>
    <button @click="discard">
      {{
        waits
          ? reloading
            ? 'Reload without waiting'
            : 'Close without waiting'
          : 'Discard changes'
      }}
    </button>
  </nav>
</template>
