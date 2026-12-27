<script setup lang="ts">
import { onMounted, ref, useId, watch } from 'vue'
import type { Item } from '../../services'
import { shownTitle } from './project-title'

const props = defineProps<{
  item: Item
  // The user already decided about an older version.
  changed: boolean
  // Another action is running or has no result yet.
  blocked: boolean
}>()
const emit = defineEmits<{ keep: []; delete: [] }>()

const question = useId()
const keep = ref<HTMLButtonElement>()
onMounted(() => keep.value?.focus())
watch(
  () => props.item,
  () => keep.value?.focus(),
)

function confirmDelete(event: MouseEvent) {
  // After a refusal, another question appears at once in the same place. The second
  // half of a double click must not answer it.
  if (!props.blocked && event.detail < 2) emit('delete')
}
</script>

<template>
  <p :id="question" class="question">
    <template v-if="changed"
      >“{{ shownTitle(item.title) }}” was changed in another tab on
      {{ new Date(item.updatedAt).toLocaleString() }}. Delete this newer
      version?</template
    >
    <template v-else>Delete “{{ shownTitle(item.title) }}”?</template>
    It will be removed from this browser, and this cannot be undone.
  </p>
  <nav>
    <button
      ref="keep"
      class="primary"
      :aria-describedby="question"
      @click="emit('keep')"
    >
      Keep project
    </button>
    <button class="danger" :aria-disabled="blocked" @click="confirmDelete">
      Delete project
    </button>
  </nav>
</template>
