<script setup lang="ts">
import {
  Cloud,
  Download,
  FilePlus2,
  FolderOpen,
  House,
  Keyboard,
  Library,
  Save,
  Scaling,
  Settings,
  Tablet,
  UserRound,
} from 'lucide-vue-next'
import { documentMeta } from '../../session/studio-session'

const emit = defineEmits<{ rename: [title: string]; command: [name: string] }>()

const commandGroups = {
  Project: {
    'New canvas': FilePlus2,
    'Import project': FolderOpen,
    'Save locally': Save,
    'Export artwork': Download,
  },
  Workspace: {
    'Resize canvas': Scaling,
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
      >Document title<small v-if="documentMeta"
        >{{ documentMeta.width }} × {{ documentMeta.height }} px ·
        {{ documentMeta.dpi ?? 96 }} DPI</small
      ></span
    >
    <input
      aria-label="Document title"
      :value="documentMeta?.title"
      maxlength="100"
      @change="rename"
  /></label>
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
