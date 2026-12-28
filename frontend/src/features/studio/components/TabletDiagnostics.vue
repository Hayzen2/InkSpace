<script setup lang="ts">
import { computed, ref } from 'vue'
import { useToolSettings } from '../stores/tool-settings-store'

const settings = useToolSettings()
const reading = ref('Touch the test area with your pen.')
const curvePoints = computed(() =>
  Array.from(
    { length: 101 },
    (_, x) => x + ',' + (100 - 100 * (x / 100) ** settings.curve),
  ).join(' '),
)

function measure({ pointerType, pressure, tiltX, tiltY }: PointerEvent) {
  reading.value = `${pointerType} · Pressure ${pressure.toFixed(2)} · Tilt ${tiltX}°, ${tiltY}°`
}
</script>

<template>
  <div class="test" @pointerdown="measure" @pointermove="measure">
    {{ reading }}
  </div>
  <label
    ><input type="checkbox" v-model="settings.pressure" /> Pressure
    sensitivity</label
  >
  <svg viewBox="0 0 100 100" class="curve">
    <polyline
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      :points="curvePoints"
    />
  </svg>
  <label
    >Pressure curve {{ settings.curve
    }}<input
      type="range"
      min="0.2"
      max="3"
      step=".1"
      v-model.number="settings.curve"
  /></label>
  <p>
    Tilt is diagnostic only. Check pressure and palm behavior with your physical
    tablet.
  </p>
</template>
