<script setup lang="ts">
import {
  Monitor,
  Moon,
  PenTool,
  Settings,
  Sun,
  UserRound,
} from 'lucide-vue-next'
import { activeDialog } from '../session/studio-session'
import { theme, themes } from '../shared/preferences'
import type { Page } from './composables/use-documents'

defineProps<{ page: Page; signedIn: boolean; hasDocument: boolean }>()
const emit = defineEmits<{
  navigate: [page: 'Home' | 'Library']
  studio: []
  account: []
}>()

function nextTheme() {
  theme.value = themes[(themes.indexOf(theme.value) + 1) % themes.length]
}
</script>

<template>
  <header class="site">
    <button class="brand" @click="emit('navigate', 'Home')">
      <img src="/ink.svg" alt="" />Inkspace
    </button>
    <nav aria-label="Pages">
      <button
        v-for="name in ['Home', 'Library'] as const"
        :key="name"
        :aria-current="page === name ? 'page' : undefined"
        @click="emit('navigate', name)"
      >
        {{ name }}
      </button>
    </nav>
    <button
      v-if="hasDocument"
      class="to-studio end"
      aria-label="Studio"
      @click="emit('studio')"
    >
      <PenTool aria-hidden="true" /><span>Studio</span>
    </button>
    <button
      :class="{ end: !hasDocument }"
      :title="'Theme: ' + theme"
      @click="nextTheme"
    >
      <Monitor v-if="theme === 'system'" /><Moon
        v-else-if="theme === 'dark'"
      /><Sun v-else />
    </button>
    <button title="Preferences" @click="activeDialog = 'Preferences'">
      <Settings /></button
    ><button
      :aria-label="signedIn ? 'Account' : 'Sign in'"
      @click="emit('account')"
    >
      <UserRound /><span>{{ signedIn ? 'Account' : 'Sign in' }}</span>
    </button>
  </header>
</template>
