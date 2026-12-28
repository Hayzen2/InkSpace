<script setup lang="ts">
import { nextTick, onUnmounted, ref, shallowRef } from 'vue'
import { ArrowLeft } from 'lucide-vue-next'
import type { Concern } from '../../persistence/project-files/project-reader'
import { closingHelps } from '../../session/memory/memory-refusal'
import type { OpenRequest } from '../../session/documents/open-requests'
import { copyQuestion } from '../stored-projects'

const props = defineProps<{
  open(
    file: File,
    acceptCopy: (concerns: Concern[]) => Promise<boolean>,
  ): OpenRequest
}>()
const emit = defineEmits<{ browse: []; showDocuments: [] }>()

const reading = ref(false)
const failure = ref('')
// Whether closing documents would help.
const tooMuchOpen = ref(false)
const question = shallowRef<{
  text: string
  answer(accepted: boolean): void
} | null>(null)
const decline = ref<HTMLButtonElement>()
const field = ref<HTMLInputElement>()
let request: OpenRequest | null = null

function acceptCopy(concerns: Concern[]) {
  return new Promise<boolean>((resolve) => {
    question.value = {
      text: copyQuestion(concerns, 'file'),
      answer(accepted) {
        question.value = null
        resolve(accepted)
      },
    }
    // The field that had the focus is gone.
    void nextTick(() => decline.value?.focus())
  })
}

async function choose(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  // Choosing the same file again must count as a change.
  input.value = ''
  if (!file) return
  cancel()
  failure.value = ''
  reading.value = true
  const own = props.open(file, acceptCopy)
  request = own
  const outcome = await own.done
  if (request !== own) return
  request = null
  reading.value = false
  // It lost the focus while it was disabled.
  void nextTick(() => field.value?.focus())
  tooMuchOpen.value = outcome.kind === 'failed' && closingHelps(outcome.error)
  if (outcome.kind === 'failed')
    failure.value = (outcome.error as Error).message
  if (outcome.kind === 'busy')
    failure.value = 'Inkspace is still busy. Try again in a moment.'
}

function cancel() {
  const own = request
  request = null
  reading.value = false
  own?.cancel()
  question.value?.answer(false)
}
onUnmounted(cancel)
// Closing the dialog cancels the import.
defineExpose({ cancel })
</script>

<template>
  <template v-if="question">
    <p role="alert">{{ question.text }}</p>
    <nav>
      <button ref="decline" class="primary" @click="question.answer(false)">
        Don’t open
      </button>
      <button @click="question.answer(true)">Open a copy</button>
    </nav>
  </template>
  <template v-else>
    <label
      >Open an .inkproj copy (up to 64 MiB)<input
        ref="field"
        type="file"
        accept=".inkproj,.zip"
        :disabled="reading"
        @change="choose"
    /></label>
    <p v-if="reading" role="status">Opening the file…</p>
    <p v-if="failure" role="alert">{{ failure }}</p>
    <button v-if="failure && tooMuchOpen" @click="emit('showDocuments')">
      Show open documents
    </button>
    <button v-if="reading" @click="cancel">Cancel</button>
    <button v-else @click="emit('browse')"><ArrowLeft />Browse library</button>
  </template>
</template>
