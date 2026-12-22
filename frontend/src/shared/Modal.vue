<script setup lang="ts">
import { ref, onMounted, onBeforeUnmount, useId } from 'vue'
import { X } from 'lucide-vue-next'
const props = defineProps<{ title: string }>()
// `dismiss` comes as soon as the user closes the dialog, `close` once its
// closing animation has ended.
const emit = defineEmits<{ dismiss: []; close: [] }>()
// Dialogs can be stacked, so each title needs an id of its own.
const titleId = useId()
let closing = false
async function dismiss() {
  if (closing) return
  closing = true
  emit('dismiss')
  if (
    props.title === 'New canvas' &&
    box.value &&
    !matchMedia('(prefers-reduced-motion: reduce)').matches
  ) {
    await box.value
      .animate([{ opacity: 1 }, { opacity: 0, transform: 'translateY(6px)' }], {
        duration: 140,
        easing: 'ease-in',
        fill: 'forwards',
      })
      .finished.catch(() => {})
  }
  emit('close')
}
const box = ref<HTMLDialogElement>()
onMounted(() => box.value?.showModal())
onBeforeUnmount(() => box.value?.close())
</script>
<template>
  <dialog
    ref="box"
    :aria-labelledby="titleId"
    :class="{
      creation: title === 'New canvas',
      'studio-menu': title === 'Studio menu',
    }"
    @cancel.prevent="dismiss"
    @click.self="dismiss"
  >
    <section>
      <header>
        <h2 :id="titleId">{{ title }}</h2>
        <button title="Close dialog" @click="dismiss"><X /></button>
      </header>
      <slot :dismiss="dismiss" />
    </section>
  </dialog>
</template>
