<script setup lang="ts">
import { activeDialog } from '../../session/studio-session'
import {
  autosaveEnabled,
  inspectorOnLeft,
  penOnly,
  theme,
  themes,
} from '../../shared/preferences'

const themeNames = ['System', 'Paper Studio', 'Midnight Ink']
</script>

<template>
  <h3>Theme</h3>
  <nav>
    <button
      v-for="(value, i) in themes"
      :key="value"
      :aria-pressed="theme === value"
      @click="theme = value"
    >
      {{ themeNames[i] }}
    </button>
  </nav>
  <h3>Workspace</h3>
  <label
    ><input type="checkbox" v-model="inspectorOnLeft" /> Inspector on
    left</label
  ><label
    ><input type="checkbox" v-model="penOnly" /> Ignore touch drawing (pen or
    mouse only)</label
  >
  <p>Two fingers still zoom and move the canvas.</p>
  <h3>Storage & recovery</h3>
  <label
    ><input type="checkbox" v-model="autosaveEnabled" /> Autosave locally</label
  >
  <p>
    The library keeps the latest save in this browser. Leaving a document saves
    it locally. Export a project file for a separate backup.
  </p>
  <nav>
    <button @click="activeDialog = 'Keyboard shortcuts'">
      Keyboard shortcuts</button
    ><button @click="activeDialog = 'Tablet diagnostics'">
      Tablet diagnostics
    </button>
  </nav>
</template>
