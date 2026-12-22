<script setup lang="ts">
import { ref } from 'vue'
import { themes, theme, palm, left, auto } from '../shared/preferences'
import { modal } from '../session/studio-session'
import { useEditorStore } from '../features/studio/tool-settings-store'
const s = useEditorStore(),
  reading = ref('Touch the test area with your pen.')
function measure(e: PointerEvent) {
  reading.value =
    e.pointerType +
    ' · Pressure ' +
    e.pressure.toFixed(2) +
    ' · Tilt ' +
    e.tiltX +
    '°, ' +
    e.tiltY +
    '°'
}
</script>
<template>
  <template v-if="modal === 'Preferences'">
    <h3>Theme</h3>
    <nav>
      <button
        v-for="(t, i) in themes"
        :key="t"
        :aria-pressed="theme === t"
        @click="theme = t"
      >
        {{ ['System', 'Paper Studio', 'Midnight Ink'][i] }}
      </button>
    </nav>
    <h3>Workspace</h3>
    <label><input type="checkbox" v-model="left" /> Inspector on left</label
    ><label
      ><input type="checkbox" v-model="palm" /> Ignore touch drawing (pen or
      mouse only)</label
    >
    <h3>Storage & recovery</h3>
    <label><input type="checkbox" v-model="auto" /> Autosave locally</label>
    <p>
      The library keeps the latest save in this browser. Leaving a document
      saves it locally. Export a project file for a separate backup.
    </p>
    <nav>
      <button @click="modal = 'Keyboard shortcuts'">Keyboard shortcuts</button
      ><button @click="modal = 'Tablet diagnostics'">Tablet diagnostics</button>
    </nav></template
  >
  <template v-else-if="modal === 'Tablet diagnostics'"
    ><div class="test" @pointerdown="measure" @pointermove="measure">
      {{ reading }}
    </div>
    <label
      ><input type="checkbox" v-model="s.pressure" /> Pressure
      sensitivity</label
    >
    <svg viewBox="0 0 100 100" class="curve">
      <polyline
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        :points="
          Array.from(
            { length: 101 },
            (_, x) => x + ',' + (100 - 100 * (x / 100) ** s.curve),
          ).join(' ')
        "
      />
    </svg>
    <label
      >Pressure curve {{ s.curve
      }}<input
        type="range"
        min="0.2"
        max="3"
        step=".1"
        v-model.number="s.curve"
    /></label>
    <p>
      Tilt is diagnostic only. Check pressure and palm behavior with your
      physical tablet.
    </p></template
  >
  <template v-else
    ><p
      v-for="row in [
        'B Brush · E Eraser · P Pen · I Eyedropper',
        'H Hand · Z Zoom · F Canvas mode · 0 Fit',
        '[ / ] Brush size · + / − Zoom',
        'Ctrl / Cmd + Z Undo · Shift + Z with modifier Redo',
        'Ctrl / Cmd + S Export project file',
      ]"
      :key="row"
    >
      {{ row }}
    </p></template
  >
</template>
