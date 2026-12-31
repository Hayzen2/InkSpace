<script setup lang="ts">
const shortcuts = [
  'B Brush · E Eraser · P Pen · I Eyedropper',
  'H Hand · Z Zoom · F Canvas mode',
  '[ / ] Brush size · + / − Zoom · 0 Fit · 1 Actual size',
  'R Rotate right · Shift + R Rotate left',
  'M Mirror horizontally · Shift + M Mirror vertically',
  'C Crop canvas · Enter Crop · Escape Cancel',
  'Space or middle mouse button + drag Move the canvas',
  'Arrow keys Move the canvas · with Shift further',
  'Ctrl / Cmd + Z Undo · Shift + Z with modifier Redo',
  'Ctrl / Cmd + S Export project file',
]
</script>

<template>
  <p v-for="row in shortcuts" :key="row">{{ row }}</p>
</template>
