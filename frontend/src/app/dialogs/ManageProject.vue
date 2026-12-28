<script setup lang="ts">
import { computed } from 'vue'
import DeleteProject from '../../features/library/components/DeleteProject.vue'
import ProjectInformation from '../../features/library/components/ProjectInformation.vue'
import type { ChangeState } from '../../session/project-changes/project-change'
import { busy, notice } from '../../session/studio-session'
import type { ProjectActions } from '../composables/use-project-actions'

const props = defineProps<{ actions: ProjectActions }>()
const { selected, openDocument, opening, question, state, isLocked } =
  props.actions
const differs = computed(
  () =>
    !!openDocument.value &&
    (openDocument.value.dirty || openDocument.value.binding.refused),
)

const STATES: Record<ChangeState, string> = {
  checking: 'Waiting for your browser’s storage…',
  moving: 'Updating how this project is stored…',
  preparing: 'Preparing…',
  storing: 'Saving…',
}
const status = computed(() => {
  if (notice.value) return ''
  if (state.value === 'storing' && question.value) return 'Deleting…'
  if (state.value) return STATES[state.value]
  if (busy.value) return 'Working…'
  return isLocked.value
    ? 'Inkspace is still waiting for the result of your last change to this project.'
    : ''
})
</script>

<template>
  <template v-if="selected">
    <DeleteProject
      v-if="question"
      :item="selected"
      :changed="
        question === 'delete-changed'
          ? 'elsewhere'
          : question === 'delete-edited'
            ? 'here'
            : null
      "
      :open="!!openDocument"
      :unsaved="!!openDocument?.dirty"
      :blocked="busy || isLocked"
      @keep="question = null"
      @delete="actions.remove(selected)"
    />
    <ProjectInformation
      v-else
      :key="opening"
      :item="selected"
      :busy="busy"
      :locked="isLocked"
      :open-differs="differs"
      @rename="actions.rename(selected, $event)"
      @duplicate="actions.duplicate(selected)"
      @export="actions.exportProject(selected)"
      @delete="question = 'delete'"
    />
    <!-- Always there, so the dialog keeps its size when a message appears. -->
    <div class="action-message">
      <p role="status">{{ status }}</p>
      <p v-if="notice" role="alert">{{ notice }}</p>
    </div>
  </template>
</template>
