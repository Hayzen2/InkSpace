<script setup lang="ts">
import {
  Cloud,
  Crop,
  Download,
  FileImage,
  FilePlus2,
  FolderOpen,
  House,
  Keyboard,
  Library,
  Save,
  Scaling,
  Settings,
  SlidersHorizontal,
  Tablet,
  TriangleAlert,
  UserRound,
} from 'lucide-vue-next'
import type { DocumentMeta } from '../../editor/document/document-state'
import { activeDocument, workspace } from '../../session/studio-session'
import {
  markerOf,
  stateText,
  type WorkspaceDocument,
} from '../../session/documents/workspace-document'
import { shownTitle } from '../../shared/shown-title'

defineProps<{ meta?: DocumentMeta }>()
const emit = defineEmits<{
  rename: [title: string]
  command: [name: string]
  activate: [document: WorkspaceDocument]
}>()

const commandGroups = {
  Project: {
    'New canvas': FilePlus2,
    'Import project': FolderOpen,
    'Save locally': Save,
    'Export artwork': Download,
  },
  Workspace: {
    'Resize canvas': Scaling,
    'Crop canvas': Crop,
    'Canvas properties': SlidersHorizontal,
    Preferences: Settings,
    'Keyboard shortcuts': Keyboard,
    'Tablet diagnostics': Tablet,
  },
  Navigation: {
    Home: House,
    Library,
    'Mock cloud': Cloud,
    Account: UserRound,
  },
}

function rename(event: Event) {
  emit('rename', (event.target as HTMLInputElement).value.trim())
}
</script>

<template>
  <label class="document-name">
    <span
      >Document title<small v-if="meta"
        >{{ meta.width }} × {{ meta.height }} px ·
        {{ meta.dpi ?? 96 }} DPI</small
      ></span
    >
    <input
      aria-label="Document title"
      :value="meta?.title"
      maxlength="100"
      @change="rename"
  /></label>
  <nav
    v-if="workspace.documents.value.length > 1"
    class="studio-documents"
    aria-label="Open documents"
  >
    <h3>Open documents</h3>
    <button
      v-for="document in workspace.documents.value"
      :key="document.key"
      :aria-pressed="document === activeDocument"
      @click="emit('activate', document)"
    >
      <TriangleAlert
        v-if="markerOf(document) === 'attention'"
        class="attention"
        aria-hidden="true"
      />
      <FileImage v-else aria-hidden="true" />
      <span>{{ shownTitle(document.meta.title) }}</span>
      <small>{{ stateText(document) }}</small>
    </button>
  </nav>
  <nav
    class="studio-commands"
    v-for="(commands, group) in commandGroups"
    :key="group"
    :aria-label="group"
  >
    <h3>{{ group }}</h3>
    <button
      v-for="(icon, name) in commands"
      :key="name"
      @click="emit('command', name)"
    >
      <component :is="icon" aria-hidden="true" />
      {{ name }}
    </button>
  </nav>
</template>
