<script setup lang="ts">
import { onUnmounted, ref } from 'vue'
import { storage } from '../../persistence/project-storage'
import { services, type BackendStatus } from '../../services'
import {
  cloudStatus,
  documentMeta,
  runExclusive,
  save,
} from '../../session/studio-session'

defineProps<{ account: string; offline: boolean }>()
const emit = defineEmits<{ signIn: [] }>()

const backendMessages = {
  checking: 'Checking the Inkspace server…',
  available:
    'Inkspace server reachable. Cloud saving in this build is still simulated.',
  degraded: 'Inkspace server reachable, but its storage or database is down.',
  unavailable: 'Inkspace server unavailable. Local work is unaffected.',
} as const
const backend = ref<BackendStatus | 'checking'>('checking')

const check = new AbortController()
services.health.readiness(check.signal).then(
  (status) => {
    if (!check.signal.aborted) backend.value = status
  },
  // Rejects only when the dialog closed.
  () => {},
)
onUnmounted(() => check.abort())

function upload(replace = false) {
  void runExclusive(async () => {
    await save()
    const project = (await storage.list()).find(
      (p) => p.id === documentMeta.value?.id,
    )!
    cloudStatus.value =
      'Mock · ' + (await services.sync.upload(project, replace))
  })
}
</script>

<template>
  <p>
    Session preview only. Uploads disappear on sign-out or reload. No remote
    backup.
  </p>
  <p>{{ cloudStatus }} {{ offline ? '· Offline' : '' }}</p>
  <p data-backend-status style="display: grid">
    <span role="status" style="grid-area: 1 / 1">{{
      backendMessages[backend]
    }}</span>
    <!-- Hidden copies of every message reserve the tallest one, so the dialog never shifts. -->
    <span
      v-for="message in backendMessages"
      :key="message"
      aria-hidden="true"
      style="grid-area: 1 / 1; visibility: hidden"
      >{{ message }}</span
    >
  </p>
  <button v-if="!account" @click="emit('signIn')">Sign in to demo</button
  ><button v-else-if="cloudStatus.includes('Conflict')" @click="upload(true)">
    Replace mock copy</button
  ><button v-else @click="upload()">Simulate upload</button>
</template>
