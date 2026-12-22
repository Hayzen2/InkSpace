<script setup lang="ts">
const shortcuts = [
  'B Brush · E Eraser · P Pen · I Eyedropper',
  'H Hand · Z Zoom · F Canvas mode · 0 Fit',
  '[ / ] Brush size · + / − Zoom',
  'Ctrl / Cmd + Z Undo · Shift + Z with modifier Redo',
  'Ctrl / Cmd + S Export project file',
]
</script>

<template>
  <p v-for="row in shortcuts" :key="row">{{ row }}</p>
</template>
