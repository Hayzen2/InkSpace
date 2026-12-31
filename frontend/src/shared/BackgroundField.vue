<script setup lang="ts">
import { backgroundModes, type BackgroundMode } from './canvas-background'

const mode = defineModel<BackgroundMode>('mode', { required: true })
const color = defineModel<string>('color', { required: true })

const swatchColor = (of: BackgroundMode) =>
  of === 'Custom' ? color.value : of === 'White' ? 'white' : 'transparent'
</script>

<template>
  <div>
    <b>Background</b>
    <div class="choices backgrounds">
      <button
        v-for="name in backgroundModes"
        :key="name"
        type="button"
        :aria-pressed="mode === name"
        @click="mode = name"
      >
        <i
          :class="{ 'alpha-grid': name === 'Transparent' }"
          :style="{ backgroundColor: swatchColor(name) }"
        />{{ name }}</button
      ><input
        v-if="mode === 'Custom'"
        type="color"
        aria-label="Background color"
        v-model="color"
      />
    </div>
  </div>
</template>
