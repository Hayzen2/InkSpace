<script setup lang="ts">
import { onMounted, ref, useId, watch } from 'vue'
import type { Item } from '../../../services'
import { shownTitle } from '../../../shared/shown-title'

const props = defineProps<{
  item: Item
  // The user already decided about an older version: one that another tab changed, or
  // one that was changed here.
  changed: 'elsewhere' | 'here' | null
  // The project has an open document in this tab.
  open: boolean
  unsaved: boolean
  // Another action is running or has no result yet.
  blocked: boolean
}>()
const emit = defineEmits<{ keep: []; delete: [] }>()

const question = useId()
const keep = ref<HTMLButtonElement>()
onMounted(() => keep.value?.focus())
watch(
  () => [props.item, props.changed],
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
    <template v-if="changed === 'elsewhere'"
      >“{{ shownTitle(item.title) }}” was changed in another tab on
      {{ new Date(item.updatedAt).toLocaleString() }}. Delete this newer
      version?</template
    >
    <template v-else-if="changed === 'here'"
      >“{{ shownTitle(item.title) }}” was changed since you decided. Delete it
      anyway?</template
    >
    <template v-else>Delete “{{ shownTitle(item.title) }}”?</template>
    It will be removed from this browser, and this cannot be undone.
    <template v-if="open">
      It is open here and will be closed.
      <template v-if="unsaved"
        >Its unsaved changes will be lost.</template
      ></template
    >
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
